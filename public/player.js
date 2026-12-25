import { buildSteps, embedUrl, fmt, itemPace } from './engine.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

let P = null; // stato del player

// avviso breve in basso (il player non ha i toast dell'app)
function toast(t) { const d = document.createElement('div'); d.textContent = t; d.style.cssText = 'position:fixed;left:16px;right:16px;bottom:calc(24px + env(safe-area-inset-bottom));z-index:9999;background:#202026;color:#f4f4f5;border:1px solid #3a3a42;border-radius:14px;padding:12px 14px;font:700 14px Montserrat,system-ui,sans-serif;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.5)'; document.body.appendChild(d); setTimeout(() => d.remove(), 3500); }
const landNow = () => (window.matchMedia?.('(orientation: landscape)').matches ?? innerWidth > innerHeight) && Math.min(innerWidth, innerHeight) < 600;
const ac = () => (window._ac ||= new (window.AudioContext || window.webkitAudioContext)());
function beep(freq = 880, ms = 150, vol = 0.6) {
  try {
    const a = ac(), o = a.createOscillator(), g = a.createGain();
    o.frequency.value = freq; o.connect(g); g.connect(a.destination);
    g.gain.setValueAtTime(vol, a.currentTime); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + ms / 1000);
    o.start(); o.stop(a.currentTime + ms / 1000);
  } catch {}
}
// Voce: sceglie la voce italiana più naturale del telefono e legge il testo come lo direbbe un coach
// (sigle pronunciate come parole, "rip" → ripetizioni, "3/10" → 3 di 10…).
// I nomi degli esercizi (tra « ») si leggono con una voce inglese, il resto in italiano.
let VOICE = null, VOICE_EN = null;
function pickVoice() {
  const rank = (v) => (/natural|neural|premium|enhanced|online/i.test(v.name + ' ' + v.voiceURI) ? 4 : 0) + (/premium/i.test(v.voiceURI) ? 1 : 0) + (/google/i.test(v.name) ? 2 : 0) + (v.localService ? 0 : 1);
  const all = window.speechSynthesis?.getVoices() || [];
  VOICE = all.filter((v) => /^it/i.test(v.lang)).sort((a, b) => rank(b) - rank(a))[0] || null;
  VOICE_EN = all.filter((v) => /^en/i.test(v.lang)).sort((a, b) => rank(b) - rank(a) + (/^en-us/i.test(b.lang) ? 0.5 : 0) - (/^en-us/i.test(a.lang) ? 0.5 : 0))[0] || null;
}
// sigle dei nomi esercizio sciolte per la voce inglese
export function spokenEn(name) {
  return String(name)
    .replace(/\b2\s*KT\b/gi, 'two kettlebells').replace(/\bKT\b/gi, 'kettlebell').replace(/\b2H\b/gi, 'two hands').replace(/\b1H\b/gi, 'one hand')
    .replace(/\bBW\b/gi, 'bodyweight').replace(/\bDX\b/gi, 'right').replace(/\bSX\b/gi, 'left').replace(/\bDRF\b/gi, 'dragon flag')
    .replace(/\bATW\b/gi, 'around the world').replace(/\b1 Arm\b/gi, 'one arm').replace(/\b2 Arm\b/gi, 'two arms')
    .replace(/\bT\. /g, 'T ').replace(/&/g, ' and ').replace(/\+/g, ' and ').replace(/\s+/g, ' ').trim();
}
const exSay = (it) => `${it.reps || (it.time ? it.time + 's' : '')} «${exOf(it.exerciseId).name}»`;
// EMOM con 2-3 esercizi nello stesso minuto: la voce (e il "Dopo") li dicono tutti, non solo il primo
const group = (st) => !!st && st.items?.length >= 2 && st.items.length <= 3 && (st.emom || P.steps[P.steps.indexOf(st) + 1]?.emom);
const sayItems = (st) => (group(st) ? st.items.map(exSay).join(', ') : exSay(st.items[0]));
if (window.speechSynthesis) { pickVoice(); speechSynthesis.addEventListener?.('voiceschanged', pickVoice); }
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export function spoken(text) {
  return String(text).toLowerCase()
    .replace(/\bemom\b/g, 'èmom').replace(/\bamrap\b/g, 'àmrap').replace(/\bafap\b/g, 'àfap')
    .replace(/(\d+)\s*\/\s*(\d+)/g, (m, x, y) => (x === y ? `${x} per lato` : `${x} e ${y}`)).replace(/(\d+)\s*-\s*(\d+)/g, 'da $1 a $2').replace(/\+\s*(\d+)/g, 'più $1').replace(/\s\/\s/g, ', ')
    .replace(/(\d+)\s*s\b/g, '$1 secondi').replace(/(\d+)\s*min\b/g, '$1 minuti').replace(/\brip\b/g, 'ripetizioni')
    .replace(/\b1 (minuti|secondi|ripetizioni)\b/g, (m, w) => `1 ${{ minuti: 'minuto', secondi: 'secondo', ripetizioni: 'ripetizione' }[w]}`)
    .replace(/→/g, ' a ').replace(/\s*[·|]\s*/g, ', ').replace(/\s*&\s*/g, ' e ').replace(/\s+([,.!?])/g, '$1').replace(/\s+/g, ' ').trim();
}
// parole che nei nomi degli esercizi sono inglesi (il resto del nome si legge in italiano: "Swing a una mano", "Trazioni libere")
const EN_W = new Set(('clean press push pull up ups swing swings snatch squat squats front goblet back lunge lunges row rows renegade high windmill carry farmer march suitcase '
  + 'deadlift curl leg legs raise raises australian deep dip dips kettlebell kettlebells double strict hollow plank burpee burpees rack bent floor hanging child pose '
  + 'two one arm arms hand hands bodyweight overhead halo around the world jump jumps bear crawl mountain climber climbers thruster thrusters clubbell mill flag dragon '
  + 'body sit tuck hip bridge split bulgarian pistol get turkish good morning bottom bottoms single side cross over under wall walk walks ring rings knee knees regular '
  + 'diamond tempo hold holds swap step steps box toes to bar chin muscle crunch crunches russian twist twists sumo lateral reverse drop switch quod gecko ape kong cat '
  + 'straddle pullover negative skin the cat archer typewriter pike handstand frog table tripod thru rocking rotary jack jacks shuffle sprint skater skaters high-pull push-up push-ups pull-up pull-ups').split(' '));
function langRuns(name) { // [{en, t}] a gruppi di parole consecutive nella stessa lingua; i numeri seguono la parola dopo
  const ws = String(name).replace(/[()]/g, ' ').split(/\s+/).filter(Boolean), out = [];
  ws.forEach((w, i) => {
    if (/^[&+\-/]$/.test(w) && out.length) { out.at(-1).t += ' ' + w; return; } // "Clean & press" resta tutto in inglese
    let en = EN_W.has(w.toLowerCase().replace(/[^a-z-]/g, '')) || /^(KT|2KT|1H|2H|BW|DX|SX|ATW|TRX|KB)$/i.test(w);
    if (/^\d+$/.test(w)) { const nx = ws[i + 1]; en = !!nx && EN_W.has(nx.toLowerCase().replace(/[^a-z-]/g, '')); }
    if (out.length && out.at(-1).en === en) out.at(-1).t += ' ' + w; else out.push({ en, t: w });
  });
  return out;
}
// voce di Giuseppe dal server (mp3 suonato con lo stesso audio dei bip); se non c'è o non risponde, voce del telefono
let TTS_OK = true, ttsSeq = 0, ttsSrc = null;
const ttsText = (text) => String(text).split(/«([^»]*)»/).map((p, i) => (i % 2 ? spokenEn(p) : spoken(p))).join(' ').replace(/\s+([,.!?])/g, '$1').replace(/\s+/g, ' ').trim();
async function sayTts(text) {
  const my = ++ttsSeq; try { ttsSrc?.stop(); } catch {} window.speechSynthesis?.cancel?.();
  const t = ttsText(text); if (!t) return true;
  const r = await fetch('/api/me/tts?t=' + encodeURIComponent(t), { credentials: 'same-origin' });
  if (r.status === 404) { TTS_OK = false; return false; }
  if (!r.ok) return false;
  if (ac().state === 'suspended') ac().resume?.();
  const a = await ac().decodeAudioData(await r.arrayBuffer());
  if (my !== ttsSeq || !P?.voice) return true; // nel frattempo è partita un'altra frase
  const src = ac().createBufferSource(), g = ac().createGain(); g.gain.value = 1;
  src.buffer = a; src.connect(g).connect(ac().destination); src.start(); ttsSrc = src;
  return true;
}
function say(text) {
  if (!P?.voice) return;
  if (TTS_OK) { const my = ttsSeq + 1; sayTts(text).then((ok) => { if (!ok && my === ttsSeq) sayPhone(text); }).catch(() => { if (my === ttsSeq) sayPhone(text); }); return; }
  sayPhone(text);
}
function sayPhone(text) {
  if (!P?.voice || !window.speechSynthesis) return;
  speechSynthesis.cancel();
  const parts = []; String(text).split(/«([^»]*)»/).forEach((part, i) => { if (i % 2) parts.push(...langRuns(part)); else parts.push({ en: false, t: part }); });
  parts.forEach(({ en, t: part }) => {
    const t = en ? spokenEn(part) : spoken(part);
    if (!t || !/[a-z0-9àèéìòù]/i.test(t)) return;
    const u = new SpeechSynthesisUtterance(t);
    const v = en ? VOICE_EN : VOICE;
    if (v) u.voice = v;
    u.lang = en ? (v?.lang || 'en-US') : 'it-IT'; u.rate = 1; u.pitch = 1;
    speechSynthesis.speak(u);
  });
}

