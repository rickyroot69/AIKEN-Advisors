/* Invierte con Claude — v0 (catalogo real TR, datos de mercado = placeholder) */
const COL={accent:'#d8c9a3',warm:'#c89b6c',claude:'#D97757',info:'#6ec1c9',up:'#6fbf73',down:'#d6695f',muted:'#a39d92',gray:'#8a8377',green:'#8fb0a0'};
Chart.defaults.color=COL.muted;Chart.defaults.font.family="'Inter',sans-serif";Chart.defaults.font.size=11;
const TYPE_COLOR={stock:COL.accent,fund:COL.info,bond:COL.green,crypto:COL.claude,synthetic:COL.warm,derivative:COL.down,mutualFund:COL.up,cash:COL.accent};
const TYPE2CAT={fund:'RV Global',stock:'RV EE. UU.',bond:'Renta fija',synthetic:'Metales',crypto:'Cripto',derivative:'RV EE. UU.',mutualFund:'RV Global',cash:'Renta fija'};
// Capital Market Assumptions: retorno esperado NOMINAL a largo plazo por clase de activo (prudente, prospectivo).
// La rentabilidad esperada de la cartera = media de estos valores ponderada por el peso real de cada clase
// (así la cifra es coherente para cualquier cartera y ningún activo "afortunado" puede dispararla). Editable.
const CMA={'RV Global':0.07,'RV EE. UU.':0.07,'Renta fija':0.035,'Metales':0.04,'Cripto':0.11};
const CMA_DEFAULT=0.06;
// Frecuencias del plan de compra automática. perMonth = nº de compras al mes (para normalizar a "/mes");
// days/months = paso para avanzar la fecha en la ejecución automática.
const FREQ={
  weekly:{label:'Semanal',suf:'/sem',perMonth:52/12,days:7},
  biweekly:{label:'Cada 15 días',suf:'/15 d',perMonth:2,days:14},
  monthly:{label:'Mensual',suf:'/mes',perMonth:1,months:1},
  quarterly:{label:'Cada 3 meses',suf:'/3 m',perMonth:1/3,months:3},
};
function freqOf(p){return FREQ[p&&p.freq]||FREQ.monthly;}
// ¿Cuándo se ejecutan las compras de un plan? (p.sched) — como Trade Republic:
//  early = a principios de mes: SIEMPRE el día 2 · mid = a mediados de mes: SIEMPRE el día 16
// El usuario siempre ve un 2 o un 16; si esa fecha cae en fin de semana, la compra se REGISTRA el
// primer día hábil siguiente (L-V, sin festivos: aproximación). Fechas en UTC, como dstr()/today().
const SCHED={early:'A principios de mes',mid:'A mediados de mes'};
const isBizT=t=>{const w=new Date(t).getUTCDay();return w>=1&&w<=5;};
const nextBizT=t=>{while(!isBizT(t))t+=864e5;return t;};
function schedDayT(y,m,sched){ // día NOMINAL de compra de un mes (m puede desbordar el año)
  y+=Math.floor(m/12);m=((m%12)+12)%12;
  return Date.UTC(y,m,sched==='mid'?16:2);
}
// Ancla del plan = el próximo 2/16 ESTRICTAMENTE posterior al inicio (el plan nunca compra el día en
// que se crea). Es la MISMA para cualquier frecuencia: cambiar la frecuencia no mueve la fecha de
// inicio, solo cada cuánto se repite a partir del ancla.
function planAnchor(p){
  const start=new Date(p.start||p.lastAuto||today()).getTime(),s=new Date(start);
  let t=schedDayT(s.getUTCFullYear(),s.getUTCMonth(),p.sched);
  if(t<=start)t=schedDayT(s.getUTCFullYear(),s.getUTCMonth()+1,p.sched);
  return t;
}
// Fechas de EJECUCIÓN de las compras de un plan hasta toTs (pueden ser pasadas si el plan se creó con
// fecha antigua → syncPlans las registra a precio histórico). Parten del ancla y avanzan según la
// frecuencia: semanal/quincenal +7/14 días; mensual/trimestral el día 2/16 de cada 1/3 meses. Si la
// fecha nominal cae en finde, la ejecución se desplaza al primer día hábil siguiente.
function planDates(p,toTs){
  const f=freqOf(p),anchor=planAnchor(p),out=[];
  if(f.days){
    for(let i=0,t=anchor;i<1600&&nextBizT(t)<=toTs;i++,t+=f.days*864e5)out.push(nextBizT(t));
  }else{
    const a=new Date(anchor);
    for(let i=0,m=a.getUTCMonth();i<800;i++,m+=f.months){
      const t=nextBizT(schedDayT(a.getUTCFullYear(),m,p.sched));
      if(t>toTs)break;
      out.push(t);
    }
  }
  return out;
}
// Primera fecha NOMINAL del plan (lo que ve el usuario: siempre un 2 o un 16) para el "a partir del …"
function firstPlanDate(p){return planAnchor(p);}
const MES3=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
function dShort(t){const d=new Date(t);return String(d.getUTCDate()).padStart(2,'0')+' '+MES3[d.getUTCMonth()]+' '+String(d.getUTCFullYear()%100).padStart(2,'0');}
// icono "repetir" (mismo estilo de trazo que el resto de la UI), sustituye al emoji 🔁
const IREC='<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:-2px"><path d="M17 2l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// Cuenta remunerada de Trade Republic: activo especial (efectivo que renta interés). Tipo variable.
let CASH_RATE=0.0202; // TAE de la cuenta (rentabilidad anual equivalente). Se deriva del tipo del BCE (TIN) con pago/capitalización MENSUAL: (1+TIN/12)^12-1. Default ~2,02% (BCE 2%).
let CASH_TIN=0.02;    // tipo NOMINAL del BCE (facilidad de depósito), tal cual lo da /api/cash-rate
let CASH_ASOF=null;   // fecha del último dato del BCE (para mostrar "act. …")
let CASH_NEXT=null;   // próximo cambio del BCE ya aprobado pero aún no en vigor: {tin,tae,date} (o null)
const TR_URL='https://trade.re/adrian_26';
const CASH={isin:'CASH_TR',name:'Cuenta remunerada',type:'cash',type_label:'Cuenta remunerada',issuer:'Trade Republic',cat:'Renta fija',currency:'EUR',sector:'Liquidez remunerada',rate:CASH_RATE,special:true,has_logo:1,logo:'/vendor/traderepublic.png',
  description:'La cuenta remunerada de Trade Republic paga intereses sobre tu efectivo no invertido, con disponibilidad diaria y sin permanencia.'};
const DERIV_LABEL={knockOutProduct:'Knock-Outs',vanillaWarrant:'Warrants',factorCertificate:'Certificados Factor'};
// Traducción de industrias/sectores que devuelven las APIs en inglés
const SECTOR_ES={'Technology':'Tecnología','Consumer Electronics':'Electrónica de consumo','Semiconductors':'Semiconductores','Software':'Software','Media':'Medios','Retail':'Comercio minorista','Banking':'Banca','Insurance':'Seguros','Financial Services':'Servicios financieros','Asset Management':'Gestión de activos','Pharmaceuticals':'Farmacéuticas','Biotechnology':'Biotecnología','Healthcare':'Salud','Health Care':'Salud','Automobiles':'Automoción','Automotive':'Automoción','Energy':'Energía','Oil & Gas':'Petróleo y gas','Utilities':'Servicios públicos','Real Estate':'Inmobiliario','Telecommunication':'Telecomunicaciones','Telecommunications':'Telecomunicaciones','Communications':'Comunicaciones','Industrial Products':'Productos industriales','Aerospace & Defense':'Aeroespacial y defensa','Chemicals':'Química','Food Products':'Alimentación','Beverages':'Bebidas','Logistics & Transportation':'Logística y transporte','Transportation':'Transporte','Hotels, Restaurants & Leisure':'Hostelería y ocio','Textiles, Apparel & Luxury Goods':'Textil, moda y lujo','Metals & Mining':'Metales y minería','Construction':'Construcción','Machinery':'Maquinaria','Airlines':'Aerolíneas','Consumer products':'Productos de consumo','Electrical Equipment':'Equipamiento eléctrico','Internet':'Internet','Internet Software/Services':'Internet y software','Restaurants':'Restauración','Apparel':'Moda','Tobacco':'Tabaco','Agriculture':'Agricultura'};
function trSector(s){return s?(SECTOR_ES[s]||s.replace(/\s*-\s*Global$/,'')):s;}
function derivTags(s){return (s?s.split(';').filter(Boolean):[]).map(c=>`<span class="chip">${esc(DERIV_LABEL[c]||c)}</span>`).join(' ');}

const charts={};
function destroy(id){if(charts[id]){charts[id].destroy();delete charts[id];}}
function rng(s){return function(){s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;}}
function series(n,start,end,vol,seed){const r=rng(seed),a=[],d=Math.pow(end/start,1/(n-1));let v=start;for(let i=0;i<n;i++){a.push(+(v*(1+(r()-.5)*vol)).toFixed(2));v*=d;}a[n-1]=end;return a;}
function yearLabels(n,sy){const a=[];for(let i=0;i<n;i++)a.push(i%4===0?String(sy+Math.floor(i/4)):'');return a;}
/* ---- moneda de visualización (€/$) + conversión por tipo de cambio ---- */
let DISP=(typeof localStorage!=='undefined'&&localStorage.getItem('disp_cur')==='USD')?'USD':'EUR';
let FX={EUR:1}; // unidades por 1 EUR (base EUR)
const normCur=c=>(c||'EUR').toUpperCase().replace('€','EUR').replace('$','USD');
async function ensureFx(){if(FX.USD)return FX;try{const d=await jget('/api/fx?base=EUR');if(d&&d.rates)FX={EUR:1,...d.rates};}catch(e){}return FX;}
// TAE de la cuenta remunerada = facilidad de depósito del BCE (backend cachea 24h con fallback). Actualiza CASH_RATE y CASH.rate.
async function ensureCashRate(){try{const d=await jget('/api/cash-rate');if(d&&typeof d.rate==='number'){CASH_TIN=d.rate;CASH_RATE=Math.pow(1+d.rate/12,12)-1;/* TIN del BCE -> TAE (intereses pagados mensualmente) */CASH.rate=CASH_RATE;CASH_ASOF=d.asOf||null;CASH_NEXT=(d.next&&typeof d.next.rate==='number')?{tin:d.next.rate,tae:Math.pow(1+d.next.rate/12,12)-1,date:d.next.asOf||null}:null;}}catch(e){}return CASH_RATE;}
function conv(v,from){if(v==null)return null;from=normCur(from);const rf=FX[from],rd=FX[DISP];if(!rf||!rd)return v;return v/rf*rd;}
function toEUR(v,from){from=normCur(from);const r=FX[from];return (v==null||!r)?v:v/r;}
function curSym2(){return DISP==='USD'?'$':'€';}
// Formato de moneda según la divisa de visualización:
//  USD -> símbolo DELANTE y formato en-US (coma miles, punto decimales): $1,234.56
//  EUR -> símbolo DETRÁS y formato es-ES (punto miles, coma decimales): 1.234,56 €
const numLoc=()=>DISP==='USD'?'en-US':'es-ES';
function wrapSym(numStr,suffix){return DISP==='USD'?('$'+numStr+(suffix||'')):(numStr+(suffix||'')+' €');}
function moneyFmt(x,minD,maxD){if(x==null||isNaN(x))return '—';const neg=x<0,a=Math.abs(x);const s=a.toLocaleString(numLoc(),{minimumFractionDigits:minD,maximumFractionDigits:maxD,useGrouping:'always'});return (neg?'-':'')+wrapSym(s,'');}
// Porcentajes: SIEMPRE formato español (coma decimal), independientemente de la divisa
function pctNum(v,d){d=(d==null?1:d);return v==null?'—':v.toLocaleString('es-ES',{minimumFractionDigits:d,maximumFractionDigits:d});}
const fmt=v=>moneyFmt(v,0,0);
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const IINFO='<svg class="iico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01" stroke-linecap="round"/></svg>';
function initials(name){return (name||'?').replace(/[^\p{L}\p{N} ]/gu,'').trim().slice(0,2).toUpperCase()||'?';}
function ticon(item,size){
  const c=TYPE_COLOR[item.type]||COL.accent;
  const img=(item.has_logo&&item.logo)?`<img alt="" src="${esc(item.logo)}" onload="this.previousElementSibling.style.display='none'" onerror="this.remove()">`:'';
  const ini=item.type==='cash'?'€':initials(item.name);
  return `<div class="ticon" style="width:${size}px;height:${size}px;font-size:${Math.round(size*0.32)}px;color:${c}"><span class="ini">${esc(ini)}</span>${img}</div>`;
}

/* ---------- analítica (Umami): no-op si el script no está cargado (p. ej. en local) ---------- */
function track(name,data){try{if(window.umami&&umami.track)umami.track(name,data||undefined);}catch(e){}}
function trackPage(url,title){try{if(window.umami&&umami.track)umami.track(p=>({...p,url:url,title:title||document.title}));}catch(e){}}

/* ---------- navegacion de pantallas ---------- */
function showScreen(id){
  document.querySelectorAll('.screen').forEach(e=>e.classList.remove('active'));
  document.getElementById(id).classList.add('active');
  document.querySelectorAll('.topnav .tab').forEach(t=>t.classList.toggle('active',t.dataset.screen===id));
  window.scrollTo({top:0,behavior:'smooth'});
}
function showDashboard(){showScreen('s-portfolio');renderPortfolio();trackPage('/portfolio','Mi portfolio');}
function openExplore(){showScreen('s-explorar');document.getElementById('exploreList').style.display='';document.getElementById('exploreDetail').style.display='none';renderSubfilters();if(!CAT.items.length)resetCatalog();trackPage('/explorar','Explorar activos');}
function goScreen(s){if(s==='s-explorar')openExplore();else if(s==='s-test')openTest();else showDashboard();}
document.addEventListener('click',e=>{const b=e.target.closest('[data-screen]');if(b)goScreen(b.dataset.screen);if(e.target.closest('[data-cash]'))openAsset('CASH_TR','dash');});

