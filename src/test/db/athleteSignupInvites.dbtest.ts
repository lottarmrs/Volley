import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import test from 'node:test';
import type { Client } from 'pg';
import { asIdentity, asIdentityCommitting, connect, rebuildFromMigrations } from './harness';

let db: Client;
test.before(async () => {
  db = await connect();
  const build = await rebuildFromMigrations(db);
  assert.deepEqual(
    build.failures.filter((f) => f.migration.includes('athlete_signup_invitations')),
    [],
  );
});
test.after(async () => {
  await db?.end();
});

async function account(client = db, metadata: Record<string, unknown> = {}) {
  const id = randomUUID();
  await client.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)', [
    id,
    `${id}@test.local`,
    { name: 'Conta', username: `u${id.slice(0, 8)}`, ...metadata },
  ]);
  return id;
}

async function scene() {
  const owner = await account();
  const community = (
    await asIdentityCommitting(db, owner, () =>
      db.query('select public.create_community_with_owner($1) id', [`Grupo ${randomUUID()}`]),
    )
  ).rows[0].id;
  const player = randomUUID();
  await db.query(
    "insert into public.players(id,owner_id,name,nickname,gender,height,dominant_hand,primary_position,attributes,notes) values($1,$2,'Atleta convidada','Bia','F',178,'esquerda','central','{\"saque\":82}','Preservar')",
    [player, owner],
  );
  await db.query(
    'insert into public.community_players(community_id,player_id,owner_id) values($1,$2,$3)',
    [community, player, owner],
  );
  return { owner, community, player };
}

async function issue(
  s: Awaited<ReturnType<typeof scene>>,
  user: string | null = s.owner,
  client = db,
) {
  return (
    await asIdentityCommitting(client, user, () =>
      client.query('select public.issue_athlete_signup_invite($1,$2) value', [
        s.community,
        s.player,
      ]),
    )
  ).rows[0].value;
}

async function preview(token: string, user: string | null = null) {
  return (
    await asIdentity(db, user, () =>
      db.query('select public.preview_athlete_signup_invite($1) value', [token]),
    )
  ).rows[0].value;
}

test('dono e admin emitem, outros papéis e anônimo não emitem', async () => {
  const s = await scene();
  assert.ok((await issue(s)).token);
  for (const role of ['admin', 'moderator', 'organizador', 'member']) {
    const user = await account();
    await db.query(
      'insert into public.community_members(community_id,user_id,role,status) values($1,$2,$3,$4)',
      [s.community, user, role, 'active'],
    );
    if (role === 'admin') assert.ok((await issue(s, user)).token);
    else await assert.rejects(issue(s, user), { code: '42501' });
  }
  await assert.rejects(issue(s, null), { code: '42501' });
  await assert.rejects(issue(s, await account()), { code: '42501' });
});

test('token forte só existe no retorno, vence em sete dias e reemissão revoga anterior', async () => {
  const s = await scene();
  const first = await issue(s);
  assert.match(first.token, /^[a-f0-9]{64}$/);
  const row = (
    await db.query(
      "select *,expires_at=created_at+interval '7 days' valid_period from public.athlete_signup_invitations where id=$1",
      [first.id],
    )
  ).rows[0];
  assert.equal(row.valid_period, true);
  assert.equal(row.token_hash, createHash('sha256').update(first.token).digest('hex'));
  assert.equal(JSON.stringify(row).includes(first.token), false);
  const second = await issue(s);
  assert.notEqual(first.token, second.token);
  assert.deepEqual(await preview(first.token), { status: 'invalid' });
  assert.equal((await preview(second.token)).status, 'valid');
});

test('prévia pública revela apenas contexto mínimo e tabelas privadas seguem fechadas', async () => {
  const s = await scene();
  const invitation = await issue(s);
  const result = await preview(invitation.token);
  assert.deepEqual(Object.keys(result).sort(), [
    'community_id',
    'community_name',
    'community_route_id',
    'expires_at',
    'id',
    'player_name',
    'status',
  ]);
  assert.equal(result.player_name, 'Atleta convidada');
  for (const user of [null, await account()]) {
    await assert.rejects(
      asIdentity(db, user, () => db.query('select * from public.athlete_signup_invitations')),
      { code: '42501' },
    );
  }
});

async function snapshot(player: string) {
  return (
    await db.query(
      `select jsonb_build_object(
    'playerId',p.id,'name',p.name,'nickname',p.nickname,'gender',p.gender,'height',p.height,'hand',p.dominant_hand,'position',p.primary_position,'attributes',p.attributes,'notes',p.notes,
    'evaluationIds',(select coalesce(jsonb_agg(e.id order by e.id),'[]') from public.player_evaluation_contributions e where e.player_id=p.id),
    'historyPlayerIds',(select coalesce(jsonb_agg(c.player_id order by c.id),'[]') from public.career_events c where c.player_id=p.id),
    'activeAccountLinks',(select count(*) from public.player_account_links a where a.player_id=p.id and a.status='ACTIVE'),
    'communityStatus',(select status from public.community_members m where m.user_id=p.user_id limit 1)) value from public.players p where p.id=$1`,
      [player],
    )
  ).rows[0].value;
}

