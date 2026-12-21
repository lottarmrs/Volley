# Liga de Pontos Corridos em 9 Semanas, Melhor de 3 Sets (3 Direto), Desempate CBV e Finais (Ciclo 2) — Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar o regulamento configurável de Liga (com preset pronto de 9 semanas, 2 jogos/noite às `20:00` e `21:05`, trava contra folga consecutiva, janela reserva na Semana 8, Semana 9 com `3º × 4º` e `1º × 2º`, melhor de 3 sets `25 / 25 / 15` no `3 direto`, pontuação `2×0` = `3/0`, `2×1` = `2/1`, W.O. `2×0` `25×0 / 25×0` isolado de cards/notas/evolução/carreira, e desempate `Vitórias → Pontos → SA → PA → Confronto direto`).

**Architecture:** Constrói diretamente sobre o Ciclo 1 (Ligas online + governança). Estende `public.championships` (`regulation jsonb`) e `public.championship_rounds` (`stage`, `slot_index`, `seed_a`, `seed_b`, `label`, `team_a_id`/`team_b_id` anuláveis com `CHECK` por estágio), cria um gerador determinístico de calendário semanal (`src/logic/championshipSchedule.ts`) com backtracking CSP para garantir 0 folgas consecutivas, estende `calculateTournamentStandings` e `createWalkoverResult` em `src/logic/tournament.ts`, isola `walkover` em `rating.ts`/`progression.ts`/`myCards.ts`/`career_events`, e expõe tudo no Wizard (com prévia das 9 semanas) e na Tela da Liga.

**Tech Stack:** PostgreSQL / Supabase, React 19, TypeScript, Node test runner + tsx (`test:unit` / `.dbtest.ts`), Vitest + RTL (`test:ui`).

**Spec:** [2026-12-21-liga-pontos-corridos-finais-design.md](../specs/2026-12-21-liga-pontos-corridos-finais-design.md)

**Pré-requisito:** Ciclo 1 ([2026-12-21-ligas-online-e-governanca.md](./2026-12-21-ligas-online-e-governanca.md)) concluído e verde.

---

## Mapa de Arquivos

### Banco de dados
- **Criar:** `src/test/db/championshipRegulationAndFinals.dbtest.ts` — testes TDD no Postgres (constraints de estágio, `regulation jsonb`, `set_championship_playoff_teams`, remarcação para janela reserva e regressão de `walkover` fora de `career_events`).
- **Criar:** `supabase/migrations/<timestamp>_championship_regulation_and_finals.sql` — `regulation jsonb`, colunas de estágio/slot/seed em `championship_rounds`, `championship_rounds_stage_teams_check`, `set_championship_playoff_teams`, extensão de `decide_championship_request`.

### Tipos e Núcleo Matemático (Puro)
- **Modificar:** `src/shared/types/session.ts` — `StandingRule` (`setAverage`, `pointAverage`), `ChampionshipRoundStage`, `ChampionshipRegulation`, campos opcionais em `Championship`, `ChampionshipRound` e `Game['stage']` (`'reserve'`).
- **Criar:** `src/logic/championshipSchedule.ts` + `src/logic/championshipSchedule.test.ts` — preset de 9 semanas + agendador determinístico com backtracking (trava de folga consecutiva, equilíbrio de horários, janela reserva e Semana 9).
- **Modificar:** `src/logic/session.test.ts` — fixar todos os placares de `25 / 25 / 15` no `direct_3` (`25×23`, `24×24 → 27×24 / 27×26`, `15×13`, `14×14 → 17×14 / 17×16`).
- **Modificar:** `src/logic/tournament.ts` + `src/logic/tournament.test.ts` — `setsWon`/`setsLost`/`setAverage`/`pointAverage`, pontuação `2×0`/`2×1`, W.O. multi-set `25×0 / 25×0`, `standingsRules` CBV com desempate triplo e filtro de `stage === 'group'`.
- **Modificar:** `src/logic/rating.ts` + `src/logic/rating.test.ts`, `src/logic/progression.test.ts`, `src/application/myCards.test.ts` — blindar `status === 'walkover'` contra exposição/nota/evolução/card.

