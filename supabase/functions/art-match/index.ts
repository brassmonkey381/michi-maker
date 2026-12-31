/**
 * art-match (MIC-137, "Match a picture", dev phase): Claude Haiku reads ONE picture a collector chose and answers its three
 * main colours, what is in it (scene/object tags), its mood/action and how it is drawn (style/medium tags), all from the closed
 * list in src/data/artMatch.ts. The app turns that into a card search on the device; this function never searches.
 *
 *  POST { image: '<base64 JPEG, no data: prefix>', dev?: true }      (`dev` is an analytics tag only, never an auth input)
 *    → 200 { caption, colours: [{ hex, share }], want, bonus, style }   every value passed cleanArtMatch()
 *    → 405 method | 413 too_large | 401 unauthorized | 403 account (guest) / forbidden (not a tester) | 400 bad_request
 *    → 500 not_configured | 429 limit (no numbers) | 422 refused | 503 unavailable
 *
 * DEV PHASE: only TESTERS get a read (the owner's account, as page-art, plus ids in the optional ART_MATCH_TESTERS secret,
 * comma separated). Removing that check is the go-live step, with CAP_ACCOUNT and a site-wide stop on a table clients
 * cannot write (any session may insert its own analytics_events rows, so a site-wide count there is not a guard).
 *
 * CAP: per user per UTC day, from this function's own 'art_match.start' rows. The start row is INSERTED FIRST with the
 * secret key, then counted, so two presses at once cannot both slip under the cap (page-art counts first). A failed or
 * timed-out call still counts. Insert or count failing: 503 and nothing is spent.
 *
 * SAFETY: the same call returns image-review's own label and minor_concern (same model, same wording). explicit,
 * minor_concern, a refusal, or a label outside the three: 422 and nothing is used. This is NOT the image_reviews queue:
 * this picture is never stored. Any later "put this picture on my page" must go through uploadArtImage and the normal review.
 *
 * PRIVACY: the picture is not written anywhere on our side (no bucket, no table, no log line). Logged rows and console
 * lines carry counts, booleans, token counts and cost only: never image bytes, hex values, tag words, the caption or a
 * file name. The function never decodes pixels and never fetches a URL; media_type is fixed to image/jpeg because the
 * JPEG magic bytes (/9j/) were checked.
 *
 * Secrets: ANTHROPIC_API_KEY (already set for image-review and name-ideas), APP_SECRET_KEY (_shared/keys.ts), optional
 * ART_MATCH_TESTERS. JWT verification stays ON (CLI default; no config.toml entry). Deploy: state/mic137/deploy-art-match.ps1.
 */
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import Anthropic from 'npm:@anthropic-ai/sdk@1';
import { publishableKey, secretKey } from '../_shared/keys.ts';
import { ART_MATCH_MODEL, ART_MATCH_SCHEMA, ART_MATCH_SYSTEM, CAP_TESTER, cleanArtMatch, overCap, usdFor } from '../../../src/data/artMatch.ts';

/** Who gets a read in the dev phase: the owner's account (page-art TESTERS, betaFeatures.ts ART_VIEW_TESTERS). */
const TESTERS = new Set(['689143c4-5d32-4905-991e-c894f9cf2620']);
const MAX_BODY = 600_000; // bytes of request body
const MAX_IMAGE = 400_000; // base64 characters, page-art's MAX_ART
const JPEG_B64 = /^\/9j\/[A-Za-z0-9+/]+=*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

function testers(): Set<string> {
  const all = new Set(TESTERS);
  for (const id of (Deno.env.get('ART_MATCH_TESTERS') ?? '').split(',')) {
    const t = id.trim();
    if (UUID.test(t)) all.add(t.toLowerCase());
  }
  return all;
}

