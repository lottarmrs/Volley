import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateTopScorers,
  calculateTournamentStandings,
  calculateTournamentAwards,
  createWalkoverResult,
  generateTournamentSchedule,
  propagateKnockoutResults,
} from './tournament';
import { Game, Player, PointEvent, Team, TournamentConfig } from '../types';

const teamIds = ['team-a', 'team-b', 'team-c', 'team-d'];

const config: TournamentConfig = {
  type: 'tournament',
  format: 'round_robin',
  teamCount: 4,
  useGroupStage: false,
  roundTrip: false,
  maxPoints: 15,
  tieBreakMethod: 'win_by_2',
  victoryRule: 'win_by_2',
  hasFinal: true,
  hasThirdPlaceMatch: true,
  classificationPoints: { win: 3, loss: 0, walkoverWin: 3, walkoverLoss: 0 },
  standingsRules: [
    'classificationPoints',
    'wins',
    'pointDifference',
    'pointsFor',
    'headToHead',
    'pointsAgainst',
  ],
};

function game(input: Partial<Game> & Pick<Game, 'id' | 'teamAId' | 'teamBId'>): Game {
  return {
    sessionId: 'session',
    type: 'tournament',
    sequenceNumber: 1,
    scoreA: 0,
    scoreB: 0,
    status: 'scheduled',
    pointIds: [],
    ...input,
  };
}

test('generateTournamentSchedule creates expected match counts and no self matches', () => {
  const expectedCounts = {
    round_robin: 6,
    double_round_robin: 12,
    knockout: 4,
    group_stage: 2,
    groups_knockout: 6,
  } as const;

  for (const [format, expectedCount] of Object.entries(expectedCounts)) {
    const schedule = generateTournamentSchedule(teamIds, format as keyof typeof expectedCounts, {
      ...config,
      format: format as TournamentConfig['format'],
    });

    assert.equal(schedule.length, expectedCount, format);
    assert.ok(
      schedule.every((match) => match.teamAId !== match.teamBId),
      format,
    );
  }
});

test('mata-mata de duas equipes não pode ficar sem nenhum jogo', () => {
  const jogos = generateTournamentSchedule(teamIds.slice(0, 2), 'knockout', {
    ...config,
    format: 'knockout',
    teamCount: 2,
    hasFinal: false,
  });
  assert.deepEqual(
    jogos.map((j) => j.stage),
    ['final'],
  );
});

test('playoffs com dois ou três times só têm final e nunca exigem quarto colocado', () => {
  for (const n of [2, 3]) {
    const jogos = generateTournamentSchedule(teamIds.slice(0, n), 'round_robin', {
      ...config,
      teamCount: n,
      roundRobinPlayoffs: true,
    });
    assert.deepEqual(
      jogos.filter((j) => j.stage !== 'group').map((j) => j.stage),
      ['final'],
    );
  }
});

test('empate circular de três equipes usa os totais antes da ordem de entrada', () => {
  const jogos = [
    ['a', 'b', 11],
    ['b', 'c', 13],
    ['c', 'a', 15],
  ].map(([a, b, score], i) =>
    game({
      id: String(i),
      teamAId: String(a),
      teamBId: String(b),
      scoreA: Number(score),
      scoreB: Number(score) - 1,
      winnerTeamId: String(a),
      loserTeamId: String(b),
      status: 'finished',
    }),
  );
  for (const ids of [
    ['a', 'b', 'c'],
    ['c', 'b', 'a'],
  ]) {
    assert.deepEqual(
      calculateTournamentStandings(jogos, ids, config.classificationPoints).map((r) => [
        r.teamId,
        r.pointsFor,
      ]),
      [
        ['c', 27],
        ['a', 25],
        ['b', 23],
      ],
    );
  }
});

test('generateTournamentSchedule sorts matches by round ascending', () => {
  const formats = ['round_robin', 'double_round_robin', 'groups_knockout', 'group_stage'] as const;
  for (const format of formats) {
    const schedule = generateTournamentSchedule(teamIds, format, {
      ...config,
      format,
    });
    // Check that round numbers are non-decreasing
    for (let i = 1; i < schedule.length; i++) {
      assert.ok(
        schedule[i].round >= schedule[i - 1].round,
        `Format ${format} matches not sorted by round: index ${i} has round ${schedule[i].round} while index ${i - 1} has round ${schedule[i - 1].round}`,
      );
    }
  }
});

