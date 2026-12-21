// ============================================================
// MAGS — Logica applicazione
// Schermate: loading -> login -> (setup primo avvio) -> home
// ============================================================

// blocca il pinch-zoom e il doppio-tap-zoom su iOS Safari
document.addEventListener('gesturestart', e=>e.preventDefault());
document.addEventListener('gesturechange', e=>e.preventDefault());
document.addEventListener('gestureend', e=>e.preventDefault());
let _lastTouch=0;
document.addEventListener('touchend', e=>{
  const now=Date.now();
  if(now-_lastTouch<=300){ e.preventDefault(); }
  _lastTouch=now;
}, {passive:false});

// Client Supabase puntato allo schema dedicato mags_app
// (magsFetch in offline.js: copia i dati sul telefono e li usa senza rete)
let sb = supabase.createClient(
  MAGS_CONFIG.SUPABASE_URL,
  MAGS_CONFIG.SUPABASE_ANON_KEY,
  { db: { schema: MAGS_CONFIG.DB_SCHEMA }, global: { fetch: magsFetch } }
);

// Stato runtime
const state = {
  user: null,        // utente Supabase loggato
  household: null,   // famiglia
  members: [],       // profili membri
  me: null,          // il mio profilo (member collegato al mio account)
  cal: {
    year: new Date().getFullYear(),
    month: new Date().getMonth(),   // 0-11
    weekStart: null,                // lunedì della settimana visibile 'YYYY-MM-DD'
    view: 'mese',                   // 'mese' | 'settimana' | 'giorno'
    selDate: null,                  // 'YYYY-MM-DD'
    filterMember: 'all',            // 'all' o member.id
    events: [],                     // eventi caricati
  },
};

const CAT_COLORS = { lavoro:'var(--accent)', scuola:'#ffaa3c', appuntamento:'#9d7bff', salute:'#22b8a6', famiglia:'#7a85a8', viaggio:'#f5915c' };
const CAT_LABELS = { lavoro:'Lavoro', scuola:'Scuola', appuntamento:'Appuntamento', salute:'Salute', famiglia:'Famiglia', viaggio:'Viaggio' };

// ordina i membri secondo le lettere di MAGS (Marius, Alice, Giada, Samuel),
// gli altri in coda in ordine alfabetico
const MAGS_ORDER = ['m','a','g','s'];
function magsSort(arr){
  return [...(arr||[])].sort((x,y)=>{
    const ix=MAGS_ORDER.indexOf((x.display_name||'?').charAt(0).toLowerCase());
    const iy=MAGS_ORDER.indexOf((y.display_name||'?').charAt(0).toLowerCase());
    const ax=ix<0?99:ix, ay=iy<0?99:iy;
    if(ax!==ay) return ax-ay;
    return (x.display_name||'').localeCompare(y.display_name||'');
  });
}

// Helper DOM
const $ = (id) => document.getElementById(id);

// crea un file e apre il menù iOS per salvarlo/condividerlo (fallback: download)
async function downloadFile(filename, content, mime){
  const blob = new Blob([content], { type: mime });
  try{
    const file = new File([blob], filename, { type: mime });
    if(navigator.canShare && navigator.canShare({ files:[file] })){
      await navigator.share({ files:[file], title: filename });
      return;
    }
  }catch(err){ if(err && err.name==='AbortError') return; }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href=url; a.download=filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 2000);
}

// riprova automatico per chiamate Supabase che falliscono per rete (iPhone in background)
async function sbRetry(fn, tries=3){
  let last;
  for(let i=0;i<tries;i++){
    try{
      const res = await fn();
      if(res && res.error){ last=res.error; }
      else return res;
    }catch(err){ last=err; }
    if(i<tries-1) await new Promise(r=>setTimeout(r, 400*(i+1)));
  }
  return { error:last };
}

// prompt numerico con tastierino (sostituisce prompt() per i numeri)
function numPrompt(message, defaultVal='', opts){
  opts = opts || {};
  return new Promise(resolve=>{
    const modal=$('num-modal'), msg=$('num-msg'), input=$('num-input'), ok=$('num-ok'), cancel=$('num-cancel');
    if(!modal){ resolve(prompt(message, defaultVal)); return; }
    msg.textContent = message;
    input.value = (defaultVal==null)?'':String(defaultVal);
    input.setAttribute('inputmode', opts.integer?'numeric':'decimal');
    modal.classList.remove('hidden');
    setTimeout(()=>{ try{ input.focus(); input.select(); }catch(e){} }, 60);
    const cleanup=(val)=>{ modal.classList.add('hidden'); ok.onclick=null; cancel.onclick=null; input.onkeydown=null; resolve(val); };
    ok.onclick=()=>cleanup(input.value);
    cancel.onclick=()=>cleanup(null);
    input.onkeydown=e=>{ if(e.key==='Enter'){ e.preventDefault(); cleanup(input.value); } };
  });
}
const show = (id) => $(id).classList.remove('hidden');
const hide = (id) => $(id).classList.add('hidden');
function onlyShow(id){
  ['loading','login','setup','home'].forEach(s => $(s).classList.add('hidden'));
  show(id);
}
function showError(id, msg){ const e=$(id); e.textContent=msg; e.classList.remove('hidden'); }
function clearError(id){ $(id).classList.add('hidden'); }

