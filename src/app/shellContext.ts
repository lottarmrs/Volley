import { useOutletContext } from 'react-router';
import type { Community, CommunityRules, Player } from '@shared/types';
import type { AppResult } from '@app/appResult';
import type { SessionContextValue } from '@ui/common/useSession';
import type { usePlayers } from '../hooks/usePlayers';
import type { useCommunities } from '../hooks/useCommunities';
import type { useCommunityPresence } from '../hooks/useCommunityPresence';
import type { useCommunityRules } from '../hooks/useCommunityRules';
import type { useWhatsAppListTemplates } from '../hooks/useWhatsAppListTemplates';
import type { useChampionships } from '../hooks/useChampionships';
import type { useAuth } from '../hooks/useAuth';
import type { useToast } from '@ui/common/useToast';
import type { useSessionWizard } from '../hooks/useSessionWizard';
import type { SessionDraft } from '../logic/sessionDraft';

export interface ShellApi {
  sess: SessionContextValue;
  play: ReturnType<typeof usePlayers>;
  comm: ReturnType<typeof useCommunities>;
  communityPresence: ReturnType<typeof useCommunityPresence>;
  communityRules: ReturnType<typeof useCommunityRules>;
  whatsAppLists: ReturnType<typeof useWhatsAppListTemplates>;
  championships: ReturnType<typeof useChampionships>;
  auth: ReturnType<typeof useAuth>;
  toasts: ReturnType<typeof useToast>;
  refreshCloudData: () => Promise<void>;
  cloudRefreshing: boolean;
  lastCloudRefreshAt: string | null;
  wizard: ReturnType<typeof useSessionWizard>;
  currentDeviceId: string;
  sessionDraft: SessionDraft | null;
  pendingChanges: number;
  activeSessionCommunityId: string | null;
  handleExportBackup: () => void;
  handleImportBackup: (file: File) => void;
  handleFinishSession: () => void;
  createSessionFromCommunity: (
    community: Community,
    playerIds: string[],
    rules: CommunityRules,
  ) => void;
  materializeChampionshipRound: (roundId: string) => Promise<AppResult<{ sessionId: string }>>;
  recordChampionshipRoundWalkover: (
    roundId: string,
    winnerChampionshipTeamId: string,
  ) => Promise<AppResult<{ sessionId: string }>>;
  syncChampionshipPlayoffs: (championshipId: string) => Promise<AppResult<{ updated: boolean }>>;
  openChampionshipRoundSession: (roundId: string) => AppResult<void>;
  deleteChampionshipAggregate: (championshipId: string) => Promise<AppResult<void>>;
  deleteCommunityAggregate: (communityId: string) => void;
  applyGuestPlayer: (player: Player, editDetails: boolean, communityId: string) => void;
  reactivateGuestPlayerForSession: (
    playerId: string,
    editDetails: boolean,
    communityId: string,
    canEdit: boolean,
  ) => void;
}

export function useShell(): ShellApi {
  return useOutletContext<ShellApi>();
}

export interface CommunityShellApi extends ShellApi {
  community: Community;
}

export function useCommunityShell(): CommunityShellApi {
  return useOutletContext<CommunityShellApi>();
}
