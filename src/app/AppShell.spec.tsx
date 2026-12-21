import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { AppShell } from './AppShell';
import { useShell, type ShellApi } from './shellContext';
import { ToastProvider } from '../ui/common/ToastProvider';
import { SessionProvider } from '../ui/common/SessionProvider';
import { SessionContext, type SessionContextValue } from '../ui/common/useSession';
import { useSessions } from '../hooks/useSessions';
import { buildVutCard } from '@logic/futCards';
import { makeTeam } from '../test/fixtures';
import { appOk } from '@app/appResult';
import { toOnlineError } from '@app/onlineErrors';
import type { AthleteNight } from '@app/athleteNight';
import type {
  Championship,
  ChampionshipRound,
  ChampionshipTeam,
  Community,
  Player,
  Team,
} from '@shared/types';

const { mockCommunities, mockChampionships, mockStartQuickPelada, mockLinkRoundToSessionOnline } =
  vi.hoisted(() => ({
    mockCommunities: { current: [] as Community[] },
    mockChampionships: {
      online: false,
      refresh: vi.fn(async () => undefined),
      championships: [] as Championship[],
      rawChampionships: [] as Championship[],
      championshipTeams: [] as ChampionshipTeam[],
      rawChampionshipTeams: [] as ChampionshipTeam[],
      championshipRounds: [] as ChampionshipRound[],
      rawChampionshipRounds: [] as ChampionshipRound[],
      championshipRequests: [],
      deleteChampionshipOnline: vi.fn(async () => ({ ok: true, value: undefined })),
    },
    mockStartQuickPelada: vi.fn(),
    mockLinkRoundToSessionOnline: vi.fn(),
  }));

const nightState = {
  night: null as AthleteNight | null,
  communityName: 'Vôlei de Terça',
  communityId: 'c1',
  sessionDate: '2026-10-04',
  markSeen: vi.fn(),
  dismiss: vi.fn(),
};
vi.mock('../hooks/useAthleteNight', () => ({ useAthleteNight: () => nightState }));

const atleta = {
  id: 'ana',
  nome: 'Ana Souza',
  apelido: 'Ana',
  posicaoPrincipal: 'ponteiro',
  maoDominante: 'direita',
  atributos: {},
  formaAtual: { valor: 0, observacao: '', ultimasPartidas: [] },
  status: { lesionado: false, limitacaoFisica: null },
} as unknown as Player;

const NOITE_DE_EXEMPLO: AthleteNight = {
  sessionId: 's1',
  card: buildVutCard(atleta, {
    sessions: [],
    teams: [],
    games: [],
    pointEvents: [],
    players: [atleta],
    sessionReports: [],
  }),
  specialEdition: false,
  newAchievements: [],
  nearAchievements: [],
  tierUp: false,
  games: 4,
  wins: 3,
  points: 12,
  rating: 7.4,
};

vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({
    user: null,
    account: null,
    isMaster: false,
    isSupabaseConfigured: false,
    state: { kind: 'anonymous' },
    signOut: vi.fn(),
  }),
}));

