alter function public.approve_join_request(uuid) rename to approve_invited_member_legacy;
alter function public.approve_invited_member_legacy(uuid) set schema app_private;
alter function public.reject_join_request(uuid) rename to reject_invited_member_legacy;
alter function public.reject_invited_member_legacy(uuid) set schema app_private;
alter function public.set_community_member_role(uuid,text) rename to set_invited_member_role_legacy;
alter function public.set_invited_member_role_legacy(uuid,text) set schema app_private;
alter function public.remove_community_member(uuid) rename to remove_invited_member_legacy;
alter function public.remove_invited_member_legacy(uuid) set schema app_private;
alter function public.leave_community(uuid) rename to leave_invited_community_legacy;
alter function public.leave_invited_community_legacy(uuid) set schema app_private;

create function app_private.reconcile_managed_target_member(p_community_id uuid,p_user_id uuid,p_can_create boolean)
returns void language plpgsql security definer set search_path = public
as $$
declare v_member public.community_members;
begin
  if not exists(select 1 from public.communities where id=p_community_id and authority_model='target') then return; end if;
  if exists(select 1 from public.community_memberships where community_id=p_community_id and user_id=p_user_id and role='owner') then return; end if;
  select * into v_member from public.community_members where community_id=p_community_id and user_id=p_user_id and status='active';
  if v_member.id is null then
    delete from public.community_memberships where community_id=p_community_id and user_id=p_user_id and role<>'owner';
    update public.community_responsibilities set revoked_at=now() where community_id=p_community_id and user_id=p_user_id and revoked_at is null;
  elsif v_member.role<>'owner' and (p_can_create or exists(select 1 from public.community_memberships where community_id=p_community_id and user_id=p_user_id)) then
    insert into public.community_memberships(community_id,user_id,role,status)
    values(p_community_id,p_user_id,case when v_member.role='admin' then 'admin' else 'member' end,'active')
    on conflict(community_id,user_id) do update set role=excluded.role,status='active',updated_at=now() where public.community_memberships.role<>'owner';
  end if;
end;
$$;

create function public.approve_join_request(p_member_id uuid)
returns public.community_members language plpgsql security definer set search_path = public
as $$
declare v_member public.community_members; v_community uuid;
begin
  select community_id into v_community from public.community_members where id=p_member_id;
  perform 1 from public.communities where id=v_community for update;
  v_member := app_private.approve_invited_member_legacy(p_member_id);
  perform app_private.reconcile_managed_target_member(v_member.community_id,v_member.user_id,true);
  return v_member;
end;
$$;

create function public.reject_join_request(p_member_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_member public.community_members;
begin
  select * into v_member from public.community_members where id=p_member_id;
  perform 1 from public.communities where id=v_member.community_id for update;
  perform app_private.reject_invited_member_legacy(p_member_id);
  perform app_private.reconcile_managed_target_member(v_member.community_id,v_member.user_id,false);
end;
$$;

create function public.set_community_member_role(p_member_id uuid,p_role text)
returns public.community_members language plpgsql security definer set search_path = public
as $$
declare v_member public.community_members; v_community uuid;
begin
  select community_id into v_community from public.community_members where id=p_member_id;
  perform 1 from public.communities where id=v_community for update;
  v_member := app_private.set_invited_member_role_legacy(p_member_id,p_role);
  perform app_private.reconcile_managed_target_member(v_member.community_id,v_member.user_id,false);
  return v_member;
end;
$$;

create function public.remove_community_member(p_member_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_member public.community_members;
begin
  select * into v_member from public.community_members where id=p_member_id;
  perform 1 from public.communities where id=v_member.community_id for update;
  perform app_private.remove_invited_member_legacy(p_member_id);
  perform app_private.reconcile_managed_target_member(v_member.community_id,v_member.user_id,false);
end;
$$;

create function public.leave_community(target_community_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  perform 1 from public.communities where id=target_community_id for update;
  perform app_private.leave_invited_community_legacy(target_community_id);
  perform app_private.reconcile_managed_target_member(target_community_id,(select auth.uid()),false);
end;
$$;

do $$
declare v_member record;
begin
  for v_member in
    select m.community_id,m.user_id
    from public.community_members m
    join public.communities c on c.id=m.community_id and c.authority_model='target'
    where m.status='active' and m.role<>'owner'
      and exists(
        select 1 from public.players p
        join public.player_account_links a on a.player_id=p.id and a.user_id=m.user_id and a.status='ACTIVE'
        join public.community_players cp on cp.player_id=p.id and cp.community_id=m.community_id and cp.active and cp.status='active' and cp.deleted_at is null
        where p.user_id=m.user_id and p.deleted_at is null
      )
      and not exists(select 1 from public.community_memberships t where t.community_id=m.community_id and t.user_id=m.user_id)
  loop
    perform app_private.reconcile_managed_target_member(v_member.community_id,v_member.user_id,true);
  end loop;
end;
$$;

revoke all on function app_private.approve_invited_member_legacy(uuid),app_private.reject_invited_member_legacy(uuid),app_private.set_invited_member_role_legacy(uuid,text),app_private.remove_invited_member_legacy(uuid),app_private.leave_invited_community_legacy(uuid),app_private.reconcile_managed_target_member(uuid,uuid,boolean) from public,anon,authenticated;
revoke all on function public.approve_join_request(uuid),public.reject_join_request(uuid),public.set_community_member_role(uuid,text),public.remove_community_member(uuid),public.leave_community(uuid) from public,anon;
grant execute on function public.approve_join_request(uuid),public.reject_join_request(uuid),public.set_community_member_role(uuid,text),public.remove_community_member(uuid),public.leave_community(uuid) to authenticated;
