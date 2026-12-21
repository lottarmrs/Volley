# Ligas online, capitães e governança na nuvem (Ciclo 1)

Quarta parte da migração "dados online" (`AGENTS.md` / `docs/superpowers/specs/2026-09-30-peladas-online-design.md`) e pré-requisito estrutural para rodar a liga de 9 semanas em múltiplos celulares sem perda de vínculo nem conflitos do `syncService` legado.

## Problema verificado em produção (2026-12-21)

Uma auditoria do código atual e do banco de produção (`Panelinha`) revelou cinco bloqueadores reais para operar uma liga com vários capitães e organizadores:

1. **Capitães e formação em quadra não persistem no banco:** `public.championship_teams` não possui `captain_player_id` nem `court_positions`, e `championshipCloudService.ts` descarta ambos no upload/download.
2. **Pedidos de remarcação e renomeação vivem só em `localStorage`:** a tabela `public.championship_requests` não existe no Supabase, impedindo que o pedido feito por um capitão apareça para o capitão adversário e para o administrador.
3. **Ligas ainda passam pelo `syncService` legado (debounce 4s / intervalo 5 min):** ao materializar uma rodada logo após criar a liga, `round.cloudId` ou `team.cloudId` podem estar ausentes (`AppShell.tsx`), deixando `team.championshipTeamId` indefinido e fazendo a partida não contar na tabela da liga; edições simultâneas em dois aparelhos sofrem LWW silencioso.
4. **Regras da partida se perdem ao recarregar uma sessão `target`:** `materializeChampionshipRound` cria uma sessão `authority_model = 'target'` (que recusa `UPDATE` direto em `sessions.config`). Sem gravar `tieBreakMethod` e `maxPoints` em `games.metadata` (além de `setTargets`), F5 ou outro celular perdem a regra `direct_3`.
5. **Organizadores sem cargo `admin` tomam erro `42501` em `championship_rounds`:** as policies atuais exigem `role in ('owner', 'admin')` em `championship_rounds`, bloqueando quem possui apenas a responsabilidade `ORGANIZER` (`session.manage`) de vincular uma rodada à sessão ao vivo.

## Escopo e limites

- **Dentro do Ciclo 1:** camada online direta de Ligas (`['ligas', userId]`), Realtime, persistência e RLS de capitães (`captain_player_id`, `court_positions`) e solicitações (`championship_requests`), permissão de `ORGANIZER` para vincular rodadas, preservação de `tieBreakMethod`/`maxPoints`/`setTargets` em `games.metadata`, remoção de Ligas do `syncService.ts` e atualização dos guardas de arquitetura (`legacyExpansionRules.ts` / `currentStateLedger.ts`).
- **Fora do Ciclo 1 (vai no Ciclo 2):** regulamento de 9 semanas (`regulation jsonb`), calendário 2 jogos/noite com trava de folga e janela reserva, pontuação `2×0`/`2×1`, W.O. `25×0 / 25×0`, desempate CBV (`SA`/`PA`) e Semana 9 (`3º×4º` e `1º×2º`).
- **Sem conta:** o modo local (`localStorage`) continua funcionando sem alterações.

## Arquitetura

### 1. Banco de dados, RLS e RPCs (TDD em `.dbtest.ts` antes da migration)

Migration `supabase/migrations/<timestamp>_championship_online_governance.sql`:

1. **Colunas em `public.championship_teams`:**
   - `captain_player_id uuid references public.players(id) on delete set null`
   - `court_positions jsonb not null default '{}'::jsonb`
   - Índice em `captain_player_id`.
2. **Tabela `public.championship_requests`:**
   - `id uuid primary key default gen_random_uuid()`
   - `championship_id uuid not null references public.championships(id) on delete cascade`
   - `kind text not null check (kind in ('reschedule_round', 'rename_team'))`
   - `status text not null default 'pending' check (status in ('pending', 'accepted', 'approved', 'rejected'))`
   - `requested_by_user_id uuid references auth.users(id) on delete set null` (sempre gravado pela RPC via `auth.uid()`, permitindo exclusão de conta sem quebrar FK)
   - `requested_by_player_id uuid references public.players(id) on delete set null`
   - `requested_by_team_id uuid not null references public.championship_teams(id) on delete cascade`
   - `round_id uuid references public.championship_rounds(id) on delete cascade`
   - `proposed_date timestamptz`
   - `proposed_team_name text`
   - `accepted_by_user_id uuid references auth.users(id) on delete set null`
   - `accepted_by_captain_id uuid references public.players(id) on delete set null`
   - `approved_by_user_id uuid references auth.users(id) on delete set null`
   - `created_at timestamptz not null default now()`
   - `updated_at timestamptz not null default now()`
   - Constraints de integridade:
     - `kind = 'reschedule_round'` exige `round_id is not null and proposed_date is not null`
     - `kind = 'rename_team'` exige `nullif(btrim(proposed_team_name), '') is not null`
     - FK composta `(championship_id, requested_by_team_id) references public.championship_teams(championship_id, id) on delete cascade` (reutilizando `championship_teams_championship_id_id_key` de `20260726120000_championship_integrity.sql`)
     - Constraint `unique (championship_id, id)` em `public.championship_rounds` + FK composta `(championship_id, round_id) references public.championship_rounds(championship_id, id) on delete cascade` (`MATCH SIMPLE`) garantindo que nenhum pedido aponte para rodada de outra liga
   - RLS habilitado; `revoke all from public, anon`; `grant select to authenticated`; policy de `SELECT` para membros ativos da comunidade da liga. Nenhuma escrita direta na tabela: todas as transições passam por RPCs `SECURITY DEFINER` com `set search_path = ''`, `revoke all from public, anon` e `grant execute to authenticated`.
