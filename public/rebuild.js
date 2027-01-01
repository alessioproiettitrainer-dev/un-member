// REBUILD nell'app: home del percorso, attrezzatura, anteprima della seduta, allenamento guidato, test, foto, storico.
// I dati stanno sul server (/api/me/rebuild…): qui solo la schermata. Guardare video non tocca mai timer né avanzamento.
import { embedUrl } from './engine.js';
import { startPlayer } from './player.js';
import { qualityTest } from './qtest.js';

let H = null; // { api, toast, esc, page, me, refreshMe }
export const rbSetup = (h) => (H = h);
const esc = (s) => H.esc(s);
let ST = null; // ultimo stato da /api/me/rebuild
const load = async () => (ST = await H.api('/api/me/rebuild'));
const uid = () => (crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')).replace(/-/g, '').slice(0, 24);
const WD = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
const dIt = (d, o = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(String(d).slice(0, 10) + 'T12:00:00').toLocaleDateString('it-IT', o);
const giri = (n, half) => `${n} ${n === 1 ? 'giro' : 'giri'}${half ? ' e ½' : ''}`;
const kgTxt = (kg, n) => (kg ? `${n > 1 ? '2 × ' : '1 × '}${kg} kg` : '');
const SEC_LAB = { warm1: 'Riscaldamento', warm2: '2 set', main: 'Principale', comp: 'Complementare', fin: 'Finale', cool: 'Defaticamento', sum: 'Riepilogo' };
const back = (href = '#/rebuild', t = 'REBUILD') => `<a class="back" href="${href}">‹ ${t}</a>`;

// sottotitoli in inglese solo per chi ha il telefono in un'altra lingua (chi è in italiano non scarica niente)
const SUBS_EN = !(navigator.languages?.length ? navigator.languages : [navigator.language || 'it']).some((l) => /^it\b/i.test(l));
// ---- video: spiegazioni (link YouTube/Vimeo/Drive o mp4 caricato) e demo degli esercizi. Solo un riquadro, nient'altro --------
function playVideo(v, onClose) {
  const url = v?.url || v?.video; if (!url) return;
  const emb = embedUrl(url), m = document.createElement('div');
  m.className = 'photoview welcomeview rb-vid';
  m.innerHTML = `${emb ? `<iframe src="${esc(emb + (emb.includes('?') ? '&' : '?') + 'autoplay=1')}" allow="autoplay; encrypted-media; fullscreen" allowfullscreen title="Video"></iframe>`
    : `<video src="${esc(url)}" ${v.poster ? `poster="${esc(v.poster)}"` : ''} controls autoplay playsinline loop>${v.subs && SUBS_EN ? `<track kind="subtitles" srclang="en" label="English" src="${esc(v.subs)}" default>` : ''}</video>`}
    ${v.title || v.name ? `<div class="rb-vt">${esc(v.title || v.name)}</div>` : ''}<button class="icon" aria-label="Chiudi">✕</button>`;
  m.querySelector('.icon').onclick = () => { m.querySelector('video')?.pause(); m.remove(); onClose?.(); };
  document.body.append(m);
}
const vidBtn = (v, label, attr) => (v?.url ? `<button class="sbtn rb-vb" ${attr}>▶ ${esc(label)}</button>` : '');

// ---- piccoli suoni per gli intervalli (niente file da scaricare) --------------------------------------------------
let AC = null;
function beep(f = 880, ms = 160) { try { AC ||= new (window.AudioContext || window.webkitAudioContext)(); const o = AC.createOscillator(), g = AC.createGain(); o.frequency.value = f; g.gain.value = 0.25; o.connect(g); g.connect(AC.destination); o.start(); o.stop(AC.currentTime + ms / 1000); } catch {} }

// ---- router: #/rebuild[/…] ---------------------------------------------------------------------------------------
export async function rebuildRoute(parts) {
  await load();
  if (!ST.open) return H.page('train', `${back('#/train', 'Allenamenti')}<div class="h1">RE<em>BUILD</em></div><div class="card"><b>Disponibile dal ${dIt(ST.publishAt, { day: 'numeric', month: 'long', year: 'numeric' })}</b></div>`);
  const [a, b] = parts;
  if (a === 'setup') return setupView(b === 'nuovo');
  if (a === 's' && b) return previewView(decodeURIComponent(b));
  if (a === 'run' && b) return runView(b);
  if (a === 'test') return testsView(b);
  if (a === 'foto') return photosView(b);
  if (a === 'storico') return historyView();
  if (a === 'indietro') return backView();
  return homeView();
}

const banner = () => (ST.preview ? `<div class="card rb-prev">👀 <b>Anteprima</b> · lo vedi solo tu: i membri lo trovano dal ${dIt(ST.publishAt, { day: 'numeric', month: 'long', year: 'numeric' })}.</div>` : '');
const where = (n) => (n ? `${esc(n.phaseTitle)} · ${esc(n.blockTitle)} · Settimana ${n.week} · Seduta ${n.slot} di 3` : '');
const structure = () => `<div class="rb-struct">${ST.phases.map((p) => `<div class="rb-ph ${p.status !== 'published' ? 'draft' : ''}"><b>${esc(p.title)}</b>${p.status !== 'published' ? ' <span class="pill">In preparazione</span>' : ''}
  ${p.desc ? `<div class="muted small">${esc(p.desc)}</div>` : ''}${vidBtn(p.video, 'Guarda la spiegazione della fase', `data-v="phase:${p.id}"`)}
  ${p.status === 'published' ? p.blocks.map((b) => `<div class="rb-bl"><span>${esc(b.title)} · ${b.weeks} settimane · ${b.sessions} sedute</span>${b.locked ? '<span class="pill">🔒 Si sblocca quando ci arrivi</span>' : vidBtn(b.video, 'Spiegazione', `data-v="block:${b.id}"`)}</div>`).join('') : ''}</div>`).join('')}</div>`;
function bindVideos(root = document) {
  root.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.v, P = ST.phases;
    const v = k === 'intro' ? ST.intro : k === 'test' ? ST.testVideo : k.startsWith('phase:') ? P.find((p) => 'phase:' + p.id === k)?.video : k.startsWith('block:') ? P.flatMap((p) => p.blocks).find((x) => 'block:' + x.id === k)?.video : null;
    playVideo(v);
  }));
}

