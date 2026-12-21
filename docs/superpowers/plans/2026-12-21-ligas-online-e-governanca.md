# Ligas Online, Capitães e Governança na Nuvem (Ciclo 1) — Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Migrar Ligas para a camada online direta (`TanStack Query ['ligas', userId]` + Realtime), persistir capitães, formação em quadra e solicitações no Supabase com RLS/RPCs reais, liberar vinculação de rodadas para `ORGANIZER`, preservar regras de partida em `games.metadata` e retirar Ligas do `syncService` legado.

**Architecture:** Segue o mesmo padrão da parte 2 (`Peladas online`): Postgres é autoridade única (DDL + RPCs `SECURITY DEFINER` com `set search_path = ''`, TDD contra Docker Postgres `127.0.0.1:55500`); no frontend, `championshipDataQueries.ts` monta um `ChampionshipBundle`, `championshipWrites.ts` executa mutações online explícitas com erro claro em offline (`OFFLINE_MESSAGE`), `useChampionshipRealtime.ts` invalida `queryKeys.ligas(userId)` sem injetar payload (`ADR-RT-001`), e `useChampionships.ts` alterna entre TanStack Query (com conta) e `localStorage` (sem conta).

**Tech Stack:** PostgreSQL / Supabase (RLS, RPCs, Realtime), React 19, TypeScript, TanStack Query, Node test runner + tsx (`test:unit` / `.dbtest.ts`), Vitest + RTL (`test:ui`).

**Spec:** [2026-12-21-ligas-online-e-governanca-design.md](../specs/2026-12-21-ligas-online-e-governanca-design.md)

---

## Mapa de Arquivos

### Banco de dados
- **Criar:** `src/test/db/championshipOnlineGovernance.dbtest.ts` — testes TDD reais contra Postgres (schema, RLS, BOLA, capitães, organizador, pedidos).
- **Criar:** `supabase/migrations/<timestamp>_championship_online_governance.sql` — colunas em `championship_teams`, constraint `unique (championship_id, id)` em `championship_rounds`, tabela `championship_requests`, 6 RPCs `SECURITY DEFINER`, publicação Realtime.

### Tipos e Serviços de Nuvem
- **Modificar:** `src/shared/types/session.ts` — adicionar `tieBreakMethod?`, `maxPoints?`, `hardPointCap?` em `Game['metadata']`.
- **Modificar:** `src/infra/supabase/championshipCloudService.ts` — mapear `captain_player_id` e `court_positions`, adicionar fetch/CRUD online das 4 tabelas e chamadas às 6 RPCs.
- **Criar:** `src/infra/supabase/championshipCloudService.test.ts` — testes unitários dos mappers e RPC wrappers.

### Camada de Aplicação Online & Regras de Partida
- **Modificar:** `src/application/queryKeys.ts` — adicionar `ligas: (userId: string) => ['ligas', userId] as const`.
- **Criar:** `src/application/championshipDataQueries.ts` + `src/application/championshipDataQueries.test.ts` — `ChampionshipBundle`, `assembleChampionshipBundle`, `fetchMyChampionships`.
- **Criar:** `src/application/championshipWrites.ts` + `src/application/championshipWrites.test.ts` — operações online (`createChampionshipOnline`, `deleteChampionshipOnline`, `rescheduleRoundOnline`, `linkRoundToSessionOnline`, `setTeamCourtPositionsOnline`, `createRequestOnline`, `respondRequestOnline`, `decideRequestOnline`).
- **Modificar:** `src/application/championshipUseCases.ts` + `src/application/championshipUseCases.test.ts` — gravar `tieBreakMethod`, `maxPoints` e `setTargets` em `game.metadata` ao materializar rodada.
- **Modificar:** `src/hooks/useLiveSession.ts` — ler `tieBreakMethod`, `maxPoints`, `hardPointCap` com fallback de `currentGame.metadata` → `activeSession.config`.

