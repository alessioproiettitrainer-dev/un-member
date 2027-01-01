import { LEVEL_NAMES, BLOCK_TYPES, PHASE_TYPES, blockSummary, embedUrl, emomIntervals, emomRounds, emomSlotCount, estimateSeconds, setPace } from './engine.js';

const root = document.getElementById('admin');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
// il pannello sta su www.un-member.com/admin (sito della landing, si pubblica senza riavviare l'app): <base> punta all'app
const APP = new URL(document.baseURI).origin;
const lsGet = (k) => { try { return JSON.parse(localStorage.getItem(k)) || ''; } catch { return ''; } };
let KEY = lsGet('adminKey');      // proprietario
let TOKEN = lsGet('staffToken');  // delegato
const authHeaders = () => (KEY ? { 'x-admin-key': KEY } : TOKEN ? { 'x-staff-token': TOKEN } : {});

const S = { tutorials: [], mod: { reports: [], general: [], banned: [] }, role: 'owner', me: '', staff: [], pending: {}, uq: '', uf: 'all', openU: {}, tab: 'programs', exercises: [], programs: [], tips: [], challenges: [], users: [], settings: {}, exId: null, progId: null, draft: null, openWk: {}, openPh: {}, shutBl: {}, openDet: {}, setOpen: false, dirty: false };

