// Vercel Serverless Function — api/voce-spesa.js
// Spesa a voce: aggiunge cose alla lista Spesa (o Farmacia) di MAGS.
//
// 1) Skill Alexa privata, nome di chiamata "applicazione famiglia" (endpoint HTTPS: https://mags-green.vercel.app/api/voce-spesa?k=CODICE)
//    "Alexa, chiedi ad applicazione famiglia di aggiungere latte e pane"
// 2) Comando rapido di Siri: POST { "codice": "...", "testo": "latte e pane", "fonte": "siri" }
//
// Il codice segreto è controllato nel database (funzione mags_app.voce_spesa_add, segreto 'voce'
// in mags_app.app_secrets): qui non c'è nessuna chiave privata, la anon key è pubblica per design.

const SUPABASE_URL = 'https://ypssurssgkguswjfbgft.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inlwc3N1cnNzZ2tndXN3amZiZ2Z0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1Nzg0MjEsImV4cCI6MjA5NTE1NDQyMX0.bJthzXfacMmEr6ekbWSUiWvy-XU2_5GPeV5-KqQdu9o'; // pubblica, la stessa di config.js

async function aggiungi(codice, testo, fonte) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/voce_spesa_add`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': SUPABASE_ANON_KEY,
      'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Profile': 'mags_app',
    },
    body: JSON.stringify({ p_secret: codice, p_testo: testo, p_fonte: fonte }),
  });
  const txt = await r.text();
  if (!r.ok) {
    if (/codice non valido/i.test(txt)) return 'Il codice di MAGS non è giusto: non ho aggiunto niente.';
    return 'MAGS non risponde, riprova tra poco.';
  }
  try { return JSON.parse(txt) || 'Fatto.'; } catch (e) { return 'Fatto.'; }
}

function alexa(testo, fine = true, reprompt) {
  const out = { version: '1.0', response: { outputSpeech: { type: 'PlainText', text: testo }, shouldEndSession: fine } };
  if (reprompt) out.response.reprompt = { outputSpeech: { type: 'PlainText', text: reprompt } };
  return out;
}

// Chiede cosa aggiungere tenendo aperta la skill: la risposta (anche solo "pane")
// arriva come AggiungiIntent con lo slot "cosa" (serve il dialog model nel modello della skill)
function chiediCosa(domanda) {
  const out = alexa(domanda, false, 'Dimmi cosa aggiungo, per esempio latte e pane.');
  out.response.directives = [{
    type: 'Dialog.ElicitSlot',
    slotToElicit: 'cosa',
    updatedIntent: { name: 'AggiungiIntent', confirmationStatus: 'NONE', slots: { cosa: { name: 'cosa', confirmationStatus: 'NONE' } } },
  }];
  return out;
}

async function rispostaAlexa(body, codice) {
  const req = body.request || {};
  if (req.type === 'SessionEndedRequest') return { version: '1.0', response: {} };
  // "Alexa, apri applicazione famiglia": chiede subito lo slot, così la risposta da sola ("pane") viene capita
  if (req.type === 'LaunchRequest') return chiediCosa('Cosa aggiungo alla spesa?');
  if (req.type !== 'IntentRequest') return alexa('Non ho capito.');
  const intent = req.intent || {};
  switch (intent.name) {
    case 'AggiungiIntent': {
      const cosa = intent.slots && intent.slots.cosa && intent.slots.cosa.value;
      if (!cosa) return chiediCosa('Cosa aggiungo alla spesa?');
      return alexa(await aggiungi(codice, cosa, 'alexa'));
    }
    case 'AMAZON.HelpIntent':
      return chiediCosa('Dimmi cosa aggiungere alla spesa di MAGS, per esempio: latte, pane e uova. Per la farmacia di\': tachipirina alla farmacia.');
    case 'AMAZON.CancelIntent':
    case 'AMAZON.StopIntent':
    case 'AMAZON.NavigateHomeIntent':
      return alexa('Ok.');
    default:
      return chiediCosa('Non ho capito. Cosa aggiungo alla spesa?');
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Usa POST' });

  let body = req.body || {};
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }

  // Richiesta della skill Alexa: il codice sta nell'indirizzo (?k=...)
  if (body.request && body.version) {
    const codice = String((req.query && req.query.k) || '').trim();
    if (!codice) return res.status(200).json(alexa('Manca il codice di MAGS nella skill.'));
    return res.status(200).json(await rispostaAlexa(body, codice));
  }

  // Comando rapido di Siri (o altro): risposta in testo semplice, da leggere ad alta voce
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  const codice = String(body.codice || (req.query && req.query.k) || '').trim();
  const testo = String(body.testo || '').trim().slice(0, 300);
  if (!codice) return res.status(200).send('Manca il codice di MAGS.');
  if (!testo) return res.status(200).send('Non ho sentito cosa aggiungere.');
  return res.status(200).send(await aggiungi(codice, testo, body.fonte || 'siri'));
}
