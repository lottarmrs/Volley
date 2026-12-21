import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { Client, QueryResultRow } from 'pg';
import {
  asIdentity,
  asIdentityCommitting,
  connect,
  isTestDatabaseConfigured,
  rebuildFromMigrations,
  TEST_DATABASE_URL_VAR,
} from './harness';

const RPC_NAMES = [
  'set_championship_team_court_positions',
  'link_championship_round_to_session',
  'reschedule_championship_round',
  'create_championship_request',
  'respond_championship_request',
  'decide_championship_request',
] as const;

if (!isTestDatabaseConfigured()) {
  test(`championship online governance requires ${TEST_DATABASE_URL_VAR}`, () => {
    assert.fail(`${TEST_DATABASE_URL_VAR} is not set; run npm run test:db.`);
  });
} else {
  let db: Client;

  test.before(async () => {
    db = await connect();
    const result = await rebuildFromMigrations(db);
    assert.equal(
      result.failures.filter(({ migration }) =>
        migration.includes('championship_online_governance'),
      ).length,
      0,
    );
  });

  test.after(async () => {
    await db?.end();
  });

  async function createUser(label: string): Promise<string> {
    const id = randomUUID();
    const email = `liga-${label}-${id}@test.local`;
    await db.query('insert into auth.users (id, email) values ($1, $2)', [id, email]);
    await db.query(
      'insert into public.profiles (id, email, name) values ($1, $2, $3) on conflict do nothing',
      [id, email, label],
    );
    return id;
  }

  async function asUser<T extends QueryResultRow = QueryResultRow>(
    userId: string | null,
    sql: string,
    args: unknown[] = [],
  ) {
    return asIdentityCommitting(db, userId, () => db.query<T>(sql, args));
  }

  async function readAs<T extends QueryResultRow = QueryResultRow>(
    userId: string | null,
    sql: string,
    args: unknown[] = [],
  ) {
    return asIdentity(db, userId, () => db.query<T>(sql, args));
  }

  async function expectCode(
    userId: string | null,
    sql: string,
    args: unknown[],
    expectedCode: string,
  ) {
    await assert.rejects(asUser(userId, sql, args), (err: { code?: string; message?: string }) => {
      assert.equal(
        err.code,
        expectedCode,
        `expected ${expectedCode}, got ${err.code}: ${err.message}`,
      );
      return true;
    });
  }

  async function addMemberWithPlayer(
    communityId: string,
    ownerId: string,
    label: string,
    role: 'admin' | 'member' = 'member',
  ) {
    const userId = await createUser(label);
    await db.query(
      `insert into public.community_memberships (community_id, user_id, role, status)
       values ($1, $2, $3, 'active')`,
      [communityId, userId, role],
    );
    const { rows: playerRows } = await db.query<{ id: string }>(
      'select id from public.players where user_id = $1 and deleted_at is null limit 1',
      [userId],
    );
    const playerId = playerRows[0].id;
    await db.query(
      `insert into public.community_players (community_id, player_id, owner_id, active, status)
       values ($1, $2, $3, true, 'active')
       on conflict do nothing`,
      [communityId, playerId, ownerId],
    );
    return { userId, playerId };
  }

  async function setupScene() {
    const owner = await createUser('owner');
    const { rows: communityRows } = await asUser<{ id: string }>(
      owner,
      'select public.create_community_with_owner($1) as id',
      [`Liga ${randomUUID().slice(0, 8)}`],
    );
    const communityId = communityRows[0].id;

    const admin = await addMemberWithPlayer(communityId, owner, 'admin', 'admin');
    const organizer = await addMemberWithPlayer(communityId, owner, 'organizer', 'member');
    await asUser(owner, 'select public.set_community_organizer($1, $2, true)', [
      communityId,
      organizer.userId,
    ]);
    const captainA = await addMemberWithPlayer(communityId, owner, 'capA', 'member');
    const captainB = await addMemberWithPlayer(communityId, owner, 'capB', 'member');
    const captainC = await addMemberWithPlayer(communityId, owner, 'capC', 'member');
    const member = await addMemberWithPlayer(communityId, owner, 'member', 'member');

    const pendingUser = await createUser('pending');
    await db.query(
      `insert into public.community_members (community_id, user_id, role, status)
       values ($1, $2, 'member', 'pending')`,
      [communityId, pendingUser],
    );

    const otherOwner = await createUser('other-owner');
    const { rows: otherCommunityRows } = await asUser<{ id: string }>(
      otherOwner,
      'select public.create_community_with_owner($1) as id',
      [`Outra Liga ${randomUUID().slice(0, 8)}`],
    );
    const otherCommunityId = otherCommunityRows[0].id;
    const otherOrganizer = await addMemberWithPlayer(
      otherCommunityId,
      otherOwner,
      'other-org',
      'member',
    );
    await asUser(otherOwner, 'select public.set_community_organizer($1, $2, true)', [
      otherCommunityId,
      otherOrganizer.userId,
    ]);

    const championshipId = randomUUID();
    await db.query(
      `insert into public.championships (
         id, owner_id, community_id, name, format, recurrence_days_of_week,
         recurrence_time, recurrence_start_date
       ) values ($1, $2, $3, $4, 'round_robin', array[2], '20:00', '2026-12-22')`,
      [championshipId, owner, communityId, 'Liga Verao'],
    );

    const otherChampionshipId = randomUUID();
    await db.query(
      `insert into public.championships (
         id, owner_id, community_id, name, format, recurrence_days_of_week,
         recurrence_time, recurrence_start_date
       ) values ($1, $2, $3, $4, 'round_robin', array[3], '20:00', '2026-12-23')`,
      [otherChampionshipId, otherOwner, otherCommunityId, 'Liga Externa'],
    );

    const teamAId = randomUUID();
    const teamBId = randomUUID();
    const teamCId = randomUUID();
    const otherTeamId = randomUUID();

    await db.query(
      `insert into public.championship_teams (id, championship_id, name, player_ids, captain_player_id)
       values
         ($1, $4, 'Time Alpha', array[$5::uuid], $5::uuid),
         ($2, $4, 'Time Beta', array[$6::uuid], $6::uuid),
         ($3, $4, 'Time Gamma', array[$7::uuid], $7::uuid)`,
      [
        teamAId,
        teamBId,
        teamCId,
        championshipId,
        captainA.playerId,
        captainB.playerId,
        captainC.playerId,
      ],
    );

    await db.query(
      `insert into public.championship_teams (id, championship_id, name, player_ids, captain_player_id)
       values ($1, $2, 'Time Externo', array[$3::uuid], $3::uuid)`,
      [otherTeamId, otherChampionshipId, otherOrganizer.playerId],
    );

    const roundABId = randomUUID();
    const roundBCId = randomUUID();
    const otherRoundId = randomUUID();
    const initialDate = '2026-12-22T23:00:00.000Z';

    await db.query(
      `insert into public.championship_rounds (
         id, championship_id, round, team_a_id, team_b_id, scheduled_date, local_id
       ) values
         ($1, $3, 1, $4, $5, $6::timestamptz, 'r-ab'),
         ($2, $3, 2, $5, $7, $6::timestamptz, 'r-bc')`,
      [roundABId, roundBCId, championshipId, teamAId, teamBId, initialDate, teamCId],
    );

    const otherTeam2Id = randomUUID();
    await db.query(
      `insert into public.championship_teams (id, championship_id, name, player_ids)
       values ($1, $2, 'Time Externo 2', '{}')`,
      [otherTeam2Id, otherChampionshipId],
    );
    await db.query(
      `insert into public.championship_rounds (
         id, championship_id, round, team_a_id, team_b_id, scheduled_date, local_id
       ) values ($1, $2, 1, $3, $4, $5::timestamptz, 'r-other')`,
      [otherRoundId, otherChampionshipId, otherTeamId, otherTeam2Id, initialDate],
    );

    const sessionId = randomUUID();
    await db.query(
      `insert into public.sessions (id, owner_id, community_id, name, date, status, type)
       values ($1, $2, $3, 'Sessao Liga', '2026-12-22', 'draft', 'free_play')`,
      [sessionId, owner, communityId],
    );

    const otherSessionId = randomUUID();
    await db.query(
      `insert into public.sessions (id, owner_id, community_id, name, date, status, type)
       values ($1, $2, $3, 'Sessao Externa', '2026-12-23', 'draft', 'free_play')`,
      [otherSessionId, otherOwner, otherCommunityId],
    );

    return {
      owner,
      admin,
      organizer,
      captainA,
      captainB,
      captainC,
      member,
      pendingUser,
      otherOwner,
      otherOrganizer,
      communityId,
      otherCommunityId,
      championshipId,
      otherChampionshipId,
      teamAId,
      teamBId,
      teamCId,
      otherTeamId,
      roundABId,
      roundBCId,
      otherRoundId,
      sessionId,
      otherSessionId,
      initialDate,
    };
  }

  test('schema de championship_teams, championship_rounds, championship_requests e realtime', async () => {
    const { rows: cols } = await db.query<{
      column_name: string;
      data_type: string;
      is_nullable: string;
      column_default: string | null;
    }>(`
      select column_name, data_type, is_nullable, column_default
        from information_schema.columns
       where table_schema = 'public'
         and table_name = 'championship_teams'
         and column_name in ('captain_player_id', 'court_positions')
       order by column_name
    `);
    assert.deepEqual(cols, [
      {
        column_name: 'captain_player_id',
        data_type: 'uuid',
        is_nullable: 'YES',
        column_default: null,
      },
      {
        column_name: 'court_positions',
        data_type: 'jsonb',
        is_nullable: 'NO',
        column_default: "'{}'::jsonb",
      },
    ]);

    const { rows: idx } = await db.query<{ indexname: string }>(`
      select indexname from pg_indexes
       where schemaname = 'public'
         and tablename = 'championship_teams'
         and indexname = 'championship_teams_captain_player_id_idx'
    `);
    assert.equal(idx.length, 1);

    const { rows: roundConstraint } = await db.query<{ conname: string }>(`
      select conname from pg_constraint
       where conrelid = 'public.championship_rounds'::regclass
         and conname = 'championship_rounds_championship_id_id_key'
         and contype = 'u'
    `);
    assert.equal(roundConstraint.length, 1);

    const { rows: fkActions } = await db.query<{ attname: string; action: string }>(`
      select att.attname,
             case con.confdeltype when 'n' then 'SET NULL' when 'c' then 'CASCADE' else con.confdeltype::text end as action
        from pg_constraint con
        join unnest(con.conkey) k on true
        join pg_attribute att on att.attrelid = con.conrelid and att.attnum = k
       where con.contype = 'f'
         and con.conrelid = 'public.championship_requests'::regclass
         and att.attname in (
           'requested_by_user_id',
           'requested_by_player_id',
           'accepted_by_user_id',
           'accepted_by_captain_id',
           'approved_by_user_id'
         )
       order by att.attname
    `);
    assert.deepEqual(fkActions, [
      { attname: 'accepted_by_captain_id', action: 'SET NULL' },
      { attname: 'accepted_by_user_id', action: 'SET NULL' },
      { attname: 'approved_by_user_id', action: 'SET NULL' },
      { attname: 'requested_by_player_id', action: 'SET NULL' },
      { attname: 'requested_by_user_id', action: 'SET NULL' },
    ]);

    const { rows: pub } = await db.query<{ exists: boolean }>(
      "select exists (select 1 from pg_publication where pubname = 'supabase_realtime') as exists",
    );
    if (pub[0].exists) {
      const { rows: pubTables } = await db.query<{ tablename: string }>(`
        select tablename from pg_publication_tables
         where pubname = 'supabase_realtime'
           and schemaname = 'public'
           and tablename in ('championships', 'championship_teams', 'championship_rounds', 'championship_requests')
         order by tablename
      `);
      assert.deepEqual(
        pubTables.map((r) => r.tablename),
        ['championship_requests', 'championship_rounds', 'championship_teams', 'championships'],
      );
    }
  });

  test('constraints de championship_requests impedem payload invalido e referencias cruzadas', async () => {
    const s = await setupScene();

    await assert.rejects(
      db.query(
        `insert into public.championship_requests (championship_id, kind, requested_by_team_id, round_id, proposed_date)
         values ($1, 'invalid_kind', $2, $3, now())`,
        [s.championshipId, s.teamAId, s.roundABId],
      ),
      { code: '23514' },
    );

    await assert.rejects(
      db.query(
        `insert into public.championship_requests (championship_id, kind, status, requested_by_team_id, proposed_team_name)
         values ($1, 'rename_team', 'done', $2, 'Novo Nome')`,
        [s.championshipId, s.teamAId],
      ),
      { code: '23514' },
    );

    await assert.rejects(
      db.query(
        `insert into public.championship_requests (championship_id, kind, requested_by_team_id, round_id)
         values ($1, 'reschedule_round', $2, $3)`,
        [s.championshipId, s.teamAId, s.roundABId],
      ),
      { code: '23514' },
    );

    await assert.rejects(
      db.query(
        `insert into public.championship_requests (championship_id, kind, requested_by_team_id, proposed_team_name)
         values ($1, 'rename_team', $2, '   ')`,
        [s.championshipId, s.teamAId],
      ),
      { code: '23514' },
    );

    await assert.rejects(
      db.query(
        `insert into public.championship_requests (championship_id, kind, requested_by_team_id, proposed_team_name)
         values ($1, 'rename_team', $2, 'Invasao')`,
        [s.championshipId, s.otherTeamId],
      ),
      { code: '23503' },
    );

    await assert.rejects(
      db.query(
        `insert into public.championship_requests (championship_id, kind, requested_by_team_id, round_id, proposed_date)
         values ($1, 'reschedule_round', $2, $3, now())`,
        [s.championshipId, s.teamAId, s.otherRoundId],
      ),
      { code: '23503' },
    );
  });

  test('seguranca e privilegios das 6 RPCs e da tabela championship_requests', async () => {
    const { rows: fns } = await db.query<{
      proname: string;
      prosecdef: boolean;
      config: string;
      anon_exec: boolean;
      public_exec: boolean;
      auth_exec: boolean;
    }>(
      `
      select p.proname,
             p.prosecdef,
             coalesce(array_to_string(p.proconfig, ','), 'UNPINNED') as config,
             has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
             has_function_privilege('public', p.oid, 'EXECUTE') as public_exec,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname = any($1::text[])
       order by p.proname
      `,
      [RPC_NAMES],
    );
    assert.equal(fns.length, RPC_NAMES.length);
    for (const fn of fns) {
      assert.equal(fn.prosecdef, true, `${fn.proname} must be SECURITY DEFINER`);
      assert.equal(fn.config, 'search_path=""', `${fn.proname} must pin search_path = ''`);
      assert.equal(fn.anon_exec, false, `${fn.proname} must not allow anon`);
      assert.equal(fn.public_exec, false, `${fn.proname} must not allow public`);
      assert.equal(fn.auth_exec, true, `${fn.proname} must allow authenticated`);
    }

    const { rows: privs } = await db.query<{
      anon_select: boolean;
      auth_select: boolean;
      auth_insert: boolean;
      auth_update: boolean;
      auth_delete: boolean;
      rls_enabled: boolean;
    }>(`
      select has_table_privilege('anon', 'public.championship_requests', 'SELECT') as anon_select,
             has_table_privilege('authenticated', 'public.championship_requests', 'SELECT') as auth_select,
             has_table_privilege('authenticated', 'public.championship_requests', 'INSERT') as auth_insert,
             has_table_privilege('authenticated', 'public.championship_requests', 'UPDATE') as auth_update,
             has_table_privilege('authenticated', 'public.championship_requests', 'DELETE') as auth_delete,
             (select relrowsecurity from pg_class where oid = 'public.championship_requests'::regclass) as rls_enabled
    `);
    assert.deepEqual(privs[0], {
      anon_select: false,
      auth_select: true,
      auth_insert: false,
      auth_update: false,
      auth_delete: false,
      rls_enabled: true,
    });
  });

  test('RLS de leitura e bloqueio de escrita direta em championship_requests', async () => {
    const s = await setupScene();
    const { rows } = await asUser<{ id: string }>(
      s.captainA.userId,
      `select (public.create_championship_request($1, 'rename_team', $2, null, null, 'Alpha Novo')).id as id`,
      [s.championshipId, s.teamAId],
    );
    const requestId = rows[0].id;

    for (const allowed of [
      s.owner,
      s.admin.userId,
      s.organizer.userId,
      s.captainA.userId,
      s.captainB.userId,
      s.member.userId,
    ]) {
      const seen = await readAs(
        allowed,
        'select id from public.championship_requests where id = $1',
        [requestId],
      );
      assert.equal(seen.rowCount, 1);

      const champSeen = await readAs(allowed, 'select id from public.championships where id = $1', [
        s.championshipId,
      ]);
      assert.equal(champSeen.rowCount, 1);
    }

    for (const denied of [s.pendingUser, s.otherOwner, s.otherOrganizer.userId]) {
      const seen = await readAs(
        denied,
        'select id from public.championship_requests where id = $1',
        [requestId],
      );
      assert.equal(seen.rowCount, 0);
    }

    await expectCode(
      null,
      'select id from public.championship_requests where id = $1',
      [requestId],
      '42501',
    );
    await expectCode(
      s.owner,
      `insert into public.championship_requests (championship_id, kind, requested_by_team_id, proposed_team_name)
       values ($1, 'rename_team', $2, 'Direto')`,
      [s.championshipId, s.teamAId],
      '42501',
    );
    await expectCode(
      s.owner,
      `update public.championship_requests set status = 'approved' where id = $1`,
      [requestId],
      '42501',
    );
    await expectCode(
      s.owner,
      'delete from public.championship_requests where id = $1',
      [requestId],
      '42501',
    );
  });

  test('set_championship_team_court_positions autoriza capitao do time, admin e organizador', async () => {
    const s = await setupScene();
    const formation = { pos1: s.captainA.playerId };

    await expectCode(
      s.member.userId,
      'select * from public.set_championship_team_court_positions($1, $2::jsonb)',
      [s.teamAId, JSON.stringify(formation)],
      '42501',
    );
    await expectCode(
      s.captainA.userId,
      'select * from public.set_championship_team_court_positions($1, $2::jsonb)',
      [s.teamBId, JSON.stringify(formation)],
      '42501',
    );
    await expectCode(
      s.otherOwner,
      'select * from public.set_championship_team_court_positions($1, $2::jsonb)',
      [s.teamAId, JSON.stringify(formation)],
      '42501',
    );
    await expectCode(
      s.captainA.userId,
      'select * from public.set_championship_team_court_positions($1, $2::jsonb)',
      [s.teamAId, JSON.stringify(['nao-objeto'])],
      '22023',
    );

    const byCaptain = await asUser<{ court_positions: Record<string, string> }>(
      s.captainA.userId,
      'select * from public.set_championship_team_court_positions($1, $2::jsonb)',
      [s.teamAId, JSON.stringify(formation)],
    );
    assert.deepEqual(byCaptain.rows[0].court_positions, formation);

    const byOrganizer = await asUser<{ court_positions: Record<string, string> }>(
      s.organizer.userId,
      'select * from public.set_championship_team_court_positions($1, $2::jsonb)',
      [s.teamAId, JSON.stringify({ pos2: s.captainA.playerId })],
    );
    assert.deepEqual(byOrganizer.rows[0].court_positions, { pos2: s.captainA.playerId });

    const byAdmin = await asUser<{ court_positions: Record<string, string> }>(
      s.admin.userId,
      'select * from public.set_championship_team_court_positions($1, null)',
      [s.teamAId],
    );
    assert.deepEqual(byAdmin.rows[0].court_positions, {});
  });

  test('link_championship_round_to_session e reschedule_championship_round aceitam organizer e validam comunidade/sessao', async () => {
    const s = await setupScene();
    const newDate = '2026-12-29T23:00:00.000Z';

    await expectCode(
      s.member.userId,
      'select * from public.reschedule_championship_round($1, $2::timestamptz)',
      [s.roundABId, newDate],
      '42501',
    );
    await expectCode(
      s.captainA.userId,
      'select * from public.reschedule_championship_round($1, $2::timestamptz)',
      [s.roundABId, newDate],
      '42501',
    );
    await expectCode(
      s.captainA.userId,
      'select * from public.link_championship_round_to_session($1, $2)',
      [s.roundABId, s.sessionId],
      '42501',
    );
    await expectCode(
      s.otherOrganizer.userId,
      'select * from public.link_championship_round_to_session($1, $2)',
      [s.roundABId, s.otherSessionId],
      '42501',
    );
    await expectCode(
      s.organizer.userId,
      'select * from public.link_championship_round_to_session($1, $2)',
      [s.roundABId, s.otherSessionId],
      '23514',
    );
    await expectCode(
      s.organizer.userId,
      'select * from public.link_championship_round_to_session($1, $2)',
      [s.roundABId, randomUUID()],
      'P0002',
    );

    const rescheduled = await asUser<{ scheduled_date: Date }>(
      s.organizer.userId,
      'select * from public.reschedule_championship_round($1, $2::timestamptz)',
      [s.roundABId, newDate],
    );
    assert.equal(new Date(rescheduled.rows[0].scheduled_date).toISOString(), newDate);

    const linked = await asUser<{ session_id: string }>(
      s.organizer.userId,
      'select * from public.link_championship_round_to_session($1, $2)',
      [s.roundABId, s.sessionId],
    );
    assert.equal(linked.rows[0].session_id, s.sessionId);

    await expectCode(
      s.owner,
      'select * from public.reschedule_championship_round($1, $2::timestamptz)',
      [s.roundABId, '2027-01-05T23:00:00.000Z'],
      '22023',
    );
  });

  test('fluxo completo de solicitacao de remarcacao e BOLA entre capitaes, organizer e admin', async () => {
    const s = await setupScene();
    const proposedDate = '2026-12-30T23:00:00.000Z';

    await expectCode(
      s.member.userId,
      `select * from public.create_championship_request($1, 'reschedule_round', $2, $3, $4::timestamptz, null)`,
      [s.championshipId, s.teamAId, s.roundABId, proposedDate],
      '42501',
    );
    await expectCode(
      s.organizer.userId,
      `select * from public.create_championship_request($1, 'reschedule_round', $2, $3, $4::timestamptz, null)`,
      [s.championshipId, s.teamAId, s.roundABId, proposedDate],
      '42501',
    );
    await expectCode(
      s.captainA.userId,
      `select * from public.create_championship_request($1, 'reschedule_round', $2, $3, $4::timestamptz, null)`,
      [s.championshipId, s.teamBId, s.roundABId, proposedDate],
      '42501',
    );
    await expectCode(
      s.captainA.userId,
      `select * from public.create_championship_request($1, 'reschedule_round', $2, $3, $4::timestamptz, null)`,
      [s.championshipId, s.teamAId, s.roundBCId, proposedDate],
      '22023',
    );
    await expectCode(
      s.captainA.userId,
      `select * from public.create_championship_request($1, 'reschedule_round', $2, $3, $4::timestamptz, null)`,
      [s.championshipId, s.teamAId, s.otherRoundId, proposedDate],
      '22023',
    );

    const { rows: createdRows } = await asUser<{
      id: string;
      status: string;
      requested_by_user_id: string;
      requested_by_player_id: string;
    }>(
      s.captainA.userId,
      `select * from public.create_championship_request($1, 'reschedule_round', $2, $3, $4::timestamptz, null)`,
      [s.championshipId, s.teamAId, s.roundABId, proposedDate],
    );
    const req = createdRows[0];
    assert.equal(req.status, 'pending');
    assert.equal(req.requested_by_user_id, s.captainA.userId);
    assert.equal(req.requested_by_player_id, s.captainA.playerId);

    await expectCode(
      s.captainA.userId,
      `select * from public.respond_championship_request($1, 'accept')`,
      [req.id],
      '42501',
    );
    await expectCode(
      s.captainC.userId,
      `select * from public.respond_championship_request($1, 'accept')`,
      [req.id],
      '42501',
    );
    await expectCode(
      s.organizer.userId,
      `select * from public.respond_championship_request($1, 'accept')`,
      [req.id],
      '42501',
    );
    await expectCode(
      s.captainB.userId,
      `select * from public.respond_championship_request($1, 'approve')`,
      [req.id],
      '22023',
    );
    await expectCode(
      s.captainB.userId,
      `select * from public.respond_championship_request($1, null)`,
      [req.id],
      '22023',
    );

    const { rows: acceptedRows } = await asUser<{
      status: string;
      accepted_by_user_id: string;
      accepted_by_captain_id: string;
    }>(s.captainB.userId, `select * from public.respond_championship_request($1, 'accept')`, [
      req.id,
    ]);
    assert.equal(acceptedRows[0].status, 'accepted');
    assert.equal(acceptedRows[0].accepted_by_user_id, s.captainB.userId);
    assert.equal(acceptedRows[0].accepted_by_captain_id, s.captainB.playerId);

    await expectCode(
      s.captainB.userId,
      `select * from public.respond_championship_request($1, 'reject')`,
      [req.id],
      '22023',
    );
    await expectCode(
      s.captainB.userId,
      `select * from public.decide_championship_request($1, 'approve')`,
      [req.id],
      '42501',
    );
    await expectCode(
      s.organizer.userId,
      `select * from public.decide_championship_request($1, 'accept')`,
      [req.id],
      '22023',
    );
    await expectCode(
      s.organizer.userId,
      `select * from public.decide_championship_request($1, null)`,
      [req.id],
      '22023',
    );

    const { rows: approvedRows } = await asUser<{
      status: string;
      approved_by_user_id: string;
    }>(s.organizer.userId, `select * from public.decide_championship_request($1, 'approve')`, [
      req.id,
    ]);
    assert.equal(approvedRows[0].status, 'approved');
    assert.equal(approvedRows[0].approved_by_user_id, s.organizer.userId);

    const { rows: roundAfter } = await db.query<{ scheduled_date: Date }>(
      'select scheduled_date from public.championship_rounds where id = $1',
      [s.roundABId],
    );
    assert.equal(new Date(roundAfter[0].scheduled_date).toISOString(), proposedDate);

    await expectCode(
      s.owner,
      `select * from public.decide_championship_request($1, 'reject')`,
      [req.id],
      '22023',
    );

    const { rows: lateReq } = await asUser<{ id: string }>(
      s.captainA.userId,
      `select * from public.create_championship_request($1, 'reschedule_round', $2, $3, $4::timestamptz, null)`,
      [s.championshipId, s.teamAId, s.roundABId, '2027-01-10T23:00:00.000Z'],
    );
    await asUser(
      s.organizer.userId,
      'select * from public.link_championship_round_to_session($1, $2)',
      [s.roundABId, s.sessionId],
    );
    await expectCode(
      s.captainA.userId,
      `select * from public.create_championship_request($1, 'reschedule_round', $2, $3, $4::timestamptz, null)`,
      [s.championshipId, s.teamAId, s.roundABId, '2027-01-11T23:00:00.000Z'],
      '22023',
    );
    await expectCode(
      s.owner,
      `select * from public.decide_championship_request($1, 'approve')`,
      [lateReq[0].id],
      '22023',
    );
  });

  test('fluxo de rename_team exige admin na resposta e atualiza nome com btrim na aprovacao', async () => {
    const s = await setupScene();

    await expectCode(
      s.captainA.userId,
      `select * from public.create_championship_request($1, 'rename_team', $2, null, null, '   ')`,
      [s.championshipId, s.teamAId],
      '22023',
    );

    const { rows: createdRows } = await asUser<{ id: string; proposed_team_name: string }>(
      s.captainA.userId,
      `select * from public.create_championship_request($1, 'rename_team', $2, null, null, '  Time Trovao  ')`,
      [s.championshipId, s.teamAId],
    );
    assert.equal(createdRows[0].proposed_team_name, 'Time Trovao');

    await expectCode(
      s.captainB.userId,
      `select * from public.respond_championship_request($1, 'accept')`,
      [createdRows[0].id],
      '42501',
    );

    const { rows: acceptedRows } = await asUser<{
      status: string;
      accepted_by_captain_id: string | null;
    }>(s.admin.userId, `select * from public.respond_championship_request($1, 'accept')`, [
      createdRows[0].id,
    ]);
    assert.equal(acceptedRows[0].status, 'accepted');
    assert.equal(acceptedRows[0].accepted_by_captain_id, null);

    await asUser(
      s.organizer.userId,
      `select * from public.decide_championship_request($1, 'approve')`,
      [createdRows[0].id],
    );
    const { rows: teamAfter } = await db.query<{ name: string }>(
      'select name from public.championship_teams where id = $1',
      [s.teamAId],
    );
    assert.equal(teamAfter[0].name, 'Time Trovao');

    const { rows: rejectedReq } = await asUser<{ id: string }>(
      s.admin.userId,
      `select * from public.create_championship_request($1, 'rename_team', $2, null, null, 'Outro Nome')`,
      [s.championshipId, s.teamBId],
    );
    const { rows: rejResult } = await asUser<{ status: string; approved_by_user_id: string }>(
      s.owner,
      `select * from public.decide_championship_request($1, 'reject')`,
      [rejectedReq[0].id],
    );
    assert.equal(rejResult[0].status, 'rejected');
    assert.equal(rejResult[0].approved_by_user_id, s.owner);
    const { rows: teamBAfter } = await db.query<{ name: string }>(
      'select name from public.championship_teams where id = $1',
      [s.teamBId],
    );
    assert.equal(teamBAfter[0].name, 'Time Beta');
  });

  test('capitao nao pode auto-aceitar mesmo se estiver atribuido aos dois times da rodada', async () => {
    const s = await setupScene();
    await db.query('update public.championship_teams set captain_player_id = $1 where id = $2', [
      s.captainA.playerId,
      s.teamBId,
    ]);
    const { rows: createdRows } = await asUser<{ id: string }>(
      s.captainA.userId,
      `select * from public.create_championship_request($1, 'reschedule_round', $2, $3, $4::timestamptz, null)`,
      [s.championshipId, s.teamAId, s.roundABId, '2026-12-31T23:00:00.000Z'],
    );
    await expectCode(
      s.captainA.userId,
      `select * from public.respond_championship_request($1, 'accept')`,
      [createdRows[0].id],
      '42501',
    );
  });

  test('capitao removido da comunidade perde acesso as 3 acoes de capitao', async () => {
    const s = await setupScene();
    const { rows: createdRows } = await asUser<{ id: string }>(
      s.captainA.userId,
      `select * from public.create_championship_request($1, 'reschedule_round', $2, $3, $4::timestamptz, null)`,
      [s.championshipId, s.teamAId, s.roundABId, '2026-12-31T23:00:00.000Z'],
    );

    await db.query(
      'delete from public.community_memberships where community_id = $1 and user_id = any($2::uuid[])',
      [s.communityId, [s.captainA.userId, s.captainB.userId]],
    );

    await expectCode(
      s.captainA.userId,
      'select * from public.set_championship_team_court_positions($1, $2::jsonb)',
      [s.teamAId, JSON.stringify({ pos1: s.captainA.playerId })],
      '42501',
    );
    await expectCode(
      s.captainA.userId,
      `select * from public.create_championship_request($1, 'rename_team', $2, null, null, 'Sem Vinculo')`,
      [s.championshipId, s.teamAId],
      '42501',
    );
    await expectCode(
      s.captainB.userId,
      `select * from public.respond_championship_request($1, 'accept')`,
      [createdRows[0].id],
      '42501',
    );
  });
}
