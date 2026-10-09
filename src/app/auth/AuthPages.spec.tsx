import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { AuthForm } from '../../components/account/AuthForm';
import type { AuthSessionState } from '@app/authSession';
import type { AuthSessionContextValue } from './useAuthSession';

// ponytail: no @testing-library/user-event in this repo's deps — fireEvent
// (already the convention in AccountSyncView.spec.tsx) drives the same inputs.

const { authSessionMock } = vi.hoisted(() => ({
  authSessionMock: { current: null as unknown as AuthSessionContextValue },
}));

vi.mock('./useAuthSession', () => ({
  useAuthSession: () => authSessionMock.current,
}));

const { authClientMock } = vi.hoisted(() => ({
  authClientMock: {
    getSession: vi.fn(),
    onSessionChange: vi.fn(),
    signIn: vi.fn(),
    signUp: vi.fn(),
    clearSignupIntent: vi.fn(),
    signInWithGoogle: vi.fn(),
    linkGoogleIdentity: vi.fn(),
    requestPasswordRecovery: vi.fn(),
    updatePassword: vi.fn(),
    getAssuranceLevel: vi.fn(),
    signOut: vi.fn(),
    signOutOthers: vi.fn(),
    enrollTotp: vi.fn(),
    verifyTotp: vi.fn(),
    isGoogleEnabled: vi.fn().mockResolvedValue(false),
  },
}));

const { playerCloudServiceMock } = vi.hoisted(() => ({
  playerCloudServiceMock: {
    isHandleAvailable: vi.fn().mockResolvedValue(true) as (handle: string) => Promise<boolean>,
  },
}));

vi.mock('@infra/supabase/playerCloudService', () => ({
  playerCloudService: playerCloudServiceMock,
}));

import {
  LoginPage,
  MfaChallengePage,
  MfaSetupPage,
  PasswordRecoveryPage,
  UsernameOnboardingPage,
} from './AuthPages';

function LocationDisplay() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search + location.hash}</div>;
}

function renderAuthPage(
  path: string,
  overrides: Partial<AuthSessionContextValue> & { state: AuthSessionState },
  locationState?: Record<string, unknown>,
  page: ReactNode = <UsernameOnboardingPage />,
) {
  authSessionMock.current = {
    session: null,
    account: null,
    authClient: authClientMock,
    retry: vi.fn(),
    completeUsername: vi.fn(),
    signOut: vi.fn(),
    ...overrides,
  };
  const initialEntries = [{ pathname: path, state: locationState }];
  return render(
    (
      <MemoryRouter initialEntries={initialEntries as unknown as string[]}>
        {page}
        <LocationDisplay />
      </MemoryRouter>
    ) as ReactNode,
  );
}

