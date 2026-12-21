alter table public.championship_teams
  add column if not exists captain_player_id uuid references public.players(id) on delete set null,
  add column if not exists court_positions jsonb not null default '{}'::jsonb;

create index if not exists championship_teams_captain_player_id_idx
  on public.championship_teams (captain_player_id);

alter table public.championship_rounds
  add constraint championship_rounds_championship_id_id_key
  unique (championship_id, id);

create table public.championship_requests (
  id uuid primary key default gen_random_uuid(),
  championship_id uuid not null references public.championships(id) on delete cascade,
  kind text not null check (kind in ('reschedule_round', 'rename_team')),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'approved', 'rejected')),
  requested_by_user_id uuid references auth.users(id) on delete set null,
  requested_by_player_id uuid references public.players(id) on delete set null,
  requested_by_team_id uuid not null references public.championship_teams(id) on delete cascade,
  round_id uuid references public.championship_rounds(id) on delete cascade,
  proposed_date timestamptz,
  proposed_team_name text,
  accepted_by_user_id uuid references auth.users(id) on delete set null,
  accepted_by_captain_id uuid references public.players(id) on delete set null,
  approved_by_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint championship_requests_payload_check check (
    (kind = 'reschedule_round' and round_id is not null and proposed_date is not null)
    or (kind = 'rename_team' and nullif(btrim(proposed_team_name), '') is not null)
  ),
  constraint championship_requests_team_scope_fkey
    foreign key (championship_id, requested_by_team_id)
    references public.championship_teams(championship_id, id) on delete cascade,
  constraint championship_requests_round_scope_fkey
    foreign key (championship_id, round_id)
    references public.championship_rounds(championship_id, id) on delete cascade
);

create index if not exists championship_requests_championship_id_idx
  on public.championship_requests (championship_id);

create index if not exists championship_requests_requested_by_team_id_idx
  on public.championship_requests (requested_by_team_id);

create index if not exists championship_requests_round_id_idx
  on public.championship_requests (round_id);

alter table public.championship_requests enable row level security;

revoke all on table public.championship_requests from public, anon, authenticated;
grant select on table public.championship_requests to authenticated;

drop policy if exists "Active target members can read championships" on public.championships;
create policy "Active target members can read championships"
  on public.championships
  for select to authenticated
  using (public.current_user_is_active_community_member(community_id));

drop policy if exists "Active target members can read championship teams" on public.championship_teams;
create policy "Active target members can read championship teams"
  on public.championship_teams
  for select to authenticated
  using (
    exists (
      select 1
        from public.championships c
       where c.id = championship_teams.championship_id
         and public.current_user_is_active_community_member(c.community_id)
    )
  );

drop policy if exists "Active target members can read championship rounds" on public.championship_rounds;
create policy "Active target members can read championship rounds"
  on public.championship_rounds
  for select to authenticated
  using (
    exists (
      select 1
        from public.championships c
       where c.id = championship_rounds.championship_id
         and public.current_user_is_active_community_member(c.community_id)
    )
  );

drop policy if exists "Community members can read championship requests" on public.championship_requests;
create policy "Community members can read championship requests"
  on public.championship_requests
  for select to authenticated
  using (
    exists (
      select 1
        from public.championships c
       where c.id = championship_requests.championship_id
         and (
           public.current_user_is_active_community_member(c.community_id)
           or public.current_user_has_community_role(c.community_id)
         )
    )
  );

