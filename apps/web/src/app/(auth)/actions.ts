"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { track } from "@/lib/analytics";
import { isPaidPlan, PLAN_COOKIE } from "@/lib/plans";
import { safePath } from "@/lib/safe-redirect";
import { LEGAL } from "@/lib/legal";

export type AuthState = { error?: string; message?: string; fields?: Record<string, string> };

const loginSchema = z.object({
  email: z.string().trim().email("Ingresa un correo válido."),
  password: z.string().min(1, "Ingresa tu contraseña."),
  next: z.string().optional(),
});

export async function signIn(_: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message, fields: { email: String(formData.get("email") ?? "") } };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: parsed.data.email, password: parsed.data.password });
  if (error) {
    const msg =
      error.code === "email_not_confirmed"
        ? "Debes confirmar tu correo antes de ingresar. Revisa tu bandeja de entrada."
        : "Correo o contraseña incorrectos.";
    return { error: msg, fields: { email: parsed.data.email } };
  }
  redirect(safePath(parsed.data.next));
}

const newPassword = z
  .string()
  .min(8, "La contraseña debe tener al menos 8 caracteres.")
  .regex(/[A-Za-z]/, "La contraseña debe incluir letras.")
  .regex(/\d/, "La contraseña debe incluir números.");

const signupSchema = z.object({
  full_name: z.string().trim().min(2, "Ingresa tu nombre."),
  company_name: z.string().trim().min(2, "Ingresa el nombre de tu empresa."),
  email: z.string().trim().email("Ingresa un correo válido."),
  password: newPassword,
  terms: z.literal("on", { message: "Debes aceptar los Términos y condiciones y la Política de privacidad para crear la cuenta." }),
});

// La pone /auth/confirm al abrir el enlace: sin ella, una sesión abierta no basta para cambiar la contraseña
const RECOVERY_COOKIE = "mpw_recovery";
const PENDING_COOKIE = "mpw_pending_email";

/** URL a la que lleva el enlace del correo (debe estar en la lista de redirecciones de Supabase Auth). */
async function confirmUrl(next = "/perfiles/nuevo") {
  // El encabezado Origin lo manda el navegador: solo se acepta un equipo local en desarrollo
  const origin = (await headers()).get("origin") ?? "";
  const local = process.env.NODE_ENV !== "production" && /^http:\/\/localhost:\d+$/.test(origin);
  return `${local ? origin : (process.env.NEXT_PUBLIC_SITE_URL || origin)}/auth/confirm?next=${next}`;
}

/** Envía el enlace para crear una contraseña nueva. La respuesta es igual exista o no la cuenta. */
export async function requestReset(_: AuthState, formData: FormData): Promise<AuthState> {
  const email = z.string().trim().email("Ingresa un correo válido.").safeParse(formData.get("email"));
  if (!email.success) return { error: email.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email.data, { redirectTo: await confirmUrl("/restablecer") });
  // El límite de envíos solo ocurre con cuentas reales: no se informa, para no revelar quién está registrado
  if (error) console.error("requestReset", error.code ?? error.status);
  return { message: "Si existe una cuenta con ese correo, te enviamos un enlace para crear una contraseña nueva. Revisa también el spam. Si no llega, espera unos minutos y pídelo de nuevo." };
}

/** Guarda la contraseña nueva (requiere la sesión que abre el enlace del correo). */
export async function resetPassword(_: AuthState, formData: FormData): Promise<AuthState> {
  const pass = newPassword.safeParse(formData.get("password"));
  if (!pass.success) return { error: pass.error.issues[0].message };
  if (formData.get("password") !== formData.get("password2")) return { error: "Las contraseñas no coinciden." };
  const jar = await cookies();
  if (!jar.get(RECOVERY_COOKIE)) return { error: "El enlace venció. Pide uno nuevo en «¿Olvidaste tu contraseña?»." };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: pass.data });
  if (error) {
    return {
      error: error.code === "same_password" ? "Usa una contraseña distinta de la anterior."
        : "No pudimos guardar la contraseña. Pide un enlace nuevo e intenta otra vez.",
    };
  }
  jar.delete(RECOVERY_COOKIE);
  await supabase.auth.signOut({ scope: "others" }); // cierra las demás sesiones abiertas
  redirect("/panel");
}

export async function signUp(_: AuthState, formData: FormData): Promise<AuthState> {
  const raw = Object.fromEntries(formData) as Record<string, string>;
  const fields = { full_name: raw.full_name ?? "", company_name: raw.company_name ?? "", email: raw.email ?? "" };
  const parsed = signupSchema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0].message, fields };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      emailRedirectTo: await confirmUrl(),
      data: {
        full_name: parsed.data.full_name,
        company_name: parsed.data.company_name,
        // versiones aceptadas: el trigger de alta las registra en legal_acceptances
        terms_version: LEGAL.terminos.version,
        privacy_version: LEGAL.privacidad.version,
      },
    },
  });
  if (error) {
    const msg =
      error.code === "over_email_send_rate_limit"
        ? "Se alcanzó el límite de correos por hora. Intenta nuevamente en unos minutos."
        : error.code === "user_already_exists"
          ? "Ya existe una cuenta con ese correo."
          : error.message;
    return { error: msg, fields };
  }
  track("signup", { userId: data.user?.id });
  if (data.session) {
    const plan = (await cookies()).get(PLAN_COOKIE)?.value;
    redirect(isPaidPlan(plan) ? `/contratar/${plan}` : "/perfiles/nuevo");
  }
  // El correo se guarda en una cookie temporal (no en la URL) para mostrarlo y permitir reenviar
  (await cookies()).set(PENDING_COOKIE, parsed.data.email, { httpOnly: true, sameSite: "lax", secure: true, maxAge: 60 * 60 * 24, path: "/" });
  redirect("/registro/revisa-tu-correo");
}

export type ResendState = { ok?: boolean; error?: string };

/** Reenvía el correo de confirmación (al correo pendiente o al que se ingrese). */
export async function resendConfirmation(_: ResendState, formData: FormData): Promise<ResendState> {
  const jar = await cookies();
  const email = z.string().trim().email().safeParse(formData.get("email") ?? jar.get(PENDING_COOKIE)?.value);
  if (!email.success) return { error: "Ingresa un correo válido." };
  const supabase = await createClient();
  const { error } = await supabase.auth.resend({ type: "signup", email: email.data, options: { emailRedirectTo: await confirmUrl() } });
  if (error) {
    return {
      error: /rate|seconds|after/i.test(error.message)
        ? "Ya enviamos un correo hace poco. Espera un minuto antes de pedir otro."
        : "No pudimos reenviar el correo. Revisa que la dirección sea la misma con que te registraste.",
    };
  }
  jar.set(PENDING_COOKIE, email.data, { httpOnly: true, sameSite: "lax", secure: true, maxAge: 60 * 60 * 24, path: "/" });
  return { ok: true };
}