### Hooks, Shell e Retirada do Sync Legado
- **Criar:** `src/hooks/useChampionshipRealtime.ts` — assina `postgres_changes` nas 4 tabelas filtradas por `championship_id` e invalida `queryKeys.ligas(userId)`.
- **Modificar:** `src/hooks/useChampionships.ts` + **Criar:** `src/hooks/useChampionships.spec.tsx` — modo online (TanStack Query + writes) e modo local (`localStorage`).
- **Modificar:** `src/infra/supabase/syncService.ts`, `src/application/cloudSyncPayload.ts`, `src/hooks/useCloudSync.ts`, `src/app/AppShell.tsx` — remover Ligas do sync legado e integrar `useChampionships` online no shell.
- **Modificar:** `src/architecture/legacyExpansionRules.ts`, `src/architecture/currentStateLedger.ts` — baixar baselines onde `syncService.ts`/`useCloudSync.ts` perderem ocorrências (mantendo `FROZEN_STORAGE_KEYS` intacto).

### Interface por Papel
- **Modificar:** `src/components/championship/ChampionshipWizardView.tsx` + `src/components/championship/ChampionshipWizardView.spec.tsx` — `handleFinish` assíncrono aguardando UUIDs da nuvem, loading e alerta de erro.
- **Modificar:** `src/components/championship/VolleyballCourtLineup.tsx` — permitir edição de posições em quadra (`courtPositions`) para capitão/admin com callback `onSaveCourtPositions`.
- **Modificar:** `src/components/championship/ChampionshipDetailView.tsx` + `src/components/championship/ChampionshipDetailView.spec.tsx` — assinar Realtime da liga aberta, liberar iniciar/abrir partida para `ORGANIZER`, liberar formação e pedidos para capitão do time, aceite/recusa para capitão adversário e aprovação para admin/organizador.

---

### Task 1: TDD do Banco — Colunas, `championship_requests`, RLS e 6 RPCs

**Files:**
- Create: `src/test/db/championshipOnlineGovernance.dbtest.ts`
- Create: `supabase/migrations/<timestamp>_championship_online_governance.sql`

- [ ] **Step 1: Escrever o teste `.dbtest.ts` que falha (RED)**

Criar `src/test/db/championshipOnlineGovernance.dbtest.ts` cobrindo todos os contratos da spec:
1. `championship_teams` aceita `captain_player_id` e `court_positions` (default `{}`).
2. `championship_requests` rejeita: `reschedule_round` sem `round_id`/`proposed_date`; `rename_team` com nome vazio; `round_id` de outra liga; `INSERT`/`UPDATE`/`DELETE` diretos pelo papel `authenticated` (`42501`).
3. `set_championship_team_court_positions`:
   - Capitão vinculado ao time (`player_account_links` `ACTIVE`) consegue salvar `court_positions`.
   - Membro comum da mesma comunidade que não é capitão toma `42501`.
   - `owner`/`admin` e `ORGANIZER` (`session.manage`) conseguem salvar.
4. `link_championship_round_to_session` e `reschedule_championship_round`:
   - Membro comum toma `42501`.
   - `ORGANIZER` (membro com responsabilidade `ORGANIZER`, sem cargo `admin`) consegue remarcar rodada aberta e vincular `session_id` da mesma comunidade.
   - Vincular sessão de outra comunidade falha com `23514` / `42501`.
   - Remarcar rodada já materializada (`session_id is not null`) falha com `22023`.
5. Fluxo completo de governança (`create_championship_request` → `respond_championship_request` → `decide_championship_request`):
   - Membro comum não cria pedido (`42501`).
   - Capitão do Time A cria pedido `reschedule_round` para jogo `A × B`; tentar criar para jogo `C × D` ou em nome do Time B falha com `42501`.
   - Capitão do Time A **não** pode auto-aceitar (`respond_championship_request` falha com `42501`).
   - Capitão do Time B (adversário) aceita (`status = 'accepted'`, `accepted_by_captain_id` preenchido).
   - `ORGANIZER` aprova (`decide_championship_request(..., 'approve')`): atualiza `championship_rounds.scheduled_date` e grava `status = 'approved'`.
   - Tentar aprovar pedido já encerrado (`approved` ou `rejected`) falha com `22023`.
   - Membro de outra comunidade não vê linhas de `championship_requests` (`0` linhas no `SELECT`).

- [ ] **Step 2: Rodar o teste no Docker Postgres para confirmar falha (RED)**

```powershell
$env:VOLLEY_TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:55500/postgres'
node --import tsx --test --test-concurrency=1 src/test/db/championshipOnlineGovernance.dbtest.ts
```
Expected: FAIL (tabela `championship_requests` e colunas/RPCs ainda não existem).