// ---- home del percorso ------------------------------------------------------------------------------------------
async function homeView() {
  const cy = ST.cycle;
  if (!cy) {
    const past = ST.cycles.filter((c) => c.status === 'closed');
    H.page('train', `${back('#/train', 'Allenamenti')}${banner()}<div class="h1">RE<em>BUILD</em></div>
      <div class="card"><div class="muted">Kettlebell e corpo libero, 3 sedute a settimana più 2 giornate extra facoltative. Si avanza solo quando fai le sedute: se salti qualche giorno riprendi da dove eri.</div>
        ${vidBtn(ST.intro, 'Guarda la spiegazione', 'data-v="intro"')}</div>
      <div class="h2">Come è fatto</div>${structure()}
      <div class="card"><b>Si parte sempre da qui</b><div class="muted small">Fase 1 · Blocco 1 · Settimana 1 · Seduta 1 · Workout A, qualunque giorno inizi.</div>
        <a class="btn primary block" style="margin-top:12px" href="#/rebuild/setup">Inizia REBUILD</a></div>
      ${past.length ? `<div class="h2">Cicli precedenti</div>${past.map((c) => `<a class="card" href="#/rebuild/storico"><b>Ciclo ${c.n}</b><div class="muted small">dal ${dIt(c.startedAt)}${c.endedAt ? ` al ${dIt(c.endedAt)}` : ''} · ${c.done} sedute</div></a>`).join('')}` : ''}`);
    return bindVideos();
  }
  if (cy.status === 'paused') return returnView();
  const n = cy.next, seq = ST.phases.filter((p) => p.status === 'published');
  const doneSet = new Set(cy.doneKeys);
  const bars = seq.map((p) => `<div class="rb-pbar"><b>${esc(p.title)}</b>${p.blocks.filter((b) => b.sessions).map((b) => { const d = cy.doneKeys.filter((k) => k.startsWith(b.id + ':')).length; return `<div class="rb-brow"><span>${esc(b.title)}</span><i><u style="width:${Math.round((d / b.sessions) * 100)}%"></u></i><span>${d}/${b.sessions}</span></div>`; }).join('')}</div>`).join('');
  const cpDue = cy.checkpoints.filter((c) => c.reached && c.photos.length < 3 && !(c.later && (Date.now() - Date.parse(c.later)) < 3 * 864e5));
  const lastT = (k) => ST.tests.filter((t) => t.kind === k && t.cycleId === cy.id).at(-1);
  const inProg = cy.inProgress;
  // traguardo appena raggiunto (fine blocco / fine fase): risultati, carichi, foto e test da rifare
  const lc = cy.checkpoints.filter((c) => c.reached && c.block).at(-1), showLc = lc && (!n || n.nAll === lc.n + 1);
  const lcRuns = showLc ? ST.runs.filter((r) => r.cycleId === cy.id && r.key.startsWith(lc.block + ':') && ['done', 'reduced'].includes(r.status) && r.summary?.main) : [];
  const resTxt = (m) => (m.seqId ? `${m.doneName}: ${giri(m.rounds, m.half)}` : m.ladders != null ? `${m.ladders} ladder fino a ${m.top}` : m.rounds != null ? `${m.rounds} giri` : `${m.sets} serie`) + (m.kg?.length ? ` · ${m.kg.join('/')}` : '');
  const lcCard = showLc ? `<div class="card rb-cp"><b>🏁 ${esc(lc.title)}</b><div class="muted small">Le sedute di questo blocco, i carichi e le foto. Se vuoi, rifai i test.</div>
    ${['A', 'B'].map((wk) => { const L = lcRuns.filter((r) => r.wk === wk); if (!L.length) return '';
      const groups = {}; for (const r of L) { const m = r.summary.main, g = m.doneName || ''; (groups[g] ||= []).push(m.seqId ? giri(m.rounds, m.half).replace(/ giri| giro/, '') : resTxt(m)); }
      const kg = [...new Set(L.flatMap((r) => r.summary.main.kg || []))];
      return `<div class="small" style="margin-top:6px"><b>Workout ${wk}</b>${Object.entries(groups).map(([g, v]) => `<div>${g ? `${esc(g.replace('Variante ', ''))}: ` : ''}${esc(v.join(' → '))}${g ? ' giri' : ''}</div>`).join('')}${kg.length ? `<div class="muted">Carichi: ${esc(kg.join(', '))}</div>` : ''}</div>`; }).join('')}
    <div class="small" style="margin-top:6px">📷 Foto: ${lc.photos.length}/3</div>
    <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap"><a class="btn" href="#/rebuild/foto/${encodeURIComponent(lc.key)}">Foto</a><a class="btn" href="#/rebuild/test">Rifai i test</a><a class="btn" href="#/rebuild/storico">Storico</a></div></div>` : '';
  H.page('train', `${back('#/train', 'Allenamenti')}${banner()}
    <div class="h1">RE<em>BUILD</em></div>
    <div class="muted small" style="margin:-6px 0 12px">Ciclo ${cy.n} · dal ${dIt(cy.startedAt)} · ${cy.eq.mode === 'double' ? 'versione con 2 kettlebell' : 'versione con 1 kettlebell'}</div>
    ${inProg ? `<div class="card rb-next"><div class="lab">Seduta lasciata a metà</div><div class="t">${esc(inProg.title)}</div><a class="btn primary block" style="margin-top:10px" href="#/rebuild/run/${inProg.id}">Riprendi la seduta</a></div>` : ''}
    ${n && !inProg ? `<div class="card rb-next"><div class="lab">La tua prossima seduta</div><div class="t">${esc(n.title)}</div>
      <div class="muted small">${where(n)}${n.sub ? ` · ${esc(n.sub)}` : ''} · circa ${n.estMin} min</div>
      ${cy.plan[0] ? `<div class="muted small">Prevista ${dIt(cy.plan[0].date)} (la puoi fare quando vuoi)</div>` : ''}
      <a class="btn primary block" style="margin-top:12px" href="#/rebuild/s/${encodeURIComponent(n.key)}">Apri la scheda</a></div>` : ''}
    ${!n ? `<div class="card rb-next"><div class="lab">Complimenti</div><div class="t">${esc(seq.at(-1)?.title || 'Fase')} completata 💪</div>
      <div class="muted small">Hai fatto ${cy.doneKeys.length} sedute. ${ST.phases.some((p) => p.status !== 'published') ? 'La fase successiva è in preparazione: quando esce la trovi qui e riparti da dove sei.' : ''}</div>
      <div class="row" style="gap:8px;margin-top:12px;flex-wrap:wrap"><a class="btn" href="#/rebuild/storico">Riepilogo</a><a class="btn" href="#/train">Un altro percorso</a><a class="btn" href="#/rebuild/setup/nuovo">Nuovo ciclo</a></div></div>` : ''}
    ${lcCard}
    ${cpDue.length ? `<div class="card rb-cp"><b>📷 Foto: ${esc(cpDue[0].title)}</b><div class="muted small">Fronte, profilo e retro, con luce e distanza simili ogni volta. Restano private.</div>
      <div class="row" style="gap:8px;margin-top:10px"><a class="btn primary" href="#/rebuild/foto/${encodeURIComponent(cpDue[0].key)}">Scatta le foto</a><button class="btn" data-later="${esc(cpDue[0].key)}">Lo faccio più tardi</button></div></div>` : ''}
    <div class="h2">Avanzamento</div><div class="card">${bars}<div class="muted small" style="margin-top:6px">${cy.doneKeys.length} sedute fatte su ${ST.total} pubblicate</div></div>
    <div class="h2">Test</div><div class="card rb-tests">${['press', 'pull', 'push'].map((k) => { const t = lastT(k); return `<a href="#/rebuild/test/${k}"><b>${{ press: 'Press', pull: 'Trazioni', push: 'Push-up' }[k]}</b><span>${t ? esc(testLine(t)) : 'da fare'}</span></a>`; }).join('')}
      <div class="muted small">I test non sono obbligatori per allenarti. Fotocamera e AI sono sempre facoltative.</div></div>
    <div class="h2">Giorni preferiti</div><div class="card"><div class="qchips">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button class="qchip ${cy.days?.includes(d) ? 'on' : ''}" data-day="${d}">${WD[d]}</button>`).join('')}</div>
      ${cy.plan.length ? `<div class="muted small" style="margin-top:8px">${cy.plan.slice(0, 3).map((p) => `${dIt(p.date)}: ${p.wk}`).join(' · ')}</div>` : '<div class="muted small" style="margin-top:6px">Scegli 3 giorni: se ne salti uno, le sedute scorrono in avanti senza saltarne nessuna.</div>'}</div>
    <div class="h2">Giornate extra (facoltative)</div>${extrasCard()}
    <div class="rb-links"><a class="sbtn" href="#/rebuild/storico">📈 Storico e confronti</a><a class="sbtn" href="#/rebuild/foto">📷 Foto</a><a class="sbtn" href="#/rebuild/setup">🏋️ Attrezzatura</a>
      <a class="sbtn" href="#/rebuild/indietro">↩ Torna a una seduta precedente</a><button class="sbtn" id="rbpause">⏸ Metti in pausa</button>${vidBtn(ST.intro, 'Spiegazione di REBUILD', 'data-v="intro"')}</div>
    <div class="h2">Come è fatto</div>${structure()}`);
  bindVideos();
  document.querySelectorAll('[data-later]').forEach((b) => (b.onclick = async () => { ST = await H.api('/api/me/rebuild/cycle', 'PUT', { later: b.dataset.later }); homeView(); }));
  document.querySelectorAll('[data-day]').forEach((b) => (b.onclick = async () => {
    let d = cy.days || []; const x = +b.dataset.day;
    d = d.includes(x) ? d.filter((y) => y !== x) : [...d, x];
    if (d.length > 3) return H.toast('Al massimo 3 giorni: togline uno prima', true);
    ST = await H.api('/api/me/rebuild/cycle', 'PUT', { days: d }); homeView();
  }));
  document.getElementById('rbpause').onclick = async () => { if (!confirm('Mettere in pausa REBUILD? Il punto dove sei e tutti i dati restano: quando torni scegli se continuare.')) return; ST = await H.api('/api/me/rebuild/cycle/pause', 'POST'); H.toast('REBUILD in pausa'); homeView(); };
  bindExtras();
}
const testLine = (t) => {
  if (t.kind === 'press') return `${t.mode === 'double' ? '2' : '1'} × ${t.kg} kg · ${t.mode === 'double' ? t.reps : `${t.repsR} dx / ${t.repsL} sx`} rip${t.stoppedByChoice ? ' (fermato per scelta)' : ''}`;
  if (t.na) return 'Non applicabile — sbarra non disponibile';
  return (t.attempts || []).map((a) => t.kind === 'pull' ? `${a.reps} ${{ free: 'libere', band: `con elastico${a.band ? ' ' + a.band : ''}`, weighted: `zavorrate +${a.extraKg} kg` }[a.mode]}` : `${a.reps} ${{ standard: 'push-up', knee: 'sulle ginocchia', incline: `in appoggio rialzato${a.height ? ' ' + a.height : ''}` }[a.variant]}`).join('; ');
};

// ---- ritorno dopo una pausa: continua / torna indietro / nuovo ciclo ------------------------------------------
function returnView() {
  const cy = ST.cycle, n = cy.next;
  H.page('train', `${back('#/train', 'Allenamenti')}${banner()}<div class="h1">Bentornato in <em>REBUILD</em></div>
    <div class="card"><div class="muted small">Eri arrivato a</div><b>${n ? `${esc(n.title)} · ${where(n)}` : 'Fine dei contenuti pubblicati'}</b>
      <div class="muted small" style="margin-top:4px">Ciclo ${cy.n} · ${cy.doneKeys.length} sedute fatte. Niente è stato cancellato e i carichi non cambiano da soli.</div></div>
    <button class="card rb-opt" data-a="resume"><b>▶ Continua</b><span class="muted small">Riprendi dalla prossima seduta prevista.</span></button>
    <a class="card rb-opt" href="#/rebuild/indietro"><b>↩ Torna indietro</b><span class="muted small">Scegli una settimana o una seduta precedente: quelle già fatte restano nello storico.</span></a>
    <a class="card rb-opt" href="#/rebuild/setup/nuovo"><b>⟳ Inizia un nuovo ciclo</b><span class="muted small">Riparti da Fase 1 · Settimana 1 · Seduta 1. Il ciclo ${cy.n} resta consultabile.</span></a>`);
  document.querySelector('[data-a="resume"]').onclick = async () => { ST = await H.api('/api/me/rebuild/cycle/resume', 'POST'); H.toast('Si riparte 💪'); homeView(); };
}
async function backView() {
  const cy = ST.cycle; if (!cy) return (location.hash = '#/rebuild');
  const seq = []; // le sedute pubblicate, in ordine, fino alla prossima
  for (const p of ST.phases.filter((x) => x.status === 'published')) for (const b of p.blocks) for (let w = 1; w <= b.weeks && b.sessions; w++) for (let s = 1; s <= 3; s++) seq.push({ key: `${b.id}:${w}:${s}`, p, b, w, s });
  const stop = cy.nextKey ? seq.findIndex((x) => x.key === cy.nextKey) : seq.length, done = new Set(cy.doneKeys);
  const list = seq.slice(0, stop);
  let wk = 0;
  H.page('train', `${back()}<div class="h1">Torna <em>indietro</em></div>
    <div class="muted small" style="margin-bottom:10px">Scegli da dove ripartire. Le sedute già fatte restano salvate; quelle che rifai diventano nuove esecuzioni.</div>
    ${list.length ? list.map((x) => { const head = x.w !== wk || x.s === 1 ? `<div class="lbl2">${esc(x.p.title)} · ${esc(x.b.title)} · Settimana ${x.w}</div>` : ''; wk = x.w; return `${head}<button class="wo rb-back" data-k="${x.key}"><div class="num">${done.has(x.key) ? '✓' : x.s}</div><div style="flex:1;text-align:left"><div class="t">Seduta ${x.s}</div></div><span class="sbtn">Riparti da qui</span></button>`; }).join('') : '<div class="empty">Sei ancora alla prima seduta.</div>'}`);
  document.querySelectorAll('[data-k]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Ripartire da questa seduta? Le sedute successive già fatte restano nello storico.')) return;
    ST = await H.api('/api/me/rebuild/cycle/back', 'POST', { key: b.dataset.k }); H.toast('Fatto: riparti da qui'); location.hash = '#/rebuild';
  }));
}

// ---- attrezzatura (inizio ciclo, nuovo ciclo o modifica) ------------------------------------------------------
function setupView(fresh) {
  const cy = ST.cycle, eq = cy?.eq || ST.cycles.at(-1)?.eq || { kb: 1, mode: 'single', weights: [{ kg: 16, qty: 1 }], bands: [] }, isNew = !cy || fresh;
  const w = eq.weights?.length ? eq.weights : [{ kg: '', qty: 1 }];
  const ck = (k, l, extra = '') => `<label class="rb-ck"><input type="checkbox" name="${k}" ${eq[k] ? 'checked' : ''}> <span>${l}${extra}</span></label>`;
  H.page('train', `${back()}<div class="h1">${isNew ? 'La tua <em>attrezzatura</em>' : 'Attrezzatura'}</div>
    ${isNew && cy ? `<div class="card rb-prev">Stai iniziando il <b>ciclo ${cy.n + 1}</b>: il ciclo ${cy.n} si chiude e resta consultabile con test, foto e risultati.</div>` : ''}
    <form id="eqf">
      <div class="card"><b>Kettlebell</b>
        <div class="qchips" style="margin:8px 0"><button type="button" class="qchip ${eq.kb !== 2 ? 'on' : ''}" data-kb="1">Una</button><button type="button" class="qchip ${eq.kb === 2 ? 'on' : ''}" data-kb="2">Due</button></div>
        <div class="muted small">Pesi che hai e quante ne hai per ciascun peso:</div>
        <div id="wts">${w.map((x) => wRow(x)).join('')}</div><button type="button" class="sbtn" id="addw">+ Un altro peso</button>
        <div class="f" style="margin-top:10px"><label class="small">Kettlebell più pesante per swing o altri esercizi (facoltativa)</label><input name="heavyKg" type="number" min="0" max="100" step="0.5" inputmode="decimal" value="${esc(eq.heavyKg || '')}" placeholder="kg"></div></div>
      <div class="card"><b>Versione del programma</b><div class="muted small">La versione doppia usa due kettlebell dello stesso peso.</div>
        <div class="qchips" style="margin-top:8px"><button type="button" class="qchip ${eq.mode !== 'double' ? 'on' : ''}" data-mode="single">Con 1 kettlebell</button><button type="button" class="qchip ${eq.mode === 'double' ? 'on' : ''}" data-mode="double">Con 2 kettlebell</button></div>
        <div class="muted small" id="modeerr" style="color:var(--accent)"></div></div>
      <div class="card"><b>Il resto</b>
        ${ck('bar', 'Sbarra per trazioni')}${ck('parallels', 'Parallele')}
        ${ck('chairs', 'Due sedie o supporti adatti per i dips', '<span class="muted small" style="display:block">Robusti, senza ruote, non pieghevoli, bloccati perché non scivolino né si ribaltino.</span>')}
        ${ck('lowbar', 'Sbarra bassa (per australian pull-up)')}${ck('rings', 'Anelli o TRX')}${ck('deepSupports', 'Supporti stabili per deep push-up')}
        <div class="f" style="margin-top:8px"><label class="small">Elastici (scrivi come li riconosci, es. "rosso", "verde"), separati da virgola</label><input name="bands" value="${esc((eq.bands || []).join(', '))}" placeholder="nessuno"></div></div>
      ${isNew ? `<div class="card"><b>3 giorni preferiti</b><div class="muted small">Puoi cambiarli quando vuoi. Se salti un giorno non perdi sedute.</div>
        <div class="qchips" style="margin-top:8px">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button type="button" class="qchip ${[1, 3, 5].includes(d) ? 'on' : ''}" data-d="${d}">${WD[d]}</button>`).join('')}</div></div>` : ''}
      <button class="btn primary block">${isNew ? 'Inizia dalla seduta 1' : 'Salva'}</button></form>`);
  const f = document.getElementById('eqf'); let kb = eq.kb === 2 ? 2 : 1, mode = eq.mode === 'double' ? 'double' : 'single';
  const days = new Set([1, 3, 5]);
  f.querySelectorAll('[data-kb]').forEach((b) => (b.onclick = () => { kb = +b.dataset.kb; f.querySelectorAll('[data-kb]').forEach((x) => x.classList.toggle('on', x === b)); }));
  f.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => { mode = b.dataset.mode; f.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('on', x === b)); }));
  f.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => { const d = +b.dataset.d; if (days.has(d)) days.delete(d); else if (days.size < 3) days.add(d); else return H.toast('Al massimo 3 giorni', true); b.classList.toggle('on', days.has(d)); }));
  document.getElementById('addw').onclick = () => document.getElementById('wts').insertAdjacentHTML('beforeend', wRow({ kg: '', qty: 1 }));
  f.addEventListener('click', (e) => { if (e.target.closest('[data-delw]')) e.target.closest('.rb-w').remove(); });
  f.onsubmit = async (e) => {
    e.preventDefault();
    const weights = [...f.querySelectorAll('.rb-w')].map((r) => ({ kg: Number(r.querySelector('[data-kg]').value), qty: Number(r.querySelector('[data-q]').value) || 1 })).filter((x) => x.kg > 0);
    if (!weights.length) return H.toast('Scrivi almeno il peso di una kettlebell', true);
    if (mode === 'double' && !weights.some((x) => x.qty >= 2)) { document.getElementById('modeerr').textContent = 'Per la versione con 2 kettlebell servono due kettlebell dello stesso peso.'; return; }
    const out = { kb: mode === 'double' ? 2 : kb, mode, weights, heavyKg: f.heavyKg.value, bands: f.bands.value.split(',').map((x) => x.trim()).filter(Boolean) };
    for (const k of ['bar', 'parallels', 'chairs', 'lowbar', 'rings', 'deepSupports']) out[k] = f[k].checked;
    const btn = f.querySelector('button.primary'); btn.disabled = true;
    try {
      if (isNew) { if (cy && !confirm(`Iniziare il ciclo ${cy.n + 1}? Ripartirai da Fase 1 · Settimana 1 · Seduta 1.`)) { btn.disabled = false; return; }
        ST = await H.api('/api/me/rebuild/cycle', 'POST', { eq: out, days: [...days], restart: !!cy }); H.me().activeProgramId = 'rebuild'; H.toast('Si parte! Prima, se vuoi, fai i test e le foto'); }
      else { if (cy.eq.mode !== mode) H.toast('Versione cambiata: lo storico resta. Rifai il test press con la nuova versione.'); ST = await H.api('/api/me/rebuild/cycle', 'PUT', { eq: out }); H.toast('Attrezzatura salvata'); }
      location.hash = '#/rebuild';
    } catch (err) { H.toast(err.message, true); btn.disabled = false; }
  };
}
const wRow = (x) => `<div class="rb-w"><input data-kg type="number" min="1" max="100" step="0.5" inputmode="decimal" placeholder="kg" value="${esc(x.kg)}"><span>kg ×</span><input data-q type="number" min="1" max="10" inputmode="numeric" value="${esc(x.qty || 1)}"><button type="button" class="sbtn" data-delw>✕</button></div>`;

