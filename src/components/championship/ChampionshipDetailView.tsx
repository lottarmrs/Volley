import React, { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Gavel,
  Play,
  Shield,
  Trash2,
  Trophy,
  Users,
} from 'lucide-react';
import { useShell } from '../../app/shellContext';
import { useCanManageSessions } from '../../hooks/useCanManageSessions';
import { useChampionshipRealtime } from '../../hooks/useChampionshipRealtime';
import { useCommunityPermissions } from '../../hooks/useCommunityPermissions';
import { paths } from '../../application/appRoutes';
import {
  getRoundPlayStatus,
  getSeasonStandings,
  getSeasonAwards,
  resolveChampionshipPlayoffs,
} from '../../application/championshipUseCases';
import { getWeekByeTeamIds } from '../../logic/championshipSchedule';
import { calculateRecentForm } from '../../application/championshipGovernanceUseCases';
import { VolleyballCourtLineup } from './VolleyballCourtLineup';
import type { ChampionshipRequest, ChampionshipRound, ChampionshipTeam } from '../../types';

function formatAverage(value: number): string {
  return value === Infinity ? '∞' : value.toFixed(2);
}

function formatSlotTime(scheduledDate?: string): string {
  if (!scheduledDate) return '';
  const parsed = new Date(scheduledDate);
  if (!Number.isNaN(parsed.getTime())) {
    const hh = String(parsed.getHours()).padStart(2, '0');
    const mm = String(parsed.getMinutes()).padStart(2, '0');
    return `${hh}h${mm}`;
  }
  const match = scheduledDate.match(/T(\d{2}):(\d{2})/);
  return match ? `${match[1]}h${match[2]}` : '';
}

