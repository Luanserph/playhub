import { isAndroid, isDesktopTauri, isIOS, isTauriRuntime } from '../services/platform';

export type IosExternalPlayerId = 'outplayer' | 'vlc' | 'infuse';

export function buildIosExternalPlayerUrl(player: IosExternalPlayerId, videoUrl: string): string {
  const cleaned = videoUrl.trim();
  if (player === 'outplayer') {
    return `outplayer://${cleaned}`;
  }
  if (player === 'vlc') {
    return `vlc-x-callback://x-callback-url/stream?url=${encodeURIComponent(cleaned)}`;
  }
  return `infuse://x-callback-url/play?url=${encodeURIComponent(cleaned)}`;
}

export function openIosExternalPlayer(player: IosExternalPlayerId, videoUrl: string): void {
  if (typeof window === 'undefined' || !videoUrl.trim()) return;
  window.location.href = buildIosExternalPlayerUrl(player, videoUrl);
}

declare global {
  interface Window {
    PlayHubAndroid?: {
      openVideoUrl?: (url: string, title?: string, startPositionMs?: number) => boolean;
      tapWebView?: (normX: number, normY: number) => void;
      hasExternalVideoPlayer?: () => boolean;
      isAmazonDevice?: () => boolean;
      openVlcStore?: () => boolean;
    };
    __playhubHandleBack?: () => 'handled' | 'exit';
    __playhubMediaKey?: (keyName: string) => void;
  }
}

export const VLC_PLAY_STORE_URL =
  'https://play.google.com/store/apps/details?id=org.videolan.vlc';
export const VLC_AMAZON_APPSTORE_URL = 'amzn://apps/android?p=org.videolan.vlc';

export function isAmazonFireDevice(): boolean {
  if (typeof window !== 'undefined') {
    try {
      if (window.PlayHubAndroid?.isAmazonDevice?.()) return true;
    } catch {
      // ignora
    }
  }
  if (typeof navigator === 'undefined') return false;
  return /\b(AFT\w*|Amazon)\b/i.test(navigator.userAgent || '');
}

export function hasExternalVideoPlayer(): boolean {
  if (typeof window !== 'undefined' && window.PlayHubAndroid?.hasExternalVideoPlayer) {
    try {
      return Boolean(window.PlayHubAndroid.hasExternalVideoPlayer());
    } catch {
      return false;
    }
  }
  return true;
}

export async function openVlcStore(): Promise<void> {
  if (typeof window !== 'undefined' && window.PlayHubAndroid?.openVlcStore) {
    try {
      if (window.PlayHubAndroid.openVlcStore()) return;
    } catch {
      // fallback abaixo
    }
  }
  await openExternalUrl(isAmazonFireDevice() ? VLC_AMAZON_APPSTORE_URL : VLC_PLAY_STORE_URL);
}

export { isTauriRuntime };

export function isExternalHttpUrl(rawUrl: string): boolean {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl.trim())) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (typeof window !== 'undefined' && parsed.origin === window.location.origin) {
      return false;
    }
    if (
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
      parsed.port === '3001'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  const cleaned = url.trim();
  if (!cleaned) return;

  if (isTauriRuntime()) {
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(cleaned);
      return;
    } catch {
      // Fallback para plugin-shell no Desktop
      if (isDesktopTauri()) {
        try {
          const { open } = await import('@tauri-apps/plugin-shell');
          await open(cleaned);
          return;
        } catch {
          // Segue para fallback web
        }
      }
    }
  }

  window.open(cleaned, '_blank', 'noopener,noreferrer');
}

/**
 * Abre uma URL de vídeo em um player externo.
 * - No Android Tauri: usa a bridge Kotlin `PlayHubAndroid.openVideoUrl` (Intent `video/*`).
 * - No iOS/iPadOS Safari/PWA: abre via URL Scheme do VLC for Mobile por padrão (também há botões Outplayer/Infuse).
 * - No Desktop/Web: abre via plugin-opener ou nova aba.
 */
export async function openExternalVideoUrl(
  url: string,
  title?: string,
  startPositionMs = 0
): Promise<boolean> {
  const cleaned = url.trim();
  if (!cleaned) return false;

  if (isAndroid() && typeof window !== 'undefined' && window.PlayHubAndroid?.openVideoUrl) {
    try {
      const safePos = Number.isFinite(startPositionMs) && startPositionMs > 0 ? Math.floor(startPositionMs) : 0;
      return Boolean(window.PlayHubAndroid.openVideoUrl(cleaned, title ?? '', safePos));
    } catch {
      return false;
    }
  }

  if (isIOS() && /^https?:\/\//i.test(cleaned)) {
    openIosExternalPlayer('vlc', cleaned);
    return true;
  }

  await openExternalUrl(cleaned);
  return true;
}

export function installExternalLinkInterceptor(): () => void {
  const handleClick = (event: MouseEvent) => {
    if (event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
    if (!anchor) return;
    if (anchor.hasAttribute('download')) return;

    const href = anchor.href;
    if (!isExternalHttpUrl(href)) return;

    event.preventDefault();
    void openExternalUrl(href);
  };

  document.addEventListener('click', handleClick);
  return () => {
    document.removeEventListener('click', handleClick);
  };
}