// ---- extra facoltativi: conditioning / mobilità dalle playlist vere, corsa leggera ---------------------------------
function extrasCard() {
  const E = ST.extras, link = (x) => (!x?.type || !x.ref ? '' : x.type === 'tutorials' ? `#/tutorials/${encodeURIComponent(x.ref)}` : `#/p/${encodeURIComponent(x.ref)}`);
  const recent = ST.extrasLog.slice(-3).reverse();
  const opt = (k, t, d, href) => `<div class="rb-ex"><div style="flex:1"><b>${t}</b><div class="muted small">${d}</div></div>${href ? `<a class="sbtn" href="${href}">Apri</a>` : k !== 'run' ? '<span class="muted small">in arrivo</span>' : ''}<button class="sbtn" data-x="${k}">✓ Fatto</button></div>`;
  return `<div class="card">${opt('conditioning', 'Conditioning, cardio e addome', 'Un workout dalle playlist dell\'app.', link(E.conditioning))}
    ${opt('mobility', 'Mobilità', 'Va bene anche negli altri giorni.', link(E.mobility))}
    ${opt('run', 'Corsa leggera', '20–30 minuti a ritmo di conversazione.', '')}
    <div class="muted small" style="margin-top:6px">Una sola opzione per giornata extra basta. Non servono per andare avanti. Passi: obiettivo indicativo 8–10 mila al giorno, adattalo al tuo punto di partenza (lo imposti in Oggi).</div>
    ${recent.length ? `<div class="muted small" style="margin-top:6px">Ultimi: ${recent.map((x) => `${dIt(x.date)} ${{ conditioning: 'conditioning', mobility: 'mobilità', run: 'corsa' }[x.kind]}${x.minutes ? ` ${x.minutes}'` : ''}`).join(' · ')}</div>` : ''}</div>`;
}
function bindExtras() {
  document.querySelectorAll('[data-x]').forEach((b) => (b.onclick = async () => {
    const min = prompt('Quanti minuti? (facoltativo)', b.dataset.x === 'run' ? '25' : '');
    if (min === null) return;
    b.disabled = true;
    try { ST = await H.api('/api/me/rebuild/extras', 'POST', { id: uid(), kind: b.dataset.x, minutes: min }); H.toast('Extra segnato 💪'); homeView(); } catch (err) { H.toast(err.message, true); b.disabled = false; }
  }));
}

// ---- anteprima della seduta: si legge, si guardano spiegazioni e demo, si controlla l'attrezzatura. Niente parte da solo --------
function itemHtml(it, opts = {}) {
  const sel = it.variants?.filter((v) => v.ok).length > 1 && opts.choose ? `<select class="rb-var" data-ex="${it.ex}">${it.variants.filter((v) => v.ok).map((v) => `<option value="${v.k}" ${v.k === it.variant ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>` : '';
  const last = it.load ? ST.lastLoads[`${it.ex}.${it.variant || ''}.${ST.cycle?.eq.mode}`] : null;
  return `<div class="rb-it"><div class="rb-itn"><b>${esc(it.name)}</b>${repsTxt(it) ? ` <span class="rb-reps">${esc(repsTxt(it))}</span>` : ''}</div>
    ${sel}${it.how ? `<div class="muted small">${esc(it.how)}</div>` : ''}
    ${it.load ? `<div class="small rb-load">🏋️ ${it.load === 2 ? 'Due kettlebell' : 'Una kettlebell'}${last ? ` · ultima volta ${kgTxt(last.kg, last.n)}` : ''}${['swing2h', 'swing1', 'snatch', 'curl', 'windmill'].includes(it.ex) ? ' · carico solo per questo esercizio' : ''}</div>` : ''}
    ${it.demo ? `<button class="sbtn" data-demo="${esc(it.demoKey)}">▶ Guarda la demo</button>` : '<span class="muted small">Demo video in arrivo: segui le istruzioni scritte.</span>'}${it.tut ? ` <button class="sbtn" data-tut="${esc(it.demoKey)}">🎓 Tutorial</button>` : ''}</div>`;
}
const repsTxt = (it) => {
  if (it.secs) return `${it.secs}"${it.sides ? ' per lato' : ''}`;
  if (it.reps === 'max') return 'più ripetizioni corrette che puoi';
  if (it.reps == null) return '';
  return `${it.reps}${it.alt ? ` (o ${it.alt} se il carico è leggero)` : ''}${it.perLeg ? ' per gamba' : it.perSide ? ' per lato' : ''}`;
};
function secHtml(s, run) {
  const sum = ({ intervals: `${s.items.length} esercizi · ${s.work}" lavoro + ${s.rest}" cambio · un giro (${Math.floor(s.secs / 60)}'${s.secs % 60 ? (s.secs % 60) + '"' : ''})`, manual: `${s.sets} set, li confermi tu con "Fatto"`,
    pairs: `${s.minutes}' · alterna i due esercizi, ${s.reps} ripetizioni`, sets: `${s.minutes}'`, ladder: s.after ? `${s.minutes}' · gradini 1 → ${s.top}, poi ${s.after.reps} swing e si ricomincia` : '',
    complex: `${s.minutes}' · ${s.mode === 'double' ? '2 clean · 1 press · 3 front squat' : 'complesso alternato in due metà'}`, superset: `${s.minutes}' in superserie`, amrap: `${s.minutes}' AMRAP · ${s.variantName?.toLowerCase()} · ${s.items.length} esercizi`, carry: `${s.sets} serie da ${s.secs}"${s.mode === 'single' || s.items[0]?.perSide ? ' per lato' : ''}`, extended: `${s.sets} serie estese`, max: `${s.sets} serie al massimo tecnico`, sides: `${s.sets} serie da ${s.reps} per lato`, holds: 'circa 5 minuti', live: 'video da seguire in tempo reale, circa 6 minuti' })[s.kind] || '';
  const items = s.kind === 'ladder' ? [...s.items, s.after] : s.items;
  return `<details class="card rb-sec" ${run ? '' : ''}><summary><b>${esc(s.title)}</b><span class="muted small">${esc(sum)}</span></summary>
    ${typeof s.rest === 'string' ? `<div class="muted small">${esc(s.rest)}</div>` : ''}
    ${s.kind === 'ladder' ? `<div class="small" style="margin:6px 0">Gradino N = N ${s.items.map((x) => esc(x.name.toLowerCase())).join(', ')}${s.mode === 'single' ? ' (clean, press e row per lato, squat una volta)' : ''}. Una ladder completa = ${s.perLadder} ripetizioni per esercizio.</div>` : ''}
    ${s.kind === 'amrap' ? amrapInfo(s) : ''}
    ${s.halves ? `<div class="small" style="margin:6px 0"><b>Prima metà:</b> ${esc(s.halves[0])}<br><b>Seconda metà:</b> ${esc(s.halves[1])}<br>Le due metà = 1 giro completo (4 clean, 4 press, 4 squat).</div>` : ''}
    ${vidBtn(s.video, s.kind === 'live' ? (s.id === 'cool' ? 'Guarda il defaticamento guidato' : 'Guarda il riscaldamento guidato') : 'Guarda la spiegazione', `data-sv="${s.id}"`)}
    ${items.map((it) => itemHtml(it, { choose: !run })).join('')}</details>`;
}
// complex della fase 2: sequenza, versione singola in due metà, regressione, prova tecnica
function amrapInfo(s, opt) {
  const o = opt || s.options.at(-1);
  return `<div class="small rb-seq"><b>${esc(o.name)}</b>: ${o.items.map((i) => `${i.reps} ${esc(i.name.toLowerCase())}${i.perLeg ? ' per gamba' : ''}`).join(' → ')}</div>
    ${s.single ? `<div class="small rb-seq">Con una kettlebell: tutta la sequenza su un lato, recupero, poi la stessa sull'altro lato. Le due metà = 1 giro completo. Inizia dal lato meno forte, stesse ripetizioni sui due lati.${o.items.some((i) => i.perLeg) ? ' Gli affondi (5 per gamba) si fanno in ogni metà: in un giro completo sono 10 per gamba.' : ''}</div>` : ''}
    ${!opt && s.options.length > 1 ? `<div class="muted small">Se questa variante non ti viene ancora bene, nella seduta puoi scegliere ${s.options.slice(0, -1).map((x) => esc(x.name.toLowerCase())).join(' o ')}: si registra quella che fai davvero.</div>` : ''}
    ${!opt && s.tech?.length ? `<div class="muted small">Esercizi nuovi in questa variante: ${esc(s.tech.join(', '))}. Prima di avviare il timer fai qualche ripetizione leggera di prova (non conta).</div>` : ''}`;
}
// complex della fase 2: la variante si sceglie prima di premere play (le precedenti come regressione)
const amSel = (s) => { const m = s.sections.find((x) => x.kind === 'amrap'); if (!m || m.options.length < 2) return '';
  return `<div class="card f"><label class="small">Variante del complex che fai oggi</label><select id="rbamvar">${m.options.map((o) => `<option value="${o.k}" ${o.k === m.variant ? 'selected' : ''}>${esc(o.name)}${o.k === m.variant ? ' (prevista)' : ' (regressione)'}</option>`).join('')}</select></div>`; };
async function previewView(key) {
  const cy = ST.cycle;
  const s = cy?.next?.key === key ? cy.next : await H.api('/api/me/rebuild/session/' + encodeURIComponent(key));
  const isNext = cy && cy.nextKey === key, inProg = cy?.inProgress;
  const eq = cy?.eq;
  H.page('train', `${back()}${banner()}<div class="lab rb-lab">${where(s)}</div><div class="h1">${esc(s.title.split(' · ')[1] || s.title)}</div>
    <div class="muted small" style="margin:-6px 0 10px">${esc(s.title.split(' · ')[0])}${s.sub ? ` · ${esc(s.sub)}` : ''} · circa ${s.estMin} minuti in tutto</div>
    <div class="row" style="gap:6px;flex-wrap:wrap">${vidBtn(s.wkVideo, `Guarda la spiegazione del Workout ${s.wk}`, 'data-wv')}</div>
    ${eq ? `<div class="card small rb-eq">🏋️ ${eq.mode === 'double' ? 'Versione con 2 kettlebell' : 'Versione con 1 kettlebell'} · ${eq.weights.map((w) => `${w.qty} × ${w.kg} kg`).join(', ')}${eq.bar ? ' · sbarra' : ''}${eq.parallels ? ' · parallele' : ''} <a href="#/rebuild/setup">cambia</a></div>` : ''}
    ${s.sections.map((x) => secHtml(x)).join('')}
    ${isNext ? `${amSel(s)}<button class="btn primary block" id="rbplay">▶ Inizia allenamento</button><div class="muted small" style="text-align:center;margin-top:6px">Parte il player con le demo, dal riscaldamento al defaticamento. Dopo i video guidati vai avanti con "Fatto". Recuperi: 90" prima del complementare, 60" prima del finisher.</div>
      ${inProg ? '<button class="sbtn" id="rbgo" style="margin-top:10px">Riprendi la seduta lasciata a metà (versione a sezioni)</button>' : ''}`
      : `<div class="card muted small">Questa è un'anteprima: la prossima seduta da fare è un'altra.</div>`}`);
  const allItems = s.sections.flatMap((x) => (x.after ? [...x.items, x.after] : x.items));
  document.querySelectorAll('[data-demo]').forEach((b) => (b.onclick = () => playVideo(allItems.find((i) => i.demoKey === b.dataset.demo)?.demo)));
  document.querySelectorAll('[data-tut]').forEach((b) => (b.onclick = () => { const it = allItems.find((i) => i.demoKey === b.dataset.tut); playVideo({ ...it?.tut, title: `Tutorial · ${it?.name}` }); }));
  document.querySelectorAll('[data-sv]').forEach((b) => (b.onclick = () => playVideo(s.sections.find((x) => x.id === b.dataset.sv)?.video)));
  const wv = document.querySelector('[data-wv]'); if (wv) wv.onclick = () => playVideo(s.wkVideo);
  const pv = document.querySelector('[data-pv]'); if (pv) pv.onclick = () => playVideo(s.phaseVideo);
  const bv = document.querySelector('[data-bv]'); if (bv) bv.onclick = () => playVideo(s.blockVideo);
  document.querySelectorAll('.rb-var').forEach((el) => (el.onchange = async () => { ST = await H.api('/api/me/rebuild/cycle', 'PUT', { prefs: { [el.dataset.ex]: el.value } }); H.toast('Variante salvata per questo ciclo'); previewView(key); }));
  const pl = document.getElementById('rbplay'); if (pl) pl.onclick = () => playSession(s, document.getElementById('rbamvar')?.value || '');
  const go = document.getElementById('rbgo');
  if (go) go.onclick = async () => {
    go.disabled = true;
    try { const r = inProg ? { id: inProg.id } : await H.api('/api/me/rebuild/runs', 'POST', { id: uid(), key }); location.hash = `#/rebuild/run/${r.id}`; }
    catch (err) { H.toast(err.message, true); go.disabled = false; }
  };
}

// ---- allenamento ---------------------------------------------------------------------------------------------
let RUN = null, tick = 0, saveT = 0, rev = 0, saving = false, dirty = false;
const PKEY = (id) => `rbpending:${id}`;
function persistLocal() { try { localStorage.setItem(PKEY(RUN.id), JSON.stringify({ state: RUN.state, pauses: RUN.pauses, rev })); } catch {} }
async function flush() {
  if (!RUN || RUN.status !== 'in_progress' || saving || !dirty) return;
  saving = true; dirty = false;
  const body = { state: RUN.state, pauses: RUN.pauses, rev, summary: summary(RUN) };
  try { await H.api(`/api/me/rebuild/runs/${RUN.id}`, 'PUT', body); try { localStorage.removeItem(PKEY(RUN.id)); } catch {} setSync(''); }
  catch (err) { dirty = true; setSync('Non salvato: riprovo appena torna la rete'); clearTimeout(saveT); saveT = setTimeout(flush, 5000); }
  finally { saving = false; if (dirty) { clearTimeout(saveT); saveT = setTimeout(flush, 800); } }
}
function changed() { rev++; dirty = true; persistLocal(); clearTimeout(saveT); saveT = setTimeout(flush, 700); }
const setSync = (t) => { const el = document.getElementById('rbsync'); if (el) el.textContent = t; };
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

// timer a orologio: funziona anche se il telefono va in background (si calcola dall'ora di partenza)
const T = {
  el: (t) => (t?.startAt ? ((t.pauseAt || Date.now()) - t.startAt - (t.paused || 0)) / 1000 : 0),
  running: (t) => !!t?.startAt && !t.pauseAt && !t.ended,
};
function pauseSec(sec, reason) { const t = RUN.state.sec[sec]; if (!T.running(t)) return false; t.pauseAt = Date.now(); RUN.pauses.push({ sec, reason, from: new Date().toISOString(), to: '' }); changed(); return true; }
function resumeSec(sec) { const t = RUN.state.sec[sec]; if (!t?.pauseAt) return; t.paused = (t.paused || 0) + (Date.now() - t.pauseAt); t.pauseAt = 0; const p = RUN.pauses.findLast?.((x) => x.sec === sec && !x.to) || [...RUN.pauses].reverse().find((x) => x.sec === sec && !x.to); if (p) p.to = new Date().toISOString(); changed(); }
const mmss = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

async function runView(id) {
  clearInterval(tick);
  RUN = await H.api(`/api/me/rebuild/runs/${id}`);
  rev = RUN.rev || 0;
  try { const p = JSON.parse(localStorage.getItem(PKEY(id)) || 'null'); if (p && p.rev > rev && RUN.status === 'in_progress') { RUN.state = p.state; RUN.pauses = p.pauses; rev = p.rev; dirty = true; flush(); } } catch {}
  RUN.state ||= {}; RUN.state.sec ||= {}; RUN.state.log ||= []; RUN.pauses ||= [];
  if (RUN.status !== 'in_progress') return doneView();
  RUN.state.cur ||= 'warm1';
  drawRun();
  tick = setInterval(onTick, 250);
}
const S = () => RUN.presc.sections.find((x) => x.id === RUN.state.cur) || { id: 'sum' };
function drawRun() {
  const secs = [...RUN.presc.sections.map((x) => x.id), 'sum'], cur = RUN.state.cur;
  const st = (id) => RUN.state.sec[id]?.done ? 'done' : id === cur ? 'on' : '';
  H.page('train', `<div class="rb-run">
    <div class="rb-top"><a class="sbtn" href="#/rebuild" id="rbexit">✕ Esci</a><div class="rb-tt"><b>${esc(RUN.presc.title)}</b><span class="muted small">${esc(RUN.presc.phaseTitle)} · ${esc(RUN.presc.blockTitle)} · Settimana ${RUN.presc.week}${RUN.presc.variantName ? ` · ${esc(RUN.presc.variantName.toLowerCase())}` : ''}</span></div><span class="muted small" id="rbsync"></span></div>
    <div class="rb-steps">${secs.map((id) => `<button class="rb-st ${st(id)}" data-go="${id}">${SEC_LAB[id]}</button>`).join('')}</div>
    <div id="rbsec"></div></div>`);
  document.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => { RUN.state.cur = b.dataset.go; changed(); drawRun(); }));
  document.getElementById('rbexit').onclick = () => { flush(); clearInterval(tick); };
  drawSec();
}
function drawSec() {
  const s = S(), box = document.getElementById('rbsec'); if (!box) return;
  if (s.id === 'sum') return sumView(box);
  const t = (RUN.state.sec[s.id] ||= {});
  const head = `<div class="h2" style="margin-top:6px">${esc(s.title)}</div>${typeof s.rest === 'string' ? `<div class="muted small">${esc(s.rest)}</div>` : ''}
    <div class="row" style="gap:6px;flex-wrap:wrap;margin:8px 0">${vidBtn(s.video, 'Spiegazione', 'data-rsv')}${(s.after ? [...s.items, s.after] : s.options ? amOpt(s, t).items.filter((i, k, a) => a.findIndex((y) => y.ex === i.ex) === k) : s.items).filter((i) => i.demo).map((i) => `<button class="sbtn" data-rdemo="${esc(i.demoKey)}">▶ Demo: ${esc(i.name)}</button>`).join('')}</div>`;
  box.innerHTML = head + ({ intervals: secIntervals, manual: secManual, holds: secHolds, extended: secExtended, max: secMax, sides: secSides, carry: secCarry }[s.kind] || secTimed)(s, t);
  const items = s.after ? [...s.items, s.after] : s.options ? s.options.flatMap((o) => o.items) : s.items;
  box.querySelectorAll('[data-rdemo],[data-demo]').forEach((b) => (b.onclick = () => playVideo(items.find((i) => i.demoKey === (b.dataset.rdemo || b.dataset.demo))?.demo))); // la demo non ferma né fa partire niente
  const sv = box.querySelector('[data-rsv]');
  if (sv) sv.onclick = () => { // spiegazione lunga a timer acceso: pausa esplicita, si riprende col tasto
    if (T.running(t)) { if (!confirm('Metto in pausa il timer mentre guardi la spiegazione?')) return playVideo(s.video); pauseSec(s.id, 'video'); drawSec(); }
    playVideo(s.video);
  };
  bindSec(s, t, box);
}
const nextSecBtn = (s, label = 'Avanti') => { const ids = RUN.presc.sections.map((x) => x.id), i = ids.indexOf(s.id), nx = ids[i + 1] || 'sum'; return `<button class="btn primary block" data-next="${nx}">${label === 'Avanti' ? `Avanti: ${SEC_LAB[nx]}` : label}</button>`; };
const timerBox = (s, t, total) => `<div class="rb-timer ${T.running(t) ? 'on' : ''}"><b id="rbclock">${mmss(total ? total - T.el(t) : T.el(t))}</b>${t.pauseAt ? '<span class="pill">In pausa</span>' : ''}</div>
  ${t.startAt && !t.ended ? `<div class="row" style="gap:8px;justify-content:center">${t.pauseAt ? '<button class="sbtn acc" data-resume>▶ Riprendi</button>' : '<button class="sbtn" data-pause>⏸ Pausa</button>'}</div>` : ''}`;

