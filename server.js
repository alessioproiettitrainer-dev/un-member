// Server dell'app: account membri, programmi, bacheca (tips e challenge), progressi privati, API admin.
const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { fetchLowTicketClients, fetchSalesClientsRaw } = require('./kalos');
const inbox = require('./inbox');
const mails = require('./mails');
const followups = require('./followups');
const funnel = require('./funnel');
const mailer = require('./mailer');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || 'cambiami';
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');
const UPLOADS = path.join(DATA_DIR, 'uploads'); // dentro data/: su un server basta salvare una cartella
const PRIVATE = path.join(DATA_DIR, 'private'); // foto progressi: mai servite in pubblico

fs.mkdirSync(UPLOADS, { recursive: true });
fs.mkdirSync(PRIVATE, { recursive: true });

// ---- storage: un file JSON, scritto in modo atomico ------------------------
const EMPTY = {
  settings: { appName: 'UN-MEMBER', logo: '', tagline: 'Allenati ovunque.', shopUrl: '', supportEmail: '', trialEnabled: false, trialDays: 7, dripWeeks: true, trainIntro: true, welcomeTitle: 'Guarda il video di benvenuto', welcomeVideo: '', welcomeUrl: '', shopLabel: '',
    plans: [
      { title: 'Solo allenamenti', price: '30 €', period: 'al mese', note: '', url: '', best: false },
      { title: 'Allenamenti + alimentazione', price: '56 €', period: 'al mese', note: 'Con il piano alimentare del nutrizionista', url: '', best: true },
      { title: 'Solo allenamenti · annuale', price: '', period: "all'anno", note: '', url: '', best: false },
      { title: 'Allenamenti + alimentazione · annuale', price: '', period: "all'anno", note: 'Con il piano alimentare del nutrizionista', url: '', best: false },
    ], extraAppUrl: '', extraAppLabel: '',
    // messaggi automatici di Alessio nella chat privata dell'app ({nome} = nome del membro)
    coachMsgs: true,
    coachMsg0: "Ciao {nome}! Sono Alessio 👋 Benvenuto in UN-MEMBER, sono contento di averti qui.\n\nTi ho preparato un video di un minuto su come funziona l'app: guardalo prima di iniziare, ti semplifica la vita.\n\nQuesta chat è diretta con me, non è un bot: se hai domande su allenamenti, esercizi o sull'app scrivimi pure, ti rispondo io.\n\nEntra anche nella Community (in basso nel menu): lì puoi confrontarti con gli altri membri, condividere i tuoi allenamenti e farti motivare 🔥\n\nBuon primo allenamento! 💪",
    coachMsg3: "Ehi {nome}, come stanno andando i primi allenamenti? 🙂\n\nSe qualche esercizio non ti è chiaro, se il programma è troppo facile o troppo difficile, o se qualcosa nell'app non funziona, scrivimi qui: lo sistemiamo insieme.",
    coachMsg6: "{nome}, la tua settimana di prova sta per finire. Com'è andata?\n\nSe vuoi continuare trovi i piani in Profilo. E se ti va di fare due chiacchiere sui tuoi obiettivi, puoi prenotare una consulenza gratuita con me dal link che trovi lì.\n\nQualunque cosa, scrivimi qui 💪",
    trialEndText: 'La tua settimana di prova è finita. Scegli il tuo piano qui sotto: entro 24 ore dal pagamento attiviamo il tuo accesso con la stessa email. Progressi e storico restano salvati.', communityRules: 'Rispetto per tutti. Niente spam, pubblicità o contenuti offensivi. Chi non rispetta le regole viene escluso dalla community.' },
  exercises: [], programs: [], tips: [], challenges: [], tutorials: [], users: [], sessions: {}, staff: [], staffSessions: {}, pendingGrants: {}, trialEmails: [],
  messages: [], reports: [],
};
function load() {
  const d = fs.existsSync(DATA_FILE) ? JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) : {};
  return { ...structuredClone(EMPTY), ...d, settings: { ...EMPTY.settings, ...(d.settings || {}) } };
}
let db = load();
// giorni di attività per chi c'era già prima del monitoraggio: i giorni in cui si è allenato
for (const u of db.users) if (!u.activeDays && u.history?.length) u.activeDays = [...new Set(u.history.map((h) => String(h.date).slice(0, 10)))].sort().slice(-120);
function save() {
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}
const newId = () => crypto.randomBytes(6).toString('hex');
const today = () => new Date().toISOString().slice(0, 10);
const addMonths = (iso, m) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + m); return d.toISOString().slice(0, 10); };
const hasAccess = (u) => !!u.accessUntil && u.accessUntil >= today();
// ---- settimana di prova gratuita -------------------------------------------------
// Una sola volta per email: "mario.rossi+1@gmail.com" e "mariorossi@gmail.com" contano come la stessa persona.
function trialKey(email) {
  let [user = '', domain = ''] = String(email).toLowerCase().trim().split('@');
  user = user.split('+')[0];
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') user = user.replace(/\./g, '');
  return `${user}@${domain}`;
}
// clienti del coaching online (attivati da Alessio con un link personale): app senza abbonamento né prova, niente community
const isClient = (u) => !!u?.coaching?.on;
const inTrial = (u) => !hasAccess(u) && !isClient(u) && !!u.trialUntil && u.trialUntil >= today();
const canUse = (u) => hasAccess(u) || isClient(u) || inTrial(u);
const CHECK_DAYS = 14;
const checkDue = (u) => { if (!isClient(u)) return false; const last = (u.checks || []).at(-1)?.date || u.coaching.since || today(); return Math.round((Date.parse(today()) - Date.parse(last)) / 864e5) >= CHECK_DAYS; };
const trialAvailable = (u) => !!db.settings.trialEnabled && !hasAccess(u) && !u.trialUntil && !db.trialEmails.includes(trialKey(u.email));
// In prova si vede una sola settimana: la settimana 1 dei programmi base, la settimana in corso dei cicli.
// Fasi: un programma può essere diviso in fasi (es. p.stages = [4, 4, 4] = tre fasi da 4 settimane).
// Allora il campo "week" degli allenamenti è il numero della fase e gli stessi allenamenti si ripetono per tutta la fase.
const stagesOf = (p) => (Array.isArray(p.stages) ? p.stages.map(Number).filter((n) => n > 0) : []);
function stageOf(p, week) {
  const st = stagesOf(p); if (!st.length) return week;
  let end = 0;
  for (let i = 0; i < st.length; i++) { end += st[i]; if (week <= end) return i + 1; }
  return st.length;
}
const stageStart = (p, k) => (stagesOf(p).length ? 1 + stagesOf(p).slice(0, k - 1).reduce((a, b) => a + b, 0) : k);
function trialWeek(p) {
  if (p.kind !== 'cycle' || !p.startDate) return 1;
  // settimana in corso del ciclo, ma mai oltre l'ultima che ha allenamenti (se il ciclo è stato allungato, in prova si vede l'ultima)
  const cur = Math.max(1, Math.floor((Date.now() - new Date(p.startDate).getTime()) / (7 * 864e5)) + 1);
  const last = stagesOf(p).length ? stagesOf(p).reduce((a, b) => a + b, 0) : Math.max(1, ...(p.workouts || []).map((w) => Number(w.week) || 1));
  return Math.min(cur, last);
}
// L'accesso si somma: se è ancora attivo, i mesi partono dalla scadenza attuale.
// chi era in prova e riceve il primo abbonamento = convertito (per il contatore "prove → abbonati")
// Meta Conversions API: solo per chi ha accettato i cookie pubblicitari sulla landing (u.adConsent), solo email cifrata (sha256)
// e dati tecnici della richiesta. Mai dati del corpo, foto, salute o allenamenti. Serve META_CAPI_TOKEN su Render + pixel nel pannello.
function capi(ev, u, extra = {}) {
  const pixel = db.settings.metaPixelId, token = process.env.META_CAPI_TOKEN;
  if (!pixel || !token || !u?.adConsent) return;
  const c = u.adConsent, sha = (x) => crypto.createHash('sha256').update(String(x || '').trim().toLowerCase()).digest('hex');
  const user_data = { em: [sha(u.email)], external_id: [sha(u.id)], ...(c.ip ? { client_ip_address: c.ip } : {}), ...(c.ua ? { client_user_agent: c.ua } : {}), ...(c.fbp ? { fbp: c.fbp } : {}), ...(c.fbc ? { fbc: c.fbc } : {}) };
  const data = [{ event_name: ev, event_time: Math.floor(Date.now() / 1000), event_id: extra.id || `${ev}-${u.id}`, action_source: 'website', event_source_url: (process.env.APP_URL || PUBLIC_URL) + '/', user_data, ...(extra.value ? { custom_data: { currency: 'EUR', value: extra.value } } : {}) }];
  fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(pixel)}/events?access_token=${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data }) }).catch(() => {});
}
// valore dell'acquisto dal piano Kalos (30 €/mese, 250 €/anno…), se c'è
const planValue = (u) => { const c = db.kalos?.clients?.[u.email] || Object.entries(db.kalosLinks || {}).map(([em, id]) => id === u.id && db.kalos?.clients?.[em]).find(Boolean); const n = parseFloat(String(c?.plan || '').replace(',', '.')); return n > 0 ? n : 0; };
const markConversion = (u) => { if (u.trialStart && !(u.accessLog || []).length && !u.convertedFromTrial) { u.convertedFromTrial = today(); setTimeout(() => capi('Purchase', u, { value: planValue(u) || undefined, id: `Purchase-${u.id}` }), 5000); } };
function grant(u, months, by) {
  markConversion(u);
  const from = hasAccess(u) ? u.accessUntil : today();
  u.accessUntil = addMonths(from, months);
  (u.accessLog ||= []).push({ date: new Date().toISOString(), months, by, until: u.accessUntil });
}
// accesso fino a una data precisa (sincronizzazione col gestionale): non accorcia mai un accesso più lungo
function grantUntil(u, until, by) {
  if (!until || (u.accessUntil && u.accessUntil >= until)) return false;
  markConversion(u);
  u.accessUntil = until;
  (u.accessLog ||= []).push({ date: new Date().toISOString(), months: 0, by, until });
  return true;
}
const DEFAULT_NUTRITION = { kcal: '', p: 30, c: 40, f: 30, by: 'user', note: '' };
// ---- abbonamenti all'app pagati con Stripe (Payment Link con rinnovo automatico) ------------------------------------------
// L'app apre il link con client_reference_id = id del membro e la sua email. Il webhook (shop.js, stessa firma) collega il
// cliente Stripe al membro; a ogni fattura pagata (prima e rinnovi) l'accesso va fino alla fine del periodo pagato + 1 giorno.
// Se la fattura arriva prima del checkout si tiene da parte (db.stripeWait) e si applica quando arriva il collegamento.
const isStripeLink = (url) => /^https:\/\/(buy\.stripe\.com|checkout\.stripe\.com)\//.test(String(url || ''));
const planUrl = (url, u) => (u && isStripeLink(url) ? `${url}${url.includes('?') ? '&' : '?'}client_reference_id=${encodeURIComponent(u.id)}&prefilled_email=${encodeURIComponent(u.email)}&locale=it` : url);
// chi si abbona con Stripe mentre ha ancora giorni (Kalos, prova, offerte) non li perde: si aggiungono in fondo a ogni periodo pagato
const leftDays = (u) => (u.accessUntil && u.accessUntil > today() ? Math.round((Date.parse(u.accessUntil) - Date.parse(today())) / 864e5) : 0);
const plusExtra = (u, until) => (until && u.stripe?.extra ? new Date(Date.parse(until) + u.stripe.extra * 864e5).toISOString().slice(0, 10) : until);
// prima fattura: quanto ha pagato e per quanti giorni (serve a "Invita e vinci" per capire il piano)
const paidOf = (o) => ({ amount: (Number(o.amount_paid) || 0) / 100, days: Math.round(Math.max(0, ...(o.lines?.data || []).map((l) => (Number(l.period?.end) || 0) - (Number(l.period?.start) || 0))) / 86400) });
let REF = null; // referral.js
const dayOf = (unix) => new Date(Number(unix) * 1000 + 864e5).toISOString().slice(0, 10); // fine del periodo + 1 giorno di margine
const stripeMail = (subject, body) => mailer.send({ to: process.env.GMAIL_USER, subject, body }).catch(() => {});
// Coaching e lezioni online: link Stripe a parte (non danno accesso all'app). Le 3 rate del coaching annuale sono un
// abbonamento mensile che il server ferma dopo la 3ª rata pagata (STRIPE_API_KEY = chiave limitata, solo abbonamenti).
const COACH_LINKS = { plink_1Usi4u83LdkYYvOK5IDMVmnZ: 'UN-COACHING 3 mesi (400 €)', plink_1Usi6983LdkYYvOKdZDqcuzm: 'UN-COACHING 6 mesi (700 €)', plink_1Usi6i83LdkYYvOKM3uI4wCe: 'UN-COACHING 12 mesi (1.000 €)',
  plink_1Usi7H83LdkYYvOKn5OY0wX6: 'UN-COACHING 12 mesi in 3 rate (3 × 333,33 €)', plink_1Usi8o83LdkYYvOKp7kW00vP: 'Personal online · 1 lezione (80 €)', plink_1Usi9N83LdkYYvOK16P5OeW2: 'Personal online · 1 lezione clienti coaching (50 €)',
  plink_1Usi9w83LdkYYvOKIzWhJEYD: 'Personal online · 10 lezioni (600 €, entro 3 mesi)', plink_1UsiAV83LdkYYvOK6U6AQEgS: 'Personal online · 10 lezioni clienti coaching (400 €, per tutto il percorso)' };
