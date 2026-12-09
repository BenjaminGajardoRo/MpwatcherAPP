import { NextResponse } from "next/server";
import { analyzeBases, BASES_PROMPT_VERSION } from "@/lib/agent/bases";
import { track } from "@/lib/analytics";
import { createAdminClient, createClient, getSession } from "@/lib/supabase/server";

export const maxDuration = 120;

const MAX_FILES = 3;
const MAX_TOTAL = 15 * 1024 * 1024; // límite de datos en línea de Gemini (~20 MB con la codificación)
const ALLOWED = ["application/pdf"];

/** Recibe las bases en PDF, las analiza con IA y guarda solo el checklist (los PDF no se almacenan). */
export async function POST(req: Request, { params }: { params: Promise<{ codigo: string }> }) {
  const codigo = decodeURIComponent((await params).codigo).toUpperCase();
  const db = await createClient();
  const { user, org } = await getSession();
  if (!user || !org) return NextResponse.json({ error: "Debes iniciar sesión." }, { status: 401 });

  const form = await req.formData().catch(() => null);
  const files = (form?.getAll("files") ?? []).filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return NextResponse.json({ error: "Adjunta al menos un PDF de las bases." }, { status: 400 });
  if (files.length > MAX_FILES) return NextResponse.json({ error: `Máximo ${MAX_FILES} archivos por análisis.` }, { status: 400 });
  if (files.some((f) => !ALLOWED.includes(f.type))) return NextResponse.json({ error: "Solo se aceptan archivos PDF." }, { status: 400 });
  if (files.reduce((a, f) => a + f.size, 0) > MAX_TOTAL) return NextResponse.json({ error: "Los archivos superan los 15 MB en total." }, { status: 400 });

  const { data: tender } = await db.rpc("tool_tender_detail", { p_codigo: codigo });
  if (!tender || tender.error) return NextResponse.json({ error: "Licitación no encontrada." }, { status: 404 });

  const { data: quota } = await db.rpc("consume_quota", { p_metric: "bases_analysis" });
  if (!quota?.allowed) {
    return NextResponse.json({ error: `Usaste los ${quota?.limit ?? 0} análisis de bases de tu plan este mes.` }, { status: 429 });
  }

  const admin = createAdminClient();
  const { data: run } = await admin.from("agent_runs")
    .insert({ org_id: org.id, user_id: user.id, kind: "bases", trigger: codigo }).select("id").single();

  try {
    const payload = await Promise.all(files.map(async (f) => ({ mime: f.type, data: Buffer.from(await f.arrayBuffer()).toString("base64") })));
    const contexto = JSON.stringify({ codigo, nombre: tender.nombre, organismo: tender.organismo, tipo: tender.tipo, cierre: tender.fecha_cierre, monto_estimado: tender.monto_estimado });
    const { data, model, usage } = await analyzeBases(payload, contexto);

    const { error } = await admin.from("tender_checklists").upsert(
      {
        org_id: org.id, tender_codigo: codigo, data: { ...data, prompt: BASES_PROMPT_VERSION }, model, created_by: user.id,
        files: files.map((f) => ({ nombre: f.name, bytes: f.size })), progress: {},
      },
      { onConflict: "org_id,tender_codigo" },
    );
    if (error) throw new Error(error.message);
    await admin.from("agent_runs").update({
      status: "ok", model, finished_at: new Date().toISOString(),
      tokens_in: usage?.promptTokenCount ?? 0, tokens_out: usage?.candidatesTokenCount ?? 0,
    }).eq("id", run?.id);
    track("bases_analysis", { userId: user.id, props: { archivos: files.length, model } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("bases", e);
    await admin.from("agent_runs").update({ status: "error", error: String(e).slice(0, 500), finished_at: new Date().toISOString() }).eq("id", run?.id);
    const busy = String(e).includes(" 429");
    return NextResponse.json(
      { error: busy ? "El servicio de IA alcanzó su límite por ahora. Intenta más tarde." : "No pudimos analizar las bases. Revisa que el PDF tenga texto legible e intenta nuevamente." },
      { status: busy ? 503 : 500 },
    );
  }
}
