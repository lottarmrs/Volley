import {
  Game,
  PointEvent,
  Player,
  StandingRule,
  Team,
  TournamentFormat,
  TournamentConfig,
} from '../types';
import { isCreditedPoint } from './match';

export interface ScheduledTournamentMatch {
  round: number;
  teamAId: string;
  teamBId: string;
  groupId?: string | null;
  stage?: 'group' | 'semifinal' | 'final' | 'third_place';
}

export interface TournamentStanding {
  teamId: string;
  gamesPlayed: number;
  wins: number;
  losses: number;
  setsWon: number;
  setsLost: number;
  setAverage: number;
  classificationPoints: number;
  pointsFor: number;
  pointsAgainst: number;
  pointDifference: number;
  pointAverage: number;
  winRate: number;
  position: number;
  tieBreakerReason?: string;
}

export interface WalkoverScoreConfig {
  setsWon: number;
  setPoints: number;
}

type ClassificationPointsConfig = {
  win: number;
  loss: number;
  win20?: number;
  loss02?: number;
  win21?: number;
  loss12?: number;
  walkoverWin?: number;
  walkoverLoss?: number;
};

const MINI_TABLE_RULES: readonly StandingRule[] = [
  'wins',
  'classificationPoints',
  'setAverage',
  'pointAverage',
];

const RULE_REASON_LABEL: Record<StandingRule, string> = {
  wins: 'vitórias',
  classificationPoints: 'pontos',
  setAverage: 'set average',
  pointAverage: 'point average',
  pointDifference: 'saldo de pontos',
  pointsFor: 'pontos pro',
  pointsAgainst: 'menor número de pontos contra',
  headToHead: 'confronto direto',
};

function computeAverage(numerator: number, denominator: number): number {
  return denominator === 0 ? (numerator > 0 ? Infinity : 0) : numerator / denominator;
}

function compareDesc(aVal: number, bVal: number): number {
  if (aVal === bVal) return 0;
  return bVal > aVal ? 1 : -1;
}

function compareAsc(aVal: number, bVal: number): number {
  if (aVal === bVal) return 0;
  return aVal > bVal ? 1 : -1;
}

function accumulateStandingRows(
  teamIds: string[],
  games: Game[],
  classPoints: ClassificationPointsConfig,
): TournamentStanding[] {
  const map = new Map<string, TournamentStanding>(
    teamIds.map((id) => [
      id,
      {
        teamId: id,
        gamesPlayed: 0,
        wins: 0,
        losses: 0,
        setsWon: 0,
        setsLost: 0,
        setAverage: 0,
        classificationPoints: 0,
        pointsFor: 0,
        pointsAgainst: 0,
        pointDifference: 0,
        pointAverage: 0,
        winRate: 0,
        position: 0,
      },
    ]),
  );

  const hasSetBasedPoints =
    classPoints.win20 !== undefined ||
    classPoints.win21 !== undefined ||
    classPoints.loss02 !== undefined ||
    classPoints.loss12 !== undefined;

  games.forEach((game) => {
    const a = map.get(game.teamAId);
    const b = map.get(game.teamBId);
    if (!a || !b || !game.winnerTeamId) return;

    a.gamesPlayed++;
    b.gamesPlayed++;

    const { pointsA, pointsB } = matchTotals(game);
    a.pointsFor += pointsA;
    a.pointsAgainst += pointsB;
    b.pointsFor += pointsB;
    b.pointsAgainst += pointsA;

    const winnerIsA = game.winnerTeamId === game.teamAId;
    let setsA = 0;
    let setsB = 0;
    if (game.sets && game.sets.length > 0) {
      for (const s of game.sets) {
        if (s.scoreA > s.scoreB) setsA++;
        else if (s.scoreB > s.scoreA) setsB++;
      }
    } else {
      setsA = winnerIsA ? 1 : 0;
      setsB = winnerIsA ? 0 : 1;
    }

    a.setsWon += setsA;
    a.setsLost += setsB;
    b.setsWon += setsB;
    b.setsLost += setsA;

    const winner = winnerIsA ? a : b;
    const loser = winnerIsA ? b : a;
    let winPts: number;
    let lossPts: number;
    if (game.status === 'walkover') {
      winPts = classPoints.walkoverWin ?? classPoints.win20 ?? classPoints.win;
      lossPts = classPoints.walkoverLoss ?? classPoints.loss02 ?? classPoints.loss;
    } else if (game.sets && game.sets.length >= 2 && hasSetBasedPoints) {
      const loserSets = winnerIsA ? setsB : setsA;
      if (loserSets === 0) {
        winPts = classPoints.win20 ?? classPoints.win;
        lossPts = classPoints.loss02 ?? classPoints.loss;
      } else {
        winPts = classPoints.win21 ?? classPoints.win;
        lossPts = classPoints.loss12 ?? classPoints.loss;
      }
    } else {
      winPts = classPoints.win;
      lossPts = classPoints.loss;
    }

    winner.wins++;
    winner.classificationPoints += winPts;
    loser.losses++;
    loser.classificationPoints += lossPts;
  });

  return [...map.values()].map((row) => ({
    ...row,
    setAverage: computeAverage(row.setsWon, row.setsLost),
    pointDifference: row.pointsFor - row.pointsAgainst,
    pointAverage: computeAverage(row.pointsFor, row.pointsAgainst),
    winRate: row.gamesPlayed > 0 ? Math.round((row.wins / row.gamesPlayed) * 100) : 0,
  }));
}

