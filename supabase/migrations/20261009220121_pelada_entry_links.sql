create function app_private.entry_preview(p_community_id uuid,p_session_id uuid,p_personal boolean default false)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare c public.communities; s public.sessions; v_status text; v_reason text; v_list text;
begin
  select * into c from public.communities where id=p_community_id and deleted_at is null and not archived;
  if not found then return null; end if;
  if p_session_id is not null then
    select * into s from public.sessions where id=p_session_id and community_id=c.id and deleted_at is null;
    if not found then return null; end if;
    select status into v_list from public.registration_windows where session_id=s.id;
  end if;
  select status into v_status from public.community_members where community_id=c.id and user_id=auth.uid();
  if (v_status is not null and v_status not in ('active','pending')) or exists (
    select 1 from public.community_players cp join public.players p on p.id=cp.player_id
    where cp.community_id=c.id and p.user_id=auth.uid() and cp.status='banned'
  ) then v_reason:='blocked';
  elsif v_status is distinct from 'active' then
    if not p_personal and nullif(c.join_code,'') is null then v_reason:='disabled';
    elsif s.lifecycle_status='COMPLETED' or s.status in ('completed','finished') then v_reason:='finished';
    elsif s.lifecycle_status='CANCELLED' or s.status='cancelled' then v_reason:='cancelled'; end if;
  end if;
  return jsonb_build_object('community_id',c.id,'community_route_id',coalesce(c.local_id,c.id::text),
    'community_name',c.name,'session_id',s.id,'session_name',s.name,'planned_start_at',s.planned_start_at,
    'location',s.location,'list_status',v_list,'my_status',v_status,
    'can_request',v_status is null and v_reason is null,'unavailable_reason',v_reason);
end;
$$;
revoke all on function app_private.entry_preview(uuid,uuid,boolean) from public,anon,authenticated;

create function public.preview_pelada_entry(p_community_ref text,p_session_id uuid)
returns jsonb language sql stable security definer set search_path=public as $$
  select app_private.entry_preview(s.community_id,s.id,false) from public.sessions s
    join public.communities c on c.id=s.community_id
    where s.id=p_session_id and (c.id::text=p_community_ref or c.local_id=p_community_ref)
      and s.deleted_at is null limit 1;
$$;
create function public.preview_community_entry(p_code text,p_session_id uuid default null)
returns jsonb language sql stable security definer set search_path=public as $$
  select app_private.entry_preview(c.id,p_session_id,false) from public.communities c
    where c.join_code=upper(trim(p_code)) and c.deleted_at is null limit 1;
$$;
create function public.preview_athlete_invite_entry(p_invitation_id uuid)
returns jsonb language sql stable security definer set search_path=public as $$
  select app_private.entry_preview(i.community_id,null,true) from public.athlete_signup_invitations i
    where i.id=p_invitation_id and i.consumed_by=auth.uid() and i.consumed_at is not null;
$$;
revoke all on function public.preview_pelada_entry(text,uuid) from public;
revoke all on function public.preview_community_entry(text,uuid) from public;
revoke all on function public.preview_athlete_invite_entry(uuid) from public;
grant execute on function public.preview_pelada_entry(text,uuid) to anon,authenticated;
grant execute on function public.preview_community_entry(text,uuid) to anon,authenticated;
grant execute on function public.preview_athlete_invite_entry(uuid) to anon,authenticated;

create function app_private.request_invited_membership(p_community_id uuid)
returns public.community_members language plpgsql security definer set search_path=public as $$
declare v_row public.community_members; v_uid uuid:=auth.uid();
begin
  if v_uid is null then raise exception 'Não autenticado' using errcode='42501'; end if;
  perform 1 from public.communities where id=p_community_id and deleted_at is null and not archived for update;
  if not found then raise exception 'Comunidade indisponível' using errcode='42501'; end if;
  if exists (select 1 from public.community_players cp join public.players p on p.id=cp.player_id
    where cp.community_id=p_community_id and p.user_id=v_uid and cp.status='banned') then
    raise exception 'Entrada bloqueada. Fale com quem administra a comunidade.' using errcode='42501';
  end if;
  select * into v_row from public.community_members where community_id=p_community_id and user_id=v_uid for update;
  if found then
    if v_row.status in ('active','pending') then return v_row; end if;
    raise exception 'Entrada bloqueada. Fale com quem administra a comunidade.' using errcode='42501';
  end if;
  insert into public.community_members(community_id,user_id,role,status)
    values(p_community_id,v_uid,'member','pending') returning * into v_row;
  return v_row;