// ============================================================
// TEMA: applica famiglia + luminosità del membro corrente
// ============================================================
const sysMq = window.matchMedia('(prefers-color-scheme: dark)');
// effetto vetro (Liquid Glass): si somma a qualsiasi tema, salvato su questo telefono
function glassOn(){ try{ return localStorage.getItem('mags_glass')==='on'; }catch(e){ return false; } }
function applyGlass(){ document.body.dataset.glass = glassOn() ? 'on' : 'off'; applyGlassLevel(); syncChrome(); }
// trasparenza del vetro: 0 = più pieno, 100 = più trasparente (40 = aspetto di prima). Per telefono.
const GLASS_LVL_DEF = 40;
function glassLevel(){ try{ const v=parseInt(localStorage.getItem('mags_glass_lvl'),10); return isNaN(v)?GLASS_LVL_DEF:Math.max(0,Math.min(100,v)); }catch(e){ return GLASS_LVL_DEF; } }
function applyGlassLevel(){
  const t=glassLevel(), st=document.body.style;
  // più trasparente = più sfocato, così il testo resta leggibile
  const a=Math.round(90 - t*0.45);          // superfici: 90% → 45%
  st.setProperty('--g-a', a+'%');
  st.setProperty('--g-a2', Math.max(30, a-20)+'%');
  st.setProperty('--g-am', Math.round(96 - t*0.1)+'%');   // finestre: sempre quasi piene
  st.setProperty('--g-blur', Math.round(12 + t*0.3)+'px'); // 12px → 42px
}
// colore dietro la barra di stato = sfondo del tema (niente striscia bianca in alto)
function syncChrome(){
  const bg = getComputedStyle(document.body).getPropertyValue('--bg').trim();
  if(!bg) return;
  document.documentElement.style.background = bg;
  const tc = document.querySelector('meta[name="theme-color"]');
  if(tc && document.body.dataset.glass==='on') tc.setAttribute('content', bg);
}
function initGlassPicker(){
  document.querySelectorAll('#theme-glass .theme-opt').forEach(b=>{
    b.classList.toggle('on', (b.dataset.glass==='on')===glassOn());
    b.onclick = ()=>{ try{ localStorage.setItem('mags_glass', b.dataset.glass); }catch(e){} applyGlass(); initGlassPicker(); };
  });
  const wrap=document.getElementById('glass-level-wrap'), r=document.getElementById('glass-level'), rs=document.getElementById('glass-level-reset');
  if(wrap) wrap.classList.toggle('hidden', !glassOn());
  if(r){ r.value=glassLevel(); r.oninput=()=>{ try{ localStorage.setItem('mags_glass_lvl', r.value); }catch(e){} applyGlassLevel(); }; }
  if(rs) rs.onclick=()=>{ try{ localStorage.removeItem('mags_glass_lvl'); }catch(e){} applyGlassLevel(); if(r) r.value=glassLevel(); };
}
function applyTheme(fam, lum){
  // la beta72 aveva "Vetro" come tema a sé: diventa iOS + effetto vetro
  if(fam==='vetro'){ fam='ios'; try{ if(!localStorage.getItem('mags_glass')) localStorage.setItem('mags_glass','on'); }catch(e){} }
  document.body.dataset.fam = fam || 'aurora';
  applyGlass();
  const realLum = (lum === 'system' || !lum) ? (sysMq.matches ? 'dark' : 'light') : lum;
  document.body.dataset.lum = realLum;
  // theme-color della barra di sistema
  const tc = document.querySelector('meta[name="theme-color"]');
  if(tc) tc.setAttribute('content', realLum==='dark' ? '#0f1424' : '#5b6cff');
  syncChrome();
}
// se sono in "sistema", reagisci al cambio del telefono
sysMq.addEventListener('change', ()=>{
  if(state.me && state.me.theme_lum === 'system') applyTheme(state.me.theme_family,'system');
});
function applyMyTheme(){
  if(state.me) applyTheme(state.me.theme_family, state.me.theme_lum);
}

// ============================================================
// AVVIO: controlla se c'è già una sessione
// ============================================================
async function boot(){
  // senza rete: apro con l'ultima copia dei dati salvata sul telefono
  const salvato = offSessioneSalvata();
  if(salvato && !navigator.onLine){ return bootOffline(salvato); }
  // con rete lenta o assente il login può bloccarsi: dopo 6 secondi uso la copia
  const r = await Promise.race([
    sb.auth.getSession().catch(err => ({ data:{ session:null }, error:err })),
    new Promise(ok => setTimeout(() => ok(null), 6000)),
  ]);
  const session = r && r.data && r.data.session;
  if(session){
    state.user = session.user;
    await afterLogin();
  } else if(salvato && (!r || r.error)){
    await bootOffline(salvato);
  } else {
    onlyShow('login');
  }
}
async function bootOffline(user){
  offPassaSoloCopia();
  state.user = user;
  await afterLogin();
}

// ============================================================
// LOGIN
// ============================================================
$('btn-login').addEventListener('click', doLogin);
$('password').addEventListener('keydown', e => { if(e.key==='Enter') doLogin(); });

async function doLogin(){
  clearError('login-error');
  const email = $('email').value.trim();
  const password = $('password').value;
  if(!email || !password){ showError('login-error','Inserisci email e password.'); return; }

  const btn = $('btn-login'); btn.disabled = true; btn.textContent = 'Accesso…';
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  btn.disabled = false; btn.textContent = 'Accedi';

  if(error){
    showError('login-error', traduciErrore(error.message));
    return;
  }
  state.user = data.user;
  await afterLogin();
}

function traduciErrore(msg){
  if(/invalid login credentials/i.test(msg)) return 'Email o password non corretti.';
  if(/email not confirmed/i.test(msg)) return 'Email non confermata. Controlla le impostazioni del progetto.';
  return 'Accesso non riuscito. Riprova.';
}

// ============================================================
// DOPO LOGIN: c'è già una famiglia per questo utente?
// ============================================================
async function afterLogin(){
  onlyShow('loading');

  // Sono già collegato a una famiglia? (household_members)
  const { data: hm, error } = await sb
    .from('household_members')
    .select('household_id, member_id, role')
    .eq('user_id', state.user.id)
    .maybeSingle();

  if(error){ console.error(error); }

  // offline e nessuna copia dei dati sul telefono: non mostrare la configurazione
  if(!hm && offline.attivo){
    onlyShow('login');
    showError('login-error', 'Sei offline e sul telefono non c\'è ancora una copia dei dati. Riprova quando c\'è rete.');
    return;
  }

  if(hm){
    // Carico famiglia + membri
    await loadHousehold(hm.household_id, hm.member_id);
    renderHome();
    onlyShow('home');
    // aperta toccando una notifica: vai subito alla pagina giusta
    if(location.hash.length>1) apriDaNotifica(location.hash);
    // copia dei dati per quando non c'è rete
    setTimeout(offPreparaCopia, 4000);
  } else {
    // Nessun aggancio per questo utente.
    // La famiglia esiste già (con membri validi)?
    const { data: anyHh } = await sb.from('households').select('id, name').limit(1);
    let joinable = false;
    if(anyHh && anyHh.length){
      const { data: adults } = await sb
        .from('members').select('id')
        .eq('household_id', anyHh[0].id)
        .eq('member_type','adulto');
      joinable = !!(adults && adults.length);
    }
    if(joinable){
      await prepareJoin(anyHh[0]);
    } else {
      // Nessuna famiglia, o famiglia incompleta (senza membri): setup pulito.
      prepareSetup();
    }
  }
}

async function loadHousehold(householdId, myMemberId){
  const { data: hh } = await sb.from('households').select('*').eq('id', householdId).single();
  const { data: ms } = await sb.from('members').select('*').eq('household_id', householdId).order('created_at');
  state.household = hh;
  state.members = magsSort(ms || []);
  state.me = state.members.find(m => m.id === myMemberId) || null;
  // controlla scadenze in arrivo / domiciliate (dopo un attimo, così la home è già pronta)
  try{ if(typeof loadSoldiAll==='function' && typeof checkBillAlerts==='function'){ await loadSoldiAll(); await checkBillAlerts(); } }catch(e){ console.warn('bill alerts', e); }
}

