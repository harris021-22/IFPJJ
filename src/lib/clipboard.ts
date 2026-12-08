import type { Polo } from '../types/models';

/**
 * Copia texto para a área de transferência usando Clipboard API moderna
 * com fallback para textarea + execCommand('copy') em WebViews/PWAs antigos.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  const clean = text.trim();
  if (!clean || typeof window === 'undefined') return false;

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(clean);
      return true;
    } catch {
      // Fallback para execCommand caso a permissão da Clipboard API falhe
    }
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = clean;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, clean.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Ordena a lista de polos mantendo o polo de matrícula do usuário primeiro
 * e os demais em ordem alfabética (pt-BR).
 */
export function sortPolosWithHomeFirst(
  polos: Polo[],
  homePoloId?: string | null,
): Polo[] {
  const sorted = [...polos].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  if (!homePoloId) return sorted;

  const homeIdx = sorted.findIndex((p) => p.id === homePoloId);
  if (homeIdx <= 0) return sorted;

  const [home] = sorted.splice(homeIdx, 1);
  return [home, ...sorted];
}
