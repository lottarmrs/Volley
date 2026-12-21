import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configure, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AuthSessionState } from '@app/authSession';
import type { AuthClient } from '@app/authClient';
import { paths } from '@app/appRoutes';
import type { Community, Game, Player, Session } from '@shared/types';
import type { AuthSessionContextValue } from './auth/useAuthSession';
import type { SessionBundle } from '@app/sessionDataQueries';
import { ToastProvider } from '@ui/common/ToastProvider';
import { SessionProvider } from '@ui/common/SessionProvider';

const { authSessionMock, supabaseMock, onlineDb } = vi.hoisted(() => ({
  authSessionMock: { current: null as unknown as AuthSessionContextValue },
  supabaseMock: { isSupabaseConfigured: true },
  onlineDb: {
    communities: [] as Community[],
    players: [] as Player[],
    sessions: [] as Session[],
    games: [] as Game[],
  },
}));

vi.mock('./auth/useAuthSession', () => ({
  useAuthSession: () => authSessionMock.current,
}));

vi.mock('../lib/supabaseClient', () => ({
  get isSupabaseConfigured() {
    return supabaseMock.isSupabaseConfigured;
  },
  supabase: {
    channel: () => ({
      on() {
        return this;
      },
      subscribe() {
        return this;
      },
    }),
    removeChannel: async () => 'ok',
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signInWithPassword: async () => ({ data: {}, error: null }),
      signUp: async () => ({ data: {}, error: null }),
      signInWithOAuth: async () => ({ data: {}, error: null }),
      linkIdentity: async () => ({ data: {}, error: null }),
      resetPasswordForEmail: async () => ({ data: {}, error: null }),
      updateUser: async () => ({ data: {}, error: null }),
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({
          data: { currentLevel: null, nextLevel: null },
          error: null,
        }),
        listFactors: async () => ({ data: { totp: [] }, error: null }),
        enroll: async () => ({ data: null, error: null }),
        challenge: async () => ({ data: null, error: null }),
        verify: async () => ({ data: null, error: null }),
      },
      signOut: async () => ({ error: null }),
    },
  },
}));

vi.mock('../application/communityDataQueries', () => ({
  fetchMyCommunities: vi.fn(async () => onlineDb.communities),
  fetchRoster: vi.fn(async () => onlineDb.players),
  fetchRules: vi.fn(async () => []),
}));

vi.mock('../application/sessionDataQueries', async (importOriginal) => {
  const original = await importOriginal<typeof import('../application/sessionDataQueries')>();
  return {
    ...original,
    fetchMySessions: vi.fn(
      async (): Promise<SessionBundle> => ({
        ...original.emptySessionBundle(),
        sessions: onlineDb.sessions,
        games: onlineDb.games,
      }),
    ),
  };
});

vi.mock('../application/championshipDataQueries', async (importOriginal) => {
  const original = await importOriginal<typeof import('../application/championshipDataQueries')>();
  return {
    ...original,
    fetchMyChampionships: vi.fn(async () => original.emptyChampionshipBundle()),
  };
});

vi.mock('../application/presenceDataQueries', async (importOriginal) => {
  const original = await importOriginal<typeof import('../application/presenceDataQueries')>();
  return {
    ...original,
    fetchMyPresence: vi.fn(async () => []),
  };
});

vi.mock('../application/whatsappDataQueries', async (importOriginal) => {
  const original = await importOriginal<typeof import('../application/whatsappDataQueries')>();
  return {
    ...original,
    fetchMyWhatsAppData: vi.fn(async () => original.emptyWhatsAppBundle()),
  };
});

vi.mock('../hooks/useCommunityMembers', () => ({
  useCommunityMembers: () => ({
    members: [],
    currentMember: null,
    resolved: true,
    loading: false,
    error: null,
    refresh: vi.fn(),
    leave: vi.fn(),
  }),
}));