// riscaldamento 1: 5 intervalli 30" + 10" di cambio, un giro (3'20")
function secIntervals(s, t) {
  const per = s.work + s.rest, el = T.el(t), i = Math.min(s.items.length - 1, Math.floor(el / per)), inWork = el % per < s.work, end = el >= s.items.length * per;
  if (end && !t.over) { t.over = true; changed(); }
  const cur = s.items[i], nx = s.items[i + 1];
  return `${!t.startAt ? `<div class="muted small">${s.items.map((x, k) => `${k + 1}. ${esc(x.name)}`).join('<br>')}</div><div class="muted small" style="margin-top:6px">Movimenti controllati: non serve arrivare a un numero di ripetizioni.</div><button class="btn primary block" data-start style="margin-top:12px">Avvia mobilità</button>`
    : `<div class="rb-int"><div class="muted small">${t.over ? 'Fatto' : inWork ? `Esercizio ${i + 1} di ${s.items.length}` : 'Cambio'}</div><div class="rb-big" id="rbname">${esc(t.over ? 'Mobilità finita' : inWork ? cur.name : `Prossimo: ${nx?.name || ''}`)}</div>
      ${timerBox(s, t, 0).replace(/<b id="rbclock">[^<]*<\/b>/, `<b id="rbclock">${t.over ? '0:00' : mmss(inWork ? s.work - (el % per) : per - (el % per))}</b>`)}
      ${!t.over && inWork && nx ? `<div class="muted small">Poi: ${esc(nx.name)}</div>` : ''}</div>
      ${t.over ? nextSecBtn(s, 'Vai ai 2 set') : `<button class="sbtn" data-skip style="margin-top:10px">Salta la mobilità</button>`}`}`;
}
// riscaldamento 2: esattamente 2 set manuali (10 swing + 10 push-up), confermati con "Fatto". Poi "Avvia principale"
function secManual(s, t) {
  t.sets ||= Array.from({ length: s.sets }, () => ({}));
  const sw = s.items[0], pu = s.items[1], wts = weightOpts(sw);
  return `${t.sets.map((x, k) => `<div class="card rb-set ${x.done ? 'done' : ''}"><b>Set ${k + 1}</b>
      <div class="rb-row"><span>${sw.reps} ${esc(sw.name.toLowerCase())}</span><select data-swkg="${k}">${wts.map((w) => `<option value="${w}" ${Number(x.kg || defKg(sw)) === w ? 'selected' : ''}>${w} kg</option>`).join('')}</select></div>
      <div class="rb-row"><span>${pu.reps} push-up</span><select data-puv="${k}">${pu.variants.filter((v) => v.ok).map((v) => `<option value="${v.k}" ${(x.variant || pu.variant) === v.k ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></div>
      ${x.done ? '<div class="small" style="color:#3ccf7a">✓ Fatto</div>' : `<button class="btn primary block" data-setok="${k}">Fatto</button>`}</div>`).join('')}
    <div class="muted small">${esc(pu.how)}</div>
    ${t.sets.every((x) => x.done) ? (RUN.presc.sections.find((x) => x.id === 'main')?.kind === 'amrap' ? '<button class="btn primary block" data-next="main">Vai al principale: scegli variante e peso</button>' : '<button class="btn primary block" data-next="main" data-startmain>Avvia principale</button>') : '<button class="sbtn" data-next="main" style="margin-top:8px">Salta e vai al principale</button>'}`;
}
// sezioni a tempo (principale e complementare): il timer parte SOLO dal tasto; a fine tempo non si chiude da solo
function secTimed(s, t) {
  const total = s.minutes * 60, el = T.el(t), over = t.startAt && el >= total;
  if (over && !t.timeUp) { t.timeUp = true; beep(660, 400); changed(); }
  const label = s.id === 'main' ? 'Avvia principale' : 'Avvia complementare';
  if (s.kind === 'amrap' && !t.startAt) return amrapSetup(s, t) + `<button class="btn primary block" data-start>${label} · ${s.minutes}'</button>`;
  return `${!t.startAt ? `${s.items.map((it) => itemHtml(it)).join('')}${s.after ? itemHtml(s.after) : ''}<button class="btn primary block" data-start>${label} · ${s.minutes}'</button>`
    : `${timerBox(s, t, total)}${over ? `<div class="card rb-prev" style="text-align:center">Tempo finito: segna l'ultimo lavoro fatto e conferma.</div>` : ''}
      ${logger(s, t)}
      <div class="rb-log">${logList(s)}</div>
      ${t.done ? nextSecBtn(s) : `<button class="btn ${over ? 'primary' : ''} block" data-endsec>Fine ${s.id === 'main' ? 'principale' : 'complementare'}</button>`}`}`;
}
// pesi: quelli dichiarati; precompilato con l'ultimo usato per QUEL esercizio (mai ereditato dal principale per swing/snatch/curl/windmill)
const weightOpts = (it) => { const eq = ST.cycles.find((c) => c.id === RUN?.cycleId)?.eq || ST.cycle?.eq || {}; const ws = [...new Set([...(eq.weights || []).filter((w) => it.load === 2 ? w.qty >= 2 : true).map((w) => w.kg), ...(eq.heavyKg && it.load === 1 ? [Number(eq.heavyKg)] : [])])].sort((a, b) => a - b); return ws; };
function defKg(it) {
  const k = `${it.ex}.${it.variant || ''}.${RUN.presc.mode}`, last = [...RUN.state.log].reverse().find((e) => e.ex === it.ex && e.variant === it.variant && e.kg)?.kg || ST.lastLoads[k]?.kg;
  if (last) return last;
  if (['cp', 'press', 'clean', 'fsquat', 'squat', 'rack'].includes(it.ex)) { const pt = ST.tests.filter((x) => x.kind === 'press' && x.mode === RUN.presc.mode).at(-1); if (pt) return pt.kg; } // carico suggerito dal test press
  return 0;
}
function logger(s, t) {
  t.kg ||= {};
  const kgSel = (it) => !it.load ? '' : `<select data-kg="${esc(it.ex)}"><option value="">peso?</option>${weightOpts(it).map((w) => `<option value="${w}" ${Number(t.kg[it.ex] ?? defKg(it)) === w ? 'selected' : ''}>${it.load === 2 ? '2 × ' : ''}${w} kg</option>`).join('')}</select>`;
  const assist = (it) => it.assist ? `<select data-as="${esc(it.ex)}">${(ST.cycle?.eq.bands || []).map((b) => `<option ${t.as?.[it.ex] === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>` : it.extra ? `<input data-xk="${esc(it.ex)}" type="number" min="0" step="0.5" placeholder="+kg" value="${esc(t.xk?.[it.ex] || '')}" style="width:70px">` : '';
  const step = (key, v) => `<span class="rb-stp"><button data-dec="${key}">−</button><b>${v}</b><button data-inc="${key}">+</button></span>`;
  t.rp ||= {};
  if (s.kind === 'pairs' || s.kind === 'sets' || s.kind === 'superset') {
    const rows = s.items.map((it, k) => { const def = it.reps; const v = t.rp[k] ?? (it.alt && t.alt?.[k] ? it.alt : def);
      return `<div class="rb-lg"><div class="rb-lgn"><b>${esc(it.name)}</b>${it.perSide ? ' <span class="muted small">per lato</span>' : ''}${it.alt ? `<label class="small rb-alt"><input type="checkbox" data-alt="${k}" ${t.alt?.[k] ? 'checked' : ''}> carico leggero: ${it.alt}</label>` : ''}</div>
        <div class="rb-lgc">${step(k, v)}${kgSel(it)}${assist(it)}${s.kind !== 'superset' ? `<button class="sbtn acc" data-add="${k}">+ Serie</button>` : ''}</div></div>`; }).join('');
    return `<div class="card">${rows}${s.kind === 'superset' ? '<button class="btn primary block" data-round>+ Giro fatto</button><button class="sbtn" data-partial style="margin-top:6px">Giro parziale…</button>' : ''}</div>`;
  }
  if (s.kind === 'ladder') {
    t.rung ||= 1; t.ladders ||= 0;
    const afterNow = t.rung > s.top;
    return `<div class="card rb-lad"><div class="muted small">Ladder completate: <b>${t.ladders}</b> · gradino massimo ${s.top}</div>
      <div class="rb-rungs">${s.rungs.map((n) => `<span class="${n < t.rung ? 'ok' : n === t.rung ? 'on' : ''}">${n}</span>`).join('')}<span class="${afterNow ? 'on' : ''}">${s.after.reps} swing</span></div>
      <div class="rb-lgc" style="margin:8px 0">${s.items.map((it) => kgSel(it)).find(Boolean) || ''}${kgSel(s.after)}</div>
      ${afterNow ? `<button class="btn primary block" data-swing>${s.after.reps} swing fatti · ladder completa</button>` : `<button class="btn primary block" data-rung>Gradino ${t.rung} fatto</button><div class="muted small" style="margin-top:4px">${t.rung} ${s.items.map((x) => esc(x.name.toLowerCase())).join(' · ')}${RUN.presc.mode === 'single' ? ' (per lato, squat una volta)' : ''}</div>`}
      <button class="sbtn" data-partial style="margin-top:6px">Gradino a metà…</button></div>`;
  }
  if (s.kind === 'amrap') return amrapLogger(s, t);
  if (s.kind === 'complex') {
    t.halves ||= 0;
    const single = RUN.presc.mode === 'single';
    return `<div class="card"><div class="muted small">Giri completi: <b>${Math.floor(t.halves / (single ? 2 : 1))}</b>${single && t.halves % 2 ? ' + metà giro' : ''}</div>
      <div class="rb-lgc" style="margin:8px 0">${kgSel(s.items[0])}</div>
      ${single ? `<div class="small" style="margin-bottom:6px">${esc(s.halves[t.halves % 2])}</div><button class="btn primary block" data-half>${t.halves % 2 ? 'Seconda metà fatta · giro completo' : 'Prima metà fatta'}</button>` : '<button class="btn primary block" data-cround>Giro fatto (2 · 1 · 3)</button>'}
      <button class="sbtn" data-partial style="margin-top:6px">Giro a metà…</button></div>`;
  }
  return '';
}
// ---- complex AMRAP (fase 2) ----
const amOpt = (s, t) => s.options.find((o) => o.k === t.var) || s.options.at(-1);
const amIt = (s, t) => ({ ex: 'amrap', variant: amOpt(s, t).seqId, load: s.load }); // il carico del complex: suggerito solo dall'ultima volta con la STESSA sequenza
function amrapPast(s, t) {
  const o = amOpt(s, t), L = ST.runs.filter((r) => r.id !== RUN.id && r.mode === RUN.presc.mode && r.summary?.main?.seqId === o.seqId && ['done', 'reduced'].includes(r.status)).slice(-3);
  return L.length ? `<div class="muted small">Con questa stessa variante: ${L.map((r) => `${dIt(r.startedAt)} ${giri(r.summary.main.rounds, r.summary.main.half)}${r.summary.main.kg?.length ? ` (${r.summary.main.kg.join('/')})` : ''}`).join(' · ')}</div>`
    : `<div class="muted small">Prima volta con questa variante: una sequenza più lunga può dare meno giri, non è un peggioramento.</div>`;
}
function amrapSetup(s, t) {
  t.var ||= s.variant;
  const o = amOpt(s, t), it = amIt(s, t);
  return `<div class="card">${s.options.length > 1 ? `<div class="f"><label class="small">Variante che fai oggi</label><select data-amvar>${s.options.map((x) => `<option value="${x.k}" ${x.k === t.var ? 'selected' : ''}>${esc(x.name)}${x.k === s.variant ? ' (prevista)' : ' (regressione)'}</option>`).join('')}</select></div>` : ''}
    ${amrapInfo(s, o)}${t.var === s.variant && s.tech?.length ? `<div class="muted small">Nuovi: ${esc(s.tech.join(', '))}. Fai qualche ripetizione leggera di prova prima di avviare.</div>` : ''}
    ${s.single ? `<div class="f"><label class="small">Lato da cui parti (il meno forte)</label><select data-amside><option value="sx" ${t.first !== 'dx' ? 'selected' : ''}>Sinistro</option><option value="dx" ${t.first === 'dx' ? 'selected' : ''}>Destro</option></select></div>` : ''}
    <div class="f"><label class="small">Peso del complex</label><select data-kg="amrap"><option value="">peso?</option>${weightOpts(it).map((w) => `<option value="${w}" ${Number(t.kg?.amrap ?? defKg(it)) === w ? 'selected' : ''}>${it.load === 2 ? '2 × ' : ''}${w} kg</option>`).join('')}</select></div>
    <div class="muted small">Scegli un carico con cui completi la sequenza con controllo. Il test del press è solo un riferimento.</div>${amrapPast(s, t)}</div>
    ${o.items.map((x) => itemHtml(x)).join('')}`;
}
function amrapLogger(s, t) {
  t.halves ||= 0; const o = amOpt(s, t), sideOf = (h) => (h % 2 === 0 ? t.first || 'sx' : (t.first || 'sx') === 'sx' ? 'dx' : 'sx'), SL = { sx: 'sinistro', dx: 'destro' };
  const full = s.single ? Math.floor(t.halves / 2) : t.halves;
  return `<div class="card"><div class="muted small"><b>${esc(o.name)}</b>${o.k !== s.variant ? ' (regressione)' : ''} · giri completi: <b>${full}</b>${s.single && t.halves % 2 ? ` + metà giro (lato ${SL[sideOf(0)]})` : ''}</div>
    <div class="small rb-seq">${o.items.map((i) => `${i.reps} ${esc(i.name.toLowerCase())}${i.perLeg ? ' per gamba' : ''}`).join(' → ')}</div>
    <div class="rb-lgc" style="margin:8px 0"><select data-kg="amrap"><option value="">peso?</option>${weightOpts(amIt(s, t)).map((w) => `<option value="${w}" ${Number(t.kg?.amrap ?? defKg(amIt(s, t))) === w ? 'selected' : ''}>${s.load === 2 ? '2 × ' : ''}${w} kg</option>`).join('')}</select></div>
    ${s.single ? `<button class="btn primary block" data-amhalf>Sequenza fatta sul lato ${SL[sideOf(t.halves)]}${t.halves % 2 ? ' · giro completo' : ''}</button>` : '<button class="btn primary block" data-amround>Giro fatto</button>'}
    ${t.pform ? `<div class="card rb-set" style="margin-top:8px"><b>Giro incompleto</b><div class="rb-row"><span class="small">Ultimo esercizio</span><select data-pex>${o.items.map((i, k) => `<option value="${k}">${k + 1}. ${esc(i.name)}</option>`).join('')}</select></div>
      <div class="rb-row"><span class="small">Ripetizioni fatte di quello</span><input type="number" min="0" max="20" inputmode="numeric" data-prep value="0"></div><button class="sbtn acc" data-psave>Segna</button> <button class="sbtn" data-pcancel>Annulla</button></div>`
      : '<button class="sbtn" data-ampart style="margin-top:6px">Giro incompleto…</button>'}</div>`;
}
function logList(s) {
  const L = RUN.state.log.filter((e) => e.sec === s.id);
  if (!L.length) return '<div class="muted small">Ancora niente segnato.</div>';
  const txt = (e) => e.kind === 'rung' ? `Gradino ${e.rung}` : e.kind === 'ladder' ? `${e.reps} swing · ladder ${e.n} completa` : e.kind === 'amhalf' ? `Metà giro · lato ${e.side === 'dx' ? 'destro' : 'sinistro'}${e.half === 2 ? ' · giro completo' : ''}` : e.kind === 'amround' ? `Giro ${e.n}` : e.kind === 'ampart' ? `Giro incompleto: ${esc(e.text)}` : e.kind === 'half' ? (e.half === 1 ? 'Prima metà' : 'Seconda metà · giro completo') : e.kind === 'round' ? `Giro ${e.n}` : e.kind === 'partial' ? `Parziale: ${esc(e.text)}` : `${esc(e.name)} · ${e.reps}${e.perSide ? ' per lato' : ''}`;
  return L.slice(-8).reverse().map((e) => `<div class="rb-le"><span>${txt(e)}${e.kg ? ` · ${kgTxt(e.kg, e.n2 || 1)}` : ''}${e.assist ? ` · elastico ${esc(e.assist)}` : ''}${e.extraKg ? ` · +${e.extraKg} kg` : ''}</span><button class="sbtn" data-undo="${e.id}">✕</button></div>`).join('') + `<div class="muted small">${L.length} voci segnate</div>`;
}
// finali: 2 serie estese / massimali / per lato. Si scrivono i numeri veri, niente valori presunti
function secExtended(s, t) {
  t.sets ||= Array.from({ length: s.sets }, () => ({}));
  return `${t.sets.map((x, k) => `<div class="card rb-set ${x.done ? 'done' : ''}"><b>Serie estesa ${k + 1}</b>${s.items.map((it, j) => `<div class="rb-row"><span>${esc(it.name)}</span>
      <input type="number" min="0" max="200" inputmode="numeric" placeholder="rip" data-xr="${k}:${j}" value="${esc(x.r?.[j] ?? '')}">${it.load ? `<select data-xkg="${k}:${j}"><option value="">peso?</option>${weightOpts(it).map((w) => `<option ${Number(x.kg?.[j] ?? defKg(it)) === w ? 'selected' : ''} value="${w}">${w} kg</option>`).join('')}</select>` : ''}</div>`).join('')}
      ${x.done ? '<div class="small" style="color:#3ccf7a">✓ Fatta</div>' : `<button class="btn primary block" data-xok="${k}">Serie fatta</button>`}</div>`).join('')}
    ${restTimer(90)}${t.sets.every((x) => x.done) ? endBtn(s, t) : `<button class="sbtn" data-endsec>Chiudi il finale (lavoro ridotto)</button>`}`;
}
function secMax(s, t) {
  t.sets ||= Array.from({ length: s.sets }, () => ({}));
  const it = s.items[0];
  return `<div class="muted small">${esc(it.name)}: più ripetizioni corrette che puoi, controllate.</div>${t.sets.map((x, k) => `<div class="card rb-set ${x.done ? 'done' : ''}"><div class="rb-row"><b>Serie ${k + 1}</b>
      <input type="number" min="0" max="300" inputmode="numeric" placeholder="rip" data-mr="${k}" value="${esc(x.r ?? '')}">${x.done ? '✓' : `<button class="sbtn acc" data-mok="${k}">Fatta</button>`}</div></div>`).join('')}${restTimer(90)}${t.sets.every((x) => x.done) ? endBtn(s, t) : '<button class="sbtn" data-endsec>Chiudi (lavoro ridotto)</button>'}`;
}
function secSides(s, t) {
  t.sets ||= Array.from({ length: s.sets }, () => ({}));
  const it = s.items[0];
  return `<div class="muted small">${esc(it.name)} · ${esc(s.reps)} per lato, controllato.</div>${t.sets.map((x, k) => `<div class="card rb-set ${x.done ? 'done' : ''}"><b>Serie ${k + 1}</b>
      <div class="rb-row">${it.load ? `<select data-skg="${k}"><option value="">peso?</option>${weightOpts(it).map((w) => `<option ${Number(x.kg ?? defKg(it)) === w ? 'selected' : ''} value="${w}">${w} kg</option>`).join('')}</select>` : '<span class="muted small">senza carico</span>'}
      <input type="number" min="0" max="50" inputmode="numeric" placeholder="destra" data-sr="${k}" value="${esc(x.r ?? '')}"><input type="number" min="0" max="50" inputmode="numeric" placeholder="sinistra" data-sl="${k}" value="${esc(x.l ?? '')}"></div>
      ${x.done ? '<div class="small" style="color:#3ccf7a">✓ Fatta</div>' : `<button class="btn primary block" data-sok="${k}">Serie fatta</button>`}</div>`).join('')}${t.sets.every((x) => x.done) ? endBtn(s, t) : '<button class="sbtn" data-endsec>Chiudi (lavoro ridotto)</button>'}`;
}
// carry: carico e durata reali; con 1 kettlebell per lato
function secCarry(s, t) {
  t.sets ||= Array.from({ length: s.sets }, () => ({}));
  const it = s.items[0], one = it.perSide, vs = it.variants.filter((v) => v.ok);
  return `<div class="muted small">${s.sets} serie da ${esc(s.secs)}"${one ? ' per lato' : ''}, carico moderato. ${esc(it.how)}</div>${t.sets.map((x, k) => `<div class="card rb-set ${x.done ? 'done' : ''}"><b>Serie ${k + 1}</b>
      <div class="rb-row"><select data-cv="${k}">${vs.map((v) => `<option value="${v.k}" ${(x.variant || it.variant) === v.k ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>
      <select data-ckg="${k}"><option value="">peso?</option>${weightOpts(it).map((w) => `<option ${Number(x.kg ?? defKg(it)) === w ? 'selected' : ''} value="${w}">${it.load === 2 ? '2 × ' : ''}${w} kg</option>`).join('')}</select></div>
      <div class="rb-row">${one ? `<input type="number" min="0" max="300" inputmode="numeric" placeholder="secondi dx" data-cr="${k}" value="${esc(x.r ?? '')}"><input type="number" min="0" max="300" inputmode="numeric" placeholder="secondi sx" data-cl="${k}" value="${esc(x.l ?? '')}">`
        : `<input type="number" min="0" max="300" inputmode="numeric" placeholder="secondi" data-cr="${k}" value="${esc(x.r ?? '')}">`}<button class="sbtn" data-rest="35">⏱ 35"</button></div>
      ${x.done ? '<div class="small" style="color:#3ccf7a">✓ Fatta</div>' : `<button class="btn primary block" data-cok="${k}">Serie fatta</button>`}</div>`).join('')}<span id="rbrest" class="rb-rest"></span>${t.sets.every((x) => x.done) ? endBtn(s, t) : '<button class="sbtn" data-endsec>Chiudi (lavoro ridotto)</button>'}`;
}
function secHolds(s, t) {
  t.ok ||= {};
  return `${s.items.map((it, k) => `<div class="card rb-set ${t.ok[k] ? 'done' : ''}"><div class="rb-row"><div style="flex:1"><b>${esc(it.name)}</b><div class="muted small">${esc(it.how)}</div></div>
      <button class="sbtn" data-hold="${it.secs}">⏱ ${it.secs}"</button><button class="sbtn ${t.ok[k] ? '' : 'acc'}" data-hok="${k}">${t.ok[k] ? '✓' : 'Fatto'}</button></div>
      ${it.demo ? `<button class="sbtn" data-rdemo="${esc(it.demoKey)}">▶ Demo</button>` : ''}</div>`).join('')}
    <div id="rbhold"></div>${endBtn(s, t)}`;
}
const endBtn = (s, t) => (t.done ? nextSecBtn(s) : `<button class="btn primary block" data-endsec>Fatto: ${SEC_LAB[s.id].toLowerCase()} finito</button>`);
const restTimer = (sec) => `<button class="sbtn" data-rest="${sec}" style="margin:6px 0">⏱ Recupero ${sec}"</button><span id="rbrest" class="rb-rest"></span>`;

function bindSec(s, t, box) {
  const q = (sel, fn) => box.querySelectorAll(sel).forEach((b) => (b.onclick = () => { fn(b); changed(); drawSec(); }));
  const kgOf = (it) => Number(t.kg?.[it.ex] ?? defKg(it)) || 0;
  q('[data-start]', () => { t.startAt = Date.now(); t.paused = 0; beep(); });
  q('[data-pause]', () => pauseSec(s.id, 'manual'));
  q('[data-resume]', () => resumeSec(s.id));
  q('[data-skip]', () => { t.skipped = true; t.done = true; RUN.state.cur = 'warm2'; drawRun(); });
  box.querySelectorAll('[data-next]').forEach((b) => (b.onclick = () => {
    t.done = true; if (s.kind === 'intervals') t.over = true; RUN.state.cur = b.dataset.next;
    const m = (RUN.state.sec.main ||= {}); if (b.hasAttribute('data-startmain') && !m.startAt) { m.startAt = Date.now(); m.paused = 0; beep(); } // il principale parte da questo tasto
    changed(); drawRun(); }));
  // 2 set del riscaldamento
  box.querySelectorAll('[data-swkg]').forEach((el) => (el.onchange = () => { t.sets[+el.dataset.swkg].kg = Number(el.value); changed(); }));
  box.querySelectorAll('[data-puv]').forEach((el) => (el.onchange = () => { t.sets[+el.dataset.puv].variant = el.value; changed(); }));
  q('[data-setok]', (b) => { const k = +b.dataset.setok, x = t.sets[k], sw = s.items[0], pu = s.items[1]; x.kg ||= defKg(sw) || weightOpts(sw)[0]; x.variant ||= pu.variant; x.done = true;
    RUN.state.log.push({ id: uid(), sec: s.id, kind: 'set', ex: sw.ex, name: sw.name, reps: sw.reps, kg: x.kg, n2: 1, set: k + 1, t: Date.now() }, { id: uid(), sec: s.id, kind: 'set', ex: pu.ex, variant: x.variant, name: pu.variants.find((v) => v.k === x.variant)?.name || pu.name, reps: pu.reps, set: k + 1, t: Date.now() }); });
  // registrazione veloce nelle sezioni a tempo
  box.querySelectorAll('[data-kg]').forEach((el) => (el.onchange = () => { (t.kg ||= {})[el.dataset.kg] = el.value ? Number(el.value) : ''; changed(); }));
  box.querySelectorAll('[data-as]').forEach((el) => (el.onchange = () => { (t.as ||= {})[el.dataset.as] = el.value; changed(); }));
  box.querySelectorAll('[data-xk]').forEach((el) => (el.oninput = () => { (t.xk ||= {})[el.dataset.xk] = Number(el.value) || ''; changed(); }));
  box.querySelectorAll('[data-alt]').forEach((el) => (el.onchange = () => { (t.alt ||= {})[+el.dataset.alt] = el.checked; delete t.rp[+el.dataset.alt]; changed(); drawSec(); }));
  q('[data-inc]', (b) => { const k = +b.dataset.inc, it = s.items[k]; t.rp[k] = (t.rp[k] ?? (t.alt?.[k] ? it.alt : it.reps)) + 1; });
  q('[data-dec]', (b) => { const k = +b.dataset.dec, it = s.items[k]; t.rp[k] = Math.max(0, (t.rp[k] ?? (t.alt?.[k] ? it.alt : it.reps)) - 1); });
  const entry = (it, reps, extra = {}) => ({ id: uid(), sec: s.id, kind: 'set', ex: it.ex, variant: it.variant, name: it.name, reps, perSide: it.perSide, row: it.row,
    kg: it.load ? kgOf(it) : 0, n2: it.load, assist: it.assist ? (t.as?.[it.ex] || ST.cycle?.eq.bands?.[0] || '') : '', extraKg: it.extra ? Number(t.xk?.[it.ex]) || 0 : 0, t: Date.now(), ...extra });
  box.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => {
    const k = +b.dataset.add, it = s.items[k]; if (it.load && !kgOf(it)) return H.toast('Scegli prima il peso che stai usando', true);
    RUN.state.log.push(entry(it, t.rp[k] ?? (t.alt?.[k] ? it.alt : it.reps), it.alt ? { light: !!t.alt?.[k] } : {})); changed(); drawSec();
  }));
  box.querySelectorAll('[data-round]').forEach((b) => (b.onclick = () => {
    if (s.items.some((it) => it.load && !kgOf(it))) return H.toast('Scegli prima il peso', true);
    t.rounds = (t.rounds || 0) + 1; s.items.forEach((it, k) => RUN.state.log.push(entry(it, t.rp[k] ?? it.reps, { round: t.rounds })));
    RUN.state.log.push({ id: uid(), sec: s.id, kind: 'round', n: t.rounds, t: Date.now() }); changed(); drawSec();
  }));
  box.querySelectorAll('[data-rung]').forEach((b) => (b.onclick = () => {
    const it0 = s.items[0]; if (!kgOf(it0)) return H.toast('Scegli prima il peso', true);
    RUN.state.log.push({ id: uid(), sec: s.id, kind: 'rung', rung: t.rung, ladder: t.ladders + 1, kg: kgOf(it0), n2: it0.load, t: Date.now() }); t.rung++; changed(); drawSec();
  }));
  box.querySelectorAll('[data-swing]').forEach((b) => (b.onclick = () => {
    const a = s.after; if (!kgOf(a)) return H.toast('Scegli il peso della kettlebell per gli swing', true);
    t.ladders++; t.rung = 1; RUN.state.log.push({ id: uid(), sec: s.id, kind: 'ladder', ex: a.ex, n: t.ladders, reps: a.reps, kg: kgOf(a), n2: 1, t: Date.now() }); changed(); drawSec();
  }));
  box.querySelectorAll('[data-half]').forEach((b) => (b.onclick = () => { const it = s.items[0]; if (!kgOf(it)) return H.toast('Scegli prima il peso', true); t.halves++; RUN.state.log.push({ id: uid(), sec: s.id, kind: 'half', half: t.halves % 2 ? 1 : 2, kg: kgOf(it), n2: 1, t: Date.now() }); changed(); drawSec(); }));
  box.querySelectorAll('[data-cround]').forEach((b) => (b.onclick = () => { const it = s.items[0]; if (!kgOf(it)) return H.toast('Scegli prima il peso', true); t.halves++; RUN.state.log.push({ id: uid(), sec: s.id, kind: 'round', n: t.halves, kg: kgOf(it), n2: 2, t: Date.now() }); changed(); drawSec(); }));
  box.querySelectorAll('[data-amvar]').forEach((el) => (el.onchange = () => { t.var = el.value; changed(); drawSec(); }));
  box.querySelectorAll('[data-amside]').forEach((el) => (el.onchange = () => { t.first = el.value; changed(); }));
  const amEntry = (extra) => { const o = amOpt(s, t); return { id: uid(), sec: s.id, ex: 'amrap', variant: o.seqId, var: o.k, planned: s.variant, kg: kgOf(amIt(s, t)), n2: s.load, t: Date.now(), ...extra }; };
  box.querySelectorAll('[data-amround]').forEach((b) => (b.onclick = () => { if (!kgOf(amIt(s, t))) return H.toast('Scegli prima il peso', true); t.halves++; RUN.state.log.push(amEntry({ kind: 'amround', n: t.halves })); changed(); drawSec(); }));
  box.querySelectorAll('[data-amhalf]').forEach((b) => (b.onclick = () => { if (!kgOf(amIt(s, t))) return H.toast('Scegli prima il peso', true);
    const side = t.halves % 2 === 0 ? t.first || 'sx' : (t.first || 'sx') === 'sx' ? 'dx' : 'sx'; t.halves++; RUN.state.log.push(amEntry({ kind: 'amhalf', side, half: t.halves % 2 ? 1 : 2, n: Math.ceil(t.halves / 2) })); changed(); drawSec(); }));
  q('[data-ampart]', () => { t.pform = true; });
  q('[data-pcancel]', () => { t.pform = false; });
  box.querySelectorAll('[data-psave]').forEach((b) => (b.onclick = () => { const o = amOpt(s, t), k = +box.querySelector('[data-pex]').value, reps = Math.max(0, Number(box.querySelector('[data-prep]').value) || 0);
    const side = s.single ? (t.halves % 2 === 0 ? t.first || 'sx' : (t.first || 'sx') === 'sx' ? 'dx' : 'sx') : '';
    const text = `${k ? o.items.slice(0, k).map((i) => `${i.reps} ${i.name.toLowerCase()}`).join(', ') + ', ' : ''}${reps} ${o.items[k].name.toLowerCase()}${side ? ` (lato ${side === 'dx' ? 'destro' : 'sinistro'})` : ''}`;
    RUN.state.log.push(amEntry({ kind: 'ampart', upTo: k, reps, side, text })); t.pform = false; changed(); drawSec(); }));
  box.querySelectorAll('[data-cv]').forEach((el) => (el.onchange = () => { t.sets[+el.dataset.cv].variant = el.value; changed(); }));
  box.querySelectorAll('[data-ckg]').forEach((el) => (el.onchange = () => { t.sets[+el.dataset.ckg].kg = Number(el.value) || ''; changed(); }));
  box.querySelectorAll('[data-cr]').forEach((el) => (el.oninput = () => { t.sets[+el.dataset.cr].r = el.value === '' ? '' : Number(el.value); changed(); }));
  box.querySelectorAll('[data-cl]').forEach((el) => (el.oninput = () => { t.sets[+el.dataset.cl].l = el.value === '' ? '' : Number(el.value); changed(); }));
  box.querySelectorAll('[data-cok]').forEach((b) => (b.onclick = () => { const k = +b.dataset.cok, x = t.sets[k], it = s.items[0], kg = Number(x.kg ?? defKg(it)) || 0;
    if (x.r === undefined || x.r === '' || (it.perSide && (x.l === undefined || x.l === ''))) return H.toast('Scrivi i secondi fatti', true);
    if (!kg) return H.toast('Scegli il peso', true);
    const v = x.variant || it.variant; x.done = true; x.kg = kg;
    RUN.state.log.push({ id: uid(), sec: s.id, kind: 'set', ex: it.ex, variant: v, name: it.variants.find((y) => y.k === v)?.name || it.name, set: k + 1, kg, n2: it.load, ...(it.perSide ? { secsR: x.r, secsL: x.l } : { secs: x.r }), t: Date.now() }); changed(); drawSec(); }));
  box.querySelectorAll('[data-partial]').forEach((b) => (b.onclick = () => { const x = prompt('Cosa hai fatto dell\'ultimo pezzo? (es. "3 clean e 3 press")'); if (!x) return; RUN.state.log.push({ id: uid(), sec: s.id, kind: 'partial', text: x.slice(0, 120), t: Date.now() }); changed(); drawSec(); }));
  box.querySelectorAll('[data-undo]').forEach((b) => (b.onclick = () => {
    const e = RUN.state.log.find((x) => x.id === b.dataset.undo); if (!e || !confirm('Togliere questa voce?')) return;
    RUN.state.log = RUN.state.log.filter((x) => x !== e);
    if (e.kind === 'rung') t.rung = Math.max(1, t.rung - 1); if (e.kind === 'ladder') { t.ladders--; t.rung = s.top + 1; } if (e.kind === 'half' || (e.kind === 'round' && s.kind === 'complex')) t.halves--; if (e.kind === 'round' && s.kind === 'superset') t.rounds--; if (e.kind === 'amround' || e.kind === 'amhalf') t.halves--;
    changed(); drawSec();
  }));
  // fine sezione: confermata dalla persona, anche se il tempo è finito
  q('[data-endsec]', () => { t.done = true; t.ended = Date.now(); if (t.pauseAt) resumeSec(s.id); });
  // finali
  box.querySelectorAll('[data-xr]').forEach((el) => (el.oninput = () => { const [k, j] = el.dataset.xr.split(':').map(Number); ((t.sets[k].r ||= [])[j] = el.value === '' ? '' : Number(el.value)); changed(); }));
  box.querySelectorAll('[data-xkg]').forEach((el) => (el.onchange = () => { const [k, j] = el.dataset.xkg.split(':').map(Number); ((t.sets[k].kg ||= [])[j] = Number(el.value) || ''); changed(); }));
  box.querySelectorAll('[data-xok]').forEach((b) => (b.onclick = () => { const k = +b.dataset.xok, x = t.sets[k];
    if (s.items.some((it, j) => x.r?.[j] === undefined || x.r[j] === '')) return H.toast('Scrivi le ripetizioni fatte', true);
    x.done = true; s.items.forEach((it, j) => RUN.state.log.push(entry(it, x.r[j], { set: k + 1, kg: it.load ? Number(x.kg?.[j] ?? defKg(it)) || 0 : 0 }))); changed(); drawSec(); }));
  box.querySelectorAll('[data-mr]').forEach((el) => (el.oninput = () => { t.sets[+el.dataset.mr].r = el.value === '' ? '' : Number(el.value); changed(); }));
  box.querySelectorAll('[data-mok]').forEach((b) => (b.onclick = () => { const k = +b.dataset.mok, x = t.sets[k]; if (x.r === undefined || x.r === '') return H.toast('Scrivi le ripetizioni fatte', true); x.done = true; RUN.state.log.push(entry(s.items[0], x.r, { set: k + 1 })); changed(); drawSec(); }));
  box.querySelectorAll('[data-skg]').forEach((el) => (el.onchange = () => { t.sets[+el.dataset.skg].kg = Number(el.value) || ''; changed(); }));
  box.querySelectorAll('[data-sr]').forEach((el) => (el.oninput = () => { t.sets[+el.dataset.sr].r = el.value === '' ? '' : Number(el.value); changed(); }));
  box.querySelectorAll('[data-sl]').forEach((el) => (el.oninput = () => { t.sets[+el.dataset.sl].l = el.value === '' ? '' : Number(el.value); changed(); }));
  box.querySelectorAll('[data-sok]').forEach((b) => (b.onclick = () => { const k = +b.dataset.sok, x = t.sets[k], it = s.items[0];
    if (x.r === undefined || x.r === '' || x.l === undefined || x.l === '') return H.toast('Scrivi le ripetizioni di destra e sinistra', true);
    if (it.load && it.variant !== 'bw' && !(x.kg ?? defKg(it))) return H.toast('Scegli il peso del windmill', true);
    x.done = true; RUN.state.log.push(entry(it, x.r + x.l, { set: k + 1, repsR: x.r, repsL: x.l, kg: it.load && it.variant !== 'bw' ? Number(x.kg ?? defKg(it)) : 0 })); changed(); drawSec(); }));
  box.querySelectorAll('[data-hok]').forEach((b) => (b.onclick = () => { t.ok[+b.dataset.hok] = !t.ok[+b.dataset.hok]; changed(); drawSec(); }));
  box.querySelectorAll('[data-hold],[data-rest]').forEach((b) => (b.onclick = () => { // timer di appoggio: non chiude niente
    const sec = +(b.dataset.hold || b.dataset.rest), el = box.querySelector('#rbhold') || box.querySelector('#rbrest'), end = Date.now() + sec * 1000;
    clearInterval(el._t); el._t = setInterval(() => { const r = Math.ceil((end - Date.now()) / 1000); el.textContent = r > 0 ? `⏱ ${r}"` : '✓ Tempo'; if (r <= 0) { clearInterval(el._t); beep(); } }, 250);
  }));
}
function onTick() {
  if (!RUN || !document.getElementById('rbsec')) return clearInterval(tick);
  const s = S(), t = RUN.state.sec[s.id]; if (!t?.startAt || t.ended) return;
  if (s.kind === 'intervals') { // cambio esercizio: bip e ridisegno
    const per = s.work + s.rest, el = T.el(t), ph = el >= s.items.length * per ? 'end' : `${Math.floor(el / per)}:${el % per < s.work ? 'w' : 'r'}`;
    if (ph !== t._ph) { if (t._ph) beep(ph.endsWith('w') ? 990 : 660); t._ph = ph; drawSec(); return; }
    const c = document.getElementById('rbclock'); if (c && ph !== 'end') c.textContent = mmss(el % per < s.work ? s.work - (el % per) : per - (el % per));
    return;
  }
  if (s.minutes) { const total = s.minutes * 60, c = document.getElementById('rbclock'); if (c) c.textContent = mmss(total - T.el(t)); if (T.el(t) >= total && !t.timeUp) drawSec(); }
}

