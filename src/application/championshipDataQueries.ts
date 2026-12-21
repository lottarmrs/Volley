import type {
  Championship,
  ChampionshipRequest,
  ChampionshipRound,
  ChampionshipTeam,
  Community,
  Player,
} from '@shared/types';
import { championshipCloudService } from '@infra/supabase/championshipCloudService';

export interface ChampionshipBundle {
  championships: Championship[];
  teams: ChampionshipTeam[];
  rounds: ChampionshipRound[];
  requests: ChampionshipRequest[];
}

export type ChampionshipReadGateway = Pick<
  typeof championshipCloudService,
  'fetchAllActive' | 'fetchAllTeams' | 'fetchAllRounds' | 'fetchAllRequests'
>;

export function emptyChampionshipBundle(): ChampionshipBundle {
  return {
    championships: [],
    teams: [],
    rounds: [],
    requests: [],
  };
}

const norm = (value: unknown) => (typeof value === 'string' ? value.toLowerCase() : '');

function buildCanonicalIdMap(
  items: ReadonlyArray<{ id: string; cloudId?: string }>,
): Map<string, string> {
  const map = new Map<string, string>();
  for (const item of items) {
    if (item.cloudId) map.set(norm(item.cloudId), item.id);
    map.set(norm(item.id), item.id);
  }
  return map;
}

function translateId(map: Map<string, string>, value: string): string {
  return map.get(norm(value)) ?? value;
}

export function assembleChampionshipBundle(input: {
  championships: Championship[];
  teams: ChampionshipTeam[];
  rounds: ChampionshipRound[];
  requests: ChampionshipRequest[];
  communities: Community[];
  players: Player[];
}): ChampionshipBundle {
  const activeChampionships = input.championships.filter((item) => !item.deletedAt);
  const activeTeams = input.teams.filter((item) => !item.deletedAt);
  const activeRounds = input.rounds.filter((item) => !item.deletedAt);

  const communityAppIds = buildCanonicalIdMap(input.communities);
  const playerAppIds = buildCanonicalIdMap(input.players);
  const championshipAppIds = buildCanonicalIdMap(activeChampionships);
  const teamAppIds = buildCanonicalIdMap(activeTeams);
  const roundAppIds = buildCanonicalIdMap(activeRounds);

  const championships = activeChampionships.map((championship) => ({
    ...championship,
    communityId: translateId(communityAppIds, championship.communityId),
  }));

  const teams = activeTeams.map((team) => ({
    ...team,
    championshipId: translateId(championshipAppIds, team.championshipId),
    playerIds: team.playerIds.map((playerId) => translateId(playerAppIds, playerId)),
    captainPlayerId: team.captainPlayerId
      ? translateId(playerAppIds, team.captainPlayerId)
      : undefined,
    courtPositions: team.courtPositions
      ? Object.fromEntries(
          Object.entries(team.courtPositions).map(([playerId, slot]) => [
            translateId(playerAppIds, playerId),
            slot,
          ]),
        )
      : undefined,
  }));

  const rounds = activeRounds.map((round) => ({
    ...round,
    championshipId: translateId(championshipAppIds, round.championshipId),
    teamAId: round.teamAId ? translateId(teamAppIds, round.teamAId) : null,
    teamBId: round.teamBId ? translateId(teamAppIds, round.teamBId) : null,
  }));

  const requests = input.requests.map((request) => ({
    ...request,
    championshipId: translateId(championshipAppIds, request.championshipId),
    requestedByPlayerId: request.requestedByPlayerId
      ? translateId(playerAppIds, request.requestedByPlayerId)
      : request.requestedByPlayerId,
    requestedByTeamId: translateId(teamAppIds, request.requestedByTeamId),
    roundId: request.roundId ? translateId(roundAppIds, request.roundId) : undefined,
    acceptedByCaptainId: request.acceptedByCaptainId
      ? translateId(playerAppIds, request.acceptedByCaptainId)
      : undefined,
  }));

  return { championships, teams, rounds, requests };
}

export async function fetchMyChampionships(
  input: { communities: Community[]; players: Player[] },
  gateway: ChampionshipReadGateway = championshipCloudService,
): Promise<ChampionshipBundle> {
  const championships = await gateway.fetchAllActive();
  const ids = championships.map((championship) => championship.cloudId || championship.id);
  const [teams, rounds, requests] = await Promise.all([
    gateway.fetchAllTeams(ids),
    gateway.fetchAllRounds(ids),
    gateway.fetchAllRequests(ids),
  ]);
  return assembleChampionshipBundle({
    championships,
    teams,
    rounds,
    requests,
    communities: input.communities,
    players: input.players,
  });
}
