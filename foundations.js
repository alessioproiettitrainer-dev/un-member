// KETTLEBELL FOUNDATIONS: 12 settimane, 1 kettlebell, 3 sedute a settimana (dispari A/B/A, pari B/A/B), 36 sedute.
// Stessa logica di REBUILD (cicli personali, si avanza solo con le sedute fatte, ogni seduta tiene la sua copia della
// scheda) ma modulo separato: contenuti in db.kbf, dati della persona in u.kbf (mai in publicUser). Id interno 'kbf'
// fisso: il nome si cambia dal pannello senza perdere niente. Diverso da "KETTLEBELL START 1" (programma normale).
const TZ = 'Europe/Rome';
const romeDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const PID = 'kbf', VERSION = 1, WEEKS = 12;

// ---- esercizi. unit: total = ripetizioni totali · side = per lato (si registrano destra e sinistra) · leg = per gamba
// alt = totali alternate a ogni ripetizione (metà per lato) · combo = clean + push press contati separati, per lato
const EX = {
  gsq: { name: 'Goblet squat', unit: 'total', kb: true, how: 'Kettlebell al petto, petto alto, scendi controllato e risali.' },
  row: { name: 'Rematore con una kettlebell', unit: 'side', kb: true, how: 'Busto inclinato e schiena lunga: tira la kettlebell verso il fianco. Tutte su un lato, poi sull\'altro.' },
  dl: { name: 'Stacco con kettlebell', unit: 'total', kb: true, how: 'Kettlebell tra i piedi, anche indietro e schiena lunga: spingi il pavimento e chiudi in piedi.' },
  push: { name: 'Push-up', unit: 'total', pushup: true, how: 'Il 50% del tuo massimo tecnico, arrotondato per difetto, nella variante del test. Non è un nuovo massimo a ogni seduta.',
    v: { standard: { name: 'Push-up' }, incline: { name: 'Push-up con mani in appoggio rialzato' }, knee: { name: 'Push-up sulle ginocchia' } } },
  dlhp: { name: 'Stacco + high pull a due mani', unit: 'total', kb: true, fixed: true, how: 'Una kettlebell, due mani: stacco e tirata alta, ogni ripetizione riparte da terra. Non è lo swing high pull e non si fa con 2 kettlebell.' },
  fpress: { name: 'Floor press', unit: 'side', kb: true, how: 'Sdraiato a terra, gomito appoggiato: spingi la kettlebell fino al braccio teso. Tutte su un lato, poi sull\'altro.' },
  rlunge: { name: 'Affondo indietro', unit: 'leg', kb: true, how: 'La kettlebell sta nella mano della gamba che va indietro. 4 per gamba.',
    v: { kb: { name: 'Affondo indietro con kettlebell' }, bw: { name: 'Affondo indietro a corpo libero', kb: false } } },
  swing2: { name: 'Swing a due mani', unit: 'total', kb: true, how: 'Spinta delle anche, braccia rilassate, kettlebell all\'altezza del petto.' },
  rsq: { name: 'Rack squat', unit: 'side', kb: true, how: 'Kettlebell in rack: tutte le ripetizioni su un lato, poi sull\'altro (8 per lato = 16 per giro).',
    v: { rack: { name: 'Rack squat' } } },
  srow: { name: 'Split row', unit: 'side', kb: true, how: 'Piedi sfalsati, mano libera sulla coscia davanti: tira verso il fianco. Non è il renegade row.' },
  swing1: { name: 'Swing a una mano', unit: 'side', kb: true, how: '5 per lato: finisci un lato, appoggia, poi l\'altro.',
    v: { one: { name: 'Swing a una mano' }, two: { name: 'Swing a due mani (regressione)', unit: 'total', reps: 10, how: 'Regressione: 10 swing a due mani.' } } },
  cpp: { name: 'Clean + push press', unit: 'combo', kb: true, how: 'Push press: piccola spinta delle gambe, braccio teso sopra la testa, poi giù al rack in circa 2 secondi. Clean e push press si contano separati.',
    v: { floor: { name: 'Clean da terra + push press' }, swing: { name: 'Clean dallo swing + push press' } } },
  gblunge: { name: 'Goblet back lunge alternato', unit: 'alt', kb: true, how: 'Kettlebell al petto, affondi indietro alternati: 8 totali, 4 per gamba.' },
  brow: { name: 'Ballistic row', unit: 'alt', kb: true, how: '12 remate totali: alterna destra e sinistra a ogni ripetizione (6 per lato). Il contatore segna 12 per giro.' },
  rrlunge: { name: 'Affondo indietro in rack', unit: 'side', kb: true, how: 'Kettlebell in rack a destra: affondi indietro alternando le gambe. Poi kettlebell a sinistra, stesse ripetizioni. Più difficile del goblet.' },
  thr: { name: 'Thruster a una mano', unit: 'side', kb: true, how: 'Dal rack: squat e spinta sopra la testa in un solo movimento. Tre su un lato, poi cambia.',
    v: { thr: { name: 'Thruster a una mano' } } },
  // tecnica (fase 2): poche ripetizioni, recupero ampio, nessun obiettivo di giri
  tswing2: { name: 'Swing a due mani · tecnica', unit: 'total', kb: true, tech: true, demo: 'swing2', how: 'Partenza, hike, chiusura in piedi, atterraggio. Partenze da ferma, serie da 3–5.' },
  tclean: { name: 'Clean da terra a una mano · tecnica', unit: 'side', kb: true, tech: true, demo: 'cpp.floor', how: 'Partenza da ferma, poche ripetizioni per lato.' },
  tswing1: { name: 'Swing a una mano · tecnica', unit: 'side', kb: true, tech: true, demo: 'swing1.one', how: 'Serie da 3 per lato: appoggia la kettlebell prima di cambiare mano.' },
  tclean2: { name: 'Clean a una mano · tecnica', unit: 'side', kb: true, tech: true, demo: 'cpp.swing', how: 'Quando il clean da terra è controllato introduci il clean dallo swing: 2–3 per lato.' },
  thp: { name: 'High pull a una mano · tecnica', unit: 'side', kb: true, tech: true, demo: 'hpull1', how: 'High pull 2–3 per lato.' },
  thsn: { name: 'Half snatch · tecnica', unit: 'side', kb: true, tech: true, demo: 'hsnatch', how: 'Come l\'high pull, ma chiudi sopra la testa: poi torni al rack e riparti. 2–3 per lato. Lo snatch completo è facoltativo, mai obbligatorio.' },
  tthr: { name: 'Thruster a una mano · tecnica', unit: 'side', kb: true, tech: true, demo: 'thr.thr', how: 'Poche ripetizioni per lato, recupero ampio.' },
  // core: 5 stazioni a tempo
  hollow: { name: 'Hollow hold', core: true, v: { full: { name: 'Hollow hold' }, tuck: { name: 'Tuck hollow (ginocchia piegate)' } } },
  toetouch: { name: 'Toe touch da supino', core: true },
  legraise: { name: 'Leg raise a terra', core: true, v: { full: { name: 'Leg raise a terra' }, bent: { name: 'Leg raise a ginocchia piegate' } } },
  mclimb: { name: 'Mountain climber controllato', core: true },
  plank: { name: 'Plank sugli avambracci', core: true },
  spl: { name: 'Side plank sinistra', core: true, v: { full: { name: 'Side plank sinistra' }, knee: { name: 'Side plank sinistra sulle ginocchia' } } },
  spr: { name: 'Side plank destra', core: true, v: { full: { name: 'Side plank destra' }, knee: { name: 'Side plank destra sulle ginocchia' } } },
  stap: { name: 'Plank shoulder tap', core: true, v: { full: { name: 'Plank shoulder tap' }, straight: { name: 'Plank a braccia tese' } } },
  superman: { name: 'Superman hold', core: true },
  rplank: { name: 'Reverse plank', core: true },
  scl: { name: 'Suitcase carry · kettlebell a sinistra', core: true, kb: true, v: { walk: { name: 'Suitcase carry · kettlebell a sinistra' }, march: { name: 'Suitcase march sul posto · kettlebell a sinistra' } } },
  scr: { name: 'Suitcase carry · kettlebell a destra', core: true, kb: true, v: { walk: { name: 'Suitcase carry · kettlebell a destra' }, march: { name: 'Suitcase march sul posto · kettlebell a destra' } } },
  // test
  press: { name: 'Strict military press a una mano', test: true },
};
// tutte le demo che il programma può chiedere (chiave = esercizio o esercizio.variante)
const DEMO_KEYS = ['press', 'gsq', 'row', 'dl', 'push.standard', 'push.incline', 'push.knee', 'dlhp', 'fpress', 'rlunge.kb', 'rlunge.bw', 'swing2', 'rsq.rack', 'srow',
  'swing1.one', 'swing1.two', 'cpp.floor', 'cpp.swing', 'ppress', 'gblunge', 'brow', 'rrlunge', 'thr.thr', 'hpull1', 'hsnatch', 'snatch',
  'hollow.full', 'hollow.tuck', 'toetouch', 'legraise.full', 'legraise.bent', 'mclimb', 'plank', 'spl.full', 'spl.knee', 'spr.full', 'spr.knee', 'stap.full', 'stap.straight', 'superman', 'rplank',
  'scl.walk', 'scl.march', 'scr.walk', 'scr.march', 'pull.free', 'pull.band'];
