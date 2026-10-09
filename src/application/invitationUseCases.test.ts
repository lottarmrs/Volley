import assert from 'node:assert/strict';
import test from 'node:test';
import {
  issueAthleteInvite,
  revokeAthleteInvite,
  readAthleteInvite,
  readEntry,
  requestEntry,
} from './invitationUseCases';
import type { InvitationGateway } from '@shared/types';
let calls = 0;
const gateway = {
  issueAthlete: async () => {
    calls++;
    return { id: 'i', token: 't', expiresAt: 'date' };
  },
  revokeAthlete: async () => {
    calls++;
  },
  previewAthlete: async () => {
    calls++;
    return { status: 'invalid' };
  },
  previewEntry: async () => {
    calls++;
    return null;
  },
  requestEntry: async () => {
    calls++;
    return { memberId: 'm', communityId: 'c', status: 'pending' };
  },
} as InvitationGateway;
test('casos de uso devolvem resultados e gateway injetado', async () => {
  assert.deepEqual(await issueAthleteInvite('c', 'p', gateway), {
    ok: true,
    value: { id: 'i', token: 't', expiresAt: 'date' },
  });
  assert.equal((await revokeAthleteInvite('i', gateway)).ok, true);
  assert.deepEqual(await readAthleteInvite('t', gateway), {
    ok: true,
    value: { status: 'invalid' },
  });
  assert.deepEqual(await readEntry({ kind: 'athlete', invitationId: 'i' }, gateway), {
    ok: true,
    value: null,
  });
  assert.deepEqual(
    await requestEntry({ kind: 'pelada', communityId: 'c', sessionId: 's' }, gateway),
    { ok: true, value: { memberId: 'm', communityId: 'c', status: 'pending' } },
  );
});
test('offline impede chamadas em todas as operações', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });
  const before = calls;
  try {
    for (const result of await Promise.all([
      issueAthleteInvite('c', 'p', gateway),
      revokeAthleteInvite('i', gateway),
      readAthleteInvite('t', gateway),
      readEntry({ kind: 'athlete', invitationId: 'i' }, gateway),
      requestEntry({ kind: 'athlete', invitationId: 'i' }, gateway),
    ])) {
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.error.kind, 'offline_unavailable');
    }
    assert.equal(calls, before);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else Reflect.deleteProperty(globalThis, 'navigator');
  }
});
test('erro de pedido mantém orientação segura, sem nome técnico', async () => {
  const result = await requestEntry(
    { kind: 'athlete', invitationId: 'i' },
    {
      ...gateway,
      requestEntry: async () => {
        throw { name: 'PostgrestError', message: 'SQL detail' };
      },
    },
  );
  assert.equal(result.ok, false);
  if (!result.ok)
    assert.equal(result.error.message, 'Não foi possível enviar seu pedido. Tentar de novo');
});
