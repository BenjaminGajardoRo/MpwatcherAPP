"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/supabase/server";
import type { ApiKey } from "./api-keys";

/** Crea una clave API. El token se devuelve una sola vez; en la base solo queda su hash. */
export async function createApiKey(name: string): Promise<{ error?: string; token?: string; key?: ApiKey }> {
  const label = name.trim().slice(0, 60);
  if (label.length < 2) return { error: "Ponle un nombre a la clave." };
  const { supabase } = await getSession();
  const token = "mpw_" + crypto.randomBytes(24).toString("base64url");
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  const prefix = token.slice(0, 10);
  const { data: id, error } = await supabase.rpc("create_api_key", { p_name: label, p_hash: hash, p_prefix: prefix });
  if (error) {
    const msg = error.message.includes("api_keys") ? "Máximo 5 claves activas."
      : error.message.includes("api_access") ? "Tu plan no incluye acceso a la API."
      : error.message.includes("forbidden") ? "Solo los administradores pueden crear claves." : "No se pudo crear la clave.";
    return { error: msg };
  }
  revalidatePath("/cuenta");
  return { token, key: { id: id as string, name: label, prefix, last_used_at: null, created_at: new Date().toISOString() } };
}

export async function revokeApiKey(id: string) {
  const { supabase } = await getSession();
  await supabase.rpc("revoke_api_key", { p_id: id });
  revalidatePath("/cuenta");
}
