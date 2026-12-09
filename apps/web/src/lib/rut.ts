/** Utilidades de RUT chileno (módulo 11). */

export function cleanRut(input: string): string {
  return input.replace(/[^0-9kK]/g, "").toUpperCase();
}

export function computeDv(body: string): string {
  let sum = 0;
  let mul = 2;
  for (let i = body.length - 1; i >= 0; i--) {
    sum += Number(body[i]) * mul;
    mul = mul === 7 ? 2 : mul + 1;
  }
  const r = 11 - (sum % 11);
  return r === 11 ? "0" : r === 10 ? "K" : String(r);
}

export function isValidRut(input: string): boolean {
  const c = cleanRut(input);
  if (c.length < 8 || c.length > 9) return false;
  const body = c.slice(0, -1);
  if (!/^\d+$/.test(body)) return false;
  return computeDv(body) === c.slice(-1);
}

/** "779324974" → "77.932.497-4" (formato que usa Mercado Público) */
export function formatRut(input: string): string {
  const c = cleanRut(input);
  const body = c.slice(0, -1);
  return `${body.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}-${c.slice(-1)}`;
}

/** Clave canónica para guardar: "77932497-4" */
export const rutKey = (input: string) => {
  const c = cleanRut(input);
  return `${c.slice(0, -1)}-${c.slice(-1)}`;
};
