import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { Client } from 'pg';
import { createClient } from '@supabase/supabase-js';
import { test, expect, type Page } from '@playwright/test';
import { API_URL, api, chaveLocal, conta, contas, entrarPelaTela, rpc, totp } from './atores';

test.use({ baseURL: 'http://localhost:3300', trace: 'off' });
const proof = 'docs/verification';
const db = new Client({
  connectionString: 'postgresql://postgres:postgres@127.0.0.1:59322/postgres',
});
test.beforeAll(async () => {
  await db.connect();
  await mkdir(proof, { recursive: true });
});
test.afterAll(async () => {
  await db.end();
});

async function scene() {
  const owner = await api('Organizador');
  const user = (await owner.auth.getUser()).data.user!;
  const tag = randomUUID().slice(0, 8);
  const community = await rpc<string>('Organizador', 'create_community_with_owner', {
    p_name: `Convites ${tag}`,
  });
  await rpc('Organizador', 'set_community_organizer', {
    p_community_id: community,
    p_user_id: user.id,
    p_enabled: true,
  });
  const code = await rpc<string>('Organizador', 'generate_join_code', {
    target_community_id: community,
  });
  const player = randomUUID();
  const { error: playerError } = await owner.from('players').insert({
    id: player,
    owner_id: user.id,
    name: `Convidada ${tag}`,
    nickname: 'Bia preservada',
    gender: 'F',
    primary_position: 'central',
    dominant_hand: 'esquerda',
    attributes: { saque: 7 },
    notes: 'Preservar convite E2E',
  });
  if (playerError) throw playerError;
  const { error: seatError } = await owner
    .from('community_players')
    .insert({ community_id: community, player_id: player, owner_id: user.id, active: true });
  if (seatError) throw seatError;
  const session = randomUUID();
  await rpc('Organizador', 'create_target_session', {
    p_session_id: session,
    p_community_id: community,
    p_session_context: 'COMMUNITY',
    p_play_mode: 'FREE_PLAY',
    p_name: `Pelada ${tag}`,
    p_planned_start_at: null,
    p_planned_end_at: null,
  });
  const window = randomUUID();
  await rpc('Organizador', 'create_registration_window', {
    p_command_id: randomUUID(),
    p_window_id: window,
    p_session_id: session,
    p_capacity: 12,
    p_closes_at: null,
  });
  await rpc('Organizador', 'open_registration', {
    p_command_id: randomUUID(),
    p_window_id: window,
    p_expected_revision: 1,
  });
  const row = await db.query('select local_id from public.communities where id=$1', [community]);
  const route = row.rows[0].local_id || community;
  return {
    community,
    route,
    player,
    session,
    window,
    code,
    tag,
    path: `/comunidades/${route}/sessoes/${session}/inscricao?origem=e2e#lista`,
  };
}

async function issue(s: Awaited<ReturnType<typeof scene>>) {
  return rpc<{ id: string; token: string }>('Organizador', 'issue_athlete_signup_invite', {
    p_community_id: s.community,
    p_player_id: s.player,
  });
}

async function signup(page: Page, email: string, tag: string) {
  await page.locator('#auth-name').fill('Convidada teste');
  await page.locator('#auth-username').fill(`conv-${tag}`);
  await page.locator('#auth-email').fill(email);
  await page.locator('#auth-confirm-email').fill(email);
  await page.locator('#auth-password').fill(`Convite-${randomUUID()}!`);
  const password = await page.locator('#auth-password').inputValue();
  await page.locator('#auth-confirm-password').fill(password);
  await page.locator('form button[type="submit"]').click();
  await expect(page.getByText(/Conta criada com sucesso/)).toBeVisible();
}

