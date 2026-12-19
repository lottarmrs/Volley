# A jornada, etapa por etapa — banco de perguntas

> Levantado em **2026-09-24**. Este documento não é um mapa: é a **lista de
> perguntas** que precisa estar respondida antes de cada etapa ser considerada
> pronta. Cada resposta traz evidência — um teste, um `arquivo:linha` — ou está
> marcada ❓ **aberta**.
>
> Regra de uso: **não se avança de etapa com pergunta vermelha em aberto.**
>
> As simulações que atravessam tudo: **A.** pessoa nova sem conta · **B.** quem
> cria a própria comunidade · **C.** quem foi convidada por link · **D.**
> internet caindo · **E.** segunda pessoa, outro aparelho.
>
> Simulado contra PostgreSQL de verdade em `src/test/db/jornadaDoZero.dbtest.ts`.

---

## Como fazer as perguntas

Em toda etapa, quatro famílias, nesta ordem:

1. **De onde a pessoa veio?** Quais entradas levam aqui, e o que cada uma já
   estabeleceu antes de chegar.
2. **E se estiver vazio?** Sem membros, sem elenco, sem regras, sem histórico.
   O caso vazio é o primeiro uso de todo mundo, e é o que menos se testa.
3. **É a hora certa de pedir isto?** Um campo pedido cedo demais é um muro.
   Se não é a hora, qual é.
4. **E quando falha?** Rede, permissão, concorrência, segundo aparelho.

---

## Etapa 0 — Chegada, sem conta

**De onde veio:** primeiro acesso, ou link compartilhado.

| # | Pergunta | Resposta |
|---|----------|----------|
| 0.1 | Dá para usar sem conta? | ✅ Sim. `resolveAccessLevel` → `guest`; sortear e marcar ponto são locais. |
| 0.2 | E se a pessoa veio de um link de pelada? | ✅ A chegada pública consulta o contexto mínimo antes de abrir a comunidade. Cadastro carrega o destino completo; entrar com conta existente conserva o pedido manual. Membro aguarda a atualização do cache antes do shell (`PeladaEntryGate`, `useEntryInvite`, specs e bancada `entrada-pelada`). ✅ Playwright com Auth real, confirmação em contexto vazio, query/fragmento e MFA: `convites.spec.ts`, relatório `docs/verification/2026-10-09-convites.md`. |
| 0.3 | E sem internet? | ✅ Sortear e marcar localmente continuam disponíveis. Convites e pedidos online exigem conexão e oferecem recuperação; não ficam em fila (`invitationUseCases.test.ts`). |
| 0.4 | A pessoa entende que está em modo local? | ❓ **Aberta.** Não verifiquei se a interface diz isso em algum lugar. |

---

## Etapa 1 — Criar conta

