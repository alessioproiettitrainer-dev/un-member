// KETTLEBELL FOUNDATIONS nell'app: home, ingresso con i test, anteprima, seduta guidata (tecnica, circuito, core a tempo),
// test, foto, storico e confronti, ritorno dopo una pausa. Stessa impostazione di REBUILD, dati sul server (/api/me/kbf…).
// Guardare spiegazioni e demo non fa mai partire né consumare un timer.
import { embedUrl } from './engine.js';
import { qualityTest } from './qtest.js';

let H = null; // { api, toast, esc, page, me, refreshMe }
export const kbfSetup = (h) => (H = h);
const esc = (s) => H.esc(s);
let ST = null;
const load = async () => (ST = await H.api('/api/me/kbf'));
const uid = () => (crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')).replace(/-/g, '').slice(0, 24);
const WD = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
const dIt = (d, o = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(String(d).slice(0, 10) + 'T12:00:00').toLocaleDateString('it-IT', o);
const SEC_LAB = { warm: 'Riscaldamento', tech: 'Tecnica', circ: 'Circuito', core: 'Core', cool: 'Defaticamento', sum: 'Riepilogo' };
const CP_LAB = { start: 'inizio', w6: 'fine settimana 6', w12: 'fine settimana 12' };
const back = (href = '#/kbf', t = 'Programma') => `<a class="back" href="${href}">‹ ${t}</a>`;
const TITLE = () => { const t = ST.title || 'KETTLEBELL FOUNDATIONS', i = t.lastIndexOf(' '); return i > 0 ? `${esc(t.slice(0, i))} <em>${esc(t.slice(i + 1))}</em>` : esc(t); };
const PUSHV = { standard: 'Push-up', incline: 'Push-up in appoggio rialzato', knee: 'Push-up sulle ginocchia' };

function playVideo(v, onClose) {
  const url = v?.url || v?.video; if (!url) return;
  const emb = embedUrl(url), m = document.createElement('div');
  m.className = 'photoview welcomeview rb-vid';
  m.innerHTML = `${emb ? `<iframe src="${esc(emb + (emb.includes('?') ? '&' : '?') + 'autoplay=1')}" allow="autoplay; encrypted-media; fullscreen" allowfullscreen title="Video"></iframe>`
    : `<video src="${esc(url)}" ${v.poster ? `poster="${esc(v.poster)}"` : ''} controls autoplay playsinline loop></video>`}${v.title || v.name ? `<div class="rb-vt">${esc(v.title || v.name)}</div>` : ''}<button class="icon" aria-label="Chiudi">✕</button>`;
  m.querySelector('.icon').onclick = () => { m.querySelector('video')?.pause(); m.remove(); onClose?.(); };
  document.body.append(m);
}
// tutorial con la voce di Alessio (🎓): non tocca il timer
const bindTuts = (root, A) => root.querySelectorAll('[data-tut]').forEach((b) => (b.onclick = () => { const it = A.find((i) => i.demoKey === b.dataset.tut && i.tut); if (it) playVideo({ ...it.tut, title: `Tutorial · ${it.name || ''}` }); }));
const vidBtn = (v, label, attr) => (v?.url ? `<button class="sbtn rb-vb" ${attr}>▶ ${esc(label)}</button>` : '');
let AC = null;
function beep(f = 880, ms = 160) { try { AC ||= new (window.AudioContext || window.webkitAudioContext)(); const o = AC.createOscillator(), g = AC.createGain(); o.frequency.value = f; g.gain.value = 0.25; o.connect(g); g.connect(AC.destination); o.start(); o.stop(AC.currentTime + ms / 1000); } catch {} }

// ripetizioni scritte per esteso: mai trasformare il "per lato" in totale
const repsTxt = (it, reps = it.reps, unit = it.unit) => {
  if (unit === 'combo') return it.seqs ? `${it.seqs} sequenze per lato (1 clean + 1 push press)` : `${it.parts.clean} clean + ${it.parts.pp} push press per lato`;
  if (reps == null) return it.ex === 'push' ? 'fai prima il test push-up' : '';
  return unit === 'alt' ? `${reps} totali alternate (${reps / 2} per lato)` : unit === 'side' ? `${reps} per lato` : unit === 'leg' ? `${reps} per gamba` : `${reps}`;
};

export async function kbfRoute(parts) {
  await load();
  if (!ST.open) return H.page('train', `${back('#/train', 'Allenamenti')}<div class="card">Programma non ancora disponibile.</div>`);
  const [a, b, c] = parts;
  if (a === 'setup') return setupView(b === 'nuovo');
  if (a === 's' && b) return previewView(decodeURIComponent(b));
  if (a === 'run' && b) return runView(b);
  if (a === 'test') return testsView(b, c);
  if (a === 'foto') return photosView(b);
  if (a === 'storico') return historyView();
  if (a === 'settimana') return weekView();
  return homeView();
}
const banner = () => (ST.preview ? '<div class="card rb-prev">👀 <b>Bozza</b> · la vedi solo tu (staff). Si pubblica dal pannello quando ci sono tutte le demo, il riscaldamento e il defaticamento.</div>' : '');
const where = (n) => (n ? `${esc(n.phaseTitle)}${n.phase === 2 ? ` · ${esc(n.grpTitle)}` : ''} · Settimana ${n.week} · Seduta ${n.slot} di 3` : '');
const structure = () => `<div class="rb-struct">${ST.phases.map((p) => `<div class="rb-ph"><b>${esc(p.title)}</b> <span class="muted small">${esc(p.weeks)}</span><div class="muted small">${esc(p.desc)}</div>
  ${vidBtn(p.video, 'Spiegazione della fase', `data-v="phase:${p.n}"`)}${(p.blocks || []).map((b) => `<div class="rb-bl"><span>${esc(b.title)}</span>${vidBtn(b.video, 'Spiegazione', `data-v="blk:${b.id}"`)}</div>`).join('')}</div>`).join('')}
  <div class="muted small">3 sedute a settimana, Workout A e B alternati (settimane dispari A-B-A, pari B-A-B). Le settimane sono le tue: si avanza solo quando fai le sedute. 30 minuti di lavoro, riscaldamento e defaticamento a parte.</div></div>`;
function bindVideos(root = document) {
  root.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.v, v = k === 'intro' ? ST.intro : k === 'test' ? ST.testVideo : k.startsWith('phase:') ? ST.phases.find((p) => 'phase:' + p.n === k)?.video : k.startsWith('blk:') ? ST.phases[1].blocks.find((x) => 'blk:' + x.id === k)?.video : null;
    playVideo(v);
  }));
}
const testLine = (t) => t.kind === 'press' ? `${t.kg} kg · ${t.repsR} dx / ${t.repsL} sx` : t.na ? 'senza sbarra' : t.kind === 'push' ? `${t.reps} · ${PUSHV[t.variant]}` : `${t.reps} ${t.variant === 'band' ? `con elastico${t.band ? ' ' + t.band : ''}` : 'libere'}`;
const srcTxt = (t) => (t.source === 'ai' ? 'fotocamera, confermato' : t.source === 'ai_edit' ? 'fotocamera, corretto a mano' : 'a mano');

