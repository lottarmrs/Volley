import { StrictMode } from 'react';
import { renderHook, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { it, expect, vi, beforeEach } from 'vitest';
import type { InvitationGateway } from '@shared/types';
import { useEntryInvite } from './useEntryInvite';
const target = { kind: 'pelada', communityId: 'grupo', sessionId: 's' } as const;
const preview = {
  communityId: 'c',
  communityRouteId: 'grupo',
  communityName: 'Grupo',
  sessionId: 's',
  sessionName: 'Pelada',
  plannedStartAt: null,
  location: null,
  listStatus: 'OPEN',
  myStatus: null,
  canRequest: true,
  unavailableReason: null,
};
let auth: any;
const clear = vi.fn();
vi.mock('../app/auth/useAuthSession', () => ({ useAuthSession: () => auth }));
function open(gateway: InvitationGateway, path = '/comunidades/grupo/sessoes/s/inscricao') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const result = renderHook(() => useEntryInvite(target, gateway), {
    wrapper: ({ children }) => (
      <StrictMode>
        <MemoryRouter initialEntries={[path]}>
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        </MemoryRouter>
      </StrictMode>
    ),
  });
  return { ...result, client };
}
function gateway() {
  return {
    previewEntry: vi.fn(async () => preview),
    requestEntry: vi.fn(async () => ({ memberId: 'm', communityId: 'c', status: 'pending' })),
  } as unknown as InvitationGateway;
}
beforeEach(() => {
  auth = {
    state: { kind: 'ready' },
    session: { user: { id: 'user', user_metadata: {} } },
    authClient: { clearSignupIntent: clear },
  };
  clear.mockReset().mockResolvedValue(undefined);
});
it('StrictMode envia uma vez somente após cadastro contextual e limpa a intenção', async () => {
  auth.session.user.user_metadata.signup_entry_intent = target;
  const g = gateway();
  const { result } = open(g);
  await waitFor(() => expect(result.current.state.kind).toBe('pending'));
  expect(g.requestEntry).toHaveBeenCalledTimes(1);
  expect(clear).toHaveBeenCalledTimes(1);
});
it('conta existente e signin manual não enviam automaticamente', async () => {
  auth.session.user.user_metadata.signup_entry_intent = target;
  const g = gateway();
  const { result } = open(g, '/comunidades/grupo/sessoes/s/inscricao?modoEntrada=manual');
  await waitFor(() => expect(result.current.state.kind).toBe('canRequest'));
  expect(g.requestEntry).not.toHaveBeenCalled();
  await act(() => result.current.request());
  expect(g.requestEntry).toHaveBeenCalledTimes(1);
});
it('cadastro comum e participação pendente não criam pedido', async () => {
  const g = gateway();
  const { result } = open(g);
  await waitFor(() => expect(result.current.state.kind).toBe('canRequest'));
  expect(g.requestEntry).not.toHaveBeenCalled();
  vi.mocked(g.previewEntry).mockResolvedValue({
    ...preview,
    myStatus: 'pending',
    canRequest: false,
  });
  await act(() => result.current.retry());
  await waitFor(() => expect(result.current.state.kind).toBe('pending'));
  expect(g.requestEntry).not.toHaveBeenCalled();
});
it('resposta perdida permite reler pendente sem prometer que falhou no servidor', async () => {
  auth.session.user.user_metadata.signup_entry_intent = target;
  const g = gateway();
  vi.mocked(g.requestEntry).mockRejectedValue(new Error('Resposta perdida'));
  const { result } = open(g);
  await waitFor(() =>
    expect(
      'requestError' in result.current.state ? result.current.state.requestError : null,
    ).toContain('Não foi possível enviar'),
  );
  vi.mocked(g.previewEntry).mockResolvedValue({
    ...preview,
    myStatus: 'pending',
    canRequest: false,
  });
  await act(() => result.current.retry());
  await waitFor(() => expect(result.current.state.kind).toBe('pending'));
  expect(g.requestEntry).toHaveBeenCalledTimes(1);
});
it('falha de leitura tem retry e aprovação invalida caches antes de membro', async () => {
  const g = gateway();
  vi.mocked(g.previewEntry)
    .mockRejectedValueOnce(new Error('SQL'))
    .mockResolvedValue({ ...preview, myStatus: 'active', canRequest: false });
  const { result, client } = open(g);
  await waitFor(() => expect(result.current.state.kind).toBe('readError'));
  const invalidation = vi.spyOn(client, 'invalidateQueries');
  await act(() => result.current.retry());
  await waitFor(() => expect(result.current.state.kind).toBe('member'));
  expect(invalidation).toHaveBeenCalledWith(
    expect.objectContaining({ queryKey: ['comunidades', 'user'] }),
  );
  expect(invalidation).toHaveBeenCalledWith(
    expect.objectContaining({ queryKey: ['atletas', 'user'] }),
  );
});
it('sem conexão não envia nem fila pedido', async () => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
  const g = gateway();
  const { result } = open(g);
  try {
    await act(() => result.current.request());
    expect(g.requestEntry).not.toHaveBeenCalled();
  } finally {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  }
});

it('membro ativo com atleta bloqueado vê a recusa sem ficar carregando', async () => {
  const g = gateway();
  vi.mocked(g.previewEntry).mockResolvedValue({
    ...preview,
    myStatus: 'active',
    canRequest: false,
    unavailableReason: 'blocked',
  });
  const { result } = open(g);
  await waitFor(() => expect(result.current.state.kind).toBe('blocked'));
  expect(g.requestEntry).not.toHaveBeenCalled();
});
