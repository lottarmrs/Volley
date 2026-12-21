import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeGame, makePlayer, makeSession, makeTeam } from '../test/fixtures';
import { Game, GameReport, Player, PointEvent, Session, Team } from '../types';
import { useLiveSession } from './useLiveSession';

interface HarnessInput {
  session: Session | null;
  initialGames: Game[];
  players: Player[];
  teams: Team[];
}

function useHarness({ session, initialGames, players, teams }: HarnessInput) {
  const [games, setGames] = useState(initialGames);
  const [pointEvents, setPointEvents] = useState<PointEvent[]>([]);
  const [gameReports, setGameReports] = useState<GameReport[]>([]);
  const live = useLiveSession(
    session,
    games,
    setGames,
    pointEvents,
    setPointEvents,
    players,
    teams,
    gameReports,
    setGameReports,
  );
  return { live, games, pointEvents, gameReports };
}

function buildFixture(sessionOverrides: Partial<Session> = {}, gameOverrides: Partial<Game> = {}) {
  const session = makeSession('s1', sessionOverrides);
  const players = [makePlayer('p1'), makePlayer('p2')];
  const teams = [makeTeam('team-a', 's1', ['p1']), makeTeam('team-b', 's1', ['p2'])];
  const initialGames = [makeGame('g1', 's1', gameOverrides)];
  return { session, players, teams, initialGames };
}

function buildTournamentFixture(initialGames: Game[]) {
  const session = makeSession('s1', {
    type: 'tournament',
    config: {
      type: 'tournament',
      format: 'round_robin',
      teamCount: 2,
      maxPoints: 12,
      tieBreakMethod: 'direct_3',
      hardPointCap: null,
      classificationPoints: { win: 3, loss: 0 },
    } as any,
  });
  const players = [makePlayer('p1'), makePlayer('p2')];
  const teams = [makeTeam('team-a', 's1', ['p1']), makeTeam('team-b', 's1', ['p2'])];
  return { session, players, teams, initialGames };
}

describe('useLiveSession', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('expõe o jogo ativo da sessão como currentGame', () => {
    const { result } = renderHook(() => useHarness(buildFixture()));
    expect(result.current.live.currentGame?.id).toBe('g1');
    expect(result.current.live.sessionGames).toHaveLength(1);
  });

  it('registerPoint cria o PointEvent e incrementa o placar', () => {
    const { result } = renderHook(() => useHarness(buildFixture()));
    act(() => {
      result.current.live.registerPoint('team-a', 'p1', 'attack');
    });
    expect(result.current.pointEvents).toHaveLength(1);
    expect(result.current.pointEvents[0]).toMatchObject({
      scoringTeamId: 'team-a',
      concedingTeamId: 'team-b',
      playerId: 'p1',
      reason: 'attack',
      scoreBefore: { teamA: 0, teamB: 0 },
      scoreAfter: { teamA: 1, teamB: 0 },
    });
    expect(result.current.games[0].scoreA).toBe(1);
    expect(result.current.games[0].status).toBe('active');
  });

  it('finaliza o jogo e gera relatório ao atingir maxPoints com 2 de vantagem', () => {
    const { result } = renderHook(() => useHarness(buildFixture({}, { scoreA: 14, scoreB: 10 })));
    act(() => {
      result.current.live.registerPoint('team-a');
    });
    const game = result.current.games[0];
    expect(game.status).toBe('finished');
    expect(game.winnerTeamId).toBe('team-a');
    expect(game.loserTeamId).toBe('team-b');
    expect(game.finishReason).toBe('auto');
    expect(result.current.gameReports).toHaveLength(1);
    expect(result.current.gameReports[0].winnerTeamId).toBe('team-a');
  });

  it('não finaliza em maxPoints sem 2 de vantagem (win_by_2)', () => {
    const { result } = renderHook(() => useHarness(buildFixture({}, { scoreA: 14, scoreB: 14 })));
    act(() => {
      result.current.live.registerPoint('team-a');
    });
    expect(result.current.games[0].scoreA).toBe(15);
    expect(result.current.games[0].status).toBe('active');
    expect(result.current.gameReports).toHaveLength(0);
  });

  it('ignora o segundo ponto dentro da janela de 200ms (guard anti-duplo-clique)', () => {
    const { result } = renderHook(() => useHarness(buildFixture()));
    act(() => {
      result.current.live.registerPoint('team-a');
      result.current.live.registerPoint('team-a');
    });
    expect(result.current.pointEvents).toHaveLength(1);

    act(() => {
      vi.advanceTimersByTime(200);
    });
    act(() => {
      result.current.live.registerPoint('team-a');
    });
    expect(result.current.pointEvents).toHaveLength(2);
  });

  it('rejeita ponto de jogador que não pertence ao time que pontuou', () => {
    const { result } = renderHook(() => useHarness(buildFixture()));
    act(() => {
      result.current.live.registerPoint('team-a', 'p2', 'attack');
    });
    expect(result.current.pointEvents).toHaveLength(0);
    expect(result.current.games[0].scoreA).toBe(0);
  });

  it('não registra ponto com a sessão pausada', () => {
    const { result } = renderHook(() => useHarness(buildFixture({ status: 'paused' })));
    act(() => {
      result.current.live.registerPoint('team-a');
    });
    expect(result.current.pointEvents).toHaveLength(0);
  });
});

