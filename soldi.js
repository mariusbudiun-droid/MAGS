// ============================================================
// MAGS — Sezione Soldi (finanze)
// conti, categorie, movimenti, budget, bollette, obiettivi
// ============================================================
const soldi = { accounts: [], categories: [], transactions: [], budgets: [], bills: [], goals: [] };

// palette per le icone-categoria (come nel mockup)
const CAT_PALETTE = ['#5b6cff','#ffaa3c','#22b8a6','#ff5e9c','#9d7bff','#ff7a4f','#1fb46b','#5ea8ff'];
function catColor(cat){
  const i = soldi.categories.findIndex(c=>c.id===cat?.id);
  return CAT_PALETTE[(i<0?0:i) % CAT_PALETTE.length];
}

const DEFAULT_ACCOUNTS = [
  { name:'Conto comune', kind:'comune', icon:'🏦' },
  { name:'Risparmi', kind:'risparmi', icon:'🐷' },
];
const DEFAULT_CATEGORIES = [
  { name:'Casa', icon:'🏠' }, { name:'Spesa', icon:'🛒' },
  { name:'Bimbi', icon:'👶' }, { name:'Auto', icon:'🚗' },
  { name:'Bollette', icon:'💡' }, { name:'Svago', icon:'🎉' },
];

function eur(n){ return '€ ' + (Math.round((+n||0)*100)/100).toLocaleString('it-IT',{minimumFractionDigits:0,maximumFractionDigits:2}); }

// riquadro "Da classificare" (spese Apple Pay arrivate dal Comando rapido)
function renderDaClassificare(){
  const lista=(soldi.transactions||[]).filter(t=>t.da_classificare);
  ['sol-daclass','mov-daclass'].forEach(id=>{
    const w=$(id); if(!w) return;
    if(!lista.length){ w.style.display='none'; w.innerHTML=''; return; }
    w.style.display='block';
    w.innerHTML=`<div class="card" style="padding:12px 16px;margin:12px 0;border:2px solid var(--accent);">
      <div style="font-weight:800;margin-bottom:6px;">🧾 Da classificare (${lista.length})</div></div>`;
    const card=w.firstElementChild;
    lista.forEach(t=>{
      const d=new Date((t.tx_date||'')+'T12:00:00').toLocaleDateString('it-IT',{day:'numeric',month:'short'});
      const row=document.createElement('div'); row.className='tx'; row.style.cursor='pointer';
      row.innerHTML=`<div><div class="ti">${t.merchant||t.description||'Apple Pay'}</div><div class="tm">${d} · tocca per scegliere la busta</div></div>
        <div class="ta neg">−${eur(t.amount).replace('€ ','')}</div>`;
      row.onclick=()=>openSpesa(t);
      card.appendChild(row);
    });
  });
}

async function openSoldi(){
  await loadSoldiAll();
  // conti a parti separate con un saldo proprio rimasto (es. Bambini): riallinea dai movimenti
  if(soldi.accounts.some(a=>CONTI_PARTI_SEPARATE.includes(a.name) && +a.balance)){
    try{ await syncBalancesFromLedger(); await loadSoldiAll(); }catch(e){ console.warn('riallineamento conti', e); }
  }
  renderPanoramica();
  renderMovimenti();
  renderBudget();
  renderBollette();
  renderDaClassificare();
  renderObiettivi();
  renderConti();
  renderCategorie();
}

async function loadSoldiAll(){
  const hid = state.household.id;
  // conti — crea default se mancano
  let { data: acc } = await sb.from('accounts').select('*').eq('household_id', hid).order('sort_order');
  if(!acc || acc.length===0){
    const toIns = DEFAULT_ACCOUNTS.map((a,i)=>({ household_id:hid, name:a.name, kind:a.kind, icon:a.icon, sort_order:i, balance:0 }));
    ({ data: acc } = await sb.from('accounts').insert(toIns).select());
  }
  soldi.accounts = acc||[];
  // categorie — crea default se mancano
  // categorie: servono solo per i nomi delle buste vecchie (non se ne creano più)
  const { data: cats } = await sb.from('categories').select('*').eq('household_id', hid).order('sort_order');
  soldi.categories = cats||[];

  const [{ data: tx }, { data: bud }, { data: bills }, { data: goals }] = await Promise.all([
    sb.from('transactions').select('*').eq('household_id', hid).order('tx_date',{ascending:false}).limit(500),
    sb.from('budgets').select('*').eq('household_id', hid).order('sort_order'),
    sb.from('recurring_bills').select('*').eq('household_id', hid).eq('active',true).order('next_due'),
    sb.from('savings_goals').select('*').eq('household_id', hid).order('sort_order'),
  ]);
  soldi.transactions = tx||[];
  soldi.budgets = bud||[];
  // bollette: nascondi quelle la cui scadenza è passata da più di 30 giorni
  const limite = new Date(Date.now() - 30*86400000).toISOString().slice(0,10);
  soldi.bills = (bills||[]).filter(b => !b.next_due || b.next_due >= limite);
  // quelle ferme da più di 30 giorni: si vedono solo nel gruppo "Scadute" (per aggiornarle o eliminarle)
  soldi.oldBills = (bills||[]).filter(b => b.next_due && b.next_due < limite);
  soldi.goals = goals||[];
}

function catById(id){ return soldi.categories.find(c=>c.id===id); }
// BUSTE: nome, icona e colore propri (le vecchie buste ripiegano sulla categoria collegata)
function bustaName(b){ if(!b) return 'Busta'; if(b.name) return b.name; const c=catById(b.category_id); return c?c.name:'Busta'; }
function bustaIcon(b){ if(!b) return '🧧'; if(b.icon) return b.icon; const c=catById(b.category_id); return (c&&c.icon)||'🧧'; }
function bustaColor(b){ const i=soldi.budgets.findIndex(x=>x.id===(b&&b.id)); return CAT_PALETTE[(i<0?0:i)%CAT_PALETTE.length]; }
function isAccantonamento(b){ return !!b && b.kind==='accantonamento'; }
// conto a cui appartiene una busta (vuoto = conto comune)
function contoComune(){ return soldi.accounts.find(a=>a.kind==='comune')||soldi.accounts[0]; }
function contoDiBusta(b){ return (b && b.account_id && soldi.accounts.find(a=>a.id===b.account_id)) || contoComune(); }
// conti le cui parti NON si vedono nella scheda Buste (si gestiscono toccando il conto)
const CONTI_FUORI_DA_BUSTE=['Risparmi','Bambini'];
// conti le cui parti in banca sono conti separati (bonifico per ciascuna parte)
const CONTI_PARTI_SEPARATE=['Bambini'];
function bustaNascosta(b){ const c=contoDiBusta(b); return isAccantonamento(b) && !!c && c.kind!=='comune' && CONTI_FUORI_DA_BUSTE.includes(c.name); }
function busteDelConto(a){ const com=contoComune(); return soldi.budgets.filter(b=>{ const c=contoDiBusta(b); return c && a && c.id===a.id; }); }
function thisMonthTx(){
  const ym = new Date().toISOString().slice(0,7);
  return soldi.transactions.filter(t=> (t.tx_date||'').slice(0,7)===ym );
}

// ---------- PANORAMICA ----------
function renderPanoramica(){
  // risparmi = conti Risparmi e Bambini (liberi + accantonamenti): non sono buste
  const isRisp = a => !!a && a.kind!=='comune' && CONTI_FUORI_DA_BUSTE.includes(a.name);
  const inConti = soldi.accounts.filter(a=>!isRisp(a)).reduce((s,a)=>s + (+a.balance||0), 0);
  const inBuste = soldi.budgets.filter(b=>!isRisp(contoDiBusta(b))).reduce((s,b)=>s + (+b.balance||0), 0);
  const inRisp = soldi.accounts.filter(isRisp).reduce((s,a)=>s + (+a.balance||0), 0)
               + soldi.budgets.filter(b=>isRisp(contoDiBusta(b))).reduce((s,b)=>s + (+b.balance||0), 0);
  const total = inConti + inBuste + inRisp;
  $('sol-total').textContent = eur(total);
  if($('sol-free')) $('sol-free').textContent = eur(inConti);
  if($('sol-inbuste')) $('sol-inbuste').textContent = eur(inBuste);
  if($('sol-risp')) $('sol-risp').textContent = eur(inRisp);
  const tm = thisMonthTx();
  const isCorrezione = t => (t.description||'').startsWith('Correzione saldo');
  const inc = tm.filter(t=>t.kind==='entrata' && !isCorrezione(t)).reduce((s,t)=>s+(+t.amount||0),0);
  const out = tm.filter(t=>t.kind==='uscita' && !isCorrezione(t)).reduce((s,t)=>s+(+t.amount||0),0);
  $('sol-in').textContent = eur(inc);
  $('sol-out').textContent = eur(out);

  // spese del mese per busta
  const wrap=$('sol-bycat'); if(!wrap) return; wrap.innerHTML='';
  const byBud={};
  tm.filter(t=>t.kind==='uscita' && !isCorrezione(t)).forEach(t=>{ const k=t.from_budget||'_'; byBud[k]=(byBud[k]||0)+(+t.amount||0); });
  const entries=Object.entries(byBud).sort((a,b)=>b[1]-a[1]);
  if(entries.length===0){ wrap.innerHTML='<div class="sol-empty">Nessuna spesa questo mese.</div>'; return; }
  entries.forEach(([bid,amt])=>{
    const b=soldi.budgets.find(x=>String(x.id)===String(bid));
    const col=b?bustaColor(b):'#7a85a8';
    const row=document.createElement('div'); row.className='cat';
    row.innerHTML=`<div class="ci" style="background:color-mix(in srgb,${col} 18%,transparent)">${b?bustaIcon(b):'🏦'}</div>
      <div><div class="cn">${b?bustaName(b):'Dal conto (senza busta)'}</div></div>
      <div class="camt">${eur(amt)}</div>`;
    wrap.appendChild(row);
  });
}

// ---------- MOVIMENTI ----------
let movMonthsBack = 0; // 0 = solo mese corrente
function movMonthKey(dateStr){ return (dateStr||'').slice(0,7); } // YYYY-MM
function movMonthKeyBack(n){ const d=new Date(); d.setDate(1); d.setMonth(d.getMonth()-n); return d.toISOString().slice(0,7); }
function movMonthLabel(key){ const [y,m]=key.split('-'); const d=new Date(+y,+m-1,1); const s=d.toLocaleDateString('it-IT',{month:'long',year:'numeric'}); return s.charAt(0).toUpperCase()+s.slice(1); }

let movFilter='tutti';
function renderMovFilter(){
  const sel=$('mov-filter'); if(!sel) return;
  const opts=[['tutti','Tutti i movimenti'],['detraibili','🧾 Solo detraibili (730)'],
    ...soldi.budgets.map(b=>[String(b.id), `${bustaIcon(b)} ${bustaName(b)}`]), ['conto','🏦 Senza busta']];
  if(!opts.some(o=>o[0]===movFilter)) movFilter='tutti';
  sel.innerHTML=opts.map(([v,l])=>`<option value="${v}"${v===movFilter?' selected':''}>${l}</option>`).join('');
}
function movMatches(t){
  if(movFilter==='tutti') return true;
  if(movFilter==='detraibili') return !!t.detraibile;
  if(movFilter==='conto') return !t.from_budget && !t.to_budget;
  return String(t.from_budget)===movFilter || String(t.to_budget)===movFilter;
}
function renderMovimenti(){
  renderMovFilter();
  const wrap=$('sol-txlist'); wrap.innerHTML='';
  const txs=(soldi.transactions||[]).filter(movMatches);
  const tot=$('mov-total');
  if(tot){
    if(movFilter==='detraibili'){
      // totale per anno: utile per il 730
      const perAnno={};
      txs.filter(t=>t.kind==='uscita').forEach(t=>{ const y=(t.tx_date||'').slice(0,4); perAnno[y]=(perAnno[y]||0)+(+t.amount||0); });
      const righe=Object.entries(perAnno).sort((a,b)=>b[0].localeCompare(a[0]));
      tot.innerHTML=righe.length?righe.map(([y,v])=>`Detraibili ${y}: <b>${eur(v)}</b>`).join(' · '):'';
      tot.style.display=righe.length?'block':'none';
    } else tot.style.display='none';
  }
  if(txs.length===0){ wrap.innerHTML=`<div class="sol-empty">${movFilter==='tutti'?'Nessun movimento. Tocca + per aggiungere.':'Nessun movimento con questo filtro.'}</div>`; return; }
  // con un filtro attivo mostro tutti i mesi; senza filtro un mese alla volta
  const cutoff = movFilter==='tutti' ? movMonthKeyBack(movMonthsBack) : '0000-00';
  const visible=txs.filter(t=>movMonthKey(t.tx_date)>=cutoff);
  if(visible.length===0){ wrap.innerHTML='<div class="sol-empty">Nessun movimento in questo periodo.</div>'; }
  let curMonth=null;
  visible.forEach(t=>{
    const mk=movMonthKey(t.tx_date);
    if(mk!==curMonth){
      curMonth=mk;
      const h=document.createElement('div'); h.className='mov-month'; h.textContent=movMonthLabel(mk);
      wrap.appendChild(h);
    }
    const bu=soldi.budgets.find(x=>x.id===(t.from_budget||t.to_budget));
    const c=bu?{ name:bustaName(bu) }:null;
    const sign = t.kind==='entrata' ? 'pos' : (t.kind==='uscita'?'neg':'');
    const pref = t.kind==='entrata'?'+':(t.kind==='uscita'?'−':'');
    const d = new Date((t.tx_date||'')+'T12:00:00').toLocaleDateString('it-IT',{day:'numeric',month:'short'});
    const row=document.createElement('div'); row.className='tx';
    row.innerHTML=`<div><div class="ti">${t.detraibile?'🧾 ':''}${t.description||(c?c.name:'Movimento')}</div>
      <div class="tm">${d} · ${t.kind}${c?' · '+c.name:''}</div></div>
      <div class="ta ${sign}">${pref}${eur(t.amount).replace('€ ','')}</div>`;
    row.onclick=()=>openTxModal(t);
    wrap.appendChild(row);
  });
  if(movFilter!=='tutti') return;
  // pulsante: mostra il mese precedente
  const hasOlder=txs.some(t=>movMonthKey(t.tx_date)<cutoff);
  if(hasOlder){
    const prevKey=movMonthKeyBack(movMonthsBack+1);
    const btn=document.createElement('button'); btn.className='btn-ghost'; btn.style.marginTop='10px';
    btn.textContent='↓ Mostra '+movMonthLabel(prevKey);
    btn.onclick=()=>{ movMonthsBack++; renderMovimenti(); };
    wrap.appendChild(btn);
  }
}
{ const _mf=$('mov-filter'); if(_mf) _mf.addEventListener('change', e=>{ movFilter=e.target.value; renderMovimenti(); }); }