/* ---------- EXPLORAR (API real) ---------- */
const CAT={q:'',filter:'all',facets:{},offset:0,total:0,loading:false,items:[]};
const PAGE=60;
// Subfiltros por sección, en GRUPOS toggleables (param = nombre del filtro en el backend: 'sub'=región/subyacente,
// 'cls'=clase RV/RF por heurística de nombre). all = valores activos por defecto (todos). opts = [etiqueta, valor].
const SUBGROUPS={
  ETFs:[
    {param:'cls',label:'Clase',all:['RV','RF','MP'],opts:[['Renta variable','RV'],['Renta fija','RF'],['Materias primas','MP']]},
    {param:'sub',label:'Región',all:['Global','América del Norte','Europa','Asia y Pacífico'],opts:[['Global','Global'],['EE. UU.','América del Norte'],['Europa','Europa'],['Asia-Pacífico','Asia y Pacífico']]},
  ],
  Acciones:[{param:'sub',label:'Región',all:['América del Norte','Europa','Asia y Pacífico'],opts:[['EE. UU.','América del Norte'],['Europa','Europa'],['Asia-Pacífico','Asia y Pacífico']]}],
  Derivados:[{param:'sub',label:'Subyacente',all:['Índices','Materias primas','Divisas'],opts:[['Índices','Índices'],['Materias primas','Materias primas'],['Divisas','Divisas']]}],
};
function subGroups(){return SUBGROUPS[CAT.filter]||null;}
function resetFacets(filter){CAT.facets={};(SUBGROUPS[filter]||[]).forEach(g=>CAT.facets[g.param]=g.all.slice());} // todos activos
function facetParam(g){const act=CAT.facets[g.param]||[];return act.length>=g.all.length?'':act.join('|');} // '' = todos (sin filtro)
async function fetchAssets(){
  const u=new URL('/api/assets',location.origin);
  u.searchParams.set('search',CAT.q);u.searchParams.set('type',CAT.filter);
  let cls='',sub='';(subGroups()||[]).forEach(g=>{const v=facetParam(g);if(g.param==='cls')cls=v;else sub=v;});
  u.searchParams.set('sub',sub);u.searchParams.set('cls',cls);
  u.searchParams.set('limit',PAGE);u.searchParams.set('offset',CAT.offset);
  const r=await fetch(u);return r.json();
}
function renderSubfilters(){
  const box=document.getElementById('exSub'),gs=subGroups();
  if(!gs){box.style.display='none';box.innerHTML='';return;}
  box.style.display='flex';
  box.innerHTML=gs.map(g=>'<div class="subgroup"><span class="subgroup-lab">'+g.label+'</span>'+g.opts.map(o=>'<span class="subpill'+((CAT.facets[g.param]||[]).includes(o[1])?' active':'')+'" data-param="'+g.param+'" data-sub="'+esc(o[1])+'">'+esc(o[0])+'</span>').join('')+'</div>').join('');
}
function catalogCard(it){
  const sub=it.issuer||it.sector||it.country||it.type_label;
  return `<div class="card tight acard" data-isin="${esc(it.isin)}">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
      <div style="display:flex;gap:11px;align-items:center;min-width:0">
        ${ticon(it,40)}
        <div style="min-width:0;flex:1"><div class="tk" style="font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(it.name)}</div>
        <div class="muted" style="font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(sub)}</div></div>
      </div>
      <span class="chip">${esc(it.type_label)}</span>
    </div>
    ${it.derivative_categories?`<div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:11px">${derivTags(it.derivative_categories)}</div>`:''}
    <div class="muted mono" style="font-size:10.5px;margin-top:11px">${it.ticker?`<b style="color:var(--accent)">${esc(it.ticker)}</b> · `:''}${esc(it.isin)}</div>
  </div>`;
}
// Tarjeta de la Cuenta remunerada en el explorador (activo sintético del front; el backend no la conoce)
function cashCard(){
  const r=(CASH_RATE*100).toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2});
  return `<div class="card tight acard" data-isin="CASH_TR">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
      <div style="display:flex;gap:11px;align-items:center;min-width:0">
        ${ticon(CASH,40)}
        <div style="min-width:0"><div class="tk" style="font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:150px">Cuenta remunerada</div>
        <div class="muted" style="font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:150px">Trade Republic · ${r}% TAE</div></div>
      </div>
      <span class="chip">Cuenta</span>
    </div>
    <div class="muted" style="font-size:11px;margin-top:11px">Efectivo remunerado · riesgo muy bajo</div>
  </div>`;
}
async function resetCatalog(){
  CAT.offset=0;CAT.items=[];CAT.loading=true;
  const g=document.getElementById('catalogGrid'),lm=document.getElementById('loadMore');
  if(CAT.filter==='cash'){ // solo la cuenta remunerada
    CAT.loading=false;CAT.total=1;
    g.innerHTML=cashCard();lm.style.display='none';wireCards();return;
  }
  if(subGroups()&&subGroups().some(gr=>(CAT.facets[gr.param]||[]).length===0)){ // algún grupo con todo desactivado
    CAT.loading=false;CAT.total=0;
    g.innerHTML='<div class="loadmore" style="grid-column:1/-1">Activa al menos un filtro de cada grupo para ver activos</div>';lm.style.display='none';return;
  }
  g.innerHTML='<div class="loadmore" style="grid-column:1/-1">Cargando…</div>';
  const d=await fetchAssets();
  CAT.total=d.total;CAT.items=d.items;CAT.offset=d.items.length;CAT.loading=false;
  // el titular #catCount muestra el TOTAL real del catálogo (fijado en init), no la cifra filtrada
  const pinCash=(CAT.filter==='all'&&!CAT.q); // fijada arriba del todo en "Todos"
  g.innerHTML=(pinCash?cashCard():'')+(d.items.length?d.items.map(catalogCard).join(''):(pinCash?'':'<div class="loadmore" style="grid-column:1/-1">Sin resultados</div>'));
  wireCards();updateLoadMore();
}
async function loadMore(){
  if(CAT.loading||CAT.offset>=CAT.total)return;
  CAT.loading=true;document.getElementById('loadMore').textContent='Cargando…';
  const d=await fetchAssets();
  CAT.items=CAT.items.concat(d.items);CAT.offset+=d.items.length;CAT.loading=false;
  document.getElementById('catalogGrid').insertAdjacentHTML('beforeend',d.items.map(catalogCard).join(''));
  wireCards();updateLoadMore();
}
function updateLoadMore(){
  const el=document.getElementById('loadMore');
  if(CAT.offset<CAT.total){el.style.display='';el.textContent=`Mostrando ${CAT.offset.toLocaleString('es-ES')} de ${CAT.total.toLocaleString('es-ES')} · desplázate para ver más`;}
  else el.style.display='none';
}
function wireCards(){document.querySelectorAll('#catalogGrid .acard').forEach(el=>{if(el._w)return;el._w=1;el.addEventListener('click',()=>openAsset(el.dataset.isin,'explore'));});}
new IntersectionObserver(es=>{if(es[0].isIntersecting)loadMore();}).observe(document.getElementById('loadMore'));
let searchT;
document.getElementById('searchInp').addEventListener('input',e=>{clearTimeout(searchT);searchT=setTimeout(()=>{CAT.q=e.target.value.trim();resetCatalog();},250);});
document.querySelectorAll('#exFilters .apill').forEach(p=>p.addEventListener('click',()=>{document.querySelectorAll('#exFilters .apill').forEach(x=>x.classList.remove('active'));p.classList.add('active');CAT.filter=p.dataset.f;resetFacets(CAT.filter);renderSubfilters();resetCatalog();track('explorar-categoria',{categoria:CAT.filter});}));
// toggle de cada subfiltro dentro de su grupo (multi-selección)
document.getElementById('exSub').addEventListener('click',e=>{const p=e.target.closest('.subpill');if(!p)return;const param=p.dataset.param,v=p.dataset.sub,arr=CAT.facets[param]||(CAT.facets[param]=[]),i=arr.indexOf(v);if(i>=0)arr.splice(i,1);else arr.push(v);p.classList.toggle('active',arr.includes(v));resetCatalog();});

/* ---------- FICHA DE ACTIVO (catalogo + placeholder de mercado) ---------- */
let cameFrom='dash',currentItem=null;
async function openAsset(isin,from){
  cameFrom=from||'dash';_mineExp=false;showScreen('s-explorar');
  document.getElementById('exploreList').style.display='none';document.getElementById('exploreDetail').style.display='';
  document.getElementById('reportBody').innerHTML='<div class="card"><div class="loadmore">Cargando ficha…</div></div>';
  document.getElementById('reportCalc').innerHTML='';
  window.scrollTo({top:0,behavior:'smooth'});
  if(isin==='CASH_TR'){currentItem=CASH;renderReport(CASH);trackPage('/activo/CASH_TR','Cuenta remunerada');return;}
  try{const r=await fetch('/api/asset/'+encodeURIComponent(isin));currentItem=await r.json();renderReport(currentItem);trackPage('/activo/'+isin,(currentItem&&currentItem.name)||isin);}
  catch(e){document.getElementById('reportBody').innerHTML='<div class="note">No se pudo cargar la ficha.</div>';}
}
document.getElementById('backToList').addEventListener('click',()=>{if(cameFrom==='explore'){document.getElementById('exploreList').style.display='';document.getElementById('exploreDetail').style.display='';document.getElementById('exploreDetail').style.display='none';showScreen('s-explorar');document.getElementById('exploreList').style.display='';}else showDashboard();});

function chips(label,val){return val?`<span class="chip">${esc(label)}: ${esc(val)}</span>`:'';}
function splitTags(s){return s?s.split(';').filter(Boolean):[];}
// priceFmt/bigFmt CONVIERTEN de la moneda de origen 'c' a la moneda de visualización (DISP)
function priceFmt(v,c){const x=conv(v,c);if(x==null)return '—';const d=Math.abs(x)>=1?2:4;return moneyFmt(x,d,d);}
function bigFmt(v,c){const x=conv(v,c);if(x==null)return '—';const a=Math.abs(x),L=numLoc();if(a>=1e12)return wrapSym((x/1e12).toLocaleString(L,{maximumFractionDigits:2}),' bill.');if(a>=1e9)return wrapSym((x/1e9).toLocaleString(L,{maximumFractionDigits:2}),' mil M');if(a>=1e6)return wrapSym((x/1e6).toLocaleString(L,{maximumFractionDigits:1}),' M');return wrapSym(x.toLocaleString(L,{maximumFractionDigits:0}),'');}
function pctTag(v){if(v==null)return '—';const up=v>=0;return `<span class="${up?'up':'down'}">${up?'+':''}${pctNum(v,2)}%</span>`;}
async function jget(u){try{const r=await fetch(u);return await r.json();}catch(e){return null;}}
function shortDate(t){return new Date(t).toLocaleDateString('es-ES',{month:'short',year:'2-digit'});}
function fmtAsOf(t){return t?new Date(t).toLocaleString('es-ES',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'';}
// etiqueta de procedencia arriba a la derecha: fuente · act. fecha
function prov(source,asOf){return `<span class="sub">${esc(source)}${asOf?(' · act. '+fmtAsOf(asOf)):''}</span>`;}
// glosario para tooltips de ratios/datos
const GLOSSARY={
  per:['PER (precio/beneficio)','Cuántas veces el precio de la acción contiene el beneficio anual por acción. Orienta si está cara o barata.','PER = Precio ÷ Beneficio por acción'],
  pbv:['Precio / Valor contable','Compara el precio con el valor contable (patrimonio) por acción.','P/VC = Precio ÷ Valor contable por acción'],
  psales:['Precio / Ventas','Veces que la capitalización contiene las ventas anuales.','P/V = Capitalización ÷ Ventas'],
  roe:['ROE — rentabilidad sobre el patrimonio','Beneficio que genera la empresa por cada euro de patrimonio de los accionistas.','ROE = Beneficio neto ÷ Patrimonio neto'],
  roa:['ROA — rentabilidad sobre activos','Beneficio que genera por cada euro de activos.','ROA = Beneficio neto ÷ Activos totales'],
  grossMargin:['Margen bruto','Porcentaje de las ventas que queda tras el coste de producir.','= (Ventas − Coste de ventas) ÷ Ventas'],
  netMargin:['Margen neto','Porcentaje de las ventas que acaba convirtiéndose en beneficio.','= Beneficio neto ÷ Ventas'],
  divYield:['Rentabilidad por dividendo','Dividendo anual respecto al precio actual de la acción.','= Dividendo anual ÷ Precio'],
  beta:['Beta','Sensibilidad frente al mercado: 1 = se mueve igual; >1 = más volátil; <1 = más estable.','Pendiente del activo frente a su índice'],
  eps:['BPA — beneficio por acción','Parte del beneficio neto que corresponde a cada acción.','BPA = Beneficio neto ÷ Nº de acciones'],
  debtToEquity:['Deuda / Patrimonio','Cuánta deuda tiene la empresa por cada euro de patrimonio. Más alto = más apalancada.','= Deuda total ÷ Patrimonio neto'],
  currentRatio:['Ratio corriente','Capacidad de pagar las deudas a corto plazo. Por encima de 1 es saludable.','= Activo corriente ÷ Pasivo corriente'],
  ret52w:['Rentabilidad 52 semanas','Cuánto ha subido o bajado el precio en el último año.','= (Precio hoy ÷ Precio hace 1 año) − 1'],
  fdv:['Valoración totalmente diluida (FDV)','Capitalización que tendría si ya circulara todo el suministro máximo.','FDV = Precio × Suministro máximo'],
  mcap:['Capitalización de mercado','Valor total de las monedas/acciones en circulación.','= Precio × Suministro en circulación'],
  ath:['Máximo histórico','El precio más alto alcanzado en toda su historia.'],
  atl:['Mínimo histórico','El precio más bajo registrado en toda su historia.'],
  supply:['Suministro','Monedas en circulación frente al máximo que llegarán a existir.'],
  vol24:['Volumen 24h','Valor total negociado en las últimas 24 horas.'],
  sentiment:['Sentimiento','Porcentaje de la comunidad con una visión alcista del activo.'],
  drawdown:['Peor caída (máximo drawdown)','La mayor caída acumulada desde un máximo hasta el siguiente mínimo del histórico.','= mín(Valor ÷ Máximo previo − 1)'],
  volatility:['Volatilidad anual','Cuánto oscila la rentabilidad mes a mes; a más volatilidad, más riesgo.','= Desviación típica mensual × √12'],
  worst12:['Peor periodo de 12 meses','La mayor pérdida sufrida en cualquier ventana de 12 meses del histórico.'],
  cagr:['Rentabilidad anual histórica (CAGR)','La rentabilidad media anual compuesta de tu cartera usando todo el histórico disponible de tus posiciones.','CAGR = (valor final ÷ valor inicial)^(1/años) − 1'],
  expret:['Rentabilidad esperada anual','Estimación prospectiva del retorno medio anual de tu cartera. No extrapola el pasado (que en ventanas cortas o con activos muy alcistas como la cripto se dispara): asigna un retorno esperado de largo plazo a cada clase de activo y los pondera por su peso en tu cartera.','= Σ (peso de cada clase × retorno esperado de la clase)'],
  valorTotal:['Valor total','El valor de mercado actual de todas tus posiciones (unidades × precio de hoy). No incluye efectivo que tengas fuera de la cartera ni el dinero retirado en ventas.'],
  invertido:['Invertido','El coste de lo que mantienes ahora: unidades actuales × tu precio medio de compra. Es lo aportado que sigue invertido; no descuenta lo que sacaste al vender.'],
  gananciaPL:['Ganancia / pérdida','Plusvalía latente (no realizada): valor actual − invertido. No incluye lo que ya ganaste o perdiste en ventas anteriores ni los dividendos cobrados.'],
  anualizada:['Rentabilidad anualizada','Tu rentabilidad media por año desde tu primera compra: (valor actual ÷ invertido)^(1/años) − 1. Refleja cuánto ha crecido lo que tienes, no el dinero ya vendido.'],
  patrimonio:['Evolución del patrimonio','Reconstrucción del valor de tu cartera mes a mes: cada compra (puntual o recurrente) valorada al precio real de cada momento. Incluye tus aportaciones y la revalorización; no resta ventas pasadas.'],
  cashrisk:['Nivel de riesgo','La cuenta remunerada no es una inversión de mercado: tu saldo no fluctúa. El riesgo es bajo — solo que la TAE puede bajar (tipo variable) y el crédito del banco, cubierto por la garantía de depósitos.'],
  tae:['Interés (TAE) — tipo variable','VARIABLE: Trade Republic lo ajusta siguiendo la <b>facilidad de depósito del BCE</b>, así que puede subir o bajar. La <b>TAE</b> es la rentabilidad anual equivalente: como los intereses se pagan y reinvierten <b>MENSUALMENTE</b>, resulta algo mayor que el tipo nominal del BCE (p. ej. un 2% del BCE ≈ 2,02% TAE). Se aplica a tu efectivo sin invertir. Para clientes NUEVOS, Trade Republic suele ofrecer un 3,04% TAE promocional (ver condiciones en su web).'],
  pagoint:['Pago de intereses','Los intereses se calculan a diario y se abonan en tu cuenta una vez al mes; desde ese momento también generan intereses (interés compuesto).'],
  dispo:['Disponibilidad','Tu dinero no está bloqueado: puedes retirarlo o invertirlo cuando quieras, sin penalización ni plazos de permanencia.'],
  deposit:['Garantía de depósitos','Tu efectivo está protegido por el Fondo de Garantía de Depósitos del banco asociado a Trade Republic, hasta 100.000 € por titular.'],
  // --- métricas calculadas de la ficha del activo (a partir del histórico mensual real) ---
  aCagr:['Rentabilidad anualizada (CAGR)','La rentabilidad media anual compuesta durante todo el histórico disponible. No es una previsión.','= (precio final ÷ precio inicial)^(1/años) − 1'],
  aCagr5:['Rentabilidad anualizada 5 años','La rentabilidad media anual compuesta de los últimos 5 años.','= (precio hoy ÷ precio hace 5 años)^(1/5) − 1'],
  aTotalRet:['Rentabilidad total','Cuánto se habría revalorizado en todo el periodo mostrado, sin anualizar.','= (precio final ÷ precio inicial) − 1'],
  aBestYear:['Mejor año','La mayor rentabilidad lograda en un año natural completo del histórico.'],
  aWorstYear:['Peor año','La mayor pérdida sufrida en un año natural completo del histórico.'],
  aRatio:['Ratio rentabilidad / riesgo','Rentabilidad anualizada dividida por la volatilidad: cuánta rentabilidad obtienes por cada unidad de riesgo. Más alto es mejor (similar al ratio de Sharpe sin tasa libre de riesgo).','= CAGR ÷ Volatilidad'],
  aPosMonths:['Meses en positivo','Porcentaje de los meses del histórico que cerraron con ganancia.'],
  aExpense:['Comisión anual (TER)','Coste anual del fondo como porcentaje del capital invertido. Se descuenta cada año y reduce tu rentabilidad.'],
  aSectors:['Distribución por sector','Peso de cada sector económico dentro de la cartera del fondo. Suma aproximadamente el 100%.'],
};
// sectores de ETF de Yahoo (claves snake_case) -> etiqueta en español
const ETF_SECTOR_ES={technology:'Tecnología',financial_services:'Servicios financieros',healthcare:'Salud',consumer_cyclical:'Consumo cíclico',consumer_defensive:'Consumo defensivo',communication_services:'Comunicación',industrials:'Industria',energy:'Energía',basic_materials:'Materiales básicos',utilities:'Servicios públicos',realestate:'Inmobiliario'};
function gloss(key,label){const g=GLOSSARY[key];if(!g)return esc(label);return `<span class="hint">${esc(label)} <span class="qm">${IINFO}</span><span class="tip"><b>${esc(g[0])}</b> ${esc(g[1])}${g[2]?`<span class="f">${esc(g[2])}</span>`:''}</span></span>`;}
function kvH(key,label,value){return `<div class="kv"><span class="k">${gloss(key,label)}</span><span class="v sm">${value}</span></div>`;}
// icono de información ⓘ para cabeceras de sección (tooltip al pasar el ratón; abre hacia abajo)
function infoTip(html){return `<span class="hint down ttip"><span class="qm">${IINFO}</span><span class="tip">${html}</span></span>`;}
// cabecera de sección "Título ⓘ" (el ⓘ abre el tooltip resumido). Úsalo dentro de .card-title.
function h3i(title,tip){return `<div class="h3tip"><h3>${title}</h3>${tip?infoTip(tip):''}</div>`;}
// textos resumidos de cada sección del portfolio (sustituyen a los antiguos .info del pie)
const SECTION_TIPS={
  cmp:'<b>Actual vs. ideal</b>Tu reparto real (por el valor de mercado de tus posiciones) frente a tu cartera ideal, interpolada a partir de la puntuación de tu test de perfil (5 carteras modelo basadas en MiFID/ESMA). La columna «Para equilibrar» indica cuánto comprar o vender de cada clase para cuadrarlo. Educativo, no es asesoramiento.',
  patrimonio:'<b>Evolución del patrimonio</b>El valor de tu cartera mes a mes: cada compra (puntual o recurrente) valorada al precio real de ese momento. Incluye tus aportaciones y la revalorización; no resta el dinero de ventas pasadas.',
  pot:'<b>Cómo se calcula</b>Rentabilidad esperada = retorno de largo plazo asignado a cada clase de activo, ponderado por el peso en tu cartera (no extrapola el pasado). La banda prudente/optimista usa la volatilidad real de tus posiciones. Es una estimación, no una garantía.',
  risk:'<b>Cómo se calcula</b>Con el comportamiento mensual real de tus posiciones (ponderado por su peso): la mayor caída acumulada desde un máximo (drawdown), la volatilidad anualizada y el peor tramo de 12 meses.'
};
function mountSectionTips(){document.querySelectorAll('[data-tip]').forEach(s=>{const k=s.dataset.tip;if(SECTION_TIPS[k])s.innerHTML=infoTip(SECTION_TIPS[k]);});}

// Ficha de la Cuenta remunerada: misma estructura visual que la de cualquier activo (cabecera + precio,
// datos clave en grid, "tu inversión", calculadora y descripción). No usa APIs de mercado.
function renderCash(a){
  const rate=(a.rate*100).toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2})+'%';
  const tin=(CASH_TIN*100).toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2})+'%';
  const asOfTxt=CASH_ASOF?' · act. '+CASH_ASOF:'';
  // cambio del BCE ya aprobado pero aún no en vigor (p. ej. decidido en la reunión, efectivo el 17)
  const nextTxt=CASH_NEXT?`<div class="src" style="color:var(--up);font-weight:600">${CASH_NEXT.tae>a.rate?'Sube':'Baja'} al ${(CASH_NEXT.tae*100).toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2})}% TAE el ${CASH_NEXT.date?dShort(new Date(CASH_NEXT.date).getTime()):'próximamente'}</div>`:'';
  // cabecera idéntica a la ficha estándar: ticon + nombre + chips, y un bloque de "precio" (la TAE) a la derecha
  let h=`<div class="card" style="margin-bottom:16px"><div class="ahead">
    <div class="id">${ticon(a,56)}<div><h2>${esc(a.name)}</h2>
      <div class="meta"><b class="mono" style="color:var(--text)">EUR</b> <span class="chip">${esc(a.type_label)}</span><span class="chip">${esc(a.issuer)}</span><span class="chip">Renta fija</span></div></div></div>
    <div style="text-align:right">
      <div class="price-now"><div class="p" style="color:var(--up)">${rate} TAE</div><div class="c up">tipo variable</div><div class="src">Sigue el BCE${asOfTxt}</div>${nextTxt}</div>
      <div style="margin-top:10px"><button class="btn btn-primary btn-sm" data-add-isin="CASH_TR">Añadir aportación</button>
      <button class="btn btn-tr btn-sm" style="margin-top:8px" onclick="window.open('${TR_URL}','_blank')">Abrir en Trade Republic ↗</button></div>
    </div></div></div>`;
  // "Datos clave" en grid de KPIs (mismo componente .kv que la tarjeta de Cotización del resto de activos)
  h+=`<div class="card" style="margin-bottom:16px"><div class="card-title">${h3i('Datos clave','Condiciones de la cuenta remunerada: interés (TAE), cuándo se pagan los intereses, disponibilidad del dinero, nivel de riesgo, protección de depósitos y comisiones.')}${prov('Trade Republic',null)}</div><div class="grid g3">`+
    `<div class="kv"><span class="k">${gloss('tae','Interés (TAE)')}</span><span class="v sm up">${rate}</span></div>`+
    `<div class="kv"><span class="k">${gloss('pagoint','Pago de intereses')}</span><span class="v sm">Mensual</span></div>`+
    `<div class="kv"><span class="k">${gloss('dispo','Disponibilidad')}</span><span class="v sm">Diaria</span></div>`+
    `<div class="kv"><span class="k">${gloss('cashrisk','Nivel de riesgo')}</span><span class="v sm up">Muy bajo</span></div>`+
    `<div class="kv"><span class="k">${gloss('deposit','Protección de depósitos')}</span><span class="v sm">Hasta 100.000 €</span></div>`+
    `<div class="kv"><span class="k">Comisiones</span><span class="v sm">Sin comisiones</span></div>`+
    `</div></div>`;
  h+=`<div id="rpMine"></div>`; // "Tu cuenta remunerada" (saldo + movimientos), igual que "Tu inversión"
  // calculadora con la misma rejilla (.calc-grid) que "¿Cuánto tendrías hoy?" del resto de activos
  h+=`<div class="card" style="margin-bottom:16px"><div class="card-title">${h3i('¿Cuánto ganarías?','Interés compuesto a la TAE actual ('+rate+'), reinvirtiendo los intereses cada año. El tipo es variable: si Trade Republic lo cambia, cambiarán estas cifras.')}<span class="chip" style="color:var(--up)">Interés compuesto</span></div>
    <div class="calc-grid"><div>
      <label class="lbl">Saldo: <b id="cash-amt-l" style="color:var(--text)"></b></label><input type="range" id="cash-amt" min="0" max="50000" step="500" value="10000">
    </div><div>
      <div class="grid g3"><div class="kv"><span class="k">En 1 año</span><span class="v sm mono up" id="cash-1">—</span></div><div class="kv"><span class="k">En 5 años</span><span class="v sm mono up" id="cash-5">—</span></div><div class="kv"><span class="k">En 10 años</span><span class="v sm mono up" id="cash-10">—</span></div></div>
    </div></div></div>`;
  // descripción, equivalente a "Sobre el activo"
  h+=`<div class="card" style="margin-bottom:16px"><div class="card-title"><h3>Cómo funciona</h3></div><p class="muted" style="font-size:13.5px">${esc(a.description)} El interés se calcula a diario y se abona cada mes; puedes retirar tu dinero cuando quieras. Tu efectivo está cubierto por el sistema de garantía de depósitos del banco asociado, hasta 100.000 € por titular.</p></div>`;
  document.getElementById('reportBody').innerHTML=h;
  document.getElementById('reportCalc').innerHTML='';
  wireCash(a);loadMine(a);
}
function wireCash(a){const i=document.getElementById('cash-amt');if(!i)return;const upd=()=>{const v=+i.value;document.getElementById('cash-amt-l').textContent=fmt(v);[1,5,10].forEach(y=>{const e=document.getElementById('cash-'+y);if(e)e.textContent=fmt(v*Math.pow(1+a.rate,y));});};i.addEventListener('input',upd);upd();}
function renderReport(a){
  if(a&&a.type==='cash'){renderCash(a);return;}
  const cat=splitTags(a.derivative_categories);
  let h=`<div class="card" style="margin-bottom:16px"><div class="ahead">
    <div class="id">${ticon(a,56)}<div><h2>${esc(a.name)}</h2>
      <div class="meta">${a.ticker?`<b class="mono" style="color:var(--accent)" title="Ticker (símbolo de cotización)">${esc(a.ticker)}</b> · `:''}<b class="mono" style="color:var(--text)">${esc(a.isin)}</b> <span class="chip">${esc(a.type_label)}</span>
      ${a.issuer?`<span class="chip">${esc(a.issuer)}</span>`:''}${a.country?`<span class="chip">${esc(a.country)}</span>`:''}</div></div></div>
    <div class="ahead-side">
      <div id="rpPrice" class="price-now"><div class="muted" style="font-size:12.5px">Cargando precio…</div></div>
      <div class="ahead-btns"><button class="btn btn-primary btn-sm" data-add-isin="${esc(a.isin)}">Añadir a mi cartera</button>
      <button class="btn btn-tr btn-sm" onclick="window.open(TR_URL,'_blank')">Comprar en Trade Republic ↗</button></div>
    </div></div></div>`;

  h+=`<div class="card" style="margin-bottom:16px"><div class="card-title">${h3i('Evolución del precio','Precio de cierre histórico del activo (fuente Yahoo Finance). Usa los botones de rango (1 mes – máximo) para ver más o menos historia.')}
    <div id="rpRanges" class="rangebtns">${['1m','6m','1y','5y','max'].map(r=>`<span class="rb${r==='5y'?' on':''}" data-r="${r}">${r}</span>`).join('')}</div></div>
    <div style="height:280px"><canvas id="rpChart"></canvas></div>
    <div id="rpChartMsg" class="muted" style="font-size:12px;margin-top:8px"></div></div>`;

  h+=`<div class="card" id="rpQuote" style="margin-bottom:16px;display:none"></div>`;
  h+=`<div id="rpStats"></div>`;
  h+=`<div id="rpMine"></div>`;
  h+=`<div id="rpFund"></div>`;

  const fields=[['ISIN',a.isin],['Tipo',a.type_label],['Emisor',a.issuer||a.bond_issuer_name],['Sector',a.sector],
    ['Región',a.region],['País',a.country],['Índice',a.index],['Divisa',a.currency],['Índice replicado',a.etf_index_name]];
  const fh=fields.filter(f=>f[1]).map(f=>`<div class="field"><span class="fl">${f[0]}</span><span class="fv">${esc(f[1])}</span></div>`).join('');
  h+=`<div class="card" style="margin-bottom:16px"><div class="card-title">${h3i('Datos del catálogo','Información estática del catálogo de Trade Republic (no de mercado): emisor, sector, región, país, divisa e índice del activo.')}<span class="sub">Trade Republic</span></div>${fh}`;
  if(cat.length)h+=`<div class="field field-chips"><span class="fl">Derivados disponibles</span><span class="fv chips">${cat.map(c=>`<span class="chip">${esc(DERIV_LABEL[c]||c)}</span>`).join('')}</span></div>`;
  h+=`</div>`;
  if(a.description)h+=`<div class="card" style="margin-bottom:16px"><div class="card-title"><h3>Sobre el activo</h3></div><p class="muted" style="font-size:13.5px">${esc(a.description)}</p></div>`;

  document.getElementById('reportBody').innerHTML=h;
  loadMarket(a); wireRanges(a); setupHistory(a); loadStats(a); loadMine(a); loadFund(a);
  document.getElementById('reportCalc').innerHTML=calcHTML('rep');
  mountCalc('rep');
  initCalc('rep',a);
}

function intFmt(v){return v==null?'—':Math.round(v).toLocaleString('es-ES');}
async function loadMarket(a){
  const el=document.getElementById('rpPrice');if(!el)return;
  const d=await jget('/api/market/'+encodeURIComponent(a.isin));
  const m=d&&d.market;
  if(!m){el.innerHTML='<div class="muted" style="font-size:12px">Sin datos de mercado para este activo</div>';return;}
  const up=(m.change||0)>=0;
  el.innerHTML=`<div class="p">${priceFmt(m.price,m.currency)}</div>
    <div class="c ${up?'up':'down'}">${up?'+':''}${m.change!=null?moneyFmt(conv(m.change,m.currency),0,2):''} (${up?'+':''}${m.changePct!=null?pctNum(m.changePct,2):'–'}%)</div>
    <div class="src">${esc(m.source)} · act. ${fmtAsOf(m.asOf)}</div>`;
  // tarjeta de cotización con extras
  const q=document.getElementById('rpQuote');if(!q)return;
  const rows=[];
  if(m.dayLow!=null&&m.dayHigh!=null&&m.dayHigh>0)rows.push([m.dayIntraday===false?'Rango última sesión':'Rango del día',priceFmt(m.dayLow,m.currency)+' – '+priceFmt(m.dayHigh,m.currency)]);
  if(m.w52Low!=null&&m.w52High!=null)rows.push([a.type==='crypto'?'Mín./Máx. histórico':'Mín./Máx. 52 sem.',priceFmt(m.w52Low,m.currency)+' – '+priceFmt(m.w52High,m.currency)]);
  if(m.prevClose!=null)rows.push(['Cierre anterior',priceFmt(m.prevClose,m.currency)]);
  if(m.volume>0)rows.push([a.type==='crypto'?'Volumen 24h':'Volumen',a.type==='crypto'?bigFmt(m.volume,'EUR'):intFmt(m.volume)]);
  if(m.exchange)rows.push(['Bolsa',m.exchange]);
  if(rows.length){q.style.display='';q.innerHTML=`<div class="card-title">${h3i('Cotización','Datos de la última sesión de mercado: rango del día, mínimo/máximo de 52 semanas (o histórico en cripto), cierre anterior, volumen y bolsa.')}${prov(m.source,m.asOf)}</div><div class="grid g3">`+rows.map(r=>`<div class="kv"><span class="k">${r[0]}</span><span class="v sm">${esc(String(r[1]))}</span></div>`).join('')+`</div>`;}
}
// "Rentabilidad y riesgo": métricas calculadas del histórico mensual real (no es previsión). Todas con su ⓘ.
async function loadStats(a){
  const box=document.getElementById('rpStats');if(!box)return;
  const d=await jget('/api/stats/'+encodeURIComponent(a.isin));
  const s=d&&d.stats;if(!s){box.innerHTML='';return;}
  const pf=(v,sign)=>v==null?'—':((sign&&v>=0?'+':'')+(v*100).toLocaleString('es-ES',{minimumFractionDigits:1,maximumFractionDigits:1})+'%');
  const sgn=v=>v==null?'':(v>=0?'up':'down');
  const cell=(key,label,val,cls)=>`<div class="kv"><span class="k">${gloss(key,label)}</span><span class="v sm ${cls||''}">${val}</span></div>`;
  const cells=[];
  cells.push(cell('aCagr','Rentab. anualizada',pf(s.cagr,true),sgn(s.cagr)));
  if(s.cagr5y!=null)cells.push(cell('aCagr5','Anualizada 5 años',pf(s.cagr5y,true),sgn(s.cagr5y)));
  cells.push(cell('volatility','Volatilidad anual',pf(s.vol)));
  cells.push(cell('drawdown','Máxima caída',pf(s.maxDrawdown,true),'down'));
  if(s.bestYear)cells.push(cell('aBestYear','Mejor año',`<b>${s.bestYear.year}</b> · ${pf(s.bestYear.ret,true)}`,'up'));
  if(s.worstYear)cells.push(cell('aWorstYear','Peor año',`<b>${s.worstYear.year}</b> · ${pf(s.worstYear.ret,true)}`,'down'));
  cells.push(cell('aTotalRet',`Rentab. total (${s.years}a)`,pf(s.totalReturn,true),sgn(s.totalReturn)));
  if(s.worst12!=null)cells.push(cell('worst12','Peor 12 meses',pf(s.worst12,true),'down'));
  if(s.ratio!=null)cells.push(cell('aRatio','Ratio rentab./riesgo',s.ratio.toLocaleString('es-ES',{maximumFractionDigits:2})));
  if(s.posMonths!=null)cells.push(cell('aPosMonths','Meses en positivo',(s.posMonths*100).toLocaleString('es-ES',{maximumFractionDigits:0})+'%'));
  box.innerHTML=`<div class="card" style="margin-bottom:16px"><div class="card-title">${h3i('Rentabilidad y riesgo','Métricas calculadas con el histórico mensual real de los últimos años (hasta 10). Reflejan el pasado, no son una previsión. Pasa el ratón por cada dato para ver su definición y fórmula.')}<span class="sub">${s.years} años de histórico</span></div><div class="grid g3">`+cells.join('')+`</div></div>`;
}
async function loadHistory(a,range){
  const msg=document.getElementById('rpChartMsg');
  const d=await jget('/api/history/'+encodeURIComponent(a.isin)+'?range='+range);
  const hh=d&&d.history;destroy('rpc');
  const cv=document.getElementById('rpChart');if(!cv)return;
  if(!hh||!hh.points||!hh.points.length){if(msg)msg.textContent='Sin histórico disponible para este activo.';return;}
  if(msg)msg.innerHTML=`${hh.points.length} puntos · ${hh.currency} · ${esc(hh.source)} · act. ${fmtAsOf(hh.asOf)}`;
  const pts=hh.points,color=TYPE_COLOR[a.type]||COL.accent;
  const shortR=(range==='1m'||range==='6m'||range==='1y');
  const lab=t=>new Date(t).toLocaleDateString('es-ES',shortR?{day:'numeric',month:'short'}:{month:'short',year:'2-digit'});
  const full=t=>new Date(t).toLocaleString('es-ES',range==='1m'?{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}:{day:'numeric',month:'short',year:'numeric'});
  const ctx=cv.getContext('2d');const g=ctx.createLinearGradient(0,0,0,280);g.addColorStop(0,color+'55');g.addColorStop(1,color+'00');
  charts.rpc=new Chart(ctx,{type:'line',data:{labels:pts.map(p=>lab(p.t)),datasets:[{data:pts.map(p=>conv(p.c,hh.currency)),borderColor:color,backgroundColor:g,borderWidth:2,fill:true,pointRadius:0,tension:.2}]},options:{maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{display:false},tooltip:{callbacks:{title:i=>full(pts[i[0].dataIndex].t),label:c=>priceFmt(c.parsed.y,DISP)}}},scales:{x:{grid:{display:false},ticks:{maxTicksLimit:8,maxRotation:0}},y:{grace:'6%',grid:{color:'rgba(241,236,225,.06)'},ticks:{callback:v=>v>=1000?(v/1000)+'k':v}}}}});
}
function wireRanges(a){document.querySelectorAll('#rpRanges .rb').forEach(b=>b.addEventListener('click',()=>{if(b.classList.contains('disabled'))return;document.querySelectorAll('#rpRanges .rb').forEach(x=>x.classList.remove('on'));b.classList.add('on');loadHistory(a,b.dataset.r);}));}
// Rango por defecto = máximo disponible para ESTE activo; los que no tienen datos quedan en gris (no pulsables).
// Normal -> todos activos, defecto 5y. Limitado (solo último mes, p. ej. fondos) -> defecto 1m, resto en gris.
async function setupHistory(a){
  const btns=[...document.querySelectorAll('#rpRanges .rb')];
  const setState=(avail,def)=>btns.forEach(b=>{b.classList.toggle('disabled',!avail.includes(b.dataset.r));b.classList.toggle('on',b.dataset.r===def);});
  const depth=async r=>{const d=await jget('/api/history/'+encodeURIComponent(a.isin)+'?range='+r);return (d&&d.history&&d.history.points)?d.history.points.length:0;};
  if((await depth('max'))>=2){setState(['1m','6m','1y','5y','max'],'5y');loadHistory(a,'5y');return;}
  if((await depth('1m'))>=2){setState(['1m'],'1m');loadHistory(a,'1m');}
  else{setState([],null);const msg=document.getElementById('rpChartMsg');if(msg)msg.textContent='Sin histórico disponible para este activo.';}
}

function monthLbl(k){const y=Math.floor(k/12),mo=k%12;return new Date(Date.UTC(y,mo,1)).toLocaleDateString('es-ES',{month:'short',year:'2-digit'});}
// "Tu inversión": valor vs invertido en el tiempo + tabla editable de tus compras (si la tienes)
async function loadMine(a){
  const box=document.getElementById('rpMine');if(!box)return;
  const p=PF.find(x=>x.isin===a.isin);
  if(!p||!(p.tx&&p.tx.length)){box.innerHTML='';return;}
  const pts=await assetMonthlyCloses(a.isin),cur=_histCur[a.isin]||'EUR',arr=priceArr(pts,cur);
  const txs=p.tx.slice().sort((x,y)=>new Date(x.d)-new Date(y.d));
  const minK=monthKey(new Date(txs[0].d).getTime()),nowK=monthKey(Date.now()),lbls=[],invS=[],valS=[];
  for(let k=minK;k<=nowK;k++){let u=0,cost=0;for(const t of txs){if(monthKey(new Date(t.d).getTime())<=k){u+=t.u;if(t.u>0)cost+=t.u*t.p;}}const pr=priceAt(arr,k)||p.price;lbls.push(monthLbl(k));invS.push(conv(cost,'EUR'));valS.push(conv(a.type==='cash'?cashValueAt(p,Date.UTC(Math.floor(k/12),k%12+1,0)):u*pr,'EUR'));}
  const isCash=a.type==='cash';
  const u=pUnits(p),inv=pInv(p),val=pVal(p),pl=val-inv,plpct=inv?pl/inv*100:0;
  const totalIn=(p.tx||[]).reduce((s,t)=>s+(t.u>0?t.u*t.p:0),0); // suma de aportaciones (cuenta: precio=1)
  const kpis=isCash
    ?`<div class="grid g2" style="margin-bottom:14px"><div class="kv"><span class="k">Total ingresado</span><span class="v sm mono">${mFmt(totalIn)}</span></div><div class="kv"><span class="k">Saldo actual</span><span class="v sm mono">${mFmt(val)}</span></div></div>`
    :`<div class="grid g3" style="margin-bottom:14px"><div class="kv"><span class="k">Invertido</span><span class="v sm mono">${mFmt(inv)}</span></div><div class="kv"><span class="k">Valor actual</span><span class="v sm mono">${mFmt(val)}</span></div><div class="kv"><span class="k">Ganancia / pérdida</span><span class="v sm mono ${pl>=0?'up':'down'}">${(pl>=0?'+':'')+mFmt(pl)} (${(pl>=0?'+':'')+pctNum(plpct,1)}%)</span></div></div>`;
  box.innerHTML=`<div class="card" style="margin-bottom:16px"><div class="card-title">${h3i(isCash?'Tu cuenta remunerada':'Tu inversión',isCash?'Tu saldo y su evolución. La tabla recoge cada aportación (positiva) y cada retirada para financiar compras (negativa); edítalas o añade nuevas y el saldo se recalcula al instante.':'Lo que has puesto en este activo y su valor actual. Edita la fecha o las unidades, elimina o añade compras para corregir tu histórico; tu cartera se recalcula al instante.')}<span class="sub">${isCash?('saldo '+mFmt(val)):(uFmt(u)+' uds')}</span></div>
    ${kpis}
    <div style="height:220px"><canvas id="rpMineChart"></canvas></div>
    <div class="card-title" style="margin-top:18px"><h3 style="font-size:15px">${isCash?'Aportaciones y retiradas':'Tus compras'}</h3><button class="btn btn-ghost btn-sm" id="mineAdd">${isCash?'+ Añadir aportación':'+ Añadir compra'}</button></div>
    <div style="overflow-x:auto"><table><thead><tr><th>Fecha</th><th>${isCash?'Importe (€)':'Unidades'}</th><th>Precio</th><th>Importe</th><th></th></tr></thead><tbody id="mineRows"></tbody></table></div></div>`;
  destroy('rpmine');
  charts.rpmine=new Chart(document.getElementById('rpMineChart').getContext('2d'),{type:'line',data:{labels:lbls,datasets:isCash?[{label:'Saldo',data:valS,borderColor:COL.accent,borderWidth:2.5,pointRadius:0,pointStyle:'line',tension:.2}]:[{label:'Valor de tu inversión',data:valS,borderColor:COL.accent,borderWidth:2.5,pointRadius:0,pointStyle:'line',tension:.2},{label:'Total invertido',data:invS,borderColor:COL.muted,borderWidth:2,borderDash:[5,4],pointRadius:0,pointStyle:'line',tension:.2}]},options:{maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{labels:{usePointStyle:true,pointStyle:'line',boxWidth:30}},tooltip:{callbacks:{label:c=>c.dataset.label+': '+fmt(c.parsed.y)}}},scales:{x:{grid:{display:false},ticks:{maxTicksLimit:8,maxRotation:0}},y:{grid:{color:'rgba(241,236,225,.06)'},ticks:{callback:v=>v>=1000?(v/1000)+'k':v}}}}});
  renderMineRows(p,a);
}
let _mineExp=false;
function renderMineRows(p,a){
  const tb=document.getElementById('mineRows');if(!tb)return;
  const rows=p.tx.map((t,i)=>({t,i})).sort((x,y)=>new Date(y.t.d)-new Date(x.t.d));
  const shown=_mineExp?rows.length:Math.min(6,rows.length);
  tb.innerHTML=rows.slice(0,shown).map(({t,i})=>`<tr><td><input class="inp mini" type="date" value="${esc(t.d)}" data-edit="d" data-i="${i}"></td><td><input class="inp mini" type="number" step="any" value="${t.u}" data-edit="u" data-i="${i}" style="width:96px"></td><td class="muted">${nf2(t.p,'EUR')}</td><td><b>${mFmt(t.u*t.p)}</b><span class="txtag ${t.a?'plan':''}">${t.a?'Plan':'Manual'}</span></td><td><button class="btn btn-ghost tiny" data-del="${i}" title="Eliminar">✕</button></td></tr>`).join('')
    +(rows.length>6?`<tr><td colspan="5" style="text-align:center;padding:12px 0 2px"><button class="btn btn-ghost btn-sm" id="mineToggle">${_mineExp?'Ver menos ▲':('Ver todas ('+rows.length+') ▼')}</button></td></tr>`:'');
  tb.querySelectorAll('input[data-edit]').forEach(inp=>inp.addEventListener('change',()=>{const i=+inp.dataset.i;if(inp.dataset.edit==='d')p.tx[i].d=inp.value;else p.tx[i].u=parseFloat(inp.value)||0;persist();refreshAll();loadMine(a);}));
  tb.querySelectorAll('[data-del]').forEach(b=>b.addEventListener('click',()=>{p.tx.splice(+b.dataset.del,1);persist();refreshAll();loadMine(a);}));
  const tog=document.getElementById('mineToggle');if(tog)tog.onclick=()=>{_mineExp=!_mineExp;renderMineRows(p,a);};
  const add=document.getElementById('mineAdd');if(add)add.onclick=()=>{p.tx.push({d:today(),u:(p.price?100/p.price:1),p:p.price||1});persist();refreshAll();loadMine(a);};
}
async function loadFund(a){
  const box=document.getElementById('rpFund');if(!box)return;
  const d=await jget('/api/fundamentals/'+encodeURIComponent(a.isin));
  const f=d&&d.fundamentals;if(!f){box.innerHTML='';return;}
  let h='';
  const kv=(k,v)=>`<div class="kv"><span class="k">${k}</span><span class="v sm">${v}</span></div>`;
  const row=(k,v)=>v?`<div class="field"><span class="fl">${k}</span><span class="fv">${esc(String(v))}</span></div>`:'';
  const link=(u)=>`<a href="${esc(u)}" target="_blank" rel="noopener" style="color:var(--accent)">${esc(u.replace(/^https?:\/\//,'').replace(/\/$/,''))}</a>`;

  if(f.crypto){
    const c=f.crypto,cm=f.crypto_meta||{},dt=s=>s?new Date(s).toLocaleDateString('es-ES'):'';
    h+=`<div class="card" style="margin-bottom:16px"><div class="card-title">${h3i('Datos de mercado','Datos de mercado de la cripto: capitalización, volumen, suministro, máximos/mínimos históricos y variaciones. Pasa el ratón por cada dato para ver su definición.')}${prov('CoinGecko',f.asOf)}</div><div class="grid g3">`+
      kvH(null,'Ranking',c.rank?('#'+c.rank):'—')+kvH('mcap','Capitalización',bigFmt(c.market_cap,'EUR'))+kvH('fdv','Valoración dil. (FDV)',bigFmt(c.fdv,'EUR'))+
      kvH('vol24','Volumen 24h',bigFmt(c.vol24,'EUR'))+kvH('supply','Suministro',(c.supply?intFmt(c.supply):'—')+(c.max_supply?(' / '+intFmt(c.max_supply)):''))+kvH(null,'Cambio cap. 24h',pctTag(c.mcap_change_24h))+
      kvH('ath','Máx. histórico',bigFmt(c.ath,'EUR')+(c.ath_date?` <span class="muted" style="font-size:10px">(${dt(c.ath_date)})</span>`:''))+
      kvH('atl','Mín. histórico',priceFmt(c.atl,'EUR')+(c.atl_date?` <span class="muted" style="font-size:10px">(${dt(c.atl_date)})</span>`:''))+kvH(null,'Cambio 1 año',pctTag(c.ch1y))+
      kvH(null,'Cambio 24h',pctTag(c.ch24))+kvH(null,'Cambio 7d',pctTag(c.ch7d))+kvH(null,'Cambio 30d',pctTag(c.ch30d))+`</div>`;
    let meta='';
    if(cm.algorithm)meta+=row('Algoritmo',cm.algorithm);
    if(cm.genesis)meta+=row('Génesis',cm.genesis);
    if(cm.sentiment_up!=null)meta+=`<div class="field"><span class="fl">${gloss('sentiment','Sentimiento alcista')}</span><span class="fv">${cm.sentiment_up.toFixed(0)}%</span></div>`;
    if(cm.homepage)meta+=`<div class="field"><span class="fl">Web</span><span class="fv">${link(cm.homepage)}</span></div>`;
    if(cm.categories&&cm.categories.length)meta+=`<div class="field"><span class="fl">Categorías</span><span class="fv">${cm.categories.map(x=>`<span class="chip">${esc(x)}</span>`).join(' ')}</span></div>`;
    h+=meta+`</div>`;
  }
  if(f.profile){
    const p=f.profile;
    h+=`<div class="card" style="margin-bottom:16px"><div class="card-title">${h3i('Datos clave','Datos generales de la empresa: sector, industria, país, capitalización, CEO, empleados, salida a bolsa, bolsa y web.')}${prov('Finnhub · FMP',f.asOf)}</div>`+
      row('Sector',a.sector||trSector(p.sector))+row('Industria',trSector(p.industry))+row('País',a.country||p.country)+
      row('Capitalización',p.market_cap!=null?bigFmt(p.market_cap*1e6,(a.currency||'USD')):'')+
      row('CEO',p.ceo)+row('Empleados',p.employees?intFmt(p.employees):'')+row('Salida a bolsa',p.ipo)+row('Bolsa',p.exchange)+
      (p.website?`<div class="field"><span class="fl">Web</span><span class="fv">${link(p.website)}</span></div>`:'')+`</div>`;
  }
  if(f.metrics){
    const m=f.metrics,xr=v=>v==null?null:v.toLocaleString('es-ES',{maximumFractionDigits:1})+'x',pc=v=>v==null?null:v.toLocaleString('es-ES',{maximumFractionDigits:1})+'%',nu=v=>v==null?null:v.toLocaleString('es-ES',{maximumFractionDigits:2});
    const cells=[['per','PER',xr(m.per)],['pbv','Precio/Valor contable',xr(m.pbv)],['psales','Precio/Ventas',xr(m.psales)],['roe','ROE',pc(m.roe)],['roa','ROA',pc(m.roa)],['grossMargin','Margen bruto',pc(m.grossMargin)],['netMargin','Margen neto',pc(m.netMargin)],['divYield','Rentab. dividendo',pc(m.divYield)],['beta','Beta',nu(m.beta)],['eps','BPA (TTM)',nu(m.eps)],['debtToEquity','Deuda/Patrimonio',nu(m.debtToEquity)],['currentRatio','Ratio corriente',nu(m.currentRatio)],['ret52w','Rentab. 52 sem.',pc(m.ret52w)]].filter(c=>c[2]!=null);
    if(cells.length)h+=`<div class="card" style="margin-bottom:16px"><div class="card-title">${h3i('Valoración y ratios','Ratios fundamentales de la empresa (valoración, rentabilidad, márgenes, deuda). Pasa el ratón por cada uno para ver su definición y fórmula.')}${prov('Finnhub',f.asOf)}</div><div class="grid g3">`+cells.map(c=>kvH(c[0],c[1],c[2])).join('')+`</div></div>`;
  }
  // Dividendos: ETFs de ACUMULACIÓN (Acc) reinvierten -> no se muestran. (Dist)/acciones SÍ. Si es (Dist) pero no
  // tenemos las cifras, una tarjeta delgada lo indica igualmente.
  const _nm=a.name||'',_esFund=a.type==='fund';
  const _esAcc=/\(acc\)|\bacc\b|acumul|capitali/i.test(_nm),_esDist=/\(dist\)|\bdist\b|distribu|\(inc\)|income/i.test(_nm);
  if(f.dividends&&!(_esFund&&_esAcc)){
    const d=f.dividends,dcur=d.currency||a.currency||'USD',pc=v=>v==null?null:(v*100).toLocaleString('es-ES',{maximumFractionDigits:2})+'%';
    const exd=d.exDate?new Date(d.exDate*1000).toLocaleDateString('es-ES'):null;
    const cells=[d.yield!=null?kvH('divYield','Rentab. por dividendo',pc(d.yield)):'',d.rate>0?kvH(null,'Dividendo anual',priceFmt(d.rate,dcur)):'',exd?kvH(null,'Próx. ex-dividendo',exd):'',d.payout!=null?kvH(null,'Payout',pc(d.payout)):''].filter(Boolean);
    if(cells.length)h+=`<div class="card" style="margin-bottom:16px"><div class="card-title">${h3i('Dividendos','Reparto de beneficios a accionistas/partícipes. La rentabilidad por dividendo = dividendo anual ÷ precio actual.')}${prov('Yahoo Finance',f.asOf)}</div><div class="grid g3">`+cells.join('')+`</div><p class="muted" style="font-size:11.5px;margin-top:12px">Los dividendos <b>no</b> se incluyen en la proyección ni en la rentabilidad histórica: el histórico de 10 años que usamos es de <b>precio</b>, no de retorno total (precio + dividendos reinvertidos).</p></div>`;
  } else if(_esFund&&_esDist){
    h+=`<div class="note gold" style="margin-bottom:16px;font-size:13px"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex:0 0 auto"><path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" stroke-linecap="round" stroke-linejoin="round"/></svg><div>Este ETF es de <b>distribución (Dist)</b>: reparte periódicamente los dividendos a sus partícipes (no los reinvierte). No hemos podido obtener la cifra exacta de rentabilidad por dividendo en nuestras fuentes.</div></div>`;
  }
  if(f.recommendation){
    const r=f.recommendation,tot=(r.strongBuy||0)+(r.buy||0)+(r.hold||0)+(r.sell||0)+(r.strongSell||0);
    if(tot>0){
      const seg=(n,col)=>n?`<div style="width:${(n/tot*100).toFixed(1)}%;background:${col}"></div>`:'';
      const buyPct=(r.strongBuy+r.buy)/tot*100,verdict=buyPct>=60?'Compra':(buyPct>=40?'Neutral':'Venta');
      h+=`<div class="card" style="margin-bottom:16px"><div class="card-title">${h3i('Recomendación de analistas','Consenso de los analistas que cubren el valor: cuántos recomiendan comprar, mantener o vender. El veredicto resume la mayoría.')}${prov('Finnhub',f.asOf)}</div>`+
        `<div style="display:flex;height:14px;border-radius:7px;overflow:hidden;margin-bottom:10px">${seg(r.strongBuy,COL.up)}${seg(r.buy,'#9fce86')}${seg(r.hold,COL.accent)}${seg(r.sell,'#e0a07a')}${seg(r.strongSell,COL.down)}</div>`+
        `<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12px" class="muted"><span><b style="color:var(--up)">${r.strongBuy+r.buy}</b> comprar</span><span><b style="color:var(--accent)">${r.hold}</b> mantener</span><span><b style="color:var(--down)">${r.sell+r.strongSell}</b> vender</span><span style="margin-left:auto">${tot} analistas · consenso: <b style="color:var(--text)">${verdict}</b></span></div></div>`;
    }
  }
  if(f.financials){
    const fi=f.financials;
    h+=`<div class="grid g2" style="margin-bottom:16px;align-items:start"><div class="card"><div class="card-title">${h3i('Ingresos, beneficio y caja','Cuentas anuales de la empresa (fuente SEC EDGAR, solo empresas de EE. UU.). Cifras en miles de millones; las barras comparan ingresos, beneficio y caja por año.')}${prov('SEC EDGAR',f.asOf)}</div><div style="height:240px"><canvas id="rpFin"></canvas></div><p class="muted" style="font-size:11px;margin-top:8px">En miles de millones (${curSym2()}) · cuentas anuales.${fi.eps&&fi.eps.at(-1)!=null?(' · BPA último: '+priceFmt(fi.eps.at(-1),'USD')):''}</p></div>`;
    if(f.balance)h+=`<div class="card"><div class="card-title">${h3i('Balance','Principales partidas del balance (activos, pasivos y patrimonio neto). Fuente SEC EDGAR, empresas de EE. UU.')}${prov('SEC EDGAR',f.asOf)}</div>${f.balance.map(b=>`<div class="field"><span class="fl">${esc(b[0])}</span><span class="fv">${bigFmt(b[1],'USD')}</span></div>`).join('')}</div>`;
    h+=`</div>`;
  }
  if(f.peers&&f.peers.length)h+=`<div class="card" style="margin-bottom:16px"><div class="card-title">${h3i('Empresas comparables','Otras empresas del mismo sector, como referencia para comparar.')}${prov('Finnhub',f.asOf)}</div><div style="display:flex;gap:7px;flex-wrap:wrap">${f.peers.map(t=>`<span class="chip">${esc(t)}</span>`).join('')}</div></div>`;
  if(f.sectors&&f.sectors.length){
    const ss=f.sectors.slice().sort((x,y)=>y.pct-x.pct),mx=ss[0].pct||1;
    h+=`<div class="card" style="margin-bottom:16px"><div class="card-title">${h3i('Distribución por sector','Peso de cada sector económico dentro de la cartera del fondo (fuente Yahoo Finance). Suma aproximadamente el 100%.')}${prov('Yahoo Finance',f.asOf)}</div>`+
      ss.map(s=>`<div class="secrow"><span class="secname">${esc(ETF_SECTOR_ES[s.key]||s.key)}</span><span class="secbar"><span class="secfill" style="width:${(s.pct/mx*100).toFixed(1)}%"></span></span><span class="secpct">${(s.pct*100).toLocaleString('es-ES',{maximumFractionDigits:1})}%</span></div>`).join('')+`</div>`;
  }
  if(f.holdings&&f.holdings.length){
    const ter=f.expense!=null?`<span class="sub">${gloss('aExpense','TER')} ${(f.expense*100).toLocaleString('es-ES',{maximumFractionDigits:2})}%</span>`:'';
    h+=`<div class="card" style="margin-bottom:16px"><div class="card-title">${h3i('Principales posiciones','Mayores posiciones que componen este fondo/ETF y su peso aproximado en la cartera.')}${ter}${prov('Yahoo Finance',f.asOf)}</div><table><tbody>`+f.holdings.map(x=>`<tr><td class="tk">${esc(x[0]||'')}</td><td class="muted">${esc(x[1]||'')}</td><td style="text-align:right;font-weight:600">${x[2]!=null?(+x[2]).toLocaleString('es-ES',{maximumFractionDigits:2})+'%':''}</td></tr>`).join('')+`</tbody></table></div>`;
  }
  if(f.description&&!a.description)h+=`<div class="card" style="margin-bottom:16px"><div class="card-title"><h3>Sobre el activo</h3>${prov(f.description_src||'',f.asOf)}</div><p class="muted" style="font-size:13.5px">${esc(f.description)}</p></div>`;
  box.innerHTML=h;
  if(f.financials){
    const fi=f.financials;destroy('rpfin');
    const cv=arr=>arr?arr.map(v=>v==null?null:conv(v,'USD')):arr; // miles de millones USD -> DISP
    const ds=[{label:'Ingresos',data:cv(fi.revenue),backgroundColor:COL.accent+'cc',borderRadius:5}];
    if(fi.grossProfit)ds.push({label:'Margen bruto',data:cv(fi.grossProfit),backgroundColor:'#9fce86cc',borderRadius:5});
    if(fi.operatingIncome)ds.push({label:'B. operativo',data:cv(fi.operatingIncome),backgroundColor:COL.warm+'cc',borderRadius:5});
    ds.push({label:'B. neto',data:cv(fi.net),backgroundColor:COL.info+'cc',borderRadius:5});
    charts.rpfin=new Chart(document.getElementById('rpFin'),{type:'bar',data:{labels:fi.years,datasets:ds},options:{maintainAspectRatio:false,plugins:{legend:{labels:{boxWidth:10,font:{size:10}}}},scales:{x:{grid:{display:false}},y:{grid:{color:'rgba(241,236,225,.06)'}}}}});
  }
}

/* ---------- BACKTEST histórico: "si hubieras empezado hace N años, hoy tendrías…" ---------- */
const RET_DEFAULT=(function(){const r=rng(55),cagr=.08,vol=.045,mMean=Math.pow(1+cagr,1/12)-1,arr=[];for(let m=0;m<372;m++){let g=0;for(let i=0;i<12;i++)g+=r();g-=6;let v=mMean+vol*g;if(v<-.9)v=-.9;arr.push(v);}return arr;})();
const CALC_DATA={};          // p -> {closes:[{t,c}], real, name, cur}
const _histCache={},_histCur={};
function monthKey(t){const d=new Date(t);return d.getUTCFullYear()*12+d.getUTCMonth();}
// precio en el mes k con relleno hacia delante (último precio conocido) para evitar huecos
function priceArr(pts,cur){return pts.map(x=>[monthKey(x.t),toEUR(x.c,cur)]).sort((a,b)=>a[0]-b[0]);}
function priceAt(arr,k){let v=null;for(let i=0;i<arr.length;i++){if(arr[i][0]<=k)v=arr[i][1];else break;}return v;}
function monthTs(off){const d=new Date();return Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+off,1);}
async function assetMonthlyCloses(isin){
  if(isin==='CASH_TR'){const a=[];for(let i=0;i<=120;i++)a.push({t:monthTs(i-120),c:Math.pow(1+CASH_RATE,i/12)});_histCur[isin]='INDEX';return a;} // serie que CRECE al TAE: para el simulador/blend del portfolio (el resto usa cashValueAt). No se cachea -> usa el TAE actual.
  if(_histCache[isin]!==undefined)return _histCache[isin];
  const d=await jget('/api/history/'+encodeURIComponent(isin)+'?range=10y'); // mensual limpio (Yahoo)
  _histCur[isin]=(d&&d.history&&d.history.currency)||'EUR';
  const pts=(d&&d.history&&d.history.points||[]).filter(x=>x.c>0).map(x=>({t:x.t,c:x.c}));
  _histCache[isin]=pts;return pts;
}
function synthCloses(){const n=372,a=[];let c=100;for(let i=0;i<=n;i++){if(i>0)c*=(1+RET_DEFAULT[i-1]);a.push({t:monthTs(i-n),c});}return a;}

function calcHTML(p){
  return `<div class="card"><div class="card-title"><div class="h3tip"><h3>¿Cuánto tendrías hoy?</h3><span class="hint down ttip"><span class="qm">${IINFO}</span><span class="tip" id="${p}-tip"></span></span></div><span class="illus" id="${p}-src">Estimación</span></div>`+
  `<p class="muted" style="font-size:12.5px;margin:-6px 0 14px" id="${p}-intro"></p><div class="calc-grid"><div>`+
  `<label class="lbl">Aportación inicial: <b id="${p}-li" style="color:var(--text)"></b></label><input type="range" id="${p}-init" min="0" max="20000" step="500" value="1000" style="margin-bottom:16px">`+
  `<label class="lbl">Aportación mensual: <b id="${p}-lm" style="color:var(--text)"></b></label><input type="range" id="${p}-monthly" min="0" max="2000" step="50" value="200" style="margin-bottom:16px">`+
  `<label class="lbl">Empezando hace: <b id="${p}-ly" style="color:var(--text)"></b></label><input type="range" id="${p}-years" min="1" max="10" step="1" value="5">`+
  `</div><div><div style="height:280px"><canvas id="${p}-chart"></canvas></div><div class="grid g3" style="margin-top:16px"><div class="kv"><span class="k">Aportado</span><span class="v sm mono" id="${p}-inv">—</span></div><div class="kv"><span class="k">Hoy (mensual)</span><span class="v sm mono up" id="${p}-dca">—</span></div><div class="kv"><span class="k">Hoy (de golpe)</span><span class="v sm mono" id="${p}-lump">—</span></div></div><p class="muted" style="font-size:11.5px;margin-top:12px" id="${p}-note"></p><div class="calc-warn" id="${p}-warn" style="display:none"></div></div></div></div>`;
}
function mountCalc(p){['init','monthly','years'].forEach(s=>document.getElementById(p+'-'+s).addEventListener('input',()=>runCalc(p)));}
function setCalc(p,closes,real,name,cur){
  CALC_DATA[p]={closes,real,name,cur:cur||'INDEX'};
  const src=document.getElementById(p+'-src');
  if(src){ if(real){src.textContent='Histórico real';src.className='chip';src.style.color='var(--up)';} else {src.textContent='Estimación';src.className='illus';src.style.color='';} }
  runCalc(p);
}
async function initCalc(p,a){ setCalc(p,synthCloses(),false,'','INDEX'); const pts=await assetMonthlyCloses(a.isin); if(pts&&pts.length>=6)setCalc(p,pts,true,a.name,_histCur[a.isin]); }
function runCalc(p){
  const init=+document.getElementById(p+'-init').value,monthly=+document.getElementById(p+'-monthly').value,years=+document.getElementById(p+'-years').value;
  document.getElementById(p+'-li').textContent=fmt(init);document.getElementById(p+'-lm').textContent=fmt(monthly);document.getElementById(p+'-ly').textContent=years+' año'+(years>1?'s':'');
  const data=CALC_DATA[p];const note=document.getElementById(p+'-note');
  if(!data||!data.closes||data.closes.length<3){if(note)note.textContent='Sin histórico suficiente para este activo.';return;}
  const closes=data.closes,startIdx=Math.max(0,closes.length-1-years*12),win=closes.slice(startIdx);
  const px=i=>conv(win[i].c,data.cur); // precio del activo en la moneda elegida
  const p0=px(0),nContrib=win.length-1,totalLump=init+monthly*nContrib;
  let shDca=p0>0?init/p0:0;const shLump=p0>0?totalLump/p0:0;
  const dca=[],lump=[],lbls=[];
  for(let i=0;i<win.length;i++){const pi=px(i);if(i>0&&pi>0)shDca+=monthly/pi;dca.push(shDca*pi);lump.push(shLump*pi);lbls.push(shortDate(win[i].t));}
  document.getElementById(p+'-inv').textContent=fmt(totalLump);
  document.getElementById(p+'-dca').textContent=fmt(dca.at(-1));
  document.getElementById(p+'-lump').textContent=fmt(lump.at(-1));
  if(note){const sd=new Date(win[0].t).toLocaleDateString('es-ES',{month:'long',year:'numeric'});note.innerHTML=`Si hubieras empezado en <b>${sd}</b> aportando ${fmt(init)} + ${fmt(monthly)}/mes${data.name?(' en <b>'+esc(data.name)+'</b>'):''}, hoy tendrías <b style="color:var(--up)">${fmt(dca.at(-1))}</b> (aportaste ${fmt(totalLump)}).`;}
  // textos contextuales: la calculadora del portfolio simula TU cartera actual; la de la ficha, un solo activo
  const intro=document.getElementById(p+'-intro'),tip=document.getElementById(p+'-tip');
  if(p==='pf'){
    if(intro)intro.innerHTML='Simula <b>tu cartera actual</b> hacia atrás: si hace los años elegidos hubieras tenido la misma cartera y aportaras cada mes, ¿cuánto tendrías hoy?';
    if(tip)tip.innerHTML='<b>Cómo se calcula</b>Tomamos tu cartera tal y como está hoy —cada activo pesa según su valor de mercado actual— y la recorremos hacia atrás con el precio real mes a mes. La aportación mensual se reparte entre <b style="display:inline;color:inherit">todos</b> tus activos según esos pesos (estén o no marcados como recurrentes); por defecto es el total de tus recurrentes de ahora ('+mFmt(recurringTotal())+'/mes), ajustable. Compara aportar cada mes vs todo de golpe. Histórico, no previsión.';
  }else{
    if(intro)intro.textContent='Si hubieras empezado a invertir hace X años (hasta hoy), con el comportamiento real del activo.';
    if(tip)tip.innerHTML='<b>Cómo se calcula</b>Recorre el precio real mes a mes desde la fecha de inicio hasta hoy, comparando aportar cada mes con invertir todo de golpe al principio. Es un resultado histórico, no una previsión.';
  }
  // aviso sutil cuando faltan datos reales (datos sintéticos o posiciones sin histórico)
  const warn=document.getElementById(p+'-warn');
  if(warn){
    let w='';
    if(p==='pf'&&BLEND_EXCLUDED&&BLEND_EXCLUDED.length)
      w='No tenemos histórico suficiente de <b>'+BLEND_EXCLUDED.map(esc).join('</b>, <b>')+'</b>, así que esa parte de tu cartera no entra en esta simulación y la cifra real podría variar.';
    else if(!data.real)
      w='No hay histórico suficiente de este activo: esta simulación usa una <b>estimación</b>, no su comportamiento real.';
    warn.innerHTML=w?(IINFO+'<span>'+w+'</span>'):'';warn.style.display=w?'':'none';
  }
  destroy(p);const ctx=document.getElementById(p+'-chart').getContext('2d');const g1=ctx.createLinearGradient(0,0,0,280);g1.addColorStop(0,COL.accent+'40');g1.addColorStop(1,COL.accent+'00');
  charts[p]=new Chart(ctx,{type:'line',data:{labels:lbls,datasets:[{label:'Aportación periódica (mensual)',data:dca,borderColor:COL.accent,backgroundColor:g1,borderWidth:2.5,fill:true,pointRadius:0,pointStyle:'line',tension:.15},{label:'Todo de golpe al inicio',data:lump,borderColor:COL.warm,borderWidth:2,borderDash:[6,4],pointRadius:0,pointStyle:'line',tension:.15}]},options:{maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{labels:{usePointStyle:true,pointStyle:'line',boxWidth:30}},tooltip:{callbacks:{label:c=>c.dataset.label+': '+fmt(c.parsed.y)}}},scales:{x:{grid:{display:false},ticks:{maxTicksLimit:10,maxRotation:0}},y:{grid:{color:'rgba(241,236,225,.06)'},ticks:{callback:v=>v>=1000?(v/1000)+'k':v}}}}});
}
// índice mensual ponderado de la cartera (datos reales) -> backtest + proyección
let BLEND_EXCLUDED=[]; // posiciones EN cartera sin histórico suficiente (no entran en el cálculo)
async function buildBlend(){
  const all=await Promise.all(PF.map(async p=>({p,w:Math.max(0,pVal(p)),pts:await assetMonthlyCloses(p.isin)})));
  BLEND_EXCLUDED=all.filter(s=>s.w>0&&!(s.pts&&s.pts.length>=6)).map(s=>s.p.t);
  const series=all.filter(s=>s.pts&&s.pts.length>=6&&s.w>0);
  if(!series.length)return null;
  const keyTs={};for(const s of series){s.m={};for(const x of s.pts){const k=monthKey(x.t);s.m[k]=x.c;if(keyTs[k]==null)keyTs[k]=x.t;}}
  const keys=Object.keys(keyTs).map(Number).sort((a,b)=>a-b);
  const closes=[{t:keyTs[keys[0]],c:100}],rets=[];let idx=100;
  for(let i=1;i<keys.length;i++){let ws=0,rs=0;for(const s of series){const cp=s.m[keys[i-1]],cc=s.m[keys[i]];if(cp>0&&cc>0){ws+=s.w;rs+=s.w*(cc/cp-1);}}const r=ws>0?rs/ws:0;rets.push(r);idx*=(1+r);closes.push({t:keyTs[keys[i]],c:idx});}
  const mean=rets.reduce((a,b)=>a+b,0)/(rets.length||1),variance=rets.reduce((a,b)=>a+(b-mean)**2,0)/(rets.length||1);
  return {closes,mu:Math.pow(1+mean,12)-1,sigma:Math.sqrt(variance)*Math.sqrt(12)};
}
function infoLine(t){return `<div class="info">${IINFO}<span>${t}</span></div>`;}
function riskField(l,v,cls){return `<div class="field"><span class="fl">${l}</span><span class="fv ${cls||''}">${esc(v)}</span></div>`;}
// Potencial retorno a futuro: proyecta valor actual + aportaciones con la rentabilidad ESPERADA
// (supuestos de largo plazo por clase de activo, ponderados por tu cartera), no con el CAGR pasado.
function renderPotential(blend){
  const box=document.getElementById('potBody');if(!box)return;
  if(!blend||!blend.closes||blend.closes.length<13){box.innerHTML='<div class="muted" style="font-size:13px">Necesitamos algo más de histórico para estimar tu retorno potencial.</div>';return;}
  const mu=expectedReturn(); // central: media de los supuestos por clase ponderada por peso
  if(mu==null){box.innerHTML='<div class="muted" style="font-size:13px">Añade posiciones para estimar tu retorno potencial.</div>';return;}
  // banda prudente/optimista según el riesgo (volatilidad) real de tu cartera, acotada a 2–5 pp
  const spread=Math.max(0.02,Math.min(0.05,(blend.sigma||0)*0.35));
  const rPrud=Math.max(0.02,mu-spread),rOpt=mu+spread;
  // CAGR pasado realizado de la cartera, solo como contexto (no es lo esperable a futuro)
  const c=blend.closes,months=c.length-1,past=(c[0].c>0&&months>0)?Math.pow(c.at(-1).c/c[0].c,12/months)-1:null;
  const pf1=v=>(v>=0?'+':'')+(v*100).toLocaleString('es-ES',{minimumFractionDigits:1,maximumFractionDigits:1})+'%';
  const proj=(rate,y)=>{const mr=Math.pow(1+rate,1/12)-1;let b=totalValue();for(let i=0;i<y*12;i++)b=b*(1+mr)+recurringTotal();return b;};
  const v10=proj(mu,10),v20=proj(mu,20),vP=proj(rPrud,20),vO=proj(rOpt,20);
  const ap20=totalValue()+recurringTotal()*240,gain20=v20-ap20;
  const k=(label,v,cls)=>`<div class="kv"><span class="k">${label}</span><span class="v ${cls||''}">${v}</span></div>`;
  box.innerHTML=`<div class="grid g4">`+
    k(gloss('expret','Rentab. esperada anual'),pf1(mu),'up')+
    k('Proyección a 10 años',mFmt(v10))+
    k('Proyección a 20 años',mFmt(v20))+
    k('Ganancia potencial (20a)',(gain20>=0?'+':'')+mFmt(gain20),gain20>=0?'up':'down')+
    `</div>`+
    `<div class="info" style="gap:6px"><span>A 20 años · <b>Prudente</b> (${pf1(rPrud)}): ${mFmt(vP)} · <b>Esperado</b> (${pf1(mu)}): ${mFmt(v20)} · <b>Optimista</b> (${pf1(rOpt)}): ${mFmt(vO)} · aportas ${mFmt(recurringTotal())}/mes${past!=null?' · histórico '+pf1(past)+' (no esperable a futuro)':''}</span></div>`;
}
// Riesgo histórico calculado con el índice mensual real de la cartera (blend).
function renderRisk(blend){
  const box=document.getElementById('riskBody');if(!box)return;
  if(!blend||!blend.closes||blend.closes.length<13){box.innerHTML='<div class="muted" style="font-size:13px">Aún no hay histórico suficiente de tus posiciones para calcular el riesgo.</div>';return;}
  const cl=blend.closes.map(x=>x.c);
  let peak=cl[0],maxdd=0;for(const c of cl){if(c>peak)peak=c;const dd=c/peak-1;if(dd<maxdd)maxdd=dd;}
  let worst12=0;for(let i=12;i<cl.length;i++){const r=cl[i]/cl[i-12]-1;if(r<worst12)worst12=r;}
  const val=totalValue(),pf1=v=>v.toLocaleString('es-ES',{minimumFractionDigits:1,maximumFractionDigits:1})+'%';
  const k=(label,v,cls)=>`<div class="kv"><span class="k">${label}</span><span class="v ${cls||''}">${v}</span></div>`;
  box.innerHTML=`<div class="grid g4">`+
    k(gloss('drawdown','Peor caída registrada'),pf1(maxdd*100),'down')+
    k(gloss('volatility','Volatilidad anual'),pf1(blend.sigma*100))+
    k(gloss('worst12','Peor periodo de 12 meses'),pf1(worst12*100),'down')+
    k('Si cayera como su peor caída',mFmt(val*maxdd),'down')+
    `</div>`;
}
async function updateModels(){
  const blend=await buildBlend();
  if(blend)setCalc('pf',blend.closes,true,'tu cartera','INDEX');
  else if(document.getElementById('pf-warn'))runCalc('pf'); // refresca el aviso aunque no haya blend
  renderPotential(blend);
  renderRisk(blend);
  renderPatrimonio();
}

