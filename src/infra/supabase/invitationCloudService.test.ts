import assert from 'node:assert/strict';
import test from 'node:test';
import { createInvitationCloudService } from './invitationCloudService';
const entry = {
  community_id: 'c',
  community_route_id: 'local',
  community_name: 'Grupo',
  session_id: 's',
  session_name: 'Terça',
  planned_start_at: null,
  location: null,
  list_status: 'OPEN',
  my_status: null,
  can_request: true,
  unavailable_reason: null,
};
test('gateway mapeia todos os campos e envia somente o alvo de cada RPC', async () => {
  const calls: unknown[] = [];
  let data: unknown = { id: 'i', token: 'secret', expires_at: 'date' };
  const g = createInvitationCloudService({
    rpc: async (name, args) => {
      calls.push([name, args]);
      return { data, error: null };
    },
  });
  assert.deepEqual(await g.issueAthlete('c', 'p'), { id: 'i', token: 'secret', expiresAt: 'date' });
  data = null;
  await g.revokeAthlete('i');
  data = {
    status: 'valid',
    id: 'i',
    player_name: 'Bia',
    community_id: 'c',
    community_route_id: 'local',
    community_name: 'Grupo',
    expires_at: 'date',
  };
  assert.deepEqual(await g.previewAthlete('secret'), {
    status: 'valid',
    id: 'i',
    playerName: 'Bia',
    communityId: 'c',
    communityRouteId: 'local',
    communityName: 'Grupo',
    expiresAt: 'date',
  });
  data = entry;
  for (const target of [
    { kind: 'pelada', communityId: 'local', sessionId: 's' },
    { kind: 'community', code: 'CODE', sessionId: 's' },
    { kind: 'athlete', invitationId: 'i' },
  ] as const) {
    const p = await g.previewEntry(target);
    assert.equal(p?.communityRouteId, 'local');
    assert.equal(p?.plannedStartAt, null);
    assert.equal(p?.location, null);
  }
  data = { member_id: 'm', community_id: 'c', status: 'pending' };
  for (const target of [
    { kind: 'pelada', communityId: 'local', sessionId: 's' },
    { kind: 'community', code: 'CODE' },
    { kind: 'athlete', invitationId: 'i' },
  ] as const) {
    assert.deepEqual(await g.requestEntry(target), {
      memberId: 'm',
      communityId: 'c',
      status: 'pending',
    });
  }
  assert.deepEqual(calls, [
    ['issue_athlete_signup_invite', { p_community_id: 'c', p_player_id: 'p' }],
    ['revoke_athlete_signup_invite', { p_invitation_id: 'i' }],
    ['preview_athlete_signup_invite', { p_token: 'secret' }],
    ['preview_pelada_entry', { p_community_ref: 'local', p_session_id: 's' }],
    ['preview_community_entry', { p_code: 'CODE', p_session_id: 's' }],
    ['preview_athlete_invite_entry', { p_invitation_id: 'i' }],
    ['request_pelada_entry', { p_session_id: 's' }],
    ['request_to_join_community', { p_code: 'CODE' }],
    ['request_athlete_invite_entry', { p_invitation_id: 'i' }],
  ]);
});
test('respostas incompletas ou tipos errados falham; null e invalid são preservados', async () => {
  let data: unknown = null;
  const g = createInvitationCloudService({ rpc: async () => ({ data, error: null }) });
  assert.equal(await g.previewEntry({ kind: 'athlete', invitationId: 'i' }), null);
  data = { status: 'invalid' };
  assert.deepEqual(await g.previewAthlete('x'), { status: 'invalid' });
  for (const bad of [
    {},
    { ...entry, can_request: 'true' },
    { ...entry, location: undefined },
    { ...entry, community_id: '' },
  ]) {
    data = bad;
    await assert.rejects(
      g.previewEntry({ kind: 'pelada', communityId: 'c', sessionId: 's' }),
      /Resposta inválida/,
    );
  }
  data = { member_id: 'm', community_id: 'c', status: 'rejected' };
  await assert.rejects(g.requestEntry({ kind: 'athlete', invitationId: 'i' }), /Resposta inválida/);
  data = { status: 'valid' };
  await assert.rejects(g.previewAthlete('x'), /Resposta inválida/);
});
test('erro da RPC conserva a recusa real', async () => {
  const error = { code: '42501', message: 'Recusado' };
  const g = createInvitationCloudService({ rpc: async () => ({ data: null, error }) });
  await assert.rejects(g.issueAthlete('c', 'p'), (e) => e === error);
});