export interface TournamentMVP {
  playerId: string;
  playerName: string;
  teamId?: string;
  teamName?: string;
  totalPoints: number;
  mvpScore: number;
  topReason: string;
  teamWinRate: number;
}

export function generateGroupStageSchedule(teamIds: string[]): ScheduledTournamentMatch[] {
  const groupATeamIds = teamIds.filter((_, idx) => idx % 2 === 0);
  const groupBTeamIds = teamIds.filter((_, idx) => idx % 2 === 1);

  const schedA = generateRoundRobinSchedule(groupATeamIds).map((m) => ({
    ...m,
    groupId: 'A',
    stage: 'group' as const,
  }));
  const schedB = generateRoundRobinSchedule(groupBTeamIds).map((m) => ({
    ...m,
    groupId: 'B',
    stage: 'group' as const,
  }));

  return [...schedA, ...schedB].sort((a, b) => a.round - b.round);
}

export function generateTournamentSchedule(
  teamIds: string[],
  format: TournamentFormat = 'round_robin',
  config?: TournamentConfig,
): ScheduledTournamentMatch[] {
  let matches: ScheduledTournamentMatch[];

  if (format === 'double_round_robin') {
    const firstLeg = generateRoundRobinSchedule(teamIds).map((m) => ({
      ...m,
      stage: 'group' as const,
    }));
    const secondLeg = firstLeg.map((match) => ({
      round: match.round + Math.max(...firstLeg.map((m) => m.round), 0),
      teamAId: match.teamBId,
      teamBId: match.teamAId,
      stage: 'group' as const,
    }));
    matches = resequenceRounds([...firstLeg, ...secondLeg]);
  } else if (format === 'knockout') {
    matches = generateKnockoutSchedule(teamIds);
  } else if (format === 'groups_knockout') {
    matches = generateGroupsKnockoutSchedule(teamIds);
  } else if (format === 'group_stage') {
    matches = generateGroupStageSchedule(teamIds);
  } else {
    // default to round robin
    matches = generateRoundRobinSchedule(teamIds).map((m) => ({
      ...m,
      stage: 'group' as const,
    }));
  }

  // Playoffs a partir da classificação do round-robin (1º×2º e 3º×4º).
  if (config?.roundRobinPlayoffs && format === 'round_robin') {
    const maxRound = Math.max(...matches.map((m) => m.round), 0);
    if (teamIds.length >= 4)
      matches.push({
        round: maxRound + 1,
        teamAId: 'rank:3',
        teamBId: 'rank:4',
        stage: 'third_place',
      });
    matches.push({ round: maxRound + 1, teamAId: 'rank:1', teamBId: 'rank:2', stage: 'final' });
  }

  // Filter based on configuration
  if (config) {
    if (config.hasFinal === false && !(format === 'knockout' && teamIds.length === 2)) {
      matches = matches.filter((m) => m.stage !== 'final');
    }
    if (config.hasThirdPlaceMatch === false) {
      matches = matches.filter((m) => m.stage !== 'third_place');
    }
  }

  return matches;
}

export function generateRoundRobinSchedule(teamIds: string[]): ScheduledTournamentMatch[] {
  const teams = teamIds.length % 2 === 0 ? [...teamIds] : [...teamIds, '__bye__'];
  const rounds = teams.length - 1;
  const half = teams.length / 2;
  const matches: ScheduledTournamentMatch[] = [];

  for (let round = 0; round < rounds; round++) {
    for (let i = 0; i < half; i++) {
      const home = teams[i];
      const away = teams[teams.length - 1 - i];
      if (home !== '__bye__' && away !== '__bye__') {
        matches.push({ round: rounds - round, teamAId: home, teamBId: away });
      }
    }
    const last = teams.splice(teams.length - 1, 1)[0];
    teams.splice(1, 0, last);
  }

  // Sort matches by round ascending to ensure chronological sequence numbers are properly mapped
  matches.sort((a, b) => a.round - b.round);

  return matches;
}

function resequenceRounds(matches: ScheduledTournamentMatch[]) {
  const rounds = Array.from(new Set(matches.map((match) => match.round))).sort((a, b) => a - b);
  const roundMap = new Map(rounds.map((round, index) => [round, index + 1]));
  return matches.map((match) => ({ ...match, round: roundMap.get(match.round) || match.round }));
}

export function calculateTournamentStandings(
  games: Game[],
  teamIds: string[],
  classPoints: ClassificationPointsConfig,
  standingsRules?: StandingRule[],
): TournamentStanding[] {
  const nonReserveFinishedGames = games.filter((g) => isResultGame(g) && g.stage !== 'reserve');
  const qualifyingGames = nonReserveFinishedGames.filter((g) => !g.stage || g.stage === 'group');
  const drawOrder = [
    ...new Set(
      [...qualifyingGames]
        .sort((a, b) => a.sequenceNumber - b.sequenceNumber || a.id.localeCompare(b.id))
        .flatMap((g) => [g.teamAId, g.teamBId]),
    ),
  ];

  const rows = accumulateStandingRows(teamIds, qualifyingGames, classPoints);
  const useCustomRules = !!standingsRules && standingsRules.length > 0;

  const standings = rows
    .sort(
      (a, b) =>
        (useCustomRules
          ? compareByRules(a, b, qualifyingGames, rows, standingsRules, classPoints)
          : compareTournamentStandings(a, b, qualifyingGames, rows)) ||
        drawOrder.indexOf(a.teamId) - drawOrder.indexOf(b.teamId),
    )
    .map((standing, index, sorted) => ({
      ...standing,
      position: index + 1,
      tieBreakerReason: useCustomRules
        ? getConfiguredTieBreakerReason(
            standing,
            sorted[index - 1],
            qualifyingGames,
            sorted,
            standingsRules,
            classPoints,
          )
        : getTieBreakerReason(standing, sorted[index - 1], qualifyingGames, sorted),
    }));
  return applyFinalResults(nonReserveFinishedGames, standings);
}

