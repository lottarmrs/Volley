import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createChampionship,
  getSeasonStandings,
  materializeRound,
  buildWalkoverMaterializedRound,
  resolveChampionshipPlayoffs,
  bindMaterializedRoundToSession,
  getSeasonAwards,
  detachChampionshipTeamBridges,
  getRoundPlayStatus,
  resolveRoundSessionOpening,
  ensureNoOtherActiveSession,
} from './championshipUseCases';
import {
  PRESET_LEAGUE_9_WEEKS_POINTS,
  PRESET_LEAGUE_9_WEEKS_REGULATION,
} from '../logic/championshipSchedule';
import type { Championship, ChampionshipRound, ChampionshipTeam, Game, PointEvent } from '../types';
import { makePlayer, makeGame, makeTeam, makeSession } from '../test/fixtures';
import { mapDbToGame, mapGameToDb } from '../infra/supabase/operationalCloudService';

test('createChampionship generates one round per abstract match from generateTournamentSchedule, each with a real date', () => {
  const result = createChampionship({
    communityId: 'community-1',
    name: 'Liga de Verao',
    format: 'round_robin',
    classificationPoints: { win: 3, loss: 0 },
    recurrenceRule: {
      daysOfWeek: [2],
      time: '20:00',
      startDate: '2026-08-01',
      endDate: null,
    },
    teams: [
      { id: 'team-1', name: 'Time A', playerIds: ['p1', 'p2'] },
      { id: 'team-2', name: 'Time B', playerIds: ['p3', 'p4'] },
      { id: 'team-3', name: 'Time C', playerIds: ['p5', 'p6'] },
    ],
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  // 3 teams round_robin = 3 rounds (with a bye each round).
  assert.equal(result.value.rounds.length, 3);
  assert.ok(result.value.rounds.every((r) => !!r.scheduledDate));
  assert.ok(result.value.rounds.every((r) => r.round >= 1 && r.round <= 3));
});

test('createChampionship rejects fewer than 2 teams', () => {
  const result = createChampionship({
    communityId: 'community-1',
    name: 'Liga Curta',
    format: 'round_robin',
    classificationPoints: { win: 3, loss: 0 },
    recurrenceRule: { daysOfWeek: [2], time: '20:00', startDate: '2026-08-01', endDate: null },
    teams: [{ id: 'team-1', name: 'Time A', playerIds: ['p1'] }],
  });

  assert.equal(result.ok, false);
});

test('createChampionship rejects a recurrence window that cannot schedule every round', () => {
  const result = createChampionship({
    communityId: 'community-1',
    name: 'Liga curta demais',
    format: 'round_robin',
    classificationPoints: { win: 3, loss: 0 },
    recurrenceRule: {
      daysOfWeek: [2],
      time: '20:00',
      startDate: '2026-08-01',
      endDate: '2026-08-04',
    },
    teams: [
      { id: 'team-1', name: 'Time A', playerIds: ['p1'] },
      { id: 'team-2', name: 'Time B', playerIds: ['p2'] },
      { id: 'team-3', name: 'Time C', playerIds: ['p3'] },
      { id: 'team-4', name: 'Time D', playerIds: ['p4'] },
    ],
  });

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.match(result.error.message, /recorrência/i);
});

test('detachChampionshipTeamBridges preserves history while removing deleted season references', () => {
  const now = '2026-07-26T12:00:00.000Z';
  const affected = makeTeam('session-team-a', 'session-1', [], {
    championshipTeamId: 'champ-team-a',
    syncStatus: 'synced',
  });
  const unaffected = makeTeam('session-team-b', 'session-1', [], {
    championshipTeamId: 'champ-team-b',
    syncStatus: 'synced',
  });

  const result = detachChampionshipTeamBridges(
    [affected, unaffected],
    new Set(['champ-team-a']),
    now,
  );

  assert.deepEqual(result[0], {
    ...affected,
    championshipTeamId: undefined,
    syncStatus: 'pending',
    updatedAt: now,
  });
  assert.deepEqual(result[1], unaffected);
});

test('getSeasonStandings aggregates games across multiple sessions using the championshipTeamId remap', () => {
  const teams = [
    { id: 'session1-teamA', championshipTeamId: 'champ-team-1' },
    { id: 'session1-teamB', championshipTeamId: 'champ-team-2' },
    { id: 'session2-teamA', championshipTeamId: 'champ-team-1' },
    { id: 'session2-teamB', championshipTeamId: 'champ-team-2' },
  ];
  const games = [
    makeGame('g1', 'session-1', {
      teamAId: 'session1-teamA',
      teamBId: 'session1-teamB',
      winnerTeamId: 'session1-teamA',
      loserTeamId: 'session1-teamB',
      status: 'finished',
    }),
    makeGame('g2', 'session-2', {
      teamAId: 'session2-teamA',
      teamBId: 'session2-teamB',
      winnerTeamId: 'session2-teamB',
      loserTeamId: 'session2-teamA',
      status: 'finished',
    }),
  ];

  const standings = getSeasonStandings({
    championshipTeamIds: ['champ-team-1', 'champ-team-2'],
    classificationPoints: { win: 3, loss: 0 },
    sessionTeams: teams,
    games,
  });

  const team1 = standings.find((s) => s.teamId === 'champ-team-1')!;
  const team2 = standings.find((s) => s.teamId === 'champ-team-2')!;
  assert.equal(team1.wins, 1);
  assert.equal(team1.losses, 1);
  assert.equal(team2.wins, 1);
  assert.equal(team2.losses, 1);
});

test('a pelada online guarda o id de nuvem do time da liga, e a tabela conta mesmo assim', () => {
  const standings = getSeasonStandings({
    championshipTeamIds: ['local-1', 'local-2'],
    championshipTeams: [
      { id: 'local-1', cloudId: 'nuvem-1' },
      { id: 'local-2', cloudId: 'nuvem-2' },
    ],
    classificationPoints: { win: 3, loss: 0 },
    sessionTeams: [
      { id: 'tA', championshipTeamId: 'nuvem-1' },
      { id: 'tB', championshipTeamId: 'nuvem-2' },
    ],
    games: [
      makeGame('g1', 's1', {
        teamAId: 'tA',
        teamBId: 'tB',
        winnerTeamId: 'tA',
        loserTeamId: 'tB',
        status: 'finished',
      }),
    ],
  });
  const vencedor = standings.find((s) => s.teamId === 'local-1')!;
  assert.equal(vencedor.wins, 1);
  assert.equal(vencedor.classificationPoints, 3);
});

// ─── materializeRound ──────────────────────────────────────────────────────

function championshipTeam(overrides: Partial<ChampionshipTeam> = {}): ChampionshipTeam {
  return {
    id: 'champ-team-1',
    championshipId: 'champ-1',
    name: 'Time A',
    playerIds: ['p1', 'p2'],
    updatedAt: '2026-07-25T00:00:00.000Z',
    ...overrides,
  };
}

function championshipRound(overrides: Partial<ChampionshipRound> = {}): ChampionshipRound {
  return {
    id: 'round-1',
    championshipId: 'champ-1',
    round: 1,
    teamAId: 'champ-team-1',
    teamBId: 'champ-team-2',
    scheduledDate: '2026-08-04T20:00',
    skipped: false,
    updatedAt: '2026-07-25T00:00:00.000Z',
    ...overrides,
  };
}

test('materializeRound rejects a skipped round without materializing anything', () => {
  const round = championshipRound({ skipped: true });
  const teamA = championshipTeam({ id: 'champ-team-1', playerIds: ['p1', 'p2'] });
  const teamB = championshipTeam({ id: 'champ-team-2', name: 'Time B', playerIds: ['p3', 'p4'] });

  const result = materializeRound(round, [teamA, teamB], 'community-1', '2026-08-04T00:00:00.000Z');

  assert.equal(result.ok, false);
});

test('materializeRound builds a Session/Teams/Game whose team playerIds match the source ChampionshipTeams', () => {
  const round = championshipRound();
  const teamA = championshipTeam({ id: 'champ-team-1', name: 'Time A', playerIds: ['p1', 'p2'] });
  const teamB = championshipTeam({ id: 'champ-team-2', name: 'Time B', playerIds: ['p3', 'p4'] });

  const result = materializeRound(round, [teamA, teamB], 'community-1', '2026-08-04T00:00:00.000Z');

  assert.equal(result.ok, true);
  if (!result.ok) return;

  const { session, teams, game } = result.value;

  assert.equal(session.communityId, 'community-1');
  assert.equal(session.type, 'tournament');
  assert.equal(session.date, round.scheduledDate);

  assert.equal(teams.length, 2);
  const materializedA = teams.find((t) => t.championshipTeamId === 'champ-team-1')!;
  const materializedB = teams.find((t) => t.championshipTeamId === 'champ-team-2')!;
  assert.deepEqual(materializedA.playerIds, teamA.playerIds);
  assert.deepEqual(materializedB.playerIds, teamB.playerIds);
  assert.equal(materializedA.generatedByAlgorithm, false);
  assert.equal(materializedA.locked, true);

  assert.equal(game.teamAId, materializedA.id);
  assert.equal(game.teamBId, materializedB.id);
  assert.equal(game.sessionId, session.id);
  assert.equal(session.teamIds.includes(materializedA.id), true);
  assert.equal(session.teamIds.includes(materializedB.id), true);
});

test('materializeRound rejects a round whose teams are not found in the given roster', () => {
  const round = championshipRound({ teamAId: 'missing-team' });
  const teamB = championshipTeam({ id: 'champ-team-2' });

  const result = materializeRound(round, [teamB], 'community-1', '2026-08-04T00:00:00.000Z');

  assert.equal(result.ok, false);
});

test('materializeRound builds a Session already active with its match scheduled, ready to start live', () => {
  const round = championshipRound();
  const teamA = championshipTeam({ id: 'champ-team-1' });
  const teamB = championshipTeam({ id: 'champ-team-2', name: 'Time B', playerIds: ['p3', 'p4'] });

  const result = materializeRound(round, [teamA, teamB], 'community-1', '2026-08-04T00:00:00.000Z');

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.session.status, 'active');
  assert.equal(result.value.game.status, 'scheduled');
});

test('materializeRound populates setTargets and match rule fields in game.metadata', () => {
  const round = championshipRound();
  const teamA = championshipTeam({ id: 'champ-team-1' });
  const teamB = championshipTeam({ id: 'champ-team-2', name: 'Time B', playerIds: ['p3', 'p4'] });

  const result = materializeRound(round, [teamA, teamB], 'community-1', '2026-08-04T00:00:00.000Z');

  assert.equal(result.ok, true);
  if (!result.ok) return;
  const { game } = result.value;
  assert.deepEqual(game.setTargets, [15]);
  assert.equal(game.metadata?.tieBreakMethod, 'direct_3');
  assert.equal(game.metadata?.maxPoints, 15);
  assert.equal(game.metadata?.hardPointCap, null);
});

test('mapDbToGame(mapGameToDb(...)) preserves setTargets and match rule metadata', () => {
  const round = championshipRound();
  const teamA = championshipTeam({ id: 'champ-team-1' });
  const teamB = championshipTeam({ id: 'champ-team-2', name: 'Time B', playerIds: ['p3', 'p4'] });

  const result = materializeRound(round, [teamA, teamB], 'community-1', '2026-08-04T00:00:00.000Z');
  assert.equal(result.ok, true);
  if (!result.ok) return;

  const roundTripped = mapDbToGame(mapGameToDb(result.value.game, 'owner-1', 'comm-1'));
  assert.deepEqual(roundTripped.setTargets, [15]);
  assert.equal(roundTripped.metadata?.tieBreakMethod, 'direct_3');
  assert.equal(roundTripped.metadata?.maxPoints, 15);
  assert.equal(roundTripped.metadata?.hardPointCap, null);
});

// ─── round play status and session opening ────────────────────────────────

test('getRoundPlayStatus is scheduled while the round has no Session', () => {
  assert.equal(getRoundPlayStatus(championshipRound(), []), 'scheduled');
});

test('getRoundPlayStatus is in_progress while the round Session is not finished', () => {
  const round = championshipRound({ sessionId: 'session-1' });
  const session = makeSession('session-1', { status: 'active' });
  assert.equal(getRoundPlayStatus(round, [session]), 'in_progress');
});

test('getRoundPlayStatus is played only once the round Session is finished', () => {
  const round = championshipRound({ sessionId: 'session-1' });
  const session = makeSession('session-1', { status: 'finished' });
  assert.equal(getRoundPlayStatus(round, [session]), 'played');
});

test('getRoundPlayStatus is scheduled when the linked Session no longer exists', () => {
  const round = championshipRound({ sessionId: 'session-gone' });
  assert.equal(getRoundPlayStatus(round, []), 'scheduled');
});

test('resolveRoundSessionOpening sends a finished round Session to history', () => {
  const round = championshipRound({ sessionId: 'session-1' });
  const session = makeSession('session-1', { status: 'finished' });

  const result = resolveRoundSessionOpening({ round, sessions: [session], activeSession: null });

  assert.deepEqual(result, { ok: true, value: { kind: 'history', sessionId: 'session-1' } });
});

test('resolveRoundSessionOpening opens an unfinished Session live, repairing one left in teams_generated', () => {
  const round = championshipRound({ sessionId: 'session-1' });
  const session = makeSession('session-1', { status: 'teams_generated' });

  const result = resolveRoundSessionOpening({ round, sessions: [session], activeSession: null });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.kind, 'live');
  if (result.value.kind !== 'live') return;
  assert.equal(result.value.session.id, 'session-1');
  assert.equal(result.value.session.status, 'active');
});

