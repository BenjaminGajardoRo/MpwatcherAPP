"use client";

import { useActionState, useEffect, useState } from "react";
import { CheckCircle2, Loader2, RotateCw } from "lucide-react";
import { resendConfirmation, type ResendState } from "./actions";

const COOLDOWN = 60;

/** Reenvío del correo de confirmación con espera entre envíos. */
export function ResendForm({ askEmail = false, label = "Reenviar correo" }: { askEmail?: boolean; label?: string }) {
  const [state, action, pending] = useActionState<ResendState, FormData>(resendConfirmation, {});
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (state.ok) setWait(COOLDOWN);
  }, [state]);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  return (
    <form action={action} className="space-y-3">
      {askEmail && (
        <div>
          <label htmlFor="resend-email" className="label">Correo con el que te registraste</label>
          <input id="resend-email" name="email" type="email" autoComplete="email" required className="input" />
        </div>
      )}
      <button className="btn-secondary w-full" disabled={pending || wait > 0}>
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <RotateCw className="size-4" aria-hidden />}
        {wait > 0 ? `Puedes reenviar en ${wait} s` : label}
      </button>
      {state.ok && (
        <p role="status" className="flex items-center justify-center gap-1.5 text-sm text-success">
          <CheckCircle2 className="size-4" aria-hidden /> Te enviamos un nuevo correo.
        </p>
      )}
      {state.error && <p role="alert" className="text-center text-sm text-danger">{state.error}</p>}
    </form>
  );
}
