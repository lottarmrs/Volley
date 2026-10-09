# Roadmap de fluxos e telas — Panelinha

> Levantado em **2026-09-24**, lendo o roteador, os guardas e o sync, e rodando
> 790 testes contra um PostgreSQL de verdade no Docker. Cada afirmação aqui tem
> uma referência `arquivo:linha` ou um teste que a sustenta. Onde eu supus, está
> escrito que supus.
>
> Este documento responde a três perguntas: **que telas existem**, **quem
> consegue chegar em cada uma** e **onde o caminho quebra**. A ordem de trabalho
> no fim sai disso, não de preferência.

---

## 1. O mapa das telas

Rotas em `src/app/AppRouter.tsx`. A coluna "quem chega" é o que existe hoje na
interface, não o que a rota aceita.

### Fora de qualquer conta

| Rota                  | Tela                   | Quem chega                       |
| --------------------- | ---------------------- | -------------------------------- |
| `/entrar`, `/cadastro` | `LoginPage`            | link do muro de conta, ou direto |
| `/recuperar-senha`     | `PasswordRecoveryPage` | link do login                    |
| `/verificar-email`     | `EmailVerificationPage` | redirecionamento do estado de auth |
| `/escolher-username`   | `UsernameOnboardingPage` | idem                           |
| `/configurar-mfa`, `/confirmar-mfa` | telas de MFA | perfil, e o gate do AAL2        |
| `/auth/callback`, `/auth/loading` | `AuthTransitionPage` | volta do e-mail / do Google |

### Modo local — funciona sem conta

| Rota              | Tela                 | Quem chega                       |
| ----------------- | -------------------- | -------------------------------- |
| `/painel`         | `Dashboard`          | raiz do app                      |
| `/comecar`        | `QuickStartView`     | primeiro uso                     |
| `/pelada/resumo`  | `SessionRecapView`   | fim da sessão ao vivo            |
| `/sessao/ativa`   | sessão ao vivo local | painel, quando há sessão ativa   |

### Exige conta (`AccountGate`)

| Rota                   | Tela                  | Quem chega                        |
| ---------------------- | --------------------- | --------------------------------- |
| `/agenda`              | `AgendaView`          | painel ("histórico")              |
| `/comunidades`         | `CommunitiesView`     | painel ×2 ("atletas", "comunidades") |
| `/perfil`, `/perfil/sync` | perfil e sync      | cabeçalho                         |
| `/ligas*`              | ligas                 | comunidade → aba Ligas            |
| `/plataforma`          | admin                 | só perfil de plataforma           |

### Dentro de uma comunidade (`/comunidades/:id/…`)

| Rota                          | Tela                      | Quem chega                            |
| ----------------------------- | ------------------------- | ------------------------------------- |
| `` (índice)                   | `CommunityOverviewArea`   | lista de comunidades                  |
| `pessoas`                     | elenco                    | abas da comunidade                    |
| `pessoas/editar-atleta/:id`   | `PlayerEditView`          | elenco                                |
| `sessoes`                     | `HistoryView` (lista)     | abas                                  |
| `sessoes/:id`                 | `HistoryView` (detalhe)   | lista de sessões                      |
| **`sessoes/:id/inscricao`**   | `RegistrationBoardView`   | **painel (próxima pelada), agenda e link compartilhado** |
| `sessoes/nova`                | `SessionWizard`           | botão "marcar pelada"                 |
| `sessoes/ativa`               | sessão ao vivo            | wizard, ao iniciar                    |
| `sessoes/presenca`            | presença                  | abas                                  |
| `sessoes/lista-whatsapp`      | listas de WhatsApp        | abas                                  |
| `sessoes/torneios`            | torneios                  | abas                                  |
| `desempenho*`                 | estatísticas e histórico  | abas                                  |
| `gestao`, `gestao/regras`, `gestao/dados` | gestão        | abas                                  |

---

## 2. As jornadas, e onde elas quebram

### 2.1 Quem organiza marca a pelada

```
painel → comunidade → "marcar pelada" → SessionWizard
       → escolhe elenco → sorteia → confirma → sessão ao vivo
```

**Corrigido em 2026-09-24.** Até então a pelada só existia em `sess.sessions`
depois de `confirmDivision`: antes disso vivia só em `activeSession`, não
aparecia na agenda nem no painel, e nascia com a data de hoje. Não existia
marcar pelada para depois, e tudo que depende de antecedência — inscrição,
pagamento, convite — estava em cima de um alicerce que não existia.

