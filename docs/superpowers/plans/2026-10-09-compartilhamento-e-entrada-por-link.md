# Compartilhamento e entrada por link — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Compartilhar pelo aparelho e permitir cadastro vinculado e entrada na comunidade pelo mesmo link da pelada, preservando a ficha e o destino.

**Architecture:** As rotas de chegada ficam fora de `CommunityShell` e entregam o controle às rotas privadas somente após confirmar participação. RPCs validam convites e pedidos; o cadastro promove a ficha existente na transação de criação da conta. Serviços de infraestrutura traduzem respostas para tipos compartilhados e os resolvedores de aplicação decidem os estados das telas.

**Tech Stack:** React 19, React Router, TypeScript, Vite 6, TanStack Query, Supabase, PostgreSQL em Docker, Vitest/RTL, Node test runner com tsx e Playwright.

**Spec:** [2026-10-09-compartilhamento-e-entrada-por-link-design.md](../specs/2026-10-09-compartilhamento-e-entrada-por-link-design.md), aprovada pelo usuário em 2026-10-09.

## Global Constraints

- Node >= 20.6, preferencialmente 22; nenhuma dependência nova para estado, validação ou persistência.
- UI em pt-BR; não adicionar comentários ao código-fonte; tipos compartilhados reexportados por `src/types.ts`.
- Convite de atleta: validade de **7 dias**, pelo relógio do servidor; pelo menos **128 bits** de entropia; uso único, revogável, no máximo um vigente por ficha.
- Emissão somente por dono/admin da comunidade; cadastro vinculado por e-mail e senha; Google apenas no cadastro comum.
- Preservar o id e os dados da ficha. Não mesclar contas antigas, aprovar membros ou reservar vagas automaticamente.
- `enroll_approved_member` continua sendo a porta de aprovação que cria vínculo ativo e assento no elenco; manter a lista fechada em `jornadaDoZero.dbtest.ts`.
- Escritas de convite e participação por RPC; prévias públicas não concedem SELECT geral em tabelas privadas.
- Compartilhamento nativo no mesmo gesto; cancelamento não abre alternativa; nenhum popup automático depois de uma rejeição.
- Alvos de toque >= 44 px; composição existente de `CommunityInviteView`, `PRODUCT.md` e `DESIGN.md`; bancada em `preview/` no mesmo conjunto de mudanças da tela.
- Banco red-green no `volley_test_pg2`, `127.0.0.1:55500/volley_test`; suítes serializadas. Nunca rodar o harness destrutivo na stack `volley-local`. Conferir `npx supabase migration new --help` antes de gerar os dois arquivos de migration.
- Integração real: Auth/API em `127.0.0.1:59321`, Postgres em `127.0.0.1:59322`, e-mail local em `127.0.0.1:59324`, app em `localhost:3300`.
- CI: `typecheck → lint:eslint → format:check → test → build`; verificar exclusão de `preview/` em `dist/`.
- Os quatro arquivos de compartilhamento já modificados pertencem à tentativa anterior. Continuar a partir deles, sem restaurar ou incluir outros trabalhos em commits.

## Review Focus

1. **Id local diferente do id de nuvem:** URL antiga deve resolver a comunidade real sem aceitar associação com outra sessão. Testes nas tarefas 4 e 7.
2. **E-mail aberto em navegador sem armazenamento anterior:** destino e intenção de cadastro devem sobreviver pelo callback e pelos metadados da conta. Testes nas tarefas 2 e 8.
3. **Duas emissões ou cadastros concorrentes:** uma ficha não pode ficar com dois convites vigentes nem ser promovida duas vezes. Testes de duas conexões na tarefa 3.
4. **Pedido gravado cuja resposta se perdeu:** retomar não duplica, reabre recusa ou troca a pelada de destino. Testes nas tarefas 4, 7 e 8.
5. **Dados de ficha parcialmente preenchidos:** completar só o que falta, sem apagar valores existentes, e reavaliar a conta após salvar. Testes nas tarefas 6 e 8.

## Arquivos e interfaces entre tarefas

Cada tarefa modifica uma unidade testável. Compartilhamento é independente; os demais passos seguem a ordem, pois compartilham contratos de cadastro, convite e participação.

Tipos de convites ficam em `src/shared/types/invitations.ts`, reexportados em `src/types.ts`:

