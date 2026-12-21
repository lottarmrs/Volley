# Liga de pontos corridos em 9 semanas, melhor de 3 sets (3 direto), desempate CBV e fase final (Ciclo 2)

Especificação do regulamento configurável de Ligas, construído sobre a camada online e de governança do Ciclo 1 (`docs/superpowers/specs/2026-12-21-ligas-online-e-governanca-design.md`).

## Decisões de produto fechadas (2026-12-21)

1. **Modelo configurável com preset pronto:** o wizard de Ligas oferece o preset *"Pontos Corridos + Finais (25/25/15 · 3 direto)"* e permite ajustar horários, jogos por semana, trava de folga, janela reserva, fase final, regras de sets, pontuação por sets e ordem de desempate — atendendo 6 equipes em 9 semanas hoje e outros tamanhos no futuro, mantendo ligas legadas intactas.
2. **Calendário (exemplo de 6 equipes em 9 semanas):**
   - **Semanas 1 a 8 (Fase classificatória):** pontos corridos em turno único (15 jogos, 5 por equipe), 2 jogos por noite (`20:00` e `21:05`), trava para nenhuma equipe folgar 2 semanas seguidas, e 2º horário da Semana 8 livre como **janela reserva** (para eventual remarcação ou amistoso/Jogo das Estrelas que não conta pontos na tabela).
   - **Semana 9 (Fase final):** já nasce visível no calendário desde a criação — Disputa de 3º Lugar (`3º × 4º`) às `20:00` e Grande Final (`1º × 2º`) às `21:05` — e resolve os times automaticamente ao fim da fase classificatória (com opção do organizador confirmar/recalcular antes de abrir o placar).
3. **Sets e regra do "3 direto":** melhor de 3 sets (`25 / 25 / 15`), com `tieBreakMethod = 'direct_3'`:
   - 1º e 2º sets: vence `25×0` até `25×23`; em `24×24`, aplica-se `3 direto` até `27` (`27×24`, `27×25` ou `27×26`).
   - 3º set (tie-break): vence `15×0` até `15×13`; em `14×14`, aplica-se `3 direto` até `17` (`17×14`, `17×15` ou `17×16`).
4. **Pontuação e W.O.:**
   - Vitória por `2×0`: `3` pontos (vencedor) / `0` ponto (perdedor).
   - Vitória por `2×1`: `2` pontos (vencedor) / `1` ponto (perdedor).
   - **W.O.:** placar `2×0` com parciais `25×0 / 25×0`, valendo `3` pontos (vencedor) / `0` ponto (perdedor) na tabela da Liga, e **isolado** de notas individuais, evolução de atributos, `Minha Carta`, `Sua Noite` e `career_events`.
5. **Critérios de desempate:** `1º Vitórias → 2º Pontos → 3º Set Average (SA) → 4º Point Average (PA) → 5º Confronto direto`.

## Arquitetura

### 1. Modelo de dados e migration (TDD em `.dbtest.ts`)

Migration `supabase/migrations/<timestamp>_championship_regulation_and_finals.sql`:

1. **`public.championships`:**
   - Adicionar `regulation jsonb not null default '{}'::jsonb`.
   - `classification_points jsonb` passa a suportar, além de `win`/`loss`/`walkoverWin`/`walkoverLoss`, os campos opcionais `win20`, `loss02`, `win21`, `loss12`.
2. **`public.championship_rounds`:**
   - Adicionar:
     - `stage text not null default 'group' check (stage in ('group', 'reserve', 'third_place', 'final'))`
     - `slot_index smallint not null default 1 check (slot_index >= 1)` (`round` representa a semana/rodada e `slot_index` ordena os horários na mesma noite: `1` = `20:00`, `2` = `21:05`; linhas legadas ficam com `slot_index = 1`)
     - `seed_a smallint check (seed_a is null or seed_a >= 1)`
     - `seed_b smallint check (seed_b is null or seed_b >= 1)`
     - `label text`
   - Relaxar `NOT NULL` em `team_a_id` e `team_b_id`, remover `championship_rounds_distinct_teams_check` (de `20260726120000_championship_integrity.sql`) e adicionar `championship_rounds_stage_teams_check` por estágio:
     - `stage = 'group'`: `team_a_id is not null and team_b_id is not null and team_a_id <> team_b_id`
     - `stage in ('third_place', 'final')`: `seed_a is not null and seed_b is not null and seed_a <> seed_b and ((team_a_id is null and team_b_id is null) or (team_a_id is not null and team_b_id is not null and team_a_id <> team_b_id))`
     - `stage = 'reserve'`: `(team_a_id is null and team_b_id is null) or (team_a_id is not null and team_b_id is not null and team_a_id <> team_b_id)`
   - As FKs compostas existentes (`championship_rounds_team_a_scope_fkey` e `championship_rounds_team_b_scope_fkey`, ambas `MATCH SIMPLE`) continuam ativas sempre que os UUIDs estiverem preenchidos e aceitam `NULL` na janela reserva e nas finais ainda não resolvidas.
