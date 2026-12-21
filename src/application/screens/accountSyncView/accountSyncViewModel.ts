import type { UserProfile } from '@shared/types';
import type { SyncConflictItem } from '../../../components/account/SyncConflictSection';

export interface AccountSyncViewModel {
  user: any;
  profile: UserProfile | null;
  loading: boolean;
  isSupabaseConfigured: boolean;
  isOnline: boolean;
  lastRefreshedAt: string | null;
  refreshing: boolean;
  syncConflicts?: SyncConflictItem[];
  googleEnabled?: boolean;
}
