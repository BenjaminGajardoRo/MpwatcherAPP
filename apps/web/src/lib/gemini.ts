import "server-only";

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

async function call(model: string, method: string, body: unknown) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`${BASE}/${model}:${method}`, {
      method: "POST",
      headers: { "x-goog-api-key": process.env.GEMINI_API_KEY!, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    if (res.ok) return res.json();
    if (res.status === 503 || res.status === 500) {
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      continue;
    }
    throw new Error(`Gemini ${model} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  throw new Error(`Gemini ${model} no disponible`);
}

/** Embedding de un texto de consulta (perfil de búsqueda del usuario). */
export async function embedQuery(text: string): Promise<number[]> {
  const model = process.env.GEMINI_EMBEDDING_MODEL ?? "gemini-embedding-001";
  const json = await call(model, "embedContent", {
    content: { parts: [{ text: text.slice(0, 8000) }] },
    taskType: "RETRIEVAL_QUERY",
    outputDimensionality: Number(process.env.GEMINI_EMBEDDING_DIM ?? 768),
  });
  return json.embedding.values as number[];
}

export type ProfileSuggestion = {
  nombre_perfil: string;
  descripcion: string;
  palabras_clave: string[];
  rubros: string[];
};

/**
 * Propone un perfil de búsqueda a partir de lo que se sabe de la empresa.
 * Los rubros se eligen SOLO desde el catálogo entregado (códigos válidos).
 */
export async function suggestProfile(input: {
  razon_social?: string;
  actividad?: string;
  descripcion?: string;
  historial?: { nombre: string; productos: string[] }[];
  ordenes?: string[];
  productos?: string[];
  catalogo: { codigo: string; nombre: string; segmento: string }[];
}): Promise<ProfileSuggestion> {
  const model = process.env.GEMINI_MODEL_FAST ?? "gemini-3.5-flash-lite";
  const prompt = [
    input.razon_social && `Razón social: ${input.razon_social}`,
    input.actividad && `Actividad económica registrada (giro): ${input.actividad}`,
    input.descripcion && `Descripción entregada por la empresa: ${input.descripcion}`,
    input.historial?.length &&
      `Rubros en los que ya vendió al Estado:\n${input.historial.map((h) => `- ${h.nombre}: ${h.productos.join(", ")}`).join("\n")}`,
    input.productos?.length && `Productos que más le ha vendido al Estado: ${input.productos.join(", ")}`,
    input.ordenes?.length && `Órdenes de compra recientes:\n${input.ordenes.map((o) => `- ${o}`).join("\n")}`,
    `\nCatálogo de rubros disponibles (código · nombre):\n${input.catalogo.map((c) => `${c.codigo} · ${c.nombre} (${c.segmento})`).join("\n")}`,
  ].filter(Boolean).join("\n");

  const json = await call(model, "generateContent", {
    systemInstruction: {
      parts: [{
        text: `Eres asesor de pymes chilenas que venden al Estado vía Mercado Público.
Con los datos de la empresa, propone un perfil de búsqueda de licitaciones:
- "nombre_perfil": 2-5 palabras que resuman el negocio.
- "descripcion": 1-2 frases en primera persona plural sobre qué productos/servicios ofrece (ej. "Ofrecemos…").
- "palabras_clave": 6-10 términos de búsqueda en minúsculas, en español de Chile, sobre PRODUCTOS o SERVICIOS
  (nunca nombres de compradores, ciudades ni regiones). Incluye sinónimos y términos que usan las bases de licitación.
  Escribe con ortografía correcta (tildes incluidas).
- "rubros": 1-4 códigos tomados EXCLUSIVAMENTE del catálogo entregado, los más afines al negocio.
Si la información es escasa, infiere de forma conservadora a partir de la razón social y el giro.`,
      }],
    },
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: "application/json",
      temperature: 0.3,
      responseSchema: {
        type: "OBJECT",
        properties: {
          nombre_perfil: { type: "STRING" },
          descripcion: { type: "STRING" },
          palabras_clave: { type: "ARRAY", items: { type: "STRING" } },
          rubros: { type: "ARRAY", items: { type: "STRING" } },
        },
        required: ["nombre_perfil", "descripcion", "palabras_clave", "rubros"],
      },
    },
  });
  const text = json?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "{}";
  const s = JSON.parse(text) as ProfileSuggestion;
  const valid = new Set(input.catalogo.map((c) => c.codigo));
  return {
    nombre_perfil: s.nombre_perfil?.trim() ?? "",
    descripcion: s.descripcion?.trim() ?? "",
    palabras_clave: [...new Set((s.palabras_clave ?? []).map((k) => k.trim().toLowerCase()).filter(Boolean))],
    rubros: (s.rubros ?? []).filter((r) => valid.has(r)),
  };
}
