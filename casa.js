// ============================================================
// MAGS — Sezione Casa (liste spesa, menù)
// ============================================================
// CASA — liste spesa + menù
// ============================================================
const casaState = { lists: [], currentList: null, menu: [] };
const DEFAULT_LISTS = [
  { name:'Spesa', icon:'🛒' }, { name:'Farmacia', icon:'💊' },
  { name:'Casa', icon:'🏠' }, { name:'Bebè', icon:'👶' },
];

async function openCasa(){
  await loadLists();
  await loadMenu();
  renderMenu();
}

async function loadLists(){
  let { data } = await sb.from('shopping_lists').select('*').eq('household_id', state.household.id).order('sort_order');
  casaState.lists = data || [];
  if(!casaState.currentList && casaState.lists.length) casaState.currentList = casaState.lists[0].id;
  renderListPills();
  await loadItems();
}

function renderListPills(){
  const wrap=$('casa-listpills'); wrap.innerHTML='';
  casaState.lists.forEach(l=>{
    const p=document.createElement('div');
    p.className='listpill'+(casaState.currentList===l.id?' on':'');
    p.textContent = (l.icon? l.icon+' ':'')+l.name;
    p.onclick=()=>{ casaState.currentList=l.id; renderListPills(); loadItems(); };
    wrap.appendChild(p);
  });
  const add=document.createElement('div'); add.className='listpill add'; add.textContent='+ Lista';
  add.onclick=async ()=>{
    const name=prompt('Nome della nuova lista (es. Spesa, Farmacia):'); if(!name) return;
    const { data: lista } = await sb.from('shopping_lists').insert({ household_id:state.household.id, name:name.trim(), sort_order:casaState.lists.length }).select().single();
    if(lista){ casaState.currentList=lista.id; await loadLists(); }
  };
  wrap.appendChild(add);
}

async function loadItems(){
  renderBustaSpesa();
  if(!casaState.currentList){ $('casa-items').innerHTML=''; return; }
  const { data } = await sb.from('shopping_items').select('*').eq('list_id', casaState.currentList).order('created_at');
  renderItems(data||[]);
}

function renderItems(items){
  casaState.currentItems = items;
  const wrap=$('casa-items'); wrap.innerHTML='';
  if(items.length===0){ wrap.innerHTML='<div class="shop-empty">Lista vuota. Aggiungi qualcosa qui sotto.</div>'; return; }
  items.forEach(it=>{
    const who = state.members.find(m=>m.id===it.added_by);
    const row=document.createElement('div'); row.className='shop'+(it.checked?' done':'');
    row.innerHTML = `<span class="box ${it.checked?'ck':''}"></span>
      <span class="nm">${it.name}</span>
      <span class="who">${who?who.display_name:({alexa:'🎙 Alexa',siri:'🎙 Siri',voce:'🎙 Voce'}[it.source]||'')}</span>
      <button class="del" title="Elimina">×</button>`;
    row.querySelector('.box').onclick=async ()=>{
      it.checked = !it.checked;               // cambia subito a schermo
      renderItems(casaState.currentItems);    // ridisegno locale, zero attesa
      const { error } = await sbRetry(()=>sb.from('shopping_items').update({ checked: it.checked }).eq('id', it.id));
      if(error){ it.checked = !it.checked; renderItems(casaState.currentItems); alert('Non salvato (rete). Riprova.'); return; }
      // comprato: in "A casa" torna ✅ (e viceversa)
      dispensaDaSpesa(it.name, it.checked);
    };
    row.querySelector('.nm').onclick=async ()=>{
      const nuovo=prompt('Modifica articolo:', it.name);
      if(nuovo===null) return;
      const v=nuovo.trim(); if(!v){ alert('Il nome non può essere vuoto.'); return; }
      await sbRetry(()=>sb.from('shopping_items').update({ name:v }).eq('id', it.id));
      loadItems();
    };
    row.querySelector('.del').onclick=async ()=>{
      await sbRetry(()=>sb.from('shopping_items').delete().eq('id', it.id));
      loadItems();
    };
    wrap.appendChild(row);
  });

  // pulsante "elimina comprati" se c'è almeno uno spuntato
  const checkedCount = items.filter(it=>it.checked).length;
  if(checkedCount>0){
    const clr=document.createElement('button');
    clr.className='clear-checked';
    clr.textContent=`Elimina comprati (${checkedCount})`;
    clr.onclick=async ()=>{
      if(!confirm(`Eliminare ${checkedCount} articoli già comprati?`)) return;
      await sbRetry(()=>sb.from('shopping_items').delete().eq('list_id', casaState.currentList).eq('checked', true));
      loadItems();
    };
    wrap.appendChild(clr);
  }
}

async function addItem(){
  const inp=$('casa-newitem'); const name=inp.value.trim();
  if(!name || !casaState.currentList) return;
  inp.value='';
  await sb.from('shopping_items').insert({
    list_id: casaState.currentList, name, added_by: state.me?state.me.id:null, source:'manuale'
  });
  loadItems();
}
$('casa-additem').addEventListener('click', addItem);
$('casa-newitem').addEventListener('keydown', e=>{ if(e.key==='Enter') addItem(); });

