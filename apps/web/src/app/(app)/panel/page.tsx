import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CheckCircle2, Pencil, Plus } from "lucide-react";
import { TenderCard, type TenderCardData } from "@/components/tender-card";
import { createClient, getSession } from "@/lib/supabase/server";
import { CardActions } from "./card-actions";

export const metadata: Metadata = { title: "Panel" };

const TABS = [
  { key: "nuevas", label: "Oportunidades", statuses: ["new", "seen"] },
  { key: "guardadas", label: "En seguimiento", statuses: ["saved", "preparing", "submitted"] },
  { key: "descartadas", label: "Descartadas", statuses: ["dismissed"] },
] as const;

const ORDERS = [
  { key: "score", label: "Mejor coincidencia" },
  { key: "cierre", label: "Cierre más próximo" },
  { key: "recientes", label: "Más recientes" },
] as const;

type Overview = { id: string; name: string; active: boolean; open: number; new_today: number; tracked: number; best_score: number | null };
type FeedRow = {
  codigo: string; score: number; score_detail: { keyword_hits?: string[] }; status: string; is_new: boolean;
  profiles: { id: string; name: string }[]; tender: TenderCardData;
};
type Stats = { profiles: number; open: number; new_today: number; saved: number; saved_filtered: number; saved_limit: number; urgent: number };

type Params = { tab?: string; p?: string; orden?: string; perfil?: string; n?: string };

const PAGE = 20;