/* ---------- TEST DE PERFIL (15 preguntas, 4 dimensiones; metodología basada en MiFID/ESMA + Grable-Lytton) ----------
   Formato: [clave, dimensión(cap|tol|know|obj), enunciado, opciones[[label,desc]...], puntuaciones 0–100]. */
const QUESTIONS=[
  ['edad','cap','¿En qué rango de edad estás?',[['18–30','Más margen temporal'],['31–45','En pleno crecimiento'],['46–60','Acercándote a metas'],['+60','Cerca o en la jubilación']],[100,75,45,15]],
  ['horizonte','cap','¿Cuánto tiempo vas a mantener invertido este dinero?',[['< 3 años','Corto plazo'],['3–7 años','Medio plazo'],['7–15 años','Largo plazo'],['+15 años','Muy largo plazo']],[0,40,80,100]],
  ['emergencia','cap','¿Tienes un fondo de emergencia (3–6 meses de gastos) aparte de lo que vas a invertir?',[['No, voy justo','Sin colchón'],['No, pero cubriría un imprevisto','Parcial'],['Sí, ~3 meses','Cubierto'],['Sí, 6+ meses','Bien cubierto']],[0,40,75,100]],
  ['ingresos','cap','¿Cómo de estables y previsibles son tus ingresos?',[['Muy inestables','Irregulares'],['Algo variables','Variables'],['Estables','Previsibles'],['Muy estables y al alza','Sólidos']],[0,40,75,100]],
  ['capital','cap','¿Qué parte de tu patrimonio financiero vas a invertir aquí?',[['Casi todo (>75%)','La mayoría'],['Grande (50–75%)','Una parte importante'],['Moderada (25–50%)','Una parte media'],['Pequeña (<25%)','Una parte pequeña']],[20,45,75,100]],
  ['deudas','cap','¿Tienes deudas o compromisos relevantes (al margen de la hipoteca)?',[['Sí, elevadas','Apalancado'],['Algunas moderadas','Manejables'],['Solo hipoteca asumible','Controladas'],['Ninguna','Sin deudas']],[10,45,75,100]],
  ['reaccion','tol','Tu cartera cae un 20% en pocos meses. ¿Qué haces?',[['Vendo para no perder más','Me agobia'],['Vendo una parte','Reduzco riesgo'],['Aguanto el plan','Mantengo'],['Compro más','Es una oportunidad']],[0,33,75,100]],
  ['rangos','tol','¿Con qué cartera estarías más cómodo en un año (mejor / peor escenario)?',[['+3% / 0%','Sin sustos'],['+8% / −8%','Oscilación leve'],['+15% / −18%','Oscilación media'],['+25% / −30%','Oscilación alta']],[0,40,75,100]],
  ['actitud','tol','¿Cómo te describirían tus allegados ante el dinero y el riesgo?',[['Muy prudente','Conservador'],['Cauto pero abierto','Moderado'],['Arriesgo tras informarme','Decidido'],['Me gusta arriesgar','Audaz']],[0,40,75,100]],
  ['palabra','tol','Cuando piensas en "riesgo" financiero, ¿qué te viene antes a la mente?',[['Pérdida','Peligro'],['Incertidumbre','Duda'],['Oportunidad','Posibilidad'],['Emoción','Reto']],[0,40,80,100]],
  ['emocional','tol','Si tus inversiones cayeran con fuerza, ¿cómo lo vivirías?',[['Me quitaría el sueño','Mucha ansiedad'],['Me preocuparía bastante','Inquietud'],['Con calma','Tranquilo'],['Parte normal del proceso','Indiferente']],[0,35,75,100]],
  ['experiencia','know','¿Qué experiencia tienes invirtiendo?',[['Ninguna','Empiezo ahora'],['Algo (depósitos / algún fondo)','Básica'],['ETFs / acciones hace años','Media'],['Activa, incl. volátiles','Alta']],[0,40,80,100]],
  ['conocimiento','know','¿Con qué productos te sientes familiarizado?',[['Ninguno','—'],['Solo sencillos','Depósitos / fondos'],['ETFs y renta fija','Indexado'],['Todos, incl. cripto y su volatilidad','Avanzado']],[0,35,70,100]],
  ['objetivo','obj','¿Cuál es tu objetivo principal con este dinero?',[['Preservarlo','Que no pierda valor'],['Batir a la inflación','Mantener poder adquisitivo'],['Crecer a largo plazo','Hacerlo crecer'],['Maximizar rentabilidad','Máximo crecimiento']],[0,40,80,100]],
  ['liquidez','obj','¿Es probable que necesites retirar este dinero de forma imprevista?',[['Sí, probable','Lo necesitaré'],['Quizá una parte','Tal vez'],['Poco probable','Casi seguro que no'],['No, intacto','Lo dejo invertido']],[0,40,80,100]],
];
// 5 carteras modelo (anclas en R=10/30/50/70/90). risk 1–5, ret = retorno esperado (CMA ponderada).
// ret = retorno ESPERADO prospectivo (CMA prudente, contexto técnico). hist = rentabilidad HISTÓRICA de
// carteras con reparto similar (acciones/bonos, Vanguard 1926–2024) — es lo que se muestra al usuario, como contexto pasado.
const PROFILES={
  Conservador:{risk:1,ret:'~4,3%',hist:'~6,6%',anchor:10,base:{rvg:13,rvus:7,rf:70,met:10,cri:0}},
  Prudente:{risk:2,ret:'~5,1%',hist:'~7,7%',anchor:30,base:{rvg:26,rvus:14,rf:49,met:9,cri:2}},
  Equilibrado:{risk:3,ret:'~5,8%',hist:'~8,6%',anchor:50,base:{rvg:37,rvus:20,rf:32,met:8,cri:3}},
  'Dinámico':{risk:4,ret:'~6,4%',hist:'~9,3%',anchor:70,base:{rvg:47,rvus:25,rf:15,met:8,cri:5}},
  Agresivo:{risk:5,ret:'~6,8%',hist:'~9,8%',anchor:90,base:{rvg:54,rvus:29,rf:5,met:7,cri:5}},
};
const PROFILE_ORDER=['Conservador','Prudente','Equilibrado','Dinámico','Agresivo'];
let currentProfile='Equilibrado',profileDone=false,profileScore=50,profileGates={};
function profileFromScore(s){return s<=20?'Conservador':s<=40?'Prudente':s<=60?'Equilibrado':s<=80?'Dinámico':'Agresivo';}
function openTest(){renderQuiz();showScreen('s-test');trackPage('/test','Test de perfil');}
function renderQuiz(){
  document.getElementById('quiz').innerHTML=QUESTIONS.map((q,qi)=>'<div class="q"><div class="qhead"><div class="qnum">'+(qi+1)+'</div><h4>'+q[2]+'</h4></div><div class="opts" data-q="'+q[0]+'" data-dim="'+q[1]+'">'+q[3].map((o,oi)=>'<div class="opt" data-v="'+q[4][oi]+'">'+o[0]+'<small>'+o[1]+'</small></div>').join('')+'</div></div>').join('');
  const msg=document.getElementById('quizMsg');if(msg)msg.textContent='';
  // SIN selección por defecto: el usuario marca cada pregunta (así no se salta ninguna)
  document.querySelectorAll('#quiz .opts').forEach(grp=>{grp.addEventListener('click',e=>{const o=e.target.closest('.opt');if(!o)return;grp.querySelectorAll('.opt').forEach(x=>x.classList.remove('sel'));o.classList.add('sel');grp.closest('.q').classList.remove('q-miss');if(msg)msg.textContent='';updateQuizProgress();});});
  updateQuizProgress();
}
function updateQuizProgress(){const grps=document.querySelectorAll('#quiz .opts');if(!grps.length)return;const done=[...grps].filter(g=>g.querySelector('.opt.sel')).length,tot=grps.length;const fill=document.getElementById('quizFill'),cnt=document.getElementById('quizCount');if(fill)fill.style.width=(done/tot*100)+'%';if(cnt)cnt.textContent=done+' / '+tot+' respondidas';}
// Puntuación: media por dimensión → ponderado (45/35/12/8) → techo de idoneidad (núcleo 80/20 al menor) → gates.
function computeProfile(){
  const ans={};document.querySelectorAll('#quiz .opts').forEach(grp=>{const sel=grp.querySelector('.opt.sel');ans[grp.dataset.q]=sel?+sel.dataset.v:0;});
  const dims={cap:[],tol:[],know:[],obj:[]};QUESTIONS.forEach(q=>{if(dims[q[1]])dims[q[1]].push(ans[q[0]]||0);});
  const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
  const Cap=mean(dims.cap),Tol=mean(dims.tol),Know=mean(dims.know),Obj=mean(dims.obj);
  const Ponderado=0.45*Cap+0.35*Tol+0.12*Know+0.08*Obj;
  const Nucleo=0.80*Math.min(Cap,Tol)+0.20*Math.max(Cap,Tol);
  let score=Math.min(Ponderado,Nucleo);
  const hardGate=(ans.horizonte===0)||(ans.emergencia===0); // <3 años o sin colchón → tope Conservador
  if(hardGate)score=Math.min(score,20);
  const cryptoGate=(ans.conocimiento!=null&&ans.conocimiento<=35); // sin familiaridad con cripto → 0% cripto
  return {score:Math.max(0,Math.min(100,score)),hardGate,cryptoGate};
}
// reparto IDEAL interpolado entre las 5 anclas según el score (R); aplica gates y redondea a enteros (suma 100)
function roundTo100(base){
  const keys=CMP.map(c=>c.id);
  const f=keys.map(k=>({k,fl:Math.floor(base[k]||0),rem:(base[k]||0)-Math.floor(base[k]||0)}));
  let rem=100-f.reduce((s,x)=>s+x.fl,0);f.sort((a,b)=>b.rem-a.rem);
  for(let i=0;i<f.length&&rem>0;i++){f[i].fl++;rem--;}
  const o={};f.forEach(x=>o[x.k]=x.fl);return o;
}
function idealAllocation(){
  let base;
  if(profileGates&&profileGates.hardGate){base={...PROFILES.Conservador.base};}
  else{
    const R=profileScore,anc=PROFILE_ORDER.map(n=>({r:PROFILES[n].anchor,b:PROFILES[n].base}));
    if(R<=anc[0].r)base={...anc[0].b};
    else if(R>=anc[anc.length-1].r)base={...anc[anc.length-1].b};
    else{for(let i=0;i<anc.length-1;i++){if(R>=anc[i].r&&R<=anc[i+1].r){const a=anc[i],c=anc[i+1],t=(R-a.r)/(c.r-a.r);base={};CMP.forEach(k=>base[k.id]=a.b[k.id]+(c.b[k.id]-a.b[k.id])*t);break;}}}
  }
  if(profileGates&&profileGates.cryptoGate&&base.cri>0){base.rf=(base.rf||0)+base.cri;base.cri=0;}
  return roundTo100(base);
}
document.getElementById('calcProfile').addEventListener('click',()=>{
  const grps=[...document.querySelectorAll('#quiz .opts')],miss=grps.filter(g=>!g.querySelector('.opt.sel')),msg=document.getElementById('quizMsg');
  grps.forEach(g=>g.closest('.q').classList.remove('q-miss'));
  if(miss.length){miss.forEach(g=>g.closest('.q').classList.add('q-miss'));if(msg){msg.style.color='var(--down)';msg.textContent='Te '+(miss.length===1?'falta 1 pregunta':'faltan '+miss.length+' preguntas')+' por responder';}miss[0].closest('.q').scrollIntoView({block:'center',behavior:'smooth'});return;}
  const r=computeProfile();profileScore=r.score;profileGates={hardGate:r.hardGate,cryptoGate:r.cryptoGate};
  currentProfile=profileFromScore(profileScore);profileDone=true;persist();showDashboard();track('test-completado',{perfil:currentProfile,puntuacion:Math.round(profileScore)});
  setTimeout(()=>{const cb=document.getElementById('cmpBody'),card=cb&&cb.closest('.card');if(card){card.scrollIntoView({behavior:'smooth',block:'start'});card.classList.add('flash');setTimeout(()=>card.classList.remove('flash'),1700);}},350);
});
document.getElementById('redoTest').addEventListener('click',openTest);
// ---- Metodología detallada (cómo se calcula la cartera ideal) ----
function methodHTML(){
  const done=profileDone,ideal=done?idealAllocation():null,sc=Math.round(profileScore);
  const cls={rvg:'RV global',rvus:'RV EE. UU.',rf:'Renta fija',met:'Oro',cri:'Cripto'};
  const yourBlock=done
    ?'<div class="fbox">Tu puntuación: <b>'+sc+'/100</b> → perfil <b>'+esc(currentProfile)+'</b>'+(profileGates&&profileGates.hardGate?' · <b>tope Conservador</b> (horizonte corto o sin fondo de emergencia)':'')+(profileGates&&profileGates.cryptoGate?' · <b>0% cripto</b> (sin familiaridad declarada)':'')+'<br>Tu cartera ideal: '+CMP.map(c=>cls[c.id]+' '+ideal[c.id]+'%').join(' · ')+'</div>'
    :'<p>Aún no has hecho el test. Abajo tienes la metodología completa; haz el test para ver tu resultado personalizado.</p>';
  return '<div class="method">'+yourBlock+
    '<h4>1. Qué medimos — 4 dimensiones (MiFID II / ESMA + Grable-Lytton)</h4>'+
    '<p>El test separa lo que la regulación de idoneidad exige: la <b>capacidad</b> objetiva de asumir pérdidas, la <b>tolerancia</b> psicológica, el <b>conocimiento</b> y el <b>objetivo</b>. Cada dimensión pesa distinto:</p>'+
    '<table><thead><tr><th>Dimensión</th><th>Peso</th><th>Preguntas</th></tr></thead><tbody>'+
    '<tr><td>Capacidad (horizonte, edad, fondo de emergencia, estabilidad de ingresos, % del patrimonio, deudas)</td><td>45%</td><td>6</td></tr>'+
    '<tr><td>Tolerancia psicológica (reacción a caídas, rangos cómodos, actitud, comodidad emocional)</td><td>35%</td><td>5</td></tr>'+
    '<tr><td>Conocimiento / experiencia</td><td>12%</td><td>2</td></tr>'+
    '<tr><td>Objetivo y liquidez</td><td>8%</td><td>2</td></tr></tbody></table>'+
    '<h4>2. Cómo se calcula la puntuación</h4>'+
    '<p>Cada respuesta puntúa de 0 a 100 dentro de su dimensión; se promedia cada dimensión y se combina:</p>'+
    '<div class="fbox">Ponderado = 0,45·Capacidad + 0,35·Tolerancia + 0,12·Conocimiento + 0,08·Objetivo<br>Núcleo = 0,80·mín(Capacidad,Tolerancia) + 0,20·máx(Capacidad,Tolerancia)<br><b>Puntuación = mín(Ponderado, Núcleo)</b></div>'+
    '<p>El <b>núcleo</b> aplica la regla del "menor de los dos" (como Indexa Capital): el perfil no puede superar lo que permite el eslabón más débil entre capacidad y tolerancia. Querer arriesgar no basta si la situación no lo permite, ni al revés. Conocimiento y objetivo solo pueden <b>moderar a la baja</b>.</p>'+
    '<p><b>Puertas de seguridad:</b> horizonte &lt;3 años o sin fondo de emergencia ⇒ perfil tope <b>Conservador</b>. Sin familiaridad con la cripto ⇒ la cartera lleva <b>0% cripto</b> (se reasigna a renta fija), por la idoneidad MiFID para productos complejos.</p>'+
    '<p><b>Bandas:</b> 0-20 Conservador · 21-40 Prudente · 41-60 Equilibrado · 61-80 Dinámico · 81-100 Agresivo.</p>'+
    '<h4>3. Las 5 carteras modelo (% por clase)</h4>'+
    '<table><thead><tr><th>Perfil</th><th>RV global</th><th>RV EE.UU.</th><th>Renta fija</th><th>Oro</th><th>Cripto</th></tr></thead><tbody>'+
    PROFILE_ORDER.map(n=>{const b=PROFILES[n].base;return '<tr><td>'+n+'</td><td>'+b.rvg+'</td><td>'+b.rvus+'</td><td>'+b.rf+'</td><td>'+b.met+'</td><td>'+b.cri+'</td></tr>';}).join('')+'</tbody></table>'+
    '<p>Tu cartera <b>no es "una de cinco"</b>: se <b>interpola linealmente</b> entre estas cinco anclas según tu puntuación exacta (anclas en 10/30/50/70/90), de forma que cada respuesta afina la composición. El resultado siempre suma 100%.</p>'+
    '<h4>4. Por qué esas proporciones (con fuentes)</h4>'+
    '<ul>'+
    '<li><b>Renta variable, ~65% global / 35% EE.UU.</b> Núcleo en un índice global (MSCI ACWI / FTSE All-World, que ya pesa EE.UU. al ~60-70%); EE.UU. solo como sobrepeso moderado, porque las CMAs 2026 esperan <b>menos</b> retorno en EE.UU. que ex-US por valoración (J.P. Morgan; Vanguard). Diversificación global estilo Bogleheads.</li>'+
    '<li><b>Renta fija (70%→5%).</b> Principal estabilizador y motor del descenso de riesgo entre perfiles, como en los glidepaths de Vanguard y BlackRock LifePath. Con los tipos actuales vuelve a ofrecer ~4-5% esperado.</li>'+
    '<li><b>Oro 5-10%.</b> World Gold Council y State Street sitúan la banda óptima en 2-10%: mejora el retorno ajustado al riesgo y reduce la peor caída. Más alto (10%) en conservador (lastre/seguro), 7% en agresivo. Es cobertura, no motor de rentabilidad.</li>'+
    '<li><b>Cripto 0-5% (tope 5%).</b> Satélite. BlackRock recomienda 1-2% ("por encima del 2% el riesgo crece desproporcionadamente"); Bitwise, ≤5% ("el Sharpe deja de mejorar hacia el 5%"); ESMA/CNMV advierten de <b>pérdida total</b>. Por eso 0% en conservador y para quien no la conoce.</li>'+
    '</ul>'+
    '<h4>5. Rentabilidad, volatilidad y peor caída</h4>'+
    '<p>Rentabilidad <b>histórica</b> de carteras con un reparto similar (acciones/bonos, datos de Vanguard <b>1926–2024</b>). A muy largo plazo la renta variable de EE. UU. ha promediado <b>~10% anual</b>. Son rentabilidades <b>pasadas</b>: no garantizan el futuro.</p>'+
    '<table><thead><tr><th>Perfil</th><th>Histórico (1926–2024)</th><th>Volatilidad</th><th>Peor caída aprox.</th></tr></thead><tbody>'+
    '<tr><td>Conservador</td><td>~6,6%</td><td>~6%</td><td>−8% a −13%</td></tr><tr><td>Prudente</td><td>~7,7%</td><td>~8%</td><td>−13% a −20%</td></tr><tr><td>Equilibrado</td><td>~8,6%</td><td>~10%</td><td>−22% a −30%</td></tr><tr><td>Dinámico</td><td>~9,3%</td><td>~13%</td><td>−30% a −40%</td></tr><tr><td>Agresivo</td><td>~9,8%</td><td>~14%</td><td>−38% a −48%</td></tr></tbody></table>'+
    '<p><b>De cara al futuro, sé prudente.</b> Las estimaciones prospectivas (capital market assumptions) son bastante más bajas que ese histórico por las altas valoraciones actuales: J.P. Morgan 2026 proyecta solo <b>~6-7%</b> para la renta variable a 10-15 años (global 7,0%, EE. UU. 6,7%) — un retorno <b>esperado</b>, no histórico. Mostramos el histórico solo como contexto, igual que el resto de la app; no es una promesa.</p>'+
    '<h4>Fuentes</h4>'+
    '<div class="src">Idoneidad/perfil: ESMA — Directrices MiFID II (ESMA35-43-3172); CNMV — test de idoneidad; Grable &amp; Lytton (1999), <i>Financial Services Review</i> 8(3):163-181; FinaMetrica/Morningstar; Indexa Capital (regla 80/20); Schwab, Betterment, Wealthfront, Vanguard, Fidelity Go, MyInvestor, Finizens.<br>Carteras/glidepaths: Bogleheads (three-fund, oro, bitcoin); Vanguard target-date; BlackRock LifePath.<br>Oro: World Gold Council y State Street (2-10%); Baur &amp; Lucey (2010), DOI 10.1111/j.1540-6288.2010.00244.x.<br>Cripto: BlackRock <i>Sizing bitcoin in portfolios</i> (2024); Bitwise (2025); VanEck; Bakry et al. (2021), DOI 10.3390/jrfm14070282; ESMA <i>Warning on crypto-assets</i> (2024); CNMV Circular 1/2022.<br>CMAs 2026: J.P. Morgan, Vanguard (VCMM), BlackRock.</div>'+
    '<p class="muted" style="font-size:11px;margin-top:14px">Herramienta educativa; no es asesoramiento financiero, fiscal ni de inversión. Las cifras de retorno, volatilidad y caída son estimaciones, no garantías.</p>'+
    '</div>';
}
function openMethod(){document.getElementById('methodBody').innerHTML=methodHTML();document.getElementById('methodModal').classList.add('show');document.querySelector('#methodModal .modal').scrollTop=0;track('ver-metodologia');}
function closeMethod(){document.getElementById('methodModal').classList.remove('show');}
document.addEventListener('click',e=>{if(e.target.closest('[data-method]'))openMethod();else if(e.target.closest('[data-test]'))openTest();});
document.getElementById('closeMethod').addEventListener('click',closeMethod);
document.getElementById('methodModal').addEventListener('click',e=>{if(e.target.id==='methodModal')closeMethod();});