// ---------- BUSTE (ex budget) ----------
function renderBudget(){
  const wrap=$('sol-budgetlist'); wrap.innerHTML='';
  if(soldi.budgets.length===0){ wrap.innerHTML='<div class="sol-empty">Nessuna busta. Tocca + Nuova per crearne una.</div>'; return; }
  const gruppi=[['Del mese', soldi.budgets.filter(b=>!isAccantonamento(b))]];
  soldi.accounts.forEach(a=>{
    const acc=soldi.budgets.filter(b=>isAccantonamento(b) && contoDiBusta(b)?.id===a.id && !bustaNascosta(b));
    if(acc.length) gruppi.push([a.kind==='comune'?'Accantonamenti':`${a.icon||'🏦'} ${a.name}`, acc]);
  });
  const restanti=soldi.budgets.filter(b=>isAccantonamento(b) && !contoDiBusta(b));
  if(restanti.length) gruppi.push(['Accantonamenti', restanti]);
  for(let k=gruppi.length-1;k>=0;k--) if(!gruppi[k][1].length) gruppi.splice(k,1);
  gruppi.forEach(([titolo,lista],gi)=>{
    if(gruppi.length>1){
      const h=document.createElement('div'); h.className='mov-month'; h.textContent=titolo;
      if(gi>0) h.style.marginTop='14px';
      wrap.appendChild(h);
    }
    lista.forEach(b=>{
      const col=bustaColor(b);
      const bal=+b.balance||0, limit=+b.monthly_limit||0;
      const sforata=bal<0;
      let pct, sub;
      if(isAccantonamento(b)){
        const tgt=+b.target_amount||0;
        pct = tgt>0 ? Math.max(0,Math.min(100,Math.round(bal/tgt*100))) : 0;
        sub = `+${eur(limit)} al mese`+(tgt>0?` · traguardo ${eur(tgt)}`:'');
      } else {
        const usato=Math.max(0, limit-bal);
        pct = limit>0?Math.min(100,Math.round(usato/limit*100)):0;
        sub = `${sforata?'⚠️ busta sforata · ':''}nella busta ${eur(bal)} di ${eur(limit)}`;
      }
      const item=document.createElement('div'); item.className='budget-item';
      item.innerHTML=`<div class="bh"><span>${bustaIcon(b)} ${bustaName(b)}</span>
        <span class="amt" style="${sforata?'color:#e23b5a':''}">${eur(bal)} <span style="color:var(--ink-soft);font-weight:600">${isAccantonamento(b)?'da parte':'disp.'}</span></span></div>
        <div class="bar"><i style="width:${pct}%;background:${(!isAccantonamento(b)&&bal<=0)?'#e23b5a':col}"></i></div>
        <div class="bsub">${sub}${(()=>{ const a=bustaAvviso(b); return a?` · ${a.badge}`:''; })()}</div>`;
      item.style.cursor='pointer';
      item.onclick=()=>openBustaDetail(b);
      wrap.appendChild(item);
    });
  });
}

let currentBusta=null;
function openBustaDetail(b){
  currentBusta=b;
  const col=bustaColor(b);
  const bal=+b.balance||0, limit=+b.monthly_limit||0;
  const usato=Math.max(0,limit-bal);
  const pct=limit>0?Math.min(100,Math.round(usato/limit*100)):0;
  const sforata=bal<0;
  $('busta-title').textContent=`${bustaIcon(b)} ${bustaName(b)}`;
  $('busta-head').innerHTML=`
    <div style="display:flex;justify-content:space-between;align-items:baseline;">
      <span style="font-family:var(--mono);font-size:22px;font-weight:800;${sforata?'color:#e23b5a':''}">${eur(bal)}</span>
      <span style="color:var(--ink-soft);font-size:13px;">di ${eur(limit)}</span>
    </div>
    <div class="bar" style="margin-top:8px;"><i style="width:${pct}%;background:${bal<=0?'#e23b5a':col}"></i></div>
    <div style="color:var(--ink-soft);font-size:12px;margin-top:6px;">${sforata?'⚠️ busta sforata · ':''}usato ${eur(usato)} questo ciclo</div>`;
  // movimenti collegati a questa busta (entrate e uscite)
  const txs=soldi.transactions.filter(t=>t.from_budget===b.id||t.to_budget===b.id);
  const list=$('busta-txlist');
  if(!txs.length){ list.innerHTML='<div class="sol-empty">Nessun movimento su questa busta.</div>'; }
  else {
    list.innerHTML='';
    txs.slice(0,60).forEach(t=>{
      const entra = t.to_budget===b.id; // soldi entrati nella busta
      const sign = entra?'pos':'neg';
      const pref = entra?'+':'−';
      const d=new Date((t.tx_date||'')+'T12:00:00').toLocaleDateString('it-IT',{day:'numeric',month:'short'});
      const row=document.createElement('div'); row.className='tx';
      row.innerHTML=`<div><div class="ti">${t.description||'Movimento'}</div>
        <div class="tm">${d} · ${t.kind}</div></div>
        <div class="ta ${sign}">${pref}${eur(t.amount).replace('€ ','')}</div>`;
      list.appendChild(row);
    });
  }
  { const c=contoDiBusta(b); $('busta-take').style.display = (c && CONTI_PARTI_SEPARATE.includes(c.name)) ? 'none' : ''; }
  // avviso: sforata spesso / avanza sempre
  const av=bustaAvviso(b), avw=$('busta-avviso');
  if(av){
    avw.innerHTML=`<div class="card" style="padding:12px 14px;margin-top:12px;font-size:13px;">${av.badge} ${av.testo}
      <button class="btn-ghost" id="busta-avviso-ok" style="margin-top:8px;">Imposta ${eur(av.nuovo)}</button></div>`;
    $('busta-avviso-ok').onclick=async ()=>{
      const { error } = await sb.from('budgets').update({ monthly_limit:av.nuovo }).eq('id', b.id);
      if(error){ alert('Errore: '+error.message); return; }
      $('busta-modal').classList.add('hidden');
      await loadSoldiAll(); renderBudget();
    };
  } else avw.innerHTML='';
  $('busta-modal').classList.remove('hidden');
}
$('busta-close').addEventListener('click', ()=>$('busta-modal').classList.add('hidden'));
const bustaAction=(opt)=>()=>{ $('busta-modal').classList.add('hidden'); if(currentBusta) manageBusta(currentBusta, opt); };
$('busta-add').addEventListener('click', bustaAction('1'));
$('busta-take').addEventListener('click', bustaAction('2'));
$('busta-del').addEventListener('click', bustaAction('4'));
$('busta-fix').addEventListener('click', bustaAction('5'));
$('busta-edit').addEventListener('click', ()=>{ $('busta-modal').classList.add('hidden'); if(currentBusta) openBudgetEdit(currentBusta); });

async function manageBusta(b, forced){
  const c=catById(b.category_id);
  const bal=+b.balance||0;
  const nome=bustaName(b);
  const scelta = forced!=null ? forced : await numPrompt(
    `Busta "${nome}" — dentro ci sono ${eur(bal)} (budget ${eur(+b.monthly_limit||0)}).\n\n`+
    `Scrivi il NUMERO dell'azione:\n`+
    `1 — Aggiungi soldi dal conto\n`+
    `2 — Togli soldi e rimettili nel conto\n`+
    `3 — Reset busta (azzera e reimposta budget)\n`+
    `4 — Elimina busta\n`+
    `5 — Correggi saldo (senza toccare il conto)`
  );
  if(scelta===null) return;
  const corrente=contoDiBusta(b);
  const risparmi=soldi.accounts.find(a=>a.kind==='risparmi');
  const hid=state.household.id;
  const opt=scelta.trim();

  try{
    if(opt==='1' && corrente && CONTI_PARTI_SEPARATE.includes(corrente.name)){
      const amt=parseFloat((await numPrompt(`Quanti soldi sono arrivati su "${nome}"? (€)\nEs. un regalo o un versamento. Le quote mensili le mette lo Stipendio.`,'0')||'0').replace(',','.'));
      if(!(amt>0)) return;
      await sbRetry(()=>sb.from('transactions').insert({ household_id:hid, kind:'entrata', amount:amt, to_budget:b.id, description:`Versamento ${nome}`, tx_date:new Date().toISOString().slice(0,10), member_id:state.me?state.me.id:null }));

    } else if(opt==='1'){
      const amt=parseFloat((await numPrompt(`Quanto spostare dai soldi liberi di ${corrente?corrente.name:'conto'} dentro "${nome}"? (€)`,'0')||'0').replace(',','.'));
      if(!(amt>0)) return;
      await sb.from('budgets').update({ balance:bal+amt }).eq('id', b.id);
      if(corrente){ await sb.from('accounts').update({ balance:(+corrente.balance||0)-amt }).eq('id', corrente.id);
        await sb.from('transactions').insert({ household_id:hid, kind:'giroconto', amount:amt, from_account:corrente.id, to_budget:b.id, description:`Aggiunta busta ${nome}`, tx_date:new Date().toISOString().slice(0,10), member_id:state.me?state.me.id:null }); }

    } else if(opt==='2'){
      const amt=parseFloat((await numPrompt(`Quanto togliere da "${nome}" e rimettere nei liberi di ${corrente?corrente.name:'conto'}? (€)`,'0')||'0').replace(',','.'));
      if(!(amt>0)) return;
      const tolto=Math.min(amt, bal);
      await sb.from('budgets').update({ balance:bal-tolto }).eq('id', b.id);
      if(corrente){ await sb.from('accounts').update({ balance:(+corrente.balance||0)+tolto }).eq('id', corrente.id);
        await sb.from('transactions').insert({ household_id:hid, kind:'giroconto', amount:tolto, from_budget:b.id, to_account:corrente.id, description:`Prelievo busta ${nome}`, tx_date:new Date().toISOString().slice(0,10), member_id:state.me?state.me.id:null }); }

    } else if(opt==='3'){
      // RESET: i soldi attuali tornano al conto, poi azzera e reimposta budget
      const nuovo=parseFloat((await numPrompt(`Reset busta "${nome}".\nNuovo budget mensile? (€)`, String(+b.monthly_limit||0))||'').replace(',','.'));
      if(isNaN(nuovo)||nuovo<0) return;
      // rimetti l'eventuale saldo residuo nel conto
      if(corrente && bal!==0){
        await sb.from('accounts').update({ balance:(+corrente.balance||0)+bal }).eq('id', corrente.id);
        await sb.from('transactions').insert({ household_id:hid, kind:'giroconto', amount:Math.abs(bal), from_budget:b.id, to_account:corrente.id, description:`Reset busta ${nome}`, tx_date:new Date().toISOString().slice(0,10), member_id:state.me?state.me.id:null });
      }
      // azzera il saldo e imposta il nuovo budget (NON riempie: lo riempi tu con "Aggiungi")
      await sb.from('budgets').update({ balance:0, monthly_limit:nuovo }).eq('id', b.id);
      alert(`Busta "${nome}" azzerata. Budget impostato a ${eur(nuovo)}.\nUsa "Aggiungi soldi" per riempirla.`);

    } else if(opt==='4'){
      if(bal<=0 && !confirm(`Eliminare la busta "${nome}"?`)) return;
      // ELIMINA: chiedi dove vanno i soldi rimasti
      let dest='3';
      if(bal>0){
        dest = await numPrompt(
          `Eliminare la busta "${nome}" — ci sono ancora ${eur(bal)}.\n\n`+
          `Dove vanno i soldi rimasti?\n`+
          `1 — Conto comune\n`+
          `2 — Risparmi\n`+
          `3 — Eliminali (spariscono)`
        );
        if(dest===null) return;
        dest=dest.trim();
      }
      if(bal>0 && dest==='1' && corrente){
        await sb.from('accounts').update({ balance:(+corrente.balance||0)+bal }).eq('id', corrente.id);
        await sb.from('transactions').insert({ household_id:hid, kind:'giroconto', amount:bal, from_budget:b.id, to_account:corrente.id, description:`Chiusura busta ${nome} → conto`, tx_date:new Date().toISOString().slice(0,10), member_id:state.me?state.me.id:null });
      } else if(bal>0 && dest==='2' && risparmi){
        await sb.from('accounts').update({ balance:(+risparmi.balance||0)+bal }).eq('id', risparmi.id);
        await sb.from('transactions').insert({ household_id:hid, kind:'giroconto', amount:bal, from_budget:b.id, to_account:risparmi.id, description:`Chiusura busta ${nome} → risparmi`, tx_date:new Date().toISOString().slice(0,10), member_id:state.me?state.me.id:null });
      }
      // scollega eventuali liste spesa collegate a questa busta
      await sb.from('shopping_lists').update({ budget_id:null }).eq('budget_id', b.id);
      if(c){ await sb.from('shopping_lists').update({ category_id:null }).eq('category_id', c.id); }
      // scollega le transazioni che referenziano questa busta (altrimenti la FK blocca la delete)
      await sb.from('transactions').update({ from_budget:null }).eq('from_budget', b.id);
      await sb.from('transactions').update({ to_budget:null }).eq('to_budget', b.id);
      // ora elimina la busta e verifica l'esito
      const { error: delErr } = await sb.from('budgets').delete().eq('id', b.id);
      if(delErr){ alert('Non riesco a eliminare la busta: '+delErr.message); return; }
      alert(`Busta "${nome}" eliminata.`);

    } else if(opt==='5'){
      // CORREZIONE: imposta il saldo esatto della busta senza toccare i conti.
      // Registra un movimento di aggiustamento così il dettaglio resta coerente.
      const nuovo=parseFloat((await numPrompt(`Correggi il saldo di "${nome}".\nQuanto c'è DAVVERO dentro ora? (€)\n\nNon tocca i conti: serve solo a riallineare la busta.`, String(bal))||'').replace(',','.'));
      if(isNaN(nuovo)) return;
      const delta=Math.round((nuovo-bal)*100)/100;
      if(delta===0){ alert('Saldo già corretto.'); return; }
      await sb.from('budgets').update({ balance:nuovo }).eq('id', b.id);
      if(delta>0){
        await sb.from('transactions').insert({ household_id:hid, kind:'entrata', amount:delta, to_budget:b.id, description:`Correzione saldo ${nome}`, tx_date:new Date().toISOString().slice(0,10), member_id:state.me?state.me.id:null });
      } else {
        await sb.from('transactions').insert({ household_id:hid, kind:'uscita', amount:Math.abs(delta), from_budget:b.id, description:`Correzione saldo ${nome}`, tx_date:new Date().toISOString().slice(0,10), member_id:state.me?state.me.id:null });
      }
      alert(`Saldo di "${nome}" corretto a ${eur(nuovo)}.`);

    } else { return; }

    await syncBalancesFromLedger();
    await loadSoldiAll(); renderBudget(); renderConti(); renderPanoramica(); renderCategorie();
  }catch(err){ alert('Errore: '+(err.message||err)); }
}