vi.mock('@hooks/useEntryInvite', () => ({
  useEntryInvite: () => ({
    state: {
      kind: 'member',
      preview: { communityId: 'c1', communityRouteId: 'c1', sessionId: 's1' },
    },
    busy: false,
    request: vi.fn(),
    retry: vi.fn(),
  }),
}));

vi.mock('../hooks/useMyLinkedPlayer', () => ({
  useMyLinkedPlayer: () => ({
    linkedPlayer: null,
    buscado: true,
    erro: false,
    tentarDeNovo: vi.fn(),
    setLinkedPlayer: vi.fn(),
  }),
}));

import { AppRouter } from './AppRouter';

configure({ asyncUtilTimeout: 5000 });

const stubAuthClient = {
  getSession: async () => null,
  onSessionChange: () => () => {},
  signIn: async () => {},
  signUp: async () => {},
  signInWithGoogle: async () => {},
  linkGoogleIdentity: async () => {},
  requestPasswordRecovery: async () => {},
  updatePassword: async () => {},
  getAssuranceLevel: async () => ({ current: null, next: null }),
  signOut: async () => {},
  signOutOthers: async () => {},
  enrollTotp: async () => ({ factorId: '', qrCode: '', secret: '' }),
  verifyTotp: async () => {},
  isGoogleEnabled: async () => false,
} as unknown as AuthClient;

export const readyState: AuthSessionState = {
  kind: 'ready',
  userId: 'u1',
  account: {
    state: 'ready',
    profile: {
      id: 'u1',
      name: 'Ana',
      email: 'ana@example.com',
      role: 'user',
      createdAt: '2026-07-22T00:00:00Z',
      updatedAt: '2026-07-22T00:00:00Z',
    },
    playerId: 'p1',
    username: 'ana',
    requiresAal2: false,
  },
};

export function seedLocalDb(input: {
  communities?: Partial<Community>[];
  players?: Partial<Player>[];
  sessions?: Partial<Session>[];
  activeSession?: Partial<Session> | null;
  games?: Partial<Game>[];
}) {
  onlineDb.communities = (input.communities ?? []).map((community) => ({
    id: 'c1',
    name: 'Panelinha',
    description: null,
    archived: false,
    defaultFormat: 'free_play',
    defaultDay: null,
    defaultStartTime: null,
    defaultEndTime: null,
    defaultLocation: null,
    ownerId: 'u1',
    recurrenceRule: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...community,
  })) as Community[];
  onlineDb.players = (input.players ?? []) as Player[];
  const sessions = [...(input.sessions ?? [])] as Session[];
  if (input.activeSession && !sessions.some((s) => s.id === input.activeSession!.id)) {
    sessions.push({
      controlledByUserId: 'u1',
      cloudOwnerId: 'u1',
      ...input.activeSession,
    } as Session);
  }
  onlineDb.sessions = sessions;
  onlineDb.games = (input.games ?? []) as Game[];
}

afterEach(() => {
  localStorage.clear();
  supabaseMock.isSupabaseConfigured = true;
  onlineDb.communities = [];
  onlineDb.players = [];
  onlineDb.sessions = [];
  onlineDb.games = [];
});

function LocationProbe() {
  const location = useLocation();
  return (
    <div data-testid="location-probe" hidden>
      {location.pathname}
    </div>
  );
}