3. **RPCs transacionais (`set search_path = ''`):**
   - `public.set_championship_team_court_positions(p_team_id uuid, p_court_positions jsonb)`: autoriza o capitão do time (`public.player_is_linked_to_current_user(captain_player_id)`), `owner`/`admin` da comunidade ou quem tem `session.manage`. Atualiza somente `court_positions` e `updated_at`.
   - `public.link_championship_round_to_session(p_round_id uuid, p_session_id uuid)`: autoriza `owner`/`admin` ou quem tem `session.manage` (`ORGANIZER`) na comunidade da liga; valida que a sessão pertence à mesma comunidade e vincula `championship_rounds.session_id = p_session_id`.
   - `public.reschedule_championship_round(p_round_id uuid, p_scheduled_date timestamptz)`: autoriza `owner`/`admin` ou `session.manage` (`ORGANIZER`); valida `session_id is null` e atualiza `scheduled_date` + `updated_at`.
   - `public.create_championship_request(p_championship_id uuid, p_kind text, p_requested_by_team_id uuid, p_round_id uuid default null, p_proposed_date timestamptz default null, p_proposed_team_name text default null) returns public.championship_requests`: autoriza apenas o capitão do `p_requested_by_team_id` ou `owner`/`admin`; para `reschedule_round`, valida que a rodada pertence à liga, ainda não tem `session_id` e envolve `p_requested_by_team_id`.
   - `public.respond_championship_request(p_request_id uuid, p_action text) returns public.championship_requests`: `p_action in ('accept', 'reject')`; exige `status = 'pending'`; para `reschedule_round`, exige ser o **capitão do time adversário** da rodada (ou `owner`/`admin`); grava `status`, `accepted_by_user_id` e `accepted_by_captain_id`.
   - `public.decide_championship_request(p_request_id uuid, p_action text) returns public.championship_requests`: `p_action in ('approve', 'reject')`; exige `owner`/`admin` ou `session.manage` (`ORGANIZER`); exige `status in ('pending', 'accepted')`; ao aprovar `reschedule_round`, revalida `round.session_id is null` sob lock `for update`, atualiza `championship_rounds.scheduled_date = proposed_date` e marca `status = 'approved'`; ao aprovar `rename_team`, atualiza `championship_teams.name = btrim(proposed_team_name)` e marca `status = 'approved'`.
4. **Realtime:** incluir `public.championships`, `public.championship_teams`, `public.championship_rounds` e `public.championship_requests` na publicação `supabase_realtime`.

### 2. Regras da partida preservadas na nuvem

- `materializeRound` (`src/application/championshipUseCases.ts`) grava no `game.metadata`:
  - `setTargets`: array de alvos por set (legado `[15]`; no Ciclo 2 passa a ler `championship.regulation.setTargets`)
  - `tieBreakMethod`: `'direct_3' | 'win_by_2'`
  - `maxPoints`: alvo padrão do set
- `mapGameToDb` / `mapDbToGame` (`src/infra/supabase/operationalCloudService.ts`) preservam esses campos dentro de `games.metadata`.
- `useLiveSession.ts`, `TournamentActiveView.tsx` e `SessionActiveView.tsx` usam `currentGame.metadata?.tieBreakMethod ?? session.config?.tieBreakMethod` e `currentGame.metadata?.maxPoints ?? session.config?.maxPoints` ao avaliar pontos — sobrevivendo a F5 e a abertura em qualquer aparelho.

### 3. Camada online direta no frontend (`['ligas', userId]`)

Seguindo exatamente o padrão de `src/application/sessionDataQueries.ts`, `src/application/sessionWrites.ts` e `src/hooks/useSessionRealtime.ts`:

