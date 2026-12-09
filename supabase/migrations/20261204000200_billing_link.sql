-- Cada compra abre su propio enlace de pago, sin pedir correo. La suscripción se conoce cuando el cliente paga.
alter table public.billing_checkouts add column if not exists provider_plan_id text unique;
