// ============================================================
// MAGS su PC: impegni scritti dentro i giorni del calendario e tastiera.
// Su schermi stretti (iPhone) non cambia niente.
// ============================================================
const PC_LARGO = window.matchMedia('(min-width:1000px)');
function suPc(){ return PC_LARGO.matches; }

// impegni scritti nella casella del giorno: turni e appuntamenti, ordine M A G S
// (scuola e attività di ogni settimana restano nei bordi e nell'elenco del giorno)
function pcImpegni(dateStr, evs, max){
  if(!suPc()) return '';
  const peso=e=>isWholeFamily(e) ? 9 : Math.min(8, ...eventMembers(e).map(ordineMags));
  const list=evs.filter(e=>!(e.category==='lavoro' && !e.sick && ['off','ferie'].includes(e.duty_type)))
    .sort((a,b)=>peso(a)-peso(b) || (a.start_at||'').localeCompare(b.start_at||''));
  const vis = list.length>max ? list.slice(0,max-1) : list;
  const righe=vis.map(e=>{
    const ci=(e.note||'').match(/CI:\s*(\d{2}:\d{2})/);
    const primo=(e.start_at||'').slice(0,10)===dateStr;
    const ora = !primo || e.all_day ? '' : ci ? ci[1] : (e.start_at||'').slice(11,16);
    const testo=`${ora?ora+' ':''}${e.title||''}`;
    return `<div title="${escapeHtml(testo)}">${eventChip(e)}<span class="pc-t${e.sick?' pc-rosso':''}">${e.sick?'🤒 ':''}${escapeHtml(testo)}</span></div>`;
  });
  if(list.length>vis.length) righe.push(`<div class="pc-altri">+${list.length-vis.length} altri</div>`);
  return `<span class="pc-ev">${righe.join('')}</span>`;
}

// finestra allargata o ristretta oltre la soglia: ridisegna il calendario aperto
PC_LARGO.addEventListener('change', ()=>{
  if(!state.household || !$('v-cal').classList.contains('on')) return;
  if(state.cal.view==='mese') renderMonth(); else if(state.cal.view==='settimana') renderWeek();
});

$('pc-settings').addEventListener('click', ()=>$('home-open-settings').click());

// tastiera: Esc chiude la finestra, 1-5 cambia sezione, N nuovo evento, frecce nel calendario
document.addEventListener('keydown', e=>{
  if(!suPc() || e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if($('home').classList.contains('hidden')) return;
  const aperte=[...document.querySelectorAll('.modal:not(.hidden)')].filter(m=>m.offsetParent!==null || m.getClientRects().length);
  if(aperte.length){
    if(e.key!=='Escape') return;
    // usa il pulsante di chiusura della finestra, così si comporta come il tocco
    const b=[...aperte[aperte.length-1].querySelectorAll('button')].find(x=>/^(annulla|chiudi|più tardi|✕)$/i.test(x.textContent.trim()) && x.getClientRects().length);
    if(b){ e.preventDefault(); b.click(); }
    return;
  }
  if(e.target.matches && e.target.matches('input,textarea,select,[contenteditable]')) return;
  const inAgenda=$('v-cal').classList.contains('on') && $('cal-agenda').classList.contains('on');
  if(/^[1-5]$/.test(e.key)){ const t=document.querySelectorAll('#tabbar .tab[data-v]')[+e.key-1]; if(t) t.click(); }
  else if(e.key.toLowerCase()==='n' && inAgenda){ e.preventDefault(); openEventModal(null); }
  else if(inAgenda && e.key==='ArrowLeft') calNavigate(-1);
  else if(inAgenda && e.key==='ArrowRight') calNavigate(1);
});