```ts
type EntryTarget =
  | { kind: 'community'; code: string; sessionId?: string }
  | { kind: 'pelada'; communityId: string; sessionId: string }
  | { kind: 'athlete'; invitationId: string };

interface SignupOptions {
  captchaToken?: string;
  returnTo?: string;
  athleteInviteToken?: string;
  entryIntent?: EntryTarget;
}

interface IssuedAthleteInvite {
  id: string;
  token: string;
  expiresAt: string;
}

type AthleteInvitePreview =
  | { status: 'invalid' }
  | {
      status: 'valid' | 'consumedByMe';
      id: string;
      playerName: string;
      communityId: string;
      communityRouteId: string;
      communityName: string;
      expiresAt: string;
    };

interface EntryPreview {
  communityId: string;
  communityRouteId: string;
  communityName: string;
  sessionId: string | null;
  sessionName: string | null;
  plannedStartAt: string | null;
  location: string | null;
  listStatus: string | null;
  myStatus: string | null;
  canRequest: boolean;
  unavailableReason: 'disabled' | 'finished' | 'cancelled' | 'blocked' | null;
}

interface JoinRequestReceipt {
  memberId: string;
  communityId: string;
  status: 'pending' | 'active';
}
```

`communityRouteId` é `communities.local_id ?? communities.id`, não uma nova identidade. Estados de participação diferentes de `null`, `pending` e `active` falham fechados para o fluxo de pedido, incluindo valores futuros desconhecidos.

### Tarefa 1: completar a integração de compartilhamento

**Files:** modificar `src/logic/share.ts`, `src/logic/exporters.ts`, `src/components/share/ShareActions.tsx`, `src/components/session/RegistrationBoardView.tsx`, `src/ui/common/ShareFallbackSheet.tsx`, `src/main.tsx`; criar `src/components/share/ShareActions.spec.tsx`, `preview/compartilhar.html`, `preview/compartilhar.tsx`; continuar os specs de share existentes e atualizar `src/logic/exporters.spec.ts` e `docs/JORNADA.md`.

**Interfaces:** produzir `shareMessage(input: {title?: string; text: string}): Promise<'shared' | 'cancelled' | 'fallback'>`; manter `onShareFallback` e `copyToClipboard(text: string): Promise<void>`; `openWhatsAppShare(text: string): Promise<void>` delega à função única, preservando os chamadores existentes.

- [ ] Escrever regressões para função integrada, foco, Escape, erro ao copiar, cancelamento sem toast e clique duplicado durante espera. Fixar o nome de erro entre contextos:

  ```ts
  const error = { name: 'NotAllowedError', message: 'Sem gesto' };
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: vi.fn().mockRejectedValue(error),
  });
  const listener = vi.fn();
  const stop = onShareFallback(listener);
  expect(await shareMessage({ text: 'Bora jogar' })).toBe('fallback');
  expect(listener).toHaveBeenCalledWith({ title: undefined, text: 'Bora jogar', reason: 'NotAllowedError' });
  stop();
  ```

- [ ] Rodar `npx vitest run src/logic/share.spec.ts src/logic/exporters.spec.ts src/ui/common/ShareFallbackSheet.spec.tsx src/components/share/ShareActions.spec.tsx`; confirmar falha de comportamento, além do import ausente já conhecido.
- [ ] Implementar leitura estrutural de `name`, retorno cancelado, cópia com resultado verificado e limpeza em `finally`. Montar a folha uma vez em `main.tsx`, cobrindo Auth e rotas públicas. Migrar `ShareActions`, delegar `openWhatsAppShare` e trocar o rótulo da pelada para "Compartilhar pelada". Guardar `busy` nos botões que esperam o menu. Usar o padrão de diálogo acessível existente para foco e Escape; não exibir nome técnico do erro como orientação ao atleta.
- [ ] Rodar os specs, `npm run typecheck` e a bancada nos dois tamanhos. Confirmar que o payload completo é mantido e que `window.open` não é chamado após recusa.
- [ ] Atualizar a frase de compartilhamento em `docs/JORNADA.md` com a prova obtida e commitar somente os arquivos desta tarefa: `fix: integra compartilhamento nativo e alternativas`.

### Tarefa 2: contexto de cadastro e retorno completo

**Files:** criar `src/shared/types/invitations.ts`; modificar `src/types.ts`, `src/application/authClient.ts`, `src/infra/supabase/authClient.ts`, `src/application/authReturnTo.ts`, `src/app/auth/authRoutes.ts`, `src/app/auth/AuthGuard.tsx`, `src/app/auth/AuthPages.tsx`, `src/app/auth/CompleteAthleteProfilePage.tsx`, `src/components/account/AuthForm.tsx`, `src/components/onboarding/AccountRequiredView.tsx`; atualizar os respectivos `.test.ts` e `.spec.tsx`, incluindo `src/infra/supabase/authClient.test.ts` e `docs/JORNADA.md`.

