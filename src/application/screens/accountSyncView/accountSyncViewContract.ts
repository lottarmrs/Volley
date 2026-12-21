import type { UserProfile } from '@shared/types';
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
  googleEnabled?: boolean;

  onRefreshCloudData: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onLinkGoogleIdentity: () => Promise<void>;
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
    }
  };
  return { model, dispatch };
}
