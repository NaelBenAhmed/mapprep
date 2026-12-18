(()=>{
'use strict';
const $=s=>document.querySelector(s);
const store={get(k,d){try{const v=localStorage.getItem('gp2_'+k);return v?JSON.parse(v):d}catch(e){return d}},set(k,v){try{localStorage.setItem('gp2_'+k,JSON.stringify(v))}catch(e){}}};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const strip=GP.strip;
const CELL_M=1, SPEED=1.1;
// Préférences personnelles synchronisées avec le compte : date de création, onglet de départ, rappel de pause,
// micro mains libres, visite guidée faite, horaires des postes (matin / nuit).
const SHIFT0={Matin:{start:'05:00',end:'12:00',pause:'08:30',pmin:30},Nuit:{start:'21:00',end:'04:00',pause:'00:30',pmin:30}};
let PROF=Object.assign({created:Date.now(),recap:null,pauseRem:true,mic:false,tour:false},store.get('prof',{}));PROF.shifts=Object.assign({},SHIFT0,PROF.shifts||{});
const saveProf=()=>{store.set('prof',PROF);if(window.acct)acct.dirty()};
try{localStorage.removeItem('gp2_chat')}catch(e){}

let curView='Prod',needFit=true;
function show(v){if(!$('#v'+v))v='Prod';curView=v;document.querySelectorAll('nav.tabbar button').forEach(b=>b.setAttribute('aria-selected',b.dataset.v===v));for(const k of['Prod','Plan','Recap','Aide','Profil'])$('#v'+k).hidden=k!==v;if(v==='Aide')chatOpen();if(v==='Plan'){if(geo.calib.length>=2&&geo.watch==null)geo.locate(true);requestAnimationFrame(()=>{resize();if(needFit&&base&&vw){needFit=false;if(state.route)fitCells(state.route.cells,[state.from,state.to]);else focusMe()}})}if(v==='Prod')renderProd();if(v==='Recap')renderRecap();if(v==='Profil')renderProfil();store.set('tab3',v)}
document.querySelectorAll('nav.tabbar button').forEach(b=>b.onclick=()=>show(b.dataset.v));

let W,H,G,REACH,LOCS=[],LOC_AT,AISLES=new Map(),ZONES=new Map(),QUAIS=[],START0;
const POI_TYPES={imprimante:'Imprimante',filmeuse:'Filmeuse',depalettiseur:'Dépalettiseur',chargeur:'Chargeur',bureau:'Bureau chef d\'équipe',pause:'Salle de pause',vestiaire:'Vestiaires / WC',dechets:'Déchets / cartons',autre:'Autre'};
let POIS=store.get('pois',[]),PRINTERS=[];
async function load(){
  const d=await (await fetch('entrepot.json')).json();
  const P=GP.parseEntrepot(d);({W,H,G,REACH,LOC_AT,LOCS,AISLES,ZONES}=P);START0=P.start;
  buildOneWay();
  QUAIS=d.quais.map(([id,x,y])=>({id,num:parseInt(id,10),x,y}));
  BASE_PTS=(d.printers||[]).map((p,i)=>Object.assign({id:'imp'+i,type:'imprimante',fixed:true},p)).concat((d.fixed||[]).map((p,i)=>Object.assign({id:'fix'+i,fixed:true},p)));
  applyPlan();
}
/* Repères communs : ceux du fichier du plan, plus les modifications des administrateurs (onglet « Plan » du Sheet),
   récupérées avec les signalements toutes les 3 minutes. */
let BASE_PTS=[],SHARED=store.get('plan',[]);
const shortOf=r=>r.type==='imprimante'?(String(r.name).match(/\d+/)||['I'])[0].slice(0,2):r.type==='depalettiseur'?'D':r.type==='filmeuse'?'F':(POI_TYPES[r.type]||'?')[0];
function applyPlan(){const by=new Map(SHARED.map(r=>[r.id,r]));
  PRINTERS=BASE_PTS.filter(p=>!(by.get(p.id)||{}).deleted).map(p=>{const r=by.get(p.id);return r?Object.assign({},p,{x:r.x,y:r.y,name:r.name||p.name,sub:r.sub||p.sub,type:r.type||p.type,edited:true}):p})
    .concat(SHARED.filter(r=>!r.deleted&&!BASE_PTS.some(p=>p.id===r.id)).map(r=>({id:r.id,type:r.type,name:r.name,sub:r.sub,x:r.x,y:r.y,fixed:true,shared:true,short:shortOf(r)})))}

/* Sens de circulation en serpent (calcul dans js/logique.js), avec les réglages des administrateurs
   par allée : sens normal, inversé, sans sens imposé, ou allée fermée (évitée par l'itinéraire). */
let ONEWAY,PEN=null,AOV=store.get('aov',{});
function buildOneWay(){ONEWAY=GP.oneWay({W,H,REACH},AISLES,AOV)}
/* Un emplacement d'une allée à sens unique se prend depuis son couloir (pas depuis l'arrière du rack). */
const inCorr=(aisle,s)=>{const a=AISLES.get(aisle);if(!a||!a.corr)return s;const f=new Set([...s].filter(i=>a.corr.has(i)));return f.size?f:s};
const dijkstra=(src,goals)=>GP.dijkstra({W,H,REACH,ONEWAY,PEN},src,goals);
function goalsAround(x,y){const s=new Set();if(x>=0&&y>=0&&x<W&&y<H&&REACH[y*W+x]){s.add(y*W+x);return s}
  for(let r=1;r<=4&&!s.size;r++)for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){if(Math.max(Math.abs(dx),Math.abs(dy))!==r)continue;if(r===1&&dx&&dy)continue;const a=x+dx,b=y+dy;if(a<0||b<0||a>=W||b>=H)continue;if(REACH[b*W+a])s.add(b*W+a)}
  if(!s.size)for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const a=x+dx,b=y+dy;if(a>=0&&b>=0&&a<W&&b<H&&REACH[b*W+a])s.add(b*W+a)}return s}
function goalsOf(t){if(t.goals)return t.goals;let s;if(t.kind==='aisle'){s=new Set();for(const l of AISLES.get(t.ref).locs)for(const g of goalsAround(l.x,l.y))s.add(g);s=inCorr(t.ref,s)}else{s=goalsAround(t.x,t.y);if(t.kind==='loc')s=inCorr(t.ref.split('-').slice(0,2).join('-'),s)}t.goals=s;return s}
function cellOf(t){if(REACH[t.y*W+t.x])return t.y*W+t.x;let best=-1,bd=1e9;for(const j of goalsOf(t)){const d=Math.hypot(j%W-t.x,((j/W)|0)-t.y);if(d<bd){bd=d;best=j}}return best}
function route(a,b){const src=cellOf(a);if(src<0)return null;const goals=goalsOf(b);if(goals.has(src))return{cells:[src],len:0};const{dist,prev,hit}=dijkstra(src,goals);if(hit<0)return null;const cells=[];for(let i=hit;i>=0;i=prev[i])cells.push(i);cells.reverse();
  // Distance réelle (sans les pénalités des signalements, qui ne servent qu'à choisir le chemin)
  let len=0;for(let k=1;k<cells.length;k++)len+=Math.hypot(cells[k]%W-cells[k-1]%W,((cells[k]/W)|0)-((cells[k-1]/W)|0));return{cells,len}}
function simplify(c){if(c.length<3)return c.slice();const o=[c[0]];for(let k=1;k<c.length-1;k++){const a=c[k-1],b=c[k],d=c[k+1];if(b-a!==d-b)o.push(b)}o.push(c[c.length-1]);return o}

const T={
  loc:o=>({kind:'loc',label:o.id,sub:'Allée '+o.aisle+(o.dyn?' · dynamique':''),x:o.x,y:o.y,ref:o.id,dyn:o.dyn}),
  aisle:a=>({kind:'aisle',label:'Allée '+a.id,sub:a.locs.length+' emplacements',x:Math.round((a.minx+a.maxx)/2),y:a.maxy,ref:a.id}),
  quai:q=>({kind:'quai',label:'Quai '+q.id,sub:'Quai de chargement',x:q.x,y:q.y,ref:q.id}),
  poi:p=>({kind:'poi',label:p.name,sub:p.sub||POI_TYPES[p.type]||'Repère',x:p.x,y:p.y,ref:p.id}),
  start:()=>({kind:'start',label:'Zone de départ préparation',sub:'Point de départ',x:START0[0],y:START0[1]}),
  cell:(x,y,label)=>({kind:'cell',label:label||'Point choisi sur le plan',sub:'',x,y}),
  near:type=>({kind:'near',near:type,label:POI_TYPES[type]+(type==='depalettiseur'?' le plus proche':' la plus proche'),sub:'Depuis ta position'})
};
const BADGE={near:'Proche',loc:'Empl.',aisle:'Allée',quai:'Quai',poi:'Repère',cell:'Point',start:'Départ'};
function search(qRaw,max=8){
  const q=strip(qRaw.trim());if(!q)return[];const res=[];const qn=q.replace(/[^A-Z0-9]/g,'');
  if(/^DEP(?!AL)/.test(q)||q.startsWith('ZONE DE D'))res.push(T.start());
  const mq=q.match(/^(?:Q|QUAI)\s*0*(\d{1,3})$/)||(/^\d{1,3}$/.test(q)&&q.match(/^0*(\d{1,3})$/));
  if(mq){const n=parseInt(mq[1],10);[...QUAIS.filter(x=>x.num===n),...QUAIS.filter(x=>x.num!==n&&String(x.num).startsWith(String(n)))].slice(0,5).forEach(x=>res.push(T.quai(x)))}
  let key=qn;const m=q.match(/^([A-Z])\W*(\d{1,2})(?:\W+(\d{1,3}))?\W*$/);
  if(m)key=m[1]+m[2].padStart(2,'0')+(m[3]!==undefined?m[3].padStart(3,'0'):'');
  if(/^[A-Z]\d/.test(key)||/^[A-Z]$/.test(key)){
    if(key.length<=3)for(const a of AISLES.values())if(a.id.replace('-','').startsWith(key)){res.push(T.aisle(a));if(res.length>=max)break}
    if(key.length>=3){let n=0;for(const o of LOCS)if(o.n.startsWith(key)){res.push(T.loc(o));if(++n>=max)break}}
  }
  const qi=q.replace(/^(IMPRIMANTE|IMP|PRINT)\s*/,'');const pr=[];for(const p of PRINTERS){const nm=strip(p.name);if(nm.includes(q)||(q.length>=2&&/^(IMP|PRINT)/.test(q)&&nm.replace('IMPRIMANTE ','').startsWith(qi)))pr.push(T.poi(p))}
  if(/^(IMP|PRINT)/.test(q))res.unshift(...pr);else res.push(...pr);
  for(const p of POIS)if(strip(p.name).includes(q)||strip(POI_TYPES[p.type]||'').includes(q))res.push(T.poi(p));
  return res.slice(0,max);
}
const parseOne=s=>search(s,1)[0]||null;

const cv=$('#map'),ctx=cv.getContext('2d');let base=null,dpr=1,vw=0,vh=0;
const view={s:3,x:0,y:0};let colors={};
function readColors(){const cs=getComputedStyle(document.documentElement);for(const k of['floor','rack','wall','quai','poi','sel','route','route-case','fg','muted','panel','bad','accent','bg','me','warn','good'])colors[k]=cs.getPropertyValue('--'+k).trim()}
function buildBase(){readColors();base=document.createElement('canvas');base.width=W;base.height=H;const b=base.getContext('2d');const img=b.createImageData(W,H);
  const hex=h=>{const c=document.createElement('canvas').getContext('2d');c.fillStyle=h;c.fillRect(0,0,1,1);return c.getImageData(0,0,1,1).data};
  const fl=hex(colors.floor),rk=hex(colors.rack),wl=hex(colors.wall),out=hex(colors.bg);
  // Visuel épuré : seuls les racks (1, et 4 affiché comme un rack) et les murs (2) sont dessinés.
  for(let i=0;i<W*H;i++){const c=G[i];const p=c===1||c===4?rk:c===2?wl:(REACH[i]||c===5)?fl:out;img.data.set([p[0],p[1],p[2],255],i*4)}
  b.putImageData(img,0,0);for(const q of QUAIS){b.fillStyle=colors.quai;b.fillRect(q.x,q.y,1,1)}}
function resize(){const r=cv.getBoundingClientRect();if(!r.width)return;dpr=window.devicePixelRatio||1;vw=r.width;vh=r.height;cv.width=Math.round(vw*dpr);cv.height=Math.round(vh*dpr);draw()}
let raf=0;function draw(){if(!raf)raf=requestAnimationFrame(render)}
const sx=x=>(x-view.x)*view.s, sy=y=>(y-view.y)*view.s;
function render(){raf=0;if(!base)return;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle=colors.bg;ctx.fillRect(0,0,vw,vh);
  ctx.imageSmoothingEnabled=false;ctx.drawImage(base,sx(0),sy(0),W*view.s,H*view.s);const s=view.s;
  ctx.textAlign='center';ctx.textBaseline='middle';
  drawZones(s);
  drawClosed(s);
  if(s>=2.5)drawArrows(s);
  if(s<5){ctx.font=`700 ${Math.max(18,s*9)}px "IBM Plex Sans",sans-serif`;for(const[z,o]of ZONES){const x=sx(o.sx/o.n+.5),y=sy(o.sy/o.n+.5);ctx.lineWidth=4;ctx.strokeStyle=colors.floor;ctx.strokeText(z,x,y);ctx.fillStyle=colors.fg;ctx.fillText(z,x,y)}}
  if(s>=3.5){ctx.font=`700 ${Math.min(15,Math.max(10,s*1.3))}px "IBM Plex Sans",sans-serif`;for(const a of AISLES.values()){const v=a.maxy-a.miny>=a.maxx-a.minx,ends=v?[[(a.minx+a.maxx)/2+.5,a.miny-.9],[(a.minx+a.maxx)/2+.5,a.maxy+1.9]]:[[a.minx-1.6,(a.miny+a.maxy)/2+.5],[a.maxx+2.6,(a.miny+a.maxy)/2+.5]];const lb=s>=5?a.id:a.id.split('-')[1];
    for(const[ex,ey]of ends){const x=sx(ex),y=sy(ey);if(x<-40||x>vw+40||y<-20||y>vh+20)continue;ctx.lineWidth=3;ctx.strokeStyle=colors.floor;ctx.strokeText(lb,x,y);ctx.fillStyle=colors.fg;ctx.fillText(lb,x,y)}}}
  if(s>=16){ctx.font=`600 ${Math.min(11,s*.38)}px "IBM Plex Mono",monospace`;ctx.fillStyle=colors.fg;const x0=Math.max(0,Math.floor(view.x)),y0=Math.max(0,Math.floor(view.y)),x1=Math.min(W,Math.ceil(view.x+vw/s)),y1=Math.min(H,Math.ceil(view.y+vh/s));
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const li=LOC_AT[y*W+x];if(li>=0)ctx.fillText(LOCS[li].pos,sx(x+.5),sy(y+.5))}}
  if(s>=7){ctx.font=`700 ${Math.min(12,s*.5)}px "IBM Plex Sans",sans-serif`;ctx.fillStyle=colors.quai;for(const q of QUAIS){const x=sx(q.x+.5),y=sy(q.y+.5);if(x<-20||x>vw+20||y<-20||y>vh+20)continue;ctx.fillText(q.id,x+(q.x>=W-2?-s*1.6:0),y+(q.x>=W-2?0:(q.y>100?s*1.2:-s*1.2)))}}
  for(const p of PRINTERS)pin(p.x,p.y,p.type==='imprimante'?colors.quai:p.type==='depalettiseur'?colors.good:colors.poi,p.short||shortOf(p));
  for(const p of POIS)pin(p.x,p.y,colors.poi,(POI_TYPES[p.type]||'?')[0]);
  drawReports();
  const paths=tour?tour.legs.map((l,i)=>({cells:l.cells,dim:i!==tour.cur})):(state.route?[{cells:state.route.cells}]:[]);
  for(const p of paths){if(p.cells.length<2)continue;const pts=simplify(p.cells);ctx.lineJoin='round';ctx.lineCap='round';ctx.beginPath();pts.forEach((c,k)=>{const x=sx(c%W+.5),y=sy(((c/W)|0)+.5);k?ctx.lineTo(x,y):ctx.moveTo(x,y)});
    ctx.globalAlpha=p.dim?.3:1;ctx.strokeStyle=colors['route-case'];ctx.lineWidth=Math.max(5,s*.9)+3;ctx.stroke();ctx.strokeStyle=colors.route;ctx.lineWidth=Math.max(4,s*.9);ctx.stroke();ctx.globalAlpha=1}
  // Case sélectionnée : exactement la taille d'un emplacement
  if(state.sel){const z=Math.max(s,5),X=sx(state.sel.x+.5)-z/2,Y=sy(state.sel.y+.5)-z/2;ctx.save();ctx.globalAlpha=.35;ctx.fillStyle=colors.sel;ctx.fillRect(X,Y,z,z);ctx.globalAlpha=1;ctx.strokeStyle=colors.sel;ctx.lineWidth=2;ctx.strokeRect(X,Y,z,z);ctx.restore()}
  if(tour){tour.stops.forEach((st,i)=>numPin(st.t.x,st.t.y,i+1,st.done,i===tour.cur));if(tour.end)pin(tour.end.x,tour.end.y,colors.bad,'F')}
  else if(state.to)pin(state.to.x,state.to.y,colors.bad,'');
  const f=tour?tour.from:state.from;if(f){const x=sx(f.x+.5),y=sy(f.y+.5);ctx.beginPath();ctx.arc(x,y,9,0,7);ctx.fillStyle=colors.panel;ctx.fill();ctx.lineWidth=4;ctx.strokeStyle=colors.route;ctx.stroke()}
  if(geo.pos){const x=sx(geo.pos.x+.5),y=sy(geo.pos.y+.5);ctx.beginPath();ctx.arc(x,y,Math.max(10,geo.pos.acc*s),0,7);ctx.globalAlpha=.15;ctx.fillStyle=colors.me;ctx.fill();ctx.globalAlpha=1;ctx.beginPath();ctx.arc(x,y,7,0,7);ctx.fillStyle=colors.me;ctx.fill();ctx.lineWidth=3;ctx.strokeStyle='#fff';ctx.stroke()}
}
/* Bâtiments : léger fond de couleur différent pour chacun, et nom du bâtiment dans le coin */
const ZTINT=['#2457c5','#1e7a45','#a86a00','#7a3fb8','#b8322a','#0f7c8a','#6b6f20','#9a4a7a'];let ZBOX=null;
function drawZones(s){if(!ZBOX){ZBOX=[];let i=0;for(const z of ZONES.keys()){let x0=1e9,y0=1e9,x1=-1,y1=-1;for(const a of AISLES.values())if(a.id[0]===z){x0=Math.min(x0,a.minx);y0=Math.min(y0,a.miny);x1=Math.max(x1,a.maxx);y1=Math.max(y1,a.maxy)}if(x1>=0)ZBOX.push({z,x0:x0-1,y0:y0-1,x1:x1+1,y1:y1+1,c:ZTINT[i++%ZTINT.length]})}}
  ctx.save();for(const b of ZBOX){const X=sx(b.x0),Y=sy(b.y0),Wd=(b.x1-b.x0+1)*s,Hd=(b.y1-b.y0+1)*s;if(X>vw||Y>vh||X+Wd<0||Y+Hd<0)continue;ctx.globalAlpha=.07;ctx.fillStyle=b.c;ctx.fillRect(X,Y,Wd,Hd);ctx.globalAlpha=.35;ctx.strokeStyle=b.c;ctx.lineWidth=1.5;ctx.strokeRect(X,Y,Wd,Hd);
    if(s>=5){ctx.globalAlpha=1;const t='Bât. '+b.z;ctx.font='700 12px "IBM Plex Sans",sans-serif';const w=ctx.measureText(t).width+12,tx=Math.max(X+4,4),ty=Math.max(Y+4,4);ctx.fillStyle=b.c;ctx.fillRect(tx,ty,w,20);ctx.fillStyle='#fff';ctx.textAlign='left';ctx.fillText(t,tx+6,ty+10.5);ctx.textAlign='center'}}ctx.restore()}
/* Flèches de sens de circulation, régulièrement espacées dans le couloir de chaque allée */
function drawArrows(s){const sz=Math.min(10,Math.max(4,s*.9)),step=Math.max(8,Math.round(60/s));ctx.save();ctx.fillStyle=colors.muted;ctx.globalAlpha=.75;
  for(const a of AISLES.values()){if(!a.dir||a.st==='fermee')continue;const v=a.dir<=2,sg=a.dir===1||a.dir===3?1:-1;const cx=(a.minx+a.maxx+1)/2,cy=(a.miny+a.maxy+1)/2;
    const L=v?a.maxy-a.miny:a.maxx-a.minx;for(let t=step/2;t<L;t+=step){const x=sx(v?cx:a.minx+t+.5),y=sy(v?a.miny+t+.5:cy);if(x<-20||x>vw+20||y<-20||y>vh+20)continue;
      ctx.save();ctx.translate(x,y);ctx.rotate(v?(sg>0?Math.PI/2:-Math.PI/2):(sg>0?0:Math.PI));ctx.beginPath();ctx.moveTo(sz,0);ctx.lineTo(-sz*.7,-sz*.75);ctx.lineTo(-sz*.3,0);ctx.lineTo(-sz*.7,sz*.75);ctx.closePath();ctx.fill();ctx.restore()}}
  ctx.restore()}
/* Allées fermées par un administrateur : couloir hachuré en rouge */
function drawClosed(s){for(const a of AISLES.values()){if(a.st!=='fermee'||!a.corr)continue;if(!a.cb){let x0=1e9,y0=1e9,x1=-1,y1=-1;for(const i of a.corr){const x=i%W,y=(i/W)|0;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}a.cb=[x0,y0,x1,y1]}
  const[x0,y0,x1,y1]=a.cb,X=sx(x0),Y=sy(y0),Wd=(x1-x0+1)*s,Hd=(y1-y0+1)*s;if(X>vw||Y>vh||X+Wd<0||Y+Hd<0)continue;
  ctx.save();ctx.globalAlpha=.45;ctx.fillStyle=colors.bad;ctx.fillRect(X,Y,Wd,Hd);ctx.globalAlpha=1;ctx.strokeStyle=colors.bad;ctx.lineWidth=2;ctx.strokeRect(X,Y,Wd,Hd);
  if(s>=3){ctx.translate(X+Wd/2,Y+Hd/2);if(Hd>Wd)ctx.rotate(-Math.PI/2);ctx.font=`800 ${Math.min(14,Math.max(9,s*1.1))}px "IBM Plex Sans",sans-serif`;ctx.fillStyle='#fff';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('FERMÉE',0,0)}ctx.restore()}}
