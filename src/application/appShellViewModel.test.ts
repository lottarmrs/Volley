import test from 'node:test';
import assert from 'node:assert/strict';
import { getAccountDisplay } from './appShellViewModel';

test('getAccountDisplay prefers profile name, then email, then fallback', () => {
  assert.deepEqual(
    getAccountDisplay({
      profileName: 'Matheus Silva',
      email: 'matheus@example.com',
      fallbackName: 'Administrador',
      fallbackInitials: 'AD',
    }),
    { name: 'Matheus Silva', initials: 'MA' },
  );
  assert.deepEqual(
    getAccountDisplay({
      email: 'panelinha@example.com',
      fallbackName: 'Administrador',
      fallbackInitials: 'AD',
    }),
    { name: 'panelinha', initials: 'PA' },
  );
  assert.deepEqual(
    getAccountDisplay({
      fallbackName: 'Panelinha',
      fallbackInitials: 'PL',
    }),
    { name: 'Panelinha', initials: 'PL' },
  );
});