async function call(method, url, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Errore ${r.status}`);
  return j;
}
function toast(msg, err) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), 2200);
}
function uploadFile(file, onProgress, query = '') {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    const fd = new FormData();
    fd.append('file', file);
    x.open('POST', '/api/admin/upload' + query);
    for (const [k, v] of Object.entries(authHeaders())) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      onProgress(e.loaded / e.total);
      if (e.loaded === e.total && /^video\//.test(file.type)) toast('Video caricato: lo sto ottimizzando, attendi qualche secondo…');
    };
    x.onload = () => {
      if (x.status >= 300) return reject(new Error(JSON.parse(x.responseText || '{}').error || 'Upload fallito'));
      const j = JSON.parse(x.responseText);
      resolve(Object.assign(new String(j.url), j)); // si usa come stringa (url) ma porta anche le dimensioni
    };
    x.onerror = () => reject(new Error('Upload fallito'));
    x.send(fd);
  });
}

// ---- login -------------------------------------------------------------------
async function start() {
  if (KEY || TOKEN) {
    try { return load(await call('GET', '/api/admin/ping')); } catch {}
  }
  root.innerHTML = `<form class="login"><div class="h1" style="font-size:26px">Admin</div>
    <div class="muted small" style="margin-bottom:16px">Staff: entra con email e password. Proprietario: usa la chiave admin.</div>
    <div class="f"><input type="text" name="email" placeholder="Email staff" autocomplete="username"></div>
    <div class="f"><input type="password" name="pw" placeholder="Password staff" autocomplete="current-password"></div>
    <div class="muted small" style="text-align:center;margin:4px 0 10px">oppure</div>
    <div class="f"><input type="password" name="k" placeholder="Chiave admin (proprietario)"></div><button class="btn primary block">Entra</button></form>`;
  root.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      if (f.k.value.trim()) {
        KEY = f.k.value.trim(); TOKEN = '';
        const who = await call('GET', '/api/admin/ping');
        localStorage.setItem('adminKey', JSON.stringify(KEY)); localStorage.removeItem('staffToken');
        load(who);
      } else {
        const r = await fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.email.value, password: f.pw.value }) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error);
        TOKEN = j.token; KEY = '';
        localStorage.setItem('staffToken', JSON.stringify(TOKEN)); localStorage.removeItem('adminKey');
        load(await call('GET', '/api/admin/ping'));
      }
    } catch (err) { KEY = ''; TOKEN = ''; toast(err.message, true); }
  };
}

async function load(who) {
  S.role = who.role; S.me = who.name;
  // impostazioni originali (quelle pubbliche hanno l'offerta già applicata ai piani: salvandole si rovinerebbero i prezzi)
  const settings = who.role === 'owner' ? call('GET', '/api/admin/settings') : fetch('/api/settings').then((r) => r.json());
  if (S.role === 'owner') {
    [S.exercises, S.programs, S.tips, S.challenges, S.users, S.pending, S.staff, S.tutorials, S.mod, S.settings] = await Promise.all(['exercises', 'programs', 'tips', 'challenges', 'users', 'pending', 'staff', 'tutorials', 'moderation'].map((x) => call('GET', `/api/admin/${x}`)).concat(settings));
  } else {
    [S.users, S.pending, S.mod, S.settings] = await Promise.all([call('GET', '/api/admin/users'), call('GET', '/api/admin/pending'), call('GET', '/api/admin/moderation'), settings]);
    S.tab = 'users';
  }
  setPace(S.settings.paceFactor);
  render();
}

const exName = (id) => S.exercises.find((e) => e.id === id)?.name || '—';
// Esercizi raggruppati per categoria e in ordine alfabetico, per trovarli in fretta anche quando sono tanti
const exOptions = (sel, empty = '— scegli —', skipId = '') => {
  const groups = new Map();
  for (const e of S.exercises.slice().sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.id === skipId) continue;
    const c = e.category || 'Senza categoria';
    if (!groups.has(c)) groups.set(c, []);
    groups.get(c).push(e);
  }
  return `<option value="">${empty}</option>` + [...groups].sort((a, b) => a[0].localeCompare(b[0])).map(([c, xs]) => `<optgroup label="${esc(c)}">${xs.map((e) => `<option value="${e.id}" ${e.id === sel ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</optgroup>`).join('');
};
// Ricerca esercizi: senza maiuscole e accenti, cerca nel nome e nella categoria
const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const exMatch = (e, q) => !q || norm(`${e.name} ${e.category}`).includes(norm(q).trim());
// Menu esercizio con barra di ricerca sopra: scrivi il nome e tocchi il risultato, oppure scegli dal menu come prima
const exPick = (attrs, sel, empty, skipId) => `<div class="exsel"><input type="search" class="exq" placeholder="🔍 Cerca esercizio…" autocomplete="off" data-skip="${esc(skipId || '')}"><div class="exres" hidden></div><select ${attrs}>${exOptions(sel, empty, skipId)}</select></div>`;
// La scala completa (più facili ← esercizio → più difficili), per vederla nell'admin
function exLadder(id) {
  const by = new Map(S.exercises.map((e) => [e.id, e])), out = [id], seen = new Set([id]);
  for (let x = by.get(id)?.easierId; x && by.has(x) && !seen.has(x); x = by.get(x).easierId) { out.unshift(x); seen.add(x); }
  for (let x = by.get(id)?.harderId; x && by.has(x) && !seen.has(x); x = by.get(x).harderId) { out.push(x); seen.add(x); }
  return out.map((x) => (x === id ? `<b style="color:var(--accent)">${esc(by.get(x).name)}</b>` : esc(by.get(x).name))).join(' → ');
}

// menu raggruppato: su computer è la barra laterale, sul telefono una riga che scorre
const NAV = () => {
  const mod = `Moderazione${S.mod.reports.length ? ` <b class="nbadge">${S.mod.reports.length}</b>` : ''}`;
  if (S.role !== 'owner') return [['', [['users', '👥', 'Membri'], ['moderation', '🛡️', mod]]]];
  return [['Contenuti', [['programs', '🏋️', 'Programmi'], ['exercises', '🎬', 'Esercizi & video'], ['tutorials', '🎓', 'Tutorial'], ['board', '📌', 'Bacheca']]],
    ['Percorsi', [['rebuild', '🧱', 'REBUILD'], ['kbf', '🔔', 'KB FOUNDATIONS'], ['academy', '🏛️', 'UN-ACADEMY'], ['shop', '🛒', 'Programmi singoli']]],
    ['Persone', [['users', '👥', 'Membri'], ['coaching', '🤝', 'Coaching'], ['moderation', '🛡️', mod], ['staff', '🧑‍💼', 'Staff']]],
    ['Marketing', [['funnel', '📈', 'Funnel'], ['invita', '🎁', 'Invita e vinci'], ['ig', '📸', 'Instagram'], ['email', '✉️', 'Email']]],
    ['Sistema', [['kalos', '🔗', 'Kalos'], ['settings', '⚙️', 'Impostazioni']]]];
};
function render() {
  root.innerHTML = `<div class="adm">
    <aside class="nav"><div class="nbrand">${esc(S.settings.appName || 'Admin')} <em>admin</em></div>
      <div class="ngroups">${NAV().map(([g, list]) => `<div class="ngroup">${g ? `<div class="nlbl">${g}</div>` : ''}${list.map(([k, ic, l]) => `<button data-tab="${k}" class="${S.tab === k ? 'on' : ''}"><span class="nic">${ic}</span>${l}</button>`).join('')}</div>`).join('')}</div>
      <div class="nfoot"><span class="muted small">${esc(S.me)}</span>${S.role === 'owner' ? '<a class="sbtn" href="/" target="_blank">Apri app ↗</a>' : ''}<button class="sbtn" data-act="logout">Esci</button></div></aside>
    <main class="amain">${({ invita: invitaView, rebuild: rebuildView, kbf: kbfView, academy: academyView, shop: shopView, exercises: exercisesView, tutorials: tutorialsView, board: boardView, users: usersView, funnel: funnelView, ig: igView, coaching: coachingView, kalos: kalosView, email: emailView, moderation: moderationView, staff: staffView, settings: settingsView }[S.tab] || programsView)()}</main>
  </div>`;
  if (S.tab === 'moderation') loadModPhotos();
}

// ---- esercizi ---------------------------------------------------------------
function exercisesView() {
  const e = S.exercises.find((x) => x.id === S.exId);
  return `<div class="cols ${e ? 'has-sel' : ''}">
    <div class="side"><button class="btn primary add" data-act="ex-new">+ Nuovo esercizio</button>
      <button class="sbtn" style="width:100%;margin:6px 0" data-act="clips-zip">⬇ Scarica tutte le clip nuove (.zip)</button>
      <input type="search" id="exlistq" class="listq" placeholder="🔍 Cerca per nome o categoria…" value="${esc(S.exQ || '')}" autocomplete="off">
      ${S.exercises.slice().sort((a, b) => a.name.localeCompare(b.name)).map((x) => `<button class="it ${x.id === S.exId ? 'on' : ''}" data-ex="${x.id}" ${exMatch(x, S.exQ) ? '' : 'hidden'}>
        ${x.video ? (/^\/uploads\/[\w-]+\.mp4$/.test(x.video) ? `<img class="thumb" loading="lazy" src="${x.video.replace('/uploads/', '/thumbs/').replace(/\.mp4$/, '.jpg')}" alt="">` : `<video class="thumb" src="${esc(x.video)}#t=0.5" muted preload="metadata"></video>`) : '<div class="thumb"></div>'}
        <div><div style="font-weight:800">${esc(x.name)}</div><div class="meta">${esc(x.category || '')}${x.video ? '' : ' · senza video'}</div></div></button>`).join('') || '<div class="muted small" style="padding:8px">Nessun esercizio ancora.</div>'}
    </div>
    <div class="panel">${e ? `<button class="sbtn mback" data-act="ex-back">‹ Torna all\'elenco</button>
      <div class="grid2"><div class="f"><label>Nome</label><input type="text" data-exf="name" value="${esc(e.name)}"></div>
      <div class="f"><label>Categoria</label><input type="text" data-exf="category" value="${esc(e.category)}" placeholder="es. Swing, Squat, Core"></div></div>
      <div class="f"><label>Come si esegue</label><textarea data-exf="cues" placeholder="es. Spingi l'anca, braccia rilassate">${esc(e.cues)}</textarea></div>
      <div class="f"><label>Muscoli coinvolti</label><input type="text" data-exf="muscles" value="${esc(e.muscles || '')}" placeholder="es. Glutei, femorali, core"></div>
      <div class="f"><label>Video demo (in loop nel player)</label>
        <div class="upl">${e.video ? `<video class="vid" id="exvid" src="${esc(e.video)}" autoplay muted loop playsinline></video>` : '<div class="vid" style="display:grid;place-items:center;color:var(--muted)">Nessun video</div>'}
          <div style="display:grid;gap:8px"><input type="file" accept="video/*" data-upload="ex-video"><div class="prog-bar"><i id="upbar"></i></div>
          <div class="muted small">Consigliato: verticale 4:5 o 9:16, 5–10 s, MP4 (H.264), senza audio.</div>
          ${e.video ? '<button class="sbtn ghost danger" data-act="ex-unvideo">Togli il video caricato</button>' : ''}</div></div></div>
      <div class="f"><label>Video per il riquadro del player (4:3 orizzontale)</label>
        <div class="upl">${e.videoBox ? `<video class="vid" style="aspect-ratio:4/3" src="${esc(e.videoBox)}" autoplay muted loop playsinline></video>` : ''}
          <div style="display:grid;gap:8px"><input type="file" accept="video/*" data-upload="ex-videobox">
          <div class="muted small">Se c'è, il player lo usa nella vista normale (riempie il riquadro senza bordi sfocati); il video sopra resta per il tutto schermo.</div>
          ${e.videoBox ? '<button class="sbtn ghost danger" data-act="ex-unvideobox">Togli il video del riquadro</button>' : ''}</div></div></div>
      ${e.videoBox || e.video ? `<div class="f"><label>Inquadratura a schermo intero (telefono in verticale)</label>
        <div style="display:flex;gap:14px;align-items:center"><div style="width:96px;aspect-ratio:9/16;border-radius:12px;overflow:hidden;background:#000;flex:none"><video id="fsprev" src="${esc(e.videoBox || e.video)}" autoplay muted loop playsinline style="width:100%;height:100%;object-fit:cover;object-position:${e.fsX ?? 50}% 50%"></video></div>
        <div style="flex:1"><input type="range" min="0" max="100" step="1" data-exf="fsX" value="${esc(e.fsX ?? 50)}" style="width:100%"><div class="muted small">Sposta a sinistra o a destra finché si vede bene l'esercizio (nei push up: dal bacino alla testa). 50 = centro.</div></div></div></div>` : ''}
      <div class="f"><label>Oppure link YouTube / Google Drive / Vimeo</label><input type="text" data-exf="videoUrl" value="${esc(e.videoUrl)}" placeholder="https://youtu.be/… oppure https://drive.google.com/file/d/…">
        <div class="muted small">Usato solo se non c'è un video caricato. YouTube e Vimeo girano in loop senza audio; Drive si avvia con un tocco. Su Drive il file va condiviso con "Chiunque abbia il link".</div>
        ${!e.video && embedUrl(e.videoUrl) ? `<iframe class="vid" style="border:0" src="${esc(embedUrl(e.videoUrl, { loop: true }))}" allow="autoplay; encrypted-media"></iframe>` : e.videoUrl && !embedUrl(e.videoUrl) ? '<div class="small danger">Link non riconosciuto: usa un link di YouTube, Google Drive o Vimeo.</div>' : ''}</div>
      <div class="grid2"><div class="f"><label>Ripetizioni nel video demo</label><input type="number" min="0" step="1" data-exf="repsInVideo" value="${esc(e.repsInVideo)}" placeholder="es. 7"></div>
        <div class="f"><label>Secondi per ripetizione</label><input type="number" min="0" step="0.1" data-exf="secPerRep" id="spr" value="${esc(e.secPerRep)}" placeholder="es. 1 per lo swing"></div></div>
      <div class="muted small" style="margin:-4px 0 12px">Serve al giro guidato di AMRAP e AFAP: 50 swing a 1 s = 50 s, poi passa da solo all'esercizio dopo. Se scrivi quante ripetizioni ci sono nel video, il ritmo lo calcolo io dalla durata del video.</div>
      <div class="grid2"><div class="f"><label>Regressione (più facile)</label>${exPick('data-exf="easierId"', e.easierId, '— nessuna —', e.id)}</div>
      <div class="f"><label>Progressione (più difficile)</label>${exPick('data-exf="harderId"', e.harderId, '— nessuna —', e.id)}</div></div>
      <div class="muted small" style="margin:-4px 0 12px">Scegli tra gli esercizi già caricati: non serve rifarli. Il collegamento vale nei due sensi (se le Ginocchia sono la regressione del Push-up, il Push-up diventa la progressione delle Ginocchia).
        ${e.easierId || e.harderId ? `<div style="margin-top:6px">Scala: ${exLadder(e.id)}</div>` : ''}</div>
      <div class="savebar"><button class="sbtn danger" data-act="ex-del">Elimina</button><button class="btn primary" data-act="ex-save">Salva esercizio</button></div>`
      : '<div class="muted">Scegli un esercizio a sinistra o creane uno nuovo. Per ogni esercizio carichi il video demo e colleghi le varianti più facile / più difficile.</div>'}
    </div></div>`;
}

// ---- bacheca: consigli e challenge --------------------------------------------
function boardView() {
  const dates = (k, x) => `<div class="f"><label>Dal</label><input type="date" data-bd="${k}.${x.id}.start" value="${esc(x.start)}"></div><div class="f"><label>Al (opzionale)</label><input type="date" data-bd="${k}.${x.id}.end" value="${esc(x.end)}"></div>`;
  const foot = (k, x) => `<div class="row" style="justify-content:space-between;margin-top:6px"><label class="chk"><input type="checkbox" data-bd="${k}.${x.id}.published" ${x.published ? 'checked' : ''}> Pubblicato</label>
    <span><button class="sbtn danger" data-act="bd-del" data-kind="${k}" data-id="${x.id}">Elimina</button> <button class="sbtn acc" data-act="bd-save" data-kind="${k}" data-id="${x.id}">Salva</button></span></div>`;
  return `<div class="grid2" style="align-items:start;gap:16px">
    <div class="panel"><div class="row" style="justify-content:space-between"><div class="h2" style="margin:0">Challenge</div><button class="sbtn acc" data-act="bd-new" data-kind="challenges">+ Nuova</button></div>
      <div class="muted small" style="margin:6px 0 12px">Es. "100 push-up al giorno" o "10.000 passi": ogni membro segna ogni giorno quanto ha fatto e vede i giorni completati.</div>
      ${S.challenges.map((c) => `<div class="block">
        <div class="f"><label>Titolo</label><input type="text" data-bd="challenges.${c.id}.title" value="${esc(c.title)}"></div>
        <div class="f"><label>Descrizione</label><textarea data-bd="challenges.${c.id}.description">${esc(c.description)}</textarea></div>
        <div class="grid2"><div class="f"><label>Obiettivo al giorno</label><input type="number" min="1" data-bd="challenges.${c.id}.dailyTarget" value="${esc(c.dailyTarget)}"></div>
          <div class="f"><label>Unità</label><input type="text" data-bd="challenges.${c.id}.unit" value="${esc(c.unit)}" placeholder="push-up, passi, km"></div>${dates('challenges', c)}</div>
        ${foot('challenges', c)}</div>`).join('') || '<div class="muted">Nessuna challenge.</div>'}</div>
    <div class="panel"><div class="row" style="justify-content:space-between"><div class="h2" style="margin:0">Consigli lifestyle</div><button class="sbtn acc" data-act="bd-new" data-kind="tips">+ Nuovo</button></div>
      <div class="muted small" style="margin:6px 0 12px">Compaiono nella schermata "Oggi" dei membri nel periodo che scegli.</div>
      ${S.tips.map((x) => `<div class="block">
        <div class="f"><label>Titolo</label><input type="text" data-bd="tips.${x.id}.title" value="${esc(x.title)}"></div>
        <div class="f"><label>Testo</label><textarea data-bd="tips.${x.id}.text">${esc(x.text)}</textarea></div>
        <div class="f"><label>Video (opzionale): link YouTube, Google Drive o Vimeo</label><input type="text" data-bd="tips.${x.id}.videoUrl" value="${esc(x.videoUrl)}" placeholder="https://youtu.be/…"></div>
        <div class="f"><label>Immagine (opzionale)</label><input type="file" accept="image/*" data-upload="tip:${x.id}">${x.image ? `<img src="${esc(x.image)}" style="width:160px;border-radius:10px;margin-top:6px">` : ''}</div>
        <div class="grid2">${dates('tips', x)}</div>${foot('tips', x)}</div>`).join('') || '<div class="muted">Nessun consiglio.</div>'}</div>
  </div>`;
}

const fmtDate = (d) => (d ? new Date(d + (d.length === 10 ? 'T12:00' : '')).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const daysLeft = (u) => (u.accessUntil ? Math.ceil((new Date(u.accessUntil + 'T23:59').getTime() - Date.now()) / 864e5) : null);
function userStatus(u) {
  const d = daysLeft(u);
  if (u.trial && !u.active) return ['trial', `In prova fino al ${fmtDate(u.trialUntil)}`];
  if (!u.accessUntil) return ['pending', u.trialUntil ? `Prova finita il ${fmtDate(u.trialUntil)}` : 'In attesa'];
  if (d < 0 || !u.active) return ['expired', 'Scaduto'];
  if (d <= 7) return ['soon', `Scade tra ${d} g`];
  return ['ok', 'Attivo'];
}
// ultimo accesso in parole semplici
function seenText(iso) {
  if (!iso) return 'Ultimo accesso: nessun dato';
  const ms = Date.now() - Date.parse(iso), min = Math.round(ms / 60000);
  if (min < 5) return 'Online adesso';
  if (min < 60) return `Visto ${min} min fa`;
  const d = new Date(iso), today = new Date(), y = new Date(Date.now() - 864e5);
  const hh = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return `Visto oggi alle ${hh}`;
  if (d.toDateString() === y.toDateString()) return `Visto ieri alle ${hh}`;
  return `Visto ${Math.round(ms / 864e5)} giorni fa`;
}
const seenClass = (u) => { const ms = u.lastSeen ? Date.now() - Date.parse(u.lastSeen) : Infinity; return ms < 5 * 60e3 ? 'st ok' : ms < 2 * 864e5 ? '' : 'muted'; };
// risposte al questionario del primo accesso, in una riga
const quizText = (q) => { if (!q) return '';
  const eq = { kb1: '1 kettlebell', kb2: '2+ kettlebell', trx: 'TRX', bar: 'sbarra', band: 'elastici', none: 'niente attrezzi' };
  const since = { 0: 'fermo/mai', '6m': '<6 mesi', '1y': '6 mesi-2 anni', '2y': '2+ anni' }, lvl = { beg: 'principiante', mid: 'intermedio', adv: 'avanzato' };
  const rec = S.programs?.find((p) => p.id === q.rec)?.title;
  return `<div class="muted small">📋 ${[q.age && `${q.age} anni`, q.kg && `${q.kg} kg`, q.heightCm && `${q.heightCm} cm`, (q.equipment || []).map((x) => eq[x]).join(', '), lvl[q.level], since[q.since] && `si allena da ${since[q.since]}`, q.days && `${q.days}x/settimana`].filter(Boolean).join(' · ')}${rec ? ` → consigliato <b>${esc(rec)}</b>` : ''}</div>`; };
function activitySummary() {
  const now = Date.now(), d = (u, ms) => u.lastSeen && now - Date.parse(u.lastSeen) < ms;
  const online = S.users.filter((u) => d(u, 5 * 60e3)).length, today = S.users.filter((u) => u.lastSeen && new Date(u.lastSeen).toDateString() === new Date().toDateString()).length;
  const week = S.users.filter((u) => d(u, 7 * 864e5)).length, trials = S.users.filter((u) => u.trialStart).length, conv = S.users.filter((u) => u.convertedFromTrial).length;
  // i riquadri sono anche filtri: un tocco mostra solo quei membri, un altro tocco torna a tutti
  const tile = (n, l, k) => `<button data-uf="${S.uf === k ? 'all' : k}" style="flex:1;min-width:120px;text-align:left;background:var(--card-2,#1c1c20);border-radius:12px;padding:10px 12px;border:2px solid ${S.uf === k ? 'var(--accent,#ff7a00)' : 'transparent'};color:inherit;cursor:pointer"><div style="font-size:24px;font-weight:900">${n}</div><div class="muted small">${l}</div></button>`;
  const live = S.users.filter((u) => u.inApp && !u.owner), lw = live.filter((u) => u.inWorkout);
  const liveBox = `<div class="card" style="margin-bottom:12px;padding:12px;border:2px solid ${lw.length ? '#ff4d4d' : live.length ? '#ffd166' : '#3ccf7a'}"><b>${lw.length ? `🔴 ${lw.length} in allenamento adesso` : live.length ? `🟡 ${live.length} con l'app aperta, nessuno in allenamento` : '🟢 Nessuno nell\'app adesso'}</b>
    <div class="muted small">Prima di pubblicare modifiche: meglio quando è verde (o almeno nessuno in allenamento). Tu non sei contato.${live.length ? ' · ' + live.map((u) => esc(u.name) + (u.inWorkout ? ` (${esc(u.inWorkout)})` : '')).join(', ') : ''}</div></div>`;
  // come entrano (ultima volta vista, ultimi 30 giorni): app degli store, web app installata o browser
  const d30 = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10), dv = S.users.filter((u) => u.device && u.device.day >= d30 && !u.owner);
  const nD = (a, o) => dv.filter((u) => u.device.app === a && (!o || u.device.os === o)).length;
  const devBox = dv.length ? `<div class="muted small" style="margin:-4px 0 12px">📱 Come entrano (ultimi 30 giorni, ${dv.length} membri): App iPhone <b>${nD('ios')}</b> · App Android <b>${nD('android')}</b> · Web app installata <b>${nD('pwa')}</b> (iPhone ${nD('pwa', 'ios')}, Android ${nD('pwa', 'android')}) · Browser <b>${nD('web')}</b> (iPhone ${nD('web', 'ios')}, Android ${nD('web', 'android')}, PC ${nD('web', 'desktop')})</div>` : '';
  // richieste dei tester Android (pagina /android): copiale nell'elenco "Tester UN-TIMER" della Play Console, poi manda il link
  const AT = S.andT, pend = AT ? AT.list.filter((x) => !x.added) : [];
  const andBox = !AT ? `<div style="margin:-4px 0 12px"><button class="sbtn" data-act="and-load">📲 Tester Android: richieste</button></div>`
    : `<div class="card" style="margin-bottom:12px;padding:12px"><b>📲 Tester Android</b> <span class="muted small">· ${AT.list.length} richieste, ${pend.length} da aggiungere</span>
    <div class="muted small" style="margin:6px 0">1) Copia le email nuove · 2) Play Console → UN-MEMBER → Test chiusi → Gestisci canale → Tester → elenco "Tester UN-TIMER" → incollale e salva · 3) Premi "Aggiunte: manda il link".</div>
    ${pend.length ? `<div class="small" style="margin:6px 0">${pend.map((x) => `${esc(x.email)}${x.name ? ` <span class="muted">(${esc(x.name)})</span>` : ''}`).join('<br>')}</div>
    <div class="row" style="gap:8px;flex-wrap:wrap"><button class="sbtn" data-act="and-copy">Copia email nuove</button><button class="sbtn acc" data-act="and-sent">Aggiunte: manda il link</button></div>` : '<div class="muted small">Nessuna richiesta nuova.</div>'}</div>`;
  return liveBox + devBox + andBox + `<div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:12px">${tile(online, 'Online adesso', 'online')}${tile(today, 'Entrati oggi', 'today')}${tile(week, 'Entrati negli ultimi 7 giorni', 'week')}${tile(`${conv}/${trials}`, 'Prove → abbonati', 'conv')}</div>`;
}
// provenienza delle iscrizioni (utm dei link delle pubblicità)
// utm se c'è ("meta · reel6"), altrimenti il sito da cui arriva (Instagram, Facebook…), altrimenti "diretto"
const REF_NAMES = [[/instagram/, 'instagram (senza utm)'], [/facebook|fb\.com/, 'facebook (senza utm)'], [/tiktok/, 'tiktok (senza utm)'], [/youtube|youtu\.be/, 'youtube (senza utm)'], [/manychat/, 'manychat'], [/google/, 'google']];
const srcText = (x) => {
  if (!x) return 'diretto';
  if (x.utm_source) return [x.utm_source, x.utm_content].filter(Boolean).join(' · ');
  const host = String(x.referrer || '').replace(/^https?:\/\/(www\.|l\.|m\.)?/, '').split('/')[0];
  return host ? (REF_NAMES.find(([r]) => r.test(host))?.[1] || host) : 'diretto';
};
function sourceSummary() {
  const days = Number(S.sp || 7), from = new Date(Date.now() - (days - 1) * 864e5).toISOString().slice(0, 10);
  const rows = new Map();
  for (const u of S.users) {
    const k = srcText(u.source), r = rows.get(k) || { k, reg: 0, trial: 0 };
    if (u.joined >= from) r.reg++;
    if (u.trialStart && u.trialStart >= from) r.trial++;
    if (r.reg || r.trial) rows.set(k, r);
  }
  const list = [...rows.values()].sort((a, b) => b.reg - a.reg || b.trial - a.trial);
  return `<div class="card" style="margin-bottom:12px;padding:12px"><div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><b>Da dove arrivano</b>
    <span>${[[1, 'Oggi'], [7, '7 giorni'], [30, '30 giorni']].map(([d, l]) => `<button class="sbtn ${days === d ? 'acc' : ''}" data-act="src-period" data-d="${d}">${l}</button>`).join(' ')}</span></div>
    ${list.length ? `<table class="srct"><tr><th>Provenienza (utm_source · utm_content)</th><th>Iscritti</th><th>Prove attivate</th></tr>${list.map((r) => `<tr><td>${esc(r.k)}</td><td>${r.reg}</td><td>${r.trial}</td></tr>`).join('')}</table>` : '<div class="muted small" style="margin-top:6px">Nessuna iscrizione in questo periodo.</div>'}
    ${dailyTable()}</div>`;
}
// iscritti giorno per giorno (ultimi 14 giorni), una colonna per provenienza: da confrontare con la spesa delle pubblicità
function dailyTable() {
  const days = Array.from({ length: 14 }, (_, i) => new Date(Date.now() - i * 864e5).toISOString().slice(0, 10));
  const recent = S.users.filter((u) => u.joined >= days[13]);
  if (!recent.length) return '';
  const tot = {}; for (const u of recent) { const k = srcText(u.source); tot[k] = (tot[k] || 0) + 1; }
  const cols = Object.keys(tot).sort((a, b) => tot[b] - tot[a]);
  const cell = (d, k) => recent.filter((u) => u.joined === d && srcText(u.source) === k).length;
  return `<details class="daily" style="margin-top:10px" ${S.dailyOpen ? 'open' : ''}><summary class="small" style="cursor:pointer;font-weight:800">Iscritti per giorno (ultimi 14 giorni)</summary>
    <div style="overflow-x:auto"><table class="srct"><tr><th>Giorno</th>${cols.map((k) => `<th>${esc(k)}</th>`).join('')}<th>Totale</th></tr>
    ${days.map((d) => { const n = recent.filter((u) => u.joined === d).length; return `<tr><td>${new Date(d + 'T12:00').toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })}</td>${cols.map((k) => `<td>${cell(d, k) || ''}</td>`).join('')}<td><b>${n || ''}</b></td></tr>`; }).join('')}
    <tr><td><b>Totale</b></td>${cols.map((k) => `<td><b>${tot[k]}</b></td>`).join('')}<td><b>${recent.length}</b></td></tr></table></div></details>`;
}
// ---- Instagram: risposte automatiche (il nostro "ManyChat", API ufficiale di Meta) ----------------------
const IG_NEW = () => ({ id: uid(), name: 'Nuova regola', on: true, kw: '', comment: true, dm: true, story: false, anyStory: false, reply: 'Te l\'ho mandato in DM 🔥\nControlla i messaggi 💪\nFatto! Guarda nei DM', text: '', btn: 'Apri', url: '' });
function igRulesFromForm() {
  return [...root.querySelectorAll('[data-igrule]')].map((el) => { const r = { id: el.dataset.igrule }; for (const f of el.querySelectorAll('[data-igf]')) r[f.dataset.igf] = f.type === 'checkbox' ? f.checked : f.value; return r; });
}
function igView() {
  const I = S.ig; if (!I) return '<div class="muted">Carico…</div>';
  const d = (x) => new Date(x).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const ok = I.hasToken && I.hasSecret && I.igId && !I.connErr;
  const st = (id) => I.stats[id] || {};
  return `<div class="card" style="max-width:1000px"><div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px"><div class="h2" style="margin:0">📸 Risposte automatiche Instagram</div>
      <button class="sbtn ${I.on ? '' : 'acc'}" data-act="ig-toggle" ${ok ? '' : 'disabled'}>${I.on ? '⏸ Spegni' : '▶ Accendi'}</button></div>
    <div class="muted small" style="margin:6px 0 10px">Come ManyChat, con l'API ufficiale di Meta. Chi commenta un post o un reel con la parola chiave riceve una risposta sotto il commento e un DM col bottone. Lo stesso vale per un DM o una risposta a una storia con la parola chiave. Ogni persona riceve al massimo un DM ogni 24 ore per regola.</div>
    <div class="row" style="gap:18px;flex-wrap:wrap">
      <div><div class="lbl2">Account</div><b>${I.username ? '@' + esc(I.username) : '—'}</b> ${ok ? '<span style="color:#4ade80">● collegato</span>' : '<span style="color:#f87171">● non collegato</span>'}</div>
      <div><div class="lbl2">Token</div>${I.hasToken ? `✅ ${I.tokenAt ? 'rinnovato il ' + d(I.tokenAt) : ''}` : '❌ manca'}${I.tokenErr ? ` <span style="color:#f87171">${esc(I.tokenErr)}</span>` : ''}</div>
      <div><div class="lbl2">Segreto dell'app</div>${I.hasSecret ? '✅' : '❌ manca'}</div></div>
    ${I.connErr ? `<div style="color:#f87171;margin-top:8px">Errore di collegamento: ${esc(I.connErr)}</div>` : ''}
    <details style="margin-top:12px" ${ok ? '' : 'open'}><summary><b>Collegamento con Meta</b></summary>
      <div class="muted small" style="margin:8px 0">Nell'app su developers.facebook.com → Instagram → "Configura webhook": incolla questi due valori, poi iscriviti a <b>comments</b> e <b>messages</b>.</div>
      <div class="lbl2">URL di callback</div><input readonly value="${esc(I.webhook)}" onclick="this.select()">
      <div class="lbl2">Token di verifica</div><input readonly value="${esc(I.verifyToken)}" onclick="this.select()">
      <div class="lbl2" style="margin-top:10px">Token d'accesso di Instagram (si incolla una volta, poi si rinnova da solo)</div><input id="ig-token" type="password" placeholder="${I.hasToken ? '•••••• già salvato (incolla per cambiarlo)' : 'IGAA…'}" autocomplete="off">
      <div class="lbl2">Chiave segreta dell'app Instagram</div><input id="ig-secret" type="password" placeholder="${I.hasSecret ? '•••••• già salvata' : 'chiave segreta'}" autocomplete="off">
      <div class="row" style="gap:8px;margin-top:8px"><button class="btn primary" data-act="ig-keys">Salva e collega</button>${I.hasToken ? '<button class="sbtn" data-act="ig-connect">Ricontrolla il collegamento</button>' : ''}</div>
    </details></div>
  <div class="card" style="max-width:1000px;margin-top:12px"><div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px"><div class="h2" style="margin:0">Regole</div>
      <div class="row" style="gap:6px"><button class="sbtn" data-act="ig-add">+ Nuova regola</button><button class="btn primary" data-act="ig-save">Salva le regole</button></div></div>
    <div class="muted small" style="margin:6px 0 10px">Parole chiave separate da virgola. Non contano maiuscole e accenti; vale come parola intera ("21" sì in "21!", no in "2100"). Risposte sotto il commento: una per riga, ne sceglie una a caso così non sembrano tutte uguali. <code>{nome}</code> = @nome di chi ha commentato. Al link si aggiungono da soli utm_source=instagram e utm_medium=comment/dm/story.</div>
    ${I.rules.length ? '' : '<div class="muted small">Nessuna regola: premi "+ Nuova regola".</div>'}
    ${I.rules.map((r) => `<div class="card" data-igrule="${esc(r.id)}" style="margin-top:10px;background:#141418">
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center"><label class="row" style="gap:4px"><input type="checkbox" data-igf="on" ${r.on ? 'checked' : ''}> attiva</label>
        <input data-igf="name" value="${esc(r.name)}" placeholder="Nome (es. 21 giorni)" style="flex:1;min-width:160px">
        <span class="small muted">30 gg: ${st(r.id).ig_comment || 0} commenti · ${st(r.id).ig_dm_in || 0} DM · <b>${st(r.id).ig_sent || 0} inviati</b> · <b>${st(r.id).ig_click || 0} click</b></span>
        <button class="sbtn" data-act="ig-rm" data-id="${esc(r.id)}">🗑</button></div>
      <div class="lbl2">Parole chiave</div><input data-igf="kw" style="width:100%" value="${esc(r.kw)}" placeholder="21, 21GIORNI, CHALLENGE">
      <div class="row" style="gap:14px;flex-wrap:wrap;margin:6px 0"><label><input type="checkbox" data-igf="comment" ${r.comment ? 'checked' : ''}> nei commenti</label><label><input type="checkbox" data-igf="dm" ${r.dm ? 'checked' : ''}> nei DM</label><label><input type="checkbox" data-igf="story" ${r.story ? 'checked' : ''}> nelle risposte alle storie</label><label><input type="checkbox" data-igf="anyStory" ${r.anyStory ? 'checked' : ''}> qualsiasi risposta alle storie (anche senza parola)</label></div>
      <div class="lbl2">Risposta pubblica sotto il commento (una per riga)</div><textarea data-igf="reply" rows="3">${esc(r.reply)}</textarea>
      <div class="lbl2">Messaggio in DM</div><textarea data-igf="text" rows="4" placeholder="Ecco la tua challenge gratuita…">${esc(r.text)}</textarea>
      <div class="row" style="gap:8px;flex-wrap:wrap"><div style="flex:1;min-width:140px"><div class="lbl2">Testo del bottone (max 20)</div><input data-igf="btn" style="width:100%" maxlength="20" value="${esc(r.btn)}"></div>
        <div style="flex:3;min-width:220px"><div class="lbl2">Link (https://…)</div><input data-igf="url" style="width:100%" value="${esc(r.url)}" placeholder="https://www.un-member.com/21giorni"></div></div></div>`).join('')}
    <div class="row" style="gap:6px;margin-top:12px;flex-wrap:wrap"><input id="ig-try" placeholder="Prova: scrivi un commento finto…" style="flex:1;min-width:200px"><select id="ig-where"><option value="comment">commento</option><option value="dm">DM</option><option value="story">risposta a storia</option></select><button class="sbtn" data-act="ig-test">Prova</button></div>
    <div id="ig-tryout" class="small" style="margin-top:6px"></div></div>
  <div class="card" style="max-width:1000px;margin-top:12px"><div class="h2" style="margin:0 0 8px">Ultime attività</div>
    ${I.log.length ? `<div style="overflow-x:auto"><table class="tbl"><tr><th>Quando</th><th>Dove</th><th>Chi</th><th>Testo</th><th>Regola</th><th>Esito</th></tr>
    ${I.log.map((l) => `<tr><td>${d(l.t)}</td><td>${esc(l.kind)}</td><td>${esc(l.user || '')}</td><td>${esc(l.text || '')}</td><td>${esc(l.rule || '')}</td><td>${l.ok ? '✅ inviato' : l.skip ? `⏭ ${esc(l.skip)}` : ''}${l.err ? ` <span style="color:#f87171">${esc(l.err)}</span>` : ''}</td></tr>`).join('')}</table></div>` : '<div class="muted small">Ancora niente.</div>'}</div>`;
}
// ---- funnel della prova: acceso/spento, passi, statistiche, testi modificabili ----------------------------
// conversioni per provenienza: landing → click → iscrizione → primo allenamento → fine prova → abbonato (mensile/annuale) → rinnovo / disdetta
// email raccolte dalle pagine con un regalo (www.un-member.com/21giorni)
function leadsView() {
  const L = S.leads?.leads; if (!L) return '';
  const d = (x) => new Date(x).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
  return `<div class="card" style="max-width:1000px;margin-top:12px"><div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px"><div class="h2" style="margin:0">📥 Email raccolte · ${L.length}</div>
    ${L.length ? '<button class="sbtn acc" data-act="leads-copy">Copia le email</button>' : ''}</div>
    <div class="muted small" style="margin:6px 0 10px">Dalla pagina <a href="https://www.un-member.com/21giorni" target="_blank">www.un-member.com/21giorni</a>: il PDF arriva solo per email. ✅ aperta = hanno aperto il link dall'email (indirizzo vero). Copia esclude chi si è cancellato o ha l'email non valida.</div>
    ${L.length ? `<div style="overflow-x:auto"><table class="tbl"><tr><th>Quando</th><th>Nome</th><th>Email</th><th>Regalo</th><th>Provenienza</th><th>Email</th><th></th></tr>
    ${L.slice(0, 200).map((l) => `<tr><td>${d(l.at)}</td><td>${esc(l.name)}</td><td>${esc(l.email)}</td><td>${esc(l.title)}</td><td>${esc(l.source?.utm_source || 'diretto')}</td><td>${l.confirmed ? '✅ aperta' : l.mailErr ? `<span style="color:#f87171">non partita</span>` : l.mailAt ? '⏳ inviata' : '—'}</td><td>${l.inApp ? '<span class="small">già nell\'app</span>' : ''}${l.unsub ? ' <span class="small" style="color:#f87171">cancellato</span>' : ''}</td></tr>`).join('')}</table></div>` : '<div class="muted small">Ancora nessuna.</div>'}</div>`;
}
function convView() {
  const C = S.conv; if (!C) return '';
  const pc = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '—');
  const H = [['lead_view', 'Visite pagina 21 giorni'], ['lead', 'Email raccolte'], ['lead_ok', 'Email confermate'], ['video_click', 'Video aperti'], ['landing_view', 'Visite landing'], ['coaching_view', 'Visite coaching'], ['cta_click', 'Click "prova"'], ['signup', 'Iscritti'], ['first_workout', '1° allenamento'], ['trial_end', 'Prova finita'], ['paid', 'Abbonati'], ['monthly', 'Mensili'], ['annual', 'Annuali'], ['renewed', 'Rinnovi'], ['cancelled', 'Scaduti']];
  return `<div class="card" style="max-width:1000px"><div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px"><div class="h2" style="margin:0">Conversioni per provenienza</div>
    <div class="row" style="gap:6px">${[7, 30, 90].map((d) => `<button class="sbtn ${C.days === d ? 'acc' : ''}" data-act="conv-days" data-d="${d}">${d} giorni</button>`).join('')}</div></div>
    <div class="muted small" style="margin:6px 0 10px">Iscritti dal ${new Date(C.from).toLocaleDateString('it-IT')}. Visite e click arrivano dalla landing (contatori anonimi, partiti il giorno della nuova landing). Abbonati = passati dalla prova al pagamento; mensile/annuale dal piano Kalos. Provenienza = utm_source del link.</div>
    <div style="overflow-x:auto"><table class="tbl"><tr><th>Provenienza</th>${H.map(([, l]) => `<th>${l}</th>`).join('')}<th>Iscritti → abbonati</th></tr>
    ${C.rows.map((r) => `<tr${r.src === 'totale' ? ' style="font-weight:800"' : ''}><td>${esc(r.src)}</td>${H.map(([k]) => `<td>${r[k] || 0}</td>`).join('')}<td><b>${pc(r.paid, r.signup)}</b></td></tr>`).join('')}</table></div></div>`;
}
function funnelView() {
  const F = S.funnel;
  if (!F) return '<div class="muted">Carico…</div>';
  const SEG = { zero: 'Mai allenato', some: '1-2 allenamenti', active: '3+ allenamenti' };
  const CH = { email: '✉️ Email', push: '🔔 Notifica', chat: '💬 Chat' };
  const pct = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '—');
  const totT = F.cohorts.reduce((s, c) => s + c.trials, 0), totC = F.cohorts.reduce((s, c) => s + c.conv, 0);
  return `${convView()}${leadsView()}<div class="card" style="max-width:1000px;margin-top:12px">
    <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px"><div class="h2" style="margin:0">Funnel della prova (7 giorni)</div>
      <button class="sbtn ${F.on ? '' : 'acc'}" data-act="fn-toggle">${F.on ? '⏸ Spegni il funnel' : '▶ Accendi il funnel'}</button></div>
    <div class="muted small" style="margin-top:6px">${F.on ? `Acceso dal ${esc(F.from)}: vale per chi attiva la prova da quel giorno (gli altri finiscono con le email di prima).` : 'Spento: chi è in prova riceve le email di prima.'}
      Regola fissa: <b>al massimo un contatto al giorno</b> per persona (email, notifica o chat, compresi "Ci manchi" e promemoria). Si ferma da solo appena si abbona.</div>
    <div class="row" style="gap:18px;flex-wrap:wrap;margin-top:12px">
      <div><div class="lbl2">Prove (ultime 16 settimane)</div><b style="font-size:22px">${totT}</b></div>
      <div><div class="lbl2">Abbonati dalla prova</div><b style="font-size:22px">${totC}</b> <span class="muted">(${pct(totC, totT)})</span></div>
      <div><div class="lbl2">Hanno guardato i piani</div><b style="font-size:22px">${F.plansViews}</b></div>
      <div><div class="lbl2">Ancora abbonati dopo 30 / 60 / 90 giorni</div><b>${F.retention.d30.pct}% · ${F.retention.d60.pct}% · ${F.retention.d90.pct}%</b> <span class="muted small">(su ${F.retention.d30.base} / ${F.retention.d60.base} / ${F.retention.d90.base})</span></div>
      <div><div class="lbl2">Riattivati con la settimana regalata</div><b style="font-size:22px">${F.reactivated?.n || 0}</b> <span class="muted small">(si sono allenati ${F.reactivated?.trained || 0} · abbonati ${F.reactivated?.conv || 0})</span></div>
      <div><div class="lbl2">Incasso mensile stimato (Kalos)</div><b style="font-size:22px">${F.mrr} €</b></div>
    </div></div>
  <div class="card" style="max-width:1000px;margin-top:12px;overflow-x:auto"><div class="lbl2">Passi del funnel</div>
    <table class="ftab"><tr><th>Giorno</th><th>Canale</th><th>Passo</th><th>Inviati</th><th>Aperti</th><th>Click</th><th>Per tipo (mai / 1-2 / 3+)</th><th></th></tr>
    ${F.steps.map((s) => `<tr><td>${s.day}</td><td>${CH[s.ch]}</td><td>${esc(s.name)}</td><td>${s.sent}</td><td>${s.ch === 'email' ? pct(s.opened, s.sent) : '—'}</td><td>${s.ch === 'email' ? pct(s.clicked, s.sent) : '—'}</td><td>${s.bySeg.join(' / ')}</td>
      <td><label class="chk small"><input type="checkbox" data-act="fn-step" data-id="${s.key}" ${F.off[s.key] ? '' : 'checked'}> attivo</label></td></tr>`).join('')}</table>
    <div class="muted small">"Aperti" è indicativo (alcune app di posta lo segnano da sole), i click sono affidabili. Il giorno 0 parte il benvenuto del coach in chat, col video.</div></div>
  <div class="card" style="max-width:1000px;margin-top:12px;overflow-x:auto"><div class="lbl2">Per settimana di inizio prova</div>
    <table class="ftab"><tr><th>Settimana</th><th>Prove</th><th>In corso</th><th>≥1 allen.</th><th>≥3 allen.</th><th>Media allen.</th><th>Visto piani</th><th>Abbonati</th><th>Conv.</th><th>entro 7/14/30 gg</th><th>Conv. chi si allena</th></tr>
    ${F.cohorts.map((c) => `<tr><td>${esc(c.week)}${c.funnel ? ' <span class="pill">funnel</span>' : ''}</td><td>${c.trials}</td><td>${c.running}</td><td>${c.w1}%</td><td>${c.w3}%</td><td>${c.avgW}</td><td>${c.plans}</td><td>${c.conv}</td><td><b>${c.convPct}%</b></td><td>${c.c7} / ${c.c14} / ${c.c30}</td><td>${c.convActive}%</td></tr>`).join('')}</table></div>
  <div class="card" style="max-width:1000px;margin-top:12px"><div class="lbl2">Perché non si sono abbonati (email del giorno 8)</div>
    ${Object.keys(F.reasons).length ? Object.entries(F.reasons).sort((x, y) => y[1] - x[1]).map(([k, n]) => `<div class="small">${esc(F.reasonLabels[k] || k)}: <b>${n}</b></div>`).join('') : '<div class="muted small">Ancora nessuna risposta.</div>'}</div>
  <div class="card" style="max-width:1000px;margin-top:12px"><div class="lbl2">Testi</div>
    <div class="muted small">Segnaposto: {nome} · {piani} (prezzi e link presi dalle Impostazioni) · {recensioni} (le frasi vere della landing) · {motivi} (i bottoni del feedback). Una riga da sola tra parentesi quadre, es. [Fai il tuo primo workout], diventa un bottone. Le notifiche usano l'oggetto come titolo.</div>
    ${F.steps.map((s) => Object.entries(F.texts[s.key]).map(([g, t]) => `<details style="margin-top:8px"><summary class="small" style="cursor:pointer"><b>Giorno ${s.day} · ${CH[s.ch]} · ${esc(s.name)}</b> — ${SEG[g]}${F.custom[s.key]?.[g] ? ' <span class="pill">modificato</span>' : ''}</summary>
      ${s.ch !== 'chat' ? `<div class="f"><label>${s.ch === 'push' ? 'Titolo' : 'Oggetto'}</label><input type="text" data-fns="${s.key}.${g}" value="${esc(t.subject)}"></div>` : ''}
      <div class="f"><label>Testo</label><textarea rows="10" data-fnb="${s.key}.${g}">${esc(t.body)}</textarea></div>
      <div class="row" style="gap:6px"><button class="sbtn acc" data-act="fn-save" data-id="${s.key}.${g}">Salva</button>${s.ch === 'email' ? `<button class="sbtn" data-act="fn-prev" data-id="${s.key}.${g}">👁 Anteprima</button><button class="sbtn" data-act="fn-test" data-id="${s.key}.${g}">Mandami una prova</button>` : ''}${F.custom[s.key]?.[g] ? `<button class="sbtn" data-act="fn-reset" data-id="${s.key}.${g}">Torna al testo di partenza</button>` : ''}</div></details>`).join('')).join('')}
  </div>`;
}
// ---- personal coaching (TRANSFORM / EVOLUTION): candidature dalla landing www.un-member.com/coaching ----------
const AP_ST = { nuova: ['🟠', 'Nuova'], call: ['📞', 'Call fissata'], accettata: ['✅', 'Accettata: link di pagamento'], pagata: ['💶', 'Pagata: link d\'accesso'], attivo: ['🔥', 'Attivo nell\'app'], attesa: ['⏳', 'Lista d\'attesa'], rifiutata: ['✕', 'Non adatto'] };
const AP_L = { age: 'Età', phone: 'Telefono', job: 'Professione', goal: 'Obiettivo', exp: 'Esperienza', current: 'Allenamento attuale', struggles: 'Difficoltà', days: 'Giorni', time: 'Tempo', equipment: 'Attrezzatura', place: 'Luogo', why: 'Motivazione', commit: 'Impegno 1-10', budget: 'Budget', pay: 'Pagamento' };
const PATHS = { m3: '3 mesi · 400 €', m6: '6 mesi · 700 €', m12: '12 mesi · 1.000 €', transform: 'TRANSFORM · 12 sett. · 600 €', evolution: 'EVOLUTION · 24 sett. · 1.000 €' };
function payLink(a) { const P = S.settings.coachingPay || {}; return P[`${a.path || 'm3'}${/rate/i.test(a.pay || '') ? '2' : '1'}`] || ''; }
function appsView() {
  const A = S.apps, st = S.settings, P = st.coachingPay || {};
  if (!A) return '<div class="card" style="max-width:900px"><div class="muted">Carico le candidature…</div></div>';
  const when = (d) => (d ? new Date(d).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }) : '—');
  const f = S.apF || 'aperte', open = (a) => !['attivo', 'rifiutata'].includes(a.status);
  const list = A.list.filter((a) => (f === 'tutte' ? true : f === 'aperte' ? open(a) : a.status === f));
  return `<div class="card" style="max-width:900px">
    <div class="h2" style="margin-top:0">Personal coaching · candidature</div>
    <div class="muted small">Arrivano dalla pagina <a href="https://www.un-member.com/coaching" target="_blank" style="color:var(--accent)">www.un-member.com/coaching</a> (ti arriva anche un'email). Percorso: nuova → call → accettata (mandi tu il link di pagamento) → pagata (si crea il link d'accesso all'app) → attivo.</div>
    <div class="row" style="gap:10px;margin:12px 0;flex-wrap:wrap"><span class="pill" style="background:${A.free ? '#16a34a' : '#dc2626'};color:#fff">${A.taken} seguiti su ${A.max} (${A.active} nell'app${A.outside ? ` + ${A.outside} fuori` : ''}) · la pagina mostra ${A.free} posti liberi${String(st.coachingFreeShow ?? '') !== '' ? ' (numero tuo)' : ''}</span>${A.clients.map((c) => `<span class="pill">${esc(c.name)} · ${esc((c.path || '').toUpperCase())} fino al ${when(c.end)}</span>`).join('')}</div>
    <details style="margin:8px 0"><summary class="small" style="cursor:pointer"><b>⚙️ Impostazioni del coaching</b> (posti, link della call, link di pagamento, testimonianze)</summary>
      <div class="row" style="gap:10px;flex-wrap:wrap;margin-top:10px"><div class="f" style="width:140px"><label>Clienti al massimo</label><input id="cg-max" type="number" min="0" value="${esc(st.coachingMax ?? 10)}"></div>
        <div class="f" style="width:170px"><label>Clienti che segui fuori dall'app</label><input id="cg-out" type="number" min="0" value="${esc(st.coachingOutside ?? 0)}"></div>
        <div class="f" style="width:200px"><label>Posti liberi da mostrare</label><input id="cg-show" type="number" min="0" value="${esc(st.coachingFreeShow ?? '')}" placeholder="vuoto = automatico (${A.freeAuto})"></div>
        <div class="f" style="flex:1;min-width:240px"><label>Link per prenotare la call (Calendly, Google Calendar…)</label><input id="cg-book" value="${esc(st.coachingBookUrl || '')}" placeholder="vuoto = gli scrivi tu per fissarla"></div></div>
      <div class="row" style="gap:10px;flex-wrap:wrap">${[['m31', '3 mesi · 400 €'], ['m61', '6 mesi · 700 €'], ['m121', '12 mesi · 1.000 €']].map(([k, l]) => `<div class="f" style="flex:1;min-width:200px"><label>Link di pagamento · ${l}</label><input id="cg-${k}" value="${esc(P[k] || '')}" placeholder="https://…"></div>`).join('')}</div>
      <div class="f"><label>Testimonianze VERE del coaching (una per riga: nome | frase). Vuoto = la sezione non compare.</label><textarea id="cg-revs" rows="3">${esc(st.coachingReviews || '')}</textarea></div>
      <div class="muted small">I link di pagamento non sono pubblici: li vedi solo tu e finiscono nel messaggio che copi per il cliente.</div>
      <button class="sbtn acc" data-act="cg-save" style="margin-top:8px">Salva</button></details>
    <div class="row" style="gap:6px;flex-wrap:wrap;margin:10px 0">${[['aperte', 'Da gestire'], ...Object.entries(AP_ST).map(([k, v]) => [k, v[0] + ' ' + v[1].split(':')[0]]), ['tutte', 'Tutte']].map(([k, l]) => `<button class="sbtn ${f === k ? 'acc' : ''}" data-act="ap-f" data-f="${k}">${l} (${k === 'tutte' ? A.list.length : k === 'aperte' ? A.list.filter(open).length : A.list.filter((a) => a.status === k).length})</button>`).join('')}</div>
    ${list.length ? '' : '<div class="muted small">Nessuna candidatura qui.</div>'}
    ${list.map((a) => `<div style="border:1px solid var(--line);border-left:3px solid ${a.status === 'nuova' ? 'var(--accent)' : '#555'};border-radius:12px;padding:12px;margin-top:10px">
      <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><div><b style="font-size:16px">${esc(a.name)}</b> <span class="muted small">${esc(a.email)} · ${when(a.at)}${a.source?.utm_source ? ' · da ' + esc(a.source.utm_source) : ''}</span></div>
        <select data-apst="${esc(a.id)}">${Object.entries(AP_ST).map(([k, v]) => `<option value="${k}" ${a.status === k ? 'selected' : ''}>${v[0]} ${v[1]}</option>`).join('')}</select></div>
      <div class="small" style="margin:8px 0;line-height:1.6"><b>Percorso:</b> <select data-appath="${esc(a.id)}"><option value="">da decidere</option>${Object.entries(PATHS).map(([k, l]) => `<option value="${k}" ${a.path === k ? 'selected' : ''}>${l}</option>`).join('')}</select><br>${Object.entries(AP_L).filter(([k]) => a[k]).map(([k, l]) => `${l}: <b>${esc(a[k])}</b>`).join(' · ')}</div>
      <div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">
        ${a.phone ? `<a class="sbtn" target="_blank" href="https://wa.me/${esc(String(a.phone).replace(/\D/g, '').replace(/^(?!39)(3\d{8,9})$/, '39$1'))}">💬 WhatsApp</a>` : ''}
        ${a.status === 'accettata' ? `<button class="sbtn acc" data-act="ap-pay" data-id="${esc(a.id)}">📋 Copia messaggio col link di pagamento</button>` : ''}
        ${a.inviteUrl && a.status === 'pagata' ? `<button class="sbtn acc" data-act="ap-inv" data-id="${esc(a.id)}">📋 Copia messaggio col link d'accesso</button>` : ''}
        ${['nuova', 'rifiutata'].includes(a.status) ? `<button class="sbtn" data-act="ap-del" data-id="${esc(a.id)}">Elimina</button>` : ''}</div>
      <textarea rows="2" data-apnote="${esc(a.id)}" placeholder="Note tue (cosa è emerso in call, data della call…)" style="margin-top:8px;width:100%">${esc(a.note || '')}</textarea>
    </div>`).join('')}
  </div>`;
}
// ---- coaching online: link d'invito, clienti, schede, video, check ----------------------------------
function coachingView() {
  const C = S.coaching;
  if (!C) return '<div class="muted">Carico…</div>';
  const when = (d) => (d ? new Date(d).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }) : '—');
  const L = { weight: 'Peso', workouts: 'Allenamenti', program: 'Scheda seguita', food: 'Alimentazione', energy: 'Energia', sleep: 'Sonno', stress: 'Stress', pain: 'Dolori', good: 'Bene', hard: 'Difficile', note: 'Note' };
  return `${appsView()}<div class="card" style="max-width:900px;margin-top:12px">
    <div class="h2" style="margin-top:0">Coaching online</div>
    <div class="muted small">Chi entra con un link personale vede solo: la sua scheda, i tutorial, la chat "Coach" con te (anche video degli esercizi, tenuti 30 giorni), Progressi e Cibo. Niente community, niente prova né abbonamento, niente email automatiche. Ogni 2 settimane gli si apre il check.</div>
    <div class="row" style="margin:12px 0 0;gap:10px;flex-wrap:wrap;align-items:center"><button class="sbtn ${S.settings.recipesCoaching ? 'acc' : ''}" data-act="rc-toggle">🍽️ Ricette nel Cibo: ${S.settings.recipesCoaching ? 'ACCESE per i clienti' : 'spente per i clienti'}</button><span class="muted small">150 ricette con le dosi calcolate sui macro di ognuno (anche quelli che imposti tu). Tu le vedi sempre.</span></div>
    <div class="row" style="margin:12px 0;gap:8px;flex-wrap:wrap"><input id="cinote" placeholder="Per chi è il link (es. Mario Rossi)" style="flex:1;min-width:200px"><button class="sbtn acc" data-act="ci-new">+ Crea link d'invito</button></div>
    ${C.invites.length ? `<div class="lbl2">Link non ancora usati</div>${C.invites.map((i) => `<div class="small" style="margin:6px 0"><b>${esc(i.note || 'Senza nome')}</b> · <code style="user-select:all">${esc(i.url)}</code> <button class="sbtn" data-act="ci-copy" data-url="${esc(i.url)}">Copia</button></div>`).join('')}<div class="muted small">Ogni link vale per una persona sola: mandalo in privato (WhatsApp, Instagram…).</div>` : ''}
  </div>
  ${C.clients.length ? '' : '<div class="muted" style="margin:12px 4px">Nessun cliente coaching ancora: crea un link e mandalo.</div>'}
  ${C.clients.map((c) => `<div class="card" style="max-width:900px;margin-top:12px">
    <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:6px"><div><b style="font-size:17px">${esc(c.name)}</b> <span class="muted small">${esc(c.email)} · dal ${when(c.since)} · ultimo accesso ${when(c.lastSeen)} · ${c.workouts} allenamenti${c.lastWorkout ? ` (ultimo ${when(c.lastWorkout)})` : ''}</span></div>
      <div>${c.waiting ? `<span class="pill" style="background:#ff7a00;color:#000">🟠 ${c.waiting} da leggere${c.clipsWaiting ? ` · ${c.clipsWaiting} video` : ''}</span>` : '<span class="muted small">✅ Hai risposto</span>'} ${c.checkDue ? '<span class="pill">📋 Check in arrivo</span>' : ''}</div></div>
    <div class="row" style="gap:6px;margin:10px 0;flex-wrap:wrap"><a class="sbtn acc" href="/#/chat/dm-${esc(c.id)}" target="_blank">💬 Apri la chat nell'app</a>
      ${c.programs.map((p) => `<button class="sbtn" data-act="cp-open" data-id="${esc(p.id)}">📝 ${esc(p.title)} (${p.workouts} allenamenti)</button>`).join('')}
      <button class="sbtn" data-act="cp-new" data-id="${esc(c.id)}">+ Nuova scheda</button>
      <button class="sbtn" data-act="cc-off" data-id="${esc(c.id)}">Togli dal coaching</button></div>
    <div class="row" style="gap:8px;margin:0 0 10px;flex-wrap:wrap;align-items:center"><b class="small">👟 Obiettivo passi</b><input type="number" min="0" max="50000" step="500" value="${c.stepGoal || ''}" placeholder="es. 8000" data-sgoal="${esc(c.id)}" style="width:110px"><button class="sbtn" data-act="cs-goal" data-id="${esc(c.id)}">Salva</button>
      <span class="muted small">${c.stepGoal ? 'ogni sera alle 20 gli arriva la notifica se non ci è arrivato' : 'vuoto = niente obiettivo'}</span></div>
    ${c.steps?.length ? `<div class="small" style="margin:-4px 0 10px;display:flex;gap:4px;flex-wrap:wrap">${c.steps.slice(-7).map((d) => `<span class="pill" style="${c.stepGoal && d.n >= c.stepGoal ? 'background:#1f4d2b;color:#8f8' : ''}">${d.d.slice(8)}/${d.d.slice(5, 7)}: ${Number(d.n).toLocaleString('it-IT')}${d.src === 'manual' ? ' ✎' : ''}</span>`).join('')}</div>` : ''}
    <div class="coachrep"><textarea rows="2" placeholder="Scrivi a ${esc(c.name)}…" data-crtext="${esc(c.id)}"></textarea><button class="sbtn acc" data-act="coach-reply" data-id="${esc(c.id)}">Invia nella chat</button></div>
    ${c.clips.length ? `<div class="lbl2" style="margin-top:8px">Ultimi video (si cancellano dopo 30 giorni)</div><div class="row" style="gap:8px;flex-wrap:wrap">${c.clips.map((v) => `<div style="width:180px"><video src="${esc(v.url)}#t=0.1" controls playsinline preload="metadata" style="width:100%;border-radius:10px;background:#000"></video><div class="muted small">${when(v.ts)}${v.text ? ` · ${esc(v.text)}` : ''}</div></div>`).join('')}</div>` : ''}
    ${c.logs?.length ? `<details style="margin-top:8px" open><summary class="small" style="cursor:pointer"><b>Allenamenti fatti</b> · ultimo ${when(c.logs[0].date)}</summary>${c.logs.map((h) => `<div class="small" style="margin:8px 0;padding:8px 10px;border-left:3px solid #555"><b>${when(h.date)}</b> · ${esc(h.workout || '')}${h.player ? ' <span class="muted">(col player)</span>' : ''}
      ${h.log ? `<br>${h.log.items.map((i) => `${esc(i.name)}: <b>${esc([i.load && (/[a-z]/i.test(i.load) ? i.load : i.load + ' kg'), i.reps && i.reps + ' rip'].filter(Boolean).join(' × '))}</b>`).join(' · ')}${h.log.note ? `<br><i>"${esc(h.log.note)}"</i>` : ''}` : ''}</div>`).join('')}</details>` : ''}
    ${c.checks.length ? `<details style="margin-top:8px"><summary class="small" style="cursor:pointer"><b>Check</b> · ultimo ${when(c.checks[0].date)} (${c.checks.length})</summary>${c.checks.map((k) => `<div class="small" style="margin:8px 0;padding:8px 10px;border-left:3px solid var(--accent)"><b>${when(k.date)}</b><br>${Object.entries(k.answers).map(([q, v]) => `${esc(L[q] || q)}: <b>${esc(v)}</b>`).join(' · ')}${k.photos?.length ? ` · 📷 ${k.photos.length} foto` : ''}</div>`).join('')}</details>` : '<div class="muted small" style="margin-top:6px">Nessun check ancora (il primo arriva dopo 2 settimane).</div>'}
  </div>`).join('')}`;
}
function usersView() {
  const q = S.uq.toLowerCase();
  const counts = { all: S.users.length };
  for (const u of S.users) { const k = userStatus(u)[0]; counts[k] = (counts[k] || 0) + 1; if ((u.active || u.trial) && (!u.lastSeen || Date.now() - Date.parse(u.lastSeen) > 3 * 864e5)) counts.idle = (counts.idle || 0) + 1; }
  const idle = (u) => !u.lastSeen || Date.now() - Date.parse(u.lastSeen) > 3 * 864e5;
  const seenWithin = (u, ms) => u.lastSeen && Date.now() - Date.parse(u.lastSeen) < ms;
  const act = { online: (u) => seenWithin(u, 5 * 60e3), today: (u) => u.lastSeen && new Date(u.lastSeen).toDateString() === new Date().toDateString(), week: (u) => seenWithin(u, 7 * 864e5), conv: (u) => u.convertedFromTrial };
  const list = S.users.filter((u) => (S.uf === 'all' || (act[S.uf] ? act[S.uf](u) : S.uf === 'idle' ? idle(u) && (u.active || u.trial) : userStatus(u)[0] === S.uf)) && (!q || u.name.toLowerCase().includes(q) || u.email.includes(q)))
    .sort(act[S.uf] && S.uf !== 'conv' ? (a, b) => (b.lastSeen || '').localeCompare(a.lastSeen || '') : (a, b) => (a.accessUntil || '').localeCompare(b.accessUntil || ''));
  const filters = [['all', 'Tutti'], ['trial', 'In prova'], ['pending', 'In attesa'], ['soon', 'In scadenza'], ['expired', 'Scaduti'], ['ok', 'Attivi'], ['idle', 'Spariti da 3+ giorni']];
  const pend = Object.entries(S.pending);
  return `<div class="cols two">
    <div class="panel">
      ${activitySummary()}
      ${sourceSummary()}
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:12px"><input type="text" id="uq" placeholder="Cerca nome o email (es. quella del pagamento Stripe)" value="${esc(S.uq)}" style="flex:1;min-width:220px">
        ${filters.map(([k, l]) => `<button class="sbtn ${S.uf === k ? 'acc' : ''}" data-uf="${k}">${l} ${counts[k] || 0}</button>`).join('')}</div>
      ${list.map((u) => { const [st, label] = userStatus(u); const open = S.openU[u.id]; return `<div class="urow">
        <div class="uhead"><div style="flex:1;min-width:180px"><b>${esc(u.name)}</b><div class="muted small">${esc(u.email)} · iscritto ${fmtDate(u.joined)} · <span title="Provenienza${u.source?.utm_campaign ? ` · campagna ${esc(u.source.utm_campaign)}` : ''}${u.source?.utm_medium ? ` · ${esc(u.source.utm_medium)}` : ''}">da ${esc(srcText(u.source))}</span> · ${u.workouts} allenamenti${u.lastWorkout ? ` (ultimo ${fmtDate(String(u.lastWorkout).slice(0, 10))})` : ''}</div>
          <div class="small" style="margin-top:2px"><span class="${seenClass(u)}">● ${esc(seenText(u.lastSeen))}</span>${u.lastSeen ? ` <span class="muted">· ${u.visits} ${u.visits === 1 ? 'accesso' : 'accessi'} · attivo ${u.days7}/7 giorni, ${u.days30}/30</span>` : ''}${u.convertedFromTrial ? ` <span class="st ok">dalla prova all'abbonamento ✓</span>` : ''}</div><div class="muted small">${Object.keys(u.trialMails || {}).length ? `Email prova: ${[['d2', '2° giorno'], ['d4', '4° giorno'], ['last', 'ultimo giorno'], ['after', 'tutto ok?']].filter(([k]) => u.trialMails[k]).map(([, l]) => l).join(', ')} ✓` : ''}</div>${quizText(u.quiz)}</div>
          <span class="st ${st}">${label}${u.accessUntil ? ` · ${fmtDate(u.accessUntil)}` : ''}</span></div>
        <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px"><span class="muted small">Aggiungi accesso:</span>
          ${[1, 3, 6, 12].map((m) => `<button class="sbtn acc" data-grant="${m}" data-id="${u.id}">+${m === 12 ? '1 anno' : m + (m === 1 ? ' mese' : ' mesi')}</button>`).join('')}
          ${u.accessUntil ? `<button class="sbtn ghost danger" data-act="revoke" data-id="${u.id}">Revoca</button>` : ''}
          ${!u.accessUntil && !u.trialUntil ? `<button class="sbtn" data-act="u-trial" data-id="${u.id}">Attiva prova gratis</button>` : ''}
          <button class="sbtn" data-act="u-open" data-id="${u.id}">${open ? 'Chiudi' : 'Nutrizione & storico'}</button>
          <button class="sbtn ghost" data-act="u-reset" data-id="${u.id}" title="Link per scegliere una nuova password, da mandare su WhatsApp">🔑 Link password</button>
          ${S.role === 'owner' ? `<button class="sbtn ghost danger" data-act="u-del" data-id="${u.id}">Elimina</button>` : ''}</div>
        ${open ? userDetail(u) : ''}</div>`; }).join('') || '<div class="muted">Nessun membro trovato.</div>'}
    </div>
    <div class="panel"><div class="h2" style="margin-top:0">Pre-attiva un'email</div>
      <div class="muted small" style="margin-bottom:10px">Pagamento arrivato ma la persona non si è ancora iscritta all'app? Attiva la sua email: quando si iscrive con quella email trova già l'accesso.</div>
      <form id="bulkf" class="f"><label>Più clienti insieme</label><textarea name="emails" placeholder="Incolla qui le email (una per riga, o separate da virgola). Puoi incollare anche un elenco copiato da Stripe: le email le trovo io."></textarea>
        <select name="months"><option value="1">1 mese</option><option value="3">3 mesi</option><option value="6">6 mesi</option><option value="12">1 anno</option></select><button class="btn primary">Attiva tutte</button></form>
      <div class="lbl2" style="margin:14px 0 6px">Un cliente alla volta</div>
      <form id="pendf" class="f"><input type="text" name="email" placeholder="email@cliente.it"><select name="months"><option value="1">1 mese</option><option value="3">3 mesi</option><option value="6">6 mesi</option><option value="12">1 anno</option></select><button class="btn primary">Attiva</button></form>
      ${pend.length ? `<div class="lbl2" style="margin-top:12px">In attesa di iscrizione</div>${pend.map(([em, g]) => `<div class="row" style="justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--line)"><div><b class="small">${esc(em)}</b><div class="muted small">${g.until ? `fino al ${fmtDate(g.until)}` : `${g.months} ${g.months === 1 ? 'mese' : 'mesi'}`} · da ${esc(g.by)} · ${fmtDate(g.date)}</div></div><button class="sbtn ghost danger" data-act="pend-del" data-email="${esc(em)}">✕</button></div>`).join('')}` : ''}
    </div></div>`;
}
// ---- Email: scrivi e invia a un gruppo (parte dall'app con la Gmail del coach) ----
const MAIL_GROUPS = {
  all: ['Tutti gli iscritti all\'app', () => S.users],
  trial: ['In prova', () => S.users.filter((u) => u.trial)],
  ok: ['Abbonati attivi', () => S.users.filter((u) => u.active)],
  lapsed: ['Iscritti senza accesso (prova finita o scaduti)', () => S.users.filter((u) => !u.active && !u.trial)],
  kexp: ['Kalos: scaduti non ancora invitati', () => (S.kalos?.clients || []).filter((c) => c.status !== 'attivo' && !c.invited)],
  kact: ['Kalos: attivi non ancora iscritti all\'app', () => (S.kalos?.clients || []).filter((c) => c.status === 'attivo' && !c.registered)],
  paste: ['Incolla un elenco di email', null],
};
function mailRecipients() {
  const g = S.mg || 'trial';
  if (g === 'paste') return [...new Set(String(S.mp || '').toLowerCase().match(/[^\s,;<>"']+@[^\s,;<>"']+\.[a-z]{2,}/g) || [])].map((email) => ({ email, name: '' }));
  return MAIL_GROUPS[g][1]().map((x) => ({ email: x.email, name: String(x.name || '').trim().split(/\s+/)[0].replace(/^./, (c) => c.toUpperCase()) }));
}
function mailHtml(text, link, btn) {
  const paras = String(text || '').split(/\n\s*\n/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  const b = link ? `<p style="margin:22px 0"><a href="${esc(link)}" style="background:#ff7a00;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 22px;border-radius:10px;display:inline-block">${esc(btn || 'Apri')}</a></p>` : '';
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;max-width:560px">${paras}${b}</div>`;
}
function emailView() {
  const m = S.mail;
  if (!m) return '<div class="panel muted">Carico…</div>';
  const d = S.md ||= { subject: '', text: 'Ciao {nome}!\n\n', link: APP, btn: 'Apri l\'app', label: '' };
  const rec = mailRecipients();
  const sample = rec[0]?.name || 'Marco';
  const fillPrev = (x) => String(x).replace(/\{nome\}/gi, sample);
  return `<div class="cols two"><div class="panel">
    <div class="h2" style="margin-top:0">Scrivi un'email</div>
    ${m.configured ? `<div class="muted small" style="margin-bottom:10px">Parte da <b>${esc(m.from)}</b> · oggi già inviate ${m.today} su ${m.cap}. Le risposte arrivano lì.</div>` : '<div class="st pending" style="margin-bottom:10px;display:inline-block">Gmail non collegata: aggiungi GMAIL_USER e GMAIL_APP_PASSWORD su Render</div>'}
    <div class="f"><label>A chi</label><select id="mg">${Object.entries(MAIL_GROUPS).map(([k, [l, f]]) => `<option value="${k}" ${(S.mg || 'trial') === k ? 'selected' : ''}>${l}${f ? ` (${f().length})` : ''}</option>`).join('')}</select></div>
    ${(S.mg || 'trial') === 'paste' ? `<div class="f"><textarea id="mp" rows="4" placeholder="Incolla qui le email">${esc(S.mp || '')}</textarea></div>` : ''}
    <div class="f"><label>Nome dell'invio (serve a non mandarla due volte alla stessa persona)</label><input type="text" id="ml" value="${esc(d.label)}" placeholder="es. Evento sabato 8 novembre"></div>
    <div class="f"><label>Oggetto</label><input type="text" id="ms" value="${esc(d.subject)}" placeholder="es. {nome}, sabato ci alleniamo insieme 🔥"></div>
    <div class="f"><label>Testo (lascia una riga vuota tra i paragrafi · {nome} = nome della persona)</label><textarea id="mt" rows="10">${esc(d.text)}</textarea></div>
    <div class="grid2"><div class="f"><label>Tasto: link (opzionale)</label><input type="text" id="mk" value="${esc(d.link)}" placeholder="https://…"></div>
      <div class="f"><label>Tasto: scritta</label><input type="text" id="mb" value="${esc(d.btn)}"></div></div>
    <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn primary" data-act="mail-send" ${m.configured && rec.length ? '' : 'disabled'}>Invia a ${rec.length} ${rec.length === 1 ? 'persona' : 'persone'}</button>
      <button class="sbtn" data-act="mail-test" ${m.configured ? '' : 'disabled'}>Manda una prova a me</button></div>
    ${rec.length > m.cap - m.today ? `<div class="muted small" style="margin-top:8px">Gmail ne permette circa ${m.cap} al giorno: le altre partono da sole domani.</div>` : ''}
  </div>
  <div class="panel"><div class="h2" style="margin-top:0">Anteprima</div>
    <div class="muted small">Come la vede ${esc(sample)}:</div>
    <div style="background:#fff;border-radius:12px;padding:16px;margin-top:8px"><div style="font:700 15px Arial;color:#111;margin-bottom:10px">${esc(fillPrev(d.subject || '(senza oggetto)'))}</div>${mailHtml(fillPrev(d.text), d.link, d.btn)}</div>
    ${m.campaigns.length ? `<div class="lbl2" style="margin-top:16px">Invii fatti</div>${m.campaigns.slice().reverse().slice(0, 10).map((c) => `<div class="muted small">${esc(c.label)} · ${c.sent}/${c.total} inviate${c.failed ? ` · ${c.failed} errori` : ''}${c.done ? ` · ${new Date(c.done).toLocaleDateString('it-IT')}` : ' · in corso'}</div>`).join('')}` : ''}
  </div></div>`;
}

// ---- Kalos: clienti low ticket letti ogni giorno dal gestionale (solo lettura) ----
function kalosView() {
  const k = S.kalos;
  if (!k) return '<div class="panel muted">Carico…</div>';
  const f = S.kf || 'attivo';
  const groups = { attivo: 'Attivi', scaduto: 'Scaduti', pausa: 'In pausa' };
  const list = k.clients.filter((c) => c.status === f).sort((a, b) => (a.until || '').localeCompare(b.until || ''));
  const n = (st) => k.clients.filter((c) => c.status === st).length;
  const last = k.last;
  return `<div class="panel">
    <div class="row between" style="flex-wrap:wrap;gap:10px"><div><div class="h2" style="margin:0">Clienti low ticket da Kalos</div>
      <div class="muted small">Ogni giorno alle ${k.hour}:00 legge da Kalos email, piano e scadenza (solo lettura: su Kalos non viene mai modificato niente). Chi è attivo ha l'accesso all'app fino alla sua scadenza.</div></div>
      <button class="btn primary" data-act="kalos-run" ${k.configured && !k.running ? '' : 'disabled'}>${k.running ? 'In corso…' : 'Sincronizza ora'}</button></div>
    ${!k.configured ? '<div class="st pending" style="margin-top:10px;display:inline-block">Da collegare: su Render aggiungi KALOS_EMAIL e KALOS_PASSWORD nelle variabili d\'ambiente</div>' : ''}
    ${last ? `<div class="muted small" style="margin-top:10px">Ultima lettura: ${new Date(last.date).toLocaleString('it-IT')} · ${last.ok ? `${last.total} clienti (${last.attivi} attivi, ${last.scaduti} scaduti/in pausa${last.daClienti ? `, di cui ${last.daClienti} dalla lista Clienti` : ''}) · ${last.activated} attivati, ${last.extended} rinnovati, ${last.pending} in attesa di iscrizione` : `<b style="color:var(--danger,#e55)">errore: ${esc(last.error)}</b>`}</div>` : ''}
    <div class="row" style="gap:8px;flex-wrap:wrap;margin:14px 0 10px">${Object.entries(groups).map(([st, l]) => `<button class="sbtn ${f === st ? 'acc' : ''}" data-act="kalos-f" data-f="${st}">${l} ${n(st)}</button>`).join('')}
      <button class="sbtn" data-act="kalos-copy" ${list.some((c) => !c.invited) ? '' : 'disabled'}>Copia le ${list.filter((c) => !c.invited).length} email non ancora invitate</button>
      <span class="muted small">Ora della lettura: <select id="khour">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === k.hour ? 'selected' : ''}>${h}:00</option>`).join('')}</select></span></div>
    ${list.map((c) => `<div class="urow"><div class="uhead"><div style="flex:1;min-width:180px"><b>${esc(c.name || c.email)}</b><div class="muted small">${esc(c.email)} · ${esc(c.plan)}${c.invited ? ` · <b>email inviata il ${fmtDate(c.invited)}</b>${c.inviteLabel ? ` (${esc(c.inviteLabel)})` : ''}` : ''}</div></div>
      <span class="st ${c.status === 'attivo' ? 'ok' : 'expired'}">${{ attivo: 'scade', scaduto: 'scaduto', pausa: 'in pausa · scade' }[c.status]} ${fmtDate(c.until)}</span>
      <span class="st ${c.registered ? 'ok' : 'pending'}">${c.linkedTo ? `Collegato a ${esc(c.linkedTo)}` : c.registered ? 'Iscritto all\'app' : 'Non ancora iscritto'}</span>
      ${!c.registered || c.linkedTo ? `<button class="sbtn" data-act="kalos-link" data-email="${esc(c.email)}">${c.linkedTo ? 'Cambia' : 'Collega a un iscritto'}</button>` : ''}</div></div>`).join('') || '<div class="muted">Nessun cliente in questo elenco.</div>'}
  </div>`;
}
function userDetail(u) {
  const n = u.nutrition, pr = u.profile || {};
  const age = pr.birthYear ? new Date().getFullYear() - Number(pr.birthYear) : '';
  return `<div class="udetail">
    <div class="muted small">${[u.weight && `${u.weight} kg`, pr.heightCm && `${pr.heightCm} cm`, age && `${age} anni`, pr.sex && (pr.sex === 'M' ? 'uomo' : 'donna'), pr.trainingDays && `${pr.trainingDays.length} allenamenti/sett.`, pr.goal && { lose: 'vuole dimagrire', maintain: 'mantenimento', gain: 'vuole aumentare massa' }[pr.goal]].filter(Boolean).join(' · ') || 'Profilo non ancora compilato'}</div>
    <div class="lbl2" style="margin-top:12px">Nutrizione ${n.by === 'coach' ? `<span class="st ok">Impostata dal coach${n.coach ? ` · ${esc(n.coach)}` : ''}</span>` : '<span class="st pending">Scelta dal membro</span>'}</div>
    <form class="nutf" data-id="${u.id}">
      <div class="grid2" style="grid-template-columns:repeat(4,1fr)">
        <div class="f"><label>kcal/giorno (vuoto = calcolo auto)</label><input type="number" name="kcal" min="0" value="${esc(n.kcal)}"></div>
        <div class="f"><label>Proteine %</label><input type="number" name="p" min="0" max="100" value="${n.p}"></div>
        <div class="f"><label>Carboidrati %</label><input type="number" name="c" min="0" max="100" value="${n.c}"></div>
        <div class="f"><label>Grassi %</label><input type="number" name="f" min="0" max="100" value="${n.f}"></div></div>
      <div class="f"><label>Nota per il membro</label><textarea name="note" placeholder="es. Nei giorni di allenamento sposta i carboidrati intorno all'allenamento">${esc(n.note)}</textarea></div>
      <div class="row" style="gap:8px;justify-content:flex-end"><button type="button" class="sbtn" data-act="nut-free" data-id="${u.id}">Lascia scegliere al membro</button><button class="sbtn acc">Imposta come coach</button></div>
    </form>
    <div class="lbl2" style="margin-top:12px">Ultimi accessi assegnati</div>
    ${(u.accessLog || []).slice().reverse().map((l) => `<div class="muted small">${new Date(l.date).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${l.months ? `+${l.months} ${l.months === 1 ? 'mese' : 'mesi'} → ${fmtDate(l.until)}` : 'revocato'} · ${esc(l.by)}</div>`).join('') || '<div class="muted small">Nessuno</div>'}
  </div>`;
}

function tutorialsView() {
  return `<div class="panel"><div class="row" style="justify-content:space-between"><div class="h2" style="margin:0">Tutorial</div><button class="sbtn acc" data-act="bd-new" data-kind="tutorials">+ Nuovo tutorial</button></div>
    <div class="muted small" style="margin:6px 0 12px">Video lunghi di tecnica, linkati da YouTube, Google Drive o Vimeo. Nell'app sono divisi in aree per <b>Categoria</b> (Swing, Clean, Calisthenics…), con la copertina presa da YouTube in automatico; dentro ogni area vanno in ordine di <b>Ordine nel percorso</b>. L'area con il tutorial numero 1 più basso compare in grande con "Inizia da qui". Se colleghi un esercizio, nel player compare il tasto "Guarda il tutorial".</div>
    ${S.tutorials.map((x) => `<div class="block">
      <div class="grid2"><div class="f"><label>Titolo</label><input type="text" data-bd="tutorials.${x.id}.title" value="${esc(x.title)}"></div>
        <div class="f"><label>Categoria</label><input type="text" data-bd="tutorials.${x.id}.category" value="${esc(x.category)}" placeholder="Swing, Squat, Mobilità…" list="tcats"></div>
        <div class="f"><label>Livello</label><select data-bd="tutorials.${x.id}.level">${['Tutti', 'Principiante', 'Intermedio', 'Avanzato'].map((l) => `<option ${x.level === l ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="f"><label>Durata (min)</label><input type="number" min="0" data-bd="tutorials.${x.id}.minutes" value="${esc(x.minutes)}"></div>
        <div class="f"><label>Ordine nel percorso (1, 2, 3…)</label><input type="number" min="0" data-bd="tutorials.${x.id}.order" value="${esc(x.order ?? '')}" placeholder="1 = il primo da guardare"></div>
        <div class="f"><label>Copertina (facoltativa, link immagine)</label><input type="text" data-bd="tutorials.${x.id}.cover" value="${esc(x.cover || '')}" placeholder="vuoto = quella di YouTube"></div></div>
      <div class="f"><label>Link del video (YouTube, Google Drive o Vimeo)</label><input type="text" data-bd="tutorials.${x.id}.videoUrl" value="${esc(x.videoUrl)}" placeholder="https://youtu.be/…">
        ${x.videoUrl && !embedUrl(x.videoUrl) ? '<div class="small danger">Link non riconosciuto</div>' : ''}</div>
      <div class="f"><label>Descrizione: punti chiave ed errori comuni</label><textarea data-bd="tutorials.${x.id}.description" rows="4">${esc(x.description)}</textarea></div>
      <div class="f"><label>Esercizio collegato (opzionale)</label>${exPick(`data-bd="tutorials.${x.id}.exerciseId"`, x.exerciseId, '— nessuno —')}</div>
      <div class="row" style="justify-content:space-between;margin-top:6px"><label class="chk"><input type="checkbox" data-bd="tutorials.${x.id}.published" ${x.published ? 'checked' : ''}> Pubblicato</label>
        <span><button class="sbtn danger" data-act="bd-del" data-kind="tutorials" data-id="${x.id}">Elimina</button> <button class="sbtn acc" data-act="bd-save" data-kind="tutorials" data-id="${x.id}">Salva</button></span></div>
    </div>`).join('') || '<div class="muted">Nessun tutorial ancora.</div>'}
    <datalist id="tcats">${[...new Set(S.tutorials.map((t) => t.category).filter(Boolean))].map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div>`;
}

// le foto della chat chiedono l'accesso: si caricano con la chiave admin/staff e si mostrano in piccolo
const modPhoto = (file) => `<img class="modphoto" data-modphoto="/api/chatphotos/${esc(file)}" alt="foto">`;
function loadModPhotos() {
  root.querySelectorAll('img[data-modphoto]:not([src])').forEach(async (img) => {
    try { const r = await fetch(img.dataset.modphoto, { headers: authHeaders() }); img.src = URL.createObjectURL(await r.blob()); } catch {}
  });
}
// argomenti dei gruppi della community (come i topic di Telegram): li aggiunge, rinomina, sposta e toglie Alessio
function topicsBox() {
  const list = S.settings.topics || [];
  return `<div class="h2" style="margin-top:0">Gruppi della community</div>
    <div class="muted small" style="margin-bottom:10px">Oltre a "Generale" (che c'è sempre), i gruppi per argomento: Calisthenics, Kettlebell, Alimentazione… Togliendo un gruppo i suoi messaggi spariscono dall'app.</div>
    ${list.map((x, i) => `<div class="row" style="gap:6px;align-items:center;margin-bottom:8px">
      <input type="text" data-topic="${i}" data-k="emoji" value="${esc(x.emoji || '')}" placeholder="🔥" style="width:52px;text-align:center">
      <div style="flex:1;min-width:0"><input type="text" data-topic="${i}" data-k="title" value="${esc(x.title)}" placeholder="Nome del gruppo"><input type="text" data-topic="${i}" data-k="desc" value="${esc(x.desc || '')}" placeholder="Di cosa si parla (facoltativo)" style="margin-top:4px;font-size:13px"></div>
      <button class="sbtn ghost" data-act="topic-up" data-i="${i}" title="Sposta su" ${i ? '' : 'disabled'}>↑</button>
      <button class="sbtn ghost danger" data-act="topic-del" data-i="${i}" title="Togli">✕</button></div>`).join('') || '<div class="muted small" style="margin-bottom:8px">Nessun gruppo per argomento: c\'è solo "Generale".</div>'}
    <div class="row" style="gap:8px;flex-wrap:wrap"><button class="sbtn" data-act="topic-add">+ Aggiungi gruppo</button><button class="sbtn acc" data-act="topic-save">Salva gruppi</button></div>`;
}
const readTopics = () => (S.settings.topics || []).map((x, i) => { const v = (k) => document.querySelector(`[data-topic="${i}"][data-k="${k}"]`)?.value.trim() ?? x[k] ?? ''; return { id: x.id, emoji: v('emoji'), title: v('title'), desc: v('desc') }; });
function moderationView() {
  const { reports, general, banned } = S.mod;
  const t = (ts) => new Date(ts).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `<div class="cols two">
    <div class="panel"><div class="h2" style="margin-top:0">Segnalazioni (${reports.length})</div>
      ${reports.map((r) => `<div class="urow"><div class="muted small">${t(r.ts)} · segnalato da ${esc(r.byName)} · ${esc(r.message.where)}</div>
        <div style="margin:8px 0"><b>${esc(r.message.name)}:</b> ${r.message.photo ? modPhoto(r.message.photo) : ''}${esc(r.message.text) || (r.message.photo ? '' : '<i class="muted">già eliminato</i>')}</div>
        <div class="row" style="gap:6px;flex-wrap:wrap"><button class="sbtn danger" data-act="mod-del" data-id="${r.message.id}">Elimina messaggio</button>
          <button class="sbtn" data-act="mod-ignore" data-id="${r.id}">Ignora</button><button class="sbtn ghost danger" data-act="mod-ban" data-id="${r.message.from}" data-ban="1">Escludi ${esc(r.message.name)}</button></div></div>`).join('') || '<div class="muted">Nessuna segnalazione. 👍</div>'}
      <div class="h2">Ultimi messaggi nei gruppi</div>
      ${general.map((m) => `<div class="row" style="justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--line);gap:8px"><div style="min-width:0"><span class="muted small">${t(m.ts)} · ${esc(m.where || 'Generale')}</span> <b>${esc(m.name)}:</b> ${m.deleted ? '<i class="muted">eliminato</i>' : `${m.photo ? modPhoto(m.photo) : ''}${esc(m.text)}`}</div>
        ${m.deleted ? '' : `<button class="sbtn ghost danger" data-act="mod-del" data-id="${m.id}">✕</button>`}</div>`).join('') || '<div class="muted">Ancora nessun messaggio.</div>'}
    </div>
    <div class="panel">${S.role === 'owner' ? topicsBox() : ''}<div class="h2" style="margin-top:${S.role === 'owner' ? '24px' : '0'}">Esclusi dalla community</div>
      <div class="muted small" style="margin-bottom:10px">Chi è escluso continua ad allenarsi con l'app, ma non vede la community e non può scrivere. I messaggi privati non sono visibili ai moderatori, se non quando vengono segnalati.</div>
      ${banned.map((u) => `<div class="row" style="justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--line)"><div><b>${esc(u.name)}</b><div class="muted small">${esc(u.email)}</div></div><button class="sbtn" data-act="mod-ban" data-id="${u.id}" data-ban="0">Riammetti</button></div>`).join('') || '<div class="muted">Nessuno.</div>'}
    </div></div>`;
}

// ---- UN-ACADEMY: corsi (moduli e lezioni), live, iscritti con accesso di un anno, piani ----
const AC_ICONS = [['kb', 'Kettlebell'], ['club', 'Clava'], ['rope', 'Corde'], ['bag', 'Bulgarian bag'], ['trx', 'TRX / anelli'], ['bw', 'Corpo libero'], ['warm', 'Classi'], ['prot', 'Protocolli'], ['prog', 'Programmazione'], ['phil', 'Filosofia']];
const AC_COLORS = [['#ff7a00,#a33d00', 'Arancione'], ['#5b4bd6,#231a63', 'Viola'], ['#0f8b8d,#063c3d', 'Verde acqua'], ['#b23a48,#4a1219', 'Rosso'], ['#3a6ea5,#14263b', 'Blu'], ['#444,#151515', 'Grigio'], ['#2f7d4f,#0f2a1b', 'Verde'], ['#c9861a,#4d3005', 'Oro'], ['#ff7a00,#26262d', 'Arancione scuro']];
const AC_AREAS = ['Attrezzi', 'Classi, protocolli e programmazione', 'Filosofia e metodo'];
const ACADEMY_URL = 'https://academy.un-member.com';
const abIn = (path, val, ph = '', type = 'text') => `<input type="${type}" data-ab="${path}" value="${esc(val ?? '')}" placeholder="${esc(ph)}">`;
const acMover = (P) => `<button class="sbtn ghost" data-act="ac-mv" data-dir="-1" data-path="${P}">↑</button><button class="sbtn ghost" data-act="ac-mv" data-dir="1" data-path="${P}">↓</button><button class="sbtn ghost danger" data-act="ac-rm" data-path="${P}">✕</button>`;
// ---- REBUILD: data di uscita, fasi/blocchi (bozza o pubblicati, con versione), video delle spiegazioni, demo, extra ----
const RB_SEC = { main: 'Principale', comp: 'Complementare', fin: 'Finale' };
function rebuildView() {
  const R = S.rb;
  if (!R) return '<div class="panel muted">Carico REBUILD…</div>';
  const sub = S.rbSub || 'stato';
  const tabs = `<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:14px">${[['stato', '📋 Stato'], ['fasi', '🧱 Fasi e blocchi'], ['video', `🎥 Spiegazioni (${R.missing.videos.length} mancanti)`], ['demo', `🎬 Demo (${R.missing.demos.length} mancanti)`], ['extra', '➕ Extra']].map(([k, l]) => `<button class="sbtn ${sub === k ? 'acc' : ''}" data-act="rb-sub" data-v="${k}">${l}</button>`).join('')}</div>`;
  const save = `<div class="savebar"><button class="btn primary" data-act="rb-save">${S.rbDirty ? '● ' : ''}Salva</button></div>`;
  const inp = (path, v, ph = '', type = 'text', w = '') => `<input type="${type}" data-rb="${path}" value="${esc(v ?? '')}" placeholder="${esc(ph)}" ${w ? `style="width:${w}"` : ''}>`;
  let body = '';
  if (sub === 'stato') {
    body = `<div class="panel"><div class="grid2"><div class="f"><label>Data di uscita per i membri (ora italiana)</label>${inp('publishAt', R.publishAt, '', 'date')}</div>
        <div class="f"><label>Oggi</label><div>${esc(R.today)} · ${R.publishAt <= R.today ? '<b style="color:#3ccf7a">visibile ai membri</b>' : 'prima di questa data lo vedi solo tu (anteprima)'}</div></div></div>
      <div class="muted small">Sedute pubblicate: ${R.total}. Ogni persona parte da Fase 1 · Settimana 1 · Seduta 1 e avanza solo con le sedute fatte.</div>
      <div class="h2">Cosa manca</div>
      <div class="small"><b>Video di spiegazione da caricare:</b> ${R.missing.videos.length ? R.missing.videos.map((k) => `<span class="pill" style="margin:2px">${esc(R.slots.find((x) => x.key === k)?.label || k)}</span>`).join('') : 'nessuno'}</div>
      <div class="small" style="margin-top:6px"><b>Demo senza video:</b> ${R.missing.demos.length ? R.missing.demos.map((k) => `<span class="pill" style="margin:2px">${esc(rbDemoLabel(k, R))}</span>`).join('') : 'nessuna'}</div>
      <div class="muted small" style="margin-top:6px">Finché mancano, i membri vedono le istruzioni scritte (niente link finti).</div>
      <div class="h2">Chi lo sta facendo (${R.users.length})</div>${R.users.length ? `<table class="tbl"><tr><th>Nome</th><th>Ciclo</th><th>Stato</th><th>Sedute</th><th>Prossima</th></tr>${R.users.map((u) => `<tr><td>${esc(u.name)}</td><td>${u.cycle}</td><td>${{ active: 'attivo', paused: 'in pausa', closed: 'chiuso' }[u.status] || esc(u.status)}</td><td>${u.done}</td><td>${u.nextN ? `Seduta ${u.nextN}` : 'fase finita'}</td></tr>`).join('')}</table>` : '<div class="muted small">Ancora nessuno.</div>'}
      ${save}</div>`;
  } else if (sub === 'fasi') {
    const blocks = R.phases.flatMap((p) => p.blocks.filter((b) => !b.empty).map((b) => [b.id, `${p.title} · ${b.title}`]));
    body = `<div class="panel"><div class="muted small">Una fase si pubblica solo quando tutti i suoi blocchi hanno gli allenamenti e sono pubblicati. Se cambi un blocco già usato, prende una versione nuova: le sedute già fatte restano com'erano.</div>
      ${R.phases.map((p, pi) => `<div class="phase open"><div class="phd" style="gap:8px;flex-wrap:wrap">${inp(`phases.${pi}.title`, p.title, '', 'text', '160px')}
        <select data-rb="phases.${pi}.status"><option value="draft" ${p.status !== 'published' ? 'selected' : ''}>Bozza</option><option value="published" ${p.status === 'published' ? 'selected' : ''}>Pubblicata</option></select></div>
        <div class="f"><label>Descrizione</label>${inp(`phases.${pi}.desc`, p.desc)}</div>
        ${p.blocks.map((b, bi) => { const B = `phases.${pi}.blocks.${bi}`; return `<div class="block"><div class="bhd" style="gap:8px;flex-wrap:wrap"><b>${esc(b.title)}</b>${b.v ? `<span class="pill">v${b.v}</span>` : ''}
            <select data-rb="${B}.status"><option value="draft" ${b.status !== 'published' ? 'selected' : ''}>Bozza</option><option value="published" ${b.status === 'published' ? 'selected' : ''}>Pubblicato</option></select>
            <label class="small">Settimane ${inp(`${B}.weeks`, b.weeks, '', 'number', '60px')}</label></div>
          ${b.empty ? `<div class="muted small">Allenamenti ancora da inserire.</div><div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px">${blocks.map(([id, l]) => `<button class="sbtn" data-act="rb-copy" data-path="${pi}.${bi}" data-from="${id}">Parti da una copia di ${esc(l)}</button>`).join('')}</div>`
            : `${b.scheme.type === 'reps' ? `<div class="f"><label>Ripetizioni del principale: 1ª, 2ª e 3ª seduta della settimana</label><div class="row" style="gap:6px">${[0, 1, 2].map((i) => inp(`${B}.scheme.bySlot.${i}`, b.scheme.bySlot[i], '', 'number', '70px')).join('')}</div></div>`
              : b.scheme.type === 'variants' ? `<div class="f"><label>Variante settimana per settimana</label><div class="row" style="gap:6px;flex-wrap:wrap">${b.scheme.byWeek.map((v, i) => `<label class="small">sett. ${i + 1} <select data-rb="${B}.scheme.byWeek.${i}">${[['base', 'base'], ['inter', 'intermedia'], ['adv', 'avanzata']].map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`).join('')}</div></div>`
              : `<div class="f"><label>Gradino massimo della ladder, settimana per settimana (separati da virgola)</label><input data-rbtops="${B}.scheme.tops" value="${esc(b.scheme.tops.join(', '))}"></div>`}
            ${['A', 'B'].map((wk) => `<div class="small" style="margin-top:8px"><b>Workout ${wk}</b></div>${Object.entries(b.w[wk]).map(([sec, x]) => { const P = `${B}.w.${wk}.${sec}`; return `<div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;margin:4px 0;font-size:13px">
              <span style="min-width:110px">${RB_SEC[sec]}</span>${x.minutes != null ? `<label>minuti ${inp(`${P}.minutes`, x.minutes, '', 'number', '60px')}</label>` : ''}${x.sets != null ? `<label>serie ${inp(`${P}.sets`, x.sets, '', 'number', '60px')}</label>` : ''}
              ${(x.items || []).map((it, ii) => `<label>${esc(R.ex[it.ex]?.name || it.ex)}${typeof it.reps === 'number' ? ` ${inp(`${P}.items.${ii}.reps`, it.reps, '', 'number', '60px')}` : ''}</label>`).join('')}
              ${(x.double || []).map((it, ii) => `<label>${esc(R.ex[it.ex]?.name || it.ex)} ${inp(`${P}.double.${ii}.reps`, it.reps, '', 'number', '60px')}</label>`).join('')}
              ${x.seq ? Object.entries(x.seq).map(([v, list]) => `<div style="flex-basis:100%;padding-left:118px"><b>${{ base: 'Base', inter: 'Intermedia', adv: 'Avanzata' }[v]}</b> ${list.map((it, ii) => `<label>${esc(R.ex[it.ex]?.name || it.ex)}${it.perLeg ? ' (per gamba)' : ''} ${inp(`${P}.seq.${v}.${ii}.reps`, it.reps, '', 'number', '55px')}</label>`).join(' → ')}</div>`).join('') : ''}
              ${x.secs ? `<label>secondi ${inp(`${P}.secs`, x.secs, '', 'text', '70px')}</label>` : ''}
              ${x.after ? `<label>swing dopo la ladder ${inp(`${P}.after.reps`, x.after.reps, '', 'number', '60px')}</label>` : ''}
              <input data-rb="${P}.rest" value="${esc(x.rest || '')}" placeholder="recupero" style="flex:1;min-width:160px"></div>`; }).join('')}`).join('')}`}</div>`; }).join('')}</div>`).join('')}
      <button class="sbtn" data-act="rb-phase">+ Aggiungi una fase (in bozza)</button>${save}</div>`;
  } else if (sub === 'video') {
    body = `<div class="panel"><div class="muted small">Spiegazioni (come funziona una parte), diverse dalle demo degli esercizi. Link YouTube/Vimeo/Drive oppure carica il video. Se un blocco non ha la sua, si usa quella comune (es. "Workout A (comune)" vale per tutti i blocchi finché non ne carichi una specifica).</div>
      ${R.slots.map((x) => { const v = R.videos[x.key] || {}, has = !!v.url, inh = !has && (x.fallback || []).find((k) => R.videos[k]?.url); return `<details class="block" ${S.rbOpen === x.key ? 'open' : ''}><summary class="small" style="cursor:pointer">${has ? '✅' : inh ? '↪️' : x.optional ? '➖' : '⚠️'} <b>${esc(x.label)}</b>${inh ? ' <span class="muted">(usa quella comune)</span>' : ''}${x.draft ? ' <span class="muted">· fase in bozza</span>' : ''}</summary>
        <div class="grid2" style="margin-top:8px"><div class="f"><label>Video (link o caricato)</label><input data-rbv="${x.key}|url" value="${esc(v.url || '')}" placeholder="https://youtu.be/…"></div>
          <div class="f"><label>Carica il video</label><input type="file" accept="video/*" data-upload="rbv:${x.key}"></div>
          <div class="f"><label>Titolo</label><input data-rbv="${x.key}|title" value="${esc(v.title || '')}"></div><div class="f"><label>Copertina (link immagine)</label><input data-rbv="${x.key}|poster" value="${esc(v.poster || '')}"></div>
          <div class="f"><label>Sottotitoli (.vtt, facoltativi)</label><input data-rbv="${x.key}|subs" value="${esc(v.subs || '')}"></div></div>
        <div class="f"><label>Descrizione</label><textarea data-rbv="${x.key}|desc" rows="2">${esc(v.desc || '')}</textarea></div></details>`; }).join('')}${save}</div>`;
  } else if (sub === 'demo') {
    body = `<div class="panel"><div class="muted small">Video "come si esegue" per ogni esercizio e variante. Scegli un esercizio della libreria (deve avere il video). Vuoto = il membro vede solo le istruzioni scritte.</div>
      ${R.demoKeys.map((k) => `<div class="row" style="gap:8px;align-items:center;margin:6px 0;flex-wrap:wrap"><span style="min-width:230px;font-size:13px">${R.missing.demos.includes(k) ? '⚠️' : '✅'} ${esc(rbDemoLabel(k, R))}</span>
        <div style="flex:1;min-width:220px">${exPick(`data-rbd="${k}"`, R.demos[k] || '', '— nessuna demo —')}</div></div>`).join('')}${save}</div>`;
  } else {
    const cats = [...new Set(S.tutorials.map((t) => t.category).filter(Boolean))];
    const ref = (k) => { const x = R.extras[k] || {}; return `<div class="grid2"><div class="f"><label>Tipo</label><select data-rb="extras.${k}.type"><option value="">— non collegato —</option><option value="tutorials" ${x.type === 'tutorials' ? 'selected' : ''}>Area dei Tutorial</option><option value="program" ${x.type === 'program' ? 'selected' : ''}>Programma</option></select></div>
      <div class="f"><label>Quale</label>${x.type === 'tutorials' ? `<select data-rb="extras.${k}.ref"><option value=""></option>${cats.map((c) => `<option ${x.ref === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>` : x.type === 'program' ? `<select data-rb="extras.${k}.ref"><option value=""></option>${S.programs.filter((p) => p.published && !p.clientId).map((p) => `<option value="${p.id}" ${x.ref === p.id ? 'selected' : ''}>${esc(p.title)}</option>`).join('')}</select>` : '<div class="muted small">scegli prima il tipo</div>'}</div></div>`; };
    body = `<div class="panel"><div class="muted small">Le 2 giornate extra facoltative puntano a playlist che esistono già nell'app. Finché non colleghi il conditioning, il membro vede "in arrivo".</div>
      <div class="h2">Conditioning, cardio e addome</div>${ref('conditioning')}<div class="h2">Mobilità</div>${ref('mobility')}<div class="muted small">La corsa leggera non ha bisogno di link.</div>${save}</div>`;
  }
  return `<div class="ptitle"><div class="h1" style="margin:0">REBUILD</div></div>${tabs}${body}`;
}
const rbDemoLabel = (k, R) => { const [ex, v, m] = k.split('.'), E = R.ex[ex]; if (ex === 'carry') return `Carry · ${v === 'walk' ? 'camminata' : 'marcia sul posto'} · ${m === 'double' ? '2 kettlebell (farmer)' : '1 kettlebell (suitcase)'}`; if (ex === 'row') return `Rematore (${v === 'double' ? '2 kettlebell' : '1 kettlebell'})`; if (!E) return k; return `${E.name}${v ? ` · ${E.v?.[v] || E.byMode?.[v] || (v === 'double' ? '2 kettlebell' : v === 'single' ? '1 kettlebell' : v)}` : ''}`; };
// PROGRAMMI SINGOLI (shop.js): prodotti con Payment Link di Stripe, acquirenti, accesso a mano
// INVITA E VINCI (referral.js): richieste dei premi, punti, classifica
function invitaView() {
  const D = S.inv;
  if (!D) return '<div class="panel muted">Carico…</div>';
  const fr = (l) => l.map((f) => `<div class="small muted">${esc(f.name)}${f.plan ? ` · ${f.plan}` : ''}${f.amount ? ` · pagato ${String(f.amount).replace('.', ',')} €` : ''} · ${f.state === 'no' ? 'annullato' : `${f.pts > 0 ? '+' : ''}${f.pts} punti${f.state === 'wait' ? ` (validi dal ${fmtDate(f.due)})` : ''}`}</div>`).join('');
  const PAY = { stripe: D.auto ? 'Paga con Stripe: se approvi, il prossimo pagamento si sposta in avanti da solo.' : '⚠️ Paga con Stripe: se approvi allungo l\'accesso nell\'app, ma il prossimo pagamento lo devi spostare tu su Stripe (Clienti → abbonamento → Aggiorna → periodo di prova fino alla nuova data), altrimenti paga lo stesso.', kalos: '⚠️ Paga con Kalos: se approvi allungo l\'accesso nell\'app, ma il rinnovo su Kalos lo devi fermare tu.', none: 'Nessun rinnovo automatico: se approvi, i mesi si sommano alla sua scadenza.' };
  const num = (k, v) => `<input type="number" data-inv="${k}" value="${v}" style="width:90px">`;
  return `<div class="panel"><div class="ptitle"><div class="h2" style="margin:0">🎁 Invita e vinci</div><span style="flex:1"></span><span class="pill ${D.on ? 'ok' : ''}">${D.on ? 'Acceso' : 'Spento: lo vedi solo tu'}</span><button class="btn ${D.on ? '' : 'primary'}" data-act="inv-on">${D.on ? 'Spegni' : 'Accendi per tutti'}</button></div>
    <div class="muted small">Ogni abbonato ha il suo link. Quando un amico arrivato da lì paga il primo abbonamento con Stripe, chi l'ha invitato prende i punti (validi dopo ${D.wait} giorni, una volta sola per amico).</div>
    <div class="h2">Premi da dare (${D.open.length})</div>
    ${D.open.map((q) => `<div class="card" style="margin-top:10px;border-color:var(--accent)"><b>${esc(q.name || '?')}</b> <span class="muted small">${esc(q.email || '')}</span><div style="margin:6px 0"><b>${q.title}</b> · ${q.pts} punti · chiesto il ${fmtDate(q.at)}</div>
      <div class="small">${PAY[q.pay]}</div><div class="small muted">Accesso fino al ${q.until ? fmtDate(q.until) : '—'} · dopo gli restano ${q.left} punti</div><div style="margin-top:8px"><b class="small">Amici che ha portato</b>${fr(q.friends)}</div>
      <div class="row" style="gap:8px;margin-top:12px"><button class="btn" data-act="inv-no" data-id="${q.id}">Rifiuta (punti restituiti)</button><button class="btn primary" data-act="inv-ok" data-id="${q.id}">Approva</button></div></div>`).join('') || '<div class="muted small">Nessuna richiesta.</div>'}
    <div class="h2">Chi porta di più</div>
    ${D.top.map((t, i) => `<details class="card" style="margin-top:8px"><summary><b>${i + 1}. ${esc(t.name)}</b> <span class="muted small">${t.signed} iscritti · ${t.paid} abbonati · ${t.points} punti · codice ${esc(t.code)}</span></summary>${fr(t.friends)}</details>`).join('') || '<div class="muted small">Ancora nessuno.</div>'}
    <div class="h2">Punti e premi</div><div class="card"><div class="grid2">${[['m', 'Amico col mensile'], ['s', 'Amico coi 6 mesi'], ['y', 'Amico con l\'annuale']].map(([k, l]) => `<div class="f"><label>${l}</label>${num('points.' + k, D.points[k])}</div>`).join('')}${D.prizes.map((p) => `<div class="f"><label>Punti per ${p.months === 1 ? '1 mese' : p.months === 12 ? '1 anno' : p.months + ' mesi'} gratis</label>${num('prizes.' + p.id, p.pts)}</div>`).join('')}</div><button class="btn primary" data-act="inv-save">Salva</button></div>
    <div class="h2">Dai o togli punti a mano</div><div class="card"><div class="muted small">Per esempio se l'amico ha pagato fuori da Stripe. Con il meno davanti li togli.</div><div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px"><input id="invem" type="email" placeholder="email del membro" style="flex:1;min-width:200px"><input id="invpt" type="number" placeholder="punti" style="width:100px"><input id="invnt" type="text" placeholder="motivo (lo vede anche lui)" style="flex:1;min-width:160px"><button class="btn primary" data-act="inv-pts">Aggiungi</button></div></div>
    ${D.past.length ? `<div class="h2">Già gestite</div>${D.past.map((q) => `<div class="small" style="padding:6px 0;border-bottom:1px solid var(--line)"><b>${esc(q.name || 'Ex membro')}</b> · ${q.title} · ${q.status === 'ok' ? `dato il ${fmtDate(q.doneAt)}${q.next ? `, prossimo pagamento ${fmtDate(q.next)}` : ''}${q.how === 'mano' ? ' · rinnovo da spostare a mano' : ''}` : `rifiutato il ${fmtDate(q.doneAt)}`}</div>`).join('')}` : ''}</div>`;
}
function shopView() {
  const D = S.shop;
  if (!D) return '<div class="panel muted">Carico i programmi singoli…</div>';
  const tit = (pid) => D.products.find((p) => p.id === pid)?.title || pid;
  const inp = (p, k, ph = '') => `<input type="text" data-sh="${p.id}.${k}" value="${esc(p[k] || '')}" placeholder="${esc(ph)}">`;
  const pend = Object.entries(D.pending).flatMap(([em, l]) => l.map((x) => ({ email: em, ...x })));
  return `<div class="panel"><div class="ptitle"><div class="h2" style="margin:0">🛒 Programmi singoli</div><span style="flex:1"></span><a class="sbtn" href="${APP}/programmi" target="_blank">Apri la pagina ↗</a></div>
    <div class="muted small">Si comprano una volta da <b>app.un-member.com/programmi</b> e restano nell'area personale di chi li compra (separata dall'app). Si paga con un Payment Link di Stripe: appena Stripe conferma, l'accesso si attiva da solo e parte l'email.</div>
    <div class="card small" style="margin-top:10px;${D.webhook ? '' : 'border-color:var(--accent)'}">${D.webhook ? '✅ Collegamento con Stripe attivo' : `⚠️ Collegamento con Stripe da fare: in Stripe → Sviluppatori → Webhook aggiungi l'indirizzo <code>${esc(D.webhookUrl)}</code> con l'evento <code>checkout.session.completed</code>, poi la chiave di firma (whsec_…) va su Render come STRIPE_WEBHOOK_SECRET.`}</div>
    ${D.products.map((p) => `<div class="card" style="margin-top:14px"><div class="ptitle"><div class="h2" style="margin:0">${esc(p.title)}</div><span class="pill ${p.status === 'published' ? 'ok' : ''}">${p.status === 'published' ? 'In vendita' : p.status === 'soon' ? 'Coming soon' : 'Bozza'}</span></div>
      <div class="grid2"><div class="f"><label>Titolo</label>${inp(p, 'title')}</div><div class="f"><label>Sottotitolo</label>${inp(p, 'sub')}</div>
        <div class="f"><label>Prezzo (€, solo da mostrare: quello vero è nel link di Stripe)</label>${inp(p, 'price', 'es. 50')}</div>
        <div class="f"><label>Prezzo pieno barrato (facoltativo, per gli sconti)</label>${inp(p, 'was', 'es. 80')}</div>
        <div class="f"><label>Payment Link di Stripe</label>${inp(p, 'link', 'https://buy.stripe.com/…')}</div>
        <div class="f"><label>ID del Payment Link (plink_…, facoltativo)</label>${inp(p, 'linkId', 'plink_…')}</div>
        <div class="f"><label>Video di presentazione (facoltativo)</label>${inp(p, 'video', 'link YouTube o mp4')}</div></div>
      <div class="f"><label>Descrizione</label><textarea data-sh="${p.id}.desc" rows="5">${esc(p.desc || '')}</textarea></div>
      <div class="f"><label>Stato</label><select data-sh="${p.id}.status"><option value="draft" ${!p.status || p.status === 'draft' ? 'selected' : ''}>Bozza (lo vedi solo tu)</option><option value="soon" ${p.status === 'soon' ? 'selected' : ''}>Coming soon (si vede, non si compra)</option><option value="published" ${p.status === 'published' ? 'selected' : ''}>In vendita</option></select></div>
      <div class="row" style="margin-top:10px"><button class="btn primary" data-act="sh-save" data-id="${p.id}">Salva</button></div></div>`).join('')}
    ${D.products.filter((p) => (D.notify?.[p.id] || []).length).map((p) => `<div class="card" style="margin-top:14px"><div class="h2" style="margin:0 0 8px">📩 Da avvisare quando esce ${esc(p.title)} (${D.notify[p.id].length})</div>
      <div class="muted small">Hanno lasciato l'email nella pagina Coming soon. Copiale e mandagli il link il giorno del lancio.</div>
      <textarea readonly rows="3" style="width:100%;margin-top:8px">${esc(D.notify[p.id].map((x) => x.email).join(', '))}</textarea></div>`).join('')}
    <div class="card" style="margin-top:14px"><div class="h2" style="margin:0 0 8px">Dai un programma a mano</div><div class="muted small">Per chi ha pagato in un altro modo o per un regalo. Se non ha l'account lo crea con questa email.</div>
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px"><input id="shem" type="email" placeholder="email" style="flex:1;min-width:200px"><select id="shpid">${D.products.map((p) => `<option value="${p.id}">${esc(p.title)}</option>`).join('')}</select><button class="btn primary" data-act="sh-grant">Dai accesso</button></div></div>
    <div class="card" style="margin-top:14px"><div class="h2" style="margin:0 0 8px">Chi li ha comprati (${D.buyers.length + pend.length})</div>
      ${D.buyers.map((b) => Object.entries(b.owned).map(([pid, o]) => `<div class="row small" style="gap:8px;padding:6px 0;border-bottom:1px solid var(--line)"><span style="flex:1"><b>${esc(b.name)}</b> · ${esc(b.email)}<br><span class="muted">${esc(tit(pid))} · dal ${esc(o.at)} · ${esc(o.src)} · ${b.done[pid] || 0} sedute fatte</span></span><button class="sbtn" data-act="sh-revoke" data-email="${esc(b.email)}" data-pid="${pid}">Togli</button></div>`).join('')).join('')}
      ${pend.map((x) => `<div class="row small" style="gap:8px;padding:6px 0;border-bottom:1px solid var(--line)"><span style="flex:1">${esc(x.email)}<br><span class="muted">${esc(tit(x.pid))} · pagato il ${esc(x.at)} · non ha ancora creato la password</span></span><button class="sbtn" data-act="sh-revoke" data-email="${esc(x.email)}" data-pid="${x.pid}">Togli</button></div>`).join('')}
      ${D.buyers.length + pend.length ? '' : '<div class="muted small">Ancora nessuno.</div>'}</div>
    <div class="muted small" style="margin-top:10px">Casella obbligatoria prima di pagare: «${esc(D.consent)}» (salvata con data e ora). Avviso: «${esc(D.notice)}»</div></div>`;
}
// KETTLEBELL FOUNDATIONS (foundations.js): nome, pubblicazione, demo da confermare, spiegazioni, riscaldamento/defaticamento, extra
function kbfView() {
  const K = S.kbf;
  if (!K) return '<div class="panel muted">Carico KETTLEBELL FOUNDATIONS…</div>';
  const sub = S.kbSub || 'stato', m = K.missing;
  const tabs = `<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:14px">${[['stato', '📋 Stato'], ['demo', `🎬 Demo (${m.demos.length} mancanti, ${m.unconfirmed.length} da confermare)`], ['video', `🎥 Spiegazioni (${m.videos.length} mancanti)`], ['risc', `🔥 Riscaldamento e defaticamento${m.warm || m.cool ? ' ⚠️' : ''}`], ['extra', '➕ Extra']].map(([k, l]) => `<button class="sbtn ${sub === k ? 'acc' : ''}" data-act="kb-sub" data-v="${k}">${l}</button>`).join('')}</div>`;
  const save = `<div class="savebar"><button class="btn primary" data-act="kb-save">${S.kbDirty ? '● ' : ''}Salva</button></div>`;
  const ut = { total: '', side: ' per lato', leg: ' per gamba', alt: ' totali alternate', combo: '' };
  let body = '';
  if (sub === 'stato') {
    body = `<div class="panel"><div class="grid2"><div class="f"><label>Nome (si può cambiare: dati e id interno restano)</label><input data-kb="title" value="${esc(K.title)}"></div><div class="f"><label>Sottotitolo</label><input data-kb="subtitle" value="${esc(K.subtitle)}"></div></div>
      <label class="chk"><input type="checkbox" data-kb="published" ${K.published ? 'checked' : ''}> Pubblicato (lo vedono i membri con l'accesso). Senza spunta lo vedete solo tu e il coach.</label>
      <div class="muted small">Si pubblica solo quando tutte le demo hanno il video e sono confermate, e il riscaldamento e il defaticamento sono scritti. Id interno: <code>kbf</code> · versione del programma ${K.version} · ${K.total} sedute.</div>
      <div class="h2">Cosa manca</div>
      <div class="small"><b>Demo senza video (${m.demos.length}):</b> ${m.demos.map((k) => `<span class="pill" style="margin:2px">${esc(K.demoKeys.find((d) => d.key === k)?.label || k)}</span>`).join('') || 'nessuna'}</div>
      <div class="small" style="margin-top:6px"><b>Demo proposte da confermare (${m.unconfirmed.length}):</b> scheda Demo.</div>
      <div class="small" style="margin-top:6px"><b>Spiegazioni mancanti:</b> ${m.videos.length} su ${K.slots.length}${m.warm ? ' · <b>riscaldamento da completare</b>' : ''}${m.cool ? ' · <b>defaticamento da completare</b>' : ''}${m.cardio ? ' · cardio leggero non collegato' : ''}</div>
      <div class="h2">La scheda (versione ${K.version})</div>
      ${K.plan.map((g) => `<div class="block"><b>${esc(g.title)}</b>${['A', 'B'].map((wk) => `<div class="small" style="margin-top:4px"><b>Workout ${wk}</b> · ${g[wk].tech.length ? `tecnica: ${esc(g[wk].tech.join(', '))} · ` : ''}circuito: ${g[wk].circ.map((x) => `${esc(x.name)} ${x.parts ? `${x.parts.clean} clean + ${x.parts.pp} push press per lato` : x.reps === 'half' ? '50% del massimo' : `${x.reps}${ut[x.unit]}`}`).join(' · ')}</div>`).join('')}</div>`).join('')}
      <div class="muted small">I numeri della scheda sono nel codice (foundations.js): se li vuoi cambiare dimmelo, così le sedute già fatte tengono la loro versione.</div>
      <div class="h2">Chi lo sta facendo (${K.users.length})</div>${K.users.length ? `<table class="tbl"><tr><th>Nome</th><th>Ciclo</th><th>Stato</th><th>Kg</th><th>Sedute</th><th>Prossima</th></tr>${K.users.map((u) => `<tr><td>${esc(u.name)}</td><td>${u.cycle}</td><td>${{ active: 'attivo', paused: 'in pausa', closed: 'chiuso' }[u.status] || u.status}</td><td>${u.kg}</td><td>${u.done}/36</td><td>${u.next ? `sett. ${u.next.replace(':', ' · seduta ')}` : 'finito'}</td></tr>`).join('')}</table>` : '<div class="muted small">Nessuno ancora.</div>'}${save}</div>`;
  } else if (sub === 'demo') {
    body = `<div class="panel"><div class="muted small">Video "come si esegue" per ogni esercizio e variante. Le proposte le ho scelte dai nomi della libreria: <b>nessuna è verificata</b> finché non spunti "Confermo" (deve essere proprio quella variante: due mani ≠ due kettlebell, clean da terra ≠ dallo swing, rematore ≠ split row ≠ ballistic row…).</div>
      ${K.demoKeys.map((d) => { const x = K.demos[d.key] || {}; return `<div class="row" style="gap:8px;align-items:center;margin:6px 0;flex-wrap:wrap"><span style="min-width:230px;font-size:13px">${!d.hasVideo ? '⚠️' : x.ok ? '✅' : '❔'} ${esc(d.label)}</span>
        <div style="flex:1;min-width:220px">${exPick(`data-kbd="${d.key}"`, x.id || '', '— nessuna demo —')}</div><label class="small"><input type="checkbox" data-kbok="${d.key}" ${x.ok ? 'checked' : ''} ${x.id ? '' : 'disabled'}> Confermo</label></div>`; }).join('')}${save}</div>`;
  } else if (sub === 'video') {
    body = `<div class="panel"><div class="muted small">Spiegazioni (diverse dalle demo). Link YouTube/Vimeo/Drive oppure carica il video. Guardarle non fa mai partire il timer.</div>
      ${K.slots.map((x) => { const v = K.videos[x.key] || {}; return `<div class="row" style="gap:8px;align-items:center;margin:6px 0;flex-wrap:wrap"><span style="min-width:230px;font-size:13px">${v.url ? '✅' : '⚠️'} ${esc(x.label)}</span>
        <input data-kbv="${x.key}" value="${esc(v.url || '')}" placeholder="https://youtu.be/…" style="flex:1;min-width:200px"><input type="file" accept="video/*" data-upload="kbv:${x.key}" style="max-width:200px"></div>`; }).join('')}${save}</div>`;
  } else if (sub === 'risc') {
    const list = (k, t) => `<div class="h2">${t}</div>${K[k].length ? '' : '<div class="muted small">Vuoto: il membro vede "da completare" e fa il suo abituale (non conta nei 30 minuti).</div>'}
      ${K[k].map((x, i) => `<div class="row" style="gap:8px;align-items:center;margin:6px 0;flex-wrap:wrap"><input data-kb="${k}.${i}.name" value="${esc(x.name)}" placeholder="esercizio" style="width:180px"><input data-kb="${k}.${i}.how" value="${esc(x.how)}" placeholder="indicazioni (es. 30 secondi per lato)" style="flex:1;min-width:180px">
        <div style="min-width:200px">${exPick(`data-kb="${k}.${i}.demo"`, x.demo || '', '— demo —')}</div><button class="sbtn" data-act="kb-rm" data-path="${k}.${i}">✕</button></div>`).join('')}
      <button class="sbtn" data-act="kb-add" data-path="${k}">+ Aggiungi</button>`;
    body = `<div class="panel"><div class="muted small">Scrivili tu: non li ho copiati da REBUILD e non ho inventato niente. Finché sono vuoti il programma non si può pubblicare.</div>${list('warm', 'Riscaldamento')}${list('cool', 'Defaticamento')}${save}</div>`;
  } else {
    const cats = [...new Set(S.tutorials.map((t) => t.category).filter(Boolean))];
    const ref = (k) => { const x = K.extras[k] || {}; return `<div class="grid2"><div class="f"><label>Tipo</label><select data-kb="extras.${k}.type"><option value="">— non collegato —</option><option value="tutorials" ${x.type === 'tutorials' ? 'selected' : ''}>Area dei Tutorial</option><option value="program" ${x.type === 'program' ? 'selected' : ''}>Programma</option></select></div>
      <div class="f"><label>Quale</label>${x.type === 'tutorials' ? `<select data-kb="extras.${k}.ref"><option value=""></option>${cats.map((c) => `<option ${x.ref === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>` : x.type === 'program' ? `<select data-kb="extras.${k}.ref"><option value=""></option>${S.programs.filter((p) => p.published && !p.clientId).map((p) => `<option value="${p.id}" ${x.ref === p.id ? 'selected' : ''}>${esc(p.title)}</option>`).join('')}</select>` : '<div class="muted small">scegli prima il tipo</div>'}</div></div>`; };
    body = `<div class="panel"><div class="muted small">Le 2 giornate extra facoltative puntano a playlist che esistono già. Non fanno avanzare il programma.</div><div class="h2">Mobilità</div>${ref('mobility')}<div class="h2">Cardio leggero o camminata</div><div class="muted small">Non serve un link: camminata, bici o simili a ritmo di conversazione. Se vuoi puoi collegare comunque una playlist.</div>${ref('cardio')}${save}</div>`;
  }
  return `<div class="ptitle"><div class="h1" style="margin:0">${esc(K.title)}</div><span class="pill ${K.published ? 'ok' : ''}">${K.published ? 'Pubblicato' : 'Bozza · solo staff'}</span></div>${tabs}${body}`;
}
function academyView() {
  const A = S.acad;
  if (!A) return '<div class="panel muted">Carico l\'Academy…</div>';
  const sub = S.acSub || 'corsi';
  const tabs = `<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:14px">${[['corsi', '📚 Corsi'], ['live', '🔴 Live'], ['iscritti', `👥 Iscritti (${A.members.filter((m) => m.active).length})`], ['piani', '💶 Piani']].map(([k, l]) => `<button class="sbtn ${sub === k ? 'acc' : ''}" data-act="ac-sub" data-k="${k}">${l}</button>`).join('')}
    <span style="flex:1"></span><a class="sbtn" href="${ACADEMY_URL}" target="_blank">Apri UN-ACADEMY ↗</a></div>`;
  const save = (txt = 'Salva') => `<div class="savebar"><button class="btn primary" data-act="ac-save">${S.acDirty ? '● ' : ''}${txt}</button></div>`;
  let body = '';
  if (sub === 'corsi') {
    const ci = A.courses.findIndex((c) => c.id === S.acCourse), c = A.courses[ci];
    body = `<div class="cols ${c ? 'has-sel' : ''}"><div class="side"><button class="btn primary add" data-act="ac-cnew">+ Nuovo corso</button>
      ${AC_AREAS.concat([...new Set(A.courses.map((x) => x.area))].filter((a) => a && !AC_AREAS.includes(a))).map((ar) => { const l = A.courses.filter((x) => (x.area || AC_AREAS[0]) === ar); return l.length ? `<div class="lbl2" style="margin:12px 4px 6px">${esc(ar)}</div>${l.map((x) => `<button class="it ${x.id === S.acCourse ? 'on' : ''}" data-act="ac-copen" data-id="${x.id}"><div><div style="font-weight:800">${esc(x.title)}</div><div class="meta">${x.published ? '● Pubblicato' : '○ Bozza'} · ${(x.modules || []).length} moduli · ${(x.modules || []).reduce((n, m) => n + (m.lessons || []).length, 0)} lezioni</div></div></button>`).join('')}` : ''; }).join('')}
      ${A.courses.length ? '' : '<div class="muted small" style="padding:8px">Nessun corso ancora.</div>'}</div>
      <div class="panel">${c ? `<button class="sbtn mback" data-act="ac-cback">‹ Torna all'elenco</button>
        <div class="ptitle"><div class="h2" style="margin:0">${esc(c.title)}</div><span class="pill ${c.published ? 'ok' : ''}">${c.published ? 'Pubblicato' : 'Bozza'}</span></div>
        <div class="grid2"><div class="f"><label>Titolo</label>${abIn(`courses.${ci}.title`, c.title)}</div>
          <div class="f"><label>Area</label><input type="text" list="acareas" data-ab="courses.${ci}.area" value="${esc(c.area || '')}"><datalist id="acareas">${AC_AREAS.map((a) => `<option value="${esc(a)}">`).join('')}</datalist></div>
          <div class="f"><label>Disegno copertina</label><select data-ab="courses.${ci}.icon">${AC_ICONS.map(([v, l]) => `<option value="${v}" ${c.icon === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="f"><label>Colore copertina</label><select data-ab="courses.${ci}.color">${AC_COLORS.map(([v, l]) => `<option value="${v}" ${c.color === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="f"><label>Ordine (più basso = prima)</label>${abIn(`courses.${ci}.order`, c.order, '1', 'number')}</div></div>
        <div class="f"><label>Descrizione breve</label><textarea data-ab="courses.${ci}.desc" rows="2">${esc(c.desc || '')}</textarea></div>
        <label class="chk"><input type="checkbox" data-ab="courses.${ci}.published" ${c.published ? 'checked' : ''}> Pubblicato (lo vedono gli iscritti)</label>
        <div class="row" style="margin-top:22px;align-items:center"><div class="h2" style="margin:0;flex:1">Moduli e lezioni</div></div>
        <div class="muted small" style="margin-bottom:8px">Il video della lezione: link di YouTube (meglio "non in elenco"), Vimeo o Google Drive.</div>
        ${(c.modules || []).map((m, mi) => { const P = `courses.${ci}.modules.${mi}`, open = S.acOpen?.[m.id] ?? true; return `<div class="phase ${open ? 'open' : ''}"><div class="phd" data-act="ac-mtoggle" data-id="${m.id}"><span class="caret">${open ? '▾' : '▸'}</span><span class="pill accent">Modulo ${mi + 1}</span>
            ${open ? `<input type="text" style="flex:1;min-width:140px" data-ab="${P}.title" value="${esc(m.title)}" placeholder="Nome del modulo">${acMover(P)}` : `<b style="flex:1">${esc(m.title)}</b><span class="muted small">${(m.lessons || []).length} lezioni</span>`}</div>
          ${open ? `${(m.lessons || []).map((l, li) => { const L = `${P}.lessons.${li}`; return `<div class="block"><div class="bhd"><b>Lezione ${li + 1}</b><span style="flex:1"></span>${acMover(L)}</div>
            <div class="grid2"><div class="f"><label>Titolo</label>${abIn(`${L}.title`, l.title)}</div><div class="f"><label>Video (link)</label>${abIn(`${L}.video`, l.video, 'https://youtu.be/…')}</div><div class="f"><label>Minuti</label>${abIn(`${L}.min`, l.min, 'es. 12')}</div></div>
            <div class="f"><label>Testo della lezione</label><textarea data-ab="${L}.text" rows="3" placeholder="Punti chiave, progressioni, errori comuni…">${esc(l.text || '')}</textarea></div></div>`; }).join('')}
          <button class="sbtn" style="margin-top:8px" data-act="ac-ladd" data-path="${P}">+ Lezione</button>` : ''}</div>`; }).join('')}
        <button class="sbtn acc" style="margin-top:10px" data-act="ac-madd" data-path="courses.${ci}">+ Modulo</button>
        <div class="savebar"><button class="sbtn danger" data-act="ac-rm" data-path="courses.${ci}">Elimina corso</button><button class="btn primary" data-act="ac-save">${S.acDirty ? '● ' : ''}Salva</button></div>`
      : '<div class="muted">Scegli un corso o creane uno nuovo. Struttura: corso → moduli → lezioni (video + testo).</div>'}</div></div>`;
  } else if (sub === 'live') {
    body = `<div class="panel"><div class="muted small" style="margin-bottom:10px">Le live si fanno su YouTube (in diretta "non in elenco") o Zoom: metti il link e gli iscritti lo trovano in Live e nella Community. Dopo 3 ore dall'inizio spariscono: la registrazione mettila come lezione in un corso.</div>
      ${A.lives.map((l, i) => `<div class="block"><div class="bhd"><b>${esc(l.title || 'Live')}</b><span style="flex:1"></span>${acMover(`lives.${i}`)}</div><div class="grid2"><div class="f"><label>Titolo</label>${abIn(`lives.${i}.title`, l.title)}</div><div class="f"><label>Giorno e ora</label><input type="datetime-local" data-ab-at="${i}" value="${esc(l.at ? new Date(l.at).toLocaleString('sv-SE').slice(0, 16).replace(' ', 'T') : '')}"></div><div class="f"><label>Link (YouTube o Zoom)</label>${abIn(`lives.${i}.url`, l.url, 'https://…')}</div><div class="f"><label>Nota</label>${abIn(`lives.${i}.desc`, l.desc, 'es. domande e risposte')}</div></div></div>`).join('') || '<div class="muted">Nessuna live in programma.</div>'}
      <button class="sbtn acc" style="margin-top:10px" data-act="ac-live">+ Live</button>${save()}</div>`;
  } else if (sub === 'iscritti') {
    body = `<div class="panel"><div class="h2" style="margin-top:0">Dai l'accesso</div><div class="muted small" style="margin-bottom:8px">Dopo il pagamento: metti l'email con cui ha pagato. Se ha già un account (anche quello dell'app) l'accesso parte subito, altrimenti si attiva quando crea l'account su UN-ACADEMY con quella email. Se è già iscritto, il tempo si aggiunge.</div>
      <div class="grid2"><div class="f"><label>Email</label><input type="text" id="acem" placeholder="email@esempio.it"></div><div class="f"><label>Piano</label><select id="acplan"><option value="academy">Academy</option><option value="mentor">Academy + Mentorship</option></select></div><div class="f"><label>Durata</label><select id="acmonths"><option value="12">1 anno</option><option value="3">3 mesi</option><option value="6">6 mesi</option><option value="24">2 anni</option></select></div></div>
      <button class="btn primary" data-act="ac-grant">Dai l'accesso</button>
      <div class="h2" style="margin-top:22px">Iscritti</div>
      ${A.members.length ? `<div style="overflow-x:auto"><table class="tbl"><tr><th>Nome</th><th>Email</th><th>Piano</th><th>Fino al</th><th>Lezioni fatte</th><th></th></tr>${A.members.map((m) => `<tr><td>${esc(m.name)}${m.onlyAcademy ? ' <span class="muted small">(solo Academy)</span>' : ''}</td><td>${esc(m.email)}</td><td>${m.plan === 'mentor' ? 'Mentorship' : 'Academy'}</td><td><span class="st ${m.active ? 'ok' : 'expired'}">${esc(fmtDate(m.until))}</span></td><td>${m.done}</td><td><button class="sbtn ghost danger" data-act="ac-revoke" data-email="${esc(m.email)}">Togli</button></td></tr>`).join('')}</table></div>` : '<div class="muted">Ancora nessun iscritto.</div>'}
      ${A.pending.length ? `<div class="h2" style="margin-top:22px">In attesa che creino l'account</div>${A.pending.map((p) => `<div class="row" style="gap:10px;align-items:center;margin-bottom:6px"><b>${esc(p.email)}</b><span class="muted small">${p.plan === 'mentor' ? 'Mentorship' : 'Academy'} fino al ${esc(fmtDate(p.until))}</span><button class="sbtn ghost danger" data-act="ac-revoke" data-email="${esc(p.email)}">Togli</button></div>`).join('')}` : ''}</div>`;
  } else {
    const pl = (k, t) => `<div class="panel" style="margin-bottom:12px"><div class="h2" style="margin-top:0">${t}</div><div class="grid2"><div class="f"><label>Prezzo (€)</label>${abIn(`plans.${k}.price`, A.plans[k]?.price, 'vuoto = "su richiesta"')}</div><div class="f"><label>Periodo</label>${abIn(`plans.${k}.period`, A.plans[k]?.period)}</div><div class="f"><label>Link di pagamento</label>${abIn(`plans.${k}.url`, A.plans[k]?.url, 'https://buy.stripe.com/…')}</div></div></div>`;
    body = `${pl('academy', 'Academy')}${pl('mentor', 'Academy + Mentorship')}<div class="muted small">Il pagamento resta fuori (link Stripe o PayPal): dopo il pagamento dai l'accesso da "Iscritti".</div>${save()}`;
  }
  const gate = `<div class="panel" style="margin-bottom:14px;border:1px solid ${A.open ? 'var(--ok)' : 'var(--accent)'}"><label class="chk"><input type="checkbox" data-act="ac-open" ${A.open ? 'checked' : ''}> ${A.open ? 'UN-ACADEMY è <b>aperta</b>: gli iscritti entrano e chi apre il sito vede piani e presentazione.' : 'UN-ACADEMY è <b>chiusa</b>: la vedi solo tu (entra con il tuo account). Gli altri vedono "apre a breve".'}</label></div>`;
  return `<div class="h2" style="margin-top:0">🏛️ UN-ACADEMY</div>${gate}${tabs}${body}`;
}

function staffView() {
  return `<div class="cols two">
    <div class="panel"><div class="h2" style="margin-top:0">Staff</div>
      <div class="muted small" style="margin-bottom:12px">I delegati entrano in /admin con email e password e vedono solo la sezione Membri: attivano gli abbonamenti, pre-attivano le email e impostano calorie e macro. Non possono toccare programmi, esercizi o impostazioni, né eliminare membri.</div>
      ${S.staff.map((x) => `<div class="row" style="justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--line)"><div><b>${esc(x.name)}</b><div class="muted small">${esc(x.email)} · dal ${fmtDate(x.created)}</div></div><button class="sbtn ghost danger" data-act="staff-del" data-id="${x.id}">Rimuovi</button></div>`).join('') || '<div class="muted">Nessun delegato.</div>'}
    </div>
    <form class="panel" id="stf"><div class="h2" style="margin-top:0">Nuovo delegato</div>
      <div class="f"><label>Nome</label><input type="text" name="name"></div>
      <div class="f"><label>Email</label><input type="text" name="email"></div>
      <div class="f"><label>Password (min. 8 caratteri)</label><input type="text" name="password"></div>
      <button class="btn primary block">Crea accesso</button></form></div>`;
}

function settingsView() {
  const st = S.settings;
  return `<div class="panel" style="max-width:620px">
    <div class="f"><label>Nome dell'app</label><input type="text" data-set="appName" value="${esc(st.appName)}"></div>
    <div class="f"><label>Frase sotto il logo</label><input type="text" data-set="tagline" value="${esc(st.tagline)}"></div>
    <div class="f"><label>"Cosa dicono di noi" (landing /scopri): una recensione per riga, nome | frase</label><textarea data-set="reviewsText" rows="6" placeholder="Alessandro B. | Trovo l'app fantastica, chiara ed esaustiva.">${esc(st.reviewsText || '')}</textarea>
      <div class="muted small">Solo frasi vere, con l'ok della persona. Vuoto = la sezione non si vede.</div></div>
    <div class="f"><label>Link al sito per comprare l'abbonamento</label><input type="text" data-set="shopUrl" value="${esc(st.shopUrl)}" placeholder="https://tuosito.it/abbonamento">
      <div class="muted small">Ci arriva chi tocca "Abbonati": dalla prova gratuita, dagli allenamenti bloccati e dal profilo.</div></div>
    <div class="f"><label>Link "Gestisci abbonamento" di Stripe (portale clienti)</label><input type="text" data-set="stripePortal" value="${esc(st.stripePortal || '')}" placeholder="https://billing.stripe.com/p/login/…">
      <div class="muted small">Chi paga con Stripe lo trova nel Profilo per cambiare carta o disdire. Stripe → Impostazioni → Portale clienti.</div></div>
    <div class="f" style="border:1px solid var(--line);border-radius:12px;padding:12px"><label>Piani di abbonamento</label>
      <div class="muted small">Il membro tocca un piano e si apre direttamente il link di pagamento. Si vedono solo i piani con il link compilato.</div>
      ${(st.plans || []).map((x, i) => `<div class="urow" style="margin-top:8px"><div class="grid2">
        <div class="f"><label>Nome del piano</label><input type="text" data-plan="${i}.title" value="${esc(x.title)}"></div>
        <div class="f"><label>Prezzo</label><input type="text" data-plan="${i}.price" value="${esc(x.price)}" placeholder="es. 30 €"></div>
        <div class="f"><label>Periodo</label><input type="text" data-plan="${i}.period" value="${esc(x.period)}" placeholder="al mese / all'anno"></div>
        <div class="f"><label>Nota (opzionale)</label><input type="text" data-plan="${i}.note" value="${esc(x.note)}"></div></div>
        <div class="f"><label>Link di pagamento</label><input type="text" data-plan="${i}.url" value="${esc(x.url)}" placeholder="https://…"></div>
        <div class="row" style="justify-content:space-between"><label class="chk"><input type="checkbox" data-plan="${i}.best" ${x.best ? 'checked' : ''}> Consigliato</label><button class="sbtn danger" data-act="plan-rm" data-i="${i}">Elimina</button></div></div>`).join('')}
      <button class="sbtn" style="margin-top:8px" data-act="plan-add">+ Aggiungi piano</button></div>
    <div class="f" style="border:1px solid var(--accent);border-radius:12px;padding:12px"><label>🏷️ Offerta a tempo (es. annuale a 199 €)</label>
      <div class="muted small">Tra le due date il piano scelto mostra il prezzo dell'offerta (con quello vecchio barrato) sulla landing e nell'app, col suo link di pagamento. Fuori dalle date sparisce da sola. Niente countdown finti: si vede solo "Offerta fino al …".</div>
      <label class="chk" style="margin-top:8px"><input type="checkbox" data-promo="on" ${st.promo?.on ? 'checked' : ''}> Offerta accesa</label>
      <div class="grid2"><div class="f"><label>Piano in offerta</label><select data-promo="plan">${(st.plans || []).map((x, i) => `<option value="${i}" ${Number(st.promo?.plan || 0) === i ? 'selected' : ''}>${esc(x.title || 'Piano ' + (i + 1))} (${esc(x.price || '')})</option>`).join('')}</select></div>
        <div class="f"><label>Prezzo in offerta</label><input type="text" data-promo="price" value="${esc(st.promo?.price || '')}" placeholder="es. 199 €"></div>
        <div class="f"><label>Dal</label><input type="date" data-promo="from" value="${esc(st.promo?.from || '')}"></div>
        <div class="f"><label>Al (compreso)</label><input type="date" data-promo="to" value="${esc(st.promo?.to || '')}"></div></div>
      <div class="f"><label>Link di pagamento dell'offerta</label><input type="text" data-promo="url" value="${esc(st.promo?.url || '')}" placeholder="https://… (vuoto = quello del piano)"></div>
      <div class="f"><label>Motivo (facoltativo, si vede accanto alla data)</label><input type="text" data-promo="label" value="${esc(st.promo?.label || '')}" placeholder="es. Offerta di Natale"></div>
      <div class="muted small">${(() => { const p = st.promo || {}, t = new Date().toISOString().slice(0, 10); return p.on && p.price && p.from && p.to ? (p.from <= t && t <= p.to ? '🟢 In corso adesso' : p.from > t ? '🕒 Programmata: parte il ' + p.from : '⚪ Finita il ' + p.to) : '⚪ Spenta'; })()} · ricordati di salvare in fondo.</div></div>
    <div class="f" style="border:1px solid var(--line);border-radius:12px;padding:12px"><label>📈 Meta Pixel (pubblicità)</label><input type="text" data-set="metaPixelId" value="${esc(st.metaPixelId || '')}" placeholder="ID del pixel, es. 1234567890">
      <div class="muted small">Parte solo per chi accetta i cookie sulla landing. Eventi: visita, click sui bottoni, iscrizione, inizio prova, acquisto. Per la Conversions API (server) serve anche la variabile META_CAPI_TOKEN su Render. Non mandiamo mai a Meta dati del corpo, foto o allenamenti.</div></div>
    <div class="f" style="border:1px solid var(--line);border-radius:12px;padding:12px"><label>Ritmo delle ripetizioni (EMOM e giri guidati)</label>
      <select id="pace">${[[1, 'Come nei video demo'], [1.15, '+15% più lento'], [1.25, '+25% più lento'], [1.35, '+35% più lento'], [1.5, '+50% più lento']].map(([v, l]) => `<option value="${v}" ${Number(st.paceFactor || 1) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div class="muted small">Vale per tutti gli esercizi a ripetizioni: es. 10 swing da 1 secondo durano 10 s "come nei video", 12,5 s con +25%. I video demo sono eseguiti a ritmo pulito; chi si allena con il peso e la fatica va più piano. Si applica subito, senza toccare i workout.</div></div>
    <div class="f" style="border:1px solid var(--line);border-radius:12px;padding:12px"><label>Zoom dei video degli esercizi</label>
      <select id="vzoom">${[[1, 'Nessuno (inquadratura intera)'], [1.1, '+10%'], [1.2, '+20%'], [1.3, '+30%'], [1.4, '+40%']].map(([v, l]) => `<option value="${v}" ${Number(st.videoZoom || 1.2) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div class="muted small">Ingrandisce i video orizzontali nel riquadro del player e nella scheda esercizio, tenendo i piedi in basso. Non tocca i file: si cambia quando vuoi.</div></div>
    <div class="f" style="border:1px solid var(--line);border-radius:12px;padding:12px"><label>Sblocco graduale delle settimane</label>
      <label class="chk"><input type="checkbox" data-set="dripWeeks" ${st.dripWeeks !== false ? 'checked' : ''}> Programmi base: una settimana nuova ogni 7 giorni da quando il membro inizia</label>
      <div class="muted small">Così chi si abbona un mese non può vedere (e fotografare) tutto il programma il primo giorno. Nei cicli si vedono sempre le settimane passate e quella in corso, mai quelle future.</div></div>
    <div class="f" style="border:1px solid var(--line);border-radius:12px;padding:12px"><label>Settimana di prova gratuita</label>
      <label class="chk"><input type="checkbox" data-set="trialEnabled" ${st.trialEnabled ? 'checked' : ''}> Attiva: chi si registra può provare gratis</label>
      <div class="grid2" style="margin-top:8px"><div class="f" style="margin:0"><label>Giorni di prova</label><input type="number" min="1" max="30" data-set="trialDays" value="${esc(st.trialDays ?? 7)}"></div></div>
      <div class="f" style="margin-top:8px"><label>Messaggio a fine prova</label><textarea data-set="trialEndText" rows="4">${esc(st.trialEndText || '')}</textarea></div>
      <div class="grid2"><div class="f"><label>Testo del tasto per abbonarsi</label><input type="text" data-set="shopLabel" value="${esc(st.shopLabel || '')}" placeholder="es. Fai il piano da 30 € al mese"></div>
        <div class="f"><label>Seconda app da scaricare (link, opzionale)</label><input type="text" data-set="extraAppUrl" value="${esc(st.extraAppUrl || '')}" placeholder="https://…"></div>
        <div class="f"><label>Testo del tasto seconda app</label><input type="text" data-set="extraAppLabel" value="${esc(st.extraAppLabel || '')}" placeholder="es. Scarica l'app per abbonamento e dieta"></div></div>
      <div class="muted small" style="margin-bottom:6px">Link da mandare per la prova: <b>${esc(APP)}/#/prova</b> <button class="sbtn" data-act="copy-trial">Copia</button></div>
      <div class="muted small">In prova si vede una sola settimana di ogni programma (la settimana 1, o la settimana in corso nei cicli): le altre compaiono con il lucchetto. Si può fare una sola volta per email. Alla fine compare il tasto per abbonarsi.</div></div>
    <div class="f" style="border:1px solid var(--line);border-radius:12px;padding:12px"><label>Video di benvenuto</label>
      <div class="f"><label>Titolo della schermata</label><input type="text" data-set="welcomeTitle" value="${esc(st.welcomeTitle || '')}" placeholder="Guarda il video di benvenuto"></div>
      <div class="f"><label>Carica il video (con audio)</label><input type="file" accept="video/*" data-upload="welcome"><div class="prog-bar"><i id="wbar"></i></div></div>
      ${st.welcomeVideo ? `<video src="${esc(st.welcomeVideo)}" controls playsinline style="width:180px;border-radius:10px;background:#000"></video><div><button class="sbtn danger" data-act="welcome-rm" style="margin-top:6px">Togli il video</button></div>` : ''}
      <div class="f" style="margin-top:8px"><label>…oppure un link (YouTube, Vimeo)</label><input type="text" data-set="welcomeUrl" value="${esc(st.welcomeUrl || '')}" placeholder="https://…"></div>
      <div class="muted small">Compare in Oggi a chi non l'ha ancora visto: sparisce quando lo guarda fino in fondo o lo chiude con ✕, e si può rivedere dal Profilo. Il video si attiva appena finisce di caricare. Se ne carichi uno nuovo, ricompare a tutti.</div></div>
    <div class="f" style="border:1px solid var(--line);border-radius:12px;padding:12px"><label>Email automatiche (dalla tua Gmail)</label>
      ${!S.mail ? '<div class="muted small">Carico…</div>' : `
      <div class="muted small">${S.mail.configured ? `Partono da <b>${esc(S.mail.from)}</b> · oggi inviate ${S.mail.today} su ${S.mail.cap} al giorno` : 'Da collegare: su Render aggiungi GMAIL_USER e GMAIL_APP_PASSWORD (la "password per le app" di Google).'}</div>
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px">
        <span class="muted small">Email della prova (2° giorno, 4° giorno, ultimo giorno) ogni mattina alle <select id="mhour">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === S.mail.hour ? 'selected' : ''}>${h}:00</option>`).join('')}</select></span>
        <button class="sbtn" data-act="mail-test" ${S.mail.configured ? '' : 'disabled'}>Manda un'email di prova a me</button></div>
      <label class="chk" style="margin-top:8px"><input type="checkbox" data-set="afterTrialMail" ${st.afterTrialMail ? 'checked' : ''}> Email "Tutto ok?" 2-4 giorni dopo la fine della prova, a chi non si è abbonato (con consulenza gratuita e piani) — poi premi Salva</label>
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px">
        <button class="sbtn" data-act="mail-run" ${S.mail.configured ? '' : 'disabled'}>Invia ora quelle di oggi</button></div>
      ${S.mail.campaigns.length ? `<div class="lbl2" style="margin-top:10px">Invii</div>${S.mail.campaigns.slice(-6).reverse().map((c) => `<div class="muted small">${esc(c.label)} · ${c.sent}/${c.total} inviate${c.failed ? ` · ${c.failed} errori` : ''}${c.done ? '' : ' · in corso'}</div>`).join('')}` : ''}
      ${S.mail.log.length ? `<div class="lbl2" style="margin-top:10px">Ultimi invii automatici</div>${S.mail.log.slice(0, 5).map((l) => `<div class="muted small">${new Date(l.date).toLocaleString('it-IT')} · ${l.kind === 'prova' ? 'prova' : esc(l.label || '')}: ${l.sent} inviate${l.failed ? `, ${l.failed} errori${l.error ? ` (${esc(l.error)})` : ''}` : ''}${l.left ? `, ${l.left} rimandate a domani` : ''}</div>`).join('')}` : ''}`}</div>
    <div class="f" style="border:1px solid var(--line);border-radius:12px;padding:12px"><label>Email "Ci manchi" a chi non apre l'app da più di 3 giorni</label>
      <label class="chk"><input type="checkbox" data-set="followupMail" ${st.followupMail ? 'checked' : ''}> Attive: ogni mattina con le email della prova — poi premi Salva</label>
      <div class="muted small">La prima dopo 4 giorni senza aprire l'app, poi una a settimana, al massimo 6 di fila (se torna nell'app si riparte da zero). Ogni volta un testo diverso (6 a rotazione) con i programmi dell'app. Non partono a chi è in prova (ha già le sue) né a chi si è cancellato. In fondo c'è sempre "Cancellati qui".</div>
      <div class="f" style="margin-top:8px"><label>Novità (frase che compare nell'email delle novità)</label><input type="text" data-set="followupNews" value="${esc(st.followupNews || '')}" placeholder="es. Nuovi video di tutti gli esercizi e il Test livelli in Progressi"></div>
      <div class="f"><label>In arrivo</label><input type="text" data-set="followupSoon" value="${esc(st.followupSoon || '')}" placeholder="es. i programmi con il TRX e i nuovi tutorial"></div>
      ${S.fu ? `<div class="muted small">Se fossero attive, oggi partirebbero a <b>${S.fu.due.length}</b> persone · cancellati dalle email: <b>${S.fu.unsubscribed.length}</b>${S.fu.unsubscribed.length ? ` (${S.fu.unsubscribed.slice(-10).map(esc).join(', ')})` : ''}${S.fu.bounced?.length ? ` · email non valide (non esistono, bloccate in automatico): <b>${S.fu.bounced.length}</b> (${S.fu.bounced.slice(-10).map(esc).join(', ')})` : ''}</div>
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px">${S.fu.samples.map((x, i) => `<button class="sbtn" data-act="fu-test" data-n="${i}" title="${esc(x.subject)}">Prova ${i + 1}</button>`).join('')}<span class="muted small">← mandami un esempio</span></div>` : ''}</div>
    <div class="f" style="border:1px solid var(--line);border-radius:12px;padding:12px"><label>Messaggi automatici di Alessio (chat privata nell'app)</label>
      <label class="chk"><input type="checkbox" data-set="coachMsgs" ${st.coachMsgs !== false ? 'checked' : ''}> Attivi: partono da soli per chi si iscrive, tra le 8 e le 21</label>
      <div class="muted small">${S.coach?.coach ? `Li manda il tuo account <b>${esc(S.coach.coach.name)}</b> (${esc(S.coach.coach.email)}). Quando un membro risponde ti arriva un'email: rispondi dall'app con quell'account.` : S.coach ? 'Account del coach non trovato: iscriviti nell\'app con la stessa email della Gmail collegata.' : ''} Scrivi {nome} per il nome del membro.</div>
      <div class="f" style="margin-top:8px"><label>Benvenuto (subito, con il tasto del video di benvenuto)</label><textarea data-set="coachMsg0" rows="7">${esc(st.coachMsg0 || '')}</textarea></div>
      <div class="f"><label>3° giorno</label><textarea data-set="coachMsg3" rows="4">${esc(st.coachMsg3 || '')}</textarea></div>
      <div class="f"><label>6° giorno (solo a chi è ancora in prova)</label><textarea data-set="coachMsg6" rows="4">${esc(st.coachMsg6 || '')}</textarea></div>
      ${S.coach?.replies?.length ? `<div class="lbl2" style="margin-top:6px">Ultime risposte dei membri</div>${S.coach.replies.map((r) => `<div class="muted small" style="margin:6px 0">${r.answered ? '✅' : '🟠'} <b>${esc(r.name)}</b> · ${new Date(r.ts).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}: ${esc(r.text.slice(0, 160))} · <a href="/#/chat/${esc(r.room)}" target="_blank">apri nell'app</a>
        ${r.room.startsWith('dm-') ? `<div class="coachrep"><textarea rows="2" placeholder="Rispondi a ${esc(r.name)} come UN-COACH…" data-crtext="${esc(r.room.slice(3))}"></textarea><button class="sbtn acc" data-act="coach-reply" data-id="${esc(r.room.slice(3))}">Invia nella chat</button></div>` : ''}</div>`).join('')}<div class="muted small">🟠 = non hai ancora risposto</div>` : ''}</div>
    <div class="f" style="border:1px solid var(--line);border-radius:12px;padding:12px"><label>Consulenza gratuita (servizio personalizzato)</label>
      <div class="grid2"><div class="f" style="margin:0"><label>Link per prenotare la call</label><input type="text" data-set="consultUrl" value="${esc(st.consultUrl || '')}" placeholder="es. https://calendly.com/…"></div>
        <div class="f" style="margin:0"><label>Scritta del tasto</label><input type="text" data-set="consultLabel" value="${esc(st.consultLabel || '')}" placeholder="Prenota la consulenza gratuita"></div></div>
      <div class="muted small">Compare nell'email dell'ultimo giorno di prova, sotto i piani. Ricordati di salvare.</div></div>
    <div class="f"><label>Email di assistenza</label><input type="text" data-set="supportEmail" value="${esc(st.supportEmail)}"></div>
    <div class="f"><label>Regole della community (le accetta chi entra)</label><textarea data-set="communityRules" rows="4">${esc(st.communityRules)}</textarea></div>
    <div class="f"><label>Logo (PNG trasparente, versione bianca per sfondo scuro)</label><input type="file" accept="image/*" data-upload="logo">
      ${st.logo ? `<div style="background:#0c0c0e;padding:16px;border-radius:12px;margin-top:8px"><img src="${esc(st.logo)}" style="height:48px"></div>` : ''}</div>
    <div class="savebar"><button class="btn primary" data-act="set-save">Salva impostazioni</button></div></div>`;
}

// ---- programmi --------------------------------------------------------------
// Cicli: date e stato (in arrivo / in corso / archiviato) come li vedono i membri
const isoDay = (d) => d.toISOString().slice(0, 10);
function cycleInfo(x) {
  if (x.kind !== 'cycle' || !x.startDate) return null;
  const start = new Date(x.startDate + 'T12:00:00Z');
  const last = x.endDate ? new Date(x.endDate + 'T12:00:00Z') : new Date(start.getTime() + ((Number(x.weeks) || 4) * 7 - 1) * 864e5);
  const t = isoDay(new Date()), state = x.startDate > t ? 'next' : isoDay(last) < t ? 'past' : 'now';
  const month = start.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
  return { state, month: month[0].toUpperCase() + month.slice(1), last: isoDay(last) };
}
function programsView() {
  const p = S.draft;
  const item = (x) => { const ci = cycleInfo(x); return `<button class="it ${x.id === S.progId ? 'on' : ''}" data-prog="${x.id}"><div><div style="font-weight:800">${esc(x.title)}</div>
    <div class="meta">${x.published ? '● Pubblicato' : '○ Bozza'} · ${ci ? `${esc(fmtDate(x.startDate))} → ${esc(fmtDate(ci.last))}` : x.kind === 'cycle' ? 'ciclo senza data' : 'base'} · ${(x.workouts || []).length} allenamenti</div></div></button>`; };
  const groups = { base: [], now: [], next: [], past: [] };
  groups.client = [];
  for (const x of S.programs) { const ci = cycleInfo(x); groups[x.clientId ? 'client' : x.kind === 'cycle' ? (ci ? ci.state : 'next') : 'base'].push(x); }
  groups.next.sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
  groups.past.sort((a, b) => b.startDate.localeCompare(a.startDate));
  // archivio raggruppato per mese di partenza, dal più recente
  const byMonth = new Map();
  for (const x of groups.past) { const m = cycleInfo(x).month; if (!byMonth.has(m)) byMonth.set(m, []); byMonth.get(m).push(x); }
  const sec = (title, list, note = '') => (list.length ? `<div class="lbl2" style="margin:12px 4px 6px">${title}</div>${note}${list.map(item).join('')}` : '');
  return `<div class="cols ${p ? 'has-sel' : ''}">
    <div class="side"><button class="btn primary add" data-act="p-new">+ Nuovo programma</button>
      ${sec('Programmi fissi', groups.base)}${sec('Schede coaching online (le vede solo il cliente)', groups.client)}${sec('Programma del mese · in corso', groups.now)}${sec('Programma del mese · in arrivo', groups.next)}
      ${groups.past.length ? `<div class="lbl2" style="margin:16px 4px 2px">Archivio cicli</div><div class="muted small" style="margin:0 4px 6px">Finiti: i membri non li vedono più. Puoi duplicarli e riusarli con nuove date.</div>
        ${[...byMonth].map(([m, list]) => `<div class="small" style="margin:8px 4px 4px;font-weight:800">${esc(m)}</div>${list.map(item).join('')}`).join('')}` : ''}
      ${S.programs.length ? '' : '<div class="muted small" style="padding:8px">Nessun programma ancora.</div>'}
    </div>
    <div class="panel">${p ? `<button class="sbtn mback" data-act="p-back">‹ Torna all\'elenco</button>` + programEditor(p) : '<div class="muted">Scegli un programma o creane uno nuovo. Struttura: programma → allenamenti (per settimana) → fasi (riscaldamento, workout, defaticamento) → blocchi (EMOM, AMRAP, AFAP, round a tempo, serie) → esercizi.</div>'}</div>
  </div>`;
}

const stagesTxt = (p) => (Array.isArray(p.stages) && p.stages.length ? p.stages.join(', ') : '');
// elenco clienti del coaching (per assegnare una scheda): si carica una volta quando serve
function ensureCoachList() {
  if (S.coachList || S.coachListLoading) return;
  S.coachListLoading = true;
  call('GET', '/api/admin/coaching').then((r) => { S.coachList = r.clients.map((c) => ({ id: c.id, name: c.name })); render(); }).catch(() => { S.coachList = []; });
}
// scheda di coaching: solo quello che serve (niente tipo, copertina, categoria, attrezzatura)
function personalEditor(p) {
  const who = (S.coachList || []).find((c) => c.id === p.clientId);
  return `<div class="card" style="border-color:var(--accent)"><b>📝 Scheda di coaching</b> per <b>${esc(who?.name || '…')}</b>
      <div class="muted small">La vede <b>solo lui</b> (in Allenamenti → "La tua scheda"). Può seguirla col player oppure compilarla come una scheda: peso, ripetizioni, note e video per ogni esercizio.</div></div>
    <div class="grid2"><div class="f"><label>Nome della scheda</label><input type="text" data-b="title" value="${esc(p.title)}" placeholder="es. Scheda di dicembre"></div>
      <div class="f"><label>Durata (settimane)</label><input type="number" min="1" data-b="weeks" value="${esc(p.weeks)}"><div class="muted small">Conta da quando il cliente la apre la prima volta: in app vede "Settimana 2 di 6".</div></div>
      <div class="f"><label>Cliente</label><select data-b="clientId">${(S.coachList || []).map((c) => `<option value="${esc(c.id)}" ${c.id === p.clientId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div></div>
    <div class="f"><label>Note per il cliente (facoltativo)</label><textarea data-b="description" placeholder="es. Recupero 90 secondi tra le serie. Se chiudi tutte le ripetizioni, la settimana dopo aumenta il peso.">${esc(p.description)}</textarea></div>
    <div class="f"><label>Video di spiegazione (facoltativo, link YouTube)</label><input type="text" data-b="introUrl" value="${esc(p.introUrl || '')}" placeholder="https://youtu.be/…"></div>
    <div class="h2" style="margin-top:22px">Allenamenti della scheda</div>
    <div class="muted small" style="margin-bottom:8px">Es. "Allenamento A", "Allenamento B": li vede tutti subito e li ripete per tutta la durata. Accanto alle ripetizioni puoi scrivere il <b>carico</b> (es. 16 kg).</div>
    ${(p.workouts || []).map((w, wi) => workoutEditor(w, wi)).join('')}
    <button class="sbtn acc" data-act="w-add">+ Aggiungi allenamento</button>
    <div class="savebar"><button class="sbtn danger" data-act="p-del">Elimina scheda</button><button class="sbtn" data-act="p-dup">Duplica scheda</button><button class="btn primary" data-act="p-save">${S.dirty ? '● ' : ''}Salva scheda</button></div>`;
}
function programEditor(p) {
  ensureCoachList();
  if (p.clientId) return personalEditor(p);
  const setOpen = S.setOpen || !(p.workouts || []).length;
  return `<div class="ptitle"><div class="h2" style="margin:0">${esc(p.title || 'Nuovo programma')}</div><span class="pill ${p.published ? 'ok' : ''}">${p.published ? 'Pubblicato' : 'Bozza'}</span><span class="muted small">${(p.workouts || []).length} allenamenti</span></div>
    <div class="psec"><div class="psec-hd" data-act="set-toggle"><span>${setOpen ? '▾' : '▸'}</span><b>⚙️ Impostazioni del programma</b><span class="muted small">titolo, descrizione, categoria, attrezzatura, copertina, pubblicazione</span></div>
    ${setOpen ? `<div class="psec-bd">
    <div class="grid2"><div class="f"><label>Titolo</label><input type="text" data-b="title" value="${esc(p.title)}"></div>
      <div class="f"><label>Sottotitolo</label><input type="text" data-b="subtitle" value="${esc(p.subtitle)}"></div></div>
    <div class="grid2"><div class="f"><label>Livello</label><select data-b="level">${['Principiante', 'Intermedio', 'Intermedio/Avanzato', 'Avanzato'].map((l) => `<option ${p.level === l ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="f"><label>Settimane</label><input type="number" min="0" data-b="weeks" value="${esc(p.weeks)}" ${stagesTxt(p) ? 'disabled title="Con le fasi si calcolano da sole"' : ''}></div>
      <div class="f"><label>Fasi (facoltativo): settimane di ogni fase</label><input type="text" data-act-input="stages" value="${esc(stagesTxt(p))}" placeholder="es. 4, 4, 4 = Fase 1, 2 e 3 da 4 settimane">
        <div class="muted small">Con le fasi, nel campo "Fase" di ogni allenamento metti 1, 2, 3…: gli allenamenti di una fase si ripetono ogni settimana per tutta la sua durata, poi si sblocca la fase dopo. Vuoto = settimane normali.</div></div>
      <div class="f"><label>Tipo</label><select data-b="kind"><option value="base" ${p.kind !== 'cycle' ? 'selected' : ''}>Programma fisso (sempre disponibile)</option><option value="cycle" ${p.kind === 'cycle' ? 'selected' : ''}>Programma del mese (dura N settimane da una data)</option></select></div>
      <div class="f"><label>Categoria (sezione in Allenamenti)</label><select data-b="category">${PCATS.map(([v, l]) => `<option value="${v}" ${(p.category || 'kettlebell') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="f"><label>Mostra anche in</label><div class="row" style="gap:10px;flex-wrap:wrap">${PCATS.filter(([v]) => v !== (p.category || 'kettlebell')).map(([v, l]) => `<label class="chk"><input type="checkbox" data-palso="${v}" ${(p.alsoIn || []).includes(v) ? 'checked' : ''}> ${l}</label>`).join('')}</div>
        <div class="muted small">Il programma compare anche in queste sezioni di Allenamenti, oltre che nella sua categoria.</div></div>
      <div class="f"><label>Attrezzatura che serve</label><div class="row" style="gap:10px;flex-wrap:wrap">${[['kb1', '1 kettlebell'], ['kb2', '2 kettlebell'], ['trx', 'TRX'], ['bar', 'Sbarra / parallele'], ['band', 'Elastici'], ['club', 'Clava'], ['bw', 'Corpo libero']].map(([v, l]) => `<label class="chk"><input type="checkbox" data-peq="${v}" ${(p.equipment || []).includes(v) ? 'checked' : ''}> ${l}</label>`).join('')}</div>
        <div class="muted small">Chi non ha questi attrezzi vede il programma in fondo, tra "serve altra attrezzatura". Il questionario lo usa per consigliare da dove partire.</div></div>
      ${p.kind === 'cycle' ? `<div class="f"><label>Inizio del ciclo</label><input type="date" data-b="startDate" value="${esc(p.startDate)}"></div>
        <div class="f"><label>Fine del ciclo (ultimo giorno)</label><input type="date" data-b="endDate" value="${esc(p.endDate || '')}">
          <div class="muted small">${cycleInfo(p) ? `Visibile ai membri dal ${esc(fmtDate(p.startDate))} al ${esc(fmtDate(cycleInfo(p).last))}, poi va in archivio.` : 'Se la lasci vuota: inizio + settimane.'}</div></div>` : ''}
      <div class="f"><label>Copertina</label><input type="file" accept="image/*" data-upload="cover">${p.cover ? `<img src="${esc(p.cover)}" style="width:100%;border-radius:10px;margin-top:6px">` : ''}</div></div>
    <div class="f"><label>Descrizione</label><textarea data-b="description">${esc(p.description)}</textarea></div>
    <div class="f"><label>Video presentazione del programma (facoltativo, link YouTube)</label><input type="text" data-b="introUrl" value="${esc(p.introUrl || '')}" placeholder="https://youtu.be/…"></div>
    <label class="chk"><input type="checkbox" data-b="published" ${p.published ? 'checked' : ''}> Pubblicato (visibile agli utenti)</label>
    <label class="chk"><input type="checkbox" data-b="levelsOn" ${p.levelsOn ? 'checked' : ''}> Programma a livelli (${LEVEL_NAMES.join(' / ')}): ogni esercizio ha 4 varianti, il membro sceglie il livello per tutto il programma o esercizio per esercizio</label>
    ${S.coachList?.length ? `<div class="f" style="margin-top:8px"><label>Oppure: è una scheda per un cliente del coaching?</label><select data-b="clientId"><option value="">No, è un programma per tutti</option>${S.coachList.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select><div class="muted small">Scegli il cliente e salva: diventa la sua scheda personale e la vede solo lui.</div></div>` : ''}
    </div>` : ''}</div>
    <div class="row" style="margin-top:22px;align-items:center"><div class="h2" style="margin:0;flex:1">Allenamenti</div>${(p.workouts || []).some((w) => S.openWk[w.id]) ? '<button class="sbtn" data-act="w-closeall">Chiudi tutti</button>' : ''}</div>
    ${(p.workouts || []).map((w, wi) => workoutEditor(w, wi)).join('')}
    <button class="sbtn acc" data-act="w-add">+ Aggiungi allenamento</button>
    <div class="savebar"><button class="sbtn danger" data-act="p-del">Elimina programma</button><button class="sbtn" data-act="p-dup">Duplica programma</button><button class="btn primary" data-act="p-save">${S.dirty ? '● ' : ''}Salva programma</button></div>`;
}

function workoutEditor(w, wi) {
  const open = S.openWk[w.id];
  const P = `workouts.${wi}`;
  return `<div class="wk"><div class="hd" data-act="w-toggle" data-wid="${w.id}">
      <span>${open ? '▾' : '▸'}</span><div class="t">${w.week ? `${stagesTxt(S.draft) ? 'F' : 'S'}${esc(w.week)} · ` : ''}${esc(w.title)}${w.optional ? ' <span class="muted small">(opzionale)</span>' : ''}</div>
      <span class="muted small">~${Math.round(estimateSeconds(w) / 60)} min</span>
      <button class="sbtn ghost" data-act="w-up" data-wi="${wi}">↑</button><button class="sbtn ghost" data-act="w-down" data-wi="${wi}">↓</button>
      <button class="sbtn ghost" data-act="w-dup" data-wi="${wi}">Duplica</button>
      <a class="sbtn ghost" href="/#/play/${S.draft.id}/${w.id}${KEY ? `?ak=${encodeURIComponent(KEY)}` : ''}" target="_blank">Anteprima ▶</a>
      <button class="sbtn ghost danger" data-act="w-del" data-wi="${wi}">✕</button></div>
    ${open ? `<div class="bd">
      <div class="psec"><div class="psec-hd" data-act="det-toggle" data-wid="${w.id}"><span class="caret">${S.openDet[w.id] ? '▾' : '▸'}</span><b>📝 Titolo, settimana, descrizione e video</b>${S.openDet[w.id] ? '' : `<span class="muted small">${esc((w.description || 'nessuna descrizione').split('\n')[0].slice(0, 80))}</span>`}</div>
      ${S.openDet[w.id] ? `<div class="psec-bd">
      <div class="grid2"><div class="f"><label>Titolo</label><input type="text" data-b="${P}.title" value="${esc(w.title)}"></div>
        <div class="f"><label>${stagesTxt(S.draft) ? 'Fase' : 'Settimana'}</label><input type="number" min="0" data-b="${P}.week" value="${esc(w.week)}"></div></div>
      <label class="chk"><input type="checkbox" data-b="${P}.optional" ${w.optional ? 'checked' : ''}> Opzionale (in "Oggi" vengono proposti prima gli allenamenti principali; nel programma ha l'etichetta "Opzionale")</label>
      <div class="f"><label>Descrizione</label><textarea data-b="${P}.description" rows="5" placeholder="Cosa si fa, come, a cosa stare attenti. Es: 4 giri, tra un giro e l'altro 1 minuto di recupero. Se non riesci a chiudere le ripetizioni, scendi di peso.">${esc(w.description || '')}</textarea>
        <div class="muted small">Scrivi pure lungo, anche andando a capo: nell'app si vede tutto sopra l'allenamento. Nell'elenco del programma si vede solo l'inizio.</div></div>
      <div class="f"><label>Video spiegazione (facoltativo, link YouTube)</label><input type="text" data-b="${P}.introUrl" value="${esc(w.introUrl || '')}" placeholder="https://youtu.be/…">
        <div class="muted small">Un video breve in cui spieghi l'allenamento: nell'app compare il riquadro "Guarda la spiegazione" con la copertina di YouTube. Meglio "non in elenco" su YouTube.</div></div>
      </div>` : ''}</div>
      <div class="row" style="justify-content:flex-end;margin-top:8px"><button class="sbtn ghost" data-act="ph-all" data-wid="${w.id}" data-n="${(w.phases || []).length}">${(w.phases || []).every((ph, pi) => S.openPh[`${w.id}:${pi}`]) ? 'Chiudi tutte le fasi' : 'Apri tutte le fasi'}</button></div>
      ${(w.phases || []).map((ph, pi) => phaseEditor(ph, `${P}.phases.${pi}`, `${w.id}:${pi}`)).join('')}
      <div class="row" style="margin-top:12px">${Object.entries(PHASE_TYPES).map(([k, v]) => `<button class="sbtn" data-act="ph-add" data-path="${P}" data-type="${k}">+ ${v}</button>`).join('')}</div>
    </div>` : ''}</div>`;
}

function phaseEditor(ph, P, key) {
  const open = S.openPh[key], bl = ph.blocks || [];
  const names = [...new Set(bl.flatMap((b) => (b.items || []).map((it) => S.exercises.find((e) => e.id === it.exerciseId)?.name).filter(Boolean)))];
  const sum = `${bl.length} ${bl.length === 1 ? 'blocco' : 'blocchi'} · ~${Math.round(estimateSeconds({ phases: [ph] }) / 60)} min${names.length ? ` · ${names.slice(0, 4).join(', ')}${names.length > 4 ? '…' : ''}` : ''}`;
  return `<div class="phase ${open ? 'open' : ''}"><div class="phd" data-act="ph-toggle" data-key="${key}"><span class="caret">${open ? '▾' : '▸'}</span><span class="pill accent">${esc(PHASE_TYPES[ph.type])}</span>
      ${open ? `<input type="text" style="flex:1;min-width:140px" data-b="${P}.title" value="${esc(ph.title)}" placeholder="Nome fase">${mover(P)}` : `<b style="flex:1">${esc(ph.title || PHASE_TYPES[ph.type])}</b><span class="muted small phsum">${esc(sum)}</span>`}</div>
    ${open ? `${bl.map((b, bi) => blockEditor(b, `${P}.blocks.${bi}`, `${key}:${bi}`)).join('')}
    <div class="row" style="margin-top:10px">${Object.entries(BLOCK_TYPES).map(([k, v]) => `<button class="sbtn" data-act="b-add" data-path="${P}" data-type="${k}">+ ${v.split(' (')[0]}</button>`).join('')}</div>` : ''}</div>`;
}

const num = (P, key, val, label, ph = '') => `<div class="f"><label>${label}</label><input type="number" min="0" data-b="${P}.${key}" value="${esc(val ?? '')}" placeholder="${ph}"></div>`;

function blockEditor(b, P, key = '') {
  const shut = S.shutBl[key];
  const params = {
    emom: num(P, 'every', b.every, 'Ogni (secondi)', '60') + `<div class="f"><label>Round</label><input type="number" min="1" data-b="${P}.rounds" value="${esc(b.rounds || emomRounds(b))}">
        <div class="muted small">${emomRounds(b)} round × ${emomSlotCount(b)} ${emomSlotCount(b) === 1 ? 'intervallo' : 'intervalli'} = <b>${String(Math.round((emomIntervals(b) * (Number(b.every) || 60)) / 6) / 10).replace('.', ',')} min</b></div></div>`
      + `<div class="f"><label>Ladder: rip in più a ogni giro (tutti)</label><input type="number" data-b="${P}.ladderStep" value="${esc(b.ladderStep ?? '')}" placeholder="0 = sempre uguali"></div>`
      + `<div class="f"><label>Andamento ladder</label><label class="chk"><input type="checkbox" data-b="${P}.ladderUpDown" ${b.ladderUpDown ? 'checked' : ''}> Sale fino a metà, poi scende</label>
          ${b.ladderUpDown ? `<select data-b="${P}.ladderPeak" style="margin-top:6px"><option value="double" ${b.ladderPeak !== 'single' ? 'selected' : ''}>Punta doppia (1-2-3-3-2-1)</option><option value="single" ${b.ladderPeak === 'single' ? 'selected' : ''}>Punta singola (1-2-3-2-1)</option></select>` : ''}</div>`
      + `<div class="f"><label>Recupero a fine giro</label><label class="chk"><input type="checkbox" data-b="${P}.restSlot" ${b.restSlot ? 'checked' : ''}> Dopo l'ultimo esercizio, un intervallo intero di recupero</label><div class="muted small">es. 2 esercizi + 1 minuto di recupero, poi si ricomincia</div></div>`,
    ladder: num(P, 'from', b.from, 'Da (rip)') + num(P, 'to', b.to, 'A (rip)') + num(P, 'step', b.step, 'Salto', '1') + num(P, 'rest', b.rest, 'Recupero tra gradini (s)')
      + `<div class="f"><label>Andata e ritorno</label><label class="chk"><input type="checkbox" data-b="${P}.updown" ${b.updown ? 'checked' : ''}> es. 1→10→1</label>
          ${b.updown ? `<select data-b="${P}.peak" style="margin-top:6px"><option value="single" ${b.peak !== 'double' ? 'selected' : ''}>Punta singola (…8-10-8…)</option><option value="double" ${b.peak === 'double' ? 'selected' : ''}>Punta doppia (…8-10-10-8…)</option></select>` : ''}</div>`,
    amrap: num(P, 'cap', b.cap, 'Durata (minuti)'),
    fortime: num(P, 'rounds', b.rounds, 'Round') + num(P, 'cap', b.cap, 'Time cap (min, opz.)'),
    intervals: num(P, 'rounds', b.rounds, 'Round') + num(P, 'work', b.work, 'Lavoro (s)') + num(P, 'rest', b.rest, 'Recupero (s)') + num(P, 'restRounds', b.restRounds, 'Recupero tra round (s)'),
    sets: num(P, 'rounds', b.rounds, 'Serie') + num(P, 'rest', b.rest, 'Recupero (s)'),
    video: num(P, 'minutes', b.minutes, 'Durata (minuti, circa)'),
    rest: num(P, 'seconds', b.seconds, 'Pausa (secondi)', '60'),
  }[b.type];
  // recupero automatico dopo il blocco (comodo con i blocchi duplicati, es. 6 tabata di fila)
  const after = b.type === 'rest' || b.type === 'video' ? '' : num(P, 'restAfter', b.restAfter, 'Recupero dopo il blocco (s)', '0 = nessuno');
  if (b.type === 'rest') return `<div class="block pauseblock"><div class="bhd"><b>⏸ Pausa</b><span class="muted small">${esc(blockSummary(b))}</span><span style="flex:1"></span><button class="sbtn ghost" data-act="b-dup" data-path="${P}">⧉ Duplica</button>${mover(P)}</div>
    <div class="grid2">${params}</div><div class="muted small">Recupero tra il blocco sopra e quello sotto: il membro vede il conto alla rovescia e il primo esercizio del blocco che arriva.</div></div>`;
  const thirdCol = b.type === 'intervals' ? 'Lavoro (s) opz.' : b.type === 'emom' ? 'Stesso minuto · ladder' : '';
  const hd = `<div class="bhd" data-act="bl-toggle" data-key="${key}"><span class="caret">${shut ? '▸' : '▾'}</span><b>${esc(b.title || BLOCK_TYPES[b.type])}</b><span class="muted small">${esc(blockSummary(b))}${shut ? ` · ${(b.items || []).length} esercizi` : ''}</span><span style="flex:1"></span><button class="sbtn ghost" data-act="b-dup" data-path="${P}" title="Duplica blocco">⧉ Duplica</button>${mover(P)}</div>`;
  if (shut) return `<div class="block shut">${hd}</div>`;
  return `<div class="block">${hd}
    <div class="grid2"><div class="f"><label>Titolo blocco</label><input type="text" data-b="${P}.title" value="${esc(b.title)}"></div>${params}${after}</div>
    <div class="f"><label>Note</label><input type="text" data-b="${P}.notes" value="${esc(b.notes)}" placeholder="es. Usa un peso che ti permetta tecnica perfetta"></div>
    ${b.type === 'emom' ? '<div class="muted small" style="margin:-4px 0 8px">Un esercizio per riga = round diversi (round 1, round 2…). Spunta "con sopra" per farli nello stesso round. Ladder: "+rip" accanto all\'esercizio = quante ripetizioni aggiunge a ogni giro (vale solo per lui); il campo sopra vale per tutti. Con "sale fino a metà" le ripetizioni salgono e poi tornano indietro (es. 10 round: 1-2-3-4-5-5-4-3-2-1).</div>' : ''}
    ${b.type === 'ladder' ? '<div class="muted small" style="margin:-4px 0 8px">Ogni gradino fa tutti gli esercizi con lo stesso numero di ripetizioni (es. 1 pull-up + 1 push-up, poi 2 + 2…). Il tempo totale diventa il risultato del membro.</div>' : ''}
    ${b.type === 'video' ? `<div class="f"><label>Link del video (YouTube, Google Drive o Vimeo)</label><input type="text" data-b="${P}.url" value="${esc(b.url)}" placeholder="https://youtu.be/…">
      ${b.url ? (embedUrl(b.url) ? `<iframe style="width:100%;max-width:420px;aspect-ratio:16/9;border:0;border-radius:10px" src="${esc(embedUrl(b.url))}" allowfullscreen></iframe>` : '<div class="small danger">Link non riconosciuto: usa un link di YouTube, Google Drive o Vimeo.</div>') : ''}
      <div class="muted small">Su Drive il file va condiviso con "Chiunque abbia il link". Su YouTube puoi usare video "Non in elenco": li vede solo chi ha il link.</div></div></div>` : `
    <div class="items"><div class="irow ihdr"><span>Esercizio</span><span>Reps / tempo</span><span>${thirdCol}</span><span>Note</span><span></span></div>
      ${(b.items || []).map((it, ii) => `<div class="irow">
        ${exPick(`data-b="${P}.items.${ii}.exerciseId"`, it.exerciseId)}
        ${b.type === 'ladder' ? '<span class="muted small">rip dal gradino</span>' : S.draft?.clientId ? `<span class="row" style="gap:4px;flex-wrap:nowrap"><input type="text" style="min-width:0" data-b="${P}.items.${ii}.reps" value="${esc(it.reps)}" placeholder="rip"><input type="text" style="min-width:0;width:70px" data-b="${P}.items.${ii}.load" value="${esc(it.load || '')}" placeholder="kg"></span>` : `<input type="text" data-b="${P}.items.${ii}.reps" value="${esc(it.reps)}" placeholder="es. 10 o 8-12">`}
        ${b.type === 'intervals' ? `<input type="number" min="0" data-b="${P}.items.${ii}.time" value="${esc(it.time ?? '')}" placeholder="${esc(b.work || '')}">`
          : b.type === 'emom' ? `<span class="row" style="gap:6px;flex-wrap:nowrap"><label class="chk" title="Esegui nello stesso minuto dell'esercizio sopra"><input type="checkbox" data-b="${P}.items.${ii}.samePrev" ${it.samePrev ? 'checked' : ''} ${ii === 0 ? 'disabled' : ''}> con sopra</label>
              <input type="number" style="width:70px" title="Ladder di questo esercizio: rip in più a ogni giro" data-b="${P}.items.${ii}.ladderStep" value="${esc(it.ladderStep ?? '')}" placeholder="+rip"></span>` : '<span></span>'}
        <input type="text" data-b="${P}.items.${ii}.notes" value="${esc(it.notes)}" placeholder="opzionale">
        <span class="acts">${mover(`${P}.items.${ii}`)}</span></div>${!S.draft?.levelsOn ? '' : (it.levels || []).length ? levelsEditor(`${P}.items.${ii}`, it) : `<button class="sbtn ghost" style="margin:0 0 8px 14px" data-act="lv-add" data-path="${P}.items.${ii}">+ 4 livelli</button>`}`).join('')}
    </div>
    <button class="sbtn" style="margin-top:8px" data-act="i-add" data-path="${P}">+ Esercizio</button></div>`}`;
}

// programmi a livelli: sotto ogni esercizio le 4 varianti (vuoto = si usa il livello sotto); la famiglia (es. H) fa ricordare la scelta del membro
const lvNames = () => (S.draft?.levelNames?.length ? S.draft.levelNames : LEVEL_NAMES);
const levelsEditor = (P, it) => `<div class="lvedit" style="--n:${lvNames().length}"><div class="f"><label>Famiglia</label><input type="text" data-b="${P}.fam" value="${esc(it.fam || '')}" placeholder="es. H"></div>
  ${lvNames().map((n, i) => `<div class="f"><label>${i + 1} · ${n}</label>${exPick(`data-b="${P}.levels.${i}.exerciseId"`, it.levels?.[i]?.exerciseId || '', '— come sotto —')}<input type="text" data-b="${P}.levels.${i}.reps" value="${esc(it.levels?.[i]?.reps || '')}" placeholder="rip (vuoto = come sopra)"></div>`).join('')}</div>`;
// al salvataggio l'esercizio "principale" diventa il livello 1, così le versioni vecchie dell'app vedono comunque qualcosa
function syncLevels(p) {
  for (const w of p.workouts || []) for (const ph of w.phases || []) for (const b of ph.blocks || []) for (const it of b.items || []) {
    if (!Array.isArray(it.levels)) continue;
    it.levels = Array.from({ length: 4 }, (_, i) => ({ exerciseId: it.levels[i]?.exerciseId || '', reps: it.levels[i]?.reps || '' }));
    if (it.levels[0].exerciseId) it.exerciseId = it.levels[0].exerciseId;
  }
}
const mover = (P) => `<button class="sbtn ghost" data-act="mv-up" data-path="${P}">↑</button><button class="sbtn ghost" data-act="mv-down" data-path="${P}">↓</button><button class="sbtn ghost danger" data-act="rm" data-path="${P}">✕</button>`;

// ---- utilità sui percorsi tipo "workouts.0.phases.1.blocks.2" -----------------
function getPath(obj, path) { return path.split('.').reduce((o, k) => o?.[k], obj); }
const PCATS = [['kettlebell', 'Kettlebell'], ['unmethod', 'UN METHOD'], ['strength', 'Plugin Strength'], ['finisher', 'Plugin Finisher'], ['trx', 'TRX'], ['calisthenics', 'Calisthenics'], ['quick', '20 Minuti Training']];
function setPath(obj, path, val) {
  const ks = path.split('.');
  const last = ks.pop();
  // crea i pezzi mancanti (es. items.0.levels.2.exerciseId su un esercizio senza livelli)
  const o = ks.reduce((x, k, i) => (x[k] ??= /^\d+$/.test(ks[i + 1] ?? last) ? [] : {}), obj);
  o[last] = val;
}
function parentOf(path) {
  const ks = path.split('.');
  const i = Number(ks.pop());
  return { arr: getPath(S.draft, ks.join('.')), i };
}

// ---- eventi ----------------------------------------------------------------
root.addEventListener('toggle', (e) => { if (e.target.classList?.contains('daily')) S.dailyOpen = e.target.open; }, true); // la tabella per giorno resta aperta
root.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.ab && S.acad) { setPath(S.acad, t.dataset.ab, t.type === 'checkbox' ? t.checked : t.type === 'number' ? (t.value === '' ? '' : Number(t.value)) : t.value); S.acDirty = true; if (t.tagName === 'SELECT' || t.type === 'checkbox') softRender(); return; }
  if (t.dataset.rb && S.rb) { setPath(S.rb, t.dataset.rb, t.type === 'checkbox' ? t.checked : t.type === 'number' ? (t.value === '' ? '' : Number(t.value)) : t.value); S.rbDirty = true; if (t.tagName === 'SELECT' || t.type === 'checkbox') softRender(); return; }
  if (t.dataset.rbtops && S.rb) { setPath(S.rb, t.dataset.rbtops, t.value.split(/[\s,]+/).map(Number).filter((x) => x > 0)); S.rbDirty = true; return; }
  if (t.dataset.rbv && S.rb) { const [k, f] = t.dataset.rbv.split('|'); S.rbOpen = k; (S.rb.videos[k] ||= {})[f] = t.value; S.rbDirty = true; return; }
  if (t.dataset.rbd && S.rb) { S.rb.demos[t.dataset.rbd] = t.value; S.rbDirty = true; return; }
  if (t.dataset.kb && S.kbf) { setPath(S.kbf, t.dataset.kb, t.type === 'checkbox' ? t.checked : t.value); S.kbDirty = true; if (t.tagName === 'SELECT' || t.type === 'checkbox') softRender(); return; }
  if (t.dataset.kbv && S.kbf) { if (t.value.trim()) (S.kbf.videos[t.dataset.kbv] ||= {}).url = t.value.trim(); else delete S.kbf.videos[t.dataset.kbv]; S.kbDirty = true; return; }
  if (t.dataset.kbd && S.kbf) { S.kbf.demos[t.dataset.kbd] = t.value ? { id: t.value, ok: false } : null; S.kbDirty = true; softRender(); return; } // demo cambiata = da riconfermare
  if (t.dataset.kbok && S.kbf) { const x = S.kbf.demos[t.dataset.kbok]; if (x) x.ok = t.checked; S.kbDirty = true; softRender(); return; }
  if (t.dataset.abAt && S.acad) { S.acad.lives[Number(t.dataset.abAt)].at = t.value ? new Date(t.value).toISOString() : ''; S.acDirty = true; return; }
  if (t.dataset.palso && S.draft) { const e = new Set(S.draft.alsoIn || []); t.checked ? e.add(t.dataset.palso) : e.delete(t.dataset.palso); S.draft.alsoIn = [...e]; S.dirty = true; return; }
  if (t.dataset.peq && S.draft) { const e = new Set(S.draft.equipment || []); t.checked ? e.add(t.dataset.peq) : e.delete(t.dataset.peq); S.draft.equipment = [...e]; S.dirty = true; return; }
  if (t.dataset.b && S.draft) {
    const v = t.type === 'checkbox' ? t.checked : t.type === 'number' ? (t.value === '' ? '' : Number(t.value)) : t.value;
    setPath(S.draft, t.dataset.b, v);
    S.dirty = true;
    if (t.tagName === 'SELECT' || t.type === 'checkbox' || /^(startDate|endDate|weeks)$/.test(t.dataset.b) || /\.(minutes|every|cap|rounds|work|rest|restRounds|week|url|ladderStep|ladderUpDown|ladderPeak|restSlot|peak|from|to|step|updown|seconds|restAfter)$/.test(t.dataset.b)) softRender();
  }
  if (t.dataset.exf) {
    const ex = S.exercises.find((x) => x.id === S.exId);
    ex[t.dataset.exf] = t.dataset.exf === 'fsX' ? Number(t.value) : t.value;
    if (t.dataset.exf === 'fsX') { const v = document.getElementById('fsprev'); if (v) v.style.objectPosition = `${t.value}% 50%`; }
    const v = document.getElementById('exvid');
    if (t.dataset.exf === 'repsInVideo' && Number(t.value) > 0 && v?.duration) {
      ex.secPerRep = String(Math.round((v.duration / Number(t.value)) * 10) / 10);
      document.getElementById('spr').value = ex.secPerRep;
    }
  }
  if (t.dataset.bd) {
    const [kind, id, field] = t.dataset.bd.split('.');
    const x = S[kind].find((y) => y.id === id);
    x[field] = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value;
    x._dirty = true;
  }
  if (t.dataset.plan) { const [i, f] = t.dataset.plan.split('.'); S.settings.plans[Number(i)][f] = t.type === 'checkbox' ? t.checked : t.value; }
  if (t.dataset.promo) { S.settings.promo ||= {}; const k = t.dataset.promo; S.settings.promo[k] = t.type === 'checkbox' ? t.checked : k === 'plan' ? Number(t.value) : t.value.trim(); }
  if (t.dataset.set) S.settings[t.dataset.set] = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value;
  if (['ms', 'mt', 'mk', 'mb', 'ml'].includes(t.id)) {
    S.md[{ ms: 'subject', mt: 'text', mk: 'link', mb: 'btn', ml: 'label' }[t.id]] = t.value;
    const pos = t.selectionStart; softRender(); const el = document.getElementById(t.id); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch {} }
  }
  if (t.id === 'mp') { S.mp = t.value; const pos = t.selectionStart; softRender(); const el = document.getElementById('mp'); el?.focus(); try { el.setSelectionRange(pos, pos); } catch {} }
  if (t.id === 'uq') { S.uq = t.value; const pos = t.selectionStart; softRender(); const el = document.getElementById('uq'); el?.focus(); try { el.setSelectionRange(pos, pos); } catch {} } // il cursore resta dov'era (prima tornava all'inizio e si scriveva al contrario)
  if (t.id === 'exlistq') {
    S.exQ = t.value;
    root.querySelectorAll('.side .it[data-ex]').forEach((b) => { b.hidden = !exMatch(S.exercises.find((x) => x.id === b.dataset.ex) || {}, S.exQ); });
  }
  if (t.classList.contains('exq')) {
    const res = t.nextElementSibling, q = t.value.trim();
    const hits = q ? S.exercises.filter((x) => x.id !== t.dataset.skip && exMatch(x, q)).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 8) : [];
    res.innerHTML = hits.map((x) => `<button type="button" class="exhit" data-pick="${x.id}"><b>${esc(x.name)}</b><small>${esc(x.category || '')}</small></button>`).join('') || (q ? '<div class="muted small" style="padding:8px">Nessun esercizio trovato</div>' : '');
    res.hidden = !q;
  }
});
// Scelta dai risultati della ricerca: imposta il menu e salva come se l'avessi scelto lì
function pickExercise(btn) {
  const box = btn.closest('.exsel'), sel = box.querySelector('select');
  sel.value = btn.dataset.pick;
  box.querySelector('.exq').value = '';
  box.querySelector('.exres').hidden = true;
  sel.dispatchEvent(new Event('input', { bubbles: true }));
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}
root.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.classList?.contains('exq')) { e.preventDefault(); const first = e.target.nextElementSibling.querySelector('.exhit'); if (first) pickExercise(first); }
});

// Ridisegna senza perdere il punto in cui stavi scrivendo.
function softRender() {
  const a = document.activeElement?.dataset?.b;
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
  if (a) { const el = root.querySelector(`[data-b="${a}"]`); el?.focus?.(); }
}

root.addEventListener('change', async (e) => {
  if (e.target.dataset.actInput === 'stages' && S.draft) { // fasi: "4, 4, 4" → [4, 4, 4], e le settimane totali si calcolano da sole
    const st = (e.target.value.match(/\d+/g) || []).map(Number).filter((n) => n > 0);
    S.draft.stages = st; if (st.length) S.draft.weeks = st.reduce((x, y) => x + y, 0);
    S.dirty = true; return softRender();
  }
  const t = e.target;
  // candidature del coaching: stato, percorso e note si salvano subito
  if (t.dataset.apst || t.dataset.appath || t.dataset.apnote) {
    const id = t.dataset.apst || t.dataset.appath || t.dataset.apnote;
    const body = t.dataset.apst ? { status: t.value } : t.dataset.appath ? { path: t.value } : { note: t.value };
    const r = await call('PUT', `/api/admin/applications/${id}`, body);
    S.apps = await call('GET', '/api/admin/applications');
    if (t.dataset.apst) { toast(r.status === 'pagata' ? 'Pagata: link d\'accesso creato, copialo e mandalo' : 'Stato aggiornato'); return render(); }
    return toast('Salvato');
  }
  if (t.id === 'vzoom') {
    await call('PUT', '/api/admin/settings', { videoZoom: Number(t.value) });
    S.settings.videoZoom = Number(t.value);
    return toast(Number(t.value) === 1 ? 'Video senza zoom' : `Video ingranditi del ${Math.round((Number(t.value) - 1) * 100)}%`);
  }
  if (t.id === 'pace') {
    await call('PUT', '/api/admin/settings', { paceFactor: Number(t.value) });
    S.settings.paceFactor = Number(t.value); setPace(S.settings.paceFactor);
    return toast(Number(t.value) === 1 ? 'Ritmo come nei video demo' : `Ripetizioni ${Math.round((Number(t.value) - 1) * 100)}% più lente per tutti`);
  }
  if (t.id === 'mg') { S.mg = t.value; return render(); }
  if (t.id === 'mhour') {
    await call('PUT', '/api/admin/settings', { trialMailHour: Number(t.value) });
    S.settings.trialMailHour = S.mail.hour = Number(t.value);
    return toast(`Email della prova ogni mattina alle ${t.value}:00`);
  }
  if (t.id === 'khour') {
    await call('PUT', '/api/admin/settings', { kalosHour: Number(t.value) });
    S.settings.kalosHour = S.kalos.hour = Number(t.value);
    return toast(`Lettura da Kalos ogni giorno alle ${t.value}:00`);
  }
  if (!t.dataset.upload || !t.files[0]) return;
  const bar = document.getElementById('upbar');
  try {
    const welcome = t.dataset.upload === 'welcome' || t.dataset.upload.startsWith('rbv:') || t.dataset.upload.startsWith('kbv:'); // le spiegazioni di REBUILD e KB FOUNDATIONS hanno la voce
    const url = await uploadFile(t.files[0], (f) => { const b = welcome ? document.getElementById('wbar') : bar; if (b) b.style.width = `${f * 100}%`; },
      t.dataset.upload.startsWith('rbv:') ? '?audio=1&raw=1' : welcome ? '?audio=1' : ''); // REBUILD resta in Full HD com'è (sotto i 15 MB; oltre, il server lo porta a 720p)
    if (t.dataset.upload === 'ex-video' || t.dataset.upload === 'ex-videobox') {
      const ex = S.exercises.find((x) => x.id === S.exId);
      ex[t.dataset.upload === 'ex-video' ? 'video' : 'videoBox'] = url.url || url;
      await call('PUT', `/api/admin/exercises/${ex.id}`, ex);
      toast(url.after ? `Video pronto: da ${Math.round(url.before / 1048576)} MB a ${(url.after / 1048576).toFixed(1)} MB` : 'Video caricato');
    } else if (t.dataset.upload === 'welcome') {
      S.settings.welcomeVideo = (await call('PUT', '/api/admin/settings', { welcomeVideo: String(url) })).welcomeVideo; // si salva subito, senza dover premere Salva
      toast('Video di benvenuto caricato e attivo');
    } else if (t.dataset.upload.startsWith('kbv:')) {
      (S.kbf.videos[t.dataset.upload.slice(4)] ||= {}).url = String(url); S.kbDirty = true;
      toast('Video caricato · ricordati di salvare');
    } else if (t.dataset.upload.startsWith('rbv:')) {
      (S.rb.videos[t.dataset.upload.slice(4)] ||= {}).url = String(url); S.rbDirty = true;
      toast('Video caricato · ricordati di salvare');
    } else if (t.dataset.upload === 'logo') {
      S.settings.logo = String(url);
      toast('Logo caricato · ricordati di salvare');
    } else if (t.dataset.upload.startsWith('tip:')) {
      const x = S.tips.find((y) => y.id === t.dataset.upload.slice(4));
      x.image = String(url); x._dirty = true;
    } else if (t.dataset.upload === 'cover') {
      S.draft.cover = String(url); S.dirty = true;
      toast('Copertina caricata · ricordati di salvare');
    }
    render();
  } catch (err) { toast(err.message, true); }
});

root.addEventListener('click', async (e) => {
  const hit = e.target.closest('[data-pick]');
  if (hit) return pickExercise(hit);
  const t = e.target.closest('[data-tab],[data-ex],[data-prog],[data-act],[data-grant],[data-uf]');
  if (!t) return;
  try {
    if (t.dataset.uf) { S.uf = t.dataset.uf; return render(); }
    if (t.dataset.grant) {
      const u = S.users.find((y) => y.id === t.dataset.id), m = Number(t.dataset.grant);
      if (!confirm(`Aggiungere ${m === 12 ? '1 anno' : m + (m === 1 ? ' mese' : ' mesi')} di accesso a ${u.name}?`)) return;
      Object.assign(u, await call('POST', `/api/admin/users/${u.id}/access`, { months: m }));
      toast(`Attivo fino al ${fmtDate(u.accessUntil)}`);
      return softRender();
    }
    if (t.dataset.tab) {
      S.tab = t.dataset.tab;
      if (S.tab === 'funnel') { S.funnel = null; render(); [S.funnel, S.conv, S.leads] = await Promise.all([call('GET', '/api/admin/funnel'), call('GET', `/api/admin/conversions?days=${S.convDays || 30}`).catch(() => null), call('GET', '/api/admin/leads').catch(() => null)]); }
      if (S.tab === 'academy') { S.acad = null; render(); S.acad = await call('GET', '/api/admin/academy'); }
      if (S.tab === 'rebuild') { S.rb = null; render(); S.rb = await call('GET', '/api/admin/rebuild'); }
      if (S.tab === 'shop') { S.shop = null; render(); S.shop = await call('GET', '/api/admin/shop'); }
      if (S.tab === 'invita') { S.inv = null; render(); S.inv = await call('GET', '/api/admin/referral'); }
      if (S.tab === 'kbf') { S.kbf = null; render(); S.kbf = await call('GET', '/api/admin/kbf'); }
      if (S.tab === 'ig') { S.ig = null; render(); S.ig = await call('GET', '/api/admin/igbot'); }
      if (S.tab === 'coaching') { S.coaching = null; render(); [S.coaching, S.apps] = await Promise.all([call('GET', '/api/admin/coaching'), call('GET', '/api/admin/applications').catch(() => null)]); }
      if (S.tab === 'kalos') { S.kalos = null; render(); S.kalos = await call('GET', '/api/admin/kalos'); }
      if (S.tab === 'email') { S.mail = null; render(); [S.mail, S.kalos] = await Promise.all([call('GET', '/api/admin/mail').catch(() => null), call('GET', '/api/admin/kalos').catch(() => ({ clients: [] }))]); }
      if (S.tab === 'settings') { S.mail = null; render(); [S.mail, S.coach, S.fu] = await Promise.all([call('GET', '/api/admin/mail').catch(() => null), call('GET', '/api/admin/coach-replies').catch(() => null), call('GET', '/api/admin/followup').catch(() => null)]); }
      return render();
    }
    if (t.dataset.ex) { S.exId = t.dataset.ex; render(); return window.scrollTo(0, 0); }
    if (t.dataset.prog) {
      if (S.dirty && !confirm('Ci sono modifiche non salvate. Continuare?')) return;
      S.progId = t.dataset.prog; S.draft = structuredClone(S.programs.find((x) => x.id === S.progId)); S.dirty = false; S.setOpen = false;
      render(); return window.scrollTo(0, 0);
    }
    const act = t.dataset.act;
    const path = t.dataset.path;
    switch (act) {
      case 'ex-new': { const x = await call('POST', '/api/admin/exercises', { name: 'Nuovo esercizio' }); S.exercises.push(x); S.exId = x.id; render(); window.scrollTo(0, 0); return; }
      case 'ex-save': { const x = S.exercises.find((y) => y.id === S.exId); await call('PUT', `/api/admin/exercises/${x.id}`, x);
        // aggiorna i collegamenti automatici senza perdere quello che stai scrivendo altrove
        for (const f of await call('GET', '/api/admin/exercises')) {
          const o = S.exercises.find((y) => y.id === f.id);
          if (!o) S.exercises.push(f); else if (o.id !== S.exId) { o.easierId = f.easierId; o.harderId = f.harderId; }
        }
        toast('Esercizio salvato'); break; }
      case 'ex-del': if (!confirm('Eliminare questo esercizio?')) return; await call('DELETE', `/api/admin/exercises/${S.exId}`); S.exercises = await call('GET', '/api/admin/exercises'); S.exId = null; break;
      case 'p-new': { const x = await call('POST', '/api/admin/programs', {}); S.programs.push(x); S.progId = x.id; S.draft = structuredClone(x); S.dirty = false; render(); window.scrollTo(0, 0); return; }
      case 'p-save': { syncLevels(S.draft); const x = await call('PUT', `/api/admin/programs/${S.draft.id}`, S.draft); S.programs = S.programs.map((y) => (y.id === x.id ? x : y)); S.dirty = false; toast('Programma salvato'); break; }
      case 'p-dup': {
        // copia completa (allenamenti, fasi, blocchi, esercizi) con id nuovi; "Vol. 1" diventa "Vol. 2", nascosta ai membri finché non la pubblichi
        if (S.dirty && !confirm('Ci sono modifiche non salvate: verranno copiate anche quelle nel nuovo programma. Continuare?')) return;
        const copy = JSON.parse(JSON.stringify(S.draft), (k, v) => (k === 'id' ? uid() : v));
        delete copy.id;
        copy.title = /\d+\s*$/.test(copy.title) ? copy.title.replace(/(\d+)\s*$/, (m, n) => String(Number(n) + 1)) : `${copy.title} (copia)`;
        copy.published = false;
        if (copy.kind === 'cycle') { copy.startDate = ''; copy.endDate = ''; }
        const x = await call('POST', '/api/admin/programs', copy);
        S.programs.push(x); S.progId = x.id; S.draft = structuredClone(x); S.dirty = false; S.openWk = {};
        toast(x.kind === 'cycle' ? `Creato "${x.title}" · metti le nuove date e pubblicalo` : `Creato "${x.title}" · è nascosto ai membri finché non lo pubblichi`); render(); window.scrollTo(0, 0); return;
      }
      case 'p-del': if (!confirm('Eliminare il programma e tutti i suoi allenamenti?')) return; await call('DELETE', `/api/admin/programs/${S.draft.id}`); S.programs = S.programs.filter((y) => y.id !== S.draft.id); S.draft = null; S.progId = null; S.dirty = false; break;
      case 'w-add': {
        const w = { id: uid(), title: `Allenamento ${S.draft.workouts.length + 1}`, week: 1, description: '', phases: [{ id: uid(), type: 'warmup', title: 'Riscaldamento', blocks: [] }, { id: uid(), type: 'workout', title: 'Workout', blocks: [] }, { id: uid(), type: 'cooldown', title: 'Defaticamento', blocks: [] }] };
        S.draft.workouts.push(w); S.openWk[w.id] = true; S.dirty = true; break;
      }
      case 'w-toggle': if (e.target.closest('button,a')) return; S.openWk[t.dataset.wid] = !S.openWk[t.dataset.wid]; break;
      case 'w-closeall': S.openWk = {}; break;
      case 'ac-sub': S.acSub = t.dataset.k; break;
      case 'ac-open': { const on = t.checked; if (!confirm(on ? 'Aprire UN-ACADEMY a tutti gli iscritti?' : 'Chiudere UN-ACADEMY? La vedrai solo tu.')) { t.checked = !on; return; } await call('PUT', '/api/admin/academy', { open: on }); S.acad.open = on; toast(on ? 'Academy aperta' : 'Academy chiusa'); break; }
      case 'ac-copen': S.acCourse = t.dataset.id; break;
      case 'ac-cback': S.acCourse = null; break;
      case 'ac-cnew': { const c = { id: uid(), title: 'Nuovo corso', area: AC_AREAS[0], desc: '', icon: 'kb', color: AC_COLORS[0][0], order: S.acad.courses.length + 1, published: false, modules: [{ id: uid(), title: 'Modulo 1', lessons: [] }] }; S.acad.courses.push(c); S.acCourse = c.id; S.acDirty = true; break; }
      case 'ac-madd': { const c = getPath(S.acad, path); (c.modules ||= []).push({ id: uid(), title: `Modulo ${c.modules.length + 1}`, lessons: [] }); S.acDirty = true; break; }
      case 'ac-ladd': { const m = getPath(S.acad, path); (m.lessons ||= []).push({ id: uid(), title: '', video: '', min: '', text: '' }); S.acDirty = true; break; }
      case 'ac-mtoggle': if (e.target.closest('button,a,input')) return; (S.acOpen ||= {})[t.dataset.id] = !(S.acOpen[t.dataset.id] ?? true); break;
      case 'ac-live': S.acad.lives.push({ id: uid(), title: '', at: '', url: '', desc: '' }); S.acDirty = true; break;
      case 'ac-mv': case 'ac-rm': {
        const ks = path.split('.'), i = Number(ks.pop()), arr = getPath(S.acad, ks.join('.'));
        if (act === 'ac-rm') { if (!confirm('Eliminare?')) return; arr.splice(i, 1); } else { const j = i + Number(t.dataset.dir); if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; }
        S.acDirty = true; break;
      }
      case 'rb-sub': S.rbSub = t.dataset.v; break;
      case 'kb-sub': S.kbSub = t.dataset.v; break;
      case 'kb-add': S.kbf[path].push({ name: '', how: '', demo: '' }); S.kbDirty = true; break;
      case 'kb-rm': { const [k, i] = path.split('.'); S.kbf[k].splice(+i, 1); S.kbDirty = true; break; }
      case 'kb-save': {
        const K = S.kbf, body = { title: K.title, subtitle: K.subtitle, videos: K.videos, demos: K.demos, warm: K.warm, cool: K.cool, extras: K.extras, published: K.published };
        try { await call('PUT', '/api/admin/kbf', body); toast('Salvato'); } catch (err) { toast(err.message, true); }
        S.kbf = await call('GET', '/api/admin/kbf'); S.kbDirty = false; break; }
      case 'rb-save': {
        try { await call('PUT', '/api/admin/rebuild', { publishAt: S.rb.publishAt, phases: S.rb.phases, videos: S.rb.videos, demos: S.rb.demos, extras: S.rb.extras }); S.rb = await call('GET', '/api/admin/rebuild'); S.rbDirty = false; toast('Salvato'); }
        catch (err) { toast(err.message, true); } break; }
      case 'rb-phase': { const n = S.rb.phases.length + 1; S.rb.phases.push({ id: 'f' + n + uid().slice(0, 3), title: `Fase ${n}`, desc: '', status: 'draft', blocks: [1, 2].map((b) => ({ id: `f${n}${uid().slice(0, 3)}b${b}`, title: `Blocco ${b}`, weeks: 6, status: 'draft', empty: true })) }); S.rbDirty = true; break; }
      case 'rb-copy': { const [pi, bi] = t.dataset.path.split('.').map(Number), from = S.rb.phases.flatMap((p) => p.blocks).find((b) => b.id === t.dataset.from); if (!from) break;
        const b = S.rb.phases[pi].blocks[bi]; if (!b.empty && !confirm('Sostituire gli allenamenti di questo blocco?')) break;
        Object.assign(b, { scheme: JSON.parse(JSON.stringify(from.scheme)), w: JSON.parse(JSON.stringify(from.w)), weeks: from.weeks, empty: false, status: 'draft' }); S.rbDirty = true; toast('Copiato: ora modifica i numeri e salva'); break; }
      case 'ac-save': { const r = await call('PUT', '/api/admin/academy', { courses: S.acad.courses, lives: S.acad.lives, plans: S.acad.plans }); S.acad.courses = r.courses; S.acad.lives = r.lives; S.acDirty = false; toast('Salvato'); break; }
      case 'inv-on': if (!S.inv.on && !confirm('Accendere Invita e vinci per tutti gli abbonati?')) return; S.inv = await call('PUT', '/api/admin/referral', { on: !S.inv.on }); break;
      case 'inv-save': { const b = { points: {}, prizes: {} }; root.querySelectorAll('[data-inv]').forEach((i) => { const [g, k] = i.dataset.inv.split('.'); b[g][k] = i.value; }); S.inv = await call('PUT', '/api/admin/referral', b); toast('Salvato'); break; }
      case 'inv-no': if (!confirm('Rifiutare la richiesta? I punti gli tornano.')) return; S.inv = await call('POST', `/api/admin/referral/${t.dataset.id}/reject`); break;
      case 'inv-ok': { const q = S.inv.open.find((x) => x.id === t.dataset.id); if (!confirm(`Dare ${q.title} a ${q.name}?`)) return; t.disabled = true;
        try { S.inv = await call('POST', `/api/admin/referral/${q.id}/approve`, { manual: q.pay === 'stripe' && !S.inv.auto }); toast(q.pay === 'kalos' ? 'Fatto: ricordati di fermare il rinnovo su Kalos' : q.pay === 'stripe' && !S.inv.auto ? 'Fatto: ora sposta il pagamento su Stripe' : 'Premio dato'); }
        catch (err) { if (q.pay !== 'stripe' || !confirm(`${err.message}\n\nVuoi dare lo stesso i mesi nell'app? In questo caso il prossimo pagamento lo devi spostare tu su Stripe, altrimenti paga lo stesso.`)) throw err; S.inv = await call('POST', `/api/admin/referral/${q.id}/approve`, { manual: true }); toast('Fatto: sposta il rinnovo su Stripe'); }
        break; }
      case 'inv-pts': S.inv = await call('POST', '/api/admin/referral/points', { email: document.getElementById('invem').value, pts: document.getElementById('invpt').value, note: document.getElementById('invnt').value }); toast('Punti aggiornati'); break;
      case 'sh-save': {
        const id = t.dataset.id, v = (k) => document.querySelector(`[data-sh="${id}.${k}"]`);
        const body = Object.fromEntries(['title', 'sub', 'price', 'was', 'link', 'linkId', 'video', 'desc'].map((k) => [k, v(k).value.trim()]));
        body.status = v('status').value;
        if (body.status === 'published' && !body.link) return toast('Per metterlo in vendita serve il Payment Link di Stripe', true);
        await call('PUT', `/api/admin/shop/products/${id}`, body); S.shop = await call('GET', '/api/admin/shop'); toast('Salvato'); break;
      }
      case 'sh-grant': {
        const email = document.getElementById('shem').value.trim(), pid = document.getElementById('shpid').value; if (!email) return toast('Scrivi l\'email', true);
        if (!confirm(`Dare ${S.shop.products.find((p) => p.id === pid).title} a ${email}? Gli arriva l'email per entrare.`)) return;
        await call('POST', '/api/admin/shop/grant', { email, pid }); toast('Fatto: email mandata'); S.shop = await call('GET', '/api/admin/shop'); break;
      }
      case 'sh-revoke': if (!confirm(`Togliere ${t.dataset.pid} a ${t.dataset.email}?`)) return; await call('POST', '/api/admin/shop/revoke', { email: t.dataset.email, pid: t.dataset.pid }); S.shop = await call('GET', '/api/admin/shop'); break;
      case 'ac-grant': {
        const email = document.getElementById('acem').value.trim(); if (!email) return toast('Scrivi l\'email', true);
        const r = await call('POST', '/api/admin/academy/access', { email, plan: document.getElementById('acplan').value, months: Number(document.getElementById('acmonths').value) });
        toast(r.now ? `Attivo per ${r.name} fino al ${fmtDate(r.until)}` : `Pre-attivato fino al ${fmtDate(r.until)}: si attiva quando crea l'account`);
        S.acad = await call('GET', '/api/admin/academy'); break;
      }
      case 'ac-revoke': if (!confirm(`Togliere l'accesso a ${t.dataset.email}?`)) return; await call('DELETE', `/api/admin/academy/access/${encodeURIComponent(t.dataset.email)}`); S.acad = await call('GET', '/api/admin/academy'); break;
      case 'det-toggle': S.openDet[t.dataset.wid] = !S.openDet[t.dataset.wid]; break;
      case 'set-toggle': S.setOpen = !(S.setOpen || !(S.draft.workouts || []).length); break;
      case 'ph-toggle': if (e.target.closest('button,a,input,select')) return; S.openPh[t.dataset.key] = !S.openPh[t.dataset.key]; break;
      case 'ph-all': { const n = Number(t.dataset.n), all = Array.from({ length: n }, (_, i) => S.openPh[`${t.dataset.wid}:${i}`]).every(Boolean); for (let i = 0; i < n; i++) S.openPh[`${t.dataset.wid}:${i}`] = !all; break; }
      case 'bl-toggle': if (e.target.closest('button,a,input,select')) return; S.shutBl[t.dataset.key] = !S.shutBl[t.dataset.key]; break;
      case 'w-dup': {
        const src = S.draft.workouts[Number(t.dataset.wi)];
        const copy = JSON.parse(JSON.stringify(src), (k, v) => (k === 'id' ? uid() : v));
        copy.title = src.title + ' (copia)';
        S.draft.workouts.splice(Number(t.dataset.wi) + 1, 0, copy); S.dirty = true; break;
      }
      case 'w-up': case 'w-down': case 'w-del': {
        const i = Number(t.dataset.wi), arr = S.draft.workouts;
        if (act === 'w-del') { if (!confirm('Eliminare questo allenamento?')) return; arr.splice(i, 1); }
        else { const j = act === 'w-up' ? i - 1 : i + 1; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; }
        S.dirty = true; break;
      }
      case 'ph-add': { const w = getPath(S.draft, path); w.phases.push({ id: uid(), type: t.dataset.type, title: PHASE_TYPES[t.dataset.type], blocks: [] }); S.openPh[`${w.id}:${w.phases.length - 1}`] = true; S.dirty = true; break; }
      case 'b-add': {
        const defaults = { emom: { rounds: 10, every: 60 }, amrap: { cap: 12 }, fortime: { rounds: 3, cap: 0 }, intervals: { rounds: 3, work: 40, rest: 20, restRounds: 60 }, sets: { rounds: 3, rest: 60 }, ladder: { from: 1, to: 10, step: 1, rest: 0, updown: false }, video: { minutes: 20, url: '' }, rest: { seconds: 60 } }[t.dataset.type];
        getPath(S.draft, path).blocks.push({ id: uid(), type: t.dataset.type, title: '', notes: '', items: [], ...defaults }); S.dirty = true; break;
      }
      case 'plan-add': (S.settings.plans ||= []).push({ title: '', price: '', period: 'al mese', note: '', url: '', best: false }); break;
      case 'kalos-f': S.kf = t.dataset.f; break;
      case 'u-trial': {
        try { const r = await call('POST', `/api/admin/users/${t.dataset.id}/trial`); toast(`Prova attiva fino al ${fmtDate(r.trialUntil)}`); S.users = await call('GET', '/api/admin/users'); } catch (err) { toast(err.message, true); }
        break;
      }
      case 'u-reset': {
        const { link } = await call('POST', `/api/admin/users/${t.dataset.id}/reset-link`);
        try { await navigator.clipboard.writeText(link); toast('Link copiato (vale 1 ora): mandalo al cliente'); } catch { prompt('Link per la nuova password (vale 1 ora):', link); }
        return;
      }
      case 'mail-send': {
        const d = S.md, rec = mailRecipients();
        if (!d.label.trim() || !d.subject.trim() || !d.text.trim()) return toast('Scrivi nome dell\'invio, oggetto e testo', true);
        if (!confirm(`Inviare "${d.subject}" a ${rec.length} persone?`)) return;
        try {
          const r = await call('POST', '/api/admin/campaign', { label: d.label.trim(), subject: d.subject, body: `${d.text}${d.link ? `\n\n${d.btn || 'Apri'}: ${d.link}` : ''}`, htmlBody: mailHtml(d.text, d.link, d.btn), recipients: rec });
          toast(`Invio partito a ${r.total} persone${r.skipped ? ` (${r.skipped} saltate: già ricevuta o doppie)` : ''}`);
          if (S.mg === 'kexp') await call('POST', '/api/admin/kalos/invited', { emails: rec.map((x) => x.email), label: d.label.trim() });
          S.md = null;
        } catch (err) { return toast(err.message, true); }
        S.mail = await call('GET', '/api/admin/mail'); break;
      }
      case 'mail-test': {
        const d = S.tab === 'email' && S.md;
        const payload = d && d.subject ? { subject: d.subject, body: `${d.text}${d.link ? `\n\n${d.btn || 'Apri'}: ${d.link}` : ''}`, htmlBody: mailHtml(d.text, d.link, d.btn) } : {};
        try { await call('POST', '/api/admin/mail/test', payload); toast('Email di prova inviata: controlla la tua casella'); } catch (err) { toast(err.message, true); }
        return;
      }
      case 'src-period': S.sp = Number(t.dataset.d); break;
      case 'fu-test': { await call('POST', '/api/admin/followup/test', { n: Number(t.dataset.n) }); toast('Esempio mandato alla Gmail dell\'app'); break; }
      case 'mail-run': { const r = await call('POST', '/api/admin/mail/run'); toast(r.log ? `Inviate ${r.log.sent}${r.log.failed ? `, ${r.log.failed} errori` : ''}` : 'Niente da inviare'); S.mail = await call('GET', '/api/admin/mail'); break; }
      case 'kalos-run': {
        S.kalos.running = true; render();
        try { const r = await call('POST', '/api/admin/kalos/run'); toast(r.ok ? `Letti ${r.total} clienti da Kalos` : `Errore: ${r.error}`, !r.ok); } catch (err) { toast(err.message, true); }
        S.kalos = await call('GET', '/api/admin/kalos'); break;
      }
      case 'kalos-link': {
        const appEmail = prompt(`Con quale email si è iscritto all'app ${t.dataset.email}?\n(lascia vuoto per scollegare)`);
        if (appEmail === null) return;
        try {
          const r = await call('POST', '/api/admin/kalos/link', { kalosEmail: t.dataset.email, appEmail });
          toast(appEmail ? `Collegato${r.accessUntil ? ` · accesso fino al ${fmtDate(r.accessUntil)}` : ''}` : 'Scollegato');
        } catch (err) { return toast(err.message, true); }
        [S.kalos, S.users] = await Promise.all([call('GET', '/api/admin/kalos'), call('GET', '/api/admin/users')]); break;
      }
      case 'kalos-copy': {
        const txt = S.kalos.clients.filter((c) => c.status === (S.kf || 'attivo') && !c.invited).map((c) => c.email).join('\n');
        try { await navigator.clipboard.writeText(txt); toast('Email copiate'); } catch { prompt('Copia le email:', txt.replace(/\n/g, ', ')); }
        return;
      }
      case 'welcome-rm': if (!confirm('Togliere il video di benvenuto?')) return; await call('PUT', '/api/admin/settings', { welcomeVideo: '' }); S.settings.welcomeVideo = ''; toast('Video tolto'); break;
      case 'plan-rm': if (!confirm('Eliminare questo piano?')) return; S.settings.plans.splice(Number(t.dataset.i), 1); break;
      case 'copy-trial': { try { await navigator.clipboard.writeText(`${APP}/#/prova`); toast('Link copiato'); } catch { prompt('Copia il link:', `${APP}/#/prova`); } return; }
      case 'b-dup': {
        const { arr, i } = parentOf(path);
        arr.splice(i + 1, 0, JSON.parse(JSON.stringify(arr[i]), (k, v) => (k === 'id' ? uid() : v))); S.dirty = true; break;
      }
      case 'lv-add': getPath(S.draft, path).levels = Array.from({ length: 4 }, () => ({ exerciseId: '', reps: '' })); S.dirty = true; break;
      case 'i-add': getPath(S.draft, path).items.push({ exerciseId: '', reps: '', notes: '' }); S.dirty = true; break;
      case 'mv-up': case 'mv-down': case 'rm': {
        const { arr, i } = parentOf(path);
        if (act === 'rm') { if (!confirm('Eliminare?')) return; arr.splice(i, 1); }
        else { const j = act === 'mv-up' ? i - 1 : i + 1; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; }
        S.dirty = true; break;
      }
      case 'bd-new': { const x = await call('POST', `/api/admin/${t.dataset.kind}`, {}); S[t.dataset.kind].unshift(x); break; }
      case 'bd-save': {
        const x = S[t.dataset.kind].find((y) => y.id === t.dataset.id);
        const { _dirty, ...clean } = x;
        Object.assign(x, await call('PUT', `/api/admin/${t.dataset.kind}/${x.id}`, clean)); delete x._dirty;
        toast('Salvato'); break;
      }
      case 'bd-del': if (!confirm('Eliminare?')) return; await call('DELETE', `/api/admin/${t.dataset.kind}/${t.dataset.id}`); S[t.dataset.kind] = S[t.dataset.kind].filter((y) => y.id !== t.dataset.id); break;
      case 'u-del': if (!confirm('Eliminare questo membro e tutti i suoi dati (foto comprese)?')) return; await call('DELETE', `/api/admin/users/${t.dataset.id}`); S.users = S.users.filter((y) => y.id !== t.dataset.id); break;
      case 'clips-zip': { const r = await call('POST', '/api/admin/clips-token'); toast('Download avviato: è un file grande, lascia finire'); location.href = r.url; break; }
      case 'ex-unvideobox': { const x = S.exercises.find((y) => y.id === S.exId); x.videoBox = ''; await call('PUT', `/api/admin/exercises/${x.id}`, x); toast('Video del riquadro tolto'); break; }
      case 'ex-unvideo': { const x = S.exercises.find((y) => y.id === S.exId); x.video = ''; await call('PUT', `/api/admin/exercises/${x.id}`, x); toast('Video tolto'); break; }
      case 'ex-back': S.exId = null; render(); return window.scrollTo(0, 0);
      case 'p-back':
        if (S.dirty && !confirm('Ci sono modifiche non salvate. Tornare all\'elenco?')) return;
        S.progId = null; S.draft = null; S.dirty = false; render(); return window.scrollTo(0, 0);
      case 'u-open': S.openU[t.dataset.id] = !S.openU[t.dataset.id]; break;
      case 'revoke': {
        const u = S.users.find((y) => y.id === t.dataset.id);
        if (!confirm(`Revocare l'accesso a ${u.name}?`)) return;
        Object.assign(u, await call('POST', `/api/admin/users/${u.id}/access`, { revoke: true })); toast('Accesso revocato'); break;
      }
      case 'nut-free': {
        const u = S.users.find((y) => y.id === t.dataset.id);
        u.nutrition = await call('PUT', `/api/admin/users/${u.id}/nutrition`, { byCoach: false, note: u.nutrition.note }); toast('Ora sceglie il membro'); break;
      }
      case 'pend-del': await call('DELETE', `/api/admin/pending/${encodeURIComponent(t.dataset.email)}`); delete S.pending[t.dataset.email]; break;
      case 'staff-del': if (!confirm('Rimuovere questo delegato?')) return; await call('DELETE', `/api/admin/staff/${t.dataset.id}`); S.staff = S.staff.filter((y) => y.id !== t.dataset.id); break;
      case 'topic-add': S.settings.topics = [...readTopics(), { id: Math.random().toString(36).slice(2, 10), emoji: '💬', title: '', desc: '' }]; break;
      case 'topic-up': { const l = readTopics(), i = Number(t.dataset.i); [l[i - 1], l[i]] = [l[i], l[i - 1]]; S.settings.topics = l; break; }
      case 'topic-del': { const l = readTopics(), x = l[Number(t.dataset.i)]; if (x.title && !confirm(`Togliere il gruppo "${x.title}"? I suoi messaggi spariscono dall'app.`)) return; l.splice(Number(t.dataset.i), 1); S.settings.topics = l; S.settings = await call('PUT', '/api/admin/settings', { topics: l }); toast('Gruppo tolto'); break; }
      case 'topic-save': { const l = readTopics().filter((x) => x.title); S.settings = await call('PUT', '/api/admin/settings', { topics: l }); toast('Gruppi salvati'); break; }
      case 'mod-del': if (!confirm('Eliminare il messaggio per tutti?')) return; await call('DELETE', `/api/admin/moderation/messages/${t.dataset.id}`); S.mod = await call('GET', '/api/admin/moderation'); toast('Messaggio eliminato'); break;
      case 'mod-ignore': await call('DELETE', `/api/admin/moderation/reports/${t.dataset.id}`); S.mod = await call('GET', '/api/admin/moderation'); break;
      case 'mod-ban': {
        const ban = t.dataset.ban === '1';
        if (ban && !confirm('Escludere questo membro dalla community?')) return;
        await call('POST', `/api/admin/moderation/ban/${t.dataset.id}`, { banned: ban }); S.mod = await call('GET', '/api/admin/moderation');
        toast(ban ? 'Escluso dalla community' : 'Riammesso'); break;
      }
      case 'rc-toggle': { const on = !S.settings.recipesCoaching; S.settings = await call('PUT', '/api/admin/settings', { recipesCoaching: on }); toast(on ? 'Ricette accese per il coaching online' : 'Ricette spente per il coaching online'); break; }
      case 'fn-toggle': { const on = !S.funnel.on; if (on && !confirm('Accendere il funnel? Da oggi chi attiva la prova riceve la nuova sequenza (un contatto al giorno al massimo).')) return;
        await call('PUT', '/api/admin/settings', { funnelOn: on }); S.funnel = await call('GET', '/api/admin/funnel'); toast(on ? 'Funnel acceso' : 'Funnel spento'); break; }
      case 'fn-step': { const off = { ...(S.funnel.off || {}) }; if (t.checked) delete off[t.dataset.id]; else off[t.dataset.id] = true;
        await call('PUT', '/api/admin/settings', { funnelOff: off }); S.funnel = await call('GET', '/api/admin/funnel'); toast('Salvato'); break; }
      case 'fn-save': case 'fn-reset': { const [k, g] = t.dataset.id.split('.'), all = structuredClone(S.funnel.custom || {});
        if (act === 'fn-reset') { if (all[k]) delete all[k][g]; } else {
          const subj = document.querySelector(`[data-fns="${k}.${g}"]`)?.value || '', body = document.querySelector(`[data-fnb="${k}.${g}"]`)?.value || '';
          if (!body.trim()) return toast('Il testo è vuoto', true);
          (all[k] ||= {})[g] = { subject: subj, body }; }
        await call('PUT', '/api/admin/settings', { funnelTexts: all }); S.funnel = await call('GET', '/api/admin/funnel'); toast(act === 'fn-reset' ? 'Testo di partenza ripristinato' : 'Testo salvato'); break; }
      case 'fn-prev': { const [k, g] = t.dataset.id.split('.'); const r = await fetch(`/api/admin/funnel/preview?step=${k}&seg=${g}`, { headers: authHeaders() }); const w = window.open('', '_blank'); if (w) { w.document.write(await r.text()); w.document.close(); } return; }
      case 'fn-test': { const [k, g] = t.dataset.id.split('.'); await call('POST', '/api/admin/funnel/test', { step: k, seg: g }); toast('Email di prova mandata alla Gmail del coach'); return; }
      case 'ci-new': { const r = await call('POST', '/api/admin/coaching/invite', { note: document.getElementById('cinote')?.value || '' }); try { await navigator.clipboard.writeText(r.url); toast('Link creato e copiato: mandalo in privato'); } catch { toast('Link creato'); } S.coaching = await call('GET', '/api/admin/coaching'); break; }
      case 'and-load': S.andT = await call('GET', '/api/admin/android-testers'); break;
      case 'and-copy': { const txt = S.andT.list.filter((x) => !x.added).map((x) => x.email).join(', '); try { await navigator.clipboard.writeText(txt); toast('Email copiate: incollale nell\'elenco della Play Console'); } catch { prompt('Copia le email:', txt); } return; }
      case 'and-sent': { const em = S.andT.list.filter((x) => !x.added).map((x) => x.email); if (!confirm(`Le hai aggiunte nella Play Console? Mando l'email coi link a ${em.length} persone.`)) return; const r = await call('POST', '/api/admin/android-testers/added', { emails: em }); S.andT.list = r.list; toast(`Email mandate: ${r.sent}`); break; }
      case 'ig-add': S.ig.rules = [...igRulesFromForm(), IG_NEW()]; break;
      case 'ig-rm': if (!confirm('Eliminare questa regola?')) return; S.ig.rules = igRulesFromForm().filter((r) => r.id !== t.dataset.id); break;
      case 'ig-save': S.ig = await call('PUT', '/api/admin/igbot', { rules: igRulesFromForm() }); toast('Regole salvate'); break;
      case 'ig-toggle': S.ig = await call('PUT', '/api/admin/igbot', { on: !S.ig.on, rules: igRulesFromForm() }); toast(S.ig.on ? 'Acceso' : 'Spento'); break;
      case 'ig-keys': { const token = root.querySelector('#ig-token').value.trim(), secret = root.querySelector('#ig-secret').value.trim(); if (!token && !secret) return toast('Incolla token e/o chiave segreta', true);
        S.ig = await call('PUT', '/api/admin/igbot', { token, secret, rules: igRulesFromForm() }); toast(S.ig.connErr ? 'Salvato, ma il collegamento non va' : 'Salvato', !!S.ig.connErr); break; }
      case 'ig-connect': S.ig = await call('POST', '/api/admin/igbot/connect'); toast(S.ig.connErr ? 'Collegamento non riuscito' : 'Collegato', !!S.ig.connErr); break;
      case 'ig-test': { const r = await call('POST', '/api/admin/igbot/test', { text: root.querySelector('#ig-try').value, where: root.querySelector('#ig-where').value }); const o = root.querySelector('#ig-tryout');
        o.innerHTML = r.rule ? `Scatta <b>${esc(r.rule)}</b> (regole salvate).${r.reply ? `<br>Sotto il commento: “${esc(r.reply)}”` : ''}<br>DM: “${esc(r.text)}”${r.url ? `<br>Bottone <b>${esc(r.btn || '—')}</b> → ${esc(r.url)}` : ''}` : 'Nessuna regola attiva scatta con questo testo.'; return; }
      case 'leads-copy': { const txt = S.leads.leads.filter((l) => !l.unsub).map((l) => l.email).join(', '); try { await navigator.clipboard.writeText(txt); toast('Email copiate'); } catch { prompt('Copia le email:', txt); } return; }
      case 'conv-days': S.convDays = Number(t.dataset.d); S.conv = await call('GET', `/api/admin/conversions?days=${S.convDays}`); break;
      case 'ap-f': S.apF = t.dataset.f; return render();
      case 'cg-save': { const v = (id) => document.getElementById(id)?.value.trim() || ''; S.settings = await call('PUT', '/api/admin/settings', { coachingMax: Math.max(0, Number(v('cg-max')) || 0), coachingOutside: Math.max(0, Number(v('cg-out')) || 0), coachingFreeShow: v('cg-show') === '' ? '' : Math.max(0, Number(v('cg-show')) || 0), coachingBookUrl: v('cg-book'), coachingReviews: document.getElementById('cg-revs')?.value || '', coachingPay: { ...(S.settings.coachingPay || {}), ...Object.fromEntries(['m31', 'm61', 'm121'].map((k) => [k, v('cg-' + k)])) } }); S.apps = await call('GET', '/api/admin/applications'); toast('Impostazioni del coaching salvate'); break; }
      case 'ap-pay': { const a = S.apps.list.find((x) => x.id === t.dataset.id), link = payLink(a); if (!link) { alert('Manca il link di pagamento per questo percorso: mettilo in ⚙️ Impostazioni del coaching.'); return; }
        const txt = `Ciao ${a.name.split(/\s+/)[0]}! Come ci siamo detti in call, partiamo con il percorso di ${{ m6: '6 mesi', m12: '12 mesi', evolution: '24 settimane', transform: '12 settimane' }[a.path] || '3 mesi'}. Ecco il link per l'iscrizione:\n${link}\n\nAppena è fatto ti mando l'accesso alla tua area nell'app. Daje!\nAlessio`;
        try { await navigator.clipboard.writeText(txt); toast('Messaggio copiato: incollalo su WhatsApp o email'); } catch { prompt('Copia il messaggio:', txt); } return; }
      case 'ap-inv': { const a = S.apps.list.find((x) => x.id === t.dataset.id);
        const txt = `Ciao ${a.name.split(/\s+/)[0]}, pagamento ricevuto, benvenuto in UN-COACHING! 🔥\nApri questo link dal telefono, iscriviti con la tua email (${a.email}) ed entri nella tua area riservata:\n${a.inviteUrl}\n\nIl link vale solo per te. Ci sentiamo lì!\nAlessio`;
        try { await navigator.clipboard.writeText(txt); toast('Messaggio copiato: incollalo su WhatsApp o email'); } catch { prompt('Copia il messaggio:', txt); } return; }
      case 'ap-del': if (!confirm('Eliminare questa candidatura?')) return; await call('DELETE', `/api/admin/applications/${t.dataset.id}`); S.apps = await call('GET', '/api/admin/applications'); toast('Eliminata'); break;
      case 'ci-copy': try { await navigator.clipboard.writeText(t.dataset.url); toast('Link copiato'); } catch { prompt('Copia il link:', t.dataset.url); } return;
      case 'cp-new': { const x = await call('POST', `/api/admin/coaching/${t.dataset.id}/program`, {}); S.programs.push(x); S.tab = 'programs'; S.progId = x.id; S.draft = structuredClone(x); S.dirty = false; S.openWk = {}; render(); window.scrollTo(0, 0); return; }
      case 'cp-open': { const x = S.programs.find((y) => y.id === t.dataset.id); if (!x) return; S.tab = 'programs'; S.progId = x.id; S.draft = structuredClone(x); S.dirty = false; render(); window.scrollTo(0, 0); return; }
      case 'cc-off': if (!confirm('Togliere questo cliente dal coaching online? Non vedrà più la sua scheda e la chat Coach.')) return; await call('POST', `/api/admin/users/${t.dataset.id}/coaching`, { on: false }); S.coaching = await call('GET', '/api/admin/coaching'); toast('Tolto dal coaching'); break;
      case 'cs-goal': { const v = Number(document.querySelector(`[data-sgoal="${t.dataset.id}"]`)?.value) || 0; await call('PUT', `/api/admin/users/${t.dataset.id}/step-goal`, { goal: v }); S.coaching = await call('GET', '/api/admin/coaching'); toast(v ? 'Obiettivo passi salvato' : 'Obiettivo passi tolto'); break; }
      case 'coach-reply': { // risposta nella chat privata a nome di UN-COACH
        const ta = document.querySelector(`[data-crtext="${t.dataset.id}"]`), text = ta?.value.trim();
        if (!text) return toast('Scrivi il messaggio', true);
        await call('POST', '/api/admin/coach-message', { userId: t.dataset.id, text });
        if (S.tab === 'coaching') S.coaching = await call('GET', '/api/admin/coaching'); else S.coach = await call('GET', '/api/admin/coach-replies');
        toast('Messaggio inviato nella chat'); break;
      }
      case 'logout': localStorage.removeItem('adminKey'); localStorage.removeItem('staffToken'); KEY = ''; TOKEN = ''; return start();
      case 'set-save': S.settings = await call('PUT', '/api/admin/settings', S.settings); toast('Impostazioni salvate'); break;
      default: return;
    }
    softRender();
  } catch (err) { toast(err.message, true); }
});

root.addEventListener('submit', async (e) => {
  const f = e.target;
  e.preventDefault();
  try {
    if (f.id === 'bulkf') {
      const r = await call('POST', '/api/admin/pending/bulk', { emails: f.emails.value, months: Number(f.months.value) });
      toast(`${r.total} email: ${r.activated} già iscritti attivati, ${r.pending} pre-attivati`);
      [S.users, S.pending] = await Promise.all([call('GET', '/api/admin/users'), call('GET', '/api/admin/pending')]);
    } else if (f.id === 'pendf') {
      const r = await call('POST', '/api/admin/pending', { email: f.email.value, months: Number(f.months.value) });
      if (r.applied) { toast(`${r.user} era già iscritto: attivo fino al ${fmtDate(r.accessUntil)}`); S.users = await call('GET', '/api/admin/users'); }
      else { toast('Email pre-attivata'); S.pending = await call('GET', '/api/admin/pending'); }
    } else if (f.classList.contains('nutf')) {
      const u = S.users.find((y) => y.id === f.dataset.id);
      const body = { byCoach: true, kcal: f.kcal.value, p: Number(f.p.value), c: Number(f.c.value), f: Number(f.f.value), note: f.note.value };
      u.nutrition = await call('PUT', `/api/admin/users/${u.id}/nutrition`, body);
      toast('Nutrizione impostata');
    } else if (f.id === 'stf') {
      S.staff.push(await call('POST', '/api/admin/staff', { name: f.name.value, email: f.email.value, password: f.password.value }));
      toast('Delegato creato');
    } else return;
    softRender();
  } catch (err) { toast(err.message, true); }
});

window.addEventListener('beforeunload', (e) => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });

start();
