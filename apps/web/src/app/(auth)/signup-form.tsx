"use client";

import Link from "next/link";
import { AuthForm } from "./auth-form";
import { signUp } from "./actions";

export function SignupForm() {
  return (
    <AuthForm action={signUp} submitLabel="Crear cuenta">
      {(f) => (
        <>
          <div>
            <label className="label" htmlFor="full_name">Nombre y apellido</label>
            <input className="input" id="full_name" name="full_name" autoComplete="name" required defaultValue={f.full_name} />
          </div>
          <div>
            <label className="label" htmlFor="company_name">Empresa</label>
            <input className="input" id="company_name" name="company_name" autoComplete="organization" required defaultValue={f.company_name} />
          </div>
          <div>
            <label className="label" htmlFor="email">Correo electrónico</label>
            <input className="input" id="email" name="email" type="email" autoComplete="email" required defaultValue={f.email} />
          </div>
          <div>
            <label className="label" htmlFor="password">Contraseña</label>
            <input className="input" id="password" name="password" type="password" autoComplete="new-password" required minLength={8} aria-describedby="pw-hint" />
            <p id="pw-hint" className="hint">Mínimo 8 caracteres, con letras y números.</p>
          </div>
          <label className="flex items-start gap-2 text-sm text-neutral-700">
            <input type="checkbox" name="terms" className="mt-1 size-4 accent-primary-700" required />
            <span>
              He leído y acepto los{" "}
              <Link href="/legal/terminos" target="_blank" className="text-primary-700 underline underline-offset-2">Términos y condiciones</Link>{" "}
              y la{" "}
              <Link href="/legal/privacidad" target="_blank" className="text-primary-700 underline underline-offset-2">Política de privacidad</Link>.
            </span>
          </label>
        </>
      )}
    </AuthForm>
  );
}
