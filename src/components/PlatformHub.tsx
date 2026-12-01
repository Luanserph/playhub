import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Film, Flame, Info, Loader2, Play, Star, Tv } from 'lucide-react';
import { STREAMING_PLATFORMS, type PlatformConfig, type PlatformId } from '../config/platforms';
import {
  discoverMedia,
  getImageUrl,
  getMediaDetails,
  handleTmdbImageError,
} from '../services/tmdb';
import type { MediaItem, PlayRequest } from '../types/media';
import { useAmbientRgb } from '../utils/ambientColor';
import { DynamicHubBackdrop } from './DynamicHubBackdrop';
import { MediaCard } from './MediaCard';
import { MediaRow } from './MediaRow';
import { PlatformLogo } from './PlatformLogos';

type PlatformFormat = 'all' | 'movie' | 'tv';

interface PlatformHubProps {
  platform: PlatformConfig;
  tmdbLang: string;
  ratings: Record<string, number>;
  watchlistKeys: Set<string>;
  onToggleWatchlist: (item: MediaItem) => void;
  onSelect: (item: MediaItem) => void;
  onPlay: (item: MediaItem, req: PlayRequest) => void;
  onBackHome: () => void;
  onSelectPlatform: (id: PlatformId) => void;
}

const FORMAT_OPTIONS: { id: PlatformFormat; label: string }[] = [
  { id: 'all', label: 'Tudo' },
  { id: 'movie', label: 'Filmes' },
  { id: 'tv', label: 'Séries' },
];

const HERO_ROTATE_MS = 7500;
const ACTIVATE_DEBOUNCE_MS = 150;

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

