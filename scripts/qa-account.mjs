#!/usr/bin/env node
/**
 * QA ACCOUNTS FOR THE DAILY PHONE SWEEP (TRI-021, owner 2026-12-30: "I would actually like new,
 * synthetic accounts created and then cleaned up in the same session. this is the best way to walk
 * through the FTUE realistically").
 *
 *   node scripts/qa-account.mjs create [--pair] [--masked]
 *       --pair makes TWO accounts in one call (two ids, two links), tied by app_metadata.qa_pair, so
 *       anything aimed at a person (likes, follows, shares, referrals) is tested QA-to-QA. Cleaning
 *       either one cleans both.
 *       One fresh account, left exactly as a new sign-up leaves it: no onboarding flags, no data,
 *       the free plan, no username. Prints ONLY its id and a one-time sign-in link for the live
 *       site (the app's own #th= hand-off, redeemed by the root layout; the link is single use and
 *       expires with the project's email-OTP window). No email is sent, no password exists.
 *   node scripts/qa-account.mjs cleanup --id <uuid>
 *   node scripts/qa-account.mjs cleanup --all-older-than 2h
 *       Deletes the account and everything that hangs off it (every table with a foreign key to
 *       auth.users, files in every storage bucket, the binders' pages and pockets by cascade, guest
 *       drafts it adopted, since adoption moves them to this owner), prints counts, then COUNTS
 *       AGAIN and fails loudly on any survivor. Safe to run twice. Refuses an account not marked QA.
 *   node scripts/qa-account.mjs list
 *       QA accounts that still exist, so a crashed run can be cleaned.
 *   node scripts/qa-account.mjs guests [--delete-sweep]
 *       Guest drafts the sweep leaves (guest binders titled "QA sweep…"), deleted with
 *       --delete-sweep; and, listed only, older guest binders from QA walks (guests whose sessions
 *       carried utm_medium=qa). Those wait for the owner.
 *
 * WHAT MARKS AN ACCOUNT AS QA, both required before anything is deleted:
 *   - the address qa-sweep-<time>-<rand>@qa-sweep.invalid (.invalid can never receive mail, RFC
 *     2606, and it is already in public.test_account_ids(), so every /studio list, funnel,
 *     health signal and the public community totals leave it out);
 *   - app_metadata.qa_sweep = true (only the secret key can write app_metadata).
 *
 * Secrets are read silently from tcgscan.secrets and never printed.
 */
import { readFileSync } from 'node:fs';

const SECRETS = 'C:/Users/Brian/source/repos/tcgscan/tcgscan.secrets';
const ENV = 'C:/Users/Brian/source/repos/tcgscan/michi-maker/.env';
const SITE = 'https://michi-maker.com';
const EMAIL_RE = /^qa-sweep-\d+-[a-z0-9]+@qa-sweep\.invalid$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function loadKV(path) {
  const out = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i > 0) out[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^"|"$/g, '');
  }
  return out;
}
const secrets = loadKV(SECRETS);
const env = loadKV(ENV);
const URL_BASE = env.EXPO_PUBLIC_SUPABASE_URL;
const SERVICE = secrets.APP_SECRET_KEY;
const MGMT = secrets.SUPABASE_ACCESS_TOKEN;
const REF = URL_BASE?.match(/https:\/\/([^.]+)\./)?.[1];
const CONFIG_OK = !!URL_BASE && !!SERVICE && !!MGMT && REF === 'piikwvntldytjejxmcla';

