// INVITA E VINCI (dati da referral.js sul server): #/invita = punti, link e premi · #/invita/amici = chi si è iscritto
let H, ST;
export const invSetup = (h) => { H = h; };
const esc = (s) => H.esc(s);
const dIt = (d) => new Date(d + 'T12:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
const linkOf = () => `${location.hostname === 'localhost' ? location.origin : 'https://app.un-member.com'}/i/${ST.code.toLowerCase()}`;
const load = async () => { ST = await H.api('/api/me/referral'); return ST; };
const pl = (n, a, b) => `${n} ${n === 1 ? a : b}`;

// riquadro nel Profilo
export async function invCard(el) {
  try { await load(); } catch { return; }
  if (!el || ST.off) return;
  const next = ST.prizes.find((p) => p.pts > ST.points), got = ST.prizes.some((p) => p.pts <= ST.points);
  el.innerHTML = `<a class="card inv-card" href="#/invita"><span class="inv-ico">🎁</span><div style="flex:1"><b>Invita e vinci</b>${ST.preview ? ' <span class="pill">Solo staff</span>' : ''}<div class="muted small">${got ? 'Hai un premio da richiedere!' : next ? `Porta i tuoi amici: ti mancano ${next.pts - ST.points} punti per ${esc(next.title)}` : ''}</div></div><b class="inv-o">${ST.points}</b></a>`;
}
const head = (back, href, title) => `<a class="back" href="${href}">‹ ${back}</a><div class="h1">${title}</div>${ST.preview ? '<div class="card small rb-prev">👀 <b>Anteprima</b> · lo vedi solo tu, finché non lo accendi dal pannello.</div>' : ''}`;

export async function invRoute(parts) {
  await load();
  if (ST.off) { location.replace('#/profile'); return; }
  return parts[0] === 'amici' ? friendsView() : homeView();
}
function homeView() {
  const paid = ST.friends.filter((f) => f.state === 'ok' || f.state === 'wait').length, trial = ST.friends.filter((f) => f.state === 'trial').length;
  H.page('profile', `${head('Profilo', '#/profile', 'Invita e <em>vinci</em>')}
    <a class="card inv-pts" href="#/invita/amici"><div><span class="inv-big">${ST.points}</span> <b>${ST.points === 1 ? 'punto' : 'punti'}</b>
      <div class="muted small">${pl(paid, 'amico abbonato', 'amici abbonati')}${trial ? ` · ${trial} in prova` : ''}${ST.waiting ? ` · ${ST.waiting} punti in arrivo` : ''}</div></div><span class="go">I tuoi amici ›</span></a>
    <div class="card"><b>Il tuo link</b><div class="inv-link">${esc(linkOf().replace('https://', ''))}</div>
      <div class="row" style="gap:8px;flex-wrap:nowrap"><button class="btn primary" style="flex:1" id="ishare">Condividi</button><button class="btn" style="flex:1" id="icopy">Copia</button></div>
      <div class="muted small" style="margin-top:10px">Mettilo in bio, nelle storie o mandalo su WhatsApp. Chi si iscrive da un altro telefono può scrivere il codice amico <b style="color:var(--text)">${esc(ST.code)}</b>.</div></div>
    ${ST.open ? `<div class="card inv-open"><b>⏳ Hai chiesto ${esc(ST.open.title)}</b><div class="muted small">Alessio deve confermare. Ti avvisiamo appena è attivo.</div></div>` : ''}
    <div class="h2">I premi</div><div class="card inv-list">${ST.prizes.map((p) => { const ok = ST.points >= p.pts; return `<div><div class="row between" style="flex-wrap:nowrap"><div><b>${esc(p.title)}</b><div class="muted small">${p.pts} punti${ok ? '' : ` · te ne mancano ${p.pts - ST.points}`}</div></div>${ok ? `<button class="btn primary inv-s" data-prize="${p.id}" ${ST.open ? 'disabled' : ''}>Richiedi</button>` : '<span>🔒</span>'}</div><div class="inv-bar"><i style="width:${Math.max(0, Math.min(100, Math.round((ST.points / p.pts) * 100)))}%"></i></div></div>`; }).join('')}</div>
    <div class="muted small" style="text-align:center;margin-bottom:14px">I punti non scadono: usali subito o tienili per un premio più grande.</div>
    <div class="h2">Quanti punti prendi</div>${perBox()}
    ${ST.past.length ? `<div class="h2">Premi richiesti</div><div class="card inv-list">${ST.past.map((p) => `<div class="row between"><span>${esc(p.title)}<span class="muted small"> · ${dIt(p.at)}</span></span><span class="pill ${p.ok ? 'ok' : ''}">${p.ok ? 'Confermato' : 'Non confermato'}</span></div>`).join('')}</div>` : ''}`);
  document.getElementById('icopy').onclick = async () => { try { await navigator.clipboard.writeText(linkOf()); H.toast('Link copiato'); } catch { prompt('Copia il tuo link:', linkOf()); } };
  document.getElementById('ishare').onclick = async () => {
    const text = 'Mi alleno con UN-MEMBER, kettlebell e corpo libero. Provala gratis una settimana:';
    if (!navigator.share) return document.getElementById('icopy').click();
    try { await navigator.share({ title: 'UN-MEMBER', text, url: linkOf() }); } catch {}
  };
  document.querySelectorAll('[data-prize]').forEach((b) => (b.onclick = () => ask(ST.prizes.find((p) => p.id === b.dataset.prize))));
}
const perBox = () => `<div class="card inv-list">${[['Amico col mensile', 'm'], ['Amico coi 6 mesi', 's'], ['Amico con l\'annuale', 'y']].map(([t, k]) => `<div class="row between"><span>${t}</span><b class="inv-o">${ST.per[k]}</b></div>`).join('')}</div>
  <div class="muted small" style="margin:-2px 0 14px">I punti arrivano una volta sola per ogni amico, ${ST.wait} giorni dopo il suo primo pagamento. Sui rinnovi non ne arrivano altri. Vale per chi non ha mai avuto un account.</div>`;
function friendsView() {
  const row = (f) => `<div class="row between" style="flex-wrap:nowrap"><div><b>${esc(f.name)}</b><div class="muted small">${f.state === 'trial' ? `In prova fino al ${dIt(f.until)}` : f.state === 'free' ? 'Iscritto, non ancora abbonato' : f.state === 'wait' ? `${f.plan} · punti validi dal ${dIt(f.due)}` : f.state === 'no' ? 'Abbonamento annullato' : f.plan || 'Aggiunti da Alessio'}</div></div>${f.pts && f.state !== 'no' ? `<b class="${f.state === 'ok' ? 'inv-o' : 'muted'}">${f.pts > 0 ? '+' : ''}${f.pts}</b>` : '<span class="muted small">—</span>'}</div>`;
  H.page('profile', `${head('Invita e vinci', '#/invita', 'I tuoi <em>amici</em>')}
    ${ST.friends.length ? `<div class="card inv-list">${ST.friends.map(row).join('')}</div>` : '<div class="card"><b>Ancora nessuno</b><div class="muted small">Manda il tuo link a chi vuoi portare ad allenarsi: quando si iscrive lo trovi qui.</div></div>'}
    <div class="h2">Quanti punti prendi</div>${perBox()}`);
}
function ask(p) {
  const m = document.createElement('div'); m.className = 'tutmodal introsheet';
  m.innerHTML = `<div class="sc-box"><div class="h1" style="font-size:24px;margin-top:0">Usi <em>${p.pts} punti?</em></div>
    <div class="muted">Chiedi <b style="color:var(--text)">${esc(p.title)}</b>. Parte quando finisce quello che hai già pagato. Ti restano ${ST.points - p.pts} punti.</div>
    <div class="row" style="gap:8px;margin-top:16px;flex-wrap:nowrap"><button class="btn" style="flex:1" data-no>Li tengo</button><button class="btn primary" style="flex:1" data-yes>Richiedi</button></div></div>`;
  m.onclick = async (e) => {
    if (e.target === m || e.target.closest('[data-no]')) return m.remove();
    const y = e.target.closest('[data-yes]'); if (!y || y.disabled) return;
    y.disabled = true;
    try { ST = await H.api('/api/me/referral/request', 'POST', { prize: p.id }); m.remove(); H.toast('Richiesta mandata ad Alessio 🎁'); homeView(); } catch (err) { m.remove(); H.toast(err.message, true); }
  };
  document.body.append(m);
}
