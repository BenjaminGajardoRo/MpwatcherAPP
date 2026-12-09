// Cliente mínimo de la API de Gemini (REST) con salida JSON estructurada,
// embeddings por lote y reintentos ante 429/503.
import { env, sleep } from './runtime.ts';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export class GeminiRateLimited extends Error {}
/** El modelo está saturado (503) tras reintentos: pausa temporal, no es un error del sistema. */
export class GeminiUnavailable extends Error {}

async function call(model: string, method: string, body: unknown) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${BASE}/${model}:${method}`, {
        method: 'POST',
        headers: { 'x-goog-api-key': env('GEMINI_API_KEY'), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(50_000), // sin tope, una respuesta colgada dejaba la tarea abierta para siempre
      });
    } catch (e) {
      throw new GeminiUnavailable(`${model}: ${e instanceof Error ? e.message : e}`);
    }
    if (res.ok) return await res.json();
    const text = await res.text();
    if (res.status === 429) throw new GeminiRateLimited(`${model} 429: ${text.slice(0, 200)}`);
    if (res.status === 503 || res.status === 500) {
      await sleep(2000 * (attempt + 1));
      continue;
    }
    throw new Error(`Gemini ${model} ${res.status}: ${text.slice(0, 300)}`);
  }
  throw new GeminiUnavailable(`Gemini ${model}: no disponible tras reintentos`);
}

export async function generateJson<T>(opts: {
  model: string;
  system: string;
  prompt: string;
  schema: Record<string, unknown>;
  fallbackModel?: string;
}): Promise<{ data: T; model: string }> {
  const body = {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents: [{ role: 'user', parts: [{ text: opts.prompt }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: opts.schema, temperature: 0.2 },
  };
  let model = opts.model;
  let res;
  try {
    res = await call(model, 'generateContent', body);
  } catch (e) {
    if (!opts.fallbackModel || e instanceof GeminiRateLimited) throw e;
    model = opts.fallbackModel;
    res = await call(model, 'generateContent', body);
  }
  const text = res?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('') ?? '';
  return { data: JSON.parse(text) as T, model };
}

export type EmbedTask = 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY' | 'SEMANTIC_SIMILARITY';

export async function embedBatch(texts: string[], taskType: EmbedTask): Promise<number[][]> {
  const model = env('GEMINI_EMBEDDING_MODEL', 'gemini-embedding-001');
  const dim = Number(env('GEMINI_EMBEDDING_DIM', '768'));
  const res = await call(model, 'batchEmbedContents', {
    requests: texts.map((t) => ({
      model: `models/${model}`,
      content: { parts: [{ text: t.slice(0, 8000) }] },
      taskType,
      outputDimensionality: dim,
    })),
  });
  return res.embeddings.map((e: { values: number[] }) => e.values);
}

export const toPgVector = (v: number[]) => `[${v.join(',')}]`;
