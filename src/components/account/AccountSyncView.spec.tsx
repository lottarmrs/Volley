import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AccountSyncView } from './AccountSyncView';
import { buildAccountSyncViewContract } from '@app/screens/accountSyncView/accountSyncViewContract';
import type { AccountSyncViewContractInput } from '@app/screens/accountSyncView/accountSyncViewContract';

function renderAccount(overrides: Partial<AccountSyncViewContractInput> = {}) {
  const defaults: AccountSyncViewContractInput = {
    user: { id: 'user-1', email: 'ana@example.com' },
    profile: {
      id: 'user-1',
      name: 'Ana',
      email: 'ana@example.com',
      role: 'user',
      createdAt: '2026-07-07T12:00:00.000Z',
      updatedAt: '2026-07-07T12:00:00.000Z',
    },
    loading: false,
    isSupabaseConfigured: true,
    isOnline: true,
    lastRefreshedAt: null,
    refreshing: false,
    onRefreshCloudData: vi.fn().mockResolvedValue(undefined),
    onSignOut: vi.fn().mockResolvedValue(undefined),
    onLinkGoogleIdentity: vi.fn().mockResolvedValue(undefined),
  };
  const contract = buildAccountSyncViewContract({ ...defaults, ...overrides });
  return render(
    <MemoryRouter>
      <AccountSyncView contract={contract} />
    </MemoryRouter>,
  );
}

describe('AccountSyncView online status', () => {
  it('shows Nuvem em Tempo Real connected status when online', () => {
    renderAccount({ isOnline: true });

    expect(screen.getByText('Nuvem em Tempo Real')).toBeTruthy();
    expect(screen.getByText('Conectado · dados sincronizados automaticamente')).toBeTruthy();
  });

  it('shows offline warning status when offline', () => {
    renderAccount({ isOnline: false });

    expect(screen.getByText('Sem conexão')).toBeTruthy();
    expect(screen.getByText('Sem conexão · alterações exigem internet')).toBeTruthy();
  });

  it('shows last refreshed timestamp when available', () => {
    const iso = '2026-12-21T15:30:00.000Z';
    renderAccount({ lastRefreshedAt: iso });

    expect(screen.getByText(/Última atualização:/i)).toBeTruthy();
  });

  it('disables manual refresh and ignores Ctrl+S when offline', () => {
    const onRefreshCloudData = vi.fn().mockResolvedValue(undefined);
    renderAccount({ isOnline: false, onRefreshCloudData });

    const refreshButton = screen.getByRole('button', { name: /Atualizar dados da nuvem/i });
    expect(refreshButton.hasAttribute('disabled')).toBe(true);

    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    fireEvent.keyDown(window, { key: 's', metaKey: true });
    expect(onRefreshCloudData).not.toHaveBeenCalled();
  });

  it('calls onRefreshCloudData when clicking Atualizar dados da nuvem or pressing Ctrl+S', async () => {
    const onRefreshCloudData = vi.fn().mockResolvedValue(undefined);
    renderAccount({ onRefreshCloudData });

    const refreshButton = screen.getByRole('button', { name: /Atualizar dados da nuvem/i });
    expect(refreshButton.className).toContain('min-h-[44px]');
    fireEvent.click(refreshButton);
    await waitFor(() => expect(onRefreshCloudData).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(refreshButton.hasAttribute('disabled')).toBe(false));

    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(onRefreshCloudData).toHaveBeenCalledTimes(2));
  });

  it('links to the MFA setup page', () => {
    renderAccount();

    const link = screen.getByRole('link', {
      name: /Autenticação|Configurar/i,
    }) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/configurar-mfa');
    expect(link.className).toContain('min-h-[44px]');
  });

  it('links to the password change page', () => {
    renderAccount();

    const link = screen.getByRole('link', {
      name: /Alterar senha/i,
    }) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/recuperar-senha');
    expect(link.className).toContain('min-h-[44px]');
  });

  it('esconde Vincular Google quando o provedor não está ativo', () => {
    renderAccount();

    expect(screen.queryByRole('button', { name: /vincular google/i })).toBeNull();
  });

  it('mostra Vincular Google quando o provedor está ativo', () => {
    renderAccount({ googleEnabled: true });

    const btn = screen.getByRole('button', { name: /vincular google/i });
    expect(btn).toBeTruthy();
    expect(btn.className).toContain('min-h-[44px]');
  });

  it('explica que o app exige base online quando o Supabase não está configurado', () => {
    renderAccount({ isSupabaseConfigured: false });

    expect(
      screen.getByText(/Este aplicativo funciona exclusivamente conectado à base online/i),
    ).toBeTruthy();
    expect(screen.getByText('VITE_SUPABASE_URL')).toBeTruthy();
    expect(screen.getByText('VITE_SUPABASE_PUBLISHABLE_KEY')).toBeTruthy();
    expect(screen.queryByText(/100% local/i)).toBeNull();
    expect(screen.queryByText(/backup em nuvem/i)).toBeNull();
  });
});
