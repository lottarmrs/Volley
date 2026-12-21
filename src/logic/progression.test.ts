import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateAttributeProgression } from './progression';
import { Game, Player, Team } from '../types';

function makePlayer(id: string, posicaoPrincipal: Player['posicaoPrincipal']): Player {
  return {
    id,
    nome: id,
    apelido: id,
    genero: 'M',
    ativo: true,
    posicaoPrincipal,
    posicoesSecundarias: [],
    maoDominante: 'direita',
    atributos: {
      saque: 6,
      recepcao: 6,
      levantamento: 6,
      ataque: 6,
      bloqueio: 6,
      defesa: 6,
      velocidade: 6,
      resistencia: 6,
      leituraDeJogo: 6,
      regularidade: 6,
      controleEmocional: 6,
    },
    perfil: { nivel: 6, classe: '', arquetipo: '', especialidade: '', fraqueza: '' },
    formaAtual: { valor: 0, observacao: '', ultimasPartidas: [] },
    status: { lesionado: false, limitacaoFisica: null, presencaFrequente: true },
    metadata: { criadoEm: '2026-01-01', atualizadoEm: '2026-01-01' },
  } as Player;
}

test('calculateAttributeProgression ignores walkover games (25x0 / 25x0)', () => {
  const setter = makePlayer('s1', 'levantador');
  const libero = makePlayer('l1', 'libero');
  const attacker = makePlayer('a1', 'ponteiro');
  const teams = [
    { id: 'team-a', playerIds: ['s1', 'l1'] },
    { id: 'team-b', playerIds: ['a1'] },
  ] as unknown as Team[];

  const walkoverGame = {
    id: 'g-wo',
    sessionId: 's-wo',
    type: 'tournament',
    sequenceNumber: 1,
    teamAId: 'team-a',
    teamBId: 'team-b',
    scoreA: 25,
    scoreB: 0,
    sets: [
      { scoreA: 25, scoreB: 0 },
      { scoreA: 25, scoreB: 0 },
    ],
    winnerTeamId: 'team-a',
    loserTeamId: 'team-b',
    status: 'walkover',
    finishReason: 'walkover',
    pointIds: [],
  } as Game;

  const players = [setter, libero, attacker];
  const updated = calculateAttributeProgression(players, [], [walkoverGame], teams);

  for (let i = 0; i < players.length; i++) {
    assert.deepEqual(updated[i].atributos, players[i].atributos);
  }
});
