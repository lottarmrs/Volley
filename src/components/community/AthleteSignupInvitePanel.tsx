import { useRef, useState } from 'react';
import type { InvitationGateway, IssuedAthleteInvite } from '@shared/types';
import { issueAthleteInvite } from '@app/invitationUseCases';
import { shareMessage } from '@logic/share';

export function AthleteSignupInvitePanel({
  communityId,
  playerId,
  canIssue,
  gateway,
}: {
  communityId: string;
  playerId: string;
  canIssue: boolean;
  gateway?: InvitationGateway;
}) {
  const [invite, setInvite] = useState<IssuedAthleteInvite | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!canIssue || !communityId || !playerId) return null;
  const url = invite
    ? `${window.location.origin}/cadastro/atleta/${encodeURIComponent(invite.token)}`
    : '';
  async function generate() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await issueAthleteInvite(communityId, playerId, gateway);
      if (result.ok) {
        setInvite(result.value);
        setConfirm(false);
      } else setError(result.error.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section
      className="space-y-3 border-t border-base-300 pt-5"
      aria-label="Convite pessoal de cadastro"
    >
      <h2 className="text-base font-bold">Convide esta pessoa a criar sua conta</h2>
      <p className="text-sm text-base-content/75">
        O cadastro mantém esta ficha e suas avaliações. A entrada na comunidade precisa de
        aprovação.
      </p>
      {error && (
        <p role="alert" className="text-sm text-error">
          {error}
        </p>
      )}
      {invite ? (
        <>
          <label className="block space-y-1 text-sm">
            <span>Link do convite</span>
            <input readOnly value={url} className="input input-bordered w-full min-h-11" />
          </label>
          <p className="text-sm text-base-content/75">
            Válido até {new Date(invite.expiresAt).toLocaleDateString('pt-BR')}. Uso único.
          </p>
          <button
            type="button"
            className="btn btn-primary min-h-11 w-full"
            disabled={busy}
            onClick={async () => {
              if (lock.current) return;
              lock.current = true;
              setBusy(true);
              try {
                await shareMessage({
                  title: 'Convite pessoal',
                  text: `Crie sua conta para continuar com sua ficha de atleta:\n${url}`,
                });
              } finally {
                lock.current = false;
                setBusy(false);
              }
            }}
          >
            Compartilhar convite
          </button>
          {confirm ? (
            <div className="space-y-2">
              <p className="text-sm">O link anterior deixará de funcionar. Gerar outro?</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  className="btn btn-primary min-h-11"
                  onClick={() => void generate()}
                >
                  Confirmar novo convite
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="btn btn-ghost min-h-11"
                  onClick={() => setConfirm(false)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              className="btn btn-ghost min-h-11"
              onClick={() => setConfirm(true)}
            >
              Gerar novo convite
            </button>
          )}
        </>
      ) : (
        <button
          type="button"
          className="btn btn-primary min-h-11"
          disabled={busy}
          onClick={() => void generate()}
        >
          {busy ? 'Gerando…' : 'Gerar convite'}
        </button>
      )}
    </section>
  );
}