// ---------- BOLLETTE ----------
function billSourceLabel(b){
  if(b.is_reminder) return 'promemoria';
  const bu=b.budget_id && soldi.budgets.find(x=>x.id===b.budget_id);
  return bu ? `da ${bustaName(bu)}` : '';
}
let billOldOpen=false;
function renderBollette(){
  const wrap=$('sol-billlist'); wrap.innerHTML='';
  if(soldi.bills.length===0 && !(soldi.oldBills||[]).length){ wrap.innerHTML='<div class="sol-empty">Nessuna scadenza. Tocca + per aggiungere.</div>'; return; }
  const oggi=new Date(); oggi.setHours(0,0,0,0);
  const in7=new Date(oggi); in7.setDate(in7.getDate()+7);
  const fineMese=new Date(oggi.getFullYear(), oggi.getMonth()+1, 0);
  const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const oggiS=iso(oggi), in7S=iso(in7), fineS=iso(fineMese);
  const gruppi=[['Questa settimana',[]],['Questo mese',[]],['Più avanti',[]]];
  soldi.bills.forEach(b=>{
    const d=b.next_due||'9999-12-31';
    if(d<=in7S) gruppi[0][1].push(b); else if(d<=fineS) gruppi[1][1].push(b); else gruppi[2][1].push(b);
  });
  gruppi.filter(g=>g[1].length).forEach(([titolo,lista])=>{
    const h=document.createElement('div'); h.className='mov-month'; h.textContent=titolo; wrap.appendChild(h);
    lista.forEach(b=>{
      const d=new Date((b.next_due||'')+'T12:00:00');
      const m=d.toLocaleDateString('it-IT',{month:'short'}); const day=d.getDate();
      const scaduta=(b.next_due||'')<oggiS;
      const info=[scaduta?'⚠️ scaduta':'', b.auto_debit?'domiciliata':'', billSourceLabel(b), b.note||''].filter(Boolean).join(' · ');
      const row=document.createElement('div'); row.className='bill';
      row.innerHTML=`<div class="bd"><div class="m">${m}</div><div class="d">${day}</div></div>
        <div class="bill-mid"><div class="bn">${b.is_reminder?'📌 ':''}${b.name}</div><div class="bm" style="${scaduta?'color:#e23b5a;font-weight:700;':''}">${info||'in scadenza'}</div></div>
        <div class="bill-right"><div class="ba">${b.is_reminder?'':(b.amount?eur(b.amount):'—')}</div>
        <button class="bill-pay" data-id="${b.id}">${b.is_reminder?'Fatto':'Pagato'}</button></div>`;
      row.querySelector('.bill-mid').onclick=()=>openBillModal(b);
      row.querySelector('.bd').onclick=()=>openBillModal(b);
      row.querySelector('.bill-pay').onclick=(e)=>{ e.stopPropagation(); payBill(b); };
      wrap.appendChild(row);
    });
  });
  // in fondo: scadute da più di 30 giorni (chiuso di default)
  const old=soldi.oldBills||[];
  if(old.length){
    const h=document.createElement('div'); h.className='mov-month'; h.style.cursor='pointer';
    h.textContent=`${billOldOpen?'▾':'▸'} Scadute da più di 30 giorni (${old.length})`;
    h.onclick=()=>{ billOldOpen=!billOldOpen; renderBollette(); };
    wrap.appendChild(h);
    if(billOldOpen){
      const p=document.createElement('div'); p.style.cssText='font-size:12px;color:var(--ink-soft);margin:2px 2px 6px;';
      p.textContent='Toccale per cambiare la data o eliminarle.';
      wrap.appendChild(p);
      old.forEach(b=>{
        const d=new Date((b.next_due||'')+'T12:00:00');
        const row=document.createElement('div'); row.className='bill'; row.style.opacity='.75';
        row.innerHTML=`<div class="bd"><div class="m">${d.toLocaleDateString('it-IT',{month:'short'})}</div><div class="d">${d.getDate()}</div></div>
          <div class="bill-mid"><div class="bn">${b.is_reminder?'📌 ':''}${b.name}</div><div class="bm">ferma dal ${d.toLocaleDateString('it-IT',{day:'numeric',month:'long'})}</div></div>
          <div class="bill-right"><div class="ba">${b.amount?eur(b.amount):'—'}</div></div>`;
        row.onclick=()=>openBillModal(b);
        wrap.appendChild(row);
      });
    }
  }
}

// ============================================================
// ALLERTE SCADENZE (popup) + domiciliate automatiche
// ============================================================
let billAlertQueue = [];
let billAlertSnoozed = {}; // id → true (per questa sessione, "più tardi")

async function checkBillAlerts(){
  if(!soldi.bills || !soldi.bills.length) return;
  const today = new Date(); today.setHours(0,0,0,0);
  const in3 = new Date(today); in3.setDate(in3.getDate()+3);
  const todayStr = today.toISOString().slice(0,10);

  // 1) domiciliate scadute → pagale da sole (con avviso)
  const autoPaid = [];
  for(const b of soldi.bills){
    if(!b.auto_debit || b.is_reminder) continue;
    if(!b.next_due || b.next_due > todayStr) continue;
    // importo: se variabile non possiamo indovinare → salta (la gestisci a mano)
    const amount = +b.amount||0;
    if(!amount || b.variable_amount) continue;
    // scala dal conto comune (o primo conto)
    const bu = b.budget_id && soldi.budgets.find(x=>x.id===b.budget_id);
    const acc = soldi.accounts.find(a=>a.kind==='comune')||soldi.accounts[0];
    if(!bu && !acc) continue;
    await settleBill(b, amount, bu ? { kind:'bud', id:bu.id } : { kind:'acc', id:acc.id });
    autoPaid.push(`${b.name} (${eur(amount)})`);
  }
  if(autoPaid.length){
    await loadSoldiAll();
    alert('Domiciliazioni addebitate automaticamente:\n\n• '+autoPaid.join('\n• '));
  }

  // 2) manuali in scadenza (entro 3 giorni o già scadute) → coda popup
  billAlertQueue = soldi.bills.filter(b=>{
    if(b.auto_debit) return false;
    if(!b.next_due) return false;
    if(billAlertSnoozed[b.id]) return false;
    return b.next_due <= in3.toISOString().slice(0,10);
  });
  showNextBillAlert();
}

function showNextBillAlert(){
  if(!billAlertQueue.length){ $('billalert-modal').classList.add('hidden'); return; }
  const b = billAlertQueue[0];
  const due = new Date(b.next_due+'T12:00:00');
  const today = new Date(); today.setHours(0,0,0,0);
  const days = Math.round((due-today)/86400000);
  const when = days<0 ? `scaduta da ${-days} giorni` : days===0 ? 'scade oggi' : `scade tra ${days} giorni`;
  $('billalert-title').textContent = b.name;
  $('billalert-msg').textContent = b.is_reminder ? `Promemoria · ${when}.${b.note?' '+b.note:''}` : `${b.amount?eur(b.amount):'Importo variabile'} · ${when}.`;
  $('billalert-pay').textContent = b.is_reminder ? 'Fatto' : 'Paga ora';
  $('billalert-modal').classList.remove('hidden');
}

$('billalert-pay').addEventListener('click', async ()=>{
  const b = billAlertQueue.shift();
  $('billalert-modal').classList.add('hidden');
  if(b) await payBill(b);
  showNextBillAlert();
});
$('billalert-later').addEventListener('click', ()=>{
  const b = billAlertQueue.shift();
  if(b) billAlertSnoozed[b.id]=true; // non ripresentare in questa sessione
  $('billalert-modal').classList.add('hidden');
  showNextBillAlert();
});

// sposta in avanti la scadenza (o la chiude se una tantum)
async function advanceBill(b){
  const freq = (b.freq_months!=null) ? b.freq_months : 1;
  if(freq>0 && b.next_due){
    const nd=new Date(b.next_due+'T12:00:00'); nd.setMonth(nd.getMonth()+freq);
    await sb.from('recurring_bills').update({ next_due: nd.toISOString().slice(0,10) }).eq('id', b.id);
  } else if(freq===0){
    await sb.from('recurring_bills').update({ active:false }).eq('id', b.id);
  }
}
// sceglie con dei pulsanti da dove prendere i soldi (la fonte abituale per prima)
function chooseSource(b, amount){
  return new Promise(resolve=>{
    const sources=[];
    const pref=b.budget_id && soldi.budgets.find(x=>x.id===b.budget_id);
    if(pref) sources.push({ kind:'bud', id:pref.id, label:`${bustaIcon(pref)} ${bustaName(pref)}`, bal:pref.balance });
    soldi.accounts.forEach(a=>{ if(!CONTI_PARTI_SEPARATE.includes(a.name)) sources.push({ kind:'acc', id:a.id, label:`${a.icon||'🏦'} ${a.name} (liberi)`, bal:a.balance }); });
    soldi.budgets.forEach(bu=>{ if(!pref || bu.id!==pref.id) sources.push({ kind:'bud', id:bu.id, label:`${bustaIcon(bu)} ${bustaName(bu)}`, bal:bu.balance }); });
    $('pay-title').textContent=`${b.name} · ${eur(amount)}`;
    $('pay-msg').textContent='Da dove prendo i soldi?';
    const wrap=$('pay-buttons'); wrap.innerHTML='';
    const fine=v=>{ $('pay-modal').classList.add('hidden'); resolve(v); };
    sources.forEach((src,i)=>{
      const btn=document.createElement('button');
      btn.className = i===0 ? 'btn-primary' : 'btn-ghost';
      btn.style.marginTop = i===0 ? '12px' : '8px';
      btn.textContent=`${src.label} · ${eur(src.bal)}`;
      btn.onclick=()=>fine(src);
      wrap.appendChild(btn);
    });
    $('pay-cancel').onclick=()=>fine(null);
    $('pay-modal').classList.remove('hidden');
  });
}
async function payBill(b){
  // promemoria: niente soldi, si segna fatto e si sposta avanti
  if(b.is_reminder){
    if(!confirm(`Segnare "${b.name}" come fatto?`)) return;
    await advanceBill(b);
    await loadSoldiAll(); renderBollette();
    return;
  }
  // importo: fisso salvato, oppure chiedi se variabile o mancante
  let amount = +b.amount || 0;
  if(b.variable_amount || !amount){
    const raw = await numPrompt(`Quanto hai pagato per "${b.name}"? (€)`, '');
    if(raw===null) return;
    amount = parseFloat((raw||'').replace(',','.'));
    if(isNaN(amount) || amount<=0){ alert('Importo non valido.'); return; }
  }
  const src = await chooseSource(b, amount);
  if(!src) return;
  await settleBill(b, amount, src);
  alert(`✓ ${b.name} pagato — ${eur(amount)} da ${src.label}.`);
}