**Interfaces:** `AuthClient.signUp(email, password, name, username, options?: SignupOptions): Promise<void>` substitui o quinto parâmetro de código; acrescentar `clearSignupIntent(): Promise<void>`. `peekReturnTo(storage?): string | null` lê sem consumir; `clearReturnTo(storage?): void` limpa explicitamente; `locationReturnPath({pathname, search?, hash?}): string` produz caminho completo. Preservar `resolveReturnTo`/`readReturnTo` para usos finais que já têm consumo intencional, e usar `peekReturnTo` durante passos intermediários.

- [ ] Acrescentar teste com destino `/convite/ABC123?pelada=s1#entrada`, callback em armazenamento vazio e três passos intermediários. Asserções: destino completo permanece até a chegada final; URLs externas, `//host`, barras invertidas, caracteres de controle e destinos malformados não viram navegação externa. `signUp` não envia `claim_code`, envia `athlete_invite_token` somente quando recebido por contexto e inclui `proxima` no `emailRedirectTo` validado.
- [ ] Rodar `node --import tsx --test src/application/authReturnTo.test.ts src/infra/supabase/authClient.test.ts` e `npx vitest run src/app/auth/AuthPages.spec.tsx src/app/auth/AuthGuard.spec.tsx src/app/auth/CompleteAthleteProfilePage.spec.tsx`; conferir red.
- [ ] Implementar as assinaturas. `entryIntent` vai no metadado `signup_entry_intent`, usado apenas para retomar o pedido da própria conta; ele nunca concede permissão no banco. `clearSignupIntent` chama `auth.updateUser({data: {signup_entry_intent: null}})`. Retorno por URL tem prioridade e atravessa callback, username, ficha e MFA sem consumo antecipado. Remover o campo "Código do atleta" e sua state; `AuthForm` recebe `signupOptions?: SignupOptions`, `signupLabel?: string` e `signinTo?: string`. Entrar numa conta antiga conserva o destino e suprime o envio automático deste cadastro.
- [ ] Atualizar os specs de contrato que protegiam o campo antigo para provar sua ausência e a transmissão pelo contexto aprovado; conservar CAPTCHA e todos os campos obrigatórios. Rodar os testes acima e typecheck; `useAuth` continua válido com quatro argumentos.
- [ ] Atualizar a frase do cadastro/destino em `docs/JORNADA.md` e commitar `refactor: preserva contexto completo no cadastro`.

### Tarefa 3: convites de atleta e promoção atômica no Postgres

**Files:** criar `src/test/db/athleteSignupInvites.dbtest.ts`; gerar uma migration com `npx supabase migration new athlete_signup_invitations`, editando o arquivo timestampado que a CLI devolver em `supabase/migrations/`; atualizar `README.md` e `docs/JORNADA.md` no mesmo commit.

**Interfaces:** criar `public.athlete_signup_invitations(id uuid, player_id uuid, community_id uuid, token_hash text unique, issued_by uuid, created_at timestamptz, expires_at timestamptz, revoked_at timestamptz null, consumed_at timestamptz null, consumed_by uuid null)`. RPCs: `issue_athlete_signup_invite(p_community_id uuid, p_player_id uuid) returns jsonb` com `{id, token, expires_at}`; `revoke_athlete_signup_invite(p_invitation_id uuid) returns void`; `preview_athlete_signup_invite(p_token text) returns jsonb` com estado e nomes mínimos. Reimplementar `handle_new_user()` para consumir `athlete_invite_token`; não inserir `player_account_links`.

- [ ] Escrever testes com os helpers reais de `src/test/db/harness.ts`: dono/admin emite, membro/moderador não; `expires_at = created_at + interval '7 days'`; emitir novamente revoga; consumidor mantém o id e dados da ficha; convite inválido impede cadastro vinculado; cadastro comum continua criando uma ficha. Fixar preservação:

  ```ts
  assert.equal(after.playerId, before.playerId);
  assert.deepEqual(after.evaluationIds, before.evaluationIds);
  assert.deepEqual(after.historyPlayerIds, before.historyPlayerIds);
  assert.equal(after.activeAccountLinks, 0);
  assert.equal(after.communityStatus, null);
  ```

  As variáveis `before` e `after` são snapshots SQL da cena criada pela suíte, não doubles. Adicionar convidados inativos, apagados, banidos, com conta e de outra comunidade; expiração no limite; preview anônimo sem dados de ficha; códigos antigos sem promoção; rollback do cadastro; duas conexões disputando emissão e consumo; retomada como `consumedByMe` apenas pela conta consumidora. Ler as proteções de `schema.test.ts` antes de alterar expectativas históricas.
