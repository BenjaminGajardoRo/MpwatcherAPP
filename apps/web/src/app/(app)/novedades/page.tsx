import Link from "next/link";
import type { Metadata } from "next";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { AlertTriangle, Bell, CheckCheck, Gavel, Sparkles, Sunrise } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/format";
import { PushToggle } from "@/components/push-toggle";

export const metadata: Metadata = { title: "Novedades" };

const ICONS: Record<string, typeof Bell> = { watcher: Gavel, daily: Sunrise, post_mortem: AlertTriangle, bases: Sparkles };
const SEVERITY: Record<string, string> = {
  urgente: "border-l-danger",
  importante: "border-l-warning",
  info: "border-l-primary-500",
};

async function markAllRead() {
  "use server";
  const db = await createClient();
  await db.from("insights").update({ read_at: new Date().toISOString() }).is("read_at", null);
  revalidatePath("/", "layout");
}

export default async function NovedadesPage() {
  const db = await createClient();
  const { data: items } = await db
    .from("insights")
    .select("id, kind, title, body, severity, tender_codigo, refs, read_at, created_at")
    .order("created_at", { ascending: false })
    .limit(50);
  const unread = (items ?? []).filter((i) => !i.read_at).length;
  // Al abrir la página se marcan como leídas (se muestran destacadas solo en esta visita)
  if (unread) after(async () => { await db.from("insights").update({ read_at: new Date().toISOString() }).is("read_at", null); });

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-primary-950 md:text-3xl">Novedades</h1>
          <p className="mt-1 text-sm text-muted">
            Lo que MPWatcher detectó por ti: cambios en licitaciones que sigues, adjudicaciones y tu resumen diario.
          </p>
        </div>
        {unread > 0 && (
          <form action={markAllRead}>
            <button className="btn-secondary"><CheckCheck className="size-4" aria-hidden /> Marcar todo como leído</button>
          </form>
        )}
      </div>

      <section className="card mt-6 p-5">
        <h2 className="mb-3 text-sm font-semibold text-neutral-900">Recibe estos avisos al instante</h2>
        <PushToggle />
      </section>

      <div className="mt-6 space-y-3">
        {!items?.length && (
          <div className="card p-10 text-center">
            <Bell className="mx-auto size-6 text-muted" aria-hidden />
            <p className="mt-3 font-medium text-neutral-900">Aún no hay novedades.</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted">
              Sigue licitaciones desde tu panel: te avisaremos cuando cierren, se adjudiquen o cambien de estado.
            </p>
            <Link href="/panel" className="btn-primary mt-5">Ir al panel</Link>
          </div>
        )}
        {items?.map((i) => {
          const Icon = ICONS[i.kind] ?? Bell;
          const href = i.tender_codigo ? `/oportunidades/${i.tender_codigo}` : ((i.refs as { url?: string })?.url ?? null);
          return (
            <article key={i.id} className={`card border-l-4 p-4 ${SEVERITY[i.severity] ?? ""} ${i.read_at ? "opacity-75" : ""}`}>
              <div className="flex items-start gap-3">
                <Icon className="mt-0.5 size-5 shrink-0 text-primary-700" aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-semibold text-neutral-900">
                      {!i.read_at && <span className="mr-2 inline-block size-2 rounded-full bg-primary-600 align-middle" aria-label="No leída" />}
                      {i.title}
                    </h2>
                    <time className="tabular text-xs text-muted">{formatDateTime(i.created_at)}</time>
                  </div>
                  <p className="mt-1 whitespace-pre-line text-sm text-neutral-700">{i.body}</p>
                  <div className="mt-2 flex flex-wrap gap-3 text-sm">
                    {href && <Link href={href} className="text-primary-700 hover:underline">Ver licitación</Link>}
                    {(i.refs as { acta?: string })?.acta && (
                      <a href={(i.refs as { acta: string }).acta} target="_blank" rel="noopener noreferrer" className="text-primary-700 hover:underline">Ver acta de adjudicación</a>
                    )}
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
