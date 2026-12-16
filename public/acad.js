// UN-ACADEMY: pagina dei membri (community, corsi, live, attestato, piani). Dati da /api/academy/*
import { embedUrl } from '/engine.js';

const $ = document.getElementById('acad');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { me: null, plans: {}, cats: [], courses: null, course: null, posts: null, cat: '', lives: null, open: {}, authMode: 'login' };
async function api(method, url, body) {
  const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Errore'), { status: r.status });
  return j;
}
function toast(msg, err) { const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg; document.body.append(t); setTimeout(() => t.remove(), 2600); }
const ini = (n) => String(n || '?').split(/\s+/).map((x) => x[0]).join('').slice(0, 2);
const ago = (iso) => { const m = Math.round((Date.now() - Date.parse(iso)) / 6e4); return m < 1 ? 'ora' : m < 60 ? `${m} min fa` : m < 1440 ? `${Math.round(m / 60)} h fa` : new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }); };
const fmtDate = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

// copertine disegnate per area (niente immagini da caricare)
const IC = {
  kb: '<path d="M30 38 Q30 8 50 8 Q70 8 70 38" fill="none" stroke="#fff" stroke-width="9"/><circle cx="50" cy="62" r="30" fill="#fff"/>',
  club: '<path d="M46 6h8l3 10-2 22c10 10 14 24 13 40-1 12-8 18-18 18s-17-6-18-18c-1-16 3-30 13-40L43 16z" fill="#fff"/>',
  rope: '<path d="M4 50 C18 20 30 20 42 50 S66 80 78 50 S92 30 96 40" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/><path d="M4 62 C18 32 30 32 42 62 S66 92 78 62" fill="none" stroke="#fff8" stroke-width="5" stroke-linecap="round"/>',
  bag: '<path d="M12 40 Q50 110 88 40 Q74 66 50 66 Q26 66 12 40z" fill="#fff"/><rect x="18" y="30" width="10" height="16" rx="4" fill="#fff"/><rect x="72" y="30" width="10" height="16" rx="4" fill="#fff"/>',
  trx: '<path d="M50 4 L32 60 M50 4 L68 60" stroke="#fff" stroke-width="5"/><circle cx="30" cy="74" r="14" fill="none" stroke="#fff" stroke-width="7"/><circle cx="70" cy="74" r="14" fill="none" stroke="#fff" stroke-width="7"/>',
  bw: '<rect x="6" y="10" width="88" height="7" rx="3" fill="#fff"/><circle cx="50" cy="36" r="9" fill="#fff"/><path d="M38 17 L44 50 L46 92 M62 17 L56 50 L54 92 M44 50 H56" stroke="#fff" stroke-width="8" stroke-linecap="round" fill="none"/>',
  warm: '<circle cx="50" cy="50" r="40" fill="none" stroke="#fff" stroke-width="7" stroke-dasharray="190 60"/><path d="M50 22 V50 L68 62" stroke="#fff" stroke-width="7" stroke-linecap="round" fill="none"/>',
  prot: '<rect x="10" y="52" width="14" height="38" rx="3" fill="#fff"/><rect x="32" y="34" width="14" height="56" rx="3" fill="#fff"/><rect x="54" y="18" width="14" height="72" rx="3" fill="#fff"/><rect x="76" y="40" width="14" height="50" rx="3" fill="#fff8"/>',
  prog: '<rect x="12" y="10" width="76" height="82" rx="8" fill="#fff"/><path d="M26 32h48M26 50h48M26 68h30" stroke="#0005" stroke-width="7" stroke-linecap="round"/>',
  phil: '<path d="M50 8 L90 30 V70 L50 92 L10 70 V30z" fill="none" stroke="#fff" stroke-width="7"/><text x="50" y="62" text-anchor="middle" font-family="Montserrat,sans-serif" font-weight="900" font-size="30" fill="#fff">UN</text>',
};
const cover = (c) => { const [a, b] = String(c.color || '#ff7a00,#26262d').split(','); return `<div class="cover" style="background:linear-gradient(140deg,${esc(a)},${esc(b || '#111')})"><svg viewBox="0 0 100 100">${IC[c.icon] || IC.phil}</svg><span class="tag">${c.lessons} lezioni</span></div>`; };
const pct = (c) => (c.lessons ? Math.round((c.done / c.lessons) * 100) : 0);
const video = (url) => {
  if (!url) return '<div class="vid empty">Video in arrivo</div>';
  if (/\.mp4(\?|$)/i.test(url)) return `<div class="vid"><video src="${esc(url)}" controls playsinline preload="metadata"></video></div>`;
  const e = embedUrl(url);
  return e ? `<div class="vid"><iframe src="${esc(e)}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe></div>` : `<a class="lnk" href="${esc(url)}" target="_blank" rel="noopener">Apri il video ↗</a>`;
};