test('cadastro promove a mesma ficha, mantém avaliação e história e não aprova participação', async () => {
  const s = await scene();
  await asIdentityCommitting(db, s.owner, () =>
    db.query('select * from public.record_player_evaluation($1,$2,$3,$4,$5,$6)', [
      randomUUID(),
      randomUUID(),
      s.community,
      s.player,
      'v0-legacy-11',
      { saque: 7 },
    ]),
  );
  await db.query(
    "insert into public.career_events(player_id,community_id,type,occurred_at,payload,source_key,contract_version) values($1,$2,'milestone',now(),'{}',$3,1)",
    [s.player, s.community, randomUUID()],
  );
  const before = await snapshot(s.player);
  const invitation = await issue(s);
  const consumer = await account(db, { athlete_invite_token: invitation.token });
  const after = await snapshot(s.player);
  assert.deepEqual(after, before);
  assert.equal(after.activeAccountLinks, 0);
  assert.equal(after.communityStatus, null);
  assert.equal(
    (await db.query('select id from public.players where user_id=$1', [consumer])).rows[0].id,
    s.player,
  );
  assert.equal((await preview(invitation.token, consumer)).status, 'consumedByMe');
  assert.deepEqual(await preview(invitation.token), { status: 'invalid' });
  assert.deepEqual(await preview(invitation.token, await account()), { status: 'invalid' });
  await assert.rejects(
    account(db, { athlete_invite_token: invitation.token }),
    /Convite de atleta inválido/,
  );
});

test('convite inválido faz rollback da conta e não cria ficha substituta', async () => {
  const before = (await db.query('select count(*) from auth.users')).rows[0].count;
  await assert.rejects(
    account(db, { athlete_invite_token: 'inexistente' }),
    /Convite de atleta inválido/,
  );
  assert.equal((await db.query('select count(*) from auth.users')).rows[0].count, before);
});

test('revogar exige administração da comunidade e impede consumo', async () => {
  const s = await scene();
  const invitation = await issue(s);
  await assert.rejects(
    asIdentityCommitting(db, await account(), () =>
      db.query('select public.revoke_athlete_signup_invite($1)', [invitation.id]),
    ),
    { code: '42501' },
  );
  await asIdentityCommitting(db, s.owner, () =>
    db.query('select public.revoke_athlete_signup_invite($1)', [invitation.id]),
  );
  await asIdentityCommitting(db, s.owner, () =>
    db.query('select public.revoke_athlete_signup_invite($1)', [invitation.id]),
  );
  assert.deepEqual(await preview(invitation.token), { status: 'invalid' });
  await assert.rejects(
    account(db, { athlete_invite_token: invitation.token }),
    /Convite de atleta inválido/,
  );
});

test('expiração inclusive no limite impede prévia e consumo', async () => {
  const s = await scene();
  const invitation = await issue(s);
  await db.query('update public.athlete_signup_invitations set expires_at=now() where id=$1', [
    invitation.id,
  ]);
  assert.deepEqual(await preview(invitation.token), { status: 'invalid' });
  await assert.rejects(
    account(db, { athlete_invite_token: invitation.token }),
    /Convite de atleta inválido/,
  );
});

test('ficha inelegível ou vínculo de outra comunidade impede emissão e consumo', async () => {
  for (const mutation of [
    'update public.players set active=false where id=$1',
    'update public.players set deleted_at=now() where id=$1',
    "update public.community_players set status='banned' where player_id=$1",
    'update public.community_players set active=false where player_id=$1',
    'update public.community_players set deleted_at=now() where player_id=$1',
  ]) {
    const s = await scene();
    const invitation = await issue(s);
    await db.query(mutation, [s.player]);
    await assert.rejects(issue(s), /Atleta indisponível/);
    assert.deepEqual(await preview(invitation.token), { status: 'invalid' });
    await assert.rejects(
      account(db, { athlete_invite_token: invitation.token }),
      /Convite de atleta inválido/,
    );
  }
  const a = await scene();
  const b = await scene();
  await assert.rejects(issue({ ...a, player: b.player }), /Atleta indisponível/);
  const linked = (await db.query('select id from public.players where user_id=$1', [a.owner]))
    .rows[0].id;
  await assert.rejects(issue({ ...a, player: linked }), /Atleta indisponível/);
});

test('cadastro comum cria ficha e código antigo não a promove nem gera código novo', async () => {
  const s = await scene();
  await db.query(
    'insert into public.player_claim_codes(player_id,code) values($1,$2) on conflict(player_id) do update set code=excluded.code',
    [s.player, 'OLD12345'],
  );
  const user = await account(db, { claim_code: 'OLD12345' });
  const p = (await db.query('select id from public.players where user_id=$1', [user])).rows[0].id;
  assert.notEqual(p, s.player);
  assert.equal(
    (await db.query('select user_id from public.players where id=$1', [s.player])).rows[0].user_id,
    null,
  );
  const next = await scene();
  assert.equal(
    (
      await db.query('select count(*) from public.player_claim_codes where player_id=$1', [
        next.player,
      ])
    ).rows[0].count,
    '0',
  );
});

test('duas conexões emitem só um convite vigente e consomem a ficha uma vez', async () => {
  const s = await scene();
  const other = await connect();
  try {
    const invitations = await Promise.all([issue(s, s.owner, db), issue(s, s.owner, other)]);
    assert.equal(
      (
        await db.query(
          'select count(*) from public.athlete_signup_invitations where player_id=$1 and revoked_at is null and consumed_at is null',
          [s.player],
        )
      ).rows[0].count,
      '1',
    );
    const current =
      (await preview(invitations[0].token)).status === 'valid' ? invitations[0] : invitations[1];
    const results = await Promise.allSettled([
      account(db, { athlete_invite_token: current.token }),
      account(other, { athlete_invite_token: current.token }),
    ]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
    assert.equal(
      (
        await db.query('select count(*) from public.players where id=$1 and user_id is not null', [
          s.player,
        ])
      ).rows[0].count,
      '1',
    );
  } finally {
    await other.end();
  }
});
