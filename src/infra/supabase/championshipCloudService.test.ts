import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type {
  Championship,
  ChampionshipRequest,
  ChampionshipRound,
  ChampionshipTeam,
} from '../../types';
import {
  createChampionshipCloudService,
  mapChampionshipRoundToDb,
  mapChampionshipTeamToDb,
  mapChampionshipToDb,
  mapDbToChampionship,
  mapDbToChampionshipRequest,
  mapDbToChampionshipRound,
  mapDbToChampionshipTeam,
} from './championshipCloudService';

const championship: Championship = {
  id: 'local-champ-1',
  communityId: 'community-1',
  name: 'Liga de Terça',
  format: 'double_round_robin',
  classificationPoints: { win: 3, loss: 0, walkoverWin: 3, walkoverLoss: 0 },
  recurrenceRule: {
    daysOfWeek: [2],
    time: '20:00',
    startDate: '2026-08-04',
    endDate: '2026-12-15',
  },
  createdAt: '2026-07-26T12:00:00.000Z',
  updatedAt: '2026-07-26T12:00:00.000Z',
};

const championshipTeam: ChampionshipTeam = {
  id: 'local-team-1',
  championshipId: 'local-champ-1',
  name: 'Time A',
  playerIds: ['player-1', 'player-2'],
  updatedAt: '2026-07-26T12:00:00.000Z',
};

const championshipRound: ChampionshipRound = {
  id: 'local-round-1',
  championshipId: 'local-champ-1',
  round: 1,
  teamAId: 'local-team-1',
  teamBId: 'local-team-2',
  scheduledDate: '2026-08-04T20:00',
  skipped: false,
  updatedAt: '2026-07-26T12:00:00.000Z',
};

test('mapChampionshipToDb maps every recurrence and classification field to snake_case', () => {
  const db = mapChampionshipToDb(championship, 'owner-1');

  assert.equal(db.owner_id, 'owner-1');
  assert.equal(db.community_id, 'community-1');
  assert.equal(db.name, 'Liga de Terça');
  assert.equal(db.format, 'double_round_robin');
  assert.deepEqual(db.classification_points, championship.classificationPoints);
  assert.deepEqual(db.recurrence_days_of_week, [2]);
  assert.equal(db.recurrence_time, '20:00');
  assert.equal(db.recurrence_start_date, '2026-08-04');
  assert.equal(db.recurrence_end_date, '2026-12-15');
  assert.equal(db.local_id, 'local-champ-1');
  assert.equal(db.deleted_at, null);
  assert.equal(db.created_at, championship.createdAt);
  assert.equal(db.updated_at, championship.updatedAt);
});

test('mapChampionshipToDb omits id when there is no cloudId yet (insert path)', () => {
  const db = mapChampionshipToDb(championship, 'owner-1');
  assert.equal(db.id, undefined);
});

test('mapChampionshipToDb uses cloudId as id when present (update path)', () => {
  const db = mapChampionshipToDb({ ...championship, cloudId: 'cloud-champ-1' }, 'owner-1');
  assert.equal(db.id, 'cloud-champ-1');
});

test('mapDbToChampionship round-trips the recurrence rule and classification points', () => {
  const db = mapChampionshipToDb(championship, 'owner-1');
  db.id = 'cloud-champ-1';

  const mapped = mapDbToChampionship(db);

  assert.equal(mapped.id, 'local-champ-1');
  assert.equal(mapped.communityId, 'community-1');
  assert.equal(mapped.name, championship.name);
  assert.equal(mapped.format, championship.format);
  assert.deepEqual(mapped.classificationPoints, championship.classificationPoints);
  assert.deepEqual(mapped.recurrenceRule, championship.recurrenceRule);
  assert.equal(mapped.cloudId, 'cloud-champ-1');
  assert.equal(mapped.syncStatus, 'synced');
  assert.equal(mapped.createdAt, championship.createdAt);
  assert.equal(mapped.updatedAt, championship.updatedAt);
});

test('mapDbToChampionship defaults endDate to null when the db column is null', () => {
  const db = mapChampionshipToDb(
    { ...championship, recurrenceRule: { ...championship.recurrenceRule, endDate: null } },
    'owner-1',
  );
  const mapped = mapDbToChampionship(db);
  assert.equal(mapped.recurrenceRule.endDate, null);
});

test('mapChampionshipTeamToDb maps playerIds and the championship_id foreign key', () => {
  const db = mapChampionshipTeamToDb(championshipTeam, 'cloud-champ-1');

  assert.equal(db.championship_id, 'cloud-champ-1');
  assert.equal(db.name, 'Time A');
  assert.deepEqual(db.player_ids, ['player-1', 'player-2']);
  assert.equal(db.local_id, 'local-team-1');
  assert.equal(db.id, undefined);
});

