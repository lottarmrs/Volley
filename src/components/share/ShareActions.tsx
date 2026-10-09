import React, { useRef, useState } from 'react';
import { Copy, Share2, MoreVertical } from 'lucide-react';
import { ShareBlock } from '../../types';
import { copyToClipboard, shareMessage } from '../../logic/share';

interface ShareActionsProps {
  title: string;
  text: string;
  copyLabel?: string;
  shareLabel?: string;
  variant?: 'buttons' | 'icon' | 'menu';
  blocks?: ShareBlock[];
}

export function ShareActions({
  title,
  text,
  copyLabel = 'Copiar',
  shareLabel = 'Compartilhar',
  variant = 'buttons',
  blocks = [],
}: ShareActionsProps) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const sharing = useRef(false);

  const showToast = (next: string) => {
    setMessage(next);
    window.setTimeout(() => setMessage(''), 2200);
  };

  const handleCopy = async (value: string = text) => {
    try {
      await copyToClipboard(value);
      showToast('Texto copiado. É só colar na conversa.');
    } catch {
      showToast('Não deu para copiar. Tente compartilhar a mensagem.');
    }
  };

  const handleShare = async () => {
    if (sharing.current) return;
    sharing.current = true;
    setBusy(true);
    try {
      await shareMessage({ title, text });
    } finally {
      sharing.current = false;
      setBusy(false);
    }
  };

  const blockMenu = blocks.length > 0 && (
    <div className="dropdown dropdown-end">
      <button
        type="button"
        className="btn min-h-11 min-w-11 btn-ghost btn-sm"
        aria-label="Copiar blocos"
      >
        <MoreVertical className="w-4 h-4" />
      </button>
      <ul className="menu dropdown-content bg-base-200 rounded-box z-20 mt-2 w-56 p-2 shadow-xl border border-base-300">
        {blocks.map((block) => (
          <li key={block.id}>
            <button type="button" onClick={() => handleCopy(block.text)}>
              {block.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <div className="inline-flex items-center gap-2">
      {variant === 'menu' ? (
        <div className="dropdown dropdown-end">
          <button type="button" className="btn min-h-11 min-w-11 btn-outline btn-sm">
            <Share2 className="w-4 h-4" /> Ações
          </button>
          <ul className="menu dropdown-content bg-base-200 rounded-box z-20 mt-2 w-56 p-2 shadow-xl border border-base-300">
            <li>
              <button type="button" onClick={() => handleCopy()}>
                {copyLabel}
              </button>
            </li>
            <li>
              <button type="button" onClick={handleShare} disabled={busy}>
                {shareLabel}
              </button>
            </li>
            {blocks.map((block) => (
              <li key={block.id}>
                <button type="button" onClick={() => handleCopy(block.text)}>
                  {block.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : variant === 'icon' ? (
        <>
          <button
            type="button"
            className="btn min-h-11 min-w-11 btn-ghost btn-sm btn-square"
            onClick={() => handleCopy()}
            aria-label={copyLabel}
          >
            <Copy className="w-4 h-4" />
          </button>
          <button
            type="button"
            className="btn min-h-11 min-w-11 btn-ghost btn-sm btn-square"
            onClick={handleShare}
            disabled={busy}
            aria-label={shareLabel}
          >
            <Share2 className="w-4 h-4" />
          </button>
          {blockMenu}
        </>
      ) : (
        <>
          <button
            type="button"
            className="btn min-h-11 min-w-11 btn-outline btn-sm"
            onClick={() => handleCopy()}
          >
            <Copy className="w-4 h-4" /> {copyLabel}
          </button>
          <button
            type="button"
            className="btn min-h-11 min-w-11 btn-primary btn-sm"
            onClick={handleShare}
            disabled={busy}
          >
            <Share2 className="w-4 h-4" /> {shareLabel}
          </button>
          {blockMenu}
        </>
      )}

      {message && (
        <div className="toast toast-bottom toast-end z-50">
          <div className="alert alert-success shadow-lg">
            <span className="text-xs font-bold">{message}</span>
          </div>
        </div>
      )}
    </div>
  );
}
