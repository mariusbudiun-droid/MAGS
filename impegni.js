// ============================================================
// MAGS — Assenze, Sick e conflitti tra impegni
// - assenze: malattia / non va / entra tardi / esce prima, per giorno (schedule_exceptions)
// - Sick: il turno resta in calendario ma non manda avvisi (events.sick)
// - conflitti: quando un impegno cade su un turno, un altro impegno o la scuola, MAGS lo dice
//   nella scheda dell'evento e propone soluzioni
// Gli orari degli eventi sono "ora di casa" scritta come UTC: qui si confrontano senza convertirli.
// ============================================================

const hhmm = t => (t||'').slice(0,5);
const evGiorno = s => (s||'').slice(0,10);
function nomeDi(id){ const m=state.members.find(x=>x.id===id); return m ? m.display_name : '?'; }
function mk(tag, cls, text){ const e=document.createElement(tag); if(cls) e.className=cls; if(text!=null) e.textContent=text; return e; }
function giornoCorto(d){ return new Date(d+'T12:00:00').toLocaleDateString('it-IT',{weekday:'short',day:'numeric',month:'short'}); }

// ---------- eccezioni agli orari ----------
function excParziale(x){ return !!(x.entra_time || x.esce_time); }
function excVale(x, s){
  if(!x.attivita) return true;
  return x.attivita==='scuola' ? isSchoolSched(s) : x.attivita===s.label;
}
// applica le eccezioni del giorno alle attività di un membro: toglie quelle saltate, accorcia le altre
function applicaEccezioni(scheds, excs, memberId, dateStr){
  const xs=(excs||[]).filter(x=> x.member_id===memberId && dateStr>=x.start_date && dateStr<=x.end_date);
  const out=[];
  (scheds||[]).forEach(s=>{
    const mie=xs.filter(x=>excVale(x,s));
    if(mie.some(x=>!excParziale(x))) return;
    let st=s.start_time, en=s.end_time, tardi=false, prima=false;
    mie.forEach(x=>{
      if(x.entra_time && (!st || hhmm(x.entra_time)>hhmm(st))){ st=x.entra_time; tardi=true; }
      if(x.esce_time && (!en || hhmm(x.esce_time)<hhmm(en))){ en=x.esce_time; prima=true; }
    });
    if(st && en && hhmm(st)>=hhmm(en)) return;
    out.push((tardi||prima) ? { ...s, start_time:st, end_time:en, tardi, prima } : s);
  });
  return out;
}
function eccezioniDi(memberId, dateStr){
  return (calExceptions||[]).filter(x=> x.member_id===memberId && dateStr>=x.start_date && dateStr<=x.end_date);
}
function excTesto(x){
  if(x.motivo==='malattia') return '🤒 Malattia';
  const cosa = x.attivita && x.attivita!=='scuola' ? x.attivita : 'scuola';
  let t;
  if(excParziale(x)) t=[x.entra_time?`Entra alle ${hhmm(x.entra_time)}`:'', x.esce_time?`Esce alle ${hhmm(x.esce_time)}`:''].filter(Boolean).join(', ');
  else if(x.attivita) t=`Niente ${cosa}`;
  else return x.note || (x.kind==='festa'?'Festa':x.kind==='assenza'?'Assenza':'Vacanza');
  return t + (x.note ? ` (${x.note})` : '');
}

// ---------- aggiorna quello che si vede dopo una modifica ----------
async function aggiornaImpegni(){
  if(state.cal.weekStart && state.cal.view) await applyCalView();
  else await loadSchedulesCal();
  loadTodayStates();
  loadHomeExtras();
}