export default async function PanelPage({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const current = TABS.find((t) => t.key === sp.tab) ?? TABS[0];
  const order = ORDERS.find((o) => o.key === sp.orden) ?? ORDERS[0];
  const profileId = sp.p && /^[0-9a-f-]{36}$/.test(sp.p) ? sp.p : null;
  const limit = Math.min(200, Math.max(PAGE, Math.round(Number(sp.n) / PAGE) * PAGE || PAGE));
  const supabase = await createClient();

  // Todo en paralelo (la sesión se comparte con el layout): un solo viaje a la BD
  const [{ user }, { data: feed, error: feedError }, { data: stats }, { data: overview, error: profilesError }] = await Promise.all([
    getSession(),
    supabase.rpc("panel_feed", { p_profile: profileId, p_statuses: current.statuses as unknown as string[], p_order: order.key, p_limit: limit + 1 }),
    supabase.rpc("panel_stats", { p_profile: profileId }),
    supabase.rpc("profile_overview"),
  ]);
  const loadError = feedError ?? profilesError;
  const s = (stats ?? {}) as Stats;
  const profiles = (overview ?? []) as Overview[];
  const all = (feed ?? []) as FeedRow[];
  const rows = all.slice(0, limit);
  const hasMore = all.length > limit;
  const selected = profiles.find((p) => p.id === profileId);
  // El perfil del enlace ya no existe (se borró): volver a la vista completa en vez de mostrar un panel vacío
  if (sp.p && overview && !selected) {
    const q = new URLSearchParams();
    if (current.key !== "nuevas") q.set("tab", current.key);
    if (order.key !== "score") q.set("orden", order.key);
    redirect(q.size ? `/panel?${q}` : "/panel");
  }
  const totalOpen = s.open;

  // Construye URLs conservando el resto de los filtros
  const href = (patch: Partial<Record<"tab" | "p" | "orden" | "n", string | null>>) => {
    const q = new URLSearchParams();
    const merged = { tab: current.key, p: profileId, orden: order.key, ...patch };
    if (merged.tab && merged.tab !== "nuevas") q.set("tab", merged.tab);
    if (merged.p) q.set("p", merged.p);
    if (merged.orden && merged.orden !== "score") q.set("orden", merged.orden);
    if ("n" in patch && patch.n) q.set("n", patch.n);
    const qs = q.toString();
    return qs ? `/panel?${qs}` : "/panel";
  };
  const firstName = ((user?.user_metadata?.full_name as string | undefined) ?? "").split(" ")[0];
  const savedLabel = s.saved_limit === -1 ? `${s.saved ?? 0}` : `${s.saved ?? 0}/${s.saved_limit}`;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-primary-950 md:text-3xl">Hola{firstName ? `, ${firstName}` : ""}</h1>
          <p className="mt-1 text-sm text-muted">Licitaciones abiertas que calzan con tus perfiles de búsqueda.</p>
        </div>
        <Link href="/perfiles/nuevo" className="btn-secondary"><Plus className="size-4" aria-hidden /> Nuevo perfil</Link>
      </div>

      {sp.perfil === "ok" && (
        <p role="status" className="mt-6 flex items-center gap-2 rounded-md border border-success/30 bg-success-50 p-3 text-sm text-success">
          <CheckCircle2 className="size-4" aria-hidden /> Perfil guardado. Estas son sus coincidencias; seguiremos monitoreando cada 10 minutos.
        </p>
      )}

      {/* Filtro por perfil */}
      {profiles.length > 0 && (
        <nav aria-label="Filtrar por perfil" className="mt-8">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Perfil</p>
          <ul className="flex flex-wrap gap-2">
            <li>
              <Link
                href={href({ p: null })}
                aria-current={!profileId ? "page" : undefined}
                className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm transition-colors ${
                  !profileId ? "border-primary-700 bg-primary-700 text-white" : "border-border bg-surface text-neutral-700 hover:border-primary-500"
                }`}
              >
                Todos
              </Link>
            </li>
            {profiles.map((p) => {
              const on = p.id === profileId;
              return (
                <li key={p.id}>
                  <Link
                    href={href({ p: p.id })}
                    aria-current={on ? "page" : undefined}
                    title={p.active ? undefined : "Perfil pausado: no genera coincidencias nuevas"}
                    className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm transition-colors ${
                      on ? "border-primary-700 bg-primary-700 text-white" : "border-border bg-surface text-neutral-700 hover:border-primary-500"
                    } ${p.active ? "" : "opacity-60"}`}
                  >
                    {p.name}
                    <span className={`tabular rounded-full px-1.5 text-xs ${on ? "bg-white/20" : "bg-neutral-100 text-neutral-700"}`}>{p.open}</span>
                    {p.new_today > 0 && !on && <span className="size-2 rounded-full bg-[#e0a526]" aria-label={`${p.new_today} nuevas hoy`} />}
                    {!p.active && <span className="text-xs">(pausado)</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
          {selected && (
            <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-neutral-700">
              Mostrando solo «{selected.name}».
              <Link href={`/perfiles/${selected.id}`} className="inline-flex items-center gap-1 text-primary-700 hover:underline">
                <Pencil className="size-3.5" aria-hidden /> Ajustar este perfil
              </Link>
            </p>
          )}
        </nav>
      )}

      <dl className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: "Oportunidades abiertas", value: totalOpen ?? 0 },
          { label: "Nuevas hoy", value: s.new_today ?? 0 },
          { label: profileId ? "En seguimiento (perfil · total)" : "En seguimiento", value: profileId ? `${s.saved_filtered ?? 0} · ${savedLabel}` : savedLabel },
          { label: "Cierran en 48 h", value: s.urgent ?? 0, alert: (s.urgent ?? 0) > 0 },
        ].map((x) => (
          <div key={x.label} className="card p-4">
            <dt className="text-xs text-muted">{x.label}</dt>
            <dd className={`tabular mt-1 font-display text-2xl font-bold ${x.alert ? "text-danger" : "text-primary-900"}`}>{x.value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-8 flex flex-wrap items-end justify-between gap-3 border-b border-border">
        <div className="flex gap-1" role="tablist">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={href({ tab: t.key })}
              role="tab"
              aria-selected={t.key === current.key}
              className={`-mb-px border-b-2 px-4 py-2.5 text-sm ${t.key === current.key ? "border-primary-700 font-medium text-primary-800" : "border-transparent text-muted hover:text-neutral-900"}`}
            >
              {t.label}
            </Link>
          ))}
        </div>
        <div className="mb-2 flex items-center gap-1 text-xs" aria-label="Ordenar por">
          <span className="mr-1 text-muted">Ordenar:</span>
          {ORDERS.map((o) => (
            <Link
              key={o.key}
              href={href({ orden: o.key })}
              aria-current={o.key === order.key ? "true" : undefined}
              className={`rounded px-2 py-1 ${o.key === order.key ? "bg-primary-50 font-medium text-primary-800" : "text-muted hover:text-neutral-900"}`}
            >
              {o.label}
            </Link>
          ))}
        </div>
      </div>

      <div className="mt-6 space-y-4">
        {loadError && (
          <p role="alert" className="rounded-md bg-danger-50 p-4 text-sm text-danger">No pudimos cargar tus oportunidades. Actualiza la página en unos segundos.</p>
        )}
        {!loadError && !profiles.length && !rows.length && (
          <div className="card p-10 text-center">
            <p className="font-medium text-neutral-900">Configura tu primer perfil de búsqueda</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted">Cuéntanos qué vendes y te mostraremos al instante las licitaciones abiertas que calzan contigo.</p>
            <Link href="/perfiles/nuevo" className="btn-primary mt-5">Crear perfil</Link>
          </div>
        )}
        {!loadError && profiles.length > 0 && !rows.length && (
          <div className="card p-10 text-center">
            <p className="font-medium text-neutral-900">
              {current.key === "nuevas" ? "No hay coincidencias abiertas" : "No hay licitaciones en esta sección"}
              {selected ? ` para «${selected.name}».` : "."}
            </p>
            {current.key === "nuevas" && (
              <p className="mx-auto mt-1 max-w-md text-sm text-muted">
                Seguimos revisando Mercado Público cada 10 minutos. Para ampliar resultados, agrega rubros o palabras clave, o elige una precisión más amplia.
              </p>
            )}
          </div>
        )}
        {rows.map((m) => {
          return (
            <TenderCard
              key={m.codigo}
              t={m.tender}
              score={m.score > 0 ? m.score : undefined}
              hits={m.score_detail?.keyword_hits}
              isNew={m.is_new}
              profiles={profileId ? undefined : m.profiles.map((p) => ({ name: p.name, href: href({ p: p.id }) }))}
              actions={<CardActions key={`${m.codigo}-${m.status}`} codigo={m.codigo} status={m.status} />}
            />
          );
        })}
        {hasMore && (
          <div className="pt-2 text-center">
            <Link href={href({ n: String(limit + PAGE) })} scroll={false} className="btn-secondary">Ver más oportunidades</Link>
          </div>
        )}
      </div>
    </>
  );
}

