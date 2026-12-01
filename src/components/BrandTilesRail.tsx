import { useRef } from 'react';
import { ChevronLeft, ChevronRight, ShieldCheck, Sparkles } from 'lucide-react';
import { STREAMING_PLATFORMS, type PlatformId } from '../config/platforms';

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
            className="group relative flex h-[74px] w-[144px] shrink-0 flex-col items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-[var(--ph-surface)]/65 px-3 backdrop-blur-xl transition-all duration-300 hover:-translate-y-0.5 hover:border-fuchsia-400/55 hover:shadow-[0_10px_28px_-10px_rgba(217,70,239,0.55)] active:scale-95 sm:h-[82px] sm:w-[158px]"
          >
            <span className="pointer-events-none absolute inset-0 bg-gradient-to-br from-purple-500/20 via-fuchsia-500/15 to-cyan-500/20 opacity-60 transition-opacity duration-300 group-hover:opacity-100" />
            <span className="relative z-10 flex items-center gap-1.5 text-sm font-bold tracking-tight text-white">
              <Sparkles className="h-3.5 w-3.5 text-fuchsia-300" />
              Animes
            </span>
            <span className="relative z-10 mt-0.5 text-[10px] font-medium tracking-[0.14em] text-fuchsia-200/75">
              アニメ · JP
            </span>
          </button>

          {/* Tile: Área Kids */}
          <button
            type="button"
            onClick={onOpenKids}
            className="group relative flex h-[74px] w-[144px] shrink-0 flex-col items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-[var(--ph-surface)]/65 px-3 backdrop-blur-xl transition-all duration-300 hover:-translate-y-0.5 hover:border-sky-300/60 hover:shadow-[0_10px_28px_-10px_rgba(56,189,248,0.55)] active:scale-95 sm:h-[82px] sm:w-[158px]"
          >
            <span className="pointer-events-none absolute inset-0 bg-gradient-to-br from-sky-400/20 via-teal-400/15 to-amber-400/20 opacity-60 transition-opacity duration-300 group-hover:opacity-100" />
            <span className="relative z-10 flex items-center gap-1.5 text-sm font-bold tracking-tight text-white">
              <ShieldCheck className="h-3.5 w-3.5 text-sky-300" />
              Kids
            </span>
            <span className="relative z-10 mt-0.5 text-[10px] font-medium tracking-[0.12em] text-sky-200/75">
              ATÉ 12 ANOS
            </span>
          </button>

          {/* Tiles: Plataformas de Streaming */}
          {STREAMING_PLATFORMS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onOpenPlatform(p.id)}
              className="group relative flex h-[74px] w-[144px] shrink-0 flex-col items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-[var(--ph-surface)]/65 px-3 backdrop-blur-xl transition-all duration-300 hover:-translate-y-0.5 active:scale-95 sm:h-[82px] sm:w-[158px]"
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = `rgba(${p.primaryRgb}, 0.65)`;
                e.currentTarget.style.boxShadow = `0 12px 28px -10px rgba(${p.primaryRgb}, 0.55)`;
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = '';
                e.currentTarget.style.boxShadow = '';
              }}
            >
              {/* Glow suave da cor oficial da marca */}
              <span
                className="pointer-events-none absolute inset-0 opacity-25 transition-opacity duration-300 group-hover:opacity-70"
                style={{
                  background: `radial-gradient(ellipse 90% 80% at 50% 110%, rgba(${p.primaryRgb}, 0.55) 0%, transparent 72%)`,
                }}
              />
              {/* Linha superior neon sutil no hover */}
              <span
                className="pointer-events-none absolute inset-x-4 top-0 h-[2px] rounded-full opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                style={{ backgroundColor: p.accentHex }}
              />
              <span
                className="relative z-10 text-sm font-extrabold tracking-tight text-[var(--ph-text)] transition-colors duration-200 group-hover:text-white"
              >
                {p.shortName}
              </span>
              <span
                className="relative z-10 mt-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.12em] opacity-75"
                style={{ color: p.accentHex }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: p.accentHex }}
                />
                {p.region === 'US' ? 'Catálogo US' : 'Explorar'}
              </span>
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