/* ---------- PORTFOLIO (transacciones reales; importes en EUR) ---------- */
// cada posición tiene tx:[{d:'YYYY-MM-DD', u:unidades, p:precioEUR}]; unidades/medio se derivan.
// p.price = precio actual de mercado (EUR, refrescado). seed = plan para generar el histórico demo.
let PF=[]; // cartera VACÍA en el primer arranque (sin datos demo). El usuario nuevo va directo al test de perfil;
          // los datos solo aparecen si importa una cartera o añade activos. (Antes había 4 posiciones demo con `seed`.)
// name = clave interna (coincide con p.cat y con CMA); label = texto completo para la UI
const CMP=[{id:'rvg',name:'RV Global',label:'Renta variable global',color:COL.info},{id:'rvus',name:'RV EE. UU.',label:'Renta variable EE. UU.',color:COL.accent},{id:'rf',name:'Renta fija',label:'Renta fija',color:COL.green},{id:'met',name:'Metales',label:'Metales',color:COL.warm},{id:'cri',name:'Cripto',label:'Cripto',color:COL.claude}];
function itemFromPF(p){if(p.isin==='CASH_TR')return {isin:p.isin,name:p.n,type:'cash',type_label:'',has_logo:1,logo:CASH.logo};return {isin:p.isin,name:p.n,type:p.type,type_label:'',has_logo:1,logo:`https://assets.traderepublic.com/img/logos/${p.isin}/v2/dark.svg`};}
// clase de cartera -> filtro+búsqueda del explorador (deep-link desde la comparativa)
// facets: overrides concretos (el resto de grupos queda en "todos"). RV global/US = solo RV + esa región; RF = solo bonos.
const CLASS2EXPLORE={rvg:{f:'ETFs',facets:{cls:'RV',sub:'Global'}},rvus:{f:'ETFs',facets:{cls:'RV',sub:'América del Norte'}},rf:{f:'ETFs',facets:{cls:'RF'}},met:{f:'Derivados',facets:{sub:'Materias primas'}},cri:{f:'Cripto'}};
function goExploreClass(id){const m=CLASS2EXPLORE[id];if(!m)return;CAT.q=m.q||'';CAT.filter=m.f||'all';resetFacets(CAT.filter);if(m.facets)for(const k in m.facets)CAT.facets[k]=[m.facets[k]];const inp=document.getElementById('searchInp');if(inp)inp.value=CAT.q;document.querySelectorAll('#exFilters .apill').forEach(x=>x.classList.toggle('active',x.dataset.f===CAT.filter));renderSubfilters();showScreen('s-explorar');document.getElementById('exploreList').style.display='';document.getElementById('exploreDetail').style.display='none';resetCatalog();}
// clic en "Para equilibrar": abre compra/venta de la posición principal de esa clase (o el explorador si no tienes nada)
function rebalanceClick(id,act){const cls=CMP.find(c=>c.id===id);if(!cls)return;const inCls=PF.map((p,idx)=>({p,idx})).filter(x=>x.p.cat===cls.name).sort((a,b)=>pVal(b.p)-pVal(a.p));if(act==='sell'){if(inCls.length)openSell(inCls[0].idx);}else{if(inCls.length)openBuy(inCls[0].idx);else goExploreClass(id);}}
document.addEventListener('click',e=>{const t=e.target.closest('[data-cls]');if(t){goExploreClass(t.dataset.cls);return;}const rb=e.target.closest('[data-reb]');if(rb)rebalanceClick(rb.dataset.reb,rb.dataset.act);});
function mFmt(v){return moneyFmt(conv(v,'EUR'),0,0);}
function nf2(v,cur){const x=conv(v,cur);if(x==null)return '—';var d=Math.abs(x)>=1000?0:(Math.abs(x)>=1?2:4);return moneyFmt(x,d,d);}
function uFmt(u){var d=u>=100?0:(u>=1?2:4);return u.toLocaleString('es-ES',{maximumFractionDigits:d});}
function today(){return new Date().toISOString().slice(0,10);}
function dstr(t){return new Date(t).toISOString().slice(0,10);}
// derivados de las transacciones
function pUnits(p){return (p.tx||[]).reduce((s,t)=>s+t.u,0);}
function pAvg(p){let u=0,c=0;for(const t of (p.tx||[]))if(t.u>0){u+=t.u;c+=t.u*t.p;}return u?c/u:0;}
function pInv(p){return pUnits(p)*pAvg(p);}
// Valor de la cuenta remunerada a fecha t: cada aportación/retirada capitaliza al TAE (interés compuesto) desde su
// fecha. Así la cuenta RENTA (sube) en el valor, en el patrimonio y en su gráfico, SIN tocar el registro de
// movimientos (las tx siguen con precio=1 = importe). Usa el TAE actual (CASH_RATE, ligado al BCE).
function cashValueAt(p,t){let v=0;for(const tx of (p.tx||[])){const td=new Date(tx.d).getTime();if(td>t)continue;const yrs=Math.max(0,(t-td)/(365.25*86400000));v+=tx.u*Math.pow(1+CASH_RATE,yrs);}return Math.max(0,v);}
function pVal(p){return p.isin==='CASH_TR'?cashValueAt(p,Date.now()):pUnits(p)*(p.price||0);}
function totalValue(){return PF.reduce((s,p)=>s+pVal(p),0);}
function totalInvested(){return PF.reduce((s,p)=>s+pInv(p),0);}
// total APORTADO al mes (equivalente mensual): importe por compra × compras/mes de su frecuencia
function recurringTotal(){return PF.reduce((s,p)=>s+((p.rec&&p.monthly>0)?p.monthly*freqOf(p).perMonth:0),0);}
function lastTxTime(p){let m=0;for(const t of(p.tx||[])){const x=new Date(t.d).getTime();if(x>m)m=x;}return m;}
// Rentabilidad esperada de la cartera: media de los supuestos CMA por clase ponderada por el peso real
// de cada posición. La cuenta remunerada usa su TAE real. Devuelve null si la cartera no tiene valor.
function expectedReturn(){
  const tot=totalValue();if(tot<=0)return null;
  let er=0;for(const p of PF){const w=Math.max(0,pVal(p))/tot;if(w<=0)continue;
    const r=(p.type==='cash')?CASH_RATE:(CMA[p.cat]!=null?CMA[p.cat]:CMA_DEFAULT);er+=w*r;}
  return er;
}
function recurringCount(){return PF.filter(p=>p.rec&&p.monthly>0).length;}
function actualPct(){const tot=totalValue()||1;return CMP.map(c=>{const v=PF.filter(p=>p.cat===c.name).reduce((s,p)=>s+pVal(p),0);return Math.round(v/tot*1000)/10;});}
// genera el histórico de compras demo con precios reales (solo si la posición no tiene tx)
async function ensureDemoTx(){
  for(const p of PF){
    if(p.tx&&p.tx.length)continue;
    const pts=await assetMonthlyCloses(p.isin),cur=_histCur[p.isin]||'EUR';
    if(!pts.length){p.tx=[{d:today(),u:0,p:p.price||1}];continue;}
    const px=x=>toEUR(x.c,cur),since=(p.seed&&p.seed.since)||3,win=pts.slice(Math.max(0,pts.length-1-since*12)),tx=[];
    const lump=(p.seed&&p.seed.lump)||0;
    if(lump>0){const pr=px(win[0]);if(pr>0)tx.push({d:dstr(win[0].t),u:lump/pr,p:pr});} // aporte inicial = manual
    if(p.rec&&p.monthly>0){for(let i=1;i<win.length;i++){const pr=px(win[i]);if(pr>0)tx.push({d:dstr(win[i].t),u:p.monthly/pr,p:pr,a:1});}p.lastAuto=dstr(win.at(-1).t);} // plan: a:1
    p.tx=tx.length?tx:[{d:today(),u:0,p:px(win.at(-1))||1}];
  }
}
// Ejecuta automáticamente las compras del plan pendientes hasta hoy, AL PRECIO de la fecha en que tocaban
// (no al precio actual). Las fechas las marca planDates() (día programado early/mid para mensual/trimestral,
// paso fijo para semanal/quincenal); lastAuto = última ejecutada, que hace de suelo para ser idempotente.
// Cada compra se etiqueta a:1 (plan) para distinguirla de las manuales.
async function syncPlans(){
  const now=Date.now();let any=false;const c=cashPos();
  for(const p of PF){
    if(!p.rec||!(p.monthly>0))continue;
    const isCash=p.isin==='CASH_TR';
    // migración de planes antiguos (sin start/sched): arrancan donde se quedaron
    if(!p.start)p.start=p.lastAuto||dstr(lastTxTime(p)||now);
    if(!p.sched)p.sched='early';
    let arr=null;
    if(!isCash){const pts=await assetMonthlyCloses(p.isin);if(pts&&pts.length)arr=priceArr(pts,_histCur[p.isin]||'EUR');}
    const floor=p.lastAuto?new Date(p.lastAuto).getTime():0;
    for(const t of planDates(p,now).filter(x=>x>floor).slice(0,800)){
      const pr=isCash?1:((arr&&priceAt(arr,monthKey(t)))||p.price||0); // precio histórico de esa fecha
      if(pr>0){(p.tx=p.tx||[]).push({d:dstr(t),u:p.monthly/pr,p:pr,a:1});
        if(!isCash&&p.fund==='cash'&&c)c.tx.push({d:dstr(t),u:-p.monthly,p:1,a:1});
        any=true;}
      p.lastAuto=dstr(t);
    }
  }
  if(any)persist();
}
function firstTxTime(){let m=Infinity;for(const p of PF)for(const t of(p.tx||[]))m=Math.min(m,new Date(t.d).getTime());return isFinite(m)?m:Date.now();}
function renderTotals(){
  const v=totalValue(),inv=totalInvested(),pl=v-inv,pct=inv?pl/inv*100:0;
  const L=(id,k,t)=>{const e=document.getElementById(id);if(e)e.innerHTML=gloss(k,t);};
  L('klblVal','valorTotal','Valor total');L('klblInv','invertido','Invertido');L('klblPL','gananciaPL','Ganancia / pérdida');L('klblAnn','anualizada','Rentab. anualizada');
  document.getElementById('kpiValue').textContent=mFmt(v);document.getElementById('kpiInvested').textContent=mFmt(inv);
  const e=document.getElementById('kpiPL');e.textContent=(pl>=0?'+':'')+mFmt(pl)+' ('+(pl>=0?'+':'')+pctNum(pct,1)+'%)';e.className='v mono '+(pl>=0?'up':'down');
  const yrs=Math.max(0.5,(Date.now()-firstTxTime())/(365.25*864e5)),ann=(inv>0&&v>0)?Math.pow(v/inv,1/yrs)-1:0;
  const ae=document.getElementById('kpiAnn');if(ae){ae.textContent=(ann>=0?'+':'')+pctNum(ann*100,1)+'%';ae.className='v mono '+(ann>=0?'up':'down');}
}
function renderPositions(){
  if(!PF.length){document.getElementById('pfRows').innerHTML='<tr><td colspan="8" style="text-align:center;padding:30px 8px"><div style="font-size:14px;color:var(--text);margin-bottom:4px">Aún no tienes posiciones</div><div class="muted" style="font-size:12.5px;margin-bottom:14px">Explora el catálogo de Trade Republic y añade tu primera inversión.</div><button class="btn btn-primary btn-sm" data-screen="s-explorar">Explorar activos →</button></td></tr>';const ri=document.getElementById('recInfo');if(ri)ri.textContent='';return;}
  document.getElementById('pfRows').innerHTML=PF.map((p,idx)=>{
    const u=pUnits(p),avg=pAvg(p),val=pVal(p),inv=pInv(p),pl=val-inv,plpct=inv?pl/inv*100:0;
    const rec=(p.rec&&p.monthly>0)?'<span class="recchip on" data-rec="'+idx+'">'+IREC+' '+mFmt(p.monthly)+freqOf(p).suf+'</span>':'<span class="recchip" data-rec="'+idx+'">+ plan</span>';
    return '<tr><td><div style="display:flex;gap:9px;align-items:center;cursor:pointer" data-open="'+esc(p.isin)+'">'+ticon(itemFromPF(p),30)+'<div><div class="tk">'+esc(p.t)+'</div><div class="muted" style="font-size:11px">'+esc(p.cat)+'</div></div></div></td><td>'+uFmt(u)+'</td><td class="muted">'+nf2(avg,'EUR')+'</td><td>'+nf2(p.price,'EUR')+'</td><td><b>'+mFmt(val)+'</b></td><td class="'+(pl>=0?'up':'down')+'"><b>'+(pl>=0?'+':'')+pctNum(plpct,1)+'%</b></td><td>'+rec+'</td><td style="white-space:nowrap"><button class="btn btn-ghost tiny" data-buy="'+idx+'">Comprar</button> <button class="btn btn-ghost tiny" data-sell="'+idx+'">Vender</button></td></tr>';
  }).join('');
  document.querySelectorAll('#pfRows [data-open]').forEach(el=>el.addEventListener('click',()=>openAsset(el.dataset.open,'dash')));
  document.querySelectorAll('#pfRows [data-buy]').forEach(el=>el.addEventListener('click',()=>openBuy(+el.dataset.buy)));
  document.querySelectorAll('#pfRows [data-sell]').forEach(el=>el.addEventListener('click',()=>openSell(+el.dataset.sell)));
  document.querySelectorAll('#pfRows [data-rec]').forEach(el=>el.addEventListener('click',()=>openRec(+el.dataset.rec)));
  const rc=recurringCount(),rt=recurringTotal();
  document.getElementById('recInfo').innerHTML=rc?('Aportas <b style="color:var(--accent)">'+mFmt(rt)+'/mes</b> · '+rc+' '+(rc===1?'plan automático':'planes automáticos')+' · se ejecutan solos al abrir tu portfolio'):'Aún no tienes planes de compra automática. Crea uno desde "+ plan" en cualquier posición.';
}
// leyenda en una sola fila arriba
function cmpLegendRow(){return '<div class="cmp-legend cmp-row">'+CMP.map(c=>'<div class="li" data-cls="'+c.id+'" title="Ver en el explorador"><span class="dot" style="background:'+c.color+'"></span><span class="lf">'+c.label+'</span><span class="ls">'+c.name+'</span></div>').join('')+'</div>';}
// barra horizontal apilada: cada segmento = una clase, ancho = su %
function cmpBar(label,vals){
  const segs=CMP.map((c,ix)=>{const pct=vals[ix];if(pct<=0)return '';return '<div class="seg" style="width:'+pct+'%;background:'+c.color+'" title="'+esc(c.label)+': '+pct+'%">'+(pct>=2?'<span>'+Math.round(pct)+'%</span>':'')+'</div>';}).join('');
  return '<div class="cmpbar"><span class="cmpbar-lab">'+label+'</span><div class="bar">'+segs+'</div></div>';
}
// Ajusta el % de cada segmento a su ancho real: encoge la fuente hasta que quepa (móvil / segmentos pequeños);
// si ni al mínimo cabe, oculta el número (sigue en el tooltip del segmento y en la tabla de abajo).
function fitBarLabels(scope){
  (scope||document).querySelectorAll('.cmpbar .bar .seg').forEach(seg=>{
    const sp=seg.querySelector('span');if(!sp)return;
    sp.style.fontSize='';sp.style.visibility='';
    const segW=seg.clientWidth;if(!segW)return; // barra aún no visible -> no tocar
    let fs=10;const min=6;sp.style.fontSize=fs+'px';
    for(let g=0;g<10&&sp.scrollWidth>segW-1&&fs>min;g++){fs-=0.5;sp.style.fontSize=fs+'px';}
    if(sp.scrollWidth>segW-1)sp.style.visibility='hidden';
  });
}
let _fitT;window.addEventListener('resize',()=>{clearTimeout(_fitT);_fitT=setTimeout(()=>fitBarLabels(document),120);});
function renderComparison(){
  const actual=actualPct(),body=document.getElementById('cmpBody'),tot=totalValue();
  if(profileDone){
    const ideal=idealAllocation(),idealArr=CMP.map(c=>ideal[c.id]); // reparto interpolado según el score del test
    const rows=CMP.map((c,ix)=>{
      const a=actual[ix],i=ideal[c.id],d=Math.round((a-i)*10)/10;
      const rel=i>0?Math.abs(a-i)/i:(a>0?1:0); // desviación RELATIVA respecto al ideal
      const balanced=rel<=0.10; // tolerancia: 10% relativo (no absoluto)
      const cls=balanced?'muted':(d>0?'down':'up'),lab=balanced?'equilibrado':(d>0?'te sobra':'te falta');
      const deltaEur=tot*(i-a)/100; // >0 = comprar para llegar al ideal; <0 = vender
      let act='<span class="cmp-act ok">✓ Equilibrado</span>';
      if(!balanced&&Math.abs(deltaEur)>=1)act=deltaEur>0?'<span class="cmp-act buy" data-reb="'+c.id+'" data-act="buy">Comprar '+mFmt(deltaEur)+'</span>':'<span class="cmp-act sell" data-reb="'+c.id+'" data-act="sell">Vender '+mFmt(-deltaEur)+'</span>';
      return '<tr><td data-cls="'+c.id+'" class="cmp-catcell"><span class="dot" style="background:'+c.color+'"></span><span class="lf">'+c.label+'</span><span class="ls">'+c.name+'</span></td><td>'+a+'%</td><td>'+i+'%</td><td class="'+cls+'">'+(d>0?'+':'')+d+'% <span style="font-size:11px;opacity:.75">'+lab+'</span></td><td>'+act+'</td></tr>';
    }).join('');
    body.innerHTML=cmpLegendRow()+
      '<div class="cmp-bars">'+cmpBar('Actual',actual)+cmpBar('Ideal',idealArr)+'</div>'+
      '<div style="overflow-x:auto;margin-top:18px"><table class="cmp-tbl"><thead><tr><th>Categoría</th><th>Actual</th><th>Ideal</th><th>Diferencia</th><th>Para equilibrar</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
  }else{
    body.innerHTML=cmpLegendRow()+
      '<div class="cmp-bars">'+cmpBar('Actual',actual)+'</div>'+
      '<div class="cmp-cta" style="margin-top:16px"><h3 style="font-size:17px">Aún no conoces tu cartera ideal</h3><p class="muted" style="font-size:13px">Haz el test y compara, categoría a categoría, lo que tienes con lo que deberías tener según tu perfil.</p><button class="btn btn-primary btn-sm" data-test>Empezar test →</button></div>';
  }
  // ajusta el tamaño del % a cada segmento; en rAF (layout) y tras la transición de ancho (.35s) por si anima desde 0
  requestAnimationFrame(()=>fitBarLabels(body));
  setTimeout(()=>fitBarLabels(body),420);
}
function renderBanner(){
  const b=document.getElementById('profileBanner'),redo=document.getElementById('redoTest');
  if(profileDone){redo.style.display='';const p=PROFILES[currentProfile];b.className='banner small';b.innerHTML='<div class="prof-chip"><span>Tu perfil</span><b>'+currentProfile+'</b></div><div class="prof-meta"><span class="prof-risk">Riesgo '+p.risk+'/5</span><span class="prof-sep"> · </span><span class="prof-hist">histórico de carteras similares '+p.hist+'/año (1926–2024)</span></div>';}
  else{redo.style.display='none';b.className='banner';b.innerHTML='<div><h3>Descubre cómo deberías repartir tu dinero</h3><p class="muted" style="font-size:13.5px">Haz un test de 2 minutos y te diremos tu cartera ideal para compararla con lo que ya tienes.</p></div><button class="btn btn-primary" data-test>Empezar test →</button>';}
}
function renderWatchlist(){
  const wl=['US0378331005','XF000BTC0017','IE00B4L5Y983','IE00BK5BQT80'];
  Promise.all(wl.map(i=>Promise.all([jget('/api/asset/'+i),jget('/api/market/'+i)]))).then(pairs=>{
    document.getElementById('watchlist').innerHTML=pairs.filter(p=>p[0]).map(([it,mk])=>{
      const m=mk&&mk.market;const up=m&&(m.change||0)>=0;
      const right=m?`<div style="text-align:right"><div style="font-weight:600;font-size:13px">${priceFmt(m.price,m.currency)}</div><div class="${up?'up':'down'}" style="font-size:12px;font-weight:600">${up?'+':''}${m.changePct!=null?pctNum(m.changePct,2):'–'}%</div></div>`:'<div class="muted" style="font-size:11.5px">ver ficha →</div>';
      return '<div class="watch" data-open="'+esc(it.isin)+'"><div style="display:flex;gap:11px;align-items:center">'+ticon(it,34)+'<div><div class="tk" style="font-size:13px">'+esc(it.name)+'</div><div class="muted" style="font-size:11px">'+esc(it.type_label)+(it.sector?' · '+esc(it.sector):'')+'</div></div></div>'+right+'</div>';
    }).join('');
    document.querySelectorAll('#watchlist .watch').forEach(el=>el.addEventListener('click',()=>openAsset(el.dataset.open,'dash')));
  });
}
// actualiza los precios actuales de las posiciones con datos reales de mercado
async function refreshPrices(){
  await ensureFx();
  await Promise.all(PF.map(async p=>{if(p.isin==='CASH_TR'){p.price=1;p.cur='EUR';return;}const d=await jget('/api/market/'+encodeURIComponent(p.isin));if(d&&d.market&&d.market.price!=null){p.price=toEUR(d.market.price,d.market.currency);p.cur='EUR';}}));
  await ensureDemoTx();
  await syncPlans(); // ejecuta las compras del plan pendientes hasta hoy
  renderTotals();renderPositions();renderComparison();updateModels();
}
// Proyección a futuro. Las tasas salen del histórico REAL de la cartera (blend.mu/sigma).
function renderProjection(blend){
  const start=totalValue(),m=recurringTotal()||300,yrs=[0,1,2,3,4,5,7,9,11,13,15];
  const real=blend&&isFinite(blend.mu);
  const neu=real?blend.mu:0.07, sig=real?Math.max(0.02,blend.sigma):0.05;
  const opt=neu+sig, pes=Math.max(-0.3,neu-sig);
  const y0=new Date().getFullYear();
  const scen=r=>yrs.map(y=>{const mr=Math.pow(1+r,1/12)-1;let b=start;for(let i=0;i<y*12;i++)b=b*(1+mr)+m;return conv(Math.round(b),'EUR');}); // datos ya en DISP
  const at=(r,y)=>{const mr=Math.pow(1+r,1/12)-1;let b=start;for(let i=0;i<y*12;i++)b=b*(1+mr)+m;return b;}; // EUR
  const kk=v=>Math.round(conv(v,'EUR')/1000)+'k';
  destroy('pfp');
  charts.pfp=new Chart(document.getElementById('pfProjection'),{type:'line',data:{labels:yrs.map(y=>String(y0+y)),datasets:[{label:`Optimista (${(opt*100).toFixed(1)}%)`,data:scen(opt),borderColor:COL.up,borderWidth:2,pointRadius:0,pointStyle:'line',tension:.3},{label:`Neutro (${(neu*100).toFixed(1)}%)`,data:scen(neu),borderColor:COL.info,borderWidth:2,pointRadius:0,pointStyle:'line',tension:.3},{label:`Pesimista (${(pes*100).toFixed(1)}%)`,data:scen(pes),borderColor:COL.down,borderWidth:2,pointRadius:0,pointStyle:'line',tension:.3}]},options:{maintainAspectRatio:false,plugins:{legend:{labels:{usePointStyle:true,boxWidth:28,boxHeight:0}},tooltip:{callbacks:{label:c=>c.dataset.label+': '+fmt(c.parsed.y)}}},scales:{x:{grid:{display:false}},y:{grid:{color:'rgba(241,236,225,.06)'},ticks:{callback:v=>(v/1000)+'k'}}}}});
  document.getElementById('projOpt').innerHTML=(y0+5)+' · '+kk(at(opt,5))+'<br>'+(y0+15)+' · '+kk(at(opt,15));
  document.getElementById('projNeu').innerHTML=(y0+5)+' · '+kk(at(neu,5))+'<br>'+(y0+15)+' · '+kk(at(neu,15));
  document.getElementById('projPes').innerHTML=(y0+5)+' · '+kk(at(pes,5))+'<br>'+(y0+15)+' · '+kk(at(pes,15));
  document.getElementById('projSub').textContent=(real?'rentab. real histórica de tu cartera · ':'')+'aportando '+mFmt(m)+'/mes';
}
function refreshAll(){renderTotals();renderPositions();renderComparison();updateModels();}
function renderPortfolio(){
  mountSectionTips();renderBanner();renderComparison();renderTotals();renderPositions();
  document.getElementById('pfCalc').innerHTML=calcHTML('pf');mountCalc('pf');
  const rt=Math.round(recurringTotal()/50)*50,ms=document.getElementById('pf-monthly');if(ms&&rt>0)ms.value=Math.min(2000,rt); // por defecto: tus recurrentes reales
  setCalc('pf',synthCloses(),false);
  refreshPrices(); // precios reales + tx -> recalcula modelos, patrimonio, backtest y proyección
}
// Evolución del patrimonio REAL: reconstruida de tus compras × precios históricos reales
async function renderPatrimonio(){
  const cv=document.getElementById('pfBalance');if(!cv)return;
  const series=await Promise.all(PF.map(async p=>{const pts=await assetMonthlyCloses(p.isin),cur=_histCur[p.isin]||'EUR';return{p,a:priceArr(pts,cur)};}));
  let minK=Infinity;for(const p of PF)for(const t of(p.tx||[])){const k=monthKey(new Date(t.d).getTime());if(k<minK)minK=k;}
  destroy('pfb');if(!isFinite(minK))return;
  const nowK=monthKey(Date.now()),lbls=[],data=[];
  for(let k=minK;k<=nowK;k++){let val=0;for(const{p,a} of series){if(p.isin==='CASH_TR'){val+=cashValueAt(p,Date.UTC(Math.floor(k/12),k%12+1,0));continue;}const u=(p.tx||[]).reduce((s,t)=>s+(monthKey(new Date(t.d).getTime())<=k?t.u:0),0);const pr=priceAt(a,k);if(pr&&u>0)val+=u*pr;}const y=Math.floor(k/12),mo=k%12;lbls.push(new Date(Date.UTC(y,mo,1)).toLocaleDateString('es-ES',{month:'short',year:'2-digit'}));data.push(conv(val,'EUR'));}
  const ctx=cv.getContext('2d');const g=ctx.createLinearGradient(0,0,0,260);g.addColorStop(0,COL.accent+'44');g.addColorStop(1,COL.accent+'00');
  charts.pfb=new Chart(ctx,{type:'line',data:{labels:lbls,datasets:[{data,borderColor:COL.accent,backgroundColor:g,borderWidth:2.5,fill:true,pointRadius:0,tension:.25}]},options:{maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{display:false},tooltip:{callbacks:{title:i=>lbls[i[0].dataIndex],label:c=>fmt(c.parsed.y)}}},scales:{x:{grid:{display:false},ticks:{maxTicksLimit:8,maxRotation:0}},y:{grid:{color:'rgba(241,236,225,.06)'},ticks:{callback:v=>(v/1000)+'k'}}}}});
}

