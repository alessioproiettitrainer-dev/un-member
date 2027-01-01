import { blockSummary, embedUrl, estimateSeconds, fmt, PHASE_TYPES, setPace, withLevels, levelNames, isLeveled } from './engine.js';
import { playerOpen, startPlayer, stopPlayer } from './player.js';
import { FOODS } from './foods.js';
import { scaleRecipe, mealTarget, mealTargetLeft, mealShare, qty, DEF_PLAN } from './ricette.js';
import { qualityTest, QT_EX, qtPoints } from './qtest.js';
import { rbSetup, rebuildRoute, rbTrainCard, rbHomeCard } from './rebuild.js';
import { invSetup, invRoute, invCard } from './invita.js';
import { kbfSetup, kbfRoute, kbfTrainCard, kbfHomeCard } from './kbf.js';

const $app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
// anteprima bozze dal pannello su www: la chiave arriva nell'hash (?ak=…), si salva e si toglie subito dall'indirizzo
{ const m = location.hash.match(/[?&]ak=([^&]+)/); if (m) { ls.set('adminKey', decodeURIComponent(m[1])); history.replaceState(null, '', location.href.replace(/[?&]ak=[^&]+/, '')); } }
const DAY = 864e5;
// provenienza (link delle pubblicità: ?utm_source=meta&utm_content=reel6#/prova): vale la prima che porta dei dati
// I parametri si cercano sia prima dell'hash (?utm_source=…#/prova) sia dopo (#/prova?utm_source=…, come li aggiunge Meta
// nel campo "Parametri URL"). Senza utm, i click id delle piattaforme dicono comunque da dove arriva (fbclid = Meta).
// Un utm vero sostituisce una provenienza salvata solo dal referrer (es. una visita precedente da Instagram).
try {
  const q = new URLSearchParams(location.search), hq = new URLSearchParams(location.hash.split('?')[1] || ''), o = {};
  const get = (k) => q.get(k) || hq.get(k);
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) if (get(k)) o[k] = get(k).slice(0, 100);
  if (!o.utm_source) o.utm_source = get('fbclid') ? 'meta' : get('ttclid') ? 'tiktok' : get('gclid') ? 'google' : undefined;
  if (!o.utm_source) delete o.utm_source;
  const ref = document.referrer && !document.referrer.startsWith(location.origin) ? document.referrer.slice(0, 200) : '';
  if (ref) o.referrer = ref;
  const old = ls.get('src', null);
  if (Object.keys(o).length && (!old || (o.utm_source && !old.utm_source))) ls.set('src', { ...o, firstSeen: old?.firstSeen || new Date().toISOString() });
} catch {}
// codice dell'amico che l'ha invitato (/i/marco → #/prova?rif=MARCO): vale 60 giorni, conta l'ultimo link aperto
try { const m = (location.search + location.hash).match(/[?&]rif=([A-Za-z0-9]{3,20})/); if (m) ls.set('rif', { c: m[1].toUpperCase(), at: Date.now() }); } catch {}
const rif = () => { const x = ls.get('rif', null); return x && Date.now() - x.at < 60 * DAY ? x.c : ''; };
// cookie pubblicitari: il consenso si dà sulla landing (www) e arriva qui con ?c=1 (o c=0 se rifiutati)
try { const m = (location.search + location.hash).match(/[?&]c=([01])/); if (m) ls.set('adc', m[1] === '1'); } catch {}
const adOk = () => ls.get('adc', false) === true;
const fbCookie = (n) => (document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)')) || [])[1] || '';
// Meta Pixel solo con il consenso e solo nelle pagine di iscrizione/prova; gli eventi hanno lo stesso id di quelli del server (niente doppioni)
function pixel(ev, id) {
  const px = SETTINGS?.metaPixelId; if (!px || !adOk()) return;
  if (!window.fbq) { const f = window.fbq = function () { f.callMethod ? f.callMethod.apply(f, arguments) : f.queue.push(arguments); }; f.push = f; f.loaded = true; f.version = '2.0'; f.queue = [];
    const sc = document.createElement('script'); sc.async = true; sc.src = 'https://connect.facebook.net/en_US/fbevents.js'; document.head.appendChild(sc); window.fbq('init', px); window.fbq('track', 'PageView'); }
  if (ev) window.fbq('track', ev, {}, id ? { eventID: id } : undefined);
}
// Quality Test con la fotocamera: per ora lo vedono solo il coach, l'admin e chi apre un link con ?qtest=1 (prove)
try { if (/[?&]qtest=1/.test(location.search + location.hash)) ls.set('qtest', true); } catch {}
const qtOn = () => !!(ME?.qtest || ME?.coach || ls.get('adminKey', '') || ls.get('qtest', false));
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const todayIso = () => iso(new Date());
const WD = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];

async function api(url, method = 'GET', body) {
  const key = ls.get('adminKey', ''); // l'admin può vedere anche le bozze in anteprima
  const r = await fetch(url, {
    method, credentials: 'same-origin',
    headers: { ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(key ? { 'x-admin-key': key } : {}), ...(typeof ANDROIDAPP !== 'undefined' && ANDROIDAPP ? { 'x-app': 'android' } : {}) },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  // il server si sta aggiornando (dura 2-3 minuti): pagina "Stiamo lavorando per voi" invece di un errore
  if (r.status >= 502 && r.status <= 504) { if (!location.pathname.startsWith('/lavori')) { try { sessionStorage.setItem('backTo', location.pathname + location.search + location.hash); } catch {} location.href = '/lavori.html'; } throw new Error('Stiamo aggiornando l\'app'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !url.startsWith('/api/auth')) { ME = null; location.hash = '#/login'; throw new Error(j.error || 'Accedi'); }
  if (r.status === 402 && ME) { ME.active = false; paywallView(); const e = new Error(j.error); e.paywall = true; throw e; } // accesso scaduto: resta la schermata per abbonarsi
  if (!r.ok) throw new Error(j.error || 'Errore di rete');
  return j;
}
function toast(msg, err) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), 2200);
}

let SETTINGS = { appName: 'UN-MEMBER', logo: '', tagline: '' };
let ME = null;
rbSetup({ api: (...a) => api(...a), toast: (...a) => toast(...a), esc, page: (...a) => page(...a), me: () => ME, refreshMe: () => refreshMe() });
kbfSetup({ api: (...a) => api(...a), toast: (...a) => toast(...a), esc, page: (...a) => page(...a), me: () => ME, refreshMe: () => refreshMe() });
invSetup({ api: (...a) => api(...a), toast: (...a) => toast(...a), esc, page: (...a) => page(...a) }); // Invita e vinci
let meAt = 0; // quando ho chiesto /api/me l'ultima volta
// accesso valido adesso: oltre a quello che dice il server, la prova scade a fine giornata anche se l'app è rimasta aperta
const hasAccessNow = () => !!ME?.active && (ME.paid || !!ME.coaching || !ME.trialUntil || ME.trialUntil >= todayIso()); // coaching: mai paywall anche se la vecchia prova è scaduta
// "sono aperta" ogni minuto (e subito quando si torna nell'app): così prima di pubblicare si vede chi si sta allenando
const ping = () => { if (ME?.id && ME.id !== 'admin-preview' && document.visibilityState === 'visible') fetch('/api/me/ping', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workout: playerOpen(), ...devInfo() }) }).catch(() => {}); };
// da dove entra: app iPhone / app Android / web app installata / browser, e il sistema del telefono
const devInfo = () => { const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1); let st = false; try { st = sessionStorage.getItem('android') === '1'; } catch {} return { app: window.webkit?.messageHandlers?.unmember ? 'ios' : st ? 'android' : (matchMedia('(display-mode: standalone)').matches || navigator.standalone) ? 'pwa' : 'web', os: ios ? 'ios' : /Android/.test(ua) ? 'android' : 'desktop' }; };
setInterval(ping, 60e3); document.addEventListener('visibilitychange', ping); setTimeout(ping, 5e3);
// ---- notifiche push ----------------------------------------------------------------------------------
// iPhone: funzionano solo con l'app aggiunta alla schermata Home (Condividi → Aggiungi alla schermata Home)
const IOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const STANDALONE = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushOk = () => IOSAPP || ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window);
// app iPhone: chiede al codice nativo il permesso e il "token" Apple, poi lo manda al server
const iosAsk = (what) => new Promise((ok) => { window.__unmemberPush = (r) => ok(r || {}); window.webkit.messageHandlers.unmember.postMessage({ push: what }); setTimeout(() => ok({ timeout: true }), 60000); });
const b64u = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
async function mySub() { try { const reg = await navigator.serviceWorker.ready; return await reg.pushManager.getSubscription(); } catch { return null; } }
async function pushOn() { if (IOSAPP) return !!(ME.push?.ios || []).length && (await iosAsk('status')).granted === true; const s = pushOk() && Notification.permission === 'granted' && (await mySub()); return !!s; }
async function enablePush() {
  if (IOSAPP) {
    const r = await iosAsk('enable');
    if (!r.token) throw new Error(r.denied ? 'Notifiche bloccate: attivale in Impostazioni → UN-MEMBER → Notifiche' : 'Non riesco ad attivare le notifiche, riprova');
    ME.push = await api('/api/me/push-ios', 'POST', { token: r.token });
    api('/api/me/push/test', 'POST').catch(() => {});
    return;
  }
  if (!pushOk()) throw new Error(IOS && !STANDALONE ? 'Su iPhone aggiungi prima l\'app alla schermata Home (Condividi → Aggiungi alla schermata Home) e aprila da lì' : 'Questo telefono o browser non supporta le notifiche');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifiche bloccate: attivale dalle impostazioni del telefono per questa app');
  const reg = await navigator.serviceWorker.ready;
  const { key } = await api('/api/push/key');
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(key) }));
  ME.push = await api('/api/me/push', 'POST', { sub: sub.toJSON() });
  api('/api/me/push/test', 'POST').catch(() => {});
}
async function disablePush() { if (IOSAPP) { ME.push = await api('/api/me/push-ios', 'DELETE').catch(() => ME.push); return; } const s = await mySub(); if (s) { await api('/api/me/push', 'DELETE', { endpoint: s.endpoint }).catch(() => {}); await s.unsubscribe().catch(() => {}); } }
async function pushCard(el) {
  if (!el) return;
  const on = await pushOn(), p = ME.push || { hour: 9, off: [] }, off = new Set(p.off || []);
  const hours = Array.from({ length: 16 }, (_, i) => i + 6);
  el.innerHTML = `<div class="card"><div class="row between"><b>🔔 Notifiche</b><span class="pill ${on ? 'accent' : ''}">${on ? 'Attive' : 'Spente'}</span></div>
    <div class="muted small" style="margin-top:4px">Ti ricordo l'allenamento del giorno, ti do una spinta se salti qualche giorno e ti avviso dei messaggi in chat.</div>
    ${on ? `<label style="margin-top:10px;display:block">Orario del promemoria<select id="phour">${hours.map((h) => `<option value="${h}" ${h === (p.hour ?? 9) ? 'selected' : ''}>${h}:00</option>`).join('')}</select></label>
      <div class="qchips" style="margin-top:10px">${[['workout', 'Allenamento del giorno'], ['missed', 'Se salto qualche giorno'], ['chat', 'Messaggi privati'], ['group', 'Chat di gruppo'], ['steps', 'Passi della sera']].map(([k, l]) => `<button type="button" class="qchip ${off.has(k) ? '' : 'on'}" data-pk="${k}">${l}</button>`).join('')}</div>
      <button class="btn block" style="margin-top:12px" id="poff">Spegni le notifiche</button>`
    : `<button class="btn primary block" style="margin-top:12px" id="pon">Attiva le notifiche</button>
      ${IOS && !STANDALONE && !IOSAPP ? '<div class="muted small" style="margin-top:8px">Su iPhone: prima aggiungi l\'app alla schermata Home (Condividi → "Aggiungi alla schermata Home") e aprila da lì.</div>' : ''}`}</div>`;
  const q = (x) => el.querySelector(x);
  if (q('#pon')) q('#pon').onclick = async () => { try { await enablePush(); toast('Notifiche attive 💪'); pushCard(el); } catch (err) { toast(err.message, true); } };
  if (q('#poff')) q('#poff').onclick = async () => { await disablePush(); toast('Notifiche spente'); pushCard(el); };
  if (q('#phour')) q('#phour').onchange = async (e) => { ME.push = await api('/api/me/push', 'PUT', { hour: Number(e.target.value) }); toast(`Promemoria alle ${e.target.value}:00`); };
  el.querySelectorAll('[data-pk]').forEach((b) => (b.onclick = async () => { b.classList.toggle('on'); const o = [...el.querySelectorAll('[data-pk]')].filter((x) => !x.classList.contains('on')).map((x) => x.dataset.pk); ME.push = await api('/api/me/push', 'PUT', { off: o }); }));
}

// ---- contapassi: i passi veri arrivano dall'app iPhone (Salute) e, dalla versione 3, da quella Android (Health Connect); altrimenti si scrivono a mano
const fmtN = (n) => Number(n || 0).toLocaleString('it-IT');
const stepsToday = () => ME.steps?.[todayIso()]?.n || 0;
// app iPhone: chiede al codice nativo i passi degli ultimi giorni ({ 'YYYY-MM-DD': n }); le versioni vecchie non rispondono
const iosSteps = () => new Promise((ok) => {
  if (!IOSAPP) return ok(null);
  window.__unmemberSteps = (r) => ok(r || null);
  try { window.webkit.messageHandlers.unmember.postMessage({ steps: 'read', days: 14 }); } catch { return ok(null); }
  setTimeout(() => ok(null), 8000);
});
async function syncSteps() {
  const r = await iosSteps();
  if (!r?.days || !Object.keys(r.days).length) { if (r) ls.set('stepsNative', false); return false; } // niente dati (o permesso negato): si scrivono a mano
  ls.set('stepsNative', true);
  const j = await api('/api/me/steps', 'PUT', { days: r.days, src: 'auto' });
  ME.steps = j.steps; return true;
}
const ring = (v, max) => { const r = 42, c = 2 * Math.PI * r, f = max ? Math.min(1, v / max) : 0; return `<svg viewBox="0 0 100 100" class="stp-ring"><circle cx="50" cy="50" r="${r}" class="bg"/><circle cx="50" cy="50" r="${r}" class="fg" stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 50 50)"/></svg>`; };
async function stepsCard(el, synced) {
  if (!el) return;
  const goal = ME.stepGoalNow || 0, n = stepsToday(), left = Math.max(0, goal - n), native = ls.get('stepsNative', false);
  el.innerHTML = `<div class="card steps"><div class="stp-row"><div class="stp-wrap">${ring(n, goal || 10000)}<div class="stp-in"><b>${fmtN(n)}</b><span>passi</span></div></div>
    <div style="flex:1;min-width:0"><b>👟 Passi di oggi</b>
      <div class="muted small" style="margin-top:4px">${goal ? (left ? `Ti mancano <b style="color:var(--accent)">${fmtN(left)}</b> passi per arrivare a ${fmtN(goal)}.` : `Obiettivo di ${fmtN(goal)} raggiunto! 🔥`) : 'Scegli il tuo obiettivo di passi al giorno.'}</div>
      ${ME.stepGoalCoach ? '<div class="muted small">Obiettivo messo da Alessio.</div>' : ''}
      ${native ? `<div class="muted small">Dall'app Salute${ME.steps?.[todayIso()]?.at ? `, aggiornati alle ${new Date(ME.steps[todayIso()].at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}` : ''}.</div>` : ''}</div></div>
    <div class="stp-btns">
      ${native ? '<button class="btn" id="ssync">↻ Aggiorna</button>' : '<button class="btn" id="sman">✎ Scrivi i passi</button>'}
      ${ME.stepGoalCoach ? '' : `<button class="btn" id="stp-goal">${goal ? 'Cambia obiettivo' : 'Metti obiettivo'}</button>`}</div>
    <div id="sform"></div>
    ${!native && !IOSAPP ? '<div class="muted small" style="margin-top:8px">Con l\'app UN-MEMBER per iPhone i passi arrivano da soli dall\'app Salute.</div>' : ''}</div>`;
  const q = (x) => el.querySelector(x), form = q('#sform');
  if (q('#ssync')) q('#ssync').onclick = async () => { if (await syncSteps()) { toast('Passi aggiornati'); stepsCard(el, true); } else toast('Non riesco a leggere i passi: controlla il permesso in Salute → Condivisione → UN-MEMBER', true); };
  if (q('#sman')) q('#sman').onclick = () => {
    form.innerHTML = `<form class="row" id="smf" style="margin-top:10px;gap:8px"><input name="n" type="number" min="0" max="150000" inputmode="numeric" placeholder="Passi di oggi" value="${n || ''}" style="flex:1" required><button class="btn primary">Salva</button></form>`;
    form.querySelector('#smf').onsubmit = async (e) => { e.preventDefault(); const v = Number(e.target.n.value); const j = await api('/api/me/steps', 'PUT', { days: { [todayIso()]: v }, src: 'manual' }); ME.steps = j.steps; toast('Passi salvati'); stepsCard(el, true); };
  };
  if (q('#stp-goal')) q('#stp-goal').onclick = () => {
    form.innerHTML = `<form id="sgf" style="margin-top:10px"><div class="qchips">${[6000, 8000, 10000, 12000].map((g) => `<button type="button" class="qchip ${g === goal ? 'on' : ''}" data-g="${g}">${fmtN(g)}</button>`).join('')}</div>
      <div class="row" style="gap:8px;margin-top:8px"><input name="g" type="number" min="1000" max="50000" step="500" inputmode="numeric" value="${goal || 8000}" style="flex:1"><button class="btn primary">Salva</button></div>
      <label class="row" style="gap:8px;margin-top:10px;font-size:14px"><input type="checkbox" name="r" ${ME.stepRemind !== false ? 'checked' : ''} style="width:auto"> Avvisami la sera se mi mancano passi</label>
      ${goal ? '<button type="button" class="btn block" id="sgoff" style="margin-top:8px">Togli obiettivo</button>' : ''}</form>`;
    const f = form.querySelector('#sgf');
    f.querySelectorAll('[data-g]').forEach((b) => (b.onclick = () => { f.g.value = b.dataset.g; f.querySelectorAll('[data-g]').forEach((x) => x.classList.toggle('on', x === b)); }));
    const put = async (g) => { const j = await api('/api/me/step-goal', 'PUT', { goal: g, remind: f.r.checked }); ME.stepGoalNow = j.stepGoal; ME.stepGoal = g; ME.stepRemind = j.stepRemind; stepsCard(el, true); };
    f.onsubmit = async (e) => { e.preventDefault(); try { await put(Number(f.g.value)); toast(f.r.checked ? 'Obiettivo salvato: ti avviso la sera se mancano passi' : 'Obiettivo salvato'); } catch (err) { toast(err.message, true); } };
    if (f.querySelector('#sgoff')) f.querySelector('#sgoff').onclick = () => put(0).then(() => toast('Obiettivo tolto'));
  };
  if (!synced && IOSAPP) syncSteps().then((ok) => ok && stepsCard(el, true)).catch(() => {});
}
// grafico degli ultimi 14 giorni (Progressi)
function stepsChart() {
  const goal = ME.stepGoalNow || 0, t = new Date(todayIso() + 'T12:00:00');
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(t - (13 - i) * DAY); return iso(d); });
  const vals = days.map((d) => ME.steps?.[d]?.n || 0), max = Math.max(goal, ...vals, 1000), done = vals.filter((v) => v).length;
  const avg = done ? Math.round(vals.reduce((a, b) => a + b, 0) / done) : 0;
  return `<div class="card"><div class="stp-bars">${days.map((d, i) => `<div class="stp-b ${goal && vals[i] >= goal ? 'ok' : ''}" title="${d}: ${fmtN(vals[i])}"><i style="height:${Math.round((vals[i] / max) * 100)}%"></i><span>${new Date(d + 'T12:00').getDate()}</span></div>`).join('')}
    ${goal ? `<div class="stp-goal" style="bottom:calc(18px + (100% - 18px) * ${(goal / max).toFixed(3)})"></div>` : ''}</div>
    <div class="muted small" style="margin-top:8px">${done ? `Media ${fmtN(avg)} passi al giorno (ultimi 14 giorni)${goal ? ` · obiettivo raggiunto ${vals.filter((v) => v >= goal).length} volte` : ''}` : 'Ancora nessun dato: i passi li segni in Oggi.'}</div></div>`;
}
// in "Oggi", una volta sola: invito ad attivarle
// in "Oggi": chi usa Android dal browser/web app → invito a scaricare l'app del Play (finché non lo chiude)
function androidAsk(el) {
  if (!el || ANDROIDAPP || IOSAPP || devInfo().os !== 'android' || ls.get('andAsked', false)) return;
  el.innerHTML = `<div class="card pushask"><div class="row" style="gap:12px;align-items:flex-start"><span style="font-size:26px">📲</span><div style="flex:1"><b>C'è l'app Android!</b>
    <div class="muted small">Più comoda della web app. È in prova sul Play Store: lasciami la tua Gmail, ti aggiungo e ti mando il link. Poi accedi con la stessa email e ritrovi tutto.</div></div></div>
    <div class="row" style="margin-top:10px;gap:8px"><a class="btn primary" style="flex:1;text-align:center" href="/android${/@gmail\.com$/i.test(ME.email || '') ? '?e=' + encodeURIComponent(ME.email) : ''}" target="_blank" rel="noopener" id="aget">Voglio l'app</a><button class="btn" id="ano">Più tardi</button></div></div>`;
  el.querySelector('#ano').onclick = () => { ls.set('andAsked', true); el.innerHTML = ''; };
}
async function pushAsk(el) {
  // app iPhone con notifiche già attive: rinnova il token Apple (può cambiare), senza chiedere niente
  if (IOSAPP && (ME.push?.ios || []).length && !pushAsk.done) { pushAsk.done = true; iosAsk('status').then((r) => r.granted && iosAsk('enable')).then((r) => r?.token && api('/api/me/push-ios', 'POST', { token: r.token }).then((p) => (ME.push = p))).catch(() => {}); }
  if (!el || !pushOk() || (!IOSAPP && Notification.permission !== 'default') || ls.get('pushAsked', false) || (await pushOn())) return;
  el.innerHTML = `<div class="card pushask"><div class="row" style="gap:12px;align-items:flex-start"><span style="font-size:26px">🔔</span><div style="flex:1"><b>Te lo ricordo io?</b>
    <div class="muted small">Attiva le notifiche: ti dico che allenamento c'hai oggi e, se salti, ti vengo a cercà 😄</div></div></div>
    <div class="row" style="margin-top:10px;gap:8px"><button class="btn primary" style="flex:1" id="pask">Attiva</button><button class="btn" id="pno">Più tardi</button></div></div>`;
  el.querySelector('#pno').onclick = () => { ls.set('pushAsked', true); el.innerHTML = ''; };
  el.querySelector('#pask').onclick = async () => { ls.set('pushAsked', true); try { await enablePush(); toast('Notifiche attive 💪'); el.innerHTML = ''; } catch (err) { toast(err.message, true); } };
}
async function refreshMe() { try { ME = await api('/api/me'); meAt = Date.now(); } catch {} }
const progCache = new Map();
// programmi a livelli: gli allenamenti si vedono già con gli esercizi del livello scelto (l'originale resta in _raw)
const myLevels = (p) => ME?.levels?.[p.id] || { all: 0, fam: {} };
// esercizi con il sostituto "senza sbarra / parallele" (it.noBar): si usa se nel Profilo non c'è la sbarra
const noBarSwap = (w) => (myEquip() || []).includes('bar') || !w?.phases ? w : { ...w, phases: w.phases.map((ph) => ({ ...ph, blocks: (ph.blocks || []).map((b) => ({ ...b, items: (b.items || []).map((it) => (it.noBar?.exerciseId ? { ...it, exerciseId: it.noBar.exerciseId, reps: it.noBar.reps ?? it.reps, notes: it.noBar.notes ?? it.notes, swapped: true } : it)) })) })) };
const relevel = (p) => { p._raw ||= p.workouts; p.leveled = isLeveled({ workouts: p._raw }); p.workouts = (p.leveled ? p._raw.map((w) => withLevels(w, myLevels(p))) : p._raw).map(noBarSwap); return p; };
const getProgram = async (id) => progCache.get(id) || progCache.set(id, relevel(await api(`/api/programs/${id}`))).get(id);
async function saveLevels(p, choice) {
  ME = await api('/api/me', 'PUT', { levels: { programId: p.id, ...choice } });
  relevel(p);
}

// scelta del livello prima di iniziare (programma o allenamento), se non l'ha ancora scelto
const LV_HINT = ['Il più facile: per partire o tornare in forma', 'Hai già un po\' di base', 'Ti alleni da tempo, tecnica sicura', 'Il più difficile: avanzato'];
const hasLevel = (p) => !!ME?.levels?.[p.id];
function levelSheet(p, title, done) {
  const m = document.createElement('div');
  m.className = 'tutmodal introsheet';
  m.innerHTML = `<div class="sc-box"><div class="h1" style="font-size:26px;margin-top:0">${title}</div>
    <div class="muted small" style="margin-bottom:12px">Vale per tutto il programma. Dentro ogni allenamento puoi cambiarlo anche esercizio per esercizio.</div>
    ${levelNames(p).map((n, i) => `<button class="intro-opt lvpick" data-pick="${i}"><b>${i + 1} · ${esc(n)}</b><div class="muted small">${LV_HINT[i] || ''}</div></button>`).join('')}
    <button class="btn block" data-close style="margin-top:8px">Annulla</button></div>`;
  m.onclick = async (ev) => {
    const b = ev.target.closest('[data-pick]');
    if (b) { try { await saveLevels(p, { all: Number(b.dataset.pick), fam: {} }); m.remove(); done(); } catch (err) { toast(err.message, true); } return; }
    if (ev.target === m || ev.target.closest('[data-close]')) m.remove();
  };
  document.body.append(m);
}

