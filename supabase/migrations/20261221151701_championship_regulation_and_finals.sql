alter table public.championships
  add column if not exists regulation jsonb not null default '{}'::jsonb;

alter table public.championships
  drop constraint if exists championships_regulation_object_check;

alter table public.championships
  add constraint championships_regulation_object_check
  check (pg_catalog.jsonb_typeof(regulation) = 'object');

alter table public.championship_rounds
  add column if not exists stage text not null default 'group'
    check (stage in ('group', 'reserve', 'third_place', 'final')),
  add column if not exists slot_index smallint not null default 1
    check (slot_index >= 1),
  add column if not exists seed_a smallint
    check (seed_a is null or seed_a >= 1),
  add column if not exists seed_b smallint
    check (seed_b is null or seed_b >= 1),
  add column if not exists label text;

alter table public.championship_rounds
  alter column team_a_id drop not null,
  alter column team_b_id drop not null;

alter table public.championship_rounds
  drop constraint if exists championship_rounds_distinct_teams_check;

alter table public.championship_rounds
  drop constraint if exists championship_rounds_stage_teams_check;

alter table public.championship_rounds
  add constraint championship_rounds_stage_teams_check
  check (
    (stage = 'group' and team_a_id is not null and team_b_id is not null and team_a_id <> team_b_id)
    or (stage in ('third_place', 'final')
        and seed_a is not null and seed_b is not null and seed_a <> seed_b
        and ((team_a_id is null and team_b_id is null)
             or (team_a_id is not null and team_b_id is not null and team_a_id <> team_b_id)))
    or (stage = 'reserve'
        and ((team_a_id is null and team_b_id is null)
             or (team_a_id is not null and team_b_id is not null and team_a_id <> team_b_id)))
  );

create or replace function public.set_championship_playoff_teams(
  p_championship_id uuid,
  p_assignments jsonb
)
returns setof public.championship_rounds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_community_id uuid;
  v_is_authorized boolean;
  v_item jsonb;
  v_round_id uuid;
  v_team_a_id uuid;
  v_team_b_id uuid;
  v_round public.championship_rounds;
  v_valid_team_count integer;
  v_updated_ids uuid[] := array[]::uuid[];
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select c.community_id into v_community_id
    from public.championships c
   where c.id = p_championship_id
     and c.deleted_at is null;

  if v_community_id is null then
    raise exception 'Championship not found' using errcode = 'P0002';
  end if;

  v_is_authorized := public.current_user_has_community_role(v_community_id, array['owner', 'admin'])
    or public.current_user_has_community_capability(v_community_id, 'community.members.manage')
    or public.current_user_has_community_capability(v_community_id, 'session.manage');

  if not v_is_authorized then
    raise exception 'Not authorized to set playoff teams for this championship'
      using errcode = '42501';
  end if;

  if p_assignments is null
     or pg_catalog.jsonb_typeof(p_assignments) <> 'array'
     or pg_catalog.jsonb_array_length(p_assignments) = 0 then
    raise exception 'p_assignments must be a non-empty JSON array' using errcode = '22023';
  end if;

  for v_item in
    select elem.value
      from pg_catalog.jsonb_array_elements(p_assignments) as elem(value)
     order by elem.value ->> 'roundId'
  loop
    if pg_catalog.jsonb_typeof(v_item) <> 'object'
       or pg_catalog.jsonb_typeof(v_item -> 'roundId') is distinct from 'string'
       or pg_catalog.jsonb_typeof(v_item -> 'teamAId') is distinct from 'string'
       or pg_catalog.jsonb_typeof(v_item -> 'teamBId') is distinct from 'string' then
      raise exception 'Each assignment must be an object with roundId, teamAId and teamBId'
        using errcode = '22023';
    end if;

    begin
      v_round_id := (v_item ->> 'roundId')::uuid;
      v_team_a_id := (v_item ->> 'teamAId')::uuid;
      v_team_b_id := (v_item ->> 'teamBId')::uuid;
    exception
      when invalid_text_representation then
        raise exception 'Each assignment must contain valid UUIDs for roundId, teamAId and teamBId'
          using errcode = '22023';
    end;

    if v_team_a_id = v_team_b_id then
      raise exception 'Playoff teams must be distinct' using errcode = '22023';
    end if;

    select r.* into v_round
      from public.championship_rounds r
     where r.id = v_round_id
       and r.championship_id = p_championship_id
       and r.deleted_at is null
     for update;

    if not found or v_round.stage not in ('third_place', 'final') then
      raise exception 'Playoff round not found for this championship' using errcode = '22023';
    end if;

    if v_round.session_id is not null then
      raise exception 'Cannot update teams of a playoff round already linked to a session'
        using errcode = '22023';
    end if;

    select pg_catalog.count(*)::integer into v_valid_team_count
      from (
        select t.id
          from public.championship_teams t
         where t.championship_id = p_championship_id
           and t.deleted_at is null
           and t.id in (v_team_a_id, v_team_b_id)
         order by t.id
         for share
      ) valid_teams;

    if v_valid_team_count <> 2 then
      raise exception 'Playoff teams must belong to this championship and be active'
        using errcode = '22023';
    end if;

    update public.championship_rounds
       set team_a_id = v_team_a_id,
           team_b_id = v_team_b_id,
           updated_at = pg_catalog.now()
     where id = v_round.id;

    v_updated_ids := pg_catalog.array_append(v_updated_ids, v_round.id);
  end loop;

  return query
    select r.*
      from public.championship_rounds r
     where r.championship_id = p_championship_id
       and r.deleted_at is null
       and r.id = any(v_updated_ids)
     order by r.round, r.slot_index;
