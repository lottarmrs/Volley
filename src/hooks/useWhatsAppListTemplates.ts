import { useCallback, useEffect, useMemo, useRef } from 'react';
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

  const query = useQuery({
    queryKey: queryKeys.whatsapp(userId ?? ''),
    queryFn: () => fetchMyWhatsApp(communitiesRef.current),
    enabled: isOnline,
  });

  const remoteBundle = useMemo(() => {
    if (!isOnline || !query.data) return emptyWhatsAppBundle();
    return assembleWhatsAppBundle({
      templates: query.data.templates,
      drafts: query.data.drafts,
      communities,
    });
  }, [communities, isOnline, query.data]);

  const rawTemplates = remoteBundle.templates;
  const drafts = remoteBundle.drafts;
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
      if (!isOnline || !userId) return;
      const now = new Date().toISOString();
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
      if (!isOnline || !userId) return;
      const now = new Date().toISOString();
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
