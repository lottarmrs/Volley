import type { Community, CommunityPresence } from '@shared/types';
import { operationalCloudService } from '@infra/supabase/operationalCloudService';
import { appOk, offlineError, productError, type AppResult } from './appResult';
import { OFFLINE_MESSAGE, toOnlineError } from './onlineErrors';

export interface PresenceWriteGateway {
  bulkUpsertPresence(locals: CommunityPresence[], ownerId: string): Promise<CommunityPresence[]>;
  bulkSoftDelete(table: 'community_presence', cloudIds: string[]): Promise<void>;
}

export interface PresenceWriteDeps {
  gateway?: PresenceWriteGateway;
  isOnline?: () => boolean;
}

const defaultIsOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;
const norm = (value: string) => value.toLowerCase();

function checkOnline(deps?: PresenceWriteDeps): boolean {
  return (deps?.isOnline ?? defaultIsOnline)();
}

function resolveCommunityCloudId(
  communities: ReadonlyArray<Community>,
  communityId: string,
): string | null {
  const key = norm(communityId);
  const community = communities.find(
    (item) => norm(item.id) === key || (item.cloudId ? norm(item.cloudId) === key : false),
  );
  return community?.cloudId?.trim() || null;
}

export async function savePresenceOnline(
  input: { ownerId: string; record: CommunityPresence; communities: Community[] },
  deps?: PresenceWriteDeps,
): Promise<AppResult<CommunityPresence>> {
  if (!checkOnline(deps)) {
    return offlineError(OFFLINE_MESSAGE);
  }
  const communityCloudId = resolveCommunityCloudId(input.communities, input.record.communityId);
  if (!communityCloudId) {
    return productError(
      'cloud_unavailable',
      'A comunidade precisa estar na nuvem antes de salvar a presença.',
    );
  }
  const gateway = deps?.gateway ?? operationalCloudService;
  try {
    const [saved] = await gateway.bulkUpsertPresence(
      [{ ...input.record, communityId: communityCloudId }],
      input.ownerId,
    );
    if (!saved) {
      return productError('cloud_unavailable', 'Não foi possível salvar a presença na nuvem.');
    }
    return appOk({ ...saved, communityId: input.record.communityId, syncStatus: 'synced' });
  } catch (error) {
    return { ok: false, error: toOnlineError(error) };
  }
}

export async function deletePresenceOnline(
  cloudId: string,
  deps?: PresenceWriteDeps,
): Promise<AppResult<void>> {
  if (!checkOnline(deps)) {
    return offlineError(OFFLINE_MESSAGE);
  }
  const gateway = deps?.gateway ?? operationalCloudService;
  try {
    await gateway.bulkSoftDelete('community_presence', [cloudId]);
    return appOk(undefined);
  } catch (error) {
    return { ok: false, error: toOnlineError(error) };
  }
}
