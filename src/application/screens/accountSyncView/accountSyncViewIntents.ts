export type AccountSyncViewIntent =
  | { kind: 'refresh' }
  | { kind: 'signOut' }
  | { kind: 'linkGoogleIdentity' }
  | { kind: 'keepMineConflict'; sessionId: string }
  | { kind: 'keepTheirsConflict'; sessionId: string };
