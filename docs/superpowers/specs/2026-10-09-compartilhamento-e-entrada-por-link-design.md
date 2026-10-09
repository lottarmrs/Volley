# Compartilhamento e entrada por link

Data: 2026-10-09. Desenho e especificação aprovados em conversa. A implementação
começa depois da revisão do plano de execução e da escolha do método pelo usuário.

## Objetivo e decisões aprovadas

Quem recebe um link deve continuar a ação que motivou o convite: criar a própria conta
preservando a ficha de convidado, pedir entrada na comunidade ou abrir a lista da pelada.
Quem envia deve poder escolher o aplicativo e a conversa pelo compartilhamento do aparelho.

O usuário aprovou três mudanças:

1. Compartilhamento nativo no toque, com alternativa explícita de copiar ou abrir WhatsApp.
2. Substituir o campo livre de código do atleta por cadastro através de um link emitido por
   dono/admin para uma ficha específica. Convite de uso único, com validade e revogação.
3. Um mesmo link de pelada atende membros, contas de fora e pessoas sem conta. O cadastro
   iniciado por esse link envia o pedido de entrada depois de concluído. A aprovação da
   comunidade continua obrigatória e não reserva vaga na pelada.

O usuário também pediu testes no banco em Docker e conferência das respostas reais na tela.

## Evidência atual e limites do diagnóstico

- `src/logic/share.ts` contém a implementação parcial de `shareMessage`. `ShareActions`
  importa a função removida `shareText`; o typecheck falha nesse import. `ShareFallbackSheet`
  existe, mas não está montada na árvore do aplicativo.
- `RegistrationBoardView` chama `openWhatsAppShare`, em `src/logic/exporters.ts`, que já tenta
  `navigator.share` desde o commit `0e7955e`. Se a chamada falha, tenta abrir uma janela depois
  do `await`. Portanto, a integração incompleta é comprovada, mas o motivo da recusa no
  aparelho do usuário ainda precisa ser capturado durante a verificação.
- Os dois arquivos de teste da tentativa anterior executam 10 casos: 9 passam; o tratamento
  do nome de `DOMException` falha em um caso. A extração do erro não deve depender de ele ser
  `instanceof Error` no mesmo contexto JavaScript.
- `CommunityShell` redireciona uma conta que não possui a comunidade para `/comunidades`.
  `/convite/:codigo` está fora desse shell, mas atrás de `AccountGate`. Os guards passam
  somente `pathname` para `AccountRequiredView`, perdendo `?pelada=...` nesse caminho.
- `AuthForm` expõe o campo "Código do atleta". `authClient.signUp` envia `claim_code` como
  metadado. `handle_new_user`, definido em `20260723230000_player_claim_codes.sql`, promove
  a ficha do convidado durante a criação da conta, antes de criar uma ficha nova.
- `ensure_account_ready` e `AuthSessionProvider` já governam username, confirmação do e-mail,
  ficha obrigatória e MFA. O destino deve sobreviver a todos esses passos.
- `jornadaDoZero.dbtest.ts` protege a lista fechada de funções que inserem vínculos ativos de
  conta. A promoção da ficha não pode abrir uma terceira porta para `player_account_links`.
- Nesta etapa, `jornadaDoZero.dbtest.ts` foi executado no `volley_test_pg2`: **6 testes,
  6 passaram, 0 falhas**. Uma leitura de `pg_proc` depois da suíte confirmou somente
  `app_private.backfill_approved_member_account_links` e `app_private.enroll_approved_member`
  como funções que inserem esses vínculos. Isso prova a base atual, não os fluxos propostos.
- `docs/JORNADA.md` e `docs/ROADMAP.md` precisam distinguir "recebeu o link da lista" de
  "recebeu o segundo link de convite"; hoje descrevem o caminho com mais alcance que o código.

