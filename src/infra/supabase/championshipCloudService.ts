import { supabase } from '../../lib/supabaseClient';
import type {
  Championship,
  ChampionshipRequest,
  ChampionshipRound,
  ChampionshipTeam,
} from '../../types';

type DbRecord = Record<string, any>;
export type ChampionshipCloudClient = Pick<typeof supabase, 'from' | 'rpc'>;

function toTimestamptz(value: string): string {
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
}

export function mapChampionshipToDb(local: Championship, ownerId: string): DbRecord {
  return {
    id: local.cloudId || undefined,
    owner_id: ownerId,
    community_id: local.communityId,
    name: local.name,
    format: local.format,
    classification_points: local.classificationPoints || {},
    regulation: local.regulation || {},
    recurrence_days_of_week: local.recurrenceRule.daysOfWeek,
    recurrence_time: local.recurrenceRule.time,
    recurrence_start_date: local.recurrenceRule.startDate,
    recurrence_end_date: local.recurrenceRule.endDate || null,
    local_id: local.id,
    deleted_at: local.deletedAt || null,
    created_at: local.createdAt,
    updated_at: local.updatedAt || new Date().toISOString(),
  };
}

export function mapDbToChampionship(db: DbRecord): Championship {
  return {
    id: db.local_id || db.id,
    communityId: db.community_id,
    name: db.name,
    format: db.format,
    classificationPoints: db.classification_points || {},
    regulation: db.regulation && Object.keys(db.regulation).length > 0 ? db.regulation : undefined,
    recurrenceRule: {
      daysOfWeek: db.recurrence_days_of_week || [],
      time: db.recurrence_time,
      startDate: db.recurrence_start_date,
      endDate: db.recurrence_end_date || null,
    },
    cloudId: db.id,
    syncStatus: 'synced',
    lastSyncedAt: new Date().toISOString(),
    deletedAt: db.deleted_at || undefined,
    createdAt: db.created_at,
    updatedAt: db.updated_at,
  };
}

export function mapChampionshipTeamToDb(
  local: ChampionshipTeam,
  championshipCloudId: string,
): DbRecord {
  return {
    id: local.cloudId || undefined,
    championship_id: championshipCloudId,
    name: local.name,
    player_ids: local.playerIds || [],
    captain_player_id: local.captainPlayerId || null,
    court_positions: local.courtPositions || {},
    local_id: local.id,
    deleted_at: local.deletedAt || null,
    updated_at: local.updatedAt || new Date().toISOString(),
  };
}

export function mapDbToChampionshipTeam(db: DbRecord): ChampionshipTeam {
  return {
    id: db.local_id || db.id,
    championshipId: db.championship_id,
    name: db.name,
    playerIds: db.player_ids || [],
    captainPlayerId: db.captain_player_id || undefined,
    courtPositions:
      db.court_positions && Object.keys(db.court_positions).length > 0
        ? db.court_positions
        : undefined,
    cloudId: db.id,
    syncStatus: 'synced',
    lastSyncedAt: new Date().toISOString(),
    deletedAt: db.deleted_at || undefined,
    updatedAt: db.updated_at,
  };
}

export function mapChampionshipRoundToDb(
  local: ChampionshipRound,
  championshipCloudId: string,
  teamACloudId: string | null,
  teamBCloudId: string | null,
): DbRecord {
  return {
    championship_id: championshipCloudId,
    round: local.round,
    stage: local.stage || 'group',
    slot_index: local.slotIndex ?? 1,
    seed_a: local.seedA ?? null,
    seed_b: local.seedB ?? null,
    label: local.label ?? null,
    team_a_id: teamACloudId,
    team_b_id: teamBCloudId,
    scheduled_date: toTimestamptz(local.scheduledDate),
    skipped: !!local.skipped,
    session_id: local.sessionId || null,
    local_id: local.id,
    deleted_at: local.deletedAt || null,
    updated_at: local.updatedAt || new Date().toISOString(),
  };
}

