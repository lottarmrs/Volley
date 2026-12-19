import test from 'node:test';
import assert from 'node:assert/strict';
import { players } from '../data/players';
import {
  balanceSnapshots,
  deriveFormationBudget,
  getQualityLabel,
  resolveComposition,
  solutionDistance,
  selectPortfolio,
  ObjectiveScorer,
} from './balancing';
import {
  balanceTeams,
  computeAttributeFallback,
  findRosterDivergence,
  mapPlayerToBalanceSnapshot,
  recalculateDivisionDiagnostics,
} from './balancingCompatibility';
import { QUALITY } from './balancingConstants';
import {
  Attributes,
  BalanceCandidate,
  BalanceWeights,
  Division,
  FreePlayConfig,
  Player,
  Position,
} from '../types';

const selectedPlayers = players.slice(0, 12) as Player[];

const FLAT_ATTRS: Attributes = {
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
};

function makePlayer(
  id: string,
  overrides: { atributos?: Partial<Attributes>; genero?: 'M' | 'F'; posicao?: Position } = {},
): Player {
  return {
    id,
    nome: id,
    apelido: id,
    genero: overrides.genero ?? 'M',
    ativo: true,
    posicaoPrincipal: overrides.posicao ?? 'ponteiro',
    posicoesSecundarias: [],
    maoDominante: 'direita',
    atributos: { ...FLAT_ATTRS, ...(overrides.atributos ?? {}) },
    perfil: { nivel: 5, classe: '', arquetipo: '', especialidade: '', fraqueza: '' },
    formaAtual: { valor: 0, observacao: '', ultimasPartidas: [] },
    status: { lesionado: false, limitacaoFisica: null, presencaFrequente: true },
    metadata: { criadoEm: '2026-01-01', atualizadoEm: '2026-01-01' },
  };
}

function divisionFingerprint(division: { teams: { playerIds: string[] }[] }): string {
  return division.teams
    .map((t) => [...t.playerIds].sort().join(','))
    .sort()
    .join('|');
}

function teamIndexOf(division: { teams: { playerIds: string[] }[] }, playerId: string): number {
  return division.teams.findIndex((t) => t.playerIds.includes(playerId));
}

const baseConfig: FreePlayConfig = {
  type: 'free_play',
  teamCount: 3,
  maxPoints: 15,
  tieBreakMethod: 'win_by_2',
  rotationSystem: 'winner_stays',
  initialCourtTeams: ['', ''],
  initialQueue: [],
  queuePolicy: 'fifo',
  balanceSpeed: 'fast',
};

test('balanceTeams creates complete balanced options with each player exactly once', () => {
  const divisions = balanceTeams(selectedPlayers, 3, 'session-test', baseConfig);

  assert.equal(divisions.length, 3);

  for (const division of divisions) {
    assert.equal(division.teams.length, 3);
    assert.ok(division.diagnostics);
    assert.ok(Number.isFinite(division.score));

    const assignedIds = division.teams.flatMap((team) => team.playerIds);
    assert.deepEqual(new Set(assignedIds), new Set(selectedPlayers.map((player) => player.id)));
    assert.equal(assignedIds.length, selectedPlayers.length);

    const teamSizes = division.teams.map((team) => team.playerIds.length);
    assert.ok(Math.max(...teamSizes) - Math.min(...teamSizes) <= 1);
  }
});

test('balanceTeams respects locked player constraints', () => {
  const lockedPlayer = selectedPlayers[0];
  const divisions = balanceTeams(selectedPlayers, 3, 'locked-session-test', {
    ...baseConfig,
    balanceConstraints: {
      lockedPlayerIdxs: {
        [lockedPlayer.id]: 0,
      },
    },
  });

  assert.equal(divisions.length, 3);

  for (const division of divisions) {
    assert.ok(division.teams[0].playerIds.includes(lockedPlayer.id));
  }
});

// ─── Phase A: scale normalization proves fundamentals matter ──────────────────

