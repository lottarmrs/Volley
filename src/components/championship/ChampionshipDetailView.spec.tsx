import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserRouter } from 'react-router';
import { ChampionshipDetailView } from './ChampionshipDetailView';

const { spies, acesso, sessaoMock, authMock, ligaOnlineMock, realtimeSpy } = vi.hoisted(() => ({
  acesso: { canEditRules: true },
  sessaoMock: { allowed: false },
  authMock: { userId: 'u-admin', playerId: 'p-admin' },
  ligaOnlineMock: { online: true },
  realtimeSpy: vi.fn(),
  spies: {
    refresh: vi.fn(async () => undefined),
    createRequestOnline: vi.fn(async () => ({ ok: true, value: undefined })),
    respondRequestOnline: vi.fn(async () => ({ ok: true, value: undefined })),
    decideRequestOnline: vi.fn(async () => ({ ok: true, value: undefined })),
    setTeamCourtPositions: vi.fn(async () => ({ ok: true, value: undefined })),
    deleteChampionshipOnline: vi.fn(async () => ({ ok: true, value: undefined })),
    materializeChampionshipRound: vi.fn(async () => ({ ok: true, value: { sessionId: 's-new' } })),
    openChampionshipRoundSession: vi.fn(() => ({ ok: true, value: undefined })),
  },
}));

vi.mock('../../hooks/useCommunityPermissions', () => ({
  useCommunityPermissions: () => acesso,
}));

vi.mock('../../hooks/useCanManageSessions', () => ({
  useCanManageSessions: () => ({ allowed: sessaoMock.allowed, pending: false }),
}));

vi.mock('../../hooks/useChampionshipRealtime', () => ({
  useChampionshipRealtime: realtimeSpy,
}));

vi.mock('../../app/shellContext', () => ({
  useShell: () => ({
    comm: {
      communities: [{ id: 'comm-1', cloudId: 'comm-cloud-1', name: 'Vôlei de Terça' }],
    },
    play: {
      players: [
        { id: 'p1', nome: 'Ana Silva', apelido: 'Ana', userId: 'u-cap-a' },
        { id: 'p2', nome: 'Bruno Costa', apelido: 'Bruno', userId: 'u-cap-b' },
        { id: 'p3', nome: 'Clara Mendes', apelido: 'Clara', userId: 'u-member' },
      ],
    },
    championships: {
      online: ligaOnlineMock.online,
      refresh: spies.refresh,
      championships: [
        {
          id: 'champ-1',
          cloudId: 'champ-cloud-1',
          communityId: 'comm-1',
          name: 'Liga de Ouro',
          format: 'round_robin',
          classificationPoints: { win: 3, loss: 0 },
          recurrenceRule: { daysOfWeek: [2], time: '20:00', startDate: '2026-08-01' },
          createdAt: '2026-08-01T00:00:00.000Z',
        },
      ],
      championshipTeams: [
        {
          id: 't1',
          championshipId: 'champ-1',
          name: 'Águias',
          playerIds: ['p1', 'p3'],
          captainPlayerId: 'p1',
          courtPositions: { p1: 1, p3: 4 },
        },
        {
          id: 't2',
          championshipId: 'champ-1',
          name: 'Leões',
          playerIds: ['p2'],
          captainPlayerId: 'p2',
          courtPositions: { p2: 2 },
        },
        {
          id: 't3',
          championshipId: 'champ-1',
          name: 'Tigres',
          playerIds: [],
        },
      ],
      championshipRounds: [
        {
          id: 'r1',
          championshipId: 'champ-1',
          round: 1,
          teamAId: 't1',
          teamBId: 't2',
          scheduledDate: '2026-08-01T20:00',
          skipped: false,
        },
        {
          id: 'r2',
          championshipId: 'champ-1',
          round: 1,
          teamAId: 't1',
          teamBId: 't2',
          scheduledDate: '2026-08-02T20:00',
          skipped: false,
          sessionId: 's-live',
        },
        {
          id: 'r3',
          championshipId: 'champ-1',
          round: 1,
          teamAId: 't2',
          teamBId: 't3',
          scheduledDate: '2026-08-03T20:00',
          skipped: false,
          sessionId: 's-done',
        },
        {
          id: 'r4',
          championshipId: 'champ-1',
          round: 2,
          teamAId: 't2',
          teamBId: 't3',
          scheduledDate: '2026-08-09T20:00',
          skipped: false,
        },
      ],
      championshipRequests: [
        {
          id: 'req-1',
          championshipId: 'champ-1',
          kind: 'reschedule_round',
          status: 'pending',
          requestedByPlayerId: 'p1',
          requestedByTeamId: 't1',
          roundId: 'r1',
          proposedDate: '2026-09-02T20:00',
          createdAt: '2026-08-17T00:00:00.000Z',
          updatedAt: '2026-08-17T00:00:00.000Z',
        },
      ],
      createRequestOnline: spies.createRequestOnline,
      respondRequestOnline: spies.respondRequestOnline,
      decideRequestOnline: spies.decideRequestOnline,
      setTeamCourtPositions: spies.setTeamCourtPositions,
      deleteChampionshipOnline: spies.deleteChampionshipOnline,
    },
    sess: {
      teams: [],
      games: [],
      pointEvents: [],
      sessions: [
        { id: 's-live', communityId: 'comm-1', status: 'active' },
        { id: 's-done', communityId: 'comm-1', status: 'finished' },
      ],
    },
    auth: {
      user: { id: authMock.userId },
      state: authMock.playerId
        ? {
            kind: 'ready',
            userId: authMock.userId,
            account: {
              state: 'ready',
              playerId: authMock.playerId,
              username: 'tester',
              requiresAal2: false,
              profile: {
                id: authMock.userId,
                name: 'Tester',
                email: 'tester@example.com',
                role: 'user',
                createdAt: '',
                updatedAt: '',
              },
            },
          }
        : { kind: 'anonymous' },
    },
    materializeChampionshipRound: spies.materializeChampionshipRound,
    openChampionshipRoundSession: spies.openChampionshipRoundSession,
    deleteChampionshipAggregate: spies.deleteChampionshipOnline,
  }),
}));

