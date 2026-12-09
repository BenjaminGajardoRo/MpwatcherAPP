import "server-only";
import { unstable_cache } from "next/cache";
import { createAdminClient, createClient, getSession } from "@/lib/supabase/server";
import type { SupplierProfile } from "@/lib/supplier";
import type { Rubro } from "./assist-actions";
import type { Company } from "./company-assist";

/** Catálogo de rubros: igual para todos y se recalcula cada hora en la BD, así que se cachea en el servidor. */
export const getRubroCatalog = unstable_cache(
  async () => {
    const { data } = await createAdminClient()
      .from("rubro_catalog")
      .select("codigo, nombre, segmento, licitaciones, productos, sugeridas")
      .order("licitaciones", { ascending: false });
    return (data ?? []) as Rubro[];
  },
  ["rubro-catalog"],
  { revalidate: 3600 },
);

/** Datos comunes del formulario de perfil: catálogo de rubros, cuota y empresa ya identificada. */
export async function loadProfileFormData() {
  const supabase = await createClient();
  const [session, { data: maxKeywords }, catalog, { data: orgRow }] = await Promise.all([
    getSession(),
    supabase.rpc("my_limit", { p_key: "keywords" }),
    getRubroCatalog(),
    supabase.from("organizations").select("rut, supplier_data").order("created_at").limit(1).maybeSingle(),
  ]);

  const s = orgRow?.supplier_data as SupplierProfile | null;
  const company: Company | null = s
    ? {
        found: s.found, rut: s.rut, razon_social: s.razon_social, actividad: s.actividad, region: s.region, comuna: s.comuna,
        dias_revisados: s.dias_revisados, historial: s.categorias.map((c) => ({ codigo: c.codigo, nombre: c.nombre })), ordenes: s.ordenes.length,
      }
    : null;

  return {
    ...session,
    maxKeywords: (maxKeywords as number | null) ?? 5,
    catalog,
    orgRut: orgRow?.rut ?? null,
    orgCompany: company,
  };
}
