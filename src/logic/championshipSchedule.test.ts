import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRESET_LEAGUE_9_WEEKS_POINTS,
  PRESET_LEAGUE_9_WEEKS_REGULATION,
  generateChampionshipSchedule,
  getWeekByeTeamIds,
  type GeneratedChampionshipRound,
} from './championshipSchedule';
import { generateRoundDates } from './championship';
import { generateTournamentSchedule } from './tournament';

function groupByWeek(rounds: GeneratedChampionshipRound[]) {
  const map = new Map<number, GeneratedChampionshipRound[]>();
  for (const r of rounds) {
    const list = map.get(r.round) ?? [];
    list.push(r);
    map.set(r.round, list);
  }
  return map;
}

function assertValidQualifyingSchedule(
  rounds: GeneratedChampionshipRound[],
  teamIds: string[],
  format: 'round_robin' | 'double_round_robin',
  qualifyingWeeks: number,
  checkNoConsecutiveByes: boolean,
) {
  const groupRounds = rounds.filter((r) => r.stage === 'group');
  const expectedMatches =
    format === 'round_robin'
      ? (teamIds.length * (teamIds.length - 1)) / 2
      : teamIds.length * (teamIds.length - 1);
  assert.equal(groupRounds.length, expectedMatches);

  const pairCounts = new Map<string, number>();
  const matchesPerTeam = new Map<string, number>(teamIds.map((id) => [id, 0]));

  for (const r of groupRounds) {
    assert.ok(r.teamAId && r.teamBId);
    assert.notEqual(r.teamAId, r.teamBId);
    const key =
      format === 'round_robin'
        ? [r.teamAId, r.teamBId].sort().join('|')
        : `${r.teamAId}>${r.teamBId}`;
    pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
    matchesPerTeam.set(r.teamAId, (matchesPerTeam.get(r.teamAId) ?? 0) + 1);
    matchesPerTeam.set(r.teamBId, (matchesPerTeam.get(r.teamBId) ?? 0) + 1);
  }

  assert.equal(pairCounts.size, expectedMatches);
  for (const count of pairCounts.values()) {
    assert.equal(count, 1);
  }

  const expectedGamesPerTeam =
    format === 'round_robin' ? teamIds.length - 1 : 2 * (teamIds.length - 1);
  for (const id of teamIds) {
    assert.equal(matchesPerTeam.get(id), expectedGamesPerTeam);
  }

  const byWeek = groupByWeek(rounds);
  let previousByes = new Set<string>();

  for (let week = 1; week <= qualifyingWeeks; week++) {
    const weekRounds = byWeek.get(week) ?? [];
    const weekGroupRounds = weekRounds.filter((r) => r.stage === 'group');
    const seen = new Set<string>();
    for (const r of weekGroupRounds) {
      assert.ok(r.teamAId && r.teamBId);
      assert.equal(seen.has(r.teamAId), false, `week ${week} duplicate team ${r.teamAId}`);
      assert.equal(seen.has(r.teamBId), false, `week ${week} duplicate team ${r.teamBId}`);
      seen.add(r.teamAId);
      seen.add(r.teamBId);
    }

    const byes = getWeekByeTeamIds(teamIds, weekRounds);
    if (checkNoConsecutiveByes) {
      for (const id of byes) {
        assert.equal(
          previousByes.has(id),
          false,
          `team ${id} had consecutive byes in weeks ${week - 1} and ${week}`,
        );
      }
    }
    previousByes = new Set(byes);
  }
}

test('presets match official 9-week regulation and points', () => {
  assert.deepEqual(PRESET_LEAGUE_9_WEEKS_REGULATION, {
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
  });

  assert.deepEqual(PRESET_LEAGUE_9_WEEKS_POINTS, {
    win: 3,
    loss: 0,
    win20: 3,
    loss02: 0,
    win21: 2,
    loss12: 1,
    walkoverWin: 3,
    walkoverLoss: 0,
  });
});