end;
$$;
revoke all on function app_private.request_invited_membership(uuid) from public,anon,authenticated;

create function public.request_pelada_entry(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_community uuid; v_preview jsonb; v_row public.community_members;
begin
  select community_id into v_community from public.sessions where id=p_session_id and deleted_at is null for share;
  perform 1 from public.communities where id=v_community for update;
  v_preview:=app_private.entry_preview(v_community,p_session_id,false);
  if v_preview is null or v_preview->>'unavailable_reason' is not null then
    raise exception 'Entrada indisponível para esta pelada' using errcode='42501';
  end if;
  v_row:=app_private.request_invited_membership(v_community);
  return jsonb_build_object('member_id',v_row.id,'community_id',v_row.community_id,'status',v_row.status);
end;
$$;
create function public.request_athlete_invite_entry(p_invitation_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_community uuid; v_row public.community_members;
begin
  select community_id into v_community from public.athlete_signup_invitations
    where id=p_invitation_id and consumed_by=auth.uid() and consumed_at is not null;
  if not found then raise exception 'Convite indisponível' using errcode='42501'; end if;
  v_row:=app_private.request_invited_membership(v_community);
  return jsonb_build_object('member_id',v_row.id,'community_id',v_row.community_id,'status',v_row.status);
end;
$$;
create or replace function public.request_to_join_community(p_code text)
returns public.community_members language plpgsql security definer set search_path=public as $$
declare v_community uuid;
begin
  select id into v_community from public.communities where join_code=upper(trim(p_code))
    and deleted_at is null and not archived for update;
  if not found then raise exception 'Código de convite inválido' using errcode='42501'; end if;
  return app_private.request_invited_membership(v_community);
end;
$$;
revoke all on function public.request_pelada_entry(uuid) from public,anon;
revoke all on function public.request_athlete_invite_entry(uuid) from public,anon;
revoke all on function public.request_to_join_community(text) from public,anon;
grant execute on function public.request_pelada_entry(uuid) to authenticated;
grant execute on function public.request_athlete_invite_entry(uuid) to authenticated;
grant execute on function public.request_to_join_community(text) to authenticated;

create or replace function public.generate_join_code(target_community_id uuid)
returns text language plpgsql security definer set search_path=public as $$
declare v_code text; v_flag text:=coalesce(current_setting('app.community_semantic_write',true),'off');
begin
  if auth.uid() is null or not public.current_user_has_community_role(target_community_id,array['owner','admin']) then
    raise exception 'Apenas dono/admin podem gerenciar o código de convite' using errcode='42501';
  end if;
  perform 1 from public.communities where id=target_community_id and deleted_at is null and not archived for update;
  if not found then raise exception 'Comunidade indisponível' using errcode='42501'; end if;
  loop
    v_code:=upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
    exit when not exists(select 1 from public.communities where join_code=v_code);
  end loop;
  perform set_config('app.community_semantic_write','on',true);
  update public.communities set join_code=v_code,updated_at=now() where id=target_community_id;
  perform set_config('app.community_semantic_write',v_flag,true);
  return v_code;
end;
$$;
create or replace function public.disable_join_code(target_community_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare v_flag text:=coalesce(current_setting('app.community_semantic_write',true),'off');
begin
  if auth.uid() is null or not public.current_user_has_community_role(target_community_id,array['owner','admin']) then
    raise exception 'Apenas dono/admin podem gerenciar o código de convite' using errcode='42501';
  end if;
  perform set_config('app.community_semantic_write','on',true);
  update public.communities set join_code=null,updated_at=now() where id=target_community_id;
  perform set_config('app.community_semantic_write',v_flag,true);
end;
$$;
revoke all on function public.generate_join_code(uuid) from public,anon;
revoke all on function public.disable_join_code(uuid) from public,anon;
grant execute on function public.generate_join_code(uuid) to authenticated;
grant execute on function public.disable_join_code(uuid) to authenticated;
