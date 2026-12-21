import type { UserProfile } from '@shared/types';

export interface AccountSyncViewModel {
  user: any;
  profile: UserProfile | null;
  loading: boolean;
  isSupabaseConfigured: boolean;
  isOnline: boolean;
  lastRefreshedAt: string | null;
  refreshing: boolean;
  googleEnabled?: boolean;
}