- [ ] Iniciar `volley_test_pg2` se necessário, definir `$env:VOLLEY_TEST_DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:55500/volley_test'` e rodar `node scripts/db-harness.mjs athleteSignupInvites.dbtest.ts`; confirmar red antes de criar a migration.
- [ ] Gerar e implementar a migration. Usar `gen_random_bytes(32)` e SHA-256; bloquear a linha do jogador antes de revogar/emitir para serializar emissões; unicidade parcial para convite não consumido/não revogado, revogando também os expirados antes de emitir. Consumo bloqueia convite e ficha e repete as verificações de elegibilidade. RLS sem leitura direta por `anon`; emissão/revogação somente `authenticated` com role de comunidade validada. Preview é concedido a `anon`/`authenticated` e só devolve dados mínimos. Remover geração/consumo de códigos antigos, sem editar migrations históricas. Convite inválido lança erro estável e faz rollback do insert em `auth.users`, sem criar ficha substituta.
- [ ] Rodar a suíte nova e, serialmente, `jornadaDoZero.dbtest.ts`, `approvedMemberCanJoin.dbtest.ts`, `fichaDoAtleta.dbtest.ts` e `convidadoNumaComunidade.dbtest.ts` pelo harness. Conferir a mesma lista de funções que criam vínculos ativos por leitura de `pg_proc`.
- [ ] Registrar a migration e a distinção ficha versus participação nos documentos; commitar `feat: cria convites de cadastro vinculados ao atleta`.

### Tarefa 4: prévias públicas e pedidos idempotentes por link

**Files:** criar `src/test/db/entryLinks.dbtest.ts`; gerar a migration com `npx supabase migration new pelada_entry_links`; atualizar `docs/JORNADA.md` e `docs/ROADMAP.md`.

**Interfaces:** `preview_pelada_entry(p_community_ref text, p_session_id uuid) returns jsonb`; `preview_community_entry(p_code text, p_session_id uuid default null) returns jsonb`; `preview_athlete_invite_entry(p_invitation_id uuid) returns jsonb`; `request_pelada_entry(p_session_id uuid) returns jsonb`; `request_athlete_invite_entry(p_invitation_id uuid) returns jsonb`. Pedidos devolvem `{member_id, community_id, status}`. Previews devolvem o equivalente snake_case de `EntryPreview`, ou `null` para recurso inexistente/associação incorreta. `app_private.request_invited_membership(p_community_id uuid) returns public.community_members` concentra a escrita pendente. `request_to_join_community(p_code text)` conserva a assinatura e passa a usar essa regra comum.

- [ ] Escrever cenas reais para anônimo, membro, conta de fora, pendente e recusado. Fixar `local_id = 'grupo-terca'` diferente do id de nuvem e sessão de outra comunidade: o primeiro é aceito, o segundo retorna `null`. Verificar ausência de `join_code`, PIX e dados de jogadores em prévias; SELECT direto continua recusado. Sessão encerrada/cancelada ou convite desativado recusa pedido de fora. Membro ativo conserva acesso mesmo com convite desativado. Banimento de elenco impede pedir por outra porta. Prévia/pedido pelo convite de atleta exigem `consumed_by = auth.uid()` e toleram expiração posterior ao consumo para completar o cadastro original; outra conta e anônimo não recebem seus dados.
- [ ] Executar `node scripts/db-harness.mjs entryLinks.dbtest.ts` e confirmar red. Acrescentar concorrência e resposta perdida: dois pedidos dão o mesmo `member_id`; `pending` e `active` não são reescritos; `rejected`, `invited` ou outros estados não são reabertos. Testar também chamada direta à RPC antiga, cuja implementação atual reabre `rejected`; essa mudança de regra é deliberada e deve ser documentada.
- [ ] Implementar a migration. Resolver a comunidade pela sessão, aceitando `p_community_ref` igual a `id::text` ou `local_id`, sem confundir comunidades. Para não membro, prévia/pedido de pelada exigem `join_code` habilitado e sessão apta; os estados terminais do modelo target são `COMPLETED` e `CANCELLED`. Convite pessoal consumido fornece autorização limitada à comunidade dele, sem depender do código geral. Serializar a inserção/consulta da participação e usar a compatibilidade existente de `community_members`, mantendo os triggers e a aprovação por `approve_join_request`. Revogar execução direta do helper privado. A variante de código com sessão valida o parentesco antes de devolver contexto.
- [ ] Rodar a suíte nova e `approvedMembersRoster.dbtest.ts`, `approvedMemberCanJoin.dbtest.ts`, `registrationCoherence.dbtest.ts` e `jornadaDoZero.dbtest.ts`; conferir que a aprovação aproveita a ficha promovida e que nenhuma RPC de pedido cria vínculo ativo ou inscrição.
- [ ] Atualizar as frases do alcance dos links e da recusa nos documentos; commitar `feat: resolve entrada na comunidade pelo link da pelada`.