function renderDetail() {
  return render(
    <BrowserRouter>
      <ChampionshipDetailView championshipId="champ-1" />
    </BrowserRouter>,
  );
}

describe('ChampionshipDetailView', () => {
  beforeEach(() => {
    spies.refresh.mockClear();
    spies.createRequestOnline.mockReset();
    spies.createRequestOnline.mockResolvedValue({ ok: true, value: undefined });
    spies.respondRequestOnline.mockReset();
    spies.respondRequestOnline.mockResolvedValue({ ok: true, value: undefined });
    spies.decideRequestOnline.mockReset();
    spies.decideRequestOnline.mockResolvedValue({ ok: true, value: undefined });
    spies.setTeamCourtPositions.mockReset();
    spies.setTeamCourtPositions.mockResolvedValue({ ok: true, value: undefined });
    spies.deleteChampionshipOnline.mockReset();
    spies.deleteChampionshipOnline.mockResolvedValue({ ok: true, value: undefined });
    spies.materializeChampionshipRound.mockReset();
    spies.materializeChampionshipRound.mockResolvedValue({
      ok: true,
      value: { sessionId: 's-new' },
    });
    spies.openChampionshipRoundSession.mockClear();
    realtimeSpy.mockClear();
    window.history.pushState({}, '', '/');
    acesso.canEditRules = true;
    sessaoMock.allowed = false;
    authMock.userId = 'u-admin';
    authMock.playerId = 'p-admin';
    ligaOnlineMock.online = true;
  });

  it('assina realtime da liga e renderiza tabela de classificação', () => {
    renderDetail();
    expect(realtimeSpy).toHaveBeenCalledWith('champ-cloud-1', expect.any(Function));
    expect(screen.getByText('Liga de Ouro')).toBeTruthy();
    expect(screen.getByText('Águias')).toBeTruthy();
    expect(screen.getByText('Aproveit.')).toBeTruthy();
  });

  it('mostra a aba de governança com a solicitação pendente e suas ações para admin', async () => {
    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click(screen.getByRole('button', { name: /governança/i }));

    expect(screen.getByText('Aguardando adversário')).toBeTruthy();
    expect(screen.getByRole('button', { name: /adversário aceita/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /aprovar e remarcar/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /recusar/i })).toBeTruthy();
  });

  it('aprovar chama decideRequestOnline com approve', async () => {
    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click(screen.getByRole('button', { name: /governança/i }));
    await user.click(screen.getByRole('button', { name: /aprovar e remarcar/i }));

    expect(spies.decideRequestOnline).toHaveBeenCalledWith('req-1', 'approve', 'u-admin');
  });

  it('o formulário recusa um pedido sem rodada, equipe ou data', async () => {
    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click(screen.getByRole('button', { name: /governança/i }));
    await user.click(screen.getByRole('button', { name: /registrar solicitação/i }));

    expect(screen.getByRole('alert').textContent).toMatch(/escolha a rodada/i);
    expect(spies.createRequestOnline).not.toHaveBeenCalled();
  });

  it('preenchido, o formulário chama createRequestOnline', async () => {
    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click(screen.getByRole('button', { name: /governança/i }));
    await user.selectOptions(screen.getByLabelText(/^rodada$/i), 'r1');
    await user.selectOptions(screen.getByLabelText(/equipe solicitante/i), 't1');
    await user.type(screen.getByLabelText(/nova data/i), '2026-09-15T20:00');
    await user.click(screen.getByRole('button', { name: /registrar solicitação/i }));

    expect(spies.createRequestOnline).toHaveBeenCalledWith(
      expect.objectContaining({
        championshipId: 'champ-1',
        kind: 'reschedule_round',
        roundId: 'r1',
        requestedByTeamId: 't1',
      }),
    );
  });

  it('mostra o estado real de cada rodada: agendada, em andamento e realizada', async () => {
    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click(screen.getByRole('button', { name: /calendário de rodadas/i }));

    expect(screen.getAllByText('Agendado')).toHaveLength(1);
    expect(screen.getAllByText('Em andamento')).toHaveLength(1);
    expect(screen.getAllByText('Realizado')).toHaveLength(1);
  });

  it('materializar pede a sessão ao shell e mostra a recusa sem sair da liga', async () => {
    spies.materializeChampionshipRound.mockResolvedValueOnce({
      ok: false,
      error: {
        kind: 'product',
        code: 'conflict',
        message: 'Já existe uma sessão em andamento. Encerre-a antes de jogar esta rodada.',
        recoverable: false,
      },
    } as never);
    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click(screen.getByRole('button', { name: /calendário de rodadas/i }));
    await user.click(screen.getByRole('button', { name: /jogar esta partida/i }));

    expect(spies.materializeChampionshipRound).toHaveBeenCalledWith('r1');
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /já existe uma sessão em andamento/i,
    );
  });

  it('ver sessão abre a sessão da rodada pelo shell', async () => {
    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click(screen.getByRole('button', { name: /calendário de rodadas/i }));
    await user.click(screen.getAllByRole('button', { name: /ver pelada/i })[0]);

    expect(spies.openChampionshipRoundSession).toHaveBeenCalledWith('r2');
    expect(window.location.pathname).not.toMatch(/\/sessoes\//);
  });

  it('ORGANIZER (canManageSessions sem canEditRules) inicia partida e aprova pedido, mas não exclui a liga', async () => {
    acesso.canEditRules = false;
    sessaoMock.allowed = true;
    authMock.userId = 'u-org';
    authMock.playerId = 'p-org';
    const user = userEvent.setup({ delay: null });
    renderDetail();

    expect(screen.queryByRole('button', { name: /excluir liga/i })).toBeNull();

    await user.click(screen.getByRole('button', { name: /calendário de rodadas/i }));
    expect(screen.getByRole('button', { name: /jogar esta partida/i })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /governança/i }));
    expect(screen.getByRole('button', { name: /aprovar e remarcar/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /recusar/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /adversário aceita/i })).toBeNull();
  });

  it('capitão do Time A vê formulário travado ao próprio time e rodadas, edita só a própria escalação e não aceita o próprio pedido', async () => {
    acesso.canEditRules = false;
    sessaoMock.allowed = false;
    authMock.userId = 'u-cap-a';
    authMock.playerId = 'p1';
    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click(screen.getByRole('button', { name: /governança/i }));

    const equipeSelect = screen.getByLabelText(/equipe solicitante/i) as HTMLSelectElement;
    expect(equipeSelect.value).toBe('t1');
    expect(Array.from(equipeSelect.options).map((o) => o.value)).toEqual(['t1']);

    const rodadaSelect = screen.getByLabelText(/^rodada$/i) as HTMLSelectElement;
    expect(Array.from(rodadaSelect.options).map((o) => o.value)).toEqual(['', 'r1']);

    expect(screen.queryByRole('button', { name: /adversário aceita/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /aprovar e remarcar/i })).toBeNull();

    await user.click(screen.getByRole('button', { name: /elencos & quadra/i }));
    expect(screen.getByText(/capitão:/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /salvar escalação/i })).toBeTruthy();

    await user.selectOptions(screen.getByLabelText(/ana/i), '4');
    await user.click(screen.getByRole('button', { name: /salvar escalação/i }));

    await waitFor(() => {
      expect(spies.setTeamCourtPositions).toHaveBeenCalledWith('t1', {
        p1: 4,
        p3: 1,
      });
    });

    await user.selectOptions(screen.getByLabelText(/selecione a equipe/i), 't2');
    expect(screen.queryByRole('button', { name: /salvar escalação/i })).toBeNull();
  });

  it('capitão do Time B (adversário) vê Adversário aceita e chama respondRequestOnline', async () => {
    acesso.canEditRules = false;
    sessaoMock.allowed = false;
    authMock.userId = 'u-cap-b';
    authMock.playerId = 'p2';
    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click(screen.getByRole('button', { name: /governança/i }));
    await user.click(screen.getByRole('button', { name: /adversário aceita/i }));

    expect(spies.respondRequestOnline).toHaveBeenCalledWith('req-1', 'accept', 'p2');
  });

  it('membro comum vê a liga em modo leitura sem controles de criação, escalação, partida ou aprovação', async () => {
    acesso.canEditRules = false;
    sessaoMock.allowed = false;
    authMock.userId = 'u-member';
    authMock.playerId = 'p3';
    const user = userEvent.setup({ delay: null });
    renderDetail();

    expect(screen.queryByRole('button', { name: /excluir liga/i })).toBeNull();

    await user.click(screen.getByRole('button', { name: /calendário de rodadas/i }));
    expect(screen.queryByRole('button', { name: /jogar esta partida/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /ver pelada/i })).toBeNull();

    await user.click(screen.getByRole('button', { name: /elencos & quadra/i }));
    expect(screen.queryByRole('button', { name: /salvar escalação/i })).toBeNull();

    await user.click(screen.getByRole('button', { name: /governança/i }));
    expect(screen.queryByText(/pedir remarcação de rodada/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /registrar solicitação/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /adversário aceita/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /aprovar e remarcar/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /recusar/i })).toBeNull();
  });

  it('mostra erro se excluir liga falhar na nuvem e não navega', async () => {
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
    spies.deleteChampionshipOnline.mockResolvedValueOnce({
      ok: false,
      error: {
        kind: 'product',
        code: 'forbidden',
        message: 'Sem permissão para excluir esta liga.',
      },
    } as never);
    const user = userEvent.setup({ delay: null });
    renderDetail();

    await user.click(screen.getByRole('button', { name: /excluir liga/i }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/sem permissão para excluir/i);
  });
});
