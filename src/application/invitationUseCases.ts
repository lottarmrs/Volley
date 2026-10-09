import type { EntryTarget, InvitationGateway } from '@shared/types';
import { invitationCloudService } from '@infra/supabase/invitationCloudService';
import { appOk, offlineError, technicalError, type AppResult } from './appResult';
import { OFFLINE_MESSAGE, isNetworkError } from './onlineErrors';

async function perform<T>(work: () => Promise<T>, message: string): Promise<AppResult<T>> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false)
    return offlineError(OFFLINE_MESSAGE);
  try {
    return appOk(await work());
  } catch (error) {
    return isNetworkError(error) ? offlineError(OFFLINE_MESSAGE) : technicalError(message, error);
  }
}
export const issueAthleteInvite = (
  communityId: string,
  playerId: string,
  gateway: InvitationGateway = invitationCloudService,
) =>
  perform(
    () => gateway.issueAthlete(communityId, playerId),
    'Não foi possível gerar o convite. Tente de novo.',
  );
export const revokeAthleteInvite = (
  id: string,
  gateway: InvitationGateway = invitationCloudService,
) => perform(() => gateway.revokeAthlete(id), 'Não foi possível revogar o convite. Tente de novo.');
export const readAthleteInvite = (
  token: string,
  gateway: InvitationGateway = invitationCloudService,
) =>
  perform(
    () => gateway.previewAthlete(token),
    'Não foi possível carregar o convite. Tente de novo.',
  );
export const readEntry = (
  target: EntryTarget,
  gateway: InvitationGateway = invitationCloudService,
) =>
  perform(() => gateway.previewEntry(target), 'Não foi possível carregar os dados. Tente de novo.');
export const requestEntry = (
  target: EntryTarget,
  gateway: InvitationGateway = invitationCloudService,
) =>
  perform(() => gateway.requestEntry(target), 'Não foi possível enviar seu pedido. Tentar de novo');
