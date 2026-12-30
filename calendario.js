// ============================================================
// MAGS — Sezione Calendario
// ============================================================
// CALENDARIO
// ============================================================
const MONTHS_IT = ['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'];
const DOW_IT = ['Lu','Ma','Me','Gi','Ve','Sa','Do'];

function pad(n){ return String(n).padStart(2,'0'); }
function ymd(y,m,d){ return `${y}-${pad(m+1)}-${pad(d)}`; }
function todayYmd(){ const n=new Date(); return ymd(n.getFullYear(), n.getMonth(), n.getDate()); }

let calApriData = null; // giorno da mostrare quando si arriva da una notifica
async function openCalendar(){
  // torna sempre a oggi quando si apre il calendario (o al giorno della notifica)
  state.cal.selDate = calApriData || todayYmd(); calApriData = null;
  state.cal.weekStart = mondayOf(state.cal.selDate);
  if(!state.cal.view) state.cal.view = 'settimana';
  renderCalFilter();
  applyCalView();
}

// applica la vista corrente (mese/settimana/giorno)
async function applyCalView(){
  const v = state.cal.view;
  // toggle pulsanti
  document.querySelectorAll('#cal-viewseg .vseg-opt').forEach(b=>b.classList.toggle('on', b.dataset.view===v));
  // mostra/nascondi contenitori
  $('cal-week').classList.toggle('hidden', v!=='settimana');
  $('cal-month').classList.toggle('hidden', v!=='mese');
  if(v==='mese'){
    await loadMonthEventsCal();
    renderMonth();
  } else if(v==='settimana'){
    await loadWeekEvents();
    renderWeek();
  } else { // giorno
    await loadWeekEvents();
    const sel=new Date(state.cal.selDate+'T12:00:00');
    $('cal-title').innerHTML = `${MONTHS_IT[sel.getMonth()].charAt(0).toUpperCase()+MONTHS_IT[sel.getMonth()].slice(1)} <span class="nm">${sel.getFullYear()}</span>`;
    const lbl = sel.toLocaleDateString('it-IT',{weekday:'long',day:'numeric',month:'long'});
    $('cal-weeklabel').textContent = lbl.charAt(0).toUpperCase()+lbl.slice(1);
  }
  renderDayAgenda();
}

// carica eventi del mese (per la vista mese)
let calSchedules = []; // orari ricorrenti (per bordo scuola nel mese)
let calExceptions = []; // vacanze/feste/assenze (sospendono la scuola)
async function loadMonthEventsCal(){
  const sel = new Date(state.cal.selDate+'T12:00:00');
  const y=sel.getFullYear(), mo=sel.getMonth();
  const start = `${y}-${pad(mo+1)}-01`;
  const endDate = new Date(y, mo+1, 1);
  const end = `${endDate.getFullYear()}-${pad(endDate.getMonth()+1)}-01`;
  const wide = addDays(start, -60);
  const memberIds = state.members.map(m=>m.id);
  const [{ data }, { data: sch }, { data: exc }] = await Promise.all([
    sb.from('events').select('*').eq('household_id', state.household.id)
      .gte('start_at', wide+'T00:00:00').lt('start_at', end+'T00:00:00').order('start_at'),
    sb.from('member_schedules').select('weekday,label,active,member_id,kind,start_date,end_date,start_time,end_time').in('member_id', memberIds).eq('active', true),
    sb.from('schedule_exceptions').select('*').in('member_id', memberIds),
  ]);
  // tieni solo eventi che toccano il mese [start, end)
  state.cal.events = (data||[]).filter(e=>{
    const d0=(e.start_at||'').slice(0,10);
    const d1=(e.end_at||'').slice(0,10) || d0;
    return d0 < end && d1 >= start;
  });
  patternAnchors = {};
  calSchedules = sch||[];
  calExceptions = exc||[];
}

// orari ricorrenti + eccezioni (servono anche alla vista settimana e al dettaglio del giorno)
async function loadSchedulesCal(){
  const memberIds = state.members.map(m=>m.id);
  const [{ data: sch }, { data: exc }] = await Promise.all([
    sb.from('member_schedules').select('weekday,label,active,member_id,kind,start_date,end_date,start_time,end_time').in('member_id', memberIds).eq('active', true),
    sb.from('schedule_exceptions').select('*').in('member_id', memberIds),
  ]);
  calSchedules = sch||[]; calExceptions = exc||[];
}

// iniziale di un membro
function memberInitial(memberId){
  const m = state.members.find(x=>x.id===memberId);
  return (m?.display_name||'?').charAt(0).toUpperCase();
}
// colore sfondo per il lavoro (duty_type)
function hexA(hex, a){
  if(!hex || hex[0]!=='#') return hex;
  const h=hex.replace('#',''); const f=h.length===3?h.split('').map(c=>c+c).join(''):h;
  const r=parseInt(f.slice(0,2),16), g=parseInt(f.slice(2,4),16), b=parseInt(f.slice(4,6),16);
  return `rgba(${r},${g},${b},${a})`;
}
const DUTY_BG = {
  early:        'rgba(56,130,246,.34)',
  late:         'rgba(255,140,26,.34)',
  standby_early:'rgba(56,130,246,.34)',
  standby_late: 'rgba(255,140,26,.34)',
  standby:      'rgba(255,170,60,.22)',
  ferie:        'rgba(34,184,166,.24)',
  off:          'rgba(120,210,150,.13)',
  sick:         'rgba(224,37,47,.2)',
};
// colori pieni per la barra superiore del giorno
const COL_BLU='#3882f6', COL_ARANCIO='#ff8c1a', COL_FUCSIA='#dc3ca0', COL_VERDE='#3cbf6a', COL_ROSSO='#e0252f';
const DUTY_BAR = {
  early:        COL_BLU,
  late:         COL_ARANCIO,
  standby_early:COL_BLU,
  standby_late: COL_ARANCIO,
  standby:      COL_ARANCIO,
  ferie:        COL_VERDE,
  off:          COL_VERDE,
  sick:         COL_ROSSO, // malattia (Sick)
};
// pallini SOLO per eventi non-lavoro (appuntamenti, visite, famiglia)
// lista dei membri di un evento (member_ids se c'è, altrimenti member_id singolo)
function eventMembers(e){
  if(Array.isArray(e.member_ids) && e.member_ids.length) return e.member_ids;
  if(e.member_id) return [e.member_id];
  return [];
}
function isChild(m){
  // bambino o neonato = figlio; altrimenti adulto
  if(!m) return false;
  if(m.member_type==='bambino' || m.member_type==='neonato' || m.is_expected) return true;
  return false;
}
// icona famiglia monocromatica (grigio scuro)
const FAMILY_ICON = `<svg viewBox="0 0 24 16" width="17" height="11" aria-label="Famiglia"><g fill="#4a4f5c"><circle cx="5" cy="3.2" r="2.6"/><circle cx="19" cy="3.2" r="2.6"/><circle cx="12" cy="6.4" r="2.1"/><path d="M0.6 15.5c0-3.6 2-6.2 4.4-6.2s4.4 2.6 4.4 6.2z"/><path d="M14.6 15.5c0-3.6 2-6.2 4.4-6.2s4.4 2.6 4.4 6.2z"/><path d="M8.6 15.5c0-2.9 1.5-4.9 3.4-4.9s3.4 2 3.4 4.9z"/></g></svg>`;
function memberColor(id){ const m=state.members.find(x=>x.id===id); return (m&&m.color)||'var(--ink-soft)'; }
function isWholeFamily(e){
  const mids=eventMembers(e);
  if(e.category==='famiglia') return true;
  const all=state.members.filter(m=>!m.is_expected).map(m=>m.id);
  return all.length>1 && all.every(id=>mids.includes(id));
}
// posizione di una persona nell'ordine M A G S (chi non c'è va dopo)
function ordineMags(id){ const i='MAGS'.indexOf(memberInitial(id)); return i<0 ? 4 : i; }
// gettone di un evento: icona famiglia, oppure le iniziali affiancate con il colore di ognuno
function eventChip(e){
  if(isWholeFamily(e)) return `<span class="daychip fam">${FAMILY_ICON}</span>`;
  const mids=[...eventMembers(e)].sort((a,b)=>ordineMags(a)-ordineMags(b));
  if(!mids.length) return `<span class="daychip" style="background:var(--ink-soft)">·</span>`;
  const ini=mids.map(id=>`<b style="background:${memberColor(id)}">${memberInitial(id)}</b>`).join('');
  return `<span class="daychip grp">${ini}</span>`;
}
function dayChips(evs, max){
  const chips = evs.filter(e=>e.category!=='lavoro').map(eventChip);
  if(chips.length<=max) return chips.join('');
  return chips.slice(0,max-1).join('') + `<span class="daychip more">+${chips.length-(max-1)}</span>`;
}

// il turno di lavoro di un membro in un dato giorno (duty_type)
function dutyOfMemberOn(memberId, dateStr){
  const ev = state.cal.events.find(e=>e.category==='lavoro' && e.member_id===memberId && (e.start_at||'').slice(0,10)===dateStr);
  if(ev && ev.sick) return 'sick';
  if(ev) return ev.duty_type||'duty';
  // se non c'è un evento reale, prova la proiezione del pattern (se attiva)
  if(patternEnabled()) return projectedDuty(memberId, dateStr);
  return null;
}

// --- PROIEZIONE PATTERN ROSTER (beta) ---
// ciclo fisso: 5 early, 3 off, 5 late, 3 off = 16 giorni
const CYCLE = ['early','early','early','early','early','off','off','off','late','late','late','late','late','off','off','off'];
const CYCLE_LEN = CYCLE.length;
function patternEnabled(){ return localStorage.getItem('mags_pattern')==='1'; }

