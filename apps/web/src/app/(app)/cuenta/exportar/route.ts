import { NextResponse } from "next/server";
import { track } from "@/lib/analytics";
import { createClient } from "@/lib/supabase/server";

/** Derecho de acceso y portabilidad: descarga de todos los datos del usuario en JSON. */
export async function GET() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const [{ data, error }, { data: pagos, error: pagosError }] = await Promise.all([
    supabase.rpc("export_my_data"),
    supabase.from("payments").select("plan_code, amount, status, paid_at"),
  ]);
  if (error || pagosError) return NextResponse.json({ error: "No pudimos generar la exportación" }, { status: 500 });

  track("data_export", { userId: claims.claims.sub });
  const fecha = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify({ ...data, pagos }, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="mpwatcher-mis-datos-${fecha}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
