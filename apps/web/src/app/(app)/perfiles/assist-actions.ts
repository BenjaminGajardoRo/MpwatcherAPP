"use server";

import { createAdminClient, getSession } from "@/lib/supabase/server";
import { isValidRut, rutKey } from "@/lib/rut";
import { lookupSupplier, type SupplierProfile } from "@/lib/supplier";
import { suggestProfile } from "@/lib/gemini";
import { getRubroCatalog } from "./form-data";
import { track } from "@/lib/analytics";

export type SupplierHit = { rut: string; nombre: string; actividad: string | null; comuna: string | null; region: string | null; ocs: number };

/** Autocompletado: busca proveedores del Estado por nombre o RUT en el directorio. */
export async function searchCompanies(q: string): Promise<SupplierHit[]> {
  if (q.trim().length < 3) return [];
  const { supabase } = await getSession();
  const { data } = await supabase.rpc("search_suppliers", { p_q: q.trim(), p_limit: 8 });
  return (data ?? []) as SupplierHit[];
}

export type KeywordCheck = { keyword: string; open_count: number; suggestion: string | null };
export type Rubro = { codigo: string; nombre: string; segmento: string; licitaciones: number; productos: string[]; sugeridas: string[] };

export type AssistResult = {
  error?: string;
  company?: Pick<SupplierProfile, "found" | "rut" | "razon_social" | "actividad" | "region" | "comuna" | "dias_revisados" | "fuente" | "ocs_periodo"> & {
    historial: { codigo: string; nombre: string }[];
    ordenes: number;
  };
  suggestion?: {
    nombre_perfil: string;
    descripcion: string;
    keywords: KeywordCheck[];
    rubros: string[];
    region?: string;
  };
};

async function loadCatalog() {
  return (await getRubroCatalog()).map(({ codigo, nombre, segmento }) => ({ codigo, nombre, segmento }));
}

/** Valida palabras clave contra las licitaciones abiertas (cuántas calzan + corrección sugerida). */
export async function checkKeywords(keywords: string[]): Promise<KeywordCheck[]> {
  const list = [...new Set(keywords.map((k) => k.trim().toLowerCase()).filter(Boolean))].slice(0, 60);
  if (!list.length) return [];
  const { supabase } = await getSession();
  const { data } = await supabase.rpc("check_keywords", { p_keywords: list });
  return (data ?? []) as KeywordCheck[];
}

async function buildSuggestion(input: Parameters<typeof suggestProfile>[0]) {
  const s = await suggestProfile(input);
  const checks = await checkKeywords(s.palabras_clave);
  // Primero las que tienen licitaciones abiertas; las sin resultados se reemplazan por su corrección si existe
  const keywords = checks
    .map((c) => (c.open_count === 0 && c.suggestion ? { keyword: c.suggestion, open_count: -1, suggestion: null } : c))
    .sort((a, b) => b.open_count - a.open_count);
  return { nombre_perfil: s.nombre_perfil, descripcion: s.descripcion, keywords, rubros: s.rubros };
}

/** Busca la empresa por RUT en Mercado Público y propone un perfil de búsqueda. */
export async function lookupCompany(rut: string): Promise<AssistResult> {
  if (!isValidRut(rut)) return { error: "El RUT no es válido. Revisa el número y el dígito verificador." };
  const { org } = await getSession();
  if (!org) return { error: "Sesión expirada. Vuelve a ingresar." };

  const admin = createAdminClient();
  let supplier: SupplierProfile;
  try {
    supplier = await lookupSupplier(admin, rut);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No pudimos consultar Mercado Público." };
  }

  // Guardar los datos en la organización (si el RUT no pertenece ya a otra cuenta); corre en paralelo con la IA
  const saveOrg = (async () => {
    const { data: taken } = await admin.from("organizations").select("id").eq("rut", rutKey(rut)).neq("id", org.id).maybeSingle();
    await admin.from("organizations").update({
      ...(taken ? {} : { rut: rutKey(rut) }),
      ...(supplier.razon_social && { razon_social: supplier.razon_social }),
      actividad: supplier.actividad ?? null,
      region: supplier.region ?? null,
      comuna: supplier.comuna ?? null,
      codigo_proveedor_mp: supplier.codigo_proveedor ?? null,
      supplier_data: supplier,
      supplier_fetched_at: new Date().toISOString(),
    }).eq("id", org.id);
  })();

  track("company_lookup", { userId: (await getSession()).user?.id, props: { fuente: supplier.fuente, encontrada: supplier.found } });
  const company: AssistResult["company"] = {
    found: supplier.found, rut: supplier.rut, razon_social: supplier.razon_social, actividad: supplier.actividad,
    region: supplier.region, comuna: supplier.comuna, dias_revisados: supplier.dias_revisados,
    fuente: supplier.fuente, ocs_periodo: supplier.ocs_periodo,
    historial: supplier.categorias.map((c) => ({ codigo: c.codigo, nombre: c.nombre })),
    ordenes: supplier.ordenes.length,
  };
  if (!supplier.found) { await saveOrg; return { company }; }

  try {
    const catalog = await loadCatalog();
    // El historial del proveedor también cuenta como catálogo válido aunque hoy no haya licitaciones de ese rubro
    for (const c of supplier.categorias) {
      if (!catalog.some((x) => x.codigo === c.codigo)) catalog.push({ codigo: c.codigo, nombre: c.nombre, segmento: "" });
    }
    const suggestion = await buildSuggestion({
      razon_social: supplier.razon_social,
      actividad: supplier.actividad,
      historial: supplier.categorias.map((c) => ({ nombre: c.nombre, productos: c.productos })),
      ordenes: supplier.ordenes.map((o) => o.nombre),
      productos: supplier.productos,
      catalogo: catalog,
    });
    const historyCodes = supplier.categorias.map((c) => c.codigo);
    await saveOrg;
    return {
      company,
      suggestion: { ...suggestion, rubros: [...new Set([...historyCodes.slice(0, 3), ...suggestion.rubros])].slice(0, 5), region: supplier.region },
    };
  } catch (e) {
    console.error("suggest", e);
    await saveOrg;
    return { company, error: "Encontramos tu empresa, pero no pudimos generar sugerencias. Completa el perfil manualmente." };
  }
}

/** Sugerencias a partir de una descripción libre (empresas sin historial o sin RUT). */
export async function suggestFromDescription(descripcion: string, razon_social?: string): Promise<AssistResult> {
  if (descripcion.trim().length < 10) return { error: "Describe un poco más lo que vendes (al menos una frase)." };
  try {
    const suggestion = await buildSuggestion({ descripcion, razon_social, catalogo: await loadCatalog() });
    return { suggestion };
  } catch (e) {
    console.error("suggest", e);
    return { error: "No pudimos generar sugerencias en este momento. Intenta nuevamente." };
  }
}
