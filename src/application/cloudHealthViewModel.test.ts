import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCloudHealthViewModel } from './cloudHealthViewModel';

test('cloud health reports offline when Supabase is not configured', () => {
  const health = buildCloudHealthViewModel({
    isSupabaseConfigured: false,
    hasUser: false,
    isOnline: true,
  });

  assert.equal(health.level, 'offline');
  assert.equal(health.title, 'Nuvem indisponível');
});

test('cloud health asks for login when user is missing', () => {
  const health = buildCloudHealthViewModel({
    isSupabaseConfigured: true,
    hasUser: false,
    isOnline: true,
  });

  assert.equal(health.level, 'attention');
  assert.equal(health.title, 'Login necessário');
});

test('cloud health reports offline when browser has no connection', () => {
  const health = buildCloudHealthViewModel({
    isSupabaseConfigured: true,
    hasUser: true,
    isOnline: false,
  });

  assert.equal(health.level, 'offline');
  assert.equal(health.title, 'Sem conexão');
  assert.equal(health.detail, 'Sem conexão · alterações exigem internet');
});

test('cloud health reports operational when configured, signed in, and online', () => {
  const health = buildCloudHealthViewModel({
    isSupabaseConfigured: true,
    hasUser: true,
    isOnline: true,
  });

  assert.equal(health.level, 'operational');
  assert.equal(health.title, 'Nuvem em Tempo Real');
  assert.equal(health.detail, 'Conectado · dados sincronizados automaticamente');
});
