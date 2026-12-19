import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { EntryTarget, InvitationGateway } from '@shared/types';
import { readEntry, requestEntry } from '@app/invitationUseCases';
import { resolveEntryState } from '@app/entryState';
import { queryKeys } from '@app/queryKeys';
import { shouldAutoRequest } from '@app/signupEntryIntent';
import { useAuthSession } from '../app/auth/useAuthSession';

export function useEntryInvite(target: EntryTarget, gateway?: InvitationGateway) {
  const { state: authState, session, authClient } = useAuthSession();
  const location = useLocation();
  const client = useQueryClient();
  const userId = session?.user?.id ?? null;
  const targetKey = JSON.stringify(target);
  const scope = `${userId}:${targetKey}`;
  const current = useRef(scope);
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => {
    current.current = scope;
  }, [scope]);
  useEffect(() => {
    setBusy(false);
  }, [scope]);
  const key = queryKeys.entrada(targetKey, userId);
  const lock = useRef(false);
  const [failure, setFailure] = useState<{ scope: string; message: string } | null>(null);
  const [prepared, setPrepared] = useState<string | null>(null);
  const autoSent = useRef(new Set<string>());
  const cleared = useRef(new Set<string>());
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      const result = await readEntry(target, gateway);
      if (!result.ok) throw new Error(result.error.message);
      return result.value;
    },
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
  });
  const preview = query.data ?? null;
  const authReady = authState.kind === 'ready';
  const suppress = new URLSearchParams(location.search).get('modoEntrada') === 'manual';
  const intent = session?.user?.user_metadata?.signup_entry_intent;
  const request = useCallback(async () => {
    if (lock.current || !authReady) return;
    lock.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const result = await requestEntry(target, gateway);
      if (current.current !== scope) return;
      if (result.ok) {
        client.setQueryData(key, (old: typeof preview) =>
          old ? { ...old, myStatus: result.value.status, canRequest: false } : old,
        );
        await Promise.all([
          client.invalidateQueries({ queryKey: queryKeys.comunidades(userId!) }),
          client.invalidateQueries({ queryKey: queryKeys.membros(result.value.communityId) }),
        ]);
      } else setFailure({ scope, message: result.error.message });
    } finally {
      lock.current = false;
      if (current.current === scope) setBusy(false);
    }
  }, [authReady, targetKey, gateway, scope, client, userId]);
  useEffect(() => {
    if (
      !authReady ||
      preview?.myStatus !== 'active' ||
      preview.unavailableReason === 'blocked' ||
      !userId
    )
      return;
    let active = true;
    void Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.comunidades(userId) }),
      client.invalidateQueries({ queryKey: queryKeys.atletas(userId) }),
      client.invalidateQueries({ queryKey: queryKeys.membros(preview.communityId) }),
    ]).then(() => {
      if (active) setPrepared(scope);
    });
    return () => {
      active = false;
    };
  }, [
    preview?.myStatus,
    preview?.communityId,
    preview?.unavailableReason,
    authReady,
    scope,
    userId,
    client,
  ]);
  const state = resolveEntryState({
    preview,
    authReady,
    loading:
      query.isPending ||
      (preview?.myStatus === 'active' &&
        preview.unavailableReason !== 'blocked' &&
        authReady &&
        !!userId &&
        prepared !== scope),
    readError: query.error?.message,
    requestError: failure?.scope === scope ? failure.message : null,
  });
  useEffect(() => {
    if (
      state.kind !== 'canRequest' ||
      autoSent.current.has(scope) ||
      !shouldAutoRequest({
        signupIntent: intent,
        target,
        suppressAutoRequest: suppress,
        authReady,
        myStatus: preview?.myStatus ?? null,
      })
    )
      return;
    autoSent.current.add(scope);
    void request();
  }, [state.kind, intent, targetKey, suppress, authReady, scope, request, preview?.myStatus]);
  useEffect(() => {
    if (
      !authReady ||
      !intent ||
      !['pending', 'active'].includes(preview?.myStatus ?? '') ||
      cleared.current.has(scope)
    )
      return;
    if (
      !shouldAutoRequest({
        signupIntent: intent,
        target,
        suppressAutoRequest: false,
        authReady,
        myStatus: null,
      })
    )
      return;
    cleared.current.add(scope);
    void authClient.clearSignupIntent().catch(() => {});
  }, [authReady, intent, preview?.myStatus, scope, targetKey, authClient]);
  const retry = useCallback(async () => {
    if (userId && preview?.myStatus === 'active')
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.comunidades(userId) }),
        client.invalidateQueries({ queryKey: queryKeys.atletas(userId) }),
      ]);
    await query.refetch();
  }, [query.refetch, userId, preview?.myStatus, client]);
  return { state, busy, request, retry };
}
