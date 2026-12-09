"use server";

import { revalidatePath } from "next/cache";
import { cancelRemote, closeLink, setAmount, syncSubscription } from "@/lib/billing";
import { mp, paymentsEnabled, safeCheckoutUrl } from "@/lib/mercadopago";
import { createAdminClient, getSession } from "@/lib/supabase/server";

export type BillingResult = { url?: string; ok?: string; error?: string };
const RANK: Record<string, number> = { free: 0, pro: 1, team: 2 };
const SITE = () => process.env.NEXT_PUBLIC_SITE_URL || "https://mpwatcher.com";
const FAIL = { error: "Mercado Pago no respondió. No se hizo ningún cobro; intenta de nuevo en unos minutos." };

/** Solo el dueño de la empresa maneja los pagos. */
async function owner() {
  if (!paymentsEnabled()) return null;
  const { user, org } = await getSession();
  if (!user || !org) return null;
  const admin = createAdminClient();
  const [{ data: m }, { data: sub }] = await Promise.all([
    admin.from("memberships").select("role").eq("org_id", org.id).eq("user_id", user.id).maybeSingle(),
    admin.from("subscriptions").select("plan_code, status, current_period_end, provider_sub_id, provider").eq("org_id", org.id).single(),
  ]);
  if (m?.role !== "owner" || !sub) return null;
  const live = sub.plan_code !== "free" && !!sub.current_period_end && new Date(sub.current_period_end) > new Date();
  return { user, org, admin, sub, live, active: live && sub.status === "active" && sub.provider === "mercadopago" && !!sub.provider_sub_id };
}
const DENIED = { error: "Solo el dueño de la cuenta puede cambiar el plan." };

async function planByCode(admin: ReturnType<typeof createAdminClient>, code: string) {
  const { data } = await admin.from("plans").select("code, name, price_clp").eq("code", code).gt("price_clp", 0).maybeSingle();
  return data as { code: string; name: string; price_clp: number } | null;
}

/** Contratar (o volver a contratar) un plan: devuelve la página de Mercado Pago donde se paga. */
export async function startSubscription(planCode: string): Promise<BillingResult> {
  const ctx = await owner();
  if (!ctx) return DENIED;
  const plan = await planByCode(ctx.admin, planCode);
  if (!plan) return { error: "Plan no disponible." };
  if (ctx.active) return { error: "Ya tienes un plan activo. Usa la opción de cambiar de plan." };
  if (ctx.live && ctx.sub.plan_code !== plan.code) return { error: "Primero reactiva tu plan actual; después podrás cambiarlo." };

  // Una suscripción anterior con cobros fallidos se cancela antes de abrir otra
  if (ctx.sub.provider === "mercadopago" && ctx.sub.provider_sub_id && ctx.sub.status !== "canceled") {
    try {
      await cancelRemote(ctx.sub.provider_sub_id);
      await syncSubscription(ctx.sub.provider_sub_id);
    } catch {
      return FAIL;
    }
  }
  // Las compras que quedaron abiertas se revisan y se cierran, para no crear dos suscripciones
  const { data: open } = await ctx.admin.from("billing_checkouts").select("provider_plan_id").eq("org_id", ctx.org.id).eq("kind", "subscription")
    .eq("status", "pending").not("provider_plan_id", "is", null).limit(10);
  for (const c of open ?? []) {
    try {
      if (!(await closeLink(c.provider_plan_id!))) return { error: "Ya tienes un pago en proceso. Espera unos minutos y actualiza la página." };
    } catch (e) {
      console.error("pagos: cerrar enlace", e instanceof Error ? e.message : e);
      return FAIL;
    }
  }
  const { data: authorized } = await ctx.admin.from("billing_checkouts").select("id").eq("org_id", ctx.org.id).eq("kind", "subscription").eq("status", "authorized")
    .gt("created_at", new Date(Date.now() - 2 * 86400_000).toISOString()).limit(1);
  if (authorized?.length) return { error: "Ya tienes un pago en proceso. Espera unos minutos y actualiza la página." };

  const { data: c, error } = await ctx.admin.from("billing_checkouts")
    .insert({ org_id: ctx.org.id, kind: "subscription", plan_code: plan.code, amount: plan.price_clp, created_by: ctx.user.id }).select("id").single();
  if (error) return FAIL;
  try {
    const link = await mp.createLink({
      ref: c.id, reason: `MPWatcher ${plan.name}`, amount: plan.price_clp, backUrl: `${SITE()}/cuenta/plan?pago=1`,
      startInDays: ctx.live ? Math.ceil((new Date(ctx.sub.current_period_end!).getTime() - Date.now()) / 86400_000) : undefined,
    });
    const url = safeCheckoutUrl(link.init_point);
    const { error: saveError } = await ctx.admin.from("billing_checkouts").update({ provider_plan_id: link.id, init_point: url }).eq("id", c.id);
    if (saveError || !url) {
      await mp.closeLink(link.id).catch(() => undefined);
      return FAIL;
    }
    return { url };
  } catch (e) {
    console.error("pagos: crear", e instanceof Error ? e.message : e);
    await ctx.admin.from("billing_checkouts").update({ status: "error" }).eq("id", c.id);
    return { error: "No pudimos abrir el pago. No se hizo ningún cobro; intenta de nuevo en unos minutos." };
  }
}

