// ============================================================
// MAGS — Dati offline (sola lettura)
// Ogni lettura riuscita da Supabase viene copiata sul telefono.
// Senza rete MAGS mostra l'ultima copia, con la barra
// "Offline: dati delle …". Senza rete non si salva niente.
// ============================================================

const OFF_CACHE = 'mags-dati-v1';
const OFF_AUTH_KEY = 'sb-' + new URL(MAGS_CONFIG.SUPABASE_URL).hostname.split('.')[0] + '-auth-token';
const OFF_TIMEOUT = 12000;          // una lettura più lenta di così usa la copia
const OFF_MAX_GIORNI = 60;          // copie più vecchie vengono cancellate
const _offFetchRete = window.fetch.bind(window);

const offline = {
  attivo: false,     // ho mostrato almeno un dato dalla copia (finché non ricarico)
  soloCopia: false,  // niente rete: leggo solo dalla copia
  ora: null,         // ora della copia più vecchia mostrata
};

// ---------- chiavi della copia ----------
function offChiave(url, headers){
  const obj = /vnd\.pgrst\.object/.test(headers.get('Accept') || '');
  return obj ? url + (url.includes('?') ? '&' : '?') + '_mags=obj' : url;
}
// stessa lettura ma con altre date (es. il menù "da oggi" il giorno dopo)
function offForma(chiave){
  return chiave.replace(/\d{4}-\d{2}-\d{2}(T[\d:.]+)?/g, 'D');
}

async function offSalva(chiave, res){
  try{
    const corpo = await res.text();
    const h = { 'content-type': res.headers.get('content-type') || 'application/json', 'x-mags-ora': String(Date.now()) };
    const cr = res.headers.get('content-range'); if(cr) h['content-range'] = cr;
    const cache = await caches.open(OFF_CACHE);
    await cache.put(chiave, new Response(corpo, { status: 200, headers: h }));
  }catch(e){ /* copia non riuscita: pazienza */ }
}

async function offLeggiCopia(chiave){
  try{
    const cache = await caches.open(OFF_CACHE);
    let r = await cache.match(chiave);
    if(!r){
      // nessuna copia identica: prendo la più recente della stessa lettura con altre date
      const forma = offForma(chiave);
      let migliore = null, oraMigliore = 0;
      for(const req of await cache.keys()){
        if(offForma(req.url) !== forma) continue;
        const c = await cache.match(req);
        const o = +(c && c.headers.get('x-mags-ora')) || 0;
        if(o > oraMigliore){ migliore = c; oraMigliore = o; }
      }
      r = migliore;
    }
    return r;
  }catch(e){ return null; }
}

function offRispostaErrore(msg, status){
  return new Response(JSON.stringify({ message: msg, code: 'MAGS_OFFLINE', details: '', hint: '' }),
    { status: status || 503, headers: { 'content-type': 'application/json' } });
}

async function offDallaCopia(chiave){
  offline.attivo = true;
  const r = await offLeggiCopia(chiave);
  if(!r){
    offMostraBarra();
    return offRispostaErrore('Offline: questi dati non sono ancora sul telefono.');
  }
  const ora = +r.headers.get('x-mags-ora') || null;
  if(ora && (!offline.ora || ora < offline.ora)) offline.ora = ora;
  offMostraBarra();
  return r;
}

// ---------- fetch usato dal client Supabase ----------
async function magsFetch(input, init){
  init = init || {};
  const url = typeof input === 'string' ? input : (input.url || String(input));
  if(!url.includes('/rest/v1/')) return _offFetchRete(input, init);

  const metodo = (init.method || (input && input.method) || 'GET').toUpperCase();
  const headers = new Headers(init.headers || (input && input.headers) || {});

  // SCRITTURE: mai senza rete, né dopo aver mostrato dati vecchi
  if(metodo !== 'GET' && metodo !== 'HEAD'){
    if(offline.soloCopia || offline.attivo || !navigator.onLine){
      offAvviso();
      return offRispostaErrore('Sei offline: le modifiche non si possono salvare.');
    }
    try{ return await _offFetchRete(input, init); }
    catch(e){
      offline.attivo = true; offMostraBarra(); offAvviso();
      return offRispostaErrore('Sei offline: le modifiche non si possono salvare.');
    }
  }
  if(metodo === 'HEAD') return _offFetchRete(input, init);

  const chiave = offChiave(url, headers);
  if(offline.soloCopia) return offDallaCopia(chiave);

  // LETTURE: provo la rete, se non risponde uso la copia
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), OFF_TIMEOUT);
  if(init.signal) init.signal.addEventListener('abort', () => ctrl.abort());
  try{
    const res = await _offFetchRete(url, Object.assign({}, init, { signal: ctrl.signal }));
    clearTimeout(timer);
    const auth = headers.get('Authorization') || '';
    if(res.ok && auth !== 'Bearer ' + MAGS_CONFIG.SUPABASE_ANON_KEY) offSalva(chiave, res.clone());
    if(offline.attivo) offDiNuovoOnline();
    return res;
  }catch(e){
    clearTimeout(timer);
    if(init.signal && init.signal.aborted) throw e;
    return offDallaCopia(chiave);
  }
}

