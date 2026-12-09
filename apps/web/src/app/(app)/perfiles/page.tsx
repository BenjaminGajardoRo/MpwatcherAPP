import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, Pencil, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { formatCLP, shortRegion } from "@/lib/format";
import { toggleProfile } from "./actions";
import { DeleteProfile } from "./delete-profile";

export const metadata: Metadata = { title: "Perfiles de búsqueda" };

export default async function ProfilesPage() {
  const supabase = await createClient();
  const [{ data: profiles }, { data: limit }, { data: overview }] = await Promise.all([
    supabase.from("watch_profiles").select("id, name, description, keywords, excluded_keywords, unspsc, regions, categorias, tipos, monto_min, monto_max, min_score, active").order("created_at"),
    supabase.rpc("my_limit", { p_key: "profiles" }),
    supabase.rpc("profile_overview"),
  ]);
  const stats = new Map(((overview ?? []) as { id: string; open: number; new_today: number; tracked: number }[]).map((o) => [o.id, o]));
  const canCreate = limit === -1 || (profiles?.length ?? 0) < (limit ?? 1);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-primary-950 md:text-3xl">Perfiles de búsqueda</h1>
          <p className="mt-1 text-sm text-muted">
            Cada perfil describe un tipo de oportunidad que te interesa. Usas {profiles?.length ?? 0} de {limit === -1 ? "∞" : limit}.
          </p>
        </div>
        {canCreate ? (
          <Link href="/perfiles/nuevo" className="btn-primary"><Plus className="size-4" aria-hidden /> Nuevo perfil</Link>
        ) : (
          <span className="text-sm text-muted">Alcanzaste el límite de tu plan.</span>
        )}
      </div>

      <div className="mt-8 space-y-4">
        {!profiles?.length && (
          <div className="card p-10 text-center">
            <p className="font-medium text-neutral-900">Aún no tienes perfiles.</p>
            <p className="mt-1 text-sm text-muted">Crea uno para empezar a recibir oportunidades.</p>
            <Link href="/perfiles/nuevo" className="btn-primary mt-5">Crear mi primer perfil</Link>
          </div>
        )}
        {profiles?.map((p) => (
          <article key={p.id} className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold text-neutral-900">{p.name}</h2>
                {p.description && <p className="mt-1 max-w-2xl text-sm text-neutral-700">{p.description}</p>}
              </div>
              <div className="flex items-center gap-2">
                <form action={toggleProfile}>
                  <input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="active" value={String(!p.active)} />
                  <button className={`badge ${p.active ? "bg-success-50 text-success" : "bg-neutral-100 text-neutral-600"}`} title="Activar o pausar">
                    {p.active ? "Activo" : "Pausado"}
                  </button>
                </form>
                <Link href={`/perfiles/${p.id}`} className="btn-ghost px-2 py-1.5" aria-label="Editar"><Pencil className="size-4" /></Link>
                <DeleteProfile id={p.id} name={p.name} />
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-md bg-neutral-50 px-4 py-3 text-sm">
              <span><span className="tabular font-display text-lg font-bold text-primary-900">{stats.get(p.id)?.open ?? 0}</span> <span className="text-muted">oportunidades abiertas</span></span>
              <span><span className="tabular font-semibold text-neutral-900">{stats.get(p.id)?.new_today ?? 0}</span> <span className="text-muted">nuevas hoy</span></span>
              <span><span className="tabular font-semibold text-neutral-900">{stats.get(p.id)?.tracked ?? 0}</span> <span className="text-muted">en seguimiento</span></span>
              <Link href={`/panel?p=${p.id}`} className="btn-primary ml-auto px-3 py-1.5">
                Ver oportunidades <ArrowRight className="size-4" aria-hidden />
              </Link>
            </div>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-xs text-muted">Palabras clave</dt>
                <dd className="mt-1 flex flex-wrap gap-1">
                  {p.keywords.length ? p.keywords.map((k: string) => <span key={k} className="badge bg-primary-50 text-primary-800">{k}</span>) : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Rubros</dt>
                <dd className="mt-1">{p.categorias?.length ? `${p.categorias.length} seleccionado${p.categorias.length > 1 ? "s" : ""}` : "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Regiones</dt>
                <dd className="mt-1">{p.regions.length ? p.regions.map(shortRegion).join(", ") : "Todo Chile"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Monto</dt>
                <dd className="tabular mt-1">
                  {p.monto_min || p.monto_max
                    ? `${p.monto_min ? formatCLP(p.monto_min) : "$0"} – ${p.monto_max ? formatCLP(p.monto_max) : "sin tope"}`
                    : "Cualquiera"}
                </dd>
              </div>
            </dl>
          </article>
        ))}
      </div>
    </>
  );
}
