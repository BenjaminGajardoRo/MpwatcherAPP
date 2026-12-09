/** Cada 30 minutos revisa pagos cuyo aviso se pudo perder mientras el sitio estuvo apagado. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  const { reconcile } = await import("@/lib/billing");
  const run = () => reconcile().catch((e) => console.error("pagos: revisión", e));
  setTimeout(run, 30_000).unref();
  setInterval(run, 30 * 60_000).unref();
}
