import { useEffect } from 'react';
import { Navigate, Outlet, useLocation, useOutletContext, useParams } from 'react-router';
import { useEntryInvite } from '@hooks/useEntryInvite';
import { locationReturnPath, withReturnTo, clearReturnTo } from '@app/authReturnTo';
import { manualEntryReturnTo } from '@app/signupEntryIntent';
import { isSupabaseConfigured } from '../../lib/supabaseClient';
import { EntryInviteView } from '../../components/community/EntryInviteView';
import { AccountRequiredView } from '../../components/onboarding/AccountRequiredView';
import { useAuthSession } from '../auth/useAuthSession';
import type { ShellApi } from '../shellContext';

function CloudEntryGate() {
  const { communityId = '', sessionId = '' } = useParams();
  const location = useLocation();
  const context = useOutletContext<ShellApi>();
  const { state, busy, request, retry } = useEntryInvite({
    kind: 'pelada',
    communityId,
    sessionId,
  });
  const comm = context?.comm;
  const canOpen =
    state.kind === 'member' &&
    communityId === state.preview.communityRouteId &&
    (!comm ||
      (!comm.status.loading &&
        !comm.status.readError &&
        comm.communities.some((c) => c.id === state.preview.communityRouteId)));
  useEffect(() => {
    if (canOpen) clearReturnTo();
  }, [canOpen]);
  if (state.kind === 'member') {
    if (comm?.status.readError)
      return (
        <EntryInviteView
          state={{
            kind: 'readError',
            message: 'Não foi possível carregar a comunidade. Tente de novo.',
          }}
          busy={false}
          onRequest={() => {}}
          onRetry={() => void retry()}
        />
      );
    if (comm?.status.loading)
      return (
        <EntryInviteView
          state={{ kind: 'loading' }}
          busy={false}
          onRequest={() => {}}
          onRetry={() => {}}
        />
      );
    if (comm && !comm.communities.some((c) => c.id === state.preview.communityRouteId))
      return (
        <EntryInviteView
          state={{
            kind: 'readError',
            message: 'Não foi possível carregar a comunidade. Tente de novo.',
          }}
          busy={false}
          onRequest={() => {}}
          onRetry={() => void retry()}
        />
      );
    if (communityId !== state.preview.communityRouteId)
      return (
        <Navigate
          replace
          to={`/comunidades/${encodeURIComponent(state.preview.communityRouteId)}/sessoes/${encodeURIComponent(sessionId)}/inscricao${location.search}${location.hash}`}
        />
      );
    return <Outlet context={context} />;
  }
  const path = locationReturnPath(location);
  return (
    <EntryInviteView
      state={state}
      busy={busy}
      onRequest={() => void request()}
      onRetry={() => void retry()}
      signupTo={withReturnTo('/cadastro', path)}
      signinTo={withReturnTo('/entrar', manualEntryReturnTo(path))}
    />
  );
}
export function PeladaEntryGate() {
  const { state } = useAuthSession();
  const context = useOutletContext();
  const location = useLocation();
  if (!isSupabaseConfigured)
    return state.kind === 'ready' ? (
      <Outlet context={context} />
    ) : (
      <AccountRequiredView pathname={locationReturnPath(location)} />
    );
  return <CloudEntryGate />;
}
