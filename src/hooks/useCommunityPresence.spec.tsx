import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appOk, productError } from '../application/appResult';
import { fetchMyPresence } from '../application/presenceDataQueries';
import { savePresenceOnline } from '../application/presenceWrites';
import { queryKeys } from '../application/queryKeys';
import { formatLocalDateInput } from '../logic/date';
import { STORAGE_KEYS } from '../storage/localStorageRepository';
import type { Community, CommunityPresence, Player } from '../types';
import { useCommunityPresence } from './useCommunityPresence';

vi.mock('../application/presenceDataQueries', async (importOriginal) => {
  const original = await importOriginal<typeof import('../application/presenceDataQueries')>();
  return { ...original, fetchMyPresence: vi.fn() };
});

vi.mock('../application/presenceWrites', () => ({
  savePresenceOnline: vi.fn(),
  deletePresenceOnline: vi.fn(),
}));

function makeWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

function makePlayer(id: string, ativo = true): Player {
  return { id, nome: `Atleta ${id}`, ativo } as Player;
}

const todayDate = () => formatLocalDateInput();
const onlineCommunities = [{ id: 'comm-app-1', cloudId: 'comm-cloud-1' } as Community];

function makeOnlineRecords(): CommunityPresence[] {
  return [
    {
      communityId: 'comm-cloud-1',
      date: '2026-01-10',
      cloudId: 'pres-cloud-old',
      items: [{ playerId: 'p2', status: 'present' }],
      updatedAt: '2026-01-10T20:00:00.000Z',
      syncStatus: 'synced',
    },
    {
      communityId: 'comm-cloud-1',
      date: todayDate(),
      cloudId: 'pres-cloud-today',
      items: [{ playerId: 'p1', status: 'present' }],
      updatedAt: '2026-12-21T10:00:00.000Z',
      syncStatus: 'synced',
    },
  ];
}

describe('useCommunityPresence (local mode)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('hydrates from localStorage with zero arguments and exposes online=false', () => {
    const saved: CommunityPresence[] = [
      {
        communityId: 'comm-1',
        date: todayDate(),
        items: [{ playerId: 'p1', status: 'present' }],
        updatedAt: '2026-12-21T10:00:00.000Z',
        syncStatus: 'local',
      },
    ];
    localStorage.setItem(STORAGE_KEYS.communityPresence, JSON.stringify(saved));

    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useCommunityPresence(), { wrapper });

    expect(result.current.online).toBe(false);
    expect(result.current.loading).toBe(false);
    expect(result.current.presenceRecords).toEqual(saved);
    expect(result.current.getPresence('comm-1')).toEqual(saved[0]);
  });

  it('persists presence mutations to localStorage and filters present players', async () => {
    const players = [makePlayer('p1', true), makePlayer('p2', false), makePlayer('p3', true)];
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useCommunityPresence(), { wrapper });

    act(() => {
      result.current.setPresenceStatus('comm-1', 'p2', 'absent');
      result.current.addGuest('comm-1', ' Convidado ');
      result.current.selectFrequentPlayers('comm-1', players);
    });

    expect(result.current.getPresentPlayers('comm-1', players).map((p) => p.id)).toEqual([
      'p1',
      'p3',
    ]);
    expect(result.current.getPresence('comm-1')?.items).toEqual(
      expect.arrayContaining([
        { playerId: 'p2', status: 'absent' },
        { temporaryName: 'Convidado', status: 'guest' },
        { playerId: 'p1', status: 'present' },
        { playerId: 'p3', status: 'present' },
      ]),
    );
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.communityPresence)!)).toHaveLength(1);

    act(() => {
      result.current.clearPresence('comm-1');
    });
    expect(result.current.getPresence('comm-1')?.items).toEqual([]);

    await act(async () => {
      await result.current.refresh();
    });
    expect(fetchMyPresence).not.toHaveBeenCalled();
  });

  it('reuses the most recent previous presence record in local mode', () => {
    const seeded: CommunityPresence[] = [
      {
        communityId: 'comm-1',
        date: '2026-01-10',
        items: [{ playerId: 'p1', status: 'present' }],
        updatedAt: '2026-01-10T20:00:00.000Z',
      },
    ];
    localStorage.setItem(STORAGE_KEYS.communityPresence, JSON.stringify(seeded));

    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useCommunityPresence(), { wrapper });

    act(() => {
      result.current.useLastPresence('comm-1');
    });

    expect(result.current.getPresence('comm-1')?.items).toEqual([
      { playerId: 'p1', status: 'present' },
    ]);
  });
});

