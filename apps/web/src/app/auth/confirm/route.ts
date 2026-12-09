import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { safePath } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/server";

const OTP_TYPES: EmailOtpType[] = ["email", "signup", "recovery", "invite", "magiclink", "email_change"];

/**
 * Destino de los enlaces de confirmación de correo.
 *  - token_hash (recomendado): funciona aunque el enlace se abra en otro navegador o dispositivo.
 *  - code (PKCE, respaldo): solo funciona en el mismo navegador donde se hizo el registro.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");
  const rawNext = searchParams.get("next") ?? "/perfiles/nuevo";
  const next = safePath(rawNext, "/perfiles/nuevo");
  const recovery = next === "/restablecer"; // va directo al formulario; el alta pasa por la bienvenida

  // Errores que Supabase informa en la propia URL (enlace vencido o ya usado)
  const supaError = searchParams.get("error_code") ?? searchParams.get("error");
  if (supaError) return NextResponse.redirect(`${origin}/auth/error?motivo=${supaError === "otp_expired" ? "vencido" : "invalido"}`);

  const supabase = await createClient();
  let failure: string | null = "invalido";

  if (tokenHash && type && OTP_TYPES.includes(type)) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    failure = error ? (/expired|invalid/i.test(error.message) ? "vencido" : "invalido") : null;
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    // Sin el verificador PKCE (otro navegador) el código no se puede canjear
    failure = error ? (/verifier|code challenge/i.test(error.message) ? "otro-navegador" : "vencido") : null;
  }

  if (failure) {
    // ¿Ya está confirmada y con sesión? (p. ej. el enlace se abrió dos veces) → seguir normalmente
    const { data } = await supabase.auth.getClaims();
    if (data?.claims && !recovery) return NextResponse.redirect(`${origin}/auth/confirmado?next=${encodeURIComponent(next)}`);
    return NextResponse.redirect(`${origin}/auth/error?motivo=${failure}`);
  }

  if (recovery) {
    const res = NextResponse.redirect(`${origin}${next}`);
    res.cookies.set("mpw_recovery", "1", { httpOnly: true, sameSite: "lax", secure: true, maxAge: 15 * 60, path: "/" });
    return res;
  }
  const res = NextResponse.redirect(`${origin}/auth/confirmado?next=${encodeURIComponent(next)}`);
  res.cookies.delete("mpw_pending_email");
  return res;
}
