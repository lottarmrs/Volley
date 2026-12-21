import type {
  Championship,
  ChampionshipRequest,
  ChampionshipRound,
  ChampionshipTeam,
  Community,
  Player,
} from '@shared/types';
import { championshipCloudService } from '@infra/supabase/championshipCloudService';
import { generateUUID } from '@logic/uuid';
import { appOk, offlineError, productError, type AppResult } from './appResult';
import {
  createChampionship,
  type CreateChampionshipInput,
  type PlayoffAssignment,
} from './championshipUseCases';
import { OFFLINE_MESSAGE, toOnlineError } from './onlineErrors';

export interface ChampionshipWriteGateway {
  upsertChampionship(local: Championship, ownerId: string): Promise<Championship>;
  upsertTeam(local: ChampionshipTeam, championshipCloudId: string): Promise<ChampionshipTeam>;
  upsertRound(
    local: ChampionshipRound,
    championshipCloudId: string,
    teamACloudId: string | null,
    teamBCloudId: string | null,
  ): Promise<ChampionshipRound>;
  setPlayoffTeams(
    championshipCloudId: string,
    assignments: PlayoffAssignment[],
  ): Promise<ChampionshipRound[]>;
  softDeleteChampionship(championshipCloudId: string): Promise<void>;
  rescheduleRound(roundCloudId: string, scheduledDate: string): Promise<ChampionshipRound>;
  setRoundSkipped(roundCloudId: string, skipped: boolean): Promise<void>;
  linkRoundToSession(roundCloudId: string, sessionCloudId: string): Promise<void>;
  setTeamCourtPositions(
    teamCloudId: string,
    courtPositions: NonNullable<ChampionshipTeam['courtPositions']>,
  ): Promise<ChampionshipTeam>;
  createRequest(input: {
    championshipCloudId: string;
    kind: ChampionshipRequest['kind'];
    requestedByTeamCloudId: string;
    roundCloudId?: string;
    proposedDate?: string;
    proposedTeamName?: string;
  }): Promise<ChampionshipRequest>;
  respondRequest(requestId: string, action: 'accept' | 'reject'): Promise<ChampionshipRequest>;
  decideRequest(requestId: string, action: 'approve' | 'reject'): Promise<ChampionshipRequest>;
}

export interface ChampionshipWriteDeps {
  gateway?: ChampionshipWriteGateway;
  isOnline?: () => boolean;
}

export interface CreatedChampionshipOnline {
  championship: Championship;
  teams: ChampionshipTeam[];
  rounds: ChampionshipRound[];
}

const defaultIsOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;
const norm = (value: string) => value.toLowerCase();

function checkOnline(deps?: ChampionshipWriteDeps): boolean {
  return (deps?.isOnline ?? defaultIsOnline)();
}

async function runOnline<T>(
  deps: ChampionshipWriteDeps | undefined,
  operation: (gateway: ChampionshipWriteGateway) => Promise<T>,
): Promise<AppResult<T>> {
  if (!checkOnline(deps)) {
    return offlineError(OFFLINE_MESSAGE);
  }
  const gateway = deps?.gateway ?? championshipCloudService;
  try {
    return appOk(await operation(gateway));
  } catch (error) {
    return { ok: false, error: toOnlineError(error) };
  }
}

function buildPlayerLookup(players: readonly Player[]): Map<string, Player> {
  const map = new Map<string, Player>();
  for (const player of players) {
    map.set(norm(player.id), player);
    if (player.cloudId) map.set(norm(player.cloudId), player);
  }
  return map;
}