test('mapDbToChampionshipTeam round-trips a championship team', () => {
  const db = mapChampionshipTeamToDb(championshipTeam, 'cloud-champ-1');
  db.id = 'cloud-team-1';

  const mapped = mapDbToChampionshipTeam(db);

  assert.equal(mapped.id, 'local-team-1');
  assert.equal(mapped.championshipId, 'cloud-champ-1');
  assert.equal(mapped.name, 'Time A');
  assert.deepEqual(mapped.playerIds, ['player-1', 'player-2']);
  assert.equal(mapped.cloudId, 'cloud-team-1');
  assert.equal(mapped.syncStatus, 'synced');
});

test('mapChampionshipRoundToDb maps round, team foreign keys, and scheduling fields', () => {
  const db = mapChampionshipRoundToDb(
    championshipRound,
    'cloud-champ-1',
    'cloud-team-a',
    'cloud-team-b',
  );

  assert.equal(db.championship_id, 'cloud-champ-1');
  assert.equal(db.round, 1);
  assert.equal(db.team_a_id, 'cloud-team-a');
  assert.equal(db.team_b_id, 'cloud-team-b');
  assert.equal(db.scheduled_date, new Date(championshipRound.scheduledDate).toISOString());
  assert.equal(db.skipped, false);
  assert.equal(db.session_id, null);
  assert.equal(db.local_id, 'local-round-1');
  assert.equal(db.id, undefined);
});

test('mapChampionshipRoundToDb leaves the primary key to the (championship_id, local_id) conflict target', () => {
  const db = mapChampionshipRoundToDb(
    { ...championshipRound, cloudId: 'cloud-round-of-another-championship' },
    'cloud-champ-1',
    'cloud-team-a',
    'cloud-team-b',
  );

  assert.equal('id' in db, false);
  assert.equal(db.championship_id, 'cloud-champ-1');
  assert.equal(db.local_id, 'local-round-1');
});

test('mapChampionshipRoundToDb carries a materialized sessionId through', () => {
  const db = mapChampionshipRoundToDb(
    { ...championshipRound, sessionId: 'session-1' },
    'cloud-champ-1',
    'cloud-team-a',
    'cloud-team-b',
  );
  assert.equal(db.session_id, 'session-1');
});

test('mapDbToChampionshipRound round-trips a championship round', () => {
  const db = mapChampionshipRoundToDb(
    championshipRound,
    'cloud-champ-1',
    'cloud-team-a',
    'cloud-team-b',
  );
  db.id = 'cloud-round-1';

  const mapped = mapDbToChampionshipRound(db);

  assert.equal(mapped.id, 'local-round-1');
  assert.equal(mapped.championshipId, 'cloud-champ-1');
  assert.equal(mapped.round, 1);
  assert.equal(mapped.teamAId, 'cloud-team-a');
  assert.equal(mapped.teamBId, 'cloud-team-b');
  assert.equal(mapped.scheduledDate, new Date(championshipRound.scheduledDate).toISOString());
  assert.equal(mapped.skipped, false);
  assert.equal(mapped.sessionId, undefined);
  assert.equal(mapped.cloudId, 'cloud-round-1');
  assert.equal(mapped.syncStatus, 'synced');
});

test('championship cloud service calls supabase against the expected tables and conflict targets', () => {
  const source = readFileSync(new URL('./championshipCloudService.ts', import.meta.url), 'utf8');

  assert.match(source, /\.from\('championships'\)/);
  assert.match(source, /\.from\('championship_teams'\)/);
  assert.match(source, /\.from\('championship_rounds'\)/);
  assert.match(source, /\.from\('championship_requests'\)/);
  assert.match(source, /onConflict:\s*'id'/);
  assert.match(source, /onConflict:\s*'championship_id,local_id'/);
  assert.match(source, /\.eq\('championship_id', championshipCloudId\)/);
  assert.doesNotMatch(source, /linkRoundToSession[\s\S]*?\.from\('championship_rounds'\)\.update/);
});

type QueryCall = {
  table: string;
  op: 'select' | 'update';
  patch?: Record<string, unknown>;
  filters: Array<{ method: string; args: unknown[] }>;
};

type RpcCall = {
  fn: string;
  params: Record<string, unknown>;
};

