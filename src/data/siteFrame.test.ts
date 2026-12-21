/**
 * MIC-093: the static pages' frame (scripts/seo/siteFrame.mjs) says what the app's menu and footer
 * say. The app's lists import app-only modules, so they are read here as text.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { FOOTER_LINES, FOOTER_LINKS, FRAME_STYLE, NAV, frame } from '../../scripts/seo/siteFrame.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');
const TCGSCAN_URL = /export const TCGSCAN_URL = '([^']+)'/.exec(read('src/data/subscriptions.ts'))?.[1];

test('the menu matches navItems.ts: groups, order, labels, addresses and tags', () => {
  const src = read('src/components/nav/navItems.ts');
  const lists = Object.fromEntries(
    [...src.matchAll(/export const (NAV_\w+): NavItem\[\] = \[([\s\S]*?)\n\];/g)].map(([, name, body]) => [
      name,
      [...body.matchAll(/label: '([^']+)',\s*href: (?:'([^']+)'|TCGSCAN_URL)[\s\S]*?match:[^\n]*/g)].map((m) => {
        const tag = /tag: '([^']+)'/.exec(m[0])?.[1];
        return [m[1], m[2] ?? TCGSCAN_URL, ...(tag ? [tag] : [])];
      }),
    ]),
  );
  const groups = [...src.matchAll(/\{ label: '([^']+)', items: (NAV_\w+) \}/g)].map((m) => [m[1], lists[m[2]]]);
  assert.equal(groups.length, 4);
  assert.deepEqual(NAV, groups);
});

test('the footer matches SiteFooter.tsx: links and lines', () => {
  const src = read('src/components/layout/SiteFooter.tsx');
  const links = [...src.matchAll(/\{ label: '([^']+)', href: '([^']+)'/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(FOOTER_LINKS, links);
  const lines = ['TAGLINE', 'FAN_DISCLAIMER', 'AFFILIATE_DISCLOSURE'].map((name) => {
    const value = new RegExp(`export const ${name} =([\\s\\S]*?);\\r?\\n`).exec(src)?.[1] ?? '';
    return [...value.matchAll(/'([^']*)'/g)].map((m) => m[1]).join('');
  });
  assert.deepEqual(FOOTER_LINES, lines);
});

test('the frame has the app colours, no cream or brown, and a menu that needs no script', () => {
  assert.match(FRAME_STYLE, /--ground:#ffffff;--ink:#000000/);
  assert.doesNotMatch(FRAME_STYLE, /EFECE4|221F1A|undefined/i);
  const html = frame('', '');
  assert.match(html, /popovertarget="menu"/);
  assert.match(html, /id="menu" popover/);
});
