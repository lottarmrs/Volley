import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAccountSyncViewContract } from './accountSyncViewContract';
import type { AccountSyncViewContractInput } from './accountSyncViewContract';

function asyncSpy() {
  const calls: unknown[][] = [];
  const fn = (...a: unknown[]) => {
    calls.push(a);
    return Promise.resolve();
  };
  return { fn, calls };
}

type AsyncSpy = ReturnType<typeof asyncSpy>;

function makeInput(
  overrides: Partial<AccountSyncViewContractInput> = {},
): AccountSyncViewContractInput {
  return {
    user: { id: 'u1', email: 'a@b.com' },
    profile: null,
    loading: false,
    isSupabaseConfigured: true,
    isOnline: true,
    lastRefreshedAt: null,
    refreshing: false,
    onRefreshCloudData: () => Promise.resolve(),
    onSignOut: () => Promise.resolve(),
    onLinkGoogleIdentity: () => Promise.resolve(),
    ...overrides,
  };
}

test('buildModel projeta os campos de estado online', () => {
  const c = buildAccountSyncViewContract(
    makeInput({
      user: { id: 'u2', email: 'c@d.com' },
      loading: true,
      isSupabaseConfigured: false,
      isOnline: false,
      lastRefreshedAt: '2026-01-01T00:00:00.000Z',
      refreshing: true,
    }),
  );
  assert.deepEqual(c.model.user, { id: 'u2', email: 'c@d.com' });
  assert.equal(c.model.loading, true);
  assert.equal(c.model.isSupabaseConfigured, false);
  assert.equal(c.model.isOnline, false);
  assert.equal(c.model.lastRefreshedAt, '2026-01-01T00:00:00.000Z');
  assert.equal(c.model.refreshing, true);
});

test('buildModel deixa campos opcionais undefined quando omitidos', () => {
  const c = buildAccountSyncViewContract(makeInput());
  assert.equal(c.model.googleEnabled, undefined);
});

test('refresh chama onRefreshCloudData', async () => {
  const onRefreshCloudData = asyncSpy() as unknown as AsyncSpy;
  const c = buildAccountSyncViewContract(
    makeInput({ onRefreshCloudData: onRefreshCloudData.fn as never }),
  );
  await c.dispatch({ kind: 'refresh' });
  assert.equal(onRefreshCloudData.calls.length, 1);
});

test('signOut chama onSignOut', async () => {
  const onSignOut = asyncSpy() as unknown as AsyncSpy;
  const c = buildAccountSyncViewContract(makeInput({ onSignOut: onSignOut.fn as never }));
  await c.dispatch({ kind: 'signOut' });
  assert.equal(onSignOut.calls.length, 1);
});

test('linkGoogleIdentity chama onLinkGoogleIdentity', async () => {
  const onLinkGoogleIdentity = asyncSpy() as unknown as AsyncSpy;
  const c = buildAccountSyncViewContract(
    makeInput({ onLinkGoogleIdentity: onLinkGoogleIdentity.fn as never }),
  );
  await c.dispatch({ kind: 'linkGoogleIdentity' });
  assert.equal(onLinkGoogleIdentity.calls.length, 1);
});

test('cada intent chama apenas o seu callback (mutual exclusion)', async () => {
  const onRefreshCloudData = asyncSpy() as unknown as AsyncSpy;
  const onSignOut = asyncSpy() as unknown as AsyncSpy;
  const c = buildAccountSyncViewContract(
    makeInput({
      onRefreshCloudData: onRefreshCloudData.fn as never,
      onSignOut: onSignOut.fn as never,
    }),
  );
  await c.dispatch({ kind: 'refresh' });
  assert.equal(onRefreshCloudData.calls.length, 1);
  assert.equal(onSignOut.calls.length, 0);

  await c.dispatch({ kind: 'signOut' });
  assert.equal(onRefreshCloudData.calls.length, 1);
  assert.equal(onSignOut.calls.length, 1);
});