// cache dell'ancora per membro: {memberId: {anchorDate, anchorIndex}}
let patternAnchors = {};
function computeAnchor(memberId){
  // prendi tutti gli eventi lavoro reali (con duty early/late/off) del membro, ordinati
  const evs = state.cal.events
    .filter(e=>e.category==='lavoro' && e.member_id===memberId && e.source==='roster' && ['early','late','off'].includes(e.duty_type))
    .map(e=>({ d:(e.start_at||'').slice(0,10), t:e.duty_type }))
    .sort((a,b)=>a.d<b.d?-1:1);
  if(!evs.length) return null;
  // trova un "early" che inizia un blocco (il giorno prima non è early) → posizione 0 del ciclo
  for(let i=0;i<evs.length;i++){
    if(evs[i].t==='early'){
      const prev = evs[i-1];
      const isBlockStart = !prev || prev.t!=='early' || daysBetween(prev.d, evs[i].d)>1;
      if(isBlockStart) return { anchorDate: evs[i].d, anchorIndex: 0 };
    }
  }
  // fallback: usa il primo evento e allinea per tipo
  const first=evs[0];
  const idx = first.t==='early'?0 : first.t==='late'?8 : 5;
  return { anchorDate:first.d, anchorIndex:idx };
}
function daysBetween(a,b){
  return Math.round((new Date(b+'T12:00:00') - new Date(a+'T12:00:00'))/86400000);
}
function projectedDuty(memberId, dateStr){
  // ancora manuale PER PERSONA (solo chi l'ha impostata viene proiettato)
  const manual = localStorage.getItem('mags_anchor_'+memberId);
  if(manual){
    const delta = daysBetween(manual, dateStr);
    let pos = delta % CYCLE_LEN; if(pos<0) pos += CYCLE_LEN;
    return CYCLE[pos];
  }
  // nessuna ancora per questo membro → nessuna proiezione
  return null;
}
// il mio turno (compatibilità con vista settimana)
function myDutyOn(dateStr){ return state.me ? dutyOfMemberOn(state.me.id, dateStr) : null; }

// assegna i membri ai 4 lati: adulti(lavoro) sx/dx, bambini(scuola) basso/alto
// ordine MAGS già applicato a state.members
function sideAssignments(){
  const lavoratori = state.members.filter(m=>!m.is_expected && (m.occupation==='cabin_crew'||m.occupation==='lavoro'));
  const altri = state.members.filter(m=> !lavoratori.includes(m));
  // se non identifico i lavoratori per occupazione, uso i primi due adulti
  let adulti = lavoratori.length? lavoratori : state.members.filter(m=>m.member_type==='adulto');
  const bimbi = state.members.filter(m=> !adulti.includes(m));
  return {
    left:  adulti[0]||null,   // Marius
    right: adulti[1]||null,   // Giada
    bottom: bimbi[0]||null,   // Alice
    top:   bimbi[1]||null,    // Samuel
  };
}

// --- BORDI DEL GIORNO ---
// turno di un adulto: { colors:[...], dashed } (riserva a casa = verde tratteggiato)
function dutyEventOf(memberId, dateStr){
  return state.cal.events.find(e=>e.category==='lavoro' && e.member_id===memberId && (e.start_at||'').slice(0,10)===dateStr);
}
function malatoIl(memberId, dateStr){ return eccezioniDi(memberId, dateStr).some(x=>x.motivo==='malattia'); }
function adultBar(memberId, dateStr){
  if(malatoIl(memberId, dateStr) || dutyOfMemberOn(memberId, dateStr)==='sick') return { colors:[COL_ROSSO], dashed:false };
  return conViaggio(memberId, dateStr, turnoBar(memberId, dateStr));
}
function turnoBar(memberId, dateStr){
  const ev=dutyEventOf(memberId, dateStr);
  // riserva a casa: tratteggio verde + blu (mattina) o verde + arancione (pomeriggio)
  if(ev && !ev.sick && /standby casa/i.test(ev.note||'')){
    const tardi = ev.duty_type==='standby_late' || (!ev.all_day && (ev.start_at||'').slice(11,16) >= '10:00');
    return { colors:[COL_VERDE, tardi ? COL_ARANCIO : COL_BLU], dashed:true };
  }
  const dt=dutyOfMemberOn(memberId, dateStr);
  if(dt && DUTY_BAR[dt]) return { colors:[DUTY_BAR[dt]], dashed:false };
  return null;
}
function isWeekend(dateStr){ const d=new Date(dateStr+'T12:00:00').getDay(); return d===0||d===6; }
function isSchoolSched(s){ return /scuola|infanzia|nido|elem|medie/i.test((s.label||'')+' '+(s.kind||'')); }
// fucsia solo per le attività segnate come "Speciale" (il nuoto segue l'orario come la ginnastica)
function isSpecialSched(s){ return s.kind==='speciale'; }
// viaggio / vacanza fuori casa di più giorni, per chi parte: 'tutto' il giorno, 'parte' (via dalla
// partenza in poi) o 'torna' (via fino al rientro). Partenza prima delle 10 o rientro dopo le 18 = tutto il giorno
function viaggioIl(memberId, dateStr){
  const tipi=state.cal.events.filter(e=>{
    if(e.category!=='viaggio' || !piuGiorni(e)) return false;
    if(dateStr<evGiorno(e.start_at) || dateStr>evGiorno(e.end_at)) return false;
    return isWholeFamily(e) || eventMembers(e).includes(memberId);
  }).map(e=>{
    if(dateStr===evGiorno(e.start_at) && !e.all_day && e.start_at.slice(11,16)>='10:00') return 'parte';
    const rientro=oraRientro(e);
    if(dateStr===evGiorno(e.end_at) && rientro && rientro<='18:00') return 'torna';
    return 'tutto';
  });
  if(!tipi.length) return null;
  return tipi.every(t=>t===tipi[0]) ? tipi[0] : 'tutto';
}
// bordo di un giorno di viaggio: fucsia, o metà fucsia e metà col colore che il giorno avrebbe avuto
function conViaggio(memberId, dateStr, base){
  const v=viaggioIl(memberId, dateStr);
  if(!v) return base;
  // riserva a casa: il colore del turno è il secondo del tratteggio
  const cols=!base ? [] : base.dashed ? base.colors.slice(-1) : base.colors;
  if(v==='tutto' || !cols.length) return { colors:[COL_FUCSIA], dashed:false };
  return { colors: v==='parte' ? [cols[0], COL_FUCSIA] : [COL_FUCSIA, cols[cols.length-1]], dashed:false };
}
// attività ricorrenti di un membro in un giorno (rispetta date di inizio/fine e vacanze)
function schedulesOn(memberId, dateStr, excs){
  const wd=(()=>{ let x=new Date(dateStr+'T12:00:00').getDay(); return x===0?7:x; })();
  const list=(calSchedules||[]).filter(s=> s.member_id===memberId && s.weekday===wd
    && !(s.start_date && dateStr < s.start_date) && !(s.end_date && dateStr > s.end_date));
  // vacanze, malattia, entrate e uscite diverse (impegni.js)
  return applicaEccezioni(list, excs||calExceptions, memberId, dateStr)
    .sort((a,b)=>(a.start_time||'').localeCompare(b.start_time||''));
}
// bambini: mattina (scuola/nido) blu, pomeriggio arancione (anche nuoto), viaggi e speciali fucsia; a casa (weekend, vacanze) verde
function kidBar(memberId, dateStr){
  if(malatoIl(memberId, dateStr)) return { colors:[COL_ROSSO], dashed:false };
  return conViaggio(memberId, dateStr, orariBar(memberId, dateStr));
}
function orariBar(memberId, dateStr){
  const list=schedulesOn(memberId, dateStr);
  const cols=[];
  list.forEach(s=>{
    let c;
    if(isSpecialSched(s)) c=COL_FUCSIA;
    else c = ((s.start_time||'09:00') < '13:00') ? COL_BLU : COL_ARANCIO;
    if(!cols.includes(c)) cols.push(c);
  });
  if(cols.length) return { colors:cols.slice(0,2), dashed:false };
  // niente scuola né attività = a casa (weekend, vacanze, o non va ancora al nido)
  return { colors:[COL_VERDE], dashed:false };
}
// HTML dei 4 bordi (sinistra Marius, destra Giada, sotto Alice, sopra Samuel)
function sideBarsHtml(dateStr){
  const sides=sideAssignments();
  const out=[];
  const bar=(pos, b)=>{
    if(!b) return;
    const vert = (pos==='l'||pos==='r');
    const dir = vert ? 'to bottom' : 'to right';
    let bg;
    if(b.dashed && b.colors.length>1) bg=`repeating-linear-gradient(${dir}, ${b.colors[0]} 0 5px, ${b.colors[1]} 5px 10px)`;
    else if(b.dashed) bg=`repeating-linear-gradient(${dir}, ${b.colors[0]} 0 4px, transparent 4px 7px)`;
    else if(b.colors.length>1) bg=`linear-gradient(${dir}, ${b.colors[0]} 50%, ${b.colors[1]} 50%)`;
    else bg=b.colors[0];
    out.push(`<i class="sbar ${pos}" style="background:${bg}"></i>`);
  };
  if(sides.left) bar('l', adultBar(sides.left.id, dateStr));
  if(sides.right) bar('r', adultBar(sides.right.id, dateStr));
  if(sides.bottom) bar('b', kidBar(sides.bottom.id, dateStr));
  if(sides.top) bar('t', kidBar(sides.top.id, dateStr));
  return out.join('');
}

function renderMonth(){
  const sel = new Date(state.cal.selDate+'T12:00:00');
  const y=sel.getFullYear(), mo=sel.getMonth();
  $('cal-title').innerHTML = `${MONTHS_IT[mo].charAt(0).toUpperCase()+MONTHS_IT[mo].slice(1)} <span class="nm">${y}</span>`;
  $('cal-weeklabel').textContent = `${MONTHS_IT[mo].charAt(0).toUpperCase()+MONTHS_IT[mo].slice(1)} ${y}`;

  const grid=$('cal-month'); grid.innerHTML='';
  DOW_IT.forEach(d=>{ const e=document.createElement('div'); e.className='mg-dow'; e.textContent=d; grid.appendChild(e); });
  const first=new Date(y,mo,1);
  let startDow=first.getDay(); startDow=(startDow===0)?6:startDow-1;
  const daysInMonth=new Date(y,mo+1,0).getDate();
  for(let i=0;i<startDow;i++){ const e=document.createElement('div'); e.className='mg-cell empty'; grid.appendChild(e); }
  for(let d=1; d<=daysInMonth; d++){
    const dateStr=ymd(y,mo,d);
    const cell=document.createElement('div'); cell.className='mg-cell';
    if(dateStr===todayYmd()) cell.classList.add('today');
    if(dateStr===state.cal.selDate) cell.classList.add('sel');
    const evs=eventsForDay(dateStr);
    const bars = cell.classList.contains('sel') && !suPc() ? '' : sideBarsHtml(dateStr);
    cell.innerHTML=`${bars}<span class="mg-n">${d}</span><span class="mg-chips">${dayChips(evs,4)}</span>${pcImpegni(dateStr,evs,4)}`;
    cell.onclick=()=>{ state.cal.selDate=dateStr; renderMonth(); renderDayAgenda(); };
    grid.appendChild(cell);
  }
}