// ============================================================
// ASSENZA: finestra per un bambino in un giorno
// ============================================================
let assCtx=null; // { memberId, giorno, exc, scelta }
async function openAssenza(memberId, dateStr){
  await loadSchedulesCal();
  const haScuola=(calSchedules||[]).some(s=>s.member_id===memberId && isSchoolSched(s) && !(s.end_date && s.end_date<dateStr));
  // assenza già segnata a mano per questo giorno (quelle nate da un appuntamento si cambiano dalla sua scheda)
  const exc=eccezioniDi(memberId, dateStr).find(x=>x.kind==='assenza' && !x.event_id) || null;
  const scelte=[['malattia','🤒 Malattia, resta a casa']];
  if(haScuola) scelte.push(['salta','🚫 Non va a scuola'],['entra','🕙 Entra più tardi'],['esce','🚪 Esce prima']);
  let scelta = !exc ? null : exc.motivo==='malattia' ? 'malattia' : exc.entra_time ? 'entra' : exc.esce_time ? 'esce' : 'salta';
  if(scelta && !scelte.some(([k])=>k===scelta)) scelta=null;
  assCtx={ memberId, giorno:dateStr, exc, scelta };
  $('ass-title').textContent=nomeDi(memberId);
  $('ass-sub').textContent=evDataLunga(dateStr);
  $('ass-dal').value=exc ? exc.start_date : dateStr;
  $('ass-al').value=exc ? exc.end_date : dateStr;
  $('ass-ora').value=exc ? hhmm(exc.entra_time||exc.esce_time) : '';
  const w=$('ass-scelte'); w.innerHTML='';
  scelte.forEach(([k,t])=>{
    const c=mk('button','sceltaq'+(scelta===k?' on':''),t); c.type='button';
    c.onclick=()=>{
      assCtx.scelta=k; w.querySelectorAll('.sceltaq').forEach(b=>b.classList.toggle('on', b===c));
      if(k==='entra'||k==='esce') $('ass-ora').value = k==='entra' ? '11:00' : '12:00';
      assOra();
    };
    w.appendChild(c);
  });
  assOra();
  const r=$('ass-rientro');
  r.style.display=exc?'block':'none';
  if(exc) r.textContent = exc.start_date<dateStr ? `Torna come sempre da ${giornoCorto(dateStr)}` : 'Togli: va come sempre';
  clearError('ass-error');
  $('ass-modal').classList.remove('hidden');
}
function assOra(){
  const k=assCtx.scelta, on=(k==='entra'||k==='esce');
  $('ass-ora-wrap').style.display=on?'block':'none';
  $('ass-ora-lbl').textContent = k==='esce' ? 'Esce alle' : 'Entra alle';
}
function closeAssenza(){ $('ass-modal').classList.add('hidden'); }
$('ass-cancel').addEventListener('click', closeAssenza);
$('ass-modal').addEventListener('click', e=>{ if(e.target.id==='ass-modal') closeAssenza(); });
$('ass-save').addEventListener('click', async ()=>{
  clearError('ass-error');
  const k=assCtx.scelta, dal=$('ass-dal').value, al=$('ass-al').value||dal, ora=$('ass-ora').value;
  if(!k){ showError('ass-error','Scegli cosa succede.'); return; }
  if(!dal || al<dal){ showError('ass-error','Controlla le date.'); return; }
  if((k==='entra'||k==='esce') && !ora){ showError('ass-error','Scrivi l\'ora.'); return; }
  const riga={
    member_id:assCtx.memberId, kind:'assenza', start_date:dal, end_date:al,
    motivo: k==='malattia' ? 'malattia' : null,
    attivita: k==='malattia' ? null : 'scuola',
    entra_time: k==='entra' ? ora : null, esce_time: k==='esce' ? ora : null,
  };
  const { error } = assCtx.exc
    ? await sb.from('schedule_exceptions').update(riga).eq('id', assCtx.exc.id)
    : await sb.from('schedule_exceptions').insert(riga);
  if(error){ showError('ass-error','Errore: '+error.message); return; }
  closeAssenza(); await aggiornaImpegni();
});
$('ass-rientro').addEventListener('click', async ()=>{
  const x=assCtx.exc; if(!x) return;
  const { error } = x.start_date<assCtx.giorno
    ? await sb.from('schedule_exceptions').update({ end_date:addDays(assCtx.giorno,-1) }).eq('id', x.id)
    : await sb.from('schedule_exceptions').delete().eq('id', x.id);
  if(error){ showError('ass-error','Errore: '+error.message); return; }
  closeAssenza(); await aggiornaImpegni();
});

// ============================================================
// SICK: turno segnato senza cancellarlo
// ============================================================
function isTurno(ev){ return ev.category==='lavoro' && !['off','ferie','sick'].includes(ev.duty_type||''); }
$('evv-sick').addEventListener('click', async ()=>{
  const ev=viewingEvent; if(!ev) return;
  const v=!ev.sick, b=$('evv-sick'); b.disabled=true;
  const { error } = await sb.from('events').update({ sick:v }).eq('id', ev.id);
  b.disabled=false;
  if(error){ alert('Errore: '+error.message); return; }
  ev.sick=v; openEventView(ev);
  await aggiornaImpegni();
});

