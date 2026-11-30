import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Film,
  Info,
  Loader2,
  Play,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Tv,
  X,
} from 'lucide-react';
import {
  discoverMedia,
  getImageUrl,
  getMediaDetails,
  handleTmdbImageError,
  searchCatalogPaginated,
} from '../services/tmdb';
import type { MediaItem, PlayRequest } from '../types/media';
import { useAmbientRgb } from '../utils/ambientColor';
import { DynamicHubBackdrop } from './DynamicHubBackdrop';
import { MediaCard } from './MediaCard';
import { MediaRow } from './MediaRow';

type KidsAgeRating = 'L' | '10' | '12';
type KidsFormat = 'tv' | 'movie';

interface KidsHubProps {
  tmdbLang: string;
  ratings: Record<string, number>;
  watchlistKeys: Set<string>;
  onToggleWatchlist: (item: MediaItem) => void;
  onSelect: (item: MediaItem) => void;
  onPlay: (item: MediaItem, req: PlayRequest) => void;
}

const AGE_PILLS: { id: KidsAgeRating; label: string; badge: string; tone: string }[] = [
  {
    id: 'L',
    label: 'Livre (L)',
    badge: 'L',
    tone: 'from-emerald-400 to-teal-500 text-zinc-950',
  },
  {
    id: '10',
    label: 'Até 10 anos',
    badge: '10',
    tone: 'from-sky-400 to-cyan-500 text-zinc-950',
  },
  {
    id: '12',
    label: 'Até 12 anos',
    badge: '12',
    tone: 'from-amber-400 to-orange-400 text-zinc-950',
  },
];

const KIDS_BLOCKED_GENRES = '27,53,80';
const KIDS_BLOCKED_GENRE_IDS = new Set([27, 53, 80, 10752]);
const KIDS_ALLOWED_GENRE_IDS = new Set([16, 10751, 10762]);
const HERO_ROTATE_MS = 7500;
const ACTIVATE_DEBOUNCE_MS = 150;
const KIDS_CARD_ROUNDED_CLASS = '[&_.ph-ambient-frame]:rounded-2xl';

function getItemKey(item: MediaItem): string {
  return `${item.media_type}-${item.id}`;
}