const route = () => (location.hash.slice(2) || '').split('/');
const NAV = [['community', 'Community'], ['corsi', 'Corsi'], ['live', 'Live'], ['attestato', 'Attestato'], ['piani', 'Piani']];
function shell(body, cur) {
  const me = S.me;
  return `<header><div class="in"><div class="top"><img src="/img/uncoach.webp" alt="UN-COACH"><a class="brand" href="#/">UN-<b>ACADEMY</b></a>
    ${me ? `<a class="av ${me.coach ? 'c' : ''}" href="#/profilo" title="${esc(me.name)}">${esc(ini(me.name))}</a>` : '<a class="btn" href="#/accedi">Accedi</a>'}</div>
    ${me?.access ? `<nav>${NAV.map(([k, l]) => `<a href="#/${k}" class="${cur === k ? 'on' : ''}">${l}</a>`).join('')}</nav>` : ''}</div></header>
    <main class="in">${me?.coach && !S.open ? '<div class="card sm" style="border-color:var(--acc);margin-bottom:14px"><b class="acc">Anteprima:</b> UN-ACADEMY è ancora chiusa, la vedi solo tu. La apri dal pannello → UN-ACADEMY → Piani.</div>' : ''}${body}</main>`;
}

// ---- pagine ----------------------------------------------------------------------
function plansHtml() {
  const P = S.plans, a = P.academy || {}, m = P.mentor || {};
  return `<div class="plans">
    <div class="card plan"><h3>Academy</h3><div class="price">${a.price ? `${esc(a.price)} €` : 'Presto'} <small>${esc(a.period || '')}</small></div>
      <ul class="ck"><li>Tutte le aree: kettlebell, clava, corde, Bulgarian bag, TRX e anelli, corpo libero</li><li>Classi: warm up, mobility, defaticamento</li><li>Protocolli e programmazione</li><li>Community e forum</li><li>Live di gruppo e registrazioni</li><li>Esame e attestato</li><li class="no">Analisi personale dei tuoi video</li><li class="no">Call 1 a 1</li></ul>
      ${a.url ? `<a class="btn" href="${esc(a.url)}" target="_blank" rel="noopener">Iscriviti</a>` : '<span class="sm mut">Iscrizioni in apertura</span>'}</div>
    <div class="card plan hi"><h3>Academy + Mentorship</h3><div class="price">${m.price ? `${esc(m.price)} €` : 'Su richiesta'} <small>${esc(m.period || '')}</small></div>
      <ul class="ck"><li>Tutto quello dell'Academy</li><li>Mi mandi i tuoi video e li analizzo io</li><li>Call con me ogni settimana</li><li>Ti seguo nel caso cliente dell'esame</li></ul>
      ${m.url ? `<a class="btn" href="${esc(m.url)}" target="_blank" rel="noopener">Candidati</a>` : '<span class="sm mut">Posti limitati: scrivimi per candidarti</span>'}</div></div>`;
}
const STEPS = [['Studia', 'Hai un anno per seguire le aree, le classi e la programmazione, con le live e la community.'], ['Esame scritto', 'Domande su tecnica, protocolli, programmazione e filosofia Unconventional.'], ['Esame pratico', 'Mi mandi i video degli esercizi richiesti. Li valuto io, con criteri precisi.'], ['Caso cliente', 'Porti un cliente da X a Y: un obiettivo misurabile, anche solo più mobilità. Mi mandi il prima, il programma e il dopo.'], ['Attestato', "Se superi tutto ricevi l'attestato di The Unconventional Coach."]];
const stepsHtml = () => `<div class="steps">${STEPS.map(([t, d], i) => `<div class="step"><div class="k">${i + 1}</div><div><h3>${t}</h3><div class="mut" style="font-size:15px">${d}</div></div></div>`).join('')}</div>`;