export function renderApp(path: string, state: AuthSessionState = readyState) {
  const session =
    state.kind === 'ready'
      ? ({
          user: { id: state.userId, email: state.account.profile.email },
        } as unknown as AuthSessionContextValue['session'])
      : null;
  authSessionMock.current = {
    state,
    session,
    account: 'account' in state ? state.account : null,
    authClient: stubAuthClient,
    retry: vi.fn(),
    completeUsername: vi.fn(),
    signOut: vi.fn(),
  };
  return render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ToastProvider>
          <SessionProvider>
            <LocationProbe />
            <AppRouter />
          </SessionProvider>
        </ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('AppRouter — autenticação', () => {
  it('renderiza o login sem montar o app protegido', () => {
    renderApp('/entrar', { kind: 'anonymous' });
    expect(screen.getByRole('heading', { name: /entrar no sistema/i })).toBeTruthy();
  });

  it('sai da tela de login assim que a sessão está pronta', async () => {
    renderApp('/entrar');
    await waitFor(() =>
      expect(screen.getByTestId('location-probe').textContent).toBe(paths.painel),
    );
    expect(screen.queryByRole('heading', { name: /entrar no sistema/i })).toBeNull();
  });

  it('sai de /auth/loading para o gate de conta quando a sessão resolve para anônima', async () => {
    const { rerender } = renderApp('/auth/loading', { kind: 'initializing' });
    expect(screen.getByText(/carregando sess/i)).toBeTruthy();

    authSessionMock.current = { ...authSessionMock.current, state: { kind: 'anonymous' } };
    rerender(
      <MemoryRouter initialEntries={['/auth/loading']}>
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <ToastProvider>
            <SessionProvider>
              <LocationProbe />
              <AppRouter />
            </SessionProvider>
          </ToastProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(screen.getByTestId('location-probe').textContent).toBe(paths.painel),
    );
    expect(
      await screen.findByRole('heading', { name: /esta área precisa de conta/i }),
    ).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /bem-vindo ao panelinha/i })).toBeNull();
  });

  it('estado intermediário continua prendendo a navegação na rota de autenticação', async () => {
    renderApp('/painel', { kind: 'email_verification', userId: 'u1' });
    await waitFor(() =>
      expect(screen.getByTestId('location-probe').textContent).toBe('/verificar-email'),
    );
  });

  it('convidado que abre uma área de conta recebe o convite, não o app', async () => {
    renderApp('/agenda', { kind: 'anonymous' });
    expect(await screen.findByRole('heading', { name: /agenda precisa de conta/i })).toBeTruthy();
  });

  it.each([
    '/painel',
    '/comecar',
    '/pelada/resumo',
    '/sessao/ativa',
    '/comunidades/c1/sessoes/nova',
    '/comunidades/c1/sessoes/ativa',
  ])('convidado em %s cai no AccountGate preservando returnTo', async (rota) => {
    renderApp(rota, { kind: 'anonymous' });
    expect(await screen.findByRole('heading', { name: /precis(a|am) de conta/i })).toBeTruthy();
    const entrar = screen.getByRole('link', { name: /já tenho conta/i });
    const cadastro = screen.getByRole('link', { name: /criar conta grátis/i });
    if (rota === '/painel') {
      expect(entrar.getAttribute('href')).toBe('/entrar');
      expect(cadastro.getAttribute('href')).toBe('/cadastro');
    } else {
      const encoded = encodeURIComponent(rota);
      expect(entrar.getAttribute('href')).toContain(`proxima=${encoded}`);
      expect(cadastro.getAttribute('href')).toContain(`proxima=${encoded}`);
    }
    expect(screen.queryByRole('heading', { name: /bem-vindo ao panelinha/i })).toBeNull();
  });
});

const DASHBOARD_MARKER = /bem-vindo ao panelinha/i;
const ACCOUNT_SYNC_MARKER = /nuvem não configurada/i;
const GESTAO_MARKER = /usuários & papéis/i;

