"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Eye, EyeOff, Loader2, Search } from "lucide-react";
import { searchCompetitors, trackCompetitor, untrackCompetitor, type Found } from "./actions";

/** Botón para rastrear o dejar de rastrear un competidor. */
export function TrackButton({ rut, nombre, tracked }: { rut: string; nombre: string; tracked: boolean }) {
  const [on, setOn] = useState(tracked);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const toggle = () =>
    start(async () => {
      setError(undefined);
      const r = on ? await untrackCompetitor(rut) : await trackCompetitor(rut, nombre);
      if (r.error) setError(r.error);
      else setOn(!on);
    });
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button type="button" onClick={toggle} disabled={pending} aria-pressed={on}
        className={`${on ? "btn-secondary" : "btn-primary"} whitespace-nowrap px-3 py-1.5 text-xs`}
        aria-label={on ? `Dejar de rastrear ${nombre}` : `Rastrear ${nombre}`}>
        {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : on ? <EyeOff className="size-3.5" aria-hidden /> : <Eye className="size-3.5" aria-hidden />}
        {on ? "Dejar de rastrear" : "Rastrear"}
      </button>
      {error && <span role="alert" className="max-w-56 text-right text-xs text-danger">{error}</span>}
    </span>
  );
}

/** Buscar cualquier empresa por nombre o RUT. */
export function CompetitorSearch({ trackedRuts }: { trackedRuts: string[] }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [pending, start] = useTransition();
  const search = () => start(async () => setFound(await searchCompetitors(q)));
  return (
    <div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); search(); }}>
        <label htmlFor="buscar-competidor" className="sr-only">Nombre o RUT de la empresa</label>
        <input id="buscar-competidor" value={q} onChange={(e) => setQ(e.target.value)} maxLength={100} placeholder="Nombre o RUT de la empresa" className="input" />
        <button type="submit" disabled={pending || q.trim().length < 3} className="btn-secondary px-3" aria-label="Buscar">
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Search className="size-4" aria-hidden />}
        </button>
      </form>
      {found && (
        found.length ? (
          <ul className="mt-3 divide-y divide-border text-sm">
            {found.map((f) => (
              <li key={f.rut} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <Link href={`/competencia/${encodeURIComponent(f.rut)}`} className="font-medium text-primary-700 hover:underline">{f.nombre}</Link>
                  <span className="block text-xs text-muted">{f.rut} · {f.ganadas} licitaciones ganadas</span>
                </span>
                <TrackButton rut={f.rut} nombre={f.nombre} tracked={trackedRuts.includes(f.rut)} />
              </li>
            ))}
          </ul>
        ) : <p className="mt-3 text-sm text-muted">No encontramos empresas con ese nombre o RUT entre quienes han ofertado al Estado.</p>
      )}
    </div>
  );
}