// ============================================================
// SETUP PRIMO AVVIO (nessuna famiglia esiste ancora)
// ============================================================
const defaultMembers = [
  { name:'Marius', type:'adulto',  occ:'cabin_crew' },
  { name:'Giada',  type:'adulto',  occ:'lavoro' },
  { name:'Alice',  type:'bambino', occ:'materna' },
  { name:'Samuel', type:'neonato', occ:'nessuna', expected:true },
];

function prepareSetup(){
  renderSetupRows(defaultMembers);
  refreshIamSelect();
  onlyShow('setup');
}

function renderSetupRows(list){
  const wrap = $('su-members'); wrap.innerHTML = '';
  list.forEach((m,i)=>{
    const color = MAGS_CONFIG.MEMBER_COLORS[i % MAGS_CONFIG.MEMBER_COLORS.length];
    const row = document.createElement('div');
    row.className = 'su-row';
    row.innerHTML = `
      <input type="color" class="su-dot" value="${color}">
      <input type="text" class="field su-name" value="${m.name||''}" placeholder="Nome">
      <select class="field su-type">
        <option value="adulto"${m.type==='adulto'?' selected':''}>Adulto</option>
        <option value="bambino"${m.type==='bambino'?' selected':''}>Bambino</option>
        <option value="neonato"${m.type==='neonato'?' selected':''}>Neonato</option>
      </select>
      <button class="su-del" title="Rimuovi">×</button>`;
    row.querySelector('.su-del').addEventListener('click', ()=>{ row.remove(); refreshIamSelect(); });
    row.querySelector('.su-name').addEventListener('input', refreshIamSelect);
    wrap.appendChild(row);
  });
}

$('su-add').addEventListener('click', ()=>{
  const wrap = $('su-members');
  const i = wrap.children.length;
  const color = MAGS_CONFIG.MEMBER_COLORS[i % MAGS_CONFIG.MEMBER_COLORS.length];
  const row = document.createElement('div');
  row.className='su-row';
  row.innerHTML = `
    <input type="color" class="su-dot" value="${color}">
    <input type="text" class="field su-name" value="" placeholder="Nome">
    <select class="field su-type">
      <option value="adulto">Adulto</option>
      <option value="bambino">Bambino</option>
      <option value="neonato">Neonato</option>
    </select>
    <button class="su-del" title="Rimuovi">×</button>`;
  row.querySelector('.su-del').addEventListener('click', ()=>{ row.remove(); refreshIamSelect(); });
  row.querySelector('.su-name').addEventListener('input', refreshIamSelect);
  wrap.appendChild(row);
  refreshIamSelect();
});

// "Chi sei tu?" elenca i nomi adulti inseriti
function refreshIamSelect(){
  const names = [...document.querySelectorAll('#su-members .su-row')].map(r=>({
    name: r.querySelector('.su-name').value.trim(),
    type: r.querySelector('.su-type').value
  })).filter(x=>x.name);
  const sel = $('su-iam');
  const prev = sel.value;
  sel.innerHTML = names.map(n=>`<option value="${n.name}">${n.name}</option>`).join('');
  if([...sel.options].some(o=>o.value===prev)) sel.value = prev;
}

$('btn-setup').addEventListener('click', doSetup);

async function doSetup(){
  clearError('setup-error');
  const hhName = $('su-household').value.trim() || 'Famiglia MAGS';
  const rows = [...document.querySelectorAll('#su-members .su-row')];
  const membersInput = rows.map(r=>({
    name: r.querySelector('.su-name').value.trim(),
    color: r.querySelector('.su-dot').value,
    type: r.querySelector('.su-type').value,
  })).filter(m=>m.name);

  if(membersInput.length===0){ showError('setup-error','Aggiungi almeno un membro.'); return; }
  const iam = $('su-iam').value;
  if(!iam){ showError('setup-error','Indica chi sei tu.'); return; }

  const btn=$('btn-setup'); btn.disabled=true; btn.textContent='Creazione…';

  try{
    // 1. famiglia: riusa quella esistente (se c'è) o creane una.
    //    Evita doppioni se un tentativo precedente si è interrotto.
    let hh;
    const { data: existing } = await sb.from('households').select('*').limit(1);
    if(existing && existing.length){
      hh = existing[0];
      await sb.from('households').update({ name: hhName }).eq('id', hh.id);
    } else {
      const { data: created, error: e1 } = await sb.from('households').insert({ name: hhName }).select().single();
      if(e1) throw e1;
      hh = created;
    }

    // 2. crea i membri (solo se non ce ne sono già)
    let createdMembers;
    const { data: existingMembers } = await sb.from('members').select('*').eq('household_id', hh.id);
    if(existingMembers && existingMembers.length){
      createdMembers = existingMembers;
    } else {
      const toInsert = membersInput.map(m=>({
        household_id: hh.id,
        display_name: m.name,
        member_type: m.type,
        color: m.color,
        is_expected: m.type==='neonato',
        occupation: m.type==='neonato' ? 'nessuna' : (m.type==='bambino' ? 'materna' : 'lavoro'),
      }));
      const { data: ins, error: e2 } = await sb.from('members').insert(toInsert).select();
      if(e2) throw e2;
      createdMembers = ins;
    }

    // 3. aggancia il mio account al profilo scelto, come admin
    const myProfile = createdMembers.find(c=>c.display_name===iam) || createdMembers[0];
    const { error: e3 } = await sb.from('household_members').insert({
      household_id: hh.id,
      member_id: myProfile.id,
      user_id: state.user.id,
      role: 'admin',
    });
    if(e3) throw e3;

    // 4. carica e vai alla home
    await loadHousehold(hh.id, myProfile.id);
    renderHome();
    onlyShow('home');
  }catch(err){
    console.error(err);
    showError('setup-error', 'Creazione non riuscita: ' + (err.message||'errore'));
    btn.disabled=false; btn.textContent='Crea la famiglia';
  }
}

