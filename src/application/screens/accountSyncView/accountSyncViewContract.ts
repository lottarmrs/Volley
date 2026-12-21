import type { UserProfile } from '@shared/types';
import type { SyncConflictItem } from '../../../components/account/SyncConflictSection';
import type { ScreenContract } from '../screenContract';
import type { AccountSyncViewModel } from './accountSyncViewModel';
import type { AccountSyncViewIntent } from './accountSyncViewIntents';

export interface AccountSyncViewContractInput {
  user: any;
  profile: UserProfile | null;
  loading: boolean;
  isSupabaseConfigured: boolean;
  isOnline: boolean;
  lastRefreshedAt: string | null;
  refreshing: boolean;
  syncConflicts?: SyncConflictItem[];
  googleEnabled?: boolean;

  onRefreshCloudData: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onLinkGoogleIdentity: () => Promise<void>;
  onKeepMineConflict?: (sessionId: string) => void;
  onKeepTheirsConflict?: (sessionId: string) => void;
}

function buildModel(input: AccountSyncViewContractInput): AccountSyncViewModel {
  return {
    user: input.user,
    profile: input.profile,
    loading: input.loading,
    isSupabaseConfigured: input.isSupabaseConfigured,
    isOnline: input.isOnline,
    lastRefreshedAt: input.lastRefreshedAt,
    refreshing: input.refreshing,
    syncConflicts: input.syncConflicts,
    googleEnabled: input.googleEnabled,
  };
}

export function buildAccountSyncViewContract(
  input: AccountSyncViewContractInput,
): ScreenContract<AccountSyncViewModel, AccountSyncViewIntent> {
  const model = buildModel(input);
  const dispatch = async (intent: AccountSyncViewIntent): Promise<void> => {
    switch (intent.kind) {
      case 'refresh':
        await input.onRefreshCloudData();
        return;
      case 'signOut':
        await input.onSignOut();
        return;
      case 'linkGoogleIdentity':
        await input.onLinkGoogleIdentity();
        return;
      case 'keepMineConflict':
        if (input.onKeepMineConflict) input.onKeepMineConflict(intent.sessionId);
        return;
      case 'keepTheirsConflict':
        if (input.onKeepTheirsConflict) input.onKeepTheirsConflict(intent.sessionId);
        return;
    }
  };
  return { model, dispatch };
}
