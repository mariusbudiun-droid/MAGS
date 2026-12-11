// Vercel Serverless Function — api/apple-pay.js
// Riceve dal Comando rapido dell'iPhone (automazione "Transazione" del Wallet):
//   { "codice": "...", "importo": "12,50 €", "negozio": "Conad" }
// e salva la spesa in MAGS come "da classificare" dal conto comune.
// Il codice segreto è controllato nel database (funzione mags_app.applepay_add):
// qui non serve nessuna chiave privata, la anon key è pubblica per design.

const SUPABASE_URL = 'https://ypssurssgkguswjfbgft.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inlwc3N1cnNzZ2tndXN3amZiZ2Z0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1Nzg0MjEsImV4cCI6MjA5NTE1NDQyMX0.bJthzXfacMmEr6ekbWSUiWvy-XU2_5GPeV5-KqQdu9o' // pubblica, la stessa di config.js;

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
  if (!codice) return res.status(401).json({ error: 'Manca il codice' });
  if (!importo) return res.status(400).json({ error: 'Importo non leggibile: ' + body.importo });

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
    if (!r.ok) return res.status(r.status === 400 ? 401 : 500).json({ error: 'Non salvata', dettaglio: txt.slice(0, 200) });
    return res.status(200).json({ ok: true, messaggio: `Salvata: ${importo.toFixed(2).replace('.', ',')} € ${negozio}` });
  } catch (err) {
    return res.status(500).json({ error: 'Errore di rete', dettaglio: String(err).slice(0, 200) });
  }
}
