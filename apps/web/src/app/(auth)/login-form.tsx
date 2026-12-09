"use client";

import Link from "next/link";
import { AuthForm } from "./auth-form";
import { signIn } from "./actions";

export function LoginForm({ next }: { next?: string }) {
  return (
    <AuthForm action={signIn} submitLabel="Ingresar">
      {(f) => (
        <>
          <input type="hidden" name="next" value={next ?? ""} />
          <div>
            <label className="label" htmlFor="email">Correo electrónico</label>
            <input className="input" id="email" name="email" type="email" autoComplete="email" required defaultValue={f.email} />
          </div>
          <div>
            <label className="label" htmlFor="password">Contraseña</label>
            <input className="input" id="password" name="password" type="password" autoComplete="current-password" required />
            <p className="mt-2 text-right text-sm"><Link href="/recuperar" className="text-primary-700 hover:underline">¿Olvidaste tu contraseña?</Link></p>
          </div>
        </>
      )}
    </AuthForm>
  );
}
