import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Copy, MessageCircle } from 'lucide-react';
import { copyToClipboard, onShareFallback, type ShareFallbackRequest } from '@logic/share';

export function ShareFallbackSheet() {
  const [pedido, setPedido] = useState<ShareFallbackRequest | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [falhaAoCopiar, setFalhaAoCopiar] = useState(false);
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const current = useRef(pedido);
  useLayoutEffect(() => {
    current.current = pedido;
  }, [pedido]);

  useEffect(
    () =>
      onShareFallback((novo) => {
        setCopiado(false);
        setFalhaAoCopiar(false);
        setBusy(false);
        setPedido(novo);
      }),
    [],
  );

  useEffect(() => {
    if (!pedido) return;
    const previous = document.activeElement;
    const controls = (): HTMLElement[] =>
      Array.from(
        (dialog.current?.querySelectorAll('a[href], button:not(:disabled)') ??
          []) as Iterable<HTMLElement>,
      );
    controls()[0]?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setPedido(null);
      }
      if (event.key === 'Tab') {
        const items = controls();
        const first = items[0];
        const last = items[items.length - 1];
        if (
          event.shiftKey &&
          (document.activeElement === first || !dialog.current?.contains(document.activeElement))
        ) {
          event.preventDefault();
          last?.focus();
        } else if (
          !event.shiftKey &&
          (document.activeElement === last || !dialog.current?.contains(document.activeElement))
        ) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener('keydown', keydown);
    return () => {
      document.removeEventListener('keydown', keydown);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [pedido]);

  if (!pedido) return null;

  const copiar = async () => {
    setBusy(true);
    setFalhaAoCopiar(false);
    try {
      await copyToClipboard(pedido.text);
      if (current.current === pedido) setCopiado(true);
    } catch {
      if (current.current === pedido) setFalhaAoCopiar(true);
    } finally {
      if (current.current === pedido) setBusy(false);
    }
  };

  return (
    <div
      ref={dialog}
      className="modal modal-open modal-bottom sm:modal-middle"
      role="dialog"
      aria-modal="true"
      aria-labelledby="folha-titulo"
    >
      <div className="modal-box max-w-md space-y-4">
        <h3 id="folha-titulo" className="text-lg font-black uppercase tracking-tight">
          {pedido.title ?? 'Compartilhar'}
        </h3>
        <p className="max-h-40 overflow-y-auto whitespace-pre-line break-words rounded-lg border border-base-300 bg-base-200 p-3 text-sm text-base-content/80">
          {pedido.text}
        </p>
        <div className="flex flex-col gap-2">
          <a
            className="btn min-h-11 min-w-11 btn-primary"
            href={`https://wa.me/?text=${encodeURIComponent(pedido.text)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setPedido(null)}
          >
            <MessageCircle className="h-4 w-4" /> Abrir no WhatsApp
          </a>
          <button
            type="button"
            className="btn min-h-11 min-w-11 btn-outline"
            disabled={busy}
            onClick={() => void copiar()}
          >
            {copiado ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copiado ? 'Mensagem copiada. É só colar na conversa.' : 'Copiar mensagem'}
          </button>
          {falhaAoCopiar && (
            <p role="alert" className="text-sm text-error">
              Não deu para copiar. Segure o dedo sobre a mensagem acima para selecionar.
            </p>
          )}
          <button
            type="button"
            className="btn min-h-11 min-w-11 btn-ghost"
            onClick={() => setPedido(null)}
          >
            Fechar
          </button>
        </div>
        {pedido.reason && (
          <p className="text-sm text-base-content/80">
            Não foi possível abrir o menu do aparelho. Escolha uma opção acima.
          </p>
        )}
      </div>
    </div>
  );
}
