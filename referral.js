// INVITA E VINCI: ogni abbonato ha un link (/i/<codice>); quando un amico arrivato da lì paga il PRIMO abbonamento con Stripe,
// chi l'ha invitato riceve punti in base al piano (una volta sola per amico, mai sui rinnovi), validi dopo `wait` giorni.
// Con i punti si chiede un premio (mesi gratis): Alessio approva dal pannello e il rinnovo Stripe si sposta in avanti da solo.
// Dati: db.referral { on, points, prizes, wait, rows, reqs }, u.refCode (il suo codice), u.refBy (id di chi l'ha invitato).
const crypto = require('crypto');

const DEF = { on: false, wait: 14, points: { m: 10, s: 20, y: 30 }, prizes: [{ id: 'p1', months: 1, pts: 30 }, { id: 'p6', months: 6, pts: 100 }, { id: 'p12', months: 12, pts: 180 }] };
const PLAN = { m: 'Mensile', s: '6 mesi', y: 'Annuale' };
const monthsTxt = (n) => (n === 1 ? '1 mese' : n === 12 ? '1 anno' : `${n} mesi`);
const RESERVED = ['ADMIN', 'APP', 'PROVA', 'LINK', 'COACHING', 'ALESSIO', 'UNMEMBER', 'UNCOACH'];

