// Envío de notificaciones Web Push (VAPID). Las claves se generaron al configurar el proyecto.
import webpush from 'npm:web-push@3.6.7';
import { env } from './runtime.ts';

let configured = false;
function setup() {
  if (configured) return;
  webpush.setVapidDetails(env('VAPID_SUBJECT', 'mailto:soporte@mpwatcher.com'), env('NEXT_PUBLIC_VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'));
  configured = true;
}

export type PushTarget = { user_id: string; endpoint: string; p256dh: string; auth: string };
export type PushPayload = { title: string; body: string; url: string; tag?: string };

/** Devuelve 'ok', 'gone' (suscripción inválida: borrarla) o 'error'. */
export async function sendPush(t: PushTarget, payload: PushPayload): Promise<'ok' | 'gone' | 'error'> {
  setup();
  try {
    await webpush.sendNotification(
      { endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } },
      JSON.stringify(payload),
      { TTL: 60 * 60 * 24, urgency: 'normal' },
    );
    return 'ok';
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return 'gone';
    console.error('push', status, (e as Error).message);
    return 'error';
  }
}
