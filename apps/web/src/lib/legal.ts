/**
 * Versiones vigentes de los documentos legales. Al cambiar el contenido de un documento,
 * sube su versión: las aceptaciones quedan registradas por versión en `legal_acceptances`.
 */
export const LEGAL = {
  terminos: { version: "1.2", fecha: "2026-12-05", titulo: "Términos y condiciones", href: "/legal/terminos" },
  privacidad: { version: "1.2", fecha: "2026-12-04", titulo: "Política de privacidad", href: "/legal/privacidad" },
  cookies: { version: "1.1", fecha: "2026-12-04", titulo: "Política de cookies", href: "/legal/cookies" },
  reembolsos: { version: "1.2", fecha: "2026-12-05", titulo: "Cancelación y reembolsos", href: "/legal/reembolsos" },
} as const;

export type LegalDoc = keyof typeof LEGAL;

export const formatLegalDate = (iso: string) =>
  new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(iso));
