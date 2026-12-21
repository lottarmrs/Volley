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

if (!isTestDatabaseConfigured()) {
  test(`championship regulation and finals requires ${TEST_DATABASE_URL_VAR}`, () => {
    assert.fail(`${TEST_DATABASE_URL_VAR} is not set; run npm run test:db.`);
  });
} else {
  let db: Client;

  test.before(async () => {
    db = await connect();
    const result = await rebuildFromMigrations(db);
    assert.equal(
      result.failures.filter(({ migration }) =>
        migration.includes('championship_regulation_and_finals'),
      ).length,
      0,
    );
  });

  test.after(async () => {
    await db?.end();
  });

  async function createUser(label: string): Promise<string> {
    const id = randomUUID();
    const email = `reg-${label}-${id}@test.local`;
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

  async function expectAdminCode(sql: string, args: unknown[], expectedCode: string) {
    await assert.rejects(db.query(sql, args), (err: { code?: string; message?: string }) => {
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
      [`Liga Reg ${randomUUID().slice(0, 8)}`],
    );
    const communityId = communityRows[0].id;

    const admin = await addMemberWithPlayer(communityId, owner, 'admin', 'admin');
    const organizer = await addMemberWithPlayer(communityId, owner, 'organizer', 'member');
    await asUser(owner, 'select public.set_community_organizer($1, $2, true)', [
      communityId,
      organizer.userId,
    ]);
    const capA = await addMemberWithPlayer(communityId, owner, 'capA', 'member');
    const capB = await addMemberWithPlayer(communityId, owner, 'capB', 'member');
    const capC = await addMemberWithPlayer(communityId, owner, 'capC', 'member');
    const capD = await addMemberWithPlayer(communityId, owner, 'capD', 'member');
    const member = await addMemberWithPlayer(communityId, owner, 'member', 'member');

    const otherOwner = await createUser('other-owner');
    const { rows: otherCommunityRows } = await asUser<{ id: string }>(
      otherOwner,
      'select public.create_community_with_owner($1) as id',
      [`Outra Reg ${randomUUID().slice(0, 8)}`],
    );
    const otherCommunityId = otherCommunityRows[0].id;

    const championshipId = randomUUID();
    await db.query(
      `insert into public.championships (
         id, owner_id, community_id, name, format, recurrence_days_of_week,
         recurrence_time, recurrence_start_date
       ) values ($1, $2, $3, 'Liga 9 Semanas', 'round_robin', array[2], '20:00', '2026-12-22')`,
      [championshipId, owner, communityId],
    );

    const otherChampionshipId = randomUUID();
    await db.query(
      `insert into public.championships (
         id, owner_id, community_id, name, format, recurrence_days_of_week,
         recurrence_time, recurrence_start_date
       ) values ($1, $2, $3, 'Liga Externa', 'round_robin', array[3], '20:00', '2026-12-23')`,
      [otherChampionshipId, otherOwner, otherCommunityId],
    );

    const teamAId = randomUUID();
    const teamBId = randomUUID();
    const teamCId = randomUUID();
    const teamDId = randomUUID();
    const otherTeamId = randomUUID();

    await db.query(
      `insert into public.championship_teams (id, championship_id, name, player_ids, captain_player_id)
       values
         ($1, $5, 'Equipe 1', array[$6::uuid], $6::uuid),
         ($2, $5, 'Equipe 2', array[$7::uuid], $7::uuid),
         ($3, $5, 'Equipe 3', array[$8::uuid], $8::uuid),
         ($4, $5, 'Equipe 4', array[$9::uuid], $9::uuid)`,
      [
        teamAId,
        teamBId,
        teamCId,
        teamDId,
        championshipId,
        capA.playerId,
        capB.playerId,
        capC.playerId,
        capD.playerId,
      ],
    );

    await db.query(
      `insert into public.championship_teams (id, championship_id, name, player_ids)
       values ($1, $2, 'Equipe Externa', '{}')`,
      [otherTeamId, otherChampionshipId],
    );

    const sessionId = randomUUID();
    await db.query(
      `insert into public.sessions (id, owner_id, community_id, name, date, status, type)
       values ($1, $2, $3, 'Sessao Playoff', '2027-02-16', 'draft', 'free_play')`,
      [sessionId, owner, communityId],
    );

    return {
      owner,
      admin,
      organizer,
      capA,
      capB,
      capC,
      capD,
      member,
      otherOwner,
      communityId,
      otherCommunityId,
      championshipId,
      otherChampionshipId,
      teamAId,
      teamBId,
      teamCId,
      teamDId,
      otherTeamId,
      sessionId,
    };
  }

  test('championships.regulation persiste objeto completo de 9 semanas e rejeita nao-objeto', async () => {
    const s = await setupScene();
    const regulation = {
      setTargets: [25, 25, 15],
      tieBreakMethod: 'direct_3',
      gamesPerWeek: 2,
      slotTimes: ['20:00', '21:05'],
      preventConsecutiveByes: true,
      includeReserveSlot: true,
      playoffs: {
        enabled: true,
        thirdPlace: true,
        final: true,
      },
      standingsRules: ['wins', 'classificationPoints', 'setAverage', 'pointAverage', 'headToHead'],
      walkoverScore: {
        setsWon: 2,
        setPoints: 25,
      },
    };

    const { rows: updated } = await db.query<{ regulation: typeof regulation }>(
      `update public.championships
          set regulation = $2::jsonb
        where id = $1
        returning regulation`,
      [s.championshipId, JSON.stringify(regulation)],
    );
    assert.deepEqual(updated[0].regulation, regulation);

    const { rows: defaults } = await db.query<{ regulation: Record<string, unknown> }>(
      'select regulation from public.championships where id = $1',
      [s.otherChampionshipId],
    );
    assert.deepEqual(defaults[0].regulation, {});

    for (const invalid of ['[]', '"texto"', '123', 'true', 'null']) {
      await expectAdminCode(
        `update public.championships set regulation = $2::jsonb where id = $1`,
        [s.championshipId, invalid],
        '23514',
      );
    }
  });

  test('championship_rounds valida stage, slot_index, seeds e nulabilidade de times por estagio', async () => {
    const s = await setupScene();
    const dt = '2026-12-22T23:00:00.000Z';

    const { rows: defaultRows } = await db.query<{
      stage: string;
      slot_index: number;
      seed_a: number | null;
      seed_b: number | null;
      label: string | null;
    }>(
      `insert into public.championship_rounds (
         championship_id, round, team_a_id, team_b_id, scheduled_date, local_id
       ) values ($1, 1, $2, $3, $4::timestamptz, 'group-default')
       returning stage, slot_index, seed_a, seed_b, label`,
      [s.championshipId, s.teamAId, s.teamBId, dt],
    );
    assert.deepEqual(defaultRows[0], {
      stage: 'group',
      slot_index: 1,
      seed_a: null,
      seed_b: null,
      label: null,
    });

    await expectAdminCode(
      `insert into public.championship_rounds (
         championship_id, round, stage, team_a_id, team_b_id, scheduled_date, local_id
       ) values ($1, 1, 'group', null, $2, $3::timestamptz, 'group-null-a')`,
      [s.championshipId, s.teamBId, dt],
      '23514',
    );
    await expectAdminCode(
      `insert into public.championship_rounds (
         championship_id, round, stage, team_a_id, team_b_id, scheduled_date, local_id
       ) values ($1, 1, 'group', $2, $2, $3::timestamptz, 'group-same')`,
      [s.championshipId, s.teamAId, dt],
      '23514',
    );

    await db.query(
      `insert into public.championship_rounds (
         championship_id, round, stage, slot_index, team_a_id, team_b_id, scheduled_date, label, local_id
       ) values
         ($1, 8, 'reserve', 2, null, null, $2::timestamptz, 'Janela reserva', 'reserve-open'),
         ($1, 8, 'reserve', 3, $3, $4, $2::timestamptz, 'Amistoso', 'reserve-filled')`,
      [s.championshipId, dt, s.teamAId, s.teamBId],
    );
    await expectAdminCode(
      `insert into public.championship_rounds (
         championship_id, round, stage, slot_index, team_a_id, team_b_id, scheduled_date, local_id
       ) values ($1, 8, 'reserve', 4, $2, null, $3::timestamptz, 'reserve-half')`,
      [s.championshipId, s.teamAId, dt],
      '23514',
    );
    await expectAdminCode(
      `insert into public.championship_rounds (
         championship_id, round, stage, slot_index, team_a_id, team_b_id, scheduled_date, local_id
       ) values ($1, 8, 'reserve', 4, null, $2, $3::timestamptz, 'reserve-half-b')`,
      [s.championshipId, s.teamBId, dt],
      '23514',
    );
    await expectAdminCode(
      `insert into public.championship_rounds (
         championship_id, round, stage, slot_index, team_a_id, team_b_id, scheduled_date, local_id
       ) values ($1, 8, 'reserve', 4, $2, $2, $3::timestamptz, 'reserve-same')`,
      [s.championshipId, s.teamAId, dt],
      '23514',
    );

    await db.query(
      `insert into public.championship_rounds (
         championship_id, round, stage, slot_index, seed_a, seed_b, team_a_id, team_b_id, scheduled_date, label, local_id
       ) values
         ($1, 9, 'third_place', 1, 3, 4, null, null, $2::timestamptz, '3º lugar', 'playoff-3rd-open'),
         ($1, 9, 'final', 2, 1, 2, $3, $4, $2::timestamptz, 'Grande Final', 'playoff-final-filled')`,
      [s.championshipId, dt, s.teamAId, s.teamBId],
    );

    await expectAdminCode(
      `insert into public.championship_rounds (
         championship_id, round, stage, slot_index, seed_a, seed_b, team_a_id, team_b_id, scheduled_date, local_id
       ) values ($1, 9, 'third_place', 3, null, 4, null, null, $2::timestamptz, 'playoff-missing-seed')`,
      [s.championshipId, dt],
      '23514',
    );
    await expectAdminCode(
      `insert into public.championship_rounds (
         championship_id, round, stage, slot_index, seed_a, seed_b, team_a_id, team_b_id, scheduled_date, local_id
       ) values ($1, 9, 'final', 3, 1, 1, null, null, $2::timestamptz, 'playoff-same-seed')`,
      [s.championshipId, dt],
      '23514',
    );
    await expectAdminCode(
      `insert into public.championship_rounds (
         championship_id, round, stage, slot_index, seed_a, seed_b, team_a_id, team_b_id, scheduled_date, local_id
       ) values ($1, 9, 'final', 3, 1, 2, $2, null, $3::timestamptz, 'playoff-half-team')`,
      [s.championshipId, s.teamAId, dt],
      '23514',
    );
    await expectAdminCode(
      `insert into public.championship_rounds (
         championship_id, round, stage, slot_index, seed_a, seed_b, team_a_id, team_b_id, scheduled_date, local_id
       ) values ($1, 9, 'third_place', 3, 3, 4, $2, $2, $3::timestamptz, 'playoff-same-team')`,
      [s.championshipId, s.teamAId, dt],
      '23514',
    );
    await expectAdminCode(
      `insert into public.championship_rounds (
         championship_id, round, stage, slot_index, seed_a, seed_b, team_a_id, team_b_id, scheduled_date, local_id
       ) values ($1, 9, 'final', 3, 1, 2, $2, $3, $4::timestamptz, 'playoff-cross-scope')`,
      [s.championshipId, s.teamAId, s.otherTeamId, dt],
      '23503',
    );
  });

  test('set_championship_playoff_teams aplica seguranca, papel, escopo e trava apos session_id', async () => {
    const { rows: fnRows } = await db.query<{
      prosecdef: boolean;
      config: string;
      anon_exec: boolean;
      public_exec: boolean;
      auth_exec: boolean;
    }>(`
      select p.prosecdef,
             coalesce(array_to_string(p.proconfig, ','), 'UNPINNED') as config,
             has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
             has_function_privilege('public', p.oid, 'EXECUTE') as public_exec,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname = 'set_championship_playoff_teams'
    `);
    assert.deepEqual(fnRows, [
      {
        prosecdef: true,
        config: 'search_path=""',
        anon_exec: false,
        public_exec: false,
        auth_exec: true,
      },
    ]);

    const s = await setupScene();
    const groupRoundId = randomUUID();
    const reserveRoundId = randomUUID();
    const thirdRoundId = randomUUID();
    const finalRoundId = randomUUID();
    const dt = '2027-02-16T23:00:00.000Z';

    await db.query(
      `insert into public.championship_rounds (
         id, championship_id, round, stage, slot_index, seed_a, seed_b, team_a_id, team_b_id, scheduled_date, local_id
       ) values
         ($1, $5, 1, 'group', 1, null, null, $6, $7, $8::timestamptz, 'g-1'),
         ($2, $5, 8, 'reserve', 2, null, null, null, null, $8::timestamptz, 'res-1'),
         ($3, $5, 9, 'third_place', 1, 3, 4, null, null, $8::timestamptz, 'p-3rd'),
         ($4, $5, 9, 'final', 2, 1, 2, null, null, $8::timestamptz, 'p-fin')`,
      [
        groupRoundId,
        reserveRoundId,
        thirdRoundId,
        finalRoundId,
        s.championshipId,
        s.teamAId,
        s.teamBId,
        dt,
      ],
    );

    const assignments = [
      { roundId: finalRoundId, teamAId: s.teamAId, teamBId: s.teamBId },
      { roundId: thirdRoundId, teamAId: s.teamCId, teamBId: s.teamDId },
    ];

    await expectCode(
      null,
      'select * from public.set_championship_playoff_teams($1, $2::jsonb)',
      [s.championshipId, JSON.stringify(assignments)],
      '42501',
    );
    await expectCode(
      s.member.userId,
      'select * from public.set_championship_playoff_teams($1, $2::jsonb)',
      [s.championshipId, JSON.stringify(assignments)],
      '42501',
    );
    await expectCode(
      s.capA.userId,
      'select * from public.set_championship_playoff_teams($1, $2::jsonb)',
      [s.championshipId, JSON.stringify(assignments)],
      '42501',
    );
    await expectCode(
      s.otherOwner,
      'select * from public.set_championship_playoff_teams($1, $2::jsonb)',
      [s.championshipId, JSON.stringify(assignments)],
      '42501',
    );

    await expectCode(
      s.organizer.userId,
      'select * from public.set_championship_playoff_teams($1, $2::jsonb)',
      [s.championshipId, JSON.stringify([])],
      '22023',
    );
    await expectCode(
      s.organizer.userId,
      'select * from public.set_championship_playoff_teams($1, $2::jsonb)',
      [s.championshipId, JSON.stringify({})],
      '22023',
    );
    await expectCode(
      s.organizer.userId,
      'select * from public.set_championship_playoff_teams($1, $2::jsonb)',
      [s.championshipId, JSON.stringify(['nao-objeto'])],
      '22023',
    );
    await expectCode(
      s.organizer.userId,
      'select * from public.set_championship_playoff_teams($1, $2::jsonb)',
      [
        s.championshipId,
        JSON.stringify([{ roundId: 'nao-uuid', teamAId: s.teamAId, teamBId: s.teamBId }]),
      ],
      '22023',
    );
    const deletedTeamId = randomUUID();
    await db.query(
      `insert into public.championship_teams (id, championship_id, name, player_ids, deleted_at)
       values ($1, $2, 'Equipe Excluida', '{}', now())`,
      [deletedTeamId, s.championshipId],
    );
    await expectCode(
      s.organizer.userId,
      'select * from public.set_championship_playoff_teams($1, $2::jsonb)',
      [
        s.championshipId,
        JSON.stringify([{ roundId: finalRoundId, teamAId: s.teamAId, teamBId: deletedTeamId }]),
      ],
      '22023',
    );
    await expectCode(
      s.organizer.userId,
      'select * from public.set_championship_playoff_teams($1, $2::jsonb)',
      [
        s.championshipId,
        JSON.stringify([{ roundId: groupRoundId, teamAId: s.teamCId, teamBId: s.teamDId }]),
      ],
      '22023',
    );
    await expectCode(
      s.organizer.userId,
      'select * from public.set_championship_playoff_teams($1, $2::jsonb)',
      [
        s.championshipId,
        JSON.stringify([{ roundId: reserveRoundId, teamAId: s.teamCId, teamBId: s.teamDId }]),
      ],
      '22023',
    );
    await expectCode(
      s.organizer.userId,
      'select * from public.set_championship_playoff_teams($1, $2::jsonb)',
      [
        s.championshipId,
        JSON.stringify([{ roundId: finalRoundId, teamAId: s.teamAId, teamBId: s.otherTeamId }]),
      ],
      '22023',
    );
    await expectCode(
      s.organizer.userId,
      'select * from public.set_championship_playoff_teams($1, $2::jsonb)',
      [
        s.championshipId,
        JSON.stringify([{ roundId: finalRoundId, teamAId: s.teamAId, teamBId: s.teamAId }]),
      ],
      '22023',
    );

    const byOrganizer = await asUser<{
      id: string;
      stage: string;
      slot_index: number;
      team_a_id: string;
      team_b_id: string;
    }>(s.organizer.userId, 'select * from public.set_championship_playoff_teams($1, $2::jsonb)', [
      s.championshipId,
      JSON.stringify(assignments),
    ]);
    assert.deepEqual(
      byOrganizer.rows.map((r) => ({
        id: r.id,
        stage: r.stage,
        slot_index: r.slot_index,
        team_a_id: r.team_a_id,
        team_b_id: r.team_b_id,
      })),
      [
        {
          id: thirdRoundId,
          stage: 'third_place',
          slot_index: 1,
          team_a_id: s.teamCId,
          team_b_id: s.teamDId,
        },
        {
          id: finalRoundId,
          stage: 'final',
          slot_index: 2,
          team_a_id: s.teamAId,
          team_b_id: s.teamBId,
        },
      ],
    );

    const byOwner = await asUser<{
      id: string;
      team_a_id: string;
      team_b_id: string;
    }>(s.owner, 'select * from public.set_championship_playoff_teams($1, $2::jsonb)', [
      s.championshipId,
      JSON.stringify([{ roundId: finalRoundId, teamAId: s.teamBId, teamBId: s.teamAId }]),
    ]);
    assert.deepEqual(
      byOwner.rows.map((r) => ({ id: r.id, team_a_id: r.team_a_id, team_b_id: r.team_b_id })),
      [{ id: finalRoundId, team_a_id: s.teamBId, team_b_id: s.teamAId }],
    );

    const byAdmin = await asUser<{
      id: string;
      team_a_id: string;
      team_b_id: string;
    }>(s.admin.userId, 'select * from public.set_championship_playoff_teams($1, $2::jsonb)', [
      s.championshipId,
      JSON.stringify([{ roundId: thirdRoundId, teamAId: s.teamDId, teamBId: s.teamCId }]),
    ]);
    assert.deepEqual(
      byAdmin.rows.map((r) => ({ id: r.id, team_a_id: r.team_a_id, team_b_id: r.team_b_id })),
      [{ id: thirdRoundId, team_a_id: s.teamDId, team_b_id: s.teamCId }],
    );

    await asUser(
      s.organizer.userId,
      'select * from public.link_championship_round_to_session($1, $2)',
      [finalRoundId, s.sessionId],
    );

    await expectCode(
      s.owner,
      'select * from public.set_championship_playoff_teams($1, $2::jsonb)',
      [
        s.championshipId,
        JSON.stringify([{ roundId: finalRoundId, teamAId: s.teamAId, teamBId: s.teamBId }]),
      ],
      '22023',
    );
  });

  test('decide_championship_request marca slot reserva correspondente como skipped na mesma transacao', async () => {
    const s = await setupScene();
    const initialDate = '2026-12-22T23:00:00.000Z';
    const matchingReserveDate = '2027-02-09T00:05:00.000Z';
    const otherReserveDate = '2027-02-16T00:05:00.000Z';
    const groupRoundId = randomUUID();
    const matchingReserveId = randomUUID();
    const nonMatchingReserveId = randomUUID();
    const linkedReserveId = randomUUID();
    const otherChampReserveId = randomUUID();

    await db.query(
      `insert into public.championship_rounds (
         id, championship_id, round, stage, slot_index, team_a_id, team_b_id, scheduled_date, session_id, local_id
       ) values
         ($1, $5, 1, 'group', 1, $6, $7, $8::timestamptz, null, 'g-resched'),
         ($2, $5, 8, 'reserve', 2, null, null, $9::timestamptz, null, 'res-match'),
         ($3, $5, 8, 'reserve', 3, null, null, $10::timestamptz, null, 'res-other-date'),
         ($4, $5, 8, 'reserve', 4, $6, $7, $9::timestamptz, $11, 'res-linked')`,
      [
        groupRoundId,
        matchingReserveId,
        nonMatchingReserveId,
        linkedReserveId,
        s.championshipId,
        s.teamAId,
        s.teamBId,
        initialDate,
        matchingReserveDate,
        otherReserveDate,
        s.sessionId,
      ],
    );

    await db.query(
      `insert into public.championship_rounds (
         id, championship_id, round, stage, slot_index, team_a_id, team_b_id, scheduled_date, local_id
       ) values ($1, $2, 8, 'reserve', 2, null, null, $3::timestamptz, 'res-other-champ')`,
      [otherChampReserveId, s.otherChampionshipId, matchingReserveDate],
    );

    const { rows: rejectedReqRows } = await asUser<{ id: string }>(
      s.capA.userId,
      `select * from public.create_championship_request($1, 'reschedule_round', $2, $3, $4::timestamptz, null)`,
      [s.championshipId, s.teamAId, groupRoundId, matchingReserveDate],
    );
    await asUser(
      s.organizer.userId,
      `select * from public.decide_championship_request($1, 'reject')`,
      [rejectedReqRows[0].id],
    );

    const { rows: afterReject } = await db.query<{ skipped: boolean }>(
      'select skipped from public.championship_rounds where id = $1',
      [matchingReserveId],
    );
    assert.equal(afterReject[0].skipped, false);

    const { rows: reqRows } = await asUser<{ id: string }>(
      s.capA.userId,
      `select * from public.create_championship_request($1, 'reschedule_round', $2, $3, $4::timestamptz, null)`,
      [s.championshipId, s.teamAId, groupRoundId, matchingReserveDate],
    );
    await asUser(s.capB.userId, `select * from public.respond_championship_request($1, 'accept')`, [
      reqRows[0].id,
    ]);
    await asUser(
      s.organizer.userId,
      `select * from public.decide_championship_request($1, 'approve')`,
      [reqRows[0].id],
    );

    const { rows: roundsAfter } = await db.query<{
      id: string;
      scheduled_date: Date;
      skipped: boolean;
    }>(
      `select id, scheduled_date, skipped
         from public.championship_rounds
        where id = any($1::uuid[])`,
      [
        [
          groupRoundId,
          matchingReserveId,
          nonMatchingReserveId,
          linkedReserveId,
          otherChampReserveId,
        ],
      ],
    );
    const byId = new Map(roundsAfter.map((r) => [r.id, r]));

    assert.equal(
      new Date(byId.get(groupRoundId)!.scheduled_date).toISOString(),
      matchingReserveDate,
    );
    assert.equal(byId.get(matchingReserveId)!.skipped, true);
    assert.equal(byId.get(nonMatchingReserveId)!.skipped, false);
    assert.equal(byId.get(linkedReserveId)!.skipped, false);
    assert.equal(byId.get(otherChampReserveId)!.skipped, false);
  });

  test('create_championship_request recusa reserva aberta e playoff sem times definidos', async () => {
    const s = await setupScene();
    const openReserveId = randomUUID();
    const unresolvedThirdId = randomUUID();
    const unresolvedFinalId = randomUUID();
    const scheduledDate = '2027-02-09T00:05:00.000Z';
    const proposedDate = '2027-02-23T00:05:00.000Z';

    await db.query(
      `insert into public.championship_rounds (
         id, championship_id, round, stage, slot_index, seed_a, seed_b, team_a_id, team_b_id, scheduled_date, local_id
       ) values
         ($1, $4, 8, 'reserve', 2, null, null, null, null, $5::timestamptz, 'req-open-reserve'),
         ($2, $4, 9, 'third_place', 1, 3, 4, null, null, $5::timestamptz, 'req-open-3rd'),
         ($3, $4, 9, 'final', 2, 1, 2, null, null, $5::timestamptz, 'req-open-final')`,
      [openReserveId, unresolvedThirdId, unresolvedFinalId, s.championshipId, scheduledDate],
    );

    for (const roundId of [openReserveId, unresolvedThirdId, unresolvedFinalId]) {
      await expectCode(
        s.capA.userId,
        `select * from public.create_championship_request($1, 'reschedule_round', $2, $3, $4::timestamptz, null)`,
        [s.championshipId, s.teamAId, roundId, proposedDate],
        '22023',
      );
    }
  });

  test('regressao W.O.: jogo walkover com sets 25x0 nao gera career_events ao finalizar sessao', async () => {
    const s = await setupScene();

    const controlSessionId = randomUUID();
    await db.query(
      `insert into public.sessions (id, owner_id, community_id, name, date, status, type)
       values ($1, $2, $3, 'Sessao Normal Controle', '2026-12-22', 'draft', 'tournament')`,
      [controlSessionId, s.owner, s.communityId],
    );
    const ctrlTeamA = `ctrl-a-${randomUUID().slice(0, 8)}`;
    const ctrlTeamB = `ctrl-b-${randomUUID().slice(0, 8)}`;
    await db.query(
      `insert into public.teams (owner_id, community_id, session_id, name, player_ids, local_id)
       values
         ($1, $2, $3, 'Time A', array[$4::text], $6),
         ($1, $2, $3, 'Time B', array[$5::text], $7)`,
      [
        s.owner,
        s.communityId,
        controlSessionId,
        s.capA.playerId,
        s.capB.playerId,
        ctrlTeamA,
        ctrlTeamB,
      ],
    );
    await db.query(
      `insert into public.games (
         owner_id, community_id, session_id, type, sequence_number, stage,
         team_a_id, team_b_id, score_a, score_b, winner_team_id, loser_team_id, status, metadata, local_id
       ) values (
         $1, $2, $3, 'tournament', 1, 'group',
         $4, $5, 25, 20, $4, $5, 'finished',
         '{"sets":[{"scoreA":25,"scoreB":20},{"scoreA":25,"scoreB":18}]}'::jsonb,
         $6
       )`,
      [
        s.owner,
        s.communityId,
        controlSessionId,
        ctrlTeamA,
        ctrlTeamB,
        `ctrl-g-${randomUUID().slice(0, 8)}`,
      ],
    );
    await db.query(`update public.sessions set status = 'finished' where id = $1`, [
      controlSessionId,
    ]);

    const { rows: controlEvents } = await db.query<{ player_id: string }>(
      `select player_id from public.career_events where session_id = $1`,
      [controlSessionId],
    );
    assert.deepEqual(
      controlEvents.map((r) => r.player_id).sort(),
      [s.capA.playerId, s.capB.playerId].sort(),
      'sessao controle com jogo finished deve gerar career_events para ambos os times',
    );

    const woSessionId = randomUUID();
    await db.query(
      `insert into public.sessions (id, owner_id, community_id, name, date, status, type)
       values ($1, $2, $3, 'Sessao W.O.', '2026-12-29', 'draft', 'tournament')`,
      [woSessionId, s.owner, s.communityId],
    );
    const woTeamA = `wo-a-${randomUUID().slice(0, 8)}`;
    const woTeamB = `wo-b-${randomUUID().slice(0, 8)}`;
    await db.query(
      `insert into public.teams (owner_id, community_id, session_id, name, player_ids, local_id)
       values
         ($1, $2, $3, 'Time A WO', array[$4::text], $6),
         ($1, $2, $3, 'Time B WO', array[$5::text], $7)`,
      [s.owner, s.communityId, woSessionId, s.capA.playerId, s.capB.playerId, woTeamA, woTeamB],
    );
    await db.query(
      `insert into public.games (
         owner_id, community_id, session_id, type, sequence_number, stage,
         team_a_id, team_b_id, score_a, score_b, winner_team_id, loser_team_id, status, metadata, local_id
       ) values (
         $1, $2, $3, 'tournament', 1, 'group',
         $4, $5, 25, 0, $4, $5, 'walkover',
         '{"sets":[{"scoreA":25,"scoreB":0},{"scoreA":25,"scoreB":0}]}'::jsonb,
         $6
       )`,
      [s.owner, s.communityId, woSessionId, woTeamA, woTeamB, `wo-g-${randomUUID().slice(0, 8)}`],
    );
    await db.query(`update public.sessions set status = 'finished' where id = $1`, [woSessionId]);

    const { rows: woEvents } = await db.query<{ player_id: string }>(
      `select player_id from public.career_events where session_id = $1`,
      [woSessionId],
    );
    assert.equal(woEvents.length, 0);

    const { rows: readableByOwner } = await asIdentity(db, s.owner, () =>
      db.query<{ player_id: string }>(
        `select player_id from public.career_events where session_id = $1`,
        [woSessionId],
      ),
    );
    assert.equal(readableByOwner.length, 0);
  });
}
