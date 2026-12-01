/**
 * Navegação espacial por controle remoto (Android TV / Google TV / Fire TV D-Pad) e teclado.
 * Move o foco entre cards de carrosséis, grades, pílulas de plataforma e botões usando
 * ArrowLeft / ArrowRight / ArrowUp / ArrowDown e abre títulos com Enter.
 */
export function installTvSpatialNavigation(isDisabled: () => boolean): () => void {
  const FOCUSABLE_SELECTOR = [
    'button:not([disabled]):not([tabindex="-1"])',
    'a[href]:not([tabindex="-1"])',
    '[role="button"][tabindex="0"]',
    'input:not([disabled]):not([type="hidden"])',
  ].join(', ');

  const isVisibleFocusable = (el: HTMLElement): boolean => {
    const rect = el.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return false;
    const style = window.getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.pointerEvents === 'none') {
      return false;
    }
    return true;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (isDisabled()) return;

    const key = e.key;
    if (
      key !== 'ArrowLeft' &&
      key !== 'ArrowRight' &&
      key !== 'ArrowUp' &&
      key !== 'ArrowDown'
    ) {
      return;
    }

    const active = document.activeElement as HTMLElement | null;
    if (
      active &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.tagName === 'SELECT')
    ) {
      // Permite editar texto normalmente com setas laterais dentro de inputs
      if (key === 'ArrowLeft' || key === 'ArrowRight') return;
    }

    // Restringe busca ao modal ativo se houver um diálogo aberto
    const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"]');
    const scope: ParentNode = dialogs.length > 0 ? dialogs[dialogs.length - 1] : document;
    const candidates = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      isVisibleFocusable
    );

    if (candidates.length === 0) return;

    if (!active || !candidates.includes(active)) {
      e.preventDefault();
      candidates[0].focus({ preventScroll: false });
      candidates[0].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      return;
    }

    const fromRect = active.getBoundingClientRect();
    const fromCx = fromRect.left + fromRect.width / 2;
    const fromCy = fromRect.top + fromRect.height / 2;

    let best: HTMLElement | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (const candidate of candidates) {
      if (candidate === active) continue;
      const rect = candidate.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = cx - fromCx;
      const dy = cy - fromCy;

      let primary = 0;
      let secondary = 0;

      if (key === 'ArrowRight') {
        if (dx <= 6) continue;
        primary = dx;
        secondary = Math.abs(dy);
      } else if (key === 'ArrowLeft') {
        if (dx >= -6) continue;
        primary = -dx;
        secondary = Math.abs(dy);
      } else if (key === 'ArrowDown') {
        if (dy <= 6) continue;
        primary = dy;
        secondary = Math.abs(dx);
      } else if (key === 'ArrowUp') {
        if (dy >= -6) continue;
        primary = -dy;
        secondary = Math.abs(dx);
      }

      // Penaliza fortemente desvios fora do eixo para priorizar itens da mesma fileira/coluna
      const score = primary + secondary * 2.6;
      if (score < bestScore) {
        bestScore = score;
        best = candidate;
      }
    }

    if (best) {
      e.preventDefault();
      best.focus({ preventScroll: false });
      best.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  };

  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
