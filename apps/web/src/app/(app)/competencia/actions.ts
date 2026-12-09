"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/supabase/server";

const RUT_RE = /^\d{7,9}-[\dK]$/;

/** Empieza a rastrear un competidor (solo plan Pro; la base lo vuelve a comprobar). */
export async function trackCompetitor(rut: string, nombre: string): Promise<{ error?: string }> {
  const { supabase, user, org, plan } = await getSession();
  if (!user || !org) return { error: "Sesión expirada. Vuelve a ingresar." };
  if (plan !== "team") return { error: "El rastreo de competencia está en el plan Pro." };
  const r = rut.toUpperCase().replace(/\./g, "").trim();
  if (!RUT_RE.test(r)) return { error: "RUT no válido." };
  const { error } = await supabase.from("tracked_competitors").insert({ org_id: org.id, rut: r, nombre: nombre.slice(0, 200), created_by: user.id });
  if (error) {
    if (error.code === "23505") return {};
    if (error.message.includes("PLAN_LIMIT")) return { error: "Llegaste al máximo de 30 competidores rastreados. Quita alguno para agregar otro." };
    if (error.code === "23514") return { error: "Las personas naturales no se pueden rastrear." };
    console.error("trackCompetitor", error.message);
    return { error: "No pudimos agregarlo. Intenta nuevamente." };
  }
  revalidatePath("/competencia", "layout");
  return {};
}

export async function untrackCompetitor(rut: string): Promise<{ error?: string }> {
  const { supabase, user, org } = await getSession();
  if (!user || !org) return { error: "Sesión expirada. Vuelve a ingresar." };
  const { error } = await supabase.from("tracked_competitors").delete().eq("org_id", org.id).eq("rut", rut);
  if (error) return { error: "No pudimos quitarlo. Intenta nuevamente." };
  revalidatePath("/competencia", "layout");
  return {};
}

export type Found = { rut: string; nombre: string; ganadas: number };

export async function searchCompetitors(q: string): Promise<Found[]> {
  const { supabase, user } = await getSession();
  if (!user || q.trim().length < 3) return [];
  const { data } = await supabase.rpc("search_competitors", { p_q: q.slice(0, 100) });
  return (data as Found[] | null) ?? [];
}
