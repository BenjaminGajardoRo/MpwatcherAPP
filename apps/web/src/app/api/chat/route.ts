import { convertToModelMessages, hasToolCall, stepCountIs, streamText, type UIMessage } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { buildTools } from "@/lib/agent/tools";
import { CHAT_PROMPT_VERSION, chatSystemPrompt } from "@/lib/agent/prompt";
import { MAX_CHAT_CHARS } from "@/lib/agent/scope";
import { createAdminClient, createClient, getSession } from "@/lib/supabase/server";

export const maxDuration = 60;

const google = createGoogleGenerativeAI({ apiKey: process.env.GEMINI_API_KEY });
// Cadena de modelos: si uno responde 429/503 (cuota o saturación), se pausa y se usa el siguiente.
const CHAIN = (process.env.GEMINI_MODEL_CHAT_CHAIN ?? process.env.GEMINI_MODEL_CHAT ?? "gemini-3.5-flash-lite")
  .split(",").map((m) => m.trim()).filter(Boolean);
const cooldown = new Map<string, number>(); // modelo → hasta cuándo evitarlo (memoria del proceso)
const pickModel = () => CHAIN.find((m) => (cooldown.get(m) ?? 0) < Date.now()) ?? CHAIN[0];
function penalize(model: string, error: unknown) {
  const msg = String((error as { message?: string })?.message ?? error);
  if (/429|quota|RESOURCE_EXHAUSTED/i.test(msg)) cooldown.set(model, Date.now() + 60 * 60_000); // cuota: 1 h
  else if (/503|overloaded|high demand|UNAVAILABLE/i.test(msg)) cooldown.set(model, Date.now() + 5 * 60_000); // saturación: 5 min
}
const MAX_HISTORY = 20; // mensajes que se envían al modelo (controla costo)

const json = (body: unknown, status: number) => Response.json(body, { status });