function createFakeClient(options?: {
  queryData?: Record<string, unknown[]>;
  queryErrors?: Record<string, Error | null>;
  rpcData?: Record<string, unknown>;
  rpcErrors?: Record<string, Error | null>;
}) {
  const queryCalls: QueryCall[] = [];
  const rpcCalls: RpcCall[] = [];

  const client = {
    from(table: string) {
      const entry: QueryCall = { table, op: 'select', filters: [] };
      queryCalls.push(entry);

      const resolveQuery = () =>
        Promise.resolve({
          data: options?.queryData?.[table] ?? [],
          error: options?.queryErrors?.[table] ?? null,
        });

      const chain: Record<string, unknown> = {
        select() {
          entry.op = 'select';
          return chain;
        },
        update(patch: Record<string, unknown>) {
          entry.op = 'update';
          entry.patch = patch;
          return chain;
        },
        eq(col: string, val: unknown) {
          entry.filters.push({ method: 'eq', args: [col, val] });
          return chain;
        },
        in(col: string, val: unknown[]) {
          entry.filters.push({ method: 'in', args: [col, val] });
          return chain;
        },
        is(col: string, val: unknown) {
          entry.filters.push({ method: 'is', args: [col, val] });
          return chain;
        },
        then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
          return resolveQuery().then(onFulfilled, onRejected);
        },
      };

      return chain;
    },
    async rpc(fn: string, params: Record<string, unknown>) {
      rpcCalls.push({ fn, params });
      return {
        data: options?.rpcData?.[fn] ?? null,
        error: options?.rpcErrors?.[fn] ?? null,
      };
    },
  };

  return { client, queryCalls, rpcCalls };
}

test('mapChampionshipTeamToDb and mapDbToChampionshipTeam round-trip captainPlayerId and courtPositions', () => {
  const teamWithGovernance: ChampionshipTeam = {
    ...championshipTeam,
    captainPlayerId: 'player-1',
    courtPositions: { 'player-1': 1, 'player-2': 'reserva' },
  };

  const db = mapChampionshipTeamToDb(teamWithGovernance, 'cloud-champ-1');
  assert.equal(db.captain_player_id, 'player-1');
  assert.deepEqual(db.court_positions, { 'player-1': 1, 'player-2': 'reserva' });

  db.id = 'cloud-team-1';
  const mapped = mapDbToChampionshipTeam(db);
  assert.equal(mapped.captainPlayerId, 'player-1');
  assert.deepEqual(mapped.courtPositions, { 'player-1': 1, 'player-2': 'reserva' });

  const dbEmpty = mapChampionshipTeamToDb(championshipTeam, 'cloud-champ-1');
  assert.equal(dbEmpty.captain_player_id, null);
  assert.deepEqual(dbEmpty.court_positions, {});

  dbEmpty.id = 'cloud-team-1';
  const mappedEmpty = mapDbToChampionshipTeam(dbEmpty);
  assert.equal(mappedEmpty.captainPlayerId, undefined);
  assert.equal(mappedEmpty.courtPositions, undefined);
});

test('mapDbToChampionshipRequest maps all request fields cleanly', () => {
  const db = {
    id: 'req-1',
    championship_id: 'champ-1',
    kind: 'reschedule_round',
    status: 'accepted',
    requested_by_player_id: 'player-1',
    requested_by_user_id: 'user-1',
    requested_by_team_id: 'team-1',
    round_id: 'round-1',
    proposed_date: '2026-09-01T20:00:00.000Z',
    accepted_by_captain_id: 'player-2',
    proposed_team_name: null,
    approved_by_user_id: 'admin-1',
    created_at: '2026-08-20T10:00:00.000Z',
    updated_at: '2026-08-21T10:00:00.000Z',
  };

  const mapped: ChampionshipRequest = mapDbToChampionshipRequest(db);
  assert.deepEqual(mapped, {
    id: 'req-1',
    championshipId: 'champ-1',
    kind: 'reschedule_round',
    status: 'accepted',
    requestedByPlayerId: 'player-1',
    requestedByTeamId: 'team-1',
    roundId: 'round-1',
    proposedDate: '2026-09-01T20:00:00.000Z',
    acceptedByCaptainId: 'player-2',
    proposedTeamName: undefined,
    approvedByAdminId: 'admin-1',
    createdAt: '2026-08-20T10:00:00.000Z',
    updatedAt: '2026-08-21T10:00:00.000Z',
  });

  const renameMapped = mapDbToChampionshipRequest({
    id: 'req-2',
    championship_id: 'champ-1',
    kind: 'rename_team',
    status: 'pending',
    requested_by_player_id: null,
    requested_by_user_id: 'user-admin',
    requested_by_team_id: 'team-1',
    round_id: null,
    proposed_date: null,
    accepted_by_captain_id: null,
    proposed_team_name: 'Novo Nome',
    approved_by_user_id: null,
    created_at: '2026-08-20T10:00:00.000Z',
    updated_at: '2026-08-20T10:00:00.000Z',
  });
  assert.equal(renameMapped.requestedByPlayerId, 'user-admin');
  assert.equal(renameMapped.proposedTeamName, 'Novo Nome');
  assert.equal(renameMapped.roundId, undefined);
  assert.equal(renameMapped.proposedDate, undefined);
  assert.equal(renameMapped.acceptedByCaptainId, undefined);
  assert.equal(renameMapped.approvedByAdminId, undefined);
});