create or replace function public.set_championship_team_court_positions(
  p_team_id uuid,
  p_court_positions jsonb
)
returns public.championship_teams
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_team public.championship_teams;
  v_community_id uuid;
  v_is_active_member boolean;
  v_is_captain boolean;
  v_is_authorized boolean;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select t.* into v_team
    from public.championship_teams t
   where t.id = p_team_id
     and t.deleted_at is null
   for update;

  if not found then
    raise exception 'Championship team not found' using errcode = 'P0002';
  end if;

  select c.community_id into v_community_id
    from public.championships c
   where c.id = v_team.championship_id
     and c.deleted_at is null;

  if v_community_id is null then
    raise exception 'Championship not found' using errcode = 'P0002';
  end if;

  v_is_active_member := public.current_user_is_active_community_member(v_community_id)
    or public.current_user_has_community_role(v_community_id);

  v_is_captain := v_is_active_member
    and v_team.captain_player_id is not null
    and public.player_is_linked_to_current_user(v_team.captain_player_id);

  v_is_authorized := v_is_captain
    or public.current_user_has_community_role(v_community_id, array['owner', 'admin'])
    or public.current_user_has_community_capability(v_community_id, 'community.members.manage')
    or public.current_user_has_community_capability(v_community_id, 'session.manage');

  if not v_is_authorized then
    raise exception 'Not authorized to update court positions for this team'
      using errcode = '42501';
  end if;

  if pg_catalog.jsonb_typeof(coalesce(p_court_positions, '{}'::jsonb)) <> 'object' then
    raise exception 'court_positions must be a JSON object' using errcode = '22023';
  end if;

  update public.championship_teams
     set court_positions = coalesce(p_court_positions, '{}'::jsonb),
         updated_at = pg_catalog.now()
   where id = p_team_id
   returning * into v_team;

  return v_team;
end;
$$;

revoke all on function public.set_championship_team_court_positions(uuid, jsonb) from public, anon;
grant execute on function public.set_championship_team_court_positions(uuid, jsonb) to authenticated;

create or replace function public.link_championship_round_to_session(
  p_round_id uuid,
  p_session_id uuid
)
returns public.championship_rounds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_round public.championship_rounds;
  v_community_id uuid;
  v_session_community_id uuid;
  v_is_authorized boolean;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select r.* into v_round
    from public.championship_rounds r
   where r.id = p_round_id
     and r.deleted_at is null
   for update;

  if not found then
    raise exception 'Championship round not found' using errcode = 'P0002';
  end if;

  select c.community_id into v_community_id
    from public.championships c
   where c.id = v_round.championship_id
     and c.deleted_at is null;

  if v_community_id is null then
    raise exception 'Championship not found' using errcode = 'P0002';
  end if;

  v_is_authorized := public.current_user_has_community_role(v_community_id, array['owner', 'admin'])
    or public.current_user_has_community_capability(v_community_id, 'community.members.manage')
    or public.current_user_has_community_capability(v_community_id, 'session.manage');

  if not v_is_authorized then
    raise exception 'Not authorized to link this championship round' using errcode = '42501';
  end if;

  if p_session_id is null then
    raise exception 'Session is required' using errcode = '23514';
  end if;

  select s.community_id into v_session_community_id
    from public.sessions s
   where s.id = p_session_id
     and s.deleted_at is null;

  if not found then
    raise exception 'Session not found' using errcode = 'P0002';
  end if;

  if v_session_community_id is distinct from v_community_id then
    raise exception 'Session must belong to the championship community' using errcode = '23514';
  end if;

  update public.championship_rounds
     set session_id = p_session_id,
         updated_at = pg_catalog.now()
   where id = p_round_id
   returning * into v_round;

  return v_round;
end;
$$;

revoke all on function public.link_championship_round_to_session(uuid, uuid) from public, anon;
grant execute on function public.link_championship_round_to_session(uuid, uuid) to authenticated;

create or replace function public.reschedule_championship_round(
  p_round_id uuid,
  p_scheduled_date timestamptz
)
returns public.championship_rounds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_round public.championship_rounds;
  v_community_id uuid;
  v_is_authorized boolean;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select r.* into v_round
    from public.championship_rounds r
   where r.id = p_round_id
     and r.deleted_at is null
   for update;

  if not found then
    raise exception 'Championship round not found' using errcode = 'P0002';
  end if;

  select c.community_id into v_community_id
    from public.championships c
   where c.id = v_round.championship_id
     and c.deleted_at is null;

  if v_community_id is null then
    raise exception 'Championship not found' using errcode = 'P0002';
  end if;

  v_is_authorized := public.current_user_has_community_role(v_community_id, array['owner', 'admin'])
    or public.current_user_has_community_capability(v_community_id, 'community.members.manage')
    or public.current_user_has_community_capability(v_community_id, 'session.manage');

  if not v_is_authorized then
    raise exception 'Not authorized to reschedule this championship round' using errcode = '42501';
  end if;

  if p_scheduled_date is null then
    raise exception 'scheduled_date is required' using errcode = '22023';
  end if;

  if v_round.session_id is not null then
    raise exception 'Cannot reschedule a round already linked to a session' using errcode = '22023';
  end if;

  update public.championship_rounds
     set scheduled_date = p_scheduled_date,
         updated_at = pg_catalog.now()
   where id = p_round_id
   returning * into v_round;

  return v_round;
