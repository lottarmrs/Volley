import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../storage/localStorageRepository';
import { queryKeys } from '../application/queryKeys';
import { productError, appOk } from '../application/appResult';
import {
  emptyChampionshipBundle,
  fetchMyChampionships,
  type ChampionshipBundle,
} from '../application/championshipDataQueries';
import {
  createChampionshipOnline,
  createRequestOnline,
  decideRequestOnline,
  deleteChampionshipOnline,
  rescheduleRoundOnline,
  respondRequestOnline,
  setPlayoffTeamsOnline,
  setRoundSkippedOnline,
  setTeamCourtPositionsOnline,
} from '../application/championshipWrites';
import {
  PRESET_LEAGUE_9_WEEKS_POINTS,
  PRESET_LEAGUE_9_WEEKS_REGULATION,
} from '../logic/championshipSchedule';
import type { Championship, Community, Player } from '../types';
import { useChampionships } from './useChampionships';

vi.mock('../application/championshipDataQueries', async (importOriginal) => {
  const original = await importOriginal<typeof import('../application/championshipDataQueries')>();
  return { ...original, fetchMyChampionships: vi.fn() };
});

vi.mock('../application/championshipWrites', () => ({
  createChampionshipOnline: vi.fn(),
  deleteChampionshipOnline: vi.fn(),
  rescheduleRoundOnline: vi.fn(),
  setRoundSkippedOnline: vi.fn(),
  setTeamCourtPositionsOnline: vi.fn(),
  createRequestOnline: vi.fn(),
  respondRequestOnline: vi.fn(),
  decideRequestOnline: vi.fn(),
  linkRoundToSessionOnline: vi.fn(),
  setPlayoffTeamsOnline: vi.fn(),
}));

const createInput = {
  communityId: 'community-1',
  name: 'Liga de Inverno',
  format: 'round_robin' as const,
  classificationPoints: { win: 3, loss: 0, walkoverWin: 3, walkoverLoss: 0 },
  recurrenceRule: {
    daysOfWeek: [2],
    time: '20:00',
    startDate: '2026-08-04',
    endDate: null,
  },
  teams: [
    { id: 'team-a', name: 'Aurora', playerIds: ['p1', 'p2'] },
    { id: 'team-b', name: 'Boreal', playerIds: ['p3', 'p4'] },
  ],
};

function makeWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

function makeOnlineBundle(): ChampionshipBundle {
  return {
    championships: [
      {
        id: 'champ-app-1',
        cloudId: 'champ-cloud-1',
        communityId: 'comm-cloud-1',
        name: 'Liga Online',
        format: 'round_robin',
        classificationPoints: { win: 3, loss: 0 },
        recurrenceRule: { daysOfWeek: [2], time: '20:00', startDate: '2026-08-04', endDate: null },
        syncStatus: 'synced',
        createdAt: '2026-08-01T00:00:00.000Z',
        updatedAt: '2026-08-01T00:00:00.000Z',
      },
    ],
    teams: [
      {
        id: 'team-app-a',
        cloudId: 'team-cloud-a',
        championshipId: 'champ-cloud-1',
        name: 'Aurora',
        playerIds: ['p1-cloud'],
        captainPlayerId: 'p1-cloud',
        syncStatus: 'synced',
      },
      {
        id: 'team-app-b',
        cloudId: 'team-cloud-b',
        championshipId: 'champ-cloud-1',
        name: 'Boreal',
        playerIds: ['p2-cloud'],
        captainPlayerId: 'p2-cloud',
        syncStatus: 'synced',
      },
    ],
    rounds: [
      {
        id: 'round-app-1',
        cloudId: 'round-cloud-1',
        championshipId: 'champ-cloud-1',
        round: 1,
        teamAId: 'team-cloud-a',
        teamBId: 'team-cloud-b',
        scheduledDate: '2026-08-04T20:00:00.000Z',
        skipped: false,
        syncStatus: 'synced',
      },
    ],
    requests: [
      {
        id: 'req-1',
        championshipId: 'champ-cloud-1',
        kind: 'reschedule_round',
        status: 'pending',
        requestedByPlayerId: 'p1-cloud',
        requestedByTeamId: 'team-cloud-a',
        roundId: 'round-cloud-1',
        proposedDate: '2026-08-11T20:00:00.000Z',
        createdAt: '2026-08-02T00:00:00.000Z',
        updatedAt: '2026-08-02T00:00:00.000Z',
      },
    ],
  };
}