### Tarefa 5: serviços, contratos e resolvedores de convite

**Files:** criar `src/infra/supabase/invitationCloudService.ts` e `.test.ts`, `src/application/invitationUseCases.ts` e `.test.ts`, `src/application/entryState.ts` e `.test.ts`; completar `src/shared/types/invitations.ts`; modificar `src/application/queryKeys.ts`.

**Interfaces:** `InvitationGateway` produz `issueAthlete(communityId, playerId): Promise<IssuedAthleteInvite>`, `revokeAthlete(id): Promise<void>`, `previewAthlete(token): Promise<AthleteInvitePreview>`, `previewEntry(target: EntryTarget): Promise<EntryPreview | null>`, `requestEntry(target: EntryTarget): Promise<JoinRequestReceipt>`. Exportar `createInvitationCloudService(client)` e `invitationCloudService` seguindo o padrão dos serviços existentes. Use cases: `issueAthleteInvite`, `revokeAthleteInvite`, `readAthleteInvite`, `readEntry`, `requestEntry`, todos com gateway injetável e resultado `AppResult`. `resolveEntryState({preview, authReady, loading, readError, requestError})` produz estados `loading`, `readError`, `invalid`, `signup`, `canRequest`, `pending`, `member`, `blocked`, `unavailable`.

- [ ] Escrever testes de mapping camelCase/snake_case e payloads exatos de cada RPC. Rejeitar resposta sem campos obrigatórios; preservar `null` em data/local; não mandar identidade do usuário no payload. Testar estado desconhecido como bloqueado, requestError separado de readError e membro com convite desativado. Nos use cases, `navigator.onLine === false` impede chamada e retorna `offline_unavailable`.
- [ ] Rodar `node --import tsx --test src/infra/supabase/invitationCloudService.test.ts src/application/invitationUseCases.test.ts src/application/entryState.test.ts`; confirmar red.
- [ ] Implementar o serviço e os resolvedores, consumindo as seis RPCs de entrada já definidas na tarefa 4 e as RPCs de emissão/preview da tarefa 3. Adicionar query keys `conviteAtleta(token, userId)` e `entrada(targetKey, userId)` para nunca reutilizar status de uma conta em outra. Não persistir tokens em cache de jogadores nem registrar payloads secretos.
- [ ] Rodar os testes de aplicação/infra e typecheck; todos devem passar. O adapter deve mapear explicitamente `kind: 'athlete'` para a prévia/pedido autorizados por `invitationId`, não para consulta geral de jogadores.
- [ ] Commitar `feat: adiciona contratos de convites e estados de entrada`.

### Tarefa 6: emissão na ficha e cadastro vinculado

**Files:** criar `src/components/community/AthleteSignupInvitePanel.tsx` e `.spec.tsx`, `src/app/auth/AthleteInviteSignupPage.tsx` e `.spec.tsx`, `preview/cadastro-atleta.html`, `preview/cadastro-atleta.tsx`; modificar `src/components/community/areas/CommunityGuestsArea.tsx` e seu spec, `src/app/routes/communityRoutes.tsx`, `src/app/AppRouter.tsx`, `src/app/auth/CompleteAthleteProfilePage.tsx` e seu spec, `src/application/athleteProfileUseCases.ts`, `src/infra/supabase/athleteProfileCloudService.ts` e os testes correspondentes; atualizar `docs/JORNADA.md`.

**Interfaces:** `AthleteSignupInvitePanel({communityId, playerId, canIssue, gateway?})` só aparece para dono/admin e ficha cloud ativa. `CommunityGuestsArea` ganha `inviteSlot?: (guest: Player) => ReactNode`, usado no editor, sem chamar o banco dentro da área. `AthleteInviteSignupPage({gateway?: InvitationGateway})` lê `:token`, consulta `readAthleteInvite` e entrega `SignupOptions` ao `AuthForm`; a bancada injeta dados no gateway, mantendo o componente real. Acrescentar `AthleteProfileGateway.readOwn(): Promise<Player | null>` e `readOwnAthleteProfile(gateway?): Promise<AppResult<Player | null>>`, reutilizando `playerCloudService.fetchLinkedToUser` com a identidade da sessão resolvida na infraestrutura.

