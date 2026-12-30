import assert from 'node:assert/strict';
import test from 'node:test';

import { browserOf, hostKind, isAnalyticsPath, osOf, scrubApiPath, scrubMessage, scrubRoute } from './glitchShape.ts';

test('error text keeps the shape, never the values', () => {
  const m = scrubMessage('duplicate key value violates unique constraint "binder_slots_pkey" Key (id)=(0f8fad5b-d9cb-469f-a165-70867728950e) user a@b.com 123456789');
  assert.ok(!m.includes('a@b.com'));
  assert.ok(!m.includes('0f8fad5b'));
  assert.ok(!m.includes('123456789'));
  assert.ok(!m.includes('binder_slots_pkey'));
  assert.match(m, /duplicate key value violates unique constraint/);
  assert.ok(scrubMessage('x'.repeat(500)).length <= 160);
});

test('a screen is a route pattern, ids out', () => {
  assert.equal(scrubRoute('/binder/0f8fad5b-d9cb-469f-a165-70867728950e'), '/binder/:id');
  assert.equal(scrubRoute('/collect'), '/collect');
  assert.equal(scrubRoute('/u/123'), '/u/:id');
  // Called twice: a global regex would alternate between true and false.
  assert.equal(scrubRoute('/binder/0f8fad5b-d9cb-469f-a165-70867728950e'), '/binder/:id');
});

test('a request path keeps the table, drops the query', () => {
  assert.equal(scrubApiPath('https://x.supabase.co/rest/v1/binder_slots?id=eq.0f8fad5b&select=*'), '/rest/v1/binder_slots');
  assert.equal(scrubApiPath('https://x.supabase.co/functions/v1/page-art'), '/functions/v1/page-art');
  assert.ok(isAnalyticsPath('/rest/v1/analytics_events'));
  assert.ok(!isAnalyticsPath('/rest/v1/binder_slots'));
});

test('only our servers count', () => {
  assert.equal(hostKind('https://a.supabase.co/rest/v1/x', 'a.supabase.co', 'b.supabase.co', 'michi-maker.com'), 'app');
  assert.equal(hostKind('https://b.supabase.co/rest/v1/cards', 'a.supabase.co', 'b.supabase.co', 'michi-maker.com'), 'data');
  assert.equal(hostKind('/presets.json', 'a.supabase.co', 'b.supabase.co', 'michi-maker.com'), 'site');
  assert.equal(hostKind('https://www.redditstatic.com/x.js', 'a.supabase.co', 'b.supabase.co', 'michi-maker.com'), 'other');
});

test('browser and OS families', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1';
  assert.equal(browserOf(iphone), 'safari 17');
  assert.equal(osOf(iphone), 'ios 17');
  const win = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
  assert.equal(browserOf(win), 'edge 131');
  assert.equal(osOf(win), 'windows');
  const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  assert.equal(browserOf(android), 'chrome 131');
  assert.equal(osOf(android), 'android 14');
  assert.equal(osOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.2 Safari/605.1.15', 5), 'ipados');
  assert.equal(browserOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 312.0.0'), 'instagram-inapp 312');
});
