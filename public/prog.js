// PROGRAMMI SINGOLI: catalogo, pagina di vendita (con il consenso obbligatorio) e area personale col programma come un corso.
// Dati da /api/shop/* (shop.js). Le sedute arrivano già calcolate per l'attrezzatura scelta.
import { embedUrl } from '/engine.js';

const $ = document.getElementById('prog');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { me: null, products: [], notice: '', consent: '', p: null, authMode: 'login', openWeek: null };
async function api(method, url, body) {
  const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Errore'), { status: r.status });
  return j;
}
function toast(msg, err) { const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg; document.body.append(t); setTimeout(() => t.remove(), 2600); }
const ini = (n) => String(n || '?').split(/\s+/).map((x) => x[0]).join('').slice(0, 2);
const route = () => { const [h, q = ''] = location.hash.slice(2).split('?'); return { parts: h.split('/').filter(Boolean), q: new URLSearchParams(q) }; };

function shell(body) {
  const me = S.me;
  return `<header><nav class="sitenav" style="display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;padding:6px 14px;background:#111114;border-bottom:1px solid #2c2c34;font:800 12px Montserrat,sans-serif;text-transform:uppercase"><a href="https://www.un-member.com/" style="flex:none;padding:8px 10px;border-radius:9px;color:#b4b4bc">Home</a><a href="https://www.un-member.com/app" style="flex:none;padding:8px 10px;border-radius:9px;color:#b4b4bc">App</a><a href="https://app.un-member.com/programmi" style="flex:none;padding:8px 10px;border-radius:9px;color:#f4f4f5;background:#202026">Programmi</a><a href="https://www.un-member.com/coaching" style="flex:none;padding:8px 10px;border-radius:9px;color:#b4b4bc">Coaching online</a></nav><div class="in"><div class="top"><img src="/img/uncoach.webp" alt="UN-COACH"><a class="brand" href="#/">${me ? 'I MIEI ' : ''}<b>PROGRAMMI</b></a>
    ${me ? `<a class="av ${me.coach ? 'c' : ''}" href="#/profilo" title="${esc(me.name)}">${esc(ini(me.name))}</a>` : '<a class="btn" href="#/entra">Entra</a>'}</div></div></header>
    <main class="in">${body}</main>`;
}

// ---- video a schermo pieno, con l'email di chi guarda in piccolo (scoraggia chi registra e gira il video) ----------------
function playVideo(v, title) {
  const url = v?.url; if (!url) return;
  const emb = /\.(mp4|webm|mov)(\?|#|$)/i.test(url) ? '' : embedUrl(url), m = document.createElement('div');
  m.className = 'vmodal';
  m.innerHTML = `${emb ? `<iframe src="${esc(emb + (emb.includes('?') ? '&' : '?') + 'autoplay=1')}" allow="autoplay; fullscreen" allowfullscreen></iframe>`
    : `<video src="${esc(url)}" controls autoplay playsinline controlslist="nodownload" disablepictureinpicture oncontextmenu="return false"></video>`}
    ${title ? `<div class="t">${esc(title)}</div>` : ''}${S.me ? `<div class="wm">${esc(S.me.email)}</div>` : ''}<button class="x" aria-label="Chiudi">✕</button>`;
  const close = () => { m.querySelector('video')?.pause(); m.remove(); };
  m.querySelector('.x').onclick = close;
  document.body.append(m);
}
const vbtn = (v, label, cls = '') => (v?.url ? `<button class="vbtn ${cls}" data-v="${esc(JSON.stringify({ url: v.url }))}" data-t="${esc(label)}">${esc(label)}</button>` : '');
const bindVideos = () => document.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => playVideo(JSON.parse(b.dataset.v), b.dataset.t)));