// Schermo sempre acceso durante l'allenamento (come YouTube): Wake Lock del browser, da richiedere di nuovo
// ogni volta che l'app torna in primo piano; dove non c'è o non basta (iPhone, browser di Instagram/Facebook)
// un piccolo video nero muto in loop, invisibile, che tiene sveglio il telefono.
async function keepAwake() {
  if (!P || document.visibilityState !== 'visible') return;
  let ok = !!(P.wake && !P.wake.released);
  if (!ok && navigator.wakeLock) {
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (!P) { lock.release().catch(() => {}); return; } // allenamento chiuso nel frattempo
      P.wake = lock;
      P.wake.addEventListener?.('release', () => setTimeout(keepAwake, 400)); // il telefono l'ha tolto: lo richiedo
      ok = true;
    } catch {}
  }
  if (!P || (ok && !IOS)) return;
  if (!P.nosleep) {
    const v = document.createElement('video');
    v.src = '/nosleep.mp4'; v.muted = true; v.loop = true; v.playsInline = true;
    v.setAttribute('playsinline', ''); v.setAttribute('muted', '');
    v.disableRemotePlayback = true; v.setAttribute('x-webkit-airplay', 'deny'); // con Duplica schermo il video non va solo sulla TV
    v.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:.01;pointer-events:none;z-index:-1';
    document.body.append(v);
    P.nosleep = v;
  }
  if (P.nosleep.paused) P.nosleep.play().catch(() => {});
}
const onVisible = () => keepAwake();
// Tastiera (PC collegato alla TV) e telecomandi/cuffie Bluetooth: barra spaziatrice o Invio = "Fatto",
// P = pausa, frecce = avanti/indietro. Se il telefono è duplicato sulla TV si tocca il telefono come sempre.
function pressAct(act) { const b = P?.root.querySelector(`.p-ctrl [data-act="${act}"]`); if (b) { b.click(); return true; } return false; }
function onKey(e) {
  if (!P || e.target.closest?.('input, textarea, select') || P.root.querySelector('.scoremodal, .tutmodal')) return;
  const k = e.key;
  if (k === ' ' || k === 'Enter') { e.preventDefault(); pressAct('gnext') || pressAct('done') || (P.steps[P.idx].kind === 'manual' && pressAct('next')) || pressAct('pause'); }
  else if (k === 'p' || k === 'P' || k === 'MediaPlayPause') { e.preventDefault(); pressAct('pause'); }
  else if (k === 'ArrowRight' || k === 'MediaTrackNext') { e.preventDefault(); pressAct('next'); }
  else if (k === 'ArrowLeft' || k === 'MediaTrackPrevious') { e.preventDefault(); pressAct('prev'); }
}
function mediaKeys(on) {
  const ms = navigator.mediaSession; if (!ms) return;
  const set = (a, f) => { try { ms.setActionHandler(a, on ? f : null); } catch {} };
  set('play', () => pressAct('pause')); set('pause', () => pressAct('pause'));
  set('nexttrack', () => pressAct('gnext') || pressAct('done') || pressAct('next')); set('previoustrack', () => pressAct('prev'));
}

export const playerOpen = () => (P ? P.w?.title || 'Allenamento' : '');
export function stopPlayer() {
  if (!P) return;
  P.root.removeEventListener('click', onClick);
  document.removeEventListener('visibilitychange', onVisible);
  document.removeEventListener('keydown', onKey); mediaKeys(false);
  clearInterval(P.timer); clearInterval(P.awake);
  P.wake?.release?.().catch(() => {});
  if (P.onOrLate) { window.removeEventListener('resize', P.onOrLate); window.removeEventListener('orientationchange', P.onOrLate); }
  if (P.opts?.orient) { try { screen.orientation.unlock(); } catch {} if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); }
  if (P.nosleep) { P.nosleep.pause(); P.nosleep.remove(); }
  window.speechSynthesis?.cancel?.(); try { ttsSrc?.stop(); } catch {} ttsSeq++;
  try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch {}
  for (const v of [...(P.vcache || []), ...P.root.querySelectorAll('video')]) { v.pause(); v.removeAttribute('src'); v.load(); } // libera i video
  P = null;
}

// opts: { onExit(), onFinish(result) }
export async function startPlayer(root, program, workout, opts) {
  stopPlayer();
  const steps = buildSteps(workout);
  P = {
    root, p: program, w: workout, steps, opts, idx: 0, running: true, endAt: 0, swStart: 0, swAcc: 0, remaining: 0,
    started: Date.now(), ladderStart: {}, focus: 0, lastBeep: null, amrap: {}, fortime: {}, scores: {}, awaiting: false, g: null, lastTick: performance.now(),
    subs: store.get('subs', {}), voice: store.get('voice', true), mix: !!store.get('mix', false), full: opts?.orient ? landNow() : opts?.full ?? !!store.get('full', false), land: !!opts?.orient && landNow(), tz: Number(store.get('tz', 0)) || 0,
  };
  // iPhone (iOS 17+): voce e bip si sentono anche col tasto silenzioso attivo
  try { if (navigator.audioSession) navigator.audioSession.type = P.mix ? 'ambient' : 'playback'; } catch {}
  keepAwake();
  document.addEventListener('visibilitychange', onVisible);
  document.addEventListener('keydown', onKey); mediaKeys(true);
  // REBUILD: col telefono in orizzontale il player è SEMPRE a schermo pieno (deciso a ogni disegno, non da un evento che su iPhone può arrivare tardi)
  if (opts?.orient) {
    P.onOr = () => { if (!P) return; const l = landNow(); if (l !== P.land) { P.land = P.full = l; P.ui = false; render(); } };
    P.onOrLate = () => { P?.onOr(); setTimeout(() => P?.onOr(), 250); setTimeout(() => P?.onOr(), 700); };
    window.addEventListener('resize', P.onOrLate); window.addEventListener('orientationchange', P.onOrLate);
  }
  root.addEventListener('click', onClick);
  enterStep(0);
  P.timer = setInterval(tick, 100);
  P.awake = setInterval(keepAwake, 15000); // ricontrollo ogni tanto che lo schermo resti acceso
}

function exOf(id) {
  const chosen = P.subs[id] || id;
  return P.p.exercises[chosen] || P.p.exercises[id] || { name: 'Esercizio', id };
}
const paceOf = (it) => itemPace(it, exOf(it.exerciseId));
// EMOM: quanti secondi prima della fine compare il prossimo esercizio (15, meno negli intervalli corti)
const emomSoon = (s) => (s.dur >= 30 ? 15 : Math.max(5, Math.round(s.dur / 3)));
function nextItemAfter() {
  const nx = P.steps.slice(P.idx + 1).find((x) => !x.rest || x.ready);
  return nx && !nx.video ? nx.items[0] : null;
}
const guided = (s) => s.amrap || s.kind === 'stopwatch' || s.emom;
// EMOM con 2-3 esercizi nello stesso minuto: i video girano tutti insieme nel riquadro diviso in colonne,
// senza cambiare esercizio ogni pochi secondi (con 1-3 ripetizioni scattava di continuo).
// Vale anche su iPhone (prova voluta da Alessio). Con 4 o più esercizi resta un video alla volta, almeno EMOM_MIN secondi ciascuno.
const splitOf = (s) => s.emom && s.items.length >= 2 && s.items.length <= 3;
const EMOM_MIN = 8;