// esegue il pagamento vero e proprio (movimento + saldo + avanzamento scadenza)
async function settleBill(b, amount, src){
  const hid=state.household.id;
  const today = new Date().toISOString().slice(0,10);
  if(src.kind==='acc'){
    const acc = soldi.accounts.find(a=>a.id===src.id);
    // account_id (non from_account): è il campo che il ricalcolo dei saldi legge per le uscite dal conto
    await sbRetry(()=>sb.from('transactions').insert({ household_id:hid, kind:'uscita', amount, account_id:acc.id, category_id:b.category_id||null, description:`Pagamento ${b.name}`, tx_date:today, member_id:state.me?state.me.id:null }));
  } else {
    const bud = soldi.budgets.find(x=>x.id===src.id);
    await sbRetry(()=>sb.from('transactions').insert({ household_id:hid, kind:'uscita', amount, from_budget:bud.id, category_id:b.category_id||null, description:`Pagamento ${b.name}`, tx_date:today, member_id:state.me?state.me.id:null }));
  }
  // avanza la scadenza secondo la frequenza (0 = una tantum → disattiva)
  await advanceBill(b);
  await syncBalancesFromLedger();
  await loadSoldiAll();
  renderBollette(); renderConti(); reloadBalances && reloadBalances();
}

// ---------- OBIETTIVI ----------
function renderObiettivi(){
  const wrap=$('sol-goallist'); wrap.innerHTML='';
  if(soldi.goals.length===0){ wrap.innerHTML='<div class="sol-empty">Nessun obiettivo. Tocca + Nuovo.</div>'; return; }
  soldi.goals.forEach((g,gi)=>{
    const cur=+g.current_amount||0, tgt=+g.target_amount||1;
    const pct=Math.min(100, Math.round(cur/tgt*100));
    const manca = Math.max(0, tgt-cur);
    const col = CAT_PALETTE[gi % CAT_PALETTE.length];
    const row=document.createElement('div'); row.className='goal';
    row.innerHTML=`<div class="gh"><span class="gn">${g.name}</span><span class="gv">${eur(cur)} / ${eur(tgt)}</span></div>
      <div class="bar"><i style="width:${pct}%;background:${col}"></i></div>
      <div class="gp">${pct}% · ${manca>0?'mancano '+eur(manca):'completato'} · default ${(+g.default_pct||0)}%</div>`;
    row.onclick=()=>openGoalModal(g);
    wrap.appendChild(row);
  });
}

// ---------- CONTI + CATEGORIE ----------
function renderConti(){
  const wrap=$('sol-accountlist'); wrap.innerHTML='';
  soldi.accounts.forEach(a=>{
    const buste=busteDelConto(a);
    const inBuste=buste.reduce((s,b)=>s+(+b.balance||0),0);
    const totale=(CONTI_PARTI_SEPARATE.includes(a.name)?0:(+a.balance||0))+inBuste;
    let dett;
    if(a.kind==='comune') dett=`liberi ${eur(a.balance)} · nelle buste ${eur(inBuste)}`;
    else dett=[...(CONTI_PARTI_SEPARATE.includes(a.name)?[]:[`liberi ${eur(a.balance)}`]), ...buste.map(b=>`${bustaIcon(b)} ${bustaName(b)} ${eur(b.balance)}`)].join(' · ');
    const row=document.createElement('div'); row.className='acct';
    row.innerHTML=`<div class="ic">${a.icon||'🏦'}</div>
      <div style="min-width:0;"><div class="an">${a.name}</div><div class="ah2" style="white-space:normal;">${dett}</div></div>
      <div class="av2">${eur(totale)}</div>`;
    if(a.kind!=='comune' && buste.length){ row.style.cursor='pointer'; row.onclick=()=>openContoDetail(a); }
    wrap.appendChild(row);
  });
}

// RICOSTRUZIONE: ricalcola tutti i saldi (conti e buste) sommando le transazioni.
// Utile per riparare saldi sballati: le transazioni sono la fonte di verità.
// somma i movimenti per ottenere i saldi di conti e buste
function computeLedgerBalances(list){
  const acc={}, bud={};
  soldi.accounts.forEach(a=>acc[a.id]=0);
  soldi.budgets.forEach(b=>bud[b.id]=0);
  (list||[]).forEach(t=>{
    const amt=+t.amount||0;
    if(t.kind==='entrata'){
      if(t.to_budget!=null && bud[t.to_budget]!=null) bud[t.to_budget]+=amt;
      else if(t.account_id!=null && acc[t.account_id]!=null) acc[t.account_id]+=amt;
    } else if(t.kind==='uscita'){
      if(t.from_budget!=null && bud[t.from_budget]!=null) bud[t.from_budget]-=amt;
      else if(t.account_id!=null && acc[t.account_id]!=null) acc[t.account_id]-=amt;
    } else if(t.kind==='giroconto'){
      if(t.from_account!=null && acc[t.from_account]!=null) acc[t.from_account]-=amt;
      if(t.from_budget!=null && bud[t.from_budget]!=null) bud[t.from_budget]-=amt;
      if(t.to_account!=null && acc[t.to_account]!=null) acc[t.to_account]+=amt;
      if(t.to_budget!=null && bud[t.to_budget]!=null) bud[t.to_budget]+=amt;
    }
  });
  // conti fatti solo di parti (es. Bambini = Alice + Samuel): non hanno "liberi", il saldo proprio è sempre 0
  soldi.accounts.forEach(a=>{ if(CONTI_PARTI_SEPARATE.includes(a.name)) acc[a.id]=0; });
  return { acc, bud };
}

// legge TUTTI i movimenti della famiglia, a pagine da 1000
// (Supabase ne restituisce al massimo 1000 per richiesta: senza pagine i saldi si sballano)
async function fetchAllTransactions(){
  const hid=state.household.id, PAGE=1000;
  let all=[], from=0;
  while(true){
    const { data, error } = await sbRetry(()=>sb.from('transactions').select('*').eq('household_id', hid).order('id').range(from, from+PAGE-1));
    if(error) throw error;
    all=all.concat(data||[]);
    if(!data || data.length<PAGE) break;
    from+=PAGE;
  }
  return all;
}

// RICALCOLO SILENZIOSO: rifà tutti i saldi dai movimenti. Va chiamato dopo ogni operazione.
async function syncBalancesFromLedger(){
  const txs = await fetchAllTransactions();
  // PROTEZIONE: se non trovo nessun movimento ma i saldi salvati non sono zero,
  // non sovrascrivo niente (meglio un saldo vecchio che tutto azzerato).
  const haSaldi = soldi.accounts.some(a=>+a.balance) || soldi.budgets.some(b=>+b.balance);
  if(!txs.length && haSaldi){ console.warn('sync saltato: nessun movimento letto'); return; }
  const { acc, bud } = computeLedgerBalances(txs);
  const r=n=>Math.round(n*100)/100;
  for(const a of soldi.accounts){ await sbRetry(()=>sb.from('accounts').update({ balance:r(acc[a.id]) }).eq('id', a.id)); }
  for(const b of soldi.budgets){ await sbRetry(()=>sb.from('budgets').update({ balance:r(bud[b.id]) }).eq('id', b.id)); }
}

// ALLINEAMENTO (una tantum, per la migrazione): crea movimenti che portano i movimenti
// a ricostruire i saldi ATTUALI. Così passiamo al nuovo modello senza cambiare i tuoi numeri.
async function allineaSaldi(){
  if(!confirm('Allineare i movimenti ai saldi attuali?\n\nCrea dei movimenti "Allineamento iniziale" così i saldi diventano ricostruibili dai movimenti, senza cambiare i numeri che vedi ora. Va fatto una volta sola (rifarlo non fa danni).')) return;
  try{
    await loadSoldiAll();
    const hid=state.household.id, today=new Date().toISOString().slice(0,10);
    const txs = await fetchAllTransactions();
    const { acc, bud } = computeLedgerBalances(txs);
    const r=n=>Math.round(n*100)/100;
    let n=0;
    for(const a of soldi.accounts){
      const diff=r((+a.balance||0) - acc[a.id]);
      if(diff!==0){ n++; await sbRetry(()=>sb.from('transactions').insert({ household_id:hid, kind:diff>0?'entrata':'uscita', amount:Math.abs(diff), account_id:a.id, description:'Allineamento iniziale', tx_date:today, member_id:state.me?state.me.id:null })); }
    }
    for(const b of soldi.budgets){
      const diff=r((+b.balance||0) - bud[b.id]);
      if(diff!==0){ n++; const tx={ household_id:hid, kind:diff>0?'entrata':'uscita', amount:Math.abs(diff), description:'Allineamento iniziale', tx_date:today, member_id:state.me?state.me.id:null }; tx[diff>0?'to_budget':'from_budget']=b.id; await sbRetry(()=>sb.from('transactions').insert(tx)); }
    }
    await syncBalancesFromLedger();
    await loadSoldiAll(); renderPanoramica(); renderConti(); renderBudget(); renderCategorie();
    alert(n?`✓ Allineati ${n} saldi. Da ora i movimenti sono la verità.`:'✓ Saldi già allineati ai movimenti.');
  }catch(err){ alert('Errore allineamento: '+(err.message||err)); }
}
const _allineaBtn=$('sol-allinea'); if(_allineaBtn) _allineaBtn.addEventListener('click', allineaSaldi);

async function recalcAllBalances(){
  await loadSoldiAll();
  let accSum, budSum;
  try{
    const txs = await fetchAllTransactions();
    if(!txs.length){ alert('Non trovo nessun movimento: il ricalcolo darebbe tutto a zero, quindi non faccio niente.'); return; }
    ({ acc:accSum, bud:budSum } = computeLedgerBalances(txs));
  }
  catch(err){ alert('Errore nella lettura dei movimenti: '+(err.message||err)); return; }
  // anteprima
  const round=n=>Math.round(n*100)/100;
  let msg='Ricalcolo dai movimenti:\n\n';
  soldi.accounts.forEach(a=>{ msg+=`${a.icon||'🏦'} ${a.name}: ${eur(a.balance)} → ${eur(round(accSum[a.id]))}\n`; });
  soldi.budgets.forEach(b=>{ msg+=`✉️ ${bustaName(b)}: ${eur(b.balance)} → ${eur(round(budSum[b.id]))}\n`; });
  msg+='\nApplico questi valori?';
  if(!confirm(msg)) return;
  try{
    for(const a of soldi.accounts){ await sb.from('accounts').update({ balance:round(accSum[a.id]) }).eq('id', a.id); }
    for(const b of soldi.budgets){ await sb.from('budgets').update({ balance:round(budSum[b.id]) }).eq('id', b.id); }
    await loadSoldiAll(); renderPanoramica(); renderConti(); renderBudget(); renderCategorie();
    alert('✓ Saldi ricalcolati dai movimenti.');
  }catch(err){ alert('Errore nel ricalcolo: '+(err.message||err)); }
}
const _recalcBtn=$('sol-recalc'); if(_recalcBtn) _recalcBtn.addEventListener('click', recalcAllBalances);

// AZZERA E RIPARTI: cancella tutti i movimenti, azzera le buste, imposta i saldi conti reali.
// Restano conti, buste, categorie e scadenze.
async function resetSoldi(){
  await loadSoldiAll();
  if(!confirm('⚠️ AZZERARE tutti i movimenti?\n\nCancella TUTTE le transazioni (entrate, uscite, giroconti) e azzera le buste. Restano conti, buste, categorie e scadenze.\n\nQuesta azione NON si può annullare.')) return;
  if(!confirm('Ultima conferma: vuoi davvero cancellare tutti i movimenti e ripartire da zero?')) return;
  try{
    const hid=state.household.id;
    const today=new Date().toISOString().slice(0,10);
    // chiedo prima i saldi reali dei conti (così se annulli non ho ancora cancellato nulla)
    const iniziali=[];
    for(const a of soldi.accounts){
      const cur=+a.balance||0;
      const val=await numPrompt(`Saldo reale attuale di "${a.name}"? (€)\nSe è già giusto lascia il valore, altrimenti correggilo.`, String(cur));
      if(val===null) return; // annullato: non tocco niente
      const n=parseFloat((val||'').replace(',','.'));
      iniziali.push({ acc:a, val: isNaN(n)?0:n });
    }
    // cancella tutti i movimenti
    await sbRetry(()=>sb.from('transactions').delete().eq('household_id', hid));
    // registra un movimento di "saldo iniziale" per ogni conto (così il ricalcolo trova da dove parte)
    for(const it of iniziali){
      if(it.val>0){ await sbRetry(()=>sb.from('transactions').insert({ household_id:hid, kind:'entrata', amount:it.val, account_id:it.acc.id, description:'Saldo iniziale', tx_date:today, member_id:state.me?state.me.id:null })); }
      else if(it.val<0){ await sbRetry(()=>sb.from('transactions').insert({ household_id:hid, kind:'uscita', amount:Math.abs(it.val), account_id:it.acc.id, description:'Saldo iniziale', tx_date:today, member_id:state.me?state.me.id:null })); }
    }
    // imposta i saldi: conti = saldo iniziale, buste = 0
    for(const it of iniziali){ await sbRetry(()=>sb.from('accounts').update({ balance:it.val }).eq('id', it.acc.id)); }
    for(const b of soldi.budgets){ await sbRetry(()=>sb.from('budgets').update({ balance:0 }).eq('id', b.id)); }
    await loadSoldiAll();
    await syncBalancesFromLedger();
    await loadSoldiAll();
    renderPanoramica(); renderConti(); renderBudget(); renderCategorie(); renderMovimenti();
    alert('✓ Fatto. Movimenti azzerati, buste a zero, saldi conti impostati. Riparti da qui.');
  }catch(err){ alert('Errore nel reset: '+(err.message||err)); }
}
const _resetBtn=$('sol-reset'); if(_resetBtn) _resetBtn.addEventListener('click', resetSoldi);

