-- Encolar desde los workers (solo service_role)
create or replace function public.queue_send(p_queue text, p_message jsonb)
returns bigint language sql security definer set search_path = '' as $$ select pgmq.send(p_queue, p_message); $$;
revoke execute on function public.queue_send(text, jsonb) from public, anon, authenticated;
