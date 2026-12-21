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
import { OFFLINE_MESSAGE } from './onlineErrors';
import {
  createChampionshipOnline,
  createRequestOnline,
  decideRequestOnline,
  deleteChampionshipOnline,
  linkRoundToSessionOnline,
  rescheduleRoundOnline,
  respondRequestOnline,
  setRoundSkippedOnline,
  setTeamCourtPositionsOnline,
  type ChampionshipWriteGateway,
} from './championshipWrites';
import type { CreateChampionshipInput } from './championshipUseCases';

const communities = [{ id: 'app-comm-1', cloudId: 'cloud-comm-1' } as Community];
const players = [
  { id: 'app-p1', cloudId: 'cloud-p1' } as Player,
  { id: 'app-p2', cloudId: 'cloud-p2' } as Player,
  { id: 'app-p3', cloudId: 'cloud-p3' } as Player,
  { id: 'app-p4', cloudId: 'cloud-p4' } as Player,
];

const validChampionshipInput: CreateChampionshipInput = {
  communityId: 'app-comm-1',
  name: 'Liga Oficial',
  format: 'round_robin',
  classificationPoints: { win: 3, loss: 0 },
  recurrenceRule: { daysOfWeek: [2], time: '20:00', startDate: '2026-09-01', endDate: null },
  teams: [
    { id: 'local-t1', name: 'Aces', playerIds: ['app-p1', 'app-p2'] },
    { id: 'local-t2', name: 'Bloqueios', playerIds: ['app-p3', 'app-p4'] },
  ],
};

function createFakeGateway(overrides: Partial<ChampionshipWriteGateway> = {}) {
  const calls: string[] = [];
  const teamPayloads: Array<{ team: ChampionshipTeam; championshipCloudId: string }> = [];
  const roundPayloads: Array<{
    round: ChampionshipRound;
    championshipCloudId: string;
    teamACloudId: string;
    teamBCloudId: string;
  }> = [];
  let champPayload: { championship: Championship; ownerId: string } | null = null;
  let teamCounter = 0;
  let roundCounter = 0;

  const gateway: ChampionshipWriteGateway = {
    async upsertChampionship(local, ownerId) {
      calls.push('upsertChampionship');
      champPayload = { championship: local, ownerId };
      return { ...local, cloudId: 'cloud-champ-99', syncStatus: 'synced' };
    },
    async upsertTeam(local, championshipCloudId) {
      teamCounter += 1;
      calls.push(`upsertTeam:${local.id}`);
      teamPayloads.push({ team: local, championshipCloudId });
      return { ...local, cloudId: `cloud-team-${teamCounter}`, syncStatus: 'synced' };
    },
    async upsertRound(local, championshipCloudId, teamACloudId, teamBCloudId) {
      roundCounter += 1;
      calls.push(`upsertRound:${local.round}`);
      roundPayloads.push({ round: local, championshipCloudId, teamACloudId, teamBCloudId });
      return { ...local, cloudId: `cloud-round-${roundCounter}`, syncStatus: 'synced' };
    },
    async softDeleteChampionship(id) {
      calls.push(`softDeleteChampionship:${id}`);
    },
    async rescheduleRound(id, scheduledDate) {
      calls.push(`rescheduleRound:${id}:${scheduledDate}`);
      return {
        id: 'local-r1',
        championshipId: 'cloud-champ-99',
        round: 1,
        teamAId: 'cloud-team-1',
        teamBId: 'cloud-team-2',
        scheduledDate,
        skipped: false,
        cloudId: id,
        syncStatus: 'synced',
      };
    },
    async setRoundSkipped(id, skipped) {
      calls.push(`setRoundSkipped:${id}:${skipped}`);
    },
    async linkRoundToSession(roundId, sessionId) {
      calls.push(`linkRoundToSession:${roundId}:${sessionId}`);
    },
    async setTeamCourtPositions(teamId, courtPositions) {
      calls.push(`setTeamCourtPositions:${teamId}`);
      return {
        id: 'local-t1',
        championshipId: 'cloud-champ-99',
        name: 'Aces',
        playerIds: ['cloud-p1', 'cloud-p2'],
        courtPositions,
        cloudId: teamId,
        syncStatus: 'synced',
      };
    },
    async createRequest(input) {
      calls.push(`createRequest:${input.kind}:${input.championshipCloudId}`);
      return {
        id: 'req-1',
        championshipId: input.championshipCloudId,
        kind: input.kind,
        status: 'pending',
        requestedByPlayerId: 'cloud-p1',
        requestedByTeamId: input.requestedByTeamCloudId,
        roundId: input.roundCloudId,
        proposedDate: input.proposedDate,
        proposedTeamName: input.proposedTeamName,
        createdAt: '2026-08-20T10:00:00.000Z',
        updatedAt: '2026-08-20T10:00:00.000Z',
      } satisfies ChampionshipRequest;
    },
    async respondRequest(requestId, action) {
      calls.push(`respondRequest:${requestId}:${action}`);
      return {
        id: requestId,
        championshipId: 'cloud-champ-99',
        kind: 'reschedule_round',
        status: action === 'accept' ? 'accepted' : 'rejected',
        requestedByPlayerId: 'cloud-p1',
        requestedByTeamId: 'cloud-team-1',
        createdAt: '2026-08-20T10:00:00.000Z',
        updatedAt: '2026-08-21T10:00:00.000Z',
      };
    },
    async decideRequest(requestId, action) {
      calls.push(`decideRequest:${requestId}:${action}`);
      return {
        id: requestId,
        championshipId: 'cloud-champ-99',
        kind: 'reschedule_round',
        status: action === 'approve' ? 'approved' : 'rejected',
        requestedByPlayerId: 'cloud-p1',
        requestedByTeamId: 'cloud-team-1',
        createdAt: '2026-08-20T10:00:00.000Z',
        updatedAt: '2026-08-22T10:00:00.000Z',
      };
    },
    ...overrides,
  };

  return {
    gateway,
    calls,
    getChampPayload: () => champPayload,
    teamPayloads,
    roundPayloads,
  };
}

