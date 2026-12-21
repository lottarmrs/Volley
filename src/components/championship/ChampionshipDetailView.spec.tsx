import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserRouter } from 'react-router';
import { ChampionshipDetailView } from './ChampionshipDetailView';

const { spies, acesso, sessaoMock, authMock, ligaOnlineMock, realtimeSpy, fixture } = vi.hoisted(
  () => ({
    acesso: { canEditRules: true },
    sessaoMock: { allowed: false },
    authMock: { userId: 'u-admin', playerId: 'p-admin' },
    ligaOnlineMock: { online: true },
    realtimeSpy: vi.fn(),
    fixture: {
      championshipPatch: {} as Record<string, unknown>,
      roundsOverride: null as Record<string, unknown>[] | null,
      teamsOverride: null as Record<string, unknown>[] | null,
      sessionTeams: [] as Record<string, unknown>[],
      games: [] as Record<string, unknown>[],
      sessions: null as Record<string, unknown>[] | null,
    },
    spies: {
      refresh: vi.fn(async () => undefined),
      createRequestOnline: vi.fn(async () => ({ ok: true, value: undefined })),
      respondRequestOnline: vi.fn(async () => ({ ok: true, value: undefined })),
      decideRequestOnline: vi.fn(async () => ({ ok: true, value: undefined })),
      setTeamCourtPositions: vi.fn(async () => ({ ok: true, value: undefined })),
      deleteChampionshipOnline: vi.fn(async () => ({ ok: true, value: undefined })),
      materializeChampionshipRound: vi.fn(async () => ({
        ok: true,
        value: { sessionId: 's-new' },
      })),
      recordChampionshipRoundWalkover: vi.fn(async () => ({
        ok: true,
        value: { sessionId: 's-wo' },
      })),
      syncChampionshipPlayoffs: vi.fn(async () => ({ ok: true, value: { updated: true } })),
      openChampionshipRoundSession: vi.fn(() => ({ ok: true, value: undefined })),
    },
  }),
);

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
          ...fixture.championshipPatch,
        },
      ],
      championshipTeams: fixture.teamsOverride ?? [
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
      championshipRounds: fixture.roundsOverride ?? [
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
      teams: fixture.sessionTeams,
      games: fixture.games,
      pointEvents: [],
      sessions: fixture.sessions ?? [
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
    recordChampionshipRoundWalkover: spies.recordChampionshipRoundWalkover,
    syncChampionshipPlayoffs: spies.syncChampionshipPlayoffs,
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
    spies.recordChampionshipRoundWalkover.mockReset();
    spies.recordChampionshipRoundWalkover.mockResolvedValue({
      ok: true,
      value: { sessionId: 's-wo' },
    });
    spies.syncChampionshipPlayoffs.mockReset();
    spies.syncChampionshipPlayoffs.mockResolvedValue({
      ok: true,
      value: { updated: true },
    });
    spies.openChampionshipRoundSession.mockClear();
    realtimeSpy.mockClear();
    fixture.championshipPatch = {};
    fixture.roundsOverride = null;
    fixture.teamsOverride = null;
    fixture.sessionTeams = [];
    fixture.games = [];
    fixture.sessions = null;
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

  describe('regulamento CBV, janela reserva, finais e W.O.', () => {
    const regulation9Weeks = {
      setTargets: [25, 25, 15],
      tieBreakMethod: 'direct_3',
      gamesPerWeek: 2,
      slotTimes: ['20:00', '21:05'],
      preventConsecutiveByes: true,
      includeReserveSlot: true,
      playoffs: { enabled: true, thirdPlace: true, final: true },
      standingsRules: ['wins', 'classificationPoints', 'setAverage', 'pointAverage', 'headToHead'],
      walkoverScore: { setsWon: 2, setPoints: 25 },
    };

    const points9Weeks = {
      win: 3,
      loss: 0,
      win20: 3,
      loss02: 0,
      win21: 2,
      loss12: 1,
      walkoverWin: 3,
      walkoverLoss: 0,
    };

    it('renderiza tabela CBV com V, Pts, Sets (SP/SC), SA (incluindo ∞), PP/PC e PA', () => {
      fixture.championshipPatch = {
        regulation: regulation9Weeks,
        classificationPoints: points9Weeks,
      };
      fixture.sessionTeams = [
        { id: 'st-1', championshipTeamId: 't1' },
        { id: 'st-2', championshipTeamId: 't2' },
        { id: 'st-3', championshipTeamId: 't3' },
      ];
      fixture.games = [
        {
          id: 'g1',
          sessionId: 's1',
          type: 'tournament',
          sequenceNumber: 1,
          round: 1,
          stage: 'group',
          groupId: null,
          teamAId: 'st-1',
          teamBId: 'st-2',
          scoreA: 25,
          scoreB: 15,
          sets: [
            { setNumber: 1, scoreA: 25, scoreB: 15 },
            { setNumber: 2, scoreA: 25, scoreB: 10 },
          ],
          status: 'finished',
          winnerTeamId: 'st-1',
          startedAt: null,
          pointIds: [],
        },
        {
          id: 'g2',
          sessionId: 's2',
          type: 'tournament',
          sequenceNumber: 1,
          round: 2,
          stage: 'group',
          groupId: null,
          teamAId: 'st-2',
          teamBId: 'st-3',
          scoreA: 15,
          scoreB: 10,
          sets: [
            { setNumber: 1, scoreA: 25, scoreB: 20 },
            { setNumber: 2, scoreA: 20, scoreB: 25 },
            { setNumber: 3, scoreA: 15, scoreB: 10 },
          ],
          status: 'finished',
          winnerTeamId: 'st-2',
          startedAt: null,
          pointIds: [],
        },
      ];

      renderDetail();

      expect(screen.getByText('Sets (SP/SC)')).toBeTruthy();
      expect(screen.getByText('SA')).toBeTruthy();
      expect(screen.getByText('Pontos (PP/PC)')).toBeTruthy();
      expect(screen.getByText('PA')).toBeTruthy();
      expect(screen.getByText('2/0')).toBeTruthy();
      expect(screen.getByText('∞')).toBeTruthy();
      expect(screen.getByText('50/25')).toBeTruthy();
      expect(screen.getByText('2.00')).toBeTruthy();
    });

    it('exibe folgas da semana, janela reserva da Semana 8, Semana 9 aguardando e botão de atualizar finais', async () => {
      fixture.championshipPatch = {
        regulation: regulation9Weeks,
        classificationPoints: points9Weeks,
      };
      fixture.teamsOverride = [
        { id: 't1', championshipId: 'champ-1', name: 'Águias', playerIds: ['p1'] },
        { id: 't2', championshipId: 'champ-1', name: 'Leões', playerIds: ['p2'] },
        { id: 't3', championshipId: 'champ-1', name: 'Tigres', playerIds: [] },
        { id: 't4', championshipId: 'champ-1', name: 'Lobos', playerIds: [] },
      ];
      fixture.sessionTeams = [
        { id: 'st-1', championshipTeamId: 't1' },
        { id: 'st-2', championshipTeamId: 't2' },
        { id: 'st-3', championshipTeamId: 't3' },
        { id: 'st-4', championshipTeamId: 't4' },
      ];
      fixture.sessions = [{ id: 's-g1', communityId: 'comm-1', status: 'finished' }];
      fixture.games = [
        {
          id: 'g1',
          sessionId: 's-g1',
          type: 'tournament',
          sequenceNumber: 1,
          round: 8,
          stage: 'group',
          groupId: null,
          teamAId: 'st-1',
          teamBId: 'st-2',
          scoreA: 25,
          scoreB: 0,
          sets: [
            { setNumber: 1, scoreA: 25, scoreB: 0 },
            { setNumber: 2, scoreA: 25, scoreB: 0 },
          ],
          status: 'walkover',
          winnerTeamId: 'st-1',
          startedAt: null,
          pointIds: [],
        },
      ];
      fixture.roundsOverride = [
        {
          id: 'r-w8-1',
          championshipId: 'champ-1',
          round: 8,
          slotIndex: 1,
          stage: 'group',
          teamAId: 't1',
          teamBId: 't2',
          scheduledDate: '2026-09-22T20:00',
          skipped: false,
          sessionId: 's-g1',
        },
        {
          id: 'r-w8-2',
          championshipId: 'champ-1',
          round: 8,
          slotIndex: 2,
          stage: 'reserve',
          teamAId: null,
          teamBId: null,
          label: 'Janela reserva / Jogo das Estrelas',
          scheduledDate: '2026-09-22T21:05',
          skipped: false,
        },
        {
          id: 'r-w9-1',
          championshipId: 'champ-1',
          round: 9,
          slotIndex: 1,
          stage: 'third_place',
          teamAId: null,
          teamBId: null,
          seedA: 3,
          seedB: 4,
          label: 'Disputa de 3º Lugar',
          scheduledDate: '2026-09-29T20:00',
          skipped: false,
        },
        {
          id: 'r-w9-2',
          championshipId: 'champ-1',
          round: 9,
          slotIndex: 2,
          stage: 'final',
          teamAId: null,
          teamBId: null,
          seedA: 1,
          seedB: 2,
          label: 'Grande Final',
          scheduledDate: '2026-09-29T21:05',
          skipped: false,
        },
      ];

      const user = userEvent.setup({ delay: null });
      renderDetail();

      await user.click(screen.getByRole('button', { name: /calendário de rodadas/i }));

      expect(screen.getByText(/Semana 8 de 2/i)).toBeTruthy();
      expect(screen.getByText(/Folga nesta semana: Tigres, Lobos/i)).toBeTruthy();
      expect(screen.getByText('20h00')).toBeTruthy();
      expect(screen.getByText('21h05')).toBeTruthy();
      expect(screen.getByText('Janela reserva')).toBeTruthy();
      expect(screen.getByText(/Não conta pontos na tabela da liga/i)).toBeTruthy();
      expect(screen.queryByRole('button', { name: /jogar esta partida/i })).toBeNull();

      await user.click(screen.getByRole('button', { name: /próxima semana/i }));

      expect(screen.getByText('3º colocado')).toBeTruthy();
      expect(screen.getByText('4º colocado')).toBeTruthy();
      expect(screen.getByText('1º colocado')).toBeTruthy();
      expect(screen.getByText('2º colocado')).toBeTruthy();
      expect(screen.getAllByText(/Aguardando fase classificatória/i)).toHaveLength(2);
      expect(screen.queryByRole('button', { name: /jogar esta partida/i })).toBeNull();

      const btnAtualizar = screen.getByRole('button', { name: /atualizar confrontos da final/i });
      expect(btnAtualizar).toHaveProperty('disabled', false);
      await user.click(btnAtualizar);
      expect(spies.syncChampionshipPlayoffs).toHaveBeenCalledWith('champ-1');
    });

    it('permite registrar W.O. em rodada aberta escolhendo a equipe vencedora', async () => {
      fixture.championshipPatch = {
        regulation: regulation9Weeks,
        classificationPoints: points9Weeks,
      };
      fixture.roundsOverride = [
        {
          id: 'r-open',
          championshipId: 'champ-1',
          round: 1,
          slotIndex: 1,
          stage: 'group',
          teamAId: 't1',
          teamBId: 't2',
          scheduledDate: '2026-08-04T20:00',
          skipped: false,
        },
      ];

      const user = userEvent.setup({ delay: null });
      renderDetail();

      await user.click(screen.getByRole('button', { name: /calendário de rodadas/i }));
      await user.click(screen.getByRole('button', { name: /registrar w\.o\./i }));

      const confirmar = screen.getByRole('button', {
        name: /confirmar w\.o\. \(2×0 · 25×0 \/ 25×0\)/i,
      });
      expect(confirmar).toHaveProperty('disabled', true);

      await user.click(screen.getByRole('button', { name: /leões/i }));
      expect(confirmar).toHaveProperty('disabled', false);

      await user.click(confirmar);
      expect(spies.recordChampionshipRoundWalkover).toHaveBeenCalledWith('r-open', 't2');
    });

    it('aba Governança exclui janela reserva do select de rodadas e oferece atalho para preenchê-la na nova data', async () => {
      fixture.championshipPatch = {
        regulation: regulation9Weeks,
        classificationPoints: points9Weeks,
      };
      fixture.roundsOverride = [
        {
          id: 'r-open',
          championshipId: 'champ-1',
          round: 1,
          slotIndex: 1,
          stage: 'group',
          teamAId: 't1',
          teamBId: 't2',
          scheduledDate: '2026-08-04T20:00',
          skipped: false,
        },
        {
          id: 'r-res-8',
          championshipId: 'champ-1',
          round: 8,
          slotIndex: 2,
          stage: 'reserve',
          teamAId: null,
          teamBId: null,
          label: 'Janela reserva / Jogo das Estrelas',
          scheduledDate: '2026-09-22T21:05',
          skipped: false,
        },
      ];

      const user = userEvent.setup({ delay: null });
      renderDetail();

      await user.click(screen.getByRole('button', { name: /governança/i }));

      const rodadaSelect = screen.getByLabelText(/^rodada$/i) as HTMLSelectElement;
      expect(Array.from(rodadaSelect.options).map((o) => o.value)).toEqual(['', 'r-open']);

      await user.click(screen.getByRole('button', { name: /usar janela reserva da semana 8/i }));
      expect((screen.getByLabelText(/nova data/i) as HTMLInputElement).value).toBe(
        '2026-09-22T21:05',
      );
    });

    it('exibe horários e preenche atalho da janela reserva no fuso local para timestamptz UTC', async () => {
      const tsUtcOffset = '2026-09-22T23:05:00+00:00';
      const tsUtcZ = '2026-09-23T00:15:00Z';
      const pad = (n: number) => String(n).padStart(2, '0');
      const dReserve = new Date(tsUtcOffset);
      const dGroup = new Date(tsUtcZ);
      const expectedReserveSlot = `${pad(dReserve.getHours())}h${pad(dReserve.getMinutes())}`;
      const expectedGroupSlot = `${pad(dGroup.getHours())}h${pad(dGroup.getMinutes())}`;
      const expectedLocalInput = `${dReserve.getFullYear()}-${pad(dReserve.getMonth() + 1)}-${pad(dReserve.getDate())}T${pad(dReserve.getHours())}:${pad(dReserve.getMinutes())}`;

      fixture.championshipPatch = {
        regulation: regulation9Weeks,
        classificationPoints: points9Weeks,
      };
      fixture.roundsOverride = [
        {
          id: 'r-utc-1',
          championshipId: 'champ-1',
          round: 8,
          slotIndex: 1,
          stage: 'group',
          teamAId: 't1',
          teamBId: 't2',
          scheduledDate: tsUtcZ,
          skipped: false,
        },
        {
          id: 'r-utc-res',
          championshipId: 'champ-1',
          round: 8,
          slotIndex: 2,
          stage: 'reserve',
          teamAId: null,
          teamBId: null,
          label: 'Janela reserva / Jogo das Estrelas',
          scheduledDate: tsUtcOffset,
          skipped: false,
        },
      ];

      const user = userEvent.setup({ delay: null });
      renderDetail();

      await user.click(screen.getByRole('button', { name: /calendário de rodadas/i }));
      expect(screen.getByText(expectedGroupSlot)).toBeTruthy();
      expect(screen.getByText(expectedReserveSlot)).toBeTruthy();

      await user.click(screen.getByRole('button', { name: /governança/i }));
      await user.click(screen.getByRole('button', { name: /usar janela reserva da semana 8/i }));

      const inputValue = (screen.getByLabelText(/nova data/i) as HTMLInputElement).value;
      expect(inputValue).toBe(expectedLocalInput);
      expect(new Date(inputValue).toISOString()).toBe(dReserve.toISOString());
    });
  });
});