function mergeUniqueMedia(prev: MediaItem[], next: MediaItem[]): MediaItem[] {
  const seen = new Set(prev.map(getItemKey));
  const merged = [...prev];
  for (const item of next) {
    const key = getItemKey(item);
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}

function dedupeRail(candidates: MediaItem[], usedKeys: Set<string>, minItems = 8): MediaItem[] {
  const uniqueLocal = mergeUniqueMedia([], candidates);
  const fresh = uniqueLocal.filter((item) => !usedKeys.has(getItemKey(item)));

  let result: MediaItem[];
  if (fresh.length >= minItems) {
    result = fresh;
  } else {
    const freshKeys = new Set(fresh.map(getItemKey));
    const fallback = uniqueLocal.filter((item) => !freshKeys.has(getItemKey(item)));
    result = [...fresh, ...fallback];
  }

  result.slice(0, 14).forEach((item) => usedKeys.add(getItemKey(item)));
  return result;
}

function isSafeKidsItem(item: MediaItem): boolean {
  if (item.adult) return false;
  const genres = item.genre_ids ?? [];
  if (genres.length === 0) return false;
  if (genres.some((g) => KIDS_BLOCKED_GENRE_IDS.has(g))) return false;
  return genres.some((g) => KIDS_ALLOWED_GENRE_IDS.has(g));
}

export function KidsHub({
  tmdbLang,
  ratings,
  watchlistKeys,
  onToggleWatchlist,
  onSelect,
  onPlay,
}: KidsHubProps) {
  const [ageRating, setAgeRating] = useState<KidsAgeRating>('12');
  const [format, setFormat] = useState<KidsFormat>('movie');

  // Busca rápida infantil
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<MediaItem[]>([]);
  const [searching, setSearching] = useState(false);

  // Trilhos temáticos e Hero (deduplicados entre fileiras)
  const [loadingRails, setLoadingRails] = useState(true);
  const [featuredMovies, setFeaturedMovies] = useState<MediaItem[]>([]);
  const [featuredCartoons, setFeaturedCartoons] = useState<MediaItem[]>([]);
  const [topRatedKids, setTopRatedKids] = useState<MediaItem[]>([]);

  // Grade infinita
  const [gridItems, setGridItems] = useState<MediaItem[]>([]);
  const [gridPage, setGridPage] = useState(1);
  const [gridHasMore, setGridHasMore] = useState(true);
  const [loadingGrid, setLoadingGrid] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  // Hero rotativo
  const [heroIndex, setHeroIndex] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [resolvingPlay, setResolvingPlay] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);

  // Item ativo que guia o DynamicHubBackdrop
  const [activeItem, setActiveItem] = useState<MediaItem | null>(null);
  const [hasUserInteracted, setHasUserInteracted] = useState(false);
  const activateTimerRef = useRef<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const gridRequestId = useRef(0);
  const searchRequestId = useRef(0);

  const scheduleActivateItem = useCallback((item: MediaItem, markInteracted = true) => {
    if (activateTimerRef.current !== null) {
      window.clearTimeout(activateTimerRef.current);
    }
    activateTimerRef.current = window.setTimeout(() => {
      setActiveItem((prev) => {
        if (prev && prev.id === item.id && prev.media_type === item.media_type) return prev;
        return item;
      });
      if (markInteracted) setHasUserInteracted(true);
    }, ACTIVATE_DEBOUNCE_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (activateTimerRef.current !== null) {
        window.clearTimeout(activateTimerRef.current);
      }
    };
  }, []);

  // 1. Carregar trilhos temáticos seguros com deduplicação entre fileiras adjacentes
  useEffect(() => {
    let active = true;
    setLoadingRails(true);

    Promise.all([
      discoverMedia({
        type: 'tv',
        withGenres: '10762,16',
        withoutGenres: KIDS_BLOCKED_GENRES,
        sortBy: 'popularity.desc',
        lang: tmdbLang,
      }),
      discoverMedia({
        type: 'movie',
        certificationCountry: 'BR',
        certificationLte: ageRating,
        withGenres: '16,10751',
        withoutGenres: KIDS_BLOCKED_GENRES,
        sortBy: 'popularity.desc',
        lang: tmdbLang,
      }),
      discoverMedia({
        type: 'movie',
        certificationCountry: 'BR',
        certificationLte: ageRating,
        withGenres: '16,10751',
        withoutGenres: KIDS_BLOCKED_GENRES,
        sortBy: 'vote_average.desc',
        lang: tmdbLang,
      }),
      discoverMedia({
        type: 'movie',
        page: 2,
        certificationCountry: 'BR',
        certificationLte: ageRating,
        withGenres: '16,10751',
        withoutGenres: KIDS_BLOCKED_GENRES,
        sortBy: 'vote_average.desc',
        lang: tmdbLang,
      }),
    ])
      .then(([tvRes, moviesRes, topRes1, topRes2]) => {
        if (!active) return;
        const usedKeys = new Set<string>();
        const railCartoons = dedupeRail(tvRes.results, usedKeys, 10);
        const railMovies = dedupeRail(moviesRes.results, usedKeys, 10);
        const railTop = dedupeRail([...topRes1.results, ...topRes2.results], usedKeys, 10);

        setFeaturedCartoons(railCartoons);
        setFeaturedMovies(railMovies);
        setTopRatedKids(railTop);
      })
      .catch((err) => {
        console.error('[KidsHub] Falha ao carregar trilhos Kids:', err);
      })
      .finally(() => {
        if (active) setLoadingRails(false);
      });

    return () => {
      active = false;
    };
  }, [ageRating, tmdbLang]);

  // 2. Grade infinita de exploração (Desenhos ou Filmes)
  const fetchGridPage = useCallback(
    async (pageNum: number, reset: boolean) => {
      const reqId = ++gridRequestId.current;
      if (reset) {
        setLoadingGrid(true);
      } else {
        setLoadingMore(true);
      }

      try {
        const res =
          format === 'movie'
            ? await discoverMedia({
                type: 'movie',
                page: pageNum,
                certificationCountry: 'BR',
                certificationLte: ageRating,
                withGenres: '16,10751',
                withoutGenres: KIDS_BLOCKED_GENRES,
                sortBy: 'popularity.desc',
                lang: tmdbLang,
              })
            : await discoverMedia({
                type: 'tv',
                page: pageNum,
                withGenres: '10762,16',
                withoutGenres: KIDS_BLOCKED_GENRES,
                sortBy: 'popularity.desc',
                lang: tmdbLang,
              });

        if (reqId !== gridRequestId.current) return;

        setGridItems((prev) =>
          reset ? mergeUniqueMedia([], res.results) : mergeUniqueMedia(prev, res.results),
        );
        setGridPage(pageNum);
        setGridHasMore(pageNum < Math.min(res.total_pages || 1, 30) && res.results.length > 0);
      } catch (err) {
        console.error('[KidsHub] Falha ao carregar grade Kids:', err);
      } finally {
        if (reqId === gridRequestId.current) {
          setLoadingGrid(false);
          setLoadingMore(false);
        }
      }
    },
    [ageRating, format, tmdbLang],
  );

  useEffect(() => {
    void fetchGridPage(1, true);
  }, [fetchGridPage]);

  // Infinite Scroll
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !gridHasMore || loadingGrid || loadingMore || searchQuery.trim()) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void fetchGridPage(gridPage + 1, false);
        }
      },
      { rootMargin: '360px' },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [fetchGridPage, gridHasMore, gridPage, loadingGrid, loadingMore, searchQuery]);

  // 3. Busca rápida segura dentro da Área Kids (debounced)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    const reqId = ++searchRequestId.current;
    setSearching(true);

    const timer = window.setTimeout(() => {
      searchCatalogPaginated(trimmed, 1, tmdbLang)
        .then((res) => {
          if (reqId !== searchRequestId.current) return;
          const safe = res.results.filter(isSafeKidsItem);
          setSearchResults(safe);
          if (safe[0]) {
            scheduleActivateItem(safe[0], true);
          }
        })
        .catch(() => {
          if (reqId === searchRequestId.current) setSearchResults([]);
        })
        .finally(() => {
          if (reqId === searchRequestId.current) setSearching(false);
        });
    }, 350);

    return () => window.clearTimeout(timer);
  }, [scheduleActivateItem, searchQuery, tmdbLang]);

  // Mapa rápido para o IntersectionObserver de scroll (Mobile/Touch)
  const itemsByKeyRef = useRef<Map<string, MediaItem>>(new Map());
  useEffect(() => {
    const map = new Map<string, MediaItem>();
    [...featuredCartoons, ...featuredMovies, ...topRatedKids, ...gridItems, ...searchResults].forEach(
      (item) => {
        map.set(getItemKey(item), item);
      },
    );
    itemsByKeyRef.current = map;
  }, [featuredCartoons, featuredMovies, topRatedKids, gridItems, searchResults]);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const isCoarsePointer =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(hover: none), (pointer: coarse)').matches;
    if (!isCoarsePointer) return;

    const nodes = root.querySelectorAll<HTMLElement>('[data-hub-item-key]');
    if (nodes.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestEntry: IntersectionObserverEntry | null = null;
        for (const entry of entries) {
          if (entry.isIntersecting) {
            if (!bestEntry || entry.intersectionRatio > bestEntry.intersectionRatio) {
              bestEntry = entry;
            }
          }
        }
        if (bestEntry) {
          const key = (bestEntry.target as HTMLElement).dataset.hubItemKey;
          const found = key ? itemsByKeyRef.current.get(key) : undefined;
          if (found) {
            scheduleActivateItem(found, true);
          }
        }
      },
      {
        rootMargin: '-25% 0px -48% 0px',
        threshold: [0.45, 0.75],
      },
    );

    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [
    scheduleActivateItem,
    featuredCartoons.length,
    featuredMovies.length,
    topRatedKids.length,
    gridItems.length,
    searchResults.length,
    format,
    ageRating,
  ]);

  // Hero exclusivo de animações infantis
  const heroItems = useMemo(() => {
    const primary = format === 'movie' ? featuredMovies : featuredCartoons;
    const secondary = format === 'movie' ? featuredCartoons : featuredMovies;
    const pool = [...primary, ...secondary].filter((i) => Boolean(i.backdrop_path));
    return mergeUniqueMedia([], pool).slice(0, 5);
  }, [featuredCartoons, featuredMovies, format]);

  const safeHeroIndex = heroItems.length > 0 ? heroIndex % heroItems.length : 0;
  const heroItem = heroItems[safeHeroIndex];
  const heroBackdrop = heroItem ? getImageUrl(heroItem.backdrop_path, 'w1280') : null;
  const ambientRgb = useAmbientRgb(heroBackdrop, Boolean(heroBackdrop));

  useEffect(() => {
    if (!heroItem) return;
    if (!activeItem || !hasUserInteracted) {
      setActiveItem(heroItem);
    }
  }, [activeItem, hasUserInteracted, heroItem]);

  useEffect(() => {
    setBackdropFailed(false);
  }, [heroItem?.id, heroItem?.backdrop_path]);

  useEffect(() => {
    if (heroItems.length <= 1 || heroPaused || resolvingPlay) return;
    const timer = window.setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % heroItems.length);
    }, HERO_ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [heroItems.length, heroPaused, resolvingPlay]);

  const handleHeroQuickPlay = async () => {
    if (!heroItem || resolvingPlay) return;
    setResolvingPlay(true);
    try {
      const details = await getMediaDetails(heroItem.media_type, heroItem.id);
      if (details.imdb_id) {
        onPlay(heroItem, {
          tmdbId: heroItem.id,
          imdbId: details.imdb_id,
          type: heroItem.media_type,
          title: details.title || details.name || heroItem.title || heroItem.name || 'Kids',
          ...(heroItem.media_type === 'tv' ? { season: 1, episode: 1 } : {}),
        });
      } else {
        onSelect(heroItem);
      }
    } catch {
      onSelect(heroItem);
    } finally {
      setResolvingPlay(false);
    }
  };

  const activeAgeMeta = AGE_PILLS.find((p) => p.id === ageRating) ?? AGE_PILLS[2];
  const activeItemKey = activeItem ? getItemKey(activeItem) : null;
  const isSearchingKids = searchQuery.trim().length > 0;
  const heroTitle = heroItem ? heroItem.title || heroItem.name || 'Kids' : '';
  const heroYear = heroItem
    ? (heroItem.release_date || heroItem.first_air_date || '').slice(0, 4)
    : '';
  const heroScore = heroItem?.vote_average ? heroItem.vote_average.toFixed(1) : null;

  return (
    <motion.div
      ref={containerRef}
      key="tab-kids"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
      className="relative isolate min-h-screen"
    >
      {/* Fundo Dinâmico 4 Camadas GPU-accelerated reativo ao desenho/filme selecionado */}
      <DynamicHubBackdrop activeItem={activeItem ?? heroItem ?? null} variant="kids" />

      <div className="relative z-10">
        {/* Hero Banner Exclusivo Kids */}
        {loadingRails && heroItems.length === 0 ? (
          <div className="h-[56vh] w-full animate-pulse bg-white/[0.04] sm:h-[64vh]" />
        ) : heroItem ? (
          <section
            onMouseEnter={() => {
              setHeroPaused(true);
              scheduleActivateItem(heroItem, false);
            }}
            onMouseLeave={() => setHeroPaused(false)}
            style={{ '--ambient-rgb': ambientRgb } as CSSProperties}
            className="relative min-h-[56vh] w-full overflow-hidden sm:min-h-[64vh] lg:min-h-[68vh]"
          >
            <AnimatePresence mode="sync">
              {heroBackdrop && !backdropFailed && (
                <motion.img
                  key={`kids-hero-${heroItem.media_type}-${heroItem.id}`}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
                  src={heroBackdrop}
                  alt={heroTitle}
                  onError={(e) =>
                    handleTmdbImageError(e, heroItem.backdrop_path, 'w1280', () =>
                      setBackdropFailed(true),
                    )
                  }
                  className="animate-ken-burns absolute inset-0 h-full w-full object-cover object-center"
                />
              )}
            </AnimatePresence>

            {/* Brilho ambiente acolhedor (azul-celeste + turquesa + âmbar) */}
            <div
              className="animate-hero-breathe pointer-events-none absolute inset-0 transition-all duration-700"
              style={{
                background:
                  'radial-gradient(ellipse 80% 65% at 14% 78%, rgba(56, 189, 248, 0.30) 0%, transparent 62%), radial-gradient(ellipse 60% 55% at 86% 20%, rgba(251, 191, 36, 0.24) 0%, transparent 58%), radial-gradient(ellipse 60% 50% at 55% 88%, rgba(45, 212, 191, 0.22) 0%, transparent 60%), radial-gradient(ellipse 70% 55% at 30% 60%, rgba(var(--ambient-rgb), 0.24) 0%, transparent 70%)',
              }}
            />

            {/* Vinheta translúcida para fundir com o DynamicHubBackdrop */}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(to top, rgba(8, 22, 36, 0.92) 0%, rgba(8, 22, 36, 0.54) 44%, rgba(8, 22, 36, 0.14) 100%)',
              }}
            />
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(to right, rgba(8, 22, 36, 0.84) 0%, rgba(8, 22, 36, 0.44) 46%, transparent 100%)',
              }}
            />

            <div className="relative z-10 flex min-h-[56vh] flex-col justify-end px-5 pb-12 pt-[calc(max(var(--safe-top,0px),env(safe-area-inset-top,24px))+36px)] sm:min-h-[64vh] sm:px-10 sm:pb-14 lg:min-h-[68vh] lg:px-14">
              <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={`kids-content-${heroItem.media_type}-${heroItem.id}`}
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                    className="max-w-2xl"
                  >
                    <div className="mb-3.5 flex flex-wrap items-center gap-2.5 text-xs font-medium text-sky-100/80">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-300/35 bg-gradient-to-r from-sky-400/25 via-teal-400/20 to-amber-400/25 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-100 backdrop-blur-md">
                        <ShieldCheck className="h-3.5 w-3.5 text-teal-300" />
                        Área Kids · {activeAgeMeta.label}
                      </span>
                      <span className="uppercase tracking-[0.12em] text-white/85">
                        {heroItem.media_type === 'tv' ? 'Desenho' : 'Filme Infantil'}
                      </span>
                      {heroYear && (
                        <>
                          <span className="opacity-35">·</span>
                          <span className="tabular-nums">{heroYear}</span>
                        </>
                      )}
                      {heroScore && (
                        <>
                          <span className="opacity-35">·</span>
                          <span className="inline-flex items-center gap-1 text-white tabular-nums">
                            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                            {heroScore}
                          </span>
                        </>
                      )}
                    </div>

                    <h1 className="text-3xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl">
                      {heroTitle}
                    </h1>

                    {heroItem.overview && (
                      <p className="mt-3.5 line-clamp-3 max-w-xl text-sm leading-relaxed text-sky-50/80 sm:text-[15px]">
                        {heroItem.overview}
                      </p>
                    )}

                    <div className="mt-6 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={handleHeroQuickPlay}
                        disabled={resolvingPlay}
                        className="inline-flex h-11 items-center gap-2.5 rounded-2xl bg-gradient-to-r from-sky-400 via-teal-400 to-amber-400 px-6 text-sm font-bold text-zinc-950 shadow-lg shadow-sky-500/25 transition-all duration-200 hover:scale-[1.02] hover:brightness-105 active:scale-[0.97] disabled:cursor-wait disabled:opacity-75"
                      >
                        {resolvingPlay ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Play className="h-4 w-4 fill-current" />
                        )}
                        <span>{resolvingPlay ? 'Preparando...' : 'Assistir Agora'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onSelect(heroItem)}
                        className="inline-flex h-11 items-center gap-2 rounded-2xl border border-white/15 bg-black/45 px-5 text-sm font-medium text-white backdrop-blur-xl transition-all duration-200 hover:scale-[1.02] hover:border-teal-300/50 hover:bg-black/60 active:scale-[0.97]"
                      >
                        <Info className="h-4 w-4" />
                        <span>Ver Detalhes</span>
                      </button>
                    </div>
                  </motion.div>
                </AnimatePresence>

                {heroItems.length > 1 && (
                  <div
                    className="flex items-center gap-2 self-start sm:self-end"
                    role="tablist"
                    aria-label="Destaques Kids"
                  >
                    {heroItems.map((feat, idx) => {
                      const isActive = idx === safeHeroIndex;
                      return (
                        <button
                          key={`kids-dot-${feat.media_type}-${feat.id}`}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          aria-label={`Destaque ${idx + 1}`}
                          onClick={() => {
                            setHeroIndex(idx);
                            scheduleActivateItem(feat, false);
                          }}
                          className="group py-2 focus:outline-none"
                        >
                          <span
                            className={`block h-1.5 rounded-full transition-all duration-300 ${
                              isActive
                                ? 'w-9 bg-gradient-to-r from-sky-400 via-teal-400 to-amber-400'
                                : 'w-4 bg-white/35 group-hover:bg-white/70'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </section>
        ) : null}

        {/* Painel Superior Frosted Glass com safe-area-inset-top no Android */}
        <div className="relative z-20 px-5 pb-6 pt-[calc(max(var(--safe-top,0px),env(safe-area-inset-top,24px))+12px)] sm:px-10 md:pt-4 lg:px-14">
          <div className="flex flex-col gap-3.5 rounded-3xl border border-white/10 bg-black/45 p-4 shadow-2xl shadow-sky-950/25 backdrop-blur-xl lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              {/* Alternador Desenhos · Filmes */}
              <div className="inline-flex items-center gap-1 rounded-2xl border border-white/10 bg-black/45 p-1 backdrop-blur-md">
                <button
                  type="button"
                  onClick={() => setFormat('tv')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all ${
                    format === 'tv'
                      ? 'bg-gradient-to-r from-sky-400 to-teal-400 text-zinc-950 shadow-sm'
                      : 'text-sky-100/75 hover:text-white'
                  }`}
                >
                  <Tv className="h-3.5 w-3.5" />
                  Desenhos
                </button>
                <button
                  type="button"
                  onClick={() => setFormat('movie')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all ${
                    format === 'movie'
                      ? 'bg-gradient-to-r from-sky-400 to-amber-400 text-zinc-950 shadow-sm'
                      : 'text-sky-100/75 hover:text-white'
                  }`}
                >
                  <Film className="h-3.5 w-3.5" />
                  Filmes
                </button>
              </div>

              {/* Pílulas de Faixa Etária */}
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                {AGE_PILLS.map((pill) => {
                  const active = ageRating === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setAgeRating(pill.id)}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all ${
                        active
                          ? `border-transparent bg-gradient-to-r ${pill.tone} shadow-sm`
                          : 'border-white/10 bg-white/[0.06] text-sky-100/80 hover:border-sky-300/45 hover:text-white'
                      }`}
                    >
                      <span
                        className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold ${
                          active ? 'bg-black/15 text-zinc-950' : 'bg-white/10 text-white'
                        }`}
                      >
                        {pill.badge}
                      </span>
                      {pill.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Busca Rápida Segura dentro da Área Kids */}
            <div className="relative w-full lg:w-72">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-sky-300" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar desenho ou filme infantil..."
                aria-label="Buscar conteúdo infantil"
                className="h-10 w-full rounded-2xl border border-white/15 bg-black/45 pl-10 pr-9 text-xs text-white placeholder:text-sky-100/55 focus:border-teal-400/60 focus:outline-none focus:ring-2 focus:ring-teal-400/20"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpar busca infantil"
                  className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-sky-100/70 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Resultados da Busca Segura Kids */}
        {isSearchingKids ? (
          <section className="px-5 pt-2 sm:px-10 lg:px-14">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-teal-400" />
                <h2 className="text-lg font-semibold text-white sm:text-xl">
                  Busca Kids: &ldquo;{searchQuery.trim()}&rdquo;
                </h2>
              </div>
              <span className="rounded-full border border-teal-400/35 bg-teal-500/15 px-3 py-1 text-[11px] font-medium text-teal-200">
                Filtro infantil ativo
              </span>
            </div>

            {searching ? (
              <div className="flex items-center justify-center py-16 text-sm text-sky-100/80">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-sky-400" />
                Procurando títulos seguros...
              </div>
            ) : searchResults.length === 0 ? (
              <div className="rounded-3xl border border-white/10 bg-black/45 px-6 py-16 text-center backdrop-blur-xl">
                <p className="text-sm font-medium text-white">
                  Nenhum desenho ou filme infantil encontrado para &ldquo;{searchQuery.trim()}&rdquo;.
                </p>
                <p className="mt-1.5 text-xs text-sky-100/70">
                  Títulos fora dos gêneros Animação, Família ou Infantil ficam automaticamente ocultos nesta área.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 sm:gap-x-5 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {searchResults.map((item, idx) => {
                  const key = getItemKey(item);
                  return (
                    <MediaCard
                      key={key}
                      item={item}
                      index={idx}
                      userRating={ratings[key]}
                      inWatchlist={watchlistKeys.has(key)}
                      onToggleWatchlist={onToggleWatchlist}
                      onSelect={onSelect}
                      onActivate={scheduleActivateItem}
                      isActive={activeItemKey === key}
                      dataHubItemKey={key}
                      className={KIDS_CARD_ROUNDED_CLASS}
                    />
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          <>
            {/* Trilhos Temáticos Kids Deduplicados */}
            <div className={`space-y-11 pb-12 sm:space-y-12 ${KIDS_CARD_ROUNDED_CLASS}`}>
              <MediaRow
                title="Desenhos Favoritos"
                items={featuredCartoons}
                ratings={ratings}
                watchlistKeys={watchlistKeys}
                onToggleWatchlist={onToggleWatchlist}
                onSelect={onSelect}
                onViewAll={() => setFormat('tv')}
                activeItemKey={activeItemKey}
                onActivateItem={scheduleActivateItem}
              />

              <MediaRow
                title={`Filmes para Família (${activeAgeMeta.label})`}
                items={featuredMovies}
                ratings={ratings}
                watchlistKeys={watchlistKeys}
                onToggleWatchlist={onToggleWatchlist}
                onSelect={onSelect}
                onViewAll={() => setFormat('movie')}
                activeItemKey={activeItemKey}
                onActivateItem={scheduleActivateItem}
              />

              <MediaRow
                title="Clássicos e Muito Bem Avaliados"
                items={topRatedKids}
                ratings={ratings}
                watchlistKeys={watchlistKeys}
                onToggleWatchlist={onToggleWatchlist}
                onSelect={onSelect}
                activeItemKey={activeItemKey}
                onActivateItem={scheduleActivateItem}
              />
            </div>

            {/* Grade Infinita Kids */}
            <section className="px-5 pt-2 sm:px-10 lg:px-14">
              <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Sparkles className="h-5 w-5 text-amber-400" />
                  <h2 className="text-lg font-semibold tracking-tight text-white sm:text-xl">
                    {format === 'tv'
                      ? 'Explorar Desenhos & Séries Kids'
                      : `Explorar Filmes Infantis · ${activeAgeMeta.label}`}
                  </h2>
                </div>
                <span className="text-xs text-sky-100/75 tabular-nums">
                  {gridItems.length > 0 ? `${gridItems.length} títulos seguros` : ''}
                </span>
              </div>

              {loadingGrid && gridItems.length === 0 ? (
                <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 sm:gap-x-5 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                  {Array.from({ length: 12 }).map((_, i) => (
                    <div
                      key={i}
                      className="aspect-[2/3] w-full animate-pulse rounded-2xl bg-black/40 ring-1 ring-white/10"
                    />
                  ))}
                </div>
              ) : gridItems.length === 0 ? (
                <div className="rounded-3xl border border-white/10 bg-black/45 px-6 py-16 text-center text-sm text-sky-100/75 backdrop-blur-xl">
                  Nenhum título encontrado para esta classificação no momento.
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 sm:gap-x-5 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                  {gridItems.map((item, idx) => {
                    const key = getItemKey(item);
                    return (
                      <MediaCard
                        key={key}
                        item={item}
                        index={idx % 12}
                        userRating={ratings[key]}
                        inWatchlist={watchlistKeys.has(key)}
                        onToggleWatchlist={onToggleWatchlist}
                        onSelect={onSelect}
                        onActivate={scheduleActivateItem}
                        isActive={activeItemKey === key}
                        dataHubItemKey={key}
                        className={KIDS_CARD_ROUNDED_CLASS}
                      />
                    );
                  })}
                </div>
              )}

              <div ref={sentinelRef} className="flex items-center justify-center py-10">
                {loadingMore ? (
                  <span className="inline-flex items-center gap-2 text-xs font-medium text-sky-300">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Carregando mais títulos Kids...
                  </span>
                ) : gridHasMore && gridItems.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => void fetchGridPage(gridPage + 1, false)}
                    className="rounded-2xl border border-sky-400/35 bg-black/45 px-5 py-2.5 text-xs font-semibold text-sky-200 backdrop-blur-xl transition-colors hover:bg-sky-500/20"
                  >
                    Carregar mais títulos Kids
                  </button>
                ) : null}
              </div>
            </section>
          </>
        )}
      </div>
    </motion.div>
  );
}