test('competitive mode separates equal-overall players by fundamentals', () => {
  // Four players with identical overall (every attribute averages to 5), but two
  // are pure attackers (atk 10 / def 0) and two are pure defenders (atk 0 / def 10).
  // The only balanced split keeps one attacker per team, so A and C must split up.
  const fundamentalPlayers: Player[] = [
    makePlayer('A', { atributos: { ataque: 10, defesa: 0 } }),
    makePlayer('B', { atributos: { ataque: 0, defesa: 10 } }),
    makePlayer('C', { atributos: { ataque: 10, defesa: 0 } }),
    makePlayer('D', { atributos: { ataque: 0, defesa: 10 } }),
  ];

  const divisions = balanceTeams(fundamentalPlayers, 2, 'fundamentals-test', {
    ...baseConfig,
    teamCount: 2,
    balanceMode: 'competitive',
  });

  const best = divisions[0];
  assert.equal(best.teams.length, 2);
  // Equal overall means an overall-only scorer would be indifferent; only a
  // scorer that actually weighs fundamentals separates the two attackers.
  assert.notEqual(teamIndexOf(best, 'A'), teamIndexOf(best, 'C'));
  assert.notEqual(teamIndexOf(best, 'B'), teamIndexOf(best, 'D'));
});

test('changing balanceMode from social to competitive changes the candidate portfolio', () => {
  // With normalized scales the weight profiles have real, divergent effects:
  // social leans on gender/injury/size while competitive leans on fundamentals.
  const pool = players.slice(0, 10) as Player[];
  const social = balanceTeams(pool, 3, 'mode-test', {
    ...baseConfig,
    balanceMode: 'social',
  });
  const competitive = balanceTeams(pool, 3, 'mode-test', {
    ...baseConfig,
    balanceMode: 'competitive',
  });

  assert.notDeepEqual(social.map(divisionFingerprint), competitive.map(divisionFingerprint));
});

// ─── Phase B: rotation 6x0 / 5x1 and composition ──────────────────────────────

test('resolveComposition uses 1 libero per team when enough liberos exist', () => {
  const athletes = [
    makePlayer('l1', { posicao: 'libero' }),
    makePlayer('l2', { posicao: 'libero' }),
    makePlayer('p1', { posicao: 'ponteiro' }),
    makePlayer('p2', { posicao: 'ponteiro' }),
  ].map((p) => mapPlayerToBalanceSnapshot(p));

  const { perTeam, warnings } = resolveComposition(athletes, 2);
  assert.equal(perTeam.libero, 1);
  assert.equal(perTeam.central, 1);
  assert.equal(perTeam.levantador, 1);
  assert.equal(perTeam.ponteiro, 2);
  assert.equal(perTeam.oposto, 1);
  assert.equal(warnings.length, 0);
});

test('resolveComposition falls back to 2 centrals / 0 libero with a warning', () => {
  const athletes = [
    makePlayer('l1', { posicao: 'libero' }),
    makePlayer('p1', { posicao: 'ponteiro' }),
  ].map((p) => mapPlayerToBalanceSnapshot(p));

  const { perTeam, warnings } = resolveComposition(athletes, 2);
  assert.equal(perTeam.libero, 0);
  assert.equal(perTeam.central, 2);
  assert.ok(warnings.some((w) => w.includes('Líberos insuficientes')));
});

test('5x1 rotation distributes one setter and one libero per team', () => {
  const roster: Player[] = [
    makePlayer('lev1', { posicao: 'levantador' }),
    makePlayer('lev2', { posicao: 'levantador' }),
    makePlayer('pon1', { posicao: 'ponteiro' }),
    makePlayer('pon2', { posicao: 'ponteiro' }),
    makePlayer('pon3', { posicao: 'ponteiro' }),
    makePlayer('pon4', { posicao: 'ponteiro' }),
    makePlayer('opo1', { posicao: 'oposto' }),
    makePlayer('opo2', { posicao: 'oposto' }),
    makePlayer('cen1', { posicao: 'central' }),
    makePlayer('cen2', { posicao: 'central' }),
    makePlayer('lib1', { posicao: 'libero' }),
    makePlayer('lib2', { posicao: 'libero' }),
  ];

  const divisions = balanceTeams(roster, 2, 'rotation-5x1', {
    ...baseConfig,
    teamCount: 2,
    rotationType: '5x1',
  });

  const best = divisions[0];
  for (const team of best.teams) {
    const positions = team.playerIds.map((id) => roster.find((p) => p.id === id)!.posicaoPrincipal);
    assert.equal(positions.filter((p) => p === 'levantador').length, 1);
    assert.equal(positions.filter((p) => p === 'libero').length, 1);
  }
});