function landing() {
  if (!S.open) return shell(`<section class="hero"><div><h1>UN-<span class="acc">ACADEMY</span></h1><p class="mut" style="font-size:17px;max-width:560px">Allenamento non convenzionale per trainer e appassionati. Stiamo preparando tutto: apre a breve.</p>${S.me ? '<button class="lnk" data-act="logout">Esci</button>' : ''}</div><img src="/img/coach.webp" alt="Alessio, The Unconventional Coach"></section>`);
  return shell(`<section class="hero"><div><h1>UN-<span class="acc">ACADEMY</span></h1>
      <p class="mut" style="font-size:17px;max-width:560px">Allenamento non convenzionale per trainer e appassionati: kettlebell, clava, corde, Bulgarian bag, TRX, anelli e corpo libero. Classi, protocolli a tempo, programmazione e la filosofia Unconventional. Un anno di accesso, community, live con me e un esame per l'attestato.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap"><a class="btn" href="#/accedi">Entra</a><a class="btn gh" href="#piani-l">Come entrare</a></div></div>
      <img src="/img/coach.webp" alt="Alessio, The Unconventional Coach"></section>
    ${S.me && !S.me.access ? `<div class="card" style="margin-top:16px;border-color:var(--acc)"><b>Ciao ${esc(S.me.name.split(' ')[0])}, il tuo accesso a UN-ACADEMY non è attivo.</b><div class="mut sm" style="margin-top:4px">${S.me.until ? `È scaduto il ${esc(fmtDate(S.me.until))}. ` : ''}Se hai già pagato, scrivimi dalla stessa email con cui hai pagato e lo attivo.</div><button class="lnk" data-act="logout" style="margin-top:8px">Esci</button></div>` : ''}
    <div class="sec" id="piani-l"><h2>Come entrare</h2></div>${plansHtml()}
    <div class="sec"><h2>L'attestato</h2></div><div class="two"><div>${stepsHtml()}</div><p class="mut sm">Un riconoscimento di The Unconventional Coach: dice che hai studiato e superato le prove con me. Non è un titolo riconosciuto da enti o federazioni.</p></div>`);
}

function authView() {
  const reg = S.authMode === 'reg';
  return shell(`<div class="card frm" style="max-width:420px;margin:10px auto">
    <img src="/img/uncoach.webp" alt="" style="height:44px;margin:0 auto"><h2 style="text-align:center;margin:0">${reg ? 'Crea il tuo account' : 'Entra in UN-ACADEMY'}</h2>
    <p class="sm mut" style="text-align:center;margin:0">${reg ? 'Usa la stessa email con cui hai pagato.' : "Se hai l'app UN-MEMBER, l'account è lo stesso."}</p>
    <form id="auth" class="frm">${reg ? '<label for="nm">Nome e cognome</label><input id="nm" autocomplete="name" required>' : ''}
      <label for="em">Email</label><input id="em" type="email" autocomplete="email" required>
      <label for="pw">Password</label><input id="pw" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" required minlength="6">
      <div class="err" id="aerr"></div><button class="btn">${reg ? 'Crea account' : 'Entra'}</button></form>
    <button class="lnk sm" data-act="authmode">${reg ? 'Hai già un account? Entra' : 'Hai pagato ma non hai un account? Crealo qui'}</button>
    ${reg ? '' : '<a class="sm mut" style="text-align:center" href="https://app.un-member.com/#/forgot" target="_blank" rel="noopener">Password dimenticata?</a>'}</div>`);
}

