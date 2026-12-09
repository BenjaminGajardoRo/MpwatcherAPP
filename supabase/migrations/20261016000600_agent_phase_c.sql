-- ============================================================================
-- MPWatcher · Fase C: memoria por organización y analista de bases
-- Las bases (PDF) las sube el usuario: la página de adjuntos de Mercado Público
-- está protegida con reCAPTCHA y no se descarga automáticamente. Los PDF no se
-- almacenan: se analizan y solo se guarda el checklist resultante.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Memoria: hechos sobre cómo trabaja la empresa (visibles y editables por el usuario)
-- ---------------------------------------------------------------------------
create table if not exists public.org_memory (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references public.organizations (id) on delete cascade,
  fact        text not null check (length(fact) between 3 and 300),
  source      text not null default 'usuario' check (source in ('usuario', 'asistente')),
  created_by  uuid references auth.users (id) on delete set null,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists org_memory_org_idx on public.org_memory (org_id, created_at desc);
alter table public.org_memory enable row level security;
create policy org_memory_member_all on public.org_memory for all to authenticated
  using (public.is_org_member(org_id)) with check (public.is_org_member(org_id));

-- Máximo de recuerdos activos por organización (controla el tamaño del contexto)
create or replace function public.enforce_memory_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.org_memory where org_id = new.org_id and active) >= 30 then
    raise exception 'MEMORY_LIMIT' using hint = 'Máximo 30 preferencias guardadas. Elimina alguna para agregar otra.';
  end if;
  return new;
end $$;
revoke execute on function public.enforce_memory_limit() from public, anon, authenticated;
drop trigger if exists org_memory_limit on public.org_memory;
create trigger org_memory_limit before insert on public.org_memory
  for each row execute function public.enforce_memory_limit();

-- ---------------------------------------------------------------------------
-- Checklists de postulación generados a partir de las bases
-- ---------------------------------------------------------------------------
create table if not exists public.tender_checklists (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references public.organizations (id) on delete cascade,
  tender_codigo  text not null references public.tenders (codigo) on delete cascade,
  data           jsonb not null,              -- requisitos, garantías, criterios, fechas, documentos
  files          jsonb not null default '[]', -- solo nombre y tamaño (los PDF no se guardan)
  progress       jsonb not null default '{}', -- ítems marcados por el usuario
  model          text,
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (org_id, tender_codigo)
);
alter table public.tender_checklists enable row level security;
create policy checklists_member_select on public.tender_checklists for select to authenticated using (public.is_org_member(org_id));
create policy checklists_member_update on public.tender_checklists for update to authenticated
  using (public.is_org_member(org_id)) with check (public.is_org_member(org_id));
revoke update on public.tender_checklists from authenticated;
grant update (progress) on public.tender_checklists to authenticated;

-- ---------------------------------------------------------------------------
-- Cuotas del analista de bases (tier gratuito de Gemini → conservadoras)
-- ---------------------------------------------------------------------------
update public.plans set limits = limits || '{"bases_analysis": 2}'::jsonb where code = 'free';
update public.plans set limits = limits || '{"bases_analysis": 40}'::jsonb where code = 'pro';
update public.plans set limits = limits || '{"bases_analysis": 150}'::jsonb where code = 'team';

-- ---------------------------------------------------------------------------
-- Exportación de datos: incluye conversaciones, memoria, novedades y checklists
-- ---------------------------------------------------------------------------
create or replace function public.export_my_data()
returns jsonb language sql stable security definer set search_path = '' as $$
  with my_orgs as (select org_id from public.memberships where user_id = auth.uid())
  select jsonb_build_object(
    'generado_en', now(),
    'cuenta', (select jsonb_build_object('id', u.id, 'email', u.email, 'creada', u.created_at,
                                         'ultimo_ingreso', u.last_sign_in_at, 'metadatos', u.raw_user_meta_data)
               from auth.users u where u.id = auth.uid()),
    'perfil', (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'organizaciones', (select jsonb_agg(jsonb_build_object('rol', m.role, 'organizacion',
                         to_jsonb(o) - 'supplier_data', 'suscripcion', to_jsonb(s)))
                       from public.memberships m join public.organizations o on o.id = m.org_id
                       left join public.subscriptions s on s.org_id = o.id
                       where m.user_id = auth.uid()),
    'perfiles_busqueda', (select jsonb_agg(to_jsonb(w) - 'embedding') from public.watch_profiles w where w.org_id in (select org_id from my_orgs)),
    'licitaciones_seguidas_o_descartadas', (select jsonb_agg(jsonb_build_object('licitacion', mt.tender_codigo,
                          'estado', mt.status, 'puntaje', mt.score, 'fecha', mt.created_at))
                          from public.matches mt where mt.org_id in (select org_id from my_orgs) and mt.status not in ('new', 'seen')),
    'conversaciones_asistente', (select jsonb_agg(jsonb_build_object('titulo', t.title, 'creada', t.created_at,
                          'mensajes', (select jsonb_agg(jsonb_build_object('rol', cm.role, 'contenido', cm.parts, 'fecha', cm.created_at) order by cm.created_at)
                                       from public.chat_messages cm where cm.thread_id = t.id)))
                          from public.chat_threads t where t.user_id = auth.uid()),
    'memoria_empresa', (select jsonb_agg(jsonb_build_object('hecho', m.fact, 'origen', m.source, 'activo', m.active, 'fecha', m.created_at))
                        from public.org_memory m where m.org_id in (select org_id from my_orgs)),
    'novedades', (select jsonb_agg(jsonb_build_object('titulo', i.title, 'detalle', i.body, 'licitacion', i.tender_codigo, 'fecha', i.created_at))
                  from public.insights i where i.org_id in (select org_id from my_orgs)),
    'checklists_bases', (select jsonb_agg(jsonb_build_object('licitacion', c.tender_codigo, 'checklist', c.data, 'avance', c.progress, 'fecha', c.created_at))
                         from public.tender_checklists c where c.org_id in (select org_id from my_orgs)),
    'preferencias_notificacion', (select to_jsonb(n) from public.notification_prefs n where n.user_id = auth.uid()),
    'dispositivos_push', (select count(*) from public.push_subscriptions ps where ps.user_id = auth.uid()),
    'avisos_enviados', (select jsonb_agg(jsonb_build_object('canal', a.channel, 'fecha', a.sent_at)) from public.alerts_sent a where a.user_id = auth.uid()),
    'aceptaciones_legales', (select jsonb_agg(jsonb_build_object('documento', l.document, 'version', l.version, 'fecha', l.accepted_at))
                             from public.legal_acceptances l where l.user_id = auth.uid()),
    'eventos_analitica', (select count(*) from public.analytics_events e where e.user_id = auth.uid())
  );
$$;
