// Lettura delle risposte arrivate nella Gmail del coach (IMAP, stessa "password per le app" usata per inviare).
// Solo lettura: non segna come lette, non sposta e non cancella niente.
const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');

const configured = () => !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);

// toglie la parte citata ("Il giorno ... ha scritto:", righe con ">") per tenere solo la risposta
function cleanText(t) {
  const lines = String(t || '').replace(/\r/g, '').split('\n');
  const out = [];
  for (const l of lines) {
    if (/^\s*>/.test(l)) break;
    if (/^(Il giorno|On .+ wrote:|Da: |From: |-----Original|Inviato da|Sent from)/i.test(l.trim())) break;
    out.push(l);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 3000);
}

async function fetchReplies(days = 21, sent = false) {
  if (!configured()) throw new Error('Mancano GMAIL_USER e GMAIL_APP_PASSWORD su Render');
  const me = process.env.GMAIL_USER.toLowerCase();
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, logger: false,
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, '') } });
  await client.connect();
  const list = [];
  const box = sent ? ((await client.list()).find((b) => b.specialUse === '\\Sent')?.path || '[Gmail]/Sent Mail') : 'INBOX';
  const lock = await client.getMailboxLock(box, { readOnly: true });
  try {
    const since = new Date(Date.now() - days * 864e5);
    const uids = await client.search({ since }, { uid: true });
    for await (const m of client.fetch(uids.slice(-150), { source: true, envelope: true }, { uid: true })) {
      const from = (m.envelope.from?.[0]?.address || '').toLowerCase();
      if (sent) { const p = await simpleParser(m.source); list.push({ uid: m.uid, to: (m.envelope.to || []).map((x) => x.address).join(', '), subject: p.subject || '', date: (p.date || new Date()).toISOString(), text: cleanText(p.text || '') }); continue; }
      if (!from || from === me || /no-?reply|mailer-daemon|postmaster|notifications?@|google\.com$/i.test(from)) continue;
      const p = await simpleParser(m.source);
      list.push({ uid: m.uid, from, fromName: m.envelope.from?.[0]?.name || '', subject: p.subject || '', date: (p.date || m.envelope.date || new Date()).toISOString(),
        text: cleanText(p.text || String(p.html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ')), attachments: (p.attachments || []).map((a) => a.filename || a.contentType), messageId: p.messageId || '', references: [].concat(p.references || []).join(' ') });
    }
  } finally { lock.release(); await client.logout().catch(() => {}); }
  return list.sort((a, b) => b.date.localeCompare(a.date));
}
// email tornate indietro (mailer-daemon/postmaster): tiene solo gli errori definitivi (Action: failed, Status 5.x.x),
// non quelli temporanei come "casella piena, riprovo"
async function fetchBounces(days = 60) {
  if (!configured()) throw new Error('Mancano GMAIL_USER e GMAIL_APP_PASSWORD su Render');
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, logger: false,
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, '') } });
  await client.connect();
  const out = [];
  const lock = await client.getMailboxLock('INBOX', { readOnly: true });
  try {
    const since = new Date(Date.now() - days * 864e5);
    const uids = await client.search({ since, or: [{ from: 'mailer-daemon' }, { from: 'postmaster' }] }, { uid: true });
    for await (const m of client.fetch(uids.slice(-300), { source: true, envelope: true }, { uid: true })) {
      const src = m.source.toString('utf8');
      if (!/Action:\s*failed/i.test(src)) continue;
      const status = (src.match(/^Status:\s*(\d\.\d{1,3}\.\d{1,3})/im) || [])[1] || '';
      if (!status.startsWith('5')) continue;
      const rcpts = [...src.matchAll(/^(?:Final|Original)-Recipient:\s*rfc822;\s*<?([^\s>]+@[^\s>]+)>?/gim)].map((x) => x[1].toLowerCase());
      const hdr = (src.match(/^X-Failed-Recipients:\s*(.+)$/im) || [])[1];
      if (hdr) rcpts.push(...hdr.split(',').map((x) => x.trim().toLowerCase()));
      const reason = (src.match(/^Diagnostic-Code:\s*(?:smtp;)?\s*(.+)$/im) || [])[1] || '';
      for (const email of new Set(rcpts)) out.push({ email, status, reason: reason.slice(0, 160), date: (m.envelope.date || new Date()).toISOString() });
    }
  } finally { lock.release(); await client.logout().catch(() => {}); }
  return out;
}
module.exports = { fetchReplies, fetchBounces, configured };
