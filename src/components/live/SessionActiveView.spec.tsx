import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { buildSessionActiveViewContract } from '@app/screens/sessionActiveView/sessionActiveViewContract';
import { SessionActiveView } from './SessionActiveView';
import type { PointEvent } from '@shared/types';
import { makeFreePlayConfig, makeGame, makeSession, makeTeam } from '../../test/fixtures';

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'u1' }, isSupabaseConfigured: true }),
}));

const teamA = makeTeam('ta', 's1', []);
const teamB = makeTeam('tb', 's1', []);
const pelada = makeSession('s1', {
  status: 'active',
  type: 'free_play',
  teamIds: ['ta', 'tb'],
  config: makeFreePlayConfig(),
});
const jogo = makeGame('g1', 's1', { teamAId: 'ta', teamBId: 'tb', status: 'active' });

function renderPlacar(offline: boolean, readOnly = false, pointEvents: PointEvent[] = []) {
  const noop = () => {};
  return render(
    <MemoryRouter>
      <SessionActiveView
        contract={buildSessionActiveViewContract({
          activeSession: pelada,
          games: [jogo],
          pointEvents,
          players: [],
          sessionTeams: [teamA, teamB],
          gameReports: [],
          currentDeviceId: 'aparelho',
          offline,
          readOnly,
          setGames: noop,
          setPointEvents: noop,
          setGameReports: noop,
          setActiveSession: noop,
          onExit: noop,
          onFinishSession: noop,
        })}
      />
    </MemoryRouter>,
  );
}

