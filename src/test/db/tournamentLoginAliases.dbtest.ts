import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { Client } from 'pg';
import {
  asIdentity,
  connect,
  isTestDatabaseConfigured,
  rebuildFromMigrations,
  TEST_DATABASE_URL_VAR,
} from './harness';

const MIGRATION_SUFFIX = '_tournament_login_aliases.sql';

if (!isTestDatabaseConfigured()) {
  test(`tournament login aliases requires ${TEST_DATABASE_URL_VAR}`, () => {
    assert.fail(`${TEST_DATABASE_URL_VAR} is not set; run npm run test:db.`);
  });
} else {
  let db: Client;

  test.before(async () => {
    db = await connect();
    const result = await rebuildFromMigrations(db);
    assert.ok(
      result.migrations.some((m) => m.name.endsWith(MIGRATION_SUFFIX)),
      `missing migration ending with ${MIGRATION_SUFFIX}`,
    );
    assert.deepEqual(
      result.failures.filter((f) => f.migration.endsWith(MIGRATION_SUFFIX)),
      [],
    );
  });

  test.after(async () => {
    await db?.end();
  });

  async function createUser(email: string): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      'insert into auth.users (email) values ($1) returning id',
      [email],
    );
    return rows[0].id;
  }

  async function resolveAsServiceRole(alias: string): Promise<string | null> {
    await db.query('begin');
    try {
      await db.query("select set_config('request.jwt.claim.role', 'service_role', true)");
      await db.query('set local role service_role');
      const { rows } = await db.query<{ email: string | null }>(
        'select public.resolve_tournament_login_email($1) as email',
        [alias],
      );
      return rows[0]?.email ?? null;
    } finally {
      await db.query('rollback');
    }
  }

  test('tabela de aliases fica privada em app_private com RLS e sem acesso para anon ou authenticated', async () => {
    const { rows } = await db.query<{ relrowsecurity: boolean }>(
      `select c.relrowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'app_private'
          and c.relname = 'tournament_login_aliases'`,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].relrowsecurity, true);

    for (const role of ['anon', 'authenticated', 'public']) {
      const priv = await db.query<{ allowed: boolean }>(
        `select has_table_privilege($1, 'app_private.tournament_login_aliases', 'SELECT') as allowed`,
        [role],
      );
      assert.equal(priv.rows[0].allowed, false, `${role} must not read tournament_login_aliases`);
    }
  });

  test('resolve_tournament_login_email usa search_path vazio e só é executável por service_role', async () => {
    const { rows } = await db.query<{
      prosecdef: boolean;
      proconfig: string[] | null;
      anon_exec: boolean;
      auth_exec: boolean;
      pub_exec: boolean;
      svc_exec: boolean;
    }>(
      `select p.prosecdef,
              p.proconfig,
              has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec,
              has_function_privilege('public', p.oid, 'EXECUTE') as pub_exec,
              has_function_privilege('service_role', p.oid, 'EXECUTE') as svc_exec
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname = 'resolve_tournament_login_email'`,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].prosecdef, true);
    assert.ok(rows[0].proconfig?.includes('search_path=""'));
    assert.equal(rows[0].anon_exec, false);
    assert.equal(rows[0].auth_exec, false);
    assert.equal(rows[0].pub_exec, false);
    assert.equal(rows[0].svc_exec, true);

    const uid = await createUser(`auth-caller-${randomUUID()}@test.local`);
    await assert.rejects(
      asIdentity(db, uid, () => db.query("select public.resolve_tournament_login_email('lottar')")),
      /permission denied/i,
    );
  });

  test('resolve aliases ativos com normalização, múltiplos aliases por conta e ignora revogados ou vencidos', async () => {
    const victorEmail = `victor-${randomUUID()}@test.local`;
    const carolEmail = `carol-${randomUUID()}@internal.local`;
    const victorId = await createUser(victorEmail);
    const carolId = await createUser(carolEmail);

    await db.query(
      `insert into app_private.tournament_login_aliases (alias, user_id)
       values ('victorc', $1), ('victor', $1), ('carol', $2)`,
      [victorId, carolId],
    );

    assert.equal(await resolveAsServiceRole('victorc'), victorEmail);
    assert.equal(await resolveAsServiceRole('  Victor  '), victorEmail);
    assert.equal(await resolveAsServiceRole('CAROL'), carolEmail);
    assert.equal(await resolveAsServiceRole('desconhecido'), null);

    await db.query(
      `update app_private.tournament_login_aliases set revoked_at = now() where alias = 'victor'`,
    );
    assert.equal(await resolveAsServiceRole('victor'), null);
    assert.equal(await resolveAsServiceRole('victorc'), victorEmail);

    await db.query(
      `update app_private.tournament_login_aliases
          set expires_at = now() - interval '1 minute'
        where alias = 'carol'`,
    );
    assert.equal(await resolveAsServiceRole('carol'), null);

    await assert.rejects(
      db.query(
        `insert into app_private.tournament_login_aliases (alias, user_id) values ('Carol Maiuscula', $1)`,
        [carolId],
      ),
      { code: '23514' },
    );
  });
}
