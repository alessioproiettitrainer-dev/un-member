// REBUILD: percorso a fasi (fase → blocchi da 6 settimane → 3 sedute a settimana, A/B alternati).
// Contenuti in db.rebuild (versionati per blocco), dati della persona in u.rebuild: cicli, posizione, sedute svolte,
// test, extra. Le foto dei checkpoint sono le foto private del profilo (kind 'rebuild').
// L'avanzamento dipende SOLO dalle sedute confermate, mai dai giorni che passano.
const TZ = 'Europe/Rome'; // fuso dell'app (romeNow in server.js)
const romeDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const TEST_PROTOCOL = 'RB-T1'; // versione del protocollo dei test (riscaldamento specifico, recuperi, criteri)

// ---- esercizi e varianti ----------------------------------------------------------------------------
// need(eq): la variante si può fare con l'attrezzatura dichiarata. load: kb = kettlebell (1 o 2 secondo la versione), kb1 = una sola, bw = corpo libero
const EX = {
  cp: { name: 'Clean & press', load: 'kb', side: 'single', how: 'Ogni ripetizione = 1 clean + 1 press. Con una kettlebell le ripetizioni sono per lato.' },
  pull: { name: 'Trazioni', load: 'bw', how: 'Da braccia tese a mento sopra la sbarra, senza slancio.', v: {
    free: { name: 'Trazioni libere', need: (e) => e.bar },
    band: { name: 'Trazioni assistite con elastico', need: (e) => e.bar && e.bands?.length, assist: true },
    weighted: { name: 'Trazioni zavorrate', need: (e) => e.bar, extra: true },
    row: { name: 'Rematore con kettlebell (al posto delle trazioni)', need: () => true, load: 'kb', side: 'single', row: true, how: 'Busto inclinato e schiena lunga: tira la kettlebell verso il fianco. Con una kettlebell, ripetizioni per lato.' } } },
  squat: { name: 'Squat', load: 'kb', how: 'Stesse ripetizioni del clean & press se il carico è impegnativo, 2 in più se è troppo leggero.', byMode: { double: 'Front squat con due kettlebell', single: 'Goblet squat' } },
  swing2h: { name: 'Swing a due mani', load: 'kb1', how: 'Spinta delle anche, braccia rilassate, kettlebell all\'altezza del petto. Tecnica ed esplosività: recupera quando serve.' },
  swing1: { name: 'Swing (una kettlebell, due mani)', load: 'kb1', how: 'Spinta delle anche, braccia rilassate.' },
  snatch: { name: 'Snatch a una mano', load: 'kb1', side: 'always', how: 'Dallo swing alla kettlebell sopra la testa in un solo movimento, braccio teso. Distribuisci il lavoro sui due lati.' },
  dips: { name: 'Dips', load: 'bw', how: 'Scendi controllato finché le spalle restano comode, poi spingi fino alle braccia tese.', v: {
    par: { name: 'Dips alle parallele', need: (e) => e.parallels },
    parband: { name: 'Dips assistiti con elastico', need: (e) => e.parallels && e.bands?.length, assist: true },
    chairs: { name: 'Dips tra due sedie', need: (e) => e.chairs, how: 'Usa due supporti robusti, senza ruote, non pieghevoli, bloccati contro il muro o un mobile perché non scivolino né si ribaltino. Controlla tu la stabilità prima di ogni serie: l\'app non può verificarla.' },
    pushalt: { name: 'Push-up stretti (alternativa ai dips)', need: () => true, how: 'Mani sotto le spalle, gomiti vicini al corpo.' } } },
  push: { name: 'Push-up', load: 'bw', how: 'Corpo in linea, petto vicino a terra, poi braccia tese.', v: {
    standard: { name: 'Push-up', need: () => true }, knee: { name: 'Push-up sulle ginocchia', need: () => true }, incline: { name: 'Push-up con mani in appoggio rialzato', need: () => true } } },
  pushwarm: { name: 'Push-up facili', load: 'bw', how: 'Scegli una variante facile: devi arrivare a 10 lontano dal limite.', v: {
    knee: { name: 'Push-up sulle ginocchia', need: () => true }, incline: { name: 'Push-up con mani in appoggio rialzato', need: () => true }, standard: { name: 'Push-up', need: () => true } } },
  aus: { name: 'Australian pull-up', load: 'bw', how: 'Corpo in linea sotto la sbarra (o le maniglie), tira il petto verso le mani.', v: {
    lowbar: { name: 'Australian pull-up alla sbarra bassa', need: (e) => e.lowbar },
    rings: { name: 'Australian pull-up con anelli o TRX', need: (e) => e.rings },
    row: { name: 'Rematore con kettlebell (al posto delle australian)', need: () => true, load: 'kb', side: 'single', row: true } } },
  curl: { name: 'Curl con kettlebell', load: 'kb1', how: 'Gomiti fermi vicino al corpo, sali e scendi controllato.', v: {
    one: { name: 'Curl a una mano', need: () => true, side: 'always' }, two: { name: 'Curl a due mani con una kettlebell', need: () => true } } },
  clean: { name: 'Clean', load: 'kb', side: 'single', how: 'Dalla posizione di partenza alla kettlebell in rack, avambraccio verticale.' },
  press: { name: 'Strict press', load: 'kb', side: 'single', how: 'Dal rack sopra la testa senza spinta delle gambe.' },
  fsquat: { name: 'Front squat', load: 'kb', how: 'Petto alto, scendi controllato.', byMode: { double: 'Front squat con due kettlebell', single: 'Goblet squat' } },
  renegade: { name: 'Renegade row', load: 'kb', side: 'always', how: 'In plank sulle kettlebell: tira una kettlebell al fianco senza ruotare il bacino. Senza push-up. Ripetizioni per lato.', v: {
    renegade: { name: 'Renegade row (senza push-up)', need: () => true }, row: { name: 'Rematore classico', need: () => true, row: true } } },
  blunge: { name: 'Back lunge', load: 'kb', byMode: { double: 'Back lunge (2 kettlebell giù)', single: 'Back lunge (1 kettlebell giù)' }, legs: true,
    howBy: { double: 'Kettlebell giù lungo i fianchi, passo indietro controllato, ginocchio vicino a terra. Gambe alternate.', single: 'Kettlebell giù in una mano: fai tutte le ripetizioni con una gamba, poi cambia mano e fai l\'altra. Passo indietro controllato, ginocchio vicino a terra.' } },
  deep: { name: 'Deep push-up', load: 'bw', how: 'Mani su due supporti stabili: scendi più in basso delle mani, controllato.', v: {
    supports: { name: 'Deep push-up su supporti', need: (e) => e.deepSupports }, standard: { name: 'Push-up', need: () => true }, knee: { name: 'Push-up sulle ginocchia', need: () => true } } },
  legraise: { name: 'Leg raise', load: 'bw', how: 'Due serie al massimo tecnico, movimento controllato, recupero sufficiente.', v: {
    bar: { name: 'Leg raise alla sbarra', need: (e) => e.bar }, floor: { name: 'Floor leg raise', need: () => true } } },
  windmill: { name: 'Windmill', load: 'kb1', side: 'always', how: 'Kettlebell sopra la testa, sguardo sulla kettlebell, scendi lungo la gamba controllato. Il carico è solo per il windmill.', v: {
    kb: { name: 'Windmill con una kettlebell', need: () => true }, bw: { name: 'Windmill senza carico', need: () => true, load: 'bw' } } },
  // fase 2: esercizi dei complex (con 1 kettlebell tutto il complex si fa su un lato, poi sull'altro)
  krow: { name: 'Rematore', load: 'kb', how: 'Busto inclinato e schiena lunga: tira verso il fianco.', byMode: { double: 'Rematore doppio', single: 'Rematore singolo' } },
  rfsq: { name: 'Front squat', load: 'kb', how: 'Kettlebell in rack, petto alto, scendi controllato.', byMode: { double: 'Front squat con due kettlebell', single: 'Front squat con la kettlebell in rack' } },
  kclean: { name: 'Clean', load: 'kb', how: 'Kettlebell in rack, avambraccio verticale.', byMode: { double: 'Double clean', single: 'Clean singolo' } },
  kpress: { name: 'Strict press', load: 'kb', how: 'Dal rack sopra la testa senza spinta delle gambe.', byMode: { double: 'Double strict press', single: 'Strict press singolo' } },
  ppress: { name: 'Push press', load: 'kb', how: 'Piccola spinta delle gambe, poi braccio teso sopra la testa.', byMode: { double: 'Double push press', single: 'Push press singolo' } },
  kswing: { name: 'Swing', load: 'kb', how: 'Spinta delle anche, braccia rilassate.', byMode: { double: 'Double swing', single: 'Swing a una mano' } },
  ksnatch: { name: 'Snatch', load: 'kb', how: 'Dallo swing alla kettlebell sopra la testa in un solo movimento, braccio teso.', byMode: { double: 'Double snatch', single: 'Snatch a una mano' } },
  hpull: { name: 'High pull', load: 'kb', how: 'Dallo swing tira la kettlebell al petto con il gomito alto e indietro.', byMode: { double: 'Double high pull', single: 'High pull a una mano' } },
  klunge: { name: 'Back lunge', load: 'kb', how: '5 per gamba, esecuzione controllata.', byMode: { double: 'Back lunge (2 kettlebell)', single: 'Back lunge (1 kettlebell)' } },
  carry: { name: 'Carry', load: 'kb', how: 'Carico moderato, busto dritto, passi corti e controllati. Recupero sufficiente tra le serie.', v: {
    walk: { name: 'Camminata', need: () => true }, march: { name: 'Marcia sul posto', need: () => true } }, byV: { walk: { double: 'Farmer carry', single: 'Suitcase carry' }, march: { double: 'Farmer march (marcia sul posto)', single: 'Suitcase march (marcia sul posto)' } } },
  // riscaldamento e defaticamento
  child: { name: 'Child\'s pose', load: 'bw', how: 'Respirazione tranquilla.' },
  pump: { name: 'Pump di mobilità', load: 'bw', how: 'Alterna i lati, movimenti controllati.' },
  hipL: { name: 'Mobilità flessori dell\'anca · sinistra', load: 'bw', how: 'Movimento controllato, senza forzare.' },
  hipR: { name: 'Mobilità flessori dell\'anca · destra', load: 'bw', how: 'Movimento controllato, senza forzare.' },
  crawl: { name: 'Cross crawl in piedi', load: 'bw', how: 'Gomito verso il ginocchio opposto, alterna i lati.' },
  cpec: { name: 'Allungamento pettorale', load: 'bw', how: '30–40 secondi per lato, posizione comoda.' },
  clat: { name: 'Dorsali in child\'s pose o con appoggio', load: 'bw', how: '45–60 secondi.' },
  chip: { name: 'Flessori dell\'anca in mezzo inginocchio', load: 'bw', how: '30–40 secondi per lato.' },
  cbreath: { name: 'Respirazione tranquilla da supino', load: 'bw', how: '60–90 secondi.' },
  rack: { name: 'Front squat con la kettlebell in rack', load: 'kb1', how: '' },
};
// demo di partenza: SOLO esercizi della libreria che corrispondono davvero (verificati il 20/12). null = demo ancora da girare
const DEMO_DEFAULT = {
  'cp.double': 'be182f572e0b', 'cp.single': '4580a5398964', 'pull.free': '16bfc20af1ba', 'row.single': '14ebdf1c58d2', 'row.double': '03b6162e3afa',
  'squat.double': 'e5f621789630', 'squat.single': 'goblet', 'swing2h': '2ab68cd54537', 'swing1': '2ab68cd54537', 'snatch': 'a931efd52812',
  'dips.par': '3a617fe1e3c0', 'dips.pushalt': 'dde15c92803a', 'push.standard': 'd8c11248ae16', 'push.knee': 'c111106ba3e7',
  'pushwarm.standard': 'd8c11248ae16', 'pushwarm.knee': 'c111106ba3e7', 'aus.rings': '7c9f30b9c567',
  'clean.double': '57395115742f', 'clean.single': 'df1881b5e2fb', 'press.double': '364180516cc2', 'press.single': '564bb88647db',
  'fsquat.double': 'e5f621789630', 'fsquat.single': 'goblet', 'renegade.renegade': 'ac1b41e4dc12', 'blunge.double': 'd6b48f52f3c6', 'blunge.single': 'd6b48f52f3c6',
  'deep.supports': '1b1d73bff1bc', 'deep.standard': 'd8c11248ae16', 'deep.knee': 'c111106ba3e7', 'legraise.bar': 'd81692f814db', 'legraise.floor': 'e2a35d854f14',
  'windmill.kb': '3a9486ef3780',
  'krow.double': '03b6162e3afa', 'krow.single': '14ebdf1c58d2', 'rfsq.double': 'e5f621789630', 'rfsq.single': '91555c31d36d', 'kclean.double': '57395115742f', 'kclean.single': 'df1881b5e2fb',
  'kpress.double': '364180516cc2', 'kpress.single': '564bb88647db', 'ppress.double': '4681afca4257', 'ppress.single': 'cceff9450658', 'kswing.double': 'f0c73eaf4f87', 'kswing.single': '9f55529daca1',
  'ksnatch.double': 'dde9101efbdc', 'ksnatch.single': 'a931efd52812', 'hpull.double': '84250658a9b5', 'hpull.single': '8418625be420', 'klunge.double': '3587877f8a7d', 'klunge.single': '25e05d8a2b6e',
  'carry.walk.double': 'e0a048e6f75f', 'carry.march.double': '5d05014e9bbd', 'windmill.bw': '28cbb39d4938', 'child': '92cecc84a323', 'clat': '92cecc84a323', 'rack.single': '91555c31d36d',
};
// tutte le demo che il programma può chiedere (per il pannello: cosa manca)
const DEMO_KEYS = ['cp.double', 'cp.single', 'pull.free', 'pull.band', 'pull.weighted', 'row.single', 'row.double', 'squat.double', 'squat.single', 'swing2h', 'swing1', 'snatch',
  'dips.par', 'dips.parband', 'dips.chairs', 'dips.pushalt', 'push.standard', 'push.knee', 'push.incline', 'pushwarm.knee', 'pushwarm.incline', 'pushwarm.standard', 'aus.lowbar', 'aus.rings',
  'curl.one', 'curl.two', 'clean.double', 'clean.single', 'press.double', 'press.single', 'fsquat.double', 'fsquat.single', 'rack.single', 'renegade.renegade', 'blunge.double', 'blunge.single',
  'deep.supports', 'deep.standard', 'deep.knee', 'legraise.bar', 'legraise.floor', 'windmill.kb', 'windmill.bw', 'child', 'pump', 'hipL', 'hipR', 'crawl', 'cpec', 'clat', 'chip', 'cbreath',
  ...['krow', 'rfsq', 'kclean', 'kpress', 'ppress', 'kswing', 'ksnatch', 'hpull', 'klunge'].flatMap((k) => [`${k}.double`, `${k}.single`]), 'carry.walk.double', 'carry.walk.single', 'carry.march.double', 'carry.march.single'];

