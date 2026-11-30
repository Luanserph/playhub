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

function mergeUniqueMedia(prev: MediaItem[], next: MediaItem[]): MediaItem[] {
  const seen = new Set(prev.map((i) => `${i.media_type}-${i.id}`));
  const merged = [...prev];
  for (const item of next) {
    const key = `${item.media_type}-${item.id}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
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

  // Trilhos temáticos da abertura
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

  const sentinelRef = useRef<HTMLDivElement>(null);
  const gridRequestId = useRef(0);

  // 1. Carregar trilhos temáticos iniciais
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
    ])
      .then(([trendingRes, actionRes, moviesRes, seinenRes, classicsRes]) => {
        if (!active) return;
        setTrendingAnimes(trendingRes.results);
        setActionAnimes(actionRes.results);
        setAnimeMovies(moviesRes.results);
        setSeinenAnimes(seinenRes.results);
        setClassicAnimes(classicsRes.results);
      })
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

          // Intercala séries e filmes para uma grade equilibrada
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

        setGridItems((prev) => (reset ? mergeUniqueMedia([], fetched) : mergeUniqueMedia(prev, fetched)));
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

  // Itens do Hero Banner exclusivo de Animes
  const heroItems = useMemo(() => {
    const pool = [...trendingAnimes, ...animeMovies].filter((i) => Boolean(i.backdrop_path));
    return mergeUniqueMedia([], pool).slice(0, 5);
  }, [trendingAnimes, animeMovies]);

  const safeHeroIndex = heroItems.length > 0 ? heroIndex % heroItems.length : 0;
  const heroItem = heroItems[safeHeroIndex];
  const heroBackdrop = heroItem ? getImageUrl(heroItem.backdrop_path, 'w1280') : null;
  const ambientRgb = useAmbientRgb(heroBackdrop, Boolean(heroBackdrop));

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
  const heroTitle = heroItem ? heroItem.title || heroItem.name || 'Anime' : '';
  const heroYear = heroItem
    ? (heroItem.release_date || heroItem.first_air_date || '').slice(0, 4)
    : '';
  const heroScore = heroItem?.vote_average ? heroItem.vote_average.toFixed(1) : null;

  return (
    <motion.div
      key="tab-anime"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
      className="relative"
    >
      {/* Hero Banner Exclusivo de Animes (Ken Burns + Neon Ambilight + Marca d'água アニメ) */}
      {loadingRails && heroItems.length === 0 ? (
        <div className="h-[60vh] w-full animate-pulse bg-[var(--ph-surface)] sm:h-[68vh]" />
      ) : heroItem ? (
        <section
          onMouseEnter={() => setHeroPaused(true)}
          onMouseLeave={() => setHeroPaused(false)}
          style={{ '--ambient-rgb': ambientRgb } as CSSProperties}
          className="relative min-h-[60vh] w-full overflow-hidden sm:min-h-[68vh] lg:min-h-[72vh]"
        >
          {/* Backdrop com Ken Burns */}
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
                'radial-gradient(ellipse 75% 65% at 15% 80%, rgba(168, 85, 247, 0.32) 0%, transparent 62%), radial-gradient(ellipse 55% 55% at 85% 22%, rgba(236, 72, 153, 0.22) 0%, transparent 58%), radial-gradient(ellipse 55% 45% at 62% 88%, rgba(34, 211, 238, 0.18) 0%, transparent 60%), radial-gradient(ellipse 70% 55% at 30% 60%, rgba(var(--ambient-rgb), 0.24) 0%, transparent 70%)',
            }}
          />

          {/* Gradientes de leitura */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(to top, var(--ph-bg) 0%, color-mix(in srgb, var(--ph-bg) 72%, transparent) 42%, color-mix(in srgb, var(--ph-bg) 18%, transparent) 100%)',
            }}
          />
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(to right, var(--ph-bg) 0%, color-mix(in srgb, var(--ph-bg) 62%, transparent) 44%, transparent 100%)',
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

          {/* Conteúdo Editorial do Hero */}
          <div className="relative z-10 flex min-h-[60vh] flex-col justify-end px-5 pb-12 pt-20 sm:min-h-[68vh] sm:px-10 sm:pb-14 lg:min-h-[72vh] lg:px-14">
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
                  {/* Badge Área Animes + Metadados */}
                  <div className="mb-3.5 flex flex-wrap items-center gap-2.5 text-xs font-medium text-[var(--ph-text-muted)]">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-fuchsia-400/35 bg-gradient-to-r from-purple-500/25 via-fuchsia-500/20 to-cyan-500/20 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-fuchsia-200 backdrop-blur-md">
                      <Sparkles className="h-3 w-3 text-cyan-300" />
                      Área Animes
                    </span>
                    <span className="uppercase tracking-[0.12em] text-[var(--ph-text)] opacity-80">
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
                        <span className="inline-flex items-center gap-1 text-[var(--ph-text)] tabular-nums">
                          <Star className="h-3.5 w-3.5 fill-[#E5A93C] text-[#E5A93C]" />
                          {heroScore}
                        </span>
                      </>
                    )}
                  </div>

                  <h1 className="text-3xl font-semibold tracking-tight text-[var(--ph-text)] sm:text-5xl lg:text-6xl">
                    {heroTitle}
                  </h1>

                  {heroItem.overview && (
                    <p className="mt-3.5 line-clamp-3 max-w-xl text-sm leading-relaxed text-[var(--ph-text-muted)] sm:text-[15px]">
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
                      className="inline-flex h-11 items-center gap-2 rounded-xl border border-fuchsia-400/25 bg-[var(--ph-btn-secondary-bg)] px-5 text-sm font-medium text-[var(--ph-text)] backdrop-blur-md transition-all duration-200 hover:scale-[1.02] hover:border-fuchsia-400/50 hover:bg-[var(--ph-btn-secondary-hover)] active:scale-[0.97]"
                    >
                      <Info className="h-4 w-4" />
                      <span>Mais Detalhes</span>
                    </button>
                  </div>
                </motion.div>
              </AnimatePresence>

              {/* Indicadores neon do Hero */}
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
                        onClick={() => setHeroIndex(idx)}
                        className="group py-2 focus:outline-none"
                      >
                        <span
                          className={`block h-1 rounded-full transition-all duration-300 ${
                            isActive
                              ? 'w-9 bg-gradient-to-r from-purple-400 via-fuchsia-400 to-cyan-400'
                              : 'w-4 bg-[var(--ph-text-muted)] opacity-35 group-hover:opacity-70'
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

      {/* Barra de Controles Rápidos (Formato + Subgêneros) */}
      <div className="relative z-10 -mt-2 px-5 pb-6 sm:px-10 lg:px-14">
        <div className="flex flex-col gap-3.5 rounded-2xl border border-fuchsia-500/20 bg-[var(--ph-surface)]/85 p-3.5 shadow-xl shadow-purple-950/15 backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between sm:p-4">
          {/* Alternador Todos · Séries · Filmes */}
          <div className="inline-flex w-fit items-center gap-1 rounded-xl border border-[var(--ph-border)] bg-[var(--ph-bg)]/70 p-1">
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
                      : 'text-[var(--ph-text-muted)] hover:text-[var(--ph-text)]'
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
                      ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200 shadow-sm shadow-cyan-500/15'
                      : 'border-[var(--ph-border)] bg-[var(--ph-surface-2)]/60 text-[var(--ph-text-muted)] hover:border-fuchsia-400/35 hover:text-[var(--ph-text)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Trilhos Temáticos (exibidos na abertura do Hub) */}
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
          />

          <MediaRow
            title="Ação & Shonen"
            items={actionAnimes}
            ratings={ratings}
            watchlistKeys={watchlistKeys}
            onToggleWatchlist={onToggleWatchlist}
            onSelect={onSelect}
            onViewAll={() => setSubgenre('action')}
          />

          <MediaRow
            title="Filmes de Anime"
            items={animeMovies}
            ratings={ratings}
            watchlistKeys={watchlistKeys}
            onToggleWatchlist={onToggleWatchlist}
            onSelect={onSelect}
            onViewAll={() => setFormat('movie')}
          />

          <MediaRow
            title="Seinen & Suspense"
            items={seinenAnimes}
            ratings={ratings}
            watchlistKeys={watchlistKeys}
            onToggleWatchlist={onToggleWatchlist}
            onSelect={onSelect}
            onViewAll={() => setSubgenre('seinen')}
          />

          <MediaRow
            title="Clássicos Bem Avaliados"
            items={classicAnimes}
            ratings={ratings}
            watchlistKeys={watchlistKeys}
            onToggleWatchlist={onToggleWatchlist}
            onSelect={onSelect}
          />
        </div>
      )}

      {/* Grade Infinita de Exploração de Animes */}
      <section className="px-5 pt-2 sm:px-10 lg:px-14">
        <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Flame className="h-5 w-5 text-fuchsia-400" />
            <h2 className="text-lg font-semibold tracking-tight text-[var(--ph-text)] sm:text-xl">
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
          <span className="text-xs text-[var(--ph-text-muted)] tabular-nums">
            {gridItems.length > 0 ? `${gridItems.length} títulos carregados` : ''}
          </span>
        </div>

        {loadingGrid && gridItems.length === 0 ? (
          <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 sm:gap-x-5 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {Array.from({ length: 12 }).map((_, i) => (
              <div
                key={i}
                className="aspect-[2/3] w-full animate-pulse rounded-xl bg-[var(--ph-surface)] ring-1 ring-fuchsia-500/15"
              />
            ))}
          </div>
        ) : gridItems.length === 0 ? (
          <div className="rounded-2xl border border-[var(--ph-border)] bg-[var(--ph-surface)] px-6 py-16 text-center text-sm text-[var(--ph-text-muted)]">
            Nenhum anime encontrado com esse filtro no momento.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 sm:gap-x-5 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {gridItems.map((item, idx) => {
              const key = `${item.media_type}-${item.id}`;
              return (
                <MediaCard
                  key={key}
                  item={item}
                  index={idx % 12}
                  userRating={ratings[key]}
                  inWatchlist={watchlistKeys.has(key)}
                  onToggleWatchlist={onToggleWatchlist}
                  onSelect={onSelect}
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
              className="rounded-xl border border-fuchsia-400/30 bg-fuchsia-500/10 px-5 py-2.5 text-xs font-semibold text-fuchsia-200 transition-colors hover:bg-fuchsia-500/20"
            >
              Carregar mais animes
            </button>
          ) : null}
        </div>
      </section>
    </motion.div>
  );
}