function compareScalarRule(
  a: TournamentStanding,
  b: TournamentStanding,
  rule: Exclude<StandingRule, 'headToHead'>,
): number {
  switch (rule) {
    case 'wins':
      return compareDesc(a.wins, b.wins);
    case 'classificationPoints':
      return compareDesc(a.classificationPoints, b.classificationPoints);
    case 'setAverage':
      return compareDesc(a.setAverage, b.setAverage);
    case 'pointAverage':
      return compareDesc(a.pointAverage, b.pointAverage);
    case 'pointDifference':
      return compareDesc(a.pointDifference, b.pointDifference);
    case 'pointsFor':
      return compareDesc(a.pointsFor, b.pointsFor);
    case 'pointsAgainst':
      return compareAsc(a.pointsAgainst, b.pointsAgainst);
  }
}

function compareStandingRule(
  a: TournamentStanding,
  b: TournamentStanding,
  rule: StandingRule,
  games: Game[],
  rows: TournamentStanding[],
  precedingRules: readonly StandingRule[],
  classPoints: ClassificationPointsConfig,
): number {
  if (rule !== 'headToHead') return compareScalarRule(a, b, rule);

  const tiedGroup = rows.filter((row) =>
    precedingRules.every((prevRule) =>
      prevRule === 'headToHead' ? true : compareScalarRule(a, row, prevRule) === 0,
    ),
  );
  if (tiedGroup.length === 2) {
    return compareHeadToHead(a.teamId, b.teamId, games);
  }
  if (tiedGroup.length >= 3) {
    const tiedIds = new Set(tiedGroup.map((row) => row.teamId));
    const miniGames = games.filter((g) => tiedIds.has(g.teamAId) && tiedIds.has(g.teamBId));
    const miniRows = accumulateStandingRows(
      tiedGroup.map((row) => row.teamId),
      miniGames,
      classPoints,
    );
    const miniById = new Map(miniRows.map((row) => [row.teamId, row]));
    const miniA = miniById.get(a.teamId);
    const miniB = miniById.get(b.teamId);
    if (!miniA || !miniB) return 0;

    for (const miniRule of MINI_TABLE_RULES) {
      if (miniRule === 'headToHead') continue;
      const diff = compareScalarRule(miniA, miniB, miniRule);
      if (diff !== 0) return diff;
    }
  }
  return 0;
}

function compareByRules(
  a: TournamentStanding,
  b: TournamentStanding,
  games: Game[],
  rows: TournamentStanding[],
  standingsRules: readonly StandingRule[],
  classPoints: ClassificationPointsConfig,
): number {
  for (let i = 0; i < standingsRules.length; i++) {
    const diff = compareStandingRule(
      a,
      b,
      standingsRules[i],
      games,
      rows,
      standingsRules.slice(0, i),
      classPoints,
    );
    if (diff !== 0) return diff;
  }
  return 0;
}

function getConfiguredTieBreakerReason(
  current: TournamentStanding,
  previous: TournamentStanding | undefined,
  games: Game[],
  sorted: TournamentStanding[],
  standingsRules: readonly StandingRule[],
  classPoints: ClassificationPointsConfig,
): string | undefined {
  if (!previous) return undefined;
  for (let i = 0; i < standingsRules.length; i++) {
    const rule = standingsRules[i];
    const diff = compareStandingRule(
      previous,
      current,
      rule,
      games,
      sorted,
      standingsRules.slice(0, i),
      classPoints,
    );
    if (diff !== 0) return i === 0 ? undefined : RULE_REASON_LABEL[rule];
  }
  return current.gamesPlayed ? 'ordem de aparição na tabela inicial' : undefined;
}

function compareTournamentStandings(
  a: TournamentStanding,
  b: TournamentStanding,
  games: Game[],
  rows: TournamentStanding[],
) {
  return (
    b.classificationPoints - a.classificationPoints ||
    b.pointDifference - a.pointDifference ||
    // Confronto direto ANTES de vitórias e pontos-pró.
    (rows.filter(
      (row) =>
        row.classificationPoints === a.classificationPoints &&
        row.pointDifference === a.pointDifference,
    ).length === 2
      ? compareHeadToHead(a.teamId, b.teamId, games)
      : 0) ||
    b.wins - a.wins ||
    b.pointsFor - a.pointsFor ||
    a.pointsAgainst - b.pointsAgainst
  );
}

function compareHeadToHead(teamAId: string, teamBId: string, games: Game[]) {
  const direct = games.filter(
    (game) =>
      game.status !== 'cancelled' &&
      ((game.teamAId === teamAId && game.teamBId === teamBId) ||
        (game.teamAId === teamBId && game.teamBId === teamAId)),
  );
  if (direct.length === 0) return 0;
  const aWins = direct.filter((game) => game.winnerTeamId === teamAId).length;
  const bWins = direct.filter((game) => game.winnerTeamId === teamBId).length;
  return bWins - aWins;
}

