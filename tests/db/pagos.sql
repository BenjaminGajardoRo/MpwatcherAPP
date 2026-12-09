-- Pagos: todo se revierte. Uso: node scripts/psql.mjs -f tests/db/pagos.sql
begin;
insert into auth.users(id,instance_id,aud,role,email,raw_user_meta_data,created_at,updated_at) values('aaaaaaaa-0000-4000-8000-00000000bbbb','00000000-0000-0000-0000-000000000000','authenticated','authenticated','pagos-rollback@mpwatcher.test','{"full_name":"A","company_name":"Pagos"}',now(),now());
do $$ declare o uuid; a uuid; b uuid; u uuid; e timestamptz; r text; begin
 select org_id into o from memberships where user_id='aaaaaaaa-0000-4000-8000-00000000bbbb';
 assert org_plan_code(o)='pro' and (select status from subscriptions where org_id=o)='trialing','cuenta nueva en prueba del plan Base';
 update subscriptions set trial_ends_at=now()-interval '1 minute' where org_id=o; assert org_plan_code(o)='free','prueba vencida queda sin plan';
 insert into billing_checkouts(org_id,kind,plan_code,amount,provider_sub_id) values(o,'subscription','pro',24990,'S1') returning id into a;
 r:=billing_apply_payment(a,'P0','rejected',24990,'CLP',null); assert r='registrado' and org_plan_code(o)='free','rechazado no activa';
 r:=billing_apply_payment(a,'P9','approved',100,'CLP',now()); assert r='monto_no_coincide' and org_plan_code(o)='free','monto falso no activa';
 r:=billing_apply_payment(a,'P8','approved',24990,'USD',now()); assert r='monto_no_coincide','moneda';
 r:=billing_apply_payment(a,'P1','approved',24990,'CLP',now()); assert r='aplicado' and org_plan_code(o)='pro','activa';
 select current_period_end into e from subscriptions where org_id=o;
 r:=billing_apply_payment(a,'P1','approved',24990,'CLP',now()); assert r='registrado' and e=(select current_period_end from subscriptions where org_id=o),'repetido no da otro mes';
 r:=billing_apply_payment(a,'P2','approved',24990,'CLP',now()); assert r='aplicado' and (select current_period_end from subscriptions where org_id=o)=e+interval '1 month','renueva';
 insert into billing_checkouts(org_id,kind,plan_code,amount,provider_sub_id) values(o,'subscription','pro',24990,'S2') returning id into b;
 r:=billing_apply_payment(b,'P3','approved',24990,'CLP',now()); assert r='suscripcion_duplicada','duplicada';
 insert into billing_checkouts(org_id,kind,plan_code,amount,provider_sub_id,target_sub_id) values(o,'upgrade','team',20000,'PR1','S1') returning id into u;
 r:=billing_apply_payment(u,'P4','approved',20000,'CLP',now()); assert r='aplicado' and org_plan_code(o)='team','sube';
 assert (select amount from billing_checkouts where id=a)=45990,'próximo cobro a precio nuevo';
 r:=billing_apply_payment(a,'P5','approved',45990,'CLP',now()); assert r='aplicado','renueva como Pro';
 perform billing_set_status(a,'cancelled'); assert org_plan_code(o)='team','cancelar mantiene lo pagado';
 update subscriptions set current_period_end=now()-interval '1 minute' where org_id=o; assert org_plan_code(o)='free','al vencer queda sin plan';
 update subscriptions set status='active',current_period_end=now()-interval '2 days' where org_id=o; assert org_plan_code(o)='team','gracia';
 update subscriptions set current_period_end=now()-interval '4 days' where org_id=o; assert org_plan_code(o)='free','fin de gracia';
 update subscriptions set current_period_end=now()+interval '9 days' where org_id=o;
 r:=billing_apply_payment(a,'P5','refunded',45990,'CLP',now()); assert r='devuelto_cancelar' and org_plan_code(o)='free','devolución';
 r:=billing_apply_payment(a,'P5','approved',45990,'CLP',now()); assert r='registrado' and org_plan_code(o)='free','aviso viejo no reactiva';
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"aaaaaaaa-0000-4000-8000-00000000bbbb"}',true);
set local role authenticated;
do $$ begin
 assert (select count(*) from payments)>0 and my_plan()='free','lee sus pagos';
 begin update subscriptions set plan_code='team'; assert false,'se auto-subió'; exception when insufficient_privilege then null; end;
 begin perform billing_set_status(gen_random_uuid(),'x'); assert false,'ejecuta'; exception when insufficient_privilege then null; end;
 begin perform 1 from billing_checkouts; assert false,'lee compras'; exception when insufficient_privilege then null; end;
 raise notice 'PAGOS OK'; end $$;
rollback;
