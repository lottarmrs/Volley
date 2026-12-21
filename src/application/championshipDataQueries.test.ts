import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  Championship,
  ChampionshipRequest,
  ChampionshipRound,
  ChampionshipTeam,
  Community,
  Player,
} from '@shared/types';
import {
  assembleChampionshipBundle,
  emptyChampionshipBundle,
  fetchMyChampionships,
  type ChampionshipReadGateway,
} from './championshipDataQueries';

const communities = [{ id: 'app-comm-1', cloudId: 'CLOUD-COMM-1' } as Community];

const players = [
  { id: 'app-p1', cloudId: 'CLOUD-P1' } as Player,
  { id: 'app-p2', cloudId: 'cloud-p2' } as Player,
  { id: 'app-p3', cloudId: 'cloud-p3' } as Player,
];

function makeChampionship(extra: Partial<Championship> = {}): Championship {
  return {
    id: 'app-champ-1',
    communityId: 'cloud-comm-1',
    name: 'Liga de Terça',
    format: 'round_robin',
    classificationPoints: { win: 3, loss: 0 },
    recurrenceRule: { daysOfWeek: [2], time: '20:00', startDate: '2026-09-01', endDate: null },
    cloudId: 'CLOUD-CHAMP-1',
    syncStatus: 'synced',
    createdAt: '2026-08-01T12:00:00.000Z',
    updatedAt: '2026-08-01T12:00:00.000Z',
    ...extra,
  };
}

function makeTeam(extra: Partial<ChampionshipTeam> = {}): ChampionshipTeam {
  return {
    id: 'app-team-1',
    championshipId: 'cloud-champ-1',
    name: 'Time A',
    playerIds: ['cloud-p1', 'CLOUD-P2'],
    captainPlayerId: 'cloud-p1',
    courtPositions: { 'cloud-p1': 1, 'CLOUD-P2': 'reserva', 'unknown-id': 4 },
    cloudId: 'CLOUD-TEAM-1',
    syncStatus: 'synced',
    ...extra,
  };
}

function makeRound(extra: Partial<ChampionshipRound> = {}): ChampionshipRound {
  return {
    id: 'app-round-1',
    championshipId: 'cloud-champ-1',
    round: 1,
    teamAId: 'cloud-team-1',
    teamBId: 'CLOUD-TEAM-2',
    scheduledDate: '2026-09-01T20:00:00.000Z',
    skipped: false,
    sessionId: 'cloud-session-1',
    cloudId: 'CLOUD-ROUND-1',
    syncStatus: 'synced',
    ...extra,
  };
}

function makeRequest(extra: Partial<ChampionshipRequest> = {}): ChampionshipRequest {
  return {
    id: 'req-1',
    championshipId: 'CLOUD-CHAMP-1',
    kind: 'reschedule_round',
    status: 'accepted',
    requestedByPlayerId: 'cloud-p1',
    requestedByTeamId: 'cloud-team-1',
    roundId: 'cloud-round-1',
    proposedDate: '2026-09-08T20:00:00.000Z',
    acceptedByCaptainId: 'CLOUD-P3',
    createdAt: '2026-08-20T10:00:00.000Z',
    updatedAt: '2026-08-21T10:00:00.000Z',
    ...extra,
  };
}

test('emptyChampionshipBundle returns four empty arrays', () => {
  assert.deepEqual(emptyChampionshipBundle(), {
    championships: [],
    teams: [],
    rounds: [],
    requests: [],
  });
});

test('assembleChampionshipBundle translates cloud UUIDs to canonical app IDs while preserving cloudId', () => {
  const bundle = assembleChampionshipBundle({
    championships: [makeChampionship()],
    teams: [
      makeTeam(),
      makeTeam({
        id: 'app-team-2',
        name: 'Time B',
        playerIds: ['cloud-p3'],
        captainPlayerId: 'cloud-p3',
        courtPositions: undefined,
        cloudId: 'cloud-team-2',
      }),
    ],
    rounds: [makeRound()],
    requests: [makeRequest()],
    communities,
    players,
  });

  assert.equal(bundle.championships.length, 1);
  assert.equal(bundle.championships[0].id, 'app-champ-1');
  assert.equal(bundle.championships[0].communityId, 'app-comm-1');
  assert.equal(bundle.championships[0].cloudId, 'CLOUD-CHAMP-1');

  assert.equal(bundle.teams.length, 2);
  assert.equal(bundle.teams[0].championshipId, 'app-champ-1');
  assert.deepEqual(bundle.teams[0].playerIds, ['app-p1', 'app-p2']);
  assert.equal(bundle.teams[0].captainPlayerId, 'app-p1');
  assert.deepEqual(bundle.teams[0].courtPositions, {
    'app-p1': 1,
    'app-p2': 'reserva',
    'unknown-id': 4,
  });
  assert.equal(bundle.teams[0].cloudId, 'CLOUD-TEAM-1');
  assert.equal(bundle.teams[1].courtPositions, undefined);
  assert.equal(bundle.teams[1].cloudId, 'cloud-team-2');

  assert.equal(bundle.rounds.length, 1);
  assert.equal(bundle.rounds[0].championshipId, 'app-champ-1');
  assert.equal(bundle.rounds[0].teamAId, 'app-team-1');
  assert.equal(bundle.rounds[0].teamBId, 'app-team-2');
  assert.equal(bundle.rounds[0].sessionId, 'cloud-session-1');
  assert.equal(bundle.rounds[0].cloudId, 'CLOUD-ROUND-1');

  assert.equal(bundle.requests.length, 1);
  assert.equal(bundle.requests[0].championshipId, 'app-champ-1');
  assert.equal(bundle.requests[0].requestedByPlayerId, 'app-p1');
  assert.equal(bundle.requests[0].requestedByTeamId, 'app-team-1');
  assert.equal(bundle.requests[0].roundId, 'app-round-1');
  assert.equal(bundle.requests[0].acceptedByCaptainId, 'app-p3');
});