// ============================================================
// CONFLITTI
// ============================================================
const LAVORO_PRIMA=60;   // minuti occupati prima del check-in
const DURATA_BASE=60;    // durata di un impegno senza ora di fine
const absMin = s => Date.parse(s.slice(0,16)+':00Z')/60000;
const daMin = m => new Date(m*60000).toISOString().slice(0,16);
const oraDi = m => daMin(m).slice(11,16);

// evento che finisce in un giorno diverso da quello d'inizio (viaggio)
const piuGiorni = e => !!e.end_at && evGiorno(e.end_at)>evGiorno(e.start_at);
// ora di rientro di un viaggio, '' se non è stata scelta (salvata come 23:59)
const oraRientro = e => { const t=(e.end_at||'').slice(11,16); return t==='23:59' || (e.all_day && t==='00:00') ? '' : t; };

// intervallo occupato da un evento, in minuti [inizio, fine]; null se non occupa un orario
function evIntervallo(e){
  const g1=evGiorno(e.start_at), g2=evGiorno(e.end_at)||g1;
  if(e.all_day){
    if(e.category!=='viaggio') return null;
    return [absMin(g1+'T00:00'), absMin((g2>g1?g2:g1)+'T'+(piuGiorni(e)&&oraRientro(e)||'23:59'))];
  }
  const a=absMin(e.start_at);
  let b=e.end_at ? absMin(e.end_at) : null;
  if(e.category==='lavoro'){
    const m=(e.note||'').match(/CO:\s*(\d{1,2}:\d{2})/);
    if(m){ b=absMin(g1+'T'+m[1].padStart(5,'0')); if(b<=a) b+=1440; }
    if(!b || b<=a) b=a+480;
  }
  if(!b || b<=a) b=a+DURATA_BASE;
  return [a,b];
}
const siTocca = (p,q)=> p[0]<q[1] && q[0]<p[1];

// tutto quello che tiene occupato un membro nell'intervallo (ev = l'evento da non contare)
function occupato(memberId, iv, eventi, ev){
  const out=[];
  eventi.forEach(e=>{
    if(ev && e.id===ev.id) return;
    if(e.category==='lavoro' && (!isTurno(e) || e.sick)) return;
    if(!isWholeFamily(e) && !eventMembers(e).includes(memberId)) return;
    const v=evIntervallo(e); if(!v) return;
    const lavoro=e.category==='lavoro';
    if(siTocca(iv, lavoro ? [v[0]-LAVORO_PRIMA, v[1]] : v)) out.push({ tipo:lavoro?'turno':'evento', e, iv:v, vicino:lavoro && !siTocca(iv,v) });
  });
  // scuola e attività; le eccezioni nate da questo stesso evento non contano
  const excs=(calExceptions||[]).filter(x=>!ev || x.event_id!==ev.id);
  for(let g=daMin(iv[0]).slice(0,10), n=0; g<=daMin(iv[1]).slice(0,10) && n<60; g=addDays(g,1), n++){
    schedulesOn(memberId, g, excs).forEach(s=>{
      if(!s.start_time) return;
      const v=[absMin(g+'T'+hhmm(s.start_time)), absMin(g+'T'+(hhmm(s.end_time)||'23:59'))];
      if(siTocca(iv,v)) out.push({ tipo:'orario', s, giorno:g, iv:v });
    });
  }
  return out;
}

async function analizzaEvento(ev){
  if(ev.category==='lavoro' || ev.category==='scuola' && ev.all_day) return null;
  const iv=evIntervallo(ev); if(!iv) return null;
  const g=evGiorno(ev.start_at);
  const [{ data, error }] = await Promise.all([
    sb.from('events').select('*').eq('household_id', state.household.id)
      .gte('start_at', addDays(g,-60)+'T00:00:00').lt('start_at', addDays(evGiorno(ev.end_at)||g,16)+'T00:00:00').order('start_at'),
    loadSchedulesCal(),
  ]);
  if(error) return null;
  const eventi=data||[];
  const chi=isWholeFamily(ev) ? state.members.filter(m=>!m.is_expected).map(m=>m.id) : eventMembers(ev);
  const conflitti=[], orari=[];
  chi.forEach(id=>{
    const visti=new Set();
    occupato(id, iv, eventi, ev).forEach(o=>{
      if(o.tipo!=='orario'){ conflitti.push({ id, ...o }); return; }
      if(ev.category==='scuola' && isSchoolSched(o.s)) return; // recita, uscita: è già a scuola
      const attivita=isSchoolSched(o.s) ? 'scuola' : o.s.label;
      if(visti.has(attivita)) return; visti.add(attivita);
      const exc=(calExceptions||[]).find(x=>x.event_id===ev.id && x.member_id===id && x.attivita===attivita) || null;
      orari.push({ id, attivita, exc, ...o });
    });
  });
  return { ev, iv, eventi, chi, conflitti, orari, soluzioni: soluzioni(ev, iv, eventi, chi, conflitti, orari) };
}

