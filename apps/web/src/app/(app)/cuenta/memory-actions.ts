"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import type { MemoryItem } from "./memory-manager";

export async function addMemory(fact: string): Promise<{ error?: string; item?: MemoryItem }> {
  const text = fact.trim().slice(0, 300);
  if (text.length < 3) return { error: "Escribe una preferencia un poco más larga." };
  const { supabase, user, org } = await getSession();
  if (!user || !org) return { error: "Sesión expirada." };
  const { data, error } = await supabase
    .from("org_memory")
    .insert({ org_id: org.id, fact: text, source: "usuario", created_by: user.id })
    .select("id, fact, source, created_at")
    .single();
  if (error) return { error: error.message.includes("MEMORY_LIMIT") ? "Máximo 30 preferencias. Elimina alguna para agregar otra." : "No se pudo guardar." };
  revalidatePath("/cuenta");
  return { item: data as MemoryItem };
}

/** Derecho de supresión: la preferencia se elimina de verdad, no solo se desactiva. */
export async function removeMemory(id: number) {
  const { supabase } = await getSession();
  await supabase.from("org_memory").delete().eq("id", id);
  revalidatePath("/cuenta");
}