| # | Pergunta | Resposta |
|---|----------|----------|
| 1.1 | O destino sobrevive à confirmação por e-mail? | ✅ Caminho, query e fragmento vão no callback e no armazenamento; as etapas intermediárias leem sem consumir. O callback também funciona numa aba com armazenamento vazio (`authReturnTo.test.ts`, `authClient.test.ts`, `AuthGuard.spec.tsx`). Playwright confirmou pelo Mailpit em contexto vazio e voltou à mesma pelada, inclusive depois de completar a ficha (`convites.spec.ts`). URLs externas, barras invertidas, controles e percentuais malformados são recusados. |
| 1.2 | E se a rede cair no meio do cadastro? | ❓ **Aberta.** Não verifiquei a mensagem. |
| 1.3 | O que a pessoa já tem ao sair daqui? | Conta e ficha própria. Convite pessoal mantém a ficha e o assento existentes; o cadastro por si só não concede participação nem vínculo ACTIVE. A aprovação também grava a participação target usada pela leitura, e só depois a pessoa decide entrar na lista (`entryLinks.dbtest.ts`, `convites.spec.ts`). |
| 1.4 | O que a conta pede além do nome de usuário? | ✅ **Desde 2026-09-28.** A ficha do atleta: gênero, posição principal, altura e mão dominante são obrigatórios (apelido e posições secundárias, opcionais). A tela é `/completar-ficha` (`CompleteAthleteProfilePage.tsx`), com o mesmo `AthleteProfileForm` usado em Minha ficha e em Convidados. |
| 1.5 | E as contas antigas, que já tinham conta antes da ficha existir? | ✅ Caem na mesma tela no próximo acesso — o servidor responde `needs_athlete_profile` enquanto faltar qualquer um dos quatro obrigatórios (`ensure_account_ready`), e a sessão prende em `/completar-ficha` até a conta preencher. `fichaDoAtleta.dbtest.ts`: `com nome de usuario e ficha vazia, needs_athlete_profile`, `faltando qualquer um dos quatro obrigatorios, continua needs_athlete_profile`, `com os quatro obrigatorios, ready`. |
| 1.6 | O destino sobrevive a preencher a ficha? | ✅ Sim, mesmo padrão da 1.1 — vem de `location.state.from` e volta para onde a pessoa ia. `CompleteAthleteProfilePage.spec.tsx`: `salva, atualiza a sessao e segue para o destino guardado`. |
| 1.7 | Quem edita a ficha, depois de criada? | ✅ **Só a própria conta.** A policy de `update` de `players` e a RPC `update_my_athlete_profile` recusam qualquer outra conta, inclusive dono e admin da comunidade. `fichaDoAtleta.dbtest.ts`: `dono da comunidade nao altera nenhuma coluna de ficha com conta`, `o atleta altera a propria ficha, mesmo quando outra conta e o owner_id`, `ficha sem conta continua editavel por dono da comunidade e pelo owner_id` (convidado é a exceção — sem conta, dono/admin editam em Gestão → Convidados). |
| 1.8 | O atleta vê a própria avaliação? | ✅ **Desde 2026-09-29, na carta.** Tocar em si mesmo em Pessoas abre a carta com a aba "Avaliação": média por fundamento nesta comunidade, sem dizer quem deu cada nota. Quem avalia vê a de todos; os demais membros, só a carta. `perfilDoAtleta.dbtest.ts` (`o atleta le a propria avaliacao e nao a de outro`), `PlayersView.spec.tsx`. |
| 1.9 | Quem troca a foto de um atleta? | ✅ **Com conta, só a própria conta**, em Minha ficha; **convidado**, dono ou admin da comunidade, em Gestão → Convidados. Nos dois casos vale na hora — não há mais aprovação. `perfilDoAtleta.dbtest.ts`. |
| 1.10 | O que é "presença frequente"? | ✅ **Calculada, desde 2026-09-29:** esteve em pelo menos metade das até 6 últimas peladas encerradas da comunidade (`isFrequentInCommunity`, `community.test.ts`). Ninguém marca. Limite: quem não lê as peladas da comunidade (o membro, até a P17) não vê ninguém como frequente. |
| 1.11 | Quem vê os números da carta? | ✅ Desde 2026-10-05, qualquer membro ativo: OVR e 6 stats saem da avaliação da comunidade (`get_community_card_stats`, `noiteDoAtleta.dbtest.ts`). Sem dimensão avaliada a carta mostra "?" / "—" / "Aguardando avaliação" (também no texto de exportar e compartilhar). A aba Avaliação, com cobertura, segue só para quem avalia e o próprio atleta. |
| 1.12 | O que o atleta vê no próprio perfil? | ✅ **Desde 2026-10-07, "Minha carta":** em Meu perfil, um baralho em leque com uma carta por comunidade (números da avaliação daquela comunidade; sem avaliação, "?"; carregando, esqueleto), legenda com "N de M conquistas", última noite, Compartilhar, Abrir comunidade e "Ver perfil de atleta" (tocar na carta da frente faz o mesmo). **Duas páginas:** o leque em `/perfil?comunidade=<id>` e o perfil de atleta em `/perfil?comunidade=<id>&vista=atleta` (abre empilhando no histórico; "Mostrar minha carta" volta à mesma carta com replace), cujas abas trazem o álbum de conquistas da carta (desbloqueadas, perto de sair com barra limitada a 95%, bloqueadas com a regra) e a coleção de edições MVP, Maestro e Muralha com a data da noite. Endereço do leque: "Ver minha carta" (fim de Sua noite) e "Ver em Minha carta" (a própria carta em Pessoas) abrem nele. Saíram do perfil todos os números inventados (atributos 7, OVR 70, partidas 12, camisa 10, "Atleta Polivalente", galeria fixa, "Minhas comunidades"). Limite: comunidade sem pelada pode ter "Joga em Qualquer Lugar" desbloqueada e "Nível Seleção" perto, pois essas conquistas vêm dos atributos. (`myCards.test.ts`, `MyCardDeck.spec.tsx`, `perfilRoute.spec.tsx`, `UserProfileView.spec.tsx`, `useCardStatsForCommunities.spec.tsx`) |
| 1.13 | De onde vêm as edições colecionadas? | ✅ Das noites encerradas, pela mesma regra da edição atual (`editionHistory`, `futCards.test.ts`). Limite: a edição antiga aparece com os números de hoje e a data da noite — não guardamos a avaliação por época. |

