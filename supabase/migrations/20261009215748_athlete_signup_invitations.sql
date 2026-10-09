create table public.athlete_signup_invitations (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id),
  community_id uuid not null references public.communities(id),
  token_hash text not null unique,
  issued_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  consumed_at timestamptz,
  consumed_by uuid references auth.users(id),
  check ((consumed_at is null) = (consumed_by is null))
);
create unique index athlete_signup_invitations_current_player
  on public.athlete_signup_invitations(player_id)
  where revoked_at is null and consumed_at is null;
alter table public.athlete_signup_invitations enable row level security;
revoke all on public.athlete_signup_invitations from public, anon, authenticated;

create function app_private.athlete_signup_eligible(p_community_id uuid, p_player_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.players p
    join public.community_players cp on cp.player_id=p.id
    join public.communities c on c.id=cp.community_id
    where p.id=p_player_id and c.id=p_community_id
      and p.active and p.deleted_at is null and p.user_id is null
      and not p.has_account_identity_history
      and cp.active and cp.status='active' and cp.deleted_at is null
      and not c.archived and c.deleted_at is null
      and not exists (select 1 from public.player_account_links a
        where a.player_id=p.id and a.status='ACTIVE')
  );
$$;
revoke all on function app_private.athlete_signup_eligible(uuid,uuid) from public,anon,authenticated;

create function public.issue_athlete_signup_invite(p_community_id uuid,p_player_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_token text; v_inv public.athlete_signup_invitations; v_now timestamptz;
begin
  if auth.uid() is null or not exists (
    select 1 from public.community_members m where m.community_id=p_community_id
      and m.user_id=auth.uid() and m.status='active' and m.role in ('owner','admin')
  ) then raise exception 'Sem permissão para emitir convite' using errcode='42501'; end if;
  perform 1 from public.players where id=p_player_id for update;
  if not app_private.athlete_signup_eligible(p_community_id,p_player_id) then
    raise exception 'Atleta indisponível' using errcode='23514';
  end if;
  v_now:=clock_timestamp();
  update public.athlete_signup_invitations set revoked_at=v_now
    where player_id=p_player_id and revoked_at is null and consumed_at is null;
  v_token:=encode(gen_random_bytes(32),'hex');
  insert into public.athlete_signup_invitations(player_id,community_id,token_hash,issued_by,created_at,expires_at)
    values(p_player_id,p_community_id,encode(digest(v_token,'sha256'),'hex'),auth.uid(),v_now,v_now+interval '7 days')
    returning * into v_inv;
  return jsonb_build_object('id',v_inv.id,'token',v_token,'expires_at',v_inv.expires_at);
end;
$$;
revoke all on function public.issue_athlete_signup_invite(uuid,uuid) from public,anon;
grant execute on function public.issue_athlete_signup_invite(uuid,uuid) to authenticated;

create function public.revoke_athlete_signup_invite(p_invitation_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_inv public.athlete_signup_invitations;
begin
  select * into v_inv from public.athlete_signup_invitations where id=p_invitation_id;
  if auth.uid() is null or not exists (
    select 1 from public.community_members m where m.community_id=v_inv.community_id
      and m.user_id=auth.uid() and m.status='active' and m.role in ('owner','admin')
  ) then raise exception 'Sem permissão para revogar convite' using errcode='42501'; end if;
  perform 1 from public.players where id=v_inv.player_id for update;
  update public.athlete_signup_invitations set revoked_at=coalesce(revoked_at,clock_timestamp())
    where id=p_invitation_id and consumed_at is null;
end;
$$;
revoke all on function public.revoke_athlete_signup_invite(uuid) from public,anon;
grant execute on function public.revoke_athlete_signup_invite(uuid) to authenticated;

create function public.preview_athlete_signup_invite(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare v_inv public.athlete_signup_invitations; v_status text;
begin
  select * into v_inv from public.athlete_signup_invitations
    where token_hash=encode(digest(p_token,'sha256'),'hex');
  if not found then return jsonb_build_object('status','invalid'); end if;
  if v_inv.consumed_by=auth.uid() then v_status:='consumedByMe';
  elsif v_inv.consumed_at is null and v_inv.revoked_at is null
    and v_inv.expires_at>statement_timestamp()
    and app_private.athlete_signup_eligible(v_inv.community_id,v_inv.player_id) then v_status:='valid';
  else return jsonb_build_object('status','invalid'); end if;
  return (select jsonb_build_object('status',v_status,'id',v_inv.id,'player_name',p.name,
    'community_id',c.id,'community_route_id',coalesce(c.local_id,c.id::text),
    'community_name',c.name,'expires_at',v_inv.expires_at)
    from public.players p join public.communities c on c.id=v_inv.community_id where p.id=v_inv.player_id);
end;
$$;
revoke all on function public.preview_athlete_signup_invite(text) from public;
grant execute on function public.preview_athlete_signup_invite(text) to anon,authenticated;

drop trigger if exists trg_generate_player_claim_code on public.players;
revoke all on public.player_claim_codes from public,anon,authenticated;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  v_name text:=coalesce(new.raw_user_meta_data->>'name',split_part(new.email,'@',1));
  v_username text:=public.normalize_account_username(new.raw_user_meta_data->>'username');
  v_inv public.athlete_signup_invitations;
  v_player_id uuid;
begin
  insert into public.profiles(id,name,email,role) values(new.id,v_name,new.email,'user')
    on conflict(id) do nothing;
  if new.raw_user_meta_data ? 'athlete_invite_token' then
    select * into v_inv from public.athlete_signup_invitations
      where token_hash=encode(digest(new.raw_user_meta_data->>'athlete_invite_token','sha256'),'hex');
    if found then
      perform 1 from public.players where id=v_inv.player_id for update;
      select * into v_inv from public.athlete_signup_invitations where id=v_inv.id for update;
    end if;
    if v_inv.id is null or v_inv.revoked_at is not null or v_inv.consumed_at is not null
      or v_inv.expires_at<=clock_timestamp()
      or not app_private.athlete_signup_eligible(v_inv.community_id,v_inv.player_id) then
      raise exception 'Convite de atleta inválido' using errcode='23514';
    end if;
    v_player_id:=v_inv.player_id;
    perform set_config('app.allow_user_link_promotion','on',true);
    update public.players set user_id=new.id,owner_id=new.id,has_account_identity_history=true,updated_at=now()
      where id=v_player_id;
    update public.athlete_signup_invitations set consumed_by=new.id,consumed_at=clock_timestamp()
      where id=v_inv.id;
  else
    insert into public.players(owner_id,user_id,name,username,has_account_identity_history)
      values(new.id,new.id,v_name,null,true)
      on conflict(user_id) where user_id is not null do nothing;
  end if;
  if public.is_valid_account_username(v_username) then
    begin
      update public.players set username=v_username,updated_at=now()
        where user_id=new.id and deleted_at is null and username is null;
    exception when unique_violation then null;
    end;
  end if;
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public,anon,authenticated;