function pin(cx,cy,col,letter){const x=sx(cx+.5),y=sy(cy+.5);ctx.save();ctx.translate(x,y);ctx.beginPath();ctx.moveTo(0,0);ctx.bezierCurveTo(-4,-8,-12,-13,-12,-22);ctx.arc(0,-22,12,Math.PI,0);ctx.bezierCurveTo(12,-13,4,-8,0,0);ctx.fillStyle=col;ctx.fill();ctx.lineWidth=2;ctx.strokeStyle=colors.panel;ctx.stroke();
  ctx.fillStyle='#fff';if(letter){ctx.font='700 13px "IBM Plex Sans",sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(letter,0,-22)}else{ctx.beginPath();ctx.arc(0,-22,4.5,0,7);ctx.fill()}ctx.restore()}
function numPin(cx,cy,n,done,cur){const x=sx(cx+.5),y=sy(cy+.5),r=cur?13:10;ctx.beginPath();ctx.arc(x,y,r,0,7);ctx.fillStyle=done?colors.muted:cur?colors.accent:colors.route;ctx.fill();ctx.lineWidth=2;ctx.strokeStyle=colors.panel;ctx.stroke();ctx.fillStyle=cur?'#1d1600':'#fff';ctx.font=`700 ${cur?13:11}px "IBM Plex Sans",sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(n,x,y+.5)}

function clampView(){const mw=vw/view.s,mh=vh/view.s;view.x=Math.min(Math.max(view.x,-mw*.6),W-mw*.4);view.y=Math.min(Math.max(view.y,-mh*.6),H-mh*.4)}
function zoomAt(f,px,py){const ns=Math.min(48,Math.max(.8,view.s*f));const cx=view.x+px/view.s,cy=view.y+py/view.s;view.s=ns;view.x=cx-px/ns;view.y=cy-py/ns;clampView();draw()}
function safeArea(){const c0=cv.getBoundingClientRect().top;const top=$('#searchcard').getBoundingClientRect().bottom-c0+10;const sh=$('#sheet .card');const bot=sh?sh.getBoundingClientRect().height+20:20;return{top,bot}}
function fit(x0,y0,x1,y1,maxS=12){const{top,bot}=safeArea();const pad=24,avH=Math.max(80,vh-top-bot),w=x1-x0+1,h=y1-y0+1;view.s=Math.min(maxS,Math.max(.8,Math.min((vw-pad*2)/w,(avH-pad)/h)));view.x=(x0+x1+1)/2-vw/view.s/2;view.y=(y0+y1+1)/2-(top+avH/2)/view.s;draw()}
const fitAll=()=>fit(0,0,W-1,H-1,20);
function fitCells(cells,extra=[]){let x0=1e9,y0=1e9,x1=-1,y1=-1;const add=(x,y)=>{x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)};cells.forEach(c=>add(c%W,(c/W)|0));extra.forEach(t=>t&&add(t.x,t.y));if(x1>=0)fit(x0,y0,x1,y1,10)}
$('#zfit').onclick=fitAll;
// Vue de départ : centrée sur ma position (GPS, sinon mon point de départ) plutôt que sur tout l'entrepôt
function focusMe(){const p=geo.pos||state.from;if(p){const R=13;fit(p.x-R,p.y-R,p.x+R,p.y+R,12)}else fitAll()}
cv.addEventListener('wheel',e=>{e.preventDefault();const r=cv.getBoundingClientRect();zoomAt(Math.exp(-e.deltaY*.0015),e.clientX-r.left,e.clientY-r.top)},{passive:false});
const ptrs=new Map();let drag=null,moved=0,pinch=null,repDrag=null;
const cellAt=(cx,cy)=>{const r=cv.getBoundingClientRect();return{x:Math.floor(view.x+(cx-r.left)/view.s),y:Math.floor(view.y+(cy-r.top)/view.s)}};
cv.addEventListener('pointerdown',e=>{cv.setPointerCapture(e.pointerId);ptrs.set(e.pointerId,{x:e.clientX,y:e.clientY});if(ptrs.size===1){moved=0;drag={x:e.clientX,y:e.clientY,vx:view.x,vy:view.y};const c=cellAt(e.clientX,e.clientY),rp=!state.pick&&repAt(c.x,c.y);repDrag=rp&&(rp.mine||isAdmin())?{r:rp,x0:rp.x,y0:rp.y}:null}else repDrag=null;if(ptrs.size===2){const[a,b]=[...ptrs.values()];pinch={d:Math.hypot(a.x-b.x,a.y-b.y),s:view.s};moved=99}$('#to').blur()});
cv.addEventListener('pointermove',e=>{if(!ptrs.has(e.pointerId))return;ptrs.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(ptrs.size===2&&pinch){const[a,b]=[...ptrs.values()];const r=cv.getBoundingClientRect();zoomAt(pinch.s*Math.hypot(a.x-b.x,a.y-b.y)/pinch.d/view.s,(a.x+b.x)/2-r.left,(a.y+b.y)/2-r.top);return}
  if(drag&&ptrs.size===1){const dx=e.clientX-drag.x,dy=e.clientY-drag.y;moved=Math.max(moved,Math.abs(dx)+Math.abs(dy));
    if(repDrag&&moved>6){const c=cellAt(e.clientX,e.clientY-28);if(c.x>=0&&c.y>=0&&c.x<W&&c.y<H&&(c.x!==repDrag.r.x||c.y!==repDrag.r.y)){repDrag.r.x=c.x;repDrag.r.y=c.y;draw()}return}
    if(moved>6){view.x=drag.vx-dx/view.s;view.y=drag.vy-dy/view.s;clampView();draw()}}});
const up=e=>{if(repDrag&&ptrs.size===1&&ptrs.has(e.pointerId)){const d=repDrag;repDrag=null;if(moved>6){ptrs.delete(e.pointerId);drag=null;if(e.type==='pointerup'&&(d.r.x!==d.x0||d.r.y!==d.y0))repMove(d.r);else{d.r.x=d.x0;d.r.y=d.y0;draw()}return}}
  const was=ptrs.has(e.pointerId);ptrs.delete(e.pointerId);if(ptrs.size<2)pinch=null;if(ptrs.size===1){const[p]=[...ptrs.values()];drag={x:p.x,y:p.y,vx:view.x,vy:view.y}}
  if(was&&ptrs.size===0&&moved<=6&&e.type==='pointerup'){const r=cv.getBoundingClientRect();onMapTap(Math.floor(view.x+(e.clientX-r.left)/view.s),Math.floor(view.y+(e.clientY-r.top)/view.s))}if(ptrs.size===0)drag=null};
cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);

const state={from:null,to:null,route:null,sel:null,pick:null,sheet:null};
let tour=null;
function setHint(t){$('#hint').hidden=!t;$('#hint').textContent=t||''}
function onMapTap(x,y){if(x<0||y<0||x>=W||y>=H)return;
  if(state.pick==='from'){const t=targetAt(x,y)||T.cell(x,y);state.pick=null;setHint('');state.sheet=null;setFrom(t,true);return}
  if(state.pick==='poi'){state.pick=null;setHint('');openPoiSheet(x,y);return}
  if(state.pick==='pmove'){state.pick=null;setHint('');Object.assign(PE,{x,y});state.sel={x,y};state.sheet='pedit';renderSheet();draw();return}
  if(state.pick==='rep'){state.pick=null;setHint('');repDraft.at=targetAt(x,y)||T.cell(x,y,nearLabel(x,y));if(repDraft.type){repSend();return}state.sel=repDraft.at;state.sheet='repNew';renderSheet();draw();return}
  if(tour)return;
  const rp=repAt(x,y);if(rp){if(rp.mine){repCancel(rp);return}state.repSel=rp.id;state.sel=null;state.sheet='rep';renderSheet();draw();return}
  const t=targetAt(x,y);state.sel=t;state.sheet=t?'sel':null;renderSheet();draw()}
function targetAt(x,y){if(x>=0&&y>=0&&x<W&&y<H&&LOC_AT[y*W+x]>=0)return T.loc(LOCS[LOC_AT[y*W+x]]);for(let r=0;r<=1;r++)for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){const a=x+dx,b=y+dy;if(a<0||b<0||a>=W||b>=H)continue;const p=POIS.find(p=>p.x===a&&p.y===b)||PRINTERS.find(p=>Math.abs(p.x-a)<=1&&Math.abs(p.y-b)<=1);if(p)return T.poi(p);const q=QUAIS.find(q=>q.x===a&&q.y===b);if(q)return T.quai(q)}return null}
function setFrom(t,byUser){state.from=t;$('#fromLbl').textContent=t.label;store.set('from',{kind:t.kind,ref:t.ref,x:t.x,y:t.y,label:t.label});if(byUser)geo.onManual(t);computeRoute()}
function setTo(t){state.to=t;$('#to').value=t?t.label:'';state.sel=null;state.sheet=null;computeRoute(true)}
function computeRoute(fitIt){state.route=null;if(state.from&&state.to&&!tour)state.route=route(state.from,state.to);routeAlert();renderSheet();if(fitIt&&state.route)requestAnimationFrame(()=>fitCells(state.route.cells,[state.from,state.to]));draw()}
function fmtTime(m){const sec=Math.round(m*CELL_M/SPEED);if(sec<60)return Math.max(5,Math.round(sec/5)*5)+' s';return Math.round(sec/60)+' min'}
const aisleOfT=t=>t&&(t.kind==='aisle'?t.ref:t.kind==='loc'?t.ref.split('-').slice(0,2).join('-'):null);
function aisleChip(id){const a=AISLES.get(id);if(!a||!a.st||a.st==='normal')return'';const o=AOV[id]||{};return`<span class="chip" style="color:var(--bad);border-color:var(--bad)">${a.st==='fermee'?'Allée fermée':a.st==='inverse'?'Sens inversé':'Sans sens imposé'}${o.note?' · '+esc(o.note):''}</span>`}
function details(t){if(t.kind==='aisle')return aisleChip(t.ref);if(t.kind!=='loc')return'';const[z,a,p]=t.ref.split('-');return`<span class="chip">Zone ${esc(z)}</span><span class="chip">Allée ${esc(z+'-'+a)}</span><span class="chip">Position ${esc(p)}</span>${t.dyn?'<span class="chip dyn">Dynamique</span>':''}${aisleChip(z+'-'+a)}`}

function renderSheet(){const el=$('#sheet');let h='';
  if(state.sheet==='where'){h=`<div class="card"><div class="lbl">Où suis-je ?</div><div class="field"><input class="inp" id="whereIn" autocomplete="off" placeholder="Emplacement devant toi, ex. B-07-012"><ul class="results" id="whereRes" hidden></ul></div>
    <div class="btnrow"><button class="btn blue" id="whereGps">Utiliser le GPS</button><button class="btn" id="whereTap">Toucher le plan</button></div><div class="btnrow"><button class="btn" id="whereStart">Zone de départ</button><button class="btn" id="whereClose">Fermer</button></div><p class="note" id="whereMsg">${esc(geo.status())}</p></div>`}
  else if(state.sheet==='poi'){h=poiSheetHtml}
  else if(state.sheet==='repNew'||state.sheet==='rep'||state.sheet==='repList'){h=repSheetHtml()}
  else if(state.sheet==='pedit'){h=pEditHtml()}
  else if(state.sheet==='aisle'&&AE){h=aisleEditHtml()}
  else if(state.sheet==='msg'){h=`<div class="card"><p class="note" style="font-size:15px">${esc(state.msg||'')}</p><div class="btnrow"><button class="btn" id="msgClose">Fermer</button></div></div>`}
  else if(tour){const st=tour.stops[tour.cur];const done=tour.stops.filter(s=>s.done).length;const leg=tour.legs[tour.cur];
    if(st)h=`<div class="card"><div class="lbl">Tournée · arrêt ${tour.cur+1} sur ${tour.stops.length}</div><div class="rhead"><span class="big code" style="font-size:30px">${esc(st.t.label)}</span><span class="small">${leg?fmtTime(leg.len)+' · '+Math.round(leg.len)+' m':''}</span></div><div class="chips">${details(st.t)}</div><div class="btnrow"><button class="btn primary" id="stopDone">Pris, arrêt suivant</button></div><div class="btnrow"><button class="btn" id="tourList">Liste (${done}/${tour.stops.length})</button><button class="btn" id="tourQuit">Arrêter</button></div><div id="tourListBox" hidden></div></div>`;
    else h=`<div class="card"><div class="lbl">Tournée terminée</div><div class="rhead"><span class="big">${tour.stops.length} arrêts faits</span></div>${tour.end?`<div class="small">Dernier trajet vers <b>${esc(tour.end.label)}</b> affiché.</div>`:''}<div class="btnrow"><button class="btn primary" id="tourQuit">Fermer la tournée</button></div></div>`}
  else if(state.sheet==='sel'&&state.sel){const t=state.sel;h=`<div class="card"><div><span class="badge ${t.kind}">${BADGE[t.kind]}</span> <span class="code" style="font-size:18px">${esc(t.label)}</span></div><div class="chips">${details(t)}</div><div class="btnrow"><button class="btn primary" id="selTo">Y aller</button><button class="btn" id="selFrom">Je suis ici</button></div>${t.kind==='quai'?nearHtml(t):''}<button class="btn" id="selRep">Signaler un problème ici</button>${isAdmin()?`<button class="btn" id="selAdm">${t.kind==='poi'&&PRINTERS.some(p=>p.id===t.ref)?'Modifier ce repère (admin)':'Ajouter un repère commun ici (admin)'}</button>`:''}${isAdmin()&&aisleOfT(t)&&(AISLES.get(aisleOfT(t))||{}).corr?`<button class="btn" id="selAisle">Fermer l'allée / changer le sens de ${esc(aisleOfT(t))} (admin)</button>`:''}</div>`}
  else if(state.to){const r=state.route;h=r?`<div class="card"><div class="rhead"><span class="big">${fmtTime(r.len)}</span><span class="small">${Math.round(r.len*CELL_M)} m à pied</span></div><div><span class="badge ${state.to.kind}">${BADGE[state.to.kind]}</span> <span class="code" style="font-size:18px">${esc(state.to.label)}</span></div><div class="chips">${details(state.to)}</div>${alertHtml()}${state.to.kind==='quai'?nearHtml(state.to):''}<div class="btnrow"><button class="btn primary" id="arrived">Je suis arrivé</button><button class="btn" id="routeClose" style="flex:0 0 auto">Fermer</button></div></div>`:`<div class="card"><b>Pas d'itinéraire trouvé.</b><span class="small">Indique où tu es avec « Où suis-je ? ».</span></div>`}
  el.innerHTML=h;wireSheet();requestAnimationFrame(()=>{const c=$('#sheet .card'),b=(c?c.getBoundingClientRect().height+20:12)+'px';$('#fab').style.bottom=b;$('#syncPill').style.bottom=b})}
function wireSheet(){const on=(id,f)=>{const b=document.getElementById(id);if(b)b.onclick=f};
  on('arrived',()=>{const t=state.to;state.to=null;$('#to').value='';state.sheet=null;setFrom(t,true)});
  on('msgClose',()=>{state.sheet=null;renderSheet()});
  on('routeClose',()=>{state.to=null;$('#to').value='';state.sheet=null;computeRoute()});
  on('selTo',()=>setTo(state.sel));on('selFrom',()=>{const t=state.sel;state.sel=null;state.sheet=null;setFrom(t,true)});
  on('stopDone',()=>{tour.stops[tour.cur].done=true;tour.cur=tour.stops.findIndex(s=>!s.done);if(tour.cur<0)tour.cur=tour.stops.length;renderSheet();const leg=tour.legs[tour.cur];if(leg&&leg.cells.length)requestAnimationFrame(()=>fitCells(leg.cells));draw()});
  on('tourQuit',()=>{const last=tour.stops.filter(s=>s.done).pop();tour=null;state.sheet=null;if(last)setFrom(last.t,false);else{renderSheet();draw()}});
  on('tourList',()=>{const b=$('#tourListBox');b.hidden=!b.hidden;if(b.hidden)return;b.innerHTML=`<ol class="stops">${tour.stops.map((s,i)=>`<li class="${s.done?'done':''} ${i===tour.cur?'cur':''}"><span class="n">${i+1}</span><span class="grow code">${esc(s.t.label)}</span><button class="linkbtn" data-i="${i}">${s.done?'Annuler':'Fait'}</button></li>`).join('')}</ol>`;
    b.querySelectorAll('[data-i]').forEach(x=>x.onclick=()=>{const i=+x.dataset.i;tour.stops[i].done=!tour.stops[i].done;tour.cur=tour.stops.findIndex(s=>!s.done);if(tour.cur<0)tour.cur=tour.stops.length;renderSheet();const tl=$('#tourList');if(tl)tl.click();draw()})});
  on('whereGps',()=>geo.locate());on('whereTap',()=>{state.pick='from';state.sheet=null;renderSheet();setHint('Touche l\'endroit où tu es')});
  on('whereStart',()=>{state.sheet=null;setFrom(T.start(),false)});on('whereClose',()=>{state.sheet=null;renderSheet()});
  if($('#whereIn'))auto($('#whereIn'),$('#whereRes'),t=>{state.sheet=null;setFrom(t,true)});
  on('selRep',()=>repOpen(state.sel));wireRep(on);
  on('selAdm',()=>{const t=state.sel,p=t.kind==='poi'&&PRINTERS.find(p=>p.id===t.ref);pEditOpen(p?{id:p.id,type:p.type,name:p.name,sub:p.sub||'',x:p.x,y:p.y,isNew:false}:{id:null,type:'filmeuse',name:'',sub:'',x:t.x,y:t.y,isNew:true})});wirePEdit(on);
  on('selAisle',()=>aisleEditOpen(aisleOfT(state.sel)));wireAisle(on);
  document.querySelectorAll('[data-ngo]').forEach(b=>b.onclick=()=>{const n=NEAR_LAST[+b.dataset.ngo];if(n){tour=null;setTo(n.t)}});
  on('poiSave',savePoiFromSheet);on('poiCancel',()=>{state.sheet=null;state.sel=null;renderSheet();draw()});
  if($('#poiType')){const sync=()=>{if(!$('#poiName').dataset.t)$('#poiName').value=POI_TYPES[$('#poiType').value]};sync();$('#poiType').onchange=sync;$('#poiName').oninput=()=>$('#poiName').dataset.t=1}
}

function auto(inp,list,onPick,empty){let items=[],idx=-1;
  const showL=()=>{list.innerHTML=items.map((t,i)=>`<li data-i="${i}" aria-selected="${i===idx}"><span class="badge ${t.kind}">${BADGE[t.kind]}</span><span style="min-width:0"><span class="code">${esc(t.label)}</span><br><span class="small">${esc(t.sub||'')}</span></span></li>`).join('');list.hidden=!items.length};
  inp.addEventListener('input',()=>{items=search(inp.value);idx=items.length?0:-1;showL()});
  inp.addEventListener('focus',()=>{if(inp.value){inp.select();items=search(inp.value);idx=0;showL()}else if(empty){items=empty();idx=-1;showL()}});
  inp.addEventListener('keydown',e=>{if(e.key==='ArrowDown'){idx=Math.min(items.length-1,idx+1);showL();e.preventDefault()}else if(e.key==='ArrowUp'){idx=Math.max(0,idx-1);showL();e.preventDefault()}else if(e.key==='Enter'){if(items[idx])pick(items[idx]);e.preventDefault()}else if(e.key==='Escape')list.hidden=true});
  inp.addEventListener('blur',()=>setTimeout(()=>list.hidden=true,180));
  list.addEventListener('pointerdown',e=>{const li=e.target.closest('li');if(li){e.preventDefault();pick(items[+li.dataset.i])}});
  function pick(t){list.hidden=true;inp.blur();onPick(t)}}
auto($('#to'),$('#toRes'),t=>{if(t.kind==='near')return goNearest(t.near);tour=null;setTo(t)},()=>['imprimante','filmeuse','depalettiseur'].map(T.near));
/* Aller à l'imprimante / la filmeuse la plus proche (distance réelle à pied depuis le départ) */
function nearest(type){const all=PRINTERS.filter(p=>p.type===type).concat(POIS.filter(p=>p.type===type));const c=all.filter(p=>!hsNear(p,type));if(!c.length&&all.length)return null;if(!c.length)return null;const src=cellOf(state.from||T.start());if(src<0)return null;const{dist}=dijkstra(src,null);let best=null,bd=Infinity;for(const p of c){const t=T.poi(p);for(const g of goalsOf(t))if(dist[g]<bd){bd=dist[g];best=t}}return best}
function goNearest(type){const t=nearest(type);if(!t){state.to=null;state.sheet='msg';state.msg='Aucun(e) '+POI_TYPES[type].toLowerCase()+' disponible sur le plan.';renderSheet();return}tour=null;setTo(t)}
$('#whereBtn').onclick=()=>{state.sheet='where';renderSheet();setTimeout(()=>{const w=$('#whereIn');if(w)w.focus()},60)};

/* Géolocalisation : le GPS donne latitude/longitude. Pour la placer sur le plan, l'appli apprend
   la correspondance à chaque fois que tu indiques où tu es pendant que le GPS répond.
   Dès 2 points éloignés, ta position GPS s'affiche en direct (point bleu). */
const geo={pos:null,last:null,watch:null,calib:store.get('calib',[]),msg:'',model:null,
  status(){if(this.msg)return this.msg;return this.calib.length>=2?'GPS calé sur le plan ('+this.calib.length+' points).':'Tape l\'emplacement devant toi.'},
  setMsg(m){this.msg=m;const e=$('#whereMsg');if(e)e.textContent=m},
  locate(quiet){if(!navigator.geolocation){if(quiet)return;this.setMsg('Le GPS n\'est pas disponible sur cet appareil. Tape l\'emplacement devant toi.');return}
    this.setMsg('Recherche du signal GPS…');$('#locBtn').classList.add('on');
    if(this.watch==null)try{this.watch=navigator.geolocation.watchPosition(p=>this.onPos(p),e=>this.onErr(e),{enableHighAccuracy:true,maximumAge:3000,timeout:15000})}catch(e){this.onErr(e)}},
  stop(){try{if(this.watch!=null)navigator.geolocation.clearWatch(this.watch)}catch(e){}this.watch=null;this.pos=null;$('#locBtn').classList.remove('on');draw()},
  onErr(e){this.stop();this.setMsg(e&&e.code===1?'Position refusée sur cette page. Tape l\'emplacement devant toi.':'Pas de signal GPS ici (fréquent en intérieur). Tape l\'emplacement devant toi.')},
  onPos(p){this.last={lat:p.coords.latitude,lon:p.coords.longitude,acc:p.coords.accuracy,t:Date.now()};const xy=this.toPlan(this.last);
    if(xy){this.pos={x:xy[0],y:xy[1],acc:this.last.acc};this.setMsg('Position GPS à ±'+Math.round(this.last.acc)+' m.');if(!this.centered&&curView==='Plan'&&!state.to&&!tour){this.centered=true;requestAnimationFrame(focusMe)}const c=goalsAround(Math.round(xy[0]),Math.round(xy[1]));if(c.size&&!state.pick){const j=[...c][0];state.from=T.cell(j%W,(j/W)|0,'Ma position GPS');$('#fromLbl').textContent='Ma position GPS (±'+Math.round(this.last.acc)+' m)';if(!tour)computeRoute()}draw()}
    else this.setMsg('GPS reçu (±'+Math.round(this.last.acc)+' m) mais pas encore calé sur le plan. Indique où tu es pour le caler.')},
  onManual(t){if(!this.last||Date.now()-this.last.t>20000||this.last.acc>30)return;this.calib=this.calib.filter(c=>Math.hypot(c.x-t.x,c.y-t.y)>8);this.calib.push({lat:this.last.lat,lon:this.last.lon,x:t.x,y:t.y});this.calib=this.calib.slice(-12);store.set('calib',this.calib);this.model=null},
  fitModel(){const c=this.calib;if(c.length<2)return null;const lat0=c[0].lat,lon0=c[0].lon,k=Math.cos(lat0*Math.PI/180);
    const w=c.map(p=>[(p.lon-lon0)*k*111320,(p.lat-lat0)*110540]),z=c.map(p=>[p.x,p.y]);const n=c.length;
    const wm=[w.reduce((s,a)=>s+a[0],0)/n,w.reduce((s,a)=>s+a[1],0)/n],zm=[z.reduce((s,a)=>s+a[0],0)/n,z.reduce((s,a)=>s+a[1],0)/n];
    let nr=0,ni=0,d=0,spread=0;for(let i=0;i<n;i++){const wr=w[i][0]-wm[0],wi=w[i][1]-wm[1],zr=z[i][0]-zm[0],zi=z[i][1]-zm[1];nr+=zr*wr+zi*wi;ni+=zi*wr-zr*wi;d+=wr*wr+wi*wi;spread=Math.max(spread,Math.hypot(zr,zi))}
    if(d<1||spread<7)return null;return{lat0,lon0,k,a:[nr/d,ni/d],wm,zm}},
  toPlan(g){if(!this.model)this.model=this.fitModel();const m=this.model;if(!m)return null;const wr=(g.lon-m.lon0)*m.k*111320-m.wm[0],wi=(g.lat-m.lat0)*110540-m.wm[1];return[m.a[0]*wr-m.a[1]*wi+m.zm[0],m.a[0]*wi+m.a[1]*wr+m.zm[1]]}
};
$('#locBtn').onclick=()=>{if(geo.watch!=null){geo.stop();return}state.sheet='where';renderSheet();geo.locate()};


let poiSheetHtml='',poiXY=null;
function savePois(){store.set('pois',POIS);renderPois();draw();if(window.acct)acct.dirty()}
function renderPois(){$('#poiList').innerHTML=POIS.length?POIS.map(p=>`<li><span class="badge poi">${esc((POI_TYPES[p.type]||'Repère').split(' ')[0])}</span><span class="grow">${esc(p.name)}</span><button class="linkbtn" data-go="${esc(p.id)}">Y aller</button><button class="linkbtn" style="color:var(--bad)" data-del="${esc(p.id)}">Suppr.</button></li>`).join(''):'<li class="small">Aucun repère pour l\'instant.</li>';
  $('#poiList').querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{POIS=POIS.filter(p=>p.id!==b.dataset.del);savePois()});
  $('#poiList').querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>{const p=POIS.find(p=>p.id===b.dataset.go);tour=null;show('Plan');setTo(T.poi(p))})}