// ---- home ---------------------------------------------------------------------------------------------------
async function homeView() {
  const cy = ST.cycle;
  if (!cy) {
    const past = ST.cycles.filter((c) => c.status === 'closed');
    H.page('train', `${back('#/train', 'Allenamenti')}${banner()}<div class="h1">${TITLE()}</div><div class="muted" style="margin:-6px 0 12px">${esc(ST.subtitle)}</div>
      <div class="card"><div class="muted">12 settimane con una kettlebell, 3 sedute a settimana. Prima un test semplice per scegliere il carico, poi si parte dalla settimana 1, Workout A.</div>${vidBtn(ST.intro, 'Guarda la presentazione', 'data-v="intro"')}</div>
      <div class="h2">Come è fatto</div>${structure()}
      <div class="card"><b>Si parte sempre da qui</b><div class="muted small">Settimana 1 · Seduta 1 · Workout A, qualunque giorno inizi.</div><a class="btn primary block" style="margin-top:12px" href="#/kbf/setup">Inizia</a></div>
      ${past.length ? `<div class="h2">Cicli precedenti</div>${past.map((c) => `<a class="card" href="#/kbf/storico"><b>Ciclo ${c.n}</b><div class="muted small">dal ${dIt(c.startedAt)}${c.endedAt ? ` al ${dIt(c.endedAt)}` : ''} · ${c.done} sedute</div></a>`).join('')}` : ''}`);
    return bindVideos();
  }
  if (cy.status === 'paused') return returnView();
  const n = cy.next, done = new Set(cy.doneKeys), ip = cy.inProgress;
  const weeks = Array.from({ length: 12 }, (_, i) => i + 1).map((w) => { const d = [1, 2, 3].filter((s) => done.has(`${w}:${s}`)).length; return `<div class="kb-wk ${d === 3 ? 'ok' : n?.week === w ? 'on' : ''}"><b>${w}</b><span>${d}/3</span></div>`; }).join('');
  const cpDue = cy.checkpoints.filter((c) => c.key !== 'start' && c.reached && (c.photos.length < 3 || !c.tests.includes('press') || !c.tests.includes('push')) && !(c.later && Date.now() - Date.parse(c.later) < 3 * 864e5));
  const lastT = (k) => ST.tests.filter((t) => t.kind === k && t.cycleId === cy.id).at(-1);
  const P = cy.proposal;
  H.page('train', `${back('#/train', 'Allenamenti')}${banner()}<div class="h1">${TITLE()}</div>
    <div class="muted small" style="margin:-6px 0 12px">Ciclo ${cy.n} · dal ${dIt(cy.startedAt)} · kettlebell ${cy.kg} kg</div>
    ${ip ? `<div class="card rb-next"><div class="lab">Seduta lasciata a metà</div><div class="t">${esc(ip.title)}</div><a class="btn primary block" style="margin-top:10px" href="#/kbf/run/${ip.id}">Riprendi la seduta</a></div>` : ''}
    ${n && !ip ? `<div class="card rb-next"><div class="lab">La tua prossima seduta</div><div class="t">Workout ${n.wk}</div><div class="muted small">${where(n)} · 30' di lavoro</div>
      <a class="btn primary block" style="margin-top:12px" href="#/kbf/s/${encodeURIComponent(n.key)}">Apri la scheda</a></div>` : ''}
    ${!n ? `<div class="card rb-next"><div class="lab">Complimenti</div><div class="t">12 settimane completate 💪</div><div class="muted small">Hai fatto ${cy.doneKeys.length} sedute. Rifai i test e le foto, poi scegli se ripetere una settimana o iniziare un nuovo ciclo.</div>
      <div class="row" style="gap:8px;margin-top:12px;flex-wrap:wrap"><a class="btn" href="#/kbf/storico">Storico</a><a class="btn" href="#/kbf/setup/nuovo">Nuovo ciclo</a></div></div>` : ''}
    ${P ? `<div class="card rb-cp"><b>📈 Puoi aggiungere qualche ripetizione</b><div class="muted small">Workout ${P.wk}: più di 6 giri completi in 2 sedute (${P.rounds.join(' e ')} giri) con lo stesso carico, le stesse varianti e le stesse ripetizioni. Se vuoi, aggiungi 1 o 2 ripetizioni a UN esercizio. Lo stacco + high pull resta a 6.</div>
      <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap"><select id="pex">${P.items.map((i) => `<option value="${i.ex}">${esc(i.name)}${i.now != null ? ` (ora ${i.now})` : ''}</option>`).join('')}</select><button class="sbtn acc" data-padd="1">+1</button><button class="sbtn acc" data-padd="2">+2</button><button class="sbtn" data-pskip>Non ora</button></div></div>` : ''}
    ${cpDue.map((c) => `<div class="card rb-cp"><b>🏁 ${esc(c.title)}</b><div class="muted small">Rifai il test del press e dei push-up e, se vuoi, le foto. Tutto facoltativo: non blocca gli allenamenti.</div>
      <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap"><a class="btn ${c.tests.includes('press') ? '' : 'primary'}" href="#/kbf/test/press/${c.key}">${c.tests.includes('press') ? '✓ ' : ''}Press</a><a class="btn ${c.tests.includes('push') ? '' : 'primary'}" href="#/kbf/test/push/${c.key}">${c.tests.includes('push') ? '✓ ' : ''}Push-up</a>
      <a class="btn" href="#/kbf/foto/${c.key}">Foto ${c.photos.length}/3</a><button class="sbtn" data-later="${c.key}">Più tardi</button></div></div>`).join('')}
    <div class="h2">Le tue settimane</div><div class="card"><div class="kb-wks">${weeks}</div><div class="muted small" style="margin-top:6px">Settimane 1–6: fase 1 · 7–12: fase 2. ${cy.doneKeys.length} sedute su 36.</div></div>
    <div class="h2">Test</div><div class="card rb-tests">${['press', 'push', 'pull'].map((k) => { const t = lastT(k); return `<a href="#/kbf/test/${k}"><b>${{ press: 'Press', push: 'Push-up', pull: 'Trazioni (facoltativo)' }[k]}</b><span>${t ? esc(testLine(t)) : 'da fare'}</span></a>`; }).join('')}
      <div class="muted small">La fotocamera è sempre facoltativa: puoi scrivere tutto a mano.</div></div>
    <div class="h2">Giorni preferiti</div><div class="card"><div class="qchips">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button class="qchip ${cy.days.includes(d) ? 'on' : ''}" data-day="${d}">${WD[d]}</button>`).join('')}</div><div class="muted small" style="margin-top:6px">Se salti un giorno non perdi sedute: riprendi da dove eri.</div></div>
    <div class="h2">Giornate extra (facoltative)</div>${extrasCard()}
    <div class="rb-links"><a class="sbtn" href="#/kbf/storico">📈 Storico e confronti</a><a class="sbtn" href="#/kbf/foto">📷 Foto</a><a class="sbtn" href="#/kbf/setup">🏋️ Kettlebell</a><a class="sbtn" href="#/kbf/settimana">↩ Ripeti una settimana</a><button class="sbtn" id="kbpause">⏸ Metti in pausa</button>${vidBtn(ST.intro, 'Presentazione', 'data-v="intro"')}</div>
    <div class="h2">Come è fatto</div>${structure()}`);
  bindVideos();
  document.querySelectorAll('[data-later]').forEach((b) => (b.onclick = async () => { ST = await H.api('/api/me/kbf/cycle', 'PUT', { later: b.dataset.later }); homeView(); }));
  document.querySelectorAll('[data-day]').forEach((b) => (b.onclick = async () => { let d = cy.days; const x = +b.dataset.day; d = d.includes(x) ? d.filter((y) => y !== x) : [...d, x]; if (d.length > 3) return H.toast('Al massimo 3 giorni', true); ST = await H.api('/api/me/kbf/cycle', 'PUT', { days: d }); homeView(); }));
  document.querySelectorAll('[data-padd]').forEach((b) => (b.onclick = async () => { const ex = document.getElementById('pex').value; if (!confirm(`Aggiungere ${b.dataset.padd} ripetizion${b.dataset.padd === '1' ? 'e' : 'i'} a ${P.items.find((i) => i.ex === ex).name} nel Workout ${P.wk}?`)) return;
    try { ST = await H.api('/api/me/kbf/cycle/adjust', 'POST', { sig: P.sig, ex, add: +b.dataset.padd }); H.toast('Nuova prescrizione salvata'); homeView(); } catch (err) { H.toast(err.message, true); } }));
  const sk = document.querySelector('[data-pskip]'); if (sk) sk.onclick = async () => { ST = await H.api('/api/me/kbf/cycle/adjust', 'POST', { sig: P.sig, skip: true }); homeView(); };
  document.getElementById('kbpause').onclick = async () => { if (!confirm('Mettere in pausa? Il punto dove sei e tutti i dati restano.')) return; ST = await H.api('/api/me/kbf/cycle/pause', 'POST'); homeView(); };
  bindExtras();
}
function extrasCard() {
  const E = ST.extras, link = (x) => (!x?.type || !x.ref ? '' : x.type === 'tutorials' ? `#/tutorials/${encodeURIComponent(x.ref)}` : `#/p/${encodeURIComponent(x.ref)}`), recent = ST.extrasLog.slice(-3).reverse();
  const opt = (k, t, d, href) => `<div class="rb-ex"><div style="flex:1"><b>${t}</b><div class="muted small">${d}</div></div>${href ? `<a class="sbtn" href="${href}">Apri</a>` : ''}<button class="sbtn" data-x="${k}">✓ Fatto</button></div>`;
  return `<div class="card">${opt('mobility', 'Mobilità', 'Una sessione dalla playlist dell\'app.', link(E.mobility))}${opt('cardio', 'Cardio leggero o camminata', '20–40 minuti a ritmo di conversazione: camminata, bici o simili.', link(E.cardio))}
    <div class="muted small" style="margin-top:6px">Non servono per andare avanti nel programma.</div>${recent.length ? `<div class="muted small">Ultimi: ${recent.map((x) => `${dIt(x.date)} ${x.kind === 'mobility' ? 'mobilità' : 'cardio'}${x.minutes ? ` ${x.minutes}'` : ''}`).join(' · ')}</div>` : ''}</div>`;
}
function bindExtras() {
  document.querySelectorAll('[data-x]').forEach((b) => (b.onclick = async () => { const min = prompt('Quanti minuti? (facoltativo)', ''); if (min === null) return; b.disabled = true;
    try { ST = await H.api('/api/me/kbf/extras', 'POST', { id: uid(), kind: b.dataset.x, minutes: min }); H.toast('Extra segnato 💪'); homeView(); } catch (err) { H.toast(err.message, true); b.disabled = false; } }));
}
function returnView() {
  const cy = ST.cycle, n = cy.next;
  H.page('train', `${back('#/train', 'Allenamenti')}${banner()}<div class="h1">Bentornato</div>
    <div class="card"><div class="muted small">Eri arrivato a</div><b>${n ? where(n) : 'Fine delle 12 settimane'}</b><div class="muted small" style="margin-top:4px">Ciclo ${cy.n} · ${cy.doneKeys.length} sedute fatte. Niente è stato cancellato.</div></div>
    <button class="card rb-opt" data-a="resume"><b>▶ Continua</b><span class="muted small">Riprendi dalla prossima seduta.</span></button>
    <a class="card rb-opt" href="#/kbf/settimana"><b>↩ Ripeti una settimana precedente</b><span class="muted small">Le sedute già fatte restano nello storico: quelle che rifai sono nuove.</span></a>
    <a class="card rb-opt" href="#/kbf/setup/nuovo"><b>⟳ Ricomincia (nuovo ciclo)</b><span class="muted small">Riparti dalla settimana 1, Workout A. Il ciclo ${cy.n} resta consultabile.</span></a>`);
  document.querySelector('[data-a="resume"]').onclick = async () => { ST = await H.api('/api/me/kbf/cycle/resume', 'POST'); H.toast('Si riparte 💪'); homeView(); };
}
function weekView() {
  const cy = ST.cycle; if (!cy) return (location.hash = '#/kbf');
  const cur = cy.next?.week || 12, done = new Set(cy.doneKeys);
  H.page('train', `${back()}<div class="h1">Ripeti una <em>settimana</em></div><div class="muted small" style="margin-bottom:10px">Riparti dalla prima seduta della settimana scelta. Le sedute già fatte restano salvate; quelle che rifai diventano esecuzioni nuove.</div>
    ${Array.from({ length: cur }, (_, i) => i + 1).map((w) => `<button class="wo rb-back" data-w="${w}"><div class="num">${w}</div><div style="flex:1;text-align:left"><div class="t">Settimana ${w}</div><div class="muted small">${w <= 6 ? 'Fase 1' : 'Fase 2'} · ${[1, 2, 3].filter((s) => done.has(`${w}:${s}`)).length}/3 fatte</div></div><span class="sbtn">Riparti da qui</span></button>`).join('')}`);
  document.querySelectorAll('[data-w]').forEach((b) => (b.onclick = async () => { if (!confirm(`Ripartire dalla settimana ${b.dataset.w}, seduta 1?`)) return; ST = await H.api('/api/me/kbf/cycle/week', 'POST', { week: +b.dataset.w }); H.toast('Fatto'); location.hash = '#/kbf'; }));
}

// ---- ingresso: kettlebell, test del press (spiegazione e demo prima), push-up, trazioni facoltative ---------------------
function setupView(fresh) {
  const cy = ST.cycle, isNew = !cy || fresh, prev = cy || ST.cycles.at(-1);
  const ws = prev?.eq?.weights?.length ? prev.eq.weights : [];
  if (!isNew) {
    H.page('train', `${back()}<div class="h1">La tua <em>kettlebell</em></div><form id="ef" class="card">
      <div class="f"><label class="small">Kettlebell che hai (kg, separati da virgola)</label><input name="ws" value="${esc(ws.join(', '))}"></div>
      <div class="f"><label class="small">Kettlebell del programma (kg)</label><input name="kg" type="number" min="1" max="100" step="0.5" inputmode="decimal" value="${esc(cy.kg)}"></div>
      <div class="muted small">Nelle settimane 1–6 il carico resta questo: l'app non lo aumenta mai da sola. Cambialo solo se il test era sbagliato.</div><button class="btn primary block" style="margin-top:10px">Salva</button></form>`);
    const f = document.getElementById('ef');
    f.onsubmit = async (e) => { e.preventDefault(); try { ST = await H.api('/api/me/kbf/cycle', 'PUT', { kg: f.kg.value, eq: { weights: f.ws.value.split(',').map(Number).filter(Boolean) } }); H.toast('Salvato'); location.hash = '#/kbf'; } catch (err) { H.toast(err.message, true); } };
    return;
  }
  const d = ST.testDemo;
  H.page('train', `${back()}${banner()}<div class="h1">Prima di <em>iniziare</em></div>
    ${cy ? `<div class="card rb-prev">Stai iniziando il <b>ciclo ${cy.n + 1}</b>: il ciclo ${cy.n} si chiude e resta consultabile con test, foto e risultati.</div>` : ''}
    <form id="sf">
    <div class="card"><b>1 · Come si sceglie la kettlebell</b><div class="muted small" style="margin-top:4px">Cerca una kettlebell con cui fai <b>6–8 strict military press per braccio</b> (8 è l'ideale). Decide il lato più debole. Dal rack, senza spinta delle gambe, discesa controllata: non serve arrivare al cedimento. Vanno benissimo anche 8 o 12 kg.</div>
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px">${vidBtn(ST.testVideo, 'Guarda la spiegazione del test', 'data-v="test"')}${d ? '<button type="button" class="sbtn" data-tdemo>▶ Demo del press</button>' : '<span class="muted small">Demo del press in arrivo: segui le istruzioni scritte.</span>'}</div></div>
    <div class="card"><b>2 · Le tue kettlebell</b><div class="f"><label class="small">Pesi che hai (kg, separati da virgola)</label><input name="ws" value="${esc(ws.join(', '))}" placeholder="es. 8, 12, 16"></div>
      <div class="f"><label class="small">Quella del test del press (kg)</label><input name="pkg" type="number" min="1" max="100" step="0.5" inputmode="decimal" value="${esc(prev?.kg || '')}"></div>
      <div class="row" style="gap:8px"><div class="f" style="flex:1"><label class="small">Press destra</label><input name="pr" type="number" min="0" max="50" inputmode="numeric"></div><div class="f" style="flex:1"><label class="small">Press sinistra</label><input name="pl" type="number" min="0" max="50" inputmode="numeric"></div></div>
      <div id="phint" class="small" style="color:var(--accent)"></div>
      <div class="f"><label class="small">Kettlebell con cui fai il programma (kg)</label><input name="kg" type="number" min="1" max="100" step="0.5" inputmode="decimal" value="${esc(prev?.kg || '')}" required></div></div>
    <div class="card"><b>3 · Push-up: massimo tecnico</b><div class="muted small">Quanti push-up fai con buona tecnica, senza forzare. Se gli standard sono troppo difficili scegli una variante più facile: resta registrata. Nei circuiti farai il 50% di questo numero.</div>
      <div class="row" style="gap:8px;margin-top:6px;align-items:flex-end"><div class="f"><label class="small">Variante</label><select name="pv">${Object.entries(PUSHV).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
        <div class="f" style="flex:1"><label class="small">Ripetizioni</label><input name="pu" type="number" min="0" max="200" inputmode="numeric"></div></div>
      <button type="button" class="sbtn" id="pai">📷 Conta con la fotocamera (facoltativo, solo push-up standard)</button><div id="paiout" class="small"></div></div>
    <div class="card"><b>4 · Trazioni (facoltativo)</b><label class="rb-ck"><input type="checkbox" name="bar"> <span>Ho una sbarra</span></label>
      <div id="pullf" hidden><div class="row" style="gap:8px;align-items:flex-end"><div class="f"><label class="small">Come</label><select name="tv"><option value="free">Libere</option><option value="band">Con elastico</option></select></div>
        <div class="f" style="flex:1"><label class="small">Ripetizioni (anche 0)</label><input name="tr" type="number" min="0" max="100" inputmode="numeric"></div></div></div></div>
    <div class="card"><b>5 · 3 giorni preferiti</b><div class="qchips" style="margin-top:8px">${[1, 2, 3, 4, 5, 6, 0].map((x) => `<button type="button" class="qchip ${[1, 3, 5].includes(x) ? 'on' : ''}" data-d="${x}">${WD[x]}</button>`).join('')}</div>
      <div class="f" style="margin-top:8px"><label class="small">Note (facoltative)</label><input name="notes" maxlength="300" placeholder="es. fastidio alla spalla sinistra"></div></div>
    <div class="muted small" style="margin:0 4px 8px">I test sono consigliati ma non obbligatori: se ora non puoi farli, li fai dopo da "Test".</div>
    <button class="btn primary block">Inizia dalla settimana 1 · Workout A</button></form>`);
  bindVideos();
  const f = document.getElementById('sf'), days = new Set([1, 3, 5]); let ai = null;
  if (d) f.querySelector('[data-tdemo]').onclick = () => playVideo(d);
  f.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => { const x = +b.dataset.d; if (days.has(x)) days.delete(x); else if (days.size < 3) days.add(x); else return H.toast('Al massimo 3 giorni', true); b.classList.toggle('on', days.has(x)); }));
  f.bar.onchange = () => (f.querySelector('#pullf').hidden = !f.bar.checked);
  f.addEventListener('input', () => {
    const r = +f.pr.value, l = +f.pl.value, w = Math.min(r || 0, l || 0);
    f.querySelector('#phint').textContent = !f.pr.value || !f.pl.value ? '' : w < 6 ? `Lato più debole: ${w}. Sotto 6: per il programma prova una kettlebell più leggera.` : w > 8 ? `Lato più debole: ${w}. Sopra 8: puoi usare una kettlebell più pesante.` : `Lato più debole: ${w}. Va bene: usa questa kettlebell.`;
    if (f.pkg.value && !f.kg.dataset.touched && w >= 6 && w <= 8) f.kg.value = f.pkg.value;
  });
  f.kg.oninput = () => (f.kg.dataset.touched = '1');
  document.getElementById('pai').onclick = () => {
    if (f.pv.value !== 'standard') return H.toast('La fotocamera conta solo i push-up standard: per le altre varianti scrivi a mano', true);
    if (!navigator.mediaDevices?.getUserMedia) return H.toast('Fotocamera non disponibile: scrivi il numero a mano', true);
    qualityTest({ ex: 'pushups', me: H.me(), api: H.api, toast: H.toast, onResult: (r) => { ai = r; f.pu.value = r.valid; document.getElementById('paiout').textContent = `Fotocamera: ${r.valid} valide. Controlla il numero: puoi correggerlo.`; }, onFail: () => H.toast('Nessun problema: scrivi il numero a mano') });
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const kg = Number(f.kg.value); if (!kg) return H.toast('Scrivi la kettlebell con cui fai il programma', true);
    const tests = [];
    if (f.pkg.value && f.pr.value !== '' && f.pl.value !== '') tests.push({ id: uid(), kind: 'press', kg: f.pkg.value, repsR: f.pr.value, repsL: f.pl.value });
    if (f.pu.value !== '') tests.push({ id: uid(), kind: 'push', variant: f.pv.value, reps: f.pu.value, ai, source: ai?.ok ? (Number(f.pu.value) === ai.valid ? 'ai' : 'ai_edit') : 'manual' });
    if (f.bar.checked && f.tr.value !== '') tests.push({ id: uid(), kind: 'pull', variant: f.tv.value, reps: f.tr.value });
    if (!tests.some((t) => t.kind === 'push') && !confirm('Senza il test dei push-up l\'app non può calcolare le ripetizioni dei push-up (il 50%). Lo fai dopo da "Test"?')) return;
    if (cy && !confirm(`Iniziare il ciclo ${cy.n + 1} dalla settimana 1?`)) return;
    const btn = f.querySelector('button.primary'); btn.disabled = true;
    try { ST = await H.api('/api/me/kbf/cycle', 'POST', { kg, eq: { weights: f.ws.value.split(',').map(Number).filter(Boolean) }, days: [...days], notes: f.notes.value, tests, restart: !!cy }); H.me().activeProgramId = 'kbf'; H.toast('Si parte! 💪'); location.hash = '#/kbf'; }
    catch (err) { H.toast(err.message, true); btn.disabled = false; }
  };
}

