import { appOk, productError, type AppResult } from '../application/appResult';
import type {
  ChampionshipRecurrenceRule,
  ChampionshipRegulation,
  ChampionshipRound,
  ChampionshipRoundStage,
} from '../shared/types/session';
import { generateRoundDates } from './championship';
import { generateTournamentSchedule } from './tournament';

export const PRESET_LEAGUE_9_WEEKS_REGULATION: ChampionshipRegulation = {
  setTargets: [25, 25, 15],
  tieBreakMethod: 'direct_3',
  gamesPerWeek: 2,
  slotTimes: ['20:00', '21:05'],
  preventConsecutiveByes: true,
  includeReserveSlot: true,
  playoffs: {
    enabled: true,
    thirdPlace: true,
    final: true,
  },
  standingsRules: ['wins', 'classificationPoints', 'setAverage', 'pointAverage', 'headToHead'],
  walkoverScore: {
    setsWon: 2,
    setPoints: 25,
  },
};

export const PRESET_LEAGUE_9_WEEKS_POINTS = {
  win: 3,
  loss: 0,
  win20: 3,
  loss02: 0,
  win21: 2,
  loss12: 1,
  walkoverWin: 3,
  walkoverLoss: 0,
} as const;

export interface GeneratedChampionshipRound {
  round: number;
  slotIndex: number;
  stage: ChampionshipRoundStage;
  teamAId: string | null;
  teamBId: string | null;
  seedA?: number;
  seedB?: number;
  label?: string;
  scheduledDate: string;
  skipped: false;
}

interface MatchPair {
  a: number;
  b: number;
}

const MAX_SOLVER_STEPS = 250_000;
const RESERVE_SLOT_LABEL = 'Janela reserva / Jogo das Estrelas';
const THIRD_PLACE_LABEL = 'Disputa de 3º Lugar';
const FINAL_LABEL = 'Grande Final';

export function getWeekByeTeamIds(
  allTeamIds: string[],
  weekRounds: Pick<ChampionshipRound, 'stage' | 'teamAId' | 'teamBId'>[],
): string[] {
  const playing = new Set<string>();
  for (const round of weekRounds) {
    if (round.stage && round.stage !== 'group') continue;
    if (round.teamAId) playing.add(round.teamAId);
    if (round.teamBId) playing.add(round.teamBId);
  }
  return allTeamIds.filter((id) => !playing.has(id));
}

function buildMatches(
  teamCount: number,
  format: 'round_robin' | 'double_round_robin',
): MatchPair[] {
  const firstLeg: MatchPair[] = [];
  for (let i = 0; i < teamCount; i++) {
    for (let j = i + 1; j < teamCount; j++) {
      firstLeg.push({ a: i, b: j });
    }
  }
  if (format === 'round_robin') {
    return firstLeg;
  }
  const secondLeg = firstLeg.map((match) => ({ a: match.b, b: match.a }));
  return [...firstLeg, ...secondLeg];
}

