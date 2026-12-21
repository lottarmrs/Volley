import {
  useState,
  useEffect,
  useCallback,
  useContext,
  useMemo,
  useRef,
  type SetStateAction,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Community, Session, Team, Game, PointEvent, GameReport, SessionReport } from '../types';
import { propagateKnockoutResults } from '../logic/tournament';
import { buildSessionDeletionResult } from '../application/sessionLifecycleUseCases';
import { fetchMyCommunities } from '../application/communityDataQueries';
import {
  emptySessionBundle,
  fetchMySessions,
  type SessionBundle,
} from '../application/sessionDataQueries';
import {
  defaultSessionWriteGateway,
  persistSessionBundleChanges,
} from '../application/sessionWrites';
import { queryKeys } from '../application/queryKeys';
import { createInvalidationBatcher } from '../application/invalidationBatcher';
import { readAfterWrites } from '../application/readAfterWrites';
import { OFFLINE_MESSAGE, toOnlineError } from '../application/onlineErrors';
import { offlineError, type AppError } from '../application/appResult';
import { ToastContext } from '../ui/common/useToast';
import { useOnlineAccount, type OnlineStatus } from './useOnlineList';
import { useConnectivity } from './useConnectivity';

type BundleField = keyof SessionBundle;

function resolve<T>(value: SetStateAction<T>, prev: T): T {
  return typeof value === 'function' ? (value as (prev: T) => T)(prev) : value;
}

