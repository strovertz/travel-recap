// Reminder e-mail templates (plain text + minimal inline-styled HTML).
// All user-provided strings are escaped in the HTML part.

const GREEN = '#00a862';

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Strips CR/LF so user strings cannot inject lines/headers in the subject or plain text. */
const oneLine = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim();

const STR = {
  pt: {
    subject: (n) => (n === 1 ? 'Lembrete de viagem' : `Lembretes de viagem (${n})`),
    hello: (name) => (name ? `Olá, ${name}!` : 'Olá!'),
    intro: 'Estes são seus lembretes de hoje:',
    inDays: (d) => (d === 1 ? 'amanhã' : `em ${d} dias`),
    leg: 'Trecho',
    stay: 'Estadia',
    doc: 'Documento',
    checkIn: 'check-in',
    expires: 'vence em',
    open: 'Abrir viagem',
    personalDocs: 'Documentos pessoais',
    openDocs: 'Abrir documentos',
    footer: 'Você recebe este e-mail porque ativou lembretes. Desative em Configurações.',
    modes: { flight: 'Voo', train: 'Trem', bus: 'Ônibus', car: 'Carro', boat: 'Barco' },
  },
  en: {
    subject: (n) => (n === 1 ? 'Travel reminder' : `Travel reminders (${n})`),
    hello: (name) => (name ? `Hi, ${name}!` : 'Hi!'),
    intro: 'Here are your reminders for today:',
    inDays: (d) => (d === 1 ? 'tomorrow' : `in ${d} days`),
    leg: 'Leg',
    stay: 'Stay',
    doc: 'Document',
    checkIn: 'check-in',
    expires: 'expires on',
    open: 'Open trip',
    personalDocs: 'Personal documents',
    openDocs: 'Open documents',
    footer: 'You get this e-mail because reminders are on. Turn them off in Settings.',
    modes: { flight: 'Flight', train: 'Train', bus: 'Bus', car: 'Car', boat: 'Boat' },
  },
};

export const strings = (lang) => STR[lang === 'en' ? 'en' : 'pt'];

/** 'YYYY-MM-DDTHH:mm' -> 'YYYY-MM-DD HH:mm' */
const fmtDT = (s) => String(s ?? '').replace('T', ' ');

/** Returns { title, detail } as plain strings (unescaped) for one reminder item. */
function describe(item, L) {
  if (item.kind === 'leg') {
    const l = item.data;
    const mode = L.modes[l.mode] || oneLine(l.mode) || L.leg;
    const carrier = [l.carrier, l.number].map(oneLine).filter(Boolean).join(' ');
    return {
      title: `${mode}: ${oneLine(l.from)} → ${oneLine(l.to)}`,
      detail: [fmtDT(oneLine(l.departAt)), carrier, `(${L.inDays(item.days)})`].filter(Boolean).join(' · '),
    };
  }
  if (item.kind === 'stay') {
    const s = item.data;
    return {
      title: `${L.stay}: ${oneLine(s.name)}`,
      detail: `${L.checkIn} ${oneLine(s.checkIn)} (${L.inDays(item.days)})`,
    };
  }
  const d = item.data;
  return { title: `${L.doc}: ${oneLine(d.title)}`, detail: `${L.expires} ${oneLine(d.expiresAt)}` };
}

/**
 * groups: [{ tripId|null, tripName|null, items: [{ kind: 'leg'|'stay'|'doc', days?, data }] }]
 * tripId null = personal documents group.
 * Returns { subject, text, html }.
 */
export function renderReminderEmail({ lang, name, groups, appUrl }) {
  const L = strings(lang);
  const base = String(appUrl || '').replace(/\/+$/, '');
  const count = groups.reduce((n, g) => n + g.items.length, 0);
  const subject = L.subject(count);

  const linkFor = (g) => (g.tripId ? `${base}/#/trips/${encodeURIComponent(g.tripId)}` : `${base}/#/documents`);
  const headFor = (g) => (g.tripId ? oneLine(g.tripName) || g.tripId : L.personalDocs);

  // Plain text
  const lines = [L.hello(oneLine(name)), '', L.intro, ''];
  for (const g of groups) {
    lines.push(`## ${headFor(g)}`);
    for (const it of g.items) {
      const { title, detail } = describe(it, L);
      lines.push(`- ${title}`, `  ${detail}`);
    }
    lines.push(`${g.tripId ? L.open : L.openDocs}: ${linkFor(g)}`, '');
  }
  lines.push('--', L.footer);
  const text = lines.join('\n');

  // HTML
  const e = escapeHtml;
  const sections = groups.map((g) => {
    const rows = g.items.map((it) => {
      const { title, detail } = describe(it, L);
      return `<li style="margin:0 0 8px"><strong>${e(title)}</strong><br><span style="color:#555">${e(detail)}</span></li>`;
    }).join('');
    return `<h2 style="font-size:16px;margin:20px 0 8px;color:#111">${e(headFor(g))}</h2>`
      + `<ul style="padding-left:18px;margin:0 0 10px">${rows}</ul>`
      + `<p style="margin:0 0 16px"><a href="${e(linkFor(g))}" style="display:inline-block;background:${GREEN};color:#fff;text-decoration:none;padding:8px 14px;border-radius:6px;font-weight:600">${e(g.tripId ? L.open : L.openDocs)}</a></p>`;
  }).join('');
  const html = `<!DOCTYPE html><html lang="${lang === 'en' ? 'en' : 'pt-BR'}"><head><meta charset="utf-8"><title>${e(subject)}</title></head>`
    + `<body style="margin:0;padding:0;background:#f4f6f5;font-family:Inter,Arial,sans-serif;color:#111">`
    + `<div style="max-width:560px;margin:0 auto;padding:24px;background:#fff">`
    + `<div style="border-top:4px solid ${GREEN};padding-top:12px;font-weight:700;color:${GREEN};font-size:18px">travel</div>`
    + `<p style="margin:16px 0 4px">${e(L.hello(oneLine(name)))}</p><p style="margin:0 0 8px">${e(L.intro)}</p>`
    + sections
    + `<p style="margin:24px 0 0;font-size:12px;color:#777">${e(L.footer)}</p>`
    + `</div></body></html>`;

  return { subject, text, html };
}
