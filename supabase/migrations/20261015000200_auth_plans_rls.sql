-- ============================================================================
-- MPWatcher · Planes, alta de usuarios, entitlements y RLS
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Planes (los precios son referenciales; se ajustan sin tocar código)
-- limits: -1 = ilimitado
-- ---------------------------------------------------------------------------
insert into public.plans (code, name, price_clp, sort_order, features, limits) values
  ('free', 'Gratis', 0, 0,
   '{"realtime_alerts": false, "deep_pdf_analysis": false, "advanced_filters": false,
     "analytics": false, "whatsapp": false, "api_access": false}',
   '{"profiles": 1, "keywords": 5, "matches_per_month": 30, "history_days": 30, "seats": 1}'),
  ('pro', 'Pro', 14990, 1,
   '{"realtime_alerts": true, "deep_pdf_analysis": true, "advanced_filters": true,
     "analytics": true, "whatsapp": true, "api_access": false}',
   '{"profiles": 5, "keywords": 50, "matches_per_month": -1, "history_days": 1825, "seats": 1}'),
  ('team', 'Equipo', 39990, 2,
   '{"realtime_alerts": true, "deep_pdf_analysis": true, "advanced_filters": true,
     "analytics": true, "whatsapp": true, "api_access": true}',
   '{"profiles": 20, "keywords": 200, "matches_per_month": -1, "history_days": 1825, "seats": 5}')
on conflict (code) do update
  set name = excluded.name, price_clp = excluded.price_clp, features = excluded.features,
      limits = excluded.limits, sort_order = excluded.sort_order;

-- ---------------------------------------------------------------------------
-- Helpers de autorización (security definer para evitar recursión en RLS)
-- ---------------------------------------------------------------------------
create or replace function public.is_org_member(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m where m.org_id = p_org and m.user_id = auth.uid()
  );
$$;

create or replace function public.is_org_admin(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid() and m.role in ('owner', 'admin')
  );
$$;