test('resolveRoundSessionOpening reopens the round Session when it is already the active one', () => {
  const round = championshipRound({ sessionId: 'session-1' });
  const session = makeSession('session-1', { status: 'active' });

  const result = resolveRoundSessionOpening({
    round,
    sessions: [session],
    activeSession: session,
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.kind, 'live');
});

test('resolveRoundSessionOpening refuses while another Session is active', () => {
  const round = championshipRound({ sessionId: 'session-1' });
  const session = makeSession('session-1', { status: 'active' });
  const other = makeSession('session-other', { status: 'active' });

  const result = resolveRoundSessionOpening({ round, sessions: [session], activeSession: other });

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.error.kind === 'product' && result.error.code, 'conflict');
});

test('resolveRoundSessionOpening refuses a round without a Session', () => {
  const result = resolveRoundSessionOpening({
    round: championshipRound(),
    sessions: [],
    activeSession: null,
  });

  assert.equal(result.ok, false);
});

test('ensureNoOtherActiveSession allows materializing when no Session is active', () => {
  assert.equal(ensureNoOtherActiveSession(null).ok, true);
});

test('ensureNoOtherActiveSession refuses when a Session is active, so it is never overwritten', () => {
  const result = ensureNoOtherActiveSession(makeSession('session-other', { status: 'active' }));

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.match(result.error.message, /já existe uma pelada em andamento/i);
});