test('getQualityLabel maps scores to labels per QUALITY thresholds', () => {
  assert.equal(getQualityLabel(0), 'EXCELLENT');
  assert.equal(getQualityLabel(QUALITY.excellent - 0.1), 'EXCELLENT');
  assert.equal(getQualityLabel(QUALITY.excellent), 'GOOD');
  assert.equal(getQualityLabel(QUALITY.good - 0.1), 'GOOD');
  assert.equal(getQualityLabel(QUALITY.good), 'ACCEPTABLE');
  assert.equal(getQualityLabel(QUALITY.acceptable - 0.1), 'ACCEPTABLE');
  assert.equal(getQualityLabel(QUALITY.acceptable), 'UNBALANCED');
});

test('solutionDistance correctly calculates the number of players that changed teams', () => {
  const p1 = {
    participantId: '1',
    attack: 5,
    defense: 5,
    serve: 5,
    reception: 5,
    setting: 5,
    block: 5,
    speed: 5,
    stamina: 5,
    gameVision: 5,
    consistency: 5,
    emotionalControl: 5,
    heightCm: 180,
    gender: 'M' as const,
    position: 'ponteiro',
    isInjured: false,
    isEstimated: false,
  };
  const p2 = {
    participantId: '2',
    attack: 5,
    defense: 5,
    serve: 5,
    reception: 5,
    setting: 5,
    block: 5,
    speed: 5,
    stamina: 5,
    gameVision: 5,
    consistency: 5,
    emotionalControl: 5,
    heightCm: 180,
    gender: 'M' as const,
    position: 'ponteiro',
    isInjured: false,
    isEstimated: false,
  };
  const p3 = {
    participantId: '3',
    attack: 5,
    defense: 5,
    serve: 5,
    reception: 5,
    setting: 5,
    block: 5,
    speed: 5,
    stamina: 5,
    gameVision: 5,
    consistency: 5,
    emotionalControl: 5,
    heightCm: 180,
    gender: 'M' as const,
    position: 'ponteiro',
    isInjured: false,
    isEstimated: false,
  };
  const p4 = {
    participantId: '4',
    attack: 5,
    defense: 5,
    serve: 5,
    reception: 5,
    setting: 5,
    block: 5,
    speed: 5,
    stamina: 5,
    gameVision: 5,
    consistency: 5,
    emotionalControl: 5,
    heightCm: 180,
    gender: 'M' as const,
    position: 'ponteiro',
    isInjured: false,
    isEstimated: false,
  };

  const solA = {
    teams: [
      [p1, p2],
      [p3, p4],
    ],
  };

  const solB = {
    teams: [
      [p1, p2],
      [p3, p4],
    ],
  };
  assert.equal(solutionDistance(solA, solB), 0);

  const solC = {
    teams: [
      [p3, p4],
      [p1, p2],
    ],
  };
  assert.equal(solutionDistance(solA, solC), 0);

  const solD = {
    teams: [
      [p1, p3],
      [p2, p4],
    ],
  };
  assert.equal(solutionDistance(solA, solD), 2);
});