function brand(size = 28) {
  return SETTINGS.logo ? `<img src="${esc(SETTINGS.logo)}" alt="${esc(SETTINGS.appName)}" style="height:${size + 8}px;display:block">` : `<div class="brand" style="font-size:${size}px">${esc(SETTINGS.appName)}</div>`;
}
const svg = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  home: svg('<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M3 9h18M8 2v4M16 2v4"/>'),
  train: svg('<path d="M9 7a3 3 0 0 1 6 0"/><path d="M8 9h8l1.5 9a2 2 0 0 1-2 2.3h-7A2 2 0 0 1 6.5 18z"/>'),
  progress: svg('<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>'),
  food: svg('<path d="M12 21c-4 0-7-3.5-7-8 0-3 2-5 4.5-5 1.2 0 2 .5 2.5.5s1.3-.5 2.5-.5C17 8 19 10 19 13c0 4.5-3 8-7 8z"/><path d="M12 8c0-2 1-4 3-5"/>'),
  profile: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>'),
  community: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><circle cx="17" cy="9" r="2.8"/><path d="M16 14.6c2.8.2 4.8 2 5.5 5"/>'),
};
// Foto profilo (o iniziali) in un cerchio
function avatar(src, name, size = 40) {
  const ini = esc(String(name || '?').split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase());
  return src ? `<img class="av" src="${esc(src)}" alt="" style="width:${size}px;height:${size}px">` : `<span class="av" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px">${ini}</span>`;
}
const meAvatar = () => `<a href="#/profile" class="meav" aria-label="Profilo">${avatar(ME.community?.avatar, ME.name, 38)}</a>`;
let POLL = null;
const stopPoll = () => { clearInterval(POLL); POLL = null; };
// clienti del coaching online: scheda personale, tutorial, chat con il coach (niente community, niente prova/abbonamento)
const COACHING = () => !!ME?.coaching?.on;
function tabbar(on) {
  const t = (h, k, label, ico) => `<a href="${h}" class="${on === k ? 'on' : ''}"><span>${ico}</span>${label}</a>`;
  const mid = COACHING() ? t(`#/chat/dm-${ME.coaching.coachId}`, 'coach', 'Coach<i class="badge" id="cbadge" hidden></i>', ICONS.community) : t('#/community', 'community', 'Community<i class="badge" id="cbadge" hidden></i>', ICONS.community);
  return `<nav class="tabbar">${t('#/', 'home', 'Oggi', ICONS.home)}${t('#/train', 'train', 'Allenamenti', ICONS.train)}${mid}${t('#/progress', 'progress', 'Progressi', ICONS.progress)}${t('#/food', 'food', 'Cibo', ICONS.food)}</nav>`;
}
const previewBar = () => (ME?.id === 'admin-preview' ? `<div class="pvbar">Anteprima admin: qui le modifiche non vengono salvate. <a href="#/register">Iscriviti come membro</a> o <a href="#/login">accedi</a> per usare l'app come i tuoi clienti.</div>` : '');
// Piani di abbonamento: ognuno apre direttamente il suo link di pagamento (se non ci sono piani, il link del sito)
// app degli store (Android apre il sito con ?app=android, iPhone con ?app=ios): niente prezzi né link di pagamento esterni,
// lo vietano le regole di Google Play e di Apple. sessionStorage e non localStorage: sul sito aperto dal browser i piani restano.
// IOSAPP = dentro l'app iPhone (c'è il "ponte" nativo per le notifiche Apple)
const IOSAPP = !!window.webkit?.messageHandlers?.unmember;
try { if (/[?&]app=(android|ios)/.test(location.search) || document.referrer.startsWith('android-app://') || IOSAPP) sessionStorage.setItem('android', '1'); } catch {}
const STORE = (() => { try { return sessionStorage.getItem('android') === '1'; } catch { return false; } })();
const ANDROIDAPP = STORE && !IOSAPP; // dentro l'app Android del Play (il server lo sa dall'header x-app)
const plans = () => (STORE ? [] : (SETTINGS.plans || []).filter((x) => x.url && x.title));
// link di Stripe: porta con sé chi paga (id e email), così l'abbonamento si attacca da solo a questo account
const planHref = (url) => (ME && /^https:\/\/(buy|checkout)\.stripe\.com\//.test(url) ? `${url}${url.includes('?') ? '&' : '?'}client_reference_id=${encodeURIComponent(ME.id)}&prefilled_email=${encodeURIComponent(ME.email)}&locale=it` : url);
const hasPlans = () => !STORE && (plans().length > 0 || !!SETTINGS.shopUrl);
function plansHtml() {
  const list = plans();
  if (STORE) return '';
  if (!list.length) return SETTINGS.shopUrl ? `<a class="btn primary block" href="${esc(SETTINGS.shopUrl)}" target="_blank" rel="noopener">${esc(SETTINGS.shopLabel || 'Scegli il tuo abbonamento')}</a>` : '';
  return `<div class="plans">${list.map((x) => `<a class="plan ${x.best ? 'best' : ''}" href="${esc(planHref(x.url))}" target="_blank" rel="noopener">
    ${x.promo ? '<span class="tag">Offerta</span>' : x.best ? '<span class="tag">Consigliato</span>' : ''}<div class="pt">${esc(x.title)}</div>
    ${x.price ? `<div class="pp">${x.was ? `<s style="opacity:.55;font-weight:700">${esc(x.was)}</s> ` : ''}<b>${esc(x.price)}</b> <span>${esc(x.period || '')}</span></div>` : ''}
    ${x.note ? `<div class="pn">${esc(x.note)}</div>` : ''}<div class="pgo">Scegli ›</div></a>`).join('')}</div>`;
}
// Durante la prova gratuita: giorni rimasti e link per abbonarsi, in cima a ogni pagina
const trialLeft = () => Math.max(0, Math.ceil((new Date(ME.trialUntil + 'T23:59').getTime() - Date.now()) / 864e5));
const trialBar = () => (ME?.trial ? `<div class="trialbar">Prova gratuita · ${trialLeft() === 1 ? 'ultimo giorno' : `ancora ${trialLeft()} giorni`}${hasPlans() ? ' · <a href="#/abbonati">Abbonati ›</a>' : ''}</div>` : '');
const dayIt = (d) => new Date(d + 'T12:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const lockText = (w) => (w.lockReason === 'drip' && w.unlockOn ? `Si sblocca ${dayIt(w.unlockOn)}` : w.lockReason === 'cycle' && w.unlockOn ? `Dal ${dayIt(w.unlockOn)}` : "Con l'abbonamento");
// allenamento bloccato: in prova si propone l'abbonamento, altrimenti si dice quando si sblocca
function openLocked(pid, w) {
  location.replace(`#/p/${pid}`);
  if (w.lockReason === 'trial') return lockedSheet();
  toast(`${lockText(w)}: una settimana nuova ogni 7 giorni 💪`);
}
// Contenuto bloccato in prova: spiega e porta al sito per l'abbonamento
function lockedSheet(kind) {
  document.querySelector('.locksheet')?.remove();
  const m = document.createElement('div');
  m.className = 'locksheet';
  m.innerHTML = `<div class="card"><div class="h1" style="font-size:24px;margin-top:0">🔒 Sblocca <em>tutto</em></div>
    <p class="muted" style="margin-top:0">${kind === 'tutorial' ? "Nella settimana di prova puoi vedere il primo video di ogni masterclass. Con l'abbonamento sblocchi tutti i tutorial, tutti i programmi e i nuovi cicli."
      : "Nella settimana di prova puoi fare gli allenamenti di una settimana. Con l'abbonamento sblocchi tutti i programmi, tutte le settimane e i nuovi cicli."}</p>
    ${plansHtml()}
    <button class="btn block" style="margin-top:8px" data-close>Continua la prova</button></div>`;
  m.onclick = (e) => { if (e.target === m || e.target.closest('[data-close]')) m.remove(); };
  document.body.append(m);
}
function page(tab, html) { $app.innerHTML = `${previewBar()}${trialBar()}<div class="wrap">${html}</div>${tabbar(tab)}`; refreshBadge(); }
// Pallino con i messaggi privati non letti sull'icona Community
// chat privata con Alessio: messaggi non letti e stanza (funziona anche senza entrare nella community)
async function coachInfo() {
  if (!ME?.active || ME.id === 'admin-preview') return {};
  try { return await (await fetch('/api/community/unread')).json(); } catch { return {}; }
}
async function refreshBadge() {
  if (!ME?.active || (!ME.community?.joined && !COACHING())) return;
  try {
    const { dm } = await (await fetch('/api/community/unread')).json();
    const b = document.getElementById('cbadge');
    if (b) { b.hidden = !dm; b.textContent = dm > 9 ? '9+' : dm; }
  } catch {}
}
setInterval(() => document.visibilityState === 'visible' && refreshBadge(), 30000);
// app riaperta dopo ore (rimasta in background): ricontrollo l'accesso, e se la prova è finita si chiude tutto
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !ME || ME.id === 'admin-preview') return;
  if (Date.now() - meAt > 60e3) await refreshMe();
  if (!hasAccessNow() && !location.hash.startsWith('#/abbonati')) { stopPlayer(); progCache.clear(); paywallView(); }
});
function fail(e) { page('', `<a class="back" href="#/">‹ Indietro</a><div class="empty">${esc(e.message)}</div>`); }

// ---- router ------------------------------------------------------------------
window.addEventListener('hashchange', route);
async function route() {
  stopPlayer();
  stopPoll();
  const parts = (location.hash.slice(1).split('?')[0] || '/').split('/').filter(Boolean); // "?utm…" dopo l'hash non rompe la pagina
  // link da mandare per la prova gratuita: #/prova → registrazione e la prova parte da sola
  if (parts[0] === 'prova') {
    pixel();
    ls.set('wantTrial', true);
    if (!ME) { const r = await fetch('/api/me', { credentials: 'same-origin' }); if (r.ok) ME = await r.json(); }
    if (!ME) return authView('register', true, true);
    location.replace('#/'); return;
  }
  // link personale del coaching online (mandato da Alessio): registrazione o accesso, poi entra nel coaching
  if (parts[0] === 'coaching' && parts[1]) {
    ls.set('coachInvite', parts[1]);
    if (!ME) { const r = await fetch('/api/me', { credentials: 'same-origin' }); if (r.ok) ME = await r.json(); }
    if (!ME) return authView('register');
    location.replace('#/'); return;
  }
  if (parts[0] === 'register') pixel();
  if (parts[0] === 'login' || parts[0] === 'register') return authView(parts[0], ls.get('wantTrial', false));
  if (parts[0] === 'forgot') return forgotView();
  if (parts[0] === 'reset' && parts[1]) return resetView(parts[1]);
  if (!ME) {
    try { ME = await api('/api/me'); meAt = Date.now(); } catch { return; }
  } else if (Date.now() - meAt > 60e3 && ME.id !== 'admin-preview') await refreshMe(); // stato dell'abbonamento sempre fresco
  // arrivato dal link della prova: la attiva appena entra (se è ancora disponibile per la sua email)
  if (ls.get('wantTrial', false)) {
    ls.set('wantTrial', false);
    if (ME.trialAvailable) { try { ME = await api('/api/me/trial', 'POST'); progCache.clear(); toast(`Settimana di prova attiva: buon allenamento!`); } catch (err) { toast(err.message, true); } }
  }
  if (ls.get('coachInvite', '')) {
    const token = ls.get('coachInvite', ''); ls.set('coachInvite', '');
    try { ME = await api('/api/me/coaching-join', 'POST', { token }); progCache.clear(); toast('Benvenuto nel coaching online 💪'); } catch (err) { toast(err.message, true); }
  }
  if (COACHING() && parts[0] === 'community') return (location.hash = `#/chat/dm-${ME.coaching.coachId}`);
  // coaching: ogni 2 settimane si apre il check (si può rimandare, ricompare alla prossima apertura dell'app)
  if (COACHING() && ME.coaching.checkDue && parts[0] !== 'play' && !document.querySelector('.checksheet')) { let later = false; try { later = sessionStorage.getItem('checkLater') === '1'; } catch {} if (!later) setTimeout(checkSheet, 300); }
  if (parts[0] === 'abbonati') return STORE ? (location.hash = '#/') : plansView();
  // prova finita ma è entrato dall'app Android: il server gli riapre una settimana (una volta), quindi ricontrolla prima del paywall
  if (!hasAccessNow() && ANDROIDAPP && !ME.androidWeek && !route.aw) { route.aw = 1; await refreshMe(); if (hasAccessNow()) { progCache.clear(); toast('Ti ho regalato un\'altra settimana con l\'app Android 💪'); } }
  if (!hasAccessNow()) { progCache.clear(); return paywallView(); } // prova finita o scaduto: solo la schermata per abbonarsi
  try {
    if (parts[0] === 'rebuild' && !COACHING()) return await rebuildRoute(parts.slice(1));
    if (parts[0] === 'kbf' && !COACHING()) return await kbfRoute(parts.slice(1));
    if (parts[0] === 'train') return await trainView();
    if (parts[0] === 'tutorials') return await tutorialsView(decodeURIComponent(parts[1] || ''));
    if (parts[0] === 'tutorial' && parts[1]) return await tutorialView(parts[1]);
    if (parts[0] === 'community') return await communityView(parts[1] || 'chat', parts[2]);
    if (parts[0] === 'chat' && parts[1]) return await chatView(parts[1]);
    if (parts[0] === 'p' && parts[1]) return await programView(parts[1]);
    if (parts[0] === 'w' && parts[2]) return await workoutView(parts[1], parts[2]);
    if (parts[0] === 'play' && parts[2]) return await playView(parts[1], parts[2]);
    if (parts[0] === 'progress') return progressView(parts[1], parts[2]);
    if (parts[0] === 'food' && parts[1] === 'ricette' && ME.recipes) return await recipesView(decodeURIComponent(parts[2] || ''), decodeURIComponent(parts[3] || ''));
    if (parts[0] === 'food' && parts[1] === 'ricetta' && ME.recipes) return await recipeView(parts[2], decodeURIComponent(parts[3] || ''));
    if (parts[0] === 'food' && parts[1] === 'test') return calTestView();
    if (parts[0] === 'food' && parts[1] === 'macro') { foodView(); return document.getElementById('mymac')?.scrollIntoView({ block: 'start' }); }
    if (parts[0] === 'food') return foodView(parts[1]);
    if (parts[0] === 'profile') return profileView();
    if (parts[0] === 'invita') return await invRoute(parts.slice(1));
    return await homeView();
  } catch (e) { if (!e.paywall) fail(e); }
}