---

## Etapa 2 — Ter uma comunidade

**De onde veio:** criar a própria (2a) ou entrar por convite (2b).

### As quatro coisas que se confundem

Uma pessoa só joga quando tem **quatro**, e elas são independentes:

| | O que é | Onde vive |
|---|---|---|
| **Participação** | pertencer ao grupo | `community_members` / `community_memberships` |
| **Ficha de atleta** | existir como jogador | `players` |
| **Vínculo de conta** | *esta conta* é *esta ficha* | `player_account_links` com `ACTIVE` |
| **Elenco** | ser atleta *daquela* comunidade | `community_players` |

| # | Pergunta | Resposta |
|---|----------|----------|
| 2.1 | Criar a comunidade dá quais dessas? | ✅ **As quatro**, desde 2026-09-24. Até então dava só a ficha, e quem criava a pelada não jogava nela (`jornadaDoZero.dbtest.ts`). |
| 2.2 | Entrar por convite dá quais? | O cadastro cria ou promove a ficha própria; o pedido fica pendente. A aprovação concede participação, vínculo ACTIVE e elenco, preservando a ficha existente. Nas comunidades target, ela também concede a participação canônica exigida pela leitura (`entryLinks.dbtest.ts`, `convites.spec.ts`). Nenhuma dessas etapas inscreve na pelada automaticamente. |
| 2.3 | E se a comunidade não tiver nuvem? | Funciona local, mas **a lista nunca abre**: `openRegistration` exige `cloudId`. |
| 2.4 | E se a pessoa já tinha ficha de outra comunidade? | ✅ O vínculo dela não é reescrito pela aprovação. |
| 2.5 | Com conta, de onde vêm comunidade, elenco, membros e regras? | ✅ Do banco, desde a parte 1 dos dados online (2026-09-30): `useCommunities`, `usePlayers`, `useCommunityRules` e `useCommunityMembers` leem por TanStack Query; o sync não sobe nem baixa mais essas quatro coisas (`syncService.test.ts`). |
| 2.6 | Com conta e sem sinal, dá para criar ou editar comunidade, convidado ou regra? | ✅ Não: a mudança aparece, volta atrás e o toast diz "Sem conexão. Tente de novo quando o sinal voltar." Nada fica pendente no aparelho (`useCommunities.spec`, `usePlayers.spec`, `useCommunityRules.spec`). |
| 2.7 | E se a leitura falhar? | ✅ Faixa com "Tentar de novo" por cima do que já estava na tela; enquanto carrega, a comunidade e o painel esperam em vez de redirecionar (`onlineStates.spec`). |
| 2.8 | A mudança de um aparelho chega no outro sem recarregar? | ❓ A ponte de tempo real (`useCommunityRealtime`) só manda reler e está coberta por spec com canal simulado; falta conferir no ar com duas abas. |

---

## Etapa 3 — Conseguir entrar numa lista

**De onde veio:** do painel, da agenda, ou do link compartilhado.