describe('AppRouter — shell', () => {
  it('monta o shell e o painel em /painel', async () => {
    seedLocalDb({ communities: [{ id: 'c1', name: 'Panelinha' }] });
    renderApp('/painel');
    expect(await screen.findByRole('heading', { name: /painel de controle/i })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: DASHBOARD_MARKER })).toBeTruthy();
  });

  it('redireciona a raiz para /painel', async () => {
    seedLocalDb({ communities: [{ id: 'c1', name: 'Panelinha' }] });
    renderApp('/');
    expect(await screen.findByRole('heading', { name: /painel de controle/i })).toBeTruthy();
  });

  it('manda rota desconhecida para /painel', async () => {
    seedLocalDb({ communities: [{ id: 'c1', name: 'Panelinha' }] });
    renderApp('/rota-que-nao-existe');
    expect(await screen.findByRole('heading', { name: /painel de controle/i })).toBeTruthy();
  });

  it('mostra os itens globais da sidebar', async () => {
    seedLocalDb({ communities: [{ id: 'c1', name: 'Panelinha' }] });
    renderApp('/painel');
    expect(await screen.findByRole('link', { name: /agenda/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /comunidades/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /meu perfil/i })).toBeTruthy();
  });

  it('não monta o app protegido quando a sessão não está pronta', () => {
    renderApp('/painel', { kind: 'onboarding', userId: 'u1', playerId: 'p1' });
    expect(screen.getByLabelText(/nome de usu/i)).toBeTruthy();
  });
});

describe('AppRouter — rotas globais', () => {
  it('monta a lista de comunidades em /comunidades', async () => {
    renderApp('/comunidades');
    expect(await screen.findByText(COMMUNITY_LIST_MARKER)).toBeTruthy();
  });

  it('monta o perfil do usuário em /perfil sem aba de dados locais', async () => {
    renderApp('/perfil');
    expect(await screen.findByRole('region', { name: /Minha carta/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Configurações & Dados/i })).toBeNull();
  });

  it('mostra o nome de usuário atual em /perfil', async () => {
    renderApp('/perfil');
    expect(await screen.findByText(/@ana/i)).toBeTruthy();
  });

  it('monta a sincronização em /perfil/sync', async () => {
    supabaseMock.isSupabaseConfigured = false;
    renderApp('/perfil/sync');
    expect(await screen.findByRole('heading', { name: ACCOUNT_SYNC_MARKER })).toBeTruthy();
  });

  it('/perfil nao mostra a ficha de outra conta', async () => {
    seedLocalDb({
      players: [
        { id: 'p-outro-1', nome: 'Bruno Lima', userId: 'outro-1' },
        { id: 'p-outro-2', nome: 'Carla Dias', userId: 'outro-2' },
      ],
    });
    renderApp('/perfil');
    await screen.findByRole('region', { name: /Minha carta/i });
    expect(screen.queryByText(/bruno lima/i)).toBeNull();
    expect(screen.queryByText(/carla dias/i)).toBeNull();
    expect(screen.queryByText(/minha ficha/i)).toBeNull();
  });

  it('expulsa não-staff de /admin para /painel', async () => {
    seedLocalDb({ communities: [{ id: 'c1', name: 'Panelinha' }] });
    renderApp('/admin');
    expect(await screen.findByRole('heading', { name: /painel de controle/i })).toBeTruthy();
  });

  it('deixa staff entrar na plataforma', async () => {
    renderApp('/plataforma', {
      ...readyState,
      account: {
        ...readyState.account,
        profile: { ...readyState.account.profile, role: 'master' },
      },
    } as AuthSessionState);
    expect(await screen.findByRole('heading', { name: GESTAO_MARKER })).toBeTruthy();
  });
});

const COMMUNITY_LIST_MARKER = /os grupos com que você joga/i;

