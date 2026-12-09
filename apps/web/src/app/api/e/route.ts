import { NextResponse, type NextRequest } from "next/server";
import { privacySignal, track } from "@/lib/analytics";
import { createClient } from "@/lib/supabase/server";

/** Recibe vistas de página del navegador. Responde siempre 204 (no bloquea nada). */
export async function POST(request: NextRequest) {
  const none = new NextResponse(null, { status: 204 });
  if (privacySignal(request.headers)) return none;

  const body = await request.json().catch(() => null);
  const path = typeof body?.p === "string" ? body.p.split("?")[0].slice(0, 200) : null;
  if (!path?.startsWith("/")) return none;

  // Solo el dominio de origen, y nunca el propio sitio
  let referrer: string | null = null;
  try {
    const host = typeof body?.r === "string" && body.r ? new URL(body.r).hostname : null;
    referrer = host && host !== request.nextUrl.hostname ? host : null;
  } catch {
    referrer = null;
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  track("pageview", { userId: data?.claims?.sub ?? null, path, referrer });
  return none;
}