test('assembleChampionshipBundle filters out rows marked with deletedAt', () => {
  const bundle = assembleChampionshipBundle({
    championships: [
      makeChampionship(),
      makeChampionship({
        id: 'deleted-champ',
        cloudId: 'cloud-deleted-champ',
        deletedAt: '2026-08-10T00:00:00.000Z',
      }),
    ],
    teams: [
      makeTeam(),
      makeTeam({
        id: 'deleted-team',
        cloudId: 'cloud-deleted-team',
        deletedAt: '2026-08-10T00:00:00.000Z',
      }),
    ],
    rounds: [
      makeRound(),
      makeRound({
        id: 'deleted-round',
        cloudId: 'cloud-deleted-round',
        deletedAt: '2026-08-10T00:00:00.000Z',
      }),
    ],
    requests: [
      makeRequest({
        id: 'req-rename',
        kind: 'rename_team',
        roundId: undefined,
        proposedDate: undefined,
        proposedTeamName: 'Novos Aces',
        requestedByPlayerId: 'user-without-player',
        acceptedByCaptainId: undefined,
      }),
    ],
    communities,
    players,
  });

  assert.deepEqual(
    bundle.championships.map((c) => c.id),
    ['app-champ-1'],
  );
  assert.deepEqual(
    bundle.teams.map((t) => t.id),
    ['app-team-1'],
  );
  assert.deepEqual(
    bundle.rounds.map((r) => r.id),
    ['app-round-1'],
  );
  assert.equal(bundle.requests[0].roundId, undefined);
  assert.equal(bundle.requests[0].requestedByPlayerId, 'user-without-player');
  assert.equal(bundle.requests[0].acceptedByCaptainId, undefined);
});

test('assembleChampionshipBundle falls back gracefully for unknown IDs and omitted optional fields', () => {
  const bundle = assembleChampionshipBundle({
    championships: [makeChampionship({ communityId: 'unmapped-comm' })],
    teams: [
      makeTeam({
        playerIds: ['unmapped-player'],
        captainPlayerId: undefined,
        courtPositions: undefined,
      }),
    ],
    rounds: [makeRound({ teamAId: 'unmapped-team-a', teamBId: 'unmapped-team-b' })],
    requests: [
      makeRequest({
        championshipId: 'unmapped-champ',
        requestedByTeamId: 'unmapped-team',
        roundId: 'unmapped-round',
        requestedByPlayerId: '',
        acceptedByCaptainId: undefined,
      }),
    ],
    communities,
    players,
  });

  assert.equal(bundle.championships[0].communityId, 'unmapped-comm');
  assert.deepEqual(bundle.teams[0].playerIds, ['unmapped-player']);
  assert.equal(bundle.teams[0].captainPlayerId, undefined);
  assert.equal(bundle.rounds[0].teamAId, 'unmapped-team-a');
  assert.equal(bundle.rounds[0].teamBId, 'unmapped-team-b');
  assert.equal(bundle.requests[0].championshipId, 'unmapped-champ');
  assert.equal(bundle.requests[0].requestedByTeamId, 'unmapped-team');
  assert.equal(bundle.requests[0].roundId, 'unmapped-round');
  assert.equal(bundle.requests[0].requestedByPlayerId, '');
});