describe('useCommunityPresence (online mode)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(fetchMyPresence).mockResolvedValue(makeOnlineRecords());
  });

  it('loads from queryKeys.presenca(userId), clears legacy localStorage once, and never writes back', async () => {
    localStorage.setItem(STORAGE_KEYS.communityPresence, JSON.stringify([{ communityId: 'old' }]));

    const { client, wrapper } = makeWrapper();
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const removeItemSpy = vi.spyOn(Storage.prototype, 'removeItem');

    const { result } = renderHook(
      () =>
        useCommunityPresence({
          online: true,
          userId: 'u1',
          communities: onlineCommunities,
        }),
      { wrapper },
    );

    expect(result.current.online).toBe(true);
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(fetchMyPresence).toHaveBeenCalledWith(onlineCommunities);
    expect(client.getQueryState(queryKeys.presenca('u1'))?.status).toBe('success');
    expect(result.current.presenceRecords.every((r) => r.communityId === 'comm-app-1')).toBe(true);
    expect(localStorage.getItem(STORAGE_KEYS.communityPresence)).toBeNull();
    expect(removeItemSpy).toHaveBeenCalledWith(STORAGE_KEYS.communityPresence);
    expect(setItemSpy).not.toHaveBeenCalledWith(STORAGE_KEYS.communityPresence, expect.anything());
  });

  it('re-translates cached communityId synchronously when communities arrive late', async () => {
    const { wrapper } = makeWrapper();
    const { result, rerender } = renderHook(
      ({ communities }) =>
        useCommunityPresence({
          online: true,
          userId: 'u1',
          communities,
        }),
      {
        wrapper,
        initialProps: { communities: [] as Community[] },
      },
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.presenceRecords[0].communityId).toBe('comm-cloud-1');

    rerender({ communities: onlineCommunities });
    expect(result.current.presenceRecords[0].communityId).toBe('comm-app-1');
    expect(result.current.getPresence('comm-app-1')?.items).toEqual([
      { playerId: 'p1', status: 'present' },
    ]);
  });

  it('writes online mutations via savePresenceOnline and invalidates queryKeys.presenca(userId)', async () => {
    const players = [makePlayer('p1', true), makePlayer('p3', true)];
    vi.mocked(savePresenceOnline).mockImplementation(async (input) =>
      appOk({ ...input.record, syncStatus: 'synced' }),
    );
    const { client, wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

    const { result } = renderHook(
      () =>
        useCommunityPresence({
          online: true,
          userId: 'u1',
          communities: onlineCommunities,
        }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    invalidateSpy.mockClear();

    act(() => {
      result.current.setPresenceStatus('comm-app-1', 'p3', 'maybe');
    });
    await waitFor(() => expect(savePresenceOnline).toHaveBeenCalledTimes(1));
    expect(savePresenceOnline).toHaveBeenLastCalledWith({
      ownerId: 'u1',
      communities: onlineCommunities,
      record: expect.objectContaining({
        communityId: 'comm-app-1',
        date: todayDate(),
        cloudId: 'pres-cloud-today',
        items: [
          { playerId: 'p1', status: 'present' },
          { playerId: 'p3', status: 'maybe' },
        ],
      }),
    });

    act(() => {
      result.current.addGuest('comm-app-1', '   ');
    });
    expect(savePresenceOnline).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.addGuest('comm-app-1', 'Bruno');
    });
    await waitFor(() => expect(savePresenceOnline).toHaveBeenCalledTimes(2));

    act(() => {
      result.current.selectFrequentPlayers('comm-app-1', players);
    });
    await waitFor(() => expect(savePresenceOnline).toHaveBeenCalledTimes(3));

    act(() => {
      result.current.useLastPresence('comm-app-1');
    });
    await waitFor(() => expect(savePresenceOnline).toHaveBeenCalledTimes(4));
    expect(savePresenceOnline).toHaveBeenLastCalledWith({
      ownerId: 'u1',
      communities: onlineCommunities,
      record: expect.objectContaining({
        communityId: 'comm-app-1',
        date: todayDate(),
        cloudId: 'pres-cloud-today',
        items: [{ playerId: 'p2', status: 'present' }],
      }),
    });

    act(() => {
      result.current.clearPresence('comm-app-1');
    });
    await waitFor(() => expect(savePresenceOnline).toHaveBeenCalledTimes(5));
    expect(savePresenceOnline).toHaveBeenLastCalledWith({
      ownerId: 'u1',
      communities: onlineCommunities,
      record: expect.objectContaining({
        communityId: 'comm-app-1',
        date: todayDate(),
        cloudId: 'pres-cloud-today',
        items: [],
      }),
    });

    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledTimes(5));
    for (const [args] of invalidateSpy.mock.calls) {
      expect(args?.queryKey).toEqual(queryKeys.presenca('u1'));
    }

    await act(async () => {
      await result.current.refresh();
    });
    expect(invalidateSpy).toHaveBeenCalledTimes(6);
    expect(localStorage.getItem(STORAGE_KEYS.communityPresence)).toBeNull();
  });

  it('does not leak previous date cloudId when reusing last presence on a new date', async () => {
    vi.mocked(fetchMyPresence).mockResolvedValueOnce([makeOnlineRecords()[0]]);
    vi.mocked(savePresenceOnline).mockImplementation(async (input) =>
      appOk({ ...input.record, syncStatus: 'synced' }),
    );
    const { wrapper } = makeWrapper();
    const { result } = renderHook(
      () =>
        useCommunityPresence({
          online: true,
          userId: 'u1',
          communities: onlineCommunities,
        }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.useLastPresence('comm-app-1');
    });
    await waitFor(() => expect(savePresenceOnline).toHaveBeenCalledTimes(1));
    const sent = vi.mocked(savePresenceOnline).mock.calls[0][0].record;
    expect(sent.date).toBe(todayDate());
    expect(sent.cloudId).toBeUndefined();
    expect(sent.items).toEqual([{ playerId: 'p2', status: 'present' }]);
  });

  it('calls onError and skips cache invalidation when savePresenceOnline fails', async () => {
    const onError = vi.fn();
    vi.mocked(savePresenceOnline).mockResolvedValueOnce(
      productError('cloud_unavailable', 'Sem permissão para salvar presença.'),
    );
    const { client, wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

    const { result } = renderHook(
      () =>
        useCommunityPresence({
          online: true,
          userId: 'u1',
          communities: onlineCommunities,
          onError,
        }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    invalidateSpy.mockClear();

    act(() => {
      result.current.setPresenceStatus('comm-app-1', 'p1', 'absent');
    });

    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith('Sem permissão para salvar presença.'),
    );
    expect(result.current.getPresence('comm-app-1')?.items).toEqual([
      { playerId: 'p1', status: 'present' },
    ]);
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it('accumulates rapid back-to-back online taps optimistically without overwriting each other', async () => {
    let resolveFirst!: (val: ReturnType<typeof appOk<CommunityPresence>>) => void;
    let resolveSecond!: (val: ReturnType<typeof appOk<CommunityPresence>>) => void;
    const firstPromise = new Promise<ReturnType<typeof appOk<CommunityPresence>>>((resolve) => {
      resolveFirst = resolve;
    });
    const secondPromise = new Promise<ReturnType<typeof appOk<CommunityPresence>>>((resolve) => {
      resolveSecond = resolve;
    });
    vi.mocked(savePresenceOnline)
      .mockReturnValueOnce(firstPromise)
      .mockReturnValueOnce(secondPromise);

    const { client, wrapper } = makeWrapper();
    const { result } = renderHook(
      () =>
        useCommunityPresence({
          online: true,
          userId: 'u1',
          communities: onlineCommunities,
        }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.setPresenceStatus('comm-app-1', 'p2', 'present');
      result.current.setPresenceStatus('comm-app-1', 'p3', 'maybe');
    });

    expect(
      client
        .getQueryData<CommunityPresence[]>(queryKeys.presenca('u1'))
        ?.find((item) => item.date === todayDate())?.items,
    ).toEqual([
      { playerId: 'p1', status: 'present' },
      { playerId: 'p2', status: 'present' },
      { playerId: 'p3', status: 'maybe' },
    ]);
    await waitFor(() => {
      expect(result.current.getPresence('comm-app-1')?.items).toEqual([
        { playerId: 'p1', status: 'present' },
        { playerId: 'p2', status: 'present' },
        { playerId: 'p3', status: 'maybe' },
      ]);
    });
    expect(savePresenceOnline).toHaveBeenCalledTimes(2);
    expect(vi.mocked(savePresenceOnline).mock.calls[0][0].record.items).toEqual([
      { playerId: 'p1', status: 'present' },
      { playerId: 'p2', status: 'present' },
    ]);
    expect(vi.mocked(savePresenceOnline).mock.calls[1][0].record.items).toEqual([
      { playerId: 'p1', status: 'present' },
      { playerId: 'p2', status: 'present' },
      { playerId: 'p3', status: 'maybe' },
    ]);

    await act(async () => {
      resolveFirst(appOk(vi.mocked(savePresenceOnline).mock.calls[0][0].record));
      resolveSecond(appOk(vi.mocked(savePresenceOnline).mock.calls[1][0].record));
      await Promise.all([firstPromise, secondPromise]);
    });
  });

  it('does not erase a newer optimistic tap when an earlier write fails out of order', async () => {
    const onError = vi.fn();
    let resolveFirst!: (val: ReturnType<typeof productError>) => void;
    let resolveSecond!: (val: ReturnType<typeof appOk<CommunityPresence>>) => void;
    const firstPromise = new Promise<ReturnType<typeof productError>>((resolve) => {
      resolveFirst = resolve;
    });
    const secondPromise = new Promise<ReturnType<typeof appOk<CommunityPresence>>>((resolve) => {
      resolveSecond = resolve;
    });
    vi.mocked(savePresenceOnline)
      .mockReturnValueOnce(firstPromise)
      .mockReturnValueOnce(secondPromise);

    const { client, wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');
    const setQueryDataSpy = vi.spyOn(client, 'setQueryData');
    const { result } = renderHook(
      () =>
        useCommunityPresence({
          online: true,
          userId: 'u1',
          communities: onlineCommunities,
          onError,
        }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    invalidateSpy.mockClear();
    setQueryDataSpy.mockClear();

    let resolveRefetch!: (val: CommunityPresence[]) => void;
    vi.mocked(fetchMyPresence).mockReturnValueOnce(
      new Promise<CommunityPresence[]>((resolve) => {
        resolveRefetch = resolve;
      }),
    );

    act(() => {
      result.current.setPresenceStatus('comm-app-1', 'p2', 'present');
      result.current.setPresenceStatus('comm-app-1', 'p3', 'maybe');
    });
    expect(setQueryDataSpy).toHaveBeenCalledTimes(2);
    setQueryDataSpy.mockClear();

    await act(async () => {
      resolveFirst(productError('cloud_unavailable', 'Falha no primeiro toque.'));
      await firstPromise;
    });

    expect(onError).toHaveBeenCalledWith('Falha no primeiro toque.');
    expect(setQueryDataSpy).not.toHaveBeenCalled();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.presenca('u1') });
    expect(
      client
        .getQueryData<CommunityPresence[]>(queryKeys.presenca('u1'))
        ?.find((item) => item.date === todayDate())?.items,
    ).toEqual([
      { playerId: 'p1', status: 'present' },
      { playerId: 'p2', status: 'present' },
      { playerId: 'p3', status: 'maybe' },
    ]);

    await act(async () => {
      resolveRefetch(makeOnlineRecords());
      resolveSecond(appOk(vi.mocked(savePresenceOnline).mock.calls[1][0].record));
      await secondPromise;
    });
  });

  it('reverts cleanly to confirmed baseline when two rapid taps both fail (offline double-tap)', async () => {
    const onError = vi.fn();
    let resolveFirst!: (val: ReturnType<typeof productError>) => void;
    let resolveSecond!: (val: ReturnType<typeof productError>) => void;
    const firstPromise = new Promise<ReturnType<typeof productError>>((resolve) => {
      resolveFirst = resolve;
    });
    const secondPromise = new Promise<ReturnType<typeof productError>>((resolve) => {
      resolveSecond = resolve;
    });
    vi.mocked(savePresenceOnline)
      .mockReturnValueOnce(firstPromise)
      .mockReturnValueOnce(secondPromise);

    const { client, wrapper } = makeWrapper();
    const { result } = renderHook(
      () =>
        useCommunityPresence({
          online: true,
          userId: 'u1',
          communities: onlineCommunities,
          onError,
        }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    vi.mocked(fetchMyPresence).mockRejectedValue(new Error('offline'));

    act(() => {
      result.current.setPresenceStatus('comm-app-1', 'p2', 'present');
      result.current.setPresenceStatus('comm-app-1', 'p3', 'maybe');
    });

    await waitFor(() => {
      expect(result.current.getPresence('comm-app-1')?.items).toEqual([
        { playerId: 'p1', status: 'present' },
        { playerId: 'p2', status: 'present' },
        { playerId: 'p3', status: 'maybe' },
      ]);
    });

    await act(async () => {
      resolveFirst(productError('cloud_unavailable', 'Sem conexão no toque 1.'));
      await firstPromise;
    });

    await act(async () => {
      resolveSecond(productError('cloud_unavailable', 'Sem conexão no toque 2.'));
      await secondPromise;
    });

    expect(onError).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenNthCalledWith(1, 'Sem conexão no toque 1.');
    expect(onError).toHaveBeenNthCalledWith(2, 'Sem conexão no toque 2.');

    expect(
      client
        .getQueryData<CommunityPresence[]>(queryKeys.presenca('u1'))
        ?.find((item) => item.date === todayDate())?.items,
    ).toEqual([{ playerId: 'p1', status: 'present' }]);
    await waitFor(() => {
      expect(result.current.getPresence('comm-app-1')?.items).toEqual([
        { playerId: 'p1', status: 'present' },
      ]);
    });
  });
});
