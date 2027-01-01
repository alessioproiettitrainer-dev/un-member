// Ricette che si adattano ai macro di ognuno.
// Ogni ingrediente ha un ruolo: P (proteine), C (carboidrati), F (grassi aggiunti), V (fisso: verdure, condimenti).
// Si cerca per ogni gruppo P/C/F un moltiplicatore (0,4-3; grassi 0,3-2) che porti il piatto più vicino ai macro del pasto.
// peso di ogni pasto nella giornata; si divide per i pasti che la persona fa davvero (profile.mealPlan, spuntini 0-2)
const W = { Colazione: 25, Pranzo: 35, Cena: 30, Spuntino: 10 };
export const DEF_PLAN = { Colazione: 1, Pranzo: 1, Cena: 1, Spuntino: 1 };
export const mealShare = (plan, meal) => { const pl = { ...DEF_PLAN, ...plan }, tot = Object.keys(W).reduce((a, k) => a + W[k] * (pl[k] || 0), 0);
  return pl[meal] ? W[meal] / tot : W[meal] / (tot + W[meal]); }; // pasto che di solito non fa: come un pasto in più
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
  // se il piatto resta sotto le calorie del pasto (es. mancano molti grassi ma l'olio è al massimo),
  // le calorie che mancano si coprono prima con i carboidrati, poi con le proteine (fino a 4 volte la dose base)
  const kc = (v) => 4 * v[0] + 4 * v[1] + 9 * v[2];
  if (t.kcal) for (const g of ['C', 'P']) {
    const gk = kc(grp[g]); if (!gk) continue;
    const cur = kc(fix) + G.reduce((a, h) => a + s[h] * kc(grp[h]), 0), miss = t.kcal * 0.98 - cur;
    if (miss > 0) s[g] = Math.min(4, s[g] + miss / gk);
  }
  return pack(r.ing.map((i) => ({ ...i, g: i.r === 'V' ? i.g : roundG(i, i.g * s[i.r]) })), s);
}
function pack(items, s) {
  const [kcal, p, c, f] = macros(items);
  return { items, s, kcal: Math.round(kcal), p: Math.round(p), c: Math.round(c), f: Math.round(f) };
}
// "2 uova (120 g)" oppure "150 g"
export const qty = (i) => (i.u ? `${i.g / i.u} ${i.g / i.u === 1 ? i.un[0] : i.un[1]} <span class="muted">(${i.g} g)</span>` : `${i.g} g`);
// macro del singolo pasto: la sua quota delle calorie del giorno, divisa con le percentuali dei macro
export const mealTarget = (tg, meal, plan) => { const q = mealShare(plan, meal); return tg ? { kcal: Math.round(tg.kcal * q), p: tg.p * q, c: tg.c * q, f: tg.f * q } : null; };
// macro del pasto contando quello che hai già segnato oggi nel diario: quello che manca alla giornata
// si divide tra i pasti che restano (questo compreso), con gli stessi pesi; se hai già sforato resta la quota normale
export const mealTargetLeft = (tg, meal, plan, eaten) => {
  const base = mealTarget(tg, meal, plan); if (!tg || !eaten?.length) return { t: base, left: null };
  const pl = { ...DEF_PLAN, ...plan }, done = new Set(eaten.map((f) => f.meal));
  const snLeft = Math.max(0, (pl.Spuntino || 0) - (done.has('Spuntino') ? 1 : 0)); // spuntini che restano
  const rest = Object.keys(W).map((k) => [k, k === 'Spuntino' ? (meal === k ? Math.max(1, snLeft) : snLeft) : k === meal ? 1 : !done.has(k) && pl[k] ? 1 : 0]);
  const tot = rest.reduce((a, [k, n]) => a + W[k] * n, 0), q = W[meal] / tot;
  const sum = (key) => eaten.reduce((a, f) => a + (Number(f[key]) || 0), 0);
  const left = { kcal: tg.kcal - sum('kcal'), p: tg.p - sum('protein'), c: tg.c - sum('carbs'), f: tg.f - sum('fat') };
  if (left.kcal < 150) return { t: base, left, over: true }; // calorie della giornata già finite: non si azzera il pasto
  return { t: { kcal: Math.round(left.kcal * q), p: Math.max(5, left.p) * q, c: Math.max(5, left.c) * q, f: Math.max(3, left.f) * q }, left, q, last: q > 0.99 };
};
