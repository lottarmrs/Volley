import { useEffect, useRef, useState } from 'react';
import { ClipboardList, LogOut } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router';
import {
  applyAthleteDraftToOwnPlayer,
  updateMyAthleteProfile,
  readOwnAthleteProfile,
} from '@app/athleteProfileUseCases';
import {
  draftFromPlayer,
  validateAthleteProfile,
  type AthleteProfileDraft,
} from '@domain/athleteProfile';
import type { Player } from '@shared/types';
import { loadFromStorage, saveToStorage, STORAGE_KEYS } from '@storage/localStorageRepository';
import { AthleteProfileForm } from '../../components/player/AthleteProfileForm';
import { useAuthSession } from './useAuthSession';
import { resolveReturnTo } from '@app/authReturnTo';

const VAZIO: AthleteProfileDraft = {
  genero: null,
  posicaoPrincipal: null,
  alturaCm: null,
  maoDominante: null,
  apelido: '',
  posicoesSecundarias: [],
};

function aplicarNaCopiaLocal(userId: string | undefined, draft: AthleteProfileDraft) {
  if (!userId) return;
  const players = loadFromStorage<Player[] | null>(STORAGE_KEYS.players, null);
  if (!Array.isArray(players)) return;
  saveToStorage(STORAGE_KEYS.players, applyAthleteDraftToOwnPlayer(players, userId, draft));
}

export function CompleteAthleteProfilePage() {
  const { retry, session, signOut } = useAuthSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [draft, setDraft] = useState(VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const edited = useRef(false);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setReadError(null);
    void readOwnAthleteProfile().then((result) => {
      if (!active) return;
      if (result.ok) {
        if (result.value && !edited.current)
          setDraft({ ...draftFromPlayer(result.value), apelido: result.value.apelido ?? '' });
      } else setReadError(result.error.message);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [session?.user?.id, attempt]);
  const completo = Object.keys(validateAthleteProfile(draft)).length === 0;

  return (
    <div className="min-h-screen bg-base-100 flex flex-col justify-center items-center p-4 relative overflow-hidden">
      <div className="absolute -top-40 -left-40 w-96 h-96 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -right-40 w-96 h-96 bg-secondary/10 rounded-full blur-3xl pointer-events-none" />

      <div className="card bg-base-200/95 border border-base-300/80 w-full max-w-md shadow-2xl rounded-3xl backdrop-blur-md overflow-hidden p-6 sm:p-8 space-y-6 z-10">
        <div className="text-center">
          <div className="w-12 h-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary mx-auto mb-3 shadow-inner">
            <ClipboardList className="w-6 h-6" />
          </div>
          <h1 className="text-xl uppercase font-black tracking-wider text-base-content">
            Sua ficha de atleta
          </h1>
          <p className="text-xs text-base-content/60 mt-1">
            É com isso que o sorteio monta times equilibrados.
          </p>
        </div>

        {loading && (
          <p role="status" className="text-sm">
            Carregando sua ficha…
          </p>
        )}
        {readError && (
          <div className="space-y-2">
            <p role="alert">{readError}</p>
            <button
              type="button"
              className="btn btn-ghost min-h-11"
              onClick={() => setAttempt((x) => x + 1)}
            >
              Tentar de novo
            </button>
          </div>
        )}
        <AthleteProfileForm
          value={draft}
          onChange={(value) => {
            edited.current = true;
            setDraft(value);
          }}
          serverError={erro}
          disabled={salvando || loading || !!readError}
        />

        <button
          type="button"
          className="btn btn-primary w-full rounded-2xl font-bold uppercase tracking-wider shadow-lg shadow-primary/20 text-sm h-12"
          disabled={!completo || salvando || loading || !!readError}
          onClick={async () => {
            setSalvando(true);
            setErro(null);
            const result = await updateMyAthleteProfile(draft);
            if (!result.ok) {
              setErro(result.error.message);
              setSalvando(false);
              return;
            }
            aplicarNaCopiaLocal(session?.user?.id, draft);
            await retry();
            navigate(
              resolveReturnTo({
                search: location.search,
                locationState: location.state,
                consume: false,
                fallback: '/',
              }),
              { replace: true },
            );
          }}
        >
          Continuar
        </button>

        <div className="text-center pt-1 border-t border-base-300/50">
          <button
            type="button"
            className="btn btn-ghost btn-xs gap-1.5 text-xs text-base-content/50 hover:text-base-content"
            onClick={() => void signOut()}
          >
            <LogOut className="w-3.5 h-3.5" /> Sair da Conta
          </button>
        </div>
      </div>
    </div>
  );
}
