import React, { useState } from 'react';
import { useNavigate } from 'react-router';
import { AlertCircle, ArrowLeft, ArrowRight, Check, Calendar, Shield, Trophy } from 'lucide-react';
import { useShell } from '../../app/shellContext';
import { useCommunitiesWithCapability } from '../../hooks/useCommunitiesWithCapability';
import { paths } from '../../application/appRoutes';
import {
  PRESET_LEAGUE_9_WEEKS_POINTS,
  PRESET_LEAGUE_9_WEEKS_REGULATION,
  generateChampionshipSchedule,
  getWeekByeTeamIds,
} from '../../logic/championshipSchedule';
import { generateUUID } from '../../logic/uuid';
import type { ChampionshipRecurrenceRule, ChampionshipRegulation } from '../../types';

type RegulationPreset = 'league_9_weeks' | 'simple';

function formatPreviewDate(scheduledDate: string): string {
  const [datePart = '', timePart = ''] = scheduledDate.split('T');
  const [year, month, day] = datePart.split('-');
  const dateLabel = year && month && day ? `${day}/${month}/${year}` : scheduledDate;
  const hhmm = timePart.slice(0, 5);
  return hhmm ? `${dateLabel} · ${hhmm}` : dateLabel;
}

interface DraftTeam {
  id: string;
  name: string;
  playerIds: string[];
  captainPlayerId?: string;
}

