import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appOk, productError } from '../application/appResult';
import { queryKeys } from '../application/queryKeys';
import { fetchMyWhatsApp, type WhatsAppBundle } from '../application/whatsappDataQueries';
import { saveWhatsAppDraftOnline, saveWhatsAppTemplateOnline } from '../application/whatsappWrites';
import { STORAGE_KEYS } from '../storage/localStorageRepository';
import type { Community, WhatsAppListDraft, WhatsAppListTemplate } from '../types';
import { useWhatsAppListTemplates } from './useWhatsAppListTemplates';

vi.mock('../application/whatsappDataQueries', async (importOriginal) => {
  const original = await importOriginal<typeof import('../application/whatsappDataQueries')>();
  return { ...original, fetchMyWhatsApp: vi.fn() };
});

vi.mock('../application/whatsappWrites', () => ({
  saveWhatsAppTemplateOnline: vi.fn(),
  saveWhatsAppDraftOnline: vi.fn(),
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

function makeTemplate(overrides: Partial<WhatsAppListTemplate> = {}): WhatsAppListTemplate {
  return {
    id: 'tpl-1',
    communityId: 'comm-app-1',
    name: 'Terça Noite',
    title: 'Pelada de Terça',
    settersCount: 2,
    mainSlotsCount: 10,
    reserveSlotsCount: 4,
    settersSectionTitle: 'Levantadores',
    reserveSectionTitle: 'Espera',
    showLockIcon: false,
    paymentSymbol: '💰',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

function makeDraft(overrides: Partial<WhatsAppListDraft> = {}): WhatsAppListDraft {
  return {
    id: 'draft-1',
    communityId: 'comm-app-1',
    title: 'Lista de Terça',
    date: '2026-12-22',
    setters: [],
    mainSlots: [],
    reserveSlots: [],
    settersSectionTitle: 'Levantadores',
    reserveSectionTitle: 'Espera',
    showLockIcon: false,
    paymentSymbol: '💰',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

const onlineCommunities = [{ id: 'comm-app-1', cloudId: 'comm-cloud-1' } as Community];

function makeOnlineBundle(): WhatsAppBundle {
  return {
    templates: [
      makeTemplate({
        id: 'tpl-1',
        communityId: 'comm-cloud-1',
        cloudId: 'tpl-cloud-1',
        syncStatus: 'synced',
      }),
    ],
    drafts: [
      makeDraft({
        id: 'draft-old',
        communityId: 'comm-cloud-1',
        updatedAt: '2026-12-10T10:00:00.000Z',
      }),
      makeDraft({
        id: 'draft-new',
        communityId: 'comm-cloud-1',
        cloudId: 'draft-cloud-new',
        updatedAt: '2026-12-20T10:00:00.000Z',
        syncStatus: 'synced',
      }),
    ],
  };
}

describe('useWhatsAppListTemplates (unauthenticated / online-only)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('ignores localStorage and returns empty arrays when unauthenticated', () => {
    const template = makeTemplate({ communityId: 'comm-1' });
    const draft = makeDraft({ communityId: 'comm-1' });
    localStorage.setItem(STORAGE_KEYS.whatsAppListTemplates, JSON.stringify([template]));
    localStorage.setItem(STORAGE_KEYS.whatsAppListDrafts, JSON.stringify([draft]));

    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem');
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const removeItemSpy = vi.spyOn(Storage.prototype, 'removeItem');

    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useWhatsAppListTemplates(), { wrapper });

    expect(result.current.online).toBe(false);
    expect(result.current.loading).toBe(false);
    expect(result.current.templates).toEqual([]);
    expect(result.current.rawTemplates).toEqual([]);
    expect(result.current.drafts).toEqual([]);
    expect(result.current.getCommunityTemplates('comm-1')).toEqual([]);
    expect(result.current.getLatestDraft('comm-1')).toBeUndefined();
    expect(getItemSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(removeItemSpy).not.toHaveBeenCalled();
  });

  it('ignores template, draft writes and refresh when unauthenticated', async () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useWhatsAppListTemplates(), { wrapper });

    act(() => {
      result.current.saveTemplate(makeTemplate({ id: 'tpl-new', communityId: 'comm-1' }));
      result.current.saveDraft(makeDraft({ id: 'd1', communityId: 'comm-1' }));
    });

    await act(async () => {
      await result.current.refresh();
    });

    expect(result.current.templates).toEqual([]);
    expect(result.current.drafts).toEqual([]);
    expect(saveWhatsAppTemplateOnline).not.toHaveBeenCalled();
    expect(saveWhatsAppDraftOnline).not.toHaveBeenCalled();
    expect(fetchMyWhatsApp).not.toHaveBeenCalled();
  });
});

describe('useWhatsAppListTemplates (online mode)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(fetchMyWhatsApp).mockResolvedValue(makeOnlineBundle());
  });

  it('loads from queryKeys.whatsapp(userId) without touching localStorage', async () => {
    const { client, wrapper } = makeWrapper();
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem');
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const removeItemSpy = vi.spyOn(Storage.prototype, 'removeItem');

    const { result } = renderHook(
      () =>
        useWhatsAppListTemplates({
          online: true,
          userId: 'u1',
          communities: onlineCommunities,
        }),
      { wrapper },
    );

    expect(result.current.online).toBe(true);
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(fetchMyWhatsApp).toHaveBeenCalledWith(onlineCommunities);
    expect(client.getQueryState(queryKeys.whatsapp('u1'))?.status).toBe('success');
    expect(result.current.templates[0].communityId).toBe('comm-app-1');
    expect(result.current.getLatestDraft('comm-app-1')?.id).toBe('draft-new');
    expect(getItemSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(removeItemSpy).not.toHaveBeenCalled();
  });

  it('re-translates cached cloud communityIds synchronously when communities arrive late', async () => {
    const { wrapper } = makeWrapper();
    const { result, rerender } = renderHook(
      ({ communities }) =>
        useWhatsAppListTemplates({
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
    expect(result.current.templates[0].communityId).toBe('comm-cloud-1');
    expect(result.current.drafts[0].communityId).toBe('comm-cloud-1');

    rerender({ communities: onlineCommunities });
    expect(result.current.templates[0].communityId).toBe('comm-app-1');
    expect(result.current.drafts[0].communityId).toBe('comm-app-1');
    expect(result.current.getCommunityTemplates('comm-app-1')).toHaveLength(1);
  });

  it('saves templates and drafts online with stamped metadata and invalidates queryKeys.whatsapp(userId)', async () => {
    vi.mocked(saveWhatsAppTemplateOnline).mockImplementation(async (input) =>
      appOk({ ...input.template, syncStatus: 'synced' }),
    );
    vi.mocked(saveWhatsAppDraftOnline).mockImplementation(async (input) =>
      appOk({ ...input.draft, syncStatus: 'synced' }),
    );
    const { client, wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

    const { result } = renderHook(
      () =>
        useWhatsAppListTemplates({
          online: true,
          userId: 'u1',
          communities: onlineCommunities,
        }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    invalidateSpy.mockClear();

    act(() => {
      result.current.saveTemplate(makeTemplate({ id: 'tpl-new', name: 'Novo' }));
    });
    await waitFor(() => expect(saveWhatsAppTemplateOnline).toHaveBeenCalledTimes(1));
    expect(saveWhatsAppTemplateOnline).toHaveBeenLastCalledWith({
      ownerId: 'u1',
      communities: onlineCommunities,
      template: expect.objectContaining({
        id: 'tpl-new',
        name: 'Novo',
        syncStatus: 'local',
      }),
    });

    act(() => {
      result.current.saveTemplate(makeTemplate({ id: 'tpl-1', name: 'Atualizado' }));
    });
    await waitFor(() => expect(saveWhatsAppTemplateOnline).toHaveBeenCalledTimes(2));
    expect(saveWhatsAppTemplateOnline).toHaveBeenLastCalledWith({
      ownerId: 'u1',
      communities: onlineCommunities,
      template: expect.objectContaining({
        id: 'tpl-1',
        name: 'Atualizado',
        syncStatus: 'pending',
      }),
    });

    act(() => {
      result.current.saveDraft(makeDraft({ id: 'draft-new', title: 'Atualizado' }));
    });
    await waitFor(() => expect(saveWhatsAppDraftOnline).toHaveBeenCalledTimes(1));
    expect(saveWhatsAppDraftOnline).toHaveBeenLastCalledWith({
      ownerId: 'u1',
      communities: onlineCommunities,
      draft: expect.objectContaining({
        id: 'draft-new',
        title: 'Atualizado',
      }),
    });

    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledTimes(3));
    for (const [args] of invalidateSpy.mock.calls) {
      expect(args?.queryKey).toEqual(queryKeys.whatsapp('u1'));
    }

    await act(async () => {
      await result.current.refresh();
    });
    expect(invalidateSpy).toHaveBeenCalledTimes(4);
  });

  it('calls onError and skips invalidation when online writes fail', async () => {
    const onError = vi.fn();
    vi.mocked(saveWhatsAppTemplateOnline).mockResolvedValueOnce(
      productError('cloud_unavailable', 'Falha ao salvar modelo.'),
    );
    vi.mocked(saveWhatsAppDraftOnline).mockResolvedValueOnce(
      productError('cloud_unavailable', 'Falha ao salvar rascunho.'),
    );
    const { client, wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

    const { result } = renderHook(
      () =>
        useWhatsAppListTemplates({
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
      result.current.saveTemplate(makeTemplate({ id: 'tpl-1', name: 'Falhou' }));
    });
    await waitFor(() => expect(onError).toHaveBeenCalledWith('Falha ao salvar modelo.'));

    act(() => {
      result.current.saveDraft(makeDraft({ id: 'draft-new', title: 'Falhou' }));
    });
    await waitFor(() => expect(onError).toHaveBeenCalledWith('Falha ao salvar rascunho.'));

    expect(invalidateSpy).not.toHaveBeenCalled();
  });
});