const onlineCommunities = [{ id: 'comm-app-1', cloudId: 'comm-cloud-1' } as Community];
const onlinePlayers = [
  { id: 'p1-app', cloudId: 'p1-cloud' } as Player,
  { id: 'p2-app', cloudId: 'p2-cloud' } as Player,
];

describe('useChampionships (local mode)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('hydrates championship collections from localStorage', () => {
    const championship: Championship = {
      id: 'champ-1',
      communityId: 'community-1',
      name: 'Liga salva',
      format: 'round_robin',
      classificationPoints: { win: 3, loss: 0 },
      recurrenceRule: { daysOfWeek: [2], time: '20:00', startDate: '2026-08-04' },
      createdAt: '2026-07-26T00:00:00.000Z',
      updatedAt: '2026-07-26T00:00:00.000Z',
    };
    localStorage.setItem(STORAGE_KEYS.championships, JSON.stringify([championship]));

    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useChampionships(), { wrapper });

    expect(result.current.online).toBe(false);
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.championships).toEqual([championship]);
  });

  it('creates and persists a complete championship aggregate', () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useChampionships(), { wrapper });

    let created: ReturnType<typeof result.current.create>;
    act(() => {
      created = result.current.create(createInput);
    });

    expect(created!.ok).toBe(true);
    expect(result.current.championships).toHaveLength(1);
    expect(result.current.championshipTeams).toHaveLength(2);
    expect(result.current.championshipRounds).toHaveLength(1);
    expect(result.current.championships[0]).toMatchObject({
      communityId: 'community-1',
      name: 'Liga de Inverno',
      syncStatus: 'local',
    });
    expect(result.current.championshipTeams.map((team) => team.championshipId)).toEqual([
      result.current.championships[0].id,
      result.current.championships[0].id,
    ]);
    expect(result.current.championshipRounds[0]).toMatchObject({
      championshipId: result.current.championships[0].id,
      teamAId: 'team-a',
      teamBId: 'team-b',
      syncStatus: 'local',
    });

    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.championships)!)).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.championshipTeams)!)).toHaveLength(2);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.championshipRounds)!)).toHaveLength(1);
  });

  it('marks a round as materialized and pending for cloud sync', () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useChampionships(), { wrapper });
    act(() => {
      result.current.create(createInput);
    });
    const roundId = result.current.championshipRounds[0].id;

    act(() => {
      result.current.markRoundMaterialized(roundId, 'session-1');
    });

    expect(result.current.championshipRounds[0]).toMatchObject({
      id: roundId,
      sessionId: 'session-1',
      syncStatus: 'pending',
    });
  });

  it('removes a local-only championship aggregate when its community is deleted', () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useChampionships(), { wrapper });
    act(() => {
      result.current.create(createInput);
    });

    act(() => {
      result.current.deleteForCommunity('community-1');
    });

    expect(result.current.rawChampionships).toEqual([]);
    expect(result.current.rawChampionshipTeams).toEqual([]);
    expect(result.current.rawChampionshipRounds).toEqual([]);
  });

  it('tombstones a cloud-backed championship aggregate for sync on deletion', () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useChampionships(), { wrapper });
    act(() => {
      result.current.create(createInput);
    });
    act(() => {
      result.current.setChampionships((current) =>
        current.map((item) => ({ ...item, cloudId: 'champ-cloud', syncStatus: 'synced' })),
      );
      result.current.setChampionshipTeams((current) =>
        current.map((item, index) => ({
          ...item,
          cloudId: `team-cloud-${index}`,
          syncStatus: 'synced',
        })),
      );
      result.current.setChampionshipRounds((current) =>
        current.map((item) => ({ ...item, cloudId: 'round-cloud', syncStatus: 'synced' })),
      );
    });

    act(() => {
      result.current.deleteChampionship(result.current.rawChampionships[0].id);
    });

    expect(result.current.championships).toEqual([]);
    expect(result.current.rawChampionships[0]).toMatchObject({
      cloudId: 'champ-cloud',
      syncStatus: 'pending',
    });
    expect(result.current.rawChampionships[0].deletedAt).toBeTruthy();
    expect(result.current.rawChampionshipTeams.every((item) => item.deletedAt)).toBe(true);
    expect(result.current.rawChampionshipRounds.every((item) => item.deletedAt)).toBe(true);
  });

  it('updates future recurrence dates while preserving materialized fixtures', () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useChampionships(), { wrapper });
    act(() => {
      result.current.create({
        ...createInput,
        teams: [
          ...createInput.teams,
          { id: 'team-c', name: 'Céu', playerIds: ['p5'] },
          { id: 'team-d', name: 'Duna', playerIds: ['p6'] },
        ],
      });
    });
    const championshipId = result.current.championships[0].id;
    const materializedRound = result.current.championshipRounds[0];
    const originalDate = materializedRound.scheduledDate;
    act(() => {
      result.current.markRoundMaterialized(materializedRound.id, 'session-1');
    });

    act(() => {
      const updated = result.current.updateRecurrence(championshipId, {
        daysOfWeek: [4],
        time: '21:30',
        startDate: '2026-09-01',
        endDate: null,
      });
      expect(updated.ok).toBe(true);
    });

    expect(
      result.current.championshipRounds.find((item) => item.id === materializedRound.id)
        ?.scheduledDate,
    ).toBe(originalDate);
    expect(
      result.current.championshipRounds
        .filter((item) => !item.sessionId)
        .every((item) => item.scheduledDate.includes('T21:30')),
    ).toBe(true);
  });

  it('supports manual skip and reschedule only before materialization', () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useChampionships(), { wrapper });
    act(() => {
      result.current.create(createInput);
    });
    const roundId = result.current.championshipRounds[0].id;

    act(() => {
      expect(result.current.setRoundSkipped(roundId, true).ok).toBe(true);
      expect(result.current.rescheduleRound(roundId, '2026-09-10T19:15').ok).toBe(true);
    });

    expect(result.current.championshipRounds[0]).toMatchObject({
      skipped: true,
      scheduledDate: '2026-09-10T19:15',
      syncStatus: 'pending',
    });
  });

  it('supports online-named methods in local mode (captains, court positions, requests, reschedule, skip, delete)', async () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useChampionships({ online: false }), { wrapper });

    let createdResult: Awaited<ReturnType<typeof result.current.createOnline>>;
    await act(async () => {
      createdResult = await result.current.createOnline(createInput, {
        'team-a': 'p1',
        'team-b': 'p3',
      });
    });

    expect(createdResult!.ok).toBe(true);
    expect(result.current.championshipTeams.find((t) => t.id === 'team-a')?.captainPlayerId).toBe(
      'p1',
    );
    expect(result.current.championshipTeams.find((t) => t.id === 'team-b')?.captainPlayerId).toBe(
      'p3',
    );

    const championshipId = result.current.championships[0].id;
    const roundId = result.current.championshipRounds[0].id;

    await act(async () => {
      const courtRes = await result.current.setTeamCourtPositions('team-a', {
        p1: 1,
        p2: 'reserva',
      });
      expect(courtRes.ok).toBe(true);
      const skipRes = await result.current.setRoundSkippedOnline(roundId, true);
      expect(skipRes.ok).toBe(true);
      const reqRes = await result.current.createRequestOnline({
        championshipId,
        kind: 'reschedule_round',
        requestedByPlayerId: 'p1',
        requestedByTeamId: 'team-a',
        roundId,
        proposedDate: '2026-09-15T20:00:00.000Z',
      });
      expect(reqRes.ok).toBe(true);
    });

    expect(result.current.championshipTeams.find((t) => t.id === 'team-a')?.courtPositions).toEqual(
      { p1: 1, p2: 'reserva' },
    );
    expect(result.current.championshipRounds[0].skipped).toBe(true);
    expect(result.current.championshipRequests).toHaveLength(1);

    const reqId = result.current.championshipRequests[0].id;
    await act(async () => {
      const acceptRes = await result.current.respondRequestOnline(reqId, 'accept', 'p3');
      expect(acceptRes.ok).toBe(true);
    });
    expect(result.current.championshipRequests[0]).toMatchObject({
      status: 'accepted',
      acceptedByCaptainId: 'p3',
    });

    await act(async () => {
      const approveRes = await result.current.decideRequestOnline(reqId, 'approve', 'admin-1');
      expect(approveRes.ok).toBe(true);
    });
    expect(result.current.championshipRequests[0]).toMatchObject({
      status: 'approved',
      approvedByAdminId: 'admin-1',
    });
    expect(result.current.championshipRounds[0].scheduledDate).toBe('2026-09-15T20:00:00.000Z');

    await act(async () => {
      const delRes = await result.current.deleteChampionshipOnline(championshipId);
      expect(delRes.ok).toBe(true);
    });
    expect(result.current.championships).toEqual([]);
    expect(fetchMyChampionships).not.toHaveBeenCalled();
  });

  it('preserves regulation and round stage metadata on local create and updates open playoff rounds via setPlayoffTeams', async () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useChampionships({ online: false }), { wrapper });

    act(() => {
      const created = result.current.create({
        communityId: 'community-1',
        name: 'Liga 9 Semanas',
        format: 'round_robin',
        classificationPoints: { ...PRESET_LEAGUE_9_WEEKS_POINTS },
        regulation: PRESET_LEAGUE_9_WEEKS_REGULATION,
        recurrenceRule: { daysOfWeek: [2], time: '20:00', startDate: '2026-08-04', endDate: null },
        teams: ['t1', 't2', 't3', 't4', 't5', 't6'].map((id) => ({
          id,
          name: id,
          playerIds: [`${id}-p`],
        })),
      });
      expect(created.ok).toBe(true);
    });

    const champId = result.current.championships[0].id;
    expect(result.current.championships[0].regulation).toEqual(PRESET_LEAGUE_9_WEEKS_REGULATION);
    const thirdPlace = result.current.championshipRounds.find((r) => r.stage === 'third_place')!;
    const finalRound = result.current.championshipRounds.find((r) => r.stage === 'final')!;
    expect(thirdPlace.seedA).toBe(3);
    expect(thirdPlace.teamAId).toBeNull();
    expect(finalRound.slotIndex).toBe(2);

    await act(async () => {
      const res = await result.current.setPlayoffTeams(champId, [
        { roundId: thirdPlace.id, teamAId: 't3', teamBId: 't4' },
        { roundId: finalRound.id, teamAId: 't1', teamBId: 't2' },
      ]);
      expect(res.ok).toBe(true);
    });

    expect(result.current.championshipRounds.find((r) => r.id === thirdPlace.id)).toMatchObject({
      teamAId: 't3',
      teamBId: 't4',
    });
    expect(result.current.championshipRounds.find((r) => r.id === finalRound.id)).toMatchObject({
      teamAId: 't1',
      teamBId: 't2',
    });
  });
});

