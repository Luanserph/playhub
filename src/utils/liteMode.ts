import { useEffect, useState } from 'react';

export type LiteModePreference = 'auto' | 'on' | 'off';

const PREFERENCES_STORAGE_KEY = 'playhub_preferences';
const LITE_MODE_EVENT = 'playhub:litemode';

let runtimeLiteModePref: LiteModePreference | null = null;

function readSavedLiteModePreference(): LiteModePreference {
  if (runtimeLiteModePref !== null) return runtimeLiteModePref;
  if (typeof localStorage === 'undefined') return 'auto';
  try {
    const raw = localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return 'auto';
    const parsed = JSON.parse(raw) as { liteMode?: unknown };
    if (parsed?.liteMode === 'on' || parsed?.liteMode === 'off' || parsed?.liteMode === 'auto') {
      runtimeLiteModePref = parsed.liteMode;
      return parsed.liteMode;
    }
  } catch {
    // Ignora storage indisponível
  }
  return 'auto';
}

export function detectAutoLiteMode(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;

  const ua = navigator.userAgent || '';
  if (/\b(AFT\w*|Amazon|Android TV|BRAVIA|SmartTV)\b/i.test(ua)) {
    return true;
  }

  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (typeof deviceMemory === 'number' && Number.isFinite(deviceMemory) && deviceMemory <= 2) {
    return true;
  }

  if (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return true;
  }

  return false;
}

export function isLiteModeActive(pref?: LiteModePreference): boolean {
  const effective = pref ?? readSavedLiteModePreference();
  if (effective === 'on') return true;
  if (effective === 'off') return false;
  return detectAutoLiteMode();
}

export function applyLiteModeToDocument(pref?: LiteModePreference): boolean {
  const effective = pref ?? readSavedLiteModePreference();
  runtimeLiteModePref = effective;
  const active = isLiteModeActive(effective);

  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('playhub-lite', active);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LITE_MODE_EVENT, { detail: { active, pref: effective } }));
  }

  return active;
}

export function useLiteModeActive(): boolean {
  const [active, setActive] = useState<boolean>(() => isLiteModeActive());

  useEffect(() => {
    const sync = () => setActive(isLiteModeActive());
    window.addEventListener(LITE_MODE_EVENT, sync);

    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    mediaQuery?.addEventListener?.('change', sync);

    return () => {
      window.removeEventListener(LITE_MODE_EVENT, sync);
      mediaQuery?.removeEventListener?.('change', sync);
    };
  }, []);

  return active;
}
