import { useLocation, useParams, useSearchParams } from 'react-router';
import { useEntryInvite } from '@hooks/useEntryInvite';
import { locationReturnPath, withReturnTo } from '@app/authReturnTo';
import { manualEntryReturnTo } from '@app/signupEntryIntent';
import { EntryInviteView } from '../../components/community/EntryInviteView';
import { isSupabaseConfigured } from '../../lib/supabaseClient';
import { useAuthSession } from '../auth/useAuthSession';
import { AccountRequiredView } from '../../components/onboarding/AccountRequiredView';

export function CommunityInviteRoute() {
  const location = useLocation();
  const { state } = useAuthSession();
  if (!isSupabaseConfigured)
    return state.kind === 'anonymous' ? (
      <AccountRequiredView pathname={locationReturnPath(location)} />
    ) : (
      <EntryInviteView
        state={{ kind: 'invalid' }}
        busy={false}
        onRequest={() => {}}
        onRetry={() => {}}
      />
    );
  return <CloudCommunityInvite />;
}
function CloudCommunityInvite() {
  const { codigo = '' } = useParams();
  const [params] = useSearchParams();
  const location = useLocation();
  const sessionId = params.get('pelada') || undefined;
  const { state, busy, request, retry } = useEntryInvite({
    kind: 'community',
    code: codigo,
    ...(sessionId ? { sessionId } : {}),
  });
  const path = locationReturnPath(location);
  const p = 'preview' in state ? state.preview : null;
  const to = p
    ? p.sessionId
      ? `/comunidades/${encodeURIComponent(p.communityRouteId)}/sessoes/${encodeURIComponent(p.sessionId)}/inscricao`
      : `/comunidades/${encodeURIComponent(p.communityRouteId)}`
    : undefined;
  return (
    <EntryInviteView
      state={state}
      busy={busy}
      onRequest={() => void request()}
      onRetry={() => void retry()}
      signupTo={withReturnTo('/cadastro', path)}
      signinTo={withReturnTo('/entrar', manualEntryReturnTo(path))}
      continueTo={to}
    />
  );
}
export default CommunityInviteRoute;
