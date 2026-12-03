// Funnel della prova gratuita (7 giorni): un contatto al giorno al massimo, testo diverso in base a quanto si allena.
// Giorno 0 = giorno in cui attiva la prova (quel giorno parte solo il benvenuto del coach in chat, con il video).
// Ogni passo parte una volta sola, nel suo giorno o al massimo il giorno dopo (se quel giorno c'era già stato un altro contatto).
// Si ferma appena si abbona. I testi si possono cambiare dal pannello (settings.funnelTexts[passo][variante]).
//   variante: zero = nessun allenamento · some = 1-2 · active = 3 o più
//   segnaposto: {nome} · {piani} (piani con prezzi e link) · {recensioni} (frasi vere della landing) · [Testo del bottone] in una riga da sola

const STEPS = [
  { key: 'f1', day: 1, ch: 'email', name: 'Primo allenamento' },
  { key: 'f2', day: 2, ch: 'push', name: 'Spinta (solo chi non si è ancora allenato)', only: 'zero' },
  { key: 'f3', day: 3, ch: 'chat', name: 'Come sta andando? (chat)' },
  { key: 'f4', day: 4, ch: 'email', name: 'Non te serve una palestra' },
  { key: 'f5', day: 5, ch: 'email', name: 'Domani finisce la prova', exact: true }, // legati al giorno: mai in ritardo
  { key: 'f6', day: 6, ch: 'email', name: 'Ultimo giorno: continuiamo?', exact: true },
  { key: 'f8', day: 8, ch: 'email', name: 'Feedback (chi non si è abbonato)', after: true },
  { key: 'f13', day: 13, ch: 'email', name: 'Riattivazione (chi non si è abbonato)', after: true },
];
const REASONS = { price: 'Prezzo troppo alto', time: 'Non ho avuto tempo di provare', program: 'Non ho trovato il programma adatto', tech: 'Problemi tecnici', alone: 'Preferisco allenarmi da solo', other: 'Altro' };

