"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { embedQuery } from "@/lib/gemini";
import { createAdminClient, getSession } from "@/lib/supabase/server";
import { track } from "@/lib/analytics";

export type ProfileState = { error?: string };

const list = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split(/[,\n]/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .filter((s, i, a) => a.indexOf(s) === i);

const money = z.preprocess((v) => {
  const s = String(v ?? "").replace(/[^\d]/g, "");
  return s ? Number(s) : null;
}, z.number().nonnegative().nullable());

const schema = z.object({
  name: z.string().trim().min(2, "Ponle un nombre al perfil.").max(80),
  description: z.string().trim().max(1000).optional(),
  keywords: z.array(z.string().max(60)),
  excluded_keywords: z.array(z.string().max(60)),
  unspsc: z.array(z.string().regex(/^\d{2,8}$/, "Los códigos UNSPSC son numéricos (2 a 8 dígitos).")),
  regions: z.array(z.string()),
  categorias: z.array(z.string().regex(/^\d{4}$/)).max(8, "Elige hasta 8 rubros."),
  tipos: z.array(z.string()),
  monto_min: money,
  monto_max: money,
  min_score: z.coerce.number().min(0.1).max(0.9),
});

export async function saveProfile(_: ProfileState, formData: FormData): Promise<ProfileState> {
  const { supabase, org } = await getSession();
  if (!org) return { error: "No encontramos tu organización. Vuelve a iniciar sesión." };

  const parsed = schema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") ?? "",
    keywords: list(formData.get("keywords")),
    excluded_keywords: list(formData.get("excluded_keywords")),
    unspsc: list(formData.get("unspsc")),
    regions: formData.getAll("regions").map(String),
    categorias: list(formData.get("categorias")),
    tipos: formData.getAll("tipos").map(String),
    monto_min: formData.get("monto_min"),
    monto_max: formData.get("monto_max"),
    min_score: formData.get("min_score") ?? 0.4,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const p = parsed.data;
  if (!p.keywords.length && !p.description && !p.categorias.length) {
    return { error: "Elige al menos un rubro, una palabra clave o describe qué vendes." };
  }
  if (p.monto_min !== null && p.monto_max !== null && p.monto_min > p.monto_max) {
    return { error: "El monto mínimo no puede ser mayor que el máximo." };
  }

  const id = String(formData.get("id") ?? "");
  const row = { ...p, org_id: org.id, description: p.description || null };
  const query = id
    ? supabase.from("watch_profiles").update(row).eq("id", id).select("id").single()
    : supabase.from("watch_profiles").insert(row).select("id").single();
  const { data, error } = await query;
  if (error) {
    if (error.message.includes("PLAN_LIMIT")) {
      return { error: `${error.hint ?? "Alcanzaste el límite de tu plan."} Cambia de plan para ampliarlo.` };
    }
    return { error: "No pudimos guardar el perfil. Intenta nuevamente." };
  }

  // Embedding semántico del perfil: lo que vende + palabras clave
  try {
    const text = [p.description, p.keywords.length ? `Palabras clave: ${p.keywords.join(", ")}` : ""].filter(Boolean).join("\n");
    const vector = await embedQuery(text);
    await supabase.from("watch_profiles").update({ embedding: `[${vector.join(",")}]` }).eq("id", data.id);
  } catch (e) {
    console.error("embed profile", e);  // sin embedding, el matching usa solo palabras clave
  }

  // Búsqueda inicial de coincidencias. El perfil ya se guardó con la sesión del usuario (RLS);
  // la búsqueda corre con la clave de servicio porque, con la base en frío, puede superar
  // el tiempo máximo de 8 s que Supabase impone a las consultas de usuarios.
  const { error: matchError } = await createAdminClient().rpc("match_profile", { p_profile_id: data.id });
  if (matchError) console.error("match_profile", matchError.message);
  track("profile_saved", { userId: (await getSession()).user?.id, props: { nuevo: !id, rubros: p.categorias.length, palabras: p.keywords.length } });
  revalidatePath("/perfiles");
  revalidatePath("/panel");
  redirect(`/panel?p=${data.id}&perfil=ok`);
}

export async function deleteProfile(id: string): Promise<{ error?: string }> {
  const { supabase, user } = await getSession();
  if (!user) return { error: "Sesión expirada. Vuelve a ingresar." };
  const { error } = await supabase.from("watch_profiles").delete().eq("id", id);
  if (error) {
    console.error("deleteProfile", error.message);
    return { error: "No pudimos eliminar el perfil. Intenta nuevamente." };
  }
  revalidatePath("/", "layout");
  return {};
}

export async function toggleProfile(formData: FormData) {
  const { supabase } = await getSession();
  const id = String(formData.get("id"));
  const active = formData.get("active") === "true";
  // Solo si la fila cambió de verdad (RLS) se recalcula con la clave de servicio
  const { data, error } = await supabase.from("watch_profiles").update({ active }).eq("id", id).select("id").maybeSingle();
  if (error) throw new Error("No pudimos cambiar el estado del perfil.");
  if (data && active) await createAdminClient().rpc("match_profile", { p_profile_id: id });
  revalidatePath("/perfiles");
  revalidatePath("/panel");
}
