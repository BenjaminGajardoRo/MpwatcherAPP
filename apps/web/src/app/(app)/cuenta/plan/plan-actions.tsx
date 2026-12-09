"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { cancelPlan, changePlan, startSubscription, type BillingResult } from "./actions";

type Mode = "buy" | "upgrade" | "switch" | "cancel";

export function PlanAction({ mode, plan, label, detail, defaultOpen = false }: { mode: Mode; plan?: string; label: string; detail: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const [result, setResult] = useState<BillingResult>({});
  const [pending, start] = useTransition();

  const run = () => start(async () => {
    const r = mode === "buy" ? await startSubscription(plan!) : mode === "cancel" ? await cancelPlan() : await changePlan(plan!);
    setResult(r);
    if (r.url) window.location.assign(r.url);
  });

  if (result.ok) return <p role="status" className="text-sm text-success">{result.ok}</p>;
  // Contratar: un solo clic y va a Mercado Pago
  if (mode === "buy") {
    return (
      <div className="space-y-2">
        <button type="button" className="btn-primary w-full" disabled={pending || !!result.url} onClick={run}>
          {(pending || result.url) && <Loader2 className="size-4 animate-spin" aria-hidden />} {pending || result.url ? "Abriendo Mercado Pago…" : label}
        </button>
        <p className="text-xs text-muted">{detail}</p>
        {result.error && <p role="alert" className="text-sm text-danger">{result.error}</p>}
      </div>
    );
  }
  if (!open) return <button type="button" className={mode === "cancel" ? "btn-ghost text-danger" : "btn-primary w-full"} onClick={() => setOpen(true)}>{label}</button>;
  return (
    <div className="space-y-3 rounded-md bg-neutral-50 p-4 text-sm">
      <p>{detail}</p>
      {result.error && <p role="alert" className="text-danger">{result.error}</p>}
      <div className="flex gap-2">
        <button type="button" className={mode === "cancel" ? "btn-secondary text-danger" : "btn-primary"} disabled={pending || !!result.url} onClick={run}>
          {(pending || result.url) && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {mode === "cancel" ? "Sí, cancelar renovación" : mode === "switch" ? "Confirmar cambio" : "Ir a Mercado Pago"}
        </button>
        <button type="button" className="btn-ghost" disabled={pending} onClick={() => setOpen(false)}>Volver</button>
      </div>
    </div>
  );
}
