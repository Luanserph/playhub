import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  Clock,
  Film,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  Search,
  Settings,
  Tv,
  X,
} from 'lucide-react';
import {
  getCachedEpg,
  getCachedUnifiedPlaylist,
  getCurrentProgram,
  normalizeXtreamM3uUrl,
  syncEpg,
  syncIptvAndEpg,
  syncUnifiedPlaylist,
  type CachedEpgData,
  type CachedUnifiedIptvPlaylist,
  type CurrentProgramInfo,
  type IptvCategory,
  type IptvEntry,
} from '../services/iptvService';

interface LiveTvHubProps {
  m3uUrl: string;
  epgUrl: string;
  onPlayLiveChannel: (channel: IptvEntry, channelList: IptvEntry[], index: number) => void;
  onPlayVodEntry: (entry: IptvEntry) => void;
  onOpenSettings: () => void;
}

const PAGE_BATCH_SIZE = 60;

export function LiveTvHub({
  m3uUrl,
  epgUrl,
  onPlayLiveChannel,
  onPlayVodEntry,
  onOpenSettings,
}: LiveTvHubProps) {
  const [section, setSection] = useState<IptvCategory>('live');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<string>('ALL');
  const [visibleCount, setVisibleCount] = useState(PAGE_BATCH_SIZE);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [playlist, setPlaylist] = useState<CachedUnifiedIptvPlaylist | null>(null);
  const [epg, setEpg] = useState<CachedEpgData | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [epgNotice, setEpgNotice] = useState<string | null>(null);

  const loadMoreRef = useRef<HTMLDivElement>(null);

  // Atualiza barra de progresso do EPG a cada 30 segundos
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Hidrata instantaneamente do IndexedDB e sincroniza automaticamente se necessário
  const hydrateAndSync = useCallback(
    async (force = false) => {
      const { url: cleanM3u } = normalizeXtreamM3uUrl(m3uUrl);
      const cleanEpg = epgUrl.trim();

      if (!cleanM3u) {
        setPlaylist(null);
        setError(null);
        setLoading(false);
        return;
      }

      if (force) {
        setSyncingAll(true);
      } else {
        setLoading(true);
      }
      setError(null);
      setEpgNotice(null);

      try {
        if (!force) {
          const [cachedPl, cachedEpg] = await Promise.all([
            getCachedUnifiedPlaylist(),
            getCachedEpg(),
          ]);
          if (cachedPl && cachedPl.url === cleanM3u) {
            setPlaylist(cachedPl);
          }
          if (cachedEpg && (!cleanEpg || cachedEpg.url === cleanEpg)) {
            setEpg(cachedEpg);
          }
        }

        if (force) {
          const res = await syncIptvAndEpg(cleanM3u, cleanEpg, true);
          if (res.playlist.ok && res.playlist.data) {
            setPlaylist(res.playlist.data);
          } else {
            setError(res.playlist.error || 'Falha ao sincronizar a lista M3U8.');
          }
          if (!res.epg.skipped) {
            if (res.epg.ok && res.epg.data) {
              setEpg(res.epg.data);
            } else if (res.epg.error) {
              setEpgNotice(`EPG indisponível: ${res.epg.error}`);
            }
          }
        } else {
          const freshPl = await syncUnifiedPlaylist(cleanM3u, false);
          setPlaylist(freshPl);
          if (cleanEpg) {
            void syncEpg(cleanEpg, false)
              .then((freshEpg) => setEpg(freshEpg))
              .catch(() => {
                // EPG é opcional; falha silenciosa no boot automático
              });
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Falha ao carregar lista M3U8.');
      } finally {
        setLoading(false);
        setSyncingAll(false);
      }
    },
    [m3uUrl, epgUrl]
  );

  useEffect(() => {
    void hydrateAndSync(false);
  }, [hydrateAndSync]);

  // Reset de filtro ao trocar aba
  useEffect(() => {
    setSelectedGroup('ALL');
    setVisibleCount(PAGE_BATCH_SIZE);
  }, [section]);

  useEffect(() => {
    setVisibleCount(PAGE_BATCH_SIZE);
  }, [searchQuery, selectedGroup]);

  const activeItems = useMemo(() => {
    if (!playlist) return [];
    if (section === 'live') return playlist.live;
    if (section === 'movie') return playlist.movies;
    return playlist.series;
  }, [playlist, section]);

  const activeGroups = useMemo(() => {
    if (!playlist) return [];
    if (section === 'live') return playlist.liveGroups;
    if (section === 'movie') return playlist.movieGroups;
    return playlist.seriesGroups;
  }, [playlist, section]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeItems.filter((entry) => {
      if (selectedGroup !== 'ALL' && entry.group !== selectedGroup) return false;
      if (q) {
        const matchesMeta =
          entry.name.toLowerCase().includes(q) || entry.group.toLowerCase().includes(q);
        if (matchesMeta) return true;
        if (section === 'live' && entry.tvgId) {
          const prog = getCurrentProgram(entry.tvgId, epg, nowMs);
          if (prog && prog.title.toLowerCase().includes(q)) return true;
        }
        return false;
      }
      return true;
    });
  }, [activeItems, selectedGroup, searchQuery, section, epg, nowMs]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount]
  );

  // Carregamento progressivo para listas Xtream com dezenas de milhares de itens
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || visibleCount >= filteredItems.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => Math.min(filteredItems.length, prev + PAGE_BATCH_SIZE));
        }
      },
      { rootMargin: '320px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visibleCount, filteredItems.length]);

  const liveCount = playlist?.live.length ?? 0;
  const movieCount = playlist?.movies.length ?? 0;
  const seriesCount = playlist?.series.length ?? 0;
  const hasM3uConfigured = Boolean(m3uUrl.trim());
  const epgReady = Boolean(epg && epg.programmeCount > 0);

  return (
    <motion.section
      key="tab-live-tv"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className="px-5 pt-7 sm:px-10 sm:pt-10 lg:px-14"
    >
      {/* Cabeçalho do Hub TV ao Vivo & IPTV */}
      <div className="mb-6 flex flex-col gap-4 border-b border-[var(--ph-border)] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/30 bg-red-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-red-400">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-400" />
              IPTV M3U8 · Xtream
            </span>
            {epgReady && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                <Clock className="h-3 w-3" />
                Guia EPG ativo
              </span>
            )}
            {playlist?.updatedAt && (
              <span className="text-[11px] text-[var(--ph-text-muted)] tabular-nums">
                Atualizado às{' '}
                {new Date(playlist.updatedAt).toLocaleTimeString('pt-BR', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--ph-text)] sm:text-3xl lg:text-4xl">
            {section === 'live'
              ? 'TV ao Vivo'
              : section === 'movie'
                ? 'Filmes IPTV'
                : 'Séries IPTV'}
          </h1>
          <p className="mt-1 text-xs text-[var(--ph-text-muted)] sm:text-sm">
            {hasM3uConfigured
              ? `${liveCount.toLocaleString('pt-BR')} canais · ${movieCount.toLocaleString('pt-BR')} filmes · ${seriesCount.toLocaleString('pt-BR')} séries`
              : 'Configure seu link M3U8 (output=hls) e EPG XMLTV para liberar canais ao vivo, filmes e séries.'}
          </p>
        </div>

        {/* Alternador de 3 Abas + Ações */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center rounded-2xl border border-[var(--ph-border)] bg-[var(--ph-surface)] p-1">
            {(
              [
                { id: 'live', label: 'TV ao Vivo', count: liveCount, icon: Radio },
                { id: 'movie', label: 'Filmes IPTV', count: movieCount, icon: Film },
                { id: 'series', label: 'Séries IPTV', count: seriesCount, icon: Tv },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = section === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSection(tab.id)}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-all ${
                    active
                      ? 'bg-[var(--ph-btn-primary-bg)] text-[var(--ph-btn-primary-fg)] shadow-sm'
                      : 'text-[var(--ph-text-muted)] hover:text-[var(--ph-text)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                  {tab.count > 0 && (
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] tabular-nums ${
                        active ? 'bg-black/15' : 'bg-[var(--ph-surface-2)]'
                      }`}
                    >
                      {tab.count.toLocaleString('pt-BR')}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {hasM3uConfigured && (
            <button
              type="button"
              disabled={syncingAll || loading}
              onClick={() => void hydrateAndSync(true)}
              title="Sincronizar Lista M3U8 & EPG"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[var(--ph-border)] bg-[var(--ph-surface)] px-3.5 text-xs font-medium text-[var(--ph-text)] transition-colors hover:bg-[var(--ph-hover)] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sincronizar</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSettings}
            title="Configurar links M3U8 e EPG"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[var(--ph-border)] bg-[var(--ph-surface)] px-3.5 text-xs font-medium text-[var(--ph-text-muted)] transition-colors hover:bg-[var(--ph-hover)] hover:text-[var(--ph-text)]"
          >
            <Settings className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Configurar IPTV</span>
          </button>
        </div>
      </div>

      {/* Aviso não bloqueante de EPG */}
      {epgNotice && (
        <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
          {epgNotice}
        </div>
      )}

      {/* Estado inicial: nenhuma URL M3U8 configurada */}
      {!hasM3uConfigured ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--ph-border)] bg-[var(--ph-surface)] px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-red-500/25 bg-red-500/10">
            <Radio className="h-6 w-6 text-red-400" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-[var(--ph-text)]">
            Configure sua lista IPTV M3U8
          </h2>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--ph-text-muted)] sm:text-sm">
            Cole o link <span className="font-mono">type=m3u_plus&amp;output=hls</span> e, se desejar, o link do guia EPG (<span className="font-mono">xmltv.php</span>) nas Configurações. O PlayHub separa automaticamente canais ao vivo, filmes e séries.
          </p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="mt-6 inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--ph-btn-primary-bg)] px-5 text-xs font-semibold text-[var(--ph-btn-primary-fg)] transition-colors hover:bg-[var(--ph-btn-primary-hover)]"
          >
            <Settings className="h-4 w-4" />
            <span>Abrir Configurações de IPTV</span>
          </button>
        </div>
      ) : (
        <>
          {/* Barra de Busca Instantânea + Contador */}
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-md">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ph-text-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  section === 'live'
                    ? 'Buscar canal, programa ou categoria...'
                    : section === 'movie'
                      ? 'Buscar filme ou categoria...'
                      : 'Buscar série, episódio ou categoria...'
                }
                className="h-10 w-full rounded-xl border border-[var(--ph-border)] bg-[var(--ph-surface)] pl-10 pr-9 text-xs text-[var(--ph-text)] placeholder-[var(--ph-text-muted)] outline-none transition-colors focus:border-[var(--ph-border-strong)] sm:text-sm"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpar busca"
                  className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-[var(--ph-text-muted)] hover:text-[var(--ph-text)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <span className="text-xs text-[var(--ph-text-muted)] tabular-nums">
              {filteredItems.length.toLocaleString('pt-BR')}{' '}
              {section === 'live'
                ? filteredItems.length === 1
                  ? 'canal'
                  : 'canais'
                : section === 'movie'
                  ? filteredItems.length === 1
                    ? 'filme'
                    : 'filmes'
                  : filteredItems.length === 1
                    ? 'episódio'
                    : 'episódios'}
            </span>
          </div>

          {/* Pills de Categorias (group-title) */}
          {activeGroups.length > 0 && (
            <div className="no-scrollbar mb-6 flex gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedGroup('ALL')}
                className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  selectedGroup === 'ALL'
                    ? 'border-transparent bg-[var(--ph-btn-primary-bg)] text-[var(--ph-btn-primary-fg)]'
                    : 'border-[var(--ph-border)] bg-[var(--ph-surface)] text-[var(--ph-text-muted)] hover:border-[var(--ph-border-strong)] hover:text-[var(--ph-text)]'
                }`}
              >
                Todas ({activeItems.length.toLocaleString('pt-BR')})
              </button>
              {activeGroups.map((group) => {
                const active = selectedGroup === group;
                return (
                  <button
                    key={group}
                    type="button"
                    onClick={() => setSelectedGroup(group)}
                    className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'border-transparent bg-[var(--ph-btn-primary-bg)] text-[var(--ph-btn-primary-fg)]'
                        : 'border-[var(--ph-border)] bg-[var(--ph-surface)] text-[var(--ph-text-muted)] hover:border-[var(--ph-border-strong)] hover:text-[var(--ph-text)]'
                    }`}
                  >
                    {group}
                  </button>
                );
              })}
            </div>
          )}

          {/* Conteúdo: Loading / Erro / Vazio / Grade */}
          {loading && activeItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--ph-border)] bg-[var(--ph-surface)] px-6 py-20 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-[var(--ph-text)]" />
              <p className="mt-3 text-sm font-medium text-[var(--ph-text)]">
                Baixando e classificando lista M3U8...
              </p>
              <p className="mt-1 text-xs text-[var(--ph-text-muted)]">
                Listas completas podem levar alguns segundos na primeira sincronização. Depois o carregamento é instantâneo via cache local.
              </p>
            </div>
          ) : error && activeItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--ph-border)] bg-[var(--ph-surface)] px-6 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10">
                <AlertCircle className="h-5 w-5 text-amber-400" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-[var(--ph-text)]">
                Não foi possível carregar a lista M3U8
              </h2>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--ph-text-muted)]">
                {error}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void hydrateAndSync(true)}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--ph-btn-primary-bg)] px-5 text-xs font-semibold text-[var(--ph-btn-primary-fg)] transition-colors hover:bg-[var(--ph-btn-primary-hover)]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Tentar novamente</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--ph-border)] bg-[var(--ph-surface-2)] px-4 text-xs font-medium text-[var(--ph-text)] transition-colors hover:bg-[var(--ph-hover)]"
                >
                  <Settings className="h-3.5 w-3.5" />
                  <span>Verificar link M3U8</span>
                </button>
              </div>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--ph-border)] bg-[var(--ph-surface)] px-6 py-16 text-center">
              <Radio className="h-7 w-7 text-[var(--ph-text-muted)]" />
              <p className="mt-3 text-sm font-medium text-[var(--ph-text)]">
                {activeItems.length === 0
                  ? `Nenhum item encontrado em ${
                      section === 'live'
                        ? 'TV ao Vivo'
                        : section === 'movie'
                          ? 'Filmes IPTV'
                          : 'Séries IPTV'
                    }`
                  : 'Nenhum resultado para o filtro atual'}
              </p>
              <p className="mt-1 text-xs text-[var(--ph-text-muted)]">
                {activeItems.length === 0
                  ? 'Verifique se a sua lista M3U8 inclui esta categoria ou clique em Sincronizar.'
                  : 'Tente limpar a busca ou escolher outra categoria.'}
              </p>
              {(searchQuery || selectedGroup !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedGroup('ALL');
                  }}
                  className="mt-4 inline-flex h-9 items-center rounded-xl border border-[var(--ph-border)] bg-[var(--ph-surface-2)] px-4 text-xs font-medium text-[var(--ph-text)] hover:bg-[var(--ph-hover)]"
                >
                  Limpar filtros
                </button>
              )}
            </div>
          ) : (
            <>
              <div
                className={
                  section === 'live'
                    ? 'grid grid-cols-1 gap-3.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'
                    : 'grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6'
                }
              >
                {visibleItems.map((entry, idx) => (
                  <IptvCard
                    key={entry.id}
                    entry={entry}
                    program={
                      section === 'live'
                        ? getCurrentProgram(entry.tvgId, epg, nowMs)
                        : null
                    }
                    onSelect={() => {
                      if (section === 'live') {
                        onPlayLiveChannel(entry, filteredItems, idx);
                      } else {
                        onPlayVodEntry(entry);
                      }
                    }}
                  />
                ))}
              </div>

              {visibleCount < filteredItems.length && (
                <div ref={loadMoreRef} className="mt-8 flex justify-center">
                  <button
                    type="button"
                    onClick={() =>
                      setVisibleCount((prev) => Math.min(filteredItems.length, prev + PAGE_BATCH_SIZE))
                    }
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--ph-border)] bg-[var(--ph-surface)] px-5 text-xs font-medium text-[var(--ph-text)] transition-colors hover:bg-[var(--ph-hover)]"
                  >
                    <span>
                      Carregar mais (
                      {(filteredItems.length - visibleCount).toLocaleString('pt-BR')} restantes)
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </motion.section>
  );
}

function IptvCard({
  entry,
  program,
  onSelect,
}: {
  entry: IptvEntry;
  program: CurrentProgramInfo | null;
  onSelect: () => void;
}) {
  const [logoError, setLogoError] = useState(false);
  const isLive = entry.category === 'live';

  return (
    <button
      type="button"
      onClick={onSelect}
      data-tv-focusable="true"
      className="group relative flex flex-col overflow-hidden rounded-2xl border border-[var(--ph-border)] bg-[var(--ph-surface)] text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--ph-border-strong)] hover:bg-[var(--ph-surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
    >
      {/* Área visual / Logo */}
      <div
        className={`relative flex w-full items-center justify-center overflow-hidden bg-zinc-950/90 ${
          isLive ? 'aspect-[16/9] p-4' : 'aspect-[2/3]'
        }`}
      >
        {entry.logo && !logoError ? (
          <img
            src={entry.logo}
            alt={entry.name}
            loading="lazy"
            onError={() => setLogoError(true)}
            className={
              isLive
                ? 'max-h-full max-w-full object-contain transition-transform duration-300 group-hover:scale-105'
                : 'h-full w-full object-cover transition-transform duration-300 group-hover:scale-105'
            }
          />
        ) : (
          <div className="flex flex-col items-center justify-center gap-1.5 text-zinc-500">
            {isLive ? (
              <Radio className="h-7 w-7 text-red-400/70" />
            ) : entry.category === 'series' ? (
              <Tv className="h-7 w-7 text-zinc-400" />
            ) : (
              <Film className="h-7 w-7 text-zinc-400" />
            )}
          </div>
        )}

        {/* Selo AO VIVO ou Temporada/Episódio */}
        {isLive ? (
          <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-red-600/90 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white shadow-sm backdrop-blur-sm">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
            AO VIVO
          </span>
        ) : entry.category === 'series' && entry.season !== undefined && entry.episode !== undefined ? (
          <span className="absolute left-2 top-2 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white backdrop-blur-sm">
            T{String(entry.season).padStart(2, '0')} · E{String(entry.episode).padStart(2, '0')}
          </span>
        ) : null}

        {/* Botão Play no hover */}
        <div className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-zinc-950 shadow-lg">
            <Play className="h-4 w-4 translate-x-[1px] fill-zinc-950" />
          </span>
        </div>
      </div>

      {/* Nome + Categoria + Programa EPG atual com barra de progresso */}
      <div className="flex flex-1 flex-col justify-between p-3">
        <div>
          <p className="line-clamp-1 text-xs font-semibold leading-snug text-[var(--ph-text)] sm:text-[13px]">
            {entry.name}
          </p>
          <p className="mt-0.5 truncate text-[10px] text-[var(--ph-text-muted)]">
            {entry.group}
          </p>
        </div>

        {isLive && program && (
          <div className="mt-2.5 space-y-1 border-t border-white/[0.06] pt-2">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <span className="truncate font-medium text-white/90" title={program.title}>
                {program.title}
              </span>
              <span className="shrink-0 font-mono text-[9px] text-white/55 tabular-nums">
                {program.startLabel}–{program.endLabel}
              </span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-red-500 transition-[width] duration-300"
                style={{ width: `${program.progressPercent}%` }}
              />
            </div>
          </div>
        )}
      </div>
    </button>
  );
}