### Aplicação e Infra
- **Modificar:** `src/infra/supabase/championshipCloudService.ts` + `src/infra/supabase/championshipCloudService.test.ts` — mapear `regulation`, `stage`, `slotIndex`, `seedA`, `seedB`, `label`, `teamAId`/`teamBId` anuláveis, e RPC `setChampionshipPlayoffTeams`.
- **Modificar:** `src/application/championshipUseCases.ts` + `src/application/championshipUseCases.test.ts` — integrar `generateChampionshipSchedule`, `materializeRound` lendo `championship.regulation` (`setTargets: [25, 25, 15]`, `direct_3`), `resolveChampionshipPlayoffs`, `createChampionshipWalkover`, e excluir `reserve` de `getSeasonStandings` / `getSeasonAwards`.
- **Modificar:** `src/application/championshipWrites.ts` + `src/hooks/useChampionships.ts` — `setPlayoffTeamsOnline` e suporte a `stage`/`slotIndex`/`seedA`/`seedB`/`label` e `regulation`.
- **Modificar:** `src/hooks/useLiveSession.ts` — `registerWalkover` multi-set (`2×0` `25×0 / 25×0` quando `game.setTargets.length > 1`).

### Interface
- **Modificar:** `src/components/championship/ChampionshipWizardView.tsx` + `src/components/championship/ChampionshipWizardView.spec.tsx` — preset *"Pontos Corridos + Finais (25/25/15 · 3 direto)"*, controles de regulamento e prévia das 9 semanas com indicador de folgas.
- **Modificar:** `src/components/championship/ChampionshipDetailView.tsx` + `src/components/championship/ChampionshipDetailView.spec.tsx` — colunas CBV (`J, V, D, Pts, SP/SC, SA, PP/PC, PA`), agrupamento por semana com folgas, card da janela reserva da Semana 8, cards da Semana 9 com resolução/recálculo, botão **Registrar W.O.** e atalho para a janela reserva na aba Governança.

---

### Task 1: TDD do Banco — Regulamento, Estágios de Rodada, Finais e Regressão de W.O.

**Files:**
- Create: `src/test/db/championshipRegulationAndFinals.dbtest.ts`
- Create: `supabase/migrations/<timestamp>_championship_regulation_and_finals.sql`

- [ ] **Step 1: Escrever `src/test/db/championshipRegulationAndFinals.dbtest.ts` (RED)**

Cobrir:
1. `championships.regulation` salva e retorna o JSON completo de 9 semanas.
2. `championship_rounds` aceita:
   - `stage = 'group'` com `team_a_id <> team_b_id` e rejeita `team_a_id is null` (`23514`).
   - `stage = 'reserve'` com `team_a_id is null and team_b_id is null` (e também com dois times distintos para amistoso) e rejeita apenas um preenchido (`23514`).
   - `stage in ('third_place', 'final')` com `seed_a`/`seed_b` e `team_a_id`/`team_b_id` nulos, e depois preenchidos via `set_championship_playoff_teams`.
3. `set_championship_playoff_teams`:
   - Aceita chamada de `owner`/`admin` e de `ORGANIZER` (`session.manage`); recusa membro comum (`42501`).
   - Recusa alterar final já materializada (`session_id is not null`, erro `22023`).
4. `decide_championship_request`:
   - Ao aprovar remarcação cuja `proposed_date` coincide com a `scheduled_date` de uma rodada `stage = 'reserve'` aberta (`skipped = false` e `session_id is null`), marca a janela reserva como `skipped = true` na mesma transação.
5. **Regressão de W.O. na carreira:** finalizar uma sessão com um único jogo `status = 'walkover'` (`sets: [{scoreA:25,scoreB:0},{scoreA:25,scoreB:0}]`) gera **0** linhas em `public.career_events`.

- [ ] **Step 2: Rodar teste no Docker Postgres (RED)**

```powershell
$env:VOLLEY_TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:55500/postgres'
node --import tsx --test --test-concurrency=1 src/test/db/championshipRegulationAndFinals.dbtest.ts
```

- [ ] **Step 3: Criar e implementar a migration**

