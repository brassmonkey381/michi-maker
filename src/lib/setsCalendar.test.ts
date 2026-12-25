import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cleanSet, pickSets, readCalendar, setDateText, todayUtc, UPCOMING_MAX, type CalendarSet } from './setsCalendar.ts';

const TODAY = '2026-12-24';
const set = (name: string, date: string | null, extra: Partial<CalendarSet> = {}): CalendarSet => ({ id: name, name, date, kind: 'main', revealed: false, ...extra });

test('the latest is the newest released MAIN set; side products never count', () => {
  const r = pickSets(
    [
      set('OP18: The Dominance of God', '2026-11-20', { revealed: true }),
      set('ST-38: Starter Deck 38 Baroque Works', '2026-12-18', { kind: 'side', revealed: true }),
      set('OP17', '2026-08-22', { revealed: true }),
    ],
    TODAY,
  );
  assert.equal(r.latest?.name, 'OP18: The Dominance of God');
});

test('upcoming: main sets only, soonest first, dated before label-only, at most UPCOMING_MAX', () => {
  const r = pickSets(
    [
      set('Burn Bright', null, { dateLabel: 'Spring 2027' }),
      set('EB06: Extra Booster East Blue', '2027-01-29', { revealed: true }),
      set('Promo pack', '2027-01-10', { kind: 'side' }),
      set('OP19: Come In, World', '2027-02-27'),
      set('OP20', '2027-05-28'),
    ],
    TODAY,
  );
  assert.equal(r.upcoming.length, UPCOMING_MAX);
  assert.deepEqual(r.upcoming.map((s) => s.name), ['EB06: Extra Booster East Blue', 'OP19: Come In, World', 'OP20']);
  assert.equal(r.latest, null);
});

test('upcoming side products never show, even with room on the list', () => {
  const r = pickSets([set('OP19: Come In, World', '2027-03-05'), set('OP19: Come In, World Release Event Cards', '2027-03-05', { kind: 'side' })], TODAY);
  assert.deepEqual(r.upcoming.map((s) => s.name), ['OP19: Come In, World']);
});

test('a set released today counts as released, tomorrow as upcoming', () => {
  const r = pickSets([set('Today', TODAY), set('Tomorrow', '2026-12-25')], TODAY);
  assert.equal(r.latest?.name, 'Today');
  assert.deepEqual(r.upcoming.map((s) => s.name), ['Tomorrow']);
});

test('placeholder and broken dates never show', () => {
  assert.equal(cleanSet({ name: 'Bad', date: '2026-02-30', kind: 'main' }, TODAY), null);
  assert.equal(cleanSet({ name: 'Far', date: '2031-01-01', kind: 'main' }, TODAY), null);
  assert.equal(cleanSet({ name: 'Zero', date: '0001-01-01', kind: 'main' }, TODAY), null);
  assert.equal(cleanSet({ name: 'No date', date: null, kind: 'main' }, TODAY), null);
  assert.equal(cleanSet({ name: '', date: '2026-01-01' }, TODAY), null);
});

test('an announced season wins over a stand-in day', () => {
  const s = cleanSet({ id: 7, name: 'Edgerunners: Burn Bright', date: '2027-06-30', dateLabel: 'Spring 2027', kind: 'main', revealed: true }, TODAY)!;
  assert.equal(s.date, null);
  assert.equal(setDateText(s), 'Spring 2027');
  assert.equal(s.id, '7');
});

test('dates read as "Jan 29, 2027"', () => {
  assert.equal(setDateText(set('x', '2027-01-29')), 'Jan 29, 2027');
  assert.equal(setDateText(set('x', '2026-12-05')), 'Dec 5, 2026');
});

test('a malformed file gives empty games, never a crash', () => {
  assert.equal(readCalendar(null, TODAY), null);
  const c = readCalendar({ asOf: '2026-12-24T06:00:00Z', games: { onepiece: 'nope', lorcana: [{ name: 'Hyperia City', date: '2026-10-16', kind: 'main', revealed: true }, 5] } }, TODAY)!;
  assert.deepEqual(c.games.onepiece, []);
  assert.equal(c.games.lorcana.length, 1);
  assert.equal(c.games.lorcana[0].kind, 'main');
});

test('todayUtc is the UTC day', () => {
  assert.equal(todayUtc(new Date('2026-12-24T23:30:00-08:00')), '2026-12-25');
});