Nenhum teste em jsdom prova que um menu nativo abriu num celular. A prova exige o navegador
e o aparelho com suporte à Web Share API. A referência técnica é a
[especificação Web Share](https://www.w3.org/TR/web-share/): contexto seguro, gesto do usuário
e política de permissão influenciam a disponibilidade.

## Forma das telas — resultado de `/impeccable shape`

O mundo visual é o existente em `PRODUCT.md`, `DESIGN.md` e `CommunityInviteView`: superfícies
escuras, Inter, ação principal azul, hierarquia curta e alvos de toque de pelo menos 44 px.
As extensões herdam essa composição. Não haverá uma identidade visual paralela.

| Superfície | Quem chega e o que precisa entender | Ação e resultado |
| --- | --- | --- |
| Compartilhamento alternativo | Organizador tocou compartilhar e o aparelho não abriu o menu | Copiar a mensagem completa ou abrir WhatsApp por um novo toque; confirmação visível |
| Link do convidado, em Gestão → Convidados | Dono/admin escolheu uma ficha sem conta | Gerar o link, conferir validade e compartilhá-lo; gerar novamente revoga o anterior |
| Cadastro vinculado | Atleta recebeu um link pessoal | Ver nome da ficha e comunidade, criar conta e manter seus dados anteriores |
| Entrada pela pelada | Pessoa recebeu uma chamada para jogar | Ver a comunidade e a pelada; continuar conforme sua situação de conta e participação |
| Pedido pendente | Conta já pediu entrada, manualmente ou após cadastro | Entender que falta aprovação, poder atualizar e continuar para a mesma pelada quando aprovada |

O nome da comunidade e o contexto da pelada precedem a ação. Fora do grupo, a tela não exibe
elenco, contatos, PIX, avaliações ou histórico. Não pede fundamentos de avaliação nem
informações já completas na ficha. Falha de leitura tem "Tentar de novo"; link inválido tem
"Peça um link novo para quem te convidou". Essas situações não viram um estado vazio.

Cada nova superfície recebe uma bancada em `preview/`, no mesmo conjunto de mudanças,
com um estado por `?i=<n>` quando necessário. Devem ser vistos loading, ausência de dados,
falha, permissão, processamento, sucesso, texto longo e telas estreitas. Diálogo alternativo
de compartilhamento devolve o foco ao botão de origem, suporta Escape e anuncia feedback.
Os nomes técnicos dos erros ficam no diagnóstico; a mensagem ao atleta explica a próxima ação.

## Compartilhamento

`shareMessage` passa a ser a entrada única para compartilhar texto e link nesses fluxos.
`ShareActions` e o compartilhamento de pelada e comunidade usam essa entrada. Chamadores de
`openWhatsAppShare` são migrados ou encaminhados a ela para não manter alternativas divergentes.
O compartilhamento de arquivos da carta VUT fica fora desta mudança.

- A mensagem e o link já estão disponíveis no momento do toque. `navigator.share` é chamado
  antes de qualquer espera por banco, geração de convite ou preparação assíncrona.
- Resultados são distintos: compartilhado, cancelado e alternativa aberta. Cancelamento
  encerra a ação e não mostra outra janela ou mensagem de sucesso.
- Falta de suporte ou recusa abre `ShareFallbackSheet`, montada uma vez na raiz que cobre
  também páginas públicas e de autenticação. Nenhuma janela é aberta automaticamente após
  uma rejeição da API nativa.
- "Copiar mensagem" confirma somente quando a cópia funcionou. A alternativa antiga via
  `execCommand` também precisa verificar o resultado e limpar seu elemento temporário.
- "Abrir no WhatsApp" é um link acionado por novo toque. O fallback mantém a mensagem e o
  endereço completos, sem acrescentar ou remover informações factuais.
- Durante um compartilhamento pendente, o botão impede chamadas duplicadas. Geração de
  convite termina mostrando "Compartilhar link" e "Copiar link", sem tentar reaproveitar
  o gesto que iniciou a requisição ao banco.

O rótulo da ação geral é "Compartilhar" ou "Compartilhar pelada"; WhatsApp aparece como
destino da alternativa, sem prometer que é o único aplicativo possível.

## Convite para transformar convidado em conta

### Emissão e ciclo de vida

A emissão é uma RPC autenticada. Ela verifica no servidor que o emissor é dono/admin da
comunidade e que a ficha pertence ativamente ao elenco, não foi apagada nem banida, não possui
`user_id`, identidade anterior de conta ou vínculo ativo. Posse de `owner_id` isoladamente
não substitui a autorização da comunidade.

Uma tabela própria guarda o identificador do convite, hash do token aleatório, atleta,
comunidade, emissor, emissão, expiração, revogação e consumo por conta. O token tem pelo menos
128 bits de entropia. O valor completo volta somente na emissão; não entra em listagens
gerais de jogadores. A validade padrão aprovada é **7 dias**, aplicada pelo relógio do
servidor. Há no máximo um convite vigente por ficha. Gerar outro revoga o anterior na mesma
transação, com confirmação de que os links anteriores deixarão de funcionar.

O endereço é `/cadastro/atleta/:token`. Esse link é a credencial de posse entregue pelo
administrador ao atleta. Nesta versão ele não é restrito a um e-mail previamente escolhido;
a tela e a mensagem de envio devem deixá-lo identificado como convite pessoal.

### Cadastro e preservação da identidade

Uma leitura específica do convite devolve somente nome de apresentação da ficha, comunidade
e validade. Não autoriza leitura geral de jogadores. O formulário não possui campo de código
editável; o token chega exclusivamente pelo contexto dessa rota.

O cadastro vinculado usa e-mail e senha, como o caminho de código existente. Google permanece
disponível no cadastro comum, mas não é oferecido nesta rota: o OAuth atual cria uma ficha
antes de poder consumir o convite. Mesclar identidades de contas existentes é outra operação
e não deve ser introduzida silenciosamente neste fluxo.

`handle_new_user` valida e bloqueia o convite durante a criação da conta, antes da criação
de uma ficha padrão. Se válido, promove a mesma linha de `players` e consome o convite na
mesma transação. Mantém o id, avatar, atributos, avaliações, lugares no elenco e referências
de peladas e histórico. Atualiza a propriedade e identidade da conta conforme as regras
atuais. O username novo deve ser aplicado à ficha reaproveitada.

Se o cadastro explicitamente vinculado recebe convite inválido, vencido, revogado ou usado
por outra conta, deve falhar com mensagem recuperável. Não cria silenciosamente outra ficha.
Se a transação de cadastro falha, nem a promoção nem o consumo permanecem. Duas criações
concorrentes não podem reclamar a mesma ficha.

Essa decisão substitui a antiga regra de código opcional inválido que caía no cadastro
comum. O cadastro comum continua independente de convites. A migração encerra a geração e
o consumo de `claim_code`; retirar só o campo da interface não atende à mudança. Os códigos
antigos deixam de promover fichas, sem converter automaticamente códigos em novos tokens.
Os testes históricos devem ser lidos antes de qualquer ajuste de expectativa.

Uma conta já existente que abre o convite recebe explicação de que sua conta já possui uma
ficha, sem transferência automática. A conta que acabou de consumir o convite pode retomar
o cadastro, confirmar o e-mail e concluir a ficha sem ser tratada como outra destinatária.

Promover a ficha não cria participação ativa nem novo vínculo em `player_account_links`.
Depois da confirmação do e-mail e da conclusão dos requisitos de conta, o fluxo solicita
entrada na comunidade do convite. A aprovação usa `enroll_approved_member`, reaproveita a
ficha promovida e cria o vínculo ativo pela porta já protegida pela suíte da jornada.

## Um link de pelada para todos

O endereço existente `/comunidades/:communityId/sessoes/:sessionId/inscricao` continua válido
e se torna uma fronteira de entrada fora da resolução que exige comunidade no cache.
Membros seguem para o quadro real. Pessoas de fora veem o convite contextual e não são
mandadas à lista genérica de comunidades. A mensagem compartilhada passa a ter um endereço
principal; não exige escolher entre um link de inscrição e outro de entrada.

Uma leitura específica de convite por pelada valida no servidor a relação entre sessão e
comunidade, o estado da sessão e se a comunidade mantém convites habilitados. Receber o id
da sessão concede somente acesso à apresentação mínima desse convite, nunca ao elenco.
O servidor não divulga o código de entrada da comunidade nessa resposta.

Dados públicos do convite de pelada se limitam ao nome da comunidade e da pelada, data,
horário, local e estado da lista. Informações ausentes ficam ausentes: o cliente não inventa
horário ou local. Nenhuma resposta pública inclui nomes de participantes ou código de convite.

Essa abertura limitada vale também para comunidade privada: é uma porta por link, não uma
inclusão na busca pública. Sem convite habilitado, fora do grupo recebe "A entrada por este
link está desativada. Fale com quem organiza." Membros continuam acessando seus dados pelas
permissões usuais. Pelada apagada, cancelada ou encerrada não dispara novo pedido automático;
lista apenas fechada pode permitir pedir entrada na comunidade, com aviso de que a lista
não está aceitando inscrições. Lista cheia pode oferecer reserva somente depois da aprovação.

| Pessoa que abre o link | Comportamento |
| --- | --- |
| Membro ativo | Abre o quadro e suas ações permitidas, mesmo sem dados prévios no aparelho |
| Conta pronta, sem participação | Mostra "Solicitar entrada"; envia somente ao tocar |
| Participação pendente | Mostra "Aguardando aprovação"; não cria segundo pedido |
| Participação recusada, suspensa ou banimento | Mostra bloqueio e orientação; não tenta contornar pelo link |
| Sem conta | Vai ao cadastro com destino completo preservado e contexto da pelada visível |
| Conta em confirmação, username, ficha ou MFA | Conclui o passo exigido e volta para o mesmo contexto |

Para quem chegou sem conta, a ação do formulário é "Criar conta e solicitar entrada", com
a comunidade identificada. Esse contexto autoriza o pedido automático depois que a conta
fica pronta. Entrar com uma conta já existente mantém a ação explícita "Solicitar entrada".
O cadastro comum fora de convite nunca solicita participação automaticamente.

`/convite/:codigo` permanece compatível e oferece compartilhar o link de comunidade na
gestão. A variante `?pelada=:id` valida no servidor que a pelada é daquela comunidade; não
aceita trocar o id para outra comunidade. Depois do cadastro contextual, também envia o
pedido uma vez. Convite geral sem pelada retorna à comunidade após aprovação.

### Pedido, aprovação e continuação

A solicitação por pelada deriva a comunidade da sessão no servidor e reutiliza as regras
existentes de pedidos, sem depender de um código exposto no cliente. Repetir o comando
retorna a participação já pendente/ativa; não reabre pedido rejeitado nem cria duplicatas.
O convite de atleta consumido fornece, para sua conta, autorização equivalente para pedir
entrada na comunidade associada, sem promover participação automaticamente.

Falha ou perda de conexão mostra "Não foi possível enviar seu pedido. Tentar de novo" e
preserva o destino. Nenhuma solicitação fica em fila offline. Repetir depois de resposta
perdida deve confirmar o mesmo pedido, sem sugerir que a conta não foi criada.

Enquanto pendente, a página permite atualizar e relê ao recuperar foco. A aprovação
invalida/refaz a leitura e oferece "Ir para a pelada". O payload de Realtime, se usado,
serve somente para invalidar queries. O contexto deve continuar disponível após recarga
e até finalizar a continuação, sem ser consumido em uma etapa intermediária de autenticação.

## Contratos e divisão de responsabilidades

- Router: fronteiras públicas para cadastro vinculado e chegada pelo link; não abre a
  comunidade inteira nem remove a proteção das rotas de gestão.
- Aplicação: resolvedores de estado, validação do destino interno, construção das mensagens
  e comandos de entrada. Resultados seguem o padrão `AppResult`.
- Infraestrutura: serviço próprio de convites de atleta e extensão de consultas/comandos
  de convite da pelada. Escritas sensíveis são RPCs; leituras privadas seguem TanStack Query.
- Banco: emissão, revogação, consumo atômico, prévias mínimas e pedido idempotente. Tabelas
  novas usam RLS; funções concedem apenas os privilégios necessários a cada papel. Prévia
  pública não significa SELECT público em jogadores, sessões ou comunidades.
- Autenticação: preserva `pathname`, `search` e, quando usado, `hash` em `proxima`, no
  retorno do e-mail e no onboarding. URLs externas e destinos malformados são recusados.
  Callback conserva o destino mesmo quando a confirmação abre outra aba ou navegador.
- UI: o formulário recebe contexto validado e não decide autorização. Depois de promover
  a ficha, relê o estado de conta antes de decidir se faltam dados obrigatórios.

Os nomes e assinaturas finais das RPCs entram no plano; o plano deve preservar os contratos
comportamentais acima. Não são necessários novo gerenciador de estado nem migração do sync.

## Perguntas da jornada e critério de aceite

| Etapa | Origem | Ausência ou estado vazio | Momento da ação | Falha e evidência exigida |
| --- | --- | --- | --- | --- |
| Compartilhar | Botão de comunidade, pelada ou ficha | Sem menu nativo: alternativas visíveis | Menu abre no mesmo gesto; gerar convite exige novo toque | Recusa e cancelamento diferenciados em specs e navegador |
| Cadastro vinculado | Link pessoal emitido na ficha | Sem convite válido: não promete vínculo | Nome da ficha antes de criar conta | Corrida, revogação e preservação do id provadas no Postgres |
| Cadastro pela pelada | Link direto ou convite com pelada | Sessão inexistente não vira lista vazia | Cadastro informa que solicitará entrada | Destino sobrevive ao e-mail, ficha e MFA; comprovado em tela |
| Solicitar entrada | Conta de fora ou cadastro contextual concluído | Participação ausente permite pedir | Conta pronta; nenhuma vaga antes da aprovação | Resposta real de pendência e tentativa após falha |
| Aprovação e lista | Pedido pendente | Lista fechada/cheia explica a situação | Aprovação habilita acesso, atleta decide entrar na lista | Quatro requisitos de elegibilidade e mesma ficha comprovados |

Os resultados acima são requisitos, não alegações de que os novos fluxos já funcionam.
Perguntas sem prova no fim da implementação ficam marcadas como não verificadas; nenhuma
etapa é declarada concluída com um bloqueio conhecido ainda aberto.

## Verificação no Docker, API e tela

Em 2026-10-09 foram identificados `volley_test_pg2` (Postgres 16, porta 55500), dedicado
ao harness, e a stack `volley-local` com Postgres, Auth, API REST e caixa de e-mail. Os
containers da stack estarem ativos não prova que suas migrações estão atualizadas.

1. **TDD de banco:** novos `.dbtest.ts` falham primeiro no Postgres de testes. Executar
   pelo `scripts/db-harness.mjs` com `VOLLEY_TEST_DATABASE_URL` apontando a `volley_test`.
   O harness reconstrói `public`, `auth` e `app_private`: nunca apontá-lo ao banco da stack
   usada pelo navegador. As suítes rodam serialmente.
2. **Invariantes:** apenas dono/admin emite; convidados de outra comunidade, desativados,
   apagados, banidos ou com conta são recusados; validade, revogação, concorrência e rollback;
   nenhuma transferência por código antigo; ficha/histórico preservados; pedido idempotente;
   prévia mínima sem leitura de dados privados; sessão pertence à comunidade; aprovação usa
   o mecanismo existente. Manter verdes a jornada e as suítes de aprovação e inscrição.
3. **Auth e API reais:** aplicar migrações na stack local de integração sem usar o harness
   destrutivo. Criar dados de teste próprios e contas pelos endpoints reais de Auth. Confirmar
   e-mail pela caixa local. Conferir respostas REST/RPC como os próprios usuários, não como
   `service_role`, e consultar o banco para comprovar os ids e estados resultantes.
4. **Tela com esse backend:** servir o app configurado para a stack local. Percorrer emissão
   do convite → cadastro → confirmação → ficha → pedido pendente → aprovação em outra conta
   → lista; também conta existente fora do grupo e membro existente. Conferir o texto da
   resposta real, refresh, entrada em outra aba e retorno ao destino. Uma bancada com fake
   data ou interceptação de resposta não substitui esse percurso.
5. **Compartilhamento:** specs comprovam chamada síncrona, payload, cancelamento, erro e
   alternativas. No navegador, conferir handlers e ausência de popup automático. O menu
   do sistema precisa ser observado num aparelho compatível; se indisponível no ambiente,
   registrar essa limitação e não alegar validação nativa física.
6. **Bancada e CI:** conferir componentes reais em desktop e celular, alvos de toque, foco
   e conteúdo longo. Executar `typecheck → lint:eslint → format:check → test → build` e
   confirmar que arquivos de `preview/` não aparecem em `dist/`.
7. **Documentação:** atualizar `docs/JORNADA.md`, `docs/ROADMAP.md`, `HANDOFF.md` e as frases
   de produto afetadas na mesma mudança, distinguindo novo comportamento de prova obtida.
   Se houver aplicação posterior em produção, fazer leitura de verificação após a migração.

## Fora do escopo

Mesclar ficha de convidado com uma conta antiga, ampliar cadastro vinculado para Google,
aprovar comunidades automaticamente, reservar vaga no cadastro, fila offline de entrada,
compartilhar arquivos VUT e publicar alterações em produção nesta etapa de especificação.