3. **RPCs de suporte (`set search_path = ''`):**
   - `public.set_championship_playoff_teams(p_championship_id uuid, p_assignments jsonb)`: autoriza `owner`/`admin` ou `session.manage`; grava `team_a_id` e `team_b_id` nas rodadas `third_place` e `final` enquanto `session_id is null`.
   - Estender `public.decide_championship_request`: se a data aprovada de uma remarcação coincidir com um slot `stage = 'reserve'` aberto, marca o slot reserva como `skipped = true` na mesma transação.
4. **Isolamento de W.O. na carreira no Postgres:**
   - `public.regenerate_career_events_for_sessions` (`20261001120000_carreira_de_quem_tem_conta.sql`) já filtra `g.status = 'finished'` (ignorando `'walkover'`); fixar essa invariante em teste `.dbtest.ts` de regressão sem alterar a função.

### 2. Tipos em `src/shared/types/session.ts`

- `StandingRule` ganha `'setAverage'` e `'pointAverage'`.
- `ChampionshipRoundStage = 'group' | 'reserve' | 'third_place' | 'final'`.
- `ChampionshipRegulation`:
  ```ts
  export interface ChampionshipRegulation {
    setTargets?: number[];
    tieBreakMethod?: 'direct_3' | 'win_by_2';
    gamesPerWeek?: number;
    slotTimes?: string[];
    preventConsecutiveByes?: boolean;
    includeReserveSlot?: boolean;
    playoffs?: {
      enabled: boolean;
      thirdPlace: boolean;
      final: boolean;
    };
    standingsRules?: StandingRule[];
    walkoverScore?: {
      setsWon: number;
      setPoints: number;
    };
  }
  ```
- `Championship` ganha `regulation?: ChampionshipRegulation` e `classificationPoints` ganha `win20?`, `loss02?`, `win21?`, `loss12?`.
- `ChampionshipRound` ganha `stage?: ChampionshipRoundStage`, `slotIndex?: number`, `seedA?: number`, `seedB?: number`, `label?: string`, com `teamAId: string | null` e `teamBId: string | null`.

### 3. Gerador de calendário semanal (`src/logic/championshipSchedule.ts`)

Módulo puro e determinístico:

- Entrada: `teamIds`, `format`, `recurrenceRule`, `regulation`.
- Quando `regulation.gamesPerWeek` não estiver definido: delega ao fluxo legado (`generateTournamentSchedule` + `generateRoundDates`).
- Quando `regulation.gamesPerWeek` estiver definido (ex.: `2`, `slotTimes: ['20:00', '21:05']`):
  1. Gera todos os confrontos do turno único (ou turno/returno): $M$ partidas.
  2. Calcula $W = \lceil M / G \rceil$ semanas classificatórias (para $N = 6, G = 2$: $W = 8$, com 2 jogos nas Semanas 1–7 e 1 jogo na Semana 8).
  3. **Backtracking determinístico com poda (CSP):**
     - Cada semana recebe $k_w$ partidas com times disjuntos (ninguém joga 2 vezes na mesma noite).
     - Se `preventConsecutiveByes = true`: todo time que folgou na semana $w - 1$ **deve** jogar na semana $w$. Para 6 equipes e 2 jogos/semana, os 2 times que folgaram na Semana 7 se enfrentam no único jogo da Semana 8, garantindo **0 folgas consecutivas** em todas as 8 semanas.
     - Otimiza equilíbrio de horários (`slotTimes[0]` vs `slotTimes[1]`) para que cada equipe jogue 2–3 vezes em cada horário.
     - Se a combinação de times e jogos/semana for matematicamente inviável para a trava de folga, retorna `productError` explicando o motivo (nunca loop infinito nem agenda inválida).
  4. **Janela reserva:** se `includeReserveSlot = true`, preenche o(s) slot(s) vagos da última semana classificatória (Semana 8, slot 2, `21:05`) com `stage: 'reserve'`, `teamAId: null`, `teamBId: null`, `label: 'Janela reserva / Jogo das Estrelas'`. Se a última semana classificatória for cheia ($M \bmod G = 0$), adiciona uma semana reserva antes das finais.
  5. **Fase final (`playoffs.enabled = true`):** adiciona a semana seguinte (Semana 9):
     - `third_place` (se `playoffs.thirdPlace && teamIds.length >= 4`): `slotIndex: 1`, `slotTimes[0]` (`20:00`), `seedA: 3`, `seedB: 4`.
     - `final` (se `playoffs.final`): `slotIndex: 2`, `slotTimes[1]` (`21:05`), `seedA: 1`, `seedB: 2`.