test('fetchAllTeams, fetchAllRounds and fetchAllRequests return [] without querying when ids are empty', async () => {
  const { client, queryCalls } = createFakeClient();
  const service = createChampionshipCloudService(client as never);

  assert.deepEqual(await service.fetchAllTeams([]), []);
  assert.deepEqual(await service.fetchAllRounds([]), []);
  assert.deepEqual(await service.fetchAllRequests([]), []);
  assert.equal(queryCalls.length, 0);
});

test('batch reads query active rows with expected filters and map results', async () => {
  const { client, queryCalls } = createFakeClient({
    queryData: {
      championships: [
        {
          ...mapChampionshipToDb(championship, 'owner-1'),
          id: 'cloud-champ-1',
        },
      ],
      championship_teams: [
        {
          ...mapChampionshipTeamToDb(championshipTeam, 'cloud-champ-1'),
          id: 'cloud-team-1',
          captain_player_id: 'player-1',
          court_positions: { 'player-1': 1 },
        },
      ],
      championship_rounds: [
        {
          ...mapChampionshipRoundToDb(championshipRound, 'cloud-champ-1', 't-a', 't-b'),
          id: 'cloud-round-1',
        },
      ],
      championship_requests: [
        {
          id: 'req-1',
          championship_id: 'cloud-champ-1',
          kind: 'rename_team',
          status: 'pending',
          requested_by_player_id: 'player-1',
          requested_by_team_id: 'cloud-team-1',
          proposed_team_name: 'Novos Aces',
          created_at: '2026-08-20T10:00:00.000Z',
          updated_at: '2026-08-20T10:00:00.000Z',
        },
      ],
    },
  });
  const service = createChampionshipCloudService(client as never);

  const champs = await service.fetchAllActive();
  const teams = await service.fetchAllTeams(['cloud-champ-1']);
  const rounds = await service.fetchAllRounds(['cloud-champ-1']);
  const requests = await service.fetchAllRequests(['cloud-champ-1']);

  assert.equal(champs.length, 1);
  assert.equal(champs[0].cloudId, 'cloud-champ-1');
  assert.equal(teams.length, 1);
  assert.equal(teams[0].captainPlayerId, 'player-1');
  assert.deepEqual(teams[0].courtPositions, { 'player-1': 1 });
  assert.equal(rounds.length, 1);
  assert.equal(rounds[0].cloudId, 'cloud-round-1');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].proposedTeamName, 'Novos Aces');

  assert.deepEqual(queryCalls[0].filters, [{ method: 'is', args: ['deleted_at', null] }]);
  assert.deepEqual(queryCalls[1].filters, [
    { method: 'in', args: ['championship_id', ['cloud-champ-1']] },
    { method: 'is', args: ['deleted_at', null] },
  ]);
  assert.deepEqual(queryCalls[2].filters, [
    { method: 'in', args: ['championship_id', ['cloud-champ-1']] },
    { method: 'is', args: ['deleted_at', null] },
  ]);
  assert.deepEqual(queryCalls[3].filters, [
    { method: 'in', args: ['championship_id', ['cloud-champ-1']] },
  ]);
});

test('softDeleteChampionship marks deleted_at across championships, teams and rounds', async () => {
  const { client, queryCalls } = createFakeClient();
  const service = createChampionshipCloudService(client as never);

  await service.softDeleteChampionship('cloud-champ-1');

  assert.equal(queryCalls.length, 3);
  assert.equal(queryCalls[0].table, 'championships');
  assert.equal(queryCalls[0].op, 'update');
  assert.equal(typeof queryCalls[0].patch?.deleted_at, 'string');
  assert.deepEqual(queryCalls[0].filters, [{ method: 'eq', args: ['id', 'cloud-champ-1'] }]);

  assert.equal(queryCalls[1].table, 'championship_teams');
  assert.equal(queryCalls[1].op, 'update');
  assert.equal(typeof queryCalls[1].patch?.deleted_at, 'string');
  assert.deepEqual(queryCalls[1].filters, [
    { method: 'eq', args: ['championship_id', 'cloud-champ-1'] },
  ]);

  assert.equal(queryCalls[2].table, 'championship_rounds');
  assert.equal(queryCalls[2].op, 'update');
  assert.equal(typeof queryCalls[2].patch?.deleted_at, 'string');
  assert.deepEqual(queryCalls[2].filters, [
    { method: 'eq', args: ['championship_id', 'cloud-champ-1'] },
  ]);
});