$('#poiAdd').onclick=()=>{show('Plan');tour=null;state.sheet=null;renderSheet();state.pick='poi';setHint('Touche le plan à l\'endroit du repère')};
function openPoiSheet(x,y){poiXY=[x,y];state.sel={x,y};poiSheetHtml=`<div class="card"><div class="lbl">Nouveau repère</div><select class="inp" id="poiType">${Object.entries(POI_TYPES).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join('')}</select><input class="inp" id="poiName" placeholder="Nom, ex. Imprimante zone C"><div class="btnrow"><button class="btn primary" id="poiSave">Enregistrer</button><button class="btn" id="poiCancel">Annuler</button></div></div>`;state.sheet='poi';renderSheet();draw()}
function savePoiFromSheet(){const[x,y]=poiXY;POIS.push({id:'p'+Date.now().toString(36),type:$('#poiType').value,name:$('#poiName').value.trim()||POI_TYPES[$('#poiType').value],x,y});state.sheet=null;state.sel=null;savePois();renderSheet()}
$('#poiCopy').onclick=async()=>{const txt=JSON.stringify(POIS.map(({type,name,x,y})=>({type,name,x,y})));try{await navigator.clipboard.writeText(txt);$('#poiMsg').textContent='Liste copiée. Envoie-la pour l\'ajouter au plan de tout le monde.'}catch(e){$('#poiImport').hidden=false;$('#poiImportTxt').value=txt;$('#poiImportTxt').select();$('#poiMsg').textContent='Copie automatique impossible : le texte est sélectionné ci-dessus.'}};
$('#poiImportBtn').onclick=()=>{$('#poiImport').hidden=!$('#poiImport').hidden};
$('#poiImportGo').onclick=()=>{try{const a=JSON.parse($('#poiImportTxt').value);let n=0;for(const p of a)if(Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.name){POIS.push({id:'p'+Date.now().toString(36)+n,type:POI_TYPES[p.type]?p.type:'autre',name:String(p.name),x:p.x|0,y:p.y|0});n++}savePois();$('#poiMsg').textContent=n+' repère(s) importé(s).';$('#poiImport').hidden=true}catch(e){$('#poiMsg').textContent='Ce texte n\'est pas une liste de repères valide.'}};

/* Production et profil : mêmes calculs que l'outil Quota colis.
   Heures équivalentes d'une mission = colis / quota du type. Objectif du jour = heures travaillées. */
const FM=[['hyper','Hyper'],['market','Market'],['proxi','Proxi'],['carton','Carton'],['cash','Cash']];
const DJ=['Lun','Mar','Mer','Jeu','Ven','Sam'];
let S=store.get('quota',null)||{set:{h:7,d:5,pause:30,prime:131.59,rate:{hyper:135,market:111,proxi:85,carton:20,cash:110}},data:{},hrs:{},plan:{},fmt:'hyper'};
S.hrs=S.hrs||{};S.plan=S.plan||{};S.ot=S.ot||{};S.data=S.data||{};S.fmt=S.fmt||'hyper';
let TM=store.get('timer',null);
// Quiz (score synchronisé avec le compte), FAQ et annonces des administrateurs (récupérées avec les signalements)
let QZ=store.get('quiz2',null)||{byId:{},at:0};
// Réglages communs (quotas, prime, heures) : fixés par les administrateurs, appliqués à tout le monde
let GSET=store.get('gset',null);
function applyGset(){if(!GSET)return;const s=S.set;['h','d','pause','prime'].forEach(k=>{if(GSET[k]!=null)s[k]=GSET[k]});FM.forEach(([k])=>{if(GSET[k]>0)s.rate[k]=GSET[k]})}
applyGset();
let setT=0;
function settingsPush(){if(!isAdmin())return;clearTimeout(setT);setT=setTimeout(()=>{const s=S.set,set={h:s.h,d:s.d,pause:s.pause,prime:s.prime};FM.forEach(([k])=>set[k]=s.rate[k]);
  REP.pend=REP.pend.filter(o=>o.action!=='settings_set');REP.pend.push({action:'settings_set',set});GSET=set;store.set('gset',GSET);repSave();flash('Réglages enregistrés pour tous.');repFlush()},1200)}
let FAQL=store.get('faq',[]),ANNL=store.get('ann',[]),ANNREAD=store.get('annlu',[]);
const saveS=()=>{store.set('quota',S);if(window.acct)acct.dirty()},saveT=()=>store.set('timer',TM);
const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const monday=d=>{const x=new Date(d.getFullYear(),d.getMonth(),d.getDate());x.setDate(x.getDate()-((x.getDay()+6)%7));return x};
const todayK=()=>workDayK();
const f2=x=>x.toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2});
const f0=x=>Math.round(x).toLocaleString('fr-FR');
const fd=m=>{m=Math.max(1,Math.round(m));if(m<60)return m+' min';const h=Math.floor(m/60),r=m%60;return r?h+' h '+String(r).padStart(2,'0'):h+' h'};
const pad=n=>String(n).padStart(2,'0');
const fh=m=>Math.floor(m/60)+'h'+pad(m%60);
const fc=s=>{const neg=s<0,a=Math.abs(s),h=Math.floor(a/3600),m=Math.floor(a%3600/60);return(neg?'+':'')+(h?h+':'+pad(m):m)+':'+pad(a%60)};
const nameOf=f=>f==='autre'?'Autre':(FM.find(m=>m[0]===f)||['',f])[1];
const hOf=x=>x.f==='autre'?(x.min||0)/60:x.n/S.set.rate[x.f];
const mLabel=x=>x.f==='autre'?esc(x.label||'Autre')+(x.start?' · '+x.start+'–'+x.end:'')+' · '+fd(x.min||1):nameOf(x.f)+' '+f0(x.n)+' · '+fd(x.n/S.set.rate[x.f]*60);
const dh=k=>{const x=S.hrs[k];return x>0?x:S.set.h};
function calc(k){const e=S.data[k]||[];let h=0,c=0;e.forEach(x=>{h+=hOf(x);if(x.f!=='autre')c+=x.n});return{h,c,e}}

/* --- Onglet Prod : type + colis + chrono --- */
function renderTypes(){$('#types').innerHTML=FM.map(([k,n])=>`<button aria-pressed="${S.fmt===k}" data-f="${k}">${n}<small>${S.set.rate[k]} colis/h</small></button>`).join('')+`<button aria-pressed="${S.fmt==='autre'}" data-f="autre">Annexe<small>tâche hors quota</small></button>`;$('#types').querySelectorAll('button').forEach(b=>b.onclick=()=>{S.fmt=b.dataset.f;saveS();renderTypes();planned()})}
function planned(){const au=S.fmt==='autre';$('#autreF').hidden=!au;$('#colisF').hidden=au;if(au){$('#annexStart').textContent=hm(new Date());$('#planned').innerHTML='&nbsp;';$('#startBtn').disabled=!annexLabel();return}const n=parseInt($('#nColis').value,10);$('#planned').innerHTML=n>0?`Temps prévu : <b>${fd(n/S.set.rate[S.fmt]*60)}</b>`:'&nbsp;';$('#startBtn').disabled=!(n>0)}
$('#nColis').addEventListener('input',planned);$('#autreLbl').addEventListener('input',planned);$('#autreLbl').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('#startBtn').click()}});
$('#nColis').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('#startBtn').click()}});
let AC=null,WL=null;
$('#startBtn').onclick=()=>{if(S.fmt==='autre'){const l=annexLabel();if(!l||TM)return;TM={f:'autre',label:l,up:true,start:Date.now(),acc:0,run:true};saveT();$('#autreLbl').value='';$('#autreLbl').hidden=true;$('#autreSel').value='';$('#autreLbl').blur();renderProd();return}const n=parseInt($('#nColis').value,10);if(!(n>0)){$('#nColis').focus();return}if(TM)return;
  try{AC=AC||new(window.AudioContext||window.webkitAudioContext)();AC.resume()}catch(e){}
  const s=Math.max(1,Math.round(n/S.set.rate[S.fmt]*3600)),id='m'+Date.now().toString(36);TM={n,f:S.fmt,total:s,end:Date.now()+s*1000,run:true,beeped:false,id,k:todayK()};
  (S.data[todayK()]=S.data[todayK()]||[]).push({f:S.fmt,n,id});saveS();saveT();$('#nColis').value='';$('#nColis').blur();planned();renderProd()};
const tLeft=()=>!TM?0:TM.up?Math.round((TM.acc+(TM.run?Date.now()-TM.start:0))/1000):TM.run?Math.round((TM.end-Date.now())/1000):TM.left;
function renderTimer(){const box=$('#timerBox');$('#prodStart').hidden=!!TM;if(!TM){box.innerHTML='';wake(false);return}const l=tLeft();
  if(TM.up){const st=new Date(TM.t0||TM.start);TM.t0=TM.t0||TM.start;
    box.innerHTML=`<div class="card tcard"><div class="tinfo">Tâche annexe · ${esc(TM.label)}</div><div class="small" style="text-align:center">Commencée à <b>${hm(st)}</b></div><div class="timer huge" id="tm">${fc(l)}</div>
      <div class="hrow"><label for="tEnd"><b>Heure de fin</b></label><div style="display:flex;gap:6px"><input class="inp" id="tEnd" type="time" value="${TM.endV||''}" style="width:130px"><button class="btn" id="tNow" style="padding:8px 10px">Maintenant</button></div></div>
      <p class="note" id="tMsg"></p><div class="btnrow"><button class="btn" id="tCancel">Annuler la tâche</button><button class="btn primary" id="tStop">Valider la fin</button></div></div>`;
    $('#tEnd').onchange=e=>{TM.endV=e.target.value;saveT()};$('#tNow').onclick=()=>{$('#tEnd').value=hm(new Date());TM.endV=$('#tEnd').value;saveT()};
    $('#tCancel').onclick=()=>{if($('#tCancel').dataset.ask){TM=null;saveT();renderProd()}else{$('#tCancel').dataset.ask=1;$('#tCancel').textContent='Confirmer l\'annulation'}};
    $('#tStop').onclick=()=>{const v=$('#tEnd').value;if(!/^\d{1,2}:\d{2}$/.test(v)){$('#tMsg').textContent='Renseigne l\'heure de fin (ou appuie sur « Maintenant »).';$('#tEnd').focus();return}
      const[hh,mm]=v.split(':').map(Number),end=new Date(st);end.setHours(hh,mm,0,0);if(end<=st)end.setDate(end.getDate()+1);const min=Math.round((end-st)/60000);
      if(min<1||min>16*60){$('#tMsg').textContent='Heure de fin incohérente avec le début ('+hm(st)+').';return}
      const k=iso(st);(S.data[k]=S.data[k]||[]).push({f:'autre',label:TM.label,min,start:hm(st),end:v});TM=null;saveS();saveT();renderProd()};wake(false);return}
  box.innerHTML=`<div class="card tcard${l<=0?' late':''}"><div class="tinfo">${nameOf(TM.f)} · ${f0(TM.n)} colis</div><div class="small" style="text-align:center">Temps prévu ${fd(TM.total/60)}</div><div class="timer huge${l<=0?' over':''}" id="tm">${fc(l)}</div><div class="small" style="text-align:center" id="tl">${l<=0?'Temps dépassé':TM.run?'Temps restant':'En pause'}</div><div class="btnrow"><button class="btn" id="tPause">${TM.run?'Pause':'Reprendre'}</button><button class="btn primary" id="tStop">Mission finie</button></div><button class="btn" id="tCancel" style="color:var(--bad)">Annuler la mission</button></div>`;
  $('#tPause').onclick=()=>{if(TM.run){TM.left=tLeft();TM.run=false}else{TM.end=Date.now()+TM.left*1000;TM.run=true}saveT();renderTimer()};
  $('#tStop').onclick=()=>{TM=null;saveT();renderProd()};
  // Annuler : la mission est retirée de la journée (ses colis ne comptent plus). Deux appuis pour éviter une erreur.
  $('#tCancel').onclick=()=>{const b=$('#tCancel');if(!b.dataset.ask){b.dataset.ask=1;b.textContent='Confirmer : retirer les '+f0(TM.n)+' colis de la journée';return}
    const k=TM.k||todayK(),e=S.data[k]||[];let i=TM.id?e.findIndex(x=>x.id===TM.id):-1;
    if(i<0)for(let j=e.length-1;j>=0;j--)if(e[j].f===TM.f&&e[j].n===TM.n){i=j;break}
    if(i>=0){e.splice(i,1);saveS()}TM=null;saveT();renderProd()};wake(TM.run)}
function wake(on){try{if(on&&!WL&&navigator.wakeLock)navigator.wakeLock.request('screen').then(x=>{WL=x;x.addEventListener('release',()=>WL=null)}).catch(()=>{});else if(!on&&WL){WL.release();WL=null}}catch(e){}}
function beep(){try{navigator.vibrate&&navigator.vibrate([300,150,300,150,300])}catch(e){}try{AC=AC||new(window.AudioContext||window.webkitAudioContext)();const o=AC.createOscillator(),g=AC.createGain();o.connect(g);g.connect(AC.destination);o.frequency.value=880;g.gain.value=.2;o.start();o.stop(AC.currentTime+.6)}catch(e){}}
setInterval(()=>{if(!TM)return;const l=tLeft();if(TM.up){const e=$('#tm');if(e)e.textContent=fc(l);return}if(l<=0&&TM.run&&!TM.beeped){TM.beeped=true;saveT();beep();if(curView==='Prod')renderTimer()}const e=$('#tm');if(e){e.textContent=fc(l);e.classList.toggle('over',l<=0);$('#tl').textContent=l<=0?'Temps dépassé':TM.run?'Temps restant':'En pause'}},1000);
function renderProd(){renderTypes();planned();renderTimer();const q=quotaNow(),c=q.c,pct=q.main;
  $('#daySum').innerHTML=`<div class="row"><span class="lbl">Aujourd'hui</span><span class="small">${c.e.length} mission${c.e.length>1?'s':''} · ${f0(c.c)} colis</span></div><div class="row"><b>${Math.round(pct*100)} %</b><span class="small">${q.txt}</span></div><div class="bar${pct>=1?' ok':''}"><i style="width:${Math.min(100,pct*100)}%"></i></div>`}
$('#daySum').onclick=()=>{wk=monday(new Date(todayK()+'T12:00:00'));sel=Math.min(5,(new Date(todayK()+'T12:00:00').getDay()+6)%7);PT='jour';show('Profil')};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&TM){wake(TM.run);renderTimer()}});

/* --- Onglet Profil --- */
let wk=monday(new Date()),sel=Math.min(5,(new Date().getDay()+6)%7);
const curK=()=>{const d=new Date(wk);d.setDate(d.getDate()+sel);return iso(d)};
$('#wPrev').onclick=()=>{wk.setDate(wk.getDate()-7);renderProfil()};$('#wNext').onclick=()=>{wk.setDate(wk.getDate()+7);renderProfil()};
function monthStats(k){const pre=k.slice(0,7);let H=0,n=0,Wh=0,OT=0;Object.keys(S.data).forEach(d=>{if(d.slice(0,7)===pre){const c=calc(d);if(c.e.length>0){H+=c.h;n++;const h=dh(d);Wh+=h;OT+=Math.max(0,h-S.set.h)}}});return{H,n,W:Wh,OT}}
function renderProfil(){
  const days=[];for(let i=0;i<6;i++){const d=new Date(wk);d.setDate(d.getDate()+i);days.push({k:iso(d),n:d.getDate()})}
  let H=0,worked=0,WH=0;const calcs=days.map(d=>{const c=calc(d.k);H+=c.h;if(c.e.length>0){worked++;WH+=dh(d.k)}return c});
  $('#wLbl').textContent='Semaine du '+wk.toLocaleDateString('fr-FR',{day:'numeric',month:'short'});
  $('#days').innerHTML=days.map((d,j)=>{const p=calcs[j].h/dh(d.k),cl=calcs[j].e.length>0?(p>=1?'ok':'wa'):'';return`<button class="${cl}" aria-pressed="${j===sel}" data-j="${j}">${DJ[j]}<small>${d.n}${calcs[j].e.length>0?' · '+Math.round(p*100)+'%':''}</small></button>`}).join('');
  $('#days').querySelectorAll('button').forEach(b=>b.onclick=()=>{sel=+b.dataset.j;renderProfil()});
  const k=days[sel].k,c=calcs[sel],hd=dh(k),pct=c.h/hd,rem=Math.max(0,hd-c.h);
  $('#dayCard').innerHTML=`<div class="lbl">Journée</div>
    <div class="hrow"><label for="hj">Heures travaillées ce jour</label><input class="inp" id="hj" type="number" step="0.25" inputmode="decimal" value="${hd}"></div>
    ${S.plan[k]?`<div class="small">Planning : ${esc(S.plan[k])}${S.ot[k]?' + '+f2(S.ot[k])+' h sup.':''}</div>`:''}
    <div class="kpis"><div class="kpi"><b>${f0(c.c)}</b><span>colis</span></div><div class="kpi"><b>${f2(c.h)} h</b><span>heures éq.</span></div><div class="kpi"><b>${Math.round(pct*100)} %</b><span>objectif</span></div></div>
    <div class="bar${pct>=1?' ok':''}"><i style="width:${Math.min(100,pct*100)}%"></i></div>
    <div class="small">${pct>=1?'Quota de la journée atteint.':'Reste '+f2(rem)+' h sur '+f2(hd)+' h'}</div>
    <div class="lbl" style="margin-top:4px">Missions</div>
    <div class="mchips">${c.e.length?c.e.map((x,j)=>`<span class="mchip">${mLabel(x)}<button data-del="${j}" aria-label="Supprimer">✕</button></span>`).join(''):'<span class="small">Aucune mission ce jour.</span>'}</div>
    <div class="addrow"><select class="inp" id="addF">${FM.map(([f,n])=>`<option value="${f}"${f===S.fmt?' selected':''}>${n}</option>`).join('')}<option value="autre"${S.fmt==='autre'?' selected':''}>Autre</option></select><input class="inp" id="addN" type="number" min="1" inputmode="numeric" placeholder="${S.fmt==='autre'?'Minutes':'Colis'}"><button class="btn" id="addGo">Ajouter</button></div><input class="inp" id="addL" placeholder="Préciser la mission" maxlength="40" ${S.fmt==='autre'?'':'hidden'}>`;
  $('#addF').onchange=()=>{const au=$('#addF').value==='autre';$('#addL').hidden=!au;$('#addN').placeholder=au?'Minutes':'Colis'};
  $('#hj').onchange=e=>{const x=parseFloat(String(e.target.value).replace(',','.'));if(x>0&&x<=24&&x!==S.set.h)S.hrs[k]=x;else delete S.hrs[k];saveS();renderProfil()};
  $('#dayCard').querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{S.data[k].splice(+b.dataset.del,1);saveS();renderProfil()});
  $('#addGo').onclick=()=>{const n=parseInt($('#addN').value,10);if(!(n>0))return;const f=$('#addF').value;if(f==='autre'){const l=$('#addL').value.trim();if(!l){$('#addL').focus();return}(S.data[k]=S.data[k]||[]).push({f,label:l,min:n})}else(S.data[k]=S.data[k]||[]).push({f,n});saveS();renderProfil()};
  const obj=S.set.h*S.set.d,avg=WH?H/WH:0;
  $('#weekCard').innerHTML=`<div class="lbl">Semaine</div><div class="kpis"><div class="kpi"><b>${f2(H)} h</b><span>heures éq.</span></div><div class="kpi"><b>${f2(WH)} h</b><span>travaillées</span></div><div class="kpi"><b>${Math.round(avg*100)} %</b><span>rendement</span></div></div>
    <div class="bar${avg>=1?' ok':''}"><i style="width:${Math.min(100,avg*100)}%"></i></div>
    <table class="tbl"><tr><td>Jours travaillés</td><td>${worked}</td></tr><tr><td>Colis de la semaine</td><td>${f0(calcs.reduce((a,x)=>a+x.c,0))}</td></tr><tr><td>Objectif de la semaine</td><td>${f2(obj)} h</td></tr></table>
    `;
  const ms=monthStats(k),mavg=ms.W?ms.H/ms.W:0,mg=ms.H-ms.W;const mn=new Date(k+'T12:00:00').toLocaleDateString('fr-FR',{month:'long',year:'numeric'});
  $('#monthCard').innerHTML=`<div class="lbl">Mois de ${mn}</div><div class="kpis"><div class="kpi"><b>${Math.round(mavg*100)} %</b><span>rendement</span></div><div class="kpi"><b>${ms.n}</b><span>jours</span></div><div class="kpi"><b>${mg>=0?'+':''}${f2(mg)} h</b><span>écart à 100 %</span></div></div>
    <p class="note">${f2(ms.W)} h travaillées${ms.OT>0?' (dont '+f2(ms.OT)+' h sup.)':''}</p>
    ${ms.n?`<div><span class="pill${mavg>=1?' ok':''}">${mavg>=1?'Au standard pour l\'instant : prime de '+f2(S.set.prime||0)+' €':'Sous le standard pour l\'instant ('+Math.round(mavg*100)+' %)'}</span></div>`:''}`;
  $('#setFold').hidden=!isAdmin();if(isAdmin())renderSettings();renderAdmin();renderQuizCard();renderShifts();renderPT();renderPrefs();
}
function renderSettings(){const g=$('#setgrid');if(g.dataset.ok)return;g.dataset.ok=1;
  g.innerHTML=`<label for="s_h">Heures par jour</label><input class="inp" id="s_h" type="number" step="0.25" inputmode="decimal" value="${S.set.h}"><label for="s_d">Jours par semaine</label><input class="inp" id="s_d" type="number" inputmode="numeric" value="${S.set.d}"><label for="s_pz">Pause déduite d'un planning (min)</label><input class="inp" id="s_pz" type="number" inputmode="numeric" value="${S.set.pause==null?30:S.set.pause}"><label for="s_p">Prime (€)</label><input class="inp" id="s_p" type="number" inputmode="decimal" value="${S.set.prime||0}">`+FM.map(([k,n])=>`<label for="r_${k}">${n} (colis/h)</label><input class="inp" id="r_${k}" type="number" inputmode="numeric" value="${S.set.rate[k]}">`).join('');
  g.addEventListener('change',()=>{let v=parseFloat($('#s_h').value);if(v>0)S.set.h=v;v=parseInt($('#s_d').value,10);if(v>0)S.set.d=v;v=parseFloat($('#s_p').value);if(v>=0)S.set.prime=v;v=parseInt($('#s_pz').value,10);if(v>=0)S.set.pause=v;FM.forEach(([k])=>{const r=parseFloat($('#r_'+k).value);if(r>0)S.set.rate[k]=r});saveS();settingsPush();renderProfil()})}
/* lecture du planning collé (même logique que Quota colis) */
const isoMonday=(y,w)=>{const j=new Date(y,0,4);j.setDate(j.getDate()-((j.getDay()+6)%7)+(w-1)*7);return j};
const parsePlan=txt=>GP.parsePlan(txt,S.set.pause);
let PP=null;
$('#planRead').onclick=()=>{const r=parsePlan($('#planTxt').value),pv=$('#planOut');if(!r.items.length){pv.innerHTML='<p class="note">Aucun jour reconnu. Le texte doit contenir par exemple « Lundi : 13h00-20h30 ».</p>';PP=null;return}
  const mon=r.wn?isoMonday(new Date().getFullYear(),r.wn):new Date(wk);let o=`<p><b>Semaine du ${mon.toLocaleDateString('fr-FR',{day:'numeric',month:'long'})}</b>${r.wn?' (semaine '+r.wn+')':''}</p><table class="tbl">`,ok=0;
  r.items.forEach(it=>{const d=new Date(mon);d.setDate(d.getDate()+it.di);it.k=iso(d);const dn=DJ[it.di]+' '+d.getDate();if(it.bad)o+=`<tr><td>${dn}</td><td>Non reconnu : ${esc(it.raw)}</td></tr>`;else{ok++;o+=`<tr><td>${dn}</td><td>${it.rest?'Repos':esc(it.label)+' → '+f2(it.h)+' h'}</td></tr>`}});
  o+='</table>';if(ok){o+='<button class="btn primary" id="planApply" style="margin-top:8px;width:100%">Appliquer à cette semaine</button>';PP={mon,items:r.items}}else PP=null;pv.innerHTML=o;
  const b=$('#planApply');if(b)b.onclick=()=>{PP.items.forEach(it=>{if(it.bad)return;if(it.rest){delete S.hrs[it.k];S.plan[it.k]='Repos'}else{const h=Math.round(it.h*100)/100;if(Math.abs(h-S.set.h)<.001)delete S.hrs[it.k];else S.hrs[it.k]=h;S.plan[it.k]=it.label}});saveS();wk=new Date(PP.mon);pv.innerHTML='<p class="note">Planning appliqué. Les heures de chaque jour restent modifiables.</p>';PP=null;renderProfil()}};
/* --- Onglet Aide : assistant hors ligne ---
   Il ne se sert que des données déjà dans l'appli (plan, emplacements, quais, imprimantes, repères,
   sens de circulation, quotas, missions du jour) et de la description de l'appli ci-dessous.
   Aucune donnée réseau : tout est calculé sur le téléphone. */