async function confirmation(email: string): Promise<string> {
  let result = '';
  await expect
    .poll(
      async () => {
        const list = await (await fetch('http://127.0.0.1:59324/api/v1/messages')).json();
        const message = list.messages?.find((m: { To: { Address: string }[] }) =>
          m.To.some((to) => to.Address === email),
        );
        if (!message) return false;
        const body = await (
          await fetch(`http://127.0.0.1:59324/api/v1/message/${message.ID}`)
        ).json();
        result =
          /href="([^"]*\/auth\/v1\/verify[^\"]*)"/.exec(body.HTML)?.[1]?.replaceAll('&amp;', '&') ??
          '';
        return !!result;
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  return result;
}

test('convite emitido em tela, confirmação em outro navegador, aprovação e mesma pelada', async ({
  browser,
}) => {
  const s = await scene();
  const ownerContext = await browser.newContext({ baseURL: 'http://localhost:3300' });
  const ownerPage = await ownerContext.newPage();
  await entrarPelaTela(ownerPage, 'Organizador');
  await ownerPage.goto(`/comunidades/${s.route}/gestao/convidados?editar=${s.player}`);
  await ownerPage.getByRole('button', { name: 'Gerar convite', exact: true }).click();
  const inviteUrl = await ownerPage.getByLabel('Link do convite').inputValue();
  const signupContext = await browser.newContext({ baseURL: 'http://localhost:3300' });
  const signupPage = await signupContext.newPage();
  await signupPage.goto(`${inviteUrl}?origem=email#ficha`);
  await expect(signupPage.getByText(`Convidada ${s.tag}`, { exact: false })).toBeVisible();
  const email = `conv-${s.tag}@volley.test`;
  await signup(signupPage, email, s.tag);
  const link = await confirmation(email);
  await signupContext.close();
  const athleteContext = await browser.newContext({ baseURL: 'http://localhost:3300' });
  const athletePage = await athleteContext.newPage();
  await athletePage.goto(link);
  await expect(athletePage).toHaveURL(/completar-ficha/);
  await expect(athletePage.getByLabel('Apelido (opcional)')).toHaveValue('Bia preservada');
  await expect(athletePage.getByRole('radio', { name: 'Canhoto', exact: true })).toBeChecked();
  await athletePage.getByLabel('Altura (cm)').fill('178');
  await athletePage.getByRole('button', { name: /continuar/i }).click();
  await expect(athletePage.getByRole('heading', { name: 'Aguardando aprovação' })).toBeVisible();
  expect(new URL(athletePage.url()).search).toBe('?origem=email');
  expect(new URL(athletePage.url()).hash).toBe('#ficha');
  const identity = (await db.query('select id from auth.users where email=$1', [email])).rows[0].id;
  const member = (
    await db.query(
      'select id,status from public.community_members where community_id=$1 and user_id=$2',
      [s.community, identity],
    )
  ).rows;
  expect(member).toHaveLength(1);
  expect(member[0].status).toBe('pending');
  expect(
    (await db.query('select id from public.players where user_id=$1', [identity])).rows,
  ).toEqual([{ id: s.player }]);
  await athletePage.screenshot({ path: `${proof}/convites-real-pendente.png`, fullPage: true });
  await ownerPage.goto(`/comunidades/${s.route}/gestao`);
  await ownerPage.getByRole('button', { name: /aprovar/i }).click();
  await expect
    .poll(
      async () =>
        (await db.query('select status from public.community_members where id=$1', [member[0].id]))
          .rows[0].status,
    )
    .toBe('active');
  await athletePage.getByRole('button', { name: 'Atualizar' }).click();
  await expect(
    athletePage.getByRole('heading', { name: 'Sua entrada foi aprovada' }),
  ).toBeVisible();
  await athletePage.goto(s.path);
  await expect(athletePage.getByRole('button', { name: /quero jogar/i })).toBeVisible();
  expect(new URL(athletePage.url()).search).toBe('?origem=e2e');
  expect(new URL(athletePage.url()).hash).toBe('#lista');
  expect(
    (
      await db.query(
        'select count(*)::int n from public.registration_entries where registration_window_id=$1',
        [s.window],
      )
    ).rows[0].n,
  ).toBe(0);
  await athletePage.screenshot({ path: `${proof}/convites-real-pelada.png`, fullPage: true });
  await athletePage.getByRole('button', { name: /quero jogar/i }).click();
  await expect
    .poll(
      async () =>
        (
          await db.query(
            'select player_id from public.registration_entries where registration_window_id=$1',
            [s.window],
          )
        ).rows,
    )
    .toEqual([{ player_id: s.player }]);
  await athleteContext.close();
  await ownerContext.close();
});

test('cadastro pelo link da pelada conserva query e fragmento ao confirmar em contexto vazio', async ({
  browser,
}) => {
  const s = await scene();
  const signupContext = await browser.newContext({ baseURL: 'http://localhost:3300' });
  const page = await signupContext.newPage();
  await page.goto(s.path);
  await page.getByRole('link', { name: 'Criar conta e solicitar entrada' }).click();
  await expect(page.getByText(`Pelada ${s.tag}`, { exact: true })).toBeVisible();
  const email = `pelada-${s.tag}@volley.test`;
  await signup(page, email, s.tag);
  const link = await confirmation(email);
  await signupContext.close();
  const context = await browser.newContext({ baseURL: 'http://localhost:3300' });
  const resumed = await context.newPage();
  await resumed.goto(link);
  await expect(resumed).toHaveURL(/completar-ficha/);
  await expect(resumed.getByRole('radio', { name: 'Feminino', exact: true })).toBeEnabled();
  await resumed.getByText('Feminino', { exact: true }).click();
  await resumed.getByText('Ponteiro', { exact: true }).first().click();
  await resumed.getByLabel('Altura (cm)').fill('172');
  await resumed.getByText('Destro', { exact: true }).click();
  await resumed.getByRole('button', { name: /continuar/i }).click();
  await expect(resumed.getByRole('heading', { name: 'Aguardando aprovação' })).toBeVisible();
  expect(new URL(resumed.url()).pathname).toBe(new URL(s.path, 'http://localhost:3300').pathname);
  expect(new URL(resumed.url()).search).toBe('?origem=e2e');
  expect(new URL(resumed.url()).hash).toBe('#lista');
  const identity = (await db.query('select id from auth.users where email=$1', [email])).rows[0].id;
  const members = (
    await db.query(
      'select id,status from public.community_members where community_id=$1 and user_id=$2',
      [s.community, identity],
    )
  ).rows;
  expect(members).toHaveLength(1);
  expect(members[0].status).toBe('pending');
  await rpc('Organizador', 'approve_join_request', { p_member_id: members[0].id });
  await resumed.getByRole('button', { name: 'Atualizar' }).click();
  await expect(resumed.getByRole('button', { name: /quero jogar/i })).toBeVisible();
  expect(
    (
      await db.query(
        'select count(*)::int n from public.registration_entries where registration_window_id=$1',
        [s.window],
      )
    ).rows[0].n,
  ).toBe(0);
  await resumed.screenshot({ path: `${proof}/convites-real-cadastro-pelada.png`, fullPage: true });
  await context.close();
});

test('revogação na tela e corrida real do Auth mantêm um único consumidor', async ({ browser }) => {
  const s = await scene();
  const old = await issue(s);
  const fresh = await issue(s);
  const context = await browser.newContext({ baseURL: 'http://localhost:3300' });
  const page = await context.newPage();
  await page.goto(`/cadastro/atleta/${old.token}`);
  await expect(
    page.getByRole('heading', { name: 'Este convite não está disponível' }),
  ).toBeVisible();
  await page.screenshot({ path: `${proof}/convites-real-revogado.png`, fullPage: true });
  const clients = [0, 1].map(() =>
    createClient(API_URL, chaveLocal('PUBLISHABLE_KEY'), { auth: { persistSession: false } }),
  );
  const results = await Promise.all(
    clients.map((client, i) =>
      client.auth.signUp({
        email: `race-${s.tag}-${i}@volley.test`,
        password: `Race-${randomUUID()}!`,
        options: { data: { athlete_invite_token: fresh.token, name: 'Corrida' } },
      }),
    ),
  );
  expect(results.filter((r) => !r.error)).toHaveLength(1);
  expect(results.filter((r) => r.error)).toHaveLength(1);
  expect(results.find((r) => r.error)?.error?.message).toMatch(/database error saving new user/i);
  expect(
    (
      await db.query('select count(*)::int n from auth.users where email like $1', [
        `race-${s.tag}-%`,
      ])
    ).rows[0].n,
  ).toBe(1);
  expect(
    (
      await db.query(
        'select count(*)::int n from public.players where id=$1 and user_id is not null',
        [s.player],
      )
    ).rows[0].n,
  ).toBe(1);
  await context.close();
});

test('conta existente pede manualmente, offline não escreve e perda da resposta retoma pending', async ({
  browser,
}) => {
  const s = await scene();
  const context = await browser.newContext({ baseURL: 'http://localhost:3300' });
  const page = await context.newPage();
  await entrarPelaTela(page, 'Ana');
  await page.goto(s.path);
  await expect(page.getByRole('button', { name: 'Solicitar entrada' })).toBeVisible();
  const ana = (await (await api('Ana')).auth.getUser()).data.user!.id;
  const count = async () =>
    (
      await db.query(
        'select count(*)::int n from public.community_members where community_id=$1 and user_id=$2',
        [s.community, ana],
      )
    ).rows[0].n;
  expect(await count()).toBe(0);
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Solicitar entrada' }).click();
  await expect(page.getByRole('alert')).toContainText(/conexão|offline|pedido/i);
  expect(await count()).toBe(0);
  await context.setOffline(false);
  const transport = await context.newCDPSession(page);
  await transport.send('Network.enable');
  await transport.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 3000,
    downloadThroughput: 100,
    uploadThroughput: 1_000_000,
  });
  let delivered = false;
  page.on('response', (response) => {
    if (response.url().endsWith('/rpc/request_pelada_entry')) delivered = true;
  });
  const inflight = page.waitForRequest((request) =>
    request.url().endsWith('/rpc/request_pelada_entry'),
  );
  await page.getByRole('button', { name: 'Tentar de novo' }).click();
  await inflight;
  await expect.poll(count, { timeout: 20_000, intervals: [20, 50, 100] }).toBe(1);
  expect(delivered).toBe(false);
  await context.close();
  const resumed = await browser.newContext({ baseURL: 'http://localhost:3300' });
  const resumedPage = await resumed.newPage();
  await entrarPelaTela(resumedPage, 'Ana');
  await resumedPage.goto(s.path);
  await expect(resumedPage.getByRole('heading', { name: 'Aguardando aprovação' })).toBeVisible();
  expect(await count()).toBe(1);
  await resumed.close();
});