// ---- accesso -----------------------------------------------------------------
// landing = arrivato dal link della prova (#/prova, pubblicità): sotto il modulo coach, cosa c'è dentro, schermate
function authView(mode, trial = false, landing = false) {
  const reg = mode === 'register';
  const days = Number(SETTINGS.trialDays) || 7;
  landing = landing && reg && trial && SETTINGS.trialEnabled;
  const tm = SETTINGS.provaTestimonial || {}; // testimonianza vera: compare solo quando c'è il testo
  const coachCard = ls.get('coachInvite', '') ? `<div class="card trialcard" style="margin-bottom:12px"><b>🏋️ Coaching online con Alessio</b><div class="muted small">${reg ? 'Crea il tuo account' : 'Accedi'} con la tua email: entri subito nella tua area coaching. Hai già un account? <a href="#/login">Accedi</a>.</div></div>` : '';
  const trialCard = coachCard || (trial && SETTINGS.trialEnabled ? `<div class="card trialcard" style="margin-bottom:12px"><b>Settimana di prova gratuita</b><div class="muted small">${reg ? 'Crea il tuo account' : 'Accedi'} e hai ${days} giorni di allenamenti gratis, senza pagamento.</div></div>` : '');
  const form = `<form class="card form">
      <div class="h2" style="margin-top:0">${reg ? 'Crea il tuo account' : 'Accedi'}</div>
      ${reg ? '<label>Nome<input name="name" autocomplete="given-name" autocapitalize="words" enterkeyhint="next" required></label>' : ''}
      <label>Email<input name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next" required></label>
      <label>Password<input name="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" minlength="6" enterkeyhint="go" required></label>
      ${reg && (SETTINGS.referral || rif()) ? `<details class="rifbox" ${rif() ? 'open' : ''}><summary>Hai un codice amico?</summary><label><input name="rif" value="${esc(rif())}" maxlength="20" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" aria-label="Codice amico" placeholder="es. MARCO"></label><div class="muted small" id="rifwho"></div></details>` : ''}
      <button class="btn primary block">${landing ? 'Inizia la prova gratis' : reg ? 'Iscriviti' : 'Entra'}</button>
      ${landing ? `<div class="muted small" style="text-align:center">Nessuna carta di credito. Alla fine dei ${days} giorni non paghi niente in automatico.</div>` : ''}
    </form>`;
  // pagina della prova (pubblicità): saluto con foto, schermate dell'app, modulo, poi il resto
  $app.innerHTML = landing ? `<div class="wrap auth lpage"><div class="landing">
      <div class="card lcoach"><img src="/img/coach.webp" alt="Alessio" width="320" height="480">
        <div>Sono <b>Alessio</b>, coach di kettlebell e calisthenics. Ti preparo io l'allenamento di ogni giorno: tu apri l'app e ti alleni, a casa o al parco.</div></div>
      <div class="lshots">${[['oggi', 'Oggi: il tuo allenamento del giorno'], ['player', 'Il video di ogni esercizio con il timer'], ['programmi', 'I programmi']].map(([f, a]) => `<img src="/img/prova-${f}.webp" alt="${a}" width="480" height="1039" decoding="async">`).join('')}</div>
      <div>${trialCard}${form}</div>
      <div class="h2">Cosa trovi dentro</div>
      <div class="card lfeat">
        <div><span>📅</span><b>Allenamento del giorno già pronto (30-45 minuti)</b></div>
        <div><span>🎥</span><b>Video di ogni esercizio, per farlo bene</b></div>
        <div><span>💬</span><b>Community con gli altri iscritti, e ci sono anch'io</b></div></div>
      ${tm.text ? `<div class="card ltesti">${tm.photo ? `<img src="${esc(tm.photo)}" alt="" width="56" height="56" loading="lazy">` : ''}<div><div>“${esc(tm.text)}”</div>${tm.name ? `<div class="muted small" style="margin-top:6px">${esc(tm.name)}</div>` : ''}</div></div>` : ''}
      <button class="btn primary block" id="lgo" type="button">Inizia la prova gratis</button>
      <img class="lsign" src="/img/uncoach.webp" alt="UN-COACH" width="150" height="114" loading="lazy">
    </div>
    <div class="muted small" style="text-align:center;margin-top:16px">Hai già un account? <a href="#/login">Accedi</a></div></div>`
    : `<div class="wrap auth">${brand(34)}<div class="muted" style="margin:6px 0 26px">${esc(SETTINGS.tagline || '')}</div>
    ${trialCard}${form}
    ${reg ? '' : '<div class="small" style="text-align:center;margin-top:14px"><a href="#/forgot">Password dimenticata?</a></div>'}
    <div class="muted small" style="text-align:center;margin-top:16px">${reg ? 'Hai già un account? <a href="#/login">Accedi</a>' : 'Non hai un account? <a href="#/register">Iscriviti</a>'}</div></div>`;
  $app.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (reg) f.source = ls.get('src', null);
    if (reg && adOk()) { const q = new URLSearchParams(location.search), fbclid = q.get('fbclid') || ''; f.adConsent = { fbp: fbCookie('_fbp'), fbc: fbCookie('_fbc') || (fbclid ? `fb.1.${Date.now()}.${fbclid}` : '') }; }
    try { ME = await api(`/api/auth/${reg ? 'register' : 'login'}`, 'POST', f); if (reg) { pixel('CompleteRegistration', `CompleteRegistration-${ME.id}`); if (ME.trial) pixel('StartTrial', `StartTrial-${ME.id}`); } location.hash = '#/'; } catch (err) { toast(err.message, true); }
  };
  const ri = $app.querySelector('[name=rif]'), rw = document.getElementById('rifwho');
  if (ri) { const chk = async () => { const c = ri.value.trim(); if (!c) return (rw.textContent = ''); const x = await fetch('/api/ref/' + encodeURIComponent(c)).then((r) => r.json()).catch(() => ({})); if (ri.value.trim() === c) rw.textContent = x.name ? `✓ Ti ha invitato ${x.name}` : 'Codice non trovato: puoi iscriverti lo stesso'; }; ri.onchange = chk; chk(); }
  const go = document.getElementById('lgo');
  if (go) go.onclick = () => { const n = $app.querySelector('input[name=name]'); n.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => n.focus({ preventScroll: true }), 350); };
}

function forgotView() {
  $app.innerHTML = `<div class="wrap auth">${brand(34)}
    <form class="card form" style="margin-top:26px">
      <div class="h2" style="margin-top:0">Password dimenticata</div>
      <div class="muted small">Scrivi l'email con cui ti sei iscritto: ti mandiamo un link per sceglierne una nuova.</div>
      <label>Email<input name="email" type="email" autocomplete="email" required></label>
      <button class="btn primary block">Mandami il link</button>
    </form>
    <div class="muted small" style="text-align:center;margin-top:16px"><a href="#/login">Torna ad accedere</a></div></div>`;
  $app.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    const email = new FormData(e.target).get('email');
    try { await api('/api/auth/forgot', 'POST', { email }); } catch { /* la risposta è sempre la stessa */ }
    e.target.outerHTML = `<div class="card"><div class="h2" style="margin-top:0">Controlla la tua email 📬</div><div class="muted">Se <b>${esc(email)}</b> è iscritta, tra un minuto ti arriva il link per la nuova password (guarda anche nello spam). Il link vale 1 ora.</div>
      ${SETTINGS.supportEmail ? `<div class="muted small" style="margin-top:10px">Non arriva? Scrivi a <b>${esc(SETTINGS.supportEmail)}</b></div>` : ''}</div>`;
  };
}
function resetView(token) {
  $app.innerHTML = `<div class="wrap auth">${brand(34)}
    <form class="card form" style="margin-top:26px">
      <div class="h2" style="margin-top:0">Nuova password</div>
      <label>Nuova password<input name="password" type="password" autocomplete="new-password" minlength="6" required></label>
      <label>Ripetila<input name="password2" type="password" autocomplete="new-password" minlength="6" required></label>
      <button class="btn primary block">Salva e entra</button>
    </form></div>`;
  $app.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (f.password !== f.password2) return toast('Le due password non coincidono', true);
    try { ME = await api('/api/auth/reset', 'POST', { token, password: f.password }); toast('Password cambiata: bentornato!'); location.hash = '#/'; } catch (err) { toast(err.message, true); }
  };
}

// ---- utilità su programmi e calendario -------------------------------------------
const doneDates = () => new Set(ME.history.map((h) => iso(new Date(h.date))));
function weekDays(offset = 0) {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  const monday = new Date(d.getTime() - ((d.getDay() + 6) % 7) * DAY + offset * 7 * DAY);
  return Array.from({ length: 7 }, (_, i) => new Date(monday.getTime() + i * DAY));
}
// fasi (p.stages = settimane di ogni fase): "week" degli allenamenti = numero della fase
const stagesOf = (p) => (Array.isArray(p.stages) ? p.stages.map(Number).filter((n) => n > 0) : []);
function stageOf(p, week) { const st = stagesOf(p); let end = 0; for (let i = 0; i < st.length; i++) { end += st[i]; if (week <= end) return i + 1; } return st.length || week; }
const stageRange = (p, k) => { const st = stagesOf(p), a = 1 + st.slice(0, k - 1).reduce((x, y) => x + y, 0); return [a, a + (st[k - 1] || 1) - 1]; };
// fase (o settimana) in corso: nei cicli dalla data, negli altri l'ultima sbloccata
const curUnit = (p) => { const cw = cycleWeek(p); if (cw) return stagesOf(p).length ? stageOf(p, cw) : cw; return stagesOf(p).length ? Math.max(0, ...p.workouts.filter((w) => !w.locked).map((w) => Number(w.week) || 0)) : 0; };
// settimana in corso del ciclo, mai oltre le settimane del programma né oltre l'ultima che ha allenamenti (cicli allungati)
const cycleWeek = (p) => {
  if (p.kind !== 'cycle' || !p.startDate) return 0;
  let w = Math.floor((Date.now() - new Date(p.startDate).getTime()) / (7 * DAY)) + 1;
  if (Number(p.weeks) > 0) w = Math.min(w, Number(p.weeks));
  if (p.workouts?.length && !stagesOf(p).length) w = Math.min(w, Math.max(1, ...p.workouts.map((x) => Number(x.week) || 1)));
  return Math.max(1, w);
};
function sortPrograms(list) {
  const t = todayIso();
  const current = list.filter((p) => p.kind === 'cycle' && p.startDate <= t && (!p.endDate || p.endDate > t));
  const past = list.filter((p) => p.kind === 'cycle' && p.endDate && p.endDate <= t).sort((a, b) => b.startDate.localeCompare(a.startDate));
  const base = list.filter((p) => p.kind !== 'cycle');
  return { current, past, base };
}
async function activeProgram(list) {
  const { current, base } = sortPrograms(list);
  const id = list.some((p) => p.id === ME.activeProgramId) ? ME.activeProgramId : (current[0] || base[0])?.id;
  return id ? getProgram(id) : null;
}
// Il prossimo allenamento: nei cicli quello della settimana corrente non ancora fatto, altrimenti il primo che hai fatto meno volte.
function nextWorkout(p) {
  const counts = new Map();
  for (const h of ME.history) if (h.programId === p.id) counts.set(h.workoutId, (counts.get(h.workoutId) || 0) + 1);
  let pool = p.workouts.filter((w) => !w.locked);
  const wk = curUnit(p);
  if (wk) {
    const thisWeek = p.workouts.filter((w) => Number(w.week) === wk && !w.locked);
    if (thisWeek.length) pool = thisWeek;
  }
  // gli allenamenti opzionali non vengono proposti in "Oggi" (si possono sempre fare dalla pagina del programma)
  const main = pool.filter((w) => !w.optional);
  if (main.length) pool = main;
  return pool.slice().sort((a, b) => (counts.get(a.id) || 0) - (counts.get(b.id) || 0))[0];
}
// attrezzatura: cosa serve a un programma e cosa ha il membro (dal questionario)
const EQ_LABEL = { kb1: '1 kettlebell', kb2: '2 kettlebell', trx: 'TRX', bar: 'Sbarra / parallele', band: 'Elastici', club: 'Clava', bw: 'Corpo libero' };
const CAT_LABEL = { unmethod: 'UN METHOD', strength: 'Plugin Strength', finisher: 'Plugin Finisher', kettlebell: 'Kettlebell', trx: 'TRX', calisthenics: 'Calisthenics', quick: '20 Minuti Training' };
const CAT_SUB = { unmethod: 'Protocolli da 20 minuti a 4 livelli: scegli il tuo e ripetili quando vuoi', strength: '15 minuti di forza da aggiungere al tuo protocollo, prima dell\'allenamento o in giorni separati', finisher: '5-10 minuti per chiudere l\'allenamento', quick: 'Poco tempo? 20 minuti e hai fatto: veloci, intensi, ovunque' };
const myEquip = () => ME.quiz?.equipment || null;
function canDo(p, eq = myEquip()) {
  if (!eq) return true; // senza questionario si vede tutto
  return (p.equipment || []).every((x) => x === 'bw' || (x === 'kb1' ? eq.includes('kb1') || eq.includes('kb2') : eq.includes(x)));
}
const equipPill = (p) => ((p.equipment || []).length ? `<span class="pill">${p.equipment.map((x) => EQ_LABEL[x] || x).join(' + ')}</span>` : '');
function programCard(p, extra = '') {
  return `<a class="prog" href="#/p/${p.id}">
    <div class="cover" style="${p.cover ? `background-image:url('${esc(p.cover)}')` : ''}"></div>
    <div class="body"><div class="row"><span class="pill accent">${esc(p.level)}</span>${p.weeks ? `<span class="pill">${esc(p.weeks)} settimane</span>` : ''}${equipPill(p)}${extra}</div>
      <div class="title">${esc(p.title)}</div><div class="muted small">${esc(p.subtitle || '')}</div></div></a>`;
}

// ---- oggi --------------------------------------------------------------------
async function homeView() {
  const [list, board] = await Promise.all([api('/api/programs'), api('/api/board')]);
  const prog = await activeProgram(list);
  const nw = prog && nextWorkout(prog);
  const days = weekDays();
  const done = doneDates();
  const plan = ME.profile.trainingDays || [];
  const t = todayIso();
  const doneThisWeek = days.filter((d) => done.has(iso(d))).length;
  const memberDays = Math.floor((Date.now() - new Date(ME.joined).getTime()) / DAY) + 1;

  page('home', `
    <div class="topbar">${brand(24)}<span class="row" style="gap:8px"><span class="pill">Membro da ${memberDays} ${memberDays === 1 ? 'giorno' : 'giorni'}</span>${meAvatar()}</span></div>
    <div class="h1">Ciao <em>${esc(ME.name.split(' ')[0])}</em></div>
    ${welcomeSrc() && ME.welcomeSeen !== welcomeSrc() ? `<div class="card welcome" id="welcome"><button class="wplay" data-wplay>▶</button><div style="flex:1" data-wplay><b>${esc(SETTINGS.welcomeTitle || 'Guarda il video di benvenuto')}</b><div class="muted small">Come funziona l'app, in poco più di un minuto</div></div><button class="icon" id="wclose" aria-label="Non mostrare più">✕</button></div>` : ''}
    <div id="coachcard"></div>
    <div class="card">
      <div class="row between"><b>La tua settimana</b><span class="muted small">${doneThisWeek}/${plan.length || '–'} allenamenti</span></div>
      <div class="week">${days.map((d) => {
        const k = iso(d), wd = d.getDay();
        const cls = [done.has(k) ? 'done' : '', plan.includes(wd) ? 'plan' : '', k === t ? 'today' : '', k < t && k >= ME.joined && plan.includes(wd) && !done.has(k) ? 'miss' : ''].join(' ');
        return `<div class="day ${cls}"><span>${WD[wd].slice(0, 1)}</span><b>${d.getDate()}</b><u></u></div>`;
      }).join('')}</div>
      <div class="muted small">Cerchio arancione = giorno di allenamento, pieno = fatto, rosso = saltato. Li cambi dal profilo.</div>
    </div>
    ${ME.activeProgramId === 'rebuild' && !COACHING() ? '<div id="rbnext"></div>' : ME.activeProgramId === 'kbf' && !COACHING() ? '<div id="kbnext"></div>' : nw ? `<div class="card next-wo"><div class="lab">Il tuo prossimo allenamento</div>
      <div class="t">${esc(nw.title)}</div><div class="muted small">${esc(prog.title)}${cycleWeek(prog) ? ` · settimana ${cycleWeek(prog)} di ${prog.weeks}` : ''} · ~${Math.round(estimateSeconds(nw) / 60)} min</div>
      <a class="btn primary block" style="margin-top:12px" href="#/w/${prog.id}/${nw.id}">▶ Vai all'allenamento</a></div>`
      : '<div class="card muted">Nessun programma disponibile per ora.</div>'}
    <div id="stepscard"></div>
    <div id="andask"></div><div id="pushask"></div>
    ${board.challenges.length ? `<div class="h2">Challenge</div>${board.challenges.map(challengeCard).join('')}` : ''}
    ${board.tips.length ? `<div class="h2">Consigli</div>${board.tips.map((tp) => `<div class="card tip">${embedUrl(tp.videoUrl) ? `<div class="tvid"><iframe src="${esc(embedUrl(tp.videoUrl))}" allow="encrypted-media; fullscreen" allowfullscreen loading="lazy" title="${esc(tp.title)}"></iframe></div>` : tp.image ? `<img src="${esc(tp.image)}" alt="">` : ''}<b>${esc(tp.title)}</b><div class="muted">${esc(tp.text).replace(/\n/g, '<br>')}</div></div>`).join('')}` : ''}
  `);
  $app.querySelectorAll('[data-ch]').forEach((el) => el.addEventListener('click', onChallenge));
  $app.querySelectorAll('[data-wplay]').forEach((el) => { el.onclick = () => welcomePlayer(); });
  pushAsk(document.getElementById('pushask'));
  androidAsk(document.getElementById('andask'));
  stepsCard(document.getElementById('stepscard'));
  if (document.getElementById('rbnext')) rbHomeCard(document.getElementById('rbnext'));
  if (document.getElementById('kbnext')) kbfHomeCard(document.getElementById('kbnext'));
  // il server usa il prossimo allenamento per il promemoria del mattino
  if (nw && !['rebuild', 'kbf'].includes(ME.activeProgramId) && ME.id !== 'admin-preview' && ls.get('nextWo', '') !== nw.title + prog.id) api('/api/me/next', 'PUT', { title: nw.title, program: prog.title }).then(() => ls.set('nextWo', nw.title + prog.id)).catch(() => {});
  coachInfo().then((c) => { const el = document.getElementById('coachcard'); if (el && c.coach) el.innerHTML = `<a class="card coachmsg" href="#/chat/${c.coachRoom}"><span class="cm-ico">💬</span><div style="flex:1"><b>Alessio ti ha scritto</b><div class="muted small">${c.coach === 1 ? 'Hai un messaggio nuovo' : `Hai ${c.coach} messaggi nuovi`}: tocca per leggere</div></div><span class="badge">${c.coach}</span></a>`; });
  const wc = document.getElementById('wclose');
  if (wc) wc.onclick = () => welcomeDone();
  if (!COACHING() && SETTINGS.quiz !== false && !ME.seen?.quiz && ME.id !== 'admin-preview' && !document.querySelector('.quizsheet')) quizSheet(list);
}

// ---- questionario del primo accesso: 5 domande, poi il programma consigliato -------------
function quizRecommend(a, list) {
  const all = sortPrograms(list), eq = a.equipment || [];
  const current = all.current.filter((p) => canDo(p, eq)), base = all.base.filter((p) => canDo(p, eq) && (p.category || 'kettlebell') === 'kettlebell');
  const vol = (n) => base.find((p) => new RegExp(`(V|Vol|Volume)\\.?\\s*${n}\\b`, 'i').test(p.title)) || base[n - 1] || base[0];
  const two = eq.includes('kb2'), one = two || eq.includes('kb1');
  const exp = { '2y': 3, '1y': 2 }[a.since] || 1, lvl = { beg: 1, mid: 2, adv: 3 }[a.level] || 1;
  const score = Math.min(exp, lvl) + (lvl > exp ? 0.5 : 0);
  if (score >= 2 && current[0]) return { p: current[0], why: `Hai due kettlebell e ti alleni già da un po': il <b>programma del mese</b> ha allenamenti nuovi ogni settimana ed è pensato proprio per chi è intermedio o avanzato.` };
  if (one) {
    const n = score >= 3 ? 3 : score >= 2 ? 2 : 1;
    return { p: vol(n), why: n === 1 ? 'Parti da <b>Kettlebell Volume 1</b>: impari bene la tecnica con un kettlebell solo e cresci passo dopo passo, poi passi al 2 e al 3.'
      : `Con la tua esperienza puoi partire da <b>Kettlebell Volume ${n}</b>${two ? '' : ': ti basta un kettlebell'}. ${two ? 'Quando ti senti pronto passa al programma del mese.' : 'Se un domani prendi il secondo kettlebell, potrai passare al programma del mese.'}` };
  }
  const bw = all.base.find((p) => canDo(p, eq) && (p.equipment || []).length && !(p.equipment || []).some((x) => x.startsWith('kb')));
  if (bw) return { p: bw, why: `Con l'attrezzatura che hai puoi partire da <b>${esc(bw.title)}</b>.` };
  return { p: all.base[0], why: 'Per allenarti con i programmi dell\'app ti serve <b>almeno un kettlebell</b> (presto arrivano anche i programmi con il TRX). Intanto ti consiglio di partire da <b>Kettlebell Volume 1</b>.' };
}
// ---- coaching online: check ogni 2 settimane (le risposte arrivano ad Alessio nella chat Coach) ------------------
function checkSheet() {
  const m = document.createElement('div');
  m.className = 'tutmodal introsheet quizsheet checksheet';
  const scale = (k, lab, lo, hi) => `<div class="qlab">${lab}</div><div class="qchips">${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="qchip" data-k="${k}" data-v="${n}">${n}</button>`).join('')}</div><div class="muted small" style="display:flex;justify-content:space-between;margin-top:4px"><span>${lo}</span><span>${hi}</span></div>`;
  const chips = (k, lab, opts) => `<div class="qlab">${lab}</div><div class="qchips">${opts.map((o) => `<button type="button" class="qchip" data-k="${k}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
  const txt = (k, lab, ph) => `<div class="qlab">${lab}</div><textarea class="ckin" data-t="${k}" rows="2" placeholder="${esc(ph)}"></textarea>`;
  m.innerHTML = `<div class="sc-box" style="width:100%;max-width:480px">
    <div class="h1" style="font-size:24px;margin-top:0">📋 Il tuo <em>check</em></div>
    <div class="muted">Sono passate 2 settimane: raccontami come è andata. Ci vogliono 2 minuti e mi serve per sistemarti la scheda.</div>
    <div class="qlab">Peso di oggi (kg)</div><input class="ckin" data-t="weight" inputmode="decimal" placeholder="es. 78,5">
    ${chips('workouts', 'Quanti allenamenti hai fatto in queste 2 settimane?', ['0-2', '3-4', '5-6', '7-8', 'Più di 8'])}
    ${chips('program', 'Sei riuscito a seguire la scheda?', ['Sempre', 'Quasi sempre', 'A metà', 'Poco'])}
    ${scale('food', 'Alimentazione: quanto hai seguito il piano?', 'Per niente', 'Alla perfezione')}
    ${scale('energy', 'Energia durante il giorno', 'Scarico', 'A mille')}
    ${scale('sleep', 'Qualità del sonno', 'Pessima', 'Ottima')}
    ${scale('stress', 'Stress', 'Tranquillo', 'Altissimo')}
    ${txt('pain', 'Dolori o fastidi?', 'es. spalla destra sul press, niente…')}
    ${txt('good', 'Cosa è andato bene?', 'es. più ripetizioni nello swing')}
    ${txt('hard', 'Cosa è stato difficile?', 'es. trovare il tempo il weekend')}
    <div class="qlab">Foto (facoltative: fronte, lato, dietro)</div><label class="btn block" id="ckphl">📷 Aggiungi foto<input type="file" accept="image/*" multiple id="ckph" hidden></label><div class="muted small" id="ckphn"></div>
    ${txt('note', 'Domande o note per Alessio', 'Scrivi qui quello che vuoi')}
    <button class="btn primary block" id="cksend" style="margin-top:16px">Invia il check ad Alessio</button>
    <button class="btn block" id="cklater" style="margin-top:8px">Più tardi</button></div>`;
  const a = {}; let photos = [];
  m.querySelectorAll('.qchip').forEach((b) => (b.onclick = () => { a[b.dataset.k] = b.dataset.v; m.querySelectorAll(`.qchip[data-k="${b.dataset.k}"]`).forEach((x) => x.classList.toggle('on', x === b)); }));
  m.querySelector('#ckph').onchange = async (e) => {
    const files = [...e.target.files].slice(0, 3 - photos.length); e.target.value = '';
    for (const f of files) {
      try { const fd = new FormData(); fd.append('file', await shrinkPhoto(f), 'foto.jpg'); fd.append('kind', 'check'); photos.push((await api('/api/me/photos', 'POST', fd)).file); } catch (err) { toast(err.message, true); }
    }
    m.querySelector('#ckphn').textContent = photos.length ? `${photos.length} foto caricate ✓ (le trovi anche in Progressi)` : '';
  };
  m.querySelector('#cklater').onclick = () => { try { sessionStorage.setItem('checkLater', '1'); } catch {} m.remove(); };
  m.querySelector('#cksend').onclick = async (e) => {
    m.querySelectorAll('[data-t]').forEach((x) => { if (x.value.trim()) a[x.dataset.t] = x.value.trim(); });
    if (Object.keys(a).length < 3) return toast('Rispondi almeno a qualche domanda 🙂', true);
    e.target.disabled = true;
    try { ME = await api('/api/me/check', 'POST', { ...a, photos }); m.remove(); toast('Check inviato ad Alessio, grazie! 💪'); route(); } catch (err) { toast(err.message, true); e.target.disabled = false; }
  };
  document.body.append(m);
}
function quizSheet(list) {
  const a = { equipment: [] };
  const m = document.createElement('div');
  m.className = 'tutmodal introsheet quizsheet';
  const chips = (k, opts, multi) => `<div class="qchips">${opts.map(([v, l]) => `<button type="button" class="qchip ${(multi ? a[k].includes(v) : a[k] === v) ? 'on' : ''}" data-k="${k}" data-v="${v}" ${multi ? 'data-multi' : ''}>${l}</button>`).join('')}</div>`;
  const steps = [
    () => `<div class="h1" style="font-size:24px;margin-top:0">Ciao ${esc((ME.name || '').split(' ')[0])}! <em>Due domande</em></div>
      <div class="muted">Così ti consiglio da quale programma partire. Ci vuole un minuto.</div>
      <div class="qlab">Su di te</div>
      <div class="qgrid"><label>Età<input type="number" inputmode="numeric" id="q_age" value="${a.age || ''}" placeholder="anni"></label>
        <label>Peso<input type="number" inputmode="decimal" id="q_kg" value="${a.kg || ''}" placeholder="kg"></label>
        <label>Altezza<input type="number" inputmode="numeric" id="q_h" value="${a.heightCm || ''}" placeholder="cm"></label></div>
      ${chips('sex', [['m', 'Uomo'], ['f', 'Donna']])}`,
    () => `<div class="qlab">Che attrezzatura hai?</div><div class="muted small">Puoi sceglierne più di una</div>
      ${chips('equipment', [['kb1', '🏋️ 1 kettlebell'], ['kb2', '🏋️🏋️ 2 o più kettlebell'], ['trx', 'TRX'], ['bar', 'Sbarra / parallele'], ['band', 'Elastici'], ['none', 'Niente per ora']], true)}`,
    () => `<div class="qlab">Da quanto ti alleni?</div>
      ${chips('since', [['0', 'Non mi alleno / sono fermo da tanto'], ['6m', 'Da meno di 6 mesi'], ['1y', 'Da 6 mesi a 2 anni'], ['2y', 'Da più di 2 anni']])}
      <div class="qlab">Come ti definiresti?</div>
      ${chips('level', [['beg', 'Principiante'], ['mid', 'Intermedio'], ['adv', 'Avanzato']])}`,
    () => `<div class="qlab">Quante volte a settimana vuoi allenarti?</div>
      ${chips('days', [[2, '2'], [3, '3'], [4, '4'], [5, '5 o più']])}`,
    () => { const r = quizRecommend(a, list); a.rec = r.p?.id || '';
      return `<div class="h1" style="font-size:24px;margin-top:0">Il mio <em>consiglio</em> per te</div>
      ${r.p ? `<div class="intro-opt"><b>${esc(r.p.title)}</b><div class="muted">${r.why}</div></div>` : ''}
      <div class="muted small" style="margin-top:10px">È un consiglio per partire: se preferisci puoi iniziare con un altro programma, li trovi tutti in Allenamenti.</div>`; },
  ];
  let i = 0;
  const finish = async (go) => {
    const age = Number(a.age) || '', kg = Number(String(a.kg || '').replace(',', '.')) || '';
    try { Object.assign(ME, await api('/api/me/quiz', 'PUT', { ...a, age, kg, days: a.days === 5 ? 5 : a.days })); } catch {}
    if (go && a.rec) { try { Object.assign(ME, await api('/api/me', 'PUT', { activeProgramId: a.rec })); } catch {} }
    m.remove();
    location.hash = go && a.rec ? `#/p/${a.rec}` : '#/train';
  };
  const draw = () => {
    const last = i === steps.length - 1;
    m.innerHTML = `<div class="sc-box"><div class="qdots">${steps.map((_, k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('')}</div>${steps[i]()}
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:16px">
        ${last ? `<button class="btn primary" style="flex:1" data-go>Inizio con questo</button><button class="btn" style="flex:1" data-mine>Scelgo io</button>`
          : `${i ? '<button class="btn" data-back>‹</button>' : ''}<button class="btn primary" style="flex:1" data-next>Avanti</button>`}</div>
      ${i === 0 ? '<button class="qskip" data-skip>Salta il questionario</button>' : ''}</div>`;
  };
  const readInputs = () => { const v = (id) => m.querySelector(id)?.value; if (m.querySelector('#q_age')) { a.age = v('#q_age'); a.kg = v('#q_kg'); a.heightCm = v('#q_h'); } };
  m.addEventListener('click', (e) => {
    const c = e.target.closest('.qchip');
    if (c) { readInputs(); const k = c.dataset.k, val = isNaN(c.dataset.v) ? c.dataset.v : Number(c.dataset.v);
      if (c.hasAttribute('data-multi')) { a[k] = a[k].includes(val) ? a[k].filter((x) => x !== val) : [...a[k].filter((x) => val === 'none' ? false : x !== 'none'), val]; } else a[k] = val;
      return draw(); }
    if (e.target.closest('[data-next]')) { readInputs(); i++; return draw(); }
    if (e.target.closest('[data-back]')) { readInputs(); i--; return draw(); }
    if (e.target.closest('[data-go]')) return finish(true);
    if (e.target.closest('[data-mine]')) return finish(false);
    if (e.target.closest('[data-skip]')) { m.remove(); api('/api/me/seen', 'POST', { key: 'quiz' }).catch(() => {}); ME.seen = { ...(ME.seen || {}), quiz: true }; }
  });
  draw();
  document.body.append(m);
}

function challengeCard(c) {
  const logs = ME.challengeLogs[c.id] || {};
  const t = todayIso();
  const v = logs[t] || 0;
  const target = Number(c.dailyTarget) || 1;
  const daysOk = Object.values(logs).filter((x) => x >= target).length;
  const steps = target >= 1000 ? [500, 1000, 2000] : target >= 50 ? [5, 10, 25] : [1, 5, 10];
  const last7 = weekDays().map((d) => iso(d));
  return `<div class="card ch"><div class="row between"><b>${esc(c.title)}</b><span class="pill accent">${daysOk} ${daysOk === 1 ? 'giorno' : 'giorni'} completati</span></div>
    ${c.description ? `<div class="muted small">${esc(c.description)}</div>` : ''}
    <div class="chval"><b>${v.toLocaleString('it-IT')}</b><span class="muted"> / ${target.toLocaleString('it-IT')} ${esc(c.unit)} oggi</span></div>
    <div class="meter"><i style="width:${Math.min(100, (v / target) * 100)}%"></i></div>
    <div class="row">${steps.map((n) => `<button class="sbtn" data-ch="${c.id}" data-add="${n}">+${n.toLocaleString('it-IT')}</button>`).join('')}
      <button class="sbtn" data-ch="${c.id}" data-set="1">Scrivi…</button>${v ? `<button class="sbtn ghost" data-ch="${c.id}" data-add="-${steps[0]}">−${steps[0]}</button>` : ''}</div>
    <div class="dots">${last7.map((k) => `<i class="${(logs[k] || 0) >= target ? 'ok' : logs[k] ? 'part' : ''}" title="${k}"></i>`).join('')}</div></div>`;
}
async function onChallenge(e) {
  const b = e.currentTarget, id = b.dataset.ch;
  const t = todayIso();
  const cur = (ME.challengeLogs[id] || {})[t] || 0;
  let value = cur + Number(b.dataset.add || 0);
  if (b.dataset.set) { const x = prompt('Quanto hai fatto oggi?', cur); if (x === null) return; value = Number(String(x).replace(',', '.')) || 0; }
  try { ME.challengeLogs[id] = await api(`/api/me/challenge/${id}`, 'PUT', { date: t, value: Math.max(0, value) }); homeView(); } catch (err) { toast(err.message, true); }
}