function soluzioni(ev, iv, eventi, chi, conflitti, orari){
  const sol={ persone:[], spostare:[], adulti:null };
  if(ev.all_day || piuGiorni(ev)) return sol;
  const libero=(id,v)=>occupato(id, v, eventi, ev).length===0;
  const adulti=state.members.filter(m=>m.member_type==='adulto' && !m.is_expected);
  const bimbi=chi.filter(id=>isChild(state.members.find(m=>m.id===id)));
  const adultiChi=adulti.filter(a=>chi.includes(a.id));
  if(bimbi.length){
    // un adulto occupato: lo sostituisce l'altro, o bastano gli altri
    [...new Set(conflitti.map(c=>c.id))].filter(id=>adultiChi.some(a=>a.id===id)).forEach(id=>{
      const resta=adultiChi.find(a=>a.id!==id && libero(a.id,iv));
      if(resta) sol.persone.push({ t:`👤 Va ${resta.display_name} senza ${nomeDi(id)}`, membri:chi.filter(x=>x!==id) });
      else adulti.filter(a=>!chi.includes(a.id) && libero(a.id,iv)).forEach(a=>
        sol.persone.push({ t:`👤 Va ${a.display_name} al posto di ${nomeDi(id)}`, membri:chi.map(x=>x===id?a.id:x) }));
    });
    // solo bambini nell'evento: chi li accompagna?
    if(!adultiChi.length){
      const occ=adulti.map(a=>({ a, o:occupato(a.id, iv, eventi, ev)[0] }));
      if(occ.some(x=>x.o)){
        sol.adulti=occ;
        occ.filter(x=>!x.o).forEach(x=>sol.persone.push({ t:`👤 Accompagna ${x.a.display_name}`, membri:[...chi, x.a.id] }));
      }
    }
  }
  const nessuno = sol.adulti && sol.adulti.every(x=>x.o);
  if(conflitti.length || orari.some(o=>!o.exc) || nessuno){
    const dur=iv[1]-iv[0], g=evGiorno(ev.start_at), adesso=new Date();
    const ora=absMin(todayYmd()+'T'+pad(adesso.getHours())+':'+pad(adesso.getMinutes()));
    const ok=a=>{
      const v=[a,a+dur];
      if(a<=ora || !chi.every(id=>libero(id,v))) return false;
      return !bimbi.length || adultiChi.length>0 || adulti.some(x=>libero(x.id,v));
    };
    // stesso giorno: il primo orario libero prima e il primo dopo, tra le 8 e le 19:30
    const base=absMin(g+'T00:00'), mezz=Math.round(iv[0]/30)*30;
    for(const verso of [-30,30]){
      for(let a=mezz+verso; a>=base+480 && a+dur<=base+1170; a+=verso){
        if(!siTocca([a,a+dur],iv) && ok(a)){ sol.spostare.push({ t:`🕒 Stesso giorno alle ${oraDi(a)}`, a }); break; }
      }
    }
    // stessa ora, primo giorno libero nelle due settimane dopo (feriale se lo era)
    for(let n=1;n<=14;n++){
      const d=addDays(g,n); if(isWeekend(d) && !isWeekend(g)) continue;
      if(ok(iv[0]+n*1440)){ sol.spostare.push({ t:`📅 ${giornoCorto(d)} alle ${oraDi(iv[0])}`, a:iv[0]+n*1440 }); break; }
    }
  }
  return sol;
}

function occTesto(o){
  if(o.tipo==='turno'){
    const riserva=/standby casa/i.test(o.e.note||'');
    const base=`${riserva?'è di riserva a casa':'è al lavoro'} (${o.e.title}, ${oraDi(o.iv[0])}–${oraDi(o.iv[1])})`;
    return o.vicino ? `ha il check-in alle ${oraDi(o.iv[0])}: troppo vicino` : base;
  }
  if(o.tipo==='orario') return `ha ${o.s.label||'attività'} ${hhmm(o.s.start_time)}–${hhmm(o.s.end_time)}`;
  if(o.e.all_day || piuGiorni(o.e)) return `è via (${o.e.title})`;
  return `ha già "${o.e.title}" ${oraDi(o.iv[0])}–${oraDi(o.iv[1])}`;
}
function serveAvviso(a){
  return !!a && (a.conflitti.length>0 || a.orari.some(o=>!o.exc) || !!a.soluzioni.adulti);
}