// ============================================================
// JOIN: la famiglia esiste, io (secondo genitore) mi aggancio
// ============================================================
async function prepareJoin(hh){
  // Carico i membri esistenti e mostro il setup in modalità "scegli chi sei"
  const { data: ms } = await sb.from('members').select('*').eq('household_id', hh.id).order('created_at');
  // Riuso la schermata setup ma bloccata sui membri esistenti
  $('su-household').value = hh.name;
  $('su-household').disabled = true;
  $('su-add').style.display = 'none';
  const wrap = $('su-members'); wrap.innerHTML='';
  (ms||[]).forEach(m=>{
    const row=document.createElement('div'); row.className='su-row';
    row.innerHTML = `<span class="su-dot" style="background:${m.color}"></span>
      <span class="field" style="flex:1;background:transparent;border:none;">${m.display_name}</span>`;
    wrap.appendChild(row);
  });
  document.querySelector('#setup .auth-title').textContent = 'Unisciti alla famiglia';
  document.querySelector('#setup .auth-sub').textContent = 'La famiglia esiste già. Indica chi sei tu per entrare.';
  const sel=$('su-iam');
  sel.innerHTML = (ms||[]).filter(m=>m.member_type==='adulto').map(m=>`<option value="${m.id}">${m.display_name}</option>`).join('');
  $('btn-setup').textContent = 'Entra';
  // sostituisco l'handler
  $('btn-setup').replaceWith($('btn-setup').cloneNode(true));
  $('btn-setup').addEventListener('click', async ()=>{
    const memberId = $('su-iam').value;
    const btn=$('btn-setup'); btn.disabled=true; btn.textContent='Accesso…';
    const { error } = await sb.from('household_members').insert({
      household_id: hh.id, member_id: memberId, user_id: state.user.id, role:'admin'
    });
    if(error){ showError('setup-error','Errore: '+error.message); btn.disabled=false; btn.textContent='Entra'; return; }
    await loadHousehold(hh.id, memberId);
    renderHome(); onlyShow('home');
  });
  onlyShow('setup');
}

// ============================================================
// HOME + navigazione
// ============================================================
function renderHome(){
  applyMyTheme();

  const oggi = new Date().toLocaleDateString('it-IT',{weekday:'long',day:'numeric',month:'long'});
  $('home-date').textContent = oggi.charAt(0).toUpperCase()+oggi.slice(1);
  $('home-name').textContent = state.me ? state.me.display_name : 'famiglia';

  renderHomeMembersOnly();
  renderFamiglia();
  initThemePicker();
  initGlassPicker();
  loadHomeExtras();
  loadTodayStates();  // statepill veri (volo/scuola di oggi)
}

// dati di oggi per gli statepill: eventi lavoro + orari attivi - vacanze
const todayState = { flightMembers:new Set(), dutyLabels:new Map(), schoolMembers:new Set(), activityMembers:new Map(), loaded:false };
async function loadTodayStates(){
  const today = todayYmd();
  const now = new Date();
  const nowMin = now.getHours()*60 + now.getMinutes();
  const weekday = (()=>{ let d=new Date(today+'T12:00:00').getDay(); return d===0?7:d; })();

  // chi è in turno ADESSO + che tipo di turno (per la statepill)
  const { data: evs } = await sb.from('events').select('member_id,category,start_at,end_at,duty_type,title,sick')
    .eq('household_id', state.household.id).eq('category','lavoro')
    .gte('start_at', today+'T00:00:00').lt('start_at', today+'T23:59:59');
  todayState.flightMembers = new Set();
  todayState.dutyLabels = new Map();
  (evs||[]).forEach(e=>{
    if(!e.member_id) return;
    if(e.sick){ todayState.flightMembers.add(e.member_id); todayState.dutyLabels.set(e.member_id, 'SICK'); return; } // tutto il giorno
    const s = e.start_at ? toMin(e.start_at.slice(11,16)) : null;
    const en = e.end_at ? toMin(e.end_at.slice(11,16)) : (s!=null ? s+120 : null);
    if(s==null) return;
    if(nowMin>=s && nowMin<=en){
      todayState.flightMembers.add(e.member_id);
      todayState.dutyLabels.set(e.member_id, dutyShort(e.duty_type, e.title));
    }
  });

  // orari di oggi (scuola/attività) attivi ADESSO, escludendo chi è in vacanza
  const memberIds = state.members.map(m=>m.id);
  const { data: scheds } = await sb.from('member_schedules').select('member_id,weekday,label,kind,active,start_time,end_time,start_date,end_date')
    .in('member_id', memberIds).eq('weekday', weekday).eq('active', true);
  const { data: excs } = await sb.from('schedule_exceptions').select('*')
    .in('member_id', memberIds).lte('start_date', today).gte('end_date', today);
  todayState.malati = new Set((excs||[]).filter(e=>e.motivo==='malattia').map(e=>e.member_id));

  todayState.schoolMembers = new Set();
  todayState.activityMembers = new Map();
  const attivi = (scheds||[]).filter(s=>!(s.start_date && today<s.start_date) && !(s.end_date && today>s.end_date));
  // vacanze, malattia, entrate e uscite diverse
  memberIds.flatMap(id=>applicaEccezioni(attivi.filter(s=>s.member_id===id), excs, id, today)).forEach(s=>{
    // se ha orario, controlla la fascia; se non ha orario, considera "tutto il giorno"
    const st = s.start_time ? toMin(s.start_time.slice(0,5)) : 0;
    const en = s.end_time ? toMin(s.end_time.slice(0,5)) : 1440;
    if(nowMin < st || nowMin > en) return; // fuori orario → non attivo ora
    if(/scuola/i.test(s.label||'')){
      todayState.schoolMembers.add(s.member_id);
    } else {
      todayState.activityMembers.set(s.member_id, (s.label||'Attività').toUpperCase());
    }
  });

  todayState.loaded = true;
  renderHomeMembersOnly();
  if($('v-fam') && $('v-fam').classList.contains('on') && typeof renderFamUnified==='function') renderFamUnified();
}

function toMin(hhmm){ if(!hhmm) return 0; const [h,m]=hhmm.split(':').map(Number); return h*60+(m||0); }

// etichetta breve del turno per la statepill
function dutyShort(duty, title){
  const t=(title||'').toUpperCase();
  // riconosci sigle comuni dal titolo del turno
  if(/^TRAINING/.test(t)) return 'TRAINING';
  if(/HSBY|HOME STANDBY|HSTBY/.test(t)) return 'HSBY';
  if(/\bAD\b|AIRPORT DUTY|ASBY|ASTBY/.test(t)) return 'AD';
  if(/SBY|STANDBY/.test(t)) return 'STANDBY';
  if(duty==='ferie' && /CONGEDO/.test(t)) return 'CONGEDO';
  if(duty==='ferie' && /FESTIVO/.test(t)) return 'FESTIVO';
  switch(duty){
    case 'standby': case 'standby_early': case 'standby_late': return 'STANDBY';
    case 'ferie': return 'FERIE';
    case 'off': return 'RIPOSO';
    case 'early': case 'late': default: return 'IN VOLO';
  }
}