describe('SessionActiveView sem sinal', () => {
  it('trava placar, desfazer, destaque, fila e encerrar quando offline e mostra o aviso de sem conexao', () => {
    const peladaComFila = makeSession('s1', {
      status: 'active',
      type: 'free_play',
      teamIds: ['ta', 'tb'],
      config: { ...makeFreePlayConfig(), initialQueue: ['ta', 'tb'] },
    });
    const highlight: PointEvent = {
      id: 'h1',
      sessionId: 's1',
      gameId: 'g1',
      sequenceNumber: 1,
      scoringTeamId: 'ta',
      concedingTeamId: 'tb',
      scoreBefore: { teamA: 0, teamB: 0 },
      scoreAfter: { teamA: 0, teamB: 0 },
      eventKind: 'highlight',
      timestamp: '2026-10-05T20:00:00.000Z',
    };
    const noop = () => {};
    render(
      <MemoryRouter>
        <SessionActiveView
          contract={buildSessionActiveViewContract({
            activeSession: peladaComFila,
            games: [jogo],
            pointEvents: [highlight],
            players: [],
            sessionTeams: [teamA, teamB],
            gameReports: [],
            currentDeviceId: 'aparelho',
            offline: true,
            readOnly: false,
            setGames: noop,
            setPointEvents: noop,
            setGameReports: noop,
            setActiveSession: noop,
            onExit: noop,
            onFinishSession: noop,
          })}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('status').textContent).toBe(
      'Sem conexão. O placar volta quando o sinal voltar.',
    );
    expect(
      (screen.getByRole('button', { name: /desfazer ponto/i }) as HTMLButtonElement).disabled,
    ).toBe(true);
    for (const botao of screen.getAllByRole('button', { name: /\+1/ })) {
      expect((botao as HTMLButtonElement).disabled).toBe(true);
    }
    for (const botao of screen.getAllByRole('button', { name: /encerrar pelada/i })) {
      expect((botao as HTMLButtonElement).disabled).toBe(true);
    }
    expect((screen.getByTitle('Remover lance') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /registrar lance/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /fila de espera/i }));
    for (const botao of screen.getAllByTitle(/mover para cima|mover para baixo|remover da fila/i)) {
      expect((botao as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it('com sinal, placar, desfazer e encerrar ficam liberados', () => {
    renderPlacar(false, false);
    expect(screen.queryByText(/sem conexão/i)).toBeNull();
    expect(
      (screen.getByRole('button', { name: /desfazer ponto/i }) as HTMLButtonElement).disabled,
    ).toBe(false);
    for (const botao of screen.getAllByRole('button', { name: /\+1/ })) {
      expect((botao as HTMLButtonElement).disabled).toBe(false);
    }
    for (const botao of screen.getAllByRole('button', { name: /encerrar pelada/i })) {
      expect((botao as HTMLButtonElement).disabled).toBe(false);
    }
  });
});

describe('SessionActiveView encerrar com modal aberto', () => {
  it('perde o sinal com o modal aberto e o confirmar fica travado', () => {
    const noop = () => {};
    const onFinishSession = vi.fn();
    const contract = (offline: boolean) =>
      buildSessionActiveViewContract({
        activeSession: pelada,
        games: [jogo],
        pointEvents: [],
        players: [],
        sessionTeams: [teamA, teamB],
        gameReports: [],
        currentDeviceId: 'aparelho',
        offline,
        setGames: noop,
        setPointEvents: noop,
        setGameReports: noop,
        setActiveSession: noop,
        onExit: noop,
        onFinishSession,
      });
    const tela = (c: ReturnType<typeof contract>) => (
      <MemoryRouter>
        <SessionActiveView contract={c} />
      </MemoryRouter>
    );
    const { rerender } = render(tela(contract(false)));
    fireEvent.click(screen.getAllByRole('button', { name: /encerrar pelada/i })[0]);
    rerender(tela(contract(true)));
    const confirmar = screen.getByRole('button', { name: /confirmar & encerrar/i });
    expect((confirmar as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(confirmar);
    expect(onFinishSession).not.toHaveBeenCalled();
    expect(
      screen.getAllByText('Sem conexão. O placar volta quando o sinal voltar.').length,
    ).toBeGreaterThan(1);
  });
});

describe('SessionActiveView para quem acompanha', () => {
  it('membro ve o placar sem os botoes de marcar, e sabe por que', () => {
    renderPlacar(false, true);
    expect(screen.getByRole('status').textContent).toContain(
      'Você está acompanhando ao vivo. Só quem organiza marca o placar.',
    );
    expect(
      (screen.getByRole('button', { name: /desfazer ponto/i }) as HTMLButtonElement).disabled,
    ).toBe(true);
    for (const botao of screen.getAllByRole('button', { name: /encerrar/i })) {
      expect((botao as HTMLButtonElement).disabled).toBe(true);
    }
    const marcar = screen.getAllByRole('button', { name: /\+1/ });
    expect(marcar.length).toBeGreaterThan(0);
    for (const botao of marcar) {
      expect((botao as HTMLButtonElement).disabled).toBe(true);
    }
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('SessionActiveView eventos', () => {
  const ponto = (id: string, segundos: number, antes: number, deletedAt?: string): PointEvent => ({
    id,
    sessionId: 's1',
    gameId: 'g1',
    sequenceNumber: antes + 1,
    scoringTeamId: 'ta',
    concedingTeamId: 'tb',
    scoreBefore: { teamA: antes, teamB: 0 },
    scoreAfter: { teamA: antes + 1, teamB: 0 },
    timestamp: new Date(Date.UTC(2026, 9, 5, 20, 0, segundos)).toISOString(),
    deletedAt,
  });

  it('o ponto desfeito aparece marcado e fica fora da contagem', () => {
    renderPlacar(false, false, [
      ponto('p1', 1, 0),
      ponto('p2', 2, 1, '2026-10-05T20:00:03.000Z'),
      ponto('p3', 4, 1),
    ]);
    expect(screen.getByRole('button', { name: /eventos \(2\)/i })).toBeDefined();
    expect(screen.getAllByText('Desfeito')).toHaveLength(1);
  });
});

describe('SessionActiveView quem acompanha', () => {
  it('avisa quando o placar para por mais de 3 minutos', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-05T20:05:00.000Z'));
    const ultimo: PointEvent = {
      id: 'p1',
      sessionId: 's1',
      gameId: 'g1',
      sequenceNumber: 1,
      scoringTeamId: 'ta',
      concedingTeamId: 'tb',
      scoreBefore: { teamA: 0, teamB: 0 },
      scoreAfter: { teamA: 1, teamB: 0 },
      timestamp: '2026-10-05T20:00:00.000Z',
    };
    renderPlacar(false, true, [ultimo]);
    expect(
      screen.getByText('Último ponto há 5 min — quem marca pode estar sem sinal'),
    ).toBeTruthy();
    vi.useRealTimers();
  });
});

describe('SessionActiveView torneio sem sinal', () => {
  it('o encerrar e iniciar do torneio ficam desabilitados sem sinal, enquanto Sair e abas seguem habilitados', () => {
    const noop = () => {};
    const torneio = makeSession('t1', {
      status: 'active',
      type: 'tournament',
      teamIds: ['ta', 'tb'],
      config: { type: 'tournament', format: 'round_robin' } as never,
    });
    render(
      <MemoryRouter>
        <SessionActiveView
          contract={buildSessionActiveViewContract({
            activeSession: torneio,
            games: [],
            pointEvents: [],
            players: [],
            sessionTeams: [makeTeam('ta', 't1', []), makeTeam('tb', 't1', [])],
            gameReports: [],
            currentDeviceId: 'aparelho',
            offline: true,
            readOnly: false,
            setGames: noop,
            setPointEvents: noop,
            setGameReports: noop,
            setActiveSession: noop,
            onExit: noop,
            onFinishSession: noop,
          })}
        />
      </MemoryRouter>,
    );
    const encerrar = screen.getAllByRole('button', { name: /^encerrar/i });
    expect(encerrar.length).toBeGreaterThan(0);
    for (const botao of encerrar) {
      expect((botao as HTMLButtonElement).disabled).toBe(true);
    }
    expect(
      (screen.getByRole('button', { name: /começar o torneio/i }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect((screen.getByRole('button', { name: /^sair$/i }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    for (const tabName of [/^classificação$/i, /tabela de jogos/i, /^artilharia & prêmios$/i]) {
      expect((screen.getByRole('button', { name: tabName }) as HTMLButtonElement).disabled).toBe(
        false,
      );
    }
  });

  it('usa fallback direct_3 quando tieBreakMethod esta ausente na metadata e config', () => {
    const noop = () => {};
    const semTieBreak = makeSession('s1', {
      status: 'active',
      type: 'free_play',
      teamIds: ['ta', 'tb'],
      config: { ...makeFreePlayConfig(), tieBreakMethod: undefined } as never,
    });
    render(
      <MemoryRouter>
        <SessionActiveView
          contract={buildSessionActiveViewContract({
            activeSession: semTieBreak,
            games: [jogo],
            pointEvents: [],
            players: [],
            sessionTeams: [teamA, teamB],
            gameReports: [],
            currentDeviceId: 'aparelho',
            offline: false,
            readOnly: false,
            setGames: noop,
            setPointEvents: noop,
            setGameReports: noop,
            setActiveSession: noop,
            onExit: noop,
            onFinishSession: noop,
          })}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Até 15 pts · 3 Direto/i)).toBeTruthy();
  });
});