// ---- stampa / PDF della lista spesa ----
function printShoppingList(){
  const items = casaState.currentItems || [];
  const lista = (casaState.lists||[]).find(l=>l.id===casaState.currentList);
  const nome = lista ? lista.name : 'Lista della spesa';
  if(!items.length){ alert('La lista è vuota.'); return; }
  const oggi = new Date().toLocaleDateString('it-IT',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  const esc = s => (s||'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
  const rows = items.map(it=>{
    const who = state.members.find(m=>m.id===it.added_by);
    return `<div class="pitem${it.checked?' done':''}"><span class="pbox"></span>`+
      `<span class="pname">${esc(it.name)}</span>`+
      `<span class="pwho">${who?esc(who.display_name):''}</span></div>`;
  }).join('');
  $('print-area').innerHTML = `<h1>${esc(nome)}</h1><div class="psub">${oggi} · ${items.length} articoli</div>${rows}`;
  window.print();
}
const _printBtn=$('spesa-print'); if(_printBtn) _printBtn.addEventListener('click', printShoppingList);

// ---- condividi lista (share nativo iOS → include WhatsApp; fallback wa.me) ----
function buildListText(){
  const items = casaState.currentItems || [];
  const lista = (casaState.lists||[]).find(l=>l.id===casaState.currentList);
  const nome = lista ? lista.name : 'Lista della spesa';
  const righe = items.map(it=>`${it.checked?'✅':'▫️'} ${it.name}`).join('\n');
  return `🛒 ${nome}\n\n${righe}`;
}
async function shareShoppingList(){
  const items = casaState.currentItems || [];
  if(!items.length){ alert('La lista è vuota.'); return; }
  const text = buildListText();
  const lista = (casaState.lists||[]).find(l=>l.id===casaState.currentList);
  const nome = lista ? lista.name : 'Lista della spesa';
  try{
    if(navigator.share){ await navigator.share({ title:nome, text }); return; }
  }catch(err){ if(err && err.name==='AbortError') return; }
  // fallback: apri WhatsApp direttamente
  window.open('https://wa.me/?text='+encodeURIComponent(text), '_blank');
}
const _shareBtn=$('spesa-share'); if(_shareBtn) _shareBtn.addEventListener('click', shareShoppingList);

// ---- elimina lista corrente (con i suoi articoli) ----
async function deleteCurrentList(){
  if(!casaState.currentList){ alert('Nessuna lista selezionata.'); return; }
  const lista=(casaState.lists||[]).find(l=>l.id===casaState.currentList);
  const nome=lista?lista.name:'questa lista';
  if(!confirm(`Eliminare la lista "${nome}" e tutti i suoi articoli?\n\nNon si può annullare.`)) return;
  try{
    await sbRetry(()=>sb.from('shopping_items').delete().eq('list_id', casaState.currentList));
    const { error }=await sbRetry(()=>sb.from('shopping_lists').delete().eq('id', casaState.currentList));
    if(error){ alert('Errore: '+(error.message||error)); return; }
    casaState.currentList=null;
    await loadLists();
  }catch(err){ alert('Errore: '+(err.message||err)); }
}
const _delListBtn=$('spesa-dellist'); if(_delListBtn) _delListBtn.addEventListener('click', deleteCurrentList);

// ---- impostazioni lista: busta (categoria) + conto (solo se no busta) ----
async function openListConfig(){
  if(!casaState.currentList){ return; }
  const list = casaState.lists.find(l=>l.id===casaState.currentList);
  const [{ data: buds }, { data: accs }, { data: cats }] = await Promise.all([
    sb.from('budgets').select('id,name,icon,category_id,sort_order').eq('household_id', state.household.id).order('sort_order'),
    sb.from('accounts').select('*').eq('household_id', state.household.id).order('name'),
    sb.from('categories').select('id,name,icon').eq('household_id', state.household.id),
  ]);
  const nomeBusta = b => { if(b.name) return (b.icon?b.icon+' ':'')+b.name; const c=(cats||[]).find(x=>x.id===b.category_id); return c?((c.icon?c.icon+' ':'')+c.name):'Busta'; };
  // busta collegata: quella nuova (budget_id) o, per le liste vecchie, quella della stessa categoria
  const sel = list.budget_id || ((buds||[]).find(b=>list.category_id && b.category_id===list.category_id)||{}).id || '';
  $('lc-budget').innerHTML = `<option value="">— nessuna busta —</option>` +
    (buds||[]).map(b=>`<option value="${b.id}"${String(b.id)===String(sel)?' selected':''}>${nomeBusta(b)}</option>`).join('');
  $('lc-account').innerHTML = (accs||[]).map(a=>`<option value="${a.id}"${list.account_id===a.id?' selected':''}>${a.name}</option>`).join('');
  toggleListConfigConto();
  clearError('lc-error');
  $('listcfg-modal').classList.remove('hidden');
}
// mostra il campo conto solo se non c'è una busta
function toggleListConfigConto(){
  const accWrap=$('lc-account-wrap');
  if(accWrap) accWrap.style.display = $('lc-budget').value ? 'none' : 'block';
}
$('lista-config').addEventListener('click', openListConfig);
$('lc-cancel').addEventListener('click', ()=>$('listcfg-modal').classList.add('hidden'));
$('listcfg-modal').addEventListener('click', e=>{ if(e.target.id==='listcfg-modal') $('listcfg-modal').classList.add('hidden'); });
$('lc-budget').addEventListener('change', toggleListConfigConto);

$('lc-save').addEventListener('click', async ()=>{
  const bud=$('lc-budget').value;
  const acc=$('lc-account').value;
  const patch = {
    budget_id: bud || null,
    account_id: acc || null,
  };
  const { error } = await sb.from('shopping_lists').update(patch).eq('id', casaState.currentList);
  if(error){ showError('lc-error','Errore: '+error.message); return; }
  // aggiorna in memoria
  const list = casaState.lists.find(l=>l.id===casaState.currentList);
  if(list){ list.budget_id=patch.budget_id; list.account_id=patch.account_id; }
  $('listcfg-modal').classList.add('hidden');
});

// ---- spesa fatta ----
$('spesa-fatta').addEventListener('click', ()=>{
  if(!casaState.currentList) return;
  $('sf-amount').value='';
  clearError('sf-error');
  $('spesafatta-modal').classList.remove('hidden');
});
$('sf-cancel').addEventListener('click', ()=>$('spesafatta-modal').classList.add('hidden'));
$('spesafatta-modal').addEventListener('click', e=>{ if(e.target.id==='spesafatta-modal') $('spesafatta-modal').classList.add('hidden'); });

$('sf-save').addEventListener('click', async ()=>{
  clearError('sf-error');
  const raw = ($('sf-amount').value||'').replace(',','.');
  const amount = parseFloat(raw);
  if(isNaN(amount) || amount<=0){ showError('sf-error','Inserisci un importo valido.'); return; }
  const list = casaState.lists.find(l=>l.id===casaState.currentList);

  if(!list.budget_id && !list.category_id && !list.account_id){
    showError('sf-error','Collega prima una busta o un conto con ⚙︎');
    return;
  }

  // busta collegata: diretta (budget_id) o, per le liste vecchie, tramite la categoria
  let bud=null;
  if(list.budget_id){
    const { data } = await sb.from('budgets').select('*').eq('id', list.budget_id).maybeSingle();
    bud=data;
  } else if(list.category_id){
    const { data } = await sb.from('budgets').select('*')
      .eq('household_id', state.household.id).eq('category_id', list.category_id).maybeSingle();
    bud=data;
  }

  // registra la transazione (riferita alla busta se c'è, altrimenti al conto)
  const txPayload={
    household_id: state.household.id,
    category_id: list.category_id||null,
    member_id: state.me ? state.me.id : null,
    kind: 'uscita', amount,
    description: `Spesa · ${list.name}`,
    tx_date: new Date().toISOString().slice(0,10),
  };
  if(bud){ txPayload.from_budget=bud.id; }       // la spesa esce dalla busta
  else { txPayload.account_id=list.account_id||null; }  // o dal conto
  const { error: txErr } = await sb.from('transactions').insert(txPayload);
  if(txErr){ showError('sf-error','Errore registrazione: '+txErr.message); return; }

  if(bud){
    // scala SOLO dalla busta (i soldi erano già usciti dal conto quando la busta è stata riempita)
    await sb.from('budgets').update({ balance: (+bud.balance||0) - amount }).eq('id', bud.id);
  } else if(list.account_id){
    // nessuna busta: scala dal conto
    const { data: acc } = await sb.from('accounts').select('*').eq('id', list.account_id).maybeSingle();
    if(acc) await sb.from('accounts').update({ balance: (+acc.balance||0) - amount }).eq('id', acc.id);
  }

  // cancella gli articoli spuntati, lascia i non presi
  await sb.from('shopping_items').delete().eq('list_id', casaState.currentList).eq('checked', true);
  $('spesafatta-modal').classList.add('hidden');
  loadItems();
});


// ---- import lista spesa da screenshot ----
let spesaItems = null;
$('spesa-pick').addEventListener('click', ()=>$('spesa-file').click());
$('spesa-file').addEventListener('change', async (e)=>{
  const file=e.target.files?.[0]; if(!file) return;
  if(!casaState.currentList){ setSpesaStatus('err','Seleziona prima una lista.'); return; }
  setSpesaStatus('load','Leggo la lista dalla foto…');
  try{
    const { base64, mediaType } = await fileToB64Spesa(file);
    const r = await fetch('/api/import-spesa', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ imageBase64:base64, mediaType })
    });
    const data = await r.json();
    if(!r.ok){ setSpesaStatus('err', data.error || 'Errore lettura'); return; }
    spesaItems = (data.items||[]).map(s=>({ name:s, keep:true }));
    if(spesaItems.length===0){ setSpesaStatus('err','Nessun articolo trovato.'); return; }
    clearSpesaStatus(); renderSpesaPreview();
  }catch(err){ setSpesaStatus('err','Errore: '+(err.message||err)); }
  finally{ e.target.value=''; }
});

