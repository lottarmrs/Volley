import test from 'node:test';
import assert from 'node:assert/strict';
import { createTournamentLoginHandler } from '../../../supabase/functions/tournament-login/handler';

const CONFIG = {
  supabaseUrl: 'https://proj.supabase.co',
  supabaseAnonKey: 'anon-key',
  supabaseServiceRoleKey: 'service-key',
};

function makeRequest(
  body: unknown,
  headers: Record<string, string> = { origin: 'https://panelinhahub.vercel.app' },
) {
  return new Request('https://proj.supabase.co/functions/v1/tournament-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

test('responde preflight CORS para a origem publicada e bloqueia origem estranha', async () => {
  const handler = createTournamentLoginHandler(CONFIG);

  const ok = await handler(
    new Request('https://proj.supabase.co/functions/v1/tournament-login', {
      method: 'OPTIONS',
      headers: { origin: 'https://panelinhahub.vercel.app' },
    }),
  );
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://panelinhahub.vercel.app');
  assert.equal(ok.headers.get('cache-control'), 'no-store');

  const foreign = await handler(
    new Request('https://proj.supabase.co/functions/v1/tournament-login', {
      method: 'OPTIONS',
      headers: { origin: 'https://evil.example' },
    }),
  );
  assert.equal(foreign.headers.get('access-control-allow-origin'), null);
});

test('resolve alias no servidor, autentica no GoTrue e devolve apenas os tokens sem vazar e-mail', async () => {
  const calls: Array<{ url: string; headers: Record<string, string>; body: unknown }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, headers, body });

    if (url.endsWith('/rest/v1/rpc/resolve_tournament_login_email')) {
      return new Response(JSON.stringify('carol@internal.panelinha.local'), { status: 200 });
    }
    if (url.endsWith('/auth/v1/token?grant_type=password')) {
      return new Response(
        JSON.stringify({
          access_token: 'jwt-access',
          refresh_token: 'jwt-refresh',
          user: { id: 'u1', email: 'carol@internal.panelinha.local' },
        }),
        { status: 200 },
      );
    }
    throw new Error(`unexpected fetch ${url}`);
  };

  const handler = createTournamentLoginHandler(CONFIG, fakeFetch);
  const res = await handler(
    makeRequest(
      { username: ' Carol ', password: 'senha-provisoria', captchaToken: 'cap-123' },
      { origin: 'https://panelinhahub.vercel.app', 'x-forwarded-for': '203.0.113.10' },
    ),
  );

  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const json = await res.json();
  assert.deepEqual(json, { access_token: 'jwt-access', refresh_token: 'jwt-refresh' });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].headers.apikey, 'service-key');
  assert.deepEqual(calls[0].body, { p_alias: 'carol' });
  assert.equal(calls[1].headers.apikey, 'anon-key');
  assert.equal(calls[1].headers['x-forwarded-for'], '203.0.113.10');
  assert.deepEqual(calls[1].body, {
    email: 'carol@internal.panelinha.local',
    password: 'senha-provisoria',
    gotrue_meta_security: { captcha_token: 'cap-123' },
  });
});

test('alias desconhecido e senha incorreta devolvem o mesmo 401 sem enumerar contas', async () => {
  const unknownFetch: typeof fetch = async () =>
    new Response(JSON.stringify(null), { status: 200 });
  const unknownRes = await createTournamentLoginHandler(
    CONFIG,
    unknownFetch,
  )(makeRequest({ username: 'ninguem', password: 'senha-qualquer' }));
  assert.equal(unknownRes.status, 401);
  assert.deepEqual(await unknownRes.json(), { error: 'invalid_credentials' });

  const wrongPasswordFetch: typeof fetch = async (input) => {
    if (String(input).includes('resolve_tournament_login_email')) {
      return new Response(JSON.stringify('lottar@example.com'), { status: 200 });
    }
    return new Response(
      JSON.stringify({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }),
      { status: 400 },
    );
  };
  const wrongRes = await createTournamentLoginHandler(
    CONFIG,
    wrongPasswordFetch,
  )(makeRequest({ username: 'lottar', password: 'senha-errada' }));
  assert.equal(wrongRes.status, 401);
  assert.deepEqual(await wrongRes.json(), { error: 'invalid_credentials' });
});

test('propaga 400 de captcha e 429 de limite de tentativas', async () => {
  const captchaFetch: typeof fetch = async (input) => {
    if (String(input).includes('resolve_tournament_login_email')) {
      return new Response(JSON.stringify('nan@internal.panelinha.local'), { status: 200 });
    }
    return new Response(
      JSON.stringify({ error_code: 'captcha_failed', msg: 'captcha verification process failed' }),
      { status: 400 },
    );
  };
  const captchaRes = await createTournamentLoginHandler(
    CONFIG,
    captchaFetch,
  )(makeRequest({ username: 'nan', password: 'senha-valida' }));
  assert.equal(captchaRes.status, 400);
  assert.deepEqual(await captchaRes.json(), { error: 'captcha_failed' });

  const rateFetch: typeof fetch = async (input) => {
    if (String(input).includes('resolve_tournament_login_email')) {
      return new Response(JSON.stringify('sabrina@example.com'), { status: 200 });
    }
    return new Response(JSON.stringify({ msg: 'too many requests' }), { status: 429 });
  };
  const rateRes = await createTournamentLoginHandler(
    CONFIG,
    rateFetch,
  )(makeRequest({ username: 'sabrina', password: 'senha-valida' }));
  assert.equal(rateRes.status, 429);
  assert.deepEqual(await rateRes.json(), { error: 'rate_limited' });
});
