import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createChampionship as buildChampionship,
  type CreateChampionshipInput,
  type PlayoffAssignment,
} from '../application/championshipUseCases';
import { appOk, productError, type AppResult } from '../application/appResult';
import { generateRoundDates } from '../logic/championship';
import { generateUUID } from '../logic/uuid';
import {
  acceptChampionshipRequest,
  approveChampionshipRequest,
  createChampionshipRequest as buildChampionshipRequest,
  isRequestOpen,
  rejectChampionshipRequest,
} from '../application/championshipGovernanceUseCases';
import {
  assembleChampionshipBundle,
  emptyChampionshipBundle,
  fetchMyChampionships,
} from '../application/championshipDataQueries';
import {
  createChampionshipOnline as writeCreateChampionshipOnline,
  createRequestOnline as writeCreateRequestOnline,
  decideRequestOnline as writeDecideRequestOnline,
  deleteChampionshipOnline as writeDeleteChampionshipOnline,
  rescheduleRoundOnline as writeRescheduleRoundOnline,
  respondRequestOnline as writeRespondRequestOnline,
  setPlayoffTeamsOnline as writeSetPlayoffTeamsOnline,
  setRoundSkippedOnline as writeSetRoundSkippedOnline,
  setTeamCourtPositionsOnline as writeSetTeamCourtPositionsOnline,
} from '../application/championshipWrites';
import { toOnlineError } from '../application/onlineErrors';
import { queryKeys } from '../application/queryKeys';
import { STORAGE_KEYS, loadFromStorage, saveToStorage } from '../storage/localStorageRepository';
import type {
  Championship,
  ChampionshipRequest,
  ChampionshipRound,
  ChampionshipTeam,
  Community,
  Player,
} from '../types';

export interface UseChampionshipsOptions {
  online?: boolean;
  userId?: string | null;
  communities?: Community[];
  players?: Player[];
}

export interface CreatedChampionshipAggregate {
  championship: Championship;
  teams: ChampionshipTeam[];
  rounds: ChampionshipRound[];
}

type ChampionshipEntity = Championship | ChampionshipTeam | ChampionshipRound;

const EMPTY_COMMUNITIES: Community[] = [];
const EMPTY_PLAYERS: Player[] = [];
const norm = (value: string) => value.toLowerCase();

function deleteOrTombstone<T extends ChampionshipEntity>(item: T, now: string): T | null {
  if (!item.cloudId) return null;
  return {
    ...item,
    deletedAt: now,
    syncStatus: 'pending',
    updatedAt: now,
  } as T;
}