// client che legge solo dalla copia (niente login, niente rete)
function offCreaClient(){
  return supabase.createClient(MAGS_CONFIG.SUPABASE_URL, MAGS_CONFIG.SUPABASE_ANON_KEY, {
    db: { schema: MAGS_CONFIG.DB_SCHEMA },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'mags-offline-auth' },
    global: { fetch: magsFetch },
  });
}
function offPassaSoloCopia(){
  if(offline.soloCopia) return;
  offline.soloCopia = true;
  offline.attivo = true;
  sb = offCreaClient();
  offMostraBarra();
}

// sessione salvata sul telefono (serve per aprire MAGS senza rete)
function offSessioneSalvata(){
  try{
    const s = JSON.parse(localStorage.getItem(OFF_AUTH_KEY) || 'null');
    const u = s && (s.user || (s.currentSession && s.currentSession.user));
    return u && u.id ? u : null;
  }catch(e){ return null; }
}

// ---------- barra "Offline" ----------
function offTestoOra(){
  if(!offline.ora) return 'Offline';
  const d = new Date(offline.ora), oggi = new Date();
  const hm = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const ieri = new Date(); ieri.setDate(oggi.getDate() - 1);
  if(d.toDateString() === oggi.toDateString()) return 'Offline: dati delle ' + hm;
  if(d.toDateString() === ieri.toDateString()) return 'Offline: dati di ieri, ' + hm;
  return 'Offline: dati del ' + d.toLocaleDateString('it-IT', { day: 'numeric', month: 'numeric' }) + ', ' + hm;
}
function offBarra(){
  let b = document.getElementById('offline-bar');
  if(!b){
    b = document.createElement('div');
    b.id = 'offline-bar';
    b.className = 'offline-bar hidden';
    b.addEventListener('click', () => { if(navigator.onLine) location.reload(); });
    document.body.appendChild(b);
  }
  return b;
}
function offMostraBarra(){
  if(!document.body) return;
  const b = offBarra();
  if(b.dataset.stato === 'online') return;
  b.textContent = '📴 ' + offTestoOra();
  b.classList.remove('hidden');
}
let _offAvvisoTimer = null, _offUltimoTocco = 0;
document.addEventListener('pointerdown', () => { _offUltimoTocco = Date.now(); }, true);
function offAvviso(){
  // solo se l'ha chiesto l'utente (non per i salvataggi automatici in sottofondo)
  if(!document.body || Date.now() - _offUltimoTocco > 4000) return;
  const b = offBarra();
  b.textContent = '📴 Sei offline: non posso salvare';
  b.classList.remove('hidden'); b.classList.add('warn');
  clearTimeout(_offAvvisoTimer);
  _offAvvisoTimer = setTimeout(() => { b.classList.remove('warn'); b.dataset.stato === 'online' ? offDiNuovoOnline() : offMostraBarra(); }, 3000);
}
// tornata la rete: ricarico (dati freschi e salvataggi di nuovo possibili)
function offDiNuovoOnline(){
  if(!offline.attivo) return;
  const b = offBarra();
  b.dataset.stato = 'online';
  const modaleAperto = document.querySelector('.modal:not(.hidden), .sheet:not(.hidden)');
  if(modaleAperto){
    b.textContent = '🔄 Di nuovo online: tocca qui per aggiornare';
    b.classList.remove('hidden');
  } else {
    b.textContent = '🔄 Di nuovo online: aggiorno…';
    b.classList.remove('hidden');
    setTimeout(() => { if(navigator.onLine) location.reload(); }, 1200);
  }
}

window.addEventListener('offline', () => { if(typeof sb !== 'undefined' && state && state.household) offPassaSoloCopia(); });
window.addEventListener('online', () => { if(offline.attivo) offDiNuovoOnline(); });
document.addEventListener('visibilitychange', () => {
  if(document.hidden) return;
  if(!navigator.onLine && typeof state !== 'undefined' && state.household) offPassaSoloCopia();
  else if(navigator.onLine && offline.soloCopia) offDiNuovoOnline();
});

// ---------- copia completa all'avvio (con rete) ----------
// Legge in silenzio le pagine principali, così la copia c'è anche
// per quelle non ancora aperte. Salta la pagina che si sta guardando.
async function offPreparaCopia(){
  if(!navigator.onLine || offline.attivo || !state.household) return;
  const aperta = (v) => { const el = document.getElementById('v-' + v); return el && el.classList.contains('on'); };
  if(!aperta('casa')){
    try{ await loadLists(); }catch(e){}
    try{ await loadMenu(); }catch(e){}
    try{ await openDispensa(); }catch(e){}
  }
  if(!aperta('cal')){
    try{
      if(!state.cal.selDate){ state.cal.selDate = todayYmd(); state.cal.weekStart = mondayOf(state.cal.selDate); }
      await loadWeekEvents();
      await loadMonthEventsCal();
    }catch(e){}
  }
  offPulisci();
}
async function offPulisci(){
  try{
    const limite = Date.now() - OFF_MAX_GIORNI * 86400000;
    const cache = await caches.open(OFF_CACHE);
    for(const req of await cache.keys()){
      const r = await cache.match(req);
      if((+(r && r.headers.get('x-mags-ora')) || 0) < limite) await cache.delete(req);
    }
  }catch(e){}
}
async function offCancellaCopia(){ try{ await caches.delete(OFF_CACHE); }catch(e){} }
