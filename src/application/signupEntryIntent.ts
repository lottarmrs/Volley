import type { EntryTarget } from '@shared/types';
import { isSafeReturnTo } from './authReturnTo';

export function parseSharedEntryTarget(
  path: string,
): Exclude<EntryTarget, { kind: 'athlete' }> | null {
  if (!isSafeReturnTo(path)) return null;
  try {
    const url = new URL(path, 'https://entry.local');
    const segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (
      segments.some(
        (x) =>
          !x ||
          x.includes('/') ||
          x.includes('\\') ||
          Array.from(x).some((char) => char.charCodeAt(0) < 32),
      )
    )
      return null;
    if (segments.length === 2 && segments[0] === 'convite') {
      const sessionId = url.searchParams.get('pelada') || undefined;
      return { kind: 'community', code: segments[1], ...(sessionId ? { sessionId } : {}) };
    }
    if (
      segments.length === 5 &&
      segments[0] === 'comunidades' &&
      segments[2] === 'sessoes' &&
      segments[4] === 'inscricao'
    )
      return { kind: 'pelada', communityId: segments[1], sessionId: segments[3] };
  } catch {
    return null;
  }
  return null;
}
export function manualEntryReturnTo(path: string): string {
  if (!isSafeReturnTo(path)) return '/painel';
  const url = new URL(path, 'https://entry.local');
  url.searchParams.set('modoEntrada', 'manual');
  return `${url.pathname}${url.search}${url.hash}`;
}
export function shouldAutoRequest({
  signupIntent,
  target,
  suppressAutoRequest,
  authReady,
  myStatus,
}: {
  signupIntent: unknown;
  target: EntryTarget;
  suppressAutoRequest: boolean;
  authReady: boolean;
  myStatus: string | null;
}): boolean {
  if (
    suppressAutoRequest ||
    !authReady ||
    myStatus !== null ||
    !signupIntent ||
    typeof signupIntent !== 'object'
  )
    return false;
  const intent = signupIntent as Record<string, unknown>;
  if (intent.kind !== target.kind) return false;
  if (target.kind === 'pelada')
    return intent.communityId === target.communityId && intent.sessionId === target.sessionId;
  if (target.kind === 'community')
    return intent.code === target.code && intent.sessionId === target.sessionId;
  return intent.invitationId === target.invitationId;
}