// riepilogo: totali veri (niente ladder intere a chi si è fermato a metà) e chiusura consapevole
function summary(r) {
  const L = r.state?.log || [], out = {}, sec = r.presc.sections;
  for (const s of sec) {
    const E = L.filter((e) => e.sec === s.id), reps = {};
    for (const e of E) if (e.kind === 'set' && e.ex) { const k = e.row ? `row(${e.ex})` : `${e.ex}${e.variant ? '.' + e.variant : ''}`; reps[k] = (reps[k] || 0) + (Number(e.reps) || 0); }
    const kg = [...new Set(E.filter((e) => e.kg).map((e) => kgTxt(e.kg, e.n2 || 1)))];
    const x = { reps, kg, sets: E.filter((e) => e.kind === 'set').length };
    if (s.kind === 'ladder') { const rungs = E.filter((e) => e.kind === 'rung'), lad = E.filter((e) => e.kind === 'ladder').length, top = s.top;
      const full = lad * (top * (top + 1) / 2), cur = rungs.filter((e) => e.ladder > lad).reduce((a, e) => a + e.rung, 0);
      Object.assign(x, { ladders: lad, top, extraRungs: rungs.filter((e) => e.ladder > lad).map((e) => e.rung), perExercise: full + cur, swings: lad * s.after.reps }); }
    if (s.kind === 'complex') { const h = E.filter((e) => e.kind === 'half' || e.kind === 'round').length; Object.assign(x, r.mode === 'single' ? { rounds: Math.floor(h / 2), half: h % 2 } : { rounds: h }); }
    if (s.kind === 'superset') x.rounds = E.filter((e) => e.kind === 'round').length;
    if (s.kind === 'amrap') { const t = r.state.sec?.[s.id] || {}, o = s.options.find((y) => y.k === t.var) || s.options.at(-1), h = E.filter((e) => e.kind === 'amround' || e.kind === 'amhalf').length;
      Object.assign(x, { block: r.presc.block, planned: s.variant, plannedName: s.variantName, done: o.k, doneName: o.name, seqId: o.seqId, mode: r.mode, rounds: r.mode === 'single' ? Math.floor(h / 2) : h, half: r.mode === 'single' ? h % 2 : 0,
        first: t.first || '', parts: E.filter((e) => e.kind === 'ampart').map((e) => ({ upTo: e.upTo, reps: e.reps, side: e.side, text: e.text })) }); }
    if (s.kind === 'carry') x.carry = E.filter((e) => e.kind === 'set').map((e) => ({ variant: e.variant, kg: e.kg, secs: e.secs, secsR: e.secsR, secsL: e.secsL }));
    if (E.some((e) => e.kind === 'partial')) x.partial = E.filter((e) => e.kind === 'partial').map((e) => e.text);
    x.closed = !!r.state.sec?.[s.id]?.done; if (s.kind !== 'amrap') x.done = x.closed; x.skipped = !!r.state.sec?.[s.id]?.skipped;
    if (s.minutes && r.state.sec?.[s.id]?.startAt) x.minutes = Math.round(T.el(r.state.sec[s.id]) / 6) / 10;
    out[s.id] = x;
  }
  return out;
}
const sumLines = (r, sm) => r.presc.sections.map((s) => { const x = sm[s.id]; if (!x) return '';
  const bits = [];
  if (x.ladders != null) bits.push(`${x.ladders} ladder complete fino a ${x.top}${x.extraRungs?.length ? ` + gradini ${x.extraRungs.join(', ')}` : ''} · ${x.perExercise} ripetizioni per esercizio${r.mode === 'single' ? ' (per lato)' : ''}`);
  if (x.rounds != null && s.kind === 'complex') bits.push(`${x.rounds} giri${x.half ? ' + metà giro' : ''} (${r.mode === 'single' ? 'versione singola' : 'versione doppia'})`);
  if (x.rounds != null && s.kind === 'superset') bits.push(`${x.rounds} giri`);
  if (s.kind === 'amrap') { bits.push(`${x.doneName}${x.done !== x.planned ? ` (prevista: ${x.plannedName.toLowerCase()})` : ''}`, `${x.rounds === 1 ? '1 giro' : x.rounds + ' giri'}${x.half ? ' + metà giro' : ''} (${r.mode === 'single' ? 'versione singola, a metà per lato' : 'versione doppia'})`); if (x.parts?.length) bits.push(`incompleto: ${x.parts.map((p) => p.text).join('; ')}`); }
  if (s.kind === 'carry' && x.carry?.length) bits.push(x.carry.map((c) => `${c.secs != null ? c.secs + '"' : `${c.secsR}" dx / ${c.secsL}" sx`}`).join(' · '));
  if (!['ladder', 'complex', 'amrap', 'carry'].includes(s.kind)) { const R = Object.entries(x.reps); if (R.length) bits.push(R.map(([k, v]) => { const it = s.items.find((i) => k.startsWith(i.ex)) || s.items.find((i) => k === `row(${i.ex})`); return `${k.startsWith('row(') ? 'rematore' : (it?.name || k)} ${v}${it?.perSide ? ' per lato' : ''}`; }).join(' · ')); }
  if (x.kg.length) bits.push(x.kg.join(', '));
  if (x.partial) bits.push(`parziale: ${x.partial.join('; ')}`);
  return `<div class="rb-sm ${x.closed ? '' : 'todo'}"><b>${SEC_LAB[s.id]}</b> ${x.skipped ? '<span class="muted small">saltata</span>' : x.closed ? '' : '<span class="muted small">non chiusa</span>'}<div class="small">${esc(bits.join(' · ')) || '<span class="muted">—</span>'}</div></div>`; }).join('');