function enterStep(i) {
  if (i >= P.steps.length) return finish();
  P.idx = Math.max(0, i);
  const s = P.steps[P.idx];
  P.focus = 0; P.lastBeep = null; P.warn15 = false; P.lastTick = performance.now();
  if (s.kind === 'timed') { P.remaining = s.dur; P.endAt = performance.now() + s.dur * 1000; }
  if (s.kind === 'stopwatch') { P.swAcc = 0; P.swStart = performance.now(); }
  P.g = guided(s) ? { i: 0, round: 0, t: 0, rep: 0, finished: false, rounds: Number(s.counter) || 0 } : null;
  if (s.ladder && s.firstRung && !P.ladderStart[s.blockKey]) P.ladderStart[s.blockKey] = Date.now();
  render();
  if (s.video) return say(`Ora un video: ${s.block}.`);
  const first = sayItems(s);
  if (s.ready) say(`Preparati! ${s.block}. ${s.summary || ''}. Si parte con ${first}.`);
  else if (s.pause) say(`Pausa. ${Math.round(s.dur)} secondi di recupero. Poi ${s.nextBlock || ''}: ${first}.`);
  else if (s.rest) say(`${pick(['Recupera.', 'Bene, recupero.', 'Ottimo, respira.'])} Poi: ${first}.`);
  else if (P.g) say(`${s.label}. ${pick(['Via!', 'Vai!', 'Forza!'])} ${first}.`);
  else if (s.items.length > 1) say(`${s.label}. ${s.items.map(exSay).join(', ')}.`);
  else say(`${first}.`);
}

// Passa all'esercizio successivo del giro; a fine giro conta il round.
function advanceGuide() {
  const s = P.steps[P.idx], g = P.g;
  g.i++; g.t = 0; g.rep = 0;
  // EMOM: un solo "Fatto" per tutto il minuto, il tempo che resta è recupero
  // EMOM: "Fatto" lo preme il membro, al suo ritmo; il minuto intanto va avanti.
  // Con più esercizi nello stesso minuto si passa al successivo; dopo l'ultimo il tempo che resta è recupero.
  if (s.emom) {
    if (g.i < s.items.length) { P.focus = g.i; beep(1200, 60, 0.3); render(); return say(`${exSay(s.items[g.i])}.`); }
    g.i = s.items.length - 1; g.finished = true; g.doneIn = Math.max(1, Math.round(s.dur - P.remaining)); beep(990, 120);
    const nx = P.steps.slice(P.idx + 1).find((x) => !x.rest || x.ready), ni = nx && !nx.video && nx.items[0];
    say(`${pick(['Fatto', 'Bravo', 'Ottimo'])} in ${g.doneIn} secondi! Recupera.${ni ? ` Poi: ${exSay(ni)}.` : ''}`); return render();
  }
  if (g.i >= s.items.length) {
    g.i = 0; g.round++;
    if (s.amrap) P.amrap[s.block] = g.round;
    beep(990, 120);
    if (s.kind === 'stopwatch' && g.rounds && g.round >= g.rounds) { g.finished = true; say('Ultimo round finito! Premi fine per salvare il tempo.'); return render(); }
  }
  P.focus = g.i;
  render();
  const it = s.items[g.i];
  say(`${exSay(it)}.`);
}

// metà tempo: negli esercizi a tempo con la nota "cambia a metà" / "cambia lato a metà" / "a metà cambia" (riscaldamenti, defaticamenti…)
// a metà parte un doppio bip e la voce dice cosa cambiare. Una volta sola per esercizio.
const HALF_RE = /(cambia\w*[^.]{0,20}a\s+met[aà])|(a\s+met[aà][^.]{0,10}cambia)/i;
function halfCheck(it, total, left, key) {
  if (!it || !(total >= 10) || P.halfKey === key || !HALF_RE.test(`${it.notes || ''} ${it.reps || ''}`)) return;
  if (left > total / 2) return;
  P.halfKey = key;
  beep(990, 130); setTimeout(() => beep(990, 130), 220);
  const n = String(it.notes || '');
  say(/giro|verso|direzion|rotaz/i.test(n) ? 'Metà. Cambia verso.' : /lato|braccio|gamba|arto/i.test(n) ? 'Metà. Cambia lato.' : 'Metà. Cambia.');
}
function tick() {
  if (!P || P.awaiting) return; // in attesa del risultato: tutto fermo
  const s = P.steps[P.idx];
  const now = performance.now(), dt = (now - P.lastTick) / 1000;
  P.lastTick = now;
  if (s.kind === 'timed') {
    if (P.running) P.remaining = Math.max(0, (P.endAt - now) / 1000);
    const whole = Math.ceil(P.remaining);
    if (P.running && whole <= 3 && whole >= 1 && P.lastBeep !== whole) { P.lastBeep = whole; beep(660, 120); }
    if (P.running && !s.rest && !s.emom && s.items.length === 1) halfCheck(s.items[0], s.dur, P.remaining, `s${P.idx}`);

    if (P.running && P.remaining <= 0) {
      beep(1046, 400);
      if (s.amrap) return askScore(s, 'amrap', amrapCounts(s));
      return enterStep(P.idx + 1);
    }
  } else if (s.kind === 'stopwatch' && s.cap && elapsed() >= s.cap) {
    beep(1046, 400);
    freezeStopwatch();
    return askScore(s, 'fortime', { seconds: s.cap, capped: true });
  }
  if (P.g && P.running && !P.g.finished) {
    // a ripetizioni: il video gira in loop e si va avanti solo con "Fatto"; a tempo (es. 30s) parte il conto alla rovescia
    const pace = paceOf(s.items[P.g.i]);
    if (s.emom) {
      // EMOM: niente "Fatto". Gli esercizi dell'intervallo girano in loop, ognuno per il suo tempo (rip × secondi per rip);
      // a ~15 secondi dalla fine si passa all'anteprima del prossimo esercizio
      if (P.remaining <= emomSoon(s)) {
        P.g.finished = true; beep(880, 160);
        const ni = nextItemAfter(), after = P.steps[P.idx + 1], sec = Math.ceil(P.remaining);
        const nst = P.steps.slice(P.idx + 1).find((x) => !x.rest || x.ready);
        // se dopo c'è un intervallo (o una pausa) di recupero, si annuncia quello e non l'esercizio che viene dopo
        say(after?.rest && !after.ready ? `Tra ${sec} secondi recupero completo${after.dur ? `, ${Math.round(after.dur)} secondi` : ''}.`
          : ni ? `${group(nst) ? 'Prossimo minuto' : 'Prossimo esercizio'} tra ${sec} secondi: ${group(nst) ? sayItems(nst) : exSay(ni)}.` : 'Ultimi secondi!');
        return render();
      }
      P.g.t += dt;
      if (!splitOf(s) && P.g.t >= Math.max(pace.dur, s.items.length > 1 ? EMOM_MIN : 0)) {
        P.g.i = (P.g.i + 1) % s.items.length; P.g.t = 0; P.focus = P.g.i;
        if (s.items.length > 1) { beep(1200, 60, 0.3); render(); return say(`${exSay(s.items[P.g.i])}.`); }
      }
    } else if (!pace.reps) {
      P.g.t += dt;
      halfCheck(s.items[P.g.i], pace.dur, pace.dur - P.g.t, `g${P.idx}.${P.g.i}`);
      if (P.g.t >= pace.dur) return advanceGuide();
      const left = Math.ceil(pace.dur - P.g.t);
      if (left !== P.g.rep) { P.g.rep = left; updateRep(pace); }
    }
  }
  updateClock();
}

// Stima dal giro guidato: round completi + ripetizioni del giro in corso
function amrapCounts(s) {
  const g = P.g;
  if (!g) return { rounds: 0, reps: 0 };
  const reps = s.items.slice(0, g.i).reduce((a, it) => a + paceOf(it).reps, 0); // esercizi del giro in corso già completati
  return { rounds: g.round, reps };
}
const scoreText = (sc) => (sc.type === 'amrap' ? `${sc.rounds} round${sc.reps ? ` + ${sc.reps} rip` : ''}` : sc.capped ? `Time cap (${fmt(sc.seconds)})` : fmt(sc.seconds));
function freezeStopwatch() {
  if (P.running) { P.swAcc += (performance.now() - P.swStart) / 1000; P.running = false; }
}

