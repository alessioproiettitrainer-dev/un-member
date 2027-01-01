// PROGRAMMI SINGOLI (app.un-member.com/programmi): programmi comprati una volta, come un corso. Separati dall'app UN-MEMBER.
// Si paga con un Payment Link di Stripe; il webhook (firma con STRIPE_WEBHOOK_SECRET) dà l'accesso all'email che ha pagato.
// Chi non ha l'account lo crea solo con quella email (u.shopOnly: niente prova, niente email automatiche dell'app).
// Contenuto: le sedute vere di REBUILD (stessi dati dell'app, rebuild.js) scritte settimana per settimana, con tutorial e
// spiegazioni, senza demo in loop né player. I risultati restano salvati nell'area personale.
const path = require('path');
const crypto = require('crypto');

const clip = (s, n) => String(s ?? '').trim().slice(0, n);
const NOTICE = 'Avrai accesso al programma online finché i siti di Alessio Proietti · The Unconventional Coach resteranno attivi. Se un giorno dovessero chiudere, ti manderemo via email il programma completo in PDF.';
const CONSENT = 'Voglio accedere subito al programma e so che, una volta attivato l\'accesso, non potrò chiedere il rimborso.';
const DEFAULTS = [
  { id: 'rebuild-f1', title: 'REBUILD · Fase 1', sub: '12 settimane · 36 sedute · 1 o 2 kettlebell + corpo libero', phase: 'f1', order: 1,
    desc: 'Il ritorno alla forza con kettlebell e corpo libero: 3 sedute a settimana per 12 settimane (Blocco 1 e Blocco 2).\nOgni seduta è scritta per intero, con il video di spiegazione del workout, il riscaldamento guidato e i tutorial degli esercizi.\nSegni i tuoi risultati seduta per seduta e li ritrovi sempre qui.' },
  { id: 'rebuild-f2', title: 'REBUILD · Fase 2', sub: '12 settimane · 36 sedute · complex con kettlebell', phase: 'f2', order: 2,
    desc: 'Il seguito di REBUILD Fase 1: complex di 20 minuti con sequenze che si allungano ogni 2 settimane (base, intermedia, avanzata), complementari e finisher.\nOgni seduta è scritta per intero, con le spiegazioni e i tutorial.' },
  // pacchetto: nessun contenuto suo, chi lo compra riceve i programmi in includes
  { id: 'rebuild-full', title: 'REBUILD completo', sub: 'Fase 1 + Fase 2 · 24 settimane · 72 sedute', includes: ['rebuild-f1', 'rebuild-f2'], order: 3,
    desc: 'Tutto REBUILD in un colpo solo: prima ricostruisci la forza con la Fase 1, poi passi ai complex di 20 minuti della Fase 2.\nRicevi subito le due fasi, ognuna con le sue 36 sedute scritte per intero, le spiegazioni e i tutorial.' },
];

