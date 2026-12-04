import { getApiBaseUrl, hasBackendServer, isTauriRuntime } from './platform';

export type IptvCategory = 'live' | 'movie' | 'series';

export interface IptvEntry {
  id: string;
  tvgId: string;
  name: string;
  normalizedTitle: string;
  logo: string | null;
  group: string;
  url: string;
  category: IptvCategory;
  isSeries: boolean;
  season?: number;
  episode?: number;
  seriesTitle?: string;
  normalizedSeriesTitle?: string;
}

export interface CachedUnifiedIptvPlaylist {
  id: 'unified';
  url: string;
  live: IptvEntry[];
  movies: IptvEntry[];
  series: IptvEntry[];
  liveGroups: string[];
  movieGroups: string[];
  seriesGroups: string[];
  updatedAt: number;
}

export interface EpgProgramme {
  title: string;
  start: number;
  end: number;
}

export interface CachedEpgData {
  id: 'epg';
  url: string;
  updatedAt: number;
  channelCount: number;
  programmeCount: number;
  byChannel: Record<string, EpgProgramme[]>;
}

export interface CurrentProgramInfo {
  title: string;
  start: number;
  end: number;
  startLabel: string;
  endLabel: string;
  progressPercent: number;
}

export interface SyncIptvAndEpgResult {
  playlist: {
    ok: boolean;
    liveCount: number;
    movieCount: number;
    seriesCount: number;
    normalizedUrl?: string;
    convertedToHls?: boolean;
    error?: string;
    data?: CachedUnifiedIptvPlaylist;
  };
  epg: {
    ok: boolean;
    skipped: boolean;
    channelCount: number;
    programmeCount: number;
    error?: string;
    data?: CachedEpgData;
  };
}

export function normalizeXtreamM3uUrl(rawUrl: string): {
  url: string;
  convertedToHls: boolean;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { url: '', convertedToHls: false };

  const isXtreamM3uPlus =
    /get\.php/i.test(trimmed) && /[?&]type=m3u_plus(?:&|$)/i.test(trimmed);
  const hasOutputParam = /[?&]output=/i.test(trimmed);

  if (isXtreamM3uPlus && !hasOutputParam) {
    const separator = trimmed.includes('?') ? '&' : '?';
    return {
      url: `${trimmed}${separator}output=hls`,
      convertedToHls: true,
    };
  }

  return { url: trimmed, convertedToHls: false };
}

const DB_NAME = 'playhub_iptv_db';
const DB_VERSION = 2;
const STORE_PLAYLIST = 'unified_playlist';
const STORE_EPG = 'epg_cache';
const PLAYLIST_TTL_MS = 6 * 60 * 60 * 1000; // 6 horas
const EPG_TTL_MS = 2 * 60 * 60 * 1000; // 2 horas
const EPG_WINDOW_PAST_MS = 30 * 60 * 1000; // 30 min atrás (cobre programas em andamento)
const EPG_WINDOW_FUTURE_MS = 6 * 60 * 60 * 1000; // próximas 6 horas

let memoryPlaylist: CachedUnifiedIptvPlaylist | null = null;
let memoryEpg: CachedEpgData | null = null;
const inFlightPlaylistSyncs = new Map<string, Promise<CachedUnifiedIptvPlaylist>>();
const inFlightEpgSyncs = new Map<string, Promise<CachedEpgData>>();

const EPISODE_PATTERN =
  /(?:^|[\s\-._|([])(?:S|T)\s*(\d{1,2})\s*[-._\s]?E\s*(\d{1,3})(?:$|[\s\-._|)\]])/i;
const ALT_EPISODE_PATTERN =
  /(?:^|[\s\-._|([])(\d{1,2})\s*[xX]\s*(\d{1,3})(?:$|[\s\-._|)\]])/;
const VOD_FILE_EXT_PATTERN = /\.(mp4|mkv|avi|m4v|mov)(\?|$)/i;

