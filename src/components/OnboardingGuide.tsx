import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Plus,
  Puzzle,
  ShieldCheck,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
import { fetchAddonDirectory, type DirectoryAddon } from '../services/playerApi';
import { isIOS } from '../services/platform';
import {
  normalizeAddonUrl,
  validateStremioAddonManifest,
  type AddonEntry,
} from '../services/storage';
import { getTmdbKeySource, validateTmdbKey } from '../services/tmdb';
import { openExternalUrl } from '../utils/externalLink';
import { PlayHubLogo } from './PlayHubLogo';

interface OnboardingGuideProps {
  open: boolean;
  onClose: () => void;
  tmdbApiKey: string;
  onSaveTmdbKey: (key: string) => void;
  addons?: AddonEntry[];
  onInstallDirectoryAddon?: (url: string, name?: string) => void;
}

const TOTAL_STEPS = 3;
const ADGUARD_DNS_HOST = 'dns.adguard-dns.com';

const STEP_META = [
  { label: 'Catálogo TMDB', icon: KeyRound },
  { label: 'Add-ons Stremio', icon: Puzzle },
  { label: 'AdGuard DNS', icon: ShieldCheck },
];

const stepVariants = {
  enter: (direction: number) => ({
    x: direction > 0 ? 32 : -32,
    opacity: 0,
  }),
  center: {
    x: 0,
    opacity: 1,
  },
  exit: (direction: number) => ({
    x: direction > 0 ? -32 : 32,
    opacity: 0,
  }),
};