-- Plan efectivo de la organización (cae a 'free' si la suscripción no está vigente)
create or replace function public.org_plan_code(p_org uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((
    select s.plan_code from public.subscriptions s
    where s.org_id = p_org
      and (s.status = 'active'
           or (s.status = 'trialing' and coalesce(s.trial_ends_at, now()) >= now())
           or (s.status = 'past_due' and coalesce(s.current_period_end, now()) + interval '3 days' >= now()))
  ), 'free');
$$;

create or replace function public.has_feature(p_org uuid, p_feature text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((p.features ->> p_feature)::boolean, false)
  from public.plans p where p.code = public.org_plan_code(p_org);
$$;

create or replace function public.org_limit(p_org uuid, p_key text)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((p.limits ->> p_key)::integer, 0)
  from public.plans p where p.code = public.org_plan_code(p_org);
$$;

-- ---------------------------------------------------------------------------
-- Alta automática: perfil + organización + membresía owner + plan gratis
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'));

  insert into public.organizations (razon_social, created_by)
  values (new.raw_user_meta_data ->> 'company_name', new.id)
  returning id into v_org;

  insert into public.memberships (org_id, user_id, role) values (v_org, new.id, 'owner');
  insert into public.subscriptions (org_id, plan_code, status) values (v_org, 'free', 'active');
  insert into public.notification_prefs (user_id) values (new.id);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Reprovisiona usuarios que ya existían antes de esta migración
do $$
declare
  u record;
  v_org uuid;
begin
  for u in select * from auth.users au
           where not exists (select 1 from public.profiles p where p.id = au.id) loop
    insert into public.profiles (id, full_name)
    values (u.id, coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'));
    insert into public.organizations (razon_social, created_by)
    values (u.raw_user_meta_data ->> 'company_name', u.id) returning id into v_org;
    insert into public.memberships (org_id, user_id, role) values (v_org, u.id, 'owner');
    insert into public.subscriptions (org_id, plan_code, status) values (v_org, 'free', 'active');
    insert into public.notification_prefs (user_id) values (u.id) on conflict do nothing;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Cuotas del plan en perfiles de búsqueda
-- ---------------------------------------------------------------------------
create or replace function public.enforce_profile_limits()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_max_profiles int := public.org_limit(new.org_id, 'profiles');
  v_max_keywords int := public.org_limit(new.org_id, 'keywords');
begin
  if tg_op = 'INSERT' and v_max_profiles >= 0 and
     (select count(*) from public.watch_profiles w where w.org_id = new.org_id) >= v_max_profiles then
    raise exception 'PLAN_LIMIT:profiles' using hint = 'Tu plan permite ' || v_max_profiles || ' perfil(es).';
  end if;
  if v_max_keywords >= 0 and coalesce(array_length(new.keywords, 1), 0) > v_max_keywords then
    raise exception 'PLAN_LIMIT:keywords' using hint = 'Tu plan permite ' || v_max_keywords || ' palabras clave por perfil.';
  end if;
  if not public.has_feature(new.org_id, 'advanced_filters') then
    new.excluded_keywords := '{}';
    new.unspsc := '{}';
  end if;
  -- si cambia el criterio semántico, se recalcula el embedding
  if tg_op = 'UPDATE' and (new.description is distinct from old.description
                           or new.keywords is distinct from old.keywords) then
    new.embedding := null;
  end if;
  return new;
end $$;

create trigger watch_profiles_limits
  before insert or update on public.watch_profiles
  for each row execute function public.enforce_profile_limits();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.profiles            enable row level security;
alter table public.organizations       enable row level security;
alter table public.memberships         enable row level security;
alter table public.plans               enable row level security;
alter table public.subscriptions       enable row level security;
alter table public.usage_counters      enable row level security;
alter table public.tenders             enable row level security;
alter table public.tender_items        enable row level security;
alter table public.tender_ai           enable row level security;
alter table public.watch_profiles      enable row level security;
alter table public.matches             enable row level security;
alter table public.notification_prefs  enable row level security;
alter table public.push_subscriptions  enable row level security;
alter table public.alerts_sent         enable row level security;
alter table public.ingest_runs         enable row level security;   -- sin políticas: solo service role
alter table public.api_usage           enable row level security;   -- sin políticas: solo service role

-- Perfil propio
create policy profiles_self_select on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy profiles_self_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Organizaciones
create policy orgs_member_select on public.organizations for select to authenticated
  using (public.is_org_member(id));
create policy orgs_admin_update on public.organizations for update to authenticated
  using (public.is_org_admin(id)) with check (public.is_org_admin(id));

create policy memberships_member_select on public.memberships for select to authenticated
  using (public.is_org_member(org_id));

-- Planes: públicos (página de precios)
create policy plans_public_select on public.plans for select to anon, authenticated using (true);

create policy subs_member_select on public.subscriptions for select to authenticated
  using (public.is_org_member(org_id));
create policy usage_member_select on public.usage_counters for select to authenticated
  using (public.is_org_member(org_id));

-- Licitaciones: lectura para usuarios autenticados
create policy tenders_auth_select on public.tenders for select to authenticated using (true);
create policy tender_items_auth_select on public.tender_items for select to authenticated using (true);
create policy tender_ai_auth_select on public.tender_ai for select to authenticated using (true);

-- Perfiles de búsqueda: CRUD por miembros de la org
create policy wp_member_select on public.watch_profiles for select to authenticated
  using (public.is_org_member(org_id));
create policy wp_member_insert on public.watch_profiles for insert to authenticated
  with check (public.is_org_member(org_id));
create policy wp_member_update on public.watch_profiles for update to authenticated
  using (public.is_org_member(org_id)) with check (public.is_org_member(org_id));
create policy wp_member_delete on public.watch_profiles for delete to authenticated
  using (public.is_org_member(org_id));

-- Matches: lectura y solo columnas de estado/feedback editables
create policy matches_member_select on public.matches for select to authenticated
  using (public.is_org_member(org_id));
create policy matches_member_update on public.matches for update to authenticated
  using (public.is_org_member(org_id)) with check (public.is_org_member(org_id));
revoke update on public.matches from authenticated;
grant update (status, user_feedback) on public.matches to authenticated;

-- Preferencias y suscripciones push propias
create policy np_self_all on public.notification_prefs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy push_self_all on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy alerts_self_select on public.alerts_sent for select to authenticated
  using (user_id = (select auth.uid()));

-- Funciones helper: no exponer a anónimos
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.enforce_profile_limits() from public, anon, authenticated;
