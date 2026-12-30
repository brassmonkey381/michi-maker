#!/usr/bin/env node
/**
 * QA ACCOUNTS FOR THE DAILY PHONE SWEEP (TRI-021, owner 2026-12-30: "I would actually like new,
 * synthetic accounts created and then cleaned up in the same session. this is the best way to walk
 * through the FTUE realistically").
 *
 *   node scripts/qa-account.mjs create [--pair] [--established] [--masked]
 *       --established makes it look like a returning Free user (see seedEstablished below for exactly
 *       what): about 75 days old, username set, walkthrough and tips done, the private recipe already
 *       applied, three binders copied from the house account the way Duplicate copies, a collection,
 *       want and trade lists, and puzzle history. Cleanup is unchanged (it all cascades).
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

/**
 * A RETURNING FREE USER, built the way the app builds one. Everything is the app's own shape:
 *  - account and profile backdated 75 days (after the 2026-09-20 tier cutover, so it reads as
 *    today's Free plan, not the legacy one); last sign-in 3 days ago;
 *  - username qa_sweep_xxxxxx; "Public profile" off; "Product email" off; the sharing prompt
 *    answered "Not now" 2 days ago (rights not attested, so new binders start private);
 *  - preferences as a returning user's: the first-pocket walkthrough retired, every editor tip
 *    closed, the returned-binder notice seen;
 *  - three binders copied from the house account's public binders exactly as Duplicate copies
 *    (src/data/binderTypes.ts cloneBinder: fresh ids, private, no copies allowed, no scan or
 *    collection links), every page with its mats, sleeves, backgrounds and art pockets:
 *      1. the largest, trimmed to this account's page cap (a full Free binder),
 *      2. the one with the most art pockets and mats,
 *      3. a small one, flagged cap_exempt and titled "… (from your first visit)": the re-homed guest
 *         binder 33 real accounts have, which is how a Free account holds a third binder;
 *  - a collection ("My collection", col-/lot- ids as the CSV import mints them) holding the cards
 *    in those binders, three of them marked for trade, and eight cards on the want list;
 *  - the last six daily puzzles seen, two of them dismissed (no answers faked).
 * Not faked: analytics history, likes or upvotes from anyone, uploaded art of its own (art pockets
 * point at the house account's files), real scans, purchases, referrals, device-only settings.
 */
