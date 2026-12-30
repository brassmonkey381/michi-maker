-- TRI-021 (Brian, 2026-12-30): a QA-sweep account (scripts/qa-account.mjs) may use every feature,
-- including going public so a second QA account can like it, without any real user seeing it.
--   1. binders owned by a QA-sweep account are always hidden_from_feeds (trigger + one backfill),
--      which keeps them out of Discover, search, Featured, the contest feeds and People browsing;
--   2. search_profiles never finds a QA-sweep account by name;
--   3. feature_vote_counts leaves QA-sweep votes out of the public tally.
-- NARROW ON PURPOSE: this keys on the QA-sweep marks only (app_metadata.qa_sweep = true, or an
-- @qa-sweep.invalid address), NOT on test_account_ids(). That set also holds admins, our own domains
-- and the house personas, whose public binders (78 of them on 2026-12-30) must stay in the feeds.
-- Functions 2 and 3 are the live definitions of 2026-12-30 (state/tri021/live-defs.sql) plus one
-- clause each. The likes policy ignores hidden_from_feeds, so QA-to-QA likes still work.

create or replace function public.is_qa_sweep_account(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
    select 1 from auth.users qa
     where qa.id = p_user
       and (coalesce(qa.raw_app_meta_data->>'qa_sweep', '') = 'true' or lower(qa.email) like '%@qa-sweep.invalid')
  );
$function$;
revoke all on function public.is_qa_sweep_account(uuid) from public, anon, authenticated;
comment on function public.is_qa_sweep_account(uuid) is
  'TRI-021: true only for accounts made by scripts/qa-account.mjs (app_metadata.qa_sweep or @qa-sweep.invalid). Not test_account_ids().';

create or replace function public.binders_qa_sweep_hidden()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if public.is_qa_sweep_account(new.owner_id) then
    new.hidden_from_feeds := true;
  end if;
  return new;
end;
$function$;
revoke all on function public.binders_qa_sweep_hidden() from public, anon, authenticated;

-- Only these two columns can make the flag false again, so an update of anything else need not look.
drop trigger if exists binders_qa_sweep_hidden on public.binders;
create trigger binders_qa_sweep_hidden
  before insert or update of owner_id, hidden_from_feeds on public.binders
  for each row execute function public.binders_qa_sweep_hidden();

-- Binders a QA account already owns (normally none: cleanup leaves none behind).
update public.binders set hidden_from_feeds = true
 where not hidden_from_feeds and public.is_qa_sweep_account(owner_id);

CREATE OR REPLACE FUNCTION public.search_profiles(p_query text DEFAULT ''::text, p_limit integer DEFAULT 30, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, username text, avatar_url text, upvotes bigint, binder_votes bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with raw as (
    select nullif(btrim(coalesce(p_query, '')), '') as q
  ),
  term as (
    -- Backslash first, or it would escape the escapes added after it.
    select q, replace(replace(replace(q, '\', '\'), '%', '\%'), '_', '\_') as pat
    from raw
  ),
  upvote as (
    select u.profile_id, count(*) as n
    from public.profile_upvotes u
    group by u.profile_id
  ),
  visible_binder as (
    select b.owner_id, count(*) as n, max(b.made_public_at) as last_published
    from public.binders b
    where b.is_public and b.removed_at is null
      and coalesce(b.hidden_from_feeds, false) = false
    group by b.owner_id
  ),
  binder_vote as (
    select b.owner_id, count(*) as n
    from public.binder_likes l
    join public.binders b on b.id = l.binder_id
    where b.is_public and b.removed_at is null
      and coalesce(b.hidden_from_feeds, false) = false
    group by b.owner_id
  )
  select pr.id, pr.username, pr.avatar_url,
         coalesce(uv.n, 0) as upvotes,
         coalesce(bv.n, 0) as binder_votes
  from public.profiles pr
  cross join term t
  left join upvote uv         on uv.profile_id = pr.id
  left join visible_binder vb on vb.owner_id   = pr.id
  left join binder_vote bv    on bv.owner_id   = pr.id
  where coalesce(pr.is_public, true)
    and coalesce(pr.username, '') <> ''
    and (t.q is null or pr.username ilike '%' || t.pat || '%' escape '\')
    -- TRI-021: QA-sweep accounts are never found or listed (marks only; see is_qa_sweep_account).
    and not exists (select 1 from auth.users qa where qa.id = pr.id
                      and (coalesce(qa.raw_app_meta_data->>'qa_sweep', '') = 'true' or lower(qa.email) like '%@qa-sweep.invalid'))
    -- Browsing qualifies on having something to look at; searching deliberately does not.
    and (t.q is not null or coalesce(vb.n, 0) > 0)
  order by
    case
      when t.q is null                        then 0
      when lower(pr.username) = lower(t.q)    then 0
      when pr.username ilike t.pat || '%' escape '\' then 1
      else 2
    end,
    coalesce(uv.n, 0) desc,
    coalesce(bv.n, 0) desc,
    vb.last_published desc nulls last,
    lower(pr.username) asc
  limit  greatest(coalesce(p_limit, 30), 0)
  offset greatest(coalesce(p_offset, 0), 0);
$function$;

CREATE OR REPLACE FUNCTION public.feature_vote_counts(p_app text)
 RETURNS TABLE(feature text, votes bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select v.feature, count(*)::bigint
  from public.feature_votes v
  where v.app = p_app
    -- TRI-021: a QA-sweep account's vote never moves the public tally.
    and not exists (select 1 from auth.users qa where qa.id = v.user_id
                      and (coalesce(qa.raw_app_meta_data->>'qa_sweep', '') = 'true' or lower(qa.email) like '%@qa-sweep.invalid'))
  group by v.feature;
$function$;