test('calculateTournamentStandings sorts by points, wins and point difference', () => {
  const standings = calculateTournamentStandings(
    [
      game({
        id: 'game-1',
        sequenceNumber: 1,
        teamAId: 'team-a',
        teamBId: 'team-b',
        scoreA: 15,
        scoreB: 10,
        winnerTeamId: 'team-a',
        loserTeamId: 'team-b',
        status: 'finished',
      }),
      game({
        id: 'game-2',
        sequenceNumber: 2,
        teamAId: 'team-c',
        teamBId: 'team-d',
        scoreA: 15,
        scoreB: 14,
        winnerTeamId: 'team-c',
        loserTeamId: 'team-d',
        status: 'finished',
      }),
    ],
    teamIds,
    config.classificationPoints,
  );

  assert.equal(standings[0].teamId, 'team-a');
  assert.equal(standings[0].classificationPoints, 3);
  assert.equal(standings[0].pointDifference, 5);
  assert.equal(standings[1].teamId, 'team-c');
});

test('head-to-head breaks ties BEFORE pointsFor (regra do campeonato)', () => {
  // Ciclo a>b, b>c, c>a — todos 1 vitória (3 pts). Margens calibradas para
  // a e b empatarem em saldo (−1), mas com pointsFor diferente (a=20, b=21).
  // Como a venceu b no confronto direto, a deve ficar à frente de b.
  const cls = { win: 3, loss: 0 };
  const standings = calculateTournamentStandings(
    [
      game({
        id: 'g1',
        teamAId: 'team-a',
        teamBId: 'team-b',
        scoreA: 12,
        scoreB: 9,
        winnerTeamId: 'team-a',
        loserTeamId: 'team-b',
        status: 'finished',
      }),
      game({
        id: 'g2',
        teamAId: 'team-b',
        teamBId: 'team-c',
        scoreA: 12,
        scoreB: 10,
        winnerTeamId: 'team-b',
        loserTeamId: 'team-c',
        status: 'finished',
      }),
      game({
        id: 'g3',
        teamAId: 'team-c',
        teamBId: 'team-a',
        scoreA: 12,
        scoreB: 8,
        winnerTeamId: 'team-c',
        loserTeamId: 'team-a',
        status: 'finished',
      }),
    ],
    ['team-a', 'team-b', 'team-c'],
    cls,
  );

  assert.equal(standings[0].teamId, 'team-c'); // melhor saldo (+2)
  assert.equal(standings[1].teamId, 'team-a'); // venceu o confronto direto com b
  assert.equal(standings[2].teamId, 'team-b');
  assert.equal(standings[2].tieBreakerReason, 'confronto direto');
});

test('calculateTournamentAwards picks the leader of each category', () => {
  const players = [
    { id: 'atk', nome: 'Atacante', apelido: 'Atk' },
    { id: 'set', nome: 'Levantador', apelido: 'Set' },
    { id: 'lib', nome: 'Libero', apelido: 'Lib' },
    { id: 'blk', nome: 'Central', apelido: 'Blk' },
  ] as unknown as Player[];
  const teams = [{ id: 't1', playerIds: ['atk', 'set', 'lib', 'blk'] }] as unknown as Team[];
  const standings = [{ teamId: 't1', wins: 3, winRate: 100 }] as unknown as ReturnType<
    typeof calculateTournamentStandings
  >;

  const pt = (over: Partial<PointEvent>): PointEvent =>
    ({
      id: Math.random().toString(36).slice(2),
      sessionId: 's',
      gameId: 'g',
      sequenceNumber: 1,
      scoringTeamId: 't1',
      concedingTeamId: 't2',
      scoreBefore: { teamA: 0, teamB: 0 },
      scoreAfter: { teamA: 0, teamB: 0 },
      timestamp: '2026-01-01',
      ...over,
    }) as PointEvent;

  const points: PointEvent[] = [
    ...Array.from({ length: 5 }, () =>
      pt({ playerId: 'atk', pointType: 'winner', skill: 'ataque', assistPlayerId: 'set' }),
    ),
    ...Array.from({ length: 3 }, () =>
      pt({ playerId: 'atk', pointType: 'winner', skill: 'saque' }),
    ),
    ...Array.from({ length: 4 }, () =>
      pt({ playerId: 'blk', pointType: 'winner', skill: 'bloqueio' }),
    ),
    ...Array.from({ length: 2 }, () =>
      pt({ playerId: 'lib', pointType: 'winner', skill: 'defesa' }),
    ),
    ...Array.from({ length: 3 }, () =>
      pt({ playerId: 'lib', eventKind: 'highlight', skill: 'defesa' }),
    ),
    ...Array.from({ length: 6 }, () =>
      pt({ playerId: 'lib', eventKind: 'highlight', skill: 'recepcao' }),
    ),
  ];

  const awards = calculateTournamentAwards(points, players, teams, standings);
  assert.equal(awards.attack?.playerId, 'atk');
  assert.equal(awards.attack?.value, 5);
  assert.equal(awards.serve?.playerId, 'atk');
  assert.equal(awards.block?.playerId, 'blk');
  assert.equal(awards.setter?.playerId, 'set'); // 5 assistências
  assert.equal(awards.setter?.value, 5);
  assert.equal(awards.defense?.playerId, 'lib'); // 2 defesas + 3 lances = 5
  assert.equal(awards.defense?.value, 5);
  assert.equal(awards.reception?.playerId, 'lib'); // 6 lances de recepção
  assert.equal(awards.reception?.value, 6);
  assert.ok(awards.mvp); // MVP resolvido
});

