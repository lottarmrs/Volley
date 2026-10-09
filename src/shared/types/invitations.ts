export type EntryTarget =
  | { kind: 'community'; code: string; sessionId?: string }
  | { kind: 'pelada'; communityId: string; sessionId: string }
  | { kind: 'athlete'; invitationId: string };

export interface SignupOptions {
  captchaToken?: string;
  returnTo?: string;
  athleteInviteToken?: string;
  entryIntent?: EntryTarget;
}

export interface IssuedAthleteInvite {
  id: string;
  token: string;
  expiresAt: string;
}

export type AthleteInvitePreview =
  | { status: 'invalid' }
  | {
      status: 'valid' | 'consumedByMe';
      id: string;
      playerName: string;
      communityId: string;
      communityRouteId: string;
      communityName: string;
      expiresAt: string;
    };

export interface EntryPreview {
  communityId: string;
  communityRouteId: string;
  communityName: string;
  sessionId: string | null;
  sessionName: string | null;
  plannedStartAt: string | null;
  location: string | null;
  listStatus: string | null;
  myStatus: string | null;
  canRequest: boolean;
  unavailableReason: 'disabled' | 'finished' | 'cancelled' | 'blocked' | null;
}

export interface JoinRequestReceipt {
  memberId: string;
  communityId: string;
  status: 'pending' | 'active';
}

export interface InvitationGateway {
  issueAthlete(communityId: string, playerId: string): Promise<IssuedAthleteInvite>;
  revokeAthlete(id: string): Promise<void>;
  previewAthlete(token: string): Promise<AthleteInvitePreview>;
  previewEntry(target: EntryTarget): Promise<EntryPreview | null>;
  requestEntry(target: EntryTarget): Promise<JoinRequestReceipt>;
}