/* ---------- buy / sell / recurring ---------- */
let buyIdx=-1,buyNew=null,sellIdx=-1,recIdx=-1,toastT;
function showToast(m){const t=document.getElementById('toast');t.textContent=m;t.style.display='block';clearTimeout(toastT);toastT=setTimeout(()=>{t.style.display='none';},2800);}
// internamente la cartera trabaja en EUR; los importes del usuario van en la moneda elegida (DISP)
// la cuenta remunerada se entiende como una cuenta bancaria: tiene saldo (precio=1 → saldo en EUR)
function cashPos(){return PF.find(p=>p.isin==='CASH_TR');}
function cashBalance(){const c=cashPos();return c?Math.max(0,pVal(c)):0;}
let buyFund='external'; // origen del dinero de una compra: 'external' (nuevo ingreso) | 'cash' (cuenta remunerada)
function setFund(v){buyFund=v;document.querySelectorAll('#fundSel .segb').forEach(b=>b.classList.toggle('on',b.dataset.fund===v));
  document.getElementById('fundHint').innerHTML=v==='cash'?('Se descontará de tu cuenta remunerada (saldo: <b>'+mFmt(cashBalance())+'</b>).'):'Dinero nuevo que ingresas desde tu banco; no toca tu cuenta remunerada.';}
