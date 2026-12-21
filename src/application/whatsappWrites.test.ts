import test from 'node:test';
import assert from 'node:assert/strict';
import type { Community, WhatsAppListDraft, WhatsAppListTemplate } from '@shared/types';
import { OFFLINE_MESSAGE } from './onlineErrors';
import {
  saveWhatsAppDraftOnline,
  saveWhatsAppTemplateOnline,
  type WhatsAppWriteGateway,
} from './whatsappWrites';

const communities = [{ id: 'app-comm-1', cloudId: 'cloud-comm-1' } as Community];

function makeTemplate(extra: Partial<WhatsAppListTemplate> = {}): WhatsAppListTemplate {
  return {
    id: 'tpl-1',
    communityId: 'app-comm-1',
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
    ...extra,
  };
}

function makeDraft(extra: Partial<WhatsAppListDraft> = {}): WhatsAppListDraft {
  return {
    id: 'draft-1',
    communityId: 'app-comm-1',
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
    ...extra,
  };
}

function createFakeGateway(overrides: Partial<WhatsAppWriteGateway> = {}) {
  const calls: string[] = [];
  const templateCalls: Array<{
    template: WhatsAppListTemplate;
    ownerId: string;
    communityCloudId: string;
  }> = [];
  const draftCalls: Array<{ locals: WhatsAppListDraft[]; ownerId: string }> = [];

  const gateway: WhatsAppWriteGateway = {
    async upsertTemplate(template, ownerId, communityCloudId) {
      calls.push(`upsertTemplate:${template.id}:${ownerId}:${communityCloudId}`);
      templateCalls.push({ template, ownerId, communityCloudId });
      return {
        ...template,
        cloudId: template.cloudId || 'cloud-tpl-99',
        syncStatus: 'synced',
      };
    },
    async softDeleteTemplate(cloudId) {
      calls.push(`softDeleteTemplate:${cloudId}`);
    },
    async bulkUpsertDrafts(locals, ownerId) {
      calls.push(`bulkUpsertDrafts:${locals.length}:${ownerId}`);
      draftCalls.push({ locals, ownerId });
      return locals.map((local) => ({
        ...local,
        cloudId: local.cloudId || 'cloud-draft-99',
        syncStatus: 'synced',
      }));
    },
    async bulkSoftDeleteDrafts(cloudIds) {
      calls.push(`bulkSoftDeleteDrafts:${cloudIds.join(',')}`);
    },
    ...overrides,
  };

  return { gateway, calls, templateCalls, draftCalls };
}

test('funcoes de escrita do WhatsApp retornam offlineError quando offline', async () => {
  const fake = createFakeGateway();
  const deps = { gateway: fake.gateway, isOnline: () => false };

  const tplRes = await saveWhatsAppTemplateOnline(
    { ownerId: 'u1', template: makeTemplate(), communities },
    deps,
  );
  const draftRes = await saveWhatsAppDraftOnline(
    { ownerId: 'u1', draft: makeDraft(), communities },
    deps,
  );

  assert.equal(fake.calls.length, 0);
  for (const res of [tplRes, draftRes]) {
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.error.kind, 'offline_unavailable');
      assert.equal(res.error.message, OFFLINE_MESSAGE);
    }
  }
});

test('funcoes de escrita do WhatsApp retornam cloud_unavailable se comunidade nao tiver cloudId', async () => {
  const fake = createFakeGateway();
  const deps = { gateway: fake.gateway, isOnline: () => true };
  const localOnly = [{ id: 'app-comm-1' } as Community];

  const tplRes = await saveWhatsAppTemplateOnline(
    { ownerId: 'u1', template: makeTemplate(), communities: localOnly },
    deps,
  );
  const draftRes = await saveWhatsAppDraftOnline(
    { ownerId: 'u1', draft: makeDraft(), communities: localOnly },
    deps,
  );

  assert.equal(fake.calls.length, 0);
  for (const res of [tplRes, draftRes]) {
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.error.kind, 'product');
      if (res.error.kind === 'product') {
        assert.equal(res.error.code, 'cloud_unavailable');
      }
    }
  }
});

test('saveWhatsAppTemplateOnline faz upsert quando ativo e softDeleteTemplate quando deletedAt e cloudId estao presentes', async () => {
  const fake = createFakeGateway();
  const deps = { gateway: fake.gateway, isOnline: () => true };

  const saved = await saveWhatsAppTemplateOnline(
    { ownerId: 'owner-1', template: makeTemplate(), communities },
    deps,
  );
  assert.equal(saved.ok, true);
  if (saved.ok) {
    assert.equal(saved.value.cloudId, 'cloud-tpl-99');
    assert.equal(saved.value.communityId, 'app-comm-1');
    assert.equal(saved.value.syncStatus, 'synced');
  }

  const deleted = await saveWhatsAppTemplateOnline(
    {
      ownerId: 'owner-1',
      template: makeTemplate({
        cloudId: 'cloud-tpl-5',
        deletedAt: '2026-12-21T10:00:00.000Z',
      }),
      communities,
    },
    deps,
  );
  assert.equal(deleted.ok, true);
  if (deleted.ok) {
    assert.equal(deleted.value.syncStatus, 'synced');
  }

  assert.deepEqual(fake.calls, [
    'upsertTemplate:tpl-1:owner-1:cloud-comm-1',
    'softDeleteTemplate:cloud-tpl-5',
  ]);
});

