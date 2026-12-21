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

describe('useWhatsAppListTemplates (local mode)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('hydrates templates and drafts from localStorage with zero arguments', () => {
    const template = makeTemplate({ communityId: 'comm-1' });
    const deleted = makeTemplate({
      id: 'tpl-del',
      communityId: 'comm-1',
      deletedAt: '2026-12-05T10:00:00.000Z',
    });
    const draft = makeDraft({ communityId: 'comm-1' });
    localStorage.setItem(STORAGE_KEYS.whatsAppListTemplates, JSON.stringify([template, deleted]));
    localStorage.setItem(STORAGE_KEYS.whatsAppListDrafts, JSON.stringify([draft]));

    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useWhatsAppListTemplates(), { wrapper });

    expect(result.current.online).toBe(false);
    expect(result.current.loading).toBe(false);
    expect(result.current.templates).toEqual([template]);
    expect(result.current.rawTemplates).toEqual([template, deleted]);
    expect(result.current.getCommunityTemplates('comm-1')).toEqual([template]);
    expect(result.current.getLatestDraft('comm-1')).toEqual(draft);
  });

  it('saves templates and drafts to localStorage and picks latest draft', async () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useWhatsAppListTemplates(), { wrapper });

    act(() => {
      result.current.saveTemplate(makeTemplate({ id: 'tpl-new', communityId: 'comm-1' }));
      result.current.saveDraft(
        makeDraft({ id: 'd1', communityId: 'comm-1', updatedAt: '2026-12-01T10:00:00.000Z' }),
      );
      result.current.saveDraft(
        makeDraft({ id: 'd2', communityId: 'comm-1', updatedAt: '2026-12-10T10:00:00.000Z' }),
      );
    });

    expect(result.current.templates[0]).toMatchObject({ id: 'tpl-new', syncStatus: 'local' });
    expect(result.current.getLatestDraft('comm-1')?.id).toBe('d2');

    act(() => {
      result.current.saveTemplate(
        makeTemplate({ id: 'tpl-new', communityId: 'comm-1', name: 'Editado' }),
      );
    });

    expect(result.current.templates[0]).toMatchObject({
      id: 'tpl-new',
      name: 'Editado',
      syncStatus: 'pending',
    });
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.whatsAppListTemplates)!)).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.whatsAppListDrafts)!)).toHaveLength(2);

    await act(async () => {
      await result.current.refresh();
    });
    expect(fetchMyWhatsApp).not.toHaveBeenCalled();
  });
});

describe('useWhatsAppListTemplates (online mode)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(fetchMyWhatsApp).mockResolvedValue(makeOnlineBundle());
  });

  it('loads from queryKeys.whatsapp(userId), clears legacy localStorage once, and never writes back', async () => {
    localStorage.setItem(STORAGE_KEYS.whatsAppListTemplates, JSON.stringify([{ id: 'old-t' }]));
    localStorage.setItem(STORAGE_KEYS.whatsAppListDrafts, JSON.stringify([{ id: 'old-d' }]));

    const { client, wrapper } = makeWrapper();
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
    expect(localStorage.getItem(STORAGE_KEYS.whatsAppListTemplates)).toBeNull();
    expect(localStorage.getItem(STORAGE_KEYS.whatsAppListDrafts)).toBeNull();
    expect(removeItemSpy).toHaveBeenCalledWith(STORAGE_KEYS.whatsAppListTemplates);
    expect(removeItemSpy).toHaveBeenCalledWith(STORAGE_KEYS.whatsAppListDrafts);
    expect(setItemSpy).not.toHaveBeenCalledWith(
      STORAGE_KEYS.whatsAppListTemplates,
      expect.anything(),
    );
    expect(setItemSpy).not.toHaveBeenCalledWith(STORAGE_KEYS.whatsAppListDrafts, expect.anything());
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