end;
$$;

revoke all on function public.set_championship_playoff_teams(uuid, jsonb) from public, anon;
grant execute on function public.set_championship_playoff_teams(uuid, jsonb) to authenticated;

create or replace function public.decide_championship_request(
  p_request_id uuid,
  p_action text
)
returns public.championship_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_request public.championship_requests;
  v_community_id uuid;
  v_round public.championship_rounds;
  v_is_authorized boolean;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_action is null or p_action not in ('approve', 'reject') then
    raise exception 'Invalid request decision action' using errcode = '22023';
  end if;

  select req.* into v_request
    from public.championship_requests req
   where req.id = p_request_id
   for update;

  if not found then
    raise exception 'Championship request not found' using errcode = 'P0002';
  end if;

  select c.community_id into v_community_id
    from public.championships c
   where c.id = v_request.championship_id
     and c.deleted_at is null;

  if v_community_id is null then
    raise exception 'Championship not found' using errcode = 'P0002';
  end if;

  v_is_authorized := public.current_user_has_community_role(v_community_id, array['owner', 'admin'])
    or public.current_user_has_community_capability(v_community_id, 'community.members.manage')
    or public.current_user_has_community_capability(v_community_id, 'session.manage');

  if not v_is_authorized then
    raise exception 'Not authorized to decide this championship request' using errcode = '42501';
  end if;

  if v_request.status not in ('pending', 'accepted') then
    raise exception 'Championship request has already been decided' using errcode = '22023';
  end if;

  if p_action = 'approve' then
    if v_request.kind = 'reschedule_round' then
      select r.* into v_round
        from public.championship_rounds r
       where r.id = v_request.round_id
         and r.championship_id = v_request.championship_id
         and r.deleted_at is null
       for update;

      if not found then
        raise exception 'Championship round not found' using errcode = 'P0002';
      end if;

      if v_round.session_id is not null then
        raise exception 'Cannot approve reschedule for a round already linked to a session'
          using errcode = '22023';
      end if;

      update public.championship_rounds
         set scheduled_date = v_request.proposed_date,
             updated_at = pg_catalog.now()
       where id = v_round.id;

      update public.championship_rounds
         set skipped = true,
             updated_at = pg_catalog.now()
       where championship_id = v_request.championship_id
         and id <> v_round.id
         and stage = 'reserve'
         and deleted_at is null
         and skipped = false
         and session_id is null
         and scheduled_date = v_request.proposed_date;
    elsif v_request.kind = 'rename_team' then
      perform 1
        from public.championship_teams t
       where t.id = v_request.requested_by_team_id
         and t.championship_id = v_request.championship_id
         and t.deleted_at is null
       for update;

      if not found then
        raise exception 'Championship team not found' using errcode = 'P0002';
      end if;

      update public.championship_teams
         set name = pg_catalog.btrim(v_request.proposed_team_name),
             updated_at = pg_catalog.now()
       where id = v_request.requested_by_team_id;
    end if;
  end if;

  update public.championship_requests
     set status = case when p_action = 'approve' then 'approved' else 'rejected' end,
         approved_by_user_id = v_uid,
         updated_at = pg_catalog.now()
   where id = p_request_id
   returning * into v_request;

  return v_request;
end;
$$;