```powershell
'' | supabase migration new championship_regulation_and_finals
```
DDL da migration:
- `alter table public.championships add column if not exists regulation jsonb not null default '{}'::jsonb;`
- `alter table public.championship_rounds` adiciona `stage text not null default 'group' check (stage in ('group', 'reserve', 'third_place', 'final'))`, `slot_index smallint not null default 1 check (slot_index >= 1)`, `seed_a smallint check (seed_a is null or seed_a >= 1)`, `seed_b smallint check (seed_b is null or seed_b >= 1)`, `label text`; `alter column team_a_id drop not null, alter column team_b_id drop not null`; remove `championship_rounds_distinct_teams_check` e adiciona `championship_rounds_stage_teams_check`.
- `create or replace function public.set_championship_playoff_teams(p_championship_id uuid, p_assignments jsonb) returns setof public.championship_rounds` (`security definer set search_path = ''`, grants só `authenticated`).
- Atualizar `public.decide_championship_request` para marcar `stage = 'reserve'` coincidente como `skipped = true` ao aprovar `reschedule_round`.

- [ ] **Step 4: Rodar `.dbtest.ts` + `schemaSecurity.dbtest.ts` (GREEN)**

```powershell
$env:VOLLEY_TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:55500/postgres'
node --import tsx --test --test-concurrency=1 src/test/db/championshipRegulationAndFinals.dbtest.ts src/test/db/championshipOnlineGovernance.dbtest.ts src/test/db/schemaSecurity.dbtest.ts
```

- [ ] **Step 5: Commit do Task 1**

```powershell
git add src/test/db/championshipRegulationAndFinals.dbtest.ts supabase/migrations/*_championship_regulation_and_finals.sql
git commit -m "feat(db): adiciona regulamento, janela reserva, finais e RPC de playoffs nas Ligas"
```

---

### Task 2: Tipos + Gerador Determinístico de Calendário Semanal (`championshipSchedule.ts`)

**Files:**
- Modify: `src/shared/types/session.ts`
- Create: `src/logic/championshipSchedule.ts`
- Create: `src/logic/championshipSchedule.test.ts`

- [ ] **Step 1: Atualizar tipos em `src/shared/types/session.ts`**

Adicionar:
- `'setAverage' | 'pointAverage'` em `StandingRule`.
- `ChampionshipRoundStage = 'group' | 'reserve' | 'third_place' | 'final'`.
- `ChampionshipRegulation` (conforme spec).
- `win20?: number; loss02?: number; win21?: number; loss12?: number;` em `Championship['classificationPoints']` e `TournamentConfig['classificationPoints']`.
- `regulation?: ChampionshipRegulation` em `Championship`.
- `stage?: ChampionshipRoundStage`, `slotIndex?: number`, `seedA?: number`, `seedB?: number`, `label?: string`, `teamAId: string | null`, `teamBId: string | null` em `ChampionshipRound`.
- `'reserve'` em `Game['stage']`.

- [ ] **Step 2: Escrever `src/logic/championshipSchedule.test.ts` (RED)**

Testar:
1. **Cenário oficial (6 times, preset 9 semanas):**
   - Total: 18 slots (`15` `group` nas Semanas 1–8 + `1` `reserve` na Semana 8 slot 2 às `21:05` + `1` `third_place` `seedA:3, seedB:4` na Semana 9 slot 1 às `20:00` + `1` `final` `seedA:1, seedB:2` na Semana 9 slot 2 às `21:05`).
   - Cada equipe joga exatamente 5 vezes na fase classificatória e enfrenta todos os outros 5 adversários exatamente 1 vez.
   - Nenhuma equipe joga 2 vezes na mesma semana.
   - **Zero folgas consecutivas:** para todo time $t$ e toda semana $w \in \{2..8\}$, se $t$ folgou na semana $w - 1$, então $t$ joga na semana $w$.
   - Equilíbrio de horários: cada equipe joga 2 ou 3 vezes às `20:00` e 2 ou 3 vezes às `21:05`.
   - Datas exatamente a cada 7 dias a partir de `startDate` com horários `20:00` e `21:05`.
2. **Outros tamanhos (4 times, 5 times, 8 times):** agenda válida gerada sem violar trava quando viável.
3. **Combinação inviável (ex.: 6 times, `gamesPerWeek: 1`, `preventConsecutiveByes: true`):** retorna `productError('invalid_input', ...)` instantaneamente sem travar.
4. **Modo legado (`regulation` sem `gamesPerWeek`):** delega para `generateTournamentSchedule` + `generateRoundDates`, mantendo resultado idêntico ao atual.

- [ ] **Step 3: Rodar teste (RED)**

