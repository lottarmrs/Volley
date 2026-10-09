import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { it, expect, vi } from 'vitest';
import { EntryInviteView } from './EntryInviteView';
import type { EntryState } from '@app/entryState';
const preview = {
  communityId: 'c',
  communityRouteId: 'grupo',
  communityName: 'Terça Forte',
  sessionId: 's',
  sessionName: 'Pelada de terça',
  plannedStartAt: '2026-10-13T23:00:00Z',
  location: 'Arena',
  listStatus: 'CLOSED',
  myStatus: null,
  canRequest: true,
  unavailableReason: null,
};
function open(state: EntryState) {
  const request = vi.fn(),
    retry = vi.fn();
  render(
    <MemoryRouter>
      <EntryInviteView
        state={state}
        busy={false}
        onRequest={request}
        onRetry={retry}
        signupTo="/cadastro?proxima=destino"
        signinTo="/entrar?proxima=manual"
        continueTo="/comunidades/grupo/sessoes/s/inscricao"
      />
    </MemoryRouter>,
  );
  return { request, retry };
}
it('conta de fora identifica grupo, data, lugar e lista fechada antes de pedir', () => {
  const { request } = open({ kind: 'canRequest', preview });
  expect(screen.getByText('Terça Forte')).toBeTruthy();
  expect(screen.getByText('Pelada de terça')).toBeTruthy();
  expect(screen.getByText('Arena')).toBeTruthy();
  expect(screen.getByText(/lista fechada/i)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Solicitar entrada' }));
  expect(request).toHaveBeenCalledTimes(1);
});
it('anônimo tem cadastro contextual e signin explícito', () => {
  open({ kind: 'signup', preview });
  expect(screen.getByRole('link', { name: 'Criar conta e solicitar entrada' })).toHaveProperty(
    'pathname',
    '/cadastro',
  );
  expect(screen.getByRole('link', { name: 'Já tenho conta' })).toHaveProperty(
    'pathname',
    '/entrar',
  );
});
it('leitura e pedido têm erros separados com recuperação', () => {
  const { retry } = open({
    kind: 'readError',
    message: 'Não foi possível carregar os dados. Tente de novo.',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  expect(retry).toHaveBeenCalled();
});
it('falha de pedido deixa reenviar sem perder contexto', () => {
  const { request } = open({
    kind: 'canRequest',
    preview,
    requestError: 'Não foi possível enviar seu pedido. Tentar de novo',
  });
  expect(screen.getByRole('alert')).toHaveProperty(
    'textContent',
    expect.stringContaining('Não foi possível enviar'),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  expect(request).toHaveBeenCalled();
});
it('pendente atualiza, bloqueado não oferece pedido e membro oferece continuar', () => {
  const retry = vi.fn();
  const { rerender } = render(
    <MemoryRouter>
      <EntryInviteView
        state={{ kind: 'pending', preview: { ...preview, myStatus: 'pending' } }}
        busy={false}
        onRequest={vi.fn()}
        onRetry={retry}
      />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
  expect(retry).toHaveBeenCalled();
  rerender(
    <MemoryRouter>
      <EntryInviteView
        state={{ kind: 'blocked', preview: { ...preview, myStatus: 'rejected' } }}
        busy={false}
        onRequest={vi.fn()}
        onRetry={retry}
      />
    </MemoryRouter>,
  );
  expect(screen.queryByRole('button', { name: 'Solicitar entrada' })).toBeNull();
  rerender(
    <MemoryRouter>
      <EntryInviteView
        state={{ kind: 'member', preview: { ...preview, myStatus: 'active' } }}
        busy={false}
        onRequest={vi.fn()}
        onRetry={retry}
        continueTo="/pelada"
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: 'Ir para a pelada' })).toBeTruthy();
});
