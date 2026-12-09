-- La regla de inserción no puede llamar a has_feature directamente (no es pública): se usa un ayudante propio
create or replace function public.can_track_competitors(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_org_member(p_org) and public.has_feature(p_org, 'competitor_tracking')
$$;
revoke execute on function public.can_track_competitors(uuid) from public, anon;
grant execute on function public.can_track_competitors(uuid) to authenticated;
drop policy tracked_competitors_insert on public.tracked_competitors;
create policy tracked_competitors_insert on public.tracked_competitors for insert to authenticated
  with check (public.can_track_competitors(org_id));