### 4. Regras de pontuação, W.O., desempate CBV e resolução da Semana 9

- **Materialização (`materializeRound` em `src/application/championshipUseCases.ts`):**
  - Rejeita `stage === 'reserve'` sem times escolhidos e rejeita `third_place`/`final` enquanto `teamAId` ou `teamBId` estiver `null`.
  - Lê `setTargets = regulation.setTargets ?? [15]` e `tieBreakMethod = regulation.tieBreakMethod ?? 'direct_3'`, gravando no `Session.config` e em `Game.setTargets` + `Game.metadata` (`{ setTargets, tieBreakMethod, maxPoints }`) e `Game.stage = round.stage`.
- **W.O. (`createWalkoverResult` em `src/logic/tournament.ts`):**
  - Aceita parâmetro opcional `walkoverScore?: { setsWon: number; setPoints: number }`.
  - Quando multi-set (`setsWon: 2, setPoints: 25`), gera `sets: [{ scoreA: 25, scoreB: 0 }, { scoreA: 25, scoreB: 0 }]` (invertido se B vencer), `scoreA: 25, scoreB: 0`, `status: 'walkover'`.
- **Classificação (`calculateTournamentStandings` em `src/logic/tournament.ts`):**
  - Filtra jogos de classificação: considera apenas `stage === 'group'` (ou `!stage` em jogos legados) — **exclui `stage === 'reserve'`, `third_place` e `final` da pontuação da fase classificatória**.
  - `TournamentStanding` ganha `setsWon`, `setsLost`, `setAverage`, `pointAverage`.
  - Pontuação por placar de sets: quando `win20`/`win21`/`loss02`/`loss12` estiverem definidos e o jogo tiver `sets.length >= 2`, atribui `win20`/`loss02` em `2×0` (incluindo W.O.) e `win21`/`loss12` em `2×1`.
  - Critérios de desempate configuráveis via `standingsRules`:
    - Sem `standingsRules`: preserva exatamente a ordem legada.
    - Com `['wins', 'classificationPoints', 'setAverage', 'pointAverage', 'headToHead']`:
      1. `wins` (desc)
      2. `classificationPoints` (desc)
      3. `setAverage` (`setsLost === 0 ? (setsWon > 0 ? Infinity : 0) : setsWon / setsLost`, desc)
      4. `pointAverage` (`pointsAgainst === 0 ? (pointsFor > 0 ? Infinity : 0) : pointsFor / pointsAgainst`, desc)
      5. `headToHead`: para 2 times empatados nos 4 critérios anteriores, vencedor do confronto direto; para 3+ times empatados, mini-tabela (`wins → classificationPoints → SA → PA`) considerando apenas os jogos entre os empatados.
  - `applyFinalResults` continua aplicando o pódio final (`1º`, `2º`, `3º`, `4º`) a partir dos jogos finalizados `final` e `third_place`.
- **Resolução automática da Semana 9 (`resolveChampionshipPlayoffs` em `src/application/championshipUseCases.ts`):**
  - Verifica se todas as rodadas `stage === 'group'` não puladas possuem jogo finalizado (`finished` ou `walkover`).
  - Calcula `standings` da fase classificatória e retorna o mapeamento `{ roundId, teamAId, teamBId }` para `third_place` (`seedA: 3, seedB: 4`) e `final` (`seedA: 1, seedB: 2`).
  - Disparada automaticamente ao concluir a última rodada classificatória (enquanto as finais ainda não tiverem `sessionId`) e também acessível via botão explícito do organizador ("Atualizar confrontos da final").

### 5. Interações com Cards, Avaliações, Evolução e Prêmios

- **W.O. blindado:**
  - `rating.ts` (`calculateMatchRating`, `calculateSessionRating`), `progression.ts` (`applySessionProgression`), `myCards.ts` (`jogouNaPelada`), `statistics.ts` e `career_events` no banco ignoram partidas `status === 'walkover'`.
- **Janela reserva (`stage === 'reserve'`):**
  - Nunca entra na tabela de classificação nem em `getSeasonAwards`; quando disputada como amistoso (`finished`), alimenta normalmente `Sua Noite`, `Minha Carta` e carreira da comunidade.