const DEMO_LABEL = { press: 'Test · strict military press a una mano', ppress: 'Push press a una mano (parte del clean + push press)', hpull1: 'High pull a una mano', hsnatch: 'Half snatch', snatch: 'Snatch completo (facoltativo)', 'pull.free': 'Test trazioni · libere', 'pull.band': 'Test trazioni · con elastico' };
// proposte fatte confrontando i nomi della libreria il 22/12: NESSUNA è confermata finché Alessio non la conferma nel pannello
const DEMO_PROPOSED = { press: '564bb88647db', gsq: 'goblet', row: '14ebdf1c58d2', dl: '8a9dddc06325', 'push.standard': 'd8c11248ae16', 'push.knee': 'c111106ba3e7', dlhp: 'f1ddfac2c606', 'rlunge.bw': 'd6b48f52f3c6',
  swing2: '2ab68cd54537', 'rsq.rack': 'cf6b6a9b23ee', srow: '83ab85a7e3c1', 'swing1.one': '9f55529daca1', 'swing1.two': '2ab68cd54537', ppress: 'cceff9450658', gblunge: 'ea21cb4e2404',
  brow: 'ecdd9cb0fc51', rrlunge: '25e05d8a2b6e', 'thr.thr': 'a019e0cd96f2', hpull1: '8418625be420', snatch: 'a931efd52812', 'hollow.full': 'aca1ed1a643d', 'hollow.tuck': '0dc29bf86c36', toetouch: '6fa6bb84bf9d',
  'legraise.full': 'e2a35d854f14', mclimb: '129fe509fe78', plank: 'dc73c218dcda', 'spl.full': '801b4aad3e84', 'spr.full': 'caec93f88a3e', 'stap.full': 'e4a04ce4c28d', superman: '229510960105', 'pull.free': '16bfc20af1ba' };

