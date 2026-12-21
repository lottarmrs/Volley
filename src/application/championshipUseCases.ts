import {
  calculateTournamentStandings,
  calculateTournamentAwards,
  calculateTournamentMVP,
  calculateTopScorers,
  createWalkoverResult,
  isResultGame,
  type TournamentStanding,
  type TournamentAwards,
  type TournamentMVP,
} from '../logic/tournament';
import {
  generateChampionshipSchedule,
  type GeneratedChampionshipRound,
} from '../logic/championshipSchedule';
import { remapTeamIdsForChampionship, calculateAwardsByPosition } from '../logic/championship';
import { generateUUID } from '../logic/uuid';
import { appOk, productError, type AppResult } from './appResult';
import type {
  Championship,
  ChampionshipRecurrenceRule,
  ChampionshipRegulation,
  ChampionshipRound,
  ChampionshipTeam,
  Game,
  Player,
  PointEvent,
  Session,
  StandingRule,
  Team,
  TournamentConfig,
} from '../types';

export interface PlayoffAssignment {
  roundId: string;
  teamAId: string;
  teamBId: string;
}

export interface CreateChampionshipInput {
  communityId: string;
  name: string;
  format: 'round_robin' | 'double_round_robin';
  classificationPoints: {
    win: number;
    loss: number;
    win20?: number;
    loss02?: number;
    win21?: number;
    loss12?: number;
    walkoverWin?: number;
    walkoverLoss?: number;
  };
  regulation?: ChampionshipRegulation;
  recurrenceRule: ChampionshipRecurrenceRule;
  teams: { id: string; name: string; playerIds: string[] }[];
}

export interface CreatedChampionship {
  championship: {
    communityId: string;
    name: string;
    format: 'round_robin' | 'double_round_robin';
    classificationPoints: CreateChampionshipInput['classificationPoints'];
    regulation?: ChampionshipRegulation;
    recurrenceRule: ChampionshipRecurrenceRule;
  };
  teams: CreateChampionshipInput['teams'];
  rounds: GeneratedChampionshipRound[];
}

export function createChampionship(input: CreateChampionshipInput): AppResult<CreatedChampionship> {
  const scheduleResult = generateChampionshipSchedule({
    teamIds: input.teams.map((t) => t.id),
    format: input.format,
    recurrenceRule: input.recurrenceRule,
    regulation: input.regulation,
  });

  if (!scheduleResult.ok) return scheduleResult;

  return appOk({
    championship: {
      communityId: input.communityId,
      name: input.name,
      format: input.format,
      classificationPoints: input.classificationPoints,
      ...(input.regulation ? { regulation: input.regulation } : {}),
      recurrenceRule: input.recurrenceRule,
    },
    teams: input.teams,
    rounds: scheduleResult.value,
  });
}

export function getSeasonStandings(input: {
  championshipTeamIds: string[];
  classificationPoints: {
    win: number;
    loss: number;
    win20?: number;
    loss02?: number;
    win21?: number;
    loss12?: number;
    walkoverWin?: number;
    walkoverLoss?: number;
  };
  standingsRules?: StandingRule[];
  sessionTeams: { id: string; championshipTeamId?: string }[];
  games: Game[];
  championshipTeams?: { id: string; cloudId?: string }[];
}): TournamentStanding[] {
  const paraLocal = new Map<string, string>();
  for (const time of input.championshipTeams ?? []) {
    if (time.cloudId) paraLocal.set(time.cloudId, time.id);
  }
  const lookup = new Map(
    input.sessionTeams
      .filter((t): t is { id: string; championshipTeamId: string } => !!t.championshipTeamId)
      .map((t) => [t.id, paraLocal.get(t.championshipTeamId) ?? t.championshipTeamId]),
  );
  const remappedGames = remapTeamIdsForChampionship(input.games, lookup);
  return calculateTournamentStandings(
    remappedGames,
    input.championshipTeamIds,
    input.classificationPoints,
    input.standingsRules,
  );
}

export interface MaterializedRound {
  session: Session;
  teams: Team[];
  game: Game;
}

