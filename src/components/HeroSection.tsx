import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Info, Loader2, Play, Star } from 'lucide-react';
import type { PlatformConfig } from '../config/platforms';
import { getImageUrl, getMediaDetails, handleTmdbImageError } from '../services/tmdb';
import type { MediaItem, PlayRequest } from '../types/media';
import { useAmbientRgb } from '../utils/ambientColor';
import { useLiteModeActive } from '../utils/liteMode';
import { PlatformLogo } from './PlatformLogos';

interface HeroSectionProps {
  items: MediaItem[];
  previewPlatform?: PlatformConfig | null;
  onOpenDetails: (item: MediaItem) => void;
  onPlay: (item: MediaItem, req: PlayRequest) => void;
}

const ROTATE_INTERVAL_MS = 7500;

export function HeroSection({
  items,
  previewPlatform = null,
  onOpenDetails,
  onPlay,
}: HeroSectionProps) {
  const liteMode = useLiteModeActive();
  const featured = useMemo(() => items.slice(0, 5), [items]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [resolvingPlay, setResolvingPlay] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);

  const safeIndex = featured.length > 0 ? activeIndex % featured.length : 0;
  const item = featured[safeIndex];
  const backdropUrl = item ? getImageUrl(item.backdrop_path, 'w1280') : null;
  const ambientRgb = useAmbientRgb(backdropUrl, Boolean(backdropUrl));

  useEffect(() => {
    setBackdropFailed(false);
  }, [item?.id, item?.backdrop_path]);

  useEffect(() => {
    if (featured.length <= 1 || paused || resolvingPlay) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % featured.length);
    }, ROTATE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [featured.length, paused, resolvingPlay]);

  if (!item) return null;

  const title = item.title || item.name || 'Sem título';
  const year = (item.release_date || item.first_air_date || '').slice(0, 4);
  const score = item.vote_average ? item.vote_average.toFixed(1) : null;

  const handleQuickPlay = async () => {
    if (resolvingPlay) return;
    setResolvingPlay(true);
    try {
      const details = await getMediaDetails(item.media_type, item.id);
      if (details.imdb_id) {
        onPlay(item, {
          tmdbId: item.id,
          imdbId: details.imdb_id,
          type: item.media_type,
          title: details.title || details.name || title,
          ...(item.media_type === 'tv' ? { season: 1, episode: 1 } : {}),
        });
      } else {
        onOpenDetails(item);
      }
    } catch {
      onOpenDetails(item);
    } finally {
      setResolvingPlay(false);
    }
  };

  return (
    <section
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      style={{ '--ambient-rgb': ambientRgb } as CSSProperties}
      className="relative min-h-[66vh] w-full overflow-hidden sm:min-h-[74vh] lg:min-h-[78vh]"
    >
      {/* Backdrop full-bleed com efeito Ken Burns lento e crossfade suave */}
      <AnimatePresence mode="sync">
        {backdropUrl && !backdropFailed && (
          <motion.img
            key={`${item.media_type}-${item.id}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
            src={backdropUrl}
            alt={title}
            onError={(e) =>
              handleTmdbImageError(e, item.backdrop_path, 'w1280', () => setBackdropFailed(true))
            }
            className="animate-ken-burns absolute inset-0 h-full w-full object-cover object-center"
          />
        )}
      </AnimatePresence>

      {/* Gradientes cinematográficos + brilho ambiente dinâmico da cor da arte */}
      <div
        className="animate-hero-breathe pointer-events-none absolute inset-0 transition-all duration-350"
        style={{
          background: previewPlatform
            ? `radial-gradient(ellipse 85% 70% at 22% 76%, rgba(${previewPlatform.primaryRgb}, 0.38) 0%, rgba(${previewPlatform.secondaryRgb}, 0.18) 46%, transparent 74%)`
            : 'radial-gradient(ellipse 85% 65% at 18% 82%, rgba(var(--ambient-rgb), 0.22) 0%, transparent 68%)',
        }}
      />

      {/* Prévia dinâmica da plataforma em hover na Glassy Sidebar (Ambilight + Logo SVG desfocada) */}
      <AnimatePresence>
        {previewPlatform && (
          <motion.div
            key={`hero-preview-${previewPlatform.id}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[5] overflow-hidden"
          >
            {!liteMode && (
              <>
                <div
                  className="animate-aurora-a absolute -right-[8%] -top-[12%] h-[58vh] w-[54vw] rounded-full blur-3xl"
                  style={{
                    background: `radial-gradient(circle, rgba(${previewPlatform.primaryRgb}, 0.34) 0%, rgba(${previewPlatform.secondaryRgb}, 0.16) 50%, transparent 72%)`,
                  }}
                />
                <div className="absolute inset-0 flex items-center justify-end pr-[5vw] sm:pr-[8vw]">
                  <div
                    className="animate-brand-float opacity-[0.22] blur-[4px]"
                    style={{
                      color: previewPlatform.accentHex,
                      filter: `blur(4px) drop-shadow(0 0 42px rgba(${previewPlatform.primaryRgb}, 0.65))`,
                    }}
                  >
                    <PlatformLogo
                      id={previewPlatform.id}
                      className="h-[clamp(96px,18vw,220px)] w-auto max-w-[70vw]"
                    />
                  </div>
                </div>
              </>
            )}

            <div className="absolute right-6 top-6 hidden items-center gap-2 rounded-full border border-white/15 bg-black/70 px-3.5 py-1.5 text-[11px] font-medium text-white/90 sm:inline-flex">
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor: previewPlatform.accentHex,
                  boxShadow: `0 0 10px rgba(${previewPlatform.primaryRgb}, 0.9)`,
                }}
              />
              <span>Hub {previewPlatform.name}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(to top, var(--ph-bg) 0%, color-mix(in srgb, var(--ph-bg) 68%, transparent) 42%, color-mix(in srgb, var(--ph-bg) 14%, transparent) 100%)',
        }}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(to right, var(--ph-bg) 0%, color-mix(in srgb, var(--ph-bg) 65%, transparent) 45%, transparent 100%)',
        }}
      />

      {/* Conteúdo editorial */}
      <div className="relative z-10 flex min-h-[66vh] flex-col justify-end px-5 pb-12 pt-24 sm:min-h-[74vh] sm:px-10 sm:pb-16 lg:min-h-[78vh] lg:px-14">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <AnimatePresence mode="wait">
            <motion.div
              key={`content-${item.media_type}-${item.id}`}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-2xl"
            >
              {/* Metadados */}
              <div className="mb-3.5 flex flex-wrap items-center gap-3 text-xs font-medium text-[var(--ph-text-muted)]">
                <span className="uppercase tracking-[0.16em] text-[var(--ph-text)] opacity-85">
                  {item.media_type === 'tv' ? 'Série em destaque' : 'Filme em destaque'}
                </span>
                {year && (
                  <>
                    <span className="opacity-35">·</span>
                    <span className="tabular-nums">{year}</span>
                  </>
                )}
                {score && (
                  <>
                    <span className="opacity-35">·</span>
                    <span className="inline-flex items-center gap-1 text-[var(--ph-text)] tabular-nums">
                      <Star className="h-3.5 w-3.5 fill-[#E5A93C] text-[#E5A93C]" />
                      {score}
                    </span>
                  </>
                )}
              </div>

              {/* Título */}
              <h1 className="text-4xl font-semibold tracking-tight text-[var(--ph-text)] sm:text-5xl lg:text-6xl">
                {title}
              </h1>

              {/* Sinopse curta */}
              {item.overview && (
                <p className="mt-4 line-clamp-3 max-w-xl text-sm leading-relaxed text-[var(--ph-text-muted)] sm:text-[15px]">
                  {item.overview}
                </p>
              )}

              {/* Ações */}
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleQuickPlay}
                  disabled={resolvingPlay}
                  className="inline-flex h-11 items-center gap-2.5 rounded-xl bg-[var(--ph-btn-primary-bg)] px-6 text-sm font-semibold text-[var(--ph-btn-primary-fg)] transition-all duration-200 hover:scale-[1.02] hover:bg-[var(--ph-btn-primary-hover)] hover:shadow-lg hover:shadow-white/10 active:scale-[0.97] disabled:cursor-wait disabled:opacity-75"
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
                  onClick={() => onOpenDetails(item)}
                  className="inline-flex h-11 items-center gap-2 rounded-xl border border-[var(--ph-border)] bg-[var(--ph-btn-secondary-bg)] px-5 text-sm font-medium text-[var(--ph-text)] backdrop-blur-md transition-all duration-200 hover:scale-[1.02] hover:border-white/25 hover:bg-[var(--ph-btn-secondary-hover)] active:scale-[0.97]"
                >
                  <Info className="h-4 w-4" />
                  <span>Mais Detalhes</span>
                </button>
              </div>
            </motion.div>
          </AnimatePresence>

          {/* Barras indicadoras minimalistas do Hero Rotativo */}
          {featured.length > 1 && (
            <div
              className="flex items-center gap-2 self-start sm:self-end"
              role="tablist"
              aria-label="Destaques em rotação"
            >
              {featured.map((feat, idx) => {
                const isActive = idx === safeIndex;
                return (
                  <button
                    key={`${feat.media_type}-${feat.id}`}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-label={`Destaque ${idx + 1}: ${feat.title || feat.name || ''}`}
                    onClick={() => setActiveIndex(idx)}
                    className="group py-2 focus:outline-none"
                  >
                    <span
                      className={`block h-1 rounded-full transition-all duration-300 ${
                        isActive
                          ? 'w-9 bg-[var(--ph-text)]'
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
  );
}