function solveWeeklyMatches(
  teamCount: number,
  matches: MatchPair[],
  weekCaps: number[],
  gamesPerWeek: number,
  preventConsecutiveByes: boolean,
): number[][] | null {
  const qualifyingWeeks = weekCaps.length;
  if (preventConsecutiveByes && qualifyingWeeks >= 2) {
    if (4 * gamesPerWeek <= teamCount) return null;
    if (teamCount - 2 * weekCaps[qualifyingWeeks - 2] > 2 * weekCaps[qualifyingWeeks - 1]) {
      return null;
    }
  }

  const incidentMatches: number[][] = Array.from({ length: teamCount }, () => []);
  const remDegree = new Uint8Array(teamCount);
  for (let i = 0; i < matches.length; i++) {
    const { a, b } = matches[i];
    incidentMatches[a].push(i);
    incidentMatches[b].push(i);
    remDegree[a]++;
    remDegree[b]++;
  }

  const matchUsed = new Uint8Array(matches.length);
  const weekMatches: number[][] = Array.from({ length: qualifyingWeeks }, () => []);
  let steps = 0;

  function applyMatch(idx: number, usedInWeek: Uint8Array) {
    const { a, b } = matches[idx];
    matchUsed[idx] = 1;
    usedInWeek[a] = 1;
    usedInWeek[b] = 1;
    remDegree[a]--;
    remDegree[b]--;
  }

  function undoMatch(idx: number, usedInWeek: Uint8Array) {
    const { a, b } = matches[idx];
    matchUsed[idx] = 0;
    usedInWeek[a] = 0;
    usedInWeek[b] = 0;
    remDegree[a]++;
    remDegree[b]++;
  }

  function fillFreeSlots(
    week: number,
    cap: number,
    slot: number,
    usedInWeek: Uint8Array,
    candidates: number[],
    startPos: number,
  ): boolean {
    if (++steps > MAX_SOLVER_STEPS) return false;
    if (slot === cap) {
      const nextBye = new Uint8Array(teamCount);
      for (let t = 0; t < teamCount; t++) {
        nextBye[t] = usedInWeek[t] ? 0 : 1;
      }
      return solveWeek(week + 1, nextBye);
    }

    const needed = cap - slot;
    for (let i = startPos; i < candidates.length; i++) {
      if (candidates.length - i < needed) break;
      const idx = candidates[i];
      const { a, b } = matches[idx];
      if (usedInWeek[a] || usedInWeek[b]) continue;

      applyMatch(idx, usedInWeek);
      weekMatches[week].push(idx);
      if (fillFreeSlots(week, cap, slot + 1, usedInWeek, candidates, i + 1)) return true;
      weekMatches[week].pop();
      undoMatch(idx, usedInWeek);

      if (steps > MAX_SOLVER_STEPS) return false;
    }
    return false;
  }

  function fillWeek(
    week: number,
    cap: number,
    slot: number,
    usedInWeek: Uint8Array,
    mandatory: Uint8Array,
    remainingMandatory: number,
  ): boolean {
    if (++steps > MAX_SOLVER_STEPS) return false;
    const slotsLeft = cap - slot;
    if (remainingMandatory > 2 * slotsLeft) return false;

    if (slot === cap) {
      const nextBye = new Uint8Array(teamCount);
      for (let t = 0; t < teamCount; t++) {
        nextBye[t] = usedInWeek[t] ? 0 : 1;
      }
      return solveWeek(week + 1, nextBye);
    }

    if (remainingMandatory === 0) {
      const candidates: number[] = [];
      for (let i = 0; i < matches.length; i++) {
        if (matchUsed[i]) continue;
        const { a, b } = matches[i];
        if (usedInWeek[a] || usedInWeek[b]) continue;
        candidates.push(i);
      }
      candidates.sort((x, y) => {
        const degDiff =
          remDegree[matches[y].a] +
          remDegree[matches[y].b] -
          (remDegree[matches[x].a] + remDegree[matches[x].b]);
        return degDiff !== 0 ? degDiff : x - y;
      });
      return fillFreeSlots(week, cap, slot, usedInWeek, candidates, 0);
    }

    let chosenTeam = -1;
    let chosenOptions: number[] = [];
    for (let t = 0; t < teamCount; t++) {
      if (!mandatory[t] || usedInWeek[t]) continue;
      const options: number[] = [];
      for (const idx of incidentMatches[t]) {
        if (matchUsed[idx]) continue;
        const { a, b } = matches[idx];
        const opp = a === t ? b : a;
        if (!usedInWeek[opp]) options.push(idx);
      }
      if (options.length === 0) return false;
      if (chosenTeam === -1 || options.length < chosenOptions.length) {
        chosenTeam = t;
        chosenOptions = options;
        if (options.length === 1) break;
      }
    }

    chosenOptions.sort((x, y) => {
      const oppX = matches[x].a === chosenTeam ? matches[x].b : matches[x].a;
      const oppY = matches[y].a === chosenTeam ? matches[y].b : matches[y].a;
      const degDiff = remDegree[oppY] - remDegree[oppX];
      return degDiff !== 0 ? degDiff : x - y;
    });

    for (const idx of chosenOptions) {
      const { a, b } = matches[idx];
      const covered = (mandatory[a] ? 1 : 0) + (mandatory[b] ? 1 : 0);
      applyMatch(idx, usedInWeek);
      weekMatches[week].push(idx);
      if (fillWeek(week, cap, slot + 1, usedInWeek, mandatory, remainingMandatory - covered)) {
        return true;
      }
      weekMatches[week].pop();
      undoMatch(idx, usedInWeek);

      if (steps > MAX_SOLVER_STEPS) return false;
    }

    return false;
  }

  function solveWeek(week: number, prevBye: Uint8Array): boolean {
    if (week === qualifyingWeeks) return true;
    const remWeeks = qualifyingWeeks - week;
    const cap = weekCaps[week];
    const mandatory = new Uint8Array(teamCount);
    let mandatoryCount = 0;

    for (let t = 0; t < teamCount; t++) {
      if (remDegree[t] > remWeeks) return false;
      const mustPlay = (preventConsecutiveByes && prevBye[t] === 1) || remDegree[t] === remWeeks;
      if (mustPlay) {
        if (remDegree[t] === 0) return false;
        mandatory[t] = 1;
        mandatoryCount++;
      }
    }

    if (mandatoryCount > 2 * cap) return false;
    return fillWeek(week, cap, 0, new Uint8Array(teamCount), mandatory, mandatoryCount);
  }

  return solveWeek(0, new Uint8Array(teamCount)) ? weekMatches : null;
}