describe('useChampionships (online mode)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(fetchMyChampionships).mockResolvedValue(makeOnlineBundle());
  });

  it('loads from queryKeys.ligas(userId), clears legacy localStorage keys, and never writes back', async () => {
    localStorage.setItem(STORAGE_KEYS.championships, JSON.stringify([{ id: 'legacy-c' }]));
    localStorage.setItem(STORAGE_KEYS.championshipTeams, JSON.stringify([{ id: 'legacy-t' }]));
    localStorage.setItem(STORAGE_KEYS.championshipRounds, JSON.stringify([{ id: 'legacy-r' }]));
    localStorage.setItem(STORAGE_KEYS.championshipRequests, JSON.stringify([{ id: 'legacy-q' }]));

    const { client, wrapper } = makeWrapper();
    const { result } = renderHook(
      () =>
        useChampionships({
          online: true,
          userId: 'u1',
          communities: onlineCommunities,
          players: onlinePlayers,
        }),
      { wrapper },
    );

    expect(result.current.online).toBe(true);
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(fetchMyChampionships).toHaveBeenCalledWith({
      communities: onlineCommunities,
      players: onlinePlayers,
    });
    expect(client.getQueryState(queryKeys.ligas('u1'))?.status).toBe('success');
    expect(result.current.championships[0]).toMatchObject({
      id: 'champ-app-1',
      communityId: 'comm-app-1',
    });
    expect(result.current.championshipTeams[0]).toMatchObject({
      id: 'team-app-a',
      championshipId: 'champ-app-1',
      playerIds: ['p1-app'],
      captainPlayerId: 'p1-app',
    });
    expect(result.current.championshipRounds[0]).toMatchObject({
      id: 'round-app-1',
      teamAId: 'team-app-a',
      teamBId: 'team-app-b',
    });
    expect(result.current.championshipRequests[0]).toMatchObject({
      id: 'req-1',
      requestedByTeamId: 'team-app-a',
      requestedByPlayerId: 'p1-app',
      roundId: 'round-app-1',
    });

    expect(localStorage.getItem(STORAGE_KEYS.championships)).toBeNull();
    expect(localStorage.getItem(STORAGE_KEYS.championshipTeams)).toBeNull();
    expect(localStorage.getItem(STORAGE_KEYS.championshipRounds)).toBeNull();
    expect(localStorage.getItem(STORAGE_KEYS.championshipRequests)).toBeNull();
  });

  it('re-translates cached cloud IDs when communities and players arrive later', async () => {
    const { wrapper } = makeWrapper();
    const { result, rerender } = renderHook(
      ({ communities, players }) =>
        useChampionships({
          online: true,
          userId: 'u1',
          communities,
          players,
        }),
      {
        wrapper,
        initialProps: { communities: [] as Community[], players: [] as Player[] },
      },
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.championships[0].communityId).toBe('comm-cloud-1');

    rerender({ communities: onlineCommunities, players: onlinePlayers });
    expect(result.current.championships[0].communityId).toBe('comm-app-1');
    expect(result.current.championshipTeams[0].playerIds).toEqual(['p1-app']);
  });

  it('surfaces read errors in Portuguese', async () => {
    vi.mocked(fetchMyChampionships).mockRejectedValueOnce({
      code: '42501',
      message: 'permission denied',
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(
      () =>
        useChampionships({
          online: true,
          userId: 'u1',
          communities: onlineCommunities,
          players: onlinePlayers,
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeTruthy();
    expect(result.current.championships).toEqual([]);
  });

  it('delegates online mutations to championshipWrites and invalidates queryKeys.ligas(userId)', async () => {
    const { client, wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(
      () =>
        useChampionships({
          online: true,
          userId: 'u1',
          communities: onlineCommunities,
          players: onlinePlayers,
        }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    vi.mocked(createChampionshipOnline).mockResolvedValueOnce(
      appOk({
        championship: makeOnlineBundle().championships[0],
        teams: makeOnlineBundle().teams,
        rounds: makeOnlineBundle().rounds,
      }),
    );
    vi.mocked(rescheduleRoundOnline).mockResolvedValueOnce(appOk(makeOnlineBundle().rounds[0]));
    vi.mocked(setRoundSkippedOnline).mockResolvedValueOnce(appOk(undefined));
    vi.mocked(setTeamCourtPositionsOnline).mockResolvedValueOnce(
      appOk(makeOnlineBundle().teams[0]),
    );
    vi.mocked(createRequestOnline).mockResolvedValueOnce(appOk(makeOnlineBundle().requests[0]));
    vi.mocked(respondRequestOnline).mockResolvedValueOnce(appOk(makeOnlineBundle().requests[0]));
    vi.mocked(decideRequestOnline).mockResolvedValueOnce(appOk(makeOnlineBundle().requests[0]));
    vi.mocked(deleteChampionshipOnline).mockResolvedValueOnce(appOk(undefined));

    await act(async () => {
      const created = await result.current.createOnline(createInput, { 'team-a': 'p1-app' });
      expect(created.ok).toBe(true);
      const rescheduled = await result.current.rescheduleRoundOnline(
        'round-app-1',
        '2026-09-10T20:00:00.000Z',
      );
      expect(rescheduled.ok).toBe(true);
      const skipped = await result.current.setRoundSkippedOnline('round-app-1', true);
      expect(skipped.ok).toBe(true);
      const court = await result.current.setTeamCourtPositions('team-app-a', {
        'p1-app': 4,
        'p2-app': 'reserva',
      });
      expect(court.ok).toBe(true);
      const req = await result.current.createRequestOnline({
        championshipId: 'champ-app-1',
        kind: 'reschedule_round',
        requestedByPlayerId: 'p1-app',
        requestedByTeamId: 'team-app-a',
        roundId: 'round-app-1',
        proposedDate: '2026-09-12T20:00:00.000Z',
      });
      expect(req.ok).toBe(true);
      const responded = await result.current.respondRequestOnline('req-1', 'accept', 'p2-app');
      expect(responded.ok).toBe(true);
      const decided = await result.current.decideRequestOnline('req-1', 'approve', 'u1');
      expect(decided.ok).toBe(true);
      const deleted = await result.current.deleteChampionshipOnline('champ-app-1');
      expect(deleted.ok).toBe(true);
    });

    expect(createChampionshipOnline).toHaveBeenCalledWith({
      ownerId: 'u1',
      championshipInput: createInput,
      teamCaptains: { 'team-a': 'p1-app' },
      communities: onlineCommunities,
      players: onlinePlayers,
    });
    expect(rescheduleRoundOnline).toHaveBeenCalledWith('round-cloud-1', '2026-09-10T20:00:00.000Z');
    expect(setRoundSkippedOnline).toHaveBeenCalledWith('round-cloud-1', true);
    expect(setTeamCourtPositionsOnline).toHaveBeenCalledWith('team-cloud-a', {
      'p1-cloud': 4,
      'p2-cloud': 'reserva',
    });
    expect(createRequestOnline).toHaveBeenCalledWith({
      championshipCloudId: 'champ-cloud-1',
      kind: 'reschedule_round',
      requestedByTeamCloudId: 'team-cloud-a',
      roundCloudId: 'round-cloud-1',
      proposedDate: '2026-09-12T20:00:00.000Z',
      proposedTeamName: undefined,
    });
    expect(respondRequestOnline).toHaveBeenCalledWith('req-1', 'accept');
    expect(decideRequestOnline).toHaveBeenCalledWith('req-1', 'approve');
    expect(deleteChampionshipOnline).toHaveBeenCalledWith('champ-cloud-1');

    const ligasInvalidations = invalidateSpy.mock.calls.filter(
      ([args]) => JSON.stringify(args?.queryKey) === JSON.stringify(queryKeys.ligas('u1')),
    );
    expect(ligasInvalidations).toHaveLength(8);
  });

  it('returns online errors without swallowing them or invalidating the cache', async () => {
    const { client, wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(
      () =>
        useChampionships({
          online: true,
          userId: 'u1',
          communities: onlineCommunities,
          players: onlinePlayers,
        }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    invalidateSpy.mockClear();

    const refusal = productError('permission_denied', 'Sem permissão.');
    vi.mocked(rescheduleRoundOnline).mockResolvedValueOnce(refusal);
    vi.mocked(setTeamCourtPositionsOnline).mockResolvedValueOnce(refusal);
    vi.mocked(respondRequestOnline).mockResolvedValueOnce(refusal);

    await act(async () => {
      expect(
        await result.current.rescheduleRoundOnline('round-app-1', '2026-09-10T20:00:00.000Z'),
      ).toEqual(refusal);
      expect(await result.current.setTeamCourtPositions('team-app-a', { 'p1-app': 2 })).toEqual(
        refusal,
      );
      expect(await result.current.respondRequestOnline('req-1', 'accept', 'p2-app')).toEqual(
        refusal,
      );
    });

    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it('invalidates queryKeys.ligas(userId) on markRoundMaterialized and refresh in online mode, and deletes via deleteChampionship', async () => {
    const { client, wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');
    vi.mocked(deleteChampionshipOnline).mockResolvedValueOnce(appOk(undefined));
    const { result } = renderHook(
      () =>
        useChampionships({
          online: true,
          userId: 'u1',
          communities: onlineCommunities,
          players: onlinePlayers,
        }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    invalidateSpy.mockClear();

    act(() => {
      result.current.markRoundMaterialized('round-app-1', 'session-1', 'synced');
    });
    await act(async () => {
      await result.current.refresh();
    });
    act(() => {
      result.current.deleteChampionship('champ-app-1');
    });

    await waitFor(() => expect(deleteChampionshipOnline).toHaveBeenCalledWith('champ-cloud-1'));
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledTimes(3));
    expect(localStorage.getItem(STORAGE_KEYS.championships)).toBeNull();
  });

  it('returns cloud_unavailable when an entity lacks cloudId in online mode', async () => {
    const noCloudBundle = emptyChampionshipBundle();
    noCloudBundle.championships = [{ ...makeOnlineBundle().championships[0], cloudId: undefined }];
    noCloudBundle.teams = [{ ...makeOnlineBundle().teams[0], cloudId: undefined }];
    noCloudBundle.rounds = [{ ...makeOnlineBundle().rounds[0], cloudId: undefined }];
    vi.mocked(fetchMyChampionships).mockResolvedValueOnce(noCloudBundle);

    const { wrapper } = makeWrapper();
    const { result } = renderHook(
      () =>
        useChampionships({
          online: true,
          userId: 'u1',
          communities: onlineCommunities,
          players: onlinePlayers,
        }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      const del = await result.current.deleteChampionshipOnline('champ-app-1');
      expect(del.ok).toBe(false);
      if (!del.ok) {
        expect(del.error.kind).toBe('product');
        if (del.error.kind === 'product') expect(del.error.code).toBe('cloud_unavailable');
      }

      const resched = await result.current.rescheduleRoundOnline(
        'round-app-1',
        '2026-09-10T20:00:00.000Z',
      );
      expect(resched.ok).toBe(false);
      if (!resched.ok) {
        expect(resched.error.kind).toBe('product');
        if (resched.error.kind === 'product') expect(resched.error.code).toBe('cloud_unavailable');
      }

      const skip = await result.current.setRoundSkippedOnline('round-app-1', true);
      expect(skip.ok).toBe(false);
      if (!skip.ok) {
        expect(skip.error.kind).toBe('product');
        if (skip.error.kind === 'product') expect(skip.error.code).toBe('cloud_unavailable');
      }

      const court = await result.current.setTeamCourtPositions('team-app-a', { 'p1-app': 1 });
      expect(court.ok).toBe(false);
      if (!court.ok) {
        expect(court.error.kind).toBe('product');
        if (court.error.kind === 'product') expect(court.error.code).toBe('cloud_unavailable');
      }

      const req = await result.current.createRequestOnline({
        championshipId: 'champ-app-1',
        kind: 'reschedule_round',
        requestedByPlayerId: 'p1-app',
        requestedByTeamId: 'team-app-a',
        roundId: 'round-app-1',
        proposedDate: '2026-09-12T20:00:00.000Z',
      });
      expect(req.ok).toBe(false);
      if (!req.ok) {
        expect(req.error.kind).toBe('product');
        if (req.error.kind === 'product') expect(req.error.code).toBe('cloud_unavailable');
      }
    });
  });

  it('refuses setTeamCourtPositions when any player lacks a cloudId without calling the write gateway', async () => {
    const playersWithUnsynced = [
      { id: 'p1-app', cloudId: 'p1-cloud' } as Player,
      { id: 'p2-app' } as Player,
    ];
    const { client, wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(
      () =>
        useChampionships({
          online: true,
          userId: 'u1',
          communities: onlineCommunities,
          players: playersWithUnsynced,
        }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    invalidateSpy.mockClear();

    await act(async () => {
      const res = await result.current.setTeamCourtPositions('team-app-a', {
        'p1-app': 1,
        'p2-app': 'reserva',
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.kind).toBe('product');
        if (res.error.kind === 'product') {
          expect(res.error.code).toBe('cloud_unavailable');
          expect(res.error.message).toBe(
            'Nem todos os atletas do time estão sincronizados na nuvem. Atualize a página e tente novamente.',
          );
        }
      }
    });

    expect(setTeamCourtPositionsOnline).not.toHaveBeenCalled();
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it('translates playoff round and team IDs to cloud UUIDs in setPlayoffTeams and refuses missing cloudId', async () => {
    const playoffBundle = makeOnlineBundle();
    playoffBundle.rounds.push({
      id: 'round-final-app',
      cloudId: 'round-final-cloud',
      championshipId: 'champ-cloud-1',
      round: 9,
      slotIndex: 2,
      stage: 'final',
      teamAId: null,
      teamBId: null,
      seedA: 1,
      seedB: 2,
      scheduledDate: '2026-10-06T21:05',
      skipped: false,
      syncStatus: 'synced',
    });
    vi.mocked(fetchMyChampionships).mockResolvedValueOnce(playoffBundle);
    vi.mocked(setPlayoffTeamsOnline).mockResolvedValueOnce(appOk([]));

    const { client, wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(
      () =>
        useChampionships({
          online: true,
          userId: 'u1',
          communities: onlineCommunities,
          players: onlinePlayers,
        }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    invalidateSpy.mockClear();

    await act(async () => {
      const res = await result.current.setPlayoffTeams('champ-app-1', [
        { roundId: 'round-final-app', teamAId: 'team-app-a', teamBId: 'team-app-b' },
      ]);
      expect(res.ok).toBe(true);
    });

    expect(setPlayoffTeamsOnline).toHaveBeenCalledWith('champ-cloud-1', [
      { roundId: 'round-final-cloud', teamAId: 'team-cloud-a', teamBId: 'team-cloud-b' },
    ]);
    expect(invalidateSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      const missing = await result.current.setPlayoffTeams('champ-app-1', [
        { roundId: 'missing-round', teamAId: 'team-app-a', teamBId: 'team-app-b' },
      ]);
      expect(missing.ok).toBe(false);
      if (!missing.ok && missing.error.kind === 'product') {
        expect(missing.error.code).toBe('cloud_unavailable');
      }
    });
  });
});
