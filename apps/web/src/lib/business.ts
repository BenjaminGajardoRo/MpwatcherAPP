/**
 * Datos del responsable del servicio. Aparecen en los documentos legales y el pie de página.
 * ⚠️ Completar con los datos reales antes de publicar el sitio. Mientras haya campos
 * pendientes, las páginas legales muestran un aviso (solo fuera de producción).
 */
export const BUSINESS = {
  marca: "MPWatcher",
  razonSocial: "MPWatcher",
  rut: "",                               // opcional: se muestra solo si se completa
  giro: "Servicios de información y software en línea",
  domicilio: "",                         // opcional
  emailContacto: "contacto@mpwatcher.com",
  emailPrivacidad: "privacidad@mpwatcher.com", // canal para ejercer derechos sobre datos personales
  sitio: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  representante: "",                     // opcional
  origen: "Proyecto APT · Duoc UC",
  ciudadTribunales: "Santiago",
} as const;

/**
 * Condiciones de los proveedores que afectan lo que se declara en la política de privacidad.
 * Cambiar a `true` SOLO cuando sea cierto (p. ej. al activar facturación en Google AI Studio).
 */
export const PROVIDERS = {
  geminiPlanPagado: false,   // tier pagado: Google no usa el contenido para mejorar sus productos
  pagosHabilitados: !!process.env.MERCADOPAGO_ACCESS_TOKEN && !!process.env.MERCADOPAGO_WEBHOOK_SECRET,   // Mercado Pago
  emailHabilitado: false,    // envío de correos con Resend
  hosting: "Servidor propio del responsable (Chile)",
  hostingUbicacion: "Chile",
} as const;

/** Un dato está completo si no está vacío ni es un marcador "[...]". */
export const filled = (v: string) => v !== "" && !v.startsWith("[");

/** Correos aún sin definir: los documentos legales los citan como canal de contacto. */
export const businessPending = [BUSINESS.emailContacto, BUSINESS.emailPrivacidad].some((v) => !filled(v));