// ---- anteprima della seduta: si legge, si guardano spiegazioni e demo. Niente parte da solo ---------------------------
function itemHtml(it, choose) {
  const sel = choose && it.variants?.length > 1 ? `<select class="rb-var" data-ex="${it.ex}">${it.variants.map((v) => `<option value="${v.k}" ${v.k === it.variant ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>` : '';
  const r = it.reps === undefined && it.unit === undefined ? '' : repsTxt(it);
  return `<div class="rb-it"><div class="rb-itn"><b>${esc(it.name)}</b>${r ? ` <span class="rb-reps">${esc(r)}</span>` : ''}${it.add ? ` <span class="pill">+${it.add} tue</span>` : ''}</div>${sel}
    ${it.how ? `<div class="muted small">${esc(it.how)}</div>` : ''}${it.pushBase ? `<div class="muted small">Dal test del ${dIt(it.pushBase.date)}: ${it.pushBase.max} ${esc(PUSHV[it.pushBase.variant].toLowerCase())}.</div>` : ''}
    <div class="row" style="gap:6px;flex-wrap:wrap">${it.demo ? `<button class="sbtn" data-demo="${esc(it.demoKey)}">▶ Demo</button>` : '<span class="muted small">Demo in arrivo: segui le istruzioni scritte.</span>'}${it.extraDemo?.demo ? `<button class="sbtn" data-demo="${esc(it.extraDemo.key)}">▶ ${esc(it.extraDemo.label || 'Demo push press')}</button>` : ''}${it.tut ? `<button class="sbtn" data-tut="${esc(it.demoKey)}">🎓 Tutorial</button>` : ''}</div></div>`;
}
const allItems = (s) => s.sections.flatMap((x) => (x.items || []).flatMap((i) => [i, ...(i.variants || []).map((v) => ({ demoKey: v.demoKey, demo: v.demo, tut: v.tut, name: v.name })), ...(i.extraDemo ? [{ demoKey: i.extraDemo.key, demo: i.extraDemo.demo }] : [])]));
function secSum(s) {
  if (s.kind === 'list') return s.todo ? 'da completare' : `${s.items.length} esercizi · non conta nei 30 minuti`;
  if (s.kind === 'tech') return '5\' · prima parte del blocco principale';
  if (s.kind === 'circuit') return s.phase === 1 ? '25\' al tuo ritmo' : '20\' al tuo ritmo · seconda parte del blocco principale';
  return `5' · ${s.items.length} stazioni da ${s.work}" lavoro + ${s.rest}" recupero`;
}
async function previewView(key) {
  const cy = ST.cycle, s = cy?.next?.key === key ? cy.next : await H.api('/api/me/kbf/session/' + encodeURIComponent(key));
  const isNext = cy && cy.nextKey === key, ip = cy?.inProgress;
  H.page('train', `${back()}${banner()}<div class="lab rb-lab">${where(s)}</div><div class="h1">Workout <em>${s.wk}</em></div>
    <div class="muted small" style="margin:-6px 0 10px">${s.phase === 1 ? '25\' circuito + 5\' core' : '5\' tecnica + 20\' circuito + 5\' core'} = 30 minuti · riscaldamento e defaticamento a parte · kettlebell ${s.kg} kg</div>
    <div class="row" style="gap:6px;flex-wrap:wrap">${vidBtn(s.phaseVideo, `Spiegazione: ${s.phaseTitle}`, 'data-sv2="phaseVideo"')}${vidBtn(s.blockVideo, `Spiegazione: ${s.grpTitle}`, 'data-sv2="blockVideo"')}${vidBtn(s.wkVideo, `Spiegazione del Workout ${s.wk}`, 'data-sv2="wkVideo"')}</div>
    ${s.sections.map((x) => `<details class="card rb-sec" ${x.id === 'circ' ? 'open' : ''}><summary><b>${esc(x.title)}</b><span class="muted small">${esc(secSum(x))}</span></summary>
      ${x.note || typeof x.rest === 'string' ? `<div class="muted small">${esc(x.note || x.rest)}</div>` : ''}${x.todo ? '<div class="muted small">Il coach sta preparando questa parte. Intanto fai il tuo riscaldamento/defaticamento abituale.</div>' : ''}
      ${vidBtn(x.video, 'Spiegazione', `data-sv="${x.id}"`)}${x.items.map((it) => itemHtml(it, x.kind !== 'list' && !it.fixed)).join('')}</details>`).join('')}
    ${isNext ? `<button class="btn primary block" id="kbgo">${ip ? 'Riprendi l\'allenamento' : 'Inizia allenamento'}</button><div class="muted small" style="text-align:center;margin-top:6px">I timer partono solo quando li avvii tu, parte per parte.</div>` : '<div class="card muted small">Anteprima: la prossima seduta da fare è un\'altra.</div>'}`);
  const A = allItems(s);
  document.querySelectorAll('[data-demo]').forEach((b) => (b.onclick = () => playVideo(A.find((i) => i.demoKey === b.dataset.demo && i.demo)?.demo)));
  bindTuts(document, A);
  document.querySelectorAll('[data-sv]').forEach((b) => (b.onclick = () => playVideo(s.sections.find((x) => x.id === b.dataset.sv)?.video)));
  document.querySelectorAll('[data-sv2]').forEach((b) => (b.onclick = () => playVideo(s[b.dataset.sv2])));
  document.querySelectorAll('.rb-var').forEach((el) => (el.onchange = async () => { ST = await H.api('/api/me/kbf/cycle', 'PUT', { prefs: { [el.dataset.ex]: el.value } }); H.toast('Variante salvata: la puoi cambiare quando vuoi'); previewView(key); }));
  const go = document.getElementById('kbgo');
  if (go) go.onclick = async () => { go.disabled = true; try { const r = ip ? { id: ip.id } : await H.api('/api/me/kbf/runs', 'POST', { id: uid(), key }); location.hash = `#/kbf/run/${r.id}`; } catch (err) { H.toast(err.message, true); go.disabled = false; } };
}

// ---- allenamento ---------------------------------------------------------------------------------------------
let RUN = null, tick = 0, saveT = 0, rev = 0, saving = false, dirty = false;
const PKEY = (id) => `kbfpending:${id}`;
function persistLocal() { try { localStorage.setItem(PKEY(RUN.id), JSON.stringify({ state: RUN.state, pauses: RUN.pauses, rev })); } catch {} }
async function flush() {
  if (!RUN || RUN.status !== 'in_progress' || saving || !dirty) return;
  saving = true; dirty = false;
  try { await H.api(`/api/me/kbf/runs/${RUN.id}`, 'PUT', { state: RUN.state, pauses: RUN.pauses, rev, summary: summary(RUN) }); try { localStorage.removeItem(PKEY(RUN.id)); } catch {} setSync(''); }
  catch { dirty = true; setSync('Non salvato: riprovo appena torna la rete'); clearTimeout(saveT); saveT = setTimeout(flush, 5000); }
  finally { saving = false; if (dirty) { clearTimeout(saveT); saveT = setTimeout(flush, 800); } }
}
function changed() { rev++; dirty = true; persistLocal(); clearTimeout(saveT); saveT = setTimeout(flush, 700); }
const setSync = (t) => { const el = document.getElementById('kbsync'); if (el) el.textContent = t; };
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
const T = { el: (t) => (t?.startAt ? ((t.pauseAt || t.ended || Date.now()) - t.startAt - (t.paused || 0)) / 1000 : 0), running: (t) => !!t?.startAt && !t.pauseAt && !t.ended };
function pauseSec(id, reason) { const t = RUN.state.sec[id]; if (!T.running(t)) return; t.pauseAt = Date.now(); RUN.pauses.push({ sec: id, reason, from: new Date().toISOString(), to: '' }); changed(); }
function resumeSec(id) { const t = RUN.state.sec[id]; if (!t?.pauseAt) return; t.paused = (t.paused || 0) + (Date.now() - t.pauseAt); t.pauseAt = 0; const p = [...RUN.pauses].reverse().find((x) => x.sec === id && !x.to); if (p) p.to = new Date().toISOString(); changed(); }
const mmss = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

async function runView(id) {
  clearInterval(tick);
  RUN = await H.api(`/api/me/kbf/runs/${id}`); rev = RUN.rev || 0;
  try { const p = JSON.parse(localStorage.getItem(PKEY(id)) || 'null'); if (p && p.rev > rev && RUN.status === 'in_progress') { RUN.state = p.state; RUN.pauses = p.pauses; rev = p.rev; dirty = true; flush(); } } catch {}
  RUN.state ||= {}; RUN.state.sec ||= {}; RUN.state.log ||= []; RUN.pauses ||= [];
  if (RUN.status !== 'in_progress') return doneView();
  RUN.state.cur ||= 'warm';
  drawRun(); tick = setInterval(onTick, 250);
}
const S = () => RUN.presc.sections.find((x) => x.id === RUN.state.cur) || { id: 'sum' };
function drawRun() {
  const ids = [...RUN.presc.sections.map((x) => x.id), 'sum'], cur = RUN.state.cur;
  H.page('train', `<div class="rb-run"><div class="rb-top"><a class="sbtn" href="#/kbf" id="kbexit">✕ Esci</a><div class="rb-tt"><b>Workout ${RUN.presc.wk}</b><span class="muted small">${where(RUN.presc)}</span></div><span class="muted small" id="kbsync"></span></div>
    <div class="rb-steps">${ids.map((x) => `<button class="rb-st ${RUN.state.sec[x]?.done ? 'done' : x === cur ? 'on' : ''}" data-go="${x}">${SEC_LAB[x]}</button>`).join('')}</div><div id="kbsec"></div></div>`);
  document.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => { RUN.state.cur = b.dataset.go; changed(); drawRun(); }));
  document.getElementById('kbexit').onclick = () => { flush(); clearInterval(tick); };
  drawSec();
}
const nextId = (s) => { const ids = RUN.presc.sections.map((x) => x.id); return ids[ids.indexOf(s.id) + 1] || 'sum'; };
const nextBtn = (s) => `<button class="btn primary block" data-next="${nextId(s)}">Avanti: ${SEC_LAB[nextId(s)]}</button>`;
const timerBox = (t, shown) => `<div class="rb-timer ${T.running(t) ? 'on' : ''}"><b id="kbclock">${mmss(shown)}</b>${t.pauseAt ? '<span class="pill">In pausa</span>' : ''}</div>
  ${t.startAt && !t.ended ? `<div class="row" style="gap:8px;justify-content:center">${t.pauseAt ? '<button class="sbtn acc" data-resume>▶ Riprendi</button>' : '<button class="sbtn" data-pause>⏸ Pausa</button>'}</div>` : ''}`;