async function seedEstablished(id) {
  const uname = `qa_sweep_${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}`;
  await sql(`do $seed$
declare
  uid uuid := ${lit(id)};
  born timestamptz := now() - interval '75 days';
  house uuid;
  page_cap int := 9;
  picks uuid[];
  src uuid; nb uuid; np uuid; pg record; k int := 0;
  bcols text; pcols text; scols text;
  col text := 'col-' || gen_random_uuid();
  iso text := 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';
begin
  if not exists (select 1 from auth.users where id = uid and raw_app_meta_data->>'qa_sweep' = 'true') then
    raise exception 'not a QA-sweep account';
  end if;
  update auth.users set created_at = born, last_sign_in_at = now() - interval '3 days' where id = uid;
  update public.profiles set
    username = ${lit(uname)}, is_public = false, marketing_consent = false,
    rights_prompt_at = now() - interval '2 days', rights_attested_at = null,
    daily_puzzle_prompt_at = now() - interval '9 days', pro_trial_offer_due = false, created_at = born,
    preferences = coalesce(preferences, '{}'::jsonb) || jsonb_build_object(
      'firstPocketWalkthrough', jsonb_build_object('v', 1, 'opens', 7, 'retiredAt', to_char((born + interval '2 days') at time zone 'UTC', iso)),
      'tipsSeen', jsonb_build_object('ids', jsonb_build_array('move', 'page-bar', 'pocket-bar', 'shortcuts', 'swap-tip')),
      'returnedBinderNotice', jsonb_build_object('at', to_char((born + interval '1 day') at time zone 'UTC', iso), 'how', 'open'))
   where id = uid;

  select id into house from public.profiles where lower(username) = 'michimaker';
  if house is null then select id into house from public.profiles where lower(username) = 'fakemichi'; end if;
  if house is null then raise exception 'no house account to copy binders from'; end if;
  begin page_cap := coalesce(public.michi_page_cap(uid), 9); exception when others then page_cap := 9; end;

  with c as (
    select b.id,
           (select count(*) from public.binder_pages p where p.binder_id = b.id) as pages,
           (select count(*) from public.binder_slots s join public.binder_pages p on p.id = s.page_id where p.binder_id = b.id and (s.slot_type = 'artwork' or s.image_url is not null))
         + (select count(*) from public.binder_pages p where p.binder_id = b.id and p.mat is not null) as art
      from public.binders b where b.owner_id = house and b.is_public and b.removed_at is null)
  select array[big.id, art.id, small.id] into picks
    from (select id from c order by pages desc limit 1) big,
    lateral (select id from c where id <> big.id order by art desc, pages limit 1) art,
    lateral (select id from c where id not in (big.id, art.id) and pages > 0 order by pages, art desc limit 1) small;
  if picks is null or cardinality(array_remove(picks, null)) < 3 then raise exception 'the house account has fewer than 3 public binders'; end if;

  select string_agg(quote_ident(column_name), ', ') into bcols from information_schema.columns
   where table_schema = 'public' and table_name = 'binders' and is_generated = 'NEVER'
     and column_name not in ('id', 'owner_id', 'created_at', 'updated_at', 'is_public', 'allow_copies', 'share_page_ids',
                             'share_key', 'removed_at', 'cap_exempt', 'hidden_from_feeds', 'made_public_at', 'is_demo');
  select string_agg(quote_ident(column_name), ', ') into pcols from information_schema.columns
   where table_schema = 'public' and table_name = 'binder_pages' and is_generated = 'NEVER'
     and column_name not in ('id', 'binder_id', 'created_at', 'updated_at', 'moderation_hold');
  select string_agg(quote_ident(column_name), ', ') into scols from information_schema.columns
   where table_schema = 'public' and table_name = 'binder_slots' and is_generated = 'NEVER'
     and column_name not in ('id', 'binder_id', 'page_id', 'created_at', 'updated_at', 'source_entry_id', 'from_collection');

  -- The re-homed one first (outside the cap), then the two counted ones.
  foreach src in array array[picks[3], picks[1], picks[2]] loop
    k := k + 1;
    nb := gen_random_uuid();
    execute format('insert into public.binders (id, owner_id, created_at, updated_at, is_public, allow_copies, cap_exempt, %s)
                    select $1, $2, $3, $4, false, false, $5, %s from public.binders where id = $6', bcols, bcols)
      using nb, uid, born + make_interval(days => (array[0, 3, 30])[k]), now() - make_interval(days => (array[74, 2, 6])[k]), k = 1, src;
    if k = 1 then update public.binders set title = left(title, 80) || ' (from your first visit)' where id = nb; end if;
    for pg in select id from public.binder_pages where binder_id = src order by position limit page_cap loop
      np := gen_random_uuid();
      execute format('insert into public.binder_pages (id, binder_id, %s) select $1, $2, %s from public.binder_pages where id = $3', pcols, pcols)
        using np, nb, pg.id;
      -- A pocket on a page has no binder_id; only a tray card has one (binder_slots_page_or_tray).
      execute format('insert into public.binder_slots (page_id, %s) select $1, %s from public.binder_slots where page_id = $2', scols, scols)
        using np, pg.id;
    end loop;
    execute format('insert into public.binder_slots (binder_id, page_id, %s) select $1, null, %s from public.binder_slots where binder_id = $2 and page_id is null', scols, scols)
      using nb, src;
  end loop;

  insert into public.collections (id, user_id, name, is_active, created_at, updated_at)
    values (col, uid, 'My collection', true, born + interval '1 day', now() - interval '4 days');
  insert into public.portfolio_entries (id, collection_id, user_id, card_id, variant, condition, quantity, added_at, updated_at)
    select 'lot-' || gen_random_uuid(), col, uid, x.card_id, 'Normal', 'NM', 1,
           born + make_interval(days => x.n::int), born + make_interval(days => x.n::int)
      from (select card_id, row_number() over (order by card_id) as n
              from (select distinct s.card_id from public.binder_slots s left join public.binder_pages p on p.id = s.page_id
                     join public.binders b on b.id = coalesce(s.binder_id, p.binder_id)
                     where b.owner_id = uid and s.card_id is not null) d limit 24) x;
  insert into public.entry_trades (user_id, entry_id, quantity)
    select uid, e.id, 1 from public.portfolio_entries e where e.user_id = uid order by e.added_at desc limit 3;
  insert into public.card_wants (user_id, card_id, quantity)
    select uid, w.card_id, 1 from (select distinct s.card_id from public.binder_slots s left join public.binder_pages p on p.id = s.page_id
                                    join public.binders b on b.id = coalesce(s.binder_id, p.binder_id)
                                    where b.owner_id = house and s.card_id is not null
                                      and s.card_id not in (select card_id from public.portfolio_entries where user_id = uid)
                                    order by s.card_id desc limit 8) w;

  insert into public.puzzle_plays (user_id, puzzle_id, seen_at, guess, answered_at)
    select uid, d.id, d.publish_on + time '19:00', case when d.n <= 2 then '{}'::text[] end,
           case when d.n <= 2 then d.publish_on + time '19:01' end
      from (select id, publish_on, row_number() over (order by publish_on desc) as n
              from public.daily_puzzles where publish_on < current_date order by publish_on desc limit 6) d;
end
$seed$;`);
  const [r] = await sql(`select p.username,
      (select json_agg(json_build_object('title', b.title, 'pages', (select count(*) from public.binder_pages x where x.binder_id = b.id),
              'pockets', (select count(*) from public.binder_slots x left join public.binder_pages y on y.id = x.page_id where coalesce(x.binder_id, y.binder_id) = b.id), 'outside_cap', b.cap_exempt) order by b.created_at)
         from public.binders b where b.owner_id = p.id) as binders,
      (select count(*) from public.portfolio_entries e where e.user_id = p.id)::int as collection,
      (select count(*) from public.entry_trades t where t.user_id = p.id)::int as trades,
      (select count(*) from public.card_wants w where w.user_id = p.id)::int as wants,
      (select count(*) from public.puzzle_plays q where q.user_id = p.id)::int as puzzles
    from public.profiles p where p.id = ${lit(id)};`);
  console.log(`  established @${r.username}: collection ${r.collection}, trades ${r.trades}, wants ${r.wants}, puzzles seen ${r.puzzles}`);
  for (const b of r.binders ?? []) console.log(`    binder "${b.title}": ${b.pages} pages, ${b.pockets} pockets${b.outside_cap ? ', outside the Free cap' : ''}`);
}

