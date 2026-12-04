import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import Hls from 'hls.js';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  Radio,
  Ratio,
  RotateCcw,
  RotateCw,
  Server,
  Settings,
  Shield,
  SkipBack,
  SkipForward,
  Subtitles,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { EmbedSubtitleOverlay } from './EmbedSubtitleOverlay';
import { API_BASE_URL, getApiBaseUrl, hasBackendServer } from '../services/api';
import { getImageUrl } from '../services/tmdb';
import {
  isAndroidWebViewCompatibleFile,
  startNativeTorrentStream,
  stopNativeTorrentStream,
  type NativeTorrentStreamInfo,
} from '../services/nativeTorrent';
import {
  isAndroid,
  isDesktopTauri,
  isIOS,
  isTauriRuntime,
  isTouchDevice,
} from '../services/platform';
import { NeuralDubbingController } from '../services/neuralDubbing';
import {
  hasExternalVideoPlayer,
  isAmazonFireDevice,
  openExternalVideoUrl,
  openIosExternalPlayer,
  openVlcStore,
} from '../utils/externalLink';
import { useTvModeActive } from '../utils/tvMode';
import { isTvNavigationMode } from '../utils/tvSpatialNav';
import {
  DEMO_TEST_STREAM,
  fetchLastStreamError,
  fetchTorrentMeta,
  fetchTorrentStatus,
  fetchTorrentSubtitles,
  getOfflineStreamUrl,
  getOfflineSubtitleUrl,
  resolvePlayback,
  type DubVoiceKey,
  type ResolvedStream,
  type ResolveReason,
  type ResolveSubtitleInfo,
  type StartDownloadPayload,
  type SubtitleTrackOption,
  type TorrentStatusInfo,
} from '../services/playerApi';
import type { PlaybackPreferences, SourcePreferences, SubtitleSize } from '../services/storage';
import type { MediaItem, PlayRequest } from '../types/media';
import type { LanguageConfig } from '../utils/locale';
import {
  buildExternalM3u,
  convertSubtitleToVtt,
  convertVttToSrt,
  triggerTextDownload,
} from '../utils/subtitleConverter';

interface VideoPlayerProps {
  item: MediaItem;
  request: PlayRequest;
  addons: string[];
  preferences: PlaybackPreferences;
  sourcePreferences: SourcePreferences;
  languageConfig: LanguageConfig;
  initialTimeSeconds?: number;
  initialProgressPercent?: number;
  onClose: () => void;
  onOpenSettings?: () => void;
  onSaveProgress: (
    item: MediaItem,
    req: PlayRequest,
    progressPercent: number,
    currentTime: number,
    duration: number
  ) => void;
  onChangeSubtitleSize?: (size: SubtitleSize) => void;
  onStartDownload?: (payload: StartDownloadPayload) => Promise<void>;
  onNextEpisode?: () => void;
  onPrevChannel?: () => void;
  onNextChannel?: () => void;
}

interface AudioTrackItem {
  id: number;
  name: string;
  lang?: string;
}

type PopoverType = 'audio' | 'subtitles' | 'sources' | 'external' | 'aspect' | null;
type PlayerMode = 'native' | 'embed';
type AspectRatioMode = 'original' | 'cover' | 'stretch' | '16:9' | '4:3' | '21:9';

const ASPECT_RATIO_OPTIONS: { id: AspectRatioMode; label: string; short: string }[] = [
  { id: 'original', label: 'Ajustar (Original)', short: 'Ajustar' },
  { id: 'cover', label: 'Preencher / Zoom', short: 'Preencher' },
  { id: 'stretch', label: 'Esticar (100%)', short: 'Esticar' },
  { id: '16:9', label: 'Forçar 16:9', short: '16:9' },
  { id: '4:3', label: 'Forçar 4:3', short: '4:3' },
  { id: '21:9', label: 'Cinema 21:9', short: '21:9' },
];

function getAspectVideoClass(mode: AspectRatioMode): string {
  switch (mode) {
    case 'cover':
      return 'h-full w-full object-cover';
    case 'stretch':
      return 'h-full w-full object-fill';
    case '16:9':
      return 'aspect-video max-h-full max-w-full w-full object-fill';
    case '4:3':
      return 'aspect-[4/3] max-h-full max-w-full h-full object-fill';
    case '21:9':
      return 'aspect-[21/9] max-h-full max-w-full w-full object-fill';
    case 'original':
    default:
      return 'h-full w-full object-contain';
  }
}

const STARTUP_TIMEOUT_MS = 6000;
const CONTROLS_HIDE_MS = 4000;
const PT_AUDIO_REGEX = /\b(pt|por|pob|pt-br|ptbr|portugues|português|brazil|brasil|dublado)\b/i;

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function shiftTrackCues(track: TextTrack | undefined, delta: number): void {
  const cues = track?.cues;
  if (!cues) return;
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i] as VTTCue | undefined;
    if (!cue) continue;
    const nextStart = Math.max(0, cue.startTime + delta);
    const nextEnd = Math.max(nextStart + 0.1, cue.endTime + delta);
    cue.startTime = nextStart;
    cue.endTime = nextEnd;
  }
}