function sumView(box) {
  const sm = summary(RUN), all = RUN.presc.sections.every((s) => sm[s.id]?.closed && !sm[s.id]?.skipped);
  box.innerHTML = `<div class="h2" style="margin-top:6px">Riepilogo</div><div class="card">${sumLines(RUN, sm)}</div>
    <div class="card"><b>Com'è andata? (facoltativo)</b><div class="qchips" style="margin:8px 0">${[...Array(10)].map((_, i) => `<button class="qchip ${RUN.rpe === i + 1 ? 'on' : ''}" data-rpe="${i + 1}">${i + 1}</button>`).join('')}</div>
      <div class="muted small">Fatica da 1 (leggerissimo) a 10 (al limite).</div><textarea id="rbnote" rows="2" placeholder="Note" style="width:100%;margin-top:8px">${esc(RUN.note || '')}</textarea></div>
    ${all ? '' : '<div class="card rb-prev small">Alcune parti non sono chiuse: puoi comunque concludere come lavoro ridotto, senza rifare tutta la seduta.</div>'}
    <button class="btn primary block" data-fin="${all ? 'done' : 'reduced'}">${all ? '✓ Seduta completata' : '✓ Completata con lavoro ridotto'}</button>
    ${all ? '<button class="btn block" data-fin="reduced" style="margin-top:8px">Completata con lavoro ridotto</button>' : '<button class="btn block" data-fin="done" style="margin-top:8px">Era tutto fatto: completata</button>'}
    <button class="sbtn" data-fin="partial" style="margin-top:10px">Interrotta: la rifaccio un\'altra volta</button>`;
  box.querySelectorAll('[data-rpe]').forEach((b) => (b.onclick = () => { RUN.rpe = +b.dataset.rpe; box.querySelectorAll('[data-rpe]').forEach((x) => x.classList.toggle('on', x === b)); }));
  box.querySelectorAll('[data-fin]').forEach((b) => (b.onclick = async () => {
    const st = b.dataset.fin;
    if (st === 'partial' && !confirm('La seduta resta come interrotta e la prossima volta la rifai. Ok?')) return;
    box.querySelectorAll('[data-fin]').forEach((x) => (x.disabled = true)); // doppio tocco: una sola chiusura
    clearTimeout(saveT); dirty = false; // la chiusura porta già tutti i dati
    try {
      const r = await H.api(`/api/me/rebuild/runs/${RUN.id}/finish`, 'POST', { status: st, state: RUN.state, pauses: RUN.pauses, summary: summary(RUN), rpe: RUN.rpe || '', note: document.getElementById('rbnote').value });
      try { localStorage.removeItem(PKEY(RUN.id)); } catch {}
      RUN = r.run; ST = r.state; clearInterval(tick); H.refreshMe();
      H.toast(st === 'partial' ? 'Salvata come interrotta' : 'Seduta salvata 💪'); doneView();
    } catch (err) { H.toast(err.message, true); box.querySelectorAll('[data-fin]').forEach((x) => (x.disabled = false)); }
  }));
}
function doneView() {
  const sm = RUN.summary || summary(RUN), lab = { done: 'Completata', reduced: 'Completata con lavoro ridotto', partial: 'Interrotta / parziale', in_progress: 'In corso' }[RUN.status];
  H.page('train', `${back()}<div class="h1">${esc(RUN.presc.title)}</div><div class="muted small" style="margin:-6px 0 10px">${where(RUN.presc)} · ${lab}${RUN.endedAt ? ` · ${dIt(RUN.endedAt)}` : ''}</div>
    <div class="card">${sumLines(RUN, sm)}</div>${RUN.pauses?.length ? `<div class="muted small">Pause: ${RUN.pauses.length}</div>` : ''}${RUN.note ? `<div class="card small">${esc(RUN.note)}</div>` : ''}
    <a class="btn primary block" href="#/rebuild">Torna a REBUILD</a>`);
}