test('createChampionshipOnline persists championship -> teams -> rounds in strict order with cloud UUIDs and returns canonical app IDs', async () => {
  const fake = createFakeGateway();

  const result = await createChampionshipOnline(
    {
      ownerId: 'owner-1',
      championshipInput: validChampionshipInput,
      teamCaptains: { 'local-t1': 'app-p1', 'local-t2': 'app-p3' },
      communities,
      players,
    },
    { gateway: fake.gateway, isOnline: () => true },
  );

  assert.equal(result.ok, true);
  if (!result.ok) return;

  assert.deepEqual(fake.calls, [
    'upsertChampionship',
    'upsertTeam:local-t1',
    'upsertTeam:local-t2',
    'upsertRound:1',
  ]);

  assert.equal(fake.getChampPayload()?.ownerId, 'owner-1');
  assert.equal(fake.getChampPayload()?.championship.communityId, 'cloud-comm-1');

  assert.equal(fake.teamPayloads[0].championshipCloudId, 'cloud-champ-99');
  assert.deepEqual(fake.teamPayloads[0].team.playerIds, ['cloud-p1', 'cloud-p2']);
  assert.equal(fake.teamPayloads[0].team.captainPlayerId, 'cloud-p1');
  assert.deepEqual(fake.teamPayloads[1].team.playerIds, ['cloud-p3', 'cloud-p4']);
  assert.equal(fake.teamPayloads[1].team.captainPlayerId, 'cloud-p3');

  assert.equal(fake.roundPayloads[0].championshipCloudId, 'cloud-champ-99');
  assert.equal(fake.roundPayloads[0].teamACloudId, 'cloud-team-1');
  assert.equal(fake.roundPayloads[0].teamBCloudId, 'cloud-team-2');

  assert.equal(result.value.championship.cloudId, 'cloud-champ-99');
  assert.equal(result.value.championship.communityId, 'app-comm-1');
  assert.equal(result.value.championship.syncStatus, 'synced');

  assert.equal(result.value.teams[0].cloudId, 'cloud-team-1');
  assert.equal(result.value.teams[0].championshipId, result.value.championship.id);
  assert.deepEqual(result.value.teams[0].playerIds, ['app-p1', 'app-p2']);
  assert.equal(result.value.teams[0].captainPlayerId, 'app-p1');
  assert.equal(result.value.teams[0].syncStatus, 'synced');

  assert.equal(result.value.rounds[0].cloudId, 'cloud-round-1');
  assert.equal(result.value.rounds[0].championshipId, result.value.championship.id);
  assert.equal(result.value.rounds[0].teamAId, 'local-t1');
  assert.equal(result.value.rounds[0].teamBId, 'local-t2');
  assert.equal(result.value.rounds[0].syncStatus, 'synced');
});