// statepill: usa i dati reali di ADESSO se disponibili, altrimenti CASA
function memberState(m){
  if(m.is_expected) return { t:'ATTESA', c:'#22b8a6' };
  if(todayState.loaded){
    if(todayState.flightMembers.has(m.id)){
      const lbl = todayState.dutyLabels ? (todayState.dutyLabels.get(m.id)||'IN VOLO') : 'IN VOLO';
      const col = lbl==='IN VOLO' ? '#5b6cff' : (lbl==='RIPOSO'?'#78d296':(lbl==='SICK'?'#e2574c':['FERIE','CONGEDO','FESTIVO'].includes(lbl)?'#22b8a6':'#ffaa3c'));
      return { t:lbl, c:col };
    }
    if(todayState.malati && todayState.malati.has(m.id)) return { t:'MALATTIA', c:'#e2574c' };
    if(todayState.schoolMembers.has(m.id)) return { t:'SCUOLA', c:'#ffaa3c' };
    if(todayState.activityMembers.has(m.id)) return { t:todayState.activityMembers.get(m.id), c:'#9d7bff' };
    return { t:'CASA', c:'#7a85a8' };
  }
  switch(m.occupation){
    case 'cabin_crew': return { t:'CASA', c:'#5b6cff' };
    case 'lavoro': return { t:'CASA', c:'#9d7bff' };
    default: return { t:'CASA', c:'#7a85a8' };
  }
}

function renderHomeMembersOnly(){
  const wrap = $('home-members'); if(!wrap) return; wrap.innerHTML='';
  wrap.className='members-grid';
  state.members.forEach(m=>{
    const initial = (m.display_name||'?').charAt(0).toUpperCase();
    const st = memberState(m);
    // sottotitolo: occupazione + età; per chi è in arrivo, countdown/settimana parto
    let sub;
    if(m.is_expected){
      const gw = gravidanzaLabel(m);
      sub = gw || 'in arrivo';
    } else {
      const occ = etichettaOcc(m.occupation);
      const eta = homeBirth[m.id] ? etaLabel(homeBirth[m.id]) : '';
      sub = [occ, eta].filter(Boolean).join(' · ');
    }
    const cell=document.createElement('div');
    cell.className='mcell'+(m.is_expected?' locked':'');
    cell.innerHTML = `<span class="av" style="background:${m.color}">${initial}</span>
      <div class="mcell-txt"><div class="mn">${m.display_name}</div><div class="ms">${sub}</div></div>
      <span class="statepill" style="background:color-mix(in srgb,${st.c} 22%,transparent);color:color-mix(in srgb,${st.c} 55%,black)">${st.t}</span>`;
    wrap.appendChild(cell);
  });
}

// etichetta settimana gravidanza per il membro in arrivo (es. "31+3")
const homeDueDates = {}; // memberId -> due_date (caricata in loadHomeExtras)
const homeBirth = {};    // memberId -> birth_date
function etaLabel(birth){
  const b=new Date(birth+'T12:00:00'), n=new Date();
  let e=n.getFullYear()-b.getFullYear();
  const mm=n.getMonth()-b.getMonth();
  if(mm<0 || (mm===0 && n.getDate()<b.getDate())) e--;
  if(e<0) return '';
  if(e===0){ // meno di un anno: mostra i mesi
    let mesi=(n.getFullYear()-b.getFullYear())*12 + (n.getMonth()-b.getMonth());
    if(n.getDate()<b.getDate()) mesi--;
    return `${Math.max(0,mesi)} mesi`;
  }
  return `${e} anni`;
}
function gravidanzaLabel(m){
  const due = homeDueDates[m.id];
  if(!due) return null;
  const oggi=new Date(); const parto=new Date(due+'T12:00:00');
  const giorniMancanti=Math.round((parto-oggi)/86400000);
  const giorniGravidanza=280-giorniMancanti;
  if(giorniGravidanza<0) return 'in arrivo';
  const sett=Math.floor(giorniGravidanza/7);
  const gg=giorniGravidanza%7;
  const mancano = giorniMancanti>0 ? ` · -${giorniMancanti}gg` : '';
  return `${sett}+${gg} sett.${mancano}`;
}

