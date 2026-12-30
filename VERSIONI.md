# MAGS – versioni e punti di ritorno

Per tornare a una versione: chiedere a Claude "torna alla v1.X.Y" (o "alla betaNN" per le versioni vecchie).

## Numerazione (dal 16/12/2026)
- Si usa **v1.X.Y** al posto di "betaNN". La beta80 è diventata **v1.3.0**.
- Funzione nuova: sale il secondo numero e il terzo torna a 0 (v1.3.0 → v1.4.0).
- Solo correzioni: sale il terzo numero (v1.3.0 → v1.3.1).
- A ogni versione: `APP_VERSION` in config.js e `CACHE_VERSION` in sw.js (`mags-vX.Y.Z`).
I branch `backup-…` su GitHub sono copie congelate del codice di quella versione.

| Versione | Data | Commit | Backup | Cosa cambia |
|---|---|---|---|---|
| beta43 | 04/09/2026 | 53fd5d6 | branch `backup-beta43` | versione di partenza |
| beta44 | 11/12/2026 | ea72fc8 | – | bollette pagate dal conto scalano il conto; ricalcolo legge tutti i movimenti |
| beta45 | 11/12/2026 | c06cf6b | – | pulsante Stipendio con ricarica buste |
| beta46 | 11/12/2026 | 6e66213 | branch `backup-beta46` | protezione: mai saldi azzerati se non trova movimenti |
| beta47 | 11/12/2026 | efa97f0 | branch `backup-beta47` | buste senza categorie (richiede sql/2026-12-11_buste.sql) |
| beta48 | 11/12/2026 | fb3ed47 | branch `backup-beta48` | pagina Buste: + Spesa (anche divisa), avvisi, copertura busta in rosso, strumenti in Impostazioni |
| beta49 | 11/12/2026 | 2ec637d | branch `backup-beta49` | accantonamenti dentro i conti (Risparmi, Bambini), bonifici allo stipendio (richiede sql/2026-12-11_conti_accantonamenti.sql) |
| beta50 | 11/12/2026 | fc22f50 | branch `backup-beta50` | Risparmi fuori dalla scheda Buste: si gestisce toccando il conto |
| beta51 | 11/12/2026 | d1b9224 | branch `backup-beta51` | anche Bambini fuori dalla scheda Buste; bonifici separati per Alice e Samuel |
| beta52 | 11/12/2026 | 32d6765 | branch `backup-beta52` | Bambini senza "liberi"; Aggiungi su Alice/Samuel = soldi in arrivo |
| beta53 | 11/12/2026 | 9f931bd | branch `backup-beta53` | Bambini = solo Alice + Samuel, niente liberi in nessun caso |
| beta54 | 11/12/2026 | ce83ede | branch `backup-beta54` | Scadenze: gruppi settimana/mese/più avanti, pagamento con pulsanti, busta abituale, promemoria (richiede sql/2026-12-11_scadenze.sql) |
| beta55 | 11/12/2026 | 706055d | branch `backup-beta55` | Scadenze: gruppo "Scadute da più di 30 giorni" per aggiornarle o eliminarle |
| beta56 | 11/12/2026 | 3018c51 | branch `backup-beta56` | Movimenti: filtro per busta e detraibili (totale per anno), detraibile a mano |
| beta57 | 11/12/2026 | 8c7848b | branch `backup-beta57` | Apple Pay: /api/apple-pay + riquadro "Da classificare" (richiede sql/2026-12-11_applepay.sql con il codice segreto) |
| beta58 | 11/12/2026 | f713ddf | branch `backup-beta58` | Apple Pay: notifica con il risultato, negozi già visti messi da soli nella stessa busta (richiede sql/2026-12-11_applepay_auto.sql) |
| beta59 | 11/12/2026 | 25ccd47 | branch `backup-beta59` | Notifiche scadenze: pulsante in Impostazioni, avviso ogni mattina (richiede sql/2026-12-11_notifiche.sql + segreti) |
| beta60 | 11/12/2026 | 9a4ab75 | branch `backup-beta60` | Calendario: bordi nuovi (pomeriggio arancione, riserva a casa tratteggiata, bambini blu/arancione/fucsia/verde), iniziali colorate, icona famiglia, + rapido con Altro, attività del giorno nel dettaglio |
| beta61 | 11/12/2026 | 11d65bf | branch `backup-beta61` | Scritta della versione più leggibile sul tema scuro |
| beta62 | 11/12/2026 | 14cb5dd | branch `backup-beta62` | Menù: settimana lun–dom, piatti frequenti, ripeti settimana, riga volo, avviso cibi che gonfiano; notifica pranzo al sacco (sql/2026-12-11_notifiche_sacco.sql, eseguito) |
| beta63 | 11/12/2026 | 9727c2f | branch `backup-beta63` | Menù: piatti frequenti in un menù a rotella |
| beta64 | 11/12/2026 | aebe7e7 | branch `backup-beta64` | Dispensa "A casa" (c è / sta finendo / finito → lista Spesa), busta Spesa sopra la lista, ingredienti dei piatti e "Aggiungi ingredienti della settimana" (richiede sql/2026-12-11_dispensa.sql) |
| beta65 | 11/12/2026 | 15e562b | – | Menù: ingredienti ricavati dal nome del piatto se non è in archivio |
| beta66 | 11/12/2026 | c60542a | branch `backup-beta66` | Cotolette comprate già pronte |
| beta67 | 11/12/2026 | c47d022 | branch `backup-beta67` | Orari: notifiche disattivabili (🔔/🔕), periodi separati per anno; sql/2026-12-11_notifiche_orari.sql eseguito |
| beta68 | 11/12/2026 | 327ba20 | branch `backup-beta68` | Risparmi (Risparmi + Bambini) separati da "nelle buste" in Soldi e in Oggi |
| beta69 | 11/12/2026 | e78744c | branch `backup-beta69` | Calendario: swipe per cambiare mese/settimana, bambini a casa sempre verdi |
| beta70 | 12/12/2026 | 2b929f8 | branch `backup-beta70` | Menù: si apre da oggi (giorni precedenti / altri giorni), "Ripeti un periodo" dal… al… |
| beta71 | 12/12/2026 | 3994a55 | branch `backup-beta71` | Ingredienti: il messaggio dice per nome cosa non aggiunge perché già a casa |
| beta72 | 13/12/2026 | 3db3f47 | – | Tema "Vetro" (stile iOS 27 Liquid Glass), chiaro e scuro, scelto in Impostazioni › Famiglia tema; nessun SQL |
| beta73 | 13/12/2026 | 2eba7c2 | – | Vetro diventa un interruttore "Effetto vetro" che si somma a ogni tema (salvato sul telefono); chi aveva il tema Vetro passa a iOS + vetro |
| beta74 | 13/12/2026 | 12cc130 | – | Vetro: iOS + vetro identico alla beta72, vetro più marcato sugli altri temi, niente striscia bianca in alto (sfondo pagina = sfondo tema) |
| beta75 | 15/12/2026 | cb6ba75 | branch `backup-beta75` | Apple Pay: MAGS manda la sua notifica push ("Spesa da classificare" o "Spesa registrata") a tutti i telefoni iscritti (richiede sql/2026-12-15_push_applepay.sql, già eseguito) |
| beta76 | 15/12/2026 | f6d6c61 | branch `backup-beta76` | Impostazioni divise in sottomenu (Aspetto, Calendario, Notifiche, Backup, Strumenti avanzati) con Chiudi sempre in alto; cursore "Trasparenza del vetro" in Aspetto (per telefono) |
| beta77 | 15/12/2026 | 43b3ea8 | branch `backup-beta77` | Notifiche: toccandole si apre la pagina giusta (evento, Scadenze, spesa Apple Pay da classificare, Menù); preavvisi eventi 1 mese, 1 settimana, 3 giorni, giorno prima (alle 20), 2 ore e 1 ora prima (sql/2026-12-15_preavvisi_eventi.sql, già eseguito) |
| beta78 | 15/12/2026 | f747be1 | branch `backup-beta78` | Impostazioni › Notifiche: elenco di tutte le notifiche con interruttori, scelte per persona (sql/2026-12-15_notifiche_scelte.sql, già eseguito) |
| beta79 | 15/12/2026 | a68f6a7 | branch `backup-beta79` | Calendario: riserva a casa tratteggiata verde+blu (mattina) o verde+arancione (pomeriggio); bordi colorati dei giorni più trasparenti; nessun SQL |
| beta80 | 15/12/2026 | 219c7c8 | – | Calendario: bordi colorati dei giorni più sottili (3px); sul tema scuro colori più chiari invece che trasparenti; nessun SQL |
| v1.3.0 | 16/12/2026 | 1fc8909 | – | Stesso codice della beta80, nuova numerazione v1.X.Y (versione in fondo alla Home e cache dell'app); nessun SQL |
| v1.3.1 | 16/12/2026 | 2fa1356 | – | import roster: un CHECK-OUT dopo mezzanotte non confonde più il giorno dopo (HSBY letto come volo); usa CI/CO veri del roster; voli DH segnati |
| v1.3.2 | 16/12/2026 | cb0373c | – | import roster: PR/L = Congedo parentale, B/HOL = Festivo, A/L = Ferie (prima tutti Ferie); nessun SQL |
| v1.3.3 | 16/12/2026 | a26bd90 | – | colori calendario: nuoto come la ginnastica (blu/arancione secondo l'orario); fucsia solo per "Speciale" e per i viaggi/vacanze di più giorni (bordo di chi parte); nessun SQL |
| v1.4.0 | 16/12/2026 | 8c82fca | – | dati offline in sola lettura: ogni lettura viene copiata sul telefono (offline.js); senza rete MAGS si apre con l'ultima copia e la barra "Offline: dati delle …"; senza rete non si salva niente; al ritorno della rete si aggiorna da sola; libreria Supabase e caratteri tenuti in cache; nessun SQL |
| v1.4.1 | 17/12/2026 | 56c0e5d | branch `backup-v1.4.1` | notifica pranzo al sacco: niente più pollo/carne; prima il pasto del volo nel menù, poi un piatto frequente vegetariano (carne solo nei sughi della pasta; salumi solo bresaola e crudo; cotolette e hamburger "vegana per te"), poi idee di riserva vegetariane (sql/2026-12-17_sacco_senza_pollo.sql, già eseguito) |
| v1.5.0 | 20/12/2026 | 8945e3f | branch `backup-v1.5.0` | appuntamenti: toccando un evento (calendario, Home o notifica) si apre una scheda di sola lettura con data, ora, luogo, persone e note; pulsante Modifica in alto; pulsante Naviga (Google Maps, indicazioni dalla posizione attuale) se c'è un luogo; nel modulo il campo Luogo è sempre visibile; nessun SQL |
| v1.6.0 | 20/12/2026 | dcc8a43 | branch `backup-v1.6.0` | spesa a voce: /api/voce-spesa per la skill Alexa privata ("Alexa, chiedi ad applicazione famiglia di aggiungere…"; "mags" Alexa non lo capisce) e per il Comando rapido di Siri; divide "latte, pane e uova", niente doppioni, "…alla farmacia" va in Farmacia, in Dispensa ✅ → poco; in lista compare 🎙 Alexa/Siri; corretto anche Dispensa → Spesa che non scriveva (vincolo sul campo source). sql/2026-12-20_spesa_voce.sql (già eseguito) |
| v1.6.1 | 21/12/2026 | fbe5af3 | – | Alexa: con "apri applicazione famiglia" la skill chiede cosa aggiungere e capisce anche la risposta da sola ("pane"): Dialog.ElicitSlot + dialog model nel modello della skill (/mnt/project-files/voce-spesa/alexa-modello.json, da reincollare nella console); nessun SQL |
| v1.7.0 | 21/12/2026 | 0510640 | – | Casa: pulsante "🎙 Comandi vocali (Alexa e Siri)" sotto la barra Spesa / A casa / Menù; apre una finestra con le frasi per Alexa (anche "apri applicazione famiglia" e farmacia) e per il Comando rapido di Siri; nessun SQL |
| v1.8.0 | 21/12/2026 | 1394a04 | – | import roster come in CrewPSR: dalla registrazione schermo della lista Roster (roster-video.js: i fotogrammi si estraggono sul telefono) o da più screenshot insieme (max 20); + Roster apre prima le istruzioni; training riconosciuti (CRMS, 3R/T…), da soli o nello stesso giorno di un DH; nuovi tentativi automatici se Gemini è occupato; anteprima e controlli sui voli come prima; nessun SQL |
| v1.9.0 | 21/12/2026 | ab0fc7f | – | assenze e conflitti: nel giorno del calendario si tocca Scuola/Ginnastica di Alice per segnare malattia, non va a scuola, entra tardi, esce prima (anche più giorni); un impegno che cade su un turno (da 1 ora prima del check-in), un altro impegno o la scuola mostra l'avviso con le soluzioni (chi può andare, altri orari, salta/ritardo); turni segnabili 🤒 Sick senza cancellarli; turno modificato a mano aggiorna CI/CO e colore; avvisi scuola, check-in e pranzo al sacco seguono tutto questo (nuovo file impegni.js; sql/2026-12-21_assenze_sick.sql, già eseguito) |
| v1.9.1 | 21/12/2026 | 5858227 | – | calendario, impegni del giorno: stesso formato per tutti (iniziale colorata, cosa deve fare, orario) in un’unica lista in ordine di orario, prima le cose di tutto il giorno; turni con CI/CO e 🤒 Sick; toccando si apre la scheda come prima; nessun SQL |
| v1.9.2 | 21/12/2026 | 9a7a857 | – | pagina Oggi: riquadro "Oggi e domani" al posto di "Prossimi impegni" (che mostrava solo i primi 3 eventi), con gli impegni di tutti, scuola e attività comprese, nello stesso formato del Calendario e "Domani" davanti a quelli di domani; corretto: tornando su Oggi, salvando un evento o riaprendo l’app il giorno dopo la pagina ora si aggiorna; nessun SQL |
| v1.9.3 | 21/12/2026 | c8fde8f | – | impegni in Oggi e nel giorno del Calendario ordinati per persona (M, A, G, S) e poi per orario; quelli di più persone stanno con la prima, quelli di tutta la famiglia in fondo; anche le iniziali affiancate seguono M A G S; nessun SQL |
| v1.9.4 | 21/12/2026 | 87a8404 | – | malattia in rosso: pillola rossa in Oggi e nel giorno del Calendario (Malattia dei bambini e turni Sick), bordo del giorno rosso invece che verde, voce nella legenda; nessun SQL |
| v1.9.5 | 22/12/2026 | ebe6388 | – | stipendio: le quote verso Risparmi e Bambini si chiamano "Giroconto Risparmi · Fondo emergenze", "Giroconto Bambini · Alice" ecc. invece di "Ricarica busta"; saldi e calcoli invariati; nessun SQL |
| v1.10.0 | 22/12/2026 | 2d23907 | – | quote di Risparmi e Bambini registrate da sole il 28 di ogni mese (Fondo emergenze 100, Costi annuali 50, Alice 50, Samuel 50) con i nomi "Giroconto Risparmi · …" e "Giroconto Bambini · …"; il pulsante dello stipendio propone solo le buste del mese (richiede sql/2026-12-22_quote_automatiche.sql, già eseguito) |
| v1.10.1 | 24/12/2026 | 9f6db45 | – | import roster: se un turno finisce dopo mezzanotte, il check-out scritto sotto il giorno dopo va sempre al giorno giusto (es. 8 gennaio 00:15Z); verificato con lo screenshot vero della pagina web di Ryanair Connect; nessun SQL |
| v1.10.2 | 26/12/2026 | 52adc43 | – | barra del menu ferma in basso: ora scorre solo la sezione aperta e non l'intera pagina, così su iPhone la barra (e lo sfondo) non salgono più a metà schermo; nessun SQL |
| v1.10.3 | 26/12/2026 | d12eaf6 | – | viaggi di più giorni: in Modifica si possono scegliere l'ora di partenza e quella di rientro (prima le ore sparivano e contava tutto il giorno), quindi niente avviso di sovrapposizione con un turno finito prima della partenza; togliendo un giorno in mezzo a un viaggio restano segnate tutte le persone; nessun SQL |
| v1.10.4 | 26/12/2026 | 5feeb19 | – | bordo diviso a metà nel giorno di partenza (prima il colore del turno o della scuola, poi fucsia) e in quello di rientro (prima fucsia), se il viaggio ha l'ora; partenza prima delle 10 o rientro dopo le 18 = tutto fucsia; nessun SQL |
| v1.10.5 | 28/12/2026 | ec9398c | – | barra di stato di iPhone (ora, batteria): non resta più grigia dopo aver chiuso una finestra; difetto nato con la v1.10.2; nessun SQL |
| v1.11.0 | 30/12/2026 | (questo) | – | versione per PC (schermi da 1000px in su; iPhone invariato): menu a sinistra, sezioni a due colonne, calendario con gli impegni scritti nei giorni e il giorno scelto a fianco, menù a schede, finestre al centro, tastiera (1-5 sezioni, N nuovo evento, frecce mese, Esc chiude); file nuovi pc.css e pc.js; nessun SQL |