function toDateTimeLocalValue(scheduledDate: string): string {
  const parsed = new Date(scheduledDate);
  if (!Number.isNaN(parsed.getTime())) {
    const year = parsed.getFullYear();
    const month = String(parsed.getMonth() + 1).padStart(2, '0');
    const day = String(parsed.getDate()).padStart(2, '0');
    const hours = String(parsed.getHours()).padStart(2, '0');
    const minutes = String(parsed.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day}T${hours}:${minutes}`;
  }
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(scheduledDate) ? scheduledDate.slice(0, 16) : '';
}

export function ChampionshipDetailView({ championshipId }: { championshipId?: string }) {
  const navigate = useNavigate();
  const {
    comm,
    play,
    championships,
    sess,
    auth,
    materializeChampionshipRound,
    recordChampionshipRoundWalkover,
    syncChampionshipPlayoffs,
    openChampionshipRoundSession,
    deleteChampionshipAggregate,
  } = useShell();

  const [activeTab, setActiveTab] = useState<
    'tabela' | 'rodadas' | 'elencos' | 'premios' | 'governanca'
  >('tabela');
  const [selectedRoundIndex, setSelectedRoundIndex] = useState(0);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [pedidoRodadaId, setPedidoRodadaId] = useState('');
  const [pedidoData, setPedidoData] = useState('');
  const [pedidoTimeId, setPedidoTimeId] = useState('');
  const [erroGovernanca, setErroGovernanca] = useState<string | null>(null);
  const [erroRodada, setErroRodada] = useState<string | null>(null);
  const [feedbackRodada, setFeedbackRodada] = useState<string | null>(null);
  const [erroExclusao, setErroExclusao] = useState<string | null>(null);
  const [savingLineup, setSavingLineup] = useState(false);
  const [lineupError, setLineupError] = useState<string | null>(null);
  const [processandoGovernanca, setProcessandoGovernanca] = useState(false);
  const [walkoverRoundId, setWalkoverRoundId] = useState<string | null>(null);
  const [walkoverWinnerId, setWalkoverWinnerId] = useState('');
  const [savingWalkover, setSavingWalkover] = useState(false);
  const [syncingPlayoffs, setSyncingPlayoffs] = useState(false);

  const championship = championships.championships.find((c) => c.id === championshipId);
  const handleRealtimeChange = useCallback(() => {
    void championships.refresh();
  }, [championships]);
  useChampionshipRealtime(championship?.cloudId ?? null, handleRealtimeChange);

  const teams = useMemo(
    () => championships.championshipTeams.filter((t) => t.championshipId === championshipId),
    [championships.championshipTeams, championshipId],
  );
  const rounds = useMemo(
    () =>
      championships.championshipRounds
        .filter((r) => r.championshipId === championshipId)
        .sort((a, b) => a.round - b.round || (a.slotIndex ?? 1) - (b.slotIndex ?? 1)),
    [championships.championshipRounds, championshipId],
  );

  const community = comm.communities.find((c) => c.id === championship?.communityId);
  const { canEditRules: podeAdministrar } = useCommunityPermissions(community ?? null);
  const { allowed: canManageSessions } = useCanManageSessions(community ?? null);
  const canManageRounds = podeAdministrar || canManageSessions;
  const isOnline = Boolean(championships.online);

  const authState = auth?.state;
  const accountPlayerId =
    authState && 'account' in authState
      ? authState.account?.playerId
      : authState && 'playerId' in authState
        ? authState.playerId
        : undefined;

  const myPlayerId = useMemo(() => {
    const userId = auth?.user?.id;
    const players = play?.players ?? [];
    const matched = players.find(
      (p) =>
        (userId && p.userId === userId) ||
        (accountPlayerId && (p.id === accountPlayerId || p.cloudId === accountPlayerId)),
    );
    return matched?.id ?? accountPlayerId ?? null;
  }, [accountPlayerId, auth?.user?.id, play?.players]);

  const myCaptainTeamIds = useMemo(
    () =>
      new Set(
        teams
          .filter((t) => Boolean(myPlayerId && t.captainPlayerId === myPlayerId))
          .map((t) => t.id),
      ),
    [myPlayerId, teams],
  );

  // Group Rounds
  const roundNumbers = Array.from(new Set(rounds.map((r) => r.round))).sort(
    (a: number, b: number) => a - b,
  );
  const currentRoundNumber = roundNumbers[selectedRoundIndex] || 1;
  const currentRoundMatches = rounds.filter((r) => r.round === currentRoundNumber);

  // Standings
  const standings = useMemo(() => {
    if (!championship) return [];
    return getSeasonStandings({
      championshipTeams: teams,
      championshipTeamIds: teams.map((t) => t.id),
      classificationPoints: championship.classificationPoints,
      standingsRules: championship.regulation?.standingsRules,
      sessionTeams: sess?.teams || [],
      games: sess?.games || [],
    });
  }, [championship, teams, sess?.teams, sess?.games]);

  const playoffResolution = useMemo(() => {
    if (!championship) return null;
    return resolveChampionshipPlayoffs({
      championship,
      teams,
      rounds,
      sessionTeams: sess?.teams || [],
      games: sess?.games || [],
    });
  }, [championship, teams, rounds, sess?.teams, sess?.games]);

  // Awards
  const awards = useMemo(() => {
    if (!championship) return null;
    return getSeasonAwards(
      sess?.pointEvents || [],
      play?.players || [],
      sess?.teams || [],
      teams.map((t) => t.id),
      championship.classificationPoints,
      sess?.games || [],
      teams,
      championship.regulation?.standingsRules,
    );
  }, [championship, teams, sess?.pointEvents, sess?.teams, sess?.games, play?.players]);

  if (!championship) {
    return (
      <div className="card card-border bg-base-200 p-8 text-center space-y-4 my-8">
        <Trophy className="w-12 h-12 text-base-content/30 mx-auto" />
        <h3 className="text-lg font-bold">Liga não encontrada</h3>
        <button
          type="button"
          className="btn btn-primary min-h-[44px] px-4"
          onClick={() => navigate(paths.ligas)}
        >
          Voltar para as Ligas
        </button>
      </div>
    );
  }

  const activeTeam = teams.find((t) => t.id === selectedTeamId) || teams[0];
  const activeTeamCaptain = activeTeam?.captainPlayerId
    ? (play?.players || []).find((p) => p.id === activeTeam.captainPlayerId)
    : undefined;
  const canEditActiveLineup =
    canManageRounds || Boolean(activeTeam && myCaptainTeamIds.has(activeTeam.id));

  const handleDelete = async () => {
    if (
      !window.confirm(
        `Excluir a liga "${championship.name}"? A classificação, as rodadas e os times inscritos vão junto, e não dá para desfazer. As peladas já jogadas continuam no histórico da comunidade.`,
      )
    ) {
      return;
    }
    setErroExclusao(null);
    const result = deleteChampionshipAggregate
      ? await deleteChampionshipAggregate(championship.id)
      : await championships.deleteChampionshipOnline(championship.id);
    if (!result.ok) {
      setErroExclusao(result.error.message);
      return;
    }
    navigate(paths.ligas);
  };

  const requests = (championships.championshipRequests || []).filter(
    (r) => r.championshipId === championship.id,
  );
  const canCreateRequest = podeAdministrar || myCaptainTeamIds.size > 0 || !isOnline;
  const requestableTeams =
    podeAdministrar || !isOnline ? teams : teams.filter((t) => myCaptainTeamIds.has(t.id));
  const effectivePedidoTimeId =
    pedidoTimeId && requestableTeams.some((t) => t.id === pedidoTimeId)
      ? pedidoTimeId
      : !podeAdministrar && isOnline && requestableTeams.length === 1
        ? requestableTeams[0].id
        : '';
  const hasSetRegulation =
    Boolean(championship.regulation?.setTargets && championship.regulation.setTargets.length > 1) ||
    Boolean(championship.regulation?.standingsRules?.includes('setAverage'));
  const hasWeeklySchedule = Boolean(championship.regulation?.gamesPerWeek);
  const walkoverPoints = championship.regulation?.walkoverScore?.setPoints ?? 25;
  const hasGroupMatchInWeek = currentRoundMatches.some((r) => !r.stage || r.stage === 'group');
  const byeTeamIds = hasGroupMatchInWeek
    ? getWeekByeTeamIds(
        teams.map((t) => t.id),
        currentRoundMatches,
      )
    : [];
  const byeTeamNames = byeTeamIds
    .map((id) => teams.find((t) => t.id === id)?.name)
    .filter((name): name is string => Boolean(name));
  const hasOpenPlayoffRounds = rounds.some(
    (r) => !r.skipped && !r.sessionId && (r.stage === 'third_place' || r.stage === 'final'),
  );
  const openReserveSlot = rounds.find((r) => r.stage === 'reserve' && !r.skipped && !r.sessionId);

  const rodadasRemarcaveis = rounds.filter((r) => {
    if (r.sessionId || r.skipped || !r.teamAId || !r.teamBId || r.stage === 'reserve') {
      return false;
    }
    if (effectivePedidoTimeId) {
      return r.teamAId === effectivePedidoTimeId || r.teamBId === effectivePedidoTimeId;
    }
    if (!podeAdministrar && isOnline) {
      return myCaptainTeamIds.has(r.teamAId) || myCaptainTeamIds.has(r.teamBId);
    }
    return true;
  });
  const effectivePedidoRodadaId = rodadasRemarcaveis.some((r) => r.id === pedidoRodadaId)
    ? pedidoRodadaId
    : '';
  const atorId = auth?.user?.id || 'organizador-local';

  const handleCriarPedido = async () => {
    if (processandoGovernanca) return;
    setErroGovernanca(null);
    if (!effectivePedidoRodadaId || !effectivePedidoTimeId) {
      setErroGovernanca('Escolha a rodada e a equipe que está pedindo a remarcação.');
      return;
    }
    if (!pedidoData || Number.isNaN(new Date(pedidoData).getTime())) {
      setErroGovernanca('Informe a nova data proposta para a rodada.');
      return;
    }
    setProcessandoGovernanca(true);
    try {
      const result = await championships.createRequestOnline({
        championshipId: championship.id,
        kind: 'reschedule_round',
        requestedByPlayerId: myPlayerId || atorId,
        requestedByTeamId: effectivePedidoTimeId,
        roundId: effectivePedidoRodadaId,
        proposedDate: pedidoData,
      });
      if (!result.ok) {
        setErroGovernanca(result.error.message);
        return;
      }
      setPedidoRodadaId('');
      setPedidoData('');
      setPedidoTimeId('');
    } finally {
      setProcessandoGovernanca(false);
    }
  };

  const handleResponderPedido = async (requestId: string, action: 'accept' | 'reject') => {
    if (processandoGovernanca) return;
    setErroGovernanca(null);
    setProcessandoGovernanca(true);
    try {
      const result = await championships.respondRequestOnline(
        requestId,
        action,
        myPlayerId || atorId,
      );
      if (!result.ok) setErroGovernanca(result.error.message);
    } finally {
      setProcessandoGovernanca(false);
    }
  };

  const handleDecidirPedido = async (requestId: string, action: 'approve' | 'reject') => {
    if (processandoGovernanca) return;
    setErroGovernanca(null);
    setProcessandoGovernanca(true);
    try {
      const result = await championships.decideRequestOnline(requestId, action, atorId);
      if (!result.ok) setErroGovernanca(result.error.message);
    } finally {
      setProcessandoGovernanca(false);
    }
  };

  const handleSaveCourtPositions = async (
    teamId: string,
    positions: NonNullable<ChampionshipTeam['courtPositions']>,
  ) => {
    setLineupError(null);
    setSavingLineup(true);
    try {
      const result = await championships.setTeamCourtPositions(teamId, positions);
      if (!result.ok) setLineupError(result.error.message);
    } finally {
      setSavingLineup(false);
    }
  };

  // O shell abre a sessao ao vivo; aqui so resta mostrar a recusa, que antes era engolida.
  const handleMaterializeRound = async (round: ChampionshipRound) => {
    setErroRodada(null);
    setFeedbackRodada(null);
    const result = await materializeChampionshipRound(round.id);
    if (result.ok === false) setErroRodada(result.error.message);
  };

  const handleOpenRoundSession = (round: ChampionshipRound) => {
    setErroRodada(null);
    setFeedbackRodada(null);
    const result = openChampionshipRoundSession(round.id);
    if (result.ok === false) setErroRodada(result.error.message);
  };

  const handleSyncPlayoffs = async () => {
    if (syncingPlayoffs) return;
    setErroRodada(null);
    setFeedbackRodada(null);
    setSyncingPlayoffs(true);
    try {
      const result = await syncChampionshipPlayoffs(championship.id);
      if (!result.ok) {
        setErroRodada(result.error.message);
        return;
      }
      setFeedbackRodada(
        result.value.updated
          ? 'Confrontos da fase final atualizados.'
          : 'Os confrontos da fase final já estão atualizados.',
      );
    } finally {
      setSyncingPlayoffs(false);
    }
  };

  const handleConfirmWalkover = async (roundId: string) => {
    if (savingWalkover || !walkoverWinnerId) return;
    setErroRodada(null);
    setFeedbackRodada(null);
    setSavingWalkover(true);
    try {
      const result = await recordChampionshipRoundWalkover(roundId, walkoverWinnerId);
      if (!result.ok) {
        setErroRodada(result.error.message);
        return;
      }
      setWalkoverRoundId(null);
      setWalkoverWinnerId('');
      setFeedbackRodada('W.O. registrado na liga.');
    } finally {
      setSavingWalkover(false);
    }
  };

  return (
    <div className="space-y-6 pb-24">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-base-300 pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(paths.ligas)}
            className="btn btn-ghost btn-circle min-h-[44px] min-w-[44px] flex items-center justify-center"
            title="Voltar para Ligas"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <span className="badge badge-primary badge-sm font-bold uppercase tracking-wider">
                {community?.name || 'Comunidade'}
              </span>
              <span className="badge badge-outline badge-sm font-bold uppercase tracking-wider">
                {championship.format === 'double_round_robin' ? 'Turno & Returno' : 'Turno Único'}
              </span>
            </div>
            <h2 className="text-2xl font-black uppercase tracking-tight mt-1 text-base-content">
              {championship.name}
            </h2>
          </div>
        </div>

        {podeAdministrar && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn btn-ghost min-h-[44px] px-3 text-xs font-bold uppercase tracking-wider text-error hover:bg-error/10 flex items-center gap-1.5"
              onClick={() => void handleDelete()}
            >
              <Trash2 className="w-4 h-4" /> Excluir liga
            </button>
          </div>
        )}
      </div>

      {erroExclusao && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-error/40 bg-error/10 p-3 text-xs leading-relaxed text-error"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{erroExclusao}</span>
        </div>
      )}

      {/* Tabs Bar */}
      <div className="tabs tabs-lifted flex-wrap">
        <button
          type="button"
          className={`tab min-h-[44px] px-4 text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${activeTab === 'tabela' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('tabela')}
        >
          <Trophy className="w-4 h-4 text-warning" /> Tabela de Classificação
        </button>
        <button
          type="button"
          className={`tab min-h-[44px] px-4 text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${activeTab === 'rodadas' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('rodadas')}
        >
          <Calendar className="w-4 h-4 text-info" /> Calendário de Rodadas
        </button>
        <button
          type="button"
          className={`tab min-h-[44px] px-4 text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${activeTab === 'elencos' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('elencos')}
        >
          <Users className="w-4 h-4 text-primary" /> Elencos & Quadra
        </button>
        <button
          type="button"
          className={`tab min-h-[44px] px-4 text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${activeTab === 'premios' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('premios')}
        >
          <Award className="w-4 h-4 text-accent" /> Prêmios da Temporada
        </button>
        <button
          type="button"
          className={`tab min-h-[44px] px-4 text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${activeTab === 'governanca' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('governanca')}
        >
          <Gavel className="w-4 h-4 text-secondary" /> Governança & Solicitações
          {requests.filter((r) => r.status === 'pending').length > 0 && (
            <span className="badge badge-warning badge-sm font-black font-mono">
              {requests.filter((r) => r.status === 'pending').length}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: TABELA DE CLASSIFICAÇÃO (Inspired by tabelacampeonato PHP clone) */}
      {activeTab === 'tabela' && (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-box border border-base-300 bg-base-100 shadow">
            <table className="table table-zebra table-compact w-full text-xs">
              {hasSetRegulation ? (
                <>
                  <thead className="bg-base-200 uppercase font-black">
                    <tr>
                      <th className="w-8">#</th>
                      <th>Equipe</th>
                      <th className="text-center">J</th>
                      <th className="text-center">V</th>
                      <th className="text-center">D</th>
                      <th className="text-center font-black text-primary">Pts</th>
                      <th className="text-center">Sets (SP/SC)</th>
                      <th className="text-center">SA</th>
                      <th className="text-center">Pontos (PP/PC)</th>
                      <th className="text-center">PA</th>
                      <th className="text-center">Ult. Jogos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {standings.map((st, idx) => {
                      const team = teams.find((t) => t.id === st.teamId);
                      const recentForm = calculateRecentForm(st.teamId, sess?.games || []);

                      return (
                        <tr key={st.teamId} className="hover">
                          <td className="text-center font-bold font-mono">{idx + 1}º</td>
                          <td className="font-bold">
                            <div className="flex flex-wrap items-center gap-2">
                              <Shield className="w-3.5 h-3.5 text-primary shrink-0" />
                              <span>{team?.name || 'Equipe'}</span>
                              {st.tieBreakerReason && (
                                <span
                                  className="badge badge-ghost badge-xs font-normal"
                                  title={`Critério de desempate: ${st.tieBreakerReason}`}
                                >
                                  {st.tieBreakerReason}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="text-center font-semibold font-mono">{st.gamesPlayed}</td>
                          <td className="text-center font-mono text-success font-bold">
                            {st.wins}
                          </td>
                          <td className="text-center font-mono text-error font-bold">
                            {st.losses}
                          </td>
                          <td className="text-center font-black font-mono text-primary text-sm">
                            {st.classificationPoints}
                          </td>
                          <td className="text-center font-mono">
                            {st.setsWon}/{st.setsLost}
                          </td>
                          <td className="text-center font-bold font-mono">
                            {formatAverage(st.setAverage)}
                          </td>
                          <td className="text-center font-mono">
                            {st.pointsFor}/{st.pointsAgainst}
                          </td>
                          <td className="text-center font-bold font-mono">
                            {formatAverage(st.pointAverage)}
                          </td>
                          <td className="text-center">
                            <div className="flex items-center justify-center gap-1">
                              {recentForm.length === 0 && (
                                <span className="text-base-content/40">-</span>
                              )}
                              {recentForm.map((f, i) => (
                                <span
                                  key={i}
                                  className={`badge badge-xs font-black uppercase ${
                                    f === 'v' ? 'badge-success' : 'badge-error'
                                  }`}
                                >
                                  {f}
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </>
              ) : (
                <>
                  <thead className="bg-base-200 uppercase font-black">
                    <tr>
                      <th className="w-8">#</th>
                      <th>Equipe</th>
                      <th className="text-center font-black text-primary">P</th>
                      <th className="text-center">J</th>
                      <th className="text-center">V</th>
                      <th className="text-center">D</th>
                      <th className="text-center">SP</th>
                      <th className="text-center">PP</th>
                      <th className="text-center">PC</th>
                      <th className="text-center font-bold">Aproveit.</th>
                      <th className="text-center">Ult. Jogos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {standings.map((st, idx) => {
                      const team = teams.find((t) => t.id === st.teamId);
                      const played = st.wins + st.losses;
                      const aproveitamento =
                        played > 0 ? ((st.wins / played) * 100).toFixed(0) : '0';
                      const recentForm = calculateRecentForm(st.teamId, sess?.games || []);

                      return (
                        <tr key={st.teamId} className="hover">
                          <td className="text-center font-bold font-mono">{idx + 1}º</td>
                          <td className="font-bold flex items-center gap-2">
                            <Shield className="w-3.5 h-3.5 text-primary" />
                            <span>{team?.name || 'Equipe'}</span>
                          </td>
                          <td className="text-center font-black font-mono text-primary text-sm">
                            {st.classificationPoints}
                          </td>
                          <td className="text-center font-semibold font-mono">{played}</td>
                          <td className="text-center font-mono text-success font-bold">
                            {st.wins}
                          </td>
                          <td className="text-center font-mono text-error font-bold">
                            {st.losses}
                          </td>
                          <td className="text-center font-bold font-mono">
                            {st.pointDifference > 0 ? `+${st.pointDifference}` : st.pointDifference}
                          </td>
                          <td className="text-center font-mono">{st.pointsFor}</td>
                          <td className="text-center font-mono">{st.pointsAgainst}</td>
                          <td className="text-center font-black font-mono">{aproveitamento}%</td>
                          <td className="text-center">
                            <div className="flex items-center justify-center gap-1">
                              {recentForm.length === 0 && (
                                <span className="text-base-content/40">-</span>
                              )}
                              {recentForm.map((f, i) => (
                                <span
                                  key={i}
                                  className={`badge badge-xs font-black uppercase ${
                                    f === 'v' ? 'badge-success' : 'badge-error'
                                  }`}
                                >
                                  {f}
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </>
              )}
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: RODADAS & CALENDÁRIO */}
      {activeTab === 'rodadas' && (
        <div className="space-y-4">
          {/* Round Selector Bar */}
          <div className="flex items-center justify-between card card-border bg-base-200 p-3">
            <button
              type="button"
              className="btn btn-ghost min-h-[44px] px-3 text-xs font-bold uppercase tracking-wider flex items-center gap-1"
              disabled={selectedRoundIndex === 0}
              onClick={() => setSelectedRoundIndex((prev) => Math.max(0, prev - 1))}
            >
              <ChevronLeft className="w-4 h-4" />{' '}
              {hasWeeklySchedule ? 'Semana Anterior' : 'Rodada Anterior'}
            </button>
            <span className="font-black text-sm uppercase tracking-wider text-base-content font-mono text-center">
              {hasWeeklySchedule
                ? `Semana ${currentRoundNumber} de ${roundNumbers.length}`
                : `${currentRoundNumber}ª RODADA DE ${roundNumbers.length}`}
            </span>
            <button
              type="button"
              className="btn btn-ghost min-h-[44px] px-3 text-xs font-bold uppercase tracking-wider flex items-center gap-1"
              disabled={selectedRoundIndex >= roundNumbers.length - 1}
              onClick={() =>
                setSelectedRoundIndex((prev) => Math.min(roundNumbers.length - 1, prev + 1))
              }
            >
              {hasWeeklySchedule ? 'Próxima Semana' : 'Próxima Rodada'}{' '}
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {(byeTeamNames.length > 0 || (canManageRounds && hasOpenPlayoffRounds)) && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              {byeTeamNames.length > 0 ? (
                <span className="badge badge-ghost badge-md text-xs font-medium">
                  Folga nesta semana: {byeTeamNames.join(', ')}
                </span>
              ) : (
                <span />
              )}

              {canManageRounds && hasOpenPlayoffRounds && (
                <div className="flex flex-wrap items-center gap-2">
                  {!playoffResolution && (
                    <span className="text-xs text-base-content/60">
                      Conclua a fase classificatória para definir os confrontos.
                    </span>
                  )}
                  <button
                    type="button"
                    className="btn btn-outline btn-primary min-h-[44px] px-4 text-xs font-bold uppercase tracking-wider"
                    disabled={syncingPlayoffs || !playoffResolution}
                    onClick={() => void handleSyncPlayoffs()}
                  >
                    {syncingPlayoffs ? 'Atualizando...' : 'Atualizar confrontos da final'}
                  </button>
                </div>
              )}
            </div>
          )}

          {erroRodada && (
            <div role="alert" className="alert alert-error alert-soft text-sm">
              <AlertCircle className="w-4 h-4" />
              <span>{erroRodada}</span>
            </div>
          )}

          {feedbackRodada && (
            <div role="status" className="alert alert-success alert-soft text-sm">
              <span>{feedbackRodada}</span>
            </div>
          )}

          {/* Matches List */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {currentRoundMatches.map((match) => {
              const teamA = teams.find((t) => t.id === match.teamAId);
              const teamB = teams.find((t) => t.id === match.teamBId);
              const playStatus = getRoundPlayStatus(match, sess?.sessions || []);
              const slotTime = formatSlotTime(match.scheduledDate);
              const isReserve = match.stage === 'reserve';
              const isPlayoff = match.stage === 'third_place' || match.stage === 'final';
              const hasTeamsAssigned = Boolean(match.teamAId && match.teamBId);
              const canRecordWalkover =
                canManageRounds &&
                !match.sessionId &&
                !match.skipped &&
                hasTeamsAssigned &&
                !isReserve;
              const isWalkoverOpen = walkoverRoundId === match.id;
              let dateStr = 'Data não definida';
              if (match.scheduledDate) {
                try {
                  const d = new Date(match.scheduledDate);
                  if (!isNaN(d.getTime())) {
                    dateStr = d.toLocaleDateString('pt-BR', {
                      weekday: 'short',
                      day: '2-digit',
                      month: '2-digit',
                    });
                  }
                } catch {
                  dateStr = match.scheduledDate;
                }
              }

              return (
                <div key={match.id} className="card card-border bg-base-200 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-base-content/60">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-accent" />
                      <span>{dateStr}</span>
                      {slotTime && (
                        <span className="badge badge-neutral badge-xs font-mono font-bold">
                          {slotTime}
                        </span>
                      )}
                    </span>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {isReserve && (
                        <span className="badge badge-accent badge-sm font-bold uppercase">
                          Janela reserva
                        </span>
                      )}
                      {match.skipped ? (
                        <span className="badge badge-ghost badge-sm font-bold uppercase">
                          {isReserve ? 'Ocupada por remarcação' : 'Pulada'}
                        </span>
                      ) : isPlayoff && !hasTeamsAssigned ? (
                        <span className="badge badge-warning badge-sm font-bold uppercase">
                          Aguardando fase classificatória
                        </span>
                      ) : playStatus === 'played' ? (
                        <span className="badge badge-success badge-sm font-bold uppercase">
                          Realizado
                        </span>
                      ) : playStatus === 'in_progress' ? (
                        <span className="badge badge-info badge-sm font-bold uppercase">
                          Em andamento
                        </span>
                      ) : (
                        <span className="badge badge-warning badge-sm font-bold uppercase">
                          Agendado
                        </span>
                      )}
                    </div>
                  </div>

                  {isPlayoff && (
                    <div className="text-xs font-black uppercase tracking-wider text-primary">
                      {match.label ||
                        (match.stage === 'third_place' ? 'Disputa de 3º Lugar' : 'Grande Final')}
                    </div>
                  )}

                  {isReserve ? (
                    <div className="space-y-1 border-y border-base-300 py-3">
                      <p className="font-black text-sm text-base-content">
                        {match.label || 'Janela reserva / Jogo das Estrelas'}
                      </p>
                      {hasTeamsAssigned && (
                        <p className="text-xs font-bold text-base-content/80">
                          {teamA?.name} VS {teamB?.name}
                        </p>
                      )}
                      <p className="text-xs text-base-content/60">
                        Não conta pontos na tabela da liga
                      </p>
                    </div>
                  ) : isPlayoff && !hasTeamsAssigned ? (
                    <div className="flex items-center justify-between py-2 border-y border-base-300 text-sm">
                      <span className="font-black w-5/12 truncate text-base-content/80">
                        {match.seedA}º colocado
                      </span>
                      <span className="badge badge-ghost font-black text-xs">VS</span>
                      <span className="font-black w-5/12 truncate text-right text-base-content/80">
                        {match.seedB}º colocado
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between py-2 border-y border-base-300">
                      <span className="font-black text-sm w-5/12 truncate text-base-content">
                        {teamA?.name}
                      </span>
                      <span className="badge badge-ghost font-black text-xs">VS</span>
                      <span className="font-black text-sm w-5/12 truncate text-right text-base-content">
                        {teamB?.name}
                      </span>
                    </div>
                  )}

                  {canManageRounds && hasTeamsAssigned && !match.skipped && (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {match.sessionId ? (
                        <button
                          type="button"
                          className="btn btn-primary min-h-[44px] px-4 text-xs font-bold uppercase tracking-wider shadow-md shadow-primary/20"
                          onClick={() => handleOpenRoundSession(match)}
                        >
                          Ver pelada
                        </button>
                      ) : (
                        <>
                          {canRecordWalkover && (
                            <button
                              type="button"
                              className="btn btn-outline btn-warning min-h-[44px] px-4 text-xs font-bold uppercase tracking-wider"
                              onClick={() => {
                                setErroRodada(null);
                                setFeedbackRodada(null);
                                setWalkoverRoundId(isWalkoverOpen ? null : match.id);
                                setWalkoverWinnerId('');
                              }}
                            >
                              Registrar W.O.
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-success min-h-[44px] px-4 text-xs font-bold uppercase tracking-wider gap-1.5 shadow-md shadow-success/20"
                            onClick={() => handleMaterializeRound(match)}
                          >
                            <Play className="w-4 h-4 fill-current" /> Jogar esta partida
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {isWalkoverOpen && canRecordWalkover && teamA && teamB && (
                    <div className="rounded-lg border border-warning/40 bg-base-100 p-3 space-y-3">
                      <p className="text-xs font-bold text-base-content">
                        Selecione a equipe vencedora por W.O.:
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          aria-pressed={walkoverWinnerId === teamA.id}
                          onClick={() => setWalkoverWinnerId(teamA.id)}
                          className={`btn min-h-[44px] text-xs font-bold ${
                            walkoverWinnerId === teamA.id ? 'btn-warning' : 'btn-outline'
                          }`}
                        >
                          {teamA.name}
                        </button>
                        <button
                          type="button"
                          aria-pressed={walkoverWinnerId === teamB.id}
                          onClick={() => setWalkoverWinnerId(teamB.id)}
                          className={`btn min-h-[44px] text-xs font-bold ${
                            walkoverWinnerId === teamB.id ? 'btn-warning' : 'btn-outline'
                          }`}
                        >
                          {teamB.name}
                        </button>
                      </div>
                      <div className="flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          className="btn btn-ghost min-h-[44px] px-4 text-xs font-bold"
                          disabled={savingWalkover}
                          onClick={() => {
                            setWalkoverRoundId(null);
                            setWalkoverWinnerId('');
                          }}
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          className="btn btn-warning min-h-[44px] px-4 text-xs font-black uppercase"
                          disabled={!walkoverWinnerId || savingWalkover}
                          onClick={() => void handleConfirmWalkover(match.id)}
                        >
                          {hasSetRegulation
                            ? `Confirmar W.O. (2×0 · ${walkoverPoints}×0 / ${walkoverPoints}×0)`
                            : 'Confirmar W.O.'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: ELENCOS & QUADRA VISUAL */}
      {activeTab === 'elencos' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="championship-team-select" className="text-xs font-bold uppercase">
              Selecione a Equipe:
            </label>
            <select
              id="championship-team-select"
              className="select select-bordered min-h-[44px]"
              value={activeTeam?.id || ''}
              onChange={(e) => {
                setSelectedTeamId(e.target.value);
                setLineupError(null);
              }}
            >
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {myCaptainTeamIds.has(t.id) ? ' (Capitão)' : ''}
                </option>
              ))}
            </select>
            {activeTeamCaptain && (
              <span className="badge badge-warning badge-sm font-black uppercase gap-1">
                Capitão: {activeTeamCaptain.apelido || activeTeamCaptain.nome}
                {activeTeam?.captainPlayerId === myPlayerId ? ' (Você)' : ''}
              </span>
            )}
          </div>

          {activeTeam && (
            <VolleyballCourtLineup
              team={activeTeam}
              players={play?.players || []}
              canEditLineup={canEditActiveLineup}
              savingLineup={savingLineup}
              lineupError={lineupError}
              onSaveCourtPositions={(positions) =>
                handleSaveCourtPositions(activeTeam.id, positions)
              }
            />
          )}
        </div>
      )}

      {/* TAB 4: PRÊMIOS DA TEMPORADA */}
      {activeTab === 'premios' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
          <AwardCard
            title="MVP da Liga"
            winner={awards?.mvp}
            icon={<Trophy className="w-5 h-5 text-warning" />}
          />
          <AwardCard title="Melhor Levantador" winner={awards?.awardsByPosition?.levantador} />
          <AwardCard title="Melhor Ponteiro" winner={awards?.awardsByPosition?.ponteiro} />
          <AwardCard title="Melhor Central" winner={awards?.awardsByPosition?.central} />
          <AwardCard title="Melhor Oposto" winner={awards?.awardsByPosition?.oposto} />
          <AwardCard title="Melhor Líbero" winner={awards?.awardsByPosition?.libero} />
        </div>
      )}

      {/* TAB 5: GOVERNANÇA & SOLICITAÇÕES */}
      {activeTab === 'governanca' && (
        <div className="space-y-6">
          {erroGovernanca && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-error/40 bg-error/10 p-3 text-xs leading-relaxed text-error"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{erroGovernanca}</span>
            </div>
          )}

          {canCreateRequest && (
            <div className="card card-border bg-base-200 p-4 space-y-4">
              <div>
                <h3 className="text-sm font-black uppercase tracking-wider text-base-content">
                  Pedir remarcação de rodada
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-base-content/60">
                  O capitão propõe a nova data. A remarcação só entra na tabela depois que a liga
                  aprova.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="form-control">
                  <span className="label text-xs font-bold uppercase">Rodada</span>
                  <select
                    className="select select-bordered min-h-[44px]"
                    value={effectivePedidoRodadaId}
                    onChange={(e) => setPedidoRodadaId(e.target.value)}
                  >
                    <option value="">Selecione...</option>
                    {rodadasRemarcaveis.map((r) => {
                      const a = teams.find((t) => t.id === r.teamAId)?.name || 'Equipe A';
                      const b = teams.find((t) => t.id === r.teamBId)?.name || 'Equipe B';
                      return (
                        <option key={r.id} value={r.id}>
                          {r.round}ª — {a} vs {b}
                        </option>
                      );
                    })}
                  </select>
                </label>

                <label className="form-control">
                  <span className="label text-xs font-bold uppercase">Equipe solicitante</span>
                  <select
                    className="select select-bordered min-h-[44px]"
                    value={effectivePedidoTimeId}
                    onChange={(e) => setPedidoTimeId(e.target.value)}
                  >
                    {(podeAdministrar || !isOnline || requestableTeams.length !== 1) && (
                      <option value="">Selecione...</option>
                    )}
                    {requestableTeams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="space-y-2">
                  <label className="form-control">
                    <span className="label text-xs font-bold uppercase">Nova data</span>
                    <input
                      type="datetime-local"
                      className="input input-bordered min-h-[44px]"
                      value={pedidoData}
                      onChange={(e) => setPedidoData(e.target.value)}
                    />
                  </label>
                  {openReserveSlot && (
                    <button
                      type="button"
                      className="btn btn-outline btn-accent min-h-[44px] w-full text-xs font-bold"
                      onClick={() =>
                        setPedidoData(toDateTimeLocalValue(openReserveSlot.scheduledDate))
                      }
                    >
                      Usar janela reserva da Semana {openReserveSlot.round}
                    </button>
                  )}
                </div>
              </div>

              {rodadasRemarcaveis.length === 0 ? (
                <p className="text-xs text-base-content/50">
                  Todas as rodadas disponíveis já foram materializadas — uma rodada que virou sessão
                  mantém a data original.
                </p>
              ) : (
                <button
                  type="button"
                  disabled={processandoGovernanca}
                  onClick={() => void handleCriarPedido()}
                  className="btn btn-primary min-h-[44px] w-fit px-4 text-xs font-black uppercase tracking-wider"
                >
                  Registrar solicitação
                </button>
              )}
            </div>
          )}

          <div className="space-y-3">
            <h3 className="text-sm font-black uppercase tracking-wider text-base-content">
              Solicitações da liga
            </h3>

            {requests.length === 0 && (
              <div className="card card-border border-dashed bg-base-200 py-10 text-center">
                <Gavel className="mx-auto h-8 w-8 text-base-content/30" />
                <p className="mt-2 text-sm font-bold">Nenhuma solicitação até agora</p>
                <p className="mt-1 text-xs text-base-content/60">
                  Pedidos de remarcação feitos pelos capitães aparecem aqui para aprovação.
                </p>
              </div>
            )}

            {requests.map((request) => {
              const round = rounds.find((r) => r.id === request.roundId);
              const solicitante = teams.find((t) => t.id === request.requestedByTeamId);
              const aberta = request.status === 'pending' || request.status === 'accepted';
              const opponentTeamId =
                request.kind === 'reschedule_round' && round
                  ? round.teamAId === request.requestedByTeamId
                    ? round.teamBId
                    : round.teamAId
                  : null;
              const isRequestingTeamCaptain = myCaptainTeamIds.has(request.requestedByTeamId);
              const isOpponentCaptain = Boolean(
                opponentTeamId && myCaptainTeamIds.has(opponentTeamId),
              );
              const canRespondAsOpponent =
                request.status === 'pending' &&
                (podeAdministrar || (isOpponentCaptain && !isRequestingTeamCaptain) || !isOnline);
              const showRequestActions = aberta && (canRespondAsOpponent || canManageRounds);

              return (
                <div key={request.id} className="card card-border bg-base-200 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-black uppercase text-base-content">
                      {round ? `${round.round}ª rodada` : 'Rodada removida'}
                    </span>
                    <span
                      className={`badge badge-sm font-black uppercase ${
                        request.status === 'approved'
                          ? 'badge-success'
                          : request.status === 'rejected'
                            ? 'badge-error'
                            : request.status === 'accepted'
                              ? 'badge-info'
                              : 'badge-warning'
                      }`}
                    >
                      {STATUS_LABEL[request.status]}
                    </span>
                  </div>

                  <dl className="grid grid-cols-1 gap-1 text-xs text-base-content/70 sm:grid-cols-2">
                    <div>
                      <dt className="inline font-bold uppercase">Pedido por: </dt>
                      <dd className="inline">{solicitante?.name || 'Equipe removida'}</dd>
                    </div>
                    <div>
                      <dt className="inline font-bold uppercase">Nova data: </dt>
                      <dd className="inline font-mono">
                        {request.proposedDate
                          ? new Date(request.proposedDate).toLocaleString('pt-BR', {
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : '—'}
                      </dd>
                    </div>
                  </dl>

                  {showRequestActions && (
                    <div className="flex flex-wrap gap-2 border-t border-base-300 pt-3">
                      {canRespondAsOpponent && (
                        <>
                          <button
                            type="button"
                            disabled={processandoGovernanca}
                            onClick={() => void handleResponderPedido(request.id, 'accept')}
                            className="btn btn-outline min-h-[44px] px-4 text-xs font-bold uppercase tracking-wider"
                          >
                            Adversário aceita
                          </button>
                          {!canManageRounds && (
                            <button
                              type="button"
                              disabled={processandoGovernanca}
                              onClick={() => void handleResponderPedido(request.id, 'reject')}
                              className="btn btn-ghost min-h-[44px] px-4 text-xs font-bold uppercase tracking-wider text-error hover:bg-error/10"
                            >
                              Recusar (adversário)
                            </button>
                          )}
                        </>
                      )}
                      {canManageRounds && (
                        <>
                          <button
                            type="button"
                            disabled={processandoGovernanca}
                            onClick={() => void handleDecidirPedido(request.id, 'approve')}
                            className="btn btn-success min-h-[44px] px-4 text-xs font-black uppercase tracking-wider"
                          >
                            Aprovar e remarcar
                          </button>
                          <button
                            type="button"
                            disabled={processandoGovernanca}
                            onClick={() => void handleDecidirPedido(request.id, 'reject')}
                            className="btn btn-ghost min-h-[44px] px-4 text-xs font-bold uppercase tracking-wider text-error hover:bg-error/10"
                          >
                            Recusar
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

const STATUS_LABEL: Record<ChampionshipRequest['status'], string> = {
  pending: 'Aguardando adversário',
  accepted: 'Aceita — falta aprovar',
  approved: 'Aprovada',
  rejected: 'Recusada',
};

function AwardCard({
  title,
  winner,
  icon,
}: {
  title: string;
  winner?: any;
  icon?: React.ReactNode;
}) {
  return (
    <div className="card card-border bg-base-200 p-4 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase text-base-content/60">{title}</span>
        {icon || <Award className="w-4 h-4 text-primary" />}
      </div>
      {winner ? (
        <div>
          <p className="font-black text-lg">{winner.player?.nome}</p>
          <p className="text-xs text-base-content/60">{winner.totalPoints} pontos marcados</p>
        </div>
      ) : (
        <p className="text-xs text-base-content/40 italic">Aguardando mais jogos...</p>
      )}
    </div>
  );
}