function drawSec() {
  const s = S(), box = document.getElementById('kbsec'); if (!box) return;
  if (s.id === 'sum') return sumView(box);
  const t = (RUN.state.sec[s.id] ||= {});
  const demos = (s.items || []).flatMap((i) => { const v = i.variants?.find((x) => x.k === (t.v?.[i.ex] || i.variant)); const d = v?.demo || i.demo; const tu = v?.tut || i.tut; return [d ? `<button class="sbtn" data-rdemo="${esc(v?.demo ? v.demoKey : i.demoKey)}">▶ ${esc(v?.name || i.name)}</button>` : '', tu ? `<button class="sbtn" data-tut="${esc(v?.tut ? v.demoKey : i.demoKey)}">🎓</button>` : '', i.extraDemo?.demo ? `<button class="sbtn" data-rdemo="${esc(i.extraDemo.key)}">▶ ${esc(i.extraDemo.label || 'Push press')}</button>` : '']; }).join('');
  box.innerHTML = `<div class="h2" style="margin-top:6px">${esc(s.title)}</div>${s.note || typeof s.rest === 'string' ? `<div class="muted small">${esc(s.note || s.rest)}</div>` : ''}
    <div class="row" style="gap:6px;flex-wrap:wrap;margin:8px 0">${vidBtn(s.video, 'Spiegazione', 'data-rsv')}${s.kind !== 'list' ? demos : ''}</div>` + ({ list: secList, tech: secTech, circuit: secCirc, core: secCore }[s.kind])(s, t);
  const A = allItems(RUN.presc);
  box.querySelectorAll('[data-rdemo],[data-demo]').forEach((b) => (b.onclick = () => playVideo(A.find((i) => i.demoKey === (b.dataset.rdemo || b.dataset.demo) && i.demo)?.demo))); // la demo non tocca il timer
  bindTuts(box, A);
  const sv = box.querySelector('[data-rsv]');
  if (sv) sv.onclick = () => { if (T.running(t)) { if (!confirm('Metto in pausa il timer mentre guardi la spiegazione?')) return playVideo(s.video); pauseSec(s.id, 'video'); drawSec(); } playVideo(s.video); };
  bindSec(s, t, box);
}
// riscaldamento / defaticamento: non a tempo, non contano nei 30 minuti
function secList(s, t) {
  return `${s.todo ? `<div class="card rb-prev small"><b>Da completare</b> · il coach sta preparando questa parte. Intanto fai il tuo ${s.id === 'warm' ? 'riscaldamento' : 'defaticamento'} abituale: non conta nei 30 minuti.</div>`
    : s.items.map((it, k) => `<div class="card rb-set"><b>${esc(it.name)}</b>${it.how ? `<div class="muted small">${esc(it.how)}</div>` : ''}${it.demo ? `<button class="sbtn" data-ldemo="${k}">▶ Demo</button>` : ''}</div>`).join('')}
    ${t.done ? nextBtn(s) : `<button class="btn primary block" data-ldone>Fatto</button><button class="sbtn" data-lskip style="margin-top:8px">Salta</button>`}`;
}
// tecnica (fase 2): 5' a tempo, si segna quello che si fa (facoltativo)
function secTech(s, t) {
  const total = s.minutes * 60, el = T.el(t);
  if (t.startAt && el >= total && !t.timeUp) { t.timeUp = true; beep(660, 400); changed(); }
  const L = RUN.state.log.filter((e) => e.sec === s.id);
  return `${!t.startAt ? `${s.items.map((it) => itemHtml(it)).join('')}<button class="btn primary block" data-start>Avvia tecnica · 5'</button>`
    : `${timerBox(t, total - el)}${t.timeUp ? '<div class="card rb-prev" style="text-align:center">Tempo della tecnica finito. Quando sei pronto passa al circuito.</div>' : ''}
      <div class="card">${s.items.map((it) => `<div class="rb-lg"><div class="rb-lgn"><b>${esc(it.name)}</b> <span class="muted small">${it.unit === 'side' ? 'per lato' : ''}</span></div>
        <div class="rb-lgc"><input type="number" min="0" max="20" inputmode="numeric" placeholder="rip" data-tr="${it.ex}" style="width:70px">${kgSel(it, t)}<button class="sbtn acc" data-tadd="${it.ex}">+ Serie</button></div></div>`).join('')}
      <div class="muted small">Segnare le serie è facoltativo. Nessun obiettivo di giri.</div></div>
      <div class="rb-log">${L.length ? L.slice().reverse().map((e) => `<div class="rb-le"><span>${esc(e.name)} · ${e.reps}${e.unit === 'side' ? ' per lato' : ''}${e.kg ? ` · ${e.kg} kg` : ''}</span><button class="sbtn" data-undo="${e.id}">✕</button></div>`).join('') : ''}</div>
      ${t.done ? nextBtn(s) : `<button class="btn ${t.timeUp ? 'primary' : ''} block" data-endsec>Fine tecnica</button>`}`}`;
}
// ---- circuito: a tempo, al proprio ritmo. "Giro fatto" segna le ripetizioni prescritte; il giro incompleto si scrive a mano
const kgDef = (it, t) => Number(t.kg?.[it.ex]) || (RUN.presc.phase === 1 ? RUN.presc.kg : ST.lastLoads[it.ex] || RUN.presc.kg) || 0;
const eqWeights = () => { const c = ST.cycles.find((x) => x.id === RUN.cycleId); return [...new Set([...(c?.eq?.weights || ST.cycle?.eq?.weights || []), RUN.presc.kg].filter(Boolean))].sort((a, b) => a - b); };
const kgSel = (it, t) => (!eff(it, t).kb ? '' : `<select data-kg="${it.ex}">${eqWeights().map((w) => `<option value="${w}" ${kgDef(it, t) === w ? 'selected' : ''}>${w} kg</option>`).join('')}</select>`);
function eff(it, t) { // l'esercizio con la variante scelta oggi (una regressione può cambiare unità e ripetizioni)
  const vk = t.v?.[it.ex] || it.variant, V = it.variants?.find((x) => x.k === vk);
  const unit = V?.unit || it.unit, reps = V?.reps ?? (V && it.variants ? it.baseReps : it.reps);
  return { ...it, variant: vk, name: V?.name || it.name, unit, reps: t.rp?.[it.ex] ?? reps, presc: reps, kb: V ? V.kb : it.kb };
}
const roundDone = (e) => (e.unit === 'combo' ? { clean: { R: e.parts.clean, L: e.parts.clean }, pp: { R: e.parts.pp, L: e.parts.pp } } : e.unit === 'alt' ? { total: e.reps, R: Math.ceil(e.reps / 2), L: Math.floor(e.reps / 2) } : ['side', 'leg'].includes(e.unit) ? { R: e.reps, L: e.reps } : { total: e.reps });
const doneTxt = (u, d) => (u === 'combo' ? `clean ${d.clean.R} dx / ${d.clean.L} sx · push press ${d.pp.R} dx / ${d.pp.L} sx` : u === 'alt' ? `${d.total} (${d.R} dx / ${d.L} sx)` : ['side', 'leg'].includes(u) ? `${d.R} dx / ${d.L} sx` : `${d.total}`);
function secCirc(s, t) {
  const total = s.minutes * 60, el = T.el(t), over = t.startAt && el >= total;
  if (over && !t.timeUp) { t.timeUp = true; beep(660, 400); changed(); }
  t.v ||= {}; t.kg ||= {}; t.rp ||= {};
  const rows = s.items.map((it) => { const e = eff(it, t), canStep = e.unit !== 'combo' && typeof e.reps === 'number';
    return `<div class="rb-lg"><div class="rb-lgn"><b>${esc(e.name)}</b> <span class="muted small">${esc(repsTxt(e, e.presc, e.unit))}</span></div>
      <div class="rb-lgc">${it.variants?.length > 1 ? `<select data-cv="${it.ex}">${it.variants.map((v) => `<option value="${v.k}" ${v.k === e.variant ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>` : ''}
      ${canStep ? `<span class="rb-stp"><button data-dec="${it.ex}">−</button><b>${e.reps}</b><button data-inc="${it.ex}">+</button></span><span class="muted small">${e.unit === 'side' ? 'per lato' : e.unit === 'leg' ? 'per gamba' : e.unit === 'alt' ? 'totali' : ''}</span>` : ''}${kgSel(it, t)}</div></div>`; }).join('');
  const L = RUN.state.log.filter((e) => e.sec === 'circ'), full = L.filter((e) => e.kind === 'round').length;
  return `${t.startAt ? timerBox(t, total - el) : ''}${over ? '<div class="card rb-prev" style="text-align:center">Tempo finito: segna il giro incompleto se c\'è e chiudi il circuito.</div>' : ''}
    <div class="card">${rows}${s.items.some((i) => i.ex === 'push' && i.reps == null) ? '<div class="small" style="color:var(--accent)">Push-up: manca il test. Fai quante ripetizioni riesci con tecnica e scrivile nel giro incompleto, oppure fai il test da "Test".</div>' : ''}</div>
    ${!t.startAt ? `<div class="muted small" style="margin:0 4px 8px">Controlla varianti e peso, poi avvia. Il recupero è dentro il tempo.</div><button class="btn primary block" data-start>Avvia circuito · ${s.minutes}'</button>`
      : `<div class="card"><div class="muted small">Giri completi: <b>${full}</b>${L.some((e) => e.kind === 'part') ? ' + giro incompleto' : ''}</div>
        ${t.done ? '' : `<button class="btn primary block" data-round style="margin-top:6px">+ Giro fatto</button>${t.pform ? partForm(s, t) : '<button class="sbtn" data-pform style="margin-top:6px">Giro incompleto…</button>'}`}</div>
        <div class="rb-log">${L.length ? L.slice().reverse().map((e) => `<div class="rb-le"><span>${e.kind === 'round' ? `Giro ${e.n}` : 'Giro incompleto'}${e.kind === 'part' ? `: ${esc(e.items.filter((i) => Object.values(i.done).some((x) => (typeof x === 'object' ? x.R || x.L : x))).map((i) => `${i.name} ${doneTxt(i.unit, i.done)}`).join(' · ') || '0')}` : ''}</span>${t.done ? '' : `<button class="sbtn" data-undo="${e.id}">✕</button>`}</div>`).join('') : '<div class="muted small">Ancora niente segnato.</div>'}</div>
        ${t.done ? nextBtn(s) : `<button class="btn ${over ? 'primary' : ''} block" data-endsec>Fine circuito</button>`}`}`;
}
function partForm(s, t) {
  const inp = (k, ph) => `<input type="number" min="0" max="50" inputmode="numeric" placeholder="${ph}" data-p="${k}" value="0" style="width:64px">`;
  return `<div class="card rb-set" style="margin-top:8px"><b>Giro incompleto</b><div class="muted small">Scrivi quello che hai fatto davvero di ogni esercizio.</div>
    ${s.items.map((it) => { const e = eff(it, t); return `<div class="rb-row"><span class="small" style="flex:1">${esc(e.name)}</span>${e.unit === 'combo' ? `clean ${inp(`${it.ex}.cR`, 'dx')}${inp(`${it.ex}.cL`, 'sx')} pp ${inp(`${it.ex}.pR`, 'dx')}${inp(`${it.ex}.pL`, 'sx')}`
      : ['side', 'leg'].includes(e.unit) ? `${inp(`${it.ex}.R`, 'dx')}${inp(`${it.ex}.L`, 'sx')}` : `${inp(`${it.ex}.T`, e.unit === 'alt' ? 'totali' : 'rip')}`}</div>`; }).join('')}
    <button class="sbtn acc" data-psave>Segna</button> <button class="sbtn" data-pcancel>Annulla</button></div>`;
}
// ---- core: 5 stazioni, lavoro/recupero della settimana, sempre 5 minuti (l'ultimo recupero compreso) -----------------
function coreAt(s, el) { const per = s.work + s.rest, i = Math.min(s.items.length - 1, Math.floor(el / per)), x = el - i * per; return { i, work: x < s.work && el < s.secs, left: el >= s.secs ? 0 : x < s.work ? s.work - x : per - x, end: el >= s.secs }; }
function secCore(s, t) {
  t.v ||= {}; t.stop ||= {};
  const el = T.el(t), c = coreAt(s, el);
  if (c.end && !t.over) { t.over = true; changed(); }
  const stopped = t.stop[c.i] != null, st = s.items[c.i], nx = s.items[c.i + 1];
  const nm = (it) => eff(it, t).name;
  if (!t.startAt) return `<div class="muted small">${s.work}" lavoro + ${s.rest}" recupero per stazione, 5 stazioni = 5 minuti. Scegli la variante di ogni stazione prima di avviare.</div>
    ${s.items.map((it, k) => `<div class="card rb-set"><div class="rb-row"><b style="flex:1">${k + 1}. ${esc(nm(it))}</b>${it.variants?.length > 1 ? `<select data-cv="${it.ex}">${it.variants.map((v) => `<option value="${v.k}" ${v.k === eff(it, t).variant ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>` : ''}${eff(it, t).kb ? kgSel(it, t) : ''}</div></div>`).join('')}
    <button class="btn primary block" data-start>Avvia core · 5'</button>`;
  return `<div class="rb-int"><div class="muted small">${t.over ? 'Fatto' : c.work && !stopped ? `Stazione ${c.i + 1} di ${s.items.length}` : 'Recupero'}</div>
    <div class="rb-big">${esc(t.over ? 'Core finito' : c.work && !stopped ? nm(st) : `Prossimo: ${nx ? nm(nx) : 'fine'}`)}</div>
    ${timerBox(t, c.left)}<div class="muted small">Totale ${mmss(s.secs - el)}</div>
    ${!t.over && c.work && !stopped ? '<button class="sbtn" data-cstop style="margin-top:8px">Mi fermo qui: il resto è recupero</button>' : ''}</div>
    ${t.done ? nextBtn(s) : `<button class="btn ${t.over ? 'primary' : ''} block" data-endsec>Fine core</button>`}`;
}

function bindSec(s, t, box) {
  const q = (sel, fn) => box.querySelectorAll(sel).forEach((b) => (b.onclick = () => { fn(b); changed(); drawSec(); }));
  q('[data-start]', () => { t.startAt = Date.now(); t.paused = 0; beep(); });
  q('[data-pause]', () => pauseSec(s.id, 'manual'));
  q('[data-resume]', () => resumeSec(s.id));
  q('[data-endsec]', () => { if (t.pauseAt) resumeSec(s.id); t.done = true; t.ended = Date.now(); });
  q('[data-ldone]', () => { t.done = true; });
  q('[data-lskip]', () => { t.done = true; t.skipped = true; });
  box.querySelectorAll('[data-ldemo]').forEach((b) => (b.onclick = () => playVideo(s.items[+b.dataset.ldemo].demo)));
  box.querySelectorAll('[data-next]').forEach((b) => (b.onclick = () => { t.done = true; RUN.state.cur = b.dataset.next; changed(); drawRun(); }));
  box.querySelectorAll('[data-kg]').forEach((el) => (el.onchange = () => { (t.kg ||= {})[el.dataset.kg] = Number(el.value); changed(); }));
  box.querySelectorAll('[data-cv]').forEach((el) => (el.onchange = () => { t.v[el.dataset.cv] = el.value; delete t.rp?.[el.dataset.cv]; changed(); drawSec(); }));
  const step = (ex, d) => { const it = s.items.find((i) => i.ex === ex), e = eff(it, t); t.rp[ex] = Math.max(0, e.reps + d); };
  q('[data-inc]', (b) => step(b.dataset.inc, 1));
  q('[data-dec]', (b) => step(b.dataset.dec, -1));
  const snap = () => s.items.map((it) => { const e = eff(it, t); return { ex: it.ex, variant: e.variant || '', name: e.name, unit: e.unit, reps: e.reps, presc: e.presc, parts: e.parts, kg: e.kb ? kgDef(it, t) : 0 }; });
  box.querySelectorAll('[data-round]').forEach((b) => (b.onclick = () => {
    const items = snap(); if (items.some((i) => i.unit !== 'combo' && typeof i.reps !== 'number')) return H.toast('Push-up senza test: segna il giro come incompleto scrivendo quanti ne hai fatti', true);
    const n = RUN.state.log.filter((e) => e.sec === 'circ' && e.kind === 'round').length + 1;
    RUN.state.log.push({ id: uid(), sec: 'circ', kind: 'round', n, items: items.map((i) => ({ ...i, done: roundDone(i) })), t: Date.now() }); beep(990, 90); changed(); drawSec();
  }));
  q('[data-pform]', () => { t.pform = true; });
  q('[data-pcancel]', () => { t.pform = false; });
  box.querySelectorAll('[data-psave]').forEach((b) => (b.onclick = () => {
    const v = (k) => Math.max(0, Number(box.querySelector(`[data-p="${k}"]`)?.value) || 0);
    const items = snap().map((i) => ({ ...i, done: i.unit === 'combo' ? { clean: { R: v(`${i.ex}.cR`), L: v(`${i.ex}.cL`) }, pp: { R: v(`${i.ex}.pR`), L: v(`${i.ex}.pL`) } } : ['side', 'leg'].includes(i.unit) ? { R: v(`${i.ex}.R`), L: v(`${i.ex}.L`) } : i.unit === 'alt' ? { total: v(`${i.ex}.T`), R: Math.ceil(v(`${i.ex}.T`) / 2), L: Math.floor(v(`${i.ex}.T`) / 2) } : { total: v(`${i.ex}.T`) } }));
    RUN.state.log.push({ id: uid(), sec: 'circ', kind: 'part', items, t: Date.now() }); t.pform = false; changed(); drawSec();
  }));
  box.querySelectorAll('[data-tadd]').forEach((b) => (b.onclick = () => { const it = s.items.find((i) => i.ex === b.dataset.tadd), r = Number(box.querySelector(`[data-tr="${it.ex}"]`).value);
    if (!r) return H.toast('Scrivi le ripetizioni', true);
    RUN.state.log.push({ id: uid(), sec: 'tech', kind: 'set', ex: it.ex, name: it.name, unit: it.unit, reps: r, kg: kgDef(it, t), t: Date.now() }); changed(); drawSec(); }));
  box.querySelectorAll('[data-undo]').forEach((b) => (b.onclick = () => { if (!confirm('Togliere questa voce?')) return; RUN.state.log = RUN.state.log.filter((x) => x.id !== b.dataset.undo); changed(); drawSec(); }));
  q('[data-cstop]', () => { const c = coreAt(s, T.el(t)); t.stop[c.i] = Math.round(s.work - c.left); });
}
function onTick() {
  if (!RUN || !document.getElementById('kbsec')) return clearInterval(tick);
  const s = S(), t = RUN.state.sec[s.id]; if (!t?.startAt || t.ended) return;
  const c = document.getElementById('kbclock');
  if (s.kind === 'core') { const p = coreAt(s, T.el(t)), ph = p.end ? 'end' : `${p.i}:${p.work}`; if (ph !== t._ph) { if (t._ph) beep(p.work ? 990 : 660, p.end ? 500 : 180); t._ph = ph; drawSec(); return; } if (c) c.textContent = mmss(p.left); return; }
  if (s.minutes) { const total = s.minutes * 60; if (c) c.textContent = mmss(total - T.el(t)); if (T.el(t) >= total && !t.timeUp) drawSec(); }
}

// ---- riepilogo: numeri veri, per lato separati, clean e push press separati ---------------------------------------
function addDone(a, u, d) {
  if (u === 'combo') { for (const k of ['clean', 'pp']) { a[k] ||= { R: 0, L: 0 }; a[k].R += d[k].R; a[k].L += d[k].L; } return a; }
  if (d.total != null) a.total = (a.total || 0) + d.total;
  if (d.R != null) { a.R = (a.R || 0) + d.R; a.L = (a.L || 0) + d.L; }
  return a;
}
function summary(r) {
  const L = r.state?.log || [], out = {}, sec = r.state?.sec || {};
  for (const s of r.presc.sections) {
    const t = sec[s.id] || {}, x = { closed: !!t.done, skipped: !!t.skipped };
    if (s.minutes && t.startAt) x.minutes = Math.round(T.el(t) / 6) / 10;
    if (s.kind === 'tech') x.sets = L.filter((e) => e.sec === 'tech').map((e) => ({ ex: e.ex, name: e.name, unit: e.unit, reps: e.reps, kg: e.kg }));
    if (s.kind === 'circuit') {
      const E = L.filter((e) => e.sec === 'circ'), R = E.filter((e) => e.kind === 'round'), tot = {};
      for (const e of E) for (const i of e.items) { const k = `${i.ex}.${i.variant}`; tot[k] ||= { ex: i.ex, variant: i.variant, name: i.name, unit: i.unit, kg: new Set(), done: {} }; addDone(tot[k].done, i.unit, i.done); if (i.kg) tot[k].kg.add(i.kg); }
      const items = s.items.map((it) => { const L2 = R.map((e) => e.items.find((i) => i.ex === it.ex)).filter(Boolean), last = L2.at(-1) || eff(it, t);
        return { ex: it.ex, variant: last.variant || '', name: last.name, unit: last.unit, reps: last.reps, parts: last.parts || null, kg: last.kg ?? (eff(it, t).kb ? kgDef(it, t) : 0), mixed: new Set(L2.map((i) => `${i.variant}|${i.reps}|${i.kg}`)).size > 1 }; });
      Object.assign(x, { rounds: R.length, partial: E.filter((e) => e.kind === 'part').map((e) => e.items.map((i) => ({ ex: i.ex, name: i.name, unit: i.unit, done: i.done }))), items,
        totals: Object.values(tot).map((v) => ({ ...v, kg: [...v.kg] })), sig: items.some((i) => i.mixed) ? '' : items.map((i) => `${i.ex}.${i.variant}.${i.reps ?? JSON.stringify(i.parts)}.${i.kg}`).join('|') });
    }
    if (s.kind === 'core') {
      const el = Math.min(s.secs, T.el(t)), per = s.work + s.rest;
      x.work = s.work; x.rest = s.rest; x.secs = Math.round(el);
      x.stations = s.items.map((it, i) => { const st = i * per, e = eff(it, t); const done = t.stop?.[i] != null ? t.stop[i] : el >= st + s.work ? s.work : Math.max(0, Math.round(el - st)); return { ex: it.ex, variant: e.variant || '', name: e.name, secs: done, full: done >= s.work, kg: e.kb ? kgDef(it, t) : 0 }; });
    }
    out[s.id] = x;
  }
  return out;
}
const sumLines = (r, sm) => r.presc.sections.map((s) => { const x = sm[s.id]; if (!x) return ''; const bits = [];
  if (s.kind === 'circuit') { bits.push(`${x.rounds} giri completi${x.partial?.length ? ' + giro incompleto' : ''}`); for (const v of x.totals || []) bits.push(`${v.name}: ${doneTxt(v.unit, v.done)}${v.kg.length ? ` · ${v.kg.join('/')} kg` : ''}`); }
  if (s.kind === 'tech' && x.sets?.length) bits.push(x.sets.map((e) => `${e.name.replace(' · tecnica', '')} ${e.reps}${e.unit === 'side' ? ' per lato' : ''}`).join(' · '));
  if (s.kind === 'core' && x.stations) bits.push(`${mmss(x.secs)} su 5:00 · ${x.work}/${x.rest}`, ...x.stations.filter((y) => !y.full).map((y) => `${y.name} ${y.secs}"`));
  return `<div class="rb-sm ${x.closed ? '' : 'todo'}"><b>${SEC_LAB[s.id]}</b> ${x.skipped ? '<span class="muted small">saltato</span>' : x.closed ? '' : '<span class="muted small">non chiuso</span>'}<div class="small">${bits.map(esc).join('<br>') || '<span class="muted">—</span>'}</div></div>`; }).join('');
function sumView(box) {
  const sm = summary(RUN), main = ['tech', 'circ', 'core'].filter((k) => sm[k]), all = main.every((k) => sm[k].closed);
  box.innerHTML = `<div class="h2" style="margin-top:6px">Riepilogo</div><div class="card">${sumLines(RUN, sm)}</div>
    <div class="card"><b>Com'è andata? (facoltativo)</b><div class="qchips" style="margin:8px 0">${[...Array(10)].map((_, i) => `<button class="qchip ${RUN.rpe === i + 1 ? 'on' : ''}" data-rpe="${i + 1}">${i + 1}</button>`).join('')}</div>
      <div class="muted small">Fatica da 1 (leggerissimo) a 10 (al limite).</div><textarea id="kbnote" rows="2" placeholder="Note" style="width:100%;margin-top:8px">${esc(RUN.note || '')}</textarea></div>
    ${all ? '' : '<div class="card rb-prev small">Alcune parti non sono chiuse: puoi concludere come lavoro ridotto.</div>'}
    <button class="btn primary block" data-fin="${all ? 'done' : 'reduced'}">${all ? '✓ Seduta completata' : '✓ Completata con lavoro ridotto'}</button>
    ${all ? '<button class="btn block" data-fin="reduced" style="margin-top:8px">Completata con lavoro ridotto</button>' : '<button class="btn block" data-fin="done" style="margin-top:8px">Era tutto fatto: completata</button>'}
    <button class="sbtn" data-fin="partial" style="margin-top:10px">Interrotta: la rifaccio un'altra volta</button>`;
  box.querySelectorAll('[data-rpe]').forEach((b) => (b.onclick = () => { RUN.rpe = +b.dataset.rpe; box.querySelectorAll('[data-rpe]').forEach((x) => x.classList.toggle('on', x === b)); }));
  box.querySelectorAll('[data-fin]').forEach((b) => (b.onclick = async () => {
    const st = b.dataset.fin; if (st === 'partial' && !confirm('La seduta resta interrotta e la prossima volta la rifai. Ok?')) return;
    box.querySelectorAll('[data-fin]').forEach((x) => (x.disabled = true)); clearTimeout(saveT); dirty = false;
    try { const r = await H.api(`/api/me/kbf/runs/${RUN.id}/finish`, 'POST', { status: st, state: RUN.state, pauses: RUN.pauses, summary: summary(RUN), rpe: RUN.rpe || '', note: document.getElementById('kbnote').value });
      try { localStorage.removeItem(PKEY(RUN.id)); } catch {} RUN = r.run; ST = r.state; clearInterval(tick); H.refreshMe(); H.toast(st === 'partial' ? 'Salvata come interrotta' : 'Seduta salvata 💪'); doneView(); }
    catch (err) { H.toast(err.message, true); box.querySelectorAll('[data-fin]').forEach((x) => (x.disabled = false)); }
  }));
}
function doneView() {
  const sm = RUN.summary || summary(RUN), lab = { done: 'Completata', reduced: 'Completata con lavoro ridotto', partial: 'Interrotta', in_progress: 'In corso' }[RUN.status];
  H.page('train', `${back()}<div class="h1">Workout <em>${RUN.presc.wk}</em></div><div class="muted small" style="margin:-6px 0 10px">${where(RUN.presc)} · ${lab}${RUN.endedAt ? ` · ${dIt(RUN.endedAt)}` : ''}${RUN.rpe ? ` · fatica ${RUN.rpe}` : ''}</div>
    <div class="card">${sumLines(RUN, sm)}</div>${RUN.note ? `<div class="card small">${esc(RUN.note)}</div>` : ''}<a class="btn primary block" href="#/kbf">Torna al programma</a>`);
}

// ---- test: sempre a mano, fotocamera facoltativa solo dove conta davvero (push-up standard, trazioni libere) -------------
function testsView(kind, cp = '') {
  const cy = ST.cycle;
  if (!kind) {
    H.page('train', `${back()}<div class="h1">I <em>test</em></div><div class="card small muted">Press: kettlebell con cui fai 6–8 strict press per braccio, decide il lato più debole. Push-up: massimo tecnico nella variante che riesci. Trazioni: facoltative. Si rifanno a fine settimana 6 e 12.${vidBtn(ST.testVideo, 'Spiegazione dei test', 'data-v="test"')}</div>
      ${['press', 'push', 'pull'].map((k) => `<a class="card" href="#/kbf/test/${k}"><b>${{ press: 'Press', push: 'Push-up', pull: 'Trazioni (facoltativo)' }[k]}</b><div class="muted small">Nuova rilevazione</div></a>`).join('')}
      <div class="h2">Tutte le rilevazioni</div>${ST.tests.length ? ST.tests.slice().reverse().map((t) => `<div class="card small"><b>${{ press: 'Press', push: 'Push-up', pull: 'Trazioni' }[t.kind]}</b> · ${dIt(t.date)} · ciclo ${ST.cycles.find((c) => c.id === t.cycleId)?.n || '–'}${t.cp ? ` · ${CP_LAB[t.cp]}` : ''}${t.edits?.length ? ' · corretto' : ''}
        <div>${esc(testLine(t))}${t.kind === 'press' && t.weakSide ? ` · più debole: ${t.weakSide === 'dx' ? 'destro' : 'sinistro'}` : ''}</div><div class="muted">${t.kind === 'press' ? 'a mano' : esc(srcTxt(t))}${t.note ? ` · ${esc(t.note)}` : ''}</div></div>`).join('') : '<div class="empty">Nessun test ancora.</div>'}`);
    return bindVideos();
  }
  const id = uid(), today = ST.today, cpTxt = cp ? `<div class="pill" style="margin-bottom:8px">${esc(CP_LAB[cp])}</div>` : '';
  const common = `<div class="f"><label class="small">Data</label><input type="date" name="date" max="${today}" value="${today}"></div><div class="f"><label class="small">Note</label><input name="note" maxlength="300"></div>`;
  if (kind === 'press') {
    const d = ST.testDemo;
    H.page('train', `${back('#/kbf/test', 'Test')}<div class="h1">Test del <em>press</em></div>${cpTxt}
      <div class="card small muted">Strict military press a una mano: dal rack, senza spinta delle gambe, discesa controllata, niente cedimento. Riferimento: 6–8 per braccio (8 ideale), decide il lato più debole.${d ? '<br><button class="sbtn" data-tdemo style="margin-top:6px">▶ Demo</button>' : ''}${vidBtn(ST.testVideo, 'Spiegazione', 'data-v="test"')}</div>
      <form id="tf" class="card"><div class="f"><label class="small">Kettlebell (kg)</label><input name="kg" type="number" min="1" max="100" step="0.5" inputmode="decimal" value="${esc(cy?.kg || '')}" required></div>
        <div class="row" style="gap:8px"><div class="f" style="flex:1"><label class="small">Destra</label><input name="r" type="number" min="0" max="50" inputmode="numeric" required></div><div class="f" style="flex:1"><label class="small">Sinistra</label><input name="l" type="number" min="0" max="50" inputmode="numeric" required></div></div>
        ${common}<button class="btn primary block">Salva il test</button></form>`);
    bindVideos(); const f = document.getElementById('tf'); if (d) document.querySelector('[data-tdemo]').onclick = () => playVideo(d);
    f.onsubmit = (e) => { e.preventDefault(); saveTest({ id, kind, cp, kg: f.kg.value, repsR: f.r.value, repsL: f.l.value, date: f.date.value, note: f.note.value }, f); };
    return;
  }
  const push = kind === 'push', d = push ? ST.pushDemo : ST.pullDemo; let ai = null;
  H.page('train', `${back('#/kbf/test', 'Test')}<div class="h1">Test <em>${push ? 'push-up' : 'trazioni'}</em></div>${cpTxt}
    <div class="card small muted">${push ? 'Massimo tecnico, senza forzare. Puoi usare una variante più facile: resta registrata.' : 'Facoltativo, solo se hai una sbarra. Zero è un risultato valido; puoi anche farle con l\'elastico.'}${d ? '<br><button class="sbtn" data-tdemo style="margin-top:6px">▶ Demo</button>' : ''}</div>
    <form id="tf" class="card">${!push ? '<label class="rb-ck"><input type="checkbox" name="na"> <span>Non ho una sbarra (non conta come zero)</span></label>' : ''}
      <div class="row" style="gap:8px;align-items:flex-end"><div class="f"><label class="small">${push ? 'Variante' : 'Come'}</label><select name="v">${push ? Object.entries(PUSHV).map(([k, l]) => `<option value="${k}">${l}</option>`).join('') : '<option value="free">Libere</option><option value="band">Con elastico</option>'}</select></div>
        <div class="f" style="flex:1"><label class="small">Ripetizioni</label><input name="reps" type="number" min="0" max="200" inputmode="numeric"></div></div>
      ${!push ? '<div class="f"><label class="small">Elastico (se usato)</label><input name="band" maxlength="30"></div>' : ''}
      <button type="button" class="sbtn" id="tai">📷 Conta con la fotocamera (facoltativo)</button><div id="taiout" class="small"></div>${common}<button class="btn primary block">Salva il test</button></form>`);
  const f = document.getElementById('tf'); if (d) document.querySelector('[data-tdemo]').onclick = () => playVideo(d);
  document.getElementById('tai').onclick = () => {
    if (f.v.value !== (push ? 'standard' : 'free')) return H.toast(`La fotocamera conta solo ${push ? 'i push-up standard' : 'le trazioni libere'}: scrivi a mano`, true);
    if (!navigator.mediaDevices?.getUserMedia) return H.toast('Fotocamera non disponibile: scrivi il numero a mano', true);
    qualityTest({ ex: push ? 'pushups' : 'pullups', me: H.me(), api: H.api, toast: H.toast, onResult: (r) => { ai = r; f.reps.value = r.valid; document.getElementById('taiout').textContent = `Fotocamera: ${r.valid} valide. Controlla e correggi se serve.`; }, onFail: () => H.toast('Nessun problema: scrivi il numero a mano') });
  };
  f.onsubmit = (e) => { e.preventDefault(); if (!f.na?.checked && f.reps.value === '') return H.toast('Scrivi le ripetizioni (anche 0)', true);
    saveTest({ id, kind, cp, na: !!f.na?.checked, variant: f.v.value, reps: f.reps.value, band: f.band?.value, ai, source: ai?.ok ? (Number(f.reps.value) === ai.valid ? 'ai' : 'ai_edit') : 'manual', date: f.date.value, note: f.note.value }, f); };
}
async function saveTest(body, f) { const btn = f.querySelector('button.primary'); btn.disabled = true; try { ST = await H.api('/api/me/kbf/tests', 'POST', body); H.toast('Test salvato'); location.hash = body.cp ? '#/kbf' : '#/kbf/test'; } catch (err) { H.toast(err.message, true); btn.disabled = false; } }

// ---- foto (private): inizio, settimana 6, settimana 12, confronto fianco a fianco -----------------------------------
function photosView(cpKey) {
  const cy = ST.cycle, me = H.me(), VIEWS = [['front', 'Fronte'], ['side', 'Profilo'], ['back', 'Retro']];
  if (!cy) return (location.hash = '#/kbf');
  const img = (p) => `<img src="/api/me/photos/${esc(p.file)}" alt="" loading="lazy">`;
  H.page('train', `${back()}<div class="h1">Le tue <em>foto</em></div><div class="card small muted">Fronte, profilo e retro con luce e distanza simili. Restano private e si possono saltare: non bloccano niente.</div>
    ${cy.checkpoints.map((c) => `<div class="card ${cpKey === c.key ? 'rb-hi' : ''}"><b>${esc(c.title)}</b>${c.reached ? '' : ' <span class="muted small">(non ancora)</span>'}
      <div class="rb-pgrid">${VIEWS.map(([v, l]) => { const p = c.photos.filter((x) => x.view === v).at(-1); return `<div class="rb-pc">${p ? `${img(p)}<button class="sbtn" data-del="${esc(p.id)}">Elimina</button>` : c.reached ? `<label class="rb-up">📷<span>${l}</span><input type="file" accept="image/*" capture="environment" data-cp="${c.key}" data-view="${v}" hidden></label>` : `<div class="rb-up off"><span>${l}</span></div>`}</div>`; }).join('')}</div></div>`).join('')}
    <div class="h2">Confronta</div><div class="card"><select id="cv">${VIEWS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select><div class="rb-cmp" id="cmp" style="grid-template-columns:repeat(3,1fr)"></div></div>`);
  document.querySelectorAll('[data-cp]').forEach((el) => (el.onchange = async () => {
    const file = el.files[0]; if (!file) return; const fd = new FormData();
    fd.append('kind', 'kbf'); fd.append('kbCycle', cy.id); fd.append('kbCp', el.dataset.cp); fd.append('kbView', el.dataset.view); fd.append('date', ST.today); fd.append('file', file);
    try { const p = await H.api('/api/me/photos', 'POST', fd); me.photos.push(p); await load(); H.toast('Foto salvata'); photosView(cpKey); } catch (err) { H.toast(err.message, true); }
  }));
  document.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { if (!confirm('Eliminare questa foto?')) return; await H.api('/api/me/photos/' + b.dataset.del, 'DELETE'); me.photos = me.photos.filter((x) => x.id !== b.dataset.del); await load(); photosView(cpKey); }));
  const cmp = () => { const v = document.getElementById('cv').value; document.getElementById('cmp').innerHTML = ST.cycle.checkpoints.map((c) => { const p = c.photos.filter((x) => x.view === v).at(-1); return `<div>${p ? img(p) : '<div class="rb-up off"><span>—</span></div>'}<div class="muted small">${esc(c.title)}</div></div>`; }).join(''); };
  document.getElementById('cv').onchange = cmp; cmp();
}

