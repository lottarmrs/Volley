import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addLocalPresenceGuest,
  applyLocalPresenceStatus,
  clearLocalPresence,
  reuseLastLocalPresence,
  selectFrequentLocalPresencePlayers,
  selectLocalPresence,
  selectPresentLocalPresencePlayers,
} from '../application/localCommunityPresenceUseCases';
import { assemblePresenceRecords, fetchMyPresence } from '../application/presenceDataQueries';
import { savePresenceOnline } from '../application/presenceWrites';
import { queryKeys } from '../application/queryKeys';
import { formatLocalDateInput } from '../logic/date';
import { STORAGE_KEYS, loadFromStorage, saveToStorage } from '../storage/localStorageRepository';
import type { Community, CommunityPresence, CommunityPresenceStatus, Player } from '../types';

export interface UseCommunityPresenceOptions {
  online?: boolean;
  userId?: string | null;
  communities?: Community[];
  onError?: (message: string) => void;
}

const EMPTY_COMMUNITIES: Community[] = [];
const EMPTY_PRESENCE: CommunityPresence[] = [];

function today() {
  return formatLocalDateInput();
}

function normalizeRecordCloudId(
  nextRecord: CommunityPresence,
  existing: CommunityPresence | null,
): CommunityPresence {
  if (existing?.cloudId) return { ...nextRecord, cloudId: existing.cloudId };
  const { cloudId: _cloudId, ...rest } = nextRecord;
  return rest;
}

