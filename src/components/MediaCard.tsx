import { useEffect, useState, type CSSProperties } from 'react';
import { motion } from 'framer-motion';
import { Bookmark, Check, Film, Star, Tv } from 'lucide-react';
import { getImageUrl, handleTmdbImageError } from '../services/tmdb';
import type { MediaItem } from '../types/media';
import { useAmbientRgb } from '../utils/ambientColor';

interface MediaCardProps {
  item: MediaItem;
  userRating?: number;
  inWatchlist?: boolean;
  onToggleWatchlist?: (item: MediaItem) => void;
  onSelect: (item: MediaItem) => void;
  onActivate?: (item: MediaItem) => void;
  isActive?: boolean;
  dataHubItemKey?: string;
  index?: number;
  className?: string;
}

const CARD_SPRING = {
  type: 'spring' as const,
  stiffness: 320,
  damping: 28,
};

export function MediaCard({
  item,
  userRating,
  inWatchlist = false,
  onToggleWatchlist,
  onSelect,
  onActivate,
  isActive = false,
  dataHubItemKey,
  index = 0,
  className = '',
}: MediaCardProps) {
  const title = item.title || item.name || 'Sem título';
  const year = (item.release_date || item.first_air_date || '').slice(0, 4);
  const tmdbScore = item.vote_average ? item.vote_average.toFixed(1) : null;
  const posterUrl = getImageUrl(item.poster_path, 'w500');
  const [imgFailed, setImgFailed] = useState(false);
  const [extractAmbient, setExtractAmbient] = useState(false);
  const ambientRgb = useAmbientRgb(posterUrl, extractAmbient || isActive);

  useEffect(() => {
    setImgFailed(false);
  }, [item.poster_path]);

  const handleInteract = () => {
    setExtractAmbient(true);
    onActivate?.(item);
  };

  return (
    <motion.div
      role="button"
      tabIndex={0}
      data-hub-active={isActive ? 'true' : undefined}
      data-hub-item-key={dataHubItemKey}
      onMouseEnter={handleInteract}
      onFocus={handleInteract}
      onClick={() => onSelect(item)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(item);
        }
      }}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        opacity: { duration: 0.28, delay: Math.min(index * 0.03, 0.24) },
        y: { ...CARD_SPRING, delay: Math.min(index * 0.03, 0.24) },
      }}
      whileHover={{ y: -6, transition: CARD_SPRING }}
      style={{ '--ambient-rgb': ambientRgb } as CSSProperties}
      className={`ph-ambient-card group relative isolate flex cursor-pointer flex-col overflow-visible text-left transition-all duration-300 hover:-translate-y-1.5 hover:scale-[1.02] active:scale-[0.98] focus:outline-none ${className}`}
    >
      {/* Wrapper com Ambilight Editorial sutil atrás do pôster */}
      <div className="relative overflow-visible">
        {posterUrl && !imgFailed && (
          <img
            src={posterUrl}
            alt=""
            aria-hidden="true"
            loading="lazy"
            draggable={false}
            className="pointer-events-none absolute -inset-2 -z-10 h-[calc(100%+16px)] w-[calc(100%+16px)] scale-105 rounded-2xl object-cover opacity-0 blur-2xl saturate-150 transition-opacity duration-500 group-hover:opacity-35 group-focus-visible:opacity-35"
          />
        )}

        {/* Pôster 2:3 com borda neon fina dinâmica da cor da capa */}
        <div className="ph-ambient-frame relative aspect-[2/3] w-full overflow-hidden rounded-xl border border-[var(--ph-border)] bg-[var(--ph-surface)] transition-all duration-300 group-focus-visible:ring-2 group-focus-visible:ring-[var(--ph-text)]">
        {posterUrl && !imgFailed ? (
          <img
            src={posterUrl}
            alt={title}
            loading="lazy"
            draggable={false}
            onError={(e) => handleTmdbImageError(e, item.poster_path, 'w500', () => setImgFailed(true))}
            className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[var(--ph-surface-2)] text-[var(--ph-text-muted)]">
            {item.media_type === 'tv' ? (
              <Tv className="h-6 w-6 opacity-50" />
            ) : (
              <Film className="h-6 w-6 opacity-50" />
            )}
            <span className="text-[11px] opacity-60">Sem pôster</span>
          </div>
        )}

        {/* Botão discreto Minha Lista no hover (ou sempre visível quando salvo) */}
        {onToggleWatchlist && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.82 }}
            transition={{ type: 'spring', stiffness: 460, damping: 24 }}
            onClick={(e) => {
              e.stopPropagation();
              onToggleWatchlist(item);
            }}
            aria-label={
              inWatchlist
                ? `Remover ${title} da Minha Lista`
                : `Salvar ${title} na Minha Lista`
            }
            title={inWatchlist ? 'Na Minha Lista' : 'Adicionar à Minha Lista'}
            className={`absolute left-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-lg backdrop-blur-md transition-all duration-200 ${
              inWatchlist
                ? 'bg-white text-zinc-950 opacity-100 shadow-sm'
                : 'bg-black/60 text-white/90 opacity-0 ring-1 ring-white/15 hover:bg-black/80 group-hover:opacity-100 focus-visible:opacity-100'
            }`}
          >
            {inWatchlist ? (
              <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
            ) : (
              <Bookmark className="h-3.5 w-3.5" />
            )}
          </motion.button>
        )}

        {/* Nota minimalista no canto */}
        {tmdbScore && (
          <div className="absolute right-2 top-2 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-[#FAFAFA] backdrop-blur-md tabular-nums">
            <Star className="h-2.5 w-2.5 fill-[#E5A93C] text-[#E5A93C]" />
            <span>{tmdbScore}</span>
          </div>
        )}

        {/* Avaliação pessoal discreta (se avaliado) */}
        {userRating && userRating > 0 && (
          <div className="absolute bottom-2 left-2 flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-[#FAFAFA] ring-1 ring-white/10 backdrop-blur-md tabular-nums">
            <Star className="h-2.5 w-2.5 fill-[#E5A93C] text-[#E5A93C]" />
            <span>{userRating}/5</span>
          </div>
        )}
        </div>
      </div>

      {/* Título e ano discretos abaixo do pôster */}
      <div className="mt-2.5 px-0.5">
        <h3 className="truncate text-[13px] font-medium text-[var(--ph-text)] opacity-90 transition-opacity group-hover:opacity-100">
          {title}
        </h3>
        <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-[var(--ph-text-muted)]">
          <span className="tabular-nums">{year || '—'}</span>
          <span className="opacity-40">·</span>
          <span>{item.media_type === 'tv' ? 'Série' : 'Filme'}</span>
        </div>
      </div>
    </motion.div>
  );
}
