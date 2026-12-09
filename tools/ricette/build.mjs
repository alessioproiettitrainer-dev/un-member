// Costruisce ricette.json (per il server) da ricette-src.json (testi e foto) + ingredienti.txt (grammi e ruoli).
// I valori per 100 g arrivano da public/foods.js o da EXTRA qui sotto. Uso: node tools/ricette/build.mjs
import fs from 'fs';
import { FOODS } from '../../public/foods.js';
const dir = new URL('.', import.meta.url).pathname;
// [kcal, P, C, G] per 100 g, cibi che non ci sono nel database dell'app (medie CREA/USDA)
const EXTRA = { 'Tahina': [595, 17, 21, 54], 'Olive': [145, 1, 4, 15], 'Passata di pomodoro': [36, 1.3, 6.5, 0.2], 'Pangrattato': [395, 13, 72, 5], 'Farina 00': [340, 11, 72, 1],
  'Seppie': [72, 14, 0.7, 1.5], 'Salsa di soia': [53, 8, 5, 0], 'Cacao amaro': [355, 20, 11.5, 25.6], 'Riso venere (crudo)': [360, 7.5, 75, 2.5], 'Yogurt di soia': [50, 4, 2, 2.5],
  'Straccetti di soia (secchi)': [340, 50, 20, 2], 'Ghee': [900, 0, 0, 99.5] };
const DB = { ...Object.fromEntries(FOODS.map((f) => [f[0], f.slice(1, 5)])), ...EXTRA };
const src = JSON.parse(fs.readFileSync(dir + 'ricette-src.json', 'utf8'));
const ing = {};
for (const l of fs.readFileSync(dir + 'ingredienti.txt', 'utf8').split('\n')) {
  const m = l.match(/^([A-Z0-9-]+):\s*(.+)$/); if (!m) continue;
  ing[m[1]] = m[2].split(';').map((x) => x.trim()).filter(Boolean).map((x) => {
    const [, name, g, r] = x.match(/^(.+?)\s+(\d+)\s+([PCFV])$/) || [];
    if (!name || !DB[name]) throw new Error(`${m[1]}: cibo sconosciuto o riga sbagliata "${x}"`);
    return { n: name, g: Number(g), r, m: DB[name], ...(name === 'Uovo intero' ? { u: 60, un: ['uovo', 'uova'] } : {}) };
  });
}
// tipologie di dieta: Animal based = catalogo AB; vegetariana = niente carne e pesce; vegana = niente di animale
const MEAT = /pollo|tacchino|manzo|vitello|maiale|agnello|coniglio|cavallo|prosciutto|bresaola|speck|salame|mortadella|wurstel|salsiccia|hamburger|bistecca|filetto|carne|salmone|tonno|merluzzo|orata|branzino|sgombro|gamberi|calamari|cozze|polpo|sardine|platessa|pesce|seppie/i;
const ANIMAL = /uov|albume|latte(?! di)|yogurt(?! di soia)|skyr|ricotta|fiocchi di latte|mozzarella|parmigiano|grana|pecorino|emmental|scamorza|stracchino|gorgonzola|feta|formaggio|burrata|panna|burro(?! di arachidi)|ghee|miele|proteine whey|pancake|biscotti|cioccolato al latte|crema spalmabile|maionese|pesto/i;
const diets = (r, items) => { if (r.id.startsWith('AB-')) return ['Animal based'];
  const meat = items.some((i) => MEAT.test(i.n)), anim = meat || items.some((i) => ANIMAL.test(i.n));
  return ['Mediterranea', ...(!meat ? ['Vegetariana'] : []), ...(!anim ? ['Vegana'] : [])]; };
const out = src.map((r) => {
  if (!ing[r.id]) throw new Error(`Mancano gli ingredienti di ${r.id}`);
  const tot = [0, 0, 0, 0]; for (const i of ing[r.id]) i.m.forEach((v, k) => (tot[k] += (v * i.g) / 100));
  return { id: r.id, title: r.ricetta === r.ricetta.toUpperCase() ? r.ricetta[0] + r.ricetta.slice(1).toLowerCase() : r.ricetta, meals: r.pasti, img: `/img/ricette/${r.id}.webp`,
    variant: r.variante, diet: diets(r, ing[r.id]), prep: r.preparazione, subs: r.sostituzioni, ing: ing[r.id], base: tot.map((x) => Math.round(x)) };
});
fs.writeFileSync(new URL('../../ricette.json', import.meta.url), JSON.stringify(out));
console.log(out.length, 'ricette'); const cnt = {}; out.forEach((r) => r.diet.forEach((d) => (cnt[d] = (cnt[d] || 0) + 1))); console.log(cnt, out.filter((r) => r.diet.includes('Vegana')).map((r) => r.title).join(', '));
for (const r of out.filter((_, i) => i % 15 === 0)) console.log(r.id, r.title, r.base.join(' / '));