export function useCommunityPresence(options: UseCommunityPresenceOptions = {}) {
  const userId = options.userId ?? null;
  const isOnline = Boolean(options.online && userId);
  const communities = options.communities ?? EMPTY_COMMUNITIES;
  const onError = options.onError;

  const queryClient = useQueryClient();
  const communitiesRef = useRef(communities);
  const onErrorRef = useRef(onError);
  const mutationVersionRef = useRef(0);
  const activeUserIdRef = useRef<string | null>(userId);
  const inFlightCountRef = useRef(0);
  const confirmedBaselineRef = useRef<CommunityPresence[] | undefined>(undefined);
  const hadSuccessInWaveRef = useRef(false);
  useEffect(() => {
    communitiesRef.current = communities;
  }, [communities]);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);
  useEffect(() => {
    activeUserIdRef.current = userId;
    mutationVersionRef.current += 1;
    inFlightCountRef.current = 0;
    confirmedBaselineRef.current = undefined;
    hadSuccessInWaveRef.current = false;
  }, [userId]);

  const [localRecords, setLocalRecords] = useState<CommunityPresence[]>(() =>
    loadFromStorage<CommunityPresence[]>(STORAGE_KEYS.communityPresence, []),
  );

  useEffect(() => {
    if (!isOnline) saveToStorage(STORAGE_KEYS.communityPresence, localRecords);
  }, [isOnline, localRecords]);

  const query = useQuery({
    queryKey: queryKeys.presenca(userId ?? ''),
    queryFn: () => fetchMyPresence(communitiesRef.current),
    enabled: isOnline,
  });

  const clearedForUserRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isOnline || !userId || !query.isSuccess) return;
    if (clearedForUserRef.current === userId) return;
    clearedForUserRef.current = userId;
    localStorage.removeItem(STORAGE_KEYS.communityPresence);
  }, [isOnline, query.isSuccess, userId]);

  const remoteRecords = useMemo(() => {
    if (!isOnline || !query.data) return EMPTY_PRESENCE;
    return assemblePresenceRecords({ records: query.data, communities });
  }, [communities, isOnline, query.data]);

  const presenceRecords = isOnline ? remoteRecords : localRecords;
  const presenceRecordsRef = useRef(presenceRecords);
  useEffect(() => {
    presenceRecordsRef.current = presenceRecords;
  }, [presenceRecords]);

  const refresh = useCallback(async () => {
    if (isOnline && userId) {
      await queryClient.invalidateQueries({ queryKey: queryKeys.presenca(userId) });
    }
  }, [isOnline, queryClient, userId]);

  const applyMutation = useCallback(
    (
      communityId: string,
      compute: (records: CommunityPresence[], date: string, now: string) => CommunityPresence[],
    ) => {
      const date = today();
      const now = new Date().toISOString();
      if (!isOnline || !userId) {
        setLocalRecords((prev) => compute(prev, date, now));
        return;
      }
      const current = presenceRecordsRef.current;
      const existing = selectLocalPresence(current, communityId, date);
      const nextRecords = compute(current, date, now);
      if (nextRecords === current) return;
      const nextRecord = selectLocalPresence(nextRecords, communityId, date);
      if (!nextRecord) return;
      const waveVersion = mutationVersionRef.current;
      if (inFlightCountRef.current === 0) {
        confirmedBaselineRef.current =
          queryClient.getQueryData<CommunityPresence[]>(queryKeys.presenca(userId)) ?? [];
        hadSuccessInWaveRef.current = false;
      }
      inFlightCountRef.current += 1;
      presenceRecordsRef.current = nextRecords;
      queryClient.setQueryData(queryKeys.presenca(userId), nextRecords);
      void savePresenceOnline({
        ownerId: userId,
        record: normalizeRecordCloudId(nextRecord, existing),
        communities: communitiesRef.current,
      }).then((result) => {
        const sameUser =
          activeUserIdRef.current === userId && mutationVersionRef.current === waveVersion;
        if (!sameUser) return;
        inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
        if (result.ok) {
          hadSuccessInWaveRef.current = true;
          void queryClient.invalidateQueries({ queryKey: queryKeys.presenca(userId) });
          return;
        }
        onErrorRef.current?.(result.error.message);
        if (
          inFlightCountRef.current === 0 &&
          !hadSuccessInWaveRef.current &&
          confirmedBaselineRef.current !== undefined
        ) {
          const baseline = confirmedBaselineRef.current;
          confirmedBaselineRef.current = undefined;
          queryClient.setQueryData(queryKeys.presenca(userId), baseline);
          presenceRecordsRef.current = assemblePresenceRecords({
            records: baseline,
            communities: communitiesRef.current,
          });
        } else {
          void queryClient.invalidateQueries({ queryKey: queryKeys.presenca(userId) });
        }
      });
    },
    [isOnline, queryClient, userId],
  );

  const getPresence = useCallback(
    (communityId: string) => {
      return selectLocalPresence(presenceRecords, communityId, today());
    },
    [presenceRecords],
  );

  const setPresenceStatus = useCallback(
    (communityId: string, playerId: string, status: CommunityPresenceStatus) => {
      applyMutation(communityId, (records, date, now) =>
        applyLocalPresenceStatus({ records, communityId, playerId, status, date, now }),
      );
    },
    [applyMutation],
  );

  const clearPresence = useCallback(
    (communityId: string) => {
      applyMutation(communityId, (records, date, now) =>
        clearLocalPresence({ records, communityId, date, now }),
      );
    },
    [applyMutation],
  );

  const selectFrequentPlayers = useCallback(
    (communityId: string, players: Player[]) => {
      applyMutation(communityId, (records, date, now) =>
        selectFrequentLocalPresencePlayers({ records, communityId, players, date, now }),
      );
    },
    [applyMutation],
  );

  const useLastPresence = useCallback(
    (communityId: string) => {
      applyMutation(communityId, (records, date, now) =>
        reuseLastLocalPresence({ records, communityId, date, now }),
      );
    },
    [applyMutation],
  );

  const addGuest = useCallback(
    (communityId: string, temporaryName: string) => {
      applyMutation(communityId, (records, date, now) =>
        addLocalPresenceGuest({ records, communityId, temporaryName, date, now }),
      );
    },
    [applyMutation],
  );

  const getPresentPlayers = useCallback(
    (communityId: string, players: Player[]) => {
      return selectPresentLocalPresencePlayers({
        records: presenceRecords,
        communityId,
        date: today(),
        players,
      });
    },
    [presenceRecords],
  );

  return useMemo(
    () => ({
      online: isOnline,
      loading: isOnline && query.isLoading,
      refresh,
      presenceRecords,
      setPresenceRecords: setLocalRecords,
      getPresence,
      setPresenceStatus,
      clearPresence,
      selectFrequentPlayers,
      useLastPresence,
      addGuest,
      getPresentPlayers,
    }),
    [
      isOnline,
      query.isLoading,
      refresh,
      presenceRecords,
      getPresence,
      setPresenceStatus,
      clearPresence,
      selectFrequentPlayers,
      useLastPresence,
      addGuest,
      getPresentPlayers,
    ],
  );
}