const RATE_LINKS = { plink_1Usi7H83LdkYYvOKn5OY0wX6: 3 };
async function stripeStop(sub) { // ferma il rinnovo a fine periodo (dopo l'ultima rata)
  const key = process.env.STRIPE_API_KEY; if (!key) return false;
  try { const r = await fetch(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(sub)}`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/x-www-form-urlencoded' }, body: 'cancel_at_period_end=true' }); return r.ok; } catch { return false; }
}
// ultima rata pagata: ferma l'abbonamento. Segna "stopped" solo se Stripe conferma; se no riprova ogni ora (email solo al primo errore)
async function stopRate(sub, it) {
  if (it.stopped || it.stopping) return;
  it.stopping = true; const ok = await stripeStop(sub); delete it.stopping;
  if (ok) { it.stopped = today(); stripeMail(`✅ Rate finite: ${it.name || it.email}`, `${it.name} (${it.email}) ha pagato l'ultima rata di ${it.what}: i pagamenti sono fermati, non gli verrà preso altro.`); }
  else if (!it.stopFail) { it.stopFail = today(); stripeMail(`⚠️ Ferma tu le rate: ${it.name || it.email}`, `${it.name} (${it.email}) ha pagato l'ultima rata di ${it.what}, ma non sono riuscito a fermare l'abbonamento. Riprovo ogni ora; per sicurezza vai su Stripe → Clienti → ${it.email} → abbonamento → Annulla (a fine periodo).`); }
  save();
}
setInterval(() => { for (const [sub, it] of Object.entries(db.stripeInst || {})) if (it.inv.length >= it.max && !it.stopped) { delete it.stopping; stopRate(sub, it); } }, Number(process.env.RATE_RETRY_MS) || 36e5).unref();
function stripeCoach(ev, o, em) {
  const who = () => `${o.customer_details?.name || ''} ${em || ''}${o.customer_details?.phone ? ' · tel. ' + o.customer_details.phone : ''}`.trim();
  if (ev.type === 'checkout.session.completed' && COACH_LINKS[o.payment_link]) {
    if (o.mode === 'subscription' && RATE_LINKS[o.payment_link]) {
      const I = (db.stripeInst ||= {}), it = (I[o.subscription] ||= { inv: [] }); Object.assign(it, { max: RATE_LINKS[o.payment_link], what: COACH_LINKS[o.payment_link], email: em, name: o.customer_details?.name || '', since: today() });
      const w = db.stripeWait?.[o.customer]; if (w) { if (!it.inv.includes(w.inv || 'prima')) it.inv.push(w.inv || 'prima'); delete db.stripeWait[o.customer]; } // la 1ª rata era arrivata prima del checkout: va contata, ma non è un abbonamento all'app
      stripeMail(`💶 Coaching pagato (rate): ${o.customer_details?.name || em}`, `${who()} ha pagato la 1ª rata di ${COACH_LINKS[o.payment_link]}. Le altre si pagano da sole ogni mese, dopo la ${it.max}ª il server ferma i pagamenti.`);
      save(); return true;
    }
    if (o.payment_status === 'paid') stripeMail(`💶 Pagamento: ${COACH_LINKS[o.payment_link]}`, `${who()} ha pagato ${COACH_LINKS[o.payment_link]} (${((o.amount_total || 0) / 100).toFixed(2).replace('.', ',')} €). Scrivigli entro 24 ore: è il messaggio che vede dopo il pagamento.`);
    return true;
  }
  const it = o.subscription && db.stripeInst?.[o.subscription];
  if (ev.type === 'invoice.paid' && o.subscription && it) {
    if (!it.inv.includes(o.id)) it.inv.push(o.id);
    save(); if (it.inv.length >= it.max && !it.stopped) stopRate(o.subscription, it);
    return true;
  }
  if (it && ev.type === 'invoice.payment_failed') { stripeMail(`⚠️ Rata non pagata: ${it.name || it.email}`, `La rata di ${it.what} di ${it.name} (${it.email}) non è passata. Stripe riprova da solo nei prossimi giorni.`); return true; }
  if (it && ev.type.startsWith('customer.subscription.')) { if (ev.type.endsWith('deleted') && it.inv.length < it.max) stripeMail(`⚠️ Rate interrotte: ${it.name || it.email}`, `L'abbonamento a rate di ${it.name} (${it.email}) è chiuso dopo ${it.inv.length} rate su ${it.max}.`); return true; }
  return false;
}
function stripeSub(ev) {
  const o = ev.data?.object || {};
  // dalle API Stripe 2025-03-31 (basil) in poi l'abbonamento della fattura sta in parent.subscription_details
  if (String(ev.type).startsWith('invoice.') && !o.subscription) { const s = o.parent?.subscription_details?.subscription; if (s) o.subscription = typeof s === 'string' ? s : s.id; }
  const em = String(o.customer_details?.email || o.customer_email || '').toLowerCase();
  if (stripeCoach(ev, o, em)) return true;
  const byCustomer = () => o.customer && db.users.find((u) => u.stripe?.customer === o.customer);
  if (ev.type === 'checkout.session.completed' && o.mode === 'subscription') {
    const u = db.users.find((x) => x.id === o.client_reference_id) || byCustomer() || (em && db.users.find((x) => x.email === em));
    if (!u) {
      (db.stripeWait ||= {})['email:' + em] = { customer: o.customer, sub: o.subscription, at: today() };
      stripeMail('⚠️ Abbonamento Stripe senza account', `${em || '?'} si è abbonato con Stripe ma non ha un account nell'app con questa email. Quando si iscrive con la stessa email l'accesso parte da solo; se usa un'altra email attivalo a mano dal pannello.`);
      save(); return true;
    }
    u.stripe = { ...(u.stripe || {}), customer: o.customer, sub: o.subscription, link: o.payment_link || '', status: 'active', since: u.stripe?.since || today(), extra: u.stripe?.extra ?? leftDays(u) };
    const w = db.stripeWait?.[o.customer]; if (w) { grantUntil(u, plusExtra(u, w.until), 'Stripe'); REF?.paid(u, w.paid); delete db.stripeWait[o.customer]; }
    stripeMail(`💳 Nuovo abbonamento: ${u.name}`, `${u.name} (${u.email}) si è abbonato all'app con Stripe.`);
    save(); return true;
  }
  if (ev.type === 'invoice.paid' && o.subscription) {
    const end = Math.max(0, ...(o.lines?.data || []).map((l) => Number(l.period?.end) || 0)); if (!end) return true;
    const u = byCustomer();
    if (!u) { (db.stripeWait ||= {})[o.customer] = { until: dayOf(end), at: today(), inv: o.id, paid: paidOf(o) }; save(); return true; } // il checkout arriva dopo
    grantUntil(u, plusExtra(u, dayOf(end)), 'Stripe'); u.stripe.status = 'active'; u.stripe.lastPaid = today(); REF?.paid(u, paidOf(o)); save(); return true;
  }
  if (ev.type === 'invoice.payment_failed' && o.subscription) {
    const u = byCustomer(); if (u) { u.stripe.status = 'past_due'; save(); }
    stripeMail('⚠️ Rinnovo Stripe non riuscito', `Il rinnovo di ${u ? `${u.name} (${u.email})` : em || o.customer} non è andato a buon fine. Stripe riprova da solo nei prossimi giorni; l'accesso resta fino alla scadenza già pagata.`);
    return true;
  }
  if (ev.type === 'charge.refunded') { const u = byCustomer(); if (!u) return false; REF?.undo(u); return true; } // rimborso: i punti in attesa di chi l'ha invitato non valgono più
  if (ev.type === 'customer.subscription.updated' || ev.type === 'customer.subscription.deleted') {
    const u = byCustomer(); if (!u) return true;
    u.stripe.status = ev.type.endsWith('deleted') ? 'canceled' : o.cancel_at_period_end ? 'canceling' : ['active', 'trialing'].includes(o.status) ? 'active' : o.status || u.stripe.status; // trialing = mesi gratis di "Invita e vinci"
    if (ev.type.endsWith('deleted')) REF?.undo(u);
    if (ev.type.endsWith('deleted')) stripeMail(`Abbonamento chiuso: ${u.name}`, `L'abbonamento Stripe di ${u.name} (${u.email}) è chiuso. L'accesso resta fino al ${u.accessUntil || '-'}.`);
    save(); return true;
  }
  return false;
}

const app = express();
// risposte automatiche su Instagram (webhook prima di express.json: serve il corpo grezzo per la firma di Meta)
const ig = require('./igbot')(app, { getDb: () => db, save: () => save(), bump: (...a) => bump(...a), appUrl: process.env.APP_URL || process.env.PUBLIC_URL || 'https://app.un-member.com', adminKey: ADMIN_KEY });
// programmi singoli: webhook di Stripe col corpo grezzo (la firma si controlla su quello). Il gestore è in shop.js
let SHOP = null;
app.post('/api/shop/stripe', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => (SHOP ? SHOP.webhook(req, res) : res.status(503).end()));
app.use(express.json({ limit: '2mb' }));
// video e miniature chiesti dal vecchio indirizzo (app degli store, icone salvate prima del dominio): li mandiamo su
// app.un-member.com, dove Cloudflare ne tiene una copia → molto meno traffico pagato su Render (0,15 $/GB)
app.use(['/uploads', '/thumbs'], (req, res, next) => (/\.onrender\.com$/i.test(req.hostname) ? res.redirect(302, 'https://app.un-member.com' + req.originalUrl) : next()));
app.use('/uploads', express.static(UPLOADS, { maxAge: '7d' }));
// miniature delle liste: una foto piccola presa dal video (fatta la prima volta e poi tenuta), invece di caricare il video intero
const THUMBS = path.join(UPLOADS, 'thumbs');
const thumbQ = [];
let thumbBusy = 0;
function thumbNext() {
  if (thumbBusy >= 1 || !thumbQ.length) return;
  const { src, out, done } = thumbQ.shift();
  thumbBusy++;
  require('child_process').execFile(FFMPEG, ['-y', '-loglevel', 'error', '-ss', '0.5', '-i', src, '-frames:v', '1', '-vf', 'scale=200:-2', '-q:v', '5', out], { timeout: 30000 }, (err) => { thumbBusy--; done(!err && fs.existsSync(out)); thumbNext(); });
}
app.get('/thumbs/:name', (req, res) => {
  const m = /^([\w-]+)\.jpg$/.exec(req.params.name), src = m && path.join(UPLOADS, m[1] + '.mp4');
  if (!m || !fs.existsSync(src)) return res.status(404).end();
  const out = path.join(THUMBS, m[1] + '.jpg'), send = () => res.sendFile(out, { maxAge: '30d' });
  if (fs.existsSync(out)) return send();
  if (!FFMPEG) return res.status(404).end();
  fs.mkdirSync(THUMBS, { recursive: true });
  thumbQ.push({ src, out, done: (ok) => (ok ? send() : res.status(404).end()) });
  thumbNext();
});
// dominio: www.un-member.com e un-member.com aprono la landing; app.un-member.com (e il vecchio indirizzo onrender) l'app
app.get('/', (req, res, next) => (/^(www\.)?un-member\.com$/i.test(req.hostname) ? res.sendFile(path.join(__dirname, 'public', 'sito.html')) : next()));
app.get('/', (req, res, next) => (/^academy\./i.test(req.hostname) ? res.sendFile(path.join(__dirname, 'public', 'academy.html')) : next())); // UN-ACADEMY (academy.js)
// pannello admin servito da www.un-member.com: può chiamare le API admin dell'app (auth con header, niente cookie)
const ADMIN_ORIGINS = ['https://www.un-member.com', 'https://un-member.com'];
app.use(['/api/admin', '/api/chatphotos'], (req, res, next) => {
  if (!ADMIN_ORIGINS.includes(req.get('origin'))) return next();
  res.set({ 'Access-Control-Allow-Origin': req.get('origin'), Vary: 'Origin', 'Access-Control-Allow-Headers': 'Content-Type, x-admin-key, x-staff-token', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE', 'Access-Control-Max-Age': '86400' });
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});
app.use(express.static(path.join(__dirname, 'public')));
// riconoscimento dei movimenti per il Quality Test (gira sul telefono): libreria da node_modules, niente CDN esterni
app.use('/vendor/mediapipe', express.static(path.join(__dirname, 'node_modules/@mediapipe/tasks-vision'), { maxAge: '30d' }));

// ---- sessioni membri (cookie httpOnly) -------------------------------------
function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=').map(decodeURIComponent)).filter((x) => x[0]));
}
function hashPassword(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [salt, h] = stored.split(':');
  const a = Buffer.from(h, 'hex'), b = crypto.scryptSync(pw, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function startSession(res, userId) {
  const sid = crypto.randomBytes(24).toString('hex');
  db.sessions[sid] = { userId, created: Date.now() };
  save();
  res.setHeader('Set-Cookie', `sid=${sid}; HttpOnly; Path=/; Max-Age=${60 * 60 * 24 * 180}; SameSite=Lax`);
}
const isAdmin = (req) => req.get('x-admin-key') === ADMIN_KEY;
const staffOf = (req) => { const s = db.staffSessions[req.get('x-staff-token') || '']; return s && db.staff.find((x) => x.id === s.staffId); };
function currentUser(req) {
  const s = db.sessions[cookies(req).sid];
  const u = s && db.users.find((x) => x.id === s.userId);
  if (u) touch(u);
  return u;
}
// Attività dei membri: ultimo accesso, numero di accessi (pausa di 30 min = nuovo accesso) e giorni in cui sono entrati.
// Si salva al massimo una volta al minuto, per non scrivere il file a ogni richiesta.
let activityDirty = false;
function touch(u) {
  const now = Date.now(), last = u.lastSeen ? Date.parse(u.lastSeen) : 0;
  if (now - last < 60 * 1000) return;
  if (now - last > 30 * 60 * 1000) u.visits = (u.visits || 0) + 1;
  u.lastSeen = new Date(now).toISOString();
  const d = new Date(now).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  u.activeDays ||= [];
  if (u.activeDays.at(-1) !== d) { u.activeDays.push(d); if (u.activeDays.length > 120) u.activeDays.shift(); }
  activityDirty = true;
}
setInterval(() => { if (activityDirty) { activityDirty = false; save(); } }, 60 * 1000);
function member(req, res, next) {
  req.user = currentUser(req);
  if (req.user || isAdmin(req)) return next();
  res.status(401).json({ error: 'Accedi per continuare' });
}
// chi vede già il Quality Test (in prova): il coach e queste email (salvate come impronta sha256, il repository è pubblico)
const QT_TESTERS = new Set(['5fe1b29f0b5f4fd4f026372a81c95215471202bb691c7e7607d7ece53036bb2c', ...String(process.env.QTEST_EMAILS || '').split(',').filter(Boolean).map((e) => crypto.createHash('sha256').update(e.trim().toLowerCase()).digest('hex'))]);
// Ricette che si adattano ai macro: per ora solo Alessio (account coach o email personale), l'admin e, se acceso dal pannello, i clienti del coaching online
let RICETTE = []; try { RICETTE = JSON.parse(fs.readFileSync(path.join(__dirname, 'ricette.json'), 'utf8')); } catch {}
const OWNER_HASH = '5fe1b29f0b5f4fd4f026372a81c95215471202bb691c7e7607d7ece53036bb2c'; // email personale di Alessio (impronta sha256)
const recipesOn = (u) => !!u && (isCoach(u) || crypto.createHash('sha256').update(String(u.email || '').toLowerCase()).digest('hex') === OWNER_HASH || (isClient(u) && !!db.settings.recipesCoaching));
const qtTester = (u) => isCoach(u) || QT_TESTERS.has(crypto.createHash('sha256').update(String(u.email || '').toLowerCase()).digest('hex'));
const publicUser = (u) => {
  const { password, accessLog, rebuild, kbf, refBy, refAt, ...rest } = u; // REBUILD ha le sue API (dati grandi: sedute con la loro copia della scheda)
  const c = u.community || {};
  return { ...rest, stepGoalNow: Number(u.coaching?.on && u.coaching.stepGoal) || Number(u.stepGoal) || 0, stepGoalCoach: !!(u.coaching?.on && u.coaching.stepGoal), nutrition: { ...DEFAULT_NUTRITION, ...(u.nutrition || {}) }, active: canUse(u), paid: hasAccess(u), stripe: u.stripe ? { status: u.stripe.status } : null, trial: inTrial(u), trialAvailable: trialAvailable(u), trialUsed: !hasAccess(u) && !u.trialUntil && db.trialEmails.includes(trialKey(u.email)), coach: isCoach(u), qtest: qtTester(u), recipes: recipesOn(u), coaching: isClient(u) ? { on: true, coachId: coachUser()?.id || '', checkDue: checkDue(u), lastCheck: (u.checks || []).at(-1)?.date || '' } : null,
    community: { joined: !!c.joined, bio: c.bio || '', avatar: c.avatar ? `/api/avatars/${c.avatar}` : '', blocked: c.blocked || [], banned: !!c.banned } };
};
// Contenuti riservati a chi ha l'abbonamento attivo (l'admin passa sempre).
function active(req, res, next) {
  if (isAdmin(req) || (req.user && canUse(req.user))) return next();
  res.status(402).json({ error: 'Abbonamento non attivo', inactive: true });
}

// ---- auth -------------------------------------------------------------------
app.post('/api/auth/register', (req, res) => {
  const { name = '', email = '', password = '' } = req.body || {};
  const em = String(email).trim().toLowerCase();
  if (!name.trim() || !/^\S+@\S+\.\S+$/.test(em)) return res.status(400).json({ error: 'Inserisci nome ed email validi' });
  if (String(password).length < 6) return res.status(400).json({ error: 'La password deve avere almeno 6 caratteri' });
  if (db.users.some((u) => u.email === em)) return res.status(409).json({ error: 'Esiste già un account con questa email' });
  const u = {
    id: newId(), name: name.trim(), email: em, password: hashPassword(password), joined: today(),
    profile: { sex: '', birthYear: '', heightCm: '', activity: 1.375, goal: 'maintain', trainingDays: [1, 3, 5], kcalTarget: '' },
    history: [], challengeLogs: {}, weights: [], food: [], photos: [], activeProgramId: '',
    accessUntil: '', accessLog: [], nutrition: { ...DEFAULT_NUTRITION },
  };
  // provenienza (pubblicità Meta/TikTok…): solo i parametri utm, il sito da cui arriva e la data della prima visita
  const src = req.body?.source;
  if (src && typeof src === 'object') {
    const clean = Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'referrer', 'firstSeen'].map((k) => [k, String(src[k] || '').slice(0, 200)]).filter(([, v]) => v));
    if (Object.keys(clean).length) u.source = clean;
  }
  if (req.body?.rif) REF.attach(u, req.body.rif); // amico invitato (prima della prova: startTrial segna l'email come già vista)
  const pending = db.pendingGrants[em];
  if (pending) {
    if (pending.until) grantUntil(u, pending.until, `${pending.by} (pre-attivazione)`);
    else grant(u, pending.months, `${pending.by} (pre-attivazione)`);
    delete db.pendingGrants[em];
  }
  // con la prova attiva in Impostazioni, chi si iscrive (da qualunque link) parte subito con la settimana gratis
  const sw = db.stripeWait?.['email:' + em]; // si è abbonato con Stripe prima di creare l'account
  if (sw) { u.stripe = { customer: sw.customer, sub: sw.sub, status: 'active', since: sw.at, extra: leftDays(u) }; const w = db.stripeWait[sw.customer]; if (w) { grantUntil(u, plusExtra(u, w.until), 'Stripe'); REF?.paid(u, w.paid); delete db.stripeWait[sw.customer]; } delete db.stripeWait['email:' + em]; }
  if (trialAvailable(u)) startTrial(u);
  // cookie pubblicitari accettati sulla landing: si tengono solo gli identificativi tecnici di Meta per la Conversions API
  const ac = req.body?.adConsent;
  if (ac && typeof ac === 'object') u.adConsent = { at: new Date().toISOString(), fbp: String(ac.fbp || '').slice(0, 80), fbc: String(ac.fbc || '').slice(0, 200), ip: String(req.get('cf-connecting-ip') || req.ip || '').slice(0, 60), ua: String(req.get('user-agent') || '').slice(0, 300) };
  db.users.push(u);
  capi('CompleteRegistration', u); if (u.trialStart) capi('StartTrial', u, { value: 0 });
  setTimeout(() => { try { coachTick(); } catch {} }, 3000); // messaggio di benvenuto del coach
  startSession(res, u.id);
  res.json(publicUser(u));
});
app.post('/api/auth/login', (req, res) => {
  const u = db.users.find((x) => x.email === String(req.body?.email || '').trim().toLowerCase());
  if (!u || !checkPassword(String(req.body?.password || ''), u.password)) return res.status(401).json({ error: 'Email o password sbagliate' });
  startSession(res, u.id);
  res.json(publicUser(u));
});
// ---- password dimenticata: link via email (dalla Gmail del coach), valido 1 ora, si usa una volta --------
const RESET_URL = () => process.env.PUBLIC_URL || 'https://un-member.onrender.com';
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
function resetLink(u) {
  const token = crypto.randomBytes(24).toString('base64url');
  db.resets ||= {};
  const now = Date.now();
  for (const [k, r] of Object.entries(db.resets)) if (r.exp < now) delete db.resets[k];
  db.resets[sha(token)] = { userId: u.id, exp: now + 60 * 60 * 1000 };
  save();
  return `${RESET_URL()}/#/reset/${token}`;
}
app.post('/api/auth/forgot', async (req, res) => {
  const u = db.users.find((x) => x.email === String(req.body?.email || '').trim().toLowerCase());
  // risposta sempre uguale: non si scopre se un'email è iscritta
  res.json({ ok: true });
  if (!u || u.id === 'admin-preview' || !mailer.configured()) return;
  const recent = Object.values(db.resets || {}).filter((r) => r.userId === u.id && r.exp > Date.now()).length;
  if (recent >= 3) return;
  const link = resetLink(u), name = String(u.name || '').trim().split(/\s+/)[0];
  const btn = `<p style="margin:22px 0"><a href="${link}" style="background:#ff7a00;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 22px;border-radius:10px;display:inline-block">Scegli la nuova password</a></p>`;
  mailer.send({
    to: u.email,
    subject: 'Recupera la tua password 🔑',
    body: `Ciao${name ? ` ${name}` : ''}!\n\nHai chiesto di cambiare la password dell'app ${db.settings.appName || ''}. Apri questo link e scegline una nuova (vale 1 ora):\n${link}\n\nSe non sei stato tu, ignora questa email: la password resta quella di prima.`,
    htmlBody: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;max-width:560px"><p>Ciao${name ? ` ${name}` : ''}!</p><p>Hai chiesto di cambiare la password dell'app ${db.settings.appName || ''}. Premi il tasto e scegline una nuova: il link vale 1 ora.</p>${btn}<p style="color:#777;font-size:13px">Se non sei stato tu, ignora questa email: la password resta quella di prima.</p></div>`,
  }).catch(() => {});
});
app.post('/api/auth/reset', (req, res) => {
  const r = db.resets?.[sha(String(req.body?.token || ''))];
  if (!r || r.exp < Date.now()) return res.status(400).json({ error: 'Il link è scaduto o già usato: richiedine uno nuovo' });
  const pw = String(req.body?.password || '');
  if (pw.length < 6) return res.status(400).json({ error: 'La password deve avere almeno 6 caratteri' });
  const u = db.users.find((x) => x.id === r.userId);
  if (!u) return res.status(400).json({ error: 'Account non trovato' });
  u.password = hashPassword(pw);
  for (const [k, x] of Object.entries(db.resets)) if (x.userId === u.id) delete db.resets[k];
  for (const [k, x] of Object.entries(db.sessions)) if (x.userId === u.id) delete db.sessions[k]; // esce dagli altri dispositivi
  startSession(res, u.id);
  res.json(publicUser(u));
});
app.post('/api/auth/logout', (req, res) => {
  delete db.sessions[cookies(req).sid];
  save();
  res.setHeader('Set-Cookie', 'sid=; Path=/; Max-Age=0');
  res.json({ ok: true });
});

// ---- contenuti per i membri -------------------------------------------------
// impostazioni pubbliche (le legge l'app): senza la lista email dei beta tester
// offerta a tempo sull'annuale (Pannello → Impostazioni → Offerta): vale solo tra le date vere, niente countdown finti
const promoNow = () => { const p = db.settings.promo, t = romeToday(); return p?.on && p.price && p.from && p.to && p.from <= t && t <= p.to ? p : null; };
const plansNow = () => { const p = promoNow(), list = db.settings.plans || []; if (!p) return list;
  return list.map((x, i) => (i === Number(p.plan || 0) ? { ...x, was: x.price, price: p.price, url: p.url || x.url, note: `Offerta fino al ${new Date(p.to + 'T12:00Z').toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}${p.label ? ' · ' + p.label : ''}`, promo: true, best: true } : { ...x, best: false })); };
app.get('/api/settings', (req, res) => { const { trialBonus, coachingPay, lessonPay, promo, ...pub } = db.settings; res.set('Access-Control-Allow-Origin', '*'); const pr = promoNow(); res.json({ ...pub, referral: !!REF?.isOn(), plans: plansNow(), promo: pr ? { price: pr.price, to: pr.to, plan: Number(pr.plan || 0), label: pr.label || '' } : null }); }); // pubblico: lo legge anche la landing (sito a parte)
// programmi visibili sulla landing: solo titolo, attrezzatura, livello e numeri (niente contenuto degli allenamenti)
app.get('/api/public/programs', (req, res) => {
  res.set({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=600' }); const t = today();
  res.json(db.programs.filter((p) => p.published && !p.clientId && !(p.kind === 'cycle' && (p.startDate > t || (cycleEnd(p) && cycleEnd(p) <= t))))
    .map((p) => ({ title: p.title, subtitle: p.subtitle || '', category: p.category || 'kettlebell', equipment: p.equipment || [], level: p.level || '', weeks: p.weeks || 0, kind: p.kind || 'base', workouts: (p.workouts || []).length, cover: p.cover || '', levels: !!p.levelsOn })));
});
// contatori anonimi della landing (visite e click, per provenienza utm): nessun dato personale
const TRACK_EV = ['landing_view', 'cta_click', 'plans_view', 'coaching_view', 'coaching_click', 'store_click', 'lead_view'];
const bump = (ev, src) => { const d = romeToday(), k = String(src || 'diretto').toLowerCase().replace(/[^\w.-]/g, '').slice(0, 40) || 'diretto'; db.stats ||= {}; const day = (db.stats[d] ||= {}); const e = (day[ev] ||= {}); e[k] = (e[k] || 0) + 1; statsDirty = true; };
let statsDirty = false; setInterval(() => { if (statsDirty) { statsDirty = false; save(); } }, 60000);
app.options('/api/track', (req, res) => { res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' }); res.status(204).end(); });
app.post('/api/track', express.text({ type: '*/*', limit: '2kb' }), (req, res) => {
  res.set('Access-Control-Allow-Origin', '*'); let b = req.body; if (typeof b === 'string') try { b = JSON.parse(b); } catch { b = {}; }
  if (b && TRACK_EV.includes(b.ev) && !/bot|crawl|spider|preview/i.test(req.get('user-agent') || '')) bump(b.ev, b.src);
  res.status(204).end();
});
// email raccolte dalle pagine con un regalo (es. www.un-member.com/21giorni): nome, email, consenso, provenienza
const LEADS = { '21giorni': '21 giorni di movimento' };
const leadHits = new Map();
app.options('/api/leads', (req, res) => { res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' }); res.status(204).end(); });
app.post('/api/leads', (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  const b = req.body || {};
  if (b.website) return res.json({ ok: true }); // campo trappola per i bot
  const ip = String(req.get('cf-connecting-ip') || req.get('x-forwarded-for') || req.ip).split(',')[0].trim(), now = Date.now();
  const hits = (leadHits.get(ip) || []).filter((t) => now - t < 36e5);
  if (hits.length >= 10) return res.status(429).json({ error: 'Troppe richieste, riprova più tardi' });
  const lead = LEADS[b.lead] ? b.lead : '', name = String(b.name || '').trim().slice(0, 60), email = String(b.email || '').trim().toLowerCase().slice(0, 120);
  if (!lead || !name || !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Servono nome ed email' });
  if (!b.privacy) return res.status(400).json({ error: 'Serve il consenso' });
  hits.push(now); leadHits.set(ip, hits);
  const src = b.source && typeof b.source === 'object' ? Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'referrer'].map((k) => [k, String(b.source[k] || '').slice(0, 120)]).filter(([, v]) => v)) : {};
  db.leads ||= [];
  const old = db.leads.find((l) => l.email === email && l.lead === lead);
  let l = old;
  if (old) { old.again = new Date().toISOString(); old.name ||= name; }
  else { l = { id: newId(), at: new Date().toISOString(), lead, name, email, source: src, privacyAt: new Date().toISOString() }; db.leads.push(l); bump('lead', src.utm_source || 'diretto'); }
  save();
  // il regalo arriva SOLO per email (così l'indirizzo deve essere vero); se lo richiede di nuovo, al massimo una volta ogni 10 minuti
  if (!db.bounced?.[email] && (!l.mailAt || now - Date.parse(l.mailAt) > 6e5) && mailer.configured() && canSendToday()) {
    l.mailAt = new Date().toISOString();
    sendOne({ to: email, ...leadMail(l) }).then(() => { delete l.mailErr; save(); }).catch((e) => { l.mailErr = String(e.message || e).slice(0, 120); save(); });
  }
  res.json({ ok: true });
});
// email col regalo: link personali (aprirli = email confermata)
const LEAD_FILES = { '21giorni': { pdf: 'https://www.un-member.com/media/21-giorni-di-movimento.pdf', video: 'https://youtu.be/L3oJdpfca-g' } };
const leadLink = (l, what) => `${PUBLIC_URL}/dl/${l.id}/${fsig('dl' + l.id)}?to=${what}`;
function leadMail(l) {
  const n = mails.firstName(l.name), pdf = leadLink(l, 'pdf'), vid = leadLink(l, 'video');
  const b = (href, t, main) => `<a href="${href}" style="background:${main ? '#ff7a00' : '#1a1a1a'};color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 22px;border-radius:10px;display:inline-block;margin:0 8px 10px 0">${t}</a>`;
  return {
    subject: 'La tua challenge: 21 giorni di movimento 🔥',
    body: `Ciao ${n}!\n\nEcco la tua challenge "21 giorni di movimento" 🔥\n\nNel PDF trovi la routine di 5 minuti e mezzo, gli esercizi spiegati e il tracker dei 21 giorni. Poi fai partire il video e segui me: il timer lo tengo io.\n\nScarica il PDF: ${pdf}\nGuarda il video: ${vid}\n\nIl primo giorno è oggi: fai la routine, metti la prima spunta sul tracker e rispondimi a questa email con un "fatto" 💪\n\nDaje,\nAlessio`,
    htmlBody: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;max-width:560px"><p>Ciao ${escH(n)}!</p><p>Ecco la tua challenge <b>"21 giorni di movimento"</b> 🔥</p><p>Nel PDF trovi la routine di 5 minuti e mezzo, gli esercizi spiegati e il tracker dei 21 giorni. Poi fai partire il video e segui me: il timer lo tengo io.</p><p style="margin:22px 0 12px">${b(pdf, 'Scarica il PDF', true)}${b(vid, '▶ Guarda il video')}</p><p>Il primo giorno è oggi: fai la routine, metti la prima spunta sul tracker e rispondimi a questa email con un "fatto" 💪</p><p>Daje,<br>Alessio</p></div>`,
  };
}
app.get('/dl/:id/:sig', (req, res) => {
  const l = (db.leads || []).find((x) => x.id === req.params.id), F = l && LEAD_FILES[l.lead];
  if (!F || req.params.sig !== fsig('dl' + l.id)) return res.redirect(302, 'https://www.un-member.com/');
  const what = req.query.to === 'video' ? 'video' : 'pdf';
  if (!l.confirmed) { l.confirmed = new Date().toISOString(); bump('lead_ok', l.source?.utm_source || 'diretto'); }
  if (what === 'video') { l.video ||= new Date().toISOString(); bump('video_click', 'email'); }
  save();
  res.set('Cache-Control', 'no-store').redirect(302, F[what]);
});
// link ai video esterni (es. YouTube del PDF "21 giorni di movimento"): conta il click per provenienza e rimanda al video
const VIDEO_LINKS = { '21giorni': 'https://youtu.be/L3oJdpfca-g' };
app.get('/v/:k', (req, res) => {
  const to = VIDEO_LINKS[req.params.k]; if (!to) return res.redirect(302, '/');
  if (!/bot|crawl|spider|preview/i.test(req.get('user-agent') || '')) bump('video_click', req.query.src || 'diretto');
  res.set('Cache-Control', 'no-store').redirect(302, to);
});
// ---- personal coaching: candidature dalla landing (www.un-member.com/coaching) -------------------------------------
const COACH_PATHS = { m3: { title: '3 MESI', weeks: 13 }, m6: { title: '6 MESI', weeks: 26 }, m12: { title: '12 MESI', weeks: 52 }, transform: { title: 'TRANSFORM', weeks: 12 }, evolution: { title: 'EVOLUTION', weeks: 24 } }; // transform/evolution: candidature vecchie
const premiumActive = () => db.users.filter((u) => u.coaching?.on && u.coaching.premium && (!u.coaching.end || u.coaching.end >= today())).length;
// posti: clienti nell'app + quelli che Alessio segue fuori (coachingOutside); se imposta "posti liberi da mostrare" vale quello
const coachingTaken = () => premiumActive() + Math.max(0, Number(db.settings.coachingOutside) || 0);
const coachingFree = () => { const o = db.settings.coachingFreeShow; return o !== '' && o != null && !isNaN(o) ? Math.max(0, Number(o)) : Math.max(0, Number(db.settings.coachingMax ?? 10) - coachingTaken()); };
const APPLY_F = { name: 80, age: 3, email: 120, phone: 30, job: 80, goal: 80, exp: 60, current: 400, struggles: 600, days: 40, time: 40, equipment: 200, place: 60, why: 800, commit: 40, budget: 40, path: 20, pay: 20 };
const applyHits = new Map(); // anti-spam: massimo 5 candidature all'ora dallo stesso indirizzo
app.options('/api/coaching/apply', (req, res) => { res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' }); res.status(204).end(); });
app.get('/api/coaching/spots', (req, res) => { res.set('Access-Control-Allow-Origin', '*'); res.json({ max: Number(db.settings.coachingMax ?? 10), free: coachingFree() }); });
app.post('/api/coaching/apply', (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  const b = req.body || {};
  if (b.website) return res.json({ ok: true }); // campo trappola per i bot
  const ip = String(req.get('cf-connecting-ip') || req.get('x-forwarded-for') || req.ip).split(',')[0].trim(), now = Date.now();
  const hits = (applyHits.get(ip) || []).filter((t) => now - t < 36e5);
  if (hits.length >= 5) return res.status(429).json({ error: 'Troppe richieste, riprova più tardi' });
  const a = Object.fromEntries(Object.entries(APPLY_F).map(([k, n]) => [k, String(b[k] ?? '').trim().slice(0, n)]));
  a.email = a.email.toLowerCase();
  if (!a.name || !/^\S+@\S+\.\S+$/.test(a.email) || !a.phone) return res.status(400).json({ error: 'Servono nome, email e telefono' });
  if (!b.privacy) return res.status(400).json({ error: 'Serve il consenso al trattamento dei dati' });
  if (!COACH_PATHS[a.path]) a.path = '';
  hits.push(now); applyHits.set(ip, hits);
  const src = b.source && typeof b.source === 'object' ? Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'referrer'].map((k) => [k, String(b.source[k] || '').slice(0, 120)]).filter(([, v]) => v)) : {};
  const ap = { id: newId(), at: new Date().toISOString(), status: 'nuova', ...a, source: src, privacyAt: new Date().toISOString(), log: [] };
  (db.applications ||= []).push(ap);
  save();
  if (mailer.configured()) { // avviso ad Alessio (non è un contatto al cliente)
    const L = { age: 'Età', phone: 'Telefono', job: 'Professione', goal: 'Obiettivo', exp: 'Esperienza', current: 'Allenamento attuale', struggles: 'Difficoltà', days: 'Giorni', time: 'Tempo per sessione', equipment: 'Attrezzatura', place: 'Luogo', why: 'Motivazione', commit: 'Impegno', budget: 'Budget', path: 'Percorso', pay: 'Pagamento' };
    const rows = Object.entries(L).filter(([k]) => ap[k]).map(([k, l]) => `${l}: ${ap[k]}`);
    mailer.send({ to: process.env.GMAIL_USER, subject: `🟠 Nuova candidatura al coaching: ${ap.name}`, body: `${ap.name} (${ap.email})\n\n${rows.join('\n')}\n\nGestiscila dal pannello → Coaching.`, htmlBody: `<p><b>${escH(ap.name)}</b> (${escH(ap.email)})</p><p>${rows.map(escH).join('<br>')}</p><p>Gestiscila dal pannello → Coaching.</p>` }).catch(() => {});
  }
  res.json({ ok: true, bookUrl: db.settings.coachingBookUrl || '' });
});
// registro degli errori dei telefoni (ultimi 300), per capire i problemi segnalati dai clienti
app.post('/api/log', express.text({ type: '*/*', limit: '4kb' }), (req, res) => {
  let b = req.body && typeof req.body === 'object' ? req.body : {}; if (typeof req.body === 'string') try { b = JSON.parse(req.body); } catch {}
  const u = currentUser(req);
  (db.clientLogs ||= []).push({ at: new Date().toISOString(), user: u?.name || '', msg: String(b.msg || '').slice(0, 500), page: String(b.page || '').slice(0, 80), ua: String(req.get('user-agent') || '').slice(0, 160) });
  if (db.clientLogs.length > 300) db.clientLogs.splice(0, db.clientLogs.length - 300);
  activityDirty = true;
  res.status(204).end();
});

const addWeeks = (d, w) => new Date(new Date(d).getTime() + w * 7 * 864e5).toISOString().slice(0, 10);
// fine del ciclo (giorno dopo l'ultimo): la data scelta nel pannello, altrimenti inizio + settimane
const cycleEnd = (p) => (p.kind !== 'cycle' || !p.startDate ? '' : p.endDate ? addWeeks(p.endDate, 1 / 7) : addWeeks(p.startDate, Number(p.weeks) || 4));
const summary = (p) => ({
  id: p.id, title: p.title, subtitle: p.subtitle, clientId: p.clientId || '', level: p.level, weeks: p.weeks, kind: p.kind || 'base',
  startDate: p.startDate || '', endDate: cycleEnd(p),
  description: p.description, cover: p.cover, workoutCount: (p.workouts || []).length,
  equipment: p.equipment || [], category: p.category || 'kettlebell', alsoIn: p.alsoIn || [],
});

app.get('/api/programs', member, active, (req, res) => {
  const t = today();
  // i cicli si vedono solo nel loro periodo: prima della partenza sono nascosti, finiti vanno in archivio (solo admin)
  const u = req.user && !isAdmin(req) ? req.user : null;
  if (u && isClient(u)) return res.json(db.programs.filter((p) => p.clientId === u.id).map(summary)); // coaching: solo la sua scheda
  res.json(db.programs.filter((p) => p.published && !p.clientId && !(p.kind === 'cycle' && (p.startDate > t || (cycleEnd(p) && cycleEnd(p) <= t)))).map(summary));
});

// Il programma arriva con tutti gli esercizi che usa (anche le varianti), così il player lavora offline.
app.get('/api/programs/:id', member, active, (req, res) => {
  const p = db.programs.find((x) => x.id === req.params.id);
  if (!p || (!p.published && !p.clientId && !isAdmin(req))) return res.status(404).json({ error: 'Programma non trovato' });
  if (!isAdmin(req) && (p.clientId ? req.user?.id !== p.clientId : isClient(req.user))) return res.status(404).json({ error: 'Programma non trovato' });
  const byId = new Map(db.exercises.map((e) => [e.id, e]));
  const used = new Map();
  const add = (id) => {
    const e = byId.get(id);
    if (!e || used.has(id)) return;
    used.set(id, e);
    add(e.easierId);
    add(e.harderId);
  };
  // Settimane visibili (le altre arrivano solo con titolo e lucchetto, senza contenuto):
  //  - prova gratuita: una settimana sola (la 1, o quella in corso nei cicli)
  //  - cicli: le settimane passate e quella in corso (le future non si vedono)
  //  - programmi base: sblocco graduale, una settimana in più ogni 7 giorni da quando il membro ha iniziato il programma
  const u = !isAdmin(req) && req.user && req.user.id !== 'admin-preview' ? req.user : null;
  const trial = u && inTrial(u), tw = trial ? stageOf(p, trialWeek(p)) : 0;
  let open = () => true, why = () => '', unlockDate = () => '';
  if (p.clientId) { if (u && u.id === p.clientId && !(u.programStarts ||= {})[p.id]) { u.programStarts[p.id] = today(); save(); } } // scheda personale: tutto aperto, la durata conta da quando la apre
  else if (trial) { open = (wk) => wk === tw; why = () => 'trial'; }
  else if (u && p.kind === 'cycle' && p.startDate) { const cw = stageOf(p, trialWeek(p)); open = (wk) => wk <= cw; why = () => 'cycle'; }
  else if (u && db.settings.dripWeeks !== false) {
    const starts = (u.programStarts ||= {});
    // chi lo stava già facendo parte dal primo allenamento fatto, gli altri da oggi
    if (!starts[p.id]) { starts[p.id] = u.history.filter((h) => h.programId === p.id).map((h) => String(h.date).slice(0, 10)).sort()[0] || today(); save(); }
    const days = Math.floor((Date.now() - new Date(starts[p.id] + 'T00:00:00Z').getTime()) / 864e5);
    const unlocked = stageOf(p, Math.floor(days / 7) + 1);
    open = (wk) => wk <= unlocked; why = () => 'drip';
    unlockDate = (wk) => addWeeks(starts[p.id], stageStart(p, wk) - 1);
  }
  const workouts = (p.workouts || []).map((w) => {
    const wk = Number(w.week) || 1;
    if (open(wk)) return w;
    const reason = why(wk);
    return { id: w.id, title: w.title, week: w.week, optional: !!w.optional, locked: true, lockReason: reason, unlockOn: reason === 'drip' ? unlockDate(wk) : reason === 'cycle' ? addWeeks(p.startDate, stageStart(p, wk) - 1) : '', phases: [] };
  });
  for (const w of workouts) for (const ph of w.phases || []) for (const b of ph.blocks || []) for (const it of b.items || []) { add(it.exerciseId); for (const l of it.levels || []) if (l?.exerciseId) add(l.exerciseId); }
  // tutorial collegati agli esercizi del programma, per il tasto "Tutorial" nel player
  const tutorials = {};
  for (const t of db.tutorials) if (t.published && t.exerciseId && used.has(t.exerciseId)) tutorials[t.exerciseId] = { id: t.id, title: t.title, videoUrl: t.videoUrl };
  res.json({ ...summary(p), ...p, workouts, trialWeek: tw, exercises: Object.fromEntries(used), tutorials, startedOn: (p.clientId && u?.programStarts?.[p.id]) || '' });
});

app.get('/api/recipes', member, (req, res) => (recipesOn(req.user) || isAdmin(req) ? res.json(RICETTE) : res.status(403).json({ error: 'Le ricette non sono ancora attive per il tuo account' })));

// in prova si vede solo il primo tutorial di ogni area (masterclass): gli altri arrivano col lucchetto, senza video
const ytThumb = (url) => { const id = (String(url || '').match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/) || [])[1]; return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : ''; };
app.get('/api/tutorials', member, active, (req, res) => {
  const ex = new Map(db.exercises.map((e) => [e.id, e.name]));
  const list = db.tutorials.filter((t) => t.published).map((t) => ({ ...t, exerciseName: ex.get(t.exerciseId) || '' }));
  const u = req.user;
  if (!u || isAdmin(req) || isCoach(u) || hasAccess(u) || isClient(u)) return res.json(list);
  const first = new Map();
  for (const t of list.slice().sort((a, b) => (Number(a.order) || 999) - (Number(b.order) || 999) || String(a.title).localeCompare(b.title))) if (!first.has(t.category || 'Altro')) first.set(t.category || 'Altro', t.id);
  res.json(list.map((t) => (first.get(t.category || 'Altro') === t.id ? t : { ...t, cover: t.cover || ytThumb(t.videoUrl), videoUrl: '', locked: true })));
});

app.get('/api/board', member, active, (req, res) => {
  const t = today();
  const live = (x) => x.published && (!x.start || x.start <= t) && (!x.end || x.end >= t);
  res.json({ tips: db.tips.filter(live), challenges: db.challenges.filter(live) });
});

// ---- area personale -----------------------------------------------------------
const me = express.Router();
// L'admin senza account entra con un profilo temporaneo (non salvato) per provare le anteprime.
const previewUser = () => ({ id: 'admin-preview', name: 'Admin', email: '', joined: today(), profile: { trainingDays: [1, 3, 5], activity: 1.375, goal: 'maintain' }, history: [], challengeLogs: {}, weights: [], food: [], photos: [], activeProgramId: '', accessUntil: '2999-12-31', nutrition: { ...DEFAULT_NUTRITION } });
me.use((req, res, next) => {
  req.user = currentUser(req) || (isAdmin(req) ? previewUser() : null);
  if (!req.user) return res.status(401).json({ error: 'Accedi per continuare' });
  // l'anteprima admin serve solo a guardare: niente viene salvato
  if (req.user.id === 'admin-preview' && req.method !== 'GET') return res.status(403).json({ error: 'Sei in anteprima admin: per salvare iscriviti come membro (anche tu, con la tua email).' });
  if (req.get('x-app') === 'android') androidWeek(req.user);
  next();
});
// ---- settimana in regalo a chi ha finito la prova e rientra dall'app Android del Play (una volta, conta nelle 2 settimane extra)
const androidWeekOk = (u) => db.settings.androidWeek !== false && u.id !== 'admin-preview' && !!u.trialStart && !u.androidWeek && !hasAccess(u) && !isClient(u) && !inTrial(u) && (u.extraWeeks || 0) < 2;
function androidWeek(u) {
  if (!androidWeekOk(u)) return;
  if (u.funnel) u.funnelPrev = u.funnel;
  u.funnel = { sent: {}, seg: {}, opened: {}, clicked: {} };
  u.trialStart = today(); u.trialUntil = addWeeks(today(), 6 / 7); u.extraWeeks = (u.extraWeeks || 0) + 1; u.reactivated = today(); u.androidWeek = today();
  save();
}
me.get('/', (req, res) => res.json(publicUser(req.user)));
// ---- coaching online: entra con il link personale mandato da Alessio (vale una volta sola) --------------------------
me.post('/coaching-join', (req, res) => {
  const t = String(req.body?.token || ''), inv = (db.coachInvites || {})[t];
  if (!inv) return res.status(404).json({ error: 'Link non valido: chiedi ad Alessio un link nuovo' });
  if (inv.usedBy && inv.usedBy !== req.user.id) return res.status(409).json({ error: 'Questo link è già stato usato: chiedi ad Alessio un link nuovo' });
  inv.usedBy = req.user.id; inv.usedAt = new Date().toISOString();
  req.user.coaching = { on: true, since: req.user.coaching?.since || today() };
  // link nato da una candidatura pagata: percorso (TRANSFORM 12 sett. / EVOLUTION 24 sett.) con inizio e fine
  const ap = inv.appId && (db.applications || []).find((a) => a.id === inv.appId);
  if (ap) { const wk = COACH_PATHS[ap.path]?.weeks || 12; Object.assign(req.user.coaching, { premium: true, path: ap.path || 'transform', start: today(), end: new Date(Date.now() + wk * 7 * 864e5).toISOString().slice(0, 10), appId: ap.id }); ap.userId = req.user.id; ap.status = 'attivo'; }
  if (inv.programId && db.programs.some((p) => p.id === inv.programId && !p.clientId)) db.programs.find((p) => p.id === inv.programId).clientId = req.user.id;
  const mine = db.programs.find((p) => p.clientId === req.user.id);
  if (mine) req.user.activeProgramId = mine.id;
  (req.user.seen ||= {}).quiz = true; // niente questionario: la scheda la fa Alessio
  save();
  res.json(publicUser(req.user));
});
// check ogni 2 settimane: le risposte vanno nella chat con il coach (così Alessio le legge e risponde lì) e nello storico
const CHECK_Q = ['weight', 'workouts', 'program', 'food', 'energy', 'sleep', 'stress', 'pain', 'good', 'hard', 'note'];
me.post('/check', (req, res) => {
  const u = req.user, coach = coachUser();
  if (!isClient(u)) return res.status(403).json({ error: 'Solo per il coaching online' });
  const a = {};
  for (const k of CHECK_Q) { const v = String(req.body?.[k] ?? '').trim().slice(0, 1000); if (v) a[k] = v; }
  const c = { id: newId(), date: today(), answers: a, photos: (Array.isArray(req.body?.photos) ? req.body.photos : []).filter((f) => u.photos.some((p) => p.file === f)).slice(0, 3) };
  (u.checks ||= []).push(c);
  const kg = parseFloat(String(a.weight || '').replace(',', '.'));
  if (kg > 30 && kg < 300) u.weights.push({ date: today(), kg });
  if (coach) {
    const L = { weight: 'Peso', workouts: 'Allenamenti fatti', program: 'Programma seguito', food: 'Alimentazione', energy: 'Energia', sleep: 'Sonno', stress: 'Stress', pain: 'Dolori o fastidi', good: 'Cosa è andato bene', hard: 'Cosa è stato difficile', note: 'Note per Alessio' };
    const text = `📋 CHECK DI ${new Date().toLocaleDateString('it-IT', { day: 'numeric', month: 'long' }).toUpperCase()}\n` + CHECK_Q.filter((k) => a[k]).map((k) => `${L[k]}: ${a[k]}`).join('\n') + (c.photos.length ? `\n📷 ${c.photos.length} foto nei Progressi` : '');
    const m = { id: newId(), room: dmKey(coach.id, u.id), from: u.id, text: text.slice(0, 3000), ts: Date.now(), check: c.id };
    db.messages.push(m);
    notifyCoach(u, { key: m.room, other: coach }, m);
  }
  save();
  res.json(publicUser(u));
});
// tutorial visti dal membro (spunta ✓ e barra di avanzamento delle aree)
me.post('/tutorial-seen/:id', (req, res) => {
  if (!db.tutorials.some((t) => t.id === req.params.id)) return res.status(404).end();
  const u = req.user; u.tutSeen = [...new Set([...(u.tutSeen || []), req.params.id])].slice(-500);
  save(); res.json({ tutSeen: u.tutSeen });
});
// ogni minuto l'app dice "sono aperta" (e se c'è un allenamento in corso): serve a non pubblicare modifiche mentre qualcuno si allena
const LIVE = new Map(); // id → { at, workout } (solo in memoria, non nel db)
const DEV_APP = ['ios', 'android', 'pwa', 'web'], DEV_OS = ['ios', 'android', 'desktop'];
me.post('/ping', (req, res) => {
  const u = req.user, b = req.body || {};
  LIVE.set(u.id, { at: Date.now(), workout: String(b.workout || '').slice(0, 80) });
  // da dove entra (app iPhone/Android, web app, browser): salvato solo quando cambia o una volta al giorno
  if (DEV_APP.includes(b.app) && DEV_OS.includes(b.os)) {
    const k = `${b.app}-${b.os}`, d = romeToday();
    if (u.device?.k !== k || u.device?.day !== d) { u.device = { k, app: b.app, os: b.os, day: d }; (u.devSeen ||= {})[k] = d; save(); }
  }
  res.json({ ok: true });
});
const liveOf = (u) => { const l = LIVE.get(u.id); return l && Date.now() - l.at < 3 * 60e3 ? l : null; };
// video di benvenuto: si ricorda quale video ha già guardato (o chiuso); se cambia il video, ricompare
// messaggi da mostrare una volta sola (es. "da dove partire" alla prima visita di Allenamenti)
me.post('/seen', (req, res) => {
  const k = String(req.body?.key || '').replace(/[^\w-]/g, '').slice(0, 40);
  if (k) { (req.user.seen ||= {})[k] = today(); save(); }
  res.json({ ok: true });
});
// Questionario del primo accesso: risposte salvate (età/peso/altezza/sesso finiscono anche nel profilo e nel peso)
me.put('/quiz', (req, res) => {
  const b = req.body || {}, u = req.user, num = (v, lo, hi) => { const n = Number(String(v).replace(',', '.')); return n >= lo && n <= hi ? n : ''; };
  const age = num(b.age, 10, 99), kg = num(b.kg, 30, 250), heightCm = num(b.heightCm, 120, 230);
  const eq = ['kb1', 'kb2', 'trx', 'bar', 'band', 'none'];
  u.quiz = { age, kg, heightCm, sex: ['m', 'f'].includes(b.sex) ? b.sex : '', equipment: (Array.isArray(b.equipment) ? b.equipment : []).filter((x) => eq.includes(x)),
    since: String(b.since || '').slice(0, 20), level: String(b.level || '').slice(0, 20), days: num(b.days, 1, 7), rec: String(b.rec || '').slice(0, 40), date: today() };
  if (age) u.profile.birthYear = new Date().getFullYear() - age;
  if (heightCm) u.profile.heightCm = heightCm;
  if (u.quiz.sex) u.profile.sex = u.quiz.sex.toUpperCase(); // il profilo usa M/F
  if (u.quiz.days) u.profile.trainingDays = { 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5], 6: [1, 2, 3, 4, 5, 6] }[u.quiz.days] || u.profile.trainingDays;
  if (kg) { const d = today(); u.weights = u.weights.filter((w) => w.date !== d); u.weights.push({ date: d, kg }); u.weights.sort((a, c) => a.date.localeCompare(c.date)); }
  (u.seen ||= {}).quiz = today(); u.seen.trainIntro = today();
  save();
  res.json(publicUser(u));
});
me.put('/equipment', (req, res) => {
  const eq = ['kb1', 'kb2', 'trx', 'bar', 'band', 'none'];
  (req.user.quiz ||= { date: today() }).equipment = (Array.isArray(req.body?.equipment) ? req.body.equipment : []).filter((x) => eq.includes(x));
  save();
  res.json(publicUser(req.user));
});
me.put('/welcome', (req, res) => {
  req.user.welcomeSeen = String(req.body?.seen || '').slice(0, 500);
  save();
  res.json(publicUser(req.user));
});
function startTrial(u) {
  // beta tester (settings.trialBonus = { email: giorni }): prova più lunga di quella normale
  const days = Math.max(1, Number(db.settings.trialBonus?.[String(u.email).toLowerCase()]) || Number(db.settings.trialDays) || 7);
  u.trialStart = today();
  u.trialUntil = new Date(Date.now() + (days - 1) * 864e5).toISOString().slice(0, 10); // oggi compreso
  db.trialEmails.push(trialKey(u.email));
}
// il membro cancella da solo il suo account (Profilo → Elimina account): via dati, foto e sessioni
me.delete('/account', (req, res) => {
  const u = req.user;
  if (String(req.body?.confirm || '').trim().toUpperCase() !== 'ELIMINA') return res.status(400).json({ error: 'Scrivi ELIMINA per confermare' });
  db.users = db.users.filter((x) => x.id !== u.id); REF.forget(u.id);
  for (const [k, s] of Object.entries(db.sessions)) if (s.userId === u.id) delete db.sessions[k];
  fs.rm(path.join(PRIVATE, u.id), { recursive: true, force: true }, () => {});
  (db.deletedAccounts ||= []).push({ email: u.email, date: today() }); // solo per sapere chi se n'è andato
  save();
  res.setHeader('Set-Cookie', 'sid=; Path=/; Max-Age=0');
  res.json({ ok: true });
});
// app Android: il membro si fa mandare (di nuovo) l'email con i piani; massimo 3 al giorno, una ogni 2 minuti
me.post('/plans-mail', async (req, res) => {
  const u = req.user, now = Date.now();
  u.plansMails = (u.plansMails || []).filter((t) => now - t < 864e5);
  if (u.plansMails.length >= 3) return res.status(429).json({ error: 'Te l\'abbiamo già mandata 3 volte oggi: controlla anche lo spam' });
  if (u.plansMails.length && now - u.plansMails.at(-1) < 2 * 60e3) return res.status(429).json({ error: 'Appena mandata: aspetta un paio di minuti e controlla anche lo spam' });
  if (!mailer.configured() || !canSendToday()) return res.status(409).json({ error: 'Email non disponibile in questo momento, riprova più tardi' });
  try {
    await sendOne({ to: u.email, ...mails.render('plans', mails.firstName(u.name), PUBLIC_URL, db.settings) });
    u.plansMails.push(now); logMail({ kind: 'info piani (dall\'app)', sent: 1, failed: 0 }); save();
    res.json({ ok: true, email: u.email });
  } catch (e) { res.status(500).json({ error: 'Non sono riuscito a mandare l\'email, riprova tra poco' }); }
});
me.post('/trial', (req, res) => {
  const u = req.user;
  if (!trialAvailable(u)) return res.status(409).json({ error: hasAccess(u) ? 'Hai già un abbonamento attivo' : 'La settimana di prova si può fare una sola volta' });
  startTrial(u);
  save();
  res.json(publicUser(u));
});
me.put('/', (req, res) => {
  const u = req.user;
  if (typeof req.body.name === 'string' && req.body.name.trim()) u.name = req.body.name.trim();
  if (req.body.profile) u.profile = { ...u.profile, ...req.body.profile };
  if (typeof req.body.activeProgramId === 'string') { REBUILD.onProgramChange(u, req.body.activeProgramId); KBF.onProgramChange(u, req.body.activeProgramId); u.activeProgramId = req.body.activeProgramId; }
  // programmi a livelli (Delta/Gamma/Beta/Alpha): livello di tutto il programma + quelli scelti esercizio per esercizio
  const lv = req.body.levels;
  if (lv && typeof lv.programId === 'string' && db.programs.some((p) => p.id === lv.programId)) {
    const n = (x) => Math.max(0, Math.min(3, Math.round(Number(x) || 0)));
    const fam = {};
    for (const [k, v] of Object.entries(lv.fam || {}).slice(0, 40)) if (/^[\w-]{1,20}$/.test(k)) fam[k] = n(v);
    (u.levels ||= {})[lv.programId] = { all: n(lv.all), fam };
  }
  const n = req.body.nutrition;
  if (n && (u.nutrition?.by !== 'coach')) {
    const p = Number(n.p), c = Number(n.c), f = Number(n.f);
    if (p + c + f !== 100 || [p, c, f].some((x) => x < 0)) return res.status(400).json({ error: 'Le percentuali devono fare 100' });
    const k = n.kcal === undefined ? u.nutrition?.kcal ?? '' : Number(n.kcal) >= 1000 && Number(n.kcal) <= 6000 ? Math.round(Number(n.kcal)) : ''; // calorie scelte dal membro, vuoto = calcolo automatico
    u.nutrition = { ...DEFAULT_NUTRITION, ...u.nutrition, p, c, f, kcal: k, by: 'user' };
  }
  save();
  res.json(publicUser(u));
});
me.post('/workouts', (req, res) => {
  const { programId, programTitle, workoutId, workoutTitle, seconds, results, scores } = req.body || {};
  const clean = (Array.isArray(scores) ? scores : []).slice(0, 20).map((x) => (x.type === 'amrap'
    ? { key: String(x.key), block: String(x.block || ''), type: 'amrap', rounds: Math.max(0, Math.round(+x.rounds || 0)), reps: Math.max(0, Math.round(+x.reps || 0)) }
    : { key: String(x.key), block: String(x.block || ''), type: 'fortime', seconds: Math.max(0, Math.round(+x.seconds || 0)), capped: !!x.capped }));
  // "Segna come fatto" (allenamento fatto per conto suo, anche in un giorno passato): data scelta, al massimo 14 giorni fa
  const d = String(req.body?.date || '');
  const okDay = /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today() && d >= new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
  const when = okDay && d !== today() ? `${d}T12:00:00.000Z` : new Date().toISOString();
  const h = { id: newId(), programId, programTitle, workoutId, workoutTitle, seconds: Number(seconds) || 0, results: results || {}, scores: clean, date: when, ...(req.body?.manual ? { manual: true } : {}) };
  // scheda compilata a mano (coaching): per ogni esercizio peso e ripetizioni fatte, più una nota
  const lg = req.body?.log;
  if (lg && Array.isArray(lg.items)) {
    const t = (x, n = 40) => String(x ?? '').trim().slice(0, n);
    h.log = { items: lg.items.slice(0, 60).map((i) => ({ key: t(i.key, 60), exerciseId: t(i.exerciseId), name: t(i.name, 80), load: t(i.load), reps: t(i.reps) })).filter((i) => i.load || i.reps), note: t(lg.note, 1000) };
  }
  req.user.history.push(h);
  save();
  res.json(h);
});
// pesi usati, scritti dal membro a fine allenamento (facoltativo): uno per esercizio, in testo libero (es. "2×16 kg")
me.put('/workouts/:id/loads', (req, res) => {
  const h = req.user.history.find((x) => x.id === req.params.id); if (!h) return res.status(404).json({ error: 'Allenamento non trovato' });
  const t = (x, n = 40) => String(x ?? '').trim().slice(0, n);
  const items = (Array.isArray(req.body?.items) ? req.body.items : []).slice(0, 60).map((i) => ({ key: t(i.exerciseId), exerciseId: t(i.exerciseId), name: t(i.name, 80), load: t(i.load, 20), reps: '' })).filter((i) => i.exerciseId && i.load);
  if (items.length) h.log = { ...(h.log || {}), items, note: h.log?.note || '' }; else delete h.log;
  save();
  res.json(h);
});
me.put('/challenge/:cid', (req, res) => {
  const { date = today(), value = 0 } = req.body || {};
  const logs = (req.user.challengeLogs[req.params.cid] ||= {});
  if (Number(value) > 0) logs[date] = Number(value); else delete logs[date];
  save();
  res.json(logs);
});
// Test livelli (Unconventional Hybrid Test): stesso calcolo di ltScore in public/app.js
function levelScore(t) {
  const f = t.sex === 'f', load = (Number(t.kb1) || 0) + (Number(t.kb2) || 0), bw = Number(t.bw) || 0;
  let complex = 0;
  if (load && bw) {
    const pct = Math.floor((load / bw) * 100 / 5) * 5 + (f ? 10 : 0);
    complex = pct < 20 ? 10 : pct >= 65 ? 150 : { 20: 20, 25: 30, 30: 40, 35: 55, 40: 70, 45: 85, 50: 100, 55: 115, 60: 130 }[pct];
  }
  const parts = { complex, pushups: t.pushups * (f ? 3 : 2), pullups: t.pullups * (f ? 10 : 5), t2b: t.t2b * 5, burpees: t.burpees };
  const total = Object.values(parts).reduce((a, b) => a + b, 0);
  const level = total >= 550 ? 'Elite' : total >= 450 ? 'Oro' : total >= 350 ? 'Argento' : total >= 250 ? 'Bronzo' : 'Base';
  return { parts, total, level };
}
me.post('/leveltest', (req, res) => {
  const b = req.body || {}, n = (v, hi) => Math.min(hi, Math.max(0, Math.floor(Number(v) || 0)));
  const t = { sex: b.sex === 'f' ? 'f' : 'm', bw: Math.min(250, Math.max(0, Number(b.bw) || 0)), kb1: n(b.kb1, 64), kb2: n(b.kb2, 64), pushups: n(b.pushups, 300), pullups: n(b.pullups, 100), t2b: n(b.t2b, 100), burpees: n(b.burpees, 300) };
  if (!t.bw) return res.status(400).json({ error: 'Scrivi il tuo peso corporeo' });
  (req.user.levelTests ||= []).push({ id: crypto.randomBytes(6).toString('hex'), date: today(), ...t, ...levelScore(t) });
  save();
  res.json(req.user.levelTests);
});
me.delete('/leveltest/:id', (req, res) => {
  req.user.levelTests = (req.user.levelTests || []).filter((x) => x.id !== req.params.id);
  save();
  res.json(req.user.levelTests);
});
me.put('/weight', (req, res) => {
  const { date = today(), kg } = req.body || {};
  req.user.weights = req.user.weights.filter((w) => w.date !== date);
  if (Number(kg) > 0) req.user.weights.push({ date, kg: Number(kg) });
  req.user.weights.sort((a, b) => a.date.localeCompare(b.date));
  save();
  res.json(req.user.weights);
});
me.post('/food', (req, res) => {
  const { date = today(), name = '', kcal = 0, protein = 0, carbs = 0, fat = 0, meal = '' } = req.body || {};
  if (!String(name).trim()) return res.status(400).json({ error: 'Scrivi cosa hai mangiato' });
  const g = (x) => Math.round(Number(x) || 0);
  // se mancano le kcal ma ci sono i macro, le calcolo (4/4/9 kcal per grammo)
  const k = g(kcal) || g(protein) * 4 + g(carbs) * 4 + g(fat) * 9;
  const f = { id: newId(), date, name: String(name).trim(), kcal: k, protein: g(protein), carbs: g(carbs), fat: g(fat), meal };
  req.user.food.push(f);
  save();
  res.json(f);
});
me.delete('/food/:id', (req, res) => {
  req.user.food = req.user.food.filter((f) => f.id !== req.params.id);
  save();
  res.json({ ok: true });
});

const photoUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(PRIVATE, req.user.id);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => cb(null, newId() + (path.extname(file.originalname).toLowerCase() || '.jpg')),
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\//.test(file.mimetype)),
});
me.post('/photos', photoUpload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Carica una foto' });
  const p = { id: newId(), file: req.file.filename, date: req.body.date || today(), kind: req.body.kind || 'progress' };
  // card del Quality Test: prova e ripetizioni contate dalla fotocamera
  if (p.kind === 'qtest' && ['pushups', 'pullups', 't2b', 'burpees'].includes(req.body.qtEx)) {
    const n = (v) => Math.min(500, Math.max(0, Math.floor(Number(v) || 0)));
    p.qt = { ex: req.body.qtEx, valid: n(req.body.qtValid), bad: n(req.body.qtBad) };
  }
  // foto dei checkpoint di REBUILD: ciclo, momento (inizio / fine blocco) e lato
  if (p.kind === 'rebuild') p.rb = { cycle: String(req.body.rbCycle || '').slice(0, 20), cp: String(req.body.rbCp || '').slice(0, 30), view: ['front', 'side', 'back'].includes(req.body.rbView) ? req.body.rbView : 'front' };
  if (p.kind === 'kbf') p.kb = { cycle: String(req.body.kbCycle || '').slice(0, 20), cp: ['start', 'w6', 'w12'].includes(req.body.kbCp) ? req.body.kbCp : 'start', view: ['front', 'side', 'back'].includes(req.body.kbView) ? req.body.kbView : 'front' };
  req.user.photos.push(p);
  save();
  res.json(p);
});
me.get('/photos/:file', (req, res) => {
  const p = req.user.photos.find((x) => x.file === req.params.file);
  if (!p) return res.status(404).end();
  res.sendFile(path.join(PRIVATE, req.user.id, p.file));
});
me.delete('/photos/:id', (req, res) => {
  const p = req.user.photos.find((x) => x.id === req.params.id);
  if (p) fs.rm(path.join(PRIVATE, req.user.id, p.file), () => {});
  req.user.photos = req.user.photos.filter((x) => x.id !== req.params.id);
  save();
  res.json({ ok: true });
});
// ---- community: profilo, chat di gruppo, messaggi privati ------------------------
const avatarUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { const d = path.join(DATA_DIR, 'avatars'); fs.mkdirSync(d, { recursive: true }); cb(null, d); },
    filename: (req, file, cb) => cb(null, newId() + (path.extname(file.originalname).toLowerCase() || '.jpg')),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\//.test(file.mimetype)),
});
me.put('/community', (req, res) => {
  const u = req.user, c = (u.community ||= { joined: false, bio: '', avatar: '', blocked: [] });
  if (typeof req.body.bio === 'string') c.bio = req.body.bio.trim().slice(0, 200);
  if (typeof req.body.joined === 'boolean') c.joined = req.body.joined;
  save();
  res.json(publicUser(u));
});
me.post('/avatar', avatarUpload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Carica una foto' });
  const c = (req.user.community ||= { joined: false, bio: '', avatar: '', blocked: [] });
  if (c.avatar) fs.rm(path.join(DATA_DIR, 'avatars', c.avatar), () => {});
  c.avatar = req.file.filename;
  save();
  res.json(publicUser(req.user));
});
me.post('/block/:id', (req, res) => {
  const c = (req.user.community ||= { joined: false, bio: '', avatar: '', blocked: [] });
  const b = new Set(c.blocked || []);
  b.has(req.params.id) ? b.delete(req.params.id) : b.add(req.params.id);
  c.blocked = [...b];
  save();
  res.json({ blocked: c.blocked });
});