function getTieBreakerReason(
  current: TournamentStanding,
  previous: TournamentStanding | undefined,
  games: Game[],
  sorted: TournamentStanding[],
) {
  if (!previous) return undefined;
  if (previous.classificationPoints !== current.classificationPoints) return undefined;
  if (previous.pointDifference !== current.pointDifference) return 'saldo de pontos';

  // Confronto direto vem antes de vitórias.
  const tiedGroup = sorted.filter(
    (row) =>
      row.classificationPoints === current.classificationPoints &&
      row.pointDifference === current.pointDifference,
  );
  if (tiedGroup.length === 2 && compareHeadToHead(previous.teamId, current.teamId, games) !== 0) {
    return 'confronto direto';
  }

  if (previous.wins !== current.wins) return 'vitórias';
  if (previous.pointsFor !== current.pointsFor) return 'pontos pro';
  if (previous.pointsAgainst !== current.pointsAgainst) return 'menor número de pontos contra';
  return current.gamesPlayed ? 'ordem de aparição na tabela inicial' : undefined;
}

export function getTournamentProgress(
  games: Game[],
  sessionId: string,
): { total: number; finished: number; remaining: number; isComplete: boolean } {
  const sessionGames = games.filter((g) => g.sessionId === sessionId && g.status !== 'cancelled');
  const total = sessionGames.length;
  const finished = sessionGames.filter(isResultGame).length;
  return {
    total,
    finished,
    remaining: total - finished,
    isComplete: finished === total && total > 0,
  };
}

export function groupGamesByRound(games: Game[]) {
  return [...games]
    .sort(
      (a, b) =>
        (a.round || 0) - (b.round || 0) || (a.sequenceNumber || 0) - (b.sequenceNumber || 0),
    )
    .reduce<Record<number, Game[]>>((acc, game) => {
      const round = game.round || 1;
      acc[round] = acc[round] || [];
      acc[round].push(game);
      return acc;
    }, {});
}

export function isResultGame(game: Game) {
  return game.status === 'finished' || game.status === 'walkover';
}

export function createWalkoverResult(
  game: Game,
  winnerTeamId: string,
  pointsPerGame: number,
  walkoverScore?: WalkoverScoreConfig,
): Game {
  const winnerIsA = winnerTeamId === game.teamAId;
  if (walkoverScore && walkoverScore.setsWon >= 2) {
    const sets = Array.from({ length: walkoverScore.setsWon }, () => ({
      scoreA: winnerIsA ? walkoverScore.setPoints : 0,
      scoreB: winnerIsA ? 0 : walkoverScore.setPoints,
    }));
    return {
      ...game,
      sets,
      scoreA: winnerIsA ? walkoverScore.setPoints : 0,
      scoreB: winnerIsA ? 0 : walkoverScore.setPoints,
      winnerTeamId,
      loserTeamId: winnerIsA ? game.teamBId : game.teamAId,
      status: 'walkover',
      finishedAt: new Date().toISOString(),
      finishReason: 'walkover',
    };
  }
  return {
    ...game,
    scoreA: winnerIsA ? pointsPerGame : 0,
    scoreB: winnerIsA ? 0 : pointsPerGame,
    winnerTeamId,
    loserTeamId: winnerIsA ? game.teamBId : game.teamAId,
    status: 'walkover',
    finishedAt: new Date().toISOString(),
    finishReason: 'walkover',
  };
}

export function calculateTopScorers(pointEvents: PointEvent[]) {
  const stats = new Map<
    string,
    {
      playerId: string;
      totalPoints: number;
      attacks: number;
      blocks: number;
      aces: number;
      counterAttacks: number;
      tips: number;
      opponentErrors: number;
    }
  >();

  pointEvents.forEach((point) => {
    if (!point.playerId) return;
    if (!isCreditedPoint(point)) return;
    const row = stats.get(point.playerId) || {
      playerId: point.playerId,
      totalPoints: 0,
      attacks: 0,
      blocks: 0,
      aces: 0,
      counterAttacks: 0,
      tips: 0,
      opponentErrors: 0,
    };
    row.totalPoints++;
    if (point.skill === 'ataque' || (!point.skill && point.reason === 'attack')) row.attacks++;
    if (point.skill === 'bloqueio' || (!point.skill && point.reason === 'block')) row.blocks++;
    if (point.skill === 'saque' || (!point.skill && point.reason === 'serve_ace')) row.aces++;
    if (point.skill === 'defesa' || (!point.skill && point.reason === 'defense_counterattack')) {
      row.counterAttacks++;
    }
    if (point.skill === 'largada' || (!point.skill && point.reason === 'tip')) row.tips++;
    if (!point.skill && point.reason === 'opponent_error') row.opponentErrors++;
    stats.set(point.playerId, row);
  });

  return [...stats.values()].sort(
    (a, b) => b.totalPoints - a.totalPoints || b.aces - a.aces || b.blocks - a.blocks,
  );
}