export function mapDbToChampionshipRound(db: DbRecord): ChampionshipRound {
  return {
    id: db.local_id || db.id,
    championshipId: db.championship_id,
    round: db.round,
    stage: db.stage || 'group',
    slotIndex: db.slot_index ?? 1,
    seedA: db.seed_a ?? undefined,
    seedB: db.seed_b ?? undefined,
    label: db.label ?? undefined,
    teamAId: db.team_a_id ?? null,
    teamBId: db.team_b_id ?? null,
    scheduledDate: db.scheduled_date,
    skipped: db.skipped,
    sessionId: db.session_id || undefined,
    cloudId: db.id,
    syncStatus: 'synced',
    lastSyncedAt: new Date().toISOString(),
    deletedAt: db.deleted_at || undefined,
    updatedAt: db.updated_at,
  };
}

export function mapDbToChampionshipRequest(db: DbRecord): ChampionshipRequest {
  return {
    id: db.id,
    championshipId: db.championship_id,
    kind: db.kind,
    status: db.status,
    requestedByPlayerId: db.requested_by_player_id || db.requested_by_user_id || '',
    requestedByTeamId: db.requested_by_team_id,
    roundId: db.round_id || undefined,
    proposedDate: db.proposed_date || undefined,
    acceptedByCaptainId: db.accepted_by_captain_id || undefined,
    proposedTeamName: db.proposed_team_name || undefined,
    approvedByAdminId: db.approved_by_user_id || undefined,
    createdAt: db.created_at,
    updatedAt: db.updated_at,
  };
}

