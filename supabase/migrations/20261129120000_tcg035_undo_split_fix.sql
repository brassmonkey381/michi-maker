-- TCG-035 fix (bug hunt 2026-11-29 #1): "Undo last move" lost cards when a lot was split.
--
-- A BiBo list has one row per COPY, so a lot of 2 with both ticked is split one copy at a time and
-- the commit snapshots the lot once per copy. Undo restores newest first and checks each row's
-- stamp against the LAST stamp the commit wrote; the first restore wrote a new stamp, so every
-- older snapshot of the same lot read as "changed since", was skipped, and the split copies were
-- deleted: a lot of 2 came back as 1, a lot of 3 as 1. Each restore now records its own stamp, the
-- way the 'pos' branch already did. The 'slot' branch gets the same line for the same reason.
-- Only undo_pull_list changes; everything else in 20261119120000_tcg035_pull_lists.sql stands.

create or replace function public.undo_pull_list(p_commit_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_commit    public.pull_list_commits;
  v_now       timestamptz := clock_timestamp();
  v_x         jsonb;
  v_stamps    jsonb := '{}'::jsonb;
  v_prev      public.portfolio_entries;
  v_cur       timestamptz;
  v_restored  integer := 0;
  v_conflicts jsonb := '[]'::jsonb;
  v_ok        boolean;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  select * into v_commit from public.pull_list_commits where id = p_commit_id and user_id = v_uid for update;
  if not found then raise exception 'commit not found'; end if;
  if v_commit.undone_at is not null then raise exception 'already undone'; end if;

  -- The LAST stamp the commit wrote on each row is what "untouched since" means.
  for v_x in select * from jsonb_array_elements(v_commit.snapshot) loop
    if v_x->>'t' in ('stamp', 'pos', 'slot', 'entry_created', 'unit_created') then
      v_stamps := v_stamps || jsonb_build_object((v_x->>'t' = 'slot')::text || ':' || (v_x->>'id'), v_x->'stamp');
    end if;
  end loop;

  -- Newest first, so stack positions go back before the moved card returns into the gap.
  for v_x in select value from jsonb_array_elements(v_commit.snapshot) with ordinality as a(value, n) order by n desc loop
    if v_x->>'t' = 'pos' then
      select updated_at into v_cur from public.portfolio_entries where id = v_x->>'id' and user_id = v_uid for update;
      if found and v_cur = (v_stamps->>('false:' || (v_x->>'id')))::timestamptz then
        update public.portfolio_entries set storage_pos = (v_x->>'storage_pos')::integer,
          updated_at = greatest(v_now, v_cur + interval '1 millisecond') where id = v_x->>'id';
        v_stamps := v_stamps || jsonb_build_object('false:' || (v_x->>'id'), to_jsonb(greatest(v_now, v_cur + interval '1 millisecond')));
        v_restored := v_restored + 1;
      elsif found then
        v_conflicts := v_conflicts || jsonb_build_array(v_x->>'id');
      end if;
    elsif v_x->>'t' = 'slot' then
      select updated_at into v_cur from public.binder_slots where id = (v_x->>'id')::uuid for update;
      if found and v_cur = (v_stamps->>('true:' || (v_x->>'id')))::timestamptz then
        update public.binder_slots set source_entry_id = v_x->>'source_entry_id',
          from_collection = (v_x->>'from_collection')::boolean,
          updated_at = greatest(v_now, v_cur + interval '1 millisecond') where id = (v_x->>'id')::uuid;
        v_stamps := v_stamps || jsonb_build_object('true:' || (v_x->>'id'), to_jsonb(greatest(v_now, v_cur + interval '1 millisecond')));
        v_restored := v_restored + 1;
      elsif found then
        v_conflicts := v_conflicts || jsonb_build_array(v_x->>'id');
      end if;
    elsif v_x->>'t' = 'entry_created' then
      select updated_at into v_cur from public.portfolio_entries where id = v_x->>'id' and user_id = v_uid for update;
      if found and v_cur = (v_stamps->>('false:' || (v_x->>'id')))::timestamptz then
        delete from public.portfolio_entries where id = v_x->>'id';
        v_restored := v_restored + 1;
      elsif found then
        v_conflicts := v_conflicts || jsonb_build_array(v_x->>'id');
      end if;
    elsif v_x->>'t' = 'entry' then
      v_prev := jsonb_populate_record(null::public.portfolio_entries, v_x->'prev');
      select updated_at into v_cur from public.portfolio_entries where id = v_prev.id and user_id = v_uid for update;
      v_ok := found and v_cur = (v_stamps->>('false:' || v_prev.id))::timestamptz;
      if v_ok then
        update public.portfolio_entries set
          collection_id = v_prev.collection_id, quantity = v_prev.quantity,
          storage_id = v_prev.storage_id, storage_page = v_prev.storage_page, storage_pos = v_prev.storage_pos,
          storage_rows = v_prev.storage_rows, storage_cols = v_prev.storage_cols,
          updated_at = greatest(v_now, v_cur + interval '1 millisecond')
        where id = v_prev.id;
        -- THE NEW STAMP IS NOW "UNTOUCHED SINCE" (bug hunt 2026-11-29 #1). A lot split one copy
        -- at a time leaves one 'entry' snapshot per copy; without this, the older ones saw the
        -- stamp this restore just wrote, called it a later edit, and the copies were lost.
        v_stamps := v_stamps || jsonb_build_object('false:' || v_prev.id, to_jsonb(greatest(v_now, v_cur + interval '1 millisecond')));
        v_restored := v_restored + 1;
      elsif found then
        v_conflicts := v_conflicts || jsonb_build_array(v_prev.id);
      end if;
    elsif v_x->>'t' = 'unit_created' then
      -- A unit this commit made goes again only if nothing is in it now.
      if not exists (select 1 from public.portfolio_entries where user_id = v_uid and storage_id = v_x->>'id') then
        delete from public.storage_units where user_id = v_uid and id = v_x->>'id'
          and updated_at = (v_x->>'stamp')::timestamptz;
        if found then
          update public.pull_lists set target_unit_id = null, updated_at = v_now
            where id = v_commit.list_id and michi_binder_id is not null;
        end if;
      end if;
    end if;
  end loop;

  update public.pull_list_items set moved_at = null, moved_entry_id = null, commit_id = null, updated_at = v_now
    where commit_id = p_commit_id;
  update public.pull_lists set status = 'open', updated_at = v_now where id = v_commit.list_id;
  update public.pull_list_commits set undone_at = v_now where id = p_commit_id;
  return jsonb_build_object('restored', v_restored, 'conflicts', v_conflicts);
end;
$$;