describe('useLiveSession multi-set and tournament scheduling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('registerPoint fecha set multi-set e zera o placar do proximo set', () => {
    const config = {
      ...makeSession('s1').config!,
      maxPoints: 12,
      tieBreakMethod: 'direct_3' as const,
    };
    const { result } = renderHook(() =>
      useHarness(
        buildFixture({ config }, { scoreA: 11, scoreB: 9, setTargets: [12, 12, 7], sets: [] }),
      ),
    );

    act(() => {
      result.current.live.registerPoint('team-a');
    });

    expect(result.current.pointEvents[0]).toMatchObject({
      scoreBefore: { teamA: 11, teamB: 9 },
      scoreAfter: { teamA: 12, teamB: 9 },
    });
    expect(result.current.games[0]).toMatchObject({
      scoreA: 0,
      scoreB: 0,
      sets: [{ scoreA: 12, scoreB: 9 }],
      status: 'active',
    });
  });

  it('undoLastPoint remove o set final e reabre a partida multi-set', () => {
    const config = {
      ...makeSession('s1').config!,
      maxPoints: 12,
      tieBreakMethod: 'direct_3' as const,
    };
    const { result } = renderHook(() =>
      useHarness(
        buildFixture(
          { config },
          {
            scoreA: 11,
            scoreB: 7,
            setTargets: [12, 12, 7],
            sets: [{ scoreA: 12, scoreB: 9 }],
          },
        ),
      ),
    );

    act(() => {
      result.current.live.registerPoint('team-a');
    });
    expect(result.current.games[0].status).toBe('finished');
    expect(result.current.games[0].sets).toEqual([
      { scoreA: 12, scoreB: 9 },
      { scoreA: 12, scoreB: 7 },
    ]);

    act(() => {
      result.current.live.undoLastPoint();
    });

    expect(result.current.pointEvents).toHaveLength(1);
    expect(result.current.pointEvents[0].deletedAt).toBeTruthy();
    expect(result.current.live.sessionPoints).toHaveLength(0);
    expect(result.current.live.undonePoints).toHaveLength(1);
    expect(result.current.gameReports).toHaveLength(0);
    expect(result.current.games[0]).toMatchObject({
      status: 'active',
      winnerTeamId: null,
      loserTeamId: null,
      finishedAt: null,
      scoreA: 11,
      scoreB: 7,
      sets: [{ scoreA: 12, scoreB: 9 }],
    });
  });

  it('desfazer duas vezes seguidas desfaz dois pontos, nao o mesmo duas vezes', () => {
    const { result } = renderHook(() => useHarness(buildFixture()));
    act(() => {
      result.current.live.registerPoint('team-a');
    });
    act(() => {
      vi.advanceTimersByTime(300);
      result.current.live.registerPoint('team-b');
    });
    act(() => {
      result.current.live.undoLastPoint();
    });
    act(() => {
      result.current.live.undoLastPoint();
    });

    expect(result.current.games[0]).toMatchObject({ scoreA: 0, scoreB: 0 });
    expect(result.current.live.sessionPoints).toHaveLength(0);
    expect(result.current.live.undonePoints).toHaveLength(2);
  });

  it('ponto marcado depois do desfazer nao conta o desfeito', () => {
    const { result } = renderHook(() => useHarness(buildFixture()));
    act(() => {
      result.current.live.registerPoint('team-a', 'p1', 'attack');
    });
    act(() => {
      result.current.live.undoLastPoint();
    });
    act(() => {
      vi.advanceTimersByTime(300);
      result.current.live.registerPoint('team-b', 'p2', 'attack');
    });

    expect(result.current.games[0]).toMatchObject({ scoreA: 0, scoreB: 1 });
    expect(result.current.live.sessionPoints.map((p) => p.scoringTeamId)).toEqual(['team-b']);
    expect(result.current.live.scoringRanking.map((r) => r.playerId)).toEqual(['p2']);
  });

  it('reordena partidas ativas ou pausadas dentro da tabela', () => {
    const initialGames = [
      makeGame('g1', 's1', {
        type: 'tournament',
        status: 'active',
        sequenceNumber: 1,
        stage: 'group',
      }),
      makeGame('g2', 's1', {
        type: 'tournament',
        status: 'scheduled',
        sequenceNumber: 2,
        stage: 'group',
      }),
    ];
    const { result } = renderHook(() => useHarness(buildTournamentFixture(initialGames)));

    act(() => {
      result.current.live.reorderScheduledGame('g1', 'down');
    });

    expect(result.current.games.map((g) => [g.id, g.sequenceNumber])).toEqual([
      ['g2', 1],
      ['g1', 2],
    ]);
  });

  it('iniciar outro jogo de torneio abre o novo ativo e mantem o anterior pausado', () => {
    const initialGames = [
      makeGame('g1', 's1', { type: 'tournament', status: 'paused', sequenceNumber: 1 }),
      makeGame('g2', 's1', { type: 'tournament', status: 'scheduled', sequenceNumber: 2 }),
    ];
    const { result } = renderHook(() => useHarness(buildTournamentFixture(initialGames)));

    act(() => {
      result.current.live.startNextGame(vi.fn());
    });

    expect(result.current.live.currentGame?.id).toBe('g2');
    expect(result.current.games.find((g) => g.id === 'g1')?.status).toBe('paused');
    expect(result.current.games.find((g) => g.id === 'g2')?.status).toBe('active');
  });

  it('avalia direct_3 em metadata mesmo quando activeSession.config é undefined', () => {
    const { result } = renderHook(() =>
      useHarness(
        buildFixture(
          { config: undefined },
          {
            scoreA: 16,
            scoreB: 16,
            setTargets: [15],
            metadata: {
              tieBreakMethod: 'direct_3',
              maxPoints: 15,
              hardPointCap: null,
            },
          },
        ),
      ),
    );

    act(() => {
      result.current.live.registerPoint('team-a');
    });

    expect(result.current.games[0]).toMatchObject({
      scoreA: 17,
      scoreB: 16,
      status: 'finished',
      winnerTeamId: 'team-a',
      finishReason: 'auto',
    });
  });

  it('avalia set multi-set com regras em metadata mesmo quando activeSession.config é undefined', () => {
    const { result } = renderHook(() =>
      useHarness(
        buildFixture(
          { config: undefined },
          {
            scoreA: 13,
            scoreB: 13,
            setTargets: [12, 12, 7],
            sets: [],
            metadata: {
              tieBreakMethod: 'direct_3',
              maxPoints: 12,
              hardPointCap: null,
            },
          },
        ),
      ),
    );

    act(() => {
      result.current.live.registerPoint('team-a');
    });

    expect(result.current.games[0]).toMatchObject({
      scoreA: 0,
      scoreB: 0,
      sets: [{ scoreA: 14, scoreB: 13 }],
      status: 'active',
    });
  });

  it('registerWalkover usa maxPoints de game.metadata quando activeSession.config é undefined', () => {
    const { result } = renderHook(() =>
      useHarness(
        buildFixture(
          { config: undefined },
          {
            status: 'scheduled',
            metadata: {
              tieBreakMethod: 'direct_3',
              maxPoints: 21,
              hardPointCap: null,
            },
          },
        ),
      ),
    );

    act(() => {
      result.current.live.registerWalkover('g1', 'team-a');
    });

    expect(result.current.games[0]).toMatchObject({
      status: 'walkover',
      scoreA: 21,
      scoreB: 0,
      winnerTeamId: 'team-a',
      loserTeamId: 'team-b',
      finishReason: 'walkover',
    });
  });

  it('registerWalkover gera 2x0 (25x0 / 25x0) em jogo multi-set (setTargets [25, 25, 15])', () => {
    const { result } = renderHook(() =>
      useHarness(
        buildFixture(
          { config: undefined },
          {
            status: 'scheduled',
            setTargets: [25, 25, 15],
            metadata: {
              tieBreakMethod: 'direct_3',
              maxPoints: 25,
              hardPointCap: null,
            },
          },
        ),
      ),
    );

    act(() => {
      result.current.live.registerWalkover('g1', 'team-b');
    });

    expect(result.current.games[0]).toMatchObject({
      status: 'walkover',
      scoreA: 0,
      scoreB: 25,
      sets: [
        { scoreA: 0, scoreB: 25 },
        { scoreA: 0, scoreB: 25 },
      ],
      winnerTeamId: 'team-b',
      loserTeamId: 'team-a',
      finishReason: 'walkover',
    });
  });
});
