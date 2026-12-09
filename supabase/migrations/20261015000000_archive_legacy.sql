-- ============================================================================
-- MPWatcher · Archiva el prototipo anterior en el schema `legacy`
-- No se elimina ningún dato: tablas, políticas y funciones se mueven tal cual.
-- ============================================================================
create schema if not exists legacy;
revoke all on schema legacy from anon, authenticated;

-- El trigger viejo de alta de usuarios se reemplaza por el nuevo
drop trigger if exists on_auth_user_created on auth.users;

do $$
declare
  r record;
begin
  for r in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and c.relname in ('alerts', 'clasificaciones', 'filters', 'licitaciones', 'profiles', 'sync_logs')
  loop
    execute format('alter table public.%I set schema legacy', r.relname);
  end loop;

  for r in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('handle_new_user', 'licitaciones_pendientes', 'rubros_disponibles', 'touch_updated_at')
  loop
    execute format('alter function %s set schema legacy', r.sig);
  end loop;
end $$;
