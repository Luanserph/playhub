import { isTauriRuntime } from './platform';

export interface NativeTorrentStreamInfo {
  url: string;
  fileName: string;
  fileSize: number;
  contentType: string;
}

export async function startNativeTorrentStream(magnet: string): Promise<NativeTorrentStreamInfo> {
  if (!isTauriRuntime()) {
    throw new Error('Motor BitTorrent nativo disponível apenas no aplicativo Tauri.');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<NativeTorrentStreamInfo>('start_torrent_stream', { magnet });
}

export async function stopNativeTorrentStream(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('stop_torrent_stream');
  } catch {
    // Ignora caso nenhuma sessão esteja ativa
  }
}

const INCOMPATIBLE_ANDROID_MEDIA_REGEX =
  /\.(mkv|avi)(\?|$)|\b(hevc|x265|h\.?265|10bit|ac3|eac3|ddp|dts|dts-hd|truehd|atmos)\b/i;

export function isAndroidWebViewCompatibleFile(
  fileName: string,
  contentType?: string,
  releaseHint?: string
): boolean {
  const lowerName = fileName.toLowerCase();
  const isMp4OrWebm =
    lowerName.endsWith('.mp4') ||
    lowerName.endsWith('.m4v') ||
    lowerName.endsWith('.webm') ||
    contentType === 'video/mp4' ||
    contentType === 'video/webm';

  if (!isMp4OrWebm) return false;
  if (INCOMPATIBLE_ANDROID_MEDIA_REGEX.test(fileName)) return false;
  if (releaseHint && INCOMPATIBLE_ANDROID_MEDIA_REGEX.test(releaseHint)) return false;
  return true;
}