- `src/application/queryKeys.ts`: adicionar `ligas: (userId: string) => ['ligas', userId] as const`.
- `src/application/championshipDataQueries.ts`: `ChampionshipBundle` (`championships`, `teams`, `rounds`, `requests`) e `fetchMyChampionships(userId)` lendo direto das 4 tabelas via `championshipCloudService`, traduzindo `communityId` e `playerIds` para os ids canônicos.
- `src/application/championshipWrites.ts`: operações explícitas online com verificação de conectividade (`OFFLINE_MESSAGE`):
  - `createChampionshipOnline` (cria liga → times com `captain_player_id` → rodadas, retornando ids reais da nuvem já gravados)
  - `deleteChampionshipOnline` (soft-delete/delete direto no Supabase)
  - `rescheduleRoundOnline`
  - `linkRoundToSessionOnline` (chama `link_championship_round_to_session`)
  - `setTeamCourtPositionsOnline` (chama `set_championship_team_court_positions`)
  - `createRequestOnline`, `respondRequestOnline`, `decideRequestOnline`
- `src/hooks/useChampionshipRealtime.ts`: assina `postgres_changes` nas 4 tabelas filtradas por `championship_id` (da liga aberta) e chama `queryClient.invalidateQueries({ queryKey: queryKeys.ligas(userId) })` — sem injetar payload direto na UI (`ADR-RT-001`).
- `src/hooks/useChampionships.ts`:
  - Online: lê de `useQuery({ queryKey: queryKeys.ligas(userId), queryFn: ... })`, executa mutações online com atualização/invalidação do cache e limpa as chaves legadas de ligas do `localStorage` no primeiro carregamento online.
  - Offline / sem conta: preserva o armazenamento em `localStorage`.
- `src/infra/supabase/syncService.ts`: remove o upload/download de `championships`, `championshipTeams` e `championshipRounds`, baixando os baselines correspondentes em `src/architecture/legacyExpansionRules.ts` (`AF-FREEZE-001` / `AF-FREEZE-006`) e `src/architecture/currentStateLedger.ts` (mantendo `FROZEN_STORAGE_KEYS` intacto para o modo local sem conta).

### 4. Interface ajustada aos papéis reais

- **`ChampionshipWizardView.tsx`:** "Lançar Liga" passa a ser `async`, exibe estado de envio e erro claro em português caso falhe ou esteja sem conexão, e só navega para `/ligas/:id` após a gravação na nuvem confirmar os UUIDs de liga, times e rodadas.
- **`ChampionshipDetailView.tsx`:**
  - Calcula `myPlayerId` (atleta vinculado à conta logada), `myCaptainTeamIds` (equipes onde `captainPlayerId === myPlayerId`) e `canManageRounds` (`podeAdministrar || canManageSessions`).
  - **Aba Rodadas:** botão de iniciar/abrir partida disponível para `canManageRounds` (inclui `ORGANIZER`).
  - **Aba Elencos:** edição da escalação em quadra (`VolleyballCourtLineup`) liberada para capitão da própria equipe e admins, salvando via `setTeamCourtPositionsOnline`.
  - **Aba Governança:**
    - Formulário de nova solicitação visível apenas para capitães (pré-selecionando a própria equipe e filtrando apenas rodadas não materializadas daquela equipe) e admins.
    - Botão **"Adversário aceita"** / **"Recusar"** visível apenas para o capitão da equipe adversária naquela rodada (ou admin).
    - Botões **"Aprovar e remarcar"** / **"Recusar"** visíveis para admin ou organizador (`canManageRounds`).

## Estratégia de testes e verificação

1. **Postgres real (`src/test/db/championshipOnlineGovernance.dbtest.ts`):**
   - Valida constraints de `championship_teams` e `championship_requests`.
   - Prova RLS negativa e positiva (BOLA): membro comum não cria pedido nem altera formação; capitão cria pedido apenas para o próprio time; capitão do mesmo time não pode auto-aceitar como adversário; capitão adversário aceita/recusa; `ORGANIZER` (não-admin) vincula rodada e aprova remarcação; membro de outra comunidade não lê nem escreve nada; `schemaSecurity.dbtest.ts` segue 100% verde (`search_path = ''`, zero exposição a `anon`).
2. **Unitários:** `championshipWrites.test.ts`, `championshipDataQueries.test.ts`, `championshipCloudService.test.ts`, `championshipUseCases.test.ts`, `legacyExpansionGuard.test.ts`.
3. **UI (`Vitest + RTL`):** `useChampionships.spec.tsx`, `ChampionshipWizardView.spec.tsx`, `ChampionshipDetailView.spec.tsx` (fluxo de papéis: capitão solicitante, capitão adversário, organizador e membro comum).
4. **Produção:** aplicar migration no projeto `Panelinha`, verificar `get_advisors(security)` sem regressões e conferir leitura real nas 4 tabelas.