export function OnboardingGuide({
  open,
  onClose,
  tmdbApiKey,
  onSaveTmdbKey,
  addons = [],
  onInstallDirectoryAddon,
}: OnboardingGuideProps) {
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);

  // Etapa 1: TMDB
  const [keyInput, setKeyInput] = useState(tmdbApiKey);
  const [showKey, setShowKey] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [keyStatus, setKeyStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [keyError, setKeyError] = useState<string | null>(null);

  // Etapa 2: Add-ons Stremio com validação real
  const [directoryAddons, setDirectoryAddons] = useState<DirectoryAddon[]>([]);
  const [addonInput, setAddonInput] = useState('');
  const [validatingAddonUrl, setValidatingAddonUrl] = useState<string | null>(null);
  const [addonFeedback, setAddonFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Etapa 3: AdGuard DNS
  const [copiedDns, setCopiedDns] = useState(false);
  const [dnsPlatformTab, setDnsPlatformTab] = useState<'android' | 'ios' | 'tv' | 'windows'>(() =>
    isIOS() ? 'ios' : 'android'
  );

  const keySource = getTmdbKeySource();
  const hasTmdbReady = keySource !== 'none' || keyStatus === 'success';

  const installedUrls = useMemo(() => {
    const set = new Set<string>();
    for (const a of addons) {
      const norm = normalizeAddonUrl(a.url);
      if (norm) set.add(norm.manifestUrl);
      set.add(a.url.trim());
    }
    return set;
  }, [addons]);

  const streamDirectoryAddons = useMemo(
    () =>
      directoryAddons.filter(
        (a) => !a.resources || a.resources.length === 0 || a.resources.includes('stream')
      ),
    [directoryAddons]
  );

  useEffect(() => {
    if (!open) return;
    setKeyInput(tmdbApiKey);
    void fetchAddonDirectory().then((list) => setDirectoryAddons(list));
  }, [open, tmdbApiKey]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const goToStep = (next: number) => {
    if (next < 0 || next >= TOTAL_STEPS) return;
    setDirection(next > step ? 1 : -1);
    setStep(next);
  };

  const handleValidateAndSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = keyInput.trim().replace(/^Bearer\s+/i, '');
    if (!cleaned || testingKey) return;
    setTestingKey(true);
    setKeyStatus('idle');
    setKeyError(null);
    try {
      const result = await validateTmdbKey(cleaned);
      if (result.ok) {
        setKeyInput(cleaned);
        onSaveTmdbKey(cleaned);
        setKeyStatus('success');
        setKeyError(null);
      } else {
        setKeyStatus('error');
        setKeyError(result.error || 'Chave inválida ou sem acesso ao TMDB.');
      }
    } catch (err) {
      setKeyStatus('error');
      setKeyError(
        err instanceof Error ? err.message : 'Erro inesperado ao validar a chave TMDB.'
      );
    } finally {
      setTestingKey(false);
    }
  };

  const handleValidateAndInstallAddon = async (rawUrl: string, fallbackName?: string) => {
    const trimmed = rawUrl.trim();
    if (!trimmed || validatingAddonUrl) return;
    setValidatingAddonUrl(trimmed);
    setAddonFeedback(null);

    try {
      const result = await validateStremioAddonManifest(trimmed, true);
      if (!result.ok || !result.manifestUrl) {
        setAddonFeedback({
          type: 'error',
          message:
            result.error ||
            'Não foi possível validar o manifest.json deste add-on. Verifique se o link está online.',
        });
        return;
      }

      const finalName = result.name || fallbackName;
      onInstallDirectoryAddon?.(result.manifestUrl, finalName);
      setAddonInput('');
      setAddonFeedback({
        type: 'success',
        message: `✓ ${finalName || 'Add-on'} verificado e pronto para reproduzir!`,
      });
    } catch (err) {
      setAddonFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Erro inesperado ao validar o manifest.json do add-on.',
      });
    } finally {
      setValidatingAddonUrl(null);
    }
  };

  const handleCopyDns = async () => {
    try {
      await navigator.clipboard.writeText(ADGUARD_DNS_HOST);
      setCopiedDns(true);
      window.setTimeout(() => setCopiedDns(false), 2400);
    } catch {
      setCopiedDns(false);
    }
  };

  const progressPct = ((step + 1) / TOTAL_STEPS) * 100;

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 pt-[calc(var(--safe-top)+12px)] pb-[calc(var(--safe-bottom)+12px)] sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Assistente de configuração do PlayHub"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-[var(--ph-backdrop-overlay)] backdrop-blur-md"
          />

          {/* Card Editorial */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-[var(--ph-border)] bg-[var(--ph-surface)] shadow-2xl"
          >
            {/* Barra de progresso gradiente no topo */}
            <div className="h-1.5 w-full bg-[var(--ph-surface-2)]">
              <motion.div
                className="h-full bg-gradient-to-r from-violet-500 via-fuchsia-500 to-emerald-400"
                initial={false}
                animate={{ width: `${progressPct}%` }}
                transition={{ type: 'spring', stiffness: 320, damping: 30 }}
              />
            </div>

            {/* Cabeçalho com indicador visual das 3 etapas */}
            <div className="border-b border-[var(--ph-border)] px-5 py-4 sm:px-6">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <PlayHubLogo size={30} showWordmark={false} />
                  <div>
                    <p className="text-sm font-semibold tracking-tight text-[var(--ph-text)]">
                      Configuração Guiada do PlayHub
                    </p>
                    <p className="text-[11px] text-[var(--ph-text-muted)] tabular-nums">
                      Etapa {step + 1} de {TOTAL_STEPS} · 1 minuto para deixar tudo pronto
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Fechar tutorial"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--ph-border)] bg-[var(--ph-surface-2)] text-[var(--ph-text-muted)] transition-colors hover:text-[var(--ph-text)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Stepper clicável */}
              <div className="mt-3.5 grid grid-cols-3 gap-2">
                {STEP_META.map((meta, idx) => {
                  const Icon = meta.icon;
                  const isCurrent = step === idx;
                  const isCompleted =
                    (idx === 0 && hasTmdbReady) || (idx === 1 && addons.length > 0);
                  return (
                    <button
                      key={meta.label}
                      type="button"
                      onClick={() => goToStep(idx)}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-semibold transition-all ${
                        isCurrent
                          ? 'border-fuchsia-400/50 bg-fuchsia-500/15 text-[var(--ph-text)] shadow-sm'
                          : isCompleted
                            ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                            : 'border-[var(--ph-border)] bg-[var(--ph-surface-2)]/70 text-[var(--ph-text-muted)] hover:text-[var(--ph-text)]'
                      }`}
                    >
                      {isCompleted ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span className="truncate">{meta.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Conteúdo animado das 3 etapas */}
            <div className="relative flex-1 overflow-y-auto px-5 py-5 sm:px-7 sm:py-6">
              <AnimatePresence mode="wait" custom={direction}>
                {/* ETAPA 1 — Chave API TMDB */}
                {step === 0 && (
                  <motion.div
                    key="step-0"
                    custom={direction}
                    variants={stepVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className="space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-violet-400/30 bg-violet-500/15 text-violet-300">
                          <KeyRound className="h-5 w-5" />
                        </span>
                        <div>
                          <h2 className="text-base font-semibold tracking-tight text-[var(--ph-text)] sm:text-lg">
                            1. Conectar Catálogo (TMDB)
                          </h2>
                          <p className="text-xs text-[var(--ph-text-muted)]">
                            Carrega capas, sinopses, notas, Animes, Kids e Plataformas.
                          </p>
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                          hasTmdbReady
                            ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                            : 'border-amber-500/35 bg-amber-500/15 text-amber-200'
                        }`}
                      >
                        {hasTmdbReady && <Check className="h-3 w-3" />}
                        {keySource === 'config'
                          ? 'Ativa'
                          : keySource === 'env'
                            ? 'Ativa (.env)'
                            : keyStatus === 'success'
                              ? 'Verificada'
                              : 'Pendente'}
                      </span>
                    </div>

                    <ol className="space-y-1.5 rounded-2xl border border-[var(--ph-border)] bg-[var(--ph-surface-2)] p-4 text-xs leading-relaxed text-[var(--ph-text-muted)]">
                      <li>
                        <strong className="text-[var(--ph-text)]">1.</strong> Crie uma conta gratuita no TMDB e abra{' '}
                        <span className="text-[var(--ph-text)]">Configurações → API</span>.
                      </li>
                      <li>
                        <strong className="text-[var(--ph-text)]">2.</strong> Copie a{' '}
                        <span className="text-[var(--ph-text)]">Chave da API (v3)</span> ou o{' '}
                        <span className="text-[var(--ph-text)]">Token de Leitura (v4)</span>.
                      </li>
                      <li>
                        <strong className="text-[var(--ph-text)]">3.</strong> Cole abaixo e clique em{' '}
                        <span className="text-[var(--ph-text)]">Testar e Salvar</span>.
                      </li>
                    </ol>

                    <a
                      href="https://www.themoviedb.org/settings/api"
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => {
                        e.preventDefault();
                        void openExternalUrl('https://www.themoviedb.org/settings/api');
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-300 underline-offset-4 hover:underline"
                    >
                      <span>Abrir página gratuita de API do TMDB</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>

                    <form onSubmit={handleValidateAndSaveKey} className="space-y-2.5 pt-1">
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <div className="relative flex-1">
                          <input
                            type={showKey ? 'text' : 'password'}
                            value={keyInput}
                            onChange={(e) => {
                              setKeyInput(e.target.value);
                              if (keyStatus !== 'idle') setKeyStatus('idle');
                              if (keyError) setKeyError(null);
                            }}
                            placeholder="Cole sua API Key v3 ou Token Bearer v4"
                            className="h-11 w-full rounded-xl border border-[var(--ph-border)] bg-[var(--ph-surface-2)] pl-3.5 pr-9 font-mono text-xs text-[var(--ph-text)] placeholder-[var(--ph-text-muted)] outline-none focus:border-violet-400/60"
                          />
                          <button
                            type="button"
                            onClick={() => setShowKey((prev) => !prev)}
                            aria-label={showKey ? 'Ocultar chave' : 'Mostrar chave'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--ph-text-muted)] hover:text-[var(--ph-text)]"
                          >
                            {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>

                        <button
                          type="submit"
                          disabled={testingKey || !keyInput.trim()}
                          className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[var(--ph-btn-primary-bg)] px-5 text-xs font-semibold text-[var(--ph-btn-primary-fg)] transition-colors hover:bg-[var(--ph-btn-primary-hover)] disabled:opacity-50"
                        >
                          {testingKey ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                          <span>{testingKey ? 'Testando...' : 'Testar e Salvar'}</span>
                        </button>
                      </div>

                      {keyStatus === 'success' && (
                        <motion.div
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 py-2.5 text-xs font-semibold text-emerald-200"
                        >
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                          <span>Chave TMDB validada e salva! O catálogo foi ativado.</span>
                        </motion.div>
                      )}
                      {keyStatus === 'error' && (
                        <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                          <span>
                            {keyError ||
                              'Chave inválida ou sem acesso ao TMDB. Verifique e tente novamente.'}
                          </span>
                        </div>
                      )}
                    </form>
                  </motion.div>
                )}

                {/* ETAPA 2 — Add-ons Stremio com Validação Real */}
                {step === 1 && (
                  <motion.div
                    key="step-1"
                    custom={direction}
                    variants={stepVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className="space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-fuchsia-400/35 bg-fuchsia-500/15 text-fuchsia-300">
                          <Puzzle className="h-5 w-5" />
                        </span>
                        <div>
                          <h2 className="text-base font-semibold tracking-tight text-[var(--ph-text)] sm:text-lg">
                            2. Ativar Add-ons Stremio (Fontes de Vídeo)
                          </h2>
                          <p className="text-xs text-[var(--ph-text-muted)]">
                            Validação real do <span className="font-mono">manifest.json</span> com suporte a <span className="font-mono">stream</span>.
                          </p>
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold tabular-nums ${
                          addons.length > 0
                            ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                            : 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                        }`}
                      >
                        {addons.length > 0 ? `${addons.length} ativo(s)` : 'Nenhum ativo'}
                      </span>
                    </div>

                    {/* Alerta chamativo crucial */}
                    <div className="rounded-2xl border border-amber-400/35 bg-gradient-to-r from-amber-500/15 via-fuchsia-500/10 to-violet-500/15 p-3.5 text-xs leading-relaxed text-amber-100">
                      <div className="flex items-start gap-2.5">
                        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                        <p>
                          <strong className="text-white">Importante:</strong> sem pelo menos{' '}
                          <strong>1 add-on ativo</strong>, o PlayHub mostra apenas o catálogo de capas e sinopses e não encontra fontes de vídeo no Player Nativo. Instale abaixo com 1 clique ou cole sua URL:
                        </p>
                      </div>
                    </div>

                    {/* Feedback em tempo real da validação */}
                    <AnimatePresence mode="wait">
                      {addonFeedback && (
                        <motion.div
                          key={addonFeedback.message}
                          initial={{ opacity: 0, y: -4, scale: 0.98 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -4 }}
                          className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                            addonFeedback.type === 'success'
                              ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                              : 'border-red-500/35 bg-red-500/15 text-red-200'
                          }`}
                        >
                          {addonFeedback.type === 'success' ? (
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                          ) : (
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                          )}
                          <span>{addonFeedback.message}</span>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Instalação em 1 clique da lista comunitária com validação real */}
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ph-text-muted)]">
                        Instalar em 1 clique (validados em tempo real)
                      </p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {streamDirectoryAddons.slice(0, 4).map((item) => {
                          const norm = normalizeAddonUrl(item.transportUrl);
                          const isInstalled = Boolean(
                            installedUrls.has(item.transportUrl) ||
                              (norm && installedUrls.has(norm.manifestUrl))
                          );
                          const isTesting = validatingAddonUrl === item.transportUrl;
                          return (
                            <div
                              key={item.transportUrl}
                              className={`flex items-center justify-between gap-2.5 rounded-xl border p-3 transition-colors ${
                                isInstalled
                                  ? 'border-emerald-500/35 bg-emerald-500/10'
                                  : 'border-[var(--ph-border)] bg-[var(--ph-surface-2)]'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-[var(--ph-text)]">
                                  {item.name}
                                </p>
                                <p className="mt-0.5 line-clamp-1 text-[11px] text-[var(--ph-text-muted)]">
                                  {item.description}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={isInstalled || Boolean(validatingAddonUrl)}
                                onClick={() =>
                                  void handleValidateAndInstallAddon(item.transportUrl, item.name)
                                }
                                className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold transition-colors ${
                                  isInstalled
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-[var(--ph-btn-primary-bg)] text-[var(--ph-btn-primary-fg)] hover:bg-[var(--ph-btn-primary-hover)] disabled:opacity-50'
                                }`}
                              >
                                {isTesting ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : isInstalled ? (
                                  <Check className="h-3.5 w-3.5" />
                                ) : (
                                  <Plus className="h-3.5 w-3.5" />
                                )}
                                <span>
                                  {isTesting ? 'Testando' : isInstalled ? 'Ativo' : 'Instalar'}
                                </span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Colar URL manual */}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleValidateAndInstallAddon(addonInput);
                      }}
                      className="space-y-1.5 pt-1"
                    >
                      <label className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ph-text-muted)]">
                        Ou cole a URL de qualquer add-on Stremio
                      </label>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          type="text"
                          value={addonInput}
                          onChange={(e) => {
                            setAddonInput(e.target.value);
                            if (addonFeedback) setAddonFeedback(null);
                          }}
                          placeholder="stremio://... ou https://.../manifest.json"
                          className="h-10 flex-1 rounded-xl border border-[var(--ph-border)] bg-[var(--ph-surface-2)] px-3.5 font-mono text-xs text-[var(--ph-text)] placeholder-[var(--ph-text-muted)] outline-none focus:border-fuchsia-400/60"
                        />
                        <button
                          type="submit"
                          disabled={!addonInput.trim() || Boolean(validatingAddonUrl)}
                          className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 text-xs font-semibold text-white transition-all hover:brightness-110 disabled:opacity-50"
                        >
                          {validatingAddonUrl === addonInput.trim() ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                          <span>Validar e Instalar</span>
                        </button>
                      </div>
                    </form>
                  </motion.div>
                )}

                {/* ETAPA 3 — AdGuard DNS (Zero Anúncios em qualquer player/aparelho) */}
                {step === 2 && (
                  <motion.div
                    key="step-2"
                    custom={direction}
                    variants={stepVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className="space-y-4"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-400/35 bg-emerald-500/15 text-emerald-300">
                        <ShieldCheck className="h-5 w-5" />
                      </span>
                      <div>
                        <h2 className="text-base font-semibold tracking-tight text-[var(--ph-text)] sm:text-lg">
                          3. Zero Anúncios com AdGuard DNS
                        </h2>
                        <p className="text-xs text-[var(--ph-text-muted)]">
                          Proteção no nível da rede para Embeds, players externos e TVs.
                        </p>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs leading-relaxed text-emerald-100">
                      O PlayHub já filtra domínios de anúncios e pop-ups automaticamente por dentro. Ativar o{' '}
                      <strong className="text-white">AdGuard DNS</strong> no sistema do aparelho garante{' '}
                      <strong>zero anúncios</strong> também em qualquer player externo ou navegador.
                    </div>

                    {/* Botão grande para copiar dns.adguard-dns.com */}
                    <button
                      type="button"
                      onClick={() => void handleCopyDns()}
                      className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left transition-all active:scale-[0.99] ${
                        copiedDns
                          ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100'
                          : 'border-emerald-400/35 bg-[var(--ph-surface-2)] text-[var(--ph-text)] hover:border-emerald-400/60 hover:bg-emerald-500/10'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-300">
                          Servidor DNS Privado Gratuito
                        </p>
                        <p className="mt-0.5 truncate font-mono text-sm font-bold text-white sm:text-base">
                          {ADGUARD_DNS_HOST}
                        </p>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
                          copiedDns
                            ? 'bg-emerald-400 text-zinc-950'
                            : 'bg-white text-zinc-950'
                        }`}
                      >
                        {copiedDns ? (
                          <>
                            <Check className="h-4 w-4" />
                            <span>Copiado!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-4 w-4" />
                            <span>Copiar</span>
                          </>
                        )}
                      </span>
                    </button>

                    {/* Instruções rápidas por plataforma */}
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[var(--ph-border)] bg-[var(--ph-surface-2)] p-1">
                        {(
                          [
                            ['android', 'Android'],
                            ['ios', 'iPhone / iPad'],
                            ['tv', 'Android TV / Fire TV'],
                            ['windows', 'Windows'],
                          ] as const
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setDnsPlatformTab(id)}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                              dnsPlatformTab === id
                                ? 'bg-[var(--ph-btn-primary-bg)] text-[var(--ph-btn-primary-fg)]'
                                : 'text-[var(--ph-text-muted)] hover:text-[var(--ph-text)]'
                            }`}
                          >
                            {id === 'tv' && <Tv className="h-3.5 w-3.5" />}
                            <span>{label}</span>
                          </button>
                        ))}
                      </div>

                      <div className="rounded-2xl border border-[var(--ph-border)] bg-[var(--ph-surface-2)] p-4 text-xs leading-relaxed text-[var(--ph-text-muted)]">
                        {dnsPlatformTab === 'android' && (
                          <ol className="space-y-1.5">
                            <li>
                              <strong className="text-[var(--ph-text)]">1.</strong> Abra{' '}
                              <span className="text-[var(--ph-text)]">Configurações → Rede e Internet → DNS Privado</span>.
                            </li>
                            <li>
                              <strong className="text-[var(--ph-text)]">2.</strong> Selecione{' '}
                              <span className="text-[var(--ph-text)]">Nome do host do provedor de DNS privado</span>.
                            </li>
                            <li>
                              <strong className="text-[var(--ph-text)]">3.</strong> Cole{' '}
                              <span className="font-mono text-emerald-300">dns.adguard-dns.com</span> e toque em Salvar.
                            </li>
                          </ol>
                        )}
                        {dnsPlatformTab === 'ios' && (
                          <ol className="space-y-1.5">
                            <li>
                              <strong className="text-[var(--ph-text)]">1.</strong> No iPhone/iPad, abra{' '}
                              <span className="text-[var(--ph-text)]">Ajustes → Wi-Fi</span> e toque no{' '}
                              <span className="text-[var(--ph-text)]">(i)</span> da sua rede →{' '}
                              <span className="text-[var(--ph-text)]">Configurar DNS → Manual</span>.
                            </li>
                            <li>
                              <strong className="text-[var(--ph-text)]">2.</strong> Adicione os servidores{' '}
                              <span className="font-mono text-emerald-300">94.140.14.14</span> e{' '}
                              <span className="font-mono text-emerald-300">94.140.15.15</span> (ou instale o perfil DNS gratuito da AdGuard para funcionar também no 4G/5G).
                            </li>
                            <li>
                              <strong className="text-[var(--ph-text)]">3.</strong> Dica PWA: no Safari, toque em{' '}
                              <span className="text-[var(--ph-text)]">Compartilhar → Adicionar à Tela de Início</span> para abrir o PlayHub como app nativo!
                            </li>
                          </ol>
                        )}
                        {dnsPlatformTab === 'tv' && (
                          <ol className="space-y-1.5">
                            <li>
                              <strong className="text-[var(--ph-text)]">1.</strong> Vá em{' '}
                              <span className="text-[var(--ph-text)]">Configurações → Rede (Wi-Fi) → Configurações de IP → Estático</span>.
                            </li>
                            <li>
                              <strong className="text-[var(--ph-text)]">2.</strong> Defina{' '}
                              <span className="font-mono text-emerald-300">DNS 1: 94.140.14.14</span> e{' '}
                              <span className="font-mono text-emerald-300">DNS 2: 94.140.15.15</span>.
                            </li>
                            <li>
                              <strong className="text-[var(--ph-text)]">3.</strong> Dica: no Fire TV e Android TV, navegue por todo o PlayHub usando as setas do controle remoto (D-Pad).
                            </li>
                          </ol>
                        )}
                        {dnsPlatformTab === 'windows' && (
                          <ol className="space-y-1.5">
                            <li>
                              <strong className="text-[var(--ph-text)]">1.</strong> No Windows, o PlayHub já ativa AdGuard DNS-over-HTTPS automaticamente no player interno.
                            </li>
                            <li>
                              <strong className="text-[var(--ph-text)]">2.</strong> Para proteger todo o PC: abra{' '}
                              <span className="text-[var(--ph-text)]">Configurações → Rede e Internet → Wi-Fi/Ethernet → Atribuição de servidor DNS → Editar</span>.
                            </li>
                            <li>
                              <strong className="text-[var(--ph-text)]">3.</strong> Use IPv4{' '}
                              <span className="font-mono text-emerald-300">94.140.14.14</span> com DNS sobre HTTPS em{' '}
                              <span className="font-mono text-emerald-300">https://dns.adguard-dns.com/dns-query</span>.
                            </li>
                          </ol>
                        )}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Rodapé de navegação */}
            <div className="flex items-center justify-between border-t border-[var(--ph-border)] bg-[var(--ph-surface-2)]/60 px-5 py-4 sm:px-6">
              <button
                type="button"
                onClick={() => (step === 0 ? onClose() : goToStep(step - 1))}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[var(--ph-border)] bg-[var(--ph-surface)] px-4 text-xs font-medium text-[var(--ph-text-muted)] transition-colors hover:text-[var(--ph-text)]"
              >
                {step > 0 && <ArrowLeft className="h-3.5 w-3.5" />}
                <span>{step === 0 ? 'Pular por agora' : 'Voltar'}</span>
              </button>

              {step < TOTAL_STEPS - 1 ? (
                <button
                  type="button"
                  onClick={() => goToStep(step + 1)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--ph-btn-primary-bg)] px-5 text-xs font-semibold text-[var(--ph-btn-primary-fg)] transition-colors hover:bg-[var(--ph-btn-primary-hover)]"
                >
                  <span>Próximo</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-400 px-5 text-xs font-bold text-zinc-950 transition-all hover:brightness-105"
                >
                  <Check className="h-4 w-4" />
                  <span>Começar a assistir</span>
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
