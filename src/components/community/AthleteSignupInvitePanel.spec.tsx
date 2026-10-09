import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { AthleteSignupInvitePanel } from './AthleteSignupInvitePanel';
import type { InvitationGateway } from '@shared/types';
import { shareMessage } from '@logic/share';
vi.mock('@logic/share', () => ({ shareMessage: vi.fn(async () => 'shared') }));
const gateway = () =>
  ({
    issueAthlete: vi.fn(async () => ({
      id: 'i',
      token: 'token-1',
      expiresAt: '2026-10-16T12:00:00Z',
    })),
  }) as unknown as InvitationGateway;
describe('AthleteSignupInvitePanel', () => {
  it('sem permissão ou ids cloud não permite gerar', () => {
    const { rerender } = render(
      <AthleteSignupInvitePanel communityId="c" playerId="p" canIssue={false} />,
    );
    expect(screen.queryByRole('button', { name: 'Gerar convite' })).toBeNull();
    rerender(<AthleteSignupInvitePanel communityId="" playerId="p" canIssue />);
    expect(screen.queryByRole('button', { name: 'Gerar convite' })).toBeNull();
  });
  it('gerar exige toque separado para compartilhar e regenerar confirma a troca', async () => {
    vi.mocked(shareMessage).mockClear();
    const g = gateway();
    render(<AthleteSignupInvitePanel communityId="c" playerId="p" canIssue gateway={g} />);
    fireEvent.click(screen.getByRole('button', { name: 'Gerar convite' }));
    const share = await screen.findByRole('button', { name: 'Compartilhar convite' });
    expect(g.issueAthlete).toHaveBeenCalledWith('c', 'p');
    expect(shareMessage).not.toHaveBeenCalled();
    fireEvent.click(share);
    await waitFor(() =>
      expect(shareMessage).toHaveBeenCalledWith(
        expect.objectContaining({ text: expect.stringContaining('/cadastro/atleta/token-1') }),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Gerar novo convite' }));
    expect(g.issueAthlete).toHaveBeenCalledTimes(1);
    vi.mocked(g.issueAthlete).mockResolvedValue({
      id: 'j',
      token: 'token-2',
      expiresAt: '2026-10-16T13:00:00Z',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar novo convite' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Link do convite')).toHaveProperty(
        'value',
        expect.stringContaining('token-2'),
      ),
    );
  });
  it('erro não promete link e deixa tentar novamente', async () => {
    const g = gateway();
    vi.mocked(g.issueAthlete).mockRejectedValue(new Error('SQL'));
    render(<AthleteSignupInvitePanel communityId="c" playerId="p" canIssue gateway={g} />);
    fireEvent.click(screen.getByRole('button', { name: 'Gerar convite' }));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      expect.stringContaining('Não foi possível gerar'),
    );
    expect(screen.queryByLabelText('Link do convite')).toBeNull();
    expect(screen.getByRole('button', { name: 'Gerar convite' })).toBeTruthy();
  });
});