O primeiro passo do wizard agora tem **"Marcar pelada"**: guarda a data
escolhida na lista do grupo, sem sortear, e oferece o atalho para abrir a lista.
O caso de uso recusa o que produziria pelada inalcançável — data no passado,
data inválida, pelada sem comunidade e pelada já sorteada.

### 2.2 O atleta entra na lista

```
painel → cartão "próxima pelada" → inscrição → "Quero jogar"
```

**Corrigido.** O cartão e a agenda listam sessões em `sess.sessions` com data
`>= hoje` (`agendaViewModel.ts:33-37`). Como a pelada agora entra lá ao ser
marcada, a inscrição ficou alcançável antes do sorteio — que é quando ela
serve.

**Quebra 2:** entrar na lista exige **três** coisas no servidor, provadas em
`registrationCoherence.dbtest.ts`: participação ativa na comunidade, uma ficha
de atleta ligada à conta, e estar no elenco daquela comunidade. As três falham
com `42501`. O produto traduzia uma frase só — corrigido em 2026-09-24, agora
são três frases.

### 2.3 Quem recebe o link

Banco verificado em 2026-10-09: `preview_pelada_entry` resolve comunidade por id cloud ou local,
valida a sessão e entrega contexto mínimo. Pedidos por qualquer porta preservam pending/active e
recusam rejected/invited ou banimento. Convite pessoal consumido autoriza somente sua própria conta;
a aprovação continua separada. `entryLinks.dbtest.ts` guarda essas regras. A chegada pública
está integrada e testada por specs e bancadas; a prova com Auth/API reais segue em execução.

```
WhatsApp → /comunidades/:c/sessoes/:s/inscricao
```

**O que funciona hoje** (2026-10-09): `PeladaEntryGate` recebe o link antes de
`CommunityShell`. Quem já é da comunidade aguarda o cache atualizado e abre a lista;
id cloud é traduzido para a rota local, preservando query e fragmento.

**Quem não é do grupo** vê o contexto e solicita entrada pelo mesmo link principal.
O cadastro contextual transmite a intenção e envia uma vez quando a conta fica pronta;
signin mantém a ação explícita. `/convite/:codigo?pelada=:id` continua compatível e
confere no servidor que a sessão pertence à comunidade. A mensagem de compartilhar
carrega somente o link principal.

**Nome e data** vêm do quadro desde a migration `registration_board_session_facts`:
quem chega pelo link vê a pelada inteira, não um cabeçalho vazio.

**Aprovação:** concede vínculo ativo, assento no elenco e a participação target usada pelas
policies de leitura. As RPCs mantêm as verificações anteriores e também retiram o acesso target
na remoção/saída. O espelho genérico continua limitado às comunidades legadas.
Pedido não reserva vaga. Cadastro por convite pessoal preserva a ficha e completa somente
os dados faltantes. Falha de leitura ou envio preserva o destino e oferece retry.

**Prova em 2026-10-09:** seis E2E contra Docker/Auth/API reais, com confirmação por Mailpit em
outro contexto, retorno com query/fragmento e MFA, aprovação pela tela, uma ficha/participação e
zero inscrições antes do toque. Revogação, corrida de consumo e resposta perdida também passaram.
Evidências em `docs/verification/2026-10-09-convites.md`; menu físico ainda não observado.

### 2.4 Entrar na comunidade

```
/comunidades → "entrar com código" (modal) → digita o código → pedido → aprovação
```

**Corrigido em 2026-09-24.** O código de convite não tinha URL: `JoinCommunityByCode`
só existia como modal dentro de `CommunitiesView`, então era preciso dizer o
código e torcer para a pessoa achar o modal. Agora há a rota `/convite/:codigo`,
e qualquer membro pode compartilhá-la — a policy de `communities` já deixa quem
tem papel ler o `join_code`. Criar o código e aprovar a entrada continuam sendo
de quem administra.

**Segue aberto:** depois de aprovada, a pessoa ainda precisa de ficha de atleta e
de entrar no elenco, e ninguém lhe explica isso (fatia 3).

### 2.5 Quem organiza passa a pelada adiante

```
inscrição → "Quem organiza" → assumir, ou escolher a pessoa
```

