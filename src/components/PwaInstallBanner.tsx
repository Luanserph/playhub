import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { isIOS, isTauriRuntime } from '../services/platform';
import { PlayHubLogo } from './PlayHubLogo';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface PwaInstallBannerProps {
  hidden?: boolean;
  forceOpen?: boolean;
  onCloseForceOpen?: () => void;
}

const DISMISS_STORAGE_KEY = 'playhub_pwa_install_dismissed';

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const standaloneMedia = window.matchMedia?.('(display-mode: standalone)')?.matches ?? false;
  const iosStandalone =
    typeof navigator !== 'undefined' &&
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return standaloneMedia || iosStandalone;
}

export function PwaInstallBanner({
  hidden = false,
  forceOpen = false,
  onCloseForceOpen,
}: PwaInstallBannerProps) {
  const [installed, setInstalled] = useState<boolean>(() => isStandalonePwa());
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(DISMISS_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [readyToShow, setReadyToShow] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);

  const runningInTauri = isTauriRuntime();
  const runningOnIos = isIOS();

  useEffect(() => {
    if (runningInTauri || installed) return;

    const timer = window.setTimeout(() => setReadyToShow(true), 2200);

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
      setJustInstalled(true);
      setGuideOpen(false);
      onCloseForceOpen?.();
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [installed, onCloseForceOpen, runningInTauri]);

  useEffect(() => {
    if (forceOpen) {
      setGuideOpen(true);
    }
  }, [forceOpen]);

  if (runningInTauri || installed) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, '1');
    } catch {
      // ignora
    }
  };

  const handleCloseGuide = () => {
    setGuideOpen(false);
    onCloseForceOpen?.();
  };

  const handleTriggerNativeInstall = async () => {
    if (!deferredPrompt || installing) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setJustInstalled(true);
        setDeferredPrompt(null);
        setGuideOpen(false);
        onCloseForceOpen?.();
      }
    } catch {
      // ignora cancelamento
    } finally {
      setInstalling(false);
    }
  };

  const canShowAutoBanner =
    !hidden && !dismissed && readyToShow && !guideOpen && (runningOnIos || Boolean(deferredPrompt));

  return (
    <>
      {/* Banner discreto flutuante */}
      <AnimatePresence>
        {canShowAutoBanner && (
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.98 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            role="region"
            aria-label="Instalar PlayHub como aplicativo"
            className="fixed bottom-24 left-4 right-4 z-40 mx-auto max-w-md rounded-2xl border border-white/15 bg-[#121215]/95 p-3.5 shadow-2xl backdrop-blur-xl md:bottom-5 md:left-auto md:right-5 md:mx-0 md:w-[360px]"
          >
            <div className="flex items-start gap-3">
              <div className="mt-0.5 shrink-0">
                <PlayHubLogo size={34} showWordmark={false} />
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-white">
                  {runningOnIos
                    ? 'Instalar PlayHub no iPhone / iPad'
                    : 'Instalar aplicativo PlayHub'}
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-400">
                  {runningOnIos
                    ? 'Adicione à Tela de Início pelo Safari para abrir em tela cheia sem barra de endereço.'
                    : 'Acesso instantâneo em tela cheia direto da sua tela inicial ou área de trabalho.'}
                </p>

                <div className="mt-2.5 flex items-center gap-2">
                  {runningOnIos ? (
                    <button
                      type="button"
                      onClick={() => setGuideOpen(true)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-zinc-200"
                    >
                      <Share className="h-3.5 w-3.5" />
                      <span>Ver passo a passo</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={installing}
                      onClick={() => void handleTriggerNativeInstall()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-60"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{installing ? 'Instalando...' : 'Instalar Aplicativo'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="inline-flex h-8 items-center rounded-lg px-2.5 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-white/5 hover:text-white"
                  >
                    Agora não
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleDismiss}
                aria-label="Dispensar aviso de instalação"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modal visual de instalação (iOS 2 toques / Chrome & Edge) */}
      <AnimatePresence>
        {guideOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Como instalar o PlayHub"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={handleCloseGuide}
              className="fixed inset-0 bg-black/75 backdrop-blur-md"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
              className="relative z-10 w-full max-w-md overflow-hidden rounded-3xl border border-white/15 bg-[#121215] p-6 text-white shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <PlayHubLogo size={38} showWordmark={false} />
                  <div>
                    <h2 className="text-base font-semibold tracking-tight text-white">
                      Instalar PlayHub
                    </h2>
                    <p className="text-xs text-zinc-400">
                      {runningOnIos ? 'Safari · iPhone e iPad' : 'Web App (PWA)'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCloseGuide}
                  aria-label="Fechar assistente de instalação"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/5 text-zinc-400 transition-colors hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {justInstalled ? (
                <div className="mt-5 flex items-center gap-2.5 rounded-2xl border border-emerald-400/35 bg-emerald-500/15 p-4 text-xs font-medium text-emerald-200">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
                  <span>PlayHub instalado com sucesso! Abra pela sua tela inicial.</span>
                </div>
              ) : runningOnIos ? (
                <div className="mt-5 space-y-3">
                  <div className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/15 text-sky-300">
                      <Share className="h-4 w-4" />
                    </span>
                    <div className="text-xs leading-relaxed text-zinc-300">
                      <p className="font-semibold text-white">
                        1. Toque em Compartilhar (<span className="font-mono">□↑</span>)
                      </p>
                      <p className="mt-0.5 text-zinc-400">
                        Fica na barra inferior do Safari (iPhone) ou no canto superior direito (iPad).
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-400/30 bg-emerald-500/15 text-emerald-300">
                      <PlusSquare className="h-4 w-4" />
                    </span>
                    <div className="text-xs leading-relaxed text-zinc-300">
                      <p className="font-semibold text-white">
                        2. Escolha &ldquo;Adicionar à Tela de Início&rdquo;
                      </p>
                      <p className="mt-0.5 text-zinc-400">
                        Confirme tocando em <strong>Adicionar</strong> — o PlayHub abrirá em tela cheia como um app nativo.
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-5 space-y-3">
                  {deferredPrompt ? (
                    <>
                      <p className="text-xs leading-relaxed text-zinc-300">
                        Seu navegador suporta instalação direta em 1 clique. O PlayHub terá ícone próprio e janela sem barra do navegador.
                      </p>
                      <button
                        type="button"
                        disabled={installing}
                        onClick={() => void handleTriggerNativeInstall()}
                        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-60"
                      >
                        <Download className="h-4 w-4" />
                        <span>{installing ? 'Instalando...' : 'Instalar Aplicativo Agora'}</span>
                      </button>
                    </>
                  ) : (
                    <div className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 text-xs leading-relaxed text-zinc-300">
                      <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-sky-300" />
                      <div>
                        <p className="font-semibold text-white">
                          Instalar pelo menu do navegador
                        </p>
                        <p className="mt-1 text-zinc-400">
                          No Chrome ou Edge, clique no ícone de <strong>Instalar</strong> na barra de endereço ou abra o menu <strong>⋮ → Instalar aplicativo / Adicionar à tela inicial</strong>.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={handleCloseGuide}
                className="mt-5 h-10 w-full rounded-xl border border-white/10 bg-white/5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
              >
                Fechar
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