function renderSpesaPreview(){
  const wrap=$('spesa-preview');
  let html=`<div class="sec-row"><h2>Trovati ${spesaItems.length} articoli</h2></div><div class="card" style="padding:6px 16px;">`;
  spesaItems.forEach((it,i)=>{
    html+=`<label class="spesa-prev-row">
      <input type="checkbox" ${it.keep?'checked':''} data-i="${i}">
      <span>${it.name}</span></label>`;
  });
  html+=`</div>
    <button class="btn-primary" id="spesa-confirm">Aggiungi selezionati</button>
    <button class="btn-ghost" id="spesa-cancel" style="margin-top:8px;">Annulla</button>`;
  wrap.innerHTML=html;
  wrap.querySelectorAll('input[type=checkbox]').forEach(cb=>{
    cb.addEventListener('change',()=>{ spesaItems[parseInt(cb.dataset.i)].keep=cb.checked; });
  });
  $('spesa-confirm').addEventListener('click', confirmSpesa);
  $('spesa-cancel').addEventListener('click', ()=>{ spesaItems=null; wrap.innerHTML=''; });
}

async function confirmSpesa(){
  const keep = spesaItems.filter(it=>it.keep);
  if(keep.length===0 || !casaState.currentList){ spesaItems=null; $('spesa-preview').innerHTML=''; return; }
  const rows = keep.map(it=>({ list_id:casaState.currentList, name:it.name, added_by:state.me?state.me.id:null, source:'manuale' }));
  const btn=$('spesa-confirm'); if(btn){ btn.disabled=true; btn.textContent='Aggiungo…'; }
  const { error } = await sb.from('shopping_items').insert(rows);
  spesaItems=null; $('spesa-preview').innerHTML='';
  if(error){ setSpesaStatus('err','Errore: '+error.message); return; }
  loadItems();
}

