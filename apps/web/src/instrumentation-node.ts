import { reconcile } from "@/lib/billing";

/** Cada 30 minutos revisa pagos cuyo aviso se pudo perder mientras el sitio estuvo apagado. */
export function startBillingReconcile() {
  if (process.env.NODE_ENV !== "production") return;
  const run = () => reconcile().catch((e) => console.error("pagos: revisión", e));
  setTimeout(run, 30_000).unref();
  setInterval(run, 30 * 60_000).unref();
}
