"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { AlertCircle, Loader2, Lock, MapPin, Sparkles } from "lucide-react";
import { REGIONES, shortRegion, TIPOS } from "@/lib/format";
import { saveProfile, type ProfileState } from "./actions";
import type { AssistResult, KeywordCheck, Rubro } from "./assist-actions";
import { CompanyAssist, type Company } from "./company-assist";
import { KeywordInput, SuggestionChips } from "./keyword-input";
import { RubroPicker } from "./rubro-picker";

export type ProfileValues = {
  id?: string;
  name: string;
  description: string | null;
  keywords: string[];
  excluded_keywords: string[];
  unspsc: string[];
  regions: string[];
  categorias: string[];
  tipos: string[];
  monto_min: number | null;
  monto_max: number | null;
  min_score: number;
};

const SENSIBILIDAD = [
  { value: 0.25, label: "Amplia", hint: "Más resultados, algunos menos precisos" },
  { value: 0.4, label: "Equilibrada", hint: "Recomendado" },
  { value: 0.6, label: "Estricta", hint: "Solo coincidencias muy claras" },
];

const normRegion = (r: string) => r.trim().toLowerCase();

export function ProfileForm({
  initial,
  plan,
  maxKeywords,
  catalog,
  orgRut,
  orgCompany,
}: {
  initial?: ProfileValues;
  plan: string;
  maxKeywords: number;
  catalog: Rubro[];
  orgRut?: string | null;
  orgCompany?: Company | null;
}) {
  const [state, action, pending] = useActionState<ProfileState, FormData>(saveProfile, {});
  const advanced = plan !== "free";
  const v: ProfileValues = initial ?? {
    name: "", description: "", keywords: [], excluded_keywords: [], unspsc: [], regions: [], categorias: [], tipos: [],
    monto_min: null, monto_max: null, min_score: 0.4,
  };

  const [name, setName] = useState(v.name);
  const [description, setDescription] = useState(v.description ?? "");
  const [keywords, setKeywords] = useState(v.keywords);
  const [excluded, setExcluded] = useState(v.excluded_keywords);
  const [unspsc, setUnspsc] = useState(v.unspsc);
  const [categorias, setCategorias] = useState(v.categorias ?? []);
  const [regions, setRegions] = useState(v.regions);
  const [known, setKnown] = useState<Record<string, KeywordCheck>>();
  const [companyRegion, setCompanyRegion] = useState<string | undefined>(orgCompany?.region);
  const [applied, setApplied] = useState(false);

  const byCode = useMemo(() => new Map(catalog.map((r) => [r.codigo, r])), [catalog]);
  const rubroSuggestions = useMemo(() => {
    const out: string[] = [];
    for (const c of categorias) {
      const r = byCode.get(c);
      for (const k of [...(r?.sugeridas ?? []), ...(r?.productos ?? [])]) if (!out.includes(k) && k.length <= 40) out.push(k);
    }
    return out.slice(0, 18);
  }, [categorias, byCode]);

  const applySuggestion = (r: AssistResult) => {
    const s = r.suggestion!;
    if (!name.trim()) setName(s.nombre_perfil);
    if (!description.trim()) setDescription(s.descripcion);
    setCategorias((c) => [...new Set([...c, ...s.rubros])].slice(0, 8));
    const good = s.keywords.filter((k) => k.open_count !== 0).map((k) => k.keyword);
    setKeywords((k) => [...new Set([...k, ...good])].slice(0, maxKeywords));
    setKnown(Object.fromEntries(s.keywords.filter((k) => k.open_count >= 0).map((k) => [k.keyword, k])));
    if (s.region) setCompanyRegion(s.region);
    setApplied(true);
  };

  const myRegion = companyRegion ? REGIONES.find((r) => normRegion(r) === normRegion(companyRegion)) : undefined;

  return (
    <form action={action} className="space-y-8">
      {v.id && <input type="hidden" name="id" value={v.id} />}

      <CompanyAssist initialRut={orgRut} initialCompany={orgCompany} onSuggestion={applySuggestion} />

      {applied && (
        <p role="status" className="flex items-start gap-2 rounded-md border border-primary-100 bg-primary-50 p-3 text-sm text-primary-900">
          <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden />
          Completamos el perfil con rubros y palabras clave sugeridas. Revísalos y ajusta lo que necesites antes de guardar.
        </p>
      )}

      <fieldset className="card space-y-5 p-5 md:p-6">
        <legend className="sr-only">Tu negocio</legend>
        <h2 className="font-semibold text-neutral-900">1. ¿Qué vendes?</h2>
        <div>
          <label className="label" htmlFor="name">Nombre del perfil</label>
          <input className="input" id="name" name="name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej: Insumos de oficina" />
        </div>
        <div>
          <p className="label">Rubros <span className="font-normal text-muted">(categorías oficiales de Mercado Público)</span></p>
          <RubroPicker catalog={catalog} value={categorias} onChange={setCategorias} />
          <p className="hint">Las licitaciones de tus rubros suben en el ranking aunque no usen tus palabras exactas.</p>
        </div>
        <div>
          <label className="label" htmlFor="description">Describe tus productos o servicios</label>
          <textarea className="input min-h-24" id="description" name="description" value={description} onChange={(e) => setDescription(e.target.value)}
            placeholder="Ej: Distribuimos papelería, resmas, tóner y artículos de escritorio para instituciones." />
          <p className="hint">La IA usa esta descripción para encontrar licitaciones similares aunque no usen tus mismas palabras.</p>
        </div>
        <div>
          <p className="label">
            Palabras clave <span className="font-normal text-muted">({keywords.length} de {maxKeywords})</span>
          </p>
          <KeywordInput name="keywords" value={keywords} onChange={setKeywords} max={maxKeywords} known={known}
            placeholder="Elige de las sugerencias o escribe y presiona Enter" />
          <p className="hint">El número junto a cada palabra indica cuántas licitaciones abiertas la mencionan hoy.</p>
          {rubroSuggestions.length > 0 && (
            <div className="mt-3">
              <p className="mb-1.5 text-xs font-medium text-neutral-700">Sugeridas para tus rubros</p>
              <SuggestionChips items={rubroSuggestions} selected={keywords} disabled={keywords.length >= maxKeywords}
                onAdd={(k) => setKeywords((cur) => [...cur, k].slice(0, maxKeywords))} />
            </div>
          )}
        </div>
      </fieldset>

      <fieldset className="card space-y-5 p-5 md:p-6">
        <legend className="sr-only">Filtros</legend>
        <h2 className="font-semibold text-neutral-900">2. ¿Dónde y por cuánto?</h2>
        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-neutral-900">Regiones <span className="font-normal text-muted">(sin selección = todo Chile)</span></p>
            {myRegion && !regions.includes(myRegion) && (
              <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setRegions([...regions, myRegion])}>
                <MapPin className="size-3.5" aria-hidden /> Agregar mi región ({shortRegion(myRegion)})
              </button>
            )}
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {REGIONES.map((r) => (
              <label key={r} className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm has-[:checked]:border-primary-500 has-[:checked]:bg-primary-50">
                <input type="checkbox" name="regions" value={r} checked={regions.includes(r)}
                  onChange={(e) => setRegions(e.target.checked ? [...regions, r] : regions.filter((x) => x !== r))}
                  className="size-4 accent-primary-700" />
                {shortRegion(r)}
              </label>
            ))}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="monto_min">Monto mínimo (CLP)</label>
            <input className="input tabular" id="monto_min" name="monto_min" inputMode="numeric" defaultValue={v.monto_min ?? ""} placeholder="Sin mínimo" />
          </div>
          <div>
            <label className="label" htmlFor="monto_max">Monto máximo (CLP)</label>
            <input className="input tabular" id="monto_max" name="monto_max" inputMode="numeric" defaultValue={v.monto_max ?? ""} placeholder="Sin máximo" />
          </div>
          <p className="hint sm:col-span-2">Muchas licitaciones no publican monto; esas se incluyen igual.</p>
        </div>
        <div>
          <p className="label">Tipos de proceso <span className="font-normal text-muted">(sin selección = todos)</span></p>
          <div className="grid gap-2 sm:grid-cols-2">
            {Object.entries(TIPOS).map(([code, desc]) => (
              <label key={code} className="flex items-start gap-2 rounded-md border border-border px-3 py-2 text-sm has-[:checked]:border-primary-500 has-[:checked]:bg-primary-50">
                <input type="checkbox" name="tipos" value={code} defaultChecked={v.tipos.includes(code)} className="mt-0.5 size-4 accent-primary-700" />
                <span><span className="font-medium">{code}</span> <span className="text-muted">· {desc}</span></span>
              </label>
            ))}
          </div>
        </div>
      </fieldset>

      <fieldset className="card space-y-5 p-5 md:p-6">
        <legend className="sr-only">Precisión</legend>
        <h2 className="font-semibold text-neutral-900">3. Precisión</h2>
        <div className="grid gap-2 sm:grid-cols-3">
          {SENSIBILIDAD.map((s) => (
            <label key={s.value} className="flex cursor-pointer flex-col rounded-md border border-border p-3 text-sm has-[:checked]:border-primary-500 has-[:checked]:bg-primary-50">
              <span className="flex items-center gap-2 font-medium">
                <input type="radio" name="min_score" value={s.value} defaultChecked={Math.abs(v.min_score - s.value) < 0.05} className="accent-primary-700" />
                {s.label}
              </span>
              <span className="mt-1 text-xs text-muted">{s.hint}</span>
            </label>
          ))}
        </div>

        <div>
          {!advanced && (
            <p className="mb-3 flex items-center gap-2 rounded-md bg-primary-50 px-3 py-2 text-sm text-primary-800">
              <Lock className="size-4" aria-hidden /> Filtros avanzados disponibles con un plan vigente.
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="label">Excluir palabras</p>
              <KeywordInput name="excluded_keywords" value={excluded} onChange={setExcluded} validate={false} disabled={!advanced} placeholder="Ej: arriendo, mantención" />
            </div>
            <div>
              <p className="label">Códigos UNSPSC exactos</p>
              <KeywordInput name="unspsc" value={unspsc} onChange={setUnspsc} validate={false} disabled={!advanced} placeholder="Ej: 4412, 14111507" />
            </div>
          </div>
        </div>
      </fieldset>

      {state.error && (
        <div role="alert" className="flex gap-2 rounded-md border border-danger/30 bg-danger-50 p-3 text-sm text-danger">
          <AlertCircle className="size-4 shrink-0 translate-y-0.5" aria-hidden /> {state.error}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <Link href="/perfiles" className="btn-secondary">Cancelar</Link>
        <button type="submit" className="btn-primary px-6" disabled={pending}>
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {pending ? "Buscando oportunidades…" : "Guardar y buscar oportunidades"}
        </button>
      </div>
    </form>
  );
}
