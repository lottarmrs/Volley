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
import type { Community, Player } from '../types';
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

describe('useChampionships (unauthenticated / online-only)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('ignores localStorage and returns empty arrays when unauthenticated', () => {
    localStorage.setItem(STORAGE_KEYS.championships, JSON.stringify([{ id: 'legacy-c' }]));
    localStorage.setItem(STORAGE_KEYS.championshipTeams, JSON.stringify([{ id: 'legacy-t' }]));
    localStorage.setItem(STORAGE_KEYS.championshipRounds, JSON.stringify([{ id: 'legacy-r' }]));
    localStorage.setItem(STORAGE_KEYS.championshipRequests, JSON.stringify([{ id: 'legacy-q' }]));

    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem');
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const removeItemSpy = vi.spyOn(Storage.prototype, 'removeItem');

    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useChampionships(), { wrapper });

    expect(result.current.online).toBe(false);
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.championships).toEqual([]);
    expect(result.current.rawChampionships).toEqual([]);
    expect(result.current.championshipTeams).toEqual([]);
    expect(result.current.rawChampionshipTeams).toEqual([]);
    expect(result.current.championshipRounds).toEqual([]);
    expect(result.current.rawChampionshipRounds).toEqual([]);
    expect(result.current.championshipRequests).toEqual([]);
    expect(fetchMyChampionships).not.toHaveBeenCalled();
    expect(getItemSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(removeItemSpy).not.toHaveBeenCalled();
  });

  it('refuses all async mutations with cloud_unavailable when unauthenticated', async () => {
    const expected = productError(
      'cloud_unavailable',
      'Entre na sua conta para salvar alterações na liga.',
    );
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useChampionships({ online: false }), { wrapper });

    await act(async () => {
      expect(await result.current.createOnline(createInput)).toEqual(expected);
      expect(await result.current.deleteChampionshipOnline('champ-1')).toEqual(expected);
      expect(
        await result.current.rescheduleRoundOnline('round-1', '2026-09-15T20:00:00.000Z'),
      ).toEqual(expected);
      expect(await result.current.setRoundSkippedOnline('round-1', true)).toEqual(expected);
      expect(
        await result.current.setPlayoffTeams('champ-1', [
          { roundId: 'r-final', teamAId: 't1', teamBId: 't2' },
        ]),
      ).toEqual(expected);
      expect(await result.current.setTeamCourtPositions('team-a', { p1: 1 })).toEqual(expected);
      expect(
        await result.current.createRequestOnline({
          championshipId: 'champ-1',
          kind: 'reschedule_round',
          requestedByPlayerId: 'p1',
          requestedByTeamId: 'team-a',
          roundId: 'round-1',
          proposedDate: '2026-09-15T20:00:00.000Z',
        }),
      ).toEqual(expected);
      expect(await result.current.respondRequestOnline('req-1', 'accept', 'p2')).toEqual(expected);
      expect(await result.current.decideRequestOnline('req-1', 'approve', 'admin-1')).toEqual(
        expected,
      );
      expect(result.current.create(createInput)).toEqual(expected);
      expect(result.current.rescheduleRound('round-1', '2026-09-15T20:00:00.000Z')).toEqual(
        expected,
      );
      expect(result.current.setRoundSkipped('round-1', true)).toEqual(expected);
      expect(result.current.updateRecurrence('champ-1', createInput.recurrenceRule)).toEqual(
        expected,
      );
      await result.current.refresh();
      result.current.markRoundMaterialized('round-1', 'session-1');
      result.current.deleteChampionship('champ-1');
      result.current.deleteForCommunity('community-1');
    });

    expect(fetchMyChampionships).not.toHaveBeenCalled();
    expect(createChampionshipOnline).not.toHaveBeenCalled();
    expect(deleteChampionshipOnline).not.toHaveBeenCalled();
    expect(rescheduleRoundOnline).not.toHaveBeenCalled();
    expect(setRoundSkippedOnline).not.toHaveBeenCalled();
    expect(setPlayoffTeamsOnline).not.toHaveBeenCalled();
    expect(setTeamCourtPositionsOnline).not.toHaveBeenCalled();
    expect(createRequestOnline).not.toHaveBeenCalled();
    expect(respondRequestOnline).not.toHaveBeenCalled();
    expect(decideRequestOnline).not.toHaveBeenCalled();
  });
});

describe('useChampionships (online mode)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(fetchMyChampionships).mockResolvedValue(makeOnlineBundle());
  });

  it('loads from queryKeys.ligas(userId) without touching localStorage', async () => {
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem');
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const removeItemSpy = vi.spyOn(Storage.prototype, 'removeItem');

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

    expect(getItemSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(removeItemSpy).not.toHaveBeenCalled();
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