async function admin(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${URL_BASE}${path}`, {
    method,
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { ok: res.ok, status: res.status, json, text };
}
/** SQL as the postgres role, through the management API. */
async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${MGMT}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const t = await res.text();
  if (!res.ok) throw new Error(`sql ${res.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : [];
}
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const MARKED = `u.email ~ '^qa-sweep-[0-9]+-[a-z0-9]+@qa-sweep\\.invalid$' and coalesce((u.raw_app_meta_data->>'qa_sweep')::boolean, false)`;

// ---------------------------------------------------------------------------------------------
async function createOne(args, pair) {
  const email = `qa-sweep-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@qa-sweep.invalid`;
  // No password, confirmed (as an email-code sign-up leaves it), the QA mark in app_metadata.
  const meta = pair ? { qa_sweep: true, qa_pair: pair } : { qa_sweep: true };
  const made = await admin('/auth/v1/admin/users', { method: 'POST', body: { email, email_confirm: true, app_metadata: meta } });
  if (!made.ok || !made.json?.id) {
    console.log(`FAILED: create account (${made.status}). Exit 1.`);
    process.exitCode = 1;
    return null;
  }
  const id = made.json.id;
  // THE REDDIT GUARD. reddit-capi posts a SignUp to Reddit only when its insert into
  // reddit_conversions lands; a row already there means it never posts for this account. The row
  // is invisible to the app and cascades with the account.
  await sql(`insert into public.reddit_conversions (user_id, event_type, status, had_click_id)
             values (${lit(id)}, 'SignUp', 0, false) on conflict do nothing;`);
  // One-time sign-in: a magic-link token hash minted without sending mail, redeemed by the app's
  // own hand-off (#th=, src/data/handoff.ts) on any page.
  const link = await admin('/auth/v1/admin/generate_link', { method: 'POST', body: { type: 'magiclink', email } });
  const hash = link.json?.hashed_token ?? link.json?.properties?.hashed_token;
  if (!link.ok || !hash) {
    console.log(`FAILED: sign-in link (${link.status}). The account ${id} exists; run cleanup --id ${id}. Exit 1.`);
    process.exitCode = 1;
    return null;
  }
  // --masked: for logs and dry runs, the link's shape without its single-use secret.
  const th = args.includes('--masked') ? `${'•'.repeat(8)}(masked)` : encodeURIComponent(hash);
  return { id, link: `${SITE}/?utm_source=qa-sweep&utm_medium=qa#th=${th}` };
}

async function create(args = []) {
  if (!args.includes('--pair')) {
    const a = await createOne(args, null);
    if (a) { console.log(`id   ${a.id}`); console.log(`link ${a.link}`); }
    return;
  }
  const pair = `pair-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const a = await createOne(args, pair);
  if (!a) return;
  const b = await createOne(args, pair);
  if (!b) { console.log(`  (the first account ${a.id} exists; cleanup --id ${a.id} removes it)`); return; }
  console.log(`id   ${a.id}`);
  console.log(`link ${a.link}`);
  console.log(`id   ${b.id}`);
  console.log(`link ${b.link}`);
}

/** Every column that references auth.users(id), found from the catalogue so a new table is never missed. */
async function userRefs() {
  return sql(`select c.conrelid::regclass::text as tbl, a.attname as col
                from pg_constraint c
                join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
               where c.contype = 'f' and c.confrelid = 'auth.users'::regclass
               order by 1, 2;`);
}
/**
 * ROWS THAT OUTLIVE THE ACCOUNT. These point at a user without a cascading foreign key (SET NULL or
 * no FK at all), so `delete from auth.users` would leave them: a report stays open in /studio, a
 * survey answer keeps its text. Deleted by id BEFORE the account (after it, reporter_id is null).
 * Tables are checked for existence, so a table that is not on this project is skipped, not an error.
 */
const SOFT = [
  { tbl: 'public.content_reports', where: (id) => `reporter_id = ${lit(id)} or subject_owner_id = ${lit(id)} or profile_id = ${lit(id)} or binder_id in (select b.id from public.binders b where b.owner_id = ${lit(id)})` },
  { tbl: 'public.feedback_responses', where: (id) => `user_id = ${lit(id)}` },
  { tbl: 'public.scan_feedback', where: (id) => `owner_id = ${lit(id)}` },
  { tbl: 'public.scan_captures', where: (id) => `owner_id = ${lit(id)}` },
  { tbl: 'public.scan_sessions', where: (id) => `owner_id = ${lit(id)}` },
  { tbl: 'public.entry_placement_history', where: (id) => `user_id = ${lit(id)}` },
];
let softPresent = null;
async function softTables() {
  if (softPresent) return softPresent;
  const cols = await sql(`select table_schema || '.' || table_name as tbl, column_name as col from information_schema.columns
                           where (table_schema || '.' || table_name) in (${SOFT.map((t) => lit(t.tbl)).join(',')});`);
  const has = (t, c) => cols.some((r) => r.tbl === t && r.col === c);
  // content_reports.profile_id came later than the table: drop that clause when the column is absent.
  softPresent = SOFT.filter((t) => cols.some((r) => r.tbl === t.tbl)).map((t) =>
    t.tbl === 'public.content_reports' && !has(t.tbl, 'profile_id')
      ? { ...t, where: (id) => t.where(id).replace(` or profile_id = ${lit(id)}`, '') }
      : t);
  return softPresent;
}

async function countsFor(id, refs) {
  const parts = refs.map((r) => `select ${lit(`${r.tbl}.${r.col}`)} as what, count(*)::int as n from ${r.tbl} where ${r.col} = ${lit(id)}`);
  parts.push(`select 'binder_pages' as what, count(*)::int as n from public.binder_pages p join public.binders b on b.id = p.binder_id where b.owner_id = ${lit(id)}`);
  parts.push(`select 'binder_slots' as what, count(*)::int as n from public.binder_slots s join public.binder_pages p on p.id = s.page_id join public.binders b on b.id = p.binder_id where b.owner_id = ${lit(id)}`);
  parts.push(`select 'storage.objects' as what, count(*)::int as n from storage.objects o where o.owner = ${lit(id)} or o.owner_id = ${lit(id)} or o.name like ${lit(`${id}/%`)}`);
  parts.push(`select 'auth.users' as what, count(*)::int as n from auth.users where id = ${lit(id)}`);
  for (const t of await softTables()) parts.push(`select ${lit(`${t.tbl} (no cascade)`)} as what, count(*)::int as n from ${t.tbl} where ${t.where(id)}`);
  const rows = await sql(parts.join('\nunion all\n') + ';');
  return rows.filter((r) => r.n > 0);
}

async function cleanupOne(id, refs) {
  const [u] = await sql(`select u.id, (${MARKED}) as marked from auth.users u where u.id = ${lit(id)};`);
  if (u && !u.marked) {
    console.log(`  REFUSED ${id}: not a QA account (needs the qa-sweep address and app_metadata.qa_sweep). Nothing deleted.`);
    return { refused: true, survivors: 0 };
  }
  const before = await countsFor(id, refs);
  if (!u) {
    // Already gone: say so, and prove nothing of it is left behind.
    console.log(`  ${id}: account already gone; leftovers: ${before.length ? before.map((r) => `${r.what} ${r.n}`).join(', ') : 'none'}`);
    return { refused: false, survivors: before.reduce((n, r) => n + r.n, 0) };
  }
  // Files first, through the storage API (a deleted storage.objects row orphans the file).
  const files = await sql(`select bucket_id, name from storage.objects o
                            where o.owner = ${lit(id)} or o.owner_id = ${lit(id)} or o.name like ${lit(`${id}/%`)};`);
  const byBucket = new Map();
  for (const f of files) byBucket.set(f.bucket_id, [...(byBucket.get(f.bucket_id) ?? []), f.name]);
  for (const [bucket, names] of byBucket) {
    const res = await admin(`/storage/v1/object/${bucket}`, { method: 'DELETE', body: { prefixes: names } });
    if (!res.ok) console.log(`  storage ${bucket}: FAILED ${res.status}`);
  }
  // Rows that would outlive it (SOFT, above), first, while their ids still point at it.
  for (const t of await softTables()) await sql(`delete from ${t.tbl} where ${t.where(id)};`);
  // The account: cascades through every table above (the GoTrue admin delete has failed silently
  // before; scripts/_purge-test-accounts.mjs explains why SQL is used).
  await sql(`delete from auth.users u where u.id = ${lit(id)} and ${MARKED};`);
  const after = await countsFor(id, refs);
  const survivors = after.reduce((n, r) => n + r.n, 0);
  console.log(`  ${id}: deleted ${before.map((r) => `${r.what} ${r.n}`).join(', ') || 'nothing'}`);
  console.log(`  ${id}: left behind ${after.length ? after.map((r) => `${r.what} ${r.n}`).join(', ') : 'nothing'}`);
  return { refused: false, survivors };
}

async function cleanup(args) {
  const i = args.indexOf('--id');
  const j = args.indexOf('--all-older-than');
  let ids = [];
  if (i >= 0) {
    // --id a,b or --id a --id b; a pair partner (same app_metadata.qa_pair) comes along.
    const given = args.flatMap((x, k) => (args[k - 1] === '--id' ? x.split(',') : [])).map((x) => x.trim()).filter(Boolean);
    if (!given.length || !given.every((x) => UUID_RE.test(x))) { console.log('FAILED: --id needs account uuids. Exit 2.'); process.exitCode = 2; return; }
    const partners = await sql(`select distinct p.id from auth.users u join auth.users p
                                  on p.raw_app_meta_data->>'qa_pair' = u.raw_app_meta_data->>'qa_pair'
                                 where u.id in (${given.map(lit).join(',')}) and u.raw_app_meta_data ? 'qa_pair';`);
    ids = [...new Set([...given, ...partners.map((r) => r.id)])];
  } else if (j >= 0) {
    const m = /^(\d+)(m|h|d)$/.exec(args[j + 1] ?? '');
    if (!m) { console.log('FAILED: --all-older-than needs e.g. 30m, 2h or 1d. Exit 2.'); process.exitCode = 2; return; }
    const unit = { m: 'minutes', h: 'hours', d: 'days' }[m[2]];
    ids = (await sql(`select u.id from auth.users u where ${MARKED} and u.created_at < now() - interval '${Number(m[1])} ${unit}' order by u.created_at;`)).map((r) => r.id);
  } else {
    console.log('FAILED: cleanup needs --id <uuid> or --all-older-than <age>. Exit 2.');
    process.exitCode = 2;
    return;
  }
  console.log(`cleanup: ${ids.length} account(s)`);
  const refs = await userRefs();
  let survivors = 0, refused = 0;
  for (const id of ids) {
    const r = await cleanupOne(id, refs);
    survivors += r.survivors;
    if (r.refused) refused += 1;
  }
  if (survivors) { console.log(`FAILED: ${survivors} row(s) or file(s) survived. Exit 1.`); process.exitCode = 1; }
  else if (refused) { console.log(`REFUSED ${refused} non-QA account(s). Exit 3.`); process.exitCode = 3; }
  else console.log('CLEANUP DONE: nothing left behind.');
}

async function list() {
  const rows = await sql(`select u.id, u.created_at, u.last_sign_in_at, u.raw_app_meta_data->>'qa_pair' as pair,
                                 (select count(*)::int from public.binders b where b.owner_id = u.id) as binders
                            from auth.users u where ${MARKED} order by u.created_at;`);
  console.log(`QA accounts still present: ${rows.length}`);
  for (const r of rows) console.log(`  ${r.id}  created ${r.created_at}  last sign-in ${r.last_sign_in_at ?? '-'}  binders ${r.binders}${r.pair ? `  ${r.pair}` : ''}`);
}

async function guests(args) {
  // The sweep's own drafts: guest binders it names "QA sweep…". Anonymous owners only.
  const sweep = await sql(`select b.id, b.owner_id, b.title, b.created_at
                             from public.binders b join auth.users u on u.id = b.owner_id
                            where u.is_anonymous and b.title ilike 'QA sweep%' order by b.created_at;`);
  console.log(`Guest drafts named "QA sweep": ${sweep.length}`);
  for (const r of sweep) console.log(`  ${r.id}  guest ${r.owner_id}  ${r.created_at}  "${r.title}"`);
  if (args.includes('--delete-sweep') && sweep.length) {
    const gone = await sql(`delete from public.binders b using auth.users u
                             where u.id = b.owner_id and u.is_anonymous and b.title ilike 'QA sweep%' returning b.id;`);
    const [left] = await sql(`select count(*)::int as n from public.binders b join auth.users u on u.id = b.owner_id where u.is_anonymous and b.title ilike 'QA sweep%';`);
    console.log(`  deleted ${gone.length}; left ${left.n}`);
    if (left.n) process.exitCode = 1;
  }
  // Older QA walks (listed only, the owner decides): guests whose events carried utm_medium=qa.
  const walks = await sql(`with qa as (
                             select distinct e.user_id from public.analytics_events e
                              where e.ts > now() - interval '30 days' and e.user_id is not null
                                and (e.props->>'utm_medium' = 'qa' or e.props::text like '%utm_medium=qa%'))
                           select b.id, b.owner_id, b.title, b.created_at,
                                  (select count(*)::int from public.binder_pages p where p.binder_id = b.id) as pages
                             from public.binders b join auth.users u on u.id = b.owner_id join qa on qa.user_id = b.owner_id
                            where u.is_anonymous and b.title not ilike 'QA sweep%' order by b.created_at;`);
  console.log(`Older guest binders from QA walks (utm_medium=qa, last 30 days), NOT deleted: ${walks.length}`);
  for (const r of walks) console.log(`  ${r.id}  guest ${r.owner_id}  ${r.created_at}  ${r.pages} page(s)  "${r.title}"`);
}

const [cmd, ...rest] = process.argv.slice(2);
try {
  if (!CONFIG_OK) { console.log('FAILED: missing configuration (app URL, secret key or access token). Exit 2.'); process.exitCode = 2; }
  else if (cmd === 'create') await create(rest);
  else if (cmd === 'cleanup') await cleanup(rest);
  else if (cmd === 'list') await list();
  else if (cmd === 'guests') await guests(rest);
  else { console.log('usage: qa-account.mjs create [--pair] [--masked] | cleanup --id <uuid>[,<uuid>] | cleanup --all-older-than 2h | list | guests [--delete-sweep]'); process.exitCode = 2; }
} catch (e) {
  console.log(`FAILED: ${String(e.message ?? e).slice(0, 200)}. Exit 1.`);
  process.exitCode = 1;
}