test('calculateTopScorers counts modern point taxonomy by skill', () => {
  const pt = (over: Partial<PointEvent>): PointEvent =>
    ({
      id: Math.random().toString(36).slice(2),
      sessionId: 's',
      gameId: 'g',
      sequenceNumber: 1,
      scoringTeamId: 't1',
      concedingTeamId: 't2',
      scoreBefore: { teamA: 0, teamB: 0 },
      scoreAfter: { teamA: 0, teamB: 0 },
      timestamp: '2026-01-01',
      ...over,
    }) as PointEvent;

  const [scorer] = calculateTopScorers([
    pt({ playerId: 'p1', pointType: 'winner', skill: 'saque' }),
    pt({ playerId: 'p1', pointType: 'winner', skill: 'ataque' }),
    pt({ playerId: 'p1', pointType: 'winner', skill: 'bloqueio' }),
    pt({ playerId: 'p1', pointType: 'winner', skill: 'defesa' }),
    pt({ playerId: 'p1', pointType: 'winner', skill: 'largada' }),
    pt({ playerId: 'p1', pointType: 'error', fault: 'attack_out' }),
  ]);

  assert.equal(scorer.totalPoints, 5);
  assert.equal(scorer.aces, 1);
  assert.equal(scorer.attacks, 1);
  assert.equal(scorer.blocks, 1);
  assert.equal(scorer.counterAttacks, 1);
  assert.equal(scorer.tips, 1);
  assert.equal(scorer.opponentErrors, 0);
});

test('round-robin with playoffs appends final and third place from standings', () => {
  const schedule = generateTournamentSchedule(teamIds, 'round_robin', {
    ...config,
    roundRobinPlayoffs: true,
  });
  // 6 jogos do grupo + 3º lugar + final
  assert.equal(schedule.length, 8);
  const final = schedule.find((m) => m.stage === 'final');
  const third = schedule.find((m) => m.stage === 'third_place');
  assert.deepEqual([final?.teamAId, final?.teamBId], ['rank:1', 'rank:2']);
  assert.deepEqual([third?.teamAId, third?.teamBId], ['rank:3', 'rank:4']);
});

test('rank:N placeholder resolves to the round-robin standings after the group', () => {
  // a 3-0, b 2-1, c 1-2, d 0-3 -> classificação a, b, c, d.
  const groupGames = [
    game({
      id: 'g1',
      teamAId: 'team-a',
      teamBId: 'team-b',
      scoreA: 12,
      scoreB: 5,
      winnerTeamId: 'team-a',
      loserTeamId: 'team-b',
      status: 'finished',
    }),
    game({
      id: 'g2',
      teamAId: 'team-a',
      teamBId: 'team-c',
      scoreA: 12,
      scoreB: 6,
      winnerTeamId: 'team-a',
      loserTeamId: 'team-c',
      status: 'finished',
    }),
    game({
      id: 'g3',
      teamAId: 'team-a',
      teamBId: 'team-d',
      scoreA: 12,
      scoreB: 7,
      winnerTeamId: 'team-a',
      loserTeamId: 'team-d',
      status: 'finished',
    }),
    game({
      id: 'g4',
      teamAId: 'team-b',
      teamBId: 'team-c',
      scoreA: 12,
      scoreB: 8,
      winnerTeamId: 'team-b',
      loserTeamId: 'team-c',
      status: 'finished',
    }),
    game({
      id: 'g5',
      teamAId: 'team-b',
      teamBId: 'team-d',
      scoreA: 12,
      scoreB: 9,
      winnerTeamId: 'team-b',
      loserTeamId: 'team-d',
      status: 'finished',
    }),
    game({
      id: 'g6',
      teamAId: 'team-c',
      teamBId: 'team-d',
      scoreA: 12,
      scoreB: 10,
      winnerTeamId: 'team-c',
      loserTeamId: 'team-d',
      status: 'finished',
    }),
  ];
  const finalGame = game({
    id: 'final',
    sequenceNumber: 7,
    teamAId: 'rank:1',
    teamBId: 'rank:2',
    stage: 'final',
    metadata: { originalTeamAId: 'rank:1', originalTeamBId: 'rank:2' },
  });

  const propagated = propagateKnockoutResults([...groupGames, finalGame], 'session', config);
  const resolvedFinal = propagated.find((g) => g.id === 'final')!;
  assert.equal(resolvedFinal.teamAId, 'team-a'); // 1º colocado
  assert.equal(resolvedFinal.teamBId, 'team-b'); // 2º colocado
});

