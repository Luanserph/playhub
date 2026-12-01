import { isTvDevice } from '../services/platform';

type Direction = 'up' | 'down' | 'left' | 'right';

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  '[tabindex="0"]',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
].join(', ');

const MODAL_SELECTOR = '[role="dialog"][aria-modal="true"], [data-tv-modal="true"]';

function isTextEditableElement(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLInputElement) {
    const type = (el.type || 'text').toLowerCase();
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range'].includes(type);
  }
  return (el as HTMLElement).isContentEditable === true;
}

function isElementVisibleForFocus(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') {
    return false;
  }
  if (el.closest('[aria-hidden="true"]')) {
    return false;
  }

  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;

  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
    return false;
  }

  // O palco do player usa pointer-events: none para não bloquear cliques no iframe, mas é focável via D-Pad
  const isPlayerStage = el.dataset.tvPlayerStage === 'true';
  if (!isPlayerStage && style.pointerEvents === 'none') {
    return false;
  }

  return true;
}

function getActiveScope(): ParentNode {
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>(MODAL_SELECTOR)).filter(
    (dlg) => {
      const style = window.getComputedStyle(dlg);
      return style.display !== 'none' && style.visibility !== 'hidden';
    }
  );
  if (dialogs.length > 0) {
    return dialogs[dialogs.length - 1];
  }
  return document;
}

function getFocusableElements(scope: ParentNode): HTMLElement[] {
  const nodes = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter(isElementVisibleForFocus);
}

function findNextElement(
  current: HTMLElement,
  candidates: HTMLElement[],
  direction: Direction
): HTMLElement | null {
  const curRect = current.getBoundingClientRect();
  const curCx = curRect.left + curRect.width / 2;
  const curCy = curRect.top + curRect.height / 2;

  let bestEl: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const el of candidates) {
    if (el === current) continue;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    const dx = cx - curCx;
    const dy = cy - curCy;

    let primary: number;
    let secondary: number;
    let overlapsCrossAxis: boolean;

    if (direction === 'right') {
      if (dx <= 6) continue;
      primary = dx;
      secondary = Math.abs(dy);
      overlapsCrossAxis = rect.top < curRect.bottom && rect.bottom > curRect.top;
    } else if (direction === 'left') {
      if (dx >= -6) continue;
      primary = -dx;
      secondary = Math.abs(dy);
      overlapsCrossAxis = rect.top < curRect.bottom && rect.bottom > curRect.top;
    } else if (direction === 'down') {
      if (dy <= 6) continue;
      primary = dy;
      secondary = Math.abs(dx);
      overlapsCrossAxis = rect.left < curRect.right && rect.right > curRect.left;
    } else {
      if (dy >= -6) continue;
      primary = -dy;
      secondary = Math.abs(dx);
      overlapsCrossAxis = rect.left < curRect.right && rect.right > curRect.left;
    }

    // Penaliza fortemente desvios fora do eixo quando não há sobreposição (evita pular colunas erradas)
    const crossWeight = overlapsCrossAxis ? 1.15 : 2.8;
    const score = primary + secondary * crossWeight;

    if (score < bestScore) {
      bestScore = score;
      bestEl = el;
    }
  }

  return bestEl;
}

function focusPrimaryInModal(modal: HTMLElement): void {
  const preferred = modal.querySelector<HTMLElement>(
    '[data-tv-autofocus="true"]:not([disabled])'
  );
  if (preferred && isElementVisibleForFocus(preferred)) {
    preferred.focus({ preventScroll: true });
    return;
  }
  const focusables = getFocusableElements(modal);
  if (focusables.length > 0) {
    focusables[0].focus({ preventScroll: true });
  }
}

export function isTvNavigationMode(): boolean {
  if (typeof document === 'undefined') return isTvDevice();
  return isTvDevice() || document.documentElement.classList.contains('is-tv');
}

export function installTvSpatialNav(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let tvNavActive = isTvDevice();
  if (tvNavActive) {
    document.documentElement.classList.add('is-tv');
  }

  let lastTopModal: HTMLElement | null = null;
  let modalFocusTimer: number | null = null;

  const scheduleModalAutoFocus = () => {
    if (!tvNavActive) return;
    const dialogs = Array.from(document.querySelectorAll<HTMLElement>(MODAL_SELECTOR));
    const topModal = dialogs.length > 0 ? dialogs[dialogs.length - 1] : null;

    if (topModal && topModal !== lastTopModal) {
      lastTopModal = topModal;
      if (modalFocusTimer !== null) window.clearTimeout(modalFocusTimer);
      modalFocusTimer = window.setTimeout(() => {
        if (!document.body.contains(topModal)) return;
        const active = document.activeElement as HTMLElement | null;
        if (!active || !topModal.contains(active)) {
          focusPrimaryInModal(topModal);
        }
      }, 120);
    } else if (!topModal) {
      lastTopModal = null;
    }
  };

  const observer = new MutationObserver(() => {
    scheduleModalAutoFocus();
  });
  observer.observe(document.body, { childList: true, subtree: true });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented) return;

    const dirMap: Record<string, Direction | undefined> = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowLeft: 'left',
      ArrowRight: 'right',
    };
    const direction = dirMap[e.key];
    if (!direction) return;

    const active = document.activeElement as HTMLElement | null;

    // Nunca intercepta digitação em inputs de texto ou o palco do player (que tem controles próprios)
    if (isTextEditableElement(active)) return;
    if (active?.dataset?.tvPlayerStage === 'true') return;

    if (!tvNavActive) {
      tvNavActive = true;
      document.documentElement.classList.add('is-tv');
    }

    const scope = getActiveScope();
    const candidates = getFocusableElements(scope);
    if (candidates.length === 0) return;

    // Se nada está focado dentro do escopo ativo (ou foco está no body), foca o primeiro item prioritário
    const scopeContainsActive =
      active && active !== document.body && (scope === document || scope.contains(active));

    if (!scopeContainsActive) {
      e.preventDefault();
      if (scope instanceof HTMLElement) {
        focusPrimaryInModal(scope);
      } else {
        candidates[0].focus({ preventScroll: true });
        candidates[0].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      }
      return;
    }

    const next = findNextElement(active, candidates, direction);
    if (next) {
      e.preventDefault();
      next.focus({ preventScroll: true });
      next.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    } else if (scope !== document) {
      // Focus trap em modais: impede o foco de escapar do modal ativo
      e.preventDefault();
    }
  };

  window.addEventListener('keydown', onKeyDown);

  return () => {
    window.removeEventListener('keydown', onKeyDown);
    observer.disconnect();
    if (modalFocusTimer !== null) window.clearTimeout(modalFocusTimer);
  };
}