export function ChampionshipWizardView() {
  const navigate = useNavigate();
  const { comm, play, championships } = useShell();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [erroCriacao, setErroCriacao] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  // Step 1: Info & Recurrence
  const [name, setName] = useState('');
  const administra = useCommunitiesWithCapability(
    comm.communities,
    'community.profile.update',
    () => true,
  );
  const comunidadesAdministradas = comm.communities.filter((c) => administra.allowedIds.has(c.id));
  const [escolhida, setCommunityId] = useState('');
  const communityId = comunidadesAdministradas.some((c) => c.id === escolhida)
    ? escolhida
    : (comunidadesAdministradas[0]?.id ?? '');
  const [format, setFormat] = useState<'round_robin' | 'double_round_robin'>('round_robin');
  const [regulationPreset, setRegulationPreset] = useState<RegulationPreset>('league_9_weeks');
  const [gamesPerWeek, setGamesPerWeek] = useState<number>(
    PRESET_LEAGUE_9_WEEKS_REGULATION.gamesPerWeek ?? 2,
  );
  const [slotTimes, setSlotTimes] = useState<string[]>([
    ...(PRESET_LEAGUE_9_WEEKS_REGULATION.slotTimes ?? ['20:00', '21:05']),
  ]);
  const [preventConsecutiveByes, setPreventConsecutiveByes] = useState<boolean>(
    Boolean(PRESET_LEAGUE_9_WEEKS_REGULATION.preventConsecutiveByes),
  );
  const [includeReserveSlot, setIncludeReserveSlot] = useState<boolean>(
    Boolean(PRESET_LEAGUE_9_WEEKS_REGULATION.includeReserveSlot),
  );
  const [playoffsEnabled, setPlayoffsEnabled] = useState<boolean>(
    Boolean(PRESET_LEAGUE_9_WEEKS_REGULATION.playoffs?.enabled),
  );
  const [playoffsThirdPlace, setPlayoffsThirdPlace] = useState<boolean>(
    Boolean(PRESET_LEAGUE_9_WEEKS_REGULATION.playoffs?.thirdPlace),
  );
  const [playoffsFinal, setPlayoffsFinal] = useState<boolean>(
    Boolean(PRESET_LEAGUE_9_WEEKS_REGULATION.playoffs?.final),
  );
  const [dayOfWeek, setDayOfWeek] = useState<number>(2); // Terça-feira
  const [time, setTime] = useState('20:00');
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);

  // Step 2: Scoring
  const [winPoints, setWinPoints] = useState(3);
  const [lossPoints, setLossPoints] = useState(0);
  const [win20, setWin20] = useState<number>(PRESET_LEAGUE_9_WEEKS_POINTS.win20);
  const [loss02, setLoss02] = useState<number>(PRESET_LEAGUE_9_WEEKS_POINTS.loss02);
  const [win21, setWin21] = useState<number>(PRESET_LEAGUE_9_WEEKS_POINTS.win21);
  const [loss12, setLoss12] = useState<number>(PRESET_LEAGUE_9_WEEKS_POINTS.loss12);
  const [walkoverWin, setWalkoverWin] = useState<number>(PRESET_LEAGUE_9_WEEKS_POINTS.walkoverWin);
  const [walkoverLoss, setWalkoverLoss] = useState<number>(
    PRESET_LEAGUE_9_WEEKS_POINTS.walkoverLoss,
  );
  const [setTargets, setSetTargets] = useState<[number, number, number]>([25, 25, 15]);
  const [tieBreakMethod, setTieBreakMethod] = useState<'direct_3' | 'win_by_2'>(
    PRESET_LEAGUE_9_WEEKS_REGULATION.tieBreakMethod ?? 'direct_3',
  );

  // Step 3: Teams & Captains
  const [teams, setTeams] = useState<DraftTeam[]>([
    { id: generateUUID(), name: 'Time A', playerIds: [] },
    { id: generateUUID(), name: 'Time B', playerIds: [] },
  ]);
  const [newTeamName, setNewTeamName] = useState('');

  // Available Players
  const availablePlayers = play?.players || [];

  const handleAddTeam = () => {
    if (!newTeamName.trim()) return;
    setTeams([...teams, { id: generateUUID(), name: newTeamName.trim(), playerIds: [] }]);
    setNewTeamName('');
  };

  const handleRemoveTeam = (teamId: string) => {
    if (teams.length <= 2) return;
    setTeams(teams.filter((t) => t.id !== teamId));
  };

  const handleTogglePlayerInTeam = (teamId: string, playerId: string) => {
    setTeams(
      teams.map((t) => {
        if (t.id !== teamId) return t;
        const exists = t.playerIds.includes(playerId);
        const playerIds = exists
          ? t.playerIds.filter((id) => id !== playerId)
          : [...t.playerIds, playerId];
        const captainPlayerId =
          exists && t.captainPlayerId === playerId ? undefined : t.captainPlayerId;
        return { ...t, playerIds, captainPlayerId };
      }),
    );
  };

  const handleSetCaptain = (teamId: string, playerId: string) => {
    setTeams(teams.map((t) => (t.id === teamId ? { ...t, captainPlayerId: playerId } : t)));
  };

  const handleSelectPreset = (nextPreset: RegulationPreset) => {
    setRegulationPreset(nextPreset);
    if (nextPreset === 'league_9_weeks') {
      const presetSlots = [...(PRESET_LEAGUE_9_WEEKS_REGULATION.slotTimes ?? ['20:00', '21:05'])];
      setGamesPerWeek(PRESET_LEAGUE_9_WEEKS_REGULATION.gamesPerWeek ?? 2);
      setSlotTimes(presetSlots);
      setTime(presetSlots[0] ?? '20:00');
      setPreventConsecutiveByes(Boolean(PRESET_LEAGUE_9_WEEKS_REGULATION.preventConsecutiveByes));
      setIncludeReserveSlot(Boolean(PRESET_LEAGUE_9_WEEKS_REGULATION.includeReserveSlot));
      setPlayoffsEnabled(Boolean(PRESET_LEAGUE_9_WEEKS_REGULATION.playoffs?.enabled));
      setPlayoffsThirdPlace(Boolean(PRESET_LEAGUE_9_WEEKS_REGULATION.playoffs?.thirdPlace));
      setPlayoffsFinal(Boolean(PRESET_LEAGUE_9_WEEKS_REGULATION.playoffs?.final));
      setSetTargets([25, 25, 15]);
      setTieBreakMethod(PRESET_LEAGUE_9_WEEKS_REGULATION.tieBreakMethod ?? 'direct_3');
      setWin20(PRESET_LEAGUE_9_WEEKS_POINTS.win20);
      setLoss02(PRESET_LEAGUE_9_WEEKS_POINTS.loss02);
      setWin21(PRESET_LEAGUE_9_WEEKS_POINTS.win21);
      setLoss12(PRESET_LEAGUE_9_WEEKS_POINTS.loss12);
      setWalkoverWin(PRESET_LEAGUE_9_WEEKS_POINTS.walkoverWin);
      setWalkoverLoss(PRESET_LEAGUE_9_WEEKS_POINTS.walkoverLoss);
      return;
    }
    setWinPoints(3);
    setLossPoints(0);
  };

  const handleGamesPerWeekChange = (rawValue: number) => {
    const nextCount = Math.max(1, Math.min(6, Math.floor(rawValue) || 1));
    setGamesPerWeek(nextCount);
    setSlotTimes((current) => {
      const next = [...current];
      while (next.length < nextCount) {
        next.push(next.length === 1 ? '21:05' : next[next.length - 1] || '20:00');
      }
      return next;
    });
  };

  const handleSlotTimeChange = (slotIdx: number, nextTime: string) => {
    setSlotTimes((current) => {
      const next = [...current];
      next[slotIdx] = nextTime;
      return next;
    });
    if (slotIdx === 0) setTime(nextTime);
  };

  const isMultiSetPreset = regulationPreset === 'league_9_weeks';
  const activeSlotTimes = slotTimes.slice(0, gamesPerWeek);
  const regulation: ChampionshipRegulation | undefined = isMultiSetPreset
    ? {
        setTargets: [...setTargets],
        tieBreakMethod,
        gamesPerWeek,
        slotTimes: activeSlotTimes,
        preventConsecutiveByes,
        includeReserveSlot,
        playoffs: {
          enabled: playoffsEnabled,
          thirdPlace: playoffsEnabled && playoffsThirdPlace,
          final: playoffsEnabled && playoffsFinal,
        },
        standingsRules: [...(PRESET_LEAGUE_9_WEEKS_REGULATION.standingsRules ?? [])],
        walkoverScore: {
          setsWon: PRESET_LEAGUE_9_WEEKS_REGULATION.walkoverScore?.setsWon ?? 2,
          setPoints: PRESET_LEAGUE_9_WEEKS_REGULATION.walkoverScore?.setPoints ?? 25,
        },
      }
    : undefined;

  const recurrenceRule: ChampionshipRecurrenceRule = {
    daysOfWeek: [dayOfWeek],
    time: isMultiSetPreset ? activeSlotTimes[0] || time : time,
    startDate,
  };

  const scheduleResult = generateChampionshipSchedule({
    teamIds: teams.map((t) => t.id),
    format,
    recurrenceRule,
    regulation,
  });
  const previewRounds = scheduleResult.ok ? scheduleResult.value : [];
  const previewWeekNumbers = Array.from(new Set(previewRounds.map((rd) => rd.round))).sort(
    (a, b) => a - b,
  );

  const handleFinish = async () => {
    if (salvando || !scheduleResult.ok) return;
    setErroCriacao(null);
    setSalvando(true);
    try {
      const teamCaptains: Record<string, string | undefined> = {};
      for (const team of teams) {
        if (team.captainPlayerId) {
          teamCaptains[team.id] = team.captainPlayerId;
        }
      }

      const classificationPoints = isMultiSetPreset
        ? {
            win: win20,
            loss: loss02,
            win20,
            loss02,
            win21,
            loss12,
            walkoverWin,
            walkoverLoss,
          }
        : { win: winPoints, loss: lossPoints };

      const result = await championships.createOnline(
        {
          communityId,
          name: name.trim() || 'Liga de Vôlei',
          format,
          classificationPoints,
          ...(regulation ? { regulation } : {}),
          recurrenceRule,
          teams: teams.map((t) => ({
            id: t.id,
            name: t.name,
            playerIds: t.playerIds,
          })),
        },
        teamCaptains,
      );

      if (!result.ok) {
        setErroCriacao(result.error.message);
        return;
      }

      navigate(paths.liga(result.value.championship.id));
    } finally {
      setSalvando(false);
    }
  };

  if (!administra.pending && comunidadesAdministradas.length === 0) {
    return (
      <p className="text-sm text-base-content/70">
        Você não administra nenhuma comunidade para criar uma liga.
      </p>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-24">
      {/* Header */}
      <div className="flex items-center gap-3 border-b border-base-300 pb-4">
        <button
          type="button"
          onClick={() => navigate(paths.ligas)}
          className="btn btn-ghost btn-square min-h-[44px] min-w-[44px]"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <h2 className="text-xl font-black uppercase flex items-center gap-2">
            <Trophy className="w-5 h-5 text-primary" /> Criar Nova Liga
          </h2>
          <p className="text-xs text-base-content/60">
            Wizard em 4 passos para lançar a temporada da comunidade.
          </p>
        </div>
      </div>

      {/* Step Progress Bar */}
      <ul className="steps w-full text-xs">
        <li className={`step ${step >= 1 ? 'step-primary' : ''}`}>Informações</li>
        <li className={`step ${step >= 2 ? 'step-primary' : ''}`}>Pontuação</li>
        <li className={`step ${step >= 3 ? 'step-primary' : ''}`}>Times & Capitães</li>
        <li className={`step ${step >= 4 ? 'step-primary' : ''}`}>Revisão & Calendário</li>
      </ul>

      {/* STEP 1: Basic Info & Recurrence */}
      {step === 1 && (
        <div className="card card-border bg-base-200 p-6 space-y-4">
          <h3 className="font-black text-sm uppercase text-primary">
            Passo 1: Informações e Recorrência
          </h3>

          <div className="form-control">
            <label className="label text-xs font-bold">Nome da Liga</label>
            <input
              type="text"
              className="input input-bordered min-h-[44px]"
              placeholder="Ex: Liga da Primavera 2026"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="form-control">
              <label className="label text-xs font-bold">Comunidade</label>
              <select
                className="select select-bordered min-h-[44px]"
                value={communityId}
                onChange={(e) => setCommunityId(e.target.value)}
              >
                {comunidadesAdministradas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-control">
              <label className="label text-xs font-bold">Formato do Campeonato</label>
              <select
                className="select select-bordered min-h-[44px]"
                value={format}
                onChange={(e) => setFormat(e.target.value as 'round_robin' | 'double_round_robin')}
              >
                <option value="round_robin">Turno Único (Todos contra Todos)</option>
                <option value="double_round_robin">Turno e Returno (Ida e Volta)</option>
              </select>
            </div>
          </div>

          <fieldset className="space-y-2 border-t border-base-300 pt-4">
            <legend className="text-xs font-bold uppercase text-base-content/70">
              Regulamento / Modelo
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label
                className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-xs transition-colors ${
                  isMultiSetPreset
                    ? 'border-primary bg-primary/10 font-bold'
                    : 'border-base-300 bg-base-100'
                }`}
              >
                <input
                  type="radio"
                  name="regulation-preset"
                  className="radio radio-primary radio-sm shrink-0"
                  checked={isMultiSetPreset}
                  onChange={() => handleSelectPreset('league_9_weeks')}
                />
                <span>Pontos Corridos + Finais (25/25/15 · 3 direto)</span>
              </label>
              <label
                className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-xs transition-colors ${
                  !isMultiSetPreset
                    ? 'border-primary bg-primary/10 font-bold'
                    : 'border-base-300 bg-base-100'
                }`}
              >
                <input
                  type="radio"
                  name="regulation-preset"
                  className="radio radio-primary radio-sm shrink-0"
                  checked={!isMultiSetPreset}
                  onChange={() => handleSelectPreset('simple')}
                />
                <span>Liga simples (1 set de 15)</span>
              </label>
            </div>
          </fieldset>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-base-300 pt-4">
            <div className="form-control">
              <label htmlFor="wizard-day-of-week" className="label text-xs font-bold">
                Dia da Semana
              </label>
              <select
                id="wizard-day-of-week"
                className="select select-bordered min-h-[44px]"
                value={dayOfWeek}
                onChange={(e) => setDayOfWeek(Number(e.target.value))}
              >
                <option value={0}>Domingo</option>
                <option value={1}>Segunda-feira</option>
                <option value={2}>Terça-feira</option>
                <option value={3}>Quarta-feira</option>
                <option value={4}>Quinta-feira</option>
                <option value={5}>Sexta-feira</option>
                <option value={6}>Sábado</option>
              </select>
            </div>

            {!isMultiSetPreset ? (
              <div className="form-control">
                <label htmlFor="wizard-default-time" className="label text-xs font-bold">
                  Horário Padrão
                </label>
                <input
                  id="wizard-default-time"
                  type="time"
                  className="input input-bordered min-h-[44px]"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                />
              </div>
            ) : (
              <div className="form-control">
                <label htmlFor="wizard-games-per-week" className="label text-xs font-bold">
                  Jogos por noite
                </label>
                <input
                  id="wizard-games-per-week"
                  type="number"
                  min={1}
                  max={6}
                  className="input input-bordered min-h-[44px]"
                  value={gamesPerWeek}
                  onChange={(e) => handleGamesPerWeekChange(Number(e.target.value))}
                />
              </div>
            )}

            <div className="form-control">
              <label htmlFor="wizard-start-date" className="label text-xs font-bold">
                Data da 1ª Rodada
              </label>
              <input
                id="wizard-start-date"
                type="date"
                className="input input-bordered min-h-[44px]"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
          </div>

          {isMultiSetPreset && (
            <div className="space-y-4 border-t border-base-300 pt-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {activeSlotTimes.map((slotTime, idx) => (
                  <div key={idx} className="form-control">
                    <label htmlFor={`wizard-slot-time-${idx}`} className="label text-xs font-bold">
                      Horário do {idx + 1}º jogo
                    </label>
                    <input
                      id={`wizard-slot-time-${idx}`}
                      type="time"
                      className="input input-bordered min-h-[44px]"
                      value={slotTime}
                      onChange={(e) => handleSlotTimeChange(idx, e.target.value)}
                    />
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-base-300 bg-base-100 px-3 py-2 text-xs">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-primary checkbox-sm shrink-0"
                    checked={preventConsecutiveByes}
                    onChange={(e) => setPreventConsecutiveByes(e.target.checked)}
                  />
                  <span>Impedir folga em duas semanas seguidas</span>
                </label>

                <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-base-300 bg-base-100 px-3 py-2 text-xs">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-primary checkbox-sm shrink-0"
                    checked={includeReserveSlot}
                    onChange={(e) => setIncludeReserveSlot(e.target.checked)}
                  />
                  <span>Incluir janela reserva (remarcação / Jogo das Estrelas)</span>
                </label>

                <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-base-300 bg-base-100 px-3 py-2 text-xs">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-primary checkbox-sm shrink-0"
                    checked={playoffsEnabled}
                    onChange={(e) => setPlayoffsEnabled(e.target.checked)}
                  />
                  <span>Fase final na última semana (3º Lugar + Grande Final)</span>
                </label>

                {playoffsEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-6">
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-base-300 bg-base-100 px-3 py-2 text-xs">
                      <input
                        type="checkbox"
                        className="checkbox checkbox-secondary checkbox-sm shrink-0"
                        checked={playoffsThirdPlace}
                        onChange={(e) => setPlayoffsThirdPlace(e.target.checked)}
                      />
                      <span>Disputa de 3º Lugar</span>
                    </label>
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-base-300 bg-base-100 px-3 py-2 text-xs">
                      <input
                        type="checkbox"
                        className="checkbox checkbox-secondary checkbox-sm shrink-0"
                        checked={playoffsFinal}
                        onChange={(e) => setPlayoffsFinal(e.target.checked)}
                      />
                      <span>Grande Final</span>
                    </label>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex justify-end pt-4">
            <button
              type="button"
              className="btn btn-primary min-h-[44px] px-4"
              onClick={() => setStep(2)}
              disabled={!name.trim()}
            >
              Próximo: Pontuação <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: Scoring Rules */}
      {step === 2 && (
        <div className="card card-border bg-base-200 p-6 space-y-4">
          <h3 className="font-black text-sm uppercase text-primary">
            {isMultiSetPreset
              ? 'Passo 2: Regras de Pontuação e Sets'
              : 'Passo 2: Regras de Pontuação'}
          </h3>

          {isMultiSetPreset ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="form-control">
                  <label htmlFor="wizard-win-20" className="label text-xs font-bold">
                    Vitória 2×0
                  </label>
                  <input
                    id="wizard-win-20"
                    type="number"
                    className="input input-bordered min-h-[44px]"
                    value={win20}
                    onChange={(e) => setWin20(Number(e.target.value))}
                  />
                </div>
                <div className="form-control">
                  <label htmlFor="wizard-loss-02" className="label text-xs font-bold">
                    Derrota 0×2
                  </label>
                  <input
                    id="wizard-loss-02"
                    type="number"
                    className="input input-bordered min-h-[44px]"
                    value={loss02}
                    onChange={(e) => setLoss02(Number(e.target.value))}
                  />
                </div>
                <div className="form-control">
                  <label htmlFor="wizard-win-21" className="label text-xs font-bold">
                    Vitória 2×1
                  </label>
                  <input
                    id="wizard-win-21"
                    type="number"
                    className="input input-bordered min-h-[44px]"
                    value={win21}
                    onChange={(e) => setWin21(Number(e.target.value))}
                  />
                </div>
                <div className="form-control">
                  <label htmlFor="wizard-loss-12" className="label text-xs font-bold">
                    Derrota 1×2
                  </label>
                  <input
                    id="wizard-loss-12"
                    type="number"
                    className="input input-bordered min-h-[44px]"
                    value={loss12}
                    onChange={(e) => setLoss12(Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 border-t border-base-300 pt-4">
                <div className="form-control">
                  <label htmlFor="wizard-set-1" className="label text-xs font-bold">
                    1º Set (pts)
                  </label>
                  <input
                    id="wizard-set-1"
                    type="number"
                    min={1}
                    className="input input-bordered min-h-[44px]"
                    value={setTargets[0]}
                    onChange={(e) =>
                      setSetTargets([
                        Math.max(1, Number(e.target.value) || 1),
                        setTargets[1],
                        setTargets[2],
                      ])
                    }
                  />
                </div>
                <div className="form-control">
                  <label htmlFor="wizard-set-2" className="label text-xs font-bold">
                    2º Set (pts)
                  </label>
                  <input
                    id="wizard-set-2"
                    type="number"
                    min={1}
                    className="input input-bordered min-h-[44px]"
                    value={setTargets[1]}
                    onChange={(e) =>
                      setSetTargets([
                        setTargets[0],
                        Math.max(1, Number(e.target.value) || 1),
                        setTargets[2],
                      ])
                    }
                  />
                </div>
                <div className="form-control">
                  <label htmlFor="wizard-set-3" className="label text-xs font-bold">
                    3º Set (tie-break)
                  </label>
                  <input
                    id="wizard-set-3"
                    type="number"
                    min={1}
                    className="input input-bordered min-h-[44px]"
                    value={setTargets[2]}
                    onChange={(e) =>
                      setSetTargets([
                        setTargets[0],
                        setTargets[1],
                        Math.max(1, Number(e.target.value) || 1),
                      ])
                    }
                  />
                </div>
                <div className="form-control">
                  <label htmlFor="wizard-tie-break-method" className="label text-xs font-bold">
                    Regra de fechamento
                  </label>
                  <select
                    id="wizard-tie-break-method"
                    className="select select-bordered min-h-[44px]"
                    value={tieBreakMethod}
                    onChange={(e) => setTieBreakMethod(e.target.value as 'direct_3' | 'win_by_2')}
                  >
                    <option value="direct_3">3 direto (24×24 → 27 / 14×14 → 17)</option>
                    <option value="win_by_2">Vai a 2</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-base-300 pt-4">
                <div className="form-control">
                  <label htmlFor="wizard-wo-win" className="label text-xs font-bold">
                    Vitória por W.O.
                  </label>
                  <input
                    id="wizard-wo-win"
                    type="number"
                    className="input input-bordered min-h-[44px]"
                    value={walkoverWin}
                    onChange={(e) => setWalkoverWin(Number(e.target.value))}
                  />
                </div>
                <div className="form-control">
                  <label htmlFor="wizard-wo-loss" className="label text-xs font-bold">
                    Derrota por W.O.
                  </label>
                  <input
                    id="wizard-wo-loss"
                    type="number"
                    className="input input-bordered min-h-[44px]"
                    value={walkoverLoss}
                    onChange={(e) => setWalkoverLoss(Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="card bg-base-100 p-4 border border-base-300 text-xs space-y-2">
                <p className="font-bold text-base-content">
                  W.O.: 2×0 · 25×0 / 25×0 · {walkoverWin} pts / {walkoverLoss} pt
                </p>
                <span className="font-bold uppercase text-primary block">
                  Critérios de Desempate (Ordem CBV):
                </span>
                <p className="text-base-content/80 font-medium">
                  1º Vitórias → 2º Pontos → 3º Set Average (SA) → 4º Point Average (PA) → 5º
                  Confronto direto
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="form-control">
                  <label className="label text-xs font-bold">Pontos por Vitória</label>
                  <input
                    type="number"
                    className="input input-bordered min-h-[44px]"
                    value={winPoints}
                    onChange={(e) => setWinPoints(Number(e.target.value))}
                  />
                </div>

                <div className="form-control">
                  <label className="label text-xs font-bold">Pontos por Derrota</label>
                  <input
                    type="number"
                    className="input input-bordered min-h-[44px]"
                    value={lossPoints}
                    onChange={(e) => setLossPoints(Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="card bg-base-100 p-4 border border-base-300 text-xs space-y-2">
                <span className="font-bold uppercase text-primary">
                  Critérios de Desempate (Automáticos):
                </span>
                <ol className="list-decimal list-inside space-y-1 text-base-content/70">
                  <li>Número de Vitórias</li>
                  <li>Pontos de Classificação</li>
                  <li>Saldo de Pontos (Pontos Pró - Pontos Contra)</li>
                  <li>Confronto Direto</li>
                </ol>
              </div>
            </>
          )}

          <div className="flex justify-between pt-4">
            <button
              type="button"
              className="btn btn-ghost min-h-[44px] px-4"
              onClick={() => setStep(1)}
            >
              <ArrowLeft className="w-4 h-4" /> Voltar
            </button>
            <button
              type="button"
              className="btn btn-primary min-h-[44px] px-4"
              onClick={() => setStep(3)}
            >
              Próximo: Times & Capitães <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: Teams & Captains */}
      {step === 3 && (
        <div className="card card-border bg-base-200 p-6 space-y-6">
          <h3 className="font-black text-sm uppercase text-primary">Passo 3: Equipes e Capitães</h3>

          {/* Add Team Input */}
          <div className="flex gap-2">
            <input
              type="text"
              className="input input-bordered min-h-[44px] grow"
              placeholder="Nome da nova equipe..."
              value={newTeamName}
              onChange={(e) => setNewTeamName(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary min-h-[44px] px-4"
              onClick={handleAddTeam}
            >
              Adicionar Equipe
            </button>
          </div>

          {/* Teams Grid */}
          <div className="space-y-4">
            {teams.map((team, idx) => (
              <div key={team.id} className="card bg-base-100 p-4 border border-base-300 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm flex items-center gap-2">
                    <Shield className="w-4 h-4 text-primary" /> Equipe {idx + 1}: {team.name}
                  </span>
                  {teams.length > 2 && (
                    <button
                      type="button"
                      className="btn btn-ghost min-h-[44px] px-3 text-xs text-error"
                      onClick={() => handleRemoveTeam(team.id)}
                    >
                      Remover equipe
                    </button>
                  )}
                </div>

                <div className="text-xs font-semibold text-base-content/60">
                  Selecione os atletas da equipe e defina o Capitão (C):
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-48 overflow-y-auto p-1">
                  {availablePlayers.map((player) => {
                    const isSelected = team.playerIds.includes(player.id);
                    const isCaptain = team.captainPlayerId === player.id;

                    const nome = player.apelido || player.nome;

                    // Botao de capitao como irmao, nao aninhado: botao dentro de
                    // botao e HTML invalido, e o `<div onClick>` anterior nao era
                    // focavel nem anunciado.
                    return (
                      <div
                        key={player.id}
                        className={`flex items-center gap-1 rounded border p-1 transition-colors ${
                          isSelected
                            ? 'bg-primary/10 border-primary'
                            : 'bg-base-200 border-base-300'
                        }`}
                      >
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => handleTogglePlayerInTeam(team.id, player.id)}
                          className="flex min-h-[44px] flex-1 items-center truncate px-2 text-xs"
                        >
                          <span className="truncate">{nome}</span>
                        </button>
                        {isSelected && (
                          <button
                            type="button"
                            aria-pressed={isCaptain}
                            aria-label={`Definir ${nome} como capitão da ${team.name}`}
                            onClick={() => handleSetCaptain(team.id, player.id)}
                            className={`min-h-[44px] min-w-[44px] shrink-0 rounded text-xs font-black ${
                              isCaptain
                                ? 'bg-warning text-warning-content'
                                : 'border border-base-300 text-base-content/60'
                            }`}
                          >
                            C
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-between pt-4">
            <button
              type="button"
              className="btn btn-ghost min-h-[44px] px-4"
              onClick={() => setStep(2)}
            >
              <ArrowLeft className="w-4 h-4" /> Voltar
            </button>
            <button
              type="button"
              className="btn btn-primary min-h-[44px] px-4"
              onClick={() => setStep(4)}
            >
              Próximo: Revisão & Calendário <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 4: Review & Schedule Preview */}
      {step === 4 && (
        <div className="card card-border bg-base-200 p-6 space-y-6">
          <h3 className="font-black text-sm uppercase text-primary">
            Passo 4: Revisão Geral e Calendário
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="bg-base-100 p-3 rounded border border-base-300 space-y-1">
              <span className="font-bold uppercase text-base-content/60">Liga</span>
              <p className="font-black text-sm">{name}</p>
              <p>Formato: {format === 'double_round_robin' ? 'Turno & Returno' : 'Turno Único'}</p>
              {isMultiSetPreset && (
                <p className="text-base-content/70">
                  Sets: {setTargets.join('/')} ·{' '}
                  {tieBreakMethod === 'direct_3' ? '3 direto' : 'Vai a 2'}
                </p>
              )}
            </div>
            <div className="bg-base-100 p-3 rounded border border-base-300 space-y-1">
              <span className="font-bold uppercase text-base-content/60">Recorrência</span>
              <p className="font-black text-sm">
                {isMultiSetPreset
                  ? `Toda semana (${activeSlotTimes.join(' / ')})`
                  : `Toda semana às ${time}`}
              </p>
              <p>Início: {startDate}</p>
            </div>
          </div>

          {/* Schedule Rounds Preview */}
          <div className="space-y-3">
            <h4 className="font-bold text-xs uppercase flex items-center gap-1.5 text-base-content/70">
              <Calendar className="w-4 h-4" /> Prévia das Rodadas Geradas ({previewRounds.length}{' '}
              confrontos/janelas)
            </h4>

            {!scheduleResult.ok ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-error/40 bg-error/10 p-3 text-xs leading-relaxed text-error"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{scheduleResult.error.message}</span>
              </div>
            ) : (
              <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                {previewWeekNumbers.map((weekNumber) => {
                  const weekRounds = previewRounds
                    .filter((rd) => rd.round === weekNumber)
                    .sort((a, b) => a.slotIndex - b.slotIndex);
                  const isQualifyingWeek = weekRounds.some((rd) => rd.stage === 'group');
                  const byeTeamIds = isQualifyingWeek
                    ? getWeekByeTeamIds(
                        teams.map((t) => t.id),
                        weekRounds,
                      )
                    : [];
                  const byeNames = byeTeamIds
                    .map((id) => teams.find((t) => t.id === id)?.name)
                    .filter((value): value is string => Boolean(value));

                  return (
                    <div
                      key={weekNumber}
                      className="rounded-lg border border-base-300 bg-base-100 p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-black text-xs uppercase text-primary">
                          {isMultiSetPreset ? `Semana ${weekNumber}` : `Rodada ${weekNumber}`}
                        </span>
                        {byeNames.length > 0 && (
                          <span className="badge badge-ghost badge-sm text-[11px]">
                            Folga: {byeNames.join(', ')}
                          </span>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        {weekRounds.map((rd) => {
                          const teamA = teams.find((t) => t.id === rd.teamAId);
                          const teamB = teams.find((t) => t.id === rd.teamBId);
                          const dateStr = formatPreviewDate(rd.scheduledDate);

                          return (
                            <div
                              key={`${rd.round}-${rd.slotIndex}`}
                              className="flex flex-wrap items-center justify-between gap-2 rounded border border-base-200 bg-base-200/60 px-2.5 py-2 text-xs"
                            >
                              {rd.stage === 'reserve' ? (
                                <span className="badge badge-accent badge-outline badge-sm font-bold">
                                  Janela reserva / Jogo das Estrelas — sem pontos na tabela
                                </span>
                              ) : rd.stage === 'third_place' ? (
                                <span className="font-black text-secondary">
                                  Disputa de 3º Lugar · {rd.seedA}º × {rd.seedB}º
                                </span>
                              ) : rd.stage === 'final' ? (
                                <span className="font-black text-warning">
                                  Grande Final · {rd.seedA}º × {rd.seedB}º
                                </span>
                              ) : (
                                <span className="font-black">
                                  {teamA?.name} VS {teamB?.name}
                                </span>
                              )}
                              <span className="font-mono text-base-content/70">{dateStr}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {erroCriacao && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-error/40 bg-error/10 p-3 text-xs leading-relaxed text-error"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong className="font-black uppercase">Não foi possível lançar a liga.</strong>{' '}
                {erroCriacao}
              </span>
            </div>
          )}

          <div className="flex justify-between pt-4 border-t border-base-300">
            <button
              type="button"
              className="btn btn-ghost min-h-[44px] px-4"
              onClick={() => setStep(3)}
              disabled={salvando}
            >
              <ArrowLeft className="w-4 h-4" /> Voltar
            </button>
            <button
              type="button"
              className="btn btn-success min-h-[44px] px-4"
              onClick={() => void handleFinish()}
              disabled={salvando || !scheduleResult.ok}
            >
              <Check className="w-4 h-4" />{' '}
              {salvando ? 'Salvando liga...' : 'Lançar Liga e Gerar Rodadas'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