test('setRoundSkipped updates skipped and updated_at on championship_rounds', async () => {
  const { client, queryCalls } = createFakeClient();
  const service = createChampionshipCloudService(client as never);

  await service.setRoundSkipped('cloud-round-1', true);

  assert.equal(queryCalls.length, 1);
  assert.equal(queryCalls[0].table, 'championship_rounds');
  assert.equal(queryCalls[0].op, 'update');
  assert.equal(queryCalls[0].patch?.skipped, true);
  assert.equal(typeof queryCalls[0].patch?.updated_at, 'string');
  assert.deepEqual(queryCalls[0].filters, [{ method: 'eq', args: ['id', 'cloud-round-1'] }]);
});

test('RPC wrappers pass exact SQL parameter names and map returned rows', async () => {
  const roundRow = {
    ...mapChampionshipRoundToDb(championshipRound, 'cloud-champ-1', 't-a', 't-b'),
    id: 'cloud-round-1',
    session_id: 'cloud-session-1',
    scheduled_date: '2026-09-10T20:00:00.000Z',
  };
  const teamRow = {
    ...mapChampionshipTeamToDb(championshipTeam, 'cloud-champ-1'),
    id: 'cloud-team-1',
    captain_player_id: 'player-1',
    court_positions: { 'player-1': 4 },
  };
  const reqRow = {
    id: 'req-1',
    championship_id: 'cloud-champ-1',
    kind: 'reschedule_round',
    status: 'pending',
    requested_by_player_id: 'player-1',
    requested_by_team_id: 'cloud-team-1',
    round_id: 'cloud-round-1',
    proposed_date: '2026-09-15T20:00:00.000Z',
    created_at: '2026-08-20T10:00:00.000Z',
    updated_at: '2026-08-20T10:00:00.000Z',
  };

  const { client, queryCalls, rpcCalls } = createFakeClient({
    rpcData: {
      link_championship_round_to_session: roundRow,
      reschedule_championship_round: roundRow,
      set_championship_team_court_positions: teamRow,
      create_championship_request: reqRow,
      respond_championship_request: {
        ...reqRow,
        status: 'accepted',
        accepted_by_captain_id: 'p-2',
      },
      decide_championship_request: { ...reqRow, status: 'approved', approved_by_user_id: 'adm-1' },
    },
  });
  const service = createChampionshipCloudService(client as never);

  await service.linkRoundToSession('cloud-round-1', 'cloud-session-1');
  const rescheduled = await service.rescheduleRound('cloud-round-1', '2026-09-10T20:00:00.000Z');
  const teamWithCourt = await service.setTeamCourtPositions('cloud-team-1', { 'player-1': 4 });
  const created = await service.createRequest({
    championshipCloudId: 'cloud-champ-1',
    kind: 'reschedule_round',
    requestedByTeamCloudId: 'cloud-team-1',
    roundCloudId: 'cloud-round-1',
    proposedDate: '2026-09-15T20:00:00.000Z',
  });
  const responded = await service.respondRequest('req-1', 'accept');
  const decided = await service.decideRequest('req-1', 'approve');

  assert.equal(queryCalls.length, 0);
  assert.deepEqual(rpcCalls, [
    {
      fn: 'link_championship_round_to_session',
      params: { p_round_id: 'cloud-round-1', p_session_id: 'cloud-session-1' },
    },
    {
      fn: 'reschedule_championship_round',
      params: {
        p_round_id: 'cloud-round-1',
        p_scheduled_date: '2026-09-10T20:00:00.000Z',
      },
    },
    {
      fn: 'set_championship_team_court_positions',
      params: { p_team_id: 'cloud-team-1', p_court_positions: { 'player-1': 4 } },
    },
    {
      fn: 'create_championship_request',
      params: {
        p_championship_id: 'cloud-champ-1',
        p_kind: 'reschedule_round',
        p_requested_by_team_id: 'cloud-team-1',
        p_round_id: 'cloud-round-1',
        p_proposed_date: '2026-09-15T20:00:00.000Z',
        p_proposed_team_name: null,
      },
    },
    {
      fn: 'respond_championship_request',
      params: { p_request_id: 'req-1', p_action: 'accept' },
    },
    {
      fn: 'decide_championship_request',
      params: { p_request_id: 'req-1', p_action: 'approve' },
    },
  ]);

  assert.equal(rescheduled.scheduledDate, '2026-09-10T20:00:00.000Z');
  assert.deepEqual(teamWithCourt.courtPositions, { 'player-1': 4 });
  assert.equal(created.id, 'req-1');
  assert.equal(responded.status, 'accepted');
  assert.equal(responded.acceptedByCaptainId, 'p-2');
  assert.equal(decided.status, 'approved');
  assert.equal(decided.approvedByAdminId, 'adm-1');
});

