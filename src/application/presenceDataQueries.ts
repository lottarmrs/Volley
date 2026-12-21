import type { Community, CommunityPresence } from '@shared/types';
import { fetchOnlineRows, mapDbToPresence } from '@infra/supabase/operationalCloudService';

export interface PresenceReadGateway {
  fetchPresenceRows(): Promise<Record<string, unknown>[]>;
}

const defaultGateway: PresenceReadGateway = {
  fetchPresenceRows: () => fetchOnlineRows('community_presence'),
};

const norm = (value: unknown) => (typeof value === 'string' ? value.toLowerCase() : '');

function buildCommunityAppIdMap(communities: ReadonlyArray<Community>): Map<string, string> {
  const map = new Map<string, string>();
  for (const community of communities) {
    if (community.cloudId) map.set(norm(community.cloudId), community.id);
    map.set(norm(community.id), community.id);
  }
  return map;
}

export function assemblePresenceRecords(input: {
  records: CommunityPresence[];
  communities: Community[];
}): CommunityPresence[] {
  const communityAppIds = buildCommunityAppIdMap(input.communities);
  return input.records
    .filter((record) => !record.deletedAt)
    .map((record) => ({
      ...record,
      communityId: communityAppIds.get(norm(record.communityId)) ?? record.communityId,
    }));
}

export async function fetchMyPresence(
  communities: Community[],
  gateway: PresenceReadGateway = defaultGateway,
): Promise<CommunityPresence[]> {
  const rows = await gateway.fetchPresenceRows();
  return assemblePresenceRecords({
    records: rows.map(mapDbToPresence),
    communities,
  });
}