- [ ] Escrever specs: sem permissão/cloud não há emissão; gerar não chama share; novo toque compartilha token retornado; regenerar pede confirmação e troca URL; falha preserva o painel sem prometer link. Cadastro mostra nome/comunidade, não oferece Google nem campo de código, transmite o token do contexto e recusa trocar o token via campo. Conta consumidora continua, conta antiga não reclama ficha e recebe mensagem própria. Ficha parcialmente preenchida abre com valores existentes e preserva os opcionais ao salvar.
- [ ] Rodar `npx vitest run src/components/community/AthleteSignupInvitePanel.spec.tsx src/components/community/areas/CommunityGuestsArea.spec.tsx src/app/auth/AthleteInviteSignupPage.spec.tsx src/app/auth/CompleteAthleteProfilePage.spec.tsx`; confirmar red.
- [ ] Implementar os componentes e a rota `/cadastro/atleta/:token` fora de `AccountGate`. Usar `permissions.canManageMembers` no slot e confirmar no gateway/RPC. Na retomada, reavaliar a conta e enviar ao resolvedor de entrada da tarefa 7 quando pronta; até lá os estados e o cadastro são testáveis isoladamente. Carregar ficha própria antes de inicializar o draft, sem sobrescrever edições feitas durante uma releitura. Convite usado pela própria conta funciona mesmo após a validade; outro consumidor só vê indisponibilidade.
- [ ] Montar as bancadas para geração, erro, validade, link usado, conta antiga, nome longo e ficha parcial; conferir desktop/celular. Rodar specs, testes do gateway de ficha e typecheck.
- [ ] Atualizar a frase da promoção em `docs/JORNADA.md`; commitar `feat: cadastra o convidado pelo convite pessoal`.

### Tarefa 7: mesma chegada para pelada e comunidade

**Files:** criar `src/app/routes/PeladaEntryGate.tsx` e `.spec.tsx`, `src/components/community/EntryInviteView.tsx` e `.spec.tsx`, `src/hooks/useEntryInvite.ts` e `.spec.tsx`, `src/application/signupEntryIntent.ts` e `.test.ts`, `preview/entrada-pelada.html`, `preview/entrada-pelada.tsx`; modificar `src/app/AppRouter.tsx`, `src/app/routes/CommunityInviteRoute.tsx`, `src/app/routes/communityRoutes.tsx`, `src/app/auth/AuthPages.tsx`, `src/app/auth/AthleteInviteSignupPage.tsx`, `src/components/community/CommunityMembersPanel.tsx` e seu spec, `src/application/registrationLinkUseCases.ts` e seu teste, `preview/convite.tsx`, `docs/JORNADA.md` e `docs/ROADMAP.md`.

**Interfaces:** `useEntryInvite(target: EntryTarget)` entrega `{state, busy, request, retry}` usando o gateway da tarefa 5, auth e TanStack Query. `EntryInviteView({state, busy, onRequest, onRetry, signupTo?, signinTo?, continueTo?})` é presentational. `shouldAutoRequest({signupIntent, target, suppressAutoRequest, authReady, myStatus}): boolean` só retorna true para o cadastro contextual correspondente, conta pronta, sem participação, com envio permitido. `parseSharedEntryTarget(path: string): Exclude<EntryTarget, {kind: 'athlete'}> | null` reconhece as rotas completas de comunidade/pelada; o alvo de atleta vem da prévia validada. `manualEntryReturnTo(path: string): string` acrescenta `modoEntrada=manual` ao destino de signin; o hook lê esse parâmetro como `suppressAutoRequest`. A intenção é eliminada após receipt pendente/ativo; a autorização vem sempre da RPC, nunca do metadado.

