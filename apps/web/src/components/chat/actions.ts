"use server";

import type { UIMessage } from "ai";
import { createClient } from "@/lib/supabase/server";

/** Última conversación del usuario (para retomarla al abrir el chat). */
export async function getLatestThread(): Promise<{ id: string; messages: UIMessage[] } | null> {
  const db = await createClient();
  const { data: thread } = await db.from("chat_threads").select("id").order("updated_at", { ascending: false }).limit(1).maybeSingle();
  if (!thread) return null;
  const { data: rows } = await db.from("chat_messages").select("id, role, parts").eq("thread_id", thread.id).order("created_at");
  return { id: thread.id, messages: (rows ?? []).map((r) => ({ id: r.id, role: r.role, parts: r.parts })) as UIMessage[] };
}

export async function getChatQuota(): Promise<{ used: number; limit: number }> {
  const db = await createClient();
  const { data } = await db.rpc("quota_status", { p_metric: "chat_messages" });
  return (data as { used: number; limit: number }) ?? { used: 0, limit: 0 };
}

export async function rateMessage(id: string, value: 1 | -1) {
  const db = await createClient();
  await db.from("chat_messages").update({ feedback: value }).eq("id", id);
}