const DEFAULTS = {
  f1: {
    zero: { subject: '{nome}, il primo allenamento te sta aspettando 💪', body: `Bella {nome}! Benvenuto nell'UN METHOD 🔥

Per 7 giorni hai accesso agli allenamenti della mia app: kettlebell, calisthenics, TRX e mobilità, con video, timer e la voce che ti guida.

Vedo che ancora non sei partito. Non aspettare lunedì o il momento perfetto: ti bastano 20 minuti e una kettlebell (o pure niente) per fare qualcosa di concreto.

Apri l'app: nella pagina Oggi trovi già il tuo allenamento pronto. Premi play e il resto lo fa la voce.

[Fai il tuo primo workout]

Daje, let's go!
Alessio` },
    some: { subject: 'Daje {nome}, il primo è andato! 🔥', body: `Bella {nome}! Il primo allenamento è fatto, grande!

Mo viene la parte più importante: essere costante.
Non devi distruggerti ogni giorno, devi costruire un percorso che riesci a mantenere nel tempo. 3 allenamenti a settimana fatti bene valgono più di 6 fatti a caso.

Nella pagina Oggi trovi già il prossimo.

[Continua il programma]

Daje!
Alessio` },
  },
  f2: {
    zero: { subject: '20 minuti e sei dentro 💪', body: '{nome}, oggi è il giorno buono: apri l\'app, premi play e ti guido io. Uno solo, daje!' },
  },
  f3: {
    zero: { subject: '', body: `Bella {nome}! Come va?

Vedo che ancora non hai fatto il primo allenamento: c'è qualcosa che ti blocca? Il tempo, l'attrezzatura, non sai da dove partire?

Scrivimi qui in due righe che attrezzatura hai e quanto tempo hai, e ti dico io con quale allenamento partire. Rispondo io, non è un bot 🙂` },
    some: { subject: '', body: `Bella {nome}! Come te stai a trovà con gli allenamenti?

Se hai dubbi sugli esercizi, sui carichi o su quale percorso seguire, scrivimi pure qui: rispondo io.

Voglio che questi 7 giorni te servano veramente, non che scarichi l'ennesima app e poi te la dimentichi sul telefono 💪` },
    active: { subject: '', body: `{nome}, sto vedendo che ti stai allenando con costanza: grande! 🔥

Come ti trovi con i carichi? Se un esercizio è troppo facile o troppo duro, nel player hai il tasto "più facile / più difficile". Per qualsiasi dubbio scrivimi qui, rispondo io.` },
  },
  f4: {
    zero: { subject: 'Non te serve una palestra 🏠', body: `Bella {nome}!

Ancora pensi che per costruire un fisico atletico te servano 500 macchinari?
Molti dei miei allievi si allenano a casa, 20-40 minuti, tre o quattro volte a settimana. La differenza la fanno la costanza e una programmazione fatta bene.

Ecco cosa mi scrivono:
{recensioni}

Ti restano ancora 3 giorni di prova: fai almeno un allenamento, così ti rendi conto da solo.

[Fai il tuo primo workout]

Daje!
Alessio` },
    some: { subject: 'Non te serve una palestra 🏠', body: `Bella {nome}!

Molti dei miei allievi si allenano a casa, 20-40 minuti, tre o quattro volte a settimana. Niente di complicato: costanza, una programmazione fatta bene e un pochino di progressione ogni settimana.

Ecco cosa mi scrivono:
{recensioni}

Continua così!

[Continua ad allenarti]

Daje!
Alessio` },
  },
  f5: {
    zero: { subject: '{nome}, domani finisce la tua prova', body: `Bella {nome}!

Domani finiscono i tuoi 7 giorni di prova e non sei ancora riuscito a provare un allenamento. Peccato, perché è lì che si capisce il metodo.

Hai ancora oggi e domani: 20 minuti, uno solo. Apri l'app, pagina Oggi, play.

[Fai il tuo primo workout]

Se c'è qualcosa che ti ha bloccato, rispondi a questa email: la leggo io.
Alessio` },
    some: { subject: 'Non sono semplici circuiti', body: `Bella {nome}! Ormai hai provato un po' il mio metodo.

L'obiettivo dell'UN METHOD non è solo farti sudare: è farti migliorare forza, resistenza, mobilità e condizionamento, per costruire un fisico atletico e funzionale.

Dentro l'app trovi programmi strutturati per livello, il programma del mese con allenamenti nuovi ogni settimana, i tutorial e la community.
Non devi perdere tempo a cercare workout a caso su Instagram o YouTube: apri l'app, segui il programma, al resto ce penso io.

Te ricordo che domani finisce la tua prova.

[Scopri i programmi]

Daje!
Alessio` },
  },
  f6: {
    zero: { subject: 'Oggi finisce la tua prova', body: `Bella {nome}! Oggi è l'ultimo giorno della tua prova gratuita.

So che non sei riuscito a provarla come volevi. Se vuoi comunque allenarti con me, questi sono i piani:

{piani}

Nessun addebito automatico: la prova finisce da sola, paghi solo se scegli tu un piano.
Se hai dubbi, rispondi a questa email.

Daje!
Alessio` },
    some: { subject: 'Continuiamo insieme? 💪', body: `Bella {nome}! Oggi finisce la tua prova gratuita.

Spero che in questi giorni hai capito che non te servono ore in palestra per allenarti bene: con il tuo corpo, una o due kettlebell e una programmazione fatta come se deve, puoi costruire un percorso serio.

Se vuoi continuare con me, scegli il tuo piano:

{piani}

Il mensile si rinnova ogni mese e lo disdici quando vuoi. Nessun addebito automatico per la fine della prova: paghi solo se scegli tu un piano.

Mo sta a te. Daje, let's go!
Alessio` },
  },
  f8: {
    zero: { subject: 'Me dai un feedback? 🙏', body: `Bella {nome}!

Te scrivo perché volevo sapere com'è andata la prova dell'app. Cosa t'ha frenato dal continuare?
Basta un tocco qui sotto, ci metti 2 secondi:

{motivi}

Oppure rispondi a questa email, anche con una riga: la leggo io e mi serve davvero per migliorare l'app.

Grazie, daje!
Alessio` },
  },
  f13: {
    zero: { subject: 'Se vuoi ripartire, sono qua 💪', body: `Bella {nome}! Come sta andando l'allenamento?

Se stai ancora cercando un metodo per allenarti a casa senza perdere ore in palestra, l'UN METHOD è sempre qua: programmi per livello, il programma del mese nuovo e i tutorial.

{piani}

Se vuoi ripartire, sai dove trovarmi. Daje!
Alessio` },
  },
};

const segmentOf = (workouts) => (workouts >= 3 ? 'active' : workouts >= 1 ? 'some' : 'zero');
// testo del passo: quello scritto nel pannello, altrimenti il predefinito; se manca la variante si scende (active → some → zero)
function textFor(key, seg, settings = {}) {
  const pick = (src) => src?.[key] && (src[key][seg] || (seg === 'active' && src[key].some) || src[key].zero);
  return pick(settings.funnelTexts) || pick(DEFAULTS);
}
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00Z') - Date.parse(a + 'T12:00Z')) / 864e5);
// il passo da fare oggi per questo utente (o null). info = { today, workouts, converted }
function dueStep(u, info, settings = {}) {
  if (!u.trialStart || info.converted) return null;
  const day = daysBetween(u.trialStart, info.today), sent = u.funnel?.sent || {};
  const off = settings.funnelOff || {};
  const seg = segmentOf(info.workouts);
  const ok = (s) => !sent[s.key] && !off[s.key] && !(s.only && s.only !== seg);
  // prima il passo di oggi; se oggi non ce n'è, quello di ieri saltato (es. ieri aveva già ricevuto altro)
  const s = STEPS.find((x) => x.day === day && ok(x)) || STEPS.find((x) => x.day === day - 1 && !x.exact && ok(x));
  return s ? { ...s, seg, dayNow: day } : null;
}
// finché il funnel è in corso (fino al giorno 14) le "Ci manchi" non partono
const inFunnel = (u, today) => !!u.trialStart && daysBetween(u.trialStart, today) <= 14;

module.exports = { STEPS, REASONS, DEFAULTS, segmentOf, textFor, dueStep, inFunnel, daysBetween };