test('selectPortfolio selects diverse candidates and falls back when not enough distinct', () => {
  const p1 = {
    participantId: '1',
    attack: 5,
    defense: 5,
    serve: 5,
    reception: 5,
    setting: 5,
    block: 5,
    speed: 5,
    stamina: 5,
    gameVision: 5,
    consistency: 5,
    emotionalControl: 5,
    heightCm: 180,
    gender: 'M' as const,
    position: 'ponteiro',
    isInjured: false,
    isEstimated: false,
  };
  const p2 = {
    participantId: '2',
    attack: 5,
    defense: 5,
    serve: 5,
    reception: 5,
    setting: 5,
    block: 5,
    speed: 5,
    stamina: 5,
    gameVision: 5,
    consistency: 5,
    emotionalControl: 5,
    heightCm: 180,
    gender: 'M' as const,
    position: 'ponteiro',
    isInjured: false,
    isEstimated: false,
  };
  const p3 = {
    participantId: '3',
    attack: 5,
    defense: 5,
    serve: 5,
    reception: 5,
    setting: 5,
    block: 5,
    speed: 5,
    stamina: 5,
    gameVision: 5,
    consistency: 5,
    emotionalControl: 5,
    heightCm: 180,
    gender: 'M' as const,
    position: 'ponteiro',
    isInjured: false,
    isEstimated: false,
  };
  const p4 = {
    participantId: '4',
    attack: 5,
    defense: 5,
    serve: 5,
    reception: 5,
    setting: 5,
    block: 5,
    speed: 5,
    stamina: 5,
    gameVision: 5,
    consistency: 5,
    emotionalControl: 5,
    heightCm: 180,
    gender: 'M' as const,
    position: 'ponteiro',
    isInjured: false,
    isEstimated: false,
  };

  const solA = {
    teams: [
      [p1, p2],
      [p3, p4],
    ],
  };
  const solB = {
    teams: [
      [p1, p2],
      [p3, p4],
    ],
  };
  const solC = {
    teams: [
      [p1, p3],
      [p2, p4],
    ],
  };

  const mockDiv = (solution: any, score: number, seed: number): BalanceCandidate => ({
    solution,
    score,
    seed,
    diagnostics: {} as BalanceCandidate['diagnostics'],
    algorithm: 'test',
    iterations: 0,
    runtimeMillis: 0,
  });

  const candidates = [mockDiv(solA, 10, 1), mockDiv(solB, 12, 2), mockDiv(solC, 15, 3)];

  const chosen = selectPortfolio(candidates, 2, 2);
  assert.equal(chosen.length, 2);
  assert.equal(chosen[0].seed, 1);
  assert.equal(chosen[1].seed, 3);
});

test('ObjectiveScorer applies repetition penalty with partnershipMatrix', () => {
  const p1 = {
    participantId: '1',
    attack: 5,
    defense: 5,
    serve: 5,
    reception: 5,
    setting: 5,
    block: 5,
    speed: 5,
    stamina: 5,
    gameVision: 5,
    consistency: 5,
    emotionalControl: 5,
    heightCm: 180,
    gender: 'M' as const,
    position: 'ponteiro',
    isInjured: false,
    isEstimated: false,
  };
  const p2 = {
    participantId: '2',
    attack: 5,
    defense: 5,
    serve: 5,
    reception: 5,
    setting: 5,
    block: 5,
    speed: 5,
    stamina: 5,
    gameVision: 5,
    consistency: 5,
    emotionalControl: 5,
    heightCm: 180,
    gender: 'M' as const,
    position: 'ponteiro',
    isInjured: false,
    isEstimated: false,
  };
  const p3 = {
    participantId: '3',
    attack: 5,
    defense: 5,
    serve: 5,
    reception: 5,
    setting: 5,
    block: 5,
    speed: 5,
    stamina: 5,
    gameVision: 5,
    consistency: 5,
    emotionalControl: 5,
    heightCm: 180,
    gender: 'M' as const,
    position: 'ponteiro',
    isInjured: false,
    isEstimated: false,
  };
  const p4 = {
    participantId: '4',
    attack: 5,
    defense: 5,
    serve: 5,
    reception: 5,
    setting: 5,
    block: 5,
    speed: 5,
    stamina: 5,
    gameVision: 5,
    consistency: 5,
    emotionalControl: 5,
    heightCm: 180,
    gender: 'M' as const,
    position: 'ponteiro',
    isInjured: false,
    isEstimated: false,
  };

  const sol = {
    teams: [
      [p1, p2],
      [p3, p4],
    ],
  };

  const weights: BalanceWeights = {
    attack: 1,
    defense: 1,
    setting: 1,
    block: 1,
    reception: 1,
    serve: 1,
    height: 1,
    gender: 1,
    injured: 1,
    teamSize: 1,
    roleCoverage: 1,
    consistency: 1,
    emotionalControl: 1,
    netPresence: 1,
    repetition: 0.8,
  };

  const scorerWithoutMatrix = new ObjectiveScorer(weights, 0, 4, 0, 2);
  const score1 = scorerWithoutMatrix.score(sol, undefined, true);

  const partnershipMatrix = {
    '1|2': 2.0,
  };
  const scorerWithMatrix = new ObjectiveScorer(
    weights,
    0,
    4,
    0,
    2,
    '6x0',
    undefined,
    partnershipMatrix,
  );
  const score2 = scorerWithMatrix.score(sol, undefined, true);

  assert.equal(Math.round((score2 - score1) * 10) / 10, 1.6);
});

