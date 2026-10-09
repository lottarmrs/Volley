import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { EntryInviteView } from '../src/components/community/EntryInviteView';
import type { EntryState } from '../src/application/entryState';
import '../src/index.css';
const preview = {
  communityId: 'c',
  communityRouteId: 'grupo-terca',
  communityName: 'Terça Forte',
  sessionId: 's',
  sessionName: 'Pelada de terça',
  plannedStartAt: '2026-10-13T23:00:00Z',
  location: 'Arena Pro',
  listStatus: 'OPEN',
  myStatus: null,
  canRequest: true,
  unavailableReason: null,
};
const states: { name: string; state: EntryState }[] = [
  { name: 'Carregando', state: { kind: 'loading' } },
  { name: 'Visitante', state: { kind: 'signup', preview } },
  { name: 'Conta de fora', state: { kind: 'canRequest', preview } },
  {
    name: 'Pendente',
    state: { kind: 'pending', preview: { ...preview, myStatus: 'pending', canRequest: false } },
  },
  {
    name: 'Aprovado',
    state: { kind: 'member', preview: { ...preview, myStatus: 'active', canRequest: false } },
  },
  {
    name: 'Bloqueado',
    state: {
      kind: 'blocked',
      preview: {
        ...preview,
        myStatus: 'rejected',
        canRequest: false,
        unavailableReason: 'blocked',
      },
    },
  },
  {
    name: 'Cancelada',
    state: {
      kind: 'unavailable',
      preview: { ...preview, canRequest: false, unavailableReason: 'cancelled' },
    },
  },
  {
    name: 'Erro de leitura',
    state: { kind: 'readError', message: 'Não foi possível carregar os dados. Tente de novo.' },
  },
  {
    name: 'Erro no pedido',
    state: {
      kind: 'canRequest',
      preview,
      requestError: 'Não foi possível enviar seu pedido. Tentar de novo',
    },
  },
  {
    name: 'Lista fechada',
    state: { kind: 'canRequest', preview: { ...preview, listStatus: 'CLOSED' } },
  },
  {
    name: 'Terminada',
    state: {
      kind: 'unavailable',
      preview: { ...preview, canRequest: false, unavailableReason: 'finished' },
    },
  },
  {
    name: 'Nome longo',
    state: {
      kind: 'signup',
      preview: {
        ...preview,
        communityName: 'Associação Recreativa de Vôlei do Bairro Jardim das Palmeiras',
        sessionName: 'Encontro de terça-feira para a turma de todas as posições',
      },
    },
  },
  {
    name: 'Convite desativado',
    state: {
      kind: 'unavailable',
      preview: { ...preview, canRequest: false, unavailableReason: 'disabled' },
    },
  },
];
createRoot(document.getElementById('bancada')!).render(
  <MemoryRouter>
    <div className="min-h-screen bg-base-100 text-base-content">
      <nav aria-label="Estados da bancada" className="flex flex-wrap gap-2 p-4">
        {states.map((s, n) => (
          <a key={s.name} className="btn btn-ghost min-h-11" href={`?i=${n}`}>
            {s.name}
          </a>
        ))}
      </nav>
      <EntryInviteView
        state={
          states[Number(new URLSearchParams(location.search).get('i') ?? 0)]?.state ??
          states[0].state
        }
        busy={false}
        onRequest={() => {}}
        onRetry={() => {}}
        signupTo="/cadastro?proxima=pelada"
        signinTo="/entrar?proxima=manual"
        continueTo="/comunidades/grupo-terca/sessoes/s/inscricao"
      />
    </div>
  </MemoryRouter>,
);