// ---- contenuti della fase 1 (versione 1). Le fasi successive si aggiungono dal pannello, in bozza ------------------
const COMMON = {
  warm1: { kind: 'intervals', title: 'Riscaldamento · mobilità', work: 30, rest: 10, rounds: 1, items: ['child', 'pump', 'hipL', 'hipR', 'crawl'] },
  warm2: { kind: 'manual', title: 'Riscaldamento · 2 set', sets: 2, items: [{ ex: 'swing1', reps: 10 }, { ex: 'pushwarm', reps: 10 }] },
  cool: { kind: 'holds', title: 'Defaticamento', items: [{ ex: 'cpec', secs: 35, sides: 2 }, { ex: 'clat', secs: 50 }, { ex: 'chip', secs: 35, sides: 2 }, { ex: 'cbreath', secs: 75 }] },
};
// blocco 1, workout A, complementare (21/12): swing (2 kb = 10 totali, 1 kb = 10 per lato) + 5 back lunge per gamba
const F1A_COMP = { kind: 'superset', title: 'Complementare · superserie', minutes: 10, items: [{ ex: 'kswing', reps: 10, side: 'single', how: 'Spinta delle anche, braccia rilassate. Con due kettlebell 10 totali, con una kettlebell 10 per lato.' }, { ex: 'blunge', reps: 5, perLeg: true, how: '5 per gamba, alternate. Esecuzione controllata.' }], rest: 'Recupero autoregolato' };
const PHASE1 = {
  id: 'f1', order: 1, title: 'Fase 1', status: 'published', desc: 'Forza di base con clean & press, trazioni e squat, poi ladder e complessi.',
  blocks: [
    { id: 'f1b1', title: 'Blocco 1', weeks: 6, v: 1, status: 'published', scheme: { type: 'reps', bySlot: [5, 6, 4] },
      w: {
        A: { main: { kind: 'pairs', title: 'Principale', minutes: 20, items: [{ ex: 'cp' }, { ex: 'pull' }], rest: 'Recupero autoregolato tra le serie' },
          comp: F1A_COMP,
          fin: { kind: 'extended', title: 'Finale · 2 serie estese', sets: 2, rest: '60–90" tra le due serie estese', items: [{ ex: 'dips', reps: 'max' }, { ex: 'push', reps: 'max' }] } },
        B: { main: { kind: 'pairs', title: 'Principale', minutes: 20, items: [{ ex: 'cp' }, { ex: 'squat', plus: 2 }], rest: 'Recupero autoregolato tra le serie' },
          comp: { kind: 'sets', title: 'Complementare', minutes: 10, items: [{ ex: 'snatch', reps: 5 }], rest: 'Recupero autoregolato' },
          fin: { kind: 'extended', title: 'Finale · 2 serie estese', sets: 2, rest: '60–90" tra le due serie estese', items: [{ ex: 'aus', reps: 'max' }, { ex: 'curl', reps: 'max' }] } } } },
    { id: 'f1b2', title: 'Blocco 2', weeks: 6, v: 1, status: 'published', scheme: { type: 'ladder', tops: [3, 3, 4, 4, 5, 5] },
      w: {
        A: { main: { kind: 'ladder', title: 'Principale · complex ladder', minutes: 20, items: [{ ex: 'clean' }, { ex: 'press' }, { ex: 'fsquat' }, { ex: 'renegade' }], after: { ex: 'swing1', reps: 15 },
            rest: 'Recupero autoregolato dopo ogni gradino (circa da 1:2 a 1:1 lavoro/recupero)' },
          comp: { kind: 'superset', title: 'Complementare · superserie', minutes: 10, items: [{ ex: 'blunge', reps: 12 }, { ex: 'deep', reps: 10 }], rest: 'Recupero gestito, esecuzione controllata' },
          fin: { kind: 'max', title: 'Finisher', sets: 2, items: [{ ex: 'legraise' }], rest: 'Recupero sufficiente tra le serie' } },
        B: { main: { kind: 'complex', title: 'Principale · complesso 2-1-3', minutes: 20, double: [{ ex: 'clean', reps: 2 }, { ex: 'press', reps: 1 }, { ex: 'fsquat', reps: 3 }],
            rest: 'Completa il giro di seguito, appoggia e recupera' },
          comp: { kind: 'superset', title: 'Complementare · superserie', minutes: 10, items: [{ ex: 'pull', reps: 5 }, { ex: 'dips', reps: 10 }], rest: 'Recupero gestito' },
          fin: { kind: 'sides', title: 'Finisher', sets: 2, reps: '10–15', items: [{ ex: 'windmill' }], rest: 'Controllato, per lato' } } } },
  ],
};
// fase 2 (settimane 13–24): complex AMRAP 20'. Ogni blocco ha 3 varianti, 2 settimane ciascuna; la variante cambia la
// sequenza, le ripetizioni restano quelle scritte. Sequenze per la versione doppia; con 1 kettlebell: tutta la sequenza su un lato, poi sull'altro
const AM = (list, reps) => list.map((ex) => ({ ex, reps }));
const AM_REST = 'Completa la sequenza di seguito, appoggia e recupera. Recupero autoregolato, circa da 1:2 a 1:1 lavoro/recupero. Con una sequenza più lunga è normale fare meno giri: non chiedere insieme più giri, meno recupero e più carico.';
const FIN_A2 = { kind: 'max', title: 'Finisher', sets: 2, items: [{ ex: 'legraise' }], rest: 'Due serie al massimo tecnico controllato, recupero sufficiente' };
const FIN_B2 = { kind: 'carry', title: 'Finisher · carry', sets: 2, secs: '30–40', items: [{ ex: 'carry' }], rest: 'Carico moderato, recupero sufficiente tra le serie' };
const PHASE2 = { id: 'f2', order: 2, title: 'Fase 2', status: 'published', desc: 'Settimane 13–24: complex di 20 minuti con sequenze che si allungano ogni 2 settimane.', blocks: [
  { id: 'f2b1', title: 'Blocco 3', weeks: 6, v: 1, status: 'published', scheme: { type: 'variants', byWeek: ['base', 'base', 'inter', 'inter', 'adv', 'adv'] },
    w: {
      A: { main: { kind: 'amrap', title: 'Principale · complex', minutes: 20, rest: AM_REST, seq: {
            base: AM(['krow', 'kclean', 'rfsq'], 6), inter: AM(['krow', 'kclean', 'rfsq', 'kpress'], 6), adv: AM(['krow', 'kclean', 'rfsq', 'ksnatch', 'ppress'], 6) } },
        comp: { kind: 'superset', title: 'Complementare · superserie', minutes: 10, items: [{ ex: 'blunge', reps: 12 }, { ex: 'deep', reps: 10 }], rest: 'Recupero gestito, ripetizioni controllate' },
        fin: FIN_A2 },
      B: { main: { kind: 'amrap', title: 'Principale · complex', minutes: 20, rest: AM_REST, seq: {
            base: AM(['kswing', 'rfsq', 'kswing', 'kpress', 'kswing'], 5), inter: AM(['kswing', 'kclean', 'kswing', 'ksnatch', 'kswing'], 5), adv: AM(['kswing', 'kclean', 'kswing', 'ksnatch', 'kswing', 'hpull', 'kswing'], 5) } },
        comp: { kind: 'superset', title: 'Complementare · superserie', minutes: 10, items: [{ ex: 'pull', reps: 5 }, { ex: 'dips', reps: 10 }], rest: 'Recupero gestito, ripetizioni controllate' },
        fin: FIN_B2 } } },
  { id: 'f2b2', title: 'Blocco 4', weeks: 6, v: 1, status: 'published', scheme: { type: 'variants', byWeek: ['base', 'base', 'inter', 'inter', 'adv', 'adv'] },
    w: {
      A: { main: { kind: 'amrap', title: 'Principale · complex', minutes: 20, rest: AM_REST, seq: {
            base: AM(['rfsq', 'kpress', 'kclean', 'rfsq'], 5), inter: AM(['kclean', 'rfsq', 'kpress', 'kclean', 'rfsq'], 5), adv: AM(['ksnatch', 'rfsq', 'kpress', 'rfsq', 'kclean', 'rfsq'], 5) } },
        comp: { kind: 'superset', title: 'Complementare · superserie', minutes: 10, items: [{ ex: 'aus', reps: 10 }, { ex: 'deep', reps: 10 }], rest: 'Recupero gestito, ripetizioni controllate' },
        fin: FIN_A2 },
      B: { main: { kind: 'amrap', title: 'Principale · complex', minutes: 20, rest: AM_REST, seq: {
            base: AM(['kclean', 'kpress', 'rfsq'], 5), inter: [{ ex: 'kswing', reps: 5 }, { ex: 'kclean', reps: 5 }, { ex: 'klunge', reps: 5, perLeg: true }, { ex: 'ppress', reps: 5 }],
            adv: [{ ex: 'ksnatch', reps: 5 }, { ex: 'kpress', reps: 5 }, { ex: 'klunge', reps: 5, perLeg: true }, { ex: 'kclean', reps: 5 }, { ex: 'rfsq', reps: 5 }] } },
        comp: { kind: 'superset', title: 'Complementare · superserie', minutes: 10, items: [{ ex: 'pull', reps: 5 }, { ex: 'dips', reps: 10 }], rest: 'Recupero gestito, ripetizioni controllate' },
        fin: FIN_B2 } } }] };
