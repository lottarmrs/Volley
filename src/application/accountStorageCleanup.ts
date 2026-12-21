import { STORAGE_KEYS, removeFromStorage } from '@storage/localStorageRepository';

const ONLINE_KEYS = [
  STORAGE_KEYS.communities,
  STORAGE_KEYS.players,
  STORAGE_KEYS.communityRules,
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
];

export const LEGACY_SCORE_QUEUE_PREFIX = 'volley.placar.';

export function clearAccountEntitiesFromStorage(
  userId: string | null,
  remove: (key: string) => void = removeFromStorage,
  storage: Pick<Storage, 'length' | 'key'> | null = typeof localStorage !== 'undefined'
    ? localStorage
    : null,
): boolean {
  if (!userId) return false;
  const targets = new Set<string>([...ONLINE_KEYS, `${LEGACY_SCORE_QUEUE_PREFIX}${userId}`]);
  if (storage) {
    try {
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key?.startsWith(LEGACY_SCORE_QUEUE_PREFIX)) targets.add(key);
      }
    } catch {
      void 0;
    }
  }
  for (const key of targets) remove(key);
  return true;
}