- [ ] **Step 3: Criar a migration via CLI do Supabase**

```powershell
'' | supabase migration new championship_online_governance
```
Implementar a migration com:
- `alter table public.championship_teams add column if not exists captain_player_id uuid references public.players(id) on delete set null, add column if not exists court_positions jsonb not null default '{}'::jsonb;` + índice `championship_teams_captain_player_id_idx`.
- `alter table public.championship_rounds add constraint championship_rounds_championship_id_id_key unique (championship_id, id);`
- `create table public.championship_requests (...)` com FKs compostas `(championship_id, requested_by_team_id)` e `(championship_id, round_id)`, `on delete set null` nas colunas `*_user_id`, checks de `kind`/`status`, RLS (`SELECT` apenas para `public.current_user_has_community_role(c.community_id)`), `revoke all from public, anon`, `grant select to authenticated`.
- 6 RPCs `security definer set search_path = ''`, cada uma com `revoke all from public, anon` e `grant execute to authenticated`:
  - `public.set_championship_team_court_positions(p_team_id uuid, p_court_positions jsonb) returns public.championship_teams`
  - `public.link_championship_round_to_session(p_round_id uuid, p_session_id uuid) returns public.championship_rounds`
  - `public.reschedule_championship_round(p_round_id uuid, p_scheduled_date timestamptz) returns public.championship_rounds`
  - `public.create_championship_request(p_championship_id uuid, p_kind text, p_requested_by_team_id uuid, p_round_id uuid default null, p_proposed_date timestamptz default null, p_proposed_team_name text default null) returns public.championship_requests`
  - `public.respond_championship_request(p_request_id uuid, p_action text) returns public.championship_requests`
  - `public.decide_championship_request(p_request_id uuid, p_action text) returns public.championship_requests`
- Bloco idempotente `do $$ ... $$` adicionando `championships`, `championship_teams`, `championship_rounds`, `championship_requests` à publicação `supabase_realtime` se existir.

- [ ] **Step 4: Rodar o teste novo + `schemaSecurity.dbtest.ts` (GREEN)**

```powershell
$env:VOLLEY_TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:55500/postgres'
node --import tsx --test --test-concurrency=1 src/test/db/championshipOnlineGovernance.dbtest.ts src/test/db/schemaSecurity.dbtest.ts
```
Expected: PASS em todos os cenários e `schemaSecurity.dbtest.ts` 100% verde.

- [ ] **Step 5: Commit do Task 1**

```powershell
git add src/test/db/championshipOnlineGovernance.dbtest.ts supabase/migrations/*_championship_online_governance.sql
git commit -m "feat(db): persiste capitaes, formacao e solicitacoes de liga com RLS e RPCs"
```

---

### Task 2: Preservar Regras da Partida em `games.metadata` e `useLiveSession`

**Files:**
- Modify: `src/shared/types/session.ts`
- Modify: `src/application/championshipUseCases.ts`
- Modify: `src/application/championshipUseCases.test.ts`
- Modify: `src/hooks/useLiveSession.ts`
- Modify: `src/infra/supabase/operationalCloudService.ts` (se necessário; `mapGameToDb` já espalha `local.metadata`)

- [ ] **Step 1: Escrever testes unitários (RED)**

Em `src/application/championshipUseCases.test.ts`, adicionar teste verificando que `materializeRound` grava `game.metadata.tieBreakMethod`, `game.metadata.maxPoints` e `game.setTargets` (e que o round-trip `mapDbToGame(mapGameToDb(game, ...))` preserva esses campos).

- [ ] **Step 2: Rodar teste para confirmar falha (RED)**

```powershell
node --import tsx --test src/application/championshipUseCases.test.ts
```

- [ ] **Step 3: Implementar**