// ---- allenamenti ---------------------------------------------------------------
async function trainView() {
  const list = await api('/api/programs');
  if (COACHING()) return page('train', `<div class="h1">La tua <em>scheda</em></div>${trainTabs('programs')}
    ${list.length ? list.map((p) => `<a class="card schedacard" href="#/p/${p.id}"><span class="pill ok">Coaching online</span><div class="h2" style="margin:10px 0 4px">${esc(p.title)}</div>
      <div class="muted small">${p.workoutCount} allenament${p.workoutCount === 1 ? 'o' : 'i'}${p.weeks ? ` · ${esc(p.weeks)} settimane` : ''}</div>${p.description ? `<div class="muted small" style="margin-top:6px">${esc(shortDesc(p.description))}</div>` : ''}<div class="go">Apri la scheda ›</div></a>`).join('')
      : '<div class="card"><b>Alessio sta preparando la tua scheda 💪</b><div class="muted small" style="margin-top:4px">Appena è pronta la trovi qui. Intanto scrivigli nella chat Coach per qualsiasi cosa.</div></div>'}`);
  const { current, past, base } = sortPrograms(list);
  const [rbCard, kbCard] = await Promise.all([rbTrainCard(), kbfTrainCard()]); // REBUILD (dal 1° gennaio 2027; prima solo in anteprima per Alessio)
  const mine = (p) => (p.id === (ME.activeProgramId || (current[0] || base[0])?.id) ? '<span class="pill ok">Il tuo programma</span>' : '');
  // programmi fissi raggruppati per attrezzo; quelli che chiedono un attrezzo che il membro non ha finiscono in fondo
  const ok = base.filter((p) => canDo(p)), other = base.filter((p) => !canDo(p));
  // un programma sta nella sua categoria e anche in quelle scelte in "Mostra anche in" (alsoIn)
  const inCat = (p, c) => (p.category || 'kettlebell') === c || (p.alsoIn || []).includes(c);
  const cats = Object.keys(CAT_LABEL).filter((c) => ok.some((p) => inCat(p, c)));
  const curOk = current.filter((p) => canDo(p)), curOther = current.filter((p) => !canDo(p));
  // ogni sezione è una riga che scorre di lato, così anche con tanti programmi la pagina resta corta
  const row = (cards) => `<div class="hscroll">${cards.join('')}</div>`;
  const monthCard = (p) => programCard(p, `<span class="pill">Settimana ${cycleWeek(p)} di ${p.weeks}</span>${mine(p)}`);
  const paths = [kbCard, rbCard].filter(Boolean); // percorsi lunghi, dal più facile: FOUNDATIONS (quando esce), poi REBUILD
  page('train', `<div class="h1">Allena<em>menti</em></div>${trainTabs('programs')}
    ${paths.length ? `<div class="h2 rowhead">Programmi principali${paths.length > 1 ? `<span class="muted small">${paths.length} programmi · scorri →</span>` : ''}</div><div class="muted small" style="margin:-6px 0 10px">Kettlebell + corpo libero. Percorsi lunghi, da seguire dall'inizio alla fine</div>${row(paths)}` : ''}
    ${curOk.length ? `<div class="h2">Programma del mese</div><div class="muted small" style="margin:-6px 0 10px">Allenamenti nuovi ogni settimana, per intermedi e avanzati</div>${row(curOk.map(monthCard))}` : ''}
    ${cats.map((c) => { const ps = ok.filter((p) => inCat(p, c)); return `<div class="h2 rowhead">${CAT_LABEL[c]}${ps.length > 1 ? `<span class="muted small">${ps.length} programmi · scorri →</span>` : ''}</div>${CAT_SUB[c] ? `<div class="muted small" style="margin:-6px 0 10px">${CAT_SUB[c]}</div>` : ''}${row(ps.map((p) => programCard(p, mine(p))))}`; }).join('')}
    ${!ok.length && !curOk.length && (other.length || curOther.length) ? '<div class="card"><b>Per ora non ci sono programmi con la tua attrezzatura</b><div class="muted small">Stanno arrivando anche i programmi con il TRX. Intanto qui sotto trovi gli altri: per la maggior parte serve almeno un kettlebell.</div></div>' : ''}
    ${other.length || curOther.length ? `<details class="otherprogs" ${!ok.length && !curOk.length ? 'open' : ''}><summary>Altri programmi · serve altra attrezzatura (${other.length + curOther.length})</summary>
      <div class="muted small" style="margin:6px 0 10px">In base alle tue risposte non hai l'attrezzatura per questi. Se nel frattempo l'hai presa, aggiornala dal Profilo.</div>
      ${row([...curOther.map(monthCard), ...other.map((p) => programCard(p, mine(p)))])}</details>` : ''}
    ${!list.length ? '<div class="empty">Nessun programma pubblicato per ora.</div>' : ''}`);
  if (SETTINGS.trainIntro !== false && !ME.seen?.trainIntro && ME.id !== 'admin-preview') trainIntro(base, current);
}
// Prima visita di Allenamenti: da dove partire (una volta sola per account)
function trainIntro(base, current) {
  const m = document.createElement('div');
  m.className = 'tutmodal introsheet';
  const firstBase = base[0];
  m.innerHTML = `<div class="sc-box">
    <div class="h1" style="font-size:26px;margin-top:0">Da dove <em>partire?</em></div>
    <div class="intro-opt"><b>🟢 Sei nuovo o hai iniziato da poco?</b>
      <div class="muted">Parti da <b>Kettlebell Volume 1</b>, poi il 2 e il 3. Ogni volume è un po' più difficile del precedente, così impari bene la tecnica e cresci passo dopo passo.</div></div>
    <div class="intro-opt"><b>🔥 Sei già intermedio o avanzato?</b>
      <div class="muted">Puoi allenarti con il <b>programma del mese</b>, quello in corso.</div></div>
    <div class="intro-warn">⚠️ Se sei nuovo, <b>non partire dal programma del mese</b>: è pensato per chi ha già esperienza e rischi di non riuscire a stare al passo.</div>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:16px">
      ${firstBase ? `<a class="btn primary" style="flex:1" href="#/p/${firstBase.id}" data-close>Inizio dal Volume 1</a>` : ''}
      <button class="btn" style="flex:1" data-close>Ho capito</button></div></div>`;
  const close = () => { m.remove(); ME.seen = { ...(ME.seen || {}), trainIntro: true }; api('/api/me/seen', 'POST', { key: 'trainIntro' }).catch(() => {}); };
  m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-close]')) close(); });
  document.body.append(m);
}

async function programView(pid) {
  const p = await getProgram(pid);
  const done = new Set(ME.history.filter((h) => h.programId === pid).map((h) => h.workoutId));
  const wk = p.clientId ? 0 : curUnit(p), fasi = !p.clientId && stagesOf(p).length > 0;
  const tw = p.kind === 'cycle' && p.trialWeek ? Number(p.trialWeek) : 0; // in prova, nel mensile la settimana aperta va in cima
  const byWeek = new Map();
  // nei cicli le settimane future non compaiono proprio
  for (const w of p.workouts.filter((x) => !(x.locked && x.lockReason === 'cycle'))) {
    const k = w.week && !p.clientId ? Number(w.week) : 0; // scheda personale: un unico elenco "Allenamenti"
    if (!byWeek.has(k)) byWeek.set(k, []);
    byWeek.get(k).push(w);
  }
  const isMine = ME.activeProgramId === pid;
  page('train', `<a class="back" href="#/train">‹ Allenamenti</a>
    ${p.cover ? `<div class="prog"><div class="cover" style="background-image:url('${esc(p.cover)}')"></div></div>` : ''}
    <div class="row"><span class="pill accent">${esc(p.level)}</span>${p.clientId && p.weeks ? `<span class="pill">Settimana ${Math.min(Number(p.weeks), Math.floor((Date.now() - new Date((p.startedOn || todayIso()) + 'T00:00').getTime()) / (7 * DAY)) + 1)} di ${esc(p.weeks)}</span>` : p.weeks ? `<span class="pill">${esc(p.weeks)} settimane</span>` : ''}${p.clientId ? '' : equipPill(p)}${!p.clientId && cycleWeek(p) ? `<span class="pill">Settimana ${cycleWeek(p)}</span>` : ''}${fasi && wk ? `<span class="pill">Fase ${wk} di ${stagesOf(p).length}</span>` : ''}</div>
    <div class="h1">${esc(p.title)}</div>
    ${ytId(p.introUrl) || p.introUrl ? `<button class="introvid" id="introvid" style="margin-top:10px">${ytId(p.introUrl) ? `<img src="https://i.ytimg.com/vi/${ytId(p.introUrl)}/hqdefault.jpg" alt="" loading="lazy" onerror="this.remove()">` : ''}<span class="iv-play">▶</span><span class="iv-lab">Guarda la presentazione</span></button>` : ''}
    <div class="muted pdesc">${esc(p.description)}</div>
    ${p.leveled ? (() => { const c = myLevels(p), nf = Object.values(c.fam || {}).filter((v) => v !== (c.all || 0)).length; return `<div class="card lvcard"><b>Il tuo livello</b>
      <div class="muted small">Vale per tutto il programma. Dentro ogni allenamento puoi cambiarlo anche esercizio per esercizio.</div>
      <div class="lvchips">${levelNames(p).map((n, i) => `<button data-lvall="${i}" class="${(c.all || 0) === i ? 'on' : ''}"><small>${i + 1}</small>${esc(n)}</button>`).join('')}</div>
      ${nf ? `<div class="muted small">Su ${nf} esercizi hai scelto un livello diverso. Toccando un livello qui sopra tornano tutti uguali.</div>` : ''}</div>`; })() : ''}
    ${p.clientId ? '' : `<button class="btn ${isMine ? '' : 'primary'} block" style="margin-top:14px" id="setmine" ${isMine ? 'disabled' : ''}>${isMine ? '✓ È il tuo programma' : 'Segui questo programma'}</button>`}
    ${[...byWeek].sort((a, b) => (tw ? (b[0] === tw) - (a[0] === tw) : 0) || a[0] - b[0]).map(([k, ws]) => `<div class="h2">${!k ? 'Allenamenti' : fasi ? `Fase ${k}${k === wk ? ' · <em>in corso</em>' : ''}<div class="muted small" style="text-transform:none;font-weight:600;margin-top:2px">${(([a, b]) => (a === b ? `Settimana ${a}` : `Settimane ${a}-${b}`))(stageRange(p, k))}: ripeti questi allenamenti ogni settimana</div>` : `Settimana ${k}${tw && k === tw ? ' · <em>la tua settimana di prova</em>' : k === wk ? ' · <em>questa settimana</em>' : ''}`}</div>` + ws.map((w, i) => (w.locked ? `
      <a class="wo locked" href="#/w/${pid}/${w.id}"><div class="num">🔒</div>
        <div><div class="t">${esc(w.title)}</div><div class="muted small">${lockText(w)}</div></div><div class="go">›</div></a>` : `
      <a class="wo ${done.has(w.id) ? 'done' : ''}" href="#/w/${pid}/${w.id}"><div class="num">${done.has(w.id) ? '✓' : i + 1}</div>
        <div><div class="t">${esc(w.title)}${w.optional ? ' <span class="pill opt">Opzionale</span>' : ''}</div><div class="muted small">~${Math.round(estimateSeconds(w) / 60)} min${w.introUrl ? ' · ▶ video' : ''}${w.description ? ` · ${esc(shortDesc(w.description))}` : ''}</div></div><div class="go">›</div></a>`)).join('')).join('')}`);
  if (document.getElementById('setmine')) document.getElementById('setmine').onclick = async () => { const go = async () => { ME = await api('/api/me', 'PUT', { activeProgramId: pid }); toast('Programma impostato'); programView(pid); }; if (p.leveled && !hasLevel(p)) levelSheet(p, 'Scegli il tuo <em>livello</em>', go); else go(); };
  document.getElementById('introvid')?.addEventListener('click', () => videoViewer(p.introUrl)); // video presentazione del programma
  $app.querySelectorAll('[data-lvall]').forEach((b) => (b.onclick = async () => { try { await saveLevels(p, { all: Number(b.dataset.lvall), fam: {} }); toast(`Livello ${levelNames(p)[b.dataset.lvall]} per tutto il programma`); programView(pid); } catch (err) { toast(err.message, true); } }));
}

// ---- coaching: la scheda da compilare (come quella di carta) -----------------------------------------------
const schedaKey = (pi, bi, ii) => `${pi}.${bi}.${ii}`;
function schedaHtml(p, w) {
  const ex = (id) => p.exercises[id] || { name: '?' };
  const last = ME.history.filter((h) => h.workoutId === w.id && h.programId === p.id && h.log).at(-1);
  const prev = new Map((last?.log?.items || []).map((i) => [i.key, i]));
  return `<div class="card schedabox"><div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:6px"><b>📝 La tua scheda</b>${last ? `<span class="muted small">ultima volta: ${new Date(last.date).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}</span>` : ''}</div>
    <div class="muted small" style="margin:4px 0 10px">Segna peso e ripetizioni che hai fatto. Con 🎥 mandi ad Alessio il video di quell'esercizio per la correzione.</div>
    ${(w.phases || []).filter((ph) => ph.type !== 'workout').map((ph) => { const names = (ph.blocks || []).flatMap((b) => (b.items || []).map((it) => ex(it.exerciseId).name)); return names.length ? `<div class="muted small" style="margin:6px 0"><b>${esc(ph.title || PHASE_TYPES[ph.type])}:</b> ${esc(names.join(' · '))}</div>` : ''; }).join('')}
    ${(w.phases || []).map((ph, pi) => ph.type !== 'workout' ? '' : (ph.blocks || []).filter((b) => b.type !== 'video' && (b.items || []).length).map((b) => `<div class="sblk"><div class="sbt">${esc(b.title || ph.title || PHASE_TYPES[ph.type])} <span class="muted small">${esc(blockSummary(b))}</span></div>
      ${(b.items || []).map((it, ii) => { const k = schedaKey(pi, (ph.blocks || []).indexOf(b), ii), pv = prev.get(k), e = ex(it.exerciseId);
        return `<div class="srow" data-key="${k}" data-ex="${esc(it.exerciseId)}" data-name="${esc(e.name)}">
          <button type="button" class="sname" data-demo="${esc(it.exerciseId)}">${thumb(e)}<span><b>${esc(e.name)}</b><span class="muted small">${esc([it.reps || (it.time ? it.time + 's' : ''), it.load].filter(Boolean).join(' · '))}${it.notes ? ` · ${esc(it.notes)}` : ''}</span></span></button>
          <div class="sins"><input data-f="load" inputmode="decimal" placeholder="${pv?.load ? esc(pv.load) : 'peso'}" aria-label="Peso"><input data-f="reps" placeholder="${pv?.reps ? esc(pv.reps) : 'rip'}" aria-label="Ripetizioni"><label class="btn photobtn sclip" aria-label="Video di questo esercizio">🎥<input type="file" accept="video/*" hidden></label></div></div>`; }).join('')}</div>`).join('')).join('')}
    <textarea id="snote" rows="2" placeholder="Note per Alessio (come ti sei sentito, dolori, cosa è stato difficile…)"></textarea>
    <button class="btn primary block" id="ssave" style="margin-top:10px">✓ Salva allenamento</button>
    <div class="muted small" style="text-align:center;margin:10px 0 2px">Oppure seguilo con video, timer e voce:</div></div>`;
}
function schedaBind(p, w) {
  const room = ME.coaching?.coachId ? `dm-${ME.coaching.coachId}` : '';
  $app.querySelectorAll('.sclip input').forEach((inp) => (inp.onchange = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file || !room) return;
    const row = inp.closest('.srow'), btn = inp.closest('.sclip');
    btn.classList.add('busy');
    try {
      const small = await shrinkClip(file, (x) => { btn.dataset.p = `${Math.round(x * 100)}%`; });
      const fd = new FormData();
      fd.append('file', small, small.type.includes('webm') ? 'video.webm' : 'video.mp4');
      const vals = [row.querySelector('[data-f=load]').value, row.querySelector('[data-f=reps]').value].filter(Boolean).join(' × ');
      fd.append('text', `🎥 ${row.dataset.name} · ${w.title}${vals ? ` (${vals})` : ''}`);
      await api(`/api/community/chat/${room}/clip`, 'POST', fd);
      toast('Video mandato ad Alessio 💪');
    } catch (err) { toast(err.message, true); }
    btn.classList.remove('busy'); delete btn.dataset.p;
  }));
  document.getElementById('ssave').onclick = async (e) => {
    const items = [...$app.querySelectorAll('.srow')].map((r) => ({ key: r.dataset.key, exerciseId: r.dataset.ex, name: r.dataset.name, load: r.querySelector('[data-f=load]').value.trim(), reps: r.querySelector('[data-f=reps]').value.trim() })).filter((i) => i.load || i.reps);
    const note = document.getElementById('snote').value.trim();
    if (!items.length && !note) return toast('Scrivi almeno un peso o le ripetizioni', true);
    e.target.disabled = true;
    try {
      ME.history.push(await api('/api/me/workouts', 'POST', { programId: p.id, programTitle: p.title, workoutId: w.id, workoutTitle: w.title, seconds: 0, results: {}, scores: [], manual: true, date: todayIso(), log: { items, note } }));
      toast('Allenamento salvato 💪'); location.hash = '#/';
    } catch (err) { toast(err.message, true); e.target.disabled = false; }
  };
}
async function workoutView(pid, wid) {
  const p = await getProgram(pid);
  const w = p.workouts.find((x) => x.id === wid);
  if (!w) throw new Error('Allenamento non trovato');
  if (w.locked) return openLocked(pid, w);
  const ex = (id) => p.exercises[id] || { name: '?' };
  // varianti più facili/difficili scelte nel player e ricordate sul telefono: qui si vedono e si possono annullare
  let subs = {}; try { subs = JSON.parse(localStorage.getItem('subs')) || {}; } catch {}
  const used = new Set((w.phases || []).flatMap((ph) => (ph.blocks || []).flatMap((b) => (b.items || []).map((it) => it.exerciseId))));
  const mySubs = [...used].filter((id) => subs[id] && p.exercises[subs[id]]);
  page('train', `<a class="back" href="#/p/${pid}">‹ ${esc(p.title)}</a>
    <div class="h1">${esc(w.title)}</div>
    <div class="row" style="margin:8px 0 14px"><span class="pill accent">~${Math.round(estimateSeconds(w) / 60)} min</span></div>
    ${p.leveled ? `<div class="card lvcard"><b>Livello</b><div class="muted small">Per tutta la seduta (e il programma). Sotto ogni esercizio puoi cambiarlo solo per quello: Delta è il più facile, Alpha il più difficile.</div>
      <div class="lvchips">${levelNames(p).map((n, i) => `<button data-lvall="${i}" class="${(myLevels(p).all || 0) === i ? 'on' : ''}"><small>${i + 1}</small>${esc(n)}</button>`).join('')}</div></div>` : ''}
    <a class="btn primary block" href="#/play/${pid}/${wid}" style="margin-bottom:14px">▶ Inizia allenamento</a>
    ${ytId(w.introUrl) || w.introUrl ? `<button class="introvid" id="introvid">${ytId(w.introUrl) ? `<img src="https://i.ytimg.com/vi/${ytId(w.introUrl)}/hqdefault.jpg" alt="" loading="lazy" onerror="this.remove()">` : ''}<span class="iv-play">▶</span><span class="iv-lab">Guarda la spiegazione</span></button>` : ''}
    ${w.description ? `<div class="card wdesc"><b>Come funziona</b><div class="txt">${esc(w.description)}</div></div>` : ''}
    ${mySubs.length ? `<div class="card subcard"><b>Le tue varianti</b><div class="muted small">Le hai scelte tu nel player con "più facile / più difficile":</div>
      ${mySubs.map((id) => `<div class="small" style="margin-top:6px">${esc(ex(subs[id]).name)} <span class="muted">al posto di</span> ${esc(ex(id).name)}</div>`).join('')}
      <button class="btn block" style="margin-top:10px" id="resetsubs">↺ Torna agli esercizi originali</button></div>` : ''}
    ${p.clientId ? schedaHtml(p, w) : ''}
    <div class="blocklist" ${p.clientId ? 'hidden' : ''}>${(w.phases || []).map((ph) => `<div class="ph">${esc(ph.title || PHASE_TYPES[ph.type])}</div>` + (ph.blocks || []).map((b) => `
      <div class="bl"><div style="font-weight:800">${esc(b.title || '')} <span class="muted small">${esc(blockSummary(b))}</span></div>
      ${b.type === 'video' ? '<div class="ex"><div class="thumb" style="display:grid;place-items:center">▶</div><div>Video da seguire</div></div>' : ''}
      ${(b.items || []).map((it) => `<button class="ex" data-demo="${esc(it.exerciseId)}">${thumb(ex(it.exerciseId))}<div style="flex:1"><b>${esc(it.reps || (it.time ? it.time + 's' : ''))}</b> ${esc(ex(it.exerciseId).name)}${it.notes ? `<div class="muted small">${esc(it.notes)}</div>` : ''}</div><span class="demo-go">▶</span></button>${it.lvl !== undefined && it.fam ? `<div class="lvchips sm">${levelNames(p).map((n, i) => (it.levels[i]?.exerciseId ? `<button data-fam="${esc(it.fam)}" data-lv="${i}" class="${it.lvl === i ? 'on' : ''}" title="${esc(ex(it.levels[i].exerciseId).name)}">${esc(n)}</button>` : '')).join('')}</div>` : ''}`).join('')}</div>`).join('')).join('')}</div>
    <div style="height:16px"></div><a class="btn primary block" href="#/play/${pid}/${wid}">▶ Inizia allenamento</a>
    ${(() => { const last = ME.history.filter((h) => h.workoutId === wid && h.programId === p.id).at(-1); return last ? `<div class="muted small" style="text-align:center;margin-top:10px">✓ L'hai già fatto ${new Date(last.date).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}</div>` : ''; })()}
    <button class="btn block" style="margin-top:10px" id="markdone">✓ Segna come fatto</button>
    <div class="muted small" style="text-align:center;margin-top:6px">Ti sei allenato seguendo la scheda senza il player? Segnalo qui, anche in un giorno passato.</div>`);
  document.getElementById('markdone').onclick = () => markDone(p, w);
  if (p.clientId) schedaBind(p, w);
  document.getElementById('introvid')?.addEventListener('click', () => videoViewer(w.introUrl));
  // tocca un esercizio: si apre la sua demo in loop con la descrizione
  $app.querySelectorAll('[data-demo]').forEach((b) => (b.onclick = () => {
    const e = ex(b.dataset.demo), emb = !e.video && embedUrl(e.videoUrl, { loop: true });
    const m = document.createElement('div');
    m.className = 'demosheet';
    m.innerHTML = `<div class="card"><div class="row between"><div class="h2" style="margin:0">${esc(e.name)}</div><button class="icon" data-close aria-label="Chiudi">✕</button></div>
      <div class="demovid">${e.videoBox || e.video ? `<video src="${esc(e.videoBox || e.video)}" autoplay muted loop playsinline disableremoteplayback x-webkit-airplay="deny" onloadedmetadata="this.classList.toggle('land', this.videoWidth / this.videoHeight > 1.2)"></video>` : emb ? `<iframe src="${esc(emb)}" allow="autoplay; encrypted-media" allowfullscreen></iframe>` : '<div class="muted" style="padding:40px;text-align:center">Video non ancora caricato</div>'}</div>
      ${e.cues ? `<div class="muted" style="margin-top:10px">${esc(e.cues)}</div>` : ''}${e.muscles ? `<div class="small" style="margin-top:8px"><b style="color:var(--accent)">Muscoli:</b> ${esc(e.muscles)}</div>` : ''}</div>`;
    m.onclick = (ev) => { if (ev.target === m || ev.target.closest('[data-close]')) m.remove(); };
    document.body.append(m);
  }));
  $app.querySelectorAll('[data-lvall]').forEach((b) => (b.onclick = async () => { try { await saveLevels(p, { all: Number(b.dataset.lvall), fam: {} }); toast(`Livello ${levelNames(p)[b.dataset.lvall]}`); workoutView(pid, wid); } catch (err) { toast(err.message, true); } }));
  // prima volta: scegli il livello prima di partire
  if (p.leveled && !hasLevel(p)) $app.querySelectorAll(`a[href="#/play/${pid}/${wid}"]`).forEach((a) => (a.onclick = (ev) => { ev.preventDefault(); levelSheet(p, 'Con che <em>livello</em> parti?', () => { location.hash = `#/play/${pid}/${wid}`; }); }));
  // livello di un esercizio: vale per tutta la sua famiglia nel programma (es. tutti gli swing/snatch)
  $app.querySelectorAll('[data-lv]').forEach((b) => (b.onclick = async () => {
    const c = myLevels(p);
    try { await saveLevels(p, { all: c.all || 0, fam: { ...(c.fam || {}), [b.dataset.fam]: Number(b.dataset.lv) } }); workoutView(pid, wid); } catch (err) { toast(err.message, true); }
  }));
  const rs = document.getElementById('resetsubs');
  if (rs) rs.onclick = () => { for (const id of mySubs) delete subs[id]; try { localStorage.setItem('subs', JSON.stringify(subs)); } catch {} toast('Esercizi originali ripristinati'); workoutView(pid, wid); };
}
// miniatura: foto piccola fatta dal server (/thumbs), molto più leggera del video
const thumb = (e) => (!e.video ? '<div class="thumb"></div>'
  : /^\/uploads\/[\w-]+\.mp4$/.test(e.video) ? `<img class="thumb" loading="lazy" src="${e.video.replace('/uploads/', '/thumbs/').replace(/\.mp4$/, '.jpg')}" alt="">`
  : `<video class="thumb" src="${esc(e.video)}#t=0.5" muted playsinline disableremoteplayback x-webkit-airplay="deny" preload="metadata"></video>`);

// "Segna come fatto": allenamento fatto per conto suo (anche ieri o lunedì), finisce nel calendario e nello storico
function markDone(p, w) {
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(Date.now() - i * DAY); return { iso: iso(d), label: i === 0 ? 'Oggi' : i === 1 ? 'Ieri' : d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric' }) }; });
  const m = document.createElement('div');
  m.className = 'tutmodal introsheet';
  let pick = days[0].iso;
  const draw = () => {
    m.innerHTML = `<div class="sc-box"><div class="h1" style="font-size:24px;margin-top:0">Quando l'hai <em>fatto?</em></div>
      <div class="muted" style="margin-bottom:12px">${esc(w.title)} · ${esc(p.title)}</div>
      <div class="daychips">${days.map((d) => `<button data-day="${d.iso}" class="${d.iso === pick ? 'on' : ''}">${esc(d.label)}</button>`).join('')}</div>
      <div class="row" style="gap:8px;margin-top:16px"><button class="btn" style="flex:1" data-cancel>Annulla</button><button class="btn primary" style="flex:1" data-save>✓ Salva</button></div></div>`;
  };
  draw();
  m.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-day]');
    if (b) { pick = b.dataset.day; return draw(); }
    if (e.target === m || e.target.closest('[data-cancel]')) return m.remove();
    if (e.target.closest('[data-save]')) {
      try {
        ME.history.push(await api('/api/me/workouts', 'POST', { programId: p.id, programTitle: p.title, workoutId: w.id, workoutTitle: w.title, seconds: 0, results: {}, scores: [], manual: true, date: pick }));
        ME.history.sort((a, b2) => a.date.localeCompare(b2.date));
        m.remove(); toast('Segnato come fatto 💪'); location.hash = '#/';
      } catch (err) { toast(err.message, true); }
    }
  });
  document.body.append(m);
}

async function playView(pid, wid) {
  const p = await getProgram(pid);
  const w = p.workouts.find((x) => x.id === wid);
  if (!w) throw new Error('Allenamento non trovato');
  if (w.locked) return openLocked(pid, w);
  startPlayer($app, p, w, {
    onExit: () => { location.hash = `#/w/${pid}/${wid}`; },
    onFinish: async (res) => {
      let saved = true;
      try { ME.history.push(await api('/api/me/workouts', 'POST', res)); } catch { saved = false; }
      const entry = saved ? ME.history.at(-1) : null;
      $app.innerHTML = `<div class="wrap finish"><div class="big">✓</div><div class="h1">Fatto!</div><div class="muted">${esc(res.workoutTitle)}</div>
        <div style="margin:24px 0;text-align:left"><div class="stat"><span>Durata</span><b>${fmt(res.seconds)}</b></div>
        ${(res.scores || []).map((sc) => { const c = compareScore(entry, sc); return `<div class="stat"><span>${esc(sc.block)}<small class="cmp ${c.cls}">${esc(c.text)}</small></span><b>${esc(scoreText(sc))}</b></div>`; }).join('')}</div>
        ${saved ? loadsCard(p, w) : `<div class="muted small">${ME.id === 'admin-preview' ? 'Anteprima admin: il risultato non viene salvato.' : 'Non sono riuscito a salvarlo: controlla la connessione.'}</div>`}
        <a class="btn primary block" href="#/">Torna a oggi</a></div>`;
      const lf = document.getElementById('loads');
      if (lf && entry) lf.onsubmit = async (e) => { e.preventDefault();
        const items = [...lf.querySelectorAll('input')].map((i) => ({ exerciseId: i.dataset.ex, name: i.dataset.name, load: i.value.trim() })).filter((i) => i.load);
        if (!items.length) return toast('Scrivi almeno un peso', true);
        try { const h = await api(`/api/me/workouts/${entry.id}/loads`, 'PUT', { items }); ME.history[ME.history.indexOf(entry)] = h; lf.outerHTML = '<div class="card" style="text-align:left">✓ Pesi salvati: la prossima volta li ritrovi qui.</div>'; } catch (err) { toast(err.message, true); } };
    },
  });
}

// ---- pesi usati: a fine allenamento, facoltativo, solo per gli esercizi con attrezzi (kettlebell, clava) ----
const LOADED = /kettlebell|swing|clava/i;
const lastLoad = (exId) => { for (let i = ME.history.length - 1; i >= 0; i--) { const it = ME.history[i].log?.items?.find((x) => x.exerciseId === exId && x.load); if (it) return it.load; } return ''; };
function loadsCard(p, w) {
  const ids = [...new Set((w.phases || []).filter((ph) => ph.type === 'workout').flatMap((ph) => (ph.blocks || []).flatMap((b) => (b.items || []).map((it) => it.exerciseId))))]
    .filter((id) => LOADED.test(p.exercises[id]?.category || ''));
  if (!ids.length) return '';
  return `<form class="card form loads" id="loads" style="text-align:left"><b>Che peso hai usato?</b><div class="muted small" style="margin:2px 0 8px">Facoltativo: scrivilo e la prossima volta sai da dove ripartire.</div>
    ${ids.map((id) => { const e = p.exercises[id], l = lastLoad(id); return `<label class="lrow"><span>${esc(e.name)}${l ? `<small class="muted">ultima volta ${esc(l)}</small>` : ''}</span><input data-ex="${esc(id)}" data-name="${esc(e.name)}" placeholder="${l ? esc(l) : 'es. 16 kg o 2×16'}" maxlength="20"></label>`; }).join('')}
    <button class="btn block" style="margin-top:8px">Salva i pesi</button></form>`;
}

// ---- risultati e record ------------------------------------------------------------
const scoreText = (sc) => (sc.type === 'amrap' ? `${sc.rounds} round${sc.reps ? ` + ${sc.reps} rip` : ''}` : sc.capped ? `Time cap (${fmt(sc.seconds)})` : fmt(sc.seconds));
// true se a è meglio di b (AMRAP: più round/rip; AFAP: meno tempo, il time cap conta come peggiore)
const better = (a, b) => (a.type === 'amrap' ? a.rounds * 10000 + a.reps > b.rounds * 10000 + b.reps : (a.capped ? 1e9 : a.seconds) < (b.capped ? 1e9 : b.seconds));
const sameBlock = (h, entry, key) => h.programId === entry.programId && h.workoutId === entry.workoutId && (h.scores || []).some((x) => x.key === key);
function compareScore(entry, sc) {
  const prev = ME.history.filter((h) => h !== entry && h.date < (entry?.date || '9') && sameBlock(h, entry || {}, sc.key)).map((h) => h.scores.find((x) => x.key === sc.key));
  if (!prev.length) return { cls: '', text: 'Primo risultato: da battere la prossima volta' };
  const best = prev.reduce((a, b) => (better(b, a) ? b : a));
  if (better(sc, best)) return { cls: 'pr', text: '🏆 Nuovo record!' };
  const last = prev.at(-1);
  if (sc.type === 'amrap') {
    const d = sc.rounds * 1000 + sc.reps - (last.rounds * 1000 + last.reps);
    const dr = sc.rounds - last.rounds;
    return d === 0 ? { cls: '', text: 'Uguale all\'ultima volta' } : { cls: d > 0 ? 'up' : 'down', text: `${dr ? `${dr > 0 ? '+' : '−'}${Math.abs(dr)} round` : `${d > 0 ? '+' : '−'}${Math.abs(sc.reps - last.reps)} rip`} rispetto all'ultima volta` };
  }
  if (sc.capped || last.capped) return { cls: '', text: `Ultima volta: ${scoreText(last)}` };
  const d = sc.seconds - last.seconds;
  return d === 0 ? { cls: '', text: 'Stesso tempo dell\'ultima volta' } : { cls: d < 0 ? 'up' : 'down', text: `${d < 0 ? '−' : '+'}${fmt(Math.abs(d))} rispetto all'ultima volta` };
}
// I record: il miglior risultato per ogni blocco AMRAP/AFAP che hai fatto
function personalRecords() {
  const best = new Map();
  for (const h of ME.history) for (const sc of h.scores || []) {
    const k = `${h.programId}|${h.workoutId}|${sc.key}`;
    const cur = best.get(k);
    if (!cur || better(sc, cur.sc)) best.set(k, { sc, h, times: (cur?.times || 0) + 1 }); else cur.times++;
  }
  return [...best.values()].sort((a, b) => b.h.date.localeCompare(a.h.date));
}

