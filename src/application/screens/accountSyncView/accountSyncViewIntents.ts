export type AccountSyncViewIntent =
  | { kind: 'refresh' }
  | { kind: 'signOut' }
  | { kind: 'linkGoogleIdentity' };