describe('AppRouter — comunidade', () => {
  it('expulsa id inexistente para a lista de comunidades', async () => {
    renderApp('/comunidades/nao-existe');
    expect(await screen.findByText(COMMUNITY_LIST_MARKER)).toBeTruthy();
  });

  it('expulsa id inexistente também nas áreas internas', async () => {
    renderApp('/comunidades/nao-existe/pessoas');
    expect(await screen.findByText(COMMUNITY_LIST_MARKER)).toBeTruthy();
  });

  it('manda área inexistente de comunidade válida para a lista', async () => {
    seedLocalDb({ communities: [{ id: 'c1', name: 'Panelinha' }] });
    renderApp('/comunidades/c1/area-que-nao-existe');
    expect(await screen.findByText(COMMUNITY_LIST_MARKER)).toBeTruthy();
  });

  it('abre a visão geral da comunidade da URL, sem barra de abas', async () => {
    seedLocalDb({ communities: [{ id: 'c1', name: 'Panelinha' }] });
    renderApp('/comunidades/c1');
    expect(await screen.findByRole('link', { name: /^peladas$/i })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Resumo' })).toBeNull();
    expect(screen.queryByText(COMMUNITY_LIST_MARKER)).toBeNull();
  });

  it('presença e lista de WhatsApp são subáreas de Sessões', async () => {
    seedLocalDb({ communities: [{ id: 'c1', name: 'Panelinha' }] });
    renderApp('/comunidades/c1/sessoes/presenca');
    expect((await screen.findByRole('tab', { name: 'Presença' })).className).toContain(
      'tab-active',
    );
  });

  it('abre a gestão da comunidade em Membros', async () => {
    seedLocalDb({ communities: [{ id: 'c1', name: 'Panelinha' }] });
    renderApp('/comunidades/c1/gestao');
    expect((await screen.findByRole('tab', { name: 'Membros' })).className).toContain('tab-active');
  });

  it('regras e dados são subáreas de gestão, com endereço próprio', async () => {
    seedLocalDb({ communities: [{ id: 'c1', name: 'Panelinha' }] });
    renderApp('/comunidades/c1/gestao/regras');
    expect((await screen.findByRole('tab', { name: 'Regras' })).className).toContain('tab-active');
  });
});

describe('AppRouter — plataforma', () => {
  it('/admin leva staff para /plataforma', async () => {
    renderApp('/admin', {
      ...readyState,
      account: {
        ...readyState.account,
        profile: { ...readyState.account.profile, role: 'master' },
      },
    } as AuthSessionState);
    await waitFor(() =>
      expect(screen.getByTestId('location-probe').textContent).toBe('/plataforma'),
    );
    expect(await screen.findByRole('heading', { name: /usuários & papéis/i })).toBeTruthy();
  });
});

describe('AppRouter — agenda', () => {
  it('com pelada marcada, o calendário carrega sob demanda e renderiza', async () => {
    const amanha = new Date(Date.now() + 86400000).toISOString().split('T')[0];
    seedLocalDb({
      communities: [{ id: 'c1', name: 'Panelinha' }],
      sessions: [
        {
          id: 's1',
          name: 'Pelada de quarta',
          date: amanha,
          status: 'configured',
          communityId: 'c1',
        } as Partial<Session>,
      ],
    });

    renderApp(paths.agenda);

    // O DayPilot vive num chunk separado: se o limite lazy quebrar, o fallback
    // fica preso na tela e o seletor de visão nunca aparece.
    expect(await screen.findByRole('button', { name: /semana/i })).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/carregando calendário/i)).toBeNull());
  });

  it('sem nada marcado, a agenda explica o que a preenche em vez do calendário vazio', async () => {
    renderApp('/agenda');
    expect(await screen.findByRole('heading', { name: /nada marcado por enquanto/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /marcar pelada/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /semana/i })).toBeNull();
  });
});

describe('AppRouter — primeiro uso das áreas com conta', () => {
  it('sem liga nenhuma, /ligas conta o que é uma liga e esconde métricas zeradas', async () => {
    seedLocalDb({ communities: [{ id: 'c1', name: 'Panelinha' }] });
    renderApp(paths.ligas);

    expect(await screen.findByRole('heading', { name: /sua pelada vira temporada/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /criar a primeira liga/i })).toBeTruthy();
    expect(screen.queryByText(/ligas ativas/i)).toBeNull();
    expect(screen.queryByPlaceholderText(/buscar liga/i)).toBeNull();
  });

  it('comunidade recém-criada mostra o caminho, não um painel de zeros', async () => {
    seedLocalDb({ communities: [{ id: 'c1', name: 'Panelinha' }], players: [] });
    renderApp(paths.comunidade('c1'));

    expect(await screen.findByRole('heading', { name: /sua comunidade está de pé/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /marcar a primeira pelada/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /completar o elenco/i })).toBeTruthy();
    // O painel de estatísticas zeradas não pode aparecer no primeiro uso.
    expect(screen.queryByText(/^Pontos$/)).toBeNull();
  });

  it('sem comunidade, /comunidades abre porta para quem organiza e para quem foi convidado', async () => {
    renderApp(paths.comunidades);

    expect(
      await screen.findByRole('heading', { name: /a comunidade é a sua pelada por inteiro/i }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /criar minha comunidade/i })).toBeTruthy();
  });
});

