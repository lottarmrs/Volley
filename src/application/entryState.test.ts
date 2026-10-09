import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveEntryState } from './entryState';
const preview = {
  communityId: 'c',
  communityRouteId: 'local',
  communityName: 'Grupo',
  sessionId: 's',
  sessionName: 'Terça',
  plannedStartAt: null,
  location: null,
  listStatus: 'OPEN',
  myStatus: null,
  canRequest: true,
  unavailableReason: null,
};
test('estados de entrada separam leitura, participação e falha de pedido', () => {
  const input = { preview, authReady: true, loading: false, readError: null, requestError: null };
  assert.equal(resolveEntryState({ ...input, loading: true }).kind, 'loading');
  assert.equal(resolveEntryState({ ...input, readError: 'Erro' }).kind, 'readError');
  assert.equal(resolveEntryState({ ...input, preview: null }).kind, 'invalid');
  assert.equal(resolveEntryState({ ...input, authReady: false }).kind, 'signup');
  assert.equal(resolveEntryState(input).kind, 'canRequest');
  const failed = resolveEntryState({
    ...input,
    requestError: 'Não foi possível enviar seu pedido. Tentar de novo',
  });
  assert.equal(failed.kind, 'canRequest');
  assert.equal(failed.requestError, 'Não foi possível enviar seu pedido. Tentar de novo');
  for (const status of ['rejected', 'invited', 'future'])
    assert.equal(
      resolveEntryState({ ...input, preview: { ...preview, myStatus: status } }).kind,
      'blocked',
    );
  assert.equal(
    resolveEntryState({
      ...input,
      preview: { ...preview, myStatus: 'active', canRequest: false, unavailableReason: 'disabled' },
    }).kind,
    'member',
  );
  assert.equal(
    resolveEntryState({ ...input, preview: { ...preview, myStatus: 'pending', canRequest: false } })
      .kind,
    'pending',
  );
  assert.equal(
    resolveEntryState({
      ...input,
      preview: { ...preview, canRequest: false, unavailableReason: 'cancelled' },
    }).kind,
    'unavailable',
  );
  assert.equal(
    resolveEntryState({ ...input, preview: { ...preview, canRequest: false } }).kind,
    'blocked',
  );
});