test('walkovers and knockout propagation update dependent placeholder matches', () => {
  const semifinal = createWalkoverResult(
    game({
      id: 'game-1',
      sequenceNumber: 1,
      teamAId: 'team-a',
      teamBId: 'team-b',
    }),
    'team-a',
    15,
  );

  assert.equal(semifinal.status, 'walkover');
  assert.equal(semifinal.scoreA, 15);
  assert.equal(semifinal.scoreB, 0);

  const games = [
    semifinal,
    game({
      id: 'game-2',
      sequenceNumber: 2,
      teamAId: 'winner:1',
      teamBId: 'team-c',
      metadata: {
        originalTeamAId: 'winner:1',
        originalTeamBId: 'team-c',
      },
    }),
  ];

  const propagated = propagateKnockoutResults(games, 'session', config);
  assert.equal(propagated[1].teamAId, 'team-a');
});

test('calculateTournamentStandings with multi-set games sums set points correctly', () => {
  const standings = calculateTournamentStandings(
    [
      game({
        id: 'game-1',
        sequenceNumber: 1,
        teamAId: 'team-a',
        teamBId: 'team-b',
        scoreA: 2, // Sets won by A
        scoreB: 1, // Sets won by B
        sets: [
          { scoreA: 12, scoreB: 5 },
          { scoreA: 10, scoreB: 12 },
          { scoreA: 7, scoreB: 4 },
        ],
        winnerTeamId: 'team-a',
        loserTeamId: 'team-b',
        status: 'finished',
      }),
    ],
    ['team-a', 'team-b'],
    config.classificationPoints,
  );

  // team-a wins the match (3 classification points)
  assert.equal(standings[0].teamId, 'team-a');
  assert.equal(standings[0].wins, 1);
  assert.equal(standings[0].classificationPoints, 3);
  // Total points for team-a across sets: 12 + 10 + 7 = 29
  assert.equal(standings[0].pointsFor, 29);
  // Total points against team-a across sets: 5 + 12 + 4 = 21
  assert.equal(standings[0].pointsAgainst, 21);
  assert.equal(standings[0].pointDifference, 8); // 29 - 21

  // team-b loses the match (0 classification points)
  assert.equal(standings[1].teamId, 'team-b');
  assert.equal(standings[1].losses, 1);
  assert.equal(standings[1].classificationPoints, 0);
  assert.equal(standings[1].pointsFor, 21);
  assert.equal(standings[1].pointsAgainst, 29);
  assert.equal(standings[1].pointDifference, -8);
});

test('empate total mantém os confrontos após uma releitura fora de ordem', () => {
  const fase = [
    ['a', 'b'],
    ['b', 'c'],
    ['c', 'a'],
  ].map(([a, b], i) =>
    game({
      id: String(i),
      sequenceNumber: i + 1,
      teamAId: a,
      teamBId: b,
      status: 'finished',
      scoreA: 1,
      scoreB: 0,
      winnerTeamId: a,
      loserTeamId: b,
      stage: 'group',
    }),
  );
  const final = game({
    id: 'fim',
    sequenceNumber: 4,
    teamAId: 'rank:1',
    teamBId: 'rank:2',
    stage: 'final',
    metadata: { originalTeamAId: 'rank:1', originalTeamBId: 'rank:2' },
  });
  for (const jogos of [fase, [...fase].reverse()]) {
    const classificacao = calculateTournamentStandings(
      jogos,
      ['b', 'a', 'c'],
      config.classificationPoints,
    );
    const partida = propagateKnockoutResults([...jogos, final], 'session', config).at(-1)!;
    assert.deepEqual(
      classificacao.map((t) => t.teamId),
      ['a', 'b', 'c'],
    );
    assert.deepEqual([partida.teamAId, partida.teamBId], ['a', 'b']);
  }
});

test('a classificação jamais troca os lados de uma decisão já disputada', () => {
  const final = game({
    id: 'fim',
    sequenceNumber: 4,
    teamAId: 'b',
    teamBId: 'a',
    stage: 'final',
    status: 'finished',
    scoreA: 1,
    scoreB: 0,
    winnerTeamId: 'b',
    loserTeamId: 'a',
    metadata: { originalTeamAId: 'rank:1', originalTeamBId: 'rank:2' },
  });
  const fase = game({
    id: '1',
    sequenceNumber: 1,
    teamAId: 'a',
    teamBId: 'b',
    status: 'finished',
    scoreA: 1,
    scoreB: 0,
    winnerTeamId: 'a',
    stage: 'group',
  });
  assert.deepEqual(propagateKnockoutResults([fase, final], 'session', config)[1], final);
});

const cbvPoints = {
  win: 3,
  loss: 0,
  win20: 3,
  loss02: 0,
  win21: 2,
  loss12: 1,
  walkoverWin: 3,
  walkoverLoss: 0,
};

const cbvRules = [
  'wins',
  'classificationPoints',
  'setAverage',
  'pointAverage',
  'headToHead',
] as const;