/**
 * El navegador manda solo el mensaje nuevo. El historial se lee de la base, así nadie puede
 * inventar respuestas anteriores del asistente para sacarlo de su tema.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 20_000) return json({ error: "El mensaje es demasiado largo." }, 413);
  let body: { id?: unknown; text?: unknown };
  try { body = JSON.parse(raw) ?? {}; } catch { return json({ error: "Solicitud inválida" }, 400); }
  const threadId = typeof body.id === "string" ? body.id : "";
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!/^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(threadId) || !text) return json({ error: "Solicitud inválida" }, 400);
  if (text.length > MAX_CHAT_CHARS) return json({ error: `Tu mensaje supera los ${MAX_CHAT_CHARS} caracteres. Acórtalo, por favor.` }, 413);

  const db = await createClient();
  const { user, org, plan } = await getSession();
  if (!user || !org) return json({ error: "Debes iniciar sesión." }, 401);
  const admin = createAdminClient();

  // La conversación debe ser de este usuario (o nueva)
  const { data: thread, error: threadError } = await admin.from("chat_threads").select("user_id").eq("id", threadId).maybeSingle();
  if (threadError) return json({ error: "No pudimos abrir la conversación. Intenta nuevamente." }, 503);
  if (thread && thread.user_id !== user.id) return json({ error: "Conversación no encontrada." }, 404);

  // Cuota mensual de mensajes del plan
  const { data: quota } = await db.rpc("consume_quota", { p_metric: "chat_messages" });
  if (!quota) return json({ error: "No pude responder. Intenta nuevamente." }, 503);
  if (!quota.allowed) {
    return json({ error: `Usaste los ${quota.limit ?? 0} mensajes de chat de tu plan este mes. Se renuevan el próximo mes o puedes cambiar a un plan mayor.` }, 429);
  }
  let refunded = false;
  const refund = async () => {
    if (refunded) return;
    refunded = true;
    await admin.rpc("refund_quota", { p_org: org.id, p_metric: "chat_messages" });
  };

  const startedAt = new Date().toISOString();
  const MODEL = pickModel();
  const userMessage: UIMessage = { id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] };
  let runId: number | string | undefined;
  try {
    if (!thread) {
      const { error } = await admin.from("chat_threads").insert({ id: threadId, org_id: org.id, user_id: user.id, title: text.slice(0, 80) });
      if (error) throw new Error(error.message);
    }
    const [{ data: run }, { data: memory }, { data: profiles }, { data: company }, { data: past }] = await Promise.all([
      admin.from("agent_runs").insert({ org_id: org.id, user_id: user.id, kind: "chat", trigger: threadId, model: MODEL }).select("id").single(),
      db.from("org_memory").select("fact").eq("org_id", org.id).eq("active", true).order("created_at").limit(30),
      db.from("watch_profiles").select("name, description, keywords, excluded_keywords, regions").eq("org_id", org.id).eq("active", true).order("created_at").limit(10),
      db.from("organizations").select("actividad").eq("id", org.id).maybeSingle(),
      admin.from("chat_messages").select("id, role, parts").eq("thread_id", threadId).order("created_at", { ascending: false }).limit(MAX_HISTORY - 1),
    ]);
    runId = run?.id;
    const history = (past ?? []).reverse() as unknown as UIMessage[];
    while (history.length && history[0].role !== "user") history.shift(); // el modelo exige partir con el usuario

    const result = streamText({
      model: google(MODEL),
      system: chatSystemPrompt({
        empresa: org.razon_social, actividad: company?.actividad, plan,
        perfiles: (profiles ?? []).map((p) => ({
          name: p.name, description: p.description, keywords: p.keywords ?? [], excluded: p.excluded_keywords ?? [], regions: p.regions ?? [],
        })),
        memoria: (memory ?? []).map((m) => m.fact),
      }),
      messages: await convertToModelMessages([...history, userMessage], { ignoreIncompleteToolCalls: true }),
      tools: buildTools(db, { orgId: org.id, userId: user.id }),
      // Primer paso obligatorio: consultar datos, responder algo del tema o declararlo fuera de tema
      prepareStep: ({ stepNumber }) => ({ toolChoice: stepNumber === 0 ? "required" : "auto" }),
      stopWhen: [stepCountIs(8), hasToolCall("fuera_de_tema")],
      maxOutputTokens: 3000,
      temperature: 0.2,
      onFinish: async (e) => {
        const steps = e.steps.map((s) => ({ tools: s.toolCalls.map((c) => c.toolName), finish: s.finishReason, raw: s.rawFinishReason }));
        // Gemini a veces corta la respuesta sin motivo: se deja registro y no se descuenta el mensaje
        if (e.finishReason === "other") {
          console.error("chat: respuesta cortada", MODEL, e.rawFinishReason);
          await admin.rpc("refund_quota", { p_org: org.id, p_metric: "chat_messages" });
        }
        if (!runId) return;
        await admin.from("agent_runs").update({
          status: "ok", steps, finished_at: new Date().toISOString(),
          tokens_in: e.totalUsage?.inputTokens ?? 0, tokens_out: e.totalUsage?.outputTokens ?? 0,
        }).eq("id", runId);
      },
      onError: async ({ error }) => {
        console.error("chat", MODEL, error);
        penalize(MODEL, error);
        await refund();
        if (runId) {
          await admin.from("agent_runs").update({ status: "error", error: String(error).slice(0, 500), finished_at: new Date().toISOString() }).eq("id", runId);
        }
      },
    });

    return result.toUIMessageStreamResponse({
      originalMessages: [userMessage],
      generateMessageId: () => crypto.randomUUID(), // ids estables para guardar cada mensaje
      messageMetadata: ({ part }) => ({ prompt: CHAT_PROMPT_VERSION, ...(part.type === "finish" ? { cortada: part.finishReason === "other" || part.finishReason === "length" } : {}) }),
      sendReasoning: false,
      onError: () => "No pude completar la respuesta. Intenta nuevamente en unos segundos.",
      onFinish: async ({ responseMessage }) => {
        if (refunded || !responseMessage.parts.length) return;
        const { error } = await admin.from("chat_messages").insert([
          { id: userMessage.id, thread_id: threadId, role: "user", parts: userMessage.parts, created_at: startedAt },
          { id: responseMessage.id, thread_id: threadId, role: "assistant", parts: responseMessage.parts, created_at: new Date().toISOString() },
        ]);
        if (error) console.error("chat save", error.message);
        await admin.from("chat_threads").update({ updated_at: new Date().toISOString() }).eq("id", threadId);
      },
    });
  } catch (e) {
    console.error("chat", e);
    await refund();
    if (runId) await admin.from("agent_runs").update({ status: "error", error: String(e).slice(0, 500), finished_at: new Date().toISOString() }).eq("id", runId);
    return json({ error: "No pude responder. Intenta nuevamente." }, 500);
  }
}