test('recalculateDivisionDiagnostics correctly updates diagnostics and snapshots after manual adjustments', () => {
  const p1 = makePlayer('1', { genero: 'M', atributos: { ataque: 8 } });
  const p2 = makePlayer('2', { genero: 'M', atributos: { ataque: 6 } });
  const p3 = makePlayer('3', { genero: 'F', atributos: { ataque: 4 } });
  const p4 = makePlayer('4', { genero: 'F', atributos: { ataque: 2 } });

  // Add currentForm and physical status
  p1.formaAtual.valor = 5;
  p2.formaAtual.valor = 4;
  p3.formaAtual.valor = 3;
  p4.formaAtual.valor = 2;
  p1.status.lesionado = true;

  const allPlayers = [p1, p2, p3, p4];

  const initialDivision: Division = {
    teams: [
      {
        id: 'team-1',
        sessionId: 'session-1',
        name: 'Time 1',
        playerIds: ['1', '3'],
        generatedByAlgorithm: true,
        locked: false,
        strengthSnapshot: {
          overall: 0,
          attack: 0,
          reception: 0,
          setting: 0,
          defense: 0,
          block: 0,
          serve: 0,
          regularity: 0,
          stamina: 0,
          gameReading: 0,
          averageHeight: 0,
          netPresence: 0,
          maleCount: 0,
          femaleCount: 0,
        },
      },
      {
        id: 'team-2',
        sessionId: 'session-1',
        name: 'Time 2',
        playerIds: ['2', '4'],
        generatedByAlgorithm: true,
        locked: false,
        strengthSnapshot: {
          overall: 0,
          attack: 0,
          reception: 0,
          setting: 0,
          defense: 0,
          block: 0,
          serve: 0,
          regularity: 0,
          stamina: 0,
          gameReading: 0,
          averageHeight: 0,
          netPresence: 0,
          maleCount: 0,
          femaleCount: 0,
        },
      },
    ],
    penalty: 0,
    score: 0,
  };

  const config = {
    balanceMode: 'balanced' as const,
    teamCount: 2,
    rotationType: '6x0' as const,
  };

  const updated = recalculateDivisionDiagnostics(initialDivision, allPlayers, config as any);

  assert.ok(updated.diagnostics);
  assert.equal(updated.diagnostics.genderSpread, 0); // Each has 1 Male and 1 Female
  assert.equal(updated.diagnostics.injuredSpread, 1); // Team 1 has 1 injured, Team 2 has 0
  assert.equal(updated.diagnostics.formSpread, 1); // Team 1 avg form = 4, Team 2 avg form = 3, difference = 1

  // Verify that team strengthSnapshot is recalculated
  assert.equal(updated.teams[0].strengthSnapshot.attack, 6); // (8 + 4) / 2
  assert.equal(updated.teams[1].strengthSnapshot.attack, 4); // (6 + 2) / 2
});

test('computeAttributeFallback usa media por atributo apenas dos avaliados', () => {
  const avaliados = [
    { atributos: { ataque: 4, defesa: 6 } },
    { atributos: { ataque: 8, defesa: 2 } },
    { atributos: {} },
  ] as unknown as Player[];
  const fb = computeAttributeFallback(avaliados);
  assert.equal(fb.ataque, 6);
  assert.equal(fb.defesa, 4);
});

test('computeAttributeFallback cai no meio da escala quando ninguem foi avaliado', () => {
  const fb = computeAttributeFallback([{ atributos: {} }] as unknown as Player[]);
  assert.equal(fb.ataque, 5);
});

