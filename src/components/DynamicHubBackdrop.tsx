import { memo, useEffect, useState, type CSSProperties } from 'react';
import type { PlatformConfig } from '../config/platforms';
import { getImageUrl, handleTmdbImageError, type TmdbImageSize } from '../services/tmdb';
import type { MediaItem } from '../types/media';
import { useAmbientRgb } from '../utils/ambientColor';
import { useLiteModeActive } from '../utils/liteMode';
import { PlatformLogo, type HubLogoId } from './PlatformLogos';

interface DynamicHubBackdropProps {
  activeItem: MediaItem | null;
  variant: 'anime' | 'kids' | 'platform';
  platformTheme?: PlatformConfig;
}

interface BackdropLayer {
  key: string;
  url: string;
  rawPath: string;
  size: TmdbImageSize;
  loaded: boolean;
}

interface ParticleSpec {
  left: string;
  size: number;
  duration: string;
  delay: string;
  kind: 'primary' | 'secondary';
  color: string;
}

const ANIME_PARTICLES: ParticleSpec[] = [
  { left: '6%', size: 13, duration: '17s', delay: '-2s', kind: 'primary', color: '#F472B6' },
  { left: '15%', size: 9, duration: '21s', delay: '-9s', kind: 'secondary', color: '#67E8F9' },
  { left: '24%', size: 14, duration: '19s', delay: '-5s', kind: 'primary', color: '#E879F9' },
  { left: '33%', size: 10, duration: '23s', delay: '-14s', kind: 'secondary', color: '#C084FC' },
  { left: '43%', size: 12, duration: '18s', delay: '-7s', kind: 'primary', color: '#F9A8D4' },
  { left: '54%', size: 9, duration: '24s', delay: '-11s', kind: 'secondary', color: '#22D3EE' },
  { left: '64%', size: 15, duration: '20s', delay: '-3s', kind: 'primary', color: '#F472B6' },
  { left: '73%', size: 10, duration: '22s', delay: '-16s', kind: 'secondary', color: '#A855F7' },
  { left: '82%', size: 13, duration: '16s', delay: '-6s', kind: 'primary', color: '#F0ABFC' },
  { left: '90%', size: 9, duration: '25s', delay: '-12s', kind: 'secondary', color: '#67E8F9' },
  { left: '95%', size: 12, duration: '19s', delay: '-1s', kind: 'primary', color: '#F9A8D4' },
];

const KIDS_PARTICLES: ParticleSpec[] = [
  { left: '7%', size: 14, duration: '20s', delay: '-3s', kind: 'primary', color: '#FBBF24' },
  { left: '16%', size: 12, duration: '24s', delay: '-10s', kind: 'secondary', color: '#38BDF8' },
  { left: '25%', size: 11, duration: '19s', delay: '-6s', kind: 'primary', color: '#2DD4BF' },
  { left: '35%', size: 16, duration: '26s', delay: '-15s', kind: 'secondary', color: '#FDE047' },
  { left: '46%', size: 12, duration: '21s', delay: '-8s', kind: 'primary', color: '#7DD3FC' },
  { left: '56%', size: 14, duration: '23s', delay: '-12s', kind: 'secondary', color: '#5EEAD4' },
  { left: '65%', size: 13, duration: '18s', delay: '-4s', kind: 'primary', color: '#FBBF24' },
  { left: '75%', size: 15, duration: '25s', delay: '-17s', kind: 'secondary', color: '#38BDF8' },
  { left: '84%', size: 11, duration: '20s', delay: '-7s', kind: 'primary', color: '#FB7185' },
  { left: '92%', size: 14, duration: '22s', delay: '-13s', kind: 'secondary', color: '#2DD4BF' },
  { left: '50%', size: 10, duration: '27s', delay: '-1s', kind: 'primary', color: '#FDE68A' },
];

const PLATFORM_PARTICLE_SLOTS: { left: string; size: number; duration: string; delay: string; alt: boolean }[] = [
  { left: '8%', size: 6, duration: '22s', delay: '-2s', alt: false },
  { left: '18%', size: 8, duration: '26s', delay: '-10s', alt: true },
  { left: '29%', size: 5, duration: '20s', delay: '-5s', alt: false },
  { left: '41%', size: 9, duration: '28s', delay: '-14s', alt: true },
  { left: '53%', size: 6, duration: '23s', delay: '-8s', alt: false },
  { left: '64%', size: 7, duration: '25s', delay: '-16s', alt: true },
  { left: '75%', size: 5, duration: '19s', delay: '-4s', alt: false },
  { left: '86%', size: 8, duration: '27s', delay: '-12s', alt: true },
  { left: '94%', size: 6, duration: '21s', delay: '-6s', alt: false },
  { left: '47%', size: 5, duration: '24s', delay: '-1s', alt: true },
];

