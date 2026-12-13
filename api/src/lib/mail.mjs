// E-mail via SES SendEmail. DB_MODE=memory: messages go to the exported `outbox` array.
// Never log recipients or bodies.
export const outbox = [];

let sesPromise;
async function ses() {
  if (!sesPromise) sesPromise = import('@aws-sdk/client-ses').then((mod) => ({ mod, client: new mod.SESClient({}) }));
  return sesPromise;
}

/** sendMail({ to, subject, text, html }) */
export async function sendMail({ to, subject, text, html }) {
  if (process.env.DB_MODE === 'memory') { outbox.push({ to, subject, text, html, at: new Date().toISOString() }); return; }
  const { mod, client } = await ses();
  await client.send(new mod.SendEmailCommand({
    Source: process.env.SES_FROM,
    Destination: { ToAddresses: [to] },
    Message: {
      Subject: { Data: subject, Charset: 'UTF-8' },
      Body: { Text: { Data: text, Charset: 'UTF-8' }, ...(html ? { Html: { Data: html, Charset: 'UTF-8' } } : {}) },
    },
  }));
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
