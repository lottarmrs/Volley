import type { Community, WhatsAppListDraft, WhatsAppListTemplate } from '@shared/types';
import { fetchOnlineRows, mapDbToDraft } from '@infra/supabase/operationalCloudService';
import { whatsappTemplateCloudService } from '@infra/supabase/whatsappTemplateCloudService';

export interface WhatsAppBundle {
  templates: WhatsAppListTemplate[];
  drafts: WhatsAppListDraft[];
}

export interface WhatsAppReadGateway {
  fetchTemplates(): Promise<WhatsAppListTemplate[]>;
  fetchDraftRows(): Promise<Record<string, unknown>[]>;
}

const defaultGateway: WhatsAppReadGateway = {
  fetchTemplates: () => whatsappTemplateCloudService.fetchAll(),
  fetchDraftRows: () => fetchOnlineRows('whatsapp_list_drafts'),
};

export function emptyWhatsAppBundle(): WhatsAppBundle {
  return {
    templates: [],
    drafts: [],
  };
}

const norm = (value: unknown) => (typeof value === 'string' ? value.toLowerCase() : '');

function buildCommunityAppIdMap(communities: ReadonlyArray<Community>): Map<string, string> {
  const map = new Map<string, string>();
  for (const community of communities) {
    if (community.cloudId) map.set(norm(community.cloudId), community.id);
    map.set(norm(community.id), community.id);
  }
  return map;
}

export function assembleWhatsAppBundle(input: {
  templates: WhatsAppListTemplate[];
  drafts: WhatsAppListDraft[];
  communities: Community[];
}): WhatsAppBundle {
  const communityAppIds = buildCommunityAppIdMap(input.communities);
  const translateCommunityId = (value: string) => communityAppIds.get(norm(value)) ?? value;

  return {
    templates: input.templates
      .filter((template) => !template.deletedAt)
      .map((template) => ({
        ...template,
        communityId: translateCommunityId(template.communityId),
      })),
    drafts: input.drafts
      .filter((draft) => !draft.deletedAt)
      .map((draft) => ({
        ...draft,
        communityId: translateCommunityId(draft.communityId),
      })),
  };
}

export async function fetchMyWhatsApp(
  communities: Community[],
  gateway: WhatsAppReadGateway = defaultGateway,
): Promise<WhatsAppBundle> {
  const [templates, draftRows] = await Promise.all([
    gateway.fetchTemplates(),
    gateway.fetchDraftRows(),
  ]);
  return assembleWhatsAppBundle({
    templates,
    drafts: draftRows.map(mapDbToDraft),
    communities,
  });
}