// il coach (account con l'email di settings.coachEmail o GMAIL_USER) scrive a tutti in privato, anche a chi non è nella community
const coachUser = () => { const e = String(db.settings.coachEmail || process.env.GMAIL_USER || '').trim().toLowerCase(); return e ? db.users.find((u) => u.email === e) : null; };
const isCoach = (u) => !!u && u.id === coachUser()?.id;
const inCommunity = (u) => u && (u.community?.joined || isCoach(u)) && !u.community?.banned;
const card = (u) => ({ id: u.id, name: u.name, bio: u.community?.bio || '', avatar: u.community?.avatar ? `/api/avatars/${u.community.avatar}` : '', since: u.joined, workouts: u.history.length });
const dmKey = (a, b) => `dm:${[a, b].sort().join(':')}`;
const blockedBy = (u, otherId) => (u.community?.blocked || []).includes(otherId);
function community(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Accedi per continuare' });
  if (!canUse(req.user)) return res.status(402).json({ error: 'Abbonamento non attivo', inactive: true });
  if (req.user.community?.banned) return res.status(403).json({ error: 'Sei stato escluso dalla community' });
  const coach = coachUser();
  const coachRoute = coach && (req.path === '/unread' || req.path.startsWith(`/chat/dm-${coach.id}`));
  if (isClient(req.user) && !coachRoute) return res.status(403).json({ error: 'La community non è inclusa nel coaching' });
  if (!inCommunity(req.user) && !coachRoute) return res.status(409).json({ error: 'Entra prima nella community', notJoined: true });
  next();
}
const cm = express.Router();
cm.use((req, res, next) => { req.user = currentUser(req); next(); }, community);
app.get('/api/avatars/:file', (req, res) => {
  if (!currentUser(req) && !isAdmin(req) && !staffOf(req)) return res.status(401).end();
  res.sendFile(path.join(DATA_DIR, 'avatars', path.basename(req.params.file)));
});
cm.get('/members', (req, res) => res.json(db.users.filter((u) => inCommunity(u) && canUse(u)).map(card)));
cm.get('/members/:id', (req, res) => {
  const u = db.users.find((x) => x.id === req.params.id && inCommunity(x));
  if (!u) return res.status(404).json({ error: 'Membro non trovato' });
  res.json({ ...card(u), blocked: blockedBy(req.user, u.id) });
});
// argomenti della community (come i "topic" di Telegram): li crea e li toglie Alessio dal pannello
const topics = () => (Array.isArray(db.settings.topics) ? db.settings.topics : []).filter((t) => t?.id && t.title);
const roomParam = (key) => (key.startsWith('topic:') ? `topic-${key.slice(6)}` : key); // chiave interna → indirizzo della stanza
const isGroup = (key) => key === 'general' || key.startsWith('topic:');
const roomLabel = (key) => (key === 'general' ? 'Generale' : key.startsWith('topic:') ? topics().find((t) => `topic:${t.id}` === key)?.title || 'Argomento' : 'Messaggio privato');
// room: "general", "topic-<id>" oppure "dm-<idAltro>"
function resolveRoom(req, res) {
  const r = req.params.room;
  if (r === 'general') return { key: 'general' };
  if (r.startsWith('topic-')) { const t = topics().find((x) => x.id === r.slice(6)); if (!t) { res.status(404).json({ error: 'Argomento non trovato' }); return null; } return { key: `topic:${t.id}`, topic: t }; }
  const other = r.startsWith('dm-') && db.users.find((x) => x.id === r.slice(3));
  if (!other || other.id === req.user.id || (!inCommunity(other) && !isCoach(req.user))) { res.status(404).json({ error: 'Chat non trovata' }); return null; }
  return { key: dmKey(req.user.id, other.id), other };
}
const msgOut = (m) => { const u = db.users.find((x) => x.id === m.from);
  // risposta a un messaggio (come WhatsApp): nome e inizio del messaggio citato
  const q = m.replyTo && db.messages.find((x) => x.id === m.replyTo), qu = q && db.users.find((x) => x.id === q.from);
  const reply = q ? { id: q.id, name: qu?.name || 'Ex membro', text: q.deleted ? 'Messaggio eliminato' : (q.photo ? `📷 ${q.text || 'Foto'}` : q.voice ? '🎤 Vocale' : q.clip ? `🎥 ${q.text || 'Video'}` : q.text).slice(0, 120) } : null;
  return { id: m.id, ts: m.ts, text: m.deleted ? '' : m.text, deleted: !!m.deleted, photo: m.photo && !m.deleted ? `/api/chatphotos/${m.photo}` : '', video: !!m.video, clip: m.clip ? (m.clipGone ? 'gone' : `/api/coachclips/${m.clip}`) : '', voice: m.voice && !m.deleted ? `/api/coachvoice/${m.voice}` : '', dur: m.dur || 0, from: m.from, name: u?.name || 'Ex membro', avatar: u?.community?.avatar ? `/api/avatars/${u.community.avatar}` : '', reply, likes: m.likes || [] }; };