// Schermata "il tuo risultato": parte dalla stima dell'app, il membro corregge e salva.
function askScore(s, type, pre) {
  P.awaiting = true;
  const m = document.createElement('div');
  m.className = 'tutmodal scoremodal';
  const stepper = (name, label, val) => `<div class="stepper"><span class="lbl">${label}</span><div class="row"><button data-act="sc-dec" data-f="${name}">−</button><input type="number" min="0" inputmode="numeric" name="${name}" value="${val}"><button data-act="sc-inc" data-f="${name}">+</button></div></div>`;
  const mm = Math.floor(pre.seconds / 60) || 0, ss = Math.round(pre.seconds % 60) || 0;
  m.innerHTML = `<div class="sc-box"><div class="lab">${esc(s.block)}</div>
    <div class="h1" style="font-size:30px">${type === 'amrap' ? 'AMRAP finito!' : pre.capped ? 'Tempo scaduto!' : 'Finito!'}</div>
    <div class="muted" style="margin-bottom:18px">${type === 'amrap' ? 'Quanti giri hai fatto? Ho stimato io dal ritmo: correggi se serve.' : pre.capped ? 'Hai raggiunto il time cap. Il risultato viene salvato come time cap.' : 'Il tuo tempo: correggi se serve.'}</div>
    ${type === 'amrap' ? stepper('rounds', 'Round completi', pre.rounds) + stepper('reps', 'Ripetizioni in più', pre.reps)
      : pre.capped ? '' : `<div class="stepper"><span class="lbl">Tempo</span><div class="row"><input type="number" min="0" name="mm" value="${mm}"><b>:</b><input type="number" min="0" max="59" name="ss" value="${String(ss).padStart(2, '0')}"></div></div>`}
    <button class="btn primary block" data-act="sc-save" style="margin-top:18px">Salva risultato</button></div>`;
  m.dataset.type = type;
  m.dataset.capped = pre.capped ? '1' : '';
  m.dataset.cap = pre.seconds || 0;
  P.root.querySelector('.player').append(m);
  say(type === 'amrap' ? 'Tempo! Quanti giri hai fatto?' : 'Finito! Controlla il tuo tempo.');
}
function saveScore(m) {
  const s = P.steps[P.idx], v = (n) => Math.max(0, Number(m.querySelector(`[name=${n}]`)?.value) || 0);
  const sc = m.dataset.type === 'amrap'
    ? { key: s.blockKey, block: s.block, type: 'amrap', rounds: v('rounds'), reps: v('reps') }
    : { key: s.blockKey, block: s.block, type: 'fortime', seconds: m.dataset.capped ? Number(m.dataset.cap) : v('mm') * 60 + Math.min(59, v('ss')), capped: !!m.dataset.capped };
  P.scores[s.blockKey] = sc;
  (sc.type === 'amrap' ? P.amrap : P.fortime)[s.block] = scoreText(sc);
  m.remove();
  P.awaiting = false;
  P.running = true;
  enterStep(P.idx + 1);
}

const elapsed = () => P.swAcc + (P.running ? (performance.now() - P.swStart) / 1000 : 0);

function togglePause() {
  const s = P.steps[P.idx];
  P.running = !P.running;
  P.lastTick = performance.now();
  if (s.kind === 'timed' && P.running) P.endAt = performance.now() + P.remaining * 1000;
  if (s.kind === 'stopwatch') { if (P.running) P.swStart = performance.now(); else P.swAcc += (performance.now() - P.swStart) / 1000; }
  P.root.querySelectorAll('.video video').forEach((v) => (P.running ? v.play().catch(() => {}) : v.pause()));
  renderControls();
}

function clockText() {
  const s = P.steps[P.idx];
  if (s.kind === 'timed') return fmt(Math.ceil(P.remaining));
  if (s.kind === 'stopwatch') return fmt(elapsed());
  return '—';
}

function updateClock() {
  const el = document.getElementById('clock');
  if (!el) return;
  el.textContent = clockText();
  const s = P.steps[P.idx];
  const cur = P.root.querySelector('.bar i.cur');
  if (cur && s.kind === 'timed') cur.style.setProperty('--p', `${(1 - P.remaining / s.dur) * 100}%`);
  const so = document.getElementById('soon');
  if (so) so.textContent = Math.max(0, Math.ceil(P.remaining));
  const gb = P.root.querySelector('.gbar i');
  if (gb && P.g && !P.g.finished) gb.style.width = `${Math.min(100, (P.g.t / paceOf(s.items[P.g.i]).dur) * 100)}%`;
}

function updateRep(pace) {
  const el = document.getElementById('rep');
  if (!el) return;
  el.textContent = pace.reps ? P.g.rep : fmt(Math.ceil(pace.dur - P.g.t));
  el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse');
}

// Scala di progressione: dall'esercizio del programma si scende per le versioni più facili
// e si sale per quelle più difficili (fino a 3 livelli per lato).
function ladder(baseId) {
  const ex = P.p.exercises, out = [baseId], seen = new Set([baseId]);
  for (let id = ex[baseId]?.easierId, n = 0; id && ex[id] && !seen.has(id) && n < 3; id = ex[id].easierId, n++) { out.unshift(id); seen.add(id); }
  for (let id = ex[baseId]?.harderId, n = 0; id && ex[id] && !seen.has(id) && n < 3; id = ex[id].harderId, n++) { out.push(id); seen.add(id); }
  return out;
}
function variantButtons(item) {
  const base = P.p.exercises[item.exerciseId];
  if (!base) return '';
  const steps = ladder(base.id);
  if (steps.length < 2) return '';
  const cur = P.subs[item.exerciseId] || item.exerciseId;
  const i = Math.max(0, steps.indexOf(cur)), bi = steps.indexOf(base.id);
  const label = i === bi ? 'Standard' : i < bi ? `Più facile${bi - i > 1 ? ` ·${bi - i}` : ''}` : `Più difficile${i - bi > 1 ? ` ·${i - bi}` : ''}`;
  return `<div class="subs">
    <button ${i > 0 ? `data-sub="${steps[i - 1]}"` : 'disabled'}>↓ Più facile</button>
    <span class="lvl"><b>${esc(label)}</b><span class="dots2">${steps.map((s, k) => `<i class="${k === i ? 'on' : ''} ${k === bi ? 'std' : ''}"></i>`).join('')}</span></span>
    <button ${i < steps.length - 1 ? `data-sub="${steps[i + 1]}"` : 'disabled'}>↑ Più difficile</button></div>`;
}

// Su iPhone/iPad gira un solo video alla volta: niente sfondo sfocato duplicato e anteprima del prossimo ferma
// (tre video insieme fanno scattare i modelli meno recenti).
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function videoEl(e) {
  if (e.video) return `<video src="${esc(e.video)}" autoplay muted loop playsinline disableremoteplayback x-webkit-airplay="deny" preload="auto"></video>`;
  const emb = embedUrl(e.videoUrl, { loop: true });
  if (emb) return `<iframe src="${esc(emb)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen title="${esc(e.name)}"></iframe>`;
  return `<div class="novid">${esc(e.name)}<br><span class="muted">video demo non caricato</span></div>`;
}
const nextLabel = (n) => (n.video ? `▶ Video · ${n.block}` : `${n.items[0].reps || ''} ${exOf(n.items[0].exerciseId).name}`);