Funciona (2026-09-24). Tirar a responsabilidade de quem está organizando **trava
a lista aberta no meio do caminho**, com `42501` e sem explicação — provado em
`registrationCoherence.dbtest.ts`. A ação passou a pedir confirmação dizendo
exatamente isso; o comportamento do servidor não mudou.

---

## 3. Achados, com a evidência

| #   | Achado                                                                                                              | Evidência                          | Situação |
| --- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | -------- |
| 1   | A inscrição só é alcançável **depois** do sorteio                                                                    | `useSessionWizard.ts:508`, `agendaViewModel.ts:33` | **corrigido** |
| 2   | Não existe marcar pelada futura: nasce com a data de hoje                                                            | `sessionLifecycleUseCases.ts:112`  | **corrigido** |
| 3   | Entrar na lista tem três recusas distintas e o produto dava uma frase só                                             | `registrationCoherence.dbtest.ts`  | **corrigido** |
| 4   | Tirar a organização não parava de pé: o espelho do cargo legado a devolvia                                           | idem                               | **corrigido** |
| 5   | Tirar a responsabilidade tranca a lista aberta, sem aviso                                                            | idem                               | **corrigido** (confirmação diz a consequência) |
| 6   | Sessão `IN_PROGRESS` recusa quem entra, mas a janela continua anunciando `OPEN`                                      | idem                               | **corrigido** |
| 7   | Sessão target nunca desce para outro aparelho                                                                        | `operationalCloudService.ts:72`, `targetSessionVisibility.dbtest.ts` | aberto — **dois portões**, ver abaixo |
| 8   | O muro de conta perdia o destino                                                                                     | `AccountRequiredView.tsx`          | **corrigido** |
| 9   | O convite da inscrição era inalcançável: `CommunityShell` corre antes do `AccountGate`                                | `communityRoutes.tsx:61`           | **corrigido para quem não tem conta** |
| 10  | Quem tem conta e não é da comunidade perde o link                                                                    | `appRoutes.ts:71`                  | **corrigido** (rota `/convite/:codigo`) |
| 11  | O código de convite não tem URL                                                                                      | `CommunitiesView.tsx:315`          | **corrigido** |
| 12  | Quem chega pelo link não vê a data da pelada                                                                         | `registrationBoard.ts:21-38`       | **corrigido** |
| 15  | **Membro comum não lê sessão nenhuma da própria comunidade** — a policy chama `current_user_has_community_role` sem papéis, e o padrão exclui `member` | `targetSessionVisibility.dbtest.ts` | aberto |
| 13  | `read_team_candidate_set` continua sem consumidor                                                                    | mapa de alcançabilidade            | aberto |
| 14  | Dez travas explícitas abaixo de 44px sobraram                                                                        | varredura de 2026-09-23            | aberto |

---

## 4. A ordem de trabalho

A régua é a mesma do mapa de alcançabilidade: **uma fatia que não é alcançável
por um usuário entrega infraestrutura, não software.**

### Fatia 1 — Marcar a pelada antes do dia _(destrava tudo)_

Sem isto, inscrição, pagamento, convite e compartilhamento não têm quando
acontecer. A pelada precisa existir, com data escolhida, antes do sorteio: o
wizard grava a sessão em `sess.sessions` num estado anterior ao sorteio, com
data editável, e ela passa a aparecer na agenda e no painel.

Toca: `sessionLifecycleUseCases`, `useSessionWizard`, `agendaViewModel`,
`SessionWizard`. Fecha os achados **1** e **2**.

### Fatia 2 — Convite por link, com código

Uma rota `/convite/:codigo` que não depende de estado local: mostra a comunidade
e, se vier com a pelada, mostra a pelada; pede a conta quando falta; pede entrada
na comunidade em um toque. O botão de compartilhar passa a gerar este link
quando quem recebe ainda não é do grupo.

Fecha **10** e **11**. Depende da 1 para ter o que anunciar.

### Fatia 3 — A pessoa nova vira atleta sem pedir ajuda ✅

**Feita em 2026-09-24, e o diagnóstico mudou a solução.** Eu ia construir uma
tela que oferecesse o passo seguinte. Investigando, o problema era outro:
existiam **duas** formas de dizer "esta conta é este atleta", e a aprovação só
preenchia uma.

- `players.user_id` — o que `build_registration_board` devolve como
  `viewer_player_id`, ou seja, o que a **tela** mostra;
