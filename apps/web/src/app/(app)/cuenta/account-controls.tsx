"use client";

import { useActionState, useState, useTransition } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { deleteAccount, setAnalyticsOptOut, type DeleteState } from "./actions";

export function AnalyticsToggle({ optedOut }: { optedOut: boolean }) {
  const [value, setValue] = useState(!optedOut);
  const [pending, start] = useTransition();
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input
        type="checkbox"
        className="mt-1 size-4 accent-primary-700"
        checked={value}
        disabled={pending}
        onChange={(e) => {
          const on = e.target.checked;
          setValue(on);
          start(() => setAnalyticsOptOut(!on));
        }}
      />
      <span className="text-sm">
        <span className="font-medium text-neutral-900">Permitir analítica de uso</span>
        <span className="block text-muted">
          Nos ayuda a saber qué funciones se usan. No usa cookies ni registra tu IP. Puedes desactivarla cuando quieras.
        </span>
      </span>
    </label>
  );
}

export function DeleteAccountForm() {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<DeleteState, FormData>(deleteAccount, {});
  if (!open) {
    return (
      <button type="button" className="btn border border-danger/40 bg-surface text-danger hover:bg-danger-50" onClick={() => setOpen(true)}>
        Eliminar mi cuenta
      </button>
    );
  }
  return (
    <form action={action} className="space-y-3 rounded-md border border-danger/30 bg-danger-50 p-4">
      <p className="flex gap-2 text-sm text-danger">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        Se eliminarán de forma permanente tu cuenta, tu empresa, tus perfiles de búsqueda y tu seguimiento. Esta acción no se puede deshacer.
      </p>
      <label className="block text-sm">
        <span className="text-neutral-900">Escribe <strong>ELIMINAR</strong> para confirmar</span>
        <input name="confirm" className="input mt-1 max-w-xs" autoComplete="off" required />
      </label>
      {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      <div className="flex gap-2">
        <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancelar</button>
        <button className="btn bg-danger text-white hover:bg-danger/90" disabled={pending}>
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} Eliminar definitivamente
        </button>
      </div>
    </form>
  );
}