const VARS = ['base', 'inter', 'adv'], VAR_LAB = { base: 'Variante base', inter: 'Variante intermedia', adv: 'Variante avanzata' };

module.exports = function (me, admin, D) {
  const { getDb, save, newId, isStaff, canUse, isClient } = D;
  const R = () => {
    const db = getDb();
    if (!db.rebuild) db.rebuild = { publishAt: '2027-01-01', phases: [JSON.parse(JSON.stringify(PHASE1)), JSON.parse(JSON.stringify(PHASE2))], common: JSON.parse(JSON.stringify(COMMON)), videos: {}, demos: { ...DEMO_DEFAULT }, extras: { mobility: { type: 'tutorials', ref: 'Tutorial mobilità e stretching' }, conditioning: { type: '', ref: '' } }, archive: {} };
    const r = db.rebuild, f2 = r.phases.find((p) => p.id === 'f2');
    if (f2 && f2.blocks.every((b) => b.empty) && !r.p2) { Object.assign(f2, JSON.parse(JSON.stringify(PHASE2)), { order: f2.order }); r.p2 = 1; }
    if ((r.demoV || 0) < 2) { for (const [k, v] of Object.entries(DEMO_DEFAULT)) if (!(k in r.demos)) r.demos[k] = v; r.demoV = 2; }
    if (!r.f1aComp) { // aggiorna il blocco 1 già nel db: la versione vecchia resta in archivio
      const b = r.phases.find((p) => p.id === 'f1')?.blocks.find((x) => x.id === 'f1b1');
      if (b?.w?.A && JSON.stringify(b.w.A.comp) !== JSON.stringify(F1A_COMP)) { (r.archive ||= {})[`${b.id}@${b.v || 0}`] = JSON.parse(JSON.stringify(b)); b.w.A.comp = JSON.parse(JSON.stringify(F1A_COMP)); b.v = (b.v || 0) + 1; }
      r.f1aComp = 1;
    }
    return r;
  };
  const exLib = () => new Map(getDb().exercises.map((e) => [e.id, e]));
  const open = (u) => isStaff(u) || (romeDate() >= R().publishAt && canUse(u) && !isClient(u));
  const preview = (u) => isStaff(u) && romeDate() < R().publishAt;

  // ---- sequenza delle sedute principali pubblicate: chiave "f1b1:3:2" = blocco, settimana del blocco, seduta ----------
  const pubPhases = () => R().phases.filter((p) => p.status === 'published').sort((a, b) => a.order - b.order);
  function sequence() {
    const out = [];
    for (const p of pubPhases()) {
      let pw = 0; // settimana dentro la fase: decide A/B (dispari A-B-A, pari B-A-B)
      for (const b of p.blocks) {
        if (b.status !== 'published' || b.empty) { pw += b.weeks; continue; }
        for (let w = 1; w <= b.weeks; w++) {
          const phw = pw + w;
          for (let s = 1; s <= 3; s++) out.push({ key: `${b.id}:${w}:${s}`, phase: p.id, block: b.id, bw: w, pw: phw, slot: s, wk: (phw % 2 === 1) === (s !== 2) ? 'A' : 'B' });
        }
        pw += b.weeks;
      }
    }
    return out;
  }
  const findBlock = (bid) => { for (const p of R().phases) for (const b of p.blocks) if (b.id === bid) return { p, b }; return {}; };
  const parseKey = (k) => { const m = /^([\w-]+):(\d+):([123])$/.exec(String(k || '')); return m && { block: m[1], bw: +m[2], slot: +m[3] }; };

  // ---- dalla struttura alla seduta concreta per QUESTA persona (versione, attrezzatura, varianti scelte) -------------
  const vidOf = (...keys) => { const V = R().videos; for (const k of keys) if (V[k]?.url) return { key: k, ...V[k] }; return null; };
  function demoOf(key, lib) {
    const d = R().demos[key];
    if (!d) return null;
    if (/^(https?:|\/uploads\/)/.test(d)) { const m = /#x=(\d{1,3})$/.exec(d); return { name: '', video: d.replace(/#.*$/, ''), fsX: m ? Number(m[1]) : null }; }
    const e = lib.get(d); return e?.video ? { name: e.name, video: e.videoBox || e.video, cues: e.cues || '' } : null;
  }
  function item(spec, cy, lib, extra = {}) {
    const ex = typeof spec === 'string' ? { ex: spec } : spec, E = EX[ex.ex], mode = cy.eq.mode;
    const vars = E.v ? Object.entries(E.v).map(([k, v]) => ({ k, name: v.name, ok: !!v.need(cy.eq) })) : null;
    let vk = null;
    if (vars) { const pref = cy.prefs?.[ex.ex]; vk = vars.find((x) => x.k === pref && x.ok)?.k || vars.find((x) => x.ok).k; }
    const V = vk ? E.v[vk] : {};
    const load = V.load || E.load, side = V.side || ex.side || E.side, perSide = side === 'always' || (side === 'single' && mode === 'single');
    const name = E.byV ? E.byV[vk][mode] : V.name || (E.byMode ? E.byMode[mode] : E.name);
    const demoKey = E.byV ? `${ex.ex}.${vk}.${mode}` : V.row ? `row.${mode}` : vk ? `${ex.ex}.${vk}` : E.byMode || ['cp', 'clean', 'press', 'squat', 'fsquat', 'rack'].includes(ex.ex) ? `${ex.ex}.${mode}` : ex.ex;
    // legs: con una kettlebell prima una gamba poi l'altra (totale diviso per gamba)
    const legs = E.legs && mode === 'single' && !ex.perLeg && ex.reps ? { reps: Math.round(ex.reps / 2), perLeg: true } : null;
    return { ex: ex.ex, variant: vk, variants: vars, name, how: E.howBy ? E.howBy[mode] : ex.how || V.how || E.how, load: load === 'kb' ? (mode === 'double' ? 2 : 1) : load === 'kb1' ? 1 : 0,
      perSide: E.byV ? mode === 'single' : perSide, row: !!V.row, assist: !!V.assist, extra: !!V.extra, reps: ex.reps, perLeg: ex.perLeg, plus: ex.plus, secs: ex.secs, sides: ex.sides, demoKey, demo: demoOf(demoKey, lib), tut: vidOf(`tut:${demoKey}`, ...(vk ? [`tut:${ex.ex}.${vk}`] : []), `tut:${ex.ex}`), ...legs, ...extra };
  }
  function resolve(cy, key) {
    const q = sequence().find((x) => x.key === key); if (!q) return null;
    const { p, b } = findBlock(q.block), W = b.w[q.wk], lib = exLib(), C = R().common, mode = cy.eq.mode;
    const reps = b.scheme.type === 'reps' ? b.scheme.bySlot[q.slot - 1] : null, top = b.scheme.type === 'ladder' ? b.scheme.tops[q.bw - 1] : null;
    const vk = b.scheme.type === 'variants' ? b.scheme.byWeek[q.bw - 1] : null;
    const sv = (sec) => vidOf(...(sec === 'main' && vk ? [`${b.id}:${q.wk}:main:${vk}`] : []), `${b.id}:${q.wk}:${sec}`, `${b.id}:${sec}`, `common:${sec}`);
    const S = [];
    const live = vidOf('warm:live'); // riscaldamento guidato: Alessio lo fa in tempo reale, si segue il video (al posto di mobilità + 2 set)
    if (live) S.push({ id: 'warm1', kind: 'live', title: 'Riscaldamento guidato', live, items: [], video: live, secs: 370 });
    else {
      S.push({ id: 'warm1', ...C.warm1, items: C.warm1.items.map((x) => item(x, cy, lib)), video: sv('warm'), secs: C.warm1.items.length * (C.warm1.work + C.warm1.rest) * C.warm1.rounds });
      S.push({ id: 'warm2', ...C.warm2, items: C.warm2.items.map((x) => item(x, cy, lib)), video: sv('warm') });
    }
    const m = W.main;
    if (m.kind === 'pairs') S.push({ id: 'main', ...m, reps, items: m.items.map((x) => item(x, cy, lib, { reps: reps, alt: x.plus ? reps + x.plus : undefined })), video: sv('main') });
    else if (m.kind === 'ladder') { const rungs = Array.from({ length: top }, (_, i) => i + 1), perLadder = rungs.reduce((a, n) => a + n, 0);
      S.push({ id: 'main', ...m, top, rungs, perLadder, items: m.items.map((x) => item(x, cy, lib)), after: item(m.after, cy, lib), video: sv('main') }); }
    else if (m.kind === 'complex') S.push({ id: 'main', ...m, mode, items: mode === 'double' ? m.double.map((x) => item(x, cy, lib)) : [item({ ex: 'cp', reps: 1 }, cy, lib), item({ ex: 'rack', reps: 2 }, cy, lib)],
      halves: mode === 'single' ? ['1 clean & press a sinistra · cambio mano · 1 clean & press a destra · 2 front squat con la kettlebell nel rack destro', '1 clean & press a destra · cambio mano · 1 clean & press a sinistra · 2 front squat con la kettlebell nel rack sinistro'] : null,
      perRound: mode === 'double' ? { clean: 2, press: 1, fsquat: 3 } : { clean: 4, press: 4, squat: 4 }, video: sv('main') });
    else if (m.kind === 'amrap') { // variante prevista + quelle prima nello stesso blocco come regressione
      const opts = VARS.slice(0, VARS.indexOf(vk) + 1).filter((k) => m.seq[k]).map((k) => ({ k, name: VAR_LAB[k], seqId: `${b.id}:${q.wk}:${k}`, items: m.seq[k].map((x) => item(x, cy, lib, { perSide: false })) }));
      const cur = opts.at(-1), prev = opts.at(-2);
      const tech = prev ? [...new Set(cur.items.filter((i) => !prev.items.some((p) => p.ex === i.ex)).map((i) => i.name))] : [];
      S.push({ id: 'main', kind: 'amrap', title: m.title, minutes: m.minutes, rest: m.rest, mode, variant: vk, variantName: VAR_LAB[vk], seqId: cur.seqId, options: opts, items: cur.items, tech,
        load: mode === 'double' ? 2 : 1, single: mode === 'single', video: sv('main') });
    }
    for (const sec of ['comp', 'fin']) { const c = W[sec]; if (c) S.push({ id: sec, ...c, items: c.items.map((x) => item(x, cy, lib)), video: sv(sec) }); }
    S.push({ id: 'cool', ...C.cool, items: C.cool.items.map((x) => item(x, cy, lib)), video: sv('cool') });
    const ph = pubPhases().find((x) => x.id === q.phase), weeksBefore = (() => { let n = 0; for (const x of pubPhases()) { if (x.id === q.phase) break; n += x.blocks.reduce((a, y) => a + y.weeks, 0); } return n; })();
    const nIn = sequence().filter((x) => x.phase === q.phase).findIndex((x) => x.key === key) + 1, nAll = sequence().findIndex((x) => x.key === key) + 1; // numero complessivo (37–72 nella fase 2)
    return { key, ...q, phaseTitle: ph.title, blockTitle: b.title, blockV: b.v, mode, reps, top, variant: vk, variantName: vk ? VAR_LAB[vk] : '', week: weeksBefore + q.pw, nInPhase: nIn, nAll,
      title: `Seduta ${nAll} · Workout ${q.wk}`, sub: reps ? `${reps} ripetizioni` : top ? `Ladder fino a ${top}` : vk ? `${VAR_LAB[vk]} · complex 20'` : '', estMin: estimate(S),
      wkVideo: vidOf(`${b.id}:${q.wk}`, `w:${q.wk}`), phaseVideo: vidOf(`phase:${q.phase}`), blockVideo: vidOf(`block:${b.id}`), sections: S };
  }
  // durata realistica: riscaldamento 3'20" + ~4' dei 2 set, principale e complementare a tempo, finali stimati, defaticamento ~5'
  const estimate = (S) => Math.round(S.reduce((a, s) => a + (typeof s.secs === 'number' ? s.secs / 60 : s.minutes || { manual: 4, extended: 6, max: 4, sides: 7, holds: 5, carry: 5 }[s.kind] || 5) + 1, 0));

  // ---- dati della persona ---------------------------------------------------------------------------------
  const RB = (u) => (u.rebuild ||= { cycles: [], runs: [], tests: [], extras: [] });
  const active = (u) => RB(u).cycles.find((c) => c.status === 'active' || c.status === 'paused');
  const ev = (cy, type, data = {}) => (cy.events ||= []).push({ type, at: new Date().toISOString(), ...data });
  const nextKey = (cy) => { // la posizione salvata; se era "fine dei contenuti" riguarda se nel frattempo è uscita la fase dopo
    const seq = sequence();
    if (cy.pos && seq.some((x) => x.key === cy.pos)) return cy.pos;
    if (cy.pos === null && cy.last) { const i = seq.findIndex((x) => x.key === cy.last); if (i >= 0 && seq[i + 1]) return seq[i + 1].key; }
    return cy.pos && !cy.last ? seq[0]?.key : null;
  };
  const cleanEq = (e = {}) => {
    const num = (x, a, b) => Math.min(b, Math.max(a, Number(x) || 0));
    const weights = (Array.isArray(e.weights) ? e.weights : []).map((w) => ({ kg: num(w.kg, 0, 100), qty: num(w.qty, 1, 10) })).filter((w) => w.kg > 0).slice(0, 12);
    const two = weights.some((w) => w.qty >= 2);
    return { kb: two && Number(e.kb) === 2 ? 2 : 1, mode: two && e.mode === 'double' ? 'double' : 'single', weights, heavyKg: num(e.heavyKg, 0, 100) || '',
      bar: !!e.bar, parallels: !!e.parallels, chairs: !!e.chairs, lowbar: !!e.lowbar, rings: !!e.rings, deepSupports: !!e.deepSupports,
      bands: (Array.isArray(e.bands) ? e.bands : []).map((b) => String(b).trim().slice(0, 30)).filter(Boolean).slice(0, 8) };
  };
  const cleanDays = (d) => [...new Set((Array.isArray(d) ? d : []).map(Number).filter((x) => x >= 0 && x <= 6))].slice(0, 3);
  const runLite = (r) => ({ id: r.id, cycleId: r.cycleId, key: r.key, wk: r.wk, title: r.title, mode: r.mode, status: r.status, startedAt: r.startedAt, endedAt: r.endedAt, summary: r.summary || null });
  // checkpoint delle foto: inizio ciclo, fine di ogni blocco pubblicato (l'ultimo coincide con la fine della fase)
  function checkpoints(u, cy) {
    const seq = sequence(), done = new Set(RB(u).runs.filter((r) => r.cycleId === cy.id && (r.status === 'done' || r.status === 'reduced')).map((r) => r.key));
    const out = [{ key: 'start', title: 'Inizio ciclo', reached: true }];
    for (const p of pubPhases()) for (const [i, b] of p.blocks.entries()) {
      if (b.status !== 'published' || b.empty) continue;
      const keys = seq.filter((x) => x.block === b.id).map((x) => x.key), last = i === p.blocks.filter((y) => y.status === 'published' && !y.empty).length - 1;
      const nAll = seq.findIndex((x) => x.key === keys.at(-1)) + 1, wk = nAll / 3;
      out.push({ key: `end:${b.id}`, title: `Fine ${last ? p.title : b.title} · settimana ${wk} (${nAll} sedute)`, block: b.id, n: nAll, reached: keys.every((k) => done.has(k)) });
    }
    const photos = (u.photos || []).filter((f) => f.kind === 'rebuild' && f.rb?.cycle === cy.id);
    return out.map((c) => ({ ...c, photos: photos.filter((f) => f.rb.cp === c.key).map((f) => ({ id: f.id, file: f.file, view: f.rb.view, date: f.date })), later: cy.later?.[c.key] || '' }));
  }

  // ultimo carico usato per esercizio+variante (precompila, la persona conferma quello vero). Mai preso da un altro esercizio
  function lastLoads(rb) {
    const out = {};
    for (const r of rb.runs) for (const e of r.state?.log || []) if (e && e.kg > 0 && e.ex) out[`${e.ex}.${e.variant || ''}.${r.mode}`] = { kg: e.kg, n: e.n || 1, date: (r.endedAt || r.startedAt || '').slice(0, 10) };
    return out;
  }
  function lastAssist(rb) { const out = {}; for (const r of rb.runs) for (const e of r.state?.log || []) if (e?.assist) out[`${e.ex}.${e.variant}`] = e.assist; return out; }
  function state(u) {
    const rb = RB(u), cy = active(u), seq = sequence(), lib = exLib();
    const ri = reachIdx(u), first = (pred) => { const i = seq.findIndex(pred); return i < 0 ? Infinity : i; };
    const phases = R().phases.slice().sort((a, b) => a.order - b.order).map((p) => ({ id: p.id, title: p.title, status: p.status, desc: p.desc || '', locked: first((x) => x.phase === p.id) > ri, video: first((x) => x.phase === p.id) > ri ? null : vidOf(`phase:${p.id}`),
      blocks: p.blocks.map((b) => ({ id: b.id, title: b.title, weeks: b.weeks, status: b.empty ? 'draft' : b.status, locked: first((x) => x.block === b.id) > ri, video: first((x) => x.block === b.id) > ri ? null : vidOf(`block:${b.id}`), sessions: p.status === 'published' ? seq.filter((x) => x.block === b.id).length : 0 })) }));
    const out = { open: open(u), preview: preview(u), publishAt: R().publishAt, today: romeDate(), phases, total: seq.length, intro: vidOf('intro'), testVideo: vidOf('test'),
      extras: R().extras, cycles: rb.cycles.map((c) => ({ id: c.id, n: c.n, status: c.status, startedAt: c.startedAt, endedAt: c.endedAt || '', eq: c.eq, done: rb.runs.filter((r) => r.cycleId === c.id && ['done', 'reduced'].includes(r.status)).length })),
      tests: rb.tests, extrasLog: rb.extras.slice(-60), runs: rb.runs.map(runLite), protocol: TEST_PROTOCOL,
      lastLoads: lastLoads(rb), lastAssist: lastAssist(rb),
      testDemos: { press: demoOf('press.' + (cy?.eq.mode || 'single'), lib), pull: demoOf('pull.free', lib), push: demoOf('push.standard', lib) } };
    if (cy) {
      const nk = nextKey(cy), doneKeys = rb.runs.filter((r) => r.cycleId === cy.id && ['done', 'reduced'].includes(r.status)).map((r) => r.key);
      out.cycle = { ...cy, nextKey: nk, next: nk ? resolve(cy, nk) : null, inProgress: rb.runs.find((r) => r.cycleId === cy.id && r.status === 'in_progress') ? runLite(rb.runs.find((r) => r.cycleId === cy.id && r.status === 'in_progress')) : null,
        doneKeys, finished: !nk, checkpoints: checkpoints(u, cy), plan: plan(cy, nk) };
    }
    return out;
  }
  // date previste delle prossime sedute sui 3 giorni scelti, dalla prossima in poi (un giorno saltato sposta tutto, l'ordine resta)
  function plan(cy, nk) {
    const seq = sequence(), i = seq.findIndex((x) => x.key === nk); if (i < 0 || !cy.days?.length) return [];
    const out = []; const d = new Date(romeDate() + 'T12:00:00Z');
    for (let k = 0; out.length < 6 && k < 60; k++, d.setUTCDate(d.getUTCDate() + 1)) if (cy.days.includes(d.getUTCDay()) && seq[i + out.length]) out.push({ key: seq[i + out.length].key, wk: seq[i + out.length].wk, date: d.toISOString().slice(0, 10) });
    return out;
  }
  function seen(u) { // chiavi visibili: fatte (o in corso) in qualunque ciclo + la prossima del ciclo attivo
    const rb = RB(u), cy = active(u), k = new Set(rb.runs.filter((r) => ['done', 'reduced', 'in_progress'].includes(r.status)).map((r) => r.key));
    const nk = cy && nextKey(cy); if (nk) k.add(nk); return k;
  }
  const canSee = (u, key) => isStaff(u) || seen(u).has(String(key));
  function reachIdx(u) { // fin dove è arrivata la persona nella sequenza (per le spiegazioni di fasi e blocchi)
    if (isStaff(u)) return Infinity; const seq = sequence(), k = seen(u); let m = 0;
    seq.forEach((x, i) => { if (k.has(x.key)) m = Math.max(m, i); }); return m;
  }
  const guard = (req, res, next) => (open(req.user) ? next() : res.status(403).json({ error: `REBUILD è disponibile dal ${new Date(R().publishAt + 'T12:00:00Z').toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })}` }));

  me.get('/rebuild', (req, res) => res.json(open(req.user) ? state(req.user) : { open: false, publishAt: R().publishAt }));
  me.get('/rebuild/session/:key', guard, (req, res) => {
    const cy = active(req.user) || { eq: cleanEq({}), prefs: {} };
    // il programma si sblocca man mano: solo sedute già fatte, la prossima o quella in corso (lo staff vede tutto)
    if (!canSee(req.user, req.params.key)) return res.status(403).json({ error: 'Questa seduta si sblocca quando ci arrivi' });
    const s = resolve(cy, req.params.key); if (!s) return res.status(404).json({ error: 'Seduta non disponibile' });
    res.json(s);
  });
  // nuovo ciclo: si parte SEMPRE da fase 1, blocco 1, settimana 1, seduta 1 (workout A), qualunque giorno sia
  me.post('/rebuild/cycle', guard, (req, res) => {
    const u = req.user, rb = RB(u), seq = sequence();
    if (!seq.length) return res.status(409).json({ error: 'Nessuna seduta pubblicata' });
    const cur = active(u);
    if (cur && !req.body?.restart) return res.json(state(u)); // doppio tocco: niente secondo ciclo
    if (cur) { cur.status = 'closed'; cur.endedAt = new Date().toISOString(); ev(cur, 'close'); }
    const cy = { id: newId(), n: rb.cycles.length + 1, status: 'active', startedAt: romeDate(), eq: cleanEq(req.body?.eq), days: cleanDays(req.body?.days), prefs: {}, pos: seq[0].key, last: '', events: [], later: {} };
    ev(cy, 'start', { eq: cy.eq });
    rb.cycles.push(cy); u.activeProgramId = 'rebuild'; save();
    res.json(state(u));
  });
  me.put('/rebuild/cycle', guard, (req, res) => {
    const u = req.user, cy = active(u); if (!cy) return res.status(404).json({ error: 'Nessun ciclo in corso' });
    const b = req.body || {};
    if (b.eq) { const eq = cleanEq(b.eq); if (eq.mode !== cy.eq.mode) ev(cy, 'mode', { from: cy.eq.mode, to: eq.mode }); ev(cy, 'equipment', { eq }); cy.eq = eq; }
    if (b.days) cy.days = cleanDays(b.days);
    if (b.prefs && typeof b.prefs === 'object') for (const [k, v] of Object.entries(b.prefs)) if (EX[k]?.v?.[v]) (cy.prefs ||= {})[k] = v;
    if (b.later && /^(start|end:[\w-]+)$/.test(b.later)) (cy.later ||= {})[b.later] = romeDate();
    save(); res.json(state(u));
  });
  me.post('/rebuild/cycle/:act', guard, (req, res) => {
    const u = req.user, cy = active(u); if (!cy) return res.status(404).json({ error: 'Nessun ciclo in corso' });
    const a = req.params.act;
    if (a === 'pause') { if (cy.status === 'active') { cy.status = 'paused'; ev(cy, 'pause', { at: cy.pos }); } }
    else if (a === 'resume') { if (cy.status === 'paused') { cy.status = 'active'; ev(cy, 'resume', { at: nextKey(cy) }); } u.activeProgramId = 'rebuild'; }
    else if (a === 'back') { // torna a una seduta precedente: le sedute già fatte restano, quelle ripetute saranno esecuzioni nuove
      const k = String(req.body?.key || ''), seq = sequence(), i = seq.findIndex((x) => x.key === k), j = seq.findIndex((x) => x.key === nextKey(cy));
      if (i < 0 || (j >= 0 && i >= j)) return res.status(400).json({ error: 'Scegli una seduta precedente' });
      ev(cy, 'back', { from: nextKey(cy), to: k }); cy.pos = k; cy.status = 'active'; u.activeProgramId = 'rebuild';
    } else return res.status(404).end();
    save(); res.json(state(u));
  });

  // ---- sedute: id scelto dal telefono (ritentativi e doppio tocco non duplicano), salvataggio progressivo ----------
  const MAXJ = 60000;
  const okJson = (x) => { try { return JSON.stringify(x ?? null).length <= MAXJ; } catch { return false; } };
  me.post('/rebuild/runs', guard, (req, res) => {
    const u = req.user, rb = RB(u), cy = active(u), id = String(req.body?.id || '');
    if (!/^[\w-]{8,40}$/.test(id)) return res.status(400).json({ error: 'id non valido' });
    const same = rb.runs.find((r) => r.id === id); if (same) return res.json(same);
    if (!cy) return res.status(404).json({ error: 'Nessun ciclo in corso' });
    const nk = nextKey(cy); if (!nk || req.body.key !== nk) return res.status(409).json({ error: 'Questa non è la prossima seduta', next: nk });
    const open_ = rb.runs.find((r) => r.cycleId === cy.id && r.status === 'in_progress');
    if (open_ && open_.key === nk && !req.body.fresh) return res.json(open_); // riprende quella lasciata a metà
    if (open_) { open_.status = 'partial'; open_.endedAt = new Date().toISOString(); }
    const s = resolve(cy, nk);
    const r = { id, cycleId: cy.id, cycleN: cy.n, key: nk, phase: s.phase, block: s.block, blockV: s.blockV, week: s.week, bw: s.bw, slot: s.slot, wk: s.wk, mode: s.mode, title: s.title,
      presc: s, status: 'in_progress', startedAt: new Date().toISOString(), endedAt: '', pauses: [], state: {}, edits: [] };
    if (cy.status === 'paused') { cy.status = 'active'; ev(cy, 'resume', { at: nk }); }
    u.activeProgramId = 'rebuild'; rb.runs.push(r); save(); res.json(r);
  });
  me.get('/rebuild/runs/:id', guard, (req, res) => { const r = RB(req.user).runs.find((x) => x.id === req.params.id); return r ? res.json(r) : res.status(404).end(); });
  me.put('/rebuild/runs/:id', guard, (req, res) => {
    const r = RB(req.user).runs.find((x) => x.id === req.params.id); if (!r) return res.status(404).end();
    const b = req.body || {}; if (!okJson(b.state) || !okJson(b.pauses)) return res.status(413).json({ error: 'Troppi dati' });
    if (r.status !== 'in_progress') { // dopo la fine: solo correzioni esplicite, segnate
      if (!b.correction) return res.status(409).json({ error: 'Seduta già chiusa', run: r });
      r.edits.push({ at: new Date().toISOString(), before: r.state }); }
    if ((b.rev || 0) < (r.rev || 0)) return res.json({ ok: true, rev: r.rev }); // un salvataggio vecchio arrivato in ritardo non sovrascrive
    if (b.state && typeof b.state === 'object') r.state = b.state;
    if (Array.isArray(b.pauses)) r.pauses = b.pauses.slice(0, 50);
    if (typeof b.note === 'string') r.note = b.note.slice(0, 1000);
    if (b.rpe !== undefined) r.rpe = Math.min(10, Math.max(0, Number(b.rpe) || 0)) || '';
    if (b.summary && okJson(b.summary)) r.summary = b.summary;
    r.rev = b.rev || 0; r.savedAt = new Date().toISOString(); save(); res.json({ ok: true, rev: r.rev });
  });
  // fine seduta: completata / ridotta → avanza (una volta sola); interrotta → resta la prossima da fare
  me.post('/rebuild/runs/:id/finish', guard, (req, res) => {
    const u = req.user, rb = RB(u), r = rb.runs.find((x) => x.id === req.params.id); if (!r) return res.status(404).end();
    const st = req.body?.status; if (!['done', 'reduced', 'partial'].includes(st)) return res.status(400).json({ error: 'Stato non valido' });
    if (r.status === 'in_progress') {
      const b = req.body; if (b.state && okJson(b.state)) r.state = b.state; if (Array.isArray(b.pauses)) r.pauses = b.pauses.slice(0, 50);
      if (b.summary && okJson(b.summary)) r.summary = b.summary; if (typeof b.note === 'string') r.note = b.note.slice(0, 1000);
      if (b.rpe !== undefined) r.rpe = Math.min(10, Math.max(0, Number(b.rpe) || 0)) || '';
      r.status = st; r.endedAt = new Date().toISOString();
      const cy = rb.cycles.find((c) => c.id === r.cycleId);
      if (st !== 'partial' && cy && !r.advanced && nextKey(cy) === r.key) {
        const seq = sequence(), i = seq.findIndex((x) => x.key === r.key);
        cy.last = r.key; cy.pos = seq[i + 1]?.key || null; r.advanced = true; ev(cy, 'done', { key: r.key, status: st });
        // giorno fatto anche nel calendario dell'app (Oggi / Progressi), come gli altri allenamenti
        (u.history ||= []).push({ id: newId(), programId: 'rebuild', programTitle: 'REBUILD', workoutId: r.key, workoutTitle: r.title, seconds: Math.round((Date.parse(r.endedAt) - Date.parse(r.startedAt)) / 1000), results: {}, scores: [], date: r.endedAt, rebuildRun: r.id });
      }
      save();
    }
    res.json({ run: r, state: state(u) });
  });

  // ---- test: ogni rilevazione è nuova (le vecchie restano); stesso id = correzione esplicita ----------------------
  const cleanAttempt = (a, kind) => {
    const n = (x, m = 300) => Math.min(m, Math.max(0, Math.floor(Number(x) || 0)));
    const ai = a.ai && typeof a.ai === 'object' ? { detected: n(a.ai.detected), valid: n(a.ai.valid), bad: n(a.ai.bad), engine: String(a.ai.engine || '').slice(0, 40), ok: !!a.ai.ok } : null;
    const src = ['manual', 'ai', 'ai_edit'].includes(a.source) ? a.source : 'manual';
    if (kind === 'pull') return { mode: ['free', 'band', 'weighted'].includes(a.mode) ? a.mode : 'free', reps: n(a.reps), band: String(a.band || '').slice(0, 30), extraKg: Math.min(100, Math.max(0, Number(a.extraKg) || 0)) || '', source: src, ai };
    if (kind === 'push') return { variant: ['standard', 'knee', 'incline'].includes(a.variant) ? a.variant : 'standard', reps: n(a.reps), height: String(a.height || '').slice(0, 30), source: src, ai };
    return null;
  };
  me.post('/rebuild/tests', guard, (req, res) => {
    const u = req.user, rb = RB(u), b = req.body || {}, id = String(b.id || '');
    if (!/^[\w-]{8,40}$/.test(id) || !['press', 'pull', 'push'].includes(b.kind)) return res.status(400).json({ error: 'Dati non validi' });
    const cy = active(u), date = /^\d{4}-\d{2}-\d{2}$/.test(b.date) && b.date <= romeDate() ? b.date : romeDate();
    const n = (x, m = 300) => Math.min(m, Math.max(0, Math.floor(Number(x) || 0)));
    const t = { id, kind: b.kind, cycleId: cy?.id || '', date, protocol: TEST_PROTOCOL, recent: !!b.recent, rpe: b.rpe === '' || b.rpe == null ? '' : Math.min(10, Math.max(1, Number(b.rpe) || 0)) || '', rir: b.rir === '' || b.rir == null ? '' : n(b.rir, 10), note: String(b.note || '').slice(0, 500), savedAt: new Date().toISOString() };
    if (b.kind === 'press') {
      t.mode = b.mode === 'double' ? 'double' : 'single'; t.kg = Math.min(100, Math.max(0, Number(b.kg) || 0));
      if (!t.kg) return res.status(400).json({ error: 'Scrivi il peso della kettlebell' });
      if (t.mode === 'single') { t.repsR = n(b.repsR); t.repsL = n(b.repsL); t.reps = Math.min(t.repsR, t.repsL); } else t.reps = n(b.reps);
      t.stoppedByChoice = !!b.stoppedByChoice; t.source = 'manual';
    } else if (b.kind === 'pull' && b.na) { t.na = true; t.attempts = []; } // senza sbarra: non applicabile, NON zero trazioni
    else {
      t.grip = b.kind === 'pull' ? (['prona', 'supina', 'neutra'].includes(b.grip) ? b.grip : 'prona') : undefined;
      t.attempts = (Array.isArray(b.attempts) ? b.attempts : []).slice(0, 4).map((a) => cleanAttempt(a || {}, b.kind));
      if (!t.attempts.length) return res.status(400).json({ error: 'Scrivi almeno un risultato' });
    }
    const old = rb.tests.find((x) => x.id === id);
    if (old) { t.edits = [...(old.edits || []), { at: new Date().toISOString(), before: { ...old, edits: undefined } }]; Object.assign(old, t); }
    else rb.tests.push(t);
    save(); res.json(state(u));
  });
  me.post('/rebuild/extras', guard, (req, res) => {
    const u = req.user, rb = RB(u), b = req.body || {}, id = String(b.id || '');
    if (!/^[\w-]{8,40}$/.test(id) || !['conditioning', 'mobility', 'run'].includes(b.kind)) return res.status(400).json({ error: 'Dati non validi' });
    if (!rb.extras.some((x) => x.id === id)) rb.extras.push({ id, kind: b.kind, cycleId: active(u)?.id || '', date: romeDate(), minutes: Math.min(300, Math.max(0, Number(b.minutes) || 0)) || '', ref: String(b.ref || '').slice(0, 80), note: String(b.note || '').slice(0, 300) });
    save(); res.json(state(u));
  });

  // ---- pannello -----------------------------------------------------------------------------------------
  function missing() {
    const lib = exLib(), V = R().videos, slots = videoSlots();
    return { videos: slots.filter((s) => !V[s.key]?.url && !(s.fallback || []).some((k) => V[k]?.url)).map((s) => s.key),
      demos: DEMO_KEYS.filter((k) => !demoOf(k, lib)) };
  }
  function videoSlots() {
    const out = [{ key: 'intro', label: 'Introduzione a REBUILD' }, { key: 'test', label: 'Test iniziali' }, { key: 'common:warm', label: 'Riscaldamento (comune)' }, { key: 'warm:live', label: 'Riscaldamento guidato in tempo reale (si segue nel player)' }, { key: 'common:cool', label: 'Defaticamento (comune)' },
      { key: 'w:A', label: 'Workout A (comune)', optional: true }, { key: 'w:B', label: 'Workout B (comune)', optional: true }];
    for (const p of R().phases) {
      out.push({ key: `phase:${p.id}`, label: `${p.title} · introduzione`, draft: p.status !== 'published' });
      for (const b of p.blocks) {
        if (b.empty) continue;
        out.push({ key: `block:${b.id}`, label: `${p.title} · ${b.title} · introduzione`, draft: p.status !== 'published' });
        for (const wk of ['A', 'B']) {
          out.push({ key: `${b.id}:${wk}`, label: `${p.title} · ${b.title} · spiegazione Workout ${wk}`, fallback: [`w:${wk}`], draft: p.status !== 'published' });
          if (b.scheme?.type === 'variants') for (const v of [...new Set(b.scheme.byWeek)]) out.push({ key: `${b.id}:${wk}:main:${v}`, label: `${p.title} · ${b.title} · Workout ${wk} · principale · ${VAR_LAB[v].toLowerCase()}`, fallback: [`${b.id}:${wk}:main`, `${b.id}:main`], draft: p.status !== 'published' });
          for (const sec of ['main', 'comp', 'fin']) out.push({ key: `${b.id}:${wk}:${sec}`, label: `${p.title} · ${b.title} · Workout ${wk} · ${{ main: 'principale', comp: 'complementare', fin: 'finisher' }[sec]}`, fallback: [`${b.id}:${sec}`], draft: p.status !== 'published' });
        }
      }
    }
    return out;
  }
  admin.get('/rebuild', (req, res) => {
    const r = R(), db = getDb(), lib = exLib();
    const users = db.users.filter((u) => u.rebuild?.cycles?.length).map((u) => { const c = active(u) || u.rebuild.cycles.at(-1); return { name: u.name, cycle: c.n, status: c.status, next: nextKey(c), nextN: (() => { const k = nextKey(c); return k ? sequence().findIndex((x) => x.key === k) + 1 : 0; })(), done: u.rebuild.runs.filter((x) => x.cycleId === c.id && ['done', 'reduced'].includes(x.status)).length }; });
    res.json({ ...r, archive: undefined, ex: EX ? Object.fromEntries(Object.entries(EX).map(([k, e]) => [k, { name: e.name, v: e.v ? Object.fromEntries(Object.entries(e.v).map(([vk, v]) => [vk, v.name])) : null, byMode: e.byMode || null }])) : {},
      demoKeys: DEMO_KEYS, demoNames: Object.fromEntries(DEMO_KEYS.map((k) => [k, (() => { const d = r.demos[k]; return d ? (lib.get(d)?.name || d) : ''; })()])),
      slots: videoSlots(), missing: missing(), total: sequence().length, users, today: romeDate() });
  });
  // salvataggio dal pannello: un blocco cambiato prende una versione nuova (le sedute già fatte tengono la loro copia)
  admin.put('/rebuild', (req, res) => {
    const r = R(), b = req.body || {};
    if (/^\d{4}-\d{2}-\d{2}$/.test(b.publishAt)) r.publishAt = b.publishAt;
    if (b.videos && typeof b.videos === 'object') {
      const V = {}; for (const [k, v] of Object.entries(b.videos)) if (/^[\w:.-]{1,60}$/.test(k) && v && String(v.url || '').trim()) V[k] = { url: String(v.url).trim().slice(0, 500), poster: String(v.poster || '').slice(0, 500), title: String(v.title || '').slice(0, 120), desc: String(v.desc || '').slice(0, 2000), subs: String(v.subs || '').slice(0, 500) };
      r.videos = V;
    }
    if (b.demos && typeof b.demos === 'object') { const Dm = {}; for (const k of DEMO_KEYS) if (b.demos[k]) Dm[k] = String(b.demos[k]).slice(0, 500); r.demos = Dm; }
    if (b.extras && typeof b.extras === 'object') for (const k of ['mobility', 'conditioning']) if (b.extras[k]) r.extras[k] = { type: ['tutorials', 'program', ''].includes(b.extras[k].type) ? b.extras[k].type : '', ref: String(b.extras[k].ref || '').slice(0, 120) };
    if (Array.isArray(b.phases)) {
      const errs = [];
      const phases = b.phases.slice(0, 20).map((p, i) => {
        const old = r.phases.find((x) => x.id === p.id);
        const ph = { id: /^[\w-]{1,20}$/.test(p.id) ? p.id : 'f' + newId().slice(0, 4), order: i + 1, title: String(p.title || `Fase ${i + 1}`).slice(0, 60), desc: String(p.desc || '').slice(0, 500), status: p.status === 'published' ? 'published' : 'draft',
          blocks: (Array.isArray(p.blocks) ? p.blocks : []).slice(0, 8).map((x) => {
            const ob = old?.blocks.find((y) => y.id === x.id), nb = { ...x, id: /^[\w-]{1,24}$/.test(x.id) ? x.id : `${p.id}b${newId().slice(0, 4)}`, weeks: Math.min(12, Math.max(1, Number(x.weeks) || 6)), status: x.status === 'published' ? 'published' : 'draft' };
            delete nb.v;
            if (!nb.empty && (!nb.scheme || !nb.w?.A || !nb.w?.B)) nb.empty = true;
            if (nb.scheme?.type === 'reps' && nb.scheme.bySlot?.length !== 3) errs.push(`${p.title || "Fase"} · ${nb.title}: servono 3 numeri di ripetizioni`);
            if (nb.scheme?.type === 'ladder' && nb.scheme.tops?.length !== nb.weeks) errs.push(`${p.title || "Fase"} · ${nb.title}: serve un gradino massimo per ogni settimana`);
            if (nb.scheme?.type === 'variants' && (nb.scheme.byWeek?.length !== nb.weeks || nb.scheme.byWeek.some((v) => !VARS.includes(v) || !nb.w.A.main.seq?.[v] || !nb.w.B.main.seq?.[v]))) errs.push(`${p.title || "Fase"} · ${nb.title}: serve una variante (con la sua sequenza) per ogni settimana`);
            const same = ob && JSON.stringify({ ...ob, v: undefined }) === JSON.stringify({ ...nb, v: undefined });
            nb.v = same ? ob.v : (ob?.v || 0) + 1;
            if (ob && !same) r.archive[`${ob.id}@${ob.v}`] = ob; // la versione vecchia resta in archivio
            return nb;
          }) };
        if (ph.status === 'published' && (!ph.blocks.length || ph.blocks.some((x) => x.empty || x.status !== 'published'))) errs.push(`${ph.title}: si pubblica solo quando tutti i blocchi hanno gli allenamenti e sono pubblicati`);
        return ph;
      });
      if (errs.length) return res.status(400).json({ error: errs.join(' · ') });
      r.phases = phases;
    }
    save(); res.json({ ok: true });
  });

  // passare a un altro programma mette REBUILD in pausa (posizione e dati restano)
  return {
    onProgramChange(u, pid) { const cy = u.rebuild && active(u); if (cy && cy.status === 'active' && pid && pid !== 'rebuild') { cy.status = 'paused'; ev(cy, 'pause', { at: cy.pos, to: pid }); } },
    _test: { sequence, resolve, cleanEq, R },
  };
};
