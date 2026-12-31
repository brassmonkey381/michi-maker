import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  EMPTY_RECORD,
  MAX_EDITOR_OPENS,
  WALKTHROUGH_COPY,
  SEEDED_COPY,
  SEEDED_COPY_V2,
  SEEDED_TOTAL,
  WALKTHROUGH_TOTAL,
  mergeRecord,
  normalizeRecord,
  resolveSeededState,
  resolveSeededStateV2,
  seededCopyV2For,
  resolveState,
  type WalkthroughRecord,
} from './firstPocketWalkthrough.ts';

const rec = (over: Partial<WalkthroughRecord> = {}): WalkthroughRecord => ({ ...EMPTY_RECORD, ...over });
const live = {
  hasCard: false,
  hadCardOnArrival: false,
  record: EMPTY_RECORD,
  editing: true,
  studio: false,
  pickerOpen: false,
  filled: false,
};

test('a binder that already held cards retires it silently, before anything is drawn', () => {
  const s = resolveState({ ...live, hasCard: true, hadCardOnArrival: true });
  assert.equal(s.show, false);
  assert.equal(s.show === false && s.retire, 'not-needed');
});

test('the first card landing earns the closing line, which outlives the browser until Fill page opens', () => {
  const justPlaced = resolveState({ ...live, hasCard: true, pickerOpen: true });
  assert.equal(justPlaced.show === true && justPlaced.step, 'placed');
  const closed = resolveState({ ...live, hasCard: true, pickerOpen: false });
  assert.equal(closed.show === true && closed.step, 'placed');
  const filled = resolveState({ ...live, hasCard: true, filled: true });
  assert.equal(filled.show, false);
  assert.equal(filled.show === false && filled.retire, 'placed');
});

test('walking away draws and retires nothing; coming back to a binder with a card retires it in silence', () => {
  const away = resolveState({ ...live, hasCard: true, editing: false });
  assert.equal(away.show, false);
  assert.equal(away.show === false && away.retire, null);
  const back = resolveState({ ...live, hasCard: true, hadCardOnArrival: true });
  assert.equal(back.show === false && back.retire, 'not-needed');
});

test('an already-retired record draws nothing and writes nothing', () => {
  const s = resolveState({ ...live, record: rec({ retiredAt: '2026-09-10T00:00:00.000Z' }) });
  assert.equal(s.show, false);
  assert.equal(s.show === false && s.retire, null);
});

test('it retires itself once the editor has been opened too many times without a card', () => {
  const under = resolveState({ ...live, record: rec({ opens: MAX_EDITOR_OPENS }) });
  assert.equal(under.show, true);
  const over = resolveState({ ...live, record: rec({ opens: MAX_EDITOR_OPENS + 1 }) });
  assert.equal(over.show, false);
  assert.equal(over.show === false && over.retire, 'ignored');
});

test('reading the binder, or working in the studio, shows nothing and retires nothing', () => {
  for (const over of [{ editing: false }, { studio: true }]) {
    const s = resolveState({ ...live, ...over });
    assert.equal(s.show, false, JSON.stringify(over));
    assert.equal(s.show === false && s.retire, null, JSON.stringify(over));
  }
});

test('the step follows the browser: the ring until it opens, then the line inside it', () => {
  const shut = resolveState(live);
  assert.equal(shut.show === true && shut.step, 'ring');
  const open = resolveState({ ...live, pickerOpen: true });
  assert.equal(open.show === true && open.step, 'card');
});

test('merging two records is a union, and does not care which came first', () => {
  const a = rec({ opens: 3 });
  const b = rec({ opens: 1, retiredAt: '2026-09-10T10:00:00.000Z' });
  assert.deepEqual(mergeRecord(a, b), mergeRecord(b, a));
  assert.equal(mergeRecord(a, b).opens, 3);
  assert.equal(mergeRecord(a, b).retiredAt, '2026-09-10T10:00:00.000Z');
});

test('two retirements keep the earlier one, so the record only ever moves one way', () => {
  const early = rec({ retiredAt: '2026-09-01T00:00:00.000Z' });
  const late = rec({ retiredAt: '2026-09-10T00:00:00.000Z' });
  assert.equal(mergeRecord(early, late).retiredAt, '2026-09-01T00:00:00.000Z');
  assert.equal(mergeRecord(late, early).retiredAt, '2026-09-01T00:00:00.000Z');
});