test('atleta sem atributos nao produz NaN no vetor e e marcado como estimado', () => {
  const fallback = computeAttributeFallback([
    {
      atributos: {
        ataque: 6,
        defesa: 6,
        saque: 6,
        recepcao: 6,
        levantamento: 6,
        bloqueio: 6,
        velocidade: 6,
        resistencia: 6,
        leituraDeJogo: 6,
        regularidade: 6,
        controleEmocional: 6,
      },
    },
  ] as unknown as Player[]);
  const semAvaliacao = {
    id: 'p1',
    nome: 'Sem dados',
    atributos: {},
    formaAtual: {},
    status: {},
    perfil: {},
  } as unknown as Player;
  const v = mapPlayerToBalanceSnapshot(semAvaliacao, undefined, fallback);
  assert.equal(v.isEstimated, true);
  for (const k of [
    'attack',
    'defense',
    'serve',
    'reception',
    'setting',
    'block',
    'speed',
    'stamina',
    'gameVision',
    'consistency',
    'emotionalControl',
  ] as const) {
    assert.ok(Number.isFinite(v[k]), `${k} deveria ser finito, veio ${v[k]}`);
  }
});

test('findRosterDivergence devolve null quando a uniao dos times cobre a selecao', () => {
  const division = {
    teams: [{ playerIds: ['a', 'b'] }, { playerIds: ['c'] }],
  } as unknown as Division;
  assert.equal(findRosterDivergence(division, ['a', 'b', 'c']), null);
});

test('findRosterDivergence nomeia quem ficou de fora', () => {
  const division = {
    teams: [{ playerIds: ['a'] }, { playerIds: ['b'] }],
  } as unknown as Division;
  assert.deepEqual(findRosterDivergence(division, ['a', 'b', 'c']), {
    missing: ['c'],
    duplicated: [],
  });
});

test('findRosterDivergence acusa atleta em dois times', () => {
  const division = {
    teams: [{ playerIds: ['a', 'b'] }, { playerIds: ['b'] }],
  } as unknown as Division;
  assert.deepEqual(findRosterDivergence(division, ['a', 'b']), { missing: [], duplicated: ['b'] });
});

test('balanceTeams distribui todos os selecionados mesmo sem avaliacao', () => {
  const players = Array.from({ length: 9 }, (_, i) => ({
    id: 'p' + i,
    nome: 'P' + i,
    atributos:
      i < 2
        ? {}
        : {
            ataque: 5,
            defesa: 5,
            saque: 5,
            recepcao: 5,
            levantamento: 5,
            bloqueio: 5,
            velocidade: 5,
            resistencia: 5,
            leituraDeJogo: 5,
            regularidade: 5,
            controleEmocional: 5,
          },
    formaAtual: { valor: 0 },
    status: { lesionado: false },
    perfil: {},
    posicaoPrincipal: 'ponteiro',
    genero: 'M',
  })) as unknown as Player[];

  const divisions = balanceTeams(players, 3, 's1');
  const ids = players.map((p) => p.id);
  for (const d of divisions) {
    assert.equal(findRosterDivergence(d, ids), null);
  }
});

test('balanceTeams nao descarta atleta com genero e posicao nulos (jogador recem-criado)', () => {
  const FLAT: Attributes = {
    ataque: 5,
    defesa: 5,
    saque: 5,
    recepcao: 5,
    levantamento: 5,
    bloqueio: 5,
    velocidade: 5,
    resistencia: 5,
    leituraDeJogo: 5,
    regularidade: 5,
    controleEmocional: 5,
  };

  const semGeneroEPosicao = Array.from({ length: 2 }, (_, i) => ({
    id: 'nulo' + i,
    nome: 'Nulo' + i,
    genero: null,
    posicaoPrincipal: null,
    atributos: {},
    perfil: {},
    status: {},
    formaAtual: {},
  })) as unknown as Player[];

  const convidados = Array.from({ length: 7 }, (_, i) => ({
    id: 'conv' + i,
    nome: 'Conv' + i,
    genero: 'M',
    posicaoPrincipal: 'ponteiro',
    atributos: FLAT,
    perfil: {},
    status: { lesionado: false },
    formaAtual: { valor: 0 },
  })) as unknown as Player[];

  const roster = [...semGeneroEPosicao, ...convidados];
  const ids = roster.map((p) => p.id);

  const divisions = balanceTeams(roster, 3, 's1');
  for (const d of divisions) {
    assert.equal(findRosterDivergence(d, ids), null, JSON.stringify(findRosterDivergence(d, ids)));
  }
});