test('fetchMyChampionships reads active championships and fetches children in parallel with cloud IDs', async () => {
  const calls: string[] = [];
  const gateway: ChampionshipReadGateway = {
    async fetchAllActive() {
      calls.push('active');
      return [
        makeChampionship({ id: 'app-c1', cloudId: 'cloud-c1' }),
        makeChampionship({ id: 'app-c2', cloudId: undefined }),
      ];
    },
    async fetchAllTeams(ids) {
      calls.push(`teams:${ids.join(',')}`);
      return [makeTeam({ id: 'app-t1', championshipId: 'cloud-c1', cloudId: 'cloud-t1' })];
    },
    async fetchAllRounds(ids) {
      calls.push(`rounds:${ids.join(',')}`);
      return [
        makeRound({
          id: 'app-r1',
          championshipId: 'cloud-c1',
          teamAId: 'cloud-t1',
          teamBId: 'cloud-t2',
          cloudId: 'cloud-r1',
        }),
      ];
    },
    async fetchAllRequests(ids) {
      calls.push(`requests:${ids.join(',')}`);
      return [
        makeRequest({
          championshipId: 'cloud-c1',
          requestedByTeamId: 'cloud-t1',
          roundId: 'cloud-r1',
        }),
      ];
    },
  };

  const bundle = await fetchMyChampionships({ communities, players }, gateway);

  assert.deepEqual(calls, [
    'active',
    'teams:cloud-c1,app-c2',
    'rounds:cloud-c1,app-c2',
    'requests:cloud-c1,app-c2',
  ]);
  assert.equal(bundle.championships[0].communityId, 'app-comm-1');
  assert.equal(bundle.teams[0].championshipId, 'app-c1');
  assert.equal(bundle.rounds[0].teamAId, 'app-t1');
  assert.equal(bundle.requests[0].roundId, 'app-r1');
});

test('assembleChampionshipBundle preserves regulation, stage metadata, and null teams for reserve and playoff rounds', () => {
  const regulation = {
    setTargets: [25, 25, 15],
    tieBreakMethod: 'direct_3' as const,
    gamesPerWeek: 2,
    includeReserveSlot: true,
    playoffs: { enabled: true, thirdPlace: true, final: true },
  };
  const bundle = assembleChampionshipBundle({
    championships: [makeChampionship({ regulation })],
    teams: [
      makeTeam({ id: 'app-team-1', cloudId: 'cloud-team-1' }),
      makeTeam({ id: 'app-team-2', cloudId: 'cloud-team-2' }),
    ],
    rounds: [
      makeRound({
        id: 'round-reserve',
        round: 8,
        slotIndex: 2,
        stage: 'reserve',
        teamAId: null,
        teamBId: null,
        label: 'Janela reserva / Jogo das Estrelas',
        sessionId: undefined,
      }),
      makeRound({
        id: 'round-final',
        round: 9,
        slotIndex: 2,
        stage: 'final',
        teamAId: null,
        teamBId: null,
        seedA: 1,
        seedB: 2,
        label: 'Grande Final',
        sessionId: undefined,
      }),
      makeRound({
        id: 'round-3rd',
        round: 9,
        slotIndex: 1,
        stage: 'third_place',
        teamAId: 'cloud-team-1',
        teamBId: 'cloud-team-2',
        seedA: 3,
        seedB: 4,
        label: 'Disputa de 3º Lugar',
        sessionId: undefined,
      }),
    ],
    requests: [],
    communities,
    players,
  });

  assert.deepEqual(bundle.championships[0].regulation, regulation);
  assert.deepEqual(
    {
      id: bundle.rounds[0].id,
      stage: bundle.rounds[0].stage,
      slotIndex: bundle.rounds[0].slotIndex,
      teamAId: bundle.rounds[0].teamAId,
      teamBId: bundle.rounds[0].teamBId,
      label: bundle.rounds[0].label,
    },
    {
      id: 'round-reserve',
      stage: 'reserve',
      slotIndex: 2,
      teamAId: null,
      teamBId: null,
      label: 'Janela reserva / Jogo das Estrelas',
    },
  );
  assert.deepEqual(
    {
      id: bundle.rounds[1].id,
      stage: bundle.rounds[1].stage,
      slotIndex: bundle.rounds[1].slotIndex,
      teamAId: bundle.rounds[1].teamAId,
      teamBId: bundle.rounds[1].teamBId,
      seedA: bundle.rounds[1].seedA,
      seedB: bundle.rounds[1].seedB,
      label: bundle.rounds[1].label,
    },
    {
      id: 'round-final',
      stage: 'final',
      slotIndex: 2,
      teamAId: null,
      teamBId: null,
      seedA: 1,
      seedB: 2,
      label: 'Grande Final',
    },
  );
  assert.equal(bundle.rounds[2].teamAId, 'app-team-1');
  assert.equal(bundle.rounds[2].teamBId, 'app-team-2');
  assert.equal(bundle.rounds[2].seedA, 3);
  assert.equal(bundle.rounds[2].seedB, 4);
});