```powershell
node --import tsx --test src/logic/championshipSchedule.test.ts
```

- [ ] **Step 4: Implementar `src/logic/championshipSchedule.ts`**

- Exportar `PRESET_LEAGUE_9_WEEKS_REGULATION` e `PRESET_LEAGUE_9_WEEKS_POINTS` (`win: 3, loss: 0, win20: 3, loss02: 0, win21: 2, loss12: 1, walkoverWin: 3, walkoverLoss: 0`).
- Exportar `getWeekByeTeamIds(allTeamIds, weekRounds)` para reutilizar tanto na prévia do wizard quanto na aba Rodadas.
- Implementar solver determinístico com backtracking + poda de viabilidade antecipada (verifica se o número de times obrigatórios na semana excede $2 \times k_w$ e se sobram confrontos disponíveis para todos os obrigatórios) + ordenação determinística de slots para balancear `slotTimes[0]` vs `slotTimes[1]`.

- [ ] **Step 5: Rodar teste (GREEN)**

```powershell
node --import tsx --test src/logic/championshipSchedule.test.ts
```

- [ ] **Step 6: Commit do Task 2**

```powershell
git add src/shared/types/session.ts src/logic/championshipSchedule.ts src/logic/championshipSchedule.test.ts
git commit -m "feat(championship): cria agendador deterministico semanal sem folgas consecutivas"
```

---

### Task 3: Regra do `3 Direto` (`25/25/15`), Pontuação `2×0`/`2×1`, W.O. Multi-set e Desempate CBV

**Files:**
- Modify: `src/logic/session.test.ts`
- Modify: `src/logic/tournament.ts`
- Modify: `src/logic/tournament.test.ts`
- Modify: `src/logic/rating.ts`
- Modify: `src/logic/rating.test.ts`
- Modify: `src/logic/progression.test.ts`
- Modify: `src/application/myCards.test.ts`
- Modify: `src/hooks/useLiveSession.ts`

- [ ] **Step 1: Escrever testes TDD (RED)**

1. Em `src/logic/session.test.ts`: confirmar `evaluateMatchState` com `setTargets: [25, 25, 15]` e `tieBreakMethod: 'direct_3'` para `25×23` (fecha), `25×24` (continua), `27×24 / 27×25 / 27×26` (fecha), `15×13` (fecha tie-break), `15×14` (continua), `17×14 / 17×15 / 17×16` (fecha).
2. Em `src/logic/tournament.test.ts`:
   - Pontuação `2×0` = `3/0`, `2×1` = `2/1`, W.O. (`createWalkoverResult(game, teamA, 25, { setsWon: 2, setPoints: 25 })`) gera `sets: [{scoreA:25,scoreB:0},{scoreA:25,scoreB:0}]` e vale `3/0`.
   - `setsWon`, `setsLost`, `setAverage` (`Infinity` quando `setsLost === 0 && setsWon > 0`), `pointAverage` (`Infinity` quando `pointsAgainst === 0 && pointsFor > 0`).
   - Ordem CBV `['wins', 'classificationPoints', 'setAverage', 'pointAverage', 'headToHead']`:
     - Time com 2 vitórias `2×1` (4 pts) fica **à frente** de time com 1 vitória `2×0` + 2 derrotas `1×2` (5 pts) — provando `1º Vitórias → 2º Pontos`.
     - Empate em `V` e `Pts` desempata por `SA`.
     - Empate em `V`, `Pts` e `SA` desempata por `PA`.
     - Empate em `V`, `Pts`, `SA` e `PA` desempata por confronto direto (2 times) e mini-tabela entre empatados (3 times).
   - Jogos `stage === 'reserve'` são ignorados em `calculateTournamentStandings`, e `third_place`/`final` não alteram pontuação classificatória (apenas pódio via `applyFinalResults`).
   - Sem `standingsRules` (chamada legada): comportamento 100% preservado.
3. Em `src/logic/rating.test.ts`, `src/logic/progression.test.ts` e `src/application/myCards.test.ts`:
   - Jogo `status: 'walkover'` com `sets: [{scoreA:25,scoreB:0},{scoreA:25,scoreB:0}]` retorna `gameExposure === 0`, `calculateSessionRating === null`, `applySessionProgression` inalterado, e `jogouNaPelada === false`.

- [ ] **Step 2: Rodar os testes (RED)**

