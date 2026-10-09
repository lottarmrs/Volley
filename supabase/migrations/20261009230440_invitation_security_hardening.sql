do $$
declare v_function record; v_definition text; v_crypto_schema text;
begin
  select n.nspname into strict v_crypto_schema from pg_extension e
    join pg_namespace n on n.oid=e.extnamespace where e.extname='pgcrypto';
  for v_function in
    select p.oid,n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) arguments
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','app_private') and p.proname in (
      'issue_athlete_signup_invite','revoke_athlete_signup_invite','preview_athlete_signup_invite',
      'preview_pelada_entry','preview_community_entry','preview_athlete_invite_entry',
      'request_pelada_entry','request_athlete_invite_entry','request_to_join_community',
      'generate_join_code','disable_join_code','handle_new_user','approve_join_request',
      'reject_join_request','remove_community_member','leave_community','set_community_member_role',
      'athlete_signup_eligible','entry_preview','request_invited_membership','reconcile_managed_target_member'
    )
  loop
    v_definition:=pg_get_functiondef(v_function.oid);
    v_definition:=replace(v_definition,'digest(',format('%I.digest(',v_crypto_schema));
    v_definition:=replace(v_definition,'gen_random_bytes(',format('%I.gen_random_bytes(',v_crypto_schema));
    execute v_definition;
    execute format('alter function %I.%I(%s) set search_path = %L',v_function.nspname,v_function.proname,v_function.arguments,'');
  end loop;
end;
$$;

create schema if not exists invitation_preview;
revoke all on schema invitation_preview from public,anon,authenticated;

do $$
declare v_function record; v_definition text;
begin
  for v_function in
    select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in (
      'preview_athlete_signup_invite','preview_pelada_entry','preview_community_entry','preview_athlete_invite_entry'
    )
  loop
    v_definition:=replace(pg_get_functiondef(v_function.oid),
      format('FUNCTION public.%I(',v_function.proname),format('FUNCTION invitation_preview.%I(',v_function.proname));
    execute v_definition;
  end loop;
end;
$$;

create or replace function public.preview_athlete_signup_invite(p_token text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select invitation_preview.preview_athlete_signup_invite(p_token);
$$;
create or replace function public.preview_pelada_entry(p_community_ref text,p_session_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select invitation_preview.preview_pelada_entry(p_community_ref,p_session_id);
$$;
create or replace function public.preview_community_entry(p_code text,p_session_id uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select invitation_preview.preview_community_entry(p_code,p_session_id);
$$;
create or replace function public.preview_athlete_invite_entry(p_invitation_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select invitation_preview.preview_athlete_invite_entry(p_invitation_id);
$$;

revoke all on all functions in schema invitation_preview from public,anon,authenticated;
grant usage on schema invitation_preview to anon,authenticated;
grant execute on function invitation_preview.preview_athlete_signup_invite(text),invitation_preview.preview_pelada_entry(text,uuid),invitation_preview.preview_community_entry(text,uuid),invitation_preview.preview_athlete_invite_entry(uuid) to anon,authenticated;
revoke all on function public.preview_athlete_signup_invite(text),public.preview_pelada_entry(text,uuid),public.preview_community_entry(text,uuid),public.preview_athlete_invite_entry(uuid) from public;
grant execute on function public.preview_athlete_signup_invite(text),public.preview_pelada_entry(text,uuid),public.preview_community_entry(text,uuid),public.preview_athlete_invite_entry(uuid) to anon,authenticated;