function setSpesaStatus(kind,msg){
  const el=$('spesa-status'); if(!el) return;
  const col = kind==='err'?'#e23b5a':kind==='load'?'var(--ink-soft)':'var(--accent)';
  el.innerHTML=`<div style="text-align:center;padding:10px;color:${col};font-size:13px;">${msg}</div>`;
}
function clearSpesaStatus(){ const el=$('spesa-status'); if(el) el.innerHTML=''; }

// converte un File in base64 (riusa lo stesso helper del roster se esiste)
async function fileToB64Spesa(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>{ const res=reader.result; const base64=String(res).split(',')[1]; resolve({ base64, mediaType:file.type||'image/jpeg' }); };
    reader.onerror=()=>reject(new Error('Lettura file fallita'));
    reader.readAsDataURL(file);
  });
}


// ---- quanto resta nella busta della lista ----
async function renderBustaSpesa(){
  const el=$('casa-busta'); if(!el) return;
  const list=casaState.lists.find(l=>l.id===casaState.currentList);
  if(!list || !list.budget_id){ el.classList.add('hidden'); return; }
  const { data:b } = await sb.from('budgets').select('name,balance').eq('id', list.budget_id).maybeSingle();
  if(!b){ el.classList.add('hidden'); return; }
  const v=+b.balance||0;
  el.innerHTML=`Busta ${b.name||'Spesa'}: restano <b style="color:${v<0?'#e23b5a':'inherit'}">${v.toLocaleString('it-IT',{style:'currency',currency:'EUR'})}</b>`;
  el.classList.remove('hidden');
}

// ============================================================
// DISPENSA — "A casa": c'è / sta finendo / finito
// ============================================================
const DISP_SEZ = [['cibo','🍝 Cibo'],['casa','🧽 Casa'],['bambini','👶 Bambini'],['igiene','🧴 Igiene']];
const DISP_ICON = { ok:'✅', poco:'🟡', finito:'🔴' };
const DISP_NEXT = { ok:'poco', poco:'finito', finito:'ok' };
let dispItems = [], dispFiltro = 'tutto';

function listaSpesaId(){
  const l = casaState.lists.find(x=>/^spesa$/i.test((x.name||'').trim())) || casaState.lists.find(x=>!/farmacia/i.test(x.name||''));
  return l ? l.id : null;
}
async function openDispensa(){
  const { data, error } = await sb.from('pantry_items').select('*').eq('household_id', state.household.id).order('section').order('sort_order').order('name');
  if(error){ $('disp-list').innerHTML=`<div class="shop-empty">La dispensa non è ancora pronta (${error.message}).</div>`; return; }
  dispItems = data||[];
  renderDispensa();
}
function renderDispensa(){
  const wrap=$('disp-list'); wrap.innerHTML='';
  DISP_SEZ.forEach(([sez,label])=>{
    let items=dispItems.filter(i=>i.section===sez);
    if(dispFiltro==='manca') items=items.filter(i=>i.status!=='ok');
    if(!items.length) return;
    const card=document.createElement('div'); card.className='card disp-card';
    card.innerHTML=`<div class="disp-h">${label}</div>`;
    items.forEach(it=>{
      const row=document.createElement('div'); row.className='disp-row st-'+it.status;
      row.innerHTML=`<button class="disp-st">${DISP_ICON[it.status]}</button><span class="nm">${it.name}</span><button class="del" title="Elimina">×</button>`;
      row.querySelector('.disp-st').onclick=()=>dispCambia(it, DISP_NEXT[it.status]);
      row.querySelector('.nm').onclick=async()=>{
        const v=prompt('Modifica nome:', it.name); if(v===null||!v.trim()) return;
        it.name=v.trim(); renderDispensa();
        await sbRetry(()=>sb.from('pantry_items').update({ name:it.name }).eq('id', it.id));
      };
      row.querySelector('.del').onclick=async()=>{
        if(!confirm(`Togliere "${it.name}" da A casa?`)) return;
        dispItems=dispItems.filter(x=>x!==it); renderDispensa();
        await sbRetry(()=>sb.from('pantry_items').delete().eq('id', it.id));
      };
      card.appendChild(row);
    });
    wrap.appendChild(card);
  });
  if(!wrap.children.length) wrap.innerHTML=`<div class="shop-empty">${dispFiltro==='manca'?'Non manca niente 🎉':'Vuoto. Aggiungi qui sotto.'}</div>`;
}
// cambia stato; giallo/rosso → in lista Spesa, verde → tolto dalla lista se non ancora comprato
async function dispCambia(it, nuovo){
  const prima=it.status; it.status=nuovo; renderDispensa();
  const { error } = await sbRetry(()=>sb.from('pantry_items').update({ status:nuovo }).eq('id', it.id));
  if(error){ it.status=prima; renderDispensa(); alert('Non salvato (rete). Riprova.'); return; }
  const lid=listaSpesaId(); if(!lid) return;
  const { data: gia } = await sb.from('shopping_items').select('id,name,checked').eq('list_id', lid);
  const match=(gia||[]).filter(x=>(x.name||'').trim().toLowerCase()===it.name.trim().toLowerCase());
  if(nuovo!=='ok' && !match.some(x=>!x.checked)){
    await sb.from('shopping_items').insert({ list_id:lid, name:it.name, added_by:state.me?state.me.id:null, source:'dispensa' });
  }
  if(nuovo==='ok'){
    for(const x of match.filter(x=>!x.checked)) await sb.from('shopping_items').delete().eq('id', x.id);
  }
  if(casaState.currentList===lid) loadItems();
}
// spuntato in lista Spesa → in dispensa torna ✅
async function dispensaDaSpesa(nome, comprato){
  if(!comprato) return;
  const { data } = await sb.from('pantry_items').select('id,name,status').eq('household_id', state.household.id).neq('status','ok');
  const m=(data||[]).filter(x=>x.name.trim().toLowerCase()===String(nome).trim().toLowerCase());
  for(const x of m) await sb.from('pantry_items').update({ status:'ok' }).eq('id', x.id);
}
document.querySelectorAll('#disp-filter .listpill').forEach(p=>p.addEventListener('click', ()=>{
  dispFiltro=p.dataset.f;
  document.querySelectorAll('#disp-filter .listpill').forEach(x=>x.classList.toggle('on', x===p));
  renderDispensa();
}));
async function dispAggiungi(){
  const name=$('disp-new').value.trim(); if(!name) return;
  const section=$('disp-section').value;
  $('disp-new').value='';
  const { data, error } = await sb.from('pantry_items').insert({ household_id:state.household.id, name, section, sort_order:999 }).select().single();
  if(error){ alert('Errore: '+error.message); return; }
  dispItems.push(data); renderDispensa();
}
$('disp-add').addEventListener('click', dispAggiungi);
$('disp-new').addEventListener('keydown', e=>{ if(e.key==='Enter') dispAggiungi(); });

