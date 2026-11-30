import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Film, Flame, Info, Loader2, Play, Sparkles, Star, Tv } from 'lucide-react';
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

type AnimeFormat = 'all' | 'tv' | 'movie';
type AnimeSubgenre = 'all' | 'action' | 'fantasy' | 'seinen' | 'scifi' | 'comedy';

interface AnimeHubProps {
  tmdbLang: string;
  ratings: Record<string, number>;
  watchlistKeys: Set<string>;
  onToggleWatchlist: (item: MediaItem) => void;
  onSelect: (item: MediaItem) => void;
  onPlay: (item: MediaItem, req: PlayRequest) => void;
}

const FORMAT_OPTIONS: { id: AnimeFormat; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'tv', label: 'Séries' },
  { id: 'movie', label: 'Filmes' },
];

const SUBGENRE_OPTIONS: {
  id: AnimeSubgenre;
  label: string;
  tvGenres: string;
  movieGenres: string;
}[] = [
  { id: 'all', label: 'Explorar tudo', tvGenres: '16', movieGenres: '16' },
  { id: 'action', label: 'Ação & Shonen', tvGenres: '16,10759', movieGenres: '16,28' },
  { id: 'fantasy', label: 'Fantasia', tvGenres: '16,10765', movieGenres: '16,14' },
  { id: 'seinen', label: 'Seinen / Sombrios', tvGenres: '16,9648', movieGenres: '16,53' },
  { id: 'scifi', label: 'Sci-Fi', tvGenres: '16,10765', movieGenres: '16,878' },
  { id: 'comedy', label: 'Comédia', tvGenres: '16,35', movieGenres: '16,35' },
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

/**
 * Deduplica os itens já exibidos nas fileiras anteriores sempre que houver
 * resultados suficientes, evitando repetições no início de trilhos adjacentes.
 */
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

export function AnimeHub({
  tmdbLang,
  ratings,
  watchlistKeys,
  onToggleWatchlist,
  onSelect,
  onPlay,
}: AnimeHubProps) {
  const [format, setFormat] = useState<AnimeFormat>('all');
  const [subgenre, setSubgenre] = useState<AnimeSubgenre>('all');

  // Trilhos temáticos da abertura (já deduplicados entre si)
  const [loadingRails, setLoadingRails] = useState(true);
  const [trendingAnimes, setTrendingAnimes] = useState<MediaItem[]>([]);
  const [actionAnimes, setActionAnimes] = useState<MediaItem[]>([]);
  const [animeMovies, setAnimeMovies] = useState<MediaItem[]>([]);
  const [seinenAnimes, setSeinenAnimes] = useState<MediaItem[]>([]);
  const [classicAnimes, setClassicAnimes] = useState<MediaItem[]>([]);

  // Grade infinita de exploração
  const [gridItems, setGridItems] = useState<MediaItem[]>([]);
  const [gridPage, setGridPage] = useState(1);
  const [gridHasMore, setGridHasMore] = useState(true);
  const [loadingGrid, setLoadingGrid] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  // Hero rotativo exclusivo
  const [heroIndex, setHeroIndex] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [resolvingPlay, setResolvingPlay] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);

  // Item ativo que guia o DynamicHubBackdrop (desktop hover/focus + mobile scroll)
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

  // 1. Carregar trilhos temáticos iniciais com deduplicação entre fileiras adjacentes
  useEffect(() => {
    let active = true;
    setLoadingRails(true);

    Promise.all([
      discoverMedia({
        type: 'tv',
        genreId: 16,
        originalLanguage: 'ja',
        sortBy: 'popularity.desc',
        lang: tmdbLang,
      }),
      discoverMedia({
        type: 'tv',
        withGenres: '16,10759',
        originalLanguage: 'ja',
        sortBy: 'popularity.desc',
        lang: tmdbLang,
      }),
      discoverMedia({
        type: 'tv',
        page: 2,
        withGenres: '16,10759',
        originalLanguage: 'ja',
        sortBy: 'popularity.desc',
        lang: tmdbLang,
      }),
      discoverMedia({
        type: 'movie',
        genreId: 16,
        originalLanguage: 'ja',
        sortBy: 'popularity.desc',
        lang: tmdbLang,
      }),
      discoverMedia({
        type: 'tv',
        withGenres: '16,9648',
        originalLanguage: 'ja',
        sortBy: 'vote_average.desc',
        lang: tmdbLang,
      }),
      discoverMedia({
        type: 'tv',
        genreId: 16,
        originalLanguage: 'ja',
        sortBy: 'vote_average.desc',
        lang: tmdbLang,
      }),
      discoverMedia({
        type: 'tv',
        page: 2,
        genreId: 16,
        originalLanguage: 'ja',
        sortBy: 'vote_average.desc',
        lang: tmdbLang,
      }),
    ])
      .then(
        ([
          trendingRes,
          actionRes1,
          actionRes2,
          moviesRes,
          seinenRes,
          classicsRes1,
          classicsRes2,
        ]) => {
          if (!active) return;
          const usedKeys = new Set<string>();
          const railTrending = dedupeRail(trendingRes.results, usedKeys, 10);
          const railAction = dedupeRail(
            [...actionRes1.results, ...actionRes2.results],
            usedKeys,
            10,
          );
          const railMovies = dedupeRail(moviesRes.results, usedKeys, 10);
          const railSeinen = dedupeRail(seinenRes.results, usedKeys, 8);
          const railClassics = dedupeRail(
            [...classicsRes1.results, ...classicsRes2.results],
            usedKeys,
            10,
          );

          setTrendingAnimes(railTrending);
          setActionAnimes(railAction);
          setAnimeMovies(railMovies);
          setSeinenAnimes(railSeinen);
          setClassicAnimes(railClassics);
        },
      )
      .catch((err) => {
        console.error('[AnimeHub] Falha ao carregar trilhos:', err);
      })
      .finally(() => {
        if (active) setLoadingRails(false);
      });

    return () => {
      active = false;
    };
  }, [tmdbLang]);

  // 2. Buscar página da grade infinita conforme formato + subgênero
  const activeSubgenreCfg = useMemo(
    () => SUBGENRE_OPTIONS.find((s) => s.id === subgenre) ?? SUBGENRE_OPTIONS[0],
    [subgenre],
  );

  const fetchGridPage = useCallback(
    async (pageNum: number, reset: boolean) => {
      const reqId = ++gridRequestId.current;
      if (reset) {
        setLoadingGrid(true);
      } else {
        setLoadingMore(true);
      }

      try {
        const sortBy = subgenre === 'seinen' ? 'vote_count.desc' : 'popularity.desc';
        let fetched: MediaItem[] = [];
        let hasMore = false;

        if (format === 'all') {
          const [tvRes, movieRes] = await Promise.all([
            discoverMedia({
              type: 'tv',
              page: pageNum,
              withGenres: activeSubgenreCfg.tvGenres,
              originalLanguage: 'ja',
              sortBy,
              lang: tmdbLang,
            }),
            discoverMedia({
              type: 'movie',
              page: pageNum,
              withGenres: activeSubgenreCfg.movieGenres,
              originalLanguage: 'ja',
              sortBy,
              lang: tmdbLang,
            }),
          ]);

          const maxLen = Math.max(tvRes.results.length, movieRes.results.length);
          for (let i = 0; i < maxLen; i++) {
            if (tvRes.results[i]) fetched.push(tvRes.results[i]);
            if (movieRes.results[i]) fetched.push(movieRes.results[i]);
          }
          hasMore =
            pageNum < Math.min(tvRes.total_pages || 1, 20) ||
            pageNum < Math.min(movieRes.total_pages || 1, 20);
        } else {
          const res = await discoverMedia({
            type: format,
            page: pageNum,
            withGenres:
              format === 'tv' ? activeSubgenreCfg.tvGenres : activeSubgenreCfg.movieGenres,
            originalLanguage: 'ja',
            sortBy,
            lang: tmdbLang,
          });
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
        console.error('[AnimeHub] Falha ao carregar grade:', err);
      } finally {
        if (reqId === gridRequestId.current) {
          setLoadingGrid(false);
          setLoadingMore(false);
        }
      }
    },
    [activeSubgenreCfg, format, subgenre, tmdbLang],
  );

  useEffect(() => {
    void fetchGridPage(1, true);
  }, [fetchGridPage]);

  // Infinite Scroll com IntersectionObserver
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

  // Mapa rápido de todos os itens para o IntersectionObserver de scroll (Mobile/Touch)
  const itemsByKeyRef = useRef<Map<string, MediaItem>>(new Map());
  useEffect(() => {
    const map = new Map<string, MediaItem>();
    [
      ...trendingAnimes,
      ...actionAnimes,
      ...animeMovies,
      ...seinenAnimes,
      ...classicAnimes,
      ...gridItems,
    ].forEach((item) => {
      map.set(getItemKey(item), item);
    });
    itemsByKeyRef.current = map;
  }, [trendingAnimes, actionAnimes, animeMovies, seinenAnimes, classicAnimes, gridItems]);

  // Mobile/Touch: atualiza activeItem conforme o usuário navega pelas fileiras e grade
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
    trendingAnimes.length,
    actionAnimes.length,
    animeMovies.length,
    seinenAnimes.length,
    classicAnimes.length,
    gridItems.length,
    format,
    subgenre,
  ]);

  // Itens do Hero Banner exclusivo de Animes
  const heroItems = useMemo(() => {
    const pool = [...trendingAnimes, ...animeMovies].filter((i) => Boolean(i.backdrop_path));
    return mergeUniqueMedia([], pool).slice(0, 5);
  }, [trendingAnimes, animeMovies]);

  const safeHeroIndex = heroItems.length > 0 ? heroIndex % heroItems.length : 0;
  const heroItem = heroItems[safeHeroIndex];
  const heroBackdrop = heroItem ? getImageUrl(heroItem.backdrop_path, 'w1280') : null;
  const ambientRgb = useAmbientRgb(heroBackdrop, Boolean(heroBackdrop));

  // Inicializa e sincroniza o fundo dinâmico com o destaque do Hero antes da interação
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
          title: details.title || details.name || heroItem.title || heroItem.name || 'Anime',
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

  const showThematicRails = format === 'all' && subgenre === 'all';
  const activeItemKey = activeItem ? getItemKey(activeItem) : null;
  const heroTitle = heroItem ? heroItem.title || heroItem.name || 'Anime' : '';
  const heroYear = heroItem
    ? (heroItem.release_date || heroItem.first_air_date || '').slice(0, 4)
    : '';
  const heroScore = heroItem?.vote_average ? heroItem.vote_average.toFixed(1) : null;

  return (
    <motion.div
      ref={containerRef}
      key="tab-anime"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
      className="relative isolate min-h-screen"
    >
      {/* Fundo Dinâmico 4 Camadas GPU-accelerated reativo ao anime selecionado */}
      <DynamicHubBackdrop activeItem={activeItem ?? heroItem ?? null} variant="anime" />

      <div className="relative z-10">
        {/* Hero Banner Exclusivo de Animes */}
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
                  key={`anime-hero-${heroItem.media_type}-${heroItem.id}`}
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

            {/* Ambilight Neon Roxo / Magenta / Ciano + cor da capa */}
            <div
              className="animate-hero-breathe pointer-events-none absolute inset-0 transition-all duration-700"
              style={{
                background:
                  'radial-gradient(ellipse 75% 65% at 15% 80%, rgba(168, 85, 247, 0.34) 0%, transparent 62%), radial-gradient(ellipse 55% 55% at 85% 22%, rgba(236, 72, 153, 0.24) 0%, transparent 58%), radial-gradient(ellipse 55% 45% at 62% 88%, rgba(34, 211, 238, 0.20) 0%, transparent 60%), radial-gradient(ellipse 70% 55% at 30% 60%, rgba(var(--ambient-rgb), 0.26) 0%, transparent 70%)',
              }}
            />

            {/* Vinheta translúcida para integrar o Hero com o DynamicHubBackdrop */}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(to top, rgba(11, 8, 24, 0.92) 0%, rgba(11, 8, 24, 0.56) 44%, rgba(11, 8, 24, 0.16) 100%)',
              }}
            />
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(to right, rgba(11, 8, 24, 0.86) 0%, rgba(11, 8, 24, 0.48) 46%, transparent 100%)',
              }}
            />

            {/* Marca d'água tipográfica sutil アニメ */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute right-4 top-6 select-none font-black leading-none tracking-tighter text-fuchsia-300/[0.06] sm:right-10 sm:top-8 lg:right-14"
              style={{ fontSize: 'clamp(5.5rem, 15vw, 13rem)' }}
            >
              アニメ
            </div>

            <div className="relative z-10 flex min-h-[58vh] flex-col justify-end px-5 pb-12 pt-[calc(max(var(--safe-top,0px),env(safe-area-inset-top,24px))+36px)] sm:min-h-[66vh] sm:px-10 sm:pb-14 lg:min-h-[70vh] lg:px-14">
              <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={`anime-content-${heroItem.media_type}-${heroItem.id}`}
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                    className="max-w-2xl"
                  >
                    <div className="mb-3.5 flex flex-wrap items-center gap-2.5 text-xs font-medium text-zinc-300">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-fuchsia-400/35 bg-gradient-to-r from-purple-500/25 via-fuchsia-500/20 to-cyan-500/20 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-fuchsia-200 backdrop-blur-md">
                        <Sparkles className="h-3 w-3 text-cyan-300" />
                        Área Animes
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
                        className="inline-flex h-11 items-center gap-2.5 rounded-xl bg-gradient-to-r from-purple-500 via-fuchsia-500 to-cyan-500 px-6 text-sm font-semibold text-white shadow-lg shadow-fuchsia-500/25 transition-all duration-200 hover:scale-[1.02] hover:brightness-110 active:scale-[0.97] disabled:cursor-wait disabled:opacity-75"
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
                        className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/15 bg-black/45 px-5 text-sm font-medium text-white backdrop-blur-xl transition-all duration-200 hover:scale-[1.02] hover:border-fuchsia-400/50 hover:bg-black/60 active:scale-[0.97]"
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
                    aria-label="Destaques de Animes"
                  >
                    {heroItems.map((feat, idx) => {
                      const isActive = idx === safeHeroIndex;
                      return (
                        <button
                          key={`anime-dot-${feat.media_type}-${feat.id}`}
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
                            className={`block h-1 rounded-full transition-all duration-300 ${
                              isActive
                                ? 'w-9 bg-gradient-to-r from-purple-400 via-fuchsia-400 to-cyan-400'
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

        {/* Barra de Controles Frosted Glass com safe-area-inset-top no Android */}
        <div className="relative z-20 px-5 pb-6 pt-[calc(max(var(--safe-top,0px),env(safe-area-inset-top,24px))+12px)] sm:px-10 md:pt-4 lg:px-14">
          <div className="flex flex-col gap-3.5 rounded-2xl border border-white/10 bg-black/45 p-3.5 shadow-2xl shadow-purple-950/25 backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between sm:p-4">
            {/* Alternador Todos · Séries · Filmes */}
            <div className="inline-flex w-fit items-center gap-1 rounded-xl border border-white/10 bg-black/45 p-1 backdrop-blur-md">
              {FORMAT_OPTIONS.map((opt) => {
                const active = format === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFormat(opt.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                      active
                        ? 'bg-gradient-to-r from-purple-500/90 to-fuchsia-500/90 text-white shadow-sm shadow-fuchsia-500/25'
                        : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    {opt.id === 'tv' && <Tv className="h-3.5 w-3.5" />}
                    {opt.id === 'movie' && <Film className="h-3.5 w-3.5" />}
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Pílulas de Subgênero */}
            <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5 sm:pb-0">
              {SUBGENRE_OPTIONS.map((opt) => {
                const active = subgenre === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSubgenre(opt.id)}
                    className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all ${
                      active
                        ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100 shadow-sm shadow-cyan-500/15'
                        : 'border-white/10 bg-white/[0.06] text-zinc-300 hover:border-fuchsia-400/40 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Trilhos Temáticos Deduplicados (na abertura do Hub) */}
        {showThematicRails && (
          <div className="space-y-11 pb-12 sm:space-y-12">
            <MediaRow
              title="Animes em Alta"
              items={trendingAnimes}
              ratings={ratings}
              watchlistKeys={watchlistKeys}
              onToggleWatchlist={onToggleWatchlist}
              onSelect={onSelect}
              onViewAll={() => setFormat('tv')}
              activeItemKey={activeItemKey}
              onActivateItem={scheduleActivateItem}
            />

            <MediaRow
              title="Ação & Shonen"
              items={actionAnimes}
              ratings={ratings}
              watchlistKeys={watchlistKeys}
              onToggleWatchlist={onToggleWatchlist}
              onSelect={onSelect}
              onViewAll={() => setSubgenre('action')}
              activeItemKey={activeItemKey}
              onActivateItem={scheduleActivateItem}
            />

            <MediaRow
              title="Filmes de Anime"
              items={animeMovies}
              ratings={ratings}
              watchlistKeys={watchlistKeys}
              onToggleWatchlist={onToggleWatchlist}
              onSelect={onSelect}
              onViewAll={() => setFormat('movie')}
              activeItemKey={activeItemKey}
              onActivateItem={scheduleActivateItem}
            />

            <MediaRow
              title="Seinen & Suspense"
              items={seinenAnimes}
              ratings={ratings}
              watchlistKeys={watchlistKeys}
              onToggleWatchlist={onToggleWatchlist}
              onSelect={onSelect}
              onViewAll={() => setSubgenre('seinen')}
              activeItemKey={activeItemKey}
              onActivateItem={scheduleActivateItem}
            />

            <MediaRow
              title="Clássicos Bem Avaliados"
              items={classicAnimes}
              ratings={ratings}
              watchlistKeys={watchlistKeys}
              onToggleWatchlist={onToggleWatchlist}
              onSelect={onSelect}
              activeItemKey={activeItemKey}
              onActivateItem={scheduleActivateItem}
            />
          </div>
        )}

        {/* Grade Infinita de Exploração de Animes */}
        <section className="px-5 pt-2 sm:px-10 lg:px-14">
          <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Flame className="h-5 w-5 text-fuchsia-400" />
              <h2 className="text-lg font-semibold tracking-tight text-white sm:text-xl">
                {subgenre === 'all'
                  ? format === 'movie'
                    ? 'Explorar Filmes de Anime'
                    : format === 'tv'
                      ? 'Explorar Séries de Anime'
                      : 'Catálogo Completo de Animes'
                  : `${activeSubgenreCfg.label} · ${
                      format === 'movie' ? 'Filmes' : format === 'tv' ? 'Séries' : 'Todos'
                    }`}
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
              Nenhum anime encontrado com esse filtro no momento.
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

          {/* Sentinela de scroll infinito */}
          <div ref={sentinelRef} className="flex items-center justify-center py-10">
            {loadingMore ? (
              <span className="inline-flex items-center gap-2 text-xs font-medium text-fuchsia-300">
                <Loader2 className="h-4 w-4 animate-spin" />
                Carregando mais animes...
              </span>
            ) : gridHasMore && gridItems.length > 0 ? (
              <button
                type="button"
                onClick={() => void fetchGridPage(gridPage + 1, false)}
                className="rounded-xl border border-fuchsia-400/35 bg-black/45 px-5 py-2.5 text-xs font-semibold text-fuchsia-200 backdrop-blur-xl transition-colors hover:bg-fuchsia-500/20"
              >
                Carregar mais animes
              </button>
            ) : null}
          </div>
        </section>
      </div>
    </motion.div>
  );
}