// ─── getSeasonAwards ───────────────────────────────────────────────────────

function pointEvent(overrides: Partial<PointEvent> = {}): PointEvent {
  return {
    id: `pt-${Math.random()}`,
    sessionId: 'session-1',
    gameId: 'g1',
    sequenceNumber: 1,
    scoringTeamId: 'session1-teamA',
    concedingTeamId: 'session1-teamB',
    scoreBefore: { teamA: 0, teamB: 0 },
    scoreAfter: { teamA: 1, teamB: 0 },
    timestamp: '2026-08-04T20:00:00.000Z',
    pointType: 'winner',
    ...overrides,
  };
}

test('getSeasonAwards reflects players across two different sessions point events, not just one', () => {
  const players = [makePlayer('p1'), makePlayer('p2')];
  const championshipTeams = [
    championshipTeam({ id: 'champ-team-1', name: 'Time A', playerIds: ['p1'] }),
    championshipTeam({ id: 'champ-team-2', name: 'Time B', playerIds: ['p2'] }),
  ];
  const sessionTeams = [
    { id: 'session1-teamA', championshipTeamId: 'champ-team-1' },
    { id: 'session1-teamB', championshipTeamId: 'champ-team-2' },
    { id: 'session2-teamA', championshipTeamId: 'champ-team-1' },
    { id: 'session2-teamB', championshipTeamId: 'champ-team-2' },
  ];
  const games: Game[] = [
    makeGame('g1', 'session-1', {
      teamAId: 'session1-teamA',
      teamBId: 'session1-teamB',
      winnerTeamId: 'session1-teamA',
      loserTeamId: 'session1-teamB',
      status: 'finished',
    }),
    makeGame('g2', 'session-2', {
      teamAId: 'session2-teamA',
      teamBId: 'session2-teamB',
      winnerTeamId: 'session2-teamA',
      loserTeamId: 'session2-teamB',
      status: 'finished',
    }),
  ];
  // p1 scores once in session 1, three times in session 2 -> should outrank p2 (2 points, session 1 only).
  const pointEvents: PointEvent[] = [
    pointEvent({
      id: 'pt1',
      sessionId: 'session-1',
      gameId: 'g1',
      playerId: 'p1',
      skill: 'ataque',
    }),
    pointEvent({
      id: 'pt2',
      sessionId: 'session-1',
      gameId: 'g1',
      playerId: 'p2',
      skill: 'ataque',
    }),
    pointEvent({
      id: 'pt3',
      sessionId: 'session-1',
      gameId: 'g1',
      playerId: 'p2',
      skill: 'ataque',
    }),
    pointEvent({
      id: 'pt4',
      sessionId: 'session-2',
      gameId: 'g2',
      playerId: 'p1',
      skill: 'ataque',
    }),
    pointEvent({
      id: 'pt5',
      sessionId: 'session-2',
      gameId: 'g2',
      playerId: 'p1',
      skill: 'ataque',
    }),
    pointEvent({
      id: 'pt6',
      sessionId: 'session-2',
      gameId: 'g2',
      playerId: 'p1',
      skill: 'ataque',
    }),
  ];

  const result = getSeasonAwards(
    pointEvents,
    players,
    sessionTeams,
    ['champ-team-1', 'champ-team-2'],
    { win: 3, loss: 0 },
    games,
    championshipTeams,
  );

  assert.equal(result.mvp?.playerId, 'p1');
  assert.equal(result.mvp?.totalPoints, 4);
  assert.equal(result.mvp?.teamName, 'Time A');
  assert.equal(result.mvp?.teamWinRate, 100);
  assert.equal(result.mvp?.mvpScore, 5.5);
  assert.equal(result.awards.mvp?.teamName, 'Time A');
  assert.equal(result.awards.attack?.teamName, 'Time A');
  const p1TopScorer = result.topScorers.find((s) => s.playerId === 'p1')!;
  assert.equal(p1TopScorer.totalPoints, 4);
});

