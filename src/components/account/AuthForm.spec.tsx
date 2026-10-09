import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { it, expect, vi } from 'vitest';
import { AuthForm } from './AuthForm';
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
