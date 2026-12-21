import { useCallback, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Community, CommunityRules } from '../types';
import {
  createDefaultLocalCommunityRules,
  selectVisibleCommunityRules,
} from '../application/localCommunityRulesUseCases';
import { fetchMyCommunities, fetchRules } from '../application/communityDataQueries';
import { queryKeys } from '../application/queryKeys';
import { communityRulesCloudService } from '../infra/supabase/communityRulesCloudService';
import { useOnlineAccount, useOnlineList } from './useOnlineList';

export function createDefaultCommunityRules(community: Community): CommunityRules {
  return createDefaultLocalCommunityRules({ community, now: new Date().toISOString() });
}

export function useCommunityRules() {
  const { online, userId } = useOnlineAccount();
  const queryClient = useQueryClient();
  const remote = useOnlineList<CommunityRules>({
    enabled: online,
    queryKey: queryKeys.regras(userId ?? ''),
    fetch: async () =>
      fetchRules(
        await queryClient.ensureQueryData<Community[]>({
          queryKey: queryKeys.comunidades(userId ?? ''),
          queryFn: fetchMyCommunities,
        }),
      ),
  });
  const rules = remote.data;

  const getRules = useCallback(
    (community: Community) => {
      return (
        rules.find((rule) => rule.communityId === community.id) ||
        createDefaultCommunityRules(community)
      );
    },
    [rules],
  );

  const { write } = remote;
  const saveRules = useCallback(
    (next: CommunityRules, allowed = true) => {
      if (!allowed) throw new Error('PERMISSION_DENIED');
      if (!online || !userId) return;
      const community = (
        queryClient.getQueryData<Community[]>(queryKeys.comunidades(userId)) ?? []
      ).find((item) => item.id === next.communityId);
      if (!community?.cloudId) return;
      const saved = { ...next, updatedAt: new Date().toISOString() };
      void write(
        (list) =>
          list.some((rule) => rule.communityId === saved.communityId)
            ? list.map((rule) => (rule.communityId === saved.communityId ? saved : rule))
            : [...list, saved],
        () =>
          communityRulesCloudService.upsert(
            saved,
            community.cloudOwnerId ?? userId,
            community.cloudId!,
          ),
      );
    },
    [online, queryClient, userId, write],
  );

  const removeRules = useCallback((_communityId: string) => {}, []);

  return useMemo(
    () => ({
      rules: selectVisibleCommunityRules(rules),
      rawRules: rules,
      online,
      status: remote.status,
      refresh: remote.refresh,
      getRules,
      saveRules,
      removeRules,
    }),
    [rules, online, remote.status, remote.refresh, getRules, saveRules, removeRules],
  );
}
