import { NextResponse } from "next/server";
import { isPaidPlan, PLAN_COOKIE } from "@/lib/plans";
import { getSession } from "@/lib/supabase/server";

/** Botones de la portada: con sesión van directo al plan; sin sesión pasan por el registro y el plan se recuerda. */
export async function GET(_: Request, { params }: { params: Promise<{ plan: string }> }) {
  const { plan } = await params;
  const go = (Location: string) => new NextResponse(null, { status: 303, headers: { Location, "Cache-Control": "no-store" } });
  if (!isPaidPlan(plan)) return go("/#planes");
  const { user } = await getSession();
  if (user) {
    const res = go(`/cuenta/plan?contratar=${plan}`);
    res.cookies.delete(PLAN_COOKIE);
    return res;
  }
  const res = go(`/registro?plan=${plan}`);
  res.cookies.set(PLAN_COOKIE, plan, { httpOnly: true, sameSite: "lax", secure: true, maxAge: 60 * 60 * 24, path: "/" });
  return res;
}