/** Subir: se paga solo la diferencia de los días que quedan. Bajar: rige desde el próximo cobro. */
export async function changePlan(planCode: string): Promise<BillingResult> {
  const ctx = await owner();
  if (!ctx) return DENIED;
  if (!ctx.active) return { error: "No tienes un plan activo para cambiar." };
  const [to, from] = await Promise.all([planByCode(ctx.admin, planCode), planByCode(ctx.admin, ctx.sub.plan_code)]);
  if (!to || !from) return { error: "Plan no disponible." };
  const subId = ctx.sub.provider_sub_id!;
  const { data: current } = await ctx.admin.from("billing_checkouts").select("id, plan_code").eq("provider_sub_id", subId).single();
  if (!current) return FAIL;

  try {
    if (RANK[to.code] <= RANK[from.code]) {
      // Bajar, o deshacer una baja pendiente: solo cambia el próximo cobro
      if (current.plan_code === to.code) return { error: "Ese plan ya está programado." };
      await setAmount(subId, to.price_clp, `MPWatcher ${to.name}`);
      const { error } = await ctx.admin.from("billing_checkouts").update({ plan_code: to.code, amount: to.price_clp }).eq("id", current.id);
      if (error) {
        await setAmount(subId, from.price_clp, `MPWatcher ${from.name}`);
        return FAIL;
      }
      revalidatePath("/cuenta");
      return { ok: to.code === from.code ? `Seguirás en ${to.name}.` : `Listo: pasarás a ${to.name} en tu próximo cobro. Hasta entonces mantienes ${from.name}.` };
    }
    // Antes de cobrar la diferencia, se comprueba que el cobro mensual se pueda cambiar
    const { data: cur } = await ctx.admin.from("billing_checkouts").select("amount").eq("id", current.id).single();
    if (!cur) return FAIL;
    await setAmount(subId, cur.amount, `MPWatcher ${from.name}`);
    const amount = upgradeAmount(from.price_clp, to.price_clp, ctx.sub.current_period_end!);
    const { data: c, error } = await ctx.admin.from("billing_checkouts")
      .insert({ org_id: ctx.org.id, kind: "upgrade", plan_code: to.code, amount, target_sub_id: subId, created_by: ctx.user.id }).select("id").single();
    if (error) return FAIL;
    const pref = await mp.createPreference({
      ref: c.id, title: `MPWatcher: cambio a ${to.name} (diferencia)`, amount,
      backUrl: `${SITE()}/cuenta/plan?pago=1`, notificationUrl: `${SITE()}/api/pagos/webhook`,
    });
    const url = safeCheckoutUrl(pref.init_point);
    if (!url) return FAIL;
    await ctx.admin.from("billing_checkouts").update({ provider_sub_id: pref.id, init_point: url }).eq("id", c.id);
    return { url };
  } catch (e) {
    console.error("pagos: cambiar", e instanceof Error ? e.message : e);
    return FAIL;
  }
}

function upgradeAmount(from: number, to: number, periodEnd: string) {
  const left = Math.min(1, Math.max(0, (new Date(periodEnd).getTime() - Date.now()) / (30.44 * 86400_000)));
  return Math.max(1000, Math.ceil((to - from) * left));
}

/** Cancela la renovación. El plan sigue hasta el fin del período pagado. */
export async function cancelPlan(): Promise<BillingResult> {
  const ctx = await owner();
  if (!ctx) return DENIED;
  if (ctx.sub.provider !== "mercadopago" || !ctx.sub.provider_sub_id || ctx.sub.status === "canceled") return { error: "No tienes una renovación activa." };
  try {
    await cancelRemote(ctx.sub.provider_sub_id);
    await syncSubscription(ctx.sub.provider_sub_id);
  } catch (e) {
    console.error("pagos: cancelar", e instanceof Error ? e.message : e);
    return { error: "No pudimos confirmar la cancelación con Mercado Pago. Intenta de nuevo o escríbenos." };
  }
  revalidatePath("/cuenta", "layout");
  return { ok: "Renovación cancelada. No se harán más cobros y mantienes tu plan hasta el fin del período pagado." };
}
