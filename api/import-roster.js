// Vercel Serverless Function — api/import-roster.js
// Riceve un'immagine base64, chiama Gemini 2.5 Flash Vision, restituisce il roster strutturato in JSON.
//
// Riuso dalla stessa logica collaudata di CrewPSR.
// Variabile d'ambiente richiesta: GEMINI_API_KEY (su Vercel — Settings → Environment Variables).
// Ottienine una su https://aistudio.google.com/apikey (senza carta di credito).

export default async function handler(req, res) {
  // CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY non configurata sul server' });

  const { imageBase64, mediaType } = req.body;
  if (!imageBase64) return res.status(400).json({ error: 'Nessuna immagine fornita' });

  const prompt = `You are extracting roster data from a Ryanair Connect screenshot.

This is a CABIN CREW roster from Ryanair Connect. Cabin crew at PSR follow a 16-day cycle: 5 Early + 3 Off + 5 Late + 3 Off.

Analyze this roster screenshot and extract ALL visible duty days.

IMPORTANT: Times in Ryanair Connect are in UTC (Zulu time). Return them EXACTLY as shown — do NOT convert. The app will handle timezone conversion.

For each day return:
- date: "YYYY-MM-DD"
- type: one of "flight", "hsby", "ad", "off", "al", "parental", "bhol", "vto", "sick", "ul", "pl"
- assignment: one of "A1E", "A1L", "A2E", "A2L", "HSBY", "AD", "OFF", "AL", "PR/L", "B/HOL", "VTO", "SICK", "UL", "PL", "CUSTOM"
  (A1E = Aereo 1 Early, A1L = Aereo 1 Late, A2E = Aereo 2 Early, A2L = Aereo 2 Late)
  If you cannot determine A1/A2 or Early/Late, use "CUSTOM"
- flights: array of flight objects (only if type is "flight"):
  { from: "PSR", to: "STN", dep: "06:25", arr: "08:05", flightNum: "FR1234" }
- hsbyStart: "HH:MM" in UTC (only if HSBY or AD, if visible)
- hsbyEnd: "HH:MM" in UTC (only if HSBY or AD, if visible)
- duties: array of the duty codes printed in THIS date's own block, in order, exactly as written
  (e.g. ["CHECK-OUT","HSBY"] or ["CHECK-IN","FR6415","FR6416","CHECK-OUT"] or ["CHECK-IN","DH FR985","CHECK-OUT","NTSP"])
- checkIn: "HH:MM" UTC of the CHECK-IN row of this date's duty (only if visible)
- checkOut: "HH:MM" UTC of the CHECK-OUT row that closes this date's duty (only if visible; it may be printed under the NEXT date, see below)
- deadhead: true if the flights of this day are DH (positioning as passenger), otherwise omit

Rules:
- Departure airport is almost always PSR (Pescara)
- Return ALL times exactly as shown in UTC — do not adjust for timezone
- Time format MUST be "HH:MM" exactly — no "Z", no "UTC", no seconds, no AM/PM. Examples: "06:25", "14:50", "23:10". WRONG: "06:25 Z", "06:25 UTC", "6:25am".
- If a day shows flight numbers and routes, it's a flight day
- HSBY = Home Standby, AD = Airport Duty
- OFF = day off (including rest days)
- PR/L (e.g. "PR/L(IT)") = parental leave → type "parental", assignment "PR/L". It is NOT annual leave.
- B/HOL = bank holiday → type "bhol", assignment "B/HOL". It is NOT annual leave.
- AL = Annual Leave / ferie. Recognise it also when shown as "ANNUAL LEAVE", "A/L", "A/L(Z)", "AL", "LEAVE", "FERIE". Mark these days as type "al" — INCLUDING days far in the future. Always capture every annual-leave day visible, even months ahead.
- Only include days clearly visible in the screenshot
- STRICT ROW BOUNDARIES: every value of a date must come ONLY from the rows of that date's own block
  (from its date cell down to the next date cell). Never borrow flights, airports or times from the day before or after.
- OVERNIGHT DUTIES: when a date block STARTS with "CHECK-OUT" (with no CHECK-IN before it), that CHECK-OUT closes the
  duty of the PREVIOUS date (a flight that landed after midnight). Use it as the previous date's checkOut and ignore it
  for the current date. The current date's duty is what follows (e.g. "CHECK-OUT 00:15Z" then "HSBY PSR 12:30Z 21:30Z"
  → the previous day gets checkOut "00:15", the current day is type "hsby" with hsbyStart "12:30", hsbyEnd "21:30", no flights).
- A day is type "flight" ONLY if its own block contains flight numbers (FRxxxx or DH FRxxxx). A block with HSBY is "hsby",
  with AD is "ad", even if a nearby day has flights.
- DH = deadhead: the crew travels as passenger. Still list it in flights with its own times, and set deadhead true.
- NTSP / night stop rows are not flights: do not create flights from them.

Respond ONLY with a valid JSON array, no markdown, no explanation:
[
  {
    "date": "2026-04-21",
    "type": "flight",
    "assignment": "A1E",
    "flights": [
      {"from": "PSR", "to": "STN", "dep": "04:25", "arr": "06:05", "flightNum": "FR1234"},
      {"from": "STN", "to": "PSR", "dep": "06:45", "arr": "08:30", "flightNum": "FR1235"}
    ]
  }
]`;

  // Gemini 2.5 Flash — free tier più generoso di Pro su account nuovi.
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          role: 'user',
          parts: [
            { inlineData: { mimeType: mediaType || 'image/jpeg', data: imageBase64 } },
            { text: prompt },
          ],
        }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 32768,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error('Gemini API error:', response.status, errText);
      if (response.status === 429) {
        return res.status(429).json({ error: 'Limite giornaliero raggiunto. Riprova domani.', detail: errText });
      }
      if (response.status === 403 || response.status === 401) {
        return res.status(500).json({ error: 'API key non valida o quota esaurita.', detail: errText });
      }
      return res.status(500).json({ error: `Gemini API error ${response.status}`, detail: errText });
    }

    const data = await response.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    if (!text) {
      return res.status(500).json({ error: 'Gemini ha restituito una risposta vuota', detail: data });
    }

    const clean = text.replace(/```json|```/g, '').trim();
    const finishReason = data.candidates?.[0]?.finishReason;

    let days;
    try {
      days = JSON.parse(clean);
    } catch (parseErr) {
      const truncated = finishReason === 'MAX_TOKENS';
      return res.status(500).json({
        error: truncated
          ? 'Risposta troppo lunga. Prova uno screenshot con meno giorni alla volta.'
          : 'L\'AI ha restituito un JSON non valido. Riprova con uno screenshot più nitido.',
        finishReason,
        detail: clean.slice(0, 200),
      });
    }

    if (!Array.isArray(days)) {
      return res.status(500).json({ error: 'Formato non valido. Riprova con uno screenshot più chiaro.' });
    }

    function sanitiseTime(t) {
      if (!t || typeof t !== 'string') return t;
      const m = t.match(/(\d{1,2}):(\d{2})/);
      if (!m) return t;
      return `${m[1].padStart(2, '0')}:${m[2]}`;
    }
    // Controllo di sicurezza: l'AI a volte "prende in prestito" i voli del giorno accanto.
    // Teniamo solo i voli il cui numero compare davvero nelle righe di quel giorno, e se il
    // giorno contiene HSBY/AD senza voli propri lo trattiamo come standby.
    const norm = (x) => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    for (const day of days) {
      const duties = Array.isArray(day.duties) ? day.duties.map(norm) : null;
      if (!duties || !duties.length) continue;
      const voliVeri = duties.filter(x => /^(DH)?FR\d+$/.test(x)).map(x => x.replace(/^DH/, ''));
      if (Array.isArray(day.flights)) {
        day.flights = day.flights.filter(f => {
          const n = norm(f.flightNum).replace(/^DH/, '');
          return n && voliVeri.includes(n);
        });
      }
      if (day.type === 'flight' && (!day.flights || !day.flights.length)) {
        if (duties.includes('HSBY')) { day.type = 'hsby'; day.assignment = 'HSBY'; }
        else if (duties.includes('AD')) { day.type = 'ad'; day.assignment = 'AD'; }
      }
      if (day.type === 'hsby' || day.type === 'ad') delete day.flights;
      if (duties.some(x => x.startsWith('DHFR'))) day.deadhead = true;
    }

    for (const day of days) {
      if (day.checkIn)   day.checkIn   = sanitiseTime(day.checkIn);
      if (day.checkOut)  day.checkOut  = sanitiseTime(day.checkOut);
      if (day.hsbyStart) day.hsbyStart = sanitiseTime(day.hsbyStart);
      if (day.hsbyEnd)   day.hsbyEnd   = sanitiseTime(day.hsbyEnd);
      if (Array.isArray(day.flights)) {
        for (const f of day.flights) {
          if (f.dep) f.dep = sanitiseTime(f.dep);
          if (f.arr) f.arr = sanitiseTime(f.arr);
        }
      }
    }

    return res.status(200).json({ success: true, days });

  } catch (err) {
    console.error('Unexpected error:', err);
    return res.status(500).json({ error: err.message });
  }
}
