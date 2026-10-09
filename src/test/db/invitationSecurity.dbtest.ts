import assert from 'node:assert/strict';
import test from 'node:test';
import type { Client } from 'pg';
import { connect, rebuildFromMigrations } from './harness';

let db: Client;
test.before(async () => {
  db = await connect();
  const build = await rebuildFromMigrations(db);
  assert.deepEqual(
    build.failures.filter((f) => f.migration.includes('invitation')),
    [],
  );
});
test.after(async () => {
  await db?.end();
});

const previews = [
  'preview_athlete_signup_invite',
  'preview_pelada_entry',
  'preview_community_entry',
  'preview_athlete_invite_entry',
].sort();

test('prévias públicas são invoker e só delegam às quatro leituras mínimas', async () => {
  const { rows } = await db.query(
    `select p.proname,p.prosecdef,n.nspname from pg_proc p
     join pg_namespace n on n.oid=p.pronamespace
     where n.nspname in ('public','invitation_preview') and p.proname=any($1)
     order by n.nspname,p.proname`,
    [previews],
  );
  assert.deepEqual(
    rows.filter((r) => r.nspname === 'public').map((r) => [r.proname, r.prosecdef]),
    previews.map((name) => [name, false]),
  );
  assert.deepEqual(
    rows.filter((r) => r.nspname === 'invitation_preview').map((r) => [r.proname, r.prosecdef]),
    previews.map((name) => [name, true]),
  );
});

test('a porta de prévia não concede acesso a app_private ou novas escritas', async () => {
  const { rows } = await db.query(
    `select n.nspname,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
     where n.nspname in ('app_private','invitation_preview')
       and has_schema_privilege('anon',n.oid,'USAGE')
       and has_function_privilege('anon',p.oid,'EXECUTE')
     order by n.nspname,p.proname`,
  );
  assert.deepEqual(
    rows,
    previews.map((proname) => ({ nspname: 'invitation_preview', proname })),
  );
  assert.equal(
    (await db.query("select has_schema_privilege('anon','app_private','USAGE') allowed")).rows[0]
      .allowed,
    false,
  );
});

test('toda superfície nova de convite e os comandos tocados usam search_path vazio', async () => {
  const names = [
    ...previews,
    'issue_athlete_signup_invite',
    'revoke_athlete_signup_invite',
    'request_pelada_entry',
    'request_athlete_invite_entry',
    'request_to_join_community',
    'generate_join_code',
    'disable_join_code',
    'handle_new_user',
    'approve_join_request',
    'reject_join_request',
    'remove_community_member',
    'leave_community',
    'set_community_member_role',
    'athlete_signup_eligible',
    'entry_preview',
    'request_invited_membership',
    'reconcile_managed_target_member',
  ];
  const { rows } = await db.query(
    `select n.nspname,p.proname,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
     where n.nspname in ('public','app_private','invitation_preview') and p.proname=any($1)`,
    [names],
  );
  assert.equal(rows.length, names.length + previews.length);
  assert.deepEqual(
    rows.filter((r) => !r.proconfig?.includes('search_path=""')),
    [],
  );
});