test('anything storage hands back that is not a record reads as a fresh one', () => {
  for (const bad of [null, undefined, 42, 'x', [], {}, { v: 2, opens: 9 }, { v: 1, opens: 'lots' }]) {
    assert.deepEqual(normalizeRecord(bad), EMPTY_RECORD, JSON.stringify(bad) ?? 'undefined');
  }
  assert.deepEqual(normalizeRecord({ v: 1, opens: 2.7, retiredAt: '' }), { v: 1, opens: 2, retiredAt: null });
});

test('every callout is numbered, short, em-dash free, and points somewhere', () => {
  const seen = new Set<number>();
  for (const [step, c] of Object.entries(WALKTHROUGH_COPY)) {
    assert.ok(!`${c.title} ${c.body}`.includes('—'), `${step} has an em-dash`);
    assert.ok(c.title.length < 40, `${step}'s heading is too long for a callout`);
    assert.ok(c.body.length < 140, `${step}'s body is too long to be read at a glance`);
    assert.ok(c.arrow === 'up' || c.arrow === 'down', `${step} points nowhere`);
    assert.ok(c.index >= 1 && c.index <= WALKTHROUGH_TOTAL, `${step} is numbered ${c.index}`);
    seen.add(c.index);
  }
  // One number per step, so the counter can never read "2 of 4" twice.
  assert.equal(seen.size, WALKTHROUGH_TOTAL);
  // The pocket's own + glyph is not drawn on a narrow page, so no copy may point at one.
  assert.ok(!WALKTHROUGH_COPY.ring.body.includes('＋'));
});


// --- the seeded variant (data/seedPages arrivals) -----------------------------------------------
const seededLive = { record: EMPTY_RECORD, editing: true, studio: false, completed: false, pageFull: false, arrivedFull: false, searching: false, placedOwn: false };

test('seeded: Complete first, the payoff after a fill or a full page, the search once the payoff is passed, over when a card of their own lands', () => {
  assert.deepEqual(resolveSeededState(seededLive), { show: true, step: 'complete' });
  assert.deepEqual(resolveSeededState({ ...seededLive, completed: true }), { show: true, step: 'filled' });
  assert.deepEqual(resolveSeededState({ ...seededLive, pageFull: true }), { show: true, step: 'filled' });
  assert.deepEqual(resolveSeededState({ ...seededLive, completed: true, pageFull: true }), { show: true, step: 'filled' });
  assert.deepEqual(resolveSeededState({ ...seededLive, completed: true, searching: true }), { show: true, step: 'search' });
  // The search step holds whatever the page being edited looks like (page two is empty).
  assert.deepEqual(resolveSeededState({ ...seededLive, searching: true, pageFull: false }), { show: true, step: 'search' });
  assert.deepEqual(resolveSeededState({ ...seededLive, searching: true, placedOwn: true }), { show: false, retire: 'placed' });
});

test('seeded: the same endings as the first-pocket walkthrough', () => {
  assert.deepEqual(resolveSeededState({ ...seededLive, record: rec({ retiredAt: 't' }) }), { show: false, retire: null });
  assert.deepEqual(resolveSeededState({ ...seededLive, arrivedFull: true, pageFull: true }), { show: false, retire: 'not-needed' });
  assert.deepEqual(resolveSeededState({ ...seededLive, editing: false }), { show: false, retire: null });
  assert.deepEqual(resolveSeededState({ ...seededLive, studio: true }), { show: false, retire: null });
  assert.deepEqual(resolveSeededState({ ...seededLive, record: rec({ opens: MAX_EDITOR_OPENS + 1 }) }), { show: false, retire: 'ignored' });
});