const FILE_RE = /^\/uploads\/|\.(mp4|webm|mov)(\?|$)/i;
// Blocco video lungo (YouTube / Drive / Vimeo): si guarda e si segue, poi "Fatto".
function renderVideo(s) {
  // video caricato sul server con lo schermo intero attivo (riscaldamento guidato di REBUILD): a tutto schermo, coi comandi del video
  if (P.full && FILE_RE.test(s.video)) {
    const old = P.root.querySelector('.fsvid video');
    if (old && old.dataset.src === s.video) return;
    P.root.innerHTML = `<div class="player fs fsvid"><video src="${esc(s.video)}" data-src="${esc(s.video)}" controls autoplay playsinline preload="auto"></video>
      <div class="fs-top"><button class="icon" data-act="close" aria-label="Chiudi">✕</button><span>${P.steps[P.idx + 1] ? '<button class="btn primary fsvid-skip" data-act="next">Vai al workout ›</button>' : ''}<button class="icon" data-act="tv" aria-label="Guarda sulla TV o sul computer">📺</button>${orientBtn()}${P.opts?.orient ? '' : '<button class="icon" data-act="full" aria-label="Vista normale">⤡</button>'}</span></div>
      <div class="fsvid-bar"><span><small>${esc(s.phase)}</small>${esc(s.block)}</span>${P.steps[P.idx + 1] ? '' : '<button class="btn primary" data-act="next">✓ Fatto</button>'}</div></div>`;
    return;
  }
  const emb = embedUrl(s.video);
  const next = P.steps[P.idx + 1];
  P.root.innerHTML = `<div class="player">
    <div class="p-top">
      <button class="icon" data-act="close" aria-label="Chiudi">✕</button>
      <div class="ttl">${s.pause && s.nextBlock && s.nextBlock !== s.block ? `<small>Recupero · poi ${esc(s.nextPhase || s.phase)}</small>${esc(s.nextBlock)}` : `<small>${esc(s.phase)}</small>${esc(s.block)}`}</div>
      <span class="row" style="gap:6px"><button class="icon" data-act="tv" aria-label="Guarda sulla TV o sul computer">📺</button>${orientBtn()}</span>
    </div>
    <div class="p-scroll">
      <div class="now"><div class="lab">Video${s.minutes ? ` · circa ${s.minutes} min` : ''}</div>${s.notes ? `<div class="note">${esc(s.notes)}</div>` : ''}</div>
      ${emb ? `<div class="video wide"><iframe src="${esc(emb)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen title="${esc(s.block)}"></iframe></div>`
        : FILE_RE.test(s.video) ? `<div class="video wide"><video src="${esc(s.video)}" controls autoplay playsinline preload="auto"></video></div>`
        : `<div class="now" style="margin-top:12px">Questo link non si può mostrare dentro l'app.</div>`}
      ${FILE_RE.test(s.video) ? '' : `<a class="btn block" style="margin-top:12px" href="${esc(s.video)}" target="_blank" rel="noopener">Apri il video a schermo intero ↗</a>`}
      ${next ? `<div class="next"><div class="ph"></div><div><div class="k">DOPO${next.ready ? ` · ${esc(next.block)}` : ''}</div><div class="v">${esc(nextLabel(next))}</div></div></div>` : ''}
    </div>
    <div class="p-ctrl">${controls()}</div>
  </div>`;
}

// orizzontale ⇄ verticale (REBUILD): su Android gira lo schermo, su iPhone basta girare il telefono
const ROT_SVG = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M16.48 2.52c3.27 1.55 5.61 4.72 5.97 8.48h1.5C23.44 4.84 18.29 0 12 0l-.66.03 3.81 3.81 1.33-1.32zm-6.25-.77c-.59-.59-1.54-.59-2.12 0L1.75 8.11c-.59.59-.59 1.54 0 2.12l12.02 12.02c.59.59 1.54.59 2.12 0l6.36-6.36c.59-.59.59-1.54 0-2.12L10.23 1.75zm4.6 19.44L2.81 9.17l6.36-6.36 12.02 12.02-6.36 6.36zm-7.31.29C4.25 19.94 1.91 16.76 1.55 13H.05C.56 19.16 5.71 24 12 24l.66-.03-3.81-3.81-1.33 1.32z"/></svg>';
const orientBtn = (cls = '') => (P.opts?.orient ? `<button class="rotbtn ${cls}" data-act="orient" aria-label="${P.land ? 'Metti in verticale' : 'Metti in orizzontale'}">${ROT_SVG}</button>` : '');
async function toggleOrient() {
  const want = !P.land;
  try {
    if (want) { if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); await screen.orientation.lock('landscape'); }
    else { await screen.orientation.lock('portrait'); if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); }
  } catch { toast(want ? 'Gira il telefono in orizzontale' : 'Gira il telefono in verticale'); }
  P.onOrLate?.();
}
function controls() {
  const s = P.steps[P.idx];
  const pause = (wide) => `<button class="btn ${wide ? 'primary' : 'sq'}" data-act="pause" aria-label="Pausa">${P.running ? (wide ? '❚❚ Pausa' : '❚❚') : wide ? '▶ Riprendi' : '▶'}</button>`;
  if (s.kind === 'manual') return `<button class="btn sq" data-act="prev">⏮</button><button class="btn primary" data-act="next">✓ Fatto</button><button class="btn sq" data-act="next">⏭</button>`;
  if (s.kind === 'stopwatch') return `<button class="btn sq" data-act="prev">⏮</button>${pause(false)}${P.g && !P.g.finished ? '<button class="btn" data-act="gnext">Fatto ›</button>' : ''}<button class="btn primary" data-act="done">✓ Fine</button>`;
  if (P.g && s.emom) return `<button class="btn sq" data-act="prev">⏮</button>${pause(true)}<button class="btn sq" data-act="next">⏭</button>`;
  if (P.g) return `<button class="btn sq" data-act="prev">⏮</button>${pause(!!P.g.finished)}${P.g.finished ? '' : '<button class="btn primary" data-act="gnext">Fatto ›</button>'}<button class="btn sq" data-act="next">⏭</button>`;
  return `<button class="btn sq" data-act="prev">⏮</button>${pause(true)}<button class="btn sq" data-act="next">⏭</button>`;
}
// barra sottile di tutto l'allenamento (riscaldamento, workout, defaticamento) + tasto per saltare riscaldamento/defaticamento
function wholeBar() {
  const n = P.steps.length, s = P.steps[P.idx], parts = [];
  for (const st of P.steps) { const last = parts[parts.length - 1]; if (last && last.t === st.phaseType) last.n++; else parts.push({ t: st.phaseType, n: 1 }); }
  let k = 0;
  const segs = parts.map((x) => { const from = k; k += x.n; const fill = Math.max(0, Math.min(1, (P.idx + 1 - from) / x.n)); return `<i style="flex:${x.n}"><b style="width:${Math.round(fill * 100)}%"></b></i>`; }).join('');
  const skip = (s.phaseType === 'warmup' || s.phaseType === 'cooldown') && n > 1 ? `<button class="skipph" data-act="skipph">Salta ${s.phaseType === 'warmup' ? 'riscaldamento' : 'defaticamento'} ⏭</button>` : '';
  return `<div class="wbar">${segs}</div>${skip}`;
}
// Guarda sulla TV: le web app non possono trasmettere da sole, si usa la trasmissione del telefono/computer.
// Sul TV (o su PC e tablet in orizzontale) il player si dispone da solo a 3 colonne.
function tvHelp() {
  const ua = navigator.userAgent, ios = IOS, android = /Android/i.test(ua);
  const steps = ios ? ['Apri il <b>Centro di controllo</b> (scorri dall\'angolo in alto a destra).', 'Tocca <b>Duplica schermo</b> e scegli la tua TV o l\'Apple TV.', 'Gira il telefono in <b>orizzontale</b>.']
    : android ? ['Apri le <b>impostazioni rapide</b> (scorri dall\'alto) e tocca <b>Trasmetti schermo</b> / Smart View / Screen Cast.', 'Scegli la TV o il Chromecast.', 'Gira il telefono in <b>orizzontale</b>.']
    : ['In Chrome apri il menu <b>⋮</b> → <b>Trasmetti…</b> (o Salva e condividi → Trasmetti) e scegli la TV o il Chromecast.', 'Oppure collega il computer alla TV con il cavo HDMI.', 'Metti il browser a <b>schermo intero</b> (F11): il player si allarga da solo.'];
  const m = document.createElement('div');
  m.className = 'tutmodal tvhelp';
  m.innerHTML = `<div class="tm-top"><b>📺 Guarda sulla TV</b><button class="icon" data-act="tvclose" aria-label="Chiudi">✕</button></div>
    <ol>${steps.map((x) => `<li>${x}</li>`).join('')}</ol>
    <div class="small" style="margin-bottom:10px"><b>Il tasto "Fatto" (AMRAP, a tempo, serie):</b> se duplichi il telefono, lo premi sul telefono come sempre e la TV lo mostra. Dal computer usa la <b>barra spaziatrice</b> (Fatto), <b>P</b> (pausa) e le <b>frecce</b> (avanti/indietro); funzionano anche i tasti play/avanti di cuffie e telecomandi Bluetooth.</div>
    <div class="muted small">Sulla TV, sul computer o sul tablet in orizzontale l'allenamento si dispone da solo: video grande al centro, timer e ripetizioni a sinistra, prossimi esercizi a destra.${ios || android ? ' Puoi anche aprire l\'app direttamente dal browser della smart TV.' : ''}</div>
    <button class="btn primary block" data-act="tvclose" style="margin-top:14px">Ho capito</button>`;
  P.root.querySelector('.player').append(m);
}
// schermi larghi (PC, tablet, TV): colonna a destra con i prossimi esercizi (sul telefono è nascosta)
function upList() {
  const out = [], seen = new Set();
  for (const st of P.steps.slice(P.idx + 1)) {
    if (out.length >= 4) break;
    if (st.video) { out.push({ t: nextLabel(st) }); continue; }
    if (st.ready || (st.rest && !st.pause)) continue;
    if (st.pause) { out.push({ rest: true, t: `Pausa · ${Math.round(st.dur)} s` }); continue; }
    const its = st.items.length <= 3 ? st.items : [st.items[0]];
    const key = st.blockKey + its.map((x) => x.exerciseId).join();
    if (seen.has(key) && (st.emom || st.amrap)) continue; // i giri uguali dello stesso blocco una volta sola
    seen.add(key);
    out.push({ t: its.map((it) => `${it.reps || (it.time ? it.time + 's' : st.kind === 'timed' ? fmt(st.dur) : '')} ${exOf(it.exerciseId).name}`.trim()).join(' + '), b: st.block });
  }
  return `<div class="uplist"><div class="nexthead">Prossimi</div>${out.length ? out.map((x) => `<div class="upi ${x.rest ? 'rest' : ''}"><b>${esc(x.t)}</b>${x.b ? `<span>${esc(x.b)}</span>` : ''}</div>`).join('') : '<div class="upi"><b>Fine allenamento 💪</b></div>'}</div>`;
}
function renderControls() {
  const c = P.root.querySelector('.p-ctrl');
  if (c) c.innerHTML = controls();
}

function render() {
  if (P.opts?.orient) { const l = landNow(); P.land = l; P.full = l; }
  const s = P.steps[P.idx];
  if (s.video) return renderVideo(s);
  const items = s.items;
  const g = P.g;
  const next = P.steps.slice(P.idx + 1).find((x) => !x.rest || x.ready);
  // nel recupero dell'EMOM si guarda già il prossimo esercizio
  const emomRest = g?.finished && s.emom;
  const upNext = emomRest && next && !next.video ? next.items[0] : null;
  const focusItem = upNext || items[Math.min(g ? g.i : P.focus, items.length - 1)];
  const fe = exOf(focusItem.exerciseId);
  const nextUp = (it) => `<div class="upnext"><span>Prossimo esercizio</span><b>${esc(it.reps || (it.time ? it.time + 's' : ''))} ${esc(exOf(it.exerciseId).name)}</b></div>`;
  const bs = P.steps.filter((x) => x.blockKey === s.blockKey && !x.ready && !x.rest);
  const pos = bs.indexOf(s);
  const nextE = next && !next.video && exOf(next.items[0].exerciseId);
  const mode = s.ready ? 'ready' : emomRest ? 'soon' : s.rest ? 'rest' : '';
  const badge = ''; // niente etichetta sul video: è già scritto sopra (recupero / prossimo esercizio)

  // riquadro del timer come in KBMH: a sinistra giro/round, a destra il tempo
  let info;
  if (s.amrap) info = [g ? g.round : P.amrap[s.block] || 0, 'Round fatti'];
  else if (s.kind === 'stopwatch') info = [g ? `${Math.min(g.round + 1, g.rounds || g.round + 1)}/${s.counter}` : s.counter, 'Round'];
  else if (s.ready) info = [s.summary || '', s.block];
  else info = [s.counter || '', s.counterLabel || ''];

  let now;
  if (g) {
    const pace = paceOf(focusItem);
    now = emomRest
      ? (() => {
          const after = P.steps[P.idx + 1], restFirst = after?.rest && !after.ready;
          const nxs = next && !next.video ? next.items : [];
          return `<div class="lab soon-lab">${restFirst ? 'Recupero completo' : 'Prossimo esercizio'} tra <span id="soon">${Math.ceil(P.remaining)}</span> secondi</div>
            ${nxs.length ? `<div class="soonlist">${restFirst ? '<span>Poi</span>' : ''}${nxs.map((it) => `<b>${esc(it.reps || (it.time ? it.time + 's' : ''))} ${esc(exOf(it.exerciseId).name)}</b>`).join('')}</div>` : '<div class="note">Ultimi secondi del blocco!</div>'}`;
        })()
      : g.finished
      ? `<div class="lab">${esc(s.label)}</div><div class="reps">Round finiti!</div><div class="note">Premi FINE per salvare il tuo tempo.</div>`
      : splitOf(s)
      ? `<div class="lab">${esc(s.label)} · nello stesso intervallo</div>
         <div class="splitlist">${items.map((it) => `<div><b>${esc(it.reps || (it.time ? it.time + 's' : ''))}</b><span>${esc(exOf(it.exerciseId).name)}</span></div>`).join('')}</div>
         <div class="gbar"><i></i></div>`
      : `<div class="lab">${esc(s.label)}${s.emom ? (items.length > 1 ? ` · ${g.i + 1} di ${items.length}` : '') : ` · giro ${g.round + 1}`}</div>
         <div class="repline"><span class="repnow" id="rep">${pace.reps ? esc(focusItem.reps) : fmt(Math.ceil(pace.dur - g.t))}</span><span class="reptot">${pace.reps ? 'rip' : 'tempo'}</span></div>
         <div class="name">${esc(fe.name)}</div>
         ${s.emom ? `<div class="gbar"><i></i></div>${items.length > 1 ? '<div class="note donehint">Gli esercizi si alternano da soli, in loop</div>' : ''}` : pace.reps ? '<div class="note donehint">Premi FATTO quando hai finito le ripetizioni</div>' : '<div class="gbar"><i></i></div>'}
         ${items.length < 2 ? '' : `<div class="circuit">${items.map((it, k) => `<button data-focus="${k}" class="${k === g.i ? 'sel' : k < g.i ? 'past' : ''}"><b>${esc(it.reps || (it.time ? it.time + 's' : ''))}</b><span>${esc(exOf(it.exerciseId).name)}</span></button>`).join('')}</div>`}`;
  } else if (items.length > 1) {
    now = `<div class="lab">${esc(s.ready ? 'Preparati · si parte con' : s.label)}</div><div class="circuit">${items.map((it, k) => `<button data-focus="${k}" class="${k === P.focus ? 'sel' : ''}"><b>${esc(it.reps || (it.time ? it.time + 's' : ''))}</b><span>${esc(exOf(it.exerciseId).name)}</span></button>`).join('')}</div>`;
  } else {
    now = s.rest && !s.ready
      ? `<div class="lab rest-lab">${s.pause ? 'Pausa tra i blocchi' : 'Recupero'}</div><div class="reps">Respira</div>${nextUp(focusItem)}${s.pause && s.nextBlock ? `<div class="note">Poi: ${esc(s.nextBlock)}${s.summary ? ` · ${esc(s.summary)}` : ''}</div>` : ''}`
      : `<div class="lab">${esc(s.ready ? 'Preparati · si parte con' : s.label)}</div>${focusItem.reps ? `<div class="reps">${esc(focusItem.reps)}</div>` : ''}<div class="name">${esc(fe.name)}</div>`;
  }

  // "Dopo": il prossimo esercizio in una riga sopra il video, mentre si lavora (nel recupero c'è già l'anteprima)
  const afterIt = s.ready || s.rest || emomRest ? null
    : g && !s.emom && items.length > 1 && g.i < items.length - 1 ? items[g.i + 1]
    : next && !next.video ? next.items[0] : null;
  const after = afterIt ? `${afterIt.reps || (afterIt.time ? afterIt.time + 's' : '')} ${exOf(afterIt.exerciseId).name}` : next?.video && !s.rest && !s.ready ? nextLabel(next) : '';
  // anteprima: un fotogramma fermo del video dell'esercizio dopo (non parte, così non appesantisce il telefono)
  const afterVid = afterIt && (exOf(afterIt.exerciseId).videoBox || exOf(afterIt.exerciseId).video);
  const afterGroup = afterIt && next && !next.video && next.items[0] === afterIt && group(next) ? next.items : null;
  const afterTxt = afterGroup ? afterGroup.map((it) => `<div class="agrp"><span>${esc(it.reps || (it.time ? it.time + ' sec' : ''))}</span> <b>${esc(exOf(it.exerciseId).name)}</b></div>`).join('')
    : afterIt ? `<span>${esc(afterIt.reps || (afterIt.time ? afterIt.time + ' sec' : ''))}</span><b>${esc(exOf(afterIt.exerciseId).name)}</b>` : `<b>${esc(after.trim())}</b>`;
  const afterPill = after ? `<div class="nextcard">${afterVid ? `<video class="athumb" src="${esc(afterVid)}#t=1" muted playsinline disableremoteplayback x-webkit-airplay="deny" preload="metadata"></video>` : '<div class="athumb"></div>'}<div class="atxt">${afterTxt}</div></div>` : '';
  const oldVideos = [...P.root.querySelectorAll('video')];
  if (P.full) return renderFull({ s, g, items, fe, focusItem, mode, bs, pos }, oldVideos);
  P.root.innerHTML = `<div class="player tz${P.tz} ${mode === 'rest' ? 'resting' : mode === 'soon' ? 'soon' : ''}">
    <div class="p-top">
      <button class="icon" data-act="close" aria-label="Chiudi">✕</button>
      <div class="ttl">${s.pause && s.nextBlock && s.nextBlock !== s.block ? `<small>Recupero · poi ${esc(s.nextPhase || s.phase)}</small>${esc(s.nextBlock)}` : `<small>${esc(s.phase)}</small>${esc(s.block)}`}</div>
      <span class="row" style="gap:6px"><button class="icon" data-act="full" aria-label="Schermo intero">⛶</button><button class="icon" data-act="tv" aria-label="Guarda sulla TV">📺</button><button class="icon tz" data-act="tz" aria-label="Grandezza del testo">A<small>${['', '+', '++'][P.tz]}</small></button>
      ${navigator.audioSession ? `<button class="icon ${P.mix ? 'on' : ''}" data-act="mix" aria-label="Musica in sottofondo">🎵</button>` : ''}<button class="icon ${P.voice ? 'on' : ''}" data-act="voice" aria-label="Voce">${P.voice ? '🔊' : '🔈'}</button></span>
    </div>
    <div class="p-scroll">
      ${wholeBar()}
      <div class="timer ${mode}">
        <div class="tinfo"><span>${esc(info[1])}</span><b>${esc(String(info[0]))}</b></div>
        <div class="tclock"><div class="big" id="clock">${clockText()}</div><small>${s.kind === 'stopwatch' ? (s.cap ? `Tempo · cap ${fmt(s.cap)}` : 'Tempo') : s.kind === 'manual' ? 'Al tuo ritmo' : 'Tempo rimasto'}</small></div>
      </div>
      ${!s.ready && bs.length > 1 ? `<div class="bar">${bs.map((x, k) => `<i class="${k < pos ? 'done' : k === pos ? 'cur' : ''}"></i>`).join('')}</div>` : '<div style="height:12px"></div>'}
      <div class="now ${s.rest ? 'rest' : ''}">
        ${now}
        ${!g?.finished && (focusItem.notes || fe.cues) ? `<div class="note">${esc(focusItem.notes || fe.cues)}${fe.muscles ? `<span class="mus"><b>Muscoli:</b> ${esc(fe.muscles)}</span>` : ''}</div>` : ''}
        ${s.notes && !s.rest && !g ? `<div class="note">${esc(s.notes)}</div>` : ''}
        ${!g?.finished && P.subs[focusItem.exerciseId] && P.p.exercises[focusItem.exerciseId] ? `<div class="subnote">Stai facendo una variante al posto di <b>${esc(P.p.exercises[focusItem.exerciseId].name)}</b> <button data-sub="${esc(focusItem.exerciseId)}">↺ Torna all'originale</button></div>` : ''}
        ${g?.finished ? '' : variantButtons(focusItem)}
        ${!g?.finished && P.p.tutorials?.[focusItem.exerciseId] ? `<button class="tutbtn" data-act="tut" data-ex="${esc(focusItem.exerciseId)}">▶ Guarda il tutorial</button>` : ''}
      </div>
      ${g && !g.finished && splitOf(s) ? `<div class="video sq split n${items.length}">${items.map((it) => { const e = exOf(it.exerciseId), src = e.videoBox || e.video; return src ? `<video src="${esc(src)}" autoplay muted loop playsinline disableremoteplayback x-webkit-airplay="deny" preload="auto"></video>` : '<div></div>'; }).join('')}</div>`
        : `<div class="video sq">${fe.videoBox ? `<video src="${esc(fe.videoBox)}" autoplay muted loop playsinline disableremoteplayback x-webkit-airplay="deny" preload="auto"></video>` : videoEl(fe)}${badge}${orientBtn('onvid')}</div>`}
      ${afterPill ? `<div class="nexthead">Dopo</div>${afterPill}` : '<div class="nexthead" style="visibility:hidden">Dopo</div><div class="nextcard" style="visibility:hidden"><div class="athumb"></div></div>'}
      ${upList()}
    </div>
    <div class="p-ctrl">${controls()}</div>
  </div>`;
  keepVideos(oldVideos);
  fitVideos();
  // nella riga dei movimenti l'esercizio in corso resta sempre in vista
  const cur = P.root.querySelector('.circuit .sel');
  if (cur) cur.parentElement.scrollLeft = cur.offsetLeft - (cur.parentElement.clientWidth - cur.offsetWidth) / 2;
  checkAutoplay();
  updateClock();
}
// Schermo intero: il video riempie il telefono, sopra solo tempo, ripetizioni e nome.
// I tasti compaiono con un tocco e spariscono dopo 4 s; "Fatto" resta sempre quando serve. Nel recupero schermo nero.
function renderFull({ s, g, items, fe, focusItem, mode, bs, pos }, oldVideos) {
  const rest = (s.rest && !s.ready) || mode === 'rest';
  const vsrc = (e) => e.videoV || e.videoBox || e.video;
  // fsX = dove tagliare il 4:3 in verticale (0 sinistra, 50 centro, 100 destra), si regola nel pannello per ogni esercizio
  const fpos = (e) => (e.videoV || e.fsX == null || e.fsX === '' ? '' : ` style="object-position:${Number(e.fsX)}% 50%"`);
  const vid = (e) => vsrc(e) ? `<video src="${esc(vsrc(e))}"${fpos(e)} autoplay muted loop playsinline disableremoteplayback x-webkit-airplay="deny" preload="auto"></video>` : '<div></div>';
  const split = g && !g.finished && splitOf(s);
  // nel recupero sotto il timer gira il prossimo esercizio, scurito (così si capisce cosa arriva)
  const media = `<div class="fsv ${split ? 'split' : ''} ${rest ? 'dim' : ''}">${split ? items.map((it) => vid(exOf(it.exerciseId))).join('') : vid(fe)}</div>`;
  const rp = (it) => it.reps || (it.time ? it.time + 's' : '');
  const label = split ? items.map((it) => `${rp(it) ? `<b>${esc(rp(it))}</b> ` : ''}${esc(exOf(it.exerciseId).name)}`).join('<br>') : `${rp(focusItem) ? `<b>${esc(rp(focusItem))}</b> ` : ''}${esc(fe.name)}`;
  const done = s.kind === 'manual' ? 'next' : g && !g.finished && !s.emom ? 'gnext' : '';
  P.root.innerHTML = `<div class="player fs ${rest ? 'resting' : ''} ${P.ui ? 'ui' : ''}">
    ${media}
    <div class="fs-top"><button class="icon" data-act="close" aria-label="Chiudi">✕</button><span><button class="icon" data-act="tv" aria-label="Guarda sulla TV o sul computer">📺</button>${orientBtn()}<button class="icon" data-act="full" aria-label="Vista normale">⤡</button></span></div>
    <div class="fs-hud">
      ${rest ? `<div class="fs-lab">${s.pause ? 'Pausa' : 'Recupero'} · poi</div>` : s.ready ? '<div class="fs-lab">Preparati</div>' : ''}
      <div class="fs-row"><div><div class="fs-clock" id="clock">${clockText()}</div>
        <div class="fs-ex">${label}</div></div>
        ${done && !rest ? `<button class="fs-done" data-act="${done}" aria-label="Fatto">✓</button>` : ''}</div>
      ${!s.ready && !rest && bs.length > 1 ? `<div class="bar">${bs.map((x, k) => `<i class="${k < pos ? 'done' : k === pos ? 'cur' : ''}"></i>`).join('')}</div>` : ''}
    </div>
    <div class="p-ctrl">${controls()}</div>
  </div>`;
  keepVideos(oldVideos);
  checkAutoplay();
  updateClock();
}
function showUi() {
  P.ui = true; P.root.querySelector('.player.fs')?.classList.add('ui');
  clearTimeout(P.uiT); P.uiT = setTimeout(() => { if (!P) return; P.ui = false; P.root.querySelector('.player.fs')?.classList.remove('ui'); }, 4000);
}
// Riquadro 4:3 come KBMH: i video orizzontali lo riempiono, quelli vecchi verticali stanno interi su fondo nero.
function fitVideos() {
  P.root.querySelectorAll('.video.sq video').forEach((v) => {
    const fit = () => v.classList.toggle('land', v.videoWidth / v.videoHeight > 1.2);
    if (v.readyState >= 1) fit(); else v.addEventListener('loadedmetadata', fit, { once: true });
  });
}
// Con il risparmio energetico l'iPhone non fa partire i video da soli: sembra tutto bloccato.
// Se succede, compare un tasto: un tocco e i video ripartono (e da lì in poi vanno da soli).
function checkAutoplay() {
  const v = P.root.querySelector('.video video');
  if (!v) return;
  if (P.videoTapped) { for (const x of P.root.querySelectorAll('video[autoplay]')) x.play().catch(() => {}); return; } // dopo il tocco li avvia l'app
  const p = v.play?.();
  if (!p?.catch) return;
  p.catch(() => {
    if (P.root.querySelector('.tapplay')) return;
    const b = document.createElement('button');
    b.className = 'tapplay'; b.textContent = '▶ Tocca per avviare il video';
    b.onclick = (ev) => { ev.stopPropagation(); P.videoTapped = true; for (const x of P.root.querySelectorAll('video[autoplay]')) x.play().catch(() => {}); b.remove(); };
    (v.closest('.video') || v.parentElement).append(b);
  });
}
// Rimette al loro posto i video che erano già caricati e in riproduzione (stesso file, stesso ruolo):
// così a ogni cambio schermata il telefono non riscarica e ridecodifica tutto da capo, che sui telefoni
// meno potenti (soprattutto iPhone) faceva bloccare il player.
function keepVideos(old) {
  const cache = (P.vcache ||= []);
  const pool = old.filter((v) => v.src).concat(cache);
  for (const nv of P.root.querySelectorAll('video')) {
    const cls = (v) => v.className.replace(/\bland\b/, '').trim(); // 'land' lo aggiunge fitVideos dopo: non conta
    const i = pool.findIndex((v) => v.src === nv.src && cls(v) === cls(nv));
    if (i < 0) continue;
    const ov = pool.splice(i, 1)[0];
    const ci = cache.indexOf(ov); if (ci >= 0) cache.splice(ci, 1);
    nv.replaceWith(ov);
    if (ov.paused) ov.play().catch(() => {});
  }
  // i video tolti dallo schermo restano pronti in memoria (gli ultimi 6): nell'EMOM che alterna gli esercizi
  // si rimettono senza ricaricarli; quelli più vecchi si liberano davvero
  for (const v of pool) if (!cache.includes(v)) { v.pause(); cache.push(v); }
  while (cache.length > 6) { const v = cache.shift(); v.removeAttribute('src'); v.load(); }
}

const t_ex = (ev) => ev.target.closest('[data-ex]').dataset.ex;
function onClick(ev) {
  const note = ev.target.closest('.now .note');
  if (note) return note.classList.toggle('open'); // descrizione: tocca per leggerla tutta
  const t = ev.target.closest('button');
  if (P?.full && ev.detail && !t?.dataset.act?.startsWith('full')) showUi(); // schermo intero: un tocco mostra i tasti
  if (!t || !P) return;
  ac(); // sblocca l'audio su iOS al primo tocco
  keepAwake(); // un tocco permette di riavviare lo schermo-sempre-acceso se il telefono l'aveva tolto
  const s = P.steps[P.idx];
  if (t.dataset.focus) {
    const k = Number(t.dataset.focus);
    if (P.g) { P.g.i = k; P.g.t = 0; P.g.rep = 0; } else P.focus = k;
    return render();
  }
  if (t.dataset.sub) {
    const base = s.items[Math.min(P.g ? P.g.i : P.focus, s.items.length - 1)].exerciseId;
    if (t.dataset.sub === base) delete P.subs[base]; else P.subs[base] = t.dataset.sub;
    store.set('subs', P.subs);
    return render();
  }
  switch (t.dataset.act) {
    case 'close': if (confirm('Vuoi uscire dall\'allenamento?')) { const o = P.opts; stopPlayer(); o.onExit?.(); } break;
    case 'tv': tvHelp(); break;
    case 'orient': toggleOrient(); break;
    case 'full': if (P.opts?.orient) { toggleOrient(); break; } P.full = !P.full; P.ui = false; store.set('full', P.full); render(); break;
    case 'tz': P.tz = (P.tz + 1) % 3; store.set('tz', P.tz); render(); break;
    case 'skipph': {
      // salta tutto il riscaldamento (o il defaticamento): si va al primo passo della parte dopo
      const ph = s.phaseType, nm = ph === 'warmup' ? 'il riscaldamento' : 'il defaticamento';
      if (!confirm(`Vuoi saltare ${nm}?`)) break;
      let j = P.idx; while (j < P.steps.length && P.steps[j].phaseType === ph) j++;
      P.running = true; enterStep(j); break;
    }
    case 'mix': P.mix = !P.mix; store.set('mix', P.mix); try { navigator.audioSession.type = P.mix ? 'ambient' : 'playback'; } catch {}
      toast(P.mix ? '🎵 Musica in sottofondo: la tua musica continua (col tasto silenzioso attivo bip e voce non si sentono)' : 'Musica in sottofondo spenta: bip e voce si sentono anche col tasto silenzioso'); render(); break;
    case 'voice': P.voice = !P.voice; store.set('voice', P.voice); if (!P.voice) speechSynthesis?.cancel?.(); render(); break;
    case 'pause': togglePause(); break;
    case 'tut': {
      // mette in pausa e apre il tutorial sopra il player
      const t = P.p.tutorials[t_ex(ev)];
      if (P.running && s.kind !== 'manual') togglePause();
      const emb = embedUrl(t.videoUrl);
      const m = document.createElement('div');
      m.className = 'tutmodal';
      m.innerHTML = `<div class="tm-top"><b>${esc(t.title)}</b><button class="icon" data-act="tutclose" aria-label="Chiudi">✕</button></div>
        ${emb ? `<div class="video wide"><iframe src="${esc(emb)}" allow="autoplay; encrypted-media; fullscreen" allowfullscreen></iframe></div>` : FILE_RE.test(t.videoUrl) ? `<div class="video wide"><video src="${esc(t.videoUrl)}" controls autoplay playsinline></video></div>` : ''}
        ${FILE_RE.test(t.videoUrl) ? '' : `<a class="btn block" href="${esc(t.videoUrl)}" target="_blank" rel="noopener" style="margin-top:12px">Apri a schermo intero ↗</a>`}
        <div class="muted small" style="margin-top:10px;text-align:center">L'allenamento è in pausa: chiudi e premi ▶ per riprendere.</div>`;
      P.root.querySelector('.player').append(m);
      break;
    }
    case 'tutclose': case 'tvclose': ev.target.closest('.tutmodal')?.remove(); break;
    case 'gnext': if (P.g && !P.g.finished) advanceGuide(); break;
    case 'done': freezeStopwatch(); askScore(s, 'fortime', { seconds: Math.round(elapsed()) }); break;
    case 'sc-inc': case 'sc-dec': { const i = t.closest('.stepper').querySelector('input'); i.value = Math.max(0, (Number(i.value) || 0) + (t.dataset.act === 'sc-inc' ? 1 : -1)); break; }
    case 'sc-save': saveScore(t.closest('.scoremodal')); break;
    case 'next':
      if (s.ladder && s.lastRung && !P.awaiting) return askScore(s, 'fortime', { seconds: Math.round((Date.now() - (P.ladderStart[s.blockKey] || P.started)) / 1000) });
      if (s.amrap && !P.awaiting) { const c = amrapCounts(s); if (c.rounds || c.reps || P.remaining < s.dur - 15) return askScore(s, 'amrap', c); }
      P.running = true; enterStep(P.idx + 1); break;
    case 'prev': P.running = true; enterStep(P.idx - 1); break;
  }
}

function finish() {
  const secs = Math.round((Date.now() - P.started) / 1000);
  const results = {};
  for (const [k, v] of Object.entries(P.amrap)) results[k] = typeof v === 'number' ? `${v} round` : v;
  for (const [k, v] of Object.entries(P.fortime)) results[k] = v;
  say(pick(['Allenamento finito. Grande lavoro!', 'Finito! Ottimo lavoro oggi.', 'Fatto! Anche oggi è andata.']));
  const { opts, p, w } = P;
  const scores = Object.values(P.scores);
  stopPlayer();
  opts.onFinish?.({ programId: p.id, programTitle: p.title, workoutId: w.id, workoutTitle: w.title, seconds: secs, results, scores });
}