// ESPORTA BACKUP COMPLETO: legge tutte le tabelle della famiglia e crea un file JSON.
// Non modifica nulla: è solo una copia di sicurezza.
async function exportBackup(){
  const btn=$('settings-export'); const orig=btn?btn.textContent:'';
  if(btn){ btn.textContent='Preparo il backup…'; btn.disabled=true; }
  try{
    const hid=state.household.id;
    // tabelle con household_id
    const conHH=['members','household_members','accounts','budgets','categories','transactions','recurring_bills','savings_goals','events','shopping_lists','menu_entries'];
    // tabelle "figlie" (senza household_id): filtrate dalle regole di accesso alla mia famiglia
    const figlie=['health_records','shopping_items','member_schedules','schedule_exceptions'];
    const backup={ app:'MAGS', tipo:'backup-completo', versione:(typeof MAGS_CONFIG!=='undefined'?MAGS_CONFIG.APP_VERSION:''), esportato:new Date().toISOString(), household_id:hid, dati:{} };
    const saltate=[];
    // household (una riga)
    { const { data, error }=await sbRetry(()=>sb.from('households').select('*').eq('id', hid));
      if(error) saltate.push('households'); else backup.dati.households=data||[]; }
    for(const t of conHH){
      const { data, error }=await sbRetry(()=>sb.from(t).select('*').eq('household_id', hid));
      if(error){ saltate.push(t); backup.dati[t]=[]; } else backup.dati[t]=data||[];
    }
    for(const t of figlie){
      const { data, error }=await sbRetry(()=>sb.from(t).select('*'));
      if(error){ saltate.push(t); backup.dati[t]=[]; } else backup.dati[t]=data||[];
    }
    if(saltate.length) backup.tabelle_saltate=saltate;
    const json=JSON.stringify(backup, null, 2);
    const oggi=new Date().toISOString().slice(0,10);
    await downloadFile(`mags-backup-${oggi}.json`, json, 'application/json');
  }catch(err){ alert('Errore export: '+(err.message||err)); }
  finally{ if(btn){ btn.textContent=orig; btn.disabled=false; } }
}
const _exportBtn=$('settings-export'); if(_exportBtn) _exportBtn.addEventListener('click', exportBackup);

function renderCategorie(){
  const wrap=$('sol-catlist'); if(!wrap) return; wrap.innerHTML='';
  // speso del mese per categoria (solo uscite)
  const spesoCat={};
  thisMonthTx().filter(t=>t.kind==='uscita').forEach(t=>{ const k=t.category_id||'_'; spesoCat[k]=(spesoCat[k]||0)+(+t.amount||0); });
  soldi.categories.forEach(c=>{
    const col=catColor(c);
    const speso=spesoCat[c.id]||0;
    const row=document.createElement('div'); row.className='cat';
    row.innerHTML=`<div class="ci" style="background:color-mix(in srgb,${col} 18%,transparent)">${c.icon||'💸'}</div>
      <div class="grow"><div class="cn">${c.name}</div><div class="cat-spent">${speso>0?eur(speso)+' questo mese':'—'}</div></div>
      <button class="del" title="Elimina">×</button>`;
    row.querySelector('.del').onclick=async ()=>{
      if(!confirm(`Eliminare la categoria "${c.name}"?`)) return;
      await sb.from('categories').delete().eq('id', c.id);
      await loadSoldiAll(); renderCategorie(); renderPanoramica();
    };
    wrap.appendChild(row);
  });
}

// ============================================================
// MODAL MOVIMENTO
// ============================================================
let editingTx=null;
// opzioni "da/a" per sposta: tutti i conti + tutte le buste
function moveOptions(){
  const accs = soldi.accounts.map(a=>`<option value="acc:${a.id}">${a.icon||'🏦'} ${a.name}</option>`);
  const buds = soldi.budgets.map(b=>`<option value="bud:${b.id}">${bustaIcon(b)} Busta ${bustaName(b)}</option>`);
  return [...accs, ...buds].join('');
}
function openTxModal(tx){
  editingTx = tx ? tx.id : null;
  $('tx-modal-title').textContent = tx ? 'Modifica movimento' : 'Nuovo movimento';
  let kind = tx ? (tx.kind==='giroconto'?'sposta':tx.kind) : 'uscita';
  $('tx-cat').innerHTML = soldi.categories.map(c=>`<option value="${c.id}">${c.icon||''} ${c.name}</option>`).join('');
  const accOpts = soldi.accounts.map(a=>`<option value="acc:${a.id}">${a.icon||'🏦'} ${a.name}</option>`).join('');
  const budOpts = soldi.budgets.map(b=>`<option value="bud:${b.id}">${bustaIcon(b)} Busta ${bustaName(b)}</option>`).join('');
  $('tx-account').innerHTML = accOpts + budOpts;
  $('tx-from').innerHTML = moveOptions();
  $('tx-to').innerHTML = moveOptions();
  $('tx-amount').value = tx ? tx.amount : '';
  $('tx-desc').value = tx ? (tx.description||'') : '';
  $('tx-cat').value = tx ? (tx.category_id||'') : (soldi.categories[0]?.id||'');
  $('tx-account').value = tx ? ('acc:'+(tx.account_id||'')) : ('acc:'+(soldi.accounts.find(a=>a.kind==='comune')?.id||soldi.accounts[0]?.id||''));
  $('tx-date').value = tx ? tx.tx_date : new Date().toISOString().slice(0,10);
  // se il movimento è su una busta, seleziona la busta nel dropdown
  if(tx && tx.from_budget) $('tx-account').value='bud:'+tx.from_budget;
  else if(tx && tx.to_budget && tx.kind==='entrata') $('tx-account').value='bud:'+tx.to_budget;
  $('tx-delete').style.display = tx ? 'block' : 'none';
  $('tx-detraibile').checked = tx ? !!tx.detraibile : false;
  setTxKind(kind);
  clearError('tx-error');
  $('tx-modal').classList.remove('hidden');
}

// annulla l'effetto di un movimento sui saldi (ridà indietro i soldi)
async function revertTxEffect(tx){
  const amt=+tx.amount||0;
  if(tx.kind==='giroconto'){
    // sposta: rimetti all'origine, togli dalla destinazione
    if(tx.from_account){ const a=soldi.accounts.find(x=>x.id===tx.from_account); if(a) await sb.from('accounts').update({balance:(+a.balance||0)+amt}).eq('id',a.id); }
    if(tx.from_budget){ const b=soldi.budgets.find(x=>x.id===tx.from_budget); if(b) await sb.from('budgets').update({balance:(+b.balance||0)+amt}).eq('id',b.id); }
    if(tx.to_account){ const a=soldi.accounts.find(x=>x.id===tx.to_account); if(a) await sb.from('accounts').update({balance:(+a.balance||0)-amt}).eq('id',a.id); }
    if(tx.to_budget){ const b=soldi.budgets.find(x=>x.id===tx.to_budget); if(b) await sb.from('budgets').update({balance:(+b.balance||0)-amt}).eq('id',b.id); }
  } else if(tx.kind==='entrata'){
    if(tx.to_budget){ const b=soldi.budgets.find(x=>x.id===tx.to_budget); if(b) await sb.from('budgets').update({balance:(+b.balance||0)-amt}).eq('id',b.id); }
    else { const a=soldi.accounts.find(x=>x.id===tx.account_id); if(a) await sb.from('accounts').update({balance:(+a.balance||0)-amt}).eq('id',a.id); }
  } else { // uscita
    if(tx.from_budget){ const b=soldi.budgets.find(x=>x.id===tx.from_budget); if(b) await sb.from('budgets').update({balance:(+b.balance||0)+amt}).eq('id',b.id); }
    else { const a=soldi.accounts.find(x=>x.id===tx.account_id); if(a) await sb.from('accounts').update({balance:(+a.balance||0)+amt}).eq('id',a.id); }
  }
}
function setTxKind(k){
  document.querySelectorAll('#tx-kind .seg-opt').forEach(b=>b.classList.toggle('on', b.dataset.k===k));
  $('tx-modal').dataset.kind = k;
  const isSposta = k==='sposta';
  $('tx-cat-wrap').style.display = 'none'; // categorie non più usate: conta la busta
  $('tx-account-wrap').style.display = isSposta ? 'none' : 'block';
  $('tx-move-wrap').style.display = isSposta ? 'block' : 'none';
  $('tx-detr-row').style.display = (k==='uscita') ? '' : 'none';
}
document.querySelectorAll('#tx-kind .seg-opt').forEach(b=>{
  b.onclick=()=>setTxKind(b.dataset.k);
});
$('tx-cancel').addEventListener('click', ()=>$('tx-modal').classList.add('hidden'));
$('tx-modal').addEventListener('click', e=>{ if(e.target.id==='tx-modal') $('tx-modal').classList.add('hidden'); });

// applica un giroconto: aggiorna i saldi di origine e destinazione
async function applyMove(fromVal, toVal, amount){
  const parse=(v)=>{ const [t,id]=v.split(':'); return {t,id}; };
  const f=parse(fromVal), t=parse(toVal);
  // scala dall'origine
  if(f.t==='acc'){ const a=soldi.accounts.find(x=>x.id===f.id); if(a) await sb.from('accounts').update({balance:(+a.balance||0)-amount}).eq('id',a.id); }
  else { const b=soldi.budgets.find(x=>x.id===f.id); if(b) await sb.from('budgets').update({balance:(+b.balance||0)-amount}).eq('id',b.id); }
  // aggiungi alla destinazione
  if(t.t==='acc'){ const a=soldi.accounts.find(x=>x.id===t.id); if(a) await sb.from('accounts').update({balance:(+a.balance||0)+amount}).eq('id',a.id); }
  else { const b=soldi.budgets.find(x=>x.id===t.id); if(b) await sb.from('budgets').update({balance:(+b.balance||0)+amount}).eq('id',b.id); }
  // registra il movimento
  await sb.from('transactions').insert({
    household_id:state.household.id, kind:'giroconto', amount,
    from_account: f.t==='acc'?f.id:null, to_account: t.t==='acc'?t.id:null,
    from_budget: f.t==='bud'?f.id:null, to_budget: t.t==='bud'?t.id:null,
    description:$('tx-desc').value.trim()||'Spostamento', tx_date:$('tx-date').value,
    member_id: state.me?state.me.id:null
  });
}

// ricarica i saldi correnti di conti e buste dal DB nello stato locale
async function reloadBalances(){
  const hid=state.household.id;
  const [{data:accs},{data:buds}]=await Promise.all([
    sb.from('accounts').select('*').eq('household_id',hid),
    sb.from('budgets').select('*').eq('household_id',hid),
  ]);
  if(accs) soldi.accounts=accs;
  if(buds) soldi.budgets=buds;
}

// elimina un movimento e ridà indietro i soldi
$('tx-delete').addEventListener('click', async ()=>{
  if(!editingTx) return;
  if(!confirm('Eliminare questo movimento? I soldi torneranno al conto/busta.')) return;
  const tx=soldi.transactions.find(t=>t.id===editingTx);
  try{
    if(tx) await revertTxEffect(tx);
    await sbRetry(()=>sb.from('transactions').delete().eq('id', editingTx));
    await syncBalancesFromLedger();
    $('tx-modal').classList.add('hidden');
    await openSoldi();
  }catch(err){ showError('tx-error','Errore: '+(err.message||err)); }
});

$('tx-save').addEventListener('click', async ()=>{
  clearError('tx-error');
  const kind = $('tx-modal').dataset.kind;
  const amount = parseFloat(($('tx-amount').value||'').replace(',','.'));
  if(!(amount>0)){ showError('tx-error','Inserisci un importo valido.'); return; }
  const hid = state.household.id;
  const btn=$('tx-save'); btn.disabled=true; btn.textContent='Salvataggio…';

  try{
    // se sto modificando, prima annullo l'effetto del movimento vecchio sui saldi
    if(editingTx){
      const oldTx = soldi.transactions.find(t=>t.id===editingTx);
      if(oldTx) await revertTxEffect(oldTx);
    }
    if(kind==='sposta'){
      if(editingTx) await reloadBalances();
      const fromVal=$('tx-from').value, toVal=$('tx-to').value;
      if(fromVal===toVal){ throw new Error('Origine e destinazione coincidono.'); }
      await applyMove(fromVal, toVal, amount);
    } else {
      // entrata/uscita — la fonte può essere un conto (acc:) o una busta (bud:)
      const sel = $('tx-account').value||'';
      const isBud = sel.startsWith('bud:');
      const selId = sel.split(':')[1]||null;
      const payload={
        household_id:hid, account_id: isBud ? null : selId,
        // categoria non più usata: se modifico un movimento vecchio la lascio com'era
        category_id: (editingTx && kind==='uscita') ? ((soldi.transactions.find(t=>t.id===editingTx)||{}).category_id||null) : null,
        member_id: state.me?state.me.id:null, kind, amount,
        description:$('tx-desc').value.trim()||null, tx_date:$('tx-date').value,
        detraibile: kind==='uscita' && $('tx-detraibile').checked,
      };
      // se è una busta, salvo il riferimento nel campo budget appropriato
      if(isBud){ if(kind==='uscita') payload.from_budget=selId; else payload.to_budget=selId; }
      let error;
      if(editingTx){ ({error}=await sbRetry(()=>sb.from('transactions').update(payload).eq('id', editingTx))); }
      else { ({error}=await sbRetry(()=>sb.from('transactions').insert(payload))); }
      if(error) throw error;
      // ricarico i saldi freschi (il revert ha già aggiornato il DB)
      if(editingTx){ await reloadBalances(); }
      // applico l'effetto del movimento (nuovo o modificato)
      {
        if(isBud){
          const bud=soldi.budgets.find(b=>b.id===selId);
          if(bud){ const delta=kind==='entrata'?amount:-amount; await sb.from('budgets').update({ balance:(+bud.balance||0)+delta }).eq('id', bud.id); }
        } else if(kind==='entrata'){
          const acc=soldi.accounts.find(a=>a.id===selId);
          if(acc) await sb.from('accounts').update({ balance:(+acc.balance||0)+amount }).eq('id', acc.id);
        } else {
          // uscita da conto: scala SEMPRE dal conto scelto.
          // La categoria è solo un'etichetta per i report, non decide da dove escono i soldi.
          const acc=soldi.accounts.find(a=>a.id===selId);
          if(acc) await sb.from('accounts').update({ balance:(+acc.balance||0)-amount }).eq('id', acc.id);
        }
      }
    }
    await syncBalancesFromLedger();
    $('tx-modal').classList.add('hidden');
    await openSoldi();
  }catch(err){
    showError('tx-error','Errore: '+(err.message||err));
  }
  btn.disabled=false; btn.textContent='Salva';
});
$('sol-add-tx').addEventListener('click', ()=>openTxModal(null));