export function VideoPlayer({
  item,
  request,
  addons,
  preferences,
  sourcePreferences,
  languageConfig,
  initialTimeSeconds,
  initialProgressPercent,
  onClose,
  onOpenSettings,
  onSaveProgress,
  onChangeSubtitleSize,
  onStartDownload,
  onNextEpisode,
  onPrevChannel,
  onNextChannel,
}: VideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const playerStageRef = useRef<HTMLDivElement>(null);
  const backButtonRef = useRef<HTMLButtonElement>(null);
  const tvPlayButtonRef = useRef<HTMLButtonElement>(null);
  const trackRef = useRef<HTMLTrackElement>(null);
  const tvModeActive = useTvModeActive();
  const runningOnAmazonFire = isAmazonFireDevice();
  const hlsRef = useRef<Hls | null>(null);
  const dubbingRef = useRef<NeuralDubbingController | null>(null);
  const startupTimerRef = useRef<number | null>(null);
  const seekDebounceRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const hasResumedRef = useRef(false);
  const userVolumeRef = useRef(1);
  const subtitleFileInputRef = useRef<HTMLInputElement>(null);
  const localBlobUrlsRef = useRef<string[]>([]);
  const osdTimerRef = useRef<number | null>(null);
  const userPickedSubRef = useRef(false);
  const closedByPopStateRef = useRef(false);
  const lastVideoTapRef = useRef<{ time: number; zone: 'left' | 'center' | 'right' }>({
    time: 0,
    zone: 'center',
  });
  const defaultEstimatedDuration = request.type === 'tv' ? 45 * 60 : 110 * 60;
  const embedElapsedRef = useRef<number>(
    initialTimeSeconds && initialTimeSeconds > 0
      ? initialTimeSeconds
      : initialProgressPercent && initialProgressPercent > 0
        ? Math.round((initialProgressPercent / 100) * defaultEstimatedDuration)
        : 0
  );
  const embedDurationRef = useRef<number>(defaultEstimatedDuration);
  const lastEmbedMsgAtRef = useRef<number>(0);

  const isOfflinePlayback = Boolean(request.offlineDownloadId);
  const isDirectStream = Boolean(request.directStreamUrl);
  const isLiveStream = Boolean(request.isLive);
  const isAndroidStandalone = isAndroid() && !hasBackendServer();
  const isWebStandalone = !isTauriRuntime() && !hasBackendServer();
  const runningOnIos = isIOS();
  const initialMode: PlayerMode =
    isOfflinePlayback || isDirectStream
      ? 'native'
      : isAndroidStandalone || isWebStandalone
        ? 'embed'
        : preferences.defaultPlayerMode === 'native'
          ? 'native'
          : 'embed';

  const [phase, setPhase] = useState<
    'resolving' | 'empty' | 'loading-stream' | 'ready' | 'error'
  >(initialMode === 'embed' ? 'ready' : 'resolving');
  const [playerMode, setPlayerMode] = useState<PlayerMode>(initialMode);
  const [stageFocused, setStageFocused] = useState(false);
  const [blockPopups, setBlockPopups] = useState(false);
  const [embedOverlayOpen, setEmbedOverlayOpen] = useState(false);
  const [embedNotice, setEmbedNotice] = useState<string | null>(null);
  const [emptyReason, setEmptyReason] = useState<ResolveReason | null>(null);
  const [statusMessage, setStatusMessage] = useState('Buscando melhor fonte...');
  const [streams, setStreams] = useState<ResolvedStream[]>([]);
  const [activeStreamIndex, setActiveStreamIndex] = useState(0);
  const [useProxy, setUseProxy] = useState(false);
  const [forceTranscode, setForceTranscode] = useState(false);
  const [subtitle, setSubtitle] = useState<ResolveSubtitleInfo | null>(null);
  const [subtitleOptions, setSubtitleOptions] = useState<SubtitleTrackOption[]>([]);
  const [activeSubtitleId, setActiveSubtitleId] = useState<string | null>(null);
  const [isDraggingSub, setIsDraggingSub] = useState(false);
  const [copiedStreamLink, setCopiedStreamLink] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [technicalDetail, setTechnicalDetail] = useState<string | null>(null);
  const [possibleShieldsBlock, setPossibleShieldsBlock] = useState(false);
  const [torrentStatus, setTorrentStatus] = useState<TorrentStatusInfo | null>(null);
  const [nativeTorrentInfo, setNativeTorrentInfo] = useState<NativeTorrentStreamInfo | null>(null);
  const [nativeTorrentLoading, setNativeTorrentLoading] = useState(false);
  const [nativeTorrentError, setNativeTorrentError] = useState<string | null>(null);
  const [nativeTorrentNeedsExternalVlc, setNativeTorrentNeedsExternalVlc] = useState(false);
  const [noAndroidVideoApp, setNoAndroidVideoApp] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Estado de reprodução
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [realDuration, setRealDuration] = useState(0);
  const [isTranscodedStream, setIsTranscodedStream] = useState(false);
  const [seekOffset, setSeekOffset] = useState(0);
  const [pendingSeekTime, setPendingSeekTime] = useState<number | null>(null);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Controles e popovers
  const [controlsVisible, setControlsVisible] = useState(true);
  const [topBarHovered, setTopBarHovered] = useState(false);
  const [activePopover, setActivePopover] = useState<PopoverType>(null);

  // Áudio, legendas e dublagem neural
  const [audioTracks, setAudioTracks] = useState<AudioTrackItem[]>([]);
  const [activeAudioTrack, setActiveAudioTrack] = useState<number>(-1);
  const [hasNativePtBrAudio, setHasNativePtBrAudio] = useState(false);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(preferences.autoSubtitlesPtBr);
  const [subtitleSize, setSubtitleSize] = useState<SubtitleSize>(
    preferences.subtitleSize ?? 'md'
  );
  const [subtitleOffset, setSubtitleOffset] = useState(0);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioMode>('original');
  const [osdMessage, setOsdMessage] = useState<string | null>(null);
  const [upNextDismissed, setUpNextDismissed] = useState(false);
  const [upNextCountdown, setUpNextCountdown] = useState<number | null>(null);
  const [aiDubbingEnabled, setAiDubbingEnabled] = useState(preferences.experimentalAiDubbing);
  const [dubVoice, setDubVoice] = useState<DubVoiceKey>('female');
  const [dubVolume, setDubVolume] = useState(1);

  const showOsd = useCallback((msg: string) => {
    setOsdMessage(msg);
    if (osdTimerRef.current !== null) {
      window.clearTimeout(osdTimerRef.current);
    }
    osdTimerRef.current = window.setTimeout(() => {
      setOsdMessage(null);
      osdTimerRef.current = null;
    }, 1500);
  }, []);

  useEffect(() => {
    return () => {
      if (osdTimerRef.current !== null) {
        window.clearTimeout(osdTimerRef.current);
      }
    };
  }, []);

  const activeStream = streams[activeStreamIndex] ?? null;
  const isTranscoded = Boolean(
    activeStream?.sourceType === 'torrent' && (isTranscodedStream || forceTranscode)
  );
  const effectiveDuration =
    realDuration > 0 ? realDuration : Number.isFinite(duration) && duration > 0 ? duration : 0;
  const displayTime =
    pendingSeekTime !== null
      ? pendingSeekTime
      : isTranscoded
        ? seekOffset + currentTime
        : currentTime;

  const activeSubtitleOption =
    subtitleOptions.find((opt) => opt.id === activeSubtitleId) ?? null;

  const baseSubtitleUrl = activeSubtitleOption?.url ?? subtitle?.url ?? null;
  const isBlobSubtitle = Boolean(baseSubtitleUrl && baseSubtitleUrl.startsWith('blob:'));

  const effectiveSubtitleUrl = baseSubtitleUrl
    ? !isBlobSubtitle && isTranscoded && seekOffset > 0
      ? `${baseSubtitleUrl}${baseSubtitleUrl.includes('?') ? '&' : '?'}offset=${Math.floor(seekOffset)}`
      : baseSubtitleUrl
    : null;

  const sanitizeExternalHttpUrl = (raw: string): string | null => {
    const trimmed = raw.trim();
    if (!/^https?:\/\//i.test(trimmed)) return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      parsed.hash = '';
      return parsed.toString();
    } catch {
      return null;
    }
  };

  const activeMagnetForNativeAndroid = useMemo(() => {
    if (
      !isAndroidStandalone ||
      playerMode !== 'native' ||
      isOfflinePlayback ||
      !activeStream
    ) {
      return null;
    }
    if (activeStream.sourceType !== 'torrent' && !activeStream.url.startsWith('magnet:')) {
      return null;
    }
    if (activeStream.url.startsWith('magnet:')) {
      return activeStream.url;
    }
    if (activeStream.infoHash) {
      return `magnet:?xt=urn:btih:${activeStream.infoHash}&dn=${encodeURIComponent(request.title)}`;
    }
    return null;
  }, [
    isAndroidStandalone,
    playerMode,
    isOfflinePlayback,
    activeStream?.sourceType,
    activeStream?.url,
    activeStream?.infoHash,
    request.title,
  ]);

  const directHttpExternalUrl = nativeTorrentInfo?.url
    ? nativeTorrentInfo.url
    : activeStream
      ? activeStream.sourceType === 'torrent' && activeStream.infoHash
        ? hasBackendServer()
          ? sanitizeExternalHttpUrl(
              `${getApiBaseUrl() || API_BASE_URL}/api/torrent-raw/${encodeURIComponent(activeStream.infoHash)}/${encodeURIComponent(String(activeStream.fileIdx ?? 'auto'))}`
            )
          : sanitizeExternalHttpUrl(activeStream.url)
        : sanitizeExternalHttpUrl(activeStream.url)
      : null;

  const externalStreamUrl = activeStream
    ? directHttpExternalUrl ??
      (activeStream.sourceType === 'torrent' && activeStream.infoHash
        ? activeStream.url.startsWith('magnet:')
          ? activeStream.url
          : `magnet:?xt=urn:btih:${activeStream.infoHash}&dn=${encodeURIComponent(request.title)}`
        : activeStream.url)
    : null;

  const isMagnetOnlyAndroidStandalone =
    isAndroidStandalone &&
    !directHttpExternalUrl &&
    Boolean(externalStreamUrl && externalStreamUrl.startsWith('magnet:'));

  const isTouch = isTouchDevice();
  const isWebUnsupportedTorrent =
    isWebStandalone &&
    playerMode === 'native' &&
    Boolean(activeStream) &&
    (activeStream.sourceType === 'torrent' || activeStream.url.startsWith('magnet:'));

  const isUnsupportedStandaloneSource =
    isWebUnsupportedTorrent ||
    (isAndroidStandalone &&
      playerMode === 'native' &&
      Boolean(activeStream) &&
      (nativeTorrentNeedsExternalVlc ||
        (!activeMagnetForNativeAndroid &&
          (/\.(mkv|avi)(\?|$)/i.test(activeStream.url) ||
            /\b(hevc|x265|h265|10bit)\b/i.test(
              `${activeStream.name} ${activeStream.title} ${activeStream.releaseTitle ?? ''}`
            )))));

  const aiDubbingActive =
    playerMode === 'native' &&
    aiDubbingEnabled &&
    !hasNativePtBrAudio &&
    Boolean(effectiveSubtitleUrl);

  const embedLangHint = `ds_lang=${encodeURIComponent(languageConfig.iso2)}&sub_lang=${encodeURIComponent(languageConfig.iso2)}&lang=${encodeURIComponent(languageConfig.iso2)}`;
  const embedUrl =
    request.type === 'tv'
      ? `https://imdb.su/embed/tv/${request.imdbId.toLowerCase()}/${request.season ?? 1}/${
          request.episode ?? 1
        }?${embedLangHint}`
      : `https://imdb.su/embed/movie/${request.imdbId.toLowerCase()}?${embedLangHint}`;

  // Oculta o aviso discreto do modo embed após 4 segundos
  useEffect(() => {
    if (!embedNotice) return;
    const timer = window.setTimeout(() => setEmbedNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [embedNotice]);

  const handleSwitchMode = useCallback(
    (nextMode: PlayerMode) => {
      if (nextMode === playerMode) return;
      setActivePopover(null);
      if (nextMode === 'embed') {
        videoRef.current?.pause();
        dubbingRef.current?.stop();
        void stopNativeTorrentStream();
        setNativeTorrentInfo(null);
        setNativeTorrentLoading(false);
        setNativeTorrentError(null);
        setNativeTorrentNeedsExternalVlc(false);
        setIsBuffering(false);
        setPlayerMode('embed');
        setPhase('ready');
        setControlsVisible(true);
      } else {
        setPlayerMode('native');
        if (streams.length === 0) {
          setPhase('empty');
          setIsBuffering(false);
        } else {
          setPhase('loading-stream');
          setIsBuffering(true);
        }
      }
    },
    [playerMode, streams.length]
  );

  // Libera Blob URLs criadas ao carregar legendas locais
  useEffect(() => {
    const urls = localBlobUrlsRef.current;
    return () => {
      for (const u of urls) {
        URL.revokeObjectURL(u);
      }
    };
  }, []);

  const handleUploadSubtitleFile = useCallback(
    async (file: File) => {
      try {
        const rawText = await file.text();
        const vtt = convertSubtitleToVtt(rawText, file.name);
        const blob = new Blob([vtt], { type: 'text/vtt;charset=utf-8' });
        const blobUrl = URL.createObjectURL(blob);
        localBlobUrlsRef.current.push(blobUrl);

        const localId = `local-${Date.now()}`;
        const localOption: SubtitleTrackOption = {
          id: localId,
          label: file.name,
          langTag: 'LOCAL',
          releaseName: 'Arquivo local carregado',
          url: blobUrl,
        };

        setSubtitleOptions((prev) => [localOption, ...prev]);
        setActiveSubtitleId(localId);
        userPickedSubRef.current = true;
        setSubtitle({
          status: 'native',
          language: languageConfig.locale,
          url: blobUrl,
        });
        setSubtitlesEnabled(true);
        setSubtitleOffset(0);
        setEmbedNotice(`Legenda carregada: ${file.name}`);
      } catch {
        setEmbedNotice('Não foi possível ler o arquivo de legenda selecionado.');
      }
    },
    [languageConfig.locale]
  );

  const handleSelectSubtitleOption = useCallback(
    (option: SubtitleTrackOption) => {
      userPickedSubRef.current = true;
      setActiveSubtitleId(option.id);
      setSubtitle({
        status: option.langTag === 'IA PT-BR' ? 'auto-translated' : 'native-pt',
        language: option.langTag === 'EN' ? 'en-US' : languageConfig.locale,
        url: option.url,
      });
      setSubtitlesEnabled(true);
      setSubtitleOffset(0);
      showOsd(`Legenda: ${option.langTag}`);
    },
    [languageConfig.locale, showOsd]
  );

  const handleSelectAspectRatio = useCallback(
    (mode: AspectRatioMode) => {
      setAspectRatio(mode);
      const found = ASPECT_RATIO_OPTIONS.find((o) => o.id === mode);
      showOsd(`Proporção: ${found?.label ?? mode}`);
    },
    [showOsd]
  );

  const cycleAspectRatio = useCallback(() => {
    setAspectRatio((prev) => {
      const idx = ASPECT_RATIO_OPTIONS.findIndex((o) => o.id === prev);
      const next = ASPECT_RATIO_OPTIONS[(idx + 1) % ASPECT_RATIO_OPTIONS.length]!;
      showOsd(`Proporção: ${next.label}`);
      return next.id;
    });
  }, [showOsd]);

  const handleChangeSubtitleSize = useCallback(
    (size: SubtitleSize) => {
      setSubtitleSize(size);
      onChangeSubtitleSize?.(size);
      const label = size === 'sm' ? 'Pequena' : size === 'lg' ? 'Grande' : 'Média';
      showOsd(`Tamanho da legenda: ${label}`);
    },
    [onChangeSubtitleSize, showOsd]
  );

  // Salva progresso imediato no watchHistory ao abrir no Player Externo e retorna startPositionMs (VLC/MX Player)
  const recordExternalWatchAndGetMs = useCallback((): number => {
    const fallbackDur = request.type === 'tv' ? 45 * 60 : 110 * 60;
    const totalDur = effectiveDuration > 0 ? effectiveDuration : fallbackDur;
    const prevSec =
      displayTime > 2
        ? displayTime
        : initialTimeSeconds && initialTimeSeconds > 0
          ? initialTimeSeconds
          : initialProgressPercent && initialProgressPercent > 0
            ? Math.round((initialProgressPercent / 100) * totalDur)
            : 0;
    const savedSec = prevSec > 0 ? prevSec : 30;
    const pct = Math.max(1, Math.min(99, Math.round((savedSec / totalDur) * 100)));
    onSaveProgress(item, request, pct, savedSec, totalDur);
    return prevSec > 2 ? Math.floor(prevSec * 1000) : 0;
  }, [
    displayTime,
    effectiveDuration,
    initialProgressPercent,
    initialTimeSeconds,
    item,
    onSaveProgress,
    request,
  ]);

  const recordExternalWatchRef = useRef(recordExternalWatchAndGetMs);
  useEffect(() => {
    recordExternalWatchRef.current = recordExternalWatchAndGetMs;
  }, [recordExternalWatchAndGetMs]);

  const handleOpenExternalPlayer = useCallback(() => {
    setActivePopover(null);
    if (isAndroidStandalone) {
      if (directHttpExternalUrl) {
        const startPosMs = recordExternalWatchAndGetMs();
        void openExternalVideoUrl(directHttpExternalUrl, request.title, startPosMs).then(
          (handled) => {
            if (!handled) {
              setNoAndroidVideoApp(true);
              setEmbedNotice('Nenhum player de vídeo encontrado — recomendamos o VLC for Android.');
            } else {
              setNoAndroidVideoApp(false);
            }
          }
        );
        return;
      }
      setEmbedNotice(
        'Links magnet: exigem um cliente torrent no Android (o VLC não abre magnet:). Use o modo Embed (imdb.su) ou configure um Servidor LAN.'
      );
      return;
    }

    const targetUrl = directHttpExternalUrl || externalStreamUrl;
    if (!targetUrl) return;
    const startPosMs = recordExternalWatchAndGetMs();
    void openExternalVideoUrl(targetUrl, request.title, startPosMs);
  }, [
    isAndroidStandalone,
    directHttpExternalUrl,
    externalStreamUrl,
    request.title,
    recordExternalWatchAndGetMs,
  ]);

  const handleDownloadExternalM3u = useCallback(() => {
    if (!externalStreamUrl) return;
    const m3uContent = buildExternalM3u(externalStreamUrl, request.title);
    triggerTextDownload('playhub-stream.m3u', m3uContent, 'audio/x-mpegurl;charset=utf-8');
    setEmbedNotice('Arquivo playhub-stream.m3u baixado — abra no VLC ou MPV.');
    setActivePopover(null);
  }, [externalStreamUrl, request.title]);

  const handleCopyStreamLink = useCallback(async () => {
    if (!externalStreamUrl) return;
    try {
      await navigator.clipboard.writeText(externalStreamUrl);
      setCopiedStreamLink(true);
      setEmbedNotice('Link do stream copiado! Use Ctrl+N no VLC/MPV.');
      window.setTimeout(() => setCopiedStreamLink(false), 2000);
    } catch {
      setEmbedNotice('Não foi possível copiar o link automaticamente.');
    }
  }, [externalStreamUrl]);

  const handleDownloadCurrentSubtitleSrt = useCallback(async () => {
    if (!effectiveSubtitleUrl) return;
    try {
      const res = await fetch(effectiveSubtitleUrl);
      if (!res.ok) throw new Error('Falha ao baixar legenda');
      const vttText = await res.text();
      const srtText = convertVttToSrt(vttText);
      const safeName =
        request.title
          .replace(/[^\w\s-]/g, '')
          .trim()
          .replace(/\s+/g, '_') || 'legenda';
      triggerTextDownload(`${safeName}.srt`, srtText, 'application/x-subrip;charset=utf-8');
      setEmbedNotice(`Legenda ${safeName}.srt baixada.`);
      setActivePopover(null);
    } catch {
      setEmbedNotice('Não foi possível baixar a legenda atual.');
    }
  }, [effectiveSubtitleUrl, request.title]);

  // Bloqueia scroll do body e garante encerramento da sessão BitTorrent nativa ao desmontar
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      void stopNativeTorrentStream();
    };
  }, []);

  // Persiste progresso real no watchHistory (Player Nativo, Transcode FFmpeg e Modo Embed)
  const flushProgress = useCallback(() => {
    if (isLiveStream) return;
    if (playerMode === 'embed') {
      const embedPos = embedElapsedRef.current;
      const embedDur = embedDurationRef.current;
      if (embedDur <= 0 || embedPos < 5) return;
      const pct = Math.max(1, Math.min(99, Math.round((embedPos / embedDur) * 100)));
      onSaveProgress(item, request, pct, embedPos, embedDur);
      return;
    }

    const video = videoRef.current;
    const totalDur =
      realDuration > 0
        ? realDuration
        : video && Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : 0;
    const realPos = isTranscoded ? seekOffset + (video?.currentTime ?? 0) : (video?.currentTime ?? 0);
    if (totalDur <= 0 || realPos <= 0) return;
    const pct = Math.max(1, Math.min(100, Math.round((realPos / totalDur) * 100)));
    onSaveProgress(item, request, pct, realPos, totalDur);
  }, [isLiveStream, playerMode, item, request, onSaveProgress, realDuration, isTranscoded, seekOffset]);

  const flushProgressRef = useRef(flushProgress);
  useEffect(() => {
    flushProgressRef.current = flushProgress;
  }, [flushProgress]);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const handleClose = useCallback(() => {
    flushProgressRef.current();
    dubbingRef.current?.stop();
    void stopNativeTorrentStream();
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    onCloseRef.current();
  }, []);

  const handleCloseRef = useRef(handleClose);
  useEffect(() => {
    handleCloseRef.current = handleClose;
  }, [handleClose]);

  // Intercepta o botão/gesto Voltar (popstate) APENAS na montagem real do player (deps = [])
  // para nunca disparar window.history.back() durante re-renders ou mudanças de phase/meta.
  useEffect(() => {
    closedByPopStateRef.current = false;
    const historyToken = `ph-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    let pushed = false;

    try {
      window.history.pushState({ playhubPlayer: true, token: historyToken }, '');
      pushed = true;
    } catch {
      // ignora em ambientes sem History API
    }

    const onPopState = () => {
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
        try {
          window.history.pushState({ playhubPlayer: true, token: historyToken }, '');
        } catch {
          // ignora
        }
        return;
      }
      closedByPopStateRef.current = true;
      handleCloseRef.current();
    };

    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      if (
        pushed &&
        !closedByPopStateRef.current &&
        window.history.state?.playhubPlayer &&
        window.history.state?.token === historyToken
      ) {
        try {
          window.history.back();
        } catch {
          // ignora
        }
      }
    };
  }, []);

  // Salva progresso real a cada 10s no Nativo e a cada 15s + listener postMessage no Embed
  useEffect(() => {
    const interval = window.setInterval(() => {
      flushProgressRef.current();
    }, playerMode === 'embed' ? 15000 : 10000);
    return () => window.clearInterval(interval);
  }, [playerMode]);

  // Quick Resume inteligente no Modo Embed: escuta postMessage + rastreador de tempo ativo
  useEffect(() => {
    if (playerMode !== 'embed') return;

    const onMessage = (event: MessageEvent) => {
      let payload: unknown = event.data;
      if (typeof payload === 'string') {
        try {
          payload = JSON.parse(payload);
        } catch {
          return;
        }
      }
      if (!payload || typeof payload !== 'object') return;
      const obj = payload as Record<string, unknown>;
      const nested =
        obj.data && typeof obj.data === 'object' ? (obj.data as Record<string, unknown>) : obj;

      const eventType = String(obj.type ?? obj.event ?? nested.event ?? '').toLowerCase();
      const rawTime = nested.currentTime ?? obj.currentTime ?? nested.time ?? obj.time;
      const rawDur = nested.duration ?? obj.duration;

      if (
        typeof rawDur === 'number' &&
        Number.isFinite(rawDur) &&
        rawDur > 60 &&
        rawDur < 12 * 3600
      ) {
        embedDurationRef.current = rawDur;
      }

      if (
        typeof rawTime === 'number' &&
        Number.isFinite(rawTime) &&
        rawTime > 0 &&
        (eventType.includes('time') || eventType.includes('player') || rawTime > 1)
      ) {
        embedElapsedRef.current = rawTime;
        lastEmbedMsgAtRef.current = Date.now();
      }
    };

    const tickInterval = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      // Só incrementa manualmente se o embed não estiver enviando eventos postMessage recentes
      if (Date.now() - lastEmbedMsgAtRef.current > 5000) {
        embedElapsedRef.current = Math.min(
          embedDurationRef.current - 5,
          embedElapsedRef.current + 1
        );
      }
    }, 1000);

    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(tickInterval);
      flushProgressRef.current();
    };
  }, [playerMode]);

  // 1. Pipeline inicial: modo offline local OU resolve streams + legenda PT-BR no backend
  useEffect(() => {
    if (request.offlineDownloadId) {
      const offlineId = request.offlineDownloadId;
      const streamUrl = getOfflineStreamUrl(offlineId);
      const offlineStream: ResolvedStream = {
        id: `offline-${offlineId}`,
        url: streamUrl,
        proxyUrl: streamUrl,
        sourceType: 'http',
        name: request.offlineFileName || 'Arquivo Offline',
        title: request.title,
        releaseTitle: request.offlineFileName || 'Biblioteca Offline',
        score: 100,
        quality: '1080p',
        isPtBr: true,
        isHls: false,
      };
      setStreams([offlineStream]);
      setActiveStreamIndex(0);
      setUseProxy(false);
      setForceTranscode(false);
      setPlayerMode('native');

      if (request.offlineHasSubtitle) {
        const subUrl = getOfflineSubtitleUrl(offlineId);
        const offlineOpt: SubtitleTrackOption = {
          id: `offline-sub-${offlineId}`,
          label: 'Português (Brasil · Offline)',
          langTag: 'PT-BR',
          releaseName: 'Legenda salva localmente',
          url: subUrl,
        };
        setSubtitle({ status: 'native-pt', language: 'pt-BR', url: subUrl });
        setSubtitleOptions([offlineOpt]);
        setActiveSubtitleId(offlineOpt.id);
      } else {
        setSubtitle({ status: 'none', language: 'pt-BR', url: null });
        setSubtitleOptions([]);
        setActiveSubtitleId(null);
      }

      setStatusMessage('Carregando arquivo offline...');
      setPhase('loading-stream');
      return;
    }

    if (request.directStreamUrl) {
      const directUrl = request.directStreamUrl.trim();
      const isHls = /\.m3u8(\?|$)/i.test(directUrl);
      const isMp4 = /\.(mp4|m4v)(\?|$)/i.test(directUrl);
      const isWebm = /\.webm(\?|$)/i.test(directUrl);
      const proxyUrl = hasBackendServer()
        ? `${getApiBaseUrl() || API_BASE_URL}/api/proxy?url=${encodeURIComponent(directUrl)}`
        : directUrl;
      const directStream: ResolvedStream = {
        id: `iptv-${request.imdbId || Date.now()}`,
        url: directUrl,
        proxyUrl,
        sourceType: 'http',
        name: request.directStreamName || request.title,
        title: request.title,
        releaseTitle: request.directStreamGroup || (request.isLive ? 'TV ao Vivo' : 'IPTV On Demand'),
        score: 100,
        quality: '1080p',
        containerTag: isMp4 ? 'MP4' : isWebm ? 'WEBM' : undefined,
        isBrowserFriendly: isHls || isMp4 || isWebm,
        isPtBr: true,
        isHls,
      };
      setStreams([directStream]);
      setActiveStreamIndex(0);
      setUseProxy(false);
      setForceTranscode(false);
      setPlayerMode('native');
      setSubtitle({ status: 'none', language: 'pt-BR', url: null });
      setSubtitleOptions([]);
      setActiveSubtitleId(null);
      setEmptyReason(null);
      setStatusMessage(
        request.isLive ? 'Sintonizando canal ao vivo...' : 'Carregando stream IPTV...'
      );
      setPhase('loading-stream');
      return;
    }

    const controller = new AbortController();
    let active = true;

    const subtitleHintTimer = window.setTimeout(() => {
      if (active && preferences.autoSubtitlesPtBr) {
        setStatusMessage('Traduzindo legenda...');
      }
    }, 1200);

    resolvePlayback(
      {
        imdbId: request.imdbId,
        type: request.type,
        season: request.season,
        episode: request.episode,
        addons,
        enableBuiltInProviders: sourcePreferences.enableBuiltInProviders,
        torznabUrl: sourcePreferences.torznabUrl,
        torznabApiKey: sourcePreferences.torznabApiKey,
        preferPtBr: preferences.prioritizePtBrAudio,
        autoSubtitles: preferences.autoSubtitlesPtBr,
        lang: languageConfig.locale,
        iso2: languageConfig.iso2,
        openSubCodes: languageConfig.openSubCodes,
      },
      controller.signal
    )
      .then((data) => {
        if (!active) return;
        window.clearTimeout(subtitleHintTimer);

        setStreams(data.streams);
        setSubtitle(data.subtitle);
        setSubtitleOptions(data.subtitles ?? []);
        const defaultOpt =
          data.subtitle.status === 'auto-translated'
            ? (data.subtitles ?? []).find((o) => o.langTag === 'IA PT-BR')
            : (data.subtitles ?? []).find((o) => o.langTag === 'PT-BR') ??
              (data.subtitles ?? [])[0];
        setActiveSubtitleId(defaultOpt?.id ?? null);
        setActiveStreamIndex(0);
        setUseProxy(false);
        setForceTranscode(false);

        // Se o modo padrão configurado for Embed, mantém no Embed sem interromper a reprodução
        if (initialMode === 'embed') {
          setEmptyReason(
            data.streams.length === 0
              ? (data.reason ?? (addons.length === 0 ? 'NO_ADDONS' : 'NO_STREAMS_FOUND'))
              : null
          );
          setPhase('ready');
          setIsBuffering(false);
          return;
        }

        if (data.streams.length === 0) {
          setEmptyReason(data.reason ?? (addons.length === 0 ? 'NO_ADDONS' : 'NO_STREAMS_FOUND'));
          setPlayerMode('embed');
          setEmbedOverlayOpen(false);
          setEmbedNotice('Nenhuma fonte nos add-ons — usando player imdb.su');
          setPhase('ready');
          setIsBuffering(false);
          return;
        }

        setEmptyReason(null);
        setPlayerMode('native');

        if (data.subtitle.status === 'native-pt' || data.subtitle.status === 'native') {
          setStatusMessage(`Injetando legenda ${languageConfig.shortLabel}...`);
        } else if (data.subtitle.status === 'auto-translated') {
          setStatusMessage(`Injetando legenda ${languageConfig.shortLabel} traduzida...`);
        } else {
          setStatusMessage('Carregando melhor fonte...');
        }

        setPhase('loading-stream');
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        window.clearTimeout(subtitleHintTimer);
        if (initialMode === 'embed') {
          // Mesmo que o backend local esteja offline, o Embed continua funcionando
          setPhase('ready');
          setIsBuffering(false);
          return;
        }
        setPhase('error');
        setErrorMessage(
          `Não foi possível conectar ao servidor do player (${API_BASE_URL}).`
        );
      });

    return () => {
      active = false;
      window.clearTimeout(subtitleHintTimer);
      controller.abort();
    };
  }, [
    request.imdbId,
    request.type,
    request.season,
    request.episode,
    request.offlineDownloadId,
    request.offlineHasSubtitle,
    request.offlineFileName,
    request.directStreamUrl,
    request.directStreamName,
    request.directStreamGroup,
    request.isLive,
    request.title,
    addons,
    sourcePreferences.enableBuiltInProviders,
    sourcePreferences.torznabUrl,
    sourcePreferences.torznabApiKey,
    preferences.prioritizePtBrAudio,
    preferences.autoSubtitlesPtBr,
    languageConfig.locale,
    languageConfig.iso2,
    languageConfig.openSubCodes,
    languageConfig.shortLabel,
    initialMode,
    reloadNonce,
  ]);

  const isResolvingOrEmpty = phase === 'resolving' || phase === 'empty';
  const activeStreamReleaseHint = `${activeStream?.name ?? ''} ${activeStream?.title ?? ''} ${activeStream?.releaseTitle ?? ''}`;

  // 1b. Android Standalone: inicia streaming sequencial nativo em Rust (librqbit) para links magnet:
  useEffect(() => {
    if (!activeMagnetForNativeAndroid || isResolvingOrEmpty) {
      setNativeTorrentInfo(null);
      setNativeTorrentLoading(false);
      setNativeTorrentError(null);
      setNativeTorrentNeedsExternalVlc(false);
      setNoAndroidVideoApp(false);
      return;
    }

    let cancelled = false;
    setNativeTorrentInfo(null);
    setNativeTorrentError(null);
    setNativeTorrentNeedsExternalVlc(false);
    setNoAndroidVideoApp(false);
    setNativeTorrentLoading(true);
    setIsBuffering(true);
    setStatusMessage('Conectando aos peers e iniciando buffer...');

    void startNativeTorrentStream(activeMagnetForNativeAndroid)
      .then((info) => {
        if (cancelled) return;
        setNativeTorrentInfo(info);
        setNativeTorrentLoading(false);

        const compatible = isAndroidWebViewCompatibleFile(
          info.fileName,
          info.contentType,
          activeStreamReleaseHint
        );

        if (!compatible) {
          setNativeTorrentNeedsExternalVlc(true);
          setIsBuffering(false);
          setPhase('ready');
          setEmbedNotice(`Arquivo pronto — abrindo no player de vídeo...`);
          const startPosMs = recordExternalWatchRef.current();
          void openExternalVideoUrl(info.url, request.title, startPosMs).then((handled) => {
            if (!cancelled && !handled) {
              setNoAndroidVideoApp(true);
            }
          });
        } else {
          setNativeTorrentNeedsExternalVlc(false);
          setStatusMessage(`Carregando ${info.fileName}...`);
          setPhase('loading-stream');
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        setNativeTorrentLoading(false);
        setNativeTorrentError(msg);
        setIsBuffering(false);
        setPhase('error');
        setErrorMessage(`Falha ao iniciar streaming P2P local: ${msg}`);
      });

    return () => {
      cancelled = true;
    };
  }, [activeMagnetForNativeAndroid, activeStreamReleaseHint, isResolvingOrEmpty, request.title]);

  const isReadyToLoadStream = phase === 'loading-stream' || phase === 'ready';
  const effectiveSeekStart = isTranscoded && seekOffset > 0 ? Math.floor(seekOffset) : 0;
  const isTranscodedRef = useRef(isTranscoded);
  useEffect(() => {
    isTranscodedRef.current = isTranscoded;
  }, [isTranscoded]);

  const bufferBackdropUrl = useMemo(
    () => getImageUrl(request.stillPath || item.backdrop_path || item.poster_path, 'w1280'),
    [request.stillPath, item.backdrop_path, item.poster_path]
  );

  // 2. Carrega o stream ativo com reset completo do <video>, hls.js apenas para .m3u8 e tratamento claro de erros
  useEffect(() => {
    if (
      playerMode !== 'native' ||
      !activeStream ||
      isUnsupportedStandaloneSource ||
      (activeMagnetForNativeAndroid && (!nativeTorrentInfo || nativeTorrentLoading)) ||
      !isReadyToLoadStream
    ) {
      return;
    }
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    let started = false;

    const isNativeRustTorrent = Boolean(activeMagnetForNativeAndroid && nativeTorrentInfo);
    const isTorrent = !isNativeRustTorrent && activeStream.sourceType === 'torrent';
    const baseUrl = isNativeRustTorrent
      ? nativeTorrentInfo!.url
      : useProxy
        ? activeStream.proxyUrl
        : activeStream.url;
    const extraParams: string[] = [];
    if (isTorrent && forceTranscode) extraParams.push('transcode=1');
    if (isTorrent && effectiveSeekStart > 0) {
      extraParams.push(`start=${effectiveSeekStart}`);
    }
    const effectiveUrl =
      extraParams.length > 0
        ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}${extraParams.join('&')}`
        : baseUrl;
    const isHlsUrl = !isTorrent && effectiveUrl.toLowerCase().includes('.m3u8');

    const clearStartupTimer = () => {
      if (startupTimerRef.current !== null) {
        window.clearTimeout(startupTimerRef.current);
        startupTimerRef.current = null;
      }
    };

    clearStartupTimer();

    const handleStreamFailure = (reason?: string, browserCode?: string) => {
      if (cancelled || started) return;
      clearStartupTimer();

      if (
        !isTorrent &&
        !useProxy &&
        activeStream.proxyUrl &&
        activeStream.proxyUrl !== activeStream.url
      ) {
        setStatusMessage('Ativando proxy anti-CORS...');
        setUseProxy(true);
        return;
      }

      const isBraveOrShields =
        browserCode === 'MEDIA_ERR_NETWORK' ||
        (typeof navigator !== 'undefined' &&
          'brave' in navigator &&
          browserCode === 'MEDIA_ERR_SRC_NOT_SUPPORTED');

      setPossibleShieldsBlock(Boolean(isBraveOrShields));
      setTechnicalDetail(browserCode ? `Navegador: ${browserCode}` : null);

      // Busca o último erro técnico do backend/FFmpeg para diagnóstico discreto
      void fetchLastStreamError().then((lastErr) => {
        if (!lastErr) return;
        const recent = Date.now() - lastErr.timestamp < 45000;
        if (!recent) return;
        setTechnicalDetail((prev) => {
          const backendLine = `${lastErr.source.toUpperCase()}: ${lastErr.message}`;
          return prev ? `${prev} · ${backendLine}` : backendLine;
        });
      });

      setPhase('error');
      setIsBuffering(false);
      setIsPlaying(false);
      setErrorMessage(
        reason ||
          (isTorrent
            ? 'Não foi possível reproduzir este torrent no navegador (timeout de peers ou formato MKV/HEVC/AC3 não suportado).'
            : 'Falha ao carregar esta fonte de vídeo.')
      );
    };

    // Timeout de 6s para HTTP normal e 12s para streams IPTV/Live; torrents P2P aguardam peers
    if (!isTorrent && !isNativeRustTorrent) {
      startupTimerRef.current = window.setTimeout(() => {
        if (!started && !cancelled) {
          handleStreamFailure(
            isDirectStream
              ? 'Tempo esgotado ao conectar neste canal/stream IPTV. Tente abrir no VLC ou trocar de canal.'
              : 'Tempo esgotado ao conectar nesta fonte HTTP.'
          );
        }
      }, isDirectStream ? 12000 : STARTUP_TIMEOUT_MS);
    }

    const markStarted = () => {
      if (started || cancelled) return;
      started = true;
      clearStartupTimer();
      setPhase('ready');
      setIsBuffering(false);
    };

    const onCanPlay = () => markStarted();
    const onPlaying = () => {
      markStarted();
      setIsPlaying(true);
      setIsBuffering(false);
    };
    const onWaiting = () => setIsBuffering(true);
    const onPause = () => {
      setIsPlaying(false);
      flushProgressRef.current();
      dubbingRef.current?.stop();
    };
    const onEnded = () => {
      // Bloqueia disparo prematuro de onEnded em streams P2P / transcode sem duração válida
      if (
        !video.duration ||
        !Number.isFinite(video.duration) ||
        video.duration < 5 ||
        video.currentTime < 2
      ) {
        return;
      }
      setIsPlaying(false);
      flushProgressRef.current();
    };
    const onTimeUpdate = () => setCurrentTime(video.currentTime);
    const onLoadedMetadata = () => {
      if (isLiveStream) return;
      if (Number.isFinite(video.duration) && video.duration > 0) {
        setDuration(video.duration);
      }
      if (
        !isTranscodedRef.current &&
        !hasResumedRef.current &&
        Number.isFinite(video.duration) &&
        video.duration > 0
      ) {
        if (
          initialTimeSeconds &&
          initialTimeSeconds > 2 &&
          initialTimeSeconds < video.duration - 5
        ) {
          video.currentTime = initialTimeSeconds;
        } else if (
          initialProgressPercent &&
          initialProgressPercent > 2 &&
          initialProgressPercent < 96
        ) {
          video.currentTime = (initialProgressPercent / 100) * video.duration;
        }
        hasResumedRef.current = true;
      }
    };
    const onVideoError = () => {
      const mediaErr = video.error;
      // Fallback automático para VLC se o WebView Android rejeitar o codec do stream P2P local
      if (
        isNativeRustTorrent &&
        nativeTorrentInfo &&
        (mediaErr?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED ||
          mediaErr?.code === MediaError.MEDIA_ERR_DECODE)
      ) {
        setNativeTorrentNeedsExternalVlc(true);
        setIsBuffering(false);
        setPhase('ready');
        setEmbedNotice('Codec incompatível com WebView — abrindo stream local no player de vídeo...');
        const startPosMs = recordExternalWatchRef.current();
        void openExternalVideoUrl(nativeTorrentInfo.url, request.title, startPosMs).then(
          (handled) => {
            if (!handled) setNoAndroidVideoApp(true);
          }
        );
        return;
      }

      // Retry automático único com &transcode=1 se o navegador rejeitar o codec de um torrent
      if (
        isTorrent &&
        !forceTranscode &&
        (mediaErr?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED ||
          mediaErr?.code === MediaError.MEDIA_ERR_DECODE)
      ) {
        setStatusMessage('Ativando remux/transcode FFmpeg...');
        setIsBuffering(true);
        setForceTranscode(true);
        return;
      }

      if (mediaErr?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) {
        handleStreamFailure(
          isDirectStream
            ? 'Este stream IPTV (.ts / codec nativo) não é suportado diretamente pelo WebView. Clique em "Abrir no VLC" para assistir sem travar.'
            : activeStream.containerTag === 'MKV' || !activeStream.isBrowserFriendly
              ? 'Formato/codec não suportado pelo navegador (MKV/HEVC ou áudio AC3/DTS). Tente uma fonte MP4.'
              : 'Fonte rejeitada pelo navegador ou timeout do servidor (504).',
          'MEDIA_ERR_SRC_NOT_SUPPORTED'
        );
      } else if (mediaErr?.code === MediaError.MEDIA_ERR_DECODE) {
        handleStreamFailure(
          'Erro ao decodificar o vídeo nesta fonte (codec incompatível).',
          'MEDIA_ERR_DECODE'
        );
      } else if (mediaErr?.code === MediaError.MEDIA_ERR_NETWORK) {
        handleStreamFailure(
          'Erro de rede ao baixar o stream de vídeo.',
          'MEDIA_ERR_NETWORK'
        );
      } else {
        handleStreamFailure(undefined, mediaErr ? `MEDIA_ERR_${mediaErr.code}` : undefined);
      }
    };

    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('pause', onPause);
    video.addEventListener('ended', onEnded);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('error', onVideoError);

    // Reset completo antes de carregar a nova URL
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    video.pause();
    video.removeAttribute('src');
    video.load();

    const syncHlsAudioTracks = (hls: Hls) => {
      const tracks = hls.audioTracks.map((t, index) => ({
        id: index,
        name: t.name || t.lang || `Faixa ${index + 1}`,
        lang: t.lang,
      }));
      setAudioTracks(tracks);

      const ptTrack = tracks.find((t) =>
        PT_AUDIO_REGEX.test(`${t.lang ?? ''} ${t.name}`)
      );

      if (ptTrack) {
        setHasNativePtBrAudio(true);
        if (preferences.prioritizePtBrAudio) {
          hls.audioTrack = ptTrack.id;
          setActiveAudioTrack(ptTrack.id);
          return;
        }
      } else {
        setHasNativePtBrAudio(false);
      }

      setActiveAudioTrack(hls.audioTrack);
    };

    // Usa hls.js APENAS se a URL contiver .m3u8 (nunca para /api/torrent-stream/...)
    if (isHlsUrl && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        backBufferLength: 90,
      });
      hlsRef.current = hls;

      hls.loadSource(effectiveUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (cancelled) return;
        syncHlsAudioTracks(hls);
        void video.play().catch(() => {
          markStarted();
        });
      });

      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
        if (!cancelled) syncHlsAudioTracks(hls);
      });

      hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_, data) => {
        if (!cancelled) setActiveAudioTrack(data.id);
      });

      hls.on(Hls.Events.ERROR, (_, data) => {
        if (data.fatal) {
          hls.destroy();
          hlsRef.current = null;
          handleStreamFailure(
            isDirectStream
              ? 'Falha ao carregar o stream HLS (.m3u8) deste canal. Tente abrir no VLC ou trocar de canal.'
              : undefined,
            `HLS_${data.type}`
          );
        }
      });
    } else {
      video.src = effectiveUrl;
      video.load();
      void video.play().catch(() => {
        // Autoplay pode aguardar interação após metadata carregar
      });
    }

    return () => {
      cancelled = true;
      clearStartupTimer();
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('ended', onEnded);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('error', onVideoError);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [
    playerMode,
    activeStream,
    activeStreamIndex,
    activeMagnetForNativeAndroid,
    nativeTorrentInfo,
    nativeTorrentLoading,
    isUnsupportedStandaloneSource,
    useProxy,
    forceTranscode,
    effectiveSeekStart,
    streams.length,
    isReadyToLoadStream,
    preferences.prioritizePtBrAudio,
    initialTimeSeconds,
    initialProgressPercent,
  ]);

  // 2b. Polling de status de peers a cada 1.5s enquanto conecta a um torrent P2P
  useEffect(() => {
    if (
      playerMode !== 'native' ||
      activeStream?.sourceType !== 'torrent' ||
      !activeStream.infoHash ||
      (phase !== 'loading-stream' && !isBuffering)
    ) {
      return;
    }

    const hash = activeStream.infoHash;
    let active = true;
    const controller = new AbortController();

    const poll = () => {
      void fetchTorrentStatus(hash, controller.signal).then((status) => {
        if (active && status) {
          setTorrentStatus(status);
        }
      });
    };

    poll();
    const interval = window.setInterval(poll, 1500);

    return () => {
      active = false;
      controller.abort();
      window.clearInterval(interval);
    };
  }, [playerMode, activeStream?.sourceType, activeStream?.infoHash, phase, isBuffering]);

  // 2c. Consulta duração real e flag isTranscoded do torrent via /api/torrent-meta
  useEffect(() => {
    if (
      playerMode !== 'native' ||
      activeStream?.sourceType !== 'torrent' ||
      !activeStream.infoHash ||
      phase === 'resolving' ||
      phase === 'empty'
    ) {
      return;
    }

    const controller = new AbortController();
    let active = true;

    void fetchTorrentMeta(
      activeStream.infoHash,
      activeStream.fileIdx ?? 'auto',
      controller.signal
    ).then((meta) => {
      if (!active || !meta) return;
      if (meta.duration > 0) setRealDuration(meta.duration);
      setIsTranscodedStream(meta.isTranscoded);

      if (meta.isTranscoded && !hasResumedRef.current) {
        let resumeSec = 0;
        if (
          initialTimeSeconds &&
          initialTimeSeconds > 2 &&
          (meta.duration <= 0 || initialTimeSeconds < meta.duration - 5)
        ) {
          resumeSec = Math.floor(initialTimeSeconds);
        } else if (
          initialProgressPercent &&
          initialProgressPercent > 2 &&
          initialProgressPercent < 96 &&
          meta.duration > 0
        ) {
          resumeSec = Math.floor((initialProgressPercent / 100) * meta.duration);
        }
        hasResumedRef.current = true;
        if (resumeSec > 2) {
          setSeekOffset(resumeSec);
        }
      }
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    playerMode,
    activeStream?.sourceType,
    activeStream?.infoHash,
    activeStream?.fileIdx,
    phase,
    initialTimeSeconds,
    initialProgressPercent,
  ]);

  // 2d. Descobre faixas de legenda embutidas no MKV/MP4 via /api/torrent-subtitles e prioriza PT-BR embutida
  useEffect(() => {
    if (
      playerMode !== 'native' ||
      activeStream?.sourceType !== 'torrent' ||
      !activeStream.infoHash ||
      phase === 'resolving' ||
      phase === 'empty'
    ) {
      return;
    }

    const controller = new AbortController();
    let active = true;

    void fetchTorrentSubtitles(
      activeStream.infoHash,
      activeStream.fileIdx ?? 'auto',
      controller.signal
    ).then((embedded) => {
      if (!active || embedded.length === 0) return;

      setSubtitleOptions((prev) => {
        const existingIds = new Set(prev.map((o) => o.id));
        const fresh = embedded.filter((e) => !existingIds.has(e.id));
        if (fresh.length === 0) return prev;
        return [...fresh, ...prev].slice(0, 12);
      });

      // Prioridade automática #1 para usuários PT-BR: faixa embutida no vídeo em PT-BR
      if (!userPickedSubRef.current && languageConfig.locale.toLowerCase() === 'pt-br') {
        const embeddedPtBr = embedded.find((e) => e.embeddedLang === 'PT-BR');
        if (embeddedPtBr) {
          setActiveSubtitleId(embeddedPtBr.id);
          setSubtitle({
            status: 'native-pt',
            language: 'pt-BR',
            url: embeddedPtBr.url,
          });
          setSubtitlesEnabled(true);
          setSubtitleOffset(0);
        }
      }
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    playerMode,
    activeStream?.sourceType,
    activeStream?.infoHash,
    activeStream?.fileIdx,
    phase,
    languageConfig.locale,
  ]);

  // 2e. Up Next automático para séries nos últimos 30s do episódio (contagem regressiva de 10s)
  const remainingSeconds =
    effectiveDuration > 60 && displayTime > 0 ? effectiveDuration - displayTime : Number.POSITIVE_INFINITY;
  const showUpNext =
    playerMode === 'native' &&
    request.type === 'tv' &&
    Boolean(onNextEpisode) &&
    !upNextDismissed &&
    phase === 'ready' &&
    remainingSeconds <= 30 &&
    remainingSeconds > 0;

  useEffect(() => {
    if (!showUpNext) {
      setUpNextCountdown(null);
      return;
    }
    setUpNextCountdown((prev) => (prev === null ? 10 : prev));
  }, [showUpNext]);

  useEffect(() => {
    if (!showUpNext || upNextCountdown === null || !isPlaying) return;
    if (upNextCountdown <= 0) {
      flushProgress();
      dubbingRef.current?.stop();
      onNextEpisode?.();
      return;
    }
    const timer = window.setTimeout(() => {
      setUpNextCountdown((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [showUpNext, upNextCountdown, isPlaying, flushProgress, onNextEpisode]);

  // 3. Controla visibilidade da faixa de legenda (showing / hidden)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !effectiveSubtitleUrl) return;

    const applyMode = () => {
      const track = video.textTracks[0];
      if (!track) return;
      track.mode = subtitlesEnabled ? 'showing' : aiDubbingActive ? 'hidden' : 'disabled';
    };

    applyMode();
    const trackEl = trackRef.current;
    trackEl?.addEventListener('load', applyMode);
    return () => {
      trackEl?.removeEventListener('load', applyMode);
    };
  }, [effectiveSubtitleUrl, subtitlesEnabled, aiDubbingActive]);

  // 4. Motor de Dublagem Neural (/api/tts) com pré-carregamento + audio ducking
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !aiDubbingActive || !effectiveSubtitleUrl) {
      dubbingRef.current?.dispose();
      dubbingRef.current = null;
      return;
    }

    const controller = new NeuralDubbingController({
      video,
      getUserVolume: () => userVolumeRef.current,
      voice: dubVoice,
      voiceName: languageConfig.ttsVoices[dubVoice],
      dubVolume,
    });
    dubbingRef.current = controller;

    const handleCueChange = () => {
      if (video.paused) return;
      const track = video.textTracks[0];
      const activeCues = track?.activeCues;
      if (!activeCues || activeCues.length === 0) return;

      const texts: string[] = [];
      let minStart = Number.POSITIVE_INFINITY;
      let maxEnd = 0;

      for (let i = 0; i < activeCues.length; i++) {
        const cue = activeCues[i] as VTTCue | undefined;
        if (!cue?.text) continue;
        texts.push(cue.text);
        if (cue.startTime < minStart) minStart = cue.startTime;
        if (cue.endTime > maxEnd) maxEnd = cue.endTime;
      }

      if (texts.length > 0) {
        const start = Number.isFinite(minStart) ? minStart : video.currentTime;
        const end = maxEnd > start ? maxEnd : start + 2.5;
        void controller.playCue(texts.join(' '), start, end);
      }
    };

    const handlePrefetch = () => {
      const track = video.textTracks[0];
      if (!track?.cues) return;
      controller.prefetchUpcoming(track.cues, video.currentTime);
    };

    const handleSeeking = () => {
      controller.stop();
      handlePrefetch();
    };

    const attachTrackListener = () => {
      const track = video.textTracks[0];
      if (!track) return;
      if (track.mode === 'disabled') track.mode = 'hidden';
      track.addEventListener('cuechange', handleCueChange);
      controller.prefetchUpcoming(track.cues, video.currentTime);
    };

    attachTrackListener();
    const trackEl = trackRef.current;
    trackEl?.addEventListener('load', attachTrackListener);
    video.addEventListener('timeupdate', handlePrefetch);
    video.addEventListener('seeking', handleSeeking);

    return () => {
      const track = video.textTracks[0];
      track?.removeEventListener('cuechange', handleCueChange);
      trackEl?.removeEventListener('load', attachTrackListener);
      video.removeEventListener('timeupdate', handlePrefetch);
      video.removeEventListener('seeking', handleSeeking);
      controller.dispose();
      if (dubbingRef.current === controller) {
        dubbingRef.current = null;
      }
    };
    // dubVoice e dubVolume são sincronizados via efeitos dedicados abaixo sem descartar o cache local
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiDubbingActive, effectiveSubtitleUrl]);

  useEffect(() => {
    dubbingRef.current?.setVoice(dubVoice, languageConfig.ttsVoices[dubVoice]);
  }, [dubVoice, languageConfig.ttsVoices]);

  useEffect(() => {
    dubbingRef.current?.setDubVolume(dubVolume);
  }, [dubVolume]);

  // 5. Auto-ocultação dos controles e barra superior após 3s de inatividade (inclusive no modo Embed)
  const canAutoHideControls =
    phase !== 'error' &&
    phase !== 'empty' &&
    !isUnsupportedStandaloneSource &&
    activePopover === null &&
    !topBarHovered &&
    (playerMode === 'embed' ? phase === 'ready' : isPlaying);

  const showTopBar =
    phase === 'error' ||
    isUnsupportedStandaloneSource ||
    activePopover !== null ||
    topBarHovered ||
    (playerMode === 'embed' ? controlsVisible : controlsVisible || !isPlaying);

  const showControls =
    controlsVisible || !isPlaying || activePopover !== null || topBarHovered;

  const scheduleControlsHide = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (canAutoHideControls) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, CONTROLS_HIDE_MS);
    }
  }, [canAutoHideControls]);

  useEffect(() => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (canAutoHideControls) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, CONTROLS_HIDE_MS);
    }
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [canAutoHideControls, playerMode, phase]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Controles de vídeo
  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, []);

  // Limpa debounce de seek ao desmontar
  useEffect(() => {
    return () => {
      if (seekDebounceRef.current !== null) {
        window.clearTimeout(seekDebounceRef.current);
      }
    };
  }, []);

  const commitTranscodeSeek = useCallback((targetSeconds: number) => {
    const clamped = Math.max(0, Math.floor(targetSeconds));
    dubbingRef.current?.stop();
    setPendingSeekTime(clamped);

    if (seekDebounceRef.current !== null) {
      window.clearTimeout(seekDebounceRef.current);
    }

    seekDebounceRef.current = window.setTimeout(() => {
      seekDebounceRef.current = null;
      const video = videoRef.current;
      if (video) {
        video.pause();
        video.removeAttribute('src');
        video.load();
      }
      setSeekOffset(clamped);
      setCurrentTime(0);
      setPendingSeekTime(null);
      setIsBuffering(true);
      setStatusMessage(`Avançando para ${formatTime(clamped)}...`);
    }, 250);
  }, []);

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      const video = videoRef.current;
      if (isTranscoded) {
        const maxDur = effectiveDuration > 0 ? effectiveDuration : 86400;
        const target = Math.max(0, Math.min(maxDur, displayTime + deltaSeconds));
        commitTranscodeSeek(target);
        return;
      }
      if (!video || !Number.isFinite(video.duration)) return;
      const target = Math.max(0, Math.min(video.duration, video.currentTime + deltaSeconds));
      dubbingRef.current?.stop();
      video.currentTime = target;
      setCurrentTime(target);
    },
    [isTranscoded, effectiveDuration, displayTime, commitTranscodeSeek]
  );

  const handleSeekBarChange = (value: number) => {
    if (isTranscoded) {
      commitTranscodeSeek(value);
      return;
    }
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    dubbingRef.current?.stop();
    video.currentTime = value;
    setCurrentTime(value);
  };

  const handleVolumeChange = (nextVol: number) => {
    const video = videoRef.current;
    if (!video) return;
    const clamped = Math.max(0, Math.min(1, nextVol));
    userVolumeRef.current = clamped;
    video.volume = clamped;
    video.muted = clamped === 0;
    setVolume(clamped);
    setMuted(clamped === 0);
    showOsd(clamped === 0 ? 'Mudo' : `Volume: ${Math.round(clamped * 100)}%`);
  };

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const nextMuted = !video.muted;
    video.muted = nextMuted;
    setMuted(nextMuted);
    showOsd(nextMuted ? 'Mudo' : `Volume: ${Math.round((video.volume || 1) * 100)}%`);
  }, [showOsd]);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    const video = videoRef.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void; webkitExitFullscreen?: () => void })
      | null;

    // 1. Sair de tela cheia se já estiver ativo
    if (document.fullscreenElement || isFullscreen) {
      let exited = false;
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
          exited = true;
        } catch {
          // segue para fallbacks
        }
      }
      if (!exited && isDesktopTauri()) {
        try {
          const { getCurrentWindow } = await import('@tauri-apps/api/window');
          await getCurrentWindow().setFullscreen(false);
          setIsFullscreen(false);
          return;
        } catch {
          // ignora
        }
      }
      if (!exited && video?.webkitExitFullscreen) {
        try {
          video.webkitExitFullscreen();
        } catch {
          // ignora
        }
      }
      setIsFullscreen(false);
      return;
    }

    // 2. Entrar em tela cheia (HTML5 Fullscreen API -> webkitEnterFullscreen -> Tauri Desktop Window API)
    if (el && typeof el.requestFullscreen === 'function') {
      try {
        await el.requestFullscreen();
        setIsFullscreen(true);
        return;
      } catch {
        // segue para fallback mobile/desktop
      }
    }

    if (video && typeof video.webkitEnterFullscreen === 'function') {
      try {
        video.webkitEnterFullscreen();
        setIsFullscreen(true);
        return;
      } catch {
        // segue para fallback Tauri
      }
    }

    if (isDesktopTauri()) {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const win = getCurrentWindow();
        const currentlyFs = await win.isFullscreen();
        await win.setFullscreen(!currentlyFs);
        setIsFullscreen(!currentlyFs);
      } catch {
        // ignora
      }
    }
  }, [isFullscreen]);

  const adjustSubtitleOffset = useCallback(
    (delta: number) => {
      shiftTrackCues(videoRef.current?.textTracks[0], delta);
      setSubtitleOffset((prev) => {
        const next = Math.round((prev + delta) * 10) / 10;
        showOsd(`Delay da legenda: ${next > 0 ? `+${next.toFixed(1)}s` : `${next.toFixed(1)}s`}`);
        return next;
      });
    },
    [showOsd]
  );

  const resetSubtitleOffset = useCallback(() => {
    if (subtitleOffset !== 0) {
      adjustSubtitleOffset(-subtitleOffset);
    }
  }, [subtitleOffset, adjustSubtitleOffset]);

  const handleSelectAudioTrack = (trackId: number) => {
    const hls = hlsRef.current;
    if (!hls) return;
    hls.audioTrack = trackId;
    setActiveAudioTrack(trackId);
    const chosen = audioTracks.find((t) => t.id === trackId);
    setHasNativePtBrAudio(
      Boolean(chosen && PT_AUDIO_REGEX.test(`${chosen.lang ?? ''} ${chosen.name}`))
    );
  };

  const handleSelectSource = (index: number) => {
    setActivePopover(null);
    if (index === activeStreamIndex && phase !== 'error') {
      return;
    }
    if (startupTimerRef.current !== null) {
      window.clearTimeout(startupTimerRef.current);
      startupTimerRef.current = null;
    }
    if (seekDebounceRef.current !== null) {
      window.clearTimeout(seekDebounceRef.current);
      seekDebounceRef.current = null;
    }
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    dubbingRef.current?.stop();
    setTorrentStatus(null);
    setErrorMessage(null);
    setTechnicalDetail(null);
    setPossibleShieldsBlock(false);
    setCurrentTime(0);
    setDuration(0);
    setRealDuration(0);
    setIsTranscodedStream(false);
    setSeekOffset(0);
    setPendingSeekTime(null);
    setIsPlaying(false);
    setUseProxy(false);
    setForceTranscode(false);
    setStatusMessage('Conectando à nova fonte...');
    setIsBuffering(true);
    setActiveStreamIndex(index);
    setPhase('loading-stream');
  };

  const handleTryNextMp4Source = () => {
    // Procura a próxima fonte compatível com navegador (MP4/H264) após a atual
    const nextFriendlyIdx = streams.findIndex(
      (s, idx) => idx > activeStreamIndex && s.isBrowserFriendly
    );
    if (nextFriendlyIdx !== -1) {
      handleSelectSource(nextFriendlyIdx);
      return;
    }
    const anyFriendlyIdx = streams.findIndex(
      (s, idx) => idx !== activeStreamIndex && s.isBrowserFriendly
    );
    if (anyFriendlyIdx !== -1) {
      handleSelectSource(anyFriendlyIdx);
      return;
    }
    if (activeStreamIndex + 1 < streams.length) {
      handleSelectSource(activeStreamIndex + 1);
    } else if (streams.length > 0) {
      handleSelectSource(0);
    }
  };

  // Atalhos de teclado: Espaço, Setas, F, M, Esc
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        if (activePopover) {
          setActivePopover(null);
        } else {
          handleClose();
        }
        return;
      }

      // No modo Embed, não intercepta atalhos do iframe nem Shift+Espaço do overlay de legenda
      if (playerMode === 'embed') return;

      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        togglePlay();
        scheduleControlsHide();
      } else if ((e.key === 'ChannelUp' || e.key === 'PageUp') && isLiveStream && onNextChannel) {
        e.preventDefault();
        onNextChannel();
      } else if (
        (e.key === 'ChannelDown' || e.key === 'PageDown') &&
        isLiveStream &&
        onPrevChannel
      ) {
        e.preventDefault();
        onPrevChannel();
      } else if (e.key === 'ArrowRight' && !isLiveStream) {
        e.preventDefault();
        seekBy(10);
        scheduleControlsHide();
      } else if (e.key === 'ArrowLeft' && !isLiveStream) {
        e.preventDefault();
        seekBy(-10);
        scheduleControlsHide();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (e.key.toLowerCase() === 'a') {
        e.preventDefault();
        cycleAspectRatio();
      } else if (e.key.toLowerCase() === 'c') {
        e.preventDefault();
        setSubtitlesEnabled((prev) => {
          const next = !prev;
          showOsd(next ? 'Legenda: Ligada' : 'Legenda: Desligada');
          return next;
        });
      } else if (e.key.toLowerCase() === 'g') {
        e.preventDefault();
        adjustSubtitleOffset(-0.5);
      } else if (e.key.toLowerCase() === 'h') {
        e.preventDefault();
        adjustSubtitleOffset(0.5);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    playerMode,
    activePopover,
    handleClose,
    togglePlay,
    seekBy,
    toggleFullscreen,
    toggleMute,
    cycleAspectRatio,
    adjustSubtitleOffset,
    showOsd,
    scheduleControlsHide,
    isLiveStream,
    onNextChannel,
    onPrevChannel,
  ]);

  // Auto-foco no botão Play da barra TV (ou no palco do vídeo) em ambiente TV para dar Play com OK de imediato
  useEffect(() => {
    if (!tvModeActive && !isTvNavigationMode()) return;
    const timer = window.setTimeout(() => {
      if (tvModeActive && tvPlayButtonRef.current) {
        tvPlayButtonRef.current.focus();
      } else {
        playerStageRef.current?.focus();
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [tvModeActive]);

  // Bridge de teclas físicas de mídia do controle remoto (MainActivity.dispatchKeyEvent -> window.__playhubMediaKey)
  useEffect(() => {
    window.__playhubMediaKey = (keyName: string) => {
      if (playerMode === 'embed') {
        if (
          keyName === 'MediaPlayPause' ||
          keyName === 'MediaPlay' ||
          keyName === 'MediaPause'
        ) {
          window.PlayHubAndroid?.tapWebView?.(0.5, 0.5);
          showOsd('Play / Pause');
        } else if (keyName === 'MediaRewind') {
          window.PlayHubAndroid?.tapWebView?.(0.13, 0.93);
          showOsd('-10s');
        } else if (keyName === 'MediaFastForward') {
          window.PlayHubAndroid?.tapWebView?.(0.19, 0.93);
          showOsd('+10s');
        }
        return;
      }

      const video = videoRef.current;
      if (keyName === 'MediaPlayPause') {
        togglePlay();
        scheduleControlsHide();
      } else if (keyName === 'MediaPlay') {
        void video?.play().catch(() => {});
        scheduleControlsHide();
      } else if (keyName === 'MediaPause') {
        video?.pause();
        scheduleControlsHide();
      } else if (keyName === 'MediaFastForward') {
        seekBy(10);
        scheduleControlsHide();
      } else if (keyName === 'MediaRewind') {
        seekBy(-10);
        scheduleControlsHide();
      }
    };

    return () => {
      delete window.__playhubMediaKey;
    };
  }, [playerMode, togglePlay, seekBy, showOsd, scheduleControlsHide]);

  const handleStageKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Select' || e.key === 'NumpadEnter') {
        e.preventDefault();
        e.stopPropagation();
        if (playerMode === 'embed') {
          window.PlayHubAndroid?.tapWebView?.(0.5, 0.5);
          showOsd('Play / Pause');
        } else {
          togglePlay();
          scheduleControlsHide();
        }
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        if (playerMode === 'embed') {
          window.PlayHubAndroid?.tapWebView?.(0.13, 0.93);
          showOsd('-10s');
        } else {
          seekBy(-10);
          scheduleControlsHide();
        }
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        if (playerMode === 'embed') {
          window.PlayHubAndroid?.tapWebView?.(0.19, 0.93);
          showOsd('+10s');
        } else {
          seekBy(10);
          scheduleControlsHide();
        }
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setControlsVisible(true);
        scheduleControlsHide();
        window.requestAnimationFrame(() => {
          backButtonRef.current?.focus();
        });
        return;
      }

      if (e.key.toLowerCase() === 'f' && playerMode === 'embed') {
        e.preventDefault();
        e.stopPropagation();
        window.PlayHubAndroid?.tapWebView?.(0.94, 0.93);
        showOsd('Tela cheia');
      }
    },
    [playerMode, togglePlay, seekBy, showOsd, scheduleControlsHide]
  );

  const progressRatio =
    effectiveDuration > 0 ? Math.min(100, (displayTime / effectiveDuration) * 100) : 0;

  return (
    <div
      ref={containerRef}
      style={{
        backgroundColor: '#000000',
        transform: 'none',
        animation: 'none',
      }}
      onMouseMove={(e) => {
        if (playerMode === 'native' && (e.movementX !== 0 || e.movementY !== 0)) {
          scheduleControlsHide();
        }
      }}
      onDragOver={(e) => {
        if (playerMode !== 'native') return;
        e.preventDefault();
        if (!isDraggingSub) setIsDraggingSub(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingSub(false);
      }}
      onDrop={(e) => {
        if (playerMode !== 'native') return;
        e.preventDefault();
        setIsDraggingSub(false);
        const file = Array.from(e.dataTransfer.files).find((f) =>
          /\.(srt|vtt|ass|ssa)$/i.test(f.name)
        );
        if (file) {
          void handleUploadSubtitleFile(file);
        }
      }}
      className={`playhub-player-root fixed inset-0 z-50 flex flex-col bg-black text-[#FAFAFA] select-none ${
        playerMode === 'embed' ? 'playhub-embed-root ' : ''
      }${playerMode === 'embed' || showControls ? 'cursor-default' : 'cursor-none'}`}
    >
      {/* Input oculto para upload de legenda própria (.srt / .vtt / .ass) */}
      <input
        ref={subtitleFileInputRef}
        type="file"
        accept=".srt,.vtt,.ass,.ssa"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void handleUploadSubtitleFile(file);
        }}
        className="hidden"
      />

      {/* Overlay visual de arrastar e soltar legenda */}
      {isDraggingSub && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-white/40 bg-[#121215]/95 px-8 py-6 text-center">
            <Upload className="h-6 w-6 text-white" />
            <p className="text-sm font-semibold text-white">
              Solte o arquivo de legenda aqui
            </p>
            <p className="text-xs text-white/60">Suporta .srt, .vtt e .ass</p>
          </div>
        </div>
      )}
      {/* Zona de toque invisível no topo (h-10 no Embed para nunca bloquear cliques no player interno) */}
      {phase !== 'empty' && !showTopBar && (
        <div
          role="button"
          tabIndex={0}
          aria-label="Mostrar barra superior do player"
          onMouseEnter={scheduleControlsHide}
          onTouchStart={scheduleControlsHide}
          onClick={scheduleControlsHide}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              scheduleControlsHide();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              playerStageRef.current?.focus();
            }
          }}
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 6px)' }}
          className={`fixed left-0 right-0 top-0 z-40 flex cursor-pointer items-start justify-center ${
            playerMode === 'embed' ? 'h-10' : 'h-14'
          }`}
        >
          <span className="h-1 w-10 rounded-full bg-white/30 shadow-sm transition-colors hover:bg-white/60" />
        </div>
      )}

      {/* Palco focável para controle remoto D-Pad (Android TV / Fire TV Stick) */}
      <div
        ref={playerStageRef}
        tabIndex={0}
        data-tv-player-stage="true"
        aria-label="Palco do vídeo — OK para Play ou Pause, esquerda e direita para avançar ou retroceder 10 segundos, cima para abrir o menu"
        onFocus={() => setStageFocused(true)}
        onBlur={() => setStageFocused(false)}
        onKeyDown={handleStageKeyDown}
        className={`pointer-events-none absolute inset-x-0 top-16 z-20 outline-none transition-shadow ${
          tvModeActive ? 'bottom-20' : 'bottom-0'
        } ${stageFocused ? 'ring-2 ring-inset ring-white/75' : ''}`}
      >
        {stageFocused && !tvModeActive && (
          <div className="absolute bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/15 bg-black/85 px-4 py-1.5 text-[11px] font-medium tracking-wide text-white/95 shadow-lg">
            OK: Play/Pause · ← →: ±10s · ↑: Menu
          </div>
        )}
      </div>

      {/* Mídia: Vídeo Nativo ou Embed (imdb.su) */}
      {playerMode === 'embed' ? (
        <div
          style={{
            backgroundColor: '#000000',
            transform: 'none',
            animation: 'none',
          }}
          className={`playhub-embed-safe relative h-full w-full bg-black ${
            tvModeActive ? 'pb-20' : ''
          }`}
        >
          <iframe
            key={`${embedUrl}-${blockPopups ? 'sandboxed' : 'free'}`}
            src={embedUrl}
            title={request.title}
            allowFullScreen
            referrerPolicy="origin"
            style={{ backgroundColor: '#000000', colorScheme: 'dark' }}
            {...(blockPopups
              ? { sandbox: 'allow-scripts allow-same-origin allow-forms allow-presentation' }
              : {})}
            className="h-full w-full border-0 bg-black"
          />

          {/* Overlay de Legenda + Dublagem Neural sobre o iframe (desativado por padrão para evitar duplicidade) */}
          {embedOverlayOpen && subtitle && (
            <EmbedSubtitleOverlay
              subtitleUrl={subtitle.url}
              subtitleStatus={subtitle.status}
              languageConfig={languageConfig}
              defaultSubtitlesEnabled
              defaultDubbingEnabled={preferences.experimentalAiDubbing}
              dubVoice={dubVoice}
              dubVolume={dubVolume}
              onChangeDubVoice={setDubVoice}
              onChangeDubVolume={setDubVolume}
            />
          )}
        </div>
      ) : (
        <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-black">
          <video
            key={
              activeStream
                ? `${activeStream.id}-${useProxy ? 'proxy' : 'direct'}-${
                    forceTranscode ? 'transcode' : 'raw'
                  }-s${seekOffset}`
                : 'video-empty'
            }
            ref={videoRef}
            crossOrigin="anonymous"
            playsInline
            {...({ 'webkit-playsinline': 'true' } as Record<string, string>)}
            onClick={(e) => {
              if (activePopover) {
                setActivePopover(null);
                return;
              }
              const rect = e.currentTarget.getBoundingClientRect();
              const ratioX = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
              const zone: 'left' | 'center' | 'right' =
                ratioX < 0.35 ? 'left' : ratioX > 0.65 ? 'right' : 'center';
              const now = Date.now();
              const prev = lastVideoTapRef.current;

              // Duplo toque nas laterais (-10s / +10s) ou centro (Tela Cheia)
              if (now - prev.time <= 300 && prev.zone === zone) {
                lastVideoTapRef.current = { time: 0, zone: 'center' };
                if (zone === 'left') {
                  seekBy(-10);
                  showOsd('-10s');
                  scheduleControlsHide();
                } else if (zone === 'right') {
                  seekBy(10);
                  showOsd('+10s');
                  scheduleControlsHide();
                } else {
                  void toggleFullscreen();
                }
                return;
              }

              lastVideoTapRef.current = { time: now, zone };

              // Toque único alterna APENAS a visibilidade da HUD — nunca pausa/retoma acidentalmente
              setControlsVisible((visible) => {
                const next = !visible;
                if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
                if (next && canAutoHideControls) {
                  hideTimerRef.current = window.setTimeout(() => {
                    setControlsVisible(false);
                  }, CONTROLS_HIDE_MS);
                }
                return next;
              });
            }}
            className={`playhub-video sub-${subtitleSize} bg-black ${getAspectVideoClass(
              aspectRatio
            )} ${showControls ? 'hud-visible' : ''}`}
          >
            {effectiveSubtitleUrl && (
              <track
                ref={trackRef}
                key={effectiveSubtitleUrl}
                default
                kind="subtitles"
                src={effectiveSubtitleUrl}
                srcLang={languageConfig.locale}
                label={languageConfig.label}
              />
            )}
          </video>

          {/* Botão central dedicado de Play/Pause (aparece apenas quando a HUD está visível) */}
          {phase === 'ready' && !isBuffering && !isUnsupportedStandaloneSource && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                togglePlay();
                scheduleControlsHide();
              }}
              aria-label={isPlaying ? 'Pausar vídeo' : 'Reproduzir vídeo'}
              className={`absolute left-1/2 top-1/2 z-30 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white shadow-2xl backdrop-blur-md transition-all duration-200 hover:scale-105 hover:bg-black/75 active:scale-95 ${
                showControls
                  ? 'pointer-events-auto scale-100 opacity-100'
                  : 'pointer-events-none scale-90 opacity-0'
              }`}
            >
              {isPlaying ? (
                <Pause className="h-7 w-7 fill-white" />
              ) : (
                <Play className="h-7 w-7 translate-x-[2px] fill-white" />
              )}
            </button>
          )}
        </div>
      )}

      {/* OSD Minimalista (1.5s) para proporção, volume, legenda e sincronia */}
      <AnimatePresence>
        {osdMessage && (
          <motion.div
            key={osdMessage}
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: 0.16 }}
            className="pointer-events-none fixed left-1/2 top-20 z-50 -translate-x-1/2"
          >
            <div className="rounded-full border border-white/15 bg-[#121215]/90 px-4 py-1.5 text-xs font-medium text-white shadow-2xl backdrop-blur-xl tabular-nums">
              {osdMessage}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Card compacto Up Next (últimos 30s de episódio de série) */}
      <AnimatePresence>
        {showUpNext && upNextCountdown !== null && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            className="fixed bottom-28 right-6 z-50 w-72 rounded-2xl border border-white/15 bg-[#121215]/95 p-4 shadow-2xl backdrop-blur-xl"
          >
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/55">
              A seguir
            </p>
            <p className="mt-1 text-sm font-semibold text-white tabular-nums">
              Próximo episódio em {upNextCountdown}s
            </p>
            <p className="mt-0.5 truncate text-xs text-white/65">
              {request.title} · T{request.season ?? 1} E{(request.episode ?? 1) + 1}
            </p>
            <div className="mt-3.5 flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  flushProgress();
                  dubbingRef.current?.stop();
                  onNextEpisode?.();
                }}
                className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-xl bg-white px-3 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200"
              >
                <Play className="h-3 w-3 fill-zinc-950" />
                <span>Assistir agora</span>
              </button>
              <button
                type="button"
                onClick={() => setUpNextDismissed(true)}
                className="h-8 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-medium text-white/80 transition-colors hover:bg-white/15 hover:text-white"
              >
                Cancelar
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Aviso discreto por 4s quando alterna automaticamente para imdb.su */}
      <AnimatePresence>
        {embedNotice && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            className="pointer-events-none fixed left-1/2 top-[72px] z-50 -translate-x-1/2"
          >
            <div className="rounded-full border border-white/10 bg-[#121215]/90 px-4 py-1.5 text-xs font-medium text-[#FAFAFA] shadow-xl backdrop-blur-md">
              {embedNotice}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Loader Editorial Imersivo (Backdrop desfocado + Peers/Velocidade + Barra de carregamento) */}
      <AnimatePresence>
        {(phase === 'resolving' ||
          nativeTorrentLoading ||
          (playerMode === 'native' &&
            !isUnsupportedStandaloneSource &&
            (phase === 'loading-stream' || (phase === 'ready' && isBuffering)))) && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
            className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center overflow-hidden bg-black/65"
          >
            {/* Arte de fundo imersiva em tela cheia enquanto conecta aos peers/carrega */}
            {bufferBackdropUrl && phase !== 'ready' && (
              <img
                src={bufferBackdropUrl}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 h-full w-full scale-105 object-cover object-center opacity-25 blur-xl"
              />
            )}
            <div className="relative z-10 flex w-[90%] max-w-sm flex-col items-center gap-3 rounded-2xl border border-white/10 bg-[#09090B]/80 px-6 py-5 text-center shadow-2xl backdrop-blur-xl">
              <Loader2 className="h-6 w-6 animate-spin text-white" />
              <div className="space-y-1">
                <p className="text-sm font-semibold tracking-tight text-[#FAFAFA]">
                  {request.title}
                </p>
                <p className="text-xs font-medium text-white/80">
                  {nativeTorrentLoading
                    ? 'Conectando aos peers e iniciando buffer...'
                    : activeStream?.sourceType === 'torrent' && hasBackendServer() && phase !== 'resolving'
                      ? (() => {
                          const speedBytes = torrentStatus?.downloadSpeed ?? 0;
                          const speedLabel =
                            speedBytes >= 1024 * 1024
                              ? `${(speedBytes / (1024 * 1024)).toFixed(1)} MB/s`
                              : `${Math.round(speedBytes / 1024)} KB/s`;
                          return `Conectando aos peers (${torrentStatus?.numPeers ?? 0} peers · ${speedLabel})...`;
                        })()
                      : phase === 'ready'
                        ? 'Carregando vídeo...'
                        : statusMessage}
                </p>
              </div>

              {/* Barra de carregamento suave */}
              <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                {torrentStatus && torrentStatus.progress > 0 && phase !== 'resolving' ? (
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-white/70 via-white to-white/80 transition-[width] duration-500 ease-out"
                    style={{
                      width: `${Math.max(12, Math.min(100, Math.round(torrentStatus.progress * 100)))}%`,
                    }}
                  />
                ) : (
                  <motion.div
                    initial={{ x: '-100%' }}
                    animate={{ x: '220%' }}
                    transition={{ repeat: Infinity, duration: 1.5, ease: 'easeInOut' }}
                    className="h-full w-1/2 rounded-full bg-gradient-to-r from-transparent via-white/90 to-transparent"
                  />
                )}
              </div>

              {activeStream && phase !== 'resolving' && (
                <div className="flex flex-wrap items-center justify-center gap-1.5 text-[10px] font-medium text-white/65 tabular-nums">
                  <span className="rounded bg-white/10 px-1.5 py-0.5 text-white/90">
                    {activeStream.resolution || activeStream.quality}
                  </span>
                  {activeStream.containerTag && (
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-white/90">
                      {activeStream.containerTag}
                    </span>
                  )}
                  {activeStream.size && <span>{activeStream.size}</span>}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Estado vazio: Nenhum Add-on configurado ou nenhuma fonte encontrada */}
      <AnimatePresence>
        {phase === 'empty' && (
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-30 flex items-center justify-center bg-[#09090B]/95 px-6 backdrop-blur-md"
          >
            <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#121215] p-6 text-center shadow-2xl">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.08] bg-[#18181B]">
                <Server className="h-5 w-5 text-[#FAFAFA]" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-[#FAFAFA]">
                {emptyReason === 'NO_ADDONS'
                  ? 'Nenhum Add-on configurado'
                  : 'Nenhuma fonte encontrada nos seus Add-ons'}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#A1A1AA]">
                {emptyReason === 'NO_ADDONS'
                  ? 'Adicione a URL de um manifest.json compatível com Stremio nas configurações para reproduzir filmes e séries.'
                  : 'Os add-ons configurados não retornaram fontes compatíveis para este título no momento.'}
              </p>

              <div className="mt-6 flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => handleSwitchMode('embed')}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-white px-5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-zinc-200"
                >
                  <Play className="h-4 w-4 fill-zinc-950" />
                  <span>Assistir via Embed (imdb.su)</span>
                </button>

                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-[#18181B] px-5 text-sm font-medium text-[#FAFAFA] transition-colors hover:bg-white/[0.08]"
                  >
                    <Settings className="h-4 w-4" />
                    <span>Abrir Configurações de Fontes</span>
                  </button>
                )}

                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setStreams([DEMO_TEST_STREAM]);
                      setActiveStreamIndex(0);
                      setUseProxy(false);
                      setStatusMessage('Carregando stream de demonstração...');
                      setIsBuffering(true);
                      setPhase('loading-stream');
                    }}
                    className="h-9 flex-1 rounded-xl border border-white/[0.08] bg-transparent px-4 text-xs font-medium text-[#A1A1AA] transition-colors hover:bg-white/[0.06] hover:text-[#FAFAFA]"
                  >
                    Testar Player com Demo
                  </button>
                  <button
                    type="button"
                    onClick={handleClose}
                    className="h-9 rounded-xl border border-white/[0.08] bg-transparent px-4 text-xs font-medium text-[#A1A1AA] transition-colors hover:bg-white/[0.06] hover:text-[#FAFAFA]"
                  >
                    Voltar
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Card Standalone (Web P2P sem Servidor LAN OU Android MKV/HEVC) */}
      <AnimatePresence>
        {isUnsupportedStandaloneSource && (
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-30 flex items-center justify-center bg-[#09090B]/92 px-4 pb-4 pt-[calc(var(--safe-top,0px)+64px)] backdrop-blur-md"
          >
            <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/[0.08] bg-[#121215] p-5 text-center shadow-2xl sm:p-6">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.08] bg-[#18181B]">
                <Server className="h-5 w-5 text-[#FAFAFA]" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-[#FAFAFA]">
                {isWebUnsupportedTorrent
                  ? 'Torrents P2P na Web exigem o Servidor LAN do PC'
                  : nativeTorrentInfo
                    ? 'Stream P2P pronto para o VLC'
                    : 'Fonte MKV / HEVC requer App Externo ou Servidor LAN'}
              </h2>
              <p className="mt-1.5 break-words text-sm leading-relaxed text-[#A1A1AA]">
                {isWebUnsupportedTorrent ? (
                  'Navegadores (incluindo Safari no iPhone/iPad) não conseguem abrir torrents magnet: diretamente. Conecte o Servidor LAN do PlayHub PC nas Configurações ou assista agora via Embed:'
                ) : nativeTorrentInfo ? (
                  <>
                    O arquivo{' '}
                    <span className="break-all font-mono text-xs text-white/90">
                      {nativeTorrentInfo.fileName}
                    </span>{' '}
                    usa container/codec incompatível com o WebView Android, mas já está sendo servido localmente em HTTP. Abra no VLC enquanto o PlayHub mantém o buffer ativo:
                  </>
                ) : (
                  'No Android em modo standalone, arquivos MKV/HEVC não reproduzem direto no WebView. Escolha como deseja assistir:'
                )}
              </p>
              {noAndroidVideoApp && (
                <div className="mt-3 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-left text-xs leading-relaxed text-amber-200">
                  <p className="font-semibold text-amber-100">
                    Nenhum player de vídeo instalado
                  </p>
                  <p className="mt-1">
                    Instale o <strong>VLC for Android</strong> (gratuito e sem anúncios) ou <strong>Nova Video Player / MX Player</strong> para reproduzir MKV/HEVC em alta qualidade.
                  </p>
                  <button
                    type="button"
                    onClick={() => void openVlcStore()}
                    className="mt-2.5 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-white px-3 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>
                      {runningOnAmazonFire
                        ? 'Instalar VLC na Amazon Appstore'
                        : 'Instalar VLC na Play Store'}
                    </span>
                  </button>
                </div>
              )}
              {nativeTorrentError && (
                <p className="mt-2 break-words rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-1.5 text-xs text-red-300">
                  {nativeTorrentError}
                </p>
              )}

              <div className="mt-6 flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => handleSwitchMode('embed')}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-white px-5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-zinc-200"
                >
                  <Play className="h-4 w-4 fill-zinc-950" />
                  <span>Abrir no Embed (imdb.su)</span>
                </button>

                {directHttpExternalUrl ? (
                  <button
                    type="button"
                    onClick={handleOpenExternalPlayer}
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/[0.12] bg-[#18181B] px-5 text-sm font-medium text-[#FAFAFA] transition-colors hover:bg-white/[0.08]"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>Abrir no VLC / Player Externo</span>
                  </button>
                ) : (
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-left text-xs leading-relaxed text-amber-200/90">
                    {isWebUnsupportedTorrent ? (
                      <>
                        Torrents <span className="font-mono">magnet:</span> não rodam diretamente no navegador. Use o <strong>Embed (imdb.su)</strong> acima ou conecte o <strong>Servidor LAN do PC</strong> nas Configurações.
                      </>
                    ) : (
                      <>
                        Esta fonte possui apenas link <span className="font-mono">magnet:</span>, que não é suportado diretamente pelo VLC no Android. Use o modo <strong>Embed (imdb.su)</strong> acima, configure um Servidor LAN ou copie o link para um cliente torrent.
                      </>
                    )}
                    {externalStreamUrl && (
                      <button
                        type="button"
                        onClick={() => void handleCopyStreamLink()}
                        className="mt-2 inline-flex items-center gap-1.5 font-medium text-white underline underline-offset-2"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>{copiedStreamLink ? 'Link magnet copiado!' : 'Copiar link magnet'}</span>
                      </button>
                    )}
                  </div>
                )}

                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-transparent px-5 text-xs font-medium text-[#A1A1AA] transition-colors hover:bg-white/[0.06] hover:text-[#FAFAFA]"
                  >
                    <Settings className="h-4 w-4" />
                    <span>Configurar Servidor LAN do PC</span>
                  </button>
                )}

                {!noAndroidVideoApp && isAndroidStandalone && (
                  <button
                    type="button"
                    onClick={() => void openVlcStore()}
                    className="mt-1 text-[11px] text-white/55 underline underline-offset-2 transition-colors hover:text-white"
                  >
                    {runningOnAmazonFire
                      ? 'Não tem o VLC? Instalar VLC pela Amazon Appstore'
                      : 'Não tem o VLC? Instalar VLC for Android (ou Nova / MX Player)'}
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Estado de erro (abaixo da barra superior z-40 e do popover de fontes z-50) */}
      <AnimatePresence>
        {phase === 'error' && (
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-20 flex items-center justify-center bg-[#09090B]/90 px-6 pt-16 backdrop-blur-md"
          >
            <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#121215] p-6 text-center shadow-2xl">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.08] bg-[#18181B]">
                <AlertCircle className="h-5 w-5 text-[#FAFAFA]" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-[#FAFAFA]">
                Falha na reprodução
              </h2>
              <p className="mt-1.5 text-sm text-[#A1A1AA]">
                {errorMessage || 'Ocorreu um erro ao carregar o vídeo.'}
              </p>
              {technicalDetail && (
                <p className="mt-2.5 break-words rounded-lg border border-white/[0.06] bg-[#09090B]/80 px-3 py-2 font-mono text-[11px] text-[#A1A1AA]">
                  {technicalDetail}
                </p>
              )}
              {possibleShieldsBlock && (
                <p className="mt-2 text-[11px] text-[#A1A1AA]">
                  Dica: se estiver no Brave ou usando bloqueadores, desative o Brave Shields para{' '}
                  <span className="font-mono text-[#FAFAFA]/80">localhost</span> caso o stream local seja bloqueado.
                </p>
              )}
              <div className="mt-6 flex flex-col gap-2.5">
                {isDirectStream && externalStreamUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      void openExternalVideoUrl(externalStreamUrl, request.title, 0);
                    }}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white px-5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-zinc-200"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>Abrir no VLC / Player Externo</span>
                  </button>
                )}

                {isLiveStream && (onPrevChannel || onNextChannel) && (
                  <div className="grid grid-cols-2 gap-2">
                    {onPrevChannel && (
                      <button
                        type="button"
                        onClick={onPrevChannel}
                        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#18181B] px-3 text-xs font-medium text-[#FAFAFA] transition-colors hover:bg-white/[0.08]"
                      >
                        <SkipBack className="h-3.5 w-3.5" />
                        <span>Canal Anterior</span>
                      </button>
                    )}
                    {onNextChannel && (
                      <button
                        type="button"
                        onClick={onNextChannel}
                        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#18181B] px-3 text-xs font-medium text-[#FAFAFA] transition-colors hover:bg-white/[0.08]"
                      >
                        <span>Próximo Canal</span>
                        <SkipForward className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {!isDirectStream && streams.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActivePopover('sources')}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-white px-5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-zinc-200"
                  >
                    <Server className="h-4 w-4" />
                    <span>Escolher outra fonte manualmente</span>
                  </button>
                )}

                {!isDirectStream && streams.length > 1 && (
                  <button
                    type="button"
                    onClick={handleTryNextMp4Source}
                    className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#18181B] px-5 text-sm font-medium text-[#FAFAFA] transition-colors hover:bg-white/[0.08]"
                  >
                    Tentar próxima fonte MP4
                  </button>
                )}

                {!isDirectStream && (
                  <button
                    type="button"
                    onClick={() => handleSwitchMode('embed')}
                    className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#18181B] px-5 text-sm font-medium text-[#FAFAFA] transition-colors hover:bg-white/[0.08]"
                  >
                    Abrir no Embed (imdb.su)
                  </button>
                )}

                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPhase(isDirectStream ? 'loading-stream' : 'resolving');
                      setStatusMessage(
                        isLiveStream ? 'Reconectando canal...' : 'Buscando melhor fonte...'
                      );
                      setErrorMessage(null);
                      setUseProxy(false);
                      setForceTranscode(false);
                      setReloadNonce((n) => n + 1);
                    }}
                    className="h-9 flex-1 rounded-xl border border-white/[0.08] bg-transparent px-4 text-xs font-medium text-[#A1A1AA] transition-colors hover:bg-white/[0.06] hover:text-[#FAFAFA]"
                  >
                    {isDirectStream ? 'Tentar novamente' : 'Recarregar fontes'}
                  </button>
                  <button
                    type="button"
                    onClick={handleClose}
                    className="h-9 rounded-xl border border-white/[0.08] bg-transparent px-4 text-xs font-medium text-[#A1A1AA] transition-colors hover:bg-white/[0.06] hover:text-[#FAFAFA]"
                  >
                    Voltar
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Camada de Controles (barra superior com auto-hide suave após 3s, inclusive no modo Embed) */}
      {phase !== 'empty' && (
        <div className="pointer-events-none absolute inset-0 z-40 flex flex-col justify-between">
          {/* Barra superior */}
          <div
            onMouseEnter={() => {
              setTopBarHovered(true);
              setControlsVisible(true);
              if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
            }}
            onMouseLeave={() => setTopBarHovered(false)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && !activePopover) {
                e.preventDefault();
                e.stopPropagation();
                playerStageRef.current?.focus();
              }
            }}
            className={`flex flex-wrap items-center justify-between gap-3 px-4 transition-all duration-300 ease-out sm:px-8 ${
              showTopBar
                ? 'pointer-events-auto translate-y-0 opacity-100'
                : 'pointer-events-none -translate-y-full opacity-0'
            } ${
              playerMode === 'embed' || phase === 'error' || isUnsupportedStandaloneSource
                ? 'min-h-16 border-b border-white/[0.08] bg-[#09090B] pb-2.5 pt-[calc(var(--safe-top,0px)+10px)]'
                : 'bg-gradient-to-b from-black/80 via-black/40 to-transparent pb-10 pt-[calc(var(--safe-top,0px)+16px)]'
            }`}
          >
              <div className="flex min-w-0 items-center gap-3">
                <button
                  ref={backButtonRef}
                  type="button"
                  onClick={handleClose}
                  aria-label="Voltar ao catálogo"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-black/50 text-white backdrop-blur-md transition-colors hover:bg-white/15"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>

                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h1 className="truncate text-sm font-semibold tracking-tight text-white sm:text-base">
                      {request.title}
                    </h1>
                    {isLiveStream && (
                      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-red-400/35 bg-red-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-red-200">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-400" />
                        <span>AO VIVO</span>
                      </span>
                    )}
                    {!isLiveStream && request.type === 'tv' && (
                      <span className="shrink-0 rounded-md border border-white/10 bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white/90 tabular-nums">
                        T{request.season ?? 1} · E{request.episode ?? 1}
                      </span>
                    )}
                  </div>
                  {playerMode === 'native' && (
                    <div
                      title={activeStream?.releaseTitle || activeStream?.name || undefined}
                      className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-white/75 tabular-nums"
                    >
                      {isDirectStream && request.directStreamGroup && (
                        <span className="inline-flex items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-white/90">
                          <Radio className="h-2.5 w-2.5 text-red-400" />
                          <span>{request.directStreamGroup}</span>
                        </span>
                      )}
                      {activeStream && (
                        <>
                          <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            {activeStream.resolution || activeStream.quality}
                          </span>
                          {activeStream.containerTag && (
                            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-white/90">
                              {activeStream.containerTag}
                            </span>
                          )}
                          {activeStream.audioTags?.slice(0, 2).map((tag) => (
                            <span
                              key={tag}
                              className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-white/90"
                            >
                              {tag}
                            </span>
                          ))}
                          {useProxy && (
                            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-white/80">
                              Proxy
                            </span>
                          )}
                        </>
                      )}
                      {subtitle && subtitle.status !== 'none' && (
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-white/90">
                          {subtitle.status === 'native-pt' || subtitle.status === 'native'
                            ? `Legenda ${languageConfig.shortLabel}`
                            : `Legenda ${languageConfig.shortLabel} IA`}
                        </span>
                      )}
                      {aiDubbingActive && (
                        <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-medium text-white">
                          Dublagem IA ·{' '}
                          {dubVoice === 'female'
                            ? languageConfig.ttsVoices.femaleLabel
                            : languageConfig.ttsVoices.maleLabel}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Ações da direita: Seletor Nativo / Embed + Bloquear pop-ups + Próximo Episódio */}
              <div className="flex items-center gap-2">
                {/* Botão rápido "Abrir no VLC" para canais IPTV / streams diretos (.ts / .m3u8) */}
                {isDirectStream && externalStreamUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      void openExternalVideoUrl(externalStreamUrl, request.title, 0);
                    }}
                    title="Abrir este stream diretamente no VLC (ideal para .ts no Android / Fire TV)"
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/20 bg-white/15 px-3 text-[11px] font-semibold text-white backdrop-blur-md transition-colors hover:bg-white hover:text-zinc-950"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Abrir no VLC</span>
                  </button>
                )}

                {/* Seletor discreto em pílula (oculto para streams IPTV diretos) */}
                {!isDirectStream && (
                  <div className="flex items-center rounded-full border border-white/10 bg-[#121215]/90 p-0.5 backdrop-blur-md">
                    <button
                      type="button"
                      onClick={() => handleSwitchMode('native')}
                      className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                        playerMode === 'native'
                          ? 'bg-white text-zinc-950'
                          : 'text-white/70 hover:text-white'
                      }`}
                    >
                      Player Nativo
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchMode('embed')}
                      className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                        playerMode === 'embed'
                          ? 'bg-white text-zinc-950'
                          : 'text-white/70 hover:text-white'
                      }`}
                    >
                      Embed (imdb.su)
                    </button>
                  </div>
                )}

                {/* Botão Baixar esta fonte (salva no disco o torrent atual; oculto no Android sem Servidor LAN) */}
                {playerMode === 'native' &&
                  !isOfflinePlayback &&
                  hasBackendServer() &&
                  activeStream?.sourceType === 'torrent' &&
                  activeStream.infoHash &&
                  onStartDownload && (
                    <button
                      type="button"
                      onClick={() => {
                        void onStartDownload({
                          imdbId: request.imdbId,
                          tmdbId: request.tmdbId,
                          mediaType: request.type,
                          title: request.title,
                          season: request.season,
                          episode: request.episode,
                          posterPath: item.poster_path,
                          backdropPath: request.stillPath || item.backdrop_path,
                          quality: activeStream.resolution || activeStream.quality,
                          infoHash: activeStream.infoHash,
                          fileIdx: activeStream.fileIdx ?? 'auto',
                        })
                          .then(() => showOsd('Download iniciado em segundo plano'))
                          .catch(() => showOsd('Erro ao iniciar download'));
                      }}
                      title="Baixar esta fonte para assistir offline"
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-3 text-[11px] font-medium text-white/90 backdrop-blur-md transition-colors hover:bg-white/15 hover:text-white"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span className="hidden lg:inline">Baixar</span>
                    </button>
                  )}

                {/* Botão Player Externo (VLC / MPV) no modo Player Nativo */}
                {playerMode === 'native' && externalStreamUrl && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActivePopover((prev) => (prev === 'external' ? null : 'external'));
                      }}
                      title="Abrir no VLC / MPV ou copiar link do stream"
                      className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[11px] font-medium backdrop-blur-md transition-all duration-200 hover:scale-[1.03] active:scale-95 ${
                        activePopover === 'external'
                          ? 'border-white/25 bg-white text-zinc-950'
                          : 'border-white/15 bg-black/55 text-white/90 hover:bg-white/15 hover:text-white'
                      }`}
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Player Externo</span>
                    </button>

                    <AnimatePresence>
                      {activePopover === 'external' && (
                        <motion.div
                          initial={{ opacity: 0, y: 6, scale: 0.98 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 4, scale: 0.98 }}
                          transition={{ duration: 0.16 }}
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-0 top-10 z-50 w-64 rounded-2xl border border-white/10 bg-[#121215]/95 p-3 shadow-2xl backdrop-blur-xl"
                        >
                          <p className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/55">
                            {runningOnIos
                              ? 'Players Externos (iOS / iPadOS)'
                              : 'Player Externo (VLC / MPV)'}
                          </p>
                          <div className="space-y-1">
                            {runningOnIos && directHttpExternalUrl ? (
                              <>
                                {(
                                  [
                                    ['outplayer', 'Abrir no Outplayer', 'outplayer:// (recomendado no iOS)'],
                                    ['vlc', 'Abrir no VLC for Mobile', 'vlc-x-callback:// (gratuito)'],
                                    ['infuse', 'Abrir no Infuse', 'infuse://x-callback-url (HDR / Dolby)'],
                                  ] as const
                                ).map(([iosPlayer, label, sub]) => (
                                  <button
                                    key={iosPlayer}
                                    type="button"
                                    onClick={() => {
                                      recordExternalWatchAndGetMs();
                                      setActivePopover(null);
                                      openIosExternalPlayer(iosPlayer, directHttpExternalUrl);
                                    }}
                                    className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-white transition-colors hover:bg-white/10"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-white/75" />
                                    <div>
                                      <p>{label}</p>
                                      <p className="text-[10px] font-normal text-white/50">{sub}</p>
                                    </div>
                                  </button>
                                ))}
                              </>
                            ) : isMagnetOnlyAndroidStandalone || isWebUnsupportedTorrent ? (
                              <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-2.5 text-[11px] leading-relaxed text-amber-200/95">
                                <p>
                                  Links <span className="font-mono">magnet:</span> exigem o Servidor LAN do PC ou app nativo.
                                </p>
                                <button
                                  type="button"
                                  onClick={() => handleSwitchMode('embed')}
                                  className="mt-2 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-white px-2.5 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-zinc-200"
                                >
                                  <Play className="h-3 w-3 fill-zinc-950" />
                                  <span>Alternar para Embed (imdb.su)</span>
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={handleOpenExternalPlayer}
                                className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-white transition-colors hover:bg-white/10"
                              >
                                <ExternalLink className="h-3.5 w-3.5 shrink-0 text-white/75" />
                                <div>
                                  <p>Abrir no Player Externo</p>
                                  <p className="text-[10px] font-normal text-white/50">
                                    {isAndroidStandalone ? 'VLC / MPV (HTTP direto)' : 'VLC / MPV / TorrServe'}
                                  </p>
                                </div>
                              </button>
                            )}

                            {!isTouch && (
                              <button
                                type="button"
                                onClick={handleDownloadExternalM3u}
                                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white"
                              >
                                <Download className="h-3.5 w-3.5 shrink-0 text-white/75" />
                                <div>
                                  <p>Baixar playlist (.m3u)</p>
                                  <p className="text-[10px] font-normal text-white/50">
                                    Stream direto sem transcode
                                  </p>
                                </div>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => void handleCopyStreamLink()}
                              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white"
                            >
                              {copiedStreamLink ? (
                                <Check className="h-3.5 w-3.5 shrink-0 text-white" />
                              ) : (
                                <Copy className="h-3.5 w-3.5 shrink-0 text-white/75" />
                              )}
                              <span>
                                {copiedStreamLink ? 'Link copiado!' : 'Copiar link do stream'}
                              </span>
                            </button>

                            <button
                              type="button"
                              disabled={!effectiveSubtitleUrl}
                              onClick={() => void handleDownloadCurrentSubtitleSrt()}
                              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Download className="h-3.5 w-3.5 shrink-0 text-white/75" />
                              <span>Baixar legenda atual (.srt)</span>
                            </button>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )}

                {/* Toggle rápido do Overlay de Legenda / Dublagem PlayHub (somente no modo Embed) */}
                {playerMode === 'embed' && subtitle?.url && (
                  <button
                    type="button"
                    onClick={() => setEmbedOverlayOpen((prev) => !prev)}
                    aria-pressed={embedOverlayOpen}
                    title="Ativar legenda e dublagem neural do PlayHub sobre o embed"
                    className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[11px] font-medium transition-colors ${
                      embedOverlayOpen
                        ? 'border-white/20 bg-white text-zinc-950'
                        : 'border-white/10 bg-[#121215]/90 text-white/75 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Subtitles className="h-3.5 w-3.5" />
                    <span className="hidden lg:inline">Legenda / Dublagem PlayHub</span>
                  </button>
                )}

                {/* Toggle compacto Trava Extra Sandbox (proteção nativa + AdGuard DNS já ativa por padrão) */}
                {playerMode === 'embed' && (
                  <button
                    type="button"
                    onClick={() => {
                      setBlockPopups((prev) => {
                        const next = !prev;
                        setEmbedNotice(
                          next
                            ? 'Trava extra Sandbox ativada (se o vídeo não iniciar, desligue esta opção).'
                            : 'Sandbox desligado — proteção nativa contra pop-ups e AdGuard DNS continuam ativos.'
                        );
                        return next;
                      });
                    }}
                    aria-pressed={blockPopups}
                    title={
                      blockPopups
                        ? 'Trava extra Sandbox ativa (pode impedir alguns players externos de iniciar). A proteção nativa + AdGuard DNS já bloqueia anúncios automaticamente.'
                        : 'Proteção nativa anti-pop-up + AdGuard DNS já ativa automaticamente. Clique para ativar trava extra Sandbox se necessário.'
                    }
                    className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[11px] font-medium transition-colors ${
                      blockPopups
                        ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                        : 'border-white/15 bg-[#121215]/90 text-white/80 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Shield className={`h-3.5 w-3.5 ${blockPopups ? 'text-emerald-300' : 'text-emerald-400/80'}`} />
                    <span className="hidden sm:inline">
                      {blockPopups ? 'Sandbox Extra ON' : 'Proteção DNS'}
                    </span>
                  </button>
                )}

                {/* Botão Próximo Episódio para séries */}
                {request.type === 'tv' && onNextEpisode && (
                  <button
                    type="button"
                    onClick={() => {
                      flushProgress();
                      dubbingRef.current?.stop();
                      onNextEpisode();
                    }}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-3 text-[11px] font-medium text-white backdrop-blur-md transition-colors hover:bg-white/15"
                  >
                    <span className="hidden md:inline">Próximo Episódio</span>
                    <SkipForward className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Controles inferiores e popovers (somente no modo Player Nativo e sem overlay de erro/standalone) */}
            {playerMode === 'native' && phase !== 'error' && !isUnsupportedStandaloneSource && (
            <div
              className={`relative mt-auto flex flex-col bg-gradient-to-t from-black/90 via-black/55 to-transparent px-5 pb-5 pt-14 transition-opacity duration-200 sm:px-8 sm:pb-7 ${
                showControls ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
              }`}
            >
              <AnimatePresence>
                {activePopover && activePopover !== 'external' && (
                  <motion.div
                    initial={{ opacity: 0, y: 10, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.98 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                    onClick={(e) => e.stopPropagation()}
                    className="relative z-50 mb-3 ml-auto w-full max-w-sm rounded-2xl border border-white/10 bg-[#121215]/95 p-4 shadow-2xl backdrop-blur-xl"
                  >
                    {/* Popover: Legendas, Lista Múltipla, Upload Local & Sincronia */}
                    {activePopover === 'subtitles' && (
                      <div className="space-y-3.5">
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-white/60">
                              Legendas
                            </p>
                            <p className="mt-0.5 text-xs text-white/85">
                              {activeSubtitleOption
                                ? `${activeSubtitleOption.langTag} · ${activeSubtitleOption.label}`
                                : subtitle?.status === 'native-pt' || subtitle?.status === 'native'
                                  ? `${languageConfig.shortLabel} Nativa`
                                  : subtitle?.status === 'auto-translated'
                                    ? `${languageConfig.shortLabel} Traduzida Auto`
                                    : 'Nenhuma ativa'}
                            </p>
                          </div>

                          {effectiveSubtitleUrl && (
                            <button
                              type="button"
                              onClick={() => setSubtitlesEnabled((prev) => !prev)}
                              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                                subtitlesEnabled
                                  ? 'bg-white text-zinc-950'
                                  : 'border border-white/15 bg-white/5 text-white/80 hover:bg-white/10'
                              }`}
                            >
                              {subtitlesEnabled ? 'Ligada' : 'Desligada'}
                            </button>
                          )}
                        </div>

                        {/* Lista de legendas selecionáveis */}
                        {subtitleOptions.length > 0 && (
                          <div className="max-h-48 space-y-1 overflow-y-auto border-t border-white/10 pt-2.5 pr-0.5">
                            {subtitleOptions.map((opt) => {
                              const selected = opt.id === activeSubtitleId;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => handleSelectSubtitleOption(opt)}
                                  className={`flex w-full items-start justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                                    selected
                                      ? 'border-white/20 bg-white/12 text-white'
                                      : 'border-transparent text-white/75 hover:bg-white/[0.06] hover:text-white'
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5">
                                      <span className="shrink-0 rounded bg-white/15 px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-white">
                                        {opt.langTag}
                                      </span>
                                      <span className="truncate text-xs font-medium">
                                        {opt.label}
                                      </span>
                                    </div>
                                    <p className="mt-0.5 truncate text-[10px] text-white/50">
                                      {opt.releaseName}
                                    </p>
                                  </div>
                                  {selected && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* Upload de legenda própria (.srt / .vtt / .ass) */}
                        <div className="border-t border-white/10 pt-2.5">
                          <button
                            type="button"
                            onClick={() => subtitleFileInputRef.current?.click()}
                            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-white/12"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            <span>Carregar legenda (.srt / .vtt / .ass)</span>
                          </button>
                        </div>

                        {/* Tamanho da Legenda (P / M / G) */}
                        <div className="flex items-center justify-between border-t border-white/10 pt-2.5">
                          <span className="text-xs text-white/70">Tamanho</span>
                          <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] p-0.5">
                            {(
                              [
                                ['sm', 'P'],
                                ['md', 'M'],
                                ['lg', 'G'],
                              ] as const
                            ).map(([sizeKey, sizeLabel]) => (
                              <button
                                key={sizeKey}
                                type="button"
                                onClick={() => handleChangeSubtitleSize(sizeKey)}
                                className={`h-6 w-8 rounded-md text-xs font-semibold transition-colors ${
                                  subtitleSize === sizeKey
                                    ? 'bg-white text-zinc-950'
                                    : 'text-white/70 hover:text-white'
                                }`}
                              >
                                {sizeLabel}
                              </button>
                            ))}
                          </div>
                        </div>

                        {effectiveSubtitleUrl && (
                          <div className="border-t border-white/10 pt-3">
                            <div className="flex items-center justify-between text-xs text-white/70">
                              <span>Delay da Legenda</span>
                              <span className="font-mono tabular-nums text-white">
                                {subtitleOffset > 0
                                  ? `+${subtitleOffset.toFixed(1)}s`
                                  : `${subtitleOffset.toFixed(1)}s`}
                              </span>
                            </div>
                            <div className="mt-2 grid grid-cols-3 gap-2">
                              <button
                                type="button"
                                onClick={() => adjustSubtitleOffset(-0.5)}
                                className="rounded-lg border border-white/10 bg-white/5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/15 tabular-nums"
                              >
                                -0.5s
                              </button>
                              <button
                                type="button"
                                onClick={resetSubtitleOffset}
                                className="rounded-lg border border-white/10 bg-white/5 py-1.5 text-xs font-medium text-white/75 transition-colors hover:bg-white/15"
                              >
                                Reset
                              </button>
                              <button
                                type="button"
                                onClick={() => adjustSubtitleOffset(0.5)}
                                className="rounded-lg border border-white/10 bg-white/5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/15 tabular-nums"
                              >
                                +0.5s
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Popover: Áudio & Dublagem Neural PT-BR */}
                    {activePopover === 'audio' && (
                      <div className="space-y-3.5">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-white/60">
                            Faixas de Áudio
                          </p>

                          {audioTracks.length > 0 ? (
                            <div className="mt-2 space-y-1">
                              {audioTracks.map((track) => {
                                const selected = track.id === activeAudioTrack;
                                return (
                                  <button
                                    key={track.id}
                                    type="button"
                                    onClick={() => handleSelectAudioTrack(track.id)}
                                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                                      selected
                                        ? 'bg-white/12 text-white'
                                        : 'text-white/75 hover:bg-white/5 hover:text-white'
                                    }`}
                                  >
                                    <span className="truncate">
                                      {track.name}
                                      {track.lang ? ` (${track.lang})` : ''}
                                    </span>
                                    {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <p className="mt-1.5 text-xs text-white/60">
                              Faixa de áudio padrão do stream.
                            </p>
                          )}
                        </div>

                        {/* Controles de Dublagem Neural PT-BR */}
                        <div className="space-y-3 border-t border-white/10 pt-3">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <p className="text-xs font-medium text-white">
                                Dublagem IA (PT-BR)
                              </p>
                              <p className="text-[11px] text-white/55">
                                {!effectiveSubtitleUrl
                                  ? 'Requer legenda ativa'
                                  : hasNativePtBrAudio
                                    ? 'Áudio PT-BR nativo ativo'
                                    : 'Voz neural com pré-carregamento'}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={!effectiveSubtitleUrl || hasNativePtBrAudio}
                              onClick={() => setAiDubbingEnabled((prev) => !prev)}
                              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                                aiDubbingActive
                                  ? 'bg-white text-zinc-950'
                                  : 'border border-white/15 bg-white/5 text-white/80 hover:bg-white/10'
                              }`}
                            >
                              {aiDubbingActive ? 'Ativa' : 'Off'}
                            </button>
                          </div>

                          {aiDubbingActive && (
                            <>
                              {/* Seletor de Voz */}
                              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] p-1">
                                {(
                                  [
                                    ['female', languageConfig.ttsVoices.femaleLabel],
                                    ['male', languageConfig.ttsVoices.maleLabel],
                                  ] as const
                                ).map(([key, label]) => {
                                  const selected = dubVoice === key;
                                  return (
                                    <button
                                      key={key}
                                      type="button"
                                      onClick={() => setDubVoice(key)}
                                      className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
                                        selected
                                          ? 'bg-white text-zinc-950'
                                          : 'text-white/70 hover:text-white'
                                      }`}
                                    >
                                      {label}
                                    </button>
                                  );
                                })}
                              </div>

                              {/* Volume da Dublagem */}
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between text-[11px] text-white/65">
                                  <span>Volume da dublagem</span>
                                  <span className="font-mono tabular-nums text-white">
                                    {Math.round(dubVolume * 100)}%
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={0}
                                  max={1}
                                  step={0.05}
                                  value={dubVolume}
                                  onChange={(e) => setDubVolume(Number(e.target.value))}
                                  aria-label="Volume da dublagem"
                                  className="h-1 w-full cursor-pointer accent-white"
                                />
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Popover: Proporção de Tela (Aspect Ratio) */}
                    {activePopover === 'aspect' && (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-white/60">
                            Proporção de Tela
                          </p>
                          <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-white/70">
                            A
                          </kbd>
                        </div>
                        <div className="space-y-1">
                          {ASPECT_RATIO_OPTIONS.map((opt) => {
                            const selected = opt.id === aspectRatio;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  handleSelectAspectRatio(opt.id);
                                  setActivePopover(null);
                                }}
                                className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                                  selected
                                    ? 'bg-white/12 font-semibold text-white'
                                    : 'text-white/75 hover:bg-white/5 hover:text-white'
                                }`}
                              >
                                <span>{opt.label}</span>
                                {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Popover: Seletor Manual de Fontes */}
                    {activePopover === 'sources' && (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-white/60">
                            Fontes disponíveis
                          </p>
                          <span className="text-[11px] text-white/50 tabular-nums">
                            {streams.length}
                          </span>
                        </div>
                        <div className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
                          {streams.map((stream, idx) => {
                            const selected = idx === activeStreamIndex;
                            const containerLabel =
                              stream.containerTag ||
                              (stream.isBrowserFriendly ? 'MP4' : stream.codecHint === 'MKV/HEVC' ? 'MKV' : null);

                            return (
                              <button
                                key={stream.id}
                                type="button"
                                onClick={() => handleSelectSource(idx)}
                                className={`flex w-full items-start justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                                  selected
                                    ? 'border-white/20 bg-white/12 text-white'
                                    : 'border-transparent text-white/75 hover:bg-white/[0.06] hover:text-white'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold tabular-nums">
                                    <span className="text-white">
                                      {stream.resolution || stream.quality}
                                    </span>
                                    {stream.size && (
                                      <span className="font-normal text-white/70">
                                        · {stream.size}
                                      </span>
                                    )}
                                    {stream.seeders !== undefined && (
                                      <span className="font-normal text-white/70">
                                        · 👤 {stream.seeders}
                                      </span>
                                    )}
                                    {containerLabel && (
                                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-semibold text-white/90">
                                        {containerLabel}
                                      </span>
                                    )}
                                    {stream.audioTags?.slice(0, 2).map((tag) => (
                                      <span
                                        key={tag}
                                        className="rounded bg-white/15 px-1.5 py-0.5 text-[9px] font-semibold text-white"
                                      >
                                        {tag}
                                      </span>
                                    ))}
                                  </div>
                                  <p className="mt-1 truncate text-[11px] text-white/55">
                                    {stream.releaseTitle || stream.name}
                                  </p>
                                </div>
                                {selected && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Barra de Progresso Interativa (oculta em canais AO VIVO) */}
              {isLiveStream ? (
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-2 rounded-full border border-red-400/30 bg-red-500/15 px-3 py-1 text-[11px] font-semibold text-red-200">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-red-400" />
                    <span>Transmissão AO VIVO</span>
                    {request.directStreamGroup && (
                      <span className="text-white/60">· {request.directStreamGroup}</span>
                    )}
                  </div>
                  {(onPrevChannel || onNextChannel) && (
                    <span className="hidden text-[11px] text-white/55 sm:inline">
                      CH+ / CH- ou PageUp / PageDown para trocar de canal
                    </span>
                  )}
                </div>
              ) : (
                <div className="mb-3 flex items-center gap-3">
                  <span className="w-12 text-right font-mono text-xs text-white/80 tabular-nums">
                    {formatTime(displayTime)}
                  </span>

                  <div className="relative flex flex-1 items-center">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/20">
                      <div
                        className="h-full bg-white transition-[width] duration-100"
                        style={{ width: `${progressRatio}%` }}
                      />
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={effectiveDuration || 0}
                      step={1}
                      value={Math.min(displayTime, effectiveDuration || displayTime)}
                      onChange={(e) => handleSeekBarChange(Number(e.target.value))}
                      aria-label="Linha do tempo"
                      className="absolute inset-0 h-5 w-full cursor-pointer opacity-0"
                    />
                  </div>

                  <span className="w-12 font-mono text-xs text-white/60 tabular-nums">
                    {formatTime(effectiveDuration)}
                  </span>
                </div>
              )}

              {/* Linha de Botões */}
              <div className="flex items-center justify-between gap-3">
                {/* Esquerda: Play, (Canal Anterior / Próximo OU -10s / +10s), Volume */}
                <div className="flex items-center gap-1.5 sm:gap-2.5">
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-zinc-950 transition-transform hover:bg-zinc-200 active:scale-95 sm:h-10 sm:w-10"
                  >
                    {isPlaying ? (
                      <Pause className="h-4 w-4 fill-zinc-950" />
                    ) : (
                      <Play className="h-4 w-4 translate-x-[1px] fill-zinc-950" />
                    )}
                  </button>

                  {isLiveStream ? (
                    <>
                      {onPrevChannel && (
                        <button
                          type="button"
                          onClick={onPrevChannel}
                          aria-label="Canal anterior"
                          title="Canal anterior (ChannelDown / PageDown)"
                          className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 text-xs font-medium text-white transition-colors hover:bg-white/20"
                        >
                          <SkipBack className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Canal Anterior</span>
                        </button>
                      )}
                      {onNextChannel && (
                        <button
                          type="button"
                          onClick={onNextChannel}
                          aria-label="Próximo canal"
                          title="Próximo canal (ChannelUp / PageUp)"
                          className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 text-xs font-medium text-white transition-colors hover:bg-white/20"
                        >
                          <span className="hidden sm:inline">Próximo Canal</span>
                          <SkipForward className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => seekBy(-10)}
                        aria-label="Voltar 10 segundos"
                        title={isTouch ? 'Voltar 10s' : 'Voltar 10s (←)'}
                        className="flex h-11 w-11 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white sm:h-9 sm:w-9"
                      >
                        <RotateCcw className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => seekBy(10)}
                        aria-label="Avançar 10 segundos"
                        title={isTouch ? 'Avançar 10s' : 'Avançar 10s (→)'}
                        className="flex h-11 w-11 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white sm:h-9 sm:w-9"
                      >
                        <RotateCw className="h-4 w-4" />
                      </button>
                    </>
                  )}

                  {/* Volume */}
                  <div className="hidden items-center gap-2 sm:flex">
                    <button
                      type="button"
                      onClick={toggleMute}
                      aria-label={muted ? 'Ativar som' : 'Silenciar'}
                      className="flex h-9 w-9 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white"
                    >
                      {muted || volume === 0 ? (
                        <VolumeX className="h-4 w-4" />
                      ) : (
                        <Volume2 className="h-4 w-4" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={muted ? 0 : volume}
                      onChange={(e) => handleVolumeChange(Number(e.target.value))}
                      aria-label="Volume"
                      className="h-1 w-20 cursor-pointer accent-white"
                    />
                  </div>
                </div>

                {/* Direita: Fontes, Áudio, Legendas, Tela cheia */}
                <div className="flex items-center gap-1 sm:gap-1.5">
                  {!isDirectStream && (
                    <button
                      type="button"
                      onClick={() =>
                        setActivePopover((prev) => (prev === 'sources' ? null : 'sources'))
                      }
                      aria-label="Selecionar fonte"
                      title="Fontes"
                      className={`flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium transition-colors ${
                        activePopover === 'sources'
                          ? 'bg-white text-zinc-950'
                          : 'text-white/80 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Server className="h-4 w-4" />
                      <span className="hidden md:inline">Fontes</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      setActivePopover((prev) => (prev === 'audio' ? null : 'audio'))
                    }
                    aria-label="Áudio e Dublagem"
                    title="Áudio"
                    className={`flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium transition-colors ${
                      activePopover === 'audio'
                        ? 'bg-white text-zinc-950'
                        : aiDubbingActive
                          ? 'bg-white/15 text-white hover:bg-white/20'
                          : 'text-white/80 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Volume2 className="h-4 w-4" />
                    <span className="hidden md:inline">Áudio</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setActivePopover((prev) => (prev === 'subtitles' ? null : 'subtitles'))
                    }
                    aria-label="Legendas e sincronia"
                    title="Legendas"
                    className={`flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-medium transition-colors sm:h-9 sm:min-h-0 sm:min-w-0 ${
                      activePopover === 'subtitles'
                        ? 'bg-white text-zinc-950'
                        : subtitlesEnabled && effectiveSubtitleUrl
                          ? 'bg-white/15 text-white hover:bg-white/20'
                          : 'text-white/80 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Subtitles className="h-4 w-4" />
                    <span className="hidden md:inline">Legendas</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setActivePopover((prev) => (prev === 'aspect' ? null : 'aspect'))
                    }
                    aria-label="Proporção de tela"
                    title={isTouch ? 'Proporção de tela' : 'Proporção de tela (A)'}
                    className={`flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-medium transition-colors sm:h-9 sm:min-h-0 sm:min-w-0 ${
                      activePopover === 'aspect'
                        ? 'bg-white text-zinc-950'
                        : aspectRatio !== 'original'
                          ? 'bg-white/15 text-white hover:bg-white/20'
                          : 'text-white/80 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Ratio className="h-4 w-4" />
                    <span className="hidden lg:inline">
                      {ASPECT_RATIO_OPTIONS.find((o) => o.id === aspectRatio)?.short ?? 'Proporção'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
                    title={isTouch ? 'Tela cheia' : 'Tela cheia (F)'}
                    className="flex h-11 w-11 items-center justify-center rounded-xl text-white/80 transition-colors hover:bg-white/10 hover:text-white sm:h-9 sm:w-9"
                  >
                    {isFullscreen ? (
                      <Minimize className="h-4 w-4" />
                    ) : (
                      <Maximize className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>
            )}
        </div>
      )}

      {/* Barra fixa inferior otimizada para controle remoto D-Pad (Modo TV: Fire TV Stick / Android TV) */}
      {tvModeActive && (
        <div
          role="toolbar"
          aria-label="Controles do controle remoto"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-white/15 bg-[#09090B] px-4 py-2.5 pb-[calc(var(--safe-bottom,0px)+10px)]"
        >
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-2">
            {isLiveStream ? (
              onPrevChannel && (
                <button
                  type="button"
                  onClick={onPrevChannel}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-white/15 bg-[#18181B] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/15"
                >
                  <SkipBack className="h-4 w-4" />
                  <span>Canal Anterior</span>
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (playerMode === 'embed') {
                    window.PlayHubAndroid?.tapWebView?.(0.13, 0.93);
                    showOsd('-15s');
                  } else {
                    seekBy(-15);
                    scheduleControlsHide();
                  }
                }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-white/15 bg-[#18181B] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/15"
              >
                <RotateCcw className="h-4 w-4" />
                <span>◀◀ -15s</span>
              </button>
            )}

            <button
              ref={tvPlayButtonRef}
              type="button"
              data-tv-autofocus="true"
              onClick={() => {
                if (playerMode === 'embed') {
                  window.PlayHubAndroid?.tapWebView?.(0.5, 0.5);
                  showOsd('Play / Pause');
                } else {
                  togglePlay();
                  scheduleControlsHide();
                }
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-5 text-xs font-bold text-zinc-950 transition-colors hover:bg-zinc-200"
            >
              {playerMode === 'native' && isPlaying ? (
                <>
                  <Pause className="h-4 w-4 fill-zinc-950" />
                  <span>⏸ Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-zinc-950" />
                  <span>▶ Play / ⏸ Pause</span>
                </>
              )}
            </button>

            {isLiveStream ? (
              onNextChannel && (
                <button
                  type="button"
                  onClick={onNextChannel}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-white/15 bg-[#18181B] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/15"
                >
                  <span>Próximo Canal</span>
                  <SkipForward className="h-4 w-4" />
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (playerMode === 'embed') {
                    window.PlayHubAndroid?.tapWebView?.(0.19, 0.93);
                    showOsd('+15s');
                  } else {
                    seekBy(15);
                    scheduleControlsHide();
                  }
                }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-white/15 bg-[#18181B] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/15"
              >
                <RotateCw className="h-4 w-4" />
                <span>▶▶ +15s</span>
              </button>
            )}

            {!isDirectStream && (
              <button
                type="button"
                onClick={() => handleSwitchMode(playerMode === 'embed' ? 'native' : 'embed')}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-white/15 bg-[#18181B] px-3.5 text-xs font-medium text-white transition-colors hover:bg-white/15"
              >
                <Server className="h-4 w-4" />
                <span>{playerMode === 'embed' ? 'Ir p/ Nativo' : 'Ir p/ Embed'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (isAndroid() && !hasExternalVideoPlayer()) {
                  showOsd(
                    runningOnAmazonFire
                      ? 'Abrindo VLC na Amazon Appstore...'
                      : 'Abrindo VLC na Play Store...'
                  );
                  void openVlcStore();
                  return;
                }
                if (directHttpExternalUrl) {
                  void handleOpenExternalPlayer();
                } else if (externalStreamUrl) {
                  void openExternalVideoUrl(externalStreamUrl, request.title);
                } else {
                  showOsd('Selecione uma fonte no Player Nativo para enviar ao VLC');
                  handleSwitchMode('native');
                }
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-white/15 bg-[#18181B] px-3.5 text-xs font-medium text-white transition-colors hover:bg-white/15"
            >
              <ExternalLink className="h-4 w-4" />
              <span>VLC / Externo</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (playerMode === 'embed') {
                  window.PlayHubAndroid?.tapWebView?.(0.94, 0.93);
                  showOsd('Tela cheia');
                } else {
                  toggleFullscreen();
                }
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-white/15 bg-[#18181B] px-3.5 text-xs font-medium text-white transition-colors hover:bg-white/15"
            >
              <Maximize className="h-4 w-4" />
              <span>Tela Cheia</span>
            </button>

            <button
              type="button"
              onClick={handleClose}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-white/15 bg-[#18181B] px-3.5 text-xs font-medium text-white/90 transition-colors hover:bg-white/15"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Voltar</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