describe('AuthForm', () => {
  it('submits username with signup', async () => {
    const signUp = vi.fn().mockResolvedValue(undefined);
    render(
      <MemoryRouter>
        <AuthForm
          mode="signup"
          loading={false}
          onSignIn={vi.fn()}
          onSignUp={signUp}
          onGoogle={vi.fn()}
          onForgotPassword={vi.fn()}
        />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('Nome de exibicao'), { target: { value: 'Ana' } });
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ana-voleio' } });
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@example.com' } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'senha-segura' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    await waitFor(() =>
      expect(signUp).toHaveBeenCalledWith('ana@example.com', 'senha-segura', 'Ana', 'ana-voleio', {
        captchaToken: undefined,
      }),
    );
  });

  it('cadastro recebe o convite pelo contexto sem campo de código', async () => {
    const signUp = vi.fn().mockResolvedValue(undefined);
    render(
      <MemoryRouter>
        <AuthForm
          mode="signup"
          loading={false}
          onSignIn={vi.fn()}
          onSignUp={signUp}
          signupOptions={{ athleteInviteToken: 'token-seguro', returnTo: '/convite/ABC?pelada=s1' }}
          onGoogle={vi.fn()}
          onForgotPassword={vi.fn()}
        />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('Nome de exibicao'), { target: { value: 'Ana' } });
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ana-voleio' } });
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@example.com' } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'senha-segura' } });
    expect(screen.queryByLabelText('Código do atleta')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    await waitFor(() =>
      expect(signUp).toHaveBeenCalledWith('ana@example.com', 'senha-segura', 'Ana', 'ana-voleio', {
        athleteInviteToken: 'token-seguro',
        returnTo: '/convite/ABC?pelada=s1',
        captchaToken: undefined,
      }),
    );
  });

  it('rejects an invalid username without calling onSignUp', () => {
    const signUp = vi.fn();
    render(
      <MemoryRouter>
        <AuthForm
          mode="signup"
          loading={false}
          onSignIn={vi.fn()}
          onSignUp={signUp}
          onGoogle={vi.fn()}
          onForgotPassword={vi.fn()}
        />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@example.com' } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'senha-segura' } });
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'AB' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    expect(signUp).not.toHaveBeenCalled();
  });

  it('esconde o login com Google quando o provedor não está ativo', () => {
    render(
      <MemoryRouter>
        <AuthForm
          mode="signin"
          loading={false}
          onSignIn={vi.fn()}
          onSignUp={vi.fn()}
          onGoogle={vi.fn()}
          onForgotPassword={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('button', { name: /continuar com google/i })).toBeNull();
    expect(screen.queryByText(/ou acesse com/i)).toBeNull();
  });

  it('mostra o login com Google quando o provedor está ativo', () => {
    render(
      <MemoryRouter>
        <AuthForm
          mode="signin"
          loading={false}
          googleEnabled
          onSignIn={vi.fn()}
          onSignUp={vi.fn()}
          onGoogle={vi.fn()}
          onForgotPassword={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: /continuar com google/i })).toBeDefined();
  });
});

describe('LoginPage', () => {
  it('renders signin page with AuthForm in signin mode', () => {
    renderAuthPage(
      '/entrar',
      { state: { kind: 'anonymous' } },
      undefined,
      <LoginPage mode="signin" />,
    );
    expect(screen.getByRole('button', { name: /entrar no sistema/i })).toBeDefined();
    expect(screen.getByText('Voltar ao Painel')).toBeDefined();
  });

  it('renders signup page with AuthForm in signup mode', () => {
    renderAuthPage(
      '/cadastro',
      { state: { kind: 'anonymous' } },
      undefined,
      <LoginPage mode="signup" />,
    );
    expect(screen.getByRole('button', { name: 'Criar conta' })).toBeDefined();
  });

  it('não oferece o Google quando o Supabase diz que o provedor está desativado', async () => {
    authClientMock.isGoogleEnabled.mockResolvedValue(false);
    renderAuthPage(
      '/cadastro',
      { state: { kind: 'anonymous' } },
      undefined,
      <LoginPage mode="signup" />,
    );
    await waitFor(() => expect(authClientMock.isGoogleEnabled).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /continuar com google/i })).toBeNull();
  });

  it('oferece o Google quando o Supabase diz que o provedor está ativo', async () => {
    authClientMock.isGoogleEnabled.mockResolvedValue(true);
    renderAuthPage(
      '/entrar',
      { state: { kind: 'anonymous' } },
      undefined,
      <LoginPage mode="signin" />,
    );
    expect(await screen.findByRole('button', { name: /continuar com google/i })).toBeDefined();
  });
});

function renderOnboarding(
  overrides: {
    completeUsername?: (username: string) => Promise<void>;
    isHandleAvailable?: (handle: string) => Promise<boolean>;
  } = {},
) {
  playerCloudServiceMock.isHandleAvailable =
    overrides.isHandleAvailable ?? vi.fn().mockResolvedValue(true);
  return renderAuthPage(
    '/escolher-username',
    {
      state: { kind: 'onboarding', userId: 'u1', playerId: 'p1' },
      completeUsername: overrides.completeUsername ?? vi.fn().mockResolvedValue(undefined),
    },
    { from: { pathname: '/comunidades' } },
  );
}

