import "server-only";
import crypto from "node:crypto";

/** Cliente mínimo de la API de Mercado Pago (REST). El token solo vive en el servidor. */
const BASE = process.env.MERCADOPAGO_API_URL || "https://api.mercadopago.com";

/** Los pagos se ofrecen solo si están las dos claves: la de cobro y la que valida los avisos. */
export const paymentsEnabled = () => !!process.env.MERCADOPAGO_ACCESS_TOKEN && !!process.env.MERCADOPAGO_WEBHOOK_SECRET;

export class MercadoPagoError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function call<T>(method: "GET" | "POST" | "PUT", path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.MERCADOPAGO_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
      ...(method === "GET" ? {} : { "X-Idempotency-Key": idempotencyKey ?? crypto.randomUUID() }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new MercadoPagoError(res.status, `Mercado Pago ${method} ${path.split("?")[0]} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

export type Preapproval = {
  id: string; status: string; init_point?: string; external_reference?: string; next_payment_date?: string;
  preapproval_plan_id?: string; date_created?: string;
  auto_recurring?: { transaction_amount?: number; currency_id?: string };
};
export type Invoice = { id: string | number; preapproval_id?: string; payment?: { id?: string | number; status?: string } | null };
export type Payment = {
  id: string | number; status: string; transaction_amount: number; currency_id: string; date_approved?: string | null; external_reference?: string | null;
};

const id = (v: string | number) => encodeURIComponent(String(v));

export const mp = {
  /** Enlace de pago propio de una compra: el cliente entra con su cuenta, sin escribir correo aquí. */
  createLink: (b: { ref: string; reason: string; amount: number; backUrl: string; startInDays?: number }) =>
    call<{ id: string; init_point?: string }>("POST", "/preapproval_plan", {
      reason: b.reason,
      external_reference: b.ref,
      back_url: b.backUrl,
      auto_recurring: {
        frequency: 1, frequency_type: "months", transaction_amount: b.amount, currency_id: "CLP",
        // Si aún queda tiempo pagado, el primer cobro parte cuando termina
        ...(b.startInDays ? { free_trial: { frequency: b.startInDays, frequency_type: "days" } } : {}),
      },
    }, b.ref),
  closeLink: (plan: string) => call("PUT", `/preapproval_plan/${id(plan)}`, { status: "cancelled" }),
  setLinkAmount: (plan: string, amount: number) =>
    call("PUT", `/preapproval_plan/${id(plan)}`, { auto_recurring: { frequency: 1, frequency_type: "months", transaction_amount: amount, currency_id: "CLP" } }),
  listByLink: async (plan: string) => (await call<{ results?: Preapproval[] }>("GET", `/preapproval/search?preapproval_plan_id=${id(plan)}&limit=50`)).results ?? [],
  getSubscription: (sub: string) => call<Preapproval>("GET", `/preapproval/${id(sub)}`),
  cancelSubscription: (sub: string) => call<Preapproval>("PUT", `/preapproval/${id(sub)}`, { status: "cancelled" }),
  setAmount: (sub: string, amount: number, reason: string) =>
    call<Preapproval>("PUT", `/preapproval/${id(sub)}`, { reason, auto_recurring: { transaction_amount: amount, currency_id: "CLP" } }),
  getInvoice: (inv: string) => call<Invoice>("GET", `/authorized_payments/${id(inv)}`),
  // Mercado Pago rechaza "limit" aquí: entrega páginas de 12 y se avanza con "offset"
  listInvoices: async (sub: string) => {
    const all: Invoice[] = [];
    for (let page = 0; page < 20; page++) {
      const r = await call<{ results?: Invoice[]; paging?: { total?: number } }>("GET", `/authorized_payments/search?preapproval_id=${id(sub)}&offset=${all.length}`);
      if (!r.results?.length) break;
      all.push(...r.results);
      if (all.length >= (r.paging?.total ?? 0)) break;
    }
    return all;
  },
  getPayment: (p: string | number) => call<Payment>("GET", `/v1/payments/${id(p)}`),
  /** Pago único (Checkout Pro): se usa para cobrar la diferencia al subir de plan. */
  createPreference: (b: { ref: string; title: string; amount: number; backUrl: string; notificationUrl: string }) =>
    call<{ id: string; init_point: string }>("POST", "/checkout/preferences", {
      items: [{ id: b.ref, title: b.title, quantity: 1, unit_price: b.amount, currency_id: "CLP" }],
      external_reference: b.ref,
      back_urls: { success: b.backUrl, pending: b.backUrl, failure: b.backUrl },
      notification_url: b.notificationUrl,
      // Solo tarjeta y saldo: un pago en efectivo tardío llegaría cuando la diferencia ya cambió
      payment_methods: { excluded_payment_types: [{ id: "ticket" }, { id: "atm" }] },
      expires: true,
      expiration_date_to: new Date(Date.now() + 2 * 3600_000).toISOString(),
    }, b.ref),
};

/** Solo se redirige a páginas de Mercado Pago, aunque la respuesta viniera alterada. */
export function safeCheckoutUrl(url: string | undefined): string | null {
  try {
    const u = new URL(url ?? "");
    const ok = /(^|\.)mercadopago\.(cl|com)$/.test(u.hostname) && u.protocol === "https:";
    return ok || (process.env.MERCADOPAGO_API_URL?.startsWith("http://localhost:") && u.hostname === "localhost") ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Verifica que el aviso lo firmó Mercado Pago (HMAC-SHA256 de "id:…;request-id:…;ts:…;"). */
export function validSignature(h: { signature: string | null; requestId: string | null; dataId: string | null }): boolean {
  const secret = process.env.MERCADOPAGO_WEBHOOK_SECRET;
  if (!secret || !h.signature || !h.dataId) return false;
  const parts = Object.fromEntries(h.signature.split(",").map((p) => p.split("=").map((x) => x.trim())).filter((p) => p.length === 2));
  if (!/^\d+$/.test(parts.ts ?? "") || !/^[0-9a-f]{64}$/i.test(parts.v1 ?? "")) return false;
  const received = Buffer.from(parts.v1, "hex");
  // El id puede llegar con mayúsculas y firmarse en minúsculas
  return [h.dataId, h.dataId.toLowerCase()].some((d) => {
    const manifest = `id:${d};${h.requestId ? `request-id:${h.requestId};` : ""}ts:${parts.ts};`;
    return crypto.timingSafeEqual(crypto.createHmac("sha256", secret).update(manifest).digest(), received);
  });
}