export function calculateTournamentMVP(
  pointEvents: PointEvent[],
  teams: Team[],
  players: Player[],
  standings: TournamentStanding[],
): TournamentMVP | null {
  const scorers = calculateTopScorers(pointEvents);
  if (scorers.length === 0) return null;

  const ranked = scorers.map((scorer) => {
    const team = teams.find((t) => t.playerIds.includes(scorer.playerId));
    const standing = standings.find((s) => s.teamId === team?.id);
    const mvpScore =
      scorer.totalPoints + scorer.aces * 0.5 + scorer.blocks * 0.5 + (standing?.wins || 0) * 0.75;
    const reasons: [string, number][] = [
      ['Ataque', scorer.attacks],
      ['Bloqueio', scorer.blocks],
      ['Ace', scorer.aces],
      ['Contra-ataque', scorer.counterAttacks],
      ['Largada', scorer.tips],
    ];
    const topReason = reasons.sort((a, b) => b[1] - a[1])[0]?.[0] || 'Pontos';
    const player = players.find((p) => p.id === scorer.playerId);

    return {
      playerId: scorer.playerId,
      playerName: player?.apelido || player?.nome || 'Atleta',
      teamId: team?.id,
      teamName: team?.name,
      totalPoints: scorer.totalPoints,
      mvpScore,
      topReason,
      teamWinRate: standing?.winRate || 0,
    };
  });

  return ranked.sort((a, b) => b.mvpScore - a.mvpScore || b.totalPoints - a.totalPoints)[0];
}

// ─── Premiação: 7 categorias do campeonato ────────────────────────────────────

export interface AwardWinner {
  playerId: string;
  playerName: string;
  teamName?: string;
  value: number;
}

export interface TournamentAwards {
  mvp?: AwardWinner;
  attack?: AwardWinner; // Melhor Ataque (cortadas + largadas)
  block?: AwardWinner; // Melhor Bloqueio
  serve?: AwardWinner; // Melhor Saque (aces)
  setter?: AwardWinner; // Melhor Levantador (assistências)
  defense?: AwardWinner; // Melhor Defesa (defesas + 🌟 defesa)
  reception?: AwardWinner; // Melhor Passe (🌟 recepção)
}

/**
 * Calcula os vencedores de cada categoria a partir dos eventos do torneio.
 * - Ataque/Bloqueio/Saque/Defesa: pontos conquistados por fundamento.
 * - Levantador: assistências explícitas (`assistPlayerId`).
 * - Defesa: também soma lances 🌟 de defesa.
 * - Passe: só lances 🌟 de recepção (recepção não gera ponto).
 */
export function calculateTournamentAwards(
  pointEvents: PointEvent[],
  players: Player[],
  teams: Team[],
  standings: TournamentStanding[],
): TournamentAwards {
  const nameOf = (id: string) => {
    const p = players.find((x) => x.id === id);
    return p?.apelido || p?.nome || 'Atleta';
  };
  const teamOf = (id: string) => teams.find((t) => t.playerIds.includes(id))?.name;
  const topFrom = (counts: Record<string, number>): AwardWinner | undefined => {
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    if (!top || top[1] <= 0) return undefined;
    return {
      playerId: top[0],
      playerName: nameOf(top[0]),
      teamName: teamOf(top[0]),
      value: top[1],
    };
  };

  const attack: Record<string, number> = {};
  const block: Record<string, number> = {};
  const serve: Record<string, number> = {};
  const setter: Record<string, number> = {};
  const defense: Record<string, number> = {};
  const reception: Record<string, number> = {};
  const bump = (rec: Record<string, number>, id: string) => (rec[id] = (rec[id] || 0) + 1);

  for (const p of pointEvents) {
    // Assistência de levantamento (vale mesmo sem ser ponto; nunca em highlight).
    if (p.assistPlayerId && p.eventKind !== 'highlight') bump(setter, p.assistPlayerId);

    // Lances de destaque: recepção e defesa.
    if (p.eventKind === 'highlight') {
      if (p.playerId && p.skill === 'recepcao') bump(reception, p.playerId);
      if (p.playerId && p.skill === 'defesa') bump(defense, p.playerId);
      continue;
    }

    // Pontos conquistados por fundamento.
    if (!p.playerId || !isCreditedPoint(p)) continue;
    if (
      p.skill === 'ataque' ||
      p.skill === 'largada' ||
      (!p.skill && (p.reason === 'attack' || p.reason === 'tip'))
    )
      bump(attack, p.playerId);
    if (p.skill === 'bloqueio' || (!p.skill && p.reason === 'block')) bump(block, p.playerId);
    if (p.skill === 'saque' || (!p.skill && p.reason === 'serve_ace')) bump(serve, p.playerId);
    if (p.skill === 'defesa' || (!p.skill && p.reason === 'defense_counterattack'))
      bump(defense, p.playerId);
  }

  const mvpRaw = calculateTournamentMVP(pointEvents, teams, players, standings);
  const mvp: AwardWinner | undefined = mvpRaw
    ? {
        playerId: mvpRaw.playerId,
        playerName: mvpRaw.playerName,
        teamName: mvpRaw.teamName,
        value: Math.round(mvpRaw.mvpScore),
      }
    : undefined;

  return {
    mvp,
    attack: topFrom(attack),
    block: topFrom(block),
    serve: topFrom(serve),
    setter: topFrom(setter),
    defense: topFrom(defense),
    reception: topFrom(reception),
  };
}

export function matchTotals(game: Game) {
  const sets = game.sets ?? [];
  const pointsA = sets.length ? sets.reduce((sum, set) => sum + set.scoreA, 0) : (game.scoreA ?? 0);
  const pointsB = sets.length ? sets.reduce((sum, set) => sum + set.scoreB, 0) : (game.scoreB ?? 0);
  const scoreA = sets.length > 1 ? sets.filter((set) => set.scoreA > set.scoreB).length : pointsA;
  const scoreB = sets.length > 1 ? sets.filter((set) => set.scoreB > set.scoreA).length : pointsB;
  return { pointsA, pointsB, scoreA, scoreB, total: pointsA + pointsB };
}

