import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { test, expect, type Page } from '@playwright/test';
import { API_URL, api, chaveLocal, contas, entrarPelaTela, rpc, totp } from './atores';
import { ORGANIZA } from './pelada';

test.use({ baseURL: ORGANIZA, trace: 'off', screenshot: 'off' });

async function avaliar(
  page: Page,
  caminho: string,
  saque: number,
  ataque: number,
  defesa?: number,
) {
  await page.goto(caminho);
  for (const [name, value] of [
    ['Saque', saque],
    ['Ataque', ataque],
    ['Defesa', defesa],
  ] as const) {
    const slider = page.getByRole('slider', { name, exact: true });
    if (value === undefined) {
      await expect(slider).toHaveAttribute('aria-valuetext', 'sem nota');
      continue;
    }
    await slider.press('Home');
    for (let i = 0; i < value * 2; i++) await slider.press('ArrowRight');
    await expect(slider).toHaveAttribute('aria-valuetext', String(value).replace('.', ','));
  }
  await page.getByRole('button', { name: /^Salvar/ }).click();
  await expect(page.getByText(/Avaliação de .* salva\./)).toBeVisible();
}

test('seis admins avaliam, sorteiam 24 atletas e fecham o torneio com playoffs', async ({
  browser,
  page,
}, info) => {
  const org = await api('Organizador');
  const tag = randomUUID().slice(0, 8);
  const community = await rpc<string>('Organizador', 'create_community_with_owner', {
    p_name: 'Torneio ' + tag,
  });
  const base = '/comunidades/' + community;
  await rpc('Organizador', 'set_community_organizer', {
    p_community_id: community,
    p_user_id: (await org.auth.getUser()).data.user!.id,
    p_enabled: true,
  });
  const codigo = await rpc<string>('Organizador', 'generate_join_code', {
    target_community_id: community,
  });
  const entrar = async (nome: string) => {
    const member = await rpc<{ id: string }>(nome, 'request_to_join_community', { p_code: codigo });
    await rpc('Organizador', 'approve_join_request', { p_member_id: member.id });
    return member.id;
  };
  const nomes = Array.from({ length: 24 }, (_, i) => 'Atleta ' + (i + 13));
  for (const nome of nomes) await entrar(nome);
  const { data: elenco, error } = await org
    .from('players')
    .select('id,name,nickname')
    .in('name', nomes);
  if (error) throw error;
  expect(elenco).toHaveLength(24);
  const jogador = elenco!.find((p) => p.name === nomes[0])!;
  const adminAuth = createClient(API_URL, chaveLocal('SECRET_KEY'), {
    auth: { persistSession: false },
  });
  const notas = [
    [6, 4, 0],
    [7, 5, 7],
    [7, 4, 8],
    [7, 4],
    [8, 5],
    [0, 10],
  ];
  for (const [i, [saque, ataque, defesa]] of notas.entries()) {
    const nome = 'adm' + tag + i;
    const email = nome + '@volley.test';
    const { error: signup } = await adminAuth.auth.admin.createUser({
      email,
      password: contas.senha,
      email_confirm: true,
      user_metadata: { name: nome, username: nome },
    });
    if (signup) throw signup;
    const account = { nome, email, papel: 'admin', totpSecret: '' };
    contas.contas.push(account);
    const client = await api(nome);
    await rpc(nome, 'update_my_athlete_profile', {
      p_gender: 'M',
      p_primary_position: 'central',
      p_height_cm: 180,
      p_dominant_hand: 'direita',
      p_nickname: nome,
      p_secondary_positions: [],
      p_injured: false,
      p_physical_limitation: '',
    });
    const member = await entrar(nome);
    const factor = await client.auth.mfa.enroll({ factorType: 'totp' });
    if (factor.error) throw factor.error;
    account.totpSecret = factor.data.totp.secret;
    const verified = await client.auth.mfa.challengeAndVerify({
      factorId: factor.data.id,
      code: totp(account.totpSecret),
    });
    if (verified.error) throw verified.error;
    await rpc('Organizador', 'set_community_member_role', { p_member_id: member, p_role: 'admin' });
    const admin = await browser.newPage({ baseURL: ORGANIZA });
    try {
      await entrarPelaTela(admin, nome);
      const caminho = base + '/avaliacao/' + jogador.id;
      if (i === 0) await avaliar(admin, caminho, 9, ataque, defesa);
      await avaliar(admin, caminho, saque, ataque, defesa);
      await rpc(nome, 'record_community_player_evaluation', {
        p_command_id: randomUUID(),
        p_contribution_id: randomUUID(),
        p_community_id: community,
        p_player_id: elenco!.find((p) => p.name === nomes[i + 1])!.id,
        p_rubric_version: 'v0-legacy-11',
        p_dimension_scores: { saque: i + 3, ataque: i + 3 },
        p_expected_contribution_id: null,
      });
      console.log('Avaliação salva pelo admin', i + 1);
    } finally {
      await admin.close();
    }
  }
  const perfil = await rpc<{
    contribution_count: number;
    dimensions: { dimension_key: string; value: number | null; included_count: number }[];
  }>('Organizador', 'get_community_player_skill_profile', {
    p_community_id: community,
    p_player_id: jogador.id,
    p_rubric_version: 'v0-legacy-11',
  });
  expect(perfil.contribution_count).toBe(6);
  for (const [key, media, usadas] of [
    ['saque', 7, 5],
    ['ataque', 4.4, 5],
    ['defesa', 5, 3],
    ['bloqueio', null, 0],
  ] as const) {
    expect(perfil.dimensions.find((d) => d.dimension_key === key)).toMatchObject({
      value: media,
      included_count: usadas,
    });
  }
  await entrarPelaTela(page, 'Organizador');
  await page.setViewportSize({ width: 1440, height: 1200 });
  await page.goto(base + '/pessoas');
  await page
    .getByText(jogador.nickname || jogador.name, { exact: true })
    .first()
    .click();
  await page.getByRole('tab', { name: /^Avaliação$/i }).click();
  await expect(page.getByRole('row', { name: /Saque 7,0 5 de 6/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Ataque 4,4 5 de 6/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Defesa 5,0 3 de 3/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath('notas.png') });
  await page.getByText('Como a nota entra no sorteio').filter({ visible: true }).click();
  await expect(page.getByText(/o zero fica fora/).filter({ visible: true })).toBeVisible();
  await page.goto(base + '/sessoes/nova');
  await page.getByText('Torneio', { exact: true }).last().click();
  await page.getByLabel('Vagas na lista').fill('24');
  await page.getByRole('button', { name: /marcar e abrir a lista/i }).click();
  await page.waitForURL(/\/inscricao$/);
  const sessionId = page.url().split('/sessoes/')[1].split('/')[0];
  const janela = await rpc<{ window_id: string }>('Organizador', 'read_session_registration', {
    p_session_id: sessionId,
  });
  for (const nome of nomes)
    await rpc(nome, 'join_registration', {
      p_command_id: randomUUID(),
      p_entry_id: randomUUID(),
      p_window_id: janela.window_id,
    });
  await page.reload();
  await expect(page.getByText('Lista aberta · 24 de 24 confirmados')).toBeVisible();
  page.once('dialog', (d) => void d.accept());
  await page
    .getByRole('button', { name: /fechar a lista/i })
    .first()
    .click();
  await page
    .getByRole('button', { name: /sortear os times/i })
    .first()
    .click();
  await page.getByRole('heading', { name: /^torneio$/i }).click();
  await page.getByRole('button', { name: '4', exact: true }).click();
  await page.getByText(/Gerar Playoffs/).click();
  await page.getByRole('button', { name: /^revisar$/i }).click();
  await page.getByRole('button', { name: /^6x0/ }).click();
  const captura = page.waitForResponse(
    (r) =>
      r.url().endsWith('/rpc/capture_balance_input_snapshot') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: /gerar times equilibrados/i }).click();
  const snapshot = await (await captura).json();
  expect(snapshot.participants).toHaveLength(24);
  const observados = snapshot.participants.filter(
    (p) => !p.estimated_dimensions.includes('defesa'),
  );
  expect(observados).toHaveLength(1);
  expect(observados[0].attribute_vector).toMatchObject({
    saque: 7,
    ataque: 4.4,
    defesa: 5,
    bloqueio: 5,
  });
  const estimados = snapshot.participants.filter((p) => p.estimated_dimensions.length === 11);
  expect(estimados).toHaveLength(17);
  for (const p of estimados)
    expect(p.attribute_vector).toMatchObject({ saque: 5.7, ataque: 5.3, defesa: 5, bloqueio: 5 });
  console.log('Sorteio conferido', community, sessionId);
  await expect(page.getByText(/Notas autorizadas/)).toBeVisible({ timeout: 60000 });
  await expect(page.getByText('Rating do sorteio', { exact: true })).toHaveCount(4);
  await expect(page.getByText('Atleta 13', { exact: true }).locator('../..')).toContainText(
    /5[12]/,
  );
  await page.setViewportSize({ width: 1440, height: 1650 });
  await page
    .getByText('Melhor Equilíbrio Geral', { exact: false })
    .first()
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('times.png') });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: /gerar tabela/i }).click();
  await expect(page.getByText(/8 jogos/)).toBeVisible();
  await page.getByRole('button', { name: /começar o torneio/i }).click();
  await page.waitForURL(/\/sessoes\/ativa$/);
  const status = async () =>
    (await org.from('sessions').select('lifecycle_status').eq('id', sessionId).single()).data
      ?.lifecycle_status;
  await expect.poll(status, { timeout: 30000 }).toBe('IN_PROGRESS');
  const times = (await org.from('teams').select('id,name,player_ids').eq('session_id', sessionId))
    .data!;
  expect(times.map((t) => t.player_ids.length)).toEqual([6, 6, 6, 6]);
  expect(times.flatMap((t) => t.player_ids).sort()).toEqual(elenco!.map((p) => p.id).sort());
  await page.reload();
  for (let i = 0; i < 8; i++) {
    if (i) await page.getByRole('button', { name: /Próxima Partida/i }).click();
    const ponto = page.getByRole('button', { name: /\+1/ }).nth(i === 7 ? 1 : 0);
    if (i === 7) {
      for (let n = 1; n <= 24; n++) {
        await ponto.click();
        await expect
          .poll(async () => {
            const { count, error } = await org
              .from('point_events')
              .select('id', { count: 'exact', head: true })
              .eq('session_id', sessionId)
              .is('deleted_at', null);
            if (error) throw error;
            return count;
          })
          .toBe(7 + n);
        if (n < 24) await page.waitForTimeout(250);
      }
    } else {
      await ponto.click();
      page.once('dialog', (d) => void d.accept());
      await page.getByRole('button', { name: /Finalizar Manualmente/i }).click();
    }
    await expect(
      page.getByText(i === 7 ? 'Torneio Concluído!' : 'Jogo Encerrado', { exact: true }),
    ).toBeVisible();
    await expect
      .poll(
        async () =>
          (
            await org
              .from('games')
              .select('id')
              .eq('session_id', sessionId)
              .eq('status', 'finished')
          ).data?.length,
      )
      .toBe(i + 1);
  }
  const final = (
    await org
      .from('games')
      .select('winner_team_id,team_a_id,team_b_id,metadata')
      .eq('session_id', sessionId)
      .eq('stage', 'final')
      .single()
  ).data!;
  expect(final.metadata.sets).toEqual([
    { scoreA: 0, scoreB: 12 },
    { scoreA: 0, scoreB: 12 },
  ]);
  expect(final.winner_team_id).toBe(final.team_b_id);
  await expect(page.getByRole('table').first().locator('tbody tr').first()).toContainText(
    times.find((t) => t.id === final.winner_team_id)!.name,
  );
  const terceiro = (
    await org
      .from('games')
      .select('winner_team_id,team_a_id,team_b_id')
      .eq('session_id', sessionId)
      .eq('stage', 'third_place')
      .single()
  ).data!;
  expect(terceiro.winner_team_id).toBe(terceiro.team_a_id);
  await expect(page.getByRole('table').first().locator('tbody tr').nth(2)).toContainText(
    times.find((t) => t.id === terceiro.winner_team_id)!.name,
  );
  await page.reload();
  await expect(page.getByText('Torneio Concluído!', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1450 });
  await expect(page.getByText(/0 x 2 .*24 pts/)).toBeVisible();
  await page.screenshot({ path: info.outputPath('classificacao.png'), animations: 'disabled' });
  await page.getByRole('button', { name: /^encerrar$/i }).click();
  await expect.poll(status, { timeout: 30000 }).toBe('COMPLETED');
  await expect
    .poll(
      async () =>
        (await org.from('session_reports').select('report').eq('session_id', sessionId).single())
          .data?.report.teamStandings[0].teamId,
    )
    .toBe(final.winner_team_id);
  await expect(page.getByRole('heading', { name: 'Peladas', exact: true })).toBeVisible();
  const report = (
    await org.from('session_reports').select('report').eq('session_id', sessionId).single()
  ).data!.report;
  expect(report.totalPoints).toBe(31);
  expect(report.games.at(-1).teamB.score).toBe(2);
  expect(report.teamStandings.map((t) => t.teamId)).toEqual([
    final.team_b_id,
    final.team_a_id,
    terceiro.team_a_id,
    terceiro.team_b_id,
  ]);
});
