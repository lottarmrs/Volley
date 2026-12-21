import test from 'node:test';
import assert from 'node:assert/strict';
import type { Community, CommunityPresence } from '@shared/types';
import {
  assemblePresenceRecords,
  fetchMyPresence,
  type PresenceReadGateway,
} from './presenceDataQueries';

const communities = [
  { id: 'app-comm-1', cloudId: 'CLOUD-COMM-1' } as Community,
  { id: 'app-comm-2', cloudId: 'cloud-comm-2' } as Community,
];

function makePresence(extra: Partial<CommunityPresence> = {}): CommunityPresence {
  return {
    communityId: 'cloud-comm-1',
    date: '2026-12-21',
    items: [{ playerId: 'p1', status: 'present' }],
    updatedAt: '2026-12-21T12:00:00.000Z',
    cloudId: 'cloud-pres-1',
    syncStatus: 'synced',
    ...extra,
  };
}

test('assemblePresenceRecords filtra deletedAt e traduz communityId sem diferenciar maiusculas', () => {
  const result = assemblePresenceRecords({
    records: [
      makePresence({ communityId: 'cloud-comm-1' }),
      makePresence({
        communityId: 'CLOUD-COMM-2',
        date: '2026-12-22',
        cloudId: 'cloud-pres-2',
      }),
      makePresence({
        communityId: 'cloud-comm-1',
        date: '2026-12-23',
        cloudId: 'cloud-pres-deleted',
        deletedAt: '2026-12-23T10:00:00.000Z',
      }),
      makePresence({
        communityId: 'unknown-comm',
        date: '2026-12-24',
        cloudId: 'cloud-pres-unknown',
      }),
    ],
    communities,
  });

  assert.equal(result.length, 3);
  assert.equal(result[0].communityId, 'app-comm-1');
  assert.equal(result[0].cloudId, 'cloud-pres-1');
  assert.equal(result[1].communityId, 'app-comm-2');
  assert.equal(result[2].communityId, 'unknown-comm');
});

test('assemblePresenceRecords tambem aceita communityId ja canonico', () => {
  const result = assemblePresenceRecords({
    records: [makePresence({ communityId: 'APP-COMM-1' })],
    communities,
  });

  assert.equal(result[0].communityId, 'app-comm-1');
});

test('fetchMyPresence mapeia linhas do banco via mapDbToPresence e aplica assemblePresenceRecords', async () => {
  const gateway: PresenceReadGateway = {
    async fetchPresenceRows() {
      return [
        {
          id: 'cloud-pres-10',
          community_id: 'CLOUD-COMM-1',
          date: '2026-12-25',
          items: [{ playerId: 'p1', status: 'maybe' }],
          updated_at: '2026-12-25T09:00:00.000Z',
          deleted_at: null,
        },
        {
          id: 'cloud-pres-11',
          community_id: 'cloud-comm-2',
          date: '2026-12-26',
          items: [],
          updated_at: '2026-12-26T09:00:00.000Z',
          deleted_at: '2026-12-26T10:00:00.000Z',
        },
      ];
    },
  };

  const result = await fetchMyPresence(communities, gateway);

  assert.equal(result.length, 1);
  assert.equal(result[0].communityId, 'app-comm-1');
  assert.equal(result[0].cloudId, 'cloud-pres-10');
  assert.equal(result[0].date, '2026-12-25');
  assert.deepEqual(result[0].items, [{ playerId: 'p1', status: 'maybe' }]);
  assert.equal(result[0].syncStatus, 'synced');
});
