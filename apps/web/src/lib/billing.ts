import "server-only";
import { mp, MercadoPagoError, paymentsEnabled, type Payment } from "@/lib/mercadopago";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * Regla central: nunca se cree lo que dice el aviso ni el navegador. Se vuelve a preguntar
 * a Mercado Pago y con esa respuesta la base decide (billing_apply_payment, sin repetir meses).
 */
export type Checkout = {
  id: string; org_id: string; kind: "subscription" | "upgrade"; plan_code: string; amount: number;
  provider_sub_id: string | null; provider_plan_id: string | null; target_sub_id: string | null; init_point: string | null; status: string; created_at: string;
};

async function checkoutBy(column: "id" | "provider_sub_id" | "provider_plan_id", value: string): Promise<Checkout | null> {
  const { data, error } = await createAdminClient().from("billing_checkouts").select("*").eq(column, value).maybeSingle();
  if (error) throw new Error(error.message);
  return data as Checkout | null;
}

async function applyPayment(c: Checkout, p: Payment): Promise<string> {
  // Al subir de plan, primero se deja el próximo cobro al precio nuevo
  if (c.kind === "upgrade" && c.status === "pending" && p.status === "approved" && p.transaction_amount === c.amount && c.target_sub_id) {
    const db = createAdminClient();
    const [{ data: plan }, { data: s }] = await Promise.all([
      db.from("plans").select("name, price_clp").eq("code", c.plan_code).single(),
      db.from("subscriptions").select("status, provider_sub_id").eq("org_id", c.org_id).single(),
    ]);
    if (plan && s?.status === "active" && s.provider_sub_id === c.target_sub_id) await setAmount(c.target_sub_id, plan.price_clp, `MPWatcher ${plan.name}`);
  }
  const { data, error } = await createAdminClient().rpc("billing_apply_payment", {
    p_checkout: c.id, p_payment_id: String(p.id), p_status: p.status, p_amount: p.transaction_amount,
    p_currency: p.currency_id, p_paid_at: p.date_approved ?? null,
  });
  if (error) throw new Error(error.message);
  const result = data as string;
  if (result === "devuelto_cancelar") {
    const sub = c.kind === "upgrade" ? c.target_sub_id : c.provider_sub_id;
    if (sub) await cancelRemote(sub);
  }
  if (["suscripcion_duplicada", "monto_no_coincide", "suscripcion_cambio"].includes(result)) {
    console.error("pagos: revisar y devolver si corresponde", result, p.id);
  }
  return result;
}

/** Cancela en Mercado Pago; si ya estaba cancelada, también vale. */
export async function cancelRemote(sub: string) {
  try {
    await mp.cancelSubscription(sub);
  } catch (e) {
    const current = await mp.getSubscription(sub).catch(() => null);
    if (current?.status !== "cancelled") throw e;
  }
}

/** Cambia el próximo cobro y comprueba que quedó guardado. */
export async function setAmount(sub: string, amount: number, reason: string) {
  try {
    await mp.setAmount(sub, amount, reason);
  } catch (e) {
    const c = await checkoutBy("provider_sub_id", sub);
    if (!c?.provider_plan_id) throw e;
    await mp.setLinkAmount(c.provider_plan_id, amount);
  }
  const now = await mp.getSubscription(sub);
  if (now.auto_recurring?.transaction_amount !== amount) throw new Error("el monto no quedó guardado");
}

/** Busca quién pagó con el enlace de una compra y enlaza esa suscripción. Solo vale la primera. */
export async function syncLink(planId: string): Promise<void> {
  const c = await checkoutBy("provider_plan_id", planId);
  if (!c) return;
  const db = createAdminClient();
  const found = (await mp.listByLink(planId)).filter((s) => s.status === "authorized")
    .sort((a, b) => String(a.date_created ?? "").localeCompare(String(b.date_created ?? "")));
  let claimed = c.provider_sub_id;
  for (const s of found) {
    if (!claimed && c.status === "pending") {
      const { data } = await db.from("billing_checkouts").update({ provider_sub_id: s.id }).eq("id", c.id).is("provider_sub_id", null).eq("status", "pending").select("id").maybeSingle();
      claimed = data ? s.id : ((await checkoutBy("id", c.id))?.provider_sub_id ?? null);
    }
    if (s.id !== claimed) {
      console.error("pagos: suscripción sobrante cancelada; revisar si hubo cobro", s.id);
      await cancelRemote(s.id);
    }
  }
  if (claimed) await syncSubscription(claimed);
}

/** Cierra un enlace sin usar. Devuelve false si alguien ya pagó con él. */
export async function closeLink(planId: string): Promise<boolean> {
  await syncLink(planId);
  const c = await checkoutBy("provider_plan_id", planId);
  if (!c || c.provider_sub_id) return !c;
  await mp.closeLink(planId);
  await createAdminClient().from("billing_checkouts").update({ status: "cancelled" }).eq("id", c.id).is("provider_sub_id", null);
  await syncLink(planId); // por si se pagó justo antes de cerrarlo
  return true;
}

