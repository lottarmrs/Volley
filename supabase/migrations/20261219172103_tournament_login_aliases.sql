create schema if not exists app_private;
revoke all on schema app_private from public, anon, authenticated;

create table app_private.tournament_login_aliases (
  alias text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  constraint tournament_login_aliases_normalized_check check (
    alias = public.normalize_account_username(alias)
    and public.is_valid_account_username(alias)
  )
);

create index tournament_login_aliases_user_id_idx
  on app_private.tournament_login_aliases (user_id);

alter table app_private.tournament_login_aliases enable row level security;
revoke all on table app_private.tournament_login_aliases from public, anon, authenticated;

create or replace function public.resolve_tournament_login_email(p_alias text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.email
    from app_private.tournament_login_aliases a
    join auth.users u on u.id = a.user_id
   where a.alias = public.normalize_account_username(p_alias)
     and a.revoked_at is null
     and (a.expires_at is null or a.expires_at > pg_catalog.statement_timestamp())
     and u.email is not null
   limit 1;
$$;

revoke all on function public.resolve_tournament_login_email(text)
  from public, anon, authenticated;
grant execute on function public.resolve_tournament_login_email(text)
  to service_role;