test('deriveFormationBudget reproduz exatamente a formula de hoje', () => {
  assert.deepEqual(deriveFormationBudget('fast', 12), { seeds: 3, maxIterations: 4800 });
  assert.deepEqual(deriveFormationBudget('fast', 2), { seeds: 3, maxIterations: 2000 });
  assert.deepEqual(deriveFormationBudget('fast', 100), { seeds: 3, maxIterations: 10000 });
  assert.deepEqual(deriveFormationBudget('normal', 12), { seeds: 6, maxIterations: 12000 });
  assert.deepEqual(deriveFormationBudget('normal', 2), { seeds: 6, maxIterations: 8000 });
  assert.deepEqual(deriveFormationBudget('advanced', 12), { seeds: 10, maxIterations: 48000 });
  assert.deepEqual(deriveFormationBudget('advanced', 2), { seeds: 10, maxIterations: 20000 });
});

test('um orcamento explicito substitui o derivado do balanceSpeed', () => {
  const snapshots = Array.from({ length: 4 }, (_, i) => makePlayer('budget' + i)).map((p) =>
    mapPlayerToBalanceSnapshot(p),
  );
  const derived = balanceSnapshots(snapshots, 2, { balanceSpeed: 'advanced' } as never);
  const budgeted = balanceSnapshots(
    snapshots,
    2,
    { balanceSpeed: 'advanced' } as never,
    undefined,
    undefined,
    { seeds: 2, maxIterations: 500 },
  );
  assert.equal(derived.length, 3);
  assert.equal(budgeted.length, 2);
  assert.ok(budgeted[0].iterations <= 500);
});

test('a busca para quando deixa de melhorar, em vez de gastar o orcamento inteiro', () => {
  const snapshots = Array.from({ length: 36 }, (_, i) =>
    makePlayer('parada' + i, {
      atributos: {
        saque: 1 + (i % 9),
        recepcao: 1 + ((i * 3) % 9),
        levantamento: 1 + ((i * 5) % 9),
        ataque: 1 + ((i * 7) % 9),
        bloqueio: 1 + ((i * 2) % 9),
        defesa: 1 + ((i * 4) % 9),
        velocidade: 5,
        resistencia: 5,
        leituraDeJogo: 5,
        regularidade: 5,
        controleEmocional: 5,
      },
    }),
  ).map((p) => mapPlayerToBalanceSnapshot(p));
  const resultado = balanceSnapshots(snapshots, 6, { balanceSpeed: 'advanced' } as never);
  for (const candidato of resultado) {
    assert.ok(
      candidato.iterations < 30_000,
      `a busca rodou ${candidato.iterations} iteracoes num orcamento de 120 mil`,
    );
  }
});

test('separa os ataques mais fortes (1 por time) mesmo quando empilhar empataria a media', () => {
  const roster: Player[] = [
    makePlayer('atq1', { atributos: { ataque: 9.8 } }),
    makePlayer('atq2', { atributos: { ataque: 9.6 } }),
    makePlayer('atq3', { atributos: { ataque: 9.4 } }),
    makePlayer('med1', { atributos: { ataque: 6.5 } }),
    makePlayer('med2', { atributos: { ataque: 6.5 } }),
    makePlayer('med3', { atributos: { ataque: 6.5 } }),
    makePlayer('med4', { atributos: { ataque: 6.5 } }),
    makePlayer('med5', { atributos: { ataque: 6.5 } }),
    makePlayer('med6', { atributos: { ataque: 6.5 } }),
    makePlayer('fr1', { atributos: { ataque: 3.4 } }),
    makePlayer('fr2', { atributos: { ataque: 3.6 } }),
    makePlayer('fr3', { atributos: { ataque: 3.8 } }),
  ];

  const divisions = balanceTeams(roster, 3, 'top-attackers-spread', {
    ...baseConfig,
    teamCount: 3,
    balanceMode: 'balanced',
    balanceSpeed: 'normal',
  });

  for (const division of divisions) {
    const eliteTeams = new Set([
      teamIndexOf(division, 'atq1'),
      teamIndexOf(division, 'atq2'),
      teamIndexOf(division, 'atq3'),
    ]);
    assert.equal(eliteTeams.size, 3, 'os 3 ataques mais fortes devem ficar 1 em cada time');
  }
});

