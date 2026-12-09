"use client";

import { AuthForm } from "./auth-form";
import { requestReset, resetPassword } from "./actions";

export function RequestResetForm() {
  return (
    <AuthForm action={requestReset} submitLabel="Enviar enlace">
      {(f) => (
        <div>
          <label className="label" htmlFor="email">Correo electrónico</label>
          <input className="input" id="email" name="email" type="email" autoComplete="email" required defaultValue={f.email} />
        </div>
      )}
    </AuthForm>
  );
}

export function ResetPasswordForm() {
  return (
    <AuthForm action={resetPassword} submitLabel="Guardar contraseña">
      {() => (
        <>
          <div>
            <label className="label" htmlFor="password">Contraseña nueva</label>
            <input className="input" id="password" name="password" type="password" autoComplete="new-password" minLength={8} required />
            <p className="mt-1 text-xs text-muted">Mínimo 8 caracteres, con letras y números.</p>
          </div>
          <div>
            <label className="label" htmlFor="password2">Repite la contraseña</label>
            <input className="input" id="password2" name="password2" type="password" autoComplete="new-password" minLength={8} required />
          </div>
        </>
      )}
    </AuthForm>
  );
}
