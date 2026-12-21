import test from 'node:test';
import assert from 'node:assert/strict';
import type { Community, CommunityPresence } from '@shared/types';
import { OFFLINE_MESSAGE } from './onlineErrors';
import {
  deletePresenceOnline,
  savePresenceOnline,
  type PresenceWriteGateway,
} from './presenceWrites';

const communities = [{ id: 'app-comm-1', cloudId: 'cloud-comm-1' } as Community];

function makePresence(extra: Partial<CommunityPresence> = {}): CommunityPresence {
  return {
    communityId: 'app-comm-1',
    date: '2026-12-21',
    items: [{ playerId: 'p1', status: 'present' }],
    updatedAt: '2026-12-21T12:00:00.000Z',
    ...extra,
  };
}

function createFakeGateway(overrides: Partial<PresenceWriteGateway> = {}) {
  const calls: string[] = [];
  const upserted: Array<{ locals: CommunityPresence[]; ownerId: string }> = [];

  const gateway: PresenceWriteGateway = {
    async bulkUpsertPresence(locals, ownerId) {
      calls.push(`bulkUpsertPresence:${locals.length}:${ownerId}`);
      upserted.push({ locals, ownerId });
      return locals.map((local) => ({
        ...local,
        cloudId: local.cloudId || 'cloud-pres-99',
        syncStatus: 'synced',
      }));
    },
    async bulkSoftDelete(table, cloudIds) {
      calls.push(`bulkSoftDelete:${table}:${cloudIds.join(',')}`);
    },
    ...overrides,
  };

  return { gateway, calls, upserted };
}

test('savePresenceOnline retorna offlineError quando offline sem chamar gateway', async () => {
  const fake = createFakeGateway();
  const result = await savePresenceOnline(
    { ownerId: 'u1', record: makePresence(), communities },
    { gateway: fake.gateway, isOnline: () => false },
  );

  assert.equal(fake.calls.length, 0);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.kind, 'offline_unavailable');
    assert.equal(result.error.message, OFFLINE_MESSAGE);
  }
});

test('savePresenceOnline retorna cloud_unavailable se comunidade nao tiver cloudId', async () => {
  const fake = createFakeGateway();
  const result = await savePresenceOnline(
    {
      ownerId: 'u1',
      record: makePresence(),
      communities: [{ id: 'app-comm-1' } as Community],
    },
    { gateway: fake.gateway, isOnline: () => true },
  );

  assert.equal(fake.calls.length, 0);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.kind, 'product');
    if (result.error.kind === 'product') {
      assert.equal(result.error.code, 'cloud_unavailable');
    }
  }
});

test('savePresenceOnline traduz communityId para cloudId na escrita e restaura na resposta', async () => {
  const fake = createFakeGateway();
  const result = await savePresenceOnline(
    { ownerId: 'owner-1', record: makePresence(), communities },
    { gateway: fake.gateway, isOnline: () => true },
  );

  assert.deepEqual(fake.calls, ['bulkUpsertPresence:1:owner-1']);
  assert.equal(fake.upserted[0].locals[0].communityId, 'cloud-comm-1');
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.communityId, 'app-comm-1');
    assert.equal(result.value.cloudId, 'cloud-pres-99');
    assert.equal(result.value.syncStatus, 'synced');
  }
});

test('savePresenceOnline retorna cloud_unavailable se bulkUpsertPresence retornar vazio', async () => {
  const fake = createFakeGateway({
    async bulkUpsertPresence() {
      return [];
    },
  });
  const result = await savePresenceOnline(
    { ownerId: 'owner-1', record: makePresence(), communities },
    { gateway: fake.gateway, isOnline: () => true },
  );

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.kind, 'product');
    if (result.error.kind === 'product') {
      assert.equal(result.error.code, 'cloud_unavailable');
    }
  }
});

test('savePresenceOnline e deletePresenceOnline propagam erros via toOnlineError', async () => {
  const fake = createFakeGateway({
    async bulkUpsertPresence() {
      throw { code: '42501', message: 'sem permissao' };
    },
    async bulkSoftDelete() {
      throw new TypeError('Failed to fetch');
    },
  });
  const deps = { gateway: fake.gateway, isOnline: () => true };

  const saveErr = await savePresenceOnline(
    { ownerId: 'u1', record: makePresence(), communities },
    deps,
  );
  assert.equal(saveErr.ok, false);
  if (!saveErr.ok) {
    assert.equal(saveErr.error.kind, 'authorization');
    assert.equal(saveErr.error.message, 'sem permissao');
  }

  const delErr = await deletePresenceOnline('cloud-pres-1', deps);
  assert.equal(delErr.ok, false);
  if (!delErr.ok) {
    assert.equal(delErr.error.kind, 'offline_unavailable');
    assert.equal(delErr.error.message, OFFLINE_MESSAGE);
  }
});

test('deletePresenceOnline respeita offline e delega bulkSoftDelete quando online', async () => {
  const fake = createFakeGateway();

  const offline = await deletePresenceOnline('cloud-pres-1', {
    gateway: fake.gateway,
    isOnline: () => false,
  });
  assert.equal(offline.ok, false);
  assert.equal(fake.calls.length, 0);

  const online = await deletePresenceOnline('cloud-pres-1', {
    gateway: fake.gateway,
    isOnline: () => true,
  });
  assert.equal(online.ok, true);
  assert.deepEqual(fake.calls, ['bulkSoftDelete:community_presence:cloud-pres-1']);
});