| # | Pergunta | Resposta |
|---|----------|----------|
| 3.1 | O que o servidor exige para entrar? | Três coisas, com frase própria para cada: participação, vínculo, elenco. |
| 3.2 | Quem pode criar um vínculo de conta? | Medido (ETAPA 4): **duas funções no banco inteiro**, `enroll_approved_member` e o reparo. A primeira roda por **duas portas**: aprovar um pedido de entrada e criar uma comunidade. O teste guarda essa lista fechada — se alguém abrir uma terceira porta, ele quebra. |
| 3.3 | Então quem cria a própria comunidade recebe vínculo? | ✅ **Sim, desde 2026-09-24.** `create_community_with_owner` passou a chamar `enroll_approved_member`, que é onde mora "esta pessoa é atleta desta comunidade". |
| 3.4 | Ela consegue entrar na pelada que ela mesma abriu? | ✅ Sim. Era o bloqueio nº 1 da jornada. |
| 3.5 | Criar duas comunidades duplica ficha ou vínculo? | ✅ Não: uma ficha e um vínculo por conta, e um assento de elenco por comunidade. |
| 3.6 | Quantas pessoas estavam presas em produção? | Zero, por acidente histórico — os 6 donos vieram do backfill de agosto. O buraco era das comunidades **novas**. |
| 3.7 | E se a comunidade não tem outros membros? | ✅ Quem criou já é atleta dela, então a lista nunca nasce vazia de gente elegível. |
| 3.8 | **É a hora certa de exigir vínculo?** | Sim — e a hora de **conceder** passou a ser quando a pessoa entra no grupo, por qualquer das duas portas. |
| 3.9 | Um convidado (atleta sem conta) pode estar em duas comunidades? | Não, desde 2026-09-29: o gatilho `zz_guard_guest_single_community` recusa o segundo vínculo ativo (`convidadoNumaComunidade.dbtest.ts`), e o convidado rápido só reaproveita convidado da mesma comunidade (`playerDuplicates.test.ts`). Quando o convidado ganha conta, a regra deixa de valer. |
| 3.10 | Duplicar a comunidade leva o elenco? | Não, desde 2026-09-29: copia só nome e regras (`CommunityDataArea.spec.tsx`). O elenco da nova se monta de novo — convidados cadastrados lá, contas pelo convite. |
| 3.11 | Como quem organiza compartilha a pelada? | ✅ "Compartilhar pelada" chama o menu do aparelho no toque. Se não houver menu ou ele recusar, a folha do app oferece copiar a mensagem inteira ou abrir WhatsApp por um novo toque; cancelar não abre outra folha. Specs de `share`, `exporters`, `ShareActions` e `ShareFallbackSheet`; bancada `preview/compartilhar.html`. ❓ Menu nativo em celular físico ainda não conferido. |
| 3.12 | O cadastro de convidado preserva sua ficha? | ✅ No Postgres do Docker, o convite pessoal de sete dias promove o mesmo id e preserva dados, avaliações versionadas e histórico. Dono/admin gera na ficha e compartilha por um novo toque; reemissão confirma a revogação. `/cadastro/atleta/:token` valida o contexto e só permite cadastro por e-mail/senha. A ficha própria carrega os dados existentes antes de salvar, preservando opcionais (`athleteSignupInvites.dbtest.ts`, specs de cadastro e ficha, bancada `cadastro-atleta`). Não concede participação nem vínculo ativo. ✅ Percurso real de emissão, Mailpit, ficha parcial, pedido, aprovação e inscrição: `convites.spec.ts`; SQL conserva o mesmo player e zero inscrições antes do toque. |
| 3.13 | Um pedido recusado pode ser reaberto por outro link? | ✅ Não: código, pelada e convite pessoal consumido usam a mesma regra. Recusa, convite administrativo e banimento bloqueiam o pedido; pendente/ativo preservam seu recibo. Prévia pública confere comunidade/sessão e não revela código, PIX nem elenco (`entryLinks.dbtest.ts`). A tela distingue falha de leitura e pedido, relê ao foco e só envia automaticamente após cadastro contextual correspondente (`useEntryInvite.spec.tsx`). ✅ API/Auth reais: offline sem escrita, perda de resposta após commit e recarga com um pedido; corrida de consumo com um vencedor. |

---

## Etapa 4 — Marcar a pelada

> Reescrita em **2026-09-30** com a parte 2 do tempo real
> ([spec](superpowers/specs/2026-09-30-peladas-online-design.md), seção "Fluxo da pelada").
> Toda pelada com conta nasce marcada e com lista; a exceção é a pelada rápida.

**De onde veio:** "Marcar pelada" no painel, na comunidade (inclusive a recém-criada, onde é o
primeiro passo), na área de presença e na agenda vazia. Com conta, todas levam a
`paths.sessaoNova`, que monta a tela curta (`MarkPeladaRoute`); sem conta, o assistente antigo.

### Perguntas gerais