// ---- test livelli (Unconventional Hybrid Test) -------------------------------------
// Stesso calcolo anche nel server (server.js, levelScore): se cambi i punteggi cambiali in tutti e due.
const LT_LEVELS = [[550, 'Elite', '#b48cff'], [450, 'Oro', '#f5c542'], [350, 'Argento', '#c9d1d9'], [250, 'Bronzo', '#d08a4f'], [0, 'Base', '#7dd3fc']];
const ltLevel = (tot) => LT_LEVELS.find(([min]) => tot >= min);
function ltScore(t) {
  const f = t.sex === 'f', load = (Number(t.kb1) || 0) + (Number(t.kb2) || 0), bw = Number(t.bw) || 0;
  let complex = 0, pct = 0;
  if (load && bw) {
    pct = Math.floor((load / bw) * 100 / 5) * 5 + (f ? 10 : 0);
    complex = pct < 20 ? 10 : pct >= 65 ? 150 : { 20: 20, 25: 30, 30: 40, 35: 55, 40: 70, 45: 85, 50: 100, 55: 115, 60: 130 }[pct];
  }
  const n = (k) => Math.max(0, Math.floor(Number(t[k]) || 0));
  const parts = { complex, pushups: n('pushups') * (f ? 3 : 2), pullups: n('pullups') * (f ? 10 : 5), t2b: n('t2b') * 5, burpees: n('burpees') };
  const total = Object.values(parts).reduce((a, b) => a + b, 0);
  return { parts, pct, total, level: ltLevel(total)[1] };
}
const LT_TESTS = [['complex', 'Complex 2 kettlebell'], ['pushups', 'Piegamenti'], ['pullups', 'Trazioni strict'], ['t2b', 'Toes to bar strict'], ['burpees', 'Burpee in 5\'']];
const ltBadge = (lv) => { const c = LT_LEVELS.find((x) => x[1] === lv)?.[2] || 'var(--accent)'; return `<span class="ltbadge" style="--lc:${c}">${esc(lv)}</span>`; };
function levelCard() {
  const ts = (ME.levelTests || []).slice().reverse().sort((a, b) => b.date.localeCompare(a.date));
  const last = ts[0], prev = ts[1];
  const nextLv = last && [...LT_LEVELS].reverse().find(([min]) => min > last.total);
  return `<div class="card ltcard">
    ${last ? `<div class="row between"><div><div class="muted small">Il tuo livello · ${new Date(last.date).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' })}</div>${ltBadge(last.level)}</div>
        <div style="text-align:right"><b class="ltpts">${last.total}</b><div class="muted small">punti${prev ? ` · ${last.total - prev.total >= 0 ? '+' : ''}${last.total - prev.total} dall'ultimo` : ''}</div></div></div>
      ${nextLv ? `<div class="meter thin" style="margin:12px 0 4px"><i style="width:${Math.min(100, (last.total / nextLv[0]) * 100)}%"></i></div><div class="muted small">Ti mancano <b>${nextLv[0] - last.total} punti</b> per ${nextLv[1]}</div>` : '<div class="muted small" style="margin-top:8px">Sei al livello più alto 🔥</div>'}
      <div class="ltparts">${LT_TESTS.map(([k, l]) => `<div><span>${l}</span><b>${last.parts[k]}</b></div>`).join('')}</div>`
    : `<b>Scopri il tuo livello</b><div class="muted small" style="margin-top:4px">5 prove: complex con 2 kettlebell, piegamenti, trazioni, toes to bar e burpee. Rifallo ogni 2-3 mesi per vedere quanto sei migliorato.</div>`}
    <div class="row" style="margin-top:12px;gap:8px"><button class="btn primary" id="ltnew" style="flex:1">${last ? 'Nuovo test' : 'Fai il test'}</button><button class="btn" id="lthow">Come funziona</button></div>
    ${qtOn() ? `<button class="btn block qtbtn" id="qtnew">📷 Quality Test <span>la fotocamera conta le ripetizioni valide</span></button>` : ''}
    ${(() => { const qs = ME.photos.filter((x) => x.kind === 'qtest').sort((a, b) => b.date.localeCompare(a.date)); return qs.length ? `<div class="qtcards">${qs.map((ph) => `<div><a href="/api/me/photos/${ph.file}" target="_blank"><img src="/api/me/photos/${ph.file}" alt="" loading="lazy"></a><span>${ph.qt ? `${ph.qt.valid} ${esc(QT_EX[ph.qt.ex]?.short || '')}` : ''}</span><button class="x" data-delph="${ph.id}" aria-label="Elimina">✕</button></div>`).join('')}</div>` : ''; })()}
    ${ts.length > 1 ? `<details class="lthist"><summary>Test precedenti (${ts.length - 1})</summary>${ts.slice(1).map((x) => `<div class="row between"><span>${new Date(x.date).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' })}</span><span>${x.total} punti ${ltBadge(x.level)} <button class="x" data-ltdel="${x.id}" aria-label="Elimina">✕</button></span></div>`).join('')}</details>` : ''}
  </div>`;
}
function qtSheet() {
  const m = document.createElement('div');
  m.className = 'tutmodal introsheet quizsheet ltsheet';
  m.innerHTML = `<div class="sc-box"><div class="row between"><div class="h1" style="font-size:24px;margin:0">Quality <em>Test</em></div><button class="icon" data-close>✕</button></div>
    <div class="muted small">Appoggia il telefono, fai 1 ripetizione perfetta come riferimento e parti: la fotocamera conta solo quelle fatte bene. Alla fine la tua card da condividere. Il video resta sul telefono.</div>
    ${Object.entries(QT_EX).map(([k, e]) => `<button class="intro-opt qtopt" data-qt="${k}"><b>${esc(e.name)}</b><div class="muted small">${esc(e.how)}</div></button>`).join('')}
    <div class="muted small" style="margin-top:10px">Il complex con le kettlebell si scrive a mano in "Nuovo test".</div></div>`;
  document.body.append(m);
  m.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => m.remove()));
  m.querySelectorAll('[data-qt]').forEach((b) => (b.onclick = () => { m.remove(); qualityTest({ ex: b.dataset.qt, me: ME, api, toast, onSaved: (p) => { ME.photos.push(p); if (location.hash.startsWith('#/progress')) progressView(); } }); }));
}
function ltHow() {
  const m = document.createElement('div');
  m.className = 'tutmodal introsheet quizsheet ltsheet';
  m.innerHTML = `<div class="sc-box"><div class="row between"><div class="h1" style="font-size:24px;margin:0">Hybrid <em>Test</em></div><button class="icon" data-close>✕</button></div>
    <div class="muted small">Le 5 prove si fanno in quest'ordine, con i recuperi indicati.</div>
    <div class="intro-opt"><b>1 · Complex con 2 kettlebell</b><div class="muted small">Sempre in mano, senza pause: 5 dead snatch senza appoggio, 5 strict press, 5 front squat, 5 thruster, 10 swing. Le kettlebell non toccano mai terra.<br>Dead snatch senza appoggio: a ogni ripetizione le kettlebell scendono indietro tra le gambe fino a sotto metà tibia, sfiorano terra senza toccarla, e da lì parti con lo snatch senza slancio.<br>Massimo 3 tentativi in 10 minuti, anche con carichi diversi: conta il complex completato con il carico più alto. <b>Recupero 3'</b></div></div>
    <div class="intro-opt"><b>2 · Piegamenti</b><div class="muted small">Massimo unbroken, petto vicino a terra e braccia tese in alto. <b>Recupero 2'</b></div></div>
    <div class="intro-opt"><b>3 · Trazioni strict</b><div class="muted small">Massimo unbroken, da dead hang, mento sopra la sbarra, niente kipping. <b>Recupero 2'</b></div></div>
    <div class="intro-opt"><b>4 · Toes to bar strict</b><div class="muted small">Massimo unbroken, gambe tese per tutto il movimento, piedi che toccano la sbarra, partenza da dead hang, niente slancio. Se scendi dalla sbarra la prova finisce. <b>Recupero 3'</b></div></div>
    <div class="intro-opt"><b>5 · Burpee senza piegamento</b><div class="muted small">Massimo in 5 minuti. Mani a terra, salto indietro in plank (petto staccato da terra), piedi vicino alle mani, saltello finale con corpo esteso e mani sopra la testa.</div></div>
    <div class="qlab">Punteggio</div>
    <div class="muted small">Complex: peso totale delle 2 kettlebell diviso il tuo peso, in percentuale (arrotondata per difetto al 5%). Sotto 20% = 10 punti · 20% = 20 · 25% = 30 · 30% = 40 · 35% = 55 · 40% = 70 · 45% = 85 · 50% = 100 · 55% = 115 · 60% = 130 · 65% o più = 150. Le 2 kettlebell devono essere uguali. Donne: +10 punti percentuali.<br>
    Piegamenti 2 punti l'una (donne 3) · Trazioni 5 (donne 10) · Toes to bar 5 · Burpee 1.</div>
    <div class="qlab">Livelli</div>
    <div class="ltlevels">${[...LT_LEVELS].reverse().map(([min, l]) => `<div>${ltBadge(l)}<span class="muted small">${min ? `${min}+ punti` : 'sotto 250'}</span></div>`).join('')}</div>
    <button class="btn primary" data-close style="width:100%;margin-top:16px">Ho capito</button></div>`;
  document.body.append(m);
  m.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => m.remove()));
}
function ltSheet() {
  const m = document.createElement('div');
  m.className = 'tutmodal introsheet quizsheet ltsheet';
  const sex = (ME.profile.sex || ME.quiz?.sex || '').toLowerCase();
  const kbs = [8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 36, 40, 44, 48];
  const kbSel = `<select name="kb"><option value="">Non completato</option>${kbs.map((k) => `<option value="${k}">2 x ${k} kg</option>`).join('')}</select>`;
  const qtToday = ME.photos.filter((x) => x.kind === 'qtest' && x.qt && x.date === todayIso());
  const qtVal = (k) => qtToday.filter((x) => x.qt.ex === k).map((x) => x.qt.valid).sort((a, b) => b - a)[0] ?? '';
  const numIn = (name, label) => `<label>${label}<input type="number" inputmode="numeric" min="0" name="${name}" value="${qtVal(name)}" placeholder="ripetizioni"></label>`;
  m.innerHTML = `<form class="sc-box" id="ltform"><div class="row between"><div class="h1" style="font-size:24px;margin:0">I tuoi <em>risultati</em></div><button type="button" class="icon" data-close>✕</button></div>
    <div class="muted small">Scrivi cosa hai fatto: il punteggio si calcola da solo.</div>
    <div class="qlab">Su di te</div>
    <div class="qchips"><button type="button" class="qchip ${sex === 'm' ? 'on' : ''}" data-sex="m">Uomo</button><button type="button" class="qchip ${sex === 'f' ? 'on' : ''}" data-sex="f">Donna</button></div>
    <div class="qgrid" style="margin-top:8px"><label>Peso corporeo<input type="number" inputmode="decimal" step="0.1" name="bw" value="${ME.weights.at(-1)?.kg || ME.quiz?.kg || ''}" placeholder="kg"></label></div>
    <div class="qlab">1 · Complex completato</div>
    <div class="qgrid"><label style="grid-column:1/-1">Coppia di kettlebell${kbSel}</label></div>
    <div class="muted small">La coppia più pesante con cui l'hai finito.</div>
    <div class="qlab">Le altre prove</div>
    <div class="qgrid">${numIn('pushups', 'Piegamenti')}${numIn('pullups', 'Trazioni')}${numIn('t2b', 'Toes to bar')}${numIn('burpees', 'Burpee 5\'')}</div>
    ${qtToday.length ? `<div class="muted small">📷 Già scritte le ripetizioni valide dei Quality Test di oggi.</div>` : ''}
    <div class="ltprev" id="ltprev"></div>
    <button class="btn primary" style="width:100%;margin-top:14px">Salva il risultato</button></form>`;
  document.body.append(m);
  const f = m.querySelector('form');
  let s = sex;
  // il complex si fa con 2 kettlebell uguali: si sceglie il peso della coppia
  const read = () => { const t = { sex: s, ...Object.fromEntries(new FormData(f)) }; t.kb1 = t.kb2 = t.kb; delete t.kb; return t; };
  const prev = () => {
    const t = read(), r = ltScore(t);
    m.querySelector('#ltprev').innerHTML = `<div class="row between"><span>Totale</span><span><b class="ltpts">${r.total}</b> punti ${ltBadge(r.level)}</span></div>
      <div class="muted small">${t.kb1 && t.bw ? `Complex: 2 x ${t.kb1} = ${Number(t.kb1) * 2} kg = ${r.pct}% del peso${s === 'f' ? ' (+10 donne)' : ''} → ${r.parts.complex} punti` : 'Complex: scegli la coppia di kettlebell e scrivi il tuo peso'}</div>`;
  };
  m.querySelectorAll('[data-sex]').forEach((b) => (b.onclick = () => { s = b.dataset.sex; m.querySelectorAll('[data-sex]').forEach((x) => x.classList.toggle('on', x === b)); prev(); }));
  f.oninput = prev; prev();
  m.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => m.remove()));
  f.onsubmit = async (e) => {
    e.preventDefault();
    const t = read();
    if (!t.sex) return toast('Scegli uomo o donna', true);
    if (!(Number(t.bw) > 0)) return toast('Scrivi il tuo peso corporeo', true);
    try { ME.levelTests = await api('/api/me/leveltest', 'POST', t); m.remove(); toast(`Livello ${ltScore(t).level}! 💪`); progressView(); } catch (err) { toast(err.message, true); }
  };
}

// ---- progressi -----------------------------------------------------------------
function progressView(month, day) {
  const h = ME.history;
  const mins = Math.round(h.reduce((a, x) => a + x.seconds, 0) / 60);
  const memberDays = Math.floor((Date.now() - new Date(ME.joined).getTime()) / DAY) + 1;
  const ws = ME.weights;
  const photos = ME.photos.filter((x) => x.kind !== 'qtest').sort((a, b) => a.date.localeCompare(b.date));
  const before = photos.find((x) => x.kind === 'before') || photos[0];
  const after = [...photos].reverse().find((x) => x.kind === 'after') || (photos.length > 1 ? photos.at(-1) : null);
  const src = (ph) => `/api/me/photos/${ph.file}`;
  page('progress', `<div class="h1">Progressi</div>
    <div class="stats3"><div><b>${h.length}</b><span>allenamenti</span></div><div><b>${mins}</b><span>minuti</span></div><div><b>${memberDays}</b><span>giorni membro</span></div></div>
    <div class="h2">Test livelli</div>
    ${levelCard()}
    <div class="h2">Passi</div>
    ${stepsChart()}
    <div class="h2">Peso</div>
    <div class="card">${weightChart(ws)}
      <form class="row" id="wform" style="margin-top:10px"><input name="kg" type="number" step="0.1" min="20" max="300" placeholder="Peso di oggi (kg)" style="flex:1" required><button class="btn primary">Salva</button></form>
      ${ws.length ? `<div class="muted small" style="margin-top:8px">Inizio ${ws[0].kg} kg · ora ${ws.at(-1).kg} kg · ${(ws.at(-1).kg - ws[0].kg >= 0 ? '+' : '')}${(ws.at(-1).kg - ws[0].kg).toFixed(1)} kg</div>` : ''}</div>
    <div class="h2">Foto prima e dopo</div>
    <div class="card">
      ${before && after ? `<div class="ba"><figure><img src="${src(before)}" alt="Prima"><figcaption>Prima · ${new Date(before.date).toLocaleDateString('it-IT')}</figcaption></figure><figure><img src="${src(after)}" alt="Dopo"><figcaption>Dopo · ${new Date(after.date).toLocaleDateString('it-IT')}</figcaption></figure></div>`
        : '<div class="muted small">Carica la tua foto "prima": tra qualche settimana la confronterai con il "dopo". Le foto le vedi solo tu.</div>'}
      <form id="pform" class="row" style="margin-top:12px"><select name="kind"><option value="before">Prima</option><option value="progress" ${photos.length ? 'selected' : ''}>Progresso</option><option value="after">Dopo</option></select>
        <label class="btn primary" style="flex:1">+ Foto<input type="file" name="file" accept="image/*" hidden></label></form>
      ${photos.length ? `<div class="pgrid">${photos.map((ph) => `<div><img src="${src(ph)}" alt=""><span>${new Date(ph.date).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}</span><button class="x" data-delph="${ph.id}">✕</button></div>`).join('')}</div>` : ''}
    </div>
    <div class="h2">Diario allenamenti</div>
    ${diary(month, day)}
    ${(() => { const pr = personalRecords(); return pr.length ? `<div class="h2">I miei record</div>${pr.map(({ sc, h: x, times }) => `<div class="rec"><div><b>${esc(sc.block)}</b><div class="muted small">${esc(x.workoutTitle)} · ${new Date(x.date).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}${times > 1 ? ` · fatto ${times} volte` : ''}</div></div><span class="pill accent">${esc(scoreText(sc))}</span></div>`).join('')}` : ''; })()}`);
  document.getElementById('ltnew').onclick = ltSheet;
  document.getElementById('lthow').onclick = ltHow;
  const qb = document.getElementById('qtnew'); if (qb) qb.onclick = qtSheet;
  $app.querySelectorAll('[data-ltdel]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Eliminare questo test?')) return;
    try { ME.levelTests = await api(`/api/me/leveltest/${b.dataset.ltdel}`, 'DELETE'); progressView(); } catch (err) { toast(err.message, true); }
  }));
  document.getElementById('wform').onsubmit = async (e) => {
    e.preventDefault();
    try { ME.weights = await api('/api/me/weight', 'PUT', { date: todayIso(), kg: e.target.kg.value }); progressView(); } catch (err) { toast(err.message, true); }
  };
  document.querySelector('#pform input[type=file]').onchange = async (e) => {
    const fd = new FormData();
    fd.append('kind', document.querySelector('#pform select').value);
    fd.append('date', todayIso());
    fd.append('file', e.target.files[0]);
    try { ME.photos.push(await api('/api/me/photos', 'POST', fd)); toast('Foto salvata'); progressView(); } catch (err) { toast(err.message, true); }
  };
  $app.querySelectorAll('[data-delph]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Eliminare la foto?')) return;
    await api(`/api/me/photos/${b.dataset.delph}`, 'DELETE');
    ME.photos = ME.photos.filter((x) => x.id !== b.dataset.delph);
    progressView();
  }));
}

