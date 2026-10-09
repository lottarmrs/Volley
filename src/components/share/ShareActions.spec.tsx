import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ShareActions } from './ShareActions';
import { ShareFallbackSheet } from '@ui/common/ShareFallbackSheet';

afterEach(() => {
  Reflect.deleteProperty(navigator, 'share');
  vi.restoreAllMocks();
});

it('cancelar o menu nativo não confirma nem abre alternativa', async () => {
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: vi.fn().mockRejectedValue({ name: 'AbortError' }),
  });
  render(
    <>
      <ShareActions title="Pelada" text="Bora jogar" />
      <ShareFallbackSheet />
    </>,
  );
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Compartilhar' }));
  });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText(/compartilhamento aberto|texto foi copiado/i)).toBeNull();
});

it('um segundo clique durante a espera não abre outro menu', async () => {
  let finish: () => void;
  const native = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  Object.defineProperty(navigator, 'share', { configurable: true, value: native });
  render(<ShareActions title="Pelada" text="Mensagem inteira" />);
  const button = screen.getByRole('button', { name: 'Compartilhar' });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(native).toHaveBeenCalledTimes(1);
  expect((button as HTMLButtonElement).disabled).toBe(true);
  await act(async () => {
    finish!();
  });
  expect((button as HTMLButtonElement).disabled).toBe(false);
});