// lunedì della settimana che contiene dateStr
function mondayOf(dateStr){
  const d = new Date(dateStr+'T12:00:00');
  let dow = d.getDay(); dow = (dow===0)?6:dow-1; // lun=0
  d.setDate(d.getDate()-dow);
  return ymd(d.getFullYear(), d.getMonth(), d.getDate());
}
function addDays(dateStr, n){
  const d=new Date(dateStr+'T12:00:00'); d.setDate(d.getDate()+n);
  return ymd(d.getFullYear(), d.getMonth(), d.getDate());
}

function renderCalFilter(){
  const wrap=$('cal-filter'); wrap.innerHTML='';
  const mk=(id,label)=>{
    const p=document.createElement('div');
    p.className='fpill'+(state.cal.filterMember===id?' on':'');
    p.textContent=label;
    p.onclick=()=>{
      state.cal.filterMember=id; renderCalFilter();
      if(state.cal.view==='mese') renderMonth(); else if(state.cal.view==='settimana') renderWeek();
      renderDayAgenda();
      // chiudi la popup dopo la scelta
      $('cal-filter').classList.add('hidden');
      const fb=$('cal-filter-btn'); if(fb) fb.classList.toggle('on', id!=='all');
    };
    wrap.appendChild(p);
  };
  mk('all','Tutti');
  state.members.forEach(m=> mk(m.id, m.display_name));

  // legenda persone (iniziale + colore persona)
  const lp=$('cal-legend-people');
  if(lp){
    lp.innerHTML = state.members.map(m=>`<span><b class="lp-ini" style="background:${m.color}">${(m.display_name||'?').charAt(0).toUpperCase()}</b>${m.display_name}</span>`).join('');
  }
}

async function loadWeekEvents(){
  const start = state.cal.weekStart;
  const end = addDays(start, 7);
  // allarga indietro di 60 giorni per catturare eventi multi-giorno iniziati prima
  const wide = addDays(start, -60);
  const { data, error } = await sb.from('events')
    .select('*')
    .eq('household_id', state.household.id)
    .gte('start_at', wide+'T00:00:00')
    .lt('start_at', end+'T00:00:00')
    .order('start_at');
  if(error){ console.error(error); state.cal.events=[]; return; }
  await loadSchedulesCal();
  // tieni solo eventi che toccano la settimana [start, end)
  state.cal.events = (data||[]).filter(e=>{
    const d0=(e.start_at||'').slice(0,10);
    const d1=(e.end_at||'').slice(0,10) || d0;
    return d0 < end && d1 >= start;
  });
  patternAnchors = {};
}

function eventsForDay(dateStr, evs, fm){
  fm = fm || state.cal.filterMember;
  return (evs||state.cal.events).filter(e=>{
    const d0 = (e.start_at||'').slice(0,10);
    const d1 = (e.end_at||'').slice(0,10);
    // evento multi-giorno: copre l'intervallo [d0, d1]
    const inRange = d1 && d1>d0 ? (dateStr>=d0 && dateStr<=d1) : (d0===dateStr);
    if(!inRange) return false;
    if(fm!=='all'){
      const mids = eventMembers(e);
      if(!mids.includes(fm)) return false;
    }
    return true;
  }).sort((a,b)=> (a.start_at||'').localeCompare(b.start_at||''));
}

function renderWeek(){
  const start = state.cal.weekStart;
  const startObj = new Date(start+'T12:00:00');
  const endObj = new Date(addDays(start,6)+'T12:00:00');
  // etichetta intervallo + titolo mese
  const mese = MONTHS_IT[startObj.getMonth()];
  $('cal-title').innerHTML = `${mese.charAt(0).toUpperCase()+mese.slice(1)} <span class="nm">${startObj.getFullYear()}</span>`;
  const sameMonth = startObj.getMonth()===endObj.getMonth();
  $('cal-weeklabel').textContent = sameMonth
    ? `${startObj.getDate()}–${endObj.getDate()} ${MONTHS_IT[startObj.getMonth()].slice(0,3)}`
    : `${startObj.getDate()} ${MONTHS_IT[startObj.getMonth()].slice(0,3)} – ${endObj.getDate()} ${MONTHS_IT[endObj.getMonth()].slice(0,3)}`;

  const wrap=$('cal-week'); wrap.innerHTML='';
  for(let i=0;i<7;i++){
    const dateStr = addDays(start, i);
    const d = new Date(dateStr+'T12:00:00');
    const cell=document.createElement('div'); cell.className='wday';
    if(dateStr===state.cal.selDate) cell.classList.add('sel');
    const evs=eventsForDay(dateStr);
    const bars = dateStr===state.cal.selDate && !suPc() ? '' : sideBarsHtml(dateStr);
    cell.innerHTML=`${bars}<span class="wn">${DOW_IT[i]}</span><span class="wd">${d.getDate()}</span><span class="wpips">${dayChips(evs,2)}</span>${pcImpegni(dateStr,evs,9)}`;
    cell.onclick=()=>{ state.cal.selDate=dateStr; renderWeek(); renderDayAgenda(); };
    wrap.appendChild(cell);
  }
}

// impegni di un giorno, uguali per tutti: iniziale della persona, cosa deve fare, orario
// (usata dal Calendario e dalla pagina Oggi, che passa i suoi eventi in evs)
function vociDelGiorno(sel, evs, fm){
  const voci=[]; // { ora, html, apri }
  state.members.forEach(m=>{
    if(fm!=='all' && fm!==m.id) return;
    const chip=`<span class="daychip grp"><b style="background:${memberColor(m.id)}">${memberInitial(m.id)}</b></span>`;
    // toccando la riga si segna malattia, assenza, entrata o uscita diversa
    const tap=(x,t,ora)=>voci.push({ malato:!!x&&x.motivo==='malattia', chi:ordineMags(m.id), ora:ora||'', html:`${chip}<span class="gi-t">${escapeHtml(t)}</span>`, apri:()=>{
      // nata da un appuntamento: si cambia dalla sua scheda
      const ev=x&&x.event_id && (evs||state.cal.events).find(e=>e.id===x.event_id);
      if(ev) openEventView(ev); else openAssenza(m.id, sel);
    } });
    const xs=eccezioniDi(m.id, sel);
    const tutto=xs.find(x=>x.motivo==='malattia') || xs.find(x=>!excParziale(x) && !x.attivita);
    if(tutto){
      if(tutto.kind==='assenza') tap(tutto, excTesto(tutto));
      else voci.push({ chi:ordineMags(m.id), ora:'', html:`${chip}<span class="gi-t">${escapeHtml(excTesto(tutto))}</span>` });
      return;
    }
    xs.filter(x=>!excParziale(x)).forEach(x=>tap(x, excTesto(x)));
    schedulesOn(m.id, sel).forEach(s=>{
      const ini=(s.start_time||'').slice(0,5);
      const t=ini+(s.end_time?'–'+s.end_time.slice(0,5):'');
      const x=xs.find(y=>excParziale(y) && excVale(y,s));
      const nota=[s.tardi?'entra tardi':'', s.prima?'esce prima':''].filter(Boolean).join(', ');
      tap(x, `${s.label||'Attività'}${t?' '+t:''}${nota?' · '+nota:''}`, ini);
    });
  });
  eventsForDay(sel, evs, fm).forEach(e=>{
    // turni da roster: check-in e check-out sono nella nota
    const cc=(e.note||'').match(/CI:\s*([0-9:—]+)\s+CO:\s*([0-9:—]+)/);
    const ini=(e.start_at||'').slice(11,16), fine=(e.end_at||'').slice(11,16);
    const iniziaPrima=(e.start_at||'').slice(0,10)<sel;
    // viaggio di più giorni: l'ora di partenza solo il primo giorno, quella di rientro solo l'ultimo
    const viaggio = !iniziaPrima ? (e.all_day?'':'dalle '+ini)
      : sel===(e.end_at||'').slice(0,10) && oraRientro(e) ? 'fino alle '+oraRientro(e) : '';
    const t = cc ? `CI ${cc[1]} · CO ${cc[2]}` : piuGiorni(e) ? viaggio : e.all_day ? '' : ini+(fine&&fine!==ini?'–'+fine:'');
    // più persone: conta la prima nell'ordine; tutta la famiglia in fondo
    const chi = isWholeFamily(e) ? 9 : Math.min(8, ...eventMembers(e).map(ordineMags));
    voci.push({ malato:!!e.sick||e.duty_type==='sick', chi, ora: e.all_day||iniziaPrima ? '' : ini,
      html:`${eventChip(e)}<span class="gi-t"><span class="${e.sick?'ti-sick':''}">${escapeHtml(e.title)}</span>${t?` <span class="gi-o">${escapeHtml(t)}</span>`:''}${e.sick?' <span class="sick-tag">🤒 Sick</span>':''}</span>${e.location?`<span class="gi-l">${escapeHtml(e.location)}</span>`:''}`,
      apri:()=>openEventView(e) });
  });
  // per persona (M A G S); per ognuno prima le cose di tutto il giorno, poi in ordine di orario
  return voci.sort((a,b)=>a.chi-b.chi || a.ora.localeCompare(b.ora));
}
// prefisso: testo davanti all'iniziale (es. "Domani")
function listaImpegni(voci){
  const lista=document.createElement('div'); lista.className='gi-list';
  voci.forEach(v=>{
    const el=document.createElement('div'); el.className='gi'+(v.apri?' gi-tap':'')+(v.malato?' gi-malato':'');
    el.innerHTML=(v.prefisso?`<span class="gi-p">${v.prefisso}</span>`:'')+v.html+(v.apri?'<span class="gi-f">›</span>':'');
    if(v.apri) el.onclick=v.apri;
    lista.appendChild(el);
  });
  return lista;
}