export function normalizeIptvTitle(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\((?:19|20)\d{2}\)/g, ' ')
    .replace(
      /\b(4k|uhd|fhd|hd|sd|1080p|720p|2160p|dub|dublado|leg|legendado|dual|h265|hevc|x264|web-dl|bluray|cam)\b/gi,
      ' '
    )
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function extractAttr(line: string, attrName: string): string {
  const regex = new RegExp(`${attrName}\\s*=\\s*"([^"]*)"`, 'i');
  const match = line.match(regex);
  if (match && match[1]) return match[1].trim();
  const singleRegex = new RegExp(`${attrName}\\s*=\\s*'([^']*)'`, 'i');
  const singleMatch = line.match(singleRegex);
  return singleMatch?.[1]?.trim() ?? '';
}

export function parseUnifiedM3uPlaylist(rawText: string): {
  live: IptvEntry[];
  movies: IptvEntry[];
  series: IptvEntry[];
  liveGroups: string[];
  movieGroups: string[];
  seriesGroups: string[];
} {
  const live: IptvEntry[] = [];
  const movies: IptvEntry[] = [];
  const series: IptvEntry[] = [];

  const liveGroupSet = new Set<string>();
  const movieGroupSet = new Set<string>();
  const seriesGroupSet = new Set<string>();

  let pendingMeta: {
    tvgId: string;
    name: string;
    logo: string | null;
    group: string;
  } | null = null;

  let totalIdx = 0;
  let cursor = 0;
  const totalLen = rawText.length;

  // Leitura linha a linha sem .split() para evitar picos de memória em listas 40.000+ itens
  while (cursor < totalLen) {
    const nlIdx = rawText.indexOf('\n', cursor);
    const lineEnd = nlIdx === -1 ? totalLen : nlIdx;
    const rawLine =
      lineEnd > cursor && rawText.charCodeAt(lineEnd - 1) === 13
        ? rawText.slice(cursor, lineEnd - 1)
        : rawText.slice(cursor, lineEnd);
    cursor = nlIdx === -1 ? totalLen : nlIdx + 1;

    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF')) {
      const commaIdx = line.lastIndexOf(',');
      const metaPart = commaIdx >= 0 ? line.slice(0, commaIdx) : line;
      const rawName = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : '';

      const tvgId = extractAttr(metaPart, 'tvg-id');
      const tvgName = extractAttr(metaPart, 'tvg-name');
      const rawLogo = extractAttr(metaPart, 'tvg-logo');
      const rawGroup = extractAttr(metaPart, 'group-title');

      const name = rawName || tvgName || `Item ${totalIdx + 1}`;
      const group = rawGroup || 'Geral';
      const logo =
        rawLogo && (/^https?:\/\//i.test(rawLogo) || rawLogo.startsWith('data:image/'))
          ? rawLogo
          : null;

      pendingMeta = { tvgId, name, logo, group };
      continue;
    }

    if (line.startsWith('#')) continue;

    if (pendingMeta && /^https?:\/\//i.test(line)) {
      const { tvgId, name, logo, group } = pendingMeta;
      pendingMeta = null;

      const lowerUrl = line.toLowerCase();
      const nameEpMatch = name.match(EPISODE_PATTERN) || name.match(ALT_EPISODE_PATTERN);
      const groupEpMatch = !nameEpMatch
        ? group.match(EPISODE_PATTERN) || group.match(ALT_EPISODE_PATTERN)
        : null;
      const epMatch = nameEpMatch || groupEpMatch;

      const isMovieUrl = lowerUrl.includes('/movie/');
      const isSeriesUrl = lowerUrl.includes('/series/');
      const isVodFileExt = VOD_FILE_EXT_PATTERN.test(lowerUrl);

      let category: IptvCategory;
      if (isMovieUrl) {
        category = 'movie';
      } else if (isSeriesUrl || Boolean(epMatch)) {
        category = 'series';
      } else if (isVodFileExt) {
        category = 'movie';
      } else {
        category = 'live';
      }

      let season: number | undefined;
      let episode: number | undefined;
      let seriesTitle: string | undefined;

      if (category === 'series') {
        if (nameEpMatch) {
          season = Number.parseInt(nameEpMatch[1], 10);
          episode = Number.parseInt(nameEpMatch[2], 10);
          const idx = nameEpMatch.index ?? -1;
          seriesTitle = idx > 0 ? name.slice(0, idx).replace(/[\s\-|:–—]+$/, '').trim() : name;
        } else if (groupEpMatch) {
          season = Number.parseInt(groupEpMatch[1], 10);
          episode = Number.parseInt(groupEpMatch[2], 10);
          seriesTitle = name;
        } else {
          seriesTitle = name;
        }
      }

      const normalizedTitle = normalizeIptvTitle(name);
      const normalizedSeriesTitle = seriesTitle ? normalizeIptvTitle(seriesTitle) : undefined;

      const entry: IptvEntry = {
        id: tvgId ? `${category}-${tvgId}-${totalIdx}` : `${category}-${totalIdx}`,
        tvgId,
        name,
        normalizedTitle,
        logo,
        group,
        url: line,
        category,
        isSeries: category === 'series',
        ...(season !== undefined && Number.isFinite(season) ? { season } : {}),
        ...(episode !== undefined && Number.isFinite(episode) ? { episode } : {}),
        ...(seriesTitle ? { seriesTitle } : {}),
        ...(normalizedSeriesTitle ? { normalizedSeriesTitle } : {}),
      };
      totalIdx++;

      if (category === 'live') {
        live.push(entry);
        liveGroupSet.add(group);
      } else if (category === 'movie') {
        movies.push(entry);
        movieGroupSet.add(group);
      } else {
        series.push(entry);
        seriesGroupSet.add(group);
      }
    } else {
      pendingMeta = null;
    }
  }

  const sortPt = (a: string, b: string) => a.localeCompare(b, 'pt-BR');
  return {
    live,
    movies,
    series,
    liveGroups: Array.from(liveGroupSet).sort(sortPt),
    movieGroups: Array.from(movieGroupSet).sort(sortPt),
    seriesGroups: Array.from(seriesGroupSet).sort(sortPt),
  };
}