test('all 6 RPC wrappers throw when Supabase returns an error', async () => {
  const err = new Error('RPC failed');
  const { client } = createFakeClient({
    rpcErrors: {
      link_championship_round_to_session: err,
      reschedule_championship_round: err,
      set_championship_team_court_positions: err,
      create_championship_request: err,
      respond_championship_request: err,
      decide_championship_request: err,
    },
  });
  const service = createChampionshipCloudService(client as never);

  await assert.rejects(() => service.linkRoundToSession('r1', 's1'), /RPC failed/);
  await assert.rejects(
    () => service.rescheduleRound('r1', '2026-09-10T20:00:00.000Z'),
    /RPC failed/,
  );
  await assert.rejects(() => service.setTeamCourtPositions('t1', { p1: 1 }), /RPC failed/);
  await assert.rejects(
    () =>
      service.createRequest({
        championshipCloudId: 'c1',
        kind: 'rename_team',
        requestedByTeamCloudId: 't1',
        proposedTeamName: 'Novo',
      }),
    /RPC failed/,
  );
  await assert.rejects(() => service.respondRequest('req-1', 'reject'), /RPC failed/);
  await assert.rejects(() => service.decideRequest('req-1', 'reject'), /RPC failed/);
});

test('createRequest sends null defaults for rename_team optional params and query errors propagate', async () => {
  const { client, rpcCalls } = createFakeClient({
    rpcData: {
      create_championship_request: {
        id: 'req-rename',
        championship_id: 'c1',
        kind: 'rename_team',
        status: 'pending',
        requested_by_player_id: 'p1',
        requested_by_team_id: 't1',
        proposed_team_name: 'Aces',
        created_at: '2026-08-20T10:00:00.000Z',
        updated_at: '2026-08-20T10:00:00.000Z',
      },
    },
  });
  const service = createChampionshipCloudService(client as never);
  const created = await service.createRequest({
    championshipCloudId: 'c1',
    kind: 'rename_team',
    requestedByTeamCloudId: 't1',
    proposedTeamName: 'Aces',
  });

  assert.equal(created.proposedTeamName, 'Aces');
  assert.deepEqual(rpcCalls[0], {
    fn: 'create_championship_request',
    params: {
      p_championship_id: 'c1',
      p_kind: 'rename_team',
      p_requested_by_team_id: 't1',
      p_round_id: null,
      p_proposed_date: null,
      p_proposed_team_name: 'Aces',
    },
  });

  const dbErr = new Error('DB query failed');
  const failing = createChampionshipCloudService(
    createFakeClient({
      queryErrors: {
        championships: dbErr,
        championship_teams: dbErr,
        championship_rounds: dbErr,
        championship_requests: dbErr,
      },
    }).client as never,
  );

  await assert.rejects(() => failing.fetchAllActive(), /DB query failed/);
  await assert.rejects(() => failing.fetchAllTeams(['c1']), /DB query failed/);
  await assert.rejects(() => failing.fetchAllRounds(['c1']), /DB query failed/);
  await assert.rejects(() => failing.fetchAllRequests(['c1']), /DB query failed/);
  await assert.rejects(() => failing.softDeleteChampionship('c1'), /DB query failed/);
  await assert.rejects(() => failing.setRoundSkipped('r1', false), /DB query failed/);
});

test('mapChampionshipToDb and mapDbToChampionship round-trip regulation and omit empty objects on read', () => {
  const regulation = {
    setTargets: [25, 25, 15],
    tieBreakMethod: 'direct_3' as const,
    gamesPerWeek: 2,
    slotTimes: ['20:00', '21:05'],
    preventConsecutiveByes: true,
    includeReserveSlot: true,
    playoffs: { enabled: true, thirdPlace: true, final: true },
    standingsRules: [
      'wins' as const,
      'classificationPoints' as const,
      'setAverage' as const,
      'pointAverage' as const,
      'headToHead' as const,
    ],
    walkoverScore: { setsWon: 2, setPoints: 25 },
  };

  const dbWithReg = mapChampionshipToDb({ ...championship, regulation }, 'owner-1');
  assert.deepEqual(dbWithReg.regulation, regulation);

  const mappedWithReg = mapDbToChampionship({ ...dbWithReg, id: 'cloud-champ-1' });
  assert.deepEqual(mappedWithReg.regulation, regulation);

  const dbLegacy = mapChampionshipToDb(championship, 'owner-1');
  assert.deepEqual(dbLegacy.regulation, {});

  const mappedLegacy = mapDbToChampionship({ ...dbLegacy, id: 'cloud-champ-1' });
  assert.equal(mappedLegacy.regulation, undefined);
});

