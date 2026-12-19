# Pilha local para testes com várias contas

Supabase de verdade em Docker (auth, REST, tempo real) nas portas 59321–59329, para rodar a
jornada com contas reais: quem organiza com MFA, membros pela tela e pela API, várias telas ao
mesmo tempo. Nada aqui fala com produção.

1. Subir a pilha: `npx supabase start --workdir e2e/local-stack`
2. Aplicar o esquema: `node --import tsx e2e/local-stack/aplicar-migrations.ts`
   (o `supabase start` não aplica `schema.sql`; este script aplica ele e as migrations, comando a
   comando, como o harness de `test:db`)
3. `.env.local` na raiz apontando para `http://127.0.0.1:59321` com a chave publicável local, e o
   app em `http://localhost:3300` (`npx vite --port 3300 --host 0.0.0.0`). A membro usa
   `http://127.0.0.1:3300`, outra origem, para ter login separado.
4. Contas: `e2e/fixtures/local-stack.accounts.example.json` (só valem nesta pilha). Quem organiza
   se cadastra pela tela na primeira vez; `preparar-escala.ts` cria as outras 69 e as fichas.
5. Rodar: `npx playwright test -c e2e/local-stack/playwright.config.ts`

Specs: `jornada-da-pelada` (lista, reserva, pagamento, sorteio, placar acompanhado, histórico),
`ao-vivo` (latência de cada ponto em três telas), `escala` (36 atletas em 6 times, 6x0 e 5x1) e
`liga` (6 times de 6 em pontos corridos, uma partida jogada até a classificação) e `sem-sinal`
(placar marcado sem sinal, fechar o app sem sinal e reabrir com sinal, envio da fila quando
volta e conflito com outra tela).

## Convites e confirmação em outro navegador

Com a stack existente, não reaplique o esquema inteiro nem use o harness de `test:db` aqui.
O teste de convites usa dados exclusivos, preserva as fixtures e confirma a nova conta pelo
link do Mailpit (`http://127.0.0.1:59324`), sem confirmação administrativa.

As migrations necessárias são `20261009215748_athlete_signup_invitations.sql`,
`20261009220121_pelada_entry_links.sql`, `20261009224431_invited_member_target_access.sql`,
`20261009230440_invitation_security_hardening.sql` e `20261219152209_anonymize_invitation_actors.sql`.
Confira quais migrations já foram aplicadas antes de prosseguir.
Em uma instalação nova, aplique uma de cada vez no PowerShell.

```powershell
Get-Content -Raw supabase/migrations/20261009215748_athlete_signup_invitations.sql | docker exec -i supabase_db_volley-local psql -U postgres -d postgres -v ON_ERROR_STOP=1 --single-transaction
Get-Content -Raw supabase/migrations/20261009220121_pelada_entry_links.sql | docker exec -i supabase_db_volley-local psql -U postgres -d postgres -v ON_ERROR_STOP=1 --single-transaction
Get-Content -Raw supabase/migrations/20261009224431_invited_member_target_access.sql | docker exec -i supabase_db_volley-local psql -U postgres -d postgres -v ON_ERROR_STOP=1 --single-transaction
Get-Content -Raw supabase/migrations/20261009230440_invitation_security_hardening.sql | docker exec -i supabase_db_volley-local psql -U postgres -d postgres -v ON_ERROR_STOP=1 --single-transaction
Get-Content -Raw supabase/migrations/20261219152209_anonymize_invitation_actors.sql | docker exec -i supabase_db_volley-local psql -U postgres -d postgres -v ON_ERROR_STOP=1 --single-transaction
docker exec supabase_db_volley-local psql -U postgres -d postgres -c "NOTIFY pgrst, 'reload schema'"
```

`supabase/config.toml` habilita confirmação de e-mail e callbacks com query nas duas origens
da porta 3300. Depois de mudar essa configuração, reinicie somente `volley-local` com
`npx supabase stop --project-id volley-local` e `npx supabase start --workdir e2e/local-stack`.
O stop preserva os volumes; não use `--no-backup`, `--all` ou reset.

```powershell
node --import tsx e2e/local-stack/start-invitation-app.ts
npx playwright test -c e2e/local-stack/playwright.config.ts convites.spec.ts
```

O launcher passa as variáveis locais apenas ao processo Vite; não sobrescreve `.env.local`.
O teste usa contextos separados, APIs reais e consultas de leitura no Postgres 59322.
Para perder uma resposta depois do commit, reduz o transporte do navegador, confirma o
pedido no SQL e fecha o contexto antes da entrega. Não substitui respostas REST/Auth/RPC.
As evidências e limites estão em `docs/verification/2026-10-09-convites.md`.

## Torneio dentro da pelada

Com a mesma pilha local, o launcher da porta 3300 e as contas de teste já preparadas, execute

```powershell
npx playwright test -c e2e/local-stack/playwright.config.ts torneio.spec.ts
```

Reserve a conta Organizador e os atletas 13 a 36 durante o ensaio. Cada execução cria uma
comunidade e seis contas locais com MFA. Os dados ficam no Docker para conferência. As capturas
ficam em `test-results` até a próxima execução. O teste não encerra outras peladas.

Na final, o ensaio dá um toque curto por ponto e confirma o total de eventos no banco
antes de prosseguir. A pausa de 250 ms entre toques respeita a proteção de 200 ms contra
clique duplo. Segurar o botão durante a rolagem da virada de set pode soltar o clique
fora do alvo.