| # | Pergunta | Resposta |
|---|----------|----------|
| 4.0 | Quem marca pelada? | ✅ Quem o servidor diz que organiza (`session.manage`, responsabilidade `ORGANIZER`). Sem a capacidade, `SessionCreationBlocked`. |
| 4.1 | O que se pede ao marcar? | ✅ Data, **horário (obrigatório)**, local, vagas e formato. Nada que dependa de gente. `MarkPeladaView.spec.tsx`. |
| 4.2 | O que acontece ao tocar "Marcar e abrir a lista"? | ✅ Cria a pelada no modelo do servidor, abre a lista e grava o local, numa vez (`markPelada`, `peladaFlowUseCases.test.ts`), e leva para a tela da pelada. |
| 4.3 | **É a hora certa de escolher atletas?** | ✅ **Não se escolhe.** Quem joga sai da lista; formato, regras e times ficam no sortear. |
| 4.4 | A sugestão de dia e horário vem de onde? | ✅ Do dia, horário, local e formato padrão da comunidade (`markPeladaDefaults.test.ts`). |
| 4.5 | E se não há sinal? | ✅ Marcar exige conexão; a falha aparece na tela e nada fica pela metade no aparelho. |
| 4.6 | Pelada rápida — o que é? | ✅ "Jogar agora", sem lista: escolhe a comunidade (sozinha se for uma), marca do elenco ou cola a lista do WhatsApp; nomes novos viram atletas antes de a pelada nascer (`quickPeladaRoute.spec.tsx`). Entra no histórico. |
| 4.7 | Pelada rápida sem comunidade para organizar? | ✅ Leva a `/comunidades`, para criar ou entrar numa. Sem conta, segue o caminho local de colar nomes. |
| 4.8 | Duas peladas no mesmo dia com o mesmo nome? | ❓ O nome é "Comunidade · sex 02/10"; duas no mesmo dia empatam. O horário aparece ao lado na agenda e no painel. **Não decidido** se precisa distinguir. |

---

## Etapa 4b — Avaliar o elenco

**De onde veio:** só o item "Avaliação" do menu da comunidade, que só aparece
para quem o servidor deixa avaliar. O link "Avaliar atleta" saiu com a tela de
edição de atleta em 2026-09-28 — não há mais entrada pelo perfil do atleta.
Levantado em 2026-09-25 — [spec](superpowers/specs/2026-09-25-avaliacao-da-comunidade-design.md).

| # | Pergunta | Resposta |
|---|----------|----------|
| 4b.1 | Quem avalia? | ✅ Dono e admin pelo cargo; quem eles designam, pela responsabilidade `EVALUATOR`. `avaliacaoDaComunidade.dbtest.ts`. |
| 4b.2 | Até 2026-09-25, alguém conseguia avaliar? | 🔴 **Não.** Em produção ninguém tinha `EVALUATOR`, e o cargo não dava a capacidade. |
| 4b.3 | Alguém avalia a si mesmo? | ✅ Não, salvo o único avaliador da comunidade, em caráter provisório. |
| 4b.4 | **E se a comunidade tem um avaliador só?** | ✅ Ele se autoavalia; a nota vale até a primeira nota de outra pessoa sobre ele, e então sai da média sem ser apagada. Designar alguém tira dele o direito de alterar a própria nota. |
| 4b.5 | E se o elenco estiver vazio? | ✅ "Ninguém no elenco ainda." `EvaluationRosterView.spec.tsx`. |
| 4b.6 | Quem avalia vê a nota dos outros? | ✅ Não, nem a média enquanto avalia: a média puxaria a nota para ela. Desde 2026-09-29 a média aparece **fora** da tela de avaliação, na aba "Avaliação" da carta do atleta (decisão do usuário) — quem avalia pode consultá-la antes de avaliar. |
| 4b.7 | E sem sinal? | ✅ "A avaliação precisa de conexão." Salvar que falha guarda o comando e repete com o mesmo identificador. |
| 4b.8 | Atleta sem avaliação entra no sorteio? | ✅ Cada fundamento ausente recebe a média das notas observadas dos confirmados ou 5 se nenhuma existir. O aviso conta inclusive quem tem avaliação parcial. |
| 4b.9 | E se um administrador revisa a nota ou há desvios? | ✅ Vale a avaliação mais recente de cada pessoa. Por fundamento, até 3 notas entram todas. A partir de 4, a distância até a mediana deve ser no máximo o maior valor entre 1,75 e 2,5 vezes a mediana das distâncias. A carta mostra quantas entraram. Ver `avaliacaoDaComunidade.dbtest.ts` e `torneio.spec.ts`. |
| 4b.9 | O toque no trilho do deslizante grava a nota num celular real? | ❓ **Aberta.** Provado por teste de componente e pelo teclado na bancada; o toque com dedo não foi verificado. |