describe('AppRouter — pessoas', () => {
  const community = { id: 'c1', name: 'Panelinha' };
  const player = {
    id: 'p1',
    nome: 'Ana Souza',
    apelido: 'Ana',
    genero: 'F',
    ativo: true,
    posicaoPrincipal: 'ponteiro',
    posicoesSecundarias: [],
    maoDominante: 'direita',
    atributos: {
      saque: 5,
      recepcao: 5,
      levantamento: 5,
      ataque: 5,
      bloqueio: 5,
      defesa: 5,
      velocidade: 5,
      resistencia: 5,
      leituraDeJogo: 5,
      regularidade: 5,
      controleEmocional: 5,
    },
    formaAtual: { valor: 0, observacao: '', ultimasPartidas: [] },
    communityIds: ['c1'],
    metadata: { criadoEm: '2026-01-01T00:00:00.000Z', atualizadoEm: '2026-01-01T00:00:00.000Z' },
  } satisfies Partial<Player>;

  it('lista só os atletas da comunidade da URL', async () => {
    seedLocalDb({
      communities: [community],
      players: [player, { ...player, id: 'p2', nome: 'Bruno Lima', communityIds: ['c2'] }],
    });
    renderApp('/comunidades/c1/pessoas');
    expect(await screen.findByText(/ana souza/i)).toBeTruthy();
    expect(screen.queryByText(/bruno lima/i)).toBeNull();
  });

  it('um link antigo de editar atleta cai em Pessoas, sem editor', async () => {
    seedLocalDb({ communities: [community], players: [player] });
    renderApp('/comunidades/c1/pessoas/editar-atleta/p1');
    expect(await screen.findByText(/ana souza/i)).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByTestId('location-probe').textContent).toBe(paths.pessoas('c1')),
    );
    expect(screen.queryByPlaceholderText('Nome Completo')).toBeNull();
  });
});

describe('AppRouter — desempenho', () => {
  const community = { id: 'c1', name: 'Panelinha' };

  beforeAll(async () => {
    await Promise.all([
      import('../components/history/HistoryView'),
      import('../components/ranking/RankingModule'),
    ]);
  }, 30_000);

  it('abre no Ranking por padrão', async () => {
    seedLocalDb({ communities: [community] });
    renderApp('/comunidades/c1/desempenho');
    expect((await screen.findByRole('tab', { name: 'Ranking' })).className).toContain('tab-active');
  });

  it('abre no Histórico quando a URL pede', async () => {
    seedLocalDb({ communities: [community] });
    renderApp('/comunidades/c1/desempenho?aba=historico');
    expect((await screen.findByRole('tab', { name: 'Histórico' })).className).toContain(
      'tab-active',
    );
  });

  it('?sessao= implica a aba Histórico mesmo sem ?aba=', async () => {
    seedLocalDb({ communities: [community] });
    renderApp('/comunidades/c1/desempenho?sessao=s1');
    expect((await screen.findByRole('tab', { name: 'Histórico' })).className).toContain(
      'tab-active',
    );
  });

  it('expulsa /desempenho de comunidade inexistente', async () => {
    renderApp('/comunidades/nao-existe/desempenho?aba=historico&sessao=s1');
    expect(await screen.findByText(COMMUNITY_LIST_MARKER)).toBeTruthy();
  });
});

