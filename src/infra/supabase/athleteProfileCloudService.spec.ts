import { it, expect, vi } from 'vitest';
import { athleteProfileCloudService } from './athleteProfileCloudService';
const getUser = vi.hoisted(() => vi.fn());
const linked = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabaseClient', () => ({
  isSupabaseConfigured: true,
  supabase: { auth: { getUser }, rpc: vi.fn() },
}));
vi.mock('./playerCloudService', () => ({ playerCloudService: { fetchLinkedToUser: linked } }));
it('infra resolve identidade na sessão sem receber id externo', async () => {
  getUser.mockResolvedValue({ data: { user: { id: 'me' } }, error: null });
  linked.mockResolvedValue({ id: 'same', nome: 'Bia' });
  expect(await athleteProfileCloudService.readOwn()).toEqual({ id: 'same', nome: 'Bia' });
  expect(linked).toHaveBeenCalledWith('me');
  getUser.mockResolvedValue({ data: { user: null }, error: null });
  await expect(athleteProfileCloudService.readOwn()).rejects.toThrow('Não autenticado');
});