---

## Etapa 5 — A tela da pelada e a lista

**De onde veio:** marcar leva direto para ela; a agenda, o painel ("próxima pelada", com dia,
horário e local) e a lista de peladas da comunidade também.

| # | Pergunta | Resposta |
|---|----------|----------|
| 5.1 | O que a tela mostra primeiro? | ✅ O **próximo passo em destaque**: lista não aberta → aberta → fechada → sorteada → rolando → encerrada, com a ação certa para quem organiza e só a situação para quem joga (`peladaNextStep.test.ts`, `PeladaNextStepCard.spec.tsx`). |
| 5.2 | Quem pode abrir e fechar a lista? | ✅ Quem tem `session.manage`. Fechar pergunta antes e finaliza o elenco no servidor (`closeListAndFinalize`). |
| 5.3 | E para ajustar quem joga depois de fechar? | ✅ Reabrir a lista. Fechar de novo gera uma nova revisão do elenco (`peladaTargetNoApp.dbtest.ts`). |
| 5.4 | O link funciona no aparelho de outra pessoa? | ✅ Para quem já é do grupo; quem não é cai no convite. |
| 5.5 | A pelada aparece em outro aparelho? | ✅ **Sim, desde a parte 2:** as peladas são lidas do banco, não do sync, e mudanças chegam por tempo real (`peladasOnline.dbtest.ts`, `useSessionRealtime`). ✅ **Conferido no ar em 2026-10-01** com duas abas: a segunda passou de "Rolando agora" para "Encerrada" sozinha. ❓ Dois aparelhos físicos ainda não. |
| 5.6 | A mensagem diz onde e quando? | ✅ Nome, dia, horário e local. |
| 5.7 | E sem sinal? | ✅ Agenda, histórico e painel esperam o banco ("Carregando…") e mostram a faixa de erro com "Tentar de novo" em vez de uma tela vazia (`onlineStates.spec.tsx`). |

---

## Etapa 6 — O atleta entra na lista

| # | Pergunta | Resposta |
|---|----------|----------|
| 6.0 | O atleta vê quem organiza a pelada? | ✅ **Sim, desde 2026-09-30:** o quadro da inscrição mostra "Organiza: <nome>" a todos os membros (`get_session_organizer`, `quemOrganiza.dbtest.ts`, `RegistrationBoardView.spec.tsx`). O botão de transferir a organização só aparece para quem pode. |
| 6.1 | Funciona ponta a ponta? | ✅ `approvedMemberCanJoin.dbtest.ts` cobre do pedido de entrada à vaga. |
| 6.2 | E se a internet cai no toque? | Falha **visível**, e o `commandId` é guardado: tentar de novo reusa o comando e o recibo impede entrada dupla. |
| 6.3 | Existe fila offline? | 🔴 **Não.** Quem perdeu o sinal precisa voltar à tela e tocar de novo. Numa lista por ordem de chegada, isso é injusto com quem tentou primeiro. |
| 6.4 | Duas pessoas ao mesmo tempo? | ✅ A ordem é do servidor (`queue_sequence`). |
| 6.5 | E se a pelada já começou? | ✅ A tela avisa e esconde o botão, desde a migration dos fatos da sessão. |

---

## Etapa 7 — Pagamento e corte

| # | Pergunta | Resposta |
|---|----------|----------|
| 7.1 | Pagar passa na frente de quem não pagou? | Só na reserva. Confirmado não pago **não** perde a vaga, a menos que haja prazo. |
| 7.2 | Quando o corte roda? | No próximo toque na lista, não por relógio. |
| 7.3 | Quem marca pagamento? | Só quem organiza. |
| 7.4 | E o valor? | Não existe: só pago/não pago. |

---

## Etapa 8 — Fechar e sortear

