/** Planes que se pueden contratar desde la portada y cookie que recuerda el elegido durante el registro. */
// Los códigos internos se mantienen ("pro" = Base, "team" = Pro) para no romper pagos ya creados
export const PAID_PLANS: Record<string, string> = { pro: "Base", team: "Pro" };
export const PLAN_NAMES: Record<string, string> = { free: "Sin plan", pro: "Base", team: "Pro" };
export const TRIAL_DAYS = 7;
export const PLAN_COOKIE = "mpw_plan";
export const isPaidPlan = (p: string | null | undefined): p is string => !!p && Object.hasOwn(PAID_PLANS, p);