// blocchi "Prossimi impegni" + "Questo mese"
async function loadHomeExtras(){
  // date nascita + parto per i sottotitoli membri
  const { data: hr } = await sb.from('health_records').select('member_id,due_date,birth_date')
    .in('member_id', state.members.map(m=>m.id));
  (hr||[]).forEach(r=>{
    if(r.due_date) homeDueDates[r.member_id]=r.due_date;
    if(r.birth_date) homeBirth[r.member_id]=r.birth_date;
  });
  renderHomeMembersOnly();
  // prossimi eventi: include anche i multi-giorno ancora in corso (iniziati prima, non finiti)
  const today = new Date().toISOString().slice(0,10);
  const wide = (()=>{ const d=new Date(); d.setDate(d.getDate()-60); return d.toISOString().slice(0,10); })();
  const { data: evsRaw } = await sb.from('events')
    .select('*').eq('household_id', state.household.id)
    .gte('start_at', wide+'T00:00:00').order('start_at');
  // tieni quelli che non sono ancora finiti (oggi <= fine), accorpa i ripetuti (multi-giorno), poi i primi 3
  const seenEv=new Set();
  const evs = (evsRaw||[]).filter(e=>{
    const d1=(e.end_at||'').slice(0,10) || (e.start_at||'').slice(0,10);
    return d1>=today;
  }).filter(e=>{
    const who = e.member_id || (Array.isArray(e.member_ids)?e.member_ids.join(','):'');
    const key = (e.title||'')+'|'+who+'|'+(e.all_day?'1':'0');
    if(seenEv.has(key)) return false;
    seenEv.add(key); return true;
  }).slice(0,3);
  const aw=$('home-agenda');
  if(aw){
    aw.innerHTML='';
    if(!evs || evs.length===0){ aw.innerHTML='<div class="ev-empty">Nessun impegno in programma.</div>'; }
    else evs.forEach(e=>{
      // nome partecipanti: lista se gruppo, singolo altrimenti
      const mids = (Array.isArray(e.member_ids)&&e.member_ids.length) ? e.member_ids : (e.member_id?[e.member_id]:[]);
      let memName='';
      if(mids.length>=2){
        const allIds=state.members.map(m=>m.id);
        const isAll = allIds.length && allIds.every(id=>mids.includes(id));
        memName = isAll ? 'Tutta la famiglia' : mids.map(id=>{const m=state.members.find(x=>x.id===id);return m?m.display_name:'';}).filter(Boolean).join(', ');
      } else if(mids.length===1){
        const m=state.members.find(x=>x.id===mids[0]); memName=m?m.display_name:'';
      }
      // orario inizio + fine (per voli la fine è il CO nella nota)
      let co='';
      if(e.note){ const mm=e.note.match(/CO:\s*([0-9:—]+)/); if(mm) co=mm[1]; }
      let timeHtml;
      if(e.all_day){ timeHtml=`<span class="t1">all-day</span>`; }
      else {
        const startT=(e.start_at||'').slice(11,16);
        let endT=(co&&co!=='—')?co:((e.end_at||'').slice(11,16));
        timeHtml = startT ? `<span class="t1">${startT}</span>${endT?`<span class="t2">${endT}</span>`:''}` : '';
      }
      const col = CAT_COLORS[e.category]||'var(--ink-soft)';
      const row=document.createElement('div'); row.className='ev';
      row.innerHTML=`<span class="time time-range">${timeHtml}</span><span class="dot" style="background:${col}"></span>
        <div><div class="ti${e.sick?' ti-sick':''}">${e.title}</div>${e.sick?'<span class="sick-tag">🤒 Sick</span>':''}<div class="meta">${[memName,e.location].filter(Boolean).join(' · ')}</div></div>`;
      row.onclick=()=>openEventView(e);
      aw.appendChild(row);
    });
  }

  // disponibile: liberi sul conto + nelle buste; i risparmi (Risparmi, Bambini) a parte
  const [{ data: accs }, { data: buds }] = await Promise.all([
    sb.from('accounts').select('id,name,kind,balance').eq('household_id', state.household.id),
    sb.from('budgets').select('balance,account_id').eq('household_id', state.household.id),
  ]);
  const RISP=['Risparmi','Bambini'];
  const rispIds=new Set((accs||[]).filter(a=>a.kind!=='comune' && RISP.includes(a.name)).map(a=>a.id));
  const conto = (accs||[]).filter(a=>!rispIds.has(a.id)).reduce((s,a)=>s+(+a.balance||0),0);
  const inBuste = (buds||[]).filter(b=>!rispIds.has(b.account_id)).reduce((s,b)=>s+(+b.balance||0),0);
  const risparmi = (accs||[]).filter(a=>rispIds.has(a.id)).reduce((s,a)=>s+(+a.balance||0),0)
                 + (buds||[]).filter(b=>rispIds.has(b.account_id)).reduce((s,b)=>s+(+b.balance||0),0);
  const totale = conto + inBuste;
  const mw=$('home-money');
  if(mw){
    mw.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;">
        <div><div class="hc-label">Sul conto</div>
          <div class="hc-value" style="font-family:var(--mono);font-size:20px;font-weight:800;margin-top:3px;">${eur(conto)}</div></div>
        <div style="text-align:right;"><div class="hc-label">Nelle buste</div>
          <div class="hc-value" style="font-family:var(--mono);font-size:20px;font-weight:800;margin-top:3px;">${eur(inBuste)}</div></div>
      </div>
      <div class="hc-total"><span class="hc-label">Totale disponibile</span>
        <span class="hc-value" style="font-family:var(--mono);font-size:20px;font-weight:800;">${eur(totale)}</span></div>
      <div class="hc-total" style="border-top:none;padding-top:4px;margin-top:0;"><span class="hc-label">Risparmi (a parte)</span>
        <span class="hc-value" style="font-family:var(--mono);font-size:15px;font-weight:700;">${eur(risparmi)}</span></div>`;
  }

  // oggi a tavola: pranzo + cena di oggi
  const _n=new Date(); const oggiStr = `${_n.getFullYear()}-${String(_n.getMonth()+1).padStart(2,'0')}-${String(_n.getDate()).padStart(2,'0')}`;
  const { data: meals } = await sb.from('menu_entries').select('meal,dish')
    .eq('household_id', state.household.id).eq('entry_date', oggiStr);
  const mealW=$('home-meals');
  if(mealW){
    const find = k => (meals||[]).find(x=>x.meal===k);
    const pranzo=find('pranzo'), cena=find('cena');
    const rowM = (lbl,e)=>`<div class="meal-row"><span class="meal-lbl">${lbl}</span>`+
      `<span class="meal-dish${e&&e.dish?'':' empty'}">${e&&e.dish?e.dish:'da decidere'}</span></div>`;
    mealW.innerHTML = rowM('Pranzo',pranzo)+rowM('Cena',cena);
  }

  // da pagare: scadenze manuali entro 7 giorni o già scadute
  const in7 = (()=>{ const d=new Date(); d.setDate(d.getDate()+7); return d.toISOString().slice(0,10); })();
  const { data: bills } = await sb.from('recurring_bills').select('name,amount,next_due,auto_debit')
    .eq('household_id', state.household.id).eq('active',true).eq('auto_debit',false)
    .lte('next_due', in7).order('next_due');
  const billW=$('home-bills');
  if(billW){
    if(!bills || bills.length===0){ billW.innerHTML='<div class="ev-empty">Niente da pagare a breve.</div>'; }
    else {
      billW.innerHTML = bills.slice(0,4).map(b=>{
        const d=new Date((b.next_due||'')+'T12:00:00');
        const scaduta = (b.next_due||'') < oggiStr;
        const dd = d.toLocaleDateString('it-IT',{day:'numeric',month:'short'});
        return `<div class="bill-row"><div class="bill-row-l"><div class="hc-value" style="font-weight:700;">${b.name}</div>`+
          `<div class="bill-row-due${scaduta?' late':''}">${scaduta?'⚠️ scaduta · ':''}${dd}</div></div>`+
          `<div class="hc-value" style="font-family:var(--mono);font-weight:800;">${b.amount?eur(b.amount):'—'}</div></div>`;
      }).join('');
    }
  }
}

function etichettaOcc(o){
  const map={nessuna:'—',nido:'Nido',materna:'Materna',elementari:'Elementari',medie:'Medie',lavoro:'Lavoro',cabin_crew:'Cabin crew'};
  return map[o]||o;
}

function refreshPatternToggle(){
  const btn=$('toggle-pattern'); if(!btn) return;
  const on = localStorage.getItem('mags_pattern')==='1';
  btn.textContent = 'Proiezione turni: '+(on?'ATTIVA':'spenta');
  btn.style.color = on ? 'var(--accent)' : '';
  const inp=$('pattern-anchor');
  if(inp && state.me) inp.value = localStorage.getItem('mags_anchor_'+state.me.id)||'';
}
// salva la data ancora del membro loggato e ridisegna
document.addEventListener('change', (e)=>{
  if(e.target && e.target.id==='pattern-anchor'){
    if(!state.me) return;
    const key='mags_anchor_'+state.me.id;
    if(e.target.value) localStorage.setItem(key, e.target.value);
    else localStorage.removeItem(key);
    if(typeof openCalendar==='function') openCalendar();
  }
});

// Impostazioni: elenco di voci (home) e una pagina per ogni gruppo, come in iOS
function settingsPage(name){
  const modal=$('settings-modal'); if(!modal) return;
  let title='Impostazioni';
  modal.querySelectorAll('.set-page').forEach(p=>{
    const on=p.dataset.page===name;
    p.classList.toggle('hidden',!on);
    if(on && p.dataset.title) title=p.dataset.title;
  });
  $('settings-title').textContent=title;
  if(name==='notifiche') renderNotifPrefs();
  $('settings-back').style.visibility = name==='home' ? 'hidden' : 'visible';
  const body=$('settings-body'); if(body) body.scrollTop=0;
}

// scorciatoie dai blocchi home
document.addEventListener('click', (e)=>{
  if(e.target.id==='home-goto-cal'){ document.querySelector('#tabbar .tab[data-v="cal"]').click(); }
  if(e.target.id==='home-goto-soldi'){ document.querySelector('#tabbar .tab[data-v="soldi"]').click(); }
  if(e.target.id==='home-goto-menu'){ document.querySelector('#tabbar .tab[data-v="casa"]').click(); const s=document.querySelector('#casa-subnav .s[data-s="casa-menu"]'); if(s) s.click(); }
  if(e.target.id==='home-goto-bills'){ document.querySelector('#tabbar .tab[data-v="soldi"]').click(); const s=document.querySelector('#soldi-subnav .s[data-s="sol-bol"]'); if(s) s.click(); }
  if(e.target.id==='home-open-settings'){ settingsPage('home'); $('settings-modal').classList.remove('hidden'); refreshPatternToggle(); }
  if(e.target.id==='settings-close'){ $('settings-modal').classList.add('hidden'); }
  if(e.target.id==='settings-back'){ settingsPage('home'); }
  const setRow=e.target.closest&&e.target.closest('[data-setpage]');
  if(setRow){ settingsPage(setRow.dataset.setpage); }
  if(e.target.id==='settings-modal'){ $('settings-modal').classList.add('hidden'); }
  if(e.target.id==='toggle-pattern'){
    const on = localStorage.getItem('mags_pattern')==='1';
    localStorage.setItem('mags_pattern', on?'0':'1');
    refreshPatternToggle();
    if(typeof openCalendar==='function') openCalendar();
  }
});

// ---- navigazione tab principali ----
document.querySelectorAll('#tabbar .tab').forEach(t=>{
  t.addEventListener('click', ()=>{
    document.querySelectorAll('#tabbar .tab').forEach(x=>x.classList.remove('on'));
    t.classList.add('on');
    document.querySelectorAll('#home .view').forEach(v=>v.classList.remove('on'));
    $('v-'+t.dataset.v).classList.add('on');
    // FAB visibile solo nel calendario, sottosezione Agenda
    const inAgenda = $('cal-agenda') && $('cal-agenda').classList.contains('on');
    $('fab-event').classList.toggle('hidden', !(t.dataset.v === 'cal' && inAgenda));
    if(t.dataset.v === 'cal') openCalendar();
    if(t.dataset.v === 'casa') openCasa();
    if(t.dataset.v === 'soldi') openSoldi();
    if(t.dataset.v === 'home') renderHome();
    if(t.dataset.v === 'fam') renderFamiglia();
    window.scrollTo({top:0,behavior:'smooth'});
  });
});

// ---- navigazione sottosezioni Casa ----
document.querySelectorAll('#casa-subnav .s').forEach(s=>{
  s.addEventListener('click', ()=>{
    document.querySelectorAll('#casa-subnav .s').forEach(x=>x.classList.remove('on'));
    s.classList.add('on');
    ['casa-spesa','casa-dispensa','casa-menu'].forEach(id=>$(id).classList.remove('on'));
    $(s.dataset.s).classList.add('on');
    if(s.dataset.s==='casa-dispensa' && typeof openDispensa==='function') openDispensa();
  });
});

// ============================================================
// ============================================================
// LOGOUT
// ============================================================
$('btn-logout').addEventListener('click', async ()=>{
  await offCancellaCopia();
  await sb.auth.signOut();
  location.reload();
});

// Via!
// mostra la versione nell'etichetta (sezione tema)
document.addEventListener('DOMContentLoaded', ()=>{
  const vt=$('version-tag'); if(vt) vt.textContent = 'MAGS · v'+MAGS_CONFIG.APP_VERSION; const vf=$('version-foot'); if(vf) vf.textContent='v'+MAGS_CONFIG.APP_VERSION;
});

applyTheme('aurora','system');  // tema neutro finché non carico il profilo
boot();
// imposta subito la versione se il DOM è già pronto
(()=>{ const vt=$('version-tag'); if(vt) vt.textContent = 'MAGS · v'+MAGS_CONFIG.APP_VERSION; const vf=$('version-foot'); if(vf) vf.textContent='v'+MAGS_CONFIG.APP_VERSION; })();

// ===== NOTIFICHE (Web Push) =====
// Il telefono si iscrive una volta; ogni mattina il server manda l'avviso delle scadenze.
function pushKey(b64){
  const pad='='.repeat((4-b64.length%4)%4);
  const raw=atob((b64+pad).replace(/-/g,'+').replace(/_/g,'/'));
  return Uint8Array.from([...raw].map(c=>c.charCodeAt(0)));
}
async function pushStato(){
  const el=$('push-stato'), btn=$('push-attiva'); if(!el||!btn) return;
  if(!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)){
    btn.disabled=true; el.textContent='Per le notifiche apri MAGS dall\'icona sulla schermata Home (non da Safari).'; return;
  }
  try{
    const reg=await navigator.serviceWorker.ready;
    const sub=await reg.pushManager.getSubscription();
    if(sub && Notification.permission==='granted'){
      btn.textContent='🔔 Notifiche attive ✓ (tocca per riprovare)';
      el.textContent='Attive su questo telefono. Qui sotto scegli quali ricevere.';
    }
  }catch(e){}
}
async function attivaNotifiche(){
  const el=$('push-stato'), btn=$('push-attiva');
  try{
    if(!('serviceWorker' in navigator) || !('PushManager' in window)) { await pushStato(); return; }
    const perm=await Notification.requestPermission();
    if(perm!=='granted'){ el.textContent='Notifiche non permesse. Vai in Settings › Notifications › MAGS e attiva Allow Notifications.'; return; }
    btn.disabled=true; btn.textContent='Attivazione…';
    const reg=await navigator.serviceWorker.ready;
    let sub=await reg.pushManager.getSubscription();
    if(!sub) sub=await reg.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey: pushKey(MAGS_CONFIG.VAPID_PUBLIC_KEY) });
    const j=sub.toJSON();
    const { error } = await sb.from('push_subscriptions').upsert({
      household_id: state.household.id, member_id: state.me ? state.me.id : null, user_id: state.user.id,
      endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth
    }, { onConflict:'endpoint' });
    if(error) throw error;
    await reg.showNotification('MAGS', { body:'Notifiche attive ✓', icon:'icons/icon-192.png' });
    btn.textContent='🔔 Notifiche attive ✓ (tocca per riprovare)';
    el.textContent='Fatto. Qui sotto scegli quali notifiche ricevere.';
  }catch(err){ el.textContent='Errore: '+(err.message||err); btn.textContent='🔔 Attiva notifiche su questo telefono'; }
  btn.disabled=false;
}
document.addEventListener('click', e=>{
  if(e.target.id==='push-attiva') attivaNotifiche();
  if(e.target.id==='home-open-settings') pushStato();
});

// ===== Tocco su una notifica: apre la pagina di cui parla =====
// #ev=<id> evento · #scadenze · #spesa (Apple Pay) · #menu · #cal
async function apriDaNotifica(url){
  const h=decodeURIComponent(String(url||'').split('#')[1]||'');
  if(!h) return;
  try{ history.replaceState(null,'',location.pathname+location.search); }catch(e){}
  if(!state.household) return;
  const tab=v=>{ const t=document.querySelector(`#tabbar .tab[data-v="${v}"]`); if(t) t.click(); };
  const sub=(nav,id)=>{ const el=document.querySelector(`#${nav} .s[data-s="${id}"]`); if(el) el.click(); };
  // chiudi finestre rimaste aperte
  document.querySelectorAll('.modal').forEach(m=>m.classList.add('hidden'));
  try{
    if(h.startsWith('ev=')){
      const { data:ev } = await sb.from('events').select('*').eq('id', h.slice(3)).maybeSingle();
      sub('cal-subnav','cal-agenda');
      if(ev) calApriData=(ev.start_at||'').slice(0,10)||null;
      tab('cal');
      if(ev) openEventView(ev);
    } else if(h==='cal'){
      sub('cal-subnav','cal-agenda'); tab('cal');
    } else if(h==='scadenze'){
      tab('soldi'); sub('soldi-subnav','sol-bol');
    } else if(h==='spesa'){
      tab('soldi'); sub('soldi-subnav','sol-mov');
      // l'ultima spesa Apple Pay ancora da classificare: si apre per scegliere la busta
      const { data } = await sb.from('transactions').select('*').eq('household_id', state.household.id)
        .eq('da_classificare', true).order('created_at',{ascending:false}).limit(1);
      if(data && data.length) openSpesa(data[0]);
    } else if(h==='menu'){
      tab('casa'); sub('casa-subnav','casa-menu');
    }
  }catch(err){ console.warn('apertura da notifica', err); }
}
if('serviceWorker' in navigator){
  navigator.serviceWorker.addEventListener('message', e=>{
    if(e.data && e.data.tipo==='mags-apri') apriDaNotifica(e.data.url);
  });
}

// ===== Impostazioni › Notifiche: quali ricevere (valgono per la persona, su tutti i suoi telefoni) =====
const NOTIF_TIPI=[
  { g:'Appuntamenti' },
  { k:'mese',       t:'Un mese prima',          d:'alle 20' },
  { k:'settimana',  t:'Una settimana prima',    d:'alle 20' },
  { k:'tre_giorni', t:'Tre giorni prima',       d:'alle 20' },
  { k:'sera_prima', t:'Il giorno prima',        d:'alle 20' },
  { k:'due_ore',    t:'2 ore prima' },
  { k:'ora_prima',  t:'1 ora prima' },
  { g:'Altri avvisi' },
  { k:'lavoro_90',  t:'Turni di lavoro',        d:'1h30 prima del check-in' },
  { k:'sacco',      t:'Pranzo al sacco',        d:'la sera prima di un volo, alle 20' },
  { k:'orari',      t:'Scuola e attività',      d:'30 minuti prima (scuola anche all\'uscita)' },
  { k:'scadenze',   t:'Scadenze',               d:'ogni mattina alle 8: oggi, domani e tra 3 giorni' },
  { k:'applepay',   t:'Spese Apple Pay',        d:'a ogni pagamento' },
];
let notifOff=[];
async function renderNotifPrefs(){
  const w=$('notif-prefs'); if(!w) return;
  if(!state.me){ w.innerHTML='<p class="placeholder-text" style="font-size:11px;">Per scegliere le notifiche il tuo account deve essere collegato a un membro della famiglia.</p>'; return; }
  const { data } = await sb.from('notify_prefs').select('off').eq('member_id', state.me.id).maybeSingle();
  notifOff = (data && data.off) || [];
  let html=`<p class="placeholder-text" style="font-size:11px;margin:0 2px;">Valgono per ${state.me.display_name||'te'} su tutti i tuoi telefoni.</p>`;
  let open=false;
  NOTIF_TIPI.forEach(x=>{
    if(x.g){ if(open) html+='</div>'; html+=`<div class="np-group">${x.g}</div><div class="card" style="padding:2px 14px;">`; open=true; return; }
    html+=`<label class="np-row"><span>${x.t}${x.d?`<small>${x.d}</small>`:''}</span>
      <span class="sw"><input type="checkbox" data-np="${x.k}" ${notifOff.includes(x.k)?'':'checked'}><span></span></span></label>`;
  });
  if(open) html+='</div>';
  w.innerHTML=html;
}
document.addEventListener('change', async e=>{
  const k=e.target && e.target.dataset && e.target.dataset.np; if(!k || !state.me) return;
  const on=e.target.checked;
  notifOff = on ? notifOff.filter(x=>x!==k) : [...new Set([...notifOff, k])];
  const { error } = await sb.from('notify_prefs').upsert({ member_id: state.me.id, off: notifOff, updated_at: new Date().toISOString() }, { onConflict:'member_id' });
  if(error){ e.target.checked=!on; alert('Non salvato: '+error.message); }
});
