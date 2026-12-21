import { useNavigate } from 'react-router';
import { paths } from '@app/appRoutes';
import { buildCommunitiesViewContract } from '@app/screens/communitiesView/communitiesViewContract';
import type { CommunityTab } from '@app/screens/communitiesView/communitiesViewModel';
import { applyCommunityHistoryClear } from '@app/localCommunityUseCases';
import { useShell } from '../shellContext';

export function useCommunitiesContract(input: {
  selectedCommunityId: string | null;
  initialCommunityTab?: CommunityTab;
}) {
  const shell = useShell();
  const navigate = useNavigate();
  const {
    sess,
    play,
    comm,
    championships,
    communityPresence,
    communityRules,
    whatsAppLists,
    auth,
  } = shell;

  return buildCommunitiesViewContract({
    communities: comm.communities,
    players: play.players,
    sessions: sess.sessions,
    games: sess.games,
    pointEvents: sess.pointEvents,
    teams: sess.teams,
    sessionReports: sess.sessionReports,
    championships: championships.championships,
    championshipTeams: championships.championshipTeams,
    championshipRounds: championships.championshipRounds,
    presenceApi: communityPresence,
    whatsAppApi: whatsAppLists,
    rulesApi: communityRules,
    currentUserId: auth.user?.id ?? null,
    isSupabaseConfigured: auth.isSupabaseConfigured,
    globalRole: auth.profile?.role ?? null,
    selectedCommunityId: input.selectedCommunityId,
    initialCommunityTab: input.initialCommunityTab,
    onSelectCommunity: (communityId) =>
      navigate(communityId ? paths.comunidade(communityId) : paths.comunidades),
    onBack: () => navigate(paths.painel),
    onAddCommunity: comm.addCommunity,
    onUpdateCommunity: comm.updateCommunity,
    onDeleteCommunity: (communityId) => {
      if (!window.confirm('Excluir esta comunidade? Os atletas continuarão cadastrados.')) return;
      shell.deleteCommunityAggregate(communityId);
      navigate(paths.comunidades);
    },
    onDuplicateCommunity: (communityId) => {
      comm.duplicateCommunity(communityId);
    },
    onCreateSession: (community, playerIds, rules) =>
      sess.online
        ? navigate(paths.sessaoNova(community.id))
        : shell.createSessionFromCommunity(community, playerIds, rules),
    onViewSession: (sessionId) => {
      const session = sess.sessions.find((item) => item.id === sessionId);
      const communityId = session?.communityId ?? input.selectedCommunityId;
      navigate(communityId ? paths.sessao(communityId, sessionId) : paths.painel);
    },
    onClearCommunityHistory: (communityId) => {
      sess.setSessions((prev) => applyCommunityHistoryClear(prev, communityId));
    },
    onCreateChampionship: championships.createOnline,
    onMaterializeRound: shell.materializeChampionshipRound,
    onDeleteChampionship: shell.deleteChampionshipAggregate,
    onRescheduleRound: championships.rescheduleRoundOnline,
    onSetRoundSkipped: championships.setRoundSkippedOnline,
    onUpdateChampionshipRecurrence: championships.updateRecurrence,
    onLinkedCloudPlayer: (player, communityId) => {
      play.linkCloudPlayer(player, communityId);
    },
  });
}
