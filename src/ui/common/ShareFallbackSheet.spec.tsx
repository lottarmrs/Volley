import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { shareMessage } from '@logic/share';
import { ShareFallbackSheet } from './ShareFallbackSheet';

describe('ShareFallbackSheet', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'share');
  });

  it('fica fechada enquanto ninguem compartilha', () => {
    render(<ShareFallbackSheet />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('quando a folha do aparelho recusa, oferece alternativas com orientação legível', async () => {
    Object.defineProperty(navigator, 'share', {
      value: vi.fn(async () => {
        throw new DOMException('sem gesto', 'NotAllowedError');
      }),
      configurable: true,
    });
    render(<ShareFallbackSheet />);

    await act(async () => {
      await shareMessage({ text: 'Bora jogar' });
    });

    const dialogo = screen.getByRole('dialog');
    expect(dialogo.textContent).toContain('Bora jogar');
    expect(dialogo.textContent).not.toContain('NotAllowedError');
    const whatsapp = screen.getByRole('link', { name: /abrir no whatsapp/i });
    expect(whatsapp.getAttribute('href')).toBe('https://wa.me/?text=Bora%20jogar');
    expect(whatsapp.getAttribute('target')).toBe('_blank');
  });

  it('copiar leva a mensagem inteira e confirma', async () => {
    const escrever = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: escrever },
      configurable: true,
    });
    render(<ShareFallbackSheet />);

    await act(async () => {
      await shareMessage({ text: 'Bora jogar\nhttps://exemplo.test/x' });
    });
    fireEvent.click(screen.getByRole('button', { name: /copiar mensagem/i }));

    await waitFor(() => expect(screen.getByText(/mensagem copiada/i)).toBeTruthy());
    expect(escrever).toHaveBeenCalledWith('Bora jogar\nhttps://exemplo.test/x');
  });

  it('sem folha no aparelho nao fala de recusa', async () => {
    render(<ShareFallbackSheet />);

    await act(async () => {
      await shareMessage({ text: 'Bora jogar' });
    });

    expect(screen.getByRole('dialog').textContent).not.toMatch(/recusou/i);
  });

  it('fechar some com a folha', async () => {
    render(<ShareFallbackSheet />);
    await act(async () => {
      await shareMessage({ text: 'Bora jogar' });
    });

    fireEvent.click(screen.getByRole('button', { name: /fechar/i }));

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('leva o foco à folha e Escape devolve ao botão de origem', async () => {
    render(
      <>
        <button>Compartilhar origem</button>
        <ShareFallbackSheet />
      </>,
    );
    const origin = screen.getByRole('button', { name: 'Compartilhar origem' });
    origin.focus();
    await act(async () => {
      await shareMessage({ text: 'Bora jogar' });
    });
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(origin);
  });

  it('falha ao copiar oferece seleção manual sem confirmar cópia', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });
    render(<ShareFallbackSheet />);
    await act(async () => {
      await shareMessage({ text: 'Bora jogar' });
    });
    fireEvent.click(screen.getByRole('button', { name: /copiar mensagem/i }));
    expect((await screen.findByRole('alert')).textContent).toContain('Não deu para copiar');
    expect(screen.queryByText(/mensagem copiada/i)).toBeNull();
  });
});
