import assert from 'node:assert/strict';
import { test } from 'node:test';

import { looksBrandNew, signupLanding } from './signupLanding.ts';

test('a brand-new account that never made anything goes to the wizard; one that did goes home (MIC-132)', () => {
  assert.equal(signupLanding({ path: '/', visited: false }), '/new-binder');
  assert.equal(signupLanding({ path: '/discover', visited: false }), '/new-binder');
  assert.equal(signupLanding({ path: '/discover', visited: true }), '/');
  assert.equal(signupLanding({ path: '/', visited: true }), null, 'already home');
});

test('inside the wizard or a binder they stay', () => {
  assert.equal(signupLanding({ path: '/new-binder', visited: false }), null);
  assert.equal(signupLanding({ path: '/binder/abc', visited: true }), null);
  assert.equal(signupLanding({ path: '/binder/abc', visited: false }), null);
});

test('plans: stay only when a plan was pressed', () => {
  assert.equal(signupLanding({ path: '/plans', search: '?resume=pro_yearly', visited: false }), null);
  assert.equal(signupLanding({ path: '/plans', visited: true, plansIntent: true }), null);
  assert.equal(signupLanding({ path: '/plans', visited: false }), '/new-binder');
  assert.equal(signupLanding({ path: '/auth-callback', visited: false }), null);
});

test('brand new: row or email confirmation within ten minutes, never a guest', () => {
  const now = Date.parse('2026-12-30T12:00:00Z');
  assert.equal(looksBrandNew({ created_at: '2026-12-30T11:55:00Z' }, now), true);
  assert.equal(looksBrandNew({ created_at: '2026-11-01T00:00:00Z', email_confirmed_at: '2026-12-30T11:59:00Z' }, now), true);
  assert.equal(looksBrandNew({ created_at: '2026-11-01T00:00:00Z', email_confirmed_at: '2026-11-02T00:00:00Z' }, now), false);
  assert.equal(looksBrandNew({ created_at: '2026-12-30T11:59:00Z', is_anonymous: true }, now), false);
  assert.equal(looksBrandNew(null, now), false);
});