test('a rodada materializada amarra times, jogo e regras a pelada criada no banco', () => {
  const sessao = { id: 'old', type: 'tournament', config: { type: 'tournament' } } as never;
  const times = [
    { id: 't1', sessionId: 'old', playerIds: ['a', 'b'] },
    { id: 't2', sessionId: 'old', playerIds: ['b', 'c'] },
  ] as never;
  const jogo = { id: 'g1', sessionId: 'old' } as never;
  const amarrada = bindMaterializedRoundToSession(
    { session: sessao, teams: times, game: jogo },
    'nova',
    '2026-10-01T00:00:00.000Z',
  );
  assert.deepEqual(amarrada.playerIds, ['a', 'b', 'c']);
  assert.deepEqual(
    amarrada.teams.map((t) => t.sessionId),
    ['nova', 'nova'],
  );
  assert.equal(amarrada.game.sessionId, 'nova');
  assert.deepEqual(amarrada.sessionPatch, {
    type: 'tournament',
    config: { type: 'tournament' },
    teamIds: ['t1', 't2'],
    status: 'active',
  });
});

// ─── Cycle 2: regulamento 25/25/15, W.O. e resolução da Semana 9 ──────────

test('createChampionship delegates to generateChampionshipSchedule for 9-week preset with 6 teams', () => {
  const result = createChampionship({
    communityId: 'community-1',
    name: 'Liga 9 Semanas',
    format: 'round_robin',
    classificationPoints: { ...PRESET_LEAGUE_9_WEEKS_POINTS },
    regulation: PRESET_LEAGUE_9_WEEKS_REGULATION,
    recurrenceRule: {
      daysOfWeek: [2],
      time: '20:00',
      startDate: '2026-08-04',
      endDate: null,
    },
    teams: ['t1', 't2', 't3', 't4', 't5', 't6'].map((id) => ({
      id,
      name: `Time ${id.toUpperCase()}`,
      playerIds: [`${id}-p1`],
    })),
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.value.championship.regulation, PRESET_LEAGUE_9_WEEKS_REGULATION);
  assert.equal(result.value.championship.classificationPoints.win20, 3);
  assert.equal(result.value.championship.classificationPoints.win21, 2);
  assert.equal(result.value.championship.classificationPoints.loss12, 1);
  assert.equal(result.value.championship.classificationPoints.loss02, 0);

  const groupRounds = result.value.rounds.filter((r) => r.stage === 'group');
  const reserveRounds = result.value.rounds.filter((r) => r.stage === 'reserve');
  const thirdPlaceRounds = result.value.rounds.filter((r) => r.stage === 'third_place');
  const finalRounds = result.value.rounds.filter((r) => r.stage === 'final');

  assert.equal(groupRounds.length, 15);
  assert.equal(reserveRounds.length, 1);
  assert.equal(reserveRounds[0].round, 8);
  assert.equal(reserveRounds[0].slotIndex, 2);
  assert.equal(reserveRounds[0].teamAId, null);
  assert.equal(reserveRounds[0].teamBId, null);

  assert.equal(thirdPlaceRounds.length, 1);
  assert.equal(thirdPlaceRounds[0].round, 9);
  assert.equal(thirdPlaceRounds[0].seedA, 3);
  assert.equal(thirdPlaceRounds[0].seedB, 4);

  assert.equal(finalRounds.length, 1);
  assert.equal(finalRounds[0].round, 9);
  assert.equal(finalRounds[0].seedA, 1);
  assert.equal(finalRounds[0].seedB, 2);
});

test('createChampionship propagates scheduler error when preventConsecutiveByes is infeasible', () => {
  const result = createChampionship({
    communityId: 'community-1',
    name: 'Liga Inviável',
    format: 'round_robin',
    classificationPoints: { win: 3, loss: 0 },
    regulation: {
      gamesPerWeek: 1,
      preventConsecutiveByes: true,
    },
    recurrenceRule: { daysOfWeek: [2], time: '20:00', startDate: '2026-08-04', endDate: null },
    teams: ['t1', 't2', 't3', 't4'].map((id) => ({ id, name: id, playerIds: [`${id}-p`] })),
  });

  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.error.kind === 'product' && result.error.code, 'invalid_input');
  assert.match(result.error.message, /folgas consecutivas/i);
});