function matchSummary(games: Game[], teams: Team[], closest: boolean) {
  const finished = games
    .filter((g) => g.status === 'finished')
    .map((game) => ({ game, ...matchTotals(game) }));
  if (!finished.length) return 'Nenhum jogo finalizado';
  const [match] = finished.sort((a, b) => {
    if (closest) {
      const diff = Math.abs(a.pointsA - a.pointsB) - Math.abs(b.pointsA - b.pointsB);
      if (diff) return diff;
    }
    return b.total - a.total || a.game.sequenceNumber - b.game.sequenceNumber;
  });
  const tA = teams.find((t) => t.id === match.game.teamAId)?.name || 'Time A';
  const tB = teams.find((t) => t.id === match.game.teamBId)?.name || 'Time B';
  return `${tA} ${match.scoreA} x ${match.scoreB} ${tB} (${match.total} pts)`;
}

export function getHighestScoreMatch(games: Game[], teams: Team[]): string {
  return matchSummary(games, teams, false);
}

export function getMostBalancedMatch(games: Game[], teams: Team[]): string {
  return matchSummary(games, teams, true);
}

export function getLongestWinStreak(games: Game[], teams: Team[]): string {
  const finished = games
    .filter((g) => g.status === 'finished' || g.status === 'walkover')
    .sort((a, b) => (a.sequenceNumber || 0) - (b.sequenceNumber || 0));

  if (finished.length === 0) return 'Nenhuma vitória registrada';

  const currentStreaks: Record<string, number> = {};
  const maxStreaks: Record<string, number> = {};

  teams.forEach((t) => {
    currentStreaks[t.id] = 0;
    maxStreaks[t.id] = 0;
  });

  finished.forEach((g) => {
    const winnerId = g.winnerTeamId;
    const loserId = g.loserTeamId;
    if (!winnerId || !loserId) return;

    currentStreaks[winnerId] = (currentStreaks[winnerId] || 0) + 1;
    if (currentStreaks[winnerId] > (maxStreaks[winnerId] || 0)) {
      maxStreaks[winnerId] = currentStreaks[winnerId];
    }

    currentStreaks[loserId] = 0;
  });

  const sortedStreaks = Object.entries(maxStreaks).sort((a, b) => b[1] - a[1]);

  const topTeamId = sortedStreaks[0]?.[0];
  const topStreakVal = sortedStreaks[0]?.[1] || 0;

  if (topStreakVal === 0) return 'Nenhuma sequência de vitórias';

  const teamName = teams.find((t) => t.id === topTeamId)?.name || 'Time';
  return `${teamName} (${topStreakVal} vitória${topStreakVal > 1 ? 's' : ''} consecutiva${topStreakVal > 1 ? 's' : ''})`;
}

