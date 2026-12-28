/**
 * page-art (MIC-109): Claude looks at a page's cards and designs one picture that carries on behind them. The answer is a
 * drawing plan (JSON); the app draws it (src/lib/pageArt), so rearranging or redrawing costs nothing.
 *
 *  GET → { runs, seconds, usd, modes }: the middle time and cost of the last designs, for the button's estimate (runs 0 = none
 *    yet); `modes` has the same three per mode, the outer ones are the landmarks mode's
 *  POST { cols, rows, cards: ({ name, url } | null)[], flip }                     landmarks (MIC-109)
 *  POST { mode: 'tiles' | 'connected', cols, rows, cards: ({ name, data, aspect } | null)[] }   the art extender (MIC-112);
 *    `data` is a small JPEG of the card's art window with a ruler round it, cut by the app (this function cannot cut pictures)
 *    → a stream of JSON lines: { t: 'wait' } | { t: 'progress', done, total } | { t: 'done', plan, usd, seconds, missing } | { t: 'error' }
 *    → 403 for anyone not in TESTERS, 429 { error: 'limit' } at the daily cap
 *
 * A stream, not a job row: the page shows progress, the 150 s idle limit never bites, and no table is needed.
 * COST: real money, measured per call from the API's own usage and written to analytics_events ('page_art.design').
 * One design stops making calls at MAX_USD; one account gets DAILY designs a day (UTC), counted when they START, so a failed
 * one counts too. Landmarks take card pictures from our own catalogue only; the extender takes the caller's own cuts, up to 300 KB each. Secrets: ANTHROPIC_API_KEY, APP_SECRET_KEY.
 * world.js and pipeline.mjs come from marketing-studio/scripts/page-art; src/lib/pageArt/world.js is the same file (a test compares them).
 */
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import Anthropic from 'npm:@anthropic-ai/sdk@1';
import { publishableKey, secretKey } from '../_shared/keys.ts';
import { extendPage } from './extend-pipeline.mjs';
import { designPage } from './pipeline.mjs';