let buyFreq='monthly',buySched='early';
function setBuyFreq(v){buyFreq=FREQ[v]?v:'monthly';document.querySelectorAll('#buyFreq .segb').forEach(b=>b.classList.toggle('on',b.dataset.freq===buyFreq));}
function setBuySched(v){buySched=SCHED[v]?v:'early';document.querySelectorAll('#buySched .segb').forEach(b=>b.classList.toggle('on',b.dataset.sched===buySched));}
// Pone en cada opción de "¿Cuándo se hacen las compras?" su "a partir del …" (próximo 2/16 después
// de la fecha de inicio elegida). El selector aplica a TODAS las frecuencias y el ancla no depende
// de la frecuencia: cambiarla no mueve la fecha de inicio, solo cada cuánto se repite.
function updatePlanWhen(prefix,freq,startStr){
  ['early','mid'].forEach(s=>{const el=document.getElementById(prefix+'Sub_'+s);if(!el)return;
    const t=firstPlanDate({start:startStr,freq,sched:s});el.textContent=t?('a partir del '+dShort(t)):'—';});
}
function toggleBuyRecCfg(){const on=document.getElementById('buyRec').checked,cfg=document.getElementById('buyRecCfg');cfg.style.display=on?'':'none';
  const isCash=(buyIdx>=0?PF[buyIdx]:buyNew||{}).isin==='CASH_TR';
  const start=document.getElementById('buyDate').value||today();
  updatePlanWhen('buy',buyFreq,start);
  let when='';
  if(on){const t=firstPlanDate({start,freq:buyFreq,sched:buySched});
    if(t)when=' Primera compra del plan: <b>'+dShort(t)+'</b>'+(t<=Date.now()?' (las que ya hayan tocado se registran solas, al precio de cada fecha)':'')+'.';}
  document.getElementById('buyRecHint').innerHTML=on?((isCash?'Se ingresará ahora y se repetirá ':'Se registrará esta compra ahora y se repetirá ')+FREQ[buyFreq].label.toLowerCase()+' con el mismo importe'+(isCash?'.':' y origen del dinero.')+when):'';}
