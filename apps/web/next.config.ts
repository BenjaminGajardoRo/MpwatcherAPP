import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

// Un único .env en la raíz del monorepo. (@next/env cachea la carga de apps/web,
// por eso se lee aquí explícitamente; no sobrescribe variables ya definidas.)
const rootEnv = path.resolve(__dirname, "../../.env");
if (fs.existsSync(rootEnv)) {
  for (const line of fs.readFileSync(rootEnv, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && m[2].trim() !== "" && process.env[m[1]] === undefined) process.env[m[1]] = m[2].trim();
  }
}

// Las públicas se inyectan explícitamente para que lleguen también al middleware (edge) y al navegador
const PUBLIC_KEYS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_VAPID_PUBLIC_KEY", "NEXT_PUBLIC_SITE_URL"];

// Cabeceras de seguridad. Next inserta scripts en línea, por eso script-src los permite; 'unsafe-eval' solo en desarrollo.
const dev = process.env.NODE_ENV !== "production";
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' ${process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""} https://cloudflareinsights.com${dev ? " ws:" : ""}`,
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");
const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: CSP },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  distDir: process.env.NEXT_DIST_DIR ?? ".next", // permite probar una copia sin tocar la que está publicada
  headers: async () => [{ source: "/:path*", headers: SECURITY_HEADERS }],
  env: Object.fromEntries(PUBLIC_KEYS.map((k) => [k, process.env[k] ?? ""])),
};

export default nextConfig;
