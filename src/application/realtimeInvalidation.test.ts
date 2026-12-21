import test from 'node:test';
import assert from 'node:assert/strict';
import { allCommunityKeys, invalidationKeysFor, REALTIME_TABLES } from './realtimeInvalidation';

const ctx = { userId: 'u1', communityCloudId: 'c1' };

test('communities invalida a lista de comunidades', () => {
  assert.deepEqual(invalidationKeysFor('communities', ctx), [['comunidades', 'u1']]);
});

test('community_members invalida membros e comunidades', () => {
  assert.deepEqual(invalidationKeysFor('community_members', ctx), [
    ['comunidade', 'c1', 'membros'],
    ['comunidades', 'u1'],
  ]);
});

test('community_players e players invalidam o elenco', () => {
  assert.deepEqual(invalidationKeysFor('community_players', ctx), [['atletas', 'u1']]);
  assert.deepEqual(invalidationKeysFor('players', ctx), [['atletas', 'u1']]);
});

test('community_rules invalida as regras', () => {
  assert.deepEqual(invalidationKeysFor('community_rules', ctx), [['regras', 'u1']]);
});

test('reconectar invalida as oito chaves da comunidade', () => {
  assert.deepEqual(allCommunityKeys(ctx), [
    ['comunidades', 'u1'],
    ['comunidade', 'c1', 'membros'],
    ['atletas', 'u1'],
    ['regras', 'u1'],
    ['peladas', 'u1'],
    ['ligas', 'u1'],
    ['presenca', 'u1'],
    ['whatsapp', 'u1'],
  ]);
});

test('peladas, times, jogos, pontos e relatorios invalidam as peladas', () => {
  for (const table of [
    'sessions',
    'teams',
    'games',
    'point_events',
    'game_reports',
    'session_reports',
  ] as const) {
    assert.deepEqual(invalidationKeysFor(table, ctx), [['peladas', 'u1']]);
  }
});

test('community_presence invalida presenca', () => {
  assert.deepEqual(invalidationKeysFor('community_presence', ctx), [['presenca', 'u1']]);
});

test('tabelas de whatsapp invalidam whatsapp', () => {
  for (const table of ['whatsapp_list_templates', 'whatsapp_list_drafts'] as const) {
    assert.deepEqual(invalidationKeysFor(table, ctx), [['whatsapp', 'u1']]);
  }
});

test('so players fica sem filtro de coluna e novas tabelas filtram por community_id', () => {
  const semFiltro = REALTIME_TABLES.filter(({ filterColumn }) => filterColumn === null);
  assert.deepEqual(
    semFiltro.map(({ table }) => table),
    ['players'],
  );
  assert.equal(REALTIME_TABLES.find(({ table }) => table === 'communities')?.filterColumn, 'id');
  for (const table of [
    'community_presence',
    'whatsapp_list_templates',
    'whatsapp_list_drafts',
  ] as const) {
    assert.equal(
      REALTIME_TABLES.find((entry) => entry.table === table)?.filterColumn,
      'community_id',
    );
  }
});