function fillBuy(p,isNew){
  const isCash=p.isin==='CASH_TR';
  document.getElementById('buyAmt').value=200;document.getElementById('buyDate').value=today();document.getElementById('buyRec').checked=!!p.rec;
  setBuyFreq(p.freq||'monthly');setBuySched(p.sched||'early');
  const priceRow=document.getElementById('buyPriceRow'),fundRow=document.getElementById('fundRow');
  if(isCash){
    document.getElementById('buyTitle').textContent='Añadir aportación';
    document.getElementById('buyHint').textContent='Ingresa dinero en tu cuenta remunerada de Trade Republic. Disponible al instante y rindiendo desde el primer día.';
    document.getElementById('buyAmtLbl').textContent='Importe a ingresar (€)';
    document.getElementById('buyRecLbl').textContent='Hacer que sea un ingreso recurrente';
    priceRow.style.display='none';fundRow.style.display='none';
    document.getElementById('buyOk').textContent='Añadir aportación';
  }else{
    document.getElementById('buyTitle').textContent='Comprar '+p.t;
    document.getElementById('buyHint').textContent=p.n+(isNew?' · se añadirá a tu cartera':'')+' · precio actual '+nf2(p.price,'EUR');
    document.getElementById('buyAmtLbl').textContent='Importe a invertir (€)';
    document.getElementById('buyRecLbl').textContent='Hacer que sea una compra recurrente';
    document.getElementById('buyPrice').value=(conv(p.price,'EUR')||0).toLocaleString('es-ES',{maximumFractionDigits:4});
    priceRow.style.display='';fundRow.style.display='';document.getElementById('buyOk').textContent='Confirmar compra';
    const bal=cashBalance(),hasCash=bal>0,cashBtn=document.querySelector('#fundSel .segb[data-fund="cash"]');
    cashBtn.disabled=!hasCash;document.getElementById('fundCashSub').textContent=hasCash?('saldo '+mFmt(bal)):'sin saldo';
    setFund((p.fund==='cash'&&hasCash)?'cash':'external');
  }
  toggleBuyRecCfg();
  document.getElementById('buyModal').classList.add('show');
}
function openBuy(idx){buyIdx=idx;buyNew=null;fillBuy(PF[idx],false);}
async function openBuyAsset(it){const i=PF.findIndex(p=>p.isin===it.isin);if(i>=0){openBuy(i);return;}let pe=0;if(it.isin==='CASH_TR')pe=1;else{try{const d=await jget('/api/market/'+encodeURIComponent(it.isin));if(d&&d.market&&d.market.price!=null)pe=toEUR(d.market.price,d.market.currency);}catch(e){}}buyNew={isin:it.isin,t:(it.name||'').slice(0,18),n:it.name,type:it.type,cat:it.cat||TYPE2CAT[it.type]||'RV Global',tx:[],price:pe||0,cur:'EUR',rec:false,monthly:0};buyIdx=-1;fillBuy(buyNew,true);}
function closeBuy(){document.getElementById('buyModal').classList.remove('show');}
function parsePrice(s){const x=String(s).split(' ')[0].replace(/\./g,'').replace(',','.');return parseFloat(x)||0;}
// retira saldo de la cuenta remunerada (tx negativa a precio 1) al financiar una compra desde ella
function fundFromCash(amtEUR,d){const c=cashPos();if(!c)return;(c.tx=c.tx||[]).push({d:d||today(),u:-amtEUR,p:1});}
function doBuy(){
  const p=buyIdx>=0?PF[buyIdx]:buyNew;const isCash=p.isin==='CASH_TR';
  const amt=toEUR(parseFloat(document.getElementById('buyAmt').value)||0,DISP);
  const pr=isCash?1:(toEUR(parsePrice(document.getElementById('buyPrice').value),DISP)||p.price);
  if(amt<=0||pr<=0)return;
  const fromCash=!isCash&&buyFund==='cash';
  if(fromCash&&amt>cashBalance()+1e-6){showToast('Saldo insuficiente en tu cuenta remunerada ('+mFmt(cashBalance())+')');return;}
  const d=document.getElementById('buyDate').value||today();
  (p.tx=p.tx||[]).push({d,u:amt/pr,p:pr});p.price=pr;
  // plan: empieza en la fecha de esta compra (si es pasada, syncPlans registra las que ya tocaban);
  // lastAuto se conserva si ya existía para no duplicar compras automáticas ya ejecutadas
  const r=document.getElementById('buyRec').checked;if(r){p.rec=true;p.monthly=amt;p.freq=buyFreq;p.sched=buySched;p.start=d;}
  if(!isCash)p.fund=fromCash?'cash':'external'; // recordar el origen para las compras del plan
  if(buyIdx<0)PF.push(p);
  if(fromCash)fundFromCash(amt,d);
  track(isCash?'aportacion-cuenta':'compra',{activo:p.t,clase:p.cat,importe_eur:Math.round(amt),recurrente:r?FREQ[buyFreq].label:'no',origen:fromCash?'cuenta':'externo'});
  persist();refreshAll();closeBuy();
  showToast(isCash?('Aportación añadida: '+mFmt(amt)+' a tu cuenta remunerada'+(r?' · recurrente '+FREQ[buyFreq].label.toLowerCase():'')):('Compra registrada: '+mFmt(amt)+' en '+p.t+(fromCash?' · desde tu cuenta remunerada':'')+(r?' · recurrente '+FREQ[buyFreq].label.toLowerCase():'')));
  if(r)syncPlans().then(refreshAll); // si el plan empieza en el pasado, registra ya sus compras pendientes
}
let sellFund='external'; // destino del dinero de una venta: 'external' (retiras) | 'cash' (a la cuenta remunerada)
function setSellFund(v){sellFund=v;document.querySelectorAll('#sellFundSel .segb').forEach(b=>b.classList.toggle('on',b.dataset.fund===v));
  document.getElementById('sellFundHint').innerHTML=v==='cash'?'El importe de la venta se ingresa en tu cuenta remunerada (queda rindiendo).':'Retiras el dinero a tu banco; no toca tu cuenta remunerada.';}
// ingresa saldo en la cuenta remunerada (tx positiva a precio 1); la crea si aún no existe
function creditToCash(amtEUR,d){let c=cashPos();if(!c){c={isin:'CASH_TR',t:'Cuenta remunerada',n:'Cuenta remunerada',type:'cash',cat:'Renta fija',cur:'EUR',price:1,tx:[]};PF.push(c);}(c.tx=c.tx||[]).push({d:d||today(),u:amtEUR,p:1});}
function fillSell(idx){sellIdx=idx;const p=PF[idx];
  document.getElementById('sellTitle').textContent='Vender '+p.t;
  document.getElementById('sellHint').textContent='Tienes '+uFmt(pUnits(p))+' uds · valor '+mFmt(pVal(p));
  const amt=document.getElementById('sellAmt');amt.value=Math.min(100,Math.round(conv(pVal(p),'EUR')))||0;amt.disabled=false;
  document.getElementById('sellAllChk').checked=false;
  document.getElementById('sellPrice').value=(conv(p.price,'EUR')||0).toLocaleString('es-ES',{maximumFractionDigits:4});
  document.getElementById('sellDate').value=today();
  setSellFund('external');
  document.getElementById('sellModal').classList.add('show');}
function openSell(idx){fillSell(idx);}
function toggleSellAll(){const all=document.getElementById('sellAllChk').checked,p=PF[sellIdx],amt=document.getElementById('sellAmt');
  if(all){amt.value=Math.round(conv(pVal(p),'EUR'));amt.disabled=true;}else amt.disabled=false;}
function closeSell(){document.getElementById('sellModal').classList.remove('show');}
function doSell(){const p=PF[sellIdx];if(!p)return;
  const all=document.getElementById('sellAllChk').checked;
  const pr=toEUR(parsePrice(document.getElementById('sellPrice').value),DISP)||p.price;
  const d=document.getElementById('sellDate').value||today();
  const u0=pUnits(p);
  const u=all?u0:Math.min((toEUR(parseFloat(document.getElementById('sellAmt').value)||0,DISP))/(pr||1),u0);
  if(u<=0){showToast('Indica cuánto quieres vender');return;}
  (p.tx=p.tx||[]).push({d,u:-u,p:pr});p.price=pr;
  const proceeds=u*pr,t=p.t;
  if(sellFund==='cash')creditToCash(proceeds,d);
  if(pUnits(p)<=1e-8)PF.splice(sellIdx,1);
  track('venta',{activo:t,clase:p.cat,importe_eur:Math.round(proceeds),destino:sellFund==='cash'?'cuenta':'externo',total:all?'si':'no'});
  persist();refreshAll();closeSell();
  showToast('Venta registrada: '+mFmt(proceeds)+' de '+t+(sellFund==='cash'?' · ingresado en tu cuenta remunerada':''));}
let recFreq='monthly',recFund='external',recSched='early';
function updateRecWhen(){updatePlanWhen('rec',recFreq,document.getElementById('recStart').value||today());}
function setRecFreq(v){recFreq=FREQ[v]?v:'monthly';document.querySelectorAll('#recFreq .segb').forEach(b=>b.classList.toggle('on',b.dataset.freq===recFreq));updateRecWhen();}
function setRecSched(v){recSched=SCHED[v]?v:'early';document.querySelectorAll('#recSched .segb').forEach(b=>b.classList.toggle('on',b.dataset.sched===recSched));}
function setRecFund(v){recFund=v;document.querySelectorAll('#recFundSel .segb').forEach(b=>b.classList.toggle('on',b.dataset.fund===v));
  document.getElementById('recFundHint').innerHTML=v==='cash'?('Cada compra se descontará de tu cuenta remunerada (saldo: <b>'+mFmt(cashBalance())+'</b>).'):'Cada compra entra como dinero nuevo desde tu banco; no toca tu cuenta remunerada.';}
function toggleRecCfg(){const on=document.getElementById('recOn').checked,cfg=document.getElementById('recCfg');cfg.style.opacity=on?'1':'.4';cfg.style.pointerEvents=on?'':'none';}
function openRec(idx){recIdx=idx;const p=PF[idx];
  document.getElementById('recTitle').textContent='Plan de compra · '+p.t;
  document.getElementById('recOn').checked=!!p.rec;
  document.getElementById('recStart').value=p.start||p.lastAuto||today();
  setRecSched(p.sched||'early');setRecFreq(p.freq||'monthly');
  document.getElementById('recAmt').value=Math.round(conv(p.monthly||100,'EUR'))||100;
  const bal=cashBalance(),hasCash=bal>0,cb=document.querySelector('#recFundSel .segb[data-fund="cash"]');
  cb.disabled=!hasCash;document.getElementById('recFundCashSub').textContent=hasCash?('saldo '+mFmt(bal)):'sin saldo';
  setRecFund((p.fund==='cash'&&hasCash)?'cash':'external');
  toggleRecCfg();
  document.getElementById('recModal').classList.add('show');
}
function closeRec(){document.getElementById('recModal').classList.remove('show');}
function doRec(){const p=PF[recIdx];
  p.rec=document.getElementById('recOn').checked;
  p.monthly=toEUR(parseFloat(document.getElementById('recAmt').value)||0,DISP);
  p.freq=recFreq;p.fund=recFund;p.sched=recSched;
  // inicio del plan: la 1ª compra automática llega en la primera fecha programada DESPUÉS del inicio.
  // Si el inicio es pasado, syncPlans registra ahora las compras que ya tocaban (a precio de cada fecha).
  p.start=document.getElementById('recStart').value||p.start||today();
  if(p.monthly<=0)p.rec=false;
  track('plan-recurrente',{activo:p.t,activo_estado:p.rec?'activado':'desactivado',frecuencia:p.rec?FREQ[p.freq].label:'-',importe_eur:Math.round(p.monthly||0)});
  persist();refreshAll();closeRec();
  showToast(p.rec?('Plan activo · '+mFmt(p.monthly)+freqOf(p).suf+' en '+p.t):(p.t+': plan de compra desactivado'));
  if(p.rec)syncPlans().then(refreshAll); // ejecuta ya las compras pendientes si el plan empieza en el pasado
}
document.getElementById('recFreq').addEventListener('click',e=>{const b=e.target.closest('.segb');if(b)setRecFreq(b.dataset.freq);});
document.getElementById('recSched').addEventListener('click',e=>{const b=e.target.closest('.segb');if(b)setRecSched(b.dataset.sched);});
document.getElementById('recStart').addEventListener('change',updateRecWhen);
document.getElementById('recFundSel').addEventListener('click',e=>{const b=e.target.closest('.segb');if(b&&!b.disabled)setRecFund(b.dataset.fund);});
document.getElementById('recOn').addEventListener('change',toggleRecCfg);
document.getElementById('fundSel').addEventListener('click',e=>{const b=e.target.closest('.segb');if(!b||b.disabled)return;setFund(b.dataset.fund);});
document.getElementById('buyFreq').addEventListener('click',e=>{const b=e.target.closest('.segb');if(b){setBuyFreq(b.dataset.freq);toggleBuyRecCfg();}});
document.getElementById('buySched').addEventListener('click',e=>{const b=e.target.closest('.segb');if(b){setBuySched(b.dataset.sched);toggleBuyRecCfg();}});
document.getElementById('buyRec').addEventListener('change',toggleBuyRecCfg);
document.getElementById('buyOk').addEventListener('click',doBuy);
document.getElementById('buyCancel').addEventListener('click',closeBuy);
document.getElementById('closeBuy').addEventListener('click',closeBuy);
document.getElementById('buyModal').addEventListener('click',e=>{if(e.target.id==='buyModal')closeBuy();});
document.getElementById('sellOk').addEventListener('click',doSell);
document.getElementById('sellAllChk').addEventListener('change',toggleSellAll);
document.getElementById('sellFundSel').addEventListener('click',e=>{const b=e.target.closest('.segb');if(b&&!b.disabled)setSellFund(b.dataset.fund);});
document.getElementById('sellCancel').addEventListener('click',closeSell);
document.getElementById('closeSell').addEventListener('click',closeSell);
document.getElementById('sellModal').addEventListener('click',e=>{if(e.target.id==='sellModal')closeSell();});
// auto-precio al elegir fecha (editable después): busca el cierre histórico del activo en esa fecha
async function autoPrice(isin,dateStr,fieldId){if(!isin||isin==='CASH_TR'||!dateStr)return;const el=document.getElementById(fieldId);if(!el)return;const prev=el.value;el.value='…';try{const d=await jget('/api/price-at/'+encodeURIComponent(isin)+'?date='+dateStr);el.value=(d&&d.price!=null)?(conv(d.price,d.currency)||0).toLocaleString('es-ES',{maximumFractionDigits:4}):prev;}catch(e){el.value=prev;}}
document.getElementById('buyDate').addEventListener('change',()=>{const p=buyIdx>=0?PF[buyIdx]:buyNew;autoPrice(p&&p.isin,document.getElementById('buyDate').value,'buyPrice');toggleBuyRecCfg();});
document.getElementById('sellDate').addEventListener('change',()=>{const p=PF[sellIdx];autoPrice(p&&p.isin,document.getElementById('sellDate').value,'sellPrice');});
document.getElementById('recOk').addEventListener('click',doRec);
document.getElementById('recCancel').addEventListener('click',closeRec);
document.getElementById('closeRec').addEventListener('click',closeRec);
document.getElementById('recModal').addEventListener('click',e=>{if(e.target.id==='recModal')closeRec();});
document.addEventListener('click',e=>{const ad=e.target.closest('[data-add-isin]');if(ad&&currentItem&&currentItem.isin===ad.dataset.addIsin){track('abrir-comprar',{activo:currentItem.name||currentItem.isin});openBuyAsset(currentItem);}});
// clic en "Comprar en Trade Republic" (salida al broker): evento de conversión
document.addEventListener('click',e=>{if(e.target.closest('.btn-tr'))track('ir-trade-republic',{activo:(currentItem&&(currentItem.name||currentItem.isin))||'general'});});

/* ---------- persistencia + export/import ---------- */
function persist(){try{localStorage.setItem('invierte_v1',JSON.stringify({profileDone,profile:currentProfile,profileScore,profileGates,PF}));}catch(e){}}
function loadState(){try{const s=JSON.parse(localStorage.getItem('invierte_v1'));if(s){profileDone=!!s.profileDone;if(s.profile&&PROFILES[s.profile])currentProfile=s.profile;if(typeof s.profileScore==='number')profileScore=s.profileScore;else if(PROFILES[currentProfile])profileScore=PROFILES[currentProfile].anchor;if(s.profileGates&&typeof s.profileGates==='object')profileGates=s.profileGates;if(Array.isArray(s.PF))PF=s.PF;}}catch(e){}} // respeta cartera vacía (reset)
const dataModal=document.getElementById('dataModal');
document.getElementById('dataBtn').addEventListener('click',()=>{document.getElementById('dataMsg').textContent='';dataModal.classList.add('show');});
document.getElementById('closeData').addEventListener('click',()=>dataModal.classList.remove('show'));
dataModal.addEventListener('click',e=>{if(e.target.id==='dataModal')dataModal.classList.remove('show');});
document.getElementById('expBtn').addEventListener('click',()=>{
  // exporta TODO: perfil, moneda y posiciones con su historial completo de compras (tx)
  const data={app:'invierte-con-claude',v:1,profile:currentProfile,profileDone,profileScore,profileGates,currency:DISP,positions:PF,exportedAt:new Date().toISOString()};
  const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='invierte-con-claude-cartera.json';document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
  const n=PF.reduce((s,p)=>s+((p.tx||[]).length),0);
  const msg=document.getElementById('dataMsg');msg.textContent='✓ Descargado ('+PF.length+' posiciones, '+n+' compras)';msg.style.color='var(--up)';
  track('exportar-datos',{posiciones:PF.length});
});
document.getElementById('impBtn').addEventListener('click',()=>document.getElementById('impFile').click());
document.getElementById('impFile').addEventListener('change',e=>{const f=e.target.files[0];if(!f)return;const r=new FileReader();r.onload=()=>{const msg=document.getElementById('dataMsg');try{const d=JSON.parse(r.result);if(!d||!Array.isArray(d.positions))throw new Error('formato');if(d.profile&&PROFILES[d.profile])currentProfile=d.profile;if(typeof d.profileDone==='boolean')profileDone=d.profileDone;if(typeof d.profileScore==='number')profileScore=d.profileScore;else if(PROFILES[currentProfile])profileScore=PROFILES[currentProfile].anchor;if(d.profileGates&&typeof d.profileGates==='object')profileGates=d.profileGates;if(d.currency==='USD'||d.currency==='EUR'){DISP=d.currency;try{localStorage.setItem('disp_cur',DISP);}catch(_){}}PF=d.positions;persist();applyCurrency();renderPortfolio();const n=PF.reduce((s,p)=>s+((p.tx||[]).length),0);msg.textContent='✓ Importado ('+PF.length+' posiciones, '+n+' compras)';msg.style.color='var(--up)';track('importar-datos',{posiciones:PF.length});}catch(err){msg.textContent='No se pudo leer el archivo. ¿Es un export de Invierte con Claude?';msg.style.color='var(--down)';}};r.readAsText(f);e.target.value='';});
// Empezar de cero: borra TODO (cartera + perfil + resultado del test) y vuelve al test inicial. Doble pulsación.
(function(){const rb=document.getElementById('resetBtn');if(!rb)return;let armed=false,t;const reset=()=>{rb.textContent='Empezar de cero (borrar todo)';armed=false;};
  rb.addEventListener('click',()=>{const msg=document.getElementById('dataMsg');
    if(armed){clearTimeout(t);reset();
      // borrado total: posiciones, perfil, test y preferencia guardada
      PF=[];profileDone=false;profileScore=50;profileGates={};currentProfile='Equilibrado';
      try{localStorage.removeItem('invierte_v1');}catch(e){}persist();
      dataModal.classList.remove('show');showToast('Todo borrado: empieza de cero');if(msg)msg.textContent='';
      track('empezar-de-cero');
      openTest(); // como en el primer arranque: directo al test de perfil
      return;}
    armed=true;rb.textContent='Pulsa otra vez para confirmar';
    if(msg){msg.textContent='Se borrará TODO: tu cartera, tu perfil y el resultado del test. Empezarás desde el test.';msg.style.color='var(--down)';}
    t=setTimeout(reset,3500);});})();

