'use strict';
const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
const root=$('#app'), load=async path=>{const r=await fetch(path);if(!r.ok)throw Error(path+' '+r.status);return r.json()};
const input=name=>'../'+folder+'/'+name;
const say=t=>$('#notice').textContent=t, error=t=>$('#error').textContent=t;
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn=(id,t,primary=false)=>`<button id="${id}" class="${primary?'primary':''}">${t}</button>`;
const opts=a=>a.map(([v,t])=>`<option value="${v}">${esc(t)}</option>`).join('');
const round=n=>Math.round(n*1000)/1000, clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const ink='var(--ink)',wash='var(--wash)';
function svg(id,desc){return `<svg class="graphic" role="img" aria-label="${esc(desc)}" id="${id}"></svg>`}
function paint(id,w,h,body){let el=$('#'+id);el.setAttribute('viewBox','0 0 '+w+' '+h);el.innerHTML=body}
function text(x,y,t,anchor='start',cls=''){return `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${cls}">${esc(t)}</text>`}
function line(x,y,u,v,color='#d3dce7',width=1){return `<line x1="${x}" y1="${y}" x2="${u}" y2="${v}" stroke="${color}" stroke-width="${width}"/>`}
function rect(x,y,w,h,c,r=5){return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`}
function stats(labels){return '<div class="stats">'+labels.map(([id,t])=>`<div class="stat"><small>${t}</small><b id="${id}">—</b></div>`).join('')+'</div>'}
function set(id,v){$('#'+id).textContent=v}
const clone=v=>JSON.parse(JSON.stringify(v));
function saveFile(name,body,type='text/csv;charset=utf-8'){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([body],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),500)}
function attach(id,fn,event='click'){$('#'+id).addEventListener(event,fn)}
function start(){error('');say('');reset();render()}
function safe(fn){try{error('');fn()}catch(e){error(e.message)}}
window.addEventListener('resize',()=>{if(window.ready)draw()});
async function boot(){
 await init();start();attach('reset',start);
 window.lab={reset:start,state:inspect,act:(key,value)=>{error('');say('');act(key,value);render();return inspect()},draw};
 window.ready=true;
}
window.addEventListener("DOMContentLoaded",()=>boot().catch(e=>{error(e.message);console.error(e)}));


let raw,rows,filter,selected,spec,invalid,source,batches,queue,paused,position,timer,auto,view,unit,format;
const header='id,visitor,time,channel,path,ms', fields=header.split(',');
function parse(csv){
 const lines=csv.trimEnd().replace(/^\uFEFF/,'').split(/\r?\n/);
 if(lines.shift()!==header)throw Error('表头错误 · '+header);
 const map=new Map();
 for(const [j,l] of lines.entries()){
  const a=l.split(','),r=Object.fromEntries(fields.map((k,n)=>[k,a[n]]));
  function fail(k){throw Error('第 '+(j+2)+' 行 · '+k+' 字段无效，已保留上次结果')}
  if(a.length!==6)fail('列数');
  for(const k of ['id','visitor'])if(!/^[A-Z][0-9]{2,4}$/.test(r[k]))fail(k);
  if(!/^20\d\d-\d\d-\d\dT\d\d:\d\d$/.test(r.time)||!Number.isFinite(Date.parse(r.time+'Z'))||new Date(r.time+'Z').toISOString().slice(0,16)!==r.time)fail('time');
  if(!spec.channels.includes(r.channel))fail('channel');
  if(!/^\/[a-z0-9/-]{1,48}$/.test(r.path))fail('path');
  if(r.ms!==''&&(!/^\d{1,6}(\.\d{1,6})?$/.test(r.ms)||Number(r.ms)>600000))fail('ms');
  if(map.has(r.id)&&map.get(r.id).line!==l)fail('id 重复但内容不同');
  map.set(r.id,{...r,line:l});
 }
 if(!map.size)throw Error('未提供明细行');
 return [...map.values()].sort((a,b)=>a.time.localeCompare(b.time)||a.id.localeCompare(b.id));
}
const pack=data=>[header,...data.map(r=>r.line)].join('\n')+'\n';
function summary(data){
 const last=new Map();let sessions=0;
 for(const r of data){const t=Date.parse(r.time+'Z');if(!last.has(r.visitor)||t-last.get(r.visitor)>=1800000)sessions++;last.set(r.visitor,t)}
 return [data.length,last.size,sessions];
}
function sliced(){return rows.filter(r=>(!filter.channel||r.channel===filter.channel)&&(!filter.visitor||r.visitor===filter.visitor)&&(!filter.start||r.time>=filter.start)&&(!filter.end||r.time<filter.end)&&(!filter.search||(r.id+' '+r.path).toLowerCase().includes(filter.search.trim().toLowerCase())))}
const clearFilter=()=>({channel:'',visitor:'',start:'',end:'',search:''});
async function init(){
 spec=await load(input('dictionary.json'));
 const file=async n=>(await fetch(input(n))).text();
 source=parse(await file('traffic.csv'));invalid=await file('invalid.csv');
 root.innerHTML=`<section class="panel"><div class="between"><h2>${spec.head}</h2><div class="row"><button id="example">跨日样本</button><button id="clear">清空筛选</button></div></div>
 <div class="row"><label class="fit">来源<select id="channel">${opts([['','全部来源'],...spec.channels.map(k=>[k,k])])}</select></label><label class="fit">访客<select id="visitor"></select></label>
 <label class="fit">搜索路径或编号<input id="search" placeholder="输入关键词"></label></div>
 <div class="row"><label>起始时间（含）<input type="datetime-local" id="start"></label><label>结束时间（不含）<input type="datetime-local" id="end"></label><p class="small">UTC　·　间隔 ≥ 30 分钟另计会话</p></div></section>
 ${stats([['pv','访问量 / 次'],['uv','访客 / 人'],['sessions','会话 / 段']])}
 <div id="feature"></div>
 <section class="panel"><div class="between"><h2>${spec.chart}</h2><span class="pill" id="legend"></span></div>
 ${svg('plot',spec.chart)}<p id="summary" class="chart-note"></p></section>
 <section class="panel"><div class="between"><h2>事件明细</h2><button id="export" class="primary">导出筛选 CSV</button></div><div id="table"></div></section>
 <details><summary>导入与异常检查</summary><label>替换当前数据（CSV）<input id="import" type="file" accept=".csv"></label><button id="bad">试用异常样本</button><p>时间用 UTC 分钟，耗时空白代表未采集。导入完整通过后才会替换表内数据。</p></details>`;
 for(const k of Object.keys(clearFilter()))attach(k,e=>{error('');say('');const test={...filter,[k]:e.target.value};if(test.start&&test.end&&test.end<=test.start){error('end 必须晚于 start，仍显示上次有效结果');e.target.value=filter[k];return}filter=test;raw='';render()},'input');
 root.addEventListener('click',e=>{if(e.target.closest('button'))error('')},true);
 for(const k of ['example','clear','bad'])attach(k,()=>safe(()=>{act(k);render()}));
 attach('export',()=>saveFile('visits.csv','\uFEFF'+pack(sliced())));
 attach('import',async e=>{const f=e.target.files[0];if(!f)return;const t=await f.text();safe(()=>{act('import',t);render();say('已载入 '+rows.length+' 行有效事件')});e.target.value=''},'change');
 $('#feature').innerHTML=`<section class="panel"><div class="between"><h2>精度核对</h2><div class="row">${btn('compare','导出后重读',true)}${btn('precision','显示原文')}</div></div><p id="audit"></p></section>`;
 for(const k of ['compare','precision'])attach(k,()=>{act(k);render()});
}
function reset(){clearInterval(timer);rows=source.slice();filter=clearFilter();selected='';view=false;queue=[];paused=false;position=0;auto=false;format=false;raw=''}
function act(op,v){
 if(op in filter)filter[op]=v;
 if(op==='clear')filter=clearFilter();
 if(op==='example')filter={...clearFilter(),visitor:'V01'};
 if(op==='select')selected=v;
 if(op==='bad')rows=parse(invalid);
 if(op==='import'){const parsed=parse(v);reset();rows=parsed}
 if(op==='precision')format=!format;
 if(op==='compare'){const t=pack(sliced());raw=pack(parse(t))===t?'一致':'有差异'}
 else raw='';
}
function display(r){return r.ms===''?'缺测':format?r.ms:Number(r.ms).toFixed(2)}
function render(){
 const choices=[...new Set(rows.map(r=>r.visitor))].sort();
 $('#example').disabled=!choices.includes('V01');$('#visitor').innerHTML=opts([['','全部访客'],...choices.map(x=>[x,x])]);
 for(const k in filter)if($('#'+k).value!==filter[k])$('#'+k).value=filter[k];
 const data=sliced();
 if(!data.some(r=>r.id===selected))selected=data[0]?.id||'';
 summary(data).forEach((v,j)=>set(['pv','uv','sessions'][j],v));
 $('#export').disabled=!data.length;
 const r=data.find(r=>r.id===selected);
 set('summary',r?`${r.id}　${r.time.replace('T',' ')} UTC　/　${r.visitor}　${r.path}　·　${display(r)}${r.ms===''?'':' ms'}`:'无数据，请调整筛选条件。');
 $('#table').innerHTML=data.length?`<table><caption>按 UTC 升序 · 点编号高亮　/　${data.length} 条</caption><thead><tr>${['编号','日期 / 时间','访客','来源 / 路径','耗时 ms'].map(t=>'<th scope="col">'+t+'</th>').join('')}</tr></thead><tbody>${data.map(r=>`<tr class="${selected===r.id?'active':''}"><th scope="row"><button data-row="${r.id}" aria-pressed="${selected===r.id}">${r.id}</button></th><td>${r.time.slice(5).replace('T','<br>')}</td><td>${r.visitor}</td><td>${r.channel}<br>${r.path}</td><td>${display(r)}</td></tr>`).join('')}</tbody></table>`:'<p>无数据</p>';
 all('[data-row]').forEach(b=>b.onclick=()=>{selected=b.dataset.row;render();$('[data-row="'+selected+'"]').focus({preventScroll:true})});
 $('#compare').disabled=!data.length;set('precision',format?'显示两位小数':'显示原文');
 set('audit',raw?'本轮内存 CSV 往返'+raw+' · '+data.length+' 个键，逐字符比较。':'显示采用'+(format?'原始字符':'两位小数')+'，下载保留原文。空白不参与均值，0 参与。');
 draw();
}
function draw(){
 const data=sliced(),w=Math.max(250,$('#plot').clientWidth||720);
 if(!data.length){set('legend','0 条');paint('plot',w,54,text(5,30,'无数据'));return}
 let body='',h=0;
 const valid=data.filter(r=>r.ms!==''),mean=valid.length?(valid.reduce((a,r)=>a+Number(r.ms),0)/valid.length).toFixed(2):'—';
 set('legend','均值 '+mean+' ms · '+valid.length+' 个有效值');
 const max=Math.max(1,...valid.map(r=>Number(r.ms))),room=w-158;h=data.length*33+32;
 data.forEach((r,j)=>{const y=j*33+4;body+=text(0,y+16,r.id)+rect(42,y,room,20,'#f1eaf5')+rect(42,y,room*Number(r.ms)/max,20,r.id===selected?ink:'#ae85bf')+text(w-2,y+16,display(r),'end','label')});body+=text(42,h-6,'0')+text(w-2,h-6,'耗时 / ms','end');
 paint('plot',w,h,body);
}
function inspect(){const data=sliced(),[pv,uv,sessions]=summary(data);return {pv,uv,sessions,ids:data.map(r=>r.id).join(','),values:data.map(r=>r.ms||'NA').join('|'),selected,queued:queue.length,position,paused,roundtrip:raw,swapped:view}}