export function PlatformHub({
  platform,
  tmdbLang,
  ratings,
  watchlistKeys,
  onToggleWatchlist,
  onSelect,
  onPlay,
  onBackHome,
  onSelectPlatform,
}: PlatformHubProps) {
  const [format, setFormat] = useState<PlatformFormat>('all');

  // Trilhos temáticos deduplicados
  const [loadingRails, setLoadingRails] = useState(true);
  const [trendingRail, setTrendingRail] = useState<MediaItem[]>([]);
  const [moviesRail, setMoviesRail] = useState<MediaItem[]>([]);
  const [tvRail, setTvRail] = useState<MediaItem[]>([]);
  const [topRatedRail, setTopRatedRail] = useState<MediaItem[]>([]);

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

  // Item ativo para o DynamicHubBackdrop
  const [activeItem, setActiveItem] = useState<MediaItem | null>(null);
  const [hasUserInteracted, setHasUserInteracted] = useState(false);
  const activateTimerRef = useRef<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const gridRequestId = useRef(0);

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

  // Reseta estado visual ao trocar de plataforma
  useEffect(() => {
    setFormat('all');
    setHeroIndex(0);
    setHasUserInteracted(false);
    setActiveItem(null);
  }, [platform.id]);

  // 1. Carrega os 4 trilhos temáticos deduplicados
  useEffect(() => {
    let active = true;
    setLoadingRails(true);

    const common = {
      watchProviders: platform.providerId,
      watchRegion: platform.region,
      lang: tmdbLang,
    };

    Promise.all([
      discoverMedia({ ...common, type: 'tv', sortBy: 'popularity.desc', page: 1 }),
      discoverMedia({ ...common, type: 'movie', sortBy: 'popularity.desc', page: 1 }),
      discoverMedia({ ...common, type: 'movie', sortBy: 'popularity.desc', page: 2 }),
      discoverMedia({ ...common, type: 'tv', sortBy: 'popularity.desc', page: 2 }),
      discoverMedia({ ...common, type: 'movie', sortBy: 'vote_average.desc', page: 1 }),
      discoverMedia({ ...common, type: 'tv', sortBy: 'vote_average.desc', page: 1 }),
    ])
      .then(([tvPop1, moviePop1, moviePop2, tvPop2, movieTop, tvTop]) => {
        if (!active) return;
        const usedKeys = new Set<string>();

        // Em Alta: intercala séries e filmes mais populares
        const mixedTrending: MediaItem[] = [];
        const maxLen = Math.max(tvPop1.results.length, moviePop1.results.length);
        for (let i = 0; i < maxLen; i++) {
          if (tvPop1.results[i]) mixedTrending.push(tvPop1.results[i]);
          if (moviePop1.results[i]) mixedTrending.push(moviePop1.results[i]);
        }

        const railTrending = dedupeRail(mixedTrending, usedKeys, 10);
        const railMovies = dedupeRail([...moviePop1.results, ...moviePop2.results], usedKeys, 10);
        const railTv = dedupeRail([...tvPop1.results, ...tvPop2.results], usedKeys, 10);
        const mixedTop: MediaItem[] = [];
        const maxTop = Math.max(movieTop.results.length, tvTop.results.length);
        for (let i = 0; i < maxTop; i++) {
          if (movieTop.results[i]) mixedTop.push(movieTop.results[i]);
          if (tvTop.results[i]) mixedTop.push(tvTop.results[i]);
        }
        const railTopRated = dedupeRail(mixedTop, usedKeys, 10);

        setTrendingRail(railTrending);
        setMoviesRail(railMovies);
        setTvRail(railTv);
        setTopRatedRail(railTopRated);
      })
      .catch((err) => {
        console.error(`[PlatformHub:${platform.id}] Falha ao carregar trilhos:`, err);
      })
      .finally(() => {
        if (active) setLoadingRails(false);
      });

    return () => {
      active = false;
    };
  }, [platform.id, platform.providerId, platform.region, tmdbLang]);

  // 2. Grade infinita de exploração
  const fetchGridPage = useCallback(
    async (pageNum: number, reset: boolean) => {
      const reqId = ++gridRequestId.current;
      if (reset) {
        setLoadingGrid(true);
      } else {
        setLoadingMore(true);
      }

      try {
        const common = {
          watchProviders: platform.providerId,
          watchRegion: platform.region,
          sortBy: 'popularity.desc' as const,
          lang: tmdbLang,
        };

        let fetched: MediaItem[] = [];
        let hasMore = false;

        if (format === 'all') {
          const [movieRes, tvRes] = await Promise.all([
            discoverMedia({ ...common, type: 'movie', page: pageNum }),
            discoverMedia({ ...common, type: 'tv', page: pageNum }),
          ]);
          const maxLen = Math.max(movieRes.results.length, tvRes.results.length);
          for (let i = 0; i < maxLen; i++) {
            if (movieRes.results[i]) fetched.push(movieRes.results[i]);
            if (tvRes.results[i]) fetched.push(tvRes.results[i]);
          }
          hasMore =
            pageNum < Math.min(movieRes.total_pages || 1, 20) ||
            pageNum < Math.min(tvRes.total_pages || 1, 20);
        } else {
          const res = await discoverMedia({ ...common, type: format, page: pageNum });
          fetched = res.results;
          hasMore = pageNum < Math.min(res.total_pages || 1, 30);
        }

        if (reqId !== gridRequestId.current) return;

        setGridItems((prev) =>
          reset ? mergeUniqueMedia([], fetched) : mergeUniqueMedia(prev, fetched),
        );
        setGridPage(pageNum);
        setGridHasMore(hasMore && fetched.length > 0);
      } catch (err) {
        console.error(`[PlatformHub:${platform.id}] Falha ao carregar grade:`, err);
      } finally {
        if (reqId === gridRequestId.current) {
          setLoadingGrid(false);
          setLoadingMore(false);
        }
      }
    },
    [format, platform.id, platform.providerId, platform.region, tmdbLang],
  );

  useEffect(() => {
    void fetchGridPage(1, true);
  }, [fetchGridPage]);

  // Infinite Scroll
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !gridHasMore || loadingGrid || loadingMore) return;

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
  }, [fetchGridPage, gridHasMore, gridPage, loadingGrid, loadingMore]);

  // Mobile/Touch: rastreia card visível no scroll vertical
  const itemsByKeyRef = useRef<Map<string, MediaItem>>(new Map());
  useEffect(() => {
    const map = new Map<string, MediaItem>();
    [...trendingRail, ...moviesRail, ...tvRail, ...topRatedRail, ...gridItems].forEach((item) => {
      map.set(getItemKey(item), item);
    });
    itemsByKeyRef.current = map;
  }, [trendingRail, moviesRail, tvRail, topRatedRail, gridItems]);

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
    trendingRail.length,
    moviesRail.length,
    tvRail.length,
    topRatedRail.length,
    gridItems.length,
    format,
  ]);

  // Hero rotativo
  const heroItems = useMemo(() => {
    const pool = [...trendingRail, ...moviesRail, ...tvRail].filter((i) => Boolean(i.backdrop_path));
    return mergeUniqueMedia([], pool).slice(0, 5);
  }, [trendingRail, moviesRail, tvRail]);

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
          title: details.title || details.name || heroItem.title || heroItem.name || platform.name,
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

  const activeItemKey = activeItem ? getItemKey(activeItem) : null;
  const heroTitle = heroItem ? heroItem.title || heroItem.name || platform.name : '';
  const heroYear = heroItem
    ? (heroItem.release_date || heroItem.first_air_date || '').slice(0, 4)
    : '';
  const heroScore = heroItem?.vote_average ? heroItem.vote_average.toFixed(1) : null;

  return (
    <motion.div
      ref={containerRef}
      key={`tab-platform-${platform.id}`}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
      className="relative isolate min-h-screen"
    >
      {/* Fundo Dinâmico 4 Camadas exclusivo da plataforma */}
      <DynamicHubBackdrop
        activeItem={activeItem ?? heroItem ?? null}
        variant="platform"
        platformTheme={platform}
      />

      <div className="relative z-10">
        {/* Hero Banner exclusivo da plataforma */}
        {loadingRails && heroItems.length === 0 ? (
          <div className="h-[58vh] w-full animate-pulse bg-white/[0.04] sm:h-[66vh]" />
        ) : heroItem ? (
          <section
            onMouseEnter={() => {
              setHeroPaused(true);
              scheduleActivateItem(heroItem, false);
            }}
            onMouseLeave={() => setHeroPaused(false)}
            style={{ '--ambient-rgb': ambientRgb } as CSSProperties}
            className="relative min-h-[58vh] w-full overflow-hidden sm:min-h-[66vh] lg:min-h-[70vh]"
          >
            <AnimatePresence mode="sync">
              {heroBackdrop && !backdropFailed && (
                <motion.img
                  key={`plat-hero-${platform.id}-${heroItem.media_type}-${heroItem.id}`}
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

            {/* Aurora Ambilight com a cor oficial da marca */}
            <div
              className="animate-hero-breathe pointer-events-none absolute inset-0 transition-all duration-700"
              style={{
                background: `radial-gradient(ellipse 75% 65% at 15% 80%, rgba(${platform.primaryRgb}, 0.34) 0%, transparent 62%), radial-gradient(ellipse 55% 55% at 85% 22%, rgba(${platform.secondaryRgb}, 0.24) 0%, transparent 58%), radial-gradient(ellipse 70% 55% at 30% 60%, rgba(var(--ambient-rgb), 0.24) 0%, transparent 70%)`,
              }}
            />

            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: `linear-gradient(to top, rgba(${platform.veilRgb}, 0.94) 0%, rgba(${platform.veilRgb}, 0.54) 44%, rgba(${platform.veilRgb}, 0.16) 100%)`,
              }}
            />
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: `linear-gradient(to right, rgba(${platform.veilRgb}, 0.88) 0%, rgba(${platform.veilRgb}, 0.45) 46%, transparent 100%)`,
              }}
            />

            {/* Marca d'água tipográfica sutil da plataforma */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute right-4 top-6 select-none font-black uppercase leading-none tracking-[-0.04em] opacity-[0.06] sm:right-10 sm:top-8 lg:right-14"
              style={{
                fontSize: 'clamp(3.8rem, 11vw, 9.5rem)',
                color: platform.accentHex,
              }}
            >
              {platform.watermark}
            </div>

            <div className="relative z-10 flex min-h-[58vh] flex-col justify-end px-5 pb-12 pt-[calc(max(var(--safe-top,0px),env(safe-area-inset-top,24px))+32px)] sm:min-h-[66vh] sm:px-10 sm:pb-14 lg:min-h-[70vh] lg:px-14">
              <div className="mb-auto pb-6">
                <button
                  type="button"
                  onClick={onBackHome}
                  className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/45 px-3.5 py-1.5 text-xs font-medium text-white/90 backdrop-blur-xl transition-colors hover:bg-white/15 hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Voltar ao Início</span>
                </button>
              </div>

              <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={`plat-content-${platform.id}-${heroItem.media_type}-${heroItem.id}`}
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                    className="max-w-2xl"
                  >
                    <div className="mb-3.5 flex flex-wrap items-center gap-2.5 text-xs font-medium text-zinc-300">
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] backdrop-blur-md"
                        style={{
                          borderColor: `rgba(${platform.primaryRgb}, 0.45)`,
                          backgroundColor: `rgba(${platform.primaryRgb}, 0.20)`,
                          color: '#FFFFFF',
                        }}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: platform.accentHex }}
                        />
                        {platform.name}
                      </span>
                      <span className="uppercase tracking-[0.12em] text-white/85">
                        {heroItem.media_type === 'tv' ? 'Série' : 'Filme'}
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
                            <Star className="h-3.5 w-3.5 fill-[#E5A93C] text-[#E5A93C]" />
                            {heroScore}
                          </span>
                        </>
                      )}
                    </div>

                    <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-5xl lg:text-6xl">
                      {heroTitle}
                    </h1>

                    {heroItem.overview && (
                      <p className="mt-3.5 line-clamp-3 max-w-xl text-sm leading-relaxed text-zinc-300 sm:text-[15px]">
                        {heroItem.overview}
                      </p>
                    )}

                    <div className="mt-6 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={handleHeroQuickPlay}
                        disabled={resolvingPlay}
                        style={{
                          background: `linear-gradient(135deg, ${platform.accentHex}, ${platform.secondaryHex})`,
                          boxShadow: `0 10px 28px -8px rgba(${platform.primaryRgb}, 0.55)`,
                        }}
                        className={`inline-flex h-11 items-center gap-2.5 rounded-xl px-6 text-sm font-semibold transition-all duration-200 hover:scale-[1.02] hover:brightness-110 active:scale-[0.97] disabled:cursor-wait disabled:opacity-75 ${
                          platform.buttonTextDark ? 'text-zinc-950' : 'text-white'
                        }`}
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
                        className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/15 bg-black/45 px-5 text-sm font-medium text-white backdrop-blur-xl transition-all duration-200 hover:scale-[1.02] hover:bg-black/60 active:scale-[0.97]"
                      >
                        <Info className="h-4 w-4" />
                        <span>Mais Detalhes</span>
                      </button>
                    </div>
                  </motion.div>
                </AnimatePresence>

                {heroItems.length > 1 && (
                  <div
                    className="flex items-center gap-2 self-start sm:self-end"
                    role="tablist"
                    aria-label={`Destaques ${platform.name}`}
                  >
                    {heroItems.map((feat, idx) => {
                      const isActive = idx === safeHeroIndex;
                      return (
                        <button
                          key={`plat-dot-${feat.media_type}-${feat.id}`}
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
                            style={
                              isActive
                                ? {
                                    background: `linear-gradient(90deg, ${platform.accentHex}, ${platform.secondaryHex})`,
                                  }
                                : undefined
                            }
                            className={`block h-1 rounded-full transition-all duration-300 ${
                              isActive ? 'w-9' : 'w-4 bg-white/35 group-hover:bg-white/70'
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

        {/* Barra de Controles Frosted Glass: Tudo · Filmes · Séries + Troca rápida de plataforma */}
        <div className="relative z-20 px-5 pb-6 pt-[calc(max(var(--safe-top,0px),env(safe-area-inset-top,24px))+12px)] sm:px-10 md:pt-4 lg:px-14">
          <div className="flex flex-col gap-3.5 rounded-2xl border border-white/10 bg-black/45 p-3.5 shadow-2xl backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between sm:p-4">
            <div className="inline-flex w-fit items-center gap-1 rounded-xl border border-white/10 bg-black/45 p-1 backdrop-blur-md">
              {FORMAT_OPTIONS.map((opt) => {
                const active = format === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFormat(opt.id)}
                    style={
                      active
                        ? {
                            background: `linear-gradient(135deg, ${platform.accentHex}, ${platform.secondaryHex})`,
                          }
                        : undefined
                    }
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                      active
                        ? platform.buttonTextDark
                          ? 'text-zinc-950 shadow-sm'
                          : 'text-white shadow-sm'
                        : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    {opt.id === 'movie' && <Film className="h-3.5 w-3.5" />}
                    {opt.id === 'tv' && <Tv className="h-3.5 w-3.5" />}
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Pílulas rápidas com logos SVG para trocar de plataforma */}
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:pb-0">
              {STREAMING_PLATFORMS.map((p) => {
                const active = p.id === platform.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectPlatform(p.id)}
                    title={p.name}
                    data-active={active ? 'true' : undefined}
                    style={
                      {
                        '--brand-color': p.accentHex,
                        '--brand-rgb': p.primaryRgb,
                        ...(active
                          ? { backgroundColor: `rgba(${p.primaryRgb}, 0.18)` }
                          : {}),
                      } as CSSProperties
                    }
                    className={`ph-brand-tile flex h-9 shrink-0 items-center justify-center rounded-xl border px-3 transition-all duration-300 focus:outline-none ${
                      active
                        ? 'text-white'
                        : 'border-white/10 bg-white/[0.04] text-white/70 hover:bg-white/[0.08]'
                    }`}
                  >
                    <PlatformLogo
                      id={p.id}
                      className="ph-brand-logo h-5 max-w-[84px] w-auto transition-all duration-300"
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Trilhos Temáticos Deduplicados (exibidos quando filtro = Tudo) */}
        {format === 'all' && (
          <div className="space-y-11 pb-12 sm:space-y-12">
            <MediaRow
              title={`Em Alta no ${platform.shortName}`}
              items={trendingRail}
              ratings={ratings}
              watchlistKeys={watchlistKeys}
              onToggleWatchlist={onToggleWatchlist}
              onSelect={onSelect}
              activeItemKey={activeItemKey}
              onActivateItem={scheduleActivateItem}
            />

            <MediaRow
              title={`Filmes no ${platform.shortName}`}
              items={moviesRail}
              ratings={ratings}
              watchlistKeys={watchlistKeys}
              onToggleWatchlist={onToggleWatchlist}
              onSelect={onSelect}
              onViewAll={() => setFormat('movie')}
              activeItemKey={activeItemKey}
              onActivateItem={scheduleActivateItem}
            />

            <MediaRow
              title={`Séries no ${platform.shortName}`}
              items={tvRail}
              ratings={ratings}
              watchlistKeys={watchlistKeys}
              onToggleWatchlist={onToggleWatchlist}
              onSelect={onSelect}
              onViewAll={() => setFormat('tv')}
              activeItemKey={activeItemKey}
              onActivateItem={scheduleActivateItem}
            />

            <MediaRow
              title="Mais Bem Avaliados"
              items={topRatedRail}
              ratings={ratings}
              watchlistKeys={watchlistKeys}
              onToggleWatchlist={onToggleWatchlist}
              onSelect={onSelect}
              activeItemKey={activeItemKey}
              onActivateItem={scheduleActivateItem}
            />
          </div>
        )}

        {/* Grade Infinita da Plataforma */}
        <section className="px-5 pt-2 sm:px-10 lg:px-14">
          <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Flame className="h-5 w-5" style={{ color: platform.accentHex }} />
              <h2 className="text-lg font-semibold tracking-tight text-white sm:text-xl">
                {format === 'movie'
                  ? `Catálogo de Filmes · ${platform.name}`
                  : format === 'tv'
                    ? `Catálogo de Séries · ${platform.name}`
                    : `Explorar ${platform.name}`}
              </h2>
            </div>
            <span className="text-xs text-zinc-300 tabular-nums">
              {gridItems.length > 0 ? `${gridItems.length} títulos carregados` : ''}
            </span>
          </div>

          {loadingGrid && gridItems.length === 0 ? (
            <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 sm:gap-x-5 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {Array.from({ length: 12 }).map((_, i) => (
                <div
                  key={i}
                  className="aspect-[2/3] w-full animate-pulse rounded-xl bg-black/40 ring-1 ring-white/10"
                />
              ))}
            </div>
          ) : gridItems.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-black/45 px-6 py-16 text-center text-sm text-zinc-300 backdrop-blur-xl">
              Nenhum título encontrado para {platform.name} neste filtro.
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
                  />
                );
              })}
            </div>
          )}

          <div ref={sentinelRef} className="flex items-center justify-center py-10">
            {loadingMore ? (
              <span className="inline-flex items-center gap-2 text-xs font-medium text-white/80">
                <Loader2 className="h-4 w-4 animate-spin" />
                Carregando mais títulos...
              </span>
            ) : gridHasMore && gridItems.length > 0 ? (
              <button
                type="button"
                onClick={() => void fetchGridPage(gridPage + 1, false)}
                style={{ borderColor: `rgba(${platform.primaryRgb}, 0.45)` }}
                className="rounded-xl border bg-black/45 px-5 py-2.5 text-xs font-semibold text-white backdrop-blur-xl transition-colors hover:bg-white/10"
              >
                Carregar mais títulos
              </button>
            ) : null}
          </div>
        </section>
      </div>
    </motion.div>
  );
}
