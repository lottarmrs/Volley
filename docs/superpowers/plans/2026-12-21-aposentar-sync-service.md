# Parte 5: Presença e WhatsApp Online + Aposentadoria Completa do `syncService.ts` — Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Migrar as duas últimas entidades legadas (`community_presence` e `whatsapp_list_templates`/`whatsapp_list_drafts`) para TanStack Query + Realtime (`['presenca', userId]` e `['whatsapp', userId]`), remover completamente `syncService.ts`, `useCloudSync.ts` e toda a infraestrutura de sync LWW/polling, atualizar `/perfil/sync` para refletir o modelo online em tempo real e zerar `AF-FREEZE-001`.

**Architecture:** Segue exatamente o mesmo padrão das Partes 1–4 (`useCommunities`, `useSessions`, `useChampionships`): com conta logada, leitura e escrita vão direto ao Supabase via TanStack Query + `useCommunityRealtime` (invalidação apenas, `ADR-RT-001`) limpando as chaves legadas do `localStorage`; sem conta, o modo local em `localStorage` continua intacto. O botão **"Atualizar dados da nuvem"** em `/perfil/sync` substitui o sync LWW legado chamando `queryClient.invalidateQueries()`.

**Tech Stack:** PostgreSQL / Supabase (RLS + Realtime), React 19, TypeScript, TanStack Query, Node test runner + tsx, Vitest + RTL.

---

### Task 1: Banco (TDD) — Leitura Target e Realtime para `community_presence`, `whatsapp_list_templates` e `whatsapp_list_drafts`

**Files:**
- Create: `src/test/db/presenceAndWhatsappOnline.dbtest.ts`
- Create: `supabase/migrations/<timestamp>_presenca_e_whatsapp_online.sql`

- [ ] Escrever `.dbtest.ts` verificando que `community_presence`, `whatsapp_list_templates` e `whatsapp_list_drafts` estão na publicação `supabase_realtime` e que membros ativos da comunidade no modelo target (`community_memberships`) conseguem fazer `SELECT` (enquanto não-membros recebem `0` linhas).
- [ ] Confirmar RED no Docker Postgres (`127.0.0.1:55500`).
- [ ] Criar migration (`'' | supabase migration new presenca_e_whatsapp_online`) adicionando policies aditivas `SELECT` com `public.current_user_is_active_community_member(community_id)` e inscrevendo as 3 tabelas em `supabase_realtime` idempotentemente.
- [ ] Confirmar GREEN junto com `schemaSecurity.dbtest.ts` e commit: `feat(db): habilita realtime e leitura de membros ativos em presenca e whatsapp`.

---

### Task 2: Queries, Writes e Invalidação Realtime Online (`['presenca']` e `['whatsapp']`)

**Files:**
- Modify: `src/application/queryKeys.ts`
- Modify: `src/application/realtimeInvalidation.ts` + `src/application/realtimeInvalidation.test.ts`
- Create: `src/application/presenceDataQueries.ts` + `src/application/presenceDataQueries.test.ts`
- Create: `src/application/presenceWrites.ts` + `src/application/presenceWrites.test.ts`
- Create: `src/application/whatsappDataQueries.ts` + `src/application/whatsappDataQueries.test.ts`
- Create: `src/application/whatsappWrites.ts` + `src/application/whatsappWrites.test.ts`

- [ ] Adicionar `presenca: (userId: string) => ['presenca', userId] as const` e `whatsapp: (userId: string) => ['whatsapp', userId] as const` em `queryKeys.ts`.
- [ ] Adicionar `community_presence`, `whatsapp_list_templates` e `whatsapp_list_drafts` em `REALTIME_TABLES` / `invalidationKeysFor` e incluir `presenca`, `whatsapp` e `ligas` em `allCommunityKeys`.
- [ ] Criar `presenceDataQueries.ts`, `presenceWrites.ts`, `whatsappDataQueries.ts`, `whatsappWrites.ts` (com tradução de `communityId` cloud ↔ app, checagem offline `OFFLINE_MESSAGE`, propagação via `toOnlineError` e gateway injetável para testes unitários).
- [ ] TDD RED → GREEN + `typecheck` + `AF-FREEZE-004` + commit: `feat(app): cria camada online de leitura, escrita e realtime para presenca e whatsapp`.

---

### Task 3: Migrar `useCommunityPresence` e `useWhatsAppListTemplates` para TanStack Query

**Files:**
- Modify: `src/hooks/useCommunityPresence.ts`
- Create: `src/hooks/useCommunityPresence.spec.tsx`
- Modify: `src/hooks/useWhatsAppListTemplates.ts`
- Create: `src/hooks/useWhatsAppListTemplates.spec.tsx`