cm.get('/rooms', (req, res) => {
  const me_ = req.user.id, lr = req.user.lastRead || {};
  const rooms = new Map([['general', { room: 'general', title: 'Generale', emoji: '💬', group: true, last: null, unread: 0 }]]);
  for (const t of topics()) rooms.set(`topic-${t.id}`, { room: `topic-${t.id}`, title: t.title, emoji: t.emoji || '#', desc: t.desc || '', group: true, last: null, unread: 0 });
  for (const m of db.messages) {
    let key;
    if (m.room === 'general') key = 'general';
    else if (m.room.startsWith('topic:')) { key = `topic-${m.room.slice(6)}`; if (!rooms.has(key)) continue; }
    else if (m.room.startsWith('dm:') && m.room.split(':').includes(me_)) {
      const otherId = m.room.split(':').slice(1).find((x) => x !== me_);
      if (blockedBy(req.user, otherId)) continue;
      key = `dm-${otherId}`;
      if (!rooms.has(key)) { const o = db.users.find((x) => x.id === otherId); rooms.set(key, { room: key, title: o?.name || 'Ex membro', avatar: o?.community?.avatar ? `/api/avatars/${o.community.avatar}` : '', last: null, unread: 0 }); }
    } else continue;
    const r = rooms.get(key);
    if (r.group && blockedBy(req.user, m.from)) continue;
    r.last = { text: m.deleted ? 'Messaggio eliminato' : (m.photo ? `📷 ${m.text || 'Foto'}` : m.voice ? '🎤 Vocale' : m.clip ? `🎥 ${m.text || 'Video'}` : m.text).slice(0, 80), ts: m.ts, mine: m.from === me_, name: r.group ? (db.users.find((x) => x.id === m.from)?.name || '').split(' ')[0] : '' };
    if (m.from !== me_ && m.ts > (lr[key] || 0)) r.unread++;
  }
  // generale e argomenti nell'ordine scelto da Alessio; i privati dal più recente
  const all = [...rooms.values()], groups = all.filter((r) => r.group), dms = all.filter((r) => !r.group).sort((a, b) => (b.last?.ts || 0) - (a.last?.ts || 0));
  res.json([...groups, ...dms]);
});
cm.get('/chat/:room', (req, res) => {
  const r = resolveRoom(req, res);
  if (!r) return;
  const after = Number(req.query.after) || 0;
  // nuovi messaggi + quelli cambiati (cuori, eliminati) dopo l'ultimo controllo
  const list = db.messages.filter((m) => m.room === r.key && (m.ts > after || (after && (m.ut || 0) > after)) && !blockedBy(req.user, m.from)).slice(-200).map(msgOut);
  (req.user.lastRead ||= {})[req.params.room] = Date.now();
  res.json({ messages: list, other: r.other ? card(r.other) : null, blocked: r.other ? blockedBy(req.user, r.other.id) : false, topic: r.topic ? { title: r.topic.title, emoji: r.topic.emoji || '#', desc: r.topic.desc || '' } : r.key === 'general' ? { title: 'Generale', emoji: '💬', desc: 'La chat di tutti: presentati, racconta i tuoi allenamenti, fai domande.' } : null });
});
// risposta valida solo a un messaggio della stessa stanza
const replyOf = (req, r) => { const id = String(req.body?.replyTo || ''); const q = id && db.messages.find((x) => x.id === id && x.room === r.key); return q ? { replyTo: q.id } : {}; };
cm.post('/chat/:room', (req, res) => {
  const r = resolveRoom(req, res);
  if (!r) return;
  const text = String(req.body?.text || '').trim().slice(0, 1000);
  if (!text) return res.status(400).json({ error: 'Scrivi un messaggio' });
  if (r.other && (blockedBy(r.other, req.user.id) || blockedBy(req.user, r.other.id))) return res.status(403).json({ error: 'Non puoi scrivere a questo membro' });
  const last = db.messages.findLast?.((m) => m.from === req.user.id);
  if (last && Date.now() - last.ts < 1000) return res.status(429).json({ error: 'Piano, un messaggio alla volta' });
  const m = { id: newId(), room: r.key, from: req.user.id, text, ts: Date.now(), ...replyOf(req, r) };
  db.messages.push(m);
  if (db.messages.length > 20000) for (const old of db.messages.splice(0, db.messages.length - 20000)) if (old.photo) fs.rm(path.join(DATA_DIR, 'chatphotos', old.photo), () => {});
  (req.user.lastRead ||= {})[req.params.room] = m.ts;
  save();
  res.json(msgOut(m));
  notifyCoach(req.user, r, m);
  chatPush(req.user, r, m);
});
// ---- foto in chat: il telefono le riduce prima (≈1280 px), qui un tetto di 3 MB e 10 foto al giorno a testa
const PHOTO_DIR = path.join(DATA_DIR, 'chatphotos');
const PHOTOS_PER_DAY = 10;
const chatPhotoUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { fs.mkdirSync(PHOTO_DIR, { recursive: true }); cb(null, PHOTO_DIR); },
    filename: (req, file, cb) => cb(null, crypto.randomBytes(12).toString('hex') + '.jpg'),
  }),
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(file.mimetype)),
});
cm.post('/chat/:room/photo', chatPhotoUpload.single('file'), (req, res) => {
  const drop = () => req.file && fs.rm(req.file.path, () => {});
  const r = resolveRoom(req, res);
  if (!r) return drop();
  if (!req.file) return res.status(400).json({ error: 'Scegli una foto (JPG o PNG, max 3 MB)' });
  if (r.other && (blockedBy(r.other, req.user.id) || blockedBy(req.user, r.other.id))) { drop(); return res.status(403).json({ error: 'Non puoi scrivere a questo membro' }); }
  const today_ = db.messages.filter((m) => m.from === req.user.id && (m.photo || m.hadPhoto) && Date.now() - m.ts < 864e5).length;
  if (today_ >= PHOTOS_PER_DAY) { drop(); return res.status(429).json({ error: `Puoi mandare al massimo ${PHOTOS_PER_DAY} foto al giorno` }); }
  const m = { id: newId(), room: r.key, from: req.user.id, text: String(req.body?.text || '').trim().slice(0, 1000), photo: req.file.filename, ts: Date.now(), ...replyOf(req, r) };
  db.messages.push(m);
  (req.user.lastRead ||= {})[req.params.room] = m.ts;
  save();
  res.json(msgOut(m));
  notifyCoach(req.user, r, m);
  chatPush(req.user, r, m);
});
// nomi casuali e lunghi: si vedono solo dall'app (membro, admin o staff)
app.get('/api/chatphotos/:file', (req, res) => {
  if (!currentUser(req) && !isAdmin(req) && !staffOf(req)) return res.status(401).end();
  res.set('Cache-Control', 'private, max-age=604800');
  res.sendFile(path.join(PHOTO_DIR, path.basename(req.params.file)), (err) => err && res.status(404).end());
});
// ---- coaching: video dell'esecuzione nella chat con il coach (il telefono lo rimpicciolisce prima), si cancellano dopo 30 giorni
const CLIP_DIR = path.join(PRIVATE, 'coachclips'), CLIP_DAYS = 30;
const clipUpload = multer({
  storage: multer.diskStorage({ destination: (req, file, cb) => { fs.mkdirSync(CLIP_DIR, { recursive: true }); cb(null, CLIP_DIR); },
    filename: (req, file, cb) => cb(null, crypto.randomBytes(12).toString('hex') + (/webm/.test(file.mimetype) ? '.webm' : '.mp4')) }),
  limits: { fileSize: 80 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^video\//.test(file.mimetype)),
});
cm.post('/chat/:room/clip', clipUpload.single('file'), (req, res) => {
  const drop = () => req.file && fs.rm(req.file.path, () => {});
  const r = resolveRoom(req, res);
  if (!r) return drop();
  const coach = coachUser();
  if (!r.other || !coach || ![req.user.id, r.other.id].includes(coach.id)) { drop(); return res.status(403).json({ error: 'I video si mandano solo nella chat del coaching' }); }
  if (!req.file) return res.status(400).json({ error: 'Video troppo grande o formato non valido (max 80 MB)' });
  const m = { id: newId(), room: r.key, from: req.user.id, text: String(req.body?.text || '').trim().slice(0, 1000), clip: req.file.filename, ts: Date.now() };
  db.messages.push(m);
  (req.user.lastRead ||= {})[req.params.room] = m.ts;
  save();
  res.json(msgOut(m));
  notifyCoach(req.user, r, { ...m, text: `🎥 Video${m.text ? `: ${m.text}` : ''}` });
  chatPush(req.user, r, { ...m, text: `🎥 Video${m.text ? `: ${m.text}` : ''}` });
});
// ---- coaching: messaggi vocali nella chat con il coach (registrati dal telefono, restano come i messaggi)
const VOICE_DIR = path.join(PRIVATE, 'coachvoice');
const voiceUpload = multer({
  storage: multer.diskStorage({ destination: (req, file, cb) => { fs.mkdirSync(VOICE_DIR, { recursive: true }); cb(null, VOICE_DIR); },
    filename: (req, file, cb) => cb(null, crypto.randomBytes(12).toString('hex') + (/webm/.test(file.mimetype) ? '.webm' : /ogg/.test(file.mimetype) ? '.ogg' : '.m4a')) }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^audio\//.test(file.mimetype)),
});
cm.post('/chat/:room/voice', voiceUpload.single('file'), (req, res) => {
  const drop = () => req.file && fs.rm(req.file.path, () => {});
  const r = resolveRoom(req, res);
  if (!r) return drop();
  const coach = coachUser();
  if (!r.other || !coach || ![req.user.id, r.other.id].includes(coach.id)) { drop(); return res.status(403).json({ error: 'I vocali si mandano solo nella chat del coaching' }); }
  if (!req.file) return res.status(400).json({ error: 'Vocale troppo lungo o formato non valido' });
  const dur = Math.max(1, Math.min(900, Math.round(Number(req.body?.dur) || 0)));
  const m = { id: newId(), room: r.key, from: req.user.id, text: '', voice: req.file.filename, dur, ts: Date.now() };
  db.messages.push(m);
  (req.user.lastRead ||= {})[req.params.room] = m.ts;
  save();
  res.json(msgOut(m));
  const t = `🎤 Messaggio vocale (${Math.floor(dur / 60)}:${String(dur % 60).padStart(2, '0')})`;
  notifyCoach(req.user, r, { ...m, text: t });
  chatPush(req.user, r, { ...m, text: t });
});
app.get('/api/coachvoice/:file', (req, res) => {
  const f = path.basename(req.params.file), m = db.messages.find((x) => x.voice === f && !x.deleted);
  const u = currentUser(req);
  if (!m || !(isAdmin(req) || (u && m.room.split(':').includes(u.id)))) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=604800');
  res.sendFile(path.join(VOICE_DIR, f), (err) => err && res.status(404).end());
});
// solo chi è nella chat (cliente e coach) e l'admin
app.get('/api/coachclips/:file', (req, res) => {
  const f = path.basename(req.params.file), m = db.messages.find((x) => x.clip === f && !x.clipGone);
  const u = currentUser(req);
  if (!m || !(isAdmin(req) || (u && m.room.split(':').includes(u.id)))) return res.status(404).end();
  res.sendFile(path.join(CLIP_DIR, f), (err) => err && res.status(404).end());
});
function clipCleanup() {
  const limit = Date.now() - CLIP_DAYS * 864e5;
  let n = 0;
  for (const m of db.messages) if (m.clip && !m.clipGone && m.ts < limit) { fs.rm(path.join(CLIP_DIR, m.clip), () => {}); m.clipGone = true; n++; }
  if (n) save();
}
setInterval(() => { try { clipCleanup(); } catch {} }, 6 * 3600e3);
setTimeout(() => { try { clipCleanup(); } catch {} }, 60e3);
// ❤️ mi piace (come Instagram): metti/togli; a chi ha scritto arriva la notifica (una volta sola per persona)
cm.post('/like/:id', (req, res) => {
  const m = db.messages.find((x) => x.id === req.params.id && !x.deleted);
  const me_ = req.user.id;
  const visible = m && (m.room === 'general' || topics().some((t) => `topic:${t.id}` === m.room) || (m.room.startsWith('dm:') && m.room.split(':').includes(me_)));
  if (!visible) return res.status(404).json({ error: 'Messaggio non trovato' });
  const on = !(m.likes || []).includes(me_);
  m.likes = on ? [...(m.likes || []), me_] : (m.likes || []).filter((x) => x !== me_);
  m.ut = Date.now();
  save();
  res.json({ likes: m.likes });
  const to = db.users.find((x) => x.id === m.from);
  if (on && to && to.id !== me_ && !blockedBy(to, me_) && !(m.likeNotified || []).includes(me_)) {
    (m.likeNotified ||= []).push(me_);
    const text = (m.photo ? `📷 ${m.text || 'la tua foto'}` : m.text || '').slice(0, 80);
    pushTo(to, { title: `❤️ ${isCoach(req.user) ? 'Alessio' : req.user.name} ha messo mi piace`, body: text, url: `/#/chat/${isGroup(m.room) ? roomParam(m.room) : `dm-${me_}`}`, tag: `like-${m.id}` }, 'chat');
  }
});
cm.post('/report/:id', (req, res) => {
  const m = db.messages.find((x) => x.id === req.params.id);
  if (!m) return res.status(404).end();
  if (!db.reports.some((x) => x.messageId === m.id && x.by === req.user.id)) db.reports.push({ id: newId(), messageId: m.id, by: req.user.id, reason: String(req.body?.reason || '').slice(0, 200), ts: Date.now() });
  save();
  res.json({ ok: true });
});
// quando un membro scrive al coach, al coach arriva un'email di avviso (al massimo una ogni 30 minuti per chat)
const coachPings = {};
function notifyCoach(from, r, m) {
  const coach = coachUser();
  if (!coach || !r.other || r.other.id !== coach.id || !mailer.configured()) return;
  if (Date.now() - (coachPings[r.key] || 0) < 30 * 60 * 1000) return;
  coachPings[r.key] = Date.now();
  const link = `${process.env.APP_URL || 'https://un-member.onrender.com'}/#/chat/dm-${from.id}`;
  const text = m.text || '📷 Foto';
  mailer.send({ to: process.env.GMAIL_USER || coach.email, subject: `💬 ${from.name} ti ha scritto nell'app`,
    body: `${from.name} (${from.email}) ti ha scritto nella chat dell'app:\n\n${text}\n\nRispondi dall'app: ${link}`,
    htmlBody: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;max-width:560px"><p><b>${escHtml(from.name)}</b> (${escHtml(from.email)}) ti ha scritto nella chat dell'app:</p><blockquote style="margin:0;padding:10px 14px;border-left:3px solid #ff7a00;background:#f6f6f6;white-space:pre-line">${escHtml(text)}</blockquote><p style="margin:22px 0"><a href="${link}" style="background:#ff7a00;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 22px;border-radius:10px;display:inline-block">Rispondi nell'app</a></p><p style="color:#777;font-size:13px">Apri il link con il tuo account UN-COACH.</p></div>` }).catch(() => {});
}
const escHtml = (x) => String(x || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
cm.get('/unread', (req, res) => {
  const lr = req.user.lastRead || {}, me_ = req.user.id, coach = coachUser();
  let n = 0, nc = 0;
  for (const m of db.messages) {
    if (m.from === me_ || blockedBy(req.user, m.from)) continue;
    if (m.room.startsWith('dm:') && m.room.split(':').includes(me_) && m.ts > (lr[`dm-${m.from}`] || 0)) { n++; if (m.from === coach?.id) nc++; }
  }
  res.json({ dm: n, coach: nc, coachRoom: coach && coach.id !== me_ ? `dm-${coach.id}` : '' });
});
app.use('/api/community', cm);

// Voce del player = Giuseppe (Azure, it-IT-GiuseppeMultilingualNeural: italiano con i nomi inglesi pronunciati bene).
// Ogni frase si genera una volta sola e resta in data/tts; senza chiave Azure risponde 404 e il player usa la voce del telefono.
const TTS_DIR = path.join(DATA_DIR, 'tts'), ttsDay = { d: '', n: {} };
me.get('/tts', async (req, res) => {
  const key = process.env.AZURE_SPEECH_KEY || db.tts?.key, region = process.env.AZURE_SPEECH_REGION || db.tts?.region || 'westeurope';
  if (!key) return res.status(404).end();
  const t = String(req.query.t || '').replace(/\s+/g, ' ').trim().slice(0, 400);
  if (!/[a-zà-ù0-9]/i.test(t)) return res.status(400).end();
  const f = path.join(TTS_DIR, crypto.createHash('sha1').update('giuseppe1|' + t).digest('hex') + '.mp3');
  res.set('Cache-Control', 'private, max-age=2592000');
  if (fs.existsSync(f)) return res.type('audio/mpeg').sendFile(f);
  const d = romeToday(); if (ttsDay.d !== d) { ttsDay.d = d; ttsDay.n = {}; }
  if ((ttsDay.n[req.user.id] = (ttsDay.n[req.user.id] || 0) + 1) > 400) return res.status(429).end(); // frasi nuove al giorno per persona
  const x = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  try {
    const r = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, { method: 'POST', headers: { 'Ocp-Apim-Subscription-Key': key, 'Content-Type': 'application/ssml+xml', 'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3', 'User-Agent': 'un-member' },
      body: `<speak version="1.0" xml:lang="it-IT"><voice name="it-IT-GiuseppeMultilingualNeural"><lang xml:lang="it-IT"><prosody rate="+6%">${x(t)}</prosody></lang></voice></speak>` });
    if (!r.ok) return res.status(502).end();
    const buf = Buffer.from(await r.arrayBuffer());
    fs.mkdirSync(TTS_DIR, { recursive: true }); fs.writeFileSync(f, buf);
    res.type('audio/mpeg').send(buf);
  } catch { res.status(502).end(); }
});
app.use('/api/me', me);

// ---- API admin -------------------------------------------------------------
// Login staff (delegati): email + password, ricevono un token per il pannello.
app.post('/api/admin/login', (req, res) => {
  const st = db.staff.find((x) => x.email === String(req.body?.email || '').trim().toLowerCase());
  if (!st || !checkPassword(String(req.body?.password || ''), st.password)) return res.status(401).json({ error: 'Email o password sbagliate' });
  const token = crypto.randomBytes(24).toString('hex');
  db.staffSessions[token] = { staffId: st.id, created: Date.now() };
  save();
  res.json({ token, name: st.name, role: 'staff' });
});

const admin = express.Router();
// Proprietario (ADMIN_KEY): tutto. Staff: solo membri, accessi, pre-attivazioni e nutrizione.
const STAFF_PATHS = /^\/(ping|users|pending|moderation)(\/|$)/;
admin.use((req, res, next) => {
  if (isAdmin(req)) { req.who = 'Admin'; req.role = 'owner'; return next(); }
  const st = staffOf(req);
  if (!st) return res.status(401).json({ error: 'Accesso admin non valido' });
  if (!STAFF_PATHS.test(req.path)) return res.status(403).json({ error: 'Sezione riservata al proprietario' });
  req.who = st.name; req.role = 'staff';
  next();
});

ig.admin(admin);
admin.get('/ping', (req, res) => res.json({ ok: true, role: req.role, name: req.who }));
// prima di pubblicare: chi ha l'app aperta adesso e chi si sta allenando (escluso il coach/Alessio)
admin.get('/live', (req, res) => {
  const l = db.users.filter((u) => liveOf(u) && !qtTester(u)).map((u) => ({ name: u.name, workout: liveOf(u).workout }));
  res.json({ inApp: l.length, inWorkout: l.filter((x) => x.workout).length, users: l });
});
admin.get('/settings', (req, res) => { if (req.role !== 'owner') return res.status(403).end(); res.json(db.settings); });
admin.put('/settings', (req, res) => {
  if (req.body?.funnelOn && !db.settings.funnelOn) db.funnelFrom = today(); // il funnel vale per le prove che iniziano da oggi
  const b = { ...req.body }; if (Array.isArray(b.plans)) b.plans = b.plans.map(({ was, promo, ...x }) => x);
  db.settings = { ...db.settings, ...b };
  save();
  res.json(db.settings);
});

// CRUD generico per esercizi, programmi, tips e challenge
// cancella dal disco un file caricato quando nessun elemento lo usa più (video sostituito o elemento eliminato)
function dropUploads(old) {
  const used = JSON.stringify(db);
  for (const v of Object.values(old || {})) {
    if (typeof v === 'string' && /^\/uploads\/[\w.-]+$/.test(v) && !used.includes(`"${v}"`)) fs.rm(path.join(UPLOADS, path.basename(v)), () => {});
  }
}
function crud(name, defaults, beforeDelete, afterSave) {
  admin.get(`/${name}`, (req, res) => res.json(db[name]));
  admin.post(`/${name}`, (req, res) => {
    const x = { ...defaults(), ...req.body, id: newId() };
    db[name].push(x);
    save();
    res.json(x);
  });
  admin.put(`/${name}/:id`, (req, res) => {
    const i = db[name].findIndex((x) => x.id === req.params.id);
    if (i < 0) return res.status(404).end();
    const old = db[name][i];
    db[name][i] = { ...req.body, id: req.params.id };
    afterSave?.(db[name][i]);
    save();
    dropUploads(old);
    res.json(db[name][i]);
  });
  admin.delete(`/${name}/:id`, (req, res) => {
    const err = beforeDelete?.(req.params.id);
    if (err) return res.status(409).json({ error: err });
    const old = db[name].find((x) => x.id === req.params.id);
    db[name] = db[name].filter((x) => x.id !== req.params.id);
    save();
    dropUploads(old);
    res.json({ ok: true });
  });
}
const usesExercise = (id) => db.programs.some((p) => (p.workouts || []).some((w) => (w.phases || []).some((ph) => (ph.blocks || []).some((b) => (b.items || []).some((it) => it.exerciseId === id)))));
crud('exercises', () => ({ name: 'Nuovo esercizio', category: '', cues: '', video: '', repsInVideo: '', secPerRep: '', easierId: '', harderId: '' }), (id) => {
  if (usesExercise(id)) return 'Esercizio usato in un programma: toglilo prima dal programma';
  for (const e of db.exercises) {
    if (e.easierId === id) e.easierId = '';
    if (e.harderId === id) e.harderId = '';
  }
}, (ex) => {
  // collegamento nei due sensi: se B è la versione più facile di A, A diventa la più difficile di B (se B non ne ha già una)
  if (ex.easierId === ex.id) ex.easierId = '';
  if (ex.harderId === ex.id) ex.harderId = '';
  const easier = db.exercises.find((e) => e.id === ex.easierId);
  if (easier && !easier.harderId) easier.harderId = ex.id;
  const harder = db.exercises.find((e) => e.id === ex.harderId);
  if (harder && !harder.easierId) harder.easierId = ex.id;
});
crud('programs', () => ({ title: 'Nuovo programma', subtitle: '', kind: 'base', startDate: '', level: 'Principiante', weeks: 8, description: '', cover: '', published: false, workouts: [] }));
crud('tips', () => ({ title: 'Nuovo consiglio', text: '', image: '', start: '', end: '', published: false }));
crud('tutorials', () => ({ title: 'Nuovo tutorial', category: 'Swing', level: 'Tutti', minutes: '', videoUrl: '', description: '', exerciseId: '', published: false }));
admin.get('/moderation', (req, res) => {
  const name = (id) => db.users.find((u) => u.id === id)?.name || 'Ex membro';
  const reports = db.reports.map((r) => { const m = db.messages.find((x) => x.id === r.messageId); return m && { ...r, byName: name(r.by), message: { ...m, name: name(m.from), where: roomLabel(m.room) } }; }).filter(Boolean).reverse();
  const general = db.messages.filter((m) => isGroup(m.room)).slice(-150).reverse().map((m) => ({ ...m, name: name(m.from), where: roomLabel(m.room) }));
  const banned = db.users.filter((u) => u.community?.banned).map((u) => ({ id: u.id, name: u.name, email: u.email }));
  res.json({ reports, general, banned });
});
admin.delete('/moderation/messages/:id', (req, res) => {
  const m = db.messages.find((x) => x.id === req.params.id);
  if (m) { m.deleted = true; m.text = ''; m.ut = Date.now(); if (m.photo) { fs.rm(path.join(PHOTO_DIR, m.photo), () => {}); m.photo = ''; m.hadPhoto = true; } }
  db.reports = db.reports.filter((r) => r.messageId !== req.params.id);
  save();
  res.json({ ok: true });
});
admin.delete('/moderation/reports/:id', (req, res) => { db.reports = db.reports.filter((r) => r.id !== req.params.id); save(); res.json({ ok: true }); });
admin.post('/moderation/ban/:userId', (req, res) => {
  const u = db.users.find((x) => x.id === req.params.userId);
  if (!u) return res.status(404).end();
  u.community = { ...(u.community || {}), banned: !!req.body?.banned };
  save();
  res.json({ ok: true, banned: u.community.banned });
});
crud('challenges', () => ({ title: 'Nuova challenge', description: '', unit: 'ripetizioni', dailyTarget: 100, start: today(), end: '', published: false }));

admin.get('/users', (req, res) => res.json(db.users.map((u) => ({
  id: u.id, name: u.name, email: u.email, joined: u.joined, workouts: u.history.length,
  lastWorkout: u.history.at(-1)?.date || '', accessUntil: u.accessUntil || '', active: hasAccess(u), trialUntil: u.trialUntil || '', trial: inTrial(u), trialMails: u.trialMails || {},
  accessLog: (u.accessLog || []).slice(-5), nutrition: { ...DEFAULT_NUTRITION, ...(u.nutrition || {}) },
  profile: { sex: u.profile?.sex, birthYear: u.profile?.birthYear, heightCm: u.profile?.heightCm, goal: u.profile?.goal, trainingDays: u.profile?.trainingDays }, quiz: u.quiz || null,
  weight: u.weights.at(-1)?.kg || '',
  source: u.source || null,
  inApp: !!liveOf(u), inWorkout: liveOf(u)?.workout || '', owner: qtTester(u),
  extraWeeks: u.extraWeeks || 0, androidWeek: u.androidWeek || '', device: u.device || null, devSeen: u.devSeen || {}, lastSeen: u.lastSeen || '', visits: u.visits || 0, convertedFromTrial: u.convertedFromTrial || '', trialStart: u.trialStart || '',
  days7: (u.activeDays || []).filter((d) => d >= new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10)).length,
  days30: (u.activeDays || []).filter((d) => d >= new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10)).length,
}))));
admin.post('/users/:id/access', (req, res) => {
  const u = db.users.find((x) => x.id === req.params.id);
  if (!u) return res.status(404).end();
  if (req.body?.revoke) {
    u.accessUntil = '';
    (u.accessLog ||= []).push({ date: new Date().toISOString(), months: 0, by: req.who, until: 'revocato' });
  } else {
    const m = Number(req.body?.months);
    if (![1, 3, 6, 12].includes(m)) return res.status(400).json({ error: 'Scegli 1, 3, 6 o 12 mesi' });
    grant(u, m, req.who);
  }
  save();
  res.json({ accessUntil: u.accessUntil, active: hasAccess(u), accessLog: u.accessLog.slice(-5) });
});
// attiva la settimana di prova a un iscritto (se non l'ha già fatta)
admin.post('/users/:id/trial', (req, res) => {
  const u = db.users.find((x) => x.id === req.params.id);
  if (!u) return res.status(404).end();
  if (!trialAvailable(u)) return res.status(409).json({ error: hasAccess(u) ? 'Ha già un abbonamento attivo' : 'Ha già usato la prova (o la prova è disattivata)' });
  startTrial(u); save();
  res.json({ trialUntil: u.trialUntil });
});
// link per la nuova password da mandare a mano (es. su WhatsApp) se l'email non arriva
admin.post('/users/:id/reset-link', (req, res) => {
  const u = db.users.find((x) => x.id === req.params.id);
  if (!u) return res.status(404).end();
  res.json({ link: resetLink(u) });
});
admin.put('/users/:id/nutrition', (req, res) => {
  const u = db.users.find((x) => x.id === req.params.id);
  if (!u) return res.status(404).end();
  const { kcal = '', p, c, f, note = '', byCoach } = req.body || {};
  if (byCoach && Number(p) + Number(c) + Number(f) !== 100) return res.status(400).json({ error: 'Le percentuali devono fare 100' });
  u.nutrition = byCoach
    ? { kcal, p: Number(p), c: Number(c), f: Number(f), note, by: 'coach', coach: req.who }
    : { ...DEFAULT_NUTRITION, ...u.nutrition, note, kcal: '', by: 'user' }; // restituisce la scelta al membro
  save();
  res.json(u.nutrition);
});
admin.get('/pending', (req, res) => res.json(db.pendingGrants));
admin.post('/pending', (req, res) => {
  const em = String(req.body?.email || '').trim().toLowerCase();
  const m = Number(req.body?.months);
  if (!/^\S+@\S+\.\S+$/.test(em) || ![1, 3, 6, 12].includes(m)) return res.status(400).json({ error: 'Email valida e 1, 3, 6 o 12 mesi' });
  const u = db.users.find((x) => x.email === em);
  if (u) { grant(u, m, req.who); save(); return res.json({ applied: true, user: u.name, accessUntil: u.accessUntil }); }
  db.pendingGrants[em] = { months: m, by: req.who, date: today() };
  save();
  res.json({ applied: false });
});
// Attivazione multipla: incolli un elenco di email (da Stripe o dal sito), tutte con la stessa durata.
admin.post('/pending/bulk', (req, res) => {
  const m = Number(req.body?.months);
  if (![1, 3, 6, 12].includes(m)) return res.status(400).json({ error: 'Scegli 1, 3, 6 o 12 mesi' });
  const emails = [...new Set(String(req.body?.emails || '').toLowerCase().match(/[^\s,;<>"']+@[^\s,;<>"']+\.[a-z]{2,}/g) || [])];
  if (!emails.length) return res.status(400).json({ error: 'Nessuna email trovata nel testo' });
  let activated = 0, pending = 0;
  for (const em of emails) {
    const u = db.users.find((x) => x.email === em);
    if (u) { grant(u, m, req.who); activated++; } else { db.pendingGrants[em] = { months: m, by: req.who, date: today() }; pending++; }
  }
  save();
  res.json({ total: emails.length, activated, pending });
});
// Sincronizzazione col gestionale dei clienti low ticket: [{ email, until: 'AAAA-MM-GG', plan }].
// Si può rilanciare ogni giorno: chi è iscritto ha l'accesso fino alla sua scadenza, chi non lo è
// lo trova attivo quando si registra. `nuovi` = email mai viste prima (a cui mandare l'invito).
// chi si è iscritto all'app con un'email diversa da quella di Kalos si collega a mano dal pannello
const kalosUser = (em) => db.users.find((x) => x.email === em) || db.users.find((x) => x.id === db.kalosLinks?.[em]);
function applySync(list, by) {
  const out = { total: 0, activated: 0, extended: 0, pending: 0, unchanged: 0, nuovi: [], errors: [] };
  db.synced ||= {};
  for (const c of list) {
    const em = String(c?.email || '').trim().toLowerCase(), until = String(c?.until || '');
    if (!/^\S+@\S+\.\S+$/.test(em) || !/^\d{4}-\d{2}-\d{2}$/.test(until)) { out.errors.push(c?.email || '?'); continue; }
    out.total++;
    if (!db.synced[em]) { db.synced[em] = { first: today(), plan: String(c.plan || '') }; out.nuovi.push(em); }
    db.synced[em].until = until; db.synced[em].last = today();
    const u = kalosUser(em);
    if (u) {
      const was = hasAccess(u);
      if (grantUntil(u, until, by)) was ? out.extended++ : out.activated++; else out.unchanged++;
    } else {
      const g = db.pendingGrants[em];
      if (g?.until && g.until >= until) out.unchanged++;
      else { db.pendingGrants[em] = { until, by, date: today() }; out.pending++; }
    }
  }
  save();
  return out;
}
admin.post('/sync', (req, res) => {
  const list = Array.isArray(req.body?.clients) ? req.body.clients : [];
  res.json(applySync(list, String(req.body?.source || 'gestionale').slice(0, 40)));
});

// ---- Kalos: ogni giorno legge i clienti low ticket (solo lettura, vedi kalos.js) -------------
// Attivi → accesso fino alla loro scadenza. Scaduti o in pausa → solo in elenco (per l'invito alla prova).
const kalosConfigured = () => !!(process.env.KALOS_EMAIL && process.env.KALOS_PASSWORD);
let kalosRunning = false;
async function runKalos(by = 'Kalos') {
  if (kalosRunning) throw new Error('Sincronizzazione già in corso');
  kalosRunning = true;
  db.kalos ||= { clients: {} };
  try {
    const list = await fetchLowTicketClients(process.env.KALOS_EMAIL, process.env.KALOS_PASSWORD);
    for (const c of list) {
      const prev = db.kalos.clients[c.email];
      db.kalos.clients[c.email] = { name: c.name, plan: c.plan, until: c.until, status: c.active ? 'attivo' : c.paused ? 'pausa' : 'scaduto', from: c.from || '', first: prev?.first || today(), invited: prev?.invited || '', inviteLabel: prev?.inviteLabel || '' };
    }
    const r = applySync(list.filter((c) => c.active), by);
    db.kalos.last = { date: new Date().toISOString(), ok: true, total: list.length, attivi: list.filter((c) => c.active).length, scaduti: list.filter((c) => !c.active).length, daClienti: list.filter((c) => c.from === 'clienti').length, activated: r.activated, extended: r.extended, pending: r.pending, nuovi: r.nuovi.length };
  } catch (e) {
    db.kalos.last = { date: new Date().toISOString(), ok: false, error: e.message };
  } finally {
    kalosRunning = false;
    save();
  }
  return db.kalos.last;
}
const romeNow = () => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date()).map((x) => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 }; };
setInterval(() => {
  if (!kalosConfigured() || kalosRunning) return;
  const n = romeNow(), hour = Number(db.settings.kalosHour ?? 7);
  if (n.hour >= hour && db.kalos?.lastAuto !== n.date) {
    (db.kalos ||= { clients: {} }).lastAuto = n.date;
    runKalos().catch(() => {});
  }
}, 5 * 60 * 1000);
// com'è fatta la lista "Clienti" di Kalos: solo nomi dei campi e conteggi, niente dati delle persone
admin.get('/kalos/probe', async (req, res) => {
  if (req.role !== 'owner') return res.status(403).json({ error: 'Solo il proprietario' });
  try {
    const list = await fetchSalesClientsRaw(process.env.KALOS_EMAIL, process.env.KALOS_PASSWORD);
    const keys = {}, vals = {};
    const walk = (o, pre = '') => { for (const [k, v] of Object.entries(o || {})) { const kk = pre + k; keys[kk] = (keys[kk] || 0) + 1;
      if (v && typeof v === 'object' && !Array.isArray(v) && pre.split('.').length < 3) walk(v, kk + '.');
      else if (typeof v !== 'object' && /plan|tier|interval|status|type|course|subscription|active|paused|expire|nutri|diet|product/i.test(kk)) { (vals[kk] ||= {}); const val = /expire|date|At$/i.test(kk) ? (String(v) >= new Date().toISOString() ? 'futura' : 'passata') : String(v).slice(0, 40); vals[kk][val] = (vals[kk][val] || 0) + 1; } } };
    list.forEach((c) => walk(c));
    // incrocio con la lista low ticket già sincronizzata: chi manca (solo conteggi)
    const known = new Set(Object.keys(db.kalos?.clients || {})), now = new Date().toISOString(), cross = {};
    for (const c of list) { const k = [`ruolo=${c.role}`, `lowTicket=${c.isLowTicket}`, `piano=${c.lowTicketPlan}${c.lowTicketInterval ? '/' + c.lowTicketInterval : ''}`, `attivo=${!!c.expiresAt && c.expiresAt >= now && !c.isPaused}`, `giàInLista=${known.has(String(c.email).trim().toLowerCase())}`, `corsi=${(c.purchasedCourses || []).length}`].join(' '); cross[k] = (cross[k] || 0) + 1; }
    res.json({ count: list.length, conEmail: list.filter((c) => c?.email).length, cross, vals });
  } catch (e) { res.status(409).json({ error: e.message }); }
});
// email dei clienti del coaching personalizzato su Kalos (ruolo user, senza piano low ticket): a loro niente email di UN-MEMBER
admin.get('/kalos/coaching-emails', async (req, res) => {
  if (req.role !== 'owner') return res.status(403).json({ error: 'Solo il proprietario' });
  try {
    const list = await fetchSalesClientsRaw(process.env.KALOS_EMAIL, process.env.KALOS_PASSWORD);
    res.json([...new Set(list.filter((c) => c?.email && c.role === 'user' && !c.lowTicketPlan && !c.isLowTicket).map((c) => String(c.email).trim().toLowerCase()))]);
  } catch (e) { res.status(409).json({ error: e.message }); }
});
// ---- coaching online: link d'invito, clienti, schede personali ------------------------------------------------
admin.post('/coaching/invite', (req, res) => {
  const t = crypto.randomBytes(9).toString('base64url');
  (db.coachInvites ||= {})[t] = { created: new Date().toISOString(), note: String(req.body?.note || '').slice(0, 80) };
  save();
  res.json({ token: t, url: `${PUBLIC_URL}/#/coaching/${t}` });
});
admin.get('/coaching', (req, res) => {
  const coach = coachUser();
  const clients = db.users.filter(isClient).map((u) => {
    const room = coach ? dmKey(coach.id, u.id) : '', msgs = db.messages.filter((m) => m.room === room);
    const lastCoach = Math.max(0, ...msgs.filter((m) => m.from === coach?.id).map((m) => m.ts));
    const waiting = msgs.filter((m) => m.from === u.id && m.ts > lastCoach);
    return { id: u.id, name: u.name, email: u.email, since: u.coaching.since, lastSeen: u.lastSeen || '', workouts: u.history.length, lastWorkout: u.history.at(-1)?.date || '',
      waiting: waiting.length, clipsWaiting: waiting.filter((m) => m.clip).length, checkDue: checkDue(u), checks: (u.checks || []).slice(-6).reverse(),
      programs: db.programs.filter((p) => p.clientId === u.id).map((p) => ({ id: p.id, title: p.title, workouts: (p.workouts || []).length })),
      clips: msgs.filter((m) => m.clip && !m.clipGone).slice(-10).reverse().map((m) => ({ url: `/api/coachclips/${m.clip}`, text: m.text, ts: m.ts })),
      logs: u.history.filter((h) => h.log || db.programs.some((p) => p.id === h.programId && p.clientId === u.id)).slice(-12).reverse().map((h) => ({ date: h.date, workout: h.workoutTitle, program: h.programTitle, log: h.log || null, player: !h.manual })),
      started: Object.fromEntries(db.programs.filter((p) => p.clientId === u.id).map((p) => [p.id, u.programStarts?.[p.id] || ''])),
      stepGoal: u.coaching.stepGoal || 0, steps: Object.entries(u.steps || {}).sort().slice(-14).map(([d, v]) => ({ d, n: v.n, src: v.src })) };
  });
  const invites = Object.entries(db.coachInvites || {}).filter(([, i]) => !i.usedBy).map(([t, i]) => ({ token: t, url: `${PUBLIC_URL}/#/coaching/${t}`, created: i.created, note: i.note || '' }));
  res.json({ clients, invites, coachId: coach?.id || '' });
});
admin.put('/users/:id/step-goal', (req, res) => {
  const u = db.users.find((x) => x.id === req.params.id);
  if (!u?.coaching) return res.status(404).json({ error: 'Cliente non trovato' });
  const g = Math.round(Number(req.body?.goal) || 0);
  if (g && (g < 1000 || g > 50000)) return res.status(400).json({ error: 'Obiettivo tra 1.000 e 50.000 passi' });
  u.coaching.stepGoal = g; save(); res.json({ ok: true, stepGoal: g });
});
admin.post('/users/:id/coaching', (req, res) => {
  const u = db.users.find((x) => x.id === req.params.id);
  if (!u) return res.status(404).end();
  if (req.body?.on) u.coaching = { on: true, since: u.coaching?.since || today(), ...(u.coaching?.stepGoal ? { stepGoal: u.coaching.stepGoal } : {}) }; else if (u.coaching) u.coaching.on = false;
  save();
  res.json({ ok: true });
});
// scheda personale nuova per un cliente: si apre nel costruttore dei programmi
admin.post('/coaching/:id/program', (req, res) => {
  const u = db.users.find((x) => x.id === req.params.id);
  if (!u || !isClient(u)) return res.status(404).json({ error: 'Cliente non trovato' });
  const p = { id: newId(), title: `Scheda di ${String(u.name || '').split(/\s+/)[0]}`, subtitle: 'Coaching online', kind: 'base', level: 'Personale', weeks: 6, description: '', cover: '', published: true, clientId: u.id, workouts: [] };
  db.programs.push(p);
  if (!u.activeProgramId || !db.programs.some((x) => x.id === u.activeProgramId && x.clientId === u.id)) u.activeProgramId = p.id;
  save();
  res.json(p);
});
// ---- candidature al personal coaching: stati nuova → call → accettata → pagata (link d'invito) → attivo, o rifiutata/attesa
const AP_STATUS = ['nuova', 'call', 'accettata', 'pagata', 'attivo', 'attesa', 'rifiutata'];
admin.get('/applications', (req, res) => res.json({ list: (db.applications || []).slice().reverse().map((a) => ({ ...a, inviteUrl: a.invite ? `${PUBLIC_URL}/#/coaching/${a.invite}` : '' })), max: Number(db.settings.coachingMax ?? 10), free: coachingFree(), active: premiumActive(), taken: coachingTaken(), outside: Math.max(0, Number(db.settings.coachingOutside) || 0), freeAuto: Math.max(0, Number(db.settings.coachingMax ?? 10) - coachingTaken()),
  clients: db.users.filter((u) => u.coaching?.on && u.coaching.premium).map((u) => ({ id: u.id, name: u.name, path: u.coaching.path, start: u.coaching.start, end: u.coaching.end })) }));
admin.put('/applications/:id', (req, res) => {
  const ap = (db.applications || []).find((a) => a.id === req.params.id);
  if (!ap) return res.status(404).json({ error: 'Candidatura non trovata' });
  const b = req.body || {};
  if (b.status && AP_STATUS.includes(b.status) && b.status !== ap.status) { ap.log.push({ at: new Date().toISOString(), from: ap.status, to: b.status, by: req.who || '' }); ap.status = b.status; }
  if (typeof b.note === 'string') ap.note = b.note.slice(0, 2000);
  if (typeof b.callAt === 'string') ap.callAt = b.callAt.slice(0, 20);
  if (b.path && COACH_PATHS[b.path]) ap.path = b.path;
  // pagata: si crea il link personale per entrare nell'area UN-COACHING (vale per una persona)
  if (ap.status === 'pagata' && !ap.invite) { const t = crypto.randomBytes(9).toString('base64url'); (db.coachInvites ||= {})[t] = { created: new Date().toISOString(), note: ap.name, appId: ap.id }; ap.invite = t; }
  save();
  res.json({ ...ap, inviteUrl: ap.invite ? `${PUBLIC_URL}/#/coaching/${ap.invite}` : '' });
});
admin.delete('/applications/:id', (req, res) => { db.applications = (db.applications || []).filter((a) => a.id !== req.params.id); save(); res.json({ ok: true }); });
// legge subito le email tornate indietro (di solito lo fa da solo ogni mattina)
// chiave della voce (Azure) salvata dal pannello/API: si scrive soltanto, non viene mai restituita
admin.put('/tts-key', (req, res) => {
  const key = String(req.body?.key || '').trim(), region = String(req.body?.region || '').trim();
  if (!/^[A-Za-z0-9]{20,120}$/.test(key) || !/^[a-z0-9]{3,30}$/.test(region)) return res.status(400).json({ error: 'chiave o regione non valide' });
  db.tts = { key, region, at: new Date().toISOString() }; save(); res.json({ ok: true, region });
});
admin.post('/bounces/run', async (req, res) => { db.lastBounces = ''; await runBounces(); res.json({ bounced: Object.keys(db.bounced || {}) }); });
admin.get('/kalos', (req, res) => {
  const k = db.kalos || { clients: {} };
  res.json({ configured: kalosConfigured(), hour: Number(db.settings.kalosHour ?? 7), last: k.last || null, running: kalosRunning,
    clients: Object.entries(k.clients).map(([email, c]) => { const u = kalosUser(email); return { email, ...c, registered: !!u, linkedTo: u && u.email !== email ? u.email : '', accessUntil: u?.accessUntil || '' }; }) });
});
admin.post('/kalos/link', (req, res) => {
  const em = String(req.body?.kalosEmail || '').trim().toLowerCase(), appEm = String(req.body?.appEmail || '').trim().toLowerCase();
  const c = db.kalos?.clients?.[em];
  if (!c) return res.status(404).json({ error: 'Cliente Kalos non trovato' });
  db.kalosLinks ||= {};
  if (!appEm) { delete db.kalosLinks[em]; save(); return res.json({ ok: true }); }
  const u = db.users.find((x) => x.email === appEm);
  if (!u) return res.status(404).json({ error: `Nessun iscritto all'app con l'email ${appEm}` });
  db.kalosLinks[em] = u.id;
  delete db.pendingGrants[em];
  if (c.status === 'attivo') grantUntil(u, c.until, `Kalos ${em} (${req.who})`);
  save();
  res.json({ ok: true, accessUntil: u.accessUntil });
});
// segna chi ha già ricevuto un'email di invito (per non mandargliela di nuovo)
admin.post('/kalos/invited', (req, res) => {
  const emails = (Array.isArray(req.body?.emails) ? req.body.emails : []).map((e) => String(e).trim().toLowerCase());
  const label = String(req.body?.label || 'invito').slice(0, 60), date = String(req.body?.date || today()).slice(0, 10);
  let n = 0;
  for (const em of emails) { const c = db.kalos?.clients?.[em]; if (c) { c.invited = date; c.inviteLabel = label; n++; } }
  save();
  res.json({ marked: n });
});
admin.get('/logs', (req, res) => res.json((db.clientLogs || []).slice(-100).reverse()));
admin.post('/kalos/run', async (req, res) => {
  if (!kalosConfigured()) return res.status(400).json({ error: 'Mancano KALOS_EMAIL e KALOS_PASSWORD su Render' });
  try { res.json(await runKalos(`Kalos (${req.who})`)); } catch (e) { res.status(409).json({ error: e.message }); }
});
admin.delete('/pending/:email', (req, res) => {
  delete db.pendingGrants[req.params.email];
  save();
  res.json({ ok: true });
});
admin.get('/staff', (req, res) => res.json(db.staff.map(({ password, ...s }) => s)));
admin.post('/staff', (req, res) => {
  const { name = '', email = '', password = '' } = req.body || {};
  const em = String(email).trim().toLowerCase();
  if (!name.trim() || !/^\S+@\S+\.\S+$/.test(em) || String(password).length < 8) return res.status(400).json({ error: 'Nome, email valida e password di almeno 8 caratteri' });
  if (db.staff.some((x) => x.email === em)) return res.status(409).json({ error: 'Email già usata' });
  const st = { id: newId(), name: name.trim(), email: em, password: hashPassword(password), created: today() };
  db.staff.push(st);
  save();
  const { password: _, ...pub } = st;
  res.json(pub);
});
admin.delete('/staff/:id', (req, res) => {
  db.staff = db.staff.filter((x) => x.id !== req.params.id);
  for (const [k, s] of Object.entries(db.staffSessions)) if (s.staffId === req.params.id) delete db.staffSessions[k];
  save();
  res.json({ ok: true });
});
admin.delete('/users/:id', (req, res) => {
  if (req.role !== 'owner') return res.status(403).json({ error: 'Solo il proprietario può eliminare un membro' });
  db.users = db.users.filter((u) => u.id !== req.params.id);
  REF.forget(req.params.id);
  for (const [k, s] of Object.entries(db.sessions)) if (s.userId === req.params.id) delete db.sessions[k];
  fs.rm(path.join(PRIVATE, req.params.id), { recursive: true, force: true }, () => {});
  save();
  res.json({ ok: true });
});

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS,
    filename: (req, file, cb) => cb(null, newId() + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^(video|image)\//.test(file.mimetype)),
});
// I video caricati (anche 4K dal telefono) diventano MP4 H.264 a 720p senza audio:
// pesano 1-2 MB, partono subito sul telefono dei clienti e vanno in loop puliti.
let FFMPEG = null;
try { FFMPEG = require('ffmpeg-static'); } catch {}
// una compressione alla volta e con poca memoria (thread 1, lookahead corto): il server ha 512 MB, un video 4K/HEVC del telefono lo mandava in crash
let compressChain = Promise.resolve();
function compressVideo(src, keepAudio = false) {
  const job = compressChain.then(() => compressVideo1(src, keepAudio));
  compressChain = job.catch(() => {});
  return job;
}
function compressVideo1(src, keepAudio) {
  return new Promise((resolve) => {
    if (!FFMPEG) return resolve(null);
    const out = src.replace(/\.[^.]+$/, '') + '-720.mp4';
    const { execFile } = require('child_process');
    execFile(FFMPEG, ['-y', '-threads', '1', '-i', src, '-vf', "scale='if(gt(iw,ih),min(1280,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))'", '-r', '30',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-x264-params', 'rc-lookahead=10:ref=2', '-pix_fmt', 'yuv420p', ...(keepAudio ? ['-c:a', 'aac', '-b:a', '128k'] : ['-an']), '-threads', '1', '-movflags', '+faststart', out],
    { timeout: 10 * 60 * 1000 }, (err) => resolve(err ? null : out));
  });
}
admin.post('/upload', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Carica un video o un\'immagine' });
  // ?raw=1: clip già preparate e compresse (es. i nuovi video degli esercizi), si salvano così come sono
  if (/^video\//.test(req.file.mimetype) && !(req.query.raw === '1' && (req.file.size < 15 * 1024 * 1024 || req.query.big === '1'))) {
    const before = req.file.size;
    const out = await compressVideo(req.file.path, req.query.audio === '1'); // le demo senza audio, il video di benvenuto con la voce
    if (out) {
      fs.rm(req.file.path, () => {});
      return res.json({ url: '/uploads/' + path.basename(out), before, after: fs.statSync(out).size });
    }
  }
  res.json({ url: '/uploads/' + req.file.filename });
});

// ---- email automatiche della prova ----------------------------------------------------------
// Le spedisce da Gmail un'attività programmata con un token che vale SOLO per queste due chiamate.
const PUBLIC_URL = process.env.PUBLIC_URL || 'https://un-member.onrender.com';
const mailAuth = (req, res, next) => (db.mailToken && req.get('x-mail-token') === db.mailToken) || isAdmin(req) ? next() : res.status(401).json({ error: 'Token non valido' });
function trialDue() {
  const t = today(), days = Math.max(1, Number(db.settings.trialDays) || 7);
  // in prova, oppure prova finita da pochi giorni senza abbonamento (email "tutto ok?", se attivata in Impostazioni)
  const ended = (u) => db.settings.afterTrialMail && !hasAccess(u) && !!u.trialUntil && u.trialUntil < t;
  return db.users.filter((u) => (inTrial(u) || ended(u)) && !isClient(u) && !funnelUser(u) && !contactedToday(u) && !u.community?.banned && !isUnsub(u.email)).map((u) => {
    const st = mails.dueStage(u, t, days);
    return st && { userId: u.id, stage: st.key, day: st.day, to: u.email, ...mails.render(st.key, mails.firstName(u.name), PUBLIC_URL, db.settings) };
  }).filter(Boolean);
}
app.get('/api/mail/trial-due', mailAuth, (req, res) => res.json(trialDue()));
app.post('/api/mail/trial-sent', mailAuth, express.json(), (req, res) => {
  const u = db.users.find((x) => x.id === req.body?.userId);
  if (!u || !['d2', 'd4', 'last', 'after'].includes(req.body?.stage)) return res.status(400).json({ error: 'Dati non validi' });
  (u.trialMails ||= {})[req.body.stage] = today();
  save();
  res.json({ ok: true });
});
// ---- invio diretto dall'app (Gmail del coach), senza Claude --------------------------------
// Gmail normale: ~500 destinatari al giorno. Tengo un margine: oltre DAILY_CAP il resto parte il giorno dopo.
const DAILY_CAP = Number(process.env.MAIL_DAILY_CAP) || 450;
const romeToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
function canSendToday() {
  const d = romeToday();
  if (db.mailDay?.date !== d) db.mailDay = { date: d, count: 0 };
  return db.mailDay.count < DAILY_CAP;
}
// ogni email automatica ha il link per cancellarsi (in fondo e nell'intestazione, così Gmail mostra "Annulla iscrizione")
async function sendOne(m) {
  const link = unsubLink(m.to);
  if (!m.hasFooter) {
    m = { ...m, body: `${m.body || ''}\n\n—\nNon vuoi più ricevere queste email? Cancellati qui: ${link}` };
    if (m.htmlBody) m.htmlBody += `<div style="font-family:Arial,Helvetica,sans-serif;color:#999;font-size:12px;margin-top:24px;border-top:1px solid #eee;padding-top:10px;max-width:560px">Non vuoi più ricevere queste email? <a href="${link}" style="color:#999">Cancellati qui</a>.</div>`;
  }
  await mailer.send({ ...m, headers: { 'List-Unsubscribe': `<${link}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
  db.mailDay.count++;
}
// ---- un contatto automatico al giorno al massimo (email, notifica o messaggio del coach): regola di Alessio del 3/12
const contactedToday = (u) => u.lastContact === romeToday();
const markContact = (u) => { u.lastContact = romeToday(); };
// funnel della prova attivo per questo utente (solo prove iniziate da quando è stato acceso)
const funnelUser = (u) => !!db.settings.funnelOn && !!db.funnelFrom && !!u.trialStart && u.trialStart >= db.funnelFrom && !isClient(u) && !u.community?.banned && u.id !== coachUser()?.id;
const logMail = (entry) => { (db.mailLog ||= []).unshift({ date: new Date().toISOString(), ...entry }); db.mailLog.length = Math.min(db.mailLog.length, 60); };
let mailBusy = false;
async function runTrialMails() {
  const due = trialDue(); let sent = 0, failed = 0, lastErr = '';
  for (const m of due) {
    if (!canSendToday()) break;
    try { await sendOne(m); const u = db.users.find((x) => x.id === m.userId); (u.trialMails ||= {})[m.stage] = today(); markContact(u); sent++; } catch (e) { failed++; lastErr = e.message; }
  }
  logMail({ kind: 'prova', sent, failed, left: trialDue().length, error: lastErr });
  save();
}
// ---- funnel della prova (testi e passi in funnel.js) ------------------------------------------------------
const fsig = (x) => crypto.createHmac('sha256', process.env.UNSUB_SECRET || ADMIN_KEY).update('f:' + x).digest('hex').slice(0, 16);
const fLink = (step, u, to) => `${PUBLIC_URL}/go/${step}/${u.id}/${fsig(step + u.id)}?to=${encodeURIComponent(to)}`;
const escH = (t) => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// {nome}: se il nome manca, si toglie anche la virgola ("Bella {nome}!" → "Bella!", "{nome}, il primo…" → "Il primo…")
function fillName(x, nome) {
  let r = String(x || '');
  r = nome ? r.replace(/\{nome\}/gi, nome) : r.replace(/ ?\{nome\},? ?/gi, ' ').replace(/^ +/gm, '').replace(/ +([!?.,])/g, '$1');
  return r.replace(/^[a-zà-ù]/gm, (c) => c.toUpperCase());
}
// trasforma il testo del pannello in email: {nome}, {piani}, {recensioni}, {motivi}, [Bottone] su una riga da sola
function funnelEmail(u, step, seg) {
  const t = funnel.textFor(step, seg, db.settings), nome = mails.firstName(u.name);
  const fillN = (x) => fillName(x, nome);
  const plans = (db.settings.plans || []).filter((p) => p.url && p.title);
  const revs = String(db.settings.reviewsText || '').split('\n').map((l) => { const i = l.indexOf('|'); return i > 0 ? { n: l.slice(0, i).trim(), t: l.slice(i + 1).trim() } : null; }).filter((r) => r && r.t).slice(0, 3);
  const target = (label) => (/programm/i.test(label) ? '/#/train' : '/#/');
  const btnH = (label, href) => `<p style="margin:22px 0"><a href="${escH(href)}" style="background:#ff7a00;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 22px;border-radius:10px;display:inline-block">${escH(label)}</a></p>`;
  const html = [], text = [];
  for (const para of fillN(t.body).split(/\n\s*\n/)) {
    const p = para.trim();
    if (!p) continue;
    const b = p.match(/^\[(.+)\]$/);
    if (b) { const href = fLink(step, u, target(b[1])); html.push(btnH(b[1], href)); text.push(`${b[1]}: ${href}`); continue; }
    if (p === '{piani}') {
      html.push(plans.map((x, i) => `<div style="border:1px solid ${x.best ? '#ff7a00' : '#e3e3e3'};border-radius:12px;padding:12px 14px;margin:8px 0"><b>${escH(x.title)}</b>${x.best ? ' <span style="color:#ff7a00;font-size:12px;font-weight:bold">· consigliato</span>' : ''}<br><span style="font-size:18px;font-weight:bold">${escH(x.price)}</span> <span style="color:#777">${escH(x.period)}</span>${x.note ? `<br><span style="color:#777;font-size:13px">${escH(x.note)}</span>` : ''}<br><a href="${escH(fLink(step, u, 'plan:' + i))}" style="display:inline-block;margin-top:8px;background:${x.best ? '#ff7a00' : '#1a1a1a'};color:#ffffff;text-decoration:none;font-weight:bold;padding:9px 16px;border-radius:9px">Scegli questo piano</a></div>`).join(''));
      text.push(plans.map((x, i) => `• ${x.title}: ${x.price} ${x.period} → ${fLink(step, u, 'plan:' + i)}`).join('\n'));
      continue;
    }
    if (p === '{motivi}') {
      html.push(Object.entries(funnel.REASONS).map(([k, l]) => `<a href="${escH(`${PUBLIC_URL}/fb/${u.id}/${fsig('fb' + u.id)}/${k}`)}" style="display:block;margin:6px 0;padding:11px 14px;border:1px solid #e3e3e3;border-radius:10px;color:#1a1a1a;text-decoration:none;font-weight:bold">${escH(l)}</a>`).join(''));
      text.push(Object.entries(funnel.REASONS).map(([k, l]) => `• ${l}: ${PUBLIC_URL}/fb/${u.id}/${fsig('fb' + u.id)}/${k}`).join('\n'));
      continue;
    }
    if (p.includes('{recensioni}')) {
      if (!revs.length) continue;
      html.push(revs.map((r) => `<div style="border-left:3px solid #ff7a00;padding:6px 12px;margin:8px 0;color:#333"><i>"${escH(r.t)}"</i><br><b style="font-size:13px">${escH(r.n)}</b></div>`).join(''));
      text.push(revs.map((r) => `"${r.t}" (${r.n})`).join('\n'));
      continue;
    }
    html.push(`<p>${escH(p).replace(/\n/g, '<br>')}</p>`); text.push(p);
  }
  const pixel = `<img src="${PUBLIC_URL}/o/${step}/${u.id}/${fsig(step + u.id)}.gif" width="1" height="1" alt="" style="display:block;border:0">`;
  return { subject: fillN(t.subject), body: text.join('\n\n'), htmlBody: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;max-width:560px">${html.join('')}${pixel}</div>` };
}
const fState = (u) => (u.funnel ||= { sent: {}, seg: {}, opened: {}, clicked: {} });
async function runFunnel() {
  if (!db.settings.funnelOn) return;
  const t = today(), coach = coachUser();
  let sent = 0, failed = 0, lastErr = '';
  for (const u of db.users) {
    if (!funnelUser(u) || contactedToday(u)) continue;
    for (let tries = 0; tries < 2; tries++) { // se un passo si salta (es. niente notifiche) si prova subito il successivo valido
    const st = funnel.dueStep(u, { today: t, workouts: u.history.length, converted: hasAccess(u) }, db.settings);
    if (!st) break;
    const f = fState(u), mark = (how) => { f.sent[st.key] = t; f.seg[st.key] = how || st.seg; };
    try {
      if (st.ch === 'email') {
        if (isUnsub(u.email)) { mark('cancellato'); continue; }
        if (!canSendToday()) { tries = 9; break; }
        await sendOne({ to: u.email, ...funnelEmail(u, st.key, st.seg) }); sent++;
      } else if (st.ch === 'push') {
        const txt = funnel.textFor(st.key, st.seg, db.settings), nome = mails.firstName(u.name);
        const ok = await pushTo(u, { title: fillName(txt.subject, nome), body: fillName(txt.body, nome), url: '/#/', tag: 'funnel' }, 'workout');
        if (!ok) { mark('niente notifiche'); continue; } // senza notifiche attive il passo si salta (non si recupera con un altro canale lo stesso giorno)
      } else if (st.ch === 'chat') {
        if (!coach) { mark('niente coach'); continue; }
        const text = fillName(funnel.textFor(st.key, st.seg, db.settings).body, mails.firstName(u.name));
        const m = { id: newId(), room: dmKey(coach.id, u.id), from: coach.id, text, ts: Date.now() };
        db.messages.push(m);
        pushTo(u, { title: '💬 Alessio ti ha scritto', body: text.slice(0, 120), url: `/#/chat/dm-${coach.id}`, tag: 'coach' }, 'chat');
      }
      mark(); markContact(u);
    } catch (e) { failed++; lastErr = e.message; }
    break;
    }
    save();
  }
  if (sent || failed) logMail({ kind: 'funnel', label: 'Funnel prova', sent, failed, error: lastErr });
}
// ---- "te regalo un'altra settimana": link personale per chi ha fatto la prova senza allenarsi (max 2 settimane extra)
const riprovaLink = (u) => `${PUBLIC_URL}/riprova/${u.id}/${fsig('rp' + u.id)}`;
app.get('/riprova/:uid/:sig', (req, res) => {
  const u = db.users.find((x) => x.id === req.params.uid);
  if (!u || req.params.sig !== fsig('rp' + req.params.uid)) return res.redirect(302, PUBLIC_URL + '/#/');
  const can = !hasAccess(u) && !isClient(u) && !inTrial(u) && (u.extraWeeks || 0) < 2;
  if (can) {
    if (u.funnel) u.funnelPrev = u.funnel;
    u.funnel = { sent: {}, seg: {}, opened: {}, clicked: {} };
    u.trialStart = today(); u.trialUntil = addWeeks(today(), 6 / 7); u.extraWeeks = (u.extraWeeks || 0) + 1; u.reactivated = today();
    save();
  }
  res.redirect(302, PUBLIC_URL + '/#/');
});
// click sui bottoni delle email del funnel (poi apre l'app o il pagamento) e aperture (immagine invisibile)
app.get('/go/:step/:uid/:sig', (req, res) => {
  const u = db.users.find((x) => x.id === req.params.uid), ok = u && req.params.sig === fsig(req.params.step + req.params.uid);
  let to = String(req.query.to || '/#/');
  const pm = /^plan:(\d+)$/.exec(to), plan = pm && (db.settings.plans || []).filter((p) => p.url && p.title)[Number(pm[1])];
  if (ok) { const f = fState(u); f.clicked[req.params.step] ||= new Date().toISOString(); if (plan) f.planClick ||= new Date().toISOString(); activityDirty = true; }
  if (plan) return res.redirect(302, planUrl(plan.url, ok ? u : null));
  if (!/^\/(#\/[\w/-]*)?$/.test(to)) to = '/#/'; // solo pagine dell'app
  res.redirect(302, PUBLIC_URL + to);
});
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
app.get('/o/:step/:uid/:sig.gif', (req, res) => {
  const u = db.users.find((x) => x.id === req.params.uid);
  if (u && req.params.sig === fsig(req.params.step + req.params.uid)) { fState(u).opened[req.params.step] ||= new Date().toISOString(); activityDirty = true; }
  res.set({ 'Content-Type': 'image/gif', 'Cache-Control': 'no-store' }).send(GIF);
});
// motivo del mancato acquisto (email del giorno 8): un tocco e basta
app.get('/fb/:uid/:sig/:reason', (req, res) => {
  const u = db.users.find((x) => x.id === req.params.uid), r = funnel.REASONS[req.params.reason];
  if (u && r && req.params.sig === fsig('fb' + req.params.uid)) { fState(u).feedback = { reason: req.params.reason, date: today() }; save(); }
  res.send(unsubPage('Grazie! 🙏', r ? `Ho segnato: <b>${escH(r)}</b>.<br>Se vuoi dirmi di più, rispondi pure all'email: la leggo io. Daje!` : 'Grazie del feedback!', ''));
});
// l'app segnala quando un membro guarda i piani o tocca un piano (per le statistiche del funnel)
me.post('/event', (req, res) => {
  const e = String(req.body?.e || ''), f = fState(req.user);
  if (e === 'plans') f.plansViewed = f.plansViewed || new Date().toISOString(), f.plansViews = (f.plansViews || 0) + 1;
  if (e === 'plan') f.planClick ||= new Date().toISOString();
  activityDirty = true;
  res.json({ ok: true });
});
// statistiche del funnel per il pannello: passi, coorti per settimana di inizio prova, motivi, ricavo mensile stimato
// conversioni per provenienza (utm_source): visite e click dalla landing, iscrizioni, primo allenamento, prova finita, abbonati, rinnovi, disdette
// email raccolte (pagina 21 giorni ecc.): chi è già iscritto all'app e chi si è cancellato dalle email
admin.get('/leads', (req, res) => {
  const users = new Set(db.users.map((u) => String(u.email || '').toLowerCase()));
  res.json({ leads: (db.leads || []).slice().reverse().map((l) => ({ ...l, title: LEADS[l.lead] || l.lead, inApp: users.has(l.email), unsub: isUnsub(l.email) })) });
});
admin.get('/conversions', (req, res) => {
  const days = Math.min(365, Math.max(1, Number(req.query.days) || 30)), t = romeToday(), from = new Date(Date.parse(t) - (days - 1) * 864e5).toISOString().slice(0, 10);
  const R = {}, row = (k) => (R[k] ||= { lead_view: 0, lead: 0, lead_ok: 0, landing_view: 0, video_click: 0, coaching_view: 0, cta_click: 0, plans_view: 0, signup: 0, trial: 0, first_workout: 0, trial_end: 0, paid: 0, monthly: 0, annual: 0, renewed: 0, cancelled: 0 });
  for (const [d, evs] of Object.entries(db.stats || {})) if (d >= from) for (const [ev, by] of Object.entries(evs)) for (const [src, n] of Object.entries(by)) if (ev in row('totale')) { row(src)[ev] += n; row('totale')[ev] += n; }
  const kalosOf = (u) => db.kalos?.clients?.[u.email] || Object.entries(db.kalosLinks || {}).map(([em, id]) => id === u.id && db.kalos?.clients?.[em]).find(Boolean);
  for (const u of db.users) {
    if (!u.joined || u.joined < from || isClient(u) || isCoach(u)) continue;
    const src = String(u.source?.utm_source || 'diretto').toLowerCase().slice(0, 40), add = (k) => { row(src)[k]++; row('totale')[k]++; };
    add('signup'); if (u.trialStart) add('trial'); if (u.history?.length) add('first_workout'); if (u.trialUntil && u.trialUntil < t) add('trial_end');
    if (u.convertedFromTrial) { add('paid'); const pl = String(kalosOf(u)?.plan || ''); if (/anno/.test(pl)) add('annual'); else if (/mese/.test(pl)) add('monthly');
      if ((u.accessLog || []).length > 1) add('renewed'); if (u.accessUntil && u.accessUntil < t) add('cancelled'); }
  }
  res.json({ days, from, rows: Object.entries(R).map(([src, r]) => ({ src, ...r })).sort((a, b) => (a.src === 'totale' ? -1 : b.src === 'totale' ? 1 : b.signup - a.signup || b.landing_view - a.landing_view)) });
});
admin.get('/funnel', (req, res) => {
  const t = today(), trials = db.users.filter((u) => u.trialStart && !isClient(u) && u.id !== coachUser()?.id);
  const steps = funnel.STEPS.map((s) => {
    const got = trials.filter((u) => u.funnel?.sent?.[s.key] && !/cancellato|niente/.test(u.funnel.seg?.[s.key] || ''));
    return { ...s, sent: got.length, opened: got.filter((u) => u.funnel.opened?.[s.key]).length, clicked: got.filter((u) => u.funnel.clicked?.[s.key]).length,
      bySeg: ['zero', 'some', 'active'].map((g) => got.filter((u) => u.funnel.seg[s.key] === g).length) };
  });
  const wk = (d) => { const x = new Date(d + 'T12:00Z'); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
  const inTrialWorkouts = (u) => u.history.filter((h) => String(h.date).slice(0, 10) >= u.trialStart && String(h.date).slice(0, 10) <= (u.trialUntil || t)).length;
  const coh = new Map();
  for (const u of trials) { const k = wk(u.trialStart); if (!coh.has(k)) coh.set(k, []); coh.get(k).push(u); }
  const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
  const cohorts = [...coh.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 16).map(([week, us]) => {
    const conv = us.filter((u) => u.convertedFromTrial), inDays = (d) => conv.filter((u) => funnel.daysBetween(u.trialStart, u.convertedFromTrial) <= d).length;
    const w = us.map(inTrialWorkouts);
    return { week, trials: us.length, running: us.filter(inTrial).length, funnel: us.filter(funnelUser).length, w1: pct(w.filter((x) => x >= 1).length, us.length), w3: pct(w.filter((x) => x >= 3).length, us.length),
      avgW: us.length ? Math.round((10 * w.reduce((a, b) => a + b, 0)) / us.length) / 10 : 0, plans: us.filter((u) => u.funnel?.plansViewed || u.funnel?.planClick).length,
      conv: conv.length, convPct: pct(conv.length, us.length), c7: inDays(7), c14: inDays(14), c30: inDays(30),
      convActive: pct(conv.filter((u) => inTrialWorkouts(u) >= 1).length, w.filter((x) => x >= 1).length) };
  });
  const reasons = {};
  for (const u of trials) if (u.funnel?.feedback) reasons[u.funnel.feedback.reason] = (reasons[u.funnel.feedback.reason] || 0) + 1;
  // dopo quanti giorni dall'abbonamento hanno ancora accesso (solo chi si è abbonato da almeno quei giorni)
  const ret = (d) => { const base = trials.filter((u) => u.convertedFromTrial && funnel.daysBetween(u.convertedFromTrial, t) >= d); return { base: base.length, pct: pct(base.filter((u) => u.accessUntil && u.accessUntil >= addWeeks(u.convertedFromTrial, d / 7)).length, base.length) }; };
  const mrr = Object.values(db.kalos?.clients || {}).filter((c) => c.status === 'attivo').reduce((a, c) => { const n = parseFloat(String(c.plan).replace(',', '.')) || 0; return a + (/anno/.test(c.plan) ? n / 12 : n); }, 0);
  const re = trials.filter((u) => u.reactivated);
  const reactivated = { n: re.length, trained: re.filter((u) => u.history.some((h) => String(h.date).slice(0, 10) >= u.reactivated)).length, conv: re.filter((u) => u.convertedFromTrial && u.convertedFromTrial >= u.reactivated).length };
  res.json({ on: !!db.settings.funnelOn, from: db.funnelFrom || '', reactivated, off: db.settings.funnelOff || {}, steps, cohorts, reasons, reasonLabels: funnel.REASONS,
    retention: { d30: ret(30), d60: ret(60), d90: ret(90) }, mrr: Math.round(mrr), plansViews: trials.filter((u) => u.funnel?.plansViewed).length,
    texts: Object.fromEntries(funnel.STEPS.map((s) => [s.key, Object.fromEntries(['zero', 'some', 'active'].filter((g) => funnel.DEFAULTS[s.key][g]).map((g) => [g, funnel.textFor(s.key, g, db.settings)]))])),
    custom: db.settings.funnelTexts || {} });
});
// anteprima di un'email del funnel (si apre dal pannello)
admin.get('/funnel/preview', (req, res) => {
  const step = String(req.query.step || ''), seg = String(req.query.seg || 'zero');
  if (!funnel.DEFAULTS[step]) return res.status(400).end();
  const m = funnelEmail({ id: 'anteprima', name: String(req.query.nome || 'Marco') }, step, seg);
  res.send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#f2f2f2"><div style="max-width:600px;margin:0 auto;background:#fff;padding:18px 18px 10px"><div style="font:13px Arial;color:#777;border-bottom:1px solid #eee;padding-bottom:8px;margin-bottom:8px">Da: Alessio · UN-MEMBER<br>Oggetto: <b style="color:#111">${escH(m.subject)}</b></div>${m.htmlBody}</div></body>`);
});
// email di prova di un passo del funnel, mandata alla Gmail del coach
admin.post('/funnel/test', async (req, res) => {
  const step = String(req.body?.step || ''), seg = String(req.body?.seg || 'zero');
  if (!funnel.DEFAULTS[step]) return res.status(400).json({ error: 'Passo non valido' });
  const me_ = coachUser() || { id: 'prova', name: 'Alessio', email: process.env.GMAIL_USER };
  const m = funnelEmail({ ...me_, name: 'Alessio' }, step, seg);
  try { await mailer.send({ to: process.env.GMAIL_USER, subject: `[PROVA ${step}/${seg}] ${m.subject}`, body: m.body, htmlBody: m.htmlBody }); res.json({ ok: true }); } catch (e) { res.status(500).json({ error: e.message }); }
});
// campagne (es. un evento): una email personalizzata con {nome} a un elenco, una volta sola per indirizzo
async function runCampaigns() {
  for (const c of Object.values(db.campaigns || {})) {
    if (c.done) continue;
    if (c.from && Date.now() < Date.parse(c.from)) continue; // campagna programmata
    for (const r of c.recipients) {
      if (r.sent || r.error) continue;
      if (isUnsub(r.email)) { r.error = 'cancellato dalle email'; continue; }
      if (!canSendToday()) return save();
      const ru = db.users.find((x) => x.email === r.email);
      const fill0 = (x) => String(x || '').replace(/\{riprova\}/g, ru ? riprovaLink(ru) : PUBLIC_URL + '/#/');
      const fill = (x) => { x = fill0(x);
        if (r.name) return String(x || '').replace(/\{nome\}/gi, r.name);
        const t = String(x || '').replace(/,?[ \t]*\{nome\}[ \t]*,?[ \t]*/gi, ' ').replace(/ +([!?.,])/g, '$1').replace(/^ +| +$/gm, '');
        return t.charAt(0).toUpperCase() + t.slice(1);
      };
      await new Promise((ok) => setTimeout(ok, 2500)); // piano: Gmail blocca gli invii troppo veloci
      try { await sendOne({ to: r.email, subject: fill(c.subject), body: fill(c.body), htmlBody: fill(c.htmlBody) }); r.sent = new Date().toISOString(); const cu = db.users.find((x) => x.email === r.email); if (cu) markContact(cu); } catch (e) { r.error = e.message; }
      save();
    }
    c.done = new Date().toISOString();
    logMail({ kind: 'campagna', label: c.label, sent: c.recipients.filter((r) => r.sent).length, failed: c.recipients.filter((r) => r.error).length });
    save();
  }
}
// ---- cancellazione dalle email: link firmato con l'indirizzo, vale anche per chi non è iscritto all'app (campagne)
const unsubTok = (email) => crypto.createHmac('sha256', process.env.UNSUB_SECRET || ADMIN_KEY).update(String(email).toLowerCase()).digest('hex').slice(0, 32);
const unsubLink = (email) => `${PUBLIC_URL}/disiscriviti?e=${encodeURIComponent(String(email).toLowerCase())}&t=${unsubTok(email)}`;
// cancellati dalle email + indirizzi che non esistono (email tornate indietro): a tutti e due non si scrive più
const isUnsub = (email) => { const e = String(email || '').toLowerCase(); return (db.unsubscribed || []).includes(e) || !!db.bounced?.[e]; };
// una volta al giorno legge le email tornate indietro e segna gli indirizzi non validi
async function runBounces() {
  if (!inbox.configured()) return;
  const n = romeNow();
  if (db.lastBounces === n.date) return;
  db.lastBounces = n.date;
  try {
    db.bounced ||= {};
    let added = 0;
    for (const b of await inbox.fetchBounces(db.bouncedOnce ? 7 : 60)) if (!db.bounced[b.email]) { db.bounced[b.email] = { date: b.date.slice(0, 10), status: b.status, reason: b.reason }; added++; }
    db.bouncedOnce = true;
    if (added) logMail({ kind: 'non-valide', label: 'Email non valide', sent: added, failed: 0 });
    save();
  } catch (e) { console.error('bounces', e.message); }
}
const unsubPage = (title, text, form) => `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0c0c0e;color:#f4f4f5;font-family:Arial,Helvetica,sans-serif;padding:20px;box-sizing:border-box}.c{max-width:420px;background:#18181c;border-radius:18px;padding:26px;text-align:center}h1{font-size:22px;margin:0 0 10px}p{color:#a1a1aa;line-height:1.5}button{margin-top:10px;border:0;border-radius:12px;padding:14px 20px;font-weight:bold;font-size:15px;background:#ff7a00;color:#1a0c00;cursor:pointer}button.s{background:#2a2a30;color:#f4f4f5}</style></head><body><div class="c"><h1>${title}</h1><p>${text}</p>${form || ''}</div></body></html>`;
app.get('/disiscriviti', (req, res) => {
  const e = String(req.query.e || '').toLowerCase(), t = String(req.query.t || '');
  if (!e || t !== unsubTok(e)) return res.status(400).send(unsubPage('Link non valido', 'Il link non è completo: aprilo di nuovo dall\'email.'));
  const q = `e=${encodeURIComponent(e)}&t=${t}`;
  if (isUnsub(e)) return res.send(unsubPage('Sei già cancellato', `<b>${escHtml(e)}</b> non riceve più le nostre email.`, `<form method="post" action="/disiscriviti?${q}&undo=1"><button class="s">Mi sono sbagliato, voglio riceverle</button></form>`));
  res.send(unsubPage('Non vuoi più ricevere le email?', `Togliamo <b>${escHtml(e)}</b> dalle email di UN-MEMBER (novità, promemoria, offerte). L'app e il tuo account restano come sono.`, `<form method="post" action="/disiscriviti?${q}"><button>Sì, cancellami</button></form>`));
});
// ---- pagine richieste dal Play Store: privacy, cancellazione account, collegamento app Android ↔ sito
// impronte del certificato dell'app Android: chiave di firma di Google Play + chiave di caricamento (altre con ANDROID_SHA256)
const ANDROID_SHA256 = ['73:60:42:80:C4:01:E5:76:32:7F:77:DA:19:32:58:D2:62:AD:9E:FB:71:62:E9:82:DC:65:F5:D2:33:51:13:65', '48:25:43:8B:6A:4F:50:DA:6B:32:61:32:D7:B3:8D:6F:A9:99:73:30:24:FF:4E:22:9E:DF:5B:47:DF:A7:07:80', ...String(process.env.ANDROID_SHA256 || '').split(',').map((x) => x.trim()).filter(Boolean)];
app.get('/.well-known/assetlinks.json', (req, res) => res.json([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'com.uncoach.unmember', sha256_cert_fingerprints: ANDROID_SHA256 } }]));
const infoPage = (title, html) => `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · UN-MEMBER</title>
<style>body{margin:0;background:#0c0c0e;color:#f4f4f5;font-family:Arial,Helvetica,sans-serif;padding:20px;line-height:1.55}.c{max-width:720px;margin:0 auto}h1{font-size:26px}h2{font-size:17px;margin-top:26px;color:#ff7a00}p,li{color:#c9c9cf}a{color:#ff7a00}</style></head><body><div class="c">${html}</div></body></html>`;
// pagina "scarica l'app Android" (test chiuso del Play con l'elenco email "Tester UN-TIMER" nella Play Console):
// 1) il membro lascia la sua Gmail (db.androidTesters) 2) Alessio la incolla nell'elenco 3) dal pannello parte l'email coi link
const ANDROID_LINKS = () => ({ test: 'https://play.google.com/apps/testing/com.uncoach.unmember', store: 'https://play.google.com/store/apps/details?id=com.uncoach.unmember', ...(db.settings.androidLinks || {}) });
const andBtn = (h, t) => `<a href="${h}" target="_blank" rel="noopener" style="display:block;text-align:center;background:#ff7a00;color:#111;font-weight:800;text-decoration:none;padding:14px;border-radius:14px;margin:10px 0 4px">${t}</a>`;
app.get('/android', (req, res) => { const L = ANDROID_LINKS(), e = escHtml(String(req.query.e || '').slice(0, 120));
  res.send(infoPage('App Android', `<h1>📲 L'app Android di UN-MEMBER</h1>
<p>L'app è in prova sul Play Store: Google la fa scaricare solo a chi è nell'elenco dei tester. Ti aggiungo io, ci vuole poco.</p>
<h2>1 · Lasciami la tua email Google</h2><p>Quella del <b>Play Store</b> del tuo telefono Android (di solito finisce con @gmail.com). Può essere diversa da quella che usi nell'app.</p>
<form id="f"><input name="email" type="email" required placeholder="nome@gmail.com" value="${e}" style="width:100%;box-sizing:border-box;padding:14px;border-radius:14px;border:1px solid #333;background:#18181b;color:#fff;font-size:16px"><input name="website" style="display:none" tabindex="-1" autocomplete="off">
<button style="width:100%;margin-top:10px;background:#ff7a00;color:#111;font-weight:800;border:0;padding:14px;border-radius:14px;font-size:16px">Aggiungimi ai tester</button></form><p id="ok" style="display:none;color:#3ccf7a;font-weight:700"></p>
<h2>2 · Ti arriva un'email con i link</h2><p>Appena ti aggiungo (di solito in giornata) ti scrivo: tocchi <b>"Diventa un tester"</b>, scarichi l'app e accedi con la <b>stessa email</b> che usi già nell'app. Ritrovi tutto.</p>
<h2>Già aggiunto?</h2><p>Allora usa direttamente questi:</p>${andBtn(L.test, 'Diventa tester')}${andBtn(L.store, 'Scarica dal Play Store')}
<h2>Ti aiuta tantissimo</h2><p>Tieni l'app installata almeno 14 giorni: serve a Google per pubblicarla per tutti. Grazie! 💪<br>Alessio</p>
<script>document.getElementById('f').onsubmit=async(ev)=>{ev.preventDefault();const f=ev.target,ok=document.getElementById('ok');try{const r=await fetch('/api/android/tester',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:f.email.value,website:f.website.value})});const j=await r.json();if(!r.ok)throw new Error(j.error||'Errore');f.style.display='none';ok.style.display='block';ok.textContent='✓ Fatto! Ti aggiungo e ti scrivo a '+f.email.value+' con i link.';}catch(e){alert(e.message)}};</script>`)); });
const andHits = new Map();
app.post('/api/android/tester', (req, res) => {
  const b = req.body || {};
  if (b.website) return res.json({ ok: true });
  const ip = String(req.get('cf-connecting-ip') || req.get('x-forwarded-for') || req.ip).split(',')[0].trim(), now = Date.now();
  const hits = (andHits.get(ip) || []).filter((t) => now - t < 36e5);
  if (hits.length >= 5) return res.status(429).json({ error: 'Troppe richieste, riprova più tardi' });
  andHits.set(ip, [...hits, now]);
  const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(email)) return res.status(400).json({ error: 'Email non valida' });
  const u = currentUser(req), list = (db.androidTesters ||= []);
  if (!list.some((x) => x.email === email)) { list.push({ email, userId: u?.id || '', name: u?.name || '', at: new Date().toISOString(), added: '' }); save(); }
  res.json({ ok: true });
});
admin.get('/android-testers', (req, res) => res.json({ list: db.androidTesters || [], links: ANDROID_LINKS() }));
// Alessio le ha incollate nell'elenco della Play Console: segna aggiunte e manda a ognuno l'email coi link
admin.post('/android-testers/added', express.json(), async (req, res) => {
  const L = ANDROID_LINKS(), want = new Set((req.body?.emails || []).map((e) => String(e).toLowerCase()));
  let sent = 0;
  for (const t of db.androidTesters || []) {
    if (t.added || !want.has(t.email)) continue;
    t.added = new Date().toISOString();
    const nome = (t.name || '').split(' ')[0];
    try {
      await mailer.send({ to: t.email, subject: '📲 Sei dentro: scarica l\'app Android di UN-MEMBER',
        body: `Ciao${nome ? ' ' + nome : ''}!\n\nTi ho aggiunto ai tester dell'app Android. Ora:\n\n1) Tocca "Diventa un tester": ${L.test}\n2) Scarica l'app dal Play Store: ${L.store}\n3) Accedi con la stessa email che usi nell'app: ritrovi tutto.\n\nTieni l'app installata almeno 14 giorni: serve a Google per pubblicarla per tutti. Grazie di cuore!\n\nDaje 💪\nAlessio`,
        htmlBody: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;font-size:15px;line-height:1.5"><p>Ciao${nome ? ' ' + escHtml(nome) : ''}!</p><p>Ti ho aggiunto ai tester dell'app Android. Ora:</p>${andBtn(L.test, '1 · Diventa un tester')}${andBtn(L.store, '2 · Scarica l\'app dal Play Store')}<p>3 · Accedi con la <b>stessa email</b> che usi nell'app: ritrovi tutto.</p><p>Tieni l'app installata almeno 14 giorni: serve a Google per pubblicarla per tutti. Grazie di cuore!</p><p>Daje 💪<br>Alessio</p></div>` });
      sent++;
    } catch { t.added = ''; }
  }
  save(); res.json({ sent, list: db.androidTesters || [] });
});
const contact = () => escHtml(db.settings.supportEmail || process.env.GMAIL_USER || '');
// landing della app (link per Instagram, pubblicità, bio): public/scopri.html
// ora la landing è un sito a parte su www.un-member.com: i vecchi link /scopri e /app ci portano lì (con gli utm)
app.get('/coaching', (req, res) => (/^(localhost|127\.0\.0\.1)$/.test(req.hostname) ? res.sendFile(path.join(__dirname, 'public', 'coaching.html')) : res.redirect(301, 'https://www.un-member.com/coaching' + (req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : ''))));
app.get(['/scopri', '/app'], (req, res) => res.redirect(301, 'https://www.un-member.com/app' + (req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '')));
app.get('/privacy', (req, res) => res.send(infoPage('Privacy', `<h1>Informativa privacy di UN-MEMBER</h1>
<p>UN-MEMBER è l'app di allenamento di Alessio Proietti (UN-COACH). Qui trovi quali dati usiamo, perché e come cancellarli. Per qualsiasi domanda: <a href="mailto:${contact()}">${contact()}</a>.</p>
<h2>Quali dati raccogliamo</h2><ul>
<li><b>Account:</b> nome, email e password (salvata cifrata).</li>
<li><b>Profilo e progressi</b>, solo se li inserisci tu: sesso, anno di nascita, altezza, peso, obiettivo, risposte al questionario iniziale, allenamenti fatti, risultati dei test, diario del cibo, foto dei progressi (le vedi solo tu).</li>
<li><b>Community:</b> messaggi, foto e immagine del profilo che pubblichi nella chat di gruppo o nei messaggi privati.</li>
<li><b>Utilizzo:</b> data dell'ultimo accesso e giorni in cui usi l'app; da quale pubblicità o link sei arrivato (parametri utm).</li>
<li><b>Candidatura al personal coaching</b> (pagina UN-COACHING), solo se la compili: nome, età, email, telefono, professione, risposte sul tuo allenamento, obiettivi, disponibilità e preferenze sul percorso. Servono solo a valutare la candidatura e ricontattarti; se non diventi cliente la cancelliamo entro 12 mesi, o prima se ce lo chiedi.</li>
<li><b>Fotocamera (Quality Test):</b> le immagini vengono analizzate solo sul tuo telefono per contare le ripetizioni e non vengono inviate né salvate. Se scegli di pubblicare o salvare la card finale, salviamo solo quell'immagine.</li></ul>
<h2>Cookie e pubblicità</h2><p>Sul sito www.un-member.com, <b>solo se premi "Accetta"</b>, usiamo il pixel di Meta (Facebook/Instagram) per misurare quali pubblicità portano iscrizioni. In quel caso a Meta arrivano: la visita, i click sui bottoni, l'iscrizione, l'inizio della prova e l'eventuale abbonamento, con la tua email in forma cifrata (non leggibile) e i dati tecnici del browser. <b>Mai</b> dati del corpo, foto, allenamenti o informazioni sulla salute. Puoi cambiare idea da "Preferenze cookie" in fondo al sito. Senza consenso contiamo solo visite e click in modo anonimo, senza cookie.</p>
<h2>Perché li usiamo</h2><ul><li>Farti usare l'app: allenamenti, progressi, community.</li><li>Gestire il tuo accesso (prova gratuita e abbonamento) e risponderti.</li><li>Mandarti email di servizio e promemoria; da ogni email puoi cancellarti con "Cancellati qui".</li></ul>
<p>Non vendiamo i tuoi dati e non usiamo strumenti pubblicitari o di tracciamento dentro l'app.</p>
<h2>Chi ci aiuta</h2><ul><li><b>Render</b> (hosting del server e dei dati).</li><li><b>Google (Gmail)</b> per spedire e ricevere le email.</li><li>I pagamenti, se ti abboni, avvengono fuori dall'app su piattaforme di pagamento (per esempio Stripe) con le loro informative.</li></ul>
<h2>Per quanto tempo</h2><p>Finché hai l'account. Quando lo cancelli eliminiamo profilo, progressi e foto. I messaggi già scritti nella community restano visibili come "Ex membro" e teniamo solo la tua email con la data della cancellazione.</p>
<h2>I tuoi diritti</h2><p>Puoi chiedere accesso, correzione o cancellazione dei tuoi dati scrivendo a <a href="mailto:${contact()}">${contact()}</a>, e puoi rivolgerti al Garante per la protezione dei dati personali. Per cancellare l'account: <a href="/elimina-account">come eliminare l'account</a>.</p>`)));
app.get('/elimina-account', (req, res) => res.send(infoPage('Elimina account', `<h1>Eliminare l'account UN-MEMBER</h1>
<h2>Dall'app</h2><ol><li>Apri l'app e vai su <b>Profilo</b>.</li><li>In fondo tocca <b>"Elimina il mio account"</b>.</li><li>Scrivi <b>ELIMINA</b> per confermare.</li></ol>
<h2>Senza app</h2><p>Scrivi a <a href="mailto:${contact()}?subject=Elimina%20il%20mio%20account">${contact()}</a> dall'email con cui sei iscritto, con oggetto "Elimina il mio account": lo cancelliamo entro 7 giorni.</p>
<h2>Cosa viene cancellato</h2><p>Profilo, progressi, allenamenti, diario del cibo e foto. I messaggi già scritti nella community restano visibili come "Ex membro"; teniamo solo la tua email con la data della cancellazione. Dettagli nella <a href="/privacy">privacy</a>.</p>`)));
// POST: tasto della pagina oppure "Annulla iscrizione" di Gmail (List-Unsubscribe-Post)
app.post('/disiscriviti', express.urlencoded({ extended: false }), (req, res) => {
  const e = String(req.query.e || '').toLowerCase(), t = String(req.query.t || '');
  if (!e || t !== unsubTok(e)) return res.status(400).send(unsubPage('Link non valido', 'Il link non è completo: aprilo di nuovo dall\'email.'));
  db.unsubscribed = (db.unsubscribed || []).filter((x) => x !== e);
  if (!req.query.undo) db.unsubscribed.push(e);
  save();
  res.send(req.query.undo ? unsubPage('Fatto 👍', 'Riceverai di nuovo le nostre email.') : unsubPage('Fatto, sei cancellato', 'Non riceverai più le nostre email. Se cambi idea, riapri il link dall\'ultima email.'));
});
// ---- email "ci manchi" a chi non apre l'app da più di 3 giorni: la prima dopo 4 giorni, poi una a settimana, massimo 6 in tutto (6 testi diversi)
const FU_GAP = 7, FU_MAX = 6;
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00Z') - Date.parse(a + 'T12:00Z')) / 864e5);
function fuInfo(u) {
  const t = today();
  const progs = db.programs.filter((p) => p.published && (p.kind !== 'cycle' || (p.startDate <= t && (!p.endDate || p.endDate > t))))
    .map((p) => ({ title: p.title, subtitle: p.kind === 'cycle' ? 'Programma del mese' : p.subtitle || '', month: p.kind === 'cycle' }))
    .sort((a, b) => b.month - a.month);
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
  const weekWorkouts = db.users.reduce((n, x) => n + x.history.filter((h) => h.date >= weekAgo).length, 0);
  return { name: mails.firstName(u.name), url: PUBLIC_URL, access: canUse(u), programs: progs, news: db.settings.followupNews || '', soon: db.settings.followupSoon || '', weekWorkouts, unsub: unsubLink(u.email), settings: db.settings };
}
function followupDue() {
  const t = today(), coach = coachUser();
  return db.users.filter((u) => {
    if (u.id === coach?.id || isClient(u) || u.academyOnly || u.shopOnly || u.community?.banned || isUnsub(u.email) || inTrial(u)) return false;
    const seen = (u.lastSeen || u.joined || t).slice(0, 10), f = u.followup || {};
    if (daysBetween(seen, t) <= 3 || contactedToday(u)) return false;
    if (funnelUser(u) && funnel.inFunnel(u, t)) return false; // durante il funnel della prova niente "Ci manchi"
    if (Object.values(u.trialMails || {}).some((d) => daysBetween(d, t) < 3) || Object.values(u.funnel?.sent || {}).some((d) => daysBetween(d, t) < 3)) return false; // appena ricevuta un'email della prova
    // al massimo 6 "Ci manchi" in tutto, ognuna con un testo diverso: lo stesso testo non arriva mai due volte
    return (f.n || 0) < FU_MAX && (!f.last || daysBetween(f.last, t) >= FU_GAP);
  });
}
async function runFollowups() {
  if (!db.settings.followupMail) return;
  let sent = 0, failed = 0, lastErr = '';
  for (const u of followupDue()) {
    if (!canSendToday()) break;
    const f = (u.followup ||= { n: 0, streak: 0, last: '' });
    const seen = (u.lastSeen || u.joined || '').slice(0, 10);
    if (f.last && seen > f.last) f.streak = 0;
    try { await sendOne({ to: u.email, hasFooter: true, ...followups.render(f.n || 0, fuInfo(u)) }); f.n = (f.n || 0) + 1; f.streak = (f.streak || 0) + 1; f.last = today(); markContact(u); sent++; } catch (e) { failed++; lastErr = e.message; }
  }
  if (sent || failed) logMail({ kind: 'ci-manchi', label: 'Ci manchi', sent, failed, error: lastErr });
  save();
}
admin.get('/followup', (req, res) => {
  const due = followupDue();
  const me = { name: 'Alessio', email: process.env.GMAIL_USER || 'prova@example.com' };
  const sample = (n, access) => followups.render(n, { ...fuInfo({ ...me, history: [] }), name: 'Alessio', access });
  res.json({ enabled: !!db.settings.followupMail, due: due.map((u) => ({ name: u.name, email: u.email, access: canUse(u), next: (u.followup?.n || 0) % followups.VARIANTS, lastSeen: (u.lastSeen || u.joined || '').slice(0, 10) })),
    unsubscribed: db.unsubscribed || [], bounced: Object.keys(db.bounced || {}), samples: Array.from({ length: followups.VARIANTS }, (_, n) => sample(n, true)), expiredSample: sample(0, false) });
});
admin.post('/followup/test', async (req, res) => {
  const n = Number(req.body?.n) || 0, access = req.body?.access !== false;
  try { await mailer.send({ to: process.env.GMAIL_USER, ...followups.render(n, { ...fuInfo({ name: 'Alessio', email: process.env.GMAIL_USER, history: [] }), name: 'Alessio', access }), subject: `[PROVA] ${followups.render(n, { ...fuInfo({ name: 'Alessio', email: process.env.GMAIL_USER }), name: 'Alessio', access }).subject}` }); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); }
});
async function mailTick(force) {
  if (mailBusy || !mailer.configured()) return;
  mailBusy = true;
  try {
    await runCampaigns();
    const n = romeNow(), hour = Number(db.settings.trialMailHour ?? 10);
    if (force || (n.hour >= hour && db.lastTrialMails !== n.date)) { db.lastTrialMails = n.date; await runBounces(); await runFunnel(); await runTrialMails(); await runFollowups(); }
  } finally { mailBusy = false; }
}
setInterval(() => mailTick().catch(() => {}), 5 * 60 * 1000);
// ---- messaggi automatici del coach nella chat privata (benvenuto, 3° giorno, 6° giorno se è in prova)
// Partono solo per chi si iscrive da quando la funzione è attiva (db.coachMsgsFrom), tra le 8 e le 21.
const COACH_STAGES = [{ key: 'w', from: 0, to: 2, text: 'coachMsg0', video: true }, { key: 'd3', from: 3, to: 5, text: 'coachMsg3' }, { key: 'd6', from: 6, to: 8, text: 'coachMsg6', trialOnly: true }];
function coachTick() {
  const coach = coachUser();
  if (!coach || db.settings.coachMsgs === false) return;
  const n = romeNow();
  if (!db.coachMsgsFrom) { db.coachMsgsFrom = n.date; save(); }
  if (n.hour < 8 || n.hour >= 21) return;
  let changed = false;
  for (const u of db.users) {
    if (u.id === coach.id || isClient(u) || u.academyOnly || u.shopOnly || !u.joined || u.joined < db.coachMsgsFrom || u.community?.banned) continue; // coaching: niente messaggi automatici (parlano della community)
    const day = Math.round((Date.parse(n.date) - Date.parse(u.joined)) / 864e5), sent = (u.coachMsgs ||= {});
    for (const st of COACH_STAGES) {
      if (sent[st.key] || day < st.from) continue;
      if (st.key !== 'w' && funnelUser(u)) { sent[st.key] = 'funnel'; changed = true; continue; } // 3° e 6° giorno li fa il funnel
      if (contactedToday(u)) break; // oggi ha già ricevuto qualcosa: riprova domani (se è ancora nella finestra)
      if (day > st.to || (st.trialOnly && !inTrial(u)) || (st.key !== 'w' && !sent.w)) { sent[st.key] = 'skip'; changed = true; continue; }
      const name = String(u.name || '').trim().split(/\s+/)[0];
      const text = String(db.settings[st.text] || EMPTY.settings[st.text]).replace(/\{nome\}/gi, name).trim();
      const m = { id: newId(), room: dmKey(coach.id, u.id), from: coach.id, text, ts: Date.now() };
      if (st.video && (db.settings.welcomeVideo || db.settings.welcomeUrl)) m.video = true;
      db.messages.push(m);
      pushTo(u, { title: '💬 Alessio ti ha scritto', body: text.slice(0, 120), url: `/#/chat/dm-${coach.id}`, tag: 'coach' }, 'chat');
      sent[st.key] = new Date().toISOString(); markContact(u); changed = true;
      break; // un messaggio alla volta
    }
  }
  if (changed) save();
}
setInterval(() => { try { coachTick(); } catch (e) { console.error('coachTick', e.message); } }, 5 * 60 * 1000);

// ---- notifiche push (web push: Android, iPhone con l'app sulla schermata Home, PC) ---------------------
// Chiavi VAPID create una volta e tenute nel db (che non va su git). Il membro sceglie l'orario del promemoria.
const webpush = require('web-push');
function vapid() {
  if (!db.vapid) { db.vapid = webpush.generateVAPIDKeys(); save(); }
  webpush.setVapidDetails(`mailto:${db.settings.supportEmail || 'uncoach.info@gmail.com'}`, db.vapid.publicKey, db.vapid.privateKey);
  return db.vapid.publicKey;
}
// notifiche Apple (app iPhone): HTTP/2 verso i server Apple con un "gettone" firmato con la chiave .p8
// variabili su Render: APNS_KEY_P8 (testo della chiave), APNS_KEY_ID, APNS_TEAM_ID; APNS_SANDBOX=1 solo per le prove da Xcode
const http2 = require('http2');
let apnsJwt = { token: '', at: 0 }, apnsConn = null;
const apnsOn = () => !!(process.env.APNS_KEY_P8 && process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID);
function apnsToken() {
  if (apnsJwt.token && Date.now() - apnsJwt.at < 45 * 60e3) return apnsJwt.token;
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = b64({ alg: 'ES256', kid: process.env.APNS_KEY_ID }), body = b64({ iss: process.env.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) });
  const key = process.env.APNS_KEY_P8.replace(/\\n/g, '\n');
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  apnsJwt = { token: `${head}.${body}.${sig}`, at: Date.now() };
  return apnsJwt.token;
}
function apnsSend(token, msg) {
  return new Promise((ok) => {
    try {
      if (!apnsConn || apnsConn.closed || apnsConn.destroyed) { apnsConn = http2.connect(process.env.APNS_SANDBOX === '1' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com'); apnsConn.on('error', () => { apnsConn = null; }); }
      const req = apnsConn.request({ ':method': 'POST', ':path': `/3/device/${token}`, authorization: `bearer ${apnsToken()}`, 'apns-topic': process.env.APNS_TOPIC || 'theunconventionalcoach.ymove.app', 'apns-push-type': 'alert', 'content-type': 'application/json' });
      let status = 0, data = '';
      req.on('response', (h) => { status = h[':status']; });
      req.on('data', (c) => { data += c; });
      req.on('end', () => ok({ status, reason: (() => { try { return JSON.parse(data).reason; } catch { return ''; } })() }));
      req.on('error', () => ok({ status: 0 }));
      req.end(JSON.stringify({ aps: { alert: { title: msg.title, body: msg.body }, sound: 'default', 'thread-id': msg.tag || 'un' }, url: msg.url || '/#/' }));
      req.setTimeout(10000, () => { req.close(); ok({ status: 0 }); });
    } catch { ok({ status: 0 }); }
  });
}
async function pushTo(u, msg, kind) {
  const p = u?.push;
  if ((!p?.subs?.length && !p?.ios?.length) || p.off?.includes(kind)) return 0;
  let ok = 0;
  if (p.ios?.length && apnsOn()) for (const t of p.ios.slice()) {
    const r = await apnsSend(t, msg);
    if (r.status === 200) ok++;
    else if (r.status === 410 || r.reason === 'BadDeviceToken' || r.reason === 'Unregistered') { p.ios = p.ios.filter((x) => x !== t); save(); }
  }
  p.subs ||= [];
  for (const s of p.subs.slice()) {
    try { vapid(); await webpush.sendNotification(s, JSON.stringify(msg), { TTL: 6 * 3600 }); ok++; }
    catch (e) { if (e.statusCode === 404 || e.statusCode === 410) { p.subs = p.subs.filter((x) => x.endpoint !== s.endpoint); save(); } }
  }
  return ok;
}
app.get('/api/push/key', (req, res) => res.json({ key: vapid() }));
me.post('/push', (req, res) => {
  const s = req.body?.sub;
  if (!s?.endpoint || !/^https:\/\//.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth) return res.status(400).json({ error: 'Iscrizione alle notifiche non valida' });
  const p = (req.user.push ||= { subs: [], hour: 9 });
  p.subs = [...p.subs.filter((x) => x.endpoint !== s.endpoint), { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } }].slice(-5);
  save(); res.json(pushState(req.user));
});
me.put('/push', (req, res) => {
  const p = (req.user.push ||= { subs: [], hour: 9 });
  if (req.body?.hour != null) p.hour = Math.min(21, Math.max(6, Math.floor(Number(req.body.hour)) || 9));
  if (Array.isArray(req.body?.off)) p.off = req.body.off.filter((k) => ['workout', 'missed', 'chat', 'group'].includes(k));
  save(); res.json(pushState(req.user));
});
me.delete('/push', (req, res) => {
  const p = req.user.push; const ep = String(req.body?.endpoint || '');
  if (p) p.subs = ep ? p.subs.filter((x) => x.endpoint !== ep) : [];
  save(); res.json(pushState(req.user));
});
// app iPhone: il token Apple del telefono (esadecimale)
me.post('/push-ios', (req, res) => {
  const t = String(req.body?.token || '').trim();
  if (!/^[0-9a-fA-F]{32,200}$/.test(t)) return res.status(400).json({ error: 'Token notifiche non valido' });
  const p = (req.user.push ||= { subs: [], hour: 9 });
  p.ios = [...(p.ios || []).filter((x) => x !== t), t].slice(-5);
  save(); res.json(pushState(req.user));
});
me.delete('/push-ios', (req, res) => { if (req.user.push) req.user.push.ios = []; save(); res.json(pushState(req.user)); });
me.post('/push/test', async (req, res) => res.json({ sent: await pushTo(req.user, { title: 'Notifiche attive ✅', body: 'Daje! Da oggi ti ricordo io gli allenamenti 💪', url: '/#/' }) }));
// chat: in privato subito; nel gruppo raggruppate (una ogni 3 ore, 30 minuti se scrive il coach) e solo a chi non l'ha già letta
function chatPush(from, r, m) {
  const body = (m.photo ? `📷 ${m.text || 'Foto'}` : m.text).slice(0, 120);
  if (r.other) return pushTo(r.other, { title: `💬 ${isCoach(from) ? 'Alessio' : from.name}`, body, url: `/#/chat/dm-${from.id}`, tag: `dm-${from.id}` }, 'chat');
  // chi riceve una risposta lo sa subito (anche nei gruppi), poi non riceve anche l'avviso del gruppo
  const q = m.replyTo && db.messages.find((x) => x.id === m.replyTo), to = q && db.users.find((x) => x.id === q.from);
  if (to && to.id !== from.id && !blockedBy(to, from.id)) pushTo(to, { title: `↩️ ${isCoach(from) ? 'Alessio' : from.name} ti ha risposto`, body, url: `/#/chat/${r.other ? `dm-${from.id}` : roomParam(r.key)}`, tag: `reply-${m.id}` }, 'chat');
  if (!isGroup(r.key)) return;
  const label = roomLabel(r.key), param = roomParam(r.key);
  const coach = isCoach(from), gap = (coach ? 30 : 180) * 60e3, now = Date.now();
  for (const u of db.users) {
    const p = u.push;
    if (u.id === from.id || u.id === to?.id || (!p?.subs?.length && !p?.ios?.length) || !inCommunity(u) || !canUse(u) || blockedBy(u, from.id) || (u.lastRead?.[param] || 0) >= m.ts || now - (p.lastGroup || 0) < gap) continue;
    p.lastGroup = now;
    pushTo(u, { title: coach ? `📣 Alessio in ${label}` : `💬 ${label}`, body: coach ? body : `${from.name}: ${body}`, url: `/#/chat/${param}`, tag: 'group' }, 'group');
  }
}
const pushState = (u) => ({ subs: (u.push?.subs || []).map((x) => x.endpoint), ios: u.push?.ios || [], hour: u.push?.hour ?? 9, off: u.push?.off || [] });
// l'app dice al server qual è il prossimo allenamento (lo calcola lei), per il promemoria del mattino
// ---- contapassi: i passi arrivano dall'app iPhone/Android (Salute / Health Connect) o scritti a mano ----
// u.steps = { 'YYYY-MM-DD': { n, src: 'auto'|'manual', at } } (ultimi 120 giorni); obiettivo: del coach per i clienti del coaching, altrimenti del membro
const stepGoalOf = (u) => Number(u.coaching?.on && u.coaching.stepGoal) || Number(u.stepGoal) || 0;
me.put('/steps', (req, res) => {
  const u = req.user, days = req.body?.days, src = req.body?.src === 'auto' ? 'auto' : 'manual', t = romeToday();
  if (!days || typeof days !== 'object') return res.status(400).json({ error: 'Dati mancanti' });
  u.steps ||= {};
  for (const [d, v] of Object.entries(days).slice(0, 60)) {
    const n = Math.round(Number(v));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > t || daysBetween(d, t) > 45 || !(n >= 0 && n <= 150000)) continue;
    if (src === 'auto' && u.steps[d]?.src === 'manual' && u.steps[d].n > n) continue; // il dato a mano più alto resta
    u.steps[d] = { n, src, at: new Date().toISOString() };
  }
  const keep = Object.keys(u.steps).sort().slice(-120); u.steps = Object.fromEntries(keep.map((k) => [k, u.steps[k]]));
  save(); res.json({ steps: u.steps, stepGoal: stepGoalOf(u) });
});
me.put('/step-goal', (req, res) => {
  const u = req.user;
  if (u.coaching?.on && u.coaching.stepGoal) return res.status(403).json({ error: 'Il tuo obiettivo lo decide il coach' });
  const g = Math.round(Number(req.body?.goal) || 0);
  if (g && (g < 1000 || g > 50000)) return res.status(400).json({ error: "Scegli un obiettivo tra 1.000 e 50.000 passi" });
  u.stepGoal = g;
  if (typeof req.body?.remind === 'boolean') u.stepRemind = req.body.remind;
  save(); res.json({ stepGoal: stepGoalOf(u), stepRemind: u.stepRemind !== false });
});
me.put('/next', (req, res) => { req.user.nextWo = { title: String(req.body?.title || '').slice(0, 80), program: String(req.body?.program || '').slice(0, 80) }; res.json({ ok: true }); });

// testi in romano leggero: {nome}, {wo} = allenamento, {n} = giorni senza allenarsi
const PUSH_TXT = {
  workout: [
    ['Oggi si allena 💪', '{nome}, oggi tocca a «{wo}». Daje che in mezz\'ora sei a posto!'],
    ['È il tuo giorno! 🔥', '{nome}, ti aspetta «{wo}». Prendi la kettlebell e annamo!'],
    ['Allenamento pronto ✅', '«{wo}» sta lì che t\'aspetta, {nome}. Riscaldamento e sei dentro.'],
  ],
  missed: [
    ['Oh {nome}, che fine hai fatto? 👀', 'Sono {n} giorni che non ti alleni… la kettlebell sta a prende la polvere. Ripartiamo oggi?'],
    ['Non è che hai mollato, eh? 😏', '{nome}, bastano 20 minuti per rimetterti in carreggiata. Apri l\'app e daje!'],
    ['Ao, {nome}! 😄', '{n} giorni senza allenamento… Che fai, non ti alleni più? Oggi è il giorno buono.'],
    ['Ti aspetto 💪', 'Anche un allenamento corto vale, {nome}. Il difficile è iniziare: il resto lo facciamo insieme.'],
  ],
};
const fillTxt = (t, v) => t.replace(/\{nome\}/g, v.nome).replace(/\{wo\}/g, v.wo).replace(/\{n\}/g, v.n);
const lastWorkoutDate = (u) => (u.history.at(-1)?.date || '').slice(0, 10);
// ogni 5 minuti: all'ora scelta dal membro (ora di Roma), una notifica al giorno al massimo
async function pushTick() {
  const n = romeNow(), wd = new Date(n.date + 'T12:00Z').getUTCDay();
  for (const u of db.users) {
    const p = u.push;
    if ((!p?.subs?.length && !p?.ios?.length) || !canUse(u) || n.hour !== (p.hour ?? 9) || p.lastDay === n.date) continue;
    if (contactedToday(u) || (funnelUser(u) && funnel.dueStep(u, { today: n.date, workouts: u.history.length, converted: hasAccess(u) }, db.settings))) { p.lastDay = n.date; continue; }
    const last = lastWorkoutDate(u), gap = last ? daysBetween(last, n.date) : daysBetween(u.joined, n.date);
    if (last === n.date) continue; // già allenato oggi
    const nome = String(u.name || '').trim().split(/\s+/)[0] || '', train = (u.profile?.trainingDays || [1, 3, 5]).includes(wd);
    let msg = null;
    if (gap >= 3 && (p.missedRow || 0) < 4 && (!p.lastMissed || daysBetween(p.lastMissed, n.date) >= 3) && !p.off?.includes('missed')) {
      const [t, b] = PUSH_TXT.missed[(p.missedRow || 0) % PUSH_TXT.missed.length];
      msg = { kind: 'missed', title: fillTxt(t, { nome, wo: '', n: gap }), body: fillTxt(b, { nome, wo: '', n: gap }) };
      p.missedRow = (p.missedRow || 0) + 1; p.lastMissed = n.date;
    } else if (train && u.nextWo?.title && !p.off?.includes('workout')) {
      const [t, b] = PUSH_TXT.workout[(p.woRow = ((p.woRow || 0) + 1) % PUSH_TXT.workout.length)];
      msg = { kind: 'workout', title: fillTxt(t, { nome, wo: u.nextWo.title, n: gap }), body: fillTxt(b, { nome, wo: u.nextWo.title, n: gap }) };
    }
    if (gap < 3) p.missedRow = 0; // si è allenato di recente: i promemoria "che fine hai fatto" ripartono da capo
    p.lastDay = n.date;
    if (msg && await pushTo(u, { title: msg.title, body: msg.body, url: '/#/', tag: msg.kind }, msg.kind)) markContact(u);
    save();
  }
}
setInterval(() => { pushTick().catch((e) => console.error('pushTick', e.message)); }, 5 * 60 * 1000);
// contapassi: la sera (20:00 di Roma, settings.stepHour) a chi ha un obiettivo e non l'ha ancora raggiunto.
// I membri se lo scelgono da soli (obiettivo + promemoria acceso); i clienti del coaching lo ricevono sempre quando il coach mette l'obiettivo.
async function stepTick() {
  const n = romeNow();
  if (n.hour !== (Number(db.settings.stepHour) || 20)) return;
  for (const u of db.users) {
    const goal = stepGoalOf(u), p = u.push, coach = !!(u.coaching?.on && u.coaching.stepGoal);
    if (!goal || (!p?.subs?.length && !p?.ios?.length) || p.stepDay === n.date || !(coach || (canUse(u) && u.stepRemind !== false))) continue;
    p.stepDay = n.date;
    const s = u.steps?.[n.date], nome = String(u.name || '').trim().split(/\s+/)[0] || '';
    if (s && s.n >= goal) { save(); continue; }
    const fmt = (x) => Number(x).toLocaleString('it-IT');
    const msg = s ? { title: `Ti mancano ${fmt(goal - s.n)} passi 👟`, body: `${nome}, sei a ${fmt(s.n)} su ${fmt(goal)}${s.src === 'auto' ? ` (ultimo dato delle ${new Date(s.at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' })})` : ''}. Una camminata dopo cena e ci sei!` }
      : { title: 'Come vanno i passi oggi? 👟', body: `${nome}, il tuo obiettivo è ${fmt(goal)} passi. Apri l'app e guarda quanto ti manca.` };
    await pushTo(u, { ...msg, url: '/#/', tag: 'steps' }, coach ? 'steps-coach' : 'steps'); // al cliente del coaching arriva sempre
    save();
  }
}
setInterval(() => { stepTick().catch((e) => console.error('stepTick', e.message)); }, 5 * 60 * 1000);
setTimeout(() => { try { coachTick(); } catch {} }, 20 * 1000);
// dal pannello: messaggio nella chat privata a nome del coach (UN-COACH), con la notifica come un messaggio normale
admin.post('/coach-message', (req, res) => {
  const coach = coachUser(), u = db.users.find((x) => x.id === String(req.body?.userId || ''));
  const text = String(req.body?.text || '').trim().slice(0, 2000);
  if (!coach) return res.status(400).json({ error: 'Account del coach non trovato' });
  if (!u || u.id === coach.id) return res.status(404).json({ error: 'Membro non trovato' });
  if (!text) return res.status(400).json({ error: 'Scrivi un messaggio' });
  const key = dmKey(coach.id, u.id), m = { id: newId(), room: key, from: coach.id, text, ts: Date.now() };
  db.messages.push(m);
  (coach.lastRead ||= {})[`dm-${u.id}`] = m.ts;
  save();
  chatPush(coach, { key, other: u }, m);
  res.json({ ok: true });
});
// messaggio del coach nella chat Generale (annunci scritti dal pannello o dalla sessione, sempre dopo l'ok di Alessio)
admin.post('/coach-general', (req, res) => {
  const coach = coachUser(), text = String(req.body?.text || '').trim().slice(0, 2000);
  if (!coach) return res.status(400).json({ error: 'Account del coach non trovato' });
  if (!text) return res.status(400).json({ error: 'Scrivi un messaggio' });
  const m = { id: newId(), room: 'general', from: coach.id, text, ts: Date.now() };
  db.messages.push(m); (coach.lastRead ||= {}).general = m.ts; save();
  chatPush(coach, { key: 'general' }, m);
  res.json({ ok: true, id: m.id });
});
// ultime risposte dei membri al coach, per il pannello
admin.get('/coach-replies', (req, res) => {
  const coach = coachUser();
  if (!coach) return res.json({ coach: null, replies: [] });
  const out = [], seen = new Set();
  for (let i = db.messages.length - 1; i >= 0 && out.length < 15; i--) {
    const m = db.messages[i];
    if (!m.room.startsWith('dm:') || !m.room.split(':').includes(coach.id) || m.from === coach.id || seen.has(m.room)) continue;
    seen.add(m.room);
    const u = db.users.find((x) => x.id === m.from);
    const answered = db.messages.some((x) => x.room === m.room && x.from === coach.id && x.ts > m.ts);
    out.push({ name: u?.name || 'Ex membro', email: u?.email || '', text: m.deleted ? '' : m.text || (m.voice ? '🎤 Vocale' : m.clip ? '🎥 Video' : '📷 Foto'), ts: m.ts, room: `dm-${m.from}`, answered });
  }
  res.json({ coach: { name: coach.name, email: coach.email }, from: db.coachMsgsFrom || '', replies: out });
});
admin.get('/mail', (req, res) => res.json({ configured: mailer.configured(), from: process.env.GMAIL_USER || '', hour: Number(db.settings.trialMailHour ?? 10), today: db.mailDay?.date === romeToday() ? db.mailDay.count : 0, cap: DAILY_CAP, log: db.mailLog || [],
  campaigns: Object.entries(db.campaigns || {}).map(([id, c]) => ({ id, label: c.label, subject: c.subject, created: c.created, done: c.done || '', total: c.recipients.length, sent: c.recipients.filter((r) => r.sent).length, failed: c.recipients.filter((r) => r.error).length })) }));
admin.post('/mail/test', async (req, res) => {
  const b = req.body || {};
  if (b.subject) {
    try { await mailer.send({ to: process.env.GMAIL_USER, subject: `[PROVA] ${String(b.subject).replace(/\{nome\}/gi, 'Alessio')}`, body: String(b.body || '').replace(/\{nome\}/gi, 'Alessio'), htmlBody: String(b.htmlBody || '').replace(/\{nome\}/gi, 'Alessio') }); return res.json({ ok: true }); } catch (e) { return res.status(400).json({ error: e.message }); }
  }
  try { await mailer.send({ to: process.env.GMAIL_USER, subject: 'Prova invio dall\'app UN-MEMBER ✅', body: 'Se leggi questa email, l\'app riesce a spedire dalla tua Gmail.', htmlBody: '<p>Se leggi questa email, l\'app riesce a spedire dalla tua Gmail. ✅</p>' }); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); }
});
admin.post('/mail/run', async (req, res) => { await mailTick(true); res.json({ ok: true, log: (db.mailLog || [])[0] || null }); });
// nuova campagna: { label, subject, body, htmlBody, recipients: [{ email, name }] } — salta chi l'ha già ricevuta con la stessa etichetta
admin.post('/campaign', (req, res) => {
  const b = req.body || {};
  const label = String(b.label || '').trim().slice(0, 80);
  if (!label || !b.subject || !(b.body || b.htmlBody)) return res.status(400).json({ error: 'Servono etichetta, oggetto e testo' });
  db.campaigns ||= {};
  const already = new Set(Object.values(db.campaigns).filter((c) => c.label === label).flatMap((c) => c.recipients.filter((r) => r.sent).map((r) => r.email)));
  const seen = new Set();
  const recipients = (Array.isArray(b.recipients) ? b.recipients : []).map((r) => ({ email: String(r.email || '').trim().toLowerCase(), name: String(r.name || '').trim() }))
    .filter((r) => /^\S+@\S+\.\S+$/.test(r.email) && !already.has(r.email) && !seen.has(r.email) && seen.add(r.email));
  if (!recipients.length) return res.status(400).json({ error: 'Nessun destinatario nuovo' });
  const id = newId();
  const from = b.from && !isNaN(Date.parse(b.from)) ? new Date(b.from).toISOString() : '';
  db.campaigns[id] = { label, subject: String(b.subject), body: String(b.body || ''), htmlBody: String(b.htmlBody || ''), created: new Date().toISOString(), from, recipients };
  save();
  mailTick().catch(() => {});
  res.json({ id, total: recipients.length, skipped: (b.recipients || []).length - recipients.length });
});
admin.post('/mail-token', (req, res) => {
  if (!db.mailToken || req.body?.renew) { db.mailToken = crypto.randomBytes(24).toString('base64url'); save(); }
  res.json({ token: db.mailToken });
});

// Tutte le clip nuove (4:3) in un unico .zip, con il nome dell'esercizio: da salvare sul Drive.
// Il pannello chiede un permesso valido 10 minuti, poi il telefono scarica il file direttamente (niente chiave nel link).
// ---- risposte dei clienti (lette dalla Gmail via IMAP) e settimana gratis in più ----------------
// (inbox richiesto in cima)
admin.get('/replies', async (req, res) => {
  try {
    if (req.query.sent) return res.json(await inbox.fetchReplies(Math.min(60, Number(req.query.days) || 21), true));
    const list = await inbox.fetchReplies(Math.min(60, Number(req.query.days) || 21));
    res.json(list.map((r) => { const u = db.users.find((x) => x.email === r.from);
      return { ...r, user: u ? { id: u.id, name: u.name, trialUntil: u.trialUntil || '', active: hasAccess(u), trial: inTrial(u), extraWeeks: u.extraWeeks || 0 } : null }; }));
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// una settimana di prova in più (massimo 2 a persona): riparte da oggi o dalla fine della prova se è ancora in corso
admin.post('/users/:id/extra-week', (req, res) => {
  const u = db.users.find((x) => x.id === req.params.id);
  if (!u) return res.status(404).end();
  // massimo 2 a persona; oltre solo se Alessio decide un'eccezione (force: true)
  if ((u.extraWeeks || 0) >= 2 && req.body?.force !== true) return res.status(409).json({ error: 'Ha già avuto 2 settimane in più' });
  const from = u.trialUntil && u.trialUntil >= today() ? u.trialUntil : today();
  const d = new Date(from + 'T12:00Z'); d.setUTCDate(d.getUTCDate() + 7);
  u.trialUntil = d.toISOString().slice(0, 10); u.extraWeeks = (u.extraWeeks || 0) + 1;
  if (!u.trialStart) u.trialStart = today();
  save();
  res.json({ trialUntil: u.trialUntil, extraWeeks: u.extraWeeks });
});
admin.post('/reply', express.json(), async (req, res) => {
  const { to, subject, body, inReplyTo, references } = req.body || {};
  if (!to || !body) return res.status(400).json({ error: 'Manca destinatario o testo' });
  try {
    const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;max-width:560px">${String(body).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</div>`;
    await mailer.send({ to, subject: /^re:/i.test(subject || '') ? subject : `Re: ${subject || ''}`, body, htmlBody: html, inReplyTo, references });
    logMail({ kind: 'risposta', label: to, sent: 1, failed: 0 });
    save();
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
const zipTokens = new Map();
admin.post('/clips-token', (req, res) => {
  const t = crypto.randomBytes(18).toString('base64url');
  zipTokens.set(t, Date.now() + 10 * 60e3);
  res.json({ url: `/api/clips.zip?t=${t}` });
});
const CRC_T = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC_T[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
app.get('/api/clips.zip', async (req, res) => {
  const exp = zipTokens.get(req.query.t);
  if (!exp || exp < Date.now()) return res.status(403).send('Link scaduto: ritorna nel pannello e premi di nuovo "Scarica tutte le clip".');
  const used = new Set(), files = [];
  for (const e of [...db.exercises].sort((a, b) => a.name.localeCompare(b.name))) {
    if (!e.video || e.video !== e.videoBox || !/^\/uploads\/[\w.-]+$/.test(e.video)) continue; // solo le clip nuove
    const p = path.join(UPLOADS, path.basename(e.video));
    if (!fs.existsSync(p)) continue;
    let name = `Nuovi esercizi/${e.name.replace(/[\\/:*?"<>|]/g, '-').trim()}.mp4`;
    for (let i = 2; used.has(name); i++) name = name.replace(/( \(\d+\))?\.mp4$/, ` (${i}).mp4`);
    used.add(name); files.push({ p, name: Buffer.from(name) });
  }
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="Nuovi esercizi UN-MEMBER.zip"`);
  // zip "stored" (senza ricompressione: gli mp4 sono già compressi), scritto un file alla volta
  let off = 0; const central = [];
  const write = (b) => new Promise((ok) => (res.write(b) ? ok() : res.once('drain', ok)));
  for (const f of files) {
    const data = await fs.promises.readFile(f.p), crc = crc32(data);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(f.name.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(f.name.length, 28); c.writeUInt32LE(off, 42);
    central.push(c, f.name);
    await write(h); await write(f.name); await write(data);
    off += 30 + f.name.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  await write(cd); res.end(end);
});

// UN-ACADEMY: corsi, community e live per trainer (academy.js)
// REBUILD: percorso a fasi con cicli personali, test e checkpoint (rebuild.js)
const REBUILD = require('./rebuild')(me, admin, { getDb: () => db, save: () => save(), newId, canUse, isClient, isStaff: (u) => !!u && (isCoach(u) || crypto.createHash('sha256').update(String(u.email || '').toLowerCase()).digest('hex') === OWNER_HASH) });
// KETTLEBELL FOUNDATIONS: 12 settimane, stessa logica di REBUILD ma modulo e dati separati (foundations.js)
const KBF = require('./foundations')(me, admin, { getDb: () => db, save: () => save(), newId, canUse, isClient, isStaff: (u) => !!u && (isCoach(u) || crypto.createHash('sha256').update(String(u.email || '').toLowerCase()).digest('hex') === OWNER_HASH), onActivate: (u) => REBUILD.onProgramChange(u, 'kbf') });
require('./academy')(app, admin, { getDb: () => db, save: () => save(), newId, currentUser, isCoach, isOwner: (u) => crypto.createHash('sha256').update(String(u.email || '').toLowerCase()).digest('hex') === OWNER_HASH, today, hashPassword, startSession });
// PROGRAMMI SINGOLI (shop.js): programmi comprati una volta (REBUILD Fase 1/2), area personale su /programmi
SHOP = require('./shop')(app, admin, { getDb: () => db, save: () => save(), newId, currentUser, isCoach, isOwner: (u) => crypto.createHash('sha256').update(String(u.email || '').toLowerCase()).digest('hex') === OWNER_HASH, today, hashPassword, startSession, rebuild: REBUILD, mail: (m) => mailer.send(m), stripeSub, appUrl: process.env.APP_URL || process.env.PUBLIC_URL || 'https://app.un-member.com' });
// INVITA E VINCI (referral.js): link personale, punti per ogni amico che paga, mesi gratis su richiesta
REF = require('./referral')(app, me, admin, { getDb: () => db, save: () => save(), newId, today, isClient, hasAccess, inTrial, grant, grantUntil, dayOf, mail: (m) => mailer.send(m), coachMail: stripeMail, pushTo, trialKey, contactedToday, markContact,
  isStaff: (u) => !!u && (isCoach(u) || crypto.createHash('sha256').update(String(u.email || '').toLowerCase()).digest('hex') === OWNER_HASH),
  knownEmail: (em) => db.trialEmails.includes(trialKey(em)) || !!db.kalos?.clients?.[em] || (db.deletedAccounts || []).some((x) => x.email === em) });
app.use('/api/admin', admin);
// il pannello vero sta su www.un-member.com/admin (sito della landing); in locale resta qui
app.get(['/admin', '/admin.html'], (req, res) => (/un-member\.(com|onrender\.com)$/i.test(req.hostname) ? res.redirect(302, 'https://www.un-member.com/admin') : res.sendFile(path.join(__dirname, 'public', 'admin.html'))));

app.listen(PORT, () => {
  console.log(`App su http://localhost:${PORT}  ·  admin su http://localhost:${PORT}/admin`);
  if (ADMIN_KEY === 'cambiami') console.log('ATTENZIONE: imposta ADMIN_KEY prima di metterla online');
});