function renderDayAgenda(){
  const sel = state.cal.selDate;
  const dObj = new Date(sel+'T12:00:00');
  const label = dObj.toLocaleDateString('it-IT',{weekday:'long',day:'numeric',month:'long'});
  $('cal-daytitle').textContent = label.charAt(0).toUpperCase()+label.slice(1);

  const wrap=$('cal-events'); wrap.innerHTML='';
  const voci=vociDelGiorno(sel, null, state.cal.filterMember);
  if(!voci.length){ wrap.innerHTML='<div class="ev-empty">Nessun appuntamento. Tocca + per aggiungerne uno.</div>'; return; }
  wrap.appendChild(listaImpegni(voci));
}

// nav settimane
function calNavigate(dir){
  const v = state.cal.view;
  if(v==='mese'){
    const sel=new Date(state.cal.selDate+'T12:00:00');
    const giorno=sel.getDate(); sel.setDate(1); sel.setMonth(sel.getMonth()+dir);
    state.cal.selDate = ymd(sel.getFullYear(), sel.getMonth(), Math.min(giorno, new Date(sel.getFullYear(),sel.getMonth()+1,0).getDate()));
  } else if(v==='settimana'){
    state.cal.weekStart = addDays(state.cal.weekStart, dir*7);
    state.cal.selDate = state.cal.weekStart;
  } else { // giorno
    state.cal.selDate = addDays(state.cal.selDate, dir);
    state.cal.weekStart = mondayOf(state.cal.selDate);
  }
  applyCalView();
}
$('cal-prev').addEventListener('click', ()=>calNavigate(-1));
$('cal-next').addEventListener('click', ()=>calNavigate(1));
// swipe a destra/sinistra sul mese o sulla settimana: uno per volta
['cal-month','cal-week'].forEach(id=>{
  const el=$(id); if(!el) return;
  let x0=null, y0=null;
  el.addEventListener('touchstart', e=>{ const t=e.touches[0]; x0=t.clientX; y0=t.clientY; }, { passive:true });
  el.addEventListener('touchend', e=>{
    if(x0===null) return;
    const t=e.changedTouches[0]; const dx=t.clientX-x0, dy=t.clientY-y0; x0=null;
    if(Math.abs(dx)>50 && Math.abs(dx)>Math.abs(dy)*1.5) calNavigate(dx<0 ? 1 : -1);
  }, { passive:true });
});

// selettore vista
document.querySelectorAll('#cal-viewseg .vseg-opt').forEach(b=>{
  b.addEventListener('click', ()=>{
    state.cal.view = b.dataset.view;
    if(state.cal.view==='settimana') state.cal.weekStart = mondayOf(state.cal.selDate);
    applyCalView();
  });
});

// toggle filtro persona a comparsa
(function(){
  const fb=document.getElementById('cal-filter-btn');
  if(fb) fb.addEventListener('click', ()=>{
    const pop=document.getElementById('cal-filter');
    if(pop) pop.classList.toggle('hidden');
  });
})();

// ---- modal evento ----
let editingEventId = null;
let editingEvent = null;

$('fab-event').addEventListener('click', ()=> openEventModal(null));

function openEventModal(ev){
  editingEventId = ev ? ev.id : null;
  editingEvent = ev || null;
  $('event-modal-title').textContent = ev ? 'Modifica evento' : 'Nuovo evento';
  // chip membri (selezione multipla)
  const mp=$('ev-members'); mp.innerHTML='';
  const preselected = ev ? eventMembers(ev) : [];
  state.members.forEach(m=>{
    const initial=(m.display_name||'?').charAt(0).toUpperCase();
    const chip=document.createElement('span'); chip.className='mp'; chip.dataset.id=m.id;
    chip.innerHTML=`<span class="av" style="background:${m.color}">${initial}</span>${m.display_name}`;
    chip.title=m.display_name;
    if(preselected.includes(m.id)) chip.classList.add('on');
    chip.onclick=()=>chip.classList.toggle('on');
    mp.appendChild(chip);
  });

  $('ev-title').value = ev?.title || '';
  $('ev-category').value = ev?.category || 'appuntamento';
  $('ev-date').value = ev ? (ev.start_at||'').slice(0,10) : state.cal.selDate;
  $('ev-start').value = ev && !ev.all_day ? (ev.start_at||'').slice(11,16) : '';
  $('ev-end').value = ev && ev.end_at ? (ev.end_at||'').slice(11,16) : '';
  // turni: la fine vera è il CO scritto nella nota
  const coNota = ev && ev.category==='lavoro' && (ev.note||'').match(/CO:\s*(\d{2}:\d{2})/);
  if(coNota) $('ev-end').value = coNota[1];
  $('ev-location').value = ev?.location || '';
  $('ev-note').value = ev?.note || '';
  // multi-giorno: se l'evento finisce un giorno diverso da quello d'inizio
  const startDay = (ev?.start_at||'').slice(0,10);
  const endDay = (ev?.end_at||'').slice(0,10);
  const isMulti = ev && endDay && endDay!==startDay;
  $('ev-multi').checked = !!isMulti;
  $('ev-enddate').value = isMulti ? endDay : '';
  $('ev-enddate-wrap').style.display = isMulti ? 'block' : 'none';
  if(isMulti) $('ev-end').value = oraRientro(ev);
  etichetteOre(!!isMulti);
  $('ev-delete').style.display = ev ? 'block' : 'none';
  // "Altro" aperto solo se l'evento ha già dettagli
  const hasMore = ev && (ev.note || isMulti || (ev.category && !['appuntamento','famiglia'].includes(ev.category)));
  $('ev-more').classList.toggle('hidden', !hasMore);
  $('ev-more-btn').classList.toggle('hidden', !!hasMore);
  clearError('ev-error');
  $('event-modal').classList.remove('hidden');
}

// più giorni: le ore sono quelle di partenza (primo giorno) e di rientro (ultimo giorno)
function etichetteOre(multi){
  $('ev-start-label').textContent = multi ? 'Ora di partenza' : 'Ora (facoltativa)';
  $('ev-end-label').textContent = multi ? 'Ora di rientro' : 'Fine';
}