test('mapChampionshipRoundToDb and mapDbToChampionshipRound support stage, slotIndex, seeds, label and null teams', () => {
  const finalRound: ChampionshipRound = {
    ...championshipRound,
    id: 'local-final',
    round: 9,
    slotIndex: 2,
    stage: 'final',
    teamAId: null,
    teamBId: null,
    seedA: 1,
    seedB: 2,
    label: 'Grande Final',
  };

  const dbFinal = mapChampionshipRoundToDb(finalRound, 'cloud-champ-1', null, null);
  assert.equal(dbFinal.stage, 'final');
  assert.equal(dbFinal.slot_index, 2);
  assert.equal(dbFinal.seed_a, 1);
  assert.equal(dbFinal.seed_b, 2);
  assert.equal(dbFinal.label, 'Grande Final');
  assert.equal(dbFinal.team_a_id, null);
  assert.equal(dbFinal.team_b_id, null);

  const mappedFinal = mapDbToChampionshipRound({ ...dbFinal, id: 'cloud-final' });
  assert.equal(mappedFinal.stage, 'final');
  assert.equal(mappedFinal.slotIndex, 2);
  assert.equal(mappedFinal.seedA, 1);
  assert.equal(mappedFinal.seedB, 2);
  assert.equal(mappedFinal.label, 'Grande Final');
  assert.equal(mappedFinal.teamAId, null);
  assert.equal(mappedFinal.teamBId, null);

  const dbLegacy = mapChampionshipRoundToDb(
    championshipRound,
    'cloud-champ-1',
    'cloud-team-a',
    'cloud-team-b',
  );
  assert.equal(dbLegacy.stage, 'group');
  assert.equal(dbLegacy.slot_index, 1);
  assert.equal(dbLegacy.seed_a, null);
  assert.equal(dbLegacy.seed_b, null);
  assert.equal(dbLegacy.label, null);

  const mappedLegacy = mapDbToChampionshipRound({
    ...dbLegacy,
    id: 'cloud-legacy',
    stage: undefined,
    slot_index: undefined,
    seed_a: null,
    seed_b: null,
    label: null,
  });
  assert.equal(mappedLegacy.stage, 'group');
  assert.equal(mappedLegacy.slotIndex, 1);
  assert.equal(mappedLegacy.seedA, undefined);
  assert.equal(mappedLegacy.seedB, undefined);
  assert.equal(mappedLegacy.label, undefined);
});

test('upsertRound accepts null team IDs and setPlayoffTeams calls RPC and maps rows', async () => {
  const playoffRows = [
    {
      championship_id: 'cloud-champ-1',
      id: 'cloud-r-3rd',
      local_id: 'local-r-3rd',
      round: 9,
      slot_index: 1,
      stage: 'third_place',
      seed_a: 3,
      seed_b: 4,
      label: 'Disputa de 3º Lugar',
      team_a_id: 'cloud-t3',
      team_b_id: 'cloud-t4',
      scheduled_date: '2026-10-06T20:00',
      skipped: false,
      session_id: null,
      deleted_at: null,
      updated_at: '2026-09-29T22:00:00.000Z',
    },
  ];
  const assignments = [{ roundId: 'cloud-r-3rd', teamAId: 'cloud-t3', teamBId: 'cloud-t4' }];
  const { client, rpcCalls } = createFakeClient({
    rpcData: { set_championship_playoff_teams: playoffRows },
  });
  const service = createChampionshipCloudService(client as never);

  const updated = await service.setPlayoffTeams('cloud-champ-1', assignments);
  assert.deepEqual(rpcCalls, [
    {
      fn: 'set_championship_playoff_teams',
      params: { p_championship_id: 'cloud-champ-1', p_assignments: assignments },
    },
  ]);
  assert.equal(updated.length, 1);
  assert.equal(updated[0].id, 'local-r-3rd');
  assert.equal(updated[0].stage, 'third_place');
  assert.equal(updated[0].slotIndex, 1);
  assert.equal(updated[0].seedA, 3);
  assert.equal(updated[0].seedB, 4);
  assert.equal(updated[0].label, 'Disputa de 3º Lugar');
  assert.equal(updated[0].teamAId, 'cloud-t3');
  assert.equal(updated[0].teamBId, 'cloud-t4');

  const upsertCalls: Array<Record<string, unknown>> = [];
  const upsertClient = {
    from() {
      const chain: Record<string, unknown> = {
        upsert(payload: Record<string, unknown>) {
          upsertCalls.push(payload);
          return chain;
        },
        select() {
          return chain;
        },
        async single() {
          return {
            data: { ...upsertCalls[0], id: 'cloud-reserve' },
            error: null,
          };
        },
      };
      return chain;
    },
    async rpc() {
      return { data: null, error: new Error('playoff rpc error') };
    },
  };
  const upsertService = createChampionshipCloudService(upsertClient as never);
  const reserveRound = await upsertService.upsertRound(
    {
      ...championshipRound,
      id: 'local-reserve',
      stage: 'reserve',
      slotIndex: 2,
      label: 'Janela reserva / Jogo das Estrelas',
      teamAId: null,
      teamBId: null,
    },
    'cloud-champ-1',
    null,
    null,
  );
  assert.equal(upsertCalls[0].team_a_id, null);
  assert.equal(upsertCalls[0].team_b_id, null);
  assert.equal(reserveRound.teamAId, null);
  assert.equal(reserveRound.teamBId, null);
  assert.equal(reserveRound.stage, 'reserve');
  assert.equal(reserveRound.slotIndex, 2);

  await assert.rejects(
    () => upsertService.setPlayoffTeams('cloud-champ-1', assignments),
    /playoff rpc error/,
  );
});