describe('AppRouter — sessões da comunidade', () => {
  const community = { id: 'c1', name: 'Panelinha' };
  const finished = {
    id: 's1',
    communityId: 'c1',
    name: 'Sessão de quarta',
    date: '2026-08-05',
    status: 'finished',
    type: 'free_play',
    selectedPlayerIds: [],
    teamIds: [],
    createdAt: '2026-08-05T00:00:00.000Z',
    updatedAt: '2026-08-05T00:00:00.000Z',
  } satisfies Partial<Session>;

  it('lista só as sessões da comunidade da URL', async () => {
    seedLocalDb({
      communities: [community],
      sessions: [finished, { ...finished, id: 's2', name: 'Sessão de outra', communityId: 'c2' }],
    });
    renderApp('/comunidades/c1/sessoes');
    expect(await screen.findByText(/sessão de quarta/i)).toBeTruthy();
    expect(screen.queryByText(/sessão de outra/i)).toBeNull();
  });

  it('pelada em aberto de dia passado aparece em "Em aberto", acima das encerradas', async () => {
    seedLocalDb({
      communities: [community],
      sessions: [
        finished,
        { ...finished, id: 's3', name: 'Marcada e esquecida', date: '2026-09-30', status: 'draft' },
      ],
    });
    renderApp('/comunidades/c1/sessoes');
    const abertas = await screen.findByRole('list', { name: /peladas em aberto/i });
    expect(within(abertas).getByText(/marcada e esquecida/i)).toBeTruthy();
    expect(within(abertas).queryByText(/sessão de quarta/i)).toBeNull();
  });

  it('abre o detalhe da sessão da URL', async () => {
    seedLocalDb({ communities: [community], sessions: [finished] });
    renderApp('/comunidades/c1/sessoes/s1');
    expect(await screen.findByText(/dados e regras/i, {}, { timeout: 5000 })).toBeTruthy();
  });

  it('monta os torneios da comunidade', async () => {
    seedLocalDb({ communities: [community], sessions: [{ ...finished, type: 'tournament' }] });
    renderApp('/comunidades/c1/sessoes/torneios');
    expect(await screen.findByText(/sessão de quarta/i)).toBeTruthy();
  });

  it('expulsa /sessoes de comunidade inexistente', async () => {
    renderApp('/comunidades/nao-existe/sessoes');
    expect(await screen.findByText(COMMUNITY_LIST_MARKER)).toBeTruthy();
  });
});

const SESSION_LIST_EMPTY_MARKER = /nenhuma pelada encerrada ainda/i;
const SESSION_ACTIVE_MARKER = /pelada começou/i;

