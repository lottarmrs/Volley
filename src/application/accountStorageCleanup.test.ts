import test from 'node:test';
import assert from 'node:assert/strict';
import { STORAGE_KEYS } from '@storage/localStorageRepository';
import {
  LEGACY_SCORE_QUEUE_PREFIX,
  clearAccountEntitiesFromStorage,
} from './accountStorageCleanup';

test('com conta, apaga todas as chaves legadas de dominio, metadados e fila legada do placar', () => {
  const removidas: string[] = [];
  const chaves = [
    'unrelated.key',
    `${LEGACY_SCORE_QUEUE_PREFIX}u1`,
    `${LEGACY_SCORE_QUEUE_PREFIX}u2`,
  ];
  const fakeStorage = {
    get length() {
      return chaves.length;
    },
    key: (index: number) => chaves[index] ?? null,
  };
  const apagou = clearAccountEntitiesFromStorage('u1', (key) => removidas.push(key), fakeStorage);
  assert.equal(apagou, true);
  assert.deepEqual(
    removidas.sort(),
    [
      STORAGE_KEYS.communities,
      STORAGE_KEYS.communityRules,
      STORAGE_KEYS.players,
      STORAGE_KEYS.sessions,
      STORAGE_KEYS.activeSession,
      STORAGE_KEYS.teams,
      STORAGE_KEYS.games,
      STORAGE_KEYS.points,
      STORAGE_KEYS.gameReports,
      STORAGE_KEYS.sessionReports,
      STORAGE_KEYS.championships,
      STORAGE_KEYS.championshipTeams,
      STORAGE_KEYS.championshipRounds,
      STORAGE_KEYS.championshipRequests,
      STORAGE_KEYS.communityPresence,
      STORAGE_KEYS.whatsAppListTemplates,
      STORAGE_KEYS.whatsAppListDrafts,
      STORAGE_KEYS.syncIssueLedger,
      'vpg_players_schema_version',
      'vpg_last_synced_at',
      `${LEGACY_SCORE_QUEUE_PREFIX}u1`,
      `${LEGACY_SCORE_QUEUE_PREFIX}u2`,
    ].sort(),
  );
});

test('sem conta, nao apaga nada', () => {
  const removidas: string[] = [];
  assert.equal(
    clearAccountEntitiesFromStorage(null, (key) => removidas.push(key)),
    false,
  );
  assert.deepEqual(removidas, []);
});
