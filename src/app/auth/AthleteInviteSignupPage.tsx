import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { AthleteInvitePreview, InvitationGateway } from '@shared/types';
import { readAthleteInvite } from '@app/invitationUseCases';
import { locationReturnPath, rememberReturnTo, withReturnTo } from '@app/authReturnTo';
import { AuthForm } from '../../components/account/AuthForm';
import { useAuthSession } from './useAuthSession';
import { routeForAuthState } from './authRoutes';
import { useEntryInvite } from '@hooks/useEntryInvite';
import { EntryInviteView } from '../../components/community/EntryInviteView';
import { manualEntryReturnTo } from '@app/signupEntryIntent';

function AthleteEntryContinuation({
  invitationId,
  gateway,
}: {
  invitationId: string;
  gateway?: InvitationGateway;
}) {
  const { state, busy, request, retry } = useEntryInvite(
    { kind: 'athlete', invitationId },
    gateway,
  );
  return (
    <EntryInviteView
      state={state}
      busy={busy}
      onRequest={() => void request()}
      onRetry={() => void retry()}
    />
  );
}

export function AthleteInviteSignupPage({ gateway }: { gateway?: InvitationGateway }) {
  const { token = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { state, session, authClient } = useAuthSession();
  const [preview, setPreview] = useState<AthleteInvitePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const returnTo = locationReturnPath(location);
  useEffect(() => {
    let active = true;
    setPreview(null);
    setError(null);
    void readAthleteInvite(token, gateway).then((result) => {
      if (!active) return;
      if (result.ok) setPreview(result.value);
      else setError(result.error.message);
    });
    return () => {
      active = false;
    };
  }, [token, gateway, attempt, session?.user?.id]);
  useEffect(() => {
    if (preview?.status !== 'consumedByMe') return;
    if (state.kind !== 'ready' && state.kind !== 'anonymous') {
      const forced = routeForAuthState(state);
      if (forced) {
        rememberReturnTo(returnTo);
        navigate(withReturnTo(forced, returnTo), { replace: true });
      }
    }
  }, [preview, state, navigate, returnTo]);
  const frame = 'mx-auto w-full max-w-md space-y-5 px-4 py-10';
  if (error)
    return (
      <main className={frame}>
        <h1 className="text-xl font-bold">Seu convite</h1>
        <p role="alert">{error}</p>
        <button className="btn btn-primary min-h-11" onClick={() => setAttempt((x) => x + 1)}>
          Tentar de novo
        </button>
      </main>
    );
  if (!preview)
    return (
      <main className={frame}>
        <p role="status">Carregando convite…</p>
      </main>
    );
  if (preview.status === 'invalid')
    return (
      <main className={frame}>
        <h1 className="text-xl font-bold">Este convite não está disponível</h1>
        <p>Peça um novo link para quem te convidou. Sua ficha continua guardada.</p>
        <Link className="btn btn-ghost min-h-11" to="/entrar">
          Entrar na minha conta
        </Link>
      </main>
    );
  if (session && preview.status === 'valid')
    return (
      <main className={frame}>
        <h1 className="text-xl font-bold">Você já tem uma conta</h1>
        <p>
          Este convite é para criar uma conta com a ficha de {preview.playerName}. Para entrar na
          comunidade com sua conta atual, peça o link da comunidade a quem administra.
        </p>
        <Link className="btn btn-primary min-h-11" to="/comunidades">
          Minhas comunidades
        </Link>
      </main>
    );
  if (preview.status === 'consumedByMe')
    if (state.kind === 'ready')
      return <AthleteEntryContinuation invitationId={preview.id} gateway={gateway} />;
  if (preview.status === 'consumedByMe')
    return (
      <main className={frame}>
        <h1 className="text-xl font-bold">Sua conta está vinculada</h1>
        <p>
          {preview.playerName}, sua ficha foi mantida em {preview.communityName}.
        </p>
        <p>Carregando sua entrada na comunidade…</p>
      </main>
    );
  return (
    <main className="min-h-screen bg-base-100 py-8">
      <header className="mx-auto max-w-md space-y-2 px-4 pb-5">
        <h1 className="text-2xl font-bold">Continue com sua ficha</h1>
        <p className="text-lg font-semibold break-words">{preview.playerName}</p>
        <p className="text-sm break-words">{preview.communityName}</p>
        <p className="text-sm text-base-content/75">
          Sua ficha e suas avaliações serão mantidas. Depois do cadastro, enviaremos seu pedido de
          entrada para aprovação.
        </p>
      </header>
      <AuthForm
        mode="signup"
        loading={false}
        googleEnabled={false}
        signupLabel="Criar conta e solicitar entrada"
        signupTo={returnTo}
        signupOptions={{
          returnTo,
          athleteInviteToken: token,
          entryIntent: { kind: 'athlete', invitationId: preview.id },
        }}
        signinTo={withReturnTo('/entrar', manualEntryReturnTo(returnTo))}
        onSignIn={authClient.signIn}
        onGoogle={authClient.signInWithGoogle}
        onForgotPassword={() => navigate('/recuperar-senha')}
        onSignUp={async (...args) => {
          rememberReturnTo(returnTo);
          try {
            await authClient.signUp(...args);
          } catch (err) {
            const fresh = await readAthleteInvite(token, gateway);
            if (fresh.ok && fresh.value.status === 'invalid') {
              setPreview(fresh.value);
              throw new Error('Este convite não está disponível. Peça um novo link.', {
                cause: err,
              });
            }
            throw err;
          }
        }}
      />
    </main>
  );
}