/* ---------- Analiza tu portfolio con IA: informe MD completo + prompt para cualquier chatbot ---------- */
function aiPrompt(){
  return 'Eres un asesor de inversion experto y didactico. Te adjunto un informe completo de mi cartera generado por la app "Invierte con Claude". Leelo ENTERO: incluye mi perfil de riesgo, mis posiciones, los datos de mercado de cada activo y la metodologia con la que se construye la cartera ideal. Sigue las "Instrucciones para la IA" que vienen dentro del propio informe (adapta el nivel a mi perfil y haz recomendaciones accionables dentro de la app). Empieza con un diagnostico breve de como esta compuesta mi cartera y 2-3 recomendaciones concretas y priorizadas; despues quedo a la espera de mis preguntas.';
}
function methodPlainText(){
  const dimN={cap:'Capacidad',tol:'Tolerancia',know:'Conocimiento',obj:'Objetivo'};
  const preguntas=QUESTIONS.map((Q,i)=>(i+1)+'. ['+dimN[Q[1]]+'] '+Q[2]+' — opciones: '+Q[3].map(o=>o[0]).join(' / ')).join('\n');
  const carteras=PROFILE_ORDER.map(n=>{const P=PROFILES[n],b=P.base;return '- **'+n+'** (riesgo '+P.risk+'/5, ancla '+P.anchor+'): RV global '+b.rvg+'% · RV EE.UU. '+b.rvus+'% · Renta fija '+b.rf+'% · Metales '+b.met+'% · Cripto '+b.cri+'%. Histórico '+P.hist+', esperado '+P.ret+'.';}).join('\n');
  return ['El perfil y la cartera ideal se calculan con un enfoque de idoneidad (MiFID II/ESMA) combinado con el cuestionario psicométrico Grable-Lytton (1999):',
  '',
  '### Las 4 dimensiones (y su peso)',
  '- **Capacidad** objetiva de asumir pérdidas — **45%** (edad, horizonte, fondo de emergencia, estabilidad de ingresos, % del patrimonio, deudas).',
  '- **Tolerancia** psicológica al riesgo — **35%** (reacción a caídas, oscilación cómoda, actitud, asociación de "riesgo", vivencia emocional).',
  '- **Conocimiento** y experiencia — **12%**.',
  '- **Objetivo** y horizonte/liquidez — **8%**.',
  '',
  '### Las 15 preguntas del test (con su dimensión)',
  preguntas,
  '',
  '### Cómo se convierte en puntuación (0-100)',
  '- Cada respuesta puntúa 0-100; se promedia por dimensión.',
  '- **Ponderado** = 0,45·Capacidad + 0,35·Tolerancia + 0,12·Conocimiento + 0,08·Objetivo.',
  '- **Núcleo de idoneidad** = 0,8·min(Capacidad,Tolerancia) + 0,2·max(Capacidad,Tolerancia).',
  '- **Puntuación final = min(Ponderado, Núcleo)** — "regla del menor": nadie sale más arriesgado de lo que su capacidad O su tolerancia permiten.',
  '- **Gates**: horizonte <3 años o sin fondo de emergencia → tope Conservador (score ≤20). Conocimiento bajo en cripto → 0% cripto (reasignado a renta fija).',
  '- Bandas: 0-20 Conservador · 21-40 Prudente · 41-60 Equilibrado · 61-80 Dinámico · 81-100 Agresivo.',
  '',
  '### Las 5 carteras modelo (anclas de interpolación)',
  carteras,
  'La cartera **ideal NO es una de las 5**: se **interpola** linealmente entre las anclas según tu puntuación exacta, se aplican los gates y se redondea a 100% (mayor resto).',
  '',
  '### Retorno esperado de una cartera',
  'Media de supuestos de mercado a largo plazo (CMA) por clase, ponderada por el peso real: RV ~7%, Renta fija ~3,5%, Metales ~4%, Cripto ~11%; la cuenta remunerada usa su TAE. NO extrapola el pasado (que se dispara con la cripto en ventanas alcistas).',
  '',
  '### Fuentes',
  'Catálogo y precios: Trade Republic (neonSearch), Yahoo Finance, Finnhub, FMP, SEC EDGAR, CoinGecko, Frankfurter/BCE. Rentabilidad histórica de carteras: Vanguard 1926-2024. CMAs prospectivas: J.P. Morgan Long-Term Capital Market Assumptions 2026. Marco de idoneidad: MiFID II/ESMA + Grable & Lytton (1999).'].join('\n');
}
async function buildAIReport(onProgress){
  const L=[]; const W=(...s)=>L.push(s.join(''));
  const money=v=>mFmt(v), p=PROFILES[currentProfile], now=new Date();
  const fp=v=>v==null?'—':pctNum(v*100,1)+'%';
  W('# Informe completo de mi cartera — Invierte con Claude');
  W('');
  W('> Generado el ',now.toLocaleString('es-ES'),'. Importes en EUR.');
  W('> Datos: catálogo de Trade Republic + mercado (Yahoo Finance, Finnhub, FMP, SEC EDGAR, CoinGecko) + tipo de la cuenta remunerada del BCE.');
  W('');
  W('## ⚙️ Instrucciones para la IA que analice este informe');
  W('Actúa como asesor de inversión riguroso y didáctico. Reglas:');
  W('1. **Adapta el nivel** al perfil (sección 1). Conocimiento bajo → analogías, sin jerga. Conocimiento alto → técnico.');
  W('2. Recomendaciones **accionables dentro de la app**: comprar/vender un activo concreto, ajustar una aportación recurrente, o esperar a la próxima compra del plan para rebalancear de forma gradual.');
  W('3. Prioriza las **desviaciones grandes** respecto a la cartera ideal (sección 2). Si una desviación es pequeña, indica que se corregirá sola con las próximas aportaciones.');
  W('4. Considera el reparto por **clase de activo** y la **diversificación dentro de cada clase** (concentración en un solo activo, etc.).');
  W('5. **No inventes datos**: usa solo lo de este informe. Si falta algo, dilo.');
  W('6. Es **educativo**, no asesoramiento financiero regulado. Recuérdalo con tacto.');
  W('7. Estructura: (a) diagnóstico breve, (b) 2-3 recomendaciones priorizadas y accionables, (c) ofrécete a responder preguntas.');
  W('');
  W('## 1. Perfil del inversor');
  W('- **Perfil de riesgo:** ',currentProfile,' (',String(p.risk),'/5)');
  W('- **Puntuación del test de idoneidad:** ',String(profileScore),'/100.');
  if(profileGates&&profileGates.hardGate)W('- ⚠️ **Tope Conservador**: horizonte corto (<3 años) o sin fondo de emergencia.');
  if(profileGates&&profileGates.cryptoGate)W('- ⚠️ **0% cripto recomendado**: sin familiaridad declarada (reasignado a renta fija).');
  W('- **Rentabilidad histórica** de carteras con reparto similar (Vanguard 1926–2024): ',p.hist,'/año (pasada, no garantiza el futuro).');
  W('- **Retorno esperado prospectivo** (CMAs prudentes): ',p.ret,'/año.');
  W('');
  const ideal=idealAllocation(), actual=actualPct(), tot=totalValue();
  W('## 2. Tu cartera: ideal vs. actual');
  W('La **ideal** sale de tu perfil; la **actual** es lo que tienes hoy. "Para equilibrar" = importe a mover para acercarte al ideal.');
  W('');
  W('| Clase de activo | Ideal | Actual | Diferencia | Para equilibrar |');
  W('|---|---|---|---|---|');
  CMP.forEach((c,i)=>{ const id=ideal[c.id]||0, ac=actual[i]||0, d=ac-id, eur=tot*(id-ac)/100;
    W('| ',c.name,' | ',String(id),'% | ',String(ac),'% | ',(d>=0?'+':''),d.toFixed(1),' pp | ',(Math.abs(eur)<1?'equilibrado':((eur>0?'comprar ':'vender ')+money(Math.abs(eur)))),' |'); });
  W('');
  const inv=PF.reduce((s,x)=>s+pInv(x),0), pl=tot-inv, yrs=(Date.now()-firstTxTime())/(365.25*864e5);
  W('## 3. Resumen de la cartera');
  W('- **Valor total:** ',money(tot),' · **Invertido:** ',money(inv),' · **Ganancia/pérdida:** ',(pl>=0?'+':''),money(pl),' (',(pl>=0?'+':''),pctNum(inv?pl/inv*100:0,1),'%)');
  W('- **Primera inversión:** ',new Date(firstTxTime()).toLocaleDateString('es-ES'),' — llevas **',yrs.toFixed(1),' años** invirtiendo.');
  const rt=recurringTotal(); if(rt>0)W('- **Aportación recurrente (plan):** ',money(rt),'/mes equivalentes.');
  W('- **Nº de posiciones:** ',String(PF.length),'.');
  W('');
  // === 4. Rendimiento y riesgo histórico de la cartera (índice blend real) ===
  const blend=await buildBlend();
  W('## 4. Rendimiento y riesgo histórico de tu cartera');
  if(blend&&blend.closes&&blend.closes.length>12){
    const cl=blend.closes.map(x=>x.c), months=cl.length-1, cagr=Math.pow(cl[cl.length-1]/cl[0],12/months)-1;
    let peak=cl[0],maxdd=0;for(const c of cl){if(c>peak)peak=c;const dd=c/peak-1;if(dd<maxdd)maxdd=dd;}
    let worst12=0,best12=0;for(let i=12;i<cl.length;i++){const r=cl[i]/cl[i-12]-1;if(r<worst12)worst12=r;if(r>best12)best12=r;}
    const er=expectedReturn(), spread=Math.max(0.02,Math.min(0.05,(blend.sigma||0)*0.35));
    W('Calculado con el **índice mensual real de tu cartera** (histórico de cada posición ponderado por su peso), sobre ',String(months),' meses (~',(months/12).toFixed(1),' años):');
    W('- **Rentabilidad anualizada histórica (CAGR):** ',fp(cagr),' (realizada, no es previsión).');
    W('- **Volatilidad anual:** ',fp(blend.sigma),'.');
    W('- **Peor caída registrada (máx. drawdown):** ',fp(maxdd),'.');
    W('- **Peor 12 meses:** ',fp(worst12),' · **Mejor 12 meses:** ',fp(best12),'.');
    W('- **Ratio rentabilidad/riesgo (CAGR ÷ volatilidad):** ',(blend.sigma>0?(cagr/blend.sigma).toFixed(2):'—'),'.');
    if(er!=null){ const proj=(rate,y)=>{const mr=Math.pow(1+rate,1/12)-1;let b=totalValue();for(let i=0;i<y*12;i++)b=b*(1+mr)+recurringTotal();return b;};
      W('- **Rentabilidad esperada a futuro (prospectiva, CMAs):** ',fp(er),'/año. Banda prudente ',fp(Math.max(0.02,er-spread)),' / optimista ',fp(er+spread),'.');
      W('- **Proyección** (aportando ',money(recurringTotal()),'/mes): 10 años ≈ ',money(proj(er,10)),', 20 años ≈ ',money(proj(er,20)),'.'); }
    if(BLEND_EXCLUDED&&BLEND_EXCLUDED.length)W('- ⚠️ Sin histórico suficiente (no entran en estos cálculos): ',BLEND_EXCLUDED.join(', '),'.');
  } else { W('Aún no hay histórico suficiente de tus posiciones para calcular el rendimiento/riesgo de la cartera.'); }
  W('');
  // === 5. Evolución del patrimonio (mes a mes, EUR) ===
  W('## 5. Evolución de tu patrimonio (histórico real, reconstruido de tus compras)');
  const series2=await Promise.all(PF.map(async pos=>({pos,arr:priceArr(await assetMonthlyCloses(pos.isin),_histCur[pos.isin]||'EUR')})));
  let minK=Infinity;for(const pos of PF)for(const t of(pos.tx||[])){const kk=monthKey(new Date(t.d).getTime());if(kk<minK)minK=kk;}
  const nowK2=monthKey(Date.now()), patrim=[];
  if(isFinite(minK))for(let k=minK;k<=nowK2;k++){let val=0;for(const{pos,arr} of series2){if(pos.isin==='CASH_TR'){val+=cashValueAt(pos,Date.UTC(Math.floor(k/12),k%12+1,0));continue;}const u=(pos.tx||[]).reduce((s,t)=>s+(monthKey(new Date(t.d).getTime())<=k?t.u:0),0);const pr=priceAt(arr,k);if(pr&&u>0)val+=u*pr;}patrim.push({mes:new Date(Date.UTC(Math.floor(k/12),k%12,1)).toISOString().slice(0,7),valor:Math.round(val)});}
  if(patrim.length){
    W('Valor total de tu cartera mes a mes (EUR), con tus compras reales y precios históricos. Puntos destacados:');
    W('');
    W('| Mes | Valor |'); W('|---|---|');
    const step=Math.max(1,Math.floor(patrim.length/24));
    patrim.forEach((x,i)=>{ if(i%step===0||i===patrim.length-1)W('| ',x.mes,' | ',money(x.valor),' |'); });
    W('');
    W('<details><summary>Serie mensual COMPLETA del patrimonio (JSON)</summary>'); W(''); W('```json'); W(JSON.stringify(patrim)); W('```'); W('</details>');
  } else { W('Aún no hay movimientos suficientes para reconstruir la evolución.'); }
  W('');
  W('## 6. Posiciones detalladas (datos de mercado en tiempo real)');
  // Las peticiones se REPARTEN en el tiempo (~12s, mínimo 250ms entre activos) para no lanzar ~5×N de golpe:
  // así el servidor no recibe una ráfaga y el limit_req puede ser holgado. onProgress() mueve la barra.
  const fichas=[], totalP=PF.length, t0=Date.now(), targetMs=12000;
  for(let i=0;i<PF.length;i++){
    const pos=PF[i];
    if(pos.isin==='CASH_TR'){ fichas.push({pos}); }
    else{
      const [asset,market,fund,stats,hist]=await Promise.all([
        jget('/api/asset/'+encodeURIComponent(pos.isin)).catch(()=>null),
        jget('/api/market/'+encodeURIComponent(pos.isin)).catch(()=>null),
        jget('/api/fundamentals/'+encodeURIComponent(pos.isin)).catch(()=>null),
        jget('/api/stats/'+encodeURIComponent(pos.isin)).catch(()=>null),
        jget('/api/history/'+encodeURIComponent(pos.isin)+'?range=10y').catch(()=>null),
      ]);
      fichas.push({pos,asset:asset||null,market:market&&market.market,fund:fund&&fund.fundamentals,stats:stats&&stats.stats,history:hist&&hist.history});
    }
    if(typeof onProgress==='function')onProgress(Math.min(0.97,(i+1)/totalP));
    if(i<PF.length-1){ const ideal=targetMs*(i+1)/totalP, wait=Math.max(250,ideal-(Date.now()-t0)); await new Promise(r=>setTimeout(r,wait)); }
  }
  for(const f of fichas){
    const pos=f.pos, val=pVal(pos), pinv=pInv(pos), ppl=val-pinv, w=tot?val/tot*100:0;
    W('### ',pos.t,(f.asset&&f.asset.ticker?' · '+f.asset.ticker:''),' · ',pos.isin);
    W('- **Clase en tu cartera:** ',pos.cat,' · **Peso:** ',w.toFixed(1),'%');
    W('- **Valor:** ',money(val),' · **Invertido:** ',money(pinv),' · **P/L:** ',(ppl>=0?'+':''),money(ppl),' (',(pinv?((ppl/pinv*100)>=0?'+':'')+pctNum(ppl/pinv*100,1):'—'),'%)');
    W('- **Unidades:** ',uFmt(pUnits(pos)),' · **Precio medio:** ',nf2(pAvg(pos),'EUR'));
    if(pos.rec&&pos.monthly>0)W('- **Plan recurrente:** ',money(pos.monthly),' ',(FREQ[pos.freq]||FREQ.monthly).suf,(FREQ[pos.freq]||FREQ.monthly).months?(pos.sched==='mid'?', compras a mediados de mes':', compras a principios de mes'):'',pos.start?(', desde el '+pos.start):'',' (origen: ',pos.fund==='cash'?'cuenta remunerada':'nuevo ingreso',').');
    if(pos.isin==='CASH_TR'){ W('- Cuenta remunerada de Trade Republic a **',(CASH_RATE*100).toFixed(2),'% TAE** (sigue la facilidad de depósito del BCE; intereses mensuales, incluidos en el valor).'); if(CASH_NEXT)W('- El BCE ya ha aprobado un cambio del tipo: la cuenta pasará al **',(CASH_NEXT.tae*100).toFixed(2),'% TAE** el ',CASH_NEXT.date||'(fecha por confirmar)','.'); W(''); continue; }
    if(f.market){ const m=f.market; W('- **Precio actual:** ',priceFmt(m.price,m.currency),(m.changePct!=null?' ('+(m.changePct>=0?'+':'')+pctNum(m.changePct,2)+'% hoy)':'')); }
    if(f.fund){ const fu=f.fund;
      if(fu.profile){const pr=fu.profile,bits=[pr.sector,pr.country].filter(Boolean); if(bits.length)W('- **Sector / País:** ',bits.join(' · ')); if(pr.market_cap)W('- **Capitalización:** ',bigFmt(pr.market_cap*1e6,'EUR'));}
      if(fu.dividends){const dv=fu.dividends; W('- **Dividendos:** rentab. ',fp(dv.yield),(dv.rate!=null?' · '+priceFmt(dv.rate,dv.currency||'USD')+'/año':''),' (no entran en la proyección).');}
      if(fu.description)W('- ',fu.description);
    }
    if(f.stats){ const s=f.stats; W('- **Histórico (',String(s.years||10),'a):** CAGR ',fp(s.cagr),(s.totalReturn!=null?' · rentab. total '+fp(s.totalReturn):''),'. (Más métricas de riesgo en el JSON.)'); }
    const raw={}; if(f.asset)raw.catalogo=f.asset; if(f.market)raw.market=f.market; if(f.fund)raw.fundamentales=f.fund; if(f.stats)raw.estadisticas=f.stats; if(f.history)raw.historico_precios=f.history;
    if(Object.keys(raw).length){ W(''); W('<details><summary>TODOS los datos del activo (catálogo, mercado, fundamentales, dividendos, estadísticas e histórico de precios — JSON)</summary>'); W(''); W('```json'); W(JSON.stringify(raw,null,1)); W('```'); W('</details>'); }
    W('');
  }
  W('## 7. Cómo se calcula tu perfil y tu cartera ideal (metodología, test y fuentes)');
  W(methodPlainText());
  W('');
  W('## 8. Notas y disclaimers');
  W('- Herramienta **educativa**, no asesoramiento financiero. Invertir conlleva riesgo de pérdida.');
  W('- Las proyecciones usan supuestos de retorno a largo plazo por clase (CMA); no extrapolan el pasado.');
  W('- Los dividendos no se incluyen en el histórico de 10 años (es de precio, no retorno total).');
  return L.join('\n');
}
// Caché del informe + rate-limit de generación (anti-abuso, muy holgado).
let _aiReport=null; // {md, sig, ts}
function pfSig(){return PF.map(p=>p.isin+':'+(p.tx||[]).map(t=>t.d+'/'+t.u).join(',')).join('|');} // firma de la cartera (activos + movimientos)
function aiCacheValid(){return _aiReport&&_aiReport.sig===pfSig()&&(Date.now()-_aiReport.ts<3600000);} // válido 1h y misma cartera
function aiGenLog(){try{return JSON.parse(localStorage.getItem('ai_gen_log')||'[]');}catch(e){return[];}}
function aiCheckLimit(){
  const now=Date.now(), bu=+(localStorage.getItem('ai_block_until')||0);
  if(bu>now)return {blocked:true,waitMin:Math.max(1,Math.ceil((bu-now)/60000))};
  const log=aiGenLog().filter(t=>now-t<180000); // generaciones REALES en los últimos 3 min (las que usan caché no cuentan)
  if(log.length>=6){ const until=now+600000; try{localStorage.setItem('ai_block_until',String(until));}catch(e){} return {blocked:true,waitMin:10}; }
  return {blocked:false};
}
function aiRegisterGen(){const now=Date.now(),log=aiGenLog().filter(t=>now-t<180000);log.push(now);try{localStorage.setItem('ai_gen_log',JSON.stringify(log));}catch(e){}}
// Copiar robusto: navigator.clipboard SOLO existe en contextos seguros (HTTPS o localhost). En la web
// servida por IP sin HTTPS es undefined y el botón moría en silencio (por eso "a veces funciona": en
// local sí, en la VPS no). Fallback: textarea oculto + execCommand('copy'), que funciona en HTTP.
function copyText(text){
  if(navigator.clipboard&&window.isSecureContext)return navigator.clipboard.writeText(text).catch(()=>copyTextLegacy(text));
  return copyTextLegacy(text);
}
function copyTextLegacy(text){
  return new Promise((ok,ko)=>{
    const ta=document.createElement('textarea');ta.value=text;ta.setAttribute('readonly','');
    ta.style.cssText='position:fixed;top:0;left:0;width:2px;height:2px;opacity:0';
    document.body.appendChild(ta);ta.focus();ta.select();ta.setSelectionRange(0,text.length);
    let done=false;try{done=document.execCommand('copy');}catch(e){}
    ta.remove();done?ok():ko(new Error('copy'));
  });
}
function aiDownloadMd(md){const blob=new Blob([md],{type:'text/markdown'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='analisis-portfolio-invierte-con-claude.md';document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);}
function aiReady(md,fromCache){
  const body=document.getElementById('aiBody'), prompt=aiPrompt();
  body.innerHTML='<p class="muted" style="font-size:13.5px;margin-bottom:14px">Tu informe está listo. Llévalo a cualquier chat de IA (ChatGPT, Claude, Gemini…): <b>pega el mensaje</b> y <b>adjunta el archivo</b>. La IA tendrá todo —tu perfil, posiciones, datos de cada activo, evolución, riesgo y metodología— para analizar tu cartera, darte recomendaciones accionables y responder tus preguntas.</p>'+
    (fromCache?'<div class="ai-note">✓ Informe en memoria (recién generado). Se regenera solo si cambia tu cartera o pasa 1 hora.</div>':'')+
    '<div class="card" style="margin-bottom:14px"><div class="card-title"><h3 style="font-size:14px">1 · Descarga tu informe</h3></div>'+
    '<button class="btn ai-btn" id="aiDownload">⬇ Descargar informe (.md)</button> <span id="aiDlMsg" class="muted" style="font-size:12.5px;margin-left:10px"></span></div>'+
    '<div class="card"><div class="card-title"><h3 style="font-size:14px">2 · Copia este mensaje</h3><button class="btn btn-ghost btn-sm" id="aiCopy">Copiar</button></div>'+
    '<pre id="aiPromptBox" style="white-space:pre-wrap;font-size:12.5px;background:var(--panel);padding:14px;border-radius:10px;border:1px solid var(--line2);margin:0;font-family:inherit">'+esc(prompt)+'</pre></div>';
  document.getElementById('aiDownload').onclick=function(){ aiDownloadMd(md); const m=document.getElementById('aiDlMsg'); m.textContent='✓ Descargado'; m.style.color='var(--up)'; };
  document.getElementById('aiCopy').onclick=function(){ const b=this; copyText(prompt).then(()=>{b.textContent='✓ Copiado';setTimeout(()=>b.textContent='Copiar',1500);}).catch(()=>{
    // último recurso: dejar el texto seleccionado para que el usuario solo tenga que pulsar Ctrl+C
    const box=document.getElementById('aiPromptBox'),r=document.createRange();r.selectNodeContents(box);
    const s=getSelection();s.removeAllRanges();s.addRange(r);
    b.textContent='Pulsa Ctrl+C';setTimeout(()=>b.textContent='Copiar',3000);
  }); };
}
function openAIModal(){
  document.getElementById('aiModal').classList.add('show');
  const lim=aiCheckLimit();
  if(lim.blocked){ document.getElementById('aiBody').innerHTML='<div class="note ai-note-block">Has generado el informe muchas veces seguidas. Para no saturar el servidor, espera <b>'+lim.waitMin+' min</b> y vuelve a intentarlo. Mientras, puedes seguir usando la app con total normalidad.</div>'; return; }
  if(aiCacheValid()){ aiReady(_aiReport.md,true); return; }
  // generar con barra de progreso repartida en el tiempo (no de golpe)
  document.getElementById('aiBody').innerHTML='<div class="ai-loading"><p>Preparando tu informe — reunimos los datos de mercado de cada activo en tiempo real.</p><div class="ai-bar-wrap"><div class="ai-bar" id="aiBar" style="width:5%"></div></div><div class="ai-bar-meta"><span id="aiPct">0 %</span><span>~10-15 s · sin prisas, para no saturar el servidor</span></div></div>';
  buildAIReport(frac=>{ const b=document.getElementById('aiBar'),p=document.getElementById('aiPct'); if(b)b.style.width=Math.max(5,Math.round(frac*100))+'%'; if(p)p.textContent=Math.round(frac*100)+' %'; })
    .then(md=>{ _aiReport={md,sig:pfSig(),ts:Date.now()}; aiRegisterGen(); const b=document.getElementById('aiBar'),p=document.getElementById('aiPct'); if(b)b.style.width='100%'; if(p)p.textContent='100 %'; track('analizar-ia',{posiciones:PF.length}); setTimeout(()=>aiReady(md,true),450); })
    .catch(e=>{ document.getElementById('aiBody').innerHTML='<div class="note">No se pudo generar el informe. Inténtalo de nuevo en un momento.</div>'; });
}
(function(){ const ab=document.getElementById('aiBtn'); if(ab)ab.addEventListener('click',openAIModal);
  const ca=document.getElementById('closeAI'); if(ca)ca.addEventListener('click',()=>document.getElementById('aiModal').classList.remove('show'));
  const am=document.getElementById('aiModal'); if(am)am.addEventListener('click',e=>{if(e.target===am)am.classList.remove('show');}); })();

/* ---------- init ---------- */
// selector de moneda €/$
function applyCurrency(){
  document.querySelectorAll('#curToggle .ct').forEach(b=>b.classList.toggle('on',b.dataset.cur===DISP));
  if(document.getElementById('s-portfolio').classList.contains('active'))renderPortfolio();
  // Solo reabrir la ficha si REALMENTE estás viéndola (explorador activo + detalle visible). Antes bastaba con que
  // exploreDetail tuviera display!='none' de una visita previa → al cambiar de moneda en el PORTFOLIO te sacaba al activo.
  if(document.getElementById('s-explorar').classList.contains('active')&&document.getElementById('exploreDetail').style.display!=='none'&&currentItem)openAsset(currentItem.isin,cameFrom);
}
document.querySelectorAll('#curToggle .ct').forEach(b=>b.addEventListener('click',()=>{if(DISP===b.dataset.cur)return;DISP=b.dataset.cur;try{localStorage.setItem('disp_cur',DISP);}catch(e){}applyCurrency();track('cambio-moneda',{moneda:DISP});}));

try{const _y=document.getElementById('year');if(_y)_y.textContent=new Date().getFullYear();}catch(e){}
loadState();
showDashboard();
if(!profileDone)openTest(); // primer arranque: ir directamente al test de perfil
ensureFx().then(()=>applyCurrency());
ensureCashRate().then(()=>{if(document.getElementById('s-portfolio').classList.contains('active'))renderPortfolio();}); // TAE de la cuenta = tipo del BCE // carga tipos de cambio y reconvierte
// titular del explorador = TOTAL REAL del catálogo (incluye bonos, derivados, fondos… aunque no se muestren todos)
fetch('/api/health').then(r=>r.json()).then(d=>{const el=document.getElementById('catCount');if(el&&d&&d.assets)el.textContent=d.assets.toLocaleString('es-ES');}).catch(()=>{});