export function useSessions() {
  const { online, userId } = useOnlineAccount();
  const queryClient = useQueryClient();
  const toasts = useContext(ToastContext);
  const key = useMemo(() => queryKeys.peladas(userId ?? ''), [userId]);

  const writeChain = useRef<Promise<void>>(Promise.resolve());
  const writeVersion = useRef(0);
  const { onlineAt } = useConnectivity();

  const query = useQuery({
    queryKey: key,
    enabled: online,
    queryFn: async () => {
      const communities = await queryClient.ensureQueryData<Community[]>({
        queryKey: queryKeys.comunidades(userId ?? ''),
        queryFn: fetchMyCommunities,
      });
      return readAfterWrites({
        fetch: () => fetchMySessions(communities),
        settled: () => writeChain.current,
        version: () => writeVersion.current,
      });
    },
  });
  const remote = online && userId ? (query.data ?? emptySessionBundle()) : emptySessionBundle();

  const [writeError, setWriteError] = useState<AppError | null>(null);
  const conferir = useRef(
    createInvalidationBatcher(
      (keys) => {
        for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
      },
      { delayMs: 800, maxWaitMs: 3000 },
    ),
  );
  useEffect(() => {
    const lote = conferir.current;
    return () => lote.cancel();
  }, []);

  const report = useCallback(
    (error: AppError) => {
      setWriteError(error);
      toasts?.push(error.message, 'error');
    },
    [toasts],
  );

  const communityCloudId = useCallback(
    (appId: string | null | undefined) => {
      if (!appId) return null;
      const communities =
        queryClient.getQueryData<Community[]>(queryKeys.comunidades(userId ?? '')) ?? [];
      return communities.find((community) => community.id === appId)?.cloudId ?? null;
    },
    [queryClient, userId],
  );

  const writeField = useCallback(
    <K extends BundleField>(field: K, value: SetStateAction<SessionBundle[K]>) => {
      if (!online || !userId) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        report(offlineError(OFFLINE_MESSAGE).error);
        return;
      }
      const prev = queryClient.getQueryData<SessionBundle>(key) ?? emptySessionBundle();
      const nextField = resolve(value, prev[field]);
      if (nextField === prev[field]) return;
      const next = { ...prev, [field]: nextField } as SessionBundle;
      writeVersion.current += 1;
      void queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData(key, next);
      writeChain.current = writeChain.current
        .then(async () => {
          await persistSessionBundleChanges(
            prev,
            next,
            { userId, communityCloudId },
            defaultSessionWriteGateway,
          );
          setWriteError(null);
          conferir.current.add([key]);
        })
        .catch((error) => {
          report(toOnlineError(error));
          void queryClient.invalidateQueries({ queryKey: key });
        });
    },
    [communityCloudId, key, online, queryClient, report, userId],
  );

  const setSessions = useCallback(
    (value: SetStateAction<Session[]>) => writeField('sessions', value),
    [writeField],
  );
  const setTeams = useCallback(
    (value: SetStateAction<Team[]>) => writeField('teams', value),
    [writeField],
  );
  const setGames = useCallback(
    (value: SetStateAction<Game[]>) => writeField('games', value),
    [writeField],
  );
  const setPointEvents = useCallback(
    (value: SetStateAction<PointEvent[]>) => writeField('pointEvents', value),
    [writeField],
  );
  const setGameReports = useCallback(
    (value: SetStateAction<GameReport[]>) => writeField('gameReports', value),
    [writeField],
  );
  const setSessionReports = useCallback(
    (value: SetStateAction<SessionReport[]>) => writeField('sessionReports', value),
    [writeField],
  );

  const currentSessions = remote.sessions;
  const currentTeams = remote.teams;
  const currentGames = remote.games;
  const currentPointEvents = remote.pointEvents;
  const currentGameReports = remote.gameReports;
  const livePointEvents = useMemo(
    () => currentPointEvents.filter((point) => !point.deletedAt),
    [currentPointEvents],
  );
  const currentSessionReports = remote.sessionReports;

  const [activeId, setActiveId] = useState<string | null | undefined>(undefined);
  const [draftActive, setDraftActive] = useState<Session | null>(null);
  const adopted = useMemo(() => {
    const live = currentSessions.filter((session) => session.status === 'active');
    return (
      live.find((session) => session.controlledByUserId === userId) ??
      live.find((session) => session.cloudOwnerId === userId) ??
      null
    );
  }, [currentSessions, userId]);
  const onlineActive =
    activeId === undefined
      ? adopted
      : activeId === null
        ? null
        : (currentSessions.find((session) => session.id === activeId) ??
          (draftActive?.id === activeId ? draftActive : null));
  const activeSession = online && userId ? onlineActive : null;

  const setActiveSession = useCallback(
    (value: SetStateAction<Session | null>) => {
      if (!online || !userId) return;
      const next = resolve(value, onlineActive);
      if (!next) {
        setActiveId(null);
        setDraftActive(null);
        return;
      }
      setActiveId(next.id);
      const existing = currentSessions.find((session) => session.id === next.id);
      if (existing) {
        setDraftActive(null);
        if (existing !== next) {
          writeField('sessions', (prev) =>
            prev.map((session) => (session.id === next.id ? next : session)),
          );
        }
      } else {
        setDraftActive(next);
      }
    },
    [currentSessions, online, onlineActive, userId, writeField],
  );

  useEffect(() => {
    setWriteError(null);
  }, [onlineAt]);

  useEffect(() => {
    if (!activeSession || activeSession.type !== 'tournament' || !activeSession.config) return;
    const config = activeSession.config;
    if (config.type !== 'tournament') return;
    if (
      config.format !== 'knockout' &&
      config.format !== 'groups_knockout' &&
      !(config.format === 'round_robin' && config.roundRobinPlayoffs)
    )
      return;

    const propagated = propagateKnockoutResults(currentGames, activeSession.id, config);
    if (JSON.stringify(propagated) !== JSON.stringify(currentGames)) {
      setGames(propagated);
    }
  }, [currentGames, activeSession, setGames]);

  const updateActiveSession = useCallback(
    (s: Session) => {
      setActiveSession(s);
    },
    [setActiveSession],
  );

  const deleteSession = useCallback(
    (sessionId: string) => {
      if (!online || !userId) return;
      const result = buildSessionDeletionResult({
        sessionId,
        sessions: currentSessions,
        games: currentGames,
        pointEvents: currentPointEvents,
        teams: currentTeams,
        gameReports: currentGameReports,
        sessionReports: currentSessionReports,
        now: new Date().toISOString(),
      });

      setSessions(result.sessions);
      setGames(result.games);
      setPointEvents(result.pointEvents);
      setTeams(result.teams);
      setGameReports(result.gameReports);
      setSessionReports(result.sessionReports);
    },
    [
      currentGameReports,
      currentGames,
      currentPointEvents,
      currentSessionReports,
      currentSessions,
      currentTeams,
      online,
      setGameReports,
      setGames,
      setPointEvents,
      setSessionReports,
      setSessions,
      setTeams,
      userId,
    ],
  );

  const readError = online && query.error ? toOnlineError(query.error) : null;
  const error = writeError ?? readError;
  const status: OnlineStatus = {
    loading: online && query.isPending,
    error,
    readError,
    offline: error?.kind === 'offline_unavailable',
  };

  return {
    sessions: currentSessions.filter((s) => !s.deletedAt),
    rawSessions: currentSessions,
    setSessions,
    deleteSession,
    activeSession,
    setActiveSession,
    updateActiveSession,
    teams: currentTeams,
    setTeams,
    games: currentGames,
    setGames,
    pointEvents: livePointEvents,
    rawPointEvents: currentPointEvents,
    setPointEvents,
    gameReports: currentGameReports,
    setGameReports,
    sessionReports: currentSessionReports,
    setSessionReports,
    online,
    status,
    refresh: () => queryClient.invalidateQueries({ queryKey: key }),
    flush: () => writeChain.current,
  };
}