const SENS_TXT={1:'du haut vers le bas',2:'du bas vers le haut',3:'de la gauche vers la droite',4:'de la droite vers la gauche'};
const ENTREE_TXT={1:'entre par le haut, sors par le bas',2:'entre par le bas, sors par le haut',3:'entre par la gauche, sors par la droite',4:'entre par la droite, sors par la gauche'};
const HOWTO=[
  {k:/(DEMARR|LANCER|COMMENCER|NOUVELLE).*MISSION|MISSION.*(DEMARR|LANCER|COMMENC)|COMMENT.*CHRONO/,a:'<p>Pour démarrer une mission :</p><ul><li>Va dans l\'onglet <b>Prod</b>.</li><li>Choisis le type (Hyper, Market, Proxi, Carton, Cash).</li><li>Tape le nombre de colis : le temps prévu s\'affiche.</li><li>Appuie sur <b>Démarrer</b>. Le chrono sonne et vibre quand le temps est écoulé.</li></ul>',go:'Prod'},
  {k:/ANNEXE|MISSION AUTRE|AUTRE MISSION|\bAUTRE\b.*(MISSION|TYPE)|INVENTAIRE|RECEPTION|NETTOYAGE|HORS QUOTA/,a:'<p>Pour une tâche hors quota : dans <b>Prod</b>, choisis <b>Annexe</b> puis la tâche dans la liste (réception, inventaire, nettoyage…). L\'heure de début est prise automatiquement quand tu démarres ; à la fin, renseigne l\'heure de fin et valide. Le temps passé s\'ajoute à ta journée.</p>',go:'Prod'},
  {k:/BADGE|CODE.?BARRE|SCANNER/,a:'<p>Tu peux te connecter en <b>scannant ton badge</b> sur l\'écran de connexion. Un badge inconnu crée ton compte (indique juste ton nom). Si tu as déjà un compte : Profil › « Associer mon badge ».</p>',go:'Profil'},
  {k:/THEME|MODE (SOMBRE|CLAIR|NUIT)|SOMBRE|CLAIR|NIGHT/,a:'<p>Trois affichages dans <b>Profil › Réglages</b> : <b>Clair</b>, <b>Confort</b> (couleurs douces, moins de bleu) et <b>Nuit</b>.</p>',go:'Profil'},
  {k:/PAUSE|ARRETER LE CHRONO|STOPPER|MISSION FINIE|TERMINER/,a:'<p>Pendant une mission, le chrono a deux boutons : <b>Pause</b> (puis Reprendre) et <b>Mission finie</b>. Les colis sont comptés dès le démarrage.</p>'},
  {k:/REPERE|AJOUTER.*(FILMEUSE|CHARGEUR|POINT)|PLACER/,a:'<p>Pour ajouter un repère (filmeuse, chargeur, bureau…) : <b>Profil › Repères du plan › Ajouter un repère sur le plan</b>, puis touche l\'endroit sur le plan. Il devient cherchable.</p>',go:'Profil'},
  {k:/PLANNING|HORAIRE|EMPLOI DU TEMPS/,a:'<p>Dans <b>Profil › Planning</b>, coche <b>Matin</b> ou <b>Nuit</b> pour chaque jour et ajoute tes heures sup. Tu peux aussi coller un planning (« Lundi : 6h00-13h30 »). Un rappel sonne à l\'heure de la pause.</p>',go:'Profil'},
  {k:/HEURES? (TRAVAILL|DU JOUR)|CHANGER.*HEURES|MODIFIER.*HEURES/,a:'<p>Les heures travaillées d\'un jour se changent dans <b>Profil</b> : choisis le jour puis modifie « Heures travaillées ce jour ». Par défaut : '+'{H}'+' h.</p>',go:'Profil'},
  {k:/GPS|OU SUIS.JE|ME LOCALISER|MA POSITION|LOCALIS/,a:'<p>Sur le <b>Plan</b>, appuie sur <b>Où suis-je ?</b> : le plus fiable est de taper l\'emplacement devant toi. Le GPS marche mal en intérieur, mais il se cale tout seul au fil des positions que tu indiques.</p>',go:'Plan'},
  {k:/COMPTE|CONNEX|MOT DE PASSE|SYNCHRO|AUTRE TELEPHONE|DECONNECT/,a:'<p>Ton compte (nom + mot de passe) sauvegarde tes missions et repères. Sur un autre téléphone, connecte-toi avec le même nom et le même mot de passe. Tout est dans <b>Profil</b>.</p>',go:'Profil'},
  {k:/INSTALL|TELECHARG|ECRAN D.ACCUEIL|MISE A JOUR|METTRE A JOUR|APPLI/,a:'<p>Pour télécharger l\'appli : <b>Profil › Paramètres › Télécharger</b>. Sur iPhone (Safari) : <b>Partager › Sur l\'écran d\'accueil</b> ; sur Android (Chrome) : <b>⋮ › Installer l\'application</b>. Elle se met à jour toute seule et marche hors ligne.</p>',fn:'install'},
  {k:/DYNAMIQUE/,a:'<p>Un emplacement <b>dynamique</b> est signalé par une étiquette orange quand tu le cherches. Les autres emplacements sont fixes.</p>'},
  {k:/(FORMAT|LIRE|LECTURE|COMPRENDRE).*(EMPLACEMENT|ADRESSE|CODE)|EMPLACEMENT.*(VEUT DIRE|SIGNIFIE)/,a:'<p>Un emplacement s\'écrit <b>Zone-Allée-Position</b>, par exemple <span class="code">B-07-012</span> : zone B, allée B-07, position 012. Tu peux le taper sans tirets : « b07012 ».</p>'},
  {k:/PRIME.*(MARCHE|CALCUL|COMMENT|CONDITION)|COMMENT.*PRIME/,a:'<p>La prime ({P} €) demande une moyenne de <b>100 % ou plus</b> sur tous les jours travaillés du mois. Le pourcentage d\'un jour = heures équivalentes (colis ÷ quota du type) ÷ heures travaillées.</p>'},
];
const SUGG0=['Où est B-07-012 ?','Signalements en cours','Imprimante la plus proche','Sens de l\'allée A-03','Temps pour 200 colis hyper','Où j\'en suis ?','Comment ajouter un repère ?'];
let CHAT=[]; // la discussion n'est pas conservée : elle repart à zéro à chaque ouverture de l'appli
const fromT=()=>state.from||(START0?T.start():null);
function distTxt(t){const f=fromT();if(!f||!REACH)return'';const r=route(f,t);if(!r)return'';return`<p class="small">Depuis ${esc(f.label)} : environ <b>${fmtTime(r.len)}</b> (${Math.round(r.len*CELL_M)} m).</p>`}
function sensTxt(a){if(a&&a.st==='fermee')return'<b>Allée fermée</b> en ce moment'+((AOV[a.id]||{}).note?' ('+esc(AOV[a.id].note)+')':'')+' : passe par une autre allée.';return a&&a.dir?`Sens de circulation : <b>${SENS_TXT[a.dir]}</b> (${ENTREE_TXT[a.dir]}).`:'Pas de sens imposé dans cette allée.'}
const goBtn=t=>({label:'Y aller',fn:()=>{tour=null;show('Plan');setTo(t)}});
const tabBtn=v=>({label:'Ouvrir '+v,fn:()=>show(v)});
function zoneOf(q){const m=q.match(/\bZONE\s+([A-Z])\b/);return m&&ZONES.has(m[1])?m[1]:null}
function aisleIn(q){const m=q.match(/(?:^|[^A-Z0-9])([A-Z])\s*-?\s*(\d{1,2})(?:\s*-?\s*(\d{1,3}))?(?![0-9])/);if(!m||!ZONES.has(m[1]))return null;const aid=m[1]+'-'+m[2].padStart(2,'0');if(!AISLES.has(aid))return null;let loc=null;if(m[3]!==undefined){const id=aid+'-'+m[3].padStart(3,'0');loc=LOCS.find(o=>o.id===id)||null;if(!loc)return{aisle:AISLES.get(aid),missing:id}}return{aisle:AISLES.get(aid),loc}}
function answer(raw){const q=strip(raw).replace(/[’']/g,"'").replace(/\s+/g,' ').trim();
  if(!q)return null;
  if(!LOCS.length)return{h:'<p>Le plan est encore en cours de chargement, réessaie dans un instant.</p>'};
  if(/^(BONJOUR|SALUT|HELLO|COUCOU|BJR|SLT|HEY|YO)\b/.test(q)&&q.length<25)return{h:'<p>Salut ! Je suis l\'assistant de l\'appli. Je connais le plan, les emplacements, les quais, les imprimantes, le sens des allées, les quotas et ta journée. Pose ta question.</p>',s:SUGG0};
  if(/^(MERCI|OK|D'ACCORD|SUPER|PARFAIT|TOP|CIMER)\b/.test(q))return{h:'<p>Avec plaisir. Bon courage pour la prépa !</p>'};
  // Réponses écrites par les administrateurs (prioritaires)
  const fq=GP.faqFind(raw,FAQL);if(fq)return{h:'<p>'+esc(fq.a).replace(/\n/g,'<br>')+'</p><p class="small">Réponse de l\'équipe encadrante.</p>'};
  if(/QUIZ|ME TESTER|TESTER MES|TEST DE CONNAISSANCE/.test(q))return QUIZL.length?{h:'<p>Quiz disponibles :</p><ul>'+QUIZL.map(z=>'<li>'+esc(z.title)+(myQ(z.id)?' · '+qzTxt(myQ(z.id).best):'')+'</li>').join('')+'</ul>',a:QUIZL.slice(0,3).map(z=>({label:z.title,fn:()=>quizRun(z.id)}))}:{h:'<p>Aucun quiz pour l\'instant.</p>'};
  if(/ANNONCE|MESSAGE (DU |DES )?(CHEF|ADMIN)|INFO DU JOUR/.test(q)){const an=annActive();return{h:an.length?'<p>Annonces en cours :</p><ul>'+an.map(a=>'<li>'+(a.level==='alerte'?'⚠ ':'')+esc(a.text)+'</li>').join('')+'</ul>':'<p>Aucune annonce en cours.</p>'}}
  if(/^(AIDE|HELP|\?)$|QUE SAIS|TU (PEUX|SAIS)|QUOI DEMANDER|QUESTIONS/.test(q))return{h:'<p>Je peux t\'aider pour :</p><ul><li>trouver un emplacement, une allée, un quai ou une imprimante, et t\'y emmener ;</li><li>le sens de circulation des allées ;</li><li>le temps prévu selon le nombre de colis et le type ;</li><li>ton avancement du jour et la prime ;</li><li>l\'utilisation de l\'appli (mission, repères, planning, compte…).</li></ul><p class="small">Je réponds uniquement avec les infos de l\'appli. Pour un process d\'entrepôt, demande à ton chef d\'équipe.</p>',s:SUGG0};
  // Signalements participatifs
  if(/COMMENT.*SIGNAL|^SIGNALER|JE (VEUX|VOUDRAIS) SIGNALER/.test(q))return{h:'<p>Sur le <b>Plan</b>, appuie sur ⚠ puis sur le problème : l\'alerte est posée à ta position (ou touche le plan). Elle dure 30 minutes, relancée à chaque nouveau signalement. Touche ta propre alerte pour l\'annuler.</p>',a:[{label:'Signaler',fn:()=>repOpen(null)}]};
  if(/SIGNALEMENT|ANOMALIE|PROBLEME|INCIDENT|\bHS\b|PANNE|FLAQUE|BLOQUE|DANGER|OBSTACLE/.test(q)){const act=repActive().sort((a,b)=>b.at-a.at);if(!act.length)return{h:'<p>Aucun signalement en cours. Tu as vu un problème ? Signale-le.</p>',a:[{label:'Signaler',fn:()=>repOpen(null)}]};
    return{h:`<p>${act.length} signalement${act.length>1?'s':''} en cours :</p><ul>${act.slice(0,8).map(r=>`<li><b>${esc((RT[r.type]||RT.autre).n)}</b> · ${esc(r.label||'')} · ${ago(r.at)}</li>`).join('')}</ul>`,a:[{label:'Voir sur le plan',fn:()=>{show('Plan');state.sheet='repList';renderSheet()}},{label:'Signaler',fn:()=>repOpen(null)}]}}
  // Imprimante / filmeuse la plus proche
  if(/COMMENT (CA )?(MARCHE|FONCTIONNE)|EXPLIQU|MODE D'EMPLOI|TUTO/.test(q))return{h:'<p>La fenêtre « Comment ça marche » explique tout le système : missions, plan, sens de circulation, signalements, assistant, profil et badge.</p>',a:[{label:'Ouvrir l\'explication',fn:()=>openHelp(curView)}]};
  const nt=/FILMEUSE/.test(q)?'filmeuse':/DEPAL/.test(q)?'depalettiseur':/IMPRIM|PRINT/.test(q)?'imprimante':null;
  if(nt&&/PROCHE|PRES|COTE|PROXIMIT|PLUS PRES|LA OU/.test(q)){const t=nearest(nt);if(!t)return{h:`<p>Aucun(e) ${esc(POI_TYPES[nt].toLowerCase())} disponible sur le plan (ou tous signalés HS).</p>`};return{h:`<p>${nt==='filmeuse'?'La filmeuse':nt==='depalettiseur'?'Le dépalettiseur':'L\'imprimante'} ${nt==='depalettiseur'?'le':'la'} plus proche est <b>${esc(t.label)}</b>.</p>${distTxt(t)}`,a:[goBtn(t)]}}
  // Sens de circulation
  const ai=aisleIn(q);
  if(/SENS|CIRCUL|SERPENT|DIRECTION|CONTRE.?SENS|PAR OU (ENTRER|RENTRER|PASSER)|ENTRER|RENTRER/.test(q)){
    if(ai&&ai.aisle){const a=ai.aisle;return{h:`<p>Allée <b>${esc(a.id)}</b> : ${a.st==='fermee'?sensTxt(a):a.dir?`<b>${SENS_TXT[a.dir]}</b>. ${ENTREE_TXT[a.dir].replace(/^./,c=>c.toUpperCase())}.${a.st==='inverse'?' <b>(sens inversé temporairement)</b>':''}`:'pas de sens imposé.'}</p>`,a:[goBtn(T.aisle(a))]}}
    return{h:'<p>Les allées se font <b>en serpent</b>, sans jamais remonter une allée à contresens :</p><ul><li>bâtiments A, B, C, E : allée impaire du bas vers le haut, paire du haut vers le bas ; allées K : impaire du haut vers le bas ;</li><li>allées horizontales (F, G, I, J) : impaire de la gauche vers la droite, paire de la droite vers la gauche.</li></ul><p class="small">L\'itinéraire du plan respecte ce sens, et des flèches s\'affichent quand tu zoomes. La zone D et les rangées isolées n\'ont pas de sens imposé.</p>',s:['Sens de l\'allée F-02','Sens de l\'allée C-05']}}
  // Quotas et temps prévus
  const fm=FM.find(([k])=>q.includes(k.toUpperCase()));const nc=q.match(/(\d{1,5})\s*(COLIS|C\b)/)||(fm&&q.match(/\b(\d{1,5})\b/));
  if(nc&&(fm||/COLIS/.test(q))&&!ai){const n=parseInt(nc[1],10);if(!fm)return{h:`<p>Pour ${f0(n)} colis, ça dépend du type :</p><ul>${FM.map(([k,nm])=>`<li>${nm} : <b>${fd(n/S.set.rate[k]*60)}</b></li>`).join('')}</ul>`};const[k,nm]=fm;return{h:`<p>${f0(n)} colis en ${nm} (${S.set.rate[k]} colis/h) : temps prévu <b>${fd(n/S.set.rate[k]*60)}</b>.</p>`,a:[tabBtn('Prod')]}}
  if(/QUOTA|CADENCE|COLIS.?(\/|PAR).?H|RYTHME|COMBIEN DE COLIS/.test(q)&&!/PRIME/.test(q)){if(fm){const[k,nm]=fm;return{h:`<p>Quota ${nm} : <b>${S.set.rate[k]} colis/h</b>, soit ${f0(S.set.rate[k]*dh(todayK()))} colis pour une journée de ${f2(dh(todayK()))} h.</p>`}}return{h:`<p>Quotas actuels :</p><ul>${FM.map(([k,nm])=>`<li>${nm} : <b>${S.set.rate[k]} colis/h</b></li>`).join('')}</ul><p class="small">Fixés par l\'équipe encadrante.</p>`}}
  // Chrono en cours
  if(/CHRONO|MINUTEUR|TIMER|TEMPS RESTANT|IL ME RESTE COMBIEN DE TEMPS/.test(q)&&!/COMMENT/.test(q)){if(!TM)return{h:'<p>Aucun chrono en cours. Démarre une mission dans l\'onglet Prod.</p>',a:[tabBtn('Prod')]};const l=tLeft();return{h:TM.up?`<p>Mission « ${esc(TM.label)} » : ${fc(l)} passées${TM.run?'':' (en pause)'}.</p>`:`<p>${nameOf(TM.f)} · ${f0(TM.n)} colis : ${l>0?'il reste <b>'+fc(l)+'</b>':'temps dépassé de <b>'+fc(l).replace('+','')+'</b>'}${TM.run?'':' (en pause)'}.</p>`,a:[tabBtn('Prod')]}}
  // Prime
  if(/PRIME/.test(q)&&!/COMMENT|CALCUL|MARCHE|CONDITION/.test(q)){const ms=monthStats(todayK()),av=ms.W?ms.H/ms.W:0;if(!ms.n)return{h:`<p>Aucun jour travaillé enregistré ce mois-ci. La prime (${f2(S.set.prime||0)} €) demande 100 % de moyenne sur les jours travaillés du mois.</p>`};return{h:`<p>Ce mois-ci : <b>${Math.round(av*100)} %</b> de moyenne sur ${ms.n} jour${ms.n>1?'s':''}. ${av>=1?'Tu es au standard : prime de <b>'+f2(S.set.prime||0)+' €</b> pour l\'instant.':'Il manque '+f2(ms.W-ms.H)+' h équivalentes pour revenir à 100 %.'}</p>`,a:[tabBtn('Profil')]}}
  // Avancement du jour
  if(/J'EN SUIS|AVANCEMENT|MA JOURNEE|AUJOURD|OBJECTIF|RESTE|POURCENT|%|BILAN|COMBIEN J'AI/.test(q)){const k=todayK(),c=calc(k),hd=dh(k),p=c.h/hd,rem=Math.max(0,hd-c.h);if(!c.e.length)return{h:`<p>Aucune mission enregistrée aujourd'hui. Objectif : ${f2(hd)} h équivalentes.</p>`,a:[tabBtn('Prod')]};const r=S.set.rate[S.fmt]||S.set.rate.hyper,nm=nameOf(S.fmt==='autre'?'hyper':S.fmt);return{h:`<p>Aujourd'hui : ${c.e.length} mission${c.e.length>1?'s':''}, ${f0(c.c)} colis, <b>${Math.round(p*100)} %</b> (${f2(c.h)} h sur ${f2(hd)} h).</p><p>${p>=1?'Quota de la journée atteint.':'Reste '+f2(rem)+' h, soit environ '+f0(rem*r)+' colis en '+nm+'.'}</p>`,a:[tabBtn('Profil')]}}
  // Fonctionnement de l'appli
  for(const h of HOWTO)if(h.k.test(q))return{h:h.a.replace('{H}',f2(S.set.h)).replace('{P}',f2(S.set.prime||0)),a:h.fn==='install'?[{label:'Télécharger l\'appli',fn:installApp}]:h.go?[tabBtn(h.go)]:[]};
  // Emplacement / allée
  if(ai){if(ai.missing)return{h:`<p>L'emplacement <span class="code">${esc(ai.missing)}</span> n'existe pas sur le plan. L'allée ${esc(ai.aisle.id)} va de ${esc(ai.aisle.locs[0].pos)} à ${esc(ai.aisle.locs[ai.aisle.locs.length-1].pos)}.</p>`,a:[goBtn(T.aisle(ai.aisle))]};
    if(ai.loc){const t=T.loc(ai.loc);return{h:`<p><span class="code" style="font-size:18px">${esc(t.label)}</span> : zone ${esc(ai.loc.zone)}, allée ${esc(ai.loc.aisle)}, position ${esc(ai.loc.pos)}${ai.loc.dyn?' · <b>dynamique</b>':''}.</p><p class="small">${sensTxt(ai.aisle)}</p>${distTxt(t)}`,a:[goBtn(t)]}}
    const a=ai.aisle,t=T.aisle(a);return{h:`<p>Allée <b>${esc(a.id)}</b> : ${a.locs.length} emplacements.</p><p class="small">${sensTxt(a)}</p>${distTxt(t)}`,a:[goBtn(t)]}}
  const z=zoneOf(q);if(z){const as=[...AISLES.values()].filter(a=>a.id[0]===z);return{h:`<p>Zone <b>${z}</b> : ${as.length} allées (${as.map(a=>a.id).join(', ')}), ${f0(as.reduce((s,a)=>s+a.locs.length,0))} emplacements.</p>`}}
  // Quai, imprimante, repère : recherche du plan
  const mq=q.match(/QUAI\s*(?:N\W?\s*)?0*(\d{1,3})/);if(mq){const r=search('quai '+mq[1],1)[0];if(r){const nr=nearFrom(r);return{h:`<p><b>${esc(r.label)}</b> trouvé.</p>${distTxt(r)}${nr.length?`<p>Au plus près de ce quai :</p><ul>${nr.map(n=>`<li>${esc(n.t.label)} · ${Math.round(n.len)} m</li>`).join('')}</ul>`:''}`,a:[goBtn(r)].concat(nr.slice(0,2).map(n=>({label:n.t.label.replace(/^Imprimante /,'Imp. '),fn:()=>{tour=null;show('Plan');setTo(n.t)}})))}}return{h:`<p>Je ne trouve pas le quai ${esc(mq[1])}. Les quais vont de ${QUAIS.reduce((m,x)=>Math.min(m,x.num),999)} à ${QUAIS.reduce((m,x)=>Math.max(m,x.num),0)}.</p>`}}
  const words=q.replace(/\b(OU|EST|SE|TROUVE|LA|LE|LES|L'|UN|UNE|DE|DU|DES|C'EST|ALLER|VA|JE|VEUX|CHERCHE|TROUVER|EMMENE|MOI|STP|SVP|S'IL|TE|PLAIT|IL|Y|A|AU|QUEL|QUELLE|COMMENT|\?|!)\b/g,' ').replace(/\s+/g,' ').trim();
  if(words.length>=2){const r=search(words,4).filter(t=>t.kind==='poi'||t.kind==='quai'||t.kind==='start');if(r.length){const t=r[0];return{h:`<p><b>${esc(t.label)}</b>${t.sub?' · '+esc(t.sub):''}</p>${distTxt(t)}${r.length>1?`<p class="small">Aussi : ${r.slice(1).map(x=>esc(x.label)).join(', ')}.</p>`:''}`,a:[goBtn(t)]}}}
  if(/^(DEP|DEPART|ZONE DE DEPART)/.test(words))return{h:'<p>La zone de départ préparation est le point de départ par défaut.</p>',a:[goBtn(T.start())]};
  return{h:'<p>Je n\'ai pas compris, ou l\'info n\'est pas dans l\'appli. Essaie avec un emplacement (ex. « B-07-012 »), un quai, une imprimante, ou une question sur le sens des allées, les quotas ou ta journée.</p><p class="small">Pour les process d\'entrepôt, demande à ton chef d\'équipe.</p>',s:SUGG0}}
function chatRender(){const box=$('#msgsIn');
  box.innerHTML=(CHAT.length?'':`<div class="msg bot"><p>Pose-moi ta question.</p></div>`)+CHAT.map(m=>m.me?`<div class="msg me">${esc(m.t)}</div>`:`<div class="msg bot">${m.h}</div>`).join('');
  // Les boutons d'action (Y aller, Ouvrir…) restent sur la dernière réponse uniquement.
  const last=CHAT[CHAT.length-1];if(last&&!last.me&&last.live&&last.live.length){const row=document.createElement('div');row.className='btnrow';last.live.forEach((x,j)=>{const b=document.createElement('button');b.className='btn'+(j?'':' primary');b.textContent=x.label;b.onclick=x.fn;row.appendChild(b)});box.lastElementChild.appendChild(row)}
  const s=(last&&!last.me&&last.s)||(CHAT.length?[]:SUGG0);$('#sugg').innerHTML=s.map(x=>`<button>${esc(x)}</button>`).join('');$('#sugg').hidden=!s.length;$('#sugg').querySelectorAll('button').forEach((b,i)=>b.onclick=()=>chatAsk(s[i]));
  requestAnimationFrame(()=>{const m=$('#msgs');m.scrollTop=m.scrollHeight})}
function chatAsk(t){t=String(t).trim().slice(0,200);if(!t)return;CHAT.push({me:1,t});const r=answer(t)||{h:'<p>…</p>'};const live=(r.a||[]);CHAT.push({h:r.h,s:r.s,live});CHAT=CHAT.slice(-40);chatRender();return r}
function chatOpen(){chatRender()}
$('#chatForm').addEventListener('submit',e=>{e.preventDefault();const i=$('#chatIn');chatAsk(i.value);i.value=''});

/* --- Fenêtre (modale) réutilisable : aide « ? » et lecteur de badge --- */
let modalClose=null;
function openModal(html,onClose){$('#mBody').innerHTML=html;$('#modal').hidden=false;modalClose=onClose||null;$('#mClose').focus()}
function closeModal(silent){$('#modal').hidden=true;$('#mBody').innerHTML='';const f=modalClose;modalClose=null;if(!silent&&f)f()}
$('#mClose').onclick=()=>closeModal();$('#modal').addEventListener('click',e=>{if(e.target.id==='modal')closeModal()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#modal').hidden)closeModal()});

/* Lecteur de code-barre : BarcodeDetector (Android/Chrome), sinon la bibliothèque ZXing chargée
   une seule fois à la demande (iPhone). Toujours possible de taper le numéro du badge à la main. */
let zxingP=null;
const loadZxing=()=>zxingP||(zxingP=new Promise((ok,ko)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';s.onload=()=>window.ZXing?ok():ko();s.onerror=()=>{zxingP=null;ko()};document.head.appendChild(s)}));
function scanCode(title){return new Promise(res=>{let stream=null,timer=0,reader=null,fin=false;
  const stop=()=>{clearInterval(timer);try{reader&&reader.reset()}catch(e){}if(stream)stream.getTracks().forEach(t=>t.stop());stream=null};
  const done=v=>{if(fin)return;fin=true;stop();closeModal(true);res(v?String(v).trim()||null:null)};
  openModal(`<h2 class="mtitle">${esc(title)}</h2><div class="scanbox"><video id="scanV" playsinline muted autoplay></video><div class="scanline"></div></div><p class="note" id="scanMsg">Ouverture de la caméra…</p>
    <label class="lbl" for="scanTxt">Ou tape le numéro écrit sous le code-barre</label><div class="btnrow"><input class="inp" id="scanTxt" autocomplete="off" enterkeyhint="go" style="flex:2;min-width:0"><button class="btn primary" id="scanOk" style="flex:1">Valider</button></div>`,()=>{fin=true;stop();res(null)});
  $('#scanOk').onclick=()=>{const v=$('#scanTxt').value.trim();if(v)done(v)};$('#scanTxt').onkeydown=e=>{if(e.key==='Enter')$('#scanOk').click()};
  const msg=t=>{const m=$('#scanMsg');if(m)m.textContent=t};
  (async()=>{const v=$('#scanV');if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){msg('Caméra indisponible ici : tape le numéro du badge.');return}
    try{let fm=[];if('BarcodeDetector' in window)try{fm=await BarcodeDetector.getSupportedFormats()}catch(e){}
      if(fm.length){const det=new BarcodeDetector({formats:fm});stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}});if(fin){stop();return}v.srcObject=stream;await v.play();msg('Place le code-barre du badge dans le cadre.');
        timer=setInterval(async()=>{try{const c=await det.detect(v);if(c.length&&c[0].rawValue)done(c[0].rawValue)}catch(e){}},250)}
      else{msg('Chargement du lecteur…');await loadZxing();if(fin)return;reader=new ZXing.BrowserMultiFormatReader();msg('Place le code-barre du badge dans le cadre.');
        await reader.decodeFromConstraints({video:{facingMode:'environment'}},v,r=>{if(r)done(r.getText())});if(fin)stop()}}
    catch(e){msg(e&&e.name==='NotAllowedError'?'Caméra refusée : autorise-la dans les réglages du téléphone, ou tape le numéro du badge.':'Caméra indisponible : tape le numéro du badge.')}})()})}

/* --- Compte : nom + mot de passe, données synchronisées dans le Google Sheet « MapPrep – Comptes » --- */
var acct=(()=>{const ENDPOINT='https://script.google.com/macros/s/AKfycbwUik2hqOs-tCVCFRxaV_5yoNcrxfdrEymwrDhJdc6y3WlTyLSVAAf-mJvukF9aztbWag/exec';
  let A=store.get('acct',null),timer=null,busy=false,again=false,msg='',err='';
  const ERR={exists:'Ce nom est déjà pris.',unknown:'Aucun compte à ce nom.',password:'Mot de passe incorrect.',missing:'Indique un nom et un mot de passe.',too_big:'Trop de données à envoyer.',badge_used:'Ce badge est déjà associé à un autre compte.',action:'Le serveur n\'est pas encore à jour pour les badges.',forbidden:'Action réservée aux administrateurs.',self:'Tu ne peux pas retirer tes propres droits.'};
  let pendingBadge=null;
  // Badge : on n'envoie jamais le code lui-même, seulement son empreinte.
  async function bhash(code){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('mapprep-badge|'+String(code).trim()));return[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}
  async function badgeFlow(){const code=await scanCode('Scanne ton badge');if(!code)return;err='';msg='Connexion…';render(true);
    try{const r=await call({action:'badge_login',badge:await bhash(code)});
      if(r.ok){A={name:r.name,display:r.name,hash:r.hash,updated:r.updated,synced:Date.now(),admin:!!r.admin,badge:true};if(r.data&&r.data.quota)apply(r.data);msg='';save();render();return}
      if(r.error!=='no_badge')throw r.error;pendingBadge=code;msg=''}catch(e){err=ERR[e]||'Connexion impossible. Vérifie le réseau.';msg=''}render()}
  async function badgeRegister(){const n=$('#acBName').value.trim();if(!n){err='Indique ton prénom et ton nom.';render();return}const code=pendingBadge;$('#acBGo').disabled=true;err='';msg='Création du compte…';render(true);
    try{const h=await hash(n,'badge:'+code),up=Date.now();const r=await call({action:'register',name:n,hash:h,badge:await bhash(code),data:payload(),updated:up});if(!r.ok)throw r.error;
      A={name:n.toLowerCase(),display:n,hash:h,updated:up,synced:Date.now(),admin:!!r.admin,badge:true};pendingBadge=null;msg='';save()}
    catch(e){err=ERR[e]||'Création impossible. Vérifie le réseau.';msg=''}render()}
  async function linkBadge(){const code=await scanCode('Scanne ton badge');if(!code)return;
    try{const r=await call({action:'link_badge',name:A.name,hash:A.hash,badge:await bhash(code)});if(!r.ok)throw r.error;A.badge=true;save();msg='Badge associé.';err=''}
    catch(e){err=ERR[e]||'Association impossible pour l\'instant.'}render()}
  async function hash(n,p){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('mapprep|'+n.trim().toLowerCase()+'|'+p));return[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}
  async function call(o){const ac=window.AbortController?new AbortController():null,tm=ac&&setTimeout(()=>ac.abort(),20000);try{const r=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(o),redirect:'follow',signal:ac?ac.signal:undefined});return await r.json()}finally{clearTimeout(tm)}} // 20 s max : un réseau qui ne répond pas ne bloque pas la file d'envoi
  const cut=()=>iso(new Date(Date.now()-150*864e5));
  function payload(){const c=cut(),f=o=>{const r={};Object.keys(o||{}).forEach(k=>{if(k>=c)r[k]=o[k]});return r};return{quota:Object.assign({},S,{data:f(S.data),hrs:f(S.hrs),plan:f(S.plan),ot:f(S.ot)}),pois:POIS,quiz:QZ,prof:PROF}}
  function apply(d){if(d&&d.quiz&&d.quiz.byId&&(d.quiz.at||0)>(QZ.at||0)){QZ=d.quiz;store.set('quiz2',QZ)}if(d&&d.quota&&d.quota.set){const c=cut(),old={};Object.keys(S.data).forEach(k=>{if(k<c)old[k]=S.data[k]});S=Object.assign({hrs:{},plan:{},data:{},ot:{},fmt:'hyper'},d.quota);S.ot=S.ot||{};applyGset();S.data=Object.assign(old,S.data||{});store.set('quota',S)}
    if(d&&d.prof){const c=Math.min(PROF.created||Date.now(),d.prof.created||Date.now());PROF=Object.assign({},PROF,d.prof,{created:c});PROF.shifts=Object.assign({},SHIFT0,PROF.shifts||{});store.set('prof',PROF);applyTheme(store.get('theme','light'));voiceSync()}
    if(d&&Array.isArray(d.pois)){POIS=d.pois;store.set('pois',POIS);renderPois();draw()}$('#setgrid').dataset.ok='';if(curView==='Profil')renderProfil();if(curView==='Prod')renderProd()}
  const save=()=>store.set('acct',A);
  function dirty(){if(!A)return;A.updated=Date.now();A.pending=true;save();clearTimeout(timer);timer=setTimeout(push,2500)}
  async function push(){if(!A||!A.pending)return;if(busy){again=true;return}busy=true;const up=A.updated;
    try{const r=await call({action:'save',name:A.name,hash:A.hash,data:payload(),updated:up});if(r.ok){if(A&&A.updated===up)A.pending=false;if(A){A.synced=Date.now();save()}err=''}else if(r.error==='password'||r.error==='unknown'){err='Ton compte n\'est plus reconnu : reconnecte-toi.';A=null;store.set('acct',null)}else err=ERR[r.error]||'Synchronisation impossible pour l\'instant.'}
    catch(e){err='Pas de réseau : la synchro se fera plus tard.'}busy=false;render();if(again){again=false;push()}}
  async function pull(){if(!A)return;try{const r=await call({action:'login',name:A.name,hash:A.hash});if(!r.ok){if(r.error==='password'||r.error==='unknown'){A=null;store.set('acct',null);err='Ton compte n\'est plus reconnu : reconnecte-toi.'}render();return}
      A.admin=!!r.admin;if(r.badge!==undefined)A.badge=!!r.badge;
      if(r.updated>(A.updated||0)&&!A.pending){apply(r.data);A.updated=r.updated}else if(A.pending||(A.updated||0)>r.updated){A.pending=true;push()}A.synced=Date.now();save();err=''}catch(e){err='Pas de réseau : la synchro se fera plus tard.'}render()}
  async function connect(isNew){const n=$('#acName').value.trim(),p=$('#acPwd').value;if(!n||!p){err=ERR.missing;render();return}
    $('#acGo').disabled=$('#acNew').disabled=true;err='';msg=isNew?'Création du compte…':'Connexion…';render(true);
    try{const h=await hash(n,p);if(isNew){const up=Date.now();const r=await call({action:'register',name:n,hash:h,data:payload(),updated:up});if(!r.ok)throw r.error;A={name:n.toLowerCase(),display:n,hash:h,updated:up,synced:Date.now(),admin:!!r.admin};msg=''}
      else{const r=await call({action:'login',name:n,hash:h});if(!r.ok)throw r.error;A={name:n.toLowerCase(),display:n,hash:h,updated:r.updated,synced:Date.now(),admin:!!r.admin,badge:!!r.badge};if(r.data&&r.data.quota)apply(r.data);msg=''}save()}
    catch(e){err=ERR[e]||'Connexion impossible. Vérifie le réseau.';msg=''}render()}
  function render(keep){const off=!ENDPOINT||ENDPOINT.startsWith('__');$('#gate').hidden=!!(A||off);const el=A||off?$('#acctCard'):$('#gateCard');if(!el)return;
    if(!A)$('#acctCard').innerHTML='';else $('#gateCard').innerHTML='';
    if(off){el.innerHTML='<div class="lbl">Mon compte</div><p class="note">Les comptes ne sont pas disponibles pour l\'instant.</p>';return}
    if(A){const t=A.synced?new Date(A.synced).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}):'';el.innerHTML=`<div class="lbl">Mon compte</div><div class="hrow"><b style="font-size:20px">${esc(A.display||A.name)}${A.admin?' <span class="chip dyn">Admin</span>':''}</b><button class="btn" id="acOut" style="padding:8px 12px">Se déconnecter</button></div><p class="note">${err?esc(err):A.pending?'Synchronisation en attente…':'Synchronisé'+(t?' à '+t:'')}</p>${msg?`<p class="note" style="color:var(--good)">${esc(msg)}</p>`:''}${A.badge?'':'<button class="btn" id="acLink">Associer mon badge</button>'}`;
      if(!PROF.tour)setTimeout(maybeTour,500);
      $('#acOut').onclick=()=>{A=null;store.set('acct',null);msg='';err='';render()};const lk=$('#acLink');if(lk)lk.onclick=linkBadge;msg='';if(typeof renderAdmin==='function'&&curView==='Profil')renderAdmin();return}
    const view=pendingBadge?'badge':'login';
    if(el.dataset.v===view&&$('#acMsg')){const m=$('#acMsg');m.textContent=err||msg;m.style.color=err?'var(--bad)':'';el.querySelectorAll('button').forEach(b=>b.disabled=!!keep);return}
    el.dataset.v=view;
    if(pendingBadge){el.innerHTML=`<div class="lbl">Nouveau badge</div><p class="note">Badge inconnu : indique ton nom pour créer ton compte.</p><input class="inp" id="acBName" autocomplete="name" placeholder="Prénom Nom" enterkeyhint="go"><div class="btnrow"><button class="btn primary" id="acBGo">Créer mon compte</button><button class="btn" id="acBNo">Annuler</button></div><p class="note" id="acMsg" style="${err?'color:var(--bad)':''}">${esc(err||msg)}</p>`;
      $('#acBGo').onclick=badgeRegister;$('#acBName').onkeydown=e=>{if(e.key==='Enter')badgeRegister()};$('#acBNo').onclick=()=>{pendingBadge=null;err='';msg='';render()};return}
    el.innerHTML=`<button class="btn primary xl" id="acBadge">Scanner mon badge</button><p class="note" style="text-align:center">ou</p><input class="inp" id="acName" autocomplete="username" placeholder="Nom (ex. prénom.nom)"><input class="inp" id="acPwd" type="password" autocomplete="current-password" placeholder="Mot de passe"><div class="btnrow"><button class="btn" id="acGo">Se connecter</button><button class="btn" id="acNew">Créer un compte</button></div><p class="note" id="acMsg" style="${err?'color:var(--bad)':''}">${esc(err||msg)}</p>`;
    $('#acBadge').onclick=badgeFlow;$('#acGo').onclick=()=>connect(false);$('#acNew').onclick=()=>connect(true)}
  addEventListener('online',push);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&A)pull()});
  return{dirty,render,call,err:e=>ERR[e],who:()=>A,start(){render();if(A&&ENDPOINT&&!ENDPOINT.startsWith('__'))pull()}}})();