```powershell
node --import tsx --test src/logic/session.test.ts src/logic/tournament.test.ts src/logic/rating.test.ts src/logic/progression.test.ts src/application/myCards.test.ts
```

- [ ] **Step 3: Implementar**

1. `src/logic/rating.ts`: em `gameExposure(game)`, retornar `0` imediatamente se `game.status === 'walkover'`.
2. `src/logic/tournament.ts`:
   - Adicionar `setsWon`, `setsLost`, `setAverage`, `pointAverage` a `TournamentStanding`.
   - Estender assinatura de `calculateTournamentStandings(games, teamIds, classPoints, standingsRules?)`:
     - Separar `qualifyingGames = finishedGames.filter((g) => !g.stage || g.stage === 'group')` para acumular estatísticas da tabela; manter `finishedGames` para `applyFinalResults`.
     - Contabilizar `setsWon`/`setsLost` a partir de `game.sets` (ou `1`/`0` em jogos de 1 set).
     - Aplicar `win20`/`loss02`/`win21`/`loss12` quando definidos e `sets` indicar `2×0` ou `2×1` (para `walkover`, usar `walkoverWin`/`walkoverLoss` ou `win20`/`loss02`).
     - Quando `standingsRules` for informado, aplicar o comparador dinâmico na ordem pedida (suportando `wins`, `classificationPoints`, `setAverage`, `pointAverage`, `pointDifference`, `pointsFor`, `pointsAgainst`, `headToHead` para 2 ou 3+ times) e preencher `tieBreakerReason` legível em português (`vitórias`, `pontos`, `set average`, `point average`, `confronto direto`).
   - Estender `createWalkoverResult(game, winnerTeamId, pointsPerGame, walkoverScore?)` para gerar `sets` quando `walkoverScore` tiver `setsWon >= 2`.
3. `src/hooks/useLiveSession.ts`: em `registerWalkover`, passar `walkoverScore` derivado de `game.setTargets` quando `game.setTargets && game.setTargets.length > 1`.

- [ ] **Step 4: Rodar os testes (GREEN)**

```powershell
node --import tsx --test src/logic/session.test.ts src/logic/tournament.test.ts src/logic/rating.test.ts src/logic/progression.test.ts src/application/myCards.test.ts
```

- [ ] **Step 5: Commit do Task 3**

```powershell
git add src/logic/session.test.ts src/logic/tournament.ts src/logic/tournament.test.ts src/logic/rating.ts src/logic/rating.test.ts src/logic/progression.test.ts src/application/myCards.test.ts src/hooks/useLiveSession.ts
git commit -m "feat(tournament): adiciona pontuacao 2x0/2x1, WO 25x0 isolado e desempate CBV"
```

---

### Task 4: Aplicação, Cloud Mappers e Resolução Automática da Semana 9

**Files:**
- Modify: `src/infra/supabase/championshipCloudService.ts`
- Modify: `src/infra/supabase/championshipCloudService.test.ts`
- Modify: `src/application/championshipUseCases.ts`
- Modify: `src/application/championshipUseCases.test.ts`
- Modify: `src/application/championshipDataQueries.ts`
- Modify: `src/application/championshipWrites.ts`
- Modify: `src/hooks/useChampionships.ts`
- Modify: `src/app/AppShell.tsx`

- [ ] **Step 1: Escrever testes TDD (RED)**

1. `championshipCloudService.test.ts`: round-trip de `championship.regulation` e de `championship_round` com `stage: 'reserve' | 'third_place' | 'final'`, `slotIndex`, `seedA`, `seedB`, `label`, `teamAId: null`, `teamBId: null`.
2. `championshipUseCases.test.ts`:
   - `createChampionship` com `regulation` de 9 semanas produz os 18 slots (15 `group` + 1 `reserve` + `third_place` + `final`).
   - `materializeRound` com `regulation.setTargets = [25, 25, 15]` gera `game.setTargets = [25, 25, 15]`, `game.metadata.tieBreakMethod = 'direct_3'`, `game.stage = round.stage`.
   - `materializeRound` rejeita `stage === 'reserve'` sem times e rejeita `third_place`/`final` enquanto `teamAId === null`.
   - `resolveChampionshipPlayoffs`: retorna `null` enquanto houver jogo `stage === 'group'` aberto; assim que todos os 15 fecham, retorna `third_place` (`3º × 4º`) e `final` (`1º × 2º`) seguindo exatamente `V → Pts → SA → PA → CD`.
   - `getSeasonStandings` e `getSeasonAwards` passam `regulation.standingsRules` e ignoram jogos `stage === 'reserve'`.

