import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { applyPlatformDocumentClasses, isTauriRuntime } from './services/platform';
import { applyLiteModeToDocument } from './utils/liteMode';
import { applyTvModeToDocument } from './utils/tvMode';
import App from './App.tsx';

applyPlatformDocumentClasses();
applyLiteModeToDocument();
applyTvModeToDocument();

// Registra o Service Worker leve do PWA APENAS no modo Web (nunca dentro do Tauri)
if (
  !isTauriRuntime() &&
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  import.meta.env.PROD
) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js').catch(() => {
      // Ignora caso o navegador bloqueie SW (ex: aba anônima / HTTP sem localhost)
    });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
