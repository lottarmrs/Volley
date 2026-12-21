import test from 'node:test';
import assert from 'node:assert/strict';
import type { Community, WhatsAppListDraft, WhatsAppListTemplate } from '@shared/types';
import {
  assembleWhatsAppBundle,
  emptyWhatsAppBundle,
  fetchMyWhatsApp,
  type WhatsAppReadGateway,
} from './whatsappDataQueries';

const communities = [
  { id: 'app-comm-1', cloudId: 'CLOUD-COMM-1' } as Community,
  { id: 'app-comm-2', cloudId: 'cloud-comm-2' } as Community,
];

function makeTemplate(extra: Partial<WhatsAppListTemplate> = {}): WhatsAppListTemplate {
  return {
    id: 'tpl-1',
    communityId: 'cloud-comm-1',
    name: 'Terça',
    title: 'Vôlei de Terça',
    settersCount: 2,
    mainSlotsCount: 12,
    reserveSlotsCount: 4,
    settersSectionTitle: 'Levantadores',
    reserveSectionTitle: 'Espera',
    showLockIcon: true,
    paymentSymbol: '$',
    createdAt: '2026-12-01T12:00:00.000Z',
    updatedAt: '2026-12-01T12:00:00.000Z',
    cloudId: 'cloud-tpl-1',
    syncStatus: 'synced',
    ...extra,
  };
}

function makeDraft(extra: Partial<WhatsAppListDraft> = {}): WhatsAppListDraft {
  return {
    id: 'draft-1',
    communityId: 'CLOUD-COMM-2',
    title: 'Rascunho',
    date: '2026-12-22',
    setters: [],
    mainSlots: [],
    reserveSlots: [],
    settersSectionTitle: 'Levantadores',
    reserveSectionTitle: 'Espera',
    showLockIcon: false,
    paymentSymbol: '$',
    createdAt: '2026-12-02T12:00:00.000Z',
    updatedAt: '2026-12-02T12:00:00.000Z',
    cloudId: 'cloud-draft-1',
    syncStatus: 'synced',
    ...extra,
  };
}

test('emptyWhatsAppBundle retorna listas vazias', () => {
  assert.deepEqual(emptyWhatsAppBundle(), {
    templates: [],
    drafts: [],
  });
});

test('assembleWhatsAppBundle filtra deletedAt e traduz communityId em templates e drafts', () => {
  const bundle = assembleWhatsAppBundle({
    templates: [
      makeTemplate(),
      makeTemplate({
        id: 'tpl-deleted',
        cloudId: 'cloud-tpl-deleted',
        deletedAt: '2026-12-05T00:00:00.000Z',
      }),
      makeTemplate({
        id: 'tpl-unknown',
        communityId: 'unmapped-comm',
      }),
    ],
    drafts: [
      makeDraft(),
      makeDraft({
        id: 'draft-deleted',
        cloudId: 'cloud-draft-deleted',
        deletedAt: '2026-12-06T00:00:00.000Z',
      }),
      makeDraft({
        id: 'draft-canonical',
        communityId: 'APP-COMM-1',
      }),
    ],
    communities,
  });

  assert.deepEqual(
    bundle.templates.map((t) => ({ id: t.id, communityId: t.communityId })),
    [
      { id: 'tpl-1', communityId: 'app-comm-1' },
      { id: 'tpl-unknown', communityId: 'unmapped-comm' },
    ],
  );
  assert.deepEqual(
    bundle.drafts.map((d) => ({ id: d.id, communityId: d.communityId })),
    [
      { id: 'draft-1', communityId: 'app-comm-2' },
      { id: 'draft-canonical', communityId: 'app-comm-1' },
    ],
  );
});

test('fetchMyWhatsApp busca templates e drafts em paralelo e monta o bundle', async () => {
  const calls: string[] = [];
  const gateway: WhatsAppReadGateway = {
    async fetchTemplates() {
      calls.push('templates');
      return [makeTemplate({ communityId: 'CLOUD-COMM-1' })];
    },
    async fetchDraftRows() {
      calls.push('drafts');
      return [
        {
          id: 'cloud-draft-10',
          local_id: 'draft-10',
          community_id: 'cloud-comm-2',
          template_id: 'tpl-1',
          title: 'Quinta',
          date: '2026-12-24',
          setters: [],
          main_slots: [],
          reserve_slots: [],
          setters_section_title: 'Levantadores',
          reserve_section_title: 'Espera',
          show_lock_icon: true,
          payment_symbol: '$',
          created_at: '2026-12-03T12:00:00.000Z',
          updated_at: '2026-12-03T12:00:00.000Z',
          deleted_at: null,
        },
        {
          id: 'cloud-draft-11',
          local_id: 'draft-11',
          community_id: 'cloud-comm-2',
          title: 'Apagado',
          date: '2026-12-25',
          setters: [],
          main_slots: [],
          reserve_slots: [],
          setters_section_title: 'Levantadores',
          reserve_section_title: 'Espera',
          show_lock_icon: false,
          payment_symbol: '$',
          created_at: '2026-12-03T12:00:00.000Z',
          updated_at: '2026-12-03T12:00:00.000Z',
          deleted_at: '2026-12-04T12:00:00.000Z',
        },
      ];
    },
  };

  const bundle = await fetchMyWhatsApp(communities, gateway);

  assert.deepEqual(calls, ['templates', 'drafts']);
  assert.equal(bundle.templates.length, 1);
  assert.equal(bundle.templates[0].communityId, 'app-comm-1');
  assert.equal(bundle.drafts.length, 1);
  assert.equal(bundle.drafts[0].id, 'draft-10');
  assert.equal(bundle.drafts[0].cloudId, 'cloud-draft-10');
  assert.equal(bundle.drafts[0].communityId, 'app-comm-2');
  assert.equal(bundle.drafts[0].syncStatus, 'synced');
});
