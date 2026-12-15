// Vercel Serverless Function — api/push-scadenze.js
// Ogni mattina Supabase (pg_cron) chiama questo indirizzo con il codice segreto.
// Con { tipo: 'eventi' } (ogni 5 minuti, solo se serve) manda gli avvisi del calendario (push_eventi).
// La funzione mags_app.push_oggi controlla il codice e restituisce i telefoni iscritti
// con il testo da mandare (scadenze di oggi, domani, tra 3 giorni).
// Qui si mandano le notifiche; gli iscritti scaduti vengono tolti.
// Nessuna variabile d'ambiente: i segreti stanno solo nel database.
import webpush from 'web-push';

const SUPABASE_URL = 'https://ypssurssgkguswjfbgft.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inlwc3N1cnNzZ2tndXN3amZiZ2Z0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1Nzg0MjEsImV4cCI6MjA5NTE1NDQyMX0.bJthzXfacMmEr6ekbWSUiWvy-XU2_5GPeV5-KqQdu9o'; // pubblica, la stessa di config.js
const VAPID_PUBLIC_KEY = 'BBTjnRMmGdig-5cKJnOeDwxRoi6nGBf1oyA29dlTnEmdZMNlRz3hwXTWFiy41zMQ7TmXWJ8TWFBA8FwtfN0prK0'; // la stessa di config.js

async function rpc(nome, args) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${nome}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': SUPABASE_ANON_KEY,
      'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Profile': 'mags_app',
    },
    body: JSON.stringify(args),
  });
  const txt = await r.text();
  if (!r.ok) throw new Error(txt.slice(0, 200));
  return txt ? JSON.parse(txt) : null;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Usa POST' });
  let body = req.body || {};
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const codice = String(body.codice || '').trim();
  if (!codice) return res.status(401).json({ error: 'Manca il codice' });

  try {
    const dati = body.tipo === 'eventi'
      ? await rpc('push_eventi', { p_secret: codice })
      : await rpc('push_oggi', { p_secret: codice, p_prova: body.prova === true });
    if (!dati || !dati.items || !dati.items.length) return res.status(200).json({ ok: true, inviate: 0 });
    webpush.setVapidDetails('https://mags-green.vercel.app', VAPID_PUBLIC_KEY, dati.vapid_private);
    let inviate = 0; const errori = [];
    for (const it of dati.items) {
      try {
        await webpush.sendNotification(
          { endpoint: it.endpoint, keys: { p256dh: it.p256dh, auth: it.auth } },
          JSON.stringify({ title: it.title, body: it.body, url: it.url || './' }),
          { TTL: 60 * 60 * 12 }
        );
        inviate++;
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) {
          await rpc('push_rimuovi', { p_secret: codice, p_endpoint: it.endpoint }).catch(() => {});
        } else errori.push(String(err.statusCode || err.message).slice(0, 80));
      }
    }
    return res.status(200).json({ ok: true, inviate, errori });
  } catch (err) {
    return res.status(500).json({ error: String(err.message || err).slice(0, 200) });
  }
}
