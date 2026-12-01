const fs=require('fs'); const {JSDOM}=require('jsdom');
require('../src/core.js'); const C=globalThis.Core;
const xml=fs.readFileSync(process.argv[2],'utf8');
const doc=new (new JSDOM('')).window.DOMParser().parseFromString(xml,'application/xml');
const tune=C.importXML(doc);
console.log('title',tune.title,'key',tune.key,'bars',tune.bars.length,'solo bars',tune.bars.map((b,i)=>b.solo?i+1:null).filter(Boolean).join(','));
// bar length check
tune.bars.forEach((b,i)=>{const s=b.notes.reduce((a,n)=>a+n.r,0); if(Math.abs(s-8)>0.01) console.log('BAD LEN bar',i+1,s)});
const dom=new JSDOM('<div id="p" style="width:600px"></div>',{pretendToBeVisual:true});
global.window=dom.window; global.document=dom.window.document; global.navigator=dom.window.navigator;
const abcjs=require('abcjs');
function check(name,abc){ let w=[]; try{const t=abcjs.parseOnly(abc); t.forEach(x=>{if(x.warnings) w=w.concat(x.warnings)}); // count bars durations
 }catch(e){w.push('EXC '+e.message)} console.log('---',name, w.length?('WARN '+JSON.stringify(w).replace(/<[^>]+>/g,'').slice(0,300)):'ok'); if(process.argv[3]==='show'||w.length) console.log(abc)}
let stats={n:0};
for(const key of ['C','F','Gb','B']){
 for(let i=0;i<8;i++){
  const pas=C.addDegrees(C.inKey(C.passage(tune,i*4,i*4+4),tune.key,key,40,69,54));
  check(`head ${key} ph${i}`,C.toABC(pas,key,{labels:true}));
  const w=C.walkingLine(pas); check(`walk ${key} ph${i}`,C.toABC(w,key,{labels:true}));
  w.forEach(b=>{const s=b.notes.reduce((a,n)=>a+n.r,0); if(s!==8) console.log('WALK LEN',key,i,s)});
  // approach check: last note of each slot is half step from next first
  const flat=[].concat(...w.map(b=>b.notes)); let hs=0,tot=0; for(let k=0;k<flat.length-1;k++){ if(flat[k+1].ch){tot++; if(Math.abs(C.midi(flat[k].p)-C.midi(flat[k+1].p))===1)hs++; } }
  stats.n+=tot; stats.hs=(stats.hs||0)+hs;
  const ms=flat.map(n=>C.midi(n.p)); if(Math.min(...ms)<39||Math.max(...ms)>61) console.log('WALK RANGE',key,i,Math.min(...ms),Math.max(...ms));
  const ct=C.chordToneLine(pas); check(`tones ${key} ph${i}`,C.toABC(ct,key,{labels:true}));
  for(const [nm,ln] of [['arp',C.arpLine(pas)],['arp2',C.arpLine(pas,true)],['roots',C.rootLine(pas)],['guide',C.guideLine(pas)]]){
   check(`${nm} ${key} ph${i}`,C.toABC(ln,key,{labels:true}));
   if(ln.length!==pas.length) console.log('LINE BARS',nm,key,i,ln.length);
   ln.forEach(b=>{const s=b.notes.reduce((a,n)=>a+n.r,0); if(s!==8) console.log('LINE LEN',nm,key,i,s)});
   const lm=[].concat(...ln.map(b=>b.notes)).map(n=>C.midi(n.p)); if(Math.min(...lm)<39||Math.max(...lm)>64) console.log('LINE RANGE',nm,key,i,Math.min(...lm),Math.max(...lm));
   if(nm==='arp'||nm==='arp2'||nm==='roots') ln.forEach(b=>b.notes.forEach(n=>{ if(n.ch&&n.lab!=='1') console.log('NOT ROOT',nm,key,i,n.lab); }));
  }
  check(`rhythm ${key} ph${i}`,C.toABC(C.rhythmOnly(pas),key,{rhythm:true}));
  const cs=C.cells(pas); if(cs.length){ check(`cell ${key} ph${i} (${cs.length})`,C.toABC(C.cellCycle(pas,cs[i%cs.length],3),key,{})); } else console.log('no cells',key,i);
  const mc=C.mainChord(pas); for(const alt of [false,true]) for(let fr=0;fr<8;fr++){ const ss=C.scaleSet(mc,alt,fr); ss.ways.forEach(w=>{ check('scale '+ss.name+' '+w.id+' '+fr,C.toABC(w.bars,key,{labels:true})); w.bars.forEach(b=>{const s=b.notes.reduce((a,n)=>a+n.r,0); if(s!==8) console.log('SCALE LEN',ss.name,w.id,s)}); const sm=[].concat(...w.bars.map(b=>b.notes)).filter(n=>n.p).map(n=>C.midi(n.p)); if(Math.min(...sm)<40||Math.max(...sm)>(w.id==='chrom'?67:63)) console.log('SCALE RANGE',ss.name,w.id,Math.min(...sm),Math.max(...sm)); if(sm[0]!==sm[sm.length-1]) console.log('SCALE END',ss.name,w.id); }); }
 }
}
{const full=C.passage(tune,0,tune.bars.length), ch=C.chart(full); check('chart full form',C.toABC(ch,tune.key,{rhythm:true})); if(ch.length!==tune.bars.length) console.log('CHART BARS',ch.length);}
console.log('approach half-steps',stats.hs,'/',stats.n);
for(const id in C.LINES){const L=C.LINES[id]; for(const key of ['Ab','F','D']){const pas=C.addDegrees(C.inKey(L.bars.map(b=>({notes:b.notes.map(n=>({...n})),chords:b.chords})),L.key,key,40,69,54)); check(id+' '+key,C.toABC(pas,key,{labels:true})); check(id+' walk '+key,C.toABC(C.walkingLine(pas),key,{labels:true}));}}
