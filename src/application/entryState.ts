import type { EntryPreview } from '@shared/types';

export type EntryState =
  | { kind: 'loading' }
  | { kind: 'invalid' }
  | { kind: 'readError'; message: string }
  | {
      kind: 'signup' | 'canRequest' | 'pending' | 'member' | 'blocked' | 'unavailable';
      preview: EntryPreview;
      requestError?: string;
    };
export function resolveEntryState(input: {
  preview: EntryPreview | null;
  authReady: boolean;
  loading: boolean;
  readError?: string | null;
  requestError?: string | null;
}): EntryState {
  const { preview, authReady, loading, readError, requestError } = input;
  if (loading) return { kind: 'loading' };
  if (readError) return { kind: 'readError', message: readError };
  if (!preview) return { kind: 'invalid' };
  const base = { preview, requestError: requestError ?? undefined };
  if (
    preview.unavailableReason === 'blocked' ||
    (preview.myStatus !== null && !['active', 'pending'].includes(preview.myStatus))
  )
    return { kind: 'blocked', ...base };
  if (preview.myStatus === 'active' && authReady) return { kind: 'member', ...base };
  if (preview.myStatus === 'pending') return { kind: 'pending', ...base };
  if (preview.unavailableReason) return { kind: 'unavailable', ...base };
  if (!authReady) return { kind: 'signup', ...base };
  if (preview.canRequest) return { kind: 'canRequest', ...base };
  return { kind: 'blocked', ...base };
}