test('createWalkoverResult gera 2x0 (25x0 / 25x0) quando walkoverScore multi-set e informado', () => {
  const base = game({
    id: 'wo-1',
    teamAId: 'team-a',
    teamBId: 'team-b',
    stage: 'group',
  });

  const winA = createWalkoverResult(base, 'team-a', 15, { setsWon: 2, setPoints: 25 });
  assert.equal(winA.status, 'walkover');
  assert.equal(winA.finishReason, 'walkover');
  assert.equal(winA.scoreA, 25);
  assert.equal(winA.scoreB, 0);
  assert.equal(winA.winnerTeamId, 'team-a');
  assert.equal(winA.loserTeamId, 'team-b');
  assert.deepEqual(winA.sets, [
    { scoreA: 25, scoreB: 0 },
    { scoreA: 25, scoreB: 0 },
  ]);

  const winB = createWalkoverResult(base, 'team-b', 15, { setsWon: 2, setPoints: 25 });
  assert.equal(winB.scoreA, 0);
  assert.equal(winB.scoreB, 25);
  assert.equal(winB.winnerTeamId, 'team-b');
  assert.equal(winB.loserTeamId, 'team-a');
  assert.deepEqual(winB.sets, [
    { scoreA: 0, scoreB: 25 },
    { scoreA: 0, scoreB: 25 },
  ]);

  // Sem walkoverScore mantém comportamento legado (sem sets)
  const legacy = createWalkoverResult(base, 'team-a', 15);
  assert.equal(legacy.scoreA, 15);
  assert.equal(legacy.scoreB, 0);
  assert.equal(legacy.sets, undefined);
});

test('pontuacao 2x0 (3/0), 2x1 (2/1) e W.O. (3/0, 25x0 / 25x0) acumulam sets e averages corretamente', () => {
  const g1 = game({
    id: 'g1',
    stage: 'group',
    teamAId: 'a',
    teamBId: 'b',
    scoreA: 25,
    scoreB: 20,
    sets: [
      { scoreA: 25, scoreB: 18 },
      { scoreA: 25, scoreB: 20 },
    ],
    winnerTeamId: 'a',
    loserTeamId: 'b',
    status: 'finished',
  });
  const g2 = game({
    id: 'g2',
    stage: 'group',
    teamAId: 'b',
    teamBId: 'c',
    scoreA: 15,
    scoreB: 13,
    sets: [
      { scoreA: 25, scoreB: 20 },
      { scoreA: 20, scoreB: 25 },
      { scoreA: 15, scoreB: 13 },
    ],
    winnerTeamId: 'b',
    loserTeamId: 'c',
    status: 'finished',
  });
  const g3 = createWalkoverResult(
    game({
      id: 'g3',
      stage: 'group',
      teamAId: 'a',
      teamBId: 'c',
    }),
    'a',
    25,
    { setsWon: 2, setPoints: 25 },
  );

  const standings = calculateTournamentStandings(
    [g1, g2, g3],
    ['a', 'b', 'c'],
    { win: 3, loss: 0, win20: 3, loss02: 0, win21: 2, loss12: 1 },
    [...cbvRules],
  );

  assert.deepEqual(
    standings.map((s) => ({
      teamId: s.teamId,
      wins: s.wins,
      losses: s.losses,
      pts: s.classificationPoints,
      setsWon: s.setsWon,
      setsLost: s.setsLost,
      setAverage: s.setAverage,
      pointsFor: s.pointsFor,
      pointsAgainst: s.pointsAgainst,
      pointAverage: s.pointAverage,
    })),
    [
      {
        teamId: 'a',
        wins: 2,
        losses: 0,
        pts: 6,
        setsWon: 4,
        setsLost: 0,
        setAverage: Infinity,
        pointsFor: 100,
        pointsAgainst: 38,
        pointAverage: 100 / 38,
      },
      {
        teamId: 'b',
        wins: 1,
        losses: 1,
        pts: 2,
        setsWon: 2,
        setsLost: 3,
        setAverage: 2 / 3,
        pointsFor: 98,
        pointsAgainst: 108,
        pointAverage: 98 / 108,
      },
      {
        teamId: 'c',
        wins: 0,
        losses: 2,
        pts: 1,
        setsWon: 1,
        setsLost: 4,
        setAverage: 1 / 4,
        pointsFor: 58,
        pointsAgainst: 110,
        pointAverage: 58 / 110,
      },
    ],
  );

  // Equipe sem jogos tem averages 0 (nao NaN nem Infinity)
  const empty = calculateTournamentStandings([], ['x'], cbvPoints, [...cbvRules]);
  assert.equal(empty[0].setAverage, 0);
  assert.equal(empty[0].pointAverage, 0);
});