// riquadro nella scheda evento
let avvisoN=0;
async function mostraAvvisi(ev, dati){
  const w=$('evv-avvisi'), n=++avvisoN;
  w.innerHTML=''; w.classList.add('hidden');
  const a = dati || await analizzaEvento(ev);
  if(n!==avvisoN || viewingEvent!==ev || !a) return;
  if(!serveAvviso(a) && !a.orari.length) return;
  w.classList.remove('hidden');
  const S=a.soluzioni;

  if(a.conflitti.length || S.adulti){
    w.appendChild(mk('div','avv-t','⚠️ Si sovrappone'));
    a.conflitti.forEach(c=>w.appendChild(mk('div','avv-r',`${nomeDi(c.id)} ${occTesto(c)}`)));
    if(S.adulti) S.adulti.forEach(x=>w.appendChild(mk('div','avv-r', x.o ? `${x.a.display_name} ${occTesto(x.o)}` : `${x.a.display_name} può accompagnare`)));
  }

  // scuola e attività: salta, entra tardi, esce prima, va lo stesso
  a.orari.forEach(o=>{
    const nome=nomeDi(o.id), scuola=o.attivita==='scuola';
    w.appendChild(mk('div','avv-t',`${scuola?'🎒':'🤸'} ${nome} ha ${o.s.label||'attività'} ${hhmm(o.s.start_time)}–${hhmm(o.s.end_time)}`));
    w.appendChild(mk('div','avv-r', scuola ? 'Salta la scuola o va in ritardo?' : 'Salta o va in ritardo?'));
    const riga=mk('div','avv-b'); w.appendChild(riga);
    const st=absMin(o.giorno+'T'+hhmm(o.s.start_time)), en=absMin(o.giorno+'T'+hhmm(o.s.end_time));
    const attuale = !o.exc ? null : o.exc.entra_time ? 'entra' : o.exc.esce_time ? 'esce' : 'salta';
    const salva=async (k, ora)=>{
      const dati={ member_id:o.id, kind:'assenza', event_id:ev.id, attivita:o.attivita, note:ev.title, motivo:null,
        start_date:evGiorno(ev.start_at), end_date:evGiorno(ev.end_at)||evGiorno(ev.start_at),
        entra_time:k==='entra'?ora:null, esce_time:k==='esce'?ora:null };
      let error=null;
      if(k==='va'){ if(o.exc) ({ error }=await sb.from('schedule_exceptions').delete().eq('id', o.exc.id)); }
      else if(o.exc) ({ error }=await sb.from('schedule_exceptions').update(dati).eq('id', o.exc.id));
      else ({ error }=await sb.from('schedule_exceptions').insert(dati));
      if(error){ alert('Errore: '+error.message); return; }
      await aggiornaImpegni();
      if(k==='va' && !a.conflitti.length && !S.adulti && a.orari.length===1){ closeEventView(); return; }
      if(viewingEvent===ev) mostraAvvisi(ev);
    };
    const b=(k,t,f)=>{ const x=mk('button','sceltaq'+(attuale===k?' on':''),t); x.type='button'; x.onclick=f; riga.appendChild(x); };
    b('salta', scuola?'Salta la scuola':'Salta', ()=>salva('salta'));
    if(!ev.all_day && !piuGiorni(ev)){
      // mezz'ora per lo spostamento, arrotondata al quarto d'ora; proposta solo se resta almeno un'ora
      const entra=Math.ceil((a.iv[1]+30)/15)*15, esce=Math.floor((a.iv[0]-30)/15)*15;
      if(entra<=en-60 || attuale==='entra') b('entra', attuale==='entra'?`Entra alle ${hhmm(o.exc.entra_time)}`:`Entra tardi (${oraDi(entra)})`, ()=>salva('entra', oraDi(entra)));
      if(esce>=st+60 || attuale==='esce') b('esce', attuale==='esce'?`Esce alle ${hhmm(o.exc.esce_time)}`:`Esce prima (${oraDi(esce)})`, ()=>salva('esce', oraDi(esce)));
    }
    b('va','Va come sempre', ()=>salva('va'));
    if(attuale==='entra'||attuale==='esce'){
      const r=mk('label','avv-ora', attuale==='entra'?'Cambia ora di entrata ':'Cambia ora di uscita ');
      const i=mk('input','field'); i.type='time'; i.value=hhmm(o.exc.entra_time||o.exc.esce_time);
      i.onchange=()=>{ if(i.value) salva(attuale, i.value); };
      r.appendChild(i); w.appendChild(r);
    }
  });

  // soluzioni: chi va al posto di chi, oppure un altro orario
  const cambia=async campi=>{
    const { data, error } = await sb.from('events').update(campi).eq('id', ev.id).select().single();
    if(error){ alert('Errore: '+error.message); return; }
    await pulisciCollegate(data);
    if(evGiorno(data.start_at)!==evGiorno(ev.start_at) && state.cal.weekStart){
      state.cal.selDate=evGiorno(data.start_at); state.cal.weekStart=mondayOf(state.cal.selDate);
    }
    openEventView(data);
    await aggiornaImpegni();
  };
  if(S.persone.length || S.spostare.length){
    w.appendChild(mk('div','avv-t','Soluzioni'));
    const r=mk('div','avv-b'); w.appendChild(r);
    S.persone.forEach(p=>{ const x=mk('button','sceltaq',p.t); x.type='button';
      x.onclick=()=>cambia({ member_ids:p.membri, member_id:p.membri.length===1?p.membri[0]:null, ...(ev.category==='famiglia'?{ category:'appuntamento' }:{}) });
      r.appendChild(x); });
    S.spostare.forEach(p=>{ const x=mk('button','sceltaq',p.t); x.type='button';
      x.onclick=()=>{
        if(!confirm(`Spostare "${ev.title}"?\n\n${p.t.replace(/^\S+\s/,'')}\n\nRicorda di avvisare anche chi ti aspetta.`)) return;
        const dur=ev.end_at ? absMin(ev.end_at)-absMin(ev.start_at) : null;
        cambia({ start_at:daMin(p.a)+':00', end_at:dur!=null ? daMin(p.a+dur)+':00' : null });
      };
      r.appendChild(x); });
  } else if(a.conflitti.length){
    w.appendChild(mk('div','avv-r','Non trovo un orario libero vicino: puoi cambiarlo con Modifica.'));
  }
  if(a.conflitti.length || S.adulti){
    const x=mk('button','sceltaq','Lascia così'); x.type='button'; x.onclick=closeEventView;
    const r=mk('div','avv-b'); r.appendChild(x); w.appendChild(r);
  }
}