end;
$$;

revoke all on function public.reschedule_championship_round(uuid, timestamptz) from public, anon;
grant execute on function public.reschedule_championship_round(uuid, timestamptz) to authenticated;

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

    if p_requested_by_team_id not in (v_round.team_a_id, v_round.team_b_id) then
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

create or replace function public.respond_championship_request(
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
  v_opponent_team_id uuid;
  v_opponent_captain_id uuid;
  v_requesting_captain_id uuid;
  v_is_admin boolean;
  v_is_active_member boolean;
  v_is_opponent_captain boolean := false;
  v_is_self_captain boolean := false;
  v_accepted_by_captain_id uuid := null;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_action is null or p_action not in ('accept', 'reject') then
    raise exception 'Invalid request response action' using errcode = '22023';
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

  v_is_admin := public.current_user_has_community_role(v_community_id, array['owner', 'admin'])
    or public.current_user_has_community_capability(v_community_id, 'community.members.manage');

  if v_request.kind = 'reschedule_round' then
    select r.* into v_round
      from public.championship_rounds r
     where r.id = v_request.round_id
       and r.championship_id = v_request.championship_id
       and r.deleted_at is null;

    if not found then
      raise exception 'Championship round not found' using errcode = 'P0002';
    end if;

    v_opponent_team_id := case
      when v_round.team_a_id = v_request.requested_by_team_id then v_round.team_b_id
      when v_round.team_b_id = v_request.requested_by_team_id then v_round.team_a_id
      else null
    end;

    select t.captain_player_id into v_opponent_captain_id
      from public.championship_teams t
     where t.id = v_opponent_team_id
       and t.championship_id = v_request.championship_id;

    select t.captain_player_id into v_requesting_captain_id
      from public.championship_teams t
     where t.id = v_request.requested_by_team_id
       and t.championship_id = v_request.championship_id;

    v_is_active_member := public.current_user_is_active_community_member(v_community_id)
      or public.current_user_has_community_role(v_community_id);

    v_is_opponent_captain := v_is_active_member
      and v_opponent_captain_id is not null
      and public.player_is_linked_to_current_user(v_opponent_captain_id);

    v_is_self_captain := v_requesting_captain_id is not null
      and public.player_is_linked_to_current_user(v_requesting_captain_id);

    if not v_is_admin and not (v_is_opponent_captain and not v_is_self_captain) then
      raise exception 'Not authorized to respond to this reschedule request'
        using errcode = '42501';
    end if;

    if p_action = 'accept' and v_is_opponent_captain and not v_is_self_captain then
      v_accepted_by_captain_id := v_opponent_captain_id;
    end if;
  else
    if not v_is_admin then
      raise exception 'Only owner or admin can respond to rename_team requests'
        using errcode = '42501';
    end if;
  end if;

  if v_request.status <> 'pending' then
    raise exception 'Championship request is no longer pending' using errcode = '22023';
  end if;

  update public.championship_requests
     set status = case when p_action = 'accept' then 'accepted' else 'rejected' end,
         accepted_by_user_id = v_uid,
         accepted_by_captain_id = v_accepted_by_captain_id,
         updated_at = pg_catalog.now()
   where id = p_request_id
   returning * into v_request;

  return v_request;
end;
$$;

revoke all on function public.respond_championship_request(uuid, text) from public, anon;
grant execute on function public.respond_championship_request(uuid, text) to authenticated;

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

do $$
declare
  v_table text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    return;
  end if;

  foreach v_table in array array[
    'championships',
    'championship_teams',
    'championship_rounds',
    'championship_requests'
  ]
  loop
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end;
$$;