test('desempate CBV respeita ordem estrita V -> Pts -> SA -> PA -> CD e Infinity seguro', () => {
  // 1) Vitorias antes de Pontos: A (2v de 2x1 = 4 pts) > B (1v de 2x0 + 2d de 1x2 = 5 pts)
  const winsOverPts = calculateTournamentStandings(
    [
      game({
        id: 'w1',
        teamAId: 'a',
        teamBId: 'c',
        sets: [
          { scoreA: 25, scoreB: 20 },
          { scoreA: 20, scoreB: 25 },
          { scoreA: 15, scoreB: 10 },
        ],
        winnerTeamId: 'a',
        loserTeamId: 'c',
        status: 'finished',
      }),
      game({
        id: 'w2',
        teamAId: 'a',
        teamBId: 'b',
        sets: [
          { scoreA: 25, scoreB: 20 },
          { scoreA: 20, scoreB: 25 },
          { scoreA: 15, scoreB: 10 },
        ],
        winnerTeamId: 'a',
        loserTeamId: 'b',
        status: 'finished',
      }),
      game({
        id: 'w3',
        teamAId: 'b',
        teamBId: 'c',
        sets: [
          { scoreA: 25, scoreB: 18 },
          { scoreA: 25, scoreB: 18 },
        ],
        winnerTeamId: 'b',
        loserTeamId: 'c',
        status: 'finished',
      }),
      game({
        id: 'w4',
        teamAId: 'd',
        teamBId: 'b',
        sets: [
          { scoreA: 25, scoreB: 20 },
          { scoreA: 20, scoreB: 25 },
          { scoreA: 15, scoreB: 10 },
        ],
        winnerTeamId: 'd',
        loserTeamId: 'b',
        status: 'finished',
      }),
    ],
    ['b', 'a', 'c', 'd'],
    cbvPoints,
    [...cbvRules],
  );
  assert.equal(winsOverPts[0].teamId, 'a'); // 2v, 4 pts
  assert.equal(winsOverPts[0].tieBreakerReason, undefined);
  assert.equal(winsOverPts[1].teamId, 'b'); // 1v, 5 pts
  assert.equal(winsOverPts[1].tieBreakerReason, undefined);

  // 2) Set Average com dois times invictos (Infinity vs Infinity) cai para Point Average sem NaN
  const twoInfinite = calculateTournamentStandings(
    [
      game({
        id: 'i1',
        teamAId: 'a',
        teamBId: 'c',
        sets: [
          { scoreA: 25, scoreB: 20 },
          { scoreA: 25, scoreB: 20 },
        ],
        winnerTeamId: 'a',
        loserTeamId: 'c',
        status: 'finished',
      }),
      game({
        id: 'i2',
        teamAId: 'b',
        teamBId: 'd',
        sets: [
          { scoreA: 25, scoreB: 10 },
          { scoreA: 25, scoreB: 10 },
        ],
        winnerTeamId: 'b',
        loserTeamId: 'd',
        status: 'finished',
      }),
    ],
    ['a', 'b', 'c', 'd'],
    cbvPoints,
    [...cbvRules],
  );
  assert.deepEqual(
    twoInfinite.slice(0, 2).map((s) => s.teamId),
    ['b', 'a'],
  );
  assert.equal(twoInfinite[0].setAverage, Infinity);
  assert.equal(twoInfinite[1].setAverage, Infinity);
  assert.equal(twoInfinite[1].tieBreakerReason, 'point average');

  // 3) Pontos desempata V igual; Set Average desempata V+Pts iguais
  const saTieBreak = calculateTournamentStandings(
    [
      game({
        id: 'sa1',
        teamAId: 'a',
        teamBId: 'c',
        sets: [
          { scoreA: 25, scoreB: 20 },
          { scoreA: 25, scoreB: 20 },
        ],
        winnerTeamId: 'a',
        loserTeamId: 'c',
        status: 'finished',
      }),
      game({
        id: 'sa2',
        teamAId: 'b',
        teamBId: 'd',
        sets: [
          { scoreA: 25, scoreB: 15 },
          { scoreA: 25, scoreB: 15 },
        ],
        winnerTeamId: 'b',
        loserTeamId: 'd',
        status: 'finished',
      }),
      game({
        id: 'sa3',
        teamAId: 'e',
        teamBId: 'a',
        sets: [
          { scoreA: 25, scoreB: 15 },
          { scoreA: 25, scoreB: 15 },
        ],
        winnerTeamId: 'e',
        loserTeamId: 'a',
        status: 'finished',
      }),
      game({
        id: 'sa4',
        teamAId: 'f',
        teamBId: 'b',
        sets: [
          { scoreA: 25, scoreB: 20 },
          { scoreA: 20, scoreB: 25 },
          { scoreA: 15, scoreB: 10 },
        ],
        winnerTeamId: 'f',
        loserTeamId: 'b',
        status: 'finished',
      }),
    ],
    ['a', 'b', 'c', 'd', 'e', 'f'],
    cbvPoints,
    [...cbvRules],
  );
  // Todos com 1v: e (3pts, SA=inf), a (3pts, SA=1.0), b (4pts, SA=3/2=1.5) -> b primeiro (4pts)
  // e (3pts) vs a (3pts) -> SA inf vs 1.0 -> 'set average'
  const posB = saTieBreak.findIndex((s) => s.teamId === 'b');
  const posE = saTieBreak.findIndex((s) => s.teamId === 'e');
  const posA = saTieBreak.findIndex((s) => s.teamId === 'a');
  assert.ok(posB < posE && posE < posA);
  assert.equal(saTieBreak[posE].tieBreakerReason, 'pontos');
  assert.equal(saTieBreak[posA].tieBreakerReason, 'set average');

  // 4) Confronto direto (2 times empatados em V, Pts, SA e PA)
  const h2hTwo = calculateTournamentStandings(
    [
      // a e b: 1v, 3pts, 2x2 sets (SA=1), 90/90 pts (PA=1). a venceu b no confronto direto.
      game({
        id: 'h2h-ab',
        teamAId: 'a',
        teamBId: 'b',
        sets: [
          { scoreA: 25, scoreB: 20 },
          { scoreA: 25, scoreB: 20 },
        ],
        winnerTeamId: 'a',
        loserTeamId: 'b',
        status: 'finished',
      }),
      game({
        id: 'h2h-bc',
        teamAId: 'b',
        teamBId: 'c',
        sets: [
          { scoreA: 25, scoreB: 20 },
          { scoreA: 25, scoreB: 20 },
        ],
        winnerTeamId: 'b',
        loserTeamId: 'c',
        status: 'finished',
      }),
      game({
        id: 'h2h-da',
        teamAId: 'd',
        teamBId: 'a',
        sets: [
          { scoreA: 25, scoreB: 20 },
          { scoreA: 25, scoreB: 20 },
        ],
        winnerTeamId: 'd',
        loserTeamId: 'a',
        status: 'finished',
      }),
      // d vence c tambem para ficar isolado em 1o (2v) e c em 4o (0v), deixando so a e b empatados
      game({
        id: 'h2h-dc',
        teamAId: 'd',
        teamBId: 'c',
        sets: [
          { scoreA: 25, scoreB: 20 },
          { scoreA: 25, scoreB: 20 },
        ],
        winnerTeamId: 'd',
        loserTeamId: 'c',
        status: 'finished',
      }),
    ],
    ['b', 'a', 'c', 'd'],
    cbvPoints,
    [...cbvRules],
  );
  assert.deepEqual(
    h2hTwo.map((s) => s.teamId),
    ['d', 'a', 'b', 'c'],
  );
  assert.equal(h2hTwo[2].tieBreakerReason, 'confronto direto');
});

