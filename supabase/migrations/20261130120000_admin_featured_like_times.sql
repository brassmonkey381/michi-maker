-- ADMIN: the like times behind the Featured shelf, so the home page can show admins how long each
-- featured binder has left (owner, 2026-11-30: "a countdown timer on all FEATURED binders").
--
-- Featured (featured_binders) is the top N binders by likes in the last rolling 3 days. It has no
-- end date; a binder leaves when its likes age out or others pass it. The client simulates exactly
-- that from these timestamps (src/data/featuredCountdown.ts): the time it would drop off if no new
-- likes arrived. Same eligibility gates as featured_binders. Admins only: like times are not public.
begin;

create or replace function public.admin_featured_like_times()
returns table (binder_id uuid, liked_at timestamptz[])
language sql
stable
security definer
set search_path = ''
as $$
  select l.binder_id, array_agg(l.created_at order by l.created_at)
    from public.binder_likes l
    join public.binders b on b.id = l.binder_id
    join public.profiles p on p.id = b.owner_id
   where public.is_admin()
     and l.created_at >= now() - interval '3 days'
     and b.is_public
     and b.removed_at is null
     and coalesce(b.hidden_from_feeds, false) = false
     and coalesce(p.is_public, true)
   group by l.binder_id;
$$;
revoke all on function public.admin_featured_like_times() from public;
revoke execute on function public.admin_featured_like_times() from anon;
grant execute on function public.admin_featured_like_times() to authenticated;

commit;

notify pgrst, 'reload schema';