/** Trae de Mercado Pago el estado y los cobros de una suscripción y los aplica. */
export async function syncSubscription(sub: string): Promise<void> {
  const c = await checkoutBy("provider_sub_id", sub);
  if (!c) {
    // Suscripción nueva: se reconoce por el enlace con que se pagó
    const { preapproval_plan_id: planId } = await mp.getSubscription(sub);
    const owner = planId ? await checkoutBy("provider_plan_id", planId) : null;
    if (owner && planId) await syncLink(planId);
    return;
  }
  if (c.kind !== "subscription") return;
  const db = createAdminClient();
  const remote = await mp.getSubscription(sub);
  // Dos compras a la vez: si ya hay otra suscripción activa, la segunda se cancela antes del cobro
  if (remote.status === "authorized") {
    const { data: s } = await db.from("subscriptions").select("provider_sub_id, status, current_period_end").eq("org_id", c.org_id).maybeSingle();
    if (s?.provider_sub_id && s.provider_sub_id !== sub && s.status === "active" && new Date(s.current_period_end ?? 0) > new Date()) {
      await cancelRemote(sub);
      remote.status = "cancelled";
    }
  }
  // Del más antiguo al más nuevo, para que las fechas se sumen en orden
  const payments: Payment[] = [];
  for (const inv of await mp.listInvoices(sub)) {
    if (inv.payment?.id) payments.push(await mp.getPayment(inv.payment.id));
  }
  payments.sort((a, b) => String(a.date_approved ?? "").localeCompare(String(b.date_approved ?? "")));
  for (const p of payments) await applyPayment(c, p);
  const { error } = await db.rpc("billing_set_status", { p_checkout: c.id, p_status: remote.status });
  if (error) throw new Error(error.message);
}

/** Aplica un pago suelto (diferencia por subir de plan, devolución o contracargo). */
export async function syncPayment(paymentId: string): Promise<void> {
  const p = await mp.getPayment(paymentId);
  const { data: known } = await createAdminClient().from("payments").select("checkout_id").eq("provider_payment_id", String(p.id)).maybeSingle();
  const ref = known?.checkout_id ?? p.external_reference ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(ref)) return; // pago ajeno a MPWatcher
  const c = await checkoutBy("id", ref);
  if (!c) return;
  if (c.kind === "upgrade" || known) await applyPayment(c, p);
  else if (!c.provider_sub_id && c.provider_plan_id) await syncLink(c.provider_plan_id);
  else if (c.provider_sub_id) await syncSubscription(c.provider_sub_id); // cobro mensual: se confirma por su factura
}

/** Atiende un aviso según su tipo. */
export async function handleNotification(type: string, dataId: string): Promise<void> {
  try {
    if (type.includes("authorized_payment")) {
      const inv = await mp.getInvoice(dataId);
      if (inv.preapproval_id) await syncSubscription(inv.preapproval_id);
    } else if (type.includes("preapproval_plan")) {
      return;
    } else if (type.includes("preapproval")) {
      await syncSubscription(dataId);
    } else if (type === "payment") {
      await syncPayment(dataId);
    }
  } catch (e) {
    if (e instanceof MercadoPagoError && e.status === 404) return; // aviso de prueba o recurso inexistente
    throw e;
  }
}

/** Revisión periódica: recupera avisos perdidos mientras el sitio estuvo apagado. */
export async function reconcile(orgId?: string): Promise<void> {
  if (!paymentsEnabled()) return;
  const db = createAdminClient();
  const subs = new Set<string>();
  const links = new Set<string>();
  // Compras recientes sin terminar
  let q = db.from("billing_checkouts").select("provider_sub_id, provider_plan_id").eq("kind", "subscription").in("status", ["pending", "authorized"])
    .gt("created_at", new Date(Date.now() - 3 * 86400_000).toISOString()).limit(50);
  if (orgId) q = q.eq("org_id", orgId);
  for (const r of (await q).data ?? []) {
    if (r.provider_sub_id) subs.add(r.provider_sub_id);
    else if (r.provider_plan_id) links.add(r.provider_plan_id);
  }
  // Planes por vencer o recién vencidos
  let s = db.from("subscriptions").select("provider_sub_id").eq("provider", "mercadopago").in("status", ["active", "past_due"])
    .lt("current_period_end", new Date(Date.now() + 86400_000).toISOString()).gt("current_period_end", new Date(Date.now() - 45 * 86400_000).toISOString())
    .not("provider_sub_id", "is", null).limit(100);
  if (orgId) s = s.eq("org_id", orgId);
  for (const r of (await s).data ?? []) subs.add(r.provider_sub_id);
  for (const link of links) {
    try { await syncLink(link); } catch (e) { console.error("pagos: revisión", e instanceof Error ? e.message : e); }
  }
  for (const sub of subs) {
    try { await syncSubscription(sub); } catch (e) { console.error("pagos: revisión", e instanceof Error ? e.message : e); }
  }
}
