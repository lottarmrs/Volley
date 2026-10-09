import type {
  AthleteInvitePreview,
  EntryPreview,
  EntryTarget,
  InvitationGateway,
  JoinRequestReceipt,
} from '@shared/types';
import { supabase, isSupabaseConfigured } from '../../lib/supabaseClient';
import type { RpcClient } from './sessionCohortCloudService';

function invalid(): never {
  throw new Error('Resposta inválida do serviço de convites.');
}
function row(data: unknown): Record<string, unknown> {
  const single = Array.isArray(data) && data.length === 1 ? data[0] : data;
  if (!single || typeof single !== 'object' || Array.isArray(single)) return invalid();
  return single as Record<string, unknown>;
}
function text(value: unknown): string {
  if (typeof value !== 'string' || !value) return invalid();
  return value;
}
function nullable(value: unknown): string | null {
  if (value === null) return null;
  return text(value);
}
function entry(data: unknown): EntryPreview | null {
  if (data === null) return null;
  const r = row(data);
  if (typeof r.can_request !== 'boolean') return invalid();
  const reason = nullable(r.unavailable_reason);
  if (reason !== null && !['disabled', 'finished', 'cancelled', 'blocked'].includes(reason))
    return invalid();
  return {
    communityId: text(r.community_id),
    communityRouteId: text(r.community_route_id),
    communityName: text(r.community_name),
    sessionId: nullable(r.session_id),
    sessionName: nullable(r.session_name),
    plannedStartAt: nullable(r.planned_start_at),
    location: nullable(r.location),
    listStatus: nullable(r.list_status),
    myStatus: nullable(r.my_status),
    canRequest: r.can_request,
    unavailableReason: reason as EntryPreview['unavailableReason'],
  };
}
function receipt(data: unknown): JoinRequestReceipt {
  const r = row(data);
  if (r.status !== 'pending' && r.status !== 'active') return invalid();
  return {
    memberId: text(r.member_id ?? r.id),
    communityId: text(r.community_id),
    status: r.status,
  };
}
export function createInvitationCloudService(client: RpcClient): InvitationGateway {
  async function call(name: string, args: Record<string, unknown>) {
    const { data, error } = await client.rpc(name, args);
    if (error) throw error;
    return data;
  }
  return {
    async issueAthlete(communityId, playerId) {
      const r = row(
        await call('issue_athlete_signup_invite', {
          p_community_id: communityId,
          p_player_id: playerId,
        }),
      );
      return { id: text(r.id), token: text(r.token), expiresAt: text(r.expires_at) };
    },
    async revokeAthlete(id) {
      await call('revoke_athlete_signup_invite', { p_invitation_id: id });
    },
    async previewAthlete(token): Promise<AthleteInvitePreview> {
      const r = row(await call('preview_athlete_signup_invite', { p_token: token }));
      if (r.status === 'invalid') return { status: 'invalid' };
      if (r.status !== 'valid' && r.status !== 'consumedByMe') return invalid();
      return {
        status: r.status,
        id: text(r.id),
        playerName: text(r.player_name),
        communityId: text(r.community_id),
        communityRouteId: text(r.community_route_id),
        communityName: text(r.community_name),
        expiresAt: text(r.expires_at),
      };
    },
    async previewEntry(target) {
      if (target.kind === 'pelada')
        return entry(
          await call('preview_pelada_entry', {
            p_community_ref: target.communityId,
            p_session_id: target.sessionId,
          }),
        );
      if (target.kind === 'community')
        return entry(
          await call('preview_community_entry', {
            p_code: target.code,
            p_session_id: target.sessionId ?? null,
          }),
        );
      return entry(
        await call('preview_athlete_invite_entry', { p_invitation_id: target.invitationId }),
      );
    },
    async requestEntry(target: EntryTarget) {
      if (target.kind === 'pelada')
        return receipt(await call('request_pelada_entry', { p_session_id: target.sessionId }));
      if (target.kind === 'community')
        return receipt(await call('request_to_join_community', { p_code: target.code }));
      return receipt(
        await call('request_athlete_invite_entry', { p_invitation_id: target.invitationId }),
      );
    },
  };
}
const unavailable: RpcClient = {
  rpc: async () => {
    throw new Error('Serviço de convites indisponível.');
  },
};
export const invitationCloudService = createInvitationCloudService(
  isSupabaseConfigured && supabase ? (supabase as unknown as RpcClient) : unavailable,
);