window.acct=acct;acct.start();

/* --- Signalements participatifs (façon Waze) ---
   Chacun peut signaler une anomalie sur le plan (filmeuse HS, flaque…). Les signalements partent dans
   l'onglet « Signalements » du Google Sheet via le même script que les comptes (aucun compte Google).
   L'appli les relit toutes les 3 minutes en arrière-plan, sans écran de chargement : si rien n'a changé,
   le serveur répond juste « pareil » (quelques octets). Hors réseau, les envois attendent et repartent seuls.
   Une allée bloquée ou un obstacle rallonge le coût du passage : l'itinéraire les contourne si possible. */
// Une alerte dure 30 minutes ; un nouveau signalement identique tout près, ou « Toujours là », la relance pour 30 minutes.
const REP_TTL=30*60e3,SAME_DIST=3;
const RT={
  filmeuse_hs:{n:'Filmeuse HS',l:'F'},imprimante_hs:{n:'Imprimante HS',l:'I'},
  flaque:{n:'Flaque / sol glissant',l:'~',rad:1,pen:4,danger:1},obstacle:{n:'Palette / obstacle',l:'!',rad:2,pen:12,danger:1},
  allee_bloquee:{n:'Allée bloquée',l:'X',rad:4,pen:30,danger:1},casse:{n:'Casse / produit renversé',l:'C',rad:1,pen:4,danger:1},
  eclairage:{n:'Éclairage en panne',l:'E'},autre:{n:'Autre anomalie',l:'?'}};
const REP={list:store.get('reports',[]),ver:store.get('repver',0),pend:store.get('repq',[]),t:0,off:false,msg:'',okAt:store.get('repok',0)};
let repDraft={type:null,at:null,note:''},repFlushing=false;
const rcol=k=>(RT[k]||RT.autre).danger?colors.bad||'#c2372f':colors.warn||'#b97a00';
const ago=ms=>{const m=Math.max(0,Math.round((Date.now()-ms)/60000));return m<1?'à l\'instant':m<60?'il y a '+m+' min':'il y a '+Math.floor(m/60)+' h'+(m%60?' '+pad(m%60):'')};
const repActive=()=>{const now=Date.now();return REP.list.filter(r=>!r.exp||r.exp>now)};
function repAt(x,y){let best=null,bd=2.3;for(const r of repActive()){const d=Math.hypot(r.x-x,r.y-y);if(d<bd){bd=d;best=r}}return best}
function hsNear(p,type){const t=type==='filmeuse'?'filmeuse_hs':type==='imprimante'?'imprimante_hs':null;return!!t&&repActive().some(r=>r.type===t&&Math.hypot(r.x-p.x,r.y-p.y)<=3)}
function buildPen(){if(!W)return;const act=repActive().filter(r=>(RT[r.type]||{}).pen),closed=[...AISLES.values()].filter(a=>a.st==='fermee'&&a.corr);if(!act.length&&!closed.length){PEN=null;return}PEN=new Float32Array(W*H);
  for(const r of act){const{rad,pen}=RT[r.type];for(let dy=-rad;dy<=rad;dy++)for(let dx=-rad;dx<=rad;dx++){const a=r.x+dx,b=r.y+dy;if(a<0||b<0||a>=W||b>=H)continue;const i=b*W+a;PEN[i]=Math.max(PEN[i],pen)}}
  // Allée fermée par un administrateur : très chère à traverser, l'itinéraire passe ailleurs (sauf si on y va).
  for(const a of closed)for(const i of a.corr)PEN[i]=Math.max(PEN[i],400)}
function nearLabel(x,y){for(let r=0;r<=6;r++)for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){const a=x+dx,b=y+dy;if(a<0||b<0||a>=W||b>=H)continue;const li=LOC_AT[b*W+a];if(li>=0)return'Allée '+LOCS[li].aisle+', vers '+LOCS[li].id}
  const q=QUAIS.reduce((m,q)=>{const d=Math.hypot(q.x-x,q.y-y);return d<m.d?{d,q}:m},{d:15,q:null}).q;return q?'Près du quai '+q.id:'Point sur le plan'}
