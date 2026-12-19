import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthClient } from './authClient';

test('nome de usuário só instala a sessão autenticada pelo servidor', async () => {
  let installed: unknown;
  const tokens = { access_token: 'test-access', refresh_token: 'test-refresh' };
  const client = createAuthClient(
    {
      setSession: async (value: unknown) => {
        installed = value;
        return { error: null };
      },
    } as never,
    { origin: 'https://panelinha.test' },
    undefined,
    async (username, password, captchaToken) => {
      assert.deepEqual([username, password, captchaToken], ['teste', 'senha-segura', 'captcha']);
      return tokens;
    },
  );
  await client.signIn('teste', 'senha-segura', 'captcha');
  assert.deepEqual(installed, tokens);
});

function fakeAuth(mfa: Record<string, (value?: unknown) => Promise<unknown>>) {
  return { mfa } as never;
}

test('cadastro usa o contexto do convite e callback completo sem código livre', async () => {
  let payload: unknown;
  const client = createAuthClient(
    {
      signUp: async (value: unknown) => {
        payload = value;
        return { error: null };
      },
    } as never,
    { origin: 'https://panelinha.test' },
  );
  await client.signUp('ana@example.com', 'senha-segura', 'Ana', 'ana', {
    captchaToken: 'captcha',
    athleteInviteToken: 'token-seguro',
    returnTo: '/convite/ABC123?pelada=s1#entrada',
    entryIntent: { kind: 'community', code: 'ABC123', sessionId: 's1' },
  });
  assert.deepEqual(payload, {
    email: 'ana@example.com',
    password: 'senha-segura',
    options: {
      data: {
        name: 'Ana',
        username: 'ana',
        athlete_invite_token: 'token-seguro',
        signup_entry_intent: { kind: 'community', code: 'ABC123', sessionId: 's1' },
      },
      captchaToken: 'captcha',
      emailRedirectTo:
        'https://panelinha.test/auth/callback?proxima=%2Fconvite%2FABC123%3Fpelada%3Ds1%23entrada',
    },
  });
});

test('cadastro comum não transmite token e descarta retorno externo', async () => {
  let payload: any;
  const client = createAuthClient(
    {
      signUp: async (value: unknown) => {
        payload = value;
        return { error: null };
      },
    } as never,
    { origin: 'https://panelinha.test' },
  );
  await client.signUp('a@example.com', 'senha-segura', 'Ana', 'ana', { returnTo: '//host' });
  assert.equal(payload.options.emailRedirectTo, 'https://panelinha.test/auth/callback');
  assert.equal(payload.options.data.athlete_invite_token, undefined);
  assert.equal('claim_code' in payload.options.data, false);
});

test('pedido concluído limpa somente a intenção de cadastro', async () => {
  let payload: unknown;
  const client = createAuthClient(
    {
      updateUser: async (value: unknown) => {
        payload = value;
        return { error: null };
      },
    } as never,
    { origin: 'https://panelinha.test' },
  );
  await client.clearSignupIntent();
  assert.deepEqual(payload, { data: { signup_entry_intent: null } });
});

test('Google sign-in uses callback route', async () => {
  let options: unknown;
  const client = createAuthClient(
    {
      signInWithOAuth: async (value: unknown) => {
        options = value;
        return { data: {}, error: null };
      },
    } as never,
    { origin: 'https://panelinha.test' },
  );
  await client.signInWithGoogle();
  assert.deepEqual(options, {
    provider: 'google',
    options: { redirectTo: 'https://panelinha.test/auth/callback' },
  });
});

test('Google identity linking uses the account callback route', async () => {
  let options: unknown;
  const client = createAuthClient(
    {
      linkIdentity: async (value: unknown) => {
        options = value;
        return { data: {}, error: null };
      },
    } as never,
    { origin: 'https://panelinha.test' },
  );
  await client.linkGoogleIdentity();
  assert.deepEqual(options, {
    provider: 'google',
    options: { redirectTo: 'https://panelinha.test/auth/callback' },
  });
});

test('TOTP verification challenges and verifies the selected factor', async () => {
  const calls: unknown[] = [];
  const client = createAuthClient(
    fakeAuth({
      listFactors: async () => ({
        data: { totp: [{ id: 'factor-1', status: 'verified' }] },
        error: null,
      }),
      challenge: async (value) => {
        calls.push(['challenge', value]);
        return { data: { id: 'challenge-1' }, error: null };
      },
      verify: async (value) => {
        calls.push(['verify', value]);
        return { data: {}, error: null };
      },
    }),
    { origin: 'https://panelinha.test' },
  );
  await client.verifyTotp('123456');
  assert.deepEqual(calls, [
    ['challenge', { factorId: 'factor-1' }],
    ['verify', { factorId: 'factor-1', challengeId: 'challenge-1', code: '123456' }],
  ]);
});

test('password sign-in forwards the CAPTCHA token to Supabase', async () => {
  let payload: unknown;
  const client = createAuthClient(
    {
      signInWithPassword: async (value: unknown) => {
        payload = value;
        return { data: {}, error: null };
      },
    } as never,
    { origin: 'https://panelinha.test' },
  );
  await client.signIn('ana@example.com', 'senha-segura', 'captcha-token');
  assert.deepEqual(payload, {
    email: 'ana@example.com',
    password: 'senha-segura',
    options: { captchaToken: 'captcha-token' },
  });
});