// ============================================================
// MODAL BOLLETTA
// ============================================================
let editingBill=null;
function openBillModal(b){
  editingBill=b?b.id:null;
  $('bill-name').value=b?b.name:''; $('bill-amount').value=b&&b.amount?b.amount:'';
  $('bill-due').value=b?b.next_due:new Date().toISOString().slice(0,10);
  $('bill-variable').checked = b ? !!b.variable_amount : false;
  $('bill-freq').value = b && b.freq_months!=null ? String(b.freq_months) : '1';
  $('bill-paytype').value = b && b.auto_debit ? 'auto' : 'manuale';
  $('bill-cat').innerHTML = '<option value="">— Senza categoria —</option>' +
    soldi.categories.map(c=>`<option value="${c.id}">${c.icon||''} ${c.name}</option>`).join('');
  $('bill-cat').value = (b && b.category_id) ? b.category_id : '';
  $('bill-source').innerHTML = '<option value="">🏦 Conto comune</option>' +
    soldi.budgets.map(bu=>`<option value="${bu.id}">${bustaIcon(bu)} Busta ${bustaName(bu)}</option>`).join('');
  $('bill-source').value = (b && b.budget_id) ? String(b.budget_id) : '';
  $('bill-type').value = (b && b.is_reminder) ? 'promemoria' : 'pagamento';
  $('bill-note').value = (b && b.note) || '';
  billTypeUI();
  $('bill-delete').style.display=b?'block':'none';
  clearError('bill-error'); $('bill-modal').classList.remove('hidden');
}
function billTypeUI(){ $('bill-pay-wrap').style.display = $('bill-type').value==='promemoria' ? 'none' : 'block'; }
$('bill-type').addEventListener('change', billTypeUI);
$('bill-cancel').addEventListener('click', ()=>$('bill-modal').classList.add('hidden'));
$('bill-modal').addEventListener('click', e=>{ if(e.target.id==='bill-modal') $('bill-modal').classList.add('hidden'); });
$('sol-add-bill').addEventListener('click', ()=>openBillModal(null));
$('bill-save').addEventListener('click', async ()=>{
  const name=$('bill-name').value.trim();
  const variable=$('bill-variable').checked;
  const amount=variable?null:(parseFloat(($('bill-amount').value||'').replace(',','.'))||null);
  if(!name){ showError('bill-error','Il nome è richiesto.'); return; }
  const reminder=$('bill-type').value==='promemoria';
  const srcSel=$('bill-source').value;
  const budget_id = (!reminder && srcSel) ? (soldi.budgets.find(x=>String(x.id)===srcSel)||{}).id||null : null;
  const payload={ household_id:state.household.id, name, amount: reminder?null:amount,
    is_reminder: reminder, budget_id, note: $('bill-note').value.trim()||null,
    freq_months: parseInt($('bill-freq').value,10),
    variable_amount: variable,
    category_id: $('bill-cat').value || null,
    auto_debit: !reminder && $('bill-paytype').value==='auto',
    next_due:$('bill-due').value, active:true };
  let error;
  if(editingBill){ ({error}=await sb.from('recurring_bills').update(payload).eq('id', editingBill)); }
  else { ({error}=await sb.from('recurring_bills').insert(payload)); }
  if(error){ showError('bill-error','Errore: '+error.message); return; }
  $('bill-modal').classList.add('hidden'); await loadSoldiAll(); renderBollette();
});
$('bill-delete').addEventListener('click', async ()=>{
  if(editingBill){ if(!confirm('Eliminare questa scadenza?')) return; await sb.from('recurring_bills').delete().eq('id', editingBill); }
  $('bill-modal').classList.add('hidden'); await loadSoldiAll(); renderBollette();
});

// ============================================================
// MODAL OBIETTIVO
// ============================================================
let editingGoal=null;
function openGoalModal(g){
  editingGoal=g?g.id:null;
  $('goal-name').value=g?g.name:''; $('goal-target').value=g?g.target_amount:''; $('goal-pct').value=g?g.default_pct:'';
  $('goal-delete').style.display=g?'block':'none';
  clearError('goal-error'); $('goal-modal').classList.remove('hidden');
}
$('goal-cancel').addEventListener('click', ()=>$('goal-modal').classList.add('hidden'));
$('goal-modal').addEventListener('click', e=>{ if(e.target.id==='goal-modal') $('goal-modal').classList.add('hidden'); });
$('sol-add-goal').addEventListener('click', ()=>openGoalModal(null));
$('goal-save').addEventListener('click', async ()=>{
  const name=$('goal-name').value.trim();
  const target=parseFloat(($('goal-target').value||'').replace(',','.'));
  const pct=parseFloat(($('goal-pct').value||'0').replace(',','.'))||0;
  if(!name||!(target>0)){ showError('goal-error','Nome e obiettivo richiesti.'); return; }
  const payload={ household_id:state.household.id, name, target_amount:target, default_pct:pct };
  let error;
  if(editingGoal){ ({error}=await sb.from('savings_goals').update(payload).eq('id', editingGoal)); }
  else { ({error}=await sb.from('savings_goals').insert(payload)); }
  if(error){ showError('goal-error','Errore: '+error.message); return; }
  $('goal-modal').classList.add('hidden'); await loadSoldiAll(); renderObiettivi(); renderConti();
});
$('goal-delete').addEventListener('click', async ()=>{
  if(editingGoal){ await sb.from('savings_goals').delete().eq('id', editingGoal); }
  $('goal-modal').classList.add('hidden'); await loadSoldiAll(); renderObiettivi(); renderConti();
});

// ============================================================
// MODAL CATEGORIA
// ============================================================
const _addCatBtn=$('sol-add-cat'); if(_addCatBtn) _addCatBtn.addEventListener('click', ()=>{
  $('cat-name').value=''; $('cat-icon').value=''; $('cat-delete').style.display='none';
  clearError('cat-error'); $('cat-modal').classList.remove('hidden');
});
$('cat-cancel').addEventListener('click', ()=>$('cat-modal').classList.add('hidden'));
$('cat-modal').addEventListener('click', e=>{ if(e.target.id==='cat-modal') $('cat-modal').classList.add('hidden'); });
$('cat-save').addEventListener('click', async ()=>{
  const name=$('cat-name').value.trim();
  if(!name){ showError('cat-error','Inserisci un nome.'); return; }
  const { error } = await sb.from('categories').insert({ household_id:state.household.id, name, icon:$('cat-icon').value.trim()||null, kind:'spesa', sort_order:soldi.categories.length });
  if(error){ showError('cat-error','Errore: '+error.message); return; }
  $('cat-modal').classList.add('hidden'); await loadSoldiAll(); renderCategorie();
});

// ============================================================
// MODAL BUSTA (ex budget)
// ============================================================
const BUDGET_EMOJIS = ['🛒','🏠','💡','🚗','👶','🎉','🍕','✈️','💊','🎁','👕','📚','🐶','💰'];
let budgetEmoji = '🛒';
$('sol-add-budget').addEventListener('click', ()=>{
  budgetEmoji='🛒';
  $('budget-name').value='';
  $('budget-limit').value='';
  const ep=$('budget-emoji');
  ep.innerHTML = BUDGET_EMOJIS.map(e=>`<span class="emo${e===budgetEmoji?' on':''}" data-e="${e}">${e}</span>`).join('');
  ep.querySelectorAll('.emo').forEach(el=>{
    el.onclick=()=>{ ep.querySelectorAll('.emo').forEach(x=>x.classList.remove('on')); el.classList.add('on'); budgetEmoji=el.dataset.e; };
  });
  clearError('budget-error');
  $('budget-modal').classList.remove('hidden');
});
$('budget-cancel').addEventListener('click', ()=>$('budget-modal').classList.add('hidden'));
$('budget-modal').addEventListener('click', e=>{ if(e.target.id==='budget-modal') $('budget-modal').classList.add('hidden'); });
function fillBudgetAccount(selId){
  const com=contoComune();
  $('budget-account').innerHTML=soldi.accounts.map(a=>`<option value="${a.id}"${String(a.id)===String(selId||(com&&com.id))?' selected':''}>${a.icon||'🏦'} ${a.name}</option>`).join('');
}
function budgetKindUI(){
  const acc=$('budget-kind').value==='accantonamento';
  $('budget-limit-label').textContent = acc ? 'Quota da mettere ogni mese €' : 'Importo pieno della busta €';
  $('budget-target-wrap').style.display = acc ? 'block' : 'none';
  $('budget-account-wrap').style.display = acc ? 'block' : 'none';
  $('budget-fill-label').textContent = acc ? 'Metti subito la prima quota dal conto' : 'Riempi subito dal conto';
}
$('budget-kind').addEventListener('change', budgetKindUI);
let editingBudget=null;
$('sol-add-budget').addEventListener('click', ()=>{
  editingBudget=null;
  $('budget-modal-title').textContent='Nuova busta'; $('budget-save').textContent='Crea busta';
  $('budget-fill-row').style.display='';
  $('budget-kind').value='mensile'; $('budget-target').value=''; $('budget-fill').checked=true; fillBudgetAccount(null); budgetKindUI();
});
// modifica di una busta esistente (stesso modulo della creazione)
function openBudgetEdit(b){
  editingBudget=b.id;
  budgetEmoji=bustaIcon(b);
  $('budget-modal-title').textContent='Modifica busta'; $('budget-save').textContent='Salva';
  $('budget-name').value=bustaName(b);
  $('budget-limit').value=String(+b.monthly_limit||0).replace('.',',');
  $('budget-kind').value=isAccantonamento(b)?'accantonamento':'mensile';
  $('budget-target').value=b.target_amount?String(b.target_amount).replace('.',','):'';
  $('budget-fill-row').style.display='none';
  fillBudgetAccount(b.account_id);
  const ep=$('budget-emoji');
  const emos=BUDGET_EMOJIS.includes(budgetEmoji)?BUDGET_EMOJIS:[budgetEmoji,...BUDGET_EMOJIS];
  ep.innerHTML = emos.map(e=>`<span class="emo${e===budgetEmoji?' on':''}" data-e="${e}">${e}</span>`).join('');
  ep.querySelectorAll('.emo').forEach(el=>{
    el.onclick=()=>{ ep.querySelectorAll('.emo').forEach(x=>x.classList.remove('on')); el.classList.add('on'); budgetEmoji=el.dataset.e; };
  });
  budgetKindUI();
  clearError('budget-error');
  $('budget-modal').classList.remove('hidden');
}

$('budget-save').addEventListener('click', async ()=>{
  clearError('budget-error');
  const name=$('budget-name').value.trim();
  const limit=parseFloat(($('budget-limit').value||'').replace(',','.'));
  const kind=$('budget-kind').value==='accantonamento'?'accantonamento':'mensile';
  const tgtRaw=parseFloat(($('budget-target').value||'').replace(',','.'));
  const target=(kind==='accantonamento' && tgtRaw>0)?tgtRaw:null;
  const fill=$('budget-fill').checked;
  const com=contoComune();
  const accSel=soldi.accounts.find(a=>String(a.id)===String($('budget-account').value));
  // le buste del mese stanno sempre nel conto comune (account_id vuoto)
  const account_id = (kind==='accantonamento' && accSel && (!com || accSel.id!==com.id)) ? accSel.id : null;
  if(!name){ showError('budget-error','Dai un nome alla busta.'); return; }
  if(!(limit>0)){ showError('budget-error','Inserisci l\'importo.'); return; }
  if(soldi.budgets.some(b=>b.id!==editingBudget && bustaName(b).toLowerCase()===name.toLowerCase())){ showError('budget-error','Esiste già una busta con questo nome.'); return; }
  if(editingBudget){
    const { error } = await sb.from('budgets').update({ name, icon:budgetEmoji, kind, monthly_limit:limit, target_amount:target, account_id }).eq('id', editingBudget);
    if(error){ showError('budget-error','Errore: '+error.message); return; }
    $('budget-modal').classList.add('hidden');
    await loadSoldiAll(); renderBudget(); renderPanoramica();
    return;
  }
  const hid=state.household.id;
  const corrente=(account_id && soldi.accounts.find(a=>a.id===account_id)) || com;
  const btn=$('budget-save'); btn.disabled=true;
  try{
    const sortMax=soldi.budgets.reduce((m,b)=>Math.max(m,+b.sort_order||0),0);
    const { data: bud, error: be } = await sb.from('budgets').insert({
      household_id:hid, name, icon:budgetEmoji, kind, monthly_limit:limit, target_amount:target, balance:0, sort_order:sortMax+1, account_id
    }).select().single();
    if(be) throw be;
    if(fill && corrente){
      const { error: te } = await sbRetry(()=>sb.from('transactions').insert({
        household_id:hid, kind:'giroconto', amount:limit,
        from_account:corrente.id, to_budget:bud.id,
        description:`Busta ${name}`, tx_date:new Date().toISOString().slice(0,10),
        member_id: state.me?state.me.id:null
      }));
      if(te) throw te;
    }
    $('budget-modal').classList.add('hidden');
    await loadSoldiAll();
    await syncBalancesFromLedger();
    await loadSoldiAll(); renderBudget(); renderConti(); renderPanoramica();
  }catch(err){ showError('budget-error','Errore: '+(err.message||err)); }
  btn.disabled=false;
});