1. Em `src/shared/types/session.ts`, estender `Game['metadata']`:
```ts
  metadata?: {
    court?: string | null;
    notes?: string | null;
    originalTeamAId?: string | null;
    originalTeamBId?: string | null;
    tieBreakMethod?: 'direct_3' | 'win_by_2';
    maxPoints?: number;
    hardPointCap?: number | null;
  };
```
2. Em `src/application/championshipUseCases.ts` (`materializeRound`), incluir `setTargets: [config.maxPoints]` e em `game.metadata`: `tieBreakMethod: config.tieBreakMethod`, `maxPoints: config.maxPoints`, `hardPointCap: config.hardPointCap ?? null`.
3. Em `src/hooks/useLiveSession.ts` (linhas ~214–238 e ~530), substituir os acessos `activeSession.config!.tieBreakMethod!` e `activeSession.config!.maxPoints` por:
```ts
const tieBreakMethod =
  currentGame.metadata?.tieBreakMethod ?? activeSession.config?.tieBreakMethod ?? 'direct_3';
const maxPoints = currentGame.metadata?.maxPoints ?? activeSession.config?.maxPoints ?? 15;
const hardPointCap = currentGame.metadata?.hardPointCap ?? activeSession.config?.hardPointCap;
```
E em `registerWalkover`, permitir usar `game.metadata?.maxPoints ?? activeSession?.config?.maxPoints ?? 15` sem travar quando `activeSession.config` estiver ausente.

- [ ] **Step 4: Rodar testes unitários e UI de sessão ao vivo (GREEN)**

```powershell
node --import tsx --test src/application/championshipUseCases.test.ts
npm run test:ui -- src/hooks/useLiveSession
```

- [ ] **Step 5: Commit do Task 2**

```powershell
git add src/shared/types/session.ts src/application/championshipUseCases.ts src/application/championshipUseCases.test.ts src/hooks/useLiveSession.ts
git commit -m "feat(session): preserva regras da partida em games.metadata com fallback no placar"
```

---

### Task 3: `championshipCloudService.ts` Completo (4 Tabelas + 6 RPCs)

**Files:**
- Modify: `src/infra/supabase/championshipCloudService.ts`
- Create: `src/infra/supabase/championshipCloudService.test.ts`

- [ ] **Step 1: Escrever `src/infra/supabase/championshipCloudService.test.ts` (RED)**

Testar:
- `mapChampionshipTeamToDb` e `mapDbToChampionshipTeam` preservam `captainPlayerId` (`captain_player_id`) e `courtPositions` (`court_positions`).
- `mapDbToChampionshipRequest` traduz snake_case (`requested_by_player_id`, `requested_by_team_id`, `round_id`, `proposed_date`, `proposed_team_name`, `accepted_by_captain_id`, `approved_by_user_id`) para `ChampionshipRequest`.
- `linkRoundToSession` chama RPC `link_championship_round_to_session` (não `.from('championship_rounds').update(...)`).

- [ ] **Step 2: Rodar teste (RED)**

```powershell
node --import tsx --test src/infra/supabase/championshipCloudService.test.ts
```

- [ ] **Step 3: Implementar em `src/infra/supabase/championshipCloudService.ts`**

- Atualizar `mapChampionshipTeamToDb` / `mapDbToChampionshipTeam` com `captain_player_id` e `court_positions`.
- Adicionar `mapDbToChampionshipRequest`.
- Adicionar métodos online de leitura em lote:
  - `fetchAllActive()` (`.is('deleted_at', null)` em `championships`)
  - `fetchAllTeams(championshipCloudIds)` (`.in('championship_id', ...).is('deleted_at', null)`)
  - `fetchAllRounds(championshipCloudIds)` (`.in('championship_id', ...).is('deleted_at', null)`)
  - `fetchAllRequests(championshipCloudIds)` (`.in('championship_id', ...)`)
- Adicionar métodos de escrita e RPC:
  - `softDeleteChampionship(championshipCloudId)` (marca `deleted_at` em `championships`, `championship_teams`, `championship_rounds`)
  - `linkRoundToSession(roundCloudId, sessionCloudId)` via `supabase.rpc('link_championship_round_to_session', ...)`
  - `rescheduleRound(roundCloudId, scheduledDate)` via `supabase.rpc('reschedule_championship_round', ...)`
  - `setRoundSkipped(roundCloudId, skipped)` (update autenticado por admin)
  - `setTeamCourtPositions(teamCloudId, courtPositions)` via `supabase.rpc('set_championship_team_court_positions', ...)`
  - `createRequest(input)` via `supabase.rpc('create_championship_request', ...)`
  - `respondRequest(requestId, action)` via `supabase.rpc('respond_championship_request', ...)`
  - `decideRequest(requestId, action)` via `supabase.rpc('decide_championship_request', ...)`

