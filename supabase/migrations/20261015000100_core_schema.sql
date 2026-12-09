-- ============================================================================
-- MPWatcher · Esquema núcleo
-- ============================================================================
create extension if not exists vector with schema extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;

-- ---------------------------------------------------------------------------
-- Identidad, organizaciones y planes
-- ---------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text,
  created_at  timestamptz not null default now()
);

create table public.organizations (
  id                   uuid primary key default gen_random_uuid(),
  rut                  text unique,
  razon_social         text,
  codigo_proveedor_mp  text,
  region               text,
  created_by           uuid references auth.users (id) on delete set null,
  created_at           timestamptz not null default now()
);

create type public.member_role as enum ('owner', 'admin', 'member');

create table public.memberships (
  org_id      uuid not null references public.organizations (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.member_role not null default 'member',
  created_at  timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index on public.memberships (user_id);

create table public.plans (
  code        text primary key,
  name        text not null,
  price_clp   integer not null default 0,
  features    jsonb not null default '{}'::jsonb,  -- flags booleanos
  limits      jsonb not null default '{}'::jsonb,  -- cuotas numéricas
  sort_order  smallint not null default 0
);

create type public.subscription_status as enum ('trialing', 'active', 'past_due', 'canceled');

create table public.subscriptions (
  org_id              uuid primary key references public.organizations (id) on delete cascade,
  plan_code           text not null references public.plans (code),
  status              public.subscription_status not null default 'active',
  trial_ends_at       timestamptz,
  current_period_end  timestamptz,
  provider            text,
  provider_sub_id     text,
  updated_at          timestamptz not null default now()
);

create table public.usage_counters (
  org_id  uuid not null references public.organizations (id) on delete cascade,
  metric  text not null,
  period  text not null,          -- 'YYYY-MM'
  value   integer not null default 0,
  primary key (org_id, metric, period)
);

-- ---------------------------------------------------------------------------
-- Licitaciones (datos públicos de Mercado Público)
-- ---------------------------------------------------------------------------
create table public.tenders (
  codigo              text primary key,           -- CodigoExterno
  nombre              text not null,
  descripcion         text,
  estado              smallint,                   -- CodigoEstado (5 publicada, 6 cerrada, 8 adjudicada…)
  estado_nombre       text,
  tipo                text,                       -- L1, LE, LP, LQ, LR…
  organismo_codigo    text,
  organismo_nombre    text,
  unidad_nombre       text,
  region              text,
  comuna              text,
  monto_estimado      numeric(18, 2),
  moneda              text,
  fecha_publicacion   timestamptz,
  fecha_cierre        timestamptz,
  fecha_adjudicacion  timestamptz,
  raw                 jsonb,
  content_hash        text,
  detail_fetched_at   timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  search_tsv          tsvector generated always as (
    setweight(to_tsvector('spanish', coalesce(nombre, '')), 'A') ||
    setweight(to_tsvector('spanish', coalesce(descripcion, '')), 'B')
  ) stored
);
create index tenders_fecha_cierre_idx on public.tenders (fecha_cierre);
create index tenders_fecha_pub_idx on public.tenders (fecha_publicacion desc);
create index tenders_estado_idx on public.tenders (estado);
create index tenders_region_idx on public.tenders (region);
create index tenders_tsv_idx on public.tenders using gin (search_tsv);
create index tenders_pending_detail_idx on public.tenders (created_at) where detail_fetched_at is null;

create table public.tender_items (
  tender_codigo    text not null references public.tenders (codigo) on delete cascade,
  correlativo      integer not null,
  unspsc           text,                         -- CodigoProducto (8 dígitos)
  categoria_codigo text,                         -- CodigoCategoria
  categoria        text,
  nombre_producto  text,
  descripcion      text,
  cantidad         numeric,
  unidad           text,
  primary key (tender_codigo, correlativo)
);
create index tender_items_unspsc_idx on public.tender_items (unspsc);
create index tender_items_cat_idx on public.tender_items (categoria_codigo);

create table public.tender_ai (
  tender_codigo   text primary key references public.tenders (codigo) on delete cascade,
  model           text not null,
  prompt_version  text not null,
  summary         jsonb not null,
  rubro           text,
  keywords        text[] not null default '{}',
  apta_pyme       boolean,
  complejidad     text,
  embedding       extensions.vector(768),
  created_at      timestamptz not null default now()
);
create index tender_ai_embedding_idx on public.tender_ai
  using hnsw (embedding extensions.vector_cosine_ops);

-- ---------------------------------------------------------------------------
-- Perfiles de búsqueda, matches y alertas
-- ---------------------------------------------------------------------------
create table public.watch_profiles (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations (id) on delete cascade,
  name               text not null,
  description        text,                        -- texto libre "qué vendo" → embedding
  keywords           text[] not null default '{}',
  excluded_keywords  text[] not null default '{}',
  unspsc             text[] not null default '{}', -- prefijos (2, 4, 6 u 8 dígitos)
  regions            text[] not null default '{}',
  tipos              text[] not null default '{}',
  monto_min          numeric(18, 2),
  monto_max          numeric(18, 2),
  min_score          real not null default 0.35,
  embedding          extensions.vector(768),
  active             boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index on public.watch_profiles (org_id);

create type public.match_status as enum ('new', 'seen', 'saved', 'preparing', 'submitted', 'won', 'lost', 'dismissed');

create table public.matches (
  id             uuid primary key default gen_random_uuid(),
  profile_id     uuid not null references public.watch_profiles (id) on delete cascade,
  org_id         uuid not null references public.organizations (id) on delete cascade,
  tender_codigo  text not null references public.tenders (codigo) on delete cascade,
  score          real not null,
  score_detail   jsonb not null default '{}'::jsonb,
  llm_score      real,
  llm_rationale  jsonb,
  status         public.match_status not null default 'new',
  user_feedback  smallint,                       -- 1 👍 · -1 👎
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (profile_id, tender_codigo)
);
create index on public.matches (org_id, created_at desc);

create table public.notification_prefs (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  email_enabled  boolean not null default true,
  push_enabled   boolean not null default true,
  digest_mode    text not null default 'instant',  -- instant | daily
  quiet_start    time,
  quiet_end      time
);

create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now()
);

create table public.alerts_sent (
  id               bigint generated always as identity primary key,
  match_id         uuid not null references public.matches (id) on delete cascade,
  user_id          uuid not null references auth.users (id) on delete cascade,
  channel          text not null,                -- email | push | whatsapp
  sent_at          timestamptz not null default now(),
  provider_msg_id  text,
  error            text,
  unique (match_id, user_id, channel)
);

-- ---------------------------------------------------------------------------
-- Operación interna
-- ---------------------------------------------------------------------------
create table public.ingest_runs (
  id           bigint generated always as identity primary key,
  job          text not null,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  ok           boolean,
  stats        jsonb not null default '{}'::jsonb,
  error        text
);
create index on public.ingest_runs (job, started_at desc);

create table public.api_usage (
  day       date not null default (now() at time zone 'America/Santiago')::date,
  provider  text not null,
  calls     integer not null default 0,
  primary key (day, provider)
);

-- updated_at automático
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

create trigger tenders_touch before update on public.tenders
  for each row execute function public.touch_updated_at();
create trigger watch_profiles_touch before update on public.watch_profiles
  for each row execute function public.touch_updated_at();
create trigger matches_touch before update on public.matches
  for each row execute function public.touch_updated_at();
create trigger subscriptions_touch before update on public.subscriptions
  for each row execute function public.touch_updated_at();
