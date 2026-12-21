import type { Community, WhatsAppListDraft, WhatsAppListTemplate } from '@shared/types';
import { operationalCloudService } from '@infra/supabase/operationalCloudService';
import { whatsappTemplateCloudService } from '@infra/supabase/whatsappTemplateCloudService';
import { appOk, offlineError, productError, type AppResult } from './appResult';
import { OFFLINE_MESSAGE, toOnlineError } from './onlineErrors';

export interface WhatsAppWriteGateway {
  upsertTemplate(
    local: WhatsAppListTemplate,
    ownerId: string,
    communityCloudId: string,
  ): Promise<WhatsAppListTemplate>;
  softDeleteTemplate(cloudId: string): Promise<void>;
  bulkUpsertDrafts(locals: WhatsAppListDraft[], ownerId: string): Promise<WhatsAppListDraft[]>;
  bulkSoftDeleteDrafts(cloudIds: string[]): Promise<void>;
}

export interface WhatsAppWriteDeps {
  gateway?: WhatsAppWriteGateway;
  isOnline?: () => boolean;
}

const defaultGateway: WhatsAppWriteGateway = {
  upsertTemplate: (local, ownerId, communityCloudId) =>
    whatsappTemplateCloudService.upsert(local, ownerId, communityCloudId),
  softDeleteTemplate: (cloudId) => whatsappTemplateCloudService.softDelete(cloudId),
  bulkUpsertDrafts: (locals, ownerId) => operationalCloudService.bulkUpsertDrafts(locals, ownerId),
  bulkSoftDeleteDrafts: (cloudIds) =>
    operationalCloudService.bulkSoftDelete('whatsapp_list_drafts', cloudIds),
};

const defaultIsOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;
const norm = (value: string) => value.toLowerCase();

function checkOnline(deps?: WhatsAppWriteDeps): boolean {
  return (deps?.isOnline ?? defaultIsOnline)();
}

function resolveCommunityCloudId(
  communities: ReadonlyArray<Community>,
  communityId: string,
): string | null {
  const key = norm(communityId);
  const community = communities.find(
    (item) => norm(item.id) === key || (item.cloudId ? norm(item.cloudId) === key : false),
  );
  return community?.cloudId?.trim() || null;
}

export async function saveWhatsAppTemplateOnline(
  input: { ownerId: string; template: WhatsAppListTemplate; communities: Community[] },
  deps?: WhatsAppWriteDeps,
): Promise<AppResult<WhatsAppListTemplate>> {
  if (!checkOnline(deps)) {
    return offlineError(OFFLINE_MESSAGE);
  }
  const communityCloudId = resolveCommunityCloudId(input.communities, input.template.communityId);
  if (!communityCloudId) {
    return productError(
      'cloud_unavailable',
      'A comunidade precisa estar na nuvem antes de salvar o modelo.',
    );
  }
  const gateway = deps?.gateway ?? defaultGateway;
  try {
    if (input.template.deletedAt && input.template.cloudId) {
      await gateway.softDeleteTemplate(input.template.cloudId);
      return appOk({ ...input.template, syncStatus: 'synced' });
    }
    const saved = await gateway.upsertTemplate(input.template, input.ownerId, communityCloudId);
    return appOk({ ...saved, communityId: input.template.communityId, syncStatus: 'synced' });
  } catch (error) {
    return { ok: false, error: toOnlineError(error) };
  }
}

export async function saveWhatsAppDraftOnline(
  input: { ownerId: string; draft: WhatsAppListDraft; communities: Community[] },
  deps?: WhatsAppWriteDeps,
): Promise<AppResult<WhatsAppListDraft>> {
  if (!checkOnline(deps)) {
    return offlineError(OFFLINE_MESSAGE);
  }
  const communityCloudId = resolveCommunityCloudId(input.communities, input.draft.communityId);
  if (!communityCloudId) {
    return productError(
      'cloud_unavailable',
      'A comunidade precisa estar na nuvem antes de salvar o rascunho.',
    );
  }
  const gateway = deps?.gateway ?? defaultGateway;
  try {
    if (input.draft.deletedAt && input.draft.cloudId) {
      await gateway.bulkSoftDeleteDrafts([input.draft.cloudId]);
      return appOk({ ...input.draft, syncStatus: 'synced' });
    }
    const [saved] = await gateway.bulkUpsertDrafts(
      [{ ...input.draft, communityId: communityCloudId }],
      input.ownerId,
    );
    if (!saved) {
      return productError('cloud_unavailable', 'Não foi possível salvar o rascunho na nuvem.');
    }
    return appOk({ ...saved, communityId: input.draft.communityId, syncStatus: 'synced' });
  } catch (error) {
    return { ok: false, error: toOnlineError(error) };
  }
}
