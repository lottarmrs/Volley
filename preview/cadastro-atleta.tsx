import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { InvitationGateway, Player } from '../src/types';
import { AuthSessionContext } from '../src/app/auth/useAuthSession';
import type { AuthSessionContextValue } from '../src/app/auth/useAuthSession';
import { AthleteInviteSignupPage } from '../src/app/auth/AthleteInviteSignupPage';
import { AthleteSignupInvitePanel } from '../src/components/community/AthleteSignupInvitePanel';
import { AthleteProfileForm } from '../src/components/player/AthleteProfileForm';
import { draftFromPlayer } from '../src/domain/athleteProfile';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../src/index.css';

const i = Number(new URLSearchParams(location.search).get('i') ?? 0);
const labels = [
  'Cadastro contextual',
  'Convite inválido',
  'Convite já usado pela própria conta',
  'Conta antiga',
  'Erro de leitura',
  'Gerar convite',
  'Nome longo',
  'Ficha parcial',
];
const auth = {
  state: { kind: i === 2 || i === 3 ? 'ready' : 'anonymous' },
  session: i === 2 || i === 3 ? { user: { id: 'conta' } } : null,
  authClient: { signUp: async () => {}, signIn: async () => {}, signInWithGoogle: async () => {} },
  retry: async () => {},
} as unknown as AuthSessionContextValue;
const gateway: InvitationGateway = {
  previewAthlete: async () => {
    if (i === 4) throw new Error('Falha de conexão');
    if (i === 1) return { status: 'invalid' };
    return {
      status: i === 2 ? 'consumedByMe' : 'valid',
      id: 'i',
      playerName: i === 6 ? 'Beatriz Aparecida de Almeida dos Santos' : 'Bia',
      communityId: 'c',
      communityRouteId: 'grupo',
      communityName:
        i === 6 ? 'Associação Recreativa de Vôlei do Bairro Jardim das Palmeiras' : 'Terça Forte',
      expiresAt: '2026-10-16T18:00:00Z',
    };
  },
  issueAthlete: async () => ({
    id: 'i',
    token: 'exemplo-bancada',
    expiresAt: '2026-10-16T18:00:00Z',
  }),
  revokeAthlete: async () => {},
  previewEntry: async () => ({
    communityId: 'c',
    communityRouteId: 'grupo',
    communityName: 'Terça Forte',
    sessionId: null,
    sessionName: null,
    plannedStartAt: null,
    location: null,
    listStatus: null,
    myStatus: 'pending',
    canRequest: false,
    unavailableReason: null,
  }),
  requestEntry: async () => ({ memberId: 'm', communityId: 'c', status: 'pending' }),
};
export function Partial() {
  const [draft, setDraft] = useState(
    draftFromPlayer({
      nome: 'Bia',
      genero: 'F',
      posicaoPrincipal: 'central',
      maoDominante: 'esquerda',
      apelido: 'Bia',
      posicoesSecundarias: ['ponteiro'],
      status: { lesionado: true, limitacaoFisica: 'Joelho' },
    } as Player),
  );
  return (
    <div className="mx-auto max-w-md space-y-4 p-4">
      <h1 className="text-xl font-bold">Sua ficha de atleta</h1>
      <p>Dados ilustrativos: falta somente a altura.</p>
      <AthleteProfileForm value={draft} onChange={setDraft} />
    </div>
  );
}
createRoot(document.getElementById('bancada')!).render(
  <QueryClientProvider client={new QueryClient()}>
    <AuthSessionContext.Provider value={auth}>
      <MemoryRouter initialEntries={['/cadastro/atleta/bancada']}>
        <div className="bg-base-100 min-h-screen text-base-content">
          <nav className="flex flex-wrap gap-2 p-4" aria-label="Estados da bancada">
            {labels.map((label, index) => (
              <a className="btn btn-ghost min-h-11" href={`?i=${index}`} key={label}>
                {label}
              </a>
            ))}
          </nav>
          {i === 5 ? (
            <div className="mx-auto max-w-md p-4">
              <AthleteSignupInvitePanel communityId="c" playerId="p" canIssue gateway={gateway} />
            </div>
          ) : i === 7 ? (
            <Partial />
          ) : (
            <Routes>
              <Route
                path="/cadastro/atleta/:token"
                element={<AthleteInviteSignupPage gateway={gateway} />}
              />
            </Routes>
          )}
        </div>
      </MemoryRouter>
    </AuthSessionContext.Provider>
  </QueryClientProvider>,
);
