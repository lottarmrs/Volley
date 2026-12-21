drop policy if exists "Active target members can read community presence" on public.community_presence;
create policy "Active target members can read community presence"
  on public.community_presence
  for select to authenticated
  using (public.current_user_is_active_community_member(community_id));

drop policy if exists "Active target members can read whatsapp templates" on public.whatsapp_list_templates;
create policy "Active target members can read whatsapp templates"
  on public.whatsapp_list_templates
  for select to authenticated
  using (public.current_user_is_active_community_member(community_id));

drop policy if exists "Active target members can read whatsapp drafts" on public.whatsapp_list_drafts;
create policy "Active target members can read whatsapp drafts"
  on public.whatsapp_list_drafts
  for select to authenticated
  using (public.current_user_is_active_community_member(community_id));

drop policy if exists "Target organizers and admins can insert community presence" on public.community_presence;
create policy "Target organizers and admins can insert community presence"
  on public.community_presence
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and (
      public.current_user_has_community_capability(community_id, 'session.manage')
      or public.current_user_has_community_capability(community_id, 'community.members.manage')
    )
  );

drop policy if exists "Target organizers and admins can update community presence" on public.community_presence;
create policy "Target organizers and admins can update community presence"
  on public.community_presence
  for update to authenticated
  using (
    owner_id = (select auth.uid())
    and (
      public.current_user_has_community_capability(community_id, 'session.manage')
      or public.current_user_has_community_capability(community_id, 'community.members.manage')
    )
  )
  with check (
    owner_id = (select auth.uid())
    and (
      public.current_user_has_community_capability(community_id, 'session.manage')
      or public.current_user_has_community_capability(community_id, 'community.members.manage')
    )
  );

drop policy if exists "Target organizers and admins can delete community presence" on public.community_presence;
create policy "Target organizers and admins can delete community presence"
  on public.community_presence
  for delete to authenticated
  using (
    owner_id = (select auth.uid())
    and (
      public.current_user_has_community_capability(community_id, 'session.manage')
      or public.current_user_has_community_capability(community_id, 'community.members.manage')
    )
  );

drop policy if exists "Target organizers and admins can insert whatsapp templates" on public.whatsapp_list_templates;
create policy "Target organizers and admins can insert whatsapp templates"
  on public.whatsapp_list_templates
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and (
      public.current_user_has_community_capability(community_id, 'session.manage')
      or public.current_user_has_community_capability(community_id, 'community.members.manage')
    )
  );

drop policy if exists "Target organizers and admins can update whatsapp templates" on public.whatsapp_list_templates;
create policy "Target organizers and admins can update whatsapp templates"
  on public.whatsapp_list_templates
  for update to authenticated
  using (
    owner_id = (select auth.uid())
    and (
      public.current_user_has_community_capability(community_id, 'session.manage')
      or public.current_user_has_community_capability(community_id, 'community.members.manage')
    )
  )
  with check (
    owner_id = (select auth.uid())
    and (
      public.current_user_has_community_capability(community_id, 'session.manage')
      or public.current_user_has_community_capability(community_id, 'community.members.manage')
    )
  );

drop policy if exists "Target organizers and admins can delete whatsapp templates" on public.whatsapp_list_templates;
create policy "Target organizers and admins can delete whatsapp templates"
  on public.whatsapp_list_templates
  for delete to authenticated
  using (
    owner_id = (select auth.uid())
    and (
      public.current_user_has_community_capability(community_id, 'session.manage')
      or public.current_user_has_community_capability(community_id, 'community.members.manage')
    )
  );

drop policy if exists "Target organizers and admins can insert whatsapp drafts" on public.whatsapp_list_drafts;
create policy "Target organizers and admins can insert whatsapp drafts"
  on public.whatsapp_list_drafts
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and (
      public.current_user_has_community_capability(community_id, 'session.manage')
      or public.current_user_has_community_capability(community_id, 'community.members.manage')
    )
  );

drop policy if exists "Target organizers and admins can update whatsapp drafts" on public.whatsapp_list_drafts;
create policy "Target organizers and admins can update whatsapp drafts"
  on public.whatsapp_list_drafts
  for update to authenticated
  using (
    owner_id = (select auth.uid())
    and (
      public.current_user_has_community_capability(community_id, 'session.manage')
      or public.current_user_has_community_capability(community_id, 'community.members.manage')
    )
  )
  with check (
    owner_id = (select auth.uid())
    and (
      public.current_user_has_community_capability(community_id, 'session.manage')
      or public.current_user_has_community_capability(community_id, 'community.members.manage')
    )
  );

drop policy if exists "Target organizers and admins can delete whatsapp drafts" on public.whatsapp_list_drafts;
create policy "Target organizers and admins can delete whatsapp drafts"
  on public.whatsapp_list_drafts
  for delete to authenticated
  using (
    owner_id = (select auth.uid())
    and (
      public.current_user_has_community_capability(community_id, 'session.manage')
      or public.current_user_has_community_capability(community_id, 'community.members.manage')
    )
  );

do $$
declare
  v_table text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    return;
  end if;

  foreach v_table in array array[
    'community_presence',
    'whatsapp_list_templates',
    'whatsapp_list_drafts'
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
