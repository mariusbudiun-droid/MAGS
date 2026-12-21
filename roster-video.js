// ============================================================
// MAGS — Roster da video o screenshot (Ryanair Connect)
// Stessa tecnica di CrewPSR: il video resta sul telefono, si inviano solo i fotogrammi.
// leggiRoster(files, avviso) → giorni letti, uno per data, in ordine.
// La conversione degli orari, l'anteprima e il salvataggio stanno in calendario.js.
// ============================================================
const ROSTER_MAX_FILE = 20;
const ROSTER_MAX_IMMAGINI = 40;
const ROSTER_MAX_SECONDI = 180;

function isVideoFile(f){ return /^video\//.test(f.type||'') || /\.(mov|mp4|m4v)$/i.test(f.name||''); }

async function leggiRoster(files, avviso){
  if(files.length > ROSTER_MAX_FILE) throw new Error(`Al massimo ${ROSTER_MAX_FILE} immagini alla volta.`);

  // uno screenshot solo (tabella web): se è molto alto va a pezzi, una richiesta per pezzo
  if(files.length===1 && !isVideoFile(files[0])){
    const pezzi = await preparaImmagine(files[0], 1600);
    avviso('Leggo il roster…');
    const liste = await inviaGruppi(pezzi.map((p,i)=>({
      images:[p], part: pezzi.length>1 ? `${i+1} of ${pezzi.length}` : undefined,
    })), avviso);
    return unisciGiorni(liste);
  }

  const immagini=[];
  for(const f of files){
    if(isVideoFile(f)) immagini.push(...await videoInFotogrammi(f, avviso));
    else immagini.push(...await preparaImmagine(f, 1000));
  }
  if(immagini.length > ROSTER_MAX_IMMAGINI) throw new Error('Il roster è troppo lungo per una volta sola. Importalo in due parti.');

  // gruppi di 4 immagini consecutive: ogni gruppo ripete l'ultima del precedente, così un
  // giorno tagliato tra due immagini viene letto intero almeno una volta
  const gruppi=[];
  for(let i=0; i<immagini.length; i+=3){
    gruppi.push({ images: immagini.slice(i, i+4) });
    if(i+4 >= immagini.length) break;
  }
  return unisciGiorni(await inviaGruppi(gruppi, avviso));
}

// ---- invio all'AI: due richieste alla volta ----
async function inviaGruppi(gruppi, avviso){
  const liste=[];
  for(let i=0; i<gruppi.length; i+=2){
    if(gruppi.length>1) avviso(`Leggo il roster… ${Math.min(i+2, gruppi.length)} di ${gruppi.length}.`);
    liste.push(...await Promise.all(gruppi.slice(i, i+2).map(inviaRoster)));
  }
  return liste;
}
async function inviaRoster(body){
  const oggi=new Date();
  const today=`${oggi.getFullYear()}-${String(oggi.getMonth()+1).padStart(2,'0')}-${String(oggi.getDate()).padStart(2,'0')}`;
  for(let tentativo=1; ; tentativo++){
    let resp=null, data=null;
    try{
      resp = await fetch('/api/import-roster', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ ...body, today }),
      });
      data = await resp.json();
    }catch(err){ /* rete assente o risposta non leggibile: si riprova */ }
    if(resp && resp.ok && data && data.success) return data.days||[];
    const riprova = data ? !!data.riprova : true;
    if(!riprova || tentativo>=3) throw new Error((data&&data.error) || 'Lettura non riuscita. Controlla la connessione e riprova.');
    // servizio sovraccarico: poca attesa; limite al minuto: serve aspettare di più
    await new Promise(r=>setTimeout(r, resp && resp.status===429 ? 30000 : 4000*tentativo));
  }
}