- `player_account_links` com status `ACTIVE` — o que
  `current_user_active_player_id()` lê, ou seja, o que `join_registration`
  **exige**.

`enroll_approved_member` já criava a ficha e punha a pessoa no elenco, mas não
criava o vínculo. Ela se via como atleta na tela e levava `42501` ao tocar
"Quero jogar", com uma mensagem que não tinha como resolver sozinha.

A migration `approved_member_account_link` faz a aprovação criar também o
vínculo, com provenance `ORGANIZER_ASSIGNED`. Idempotente, respeitando as duas
unicidades parciais, e sem reescrever vínculo que a pessoa já tivesse.
**Nenhuma tela foi necessária** — `approvedMemberCanJoin.dbtest.ts` prova a
jornada inteira, do pedido de entrada até a vaga.

### Fatia 4 — A janela para de mentir

`build_registration_board` passa a devolver nome, data e o ciclo de vida da
sessão. Com isso o link mostra a pelada inteira (**12**), a janela deixa de
anunciar `OPEN` numa sessão que já começou (**6**), e a tela para de depender de
cópia local para o cabeçalho.

### Fatia 5 — Tirar a organização com consequência visível

Avisar quem administra que aquela pessoa está organizando uma pelada com lista
aberta, e o que acontece se a responsabilidade sair (**5**). Alternativa de
fundo, decidida à parte: fazer `session.manage` vir da atribuição na sessão em
vez da responsabilidade da comunidade — mexe num portão do qual W3 e W4 inteiras
dependem.

### Fatia 6 — Sessão target visível em outro aparelho

Tentada em 2026-09-24 e **devolvida ao roadmap com o diagnóstico completo**. São
dois portões, não um:

1. **O filtro do cliente.** `scopeOperationalFetch` restringe `sessions` a
   `authority_model = 'legacy'`. Tirá-lo é uma linha, mas quebra o invariante
   `AF-TARGET-005` — "sessão target nunca entra na autoridade nem no merge por
   timestamp do sync genérico" —, cujo gatilho de remoção exige **fronteira
   equivalente ou mais forte**. Baixar a sessão target sem construir essa
   fronteira a joga no merge genérico, que é exatamente o que a regra proíbe.
2. **A política de leitura.** Medido em `targetSessionVisibility.dbtest.ts`: a
   policy de `sessions` chama `current_user_has_community_role(community_id)`
   sem passar papéis, e o padrão da função é `['owner','admin','moderator']`.
   Um `member` comum **não lê sessão nenhuma** da própria comunidade — legada ou
   target. Então, mesmo removendo o filtro, o atleta continuaria sem ver a
   pelada. Alargar isso é decisão de permissão, não de sync.

A fatia precisa das duas coisas: uma fronteira de leitura que não passe pelo
merge genérico, e a decisão sobre o que um `member` pode ler.

### Fatia 7 — Varredura de acabamento

As dez travas abaixo de 44px (**14**), o conjunto de candidatos publicado sem
leitor (**13**), o `AvatarApprovalInbox` sem tela, o selo de pedido de entrada, o
destino da autoavaliação, exclusão de conta e privacidade do bucket de avatar.

### Projeto tempo real (desde 2026-09-30)

O sync sai em cinco partes, nesta ordem: **1** comunidade, elenco, membros e regras online
(feita); **2** peladas e histórico (feita: toda pelada com conta nasce marcada com horário e
lista, a tela da pelada mostra o próximo passo, o sortear parte dos confirmados e a pelada rápida
escolhe do elenco; ver `docs/JORNADA.md`, etapas 4 a 10); **3** pelada ao vivo com membros acompanhando (só o placar
guarda fila sem sinal); **4** ligas, presença, listas de WhatsApp e modelos; **5** remoção do
`syncService` e do `localStorage` de dados de conta, deixando sem conta só a pelada rápida.

---

## 5. O que este documento não decide

- **Se `ORGANIZER` deve deixar de ser pré-requisito** para escrever numa pelada.
  É mudança de modelo de autorização, com spec própria.
- **Se a pelada pode ser pública** — hoje toda tela de comunidade exige conta, e
  um convite realmente aberto (ver a pelada antes de se cadastrar) é decisão de
  produto, não de arquitetura.
- **Se o pagamento vira valor**, e não só pago/não pago.
