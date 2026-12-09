import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** Fechas clave de una licitación como archivo de calendario (.ics) para Google, Outlook o Apple. */
const esc = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

// "DD-MM-AAAA HH:MM" (hora de Chile) → Date; devuelve null si no es una fecha concreta
function parseChile(s: string): Date | null {
  const m = s.match(/(\d{2})[-/](\d{2})[-/](\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (!m) return null;
  const [, d, mo, y, h = "12", mi = "00"] = m;
  // Chile continental alterna UTC-3 (verano) y UTC-4 (invierno): se elige el que da la misma hora local
  const hhmm = `${h.padStart(2, "0")}:${mi}`;
  const local = `${y}-${mo}-${d}T${hhmm}:00`;
  for (const off of ["-03:00", "-04:00"]) {
    const date = new Date(local + off);
    if (isNaN(date.getTime())) return null;
    if (new Intl.DateTimeFormat("en-GB", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date) === hhmm) return date;
  }
  return new Date(local + "-03:00"); // hora que no existe por el cambio de horario
}

export async function GET(_: Request, { params }: { params: Promise<{ codigo: string }> }) {
  const codigo = decodeURIComponent((await params).codigo).toUpperCase();
  const db = await createClient();
  const [{ data: t }, { data: cl }] = await Promise.all([
    db.rpc("tool_tender_detail", { p_codigo: codigo }),
    db.from("tender_checklists").select("data").eq("tender_codigo", codigo).maybeSingle(),
  ]);
  if (!t || t.error) return NextResponse.json({ error: "Licitación no encontrada" }, { status: 404 });

  const events: { title: string; start: Date; desc: string }[] = [];
  if (t.fecha_cierre) events.push({ title: `Cierre de ofertas: ${t.nombre}`, start: new Date(t.fecha_cierre), desc: "Último plazo para ofertar en Mercado Público." });
  const finPreg = t.fin_preguntas ? parseChile(String(t.fin_preguntas).replace("T", " ").replace(/^(\d{4})-(\d{2})-(\d{2})/, "$3-$2-$1")) : null;
  if (finPreg) events.push({ title: `Fin de preguntas: ${t.nombre}`, start: finPreg, desc: "Último día para hacer preguntas en el foro." });
  if (t.fecha_adjudicacion) events.push({ title: `Adjudicación estimada: ${t.nombre}`, start: new Date(t.fecha_adjudicacion), desc: "" });
  for (const f of (cl?.data?.fechas ?? []) as { hito: string; fecha: string; detalle?: string }[]) {
    const start = parseChile(f.fecha);
    if (start) events.push({ title: `${f.hito}: ${t.nombre}`, start, desc: f.detalle ?? "" });
  }

  const now = stamp(new Date());
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "https://mpwatcher.com";
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MPWatcher//Licitaciones//ES", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    ...events.flatMap((e, i) => [
      "BEGIN:VEVENT",
      `UID:${codigo}-${i}@mpwatcher.com`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(e.start)}`,
      `DTEND:${stamp(new Date(e.start.getTime() + 30 * 60_000))}`,
      `SUMMARY:${esc(e.title.slice(0, 150))}`,
      `DESCRIPTION:${esc(`${e.desc}\n${site}/oportunidades/${codigo}`)}`,
      "BEGIN:VALARM", "TRIGGER:-P1D", "ACTION:DISPLAY", `DESCRIPTION:${esc(e.title.slice(0, 80))}`, "END:VALARM",
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
  ].join("\r\n");

  return new NextResponse(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="licitacion-${codigo}.ics"`,
      "Cache-Control": "no-store",
    },
  });
}