function getPermutations(items: number[]): number[][] {
  if (items.length <= 1) return [items];
  const result: number[][] = [];
  for (let i = 0; i < items.length; i++) {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)];
    for (const perm of getPermutations(rest)) {
      result.push([items[i], ...perm]);
    }
  }
  return result;
}

function scoreSlotAssignment(
  teamCount: number,
  slotCount: number,
  counts: number[][],
): { maxImbalance: number; sumSquares: number } {
  let maxImbalance = 0;
  let sumSquares = 0;
  for (let t = 0; t < teamCount; t++) {
    let minC = counts[t][0];
    let maxC = counts[t][0];
    for (let s = 0; s < slotCount; s++) {
      const value = counts[t][s];
      if (value < minC) minC = value;
      if (value > maxC) maxC = value;
      sumSquares += value * value;
    }
    const imbalance = maxC - minC;
    if (imbalance > maxImbalance) maxImbalance = imbalance;
  }
  return { maxImbalance, sumSquares };
}

function assignBalancedSlots(
  teamCount: number,
  matches: MatchPair[],
  weekMatches: number[][],
  gamesPerWeek: number,
): number[][] {
  const ordered: number[][] = weekMatches.map((list) => [...list]);
  const counts: number[][] = Array.from({ length: teamCount }, () =>
    Array.from({ length: gamesPerWeek }, () => 0),
  );

  const weekOrder = weekMatches
    .map((_, week) => week)
    .sort((a, b) => {
      const aPartial = weekMatches[a].length < gamesPerWeek ? 0 : 1;
      const bPartial = weekMatches[b].length < gamesPerWeek ? 0 : 1;
      return aPartial - bPartial || a - b;
    });

  for (const week of weekOrder) {
    const weekList = weekMatches[week];
    const k = weekList.length;
    if (k <= 1) {
      for (let s = 0; s < k; s++) {
        const { a, b } = matches[weekList[s]];
        counts[a][s]++;
        counts[b][s]++;
      }
      continue;
    }

    if (k <= 4) {
      let bestPerm = weekList;
      let bestMax = Infinity;
      let bestSq = Infinity;

      for (const perm of getPermutations(weekList)) {
        for (let s = 0; s < k; s++) {
          const { a, b } = matches[perm[s]];
          counts[a][s]++;
          counts[b][s]++;
        }
        const { maxImbalance, sumSquares } = scoreSlotAssignment(teamCount, gamesPerWeek, counts);
        if (maxImbalance < bestMax || (maxImbalance === bestMax && sumSquares < bestSq)) {
          bestMax = maxImbalance;
          bestSq = sumSquares;
          bestPerm = perm;
        }
        for (let s = 0; s < k; s++) {
          const { a, b } = matches[perm[s]];
          counts[a][s]--;
          counts[b][s]--;
        }
      }

      ordered[week] = bestPerm;
      for (let s = 0; s < k; s++) {
        const { a, b } = matches[bestPerm[s]];
        counts[a][s]++;
        counts[b][s]++;
      }
    } else {
      const remaining = [...weekList];
      const chosen: number[] = [];
      for (let s = 0; s < k; s++) {
        let bestIdx = 0;
        let bestPeak = Infinity;
        let bestSum = Infinity;
        for (let i = 0; i < remaining.length; i++) {
          const { a, b } = matches[remaining[i]];
          const peak = Math.max(counts[a][s], counts[b][s]);
          const sum = counts[a][s] + counts[b][s];
          if (peak < bestPeak || (peak === bestPeak && sum < bestSum)) {
            bestPeak = peak;
            bestSum = sum;
            bestIdx = i;
          }
        }
        const matchIdx = remaining.splice(bestIdx, 1)[0];
        chosen.push(matchIdx);
        const { a, b } = matches[matchIdx];
        counts[a][s]++;
        counts[b][s]++;
      }
      ordered[week] = chosen;
    }
  }

  return ordered;
}