// ---- menù settimanale ----
const MEALS = [['pranzo','Pranzo'],['cena','Cena']];
let menuPast = false;          // mostra i 7 giorni precedenti
let menuDays = 7;              // giorni mostrati da oggi in avanti
let menuFrequenti = [];        // piatti più fatti (dallo storico)
let menuVoli = {};             // { 'YYYY-MM-DD': [member,...] } chi vola quel giorno
let menuPiatti = {};           // { 'nome piatto minuscolo': {id, name, ingredients[]} }

// cibi che gonfiano: lista modificabile (salvata su questo telefono)
const GONFIA_DEFAULT = ['fagioli','ceci','lenticchie','piselli','fave','legumi','cavolo','cavolfiore','cavoletti','broccoli','verza','cipolla','cipolle','aglio','peperoni','porri','carciofi','bibite gassate','birra'];
function gonfiaLista(){
  try{ const v=JSON.parse(localStorage.getItem('mags_gonfia')||'null'); if(Array.isArray(v)) return v; }catch(e){}
  return GONFIA_DEFAULT.slice();
}
function gonfiaMatch(dish){
  const t=(dish||'').toLowerCase();
  return gonfiaLista().find(w=>{ const x=w.trim().toLowerCase(); return x && new RegExp('(^|[^a-zàèéìòù])'+x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).test(t); }) || null;
}

