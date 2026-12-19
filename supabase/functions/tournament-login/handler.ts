const USERNAME_PATTERN = /^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$/;
const VERCEL_PREVIEW_ORIGIN = /^https:\/\/panelinhahub(-[a-z0-9-]+)?\.vercel\.app$/;
const LOCAL_DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export interface TournamentLoginConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  allowedOrigins?: string[];
}

function isOriginAllowed(origin: string | null, extraOrigins: string[] = []): origin is string {
  if (!origin) return false;
  if (extraOrigins.includes(origin)) return true;
  return VERCEL_PREVIEW_ORIGIN.test(origin) || LOCAL_DEV_ORIGIN.test(origin);
}

function corsHeaders(origin: string | null, extraOrigins: string[] = []): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
  if (isOriginAllowed(origin, extraOrigins)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(
  status: number,
  payload: Record<string, unknown>,
  headers: Record<string, string>,
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...headers,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

export function createTournamentLoginHandler(
  config: TournamentLoginConfig,
  fetchImpl: typeof fetch = fetch,
) {
  const baseUrl = config.supabaseUrl.replace(/\/+$/, '');
  const extraOrigins = config.allowedOrigins ?? [];

  return async function handleTournamentLogin(req: Request): Promise<Response> {
    const headers = corsHeaders(req.headers.get('origin'), extraOrigins);

    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }
    if (req.method !== 'POST') {
      return jsonResponse(405, { error: 'method_not_allowed' }, headers);
    }
    if (!baseUrl || !config.supabaseAnonKey || !config.supabaseServiceRoleKey) {
      return jsonResponse(500, { error: 'login_unavailable' }, headers);
    }

    let body: { username?: unknown; password?: unknown; captchaToken?: unknown };
    try {
      body = (await req.json()) as {
        username?: unknown;
        password?: unknown;
        captchaToken?: unknown;
      };
    } catch {
      return jsonResponse(401, { error: 'invalid_credentials' }, headers);
    }

    const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const captchaToken =
      typeof body.captchaToken === 'string' && body.captchaToken.trim()
        ? body.captchaToken.trim()
        : undefined;

    if (!USERNAME_PATTERN.test(username) || password.length < 6 || password.length > 128) {
      return jsonResponse(401, { error: 'invalid_credentials' }, headers);
    }

    let lookupRes: Response;
    try {
      lookupRes = await fetchImpl(`${baseUrl}/rest/v1/rpc/resolve_tournament_login_email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: config.supabaseServiceRoleKey,
          Authorization: `Bearer ${config.supabaseServiceRoleKey}`,
        },
        body: JSON.stringify({ p_alias: username }),
      });
    } catch {
      return jsonResponse(502, { error: 'login_unavailable' }, headers);
    }

    if (!lookupRes.ok) {
      return jsonResponse(502, { error: 'login_unavailable' }, headers);
    }

    const email = (await lookupRes.json().catch(() => null)) as unknown;
    if (typeof email !== 'string' || !email.includes('@')) {
      return jsonResponse(401, { error: 'invalid_credentials' }, headers);
    }

    const forwardedFor = req.headers.get('x-forwarded-for');
    const authHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      apikey: config.supabaseAnonKey,
    };
    if (forwardedFor) {
      authHeaders['x-forwarded-for'] = forwardedFor;
    }

    let authRes: Response;
    try {
      authRes = await fetchImpl(`${baseUrl}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          email,
          password,
          ...(captchaToken ? { gotrue_meta_security: { captcha_token: captchaToken } } : {}),
        }),
      });
    } catch {
      return jsonResponse(502, { error: 'login_unavailable' }, headers);
    }

    if (authRes.status === 429) {
      return jsonResponse(429, { error: 'rate_limited' }, headers);
    }

    const authBody = (await authRes.json().catch(() => null)) as Record<string, unknown> | null;

    if (!authRes.ok) {
      if (authRes.status === 400 || authRes.status === 401) {
        const text = JSON.stringify(authBody ?? '');
        if (/captcha/i.test(text)) {
          return jsonResponse(400, { error: 'captcha_failed' }, headers);
        }
        return jsonResponse(401, { error: 'invalid_credentials' }, headers);
      }
      return jsonResponse(502, { error: 'login_unavailable' }, headers);
    }

    const accessToken = typeof authBody?.access_token === 'string' ? authBody.access_token : '';
    const refreshToken = typeof authBody?.refresh_token === 'string' ? authBody.refresh_token : '';
    if (!accessToken || !refreshToken) {
      return jsonResponse(502, { error: 'login_unavailable' }, headers);
    }

    return jsonResponse(200, { access_token: accessToken, refresh_token: refreshToken }, headers);
  };
}