- [ ] **Step 4: Rodar testes (GREEN)**

```powershell
node --import tsx --test src/infra/supabase/championshipCloudService.test.ts
```

- [ ] **Step 5: Commit do Task 3**

```powershell
git add src/infra/supabase/championshipCloudService.ts src/infra/supabase/championshipCloudService.test.ts
git commit -m "feat(infra): persiste capitaes, quadra e RPCs de governanca em championshipCloudService"
```

---

### Task 4: Camada Online de Dados e Escritas (`queryKeys`, `championshipDataQueries`, `championshipWrites`, `useChampionshipRealtime`)

**Files:**
- Modify: `src/application/queryKeys.ts`
- Create: `src/application/championshipDataQueries.ts`
- Create: `src/application/championshipDataQueries.test.ts`
- Create: `src/application/championshipWrites.ts`
- Create: `src/application/championshipWrites.test.ts`
- Create: `src/hooks/useChampionshipRealtime.ts`

- [ ] **Step 1: Escrever testes unitários (RED)**

1. `src/application/championshipDataQueries.test.ts`:
   - `assembleChampionshipBundle` traduz `communityId`, `championshipId`, `teamAId`, `teamBId`, `playerIds` e `captainPlayerId` para os ids canônicos do app, mantendo `cloudId` real em cada entidade.
   - `assembleChampionshipBundle` filtra registros com `deletedAt`.
2. `src/application/championshipWrites.test.ts`:
   - `createChampionshipOnline`: verifica conectividade (retorna `offlineError(OFFLINE_MESSAGE)` quando offline), traduz `communityId` e `playerIds`/`captainPlayerId` para UUIDs da nuvem, persiste `championship` → `teams` → `rounds` em ordem e retorna `CreatedChampionshipAggregate` com `cloudId` preenchido em todos.
   - `createRequestOnline`, `respondRequestOnline`, `decideRequestOnline`, `setTeamCourtPositionsOnline`, `linkRoundToSessionOnline`, `rescheduleRoundOnline`, `deleteChampionshipOnline`: retornam `appOk` ou `toOnlineError(error)` sem engolir erro `42501`.

- [ ] **Step 2: Rodar testes (RED)**

```powershell
node --import tsx --test src/application/championshipDataQueries.test.ts src/application/championshipWrites.test.ts
```

- [ ] **Step 3: Implementar os 4 arquivos**

- `src/application/queryKeys.ts`: adicionar `ligas: (userId: string) => ['ligas', userId] as const`.
- `src/application/championshipDataQueries.ts`: `ChampionshipBundle`, `emptyChampionshipBundle`, `assembleChampionshipBundle`, `fetchMyChampionships`.
- `src/application/championshipWrites.ts`: funções puras com gateway injetável (padrão de `sessionWrites.ts`) para facilitar testes sem rede.
- `src/hooks/useChampionshipRealtime.ts`: assinar `postgres_changes` em `championships` (`id=eq.<id>`), `championship_teams`, `championship_rounds` e `championship_requests` (`championship_id=eq.<id>`) e chamar `onChange()` (`queryClient.invalidateQueries({ queryKey: queryKeys.ligas(userId) })`).

- [ ] **Step 4: Rodar testes (GREEN)**

```powershell
node --import tsx --test src/application/championshipDataQueries.test.ts src/application/championshipWrites.test.ts
```

- [ ] **Step 5: Commit do Task 4**

```powershell
git add src/application/queryKeys.ts src/application/championshipDataQueries.ts src/application/championshipDataQueries.test.ts src/application/championshipWrites.ts src/application/championshipWrites.test.ts src/hooks/useChampionshipRealtime.ts
git commit -m "feat(app): cria camada online de leitura, escrita e realtime para Ligas"
```

---

### Task 5: Migrar `useChampionships.ts` para Online e Retirar Ligas do `syncService.ts`

**Files:**
- Modify: `src/hooks/useChampionships.ts`
- Create: `src/hooks/useChampionships.spec.tsx`
- Modify: `src/infra/supabase/syncService.ts`
- Modify: `src/infra/supabase/syncService.test.ts` (se cobrir championships)
- Modify: `src/application/cloudSyncPayload.ts`
- Modify: `src/hooks/useCloudSync.ts`
- Modify: `src/app/AppShell.tsx`
- Modify: `src/architecture/legacyExpansionRules.ts`
- Modify: `src/architecture/currentStateLedger.ts`