export function bindMaterializedRoundToSession(
  materialized: MaterializedRound,
  sessionId: string,
  now: string,
): { playerIds: string[]; teams: Team[]; game: Game; sessionPatch: Partial<Session> } {
  const teams = materialized.teams.map((team) => ({ ...team, sessionId, updatedAt: now }));
  return {
    playerIds: [...new Set(teams.flatMap((team) => team.playerIds))],
    teams,
    game: { ...materialized.game, sessionId, updatedAt: now },
    sessionPatch: {
      type: materialized.session.type,
      config: materialized.session.config,
      teamIds: teams.map((team) => team.id),
      status: 'active',
    },
  };
}

export function detachChampionshipTeamBridges(
  teams: Team[],
  championshipTeamIds: ReadonlySet<string>,
  now: string,
): Team[] {
  return teams.map((team) =>
    team.championshipTeamId && championshipTeamIds.has(team.championshipTeamId)
      ? {
          ...team,
          championshipTeamId: undefined,
          syncStatus: 'pending',
          updatedAt: now,
        }
      : team,
  );
}

/**
 * Builds the local (not-yet-persisted) Session/Team/Game for a championship round,
 * per the design doc's "Materialização de rodada → sessão" section. Generates real
 * ids here (matching this codebase's existing convention, e.g. `balancing.ts`
 * assigning `id: generateUUID()` for freshly created teams) so the returned Game's
 * `sessionId`/`teamAId`/`teamBId` already point at the returned Session/Teams —
 * the caller can persist these three objects as-is.
 */
export function materializeRound(
  round: ChampionshipRound,
  teams: ChampionshipTeam[],
  communityId: string,
  now: string,
  regulation?: ChampionshipRegulation,
): AppResult<MaterializedRound> {
  if (round.skipped) {
    return productError('invalid_input', 'Rodada pulada não pode ser materializada.');
  }

  if (round.stage === 'reserve' && (!round.teamAId || !round.teamBId)) {
    return productError(
      'invalid_input',
      'Defina as duas equipes antes de iniciar a partida da janela reserva.',
    );
  }

  if (
    (round.stage === 'third_place' || round.stage === 'final') &&
    (!round.teamAId || !round.teamBId)
  ) {
    return productError(
      'invalid_input',
      'Os confrontos da fase final serão definidos ao concluir a fase classificatória.',
    );
  }

  const championshipTeamA = teams.find((t) => t.id === round.teamAId);
  const championshipTeamB = teams.find((t) => t.id === round.teamBId);
  if (!championshipTeamA || !championshipTeamB) {
    return productError('not_found', 'Times da rodada não encontrados no elenco informado.');
  }

  const sessionId = generateUUID();
  const teamAId = generateUUID();
  const teamBId = generateUUID();
  const setTargets =
    regulation?.setTargets && regulation.setTargets.length > 0 ? [...regulation.setTargets] : [15];
  const tieBreakMethod = regulation?.tieBreakMethod ?? 'direct_3';
  const maxPoints = setTargets[0] ?? 15;

  const config: TournamentConfig = {
    type: 'tournament',
    format: 'round_robin',
    teamCount: 2,
    useGroupStage: false,
    roundTrip: false,
    maxPoints,
    tieBreakMethod,
    hasFinal: false,
    hasThirdPlaceMatch: false,
    classificationPoints: { win: 3, loss: 0 },
    standingsRules: [
      'classificationPoints',
      'wins',
      'pointDifference',
      'pointsFor',
      'headToHead',
      'pointsAgainst',
    ],
  };

  const zeroSnapshot = {
    overall: 0,
    attack: 0,
    reception: 0,
    setting: 0,
    defense: 0,
    block: 0,
    serve: 0,
    regularity: 0,
    stamina: 0,
    gameReading: 0,
    netPresence: 0,
    maleCount: 0,
    femaleCount: 0,
  };

  const session: Session = {
    id: sessionId,
    communityId,
    name: `${championshipTeamA.name} x ${championshipTeamB.name}`,
    date: round.scheduledDate,
    status: 'active',
    type: 'tournament',
    selectedPlayerIds: [...championshipTeamA.playerIds, ...championshipTeamB.playerIds],
    teamIds: [teamAId, teamBId],
    config,
    createdAt: now,
    updatedAt: now,
  };

  const materializedTeams: Team[] = [
    {
      id: teamAId,
      sessionId,
      name: championshipTeamA.name,
      playerIds: [...championshipTeamA.playerIds],
      generatedByAlgorithm: false,
      locked: true,
      championshipTeamId: championshipTeamA.id,
      strengthSnapshot: { ...zeroSnapshot },
    },
    {
      id: teamBId,
      sessionId,
      name: championshipTeamB.name,
      playerIds: [...championshipTeamB.playerIds],
      generatedByAlgorithm: false,
      locked: true,
      championshipTeamId: championshipTeamB.id,
      strengthSnapshot: { ...zeroSnapshot },
    },
  ];

  const game: Game = {
    id: generateUUID(),
    sessionId,
    type: 'tournament',
    sequenceNumber: 1,
    round: round.round,
    stage: round.stage ?? 'group',
    groupId: null,
    teamAId,
    teamBId,
    scoreA: 0,
    scoreB: 0,
    status: 'scheduled',
    startedAt: null,
    pointIds: [],
    setTargets,
    metadata: {
      originalTeamAId: teamAId,
      originalTeamBId: teamBId,
      tieBreakMethod,
      maxPoints,
      hardPointCap: null,
    },
  };

  return appOk({ session, teams: materializedTeams, game });
}

