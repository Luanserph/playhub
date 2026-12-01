import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Star } from 'lucide-react';
import { getImageUrl, handleTmdbImageError } from '../services/tmdb';
import type { MediaItem } from '../types/media';
import { useAmbientRgb } from '../utils/ambientColor';
import { useLiteModeActive } from '../utils/liteMode';

interface AmbientShowcaseProps {
  open: boolean;
  items: MediaItem[];
  onClose: () => void;
}

const SLIDE_DURATION_MS = 12000;

export function AmbientShowcase({ open, items, onClose }: AmbientShowcaseProps) {
  const liteMode = useLiteModeActive();
  const featured = useMemo(
    () => items.filter((it) => Boolean(it.backdrop_path)).slice(0, 12),
    [items]
  );
  const [index, setIndex] = useState(0);
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );
  const openedAtRef = useRef(0);

  const safeIdx = featured.length > 0 ? index % featured.length : 0;
  const current = featured[safeIdx];
  const backdropUrl = current ? getImageUrl(current.backdrop_path, 'w1280') : null;
  const ambientRgb = useAmbientRgb(backdropUrl, open && !liteMode && Boolean(backdropUrl));

  useEffect(() => {
    if (!open) return;
    openedAtRef.current = Date.now();
    setIndex(0);

    const dismiss = () => {
      // Pequena janela de 450ms para evitar fechar no mesmo clique que acionou manualmente
      if (Date.now() - openedAtRef.current < 450) return;
      onClose();
    };

    const events: (keyof WindowEventMap)[] = [
      'mousemove',
      'mousedown',
      'touchstart',
      'keydown',
      'wheel',
    ];
    events.forEach((ev) => window.addEventListener(ev, dismiss, { passive: true }));
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, dismiss));
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open || liteMode || featured.length <= 1) return;
    const timer = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % featured.length);
    }, SLIDE_DURATION_MS);
    return () => window.clearInterval(timer);
  }, [open, liteMode, featured.length]);

  useEffect(() => {
    if (!open) return;
    const updateClock = () =>
      setClock(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    updateClock();
    const timer = window.setInterval(updateClock, 15000);
    return () => window.clearInterval(timer);
  }, [open]);

  if (!open || !current) return null;

  const title = current.title || current.name || 'Sem título';
  const year = (current.release_date || current.first_air_date || '').slice(0, 4);
  const score = current.vote_average ? current.vote_average.toFixed(1) : null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.6 }}
        style={{ '--ambient-rgb': ambientRgb } as CSSProperties}
        className="fixed inset-0 z-[70] cursor-none select-none overflow-hidden bg-[#09090B]"
      >
        {/* Arte full-screen com efeito Ken Burns lento e crossfade */}
        <AnimatePresence mode="sync">
          {backdropUrl && (
            <motion.img
              key={`${current.media_type}-${current.id}`}
              src={backdropUrl}
              alt={title}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
              onError={(e) => handleTmdbImageError(e, current.backdrop_path, 'w1280')}
              className={`${liteMode ? '' : 'animate-ken-burns '}absolute inset-0 h-full w-full object-cover object-center`}
            />
          )}
        </AnimatePresence>

        {/* Brilho ambiente sutil da paleta do filme (desativado no Modo Lite) */}
        {!liteMode && (
          <div
            className="pointer-events-none absolute inset-0 transition-all duration-700"
            style={{
              background:
                'radial-gradient(ellipse 80% 60% at 15% 85%, rgba(var(--ambient-rgb), 0.25) 0%, transparent 70%)',
            }}
          />
        )}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(to top, rgba(9,9,11,0.92) 0%, rgba(9,9,11,0.45) 45%, rgba(9,9,11,0.2) 100%)',
          }}
        />

        {/* Relógio discreto no topo direito */}
        <div className="pointer-events-none absolute right-6 top-6 sm:right-10 sm:top-8">
          <p className="font-mono text-lg font-medium tracking-tight text-white/80 tabular-nums sm:text-xl">
            {clock}
          </p>
        </div>

        {/* Informações editoriais do destaque */}
        <div className="pointer-events-none relative z-10 flex h-full flex-col justify-end px-6 pb-12 sm:px-12 sm:pb-16">
          <AnimatePresence mode="wait">
            <motion.div
              key={`ambient-meta-${current.media_type}-${current.id}`}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-2xl"
            >
              <div className="mb-3 flex flex-wrap items-center gap-2.5 text-xs font-medium text-white/75">
                <span className="uppercase tracking-[0.18em] text-white/90">
                  {current.media_type === 'tv' ? 'Série em destaque' : 'Filme em destaque'}
                </span>
                {year && (
                  <>
                    <span className="opacity-40">·</span>
                    <span className="tabular-nums">{year}</span>
                  </>
                )}
                {score && (
                  <>
                    <span className="opacity-40">·</span>
                    <span className="inline-flex items-center gap-1 text-white tabular-nums">
                      <Star className="h-3.5 w-3.5 fill-[#E5A93C] text-[#E5A93C]" />
                      {score}
                    </span>
                  </>
                )}
              </div>

              <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-5xl lg:text-6xl">
                {title}
              </h1>

              {current.overview && (
                <p className="mt-3.5 line-clamp-2 max-w-xl text-sm leading-relaxed text-white/75 sm:text-base">
                  {current.overview}
                </p>
              )}

              <p className="mt-6 text-[11px] uppercase tracking-[0.16em] text-white/40">
                Toque ou mova o mouse para sair
              </p>
            </motion.div>
          </AnimatePresence>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