// ---- navigazione sottosezioni Soldi ----
document.querySelectorAll('#soldi-subnav .s').forEach(s=>{
  s.addEventListener('click', ()=>{
    document.querySelectorAll('#soldi-subnav .s').forEach(x=>x.classList.remove('on'));
    s.classList.add('on');
    ['sol-pan','sol-mov','sol-bol','sol-obi'].forEach(id=>{ const el=$(id); if(el) el.classList.remove('on'); });
    const target=$(s.dataset.s); if(target) target.classList.add('on');
  });
});

// ============================================================
// STIPENDIO: entra lo stipendio sul conto, poi ogni busta si
// ricarica fino al suo importo pieno (l'avanzo lasciato resta).
// ============================================================
function stipNum(v){ const n=parseFloat(String(v||'').replace(',','.')); return isNaN(n)?0:n; }
function stipRicaricaPiena(b){
  // accantonamenti: ogni mese la quota fissa (accumulano); buste del mese: fino al pieno
  if(isAccantonamento(b)){
    // traguardo raggiunto (es. Fondo emergenze a 10.000 €): niente quota
    if(+b.target_amount>0 && (+b.balance||0)>=+b.target_amount) return 0;
    return Math.max(0, +b.monthly_limit||0);
  }
  return Math.max(0, Math.round(((+b.monthly_limit||0)-(+b.balance||0))*100)/100);
}

// le quote verso i conti risparmio (Risparmi, Bambini) sono giroconti, non ricariche di busta
function descrizioneRicarica(b){
  return bustaNascosta(b) ? `Giroconto ${contoDiBusta(b).name} · ${bustaName(b)}` : `Ricarica busta ${bustaName(b)}`;
}

async function openStipendio(){
  await loadSoldiAll();
  if(!soldi.accounts.length){ alert('Nessun conto disponibile.'); return; }
  const corrente=soldi.accounts.find(a=>a.kind==='comune')||soldi.accounts[0];
  $('stip-account').innerHTML=soldi.accounts.map(a=>`<option value="${a.id}"${a.id===corrente.id?' selected':''}>${a.icon||'🏦'} ${a.name} (${eur(a.balance)})</option>`).join('');
  $('stip-amount').value='';
  const wrap=$('stip-buste'); wrap.innerHTML='';
  if(!soldi.budgets.length) wrap.innerHTML='<div class="sol-empty">Nessuna busta.</div>';
  // prima le buste del mese, poi gli accantonamenti
  [...soldi.budgets.filter(b=>!isAccantonamento(b)), ...soldi.budgets.filter(isAccantonamento)].forEach(b=>{
    const bal=+b.balance||0, limit=+b.monthly_limit||0;
    const row=document.createElement('div');
    row.style.cssText='display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--line);';
    row.innerHTML=`<div style="flex:1;min-width:0;"><div style="font-weight:700;">${bustaIcon(b)} ${bustaName(b)}</div>
      <div style="font-size:12px;color:${bal<0?'#e23b5a':'var(--ink-soft)'};">${isAccantonamento(b)?`${contoDiBusta(b)&&contoDiBusta(b).kind!=='comune'?contoDiBusta(b).name+' · ':''}da parte ${eur(bal)}${+b.target_amount>0?' di '+eur(b.target_amount):''}`:`dentro ${eur(bal)} di ${eur(limit)}${bal<0?' · sforata':''}`}</div></div>
      <input class="field stip-fill" data-id="${b.id}" type="text" inputmode="decimal" value="${String(stipRicaricaPiena(b)).replace('.',',')}" style="width:96px;flex:none;text-align:right;padding:10px;">`;
    wrap.appendChild(row);
  });
  wrap.querySelectorAll('.stip-fill').forEach(i=>i.addEventListener('input', renderStipRiepilogo));
  clearError('stip-error');
  renderStipRiepilogo();
  $('stip-modal').classList.remove('hidden');
}

function stipCalcolo(){
  const stip=stipNum($('stip-amount').value);
  const acc=soldi.accounts.find(a=>a.id===$('stip-account').value);
  const ricariche=[...document.querySelectorAll('#stip-buste .stip-fill')].map(i=>({ id:i.dataset.id, amt:Math.round(stipNum(i.value)*100)/100 }));
  const totRic=ricariche.reduce((s,r)=>s+Math.max(0,r.amt),0);
  const dopo=(+acc?.balance||0)+stip-totRic;
  // soldi che vanno in buste di un ALTRO conto → in banca serve un bonifico
  const bonifici={};
  ricariche.forEach(r=>{
    if(!(r.amt>0)) return;
    const b=soldi.budgets.find(x=>String(x.id)===String(r.id)); const c=contoDiBusta(b);
    if(c && acc && c.id!==acc.id){ const k=CONTI_PARTI_SEPARATE.includes(c.name)?`${bustaName(b)} (${c.name})`:c.name; bonifici[k]=(bonifici[k]||0)+r.amt; }
  });
  return { stip, acc, ricariche, totRic, dopo, bonifici };
}

function renderStipRiepilogo(){
  const { stip, acc, totRic, dopo, bonifici } = stipCalcolo();
  const bon=Object.entries(bonifici);
  $('stip-riepilogo').innerHTML=`
    <div style="display:flex;justify-content:space-between;"><span>Sul conto ora</span><b>${eur(+acc?.balance||0)}</b></div>
    <div style="display:flex;justify-content:space-between;"><span>+ Stipendio</span><b>${eur(stip)}</b></div>
    <div style="display:flex;justify-content:space-between;"><span>− Ricarica buste</span><b>${eur(totRic)}</b></div>
    <div style="display:flex;justify-content:space-between;margin-top:6px;padding-top:6px;border-top:1px solid var(--line);${dopo<0?'color:#e23b5a;':''}"><span>Restano liberi sul conto</span><b>${eur(dopo)}</b></div>
    ${bon.length?`<div style="margin-top:8px;font-size:13px;">🏦 Bonifici da fare in banca: ${bon.map(([n,v])=>`<b>${eur(v)}</b> su ${n}`).join(', ')}</div>`:''}`;
}

async function saveStipendio(){
  clearError('stip-error');
  const { stip, acc, ricariche, dopo, bonifici } = stipCalcolo();
  if(!(stip>0)){ showError('stip-error','Inserisci l\'importo dello stipendio.'); return; }
  if(!acc){ showError('stip-error','Scegli il conto.'); return; }
  if(ricariche.some(r=>r.amt<0)){ showError('stip-error','Le ricariche non possono essere negative.'); return; }
  if(dopo<0 && !confirm(`Dopo le ricariche il conto andrebbe a ${eur(dopo)}. Continuare lo stesso?`)) return;
  const btn=$('stip-save'); btn.disabled=true; btn.textContent='Salvataggio…';
  const hid=state.household.id, today=new Date().toISOString().slice(0,10), me=state.me?state.me.id:null;
  try{
    // 1) lo stipendio entra sul conto
    const { error: e1 } = await sbRetry(()=>sb.from('transactions').insert({ household_id:hid, kind:'entrata', amount:stip, account_id:acc.id, description:'Stipendio', tx_date:today, member_id:me }));
    if(e1) throw e1;
    // 2) ricarica di ogni busta: spostamento dal conto alla busta
    const rows=ricariche.filter(r=>r.amt>0).map(r=>{
      const b=soldi.budgets.find(x=>String(x.id)===String(r.id));
      return { household_id:hid, kind:'giroconto', amount:r.amt, from_account:acc.id, to_budget:b?b.id:r.id, description:descrizioneRicarica(b), tx_date:today, member_id:me };
    });
    if(rows.length){ const { error: e2 } = await sbRetry(()=>sb.from('transactions').insert(rows)); if(e2) throw e2; }
    // 3) saldi ricalcolati dai movimenti
    await syncBalancesFromLedger();
    $('stip-modal').classList.add('hidden');
    await openSoldi();
    if(typeof reloadBalances==='function') await reloadBalances();
    const bon=Object.entries(bonifici);
    alert(`✓ Stipendio registrato (${eur(stip)}). Buste ricaricate: ${rows.length}.`+(bon.length?`\n\nRicordati i bonifici in banca:\n• `+bon.map(([n,v])=>`${eur(v)} su ${n}`).join('\n• '):''));
  }catch(err){ showError('stip-error','Errore: '+(err.message||err)); }
  btn.disabled=false; btn.textContent='Conferma e ricarica';
}

$('sol-stipendio').addEventListener('click', openStipendio);
$('stip-amount').addEventListener('input', renderStipRiepilogo);
$('stip-account').addEventListener('change', renderStipRiepilogo);
$('stip-save').addEventListener('click', saveStipendio);
$('stip-cancel').addEventListener('click', ()=>$('stip-modal').classList.add('hidden'));
$('stip-modal').addEventListener('click', e=>{ if(e.target.id==='stip-modal') $('stip-modal').classList.add('hidden'); });

// ============================================================
// AVVISI BUSTE: sforata 2 mesi di fila → alzare; avanza sempre → abbassare
// (calcolati dai movimenti dei mesi chiusi, solo per le buste del mese)
// ============================================================
function meseKey(off){ const d=new Date(); d.setDate(1); d.setMonth(d.getMonth()-off); return d.toISOString().slice(0,7); }
function spesoBustaMese(b, ym){
  return soldi.transactions.filter(t=>t.kind==='uscita' && t.from_budget===b.id && (t.tx_date||'').slice(0,7)===ym && !(t.description||'').startsWith('Correzione saldo'))
    .reduce((s,t)=>s+(+t.amount||0),0);
}
function bustaAttivaNelMese(b, ym){ return soldi.transactions.some(t=>(t.from_budget===b.id||t.to_budget===b.id) && (t.tx_date||'').slice(0,7)===ym); }
function arrotonda10(n){ return Math.ceil(n/10)*10; }
function bustaAvviso(b){
  if(!b || isAccantonamento(b)) return null;
  const limit=+b.monthly_limit||0; if(!(limit>0)) return null;
  const m1=meseKey(1), m2=meseKey(2), m3=meseKey(3);
  // sforata gli ultimi 2 mesi chiusi
  if([m1,m2].every(m=>bustaAttivaNelMese(b,m))){
    const s1=spesoBustaMese(b,m1), s2=spesoBustaMese(b,m2);
    if(s1>limit && s2>limit){
      const nuovo=arrotonda10((s1+s2)/2);
      return { badge:'📈 sforata 2 mesi', testo:`Negli ultimi due mesi hai speso in media ${eur((s1+s2)/2)} su ${eur(limit)}. Alzarla?`, nuovo };
    }
  }
  // avanza sempre: ultimi 3 mesi chiusi, speso sempre ≤ 75%
  if([m1,m2,m3].every(m=>bustaAttivaNelMese(b,m))){
    const sp=[m1,m2,m3].map(m=>spesoBustaMese(b,m));
    if(sp.every(x=>x<=limit*0.75)){
      const max=Math.max(...sp); const nuovo=arrotonda10(Math.max(max, 10));
      if(nuovo<limit) return { badge:'💤 avanza sempre', testo:`Negli ultimi tre mesi non hai mai speso più di ${eur(max)} su ${eur(limit)}. Abbassarla?`, nuovo };
    }
  }
  return null;
}

