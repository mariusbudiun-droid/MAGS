// Vercel Serverless Function — api/import-roster.js
// Riceve una o più immagini base64 (screenshot consecutivi o fotogrammi di una registrazione
// schermo della lista Roster), chiama Gemini 2.5 Flash Vision, restituisce il roster in JSON.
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

  // images: [{ base64, mediaType }] in ordine, oppure una sola immagine (imageBase64)
  const { imageBase64, mediaType, images: imagesIn, today, part } = req.body || {};
  const images = Array.isArray(imagesIn) && imagesIn.length
    ? imagesIn.filter(im => im && im.base64).slice(0, 6)
    : (imageBase64 ? [{ base64: imageBase64, mediaType }] : []);
  if (!images.length) return res.status(400).json({ error: 'Nessuna immagine fornita' });
  const multi = images.length > 1;
  const oggi = /^\d{4}-\d{2}-\d{2}$/.test(today || '') ? today : '';
  const pezzo = /^\d+ of \d+$/.test(part || '') ? part : '';

  const prompt = `You are extracting roster data from Ryanair Connect screenshot${multi ? 's' : ''}.

This is a CABIN CREW roster from Ryanair Connect. Cabin crew at PSR follow a 16-day cycle: 5 Early + 3 Off + 5 Late + 3 Off.

Analyze ${multi ? `these ${images.length} screenshots` : 'this roster screenshot'} and extract ALL visible duty days.
${multi ? `
The ${images.length} images are CONSECUTIVE screenshots of the same scrolling list, in order (image 1 is the top). Consecutive
images usually overlap a little. A duty can start at the bottom of one image and continue at the top of the next: join them
into one day. Return each date only once. If the FIRST image starts in the middle of a duty whose date is not visible above
it, skip those rows.
` : ''}${pezzo ? `
This is part ${pezzo} of a longer roster that was cut in pieces. Extract every complete day you can see; skip a day only if
its date is cut off.
` : ''}${oggi ? `
Today is ${oggi}.
` : ''}
THE SCREENSHOT CAN BE ONE OF TWO FORMATS:

FORMAT 1 — Ryanair Connect APP, "Roster" list (dark cards, one card per duty):
- Card header: "DUTY", "DAY OFF", "LEAVE" (or the duty code), and "FLIGHT TIME: 6h 40m". Ignore FLIGHT TIME,
  "VTO Offer Available", "SEE ACTIONS" and red dots.
- Below it the date: "22 DEC 26, TUE" = 22 December 2026, Tuesday. The two digits after the month are the YEAR.
- Every time is printed twice: a big time with "Z" (UTC) and under it a smaller time with "LT" (local time).
  ALWAYS use the "Z" time, NEVER the "LT" time.
- "14:00 Z PSR / 15:00 LT  CHECKIN" = check-in → checkIn "14:00". "CHECKOUT  PSR 23:10 Z" = check-out → checkOut "23:10".
  They are not flights.
- "14:45 Z PSR  [FR928]  TRN 16:05 Z" = flight FR928, from PSR dep 14:45, to TRN arr 16:05.
- The flight box can show the aircraft registration under the number ("FR4360 / 9HQAU"): flightNum is only "FR4360".
- "Dead Head / FR985" box with airports and Z times = deadhead flight: return it in flights with flightNum "FR985",
  write it in duties as "DH FR985" and set deadhead true.
- A card can contain a SECOND date line when the duty ends after midnight ("8 JAN 27, FRI" with check-in and flights, then
  "9 JAN 27, SAT" with only CHECKOUT). That CHECKOUT is the checkOut of the FIRST date. Do NOT return a day for the second
  date from that card: a day is returned only from a card where that date is the first date line.
- A card without flights shows a box with the code between two Z times:
  * "[OFF]" → type "off", no times.
  * "[Home Standby / HSBY]" → type "hsby" with hsbyStart and hsbyEnd. Airport duty (AD) the same way, type "ad".
  * LEAVE: "A/L" or "A/L A" → type "al"; "PR/L(IT)" → type "parental"; "UL" or "U/L" → type "ul"; "B/HOL" → type "bhol".
    Ignore the 00:00 Z / 23:59 Z times.
- The month grid ("Calendar" screen, with codes under the day numbers and no times) is NOT a roster list: ignore it
  completely. If there is nothing else, return [].

FORMAT 2 — connect.ryanair.com web roster table:
- It can have TWO tables: "PUBLISHED ROSTER" and below it "THE REST OF THIS ROSTER IS PLANNED". Extract the rows of BOTH.
- Each row starts with a date like "1 Jan 27, Fri" = 1 January 2027. The two digits after the month are the YEAR, never the
  day. The roster often crosses New Year: always take the year from the row itself.

TRAINING (both formats): a "Training / <code>" box, or a training code with two Z times and no flight number, is ground
training. Codes vary (3R/T = fire training, CRMS, and others): copy the code exactly as printed. Return
"training": { "code", "place": airport shown on the left (e.g. "STN"), "start": first Z time, "end": second Z time } and
write "TRAINING <code>" in duties. If the same day also has flights (e.g. deadhead home), type stays "flight" with those
flights AND the training. If it has no flights, type is "training".

IMPORTANT: Times in Ryanair Connect are in UTC (Zulu time). Return them EXACTLY as shown — do NOT convert. The app will handle timezone conversion.

For each day return:
- date: "YYYY-MM-DD"
- dow: weekday as printed, "Mon".."Sun"
- type: one of "flight", "hsby", "ad", "training", "off", "al", "parental", "bhol", "vto", "sick", "ul", "pl", "other"
  ("other" only for a code that is not in this list, with assignment set to the code exactly as printed)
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
- training: { code, place, start, end } with UTC "HH:MM" times (only if this date has a training session)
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
    "dow": "Tue",
    "type": "flight",
    "assignment": "A1E",
    "duties": ["CHECK-IN", "FR1234", "FR1235", "CHECK-OUT"],
    "checkIn": "03:40",
    "checkOut": "09:00",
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
            ...images.map(im => ({ inlineData: { mimeType: im.mediaType || 'image/jpeg', data: im.base64 } })),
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
        // il piano gratuito ha un limite al minuto (si può riprovare) e uno al giorno
        const alGiorno = /PerDay/i.test(errText);
        return res.status(429).json({
          error: alGiorno ? 'Limite giornaliero raggiunto. Riprova domani.' : 'Troppe richieste in poco tempo. Riprova tra un minuto.',
          riprova: !alGiorno,
          detail: errText,
        });
      }
      if (response.status === 403 || response.status === 401) {
        return res.status(500).json({ error: 'API key non valida o quota esaurita.', detail: errText });
      }
      const occupato = response.status >= 500;
      return res.status(500).json({
        error: occupato ? 'Il servizio di lettura è sovraccarico. Riprova tra qualche minuto.' : `Gemini API error ${response.status}`,
        riprova: occupato,
        detail: errText,
      });
    }

    const data = await response.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    if (!text) {
      return res.status(500).json({ error: 'Gemini ha restituito una risposta vuota', riprova: true, detail: data });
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
        riprova: !truncated,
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
    // numero di volo dentro una riga ("DH FR985", "Dead Head / FR985", "FR4360 / 9HQAU")
    const numeroVolo = (x) => (String(x || '').toUpperCase().match(/\bFR\s?(\d{1,4})\b/) || [])[1];
    const isDH = (x) => /\b(DH|DEAD\s?HEAD)\b/i.test(String(x || ''));
    days = days.filter(day => day && typeof day === 'object');
    for (const day of days) {
      if (day.training && (typeof day.training !== 'object' || !(day.training.code || day.training.start))) delete day.training;
      const righe = Array.isArray(day.duties) ? day.duties : [];
      const duties = righe.map(norm);
      if (duties.length) {
        const voliVeri = righe.map(numeroVolo).filter(Boolean);
        if (Array.isArray(day.flights)) {
          day.flights = day.flights.filter(f => f && voliVeri.includes(numeroVolo(f.flightNum)));
        }
        // stesso controllo per il training: deve comparire nelle righe di quel giorno
        if (day.training) {
          const codice = norm(day.training.code);
          if (!duties.some(x => x.startsWith('TRAINING') || (codice && x.includes(codice)))) delete day.training;
        }
        if (righe.some(x => numeroVolo(x) && isDH(x))) day.deadhead = true;
      }
      const haVoli = Array.isArray(day.flights) && day.flights.length > 0;
      if (day.type === 'training' && haVoli) day.type = 'flight';
      if (day.type === 'flight' && !haVoli) {
        if (day.training) day.type = 'training';
        else if (duties.includes('HSBY')) { day.type = 'hsby'; day.assignment = 'HSBY'; }
        else if (duties.includes('AD')) { day.type = 'ad'; day.assignment = 'AD'; }
      }
      if (day.type === 'hsby' || day.type === 'ad') delete day.flights;
      if (day.type === 'training') day.assignment = 'TRAINING';
    }

    // Turno finito dopo mezzanotte: un giorno che si apre con CHECK-OUT (senza CHECK-IN prima)
    // contiene il check-out del giorno precedente. L'AI a volte lo lascia sul giorno sbagliato.
    const perData = new Map(days.map(d => [d.date, d]));
    for (const day of days) {
      const duties = (Array.isArray(day.duties) ? day.duties : []).map(norm);
      if (!day.checkOut || !(duties[0] || '').startsWith('CHECKOUT')) continue;
      // se c'è un secondo CHECK-OUT, quello letto può essere del turno di oggi: non si tocca
      if (duties.filter(x => x.startsWith('CHECKOUT')).length > 1) continue;
      const t = new Date(`${day.date}T00:00:00Z`);
      if (isNaN(t)) continue;
      const ieri = perData.get(new Date(t.getTime() - 86400000).toISOString().slice(0, 10));
      if (ieri && ['flight', 'ad', 'training'].includes(ieri.type)) ieri.checkOut = day.checkOut;
      delete day.checkOut;
    }

    for (const day of days) {
      if (day.checkIn)   day.checkIn   = sanitiseTime(day.checkIn);
      if (day.checkOut)  day.checkOut  = sanitiseTime(day.checkOut);
      if (day.hsbyStart) day.hsbyStart = sanitiseTime(day.hsbyStart);
      if (day.hsbyEnd)   day.hsbyEnd   = sanitiseTime(day.hsbyEnd);
      if (day.training) {
        day.training.start = sanitiseTime(day.training.start);
        day.training.end   = sanitiseTime(day.training.end);
      }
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
