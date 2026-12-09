"use server";

import { getSession } from "@/lib/supabase/server";

/** Guarda qué ítems del checklist marcó el usuario. */
export async function saveChecklistProgress(codigo: string, progress: Record<string, boolean>) {
  const { supabase } = await getSession();
  await supabase.from("tender_checklists").update({ progress }).eq("tender_codigo", codigo);
}
