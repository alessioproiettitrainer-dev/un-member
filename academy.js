// UN-ACADEMY (academy.un-member.com): formazione per trainer. Stesso server, stessi account dell'app.
// Accesso per un anno (u.academy.until, lo dà l'admin dal pannello o una pre-attivazione per email),
// corsi → moduli → lezioni (video YouTube/Vimeo/Drive o mp4 caricato), community con post e commenti, live.
const path = require('path');

const CATS = ['Annunci', 'Domande tecniche', 'Carica il tuo video', 'Programmazione', 'Classi', 'Casi clienti'];
const clip = (s, n) => String(s ?? '').trim().slice(0, n);

module.exports = function academy(app, admin, { getDb, save, newId, currentUser, isCoach, isOwner, today, hashPassword, startSession }) {
  const A = () => {
    const db = getDb();
    const a = (db.academy ||= {});
    a.courses ||= []; a.lives ||= []; a.posts ||= []; a.pending ||= {};
    a.plans ||= { academy: { price: '300', period: "all'anno", url: '' }, mentor: { price: '', period: 'al mese, minimo 3 mesi', url: '' } };
    return a;
  };
  const addYear = (from, months = 12) => { const d = new Date(from + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + months); return d.toISOString().slice(0, 10); };
  // finché l'Academy non è aperta (Pannello → UN-ACADEMY) la vedono solo Alessio (account coach o email personale)
  const staff = (u) => !!u && (isCoach(u) || isOwner(u));
  const isOpen = () => !!A().open;
  const hasAcademy = (u) => !!u && (staff(u) || (isOpen() && !!u.academy?.until && u.academy.until >= today()));
  const who = (id) => { const u = getDb().users.find((x) => x.id === id); return u ? { id: u.id, name: staff(u) ? 'Alessio · UN-COACH' : u.name, coach: staff(u) } : { id, name: 'Ex membro' }; };
  const meOf = (u) => u && { id: u.id, name: u.name, email: u.email, coach: staff(u), access: hasAcademy(u), until: u.academy?.until || '', plan: u.academy?.plan || '' };
  // pre-attivazione: chi ha pagato ma non ha ancora l'account la riceve quando entra o si registra con quella email
  const applyPending = (u) => {
    const a = A(), p = a.pending[u.email];
    if (!p) return false;
    u.academy = { ...(u.academy || {}), until: p.until, plan: p.plan, since: today() };
    delete a.pending[u.email]; save();
    return true;
  };
  const user = (req) => { const u = currentUser(req); if (u) applyPending(u); return u; };
  function need(req, res, next) {
    req.u = user(req);
    if (!req.u) return res.status(401).json({ error: 'Accedi per continuare' });
    if (!hasAcademy(req.u)) return res.status(402).json({ error: 'Il tuo accesso a UN-ACADEMY non è attivo' });
    next();
  }
  // corso per il membro: senza accesso solo titoli (niente video né testi)
  const courseOut = (c, u, full) => ({
    id: c.id, title: c.title, area: c.area, desc: c.desc, color: c.color, icon: c.icon, order: c.order,
    lessons: c.modules.reduce((n, m) => n + m.lessons.length, 0),
    done: c.modules.reduce((n, m) => n + m.lessons.filter((l) => u?.academy?.done?.[l.id]).length, 0),
    modules: c.modules.map((m) => ({ id: m.id, title: m.title, lessons: m.lessons.map((l) => ({ id: l.id, title: l.title, min: l.min || '', done: !!u?.academy?.done?.[l.id], ...(full ? { video: l.video || '', text: l.text || '' } : {}) })) })),
  });
  const pub = (c) => c.published && !c.deleted;
  const norm = (c) => ({ ...c, modules: (c.modules || []).map((m) => ({ ...m, lessons: m.lessons || [] })) });

  // ---- pagina -------------------------------------------------------------------
  const page = (req, res) => res.sendFile(path.join(__dirname, 'public', 'academy.html'));
  app.get('/academy', page);

  // ---- accesso ------------------------------------------------------------------
  app.get('/api/academy/me', (req, res) => { const a = A(), u = user(req); res.json({ me: meOf(u), plans: a.plans, cats: CATS, open: isOpen() }); });
  // registrazione solo per chi è pre-attivato (ha pagato): niente prova dell'app, niente email automatiche dell'app
  app.post('/api/academy/register', (req, res) => {
    const db = getDb(), a = A(), b = req.body || {}, em = clip(b.email, 120).toLowerCase();
    if (!clip(b.name, 60) || !/^\S+@\S+\.\S+$/.test(em)) return res.status(400).json({ error: 'Inserisci nome ed email validi' });
    if (String(b.password || '').length < 6) return res.status(400).json({ error: 'La password deve avere almeno 6 caratteri' });
    if (db.users.some((u) => u.email === em)) return res.status(409).json({ error: 'Hai già un account con questa email (anche quello dell\'app UN-MEMBER vale): accedi con la tua password' });
    if (!isOpen()) return res.status(403).json({ error: 'UN-ACADEMY apre a breve: ti scrivo io quando è pronta.' });
    if (!a.pending[em]) return res.status(403).json({ error: 'Questa email non risulta iscritta a UN-ACADEMY. Usa la stessa email con cui hai pagato, oppure scrivimi.' });
    const u = { id: newId(), name: clip(b.name, 60), email: em, password: hashPassword(String(b.password)), academyOnly: true, academyJoined: today(), history: [], weights: [], food: [], photos: [], challengeLogs: {}, accessUntil: '', accessLog: [], profile: {}, activeProgramId: '' };
    db.users.push(u); applyPending(u); startSession(res, u.id); save();
    res.json({ me: meOf(u) });
  });

  // ---- corsi --------------------------------------------------------------------
  app.get('/api/academy/courses', (req, res) => {
    const u = user(req), list = A().courses.filter(pub).map(norm).sort((x, y) => (x.order || 0) - (y.order || 0));
    res.json(list.map((c) => courseOut(c, u, false)));
  });
  app.get('/api/academy/courses/:id', need, (req, res) => {
    const c = A().courses.find((x) => x.id === req.params.id && pub(x));
    if (!c) return res.status(404).json({ error: 'Corso non trovato' });
    res.json(courseOut(norm(c), req.u, true));
  });
  app.post('/api/academy/lessons/:id/done', need, (req, res) => {
    const d = ((req.u.academy ||= {}).done ||= {});
    if (d[req.params.id]) delete d[req.params.id]; else d[req.params.id] = today();
    save(); res.json({ done: !!d[req.params.id] });
  });

  // ---- live ---------------------------------------------------------------------
  app.get('/api/academy/lives', need, (req, res) => {
    const t = new Date(Date.now() - 3 * 3600e3).toISOString(); // una live resta "in corso" per 3 ore
    res.json(A().lives.filter((l) => l.at && l.at >= t).sort((x, y) => x.at.localeCompare(y.at)));
  });

  // ---- community ----------------------------------------------------------------
  const postOut = (p, u) => ({ id: p.id, cat: p.cat, title: p.title, text: p.text, link: p.link || '', at: p.at, pinned: !!p.pinned, author: who(p.userId), mine: p.userId === u.id,
    likes: (p.likes || []).length, liked: (p.likes || []).includes(u.id),
    comments: (p.comments || []).map((c) => ({ id: c.id, text: c.text, at: c.at, author: who(c.userId), mine: c.userId === u.id })) });
  app.get('/api/academy/posts', need, (req, res) => {
    const cat = clip(req.query.cat, 40);
    const list = A().posts.filter((p) => !cat || p.cat === cat).sort((x, y) => (y.pinned ? 1 : 0) - (x.pinned ? 1 : 0) || y.at.localeCompare(x.at)).slice(0, 100);
    res.json(list.map((p) => postOut(p, req.u)));
  });
  app.post('/api/academy/posts', need, (req, res) => {
    const b = req.body || {}, cat = CATS.includes(b.cat) ? b.cat : 'Domande tecniche';
    if (cat === 'Annunci' && !staff(req.u)) return res.status(403).json({ error: 'Gli annunci li scrive solo il coach' });
    const text = clip(b.text, 5000);
    if (!text) return res.status(400).json({ error: 'Scrivi qualcosa' });
    const p = { id: newId(), userId: req.u.id, cat, title: clip(b.title, 140), text, link: /^https?:\/\//.test(b.link || '') ? clip(b.link, 300) : '', at: new Date().toISOString(), likes: [], comments: [] };
    A().posts.push(p); save(); res.json(postOut(p, req.u));
  });
  const findPost = (req, res) => { const p = A().posts.find((x) => x.id === req.params.id); if (!p) res.status(404).json({ error: 'Post non trovato' }); return p; };
  app.post('/api/academy/posts/:id/like', need, (req, res) => {
    const p = findPost(req, res); if (!p) return;
    p.likes = (p.likes || []).includes(req.u.id) ? p.likes.filter((x) => x !== req.u.id) : [...(p.likes || []), req.u.id];
    save(); res.json(postOut(p, req.u));
  });
  app.post('/api/academy/posts/:id/comments', need, (req, res) => {
    const p = findPost(req, res); if (!p) return;
    const text = clip(req.body?.text, 2000); if (!text) return res.status(400).json({ error: 'Scrivi qualcosa' });
    (p.comments ||= []).push({ id: newId(), userId: req.u.id, text, at: new Date().toISOString() });
    save(); res.json(postOut(p, req.u));
  });
  app.delete('/api/academy/posts/:id', need, (req, res) => {
    const p = findPost(req, res); if (!p) return;
    if (p.userId !== req.u.id && !staff(req.u)) return res.status(403).json({ error: 'Non puoi cancellarlo' });
    A().posts = A().posts.filter((x) => x !== p); save(); res.json({ ok: true });
  });
  app.post('/api/academy/posts/:id/pin', need, (req, res) => {
    if (!staff(req.u)) return res.status(403).end();
    const p = findPost(req, res); if (!p) return;
    p.pinned = !p.pinned; save(); res.json(postOut(p, req.u));
  });

  // ---- pannello -----------------------------------------------------------------
  admin.get('/academy', (req, res) => {
    const db = getDb(), a = A();
    const members = db.users.filter((u) => u.academy?.until).map((u) => ({ id: u.id, name: u.name, email: u.email, until: u.academy.until, plan: u.academy.plan || 'academy', active: hasAcademy(u), done: Object.keys(u.academy.done || {}).length, onlyAcademy: !!u.academyOnly }));
    res.json({ open: !!a.open, courses: a.courses.map(norm), lives: a.lives, plans: a.plans, pending: Object.entries(a.pending).map(([email, p]) => ({ email, ...p })), members, posts: a.posts.length });
  });
  admin.put('/academy', (req, res) => {
    const a = A(), b = req.body || {};
    if (Array.isArray(b.courses)) a.courses = b.courses.map((c) => ({ ...c, id: c.id || newId(), modules: (c.modules || []).map((m) => ({ ...m, id: m.id || newId(), lessons: (m.lessons || []).map((l) => ({ ...l, id: l.id || newId() })) })) }));
    if (Array.isArray(b.lives)) a.lives = b.lives.map((l) => ({ ...l, id: l.id || newId() }));
    if (b.plans && typeof b.plans === 'object') a.plans = b.plans;
    if (typeof b.open === 'boolean') a.open = b.open;
    save(); res.json({ ok: true, courses: a.courses, lives: a.lives });
  });
  // accesso: per email. Se l'account c'è si attiva subito, altrimenti resta in attesa finché non si registra
  admin.post('/academy/access', (req, res) => {
    const db = getDb(), a = A(), em = clip(req.body?.email, 120).toLowerCase(), months = Math.max(1, Math.min(36, Number(req.body?.months) || 12)), plan = req.body?.plan === 'mentor' ? 'mentor' : 'academy';
    if (!/^\S+@\S+\.\S+$/.test(em)) return res.status(400).json({ error: 'Email non valida' });
    const u = db.users.find((x) => x.email === em);
    const from = u && hasAcademy(u) && u.academy.until > today() ? u.academy.until : today();
    const until = addYear(from, months);
    if (u) { u.academy = { ...(u.academy || {}), until, plan, since: u.academy?.since || today() }; save(); return res.json({ ok: true, now: true, name: u.name, until }); }
    a.pending[em] = { until, plan, at: today() }; save();
    res.json({ ok: true, now: false, until });
  });
  admin.delete('/academy/access/:email', (req, res) => {
    const db = getDb(), a = A(), em = String(req.params.email).toLowerCase();
    delete a.pending[em];
    const u = db.users.find((x) => x.email === em); if (u?.academy) u.academy.until = '';
    save(); res.json({ ok: true });
  });

  return { hasAcademy };
};