module.exports = function shop(app, admin, { getDb, save, newId, currentUser, isCoach, isOwner, today, hashPassword, startSession, rebuild, mail, stripeSub, appUrl }) {
  const S = () => {
    const db = getDb(), s = (db.shop ||= {});
    s.products ||= []; s.pending ||= {}; s.intents ||= {}; s.orders ||= []; s.notify ||= {};
    for (const d of DEFAULTS) if (!s.products.some((p) => p.id === d.id)) s.products.push({ ...d, price: '', link: '', status: 'draft' });
    return s;
  };
  const staff = (u) => !!u && (isCoach(u) || isOwner(u));
  const prodOf = (id) => S().products.find((p) => p.id === id);
  const visible = (p, u) => p && (p.status === 'published' || p.status === 'soon' || staff(u)); // soon = si vede ma non si compra
  const partsOf = (pid) => prodOf(pid)?.includes || [pid]; // pacchetto → i programmi che contiene
  const owns = (u, pid) => !!u && (staff(u) || partsOf(pid).every((x) => !!u.shop?.owned?.[x]));
  // chi ha pagato prima di avere l'account riceve il programma quando entra o si registra con quella email
  const applyPending = (u) => {
    const s = S(), list = s.pending[u.email];
    if (!list?.length) return;
    u.shop ||= {}; u.shop.owned ||= {};
    for (const x of list) u.shop.owned[x.pid] ||= { at: x.at, src: x.src, order: x.order || '' };
    delete s.pending[u.email]; save();
  };
  const user = (req) => { const u = currentUser(req); if (u) applyPending(u); return u; };
  const pubProd = (p, u) => ({ id: p.id, title: p.title, sub: p.sub || '', desc: p.desc || '', price: p.price || '', was: p.was || '', cover: p.cover || '', video: p.video || '',
    buyable: p.status === 'published' && !!p.link, draft: p.status === 'draft' || !p.status, soon: p.status === 'soon', owned: owns(u, p.id),
    ...(p.includes ? { bundle: p.includes.map((x) => prodOf(x)).filter(Boolean).map((x) => ({ id: x.id, title: x.title, price: x.price || '' })), ownsPart: !!u && p.includes.some((x) => !!u.shop?.owned?.[x]) } : {}) });
  const meOf = (u) => u && { id: u.id, name: u.name, email: u.email, coach: staff(u), since: u.shop?.since || '' };

  // ---- accesso all'acquisto: email al cliente e avviso ad Alessio ----------------------------------------------------
  async function grant(email, pid, src, order = '') {
    const db = getDb(), s = S(), p = prodOf(pid), em = clip(email, 120).toLowerCase();
    if (!p || !/^\S+@\S+\.\S+$/.test(em)) return false;
    s.orders.push({ id: newId(), at: new Date().toISOString(), email: em, pid, src, order });
    const u = db.users.find((x) => x.email === em);
    for (const x of partsOf(pid)) {
      if (u) { u.shop ||= {}; u.shop.owned ||= {}; u.shop.owned[x] ||= { at: today(), src, order }; }
      else (s.pending[em] ||= []).some((y) => y.pid === x) || s.pending[em].push({ pid: x, at: today(), src, order });
    }
    save();
    const link = `${appUrl}/programmi#/entra?email=${encodeURIComponent(em)}`;
    const txt = `Ciao!\n\nGrazie per aver scelto ${p.title} 💪\nIl programma è già attivo: entra da qui ${u ? 'con la tua email e la tua password' : 'e crea la tua password (usa questa stessa email)'}:\n${link}\n\nDentro trovi tutte le sedute settimana per settimana, i video di spiegazione e i tutorial. Segna i tuoi risultati dopo ogni seduta: restano salvati nella tua area.\n\n${NOTICE}\n\nDaje!\nAlessio`;
    mail({ to: em, subject: `✅ ${p.title}: il tuo programma è attivo`, body: txt }).catch(() => {});
    mail({ to: process.env.GMAIL_USER, subject: `🛒 Venduto ${p.title}`, body: `${em} ha comprato ${p.title} (${src}).` }).catch(() => {});
    return true;
  }

  // ---- webhook di Stripe (va registrato PRIMA di express.json: la firma si calcola sul corpo grezzo) ------------------
  const webhook = async (req, res) => {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) return res.status(503).end();
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    const h = Object.fromEntries(String(req.get('stripe-signature') || '').split(',').map((x) => x.split('=')).map(([k, ...v]) => [k, v.join('=')]));
    const sigs = String(req.get('stripe-signature') || '').split(',').filter((x) => x.startsWith('v1=')).map((x) => x.slice(3));
    const exp = crypto.createHmac('sha256', secret).update(`${h.t}.${raw}`).digest('hex');
    const ok = sigs.some((v) => v.length === exp.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(exp)));
    if (!ok || Math.abs(Date.now() / 1000 - Number(h.t)) > 600) return res.status(400).end();
    let ev; try { ev = JSON.parse(raw); } catch { return res.status(400).end(); }
    if (stripeSub && stripeSub(ev)) return res.json({ received: true }); // abbonamenti all'app (server.js)
    if (ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') {
      const o = ev.data?.object || {}, s = S();
      if (o.mode !== 'subscription' && o.payment_status === 'paid' && !s.orders.some((x) => x.order === o.id)) {
        const intent = s.intents[o.client_reference_id];
        const p = (intent && prodOf(intent.pid)) || s.products.find((x) => x.linkId && x.linkId === o.payment_link) || s.products.find((x) => x.link && o.payment_link && x.link.includes(o.payment_link));
        const email = o.customer_details?.email || o.customer_email;
        if (p && email) { if (intent) intent.paid = o.id; await grant(email, p.id, 'stripe', o.id); }
        else mail({ to: process.env.GMAIL_USER, subject: '⚠️ Pagamento Stripe senza programma collegato', body: `Pagamento ${o.id} di ${email || '?'}: non trovo il programma (payment link ${o.payment_link || '-'}). Attivalo a mano dal pannello → Programmi singoli.` }).catch(() => {});
      }
    }
    res.json({ received: true });
  };

  // ---- pagina ------------------------------------------------------------------------------------------------------
  const page = (req, res) => res.sendFile(path.join(__dirname, 'public', 'programmi.html'));
  app.get('/programmi', page);

  // ---- utente e catalogo ----------------------------------------------------------------------------------------------
  app.get('/api/shop/me', (req, res) => {
    const u = user(req), list = S().products.filter((p) => visible(p, u)).sort((a, b) => (a.order || 0) - (b.order || 0));
    res.json({ me: meOf(u), products: list.map((p) => pubProd(p, u)), notice: NOTICE, consent: CONSENT });
  });
  // "Avvisami quando esce" per i programmi in Coming soon: solo l'email, una volta per programma
  app.post('/api/shop/notify/:id', (req, res) => {
    const s = S(), p = prodOf(req.params.id), em = clip(req.body?.email, 120).toLowerCase();
    if (!p || p.status !== 'soon') return res.status(404).json({ error: 'Programma non trovato' });
    if (!/^\S+@\S+\.\S+$/.test(em)) return res.status(400).json({ error: 'Scrivi un\'email valida' });
    const l = (s.notify[p.id] ||= []);
    if (l.length >= 5000) return res.status(429).json({ error: 'Riprova più tardi' });
    if (!l.some((x) => x.email === em)) { l.push({ email: em, at: new Date().toISOString() }); save(); }
    res.json({ ok: true });
  });
  app.post('/api/shop/register', (req, res) => {
    const db = getDb(), s = S(), b = req.body || {}, em = clip(b.email, 120).toLowerCase();
    if (!clip(b.name, 60) || !/^\S+@\S+\.\S+$/.test(em)) return res.status(400).json({ error: 'Inserisci nome ed email validi' });
    if (String(b.password || '').length < 6) return res.status(400).json({ error: 'La password deve avere almeno 6 caratteri' });
    if (db.users.some((u) => u.email === em)) return res.status(409).json({ error: 'Hai già un account con questa email (vale anche quello dell\'app UN-MEMBER): accedi con la tua password.' });
    if (!s.pending[em]?.length) return res.status(403).json({ error: 'Con questa email non risulta nessun acquisto. Usa la stessa email con cui hai pagato, oppure scrivimi.' });
    const u = { id: newId(), name: clip(b.name, 60), email: em, password: hashPassword(String(b.password)), shopOnly: true, shop: { since: today(), owned: {} }, history: [], weights: [], food: [], photos: [], challengeLogs: {}, accessUntil: '', accessLog: [], profile: {} };
    db.users.push(u); applyPending(u); startSession(res, u.id); save();
    res.json({ me: meOf(u) });
  });
  // prima di andare su Stripe: consenso obbligatorio, salvato con data e ora (prova in caso di contestazione)
  app.post('/api/shop/buy/:id', (req, res) => {
    const u = user(req), p = prodOf(req.params.id), b = req.body || {};
    if (!p || p.status !== 'published' || !p.link) return res.status(404).json({ error: 'Programma non disponibile' });
    if (b.accept !== true) return res.status(400).json({ error: 'Per comprare devi spuntare la casella.' });
    const s = S(), id = crypto.randomBytes(12).toString('hex');
    s.intents[id] = { pid: p.id, at: new Date().toISOString(), consent: CONSENT, notice: NOTICE, userId: u?.id || '', ip: String(req.ip || '').slice(0, 60), ua: clip(req.get('user-agent'), 200) };
    // tiene gli ultimi 2000 tentativi
    const keys = Object.keys(s.intents); if (keys.length > 2000) for (const k of keys.slice(0, keys.length - 2000)) delete s.intents[k];
    save();
    const url = new URL(p.link); url.searchParams.set('client_reference_id', id); if (u?.email) url.searchParams.set('prefilled_email', u.email);
    res.json({ url: url.toString() });
  });

  // ---- contenuto del programma (solo per chi l'ha comprato) ----------------------------------------------------------
  const RBX = rebuild._test;
  const lite = (s) => ({ key: s.key, n: s.nAll, wk: s.wk, week: s.pw, bw: s.bw, slot: s.slot, block: s.block, blockTitle: s.blockTitle, title: s.title, sub: s.sub, estMin: s.estMin, mode: s.mode,
    wkVideo: s.wkVideo && { url: s.wkVideo.url, subs: s.wkVideo.subs || '' },
    sections: s.sections.map((x) => ({ ...x, live: undefined, video: x.video && { url: x.video.url, subs: x.video.subs || '' },
      items: (x.items || []).map(it => itemLite(it)), after: x.after && itemLite(x.after),
      options: x.options?.map((o) => ({ k: o.k, name: o.name, items: o.items.map(itemLite) })) })) });
  const itemLite = (it) => ({ ex: it.ex, name: it.name, how: it.how, reps: it.reps, alt: it.alt, perLeg: it.perLeg, perSide: it.perSide, secs: it.secs, sides: it.sides, load: it.load,
    variant: it.variant, variants: it.variants?.filter((v) => v.ok).map((v) => v.name), tut: it.tut && { url: it.tut.url, subs: it.tut.subs || '' } });
  const eqOf = (u, pid) => RBX.cleanEq(u.shop?.eq?.[pid] || u.rebuild?.cycles?.at(-1)?.eq || { kb: 2, mode: 'double', weights: [{ kg: 16, qty: 2 }], bar: true, parallels: true });
  app.get('/api/shop/p/:id', (req, res) => {
    const u = user(req), p = prodOf(req.params.id);
    if (!visible(p, u)) return res.status(404).json({ error: 'Programma non trovato' });
    const out = pubProd(p, u);
    if (!owns(u, p.id) || p.includes) return res.json(out); // il pacchetto non ha sedute sue: si aprono le singole fasi
    const r = RBX.R(), eq = eqOf(u, p.id), cy = { eq, prefs: u.shop?.prefs?.[p.id] || {} };
    const V = (k) => (r.videos[k]?.url ? { url: r.videos[k].url, subs: r.videos[k].subs || '' } : null);
    const ph = r.phases.find((x) => x.id === p.phase);
    const keys = RBX.sequence().filter((x) => x.phase === p.phase);
    const sessions = keys.map((k) => RBX.resolve(cy, k.key)).filter(Boolean).map(lite);
    res.json({ ...out, eq, phaseTitle: ph?.title || '', videos: { intro: V('intro'), test: V('test'), phase: V(`phase:${p.phase}`), warm: V('warm:live'), cool: V('cool:live') },
      blocks: (ph?.blocks || []).filter((b) => !b.empty && b.status === 'published').map((b) => ({ id: b.id, title: b.title, weeks: b.weeks, desc: b.desc || '', video: V(`block:${b.id}`) })),
      sessions, results: u.shop?.results?.[p.id] || {}, notice: NOTICE });
  });
  app.put('/api/shop/p/:id/eq', (req, res) => {
    const u = user(req), p = prodOf(req.params.id);
    if (!u || !owns(u, req.params.id) || !p) return res.status(403).json({ error: 'Non hai questo programma' });
    ((u.shop ||= {}).eq ||= {})[p.id] = RBX.cleanEq(req.body || {}); save(); res.json({ ok: true });
  });
  app.put('/api/shop/p/:id/res/:key', (req, res) => {
    const u = user(req), p = prodOf(req.params.id), k = clip(req.params.key, 40), b = req.body || {};
    if (!u || !p || !owns(u, p.id)) return res.status(403).json({ error: 'Non hai questo programma' });
    if (!/^[\w:-]+$/.test(k)) return res.status(400).json({ error: 'Seduta non valida' });
    const R = (((u.shop ||= {}).results ||= {})[p.id] ||= {});
    const cur = R[k] || {};
    R[k] = { done: b.done === undefined ? !!cur.done : !!b.done, text: b.text === undefined ? cur.text || '' : clip(b.text, 2000), kg: b.kg === undefined ? cur.kg || '' : clip(b.kg, 40), at: new Date().toISOString() };
    if (!R[k].done && !R[k].text && !R[k].kg) delete R[k];
    save(); res.json({ ok: true, res: R[k] || null });
  });

  // ---- pannello ------------------------------------------------------------------------------------------------------
  admin.get('/shop', (req, res) => {
    const db = getDb(), s = S();
    const buyers = db.users.filter((u) => u.shop?.owned && Object.keys(u.shop.owned).length).map((u) => ({ id: u.id, name: u.name, email: u.email, owned: u.shop.owned, shopOnly: !!u.shopOnly,
      done: Object.fromEntries(Object.entries(u.shop.results || {}).map(([pid, r]) => [pid, Object.values(r).filter((x) => x.done).length])) }));
    res.json({ products: s.products, notify: s.notify, pending: s.pending, orders: s.orders.slice(-200).reverse(), buyers, webhook: !!process.env.STRIPE_WEBHOOK_SECRET, webhookUrl: `${appUrl}/api/shop/stripe`, notice: NOTICE, consent: CONSENT });
  });
  admin.put('/shop/products/:id', (req, res) => {
    const p = prodOf(req.params.id), b = req.body || {};
    if (!p) return res.status(404).json({ error: 'Programma non trovato' });
    for (const k of ['title', 'sub', 'price', 'was', 'cover', 'video']) if (b[k] !== undefined) p[k] = clip(b[k], k === 'title' ? 80 : 300);
    if (b.desc !== undefined) p.desc = clip(b.desc, 4000);
    if (b.link !== undefined) { const l = clip(b.link, 300); if (l && !/^https:\/\/(buy\.stripe\.com|checkout\.stripe\.com)\//.test(l)) return res.status(400).json({ error: 'Il link deve essere un Payment Link di Stripe (https://buy.stripe.com/…)' }); p.link = l; }
    if (b.linkId !== undefined) p.linkId = clip(b.linkId, 80);
    if (b.status !== undefined) p.status = ['published', 'soon'].includes(b.status) ? b.status : 'draft';
    save(); res.json(p);
  });
  admin.post('/shop/grant', async (req, res) => {
    const b = req.body || {};
    if (!prodOf(b.pid)) return res.status(404).json({ error: 'Programma non trovato' });
    if (!(await grant(b.email, b.pid, 'manuale'))) return res.status(400).json({ error: 'Email non valida' });
    res.json({ ok: true });
  });
  admin.post('/shop/revoke', (req, res) => {
    const db = getDb(), s = S(), b = req.body || {}, em = clip(b.email, 120).toLowerCase();
    const u = db.users.find((x) => x.email === em);
    const parts = partsOf(b.pid);
    for (const x of parts) if (u?.shop?.owned?.[x]) delete u.shop.owned[x];
    if (s.pending[em]) { s.pending[em] = s.pending[em].filter((x) => !parts.includes(x.pid)); if (!s.pending[em].length) delete s.pending[em]; }
    save(); res.json({ ok: true });
  });

  return { webhook, grant };
};