test('materializeRound refuses reserve and playoff rounds without teams using exact messages', () => {
  const teamA = championshipTeam({ id: 't1', name: 'A' });
  const teamB = championshipTeam({ id: 't2', name: 'B' });

  const reserveResult = materializeRound(
    championshipRound({ stage: 'reserve', teamAId: null, teamBId: null }),
    [teamA, teamB],
    'community-1',
    '2026-08-04T00:00:00.000Z',
  );
  assert.equal(reserveResult.ok, false);
  if (!reserveResult.ok) {
    assert.equal(
      reserveResult.error.message,
      'Defina as duas equipes antes de iniciar a partida da janela reserva.',
    );
  }

  for (const stage of ['third_place', 'final'] as const) {
    const playoffResult = materializeRound(
      championshipRound({ stage, teamAId: null, teamBId: null, seedA: 1, seedB: 2 }),
      [teamA, teamB],
      'community-1',
      '2026-08-04T00:00:00.000Z',
    );
    assert.equal(playoffResult.ok, false);
    if (!playoffResult.ok) {
      assert.equal(
        playoffResult.error.message,
        'Os confrontos da fase final serão definidos ao concluir a fase classificatória.',
      );
    }
  }
});

test('materializeRound applies regulation setTargets, tieBreakMethod, maxPoints and round stage', () => {
  const teamA = championshipTeam({ id: 't1', name: 'A', playerIds: ['p1'] });
  const teamB = championshipTeam({ id: 't2', name: 'B', playerIds: ['p2'] });

  const result = materializeRound(
    championshipRound({ stage: 'final', teamAId: 't1', teamBId: 't2', seedA: 1, seedB: 2 }),
    [teamA, teamB],
    'community-1',
    '2026-08-04T00:00:00.000Z',
    { setTargets: [25, 25, 15], tieBreakMethod: 'win_by_2' },
  );

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.session.config?.maxPoints, 25);
  assert.equal(result.value.session.config?.tieBreakMethod, 'win_by_2');
  assert.deepEqual(result.value.game.setTargets, [25, 25, 15]);
  assert.equal(result.value.game.stage, 'final');
  assert.equal(result.value.game.metadata?.maxPoints, 25);
  assert.equal(result.value.game.metadata?.tieBreakMethod, 'win_by_2');
  assert.equal(result.value.game.metadata?.hardPointCap, null);
});