test('revogado durante o formulário mostra orientação depois da recusa real do Auth', async ({
  browser,
}) => {
  const s = await scene();
  const invitation = await issue(s);
  const context = await browser.newContext({ baseURL: 'http://localhost:3300' });
  const page = await context.newPage();
  await page.goto(`/cadastro/atleta/${invitation.token}`);
  await page.locator('#auth-name').fill('Convite revogado');
  await page.locator('#auth-username').fill(`rev-${s.tag}`);
  const email = `rev-${s.tag}@volley.test`;
  await page.locator('#auth-email').fill(email);
  await page.locator('#auth-confirm-email').fill(email);
  const password = `Revogado-${randomUUID()}!`;
  await page.locator('#auth-password').fill(password);
  await page.locator('#auth-confirm-password').fill(password);
  await rpc('Organizador', 'revoke_athlete_signup_invite', { p_invitation_id: invitation.id });
  const failure = page.waitForResponse((response) => response.url().includes('/auth/v1/signup'));
  await page.locator('form button[type="submit"]').click();
  expect((await failure).status()).toBe(500);
  await expect(
    page.getByRole('heading', { name: 'Este convite não está disponível' }),
  ).toBeVisible();
  expect(
    (await db.query('select count(*)::int n from auth.users where email=$1', [email])).rows[0].n,
  ).toBe(0);
  expect(
    (await db.query('select user_id from public.players where id=$1', [s.player])).rows[0].user_id,
  ).toBeNull();
  await context.close();
});

test('signin manual passa pelo MFA real e retorna à pelada com query e fragmento', async ({
  browser,
}) => {
  const s = await scene();
  const context = await browser.newContext({ baseURL: 'http://localhost:3300' });
  const page = await context.newPage();
  await page.goto(s.path);
  await page.getByRole('link', { name: 'Já tenho conta' }).click();
  await page.locator('#auth-email').fill(conta('Organizador').email);
  await page.locator('#auth-password').fill(contas.senha);
  await page.locator('form button[type="submit"]').click();
  await expect(page).toHaveURL(/confirmar-mfa/);
  await page.locator('#challenge-code').click();
  await page.keyboard.type(totp(conta('Organizador').totpSecret!));
  await page.getByRole('button', { name: /confirmar/i }).click();
  await expect(page.getByRole('button', { name: 'Compartilhar pelada' })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(new URL(s.path, 'http://localhost:3300').pathname);
  expect(new URL(page.url()).searchParams.get('origem')).toBe('e2e');
  expect(new URL(page.url()).searchParams.get('modoEntrada')).toBe('manual');
  expect(new URL(page.url()).hash).toBe('#lista');
  await context.close();
});