test('toTimestamptz converts naive local datetimes to ISO UTC and keeps explicit offsets intact', async () => {
  const naive = '2026-09-22T20:00';
  const expectedIso = new Date(naive).toISOString();
  const withZ = '2026-09-22T23:00:00Z';
  const withColonOffset = '2026-09-22T23:00:00+00:00';
  const withCompactOffset = '2026-09-22T20:00:00-0300';
  const invalid = 'data-invalida';

  assert.equal(
    mapChampionshipRoundToDb({ ...championshipRound, scheduledDate: naive }, 'c1', 'a', 'b')
      .scheduled_date,
    expectedIso,
  );
  assert.equal(
    mapChampionshipRoundToDb({ ...championshipRound, scheduledDate: withZ }, 'c1', 'a', 'b')
      .scheduled_date,
    withZ,
  );
  assert.equal(
    mapChampionshipRoundToDb(
      { ...championshipRound, scheduledDate: withColonOffset },
      'c1',
      'a',
      'b',
    ).scheduled_date,
    withColonOffset,
  );
  assert.equal(
    mapChampionshipRoundToDb(
      { ...championshipRound, scheduledDate: withCompactOffset },
      'c1',
      'a',
      'b',
    ).scheduled_date,
    withCompactOffset,
  );
  assert.equal(
    mapChampionshipRoundToDb({ ...championshipRound, scheduledDate: invalid }, 'c1', 'a', 'b')
      .scheduled_date,
    invalid,
  );

  const { client, rpcCalls } = createFakeClient({
    rpcData: {
      reschedule_championship_round: {
        ...mapChampionshipRoundToDb(championshipRound, 'c1', 'a', 'b'),
        id: 'cloud-r1',
        scheduled_date: expectedIso,
      },
      create_championship_request: {
        id: 'req-tz',
        championship_id: 'c1',
        kind: 'reschedule_round',
        status: 'pending',
        requested_by_player_id: 'p1',
        requested_by_team_id: 't1',
        round_id: 'r1',
        proposed_date: expectedIso,
        created_at: '2026-08-20T10:00:00.000Z',
        updated_at: '2026-08-20T10:00:00.000Z',
      },
    },
  });
  const service = createChampionshipCloudService(client as never);

  await service.rescheduleRound('r1', naive);
  await service.rescheduleRound('r1', withColonOffset);
  await service.createRequest({
    championshipCloudId: 'c1',
    kind: 'reschedule_round',
    requestedByTeamCloudId: 't1',
    roundCloudId: 'r1',
    proposedDate: naive,
  });
  await service.createRequest({
    championshipCloudId: 'c1',
    kind: 'reschedule_round',
    requestedByTeamCloudId: 't1',
    roundCloudId: 'r1',
    proposedDate: withZ,
  });

  assert.equal(rpcCalls[0].params.p_scheduled_date, expectedIso);
  assert.equal(rpcCalls[1].params.p_scheduled_date, withColonOffset);
  assert.equal(rpcCalls[2].params.p_proposed_date, expectedIso);
  assert.equal(rpcCalls[3].params.p_proposed_date, withZ);
});