// ---- storico e confronti: solo sedute confrontabili (stesso esercizio, variante, durata, prescrizione); il carico si vede
function historyView() {
  const cyc = ST.cycles, ok = ST.runs.filter((r) => ['done', 'reduced'].includes(r.status) && r.summary?.circ);
  const GT = { f1: 'Fase 1', b78: 'Settimane 7–8', b910: 'Settimane 9–10', b1112: 'Settimane 11–12' };
  const groups = {}; // chiave = parte del programma + workout + circuito senza il carico
  for (const r of ok) { const c = r.summary.circ, k = `${r.grp}|${r.wk}|${(c.items || []).map((i) => `${i.ex}.${i.variant}.${i.reps ?? JSON.stringify(i.parts)}`).join(',')}`; (groups[k] ||= []).push(r); }
  const desc = (r) => (r.summary.circ.items || []).map((i) => `${i.name} ${repsTxt({ ...i, seqs: i.parts?.clean === 3 ? 3 : 0 }, i.reps, i.unit)}`).join(' · ');
  H.page('train', `${back()}<div class="h1">Storico e <em>confronti</em></div>
    ${cyc.map((c) => { const T = ST.tests.filter((t) => t.cycleId === c.id); return `<div class="card"><b>Ciclo ${c.n}</b> <span class="muted small">dal ${dIt(c.startedAt)}${c.endedAt ? ` al ${dIt(c.endedAt)}` : ''} · ${c.kg} kg · ${c.done} sedute</span>
      ${['press', 'push', 'pull'].map((k) => { const L = T.filter((t) => t.kind === k); return L.length ? `<div class="small">${{ press: 'Press', push: 'Push-up', pull: 'Trazioni' }[k]}: ${L.map((t) => `${t.cp ? CP_LAB[t.cp] : dIt(t.date)} ${esc(testLine(t))}`).join(' → ')}</div>` : ''; }).join('')}</div>`; }).join('') || '<div class="empty">Ancora niente.</div>'}
    <div class="muted small" style="margin:4px">Ogni riquadro confronta solo sedute uguali: stessa parte del programma, stesso workout, stessi esercizi, varianti e ripetizioni. Se cambia il circuito si apre un riquadro nuovo. Più giri con un carico più leggero non vuol dire automaticamente meglio.</div>
    ${Object.values(groups).map((L) => `<div class="card"><b>${GT[L[0].grp]} · Workout ${L[0].wk}</b><div class="muted small">${esc(desc(L[0]))}</div>
      ${L.map((r) => { const c = r.summary.circ; return `<div class="small">Ciclo ${cyc.find((x) => x.id === r.cycleId)?.n || ''} · ${dIt(r.startedAt)} · <b>${c.rounds} giri</b>${c.partial?.length ? ' + incompleto' : ''} · ${[...new Set((c.items || []).map((i) => i.kg).filter(Boolean))].join('/')} kg${r.rpe ? ` · fatica ${r.rpe}` : ''}</div>`; }).join('')}</div>`).join('')}
    <div class="h2">Sedute</div>${ST.runs.slice().reverse().map((r) => `<a class="wo" href="#/kbf/run/${r.id}"><div class="num">${{ done: '✓', reduced: '½', partial: '…', in_progress: '▶' }[r.status]}</div><div style="flex:1"><div class="t">${esc(r.title)}</div><div class="muted small">Ciclo ${cyc.find((c) => c.id === r.cycleId)?.n || ''} · ${r.startedAt ? dIt(r.startedAt) : ''} · ${{ done: 'completata', reduced: 'lavoro ridotto', partial: 'interrotta', in_progress: 'in corso' }[r.status]}</div></div></a>`).join('') || '<div class="empty">Nessuna seduta ancora.</div>'}`);
}