// ---- scheda evento in sola lettura (dal calendario e dalle notifiche) ----
let viewingEvent = null;
// link Google Maps con le indicazioni dalla posizione attuale: su iPhone apre l'app se c'è, altrimenti il browser
function navigaUrl(luogo){
  return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(String(luogo||'').trim());
}
function evDataLunga(d){
  return new Date(d+'T12:00:00').toLocaleDateString('it-IT',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
}
function openEventView(ev, avvisi){
  if(!ev) return;
  viewingEvent = ev;
  $('evv-title').textContent = ev.title || '(senza titolo)';
  const d1=(ev.start_at||'').slice(0,10), d2=(ev.end_at||'').slice(0,10);
  const multi = d2 && d2!==d1;
  // data
  const dEl=$('evv-date'); dEl.textContent = multi ? `dal ${evDataLunga(d1)}${ev.all_day?'':', ore '+ev.start_at.slice(11,16)}` : evDataLunga(d1);
  if(multi){ const s=document.createElement('span'); s.className='evview-sub'; s.textContent=`al ${evDataLunga(d2)}${oraRientro(ev)?', ore '+oraRientro(ev):''}`; dEl.appendChild(s); }
  // ora (per i voli la fine è il CO nella nota)
  let ora='';
  if(multi) ora=''; // già scritta accanto alle date
  else if(ev.all_day){ ora = 'Tutto il giorno'; }
  else {
    const t1=(ev.start_at||'').slice(11,16);
    let t2=(ev.end_at||'').slice(11,16);
    const mm=(ev.note||'').match(/CO:\s*([0-9:]+)/); if(mm) t2=mm[1];
    ora = t1 ? (t2 && t2!==t1 ? `${t1} – ${t2}` : t1) : '';
  }
  $('evv-time').textContent = ora;
  $('evv-time-row').style.display = ora ? 'flex' : 'none';
  // luogo + Naviga
  const luogo=(ev.location||'').trim();
  $('evv-loc').textContent = luogo;
  $('evv-loc-row').style.display = luogo ? 'flex' : 'none';
  const nav=$('evv-nav');
  if(luogo){ nav.href = navigaUrl(luogo); nav.style.display='block'; }
  else { nav.removeAttribute('href'); nav.style.display='none'; }
  // persone
  const who=$('evv-who'); who.innerHTML='';
  const mids = isWholeFamily(ev) ? state.members.filter(m=>!m.is_expected).map(m=>m.id) : eventMembers(ev);
  mids.forEach(id=>{
    const m=state.members.find(x=>x.id===id); if(!m) return;
    const chip=document.createElement('span'); chip.className='mp';
    const av=document.createElement('span'); av.className='av'; av.style.background=m.color||'var(--ink-soft)';
    av.textContent=(m.display_name||'?').charAt(0).toUpperCase();
    chip.appendChild(av); chip.appendChild(document.createTextNode(m.display_name||''));
    who.appendChild(chip);
  });
  $('evv-who-row').style.display = who.children.length ? 'flex' : 'none';
  // note
  const note=(ev.note||'').trim();
  $('evv-note').textContent = note;
  $('evv-note-row').style.display = note ? 'flex' : 'none';
  // turno: pulsante Sick
  const turno = isTurno(ev);
  $('evv-sick').style.display = turno ? 'block' : 'none';
  $('evv-sick').textContent = ev.sick ? 'Annulla Sick' : '🤒 Segna Sick';
  $('evv-sick-row').style.display = turno && ev.sick ? 'flex' : 'none';
  $('evview-modal').classList.remove('hidden');
  mostraAvvisi(ev, avvisi); // sovrapposizioni e soluzioni (impegni.js)
}
function closeEventView(){ $('evview-modal').classList.add('hidden'); }
$('evv-close').addEventListener('click', closeEventView);
$('evview-modal').addEventListener('click', e=>{ if(e.target.id==='evview-modal') closeEventView(); });
$('evv-edit').addEventListener('click', ()=>{ const ev=viewingEvent; closeEventView(); if(ev) openEventModal(ev); });

// toggle multi-giorno
$('ev-multi').addEventListener('change', ()=>{
  const on=$('ev-multi').checked;
  $('ev-enddate-wrap').style.display = on ? 'block' : 'none';
  etichetteOre(on);
});

$('ev-more-btn').addEventListener('click', ()=>{ $('ev-more').classList.remove('hidden'); $('ev-more-btn').classList.add('hidden'); });

function closeEventModal(){ if($('v-oggi').classList.contains('on')) loadHomeExtras();  $('event-modal').classList.add('hidden'); }
$('ev-cancel').addEventListener('click', closeEventModal);
$('event-modal').addEventListener('click', e=>{ if(e.target.id==='event-modal') closeEventModal(); });

$('ev-save').addEventListener('click', async ()=>{
  clearError('ev-error');
  const title = $('ev-title').value.trim();
  const date = $('ev-date').value;
  if(!title){ showError('ev-error','Inserisci un titolo.'); return; }
  if(!date){ showError('ev-error','Scegli una data.'); return; }

  const multi = $('ev-multi').checked;
  const endDate = $('ev-enddate').value;
  const startT = $('ev-start').value;
  const endT = $('ev-end').value;

  let start_at, end_at, allDay;
  if(multi){
    if(!endDate || endDate < date){ showError('ev-error','Scegli una data di fine valida.'); return; }
    if(endDate===date && startT && endT && endT<=startT){ showError('ev-error','Il rientro deve essere dopo la partenza.'); return; }
    // ore facoltative: senza partenza conta tutto il primo giorno, senza rientro tutto l'ultimo
    allDay = !startT;
    start_at = `${date}T${startT||'00:00'}:00`;
    end_at = `${endDate}T${endT||'23:59'}:00`;
  } else {
    allDay = !startT;
    start_at = allDay ? `${date}T00:00:00` : `${date}T${startT}:00`;
    end_at = (!allDay && endT) ? `${date}T${endT}:00` : null;
  }

  // membri selezionati (chip)
  const selected = [...document.querySelectorAll('#ev-members .mp.on')].map(c=>c.dataset.id);
  let category = $('ev-category').value;
  // tutti selezionati = evento di famiglia
  const tuttiIds = state.members.filter(m=>!m.is_expected).map(m=>m.id);
  if(category==='appuntamento' && tuttiIds.length>1 && tuttiIds.every(id=>selected.includes(id))) category='famiglia';
  // categoria "famiglia" = tutti; altrimenti i selezionati
  const memberIds = category==='famiglia' ? state.members.map(m=>m.id) : selected;

  const base = {
    household_id: state.household.id,
    title,
    category,
    start_at, end_at, all_day: allDay,
    location: $('ev-location').value.trim() || null,
    note: $('ev-note').value.trim() || null,
    created_by: state.me ? state.me.id : null,
    // member_id singolo = primo della lista (compatibilità), member_ids = lista completa
    member_id: memberIds.length===1 ? memberIds[0] : null,
    member_ids: memberIds.length ? memberIds : null,
  };

  // turno modificato a mano: check-in/check-out, colore e avvisi seguono il nuovo orario
  const turno = category==='lavoro' && editingEvent && editingEvent.duty_type;
  if(turno && !multi && startT){
    const mattina = startT < '10:00';
    base.duty_type = /^standby/.test(turno) ? (mattina?'standby_early':'standby_late') : (mattina?'early':'late');
    if(endT && endT<=startT) base.end_at = null; // finisce dopo mezzanotte: resta scritto nel CO
    if(/CI:/.test(base.note||'') || (endT && endT<=startT)){
      const senza=(base.note||'').replace(/\s*CI:\s*\S+\s+CO:\s*\S+/,'').trim();
      base.note = `${senza}\nCI: ${startT}  CO: ${endT||'—'}`.trim();
    }
  } else if(turno && allDay && !multi){
    if(/riposo|\boff\b/i.test(title)) base.duty_type='off';
    else if(/ferie|congedo|festivo/i.test(title)) base.duty_type='ferie';
    if(['off','ferie'].includes(base.duty_type)) base.note=(base.note||'').replace(/\s*CI:\s*\S+\s+CO:\s*\S+/,'').trim()||null;
  }

  const btn=$('ev-save'); btn.disabled=true; btn.textContent='Salvataggio…';
  let error, salvato;
  if(editingEventId){
    ({ error, data:salvato } = await sbRetry(()=>sb.from('events').update(base).eq('id', editingEventId).select().single()));
  } else {
    ({ error, data:salvato } = await sbRetry(()=>sb.from('events').insert(base).select().single()));
  }
  btn.disabled=false; btn.textContent='Salva evento';
  if(error){ showError('ev-error','Errore: '+error.message); return; }

  closeEventModal();
  // porta la vista alla settimana dell'evento e seleziona il giorno
  state.cal.selDate = date;
  state.cal.weekStart = mondayOf(date);
  await applyCalView();
  await controllaDopoSalva(salvato);
  loadTodayStates();
});

$('ev-delete').addEventListener('click', async ()=>{
  if(!editingEventId) return;
  const ev = state.cal.events.find(e=>e.id===editingEventId);
  const selDay = state.cal.selDate; // il giorno che stai guardando

  // CASO A — periodo (serie di eventi manuali con stesso titolo+membro)
  if(ev && ev.source==='manuale' && ev.member_id && ev.title){
    const serie = state.cal.events.filter(e=>e.source==='manuale' && e.member_id===ev.member_id && e.title===ev.title);
    if(serie.length>1){
      const r = confirm(`"${ev.title}" è un periodo su ${serie.length} giorni.\n\nOK = elimina TUTTO il periodo\nAnnulla = elimina solo questo giorno`);
      let error;
      if(r){ ({error}=await sbRetry(()=>sb.from('events').delete().eq('household_id',state.household.id).eq('member_id',ev.member_id).eq('title',ev.title).eq('source','manuale'))); }
      else { ({error}=await sbRetry(()=>sb.from('events').delete().eq('id', editingEventId))); }
      if(error){ showError('ev-error','Errore: '+error.message); return; }
      closeEventModal(); await applyCalView(); return;
    }
  }

  // CASO B — evento multi-giorno (un solo record con start/end su giorni diversi)
  const startDay=(ev?.start_at||'').slice(0,10), endDay=(ev?.end_at||'').slice(0,10);
  if(ev && endDay && endDay>startDay){
    const r = confirm(`"${ev.title}" dura dal ${startDay} al ${endDay}.\n\nOK = elimina TUTTO l'evento\nAnnulla = togli solo il giorno ${selDay}`);
    if(r){
      const { error } = await sbRetry(()=>sb.from('events').delete().eq('id', editingEventId));
      if(error){ showError('ev-error','Errore: '+error.message); return; }
    } else {
      // togli solo selDay: accorcia o spezza in due
      await splitMultiDay(ev, selDay);
    }
    closeEventModal(); await applyCalView(); return;
  }

  // CASO C — evento singolo
  const { error } = await sbRetry(()=>sb.from('events').delete().eq('id', editingEventId));
  if(error){ showError('ev-error','Errore: '+error.message); return; }
  closeEventModal();
  await applyCalView();
});

// rimuove un singolo giorno da un evento multi-giorno (accorcia o spezza in due)
async function splitMultiDay(ev, dayStr){
  const startDay=(ev.start_at||'').slice(0,10), endDay=(ev.end_at||'').slice(0,10);
  // i giorni ai bordi del taglio sono interi: l'ora di partenza e di rientro restano solo sui giorni originali
  const giornoIntero='T00:00:00', fineGiorno='T23:59:00', endTime=(ev.end_at||'').slice(10);
  if(dayStr<startDay || dayStr>endDay) return; // fuori range, niente
  const dayBefore = new Date(dayStr+'T12:00:00'); dayBefore.setDate(dayBefore.getDate()-1);
  const dayAfter  = new Date(dayStr+'T12:00:00'); dayAfter.setDate(dayAfter.getDate()+1);
  const dB=dayBefore.toISOString().slice(0,10), dA=dayAfter.toISOString().slice(0,10);

  if(dayStr===startDay && dayStr===endDay){
    // un solo giorno: elimina del tutto
    await sb.from('events').delete().eq('id', ev.id);
  } else if(dayStr===startDay){
    // togli il primo giorno: l'evento parte dal giorno dopo
    await sb.from('events').update({ start_at: dA+giornoIntero, all_day: true }).eq('id', ev.id);
  } else if(dayStr===endDay){
    // togli l'ultimo giorno: l'evento finisce il giorno prima
    await sb.from('events').update({ end_at: dB+fineGiorno }).eq('id', ev.id);
  } else {
    // giorno in mezzo: accorcia l'attuale fino al giorno prima, crea un nuovo troncone dopo
    await sb.from('events').update({ end_at: dB+fineGiorno }).eq('id', ev.id);
    await sb.from('events').insert({
      household_id: ev.household_id, member_id: ev.member_id, member_ids: ev.member_ids||null, title: ev.title,
      category: ev.category, duty_type: ev.duty_type||null,
      start_at: dA+giornoIntero, end_at: endDay+endTime,
      all_day: true, location: ev.location||null, note: ev.note||null,
      source: ev.source||'manuale', created_by: state.me?state.me.id:null,
    });
  }
}

// ============================================================
// ============================================================
// SUBNAV calendario (Agenda / Voli) + IMPORT ROSTER
// ============================================================

document.querySelectorAll('#cal-subnav .s').forEach(s=>{
  s.addEventListener('click', ()=>{
    // "+ Roster": apre la sezione con le istruzioni e il pulsante per scegliere video o screenshot
    if(s.dataset.act==='roster'){ showRosterSection(); return; }
    if(s.dataset.act==='periodo'){ openSpecialModal(); return; }
    document.querySelectorAll('#cal-subnav .s').forEach(x=>x.classList.remove('on'));
    s.classList.add('on');
    ['cal-agenda','cal-voli','cal-scuola'].forEach(id=>{ const el=$(id); if(el) el.classList.remove('on'); });
    $(s.dataset.s).classList.add('on');
    const fab=$('fab-event'); if(fab) fab.classList.toggle('hidden', s.dataset.s!=='cal-agenda');
    if(s.dataset.s==='cal-scuola') openScuola();
  });
});

// --- conversione orario UTC -> ora italiana (UTC+2, ora legale estiva) ---
// Nota: l'Italia è UTC+1 in inverno, UTC+2 in estate. Per i roster estivi usiamo +2.
// (rifinibile in seguito con calcolo DST esatto)
function utcToLocalHHMM(hhmm, dateStr){
  if(!hhmm) return hhmm;
  const [h,m] = hhmm.split(':').map(Number);
  // determina offset: ora legale ~ ultima dom marzo → ultima dom ottobre
  const d = new Date(dateStr+'T00:00:00Z');
  const year = d.getUTCFullYear();
  const lastSunday = (mon)=>{ const dt=new Date(Date.UTC(year,mon+1,0)); dt.setUTCDate(dt.getUTCDate()-dt.getUTCDay()); return dt; };
  const dstStart = lastSunday(2); // marzo
  const dstEnd = lastSunday(9);   // ottobre
  const isDST = d>=dstStart && d<dstEnd;
  const offset = isDST ? 2 : 1;
  let total = h*60 + m + offset*60;
  total = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(total/60)).padStart(2,'0')}:${String(total%60).padStart(2,'0')}`;
}

let rosterDays = null; // giorni importati in attesa di conferma

$('roster-pick').addEventListener('click', ()=> $('roster-file').click());

$('roster-file').addEventListener('change', async (e)=>{
  const files = Array.from(e.target.files||[]);
  e.target.value='';
  if(!files.length) return;
  rosterDays=null;
  $('roster-preview').innerHTML='';
  clearRosterStatus();
  // overlay a schermo intero (visibile ovunque tu sia)
  const avviso = (msg)=>{ $('roster-loading-msg').textContent = msg+' Non chiudere MAGS.'; };
  avviso('Preparo le immagini…');
  $('roster-loading').classList.remove('hidden');
  try{
    const days = await leggiRoster(files, avviso);   // roster-video.js
    showRosterSection();
    if(!days.length){
      setRosterStatus('err','Nessun turno trovato. Serve la lista Roster (con CHECKIN, voli e orari), non la griglia Calendar.');
      return;
    }
    rosterDays = days;
    renderRosterPreview();
  }catch(err){
    showRosterSection();
    setRosterStatus('err', (err&&err.message)||'Import non riuscito. Riprova.');
  }finally{
    $('roster-loading').classList.add('hidden');
  }
});

// mostra la sezione roster (cal-voli) e attiva la pillola
function showRosterSection(){
  document.querySelectorAll('#cal-subnav .s').forEach(x=>x.classList.remove('on'));
  ['cal-agenda','cal-voli','cal-scuola'].forEach(id=>{ const el=$(id); if(el) el.classList.remove('on'); });
  const pill=document.querySelector('#cal-subnav .s[data-act="roster"]'); if(pill) pill.classList.add('on');
  const voli=$('cal-voli'); if(voli) voli.classList.add('on');
  const fab=$('fab-event'); if(fab) fab.classList.add('hidden');
}

function fileToBase64(file){
  return new Promise((res,rej)=>{
    const r=new FileReader();
    r.onload=()=>res(String(r.result).split(',')[1]);
    r.onerror=()=>rej(new Error('Lettura file fallita'));
    r.readAsDataURL(file);
  });
}

function setRosterStatus(kind,msg){ $('roster-status').innerHTML=`<div class="roster-msg ${kind}">${msg}</div>`; }
function clearRosterStatus(){ $('roster-status').innerHTML=''; }

// descrizione leggibile di un giorno di roster
const DUTY_LABELS = {
  flight:'Volo', training:'Training', hsby:'Standby casa', ad:'Standby aeroporto', off:'Riposo',
  al:'Ferie', parental:'Congedo parentale', bhol:'Festivo', vto:'VTO', sick:'Malattia', ul:'Permesso', pl:'Permesso'
};
function dutyDescription(d){
  if(d.type==='flight' && Array.isArray(d.flights) && d.flights.length){
    const rotta = flightRoute(d) + (d.deadhead ? ' (DH)' : '');
    return d.training ? `${trainingName(d.training)} · ${rotta}` : rotta;
  }
  if(d.training) return trainingName(d.training);
  if(d.type==='other') return d.assignment||'Duty';
  return DUTY_LABELS[d.type] || (d.assignment||'Duty');
}
// training a terra: "Training CRMS", "Training 3R/T" (3R/T = antincendio)
function trainingName(t){ return 'Training'+(t.code ? ' '+t.code : ''); }
// orari del training in ora italiana
function trainingTimes(d){
  const t=d.training||{};
  return { start: t.start ? utcToLocalHHMM(t.start, d.date) : null, end: t.end ? utcToLocalHHMM(t.end, d.date) : null };
}
// riga di dettaglio: "Training 3R/T · STN 09:00–11:30"
function trainingLine(d){
  const t=trainingTimes(d);
  const dove=[d.training.place, [t.start,t.end].filter(Boolean).join('–')].filter(Boolean).join(' ');
  return trainingName(d.training)+(dove ? ' · '+dove : '');
}
// rotta compatta: solo le destinazioni (esclude la base PSR). Es: STN · TPS
const HOME_BASE = 'PSR';
function flightRoute(d){
  if(!d.flights?.length) return '';
  // raccogli tutti gli aeroporti toccati, in ordine
  const seq=[];
  d.flights.forEach(f=>{
    if(seq[seq.length-1]!==f.from) seq.push(f.from);
    seq.push(f.to);
  });
  // tieni solo le destinazioni diverse dalla base, senza ripetizioni consecutive
  const dests = seq.filter(a=>a && a!==HOME_BASE);
  const uniq=[];
  dests.forEach(a=>{ if(uniq[uniq.length-1]!==a) uniq.push(a); });
  return uniq.length ? uniq.join(' · ') : seq.join('-');
}
// aggiunge/sottrae minuti a "HH:MM" → "HH:MM"
function shiftHHMM(hhmm, deltaMin){
  if(!hhmm) return null;
  const [h,m]=hhmm.split(':').map(Number);
  let tot=h*60+m+deltaMin;
  tot=((tot%1440)+1440)%1440;
  return `${String(Math.floor(tot/60)).padStart(2,'0')}:${String(tot%60).padStart(2,'0')}`;
}
// check-in e check-out (in locale): quelli scritti nel roster se ci sono,
// altrimenti stimati (−45 dal primo decollo, +30 dall'ultimo atterraggio)
function dutyCheckInOut(d){
  if(d.type!=='flight' || !d.flights?.length) return { ci:null, co:null };
  const primo=d.flights[0], ultimo=d.flights[d.flights.length-1];
  const dep = primo?.dep ? utcToLocalHHMM(primo.dep, d.date) : null;
  const arr = ultimo?.arr ? utcToLocalHHMM(ultimo.arr, d.date) : null;
  let ci = d.checkIn ? utcToLocalHHMM(d.checkIn, d.date) : (dep?shiftHHMM(dep,-45):null);
  let co = d.checkOut ? utcToLocalHHMM(d.checkOut, d.date) : (arr?shiftHHMM(arr,30):null);
  // giorno con volo e training (es. antincendio e rientro in DH): la giornata comprende anche il training
  if(d.training){
    const t=trainingTimes(d);
    if(t.start && ci && t.start<ci) ci=t.start;
    if(t.end && co && co>=(ci||'') && t.end>co) co=t.end;
  }
  return { ci, co };
}
function dutyTimes(d){
  // ritorna {dep, arr} in locale per voli, o hsbyStart/End per standby
  if(d.type==='flight' && d.flights?.length){
    const primo=d.flights[0], ultimo=d.flights[d.flights.length-1];
    return {
      start: primo?.dep ? utcToLocalHHMM(primo.dep, d.date) : null,
      end: ultimo?.arr ? utcToLocalHHMM(ultimo.arr, d.date) : null,
    };
  }
  if(d.type==='training' && d.training) return trainingTimes(d);
  if(d.hsbyStart || d.hsbyEnd){
    return {
      start: d.hsbyStart ? utcToLocalHHMM(d.hsbyStart, d.date) : null,
      end: d.hsbyEnd ? utcToLocalHHMM(d.hsbyEnd, d.date) : null,
    };
  }
  return { start:null, end:null };
}

function renderRosterPreview(){
  const wrap=$('roster-preview');
  let html=`<div class="sec-row"><h2>${rosterDays.length===1?'Trovato 1 giorno':'Trovati '+rosterDays.length+' giorni'}</h2></div><div class="card" style="padding:6px 16px;">`;
  rosterDays.forEach(d=>{
    const dLabel = new Date(d.date+'T12:00:00').toLocaleDateString('it-IT',{weekday:'short',day:'numeric',month:'short'});
    const desc = dutyDescription(d);
    const t = dutyTimes(d);
    const cio = dutyCheckInOut(d);
    const orario = t.start ? (t.end ? `${t.start}–${t.end}` : t.start) : '';
    let extra;
    if(d.type==='flight' && d.flights?.length){
      extra = (cio.ci||cio.co) ? `CI: ${cio.ci||'—'} · CO: ${cio.co||'—'}` : orario;
      if(d.training) extra = trainingLine(d)+(extra?'<br>'+extra:'');
    } else if(d.training){ extra = trainingLine(d); }
    else { extra = orario; }
    html+=`<div class="rday"><span class="rd">${dLabel}</span>
      <div><div class="rt">${desc}${d.type==='training'?'':`<span class="rbadge">${d.assignment||d.type||''}</span>`}</div>
      ${extra?`<div class="rm">${extra}</div>`:''}</div></div>`;
  });
  html+=`</div>
    <button class="btn-primary" id="roster-confirm">Aggiungi ${rosterDays.length===1?'1 giorno':rosterDays.length+' giorni'} al calendario</button>
    <button class="btn-ghost" id="roster-cancel" style="margin-top:8px;">Annulla</button>`;
  wrap.innerHTML=html;

  $('roster-confirm').addEventListener('click', saveRoster);
  $('roster-cancel').addEventListener('click', ()=>{ rosterDays=null; wrap.innerHTML=''; clearRosterStatus(); });
}

async function saveRoster(){
  if(!rosterDays || !rosterDays.length) return;
  const btn=$('roster-confirm'); btn.disabled=true; btn.textContent='Salvataggio…';

  const rows = rosterDays.map(d=>{
    const desc = dutyDescription(d);
    const t = dutyTimes(d);
    const allDay = !t.start;  // se non c'è orario, evento tutto il giorno (es. ferie)
    const cio = dutyCheckInOut(d);
    let note = `Roster · ${DUTY_LABELS[d.type]||d.type||''}${d.assignment&&d.type!=='training'?' · '+d.assignment:''}`;
    if(d.training) note += `\n${trainingLine(d)}`;
    if(cio.ci || cio.co){ note += `\nCI: ${cio.ci||'—'}  CO: ${cio.co||'—'}`; }
    // duty_type per colorare il calendario
    let duty_type;
    if(d.type==='flight'){
      // early se il check-in è prima delle 10:00, altrimenti late
      const ciMin = cio.ci ? (parseInt(cio.ci.slice(0,2))*60+parseInt(cio.ci.slice(3,5))) : (t.start?parseInt(t.start.slice(0,2))*60:600);
      duty_type = ciMin < 10*60 ? 'early' : 'late';
    } else if(['hsby','ad','training'].includes(d.type)){
      // il training a terra usa gli stessi tipi dell'AD: colore del turno e avviso 1h30 prima,
      // ma niente pranzo al sacco e niente riga ✈️ nel menù (quelli guardano solo early/late)
      // standby segue early/late dall'orario di inizio, se c'è
      if(t.start){ const sm=parseInt(t.start.slice(0,2))*60+parseInt(t.start.slice(3,5)); duty_type = sm < 10*60 ? 'standby_early' : 'standby_late'; }
      else duty_type='standby';
    }
    else if(['al','parental','bhol'].includes(d.type)){ duty_type='ferie'; } // a casa: colore verde, il titolo li distingue
    else if(d.type==='off'){ duty_type='off'; }
    else if(['pl','ul','vto'].includes(d.type)){ duty_type='off'; } // Permesso/VTO = giorno libero (verde come riposo)
    else { duty_type=d.type||'duty'; }
    // per i voli: inizio = check-in (CI), fine = check-out (CO)
    let sTime = t.start, eTime = t.end;
    if(d.type==='flight'){
      if(cio.ci) sTime = cio.ci;
      if(cio.co) eTime = cio.co;
    }
    // il volo resta sempre sul giorno di partenza (anche se il CO è dopo mezzanotte):
    // se il CO è "prima" del CI non lo usiamo come end_at (creerebbe un orario impossibile),
    // l'orario CO resta comunque visibile nella nota (CI · CO)
    let endSameDay = eTime;
    if(d.type==='flight' && sTime && eTime && eTime < sTime){ endSameDay = null; }
    return {
      household_id: state.household.id,
      member_id: state.me ? state.me.id : null,
      title: d.type==='off' ? 'Riposo' : desc,
      category: 'lavoro',
      duty_type,
      start_at: allDay ? `${d.date}T00:00:00` : `${d.date}T${sTime}:00`,
      end_at: (!allDay && endSameDay) ? `${d.date}T${endSameDay}:00` : null,
      all_day: allDay,
      location: d.type==='flight' ? 'PSR' : (d.type==='training' ? (d.training?.place||null) : null),
      note,
      source: 'roster',
      created_by: state.me ? state.me.id : null,
    };
  });

  // evita doppioni: cancella eventi roster già presenti nelle stesse date
  const dates = rosterDays.map(d=>d.date);
  // i turni già segnati Sick restano Sick anche se il roster viene reimportato
  const { data: sickPrima } = await sb.from('events').select('start_at').eq('household_id', state.household.id)
    .eq('member_id', state.me?state.me.id:null).eq('source','roster').eq('sick', true);
  const sickDate = new Set((sickPrima||[]).map(e=>(e.start_at||'').slice(0,10)));
  rows.forEach(r=>{ r.sick = isTurno(r) && sickDate.has(r.start_at.slice(0,10)); });
  for(const dt of dates){
    await sb.from('events').delete()
      .eq('household_id', state.household.id)
      .eq('member_id', state.me?state.me.id:null)
      .eq('source','roster')
      .gte('start_at', dt+'T00:00:00').lt('start_at', dt+'T23:59:59');
  }

  const { error } = await sbRetry(()=>sb.from('events').insert(rows));
  btn.disabled=false; btn.textContent='Aggiungi al calendario';
  if(error){ setRosterStatus('err','Errore nel salvataggio: '+error.message); return; }

  rosterDays=null;
  $('roster-preview').innerHTML='';
  setRosterStatus('ok', rows.length===1 ? '1 giorno aggiunto al calendario.' : `${rows.length} giorni aggiunti al calendario.`);
  const urti = await conflittiRoster(dates);
  if(urti.length) setRosterStatus('err', `${rows.length} giorni aggiunti. ⚠️ Cadono durante un turno: `
    + urti.map(e=>`${e.title} (${giornoCorto(e.start_at.slice(0,10))}, ${e.start_at.slice(11,16)})`).join(', ') + '. Toccali nel calendario per le soluzioni.');
  // ricarica la settimana corrente
  await applyCalView();
}

// ============================================================
// SCUOLA — attività ricorrenti + vacanze/feste
// ============================================================
const WD_SHORT = [[1,'Lun'],[2,'Mar'],[3,'Mer'],[4,'Gio'],[5,'Ven'],[6,'Sab'],[7,'Dom']];
let schMemberId = null;

function openScuola(){
  // popola select membri (bambini prima, ma tutti selezionabili)
  const sel=$('sch-member');
  sel.innerHTML = state.members.map(m=>`<option value="${m.id}">${m.display_name}</option>`).join('');
  if(!schMemberId) schMemberId = (state.members.find(m=>['materna','nido','elementari','medie'].includes(m.occupation))||state.members[0])?.id;
  if(schMemberId) sel.value = schMemberId;
  sel.onchange = ()=>{ schMemberId = sel.value; loadScuola(); };
  loadScuola();
}

async function loadScuola(){
  if(!schMemberId) return;
  const [{ data: scheds }, { data: excs }] = await Promise.all([
    sb.from('member_schedules').select('*').eq('member_id', schMemberId).order('weekday'),
    sb.from('schedule_exceptions').select('*').eq('member_id', schMemberId).order('start_date'),
  ]);
  renderSchList(scheds||[]);
  renderExcList(excs||[]);
}

function renderSchList(list){
  const wrap=$('sch-list'); wrap.innerHTML='';
  if(list.length===0){ wrap.innerHTML='<div class="sol-empty">Nessuna attività. Tocca + per aggiungere scuola, nuoto, ecc.</div>'; return; }
  // raggruppa per label
  // raggruppa per nome + periodo (così la scuola dell'anno scorso resta separata)
  const byLabel={};
  list.forEach(s=>{ (byLabel[(s.label||'Attività')+'|'+(s.start_date||'')+'|'+(s.end_date||'')] ||= []).push(s); });
  const fmtD=d=>d?d.split('-').reverse().join('/'):'';
  Object.entries(byLabel).sort((a,b)=>(b[1][0].end_date||'9999').localeCompare(a[1][0].end_date||'9999')).forEach(([key, items])=>{
    const label=key.split('|')[0];
    const finito = items[0].end_date && items[0].end_date < todayYmd();
    const periodo = items[0].end_date ? (finito?' · finito il ':' · fino al ')+fmtD(items[0].end_date) : '';
    const notif = items.every(i=>i.notify!==false);
    const giorni = items.map(i=>WD_SHORT.find(([w])=>w===i.weekday)?.[1]).filter(Boolean).join(', ');
    const orario = items[0].start_time ? `${(items[0].start_time||'').slice(0,5)}–${(items[0].end_time||'').slice(0,5)}` : '';
    const icon = /scuola/i.test(label)?'🏫':/nuoto/i.test(label)?'🏊':/ginnast/i.test(label)?'🤸':/calcio/i.test(label)?'⚽':/danza|ballo/i.test(label)?'🩰':/musica/i.test(label)?'🎵':'📌';
    const row=document.createElement('div'); row.className='schrow';
    row.innerHTML=`<div class="si">${icon}</div>
      <div class="grow"><div class="sn">${label}</div><div class="sm">${giorni}${orario?' · '+orario:''}${periodo}</div></div>
      ${finito?'':`<button class="bell" title="Notifiche">${notif?'🔔':'🔕'}</button>`}
      <button class="del">×</button>`;
    if(finito) row.style.opacity='.5';
    const bell=row.querySelector('.bell');
    if(bell) bell.onclick=async (e)=>{
      e.stopPropagation();
      const v=!notif; bell.textContent=v?'🔔':'🔕';
      const { error } = await sb.from('member_schedules').update({ notify:v }).in('id', items.map(i=>i.id));
      if(error){ alert('Errore: '+error.message); }
      loadScuola();
    };
    row.querySelector('.del').onclick=async (e)=>{
      e.stopPropagation();
      if(!confirm(`Eliminare "${label}"?`)) return;
      for(const it of items){ await sb.from('member_schedules').delete().eq('id', it.id); }
      loadScuola();
    };
    row.onclick=()=>openActModal(label, items);
    wrap.appendChild(row);
  });
}

function renderExcList(list){
  const wrap=$('sch-exc-list'); wrap.innerHTML='';
  if(list.length===0){ wrap.innerHTML='<div class="sol-empty">Nessuna vacanza o festa.</div>'; return; }
  // le passate stanno in fondo, chiuse
  const passate=list.filter(x=>x.end_date<todayYmd());
  let dest=wrap;
  [...list.filter(x=>x.end_date>=todayYmd()), ...passate].forEach(x=>{
    if(dest===wrap && x===passate[0]){
      dest=document.createElement('details'); dest.className='exc-passate';
      dest.innerHTML=`<summary>Passate (${passate.length})</summary>`; wrap.appendChild(dest);
    }
    const d1=new Date(x.start_date+'T12:00:00').toLocaleDateString('it-IT',{day:'numeric',month:'short'});
    const d2=new Date(x.end_date+'T12:00:00').toLocaleDateString('it-IT',{day:'numeric',month:'short'});
    const range = x.start_date===x.end_date ? d1 : `${d1} → ${d2}`;
    const row=document.createElement('div'); row.className='schrow';
    row.innerHTML=`<div class="si" style="background:color-mix(in srgb,var(--accent) 16%,transparent)">${x.kind==='festa'?'🎉':x.motivo==='malattia'?'🤒':excParziale(x)?'🕙':x.kind==='assenza'?'🚫':'🏖'}</div>
      <div class="grow"><div class="sn">${excTesto(x).replace(/^🤒 /,'')}</div><div class="sm">${range}</div></div>
      <button class="del">×</button>`;
    row.querySelector('.del').onclick=async (e)=>{
      e.stopPropagation();
      await sb.from('schedule_exceptions').delete().eq('id', x.id);
      loadScuola();
    };
    row.onclick=()=>openExcModal(x);
    dest.appendChild(row);
  });
}

// ---- modal attività ----
let editingActLabel = null;
let editingActItems = null;
function openActModal(label, items){
  editingActLabel = label || null;
  editingActItems = items || null;
  $('act-notify').checked = !items || items.every(i=>i.notify!==false);
  $('act-modal-title').textContent = label ? 'Modifica attività' : 'Nuova attività';
  $('act-label').value = label || '';
  // giorni
  const dwrap=$('act-days'); dwrap.innerHTML='';
  const activeDays = new Set((items||[]).map(i=>i.weekday));
  WD_SHORT.forEach(([w,lbl])=>{
    const b=document.createElement('div'); b.className='dp'+(activeDays.has(w)?' on':''); b.textContent=lbl; b.dataset.wd=w;
    b.onclick=()=>b.classList.toggle('on');
    dwrap.appendChild(b);
  });
  $('act-start').value = items?.[0]?.start_time ? (items[0].start_time||'').slice(0,5) : '';
  $('act-end').value = items?.[0]?.end_time ? (items[0].end_time||'').slice(0,5) : '';
  $('act-kind').value = items?.[0]?.kind || '';
  $('act-from').value = items?.[0]?.start_date || '';
  $('act-to').value = items?.[0]?.end_date || '';
  $('act-delete').style.display = label ? 'block' : 'none';
  clearError('act-error');
  $('act-modal').classList.remove('hidden');
}
$('act-cancel').addEventListener('click', ()=>$('act-modal').classList.add('hidden'));
$('act-modal').addEventListener('click', e=>{ if(e.target.id==='act-modal') $('act-modal').classList.add('hidden'); });
$('sch-add-act').addEventListener('click', ()=>openActModal(null,null));

$('act-save').addEventListener('click', async ()=>{
  clearError('act-error');
  const label=$('act-label').value.trim();
  if(!label){ showError('act-error','Inserisci un nome.'); return; }
  const days=[...document.querySelectorAll('#act-days .dp.on')].map(b=>parseInt(b.dataset.wd));
  if(days.length===0){ showError('act-error','Scegli almeno un giorno.'); return; }
  const st=$('act-start').value||null, en=$('act-end').value||null;
  const kind=$('act-kind').value||null;
  const sd=$('act-from').value||null, ed=$('act-to').value||null;

  // se sto modificando, rimuovo le righe vecchie di quel label
  if(editingActItems){
    for(const o of editingActItems){ await sb.from('member_schedules').delete().eq('id',o.id); }
  }
  const notify=$('act-notify').checked;
  const rows = days.map(wd=>({ member_id:schMemberId, weekday:wd, start_time:st, end_time:en, label, kind, start_date:sd, end_date:ed, active:true, notify }));
  const { error } = await sb.from('member_schedules').insert(rows);
  if(error){ showError('act-error','Errore: '+error.message); return; }
  $('act-modal').classList.add('hidden'); loadScuola();
});
$('act-delete').addEventListener('click', async ()=>{
  if(!editingActItems) return;
  for(const o of editingActItems){ await sb.from('member_schedules').delete().eq('id',o.id); }
  $('act-modal').classList.add('hidden'); loadScuola();
});

// ---- modal vacanza/festa ----
let editingExc=null;
function openExcModal(x){
  editingExc = x ? x.id : null;
  $('exc-kind').value = x?.motivo==='malattia' ? 'malattia' : (x?.kind || 'vacanza');
  $('exc-note').value = x?.note || '';
  $('exc-start').value = x?.start_date || '';
  $('exc-end').value = x?.end_date || '';
  $('exc-delete').style.display = x ? 'block' : 'none';
  clearError('exc-error');
  $('exc-modal').classList.remove('hidden');
}
$('exc-cancel').addEventListener('click', ()=>$('exc-modal').classList.add('hidden'));
$('exc-modal').addEventListener('click', e=>{ if(e.target.id==='exc-modal') $('exc-modal').classList.add('hidden'); });
$('sch-add-exc').addEventListener('click', ()=>openExcModal(null));

$('exc-save').addEventListener('click', async ()=>{
  clearError('exc-error');
  const start=$('exc-start').value, end=$('exc-end').value||$('exc-start').value;
  if(!start){ showError('exc-error','Scegli almeno la data di inizio.'); return; }
  const payload={ member_id:schMemberId, kind:$('exc-kind').value, start_date:start, end_date:end, note:$('exc-note').value.trim()||null, motivo:null };
  if(payload.kind==='malattia'){ payload.kind='assenza'; payload.motivo='malattia'; payload.attivita=null; payload.entra_time=null; payload.esce_time=null; }
  let error;
  if(editingExc){ ({error}=await sb.from('schedule_exceptions').update(payload).eq('id',editingExc)); }
  else { ({error}=await sb.from('schedule_exceptions').insert(payload)); }
  if(error){ showError('exc-error','Errore: '+error.message); return; }
  $('exc-modal').classList.add('hidden'); loadScuola();
});
$('exc-delete').addEventListener('click', async ()=>{
  if(editingExc){ await sb.from('schedule_exceptions').delete().eq('id',editingExc); }
  $('exc-modal').classList.add('hidden'); loadScuola();
});

// ============================================================
// PERIODO SPECIALE (maternità, allattamento, ferie, congedo)
// crea eventi 'lavoro' col duty_type giusto su un intervallo di date
// ============================================================
function openSpecialModal(){
  const sel=$('sp-member');
  // solo adulti (hanno il riquadro sx/dx)
  const adulti = state.members.filter(m=>!m.is_expected && (m.member_type==='adulto' || m.occupation==='cabin_crew' || m.occupation==='lavoro'));
  sel.innerHTML = adulti.map(m=>`<option value="${m.id}">${m.display_name}</option>`).join('');
  $('sp-label').value=''; $('sp-from').value=''; $('sp-to').value='';
  $('sp-start-time').value=''; $('sp-end-time').value='';
  // daypick
  const dp=$('sp-days'); const dom=['LU','MA','ME','GI','VE','SA','DO'];
  dp.innerHTML = dom.map((d,i)=>`<span class="dp" data-wd="${i+1}">${d}</span>`).join('');
  dp.querySelectorAll('.dp').forEach(ch=>ch.onclick=()=>ch.classList.toggle('on'));
  spTypeToggle();
  clearError('sp-error');
  $('special-modal').classList.remove('hidden');
}
function spTypeToggle(){
  const t=$('sp-type').value;
  const atWork = (t==='early'||t==='late');
  $('sp-time-wrap').style.display = atWork ? 'flex' : 'none';
}
$('sp-type').addEventListener('change', spTypeToggle);
$('sp-cancel').addEventListener('click', ()=>$('special-modal').classList.add('hidden'));
$('special-modal').addEventListener('click', e=>{ if(e.target.id==='special-modal') $('special-modal').classList.add('hidden'); });

$('sp-save').addEventListener('click', async ()=>{
  const btn=$('sp-save');
  if(btn.dataset.busy==='1') return;  // evita doppio tap
  clearError('sp-error');
  const memberId=$('sp-member').value;
  const type=$('sp-type').value;
  const label=$('sp-label').value.trim();
  const from=$('sp-from').value, to=$('sp-to').value;
  if(!memberId){ showError('sp-error','Scegli chi.'); return; }
  if(!from||!to){ showError('sp-error','Imposta le date dal/al.'); return; }
  if(to<from){ showError('sp-error','La data finale è prima dell\'inizio.'); return; }
  btn.dataset.busy='1'; btn.textContent='Salvataggio…';
  const atWork = (type==='early'||type==='late');
  // duty_type per il riquadro: a casa→off/ferie/congedo (verde), ufficio→early/late
  const dutyMap={ off:'off', ferie:'ferie', congedo:'off', early:'early', late:'late' };
  const duty=dutyMap[type]||'off';
  const titleMap={ off:'Maternità', ferie:'Ferie', congedo:'Congedo', early:label||'Ufficio', late:label||'Ufficio' };
  const title=label||titleMap[type]||'Periodo';
  const stime=$('sp-start-time').value, etime=$('sp-end-time').value;
  // giorni selezionati (vuoto = tutti)
  const wds=[...$('sp-days').querySelectorAll('.dp.on')].map(c=>+c.dataset.wd);

  // genera le date dell'intervallo
  const rows=[]; const d0=new Date(from+'T12:00:00'), d1=new Date(to+'T12:00:00');
  for(let d=new Date(d0); d<=d1; d.setDate(d.getDate()+1)){
    const wd=(d.getDay()===0?7:d.getDay());
    if(wds.length && !wds.includes(wd)) continue; // solo giorni scelti
    const ds=d.toISOString().slice(0,10);
    rows.push({
      household_id: state.household.id,
      member_id: memberId,
      title,
      category: 'lavoro',
      duty_type: duty,
      start_at: atWork && stime ? `${ds}T${stime}:00` : `${ds}T00:00:00`,
      end_at: atWork && etime ? `${ds}T${etime}:00` : null,
      all_day: !atWork,
      source: 'manuale',
      created_by: state.me ? state.me.id : null,
    });
  }
  if(!rows.length){ showError('sp-error','Nessun giorno nell\'intervallo.'); btn.dataset.busy='0'; btn.textContent='Salva periodo'; return; }
  // evita doppioni manuali nelle stesse date per quel membro
  for(const r of rows){
    const ds=r.start_at.slice(0,10);
    await sb.from('events').delete()
      .eq('household_id', state.household.id).eq('member_id', memberId).eq('source','manuale')
      .gte('start_at', ds+'T00:00:00').lt('start_at', ds+'T23:59:59');
  }
  const { error } = await sbRetry(()=>sb.from('events').insert(rows));
  btn.dataset.busy='0'; btn.textContent='Salva periodo';
  if(error){ showError('sp-error','Errore: '+error.message); return; }
  $('special-modal').classList.add('hidden');
  openCalendar();
});