// ---- il programma (versione 1) -------------------------------------------------------------------------------------
const CIRC_REST = 'Circuito al tuo ritmo: recupero libero quando serve, dentro il tempo. Non è un complex.';
const PLAN = {
  f1: { title: 'Fase 1', weeks: [1, 6], A: { circ: [{ ex: 'gsq', reps: 8 }, { ex: 'row', reps: 6 }, { ex: 'dl', reps: 10 }, { ex: 'push', reps: 'half' }] },
    B: { circ: [{ ex: 'dlhp', reps: 6 }, { ex: 'fpress', reps: 8 }, { ex: 'rlunge', reps: 4 }, { ex: 'row', reps: 6 }] } },
  b78: { title: 'Settimane 7–8', weeks: [7, 8], A: { tech: ['tswing2'], circ: [{ ex: 'rsq', reps: 8 }, { ex: 'srow', reps: 6 }, { ex: 'swing2', reps: 10 }, { ex: 'push', reps: 'half' }] },
    B: { tech: ['tclean'], circ: [{ ex: 'cpp', parts: { clean: 1, pp: 3 }, v: 'floor', vs: ['floor'] }, { ex: 'gblunge', reps: 8 }, { ex: 'brow', reps: 12 }] } },
  b910: { title: 'Settimane 9–10', weeks: [9, 10], A: { tech: ['tswing1'], circ: [{ ex: 'rsq', reps: 8 }, { ex: 'srow', reps: 6 }, { ex: 'swing1', reps: 5 }, { ex: 'push', reps: 'half' }] },
    B: { tech: ['tclean2'], circ: [{ ex: 'cpp', parts: { clean: 3, pp: 3 }, seqs: 3, v: 'swing', vs: ['swing', 'floor'] }, { ex: 'rsq', reps: 8 }, { ex: 'rrlunge', reps: 6 }, { ex: 'brow', reps: 12 }] } },
  b1112: { title: 'Settimane 11–12', weeks: [11, 12], A: { tech: ['thp'], circ: [{ ex: 'rsq', reps: 8 }, { ex: 'srow', reps: 6 }, { ex: 'swing1', reps: 5 }, { ex: 'push', reps: 'half' }] },
    B: { tech: ['thsn'], circ: [{ ex: 'thr', reps: 3 }, { ex: 'rrlunge', reps: 6 }, { ex: 'brow', reps: 12 }, { ex: 'swing2', reps: 8 }] } },
};
const CORE = { A: ['hollow', 'toetouch', 'legraise', 'mclimb', 'plank'], B1: ['spl', 'spr', 'stap', 'superman', 'rplank'], B2: ['spl', 'spr', 'stap', 'scl', 'scr'] };
const TIMING = [[30, 30], [45, 15], [50, 10]]; // per coppia di settimane della fase: 1–2/7–8, 3–4/9–10, 5–6/11–12
const grpOf = (w) => (w <= 6 ? 'f1' : w <= 8 ? 'b78' : w <= 10 ? 'b910' : 'b1112');
const wkOf = (w, s) => ((w % 2 === 1) === (s !== 2) ? 'A' : 'B');
const SEQ = Array.from({ length: WEEKS * 3 }, (_, i) => { const w = Math.floor(i / 3) + 1, s = (i % 3) + 1; return { key: `${w}:${s}`, week: w, slot: s, wk: wkOf(w, s), phase: w <= 6 ? 1 : 2, grp: grpOf(w), n: i + 1 }; });
const DEFAULT_DB = () => ({ title: 'KETTLEBELL FOUNDATIONS', subtitle: '12 settimane per costruire le tue basi.', published: false, videos: {}, demos: Object.fromEntries(Object.entries(DEMO_PROPOSED).map(([k, id]) => [k, { id, ok: false }])),
  warm: [], cool: [], extras: { mobility: { type: 'tutorials', ref: 'Tutorial mobilità e stretching' }, cardio: { type: '', ref: '' } } });
const VIDEO_SLOTS = [['intro', 'Presentazione del programma'], ['phase:1', 'Fase 1 · introduzione'], ['phase:2', 'Fase 2 · introduzione'], ['test', 'Test d\'ingresso (press e push-up)'],
  ['warm', 'Riscaldamento'], ['circ1', 'Circuito della fase 1'], ['tech', 'Blocco di tecnica (fase 2)'], ['circ2', 'Circuito della fase 2'], ['core', 'Core'], ['cool', 'Defaticamento'],
  ['wk:f1:A', 'Fase 1 · Workout A'], ['wk:f1:B', 'Fase 1 · Workout B'], ...['b78', 'b910', 'b1112'].flatMap((g) => [[`blk:${g}`, `${PLAN[g].title} · introduzione`], [`wk:${g}:A`, `${PLAN[g].title} · Workout A`], [`wk:${g}:B`, `${PLAN[g].title} · Workout B`]])];

