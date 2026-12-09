import { NextResponse, type NextRequest } from "next/server";

// Enlaces antiguos (flujo PKCE): se atienden en /auth/confirm, que maneja todos los casos.
export function GET(request: NextRequest) {
  const url = request.nextUrl.clone();
  url.pathname = "/auth/confirm";
  return NextResponse.redirect(url);
}