function community() {
  const posts = S.posts;
  const box = `<form id="newpost" class="card frm"><div class="who"><div class="av ${S.me.coach ? 'c' : ''}">${esc(ini(S.me.name))}</div><b class="sm">Scrivi alla community</b></div>
    <select id="pcat">${S.cats.filter((c) => c !== 'Annunci' || S.me.coach).map((c) => `<option ${c === (S.cat || 'Domande tecniche') ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <input id="ptitle" placeholder="Titolo (facoltativo)" maxlength="140"><textarea id="ptext" placeholder="Domanda, dubbio, esperienza con un cliente…" maxlength="5000"></textarea>
    <input id="plink" placeholder="Link a un video (YouTube, Drive…) facoltativo"><button class="btn">Pubblica</button></form>`;
  const post = (p) => `<article class="card post"><div class="who"><div class="av ${p.author.coach ? 'c' : ''}">${esc(ini(p.author.name))}</div><div><b class="sm">${esc(p.author.name)}</b><div class="sm mut">${esc(p.cat)} · ${esc(ago(p.at))}</div></div></div>
    ${p.pinned ? '<div class="pin">IN EVIDENZA</div>' : ''}${p.title ? `<h3 style="text-transform:none;font-size:17px">${esc(p.title)}</h3>` : ''}<p>${esc(p.text)}</p>${p.link ? video(p.link) : ''}
    <div class="meta"><button data-act="like" data-id="${p.id}" class="${p.liked ? 'on' : ''}">♥ ${p.likes}</button><button data-act="cmts" data-id="${p.id}">${p.comments.length} ${p.comments.length === 1 ? "commento" : "commenti"}</button>
      ${S.me.coach ? `<button data-act="pin" data-id="${p.id}">${p.pinned ? 'Togli evidenza' : 'Metti in evidenza'}</button>` : ''}${p.mine || S.me.coach ? `<button data-act="delpost" data-id="${p.id}">Elimina</button>` : ''}</div>
    ${S.open[p.id] ? `<div class="cmts">${p.comments.map((c) => `<div class="cmt"><div class="av ${c.author.coach ? 'c' : ''}">${esc(ini(c.author.name))}</div><div class="b"><b class="sm">${esc(c.author.name)}</b> <span class="sm mut">${esc(ago(c.at))}</span><div>${esc(c.text)}</div></div></div>`).join('')}
      <form class="frm" data-cmt="${p.id}"><textarea placeholder="Scrivi un commento…" style="min-height:60px" maxlength="2000"></textarea><button class="btn gh">Commenta</button></form></div>` : ''}</article>`;
  return shell(`<div class="two"><div class="grid">
      <div class="chips">${['', ...S.cats].map((c) => `<button data-cat="${esc(c)}" class="${S.cat === c ? 'on' : ''}">${c ? esc(c) : 'Tutti'}</button>`).join('')}</div>
      ${box}${posts == null ? '<div class="empty">Carico…</div>' : posts.length ? posts.map(post).join('') : '<div class="card empty">Ancora nessun post qui. Inizia tu!</div>'}</div>
    <aside class="grid" style="align-content:start"><div class="card"><h3>UN-ACADEMY</h3><p class="sm mut" style="margin:6px 0 0">Fai domande, carica i tuoi video, racconta le tue classi e i tuoi clienti. Rispondo io e risponde la community.</p></div>
      ${S.lives?.[0] ? `<div class="card"><h3 style="margin-bottom:10px">Prossima live</h3>${liveRow(S.lives[0])}</div>` : ''}</aside></div>`, 'community');
}
const liveRow = (l) => { const d = new Date(l.at); return `<div class="live"><div class="day"><small>${d.toLocaleDateString('it-IT', { weekday: 'short' }).toUpperCase()}</small>${d.getDate()}</div><div><b>${esc(l.title)}</b><div class="sm mut">${d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })} · ${d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}${l.desc ? ` · ${esc(l.desc)}` : ''}</div></div></div>`; };

function courses() {
  const list = S.courses || [];
  const card = (c) => `<a class="course" href="#/corso/${c.id}">${cover(c)}<div class="b"><h3>${esc(c.title)}</h3><div class="sm mut">${esc(c.desc)}</div><div class="bar" style="margin-top:auto"><i style="width:${pct(c)}%"></i></div><div class="sm mut">${pct(c)}% completato</div></div></a>`;
  const areas = [...new Set(list.map((c) => c.area || 'Corsi'))];
  return shell(`<h1>Corsi</h1><p class="mut">Un'area per ogni attrezzo, più classi, protocolli e programmazione. Crescono nel tempo: quando esce una lezione nuova la trovi qui.</p>
    ${S.courses == null ? '<div class="empty">Carico…</div>' : list.length ? areas.map((a) => `<div class="sec"><h2>${esc(a)}</h2></div><div class="courses">${list.filter((c) => (c.area || 'Corsi') === a).map(card).join('')}</div>`).join('') : '<div class="card empty" style="margin-top:16px">I corsi stanno arrivando.</div>'}`, 'corsi');
}

function courseView(lid) {
  const c = S.course;
  if (!c) return shell('<div class="empty">Carico…</div>', 'corsi');
  const all = c.modules.flatMap((m) => m.lessons), l = all.find((x) => x.id === lid) || all.find((x) => !x.done) || all[0];
  const i = all.indexOf(l), next = all[i + 1];
  return shell(`<div class="two lesson"><div class="grid" style="align-content:start">
      <a href="#/corsi" class="sm mut">← Tutti i corsi</a>
      ${l ? `${video(l.video)}<div><span class="sm acc" style="font-weight:800">${esc(c.title.toUpperCase())}</span><h1 style="font-size:26px;margin-top:6px">${esc(l.title)}</h1></div>
      ${l.text ? `<div class="txt">${esc(l.text)}</div>` : ''}
      <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn ${l.done ? 'gh' : ''}" data-act="done" data-id="${l.id}">${l.done ? '✓ Fatta' : 'Segna come fatta'}</button>${next ? `<a class="btn gh" href="#/corso/${c.id}/${next.id}">Prossima →</a>` : ''}<a class="btn gh" href="#/community">Fai una domanda</a></div>` : '<div class="card empty">Le lezioni di questo corso stanno arrivando.</div>'}
    </div>
    <aside class="card" style="padding:8px;align-self:start"><div style="padding:8px 8px 12px"><h3>${esc(c.title)}</h3><div class="bar" style="margin-top:10px"><i style="width:${pct(c)}%"></i></div><div class="sm mut" style="margin-top:6px">${c.done} di ${c.lessons} lezioni</div></div>
      ${c.modules.map((m) => `<div class="mod">${esc(m.title)}</div>${m.lessons.map((x) => `<a class="les ${x.id === l?.id ? 'on' : ''}" href="#/corso/${c.id}/${x.id}"><span class="n ${x.done ? 'ok' : ''}">${x.done ? '✓' : all.indexOf(x) + 1}</span><span class="sm" style="font-weight:${x.id === l?.id ? 800 : 500}">${esc(x.title)}</span>${x.min ? `<span class="sm mut" style="margin-left:auto">${esc(x.min)}'</span>` : ''}</a>`).join('')}`).join('')}</aside></div>`, 'corsi');
}

function lives() {
  return shell(`<h1>Live</h1><p class="mut">Live con Alessio: tecnica, domande e risposte, analisi dei video della community. Le registrazioni restano nei corsi.</p>
    <div class="grid" style="margin-top:16px">${S.lives == null ? '<div class="empty">Carico…</div>' : S.lives.length ? S.lives.map((l, i) => `<div class="card">${liveRow(l)}${l.url ? `<a class="btn ${i ? 'gh' : ''}" style="margin-top:12px" href="${esc(l.url)}" target="_blank" rel="noopener">Entra nella live</a>` : '<div class="sm mut" style="margin-top:8px">Il link arriva prima dell\'inizio.</div>'}</div>`).join('') : '<div class="card empty">Nessuna live in programma. Ti avviso nella community quando la fisso.</div>'}</div>`, 'live');
}
const attestato = () => shell(`<div class="two"><div><h1>Attestato UN-COACH</h1><p class="mut">Un riconoscimento di The Unconventional Coach: dice che hai studiato e superato le prove con me. Non è un titolo riconosciuto da enti o federazioni.</p><div style="margin-top:18px">${stepsHtml()}</div></div>
  <aside><div class="cert"><img src="/img/uncoach.webp" alt=""><div class="sm">THE UNCONVENTIONAL COACH</div><div class="t">Attestato di formazione</div><div class="sm">rilasciato a</div><div class="nm">${esc(S.me.name)}</div><div class="sm">per aver completato UN-ACADEMY e superato l'esame scritto, l'esame pratico e il caso cliente.</div><div style="font-weight:700;margin-top:10px">Alessio · UN-COACH</div></div><p class="sm mut" style="text-align:center">Esempio: l'attestato vero arriva dopo l'esame.</p></aside></div>`, 'attestato');
const piani = () => shell(`<h1>Il tuo accesso</h1><p class="mut">${S.me.coach ? 'Sei il coach: accesso sempre attivo.' : `Piano ${S.me.plan === 'mentor' ? 'Academy + Mentorship' : 'Academy'}, attivo fino al <b>${esc(fmtDate(S.me.until))}</b>.`}</p><div style="margin-top:16px">${plansHtml()}</div>`, 'piani');
const profilo = () => shell(`<div class="card frm" style="max-width:460px"><h2 style="margin:0">${esc(S.me.name)}</h2><div class="mut sm">${esc(S.me.email)}</div>${S.me.until ? `<div class="sm">Accesso fino al <b>${esc(fmtDate(S.me.until))}</b></div>` : ''}<button class="btn gh" data-act="logout">Esci</button></div>`);

// ---- router -----------------------------------------------------------------------
async function go() {
  const [p, a, b] = route();
  if (!S.me) { $.innerHTML = p === 'accedi' ? authView() : landing(); return; }
  if (!S.me.access) { $.innerHTML = p === 'profilo' ? profilo() : landing(); return; }
  const k = p || 'community';
  const draw = () => { $.innerHTML = ({ community, corsi: courses, live: lives, attestato, piani, profilo }[k] || (k === 'corso' ? () => courseView(b) : community))(); };
  draw();
  try {
    if (k === 'community' || !p) { [S.posts, S.lives] = await Promise.all([api('GET', `/api/academy/posts${S.cat ? `?cat=${encodeURIComponent(S.cat)}` : ''}`), S.lives ? S.lives : api('GET', '/api/academy/lives').catch(() => [])]); }
    else if (k === 'corsi') S.courses = await api('GET', '/api/academy/courses');
    else if (k === 'corso') { if (S.course?.id !== a) S.course = null, draw(); S.course = await api('GET', `/api/academy/courses/${a}`); }
    else if (k === 'live') S.lives = await api('GET', '/api/academy/lives');
    if (route()[0] === p) draw();
  } catch (e) { toast(e.message, true); }
}
async function boot() {
  try { const r = await api('GET', '/api/academy/me'); S.me = r.me; S.plans = r.plans; S.cats = r.cats; S.open = r.open; } catch {}
  go();
}
addEventListener('hashchange', () => { go(); scrollTo(0, 0); });

$.addEventListener('click', async (e) => {
  const c = e.target.closest('[data-cat]');
  if (c) { S.cat = c.dataset.cat; S.posts = null; return go(); }
  const t = e.target.closest('[data-act]'); if (!t) return;
  const id = t.dataset.id, upd = (p) => { S.posts = S.posts.map((x) => (x.id === p.id ? p : x)); go(); };
  try {
    switch (t.dataset.act) {
      case 'authmode': S.authMode = S.authMode === 'reg' ? 'login' : 'reg'; return go();
      case 'logout': await api('POST', '/api/auth/logout'); S.me = null; location.hash = '#/'; return go();
      case 'like': return upd(await api('POST', `/api/academy/posts/${id}/like`));
      case 'pin': return upd(await api('POST', `/api/academy/posts/${id}/pin`));
      case 'cmts': S.open[id] = !S.open[id]; return go();
      case 'delpost': if (!confirm('Eliminare il post?')) return; await api('DELETE', `/api/academy/posts/${id}`); S.posts = S.posts.filter((x) => x.id !== id); return go();
      case 'done': { const r = await api('POST', `/api/academy/lessons/${id}/done`); const l = S.course.modules.flatMap((m) => m.lessons).find((x) => x.id === id); l.done = r.done; S.course.done += r.done ? 1 : -1; S.courses = null; return go(); }
    }
  } catch (err) { toast(err.message, true); }
});
$.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, btn = f.querySelector('button'); if (btn) btn.disabled = true;
  try {
    if (f.id === 'auth') {
      const body = { email: f.querySelector('#em').value, password: f.querySelector('#pw').value };
      if (S.authMode === 'reg') { body.name = f.querySelector('#nm').value; await api('POST', '/api/academy/register', body); } else await api('POST', '/api/auth/login', body);
      const r = await api('GET', '/api/academy/me'); S.me = r.me; location.hash = '#/community'; return go();
    }
    if (f.id === 'newpost') {
      const p = await api('POST', '/api/academy/posts', { cat: f.querySelector('#pcat').value, title: f.querySelector('#ptitle').value, text: f.querySelector('#ptext').value, link: f.querySelector('#plink').value.trim() });
      S.posts = [p, ...(S.posts || [])]; toast('Pubblicato'); return go();
    }
    if (f.dataset.cmt) {
      const text = f.querySelector('textarea').value; const p = await api('POST', `/api/academy/posts/${f.dataset.cmt}/comments`, { text });
      S.posts = S.posts.map((x) => (x.id === p.id ? p : x)); return go();
    }
  } catch (err) {
    const box = f.querySelector('.err'); if (box) box.textContent = err.message; else toast(err.message, true);
  } finally { if (btn) btn.disabled = false; }
});
boot();