// ---- schede fuori dal programma: Allenamenti e Oggi --------------------------------------------------------------
export async function kbfTrainCard() {
  try { await load(); } catch { return ''; }
  if (!ST.open) return '';
  const cy = ST.cycle;
  return `<a class="prog rb-tc" href="#/kbf"><div class="cover" style="background-image:url('/img/cover-foundations.jpg')"></div>
    <div class="body"><div class="row"><span class="pill ok">${ST.preview ? 'Bozza · solo staff' : 'Nuovo programma'}</span><span class="pill">12 settimane</span><span class="pill">1 kettlebell</span></div><div class="title">${esc(ST.title)}</div>
    <div class="muted small">${cy ? `${cy.status === 'paused' ? 'In pausa · ' : ''}Ciclo ${cy.n} · ${cy.doneKeys.length}/36 sedute${cy.next ? ` · prossima: settimana ${cy.next.week}, Workout ${cy.next.wk}` : ''}` : esc(ST.subtitle)}</div><div class="go">${cy ? 'Apri ›' : 'Scopri e inizia ›'}</div></div></a>`;
}
export async function kbfHomeCard(el) {
  try { await load(); } catch { return; }
  if (!ST.open || !ST.cycle || !el) return;
  const cy = ST.cycle, n = cy.next;
  if (n && cy.status === 'active' && H.me().id !== 'admin-preview') H.api('/api/me/next', 'PUT', { title: `Workout ${n.wk}`, program: ST.title }).catch(() => {});
  el.innerHTML = cy.status === 'paused' ? `<a class="card next-wo" href="#/kbf"><div class="lab">${esc(ST.title)} in pausa</div><div class="t">Riprendi quando vuoi</div></a>`
    : cy.inProgress ? `<div class="card next-wo"><div class="lab">${esc(ST.title)} · seduta a metà</div><div class="t">Workout ${esc(cy.inProgress.wk)}</div><a class="btn primary block" style="margin-top:12px" href="#/kbf/run/${cy.inProgress.id}">Riprendi</a></div>`
    : n ? `<div class="card next-wo"><div class="lab">Il tuo prossimo allenamento · ${esc(ST.title)}</div><div class="t">Workout ${n.wk}</div><div class="muted small">${where(n)}</div><a class="btn primary block" style="margin-top:12px" href="#/kbf/s/${encodeURIComponent(n.key)}">▶ Apri la scheda</a></div>`
    : `<a class="card next-wo" href="#/kbf"><div class="lab">${esc(ST.title)}</div><div class="t">12 settimane completate 💪</div></a>`;
}