test('seeded copy: three steps, numbered, short, no em-dashes, never PRO, the account ask on the payoff', () => {
  assert.equal(SEEDED_TOTAL, 3);
  assert.equal(SEEDED_COPY.complete.index, 1);
  assert.equal(SEEDED_COPY.filled.index, 2);
  assert.equal(SEEDED_COPY.search.index, 3);
  assert.match(SEEDED_COPY.search.body, /ringed pocket/);
  for (const c of Object.values(SEEDED_COPY)) {
    assert.equal(c.total, SEEDED_TOTAL);
    assert.doesNotMatch(c.title + c.body, /—|\bPRO\b/);
    assert.ok(c.title.length <= 60, c.title);
  }
  assert.match(SEEDED_COPY.complete.title, /Complete/);
  assert.equal(SEEDED_COPY.filled.title, 'Create an account to save your binder');
  assert.match(SEEDED_COPY.search.body, /Theme button/);
});

// --- MIC-126 guide (?dev=1) --------------------------------------------------------------------
const seededV2 = { record: EMPTY_RECORD, editing: true, studio: false, completed: false, pageFull: false, arrivedFull: false, placedOwn: false, askPassed: false };

test('seeded (MIC-126): fill, then the account ask, then a look-alike, over when a card of their own lands', () => {
  assert.deepEqual(resolveSeededStateV2(seededV2), { show: true, step: 'complete' });
  // Right after the fill: the account ask (owner, 2026-12-30).
  assert.deepEqual(resolveSeededStateV2({ ...seededV2, completed: true }), { show: true, step: 'filled' });
  assert.deepEqual(resolveSeededStateV2({ ...seededV2, pageFull: true }), { show: true, step: 'filled' });
  // A swapped card before the ask is passed does not skip it.
  assert.deepEqual(resolveSeededStateV2({ ...seededV2, completed: true, placedOwn: true }), { show: true, step: 'filled' });
  assert.deepEqual(resolveSeededStateV2({ ...seededV2, completed: true, askPassed: true }), { show: true, step: 'lookalike' });
  assert.deepEqual(resolveSeededStateV2({ ...seededV2, completed: true, askPassed: true, placedOwn: true }), { show: false, retire: 'placed' });
  // A card of their own before any fill does not skip the fill.
  assert.deepEqual(resolveSeededStateV2({ ...seededV2, placedOwn: true }), { show: true, step: 'complete' });
});

test('seeded copy V2: three steps, numbered, short, no em-dashes, never PRO or FREE, a fill button on step one', () => {
  assert.equal(SEEDED_TOTAL, 3);
  assert.equal(SEEDED_COPY_V2.complete.index, 1);
  assert.equal(SEEDED_COPY_V2.filled.index, 2);
  assert.equal(SEEDED_COPY_V2.lookalike.index, 3);
  for (const c of [SEEDED_COPY_V2.complete, SEEDED_COPY_V2.lookalike, SEEDED_COPY_V2.filled]) {
    assert.equal(c.total, SEEDED_TOTAL);
    // Owner, 2026-12-30: no "free", no counts, no PRO in the guide.
    assert.doesNotMatch(c.title + c.body, /—|\bPRO\b|\bfree\b|remaining/i);
    assert.ok(c.title.length <= 60, c.title);
  }
  assert.equal(SEEDED_COPY_V2.complete.action, 'Fill this page');
  assert.match(SEEDED_COPY_V2.lookalike.body, /Similar/);
  assert.equal(SEEDED_COPY_V2.filled.title, 'Create an account to save your binder');
});

test('seeded (MIC-126): a signed-in account skips the account ask, and its guide counts two steps', () => {
  const signed = { ...seededV2, signedIn: true };
  assert.deepEqual(resolveSeededStateV2(signed), { show: true, step: 'complete' });
  assert.deepEqual(resolveSeededStateV2({ ...signed, completed: true }), { show: true, step: 'lookalike' });
  assert.deepEqual(resolveSeededStateV2({ ...signed, completed: true, placedOwn: true }), { show: false, retire: 'placed' });
  assert.deepEqual([seededCopyV2For('complete', true).index, seededCopyV2For('complete', true).total], [1, 2]);
  assert.deepEqual([seededCopyV2For('lookalike', true).index, seededCopyV2For('lookalike', true).total], [2, 2]);
  // A guest keeps three steps.
  assert.deepEqual([seededCopyV2For('lookalike', false).index, seededCopyV2For('lookalike', false).total], [3, 3]);
});