// ============================================================
// + SPESA: importo → busta → salva (anche divisa su più buste)
// ============================================================
let spSel=null;      // busta scelta (id) oppure 'conto'
let spSplit=false;   // modalità divisa
function spIsDetraibile(b){ return !!b && /medic|farmac|salute/i.test(bustaName(b)); }
function spBustaOptions(sel){
  const accs=soldi.accounts.find(a=>a.kind==='comune')||soldi.accounts[0];
  return soldi.budgets.map(b=>`<option value="${b.id}"${String(b.id)===String(sel)?' selected':''}>${bustaIcon(b)} ${bustaName(b)} (${eur(b.balance)})</option>`).join('')
    + (accs?`<option value="conto"${sel==='conto'?' selected':''}>🏦 Dal conto, senza busta</option>`:'');
}
function renderSpBuste(){
  const wrap=$('qs-buste'); wrap.innerHTML='';
  const items=[...soldi.budgets.filter(b=>!bustaNascosta(b)).map(b=>({ id:String(b.id), label:`${bustaIcon(b)} ${bustaName(b)}`, sub:eur(b.balance), neg:(+b.balance||0)<0 })), { id:'conto', label:'🏦 Senza busta', sub:'dal conto', neg:false }];
  items.forEach(it=>{
    const p=document.createElement('div');
    p.className='listpill'+(spSel===it.id?' on':'');
    p.style.cssText='display:flex;flex-direction:column;align-items:flex-start;line-height:1.25;';
    p.innerHTML=`<span>${it.label}</span><span style="font-family:var(--mono);font-size:11px;opacity:.85;${it.neg&&spSel!==it.id?'color:#e23b5a;':''}">${it.sub}</span>`;
    p.onclick=()=>{
      spSel=it.id; renderSpBuste();
      const b=soldi.budgets.find(x=>String(x.id)===it.id);
      $('qs-detraibile').checked=spIsDetraibile(b);
    };
    wrap.appendChild(p);
  });
}
function addSplitRow(sel, amt){
  const row=document.createElement('div');
  row.className='sp-row'; row.style.cssText='display:flex;gap:8px;margin-bottom:6px;';
  row.innerHTML=`<select class="field sp-row-bud" style="flex:1;min-width:0;">${spBustaOptions(sel)}</select>
    <input class="field sp-row-amt" type="text" inputmode="decimal" placeholder="0,00" value="${amt||''}" style="width:90px;flex:none;text-align:right;">
    <button class="del" style="flex:none;background:none;border:none;font-size:20px;color:var(--ink-soft);">×</button>`;
  row.querySelector('.del').onclick=()=>{ row.remove(); renderSplitTot(); };
  row.querySelector('.sp-row-amt').addEventListener('input', renderSplitTot);
  $('qs-split').appendChild(row);
}
function splitRows(){
  return [...document.querySelectorAll('#qs-split .sp-row')].map(r=>({ sel:r.querySelector('.sp-row-bud').value, amt:Math.round(stipNum(r.querySelector('.sp-row-amt').value)*100)/100 }));
}
function renderSplitTot(){
  const tot=stipNum($('qs-amount').value);
  const somma=splitRows().reduce((s,r)=>s+r.amt,0);
  const resto=Math.round((tot-somma)*100)/100;
  $('qs-split-tot').innerHTML = resto===0 ? '✓ Divisa tutta' : (resto>0?`Mancano da dividere ${eur(resto)}`:`<span style="color:#e23b5a">Hai diviso ${eur(-resto)} in più</span>`);
}
function setSplitMode(on){
  spSplit=on;
  $('qs-split-wrap').style.display=on?'block':'none';
  $('qs-buste').style.display=on?'none':'flex';
  $('qs-split-toggle').textContent=on?'← Una busta sola':'➗ Dividi su più buste';
  if(on && !document.querySelector('#qs-split .sp-row')){
    const first=spSel || String(soldi.budgets[0]?.id||'conto');
    addSplitRow(first, $('qs-amount').value);
    const second=soldi.budgets.find(b=>String(b.id)!==first);
    addSplitRow(second?String(second.id):'conto', '');
  }
  if(on) renderSplitTot();
}
let classifyingTx=null; // movimento "da classificare" che sto assegnando a una busta
async function openSpesa(tx){
  await loadSoldiAll();
  classifyingTx = (tx && tx.id) ? tx : null;
  spSel=null; $('qs-amount').value=''; $('qs-desc').value=''; $('qs-detraibile').checked=false;
  $('qs-date').value=new Date().toISOString().slice(0,10);
  $('qs-title').textContent = classifyingTx ? '🧾 Classifica spesa' : '＋ Spesa';
  $('qs-save').textContent = classifyingTx ? 'Salva nella busta' : 'Salva spesa';
  if(classifyingTx){
    $('qs-amount').value=String(classifyingTx.amount).replace('.',',');
    $('qs-desc').value=classifyingTx.merchant||classifyingTx.description||'';
    $('qs-date').value=classifyingTx.tx_date||$('qs-date').value;
  }
  $('qs-split').innerHTML=''; setSplitMode(false);
  renderSpBuste(); clearError('qs-error');
  $('qspesa-modal').classList.remove('hidden');
  setTimeout(()=>{ try{ $('qs-amount').focus(); }catch(e){} }, 80);
}
async function saveSpesa(){
  clearError('qs-error');
  const tot=Math.round(stipNum($('qs-amount').value)*100)/100;
  if(!(tot>0)){ showError('qs-error','Scrivi quanto hai speso.'); return; }
  let parti;
  if(spSplit){
    parti=splitRows().filter(r=>r.amt>0);
    const somma=Math.round(parti.reduce((s,r)=>s+r.amt,0)*100)/100;
    if(!parti.length){ showError('qs-error','Scrivi gli importi delle buste.'); return; }
    if(somma!==tot){ showError('qs-error',`La divisione (${eur(somma)}) non torna con il totale (${eur(tot)}).`); return; }
  } else {
    if(!spSel){ showError('qs-error','Tocca la busta da cui esce la spesa.'); return; }
    parti=[{ sel:spSel, amt:tot }];
  }
  const hid=state.household.id, me=state.me?state.me.id:null;
  const data=$('qs-date').value||new Date().toISOString().slice(0,10);
  const desc=$('qs-desc').value.trim()||null;
  const detr=$('qs-detraibile').checked;
  const conto=soldi.accounts.find(a=>a.kind==='comune')||soldi.accounts[0];
  const rows=parti.map(p=>{
    const r={ household_id:hid, kind:'uscita', amount:p.amt, description:desc||null, tx_date:data, member_id:me, detraibile:detr };
    if(p.sel==='conto') r.account_id=conto?conto.id:null; else r.from_budget=(soldi.budgets.find(b=>String(b.id)===String(p.sel))||{}).id;
    if(!desc){ const b=soldi.budgets.find(x=>String(x.id)===String(p.sel)); r.description = b?`Spesa ${bustaName(b)}`:'Spesa'; }
    return r;
  });
  const btn=$('qs-save'); btn.disabled=true; const btnTxt=btn.textContent; btn.textContent='Salvataggio…';
  try{
    if(classifyingTx){
      // la prima parte aggiorna il movimento arrivato da Apple Pay, le altre si aggiungono
      const [first,...rest]=rows;
      const upd={ ...first, da_classificare:false, account_id:first.account_id||null, from_budget:first.from_budget||null };
      delete upd.household_id; delete upd.member_id;
      if(rest.length) upd.source='applepay_diviso'; // spesa divisa: il negozio non viene "imparato"
      const { error: ue } = await sbRetry(()=>sb.from('transactions').update(upd).eq('id', classifyingTx.id));
      if(ue) throw ue;
      if(rest.length){ const { error: ie } = await sbRetry(()=>sb.from('transactions').insert(rest)); if(ie) throw ie; }
    } else {
      const { error } = await sbRetry(()=>sb.from('transactions').insert(rows));
      if(error) throw error;
    }
    await syncBalancesFromLedger();
    $('qspesa-modal').classList.add('hidden');
    await openSoldi();
    if(typeof reloadBalances==='function') await reloadBalances();
    // buste andate in rosso → proponi come coprire
    const rosse=[...new Set(rows.filter(r=>r.from_budget).map(r=>r.from_budget))]
      .map(id=>soldi.budgets.find(b=>b.id===id)).filter(b=>b && (+b.balance||0)<0);
    for(const b of rosse) await offriCopertura(b);
  }catch(err){ showError('qs-error','Errore: '+(err.message||err)); }
  btn.disabled=false; btn.textContent=btnTxt; classifyingTx=null;
}
// busta in rosso: coprire con i soldi liberi del conto o con i risparmi?
function offriCopertura(b){
  return new Promise(resolve=>{
    const manca=Math.round(-(+b.balance||0)*100)/100;
    $('cover-title').textContent=`${bustaIcon(b)} ${bustaName(b)} è sotto di ${eur(manca)}`;
    $('cover-msg').textContent='Vuoi coprire la differenza?';
    const wrap=$('cover-buttons'); wrap.innerHTML='';
    const fine=()=>{ $('cover-modal').classList.add('hidden'); resolve(); };
    soldi.accounts.forEach(a=>{
      const btn=document.createElement('button'); btn.className='btn-primary'; btn.style.marginTop='10px';
      btn.textContent=`Copri con ${a.kind==='risparmi'?'i ':'i soldi liberi del '}${a.name} (${eur(a.balance)})`;
      btn.onclick=async ()=>{
        btn.disabled=true;
        try{
          const { error } = await sbRetry(()=>sb.from('transactions').insert({ household_id:state.household.id, kind:'giroconto', amount:manca, from_account:a.id, to_budget:b.id, description:`Copertura busta ${bustaName(b)}`, tx_date:new Date().toISOString().slice(0,10), member_id:state.me?state.me.id:null }));
          if(error) throw error;
          await syncBalancesFromLedger(); await openSoldi();
        }catch(err){ alert('Errore: '+(err.message||err)); }
        fine();
      };
      wrap.appendChild(btn);
    });
    $('cover-skip').onclick=fine;
    $('cover-modal').classList.remove('hidden');
  });
}
$('sol-spesa').addEventListener('click', ()=>openSpesa(null));
$('qs-save').addEventListener('click', saveSpesa);
$('qs-cancel').addEventListener('click', ()=>$('qspesa-modal').classList.add('hidden'));
$('qspesa-modal').addEventListener('click', e=>{ if(e.target.id==='qspesa-modal') $('qspesa-modal').classList.add('hidden'); });
$('qs-split-toggle').addEventListener('click', ()=>setSplitMode(!spSplit));
$('qs-split-add').addEventListener('click', ()=>{ addSplitRow(String(soldi.budgets[0]?.id||'conto'), ''); renderSplitTot(); });
$('qs-amount').addEventListener('input', ()=>{ if(spSplit) renderSplitTot(); });

// ============================================================
// CORREGGI SALDO DI UN CONTO (Impostazioni › avanzate)
// registra la differenza come movimento "Correzione saldo"
// ============================================================
async function correggiSaldoConto(){
  await loadSoldiAll();
  if(!soldi.accounts.length){ alert('Nessun conto.'); return; }
  let acc=soldi.accounts[0];
  if(soldi.accounts.length>1){
    const menu=soldi.accounts.map((a,i)=>`${i+1}. ${a.name} (${eur(a.balance)})`).join('\n');
    const pick=await numPrompt(`Quale conto vuoi correggere?\n\n${menu}`, '1', { integer:true });
    if(pick===null) return;
    acc=soldi.accounts[parseInt(pick,10)-1]; if(!acc){ alert('Scelta non valida.'); return; }
  }
  const raw=await numPrompt(`Saldo vero di "${acc.name}" adesso (quello della banca, meno i soldi che sono nelle buste)? €\n\nIn MAGS ora risulta ${eur(acc.balance)}.`, String(+acc.balance||0));
  if(raw===null) return;
  const nuovo=stipNum(raw);
  const delta=Math.round((nuovo-(+acc.balance||0))*100)/100;
  if(delta===0){ alert('Il saldo è già giusto.'); return; }
  try{
    const { error } = await sbRetry(()=>sb.from('transactions').insert({ household_id:state.household.id, kind:delta>0?'entrata':'uscita', amount:Math.abs(delta), account_id:acc.id, description:`Correzione saldo ${acc.name}`, tx_date:new Date().toISOString().slice(0,10), member_id:state.me?state.me.id:null }));
    if(error) throw error;
    await syncBalancesFromLedger(); await openSoldi();
    alert(`✓ ${acc.name} corretto a ${eur(nuovo)}.`);
  }catch(err){ alert('Errore: '+(err.message||err)); }
}
{ const _cc=$('sol-correggi-conto'); if(_cc) _cc.addEventListener('click', correggiSaldoConto); }

// ============================================================
// DETTAGLIO CONTO (es. Risparmi): liberi + le sue parti
// ============================================================
function openContoDetail(a){
  const buste=busteDelConto(a);
  const totale=(CONTI_PARTI_SEPARATE.includes(a.name)?0:(+a.balance||0))+buste.reduce((s,b)=>s+(+b.balance||0),0);
  $('conto-title').textContent=`${a.icon||'🏦'} ${a.name}`;
  const separate=CONTI_PARTI_SEPARATE.includes(a.name);
  const rows=separate ? [] : [`<div class="cat"><div class="ci">💶</div><div><div class="cn">Liberi</div></div><div class="camt">${eur(a.balance)}</div></div>`];
  $('conto-body').innerHTML=`<div style="display:flex;justify-content:space-between;align-items:baseline;">
      <span style="color:var(--ink-soft);font-size:13px;">Totale (come in banca)</span>
      <span style="font-family:var(--mono);font-size:22px;font-weight:800;">${eur(totale)}</span></div>`;
  const list=document.createElement('div'); list.className='card'; list.style.cssText='padding:6px 16px;margin-top:12px;';
  list.innerHTML=rows.join('');
  buste.forEach(b=>{
    const tgt=+b.target_amount||0, bal=+b.balance||0;
    const row=document.createElement('div'); row.className='cat'; row.style.cursor='pointer';
    row.innerHTML=`<div class="ci">${bustaIcon(b)}</div>
      <div style="min-width:0;"><div class="cn">${bustaName(b)}</div>
      <div class="cat-spent">+${eur(b.monthly_limit)} al mese${tgt>0?` · traguardo ${eur(tgt)} (${Math.min(100,Math.round(bal/tgt*100))}%)`:''} · tocca per gestire</div></div>
      <div class="camt">${eur(bal)}</div>`;
    row.onclick=()=>{ $('conto-modal').classList.add('hidden'); openBustaDetail(b); };
    list.appendChild(row);
  });
  $('conto-body').appendChild(list);
  $('conto-modal').classList.remove('hidden');
}
$('conto-close').addEventListener('click', ()=>$('conto-modal').classList.add('hidden'));
$('conto-modal').addEventListener('click', e=>{ if(e.target.id==='conto-modal') $('conto-modal').classList.add('hidden'); });

// movimento a mano: scegliendo la busta Spese mediche, "detraibile" si spunta da solo
{ const _ta=$('tx-account'); if(_ta) _ta.addEventListener('change', ()=>{
  const v=_ta.value||''; if(!v.startsWith('bud:')) return;
  const b=soldi.budgets.find(x=>String(x.id)===v.slice(4));
  if(spIsDetraibile(b)) $('tx-detraibile').checked=true;
}); }