- [ ] Escrever specs da URL direta sem comunidade no cache, membro com cache ainda carregando, conta de fora, anônimo indo ao cadastro, retorno após ficha, pedido automático uma vez sob StrictMode, perda de resposta, recarga pendente, aprovação e bloqueio. Fixar que signin não envia automaticamente e cadastro comum não cria pedido. `?pelada=` e `local_id` diferente continuam no destino; sessão de outra comunidade não é mostrada. Nome técnico do erro não substitui a orientação ao usuário.
- [ ] Rodar os novos unit/specs com `node --import tsx --test src/application/signupEntryIntent.test.ts src/application/registrationLinkUseCases.test.ts` e `npx vitest run src/hooks/useEntryInvite.spec.tsx src/app/routes/PeladaEntryGate.spec.tsx src/components/community/EntryInviteView.spec.tsx`; confirmar red.
- [ ] Mover a rota exata de inscrição para uma árvore dentro de `AppShell`, mas fora do subtree genérico de `CommunityShell`: `PeladaEntryGate` só retorna `Outlet` para membro pronto; o próximo elemento é `CommunityShell` e seu index é `CommunityRegistrationRoute`. Remover a antiga rota duplicada. Para demais estados, o gate mostra a chegada pública ou o cadastro contextual. `/convite/:codigo` sai de `AccountGate` e usa o mesmo fluxo; outras rotas privadas permanecem protegidas. Aprovação invalida comunidades/atletas/entrada antes de renderizar o shell, impedindo redirect prematuro por cache vazio.
- [ ] Implementar pedido explícito, envio automático validado após cadastro e retry idempotente. Uma recusa de leitura mantém "Tentar de novo"; falha de pedido mantém "Não foi possível enviar seu pedido. Tentar de novo". Pending permite reler e refaz query ao foco. Membership bloqueada não oferece nova solicitação. Conclusão limpa `signup_entry_intent` e o destino só ao entrar no recurso final; falha na limpeza de conveniência não duplica participação. Trocar a mensagem de compartilhamento para um link principal; manter compatibilidade do builder de convite e acrescentar "Compartilhar link" na gestão sem gerar novo código no toque de share.
- [ ] Atualizar bancadas, conferir loading/erro/fechada/cheia/cancelada/pendente/aprovada em desktop e celular; rodar specs existentes de convite, router, inscrição e typecheck. Provar por spec que o componente privado recebe o outlet context correto.
- [ ] Atualizar alcance real das rotas e as regras de recusa nos documentos; commitar `feat: continua a entrada pelo link da pelada`.

### Tarefa 8: provar cadastro, pedidos e respostas reais na tela

**Files:** criar `e2e/local-stack/convites.spec.ts`, `e2e/local-stack/start-invitation-app.ts`; modificar `e2e/local-stack/README.md` e `e2e/local-stack/supabase/config.toml`; registrar evidências em `docs/verification/2026-10-09-convites.md`. Usar `e2e/local-stack/atores.ts` para clientes autenticados e MFA existentes, sem imprimir chaves.

**Interfaces:** `start-invitation-app.ts` lança Vite em 3300 com `VITE_SUPABASE_URL = API_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY = chaveLocal('PUBLISHABLE_KEY')` no ambiente do processo filho, validando host/porta locais. Não sobrescrever `.env.local` de outro trabalho. Specs não interceptam respostas de Auth, REST ou RPC; usam browser contexts separados para dono, atleta novo e conta de fora.

- [ ] Escrever o percurso Playwright e executá-lo para provar que pelo menos um requisito falta antes do ajuste da integração: emitir convite pela tela; cadastrar atleta; confirmar e-mail local; completar apenas dados faltantes; pedido aparece como pendente; aprovar em outra conta; atleta chega à mesma pelada; conferir no SQL o mesmo `player_id`, uma participação e zero inscrições antes de tocar "Quero jogar".
- [ ] Preparar integração sem reset. Conferir containers e funções instaladas. Aplicar **somente** os dois arquivos de migration gerados neste plano ao `supabase_db_volley-local`, com `psql -v ON_ERROR_STOP=1 --single-transaction`, e reler funções/tabelas após cada aplicação. Notificar PostgREST com `NOTIFY pgrst, 'reload schema'` e verificar as RPCs pela API. Não usar `rebuildFromMigrations` nessa stack; não reaplicar a cadeia inteira pelo script que ignora erros. Se uma migration deste plano já foi aplicada, conferir definição e evitar aplicação duplicada. Gerar dados exclusivos deste teste pelos endpoints locais; não apagar fixtures de outras jornadas.
- [ ] Habilitar `[auth.email].enable_confirmations = true` na config local e incluir redirects de callback com query para `localhost:3300` e `127.0.0.1:3300`. Descobrir os comandos atuais da CLI por `npx supabase --help` antes de reiniciar a stack, sem apagar volumes. Cadastro em prova usa e-mail/senha reais; capturar o link pelo Mailpit local e abri-lo em outro browser context **sem storage prévio**, conferindo o caminho completo. Não confirmar esse atleta por SQL/admin para fazer o teste passar. Contas antigas já confirmadas continuam fixtures.
- [ ] Implementar os fixtures exclusivos e helpers do teste; inspecionar resposta real de erro de token na API Auth. Se GoTrue encobrir o erro do trigger em mensagem genérica, a página reconsulta a prévia e mostra a orientação estável, sem criar ficha substituta nem supor sucesso. Acrescentar corrida de consumo pela API, link revogado na tela, offline no envio, pedido com resposta perdida e refresh após aprovação. Para resposta perdida, deixar a chamada real concluir no servidor e encerrar o contexto antes de consumir sua resposta; provar a participação antes de retomar.
- [ ] Rodar `npx playwright test -c e2e/local-stack/playwright.config.ts convites.spec.ts`; esperar todos os casos passarem. Conferir visualmente no navegador os mesmos cenários e a bancada móvel; salvar screenshots e registrar texto exibido, RPC correspondente, conta/estado e consulta SQL de confirmação. Logs omitem senha, tokens completos e chaves. O menu nativo fica como prova separada num aparelho compatível; observar no ambiente disponível sem alegar prova física quando só houver stub.
- [ ] Atualizar README e relatório com comandos, resultados e limitações reais; commitar `test: verifica convites com Auth e tela reais`.

