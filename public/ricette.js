// Ricette che si adattano ai macro di ognuno.
// Ogni ingrediente ha un ruolo: P (proteine), C (carboidrati), F (grassi aggiunti), V (fisso: verdure, condimenti).
// Si cerca per ogni gruppo P/C/F un moltiplicatore (0,4-3; grassi 0,3-2) che porti il piatto più vicino ai macro del pasto.
export const MEAL_SHARE = { Colazione: 0.25, Pranzo: 0.35, Cena: 0.3, Spuntino: 0.12 };
const G = ['P', 'C', 'F'];

// grammi arrotondati come si pesano in cucina: uova intere, sotto i 20 g al grammo, poi a 5 g
const roundG = (i, g) => (i.u ? Math.max(1, Math.round(g / i.u)) * i.u : g < 20 ? Math.max(1, Math.round(g)) : Math.round(g / 5) * 5);
const macros = (items) => items.reduce((a, i) => a.map((v, k) => v + (i.m[k] * i.g) / 100), [0, 0, 0, 0]);

export function scaleRecipe(r, t) {
  if (!t) return pack(r.ing.map((i) => ({ ...i })), 1);
  const T = [t.p, t.c, t.f].map((x) => Math.max(1, x));
  const grp = Object.fromEntries(G.map((g) => [g, macros(r.ing.filter((i) => i.r === g)).slice(1)]));
  const fix = macros(r.ing.filter((i) => i.r === 'V')).slice(1);
  const s = { P: 1, C: 1, F: 1 };
  for (let it = 0; it < 80; it++) for (const g of G) {
    const v = grp[g]; if (!v.some((x) => x > 0)) continue;
    let num = 0, den = 0;
    for (let k = 0; k < 3; k++) {
      const rest = fix[k] + G.filter((h) => h !== g).reduce((a, h) => a + s[h] * grp[h][k], 0);
      num += (v[k] * (T[k] - rest)) / T[k] ** 2; den += v[k] ** 2 / T[k] ** 2;
    }
    s[g] = Math.min(g === 'F' ? 2 : 3, Math.max(g === 'F' ? 0.3 : 0.4, den ? num / den : 1)); // i grassi aggiunti al massimo il doppio
  }
  return pack(r.ing.map((i) => ({ ...i, g: i.r === 'V' ? i.g : roundG(i, i.g * s[i.r]) })), s);
}
function pack(items, s) {
  const [kcal, p, c, f] = macros(items);
  return { items, s, kcal: Math.round(kcal), p: Math.round(p), c: Math.round(c), f: Math.round(f) };
}
// "2 uova (120 g)" oppure "150 g"
export const qty = (i) => (i.u ? `${i.g / i.u} ${i.g / i.u === 1 ? i.un[0] : i.un[1]} <span class="muted">(${i.g} g)</span>` : `${i.g} g`);
// macro del singolo pasto: quota delle calorie del giorno, divisa con le percentuali scelte
export const mealTarget = (tg, meal) => (tg ? { kcal: Math.round(tg.kcal * MEAL_SHARE[meal]), p: tg.p * MEAL_SHARE[meal], c: tg.c * MEAL_SHARE[meal], f: tg.f * MEAL_SHARE[meal] } : null);