// Calendario del mese con i giorni allenati; tocchi un giorno e vedi cosa hai fatto
function diary(month, day) {
  const now = new Date();
  const [y, m] = (month || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`).split('-').map(Number);
  const first = new Date(y, m - 1, 1, 12), days = new Date(y, m, 0).getDate(), lead = (first.getDay() + 6) % 7;
  const ym = (yy, mm) => `${yy}-${String(mm).padStart(2, '0')}`;
  const prev = m === 1 ? ym(y - 1, 12) : ym(y, m - 1), next = m === 12 ? ym(y + 1, 1) : ym(y, m + 1);
  const byDay = new Map();
  for (const h of ME.history) { const k = iso(new Date(h.date)); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(h); }
  const inMonth = ME.history.filter((h) => iso(new Date(h.date)).startsWith(ym(y, m)));
  const t = todayIso();
  const cells = Array.from({ length: lead }, () => '<span></span>').join('') + Array.from({ length: days }, (_, i) => {
    const k = `${ym(y, m)}-${String(i + 1).padStart(2, '0')}`, n = byDay.get(k)?.length || 0;
    return `<a href="#/progress/${ym(y, m)}/${k}" class="cd ${n ? 'on' : ''} ${k === t ? 'today' : ''} ${k === day ? 'sel' : ''}">${i + 1}${n > 1 ? `<i>${n}</i>` : ''}</a>`;
  }).join('');
  // sotto il calendario solo gli allenamenti del giorno toccato (la lista di tutto il mese era troppo lunga)
  const list = day ? (byDay.get(day) || []).slice().reverse() : [];
  return `<div class="card"><div class="row between"><a class="sbtn" href="#/progress/${prev}">‹</a><b style="text-transform:capitalize">${first.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })}</b>
      ${ym(y, m) < ym(now.getFullYear(), now.getMonth() + 1) ? `<a class="sbtn" href="#/progress/${next}">›</a>` : '<span class="sbtn" style="opacity:.3">›</span>'}</div>
    <div class="cal"><span>L</span><span>M</span><span>M</span><span>G</span><span>V</span><span>S</span><span>D</span>${cells}</div>
    <div class="muted small">${inMonth.length} ${inMonth.length === 1 ? 'allenamento' : 'allenamenti'} questo mese${day ? ` · <a href="#/progress/${ym(y, m)}">mostra tutto il mese</a>` : ''}</div></div>
  ${list.map((x) => `<div class="wo"><div class="num">✓</div><div style="flex:1"><div class="t">${esc(x.workoutTitle)}</div>
      <div class="muted small">${esc(x.programTitle)} · ${new Date(x.date).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })} · ${fmt(x.seconds)}</div>
      ${(x.scores || []).length ? x.scores.map((sc) => { const c = compareScore(x, sc); return `<div class="small"><span style="color:var(--accent)">${esc(sc.block)}: ${esc(scoreText(sc))}</span> <span class="cmp ${c.cls}">${c.cls === 'pr' ? '🏆' : ''}</span></div>`; }).join('')
        : Object.entries(x.results || {}).map(([k, v]) => `<div class="small" style="color:var(--accent)">${esc(k)}: ${esc(v)}</div>`).join('')}
      ${x.log?.items?.some((i) => i.load) ? `<div class="small muted">🏋️ ${x.log.items.filter((i) => i.load).map((i) => `${esc(i.name)} ${esc(i.load)}`).join(' · ')}</div>` : ''}</div></div>`).join('')
    || (day ? '<div class="empty">Nessun allenamento in questo giorno.</div>' : '')}`;
}

function weightChart(ws) {
  if (ws.length < 2) return `<div class="muted small">${ws.length ? `Ultimo peso: <b>${ws[0].kg} kg</b>. ` : ''}Segna il peso una volta a settimana per vedere il grafico.</div>`;
  const W = 320, H = 110, pad = 10;
  const ks = ws.map((w) => w.kg), lo = Math.min(...ks) - 0.5, hi = Math.max(...ks) + 0.5;
  const pts = ws.map((w, i) => [pad + (i / (ws.length - 1)) * (W - 2 * pad), pad + (1 - (w.kg - lo) / (hi - lo)) * (H - 2 * pad)]);
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Andamento del peso">
    <polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    ${pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="${i === pts.length - 1 ? 4.5 : 2.5}" fill="var(--accent)"><title>${ws[i].date}: ${ws[i].kg} kg</title></circle>`).join('')}</svg>`;
}

// ---- cibo (conta calorie e macro) ------------------------------------------------
// Fattore attività dagli allenamenti a settimana (giorni scelti nel profilo).
const activityFactor = (n) => (n <= 0 ? 1.2 : n <= 2 ? 1.375 : n <= 4 ? 1.55 : n <= 6 ? 1.725 : 1.9);
// test calorie: lavoro + passi al giorno + allenamenti a settimana (senza test: solo gli allenamenti)
const JOBS = [['sed', 'Sedentario', 'scrivania, auto, poco in piedi', 1.2], ['light', 'Leggermente attivo', 'in piedi o in giro una parte del giorno', 1.35], ['active', 'Molto attivo', 'lavoro fisico, sempre in movimento', 1.5]];
const STEPS = [['s1', 'Meno di 5.000', 0], ['s2', '5.000 – 8.000', 0.05], ['s3', '8.000 – 12.000', 0.1], ['s4', 'Più di 12.000', 0.15]];
const GOALS = [['lose', 'Perdere peso', 'circa −18% di calorie'], ['maintain', 'Mantenermi', 'calorie per restare così'], ['gain', 'Mettere massa', 'circa +10% di calorie']];
const palOf = (pr) => { const n = (pr.trainingDays || []).length; if (!pr.job) return activityFactor(n);
  return Math.min(2, (JOBS.find((j) => j[0] === pr.job)?.[3] || 1.2) + (STEPS.find((x) => x[0] === pr.steps)?.[2] || 0) + n * 0.035); };
const MACRO_PRESETS = [['Bilanciato', 30, 40, 30], ['Più proteine', 40, 35, 25], ['Low carb', 35, 25, 40], ['Più carboidrati', 25, 50, 25]];
function targets() {
  const pr = ME.profile, n = ME.nutrition;
  const kg = ME.weights.at(-1)?.kg;
  let kcal = Number(n.kcal) || 0, auto = false;
  if (!kcal) {
    if (!kg || !pr.heightCm || !pr.birthYear || !pr.sex) return null;
    const age = new Date().getFullYear() - Number(pr.birthYear);
    const bmr = 10 * kg + 6.25 * Number(pr.heightCm) - 5 * age + (pr.sex === 'M' ? 5 : -161); // Mifflin-St Jeor
    const tdee = bmr * palOf(pr);
    kcal = Math.round((pr.job ? tdee * ({ lose: 0.82, maintain: 1, gain: 1.1 }[pr.goal] || 1) : tdee + ({ lose: -400, maintain: 0, gain: 300 }[pr.goal] || 0)) / 10) * 10;
    auto = true;
  }
  // dopo il test: proteine 2 g per kg di peso, grassi 25%, il resto carboidrati (i macro scelti a mano tolgono protKg)
  if (pr.protKg && kg && n.by !== 'coach') { const p = Math.round(kg * pr.protKg), f = Math.round((kcal * 0.25) / 9); return { kcal, auto, p, f, c: Math.max(0, Math.round((kcal - p * 4 - f * 9) / 4)) }; }
  return { kcal, auto, p: Math.round((kcal * n.p) / 100 / 4), c: Math.round((kcal * n.c) / 100 / 4), f: Math.round((kcal * n.f) / 100 / 9) };
}
const MEALS = ['Colazione', 'Pranzo', 'Cena', 'Spuntino'];
const macroBar = (label, val, tgt, color) => `<div class="mac"><div class="row between small"><span>${label}</span><span><b>${val}</b>${tgt ? ` / ${tgt} g` : ' g'}</span></div><div class="meter thin"><i style="width:${tgt ? Math.min(100, (val / tgt) * 100) : 0}%;background:${color}"></i></div></div>`;
function foodView(day) {
  const d = day || todayIso();
  const items = ME.food.filter((f) => f.date === d);
  const sum = (k) => items.reduce((a, f) => a + (f[k] || 0), 0);
  const kcal = sum('kcal');
  const tg = targets();
  const n = ME.nutrition;
  const coach = n.by === 'coach';
  const shift = (x) => iso(new Date(new Date(d + 'T12:00').getTime() + x * DAY));
  const recent = [...new Map(ME.food.slice().reverse().map((f) => [f.name.toLowerCase(), f])).values()].slice(0, 8);
  const hour = new Date().getHours();
  const defMeal = hour < 11 ? 'Colazione' : hour < 16 ? 'Pranzo' : hour < 22 ? 'Cena' : 'Spuntino';
  page('food', `<div class="h1">Cibo</div>${foodTabs('diary')}
    ${!coach && !ME.profile.job ? `<a class="card caltest" href="#/food/test"><div class="lab">1 minuto</div><b>Calcola le tue calorie</b><div class="muted small">Peso, altezza, allenamenti, passi e lavoro: ti dico quanto mangiare per perdere peso o mettere massa.</div><span class="btn primary block" style="margin-top:12px">Fai il test</span></a>` : ''}
    <div class="row between daynav"><a class="sbtn" href="#/food/${shift(-1)}">‹</a><b>${d === todayIso() ? 'Oggi' : new Date(d + 'T12:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'short' })}</b>${d < todayIso() ? `<a class="sbtn" href="#/food/${shift(1)}">›</a>` : '<span class="sbtn" style="opacity:.3">›</span>'}</div>
    <div class="card">
      ${tg ? `<div class="kcal"><b>${kcal}</b><span>/ ${tg.kcal} kcal</span></div><div class="meter"><i style="width:${Math.min(100, (kcal / tg.kcal) * 100)}%;${kcal > tg.kcal ? 'background:#ff6b6b' : ''}"></i></div>
        <div class="muted small" style="margin:-4px 0 10px">${tg.kcal - kcal >= 0 ? `Ti restano ${tg.kcal - kcal} kcal` : `Sei sopra di ${kcal - tg.kcal} kcal`}</div>
        ${macroBar(`Proteine ${n.p}%`, sum('protein'), tg.p, 'var(--accent)')}${macroBar(`Carboidrati ${n.c}%`, sum('carbs'), tg.c, '#3aa0ff')}${macroBar(`Grassi ${n.f}%`, sum('fat'), tg.f, '#f5c542')}`
        : `<div class="kcal"><b>${kcal}</b><span>kcal</span></div><div class="muted small">Fai il <a href="#/food/test">test delle calorie</a>: calcolo io le tue calorie e i tuoi macro.</div>`}
    </div>
    <div class="card form">
      <div class="row"><input id="fq" type="search" placeholder="🔍 Cerca un cibo…" autocomplete="off" style="flex:2"><select id="fmeal" style="flex:1">${MEALS.map((m) => `<option ${m === defMeal ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
      <div id="fres" class="fres"></div><div id="fpick"></div>
      <div class="muted small">Valori medi indicativi per 100 g: scegli il cibo, scrivi i grammi e calcolo io calorie e macro.</div>
    </div>
    <form class="card form" id="fform">
      <div class="muted small" style="margin-top:0"><b>Non lo trovi?</b> Scrivilo tu:</div>
      <div class="row"><input name="name" placeholder="Cosa hai mangiato?" required style="flex:2"><input type="hidden" name="meal"></div>
      <div class="row four"><input name="kcal" type="number" min="0" placeholder="kcal"><input name="protein" type="number" min="0" placeholder="P g"><input name="carbs" type="number" min="0" placeholder="C g"><input name="fat" type="number" min="0" placeholder="G g"></div>
      <div class="muted small" style="margin-top:-4px">Se non sai le kcal, scrivi solo i grammi dei macro: le calcolo io.</div>
      <button class="btn primary block">Aggiungi</button>
      ${recent.length ? `<div class="muted small">Aggiungi di nuovo:</div><div class="row">${recent.map((f, i) => `<button type="button" class="sbtn" data-re="${i}">${esc(f.name)} · ${f.kcal}</button>`).join('')}</div>` : ''}
    </form>
    ${MEALS.map((m) => { const xs = items.filter((f) => f.meal === m); return xs.length ? `<div class="h2">${m} <span class="muted small">${xs.reduce((a, f) => a + f.kcal, 0)} kcal</span></div>${xs.map((f) => `<div class="food"><div><b>${esc(f.name)}</b><div class="muted small">${f.kcal} kcal · P ${f.protein || 0} · C ${f.carbs || 0} · G ${f.fat || 0}</div></div><button class="sbtn ghost" data-delf="${f.id}">✕</button></div>`).join('')}` : ''; }).join('')}
    ${!items.length ? '<div class="empty">Niente segnato per questa giornata.</div>' : ''}
    <div class="h2" id="mymac">Le tue calorie e i tuoi macro</div>
    <div class="card">
      ${coach ? `<div class="pill accent">Impostati dal tuo coach${n.coach ? ` · ${esc(n.coach)}` : ''}</div>
        <div class="macpct"><span><b>${n.p}%</b>Proteine</span><span><b>${n.c}%</b>Carboidrati</span><span><b>${n.f}%</b>Grassi</span></div>
        ${n.kcal ? `<div class="muted small">Calorie giornaliere: <b>${esc(n.kcal)}</b> kcal</div>` : ''}${n.note ? `<div class="note-coach">${esc(n.note).replace(/\n/g, '<br>')}</div>` : ''}`
      : `<div class="muted small" style="margin-bottom:10px">Scegli come dividere le calorie. Le percentuali devono fare 100.</div>
        <div class="row">${MACRO_PRESETS.map(([l, p, c, f]) => `<button class="sbtn ${n.p === p && n.c === c && n.f === f ? 'on' : ''}" data-preset="${p},${c},${f}">${l}</button>`).join('')}</div>
        <form id="kform" class="row" style="margin-top:12px;align-items:center;gap:8px"><label style="flex:1">Calorie al giorno<input name="kcal" type="number" min="1000" max="6000" step="10" inputmode="numeric" placeholder="${tg?.auto ? `calcolo io: ${tg.kcal}` : 'calcolo io'}" value="${esc(n.kcal || '')}"></label><button class="btn primary">Salva</button></form>
        <div class="muted small">${n.kcal ? 'Calorie scelte da te. Svuota il campo e salva per tornare al calcolo automatico.' : 'Lascia vuoto e le calcolo io dal tuo test.'} <a href="#/food/test">${ME.profile.job ? 'Rifai il test' : 'Fai il test'}</a></div>
        <form id="mform" class="row four" style="margin-top:12px"><label>P %<input name="p" type="number" min="0" max="100" value="${n.p}"></label><label>C %<input name="c" type="number" min="0" max="100" value="${n.c}"></label><label>G %<input name="f" type="number" min="0" max="100" value="${n.f}"></label><button class="btn primary">Salva</button></form>
        <div class="muted small" id="msum"></div>`}
    </div>`);
  const add = async (f) => { try { ME.food.push(await api('/api/me/food', 'POST', { ...f, date: d })); foodView(day); } catch (err) { toast(err.message, true); } };
  // ricerca nel database: tutte le parole devono comparire nel nome (senza accenti)
  const nrm = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const fq = document.getElementById('fq'), fres = document.getElementById('fres'), fpick = document.getElementById('fpick');
  const meal = () => document.getElementById('fmeal').value;
  fq.oninput = () => {
    const words = nrm(fq.value).split(/\s+/).filter(Boolean);
    const hits = words.length ? FOODS.filter((f) => words.every((w) => nrm(f[0]).includes(w))).slice(0, 8) : [];
    fres.innerHTML = hits.map((f) => `<button type="button" data-food="${FOODS.indexOf(f)}"><b>${esc(f[0])}</b><span>${f[1]} kcal / 100 g</span></button>`).join('') || (words.length ? '<div class="muted small">Nessun risultato: scrivilo a mano qui sotto.</div>' : '');
  };
  fres.onclick = (e) => {
    const b = e.target.closest('[data-food]'); if (!b) return;
    const [name, k, p, c, g, por] = FOODS[Number(b.dataset.food)];
    fres.innerHTML = ''; fq.value = '';
    fpick.innerHTML = `<div class="fpick"><b>${esc(name)}</b>
      <div class="row" style="align-items:center;gap:8px;margin-top:8px"><input id="fg" type="number" min="1" inputmode="numeric" value="${por}" style="width:90px"><span>grammi</span>
        <button type="button" class="sbtn" data-g="${por}">porzione ${por} g</button><button type="button" class="sbtn" data-g="100">100 g</button></div>
      <div class="fcalc" id="fcalc"></div><button type="button" class="btn primary block" id="fadd">Aggiungi a ${esc(meal())}</button></div>`;
    const calc = () => { const q = (Number(document.getElementById('fg').value) || 0) / 100; return { kcal: Math.round(k * q), protein: Math.round(p * q * 10) / 10, carbs: Math.round(c * q * 10) / 10, fat: Math.round(g * q * 10) / 10, grams: Math.round(q * 100) }; };
    const show = () => { const v = calc(); document.getElementById('fcalc').innerHTML = `<b>${v.kcal} kcal</b> · P ${v.protein} g · C ${v.carbs} g · G ${v.fat} g`; };
    document.getElementById('fg').oninput = show;
    fpick.querySelectorAll('[data-g]').forEach((x) => (x.onclick = () => { document.getElementById('fg').value = x.dataset.g; show(); }));
    document.getElementById('fadd').onclick = () => { const v = calc(); if (!v.grams) return toast('Scrivi i grammi', true); add({ name: `${name} · ${v.grams} g`, kcal: v.kcal, protein: v.protein, carbs: v.carbs, fat: v.fat, meal: meal() }); };
    show();
  };
  document.getElementById('fform').onsubmit = (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    f.meal = meal();
    if (!Number(f.kcal) && !Number(f.protein) && !Number(f.carbs) && !Number(f.fat)) return toast('Scrivi le kcal o almeno un macro', true);
    add(f);
  };
  $app.querySelectorAll('[data-re]').forEach((b) => (b.onclick = () => { const f = recent[Number(b.dataset.re)]; add({ name: f.name, kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat, meal: meal() }); }));
  $app.querySelectorAll('[data-delf]').forEach((b) => (b.onclick = async () => { await api(`/api/me/food/${b.dataset.delf}`, 'DELETE'); ME.food = ME.food.filter((x) => x.id !== b.dataset.delf); foodView(day); }));
  const saveMacros = async (p, c, f) => { try { ME = await api('/api/me', 'PUT', { profile: { protKg: '' }, nutrition: { p, c, f } }); toast('Macro salvati'); foodView(day); } catch (err) { toast(err.message, true); } };
  $app.querySelectorAll('[data-preset]').forEach((b) => (b.onclick = () => saveMacros(...b.dataset.preset.split(',').map(Number))));
  const kf = document.getElementById('kform');
  if (kf) kf.onsubmit = async (e) => { e.preventDefault(); const k = Number(kf.kcal.value) || '';
    if (k && (k < 1000 || k > 6000)) return toast('Scrivi un numero tra 1000 e 6000', true);
    try { ME = await api('/api/me', 'PUT', { nutrition: { p: n.p, c: n.c, f: n.f, kcal: k } }); toast(k ? 'Calorie salvate' : 'Torno al calcolo automatico'); foodView(day); } catch (err) { toast(err.message, true); } };
  const mf = document.getElementById('mform');
  if (mf) {
    const upd = () => { const t = ['p', 'c', 'f'].reduce((a, k) => a + (Number(mf[k].value) || 0), 0); document.getElementById('msum').textContent = `Totale ${t}%${t === 100 ? ' ✓' : ' (deve fare 100)'}`; };
    mf.oninput = upd; upd();
    mf.onsubmit = (e) => { e.preventDefault(); saveMacros(Number(mf.p.value), Number(mf.c.value), Number(mf.f.value)); };
  }
}

// ---- test delle calorie: dati → obiettivo → calorie e macro ----
function calTestView() {
  if (ME.nutrition.by === 'coach') { location.hash = '#/food'; return; }
  const pr = ME.profile, kg = ME.weights.at(-1)?.kg || ME.quiz?.kg || '', n = (pr.trainingDays || []).length || 3;
  const chips = (name, opts, cur) => `<div class="qchips" data-name="${name}">${opts.map(([v, l, d]) => `<button type="button" class="qchip ${String(cur) === String(v) ? 'on' : ''}" data-v="${v}">${l}${typeof d === 'string' ? `<small>${d}</small>` : ''}</button>`).join('')}</div>`;
  page('food', `<a class="back" href="#/food">‹ Cibo</a><div class="h1">Le tue <em>calorie</em></div>
    <div class="muted" style="margin:-6px 0 14px">Rispondi e calcolo io calorie e macro. Puoi rifarlo quando vuoi.</div>
    <form class="card form ctest" id="ctest">
      <div class="lab">Su di te</div>
      <div class="qgrid"><label>Peso<input name="kg" type="number" inputmode="decimal" step="0.1" min="30" max="250" value="${esc(kg)}" placeholder="kg" required></label>
        <label>Altezza<input name="h" type="number" inputmode="numeric" min="120" max="230" value="${esc(pr.heightCm || ME.quiz?.heightCm || '')}" placeholder="cm" required></label>
        <label>Anno di nascita<input name="by" type="number" inputmode="numeric" min="1930" max="2015" value="${esc(pr.birthYear || '')}" placeholder="es. 1988" required></label></div>
      ${chips('sex', [['M', 'Uomo'], ['F', 'Donna']], pr.sex)}
      <div class="lab">Quante volte ti alleni a settimana?</div>${chips('n', [2, 3, 4, 5, 6].map((x) => [x, String(x)]), n)}
      <div class="lab">Quanti passi fai al giorno, oggi?</div>${chips('steps', STEPS, pr.steps)}
      <div class="lab">Che lavoro fai?</div>${chips('job', JOBS, pr.job)}
      <div class="lab">Il tuo obiettivo</div>${chips('goal', GOALS, pr.job ? pr.goal : '')}
      <button class="btn primary block" style="margin-top:16px">Calcola le mie calorie</button>
    </form>`);
  const f = document.getElementById('ctest');
  f.querySelectorAll('.qchips').forEach((g) => (g.onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; g.querySelectorAll('.qchip').forEach((x) => x.classList.toggle('on', x === b)); }));
  f.onsubmit = async (e) => {
    e.preventDefault();
    const v = (k) => f.querySelector(`[data-name="${k}"] .on`)?.dataset.v;
    const miss = [['sex', 'uomo o donna'], ['steps', 'i passi'], ['job', 'il lavoro'], ['goal', "l'obiettivo"]].find(([k]) => !v(k));
    if (miss) return toast(`Scegli ${miss[1]}`, true);
    const num = Number(v('n')), days = { 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5], 6: [1, 2, 3, 4, 5, 6] }[num];
    const profile = { heightCm: f.h.value, birthYear: f.by.value, sex: v('sex'), steps: v('steps'), job: v('job'), goal: v('goal'), calTest: todayIso() };
    if ((pr.trainingDays || []).length !== num) profile.trainingDays = days; // stessi giorni di prima se il numero non cambia
    try {
      if (Number(f.kg.value) !== Number(ME.weights.at(-1)?.kg)) ME.weights = await api('/api/me/weight', 'PUT', { date: todayIso(), kg: f.kg.value });
      // col test si torna al calcolo automatico: proteine 2 g per kg, grassi 25%, il resto carboidrati (percentuali solo indicative)
      ME = await api('/api/me', 'PUT', { profile: { ...profile, protKg: 2 }, nutrition: { p: ME.nutrition.p, c: ME.nutrition.c, f: ME.nutrition.f, kcal: '' } });
      const tg = targets();
      if (tg) { const pp = Math.round((tg.p * 4 / tg.kcal) * 100), ff = 25; ME = await api('/api/me', 'PUT', { nutrition: { p: pp, c: 100 - pp - ff, f: ff, kcal: '' } }); }
      calResult();
    } catch (err) { toast(err.message, true); }
  };
}
function calResult() {
  const tg = targets(), g = GOALS.find((x) => x[0] === ME.profile.goal) || GOALS[1];
  if (!tg) { location.hash = '#/food'; return; }
  page('food', `<a class="back" href="#/food">‹ Cibo</a><div class="h1">Ecco le tue <em>calorie</em></div>
    <div class="card" style="text-align:center"><div class="lab">${esc(g[1])}</div><div class="kcal" style="justify-content:center"><b>${tg.kcal}</b><span>kcal al giorno</span></div>
      <div class="macpct"><span><b>${tg.p} g</b>Proteine</span><span><b>${tg.c} g</b>Carboidrati</span><span><b>${tg.f} g</b>Grassi</span></div>
      <div class="muted small" style="margin-top:10px">${ME.profile.goal === 'lose' ? 'Un taglio moderato: perdi peso senza perdere forza. Tieni alte le proteine.' : ME.profile.goal === 'gain' ? 'Un piccolo surplus: metti massa senza ingrassare troppo. Allenati con costanza e mangia le proteine.' : 'Le calorie per restare come sei, allenandoti.'} Pesati una volta a settimana: se in 2-3 settimane non cambia niente, rifai il test o aggiusta di 100-200 kcal.</div></div>
    ${ME.recipes ? '<a class="btn primary block" href="#/food/ricette">🍽️ Vedi le ricette sui tuoi macro</a>' : ''}
    <a class="btn block" style="margin-top:10px" href="#/food">Vai al diario</a>`);
}

// ---- ricette che si adattano ai macro (per ora coach e, se acceso, coaching online) ----
const foodTabs = (on) => (ME.recipes ? `<div class="seg"><a href="#/food" class="${on === 'diary' ? 'on' : ''}">Diario</a><a href="#/food/ricette" class="${on === 'recipes' ? 'on' : ''}">Ricette</a></div>` : '');
let RECIPES = null;
const loadRecipes = async () => (RECIPES ||= await api('/api/recipes'));
const RMEALS = Object.keys(DEF_PLAN), RDIETS = ['Mediterranea', 'Vegetariana', 'Vegana', 'Animal based'];
const mealPlan = () => ({ ...DEF_PLAN, ...(ME.profile.mealPlan || {}) });
const eatenToday = () => ME.food.filter((f) => f.date === todayIso());
const mealsTxt = (xs) => { const a = [...new Set(xs.map((f) => (f.meal || 'altro').toLowerCase()))]; return a.length > 1 ? `${a.slice(0, -1).join(', ')} e ${a.at(-1)}` : a[0]; };
// cosa dice la ricetta su quello che hai già mangiato oggi
const leftNote = (L, m, plan) => {
  const e = eatenToday(); if (!L.left) return '';
  if (L.over) return `Oggi hai già segnato ${e.reduce((a, f) => a + (Number(f.kcal) || 0), 0)} kcal: hai finito le calorie della giornata, ti mostro la porzione normale.`;
  const l = L.left, r = (x) => Math.max(0, Math.round(x));
  return `Oggi hai già segnato ${mealsTxt(e)}: ti mancano <b>${r(l.kcal)} kcal</b> · P ${r(l.p)} · C ${r(l.c)} · G ${r(l.f)}. ${L.last ? `Questa ${m.toLowerCase()} copre tutto quello che manca.` : `Questo pasto ne copre il ${Math.round(L.q * 100)}%, il resto va ${m === 'Spuntino' ? 'agli altri pasti' : 'allo spuntino e agli altri pasti che non hai ancora fatto'}.`}`;
};
async function recipesView(meal, diet) {
  const list = await loadRecipes(), tg = targets(), plan = mealPlan();
  const m = RMEALS.includes(meal) ? meal : '', dt = RDIETS.includes(diet) ? diet : '';
  const go = (a, b) => `#/food/ricette/${encodeURIComponent(a)}/${encodeURIComponent(b)}`;
  const nrm = (x) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const eat = eatenToday(), card = (r) => { const ml = m || r.meals.find((x) => plan[x]) || r.meals[0], v = scaleRecipe(r, mealTargetLeft(tg, ml, plan, eat).t);
    return `<a class="rcard" href="#/food/ricetta/${r.id}/${encodeURIComponent(ml)}" data-q="${esc(nrm(`${r.title} ${r.ing.map((i) => i.n).join(' ')}`))}"><img src="${r.img}" alt="" loading="lazy"><b>${esc(r.title)}</b><span>${v.kcal} kcal · P ${v.p} · C ${v.c} · G ${v.f}</span></a>`; };
  page('food', `<div class="h1">Cibo</div>${foodTabs('recipes')}
    <div class="muted small" style="margin:-6px 0 10px">${tg ? `Le dosi sono già calcolate sui <b>tuoi macro</b> (${tg.kcal} kcal al giorno${ME.nutrition.by === 'coach' ? ', decise dal tuo coach' : ` · <a href="#/food/macro">cambia</a>`}) per il pasto scelto${eat.length ? `, togliendo quello che hai già segnato oggi nel diario (${eat.reduce((a, f) => a + (Number(f.kcal) || 0), 0)} kcal)` : ''}.` : 'Metti peso, altezza, sesso e anno di nascita nel <a href="#/profile">profilo</a>: adatto le dosi ai tuoi macro. Per ora vedi la porzione base.'}</div>
    <div class="card mplan"><b>I tuoi pasti al giorno</b><div class="muted small">Tocca quelli che fai: le calorie si dividono solo tra questi.</div>
      <div class="row">${['Colazione', 'Pranzo', 'Cena'].map((x) => `<button class="sbtn ${plan[x] ? 'on' : ''}" data-mp="${x}">${x}</button>`).join('')}</div>
      <div class="row" style="align-items:center"><span class="small">Spuntini</span>${[0, 1, 2].map((n) => `<button class="sbtn ${plan.Spuntino === n ? 'on' : ''}" data-sn="${n}">${n}</button>`).join('')}</div>
      <div class="muted small">${RMEALS.filter((x) => plan[x]).map((x) => `${plan[x] > 1 ? `${plan[x]} × ` : ''}${x.toLowerCase()} ${Math.round(mealShare(plan, x) * 100)}%`).join(' · ')}</div></div>
    <div class="lbl3">Tipologia</div><div class="chips">${['', ...RDIETS].map((x) => `<a class="${x === dt ? 'on' : ''}" href="${go(m, x)}">${x || 'Tutte'}</a>`).join('')}</div>
    <div class="lbl3">Pasto</div><div class="chips">${['', ...RMEALS].map((x) => `<a class="${x === m ? 'on' : ''}" href="${go(x, dt)}">${x || 'Tutti'}</a>`).join('')}</div>
    <input type="search" class="tsearch" id="rq" placeholder="🔍 Cerca una ricetta o un ingrediente…">
    <div class="rgrid" id="rgrid">${list.filter((r) => (!m || r.meals.includes(m)) && (!dt || r.diet.includes(dt))).map(card).join('')}</div>
    <div class="empty" id="rnone" hidden>Nessuna ricetta trovata.</div>`);
  const savePlan = async (pl) => { if (!['Colazione', 'Pranzo', 'Cena'].some((x) => pl[x]) && !pl.Spuntino) return toast('Scegli almeno un pasto', true);
    try { ME = await api('/api/me', 'PUT', { profile: { mealPlan: pl } }); recipesView(m, dt); } catch (e) { toast(e.message, true); } };
  $app.querySelectorAll('[data-mp]').forEach((b) => (b.onclick = () => savePlan({ ...plan, [b.dataset.mp]: plan[b.dataset.mp] ? 0 : 1 })));
  $app.querySelectorAll('[data-sn]').forEach((b) => (b.onclick = () => savePlan({ ...plan, Spuntino: Number(b.dataset.sn) })));
  const q = document.getElementById('rq');
  q.oninput = () => { const w = nrm(q.value).split(/\s+/).filter(Boolean); let n = 0;
    document.querySelectorAll('.rcard').forEach((c) => { const ok = w.every((x) => c.dataset.q.includes(x)); c.hidden = !ok; n += ok; }); document.getElementById('rnone').hidden = !!n; };
}
async function recipeView(id, meal) {
  const r = (await loadRecipes()).find((x) => x.id === id); if (!r) return recipesView('');
  const plan = mealPlan(), m = r.meals.includes(meal) ? meal : r.meals.find((x) => plan[x]) || r.meals[0], tg = targets(), L = mealTargetLeft(tg, m, plan, eatenToday()), mt = L.t;
  const v = scaleRecipe(r, mt), base = scaleRecipe(r, null);
  const cell = (l, a, b) => `<span><b>${a}</b>${l}${b != null ? `<i>obiettivo ${Math.round(b)}</i>` : ''}</span>`;
  page('food', `<a class="back" href="#/food/ricette">‹ Ricette</a>
    <div class="rhero"><img src="${r.img}" alt=""></div>
    <div class="h1" style="font-size:26px">${esc(r.title)}</div>
    <div class="row" style="gap:6px;margin:-2px 0 8px;flex-wrap:wrap">${r.diet.map((d) => `<span class="pill">${esc(d)}</span>`).join('')}</div>
    <div class="muted small" style="margin:-4px 0 10px">Per quale pasto? Le dosi cambiano in base a quanto deve pesare il pasto nella tua giornata.</div>
    <div class="chips">${r.meals.map((x) => `<a class="chip ${x === m ? 'on' : ''}" href="#/food/ricetta/${r.id}/${encodeURIComponent(x)}">${x}</a>`).join('')}</div>
    <div class="card"><div class="rmac">${cell('kcal', v.kcal, mt?.kcal)}${cell('Proteine', v.p + ' g', mt?.p)}${cell('Carboidrati', v.c + ' g', mt?.c)}${cell('Grassi', v.f + ' g', mt?.f)}</div>
      <div class="muted small">${tg && L.left && !L.over ? `${leftNote(L, m, plan)} Porzione base: ${base.kcal} kcal.` : tg ? `${L.over ? leftNote(L, m, plan) + ' ' : ''}Calcolata sui tuoi macro: ${Math.round(mealShare(plan, m) * 100)}% della giornata (${plan[m] ? `${m.toLowerCase()}${plan[m] > 1 ? ', uno dei tuoi spuntini' : ''}` : `${m.toLowerCase()} come pasto in più: di solito non lo fai`}). Porzione base: ${base.kcal} kcal.` : 'Porzione base. Completa il <a href="#/profile">profilo</a> per avere le dosi sui tuoi macro.'}</div></div>
    <div class="h2">Ingredienti</div>
    <div class="card ring">${v.items.map((i) => `<div class="row between"><span>${esc(i.n)}</span><b>${qty(i)}</b></div>`).join('')}</div>
    <div class="h2">Preparazione</div><div class="card"><div>${esc(r.prep)}</div></div>
    ${r.subs?.length ? `<div class="h2">Sostituzioni</div><div class="card ring">${r.subs.map((x) => `<div class="row between"><span>${esc(x.ingrediente)}</span><span class="muted">→ ${esc(x.alternativa)}</span></div>`).join('')}</div>` : ''}
    <button class="btn primary block" id="radd" style="margin-top:14px">Aggiungi al diario · ${esc(m)}</button>
    <div class="muted small" style="margin:10px 2px 20px">Valori medi indicativi (tabelle CREA/USDA). Pesa gli alimenti come indicato: crudi se non è scritto "cotto".</div>`);
  document.getElementById('radd').onclick = async () => {
    try { ME.food.push(await api('/api/me/food', 'POST', { date: todayIso(), name: r.title, kcal: v.kcal, protein: v.p, carbs: v.c, fat: v.f, meal: m })); toast(`Aggiunta a ${m}`); location.hash = '#/food'; } catch (e) { toast(e.message, true); }
  };
}

