export async function copyToClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  const previous = document.activeElement;
  try {
    textarea.focus();
    textarea.select();
    if (!document.execCommand('copy')) throw new Error('Não deu para copiar a mensagem.');
  } finally {
    textarea.remove();
    if (previous instanceof HTMLElement) previous.focus();
  }
}

export interface ShareFallbackRequest {
  title?: string;
  text: string;
  reason: string | null;
}

export type ShareOutcome = 'shared' | 'cancelled' | 'fallback';

const ouvintes = new Set<(pedido: ShareFallbackRequest) => void>();

export function onShareFallback(ouvinte: (pedido: ShareFallbackRequest) => void): () => void {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}

function pedirFolhaDoApp(pedido: ShareFallbackRequest) {
  ouvintes.forEach((ouvinte) => ouvinte(pedido));
}

export async function shareMessage(input: { title?: string; text: string }): Promise<ShareOutcome> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share(
        input.title ? { title: input.title, text: input.text } : { text: input.text },
      );
      return 'shared';
    } catch (err) {
      const name =
        err && typeof err === 'object' && 'name' in err && typeof err.name === 'string'
          ? err.name
          : null;
      if (name === 'AbortError') return 'cancelled';
      pedirFolhaDoApp({
        title: input.title,
        text: input.text,
        reason: name,
      });
      return 'fallback';
    }
  }

  pedirFolhaDoApp({ title: input.title, text: input.text, reason: null });
  return 'fallback';
}
