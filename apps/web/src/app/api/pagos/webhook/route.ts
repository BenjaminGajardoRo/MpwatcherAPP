import { handleNotification } from "@/lib/billing";
import { validSignature } from "@/lib/mercadopago";

/**
 * Avisos de Mercado Pago. Sin firma válida se rechaza. Si algo falla se responde 500
 * para que Mercado Pago vuelva a intentar más tarde.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const raw = await req.text();
  if (raw.length > 20_000) return new Response(null, { status: 413 });
  let body: { type?: unknown; data?: { id?: unknown } } = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch { return new Response(null, { status: 400 }); }

  // El id firmado es el de la dirección; el del cuerpo no se usa
  const dataId = url.searchParams.get("data.id");
  const type = url.searchParams.get("type") ?? (typeof body?.type === "string" ? body.type : "");
  if (!validSignature({ signature: req.headers.get("x-signature"), requestId: req.headers.get("x-request-id"), dataId })) {
    return new Response(null, { status: 401 });
  }
  try {
    await handleNotification(type, dataId!);
    return new Response(null, { status: 200 });
  } catch (e) {
    console.error("webhook pagos", type, e instanceof Error ? e.message : e);
    return new Response(null, { status: 500 });
  }
}
