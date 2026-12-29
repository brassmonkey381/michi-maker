import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addSessionTip, sessionTips, tipsBag, tipsFromPrefs } from './tipsSeen.ts';

test('the account copy reads the ids, and anything malformed as none', () => {
  assert.deepEqual([...tipsFromPrefs({ tipsSeen: { ids: ['move', 'shortcuts', 3] } })], ['move', 'shortcuts']);
  assert.equal(tipsFromPrefs(null).size, 0);
  assert.equal(tipsFromPrefs({ tipsSeen: 'x' }).size, 0);
  assert.equal(tipsFromPrefs([]).size, 0);
});

test('saving keeps every id the account had', () => {
  assert.deepEqual(tipsBag(['page-bar', 'move'], ['shortcuts', 'move']), { ids: ['move', 'page-bar', 'shortcuts'] });
});

test('ids closed this session are per account', () => {
  addSessionTip('u1', 'swap-tip');
  assert.ok(sessionTips('u1').has('swap-tip'));
  assert.equal(sessionTips('u2').size, 0);
  assert.equal(sessionTips(null).size, 0);
});