- [ ] **Step 1: Escrever `src/hooks/useChampionships.spec.tsx` (RED)**

Testar os dois modos de `useChampionships`:
- **Modo local (`online: false`):** lê e grava em `localStorage` como antes.
- **Modo online (`online: true, userId: 'u1'`):** lê de `TanStack Query ['ligas', 'u1']`, limpa as 4 chaves legadas do `localStorage` ao carregar online, executa `createOnline`, `deleteChampionship`, `rescheduleRound`, `setTeamCourtPositions`, `createRequest`, `respondRequest`, `decideRequest` via `championshipWrites` e invalida/atualiza o cache.

- [ ] **Step 2: Rodar teste (RED)**

```powershell
npm run test:ui -- src/hooks/useChampionships.spec.tsx
```

- [ ] **Step 3: Implementar `useChampionships.ts` e retirar Ligas de `syncService.ts`**

1. Atualizar `useChampionships(options?: { online: boolean; userId: string | null; communities: Community[]; players: Player[] })` mantendo API retrocompatível + novos métodos assíncronos que retornam `Promise<AppResult<...>>`:
   - `createOnline(input)`
   - `setTeamCourtPositions(teamId, courtPositions)`
   - `createRequestOnline(input)` / `respondRequestOnline(requestId, action)` / `decideRequestOnline(requestId, action)`
   - `rescheduleRoundOnline(roundId, scheduledDate)`
   - `refresh()`
2. Remover upload/download/merge de `championships`, `championshipTeams`, `championshipRounds` de `src/infra/supabase/syncService.ts`, `src/application/cloudSyncPayload.ts` e `src/hooks/useCloudSync.ts`.
3. Em `src/app/AppShell.tsx`:
   - Passar `{ online: Boolean(auth.user && auth.isSupabaseConfigured), userId: auth.user?.id ?? null, communities: comm.communities, players: play.players }` para `useChampionships(...)`.
   - Em `materializeChampionshipRound`, usar `championships.markRoundMaterialized` + `linkMaterializedRound` com `round.cloudId` já garantido pela camada online (falhando com erro claro se a vinculação retornar erro em vez de engolir silenciosamente).
   - Em `deleteChampionshipAggregate`, aguardar `championships.deleteChampionship(id)`.
4. Rodar `legacyExpansionGuard.test.ts` e ajustar (baixar) os baselines exatos em `src/architecture/legacyExpansionRules.ts` e `src/architecture/currentStateLedger.ts`.

- [ ] **Step 4: Rodar testes afetados + guarda de arquitetura (GREEN)**

```powershell
npm run test:ui -- src/hooks/useChampionships.spec.tsx src/hooks/useCloudSync.spec.tsx
node --import tsx --test src/infra/supabase/syncService.test.ts src/application/cloudSyncUseCases.test.ts src/architecture/legacyExpansionGuard.test.ts
```

- [ ] **Step 5: Commit do Task 5**

```powershell
git add src/hooks/useChampionships.ts src/hooks/useChampionships.spec.tsx src/infra/supabase/syncService.ts src/infra/supabase/syncService.test.ts src/application/cloudSyncPayload.ts src/hooks/useCloudSync.ts src/app/AppShell.tsx src/architecture/legacyExpansionRules.ts src/architecture/currentStateLedger.ts
git commit -m "feat(championship): migra Ligas para TanStack Query online e retira do syncService legado"
```

---

### Task 6: Interface Ajustada aos Papéis Reais (Wizard, Quadra e Detalhe)

**Files:**
- Modify: `src/components/championship/ChampionshipWizardView.tsx`
- Modify: `src/components/championship/ChampionshipWizardView.spec.tsx`
- Modify: `src/components/championship/VolleyballCourtLineup.tsx`
- Modify: `src/components/championship/ChampionshipDetailView.tsx`
- Modify: `src/components/championship/ChampionshipDetailView.spec.tsx`

- [ ] **Step 1: Escrever testes UI (RED)**

1. `ChampionshipWizardView.spec.tsx`:
   - `Lançar Liga` chama `championships.createOnline`, exibe estado de carregamento durante o envio, mostra alerta de erro se falhar (sem navegar) e navega para `/ligas/:id` só quando resolve com `ok: true`.
