import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { it, expect, vi } from 'vitest';
import { AuthForm } from './AuthForm';

it('aceita o nome de usuário no login sem exigir e-mail', () => {
  const signIn = vi.fn();
  render(
    <MemoryRouter>
      <AuthForm
        mode="signin"
        loading={false}
        onSignIn={signIn}
        onSignUp={vi.fn()}
        onGoogle={vi.fn()}
        onForgotPassword={vi.fn()}
      />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByLabelText(/usuário ou e-mail/i), { target: { value: ' Teste ' } });
  fireEvent.change(screen.getByLabelText('Senha', { selector: 'input' }), {
    target: { value: 'senha-segura' },
  });
  fireEvent.click(screen.getByRole('button', { name: /^entrar no sistema$/i }));
  expect(signIn).toHaveBeenCalledWith('teste', 'senha-segura', undefined);
});
it('aba de cadastro preserva a rota pessoal que fornece o token', () => {
  render(
    <MemoryRouter>
      <AuthForm
        mode="signup"
        loading={false}
        onSignIn={vi.fn()}
        onSignUp={vi.fn()}
        onGoogle={vi.fn()}
        onForgotPassword={vi.fn()}
        signupTo="/cadastro/atleta/token"
        signupOptions={{ athleteInviteToken: 'token', returnTo: '/cadastro/atleta/token' }}
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: /criar conta/i })).toHaveProperty(
    'pathname',
    '/cadastro/atleta/token',
  );
});
