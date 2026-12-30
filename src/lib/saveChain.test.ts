import assert from 'node:assert/strict';
import test from 'node:test';

import { enqueueSave, SAVE_LINE } from './saveChain.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A fake server write that logs when it starts and ends. */
function write(log: string[], name: string, ms: number, fail = false) {
  return async () => {
    log.push(`${name}:start`);
    await sleep(ms);
    log.push(`${name}:end`);
    if (fail) throw new Error(`${name} refused`);
  };
}

test('an Arrange right after a Fill waits for the Fill to land (the 12-29 reseat conflict)', async () => {
  const chains = new Map<string, Promise<void>>();
  const log: string[] = [];
  // The Fill (24 pockets) is slow; the Arrange and a drag on the same binder come right after it.
  enqueueSave(chains, write(log, 'fill', 40), () => {}, () => {});
  enqueueSave(chains, write(log, 'arrange', 5), () => {}, () => {});
  const last = enqueueSave(chains, write(log, 'drag', 5), () => {}, () => {});
  await last;
  assert.deepEqual(log, ['fill:start', 'fill:end', 'arrange:start', 'arrange:end', 'drag:start', 'drag:end']);
});

test('a new page lands before the pocket written onto it', async () => {
  const chains = new Map<string, Promise<void>>();
  const log: string[] = [];
  enqueueSave(chains, write(log, 'page', 20), () => {}, () => {});
  await enqueueSave(chains, write(log, 'artPocket', 1), () => {}, () => {});
  assert.ok(log.indexOf('page:end') < log.indexOf('artPocket:start'));
});

test('a failed write does not stop the line; the next edit still saves', async () => {
  const chains = new Map<string, Promise<void>>();
  const log: string[] = [];
  const errors: string[] = [];
  let ok = 0;
  enqueueSave(chains, write(log, 'fill', 10, true), () => ok++, (e) => errors.push((e as Error).message));
  await enqueueSave(chains, write(log, 'arrange', 1), () => ok++, (e) => errors.push((e as Error).message));
  assert.deepEqual(errors, ['fill refused']);
  assert.equal(ok, 1);
  assert.deepEqual(log, ['fill:start', 'fill:end', 'arrange:start', 'arrange:end']);
});

test('the line empties when idle, so "a write is on its way" is chains.size', async () => {
  const chains = new Map<string, Promise<void>>();
  const t = enqueueSave(chains, write([], 'x', 1), () => {}, () => {});
  assert.ok(chains.has(SAVE_LINE));
  await t;
  await sleep(0);
  assert.equal(chains.size, 0);
});
