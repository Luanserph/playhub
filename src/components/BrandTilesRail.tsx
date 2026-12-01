import { useRef, type CSSProperties } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { STREAMING_PLATFORMS, type PlatformId } from '../config/platforms';
import { PlatformLogo } from './PlatformLogos';

interface BrandTilesRailProps {
  onOpenAnime: () => void;
  onOpenKids: () => void;
  onOpenPlatform: (id: PlatformId) => void;
}

export function BrandTilesRail({
  onOpenAnime,
  onOpenKids,
  onOpenPlatform,
}: BrandTilesRailProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const scrollByAmount = (direction: 'left' | 'right') => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = Math.max(el.clientWidth * 0.72, 280);
    el.scrollBy({ left: direction === 'left' ? -distance : distance, behavior: 'smooth' });
  };

  return (
    <section className="group/brands relative">
      <div className="mb-3 flex items-baseline justify-between px-5 sm:px-10 lg:px-14">
        <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-[var(--ph-text-muted)]">
          Canais & Plataformas
        </h2>
      </div>

      <div className="relative">
        <button
          type="button"
          onClick={() => scrollByAmount('left')}
          aria-label="Voltar canais"
          className="absolute left-3 top-1/2 z-20 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--ph-border)] bg-[var(--ph-surface-glass)] text-[var(--ph-text)] opacity-0 shadow-lg backdrop-blur-md transition-opacity duration-200 hover:bg-[var(--ph-surface-2)] group-hover/brands:opacity-100 md:flex"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        <div
          ref={scrollRef}
          className="no-scrollbar flex items-stretch gap-3 overflow-x-auto scroll-smooth px-5 py-2 sm:gap-3.5 sm:px-10 lg:px-14"
        >
          {/* Tile: Área Animes */}
          <button
            type="button"
            onClick={onOpenAnime}
            style={
              {
                '--brand-color': '#E879F9',
                '--brand-rgb': '217, 70, 239',
              } as CSSProperties
            }
            className="ph-brand-tile group relative flex h-[78px] w-[150px] shrink-0 flex-col items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-[var(--ph-surface)]/65 px-3 backdrop-blur-xl transition-all duration-300 hover:-translate-y-1 focus:outline-none active:scale-95 sm:h-[86px] sm:w-[164px]"
          >
            <span className="pointer-events-none absolute inset-0 bg-gradient-to-br from-purple-500/20 via-fuchsia-500/15 to-cyan-500/20 opacity-45 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100" />
            <span className="pointer-events-none absolute inset-x-5 top-0 h-[2px] rounded-full bg-gradient-to-r from-purple-400 via-fuchsia-400 to-cyan-400 opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
            <PlatformLogo
              id="anime"
              className="ph-brand-logo relative z-10 h-10 w-auto text-white/80 transition-all duration-300"
            />
          </button>

          {/* Tile: Área Kids */}
          <button
            type="button"
            onClick={onOpenKids}
            style={
              {
                '--brand-color': '#38BDF8',
                '--brand-rgb': '56, 189, 248',
              } as CSSProperties
            }
            className="ph-brand-tile group relative flex h-[78px] w-[150px] shrink-0 flex-col items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-[var(--ph-surface)]/65 px-3 backdrop-blur-xl transition-all duration-300 hover:-translate-y-1 focus:outline-none active:scale-95 sm:h-[86px] sm:w-[164px]"
          >
            <span className="pointer-events-none absolute inset-0 bg-gradient-to-br from-sky-400/20 via-teal-400/15 to-amber-400/20 opacity-45 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100" />
            <span className="pointer-events-none absolute inset-x-5 top-0 h-[2px] rounded-full bg-gradient-to-r from-sky-400 via-teal-400 to-amber-400 opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
            <PlatformLogo
              id="kids"
              className="ph-brand-logo relative z-10 h-9 w-auto text-white/80 transition-all duration-300"
            />
          </button>

          {/* Tiles: Plataformas de Streaming com SVGs customizados */}
          {STREAMING_PLATFORMS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onOpenPlatform(p.id)}
              title={p.tagline}
              style={
                {
                  '--brand-color': p.accentHex,
                  '--brand-rgb': p.primaryRgb,
                } as CSSProperties
              }
              className="ph-brand-tile group relative flex h-[78px] w-[150px] shrink-0 flex-col items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-[var(--ph-surface)]/65 px-3 backdrop-blur-xl transition-all duration-300 hover:-translate-y-1 focus:outline-none active:scale-95 sm:h-[86px] sm:w-[164px]"
            >
              <span
                className="pointer-events-none absolute inset-0 opacity-20 transition-opacity duration-300 group-hover:opacity-75 group-focus-visible:opacity-75"
                style={{
                  background: `radial-gradient(ellipse 90% 80% at 50% 115%, rgba(${p.primaryRgb}, 0.58) 0%, transparent 72%)`,
                }}
              />
              <span
                className="pointer-events-none absolute inset-x-5 top-0 h-[2px] rounded-full opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100"
                style={{ backgroundColor: p.accentHex }}
              />
              <PlatformLogo
                id={p.id}
                className="ph-brand-logo relative z-10 h-8 max-w-[126px] w-auto text-white/75 transition-all duration-300 sm:h-9"
              />
              {p.region === 'US' && (
                <span className="relative z-10 mt-0.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-white/40 transition-colors group-hover:text-white/70">
                  US
                </span>
              )}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => scrollByAmount('right')}
          aria-label="Avançar canais"
          className="absolute right-3 top-1/2 z-20 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--ph-border)] bg-[var(--ph-surface-glass)] text-[var(--ph-text)] opacity-0 shadow-lg backdrop-blur-md transition-opacity duration-200 hover:bg-[var(--ph-surface-2)] group-hover/brands:opacity-100 md:flex"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}