// ---- profilo -------------------------------------------------------------------
function accessInfo() {
  if (ME.trial) return `<span class="pill accent">Prova gratuita · ${trialLeft() === 1 ? 'ultimo giorno' : `${trialLeft()} giorni rimasti`}</span>`;
  if (!ME.accessUntil) return '<span class="pill">Abbonamento non attivo</span>';
  const left = Math.ceil((new Date(ME.accessUntil + 'T23:59').getTime() - Date.now()) / DAY);
  const date = new Date(ME.accessUntil + 'T12:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
  return ME.paid ? `<span class="pill ${left <= 7 ? 'accent' : 'ok'}">Attivo fino al ${date}${left <= 7 ? ` · ${left} ${left === 1 ? 'giorno' : 'giorni'}` : ''}</span>` : `<span class="pill">Scaduto il ${date}</span>`;
}
function profileView() {
  const pr = ME.profile;
  const days = [1, 2, 3, 4, 5, 6, 0];
  const kg = ME.weights.at(-1)?.kg || '';
  const c = ME.community;
  page('profile', `<a class="back" href="#/">‹ Oggi</a><div class="h1">Profilo</div>
    <div class="card"><div class="row" style="gap:14px">${avatar(c.avatar, ME.name, 64)}<div style="flex:1"><b>Community</b><div class="muted small">${c.joined ? 'Sei nella community. La tua foto e la bio le vedono gli altri membri.' : 'Non sei ancora nella community.'}</div></div></div>
      <div class="row" style="margin-top:12px"><a class="btn ${c.joined ? '' : 'primary'}" href="#/community/edit" style="flex:1">${c.joined ? 'Modifica foto e bio' : 'Entra nella community'}</a>${c.joined ? '<button class="btn" id="leave">Esci</button>' : ''}</div></div>
    <div class="card"><div class="row between"><b>Abbonamento</b>${accessInfo()}</div>
      ${ME.stripe && ME.stripe.status !== 'canceled' && !STORE ? `<div class="muted small" style="margin-top:8px">${{ active: 'Si rinnova da solo con Stripe.', canceling: 'Disdetto: non si rinnova più, resta attivo fino alla scadenza.', past_due: 'L\'ultimo rinnovo non è passato: controlla la carta.' }[ME.stripe.status] || ''}</div>${SETTINGS.stripePortal ? `<a class="btn block" style="margin-top:12px" href="${esc(SETTINGS.stripePortal)}${SETTINGS.stripePortal.includes('?') ? '&' : '?'}prefilled_email=${encodeURIComponent(ME.email)}&locale=it" target="_blank" rel="noopener">Gestisci o disdici l'abbonamento</a>` : ''}`
        : hasPlans() ? `<a class="btn block" style="margin-top:12px" href="#/abbonati">${ME.paid ? 'Rinnova o cambia piano' : 'Scegli il tuo piano'}</a>` : ''}</div>
    <form class="card form" id="prof">
      <label>Nome<input name="name" value="${esc(ME.name)}"></label>
      <div class="muted small">${esc(ME.email)} · iscritto dal ${new Date(ME.joined).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })}</div>
      <div class="lbl2">Giorni in cui ti alleni</div>
      <div class="daypick">${days.map((d) => `<label><input type="checkbox" name="td" value="${d}" ${(pr.trainingDays || []).includes(d) ? 'checked' : ''}><span>${WD[d]}</span></label>`).join('')}</div>
      <div class="muted small" id="tdn"></div>
      <div class="row"><label style="flex:1">Peso (kg)<input name="kg" type="number" step="0.1" min="30" max="300" value="${esc(kg)}"></label>
        <label style="flex:1">Altezza (cm)<input name="heightCm" type="number" min="120" max="230" value="${esc(pr.heightCm)}"></label></div>
      <div class="row"><label style="flex:1">Sesso<select name="sex"><option value="">—</option><option value="M" ${pr.sex === 'M' ? 'selected' : ''}>Uomo</option><option value="F" ${pr.sex === 'F' ? 'selected' : ''}>Donna</option></select></label>
        <label style="flex:1">Anno di nascita<input name="birthYear" type="number" min="1930" max="2015" value="${esc(pr.birthYear)}"></label></div>
      <label>Obiettivo<select name="goal">${[['lose', 'Dimagrire'], ['maintain', 'Mantenere'], ['gain', 'Aumentare massa']].map(([v, l]) => `<option value="${v}" ${pr.goal === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <button class="btn primary block">Salva profilo</button>
    </form>
    <div class="card"><b>La tua attrezzatura</b><div class="muted small">In Allenamenti ti mostro prima i programmi che puoi fare con questi attrezzi.</div>
      <div class="qchips" id="myeq" style="margin-top:10px">${[['kb1', '1 kettlebell'], ['kb2', '2 o più kettlebell'], ['trx', 'TRX'], ['bar', 'Sbarra / parallele'], ['band', 'Elastici']].map(([v, l]) => `<button type="button" class="qchip ${(myEquip() || []).includes(v) ? 'on' : ''}" data-eq="${v}">${l}</button>`).join('')}</div></div>
    <div id="invcard"></div>
    <div id="pushcard"></div>
    <div id="coachbtn"></div>
    ${welcomeSrc() ? '<button class="btn block" style="margin-top:12px" id="rewatch">▶ Rivedi il video di benvenuto</button>' : ''}
    <button class="btn block" style="margin-top:12px" id="logout">Esci</button>
    <div style="text-align:center;margin:22px 0 6px"><button class="linkbtn muted small" id="delacc">Elimina il mio account</button> · <a class="muted small" href="/privacy" target="_blank" rel="noopener">Privacy</a></div>`);
  coachInfo().then((c) => { const el = document.getElementById('coachbtn'); if (el && c.coachRoom) el.innerHTML = `<a class="btn block" style="margin-top:12px" href="#/chat/${c.coachRoom}">💬 Scrivi ad Alessio${c.coach ? ` <span class="badge">${c.coach}</span>` : ''}</a>`; });
  const rw = document.getElementById('rewatch');
  if (rw) rw.onclick = () => welcomePlayer();
  document.getElementById('myeq').onclick = async (e) => {
    const b = e.target.closest('[data-eq]'); if (!b) return;
    b.classList.toggle('on');
    const equipment = [...document.querySelectorAll('#myeq .on')].map((x) => x.dataset.eq);
    try { Object.assign(ME, await api('/api/me/equipment', 'PUT', { equipment })); progCache.forEach((p) => relevel(p)); toast('Attrezzatura salvata'); } catch (err) { toast(err.message, true); }
  };
  const form = document.getElementById('prof');
  const tdn = () => { const n = form.querySelectorAll('[name=td]:checked').length; document.getElementById('tdn').textContent = `${n} allenamenti a settimana: li uso anche per calcolare le tue calorie.`; };
  form.addEventListener('change', tdn); tdn();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const profile = { trainingDays: f.getAll('td').map(Number), sex: f.get('sex'), birthYear: f.get('birthYear'), heightCm: f.get('heightCm'), goal: f.get('goal') };
    try {
      ME = await api('/api/me', 'PUT', { name: f.get('name'), profile });
      if (f.get('kg') && Number(f.get('kg')) !== Number(kg)) ME.weights = await api('/api/me/weight', 'PUT', { date: todayIso(), kg: f.get('kg') });
      toast('Profilo salvato');
    } catch (err) { toast(err.message, true); }
  };
  const lv = document.getElementById('leave');
  if (lv) lv.onclick = async () => { if (!confirm('Uscire dalla community? Non comparirai più tra i membri e non potrai scrivere in chat.')) return; ME = await api('/api/me/community', 'PUT', { joined: false }); profileView(); };
  document.getElementById('logout').onclick = async () => { await api('/api/auth/logout', 'POST'); ME = null; progCache.clear(); location.hash = '#/login'; };
  pushCard(document.getElementById('pushcard'));
  invCard(document.getElementById('invcard'));
  document.getElementById('delacc').onclick = async () => {
    const c = prompt('Vuoi cancellare il tuo account? Perdi allenamenti fatti, progressi e foto, e non si può tornare indietro.\n\nSe hai un abbonamento attivo, per disdirlo scrivi all\'assistenza.\n\nPer confermare scrivi ELIMINA');
    if (c === null) return;
    try { await api('/api/me/account', 'DELETE', { confirm: c }); ME = null; progCache.clear(); toast('Account cancellato'); location.hash = '#/login'; } catch (err) { toast(err.message, true); }
  };
}

// ---- piani di abbonamento ---------------------------------------------------------
// statistiche del funnel: ha guardato i piani / ha toccato un piano (solo per il conteggio, nessun dato in più)
const planEvent = (e) => { if (ME && ME.id !== 'admin-preview' && !STORE) fetch('/api/me/event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ e }) }).catch(() => {}); };
document.addEventListener('click', (ev) => { if (ev.target.closest?.('a.plan')) planEvent('plan'); });
function plansView() {
  planEvent('plans');
  page('', `<a class="back" href="#/">‹ Indietro</a><div class="h1">Scegli il tuo <em>piano</em></div>
    <div class="muted" style="margin-bottom:14px">${plans().some((x) => /stripe\.com/.test(x.url)) ? 'Tocca un piano e paga con carta: l\'accesso si attiva da solo appena hai pagato. Si rinnova in automatico e lo disdici quando vuoi dal Profilo.' : `Tocca un piano: si apre la pagina di pagamento. Usa la stessa email dell'app (<b>${esc(ME.email)}</b>): entro 24 ore attiviamo il tuo accesso.`}</div>
    ${plansHtml()}
    ${SETTINGS.extraAppUrl ? `<a class="btn block" style="margin-top:12px" href="${esc(SETTINGS.extraAppUrl)}" target="_blank" rel="noopener">${esc(SETTINGS.extraAppLabel || 'Scarica l\'app')}</a>` : ''}`);
}

// ---- abbonamento non attivo -----------------------------------------------------
function paywallView() {
  if (!STORE && plans().length) planEvent('plans');
  const expired = !!ME.accessUntil, trialOver = !expired && (!!ME.trialUntil || !!ME.trialUsed);
  const days = Number(SETTINGS.trialDays) || 7;
  stopPoll();
  document.querySelectorAll('.tutmodal, .photoview, .welcomeview').forEach((m) => m.remove()); // via finestre rimaste aperte sopra
  // schermata che non si chiude: niente barra in basso né altre pagine, solo abbonarsi (o uscire)
  $app.innerHTML = `<div class="wrap paywall"><div class="topbar">${brand(24)}</div>
    <div class="h1">${expired ? 'Abbonamento <em>scaduto</em>' : trialOver ? (ME.trialUsed ? 'Prova già <em>usata</em>' : 'Prova <em>finita</em>') : ME.trialAvailable ? `Prova gratis <em>${days} giorni</em>` : 'Quasi <em>dentro</em>'}</div>
    ${ME.trialAvailable ? `<div class="card trialcard">
      <p style="margin-top:0"><b>Allenati con noi gratis per ${days} giorni.</b> Hai accesso a una settimana di allenamenti con video, timer e voce guida, alla community e ai tuoi progressi.</p>
      <p class="muted small">Nessun pagamento e nessun rinnovo automatico: alla fine decidi tu se abbonarti.</p>
      <button class="btn primary block" id="starttrial">Inizia la prova gratuita</button></div>` : ''}
    <div class="card">
      ${STORE ? `<p style="margin-top:0">${expired ? `Il tuo accesso è scaduto il ${new Date(ME.accessUntil + 'T12:00').toLocaleDateString('it-IT')}. Progressi e storico restano salvati.`
        : trialOver ? 'La tua settimana di prova è finita. Progressi e storico restano salvati.'
        : ME.trialAvailable ? '' : 'Il tuo account è creato. Per sbloccare programmi e allenamenti serve un accesso attivo.'}</p>
      <p class="muted small">Hai già un accesso attivo? Entra con la stessa email (<b>${esc(ME.email)}</b>).</p>` : `
      <p style="margin-top:0">${expired ? `Il tuo accesso è scaduto il ${new Date(ME.accessUntil + 'T12:00').toLocaleDateString('it-IT')}. Rinnova per tornare ai tuoi allenamenti: progressi e storico restano salvati.`
        : trialOver ? `<span style="white-space:pre-line">${esc(SETTINGS.trialEndText || 'La tua settimana di prova è finita. Abbonati per sbloccare tutti i programmi e continuare da dove sei arrivato: progressi e storico restano salvati.')}</span>`
        : ME.trialAvailable ? 'Vuoi già tutto? Con l\'abbonamento sblocchi subito tutti i programmi e tutte le settimane.'
        : 'Il tuo account è creato. Per sbloccare programmi, challenge e allenamenti serve un abbonamento attivo.'}</p>
      <p class="muted small">Hai già pagato? Usa la stessa email (<b>${esc(ME.email)}</b>): ti attiviamo l'accesso il prima possibile.</p>`}
      ${plansHtml()}
      ${SETTINGS.extraAppUrl && !STORE ? `<a class="btn block" style="margin-top:8px" href="${esc(SETTINGS.extraAppUrl)}" target="_blank" rel="noopener">${esc(SETTINGS.extraAppLabel || 'Scarica l\'app')}</a>` : ''}
      ${SETTINGS.supportEmail ? `<a class="btn block" style="margin-top:8px" href="mailto:${esc(SETTINGS.supportEmail)}">Scrivici</a>` : ''}
      <button class="btn block" style="margin-top:8px" id="recheck">${STORE ? 'Ricontrolla il mio accesso' : 'Ho già pagato, ricontrolla'}</button>
    </div>
    <div style="text-align:center;margin:18px 0 8px"><button class="linkbtn muted small" id="pwout">Esci dall'account</button></div></div>`;
  document.getElementById('pwout').onclick = async () => { await api('/api/auth/logout', 'POST'); ME = null; progCache.clear(); location.hash = '#/login'; };
  const st = document.getElementById('starttrial');
  if (st) st.onclick = async () => { try { ME = await api('/api/me/trial', 'POST'); progCache.clear(); toast('Prova attivata: buon allenamento!'); location.hash = '#/'; route(); } catch (err) { toast(err.message, true); } };
  const pm = document.getElementById('plansmail');
  if (pm) pm.onclick = async () => { pm.disabled = true; try { const r = await api('/api/me/plans-mail', 'POST'); toast(`Email inviata a ${r.email}: controlla anche lo spam`); } catch (err) { toast(err.message, true); } finally { pm.disabled = false; } };
  document.getElementById('recheck').onclick = async () => { await refreshMe(); if (hasAccessNow()) { toast('Accesso attivo!'); route(); } else toast('Non ancora attivo: riprova più tardi', true); };
}

// ---- tutorial --------------------------------------------------------------------
const trainTabs = (on) => `<div class="seg"><a href="#/train" class="${on === 'programs' ? 'on' : ''}">${COACHING() ? 'La tua scheda' : 'Programmi'}</a><a href="#/tutorials" class="${on === 'tutorials' ? 'on' : ''}">Tutorial</a></div>`;
// ---- tutorial: aree con copertina (dalla categoria), percorso numerato, visti ✓, ricerca --------------
const tutThumb = (t) => t.cover || (ytId(t.videoUrl) ? `https://i.ytimg.com/vi/${ytId(t.videoUrl)}/hqdefault.jpg` : '');
const tutSort = (a, b) => (Number(a.order) || 999) - (Number(b.order) || 999) || String(a.title).localeCompare(b.title);
function tutAreas(list) {
  const m = new Map();
  for (const t of list.slice().sort(tutSort)) { const k = t.category || 'Altro'; if (!m.has(k)) m.set(k, []); m.get(k).push(t); }
  // prima l'area con il tutorial numero più basso (è quella "Inizia da qui")
  return [...m.entries()].map(([name, items]) => ({ name, items, first: Math.min(...items.map((t) => Number(t.order) || 999)) })).sort((a, b) => a.first - b.first || a.name.localeCompare(b.name));
}
const tutRow = (t, i, seen) => `<a class="tutrow ${t.locked ? 'locked' : ''}" href="#/tutorial/${t.id}"><div class="tth">${tutThumb(t) ? `<img src="${esc(tutThumb(t))}" alt="" loading="lazy" onerror="this.remove()">` : ''}<span class="tplay">${t.locked ? '🔒' : '▶'}</span>${seen.has(t.id) ? '<span class="tok">✓</span>' : ''}${t.minutes ? `<span class="tdur">${esc(t.minutes)} min</span>` : ''}</div>
  <div style="min-width:0">${i ? `<span class="tnum">${i}</span>` : ''}<b>${esc(t.title)}</b><div class="muted small">${t.locked ? "Con l'abbonamento" : [t.level !== 'Tutti' && t.level, seen.has(t.id) && 'visto'].filter(Boolean).map(esc).join(' · ') || esc(t.category || '')}</div></div></a>`;
async function tutorialsView(cat) {
  const list = await api('/api/tutorials');
  const seen = new Set(ME.tutSeen || []);
  const areas = tutAreas(list);
  if (cat) { // dentro un'area: copertina grande e percorso numerato
    const a = areas.find((x) => x.name === cat);
    if (!a) return (location.hash = '#/tutorials');
    const done = a.items.filter((t) => seen.has(t.id)).length;
    return page('train', `<a class="back" href="#/tutorials">‹ Tutorial</a>
      <div class="tarea-hero">${tutThumb(a.items[0]) ? `<img src="${esc(tutThumb(a.items[0]))}" alt="" onerror="this.remove()">` : ''}<div class="t"><b>${esc(a.name)}</b><span>${a.items.length} tutorial${done ? ` · ${done} ${done === 1 ? 'visto' : 'visti'}` : ''}</span></div></div>
      ${a.items.map((t, i) => tutRow(t, i + 1, seen)).join('')}`);
  }
  page('train', `<div class="h1">Allena<em>menti</em></div>${trainTabs('tutorials')}
    ${list.length ? `<input type="search" class="tsearch" id="tsearch" placeholder="🔍 Cerca un esercizio (es. swing, muscle up)…">
    <div id="tres"></div>
    <div class="tareas" id="tareas">${areas.map((a, i) => { const done = a.items.filter((t) => seen.has(t.id)).length;
      return `<a class="tarea ${i === 0 && areas.length > 2 ? 'big' : ''}" href="#/tutorials/${encodeURIComponent(a.name)}">${tutThumb(a.items[0]) ? `<img src="${esc(tutThumb(a.items[0]))}" alt="" loading="lazy" onerror="this.remove()">` : ''}${i === 0 && areas.length > 2 ? '<span class="ttag">Inizia da qui</span>' : ''}
        <div class="t"><b>${esc(a.name)}</b><span>${a.items.length} tutorial${done ? ` · ${done} ${done === 1 ? 'visto' : 'visti'}` : ''}</span><div class="tbar"><i style="width:${Math.round((done / a.items.length) * 100)}%"></i></div></div></a>`; }).join('')}</div>`
    : '<div class="empty">🎬 I tutorial approfonditi sugli esercizi più tecnici arrivano a breve.</div>'}`);
  const q = document.getElementById('tsearch');
  if (q) q.oninput = () => {
    const v = q.value.trim().toLowerCase();
    document.getElementById('tareas').hidden = !!v;
    document.getElementById('tres').innerHTML = !v ? '' : list.filter((t) => `${t.title} ${t.category} ${t.exerciseName} ${t.description}`.toLowerCase().includes(v)).sort(tutSort).map((t) => tutRow(t, 0, seen)).join('') || '<div class="empty">Nessun tutorial trovato.</div>';
  };
}
// schermo intero girato in orizzontale (Android/PC; su iPhone c'è il tasto schermo intero di YouTube, che gira da solo)
const canFull = () => !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
async function landscapeFull(el) {
  if (!el) return;
  try { await (el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen()); } catch { return; }
  try { await screen.orientation.lock('landscape'); } catch { /* non supportato: resta come gira il telefono */ }
  const off = () => { if (!document.fullscreenElement && !document.webkitFullscreenElement) { try { screen.orientation.unlock(); } catch {} document.removeEventListener('fullscreenchange', off); document.removeEventListener('webkitfullscreenchange', off); } };
  document.addEventListener('fullscreenchange', off); document.addEventListener('webkitfullscreenchange', off);
}
async function tutorialView(id) {
  const list = await api('/api/tutorials'), t = list.find((x) => x.id === id);
  if (!t) throw new Error('Tutorial non trovato');
  if (t.locked) { location.replace(`#/tutorials/${encodeURIComponent(t.category || 'Altro')}`); return lockedSheet('tutorial'); }
  const emb = embedUrl(t.videoUrl);
  const area = tutAreas(list).find((a) => a.name === (t.category || 'Altro'));
  const next = area && area.items[area.items.indexOf(area.items.find((x) => x.id === id)) + 1];
  page('train', `<a class="back" href="#/tutorials/${encodeURIComponent(t.category || 'Altro')}">‹ ${esc(t.category || 'Tutorial')}</a>
    <div class="h1" style="font-size:26px;margin-top:6px">${esc(t.title)}</div>
    <div class="row" style="margin:6px 0 12px">${t.level ? `<span class="pill">${esc(t.level)}</span>` : ''}${t.minutes ? `<span class="pill">${esc(t.minutes)} min</span>` : ''}</div>
    ${emb ? `<div class="video wide" style="margin:0 0 12px"><iframe src="${esc(emb)}" allow="encrypted-media; fullscreen; picture-in-picture" allowfullscreen title="${esc(t.title)}"></iframe></div>${canFull() ? '<button class="btn block" id="tfull" style="margin:-4px 0 12px">⛶ Guarda in orizzontale</button>' : ''}` : `<a class="btn block" href="${esc(t.videoUrl)}" target="_blank" rel="noopener">▶ Apri il video</a>`}
    ${t.description ? `<div class="card wdesc"><b>Punti chiave</b><div class="txt">${esc(t.description)}</div></div>` : ''}
    ${t.exerciseName ? `<div class="muted small" style="margin-top:8px">Esercizio: <b>${esc(t.exerciseName)}</b></div>` : ''}
    ${next ? `<div class="h2">Il prossimo</div>${tutRow(next, 0, new Set(ME.tutSeen || []))}` : ''}`);
  document.getElementById('tfull')?.addEventListener('click', () => landscapeFull($app.querySelector('.video.wide')));
  // giri il telefono: si porta il video in cima allo schermo
  const vw = $app.querySelector('.video.wide'), mq = matchMedia('(orientation: landscape) and (max-height: 500px)');
  const toVid = () => { if (mq.matches && document.body.contains(vw)) vw.scrollIntoView({ block: 'start' }); };
  if (vw) { mq.addEventListener('change', toVid); toVid(); }
  // aperto = visto (spunta nelle aree)
  if (!(ME.tutSeen || []).includes(id)) api(`/api/me/tutorial-seen/${id}`, 'POST', {}).then((r) => (ME.tutSeen = r.tutSeen)).catch(() => {});
}

// ---- community ---------------------------------------------------------------
const ctabs = (on) => `<div class="seg"><a href="#/community/chat" class="${on === 'chat' ? 'on' : ''}">Gruppi</a><a href="#/community/messages" class="${on === 'messages' ? 'on' : ''}">Messaggi</a><a href="#/community/members" class="${on === 'members' ? 'on' : ''}">Membri</a></div>`;
const when = (ts) => { const d = new Date(ts); return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }); };

async function communityView(tab, arg) {
  const c = ME.community;
  if (c.banned) return page('community', '<div class="h1">Community</div><div class="card">Sei stato escluso dalla community. Per chiarimenti scrivi all\'assistenza.</div>');
  if (tab === 'edit' || !c.joined) return joinView();
  if (tab === 'u' && arg) return memberView(arg);
  if (tab === 'chat') {
    const rooms = (await api('/api/community/rooms')).filter((r) => r.group);
    return page('community', `<div class="topbar"><div class="h1" style="margin:0">Community</div>${meAvatar()}</div>${ctabs('chat')}
      ${rooms.map((r) => `<a class="room topic" href="#/chat/${r.room}"><span class="temoji">${esc(r.emoji)}</span><div style="flex:1;min-width:0"><div class="row between"><b>${esc(r.title)}</b><span class="muted small">${r.last ? when(r.last.ts) : ''}</span></div>
        <div class="muted small ell">${r.last ? `${r.last.mine ? 'Tu' : esc(r.last.name)}: ${esc(r.last.text)}` : esc(r.desc || 'Ancora nessun messaggio: scrivi tu per primo!')}</div></div>${r.unread ? `<i class="badge">${r.unread > 99 ? '99+' : r.unread}</i>` : ''}</a>`).join('')}`);
  }
  if (tab === 'messages') {
    const rooms = (await api('/api/community/rooms')).filter((r) => r.room !== 'general');
    return page('community', `<div class="topbar"><div class="h1" style="margin:0">Community</div>${meAvatar()}</div>${ctabs('messages')}
      ${rooms.map((r) => `<a class="room" href="#/chat/${r.room}">${avatar(r.avatar, r.title, 46)}<div style="flex:1;min-width:0"><div class="row between"><b>${esc(r.title)}</b><span class="muted small">${r.last ? when(r.last.ts) : ''}</span></div>
        <div class="muted small ell">${r.last ? (r.last.mine ? 'Tu: ' : '') + esc(r.last.text) : ''}</div></div>${r.unread ? `<i class="badge">${r.unread}</i>` : ''}</a>`).join('') || '<div class="empty">Nessun messaggio privato. Vai su <a href="#/community/members">Membri</a> e scrivi a qualcuno.</div>'}`);
  }
  const ms = await api('/api/community/members');
  page('community', `<div class="topbar"><div class="h1" style="margin:0">Community</div>${meAvatar()}</div>${ctabs('members')}
    <div class="muted small" style="margin-bottom:10px">${ms.length} ${ms.length === 1 ? 'membro' : 'membri'} nella community</div>
    <div class="mgrid">${ms.map((m) => `<a href="#/community/u/${m.id}" class="mcard">${avatar(m.avatar, m.name, 64)}<b>${esc(m.name)}</b><span class="muted small ell2">${esc(m.bio || '')}</span></a>`).join('')}</div>`);
}

// Ritaglio della foto profilo: il membro trascina e fa zoom finché il viso sta nel cerchio.
function cropPhoto(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.onload = () => {
      const m = document.createElement('div');
      m.className = 'cropmodal';
      m.innerHTML = `<div class="crop-box"><div class="h1" style="font-size:22px;margin:0">Sistema la foto</div>
        <div class="muted small">Trascina per spostarla, pizzica o usa la barra per ingrandire.</div>
        <div class="crop-stage"><img src="${url}" alt="" draggable="false"><div class="crop-ring"></div></div>
        <input type="range" class="crop-zoom" min="1" max="4" step="0.01" value="1" aria-label="Zoom">
        <div class="row" style="gap:10px;flex-wrap:nowrap"><button class="btn" data-c="no" style="flex:1">Annulla</button><button class="btn primary" data-c="ok" style="flex:1.4">Usa questa foto</button></div></div>`;
      document.body.append(m);
      const stage = m.querySelector('.crop-stage'), im = stage.querySelector('img'), zr = m.querySelector('.crop-zoom');
      const W = img.naturalWidth, H = img.naturalHeight;
      let S = stage.clientWidth, base = S / Math.min(W, H), z = 1, x = 0, y = 0;
      const draw = () => {
        const mx = (W * base * z - S) / 2, my = (H * base * z - S) / 2;
        x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y));
        im.style.width = `${W * base * z}px`;
        im.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`;
      };
      const zoomTo = (nz) => { const r = Math.max(1, Math.min(4, nz)) / z; x *= r; y *= r; z *= r; zr.value = z; draw(); };
      draw();
      const pts = new Map(); let pinch = 0;
      const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
      stage.onpointerdown = (e) => { stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 2) pinch = dist(); };
      stage.onpointermove = (e) => {
        const p = pts.get(e.pointerId); if (!p) return;
        if (pts.size === 1) { x += e.clientX - p.x; y += e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; draw(); return; }
        p.x = e.clientX; p.y = e.clientY;
        const d = dist(); if (pinch) zoomTo(z * d / pinch); pinch = d;
      };
      stage.onpointerup = stage.onpointercancel = (e) => { pts.delete(e.pointerId); pinch = pts.size === 2 ? dist() : 0; };
      stage.onwheel = (e) => { e.preventDefault(); zoomTo(z * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); };
      zr.oninput = () => zoomTo(Number(zr.value));
      const close = (val) => { m.remove(); URL.revokeObjectURL(url); resolve(val); };
      m.querySelector('[data-c=no]').onclick = () => close(null);
      m.querySelector('[data-c=ok]').onclick = () => {
        const out = 600, k = out / S, c = document.createElement('canvas');
        c.width = c.height = out;
        const ctx = c.getContext('2d'), w = W * base * z * k, h = H * base * z * k;
        ctx.drawImage(img, out / 2 + x * k - w / 2, out / 2 + y * k - h / 2, w, h);
        c.toBlob((b) => close(b ? new File([b], 'avatar.jpg', { type: 'image/jpeg' }) : file), 'image/jpeg', 0.88);
      };
    };
    img.src = url;
  });
}

function joinView() {
  const c = ME.community;
  page('community', `${c.joined ? '<a class="back" href="#/community">‹ Community</a>' : ''}<div class="h1">${c.joined ? 'Il tuo profilo' : 'Entra nella <em>community</em>'}</div>
    <div class="card form">
      <div class="row" style="gap:16px">${avatar(c.avatar, ME.name, 84)}<label class="btn" style="flex:1">${c.avatar ? 'Cambia foto' : 'Aggiungi una foto'}<input type="file" accept="image/*" id="avf" hidden></label></div>
      <label>Bio (max 200 caratteri)<textarea id="bio" maxlength="200" rows="3" placeholder="es. Papà di due bimbi, mi alleno 3 volte a settimana in garage. Obiettivo: 100 swing di fila!">${esc(c.bio)}</textarea></label>
      ${!c.joined ? `<div class="rules"><b>Regole della community</b><div class="muted small" style="white-space:pre-line">${esc(SETTINGS.communityRules || '')}</div></div>
        <label class="chk2"><input type="checkbox" id="okrules"> Accetto le regole. Gli altri membri vedranno il mio nome, la foto e la bio.</label>` : ''}
      <button class="btn primary block" id="joinbtn">${c.joined ? 'Salva' : 'Entra nella community'}</button>
    </div>`);
  document.getElementById('avf').onchange = async (e) => {
    const picked = e.target.files[0]; e.target.value = '';
    if (!picked) return;
    const file = await cropPhoto(picked);
    if (!file) return;
    const fd = new FormData(); fd.append('file', file);
    try { ME = await api('/api/me/avatar', 'POST', fd); joinView(); toast('Foto aggiornata'); } catch (err) { toast(err.message, true); }
  };
  document.getElementById('joinbtn').onclick = async () => {
    if (!c.joined && !document.getElementById('okrules').checked) return toast('Accetta le regole per entrare', true);
    try { ME = await api('/api/me/community', 'PUT', { bio: document.getElementById('bio').value, joined: true }); toast(c.joined ? 'Profilo salvato' : 'Benvenuto nella community!'); location.hash = '#/community/chat'; } catch (err) { toast(err.message, true); }
  };
}

async function memberView(id) {
  if (id === ME.id) return joinView();
  const m = await api(`/api/community/members/${id}`);
  page('community', `<a class="back" href="#/community/members">‹ Membri</a>
    <div class="profile-head">${avatar(m.avatar, m.name, 110)}<div class="h1" style="font-size:28px;margin-top:12px">${esc(m.name)}</div>
      <div class="muted small">Membro dal ${new Date(m.since).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })} · ${m.workouts} allenamenti</div>
      ${m.bio ? `<div class="card" style="margin-top:14px;text-align:left">${esc(m.bio)}</div>` : ''}</div>
    ${m.blocked ? '' : `<a class="btn primary block" href="#/chat/dm-${m.id}">Scrivi un messaggio</a>`}
    <button class="btn block" style="margin-top:10px" id="blk">${m.blocked ? 'Sblocca' : 'Blocca'}</button>`);
  document.getElementById('blk').onclick = async () => {
    if (!m.blocked && !confirm(`Bloccare ${m.name}? Non vedrai più i suoi messaggi e non potrà scriverti.`)) return;
    const r = await api(`/api/me/block/${m.id}`, 'POST'); ME.community.blocked = r.blocked; memberView(id);
  };
}

// Foto per la chat: ridotte sul telefono (lato lungo 1280 px, JPEG ~80%) prima di caricarle
// video del coaching: se è grande lo rifà a 720p sul telefono (MediaRecorder), così parte leggero e il server non deve comprimere.
// Massimo 75 secondi. Se il telefono non ci riesce manda l'originale (se sta sotto gli 80 MB).
async function shrinkClip(file, onp) {
  if (file.size < 15 * 1024 * 1024 || !window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return file;
  const url = URL.createObjectURL(file);
  try {
    const v = document.createElement('video');
    v.src = url; v.muted = true; v.playsInline = true;
    await new Promise((ok, ko) => { v.onloadedmetadata = ok; v.onerror = () => ko(new Error('Video non leggibile')); });
    if (v.duration > 75) throw new Error('Video troppo lungo: massimo 1 minuto');
    const k = Math.min(1, 720 / Math.min(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * k / 2) * 2; c.height = Math.round(v.videoHeight * k / 2) * 2;
    const g = c.getContext('2d'), st = c.captureStream(30);
    const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) return file;
    const rec = new MediaRecorder(st, { mimeType: type, videoBitsPerSecond: 2_500_000 }), parts = [];
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    const done = new Promise((ok) => (rec.onstop = ok));
    rec.start(1000); await v.play();
    await new Promise((ok) => {
      const draw = () => { g.drawImage(v, 0, 0, c.width, c.height); onp?.(v.currentTime / v.duration); if (v.ended) return ok(); (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(draw) : requestAnimationFrame(draw)); };
      draw(); v.onended = ok;
    });
    rec.stop(); await done;
    const out = new Blob(parts, { type: type.split(';')[0] });
    return out.size && out.size < file.size ? out : file;
  } catch (err) { if (/lungo/.test(err.message)) throw err; return file; }
  finally { URL.revokeObjectURL(url); }
}
function shrinkPhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Foto non leggibile: prova con un\'altra')); };
    img.onload = () => {
      const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('Foto non leggibile'))), 'image/jpeg', 0.8);
    };
    img.src = url;
  });
}
// Video di benvenuto: la card in Oggi sparisce quando lo guardi fino in fondo o lo chiudi con ✕.
// Si ricorda quale video hai visto: se in Impostazioni ne metto uno nuovo, ricompare a tutti.
const welcomeSrc = () => SETTINGS.welcomeVideo || SETTINGS.welcomeUrl || '';
async function welcomeDone() {
  const src = welcomeSrc();
  document.getElementById('welcome')?.remove();
  if (ME.welcomeSeen === src) return;
  ME.welcomeSeen = src;
  try { await api('/api/me/welcome', 'PUT', { seen: src }); } catch { /* riprova la prossima volta */ }
}
// YouTube: id del video (per copertina e player) e testo corto per gli elenchi
const ytId = (url) => (String(url || '').match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/) || [])[1] || '';
const shortDesc = (t) => { const s = String(t || '').split(/\n/)[0].trim(); return s.length > 70 ? s.slice(0, 68) + '…' : s; };
// video a tutto schermo dentro l'app (YouTube/Vimeo incorporato, altrimenti si apre fuori)
function videoViewer(url) {
  const emb = embedUrl(url);
  if (!emb) { if (url) window.open(url, '_blank'); return; }
  const m = document.createElement('div');
  m.className = 'photoview welcomeview';
  m.innerHTML = `<iframe src="${esc(emb + (emb.includes('?') ? '&' : '?') + 'autoplay=1')}" allow="autoplay; encrypted-media; fullscreen" allowfullscreen title="Video"></iframe><button class="icon" aria-label="Chiudi">✕</button>`;
  m.querySelector('.icon').onclick = () => m.remove();
  document.body.append(m);
}
function welcomePlayer() {
  const emb = !SETTINGS.welcomeVideo && embedUrl(SETTINGS.welcomeUrl);
  if (!SETTINGS.welcomeVideo && !emb) { if (SETTINGS.welcomeUrl) window.open(SETTINGS.welcomeUrl, '_blank'); return; }
  const m = document.createElement('div');
  m.className = 'photoview welcomeview';
  m.innerHTML = `${emb ? `<iframe src="${esc(emb)}" allow="autoplay; encrypted-media; fullscreen" allowfullscreen title="Video di benvenuto"></iframe>`
    : `<video src="${esc(SETTINGS.welcomeVideo)}" controls autoplay playsinline disableremoteplayback x-webkit-airplay="deny"></video>`}<button class="icon" aria-label="Chiudi">✕</button>`;
  const v = m.querySelector('video');
  if (v) v.addEventListener('ended', () => { welcomeDone(); setTimeout(() => m.remove(), 600); });
  else welcomeDone(); // dei link esterni non sappiamo quando finiscono: basta averlo aperto
  m.querySelector('.icon').onclick = () => { v?.pause(); m.remove(); };
  document.body.append(m);
}

function photoViewer(src) {
  const m = document.createElement('div');
  m.className = 'photoview';
  m.innerHTML = `<img src="${esc(src)}" alt=""><button class="icon" aria-label="Chiudi">✕</button>`;
  m.onclick = () => m.remove();
  document.body.append(m);
}

// La barra per scrivere resta sempre visibile: la chat finisce esattamente sopra la barra in basso
// (che sull'iPhone è più alta per la linea home) e, con la tastiera aperta, si restringe allo spazio
// che resta visibile (iOS non ridimensiona la pagina quando compare la tastiera).
function keepComposerVisible(chat, box) {
  const vv = window.visualViewport;
  const fit = () => {
    if (!document.body.contains(chat)) { // cambiata schermata: smetto di ascoltare
      document.body.classList.remove('kbd');
      vv?.removeEventListener('resize', fit); vv?.removeEventListener('scroll', fit); window.removeEventListener('resize', fit);
      return;
    }
    const kb = vv ? window.innerHeight - vv.height : 0;
    const open = kb > 120;
    document.body.classList.toggle('kbd', open);
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    if (open) {
      chat.style.top = `${vv.offsetTop}px`; chat.style.bottom = 'auto'; chat.style.height = `${vv.height}px`;
    } else {
      const tb = document.querySelector('.tabbar');
      chat.style.top = ''; chat.style.height = '';
      chat.style.bottom = tb ? `${tb.offsetHeight}px` : '';
    }
    if (nearBottom) box.scrollTop = box.scrollHeight;
  };
  vv?.addEventListener('resize', fit); vv?.addEventListener('scroll', fit); window.addEventListener('resize', fit);
  fit();
}

// ---- vocali nella chat del coaching: si registrano col microfono (MediaRecorder), max 5 minuti
// nell'app iPhone solo dalla versione che ha il permesso del microfono (UNMEMBER-iOS/mic nello user agent)
const micOk = () => !!(window.MediaRecorder && navigator.mediaDevices?.getUserMedia) && (!IOSAPP || /UNMEMBER-iOS\/mic/.test(navigator.userAgent));
const fmtDur = (s) => { s = Math.max(0, Math.round(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
async function voiceRecord(form, send) {
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { return toast('Non riesco a usare il microfono: controlla i permessi del browser', true); }
  const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
  const rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 48000 } : undefined), parts = [];
  const t0 = Date.now(), MAX = 300;
  let cancelled = false;
  const bar = document.createElement('div');
  bar.className = 'chat-in recbar';
  bar.innerHTML = '<button type="button" class="btn" data-x aria-label="Annulla">✕</button><div class="recl"><i class="recdot"></i><b data-t>0:00</b><span class="muted small">Sto registrando…</span></div><button type="button" class="btn primary" data-ok aria-label="Invia vocale">➤</button>';
  form.style.display = 'none'; form.after(bar);
  const tick = setInterval(() => { const s = (Date.now() - t0) / 1000; bar.querySelector('[data-t]').textContent = fmtDur(s); if (s >= MAX) stop(); }, 250);
  const end = () => { clearInterval(tick); stream.getTracks().forEach((t) => t.stop()); bar.remove(); form.style.display = ''; };
  const stop = () => rec.state !== 'inactive' && rec.stop();
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  rec.onstop = async () => {
    const dur = (Date.now() - t0) / 1000;
    end();
    if (cancelled) return;
    if (dur < 1) return toast('Il vocale è troppo corto', true);
    try { await send(new Blob(parts, { type: rec.mimeType || type || 'audio/mp4' }), dur); toast('Vocale inviato'); }
    catch (err) { toast(err.message, true); }
  };
  bar.querySelector('[data-x]').onclick = () => { cancelled = true; stop(); };
  bar.querySelector('[data-ok]').onclick = stop;
  rec.start(1000);
  if (navigator.vibrate) navigator.vibrate(20);
}
let VOICE = null; // un vocale alla volta
function voicePlay(vp, e) {
  const btn = vp.querySelector('.vbtn'), fill = vp.querySelector('.vbar i'), vt = vp.querySelector('.vt');
  if (!vp._a) {
    const a = vp._a = new Audio(vp.dataset.voice);
    a.preload = 'auto';
    a.ontimeupdate = () => { const d = isFinite(a.duration) ? a.duration : 0; if (d) fill.style.width = `${(a.currentTime / d) * 100}%`; vt.textContent = fmtDur(a.currentTime); };
    a.onended = () => { btn.textContent = '▶'; fill.style.width = '0'; vt.textContent = fmtDur(isFinite(a.duration) ? a.duration : 0); };
    a.onpause = () => (btn.textContent = '▶');
    a.onplay = () => (btn.textContent = '❚❚');
    a.onerror = () => toast('Non riesco a riprodurre questo vocale', true);
  }
  const a = vp._a;
  // tocco sulla barra = salta in quel punto
  const bar = e.target.closest('.vbar');
  if (bar && isFinite(a.duration)) { const r = bar.getBoundingClientRect(); a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * a.duration; if (!a.paused) return; }
  if (a.paused) { if (VOICE && VOICE !== a) VOICE.pause(); VOICE = a; a.play().catch(() => toast('Non riesco a riprodurre questo vocale', true)); } else a.pause();
}

async function chatView(room) {
  const group = room === 'general' || room.startsWith('topic-');
  let last = 0, replyTo = null;
  const first = await api(`/api/community/chat/${room}`);
  const other = first.other, topic = first.topic, joined = !!ME.community?.joined;
  const coachChat = !group && (COACHING() || ME.coach); // coaching: si possono mandare anche i video degli esercizi
  $app.innerHTML = `<div class="chat">
    <div class="chat-top"><a class="icon" href="${!joined ? '#/' : group ? '#/community/chat' : '#/community/messages'}" aria-label="Indietro">‹</a>
      ${group ? `<div style="flex:1;min-width:0"><b class="ell" style="display:block;font-size:17px">${esc(topic?.emoji || '💬')} ${esc(topic?.title || 'Gruppo')}</b>${topic?.desc ? `<div class="muted small ell">${esc(topic.desc)}</div>` : ''}</div>`
        : `<a href="${joined ? `#/community/u/${other.id}` : '#/'}" class="row" style="gap:10px;flex:1;text-decoration:none">${avatar(other.avatar, other.name, 36)}<b>${esc(other.name)}</b></a>`}</div>
    <div class="msgs" id="msgs"></div>
    ${first.blocked ? '<div class="chat-in muted small" style="justify-content:center">Hai bloccato questo membro.</div>'
      : `<div class="replybar" id="replybar" hidden><div style="flex:1;min-width:0"><b id="rbname"></b><div class="muted small ell" id="rbtext"></div></div><button type="button" class="icon" id="rbx" aria-label="Annulla risposta">✕</button></div>
      ${COACHING() ? `<div class="coachhint muted small">🎥 Mandami il video dell'esecuzione con il tasto qui sotto (max 1 minuto): ti rispondo con le correzioni. I video restano 30 giorni.${micOk() ? ' Con 🎤 mi mandi un vocale.' : ''}</div>` : ''}
      <form class="chat-in" id="cform"><label class="btn photobtn" aria-label="Manda una foto">📷<input type="file" accept="image/*" id="cphoto" hidden></label>${coachChat ? '<label class="btn photobtn clipbtn" aria-label="Manda un video">🎥<input type="file" accept="video/*" id="cclip" hidden></label>' : ''}${coachChat && micOk() ? '<button type="button" class="btn photobtn micbtn" id="cmic" aria-label="Registra un vocale">🎤</button>' : ''}<textarea id="ctext" rows="1" maxlength="1000" placeholder="Scrivi un messaggio…"></textarea><button class="btn primary" aria-label="Invia">➤</button></form>`}
  </div>${tabbar(COACHING() ? 'coach' : 'community')}`;
  refreshBadge();
  const box = document.getElementById('msgs');
  keepComposerVisible($app.querySelector('.chat'), box);
  const byId = new Map(); // id → messaggio (per citazioni e cuori)
  const html = (m) => {
    const mine = m.from === ME.id, liked = (m.likes || []).includes(ME.id), n = (m.likes || []).length;
    return `${mine || !group ? '' : `<a href="#/community/u/${m.from}">${avatar(m.avatar, m.name, 30)}</a>`}<div class="bub">${!mine && group ? `<b class="who">${esc(m.name)}</b>` : ''}
      ${m.reply ? `<button type="button" class="quote" data-goto="${m.reply.id}"><b>${esc(m.reply.name)}</b><span>${esc(m.reply.text)}</span></button>` : ''}
      ${m.photo ? `<img class="cphoto" src="${esc(m.photo)}" alt="Foto" loading="lazy" data-photo="${esc(m.photo)}">` : ''}
      ${m.clip === 'gone' ? '<div class="muted small">🎥 Video scaduto (si tengono 30 giorni)</div>' : m.clip ? `<video class="cclip" src="${esc(m.clip)}#t=0.1" controls playsinline preload="metadata" disableremoteplayback x-webkit-airplay="deny"></video>` : ''}
      ${m.voice ? `<div class="vplay" data-voice="${esc(m.voice)}"><button type="button" class="vbtn" aria-label="Ascolta">▶</button><div class="vbar"><i></i></div><span class="vt">${fmtDur(m.dur)}</span></div>` : ''}
      ${m.deleted ? '<div class="txt"><i class="muted">Messaggio eliminato</i></div>' : m.text ? `<div class="txt">${esc(m.text)}</div>` : ''}${m.video && welcomeSrc() ? '<button class="btn primary wvid" data-wvideo>▶ Guarda il video</button>' : ''}
      <span class="tm">${when(m.ts)}${m.deleted ? '' : ` · <button data-reply="${m.id}">Rispondi</button>${!mine ? ` · <button data-rep="${m.id}">Segnala</button>` : ''}`}</span></div>
      ${m.deleted ? '' : `<button type="button" class="heart ${liked ? 'on' : ''} ${n ? 'has' : ''}" data-like="${m.id}" aria-label="Mi piace">${liked ? '❤️' : '🤍'}${n ? `<i>${n}</i>` : ''}</button>`}`;
  };
  const add = (msgs) => {
    if (!msgs.length) return;
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    let added = false;
    for (const m of msgs) {
      byId.set(m.id, m);
      const old = box.querySelector(`[data-mid="${m.id}"]`);
      if (old) { old.innerHTML = html(m); continue; } // già sullo schermo: aggiorno cuori / eliminato
      last = Math.max(last, m.ts);
      const el = document.createElement('div');
      el.className = `msg ${m.from === ME.id ? 'mine' : ''}`;
      el.dataset.mid = m.id;
      el.innerHTML = html(m);
      box.append(el); added = true;
    }
    if (added && (atBottom || msgs.some((m) => m.from === ME.id))) box.scrollTop = box.scrollHeight;
  };
  add(first.messages);
  box.scrollTop = box.scrollHeight;
  if (!first.messages.length) box.innerHTML = `<div class="empty">${group ? 'Nessun messaggio ancora: rompi il ghiaccio! 👋' : `Scrivi il primo messaggio a ${esc(other.name)}.`}</div>`;
  const like = async (id) => {
    const m = byId.get(id); if (!m) return;
    const on = !(m.likes || []).includes(ME.id);
    m.likes = on ? [...(m.likes || []), ME.id] : m.likes.filter((x) => x !== ME.id); add([m]); // subito sullo schermo
    if (on && navigator.vibrate) navigator.vibrate(15);
    try { m.likes = (await api(`/api/community/like/${id}`, 'POST', {})).likes; add([m]); } catch (err) { toast(err.message, true); }
  };
  const bar = document.getElementById('replybar');
  const setReply = (m) => {
    replyTo = m?.id || null;
    if (!bar) return;
    bar.hidden = !m;
    if (m) { document.getElementById('rbname').textContent = `↩️ Rispondi a ${m.from === ME.id ? 'te stesso' : m.name}`; document.getElementById('rbtext').textContent = m.voice ? '🎤 Vocale' : m.photo && !m.text ? '📷 Foto' : m.text; document.getElementById('ctext').focus(); }
  };
  document.getElementById('rbx')?.addEventListener('click', () => setReply(null));
  let lastTap = { id: '', t: 0 };
  box.onclick = async (e) => {
    if (e.target.closest('[data-wvideo]')) return welcomePlayer();
    const vp = e.target.closest('.vplay'); if (vp) return voicePlay(vp, e);
    const lk = e.target.closest('[data-like]'); if (lk) return like(lk.dataset.like);
    const rp = e.target.closest('[data-reply]'); if (rp) return setReply(byId.get(rp.dataset.reply));
    const go = e.target.closest('[data-goto]');
    if (go) { const t = box.querySelector(`[data-mid="${go.dataset.goto}"]`); if (t) { t.scrollIntoView({ block: 'center', behavior: 'smooth' }); t.classList.add('flash'); setTimeout(() => t.classList.remove('flash'), 1200); } return; }
    const ph = e.target.closest('[data-photo]');
    if (ph) return photoViewer(ph.dataset.photo);
    const b = e.target.closest('[data-rep]');
    if (b) { if (!confirm('Segnalare questo messaggio ai moderatori?')) return; await api(`/api/community/report/${b.dataset.rep}`, 'POST', {}); return toast('Grazie, lo controlliamo'); }
    // doppio tocco sul messaggio = ❤️ (come Instagram)
    const bub = e.target.closest('.msg'); if (!bub) return;
    const now = Date.now();
    if (lastTap.id === bub.dataset.mid && now - lastTap.t < 350) { lastTap = { id: '', t: 0 }; const m = byId.get(bub.dataset.mid); if (m && !m.deleted && !(m.likes || []).includes(ME.id)) like(m.id); }
    else lastTap = { id: bub.dataset.mid, t: now };
  };
  const form = document.getElementById('cform');
  if (form) {
    const ta = document.getElementById('ctext');
    ta.oninput = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px'; };
    ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer:fine)').matches) { e.preventDefault(); form.requestSubmit(); } };
    document.getElementById('cphoto').onchange = async (e) => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      const btn = form.querySelector('.photobtn');
      btn.classList.add('busy');
      try {
        const fd = new FormData();
        fd.append('file', await shrinkPhoto(file), 'foto.jpg');
        fd.append('text', ta.value.trim()); // il testo scritto diventa la didascalia
        if (replyTo) fd.append('replyTo', replyTo);
        const m = await api(`/api/community/chat/${room}/photo`, 'POST', fd);
        if (box.querySelector('.empty')) box.innerHTML = '';
        ta.value = ''; ta.style.height = 'auto'; setReply(null);
        add([m]);
      } catch (err) { toast(err.message, true); }
      btn.classList.remove('busy');
    };
    const clipIn = document.getElementById('cclip');
    if (clipIn) clipIn.onchange = async (e) => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      const btn = form.querySelector('.clipbtn');
      btn.classList.add('busy');
      try {
        const small = await shrinkClip(file, (p) => { btn.dataset.p = `${Math.round(p * 100)}%`; });
        if (small.size > 80 * 1024 * 1024) throw new Error('Video troppo lungo: taglialo a 1 minuto e riprova');
        const fd = new FormData();
        fd.append('file', small, small.type.includes('webm') ? 'video.webm' : 'video.mp4');
        fd.append('text', ta.value.trim());
        const m = await api(`/api/community/chat/${room}/clip`, 'POST', fd);
        if (box.querySelector('.empty')) box.innerHTML = '';
        ta.value = ''; ta.style.height = 'auto';
        add([m]); toast('Video inviato');
      } catch (err) { toast(err.message, true); }
      btn.classList.remove('busy'); delete btn.dataset.p;
    };
    const mic = document.getElementById('cmic');
    if (mic) mic.onclick = () => voiceRecord(form, async (blob, dur) => {
      const fd = new FormData();
      fd.append('file', blob, blob.type.includes('webm') ? 'vocale.webm' : blob.type.includes('ogg') ? 'vocale.ogg' : 'vocale.m4a');
      fd.append('dur', Math.round(dur));
      const m = await api(`/api/community/chat/${room}/voice`, 'POST', fd);
      if (box.querySelector('.empty')) box.innerHTML = '';
      add([m]);
    });
    form.onsubmit = async (e) => {
      e.preventDefault();
      const text = ta.value.trim();
      if (!text) return;
      try {
        const m = await api(`/api/community/chat/${room}`, 'POST', { text, replyTo });
        if (box.querySelector('.empty')) box.innerHTML = '';
        ta.value = ''; ta.style.height = 'auto'; setReply(null);
        add([m]);
      } catch (err) { toast(err.message, true); }
    };
  }
  // un solo controllo per volta, e si ferma da solo se hai cambiato schermata (nuovi messaggi + cuori aggiornati)
  stopPoll();
  const view = location.hash;
  let since = Date.now();
  const id = setInterval(async () => {
    if (location.hash !== view) return clearInterval(id);
    if (document.visibilityState !== 'visible') return;
    try {
      const t = Date.now();
      const r = await api(`/api/community/chat/${room}?after=${Math.min(last, since)}`);
      since = t - 1000;
      if (r.messages.length && box.querySelector('.empty')) box.innerHTML = '';
      add(r.messages);
    } catch {}
  }, 4000);
  POLL = id;
}

// ---- avvio -------------------------------------------------------------------
(async () => {
  try {
    // errori del telefono del cliente → registro nel server, per capire i blocchi che ci segnalano
    const report = (msg) => { try { navigator.sendBeacon?.('/api/log', new Blob([JSON.stringify({ msg: String(msg).slice(0, 500), page: location.hash.slice(0, 80) })], { type: 'application/json' })); } catch {} };
    window.addEventListener('error', (e) => report(`${e.message} @ ${e.filename?.split('/').pop()}:${e.lineno}`));
    window.addEventListener('unhandledrejection', (e) => report(`promise: ${e.reason?.message || e.reason}`));
    SETTINGS = await (await fetch('/api/settings')).json();
    setPace(SETTINGS.paceFactor);
    document.documentElement.style.setProperty('--vzoom', SETTINGS.videoZoom || 1.2);
    document.title = SETTINGS.appName;
  } catch {}
  route();
})();