### Tarefa 9: verificação integrada e documentação final

**Files:** atualizar `docs/JORNADA.md`, `docs/ROADMAP.md`, `HANDOFF.md`, `PRODUCT.md`, `README.md` e `docs/verification/2026-10-09-convites.md` apenas nas frases afetadas pelo fluxo, junto de eventuais correções exigidas pela verificação.

**Interfaces:** relatório final liga cada pergunta da spec à prova unit/UI, DB, API/tela ou a uma limitação explicitamente não verificada. O material sobre avatar em `PRODUCT.md` já diverge do comportamento atual; alterar só as frases relacionadas ao vínculo desta mudança, sem uma revisão geral fora do escopo.

- [ ] Rodar `npm run typecheck`, depois `npm run lint:eslint`, `npm run format:check`, `npm test` e `npm run build`, nessa ordem; zero erros, warnings existentes de ESLint permitidos. Formatar somente arquivos alterados se necessário. Confirmar que `dist/` não contém bancadas de `preview/`.
- [ ] Rodar `npm run test:db` no banco descartável, serialmente, e repetir `convites.spec.ts` somente se uma correção posterior tiver alterado o fluxo. Não adaptar preexistentes sem ler a regra que protegem. Corrigir falhas e repetir apenas as verificações afetadas até novo gate completo quando o resultado integrado mudou.
- [ ] Completar a pergunta de cada etapa da jornada com evidência. Manter não verificado o que não foi observado, particularmente o menu físico e qualquer passo de MFA sem execução real. Nenhuma pergunta vermelha conhecida pode ficar escondida por um teste de componente verde.
- [ ] Fazer a revisão final de toda a mudança pelo método de execução escolhido, verificando promoção sem duplicatas, privacidade das prévias, permissões reais, callback entre navegadores e manutenção do fluxo local sem Supabase. Corrigir achados materiais e repetir a verificação correspondente.
- [ ] Conferir diff e estado Git, commitar documentação final e apresentar resultado, provas e limites. Publicação ou migration em produção é uma etapa posterior; quando ocorrer, verificar por consulta de leitura, sem tratar sucesso de aplicação como prova dos dados.

## Comandos de referência e sequência de commits

Para cada suíte DB, PowerShell na mesma sessão:

```powershell
$env:VOLLEY_TEST_DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:55500/volley_test'
node scripts/db-harness.mjs athleteSignupInvites.dbtest.ts
node scripts/db-harness.mjs entryLinks.dbtest.ts
```

Criar migrations somente após o teste vermelho; registrar o nome que `supabase migration new` gerar, sem inventar timestamp. Ao executar uma tarefa, usar `git add --` com os arquivos dela e verificar `git diff --cached --name-only` antes de `git commit -m` com a mensagem indicada. Não usar `git add .` neste checkout com alterações prévias.

## Revisão do plano e entrega para execução

Cobertura da spec: compartilhamento → tarefa 1; retorno e contrato de cadastro → 2; emissão/consumo e preservação → 3; autorização pública/pedidos → 4; serviços e estados → 5; telas e bancada de cadastro → 6; chegada/continuação e bancada de convite → 7; Docker/Auth/API/tela → 8; CI, revisão e documentação → 9. Os cinco casos de Review Focus possuem testes nas tarefas indicadas.

Recomendação: **execução nativa nesta conversa**, pois as tarefas 2–7 dependem dos mesmos tipos e do mesmo contexto de cadastro; manter a implementação comigo reduz passagens de interface. A alternativa é execução com subagentes e revisão por tarefa, com maior custo de contexto. Nenhuma implementação começa antes da revisão deste plano e da escolha do método pelo usuário.