- [ ] Aceitar `{ online?: boolean; userId?: string | null; communities?: Community[]; onError?: (msg: string) => void }` em ambos os hooks mantendo zero-arg local retrocompatível.
- [ ] Modo online: ler de `useQuery` (`queryKeys.presenca(userId)` / `queryKeys.whatsapp(userId)`), limpar chaves legadas do `localStorage` no primeiro carregamento online, executar escritas diretas via `presenceWrites`/`whatsappWrites` (com fallback de erro via `onError` + invalidação do cache).
- [ ] Modo local: manter `localStorage` intacto.
- [ ] TDD RED → GREEN + `typecheck` + commit: `feat(hooks): migra presenca e listas WhatsApp para TanStack Query online`.

---

### Task 4: Aposentar `syncService.ts`, `useCloudSync.ts` e Atualizar `AppShell` + `/perfil/sync`

**Files:**
- Delete: `src/infra/supabase/syncService.ts`, `src/infra/supabase/syncService.test.ts`, `src/hooks/useCloudSync.ts`, `src/hooks/useCloudSync.spec.tsx`, `src/application/cloudSyncUseCases.ts`, `src/application/cloudSyncUseCases.test.ts`, `src/application/cloudSyncPayload.ts`, `src/application/cloudSyncPayload.test.ts`, `src/application/cloudSyncStartupUseCases.ts`, `src/application/cloudSyncStartupUseCases.test.ts`, `src/logic/syncIssueLedger.ts`, `src/logic/syncIssueLedger.test.ts`, `src/logic/syncIssueLedger.spec.ts`, `src/logic/syncBackoff.ts`, `src/logic/syncBackoff.test.ts` (remover também exports/imports órfãos em `src/application/index.ts`, `src/infra/supabase/operationalCloudService.ts`, etc.).
- Modify: `src/app/AppShell.tsx`, `src/app/shellContext.ts`, `src/app/routes/globalRoutes.tsx`, `src/app/AppShell.spec.tsx`
- Modify: `src/components/account/AccountSyncView.tsx`, `src/components/account/AccountSyncView.spec.tsx`, `src/application/screens/accountSyncView/*`, `src/application/cloudHealthViewModel.ts` (+ `.test.ts`)

- [ ] Conectar `useCommunityPresence` e `useWhatsAppListTemplates` em modo online no `AppShell.tsx`.
- [ ] Remover `useCloudSync`, `planStartupCloudDownload` e `pendingChanges` legado do `AppShell.tsx` / `shellContext.ts`, expondo `refreshCloudData` (`queryClient.invalidateQueries()`).
- [ ] Atualizar `AccountSyncView.tsx` (`/perfil/sync`): manter perfil + segurança (**Vincular Google**, **Alterar senha**, **MFA**, **Sair da Conta**), mostrar status real de **Nuvem em tempo real** (conectado/offline) e botão **"Atualizar dados da nuvem"** (`Ctrl+S`), removendo LWW / Reparar Duplicatas / Histórico de Falhas do ledger legado.
- [ ] Remover `OperationalSyncPayload` e `fetchAll()` legado de `operationalCloudService.ts` (mantendo `fetchOnlineRows`, `fetchPresenceAndDrafts`, `bulkUpsertPresence`, `bulkUpsertDrafts`, `bulkSoftDelete`).
- [ ] Verificar todos os testes unitários e UI + commit: `refactor(sync): aposenta syncService legado e atualiza /perfil/sync para dados online`.

---

### Task 5: Guardas de Arquitetura (`AF-FREEZE-001 = {}`), Ledger, Docs e CI Completo

**Files:**
- Modify: `src/architecture/legacyExpansionRules.ts`
- Modify: `src/architecture/currentStateLedger.ts`
- Modify: `src/architecture/currentStateLedger.test.ts`
- Modify: `docs/architecture/execution/C6-W0-02-CURRENT-STATE-LEDGER.md`
- Modify: `AGENTS.md`

- [ ] Zerar baseline de `AF-FREEZE-001` (`baseline: {}`), remover `syncService.ts` de `AF-FREEZE-006` e `useCloudSync.spec.tsx` de `AF-FREEZE-007`.
- [ ] Atualizar `currentStateLedger.ts` (remover `syncService.ts` de todos os `legacyWriters` e marcar `syncIssueLedger` como `RETIRE`), atualizar `AF-LEDGER-001` em `currentStateLedger.test.ts` para refletir a aposentadoria de `LocalSyncPayload`/`OperationalSyncPayload`, e regerar `C6-W0-02-CURRENT-STATE-LEDGER.md`.
- [ ] Atualizar `AGENTS.md` (Online data layer: 100% das entidades online via TanStack Query; `syncService` aposentado).
- [ ] Rodar CI completo (`typecheck → lint:eslint → format:check → test → build`) + todos os `.dbtest.ts` relevantes + `graphify update .`.
- [ ] Commit: `chore(arch): zera AF-FREEZE-001 e atualiza ledger e AGENTS.md apos aposentadoria do syncService`.
