import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { API_URL, chaveLocal } from './atores';

const local = new URL(API_URL);
if (!['localhost', '127.0.0.1'].includes(local.hostname) || local.port !== '59321') {
  throw new Error('O aplicativo de convites exige a API da stack local na porta 59321.');
}
const child = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', '--host', '0.0.0.0', '--port', '3300', '--strictPort'],
  {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    stdio: 'inherit',
    env: {
      ...process.env,
      DISABLE_HMR: 'true',
      VITE_SUPABASE_URL: API_URL,
      VITE_SUPABASE_PUBLISHABLE_KEY: chaveLocal('PUBLISHABLE_KEY'),
      VITE_TURNSTILE_SITE_KEY: '',
    },
  },
);
process.on('SIGINT', () => child.kill('SIGINT'));
process.on('SIGTERM', () => child.kill('SIGTERM'));
child.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