function decodeXmlEntities(raw: string): string {
  const cleaned = raw.replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, '$1').trim();
  if (!cleaned.includes('&')) return cleaned;
  return cleaned
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

export function parseXmltvTimestamp(raw: string): number | null {
  const trimmed = raw.trim();
  const match = trimmed.match(
    /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\s*([+-])(\d{2})(\d{2})|\s*(Z))?/i
  );
  if (!match) return null;

  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10) - 1;
  const day = Number.parseInt(match[3], 10);
  const hour = Number.parseInt(match[4], 10);
  const minute = Number.parseInt(match[5], 10);
  const second = match[6] ? Number.parseInt(match[6], 10) : 0;

  if (match[7] && match[8] && match[9]) {
    const sign = match[7] === '+' ? 1 : -1;
    const tzHours = Number.parseInt(match[8], 10);
    const tzMins = Number.parseInt(match[9], 10);
    const offsetMs = sign * (tzHours * 60 + tzMins) * 60_000;
    return Date.UTC(year, month, day, hour, minute, second) - offsetMs;
  }

  if (match[10]) {
    return Date.UTC(year, month, day, hour, minute, second);
  }

  return new Date(year, month, day, hour, minute, second).getTime();
}

export function parseXmltvEpg(
  rawXml: string,
  nowMs = Date.now()
): {
  byChannel: Record<string, EpgProgramme[]>;
  channelCount: number;
  programmeCount: number;
} {
  const minEnd = nowMs - EPG_WINDOW_PAST_MS;
  const maxStart = nowMs + EPG_WINDOW_FUTURE_MS;
  const byChannel: Record<string, EpgProgramme[]> = {};
  let programmeCount = 0;

  let cursor = 0;
  const len = rawXml.length;

  while (cursor < len) {
    const startIdx = rawXml.indexOf('<programme', cursor);
    if (startIdx === -1) break;

    const openEnd = rawXml.indexOf('>', startIdx + 10);
    if (openEnd === -1) break;

    const closeIdx = rawXml.indexOf('</programme>', openEnd + 1);
    if (closeIdx === -1) break;

    cursor = closeIdx + 12;

    const openTag = rawXml.slice(startIdx + 10, openEnd);
    const channelRaw = extractAttr(openTag, 'channel');
    if (!channelRaw) continue;

    const startRaw = extractAttr(openTag, 'start');
    const stopRaw = extractAttr(openTag, 'stop');
    const start = parseXmltvTimestamp(startRaw);
    const end = parseXmltvTimestamp(stopRaw);
    if (start === null || end === null || end <= start) continue;

    // Mantém apenas programas em exibição ou das próximas 6 horas
    if (end <= minEnd || start >= maxStart) continue;

    const inner = rawXml.slice(openEnd + 1, closeIdx);
    const titleStart = inner.indexOf('<title');
    if (titleStart === -1) continue;
    const titleTagEnd = inner.indexOf('>', titleStart + 6);
    if (titleTagEnd === -1) continue;
    const titleClose = inner.indexOf('</title>', titleTagEnd + 1);
    if (titleClose === -1) continue;

    const title = decodeXmlEntities(inner.slice(titleTagEnd + 1, titleClose));
    if (!title) continue;

    const channelKey = channelRaw.trim().toLowerCase();
    if (!byChannel[channelKey]) {
      byChannel[channelKey] = [];
    }
    byChannel[channelKey].push({ title, start, end });
    programmeCount++;
  }

  const keys = Object.keys(byChannel);
  for (let i = 0; i < keys.length; i++) {
    byChannel[keys[i]].sort((a, b) => a.start - b.start);
  }

  return {
    byChannel,
    channelCount: keys.length,
    programmeCount,
  };
}