describe('UsernameOnboardingPage', () => {
  it('salvar username conserva o destino do callback e não consome retorno intermediário', async () => {
    localStorage.clear();
    authSessionMock.current = {
      session: null,
      account: null,
      state: { kind: 'onboarding', userId: 'u1', playerId: 'p1' },
      authClient: authClientMock,
      retry: vi.fn(),
      completeUsername: vi.fn().mockResolvedValue(undefined),
      signOut: vi.fn(),
    };
    render(
      <MemoryRouter
        initialEntries={['/escolher-username?proxima=%2Fconvite%2FABC123%3Fpelada%3Ds1%23entrada']}
      >
        <UsernameOnboardingPage />
        <LocationDisplay />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('Nome de usuário'), { target: { value: 'ana-voleio' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    await waitFor(() =>
      expect(screen.getByTestId('location').textContent).toBe('/convite/ABC123?pelada=s1#entrada'),
    );
  });
  it('completes username onboarding and returns to intended route', async () => {
    const completeUsername = vi.fn().mockResolvedValue(undefined);
    renderOnboarding({ completeUsername });
    fireEvent.change(screen.getByLabelText(/nome de usu/i), { target: { value: 'ana-voleio' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    await waitFor(() => expect(completeUsername).toHaveBeenCalledWith('ana-voleio'));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/comunidades'));
  });

  it('recusa formato inválido sem chamar o servidor', async () => {
    const completeUsername = vi.fn();
    renderOnboarding({ completeUsername });
    fireEvent.change(screen.getByLabelText(/nome de usu/i), { target: { value: 'ab' } });
    fireEvent.click(screen.getByRole('button', { name: /continuar/i }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/3 a 30 caracteres/i);
    expect(completeUsername).not.toHaveBeenCalled();
  });

  it('avisa quando o nome de usuário já está em uso', async () => {
    renderOnboarding({ isHandleAvailable: vi.fn().mockResolvedValue(false) });
    fireEvent.change(screen.getByLabelText(/nome de usu/i), { target: { value: 'ana' } });
    expect(await screen.findByText(/já está em uso/i)).toBeTruthy();
  });

  it('confirma quando está livre', async () => {
    renderOnboarding({ isHandleAvailable: vi.fn().mockResolvedValue(true) });
    fireEvent.change(screen.getByLabelText(/nome de usu/i), { target: { value: 'ana' } });
    expect(await screen.findByText(/dispon/i)).toBeTruthy();
  });
});

describe('MfaSetupPage', () => {
  beforeEach(() => {
    authClientMock.enrollTotp.mockReset();
    authClientMock.verifyTotp.mockReset();
  });

  it('enrolls, shows the QR code and verifies the first code before returning to route', async () => {
    const retry = vi.fn().mockResolvedValue(undefined);
    authClientMock.enrollTotp.mockResolvedValue({
      factorId: 'factor-1',
      qrCode: 'data:image/png;base64,qr',
      secret: 'SECRET123',
    });
    authClientMock.verifyTotp.mockResolvedValue(undefined);
    renderAuthPage(
      '/configurar-mfa',
      { state: { kind: 'mfa_setup_required', userId: 'u1' } as unknown as AuthSessionState, retry },
      { from: { pathname: '/comunidades' } },
      <MfaSetupPage />,
    );
    await waitFor(() =>
      expect((screen.getByAltText(/QR code/i) as HTMLImageElement).getAttribute('src')).toBe(
        'data:image/png;base64,qr',
      ),
    );
    fireEvent.change(screen.getByLabelText('Código de 6 dígitos'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ativar' }));
    await waitFor(() =>
      expect(authClientMock.verifyTotp).toHaveBeenCalledWith('123456', 'factor-1'),
    );
    // verifyTotp alone doesn't move the provider's state forward (see
    // AuthSessionProvider.spec.tsx) — MfaSetupPage must call retry() itself.
    await waitFor(() => expect(retry).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/comunidades'));
  });

  it('surfaces an enrollment failure instead of spinning forever', async () => {
    // Regressao: com MFA obrigatorio esta pagina e o unico caminho para
    // master/programmer/owner/admin. Enquanto o erro so era renderizado dentro do
    // formulario (que depende de enrollment), uma falha de enroll deixava a tela presa
    // no spinner "Carregando sessão..." e trancava a conta fora do app.
    authClientMock.enrollTotp.mockRejectedValue(
      new Error('A factor with the friendly name "" for this user already exists'),
    );
    renderAuthPage(
      '/configurar-mfa',
      {
        state: { kind: 'mfa_setup_required', userId: 'u1' } as unknown as AuthSessionState,
        retry: vi.fn(),
      },
      undefined,
      <MfaSetupPage />,
    );
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/tente de novo/i));
    expect(screen.queryByText(/carregando sess/i)).toBeNull();
    expect(screen.getByRole('button', { name: /tentar novamente/i })).toBeTruthy();
  });

  it('shows a recoverable error for an invalid code', async () => {
    authClientMock.enrollTotp.mockResolvedValue({
      factorId: 'factor-1',
      qrCode: 'data:image/png;base64,qr',
      secret: 'SECRET123',
    });
    authClientMock.verifyTotp.mockRejectedValue(new Error('Código inválido.'));
    renderAuthPage(
      '/configurar-mfa',
      { state: { kind: 'mfa_setup_required', userId: 'u1' } as unknown as AuthSessionState },
      undefined,
      <MfaSetupPage />,
    );
    await waitFor(() => expect(screen.getByAltText(/QR code/i)).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Código de 6 dígitos'), { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ativar' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Código inválido.'));
  });
});

describe('MfaChallengePage', () => {
  beforeEach(() => {
    authClientMock.enrollTotp.mockReset();
    authClientMock.verifyTotp.mockReset();
  });

  it('verifies a valid challenge code, retries the session and returns to route', async () => {
    const retry = vi.fn().mockResolvedValue(undefined);
    authClientMock.verifyTotp.mockResolvedValue(undefined);
    renderAuthPage(
      '/confirmar-mfa',
      { state: { kind: 'mfa_required', userId: 'u1' } as unknown as AuthSessionState, retry },
      { from: { pathname: '/comunidades' } },
      <MfaChallengePage />,
    );
    fireEvent.change(screen.getByLabelText('Código de 6 dígitos'), { target: { value: '654321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(authClientMock.verifyTotp).toHaveBeenCalledWith('654321'));
    await waitFor(() => expect(retry).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/comunidades'));
  });

  it('shows a recoverable error for an invalid challenge code', async () => {
    const retry = vi.fn();
    authClientMock.verifyTotp.mockRejectedValue(new Error('Código inválido.'));
    renderAuthPage(
      '/confirmar-mfa',
      { state: { kind: 'mfa_required', userId: 'u1' } as unknown as AuthSessionState, retry },
      undefined,
      <MfaChallengePage />,
    );
    fireEvent.change(screen.getByLabelText('Código de 6 dígitos'), { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Código inválido.'));
    expect(retry).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Código de 6 dígitos')).toBeTruthy();
  });

  it('offers enrollment when there is no verified factor yet, then completes and returns to route', async () => {
    const retry = vi.fn().mockResolvedValue(undefined);
    authClientMock.verifyTotp
      .mockRejectedValueOnce(new Error('Nenhum fator TOTP verificado.'))
      .mockResolvedValueOnce(undefined);
    authClientMock.enrollTotp.mockResolvedValue({
      factorId: 'factor-1',
      qrCode: 'data:image/png;base64,qr',
      secret: 'SECRET123',
    });
    renderAuthPage(
      '/confirmar-mfa',
      { state: { kind: 'mfa_required', userId: 'u1' } as unknown as AuthSessionState, retry },
      { from: { pathname: '/comunidades' } },
      <MfaChallengePage />,
    );
    fireEvent.change(screen.getByLabelText('Código de 6 dígitos'), { target: { value: '111111' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(authClientMock.enrollTotp).toHaveBeenCalled());
    await waitFor(() =>
      expect((screen.getByAltText(/QR code/i) as HTMLImageElement).getAttribute('src')).toBe(
        'data:image/png;base64,qr',
      ),
    );
    fireEvent.change(screen.getByLabelText('Código de 6 dígitos'), { target: { value: '222222' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ativar' }));
    await waitFor(() =>
      expect(authClientMock.verifyTotp).toHaveBeenLastCalledWith('222222', 'factor-1'),
    );
    await waitFor(() => expect(retry).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/comunidades'));
  });
});

describe('PasswordRecoveryPage', () => {
  beforeEach(() => {
    authClientMock.requestPasswordRecovery.mockReset();
    authClientMock.updatePassword.mockReset();
    authClientMock.signOutOthers.mockReset();
  });

  it('sends a recovery email when there is no active session', async () => {
    authClientMock.requestPasswordRecovery.mockResolvedValue(undefined);
    renderAuthPage(
      '/recuperar-senha',
      { state: { kind: 'anonymous' }, session: null },
      undefined,
      <PasswordRecoveryPage />,
    );
    fireEvent.change(screen.getByLabelText('E-mail'), {
      target: { value: 'ana@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar recuperacao' }));
    await waitFor(() =>
      expect(authClientMock.requestPasswordRecovery).toHaveBeenCalledWith(
        'ana@example.com',
        undefined,
      ),
    );
    await waitFor(() => expect(screen.getByText('Confira seu e-mail.')).toBeTruthy());
    expect(authClientMock.updatePassword).not.toHaveBeenCalled();
  });

  it('shows the set-new-password form and calls updatePassword when a recovery session is present', async () => {
    authClientMock.updatePassword.mockResolvedValue(undefined);
    authClientMock.signOutOthers.mockResolvedValue(undefined);
    renderAuthPage(
      '/recuperar-senha',
      {
        state: { kind: 'ready' } as unknown as AuthSessionState,
        session: {} as unknown as AuthSessionContextValue['session'],
      },
      undefined,
      <PasswordRecoveryPage />,
    );
    expect(screen.queryByLabelText('E-mail')).toBeNull();
    fireEvent.change(screen.getByLabelText('Nova senha'), {
      target: { value: 'nova-senha-forte' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
    await waitFor(() =>
      expect(authClientMock.updatePassword).toHaveBeenCalledWith('nova-senha-forte'),
    );
    await waitFor(() => expect(screen.getByText('Senha atualizada com sucesso.')).toBeTruthy());
    expect(authClientMock.requestPasswordRecovery).not.toHaveBeenCalled();
    expect(authClientMock.signOutOthers).toHaveBeenCalledTimes(1);
  });

  it('still shows the success message when signOutOthers rejects', async () => {
    authClientMock.updatePassword.mockResolvedValue(undefined);
    authClientMock.signOutOthers.mockRejectedValue(new Error('network error'));
    renderAuthPage(
      '/recuperar-senha',
      {
        state: { kind: 'ready' } as unknown as AuthSessionState,
        session: {} as unknown as AuthSessionContextValue['session'],
      },
      undefined,
      <PasswordRecoveryPage />,
    );
    fireEvent.change(screen.getByLabelText('Nova senha'), {
      target: { value: 'nova-senha-forte' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
    await waitFor(() => expect(authClientMock.signOutOthers).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText('Senha atualizada com sucesso.')).toBeTruthy());
  });
});