test('createChampionshipOnline validates teams, community cloudId and player cloudIds before calling gateway', async () => {
  const fake = createFakeGateway();

  const tooFewTeams = await createChampionshipOnline(
    {
      ownerId: 'owner-1',
      championshipInput: {
        ...validChampionshipInput,
        teams: [{ id: 'local-t1', name: 'Solo', playerIds: ['app-p1'] }],
      },
      communities,
      players,
    },
    { gateway: fake.gateway, isOnline: () => true },
  );
  assert.equal(tooFewTeams.ok, false);
  if (!tooFewTeams.ok) {
    assert.equal(tooFewTeams.error.kind, 'product');
    if (tooFewTeams.error.kind === 'product') {
      assert.equal(tooFewTeams.error.code, 'invalid_input');
    }
  }

  const missingCommunity = await createChampionshipOnline(
    {
      ownerId: 'owner-1',
      championshipInput: validChampionshipInput,
      communities: [{ id: 'app-comm-1' } as Community],
      players,
    },
    { gateway: fake.gateway, isOnline: () => true },
  );
  assert.equal(missingCommunity.ok, false);
  if (!missingCommunity.ok) {
    assert.equal(missingCommunity.error.kind, 'product');
    if (missingCommunity.error.kind === 'product') {
      assert.equal(missingCommunity.error.code, 'cloud_unavailable');
    }
  }

  const missingPlayerCloudId = await createChampionshipOnline(
    {
      ownerId: 'owner-1',
      championshipInput: validChampionshipInput,
      communities,
      players: [{ id: 'app-p1' } as Player, ...players.slice(1)],
    },
    { gateway: fake.gateway, isOnline: () => true },
  );
  assert.equal(missingPlayerCloudId.ok, false);
  if (!missingPlayerCloudId.ok) {
    assert.equal(missingPlayerCloudId.error.kind, 'product');
    if (missingPlayerCloudId.error.kind === 'product') {
      assert.equal(missingPlayerCloudId.error.code, 'cloud_unavailable');
    }
  }

  const missingCaptainCloudId = await createChampionshipOnline(
    {
      ownerId: 'owner-1',
      championshipInput: validChampionshipInput,
      teamCaptains: { 'local-t1': 'missing-captain' },
      communities,
      players,
    },
    { gateway: fake.gateway, isOnline: () => true },
  );
  assert.equal(missingCaptainCloudId.ok, false);
  if (!missingCaptainCloudId.ok) {
    assert.equal(missingCaptainCloudId.error.kind, 'product');
    if (missingCaptainCloudId.error.kind === 'product') {
      assert.equal(missingCaptainCloudId.error.code, 'cloud_unavailable');
    }
  }

  assert.equal(fake.calls.length, 0);
});

test('all online write functions return offlineError(OFFLINE_MESSAGE) when offline without touching gateway', async () => {
  const fake = createFakeGateway();
  const deps = { gateway: fake.gateway, isOnline: () => false };

  const results = await Promise.all([
    createChampionshipOnline(
      {
        ownerId: 'owner-1',
        championshipInput: validChampionshipInput,
        communities,
        players,
      },
      deps,
    ),
    deleteChampionshipOnline('cloud-c1', deps),
    rescheduleRoundOnline('cloud-r1', '2026-09-10T20:00:00.000Z', deps),
    setRoundSkippedOnline('cloud-r1', true, deps),
    linkRoundToSessionOnline('cloud-r1', 'cloud-s1', deps),
    setTeamCourtPositionsOnline('cloud-t1', { 'cloud-p1': 1 }, deps),
    createRequestOnline(
      {
        championshipCloudId: 'cloud-c1',
        kind: 'rename_team',
        requestedByTeamCloudId: 'cloud-t1',
        proposedTeamName: 'Novo',
      },
      deps,
    ),
    respondRequestOnline('req-1', 'accept', deps),
    decideRequestOnline('req-1', 'approve', deps),
  ]);

  assert.equal(fake.calls.length, 0);
  for (const res of results) {
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.error.kind, 'offline_unavailable');
      assert.equal(res.error.message, OFFLINE_MESSAGE);
    }
  }
});

test('online write wrappers delegate to gateway and return appOk', async () => {
  const fake = createFakeGateway();
  const deps = { gateway: fake.gateway, isOnline: () => true };

  const del = await deleteChampionshipOnline('cloud-c1', deps);
  const resched = await rescheduleRoundOnline('cloud-r1', '2026-09-10T20:00:00.000Z', deps);
  const skip = await setRoundSkippedOnline('cloud-r1', true, deps);
  const link = await linkRoundToSessionOnline('cloud-r1', 'cloud-s1', deps);
  const court = await setTeamCourtPositionsOnline('cloud-t1', { 'cloud-p1': 2 }, deps);
  const req = await createRequestOnline(
    {
      championshipCloudId: 'cloud-c1',
      kind: 'reschedule_round',
      requestedByTeamCloudId: 'cloud-t1',
      roundCloudId: 'cloud-r1',
      proposedDate: '2026-09-12T20:00:00.000Z',
    },
    deps,
  );
  const resp = await respondRequestOnline('req-1', 'accept', deps);
  const dec = await decideRequestOnline('req-1', 'approve', deps);

  assert.equal(del.ok, true);
  assert.equal(resched.ok, true);
  if (resched.ok) assert.equal(resched.value.scheduledDate, '2026-09-10T20:00:00.000Z');
  assert.equal(skip.ok, true);
  assert.equal(link.ok, true);
  assert.equal(court.ok, true);
  if (court.ok) assert.deepEqual(court.value.courtPositions, { 'cloud-p1': 2 });
  assert.equal(req.ok, true);
  if (req.ok) assert.equal(req.value.status, 'pending');
  assert.equal(resp.ok, true);
  if (resp.ok) assert.equal(resp.value.status, 'accepted');
  assert.equal(dec.ok, true);
  if (dec.ok) assert.equal(dec.value.status, 'approved');

  assert.deepEqual(fake.calls, [
    'softDeleteChampionship:cloud-c1',
    'rescheduleRound:cloud-r1:2026-09-10T20:00:00.000Z',
    'setRoundSkipped:cloud-r1:true',
    'linkRoundToSession:cloud-r1:cloud-s1',
    'setTeamCourtPositions:cloud-t1',
    'createRequest:reschedule_round:cloud-c1',
    'respondRequest:req-1:accept',
    'decideRequest:req-1:approve',
  ]);
});