// ---- immagini ----
function caricaImmagine(file){
  return new Promise((resolve,reject)=>{
    const url=URL.createObjectURL(file);
    const img=new Image();
    img.onload=()=>{ URL.revokeObjectURL(url); resolve(img); };
    img.onerror=()=>{ URL.revokeObjectURL(url); reject(new Error('Una delle immagini non si apre. Riprova con uno screenshot.')); };
    img.src=url;
  });
}
// Riduce l'immagine a JPEG. Quelle molto alte (tabella web intera) si tagliano in al massimo
// 4 pezzi con un po' di sovrapposizione: in un'immagine lunghissima l'AI si ferma prima.
async function preparaImmagine(file, larghezzaMax){
  const img=await caricaImmagine(file);
  const W=img.naturalWidth, H=img.naturalHeight;
  const n = H/W>2.5 ? Math.min(4, Math.ceil(H/(W*1.4))) : 1;
  const bordo = n>1 ? Math.round(H*0.06) : 0;
  const scala=Math.min(1, larghezzaMax/W);
  const out=[];
  for(let i=0; i<n; i++){
    const y0=Math.max(0, Math.round(i*H/n-bordo)), y1=Math.min(H, Math.round((i+1)*H/n+bordo));
    const c=document.createElement('canvas');
    c.width=Math.round(W*scala); c.height=Math.round((y1-y0)*scala);
    const ctx=c.getContext('2d');
    ctx.fillStyle='#fff'; ctx.fillRect(0,0,c.width,c.height);
    ctx.drawImage(img, 0,y0,W,y1-y0, 0,0,c.width,c.height);
    out.push({ base64:c.toDataURL('image/jpeg',0.88).split(',')[1], mediaType:'image/jpeg' });
  }
  return out;
}

// ---- video → fotogrammi ----
// Ogni 0,25 s misura di quanto è scorsa la lista (confrontando la luminosità delle righe) e
// tiene un fotogramma ogni ~70% di schermo, più il primo e l'ultimo.
function vaiAlSecondo(video, t){
  return new Promise(resolve=>{
    let fatto=false;
    const fine=()=>{ if(!fatto){ fatto=true; resolve(); } };
    video.addEventListener('seeked', fine, { once:true });
    setTimeout(fine, 1500);
    video.currentTime=t;
  });
}
// righe di scorrimento tra due profili (positivo = la lista è salita)
function scorrimento(prev, cur, lo, hi){
  let best=0, bestErr=Infinity;
  for(let sh=-40; sh<=160; sh++){
    let err=0, n=0;
    for(let y=lo; y<hi; y++){
      const py=y+sh;
      if(py<lo || py>=hi) continue;
      err+=Math.abs(prev[py]-cur[y]); n++;
    }
    if(n < (hi-lo)*0.3) continue;
    err/=n;
    if(err < bestErr-0.01){ bestErr=err; best=sh; }
  }
  return best;
}
async function videoInFotogrammi(file, avviso){
  const NON_LETTO='Non riesco a leggere questo video. Prova con gli screenshot.';
  const url=URL.createObjectURL(file);
  const video=document.createElement('video');
  video.muted=true; video.playsInline=true; video.setAttribute('playsinline',''); video.preload='auto';
  try{
    await new Promise((resolve,reject)=>{
      video.onloadeddata=resolve;
      video.onerror=()=>reject(new Error(NON_LETTO));
      setTimeout(()=>reject(new Error(NON_LETTO)), 15000);
      video.src=url; video.load();
    });
    // Safari su iPhone disegna i fotogrammi solo dopo che la riproduzione è partita una volta
    try{ await video.play(); video.pause(); }catch(e){}

    const W=video.videoWidth, H=video.videoHeight, durata=video.duration;
    if(!W || !H || !isFinite(durata) || !durata) throw new Error(NON_LETTO);
    if(durata > ROSTER_MAX_SECONDI) throw new Error('Il video dura più di 3 minuti. Registrane uno più corto o dividilo in due.');

    const SW=60, SH=300;
    const piccolo=document.createElement('canvas'); piccolo.width=SW; piccolo.height=SH;
    const sctx=piccolo.getContext('2d', { willReadFrequently:true });
    const lo=Math.round(SH*0.14), hi=Math.round(SH*0.92);   // fuori la barra in alto e quella in basso
    const profilo=()=>{
      sctx.drawImage(video,0,0,SW,SH);
      const px=sctx.getImageData(0,0,SW,SH).data;
      const righe=new Float32Array(SH);
      for(let y=0; y<SH; y++){
        let somma=0;
        for(let x=0; x<SW; x++){ const i=(y*SW+x)*4; somma+=px[i]*0.3+px[i+1]*0.59+px[i+2]*0.11; }
        righe[y]=somma/SW;
      }
      return righe;
    };
    const scala=Math.min(1, 1000/W);
    const grande=document.createElement('canvas');
    grande.width=Math.round(W*scala); grande.height=Math.round(H*scala);
    const gctx=grande.getContext('2d');
    const scatta=()=>{
      gctx.drawImage(video,0,0,grande.width,grande.height);
      return { base64:grande.toDataURL('image/jpeg',0.85).split(',')[1], mediaType:'image/jpeg' };
    };

    const passo=0.25, soglia=(hi-lo)*0.7;
    const out=[];
    let prev=null, mosso=0;
    for(let k=0; k*passo<=durata; k++){
      await vaiAlSecondo(video, Math.min(k*passo, durata-0.05));
      const cur=profilo();
      if(!prev){ out.push(scatta()); prev=cur; continue; }
      mosso+=Math.max(0, scorrimento(prev,cur,lo,hi));
      prev=cur;
      if(mosso>=soglia){ out.push(scatta()); mosso=0; }
      if(out.length>ROSTER_MAX_IMMAGINI) break;   // leggiRoster avvisa che è troppo lungo
      if(k%8===0) avviso(`Guardo il video… ${Math.round(k*passo/durata*100)}%.`);
    }
    if(mosso>0){ await vaiAlSecondo(video, durata-0.05); out.push(scatta()); }
    return out;
  } finally {
    video.removeAttribute('src'); video.load();
    URL.revokeObjectURL(url);
  }
}