- **Partidas oficiais (`group`, `third_place`, `final` com `status === 'finished'`):**
  - Alimentam `Minha Carta`, `Sua Noite`, forma atual (`autoFormFromHistory`), marcos de carreira (`career_events`) e Prêmios da Liga (`getSeasonAwards`), sem sobrescrever as avaliações canônicas dos avaliadores da comunidade.

### 6. Interface (Wizard e Detalhe da Liga)

- **`ChampionshipWizardView.tsx`:**
  - Seletor de preset no Passo 1: *"Pontos Corridos + Finais (25/25/15 · 3 direto)"* (padrão recomendado) ou *"Liga simples (1 set de 15)"*.
  - Controles de horários por noite (`20:00` e `21:05`), jogos/semana, checkboxes de trava de folga consecutiva, janela reserva e fase final (3º lugar + Final), regras de sets (`25 / 25 / 15`, `3 direto`), pontuação (`2×0` = `3/0`, `2×1` = `2/1`, W.O. = `2×0` `25×0 / 25×0`) e ordem de desempate CBV.
  - Prévia no Passo 4 listando todas as **9 semanas**, horários de cada partida, quais equipes folgam em cada semana (confirmando visualmente 0 folgas seguidas), a janela reserva da Semana 8 e os confrontos `3º × 4º` / `1º × 2º` da Semana 9.
- **`ChampionshipDetailView.tsx`:**
  - **Aba Tabela:** colunas `Pos`, `Equipe`, `J`, `V`, `D`, `Pts`, `Sets (SP/SC)`, `SA`, `Pontos (PP/PC)`, `PA`, com `∞` para average perfeito e tooltip/badge com o critério de desempate aplicado.
  - **Aba Rodadas:** agrupada por semana (Semanas 1–9), exibindo horário (`20h00` / `21h05`), badge de folga das equipes daquela semana, card da janela reserva na Semana 8 (com opção de agendar amistoso ou receber remarcação), cards da Semana 9 (bloqueados até fechar Semana 8; botão de recalcular antes de iniciar), e ação de **Registrar W.O.** (para admin/organizador em rodadas abertas) que escolhe a equipe vencedora, cria/finaliza a sessão da rodada com jogo `status = 'walkover'` (`2×0`, `25×0 / 25×0`) e vincula a rodada na nuvem sem alterar cards, notas ou carreira.
  - **Aba Governança:** ao solicitar remarcação, oferece atalho rápido para selecionar a **janela reserva da Semana 8** se ela ainda estiver livre.

## Estratégia de testes e verificação

1. **Unitários (TDD):**
   - `championshipSchedule.test.ts`: prova para 6 equipes (15 jogos em 8 semanas, 5 jogos/equipe, 0 jogos duplicados na mesma noite, 0 folgas consecutivas nas 8 semanas, janela reserva na Semana 8 às 21h05, Semana 9 com `3º×4º` às 20h00 e `1º×2º` às 21h05), além de 4/5/8 equipes e rejeição limpa de combinações inviáveis.
   - `session.test.ts`: confirma explicitamente `setTargets: [25, 25, 15]` com `direct_3` (`25×23`, `24×24 → 27×24 / 27×26`, `15×13`, `14×14 → 17×14 / 17×16`).
   - `tournament.test.ts`: pontuação `2×0` (`3/0`) e `2×1` (`2/1`), W.O. (`25×0 / 25×0`), `SA`/`PA` com divisão por zero (`∞`), ordem exata `V → Pts → SA → PA → CD` (inclusive empate triplo), exclusão de `stage === 'reserve'`.
   - `rating.test.ts`, `progression.test.ts`, `myCards.test.ts`: prova que `status === 'walkover'` não gera nota, não evolui atributos e não entra em `Minha Carta`.
   - `championshipUseCases.test.ts`: materialização `25/25/15` + resolução automática da Semana 9.
2. **Postgres real (`src/test/db/championshipRegulationAndFinals.dbtest.ts`):**
   - Valida constraints de `stage`/`team_a_id`/`team_b_id`/`seed_a`/`seed_b`, RPC `set_championship_playoff_teams`, remarcação para a janela reserva e exclusão de `walkover` em `career_events`.
3. **UI (`Vitest + RTL`):** `ChampionshipWizardView.spec.tsx` (preset de 9 semanas + prévia) e `ChampionshipDetailView.spec.tsx` (colunas SA/PA, Semana 8 reserva, Semana 9 bloqueada → resolvida, W.O.).
4. **CI completo:** `typecheck → lint:eslint → format:check → test → test:db → build`.