function combineWeekDateWithSlotTime(weekDate: string, slotTime: string): string {
  const datePart = weekDate.split('T')[0];
  return `${datePart}T${slotTime}`;
}

export function generateChampionshipSchedule(input: {
  teamIds: string[];
  format: 'round_robin' | 'double_round_robin';
  recurrenceRule: ChampionshipRecurrenceRule;
  regulation?: ChampionshipRegulation;
}): AppResult<GeneratedChampionshipRound[]> {
  if (input.teamIds.length < 2) {
    return productError('invalid_input', 'Uma liga precisa de pelo menos 2 times.');
  }

  const regulation = input.regulation;
  if (regulation?.gamesPerWeek === undefined) {
    const schedule = generateTournamentSchedule(input.teamIds, input.format);
    const roundCount = Math.max(...schedule.map((m) => m.round), 0);
    const dates = generateRoundDates(input.recurrenceRule, roundCount);

    if (dates.length !== roundCount) {
      return productError(
        'invalid_input',
        'A recorrência informada não cobre todas as rodadas da liga.',
      );
    }

    const slotCountByRound = new Map<number, number>();
    const rounds: GeneratedChampionshipRound[] = schedule.map((match) => {
      const slotIndex = (slotCountByRound.get(match.round) ?? 0) + 1;
      slotCountByRound.set(match.round, slotIndex);
      return {
        round: match.round,
        slotIndex,
        stage: 'group',
        teamAId: match.teamAId,
        teamBId: match.teamBId,
        scheduledDate: dates[match.round - 1],
        skipped: false,
      };
    });

    return appOk(rounds);
  }

  const gamesPerWeek = regulation.gamesPerWeek;
  if (
    !Number.isInteger(gamesPerWeek) ||
    gamesPerWeek < 1 ||
    2 * gamesPerWeek > input.teamIds.length
  ) {
    return productError(
      'invalid_input',
      'A quantidade de jogos por noite deve ser de pelo menos 1 e comportar equipes distintas.',
    );
  }

  const matches = buildMatches(input.teamIds.length, input.format);
  const qualifyingWeeks = Math.ceil(matches.length / gamesPerWeek);
  const lastWeekUsed = matches.length % gamesPerWeek || gamesPerWeek;
  const weekCaps = Array.from({ length: qualifyingWeeks }, (_, idx) =>
    idx === qualifyingWeeks - 1 ? lastWeekUsed : gamesPerWeek,
  );

  const solvedWeeks = solveWeeklyMatches(
    input.teamIds.length,
    matches,
    weekCaps,
    gamesPerWeek,
    Boolean(regulation.preventConsecutiveByes),
  );

  if (!solvedWeeks) {
    return productError(
      'invalid_input',
      'Não é possível montar um calendário sem folgas consecutivas com essa quantidade de equipes e jogos por noite.',
    );
  }

  const orderedWeeks = assignBalancedSlots(
    input.teamIds.length,
    matches,
    solvedWeeks,
    gamesPerWeek,
  );

  const slotTimes =
    regulation.slotTimes && regulation.slotTimes.length > 0
      ? regulation.slotTimes
      : [input.recurrenceRule.time];

  const includeReserveSlot = Boolean(regulation.includeReserveSlot);
  const hasRemainderSlot = matches.length % gamesPerWeek !== 0;
  const reserveExtraWeek = includeReserveSlot && !hasRemainderSlot ? 1 : 0;

  const hasThirdPlace = Boolean(
    regulation.playoffs?.enabled && regulation.playoffs.thirdPlace && input.teamIds.length >= 4,
  );
  const hasFinal = Boolean(regulation.playoffs?.enabled && regulation.playoffs.final);
  const playoffsExtraWeek = hasThirdPlace || hasFinal ? 1 : 0;

  const totalWeeks = qualifyingWeeks + reserveExtraWeek + playoffsExtraWeek;
  const weekDates = generateRoundDates(
    { ...input.recurrenceRule, time: slotTimes[0] || input.recurrenceRule.time },
    totalWeeks,
  );

  if (weekDates.length !== totalWeeks) {
    return productError(
      'invalid_input',
      'A recorrência informada não cobre todas as semanas da liga.',
    );
  }

  const slotTimeFor = (slotIndex: number) => slotTimes[slotIndex - 1] ?? input.recurrenceRule.time;
  const rounds: GeneratedChampionshipRound[] = [];

  for (let w = 0; w < qualifyingWeeks; w++) {
    const roundNumber = w + 1;
    const weekDate = weekDates[w];
    const weekList = orderedWeeks[w];
    for (let s = 0; s < weekList.length; s++) {
      const slotIndex = s + 1;
      const match = matches[weekList[s]];
      rounds.push({
        round: roundNumber,
        slotIndex,
        stage: 'group',
        teamAId: input.teamIds[match.a],
        teamBId: input.teamIds[match.b],
        scheduledDate: combineWeekDateWithSlotTime(weekDate, slotTimeFor(slotIndex)),
        skipped: false,
      });
    }

    if (includeReserveSlot && w === qualifyingWeeks - 1 && hasRemainderSlot) {
      for (let slotIndex = weekList.length + 1; slotIndex <= gamesPerWeek; slotIndex++) {
        rounds.push({
          round: roundNumber,
          slotIndex,
          stage: 'reserve',
          teamAId: null,
          teamBId: null,
          label: RESERVE_SLOT_LABEL,
          scheduledDate: combineWeekDateWithSlotTime(weekDate, slotTimeFor(slotIndex)),
          skipped: false,
        });
      }
    }
  }

  if (reserveExtraWeek === 1) {
    const roundNumber = qualifyingWeeks + 1;
    rounds.push({
      round: roundNumber,
      slotIndex: 1,
      stage: 'reserve',
      teamAId: null,
      teamBId: null,
      label: RESERVE_SLOT_LABEL,
      scheduledDate: combineWeekDateWithSlotTime(weekDates[roundNumber - 1], slotTimeFor(1)),
      skipped: false,
    });
  }

  if (playoffsExtraWeek === 1) {
    const roundNumber = qualifyingWeeks + reserveExtraWeek + 1;
    const weekDate = weekDates[roundNumber - 1];
    if (hasThirdPlace) {
      rounds.push({
        round: roundNumber,
        slotIndex: 1,
        stage: 'third_place',
        teamAId: null,
        teamBId: null,
        seedA: 3,
        seedB: 4,
        label: THIRD_PLACE_LABEL,
        scheduledDate: combineWeekDateWithSlotTime(weekDate, slotTimeFor(1)),
        skipped: false,
      });
    }
    if (hasFinal) {
      const slotIndex = hasThirdPlace ? 2 : 1;
      const time = slotTimes[slotIndex - 1] ?? slotTimes[0] ?? input.recurrenceRule.time;
      rounds.push({
        round: roundNumber,
        slotIndex,
        stage: 'final',
        teamAId: null,
        teamBId: null,
        seedA: 1,
        seedB: 2,
        label: FINAL_LABEL,
        scheduledDate: combineWeekDateWithSlotTime(weekDate, time),
        skipped: false,
      });
    }
  }

  return appOk(rounds);
}