export function createChampionshipCloudService(client: ChampionshipCloudClient = supabase) {
  return {
    async fetchAll(): Promise<Championship[]> {
      const { data, error } = await client.from('championships').select('*');

      if (error) throw error;
      return (data || []).map(mapDbToChampionship);
    },

    async fetchAllActive(): Promise<Championship[]> {
      const { data, error } = await client.from('championships').select('*').is('deleted_at', null);

      if (error) throw error;
      return (data || []).map(mapDbToChampionship);
    },

    async fetchTeams(championshipCloudId: string): Promise<ChampionshipTeam[]> {
      const { data, error } = await client
        .from('championship_teams')
        .select('*')
        .eq('championship_id', championshipCloudId);

      if (error) throw error;
      return (data || []).map(mapDbToChampionshipTeam);
    },

    async fetchAllTeams(championshipCloudIds: string[]): Promise<ChampionshipTeam[]> {
      if (championshipCloudIds.length === 0) return [];
      const { data, error } = await client
        .from('championship_teams')
        .select('*')
        .in('championship_id', championshipCloudIds)
        .is('deleted_at', null);

      if (error) throw error;
      return (data || []).map(mapDbToChampionshipTeam);
    },

    async fetchRounds(championshipCloudId: string): Promise<ChampionshipRound[]> {
      const { data, error } = await client
        .from('championship_rounds')
        .select('*')
        .eq('championship_id', championshipCloudId);

      if (error) throw error;
      return (data || []).map(mapDbToChampionshipRound);
    },

    async fetchAllRounds(championshipCloudIds: string[]): Promise<ChampionshipRound[]> {
      if (championshipCloudIds.length === 0) return [];
      const { data, error } = await client
        .from('championship_rounds')
        .select('*')
        .in('championship_id', championshipCloudIds)
        .is('deleted_at', null);

      if (error) throw error;
      return (data || []).map(mapDbToChampionshipRound);
    },

    async fetchAllRequests(championshipCloudIds: string[]): Promise<ChampionshipRequest[]> {
      if (championshipCloudIds.length === 0) return [];
      const { data, error } = await client
        .from('championship_requests')
        .select('*')
        .in('championship_id', championshipCloudIds);

      if (error) throw error;
      return (data || []).map(mapDbToChampionshipRequest);
    },

    async upsertChampionship(local: Championship, ownerId: string): Promise<Championship> {
      const { data, error } = await client
        .from('championships')
        .upsert(mapChampionshipToDb(local, ownerId), { onConflict: 'id' })
        .select()
        .single();

      if (error) throw error;
      return mapDbToChampionship(data);
    },

    async upsertTeam(
      local: ChampionshipTeam,
      championshipCloudId: string,
    ): Promise<ChampionshipTeam> {
      const { data, error } = await client
        .from('championship_teams')
        .upsert(mapChampionshipTeamToDb(local, championshipCloudId), { onConflict: 'id' })
        .select()
        .single();

      if (error) throw error;
      return mapDbToChampionshipTeam(data);
    },

    async upsertRound(
      local: ChampionshipRound,
      championshipCloudId: string,
      teamACloudId: string | null,
      teamBCloudId: string | null,
    ): Promise<ChampionshipRound> {
      const { data, error } = await client
        .from('championship_rounds')
        .upsert(mapChampionshipRoundToDb(local, championshipCloudId, teamACloudId, teamBCloudId), {
          onConflict: 'championship_id,local_id',
        })
        .select()
        .single();

      if (error) throw error;
      return mapDbToChampionshipRound(data);
    },

    async setPlayoffTeams(
      championshipCloudId: string,
      assignments: { roundId: string; teamAId: string; teamBId: string }[],
    ): Promise<ChampionshipRound[]> {
      const { data, error } = await client.rpc('set_championship_playoff_teams', {
        p_championship_id: championshipCloudId,
        p_assignments: assignments,
      });
      if (error) throw error;
      return (data || []).map(mapDbToChampionshipRound);
    },

    async softDeleteChampionship(championshipCloudId: string): Promise<void> {
      const now = new Date().toISOString();
      const { error: championshipError } = await client
        .from('championships')
        .update({ deleted_at: now, updated_at: now })
        .eq('id', championshipCloudId);
      if (championshipError) throw championshipError;

      const { error: teamsError } = await client
        .from('championship_teams')
        .update({ deleted_at: now, updated_at: now })
        .eq('championship_id', championshipCloudId);
      if (teamsError) throw teamsError;

      const { error: roundsError } = await client
        .from('championship_rounds')
        .update({ deleted_at: now, updated_at: now })
        .eq('championship_id', championshipCloudId);
      if (roundsError) throw roundsError;
    },

    async linkRoundToSession(roundCloudId: string, sessionCloudId: string): Promise<void> {
      const { error } = await client.rpc('link_championship_round_to_session', {
        p_round_id: roundCloudId,
        p_session_id: sessionCloudId,
      });
      if (error) throw error;
    },

    async rescheduleRound(roundCloudId: string, scheduledDate: string): Promise<ChampionshipRound> {
      const { data, error } = await client.rpc('reschedule_championship_round', {
        p_round_id: roundCloudId,
        p_scheduled_date: toTimestamptz(scheduledDate),
      });
      if (error) throw error;
      return mapDbToChampionshipRound(data);
    },

    async setRoundSkipped(roundCloudId: string, skipped: boolean): Promise<void> {
      const { error } = await client
        .from('championship_rounds')
        .update({ skipped, updated_at: new Date().toISOString() })
        .eq('id', roundCloudId);
      if (error) throw error;
    },

    async setTeamCourtPositions(
      teamCloudId: string,
      courtPositions: NonNullable<ChampionshipTeam['courtPositions']>,
    ): Promise<ChampionshipTeam> {
      const { data, error } = await client.rpc('set_championship_team_court_positions', {
        p_team_id: teamCloudId,
        p_court_positions: courtPositions,
      });
      if (error) throw error;
      return mapDbToChampionshipTeam(data);
    },

    async createRequest(input: {
      championshipCloudId: string;
      kind: ChampionshipRequest['kind'];
      requestedByTeamCloudId: string;
      roundCloudId?: string;
      proposedDate?: string;
      proposedTeamName?: string;
    }): Promise<ChampionshipRequest> {
      const { data, error } = await client.rpc('create_championship_request', {
        p_championship_id: input.championshipCloudId,
        p_kind: input.kind,
        p_requested_by_team_id: input.requestedByTeamCloudId,
        p_round_id: input.roundCloudId ?? null,
        p_proposed_date: input.proposedDate ? toTimestamptz(input.proposedDate) : null,
        p_proposed_team_name: input.proposedTeamName ?? null,
      });
      if (error) throw error;
      return mapDbToChampionshipRequest(data);
    },

    async respondRequest(
      requestId: string,
      action: 'accept' | 'reject',
    ): Promise<ChampionshipRequest> {
      const { data, error } = await client.rpc('respond_championship_request', {
        p_request_id: requestId,
        p_action: action,
      });
      if (error) throw error;
      return mapDbToChampionshipRequest(data);
    },

    async decideRequest(
      requestId: string,
      action: 'approve' | 'reject',
    ): Promise<ChampionshipRequest> {
      const { data, error } = await client.rpc('decide_championship_request', {
        p_request_id: requestId,
        p_action: action,
      });
      if (error) throw error;
      return mapDbToChampionshipRequest(data);
    },
  };
}

export const championshipCloudService = createChampionshipCloudService(supabase);