export async function createChampionshipOnline(
  input: {
    ownerId: string;
    championshipInput: CreateChampionshipInput;
    teamCaptains?: Record<string, string | undefined>;
    communities: Community[];
    players: Player[];
  },
  deps?: ChampionshipWriteDeps,
): Promise<AppResult<CreatedChampionshipOnline>> {
  if (!checkOnline(deps)) {
    return offlineError(OFFLINE_MESSAGE);
  }

  const created = createChampionship(input.championshipInput);
  if (!created.ok) {
    return created;
  }

  const targetCommunityKey = norm(created.value.championship.communityId);
  const community = input.communities.find(
    (item) =>
      norm(item.id) === targetCommunityKey ||
      (item.cloudId ? norm(item.cloudId) === targetCommunityKey : false),
  );
  const communityCloudId = community?.cloudId?.trim();
  if (!community || !communityCloudId) {
    return productError(
      'cloud_unavailable',
      'A comunidade precisa estar na nuvem antes de criar a liga.',
    );
  }

  const playerLookup = buildPlayerLookup(input.players);
  const resolvedTeams: Array<{
    localId: string;
    name: string;
    playerAppIds: string[];
    playerCloudIds: string[];
    captainAppId?: string;
    captainCloudId?: string;
  }> = [];

  for (const team of created.value.teams) {
    const playerAppIds: string[] = [];
    const playerCloudIds: string[] = [];
    for (const playerId of team.playerIds) {
      const player = playerLookup.get(norm(playerId));
      const playerCloudId = player?.cloudId?.trim();
      if (!player || !playerCloudId) {
        return productError(
          'cloud_unavailable',
          'Todos os atletas da liga precisam estar salvos na nuvem.',
        );
      }
      playerAppIds.push(player.id);
      playerCloudIds.push(playerCloudId);
    }

    const rawCaptainId = input.teamCaptains?.[team.id];
    let captainAppId: string | undefined;
    let captainCloudId: string | undefined;
    if (rawCaptainId) {
      const captain = playerLookup.get(norm(rawCaptainId));
      const resolvedCaptainCloudId = captain?.cloudId?.trim();
      if (!captain || !resolvedCaptainCloudId) {
        return productError(
          'cloud_unavailable',
          'O capitão escolhido precisa estar salvo na nuvem.',
        );
      }
      captainAppId = captain.id;
      captainCloudId = resolvedCaptainCloudId;
    }

    resolvedTeams.push({
      localId: team.id,
      name: team.name,
      playerAppIds,
      playerCloudIds,
      captainAppId,
      captainCloudId,
    });
  }

  const gateway = deps?.gateway ?? championshipCloudService;
  const now = new Date().toISOString();
  let championshipCloudId: string | null = null;

  try {
    const championshipDraft: Championship = {
      id: generateUUID(),
      communityId: communityCloudId,
      name: created.value.championship.name,
      format: created.value.championship.format,
      classificationPoints: created.value.championship.classificationPoints,
      ...(created.value.championship.regulation
        ? { regulation: created.value.championship.regulation }
        : {}),
      recurrenceRule: created.value.championship.recurrenceRule,
      createdAt: now,
      updatedAt: now,
    };

    const savedChampionship = await gateway.upsertChampionship(championshipDraft, input.ownerId);
    championshipCloudId = savedChampionship.cloudId || savedChampionship.id;

    const teamCloudIdByLocalId = new Map<string, string>();
    const teamAppIdByLocalId = new Map<string, string>();
    const savedTeams: ChampionshipTeam[] = [];

    for (const team of resolvedTeams) {
      const teamDraft: ChampionshipTeam = {
        id: team.localId,
        championshipId: championshipCloudId,
        name: team.name,
        playerIds: team.playerCloudIds,
        captainPlayerId: team.captainCloudId,
        updatedAt: now,
      };
      const savedTeam = await gateway.upsertTeam(teamDraft, championshipCloudId);
      const teamCloudId = savedTeam.cloudId || savedTeam.id;
      const teamAppId = savedTeam.id || team.localId;
      teamCloudIdByLocalId.set(team.localId, teamCloudId);
      teamAppIdByLocalId.set(team.localId, teamAppId);
      savedTeams.push({
        ...savedTeam,
        id: teamAppId,
        championshipId: savedChampionship.id,
        playerIds: team.playerAppIds,
        captainPlayerId: team.captainAppId,
        cloudId: teamCloudId,
        syncStatus: 'synced',
      });
    }

    const savedRounds: ChampionshipRound[] = [];
    for (const round of created.value.rounds) {
      const teamACloudId =
        round.teamAId !== null ? (teamCloudIdByLocalId.get(round.teamAId) ?? null) : null;
      const teamBCloudId =
        round.teamBId !== null ? (teamCloudIdByLocalId.get(round.teamBId) ?? null) : null;
      if ((round.teamAId !== null && !teamACloudId) || (round.teamBId !== null && !teamBCloudId)) {
        return productError(
          'cloud_unavailable',
          'Não foi possível identificar os times da rodada na nuvem.',
        );
      }
      const roundLocalId = generateUUID();
      const roundDraft: ChampionshipRound = {
        id: roundLocalId,
        championshipId: championshipCloudId,
        round: round.round,
        slotIndex: round.slotIndex,
        stage: round.stage,
        teamAId: teamACloudId,
        teamBId: teamBCloudId,
        seedA: round.seedA,
        seedB: round.seedB,
        label: round.label,
        scheduledDate: round.scheduledDate,
        skipped: false,
        updatedAt: now,
      };
      const savedRound = await gateway.upsertRound(
        roundDraft,
        championshipCloudId,
        teamACloudId,
        teamBCloudId,
      );
      savedRounds.push({
        ...savedRound,
        id: savedRound.id || roundLocalId,
        championshipId: savedChampionship.id,
        teamAId:
          round.teamAId !== null ? (teamAppIdByLocalId.get(round.teamAId) ?? round.teamAId) : null,
        teamBId:
          round.teamBId !== null ? (teamAppIdByLocalId.get(round.teamBId) ?? round.teamBId) : null,
        cloudId: savedRound.cloudId || savedRound.id,
        syncStatus: 'synced',
      });
    }

    return appOk({
      championship: {
        ...savedChampionship,
        communityId: community.id,
        cloudId: championshipCloudId,
        syncStatus: 'synced',
      },
      teams: savedTeams,
      rounds: savedRounds,
    });
  } catch (error) {
    if (championshipCloudId) {
      await gateway.softDeleteChampionship(championshipCloudId).catch(() => {});
    }
    return { ok: false, error: toOnlineError(error) };
  }
}

