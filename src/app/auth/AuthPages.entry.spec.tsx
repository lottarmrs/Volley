import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { it, expect, vi } from 'vitest';
import { LoginPage } from './AuthPages';
const signUp = vi.hoisted(() => vi.fn());
const read = vi.hoisted(() => vi.fn());
vi.mock('./useAuthSession', () => ({
  useAuthSession: () => ({
    state: { kind: 'anonymous' },
    authClient: { signUp, isGoogleEnabled: async () => false },
  }),
}));
vi.mock('@app/invitationUseCases', () => ({ readEntry: read }));
vi.mock('../../components/account/AuthForm', () => ({
  AuthForm: (props: any) => (
    <div>
      <p>{props.signupLabel ?? 'Criar conta'}</p>
      <button onClick={() => props.onSignUp('email', 'pass', 'nome', 'user', props.signupOptions)}>
        Enviar
      </button>
    </div>
  ),
}));
it('cadastro contextual usa o alvo validado e mostra nome da pelada', async () => {
  read.mockResolvedValue({
    ok: true,
    value: {
      communityName: 'Terça Forte',
      sessionName: 'Pelada de terça',
      canRequest: true,
      unavailableReason: null,
    },
  });
  render(
    <MemoryRouter
      initialEntries={[
        '/cadastro?proxima=%2Fcomunidades%2Fgrupo%2Fsessoes%2Fs%2Finscricao%3Fx%3D1%23lista',
      ]}
    >
      <LoginPage mode="signup" />
    </MemoryRouter>,
  );
  expect(await screen.findByText('Terça Forte')).toBeTruthy();
  expect(screen.getByText('Pelada de terça')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
  await waitFor(() =>
    expect(signUp).toHaveBeenCalledWith(
      'email',
      'pass',
      'nome',
      'user',
      expect.objectContaining({
        returnTo: '/comunidades/grupo/sessoes/s/inscricao?x=1#lista',
        entryIntent: { kind: 'pelada', communityId: 'grupo', sessionId: 's' },
      }),
    ),
  );
});
it('cadastro comum não manda intenção de participação', async () => {
  signUp.mockClear();
  localStorage.setItem('volley:auth:proxima', '/convite/antigo');
  render(
    <MemoryRouter initialEntries={['/cadastro']}>
      <LoginPage mode="signup" />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
  expect(signUp).toHaveBeenCalledWith(
    'email',
    'pass',
    'nome',
    'user',
    expect.not.objectContaining({ entryIntent: expect.anything() }),
  );
});