// ---- test: inserimento a mano sempre possibile, fotocamera+AI facoltativa (solo per trazioni e push-up, quello che il correttore sa contare) ----
async function testsView(kind) {
  const cy = ST.cycle, eq = cy?.eq || ST.cycles.at(-1)?.eq || {};
  if (!kind) {
    H.page('train', `${back()}<div class="h1">I <em>test</em></div>
      <div class="card small"><b>Come si fanno</b><div class="muted">Riscaldamento breve e specifico (qualche ripetizione facile dell'esercizio, non il riscaldamento completo). Recupero 3–5 minuti tra un test e l'altro. Puoi farli anche in giorni diversi. Contano solo ripetizioni tecnicamente corrette.</div>${vidBtn(ST.testVideo, 'Guarda la spiegazione dei test', 'data-v="test"')}</div>
      ${['press', 'pull', 'push'].map((k) => { const L = ST.tests.filter((t) => t.kind === k); return `<a class="card" href="#/rebuild/test/${k}"><b>${{ press: 'Press di riferimento', pull: 'Trazioni', push: 'Push-up' }[k]}</b><div class="muted small">${L.length ? `Ultimo: ${dIt(L.at(-1).date)} · ${esc(testLine(L.at(-1)))}` : 'Mai fatto'}</div></a>`; }).join('')}
      <div class="h2">Tutte le rilevazioni</div>${ST.tests.length ? ST.tests.slice().reverse().map((t) => `<div class="card small"><b>${{ press: 'Press', pull: 'Trazioni', push: 'Push-up' }[t.kind]}</b> · ${dIt(t.date)} · ciclo ${ST.cycles.find((c) => c.id === t.cycleId)?.n || '–'}${t.recent ? ' · test recente' : ''}<div>${esc(testLine(t))}</div>
        <div class="muted">${srcTxt(t)} · protocollo ${esc(t.protocol)}${t.rpe ? ` · fatica ${t.rpe}` : ''}${t.rir !== '' && t.rir != null ? ` · margine ${t.rir}` : ''}${t.edits?.length ? ' · corretto' : ''}</div>${t.note ? `<div class="muted">${esc(t.note)}</div>` : ''}</div>`).join('') : '<div class="empty">Nessun test ancora.</div>'}`);
    return bindVideos();
  }
  const tid = uid(), today = ST.today;
  const common = `<div class="f"><label class="small">Data</label><input type="date" name="date" max="${today}" value="${today}"></div>
    <label class="rb-ck"><input type="checkbox" name="recent"> <span>È un test recente fatto prima (scrivi la sua data)</span></label>
    <div class="row" style="gap:8px"><div class="f" style="flex:1"><label class="small">Fatica 1–10 (facoltativa)</label><input name="rpe" type="number" min="1" max="10" inputmode="numeric"></div>
    <div class="f" style="flex:1"><label class="small">Ripetizioni di margine (facoltativo)</label><input name="rir" type="number" min="0" max="10" inputmode="numeric"></div></div>
    <div class="f"><label class="small">Note</label><input name="note" maxlength="300"></div>`;
  if (kind === 'press') {
    const mode = eq.mode || 'single', d = ST.testDemos.press;
    H.page('train', `${back('#/rebuild/test', 'Test')}<div class="h1">Press di <em>riferimento</em></div>
      <div class="card small muted">Cerca un carico con cui fai circa 8–10 strict press tecnicamente corrette. ${mode === 'single' ? 'Con una kettlebell fai i due lati: il riferimento è il lato meno forte.' : 'Con due kettlebell una ripetizione = le due kettlebell su insieme.'} Il correttore AI non conta ancora il press: si scrive a mano.
        ${d ? '<button class="sbtn" data-tdemo style="margin-top:6px">▶ Guarda la demo</button>' : ''}</div>
      <form id="tf" class="card"><div class="qchips" style="margin-bottom:8px"><button type="button" class="qchip ${mode === 'single' ? 'on' : ''}" data-m="single">1 kettlebell</button><button type="button" class="qchip ${mode === 'double' ? 'on' : ''}" data-m="double">2 kettlebell</button></div>
        <div class="f"><label class="small">Peso di ciascuna kettlebell (kg)</label><input name="kg" type="number" min="1" max="100" step="0.5" inputmode="decimal" required></div>
        <div id="prr"></div>
        <label class="rb-ck"><input type="checkbox" name="stoppedByChoice"> <span>Mi sono fermato per scelta, non al limite</span></label>
        ${common}<div id="hint" class="small" style="color:var(--accent)"></div><button class="btn primary block">Salva il test</button></form>`);
    const f = document.getElementById('tf'); let m = mode;
    const reps = () => { f.querySelector('#prr').innerHTML = m === 'single' ? '<div class="row" style="gap:8px"><div class="f" style="flex:1"><label class="small">Ripetizioni destra</label><input name="repsR" type="number" min="0" max="50" inputmode="numeric" required></div><div class="f" style="flex:1"><label class="small">Ripetizioni sinistra</label><input name="repsL" type="number" min="0" max="50" inputmode="numeric" required></div></div>' : '<div class="f"><label class="small">Ripetizioni (doppie)</label><input name="reps" type="number" min="0" max="50" inputmode="numeric" required></div>'; };
    reps();
    f.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => { m = b.dataset.m; f.querySelectorAll('[data-m]').forEach((x) => x.classList.toggle('on', x === b)); reps(); }));
    f.addEventListener('input', () => { const r = m === 'single' ? Math.min(+f.repsR?.value || 0, +f.repsL?.value || 0) : +f.reps?.value || 0; f.querySelector('#hint').textContent = !r ? '' : r < 8 ? 'Sotto 8: il dato resta così. Per allenarti in quel range prova un peso più leggero.' : r > 10 ? 'Sopra 10: il dato resta così. Il peso è leggero per il riferimento: la prossima volta prova più pesante.' : ''; });
    if (d) f.parentNode.querySelector('[data-tdemo]').onclick = () => playVideo(d);
    f.onsubmit = (e) => { e.preventDefault(); saveTest({ id: tid, kind, mode: m, kg: f.kg.value, repsR: f.repsR?.value, repsL: f.repsL?.value, reps: f.reps?.value, stoppedByChoice: f.stoppedByChoice.checked, ...commonVals(f) }, f); };
    return;
  }
  // trazioni e push-up: più prove (es. "0 libere; 6 con elastico"), ognuna a mano o con la fotocamera
  if (kind === 'pull' && !eq.bar) {
    H.page('train', `${back('#/rebuild/test', 'Test')}<div class="h1"><em>Trazioni</em></div><div class="card"><b>Non applicabile — sbarra non disponibile</b><div class="muted small">Non conta come zero trazioni. Negli allenamenti al posto delle trazioni fai il rematore. Se prendi una sbarra, aggiornala in Attrezzatura.</div>
      <button class="btn block" id="na" style="margin-top:10px">Salva "non applicabile"</button></div>`);
    document.getElementById('na').onclick = () => saveTest({ id: tid, kind, na: true, date: today });
    return;
  }
  const modes = kind === 'pull' ? [['free', 'Libere'], ...(eq.bands?.length ? [['band', 'Con elastico']] : []), ['weighted', 'Zavorrate']] : [['standard', 'Push-up'], ['knee', 'Sulle ginocchia'], ['incline', 'In appoggio rialzato']];
  const att = [{ k: modes[0][0], reps: '', source: 'manual' }];
  const d = ST.testDemos[kind];
  H.page('train', `${back('#/rebuild/test', 'Test')}<div class="h1">${kind === 'pull' ? 'Test <em>trazioni</em>' : 'Test <em>push-up</em>'}</div>
    <div class="card small muted">${kind === 'pull' ? 'Massime ripetizioni tecnicamente corrette, da braccia tese a mento sopra la sbarra. Zero è un risultato valido. Se vuoi, aggiungi una prova assistita con l\'elastico: resta separata dalle libere.' : 'Massime ripetizioni tecnicamente corrette. Zero push-up standard è un risultato valido: aggiungi una prova su una variante facilitata se vuoi, resta separata.'}
      ${d ? '<button class="sbtn" data-tdemo style="margin-top:6px">▶ Guarda la demo</button>' : ''}</div>
    <form id="tf">${kind === 'pull' ? `<div class="card"><div class="f"><label class="small">Presa</label><select name="grip"><option value="prona">Prona (palmi avanti)</option><option value="supina">Supina</option><option value="neutra">Neutra</option></select></div></div>` : ''}
      <div id="atts"></div><button type="button" class="sbtn" id="addatt">+ Un'altra prova (${kind === 'pull' ? 'elastico o zavorra' : 'variante'})</button>
      <div class="card">${common}</div><button class="btn primary block">Salva il test</button></form>`);
  const f = document.getElementById('tf');
  if (d) document.querySelector('[data-tdemo]').onclick = () => playVideo(d);
  const aiOk = (a) => (kind === 'pull' ? a.k === 'free' : a.k === 'standard'); // solo dove il correttore conta davvero (trazioni strict, push-up)
  const draw = () => {
    f.querySelector('#atts').innerHTML = att.map((a, i) => `<div class="card rb-att"><div class="row" style="gap:8px;flex-wrap:wrap"><select data-ak="${i}">${modes.map(([k, l]) => `<option value="${k}" ${a.k === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      ${a.k === 'band' ? `<select data-band="${i}">${eq.bands.map((b) => `<option ${a.band === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>` : ''}
      ${a.k === 'weighted' ? `<input data-xkg="${i}" type="number" min="0" step="0.5" placeholder="+kg" value="${esc(a.extraKg || '')}" style="width:80px">` : ''}
      ${a.k === 'incline' ? `<input data-h="${i}" placeholder="altezza appoggio" value="${esc(a.height || '')}" style="width:140px">` : ''}${i ? `<button type="button" class="sbtn" data-rm="${i}">✕</button>` : ''}</div>
      <div class="row" style="gap:8px;margin-top:8px;align-items:flex-end"><div class="f" style="flex:1"><label class="small">Ripetizioni corrette</label><input data-r="${i}" type="number" min="0" max="300" inputmode="numeric" value="${esc(a.reps)}"></div>
        ${aiOk(a) ? `<button type="button" class="btn" data-ai="${i}">📷 Conta con la fotocamera</button>` : ''}</div>
      ${a.ai ? `<div class="small" style="margin-top:6px">${a.ai.ok ? `AI: ${a.ai.valid} valide, ${a.ai.bad} non valide o incerte (${esc(a.ai.engine)})` : 'Analisi non riuscita'} · <b>${a.source === 'ai_edit' ? 'corretto da te' : a.source === 'ai' ? 'confermato' : 'a mano'}</b></div>` : ''}
      ${aiOk(a) ? '<div class="muted small">Facoltativa: il video non viene salvato. Se la fotocamera non va, scrivi il numero a mano.</div>' : ''}</div>`).join('');
    f.querySelectorAll('[data-ak]').forEach((el) => (el.onchange = () => { att[+el.dataset.ak] = { k: el.value, reps: '', source: 'manual', band: eq.bands?.[0] }; draw(); }));
    f.querySelectorAll('[data-band]').forEach((el) => (el.onchange = () => (att[+el.dataset.band].band = el.value)));
    f.querySelectorAll('[data-xkg]').forEach((el) => (el.oninput = () => (att[+el.dataset.xkg].extraKg = el.value)));
    f.querySelectorAll('[data-h]').forEach((el) => (el.oninput = () => (att[+el.dataset.h].height = el.value)));
    f.querySelectorAll('[data-r]').forEach((el) => (el.oninput = () => { const a = att[+el.dataset.r]; a.reps = el.value; if (a.ai?.ok) a.source = Number(el.value) === a.ai.valid ? 'ai' : 'ai_edit'; }));
    f.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { att.splice(+b.dataset.rm, 1); draw(); }));
    f.querySelectorAll('[data-ai]').forEach((b) => (b.onclick = () => {
      const a = att[+b.dataset.ai];
      if (!navigator.mediaDevices?.getUserMedia) return H.toast('Questo telefono non dà la fotocamera all\'app: scrivi il numero a mano', true);
      qualityTest({ ex: kind === 'pull' ? 'pullups' : 'pushups', me: H.me(), api: H.api, toast: H.toast,
        onResult: (r) => { a.ai = r; a.reps = r.valid; a.source = 'ai'; draw(); H.toast('Controlla il numero e salva'); },
        onFail: () => { H.toast('Nessun problema: scrivi il risultato a mano'); f.querySelector(`[data-r="${b.dataset.ai}"]`)?.focus(); } });
    }));
  };
  draw();
  document.getElementById('addatt').onclick = () => { att.push({ k: modes[1]?.[0] || modes[0][0], reps: '', source: 'manual', band: eq.bands?.[0] }); draw(); };
  f.onsubmit = (e) => {
    e.preventDefault();
    if (att.some((a) => a.reps === '' || a.reps == null)) return H.toast('Scrivi le ripetizioni di ogni prova (anche 0)', true);
    const attempts = att.map((a) => (kind === 'pull' ? { mode: a.k, reps: a.reps, band: a.band, extraKg: a.extraKg, source: a.source, ai: a.ai } : { variant: a.k, reps: a.reps, height: a.height, source: a.source, ai: a.ai }));
    saveTest({ id: tid, kind, grip: f.grip?.value, attempts, ...commonVals(f) }, f);
  };
}
const commonVals = (f) => ({ date: f.date.value, recent: f.recent.checked, rpe: f.rpe.value, rir: f.rir.value, note: f.note.value });
const srcTxt = (t) => t.kind === 'press' || t.na ? 'a mano' : [...new Set((t.attempts || []).map((a) => ({ manual: 'a mano', ai: 'AI confermata', ai_edit: 'AI corretta da te' }[a.source])))].join(', ');
async function saveTest(body, f) {
  const btn = f?.querySelector('button.primary'); if (btn) btn.disabled = true;
  try { ST = await H.api('/api/me/rebuild/tests', 'POST', body); H.toast('Test salvato'); location.hash = '#/rebuild/test'; }
  catch (err) { H.toast(err.message, true); if (btn) btn.disabled = false; }
}

// ---- foto dei checkpoint (private) e confronti ------------------------------------------------------------------
async function photosView(cpKey) {
  const cy = ST.cycle, me = H.me();
  const VIEWS = [['front', 'Fronte'], ['side', 'Profilo'], ['back', 'Retro']];
  const all = (me.photos || []).filter((p) => p.kind === 'rebuild' && p.rb);
  const img = (p) => `<img src="/api/me/photos/${esc(p.file)}" alt="" loading="lazy">`;
  const cps = cy ? cy.checkpoints : [];
  const cycles = ST.cycles.filter((c) => all.some((p) => p.rb.cycle === c.id));
  H.page('train', `${back()}<div class="h1">Le tue <em>foto</em></div>
    <div class="card small muted">Fronte, profilo e retro con luce, distanza e posa simili ogni volta. Sono private: le vedi solo tu. Puoi saltarle: non bloccano gli allenamenti. L'app non calcola grasso corporeo né fa valutazioni dalle foto.</div>
    ${cps.map((c) => `<div class="card ${cpKey === c.key ? 'rb-hi' : ''}"><b>${esc(c.title)}</b>${c.reached ? '' : ' <span class="muted small">(non ancora)</span>'}
      <div class="rb-pgrid">${VIEWS.map(([v, l]) => { const p = c.photos.filter((x) => x.view === v).at(-1); return `<div class="rb-pc">${p ? `${img(p)}<button class="sbtn" data-del="${esc(p.id)}">Elimina</button>` : c.reached ? `<label class="rb-up">📷<span>${l}</span><input type="file" accept="image/*" capture="environment" data-cp="${esc(c.key)}" data-view="${v}" hidden></label>` : `<div class="rb-up off"><span>${l}</span></div>`}</div>`; }).join('')}</div></div>`).join('')}
    ${all.length > 1 ? `<div class="h2">Confronta</div><div class="card"><div class="row" style="gap:8px;flex-wrap:wrap"><select id="ca">${opts(all, ST.cycles)}</select><select id="cb">${opts(all, ST.cycles, true)}</select><select id="cv">${VIEWS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div><div class="rb-cmp" id="cmp"></div></div>` : ''}
    ${cycles.length > 1 ? `<div class="muted small">Ci sono foto di ${cycles.length} cicli: scegli i momenti da confrontare qui sopra.</div>` : ''}`);
  document.querySelectorAll('[data-cp]').forEach((el) => (el.onchange = async () => {
    const file = el.files[0]; if (!file) return;
    const fd = new FormData(); fd.append('kind', 'rebuild'); fd.append('rbCycle', cy.id); fd.append('rbCp', el.dataset.cp); fd.append('rbView', el.dataset.view); fd.append('date', ST.today); fd.append('file', file);
    try { const p = await H.api('/api/me/photos', 'POST', fd); me.photos.push(p); await load(); H.toast('Foto salvata'); photosView(cpKey); } catch (err) { H.toast(err.message, true); }
  }));
  document.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { if (!confirm('Eliminare questa foto?')) return; await H.api('/api/me/photos/' + b.dataset.del, 'DELETE'); me.photos = me.photos.filter((x) => x.id !== b.dataset.del); await load(); photosView(cpKey); }));
  const cmp = () => { const a = document.getElementById('ca'), b = document.getElementById('cb'); if (!a) return; const v = document.getElementById('cv').value;
    const pick = (val) => { const [c, k] = val.split('|'); return all.filter((p) => p.rb.cycle === c && p.rb.cp === k && p.rb.view === v).at(-1); };
    document.getElementById('cmp').innerHTML = [a.value, b.value].map((x) => { const p = pick(x); return `<div>${p ? img(p) : '<div class="rb-up off"><span>nessuna foto</span></div>'}<div class="muted small">${esc(x.split('|')[2] || '')}</div></div>`; }).join(''); };
  ['ca', 'cb', 'cv'].forEach((id) => { const el = document.getElementById(id); if (el) el.onchange = cmp; }); cmp();
}
const opts = (all, cycles, last) => { const seen = []; for (const p of all) { const k = `${p.rb.cycle}|${p.rb.cp}`; if (!seen.includes(k)) seen.push(k); }
  const list = seen.map((k) => { const [c, cp] = k.split('|'), n = cycles.find((x) => x.id === c)?.n || '?'; return { v: `${k}|Ciclo ${n} · ${cp === 'start' ? 'inizio' : 'fine ' + cp.slice(4)}`, l: `Ciclo ${n} · ${cp === 'start' ? 'inizio' : 'fine ' + cp.slice(4).replace(/^f(\d+)b(\d+)$/, 'fase $1 blocco $2')}` }; });
  return list.map((o, i) => `<option value="${esc(o.v)}" ${(last ? i === list.length - 1 : i === 0) ? 'selected' : ''}>${esc(o.l)}</option>`).join(''); };

// ---- storico e confronto tra cicli: i numeri veri uno accanto all'altro, senza giudizi automatici ---------------------
async function historyView() {
  const runs = ST.runs.slice().reverse();
  const cyc = ST.cycles;
  const best = (c, kind) => ST.tests.filter((t) => t.cycleId === c.id && t.kind === kind);
  const mainOf = (c, block, wk) => ST.runs.filter((r) => r.cycleId === c.id && r.key.startsWith(block + ':') && r.wk === wk && r.summary?.main && ['done', 'reduced'].includes(r.status));
  const mainTxt = (r) => { const m = r.summary.main; return m.seqId ? `${m.doneName}: ${giri(m.rounds, m.half)}` : m.ladders != null ? `${m.ladders} ladder fino a ${m.top}${m.extraRungs?.length ? `+${m.extraRungs.join(',')}` : ''} (${m.perExercise} rip/esercizio)` : m.rounds != null ? `${m.rounds} giri${m.half ? ' e ½' : ''}` : `${m.sets} serie`; };
  H.page('train', `${back()}<div class="h1">Storico e <em>confronti</em></div>
    ${cyc.map((c) => `<div class="card"><b>Ciclo ${c.n}</b> <span class="muted small">dal ${dIt(c.startedAt)}${c.endedAt ? ` al ${dIt(c.endedAt)}` : ''} · ${c.eq.mode === 'double' ? '2 kettlebell' : '1 kettlebell'} · ${c.done} sedute</span>
      <div class="small" style="margin-top:6px">${['press', 'pull', 'push'].map((k) => { const L = best(c, k); return L.length ? `<div>${{ press: 'Press', pull: 'Trazioni', push: 'Push-up' }[k]}: ${L.map((t) => `${dIt(t.date)} ${esc(testLine(t))} (${srcTxt(t)})`).join(' → ')}</div>` : ''; }).join('')}</div>
      ${ST.phases.filter((p) => p.status === 'published').flatMap((p) => p.blocks).map((b) => ['A', 'B'].map((wk) => { const L = mainOf(c, b.id, wk); return L.length ? `<div class="small"><b>${esc(b.title)} · ${wk}</b>: ${L.map((r) => `${esc(mainTxt(r))} ${r.summary.main.kg?.join('/') || ''}`).join(' · ')}</div>` : ''; }).join('')).join('')}</div>`).join('') || '<div class="empty">Ancora niente.</div>'}
    <div class="muted small">Confronta solo sedute uguali: stesso workout, versione (1 o 2 kettlebell), variante, carico e durata. Meno giri con più peso non vuol dire peggio.</div>
    <div class="h2">Sedute</div>${runs.map((r) => `<a class="wo" href="#/rebuild/run/${r.id}"><div class="num">${{ done: '✓', reduced: '½', partial: '…', in_progress: '▶' }[r.status]}</div><div style="flex:1"><div class="t">${esc(r.title)}</div><div class="muted small">Ciclo ${cyc.find((c) => c.id === r.cycleId)?.n || ''} · ${r.startedAt ? dIt(r.startedAt) : ''} · ${{ done: 'completata', reduced: 'lavoro ridotto', partial: 'interrotta', in_progress: 'in corso' }[r.status]}</div></div></a>`).join('') || '<div class="empty">Nessuna seduta ancora.</div>'}`);
}