/** The body as text, or 'too_large' once more than `max` bytes arrive (the stream is cancelled there), or null on a read error. */
async function readCapped(req: Request, max: number): Promise<string | 'too_large' | null> {
  if (!req.body) return '';
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => {});
        return 'too_large';
      }
      parts.push(value);
    }
  } catch {
    return null;
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.byteLength;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(all);
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  // 1. Method.
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  // 2. Size, before the body is read.
  const declared = Number(req.headers.get('Content-Length') ?? '0');
  if (Number.isFinite(declared) && declared > MAX_BODY) return json({ error: 'too_large' }, 413);
  // 3. A signed-in user.
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'unauthorized' }, 401);
  const url = Deno.env.get('SUPABASE_URL')!;
  const asCaller = createClient(url, publishableKey(), { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data: who } = await asCaller.auth.getUser(token);
  const user = who?.user;
  if (!user) return json({ error: 'unauthorized' }, 401);
  // 4. Not a guest.
  if (user.is_anonymous) return json({ error: 'account' }, 403);
  // 5. Dev phase: testers only. Removing this is the go-live step.
  if (!testers().has(user.id.toLowerCase())) return json({ error: 'forbidden' }, 403);

  // 6. The picture: a base64 JPEG under the limit. The body is read in chunks and dropped the moment it passes
  //    MAX_BODY bytes, so a chunked body or one with a false Content-Length is never held whole.
  const raw = await readCapped(req, MAX_BODY);
  if (raw === 'too_large') return json({ error: 'too_large' }, 413);
  if (raw === null) return json({ error: 'bad_request' }, 400);
  let body: { image?: unknown; dev?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  const image = body && typeof body === 'object' ? body.image : undefined;
  if (typeof image !== 'string' || image.length > MAX_IMAGE || !JPEG_B64.test(image)) return json({ error: 'bad_request' }, 400);
  const dev = body.dev === true ? { dev: true } : {};

  // 7. The key.
  const aiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!aiKey) return json({ error: 'not_configured' }, 500);

  // The daily cap: insert this call's start row first, then count today's rows (this one included).
  const admin = createClient(url, secretKey(), { auth: { persistSession: false } });
  const { error: startErr } = await admin.from('analytics_events').insert({ app: 'michi', name: 'art_match.start', user_id: user.id, props: { model: ART_MATCH_MODEL, ...dev } });
  if (startErr) return json({ error: 'unavailable' }, 503);
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  const { count, error: countErr } = await admin
    .from('analytics_events')
    .select('*', { count: 'exact', head: true })
    .eq('app', 'michi')
    .eq('user_id', user.id)
    .eq('name', 'art_match.start')
    .gte('ts', since.toISOString());
  if (countErr || typeof count !== 'number') return json({ error: 'unavailable' }, 503);
  if (overCap(count, CAP_TESTER)) return json({ error: 'limit' }, 429);

  // The read. Counts only in the done row: never the picture, a hex, a tag word or the caption.
  const done = async (props: { ok: boolean; stop: string; safety: string; input_tokens: number; output_tokens: number; n_colours?: number; n_want?: number; n_bonus?: number; n_style?: number }) => {
    const usd = Math.round(usdFor(props.input_tokens, props.output_tokens) * 1e6) / 1e6;
    const { error } = await admin.from('analytics_events').insert({
      app: 'michi',
      name: 'art_match.done',
      user_id: user.id,
      props: { n_colours: 0, n_want: 0, n_bonus: 0, n_style: 0, ...props, usd, model: ART_MATCH_MODEL, ...dev },
    });
    if (error) console.warn('[art-match] done row failed', String(error.message ?? '').slice(0, 200));
  };

  // One attempt, 20 s. The browser gives up at 25 s (src/lib/artMatch.ts ASK_TIMEOUT_MS), so a retry would finish
  // after the person was told "could not read" and spend tokens nobody sees.
  const ai = new Anthropic({ apiKey: aiKey, maxRetries: 0, timeout: 20_000 });
  let res;
  try {
    res = await ai.messages.create({
      model: ART_MATCH_MODEL,
      max_tokens: 700,
      thinking: { type: 'disabled' },
      system: ART_MATCH_SYSTEM,
      output_config: { format: { type: 'json_schema', schema: ART_MATCH_SCHEMA as unknown as Record<string, unknown> } },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } },
          { type: 'text', text: 'Describe this picture for the card search.' },
        ],
      }],
    });
  } catch (e) {
    const err = e as { name?: string; status?: number; message?: string };
    const stop = /timeout/i.test(String(err?.name ?? '')) ? 'timeout' : 'error';
    console.warn('[art-match] model call failed', String(err?.status ?? ''), String(err?.name ?? '').slice(0, 60), String(err?.message ?? e).slice(0, 120));
    await done({ ok: false, stop, safety: 'none', input_tokens: 0, output_tokens: 0 });
    return json({ error: 'unavailable' }, 503);
  }

  const inTok = Number(res.usage?.input_tokens ?? 0) || 0;
  const outTok = Number(res.usage?.output_tokens ?? 0) || 0;
  const stop = String(res.stop_reason ?? 'none');
  if (stop === 'refusal') {
    await done({ ok: false, stop, safety: 'refusal', input_tokens: inTok, output_tokens: outTok });
    return json({ error: 'refused' }, 422);
  }
  if (stop !== 'end_turn') {
    console.warn('[art-match] stop_reason', stop.slice(0, 40));
    await done({ ok: false, stop, safety: 'none', input_tokens: inTok, output_tokens: outTok });
    return json({ error: 'unavailable' }, 503);
  }
  let parsed: unknown = null;
  try {
    const text = res.content.find((c) => c.type === 'text');
    parsed = text && text.type === 'text' ? JSON.parse(text.text) : null;
  } catch {
    parsed = null;
  }
  if (!parsed) {
    console.warn('[art-match] answer was not JSON');
    await done({ ok: false, stop: 'bad_json', safety: 'none', input_tokens: inTok, output_tokens: outTok });
    return json({ error: 'unavailable' }, 503);
  }
  // The label word only (one of three, else 'other'): a safety outcome, not picture content.
  const label = (parsed as { label?: unknown }).label;
  const safety = label === 'safe' || label === 'suggestive' || label === 'explicit' ? label : 'other';
  const minor = (parsed as { minor_concern?: unknown }).minor_concern === true;
  const verdict = cleanArtMatch(parsed);
  if (!verdict.ok) {
    await done({ ok: false, stop, safety: minor ? `${safety}+minor` : safety, input_tokens: inTok, output_tokens: outTok });
    return verdict.reason === 'refused' ? json({ error: 'refused' }, 422) : json({ error: 'unavailable' }, 503);
  }
  const read = verdict.read;
  await done({
    ok: true,
    stop,
    safety,
    input_tokens: inTok,
    output_tokens: outTok,
    n_colours: read.colours.length,
    n_want: read.want.length,
    n_bonus: read.bonus.length,
    n_style: read.style.length,
  });
  return json({ caption: read.caption, colours: read.colours, want: read.want, bonus: read.bonus, style: read.style });
});