module.exports = function referral(app, me, admin, { getDb, save, newId, today, isStaff, isClient, hasAccess, inTrial, grant, grantUntil, dayOf, mail, coachMail, pushTo, trialKey, knownEmail, contactedToday, markContact }) {
  const R = () => {
    const db = getDb(), r = (db.referral ||= JSON.parse(JSON.stringify(DEF)));
    r.rows ||= []; r.reqs ||= [];
    return r;
  };
  const user = (id) => getDb().users.find((u) => u.id === id);
  const first = (n) => String(n || '').trim().split(/\s+/)[0] || 'Amico';
  const hash = (em) => crypto.createHash('sha256').update('ref:' + trialKey(em)).digest('hex').slice(0, 24); // per non contare due volte la stessa email, anche dopo che l'account è cancellato
  const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const norm = (c) => String(c || '').normalize('NFD').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 20);
  const byCode = (c) => { const k = norm(c); return k ? getDb().users.find((u) => u.refCode === k) : null; };
  const canInvite = (u) => !!u && !u.academyOnly && !u.shopOnly && !isClient(u) && (hasAccess(u) || isStaff(u));
  const visible = (u) => (R().on || isStaff(u)) && (canInvite(u) || R().rows.some((x) => x.by === u.id));

  function codeOf(u) {
    if (u.refCode) return u.refCode;
    const base = norm(first(u.name)).slice(0, 12) || 'AMICO';
    let c = base, n = 1;
    while (c.length < 3 || RESERVED.includes(c) || byCode(c)) c = base + ++n;
    u.refCode = c; save();
    return c;
  }
  // in attesa finché non passano i giorni del rimborso, poi valgono da soli
  const ready = (x) => x.status === 'ok' && x.due <= today();
  const balance = (uid) => R().rows.filter((x) => x.by === uid && ready(x)).reduce((t, x) => t + x.pts, 0) - R().reqs.filter((q) => q.uid === uid && q.status !== 'no').reduce((t, q) => t + q.pts, 0);

  // ---- iscrizione: collega il nuovo membro a chi l'ha invitato. Non vale per chi aveva già un account o era già cliente
  function attach(u, code) {
    const r = R(), by = r.on || isStaff(byCode(code)) ? byCode(code) : null;
    if (!by || by.id === u.id || knownEmail(u.email) || r.rows.some((x) => x.em === hash(u.email)) || hash(by.email) === hash(u.email)) return false;
    u.refBy = by.id; u.refAt = today();
    return true;
  }
  // ---- primo pagamento dell'amico (chiamata a ogni fattura Stripe pagata: dalla seconda in poi non fa niente)
  function paid(u, p) {
    if (!u?.refBy || !p || !(p.amount > 0)) return;
    const r = R(), by = user(u.refBy), em = hash(u.email);
    if (!by || r.rows.some((x) => x.uid === u.id || x.em === em)) return;
    const k = p.days > 300 ? 'y' : p.days > 120 ? 's' : 'm';
    r.rows.push({ id: newId(), by: by.id, uid: u.id, em, plan: k, pts: Number(r.points[k]) || 0, amount: p.amount, at: today(), due: addDays(today(), r.wait), status: 'ok' });
    save();
  }
  // rimborso o abbonamento chiuso subito (prima che i punti valgano): i punti non arrivano
  function undo(u) {
    const x = u && R().rows.find((y) => y.uid === u.id && y.status === 'ok' && y.due > today());
    if (x) { x.status = 'no'; save(); }
  }
  function forget(uid) { // account cancellato: via i suoi punti e richieste; se era un amico resta solo la riga senza nome
    const r = R(); r.rows = r.rows.filter((x) => x.by !== uid); r.reqs = r.reqs.filter((q) => q.uid !== uid);
    for (const u of getDb().users) if (u.refBy === uid) delete u.refBy;
  }

  // ---- link da condividere
  app.get('/i/:code', (req, res) => {
    const by = byCode(req.params.code);
    res.redirect(302, by ? `/?utm_source=amico&utm_medium=invito#/prova?rif=${by.refCode}` : '/#/prova');
  });
  app.get('/api/ref/:code', (req, res) => { const by = byCode(req.params.code); const ok = by && (R().on || isStaff(by)); res.json(ok ? { code: by.refCode, name: first(by.name) } : {}); });

  // ---- membro
  const state = (u) => {
    const r = R(), bal = balance(u.id), open = r.reqs.find((q) => q.uid === u.id && q.status === 'new');
    const rows = r.rows.filter((x) => x.by === u.id).map((x) => ({ name: x.uid ? first(user(x.uid)?.name || 'Ex membro') : x.note || 'Punti extra', plan: PLAN[x.plan] || '', pts: x.pts, due: x.due, state: x.status === 'no' ? 'no' : ready(x) ? 'ok' : 'wait' }));
    const paidIds = new Set(r.rows.map((x) => x.uid));
    const pend = getDb().users.filter((x) => x.refBy === u.id && !paidIds.has(x.id)).map((x) => ({ name: first(x.name), state: inTrial(x) ? 'trial' : 'free', until: inTrial(x) ? x.trialUntil : '' }));
    return { preview: !r.on, code: codeOf(u), points: bal, waiting: rows.filter((x) => x.state === 'wait').reduce((t, x) => t + x.pts, 0), friends: [...rows, ...pend], per: r.points, wait: r.wait,
      prizes: r.prizes.map((p) => ({ ...p, title: `${monthsTxt(p.months)} gratis` })), open: open ? { title: `${monthsTxt(open.months)} gratis`, at: open.at } : null,
      past: r.reqs.filter((q) => q.uid === u.id && q.status !== 'new').map((q) => ({ title: `${monthsTxt(q.months)} gratis`, at: q.doneAt, ok: q.status === 'ok' })).reverse() };
  };
  me.get('/referral', (req, res) => res.json(visible(req.user) ? state(req.user) : { off: true }));
  me.post('/referral/request', (req, res) => {
    const u = req.user, r = R(), p = r.prizes.find((x) => x.id === req.body?.prize);
    if (!visible(u) || !p) return res.status(404).json({ error: 'Premio non disponibile' });
    if (r.reqs.some((q) => q.uid === u.id && q.status === 'new')) return res.status(409).json({ error: 'Hai già una richiesta in corso: appena Alessio la conferma ne puoi fare un\'altra' });
    if (balance(u.id) < p.pts) return res.status(409).json({ error: 'Non hai ancora abbastanza punti' });
    r.reqs.push({ id: newId(), uid: u.id, prize: p.id, months: p.months, pts: p.pts, at: today(), status: 'new' });
    save();
    coachMail(`🎁 ${u.name} chiede ${monthsTxt(p.months)} gratis`, `${u.name} (${u.email}) ha usato ${p.pts} punti per ${monthsTxt(p.months)} gratis.\n\nApprova o rifiuta dal pannello: https://www.un-member.com/admin → Invita e vinci.`);
    res.json(state(u));
  });

  // ---- sposta in avanti il prossimo pagamento su Stripe (periodo gratuito fino alla nuova data, niente addebito adesso)
  const API = process.env.STRIPE_API_BASE || 'https://api.stripe.com';
  async function shift(sub, months) {
    const key = process.env.STRIPE_API_KEY; if (!key) throw new Error('manca la chiave di Stripe sul server');
    const url = `${API}/v1/subscriptions/${encodeURIComponent(sub)}`, h = { authorization: `Bearer ${key}` }, t = () => AbortSignal.timeout(15000);
    const g = await fetch(url, { headers: h, signal: t() }), s = await g.json().catch(() => ({}));
    if (!g.ok) throw new Error(s.error?.message || `Stripe ${g.status}`);
    const end = Number(s.trial_end) > Date.now() / 1000 ? Number(s.trial_end) : Number(s.current_period_end || s.items?.data?.[0]?.current_period_end);
    if (!end || !['active', 'trialing'].includes(s.status)) throw new Error(`l'abbonamento su Stripe non è attivo (${s.status || '?'})`);
    const d = new Date(end * 1000), day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + months);
    d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
    const to = Math.floor(d / 1000);
    const w = await fetch(url, { method: 'POST', headers: { ...h, 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': `ref-${sub}-${to}` }, body: `trial_end=${to}&proration_behavior=none`, signal: t() }), j = await w.json().catch(() => ({}));
    if (!w.ok) throw new Error(j.error?.message || `Stripe ${w.status}`);
    return to;
  }
  const payOf = (u) => (['active', 'trialing', 'past_due'].includes(u.stripe?.status) && u.stripe.sub ? 'stripe' : getDb().kalos?.clients?.[u.email]?.status === 'attivo' ? 'kalos' : 'none');

  // ---- pannello
  const adminState = () => {
    const r = R(), name = (id) => user(id)?.name || 'Ex membro';
    const friends = (uid) => r.rows.filter((x) => x.by === uid).map((x) => ({ id: x.id, name: x.uid ? name(x.uid) : x.note || 'A mano', plan: PLAN[x.plan] || '', pts: x.pts, amount: x.amount || 0, at: x.at, due: x.due, state: x.status === 'no' ? 'no' : ready(x) ? 'ok' : 'wait' }));
    const reqs = r.reqs.map((q) => { const u = user(q.uid) || {}; return { ...q, title: `${monthsTxt(q.months)} gratis`, name: u.name, email: u.email, until: u.accessUntil || '', pay: payOf(u), left: balance(q.uid), friends: friends(q.uid) }; });
    const ids = [...new Set([...r.rows.map((x) => x.by), ...getDb().users.filter((u) => u.refBy).map((u) => u.refBy)])];
    return { on: r.on, auto: !!process.env.STRIPE_API_KEY, wait: r.wait, points: r.points, prizes: r.prizes, open: reqs.filter((q) => q.status === 'new'), past: reqs.filter((q) => q.status !== 'new').reverse().slice(0, 50),
      top: ids.map((id) => ({ id, name: name(id), email: user(id)?.email || '', code: user(id)?.refCode || '', points: balance(id), paid: r.rows.filter((x) => x.by === id && x.uid && x.status === 'ok').length, signed: getDb().users.filter((u) => u.refBy === id).length, friends: friends(id) })).sort((a, b) => b.paid - a.paid || b.signed - a.signed) };
  };
  admin.get('/referral', (req, res) => res.json(adminState()));
  admin.put('/referral', (req, res) => {
    const r = R(), b = req.body || {}, n = (v, min, max) => { const x = Math.round(Number(v)); return x >= min && x <= max ? x : null; };
    const pts = b.points && Object.fromEntries(['m', 's', 'y'].map((k) => [k, n(b.points[k], 0, 1000)])), pz = b.prizes && r.prizes.map((p) => n(b.prizes[p.id], 1, 10000));
    if ((pts && Object.values(pts).includes(null)) || (pz && pz.includes(null))) return res.status(400).json({ error: 'Scrivi numeri interi' });
    if (pts) r.points = pts;
    if (pz) r.prizes.forEach((p, i) => { p.pts = pz[i]; });
    if (typeof b.on === 'boolean') r.on = b.on;
    save(); res.json(adminState());
  });
  const busy = new Set();
  admin.post('/referral/:id/approve', async (req, res) => {
    const q = R().reqs.find((x) => x.id === req.params.id), u = q && user(q.uid);
    if (!q || !u || q.status !== 'new' || busy.has(q.id)) return res.status(409).json({ error: 'Richiesta già gestita' });
    busy.add(q.id);
    try {
      const pay = payOf(u); let how = '';
      if (pay === 'stripe' && !req.body?.manual) {
        try { const to = await shift(u.stripe.sub, q.months); grantUntil(u, dayOf(to), 'Invita e vinci'); q.next = new Date(to * 1000).toISOString().slice(0, 10); how = 'stripe'; }
        catch (e) { return res.status(502).json({ error: `Stripe non ha accettato: ${e.message}. Non ho cambiato niente.`, manual: true }); }
      } else { grant(u, q.months, 'Invita e vinci'); how = pay === 'none' ? 'app' : 'mano'; } // non si rinnova da solo (o rinnovo da spostare a mano): i mesi si sommano alla scadenza
      Object.assign(q, { status: 'ok', doneAt: today(), how }); save();
      const t = monthsTxt(q.months);
      pushTo(u, { title: `🎁 ${t} gratis, confermato!`, body: 'Alessio ha approvato il tuo premio. Daje!', tag: 'referral', url: '/#/invita' }, 'dm').catch(() => {});
      mail({ to: u.email, subject: `🎁 ${t} gratis: confermato!`, body: `Ciao ${first(u.name)},\n\nhai portato i tuoi amici ad allenarsi e ti sei preso ${t} gratis.\n${q.next ? `Il prossimo pagamento si sposta al ${q.next.split('-').reverse().join('/')}: fino ad allora non paghi niente.` : `Il tuo accesso ora arriva al ${String(u.accessUntil).split('-').reverse().join('/')}.`}\n\nGrazie, daje!\nAlessio` }).catch(() => {});
      res.json(adminState());
    } finally { busy.delete(q.id); }
  });
  admin.post('/referral/:id/reject', (req, res) => {
    const q = R().reqs.find((x) => x.id === req.params.id);
    if (!q || q.status !== 'new' || busy.has(q.id)) return res.status(409).json({ error: 'Richiesta già gestita' });
    Object.assign(q, { status: 'no', doneAt: today() }); save(); res.json(adminState()); // i punti tornano suoi
  });
  // punti a mano (es. l'amico ha pagato fuori da Stripe) o da togliere (numero negativo)
  admin.post('/referral/points', (req, res) => {
    const u = getDb().users.find((x) => x.email === String(req.body?.email || '').trim().toLowerCase()), n = Math.round(Number(req.body?.pts));
    if (!u) return res.status(404).json({ error: 'Nessun membro con questa email' });
    if (!n || Math.abs(n) > 1000) return res.status(400).json({ error: 'Scrivi quanti punti (es. 10 o -10)' });
    R().rows.push({ id: newId(), by: u.id, pts: n, at: today(), due: today(), status: 'ok', note: String(req.body?.note || '').trim().slice(0, 60) || 'Punti extra' });
    save(); res.json(adminState());
  });

  // punti diventati validi: una notifica sola, e mai se oggi ha già ricevuto un altro contatto automatico
  async function tick() {
    const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', hour12: false }).format(new Date()));
    if (!R().on || h < 10 || h > 20) return;
    for (const x of R().rows) {
      if (!x.uid || x.told || !ready(x)) continue;
      const u = user(x.by); if (!u || contactedToday(u)) continue;
      x.told = today(); save();
      if (await pushTo(u, { title: `+${x.pts} punti 🎁`, body: `${first(user(x.uid)?.name)} si è abbonato grazie a te. Ora hai ${balance(u.id)} punti.`, tag: 'referral', url: '/#/invita' }, 'dm')) { markContact(u); save(); }
    }
  }
  setInterval(() => tick().catch((e) => console.error('referral', e.message)), 20 * 60e3).unref();
  return { attach, paid, undo, forget, isOn: () => R().on, tick };
};