export function useChampionships(options: UseChampionshipsOptions = {}) {
  const userId = options.userId ?? null;
  const isOnline = Boolean(options.online && userId);
  const communities = options.communities ?? EMPTY_COMMUNITIES;
  const players = options.players ?? EMPTY_PLAYERS;

  const queryClient = useQueryClient();
  const communitiesRef = useRef(communities);
  const playersRef = useRef(players);
  useEffect(() => {
    communitiesRef.current = communities;
    playersRef.current = players;
  }, [communities, players]);

  const [localChampionships, setLocalChampionships] = useState<Championship[]>(() =>
    loadFromStorage(STORAGE_KEYS.championships, []),
  );
  const [localChampionshipTeams, setLocalChampionshipTeams] = useState<ChampionshipTeam[]>(() =>
    loadFromStorage(STORAGE_KEYS.championshipTeams, []),
  );
  const [localChampionshipRounds, setLocalChampionshipRounds] = useState<ChampionshipRound[]>(() =>
    loadFromStorage(STORAGE_KEYS.championshipRounds, []),
  );
  const [localChampionshipRequests, setLocalChampionshipRequests] = useState<ChampionshipRequest[]>(
    () => loadFromStorage(STORAGE_KEYS.championshipRequests, []),
  );

  useEffect(() => {
    if (!isOnline) saveToStorage(STORAGE_KEYS.championships, localChampionships);
  }, [isOnline, localChampionships]);
  useEffect(() => {
    if (!isOnline) saveToStorage(STORAGE_KEYS.championshipTeams, localChampionshipTeams);
  }, [isOnline, localChampionshipTeams]);
  useEffect(() => {
    if (!isOnline) saveToStorage(STORAGE_KEYS.championshipRounds, localChampionshipRounds);
  }, [isOnline, localChampionshipRounds]);
  useEffect(() => {
    if (!isOnline) saveToStorage(STORAGE_KEYS.championshipRequests, localChampionshipRequests);
  }, [isOnline, localChampionshipRequests]);

  const query = useQuery({
    queryKey: queryKeys.ligas(userId ?? ''),
    queryFn: () =>
      fetchMyChampionships({
        communities: communitiesRef.current,
        players: playersRef.current,
      }),
    enabled: isOnline,
  });

  const clearedForUserRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isOnline || !userId || !query.isSuccess) return;
    if (clearedForUserRef.current === userId) return;
    clearedForUserRef.current = userId;
    localStorage.removeItem(STORAGE_KEYS.championships);
    localStorage.removeItem(STORAGE_KEYS.championshipTeams);
    localStorage.removeItem(STORAGE_KEYS.championshipRounds);
    localStorage.removeItem(STORAGE_KEYS.championshipRequests);
  }, [isOnline, query.isSuccess, userId]);

  const remoteBundle = useMemo(() => {
    if (!isOnline || !query.data) return emptyChampionshipBundle();
    return assembleChampionshipBundle({
      championships: query.data.championships,
      teams: query.data.teams,
      rounds: query.data.rounds,
      requests: query.data.requests,
      communities,
      players,
    });
  }, [communities, isOnline, players, query.data]);

  const rawChampionships = isOnline ? remoteBundle.championships : localChampionships;
  const rawChampionshipTeams = isOnline ? remoteBundle.teams : localChampionshipTeams;
  const rawChampionshipRounds = isOnline ? remoteBundle.rounds : localChampionshipRounds;
  const championshipRequests = isOnline ? remoteBundle.requests : localChampionshipRequests;

  const invalidate = useCallback(async () => {
    if (!userId) return;
    await queryClient.invalidateQueries({ queryKey: queryKeys.ligas(userId) });
  }, [queryClient, userId]);

  const refresh = useCallback(async () => {
    if (!isOnline) return;
    await invalidate();
  }, [invalidate, isOnline]);

  const createLocal = useCallback(
    (input: CreateChampionshipInput, teamCaptains?: Record<string, string | undefined>) => {
      const result = buildChampionship(input);
      if (!result.ok) return result;

      const now = new Date().toISOString();
      const championshipId = generateUUID();
      const championship: Championship = {
        id: championshipId,
        ...result.value.championship,
        syncStatus: 'local',
        createdAt: now,
        updatedAt: now,
      };
      const teams: ChampionshipTeam[] = result.value.teams.map((team) => ({
        ...team,
        championshipId,
        ...(teamCaptains?.[team.id] ? { captainPlayerId: teamCaptains[team.id] } : {}),
        syncStatus: 'local',
        updatedAt: now,
      }));
      const rounds: ChampionshipRound[] = result.value.rounds.map((round) => ({
        id: generateUUID(),
        championshipId,
        ...round,
        syncStatus: 'local',
        updatedAt: now,
      }));

      setLocalChampionships((current) => [...current, championship]);
      setLocalChampionshipTeams((current) => [...current, ...teams]);
      setLocalChampionshipRounds((current) => [...current, ...rounds]);

      return appOk<CreatedChampionshipAggregate>({ championship, teams, rounds });
    },
    [],
  );

  const create = useCallback((input: CreateChampionshipInput) => createLocal(input), [createLocal]);

  const createOnline = useCallback(
    async (
      input: CreateChampionshipInput,
      teamCaptains?: Record<string, string | undefined>,
    ): Promise<AppResult<CreatedChampionshipAggregate>> => {
      if (!isOnline || !userId) return createLocal(input, teamCaptains);
      const result = await writeCreateChampionshipOnline({
        ownerId: userId,
        championshipInput: input,
        teamCaptains,
        communities,
        players,
      });
      if (!result.ok) return result;
      await invalidate();
      return result;
    },
    [communities, createLocal, invalidate, isOnline, players, userId],
  );

  const markRoundMaterialized = useCallback(
    (roundId: string, sessionId: string, syncStatus: 'pending' | 'synced' = 'pending') => {
      if (isOnline) {
        void invalidate();
        return;
      }
      const now = new Date().toISOString();
      setLocalChampionshipRounds((current) =>
        current.map((round) =>
          round.id === roundId ? { ...round, sessionId, syncStatus, updatedAt: now } : round,
        ),
      );
    },
    [invalidate, isOnline],
  );

  const deleteLocalChampionship = useCallback((championshipId: string) => {
    const now = new Date().toISOString();
    setLocalChampionships((current) =>
      current.flatMap((item) => {
        if (item.id !== championshipId) return [item];
        const deleted = deleteOrTombstone(item, now);
        return deleted ? [deleted] : [];
      }),
    );
    setLocalChampionshipTeams((current) =>
      current.flatMap((item) => {
        if (item.championshipId !== championshipId) return [item];
        const deleted = deleteOrTombstone(item, now);
        return deleted ? [deleted] : [];
      }),
    );
    setLocalChampionshipRounds((current) =>
      current.flatMap((item) => {
        if (item.championshipId !== championshipId) return [item];
        const deleted = deleteOrTombstone(item, now);
        return deleted ? [deleted] : [];
      }),
    );
  }, []);

  const deleteChampionshipOnline = useCallback(
    async (championshipId: string): Promise<AppResult<void>> => {
      if (!isOnline) {
        deleteLocalChampionship(championshipId);
        return appOk(undefined);
      }
      const championship = rawChampionships.find((item) => item.id === championshipId);
      if (!championship) return productError('not_found', 'Liga não encontrada.');
      if (!championship.cloudId) {
        return productError('cloud_unavailable', 'A liga ainda não está salva na nuvem.');
      }
      const result = await writeDeleteChampionshipOnline(championship.cloudId);
      if (!result.ok) return result;
      await invalidate();
      return result;
    },
    [deleteLocalChampionship, invalidate, isOnline, rawChampionships],
  );

  const deleteChampionship = useCallback(
    (championshipId: string) => {
      if (isOnline) {
        void deleteChampionshipOnline(championshipId);
        return;
      }
      deleteLocalChampionship(championshipId);
    },
    [deleteChampionshipOnline, deleteLocalChampionship, isOnline],
  );

  const deleteForCommunity = useCallback(
    (communityId: string) => {
      const championshipIds = new Set(
        rawChampionships
          .filter((championship) => championship.communityId === communityId)
          .map((championship) => championship.id),
      );
      for (const championshipId of championshipIds) deleteChampionship(championshipId);
    },
    [deleteChampionship, rawChampionships],
  );

  const rescheduleRound = useCallback(
    (roundId: string, scheduledDate: string) => {
      const round = localChampionshipRounds.find((item) => item.id === roundId);
      if (!round) return productError('not_found', 'Rodada não encontrada.');
      if (round.sessionId) {
        return productError('invalid_input', 'Uma rodada materializada mantém sua data original.');
      }
      if (!scheduledDate || Number.isNaN(new Date(scheduledDate).getTime())) {
        return productError('invalid_input', 'Informe uma data válida para a rodada.');
      }
      const now = new Date().toISOString();
      setLocalChampionshipRounds((current) =>
        current.map((item) =>
          item.id === roundId
            ? { ...item, scheduledDate, syncStatus: 'pending', updatedAt: now }
            : item,
        ),
      );
      return appOk(undefined);
    },
    [localChampionshipRounds],
  );

  const rescheduleRoundOnline = useCallback(
    async (roundId: string, scheduledDate: string): Promise<AppResult<void>> => {
      if (!isOnline) return rescheduleRound(roundId, scheduledDate);
      const round = rawChampionshipRounds.find((item) => item.id === roundId);
      if (!round) return productError('not_found', 'Rodada não encontrada.');
      if (round.sessionId) {
        return productError('invalid_input', 'Uma rodada materializada mantém sua data original.');
      }
      if (!round.cloudId) {
        return productError('cloud_unavailable', 'A rodada ainda não está salva na nuvem.');
      }
      const result = await writeRescheduleRoundOnline(round.cloudId, scheduledDate);
      if (!result.ok) return result;
      await invalidate();
      return appOk(undefined);
    },
    [invalidate, isOnline, rawChampionshipRounds, rescheduleRound],
  );

  const createRequest = useCallback((input: Parameters<typeof buildChampionshipRequest>[0]) => {
    const request = buildChampionshipRequest(input);
    setLocalChampionshipRequests((current) => [...current, request]);
    return request;
  }, []);

  const createRequestOnline = useCallback(
    async (input: {
      championshipId: string;
      kind: ChampionshipRequest['kind'];
      requestedByPlayerId: string;
      requestedByTeamId: string;
      roundId?: string;
      proposedDate?: string;
      proposedTeamName?: string;
    }): Promise<AppResult<void>> => {
      if (!isOnline) {
        createRequest(input);
        return appOk(undefined);
      }
      const championship = rawChampionships.find((item) => item.id === input.championshipId);
      if (!championship) return productError('not_found', 'Liga não encontrada.');
      if (!championship.cloudId) {
        return productError('cloud_unavailable', 'A liga ainda não está salva na nuvem.');
      }
      const team = rawChampionshipTeams.find((item) => item.id === input.requestedByTeamId);
      if (!team) return productError('not_found', 'Equipe não encontrada.');
      if (!team.cloudId) {
        return productError('cloud_unavailable', 'A equipe ainda não está salva na nuvem.');
      }
      let roundCloudId: string | undefined;
      if (input.roundId) {
        const round = rawChampionshipRounds.find((item) => item.id === input.roundId);
        if (!round) return productError('not_found', 'Rodada não encontrada.');
        if (!round.cloudId) {
          return productError('cloud_unavailable', 'A rodada ainda não está salva na nuvem.');
        }
        roundCloudId = round.cloudId;
      }
      const result = await writeCreateRequestOnline({
        championshipCloudId: championship.cloudId,
        kind: input.kind,
        requestedByTeamCloudId: team.cloudId,
        roundCloudId,
        proposedDate: input.proposedDate,
        proposedTeamName: input.proposedTeamName,
      });
      if (!result.ok) return result;
      await invalidate();
      return appOk(undefined);
    },
    [
      createRequest,
      invalidate,
      isOnline,
      rawChampionshipRounds,
      rawChampionshipTeams,
      rawChampionships,
    ],
  );

  const resolveRequest = useCallback(
    (requestId: string, transition: (request: ChampionshipRequest) => ChampionshipRequest) => {
      const request = localChampionshipRequests.find((item) => item.id === requestId);
      if (!request) return productError('not_found', 'Solicitação não encontrada.');
      if (!isRequestOpen(request)) {
        return productError('conflict', 'Esta solicitação já foi encerrada.');
      }
      const next = transition(request);
      setLocalChampionshipRequests((current) =>
        current.map((item) => (item.id === requestId ? next : item)),
      );
      return appOk(next);
    },
    [localChampionshipRequests],
  );

  const respondRequestOnline = useCallback(
    async (
      requestId: string,
      action: 'accept' | 'reject',
      captainId: string,
    ): Promise<AppResult<void>> => {
      if (!isOnline) {
        const resolved = resolveRequest(requestId, (request) =>
          action === 'accept'
            ? acceptChampionshipRequest(request, captainId)
            : rejectChampionshipRequest(request),
        );
        return resolved.ok ? appOk(undefined) : resolved;
      }
      const result = await writeRespondRequestOnline(requestId, action);
      if (!result.ok) return result;
      await invalidate();
      return appOk(undefined);
    },
    [invalidate, isOnline, resolveRequest],
  );

  const decideRequestOnline = useCallback(
    async (
      requestId: string,
      action: 'approve' | 'reject',
      adminId: string,
    ): Promise<AppResult<void>> => {
      if (!isOnline) {
        const request = localChampionshipRequests.find((item) => item.id === requestId);
        if (!request) return productError('not_found', 'Solicitação não encontrada.');
        if (!isRequestOpen(request)) {
          return productError('conflict', 'Esta solicitação já foi encerrada.');
        }
        if (
          action === 'approve' &&
          request.kind === 'reschedule_round' &&
          request.roundId &&
          request.proposedDate
        ) {
          const rescheduled = rescheduleRound(request.roundId, request.proposedDate);
          if (!rescheduled.ok) return rescheduled;
        }
        const resolved = resolveRequest(requestId, (current) =>
          action === 'approve'
            ? approveChampionshipRequest(current, adminId)
            : rejectChampionshipRequest(current),
        );
        return resolved.ok ? appOk(undefined) : resolved;
      }
      const result = await writeDecideRequestOnline(requestId, action);
      if (!result.ok) return result;
      await invalidate();
      return appOk(undefined);
    },
    [invalidate, isOnline, localChampionshipRequests, rescheduleRound, resolveRequest],
  );

  const setTeamCourtPositions = useCallback(
    async (
      teamId: string,
      courtPositions: NonNullable<ChampionshipTeam['courtPositions']>,
    ): Promise<AppResult<void>> => {
      if (!isOnline) {
        const team = localChampionshipTeams.find((item) => item.id === teamId);
        if (!team) return productError('not_found', 'Equipe não encontrada.');
        const now = new Date().toISOString();
        setLocalChampionshipTeams((current) =>
          current.map((item) =>
            item.id === teamId ? { ...item, courtPositions, updatedAt: now } : item,
          ),
        );
        return appOk(undefined);
      }
      const team = rawChampionshipTeams.find((item) => item.id === teamId);
      if (!team) return productError('not_found', 'Equipe não encontrada.');
      if (!team.cloudId) {
        return productError('cloud_unavailable', 'A equipe ainda não está salva na nuvem.');
      }
      const playerCloudIdMap = new Map<string, string>();
      for (const player of players) {
        const cloudId = player.cloudId?.trim();
        if (cloudId) {
          playerCloudIdMap.set(norm(player.id), cloudId);
          playerCloudIdMap.set(norm(cloudId), cloudId);
        }
      }
      const cloudCourtPositions: NonNullable<ChampionshipTeam['courtPositions']> = {};
      for (const [playerId, slot] of Object.entries(courtPositions)) {
        const cloudId = playerCloudIdMap.get(norm(playerId));
        if (!cloudId) {
          return productError(
            'cloud_unavailable',
            'Nem todos os atletas do time estão sincronizados na nuvem. Atualize a página e tente novamente.',
          );
        }
        cloudCourtPositions[cloudId] = slot;
      }
      const result = await writeSetTeamCourtPositionsOnline(team.cloudId, cloudCourtPositions);
      if (!result.ok) return result;
      await invalidate();
      return appOk(undefined);
    },
    [invalidate, isOnline, localChampionshipTeams, players, rawChampionshipTeams],
  );

  const setRoundSkipped = useCallback(
    (roundId: string, skipped: boolean) => {
      const round = localChampionshipRounds.find((item) => item.id === roundId);
      if (!round) return productError('not_found', 'Rodada não encontrada.');
      if (round.sessionId) {
        return productError('invalid_input', 'Uma rodada materializada não pode ser pulada.');
      }
      const now = new Date().toISOString();
      setLocalChampionshipRounds((current) =>
        current.map((item) =>
          item.id === roundId ? { ...item, skipped, syncStatus: 'pending', updatedAt: now } : item,
        ),
      );
      return appOk(undefined);
    },
    [localChampionshipRounds],
  );

  const setRoundSkippedOnline = useCallback(
    async (roundId: string, skipped: boolean): Promise<AppResult<void>> => {
      if (!isOnline) return setRoundSkipped(roundId, skipped);
      const round = rawChampionshipRounds.find((item) => item.id === roundId);
      if (!round) return productError('not_found', 'Rodada não encontrada.');
      if (round.sessionId) {
        return productError('invalid_input', 'Uma rodada materializada não pode ser pulada.');
      }
      if (!round.cloudId) {
        return productError('cloud_unavailable', 'A rodada ainda não está salva na nuvem.');
      }
      const result = await writeSetRoundSkippedOnline(round.cloudId, skipped);
      if (!result.ok) return result;
      await invalidate();
      return appOk(undefined);
    },
    [invalidate, isOnline, rawChampionshipRounds, setRoundSkipped],
  );

  const setPlayoffTeams = useCallback(
    async (championshipId: string, assignments: PlayoffAssignment[]): Promise<AppResult<void>> => {
      if (!isOnline) {
        const championship = localChampionships.find((item) => item.id === championshipId);
        if (!championship) return productError('not_found', 'Liga não encontrada.');
        const byRoundId = new Map(assignments.map((item) => [item.roundId, item]));
        const now = new Date().toISOString();
        setLocalChampionshipRounds((current) =>
          current.map((round) => {
            const next = byRoundId.get(round.id);
            if (
              !next ||
              round.championshipId !== championshipId ||
              round.sessionId ||
              (round.stage !== 'third_place' && round.stage !== 'final')
            ) {
              return round;
            }
            return {
              ...round,
              teamAId: next.teamAId,
              teamBId: next.teamBId,
              syncStatus: 'pending',
              updatedAt: now,
            };
          }),
        );
        return appOk(undefined);
      }

      const championship = rawChampionships.find((item) => item.id === championshipId);
      if (!championship) return productError('not_found', 'Liga não encontrada.');
      if (!championship.cloudId) {
        return productError('cloud_unavailable', 'A liga ainda não está salva na nuvem.');
      }

      const cloudAssignments: PlayoffAssignment[] = [];
      for (const assignment of assignments) {
        const round = rawChampionshipRounds.find((item) => item.id === assignment.roundId);
        const teamA = rawChampionshipTeams.find((item) => item.id === assignment.teamAId);
        const teamB = rawChampionshipTeams.find((item) => item.id === assignment.teamBId);
        if (!round?.cloudId) {
          return productError(
            'cloud_unavailable',
            'Nem todas as rodadas finais estão salvas na nuvem.',
          );
        }
        if (!teamA?.cloudId || !teamB?.cloudId) {
          return productError(
            'cloud_unavailable',
            'Nem todas as equipes da final estão salvas na nuvem.',
          );
        }
        cloudAssignments.push({
          roundId: round.cloudId,
          teamAId: teamA.cloudId,
          teamBId: teamB.cloudId,
        });
      }

      const result = await writeSetPlayoffTeamsOnline(championship.cloudId, cloudAssignments);
      if (!result.ok) return result;
      await invalidate();
      return appOk(undefined);
    },
    [
      invalidate,
      isOnline,
      localChampionships,
      rawChampionshipRounds,
      rawChampionshipTeams,
      rawChampionships,
    ],
  );

  const updateRecurrence = useCallback(
    (championshipId: string, recurrenceRule: Championship['recurrenceRule']) => {
      const championship = localChampionships.find((item) => item.id === championshipId);
      if (!championship) return productError('not_found', 'Liga não encontrada.');
      const rounds = localChampionshipRounds.filter(
        (item) => item.championshipId === championshipId,
      );
      const roundCount = Math.max(...rounds.map((item) => item.round), 0);
      const dates = generateRoundDates(recurrenceRule, roundCount);
      if (dates.length !== roundCount) {
        return productError(
          'invalid_input',
          'A recorrência informada não cobre todas as rodadas da liga.',
        );
      }
      const now = new Date().toISOString();
      setLocalChampionships((current) =>
        current.map((item) =>
          item.id === championshipId
            ? { ...item, recurrenceRule, syncStatus: 'pending', updatedAt: now }
            : item,
        ),
      );
      setLocalChampionshipRounds((current) =>
        current.map((item) =>
          item.championshipId === championshipId && !item.sessionId
            ? {
                ...item,
                scheduledDate: dates[item.round - 1],
                syncStatus: 'pending',
                updatedAt: now,
              }
            : item,
        ),
      );
      return appOk(undefined);
    },
    [localChampionshipRounds, localChampionships],
  );

  return {
    online: isOnline,
    loading: isOnline && query.isPending,
    error: isOnline && query.error ? toOnlineError(query.error).message : null,
    refresh,
    championships: rawChampionships.filter((item) => !item.deletedAt),
    rawChampionships,
    setChampionships: setLocalChampionships,
    championshipTeams: rawChampionshipTeams.filter((item) => !item.deletedAt),
    rawChampionshipTeams,
    setChampionshipTeams: setLocalChampionshipTeams,
    championshipRounds: rawChampionshipRounds.filter((item) => !item.deletedAt),
    rawChampionshipRounds,
    setChampionshipRounds: setLocalChampionshipRounds,
    championshipRequests,
    setChampionshipRequests: setLocalChampionshipRequests,
    createRequest,
    createRequestOnline,
    resolveRequest,
    respondRequestOnline,
    decideRequestOnline,
    setTeamCourtPositions,
    create,
    createOnline,
    markRoundMaterialized,
    deleteChampionship,
    deleteChampionshipOnline,
    deleteForCommunity,
    rescheduleRound,
    rescheduleRoundOnline,
    setRoundSkipped,
    setRoundSkippedOnline,
    setPlayoffTeams,
    updateRecurrence,
  };
}
