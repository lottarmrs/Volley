import { render, screen } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes, useOutletContext, useLocation } from 'react-router';
import { it, expect, vi } from 'vitest';
import { PeladaEntryGate } from './PeladaEntryGate';
let state: any = { kind: 'loading' };
let cached: any = undefined;
vi.mock('@hooks/useEntryInvite', () => ({
  useEntryInvite: () => ({ state, busy: false, request: vi.fn(), retry: vi.fn() }),
}));
vi.mock('../../lib/supabaseClient', () => ({ isSupabaseConfigured: true, supabase: null }));
vi.mock('../auth/useAuthSession', () => ({ useAuthSession: () => ({ state: { kind: 'ready' } }) }));
function Shell() {
  return <Outlet context={{ marker: 'contexto do AppShell', comm: cached }} />;
}
function Board() {
  const context = useOutletContext<{ marker: string }>();
  const location = useLocation();
  return (
    <>
      <p>{context.marker}</p>
      <p data-testid="destination">{location.pathname + location.search + location.hash}</p>
    </>
  );
}
function open(path = '/comunidades/grupo/sessoes/s/inscricao?origem=link#lista') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Shell />}>
          <Route
            path="/comunidades/:communityId/sessoes/:sessionId/inscricao"
            element={<PeladaEntryGate />}
          >
            <Route index element={<Board />} />
          </Route>
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}
it('não entrega rota privada antes de membro e conserva o outlet context', () => {
  state = { kind: 'loading' };
  const { unmount } = open();
  expect(screen.queryByText('contexto do AppShell')).toBeNull();
  unmount();
  state = { kind: 'member', preview: { communityId: 'c', communityRouteId: 'grupo' } };
  open();
  expect(screen.getByText('contexto do AppShell')).toBeTruthy();
});
it('id cloud vira rota local canônica mantendo query e hash antes do shell', () => {
  state = { kind: 'member', preview: { communityId: 'c', communityRouteId: 'grupo' } };
  open('/comunidades/c/sessoes/s/inscricao?origem=link#lista');
  expect(screen.getByTestId('destination')).toHaveProperty(
    'textContent',
    '/comunidades/grupo/sessoes/s/inscricao?origem=link#lista',
  );
});
it('membro espera a comunidade chegar ao cache antes de abrir o shell', () => {
  localStorage.setItem('volley:auth:proxima', '/link-guardado');
  state = { kind: 'member', preview: { communityId: 'c', communityRouteId: 'grupo' } };
  cached = { communities: [], status: { loading: true, readError: null } };
  const { unmount } = open();
  expect(screen.queryByText('contexto do AppShell')).toBeNull();
  expect(localStorage.getItem('volley:auth:proxima')).toBe('/link-guardado');
  unmount();
  cached = undefined;
});
it('membro com leitura vazia conserva o link e oferece retry', () => {
  state = { kind: 'member', preview: { communityId: 'c', communityRouteId: 'grupo' } };
  cached = { communities: [], status: { loading: false, readError: null } };
  try {
    open();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy();
    expect(screen.queryByText('contexto do AppShell')).toBeNull();
  } finally {
    cached = undefined;
  }
});