- [ ] **Step 2: Rodar testes (RED)**

```powershell
node --import tsx --test src/infra/supabase/championshipCloudService.test.ts src/application/championshipUseCases.test.ts
```

- [ ] **Step 3: Implementar**

1. `championshipCloudService.ts`: mapear `regulation`, `stage`, `slot_index`, `seed_a`, `seed_b`, `label`, aceitar `teamACloudId: string | null`, `teamBCloudId: string | null`, adicionar `setPlayoffTeams(championshipCloudId, assignments)` chamando `supabase.rpc('set_championship_playoff_teams', ...)`.
2. `championshipUseCases.ts`:
   - `createChampionship` usa `generateChampionshipSchedule` quando `input.regulation?.gamesPerWeek` existir.
   - `materializeRound` aceita `regulation?: ChampionshipRegulation`, preenche `setTargets`, `tieBreakMethod`, `maxPoints`, `stage`, e valida times presentes.
   - Exportar `resolveChampionshipPlayoffs` e `buildWalkoverMaterializedRound` (para o botão **Registrar W.O.** na tela da liga).
   - Atualizar `getSeasonStandings` / `getSeasonAwards` para aceitar `standingsRules` e ignorar jogos `stage === 'reserve'`.
3. `championshipWrites.ts` + `useChampionships.ts` + `AppShell.tsx`:
   - Adicionar `setPlayoffTeams(championshipId, assignments)` (online via RPC + local fallback) e `recordRoundWalkover(roundId, winnerChampionshipTeamId)` em `AppShell.tsx`.
   - Passar `championship.regulation` em `materializeChampionshipRound`.

- [ ] **Step 4: Rodar testes (GREEN)**

```powershell
node --import tsx --test src/infra/supabase/championshipCloudService.test.ts src/application/championshipUseCases.test.ts src/application/championshipDataQueries.test.ts src/application/championshipWrites.test.ts
```

- [ ] **Step 5: Commit do Task 4**

```powershell
git add src/infra/supabase/championshipCloudService.ts src/infra/supabase/championshipCloudService.test.ts src/application/championshipUseCases.ts src/application/championshipUseCases.test.ts src/application/championshipDataQueries.ts src/application/championshipWrites.ts src/hooks/useChampionships.ts src/app/AppShell.tsx
git commit -m "feat(championship): integra regulamento 25/25/15, WO e resolucao da Semana 9"
```

---

### Task 5: Interface do Wizard e da Tela da Liga

> Nota de prática do projeto (`AGENTS.md`): as alterações evoluem `ChampionshipWizardView` e `ChampionshipDetailView` existentes preservando a linguagem visual (`DESIGN.md`) e o piso tátil de 44px (`min-h-[44px]`).

**Files:**
- Modify: `src/components/championship/ChampionshipWizardView.tsx`
- Modify: `src/components/championship/ChampionshipWizardView.spec.tsx`
- Modify: `src/components/championship/ChampionshipDetailView.tsx`
- Modify: `src/components/championship/ChampionshipDetailView.spec.tsx`

- [ ] **Step 1: Escrever testes UI (RED)**

1. `ChampionshipWizardView.spec.tsx`:
   - Selecionar preset *"Pontos Corridos + Finais (25/25/15 · 3 direto)"* preenche horários `20:00` e `21:05`, trava de folga, janela reserva, fase final, `2×0` = `3/0`, `2×1` = `2/1`, W.O. `25×0 / 25×0`.
   - Com 6 equipes, o Passo 4 renderiza Semanas 1 a 9, mostra quem folga em cada semana, a janela reserva na Semana 8 (`21:05`) e os confrontos `3º × 4º` (`20:00`) e `1º × 2º` (`21:05`) na Semana 9.
