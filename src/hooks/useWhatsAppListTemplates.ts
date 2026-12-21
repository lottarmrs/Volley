import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  saveLocalWhatsAppListDraft,
  saveLocalWhatsAppListTemplate,
  selectCommunityWhatsAppListTemplates,
  selectLatestWhatsAppListDraft,
  selectVisibleWhatsAppListTemplates,
} from '../application/localWhatsAppListUseCases';
import { queryKeys } from '../application/queryKeys';
import {
  assembleWhatsAppBundle,
  emptyWhatsAppBundle,
  fetchMyWhatsApp,
} from '../application/whatsappDataQueries';
import { saveWhatsAppDraftOnline, saveWhatsAppTemplateOnline } from '../application/whatsappWrites';
import { STORAGE_KEYS, loadFromStorage, saveToStorage } from '../storage/localStorageRepository';
import type { Community, WhatsAppListDraft, WhatsAppListTemplate } from '../types';

export interface UseWhatsAppListTemplatesOptions {
  online?: boolean;
  userId?: string | null;
  communities?: Community[];
  onError?: (message: string) => void;
}

const EMPTY_COMMUNITIES: Community[] = [];

export function useWhatsAppListTemplates(options: UseWhatsAppListTemplatesOptions = {}) {
  const userId = options.userId ?? null;
  const isOnline = Boolean(options.online && userId);
  const communities = options.communities ?? EMPTY_COMMUNITIES;
  const onError = options.onError;

  const queryClient = useQueryClient();
  const communitiesRef = useRef(communities);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    communitiesRef.current = communities;
  }, [communities]);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const [localTemplates, setLocalTemplates] = useState<WhatsAppListTemplate[]>(() =>
    loadFromStorage<WhatsAppListTemplate[]>(STORAGE_KEYS.whatsAppListTemplates, []),
  );
  const [localDrafts, setLocalDrafts] = useState<WhatsAppListDraft[]>(() =>
    loadFromStorage<WhatsAppListDraft[]>(STORAGE_KEYS.whatsAppListDrafts, []),
  );

  useEffect(() => {
    if (!isOnline) saveToStorage(STORAGE_KEYS.whatsAppListTemplates, localTemplates);
  }, [isOnline, localTemplates]);
  useEffect(() => {
    if (!isOnline) saveToStorage(STORAGE_KEYS.whatsAppListDrafts, localDrafts);
  }, [isOnline, localDrafts]);

  const query = useQuery({
    queryKey: queryKeys.whatsapp(userId ?? ''),
    queryFn: () => fetchMyWhatsApp(communitiesRef.current),
    enabled: isOnline,
  });

  const clearedForUserRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isOnline || !userId || !query.isSuccess) return;
    if (clearedForUserRef.current === userId) return;
    clearedForUserRef.current = userId;
    localStorage.removeItem(STORAGE_KEYS.whatsAppListTemplates);
    localStorage.removeItem(STORAGE_KEYS.whatsAppListDrafts);
  }, [isOnline, query.isSuccess, userId]);

  const remoteBundle = useMemo(() => {
    if (!isOnline || !query.data) return emptyWhatsAppBundle();
    return assembleWhatsAppBundle({
      templates: query.data.templates,
      drafts: query.data.drafts,
      communities,
    });
  }, [communities, isOnline, query.data]);

  const rawTemplates = isOnline ? remoteBundle.templates : localTemplates;
  const drafts = isOnline ? remoteBundle.drafts : localDrafts;
  const rawTemplatesRef = useRef(rawTemplates);
  const draftsRef = useRef(drafts);
  useEffect(() => {
    rawTemplatesRef.current = rawTemplates;
  }, [rawTemplates]);
  useEffect(() => {
    draftsRef.current = drafts;
  }, [drafts]);

  const refresh = useCallback(async () => {
    if (isOnline && userId) {
      await queryClient.invalidateQueries({ queryKey: queryKeys.whatsapp(userId) });
    }
  }, [isOnline, queryClient, userId]);

  const saveTemplate = useCallback(
    (template: WhatsAppListTemplate) => {
      const now = new Date().toISOString();
      if (!isOnline || !userId) {
        setLocalTemplates((prev) =>
          saveLocalWhatsAppListTemplate({ templates: prev, template, now }),
        );
        return;
      }
      const nextTemplates = saveLocalWhatsAppListTemplate({
        templates: rawTemplatesRef.current,
        template,
        now,
      });
      const updatedTemplate = nextTemplates.find((item) => item.id === template.id);
      if (!updatedTemplate) return;
      void saveWhatsAppTemplateOnline({
        ownerId: userId,
        template: updatedTemplate,
        communities: communitiesRef.current,
      }).then((result) => {
        if (result.ok) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.whatsapp(userId) });
        } else {
          onErrorRef.current?.(result.error.message);
        }
      });
    },
    [isOnline, queryClient, userId],
  );

  const saveDraft = useCallback(
    (draft: WhatsAppListDraft) => {
      const now = new Date().toISOString();
      if (!isOnline || !userId) {
        setLocalDrafts((prev) => saveLocalWhatsAppListDraft({ drafts: prev, draft, now }));
        return;
      }
      const nextDrafts = saveLocalWhatsAppListDraft({
        drafts: draftsRef.current,
        draft,
        now,
      });
      const updatedDraft = nextDrafts.find((item) => item.id === draft.id);
      if (!updatedDraft) return;
      void saveWhatsAppDraftOnline({
        ownerId: userId,
        draft: updatedDraft,
        communities: communitiesRef.current,
      }).then((result) => {
        if (result.ok) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.whatsapp(userId) });
        } else {
          onErrorRef.current?.(result.error.message);
        }
      });
    },
    [isOnline, queryClient, userId],
  );

  const getCommunityTemplates = useCallback(
    (communityId: string) => {
      return selectCommunityWhatsAppListTemplates({ templates: rawTemplates, communityId });
    },
    [rawTemplates],
  );

  const getLatestDraft = useCallback(
    (communityId: string) => {
      return selectLatestWhatsAppListDraft({ drafts, communityId });
    },
    [drafts],
  );

  return useMemo(
    () => ({
      online: isOnline,
      loading: isOnline && query.isLoading,
      refresh,
      templates: selectVisibleWhatsAppListTemplates(rawTemplates),
      rawTemplates,
      drafts,
      setTemplates: setLocalTemplates,
      setDrafts: setLocalDrafts,
      saveTemplate,
      saveDraft,
      getCommunityTemplates,
      getLatestDraft,
    }),
    [
      isOnline,
      query.isLoading,
      refresh,
      rawTemplates,
      drafts,
      saveTemplate,
      saveDraft,
      getCommunityTemplates,
      getLatestDraft,
    ],
  );
}