2. `ChampionshipDetailView.spec.tsx`:
   - `ORGANIZER` (sem cargo `admin`, com `canManageSessions = true`) vê **"Jogar esta partida"** na aba Rodadas e **"Aprovar e remarcar"** / **"Recusar"** na aba Governança.
   - Capitão do Time A vê formulário de remarcação pré-preenchido com o próprio time, **não** vê "Adversário aceita" no próprio pedido e pode editar formação do Time A (mas não do Time B).
   - Capitão do Time B (adversário) vê **"Adversário aceita"** e **"Recusar"** no pedido pendente do Time A.
   - Membro comum não vê ações administrativas nem formulário de capitão.

- [ ] **Step 2: Rodar testes UI (RED)**

```powershell
npm run test:ui -- src/components/championship/ChampionshipWizardView.spec.tsx src/components/championship/ChampionshipDetailView.spec.tsx
```

- [ ] **Step 3: Implementar os ajustes nas 3 views**

1. `ChampionshipWizardView.tsx`:
   - Tornar `handleFinish` assíncrono com estado `salvando`, chamando `championships.createOnline(...)` (que usa a camada online quando logado e `create(...)` quando local), exibindo erro se `!result.ok` e navegando só no sucesso.
2. `VolleyballCourtLineup.tsx`:
   - Respeitar `team.courtPositions` ao posicionar os 6 titulares e reservas (com fallback para a ordem de `playerIds`).
   - Quando `canEditLineup` for verdadeiro, permitir trocar a posição (`1..6` ou `reserva`) de cada atleta e salvar via `onSaveCourtPositions(nextPositions)`.
3. `ChampionshipDetailView.tsx`:
   - Assinar `useChampionshipRealtime(championship?.cloudId ?? null, () => void championships.refresh())`.
   - Resolver `myPlayerId` (`play.players.find(p => p.userId === auth.user?.id || p.id === auth.account?.playerId)?.id`), `myCaptainTeamIds` e `canManageRounds = podeAdministrar || canManageSessions` (lendo `canManageSessions` de `useCommunityPermissions`).
   - Aplicar visibilidade e handlers assíncronos por papel nas abas **Rodadas**, **Elencos** e **Governança** com feedback claro de erro.

- [ ] **Step 4: Rodar testes UI (GREEN)**

```powershell
npm run test:ui -- src/components/championship/ChampionshipWizardView.spec.tsx src/components/championship/ChampionshipDetailView.spec.tsx
```

- [ ] **Step 5: Commit do Task 6**

```powershell
git add src/components/championship/ChampionshipWizardView.tsx src/components/championship/ChampionshipWizardView.spec.tsx src/components/championship/VolleyballCourtLineup.tsx src/components/championship/ChampionshipDetailView.tsx src/components/championship/ChampionshipDetailView.spec.tsx
git commit -m "feat(ui): adapta wizard, quadra e governanca de Ligas aos papeis online"
```

---

### Task 7: Verificação Completa do Ciclo 1 e Atualização de Documentação

**Files:**
- Modify: `AGENTS.md` (atualizar a frase sobre Ligas na seção *Online data layer* no mesmo commit, conforme regra do repo)

- [ ] **Step 1: Atualizar `AGENTS.md` refletindo que Ligas passaram para a camada online (`['ligas', userId]`)**
- [ ] **Step 2: Rodar CI completo (ordem exata do `AGENTS.md`) + `dbtest` + `graphify update .`**

```powershell
npm run typecheck
if ($LASTEXITCODE -eq 0) { npm run lint:eslint }
if ($LASTEXITCODE -eq 0) { npm run format:check }
if ($LASTEXITCODE -eq 0) { npm test }
if ($LASTEXITCODE -eq 0) { npm run build }
```
E testes Postgres:
```powershell
$env:VOLLEY_TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:55500/postgres'
node --import tsx --test --test-concurrency=1 src/test/db/championshipOnlineGovernance.dbtest.ts src/test/db/schemaSecurity.dbtest.ts
```
E atualizar o grafo AST:
```powershell
graphify update .
```

- [ ] **Step 3: Commit final do Ciclo 1**

```powershell
git add AGENTS.md graphify-out/
git commit -m "docs: atualiza AGENTS.md e graphify apos migracao de Ligas online"
```