export function resolveChampionshipPlayoffs(input: {
  championship: Championship;
  teams: ChampionshipTeam[];
  rounds: ChampionshipRound[];
  sessionTeams: { id: string; championshipTeamId?: string }[];
  games: Game[];
}): PlayoffAssignment[] | null {
  const qualifyingRounds = input.rounds.filter(
    (round) => !round.skipped && (!round.stage || round.stage === 'group'),
  );
  if (qualifyingRounds.length === 0) return null;

  const allQualifyingFinished = qualifyingRounds.every(
    (round) =>
      !!round.sessionId &&
      input.games.some((game) => game.sessionId === round.sessionId && isResultGame(game)),
  );
  if (!allQualifyingFinished) return null;

  const playoffRounds = input.rounds
    .filter(
      (round) =>
        !round.skipped &&
        !round.sessionId &&
        (round.stage === 'third_place' || round.stage === 'final') &&
        round.seedA &&
        round.seedB,
    )
    .sort((a, b) => a.round - b.round || (a.slotIndex ?? 1) - (b.slotIndex ?? 1));
  if (playoffRounds.length === 0) return null;

  const standings = getSeasonStandings({
    championshipTeams: input.teams,
    championshipTeamIds: input.teams.map((team) => team.id),
    classificationPoints: input.championship.classificationPoints,
    standingsRules: input.championship.regulation?.standingsRules,
    sessionTeams: input.sessionTeams,
    games: input.games,
  });

  const assignments: PlayoffAssignment[] = [];
  for (const round of playoffRounds) {
    const teamAId = standings[round.seedA! - 1]?.teamId;
    const teamBId = standings[round.seedB! - 1]?.teamId;
    if (!teamAId || !teamBId || teamAId === teamBId) return null;
    assignments.push({ roundId: round.id, teamAId, teamBId });
  }

  return assignments;
}

export function buildWalkoverMaterializedRound(input: {
  round: ChampionshipRound;
  teams: ChampionshipTeam[];
  communityId: string;
  winnerChampionshipTeamId: string;
  now: string;
  regulation?: ChampionshipRegulation;
}): AppResult<MaterializedRound> {
  const materialized = materializeRound(
    input.round,
    input.teams,
    input.communityId,
    input.now,
    input.regulation,
  );
  if (!materialized.ok) return materialized;

  const winnerTeam = materialized.value.teams.find(
    (team) => team.championshipTeamId === input.winnerChampionshipTeamId,
  );
  if (!winnerTeam) {
    return productError('invalid_input', 'A equipe vencedora precisa fazer parte desta rodada.');
  }

  const setTargets = materialized.value.game.setTargets ?? [15];
  const maxPoints = setTargets[0] ?? 15;
  const walkoverScore =
    input.regulation?.walkoverScore ??
    (setTargets.length > 1
      ? { setsWon: Math.ceil(setTargets.length / 2), setPoints: maxPoints }
      : undefined);

  const walkoverGame = createWalkoverResult(
    materialized.value.game,
    winnerTeam.id,
    maxPoints,
    walkoverScore,
  );

  return appOk({
    session: { ...materialized.value.session, status: 'finished' },
    teams: materialized.value.teams,
    game: walkoverGame,
  });
}