vi.mock('../hooks/useCloudSync', () => ({
  useCloudSync: () => ({
    cloudConfigured: false,
    syncStatus: 'idle',
    syncCloudData: vi.fn(),
    downloadFromCloud: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock('../hooks/useCommunities', () => ({
  useCommunities: () => ({
    communities: mockCommunities.current,
    rawCommunities: mockCommunities.current,
    selectedCommunityId: null,
    addCommunity: vi.fn(),
  }),
}));

vi.mock('../hooks/useChampionships', () => ({
  useChampionships: () => mockChampionships,
}));

vi.mock('../application/peladaFlowUseCases', () => ({
  startQuickPelada: mockStartQuickPelada,
}));

vi.mock('../application/championshipWrites', () => ({
  linkRoundToSessionOnline: mockLinkRoundToSessionOnline,
}));

function LocalizacaoAtual() {
  const location = useLocation();
  return <div data-testid="rota">{`${location.pathname}${location.search}`}</div>;
}

function renderAppShell(initialPath = '/painel') {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <SessionProvider>
          <MemoryRouter initialEntries={[initialPath]}>
            <Routes>
              <Route element={<AppShell />}>
                <Route path="/painel" element={<div>Conteudo do Painel</div>} />
                <Route path="/perfil" element={<LocalizacaoAtual />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </SessionProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('AppShell', () => {
  it('renders top navbar branding and navigation title', () => {
    renderAppShell('/painel');
    expect(screen.getAllByText('Panelinha').length).toBeGreaterThan(0);
    expect(screen.getByText('Conteudo do Painel')).toBeDefined();
  });

  it('displays login button for guest/anonymous sessions', () => {
    renderAppShell('/painel');
    const loginButton = screen.getByRole('link', { name: /entrar/i });
    expect(loginButton).toBeDefined();
    expect(loginButton.getAttribute('href')).toBe('/entrar');
  });
});

function SessaoComFila({
  children,
  scoreQueue,
}: {
  children: ReactNode;
  scoreQueue: SessionContextValue['scoreQueue'];
}) {
  const real = useSessions();
  return (
    <SessionContext.Provider value={{ ...real, scoreQueue }}>{children}</SessionContext.Provider>
  );
}

describe('AppShell com pontos guardados em conflito', () => {
  it('pergunta em qualquer tela e cada botao faz o que diz', () => {
    const scoreQueue = {
      pending: 4,
      queued: true,
      sending: false,
      conflict: { takenOverBy: 'Bia', foreignPoints: 3, myPoints: 4, sessionEnded: false },
      sendAnyway: vi.fn(),
      discard: vi.fn(),
    };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ToastProvider>
          <SessaoComFila scoreQueue={scoreQueue}>
            <MemoryRouter initialEntries={['/painel']}>
              <Routes>
                <Route element={<AppShell />}>
                  <Route path="/painel" element={<div>Conteudo do Painel</div>} />
                </Route>
              </Routes>
            </MemoryRouter>
          </SessaoComFila>
        </ToastProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText('Conteudo do Painel')).toBeDefined();
    expect(screen.getByRole('dialog').textContent).toContain(
      'Enquanto você estava sem sinal, Bia assumiu o placar e marcou 3 pontos. Você tem 4 pontos guardados.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Enviar os meus mesmo assim' }));
    expect(scoreQueue.sendAnyway).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Descartar os meus' }));
    expect(scoreQueue.discard).toHaveBeenCalledTimes(1);
  });
});

describe('AppShell com a noite do atleta', () => {
  it('sem noite, nada aparece', () => {
    nightState.night = null;
    renderAppShell('/painel');
    expect(screen.queryByRole('dialog', { name: 'Sua noite' })).toBeNull();
    expect(screen.getByText('Conteudo do Painel').closest('[inert]')).toBeNull();
  });

  it('com noite, aparece em qualquer tela, o resto fica inerte e abrir marca como vista', () => {
    nightState.night = NOITE_DE_EXEMPLO;
    nightState.markSeen.mockClear();
    renderAppShell('/painel');
    expect(screen.getByRole('dialog', { name: 'Sua noite' })).toBeDefined();
    expect(screen.getByText('Conteudo do Painel').closest('[inert]')).not.toBeNull();
    expect(screen.getByRole('dialog', { name: 'Sua noite' }).closest('[inert]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /abrir/i }));
    expect(nightState.markSeen).toHaveBeenCalledTimes(1);
  });

  it('ver minha carta fecha a noite e abre o perfil na comunidade da noite', () => {
    nightState.night = NOITE_DE_EXEMPLO;
    nightState.dismiss.mockClear();
    renderAppShell('/painel');
    fireEvent.click(screen.getByRole('button', { name: /abrir/i }));
    fireEvent.click(screen.getByRole('button', { name: /pular/i }));
    fireEvent.click(screen.getByRole('button', { name: /ver minha carta/i }));
    expect(nightState.dismiss).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('rota').textContent).toBe('/perfil?comunidade=c1');
  });
});

function ShellProbe({ onReady }: { onReady: (shell: ShellApi) => void }) {
  const shell = useShell();
  onReady(shell);
  return <div>Probe</div>;
}

describe('AppShell materializeChampionshipRound (online)', () => {
  const baseCommunity = { id: 'comm-1', cloudId: 'comm-cloud-1', name: 'Vôlei' } as Community;
  const baseChampionship: Championship = {
    id: 'champ-1',
    cloudId: 'champ-cloud-1',
    communityId: 'comm-1',
    name: 'Liga Online',
    format: 'round_robin',
    classificationPoints: { win: 3, loss: 0 },
    recurrenceRule: { daysOfWeek: [2], time: '20:00', startDate: '2026-08-04', endDate: null },
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
  };
  const baseTeams: ChampionshipTeam[] = [
    {
      id: 't1',
      cloudId: 't1-cloud',
      championshipId: 'champ-1',
      name: 'Águias',
      playerIds: ['p1'],
    },
    {
      id: 't2',
      cloudId: 't2-cloud',
      championshipId: 'champ-1',
      name: 'Leões',
      playerIds: ['p2'],
    },
  ];
  const baseRound: ChampionshipRound = {
    id: 'r1',
    cloudId: 'r1-cloud',
    championshipId: 'champ-1',
    round: 1,
    teamAId: 't1',
    teamBId: 't2',
    scheduledDate: '2026-08-04T20:00:00.000Z',
    skipped: false,
  };

  function SessaoOnline({
    children,
    teams = [],
    setTeams = vi.fn(),
    setGames = vi.fn(),
    setSessions = vi.fn(),
    setActiveSession = vi.fn(),
    flush = vi.fn(async () => undefined),
    refresh = vi.fn(async () => undefined),
  }: {
    children: ReactNode;
    teams?: Team[];
    setTeams?: SessionContextValue['setTeams'];
    setGames?: SessionContextValue['setGames'];
    setSessions?: SessionContextValue['setSessions'];
    setActiveSession?: SessionContextValue['setActiveSession'];
    flush?: SessionContextValue['flush'];
    refresh?: SessionContextValue['refresh'];
  }) {
    const real = useSessions();
    return (
      <SessionContext.Provider
        value={{
          ...real,
          online: true,
          activeSession: null,
          teams,
          setTeams,
          setGames,
          setSessions,
          setActiveSession,
          flush,
          refresh,
        }}
      >
        {children}
      </SessionContext.Provider>
    );
  }

  function renderOnlineShell(
    round: ChampionshipRound,
    options?: {
      championshipTeams?: ChampionshipTeam[];
      teams?: Team[];
      setTeams?: SessionContextValue['setTeams'];
    },
  ) {
    const championshipTeams = options?.championshipTeams ?? baseTeams;
    mockCommunities.current = [baseCommunity];
    mockChampionships.online = true;
    mockChampionships.championships = [baseChampionship];
    mockChampionships.rawChampionships = [baseChampionship];
    mockChampionships.championshipTeams = championshipTeams;
    mockChampionships.rawChampionshipTeams = championshipTeams;
    mockChampionships.championshipRounds = [round];
    mockChampionships.rawChampionshipRounds = [round];

    let capturedShell: ShellApi | null = null;
    const setActiveSession = vi.fn();
    const flush = vi.fn(async () => undefined);
    const refresh = vi.fn(async () => undefined);

    render(
      <QueryClientProvider client={new QueryClient()}>
        <ToastProvider>
          <SessaoOnline
            teams={options?.teams}
            setTeams={options?.setTeams}
            setActiveSession={setActiveSession}
            flush={flush}
            refresh={refresh}
          >
            <MemoryRouter initialEntries={['/painel']}>
              <Routes>
                <Route element={<AppShell />}>
                  <Route
                    path="/painel"
                    element={<ShellProbe onReady={(s) => (capturedShell = s)} />}
                  />
                  <Route
                    path="/comunidades/:communityId/sessoes/ativa"
                    element={<LocalizacaoAtual />}
                  />
                </Route>
              </Routes>
            </MemoryRouter>
          </SessaoOnline>
        </ToastProvider>
      </QueryClientProvider>,
    );

    return {
      getShell: () => capturedShell!,
      setActiveSession,
      flush,
      refresh,
    };
  }

  beforeEach(() => {
    mockCommunities.current = [];
    mockChampionships.online = false;
    mockChampionships.refresh.mockClear();
    mockChampionships.championships = [];
    mockChampionships.rawChampionships = [];
    mockChampionships.championshipTeams = [];
    mockChampionships.rawChampionshipTeams = [];
    mockChampionships.championshipRounds = [];
    mockChampionships.rawChampionshipRounds = [];
    mockStartQuickPelada.mockReset();
    mockLinkRoundToSessionOnline.mockReset();
  });

  it('recusa materializar rodada online quando round.cloudId está ausente', async () => {
    const { getShell } = renderOnlineShell({ ...baseRound, cloudId: undefined });
    const result = await getShell().materializeChampionshipRound('r1');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('product');
      if (result.error.kind === 'product') {
        expect(result.error.code).toBe('cloud_unavailable');
      }
    }
    expect(mockStartQuickPelada).not.toHaveBeenCalled();
    expect(mockLinkRoundToSessionOnline).not.toHaveBeenCalled();
    expect(mockChampionships.refresh).not.toHaveBeenCalled();
  });

  it('recusa materializar rodada online quando algum time da rodada não tem cloudId', async () => {
    const teamsWithoutCloud = [baseTeams[0], { ...baseTeams[1], cloudId: undefined }];
    const { getShell } = renderOnlineShell(baseRound, { championshipTeams: teamsWithoutCloud });
    const result = await getShell().materializeChampionshipRound('r1');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('product');
      if (result.error.kind === 'product') {
        expect(result.error.code).toBe('cloud_unavailable');
        expect(result.error.message).toBe(
          'Os times da rodada ainda não estão salvos na nuvem. Atualize a página e tente novamente.',
        );
      }
    }
    expect(mockStartQuickPelada).not.toHaveBeenCalled();
    expect(mockLinkRoundToSessionOnline).not.toHaveBeenCalled();
    expect(mockChampionships.refresh).not.toHaveBeenCalled();
  });

  it('deleteChampionshipAggregate desvincula sess.team cujo championshipTeamId aponta para team.cloudId', async () => {
    let sessionTeams: Team[] = [
      makeTeam('sess-team-1', 'sess-1', ['p1'], {
        name: 'Águias',
        championshipTeamId: 't1-cloud',
      }),
    ];
    const setTeams: SessionContextValue['setTeams'] = vi.fn((updater) => {
      sessionTeams = typeof updater === 'function' ? updater(sessionTeams) : updater;
    });

    mockChampionships.deleteChampionshipOnline.mockResolvedValueOnce(appOk(undefined));
    const { getShell } = renderOnlineShell(baseRound, { teams: sessionTeams, setTeams });
    const result = await getShell().deleteChampionshipAggregate('champ-1');

    expect(result).toEqual(appOk(undefined));
    expect(setTeams).toHaveBeenCalledTimes(1);
    expect(sessionTeams[0].championshipTeamId).toBeUndefined();
  });

  it('propaga erro 42501 quando linkRoundToSessionOnline falha e não chama refresh nem ativa sessão', async () => {
    mockStartQuickPelada.mockResolvedValueOnce(appOk({ sessionId: 'sess-cloud-1' }));
    mockLinkRoundToSessionOnline.mockResolvedValueOnce({
      ok: false,
      error: toOnlineError({ code: '42501', message: 'Sem permissão para vincular rodada.' }),
    });

    const { getShell, setActiveSession, flush } = renderOnlineShell(baseRound);
    const result = await getShell().materializeChampionshipRound('r1');

    expect(flush).toHaveBeenCalledTimes(1);
    expect(mockLinkRoundToSessionOnline).toHaveBeenCalledWith('r1-cloud', 'sess-cloud-1');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('authorization');
      expect(result.error.message).toBe('Sem permissão para vincular rodada.');
    }
    expect(mockChampionships.refresh).not.toHaveBeenCalled();
    expect(setActiveSession).not.toHaveBeenCalled();
  });

  it('chama championships.refresh(), ativa sessão e navega para ao vivo no sucesso', async () => {
    mockStartQuickPelada.mockResolvedValueOnce(appOk({ sessionId: 'sess-cloud-1' }));
    mockLinkRoundToSessionOnline.mockResolvedValueOnce(appOk(undefined));

    const { getShell, setActiveSession, flush } = renderOnlineShell(baseRound);
    const result = await getShell().materializeChampionshipRound('r1');

    expect(result).toEqual(appOk({ sessionId: 'sess-cloud-1' }));
    expect(flush).toHaveBeenCalledTimes(1);
    expect(mockLinkRoundToSessionOnline).toHaveBeenCalledWith('r1-cloud', 'sess-cloud-1');
    expect(mockChampionships.refresh).toHaveBeenCalledTimes(1);
    expect(setActiveSession).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'sess-cloud-1', status: 'active' }),
    );
    await waitFor(() => {
      expect(screen.getByTestId('rota').textContent).toBe('/comunidades/comm-1/sessoes/ativa');
    });
  });
});