test('42501 permission errors and network failures propagate via toOnlineError', async () => {
  const permFake = createFakeGateway({
    async upsertChampionship() {
      throw { code: '42501', message: 'permission denied' };
    },
    async linkRoundToSession() {
      throw { code: '42501', message: 'forbidden round link' };
    },
    async createRequest() {
      throw new TypeError('Failed to fetch');
    },
    async decideRequest() {
      throw new Error('database busy');
    },
  });
  const deps = { gateway: permFake.gateway, isOnline: () => true };

  const champErr = await createChampionshipOnline(
    {
      ownerId: 'owner-1',
      championshipInput: validChampionshipInput,
      communities,
      players,
    },
    deps,
  );
  assert.equal(champErr.ok, false);
  if (!champErr.ok) {
    assert.equal(champErr.error.kind, 'authorization');
    assert.equal(champErr.error.message, 'permission denied');
  }
  assert.deepEqual(permFake.calls, []);

  const linkErr = await linkRoundToSessionOnline('r1', 's1', deps);
  assert.equal(linkErr.ok, false);
  if (!linkErr.ok) {
    assert.equal(linkErr.error.kind, 'authorization');
    assert.equal(linkErr.error.message, 'forbidden round link');
  }

  const netErr = await createRequestOnline(
    {
      championshipCloudId: 'c1',
      kind: 'rename_team',
      requestedByTeamCloudId: 't1',
      proposedTeamName: 'Nova',
    },
    deps,
  );
  assert.equal(netErr.ok, false);
  if (!netErr.ok) {
    assert.equal(netErr.error.kind, 'offline_unavailable');
    assert.equal(netErr.error.message, OFFLINE_MESSAGE);
  }

  const unexpectedErr = await decideRequestOnline('req-1', 'reject', deps);
  assert.equal(unexpectedErr.ok, false);
  if (!unexpectedErr.ok) {
    assert.equal(unexpectedErr.error.kind, 'unexpected');
    assert.equal(unexpectedErr.error.message, 'database busy');
  }
});

test('createChampionshipOnline rolls back via softDeleteChampionship when upsertTeam throws and never calls upsertRound', async () => {
  const fake = createFakeGateway({
    async upsertTeam() {
      throw { code: '42501', message: 'cannot create team' };
    },
  });

  const result = await createChampionshipOnline(
    {
      ownerId: 'owner-1',
      championshipInput: validChampionshipInput,
      communities,
      players,
    },
    { gateway: fake.gateway, isOnline: () => true },
  );

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.kind, 'authorization');
    assert.equal(result.error.message, 'cannot create team');
  }
  assert.deepEqual(fake.calls, ['upsertChampionship', 'softDeleteChampionship:cloud-champ-99']);
});

test('createChampionshipOnline rolls back via softDeleteChampionship when upsertRound throws and never masks original error if cleanup fails', async () => {
  const calls: string[] = [];
  const fake = createFakeGateway({
    async upsertRound() {
      calls.push('upsertRound:throw');
      throw { code: '42501', message: 'cannot create round' };
    },
    async softDeleteChampionship(id) {
      calls.push(`softDeleteChampionship:${id}`);
      throw new Error('cleanup failed');
    },
  });

  const result = await createChampionshipOnline(
    {
      ownerId: 'owner-1',
      championshipInput: validChampionshipInput,
      communities,
      players,
    },
    { gateway: fake.gateway, isOnline: () => true },
  );

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.kind, 'authorization');
    assert.equal(result.error.message, 'cannot create round');
  }
  assert.deepEqual(calls, ['upsertRound:throw', 'softDeleteChampionship:cloud-champ-99']);
});