2. `ChampionshipDetailView.spec.tsx`:
   - Aba Tabela renderiza colunas `V`, `Pts`, `Sets`, `SA`, `PP/PC`, `PA` (exibindo `∞` quando `setAverage === Infinity`).
   - Aba Rodadas mostra folga das equipes da semana, card da janela reserva na Semana 8, cards da Semana 9 bloqueados antes do fim da Semana 8 e resolvidos com botão "Atualizar confrontos da final" quando todas as classificatórias fecham, e botão **Registrar W.O.** para admin/organizador.
   - Aba Governança mostra atalho **"Usar janela reserva da Semana 8"** quando o slot reserva está livre.

- [ ] **Step 2: Rodar testes UI (RED)**

```powershell
npm run test:ui -- src/components/championship/ChampionshipWizardView.spec.tsx src/components/championship/ChampionshipDetailView.spec.tsx
```

- [ ] **Step 3: Implementar as atualizações nas duas views**

1. `ChampionshipWizardView.tsx`:
   - Passo 1: seletor de preset (*"Pontos Corridos + Finais (25/25/15 · 3 direto)"* vs *"Liga simples (1 set de 15)"*), `gamesPerWeek`, horários (`20:00` / `21:05`), checkboxes de trava de folga, janela reserva e fase final.
   - Passo 2: campos de pontuação `2×0` (`3/0`), `2×1` (`2/1`), W.O. (`2×0` `25×0 / 25×0`), alvos de sets (`25 / 25 / 15`), `3 direto` e resumo da ordem de desempate CBV (`1º Vitórias → 2º Pontos → 3º SA → 4º PA → 5º Confronto direto`).
   - Passo 4: agrupamento por semana com badge de folgas por semana, card da janela reserva e cards da Semana 9.
2. `ChampionshipDetailView.tsx`:
   - Aba Tabela: colunas CBV (`#`, `Equipe`, `J`, `V`, `D`, `Pts`, `Sets`, `SA`, `PP/PC`, `PA`, `Ult. Jogos`) + indicação de critério de desempate (`tieBreakerReason`).
   - Aba Rodadas: agrupada por semana (`Semana 1`..`Semana 9`) com `slotIndex` ordenado, badge "Folga nesta semana: ...", card da janela reserva, cards da Semana 9 (auto-resolução + botão "Atualizar confrontos da final"), e ação **Registrar W.O.** com escolha de vencedor e confirmação explícita.
   - Aba Governança: atalho preenchendo `pedidoData` com a data/hora da janela reserva da Semana 8 quando disponível.

- [ ] **Step 4: Rodar testes UI (GREEN)**

```powershell
npm run test:ui -- src/components/championship/ChampionshipWizardView.spec.tsx src/components/championship/ChampionshipDetailView.spec.tsx
```

- [ ] **Step 5: Commit do Task 5**

```powershell
git add src/components/championship/ChampionshipWizardView.tsx src/components/championship/ChampionshipWizardView.spec.tsx src/components/championship/ChampionshipDetailView.tsx src/components/championship/ChampionshipDetailView.spec.tsx
git commit -m "feat(ui): adiciona wizard e visualizacao da liga de 9 semanas com CBV, reserva e finais"
```

---

### Task 6: Verificação Completa do Ciclo 2 e Encerramento

- [ ] **Step 1: Rodar toda a esteira de CI + Postgres + Graphify**

```powershell
npm run typecheck
if ($LASTEXITCODE -eq 0) { npm run lint:eslint }
if ($LASTEXITCODE -eq 0) { npm run format:check }
if ($LASTEXITCODE -eq 0) { npm test }
if ($LASTEXITCODE -eq 0) { npm run build }
```
```powershell
$env:VOLLEY_TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:55500/postgres'
node --import tsx --test --test-concurrency=1 src/test/db/championshipOnlineGovernance.dbtest.ts src/test/db/championshipRegulationAndFinals.dbtest.ts src/test/db/schemaSecurity.dbtest.ts
```
```powershell
graphify update .
```

- [ ] **Step 2: Commit final de artefatos atualizados (se houver)**

```powershell
git add graphify-out/
git commit -m "chore: atualiza graphify apos Ciclo 2 da liga"
```

- [ ] **Step 3: Aplicar migrations em produção (somente após confirmação explícita do usuário)**

Aplicar as 2 migrations no projeto Supabase `Panelinha` (`csoslatxjjazrtrtylke`), conferir `get_advisors(security)` sem regressões e validar com consulta de leitura real em `championships`, `championship_teams`, `championship_rounds` e `championship_requests`.