test('velocidade, resistencia e leitura de jogo entram na funcao objetivo', () => {
  const mk = (id: string, velocidade: number, resistencia: number, leituraDeJogo: number) => ({
    participantId: id,
    attack: 5,
    defense: 5,
    serve: 5,
    reception: 5,
    setting: 5,
    block: 5,
    speed: velocidade,
    stamina: resistencia,
    gameVision: leituraDeJogo,
    consistency: 5,
    emotionalControl: 5,
    heightCm: 175,
    gender: 'M' as const,
    position: 'ponteiro',
    secondaryPositions: [],
    isInjured: false,
    isEstimated: false,
  });

  const weights: BalanceWeights = {
    attack: 1,
    defense: 1,
    setting: 1,
    block: 1,
    reception: 1,
    serve: 1,
    height: 0.5,
    gender: 0.8,
    injured: 1,
    teamSize: 2,
    roleCoverage: 1,
    consistency: 0.7,
    emotionalControl: 0.5,
    netPresence: 0.9,
  };

  const unbalanced = {
    teams: [
      [mk('a', 9, 9, 9), mk('b', 9, 9, 9)],
      [mk('c', 3, 3, 3), mk('d', 3, 3, 3)],
    ],
  };
  const balanced = {
    teams: [
      [mk('a', 9, 9, 9), mk('c', 3, 3, 3)],
      [mk('b', 9, 9, 9), mk('d', 3, 3, 3)],
    ],
  };

  const scorer = new ObjectiveScorer(weights, 0, 4, 0, 2);
  assert.ok(
    scorer.score(balanced, undefined, true) < scorer.score(unbalanced, undefined, true),
    'solucao equilibrada em velocidade/resistencia/leitura deve ter score menor',
  );
});

test('cota de genero e simetrica independente da ordem dos indices dos times', () => {
  const mk = (id: string, gender: 'M' | 'F') => ({
    participantId: id,
    attack: 6,
    defense: 6,
    serve: 6,
    reception: 6,
    setting: 6,
    block: 6,
    speed: 6,
    stamina: 6,
    gameVision: 6,
    consistency: 6,
    emotionalControl: 6,
    heightCm: 175,
    gender,
    position: 'ponteiro',
    secondaryPositions: [],
    isInjured: false,
    isEstimated: false,
  });

  const weights: BalanceWeights = {
    attack: 1,
    defense: 1,
    setting: 1,
    block: 1,
    reception: 1,
    serve: 1,
    height: 0.5,
    gender: 2.0,
    injured: 1,
    teamSize: 2,
    roleCoverage: 1,
    consistency: 0.7,
    emotionalControl: 0.5,
    netPresence: 0.9,
  };

  // 4 mulheres em 3 times: [2,1,1] e [1,1,2] devem ter exatamente o mesmo score
  const frontHeavy = {
    teams: [
      [mk('f1', 'F'), mk('f2', 'F'), mk('m1', 'M')],
      [mk('f3', 'F'), mk('m2', 'M'), mk('m3', 'M')],
      [mk('f4', 'F'), mk('m4', 'M'), mk('m5', 'M')],
    ],
  };
  const backHeavy = {
    teams: [
      [mk('f3', 'F'), mk('m2', 'M'), mk('m3', 'M')],
      [mk('f4', 'F'), mk('m4', 'M'), mk('m5', 'M')],
      [mk('f1', 'F'), mk('f2', 'F'), mk('m1', 'M')],
    ],
  };

  const scorer = new ObjectiveScorer(weights, 4, 5, 0, 3);
  assert.equal(scorer.score(frontHeavy, undefined, true), scorer.score(backHeavy, undefined, true));
});
