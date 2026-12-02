import { useEffect, useState } from 'react';

export type TvModePreference = 'auto' | 'on' | 'off';

const PREFERENCES_STORAGE_KEY = 'playhub_preferences';
const TV_MODE_EVENT = 'playhub:tvmode';

let runtimeTvModePref: TvModePreference | null = null;

function readSavedTvModePreference(): TvModePreference {
  if (runtimeTvModePref !== null) return runtimeTvModePref;
  if (typeof localStorage === 'undefined') return 'auto';
  try {
    const raw = localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return 'auto';
    const parsed = JSON.parse(raw) as { tvMode?: unknown };
    if (parsed?.tvMode === 'on' || parsed?.tvMode === 'off' || parsed?.tvMode === 'auto') {
      runtimeTvModePref = parsed.tvMode;
      return parsed.tvMode;
    }
  } catch {
    // Ignora storage indisponível
  }
  return 'auto';
}

export function detectAutoTvDevice(): boolean {
  if (typeof window !== 'undefined') {
    try {
      if (window.PlayHubAndroid?.isAmazonDevice?.()) {
        return true;
      }
    } catch {
      // Ignora erro na ponte nativa
    }
  }

  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /\b(AFT\w*|Amazon|Android TV|Google TV|Leanback|BRAVIA|SmartTV)\b/i.test(ua);
}

export function isTvModeActive(pref?: TvModePreference): boolean {
  const effective = pref ?? readSavedTvModePreference();
  if (effective === 'on') return true;
  if (effective === 'off') return false;
  return detectAutoTvDevice();
}

export function applyTvModeToDocument(pref?: TvModePreference): boolean {
  const effective = pref ?? readSavedTvModePreference();
  runtimeTvModePref = effective;
  const active = isTvModeActive(effective);

  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('playhub-tv', active);
    document.documentElement.classList.toggle('is-tv', active);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(TV_MODE_EVENT, { detail: { active, pref: effective } }));
  }

  return active;
}

export function useTvModeActive(): boolean {
  const [active, setActive] = useState<boolean>(() => isTvModeActive());

  useEffect(() => {
    const sync = () => setActive(isTvModeActive());
    window.addEventListener(TV_MODE_EVENT, sync);
    return () => {
      window.removeEventListener(TV_MODE_EVENT, sync);
    };
  }, []);

  return active;
}