export function generateKnockoutSchedule(teamIds: string[]): ScheduledTournamentMatch[] {
  const n = teamIds.length;
  if (n <= 1) return [];

  const matches: ScheduledTournamentMatch[] = [];

  if (n === 2) {
    matches.push({
      round: 1,
      teamAId: teamIds[0],
      teamBId: teamIds[1],
      stage: 'final',
    });
  } else if (n === 3) {
    matches.push({
      round: 1,
      teamAId: teamIds[1],
      teamBId: teamIds[2],
      stage: 'semifinal',
    });
    matches.push({
      round: 2,
      teamAId: teamIds[0],
      teamBId: 'winner:1',
      stage: 'final',
    });
  } else if (n === 4) {
    matches.push({
      round: 1,
      teamAId: teamIds[0],
      teamBId: teamIds[3],
      stage: 'semifinal',
    });
    matches.push({
      round: 1,
      teamAId: teamIds[1],
      teamBId: teamIds[2],
      stage: 'semifinal',
    });
    matches.push({
      round: 2,
      teamAId: 'loser:1',
      teamBId: 'loser:2',
      stage: 'third_place',
    });
    matches.push({
      round: 2,
      teamAId: 'winner:1',
      teamBId: 'winner:2',
      stage: 'final',
    });
  } else if (n === 5) {
    matches.push({
      round: 1,
      teamAId: teamIds[3],
      teamBId: teamIds[4],
      stage: 'group',
    });
    matches.push({
      round: 2,
      teamAId: teamIds[0],
      teamBId: 'winner:1',
      stage: 'semifinal',
    });
    matches.push({
      round: 2,
      teamAId: teamIds[1],
      teamBId: teamIds[2],
      stage: 'semifinal',
    });
    matches.push({
      round: 3,
      teamAId: 'loser:2',
      teamBId: 'loser:3',
      stage: 'third_place',
    });
    matches.push({
      round: 3,
      teamAId: 'winner:2',
      teamBId: 'winner:3',
      stage: 'final',
    });
  } else if (n === 6) {
    matches.push({
      round: 1,
      teamAId: teamIds[2],
      teamBId: teamIds[5],
      stage: 'group',
    });
    matches.push({
      round: 1,
      teamAId: teamIds[3],
      teamBId: teamIds[4],
      stage: 'group',
    });
    matches.push({
      round: 2,
      teamAId: teamIds[0],
      teamBId: 'winner:2',
      stage: 'semifinal',
    });
    matches.push({
      round: 2,
      teamAId: teamIds[1],
      teamBId: 'winner:1',
      stage: 'semifinal',
    });
    matches.push({
      round: 3,
      teamAId: 'loser:3',
      teamBId: 'loser:4',
      stage: 'third_place',
    });
    matches.push({
      round: 3,
      teamAId: 'winner:3',
      teamBId: 'winner:4',
      stage: 'final',
    });
  } else if (n === 7) {
    matches.push({
      round: 1,
      teamAId: teamIds[1],
      teamBId: teamIds[6],
      stage: 'group',
    });
    matches.push({
      round: 1,
      teamAId: teamIds[2],
      teamBId: teamIds[5],
      stage: 'group',
    });
    matches.push({
      round: 1,
      teamAId: teamIds[3],
      teamBId: teamIds[4],
      stage: 'group',
    });
    matches.push({
      round: 2,
      teamAId: teamIds[0],
      teamBId: 'winner:3',
      stage: 'semifinal',
    });
    matches.push({
      round: 2,
      teamAId: 'winner:1',
      teamBId: 'winner:2',
      stage: 'semifinal',
    });
    matches.push({
      round: 3,
      teamAId: 'loser:4',
      teamBId: 'loser:5',
      stage: 'third_place',
    });
    matches.push({
      round: 3,
      teamAId: 'winner:4',
      teamBId: 'winner:5',
      stage: 'final',
    });
  } else if (n === 8) {
    matches.push({
      round: 1,
      teamAId: teamIds[0],
      teamBId: teamIds[7],
      stage: 'group',
    });
    matches.push({
      round: 1,
      teamAId: teamIds[1],
      teamBId: teamIds[6],
      stage: 'group',
    });
    matches.push({
      round: 1,
      teamAId: teamIds[2],
      teamBId: teamIds[5],
      stage: 'group',
    });
    matches.push({
      round: 1,
      teamAId: teamIds[3],
      teamBId: teamIds[4],
      stage: 'group',
    });
    matches.push({
      round: 2,
      teamAId: 'winner:1',
      teamBId: 'winner:4',
      stage: 'semifinal',
    });
    matches.push({
      round: 2,
      teamAId: 'winner:2',
      teamBId: 'winner:3',
      stage: 'semifinal',
    });
    matches.push({
      round: 3,
      teamAId: 'loser:5',
      teamBId: 'loser:6',
      stage: 'third_place',
    });
    matches.push({
      round: 3,
      teamAId: 'winner:5',
      teamBId: 'winner:6',
      stage: 'final',
    });
  }

  return matches;
}

export function generateGroupsKnockoutSchedule(teamIds: string[]): ScheduledTournamentMatch[] {
  const groupATeamIds = teamIds.filter((_, idx) => idx % 2 === 0);
  const groupBTeamIds = teamIds.filter((_, idx) => idx % 2 === 1);

  const schedA = generateRoundRobinSchedule(groupATeamIds).map((m) => ({
    ...m,
    groupId: 'A',
    stage: 'group' as const,
  }));
  const schedB = generateRoundRobinSchedule(groupBTeamIds).map((m) => ({
    ...m,
    groupId: 'B',
    stage: 'group' as const,
  }));

  const groupStageMatches = [...schedA, ...schedB].sort((a, b) => a.round - b.round);
  const maxGroupRound = Math.max(...groupStageMatches.map((m) => m.round), 0);

  const sfRound = maxGroupRound + 1;
  const fRound = maxGroupRound + 2;
  const sf1Seq = groupStageMatches.length + 1;
  const sf2Seq = groupStageMatches.length + 2;

  const sf1: ScheduledTournamentMatch = {
    round: sfRound,
    teamAId: 'group:A:1',
    teamBId: 'group:B:2',
    stage: 'semifinal',
  };
  const sf2: ScheduledTournamentMatch = {
    round: sfRound,
    teamAId: 'group:B:1',
    teamBId: 'group:A:2',
    stage: 'semifinal',
  };

  const thirdPlace: ScheduledTournamentMatch = {
    round: fRound,
    teamAId: `loser:${sf1Seq}`,
    teamBId: `loser:${sf2Seq}`,
    stage: 'third_place',
  };
  const finalMatch: ScheduledTournamentMatch = {
    round: fRound,
    teamAId: `winner:${sf1Seq}`,
    teamBId: `winner:${sf2Seq}`,
    stage: 'final',
  };

  return [...groupStageMatches, sf1, sf2, thirdPlace, finalMatch];
}

