import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { reconcile, syncPayment } from "@/lib/billing";
import { formatCLP, formatDate, formatDateTime } from "@/lib/format";
import { LEGAL } from "@/lib/legal";
import { paymentsEnabled } from "@/lib/mercadopago";
import { createAdminClient, getSession } from "@/lib/supabase/server";
import { PlanAction } from "./plan-actions";

export const metadata: Metadata = { title: "Plan y pagos" };

const ESTADO: Record<string, string> = {
  approved: "Pagado", rejected: "Rechazado", pending: "Pendiente", in_process: "En revisión", refunded: "Devuelto", charged_back: "Contracargo", cancelled: "Anulado",
};
const RANK: Record<string, number> = { free: 0, pro: 1, team: 2 };
type Plan = { code: string; name: string; price_clp: number; limits: Record<string, number> };

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ pago?: string; contratar?: string; payment_id?: string }> }) {
  const { pago, contratar, payment_id: paymentId } = await searchParams;
  const { supabase, user, org } = await getSession();
  if (!user || !org) return null;
  const enabled = paymentsEnabled();
  if (enabled && pago) {
    // Al volver de Mercado Pago: el número solo sirve para preguntar, nunca como prueba de pago
    if (paymentId && /^\d{1,20}$/.test(paymentId)) await syncPayment(paymentId).catch(() => undefined);
    await reconcile(org.id).catch(() => undefined);
  }

  const admin = createAdminClient();
  const [{ data: plans }, { data: vigente }, { data: sub }, { data: payments }, { data: me }] = await Promise.all([
    supabase.from("plans").select("code, name, price_clp, limits").gt("price_clp", 0).order("sort_order"),
    supabase.rpc("my_plan"),
    supabase.from("subscriptions").select("plan_code, status, current_period_end, provider_sub_id, trial_ends_at").eq("org_id", org.id).maybeSingle(),
    supabase.from("payments").select("id, plan_code, amount, status, paid_at, created_at").eq("org_id", org.id).order("created_at", { ascending: false }).limit(24),
    supabase.from("memberships").select("role").eq("org_id", org.id).eq("user_id", user.id).maybeSingle(),
  ]);
  const [{ data: billing }, { data: processing }] = await Promise.all([
    sub?.provider_sub_id
      ? admin.from("billing_checkouts").select("plan_code").eq("provider_sub_id", sub.provider_sub_id).eq("org_id", org.id).maybeSingle()
      : Promise.resolve({ data: null }),
    admin.from("billing_checkouts").select("id").eq("org_id", org.id).eq("status", "authorized").neq("provider_sub_id", sub?.provider_sub_id ?? "").gt("created_at", new Date(Date.now() - 2 * 86400_000).toISOString()).limit(1),
  ]);
  const current = (vigente as string | null) ?? "free";
  const name = (c: string) => (plans as Plan[] | null)?.find((p) => p.code === c)?.name ?? c;
  const renews = sub?.status === "active" && current !== "free" && !!sub.provider_sub_id;
  const ending = sub?.status === "canceled" && current !== "free";
  const nextPlan = billing?.plan_code ?? current;
  const owner = me?.role === "owner";
  const trial = sub?.status === "trialing" && current !== "free" ? sub.trial_ends_at : null;

  return (
    <>
      <Link href="/cuenta" className="inline-flex items-center gap-1 text-sm text-primary-700 hover:underline"><ArrowLeft className="size-4" aria-hidden /> Mi cuenta</Link>
      <h1 className="mt-4 font-display text-2xl font-bold text-primary-950 md:text-3xl">Plan y pagos</h1>
      <p className="mt-1 text-sm text-neutral-700">
        {current === "free" ? <>No tienes un plan vigente. Contrata uno para seguir usando MPWatcher; tus datos se conservan.</> : <>Tu plan es <strong>{name(current)}</strong>{trial && <>, en prueba gratis hasta el {formatDate(trial)}</>}.</>}
        {renews && <> Próximo cobro: {formatDate(sub!.current_period_end)}{nextPlan !== current && <>, ya como plan {name(nextPlan)}</>}.</>}
        {ending && <> Cancelaste la renovación: lo mantienes hasta el {formatDate(sub!.current_period_end)}.</>}
      </p>
      {!!processing?.length && (
        <p role="status" className="mt-4 rounded-md bg-warning-50 p-3 text-sm text-neutral-800">
          Mercado Pago está confirmando tu pago. Puede tardar hasta una hora; tu plan se activa solo cuando se aprueba.
        </p>
      )}
      {pago && !processing?.length && current === "free" && (
        <p role="status" className="mt-4 rounded-md bg-neutral-50 p-3 text-sm text-neutral-800">Aún no recibimos un pago aprobado. Si ya pagaste, actualiza esta página en unos minutos.</p>
      )}
      {!enabled && <p className="mt-4 rounded-md bg-neutral-50 p-3 text-sm text-neutral-800">Los planes pagados estarán disponibles próximamente.</p>}
      {enabled && !owner && <p className="mt-4 text-sm text-muted">Solo el dueño de la cuenta puede cambiar el plan.</p>}

      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {((plans ?? []) as Plan[]).map((p) => {
          const paid = p.price_clp > 0;
          const price = formatCLP(p.price_clp);
          const up = RANK[p.code] > RANK[current];
          return (
            <section key={p.code} className={`card flex flex-col p-5 ${p.code === current || contratar === p.code ? "border-2 border-primary-700" : ""}`}>
              <h2 className="font-display text-lg font-bold text-primary-950">{p.name}</h2>
              <p className="mt-1"><span className="tabular font-display text-2xl font-bold">{paid ? price : "$0"}</span>{paid && <span className="text-sm text-muted"> /mes, IVA incluido</span>}</p>
              <ul className="mt-3 flex-1 space-y-1 text-sm text-neutral-700">
                <li>{p.limits.profiles} perfiles de búsqueda</li>
                <li>{p.limits.saved === -1 ? "Seguimiento sin límite" : `${p.limits.saved} licitaciones en seguimiento`}</li>
                <li>{p.limits.chat_messages} mensajes al asistente por mes</li>
                <li>{p.limits.bases_analysis} análisis de bases por mes</li>
                {p.code === "team" && <li>Competidores clave y rastreo de competencia</li>}
              </ul>
              <div className="mt-4">
                {p.code === current && <p className="mb-2 text-sm font-medium text-primary-800">Tu plan actual</p>}
                {enabled && owner && paid && !processing?.length && (
                  current === "free" || trial || (ending && p.code === current) ? (
                    <PlanAction mode="buy" plan={p.code} label={ending ? "Reactivar" : `Contratar ${p.name}`}
                      detail={ending ? `Volverás a pagar ${price} al mes desde el ${formatDate(sub!.current_period_end)}.` : trial ? `Se cobran ${price} ahora y cada mes, hasta que canceles. No pierdes los días de prueba: tu primer mes parte el ${formatDate(trial)}. Pagas en el sitio de Mercado Pago.` : `Se cobrarán ${price} ahora y cada mes, hasta que canceles. Pagas en el sitio de Mercado Pago.`} />
                  ) : renews && p.code !== current && up ? (
                    <PlanAction mode="upgrade" defaultOpen={contratar === p.code} plan={p.code} label={`Subir a ${p.name}`}
                      detail={`Pagas ahora solo la diferencia por los días que quedan (mínimo $1.000). Desde el próximo cobro serán ${price} al mes.`} />
                  ) : renews && nextPlan !== p.code ? (
                    <PlanAction mode="switch" defaultOpen={contratar === p.code} plan={p.code} label={p.code === current ? "Mantener este plan" : `Bajar a ${p.name}`}
                      detail={`Desde tu próximo cobro pagarás ${price} al mes.`} />
                  ) : null
                )}
              </div>
            </section>
          );
        })}
      </div>

      {enabled && owner && renews && (
        <div className="mt-6">
          <PlanAction mode="cancel" label="Cancelar renovación" detail={`No se harán más cobros. Mantienes ${name(current)} hasta el ${formatDate(sub!.current_period_end)} y luego ya no podrás usar el panel ni el asistente hasta que vuelvas a contratar. Tus datos se conservan.`} />
        </div>
      )}

      <section className="card mt-8 p-5">
        <h2 className="font-semibold text-neutral-900">Pagos</h2>
        {payments?.length ? (
          <ul className="mt-3 divide-y divide-border text-sm">
            {payments.map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2.5">
                <span>{formatDateTime(p.paid_at ?? p.created_at)} · {name(p.plan_code)}</span>
                <span className="tabular">{formatCLP(p.amount)} · {ESTADO[p.status] ?? p.status}</span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-sm text-muted">Aún no hay pagos.</p>}
        <p className="mt-4 text-xs text-muted">
          Mercado Pago procesa el pago y te envía el comprobante. Tienes 10 días desde el primer pago para arrepentirte: revisa la{" "}
          <Link href={LEGAL.reembolsos.href} className="text-primary-700 underline">política de cancelación y reembolsos</Link>.
        </p>
      </section>
    </>
  );
}