| # | Pergunta | Resposta |
|---|----------|----------|
| 8.1 | O sorteio parte de quem? | ✅ **Dos confirmados da lista fechada.** Não há passo de atletas no sortear (`CommunityDrawRoute.spec.tsx`). |
| 8.2 | E quem chegou de última hora? | ✅ Reabrir a lista, incluir, fechar de novo. |
| 8.3 | A lista precisa estar fechada? | ✅ Sim: com a lista aberta o sortear explica e devolve para a pelada (`drawGateUseCases`). |
| 8.4 | O que o sortear pede? | ✅ Formato → regras → revisão → times (→ tabela, no torneio), com as peças do antigo assistente. |
| 8.5 | E se a pessoa sai no meio? | ✅ O rascunho fica guardado por pelada (`vpg_sorteio_<id>`) e volta ao recarregar; se a lista mudou, as regras ficam e os times são refeitos (`drawDraftUseCases.test.ts`). |
| 8.6 | Quando o banco fica sabendo? | ✅ Ao gerar times, o banco registra os dados autorizados para o sorteio. Ao começar, grava times, jogos e a pelada, nessa ordem, congela as regras e inicia a sessão (`targetSessionLifecycle.test.ts`). |
| 8.7 | E sem conta? | ✅ O assistente local, a partir da lista colada em `/comecar` (E2E `05-session-wizard.spec.ts`). |
| 8.8 | E se o torneio tem menos de quatro times? | ✅ Nos playoffs de todos contra todos só há final. Com dois times, o mata-mata sempre tem um jogo (`tournament.test.ts`). |
| 8.9 | Quem vai à final e quem é campeão? | ✅ Nos playoffs, a classificação da fase inicial define 1º × 2º e, com quatro ou mais times, 3º × 4º. Em empate total, vale a ordem de aparição na tabela inicial. O resultado da final define o campeão na tela, no histórico e no relatório (`torneio.spec.ts`, `reports.test.ts`). |

---

## Etapa 9 — A pelada ao vivo

| # | Pergunta | Resposta |
|---|----------|----------|
| 9.1 | Funciona sem sinal? | ✅ **Com conta, não, de propósito:** cada ponto grava no banco. Sem sinal o placar trava com "Sem conexão. O placar volta quando o sinal voltar." (`scoringLock.test.ts`, `SessionActiveView`). A fila do placar sem sinal é a parte 3. Sem conta, segue local. |
| 9.2 | Quanto custa cada ponto? | ✅ ~30 ms contra Postgres local. No ar (2026-10-01), 15 toques a cada 0,7 s gravaram sem travar. |
| 9.2b | O placar perde ponto com toques rápidos? | ✅ **Corrigido em 2026-10-01.** A conferência pegou o ponto da vitória entrando como evento sem subir o placar: uma releitura terminava com gravações na fila. A leitura agora espera a fila (`readAfterWrites`, `useSessions.spec.tsx`). |
| 9.2c | Quem marca ponto na pelada do modelo novo? | ✅ **Corrigido em 2026-10-01.** O placar pedia o controle antigo de dono (`claim_session_ownership`), que o servidor recusa para a pelada nova, e travava em "Assumir controle". Agora quem grava é decidido pelas policies (`usesLegacySessionControl`). |
| 9.3 | Dois aparelhos na mesma pelada? | ❓ **Não verificado.** |
| 9.4 | O membro acompanha a pelada ao vivo? | ✅ **Desde 2026-10-01, em modo acompanhamento:** a tela da pelada oferece "Acompanhar o placar" a quem não organiza; o placar abre com tudo que grava travado e o aviso de que só quem organiza marca, e o tempo real atualiza (`SessionActiveView.spec.tsx`). No banco, o membro lê jogo e pontos enquanto rola e é recusado ao marcar (`jornadaDaPelada.dbtest.ts`). ❓ Não conferido no ar com uma segunda conta. |

---

## Etapa 10 — Encerrar, histórico, avaliação