describe('AppRouter — marcar pelada e sessão ativa', () => {
  const community = { id: 'c1', name: 'Panelinha' };
  const liveSessionC1 = {
    id: 's-viva-c1',
    communityId: 'c1',
    name: 'Sessão Ao Vivo C1',
    date: '2026-08-12',
    status: 'active',
    type: 'free_play',
    selectedPlayerIds: [],
    teamIds: [],
    createdAt: '2026-08-12T00:00:00.000Z',
    updatedAt: '2026-08-12T00:00:00.000Z',
  } satisfies Partial<Session>;

  it('abre a tela de marcar pelada em /comunidades/c1/sessoes/nova', async () => {
    seedLocalDb({ communities: [community] });
    renderApp('/comunidades/c1/sessoes/nova');
    expect(
      await screen.findByRole('heading', { name: /marcar pelada/i }, { timeout: 5000 }),
    ).toBeTruthy();
  });

  it('manda /sessoes/ativa para a lista de sessões quando não há sessão em fase jogável', async () => {
    seedLocalDb({ communities: [community] });
    renderApp('/comunidades/c1/sessoes/ativa');
    expect(await screen.findByText(SESSION_LIST_EMPTY_MARKER, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByTestId('location-probe').textContent).toBe(paths.sessoes('c1'));
  });

  it('mantém /sessao/ativa acessível quando a comunidade dona da sessão ativa não existe mais', async () => {
    seedLocalDb({
      activeSession: {
        id: 's-viva',
        communityId: 'c-fantasma',
        name: 'Sessão Ao Vivo',
        date: '2026-08-12',
        status: 'active',
        type: 'free_play',
        selectedPlayerIds: [],
        teamIds: [],
        createdAt: '2026-08-12T00:00:00.000Z',
        updatedAt: '2026-08-12T00:00:00.000Z',
      } satisfies Partial<Session>,
    });
    renderApp('/sessao/ativa');
    expect(await screen.findByText(SESSION_ACTIVE_MARKER, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByTestId('location-probe').textContent).toBe(paths.sessaoAtivaSemComunidade);
  });

  it('renderiza a tela de sessão ativa da própria comunidade em /comunidades/c1/sessoes/ativa', async () => {
    seedLocalDb({ communities: [community], activeSession: liveSessionC1 });
    renderApp('/comunidades/c1/sessoes/ativa');
    expect(await screen.findByText(SESSION_ACTIVE_MARKER, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByTestId('location-probe').textContent).toBe(paths.sessaoAtiva('c1'));
  });

  it('a agenda leva à inscrição da pelada marcada', async () => {
    const amanha = new Date(Date.now() + 86400000).toISOString().split('T')[0];
    seedLocalDb({
      communities: [community],
      sessions: [
        {
          id: 's1',
          name: 'Pelada de quinta',
          date: amanha,
          status: 'configured',
          communityId: 'c1',
        } as Partial<Session>,
      ],
    });
    renderApp(paths.inscricao('c1', 's1'));
    expect(await screen.findByRole('heading', { name: /inscri/i })).toBeTruthy();
  });

  it('sem conta, o link da pelada mostra o convite em vez de jogar para /comunidades', async () => {
    supabaseMock.isSupabaseConfigured = false;
    renderApp('/comunidades/c-desconhecida/sessoes/s1/inscricao', { kind: 'anonymous' });

    expect(await screen.findByRole('heading', { name: /garantir sua vaga/i })).toBeTruthy();
  });

  it('o convite leva o destino para o cadastro, senao a pessoa volta para o painel', async () => {
    supabaseMock.isSupabaseConfigured = false;
    renderApp('/comunidades/c-desconhecida/sessoes/s1/inscricao', { kind: 'anonymous' });

    const criar = await screen.findByRole('link', { name: /criar conta/i });
    expect(criar.getAttribute('href')).toContain(
      'proxima=%2Fcomunidades%2Fc-desconhecida%2Fsessoes%2Fs1%2Finscricao',
    );
  });

  it('a rota do convite existe e vive fora do shell da comunidade', async () => {
    supabaseMock.isSupabaseConfigured = false;
    renderApp('/convite/AB12CD');

    expect(
      await screen.findByRole('heading', { name: 'Este convite não está disponível' }),
    ).toBeTruthy();
  });

  it('sem conta, o convite tambem leva o destino para o cadastro', async () => {
    supabaseMock.isSupabaseConfigured = false;
    renderApp('/convite/AB12CD?pelada=s1', { kind: 'anonymous' });

    const criar = await screen.findByRole('link', { name: /criar conta/i });
    expect(criar.getAttribute('href')).toContain('proxima=%2Fconvite%2FAB12CD');
  });

  it('a rota do sorteio existe e nao cai no wizard direto', async () => {
    const amanha = new Date(Date.now() + 86400000).toISOString().split('T')[0];
    seedLocalDb({
      communities: [community],
      sessions: [
        {
          id: 's1',
          name: 'Pelada de quinta',
          date: amanha,
          status: 'draft',
          communityId: 'c1',
        } as Partial<Session>,
      ],
    });
    renderApp(paths.sortear('c1', 's1'));

    // Sem quadro carregado o portao fica conferindo; o que importa e que a
    // rota respondeu em vez de redirecionar.
    expect(await screen.findByRole('status')).toBeTruthy();
  });
});