/** Who may press it: the owner's account (src/data/betaFeatures.ts ART_VIEW_TESTERS). PRO comes later, with its own cap. */
const TESTERS = new Set(['689143c4-5d32-4905-991e-c894f9cf2620']);
const DAILY = 12;
const MAX_USD = 1.5;
const MODES = ['landmarks', 'tiles', 'connected'];
const MAX_ART = 400_000; // base64 characters of one art window
const CARD_PICTURES = 'https://bmhjizcmwtmcrstadqto.supabase.co/storage/v1/object/public/card-';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST' && req.method !== 'GET') return json({ error: 'method' }, 405);
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'unauthorized' }, 401);
  const url = Deno.env.get('SUPABASE_URL')!;
  const asCaller = createClient(url, publishableKey(), { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data: who } = await asCaller.auth.getUser(token);
  const user = who?.user;
  if (!user) return json({ error: 'unauthorized' }, 401);
  if (!TESTERS.has(user.id)) return json({ error: 'forbidden' }, 403);

  const admin = createClient(url, secretKey(), { auth: { persistSession: false } });
  if (req.method === 'GET') {
    const { data } = await admin.from('analytics_events').select('props').eq('app', 'michi').eq('name', 'page_art.design').order('ts', { ascending: false }).limit(45);
    const all = (data ?? []).map((r) => (r.props ?? {}) as Record<string, unknown>);
    const of = (mode: string) => {
      const some = all.filter((p) => (p.mode ?? 'landmarks') === mode).slice(0, 15);
      const mid = (key: string) => {
        const v = some.map((p) => Number(p[key])).filter(Number.isFinite).sort((a, b) => a - b);
        return v.length ? v[Math.floor(v.length / 2)] : 0;
      };
      return { runs: some.length, seconds: mid('seconds'), usd: mid('usd') };
    };
    return json({ ...of('landmarks'), modes: Object.fromEntries(MODES.map((m) => [m, of(m)])) });
  }

  let body: { mode?: string; cols?: number; rows?: number; cards?: ({ name?: unknown; url?: unknown; data?: unknown; aspect?: unknown } | null)[]; flip?: boolean };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  const cols = Number(body?.cols), rows = Number(body?.rows);
  if (![cols, rows].every((n) => Number.isInteger(n) && n >= 1 && n <= 4) || !Array.isArray(body.cards) || body.cards.length !== cols * rows) return json({ error: 'bad_request' }, 400);
  const mode = body.mode ?? 'landmarks';
  if (!MODES.includes(mode)) return json({ error: 'bad_request' }, 400);
  // An art window as a JPEG in base64: nothing else is passed on.
  const arts = mode === 'landmarks' ? [] : body.cards.map((c) => (c && typeof c.data === 'string' && c.data.length < MAX_ART && /^\/9j\/[A-Za-z0-9+/]+=*$/.test(c.data) ? { name: String(c.name ?? 'card'), data: c.data, aspect: Math.min(1.6, Math.max(0.3, Number(c.aspect) || 0.61)) } : null));
  const cards = body.cards.map((c) => (c && typeof c.url === 'string' && c.url.startsWith(CARD_PICTURES) && !c.url.includes('..') && c.url.length < 300 ? { name: String(c.name ?? 'card'), url: c.url } : null));
  if (!(mode === 'landmarks' ? cards : arts).some(Boolean)) return json({ error: 'no_cards' }, 400);
  const aiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!aiKey) return json({ error: 'not_configured' }, 500);

  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  const { count, error: usedErr } = await admin.from('analytics_events').select('*', { count: 'exact', head: true }).eq('user_id', user.id).eq('name', 'page_art.start').gte('ts', since.toISOString());
  if (usedErr) return json({ error: 'unavailable' }, 503);
  if ((count ?? 0) >= DAILY) return json({ error: 'limit', cap: DAILY }, 429);
  const { error: startErr } = await admin.from('analytics_events').insert({ app: 'michi', name: 'page_art.start', user_id: user.id, props: { mode, cols, rows } });
  if (startErr) return json({ error: 'unavailable' }, 503);

  const ai = new Anthropic({ apiKey: aiKey, maxRetries: 1 });
  const enc = new TextEncoder();
  let open = true;
  const stream = new ReadableStream({
    start(ctl) {
      const send = (o: unknown) => {
        if (!open) return;
        try { ctl.enqueue(enc.encode(JSON.stringify(o) + '\n')); } catch { open = false; }
      };
      send({ t: 'wait' });
      const beat = setInterval(() => send({ t: 'wait' }), 10_000);
      const run = (async () => {
        try {
          // deno-lint-ignore no-explicit-any
          const call = (p: any) => ai.messages.stream(p).finalMessage();
          const onProgress = (done: number, total: number) => send({ t: 'progress', done, total });
          const out = mode === 'landmarks'
            ? await designPage({ cards, cols, rows, flip: body.flip === true, maxUsd: MAX_USD, call, onProgress })
            : await extendPage({ mode, cards: arts, cols, rows, maxUsd: MAX_USD, call, onProgress });
          await admin.from('analytics_events').insert({ app: 'michi', name: 'page_art.design', user_id: user.id, props: { mode, usd: Math.round(out.usd * 1e4) / 1e4, seconds: Math.round(out.seconds), missing: out.missing.length, errors: out.errors.slice(0, 5), calls: out.calls.map((c: Record<string, unknown>) => ({ step: String(c.step).slice(0, 40), s: Math.round(Number(c.seconds)), in: c.in, out: c.out, stop: c.stop })) } });
          if (out.missing.length > (mode === 'landmarks' ? 2 : Math.floor(arts.filter(Boolean).length / 3))) send({ t: 'error', error: 'incomplete' });
          else send({ t: 'done', plan: out.plan, usd: out.usd, seconds: out.seconds, missing: out.missing.length });
        } catch (e) {
          const why = String((e as Error)?.message ?? e).slice(0, 200);
          console.warn('[page-art] failed', why);
          await admin.from('analytics_events').insert({ app: 'michi', name: 'page_art.failed', user_id: user.id, props: { why } });
          send({ t: 'error', error: 'unavailable' });
        } finally {
          clearInterval(beat);
          if (open) { open = false; try { ctl.close(); } catch { /* the reader left */ } }
        }
      })();
      // The page may be closed mid-design: finish and record what it cost anyway.
      (globalThis as unknown as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil(run);
    },
    cancel() { open = false; },
  });
  return new Response(stream, { headers: { ...CORS, 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' } });
});