| # | Pergunta | Resposta |
|---|----------|----------|
| 10.1 | O membro vê o histórico da comunidade? | ✅ Toda pelada que não é rascunho, com times, jogos, pontos e relatórios. `membroLeOHistorico.dbtest.ts`. |
| 10.2 | Encerrar faz o quê no servidor? | ✅ Cancela jogos abertos, encerra pelo comando e o gatilho `zz_regenerate_career_on_session_finish` recalcula a carreira (`peladasServidor.dbtest.ts`). |
| 10.3 | Quem apaga histórico e convidado? | ✅ O dono da comunidade, no servidor. |
| 10.4 | Pelada do modelo novo aceita edição direta? | ✅ **Não:** a raiz só muda por comandos (agendar, iniciar, encerrar, cancelar, `set_target_session_details`). Times, jogos, pontos e relatórios quem organiza grava direto. |
| 10.5 | O atleta vê a própria noite? | ✅ Desde 2026-10-05, no próprio celular, ao abrir o app depois de jogar (até 7 dias; só a última, `get_my_pending_night`). "Sua noite" tem capítulos em tela cheia (pacote, carta, números, conquistas novas, quase lá, fim), com "Pular"; conta como vista ao abrir o pacote (`athlete_night_views`, `mark_my_night_seen`). Aparece em qualquer tela para conta online (`AppShell`). Sem conta, a fila continua no aparelho do organizador. |
| 10.6 | A forma de quem tem conta é gravada no encerramento? | ❌ **Achado:** não era. `persistPlayer` em `usePlayers.ts` ignora jogadores de outras contas, então o encerramento do organizador nunca a escrevia. Desde 2026-10-05 a carta a reconstrói pelo histórico (últimas 10 peladas encerradas). |

Limites conhecidos de "Sua noite": "Subiu de tier" quase não acontece (o tier segue a avaliação, não a noite); o progresso de "Quase lá" em conquistas de dois critérios reflete um só (barra limitada a 95%); a lista de Pessoas ainda mostra o OVR legado de quem não tem avaliação, enquanto a carta mostra "?".

❓ `AvatarApprovalInbox` não tem tela; o conjunto de candidatos publicado não tem leitor.

---

### Conferência no ar — 2026-10-01

Percurso feito em produção, na comunidade "Teste de fluxo": marcar com horário (a lista abriu
junto), pelada rápida colando nomes (4 reconhecidos, 5 novos), sortear, começar, 15 pontos,
encerrar, histórico em outra aba e cancelar. A conferência achou e corrigiu: pelada em aberto
com data passada invisível; sem "Cancelar a pelada"; sorteio que tentava criar uma segunda lista;
pelada rápida com menos atletas que o formato aceita; placar travado pelo controle antigo; jogo
recém-criado sumindo; ponto perdido com toques rápidos; recarregar o placar mandando para a
lista; releituras em excesso (o tempo real agora agrupa); tela da pelada sem horário e local.

### Jornada com várias contas — 2026-10-01

`jornadaDaPelada.dbtest.ts` encadeia, contra Postgres real e com seis membros de conta própria:
entrar (4 confirmados, 2 na reserva), quem não é do grupo recusado, sair (a primeira da reserva
sobe), pagamento e corte por prazo (quem não pagou desce, quem pagou na reserva sobe), membro sem
poder fechar, elenco finalizado só com os confirmados, foto do sorteio, início, um membro com a
responsabilidade de organizar marcando o placar, membro comum acompanhando ao vivo e recusado ao
marcar, quem não é do grupo sem ver o jogo, encerrar e o histórico. Achou e corrigiu: **a carreira
de quem joga com a própria conta ficava vazia** na pelada de outra pessoa (migration
`20261001120000_carreira_de_quem_tem_conta`, aplicada; nenhuma pelada encerrada tinha sido
afetada). No ar, pelo lado de quem organiza: incluir além das vagas, pagar na reserva, tirar um
confirmado e ver a reserva subir.

Ainda aberto: o sync antigo continua relendo listas de WhatsApp, presença e ligas em loop (some
na parte 5); o banco aceita evento de ponto sem o placar do jogo acompanhar (o app agora não deixa
acontecer, mas o servidor não impede).

## O que bloqueia, em ordem

1. ✅ ~~**Etapa 3 — quem cria a comunidade não vira atleta.**~~ Corrigido em 2026-09-24.
2. ✅ ~~**Etapa 4/8 — a inversão do wizard.**~~ Marcar e sortear separados em 2026-09-30.
3. ✅ ~~**Etapa 5 — a pelada invisível em outro aparelho.**~~ Peladas online na parte 2;
   falta a conferência no ar com dois aparelhos.
4. ⚠️ **Etapa 6 — sem fila offline** para entrar na lista.
5. ❓ **Etapa 9 — dois aparelhos e o acompanhar ao vivo** ficam para a parte 3.
6. ⚠️ **Dívida visual dos passos antigos do sortear:** texto de 7 a 10 px, caixa-alta em texto
   corrido e cartões aninhados (`impeccable detect` na bancada `preview/pelada.html`).
