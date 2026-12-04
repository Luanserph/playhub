import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { motion } from 'framer-motion';
import {
  Bookmark,
  ChevronLeft,
  Download,
  Film,
  HelpCircle,
  Home,
  Radio,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  Tv,
} from 'lucide-react';
import {
  PLATFORM_BY_ID,
  STREAMING_PLATFORMS,
  type PlatformId,
} from '../config/platforms';
import { useIsDesktop } from '../hooks/useIsDesktop';
import { PlatformLogo } from './PlatformLogos';
import { PlayHubLogo } from './PlayHubLogo';

export type NavTab =
  | 'home'
  | 'live'
  | 'movie'
  | 'tv'
  | 'anime'
  | 'kids'
  | 'platform'
  | 'watchlist'
  | 'rated'
  | 'downloads';

interface NavigationProps {
  activeTab: NavTab;
  activePlatform?: PlatformId | null;
  onSelectTab: (tab: NavTab) => void;
  onSelectPlatform?: (id: PlatformId) => void;
  onHoverPlatform?: (id: PlatformId | null) => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onOpenGuide: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  watchlistCount: number;
  ratedCount: number;
  activeDownloadsCount?: number;
}

const NAV_ITEMS: {
  id: NavTab;
  label: string;
  mobileLabel: string;
  icon: typeof Home;
  badge?: string;
  accent?: 'anime' | 'kids' | 'live';
  showInCollapsed?: boolean;
}[] = [
  { id: 'home', label: 'Início', mobileLabel: 'Início', icon: Home, showInCollapsed: true },
  {
    id: 'live',
    label: 'TV ao Vivo',
    mobileLabel: 'TV',
    icon: Radio,
    badge: 'LIVE',
    accent: 'live',
    showInCollapsed: true,
  },
  { id: 'movie', label: 'Filmes', mobileLabel: 'Filmes', icon: Film, showInCollapsed: true },
  { id: 'tv', label: 'Séries', mobileLabel: 'Séries', icon: Tv, showInCollapsed: true },
  {
    id: 'anime',
    label: 'Animes',
    mobileLabel: 'Animes',
    icon: Sparkles,
    badge: 'JP',
    accent: 'anime',
    showInCollapsed: true,
  },
  {
    id: 'kids',
    label: 'Kids',
    mobileLabel: 'Kids',
    icon: ShieldCheck,
    badge: '12-',
    accent: 'kids',
    showInCollapsed: true,
  },
  {
    id: 'watchlist',
    label: 'Minha Lista',
    mobileLabel: 'Lista',
    icon: Bookmark,
    showInCollapsed: true,
  },
  {
    id: 'rated',
    label: 'Avaliados',
    mobileLabel: 'Avaliados',
    icon: Star,
    showInCollapsed: false,
  },
  {
    id: 'downloads',
    label: 'Downloads',
    mobileLabel: 'Offline',
    icon: Download,
    showInCollapsed: true,
  },
];

const NAV_SPRING = {
  type: 'spring' as const,
  stiffness: 380,
  damping: 32,
};

// Escala óptica individual por plataforma na sidebar expandida
const SIDEBAR_PLATFORM_LOGO_CLASS: Record<PlatformId, string> = {
  netflix: 'h-[18px] w-auto max-w-[115px]',
  max: 'h-[18px] w-auto max-w-[95px]',
  disney: 'h-[23px] w-auto max-w-[125px]',
  prime: 'h-[22px] w-auto max-w-[132px]',
  apple: 'h-[19px] w-auto max-w-[105px]',
  paramount: 'h-[23px] w-auto max-w-[138px]',
  hulu: 'h-[17px] w-auto max-w-[95px]',
  shudder: 'h-[17px] w-auto max-w-[130px]',
};

interface PillRect {
  top: number;
  height: number;
  visible: boolean;
}