// toglie le eccezioni di scuola nate da un evento che non dà più fastidio (nuovo orario, persone cambiate)
async function pulisciCollegate(ev, dati){
  const { data } = await sb.from('schedule_exceptions').select('id,member_id,attivita').eq('event_id', ev.id);
  let tolte=0;
  if(!data || !data.length) return tolte;
  const a=dati || await analizzaEvento(ev);
  for(const x of data){
    if(a && a.orari.some(o=>o.id===x.member_id && o.attivita===x.attivita)) continue;
    await sb.from('schedule_exceptions').delete().eq('id', x.id);
    tolte++;
  }
  return tolte;
}

// dopo il salvataggio: se c'è qualcosa da decidere apre la scheda con l'avviso
async function controllaDopoSalva(ev){
  if(!ev) return;
  try{
    const a=await analizzaEvento(ev);
    if(await pulisciCollegate(ev, a)) await applyCalView();
    if(serveAvviso(a)) openEventView(ev, a);
  }catch(err){ console.warn('controllo conflitti', err); }
}

// dopo l'import del roster: impegni già segnati che cadono nei turni nuovi
async function conflittiRoster(date){
  try{
    const g=[...date].sort(), oggi=todayYmd();
    const { data } = await sb.from('events').select('*').eq('household_id', state.household.id)
      .gte('start_at', addDays(g[0],-60)+'T00:00:00').lt('start_at', addDays(g[g.length-1],1)+'T00:00:00').order('start_at');
    const me=state.me && state.me.id, tutti=data||[];
    return tutti.filter(e=>e.category!=='lavoro' && !e.all_day && evGiorno(e.start_at)>=oggi && g.includes(evGiorno(e.start_at))
      && (isWholeFamily(e) || eventMembers(e).includes(me)) && occupato(me, evIntervallo(e), tutti, e).some(o=>o.tipo==='turno'));
  }catch(err){ return []; }
}
