import { isAndroid, isDesktopTauri, isTauri } from '../services/platform';

declare global {
  interface Window {
    PlayHubAndroid?: {
      openVideoUrl?: (url: string, title?: string, startPositionMs?: number) => boolean;
    };
    __playhubHandleBack?: () => 'handled' | 'exit';
  }
}

export const VLC_PLAY_STORE_URL =
  'https://play.google.com/store/apps/details?id=org.videolan.vlc';

export function isTauriRuntime(): boolean {
  return isTauri();
}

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

  if (isTauri()) {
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
 * No Android, usa a bridge Kotlin nativa `PlayHubAndroid.openVideoUrl`
 * (Intent ACTION_VIEW com MIME type `video/*`), evitando redirecionamento para o Chrome.
 * Retorna `false` se nenhum player de vídeo compatível estiver instalado no Android.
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
