import { Link } from 'react-router';
import { Clock, Users, Volleyball } from 'lucide-react';
import type { EntryState } from '@app/entryState';
import { clearReturnTo } from '@app/authReturnTo';

export function EntryInviteView({
  state,
  busy,
  onRequest,
  onRetry,
  signupTo,
  signinTo,
  continueTo,
}: {
  state: EntryState;
  busy: boolean;
  onRequest: () => void;
  onRetry: () => void;
  signupTo?: string;
  signinTo?: string;
  continueTo?: string;
}) {
  const frame =
    'mx-auto flex min-h-[60vh] w-full max-w-md flex-col justify-center gap-5 px-4 py-10';
  if (state.kind === 'loading')
    return (
      <div className={frame}>
        <p role="status">Carregando convite…</p>
      </div>
    );
  if (state.kind === 'readError')
    return (
      <div className={frame}>
        <h1 className="text-xl font-bold">Não conseguimos abrir o convite</h1>
        <p role="alert">{state.message}</p>
        <button type="button" className="btn btn-primary min-h-11" onClick={onRetry}>
          Tentar de novo
        </button>
      </div>
    );
  if (state.kind === 'invalid')
    return (
      <div className={frame}>
        <h1 className="text-xl font-bold">Este convite não está disponível</h1>
        <p>Peça um link novo para quem te chamou.</p>
      </div>
    );
  const { preview } = state;
  return (
    <section className={frame}>
      <header className="space-y-2">
        <Users className="size-7 text-primary" aria-hidden />
        <h1 className="text-2xl font-bold break-words">{preview.communityName}</h1>
        {preview.sessionName && (
          <h2 className="text-lg font-semibold break-words">{preview.sessionName}</h2>
        )}
      </header>
      {preview.sessionId && (
        <div className="space-y-2 text-sm">
          {preview.plannedStartAt && (
            <p>
              {new Date(preview.plannedStartAt).toLocaleString('pt-BR', {
                weekday: 'long',
                day: '2-digit',
                month: 'long',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </p>
          )}
          {preview.location && <p>{preview.location}</p>}
          {preview.listStatus && (
            <p>
              {preview.listStatus === 'OPEN'
                ? 'A lista da pelada está aberta.'
                : preview.listStatus === 'DRAFT'
                  ? 'A lista ainda vai abrir.'
                  : 'Lista fechada. A entrada na comunidade não reserva uma vaga.'}
            </p>
          )}
        </div>
      )}
      {state.kind === 'signup' && (
        <div className="space-y-3">
          <p className="text-sm">
            Crie sua conta para solicitar entrada. Quem administra a comunidade aprova seu pedido.
          </p>
          <Link className="btn btn-primary min-h-11 w-full" to={signupTo ?? '/cadastro'}>
            Criar conta e solicitar entrada
          </Link>
          <Link className="btn btn-ghost min-h-11 w-full" to={signinTo ?? '/entrar'}>
            Já tenho conta
          </Link>
        </div>
      )}
      {state.kind === 'canRequest' && (
        <div className="space-y-3">
          <p className="text-sm">
            Para participar, peça entrada na comunidade. Depois da aprovação, você pode entrar na
            lista da pelada.
          </p>
          {state.requestError && (
            <p role="alert" className="text-sm text-error">
              {state.requestError}
            </p>
          )}
          <button
            type="button"
            className="btn btn-primary min-h-11 w-full"
            disabled={busy}
            onClick={onRequest}
          >
            {busy
              ? 'Enviando pedido…'
              : state.requestError
                ? 'Tentar de novo'
                : 'Solicitar entrada'}
          </button>
        </div>
      )}
      {state.kind === 'pending' && (
        <div className="space-y-3">
          <Clock className="size-6 text-primary" aria-hidden />
          <h2 className="text-lg font-bold">Aguardando aprovação</h2>
          <p className="text-sm">
            Seu pedido foi enviado. Quem administra a comunidade precisa aprovar sua entrada.
          </p>
          <button type="button" className="btn btn-ghost min-h-11 w-full" onClick={onRetry}>
            Atualizar
          </button>
        </div>
      )}
      {state.kind === 'member' && (
        <div className="space-y-3">
          <Volleyball className="size-6 text-primary" aria-hidden />
          <h2 className="text-lg font-bold">Sua entrada foi aprovada</h2>
          <Link
            className="btn btn-primary min-h-11 w-full"
            to={continueTo ?? `/comunidades/${encodeURIComponent(preview.communityRouteId)}`}
            onClick={() => clearReturnTo()}
          >
            {preview.sessionId ? 'Ir para a pelada' : 'Ir para a comunidade'}
          </Link>
        </div>
      )}
      {state.kind === 'blocked' && (
        <div className="space-y-2">
          <h2 className="text-lg font-bold">Entrada bloqueada</h2>
          <p className="text-sm">
            Fale com quem administra a comunidade para saber como continuar.
          </p>
        </div>
      )}
      {state.kind === 'unavailable' && (
        <div className="space-y-2">
          <h2 className="text-lg font-bold">
            {preview.unavailableReason === 'cancelled'
              ? 'Esta pelada foi cancelada'
              : preview.unavailableReason === 'finished'
                ? 'Esta pelada já terminou'
                : 'Este link não aceita novos pedidos'}
          </h2>
          <p className="text-sm">Peça a quem te chamou um convite para a próxima pelada.</p>
        </div>
      )}
    </section>
  );
}
