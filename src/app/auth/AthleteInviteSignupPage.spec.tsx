import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { it, expect, vi, beforeEach } from 'vitest';
import type { InvitationGateway } from '@shared/types';
import { AthleteInviteSignupPage } from './AthleteInviteSignupPage';
const signUp = vi.fn();
let state = { kind: 'anonymous' };
let session: unknown = null;
vi.mock('./useAuthSession', () => ({
  useAuthSession: () => ({ state, session, authClient: { signUp }, retry: vi.fn() }),
}));
vi.mock('../../components/account/AuthForm', () => ({
  AuthForm: (props: any) => (
    <div>
      <p>{props.signupLabel}</p>
      <p>{String(props.googleEnabled)}</p>
      <button onClick={() => props.onSignUp('e', 'pass', 'nome', 'user', props.signupOptions)}>
        Enviar cadastro
      </button>
      <p>{props.signupOptions?.athleteInviteToken}</p>
    </div>
  ),
}));
const valid = {
  status: 'valid',
  id: 'i',
  playerName: 'Bia',
  communityId: 'c',
  communityRouteId: 'grupo',
  communityName: 'Terça Forte',
  expiresAt: '2026-10-16T12:00:00Z',
} as const;
function open(value: unknown = valid) {
  const gateway = { previewAthlete: vi.fn(async () => value) } as unknown as InvitationGateway;
  render(
    <MemoryRouter initialEntries={['/cadastro/atleta/secreto']}>
      <Routes>
        <Route
          path="/cadastro/atleta/:token"
          element={<AthleteInviteSignupPage gateway={gateway} />}
        />
        <Route path="/completar-ficha" element={<p>Ficha obrigatória</p>} />
      </Routes>
    </MemoryRouter>,
  );
  return gateway;
}
beforeEach(() => {
  state = { kind: 'anonymous' };
  session = null;
  signUp.mockReset();
});
it('contexto validado transmite token e destino sem Google nem campo editável', async () => {
  open();
  expect(await screen.findByText('Bia')).toBeTruthy();
  expect(screen.getByText('Terça Forte')).toBeTruthy();
  expect(screen.getByText('false')).toBeTruthy();
  expect(screen.queryByLabelText(/código/i)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Enviar cadastro' }));
  await waitFor(() =>
    expect(signUp).toHaveBeenCalledWith(
      'e',
      'pass',
      'nome',
      'user',
      expect.objectContaining({
        athleteInviteToken: 'secreto',
        returnTo: '/cadastro/atleta/secreto',
        entryIntent: { kind: 'athlete', invitationId: 'i' },
      }),
    ),
  );
});
it('inválido orienta pedir um novo link', async () => {
  open({ status: 'invalid' });
  expect(await screen.findByText(/Peça um novo link/i)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Enviar cadastro' })).toBeNull();
});
it('conta antiga não pode assumir ficha por esse convite', async () => {
  state = { kind: 'ready' };
  session = { user: { id: 'old' } };
  open();
  expect(await screen.findByText(/Você já tem uma conta/i)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Enviar cadastro' })).toBeNull();
});
it('conta consumidora passa pelo passo de ficha antes de continuar', async () => {
  state = { kind: 'athlete_profile' };
  session = { user: { id: 'me' } };
  open({ ...valid, status: 'consumedByMe' });
  expect(await screen.findByText('Ficha obrigatória')).toBeTruthy();
});
it('falha de leitura permite tentar de novo', async () => {
  const g = {
    previewAthlete: vi.fn().mockRejectedValueOnce(new Error('SQL')).mockResolvedValue(valid),
  } as unknown as InvitationGateway;
  render(
    <MemoryRouter initialEntries={['/cadastro/atleta/t']}>
      <Routes>
        <Route path="/cadastro/atleta/:token" element={<AthleteInviteSignupPage gateway={g} />} />
      </Routes>
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }));
  expect(await screen.findByText('Bia')).toBeTruthy();
});