export type RoundPlayStatus = 'scheduled' | 'in_progress' | 'played';

export const ACTIVE_SESSION_CONFLICT_MESSAGE =
  'Já existe uma pelada em andamento. Encerre-a antes de jogar esta rodada.';

function findRoundSession(round: ChampionshipRound, sessions: Session[]): Session | undefined {
  return round.sessionId ? sessions.find((session) => session.id === round.sessionId) : undefined;
}

function isClosedSession(session: Session): boolean {
  return session.status === 'finished' || session.status === 'cancelled';
}

export function getRoundPlayStatus(round: ChampionshipRound, sessions: Session[]): RoundPlayStatus {
  const session = findRoundSession(round, sessions);
  if (!session) return 'scheduled';
  return isClosedSession(session) ? 'played' : 'in_progress';
}

/** Recusa enquanto houver outra Session ativa: ativar a da rodada por cima a descartaria. */
export function ensureNoOtherActiveSession(
  activeSession: Session | null,
  sessionId?: string,
): AppResult<void> {
  if (activeSession && activeSession.id !== sessionId) {
    return productError('conflict', ACTIVE_SESSION_CONFLICT_MESSAGE);
  }
  return appOk(undefined);
}

export type RoundSessionOpening =
  | { kind: 'live'; session: Session }
  | { kind: 'history'; sessionId: string };

export function resolveRoundSessionOpening(input: {
  round: ChampionshipRound;
  sessions: Session[];
  activeSession: Session | null;
}): AppResult<RoundSessionOpening> {
  const session = findRoundSession(input.round, input.sessions);
  if (!session) return productError('not_found', 'Esta rodada ainda não virou pelada.');
  if (isClosedSession(session)) return appOk({ kind: 'history', sessionId: session.id });

  const guard = ensureNoOtherActiveSession(input.activeSession, session.id);
  if (guard.ok === false) return guard;

  const live = input.activeSession?.id === session.id ? input.activeSession : session;
  // Rodadas materializadas antes de a sessao nascer ativa ficaram em teams_generated, fase em
  // que a tela ao vivo nao deixa iniciar a partida.
  return appOk({
    kind: 'live',
    session: live.status === 'teams_generated' ? { ...live, status: 'active' } : live,
  });
}

export function getSeasonAwards(
  pointEvents: PointEvent[],
  players: Player[],
  sessionTeams: { id: string; championshipTeamId?: string }[],
  championshipTeamIds: string[],
  classificationPoints: {
    win: number;
    loss: number;
    win20?: number;
    loss02?: number;
    win21?: number;
    loss12?: number;
    walkoverWin?: number;
    walkoverLoss?: number;
  },
  games: Game[],
  championshipTeams: ChampionshipTeam[],
  standingsRules?: StandingRule[],
): {
  awards: TournamentAwards;
  mvp: TournamentMVP | null;
  awardsByPosition: ReturnType<typeof calculateAwardsByPosition>;
  topScorers: ReturnType<typeof calculateTopScorers>;
} {
  const standings = getSeasonStandings({
    championshipTeams,
    championshipTeamIds,
    classificationPoints,
    standingsRules,
    sessionTeams,
    games,
  });

  const excludedGameIds = new Set(
    games
      .filter((game) => game.stage === 'reserve' || game.status === 'walkover')
      .map((game) => game.id),
  );
  const eligiblePointEvents = pointEvents.filter((event) => !excludedGameIds.has(event.gameId));

  const awardTeams = championshipTeams.map(({ id, name, playerIds }) => ({
    id,
    name,
    playerIds,
  }));
  // The legacy tournament calculators type this read-only projection as Team[], but
  // only consume id/name/playerIds. Keep their implementation byte-identical.
  const tournamentTeams = awardTeams as Team[];
  const awards = calculateTournamentAwards(
    eligiblePointEvents,
    players,
    tournamentTeams,
    standings,
  );
  const mvp = calculateTournamentMVP(eligiblePointEvents, tournamentTeams, players, standings);
  const awardsByPosition = calculateAwardsByPosition(eligiblePointEvents, players);
  const topScorers = calculateTopScorers(eligiblePointEvents);

  return { awards, mvp, awardsByPosition, topScorers };
}