export async function deleteChampionshipOnline(
  championshipCloudId: string,
  deps?: ChampionshipWriteDeps,
): Promise<AppResult<void>> {
  return runOnline(deps, (gateway) => gateway.softDeleteChampionship(championshipCloudId));
}

export async function rescheduleRoundOnline(
  roundCloudId: string,
  scheduledDate: string,
  deps?: ChampionshipWriteDeps,
): Promise<AppResult<ChampionshipRound>> {
  return runOnline(deps, (gateway) => gateway.rescheduleRound(roundCloudId, scheduledDate));
}

export async function setRoundSkippedOnline(
  roundCloudId: string,
  skipped: boolean,
  deps?: ChampionshipWriteDeps,
): Promise<AppResult<void>> {
  return runOnline(deps, (gateway) => gateway.setRoundSkipped(roundCloudId, skipped));
}

export async function linkRoundToSessionOnline(
  roundCloudId: string,
  sessionCloudId: string,
  deps?: ChampionshipWriteDeps,
): Promise<AppResult<void>> {
  return runOnline(deps, (gateway) => gateway.linkRoundToSession(roundCloudId, sessionCloudId));
}

export async function setTeamCourtPositionsOnline(
  teamCloudId: string,
  courtPositions: NonNullable<ChampionshipTeam['courtPositions']>,
  deps?: ChampionshipWriteDeps,
): Promise<AppResult<ChampionshipTeam>> {
  return runOnline(deps, (gateway) => gateway.setTeamCourtPositions(teamCloudId, courtPositions));
}

export async function createRequestOnline(
  input: {
    championshipCloudId: string;
    kind: ChampionshipRequest['kind'];
    requestedByTeamCloudId: string;
    roundCloudId?: string;
    proposedDate?: string;
    proposedTeamName?: string;
  },
  deps?: ChampionshipWriteDeps,
): Promise<AppResult<ChampionshipRequest>> {
  return runOnline(deps, (gateway) => gateway.createRequest(input));
}

export async function respondRequestOnline(
  requestId: string,
  action: 'accept' | 'reject',
  deps?: ChampionshipWriteDeps,
): Promise<AppResult<ChampionshipRequest>> {
  return runOnline(deps, (gateway) => gateway.respondRequest(requestId, action));
}

export async function decideRequestOnline(
  requestId: string,
  action: 'approve' | 'reject',
  deps?: ChampionshipWriteDeps,
): Promise<AppResult<ChampionshipRequest>> {
  return runOnline(deps, (gateway) => gateway.decideRequest(requestId, action));
}

export async function setPlayoffTeamsOnline(
  championshipCloudId: string,
  assignments: PlayoffAssignment[],
  deps?: ChampionshipWriteDeps,
): Promise<AppResult<ChampionshipRound[]>> {
  return runOnline(deps, (gateway) => gateway.setPlayoffTeams(championshipCloudId, assignments));
}