revoke all on function public.decide_championship_request(uuid, text) from public, anon;
grant execute on function public.decide_championship_request(uuid, text) to authenticated;

create or replace function public.create_championship_request(
  p_championship_id uuid,
  p_kind text,
  p_requested_by_team_id uuid,
  p_round_id uuid default null,
  p_proposed_date timestamptz default null,
  p_proposed_team_name text default null
)
returns public.championship_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_community_id uuid;
  v_team public.championship_teams;
  v_round public.championship_rounds;
  v_is_admin boolean;
  v_is_active_member boolean;
  v_is_captain boolean;
  v_requested_by_player_id uuid;
  v_round_id uuid;
  v_proposed_date timestamptz;
  v_proposed_team_name text;
  v_request public.championship_requests;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select c.community_id into v_community_id
    from public.championships c
   where c.id = p_championship_id
     and c.deleted_at is null;

  if v_community_id is null then
    raise exception 'Championship not found' using errcode = 'P0002';
  end if;

  select t.* into v_team
    from public.championship_teams t
   where t.id = p_requested_by_team_id
     and t.deleted_at is null;

  if not found then
    raise exception 'Championship team not found' using errcode = 'P0002';
  end if;

  v_is_admin := public.current_user_has_community_role(v_community_id, array['owner', 'admin'])
    or public.current_user_has_community_capability(v_community_id, 'community.members.manage');

  v_is_active_member := public.current_user_is_active_community_member(v_community_id)
    or public.current_user_has_community_role(v_community_id);

  v_is_captain := v_is_active_member
    and v_team.championship_id = p_championship_id
    and v_team.captain_player_id is not null
    and public.player_is_linked_to_current_user(v_team.captain_player_id);

  if not (v_is_admin or v_is_captain) then
    raise exception 'Not authorized to create a request for this team' using errcode = '42501';
  end if;

  if v_team.championship_id is distinct from p_championship_id then
    raise exception 'Team does not belong to this championship' using errcode = '22023';
  end if;

  if p_kind = 'reschedule_round' then
    if p_round_id is null or p_proposed_date is null then
      raise exception 'round_id and proposed_date are required for reschedule_round'
        using errcode = '22023';
    end if;

    select r.* into v_round
      from public.championship_rounds r
     where r.id = p_round_id
       and r.deleted_at is null
     for share;

    if not found then
      raise exception 'Championship round not found' using errcode = 'P0002';
    end if;

    if v_round.championship_id is distinct from p_championship_id then
      raise exception 'Round does not belong to this championship' using errcode = '22023';
    end if;

    if v_round.team_a_id is null
       or v_round.team_b_id is null
       or p_requested_by_team_id not in (v_round.team_a_id, v_round.team_b_id) then
      raise exception 'Team does not participate in this round' using errcode = '22023';
    end if;

    if v_round.session_id is not null then
      raise exception 'Cannot request reschedule for a round already linked to a session'
        using errcode = '22023';
    end if;

    v_round_id := p_round_id;
    v_proposed_date := p_proposed_date;
    v_proposed_team_name := null;
  elsif p_kind = 'rename_team' then
    v_proposed_team_name := nullif(pg_catalog.btrim(p_proposed_team_name), '');
    if v_proposed_team_name is null then
      raise exception 'proposed_team_name is required for rename_team' using errcode = '22023';
    end if;

    v_round_id := null;
    v_proposed_date := null;
  else
    raise exception 'Invalid championship request kind' using errcode = '22023';
  end if;

  if v_is_captain then
    v_requested_by_player_id := v_team.captain_player_id;
  else
    v_requested_by_player_id := coalesce(
      public.current_user_active_player_id(),
      (
        select p.id
          from public.players p
         where p.user_id = v_uid
           and p.deleted_at is null
         limit 1
      )
    );
  end if;

  insert into public.championship_requests (
    championship_id,
    kind,
    status,
    requested_by_user_id,
    requested_by_player_id,
    requested_by_team_id,
    round_id,
    proposed_date,
    proposed_team_name
  ) values (
    p_championship_id,
    p_kind,
    'pending',
    v_uid,
    v_requested_by_player_id,
    p_requested_by_team_id,
    v_round_id,
    v_proposed_date,
    v_proposed_team_name
  )
  returning * into v_request;

  return v_request;
end;
$$;

revoke all on function public.create_championship_request(uuid, text, uuid, uuid, timestamptz, text)
  from public, anon;
grant execute on function public.create_championship_request(uuid, text, uuid, uuid, timestamptz, text)
  to authenticated;