test('buildWalkoverMaterializedRound builds a finished session and multi-set 25x0 walkover game', () => {
  const teamA = championshipTeam({ id: 't1', name: 'A', playerIds: ['p1'] });
  const teamB = championshipTeam({ id: 't2', name: 'B', playerIds: ['p2'] });
  const round = championshipRound({ stage: 'group', teamAId: 't1', teamBId: 't2' });

  const invalid = buildWalkoverMaterializedRound({
    round,
    teams: [teamA, teamB],
    communityId: 'community-1',
    winnerChampionshipTeamId: 't-outside',
    now: '2026-08-04T20:00:00.000Z',
    regulation: PRESET_LEAGUE_9_WEEKS_REGULATION,
  });
  assert.equal(invalid.ok, false);
  if (!invalid.ok) {
    assert.equal(invalid.error.message, 'A equipe vencedora precisa fazer parte desta rodada.');
  }

  const ok = buildWalkoverMaterializedRound({
    round,
    teams: [teamA, teamB],
    communityId: 'community-1',
    winnerChampionshipTeamId: 't2',
    now: '2026-08-04T20:00:00.000Z',
    regulation: { setTargets: [25, 25, 15], tieBreakMethod: 'direct_3' },
  });
  assert.equal(ok.ok, true);
  if (!ok.ok) return;

  const matB = ok.value.teams.find((t) => t.championshipTeamId === 't2')!;
  assert.equal(ok.value.session.status, 'finished');
  assert.equal(ok.value.game.status, 'walkover');
  assert.equal(ok.value.game.winnerTeamId, matB.id);
  assert.deepEqual(ok.value.game.sets, [
    { scoreA: 0, scoreB: 25 },
    { scoreA: 0, scoreB: 25 },
  ]);
  assert.equal(ok.value.game.scoreA, 0);
  assert.equal(ok.value.game.scoreB, 25);
});