// quanto si risparmia col pacchetto rispetto alle fasi prese una per una (0 = non si mostra)
const saves = (p) => { const n = (p.bundle || []).map((x) => Number(x.price)); return n.length && n.every((x) => x > 0) && Number(p.price) > 0 ? Math.max(0, n.reduce((a, b) => a + b, 0) - Number(p.price)) : 0; };
// ---- catalogo e "i tuoi programmi" ------------------------------------------------------------------------------------
function homeView() {
  // il pacchetto non sta tra "i tuoi" (ci sono le singole fasi) e non si propone a chi ha già una fase; Alessio lo vede sempre
  const mine = S.products.filter((p) => p.owned && !p.bundle), other = S.products.filter((p) => (p.bundle ? S.me?.coach || !p.ownsPart : !p.owned));
  const card = (p) => `<a class="card pg-card" href="#/p/${esc(p.id)}">${p.bundle && !p.soon && !p.draft ? `<span class="tag on">Pacchetto${saves(p) ? ` · risparmi ${saves(p)} €` : ''}</span>` : p.owned && !p.bundle ? '<span class="tag on">Tuo</span>' : p.soon ? '<span class="tag">Coming soon</span>' : p.draft ? '<span class="tag">Bozza: lo vedi solo tu</span>' : ''}
    <h3>${esc(p.title)}</h3><div class="sm mut">${esc(p.sub)}</div>${(!p.owned || p.bundle) && p.price ? `<div class="price" style="font-size:28px">${p.was ? `<s class="was">${esc(p.was)} €</s> ` : ''}${esc(p.price)} €</div>` : ''}
    <span class="lnk">${p.owned && !p.bundle ? 'Apri il programma →' : 'Scopri di più →'}</span></a>`;
  $.innerHTML = shell(`<div class="pg-hero"><div class="k">The Unconventional Coach</div><h1>${S.me ? `Ciao ${esc(S.me.name.split(' ')[0])}` : 'I programmi di Alessio'}</h1>
      <div class="mut">Programmi completi con kettlebell e corpo libero: ogni seduta scritta per intero, con le spiegazioni e i tutorial. Li compri una volta e restano tuoi.</div></div>
    ${mine.length ? `<h2 class="sec">I tuoi programmi</h2><div class="pg-list">${mine.map(card).join('')}</div>` : ''}
    ${other.length ? `<h2 class="sec">${mine.length ? 'Altri programmi' : 'Programmi'}</h2><div class="pg-list">${other.map(card).join('')}</div>` : ''}
    ${!S.products.length ? '<div class="empty">I programmi arrivano a breve.</div>' : ''}
    ${mine.length ? '' : `<h2 class="sec">Come funziona</h2>
    <div class="how3"><div class="card"><div class="k">1</div><b>Scegli il programma</b><div class="sm mut">Ogni programma ha la sua pagina: cosa allena, quante settimane, che attrezzatura serve.</div></div>
      <div class="card"><div class="k">2</div><b>Paghi una volta</b><div class="sm mut">Niente abbonamento. Subito dopo il pagamento ti arriva l'email per entrare nella tua area.</div></div>
      <div class="card"><div class="k">3</div><b>Ti alleni e segni i risultati</b><div class="sm mut">Tutte le sedute scritte settimana per settimana, con video di spiegazione e tutorial. Il programma resta tuo.</div></div></div>
    <h2 class="sec">Cosa c'è dentro</h2>
    <div class="card"><ul class="ck"><li>Tutte le sedute del programma, scritte per intero e già sbloccate</li><li>Le varianti giuste per la tua attrezzatura: 1 o 2 kettlebell, sbarra, parallele…</li><li>Video di spiegazione dei workout, riscaldamento guidato e tutorial degli esercizi</li><li>I tuoi risultati salvati seduta per seduta</li><li>Accesso senza scadenza, nella tua area riservata</li><li class="no">Niente community, contacalorie e contapassi: quelli sono nell'app</li></ul>
      <div class="sm mut" style="margin-top:12px">Vuoi tutti i programmi, la community e il contacalorie? <a class="lnk" href="https://www.un-member.com/app">Guarda l'app UN-MEMBER</a></div></div>`}`);
}

// ---- pagina di vendita: il consenso va spuntato, altrimenti non si compra ------------------------------------------------
function salesView(p) {
  const sv = saves(p), up = !p.bundle && S.products.find((x) => x.bundle?.some((y) => y.id === p.id) && x.buyable && !x.ownsPart);
  $.innerHTML = shell(`<a class="lnk sm" href="#/">‹ Tutti i programmi</a>
    <div class="pg-hero" style="margin-top:12px"><div class="k">Programma</div><h1>${esc(p.title)}</h1><div class="mut">${esc(p.sub)}</div>
      ${p.price ? `<div class="price">${p.was ? `<s class="was">${esc(p.was)} €</s> ` : ''}${esc(p.price)} € <small${sv ? ' style="display:block;margin:6px 0 0"' : ''}>una volta sola${p.was ? ' · prezzo di lancio' : sv ? ` · risparmi ${sv} €` : ''}</small></div>` : ''}</div>
    ${p.video ? `<div style="margin-top:14px">${vbtn({ url: p.video }, 'Guarda la presentazione')}</div>` : ''}
    <div class="card" style="margin-top:14px"><div class="txt">${esc(p.desc)}</div>
      ${p.bundle ? `<div class="sm" style="margin-top:12px"><b>Dentro trovi:</b> ${p.bundle.map((x) => `<a class="lnk" href="#/p/${esc(x.id)}">${esc(x.title)}</a>`).join(' + ')}</div>` : ''}
      <ul class="ck" style="margin-top:14px"><li>Tutte le sedute scritte settimana per settimana</li><li>Versione con 1 o 2 kettlebell e varianti per l'attrezzatura che hai</li><li>Video di spiegazione dei workout e riscaldamento guidato</li><li>Tutorial degli esercizi</li><li>I tuoi risultati salvati seduta per seduta</li></ul></div>
    ${up ? `<a class="card pg-card" href="#/p/${esc(up.id)}" style="margin-top:14px"><b>Vuoi tutte e due le fasi?</b><div class="sm mut">${esc(up.title)} a ${esc(up.price)} €${saves(up) ? `: risparmi ${saves(up)} €` : ''}.</div><span class="lnk">Guarda il pacchetto →</span></a>` : ''}
    <div class="card frm" style="margin-top:14px">
      ${p.ownsPart && !S.me?.coach ? '<div class="mut">Hai già una delle due fasi: l\'altra la trovi da sola in <a class="lnk" href="#/">Programmi</a>.</div>' : p.buyable ? `<label class="consent"><input type="checkbox" id="ok"> <span>${esc(S.consent)}</span></label>
        <button class="btn" id="buy" disabled>Acquista${p.price ? ` · ${esc(p.price)} €` : ''}</button>
        <div class="sm mut">Paghi in modo sicuro con Stripe. Subito dopo ti arriva l'email per entrare.</div>`
      : p.soon ? `<div class="mut"><b>Coming soon</b> · in arrivo a breve. Lasciami la tua email e ti avviso io appena esce.</div>
        <input type="email" id="nem" placeholder="La tua email" style="margin-top:10px" value="${esc(S.me?.email || '')}"><button class="btn" id="notify" style="margin-top:10px">Avvisami quando esce</button>
        <div class="sm mut">Ti scrivo solo per dirti che è uscito.</div>`
      : `<div class="mut">${p.draft ? 'Bozza: non è ancora in vendita (manca il link di pagamento o non è pubblicato).' : 'In arrivo a breve.'}</div>`}
      <div class="notice">${esc(S.notice)}</div>
      ${S.me ? '' : '<div class="sm mut">Hai già comprato? <a class="lnk" href="#/entra">Entra</a></div>'}</div>`);
  bindVideos();
  const ok = document.getElementById('ok'), buy = document.getElementById('buy');
  if (ok) ok.onchange = () => (buy.disabled = !ok.checked);
  const nb = document.getElementById('notify');
  if (nb) nb.onclick = async () => {
    const em = document.getElementById('nem').value.trim(); if (!/^\S+@\S+\.\S+$/.test(em)) return toast('Scrivi un\'email valida', true);
    nb.disabled = true;
    try { await api('POST', `/api/shop/notify/${encodeURIComponent(p.id)}`, { email: em }); nb.textContent = '✓ Ti avviso appena esce'; toast('Fatto! Ti scrivo appena esce'); }
    catch (e) { nb.disabled = false; toast(e.message, true); }
  };
  if (buy) buy.onclick = async () => {
    if (!ok.checked) return toast('Per comprare devi spuntare la casella', true);
    buy.disabled = true;
    try { const r = await api('POST', `/api/shop/buy/${p.id}`, { accept: true }); location.href = r.url; } catch (e) { toast(e.message, true); buy.disabled = false; }
  };
}

// ---- il programma: inizia da qui, attrezzatura, blocchi → settimane → sedute con risultati ------------------------------------
const repsTxt = (it) => {
  if (it.secs) return `${it.secs}"${it.sides ? ' per lato' : ''}`;
  if (it.reps === 'max') return 'più ripetizioni corrette che puoi';
  if (it.reps == null || it.reps === '') return '';
  return `${it.reps}${it.alt ? ` (o ${it.alt} se il carico è leggero)` : ''}${it.perLeg ? ' per gamba' : it.perSide ? ' per lato' : ''}`;
};
const secSum = (s) => ({ live: 'video da seguire in tempo reale', pairs: `${s.minutes}' · alterna i due esercizi, ${s.reps} ripetizioni`, sets: `${s.minutes}'`,
  ladder: s.after ? `${s.minutes}' · gradini 1 → ${s.top}, poi ${s.after.reps} swing e si ricomincia` : '', complex: `${s.minutes}' · ${s.mode === 'double' ? '2 clean · 1 press · 3 front squat' : 'complesso alternato in due metà'}`,
  superset: `${s.minutes}' in superserie`, amrap: `${s.minutes}' AMRAP (più giri possibili) · ${String(s.variantName || '').toLowerCase()}`, carry: `${s.sets} serie da ${s.secs}"${s.mode === 'single' || s.items?.[0]?.perSide ? ' per lato' : ''}`,
  extended: `${s.sets} serie estese`, max: `${s.sets} serie al massimo, lente`, sides: `${s.sets} serie da ${s.reps} per lato` }[s.kind] || '');
const itemHtml = (it) => `<div class="it"><div><b>${esc(it.name)}</b>${repsTxt(it) ? ` · <span class="r">${esc(repsTxt(it))}</span>` : ''}</div>
  ${it.how ? `<div class="sm mut">${esc(it.how)}</div>` : ''}${it.load ? `<div class="sm mut">🏋️ ${it.load === 2 ? 'Due kettlebell' : 'Una kettlebell'}</div>` : ''}
  ${it.tut ? `<div>${vbtn(it.tut, `Tutorial · ${it.name}`, 'tut')}</div>` : ''}</div>`;
function secHtml(s) {
  if (s.kind === 'live') return `<div><div class="sec-t">${esc(s.title)}<small>${esc(secSum(s))}</small></div><div style="margin-top:8px">${vbtn(s.video, s.title)}</div></div>`;
  const items = s.kind === 'ladder' ? [...s.items, s.after] : s.kind === 'amrap' ? (s.options?.at(-1)?.items || s.items) : s.items;
  return `<div style="display:grid;gap:8px"><div class="sec-t">${esc(s.title)}<small>${esc(secSum(s))}</small></div>
    ${typeof s.rest === 'string' ? `<div class="sm mut">${esc(s.rest)}</div>` : ''}
    ${s.kind === 'ladder' ? `<div class="sm">Gradino N = N ripetizioni di ${s.items.map((x) => esc(x.name.toLowerCase())).join(', ')}. Una ladder completa = ${s.perLadder} ripetizioni per esercizio.</div>` : ''}
    ${s.halves ? `<div class="sm"><b>Prima metà:</b> ${esc(s.halves[0])}<br><b>Seconda metà:</b> ${esc(s.halves[1])}<br>Le due metà = 1 giro completo.</div>` : ''}
    ${s.kind === 'amrap' ? `<div class="sm">Sequenza: ${items.map((i) => `${esc(i.reps)} ${esc(i.name.toLowerCase())}`).join(' → ')}${s.single ? '. Con una kettlebell: tutta la sequenza su un lato, poi sull\'altro (le due metà = 1 giro).' : ''}</div>
      ${s.options?.length > 1 ? `<div class="sm mut">Se non ti viene ancora bene puoi fare ${s.options.slice(0, -1).map((o) => esc(o.name.toLowerCase())).join(' o ')}: scrivi nei risultati quale hai fatto.</div>` : ''}` : ''}
    ${s.video ? `<div>${vbtn(s.video, `Spiegazione · ${s.title}`)}</div>` : ''}
    ${items.map(itemHtml).join('')}</div>`;
}
function sessHtml(s, R) {
  const r = R[s.key] || {};
  return `<details class="ss" data-k="${esc(s.key)}"><summary><span class="n ${r.done ? 'ok' : ''}">${r.done ? '✓' : s.n}</span>
    <span><b>Workout ${esc(s.wk)}</b> <span class="sm mut">· Seduta ${s.n}${s.sub ? ` · ${esc(s.sub)}` : ''}</span></span><span class="sm mut">~${s.estMin}'</span></summary>
    <div class="ss-body"><div class="vrow">${vbtn(s.wkVideo, `Spiegazione del Workout ${s.wk}`)}</div>
      ${s.sections.map(secHtml).join('')}
      <div class="res"><div class="sec-t">I tuoi risultati</div>
        <label class="chk"><input type="checkbox" data-done ${r.done ? 'checked' : ''}> Seduta fatta</label>
        <input data-kg placeholder="Kettlebell usate (es. 2 × 16 kg)" value="${esc(r.kg || '')}">
        <textarea data-text placeholder="Giri, ripetizioni, come ti sei sentito…">${esc(r.text || '')}</textarea>
        <button class="btn gh" data-save>Salva</button></div></div></details>`;
}
const EQ = [['bar', 'Sbarra per trazioni'], ['parallels', 'Parallele'], ['chairs', 'Due sedie robuste'], ['lowbar', 'Sbarra bassa'], ['rings', 'Anelli o TRX'], ['deepSupports', 'Supporti per deep push-up']];
function eqHtml(eq) {
  const kg = eq.weights?.[0]?.kg || 16;
  return `<details class="wk"><summary><span>🏋️ La tua attrezzatura <span class="sm mut" style="font-weight:600">· ${eq.mode === 'double' ? '2 kettlebell' : '1 kettlebell'}${EQ.filter(([k]) => eq[k]).map(([, l]) => ' · ' + l.toLowerCase()).join('')}${eq.bands?.length ? ' · elastici' : ''}</span></span></summary>
    <div class="wk-body eqf"><div class="sm mut">Scegli cosa hai: le sedute si riscrivono con le varianti giuste.</div>
      <div class="opts"><label><input type="radio" name="kb" value="1" ${eq.mode !== 'double' ? 'checked' : ''}> 1 kettlebell</label><label><input type="radio" name="kb" value="2" ${eq.mode === 'double' ? 'checked' : ''}> 2 kettlebell uguali</label></div>
      <label>Peso della kettlebell (kg)<input type="number" id="kg" min="4" max="48" value="${esc(kg)}"></label>
      <div class="opts">${EQ.map(([k, l]) => `<label><input type="checkbox" data-eq="${k}" ${eq[k] ? 'checked' : ''}> ${l}</label>`).join('')}<label><input type="checkbox" id="bands" ${eq.bands?.length ? 'checked' : ''}> Elastici per trazioni/dip</label></div>
      <button class="btn" id="saveEq">Aggiorna le sedute</button></div></details>`;
}
function courseView(p) {
  const R = p.results || {}, done = p.sessions.filter((s) => R[s.key]?.done).length, tot = p.sessions.length;
  const next = p.sessions.find((s) => !R[s.key]?.done);
  const weeks = [...new Set(p.sessions.map((s) => s.week))];
  if (S.openWeek == null && next) S.openWeek = next.week;
  const testBox = (k, label) => `<div class="res" data-k="${k}" style="border:0;padding:0"><label>${label}</label><textarea data-text placeholder="Press: … · Trazioni: … · Push-up: …">${esc(R[k]?.text || '')}</textarea><button class="btn gh" data-save>Salva</button></div>`;
  $.innerHTML = shell(`<a class="lnk sm" href="#/">‹ I miei programmi</a>
    <div class="pg-hero" style="margin-top:12px"><div class="k">${esc(p.phaseTitle || 'Programma')}</div><h1>${esc(p.title)}</h1><div class="mut">${esc(p.sub)}</div>
      <div class="prog-bar"><div class="bar"><i style="width:${tot ? Math.round((done / tot) * 100) : 0}%"></i></div><div class="sm mut">${done} ${done === 1 ? "seduta fatta" : "sedute fatte"} su ${tot}${next ? ` · prossima: Seduta ${next.n}` : ' · programma completato 💪'}</div></div></div>
    <h2 class="sec">Inizia da qui</h2>
    <div class="grid"><div class="card grid"><div class="vrow">${vbtn(p.videos.intro, 'Introduzione')}${vbtn(p.videos.phase, `Introduzione · ${p.phaseTitle}`)}${vbtn(p.videos.test, 'I test iniziali')}${vbtn(p.videos.warm, 'Riscaldamento guidato')}${vbtn(p.videos.cool, 'Defaticamento guidato')}</div>
      <div class="sm mut">3 sedute a settimana, con almeno un giorno di riposo tra una e l'altra. Prima di ogni seduta fai il riscaldamento guidato.</div></div>
      ${eqHtml(p.eq)}
      <details class="wk"><summary><span>📋 I tuoi test</span></summary><div class="wk-body">${testBox('test:0', 'Test iniziale')}${testBox('test:6', 'Test a metà (settimana 6)')}${testBox('test:12', 'Test finale (settimana 12)')}</div></details></div>
    ${p.blocks.map((b) => {
      const bs = p.sessions.filter((s) => s.block === b.id), bw = [...new Set(bs.map((s) => s.week))];
      return `<h2 class="sec">${esc(b.title)} <span class="sm mut" style="text-transform:none;font-weight:600">· ${b.weeks} settimane</span></h2>
        ${b.video ? `<div style="margin-bottom:10px">${vbtn(b.video, `Introduzione · ${b.title}`)}</div>` : ''}
        <div class="grid">${bw.map((w) => { const ws = bs.filter((s) => s.week === w), d = ws.filter((s) => R[s.key]?.done).length;
          return `<details class="wk" data-w="${w}" ${S.openWeek === w ? 'open' : ''}><summary><span>Settimana ${w}</span><span class="sm mut" style="font-weight:600">${d}/${ws.length}</span></summary><div class="wk-body">${ws.map((s) => sessHtml(s, R)).join('')}</div></details>`; }).join('')}</div>`;
    }).join('')}
    ${weeks.length ? '' : '<div class="empty">Le sedute arrivano a breve.</div>'}
    <div class="notice" style="margin-top:22px">${esc(p.notice)}</div>`);
  bindVideos();
  document.querySelectorAll('details.wk[data-w]').forEach((d) => d.addEventListener('toggle', () => { if (d.open) S.openWeek = Number(d.dataset.w); }));
  document.querySelectorAll('[data-save]').forEach((b) => (b.onclick = async () => {
    const box = b.closest('[data-k]'), k = box.dataset.k, body = { text: box.querySelector('[data-text]')?.value || '' };
    const dn = box.querySelector('[data-done]'), kg = box.querySelector('[data-kg]'); if (dn) body.done = dn.checked; if (kg) body.kg = kg.value;
    b.disabled = true;
    try { const r = await api('PUT', `/api/shop/p/${p.id}/res/${encodeURIComponent(k)}`, body); if (r.res) p.results[k] = r.res; else delete p.results[k]; toast('Salvato 💪');
      const n = box.closest('details.ss')?.querySelector('.n'); if (n && dn) { n.classList.toggle('ok', dn.checked); n.textContent = dn.checked ? '✓' : p.sessions.find((s) => s.key === k).n; }
    } catch (e) { toast(e.message, true); } b.disabled = false;
  }));
  const se = document.getElementById('saveEq');
  if (se) se.onclick = async () => {
    const two = document.querySelector('input[name=kb]:checked')?.value === '2', kg = Number(document.getElementById('kg').value) || 16;
    const eq = { kb: two ? 2 : 1, mode: two ? 'double' : 'single', weights: [{ kg, qty: two ? 2 : 1 }], bands: document.getElementById('bands').checked ? ['elastico'] : [] };
    document.querySelectorAll('[data-eq]').forEach((c) => (eq[c.dataset.eq] = c.checked));
    se.disabled = true;
    try { await api('PUT', `/api/shop/p/${p.id}/eq`, eq); toast('Sedute aggiornate'); await openProduct(p.id); } catch (e) { toast(e.message, true); se.disabled = false; }
  };
}

// ---- entra / crea la password (solo con l'email con cui hai pagato) ------------------------------------------------------
function authView(email) {
  const reg = S.authMode === 'reg';
  $.innerHTML = shell(`<div class="card frm" style="max-width:440px;margin:20px auto">
    <h2>${reg ? 'Crea la tua password' : 'Entra'}</h2>
    <div class="sm mut">${reg ? 'Usa la stessa email con cui hai pagato.' : 'Con l\'email e la password (vale anche quella dell\'app UN-MEMBER).'}</div>
    ${reg ? '<label>Nome<input id="nm" autocomplete="given-name"></label>' : ''}
    <label>Email<input id="em" type="email" autocomplete="email" value="${esc(email || '')}"></label>
    <label>Password<input id="pw" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}"></label>
    <div class="err" id="er"></div><button class="btn" id="go">${reg ? 'Crea e entra' : 'Entra'}</button>
    <button class="lnk sm" id="sw">${reg ? 'Hai già una password? Entra' : 'Prima volta? Crea la tua password'}</button></div>`);
  document.getElementById('sw').onclick = () => { S.authMode = reg ? 'login' : 'reg'; authView(document.getElementById('em').value); };
  document.getElementById('go').onclick = async () => {
    const body = { email: document.getElementById('em').value.trim(), password: document.getElementById('pw').value };
    try { if (reg) { body.name = document.getElementById('nm').value; await api('POST', '/api/shop/register', body); } else await api('POST', '/api/auth/login', body);
      await boot(); location.hash = '#/'; } catch (e) { document.getElementById('er').textContent = e.message; }
  };
}

function profileView() {
  $.innerHTML = shell(`<div class="card frm" style="max-width:440px;margin:20px auto"><div class="who"><span class="av">${esc(ini(S.me.name))}</span><div><b>${esc(S.me.name)}</b><div class="sm mut">${esc(S.me.email)}</div></div></div>
    <div class="sm mut">Programmi: ${S.products.filter((p) => p.owned).map((p) => esc(p.title)).join(', ') || 'nessuno'}</div>
    <button class="btn gh" id="out">Esci</button></div>`);
  document.getElementById('out').onclick = async () => { await api('POST', '/api/auth/logout').catch(() => {}); await boot(); location.hash = '#/'; };
}

async function openProduct(id) {
  try { const p = await api('GET', `/api/shop/p/${encodeURIComponent(id)}`); S.p = p; p.sessions ? courseView(p) : salesView(p); }
  catch (e) { $.innerHTML = shell(`<div class="empty">${esc(e.message)}</div>`); }
}
async function render() {
  const { parts, q } = route();
  if (parts[0] === 'entra') { if (q.get('email') && !S.me) S.authMode = 'reg'; return S.me ? (location.hash = '#/') : authView(q.get('email')); }
  if (parts[0] === 'profilo' && S.me) return profileView();
  if (parts[0] === 'p' && parts[1]) return openProduct(parts[1]);
  homeView();
}
async function boot() { const r = await api('GET', '/api/shop/me'); Object.assign(S, { me: r.me, products: r.products, notice: r.notice, consent: r.consent }); }
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); render(); });
boot().then(render).catch(() => ($.innerHTML = '<div class="empty">Non riesco a caricare: riprova tra poco.</div>'));