test('TOTP verification with an explicit factorId skips the verified-status lookup', async () => {
  const calls: unknown[] = [];
  const client = createAuthClient(
    fakeAuth({
      listFactors: async () => {
        calls.push(['listFactors']);
        return { data: { totp: [] }, error: null };
      },
      challenge: async (value) => {
        calls.push(['challenge', value]);
        return { data: { id: 'challenge-1' }, error: null };
      },
      verify: async (value) => {
        calls.push(['verify', value]);
        return { data: {}, error: null };
      },
    }),
    { origin: 'https://panelinha.test' },
  );
  await client.verifyTotp('123456', 'factor-1');
  assert.deepEqual(calls, [
    ['challenge', { factorId: 'factor-1' }],
    ['verify', { factorId: 'factor-1', challengeId: 'challenge-1', code: '123456' }],
  ]);
});

test('signOutOthers calls auth.signOut with scope "others"', async () => {
  let options: unknown;
  const client = createAuthClient(
    {
      signOut: async (value: unknown) => {
        options = value;
        return { error: null };
      },
    } as never,
    { origin: 'https://panelinha.test' },
  );
  await client.signOutOthers();
  assert.deepEqual(options, { scope: 'others' });
});

test('cadastro comum retorna confirmação à origem sem código de ficha', async () => {
  let payload: unknown;
  const client = createAuthClient(
    {
      signUp: async (value: unknown) => {
        payload = value;
        return { data: {}, error: null };
      },
    } as never,
    { origin: 'https://panelinha.test' },
  );
  await client.signUp('ana@example.com', 'senha-segura', 'Ana', 'ana-voleio');
  assert.deepEqual(payload, {
    email: 'ana@example.com',
    password: 'senha-segura',
    options: {
      data: { name: 'Ana', username: 'ana-voleio' },
      captchaToken: undefined,
      emailRedirectTo: 'https://panelinha.test/auth/callback',
    },
  });
});

test('enrollTotp recovers from a leftover unverified factor', async () => {
  // O Supabase responde 422 ("A factor with the friendly name ... already exists")
  // enquanto existir um fator nao verificado. Com MFA obrigatorio essa tela e o unico
  // caminho para master/programmer/owner/admin, entao sem esta recuperacao a conta
  // fica trancada fora do app.
  const unenrolled: string[] = [];
  let enrollCalls = 0;
  const client = createAuthClient(
    fakeAuth({
      listFactors: async () => ({
        data: {
          all: [
            { id: 'stale-totp', factor_type: 'totp', status: 'unverified' },
            { id: 'live-totp', factor_type: 'totp', status: 'verified' },
            { id: 'a-phone', factor_type: 'phone', status: 'unverified' },
          ],
        },
        error: null,
      }),
      unenroll: async (value?: unknown) => {
        unenrolled.push((value as { factorId: string }).factorId);
        return { data: {}, error: null };
      },
      enroll: async () => {
        enrollCalls += 1;
        if (enrollCalls === 1) {
          return {
            data: null,
            error: { message: 'A factor with the friendly name "" for this user already exists' },
          };
        }
        return { data: { id: 'fresh', totp: { qr_code: 'qr', secret: 'S' } }, error: null };
      },
    }),
    { origin: 'https://panelinha.test' },
  );

  const result = await client.enrollTotp();

  assert.deepEqual(unenrolled, ['stale-totp'], 'only the unverified TOTP factor is removed');
  assert.equal(enrollCalls, 2, 'enroll is retried after the cleanup');
  assert.deepEqual(result, { factorId: 'fresh', qrCode: 'qr', secret: 'S' });
});

test('enrollTotp does not touch existing factors when the first enroll succeeds', async () => {
  let listCalls = 0;
  let unenrollCalls = 0;
  const client = createAuthClient(
    fakeAuth({
      listFactors: async () => {
        listCalls += 1;
        return { data: { all: [] }, error: null };
      },
      unenroll: async () => {
        unenrollCalls += 1;
        return { data: {}, error: null };
      },
      enroll: async () => ({
        data: { id: 'first', totp: { qr_code: 'qr', secret: 'S' } },
        error: null,
      }),
    }),
    { origin: 'https://panelinha.test' },
  );

  const result = await client.enrollTotp();

  assert.equal(listCalls, 0, 'happy path makes no extra API calls');
  assert.equal(unenrollCalls, 0, 'a verified factor is never removed on the happy path');
  assert.deepEqual(result, { factorId: 'first', qrCode: 'qr', secret: 'S' });
});

test('isGoogleEnabled reads the Google provider flag from the auth settings', async () => {
  const enabled = createAuthClient({} as never, { origin: 'https://panelinha.test' }, async () => ({
    external: { google: true, email: true },
  }));
  const disabled = createAuthClient(
    {} as never,
    { origin: 'https://panelinha.test' },
    async () => ({
      external: { google: false, email: true },
    }),
  );

  assert.equal(await enabled.isGoogleEnabled(), true);
  assert.equal(await disabled.isGoogleEnabled(), false);
});

test('isGoogleEnabled answers false when the auth settings cannot be read', async () => {
  const client = createAuthClient({} as never, { origin: 'https://panelinha.test' }, async () => {
    throw new Error('network down');
  });

  assert.equal(await client.isGoogleEnabled(), false);
});