module.exports = function (me, admin, D) {
  const { getDb, save, newId, isStaff, canUse, isClient, onActivate } = D;
  const K = () => { const db = getDb(); if (!db.kbf) db.kbf = DEFAULT_DB(); return db.kbf; };
  const exLib = () => new Map(getDb().exercises.map((e) => [e.id, e]));
  const open = (u) => isStaff(u) || (K().published && canUse(u) && !isClient(u));
  const TUT_BASE = { tclean: 'cpp', tclean2: 'cpp', tswing2: 'swing2', tswing1: 'swing1', thp: 'hpull1', thsn: 'hsnatch', tthr: 'thr', rrlunge: 'rlunge', gblunge: 'gblunge' };
  const tutOf = (...keys) => { const T = K().tuts || {}; for (const k of keys) if (k && T[k]) return { url: T[k], title: 'Tutorial' }; return null; };
  const vid = (k) => (K().videos[k]?.url ? { key: k, ...K().videos[k] } : null);
  function demoOf(key, lib) {
    const d = K().demos[key]; if (!d?.id) return null;
    if (/^(https?:|\/uploads\/)/.test(d.id)) return { name: '', video: d.id, ok: !!d.ok };
    const e = lib.get(d.id); return e?.video ? { name: e.name, video: e.videoBox || e.video, ok: !!d.ok } : null;
  }

  // ---- dati della persona ---------------------------------------------------------------------------------
  const KB = (u) => (u.kbf ||= { cycles: [], runs: [], tests: [], extras: [] });
  const active = (u) => KB(u).cycles.find((c) => c.status === 'active' || c.status === 'paused');
  const ev = (cy, type, data = {}) => (cy.events ||= []).push({ type, at: new Date().toISOString(), ...data });
  const nextKey = (cy) => (cy.pos && SEQ.some((x) => x.key === cy.pos) ? cy.pos : null);
  const lastTest = (u, cy, kind) => KB(u).tests.filter((t) => t.kind === kind && t.cycleId === cy?.id && !t.na).at(-1) || null;

  function item(spec, cy, u, lib, wk, phase) {
    const sp = typeof spec === 'string' ? { ex: spec } : spec, E = EX[sp.ex];
    const keys = E.v ? (sp.vs || Object.keys(E.v)) : null;
    let vk = null;
    if (keys) { const pref = cy?.prefs?.[sp.ex]; vk = keys.includes(pref) ? pref : sp.v && keys.includes(sp.v) ? sp.v : keys[0]; }
    const V = vk ? E.v[vk] : {};
    const unit = V.unit || E.unit;
    let reps = V.reps ?? sp.reps, base = null;
    if (reps === 'half') { // push-up: 50% del massimo tecnico dell'ultimo test, per difetto, nella sua variante
      const t = lastTest(u, cy, 'push'); base = t ? { max: t.reps, variant: t.variant, date: t.date } : null;
      reps = t ? Math.max(1, Math.floor(t.reps / 2)) : null;
      if (t && !cy?.prefs?.push) vk = t.variant;
    }
    const add = phase === 1 && !E.fixed && typeof reps === 'number' ? Number(cy?.adj?.[wk]?.[sp.ex] || 0) : 0;
    const V2 = vk ? E.v[vk] : {};
    const demoKey = E.demo || (vk ? `${sp.ex}.${vk}` : sp.ex);
    return { ex: sp.ex, variant: vk, variants: keys ? keys.map((k) => ({ k, name: E.v[k].name, unit: E.v[k].unit || E.unit, reps: E.v[k].reps ?? null, kb: !!E.kb && E.v[k].kb !== false, demoKey: E.demo || `${sp.ex}.${k}`, demo: demoOf(E.demo || `${sp.ex}.${k}`, lib), tut: tutOf(E.demo || `${sp.ex}.${k}`, sp.ex, TUT_BASE[sp.ex]) })) : null, baseReps: typeof reps === 'number' && V.reps == null ? reps + add : (sp.reps === 'half' ? (typeof reps === 'number' ? reps + add : null) : (typeof sp.reps === 'number' ? sp.reps + add : null)), name: V2.name || E.name, how: V2.how || E.how || '', unit, reps: typeof reps === 'number' ? reps + add : reps, add,
      parts: unit === 'combo' ? sp.parts : null, seqs: sp.seqs || 0, pushBase: base, kb: !!E.kb && V2.kb !== false, fixed: !!E.fixed, demoKey, demo: demoOf(demoKey, lib), tut: tutOf(demoKey, sp.ex, TUT_BASE[sp.ex], E.demo?.split('.')[0]),
      extraDemo: sp.ex === 'cpp' ? { key: 'ppress', demo: demoOf('ppress', lib) } : sp.ex === 'thsn' ? { key: 'snatch', demo: demoOf('snatch', lib), label: 'Snatch completo (facoltativo)' } : null };
  }
  const listSec = (id, title, items) => ({ id, kind: 'list', title, items: (items || []).map((x) => ({ name: x.name, how: x.how || '', demo: x.demo ? (() => { const e = exLib().get(x.demo); return e?.video ? { name: e.name, video: e.videoBox || e.video } : /^(https?:|\/uploads\/)/.test(x.demo) ? { video: x.demo } : null; })() : null })), todo: !(items || []).length, video: vid(id) });
  function resolve(cy, key, u) {
    const q = SEQ.find((x) => x.key === key); if (!q) return null;
    const P = PLAN[q.grp], W = P[q.wk], lib = exLib(), k = K();
    const [work, rest] = TIMING[Math.floor(((q.week - 1) % 6) / 2)];
    const S = [listSec('warm', 'Riscaldamento', k.warm)];
    if (W.tech) S.push({ id: 'tech', kind: 'tech', title: 'Tecnica', minutes: 5, items: W.tech.map((x) => item(x, cy, u, lib, q.wk, q.phase)), note: 'Poche ripetizioni, recupero ampio, nessun obiettivo di giri. Fa parte del blocco principale (5\' di tecnica + 20\' di circuito).', video: vid('tech') });
    S.push({ id: 'circ', kind: 'circuit', title: 'Circuito', minutes: q.phase === 1 ? 25 : 20, items: W.circ.map((x) => item(x, cy, u, lib, q.wk, q.phase)), rest: CIRC_REST, phase: q.phase, video: vid(q.phase === 1 ? 'circ1' : 'circ2') });
    const core = q.wk === 'A' ? CORE.A : q.phase === 1 ? CORE.B1 : CORE.B2;
    S.push({ id: 'core', kind: 'core', title: 'Core', work, rest, secs: core.length * (work + rest), items: core.map((x) => item(x, cy, u, lib, q.wk, q.phase)), video: vid('core') });
    S.push(listSec('cool', 'Defaticamento', k.cool));
    return { key, ...q, v: VERSION, title: `Settimana ${q.week} · Seduta ${q.slot} · Workout ${q.wk}`, phaseTitle: `Fase ${q.phase}`, grpTitle: P.title, kg: cy?.kg || 0,
      mainMin: 30, phaseVideo: vid(`phase:${q.phase}`), blockVideo: q.phase === 2 ? vid(`blk:${q.grp}`) : null, wkVideo: vid(`wk:${q.grp}:${q.wk}`), sections: S };
  }

  // checkpoint: inizio, fine settimana 6, fine settimana 12 (foto e test, tutto facoltativo)
  function checkpoints(u, cy) {
    const done = new Set(KB(u).runs.filter((r) => r.cycleId === cy.id && ['done', 'reduced'].includes(r.status)).map((r) => r.key));
    const photos = (u.photos || []).filter((f) => f.kind === 'kbf' && f.kb?.cycle === cy.id);
    return [['start', 'Inizio', true], ['w6', 'Fine settimana 6', ['6:1', '6:2', '6:3'].every((k) => done.has(k))], ['w12', 'Fine settimana 12', ['12:1', '12:2', '12:3'].every((k) => done.has(k))]]
      .map(([key, title, reached]) => ({ key, title, reached, photos: photos.filter((f) => f.kb.cp === key).map((f) => ({ id: f.id, file: f.file, view: f.kb.view, date: f.date })),
        tests: KB(u).tests.filter((t) => t.cycleId === cy.id && t.cp === key).map((t) => t.kind), later: cy.later?.[key] || '' }));
  }
  // progressione della fase 1: più di 6 giri completi in 2 sedute dello stesso workout con carico, varianti e ripetizioni
  // identici → si propone +1/+2 ripetizioni su UN esercizio. Decide la persona. Mai nella fase 2.
  function proposal(u, cy) {
    const nk = nextKey(cy); if (!nk || SEQ.find((x) => x.key === nk).phase !== 1) return null;
    for (const wk of ['A', 'B']) {
      const L = KB(u).runs.filter((r) => r.cycleId === cy.id && r.wk === wk && r.phase === 1 && ['done', 'reduced'].includes(r.status) && r.summary?.circ?.sig).slice(-2);
      if (L.length < 2 || L.some((r) => (r.summary.circ.rounds || 0) <= 6) || L[0].summary.circ.sig !== L[1].summary.circ.sig) continue;
      const sig = L[1].summary.circ.sig; if (cy.propSeen?.[sig]) continue;
      const items = PLAN.f1[wk].circ.filter((x) => !EX[x.ex].fixed).map((x) => ({ ex: x.ex, name: EX[x.ex].name, now: L[1].summary.circ.items?.find((i) => i.ex === x.ex)?.reps ?? null }));
      return { wk, sig, rounds: L.map((r) => r.summary.circ.rounds), items };
    }
    return null;
  }
  const runLite = (r) => ({ id: r.id, cycleId: r.cycleId, key: r.key, week: r.week, wk: r.wk, grp: r.grp, phase: r.phase, title: r.title, status: r.status, startedAt: r.startedAt, endedAt: r.endedAt, rpe: r.rpe || '', summary: r.summary || null });
  function lastLoads(kb) { const out = {}; for (const r of kb.runs) for (const e of r.state?.log || []) for (const it of e.items || []) if (it.kg > 0) out[it.ex] = it.kg; return out; }
  function state(u) {
    const kb = KB(u), k = K();
    let cy = active(u);
    if (cy && cy.status === 'active' && u.activeProgramId && u.activeProgramId !== PID) { cy.status = 'paused'; ev(cy, 'pause', { at: cy.pos, to: u.activeProgramId }); save(); } // è passato a un altro programma
    const out = { open: open(u), preview: isStaff(u) && !k.published, title: k.title, subtitle: k.subtitle, today: romeDate(), total: SEQ.length,
      phases: [{ n: 1, title: 'Fase 1', weeks: 'Settimane 1–6', desc: 'Circuito di 25 minuti al tuo ritmo + 5 minuti di core.', video: vid('phase:1') },
        { n: 2, title: 'Fase 2', weeks: 'Settimane 7–12', desc: 'Blocco principale di 25 minuti (5 di tecnica + 20 di circuito) + 5 minuti di core.', video: vid('phase:2'), blocks: ['b78', 'b910', 'b1112'].map((g) => ({ id: g, title: PLAN[g].title, video: vid(`blk:${g}`) })) }],
      intro: vid('intro'), testVideo: vid('test'), extras: k.extras,
      cycles: kb.cycles.map((c) => ({ id: c.id, n: c.n, status: c.status, startedAt: c.startedAt, endedAt: c.endedAt || '', kg: c.kg, done: kb.runs.filter((r) => r.cycleId === c.id && ['done', 'reduced'].includes(r.status)).length })),
      tests: kb.tests, runs: kb.runs.map(runLite), extrasLog: kb.extras.slice(-60), lastLoads: lastLoads(kb), testDemo: demoOf('press', exLib()), pushDemo: demoOf('push.standard', exLib()), pullDemo: demoOf('pull.free', exLib()) };
    if (cy) {
      const nk = nextKey(cy), doneKeys = kb.runs.filter((r) => r.cycleId === cy.id && ['done', 'reduced'].includes(r.status)).map((r) => r.key);
      const ip = kb.runs.find((r) => r.cycleId === cy.id && r.status === 'in_progress');
      out.cycle = { id: cy.id, n: cy.n, status: cy.status, startedAt: cy.startedAt, eq: cy.eq, kg: cy.kg, days: cy.days || [], prefs: cy.prefs || {}, adj: cy.adj || {}, notes: cy.notes || '', pos: cy.pos,
        nextKey: nk, next: nk ? resolve(cy, nk, u) : null, inProgress: ip ? runLite(ip) : null, doneKeys, finished: !nk, checkpoints: checkpoints(u, cy), proposal: proposal(u, cy) };
    }
    return out;
  }
  const guard = (req, res, next) => (open(req.user) ? next() : res.status(403).json({ error: 'Programma non ancora disponibile' }));
  const cleanEq = (e = {}) => ({ weights: (Array.isArray(e.weights) ? e.weights : []).map((w) => Math.min(100, Math.max(0, Number(w) || 0))).filter((w) => w > 0).slice(0, 12) });
  const cleanDays = (d) => [...new Set((Array.isArray(d) ? d : []).map(Number).filter((x) => x >= 0 && x <= 6))].slice(0, 3);

  me.get('/kbf', (req, res) => res.json(open(req.user) ? state(req.user) : { open: false }));
  me.get('/kbf/session/:key', guard, (req, res) => { const s = resolve(active(req.user), req.params.key, req.user); return s ? res.json(s) : res.status(404).json({ error: 'Seduta non trovata' }); });

  // ---- test: ogni rilevazione è nuova, le vecchie restano; stesso id = correzione esplicita, segnata --------------------
  function cleanTest(b, cy) {
    const n = (x, m = 300) => Math.min(m, Math.max(0, Math.floor(Number(x) || 0)));
    const t = { id: String(b.id), kind: b.kind, cycleId: cy?.id || '', cp: ['start', 'w6', 'w12'].includes(b.cp) ? b.cp : '', date: /^\d{4}-\d{2}-\d{2}$/.test(b.date) && b.date <= romeDate() ? b.date : romeDate(), note: String(b.note || '').slice(0, 300), savedAt: new Date().toISOString() };
    if (b.kind === 'press') { t.kg = Math.min(100, Math.max(0, Number(b.kg) || 0)); if (!t.kg) return 'Scrivi il peso della kettlebell'; t.repsR = n(b.repsR, 50); t.repsL = n(b.repsL, 50); t.weak = Math.min(t.repsR, t.repsL); t.weakSide = t.repsR === t.repsL ? '' : t.repsR < t.repsL ? 'dx' : 'sx'; }
    else if (b.kind === 'push') { t.variant = ['standard', 'incline', 'knee'].includes(b.variant) ? b.variant : 'standard'; t.reps = n(b.reps); t.height = String(b.height || '').slice(0, 30); t.source = ['manual', 'ai', 'ai_edit'].includes(b.source) ? b.source : 'manual';
      if (b.ai && typeof b.ai === 'object') t.ai = { valid: n(b.ai.valid), bad: n(b.ai.bad), engine: String(b.ai.engine || '').slice(0, 40), ok: !!b.ai.ok }; }
    else if (b.kind === 'pull') { if (b.na) t.na = true; else { t.variant = ['free', 'band'].includes(b.variant) ? b.variant : 'free'; t.reps = n(b.reps); t.band = String(b.band || '').slice(0, 30); t.source = ['manual', 'ai', 'ai_edit'].includes(b.source) ? b.source : 'manual'; } }
    else return 'Test non valido';
    return t;
  }
  function putTest(u, b, cy) {
    if (!/^[\w-]{8,40}$/.test(String(b?.id || ''))) return 'Dati non validi';
    const t = cleanTest(b, cy); if (typeof t === 'string') return t;
    const kb = KB(u), old = kb.tests.find((x) => x.id === t.id);
    if (old) { t.edits = [...(old.edits || []), { at: new Date().toISOString(), before: { ...old, edits: undefined } }]; Object.assign(old, t); } else kb.tests.push(t);
    return null;
  }
  me.post('/kbf/tests', guard, (req, res) => { const err = putTest(req.user, req.body, active(req.user)); if (err) return res.status(400).json({ error: err }); save(); res.json(state(req.user)); });

  // nuovo ciclo: si parte SEMPRE dalla settimana 1, Workout A. Il ciclo vecchio si chiude e resta consultabile
  me.post('/kbf/cycle', guard, (req, res) => {
    const u = req.user, kb = KB(u), b = req.body || {}, cur = active(u);
    if (cur && !b.restart) return res.json(state(u)); // doppio tocco
    const kg = Math.min(100, Math.max(0, Number(b.kg) || 0)); if (!kg) return res.status(400).json({ error: 'Scegli la kettlebell con cui fai il programma' });
    if (cur) { cur.status = 'closed'; cur.endedAt = new Date().toISOString(); ev(cur, 'close'); }
    const eq = cleanEq(b.eq); if (!eq.weights.includes(kg)) eq.weights.push(kg);
    const cy = { id: newId(), n: kb.cycles.length + 1, v: VERSION, status: 'active', startedAt: romeDate(), eq, kg, days: cleanDays(b.days), notes: String(b.notes || '').slice(0, 500), prefs: {}, adj: {}, pos: SEQ[0].key, events: [], later: {}, propSeen: {} };
    ev(cy, 'start', { kg, eq });
    kb.cycles.push(cy);
    for (const t of Array.isArray(b.tests) ? b.tests.slice(0, 3) : []) putTest(u, { ...t, cp: 'start' }, cy); // test d'ingresso: facoltativi, anche a mano
    u.activeProgramId = PID; onActivate?.(u); save(); res.json(state(u));
  });
  me.put('/kbf/cycle', guard, (req, res) => {
    const u = req.user, cy = active(u); if (!cy) return res.status(404).json({ error: 'Nessun ciclo in corso' });
    const b = req.body || {};
    if (b.kg) { const kg = Math.min(100, Math.max(0, Number(b.kg) || 0)); if (kg && kg !== cy.kg) { ev(cy, 'kg', { from: cy.kg, to: kg }); cy.kg = kg; if (!cy.eq.weights.includes(kg)) cy.eq.weights.push(kg); } }
    if (b.eq) cy.eq = cleanEq(b.eq);
    if (b.days) cy.days = cleanDays(b.days);
    if (b.prefs && typeof b.prefs === 'object') for (const [k, v] of Object.entries(b.prefs)) if (EX[k]?.v?.[v]) { (cy.prefs ||= {})[k] = v; ev(cy, 'variant', { ex: k, v }); }
    if (b.later && ['start', 'w6', 'w12'].includes(b.later)) (cy.later ||= {})[b.later] = romeDate();
    save(); res.json(state(u));
  });
  me.post('/kbf/cycle/:act', guard, (req, res) => {
    const u = req.user, cy = active(u); if (!cy) return res.status(404).json({ error: 'Nessun ciclo in corso' });
    const a = req.params.act, b = req.body || {};
    if (a === 'pause') { if (cy.status === 'active') { cy.status = 'paused'; ev(cy, 'pause', { at: cy.pos }); } }
    else if (a === 'resume') { cy.status = 'active'; ev(cy, 'resume', { at: cy.pos }); u.activeProgramId = PID; onActivate?.(u); }
    else if (a === 'week') { // ripeti una settimana: le sedute già fatte restano, quelle rifatte sono esecuzioni nuove
      const w = Math.floor(Number(b.week)), cur = nextKey(cy) ? SEQ.find((x) => x.key === nextKey(cy)).week : WEEKS;
      if (!(w >= 1 && w <= cur)) return res.status(400).json({ error: 'Scegli una settimana già raggiunta' });
      const open_ = KB(u).runs.find((r) => r.cycleId === cy.id && r.status === 'in_progress'); if (open_) { open_.status = 'partial'; open_.endedAt = new Date().toISOString(); }
      ev(cy, 'repeat', { from: cy.pos, week: w }); cy.pos = `${w}:1`; cy.status = 'active'; u.activeProgramId = PID; onActivate?.(u);
    } else if (a === 'adjust') { // progressione accettata (o rifiutata) dalla persona
      const p = proposal(u, cy); if (!p || p.sig !== b.sig) return res.status(409).json({ error: 'Proposta non più valida' });
      (cy.propSeen ||= {})[p.sig] = b.skip ? 'skip' : 'ok';
      if (!b.skip) { const add = Number(b.add) === 2 ? 2 : 1; if (!p.items.some((x) => x.ex === b.ex)) return res.status(400).json({ error: 'Esercizio non valido' });
        ((cy.adj ||= {})[p.wk] ||= {})[b.ex] = (cy.adj[p.wk][b.ex] || 0) + add; ev(cy, 'adjust', { wk: p.wk, ex: b.ex, add, total: cy.adj[p.wk][b.ex] }); }
    } else return res.status(404).end();
    save(); res.json(state(u));
  });

  // ---- sedute: id scelto dal telefono (doppio tocco e ritentativi non duplicano), salvataggio progressivo -------------
  const MAXJ = 80000, okJson = (x) => { try { return JSON.stringify(x ?? null).length <= MAXJ; } catch { return false; } };
  me.post('/kbf/runs', guard, (req, res) => {
    const u = req.user, kb = KB(u), cy = active(u), id = String(req.body?.id || '');
    if (!/^[\w-]{8,40}$/.test(id)) return res.status(400).json({ error: 'id non valido' });
    const same = kb.runs.find((r) => r.id === id); if (same) return res.json(same);
    if (!cy) return res.status(404).json({ error: 'Nessun ciclo in corso' });
    const nk = nextKey(cy); if (!nk || req.body.key !== nk) return res.status(409).json({ error: 'Questa non è la prossima seduta', next: nk });
    const ip = kb.runs.find((r) => r.cycleId === cy.id && r.status === 'in_progress');
    if (ip && ip.key === nk && !req.body.fresh) return res.json(ip); // riprende quella lasciata a metà
    if (ip) { ip.status = 'partial'; ip.endedAt = new Date().toISOString(); }
    const s = resolve(cy, nk, u);
    const r = { id, cycleId: cy.id, cycleN: cy.n, key: nk, week: s.week, slot: s.slot, wk: s.wk, phase: s.phase, grp: s.grp, v: VERSION, title: s.title, presc: s, status: 'in_progress', startedAt: new Date().toISOString(), endedAt: '', pauses: [], state: {}, edits: [] };
    if (cy.status === 'paused') { cy.status = 'active'; ev(cy, 'resume', { at: nk }); }
    u.activeProgramId = PID; onActivate?.(u); kb.runs.push(r); save(); res.json(r);
  });
  me.get('/kbf/runs/:id', guard, (req, res) => { const r = KB(req.user).runs.find((x) => x.id === req.params.id); return r ? res.json(r) : res.status(404).end(); });
  me.put('/kbf/runs/:id', guard, (req, res) => {
    const r = KB(req.user).runs.find((x) => x.id === req.params.id); if (!r) return res.status(404).end();
    const b = req.body || {}; if (!okJson(b.state) || !okJson(b.pauses)) return res.status(413).json({ error: 'Troppi dati' });
    if (r.status !== 'in_progress') { if (!b.correction) return res.status(409).json({ error: 'Seduta già chiusa', run: r }); r.edits.push({ at: new Date().toISOString(), before: r.state }); }
    if ((b.rev || 0) < (r.rev || 0)) return res.json({ ok: true, rev: r.rev }); // un salvataggio vecchio arrivato tardi non sovrascrive
    if (b.state && typeof b.state === 'object') r.state = b.state;
    if (Array.isArray(b.pauses)) r.pauses = b.pauses.slice(0, 50);
    if (b.summary && okJson(b.summary)) r.summary = b.summary;
    r.rev = b.rev || 0; r.savedAt = new Date().toISOString(); save(); res.json({ ok: true, rev: r.rev });
  });
  // fine seduta: completata / ridotta → avanza (una volta sola); interrotta → resta la prossima da fare
  me.post('/kbf/runs/:id/finish', guard, (req, res) => {
    const u = req.user, kb = KB(u), r = kb.runs.find((x) => x.id === req.params.id); if (!r) return res.status(404).end();
    const st = req.body?.status; if (!['done', 'reduced', 'partial'].includes(st)) return res.status(400).json({ error: 'Stato non valido' });
    if (r.status === 'in_progress') {
      const b = req.body; if (b.state && okJson(b.state)) r.state = b.state; if (Array.isArray(b.pauses)) r.pauses = b.pauses.slice(0, 50);
      if (b.summary && okJson(b.summary)) r.summary = b.summary; if (typeof b.note === 'string') r.note = b.note.slice(0, 1000);
      if (b.rpe !== undefined) r.rpe = Math.min(10, Math.max(0, Number(b.rpe) || 0)) || '';
      r.status = st; r.endedAt = new Date().toISOString();
      const cy = kb.cycles.find((c) => c.id === r.cycleId);
      if (st !== 'partial' && cy && !r.advanced && nextKey(cy) === r.key) {
        const i = SEQ.findIndex((x) => x.key === r.key);
        cy.last = r.key; cy.pos = SEQ[i + 1]?.key || null; r.advanced = true; ev(cy, 'done', { key: r.key, status: st });
        (u.history ||= []).push({ id: newId(), programId: PID, programTitle: K().title, workoutId: r.key, workoutTitle: r.title, seconds: Math.round((Date.parse(r.endedAt) - Date.parse(r.startedAt)) / 1000), results: {}, scores: [], date: r.endedAt, kbfRun: r.id });
      }
      save();
    }
    res.json({ run: r, state: state(u) });
  });
  me.post('/kbf/extras', guard, (req, res) => {
    const u = req.user, kb = KB(u), b = req.body || {}, id = String(b.id || '');
    if (!/^[\w-]{8,40}$/.test(id) || !['mobility', 'cardio'].includes(b.kind)) return res.status(400).json({ error: 'Dati non validi' });
    if (!kb.extras.some((x) => x.id === id)) kb.extras.push({ id, kind: b.kind, cycleId: active(u)?.id || '', date: romeDate(), minutes: Math.min(300, Math.max(0, Number(b.minutes) || 0)) || '' });
    save(); res.json(state(u));
  });

  // ---- pannello -----------------------------------------------------------------------------------------
  function missing() {
    const k = K(), lib = exLib();
    return { demos: DEMO_KEYS.filter((d) => !demoOf(d, lib)), unconfirmed: DEMO_KEYS.filter((d) => demoOf(d, lib) && !k.demos[d]?.ok), videos: VIDEO_SLOTS.map(([s]) => s).filter((s) => !k.videos[s]?.url),
      warm: !k.warm.length, cool: !k.cool.length };
  }
  const exLabel = (d) => DEMO_LABEL[d] || (() => { const [e, v] = d.split('.'), E = EX[e]; return E ? (v && E.v?.[v] ? E.v[v].name : E.name) : d; })();
  admin.get('/kbf', (req, res) => {
    const k = K(), lib = exLib(), db = getDb();
    const users = db.users.filter((u) => u.kbf?.cycles?.length).map((u) => { const c = active(u) || u.kbf.cycles.at(-1); return { name: u.name, cycle: c.n, status: c.status, kg: c.kg, next: c.pos || '', done: u.kbf.runs.filter((r) => r.cycleId === c.id && ['done', 'reduced'].includes(r.status)).length }; });
    res.json({ title: k.title, subtitle: k.subtitle, published: k.published, videos: k.videos, demos: k.demos, tuts: k.tuts || {}, warm: k.warm, cool: k.cool, extras: k.extras, version: VERSION, total: SEQ.length,
      demoKeys: DEMO_KEYS.map((d) => ({ key: d, label: exLabel(d), name: k.demos[d]?.id ? (lib.get(k.demos[d].id)?.name || k.demos[d].id) : '', hasVideo: !!demoOf(d, lib) })),
      slots: VIDEO_SLOTS.map(([key, label]) => ({ key, label })), missing: missing(), users,
      plan: Object.entries(PLAN).map(([g, P]) => ({ id: g, title: P.title, A: { tech: (P.A.tech || []).map((x) => EX[x].name), circ: P.A.circ.map((x) => ({ name: EX[x.ex].name, reps: x.reps, parts: x.parts, unit: EX[x.ex].unit })) },
        B: { tech: (P.B.tech || []).map((x) => EX[x].name), circ: P.B.circ.map((x) => ({ name: EX[x.ex].name, reps: x.reps, parts: x.parts, unit: EX[x.ex].unit })) } })) });
  });
  admin.put('/kbf', (req, res) => {
    const k = K(), b = req.body || {};
    if (typeof b.title === 'string' && b.title.trim()) k.title = b.title.trim().slice(0, 80);
    if (typeof b.subtitle === 'string') k.subtitle = b.subtitle.trim().slice(0, 160);
    if (b.videos && typeof b.videos === 'object') { const V = {}; for (const [key, v] of Object.entries(b.videos)) if (VIDEO_SLOTS.some(([s]) => s === key) && v && String(v.url || '').trim()) V[key] = { url: String(v.url).trim().slice(0, 500), title: String(v.title || '').slice(0, 120), poster: String(v.poster || '').slice(0, 500) }; k.videos = V; }
    if (b.demos && typeof b.demos === 'object') { const Dm = {}; for (const d of DEMO_KEYS) { const x = b.demos[d]; if (x?.id) Dm[d] = { id: String(x.id).slice(0, 500), ok: !!x.ok }; } k.demos = Dm; }
    if (b.tuts && typeof b.tuts === 'object') { const T = {}; for (const [key, url] of Object.entries(b.tuts)) if ((DEMO_KEYS.includes(key) || EX[key]) && /^(https?:|\/uploads\/)/.test(String(url || ''))) T[key] = String(url).slice(0, 500); k.tuts = T; }
    const cleanList = (L) => (Array.isArray(L) ? L : []).map((x) => ({ name: String(x?.name || '').trim().slice(0, 80), how: String(x?.how || '').slice(0, 300), demo: String(x?.demo || '').slice(0, 500) })).filter((x) => x.name).slice(0, 15);
    if (b.warm) k.warm = cleanList(b.warm);
    if (b.cool) k.cool = cleanList(b.cool);
    if (b.extras && typeof b.extras === 'object') for (const x of ['mobility', 'cardio']) if (b.extras[x]) k.extras[x] = { type: ['tutorials', 'program', ''].includes(b.extras[x].type) ? b.extras[x].type : '', ref: String(b.extras[x].ref || '').slice(0, 120) };
    if (b.published !== undefined) {
      if (b.published && !k.published) { // regola: si pubblica solo con tutte le demo (confermate) e riscaldamento/defaticamento scritti
        const m = missing(), why = [m.demos.length && `${m.demos.length} demo senza video`, m.unconfirmed.length && `${m.unconfirmed.length} demo da confermare`, m.warm && 'riscaldamento da completare', m.cool && 'defaticamento da completare'].filter(Boolean);
        if (why.length) { save(); return res.status(400).json({ error: `Non si può ancora pubblicare: ${why.join(', ')}. Il resto è salvato.` }); }
      }
      k.published = !!b.published;
    }
    save(); res.json({ ok: true });
  });

  return {
    onProgramChange(u, pid) { const cy = u.kbf && active(u); if (cy && cy.status === 'active' && pid && pid !== PID) { cy.status = 'paused'; ev(cy, 'pause', { at: cy.pos, to: pid }); } },
    _test: { SEQ, resolve, PLAN, EX, state },
  };
};
