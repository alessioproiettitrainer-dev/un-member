// Risposte automatiche su Instagram (il nostro "ManyChat"): solo API ufficiale di Meta (Instagram API con login Instagram).
// Commento con parola chiave → risposta pubblica + DM col link; DM o risposta a una storia con parola chiave → DM col link.
// Configurazione in db.igbot (token e segreto mai restituiti al pannello), regole da Pannello → Instagram.
const crypto = require('crypto');
const express = require('express');

const G = 'https://graph.instagram.com/v23.0';
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const kwList = (r) => String(r.kw || '').split(',').map(norm).filter(Boolean);
// la parola chiave vale se è una parola del testo (o una frase contenuta), non un pezzo di parola: "21" sì in "21!", no in "2100"
const hasKw = (text, r) => { const t = ` ${norm(text)} `; return kwList(r).some((k) => t.includes(` ${k} `)); };
const pick = (s) => { const v = String(s || '').split('\n').map((x) => x.trim()).filter(Boolean); return v[Math.floor(Math.random() * v.length)] || ''; };

module.exports = function igbot(app, { getDb, save, bump, appUrl, adminKey }) {
  const C = () => (getDb().igbot ||= { on: false, rules: [], log: [], sent: {}, seen: {} });
  const verifyToken = crypto.createHmac('sha256', adminKey).update('igwebhook').digest('hex').slice(0, 24);
  let dirty = false; setInterval(() => { if (dirty) { dirty = false; save(); } }, 60000);
  const log = (e) => { const c = C(); c.log.unshift({ t: new Date().toISOString(), ...e }); c.log.length = Math.min(c.log.length, 200); dirty = true; };

  async function api(method, p, body) {
    const c = C(); if (!c.token) throw new Error('manca il token');
    const r = await fetch(`${G}/${p}`, { method, headers: { Authorization: `Bearer ${c.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.error?.message || `errore ${r.status}`);
    return j;
  }
  // link del bottone: passa da noi per contare i click, poi va alla pagina con gli utm
  const linkOf = (r, kind) => `${appUrl}/r/ig/${encodeURIComponent(r.id)}?m=${kind}`;
  // messaggio con bottone; se Instagram non accetta il bottone, testo semplice col link
  async function sendDm(recipient, r, kind) {
    const text = String(r.text || '').slice(0, 640), url = r.url ? linkOf(r, kind) : '';
    if (url && r.btn) try { return await api('POST', 'me/messages', { recipient, message: { attachment: { type: 'template', payload: { template_type: 'button', text, buttons: [{ type: 'web_url', url, title: String(r.btn).slice(0, 20) }] } } } }); } catch {}
    return api('POST', 'me/messages', { recipient, message: { text: url ? `${text}\n\n👉 ${url}` : text } });
  }
  // massimo un DM automatico ogni 24 ore per persona e regola; limite di sicurezza di 150 all'ora (Meta ne permette circa 200)
  const hourly = [];
  const canSend = (uid, r) => { const c = C(), k = `${r.id}:${uid}`, now = Date.now(); while (hourly.length && now - hourly[0] > 36e5) hourly.shift();
    if (c.sent[k] && now - c.sent[k] < 864e5) return 'già mandato nelle ultime 24 ore'; if (hourly.length >= 150) return 'limite orario'; return ''; };
  const markSent = (uid, r) => { C().sent[`${r.id}:${uid}`] = Date.now(); hourly.push(Date.now()); };

  async function onComment(v) {
    const c = C(), uid = v.from?.id, user = v.from?.username || uid;
    if (!uid || uid === c.igId || !v.id || c.seen[v.id]) return; c.seen[v.id] = Date.now();
    const r = c.rules.find((x) => x.on && x.comment && hasKw(v.text, x)); if (!r) return;
    bump('ig_comment', r.id);
    const e = { kind: 'commento', user, text: String(v.text || '').slice(0, 80), rule: r.name || r.id };
    const reply = pick(r.reply);
    if (reply) try { await api('POST', `${v.id}/replies`, { message: reply.replace(/\{nome\}/g, '@' + (v.from?.username || '')) }); } catch (er) { e.err = 'risposta pubblica: ' + er.message; }
    const why = canSend(uid, r);
    if (why) e.skip = why;
    else try { await sendDm({ comment_id: v.id }, r, 'comment'); markSent(uid, r); bump('ig_sent', r.id); e.ok = true; } catch (er) { e.err = (e.err ? e.err + ' · ' : '') + 'DM: ' + er.message; }
    log(e);
  }
  async function onMessage(m) {
    const c = C(), uid = m.sender?.id, msg = m.message;
    if (!msg || msg.is_echo || !uid || uid === c.igId || msg.is_deleted) return;
    if (msg.mid && c.seen[msg.mid]) return; if (msg.mid) c.seen[msg.mid] = Date.now();
    const story = !!msg.reply_to?.story;
    const r = c.rules.find((x) => x.on && (story ? x.story : x.dm) && (hasKw(msg.text, x) || (story && x.anyStory))); if (!r) return;
    bump('ig_dm_in', r.id);
    const e = { kind: story ? 'storia' : 'DM', user: uid, text: String(msg.text || '').slice(0, 80), rule: r.name || r.id };
    const why = canSend(uid, r);
    if (why) e.skip = why;
    else try { await sendDm({ id: uid }, r, story ? 'story' : 'dm'); markSent(uid, r); bump('ig_sent', r.id); e.ok = true; } catch (er) { e.err = er.message; }
    log(e);
  }

  // ---- webhook di Meta (prima di express.json: serve il corpo grezzo per controllare la firma) ----
  app.get('/api/ig/webhook', (req, res) => (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === verifyToken ? res.send(String(req.query['hub.challenge'] || '')) : res.sendStatus(403)));
  app.post('/api/ig/webhook', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
    res.sendStatus(200); // Meta vuole la risposta subito
    const c = C(), raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    if (!c.secret) return log({ kind: 'webhook', err: 'manca il segreto dell\'app: evento ignorato' });
    const sig = 'sha256=' + crypto.createHmac('sha256', c.secret).update(raw).digest('hex'), got = String(req.get('x-hub-signature-256') || '');
    if (got.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(sig))) return log({ kind: 'webhook', err: 'firma non valida: evento ignorato' });
    if (!c.on) return;
    let b; try { b = JSON.parse(raw.toString('utf8')); } catch { return; }
    for (const en of b.entry || []) {
      for (const ch of en.changes || []) if (ch.field === 'comments' || ch.field === 'live_comments') onComment(ch.value || {}).catch((e) => log({ kind: 'commento', err: e.message }));
      for (const m of en.messaging || []) onMessage(m).catch((e) => log({ kind: 'DM', err: e.message }));
    }
  });
  // click sul bottone del DM → pagina con utm (instagram / comment|dm|story / regola)
  app.get('/r/ig/:id', (req, res) => {
    const r = (C().rules || []).find((x) => x.id === req.params.id); if (!r?.url) return res.redirect(302, '/');
    if (!/bot|crawl|preview|facebookexternalhit/i.test(req.get('user-agent') || '')) bump('ig_click', r.id);
    let u; try { u = new URL(r.url); } catch { return res.redirect(302, '/'); }
    const m = ['comment', 'dm', 'story'].includes(req.query.m) ? req.query.m : 'dm';
    if (!u.searchParams.has('utm_source')) { u.searchParams.set('utm_source', 'instagram'); u.searchParams.set('utm_medium', m); u.searchParams.set('utm_campaign', r.id); }
    res.redirect(302, u.toString());
  });

  // token di Instagram: dura 60 giorni, lo rinnoviamo da soli ogni 20; pulizia dei "già visti" più vecchi di 3 giorni
  async function refresh() {
    const c = C(); if (!c.token) return;
    if (Date.now() - (c.tokenAt || 0) > 20 * 864e5) try {
      const r = await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(c.token)}`), j = await r.json();
      if (j.access_token) { c.token = j.access_token; c.tokenAt = Date.now(); delete c.tokenErr; } else c.tokenErr = j.error?.message || 'rinnovo non riuscito';
      dirty = true;
    } catch (e) { c.tokenErr = e.message; }
    const old = Date.now() - 3 * 864e5; for (const [k, t] of Object.entries(c.seen || {})) if (t < old) delete c.seen[k];
    for (const [k, t] of Object.entries(c.sent || {})) if (t < Date.now() - 864e5) delete c.sent[k];
  }
  setInterval(() => refresh().catch(() => {}), 6 * 3600e3); setTimeout(() => refresh().catch(() => {}), 60e3);
  // collegamento: chi è l'account e iscrizione ai commenti e ai messaggi
  async function connect() {
    const c = C(), me = await api('GET', 'me?fields=user_id,username');
    c.igId = String(me.user_id || me.id); c.username = me.username;
    await api('POST', 'me/subscribed_apps?subscribed_fields=comments,messages');
    c.connErr = ''; dirty = true; return me;
  }

  // ---- pannello ----
  const view = () => {
    const c = C(), db = getDb(), from = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10), st = {};
    for (const [d, evs] of Object.entries(db.stats || {})) if (d >= from) for (const ev of ['ig_comment', 'ig_dm_in', 'ig_sent', 'ig_click']) for (const [rid, n] of Object.entries(evs[ev] || {})) ((st[rid] ||= {})[ev] = (st[rid][ev] || 0) + n);
    return { on: !!c.on, rules: c.rules, log: c.log.slice(0, 60), hasToken: !!c.token, hasSecret: !!c.secret, username: c.username || '', igId: c.igId || '', tokenAt: c.tokenAt || 0, tokenErr: c.tokenErr || '', connErr: c.connErr || '',
      webhook: `${appUrl}/api/ig/webhook`, verifyToken, stats: st };
  };
  const cleanRule = (r) => ({ id: String(r.id || crypto.randomBytes(4).toString('hex')).replace(/[^\w-]/g, '').slice(0, 30) || crypto.randomBytes(4).toString('hex'),
    name: String(r.name || '').slice(0, 60), on: !!r.on, kw: String(r.kw || '').slice(0, 200), comment: !!r.comment, dm: !!r.dm, story: !!r.story, anyStory: !!r.anyStory,
    reply: String(r.reply || '').slice(0, 1000), text: String(r.text || '').slice(0, 640), btn: String(r.btn || '').slice(0, 20), url: /^https:\/\//.test(r.url || '') ? String(r.url).slice(0, 300) : '' });
  return {
    admin(router) {
      router.get('/igbot', (req, res) => res.json(view()));
      router.put('/igbot', async (req, res) => {
        const c = C(), b = req.body || {};
        if ('on' in b) c.on = !!b.on;
        if (Array.isArray(b.rules)) c.rules = b.rules.slice(0, 30).map(cleanRule);
        if (b.secret) c.secret = String(b.secret).trim();
        if (b.token) { c.token = String(b.token).trim(); c.tokenAt = Date.now(); delete c.tokenErr; try { await connect(); } catch (e) { c.connErr = e.message; } }
        save(); res.json(view());
      });
      router.post('/igbot/connect', async (req, res) => { try { await connect(); } catch (e) { C().connErr = e.message; } save(); res.json(view()); });
      // prova senza Instagram: quale regola scatterebbe e cosa manderebbe
      router.post('/igbot/test', (req, res) => {
        const { text = '', where = 'comment' } = req.body || {}, r = C().rules.find((x) => x.on && x[where] && (hasKw(text, x) || (where === 'story' && x.anyStory)));
        res.json(r ? { rule: r.name || r.id, reply: where === 'comment' ? pick(r.reply) : '', text: r.text, btn: r.btn, url: r.url ? linkOf(r, where) : '' } : { rule: null });
      });
    },
  };
};