test('saveWhatsAppTemplateOnline faz upsert quando deletedAt esta presente sem cloudId', async () => {
  const fake = createFakeGateway();
  const res = await saveWhatsAppTemplateOnline(
    {
      ownerId: 'owner-1',
      template: makeTemplate({ deletedAt: '2026-12-21T10:00:00.000Z' }),
      communities,
    },
    { gateway: fake.gateway, isOnline: () => true },
  );

  assert.equal(res.ok, true);
  assert.deepEqual(fake.calls, ['upsertTemplate:tpl-1:owner-1:cloud-comm-1']);
});

test('saveWhatsAppDraftOnline faz bulkUpsertDrafts traduzindo communityId e bulkSoftDeleteDrafts quando deletedAt e cloudId estao presentes', async () => {
  const fake = createFakeGateway();
  const deps = { gateway: fake.gateway, isOnline: () => true };

  const saved = await saveWhatsAppDraftOnline(
    { ownerId: 'owner-1', draft: makeDraft(), communities },
    deps,
  );
  assert.equal(saved.ok, true);
  if (saved.ok) {
    assert.equal(saved.value.cloudId, 'cloud-draft-99');
    assert.equal(saved.value.communityId, 'app-comm-1');
    assert.equal(saved.value.syncStatus, 'synced');
  }
  assert.equal(fake.draftCalls[0].locals[0].communityId, 'cloud-comm-1');

  const deleted = await saveWhatsAppDraftOnline(
    {
      ownerId: 'owner-1',
      draft: makeDraft({
        cloudId: 'cloud-draft-7',
        deletedAt: '2026-12-21T10:00:00.000Z',
      }),
      communities,
    },
    deps,
  );
  assert.equal(deleted.ok, true);
  if (deleted.ok) {
    assert.equal(deleted.value.syncStatus, 'synced');
  }

  assert.deepEqual(fake.calls, [
    'bulkUpsertDrafts:1:owner-1',
    'bulkSoftDeleteDrafts:cloud-draft-7',
  ]);
});

test('saveWhatsAppDraftOnline retorna cloud_unavailable se bulkUpsertDrafts retornar vazio', async () => {
  const fake = createFakeGateway({
    async bulkUpsertDrafts() {
      return [];
    },
  });
  const res = await saveWhatsAppDraftOnline(
    { ownerId: 'owner-1', draft: makeDraft(), communities },
    { gateway: fake.gateway, isOnline: () => true },
  );

  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.error.kind, 'product');
    if (res.error.kind === 'product') {
      assert.equal(res.error.code, 'cloud_unavailable');
    }
  }
});

test('erros de permissao e rede propagam via toOnlineError', async () => {
  const fake = createFakeGateway({
    async upsertTemplate() {
      throw { code: '42501', message: 'template negado' };
    },
    async softDeleteTemplate() {
      throw new TypeError('Failed to fetch');
    },
    async bulkUpsertDrafts() {
      throw { code: '42501', message: 'rascunho negado' };
    },
    async bulkSoftDeleteDrafts() {
      throw new Error('erro inesperado');
    },
  });
  const deps = { gateway: fake.gateway, isOnline: () => true };

  const tplErr = await saveWhatsAppTemplateOnline(
    { ownerId: 'u1', template: makeTemplate(), communities },
    deps,
  );
  assert.equal(tplErr.ok, false);
  if (!tplErr.ok) {
    assert.equal(tplErr.error.kind, 'authorization');
    assert.equal(tplErr.error.message, 'template negado');
  }

  const tplDelErr = await saveWhatsAppTemplateOnline(
    {
      ownerId: 'u1',
      template: makeTemplate({ cloudId: 'c1', deletedAt: '2026-12-21T00:00:00.000Z' }),
      communities,
    },
    deps,
  );
  assert.equal(tplDelErr.ok, false);
  if (!tplDelErr.ok) {
    assert.equal(tplDelErr.error.kind, 'offline_unavailable');
    assert.equal(tplDelErr.error.message, OFFLINE_MESSAGE);
  }

  const draftErr = await saveWhatsAppDraftOnline(
    { ownerId: 'u1', draft: makeDraft(), communities },
    deps,
  );
  assert.equal(draftErr.ok, false);
  if (!draftErr.ok) {
    assert.equal(draftErr.error.kind, 'authorization');
    assert.equal(draftErr.error.message, 'rascunho negado');
  }

  const draftDelErr = await saveWhatsAppDraftOnline(
    {
      ownerId: 'u1',
      draft: makeDraft({ cloudId: 'd1', deletedAt: '2026-12-21T00:00:00.000Z' }),
      communities,
    },
    deps,
  );
  assert.equal(draftDelErr.ok, false);
  if (!draftDelErr.ok) {
    assert.equal(draftDelErr.error.kind, 'unexpected');
    assert.equal(draftDelErr.error.message, 'erro inesperado');
  }
});
