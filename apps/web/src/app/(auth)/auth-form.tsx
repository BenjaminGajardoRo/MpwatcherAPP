"use client";

import { useActionState } from "react";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import type { AuthState } from "./actions";

export function AuthForm({
  action,
  submitLabel,
  children,
}: {
  action: (state: AuthState, formData: FormData) => Promise<AuthState>;
  submitLabel: string;
  children: (fields: Record<string, string>) => React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  if (state.message) {
    return (
      <div role="status" className="flex gap-3 rounded-md border border-success/30 bg-success-50 p-4 text-sm text-success">
        <CheckCircle2 className="size-5 shrink-0" aria-hidden /> {state.message}
      </div>
    );
  }
  return (
    <form action={formAction} className="space-y-4" noValidate>
      {state.error && (
        <div role="alert" className="flex gap-2 rounded-md border border-danger/30 bg-danger-50 p-3 text-sm text-danger">
          <AlertCircle className="size-4 shrink-0 translate-y-0.5" aria-hidden /> {state.error}
        </div>
      )}
      {children(state.fields ?? {})}
      <button type="submit" className="btn-primary w-full py-3" disabled={pending}>
        {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} {submitLabel}
      </button>
    </form>
  );
}
