/**
 * Preguntas siguientes armadas con lo que la IA acaba de responder (licitaciones citadas,
 * rubro consultado, organismos encontrados). No gasta mensajes ni llama a la IA.
 */
export type FollowUp = { corto: string; texto: string };
type Part = { type: string; text?: string; state?: string; input?: unknown; output?: unknown };
type Obj = Record<string, unknown>;

const CODE_RE = /\d{1,8}-\d{1,6}-[A-Z][A-Z0-9]{1,3}/g;
const MAX = 4;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown, max = 80) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Reúne nombre y cierre de cada licitación que venga en los datos, en cualquier nivel. */
function collect(v: unknown, into: Map<string, Obj>, depth = 0) {
  if (depth > 4 || !v || typeof v !== "object") return;
  if (Array.isArray(v)) { v.slice(0, 50).forEach((x) => collect(x, into, depth + 1)); return; }
  const o = v as Obj;
  if (typeof o.codigo === "string" && !into.has(o.codigo)) into.set(o.codigo, o);
  Object.values(o).forEach((x) => collect(x, into, depth + 1));
}

export function followUps(parts: Part[], asked: string[] = [], now = Date.now()): FollowUp[] {
  const tools = new Map<string, Part>();
  for (const p of parts) if (p.type.startsWith("tool-") && p.state === "output-available") tools.set(p.type.slice(5), p);
  if (tools.has("fuera_de_tema")) return [];
  const text = parts.map((p) => (p.type === "text" ? (p.text ?? "") : "")).join("");
  if (!text.trim()) return [];
  // Ante un rechazo no se ofrece insistir
  if (obj(tools.get("responder_directo")?.input).motivo === "conducta_prohibida") return [];

  const out: FollowUp[] = [];
  const add = (corto: string, texto: string) => out.push({ corto, texto });

  // 1. La IA cerró ofreciendo algo concreto: se responde con un clic
  const last = text.trim().match(/¿([^¿?]+)\?[\s*_]*$/)?.[1] ?? "";
  const offers = /^(te gustaría|quieres|deseas|te parece|te interesa)/i.test(last.trim()) && !/\s(o|u)\s|alguna?\b|cuál/i.test(last);
  const profiles = tools.get("mis_perfiles")?.output;
  const empty = (tool: string) => { const o = tools.get(tool)?.output; return tools.has(tool) && (!o || (Array.isArray(o) && !o.length)); };
  const noProfile = Array.isArray(profiles) ? !profiles.length
    : empty("mis_perfiles") || /(no tienes|no tengas|no hay|aún no|todavía no|sin|ningún)\s[^.]{0,60}perfil|(tu primer|crear un|crea un|configur\S* un|configurar tu) perfil|perfil[^.]{0,30}(aún no|todavía no)/i.test(text);
  if (noProfile) {
    add("Ayúdame a armar mi perfil", "Ayúdame a armar mi perfil de búsqueda: pregúntame qué vendo y en qué regiones trabajo.");
    add("Buscar sin perfil", "Quiero buscar licitaciones sin crear un perfil. Pregúntame qué vendo.");
  } else if (offers) add("Sí, por favor", "Sí, por favor");

  // 2. Licitaciones que citó en la respuesta
  const found = new Map<string, Obj>();
  for (const p of tools.values()) collect(p.output, found);
  const cited = [...new Set(text.match(CODE_RE) ?? [])].filter((c) => found.has(c));
  const main = cited[0];
  if (main) {
    const t = found.get(main)!;
    const label = cited.length > 1 ? short(str(t.nombre) || main, 32) : "esta licitación";
    const close = Date.parse(str(t.cierre) || str(t.fecha_cierre));
    const past = tools.has("analizar_ofertas_licitacion") || tools.has("adjudicaciones_similares") || tools.has("mis_ofertas_historicas") || close < now;
    const name = short(str(t.nombre), 60);
    if (past) {
      if (!tools.has("analizar_ofertas_licitacion")) add(`¿Quién ganó ${label}?`, `¿Quién ganó la licitación ${main}, por cuánto y quiénes más ofertaron?`);
      if (name) add("Buscar abiertas parecidas", `Busca licitaciones abiertas parecidas a «${name}».`);
    } else {
      if (!tools.has("ver_licitacion")) add(`Requisitos: ${label}`, `¿Qué pide la licitación ${main} y me conviene según mi empresa?`);
      if (name) add(`Precio de referencia${cited.length > 1 ? `: ${short(name, 24)}` : ""}`, `¿Por cuánto se han adjudicado licitaciones parecidas a ${main} («${name}»)?`);
      if (!tools.has("licitaciones_en_seguimiento") && !tools.has("seguir_licitacion")) add(`Seguir ${label}`, `Agrega la licitación ${main} a mi seguimiento.`);
      if (cited[1]) add("Comparar las 2 primeras", `Compara las licitaciones ${main} y ${cited[1]}: ¿cuál me conviene más?`);
    }
  }

  // 3. Rubro u organismo consultado
  const first = (tool: string, list: string) => {
    const rows = obj(tools.get(tool)?.output)[list];
    return Array.isArray(rows) ? obj(rows[0]) : {};
  };
  const inputs = [...tools.values()].map((p) => obj(p.input));
  const rubro = inputs.map((i) => str(i.rubro) || str(i.texto)).find((r) => /[a-záéíóúñ]/i.test(r));
  const region = inputs.map((i) => str(i.region)).find(Boolean);
  const buyer = first("compradores_clave", "compradores").organismo ?? first("estadisticas_mercado", "top_organismos").organismo;
  if (str(buyer)) add(`¿Qué licita ${short(str(buyer), 28)}?`, `¿Qué licitaciones abiertas tiene ${str(buyer)}${rubro ? ` de ${rubro}` : ""}?`);
  if (rubro && !noProfile) {
    const en = region ? ` en ${region}` : "";
    const r = short(rubro, 24);
    if (tools.has("competidores") || tools.has("compradores_clave") || tools.has("estadisticas_mercado")) add(`Abiertas de ${r}`, `¿Qué licitaciones de ${rubro} están abiertas${en}?`);
    if (!tools.has("adjudicaciones_similares") && !main) add(`Precios de ${r}`, `¿Por cuánto se adjudica ${rubro}${en}?`);
    if (!tools.has("competidores")) add(`Quién gana en ${r}`, `¿Quiénes ganan más licitaciones de ${rubro}${en}?`);
    if (!tools.has("compradores_clave")) add(`Quién compra ${r}`, `¿Qué organismos compran más ${rubro}${en}?`);
  }

  // 4. No había nada que mostrar: otro camino útil
  if (!noProfile && !main && (empty("mis_novedades") || empty("licitaciones_en_seguimiento") || empty("mis_oportunidades"))) {
    if (!tools.has("mis_oportunidades")) add("¿Qué me recomiendas seguir?", "¿Qué licitaciones de mis perfiles me recomiendas seguir y por qué?");
    add("¿Quién compra mi rubro?", "¿Qué organismos compran más en mi rubro?");
    add("¿Con quién compito?", "¿Con quién compito en mi rubro y a qué precios ganan?");
  }

  const seen = new Set(asked.map((a) => a.trim().toLowerCase()));
  return out.filter((f) => {
    const k = f.texto.toLowerCase();
    if (f.corto !== "Sí, por favor" && seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, MAX);
}