export function Navigation({
  activeTab,
  activePlatform = null,
  onSelectTab,
  onSelectPlatform,
  onHoverPlatform,
  onOpenSearch,
  onOpenSettings,
  onOpenGuide,
  collapsed,
  onToggleCollapse,
  watchlistCount,
  ratedCount,
  activeDownloadsCount = 0,
}: NavigationProps) {
  const isDesktop = useIsDesktop(768);
  const isDynamicHub = activeTab === 'anime' || activeTab === 'kids' || activeTab === 'platform';

  const navContainerRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pillRect, setPillRect] = useState<PillRect>({ top: 0, height: 40, visible: false });

  const activeKey =
    activeTab === 'platform' && activePlatform ? `platform:${activePlatform}` : activeTab;

  const setItemRef = useCallback(
    (key: string) => (el: HTMLButtonElement | null) => {
      itemRefs.current[key] = el;
    },
    []
  );

  const measureActivePill = useCallback(() => {
    if (!isDesktop || collapsed) {
      setPillRect((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    const navEl = navContainerRef.current;
    const activeEl = itemRefs.current[activeKey];
    if (!navEl || !activeEl) {
      setPillRect((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    const navBounds = navEl.getBoundingClientRect();
    const itemBounds = activeEl.getBoundingClientRect();
    const top = Math.round(itemBounds.top - navBounds.top + navEl.scrollTop);
    const height = Math.round(activeEl.offsetHeight || itemBounds.height);

    setPillRect((prev) =>
      prev.top === top && prev.height === height && prev.visible
        ? prev
        : { top, height, visible: height > 0 }
    );
  }, [activeKey, collapsed, isDesktop]);

  useEffect(() => {
    if (!isDesktop) return;
    const navEl = navContainerRef.current;
    if (!navEl) return;

    const rafId = window.requestAnimationFrame(measureActivePill);
    const transitionTimer = window.setTimeout(measureActivePill, 420);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measureActivePill());
      ro.observe(navEl);
    }
    window.addEventListener('resize', measureActivePill);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(transitionTimer);
      ro?.disconnect();
      window.removeEventListener('resize', measureActivePill);
    };
  }, [isDesktop, collapsed, activeKey, measureActivePill]);

  const getCount = (id: NavTab): number => {
    if (id === 'watchlist') return watchlistCount;
    if (id === 'rated') return ratedCount;
    if (id === 'downloads') return activeDownloadsCount;
    return 0;
  };

  // Dock mobile (< 768px) mantida intacta
  if (!isDesktop) {
    const mobileActions: {
      id: string;
      label: string;
      icon: typeof Home;
      isActive: boolean;
      count?: number;
      onClick: () => void;
    }[] = [
      {
        id: 'home',
        label: 'Início',
        icon: Home,
        isActive: activeTab === 'home',
        onClick: () => onSelectTab('home'),
      },
      {
        id: 'live',
        label: 'TV ao Vivo',
        icon: Radio,
        isActive: activeTab === 'live',
        onClick: () => onSelectTab('live'),
      },
      {
        id: 'search',
        label: 'Buscar',
        icon: Search,
        isActive: false,
        onClick: onOpenSearch,
      },
      {
        id: 'watchlist',
        label: 'Lista',
        icon: Bookmark,
        isActive: activeTab === 'watchlist',
        count: watchlistCount,
        onClick: () => onSelectTab('watchlist'),
      },
      {
        id: 'settings',
        label: 'Configurações',
        icon: Settings,
        isActive: false,
        onClick: onOpenSettings,
      },
    ];

    return (
      <nav
        aria-label="Navegação principal"
        style={{
          paddingBottom: 'calc(max(var(--safe-bottom, 0px), env(safe-area-inset-bottom, 0px)) + 8px)',
        }}
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pt-2"
      >
        <div
          className={`pointer-events-auto mx-auto flex max-w-md items-center justify-between gap-1 rounded-2xl border p-1.5 shadow-2xl shadow-black/35 backdrop-blur-xl transition-colors duration-300 ${
            isDynamicHub
              ? 'border-white/10 bg-black/45'
              : 'border-[var(--ph-border)] bg-[var(--ph-surface-glass)]'
          }`}
        >
          {mobileActions.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className={`relative flex min-h-11 flex-1 flex-col items-center justify-center gap-1 rounded-xl py-2 text-[10px] font-medium transition-colors ${
                  item.isActive
                    ? 'text-[var(--ph-text)]'
                    : 'text-[var(--ph-text-muted)] hover:text-[var(--ph-text)]'
                }`}
              >
                {item.isActive && (
                  <motion.span
                    layoutId="activeNav"
                    transition={NAV_SPRING}
                    className="absolute inset-0 rounded-xl bg-[var(--ph-hover)] ring-1 ring-[var(--ph-border)]"
                  />
                )}
                <span className="relative z-10 flex items-center justify-center">
                  <Icon className="h-[18px] w-[18px]" strokeWidth={item.isActive ? 2.1 : 1.75} />
                  {item.count && item.count > 0 ? (
                    <span className="ml-0.5 text-[9px] text-[var(--ph-text-muted)] tabular-nums">
                      {item.count}
                    </span>
                  ) : null}
                </span>
                <span className="relative z-10 leading-none">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    );
  }

  // Rótulo vertical rotacionado do trilho direito
  const activePlatformConfig =
    activeTab === 'platform' && activePlatform ? PLATFORM_BY_ID[activePlatform] : null;
  const activeRailLabel = activePlatformConfig
    ? activePlatformConfig.name.toUpperCase()
    : (NAV_ITEMS.find((i) => i.id === activeTab)?.label ?? 'PLAYHUB').toUpperCase();

  const visibleNavItems = collapsed
    ? NAV_ITEMS.filter((item) => item.showInCollapsed)
    : NAV_ITEMS;

  // =========================================================================
  // GLASSY SIDEBAR V10 — Contêiner único animado (68px recolhida ↔ 276px expandida)
  // =========================================================================
  return (
    <aside
      aria-label="Menu lateral PlayHub"
      onMouseLeave={() => onHoverPlatform?.(null)}
      className={`fixed inset-y-0 left-0 z-30 my-3 ml-3 hidden transition-all duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] md:flex ${
        collapsed ? 'w-[68px]' : 'w-[276px]'
      }`}
    >
      {/* Tooltip flutuante "Expandir" à direita do ícone PlayHub no modo recolhido */}
      <div
        className={`glassy-sidebar-shell relative flex h-full w-full text-zinc-100 ${
          collapsed ? 'rounded-[34px]' : 'rounded-[28px]'
        }`}
      >
        {/* COLUNA ESQUERDA: Cabeçalho + Busca + Lista com Indicador Líquido Único + Rodapé */}
        <div
          className={`flex min-w-0 flex-1 flex-col ${
            collapsed ? 'items-center py-3' : 'py-3.5'
          }`}
        >
          {/* Cabeçalho: Logo PlayHub + botão recolher (<) alinhado à direita */}
          <div
            className={`relative flex shrink-0 items-center ${
              collapsed ? 'justify-center pb-2' : 'justify-between px-4 pb-3'
            }`}
          >
            <div className="group relative flex items-center">
              <button
                type="button"
                onClick={collapsed ? onToggleCollapse : () => onSelectTab('home')}
                aria-label={collapsed ? 'Expandir menu lateral' : 'Ir para Início'}
                className={`flex items-center text-left transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus:outline-none ${
                  collapsed
                    ? 'h-11 w-11 justify-center rounded-full hover:scale-105 hover:bg-white/10'
                    : 'overflow-hidden'
                }`}
              >
                <PlayHubLogo size={collapsed ? 30 : 28} showWordmark={!collapsed} />
              </button>

              {collapsed && (
                <span
                  role="tooltip"
                  className="pointer-events-none absolute left-[calc(100%+12px)] top-1/2 z-50 -translate-x-1 -translate-y-1/2 whitespace-nowrap rounded-xl border border-white/15 bg-zinc-950/95 px-2.5 py-1 text-[11px] font-medium text-zinc-100 opacity-0 shadow-xl transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-100"
                >
                  Expandir
                </span>
              )}
            </div>

            {!collapsed && (
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="Recolher menu lateral"
                title="Recolher menu"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-zinc-200 transition-all duration-200 hover:bg-white/20 hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Busca rápida */}
          <div className={`shrink-0 ${collapsed ? 'pb-1.5' : 'px-3 pb-2.5'}`}>
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label="Buscar (Ctrl+K)"
              title="Buscar (Ctrl+K)"
              className={`group flex items-center border border-white/[0.09] bg-white/[0.05] text-zinc-300 transition-all duration-200 hover:border-white/25 hover:bg-white/[0.12] hover:text-white ${
                collapsed
                  ? 'mx-auto h-11 w-11 justify-center rounded-full'
                  : 'h-9 w-full justify-between rounded-2xl px-3 text-xs'
              }`}
            >
              <span className="flex items-center gap-2">
                <Search
                  className={collapsed ? 'h-[18px] w-[18px] shrink-0' : 'h-3.5 w-3.5 shrink-0 text-zinc-400 group-hover:text-white'}
                  strokeWidth={1.85}
                />
                {!collapsed && <span className="transition-opacity duration-300">Buscar</span>}
              </span>
              {!collapsed && (
                <kbd className="rounded-md border border-white/15 bg-black/40 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 tabular-nums">
                  Ctrl K
                </kbd>
              )}
            </button>
          </div>

          {/* Área de navegação rolável com Indicador Líquido Único Deslizante */}
          <nav
            ref={navContainerRef}
            aria-label="Seções e plataformas"
            className={`no-scrollbar relative flex flex-1 flex-col overflow-y-auto overflow-x-hidden ${
              collapsed ? 'w-full items-center gap-1.5 px-1 py-1' : 'gap-1.5 py-5'
            }`}
          >
            {/* Indicador Líquido Único com mola + curvas côncavas 18px encostadas no trilho direito */}
            {!collapsed && (
              <div
                aria-hidden="true"
                className="glassy-liquid-pill"
                style={{
                  top: pillRect.top,
                  height: pillRect.height,
                  opacity: pillRect.visible ? 1 : 0,
                }}
              />
            )}

            {/* Itens principais */}
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const count = getCount(item.id);

              return (
                <button
                  key={item.id}
                  ref={setItemRef(item.id)}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  aria-label={item.label}
                  title={collapsed ? item.label : undefined}
                  className={`relative z-10 flex shrink-0 items-center ${
                    collapsed
                      ? `mx-auto h-11 w-11 justify-center rounded-full transition-all duration-200 ${
                          isActive
                            ? 'bg-[#f8fafc] text-zinc-950 shadow-[0_0_20px_rgba(255,255,255,0.45)]'
                            : 'border border-white/[0.07] bg-white/[0.04] text-zinc-300 hover:border-white/25 hover:bg-white/[0.11] hover:text-white'
                        }`
                      : `h-10 justify-between pl-3.5 pr-4 text-[13px] transition-all duration-200 ${
                          isActive
                            ? 'ml-3 mr-0 rounded-l-2xl border-0 border-transparent bg-transparent font-semibold text-[#09090b] shadow-none'
                            : 'mx-3 rounded-2xl border border-white/[0.07] bg-white/[0.04] font-medium text-zinc-200 hover:translate-x-0.5 hover:border-white/25 hover:bg-white/[0.11] hover:text-white'
                        }`
                  }`}
                >
                  <span className={`flex min-w-0 items-center ${collapsed ? 'justify-center' : 'gap-2.5'}`}>
                    <Icon
                      className={`h-[18px] w-[18px] shrink-0 transition-colors duration-200 ${
                        isActive
                          ? 'text-[#09090b]'
                          : item.accent === 'live'
                            ? 'text-red-400'
                            : item.accent === 'anime'
                              ? 'text-fuchsia-400'
                              : item.accent === 'kids'
                                ? 'text-sky-400'
                                : 'text-zinc-400'
                      }`}
                      strokeWidth={isActive ? 2.2 : 1.75}
                    />
                    {!collapsed && (
                      <span className="truncate transition-opacity duration-300">
                        {item.label}
                      </span>
                    )}
                  </span>

                  {collapsed && count > 0 && !isActive && (
                    <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-white/85" />
                  )}

                  {!collapsed && item.badge ? (
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-wide ${
                        isActive
                          ? 'bg-zinc-950/10 text-zinc-900'
                          : item.accent === 'live'
                            ? 'bg-red-500/20 text-red-300 ring-1 ring-red-400/35'
                            : item.accent === 'anime'
                              ? 'bg-fuchsia-500/15 text-fuchsia-300 ring-1 ring-fuchsia-400/25'
                              : 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/25'
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : !collapsed && count > 0 ? (
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[11px] tabular-nums ${
                        isActive
                          ? 'bg-zinc-950/10 text-zinc-900'
                          : 'bg-white/[0.08] text-zinc-300'
                      }`}
                    >
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}

            {/* Divisor sutil */}
            <div
              className={
                collapsed
                  ? 'my-1.5 h-px w-6 shrink-0 bg-white/15'
                  : 'mx-3 my-2 h-px shrink-0 bg-white/12'
              }
            />

            {/* Seção: PLATAFORMAS */}
            {!collapsed && (
              <p className="px-4 pb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                Plataformas
              </p>
            )}

            <div
              className={`flex flex-col ${
                collapsed ? 'items-center gap-1.5 pb-1' : 'gap-1.5 pb-2'
              }`}
            >
              {STREAMING_PLATFORMS.map((platform) => {
                const key = `platform:${platform.id}`;
                const isPlatActive = activeTab === 'platform' && activePlatform === platform.id;

                return (
                  <button
                    key={platform.id}
                    ref={setItemRef(key)}
                    type="button"
                    onClick={() => onSelectPlatform?.(platform.id)}
                    onMouseEnter={() => onHoverPlatform?.(platform.id)}
                    onMouseLeave={() => onHoverPlatform?.(null)}
                    onFocus={() => onHoverPlatform?.(platform.id)}
                    onBlur={() => onHoverPlatform?.(null)}
                    aria-label={platform.name}
                    title={collapsed ? platform.name : undefined}
                    style={
                      {
                        '--brand-color': platform.accentHex,
                        '--plat-rgb': platform.primaryRgb,
                      } as CSSProperties
                    }
                    className={`relative z-10 flex shrink-0 items-center ${
                      collapsed
                        ? `glassy-collapsed-dot-btn mx-auto h-8 w-8 justify-center rounded-full border ${
                            isPlatActive
                              ? 'border-white/80 bg-white/15 ring-1 ring-white/70'
                              : 'border-white/[0.06] bg-white/[0.03]'
                          }`
                        : `min-h-[42px] gap-3 px-3.5 py-2.5 text-left ${
                            isPlatActive
                              ? 'ml-3 mr-0 rounded-l-2xl border-0 border-transparent bg-transparent text-[#09090b] shadow-none'
                              : 'glassy-platform-btn mx-3 rounded-2xl border border-white/[0.07] bg-white/[0.04]'
                          }`
                    }`}
                  >
                    <span
                      className="glassy-platform-dot h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor: platform.accentHex,
                        boxShadow: `0 0 ${isPlatActive ? '12px 2px' : '8px'} rgba(${platform.primaryRgb}, ${isPlatActive ? '0.95' : '0.68'})`,
                      }}
                    />
                    {!collapsed && (
                      <PlatformLogo
                        id={platform.id}
                        preserveAspectRatio="xMinYMid meet"
                        className={`glassy-platform-logo shrink-0 ${SIDEBAR_PLATFORM_LOGO_CLASS[platform.id]} ${
                          isPlatActive ? '!text-[#09090b] !filter-none' : ''
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </nav>

          {/* Rodapé fixo: Tutorial Guiado + Configurações */}
          <div
            className={`flex shrink-0 flex-col border-t border-white/10 ${
              collapsed ? 'mt-1.5 items-center gap-1.5 pt-2.5' : 'gap-1.5 px-3 pt-2.5'
            }`}
          >
            <button
              ref={setItemRef('guide')}
              type="button"
              onClick={onOpenGuide}
              aria-label="Tutorial Guiado"
              title={collapsed ? 'Tutorial Guiado' : undefined}
              className={`flex items-center border border-white/[0.07] bg-white/[0.04] text-zinc-300 transition-all duration-200 hover:border-white/25 hover:bg-white/[0.11] hover:text-white ${
                collapsed
                  ? 'mx-auto h-10 w-10 justify-center rounded-full'
                  : 'h-9 w-full gap-2.5 rounded-2xl px-3 text-xs font-medium hover:translate-x-0.5'
              }`}
            >
              <HelpCircle className="h-4 w-4 shrink-0 text-zinc-400" strokeWidth={1.75} />
              {!collapsed && <span className="truncate">Tutorial Guiado</span>}
            </button>

            <button
              ref={setItemRef('settings')}
              type="button"
              onClick={onOpenSettings}
              aria-label="Configurações"
              title={collapsed ? 'Configurações' : undefined}
              className={`flex items-center border border-white/[0.07] bg-white/[0.04] text-zinc-300 transition-all duration-200 hover:border-white/25 hover:bg-white/[0.11] hover:text-white ${
                collapsed
                  ? 'mx-auto h-10 w-10 justify-center rounded-full'
                  : 'h-9 w-full gap-2.5 rounded-2xl px-3 text-xs font-medium hover:translate-x-0.5'
              }`}
            >
              <Settings className="h-4 w-4 shrink-0 text-zinc-400" strokeWidth={1.75} />
              {!collapsed && <span className="truncate">Configurações</span>}
            </button>
          </div>
        </div>

        {/* COLUNA DIREITA: Trilho Vertical Branco (#f8fafc) que recolhe suavemente (w-11 ↔ w-0) */}
        <div
          aria-hidden={collapsed}
          className={`flex shrink-0 flex-col items-center justify-between overflow-hidden rounded-r-[27px] bg-[#f8fafc] text-zinc-950 transition-all duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            collapsed
              ? 'pointer-events-none w-0 py-0 opacity-0'
              : 'w-11 py-3.5 opacity-100'
          }`}
        >
          {/* Atalhos rápidos no topo */}
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              tabIndex={collapsed ? -1 : 0}
              onClick={onOpenSearch}
              aria-label="Busca rápida"
              title="Buscar (Ctrl+K)"
              className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-700 transition-colors hover:bg-zinc-950/10 hover:text-zinc-950"
            >
              <Search className="h-4 w-4" strokeWidth={2} />
            </button>
            <button
              type="button"
              tabIndex={collapsed ? -1 : 0}
              onClick={onOpenGuide}
              aria-label="Tutorial Guiado"
              title="Tutorial Guiado"
              className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-700 transition-colors hover:bg-zinc-950/10 hover:text-zinc-950"
            >
              <HelpCircle className="h-4 w-4" strokeWidth={2} />
            </button>
            <button
              type="button"
              tabIndex={collapsed ? -1 : 0}
              onClick={onOpenSettings}
              aria-label="Configurações"
              title="Configurações"
              className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-700 transition-colors hover:bg-zinc-950/10 hover:text-zinc-950"
            >
              <Settings className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>

          {/* Rótulo vertical rotacionado da aba ou plataforma ativa */}
          <div className="flex flex-1 flex-col items-center justify-center gap-2.5 overflow-hidden py-4">
            {activePlatformConfig && (
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{
                  backgroundColor: activePlatformConfig.accentHex,
                  boxShadow: `0 0 8px rgba(${activePlatformConfig.primaryRgb}, 0.85)`,
                }}
              />
            )}
            <span className="glassy-rail-label select-none whitespace-nowrap text-[10px] font-bold uppercase tracking-[0.26em] text-zinc-900/75">
              {activeRailLabel}
            </span>
          </div>

          {/* Indicador discreto na base do trilho */}
          <div className="h-2 w-2 rounded-full bg-zinc-900/20" />
        </div>
      </div>
    </aside>
  );
}