function menuLocalDate(d){ return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function menuToday(){ return menuLocalDate(new Date()); }
function menuAddDays(dateStr, n){
  const d=new Date(dateStr+'T12:00:00'); d.setDate(d.getDate()+n);
  return menuLocalDate(d);
}
function menuMonday(dateStr){
  const d=new Date(dateStr+'T12:00:00'); const wd=(d.getDay()+6)%7;
  return menuAddDays(dateStr, -wd);
}

async function loadMenu(){
  const oggi = menuToday();
  const da = menuAddDays(oggi, -7), a = menuAddDays(oggi, menuDays+1);
  const hid = state.household.id;
  const [{ data }, { data: storico }, { data: lav }] = await Promise.all([
    sb.from('menu_entries').select('*').eq('household_id', hid).gte('entry_date', da).lt('entry_date', a).order('entry_date'),
    sb.from('menu_entries').select('dish').eq('household_id', hid).in('meal', ['pranzo','cena']).order('entry_date', { ascending:false }).limit(1500),
    sb.from('events').select('member_id,start_at,duty_type,note,sick').eq('household_id', hid).eq('category','lavoro')
      .gte('start_at', menuAddDays(oggi,-8)+'T00:00:00').lt('start_at', a+'T00:00:00'),
  ]);
  casaState.menu = data||[];
  const { data: piatti } = await sb.from('dishes').select('id,name,ingredients').eq('household_id', hid);
  menuPiatti = {}; (piatti||[]).forEach(p=>{ menuPiatti[p.name.trim().toLowerCase()]=p; });
  // piatti frequenti
  const cnt={}; const nome={};
  (storico||[]).forEach(r=>{ const d=(r.dish||'').trim(); if(!d) return; const k=d.toLowerCase(); cnt[k]=(cnt[k]||0)+1; if(!nome[k]) nome[k]=d; });
  menuFrequenti = Object.keys(cnt).sort((x,y)=>cnt[y]-cnt[x]).map(k=>nome[k]);
  // giorni di volo (voli early/late, non le riserve)
  menuVoli = {};
  (lav||[]).forEach(e=>{
    if(!['early','late'].includes(e.duty_type) || e.sick) return;
    const d=(e.start_at||'').slice(0,10);
    const m=state.members.find(x=>x.id===e.member_id); if(!m) return;
    (menuVoli[d]=menuVoli[d]||[]); if(!menuVoli[d].includes(m)) menuVoli[d].push(m);
  });
}
function menuEntry(dateStr, meal){
  return casaState.menu.find(m=>m.entry_date===dateStr && m.meal===meal);
}
function menuMealLabel(meal){
  if(meal.startsWith('volo_')){ const m=state.members.find(x=>x.id===meal.slice(5)); return '✈️ '+(m?m.display_name:'Volo'); }
  const f=MEALS.find(([k])=>k===meal); return f?f[1]:meal;
}
function menuDayLabel(dateStr){
  const today=menuToday();
  const d=new Date(dateStr+'T12:00:00').toLocaleDateString('it-IT',{weekday:'long',day:'numeric',month:'short'});
  const base=d.charAt(0).toUpperCase()+d.slice(1);
  if(dateStr===today) return 'Oggi · '+base;
  if(dateStr===menuAddDays(today,1)) return 'Domani · '+base;
  return base;
}
// avviso cibi che gonfiano sulla cena della sera prima di un volo o del giorno di volo
function menuAvviso(dateStr, meal, dish){
  if(meal!=='cena' || !dish) return '';
  const cibo=gonfiaMatch(dish); if(!cibo) return '';
  const domani=menuVoli[menuAddDays(dateStr,1)]||[], oggi=menuVoli[dateStr]||[];
  const chi = domani.length ? domani : oggi; if(!chi.length) return '';
  const quando = domani.length ? 'domani voli' : 'oggi voli';
  return `<div class="menu-warn">⚠️ ${chi.map(m=>m.display_name).join(' e ')}, ${quando}: contiene ${cibo}</div>`;
}

function menuDayNode(dateStr){
  const day=document.createElement('div'); day.className='menu-day'+(dateStr===menuToday()?' today':'');
  const voli=menuVoli[dateStr]||[];
  let html=`<div class="dh">${menuDayLabel(dateStr)}${voli.length?` <span class="menu-volo">✈️ ${voli.map(m=>m.display_name.charAt(0)).join('')}</span>`:''}</div>`;
  const pasti = MEALS.map(([k])=>k).concat(voli.map(m=>'volo_'+m.id));
  pasti.forEach(meal=>{
    const e=menuEntry(dateStr,meal);
    const dish = e?.dish ? `<div class="md">${e.dish}${e.variant_note?`<div class="note">${e.variant_note}</div>`:''}${menuAvviso(dateStr,meal,e.dish)}</div>` : `<div class="md empty">— tocca per aggiungere —</div>`;
    html+=`<div class="menu-meal" data-date="${dateStr}" data-meal="${meal}"><span class="mt">${menuMealLabel(meal)}</span>${dish}</div>`;
  });
  day.innerHTML=html;
  day.querySelectorAll('.menu-meal').forEach(mm=>{
    mm.onclick=()=>openMenuModal(mm.dataset.date, mm.dataset.meal);
  });
  return day;
}

function renderMenu(){
  const wrap=$('casa-menu-list'); wrap.innerHTML='';
  const oggi=menuToday();
  const past=document.createElement('button'); past.className='btn-ghost'; past.style.marginBottom='8px';
  past.textContent = menuPast ? '↓ Nascondi giorni precedenti' : '↑ Giorni precedenti';
  past.onclick=()=>{ menuPast=!menuPast; renderMenu(); };
  wrap.appendChild(past);
  if(menuPast) for(let i=-7;i<0;i++) wrap.appendChild(menuDayNode(menuAddDays(oggi,i)));
  for(let i=0;i<menuDays;i++) wrap.appendChild(menuDayNode(menuAddDays(oggi,i)));
  const piu=document.createElement('button'); piu.className='btn-ghost'; piu.textContent='+ Altri giorni'; piu.style.marginTop='4px';
  piu.onclick=async()=>{ menuDays+=7; await loadMenu(); renderMenu(); };
  wrap.appendChild(piu);
  const rip=document.createElement('button'); rip.className='btn-ghost'; rip.textContent='↻ Ripeti un periodo'; rip.style.marginTop='8px';
  rip.onclick=openRipeti; wrap.appendChild(rip);
  const ing=document.createElement('button'); ing.className='btn-ghost'; ing.textContent='🛒 Aggiungi ingredienti dei giorni mostrati alla Spesa'; ing.style.marginTop='8px';
  ing.onclick=ingredientiSettimana; wrap.appendChild(ing);
  const gf=document.createElement('button'); gf.className='btn-ghost'; gf.textContent='⚙︎ Cibi che gonfiano'; gf.style.marginTop='8px';
  gf.onclick=()=>{
    const v=prompt('Cibi da evitare prima di un volo, separati da virgola:', gonfiaLista().join(', '));
    if(v===null) return;
    const lista=v.split(',').map(x=>x.trim()).filter(Boolean);
    localStorage.setItem('mags_gonfia', JSON.stringify(lista.length?lista:GONFIA_DEFAULT));
    renderMenu();
  };
  wrap.appendChild(gf);
}

// ingredienti ricavati dal nome del piatto (quando il piatto non è nell'archivio)
const INGR_DAL_NOME = [
  [/frittat|uov[ao]/, ['Uova']], [/piadin/, ['Piadine']], [/mozzarell/, ['Mozzarella']],
  [/pomodorin/, ['Pomodorini']], [/pomodor(?!in)/, ['Pomodori']], [/zucchin/, ['Zucchine']],
  [/peperon/, ['Peperoni']], [/melanzan/, ['Melanzane']], [/patat/, ['Patate']], [/zucca/, ['Zucca']],
  [/carot/, ['Carote']], [/spinac/, ['Spinaci']], [/broccol/, ['Broccoli']], [/cavolfior/, ['Cavolfiore']],
  [/funghi/, ['Funghi']], [/insalat(?!a di riso)/, ['Insalata']], [/cetriol/, ['Cetrioli']],
  [/cotolett/, ['Cotolette']], [/pollo/, ['Pollo']], [/tacchin/, ['Tacchino']],
  [/polpett/, ['Carne macinata','Uova','Pangrattato']], [/ragù|ragu/, ['Carne macinata','Passata di pomodoro']],
  [/salmon/, ['Salmone affumicato']], [/tonno/, ['Tonno in scatola']], [/bastoncin/, ['Bastoncini di pesce']],
  [/merluzz|orata|branzin|pesce(?! surg)/, ['Pesce']], [/prosciutt/, ['Prosciutto']], [/affettat/, ['Affettati']],
  [/wurstel|hot ?dog/, ['Wurstel']], [/hamburger/, ['Hamburger']],
  [/pasta|spaghett|penne|fusill|rigaton|farfall/, ['Pasta']], [/pastina/, ['Pastina']], [/riso|risott/, ['Riso']],
  [/cous/, ['Cous cous']], [/gnocch/, ['Gnocchi']], [/tortellin/, ['Tortellini']], [/lasagn/, ['Sfoglie per lasagna','Besciamella']],
  [/ceci/, ['Ceci']], [/lenticch/, ['Lenticchie']], [/fagiol/, ['Fagioli']], [/pisell/, ['Piselli']],
  [/pesto/, ['Pesto']], [/panna/, ['Panna da cucina']], [/parmig|grana/, ['Parmigiano']], [/ricotta/, ['Ricotta']],
  [/stracchin/, ['Stracchino']], [/brodo/, ['Brodo']], [/sugo|passata/, ['Passata di pomodoro']],
];
function ingredientiDalNome(dish){
  const t=(dish||'').toLowerCase(); const out=[];
  INGR_DAL_NOME.forEach(([re,lista])=>{ if(re.test(t)) lista.forEach(x=>{ if(!out.includes(x)) out.push(x); }); });
  return out;
}
// ingredienti di un piatto: quelli salvati nell'archivio, altrimenti ricavati dal nome
function ingredientiDi(dish){
  const p=menuPiatti[(dish||'').trim().toLowerCase()];
  if(p && p.ingredients && p.ingredients.length) return { lista:p.ingredients, dedotti:false };
  return { lista:ingredientiDalNome(dish), dedotti:true };
}

// ingredienti dei piatti della settimana → lista Spesa (salta quelli già a casa o già in lista)
async function ingredientiSettimana(){
  const lid=listaSpesaId(); if(!lid){ alert('Non trovo la lista Spesa.'); return; }
  const oggi=menuToday();
  const piatti=casaState.menu.filter(e=>e.entry_date>=oggi && e.entry_date<menuAddDays(oggi,menuDays) && e.dish);
  const senza=new Set(), ingr=new Map();
  piatti.forEach(e=>{
    const { lista } = ingredientiDi(e.dish);
    if(!lista.length){ senza.add(e.dish); return; }
    lista.forEach(x=>{ const k=x.trim().toLowerCase(); if(k && !ingr.has(k)) ingr.set(k, x.trim()); });
  });
  const [{ data: disp }, { data: gia }] = await Promise.all([
    sb.from('pantry_items').select('name,status').eq('household_id', state.household.id),
    sb.from('shopping_items').select('name,checked').eq('list_id', lid),
  ]);
  const aCasa=new Set((disp||[]).filter(x=>x.status==='ok').map(x=>x.name.trim().toLowerCase()));
  const inLista=new Set((gia||[]).filter(x=>!x.checked).map(x=>x.name.trim().toLowerCase()));
  const daAggiungere=[...ingr].filter(([k])=>!aCasa.has(k) && !inLista.has(k)).map(([,v])=>v);
  const giaCasa=[...ingr].filter(([k])=>aCasa.has(k)).map(([,v])=>v);
  const giaLista=[...ingr].filter(([k])=>!aCasa.has(k) && inLista.has(k)).map(([,v])=>v);
  let msg = daAggiungere.length ? `Aggiungo alla Spesa ${daAggiungere.length} ingredienti:\n${daAggiungere.join(', ')}` : 'Niente da aggiungere.';
  if(giaCasa.length) msg+=`\n\nNon aggiunti perché in "A casa" risultano verdi: ${giaCasa.join(', ')}. Se sono finiti, segnali gialli o rossi in "A casa" e vanno da soli nella Spesa.`;
  if(giaLista.length) msg+=`\n\nGià nella lista: ${giaLista.join(', ')}`;
  if(senza.size) msg+=`\n\nPiatti senza ingredienti: ${[...senza].join(', ')}`;
  if(!daAggiungere.length){ alert(msg); return; }
  if(!confirm(msg)) return;
  const { error } = await sbRetry(()=>sb.from('shopping_items').insert(daAggiungere.map(n=>({ list_id:lid, name:n, added_by:state.me?state.me.id:null, source:'menu' }))));
  if(error){ alert('Errore: '+error.message); return; }
  alert('Fatto: li trovi nella lista Spesa.');
}

// ripeti un periodo: copia i pasti dal… al… a partire da un giorno, solo nei giorni vuoti
function openRipeti(){
  const oggi=menuToday();
  $('rp-dal').value=menuAddDays(oggi,-14); $('rp-al').value=menuAddDays(oggi,-1); $('rp-da').value=oggi;
  clearError('rp-error');
  $('ripeti-modal').classList.remove('hidden');
}
$('rp-cancel').addEventListener('click', ()=>$('ripeti-modal').classList.add('hidden'));
$('ripeti-modal').addEventListener('click', e=>{ if(e.target.id==='ripeti-modal') $('ripeti-modal').classList.add('hidden'); });
$('rp-save').addEventListener('click', async ()=>{
  const dal=$('rp-dal').value, al=$('rp-al').value, da=$('rp-da').value;
  if(!dal||!al||!da||al<dal){ showError('rp-error','Controlla le date.'); return; }
  const giorni=Math.round((new Date(al+'T12:00:00')-new Date(dal+'T12:00:00'))/86400000)+1;
  if(giorni>42){ showError('rp-error','Massimo 6 settimane per volta.'); return; }
  const fineDest=menuAddDays(da, giorni-1);
  const hid=state.household.id;
  const [{ data: src }, { data: dest }] = await Promise.all([
    sb.from('menu_entries').select('*').eq('household_id',hid).gte('entry_date',dal).lte('entry_date',al).in('meal',['pranzo','cena']),
    sb.from('menu_entries').select('entry_date,meal').eq('household_id',hid).gte('entry_date',da).lte('entry_date',fineDest),
  ]);
  const pieni=new Set((dest||[]).map(x=>x.entry_date+'|'+x.meal));
  const rows=[];
  (src||[]).forEach(e=>{
    if(!e.dish) return;
    const off=Math.round((new Date(e.entry_date+'T12:00:00')-new Date(dal+'T12:00:00'))/86400000);
    const d=menuAddDays(da, off);
    if(pieni.has(d+'|'+e.meal)) return;
    let wd=new Date(d+'T12:00:00').getDay(); wd=wd===0?7:wd;
    rows.push({ household_id:hid, entry_date:d, weekday:wd, meal:e.meal, dish:e.dish, variant_note:e.variant_note||null });
  });
  if(!rows.length){ showError('rp-error','Niente da copiare: il periodo è vuoto o i giorni di arrivo sono già pieni.'); return; }
  const { error } = await sbRetry(()=>sb.from('menu_entries').insert(rows));
  if(error){ showError('rp-error','Errore: '+error.message); return; }
  $('ripeti-modal').classList.add('hidden');
  const giorniMostrati=Math.round((new Date(fineDest+'T12:00:00')-new Date(menuToday()+'T12:00:00'))/86400000)+1;
  if(giorniMostrati>menuDays) menuDays=Math.min(giorniMostrati, 49);
  await loadMenu(); renderMenu();
  alert(`Copiati ${rows.length} pasti dal ${da.split('-').reverse().join('/')} al ${fineDest.split('-').reverse().join('/')}.`);
});

let editingMenu = null;
function renderMenuSugg(){
  const sel=$('mn-sugg'); if(!sel) return;
  // menù a rotella (su iPhone) con i piatti fatti più spesso
  sel.innerHTML='<option value="">Scegli tra i piatti più fatti ▾</option>'+
    menuFrequenti.slice(0,60).map((d,i)=>`<option value="${i}">${d.replace(/</g,'&lt;')}</option>`).join('');
  sel.value='';
}
$('mn-sugg').addEventListener('change', ()=>{
  const v=$('mn-sugg').value; if(v==='') return;
  $('mn-dish').value=menuFrequenti[+v];
  $('mn-ingr').value = ingredientiDi(menuFrequenti[+v]).lista.join(', ');
  $('mn-save').click();
});
// salva gli ingredienti nel piatto (archivio)
async function salvaIngredienti(dish){
  const lista=$('mn-ingr').value.split(',').map(x=>x.trim()).filter(Boolean);
  const k=dish.trim().toLowerCase(); const pd=menuPiatti[k];
  const prima = ingredientiDi(dish).lista.join(',');
  if(lista.join(',')===prima && (!pd || pd.ingredients.join(',')===prima)) return;
  if(pd) await sbRetry(()=>sb.from('dishes').update({ ingredients:lista }).eq('id', pd.id));
  else if(lista.length) await sbRetry(()=>sb.from('dishes').insert({ household_id:state.household.id, name:dish.trim(), ingredients:lista }));
}
function openMenuModal(dateStr, meal){
  editingMenu = { dateStr, meal };
  const e=menuEntry(dateStr, meal);
  $('menu-modal-title').textContent = `${menuDayLabel(dateStr)} · ${menuMealLabel(meal)}`;
  $('mn-dish').value = e?.dish || '';
  $('mn-note').value = e?.variant_note || '';
  $('mn-ingr').value = e?.dish ? ingredientiDi(e.dish).lista.join(', ') : '';
  $('mn-clear').style.display = e ? 'block' : 'none';
  clearError('mn-error');
  renderMenuSugg();
  $('menu-modal').classList.remove('hidden');
}
function closeMenuModal(){ $('menu-modal').classList.add('hidden'); }
$('mn-cancel').addEventListener('click', closeMenuModal);
$('menu-modal').addEventListener('click', e=>{ if(e.target.id==='menu-modal') closeMenuModal(); });

$('mn-save').addEventListener('click', async ()=>{
  const dish=$('mn-dish').value.trim();
  if(!dish){ showError('mn-error','Inserisci un piatto o usa Svuota.'); return; }
  const { dateStr, meal } = editingMenu;
  const existing = menuEntry(dateStr, meal);
  // weekday lo calcolo per compatibilità con la colonna esistente
  let wd=new Date(dateStr+'T12:00:00').getDay(); wd=wd===0?7:wd;
  const payload = { household_id:state.household.id, entry_date:dateStr, weekday:wd, meal, dish, variant_note:$('mn-note').value.trim()||null };
  let error;
  try{
    if(existing){ ({error}=await sbRetry(()=>sb.from('menu_entries').update(payload).eq('id', existing.id))); }
    else { ({error}=await sbRetry(()=>sb.from('menu_entries').insert(payload))); }
  }catch(err){ error=err; }
  if(error){ showError('mn-error','Errore di rete, riprova tra un attimo.'); return; }
  try{ await salvaIngredienti(dish); }catch(e){}
  closeMenuModal(); await loadMenu(); renderMenu();
});
$('mn-clear').addEventListener('click', async ()=>{
  const { dateStr, meal } = editingMenu;
  const existing = menuEntry(dateStr, meal);
  if(existing){ await sbRetry(()=>sb.from('menu_entries').delete().eq('id', existing.id)); }
  closeMenuModal(); await loadMenu(); renderMenu();
});

// ============================================================

// ---- Comandi vocali (v1.7.0): finestra con le frasi per Alexa e Siri ----
(function(){
  const m=$('voce-help-modal'); if(!m) return;
  const open=()=>m.classList.remove('hidden'), close=()=>m.classList.add('hidden');
  $('voce-help-open').addEventListener('click', open);
  $('voce-help-close').addEventListener('click', close);
  m.addEventListener('click', e=>{ if(e.target===m) close(); });
})();
