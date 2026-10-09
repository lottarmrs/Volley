import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { Client } from 'pg';
import { asIdentity, asIdentityCommitting, connect, rebuildFromMigrations } from './harness';

let db: Client;
test.before(async () => {
  db = await connect();
  const result = await rebuildFromMigrations(db);
  assert.deepEqual(
    result.failures.filter((f) => f.migration.includes('pelada_entry_links')),
    [],
  );
});
test.after(async () => {
  await db?.end();
});
async function account(metadata = {}) {
  const id = randomUUID();
  await db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)', [
    id,
    `${id}@test.local`,
    metadata,
  ]);
  return id;
}
async function call(user: string | null, name: string, args: unknown[], client = db) {
  return (
    await asIdentityCommitting(client, user, () =>
      client.query(
        `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) value`,
        args,
      ),
    )
  ).rows[0].value;
}
async function scene() {
  const owner = await account();
  const community = await call(owner, 'create_community_with_owner', [`Entrada ${randomUUID()}`]);
  const code = randomUUID().slice(0, 8).toUpperCase();
  const route = `grupo-terca-${randomUUID()}`;
  await db.query('begin');
  await db.query("select set_config('app.community_semantic_write','on',true)");
  await db.query('update public.communities set local_id=$1,join_code=$3 where id=$2', [
    route,
    community,
    code,
  ]);
  await db.query('commit');
  await db.query(
    "insert into public.community_responsibilities(community_id,user_id,responsibility) values($1,$2,'ORGANIZER') on conflict do nothing",
    [community, owner],
  );
  const session = randomUUID();
  await call(owner, 'create_target_session', [
    session,
    community,
    'COMMUNITY',
    'FREE_PLAY',
    'Pelada de terça',
    null,
    null,
  ]);
  const window = randomUUID();
  await asIdentityCommitting(db, owner, () =>
    db.query('select * from public.create_registration_window($1,$2,$3,$4,null)', [
      randomUUID(),
      window,
      session,
      12,
    ]),
  );
  return { owner, community, code, route, session, window };
}
test('prévia pública aceita id local e cloud, confere parentesco e não expõe código ou atletas', async () => {
  const s = await scene();
  for (const ref of [s.route, s.community]) {
    const p = await call(null, 'preview_pelada_entry', [ref, s.session]);
    assert.equal(p.community_id, s.community);
    assert.equal(p.community_route_id, s.route);
    assert.equal(p.session_id, s.session);
    assert.equal(p.can_request, true);
    assert.equal(p.my_status, null);
    assert.deepEqual(Object.keys(p).sort(), [
      'can_request',
      'community_id',
      'community_name',
      'community_route_id',
      'list_status',
      'location',
      'my_status',
      'planned_start_at',
      'session_id',
      'session_name',
      'unavailable_reason',
    ]);
    assert.equal(p.planned_start_at, null);
    assert.equal(p.list_status, 'DRAFT');
  }
  const other = await scene();
  assert.equal(await call(null, 'preview_pelada_entry', [other.route, s.session]), null);
  assert.equal(await call(null, 'preview_community_entry', [s.code, other.session]), null);
  assert.equal(
    (await call(null, 'preview_community_entry', [s.code, s.session])).session_id,
    s.session,
  );
  assert.equal((await call(null, 'preview_community_entry', [s.code, null])).session_id, null);
  for (const table of ['communities', 'sessions', 'players']) {
    const r = await asIdentity(db, null, () => db.query(`select * from public.${table}`)).catch(
      (e) => e,
    );
    assert.ok(r.code === '42501' || r.rowCount === 0);
  }
});
test('pedido é idempotente, somente pending e aprovação continua criando vínculo e elenco', async () => {
  const s = await scene();
  const user = await account();
  const a = await call(user, 'request_pelada_entry', [s.session]);
  const b = await call(user, 'request_pelada_entry', [s.session]);
  assert.deepEqual(a, b);
  assert.equal(a.status, 'pending');
  assert.equal(
    (await call(user, 'preview_pelada_entry', [s.route, s.session])).my_status,
    'pending',
  );
  assert.equal(
    (
      await db.query(
        "select count(*) from public.player_account_links where user_id=$1 and status='ACTIVE'",
        [user],
      )
    ).rows[0].count,
    '0',
  );
  assert.equal(
    (
      await db.query(
        'select count(*) from public.registration_entries where registration_window_id=$1',
        [s.window],
      )
    ).rows[0].count,
    '0',
  );
  await call(s.owner, 'approve_join_request', [a.member_id]);
  const active = await call(user, 'request_pelada_entry', [s.session]);
  assert.equal(active.member_id, a.member_id);
  assert.equal(active.status, 'active');
  assert.equal(
    (
      await db.query(
        "select count(*) from public.player_account_links where user_id=$1 and status='ACTIVE'",
        [user],
      )
    ).rows[0].count,
    '1',
  );
});
test('anônimo não pede; recusa e convite administrativo não são reabertos por nenhuma porta', async () => {
  const s = await scene();
  await assert.rejects(call(null, 'request_pelada_entry', [s.session]), { code: '42501' });
  for (const status of ['rejected', 'invited']) {
    const user = await account();
    await db.query(
      'insert into public.community_members(community_id,user_id,role,status) values($1,$2,$3,$4)',
      [s.community, user, 'member', status],
    );
    const p = await call(user, 'preview_pelada_entry', [s.route, s.session]);
    assert.equal(p.can_request, false);
    assert.equal(p.unavailable_reason, 'blocked');
    await assert.rejects(call(user, 'request_pelada_entry', [s.session]), { code: '42501' });
    await assert.rejects(call(user, 'request_to_join_community', [s.code]), { code: '42501' });
    assert.equal(
      (
        await db.query(
          'select status from public.community_members where community_id=$1 and user_id=$2',
          [s.community, user],
        )
      ).rows[0].status,
      status,
    );
  }
});
test('convite desativado e pelada cancelada recusam quem está de fora; membro mantém acesso', async () => {
  const s = await scene();
  const user = await account();
  await call(s.owner, 'disable_join_code', [s.community]);
  assert.equal(
    (await call(null, 'preview_pelada_entry', [s.route, s.session])).unavailable_reason,
    'disabled',
  );
  assert.equal(
    (await call(s.owner, 'preview_pelada_entry', [s.route, s.session])).my_status,
    'active',
  );
  assert.equal((await call(s.owner, 'request_pelada_entry', [s.session])).status, 'active');
  await assert.rejects(call(user, 'request_pelada_entry', [s.session]), { code: '42501' });
  await call(s.owner, 'generate_join_code', [s.community]);
  await asIdentityCommitting(db, s.owner, () =>
    db.query('select * from public.cancel_target_session($1,$2,$3,$4)', [
      randomUUID(),
      s.session,
      1,
      'Cancelada',
    ]),
  );
  assert.equal(
    (await call(user, 'preview_pelada_entry', [s.route, s.session])).unavailable_reason,
    'cancelled',
  );
  await assert.rejects(call(user, 'request_pelada_entry', [s.session]), { code: '42501' });
});
test('gerar e desativar código funcionam na comunidade target sem abrir escrita genérica', async () => {
  const s = await scene();
  const code = await call(s.owner, 'generate_join_code', [s.community]);
  assert.match(code, /^[A-Z0-9]{8}$/);
  await call(s.owner, 'disable_join_code', [s.community]);
  assert.equal(
    (await db.query('select join_code from public.communities where id=$1', [s.community])).rows[0]
      .join_code,
    null,
  );
  await assert.rejects(
    asIdentityCommitting(db, s.owner, () =>
      db.query("update public.communities set name='Ataque' where id=$1", [s.community]),
    ),
    { code: '42501' },
  );
});
test('banimento no elenco impede pedido mesmo sem participação', async () => {
  const s = await scene();
  const user = await account();
  const player = (await db.query('select id from public.players where user_id=$1', [user])).rows[0]
    .id;
  await db.query(
    "insert into public.community_players(community_id,player_id,owner_id,status) values($1,$2,$3,'banned')",
    [s.community, player, s.owner],
  );
  assert.equal(
    (await call(user, 'preview_pelada_entry', [s.route, s.session])).unavailable_reason,
    'blocked',
  );
  await assert.rejects(call(user, 'request_to_join_community', [s.code]), { code: '42501' });
});
test('convite consumido só permite entrada da conta consumidora e sobrevive à expiração', async () => {
  const s = await scene();
  const player = randomUUID();
  await db.query("insert into public.players(id,owner_id,name) values($1,$2,'Convidada')", [
    player,
    s.owner,
  ]);
  await db.query(
    'insert into public.community_players(community_id,player_id,owner_id) values($1,$2,$3)',
    [s.community, player, s.owner],
  );
  const inv = await call(s.owner, 'issue_athlete_signup_invite', [s.community, player]);
  const consumer = await account({ athlete_invite_token: inv.token });
  await db.query('update public.athlete_signup_invitations set expires_at=now() where id=$1', [
    inv.id,
  ]);
  await call(s.owner, 'disable_join_code', [s.community]);
  for (const actor of [null, await account()]) {
    assert.equal(await call(actor, 'preview_athlete_invite_entry', [inv.id]), null);
    await assert.rejects(call(actor, 'request_athlete_invite_entry', [inv.id]), { code: '42501' });
  }
  assert.equal((await call(consumer, 'preview_athlete_invite_entry', [inv.id])).can_request, true);
  const receipt = await call(consumer, 'request_athlete_invite_entry', [inv.id]);
  assert.equal(receipt.status, 'pending');
  await call(s.owner, 'approve_join_request', [receipt.member_id]);
  assert.equal(
    (await db.query('select id from public.players where user_id=$1', [consumer])).rows[0].id,
    player,
  );
  assert.equal(
    (
      await db.query(
        "select count(*) from public.player_account_links where player_id=$1 and status='ACTIVE'",
        [player],
      )
    ).rows[0].count,
    '1',
  );
});
test('concorrência e retomada devolvem um recibo sem duplicar participação', async () => {
  const s = await scene();
  const user = await account();
  const other = await connect();
  try {
    const receipts = await Promise.all([
      call(user, 'request_pelada_entry', [s.session]),
      call(user, 'request_pelada_entry', [s.session], other),
    ]);
    assert.deepEqual(receipts[0], receipts[1]);
    assert.deepEqual(await call(user, 'request_pelada_entry', [s.session]), receipts[0]);
    assert.equal(
      (
        await db.query(
          'select count(*) from public.community_members where community_id=$1 and user_id=$2',
          [s.community, user],
        )
      ).rows[0].count,
      '1',
    );
  } finally {
    await other.end();
  }
});
