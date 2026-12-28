import assert from 'node:assert/strict';
import test from 'node:test';

import { dismissPageArt, onPageArtJob, pageArtBusy, pageArtJob, pageArtSays, settlePageArt, startPageArt } from './job.ts';

const at = { binderId: 'b', pageId: 'p', where: 'Page 1 of Bugs' };
const art = { picture: new Blob(['x']), ink: '#ffffff', seconds: 125, usd: 0.42 };
const until = (state: string) => new Promise<void>((ok) => {
  const look = () => { if (pageArtJob()?.state === state) { off(); ok(); } };
  const off = onPageArtJob(look);
  look();
});

test('a drawing goes on with nobody watching, one at a time, and waits to be put on its page', async () => {
  let finish = () => {};
  let step: (d: number, t: number) => void = () => {};
  assert.ok(startPageArt(at, { draw: (p) => { step = p; return new Promise((ok) => { finish = () => ok(art); }); }, save: async () => 'https://x/a.png' }));
  assert.equal(startPageArt({ ...at, pageId: 'q' }, { draw: async () => art, save: async () => '' }), false, 'a second press spends nothing');
  step(4, 6);
  const j = pageArtJob()!;
  assert.equal(pageArtSays(j, j.began + 59_000), 'Drawing, 4 of 6 parts \u00b7 0:59');
  dismissPageArt();
  assert.ok(pageArtJob(), 'a running one cannot be dismissed');
  finish();
  await until('ready');
  assert.ok(pageArtBusy(pageArtJob()));
  settlePageArt(pageArtJob()!.id);
  assert.equal(pageArtJob()?.state, 'done');
  dismissPageArt();
  assert.equal(pageArtJob(), null);
});

test('a failed save is tried three times, then says why; the next drawing can start', async () => {
  let tries = 0;
  startPageArt(at, { draw: async () => art, save: async () => { if (++tries < 3) throw new Error('offline'); return 'https://x/b.png'; } }, 1);
  await until('ready');
  assert.equal(tries, 3);
  settlePageArt(pageArtJob()!.id, 'gone');
  assert.equal(pageArtJob()?.state, 'failed');
  assert.ok(startPageArt(at, { draw: async () => { throw new Error('no'); }, save: async () => '' }));
  await until('failed');
  assert.equal(pageArtJob()?.why, 'no');
});
