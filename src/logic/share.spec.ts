import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyToClipboard, onShareFallback, shareMessage } from './share';

function comFolha(share: (data: ShareData) => Promise<void>) {
  Object.defineProperty(navigator, 'share', { value: vi.fn(share), configurable: true });
  return navigator.share as unknown as ReturnType<typeof vi.fn>;
}

describe('shareMessage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'share');
  });

  it('abre a folha do aparelho com a mensagem e nao pede a folha do app', async () => {
    const share = comFolha(async () => {});
    const fallback = vi.fn();
    const parar = onShareFallback(fallback);

    const resultado = await shareMessage({ text: 'Bora jogar' });
    parar();

    expect(resultado).toBe('shared');
    expect(share).toHaveBeenCalledWith({ text: 'Bora jogar' });
    expect(fallback).not.toHaveBeenCalled();
  });

  it('quem desiste da folha nao recebe outra folha', async () => {
    comFolha(async () => {
      throw new DOMException('cancelado', 'AbortError');
    });
    const fallback = vi.fn();
    const parar = onShareFallback(fallback);

    const resultado = await shareMessage({ text: 'Bora jogar' });
    parar();

    expect(resultado).toBe('cancelled');
    expect(fallback).not.toHaveBeenCalled();
  });

  it('se a folha do aparelho recusa, a folha do app abre com o motivo e nada abre sozinho', async () => {
    comFolha(async () => {
      throw new DOMException('sem gesto', 'NotAllowedError');
    });
    const abrir = vi.spyOn(window, 'open').mockImplementation(() => null);
    const fallback = vi.fn();
    const parar = onShareFallback(fallback);

    const resultado = await shareMessage({ title: 'Pelada', text: 'Bora jogar' });
    parar();

    expect(resultado).toBe('fallback');
    expect(fallback).toHaveBeenCalledWith({
      title: 'Pelada',
      text: 'Bora jogar',
      reason: 'NotAllowedError',
    });
    expect(abrir).not.toHaveBeenCalled();
  });

  it('sem folha no aparelho, a folha do app abre sem motivo', async () => {
    const abrir = vi.spyOn(window, 'open').mockImplementation(() => null);
    const fallback = vi.fn();
    const parar = onShareFallback(fallback);

    const resultado = await shareMessage({ text: 'Bora jogar' });
    parar();

    expect(resultado).toBe('fallback');
    expect(fallback).toHaveBeenCalledWith({ title: undefined, text: 'Bora jogar', reason: null });
    expect(abrir).not.toHaveBeenCalled();
  });

  it('reconhece erros vindos de outro contexto pelo nome', async () => {
    comFolha(async () => {
      throw { name: 'NotAllowedError', message: 'Sem gesto' };
    });
    const listener = vi.fn();
    const stop = onShareFallback(listener);
    expect(await shareMessage({ text: 'Bora jogar' })).toBe('fallback');
    stop();
    expect(listener).toHaveBeenCalledWith({
      title: undefined,
      text: 'Bora jogar',
      reason: 'NotAllowedError',
    });
  });

  it('cancelamento de outro contexto não abre alternativa', async () => {
    comFolha(async () => {
      throw { name: 'AbortError' };
    });
    expect(await shareMessage({ text: 'Bora jogar' })).toBe('cancelled');
  });

  it('cópia antiga recusada informa falha e remove o textarea', async () => {
    Reflect.deleteProperty(navigator, 'clipboard');
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn(() => false),
    });
    await expect(copyToClipboard('Mensagem inteira')).rejects.toThrow();
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('chama a folha do aparelho antes de qualquer espera, enquanto o toque ainda vale', () => {
    const share = comFolha(() => new Promise(() => {}));

    void shareMessage({ text: 'Bora jogar' });

    expect(share).toHaveBeenCalledTimes(1);
  });
});