// ---- schede fuori dal percorso: Oggi e Allenamenti -------------------------------------------------------------
export async function rbTrainCard() {
  try { await load(); } catch { return ''; }
  if (!ST.open) return '';
  const cy = ST.cycle;
  return `<a class="prog rb-tc" href="#/rebuild"><div class="cover" style="background-image:url('/img/cover-rebuild.jpg')"></div>
    <div class="body"><div class="row"><span class="pill ok">${ST.preview ? 'Anteprima' : 'Nuovo percorso'}</span><span class="pill">2 fasi · 24 settimane</span><span class="pill">1 o 2 kettlebell</span></div><div class="title">REBUILD</div>
    <div class="muted small">${cy ? `${cy.status === 'paused' ? 'In pausa · ' : ''}Ciclo ${cy.n} · ${cy.doneKeys.length} sedute fatte${cy.next ? ` · prossima: ${esc(cy.next.title)}` : ''}` : `Fasi da 12 settimane, 3 sedute a settimana. Si avanza solo quando ti alleni.`}</div><div class="go">${cy ? 'Apri ›' : 'Scopri e inizia ›'}</div></div></a>`;
}
export async function rbHomeCard(el) {
  try { await load(); } catch { return; }
  if (!ST.open || !ST.cycle || !el) return;
  const cy = ST.cycle, n = cy.next;
  if (n && cy.status === 'active' && H.me().id !== 'admin-preview') H.api('/api/me/next', 'PUT', { title: n.title, program: 'REBUILD' }).catch(() => {}); // titolo del promemoria del mattino
  el.innerHTML = cy.status === 'paused' ? `<a class="card next-wo" href="#/rebuild"><div class="lab">REBUILD in pausa</div><div class="t">Riprendi quando vuoi</div><div class="muted small">Continua, torna indietro o inizia un nuovo ciclo.</div></a>`
    : cy.inProgress ? `<div class="card next-wo"><div class="lab">REBUILD · seduta a metà</div><div class="t">${esc(cy.inProgress.title)}</div><a class="btn primary block" style="margin-top:12px" href="#/rebuild/run/${cy.inProgress.id}">Riprendi</a></div>`
    : n ? `<div class="card next-wo"><div class="lab">Il tuo prossimo allenamento · REBUILD</div><div class="t">${esc(n.title)}</div><div class="muted small">${where(n)} · circa ${n.estMin} min</div>
      <a class="btn primary block" style="margin-top:12px" href="#/rebuild/s/${encodeURIComponent(n.key)}">▶ Apri la scheda</a></div>`
    : `<a class="card next-wo" href="#/rebuild"><div class="lab">REBUILD</div><div class="t">Fase completata 💪</div></a>`;
}

// ---- seduta nel player normale (come gli altri programmi): play e via, dal riscaldamento al defaticamento ----------------
// Recuperi tra le parti (scelta di Alessio): riscaldamento → principale 45", principale → complementare 90", complementare → finisher 60", finisher → defaticamento 60".
const GAP = { comp: 90, fin: 60 }; // dopo il riscaldamento e prima del defaticamento (video guidati) niente recupero a tempo
export function sessionWorkout(s, varK) {
  const ex = {}, single = s.mode === 'single';
  const tutorials = {};
  const put = (it, reps, notes) => { const id = it.demoKey || it.ex; ex[id] ||= { id, name: it.name, video: it.demo?.video || '', cues: it.demo?.cues || '', fsX: it.demo?.fsX ?? null }; if (it.tut?.url) tutorials[id] = { title: `Tutorial · ${it.name}`, videoUrl: it.tut.url };
    return { exerciseId: id, reps: reps == null ? '' : String(reps), notes: notes ?? it.how ?? '' }; };
  const rp = (it, r = it.reps) => (r === 'max' ? 'max' : r == null ? '' : `${r}${it.perLeg ? ' per gamba' : it.perSide ? ' per lato' : ''}`);
  const nSets = (s2, items, reps, rest) => [{ type: 'sets', rounds: s2.sets, rest: 0, restRounds: rest, title: s2.title, notes: typeof s2.rest === 'string' ? s2.rest : '', items: items.map((it) => put(it, reps(it))) }];
  const map = {}; // sezione → indice del blocco nel player (per leggere i risultati)
  const sec = (x0) => {
    const x = { ...x0, title: x0.id === 'cool' && x0.kind !== 'live' ? 'Allungamenti' : x0.title.replace(/^Riscaldamento · (.)/, (m, c) => c.toUpperCase()) }, note = typeof x.rest === 'string' ? x.rest : '';
    switch (x.kind) {
      case 'live': return [{ type: 'video', title: x.title, url: x.live.url, minutes: Math.round((x.secs || 0) / 60), notes: 'Segui il video e fai tutto insieme ad Alessio. Alla fine premi Fatto.' }];
      case 'intervals': return [{ type: 'intervals', title: x.title, rounds: x.rounds || 1, work: x.work, rest: x.rest, items: x.items.map((it) => put(it)) }];
      case 'manual': return [{ type: 'sets', title: x.title, rounds: x.sets, items: x.items.map((it) => put(it, rp(it))) }];
      case 'holds': return [{ type: 'intervals', title: x.title, rounds: 1, rest: 5, items: x.items.map((it) => ({ ...put(it, null, it.sides === 2 ? `${it.how || ''} Cambia lato a metà.`.trim() : it.how), time: (it.secs || 30) * (it.sides || 1) })) }];
      case 'pairs': case 'superset': case 'sets': return [{ type: 'amrap', title: x.title, cap: x.minutes, notes: note, items: x.items.map((it) => put(it, rp(it))) }];
      case 'ladder': return [{ type: 'amrap', title: x.title, cap: x.minutes, notes: `Ladder: gradino 1, 2… fino a ${x.top} (gradino N = N ripetizioni di ogni esercizio), poi ${x.after.reps} swing e ricominci da 1. Un giro = una ladder completa.`,
        items: [...x.items.map((it) => put(it, `1→${x.top}`)), put(x.after, rp(x.after))] }];
      case 'complex': return [{ type: 'amrap', title: x.title, cap: x.minutes, notes: single ? `Prima metà: ${x.halves[0]}. Seconda metà: ${x.halves[1]}. Le due metà = 1 giro.` : 'Complex: non posare le kettlebell finché la sequenza non è finita.', items: x.items.map((it) => put(it, rp(it))) }];
      case 'amrap': { const o = x.options.find((y) => y.k === varK) || x.options.at(-1);
        return [{ type: 'amrap', title: `${x.title} · ${o.name.toLowerCase()}`, cap: x.minutes, notes: single ? 'Con una kettlebell: tutta la sequenza su un lato, poi sull\'altro. Le due metà = 1 giro.' : 'Complex: non posare le kettlebell finché la sequenza non è finita.', items: o.items.map((it) => put(it, rp(it))) }]; }
      case 'extended': return nSets(x, x.items, () => 'max', 75);
      case 'max': return nSets(x, x.items, () => 'max lento', 60);
      case 'sides': return nSets(x, x.items, () => `${x.reps} per lato`, 45);
      case 'carry': return nSets(x, x.items, (it) => `${x.secs}"${single || it.perSide ? ' per lato' : ''}`, 60);
      default: return [];
    }
  };
  const phases = [{ title: 'Riscaldamento', type: 'warmup', blocks: [] }, { title: 'Workout', type: 'workout', blocks: [] }, { title: 'Defaticamento', type: 'cooldown', blocks: [] }];
  for (const x of s.sections) {
    const ph = x.id.startsWith('warm') ? 0 : x.id === 'cool' ? 2 : 1, bl = phases[ph].blocks;
    if (GAP[x.id]) { const prev = ph === 1 && bl.length ? bl : phases[ph - 1]?.blocks.length ? phases[ph - 1].blocks : bl; prev.at(-1) && (prev.at(-1).restAfter = GAP[x.id]); }
    const out = sec(x); map[x.id] = out.filter((b) => b.type !== 'rest').map((b) => `${ph}.${bl.length + out.indexOf(b)}`); bl.push(...out);
  }
  return { w: { id: s.key, title: `REBUILD · ${s.title}`, phases }, p: { id: 'rebuild', title: 'REBUILD', exercises: ex, tutorials }, map };
}
async function playSession(s, varK) {
  const { w, p, map } = sessionWorkout(s, varK), root = document.getElementById('app');
  // parte in verticale; il tasto tondo nel player lo gira in orizzontale a schermo pieno
  startPlayer(root, p, w, { full: false, orient: true, onExit: () => previewView(s.key), onFinish: (res) => finishView(s, varK, res, map) });
}
// a fine player: giri dai risultati del player, peso usato (facoltativo), fatica; poi la seduta si salva e avanza
function finishView(s, varK, res, map) {
  const sc = (id) => res.scores.find((x) => map[id]?.includes(x.key));
  const eq = ST.cycle?.eq || {}, loaded = [];
  for (const x of s.sections) if (['main', 'comp'].includes(x.id)) {
    const its = x.kind === 'amrap' ? [{ ex: 'amrap', variant: (x.options.find((o) => o.k === varK) || x.options.at(-1)).seqId, load: x.load, name: 'Complex' }] : x.kind === 'ladder' ? [x.items[0], x.after] : x.kind === 'complex' ? [x.items[0]] : x.items;
    for (const it of its) if (it.load && !loaded.some((y) => y.ex === it.ex)) loaded.push({ ...it, sec: x.id });
  }
  const opts = (it) => [...new Set((eq.weights || []).filter((w) => it.load === 2 ? w.qty >= 2 : true).map((w) => w.kg))].sort((a, b) => a - b);
  const last = (it) => ST.lastLoads[`${it.ex}.${it.variant || ''}.${s.mode}`]?.kg || '';
  const line = (id) => { const x = s.sections.find((y) => y.id === id), r = sc(id); if (!x) return '';
    return `<div class="stat"><span>${esc(x.title)}</span><b>${r ? `${r.rounds} ${x.kind === 'ladder' ? (r.rounds === 1 ? 'ladder' : 'ladder') : r.rounds === 1 ? 'giro' : 'giri'}${r.reps ? ` + ${r.reps} rip` : ''}` : '✓'}</b></div>`; };
  H.page('train', `<div class="wrap finish"><div class="big">✓</div><div class="h1">Fatto!</div><div class="muted">${esc(s.title)} · ${esc(s.blockTitle)}</div>
    <div class="card" style="text-align:left;margin-top:16px">${['warm1', 'main', 'comp', 'fin', 'cool'].map(line).join('')}<div class="stat"><span>Durata</span><b>${mmss(res.seconds)}</b></div></div>
    ${loaded.length ? `<div class="card" style="text-align:left"><b>Che peso hai usato?</b><div class="muted small" style="margin:2px 0 8px">La prossima volta lo ritrovi già scelto.</div>
      ${loaded.map((it, k) => `<div class="rb-row"><span>${esc(it.name)}</span><select data-lk="${k}"><option value="">—</option>${opts(it).map((kg) => `<option value="${kg}" ${Number(last(it)) === kg ? 'selected' : ''}>${it.load === 2 ? '2 × ' : ''}${kg} kg</option>`).join('')}</select></div>`).join('')}</div>` : ''}
    <div class="card" style="text-align:left"><b>Com'è andata? (facoltativo)</b><div class="qchips" style="margin:8px 0">${[...Array(10)].map((_, i) => `<button class="qchip" data-rpe="${i + 1}">${i + 1}</button>`).join('')}</div>
      <div class="muted small">Fatica da 1 (leggerissimo) a 10 (al limite).</div><textarea id="rbnote" rows="2" placeholder="Note" style="width:100%;margin-top:8px"></textarea></div>
    <button class="btn primary block" data-fin="done">✓ Salva la seduta</button><button class="btn block" data-fin="reduced" style="margin-top:8px">Ho fatto meno del previsto: lavoro ridotto</button>
    <button class="sbtn" id="rbdrop" style="margin-top:10px">Non salvare: la rifaccio un'altra volta</button></div>`);
  let rpe = '';
  document.querySelectorAll('[data-rpe]').forEach((b) => (b.onclick = () => { rpe = +b.dataset.rpe; document.querySelectorAll('[data-rpe]').forEach((x) => x.classList.toggle('on', x === b)); }));
  document.getElementById('rbdrop').onclick = () => { if (confirm('La seduta non viene salvata e resta da fare. Ok?')) location.hash = '#/rebuild'; };
  document.querySelectorAll('[data-fin]').forEach((b) => (b.onclick = async () => {
    document.querySelectorAll('[data-fin]').forEach((x) => (x.disabled = true));
    const kg = {}; document.querySelectorAll('[data-lk]').forEach((el) => { if (el.value) kg[loaded[+el.dataset.lk].ex] = Number(el.value); });
    const log = [], now = Date.now(), L = (e) => log.push({ id: uid(), t: now, ...e });
    for (const x of s.sections) {
      const r = sc(x.id), R = r?.rounds || 0;
      if (x.kind === 'amrap') { const o = x.options.find((y) => y.k === varK) || x.options.at(-1);
        for (let i = 0; i < R * (s.mode === 'single' ? 2 : 1); i++) L({ sec: x.id, kind: s.mode === 'single' ? 'amhalf' : 'amround', ex: 'amrap', variant: o.seqId, var: o.k, planned: x.variant, kg: kg.amrap || 0, n2: x.load });
        if (r?.reps) L({ sec: x.id, kind: 'ampart', ex: 'amrap', variant: o.seqId, reps: r.reps, text: `${r.reps} ripetizioni in più` });
        if (kg.amrap && !R) L({ sec: x.id, kind: 'load', ex: 'amrap', variant: o.seqId, kg: kg.amrap, n2: x.load }); }
      else if (x.kind === 'ladder') { for (let i = 0; i < R; i++) L({ sec: x.id, kind: 'ladder' }); for (const it of [x.items[0], x.after]) if (kg[it.ex]) L({ sec: x.id, kind: 'load', ex: it.ex, variant: it.variant, kg: kg[it.ex], n2: it.load }); }
      else if (x.kind === 'complex') { for (let i = 0; i < R * (s.mode === 'single' ? 2 : 1); i++) L({ sec: x.id, kind: s.mode === 'single' ? 'half' : 'round' }); if (kg[x.items[0].ex]) L({ sec: x.id, kind: 'load', ex: x.items[0].ex, variant: x.items[0].variant, kg: kg[x.items[0].ex], n2: x.items[0].load }); }
      else if (['pairs', 'sets', 'superset'].includes(x.kind)) { if (x.kind === 'superset') for (let i = 0; i < R; i++) L({ sec: x.id, kind: 'round' });
        for (const it of x.items) L({ sec: x.id, kind: 'set', ex: it.ex, variant: it.variant, row: it.row, reps: R * (Number(it.reps) || 0), kg: kg[it.ex] || 0, n2: it.load }); }
    }
    const state = { player: true, var: varK, log, sec: Object.fromEntries(s.sections.map((x) => [x.id, { done: true, ...(x.kind === 'amrap' ? { var: varK || x.variant } : {}) }])) };
    try {
      const id = uid(); await H.api('/api/me/rebuild/runs', 'POST', { id, key: s.key, fresh: true });
      const tmp = { presc: s, mode: s.mode, state };
      const r = await H.api(`/api/me/rebuild/runs/${id}/finish`, 'POST', { status: b.dataset.fin, state, pauses: [], summary: summary(tmp), rpe, note: document.getElementById('rbnote').value });
      RUN = r.run; ST = r.state; H.refreshMe(); H.toast('Seduta salvata 💪'); doneView();
    } catch (err) { H.toast(err.message, true); document.querySelectorAll('[data-fin]').forEach((x) => (x.disabled = false)); }
  }));
}