async function established(args, acct) {
  if (!args.includes('--established')) return true;
  try { await seedEstablished(acct.id); return true; } catch (e) {
    console.log(`FAILED: seeding a returning user (${String(e.message).slice(0, 300)}). Removing the account(s) this call made:`);
    await cleanup(['--id', acct.id]); // a pair partner comes along (same qa_pair)
    process.exitCode = 1;
    return false;
  }
}

async function create(args = []) {
  if (!args.includes('--pair')) {
    const a = await createOne(args, null);
    if (a && !(await established(args, a))) return;
    if (a) { console.log(`id   ${a.id}`); console.log(`link ${a.link}`); }
    return;
  }
  const pair = `pair-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const a = await createOne(args, pair);
  if (!a) return;
  const b = await createOne(args, pair);
  if (!b) { console.log(`  (the first account ${a.id} exists; cleanup --id ${a.id} removes it)`); return; }
  if (!(await established(args, a)) || !(await established(args, b))) return;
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
  else { console.log('usage: qa-account.mjs create [--pair] [--established] [--masked] | cleanup --id <uuid>[,<uuid>] | cleanup --all-older-than 2h | list | guests [--delete-sweep]'); process.exitCode = 2; }
} catch (e) {
  console.log(`FAILED: ${String(e.message ?? e).slice(0, 200)}. Exit 1.`);
  process.exitCode = 1;
}