function drawReports(){const sel=state.sheet==='rep'?state.repSel:null;
  for(const r of repActive()){const x=sx(r.x+.5),y=sy(r.y+.5),s=r.id===sel?16:13;if(x<-30||x>vw+30||y<-30||y>vh+30)continue;
    ctx.save();ctx.globalAlpha=r.local?.65:1;ctx.beginPath();ctx.moveTo(x,y-s);ctx.lineTo(x+s*1.05,y+s*.8);ctx.lineTo(x-s*1.05,y+s*.8);ctx.closePath();ctx.fillStyle=rcol(r.type);ctx.fill();ctx.lineWidth=r.id===sel?3:2;ctx.strokeStyle=r.id===sel?colors.sel:colors.panel;ctx.stroke();
    ctx.fillStyle='#fff';ctx.font=`800 ${Math.round(s*.85)}px "IBM Plex Sans",sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText((RT[r.type]||RT.autre).l,x,y+s*.22);ctx.restore()}}
function repBadge(){const n=repActive().length,e=$('#repCount');e.hidden=!n;e.textContent=n}
function repSave(){store.set('reports',REP.list);store.set('repq',REP.pend);store.set('repver',REP.ver)}
function repChanged(){buildPen();repBadge();if(state.from&&state.to&&!tour){state.route=route(state.from,state.to);if(!state.sheet)renderSheet()}routeAlert();draw()}
const flash=t=>{setHint(t);clearTimeout(flash.t);flash.t=setTimeout(()=>{if(!state.pick)setHint('')},2600)};
function repOpen(at){if(curView!=='Plan')show('Plan');const me=geo.pos?T.cell(Math.round(geo.pos.x),Math.round(geo.pos.y),nearLabel(Math.round(geo.pos.x),Math.round(geo.pos.y))):state.from&&state.from.kind!=='start'?state.from:null;repDraft={type:null,at:at||me,note:''};REP.msg='';state.repSel=null;state.sheet='repNew';renderSheet();draw()}
function repSheetHtml(){const act=repActive();
  if(state.sheet==='repNew'){const at=repDraft.at;return`<div class="card"><div class="hrow"><div class="lbl">Signaler</div><button class="linkbtn" id="repCancel">Fermer</button></div>
    <div class="small">${at?'Ici : <b>'+esc(at.label)+'</b> · <button class="linkbtn" id="repPlace" style="padding:0">changer</button>':'Touche le problème puis le plan, ou glisse-le directement sur le plan.'}</div>
    ${isAdmin()?`<select class="inp" id="repDur" aria-label="Durée (admin)">${[['','Durée : 30 min (relancée à chaque signalement)'],['3600000','1 heure'],['28800000','8 heures'],['86400000','24 heures'],['604800000','7 jours'],['2592000000','30 jours'],['0','Permanent (jusqu\'à « C\'est réglé »)']].map(([v,l])=>`<option value="${v}"${repDraft.dur===v?' selected':''}>${l}</option>`).join('')}</select>`:''}
    <div class="rtypes">${Object.entries(RT).map(([k,t])=>`<button data-rt="${k}"><span class="rico" style="background:${rcol(k)}">${esc(t.l)}</span>${esc(t.n)}</button>`).join('')}</div>
    ${act.length?`<button class="linkbtn" id="repSeeAll">Voir les ${act.length} alerte${act.length>1?'s':''} en cours</button>`:''}</div>`}
  if(state.sheet==='rep'){const r=act.find(x=>x.id===state.repSel);if(!r)return'<div class="card"><p class="note" style="font-size:15px">Ce signalement a été réglé ou a expiré.</p><div class="btnrow"><button class="btn" id="repClose">Fermer</button></div></div>';const t=RT[r.type]||RT.autre;
    return`<div class="card"><div class="rhead" style="align-items:center"><span class="rico" style="background:${rcol(r.type)}">${esc(t.l)}</span><b style="font-size:19px">${esc(t.n)}</b></div><div class="small">${esc(r.label||'')}<br>Signalé ${ago(r.at)}${r.by?' par '+esc(r.by):''}${r.conf?' · confirmé '+r.conf+' fois':''}${r.local?' · envoi en attente':''}</div>${r.note?`<p style="margin:0">${esc(r.note)}</p>`:''}${r.mine?`<div class="btnrow"><button class="btn primary" id="repMine">Annuler mon alerte</button><button class="btn" id="repClose">Fermer</button></div>`:`<div class="btnrow"><button class="btn" id="repConfirm">Toujours là</button><button class="btn primary" id="repResolve">C'est réglé</button></div><div class="btnrow"><button class="btn" id="repClose">Fermer</button></div>`}</div>`}
  return`<div class="card"><div class="lbl">Signalements en cours</div>${act.length?`<ul class="rlist">${act.sort((a,b)=>b.at-a.at).map(r=>`<li data-rid="${esc(r.id)}"><span class="rico" style="background:${rcol(r.type)}">${esc((RT[r.type]||RT.autre).l)}</span><span class="grow"><b>${esc((RT[r.type]||RT.autre).n)}</b><br><span class="small">${esc(r.label||'')} · ${ago(r.at)}</span></span></li>`).join('')}</ul>`:'<p class="note">Aucun signalement en cours.</p>'}<div class="btnrow"><button class="btn primary" id="repNewBtn">Signaler</button><button class="btn" id="repClose">Fermer</button></div></div>`}
function wireRep(on){const keep=()=>{const d=$('#repDur');if(d)repDraft.dur=d.value};
  document.querySelectorAll('[data-rt]').forEach(b=>{b.onpointerdown=e=>rtDragStart(e,b,keep)});
  document.querySelectorAll('[data-rt]').forEach(b=>b.onclick=()=>{if(rtDragged){rtDragged=false;return}keep();repDraft.type=b.dataset.rt;if(repDraft.at)repSend();else{state.pick='rep';state.sheet=null;renderSheet();setHint('Touche l\'endroit du problème')}});
  on('repMine',()=>{const r=REP.list.find(x=>x.id===state.repSel);if(r)repCancel(r)});
  on('repPlace',()=>{keep();state.pick='rep';state.sheet=null;renderSheet();setHint('Touche l\'endroit du problème')});
  on('repHere',()=>{keep();repDraft.at=state.from;state.sel=null;renderSheet();draw()});
  on('repCancel',()=>{state.sheet=null;state.sel=null;renderSheet();draw()});
  on('repSeeAll',()=>{keep();state.sheet='repList';renderSheet()});on('repNewBtn',()=>repOpen(null));
  on('repClose',()=>{state.sheet=null;state.repSel=null;renderSheet();draw()});
  on('repConfirm',()=>repAct('confirm'));on('repResolve',()=>repAct('resolve'));
  document.querySelectorAll('[data-rid]').forEach(li=>li.onclick=()=>{const r=repActive().find(x=>x.id===li.dataset.rid);if(!r)return;state.repSel=r.id;state.sheet='rep';renderSheet();requestAnimationFrame(()=>fit(r.x-10,r.y-10,r.x+10,r.y+10,10))})}
function repSend(){const at=repDraft.at,k=repDraft.type;if(!at||!k)return;const A=acct.who(),now=Date.now(),custom=isAdmin()&&repDraft.dur!==undefined&&repDraft.dur!=='',ttl=custom?Number(repDraft.dur):REP_TTL;
  // Déjà signalé tout près : on relance l'alerte existante (le serveur fait pareil)
  const same=repActive().find(x=>x.type===k&&Math.hypot(x.x-at.x,x.y-at.y)<=SAME_DIST);
  if(same&&!custom){same.conf=(same.conf||0)+1;same.exp=Math.max(same.exp||0,now+REP_TTL);REP.pend.push({action:'confirm',id:same.id});repSave();state.sheet=null;state.sel=null;renderSheet();repChanged();flash('Déjà signalé : alerte relancée pour 30 min.');repFlush();return}
  const r={id:'s'+now.toString(36)+Math.random().toString(36).slice(2,6),type:k,x:at.x,y:at.y,label:at.kind==='cell'&&!/^(Allée|Près)/.test(at.label)?nearLabel(at.x,at.y):at.label,note:'',ttl};
  REP.list.push(Object.assign({by:A?A.display||A.name:'',mine:true,at:now,exp:now+(ttl||3650*864e5),conf:0,local:true},r));REP.pend.push(Object.assign({action:'report'},r));repSave();
  state.sheet=null;state.sel=null;renderSheet();repChanged();flash('Alerte posée. Touche-la pour l\'annuler, glisse-la pour la déplacer.');repFlush()}
// Glisser un type de problème depuis la feuille ⚠ et le lâcher sur le plan à l'endroit voulu
let rtDragged=false;
function rtDragStart(e,b,keep){const k=b.dataset.rt,x0=e.clientX,y0=e.clientY;let ghost=null;rtDragged=false;
  const mv=ev=>{if(!ghost){if(Math.hypot(ev.clientX-x0,ev.clientY-y0)<10)return;rtDragged=true;keep();ghost=document.createElement('div');ghost.className='rghost';ghost.innerHTML=`<span class="rico" style="background:${rcol(k)}">${esc(RT[k].l)}</span>`;document.body.appendChild(ghost);$('#sheet').classList.add('dragging')}
    ghost.style.transform=`translate(${ev.clientX-20}px,${ev.clientY-56}px)`;ev.preventDefault()};
  const end=ev=>{removeEventListener('pointermove',mv);removeEventListener('pointerup',end);removeEventListener('pointercancel',end);if(!ghost)return;ghost.remove();$('#sheet').classList.remove('dragging');
    const r=cv.getBoundingClientRect(),cx=ev.clientX,cy=ev.clientY-36,over=document.elementFromPoint(ev.clientX,ev.clientY);
    if(ev.type==='pointerup'&&cx>=r.left&&cx<=r.right&&cy>=r.top&&cy<=r.bottom&&(over===cv||!over.closest('#sheet,.fab,.search,nav'))){const c=cellAt(cx,cy);if(c.x>=0&&c.y>=0&&c.x<W&&c.y<H){repDraft.type=k;repDraft.at=targetAt(c.x,c.y)||T.cell(c.x,c.y,nearLabel(c.x,c.y));repSend()}}
    setTimeout(()=>rtDragged=false,50)};
  addEventListener('pointermove',mv,{passive:false});addEventListener('pointerup',end);addEventListener('pointercancel',end)}
function repMove(r){r.label=nearLabel(r.x,r.y);const p=REP.pend.find(o=>o.action==='report'&&o.id===r.id);if(p){p.x=r.x;p.y=r.y;p.label=r.label}else{REP.pend=REP.pend.filter(o=>!(o.action==='move'&&o.id===r.id));REP.pend.push({action:'move',id:r.id,x:r.x,y:r.y,label:r.label})}
  repSave();repChanged();flash('Alerte déplacée : '+r.label+'.');repFlush()}
function repCancel(r){REP.list=REP.list.filter(x=>x!==r);if(r.local&&REP.pend.some(o=>o.action==='report'&&o.id===r.id))REP.pend=REP.pend.filter(o=>o.id!==r.id);else REP.pend.push({action:'resolve',id:r.id});state.sheet=null;state.repSel=null;repSave();renderSheet();repChanged();flash('Ton alerte est annulée.');repFlush()}
function repAct(action){const r=REP.list.find(x=>x.id===state.repSel);if(!r)return;const ttl=REP_TTL;
  if(action==='resolve'){REP.list=REP.list.filter(x=>x!==r);state.sheet=null;state.repSel=null}else{r.conf=(r.conf||0)+1;r.exp=Math.max(r.exp||0,Date.now()+ttl)}
  REP.pend.push({action,id:r.id});repSave();renderSheet();repChanged();flash(action==='resolve'?'Merci, signalement retiré pour tout le monde.':'Merci, signalement confirmé.');repFlush()}
function repApply(res){if(!res||!res.ok)return;if(res.same){REP.ver=res.ver;return}
  const pend=new Set(REP.pend.filter(o=>o.action==='report').map(o=>o.id)),gone=new Set(REP.pend.filter(o=>o.action==='resolve').map(o=>o.id));
  REP.list=(res.reports||[]).filter(r=>!gone.has(r.id)).concat(REP.list.filter(r=>r.local&&pend.has(r.id)));REP.ver=res.ver;
  REP.pend.filter(o=>o.action==='move').forEach(o=>{const r=REP.list.find(x=>x.id===o.id);if(r){r.x=o.x;r.y=o.y;r.label=o.label}});
  if(Array.isArray(res.plan)){const pp=REP.pend.filter(o=>o.action==='plan_set').map(planRow);SHARED=res.plan.filter(r=>!pp.some(p=>p.id===r.id)).concat(pp);store.set('plan',SHARED);applyPlan()}
  // FAQ, annonces et allées : la version du serveur, plus ce qui attend encore d'être envoyé.
  if(Array.isArray(res.faq)){const pf=REP.pend.filter(o=>o.action==='faq_set');FAQL=res.faq.filter(r=>!pf.some(p=>p.id===r.id)).concat(pf.filter(p=>!p.deleted).map(faqRow));store.set('faq',FAQL)}
  if(Array.isArray(res.ann)){const pa=REP.pend.filter(o=>o.action==='announce');ANNL=res.ann.filter(r=>!pa.some(p=>p.id===r.id)).concat(pa.filter(p=>!p.deleted).map(annRow));store.set('ann',ANNL);renderAnn()}
  if(Array.isArray(res.quizzes)){const pq=REP.pend.filter(o=>o.action==='quiz_set');QUIZL=res.quizzes.filter(z=>!pq.some(p=>p.id===z.id)).concat(pq.filter(p=>!p.deleted).map(quizRow));store.set('quizzes',QUIZL);if(curView==='Profil')renderQuizCard()}
  if(res.settings&&Object.keys(res.settings).length&&!REP.pend.some(o=>o.action==='settings_set')&&JSON.stringify(res.settings)!==JSON.stringify(GSET)){GSET=res.settings;store.set('gset',GSET);applyGset();store.set('quota',S);$('#setgrid').dataset.ok='';if(curView==='Profil')renderProfil();if(curView==='Prod')renderProd()}
  if(Array.isArray(res.aisles)){const o={};res.aisles.forEach(a=>o[a.id]={st:a.st,note:a.note,by:a.by});REP.pend.filter(p=>p.action==='aisle_set').forEach(p=>{if(p.st==='normal')delete o[p.aid];else o[p.aid]={st:p.st,note:p.note}});setAOV(o)}
  repSave();repChanged();
  if(state.sheet==='rep'||state.sheet==='repList')renderSheet();if(curView==='Profil')renderAdmin()}
async function repFlush(){const A=acct.who();if(repFlushing||!A)return;repFlushing=true;
  try{while(REP.pend.length){const res=await acct.call(Object.assign({name:A.name,hash:A.hash},REP.pend[0]));if(!res.ok&&(res.error==='action'||res.error==='server')){REP.off=true;break}
      if(!res.ok&&res.error==='forbidden'){const op=REP.pend[0];if(op.action==='plan_set'){SHARED=SHARED.filter(r=>r.id!==op.id);store.set('plan',SHARED);applyPlan();draw()}REP.ver=0;flash('Action réservée aux administrateurs.')}REP.pend.shift();repSave();if(res.ok){REP.off=false;REP.okAt=Date.now();repApply(res)}syncPill()}}
  catch(e){/* pas de réseau : on réessaiera à la prochaine actualisation */}finally{repFlushing=false;syncPill()}}
async function repPull(force){if(document.hidden&&!force)return;REP.t=Date.now();if(REP.pend.length)await repFlush();
  const A=acct.who();if(!A){syncPill();return}
  try{const res=await acct.call({action:'reports',since:REP.ver,name:A.name,hash:A.hash});if(res.ok){REP.off=false;REP.okAt=Date.now();store.set('repok',REP.okAt);repApply(res)}else REP.off=true}catch(e){}
  repChanged();syncPill()}
setInterval(()=>repPull(),180000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-REP.t>170000)repPull()});
addEventListener('online',()=>repPull(true));
$('#repBtn').onclick=()=>repOpen(state.sel&&state.sel.kind?state.sel:null);

/* --- Administrateurs (rôle donné par le serveur, jamais par l'appli seule) --- */
const isAdmin=()=>{const A=acct.who();return!!(A&&A.admin)};
const planRow=op=>({id:op.id,type:op.type,name:op.pname,sub:op.sub,x:op.x,y:op.y,deleted:!!op.deleted});
let PE={};
const PE_TYPES=['imprimante','filmeuse','depalettiseur','chargeur','bureau','pause','vestiaire','dechets','autre'];
function pEditOpen(o){if(curView!=='Plan')show('Plan');PE=o;state.sel={x:o.x,y:o.y};state.sheet='pedit';renderSheet();draw()}
function pEditHtml(){return`<div class="card"><div class="lbl">${PE.isNew?'Nouveau repère commun':'Modifier le repère'} · admin</div>
  <select class="inp" id="peType">${PE_TYPES.map(k=>`<option value="${k}"${PE.type===k?' selected':''}>${esc(POI_TYPES[k])}</option>`).join('')}</select>
  <input class="inp" id="peName" maxlength="60" placeholder="Nom (ex. Dépalettiseur H)" value="${esc(PE.name||'')}"><input class="inp" id="peSub" maxlength="80" placeholder="Détail (ex. 2 palettes)" value="${esc(PE.sub||'')}">
  <div class="small">Position : <b>${esc(nearLabel(PE.x,PE.y))}</b></div>
  <div class="btnrow"><button class="btn" id="peMove">Déplacer</button>${PE.isNew?'':`<button class="btn" id="peDel" style="color:var(--bad)">${PE.delAsk?'Confirmer la suppression':'Supprimer'}</button>`}</div>
  <div class="btnrow"><button class="btn primary" id="peSave">Enregistrer pour tous</button><button class="btn" id="peCancel">Annuler</button></div></div>`}
function wirePEdit(on){const keep=()=>{const t=$('#peType');if(!t)return;PE.type=t.value;PE.name=$('#peName').value.trim();PE.sub=$('#peSub').value.trim()};
  on('peMove',()=>{keep();state.pick='pmove';state.sheet=null;renderSheet();setHint('Touche le nouvel emplacement')});
  on('peSave',()=>{keep();if(!PE.name){PE.name=POI_TYPES[PE.type]}planSet(PE,false)});
  on('peDel',()=>{keep();if(!PE.delAsk){PE.delAsk=true;renderSheet();return}planSet(PE,true)});
  on('peCancel',()=>{state.sheet=null;state.sel=null;state.pick=null;renderSheet();draw()})}
function planSet(o,deleted){const op={action:'plan_set',id:o.id||('c'+Date.now().toString(36)+Math.random().toString(36).slice(2,5)),type:o.type,pname:o.name,sub:o.sub||'',x:o.x,y:o.y,deleted:deleted?1:0};
  SHARED=SHARED.filter(r=>r.id!==op.id).concat([planRow(op)]);store.set('plan',SHARED);applyPlan();REP.pend.push(op);repSave();
  state.sheet=null;state.sel=null;renderSheet();draw();flash(deleted?'Repère supprimé pour tous.':'Repère enregistré pour tous.');repFlush()}

/* --- Allées : fermée, sens inversé ou sans sens (administrateurs), pour tout le monde --- */
const faqRow=op=>({id:op.id,q:op.q,keys:op.keys,a:op.a});
const annRow=op=>({id:op.id,text:op.text,level:op.level,exp:op.ttl>0?Date.now()+op.ttl:0,by:'',at:Date.now(),local:true});
function setAOV(o){if(JSON.stringify(o)===JSON.stringify(AOV))return;AOV=o;store.set('aov',AOV);if(W){buildOneWay();buildPen();if(state.from&&state.to&&!tour)computeRoute()}draw()}
let AE=null;
const AST={normal:'Sens normal',inverse:'Sens inversé',libre:'Sans sens imposé',fermee:'Allée fermée'};
function aisleEditOpen(id){if(!AISLES.get(id))return;const o=AOV[id]||{};AE={id,st:o.st||'normal',note:o.note||''};if(curView!=='Plan')show('Plan');state.sheet='aisle';renderSheet();draw()}
function aisleEditHtml(){const a=AISLES.get(AE.id)||{};return`<div class="card"><div class="lbl">Allée ${esc(AE.id)} · admin</div><div class="small">Sens habituel (serpent) : <b>${a.base?SENS_TXT[a.base]:'aucun'}</b></div>
  <div class="seg seg4">${Object.entries(AST).map(([k,l])=>`<button data-ast="${k}" aria-pressed="${AE.st===k}">${l}</button>`).join('')}</div>
  <input class="inp" id="aeNote" maxlength="100" placeholder="Raison (facultatif), ex. travaux, inventaire" value="${esc(AE.note)}">
  <div class="btnrow"><button class="btn primary" id="aeSave">Enregistrer pour tous</button><button class="btn" id="aeCancel">Annuler</button></div></div>`}
function wireAisle(on){const keep=()=>{const n=$('#aeNote');if(n&&AE)AE.note=n.value.trim()};
  document.querySelectorAll('[data-ast]').forEach(b=>b.onclick=()=>{keep();AE.st=b.dataset.ast;renderSheet()});
  on('aeSave',()=>{keep();aisleSet(AE)});on('aeCancel',()=>{AE=null;state.sheet=null;renderSheet();draw()})}
function aisleSet(o){const op={action:'aisle_set',aid:o.id,st:o.st,note:o.note||''},n=Object.assign({},AOV);if(o.st==='normal')delete n[o.id];else n[o.id]={st:o.st,note:op.note};
  REP.pend.push(op);repSave();AE=null;state.sheet=null;state.sel=null;setAOV(n);renderSheet();flash(o.st==='normal'?'Allée '+o.id+' remise en sens normal.':'Allée '+o.id+' : '+AST[o.st].toLowerCase()+' pour tous.');repFlush();if(curView==='Profil')renderAdmin()}

/* --- Alerte sur le trajet : un danger signalé près de l'itinéraire fait vibrer le téléphone (une fois par trajet) --- */
const ALERT={key:'',seen:new Set(),list:[],closed:[]};
const isRouteDanger=r=>!!(RT[r.type]||{}).danger||r.type==='eclairage';
function routeAlert(){if(!W)return;const cells=tour?(tour.legs[tour.cur]||{}).cells:state.route&&state.route.cells;const key=state.to?(state.to.label+'|'+(state.from?state.from.label:'')):'';
  if(key!==ALERT.key){ALERT.key=key;ALERT.seen=new Set()}
  ALERT.list=cells?GP.alertsOnPath(cells,W,repActive(),isRouteDanger,2):[];
  ALERT.closed=cells?[...AISLES.values()].filter(a=>a.st==='fermee'&&a.corr&&cells.some(c=>a.corr.has(c))):[];
  const fresh=ALERT.list.filter(r=>!ALERT.seen.has(r.id));if(!fresh.length)return;fresh.forEach(r=>ALERT.seen.add(r.id));
  try{if(!document.hidden&&navigator.vibrate)navigator.vibrate([200,100,200])}catch(e){}
  flash('⚠ '+(RT[fresh[0].type]||RT.autre).n+' sur ton trajet'+(fresh.length>1?' (+'+(fresh.length-1)+')':''))}
function alertHtml(){let h='';
  if(ALERT.list.length)h+=`<div class="ralert">⚠ <b>Sur ton trajet :</b> ${ALERT.list.map(r=>`${esc((RT[r.type]||RT.autre).n)} <span class="small">(${esc(r.label||'')}, ${ago(r.at)})</span>`).join(' · ')}</div>`;
  if(ALERT.closed.length)h+=`<div class="ralert">⛔ Allée fermée sur le trajet : ${ALERT.closed.map(a=>esc(a.id)).join(', ')}</div>`;return h}

/* --- Indicateur de synchro : dernière actualisation et envois en attente --- */
function syncPill(){const e=$('#syncPill');if(!e)return;const A=acct.who(),n=REP.pend.length+(A&&A.pending?1:0),on=navigator.onLine!==false;
  let t=!on?'Hors ligne':REP.off?'Serveur pas à jour':REP.okAt?'Actualisé '+ago(REP.okAt):'Pas encore actualisé';if(n)t+=' · '+n+' en attente';
  e.textContent=t;e.classList.toggle('off',!on||REP.off||n>0);e.hidden=on&&!REP.off&&!n&&!!REP.okAt&&Date.now()-REP.okAt<10*60e3;e.title=n?'Les envois partiront dès que le réseau revient. Touche pour actualiser.':'Touche pour actualiser maintenant'}
$('#syncPill').onclick=()=>{$('#syncPill').textContent='Actualisation…';repPull(true)};
setInterval(syncPill,20000);addEventListener('online',syncPill);addEventListener('offline',syncPill);

/* --- Annonces des administrateurs : bandeau en haut, masquable --- */
const annActive=()=>{const now=Date.now();return ANNL.filter(a=>!a.exp||a.exp>now)};
function renderAnn(){const el=$('#annBar');const list=annActive().filter(a=>!ANNREAD.includes(a.id));el.hidden=!list.length;
  el.innerHTML=list.map(a=>`<div class="ann${a.level==='alerte'?' alerte':''}"><span class="grow">${a.level==='alerte'?'⚠ ':''}${esc(a.text)}</span><button data-annx="${esc(a.id)}" aria-label="Masquer cette annonce">✕</button></div>`).join('');
  el.querySelectorAll('[data-annx]').forEach(b=>b.onclick=()=>{ANNREAD=ANNREAD.concat(b.dataset.annx).slice(-80);store.set('annlu',ANNREAD);renderAnn()})}
setInterval(renderAnn,60000);

/* --- Quiz créés par les administrateurs : liste pour tous, scores enregistrés avec le compte --- */
let QUIZL=store.get('quizzes',[]);
const quizRow=op=>({id:op.id,title:op.title,qs:op.qs,at:Date.now()});
const myQ=id=>(QZ.byId||{})[id]||null;
const qzTxt=r=>r?r.s+'/'+r.n:'—';
function quizRun(id){const Z=QUIZL.find(z=>z.id===id);if(!Z)return;
  // Bonne réponse placée en premier puis mélange (questions et réponses)
  const qs=GP.quizPick(Z.qs.map(x=>({q:x.q,o:[x.o[x.ok]].concat(x.o.filter((_,j)=>j!==x.ok))})),Z.qs.length);let i=0,score=0,done=false;
  const step=()=>{if(i>=qs.length)return end();const q=qs[i];done=false;
    openModal(`<h2 class="mtitle">${esc(Z.title)}</h2><div class="qprog"><i style="width:${i/qs.length*100}%"></i></div><p class="small" style="margin:0">${i+1}/${qs.length}</p><p style="font-size:18px;font-weight:700;margin:0">${esc(q.q)}</p><div class="qopts">${q.o.map((o,j)=>`<button data-qo="${j}">${esc(o)}</button>`).join('')}</div><button class="btn primary" id="qNext" hidden>${i+1<qs.length?'Suivante':'Terminer'}</button>`);
    document.querySelectorAll('[data-qo]').forEach(b=>b.onclick=()=>{if(done)return;done=true;const j=+b.dataset.qo;if(j===q.ok)score++;
      document.querySelectorAll('[data-qo]').forEach(x=>{const k=+x.dataset.qo;if(k===q.ok)x.classList.add('ok');else if(k===j)x.classList.add('ko')});$('#qNext').hidden=false;$('#qNext').focus()});
    $('#qNext').onclick=()=>{i++;step()}};
  const end=()=>{const res={s:score,n:qs.length,at:Date.now()},cur=myQ(id)||{n:0};QZ.byId=QZ.byId||{};
    QZ.byId[id]={last:res,best:!cur.best||score/qs.length>=cur.best.s/cur.best.n?res:cur.best,n:(cur.n||0)+1};QZ.at=Date.now();store.set('quiz2',QZ);if(window.acct)acct.dirty();
    openModal(`<h2 class="mtitle">${esc(Z.title)}</h2><div class="big" style="text-align:center;font-size:56px">${score}/${qs.length}</div><div class="btnrow"><button class="btn primary" id="qAgain">Recommencer</button><button class="btn" id="qEnd">Fermer</button></div>`);
    $('#qAgain').onclick=()=>quizRun(id);$('#qEnd').onclick=()=>closeModal();if(curView==='Profil')renderQuizCard()};
  step()}
function renderQuizCard(){const el=$('#quizCard');el.hidden=!QUIZL.length;if(!QUIZL.length){el.innerHTML='';return}
  el.innerHTML=`<div class="lbl">Quiz</div><ul class="list">${QUIZL.map(z=>{const m=myQ(z.id);return`<li><span class="grow"><b>${esc(z.title)}</b><br><span class="small">${z.qs.length} question${z.qs.length>1?'s':''}${m?' · meilleur '+qzTxt(m.best):''}</span></span><button class="btn${m?'':' primary'}" data-qz="${esc(z.id)}" style="padding:8px 12px">${m?'Refaire':'Commencer'}</button></li>`}).join('')}</ul>`;
  el.querySelectorAll('[data-qz]').forEach(b=>b.onclick=()=>quizRun(b.dataset.qz))}
/* Éditeur de quiz (admin) */
let QE=null;
function quizEdit(id){const z=id&&QUIZL.find(x=>x.id===id);QE=z?{id:z.id,title:z.title,qs:z.qs.map(x=>({q:x.q,o:x.o.slice(),ok:x.ok}))}:{id:null,title:'',qs:[{q:'',o:['',''],ok:0}]};quizEditRender()}
function quizEditKeep(){if(!QE||!$('#qeT'))return;QE.title=$('#qeT').value;document.querySelectorAll('[data-qeq]').forEach(e=>QE.qs[+e.dataset.qeq].q=e.value);
  document.querySelectorAll('[data-qeo]').forEach(e=>{const[i,j]=e.dataset.qeo.split('-').map(Number);QE.qs[i].o[j]=e.value});
  document.querySelectorAll('[data-qek]:checked').forEach(e=>{const[i,j]=e.dataset.qek.split('-').map(Number);QE.qs[i].ok=j})}
function quizEditRender(msg){openModal(`<h2 class="mtitle">${QE.id?'Modifier le quiz':'Nouveau quiz'}</h2><input class="inp" id="qeT" maxlength="80" placeholder="Titre" value="${esc(QE.title)}">
  ${QE.qs.map((x,i)=>`<div class="sub"><div class="hrow"><b>Question ${i+1}</b>${QE.qs.length>1?`<button class="linkbtn" style="color:var(--bad)" data-qedel="${i}">Retirer</button>`:''}</div><input class="inp" data-qeq="${i}" maxlength="200" placeholder="Question" value="${esc(x.q)}">
    ${x.o.map((o,j)=>`<div class="srow" style="margin-top:6px"><input type="radio" name="qk${i}" data-qek="${i}-${j}" ${x.ok===j?'checked':''} aria-label="Bonne réponse" style="width:22px;height:22px;flex:none"><input class="inp" data-qeo="${i}-${j}" maxlength="120" placeholder="Réponse ${j+1}" value="${esc(o)}"></div>`).join('')}
    ${x.o.length<4?`<button class="linkbtn" data-qeadd="${i}">+ Réponse</button>`:''}</div>`).join('')}
  <button class="btn" id="qeAddQ">+ Question</button>${msg?`<p class="note" style="color:var(--bad)">${esc(msg)}</p>`:''}
  <div class="btnrow"><button class="btn primary" id="qeSave">Enregistrer</button>${QE.id?`<button class="btn" id="qeDel" style="color:var(--bad)">${QE.delAsk?'Confirmer':'Supprimer'}</button>`:''}</div>`);
  document.querySelectorAll('[data-qedel]').forEach(b=>b.onclick=()=>{quizEditKeep();QE.qs.splice(+b.dataset.qedel,1);quizEditRender()});
  document.querySelectorAll('[data-qeadd]').forEach(b=>b.onclick=()=>{quizEditKeep();QE.qs[+b.dataset.qeadd].o.push('');quizEditRender()});
  $('#qeAddQ').onclick=()=>{quizEditKeep();QE.qs.push({q:'',o:['',''],ok:0});quizEditRender()};
  $('#qeSave').onclick=()=>{quizEditKeep();const qs=QE.qs.map(x=>{const o=x.o.map(s=>s.trim()),good=o[x.ok];const f=o.filter(Boolean);return{q:x.q.trim(),o:f,ok:f.indexOf(good)}}).filter(x=>x.q||x.o.length);
    if(!QE.title.trim())return quizEditRender('Indique un titre.');if(!qs.length||qs.some(x=>!x.q||x.o.length<2||x.ok<0))return quizEditRender('Chaque question doit avoir un texte, au moins 2 réponses et une bonne réponse cochée.');
    const op={action:'quiz_set',id:QE.id||('z'+Date.now().toString(36)),title:QE.title.trim(),qs};QUIZL=QUIZL.filter(z=>z.id!==op.id).concat(quizRow(op));store.set('quizzes',QUIZL);QE=null;closeModal(true);admPush(op,'Quiz enregistré.');renderQuizCard()};
  const d=$('#qeDel');if(d)d.onclick=()=>{if(!QE.delAsk){quizEditKeep();QE.delAsk=true;quizEditRender();return}const id=QE.id,z=QUIZL.find(x=>x.id===id);QUIZL=QUIZL.filter(x=>x.id!==id);store.set('quizzes',QUIZL);QE=null;closeModal(true);admPush({action:'quiz_set',id,title:z?z.title:'',qs:z?z.qs:[],deleted:1},'Quiz supprimé.');renderQuizCard()}}

/* --- Quai : imprimante, filmeuse et dépalettiseur les plus proches (à pied, hors matériel signalé HS) --- */
let NEAR_LAST=[];
function nearFrom(t){if(t._near)return t._near;const src=cellOf(t);if(src<0)return[];const{dist}=dijkstra(src,null),out=[];
  for(const type of['imprimante','filmeuse','depalettiseur']){let best=null,bd=Infinity;for(const p of PRINTERS.concat(POIS)){if(p.type!==type||hsNear(p,type))continue;const pt=T.poi(p);for(const g of goalsOf(pt))if(dist[g]<bd){bd=dist[g];best=pt}}if(best)out.push({type,t:best,len:bd})}
  t._near=out;return out}
function nearHtml(t){const n=nearFrom(t);NEAR_LAST=n;if(!n.length)return'';return`<div class="near"><div class="lbl">Au plus près de ce quai</div>${n.map((x,i)=>`<div class="row"><span class="grow"><b>${esc(x.t.label)}</b> <span class="small">· ${Math.round(x.len)} m</span></span><button class="linkbtn" data-ngo="${i}">Y aller</button></div>`).join('')}</div>`}

/* --- Admin : comptes des collaborateurs --- */
const ADM={list:null,open:null,loading:false,err:'',sec:{},d:{},stats:null,sLoading:false,sErr:'',fEdit:null,fErr:'',roleAsk:null};
const rateQ=(q,f)=>(q.set&&q.set.rate&&q.set.rate[f])||S.set.rate[f]||100;
const hOfQ=(q,x)=>x.f==='autre'?(x.min||0)/60:x.n/rateQ(q,x.f);
function calcQ(q,k){const e=(q.data||{})[k]||[];let h=0,c=0;e.forEach(x=>{h+=hOfQ(q,x);if(x.f!=='autre')c+=x.n});return{h,c,e}}
const dhQ=(q,k)=>{const x=(q.hrs||{})[k];return x>0?x:((q.set&&q.set.h)||7)};
function monthQ(q,k){const pre=k.slice(0,7);let H=0,Wh=0,n=0;Object.keys(q.data||{}).forEach(d=>{if(d.slice(0,7)===pre){const c=calcQ(q,d);if(c.e.length){H+=c.h;Wh+=dhQ(q,d);n++}}});return{avg:Wh?H/Wh:0,n}}
const mLabelQ=(q,x)=>x.f==='autre'?esc(x.label||'Autre')+(x.start?' · '+esc(x.start)+'–'+esc(x.end):'')+' · '+fd(x.min||1):nameOf(x.f)+' '+f0(x.n)+' · '+fd(x.n/rateQ(q,x.f)*60);
async function admCall(o){const A=acct.who();if(!A)throw'missing';const r=await acct.call(Object.assign({name:A.name,hash:A.hash},o));if(!r.ok)throw r.error;return r}
const admErr=e=>e==='forbidden'?'Accès refusé : ce compte n\'est pas administrateur.':e==='action'||e==='unknown'?'Le serveur n\'est pas encore à jour.':acct.err(e)||'Chargement impossible (réseau).';
async function admLoad(){ADM.loading=true;ADM.err='';renderAdmin();
  try{const r=await admCall({action:'admin_accounts'});ADM.list=r.accounts.sort((a,b)=>a.name.localeCompare(b.name,'fr'))}catch(e){ADM.err=admErr(e)}
  ADM.loading=false;renderAdmin()}
async function admRole(a){const make=!a.admin;try{const r=await admCall({action:'admin_set_role',target:a.name,admin:make});ADM.list=r.accounts.sort((x,y)=>x.name.localeCompare(y.name,'fr'));flash(make?a.name+' est maintenant administrateur.':a.name+' n\'est plus administrateur.')}catch(e){ADM.err=admErr(e)}renderAdmin()}
async function admStats(){ADM.sLoading=true;ADM.sErr='';renderAdmin();try{ADM.stats=(await admCall({action:'admin_report_stats'})).stats}catch(e){ADM.sErr=admErr(e)}ADM.sLoading=false;renderAdmin()}
function admPush(op,msg){REP.pend.push(op);repSave();flash(msg);repFlush();renderAdmin()}
function annPublish(){const t=(ADM.d.annT||'').trim();if(!t){ADM.err='';const x=$('#annT');if(x)x.focus();return}const op={action:'announce',id:'a'+Date.now().toString(36),text:t.slice(0,300),level:ADM.d.annL==='alerte'?'alerte':'info',ttl:Number(ADM.d.annD==null?86400000:ADM.d.annD)};
  ANNL=ANNL.concat(annRow(op));store.set('ann',ANNL);ADM.d.annT='';renderAnn();admPush(op,'Annonce publiée pour tous.')}
function annRemove(id){const a=ANNL.find(x=>x.id===id);if(!a)return;ANNL=ANNL.filter(x=>x.id!==id);store.set('ann',ANNL);renderAnn();admPush({action:'announce',id,text:a.text,level:a.level,ttl:0,deleted:1},'Annonce retirée.')}
function faqSave(){const q=(ADM.d.fq||'').trim(),a=(ADM.d.fa||'').trim(),k=(ADM.d.fk||'').trim();if(!a||(!q&&!k)){ADM.fErr='Indique une question (ou des mots-clés) et une réponse.';renderAdmin();return}
  const op={action:'faq_set',id:ADM.fEdit||('q'+Date.now().toString(36)),q:q.slice(0,160),keys:k.slice(0,200),a:a.slice(0,1500)};FAQL=FAQL.filter(x=>x.id!==op.id).concat(faqRow(op));store.set('faq',FAQL);
  ADM.d.fq=ADM.d.fa=ADM.d.fk='';ADM.fEdit=null;ADM.fErr='';admPush(op,'Réponse enregistrée : l\'assistant l\'utilise pour tous.')}
function faqDel(id){const f=FAQL.find(x=>x.id===id);if(!f)return;FAQL=FAQL.filter(x=>x.id!==id);store.set('faq',FAQL);admPush({action:'faq_set',id,q:f.q,keys:f.keys,a:f.a,deleted:1},'Réponse supprimée.')}
const ADM_D=[['','Durée…'],['28800000','8 heures'],['86400000','24 heures'],['259200000','3 jours'],['604800000','7 jours'],['0','Jusqu\'à ce que je la retire']];
function renderAdmin(){const el=$('#adminCard');if(!el)return;if(!isAdmin()){el.hidden=true;return}el.hidden=false;
  // Pas de rafraîchissement pendant la saisie (l'actualisation toutes les 3 min effacerait le texte en cours)
  if(el.contains(document.activeElement)&&/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))return;
  const k=todayK(),mon=monday(new Date()),me=(acct.who()||{}).name,op=s=>ADM.sec[s]?' open':'';
  const rows=(ADM.list||[]).map((a,i)=>{const q=a.quota||{},c=calcQ(q,k),p=c.h/dhQ(q,k),m=monthQ(q,k),open=ADM.open===a.name,qz=a.quiz||{};
    let det='';if(open){const days=[];for(let j=0;j<6;j++){const d=new Date(mon);d.setDate(d.getDate()+j);const dk=iso(d),cc=calcQ(q,dk);days.push(`<tr><td>${DJ[j]} ${d.getDate()}</td><td>${cc.e.length?Math.round(cc.h/dhQ(q,dk)*100)+' % · '+f0(cc.c)+' colis':'—'}</td></tr>`)}
      det=`<table class="tbl">${days.join('')}</table><div class="lbl">Missions du jour</div><div class="mchips">${c.e.length?c.e.map(x=>`<span class="mchip" style="padding-right:10px">${mLabelQ(q,x)}</span>`).join(''):'<span class="small">Aucune mission aujourd\'hui.</span>'}</div>
      ${QUIZL.length?`<div class="small">${QUIZL.map(z=>{const r=(qz.byId||{})[z.id];return esc(z.title)+' : '+(r?qzTxt(r.best):'—')}).join(' · ')}</div>`:''}
      ${a.name===me?'':`<button class="btn" data-role="${i}" style="${a.admin?'color:var(--bad)':''}">${ADM.roleAsk===a.name?'Confirmer':a.admin?'Retirer les droits administrateur':'Nommer administrateur'}</button>`}`}
    return`<li><div class="atop" data-acc="${i}"><span class="grow"><b>${esc(a.name)}</b>${a.admin?' <span class="chip dyn">Admin</span>':''}<br><span class="small">Aujourd'hui ${c.e.length?Math.round(p*100)+' % · '+f0(c.c)+' colis':'—'} · mois ${m.n?Math.round(m.avg*100)+' %':'—'}${a.updated?' · synchro '+ago(a.updated):''}</span></span><span class="small">${open?'−':'+'}</span></div>${det}</li>`}).join('');
  const st=ADM.stats,mx=a=>Math.max(1,...a.map(x=>x.n)),bars=(arr,lab)=>arr.length?arr.map(x=>`<div class="hbar"><span title="${esc(lab(x))}">${esc(lab(x))}</span><i style="width:${Math.max(6,x.n/mx(arr)*100)}%"></i><b>${x.n}</b></div>`).join(''):'<p class="note">Aucun.</p>';
  const typesOf=x=>Object.entries(x.types||{}).sort((a,b)=>b[1]-a[1]).map(([t,n])=>(RT[t]||RT.autre).n+(n>1?' ×'+n:'')).join(', ');
  const stats=st?`<div class="kpis"><div class="kpi"><b>${st.total}</b><span>en ${st.days} j</span></div><div class="kpi"><b>${st.active}</b><span>en cours</span></div><div class="kpi"><b>${st.avgResMin?fd(st.avgResMin):'—'}</b><span>pour régler</span></div></div>
    <div class="lbl">Par type</div>${bars(st.types,x=>(RT[x.k]||RT.autre).n)}<div class="lbl">Lieux les plus signalés</div>${bars(st.places,x=>x.k+(typesOf(x)?' — '+typesOf(x):''))}<div class="lbl">Plus actifs</div>${bars(st.users,x=>x.k)}`:'';
  const anns=annActive(),aov=Object.entries(AOV);
  el.innerHTML=`<div class="lbl">Administration</div>
  <details class="sub" data-sec="acc"${op('acc')}><summary>Comptes collaborateurs${ADM.list?' ('+ADM.list.length+')':''}</summary>${ADM.list?`<ul class="acc">${rows||'<li class="small">Aucun compte.</li>'}</ul>`:''}${ADM.err?`<p class="note" style="color:var(--bad)">${esc(ADM.err)}</p>`:''}<button class="btn" id="admLoad"${ADM.loading?' disabled':''}>${ADM.loading?'Chargement…':ADM.list?'Actualiser':'Voir les comptes'}</button></details>
  <details class="sub" data-sec="quiz"${op('quiz')}><summary>Quiz (${QUIZL.length})</summary>${QUIZL.length?`<ul class="list">${QUIZL.map(z=>{const done=(ADM.list||[]).map(a=>[a.name,((a.quiz||{}).byId||{})[z.id]]).filter(x=>x[1]);return`<li><span class="grow"><b>${esc(z.title)}</b><br><span class="small">${z.qs.length} q.${ADM.list?' · '+done.length+' fait'+(done.length>1?'s':''):''}${done.length?' — '+done.map(x=>esc(x[0])+' '+qzTxt(x[1].best)).join(', '):''}</span></span><button class="linkbtn" data-qzed="${esc(z.id)}">Modifier</button></li>`}).join('')}</ul>`:''}<button class="btn primary" id="qzNew">Créer un quiz</button></details>
  <details class="sub" data-sec="top"${op('top')}><summary>Top signalements (30 jours)</summary>${stats}${ADM.sErr?`<p class="note" style="color:var(--bad)">${esc(ADM.sErr)}</p>`:''}<button class="btn" id="admStats"${ADM.sLoading?' disabled':''}>${ADM.sLoading?'Chargement…':st?'Actualiser':'Voir le top'}</button></details>
  <details class="sub" data-sec="ann"${op('ann')}><summary>Annonces${anns.length?' ('+anns.length+')':''}</summary>
    <textarea class="inp" id="annT" data-d="annT" maxlength="300" placeholder="Ex. Quai 14 fermé aujourd'hui" style="min-height:70px;font-family:inherit">${esc(ADM.d.annT||'')}</textarea>
    <div class="btnrow"><select class="inp" data-d="annL" style="flex:1"><option value="info">Information</option><option value="alerte"${ADM.d.annL==='alerte'?' selected':''}>Alerte (rouge)</option></select><select class="inp" data-d="annD" style="flex:1">${ADM_D.slice(1).map(([v,l])=>`<option value="${v}"${String(ADM.d.annD==null?'86400000':ADM.d.annD)===v?' selected':''}>${l}</option>`).join('')}</select></div>
    <button class="btn primary" id="annGo">Publier pour tous</button>
    ${anns.length?`<ul class="list" style="margin-top:8px">${anns.map(a=>`<li><span class="grow">${a.level==='alerte'?'⚠ ':''}${esc(a.text)}<br><span class="small">${a.exp?'jusqu\'au '+new Date(a.exp).toLocaleString('fr-FR',{weekday:'short',hour:'2-digit',minute:'2-digit'}):'sans fin'}${a.by?' · '+esc(a.by):''}</span></span><button class="linkbtn" style="color:var(--bad)" data-annrm="${esc(a.id)}">Retirer</button></li>`).join('')}</ul>`:''}</details>
  <details class="sub" data-sec="faq"${op('faq')}><summary>Réponses de l'assistant (${FAQL.length})</summary>
    ${FAQL.length?`<ul class="list">${FAQL.map(f=>`<li><span class="grow"><b>${esc(f.q||f.keys)}</b><br><span class="small">${esc(String(f.a).slice(0,90))}${String(f.a).length>90?'…':''}</span></span><button class="linkbtn" data-fed="${esc(f.id)}">Modifier</button><button class="linkbtn" style="color:var(--bad)" data-fdel="${esc(f.id)}">Suppr.</button></li>`).join('')}</ul>`:''}
    <div class="lbl" style="margin-top:6px">${ADM.fEdit?'Modifier la réponse':'Nouvelle réponse'}</div><input class="inp" data-d="fq" maxlength="160" placeholder="Question, ex. Où ranger les palettes vides ?" value="${esc(ADM.d.fq||'')}"><input class="inp" data-d="fk" maxlength="200" placeholder="Mots-clés séparés par des virgules, ex. palette vide, palettes vides" value="${esc(ADM.d.fk||'')}"><textarea class="inp" data-d="fa" maxlength="1500" placeholder="Réponse" style="min-height:80px;font-family:inherit">${esc(ADM.d.fa||'')}</textarea>
    ${ADM.fErr?`<p class="note" style="color:var(--bad)">${esc(ADM.fErr)}</p>`:''}<div class="btnrow"><button class="btn primary" id="faqGo">Enregistrer</button>${ADM.fEdit?'<button class="btn" id="faqNo">Annuler</button>':''}</div></details>
  <details class="sub" data-sec="aisle"${op('aisle')}><summary>Allées fermées / sens modifiés${aov.length?' ('+aov.length+')':''}</summary>
    ${aov.length?`<ul class="list">${aov.map(([id,o])=>`<li><span class="grow"><b>${esc(id)}</b> · ${esc(AST[o.st]||o.st)}${o.note?'<br><span class="small">'+esc(o.note)+'</span>':''}</span><button class="linkbtn" data-aed="${esc(id)}">Modifier</button><button class="linkbtn" data-arst="${esc(id)}">Rétablir</button></li>`).join('')}</ul>`:'<p class="note">Aucune. Touche une allée sur le plan pour la modifier.</p>'}</details>`;
  el.querySelectorAll('details[data-sec]').forEach(d=>d.addEventListener('toggle',()=>{ADM.sec[d.dataset.sec]=d.open;if(d.open&&(d.dataset.sec==='acc'||d.dataset.sec==='quiz')&&!ADM.list&&!ADM.loading)admLoad();if(d.open&&d.dataset.sec==='top'&&!ADM.stats&&!ADM.sLoading)admStats()}));
  el.querySelectorAll('[data-d]').forEach(x=>{const f=()=>{ADM.d[x.dataset.d]=x.value};x.addEventListener('input',f);x.addEventListener('change',f)});
  const on=(id,f)=>{const b=el.querySelector('#'+id);if(b)b.onclick=f};
  on('qzNew',()=>quizEdit(null));el.querySelectorAll('[data-qzed]').forEach(b=>b.onclick=()=>quizEdit(b.dataset.qzed));
  on('admLoad',admLoad);on('admStats',admStats);on('annGo',annPublish);on('faqGo',faqSave);on('faqNo',()=>{ADM.fEdit=null;ADM.d.fq=ADM.d.fa=ADM.d.fk='';ADM.fErr='';renderAdmin()});
  el.querySelectorAll('[data-acc]').forEach(t=>t.onclick=()=>{const a=ADM.list[+t.dataset.acc];ADM.open=ADM.open===a.name?null:a.name;ADM.roleAsk=null;renderAdmin()});
  el.querySelectorAll('[data-role]').forEach(b=>b.onclick=()=>{const a=ADM.list[+b.dataset.role];if(ADM.roleAsk!==a.name){ADM.roleAsk=a.name;renderAdmin();return}ADM.roleAsk=null;admRole(a)});
  el.querySelectorAll('[data-annrm]').forEach(b=>b.onclick=()=>annRemove(b.dataset.annrm));
  el.querySelectorAll('[data-fed]').forEach(b=>b.onclick=()=>{const f=FAQL.find(x=>x.id===b.dataset.fed);if(!f)return;ADM.fEdit=f.id;Object.assign(ADM.d,{fq:f.q,fk:f.keys,fa:f.a});renderAdmin()});
  el.querySelectorAll('[data-fdel]').forEach(b=>b.onclick=()=>faqDel(b.dataset.fdel));
  el.querySelectorAll('[data-aed]').forEach(b=>b.onclick=()=>aisleEditOpen(b.dataset.aed));
  el.querySelectorAll('[data-arst]').forEach(b=>b.onclick=()=>aisleSet({id:b.dataset.arst,st:'normal',note:''}))}

/* --- Paramètres : thème clair par défaut, mode nuit au choix --- */
function applyTheme(t){if(t!=='dark'&&t!=='confort')t='light';const r=document.documentElement;if(t==='light')delete r.dataset.theme;else r.dataset.theme=t;document.querySelectorAll('[data-th]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.th===t));const m=document.querySelector('meta[name=theme-color]');if(m)m.content=t==='dark'?'#161a1f':t==='confort'?'#f3ead9':'#ffffff'}
document.querySelectorAll('[data-th]').forEach(b=>b.onclick=()=>{store.set('theme',b.dataset.th);applyTheme(b.dataset.th)});
applyTheme(store.get('theme','light'));

/* --- Télécharger l'application (installation sur l'écran d'accueil, plein écran, hors ligne) --- */
let BIP=null;
const isStandalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const isIOS=()=>/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
function renderInstall(){const inst=isStandalone();$('#installBtn').hidden=inst;$('#gateInstall').hidden=inst;$('#instTxt').textContent=inst?'Installée ✓':''}
async function installApp(){if(BIP){const e=BIP;BIP=null;try{e.prompt();await e.userChoice}catch(x){}renderInstall();return}
  const ios=isIOS();openModal(`<h2 class="mtitle">Télécharger l'appli</h2>${ios?`<ol style="margin:0;padding-left:22px;font-size:16px;line-height:1.6"><li>Ouvre cette page dans <b>Safari</b>.</li><li>Appuie sur le bouton <b>Partager</b> (carré avec une flèche vers le haut).</li><li>Choisis <b>Sur l'écran d'accueil</b>, puis <b>Ajouter</b>.</li></ol>`:`<ol style="margin:0;padding-left:22px;font-size:16px;line-height:1.6"><li>Ouvre cette page dans <b>Chrome</b>.</li><li>Appuie sur le menu <b>⋮</b> en haut à droite.</li><li>Choisis <b>Installer l'application</b> (ou « Ajouter à l'écran d'accueil »).</li></ol>`}`)}
addEventListener('beforeinstallprompt',e=>{e.preventDefault();BIP=e;renderInstall()});
addEventListener('appinstalled',()=>{BIP=null;renderInstall();flash('Appli installée sur l\'écran d\'accueil.')});
$('#installBtn').onclick=installApp;$('#gateInstall').onclick=installApp;renderInstall();

/* --- Fenêtre explicative « ? » --- */
const HELP=[
  ['Prod','Prod : missions et quotas','<p>Choisis le type de mission et le nombre de colis : l\'appli calcule le temps prévu (colis ÷ quota du type) et lance un chrono qui sonne à la fin.</p><ul><li>Quotas actuels : '+'{Q}'+'.</li><li><b>Tâches annexes</b> (réception, inventaire, nettoyage…) : choisis la tâche dans la liste, l\'heure de début est prise automatiquement ; à la fin, renseigne l\'heure de fin. Le temps passé compte dans ta journée.</li></ul>'],
  ['Plan','Plan : trouver et y aller','<ul><li>Tape un emplacement (« b07012 »), une allée, un quai, une imprimante, une filmeuse ou un dépalettiseur : l\'itinéraire s\'affiche avec le temps à pied.</li><li><b>Où suis-je ?</b> : tape l\'emplacement devant toi (le plus fiable), ou utilise le GPS.</li><li><b>Sens de circulation en serpent</b> : allée impaire dans un sens, allée paire dans l\'autre. Des flèches s\'affichent en zoomant ; l\'itinéraire ne remonte jamais une allée à contresens.</li><li><b>Quai</b> : l\'appli indique aussi l\'imprimante, la filmeuse et le dépalettiseur les plus proches.</li></ul>'],
  ['Signalements','Signalements (comme Waze)','<ul><li>Bouton orange ⚠ sur le plan : filmeuse HS, flaque, allée bloquée, casse…</li><li>Tout le monde les voit : l\'appli s\'actualise toute seule toutes les 3 minutes, sans écran de chargement.</li><li>Un appui sur le problème suffit. Une alerte dure <b>30 minutes</b>, relancée par chaque nouveau signalement ou « Toujours là ». Touche ta propre alerte pour l\'annuler.</li><li>L\'itinéraire contourne les allées bloquées et les obstacles, et « la plus proche » ignore le matériel HS.</li><li>Sans réseau, les envois attendent et partent dès que possible. L\'indicateur en bas à gauche du plan montre la dernière actualisation et les envois en attente (touche-le pour actualiser).</li><li>Un danger signalé sur ton trajet (flaque, obstacle, allée bloquée…) fait <b>vibrer le téléphone</b> et s\'affiche sous l\'itinéraire.</li><li>Une allée <b>fermée</b> par un administrateur est hachurée en rouge et évitée.</li></ul>'],
  ['Aide','Aide : l\'assistant','<p>Pose une question : emplacement, sens d\'une allée, quota, temps pour X colis, ton avancement, la prime, les signalements… Il fonctionne sans réseau et répond uniquement avec les infos de l\'appli. Les réponses écrites par l\'équipe encadrante passent en priorité.</p><p><b>Quiz</b> : dans Profil, les quiz créés par l\'équipe.</p>'],
  ['Profil','Profil : journée, prime, réglages','<ul><li>Pourcentage du jour = heures équivalentes (colis ÷ quota) ÷ heures travaillées.</li><li>La <b>prime</b> demande 100 % de moyenne sur tous les jours travaillés du mois.</li><li><b>Planning</b> : coche Matin / Nuit et tes heures sup. ; le quota s\'affiche d\'abord « à l\'heure » (sur les heures déjà faites).</li><li><b>Réglages</b> : affichage Clair / Confort / Nuit, Récap au démarrage, rappel de pause, micro mains libres.</li><li>Annonces de l\'équipe : bandeau en haut de l\'appli, à masquer avec ✕.</li></ul>'],
  ['Compte','Compte et badge','<ul><li>Connecte-toi en <b>scannant ton badge</b> (ou nom + mot de passe). Un badge inconnu crée ton compte : il suffit d\'indiquer ton nom.</li><li>Déjà un compte ? Profil › « Associer mon badge ».</li><li>Tes missions et repères sont sauvegardés et retrouvés sur n\'importe quel téléphone.</li></ul>'],
  ['Admin','Administrateurs','<ul><li>Profil › Administration : voir les comptes des collaborateurs (jour, semaine, mois).</li><li>Plan : toucher un repère pour le déplacer, le renommer ou le supprimer ; toucher un endroit pour ajouter un repère commun. Visible par tous.</li><li>Signalements avec durée au choix, jusqu\'à permanent ; top des signalements sur 30 jours.</li><li>Annonces en bandeau pour tous, réponses de l\'assistant (FAQ), allées fermées ou sens inversé (touche une allée sur le plan).</li><li>Les droits administrateur se donnent depuis la liste des comptes (ou colonne « admin » du Sheet) : le nom du compte ne suffit plus.</li></ul>']];
function openHelp(sec){const q=FM.map(([k,n])=>n+' '+S.set.rate[k]+' colis/h').join(', ');
  openModal(`<h2 class="mtitle">Comment ça marche</h2>${HELP.filter(h=>h[0]!=='Admin'||isAdmin()).map(([k,t,b])=>`<details${k===sec?' open':''}><summary>${esc(t)}</summary>${b.replace('{Q}',esc(q))}</details>`).join('')}`)}
document.querySelectorAll('[data-help]').forEach(b=>b.onclick=()=>openHelp(b.dataset.help));

/* --- Tâches annexes : heure de début automatique, heure de fin à renseigner --- */
const ANNEX=['Réception','Inventaire','Rangement / réappro','Nettoyage','Chargement camion','Casse / litiges','Formation','Réunion','Aide autre secteur'];
$('#autreSel').innerHTML='<option value="">Choisir une tâche…</option>'+ANNEX.map(a=>`<option>${esc(a)}</option>`).join('')+'<option value="__autre">Autre (préciser)</option>';
const hm=d=>pad(d.getHours())+':'+pad(d.getMinutes());
const annexLabel=()=>{const v=$('#autreSel').value;return v==='__autre'?$('#autreLbl').value.trim():v};
$('#autreSel').addEventListener('change',()=>{$('#autreLbl').hidden=$('#autreSel').value!=='__autre';if(!$('#autreLbl').hidden)$('#autreLbl').focus();planned()});
setInterval(()=>{const e=$('#annexStart');if(e&&!$('#autreF').hidden)e.textContent=hm(new Date())},15000);


/* --- Postes (matin / nuit), heures sup., journée de travail et quota à l'heure --- */
const toMin=t=>{const m=String(t||'').match(/^(\d{1,2}):(\d{2})$/);return m?+m[1]*60+ +m[2]:null};
const shiftH=sh=>{let d=toMin(sh.end)-toMin(sh.start);if(d<=0)d+=1440;return Math.max(0,d-(sh.pmin||0))/60};
const dayAt=(k,t)=>{const d=new Date(k+'T00:00:00');d.setMinutes(toMin(t)||0);return d};
// Poste d'un jour : Matin / Nuit (cases du planning), ou horaires lus dans un planning collé (« 6h00-13h30 »)
function shiftOf(k){const p=S.plan[k];if(!p)return null;if(PROF.shifts[p])return Object.assign({name:p},PROF.shifts[p]);
  const m=String(p).match(/(\d{1,2})\s*[hH:]\s*(\d{2})?\s*[-–à]+\s*(\d{1,2})\s*[hH:]\s*(\d{2})?/);if(!m)return null;
  const st=pad(+m[1])+':'+(m[2]||'00'),en=pad(+m[3])+':'+(m[4]||'00');let d=toMin(en)-toMin(st);if(d<=0)d+=1440;
  return{name:p,start:st,end:en,pause:null,pmin:d>6*60?(S.set.pause==null?30:S.set.pause):0}}
function shiftSpan(k){const sh=shiftOf(k);if(!sh)return null;const st=dayAt(k,sh.start);let en=dayAt(k,sh.end);if(en<=st)en=new Date(en.getTime()+864e5);en=new Date(en.getTime()+((S.ot&&S.ot[k])||0)*3600e3);
  let ps=null;if(sh.pause){ps=dayAt(k,sh.pause);if(ps<st)ps=new Date(ps.getTime()+864e5)}else if(sh.pmin)ps=new Date(st.getTime()+(en-st)/2-sh.pmin*30e3);return{sh,st,en,ps,pe:ps?new Date(ps.getTime()+sh.pmin*60e3):null}}
// Un poste de nuit commencé la veille compte pour la veille tant qu'il n'est pas fini
function workDayK(){const now=new Date(),y=new Date(now);y.setDate(y.getDate()-1);const yk=iso(y),sp=shiftSpan(yk);return sp&&now<sp.en&&sp.en.getDate()!==sp.st.getDate()?yk:iso(now)}
function elapsedH(k){const sp=shiftSpan(k);if(!sp)return null;const now=Date.now();if(now<=sp.st)return 0;const t=Math.min(now,sp.en.getTime());let h=(t-sp.st)/3600e3;if(sp.ps&&t>sp.ps)h-=Math.min(t,sp.pe.getTime())/3600e3-sp.ps/3600e3;return Math.max(0,h)}
// Quota rapporté d'abord aux heures déjà travaillées (« à l'heure »), puis à la journée complète
function quotaNow(){const k=todayK(),c=calc(k),hd=dh(k),day=c.h/hd,el=elapsedH(k),hour=el>.25?c.h/el:null;
  return{k,c,hd,day,el,hour,main:hour!=null?hour:day,txt:hour!=null?'à l\'heure · journée '+Math.round(day*100)+' %':f2(c.h)+' h sur '+f2(hd)+' h'}}
function setShift(k,name){if(name===undefined)name=S.plan[k];if(name)S.plan[k]=name;else{delete S.plan[k];delete S.ot[k]}
  const sh=PROF.shifts[S.plan[k]];if(sh){const h=Math.round((shiftH(sh)+(S.ot[k]||0))*100)/100;if(Math.abs(h-S.set.h)<.001)delete S.hrs[k];else S.hrs[k]=h}else delete S.hrs[k];saveS()}
let pwk=monday(new Date());
function renderShifts(){const el=$('#shiftCard');if(!el)return;const days=[];for(let i=0;i<6;i++){const d=new Date(pwk);d.setDate(d.getDate()+i);days.push({k:iso(d),d})}
  el.innerHTML=`<div class="weeknav"><button id="pwPrev" aria-label="Semaine précédente">‹</button><b>Semaine du ${pwk.toLocaleDateString('fr-FR',{day:'numeric',month:'short'})}</b><button id="pwNext" aria-label="Semaine suivante">›</button></div>
  <div class="shifts"><div class="shead"><span></span><span>Matin</span><span>Nuit</span><span>H sup.</span></div>${days.map(({k,d},i)=>{const p=S.plan[k];return`<div class="srow2"><span><b>${DJ[i]}</b> ${d.getDate()}</span>
    <label class="chk"><input type="checkbox" data-sh="${k}|Matin"${p==='Matin'?' checked':''} aria-label="${DJ[i]} matin"></label><label class="chk"><input type="checkbox" data-sh="${k}|Nuit"${p==='Nuit'?' checked':''} aria-label="${DJ[i]} nuit"></label>
    <input class="inp" type="number" step="0.25" min="0" max="8" inputmode="decimal" data-ot="${k}" value="${S.ot[k]||''}" placeholder="0" aria-label="Heures sup. ${DJ[i]}"${PROF.shifts[p]?'':' disabled'}></div>`}).join('')}</div>
  <p class="note">Matin ${PROF.shifts.Matin.start}–${PROF.shifts.Matin.end} · Nuit ${PROF.shifts.Nuit.start}–${PROF.shifts.Nuit.end}, pause ${PROF.shifts.Matin.pmin} min déduite.</p>`;
  $('#pwPrev').onclick=()=>{pwk.setDate(pwk.getDate()-7);renderShifts()};$('#pwNext').onclick=()=>{pwk.setDate(pwk.getDate()+7);renderShifts()};
  el.querySelectorAll('[data-sh]').forEach(c=>c.onchange=()=>{const[k,n]=c.dataset.sh.split('|');setShift(k,c.checked?n:null);renderShifts();if(curView==='Recap')renderRecap()});
  el.querySelectorAll('[data-ot]').forEach(c=>c.onchange=()=>{const k=c.dataset.ot,x=parseFloat(String(c.value).replace(',','.'));if(x>0&&x<=8)S.ot[k]=x;else delete S.ot[k];setShift(k);renderShifts()});
  const g=$('#shiftSet');if(g&&!g.dataset.ok){g.dataset.ok=1;g.innerHTML=['Matin','Nuit'].map(n=>{const x=PROF.shifts[n];return`<label>${n} : début</label><input class="inp" type="time" data-ss="${n}|start" value="${x.start}"><label>${n} : fin</label><input class="inp" type="time" data-ss="${n}|end" value="${x.end}"><label>${n} : heure de pause</label><input class="inp" type="time" data-ss="${n}|pause" value="${x.pause}"><label>${n} : durée de pause (min)</label><input class="inp" type="number" min="0" max="90" data-ss="${n}|pmin" value="${x.pmin}">`}).join('');
    g.addEventListener('change',e=>{const t=e.target.dataset.ss;if(!t)return;const[n,f]=t.split('|');PROF.shifts[n]=Object.assign({},PROF.shifts[n],{[f]:f==='pmin'?Math.max(0,parseInt(e.target.value,10)||0):e.target.value});saveProf();Object.keys(S.plan).forEach(k=>{if(S.plan[k]===n)setShift(k)});renderShifts()})}}

/* --- Rappel de pause : à l'heure de la pause du poste du jour (appli ouverte) --- */
let PAUSE_DONE=store.get('pausedone','');
function pauseCheck(){if(PROF.pauseRem===false)return;const k=todayK(),sp=shiftSpan(k);if(!sp||!sp.ps)return;const now=Date.now(),key=k+'|'+sp.ps.getTime();if(PAUSE_DONE===key||now<sp.ps||now>sp.ps.getTime()+5*60e3)return;
  PAUSE_DONE=key;store.set('pausedone',key);beep();const txt='C\'est l\'heure de ta pause ('+sp.sh.pmin+' min).';
  try{if(window.Notification&&Notification.permission==='granted'&&document.hidden)navigator.serviceWorker.ready.then(r=>r.showNotification('Pause',{body:txt,icon:'icon-192.png',tag:'pause'}))}catch(e){}
  openModal(`<h2 class="mtitle">Pause</h2><p style="font-size:18px;margin:0">${esc(txt)}</p><p class="note">Retour prévu à ${hm(sp.pe)}.</p><button class="btn primary" id="pauseOk">OK</button>`);$('#pauseOk').onclick=()=>closeModal()}
setInterval(pauseCheck,30000);

/* --- Onglet Récap : prod rapide, quota, alertes, annonces, planning --- */
function renderRecap(){const q=quotaNow(),c=q.c,k=q.k,sp=shiftSpan(k);
  $('#rcQuota').innerHTML=`<div class="hrow"><div class="lbl">Aujourd'hui${sp?' · '+esc(sp.sh.name):''}</div><span class="small">${f0(c.c)} colis</span></div>
    <div class="rcbig"><b>${Math.round(q.main*100)} %</b><span>${q.hour!=null?'à l\'heure':'de la journée'}</span></div><div class="bar${q.main>=1?' ok':''}"><i style="width:${Math.min(100,q.main*100)}%"></i></div>
    <div class="small">${q.hour!=null?'Journée : '+Math.round(q.day*100)+' % ('+f2(c.h)+' h sur '+f2(q.hd)+' h)':q.day>=1?'Quota de la journée atteint.':'Reste '+f2(Math.max(0,q.hd-c.h))+' h équivalentes'}</div>`;
  const sf=$('#rcF');if(!sf.options.length)sf.innerHTML=FM.map(([f,n])=>`<option value="${f}">${n}</option>`).join('');if(S.fmt!=='autre')sf.value=S.fmt;
  $('#rcList').innerHTML=c.e.length?c.e.map((x,j)=>`<span class="mchip">${mLabel(x)}<button data-rdel="${j}" aria-label="Supprimer">✕</button></span>`).join(''):'';
  $('#rcList').querySelectorAll('[data-rdel]').forEach(b=>b.onclick=()=>{S.data[k].splice(+b.dataset.rdel,1);saveS();renderRecap()});
  const act=repActive().sort((a,b)=>b.at-a.at);
  $('#rcAlerts').innerHTML=`<div class="hrow"><div class="lbl">Alertes en cours${act.length?' ('+act.length+')':''}</div><button class="linkbtn" id="rcRep">Signaler</button></div>${act.length?`<ul class="rlist">${act.slice(0,6).map(r=>`<li data-rcr="${esc(r.id)}"><span class="rico" style="background:${rcol(r.type)}">${esc((RT[r.type]||RT.autre).l)}</span><span class="grow"><b>${esc((RT[r.type]||RT.autre).n)}</b><br><span class="small">${esc(r.label||'')} · ${ago(r.at)}</span></span></li>`).join('')}</ul>`:'<p class="note">Aucune alerte.</p>'}`;
  $('#rcRep').onclick=()=>repOpen(null);
  $('#rcAlerts').querySelectorAll('[data-rcr]').forEach(li=>li.onclick=()=>{const r=repActive().find(x=>x.id===li.dataset.rcr);if(!r)return;show('Plan');state.repSel=r.id;state.sheet='rep';renderSheet();requestAnimationFrame(()=>fit(r.x-10,r.y-10,r.x+10,r.y+10,10))});
  const an=annActive();$('#rcAnn').hidden=!an.length;$('#rcAnn').innerHTML=`<div class="lbl">Annonces</div>${an.map(a=>`<p class="ann-l${a.level==='alerte'?' alerte':''}">${esc(a.text)}</p>`).join('')}`;
  const days=[];const m=monday(new Date(k+'T12:00:00'));for(let i=0;i<6;i++){const d=new Date(m);d.setDate(d.getDate()+i);days.push(iso(d))}
  $('#rcPlan').innerHTML=`<div class="hrow"><div class="lbl">Planning de la semaine</div><button class="linkbtn" id="rcPlanGo">Modifier</button></div><div class="wkplan">${days.map((d,i)=>{const p=S.plan[d];return`<span class="${d===k?'cur':''}"><b>${DJ[i]}</b>${p==='Matin'?'M':p==='Nuit'?'N':p==='Repos'?'R':p?'✓':'–'}${S.ot[d]?'<i>+'+f2(S.ot[d]).replace(',00','')+'</i>':''}</span>`}).join('')}</div>`;
  $('#rcPlanGo').onclick=()=>{PT='planning';pwk=monday(new Date(k+'T12:00:00'));show('Profil')}}
$('#rcGo').onclick=()=>{const n=parseInt($('#rcN').value,10);if(!(n>0)){$('#rcN').focus();return}const k=todayK();(S.data[k]=S.data[k]||[]).push({f:$('#rcF').value,n,id:'r'+Date.now().toString(36)});saveS();$('#rcN').value='';$('#rcN').blur();renderRecap();flash('Prod ajoutée : '+f0(n)+' colis.')};
$('#rcN').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('#rcGo').click()}});
setInterval(()=>{if(curView==='Recap'&&!document.activeElement.closest('#vRecap input,#vRecap select'))renderRecap()},60000);

/* --- Profil découpé en sous-onglets --- */
let PT='jour';
function renderPT(){const ab=document.querySelector('[data-pt=admin]');ab.hidden=!isAdmin();if(PT==='admin'&&!isAdmin())PT='jour';
  document.querySelectorAll('[data-pt]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.pt===PT));document.querySelectorAll('[data-pp]').forEach(d=>d.hidden=d.dataset.pp!==PT)}
document.querySelectorAll('[data-pt]').forEach(b=>b.onclick=()=>{PT=b.dataset.pt;renderPT();$('#vProfil').scrollTop=0});

/* --- Paramètres personnels --- */
function startTab(){const old=Date.now()-(PROF.created||Date.now())>182*864e5;return PROF.recap===true||(PROF.recap!==false&&old)?'Recap':store.get('tab3','Prod')}
function renderPrefs(){$('#recapT').checked=startTab()==='Recap'&&PROF.recap!==false;$('#pauseT').checked=PROF.pauseRem!==false;$('#micT').checked=!!PROF.mic;$('#micT').disabled=!SR}
$('#recapT').onchange=e=>{PROF.recap=e.target.checked;saveProf()};
$('#pauseT').onchange=e=>{PROF.pauseRem=e.target.checked;saveProf();if(e.target.checked&&window.Notification&&Notification.permission==='default')try{Notification.requestPermission()}catch(x){}};
$('#micT').onchange=e=>{PROF.mic=e.target.checked;saveProf();voiceSync();if(PROF.mic)flash('Dis « Assistant » puis ta question.')};
$('#tourAgain').onclick=()=>startTour();

/* --- Visite guidée express (à la création du compte) --- */
const TOUR=[['Recap','Récap','Ta journée en un coup d\'œil : ajoute tes prods, vois ton quota à l\'heure, les alertes et les annonces.'],
  ['Prod','Prod','Choisis le type de mission et le nombre de colis : le chrono te donne le temps prévu.'],
  ['Plan','Plan','Cherche un emplacement pour l\'itinéraire. ⚠ : un appui sur le problème pose une alerte (30 min). Touche ta propre alerte pour l\'annuler.'],
  ['Profil','Planning','Profil › Planning : coche Matin ou Nuit pour chaque jour, ajoute tes heures sup. Un rappel sonne à l\'heure de la pause.','planning'],
  ['Profil','Affichage','Profil › Réglages : mode Confort (couleurs douces) ou Nuit, et micro mains libres.','reglages']];
function maybeTour(){if(PROF.tour||!acct.who()||!$('#modal').hidden)return;startTour()}
function startTour(i=0){const t=TOUR[i];if(!t){PROF.tour=true;saveProf();closeModal(true);show('Recap');return}if(t[3])PT=t[3];show(t[0]);
  openModal(`<div class="tourdots">${TOUR.map((_,j)=>`<i${j===i?' class="on"':''}></i>`).join('')}</div><h2 class="mtitle">${esc(t[1])}</h2><p style="font-size:17px;margin:0">${esc(t[2])}</p><div class="btnrow"><button class="btn" id="tSkip">Passer</button><button class="btn primary" id="tNext">${i<TOUR.length-1?'Suivant':'C\'est parti'}</button></div>`,()=>{PROF.tour=true;saveProf()});
  $('#tNext').onclick=()=>startTour(i+1);$('#tSkip').onclick=()=>{PROF.tour=true;saveProf();closeModal(true)}}

/* --- Micro : question à voix haute, et écoute mains libres du mot « Assistant » dans tous les onglets --- */
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
const WAKE=/\b(assistant|ok pr[ée]pa|h[ée] pr[ée]pa|dis pr[ée]pa)\b[\s,.:!?]*/i;
const VOICE={rec:null,on:false,armed:0,once:false,speaking:false};
if(SR)$('#micBtn').hidden=false;
function voiceAsk(t){t=String(t).trim();if(t.length<2)return;show('Aide');const r=chatAsk(t);if(!r||!window.speechSynthesis)return;
  const tmp=document.createElement('div');tmp.innerHTML=r.h;const txt=tmp.textContent.replace(/\s+/g,' ').trim().slice(0,400);if(!txt)return;
  try{VOICE.speaking=true;if(VOICE.rec)VOICE.rec.abort();const u=new SpeechSynthesisUtterance(txt);u.lang='fr-FR';u.onend=u.onerror=()=>{VOICE.speaking=false;voiceSync()};speechSynthesis.cancel();speechSynthesis.speak(u)}catch(e){VOICE.speaking=false}}
function heard(t){if(VOICE.once){VOICE.once=false;$('#micBtn').classList.remove('on');voiceAsk(t);return}
  if(VOICE.armed&&Date.now()<VOICE.armed){VOICE.armed=0;voiceAsk(t);return}
  const m=t.match(WAKE);if(!m)return;const rest=t.slice(m.index+m[0].length).trim();
  if(rest.length>2)voiceAsk(rest);else{VOICE.armed=Date.now()+8000;try{navigator.vibrate&&navigator.vibrate(80)}catch(e){}flash('Je t\'écoute…')}}
function voiceRec(continuous){const r=new SR();r.lang='fr-FR';r.continuous=continuous;r.interimResults=false;r.maxAlternatives=1;
  r.onresult=e=>{for(let i=e.resultIndex;i<e.results.length;i++)if(e.results[i].isFinal)heard(e.results[i][0].transcript)};
  r.onerror=e=>{if(e.error==='not-allowed'||e.error==='service-not-allowed'){PROF.mic=false;saveProf();VOICE.on=false;VOICE.once=false;$('#micBtn').classList.remove('on');renderPrefs();flash('Micro refusé sur ce téléphone.')}};
  r.onend=()=>{VOICE.rec=null;$('#micBtn').classList.remove('on');if(VOICE.on&&!VOICE.speaking&&!document.hidden)setTimeout(voiceSync,350)};return r}
function voiceSync(){if(!SR)return;const want=!!PROF.mic&&!document.hidden&&!VOICE.speaking&&!!acct.who();VOICE.on=want;
  if(want&&!VOICE.rec){try{VOICE.rec=voiceRec(true);VOICE.rec.start()}catch(e){VOICE.rec=null}}else if(!want&&VOICE.rec&&!VOICE.once){try{VOICE.rec.abort()}catch(e){}VOICE.rec=null}}
$('#micBtn').onclick=()=>{if(!SR)return;if(VOICE.rec&&VOICE.on){VOICE.armed=Date.now()+8000;$('#micBtn').classList.add('on');flash('Je t\'écoute…');setTimeout(()=>$('#micBtn').classList.remove('on'),8000);return}
  if(VOICE.rec){try{VOICE.rec.abort()}catch(e){}VOICE.rec=null}VOICE.once=true;$('#micBtn').classList.add('on');try{VOICE.rec=voiceRec(false);VOICE.rec.start()}catch(e){VOICE.once=false;$('#micBtn').classList.remove('on')}};
document.addEventListener('visibilitychange',voiceSync);
setTimeout(voiceSync,1500);

const retheme=()=>{if(G){buildBase();draw()}};
new MutationObserver(retheme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});

new ResizeObserver(resize).observe($('#mapwrap'));
show(startTab());
load().then(()=>{
  buildBase();resize();
  const sf=store.get('from',null);let f=null;
  if(sf){if(sf.kind==='loc'){const o=LOCS.find(o=>o.id===sf.ref);if(o)f=T.loc(o)}else if(sf.kind==='quai'){const q=QUAIS.find(q=>q.id===sf.ref);if(q)f=T.quai(q)}else if(sf.kind==='poi'){const p=POIS.find(p=>p.id===sf.ref)||PRINTERS.find(p=>p.id===sf.ref);if(p)f=T.poi(p)}else if(sf.kind==='cell')f=T.cell(sf.x,sf.y,sf.label)}
  state.from=f||T.start();$('#fromLbl').textContent=state.from.label;
  renderPois();repChanged();repPull(true);renderAnn();syncPill();
  if(vw&&curView==='Plan'){needFit=false;focusMe()}
  }).catch(e=>{$('#sheet').innerHTML='<div class="card"><b>Le plan n\'a pas pu être chargé.</b><span class="small">Recharge la page.</span></div>';console.error(e)});
})();
