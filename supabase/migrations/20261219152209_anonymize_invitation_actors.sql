alter table public.athlete_signup_invitations
  alter column issued_by drop not null,
  drop constraint athlete_signup_invitations_issued_by_fkey,
  drop constraint athlete_signup_invitations_consumed_by_fkey,
  drop constraint athlete_signup_invitations_check,
  add constraint athlete_signup_invitations_issued_by_fkey
    foreign key (issued_by) references auth.users(id) on delete set null,
  add constraint athlete_signup_invitations_consumed_by_fkey
    foreign key (consumed_by) references auth.users(id) on delete set null,
  add constraint athlete_signup_invitations_consumption_check
    check (consumed_by is null or consumed_at is not null);