// ---- unione dei risultati ----
const GIORNI_EN = ['sun','mon','tue','wed','thu','fri','sat'];
// A cavallo di Capodanno l'AI può sbagliare anno: tra anno, +1 e −1 sceglie quello che
// combacia con il giorno della settimana stampato, il più vicino a oggi.
function correggiData(d, oggiMs){
  const m=String(d.date||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(!m) return null;
  const y=+m[1], mese=+m[2]-1, g=+m[3];
  const dow=GIORNI_EN.indexOf(String(d.dow||'').slice(0,3).toLowerCase());
  // data vicina a oggi: l'anno è giusto anche se il giorno della settimana è letto male
  if(Math.abs(Date.UTC(y, mese, g)-oggiMs) < 100*86400000) return m[0];
  let best=null;
  for(const anno of [y, y+1, y-1]){
    const t=Date.UTC(anno, mese, g), dt=new Date(t);
    if(dt.getUTCMonth()!==mese) continue;
    if(dow<0){ if(anno!==y) continue; }
    else if(dt.getUTCDay()!==dow) continue;
    const dist=Math.abs(t-oggiMs);
    if(!best || dist<best.dist) best={ anno, dist };
  }
  return `${best?best.anno:y}-${m[2]}-${m[3]}`;
}
// quanto è completa una lettura: serve a scegliere tra due copie dello stesso giorno
function completezza(d){
  return (d.flights?.length||0)*10 + (d.training?5:0) + (d.hsbyStart?2:0) + (d.hsbyEnd?2:0) + (d.checkIn?1:0) + (d.checkOut?1:0);
}
function unisciGiorni(liste){
  const n=new Date(), oggiMs=Date.UTC(n.getFullYear(), n.getMonth(), n.getDate());
  const perData={};
  for(const lista of liste){
    for(const d of (Array.isArray(lista)?lista:[])){
      if(!d || !d.type) continue;
      const data=correggiData(d, oggiMs);
      if(!data) continue;
      const nuovo={ ...d, date:data }, vecchio=perData[data];
      if(!vecchio){ perData[data]=nuovo; continue; }
      const [meglio, altro] = completezza(nuovo)>completezza(vecchio) ? [nuovo,vecchio] : [vecchio,nuovo];
      // giorno di volo tagliato tra due immagini: recupera check-in, check-out e training dall'altra copia
      if(meglio.type==='flight' && ['flight','training'].includes(altro.type)){
        ['checkIn','checkOut','training'].forEach(k=>{ if(!meglio[k] && altro[k]) meglio[k]=altro[k]; });
      }
      perData[data]=meglio;
    }
  }
  return Object.keys(perData).sort().map(k=>perData[k]);
}
