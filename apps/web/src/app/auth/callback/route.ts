import type { NextRequest } from "next/server";
import { redirectTo } from "@/lib/safe-redirect";

// Enlaces antiguos (flujo PKCE): se atienden en /auth/confirm, que maneja todos los casos.
export function GET(request: NextRequest) {
  return redirectTo(`/auth/confirm${request.nextUrl.search}`);
}