test('6-team 9-week preset generates 18 slots with zero consecutive byes and balanced times', () => {
  const teamIds = ['t1', 't2', 't3', 't4', 't5', 't6'];
  const result = generateChampionshipSchedule({
    teamIds,
    format: 'round_robin',
    recurrenceRule: {
      daysOfWeek: [2],
      time: '20:00',
      startDate: '2026-08-04',
      endDate: null,
    },
    regulation: PRESET_LEAGUE_9_WEEKS_REGULATION,
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;

  const rounds = result.value;
  assert.equal(rounds.length, 18);

  assertValidQualifyingSchedule(rounds, teamIds, 'round_robin', 8, true);

  const byWeek = groupByWeek(rounds);
  assert.equal(byWeek.size, 9);

  const week8 = byWeek.get(8) ?? [];
  assert.equal(week8.length, 2);
  assert.equal(week8[0].stage, 'group');
  assert.equal(week8[0].slotIndex, 1);
  assert.ok(week8[0].scheduledDate.endsWith('T20:00'));

  assert.deepEqual(
    {
      round: week8[1].round,
      slotIndex: week8[1].slotIndex,
      stage: week8[1].stage,
      teamAId: week8[1].teamAId,
      teamBId: week8[1].teamBId,
      label: week8[1].label,
      skipped: week8[1].skipped,
    },
    {
      round: 8,
      slotIndex: 2,
      stage: 'reserve',
      teamAId: null,
      teamBId: null,
      label: 'Janela reserva / Jogo das Estrelas',
      skipped: false,
    },
  );
  assert.ok(week8[1].scheduledDate.endsWith('T21:05'));

  const week9 = byWeek.get(9) ?? [];
  assert.equal(week9.length, 2);
  assert.deepEqual(
    {
      round: week9[0].round,
      slotIndex: week9[0].slotIndex,
      stage: week9[0].stage,
      seedA: week9[0].seedA,
      seedB: week9[0].seedB,
      teamAId: week9[0].teamAId,
      teamBId: week9[0].teamBId,
      label: week9[0].label,
      skipped: week9[0].skipped,
    },
    {
      round: 9,
      slotIndex: 1,
      stage: 'third_place',
      seedA: 3,
      seedB: 4,
      teamAId: null,
      teamBId: null,
      label: 'Disputa de 3º Lugar',
      skipped: false,
    },
  );
  assert.ok(week9[0].scheduledDate.endsWith('T20:00'));

  assert.deepEqual(
    {
      round: week9[1].round,
      slotIndex: week9[1].slotIndex,
      stage: week9[1].stage,
      seedA: week9[1].seedA,
      seedB: week9[1].seedB,
      teamAId: week9[1].teamAId,
      teamBId: week9[1].teamBId,
      label: week9[1].label,
      skipped: week9[1].skipped,
    },
    {
      round: 9,
      slotIndex: 2,
      stage: 'final',
      seedA: 1,
      seedB: 2,
      teamAId: null,
      teamBId: null,
      label: 'Grande Final',
      skipped: false,
    },
  );
  assert.ok(week9[1].scheduledDate.endsWith('T21:05'));

  const slotCounts = new Map<string, { early: number; late: number }>(
    teamIds.map((id) => [id, { early: 0, late: 0 }]),
  );
  for (const r of rounds.filter((x) => x.stage === 'group')) {
    const bucket = r.scheduledDate.endsWith('T20:00') ? 'early' : 'late';
    slotCounts.get(r.teamAId!)![bucket]++;
    slotCounts.get(r.teamBId!)![bucket]++;
  }
  for (const id of teamIds) {
    const counts = slotCounts.get(id)!;
    assert.ok(counts.early >= 2 && counts.early <= 3, `team ${id} early count=${counts.early}`);
    assert.ok(counts.late >= 2 && counts.late <= 3, `team ${id} late count=${counts.late}`);
  }

  for (let week = 2; week <= 9; week++) {
    const prevDate = new Date(`${byWeek.get(week - 1)![0].scheduledDate.slice(0, 10)}T12:00:00Z`);
    const curDate = new Date(`${byWeek.get(week)![0].scheduledDate.slice(0, 10)}T12:00:00Z`);
    const diffDays = (curDate.getTime() - prevDate.getTime()) / (1000 * 60 * 60 * 24);
    assert.equal(diffDays, 7, `week ${week - 1} -> ${week} should be 7 days apart`);
  }
});

test('schedule generator is deterministic', () => {
  const input = {
    teamIds: ['t1', 't2', 't3', 't4', 't5', 't6'],
    format: 'round_robin' as const,
    recurrenceRule: {
      daysOfWeek: [2],
      time: '20:00',
      startDate: '2026-08-04',
      endDate: null,
    },
    regulation: PRESET_LEAGUE_9_WEEKS_REGULATION,
  };

  const first = generateChampionshipSchedule(input);
  const second = generateChampionshipSchedule(input);
  assert.deepEqual(first, second);
});

test('supports 4, 5, and 8 teams across different weekly constraints', () => {
  const recurrenceRule = {
    daysOfWeek: [4],
    time: '19:30',
    startDate: '2026-09-03',
    endDate: null,
  };

  const fourTeams = generateChampionshipSchedule({
    teamIds: ['a', 'b', 'c', 'd'],
    format: 'round_robin',
    recurrenceRule,
    regulation: PRESET_LEAGUE_9_WEEKS_REGULATION,
  });
  assert.equal(fourTeams.ok, true);
  if (fourTeams.ok) {
    assertValidQualifyingSchedule(fourTeams.value, ['a', 'b', 'c', 'd'], 'round_robin', 3, true);
    const byWeek = groupByWeek(fourTeams.value);
    assert.equal(byWeek.size, 5);
    assert.equal(byWeek.get(4)?.[0].stage, 'reserve');
    assert.equal(byWeek.get(4)?.[0].slotIndex, 1);
    assert.ok(byWeek.get(4)?.[0].scheduledDate.endsWith('T20:00'));
    assert.equal(byWeek.get(5)?.[0].stage, 'third_place');
    assert.equal(byWeek.get(5)?.[1].stage, 'final');
  }

  const fiveTeams = generateChampionshipSchedule({
    teamIds: ['a', 'b', 'c', 'd', 'e'],
    format: 'round_robin',
    recurrenceRule,
    regulation: PRESET_LEAGUE_9_WEEKS_REGULATION,
  });
  assert.equal(fiveTeams.ok, true);
  if (fiveTeams.ok) {
    assertValidQualifyingSchedule(
      fiveTeams.value,
      ['a', 'b', 'c', 'd', 'e'],
      'round_robin',
      5,
      true,
    );
    const byWeek = groupByWeek(fiveTeams.value);
    assert.equal(byWeek.get(6)?.[0].stage, 'reserve');
    assert.equal(byWeek.get(7)?.[0].stage, 'third_place');
    assert.equal(byWeek.get(7)?.[1].stage, 'final');
  }

  const eightTeamsIds = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8'];
  const eightNoLock = generateChampionshipSchedule({
    teamIds: eightTeamsIds,
    format: 'round_robin',
    recurrenceRule,
    regulation: {
      gamesPerWeek: 2,
      slotTimes: ['20:00', '21:05'],
      preventConsecutiveByes: false,
      includeReserveSlot: false,
    },
  });
  assert.equal(eightNoLock.ok, true);
  if (eightNoLock.ok) {
    assertValidQualifyingSchedule(eightNoLock.value, eightTeamsIds, 'round_robin', 14, false);
  }

  const eightThreeGames = generateChampionshipSchedule({
    teamIds: eightTeamsIds,
    format: 'round_robin',
    recurrenceRule,
    regulation: {
      gamesPerWeek: 3,
      slotTimes: ['19:00', '20:00', '21:00'],
      preventConsecutiveByes: true,
      includeReserveSlot: false,
    },
  });
  assert.equal(eightThreeGames.ok, true);
  if (eightThreeGames.ok) {
    assertValidQualifyingSchedule(eightThreeGames.value, eightTeamsIds, 'round_robin', 10, true);
  }

  const fourDouble = generateChampionshipSchedule({
    teamIds: ['a', 'b', 'c', 'd'],
    format: 'double_round_robin',
    recurrenceRule,
    regulation: {
      gamesPerWeek: 2,
      slotTimes: ['20:00', '21:05'],
      preventConsecutiveByes: true,
    },
  });
  assert.equal(fourDouble.ok, true);
  if (fourDouble.ok) {
    assertValidQualifyingSchedule(
      fourDouble.value,
      ['a', 'b', 'c', 'd'],
      'double_round_robin',
      6,
      true,
    );
  }
});

test('returns invalid_input quickly for infeasible or invalid inputs', () => {
  const recurrenceRule = {
    daysOfWeek: [2],
    time: '20:00',
    startDate: '2026-08-04',
    endDate: null,
  };

  const sixOneGame = generateChampionshipSchedule({
    teamIds: ['t1', 't2', 't3', 't4', 't5', 't6'],
    format: 'round_robin',
    recurrenceRule,
    regulation: {
      gamesPerWeek: 1,
      preventConsecutiveByes: true,
    },
  });
  assert.equal(sixOneGame.ok, false);
  if (!sixOneGame.ok) {
    assert.equal(sixOneGame.error.kind, 'product');
    if (sixOneGame.error.kind === 'product') {
      assert.equal(sixOneGame.error.code, 'invalid_input');
      assert.equal(
        sixOneGame.error.message,
        'Não é possível montar um calendário sem folgas consecutivas com essa quantidade de equipes e jogos por noite.',
      );
    }
  }

  const eightTwoGamesLocked = generateChampionshipSchedule({
    teamIds: ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8'],
    format: 'round_robin',
    recurrenceRule,
    regulation: {
      gamesPerWeek: 2,
      preventConsecutiveByes: true,
    },
  });
  assert.equal(eightTwoGamesLocked.ok, false);
  if (!eightTwoGamesLocked.ok && eightTwoGamesLocked.error.kind === 'product') {
    assert.equal(eightTwoGamesLocked.error.code, 'invalid_input');
  }

  const tooFewTeams = generateChampionshipSchedule({
    teamIds: ['only-one'],
    format: 'round_robin',
    recurrenceRule,
  });
  assert.equal(tooFewTeams.ok, false);
  if (!tooFewTeams.ok && tooFewTeams.error.kind === 'product') {
    assert.equal(tooFewTeams.error.code, 'invalid_input');
  }

  const tooManyGames = generateChampionshipSchedule({
    teamIds: ['a', 'b', 'c'],
    format: 'round_robin',
    recurrenceRule,
    regulation: { gamesPerWeek: 2 },
  });
  assert.equal(tooManyGames.ok, false);
  if (!tooManyGames.ok && tooManyGames.error.kind === 'product') {
    assert.equal(tooManyGames.error.code, 'invalid_input');
  }

  const zeroGames = generateChampionshipSchedule({
    teamIds: ['a', 'b', 'c', 'd'],
    format: 'round_robin',
    recurrenceRule,
    regulation: { gamesPerWeek: 0 },
  });
  assert.equal(zeroGames.ok, false);
  if (!zeroGames.ok && zeroGames.error.kind === 'product') {
    assert.equal(zeroGames.error.code, 'invalid_input');
  }

  const shortEndDate = generateChampionshipSchedule({
    teamIds: ['t1', 't2', 't3', 't4', 't5', 't6'],
    format: 'round_robin',
    recurrenceRule: { ...recurrenceRule, endDate: '2026-08-25' },
    regulation: PRESET_LEAGUE_9_WEEKS_REGULATION,
  });
  assert.equal(shortEndDate.ok, false);
  if (!shortEndDate.ok && shortEndDate.error.kind === 'product') {
    assert.equal(shortEndDate.error.code, 'invalid_input');
    assert.equal(
      shortEndDate.error.message,
      'A recorrência informada não cobre todas as semanas da liga.',
    );
  }

  const threeTeamsPlayoffs = generateChampionshipSchedule({
    teamIds: ['a', 'b', 'c'],
    format: 'round_robin',
    recurrenceRule,
    regulation: {
      gamesPerWeek: 1,
      slotTimes: ['20:00', '21:05'],
      playoffs: { enabled: true, thirdPlace: true, final: true },
    },
  });
  assert.equal(threeTeamsPlayoffs.ok, true);
  if (threeTeamsPlayoffs.ok) {
    const playoffRounds = threeTeamsPlayoffs.value.filter(
      (r) => r.stage === 'third_place' || r.stage === 'final',
    );
    assert.equal(playoffRounds.length, 1);
    assert.equal(playoffRounds[0].stage, 'final');
    assert.equal(playoffRounds[0].slotIndex, 1);
    assert.ok(playoffRounds[0].scheduledDate.endsWith('T20:00'));
  }
});

test('legacy path delegates to generateTournamentSchedule and generateRoundDates', () => {
  const teamIds = ['t1', 't2', 't3', 't4'];
  const recurrenceRule = {
    daysOfWeek: [2],
    time: '20:00',
    startDate: '2026-08-04',
    endDate: null,
  };

  const result = generateChampionshipSchedule({
    teamIds,
    format: 'round_robin',
    recurrenceRule,
  });

  const legacyMatches = generateTournamentSchedule(teamIds, 'round_robin');
  const roundCount = Math.max(...legacyMatches.map((m) => m.round), 0);
  const dates = generateRoundDates(recurrenceRule, roundCount);
  const slotByRound = new Map<number, number>();
  const expected: GeneratedChampionshipRound[] = legacyMatches.map((m) => {
    const slotIndex = (slotByRound.get(m.round) ?? 0) + 1;
    slotByRound.set(m.round, slotIndex);
    return {
      round: m.round,
      slotIndex,
      stage: 'group',
      teamAId: m.teamAId,
      teamBId: m.teamBId,
      scheduledDate: dates[m.round - 1],
      skipped: false,
    };
  });

  assert.deepEqual(result, { ok: true, value: expected });

  const insufficientDates = generateChampionshipSchedule({
    teamIds,
    format: 'round_robin',
    recurrenceRule: { ...recurrenceRule, endDate: '2026-08-05' },
  });
  assert.equal(insufficientDates.ok, false);
  if (!insufficientDates.ok && insufficientDates.error.kind === 'product') {
    assert.equal(insufficientDates.error.code, 'invalid_input');
    assert.equal(
      insufficientDates.error.message,
      'A recorrência informada não cobre todas as rodadas da liga.',
    );
  }
});

test('getWeekByeTeamIds returns teams not playing in group or legacy rounds, ignoring reserve/playoffs', () => {
  const byes = getWeekByeTeamIds(
    ['t1', 't2', 't3', 't4', 't5', 't6'],
    [
      { stage: 'group', teamAId: 't1', teamBId: 't2' },
      { stage: undefined, teamAId: 't3', teamBId: 't4' },
      { stage: 'reserve', teamAId: 't5', teamBId: 't6' },
      { stage: 'third_place', teamAId: 't5', teamBId: null },
      { stage: 'final', teamAId: null, teamBId: 't6' },
    ],
  );
  assert.deepEqual(byes, ['t5', 't6']);
});