function resolvePlaceholder(
  placeholder: string,
  gameBySeq: Map<number, Game>,
  sessionGames: Game[],
  config: TournamentConfig,
  classPoints: any,
): string | null {
  if (!placeholder) return null;

  if (placeholder.startsWith('winner:') || placeholder.startsWith('loser:')) {
    const parts = placeholder.split(':');
    const type = parts[0];
    const seqNum = parseInt(parts[1], 10);
    const targetGame = gameBySeq.get(seqNum);
    if (!targetGame) return null;
    if (targetGame.status === 'finished' || targetGame.status === 'walkover') {
      return type === 'winner' ? targetGame.winnerTeamId || null : targetGame.loserTeamId || null;
    }
    return null;
  }

  if (placeholder.startsWith('group:')) {
    const parts = placeholder.split(':');
    if (parts.length !== 3) return null;
    const groupId = parts[1];
    const pos = parseInt(parts[2], 10);
    if (isNaN(pos)) return null;

    const group = config.groups?.find((g) => g.id === groupId);
    if (!group) return null;

    const groupGames = sessionGames.filter(
      (g) => g.groupId === groupId && g.status !== 'cancelled',
    );
    const allFinished =
      groupGames.length > 0 &&
      groupGames.every((g) => g.status === 'finished' || g.status === 'walkover');

    if (allFinished) {
      const standings = calculateTournamentStandings(groupGames, group.teamIds, classPoints);
      return standings[pos - 1]?.teamId || null;
    }
    return null;
  }

  // Playoff do round-robin: 'rank:N' = N-ésimo colocado da classificação geral.
  if (placeholder.startsWith('rank:')) {
    const pos = parseInt(placeholder.split(':')[1], 10);
    if (isNaN(pos)) return null;

    const groupGames = sessionGames.filter(
      (g) => (g.stage === 'group' || !g.stage) && g.status !== 'cancelled',
    );
    const allFinished =
      groupGames.length > 0 &&
      groupGames.every((g) => g.status === 'finished' || g.status === 'walkover');
    if (!allFinished) return null;

    const allTeamIds = [...new Set(groupGames.flatMap((g) => [g.teamAId, g.teamBId]))];
    const standings = calculateTournamentStandings(groupGames, allTeamIds, classPoints);
    return standings[pos - 1]?.teamId ?? null;
  }

  return null;
}

export function propagateKnockoutResults(
  games: Game[],
  sessionId: string,
  config: TournamentConfig,
): Game[] {
  let currentGames = [...games];
  let changed = true;
  let iterations = 0;

  const classPoints = config.classificationPoints || { win: 3, loss: 0 };

  while (changed && iterations < 10) {
    changed = false;
    iterations++;

    const sessionGames = currentGames.filter((g) => g.sessionId === sessionId);
    const gameBySeq = new Map<number, Game>();
    sessionGames.forEach((g) => {
      gameBySeq.set(g.sequenceNumber, g);
    });

    currentGames = currentGames.map((g) => {
      if (
        g.sessionId !== sessionId ||
        g.status === 'finished' ||
        g.status === 'walkover' ||
        g.status === 'cancelled'
      )
        return g;

      const origA = g.metadata?.originalTeamAId;
      const origB = g.metadata?.originalTeamBId;
      let nextTeamA = g.teamAId;
      let nextTeamB = g.teamBId;

      if (g.status !== 'scheduled' && nextTeamA !== origA && nextTeamB !== origB) return g;
      if (origA) {
        const resolved = resolvePlaceholder(origA, gameBySeq, sessionGames, config, classPoints);
        const expected = resolved || origA;
        if (nextTeamA !== expected) {
          nextTeamA = expected;
          changed = true;
        }
      }
      if (origB) {
        const resolved = resolvePlaceholder(origB, gameBySeq, sessionGames, config, classPoints);
        const expected = resolved || origB;
        if (nextTeamB !== expected) {
          nextTeamB = expected;
          changed = true;
        }
      }

      if (nextTeamA !== g.teamAId || nextTeamB !== g.teamBId) {
        return {
          ...g,
          teamAId: nextTeamA,
          teamBId: nextTeamB,
        };
      }
      return g;
    });
  }

  return currentGames;
}

export function getTeamDisplayName(teamId: string, teams: Team[]): string {
  if (!teamId) return 'Time';
  const found = teams.find((t) => t.id === teamId);
  if (found) return found.name;

  if (teamId.startsWith('winner:')) {
    const seq = teamId.split(':')[1];
    return `Vencedor Jogo ${seq}`;
  }
  if (teamId.startsWith('loser:')) {
    const seq = teamId.split(':')[1];
    return `Perdedor Jogo ${seq}`;
  }
  if (teamId.startsWith('group:')) {
    const parts = teamId.split(':');
    const groupName = parts[1];
    const pos = parts[2];
    return `${pos}º Colocado Grupo ${groupName}`;
  }

  if (teamId.startsWith('rank:')) {
    return `${teamId.split(':')[1]}º Colocado`;
  }

  return 'Time';
}

function applyFinalResults(games: Game[], standings: TournamentStanding[]): TournamentStanding[] {
  const finalMatch = games.find(
    (g) => g.stage === 'final' && (g.status === 'finished' || g.status === 'walkover'),
  );
  const thirdPlaceMatch = games.find(
    (g) => g.stage === 'third_place' && (g.status === 'finished' || g.status === 'walkover'),
  );

  if (!finalMatch?.winnerTeamId) return standings;

  const firstId = finalMatch.winnerTeamId;
  const secondId = finalMatch.loserTeamId;
  const thirdId = thirdPlaceMatch?.winnerTeamId;
  const fourthId = thirdPlaceMatch?.loserTeamId;

  const order = [firstId, secondId, thirdId, fourthId].filter((id) => !!id) as string[];

  const sorted = [...standings].sort((a, b) => {
    const indexA = order.indexOf(a.teamId);
    const indexB = order.indexOf(b.teamId);

    if (indexA !== -1 && indexB !== -1) return indexA - indexB;
    if (indexA !== -1) return -1;
    if (indexB !== -1) return 1;

    return standings.indexOf(a) - standings.indexOf(b);
  });

  return sorted.map((s, idx) => ({ ...s, position: idx + 1, tieBreakerReason: undefined }));
}
