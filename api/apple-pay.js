// Vercel Serverless Function — api/apple-pay.js
// Riceve dal Comando rapido dell'iPhone (automazione "Transazione" del Wallet):
//   { "codice": "...", "importo": "12,50 €", "negozio": "Conad" }
// e salva la spesa in MAGS come "da classificare" dal conto comune.
// Il codice segreto è controllato nel database (funzione mags_app.applepay_add):
// qui non serve nessuna chiave privata, la anon key è pubblica per design.
// Dopo il salvataggio manda anche la notifica push di MAGS ai telefoni iscritti
// (funzione mags_app.push_applepay, stesso codice).
import webpush from 'web-push';

const SUPABASE_URL = 'https://ypssurssgkguswjfbgft.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inlwc3N1cnNzZ2tndXN3amZiZ2Z0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1Nzg0MjEsImV4cCI6MjA5NTE1NDQyMX0.bJthzXfacMmEr6ekbWSUiWvy-XU2_5GPeV5-KqQdu9o' // pubblica, la stessa di config.js;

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

// Notifica push di MAGS: un errore qui non blocca mai la risposta al Comando rapido
async function mandaPush(codice, msg) {
  try {
    const daClassificare = /da classificare/i.test(msg);
    const title = daClassificare ? 'MAGS · Spesa da classificare' : 'MAGS · Spesa registrata';
    const body = msg.replace(/\s*—\s*da classificare in MAGS\s*$/i, '').trim();
    const dati = await rpc('push_applepay', { p_secret: codice, p_title: title, p_body: body });
    if (!dati || !dati.items || !dati.items.length || !dati.vapid_private) return;
    webpush.setVapidDetails('https://mags-green.vercel.app', VAPID_PUBLIC_KEY, dati.vapid_private);
    await Promise.all(dati.items.map(it =>
      webpush.sendNotification(
        { endpoint: it.endpoint, keys: { p256dh: it.p256dh, auth: it.auth } },
        JSON.stringify({ title: it.title, body: it.body, url: './#spesa' }),
        { TTL: 60 * 60 * 12 }
      ).catch(() => {})
    ));
  } catch (e) { /* la spesa è già salvata: nessun problema */ }
}

// "€12,50" · "12,50 €" · "1.234,56" · "12.5" → 12.5
function parseImporto(v) {
  if (typeof v === 'number') return v;
  let s = String(v || '').replace(/[^\d.,-]/g, '');
  if (s.includes(',') && s.includes('.')) {
    // il separatore che viene per ultimo è quello dei decimali
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  const n = parseFloat(s);
  return isNaN(n) ? null : Math.abs(n);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Usa POST' });

  let body = req.body || {};
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const codice = String(body.codice || '').trim();
  const importo = parseImporto(body.importo);
  const negozio = String(body.negozio || '').trim().slice(0, 120);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  if (!codice) return res.status(200).send('⚠️ Spesa NON salvata in MAGS: manca il codice');
  if (!importo) return res.status(200).send('⚠️ Spesa NON salvata in MAGS: importo non leggibile (' + String(body.importo).slice(0, 30) + ')');

  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/applepay_add`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Profile': 'mags_app',
      },
      body: JSON.stringify({ p_secret: codice, p_amount: importo, p_merchant: negozio }),
    });
    const txt = await r.text();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    if (!r.ok) {
      let motivo = txt;
      try { motivo = JSON.parse(txt).message || txt; } catch (e) {}
      return res.status(200).send('⚠️ Spesa NON salvata in MAGS: ' + String(motivo).slice(0, 120));
    }
    // la funzione restituisce il testo pronto per la notifica
    let msg = txt;
    try { msg = JSON.parse(txt); } catch (e) {}
    if (typeof msg !== 'string' || !msg) msg = `🧾 ${importo.toFixed(2).replace('.', ',')} € ${negozio} — salvata in MAGS`;
    await mandaPush(codice, msg);
    return res.status(200).send(msg);
  } catch (err) {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.status(200).send('⚠️ Spesa NON salvata in MAGS: errore di rete');
  }
}
