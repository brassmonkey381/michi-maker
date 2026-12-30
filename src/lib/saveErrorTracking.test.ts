/**
 * MIC-100: what the save-error events hold, and the queue that gets an offline report home. Run: `npm test`.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  SAVE_ERROR_EVENTS,
  classifySaveError,
  classifySendError,
  createEventQueue,
  followEvent,
  readTag,
  shownEvent,
  tagRepoErrors,
  type QueuedEvent,
  type SendResult,
} from './saveErrorTracking.ts';
import { dbError, whereOf } from './saveErrorTracking.ts';

const B = '11111111-2222-4333-8444-555555555555';
const ctx = { online: true, platform: 'web', guest: false, uid: 'u1' };
const AT = '2026-12-24T10:00:00.000Z';

test('classes come from codes and words, and the message never leaves', () => {
  assert.deepEqual(classifySaveError(new TypeError('Failed to fetch'), true), { error_class: 'network', code: null, where: null });
  assert.deepEqual(classifySaveError(new Error('x'), false), { error_class: 'offline', code: null, where: null });
  assert.equal(classifySaveError(Object.assign(new Error('nope'), { code: '23505' }), true).code, '23505');
  assert.equal(classifySaveError(new Error('upsert slot: duplicate key value violates unique constraint "binder_slots_cell"'), true).error_class, 'conflict');
  assert.equal(classifySaveError(new Error('new row violates row-level security policy'), true).error_class, 'permission');
  assert.equal(classifySaveError(new Error('insert page: insert or update violates foreign key constraint'), true).error_class, 'missing_parent');
  assert.equal(classifySaveError(new Error('JWT expired'), true).error_class, 'auth');
  assert.equal(classifySaveError(new Error('insert page: tier_cap_exceeded:pagesPerBinder (9 of 9)'), true).error_class, 'cap');
  assert.equal(classifySaveError(Object.assign(new Error('x'), { code: 'my card "Charizard"' }), true).code, null, 'a code that is not a code is dropped');
  const e = shownEvent(new Error('update binder "My secret binder": duplicate key'), ctx, null, 'id1', AT);
  assert.ok(!JSON.stringify(e).includes('secret'), 'no user text in the event');
});

test('the repo wrapper tags which write failed, and the binder when the call names it', async () => {
  const repo = tagRepoErrors({
    upsertSlot: async (_page: string) => { throw new Error('boom'); },
    updateBinder: async (_id: string) => { throw new Error('boom'); },
    ok: async () => 7,
    sync: () => 3,
  });
  assert.equal(await repo.ok(), 7);
  assert.equal(repo.sync(), 3);
  const a = await repo.upsertSlot('page-1').catch((x) => x);
  assert.deepEqual(readTag(a), { edit: 'upsertSlot', binder_id: null, args: ['page-1'] });
  const b = await repo.updateBinder(B).catch((x) => x);
  assert.deepEqual(readTag(b), { edit: 'updateBinder', binder_id: B, args: [B] });
});

test('save_error.shown carries every field the studio segments on', () => {
  const err = Object.assign(new Error('boom'), { __michiSaveTag: undefined });
  const e = shownEvent(err, { ...ctx, guest: true }, B, 'id1', AT);
  assert.equal(e.name, SAVE_ERROR_EVENTS.shown);
  assert.equal(e.event_id, 'id1');
  assert.equal(e.uid, 'u1');
  assert.deepEqual(Object.keys(e.props).sort(), ['binder_id', 'code', 'edit', 'error_class', 'guest', 'incident_id', 'online', 'platform', 'where']);
  assert.equal(e.props.binder_id, B, 'the persist key is the binder id when no tag names one');
  assert.equal(e.props.guest, true);
  assert.equal(e.props.edit, 'unknown');
});

test('reload, dismissed and reload_failed point at the banner they answer', () => {
  const shown = shownEvent(new TypeError('Failed to fetch'), ctx, B, 'inc', AT);
  const later = '2026-12-24T10:00:30.000Z';
  const reload = followEvent(SAVE_ERROR_EVENTS.reload, shown, { ...ctx, online: false }, 'r1', later);
  assert.equal(reload.props.incident_id, 'inc');
  assert.equal(reload.props.seconds_since_shown, 30);
  assert.equal(reload.props.online, false);
  assert.ok(!('error_class' in reload.props));
  const dismissed = followEvent(SAVE_ERROR_EVENTS.dismissed, shown, ctx, 'd1', later);
  assert.equal(dismissed.name, 'save_error.dismissed');
  const failed = followEvent(SAVE_ERROR_EVENTS.reloadFailed, shown, { ...ctx, online: false }, 'f1', later, new TypeError('Failed to fetch'));
  assert.equal(failed.props.error_class, 'offline');
  assert.equal(failed.uid, 'u1');
});

function memory() {
  let v: string | null = null;
  return { read: async () => v, write: async (x: string) => { v = x; }, peek: () => v };
}
const ev = (id: string): QueuedEvent => ({ event_id: id, uid: 'u1', name: SAVE_ERROR_EVENTS.shown, at: AT, props: {} });

test('offline: events wait on the device and go once the connection is back, oldest first', async () => {
  const store = memory();
  const sent: string[] = [];
  let up = false;
  const q = createEventQueue({ storage: store, send: async (e) => { if (!up) return 'retry'; sent.push(e.event_id); return 'sent'; } });
  await q.enqueue(ev('a'));
  await q.enqueue(ev('b'));
  await q.flush();
  assert.equal(sent.length, 0);
  assert.equal(await q.size(), 2);
  assert.ok(store.peek()?.includes('"a"'), 'written to storage before any send');
  // A reload of the page: a fresh queue reads what the last one left.
  up = true;
  const q2 = createEventQueue({ storage: store, send: async (e) => { sent.push(e.event_id); return 'sent'; } });
  await q2.flush();
  assert.deepEqual(sent, ['a', 'b']);
  assert.equal(await q2.size(), 0);
});

test('no duplicates: the same event twice is queued once, and a resend the server already has is dropped', async () => {
  const store = memory();
  const seen = new Set<string>();
  let calls = 0;
  let up = false;
  const send = async (e: QueuedEvent): Promise<SendResult> => {
    if (!up) return 'retry';
    calls++;
    if (seen.has(e.event_id)) return 'duplicate';
    seen.add(e.event_id);
    return 'sent';
  };
  const q = createEventQueue({ storage: store, send });
  await q.enqueue(ev('a'));
  await q.enqueue(ev('a'));
  assert.equal(await q.size(), 1, 'queued once while it waits');
  up = true;
  await q.flush({ force: true }); // back online
  assert.equal(calls, 1);
  // The reply was lost after the row was stored: the event is still on the device and goes again.
  seen.add('b');
  await q.enqueue(ev('b'));
  await q.flush();
  assert.equal(await q.size(), 0, 'the duplicate answer clears it');
});

test('a send that throws, or another account signed in, never wedges the queue', async () => {
  const store = memory();
  let mode: 'throw' | 'drop' = 'throw';
  const q = createEventQueue({ storage: store, send: async () => { if (mode === 'throw') throw new Error('x'); return 'drop'; } });
  await q.enqueue(ev('a'));
  await q.flush();
  assert.equal(await q.size(), 1);
  mode = 'drop';
  await q.flush({ force: true });
  assert.equal(await q.size(), 0);
});

test('the queue is capped, oldest dropped, and broken storage is survived', async () => {
  const q = createEventQueue({ storage: memory(), send: async () => 'retry', max: 3 });
  for (const id of ['a', 'b', 'c', 'd']) await q.enqueue(ev(id));
  assert.equal(await q.size(), 3);
  const broken = createEventQueue({ storage: { read: async () => '{not json', write: async () => { throw new Error('full'); } }, send: async () => 'sent' });
  await broken.enqueue(ev('x'));
  await broken.flush();
  assert.equal(await broken.size(), 0);
});

test('send errors: permanent refusals drop, ones that can heal retry', () => {
  for (const code of ['42501', '23502', '23514', '22P02', '42703', 'PGRST204', 'PGRST100']) assert.equal(classifySendError({ code }, 400), 'drop', code);
  assert.equal(classifySendError({ code: '' }, 403), 'drop');
  assert.equal(classifySendError({ code: '23505' }, 409), 'duplicate');
  assert.equal(classifySendError({ code: '23503' }, 409), 'stale_session');
  assert.equal(classifySendError({ code: '', message: 'TypeError: Failed to fetch' }, 0), 'retry', 'no answer');
  assert.equal(classifySendError(null, undefined), 'retry');
  for (const st of [408, 429, 500, 502, 503]) assert.equal(classifySendError({ code: '' }, st), 'retry', String(st));
  assert.equal(classifySendError({ code: 'PGRST301', message: 'JWT expired' }, 401), 'retry');
  assert.equal(classifySendError({ code: '', message: 'JWT expired' }, 401), 'retry');
  assert.equal(classifySendError({ code: '57014' }, 500), 'retry');
});

test('a permanently refused head does not block the event behind it; a network error keeps it', async () => {
  const sent: string[] = [];
  const answer: Record<string, SendResult> = { bad: 'drop', next: 'sent' };
  const q = createEventQueue({ storage: memory(), send: async (e) => { sent.push(e.event_id); return answer[e.event_id] ?? 'sent'; } });
  await q.enqueue(ev('bad'));
  await q.enqueue(ev('next'));
  await q.flush({ force: true });
  assert.equal(await q.size(), 0, 'the refused event is gone and the next one went');
  assert.ok(sent.includes('next'));

  let t = 0;
  let net = true;
  const tries: string[] = [];
  const q2 = createEventQueue({ storage: memory(), now: () => t, send: async (e) => { tries.push(e.event_id); return net ? 'retry' : 'sent'; } });
  await q2.enqueue(ev('a'));
  await q2.flush();
  assert.equal(await q2.size(), 1, 'a network error keeps it');
  net = false;
  await q2.flush({ force: true });
  assert.equal(await q2.size(), 0, 'and it goes once the network is back');
});

test('many saves that work in a row do not each send a request while the head waits', async () => {
  let t = 1_000;
  let calls = 0;
  const q = createEventQueue({ storage: memory(), now: () => t, send: async () => { calls++; return 'retry'; } });
  await q.enqueue(ev('a'));
  await q.flush();
  const after = calls;
  assert.ok(after >= 1);
  for (let i = 0; i < 50; i++) { t += 100; await q.flush(); } // 50 saves over 5 s, the way saveSucceeded calls it
  assert.equal(calls, after, 'no request inside the wait');
  t += 30_000;
  await q.flush();
  assert.equal(calls, after + 1, 'one try once the wait is over');
  const second = q.nextTryAt() - t;
  assert.equal(second, 60_000, 'the wait doubles');
  await q.flush({ force: true });
  assert.equal(calls, after + 2, 'back online / foreground still tries at once');
});

test('MIC-129: a repo error keeps the database code and names its table or constraint, never a value', () => {
  const e = dbError('upsert slot', { message: 'new row violates row-level security policy for table "binder_slots"', code: '42501' });
  assert.equal(e.message, 'upsert slot: new row violates row-level security policy for table "binder_slots"');
  const c = classifySaveError(e, true);
  assert.deepEqual(c, { error_class: 'permission', code: '42501', where: 'binder_slots' });
  const k = classifySaveError(dbError('reseat_slots', { message: 'duplicate key value violates unique constraint "binder_slots_page_id_row_index_col_index_key"', code: '23505' }), true);
  assert.equal(k.where, 'binder_slots_page_id_row_index_col_index_key');
  assert.equal(k.code, '23505');
  assert.equal(whereOf('value "Charizard" is too long'), null);
});
