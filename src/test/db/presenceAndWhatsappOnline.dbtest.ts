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

const TABLES = ['community_presence', 'whatsapp_list_templates', 'whatsapp_list_drafts'] as const;

if (!isTestDatabaseConfigured()) {
  test(`presence and whatsapp online requires ${TEST_DATABASE_URL_VAR}`, () => {
    assert.fail(`${TEST_DATABASE_URL_VAR} is not set; run npm run test:db.`);
  });
} else {
  let db: Client;

  test.before(async () => {
    db = await connect();
    const result = await rebuildFromMigrations(db);
    assert.equal(
      result.failures.filter(({ migration }) => migration.includes('presenca_e_whatsapp_online'))
        .length,
      0,
    );
  });

  test.after(async () => {
    await db?.end();
  });

  async function createUser(label: string): Promise<string> {
    const id = randomUUID();
    const email = `pres-wpp-${label}-${id}@test.local`;
    await db.query('insert into auth.users (id, email) values ($1, $2)', [id, email]);
    await db.query(
      'insert into public.profiles (id, email, name) values ($1, $2, $3) on conflict do nothing',
      [id, email, label],
    );
    return id;
  }

  async function writeAs<T extends QueryResultRow = QueryResultRow>(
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
    await assert.rejects(writeAs(userId, sql, args), (err: { code?: string; message?: string }) => {
      assert.equal(
        err.code,
        expectedCode,
        `expected ${expectedCode}, got ${err.code}: ${err.message}`,
      );
      return true;
    });
  }

  async function setupTargetScene() {
    const owner = await createUser('owner');
    const { rows: communityRows } = await writeAs<{ id: string }>(
      owner,
      'select public.create_community_with_owner($1) as id',
      [`Comunidade ${randomUUID().slice(0, 8)}`],
    );
    const communityId = communityRows[0].id;

    const admin = await createUser('admin');
    await db.query(
      `insert into public.community_memberships (community_id, user_id, role, status)
       values ($1, $2, 'admin', 'active')`,
      [communityId, admin],
    );

    const organizer = await createUser('organizer');
    await db.query(
      `insert into public.community_memberships (community_id, user_id, role, status)
       values ($1, $2, 'member', 'active')`,
      [communityId, organizer],
    );
    await writeAs(owner, 'select public.set_community_organizer($1, $2, true)', [
      communityId,
      organizer,
    ]);

    const member = await createUser('member');
    await db.query(
      `insert into public.community_memberships (community_id, user_id, role, status)
       values ($1, $2, 'member', 'active')`,
      [communityId, member],
    );

    const suspendedMember = await createUser('suspended');
    await db.query(
      `insert into public.community_memberships (community_id, user_id, role, status)
       values ($1, $2, 'member', 'suspended')`,
      [communityId, suspendedMember],
    );

    const outsider = await createUser('outsider');

    const { rows: legacyRows } = await db.query<{ count: string }>(
      `select count(*)::text as count
         from public.community_members
        where community_id = $1 and user_id = any($2::uuid[])`,
      [communityId, [admin, organizer, member]],
    );
    assert.equal(legacyRows[0].count, '0');

    return {
      communityId,
      owner,
      admin,
      organizer,
      member,
      suspendedMember,
      outsider,
    };
  }

  test('community_presence, whatsapp_list_templates e whatsapp_list_drafts estao em supabase_realtime', async () => {
    const { rows } = await db.query<{ tablename: string }>(
      `select tablename from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public'
        order by tablename`,
    );
    const published = rows.map(({ tablename }) => tablename);
    for (const table of TABLES) {
      assert.ok(published.includes(table), `${table} deve estar em supabase_realtime`);
    }
  });

  test('membro ativo target le presenca, templates e rascunhos; membro nao-ativo e de fora nao leem e tomam 42501 no INSERT', async () => {
    const s = await setupTargetScene();

    const { rows: presenceRows } = await writeAs<{ id: string }>(
      s.owner,
      `insert into public.community_presence (owner_id, community_id, date, items)
       values ($1, $2, '2026-12-22', '[]'::jsonb)
       returning id`,
      [s.owner, s.communityId],
    );
    const { rows: templateRows } = await writeAs<{ id: string }>(
      s.owner,
      `insert into public.whatsapp_list_templates (owner_id, community_id, name, title)
       values ($1, $2, 'Modelo Pelada', 'Pelada de Terça')
       returning id`,
      [s.owner, s.communityId],
    );
    const { rows: draftRows } = await writeAs<{ id: string }>(
      s.owner,
      `insert into public.whatsapp_list_drafts (
         owner_id, community_id, title, date, setters_section_title, reserve_section_title
       ) values ($1, $2, 'Rascunho Terça', '2026-12-22', 'LEVANTADORES', 'RESERVAS')
       returning id`,
      [s.owner, s.communityId],
    );

    const memberPresence = await readAs(
      s.member,
      'select id from public.community_presence where community_id = $1',
      [s.communityId],
    );
    const memberTemplates = await readAs(
      s.member,
      'select id from public.whatsapp_list_templates where community_id = $1',
      [s.communityId],
    );
    const memberDrafts = await readAs(
      s.member,
      'select id from public.whatsapp_list_drafts where community_id = $1',
      [s.communityId],
    );
    assert.equal(memberPresence.rowCount, 1);
    assert.equal(memberTemplates.rowCount, 1);
    assert.equal(memberDrafts.rowCount, 1);

    for (const userId of [s.outsider, s.suspendedMember]) {
      const p = await readAs(
        userId,
        'select id from public.community_presence where community_id = $1',
        [s.communityId],
      );
      const t = await readAs(
        userId,
        'select id from public.whatsapp_list_templates where community_id = $1',
        [s.communityId],
      );
      const d = await readAs(
        userId,
        'select id from public.whatsapp_list_drafts where community_id = $1',
        [s.communityId],
      );
      assert.equal(p.rowCount, 0);
      assert.equal(t.rowCount, 0);
      assert.equal(d.rowCount, 0);
    }

    for (const userId of [s.outsider, s.suspendedMember, s.member]) {
      await expectCode(
        userId,
        `insert into public.community_presence (owner_id, community_id, date, items)
         values ($1, $2, '2026-12-23', '[]'::jsonb)`,
        [userId, s.communityId],
        '42501',
      );
      await expectCode(
        userId,
        `insert into public.whatsapp_list_templates (owner_id, community_id, name, title)
         values ($1, $2, 'Hack', 'Hack')`,
        [userId, s.communityId],
        '42501',
      );
      await expectCode(
        userId,
        `insert into public.whatsapp_list_drafts (
           owner_id, community_id, title, date, setters_section_title, reserve_section_title
         ) values ($1, $2, 'Hack', '2026-12-23', 'L', 'R')`,
        [userId, s.communityId],
        '42501',
      );
    }

    const memberUpdP = await writeAs(
      s.member,
      'update public.community_presence set updated_at = now() where id = $1',
      [presenceRows[0].id],
    );
    const memberUpdT = await writeAs(
      s.member,
      'update public.whatsapp_list_templates set updated_at = now() where id = $1',
      [templateRows[0].id],
    );
    const memberUpdD = await writeAs(
      s.member,
      'update public.whatsapp_list_drafts set updated_at = now() where id = $1',
      [draftRows[0].id],
    );
    assert.equal(memberUpdP.rowCount, 0);
    assert.equal(memberUpdT.rowCount, 0);
    assert.equal(memberUpdD.rowCount, 0);
  });

  test('owner, admin e organizer target escrevem suas linhas e preservam isolamento de owner_id e rebaixamento', async () => {
    const s = await setupTargetScene();

    const { rows: ownerTemplate } = await writeAs<{ id: string }>(
      s.owner,
      `insert into public.whatsapp_list_templates (owner_id, community_id, name, title)
       values ($1, $2, 'Dono', 'Titulo Dono')
       returning id`,
      [s.owner, s.communityId],
    );

    const adminUpdOwnerRow = await writeAs(
      s.admin,
      'update public.whatsapp_list_templates set title = $1 where id = $2',
      ['Alterado', ownerTemplate[0].id],
    );
    assert.equal(adminUpdOwnerRow.rowCount, 0);

    const { rows: adminPresence } = await writeAs<{ id: string }>(
      s.admin,
      `insert into public.community_presence (owner_id, community_id, date, items)
       values ($1, $2, '2026-12-24', '[]'::jsonb)
       returning id`,
      [s.admin, s.communityId],
    );
    const { rows: adminTemplate } = await writeAs<{ id: string }>(
      s.admin,
      `insert into public.whatsapp_list_templates (owner_id, community_id, name, title)
       values ($1, $2, 'Admin', 'Titulo Admin')
       returning id`,
      [s.admin, s.communityId],
    );
    const { rows: orgDraft } = await writeAs<{ id: string }>(
      s.organizer,
      `insert into public.whatsapp_list_drafts (
         owner_id, community_id, title, date, setters_section_title, reserve_section_title
       ) values ($1, $2, 'Rascunho Org', '2026-12-25', 'LEVANTADORES', 'RESERVAS')
       returning id`,
      [s.organizer, s.communityId],
    );

    const adminUpdOwn = await writeAs(
      s.admin,
      'update public.whatsapp_list_templates set title = $1 where id = $2',
      ['Titulo Admin 2', adminTemplate[0].id],
    );
    assert.equal(adminUpdOwn.rowCount, 1);

    const orgUpdOwn = await writeAs(
      s.organizer,
      'update public.whatsapp_list_drafts set title = $1 where id = $2',
      ['Rascunho Org 2', orgDraft[0].id],
    );
    assert.equal(orgUpdOwn.rowCount, 1);

    await db.query(
      `update public.community_memberships set role = 'member'
        where community_id = $1 and user_id = $2`,
      [s.communityId, s.admin],
    );
    await writeAs(s.owner, 'select public.set_community_organizer($1, $2, false)', [
      s.communityId,
      s.organizer,
    ]);

    const demotedAdminUpd = await writeAs(
      s.admin,
      'update public.community_presence set updated_at = now() where id = $1',
      [adminPresence[0].id],
    );
    const demotedAdminDel = await writeAs(
      s.admin,
      'delete from public.whatsapp_list_templates where id = $1',
      [adminTemplate[0].id],
    );
    const revokedOrgDel = await writeAs(
      s.organizer,
      'delete from public.whatsapp_list_drafts where id = $1',
      [orgDraft[0].id],
    );
    assert.equal(demotedAdminUpd.rowCount, 0);
    assert.equal(demotedAdminDel.rowCount, 0);
    assert.equal(revokedOrgDel.rowCount, 0);

    await writeAs(s.owner, 'select public.set_community_organizer($1, $2, true)', [
      s.communityId,
      s.organizer,
    ]);
    const restoredOrgDel = await writeAs(
      s.organizer,
      'delete from public.whatsapp_list_drafts where id = $1',
      [orgDraft[0].id],
    );
    assert.equal(restoredOrgDel.rowCount, 1);
  });
}