test('resolveChampionshipPlayoffs waits for all qualifying group games and orders by CBV standings', () => {
  const champ: Championship = {
    id: 'c1',
    communityId: 'comm-1',
    name: 'Liga CBV',
    format: 'round_robin',
    classificationPoints: { ...PRESET_LEAGUE_9_WEEKS_POINTS },
    regulation: PRESET_LEAGUE_9_WEEKS_REGULATION,
    recurrenceRule: { daysOfWeek: [2], time: '20:00', startDate: '2026-08-04', endDate: null },
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
  };
  const teams = ['t1', 't2', 't3', 't4'].map((id) =>
    championshipTeam({ id, cloudId: `${id}-cloud`, championshipId: 'c1', name: id }),
  );
  const groupRounds: ChampionshipRound[] = [
    championshipRound({
      id: 'g1',
      round: 1,
      stage: 'group',
      teamAId: 't1',
      teamBId: 't2',
      sessionId: 's1',
    }),
    championshipRound({
      id: 'g2',
      round: 1,
      stage: 'group',
      teamAId: 't3',
      teamBId: 't4',
      sessionId: 's2',
    }),
  ];
  const playoffRounds: ChampionshipRound[] = [
    championshipRound({
      id: 'pf-final',
      round: 9,
      slotIndex: 2,
      stage: 'final',
      teamAId: null,
      teamBId: null,
      seedA: 1,
      seedB: 2,
    }),
    championshipRound({
      id: 'pf-3rd',
      round: 9,
      slotIndex: 1,
      stage: 'third_place',
      teamAId: null,
      teamBId: null,
      seedA: 3,
      seedB: 4,
    }),
  ];
  const sessionTeams = [
    { id: 'st1', championshipTeamId: 't1-cloud' },
    { id: 'st2', championshipTeamId: 't2-cloud' },
    { id: 'st3', championshipTeamId: 't3-cloud' },
    { id: 'st4', championshipTeamId: 't4-cloud' },
  ];
  const games: Game[] = [
    makeGame('game-1', 's1', {
      stage: 'group',
      teamAId: 'st1',
      teamBId: 'st2',
      winnerTeamId: 'st1',
      loserTeamId: 'st2',
      status: 'finished',
      sets: [
        { scoreA: 25, scoreB: 18 },
        { scoreA: 25, scoreB: 20 },
      ],
    }),
    makeGame('game-2', 's2', {
      stage: 'group',
      teamAId: 'st3',
      teamBId: 'st4',
      winnerTeamId: 'st3',
      loserTeamId: 'st4',
      status: 'scheduled',
    }),
  ];

  // Unfinished s2 -> null
  assert.equal(
    resolveChampionshipPlayoffs({
      championship: champ,
      teams,
      rounds: [...groupRounds, ...playoffRounds],
      sessionTeams,
      games,
    }),
    null,
  );

  // s2 finished via walkover, t3 beats t4 2x0 (25x0, 25x0) -> SA = Inf, PA = Inf => t3 1st, t1 2nd, t2 3rd, t4 4th
  const resolvedGames: Game[] = [
    games[0],
    makeGame('game-2', 's2', {
      stage: 'group',
      teamAId: 'st3',
      teamBId: 'st4',
      winnerTeamId: 'st3',
      loserTeamId: 'st4',
      status: 'walkover',
      sets: [
        { scoreA: 25, scoreB: 0 },
        { scoreA: 25, scoreB: 0 },
      ],
    }),
  ];

  const assignments = resolveChampionshipPlayoffs({
    championship: champ,
    teams,
    rounds: [...groupRounds, ...playoffRounds],
    sessionTeams,
    games: resolvedGames,
  });
  assert.deepEqual(assignments, [
    { roundId: 'pf-3rd', teamAId: 't2', teamBId: 't4' },
    { roundId: 'pf-final', teamAId: 't3', teamBId: 't1' },
  ]);

  // No open playoff rounds -> null
  assert.equal(
    resolveChampionshipPlayoffs({
      championship: champ,
      teams,
      rounds: [...groupRounds, ...playoffRounds.map((r) => ({ ...r, sessionId: `done-${r.id}` }))],
      sessionTeams,
      games: resolvedGames,
    }),
    null,
  );
});