export const DynamicHubBackdrop = memo(function DynamicHubBackdrop({
  activeItem,
  variant,
  platformTheme,
}: DynamicHubBackdropProps) {
  const liteMode = useLiteModeActive();
  const rawPath = activeItem?.backdrop_path || activeItem?.poster_path || null;
  const imageSize: TmdbImageSize = activeItem?.backdrop_path ? 'w1280' : 'w500';
  const activeUrl = !liteMode && rawPath ? getImageUrl(rawPath, imageSize) : null;
  const ambientRgb = useAmbientRgb(activeUrl, !liteMode && Boolean(activeUrl));

  // Mantém até 2 camadas sobrepostas (anterior + atual) para crossfade sem nunca piscar preto
  const [layers, setLayers] = useState<BackdropLayer[]>([]);

  useEffect(() => {
    if (liteMode || !activeUrl || !rawPath) return;
    const nextKey = `${activeItem?.media_type ?? 'm'}-${activeItem?.id ?? '0'}-${rawPath}`;

    setLayers((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.url === activeUrl) return prev;
      const base = prev.length > 0 ? [prev[prev.length - 1]] : [];
      return [
        ...base,
        {
          key: nextKey,
          url: activeUrl,
          rawPath,
          size: imageSize,
          loaded: false,
        },
      ];
    });
  }, [activeItem?.id, activeItem?.media_type, activeUrl, imageSize, rawPath]);

  const markLayerLoaded = (key: string) => {
    setLayers((prev) =>
      prev.map((layer) => (layer.key === key ? { ...layer, loaded: true } : layer)),
    );
  };

  const removeLayer = (key: string) => {
    setLayers((prev) => prev.filter((layer) => layer.key !== key));
  };

  const particles: ParticleSpec[] =
    variant === 'anime'
      ? ANIME_PARTICLES
      : variant === 'kids'
        ? KIDS_PARTICLES
        : PLATFORM_PARTICLE_SLOTS.map((slot) => ({
            left: slot.left,
            size: slot.size,
            duration: slot.duration,
            delay: slot.delay,
            kind: slot.alt ? 'secondary' : 'primary',
            color: slot.alt
              ? platformTheme?.secondaryHex || '#A1A1AA'
              : platformTheme?.accentHex || '#FFFFFF',
          }));

  const brandPrimaryRgb = platformTheme?.primaryRgb || '229, 229, 234';
  const brandSecondaryRgb = platformTheme?.secondaryRgb || '161, 161, 170';
  const brandVeilRgb = platformTheme?.veilRgb || '12, 12, 16';

  if (liteMode) {
    const liteBg =
      variant === 'anime'
        ? '#0B0914'
        : variant === 'kids'
          ? '#081421'
          : `rgb(${brandVeilRgb})`;
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 select-none"
        style={{ backgroundColor: liteBg }}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      style={{ '--ambient-rgb': ambientRgb } as CSSProperties}
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      {/* CAMADA 1: Arte Dinâmica Reativa (crossfade suave sem flash preto + drift Ken Burns) */}
      <div className="absolute inset-0">
        {layers.map((layer, idx) => {
          const isTop = idx === layers.length - 1;
          const visible = isTop ? layer.loaded : true;
          return (
            <img
              key={layer.key}
              src={layer.url}
              alt=""
              decoding="async"
              draggable={false}
              onLoad={() => markLayerLoaded(layer.key)}
              onError={(e) =>
                handleTmdbImageError(e, layer.rawPath, layer.size, () => removeLayer(layer.key))
              }
              className={`animate-backdrop-drift absolute inset-0 h-full w-full scale-110 object-cover object-center blur-md transition-opacity duration-700 ease-out ${
                visible ? 'opacity-35' : 'opacity-0'
              }`}
            />
          );
        })}
      </div>

      {/* CAMADA 2: Véu Temático + Aurora Ambilight animada GPU-only */}
      {variant === 'anime' ? (
        <>
          <div
            className="absolute inset-0 transition-colors duration-700"
            style={{
              background:
                'linear-gradient(160deg, rgba(14, 9, 30, 0.84) 0%, rgba(9, 9, 18, 0.76) 48%, rgba(10, 7, 22, 0.92) 100%)',
            }}
          />
          <div
            className="animate-aurora-a absolute -left-[12%] -top-[10%] h-[62vh] w-[62vw] rounded-full blur-3xl transition-all duration-700"
            style={{
              background:
                'radial-gradient(circle, rgba(168, 85, 247, 0.30) 0%, rgba(var(--ambient-rgb), 0.24) 44%, transparent 72%)',
            }}
          />
          <div
            className="animate-aurora-b absolute -right-[10%] top-[18%] h-[58vh] w-[58vw] rounded-full blur-3xl transition-all duration-700"
            style={{
              background:
                'radial-gradient(circle, rgba(236, 72, 153, 0.24) 0%, rgba(34, 211, 238, 0.16) 48%, transparent 72%)',
            }}
          />
          <div
            className="animate-aurora-a absolute bottom-[-14%] left-[22%] h-[52vh] w-[56vw] rounded-full blur-3xl transition-all duration-700"
            style={{
              background:
                'radial-gradient(circle, rgba(34, 211, 238, 0.18) 0%, rgba(var(--ambient-rgb), 0.22) 45%, transparent 72%)',
            }}
          />
        </>
      ) : variant === 'kids' ? (
        <>
          <div
            className="absolute inset-0 transition-colors duration-700"
            style={{
              background:
                'linear-gradient(160deg, rgba(7, 22, 40, 0.82) 0%, rgba(8, 25, 38, 0.72) 48%, rgba(10, 18, 30, 0.90) 100%)',
            }}
          />
          <div
            className="animate-aurora-a absolute -left-[10%] -top-[10%] h-[62vh] w-[62vw] rounded-full blur-3xl transition-all duration-700"
            style={{
              background:
                'radial-gradient(circle, rgba(56, 189, 248, 0.30) 0%, rgba(var(--ambient-rgb), 0.24) 45%, transparent 72%)',
            }}
          />
          <div
            className="animate-aurora-b absolute -right-[8%] top-[16%] h-[56vh] w-[56vw] rounded-full blur-3xl transition-all duration-700"
            style={{
              background:
                'radial-gradient(circle, rgba(251, 191, 36, 0.24) 0%, rgba(45, 212, 191, 0.18) 46%, transparent 72%)',
            }}
          />
          <div
            className="animate-aurora-a absolute bottom-[-14%] left-[20%] h-[50vh] w-[56vw] rounded-full blur-3xl transition-all duration-700"
            style={{
              background:
                'radial-gradient(circle, rgba(45, 212, 191, 0.22) 0%, rgba(var(--ambient-rgb), 0.20) 45%, transparent 72%)',
            }}
          />
        </>
      ) : (
        <>
          <div
            className="absolute inset-0 transition-colors duration-700"
            style={{
              background: `linear-gradient(160deg, rgba(${brandVeilRgb}, 0.86) 0%, rgba(9, 9, 13, 0.78) 48%, rgba(${brandVeilRgb}, 0.92) 100%)`,
            }}
          />
          <div
            className="animate-aurora-a absolute -left-[12%] -top-[10%] h-[62vh] w-[62vw] rounded-full blur-3xl transition-all duration-700"
            style={{
              background: `radial-gradient(circle, rgba(${brandPrimaryRgb}, 0.30) 0%, rgba(var(--ambient-rgb), 0.22) 46%, transparent 72%)`,
            }}
          />
          <div
            className="animate-aurora-b absolute -right-[10%] top-[18%] h-[58vh] w-[58vw] rounded-full blur-3xl transition-all duration-700"
            style={{
              background: `radial-gradient(circle, rgba(${brandSecondaryRgb}, 0.24) 0%, rgba(${brandPrimaryRgb}, 0.14) 48%, transparent 72%)`,
            }}
          />
          <div
            className="animate-aurora-a absolute bottom-[-14%] left-[22%] h-[52vh] w-[56vw] rounded-full blur-3xl transition-all duration-700"
            style={{
              background: `radial-gradient(circle, rgba(var(--ambient-rgb), 0.24) 0%, rgba(${brandPrimaryRgb}, 0.14) 46%, transparent 72%)`,
            }}
          />
        </>
      )}

      {/* CAMADA 3: Textura Temática + Logo SVG Desfocada Animada no plano de fundo */}
      {variant === 'anime' && <div className="ph-manga-halftone absolute inset-0 opacity-[0.04]" />}
      {variant === 'kids' && (
        <svg
          className="absolute inset-0 h-full w-full text-sky-100 opacity-[0.06]"
          viewBox="0 0 1440 900"
          preserveAspectRatio="xMidYMid slice"
          fill="currentColor"
        >
          <g>
            <circle cx="190" cy="180" r="68" />
            <circle cx="250" cy="165" r="82" />
            <circle cx="320" cy="185" r="60" />
            <rect x="190" y="185" width="130" height="60" rx="30" />
          </g>
          <g>
            <circle cx="1110" cy="210" r="76" />
            <circle cx="1185" cy="188" r="96" />
            <circle cx="1270" cy="214" r="70" />
            <rect x="1110" y="214" width="160" height="70" rx="35" />
          </g>
          <g>
            <circle cx="620" cy="760" r="84" />
            <circle cx="710" cy="738" r="102" />
            <circle cx="805" cy="765" r="78" />
            <rect x="620" y="765" width="185" height="78" rx="39" />
          </g>
          <circle cx="960" cy="520" r="38" />
          <circle cx="420" cy="540" r="28" />
          <circle cx="1280" cy="640" r="46" />
        </svg>
      )}

      {/* Logo SVG desfocada e animada (entre a arte/aurora e as partículas) */}
      {(() => {
        const logoId: HubLogoId =
          variant === 'anime'
            ? 'anime'
            : variant === 'kids'
              ? 'kids'
              : platformTheme?.id ?? 'netflix';
        const logoColor =
          variant === 'anime'
            ? '#E879F9'
            : variant === 'kids'
              ? '#38BDF8'
              : platformTheme?.accentHex || '#FFFFFF';
        const logoGlowRgb =
          variant === 'anime'
            ? '217, 70, 239'
            : variant === 'kids'
              ? '56, 189, 248'
              : brandPrimaryRgb;

        return (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-end overflow-hidden pr-[4vw] pt-[12vh] sm:pr-[7vw]">
            <div
              className="animate-brand-float opacity-[0.11] blur-[5px]"
              style={{
                color: logoColor,
                filter: `blur(5px) drop-shadow(0 0 38px rgba(${logoGlowRgb}, 0.55))`,
              }}
            >
              <PlatformLogo
                id={logoId}
                className="h-[clamp(110px,22vw,290px)] w-auto max-w-[82vw]"
              />
            </div>
          </div>
        );
      })()}

      {/* CAMADA 4: Partículas Flutuantes CSS/SVG */}
      <div className="absolute inset-0 overflow-hidden">
        {particles.map((p, idx) => (
          <span
            key={`${variant}-${platformTheme?.id ?? 'def'}-p-${idx}`}
            style={{
              left: p.left,
              width: `${p.size}px`,
              height: `${p.size}px`,
              animationDuration: p.duration,
              animationDelay: p.delay,
              color: p.color,
            }}
            className={`absolute top-0 ${
              variant === 'anime' ? 'animate-sakura-fall' : 'animate-kids-float'
            }`}
          >
            {variant === 'anime' ? (
              p.kind === 'primary' ? (
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-full w-full opacity-75">
                  <path d="M12 2C9.5 5.5 5 8.5 5 13.5C5 17.6 8.1 21 12 22C15.9 21 19 17.6 19 13.5C19 8.5 14.5 5.5 12 2ZM12 6.8C13.1 8.8 14.6 10.6 14.6 13.3C14.6 15.2 13.5 16.8 12 17.5C10.5 16.8 9.4 15.2 9.4 13.3C9.4 10.6 10.9 8.8 12 6.8Z" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-full w-full opacity-80">
                  <path d="M12 1L14.6 9.4L23 12L14.6 14.6L12 23L9.4 14.6L1 12L9.4 9.4L12 1Z" />
                </svg>
              )
            ) : variant === 'kids' ? (
              p.kind === 'primary' ? (
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-full w-full opacity-70">
                  <path d="M12 2L14.9 8.6L22 9.3L16.6 14L18.2 21L12 17.3L5.8 21L7.4 14L2 9.3L9.1 8.6L12 2Z" />
                </svg>
              ) : (
                <span
                  className="block h-full w-full rounded-full border border-current opacity-65"
                  style={{ backgroundColor: 'color-mix(in srgb, currentColor 28%, transparent)' }}
                />
              )
            ) : (
              /* Partícula sutil luminosa com a cor da marca */
              <span
                className="block h-full w-full rounded-full opacity-55 blur-[1px]"
                style={{ backgroundColor: p.color }}
              />
            )}
          </span>
        ))}
      </div>
    </div>
  );
});