function formatClockTime(epochMs: number): string {
  const date = new Date(epochMs);
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function getCurrentProgram(
  tvgId: string | null | undefined,
  epgData?: CachedEpgData | null,
  nowMs = Date.now()
): CurrentProgramInfo | null {
  if (!tvgId || !tvgId.trim()) return null;
  const source = epgData ?? memoryEpg;
  if (!source) return null;

  const key = tvgId.trim().toLowerCase();
  const list = source.byChannel[key];
  if (!list || list.length === 0) return null;

  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    if (p.start <= nowMs && p.end > nowMs) {
      const span = Math.max(1, p.end - p.start);
      const progressPercent = Math.max(0, Math.min(100, Math.round(((nowMs - p.start) / span) * 100)));
      return {
        title: p.title,
        start: p.start,
        end: p.end,
        startLabel: formatClockTime(p.start),
        endLabel: formatClockTime(p.end),
        progressPercent,
      };
    }
  }
  return null;
}

function openIptvDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PLAYLIST)) {
          db.createObjectStore(STORE_PLAYLIST, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_EPG)) {
          db.createObjectStore(STORE_EPG, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getCachedUnifiedPlaylist(): Promise<CachedUnifiedIptvPlaylist | null> {
  if (memoryPlaylist) return memoryPlaylist;

  const db = await openIptvDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PLAYLIST, 'readonly');
      const req = tx.objectStore(STORE_PLAYLIST).get('unified');
      req.onsuccess = () => {
        const data = (req.result as CachedUnifiedIptvPlaylist | undefined) ?? null;
        if (data) memoryPlaylist = data;
        resolve(data);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function saveCachedUnifiedPlaylist(playlist: CachedUnifiedIptvPlaylist): Promise<void> {
  memoryPlaylist = playlist;
  const db = await openIptvDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_PLAYLIST, 'readwrite');
      tx.objectStore(STORE_PLAYLIST).put(playlist);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getCachedEpg(): Promise<CachedEpgData | null> {
  if (memoryEpg) return memoryEpg;

  const db = await openIptvDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_EPG, 'readonly');
      const req = tx.objectStore(STORE_EPG).get('epg');
      req.onsuccess = () => {
        const data = (req.result as CachedEpgData | undefined) ?? null;
        if (data) memoryEpg = data;
        resolve(data);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function saveCachedEpg(epg: CachedEpgData): Promise<void> {
  memoryEpg = epg;
  const db = await openIptvDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_EPG, 'readwrite');
      tx.objectStore(STORE_EPG).put(epg);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function fetchRawM3uText(url: string): Promise<string> {
  const cleaned = url.trim();
  if (!/^https?:\/\//i.test(cleaned)) {
    throw new Error('URL inválida (deve começar com http:// ou https://).');
  }

  // 1. No Tauri (Windows, Android e Fire TV): SEMPRE via comando Rust nativo (nunca cai no fetch do navegador)
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<string>('fetch_m3u_playlist', { url: cleaned });
    } catch (rustErr) {
      const msg =
        typeof rustErr === 'string'
          ? rustErr
          : rustErr instanceof Error
            ? rustErr.message
            : String(rustErr);
      throw new Error(msg || 'Falha ao baixar lista IPTV pelo motor nativo.');
    }
  }

  // 2. No Web / PWA: usa exclusivamente o proxy POST /api/iptv/fetch do Servidor LAN (nunca fetch direto sujeito a CORS)
  if (hasBackendServer()) {
    const base = getApiBaseUrl();
    if (base) {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 48_000);
      try {
        const res = await window.fetch(`${base}/api/iptv/fetch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: cleaned }),
          signal: controller.signal,
        });
        if (!res.ok) {
          let serverError = `Servidor LAN retornou HTTP ${res.status}.`;
          try {
            const payload = (await res.json()) as { error?: unknown };
            if (typeof payload?.error === 'string' && payload.error.trim()) {
              serverError = payload.error.trim();
            }
          } catch {
            // mantém mensagem HTTP
          }
          throw new Error(serverError);
        }
        return await res.text();
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw new Error(
            'Tempo esgotado (48s) ao baixar lista IPTV pelo Servidor LAN.'
          );
        }
        throw err instanceof Error
          ? err
          : new Error('Falha ao comunicar com o Servidor LAN para baixar a lista IPTV.');
      } finally {
        window.clearTimeout(timer);
      }
    }
  }

  throw new Error(
    'Navegadores bloqueiam listas IPTV HTTP por segurança (CORS). Use o aplicativo PlayHub (Windows / Android / Fire TV) ou conecte o IP do Servidor LAN do seu PC nas Configurações.'
  );
}

export async function syncUnifiedPlaylist(
  m3uUrl: string,
  forceRefresh = false
): Promise<CachedUnifiedIptvPlaylist> {
  const { url: cleanedUrl } = normalizeXtreamM3uUrl(m3uUrl);
  if (!cleanedUrl) {
    return {
      id: 'unified',
      url: '',
      live: [],
      movies: [],
      series: [],
      liveGroups: [],
      movieGroups: [],
      seriesGroups: [],
      updatedAt: Date.now(),
    };
  }

  if (!forceRefresh) {
    const cached = await getCachedUnifiedPlaylist();
    if (
      cached &&
      cached.url === cleanedUrl &&
      cached.live.length + cached.movies.length + cached.series.length > 0 &&
      Date.now() - cached.updatedAt < PLAYLIST_TTL_MS
    ) {
      return cached;
    }
  }

  const inflightKey = `${cleanedUrl}:${forceRefresh ? 'force' : 'auto'}`;
  const existing = inFlightPlaylistSyncs.get(inflightKey);
  if (existing) return existing;

  const task = (async () => {
    const rawText = await fetchRawM3uText(cleanedUrl);
    if (!rawText.includes('#EXTINF') && !rawText.includes('#EXTM3U')) {
      throw new Error('O link informado não retornou uma lista M3U8 válida (#EXTM3U / #EXTINF).');
    }
    const parsed = parseUnifiedM3uPlaylist(rawText);
    const playlist: CachedUnifiedIptvPlaylist = {
      id: 'unified',
      url: cleanedUrl,
      ...parsed,
      updatedAt: Date.now(),
    };
    await saveCachedUnifiedPlaylist(playlist);
    return playlist;
  })();

  inFlightPlaylistSyncs.set(inflightKey, task);
  try {
    return await task;
  } finally {
    inFlightPlaylistSyncs.delete(inflightKey);
  }
}

export async function syncEpg(epgUrl: string, forceRefresh = false): Promise<CachedEpgData> {
  const cleanedUrl = epgUrl.trim();
  if (!cleanedUrl) {
    return {
      id: 'epg',
      url: '',
      updatedAt: Date.now(),
      channelCount: 0,
      programmeCount: 0,
      byChannel: {},
    };
  }

  if (!forceRefresh) {
    const cached = await getCachedEpg();
    if (
      cached &&
      cached.url === cleanedUrl &&
      cached.programmeCount > 0 &&
      Date.now() - cached.updatedAt < EPG_TTL_MS
    ) {
      return cached;
    }
  }

  const inflightKey = `${cleanedUrl}:${forceRefresh ? 'force' : 'auto'}`;
  const existing = inFlightEpgSyncs.get(inflightKey);
  if (existing) return existing;

  const task = (async () => {
    const rawXml = await fetchRawM3uText(cleanedUrl);
    if (!rawXml.includes('<tv') && !rawXml.includes('<programme')) {
      throw new Error('O link EPG não retornou um arquivo XMLTV válido (<tv> / <programme>).');
    }
    const parsed = parseXmltvEpg(rawXml);
    const data: CachedEpgData = {
      id: 'epg',
      url: cleanedUrl,
      updatedAt: Date.now(),
      ...parsed,
    };
    await saveCachedEpg(data);
    return data;
  })();

  inFlightEpgSyncs.set(inflightKey, task);
  try {
    return await task;
  } finally {
    inFlightEpgSyncs.delete(inflightKey);
  }
}

export async function syncIptvAndEpg(
  m3uUrl: string,
  epgUrl: string,
  forceRefresh = true
): Promise<SyncIptvAndEpgResult> {
  const normalized = normalizeXtreamM3uUrl(m3uUrl);
  const cleanM3u = normalized.url;
  const cleanEpg = epgUrl.trim();

  const [playlistRes, epgRes] = await Promise.allSettled([
    cleanM3u
      ? syncUnifiedPlaylist(cleanM3u, forceRefresh)
      : Promise.reject(new Error('Informe o link M3U8 antes de sincronizar.')),
    cleanEpg ? syncEpg(cleanEpg, forceRefresh) : Promise.resolve(null),
  ]);

  const playlist =
    playlistRes.status === 'fulfilled'
      ? {
          ok: true,
          liveCount: playlistRes.value.live.length,
          movieCount: playlistRes.value.movies.length,
          seriesCount: playlistRes.value.series.length,
          normalizedUrl: cleanM3u,
          convertedToHls: normalized.convertedToHls,
          data: playlistRes.value,
        }
      : {
          ok: false,
          liveCount: 0,
          movieCount: 0,
          seriesCount: 0,
          normalizedUrl: cleanM3u,
          convertedToHls: normalized.convertedToHls,
          error:
            playlistRes.reason instanceof Error
              ? playlistRes.reason.message
              : String(playlistRes.reason),
        };

  const epg = !cleanEpg
    ? { ok: true, skipped: true, channelCount: 0, programmeCount: 0 }
    : epgRes.status === 'fulfilled' && epgRes.value
      ? {
          ok: true,
          skipped: false,
          channelCount: epgRes.value.channelCount,
          programmeCount: epgRes.value.programmeCount,
          data: epgRes.value,
        }
      : {
          ok: false,
          skipped: false,
          channelCount: 0,
          programmeCount: 0,
          error:
            epgRes.status === 'rejected'
              ? epgRes.reason instanceof Error
                ? epgRes.reason.message
                : String(epgRes.reason)
              : 'Falha ao carregar EPG.',
        };

  return { playlist, epg };
}

export async function findVodMatchesForMedia(params: {
  title: string;
  originalTitle?: string;
  type: 'movie' | 'tv';
  season?: number;
  episode?: number;
  m3uUrl?: string;
}): Promise<IptvEntry[]> {
  let cached = await getCachedUnifiedPlaylist();

  if (
    (!cached || (cached.movies.length === 0 && cached.series.length === 0)) &&
    params.m3uUrl?.trim()
  ) {
    try {
      cached = await syncUnifiedPlaylist(params.m3uUrl.trim(), false);
    } catch {
      return [];
    }
  }

  if (!cached) return [];

  const pool = params.type === 'tv' ? cached.series : cached.movies;
  if (pool.length === 0) return [];

  const targets = Array.from(
    new Set(
      [params.title, params.originalTitle]
        .filter((t): t is string => Boolean(t && t.trim()))
        .map(normalizeIptvTitle)
        .filter((t) => t.length >= 2)
    )
  );

  if (targets.length === 0) return [];

  const scored: { entry: IptvEntry; score: number }[] = [];

  for (const entry of pool) {
    if (params.type === 'tv') {
      if (params.season !== undefined && entry.season !== undefined && entry.season !== params.season) {
        continue;
      }
      if (
        params.episode !== undefined &&
        entry.episode !== undefined &&
        entry.episode !== params.episode
      ) {
        continue;
      }

      const candidateTitle = entry.normalizedSeriesTitle || entry.normalizedTitle;
      if (!candidateTitle) continue;

      let titleScore = 0;
      for (const target of targets) {
        if (candidateTitle === target) {
          titleScore = Math.max(titleScore, 100);
        } else if (
          candidateTitle.length >= 4 &&
          target.length >= 4 &&
          (candidateTitle.includes(target) || target.includes(candidateTitle))
        ) {
          titleScore = Math.max(titleScore, 70);
        }
      }

      if (titleScore > 0) {
        const hasExactEp =
          params.season !== undefined &&
          params.episode !== undefined &&
          entry.season === params.season &&
          entry.episode === params.episode;
        if (params.season !== undefined && params.episode !== undefined && !hasExactEp) {
          continue;
        }
        scored.push({ entry, score: titleScore + (hasExactEp ? 30 : 0) });
      }
    } else {
      const candidateTitle = entry.normalizedTitle;
      if (!candidateTitle) continue;

      let titleScore = 0;
      for (const target of targets) {
        if (candidateTitle === target) {
          titleScore = Math.max(titleScore, 100);
        } else if (
          candidateTitle.length >= 5 &&
          target.length >= 5 &&
          (candidateTitle.startsWith(`${target} `) || candidateTitle === target)
        ) {
          titleScore = Math.max(titleScore, 80);
        }
      }

      if (titleScore > 0) {
        scored.push({ entry, score: titleScore });
      }
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (a.entry.episode ?? 0) - (b.entry.episode ?? 0);
  });
  const limit = params.type === 'tv' && params.episode === undefined ? 60 : 6;
  return scored.slice(0, limit).map((s) => s.entry);
}
