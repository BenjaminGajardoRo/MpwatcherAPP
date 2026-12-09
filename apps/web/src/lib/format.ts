const TZ = "America/Santiago";

export const formatCLP = (n: number | string | null | undefined, moneda = "CLP") => {
  if (n === null || n === undefined || n === "") return "No informado";
  const v = typeof n === "string" ? Number(n) : n;
  if (moneda && moneda !== "CLP") return `${v.toLocaleString("es-CL")} ${moneda}`;
  return v.toLocaleString("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
};

export const formatDateTime = (iso: string | null | undefined) =>
  iso
    ? new Intl.DateTimeFormat("es-CL", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso))
    : "—";

export const formatDate = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat("es-CL", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" }).format(new Date(iso)) : "—";

/** "Cierra en 2 días", "Cierra en 5 h", "Cerrada" */
export function closingIn(iso: string | null | undefined): { label: string; urgent: boolean } {
  if (!iso) return { label: "Sin fecha de cierre", urgent: false };
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return { label: "Cerrada", urgent: false };
  const h = Math.floor(ms / 3_600_000);
  if (h < 48) return { label: h < 1 ? "Cierra en menos de 1 h" : `Cierra en ${h} h`, urgent: true };
  return { label: `Cierra en ${Math.floor(h / 24)} días`, urgent: false };
}

export const fichaUrl = (codigo: string) =>
  `https://www.mercadopublico.cl/Procurement/Modules/RFB/DetailsAcquisition.aspx?idlicitacion=${encodeURIComponent(codigo)}`;

export const REGIONES = [
  "Región de Arica y Parinacota",
  "Región de Tarapacá",
  "Región de Antofagasta",
  "Región de Atacama",
  "Región de Coquimbo",
  "Región de Valparaíso",
  "Región Metropolitana de Santiago",
  "Región del Libertador General Bernardo O´Higgins",
  "Región del Maule",
  "Región del Ñuble",
  "Región del Biobío",
  "Región de la Araucanía",
  "Región de los Ríos",
  "Región de los Lagos",
  "Región Aysén del General Carlos Ibáñez del Campo",
  "Región de Magallanes y de la Antártica",
];

export const shortRegion = (r: string | null | undefined) =>
  (r ?? "")
    .replace(/^Región (del |de la |de los |de )?/i, "")
    .replace("Metropolitana de Santiago", "Metropolitana")
    .replace("Libertador General Bernardo O´Higgins", "O'Higgins")
    .replace(" del General Carlos Ibáñez del Campo", "")
    .replace(" y de la Antártica", "") || "—";

export const TIPOS: Record<string, string> = {
  L1: "Licitación pública menor a 100 UTM",
  LE: "Licitación pública entre 100 y 1.000 UTM",
  LP: "Licitación pública entre 1.000 y 2.000 UTM",
  LQ: "Licitación pública entre 2.000 y 5.000 UTM",
  LR: "Licitación pública mayor a 5.000 UTM",
  LS: "Licitación pública de servicios personales especializados",
  E2: "Licitación privada menor a 100 UTM",
  CO: "Licitación privada entre 100 y 1.000 UTM",
  B2: "Licitación privada entre 1.000 y 2.000 UTM",
  H2: "Licitación privada entre 2.000 y 5.000 UTM",
  I2: "Licitación privada mayor a 5.000 UTM",
  O1: "Licitación pública de obras",
};

/** Fechas crudas de la API (hora local de Chile, sin offset): "2026-10-12T15:10:00" → "12-10-2026 15:10" */
export const formatMpLocal = (s: string | null | undefined) => {
  const m = s?.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]} ${m[4]}:${m[5]}` : "—";
};