test('empate triplo no confronto direto usa mini-tabela apenas entre os empatados', () => {
  // Mini-tabela {a, b, c}:
  // - c vence b 2x0 (50-20), perde p/ a 2x0 (40-50) => 90-70 (PA = 90/70)
  // - a vence c 2x0 (50-40), perde p/ b 2x0 (40-50) => 90-90 (PA = 1.0)
  // - b vence a 2x0 (50-40), perde p/ c 2x0 (20-50) => 70-90 (PA = 70/90)
  // Jogos contra d (0-3) e e (3-0) igualam a, b e c no geral: V=2, Pts=6, sets 4-4 (SA=1), pontos 150-150 (PA=1).
  const balancedTriple = calculateTournamentStandings(
    [
      game({
        id: 'bt-cb',
        teamAId: 'c',
        teamBId: 'b',
        sets: [
          { scoreA: 25, scoreB: 10 },
          { scoreA: 25, scoreB: 10 },
        ],
        winnerTeamId: 'c',
        loserTeamId: 'b',
        status: 'finished',
      }),
      game({
        id: 'bt-ac',
        teamAId: 'a',
        teamBId: 'c',
        sets: [
          { scoreA: 25, scoreB: 20 },
          { scoreA: 25, scoreB: 20 },
        ],
        winnerTeamId: 'a',
        loserTeamId: 'c',
        status: 'finished',
      }),
      game({
        id: 'bt-ba',
        teamAId: 'b',
        teamBId: 'a',
        sets: [
          { scoreA: 25, scoreB: 20 },
          { scoreA: 25, scoreB: 20 },
        ],
        winnerTeamId: 'b',
        loserTeamId: 'a',
        status: 'finished',
      }),
      game({
        id: 'bt-ad',
        teamAId: 'a',
        teamBId: 'd',
        sets: [
          { scoreA: 25, scoreB: 15 },
          { scoreA: 25, scoreB: 15 },
        ],
        winnerTeamId: 'a',
        loserTeamId: 'd',
        status: 'finished',
      }),
      game({
        id: 'bt-ae',
        teamAId: 'e',
        teamBId: 'a',
        sets: [
          { scoreA: 15, scoreB: 5 },
          { scoreA: 15, scoreB: 5 },
        ],
        winnerTeamId: 'e',
        loserTeamId: 'a',
        status: 'finished',
      }),
      game({
        id: 'bt-bd',
        teamAId: 'b',
        teamBId: 'd',
        sets: [
          { scoreA: 25, scoreB: 5 },
          { scoreA: 25, scoreB: 5 },
        ],
        winnerTeamId: 'b',
        loserTeamId: 'd',
        status: 'finished',
      }),
      game({
        id: 'bt-be',
        teamAId: 'e',
        teamBId: 'b',
        sets: [
          { scoreA: 25, scoreB: 15 },
          { scoreA: 25, scoreB: 15 },
        ],
        winnerTeamId: 'e',
        loserTeamId: 'b',
        status: 'finished',
      }),
      game({
        id: 'bt-cd',
        teamAId: 'c',
        teamBId: 'd',
        sets: [
          { scoreA: 25, scoreB: 15 },
          { scoreA: 25, scoreB: 15 },
        ],
        winnerTeamId: 'c',
        loserTeamId: 'd',
        status: 'finished',
      }),
      game({
        id: 'bt-ce',
        teamAId: 'e',
        teamBId: 'c',
        sets: [
          { scoreA: 25, scoreB: 5 },
          { scoreA: 25, scoreB: 5 },
        ],
        winnerTeamId: 'e',
        loserTeamId: 'c',
        status: 'finished',
      }),
    ],
    ['b', 'a', 'c', 'd', 'e'],
    cbvPoints,
    [...cbvRules],
  );

  // Sanity: a, b, c empatados no geral (2v, 6pts, SA=1, PA=1).
  for (const id of ['c', 'a', 'b']) {
    const row = balancedTriple.find((s) => s.teamId === id)!;
    assert.equal(row.wins, 2);
    assert.equal(row.classificationPoints, 6);
    assert.equal(row.setAverage, 1);
    assert.equal(row.pointAverage, 1);
  }
  assert.deepEqual(
    balancedTriple.map((s) => s.teamId),
    ['e', 'c', 'a', 'b', 'd'],
  );
  assert.equal(balancedTriple[2].tieBreakerReason, 'confronto direto');
  assert.equal(balancedTriple[3].tieBreakerReason, 'confronto direto');
});

