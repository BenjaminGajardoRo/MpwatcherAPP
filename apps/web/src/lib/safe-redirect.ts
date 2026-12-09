/** Solo permite volver a rutas internas ("/panel?x=1"); evita enviar al usuario a otro sitio. */
export function safePath(next: string | null | undefined, fallback = "/panel"): string {
  if (!next || !next.startsWith("/") || /[\\\s]/.test(next)) return fallback;
  try {
    const u = new URL(next, "http://interno.invalid");
    if (u.origin !== "http://interno.invalid") return fallback;
    const path = u.pathname + u.search + u.hash;
    return path.startsWith("//") ? fallback : path;
  } catch {
    return fallback;
  }
}