test('getSeasonStandings forwards standingsRules and getSeasonAwards excludes reserve and walkover point events', () => {
  const players = [makePlayer('p1'), makePlayer('p2'), makePlayer('p3')];
  const championshipTeams = [
    championshipTeam({ id: 'ct1', name: 'A', playerIds: ['p1'] }),
    championshipTeam({ id: 'ct2', name: 'B', playerIds: ['p2'] }),
    championshipTeam({ id: 'ct3', name: 'C', playerIds: ['p3'] }),
  ];
  const sessionTeams = [
    { id: 'st1', championshipTeamId: 'ct1' },
    { id: 'st2', championshipTeamId: 'ct2' },
    { id: 'st3', championshipTeamId: 'ct3' },
  ];
  const games: Game[] = [
    makeGame('g-group', 's1', {
      stage: 'group',
      teamAId: 'st1',
      teamBId: 'st2',
      winnerTeamId: 'st1',
      loserTeamId: 'st2',
      status: 'finished',
      sets: [
        { scoreA: 25, scoreB: 20 },
        { scoreA: 25, scoreB: 22 },
      ],
    }),
    makeGame('g-wo', 's2', {
      stage: 'group',
      teamAId: 'st3',
      teamBId: 'st2',
      winnerTeamId: 'st3',
      loserTeamId: 'st2',
      status: 'walkover',
      sets: [
        { scoreA: 25, scoreB: 0 },
        { scoreA: 25, scoreB: 0 },
      ],
    }),
    makeGame('g-res', 's3', {
      stage: 'reserve',
      teamAId: 'st1',
      teamBId: 'st2',
      winnerTeamId: 'st2',
      loserTeamId: 'st1',
      status: 'finished',
    }),
  ];

  const standings = getSeasonStandings({
    championshipTeamIds: ['ct1', 'ct2', 'ct3'],
    classificationPoints: { ...PRESET_LEAGUE_9_WEEKS_POINTS },
    standingsRules: PRESET_LEAGUE_9_WEEKS_REGULATION.standingsRules,
    sessionTeams,
    games,
  });
  assert.equal(standings[0].teamId, 'ct3');
  assert.equal(standings[0].pointAverage, Infinity);
  assert.equal(standings[1].teamId, 'ct1');
  assert.equal(standings[2].teamId, 'ct2');

  const events: PointEvent[] = [
    pointEvent({ id: 'e1', gameId: 'g-group', playerId: 'p1', skill: 'ataque' }),
    pointEvent({ id: 'e2', gameId: 'g-wo', playerId: 'p3', skill: 'ataque' }),
    pointEvent({ id: 'e3', gameId: 'g-wo', playerId: 'p3', skill: 'ataque' }),
    pointEvent({ id: 'e4', gameId: 'g-res', playerId: 'p2', skill: 'ataque' }),
    pointEvent({ id: 'e5', gameId: 'g-res', playerId: 'p2', skill: 'ataque' }),
    pointEvent({ id: 'e6', gameId: 'g-res', playerId: 'p2', skill: 'ataque' }),
  ];

  const awards = getSeasonAwards(
    events,
    players,
    sessionTeams,
    ['ct1', 'ct2', 'ct3'],
    { ...PRESET_LEAGUE_9_WEEKS_POINTS },
    games,
    championshipTeams,
    PRESET_LEAGUE_9_WEEKS_REGULATION.standingsRules,
  );
  assert.equal(awards.mvp?.playerId, 'p1');
  assert.equal(awards.awards.attack?.playerId, 'p1');
  assert.equal(awards.topScorers.length, 1);
  assert.equal(awards.topScorers[0].playerId, 'p1');
});