test('exclui stage reserve completamente e exclui semifinal/third_place/final da fase classificatoria mantendo podio', () => {
  const standings = calculateTournamentStandings(
    [
      game({
        id: 'g1',
        stage: 'group',
        teamAId: 'a',
        teamBId: 'b',
        sets: [
          { scoreA: 25, scoreB: 20 },
          { scoreA: 25, scoreB: 20 },
        ],
        winnerTeamId: 'a',
        loserTeamId: 'b',
        status: 'finished',
      }),
      game({
        id: 'g2',
        stage: 'group',
        teamAId: 'c',
        teamBId: 'd',
        sets: [
          { scoreA: 25, scoreB: 20 },
          { scoreA: 25, scoreB: 20 },
        ],
        winnerTeamId: 'c',
        loserTeamId: 'd',
        status: 'finished',
      }),
      // Amistoso na janela reserva: nao deve somar jogos, vitorias, sets ou pontos
      game({
        id: 'res',
        stage: 'reserve',
        teamAId: 'd',
        teamBId: 'a',
        sets: [
          { scoreA: 25, scoreB: 5 },
          { scoreA: 25, scoreB: 5 },
        ],
        winnerTeamId: 'd',
        loserTeamId: 'a',
        status: 'finished',
      }),
      // Disputa de 3o e final: nao somam pontos/sets da fase de grupos, mas definem podio 1o-4o
      game({
        id: 'third',
        stage: 'third_place',
        teamAId: 'd',
        teamBId: 'b',
        sets: [
          { scoreA: 25, scoreB: 20 },
          { scoreA: 25, scoreB: 20 },
        ],
        winnerTeamId: 'd',
        loserTeamId: 'b',
        status: 'finished',
      }),
      game({
        id: 'final',
        stage: 'final',
        teamAId: 'c',
        teamBId: 'a',
        sets: [
          { scoreA: 25, scoreB: 20 },
          { scoreA: 25, scoreB: 20 },
        ],
        winnerTeamId: 'c',
        loserTeamId: 'a',
        status: 'finished',
      }),
    ],
    ['a', 'b', 'c', 'd'],
    cbvPoints,
    [...cbvRules],
  );

  // Podio vindo de final (c > a) e third_place (d > b)
  assert.deepEqual(
    standings.map((s) => [s.position, s.teamId]),
    [
      [1, 'c'],
      [2, 'a'],
      [3, 'd'],
      [4, 'b'],
    ],
  );
  // Estatisticas acumuladas refletem SOMENTE stage === 'group' (1 jogo por equipe)
  for (const row of standings) {
    assert.equal(row.gamesPlayed, 1, `team ${row.teamId} should only count group games`);
    assert.equal(row.pointsFor + row.pointsAgainst, 90);
  }
});
