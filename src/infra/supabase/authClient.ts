import { isSupabaseConfigured, supabase, supabaseKey, supabaseUrl } from '../../lib/supabaseClient';

import type { AuthClient, MfaEnrollment } from '@app/authClient';
import { withReturnTo } from '@app/authReturnTo';
export type { AuthClient, MfaEnrollment };

type AuthSettings = { external?: Record<string, boolean> };

async function signInByUsername(username: string, password: string, captchaToken?: string) {
  const response = await fetch(`${supabaseUrl}/functions/v1/tournament-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: supabaseKey ?? '' },
    body: JSON.stringify({ username, password, captchaToken }),
    cache: 'no-store',
    redirect: 'error',
  });
  if (response.status === 429) throw new Error('Muitas tentativas. Aguarde um minuto.');
  if (response.status === 401) throw new Error('Usuário ou senha incorretos.');
  if (response.status === 400) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    if (body?.error === 'captcha_failed') {
      throw new Error('Confirme que você não é um robô e tente de novo.');
    }
    throw new Error('Usuário ou senha incorretos.');
  }
  if (!response.ok) throw new Error('Não foi possível entrar agora. Tente novamente.');
  const { access_token, refresh_token } = await response.json();
  if (!access_token || !refresh_token) throw new Error('Não foi possível iniciar a sessão.');
  return { access_token, refresh_token };
}

async function fetchAuthSettings(): Promise<AuthSettings> {
  const response = await fetch(`${supabaseUrl}/auth/v1/settings`, {
    headers: { apikey: supabaseKey ?? '' },
  });
  if (!response.ok) throw new Error(`auth settings responded ${response.status}`);
  return response.json();
}

export function createAuthClient(
  auth: typeof supabase.auth,
  location: Pick<Location, 'origin'> = window.location,
  loadAuthSettings: () => Promise<AuthSettings> = fetchAuthSettings,
  usernameLogin = signInByUsername,
): AuthClient {
  const fail = (error: { message: string } | null) => {
    if (error) throw error;
  };
  return {
    async getSession() {
      const { data, error } = await auth.getSession();
      fail(error);
      return data.session;
    },
    onSessionChange(listener) {
      const { data } = auth.onAuthStateChange((_event, session) => listener(session));
      return () => data.subscription.unsubscribe();
    },
    async signIn(email, password, captchaToken) {
      if (!email.includes('@')) {
        const tokens = await usernameLogin(email.trim().toLowerCase(), password, captchaToken);
        const { error } = await auth.setSession(tokens);
        fail(error);
        return;
      }
      const { error } = await auth.signInWithPassword({
        email,
        password,
        options: { captchaToken },
      });
      fail(error);
    },
    async signUp(email, password, name, username, options = {}) {
      const { error } = await auth.signUp({
        email,
        password,
        options: {
          data: {
            name,
            username,
            ...(options.athleteInviteToken
              ? { athlete_invite_token: options.athleteInviteToken }
              : {}),
            ...(options.entryIntent ? { signup_entry_intent: options.entryIntent } : {}),
          },
          captchaToken: options.captchaToken,
          emailRedirectTo: `${location.origin}${withReturnTo('/auth/callback', options.returnTo)}`,
        },
      });
      fail(error);
    },
    async clearSignupIntent() {
      const { error } = await auth.updateUser({ data: { signup_entry_intent: null } });
      fail(error);
    },
    async signInWithGoogle() {
      const { error } = await auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${location.origin}/auth/callback` },
      });
      fail(error);
    },
    async linkGoogleIdentity() {
      const { error } = await auth.linkIdentity({
        provider: 'google',
        options: { redirectTo: `${location.origin}/auth/callback` },
      });
      fail(error);
    },
    async requestPasswordRecovery(email, captchaToken) {
      const { error } = await auth.resetPasswordForEmail(email, {
        redirectTo: `${location.origin}/recuperar-senha`,
        captchaToken,
      });
      fail(error);
    },
    async updatePassword(password) {
      const { error } = await auth.updateUser({ password });
      fail(error);
    },
    async getAssuranceLevel() {
      const { data, error } = await auth.mfa.getAuthenticatorAssuranceLevel();
      fail(error);
      return { current: data.currentLevel, next: data.nextLevel };
    },
    async signOut() {
      const { error } = await auth.signOut();
      fail(error);
    },
    async signOutOthers() {
      const { error } = await auth.signOut({ scope: 'others' });
      fail(error);
    },
    async enrollTotp() {
      // O Supabase recusa um segundo fator TOTP com 422 ("A factor with the friendly
      // name ... already exists") enquanto existir um fator nao verificado — sobra de
      // uma configuracao que ninguem terminou. Com MFA obrigatorio esta tela e o unico
      // caminho para master/programmer/owner/admin, entao esse 422 trancaria a conta
      // fora do app. Um fator nao verificado nao protege nada, entao ele e descartado
      // e o enroll refeito. Fatores verificados nunca sao tocados.
      let { data, error } = await auth.mfa.enroll({ factorType: 'totp' });
      if (error) {
        const existing = await auth.mfa.listFactors();
        fail(existing.error);
        for (const factor of existing.data.all) {
          if (factor.factor_type === 'totp' && factor.status !== 'verified') {
            // Falha aqui e ignorada: a limpeza e idempotente e duas chamadas
            // concorrentes disputam o mesmo fator, entao a perdedora recebe
            // "Factor not found". Se a remocao falhar de verdade, o enroll abaixo
            // devolve o erro original e esse sim fica visivel.
            await auth.mfa.unenroll({ factorId: factor.id });
          }
        }
        ({ data, error } = await auth.mfa.enroll({ factorType: 'totp' }));
      }
      fail(error);
      return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
    },
    async verifyTotp(code, factorId) {
      let targetFactorId = factorId;
      if (!targetFactorId) {
        const factors = await auth.mfa.listFactors();
        fail(factors.error);
        const factor = factors.data.totp.find((item) => item.status === 'verified');
        if (!factor) throw new Error('Nenhum fator TOTP verificado.');
        targetFactorId = factor.id;
      }
      const challenge = await auth.mfa.challenge({ factorId: targetFactorId });
      fail(challenge.error);
      const verified = await auth.mfa.verify({
        factorId: targetFactorId,
        challengeId: challenge.data.id,
        code,
      });
      fail(verified.error);
    },
    // Com o provedor desativado, signInWithOAuth nao falha aqui: manda o navegador para uma
    // pagina de erro do Supabase. Na duvida, o botao fica escondido.
    async isGoogleEnabled() {
      try {
        const settings = await loadAuthSettings();
        return settings.external?.google === true;
      } catch {
        return false;
      }
    },
  };
}

const unavailable = new Error('Supabase is not configured.');
const unavailableAuthClient: AuthClient = {
  getSession: async () => null,
  onSessionChange: () => () => {},
  signIn: async () => {
    throw unavailable;
  },
  signUp: async () => {
    throw unavailable;
  },
  clearSignupIntent: async () => {
    throw unavailable;
  },
  signInWithGoogle: async () => {
    throw unavailable;
  },
  linkGoogleIdentity: async () => {
    throw unavailable;
  },
  requestPasswordRecovery: async () => {
    throw unavailable;
  },
  updatePassword: async () => {
    throw unavailable;
  },
  getAssuranceLevel: async () => ({ current: null, next: null }),
  signOut: async () => {},
  signOutOthers: async () => {},
  enrollTotp: async () => {
    throw unavailable;
  },
  verifyTotp: async (_code: string, _factorId?: string) => {
    throw unavailable;
  },
  isGoogleEnabled: async () => false,
};

export const supabaseAuthClient = isSupabaseConfigured
  ? createAuthClient(supabase.auth)
  : unavailableAuthClient;
