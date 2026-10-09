import assert from 'node:assert/strict';
import test from 'node:test';
import {
  manualEntryReturnTo,
  parseSharedEntryTarget,
  shouldAutoRequest,
} from './signupEntryIntent';
test('destinos completos reconhecem código ou pelada sem confundir outro recurso', () => {
  assert.deepEqual(parseSharedEntryTarget('/convite/AB12?pelada=s#lista'), {
    kind: 'community',
    code: 'AB12',
    sessionId: 's',
  });
  assert.deepEqual(
    parseSharedEntryTarget('/comunidades/grupo-terca/sessoes/s/inscricao?x=1#lista'),
    { kind: 'pelada', communityId: 'grupo-terca', sessionId: 's' },
  );
  for (const path of [
    'https://evil/convite/A',
    '//evil/convite/A',
    '/comunidades/c/sessoes/s',
    '/cadastro/atleta/token',
    '/convite/%ZZ',
  ])
    assert.equal(parseSharedEntryTarget(path), null);
  assert.equal(
    manualEntryReturnTo('/convite/A?pelada=s#lista'),
    '/convite/A?pelada=s&modoEntrada=manual#lista',
  );
});
test('envio automático exige intenção correspondente, conta pronta e ausência de participação', () => {
  const target = { kind: 'pelada', communityId: 'c', sessionId: 's' } as const;
  const args = {
    target,
    signupIntent: target,
    suppressAutoRequest: false,
    authReady: true,
    myStatus: null,
  };
  assert.equal(shouldAutoRequest(args), true);
  for (const changes of [
    { signupIntent: null },
    { signupIntent: { ...target, sessionId: 'other' } },
    { signupIntent: { kind: 'athlete', invitationId: 'i' } },
    { suppressAutoRequest: true },
    { authReady: false },
    { myStatus: 'pending' },
    { myStatus: 'active' },
    { myStatus: 'future' },
  ])
    assert.equal(shouldAutoRequest({ ...args, ...changes }), false);
  assert.equal(
    shouldAutoRequest({
      ...args,
      target: { kind: 'community', code: 'A', sessionId: 's' },
      signupIntent: { kind: 'community', code: 'A', sessionId: 'other' },
    }),
    false,
  );
});
