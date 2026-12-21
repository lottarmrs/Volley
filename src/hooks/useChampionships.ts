import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type CreateChampionshipInput,
  type PlayoffAssignment,
} from '../application/championshipUseCases';
import { appOk, productError, type AppResult } from '../application/appResult';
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

const EMPTY_COMMUNITIES: Community[] = [];
const EMPTY_PLAYERS: Player[] = [];
const AUTH_REQUIRED_MESSAGE = 'Entre na sua conta para salvar alterações na liga.';
const norm = (value: string) => value.toLowerCase();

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

  const query = useQuery({
    queryKey: queryKeys.ligas(userId ?? ''),
    queryFn: () =>
      fetchMyChampionships({
        communities: communitiesRef.current,
        players: playersRef.current,
      }),
    enabled: isOnline,
  });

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

  const rawChampionships = remoteBundle.championships;
  const rawChampionshipTeams = remoteBundle.teams;
  const rawChampionshipRounds = remoteBundle.rounds;
  const championshipRequests = remoteBundle.requests;

  const invalidate = useCallback(async () => {
    if (!userId) return;
    await queryClient.invalidateQueries({ queryKey: queryKeys.ligas(userId) });
  }, [queryClient, userId]);

  const refresh = useCallback(async () => {
    if (!isOnline) return;
    await invalidate();
  }, [invalidate, isOnline]);

  const createOnline = useCallback(
    async (
      input: CreateChampionshipInput,
      teamCaptains?: Record<string, string | undefined>,
    ): Promise<AppResult<CreatedChampionshipAggregate>> => {
      if (!isOnline || !userId) return productError('cloud_unavailable', AUTH_REQUIRED_MESSAGE);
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
    [communities, invalidate, isOnline, players, userId],
  );

  const markRoundMaterialized = useCallback(
    (_roundId: string, _sessionId: string, _syncStatus: 'pending' | 'synced' = 'pending') => {
      if (isOnline) void invalidate();
    },
    [invalidate, isOnline],
  );

  const deleteChampionshipOnline = useCallback(
    async (championshipId: string): Promise<AppResult<void>> => {
      if (!isOnline || !userId) return productError('cloud_unavailable', AUTH_REQUIRED_MESSAGE);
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
    [invalidate, isOnline, rawChampionships, userId],
  );

  const deleteChampionship = useCallback(
    (championshipId: string) => {
      if (!isOnline || !userId) return;
      void deleteChampionshipOnline(championshipId);
    },
    [deleteChampionshipOnline, isOnline, userId],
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

  const rescheduleRoundOnline = useCallback(
    async (roundId: string, scheduledDate: string): Promise<AppResult<void>> => {
      if (!isOnline || !userId) return productError('cloud_unavailable', AUTH_REQUIRED_MESSAGE);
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
    [invalidate, isOnline, rawChampionshipRounds, userId],
  );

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
      if (!isOnline || !userId) return productError('cloud_unavailable', AUTH_REQUIRED_MESSAGE);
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
    [invalidate, isOnline, rawChampionshipRounds, rawChampionshipTeams, rawChampionships, userId],
  );

  const respondRequestOnline = useCallback(
    async (
      requestId: string,
      action: 'accept' | 'reject',
      _captainId: string,
    ): Promise<AppResult<void>> => {
      if (!isOnline || !userId) return productError('cloud_unavailable', AUTH_REQUIRED_MESSAGE);
      const result = await writeRespondRequestOnline(requestId, action);
      if (!result.ok) return result;
      await invalidate();
      return appOk(undefined);
    },
    [invalidate, isOnline, userId],
  );

  const decideRequestOnline = useCallback(
    async (
      requestId: string,
      action: 'approve' | 'reject',
      _adminId: string,
    ): Promise<AppResult<void>> => {
      if (!isOnline || !userId) return productError('cloud_unavailable', AUTH_REQUIRED_MESSAGE);
      const result = await writeDecideRequestOnline(requestId, action);
      if (!result.ok) return result;
      await invalidate();
      return appOk(undefined);
    },
    [invalidate, isOnline, userId],
  );

  const setTeamCourtPositions = useCallback(
    async (
      teamId: string,
      courtPositions: NonNullable<ChampionshipTeam['courtPositions']>,
    ): Promise<AppResult<void>> => {
      if (!isOnline || !userId) return productError('cloud_unavailable', AUTH_REQUIRED_MESSAGE);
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
    [invalidate, isOnline, players, rawChampionshipTeams, userId],
  );

  const setRoundSkippedOnline = useCallback(
    async (roundId: string, skipped: boolean): Promise<AppResult<void>> => {
      if (!isOnline || !userId) return productError('cloud_unavailable', AUTH_REQUIRED_MESSAGE);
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
    [invalidate, isOnline, rawChampionshipRounds, userId],
  );

  const setPlayoffTeams = useCallback(
    async (championshipId: string, assignments: PlayoffAssignment[]): Promise<AppResult<void>> => {
      if (!isOnline || !userId) return productError('cloud_unavailable', AUTH_REQUIRED_MESSAGE);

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
    [invalidate, isOnline, rawChampionshipRounds, rawChampionshipTeams, rawChampionships, userId],
  );

  const create = useCallback(
    (_input: CreateChampionshipInput): AppResult<CreatedChampionshipAggregate> =>
      productError(
        'cloud_unavailable',
        isOnline ? 'Use a criação online em Ligas para salvar na nuvem.' : AUTH_REQUIRED_MESSAGE,
      ),
    [isOnline],
  );

  const rescheduleRound = useCallback(
    (_roundId: string, _scheduledDate: string): AppResult<void> =>
      productError(
        'cloud_unavailable',
        isOnline
          ? 'Use os detalhes da liga para remarcar rodadas na nuvem.'
          : AUTH_REQUIRED_MESSAGE,
      ),
    [isOnline],
  );

  const setRoundSkipped = useCallback(
    (_roundId: string, _skipped: boolean): AppResult<void> =>
      productError(
        'cloud_unavailable',
        isOnline ? 'Pular rodadas ainda não está conectado nesta tela.' : AUTH_REQUIRED_MESSAGE,
      ),
    [isOnline],
  );

  const updateRecurrence = useCallback(
    (_championshipId: string, _recurrenceRule: Championship['recurrenceRule']): AppResult<void> =>
      productError(
        'cloud_unavailable',
        isOnline
          ? 'Alterar a recorrência da liga ainda não está disponível na nuvem.'
          : AUTH_REQUIRED_MESSAGE,
      ),
    [isOnline],
  );

  return {
    online: isOnline,
    loading: isOnline && query.isPending,
    error: isOnline && query.error ? toOnlineError(query.error).message : null,
    refresh,
    championships: rawChampionships.filter((item) => !item.deletedAt),
    rawChampionships,
    championshipTeams: rawChampionshipTeams.filter((item) => !item.deletedAt),
    rawChampionshipTeams,
    championshipRounds: rawChampionshipRounds.filter((item) => !item.deletedAt),
    rawChampionshipRounds,
    championshipRequests,
    create,
    createRequestOnline,
    respondRequestOnline,
    decideRequestOnline,
    setTeamCourtPositions,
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
