const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),os=require('node:os'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const id=11045,root=path.resolve(__dirname,'..'),dir=process.env.PROOF_DIR||fs.mkdtempSync(path.join(os.tmpdir(),'proof-')),port=Number(process.env.PORT||8080),base='http://127.0.0.1:'+port+'/';
const server=cp.spawn('python',['-m','http.server',String(port),'--bind','127.0.0.1','--directory',root],{stdio:'ignore'});
const check=async()=>{
 let browser;const log={},errors=[];
 try{
 browser=await chromium.launch({channel:'chrome'});
 console.log('OS',process.platform,os.release(),'Node',process.version,'Playwright',require('playwright/package.json').version,'Chrome',browser.version(),cp.execFileSync('python',['--version'],{encoding:'utf8'}).trim());
 const p=await browser.newPage({deviceScaleFactor:1,reducedMotion:'no-preference',locale:'zh-CN'});p.setDefaultTimeout(6000);
 p.on('pageerror',e=>errors.push(e.message));p.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
 await p.route('**/*',r=>{if(!r.request().url().startsWith(base)){errors.push('external request');return r.abort()}return r.continue()});
 const state=()=>p.evaluate(()=>lab.state()),act=(k,v)=>p.evaluate(([k,v])=>lab.act(k,v),[k,v]),click=s=>p.locator(s).first().click();
 const widths=id===8711||id===11660?[1440,390]:[1366,390];
 async function size(width){await p.setViewportSize({width,height:width===390?844:width===1440?900:768});await p.evaluate(()=>window.lab?.draw())}
 async function snap(name){
  await p.evaluate(()=>document.fonts.ready);
  const layout=await p.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,bad:[...document.querySelectorAll('svg.graphic text')].filter(t=>{const a=t.getBoundingClientRect(),b=t.ownerSVGElement.getBoundingClientRect();return a.left<b.left-2||a.right>b.right+2||a.top<b.top-2||a.bottom>b.bottom+2}).map(t=>t.textContent)}));
  assert.equal(layout.scroll,layout.width);assert.deepEqual(layout.bad,[]);
  await p.screenshot({path:path.join(dir,name+'.png'),fullPage:true,animations:'disabled'});
 }
 async function drag(s,dx){
  await p.locator(s).first().scrollIntoViewIfNeeded();const b=await p.locator(s).first().boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
  await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+dx,y,{steps:5});await p.mouse.up();
 }
 for(const width of widths){
  await size(width);
  await p.goto(base+'reference/');await p.waitForFunction(()=>window.ready);
  assert.equal(server.exitCode,null);
  await snap('start-'+width);
   await click('#example');let s=await state();assert.deepEqual([s.pv,s.uv,s.sessions],[3,1,2]);
   await p.fill('#search','no-match');assert.equal((await state()).pv,0);assert(await p.isDisabled('#export'));await click('#clear');
   await click('summary');s=await state();await click('#bad');assert.match(await p.innerText('#error'),/time/);assert.deepEqual(await state(),s);
   await p.selectOption('#channel','桌面端');await click('#precision');await click('#compare');assert.equal((await state()).roundtrip,'一致');
   assert.equal(await p.locator('tbody tr').count(),4);assert.equal(await p.locator('#plot .label').allTextContents().then(x=>x.join('|')),'12.3400|17.009500|0|5.2');
   await snap('active-'+width);s=await state();
   const [d]=await Promise.all([p.waitForEvent('download'),click('#export')]);const file=await d.path();const bytes=fs.readFileSync(file);
   const parsed=bytes.toString('utf8').trim().split(/\r?\n/).slice(1).map(r=>r.split(','));
   assert.equal(parsed.map(v=>v[0]).join(','),s.ids);assert.equal(parsed.map(v=>v[5]||'NA').join('|'),s.values);
   await p.setInputFiles('#import',{name:'round.csv',mimeType:'text/csv',buffer:bytes});await p.waitForFunction(()=>document.querySelector('#notice').textContent.includes('已载入'));
   assert.equal((await state()).ids,s.ids);assert.equal((await state()).values,s.values);
   console.log(width,'PV/UV/sessions=3/1/2 empty=0 invalid=time rejected CSV roundtrip',s.ids,s.values);
 }
 await size(widths[0]);await p.goto(base+'tests/replay.html');await p.waitForFunction(()=>window.ready);
 for(const type of ['baseline','variation']){
  await p.selectOption('#type',type);assert.equal(await p.evaluate(()=>window.result.stable),true);
  await p.setInputFiles('#file',path.join(root,'input',type+'.json'));await p.waitForFunction(()=>window.result?.records?.length>0);
  await click('#run');const result=await p.evaluate(()=>window.result);
  assert.equal(result.first,null,JSON.stringify(result.first));assert(result.stable);assert.equal(result.records[0].id[0],type==='variation'?'V':'B');
  log[type]=result;console.log(type,'steps='+result.records.length,'runs=2 stable=true','checks='+result.records.reduce((n,r)=>n+r.checks.length,0));
  await click('#events button');
 }
 await p.selectOption('#type','baseline');const altered=JSON.parse(fs.readFileSync(path.join(root,'input','baseline.json'),'utf8'));altered[1].value='';
 await p.setInputFiles('#file',{name:'altered.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(altered))});await p.waitForFunction(()=>window.result.first?.id==='B02');console.log('modified input B02 detected');
 await p.selectOption('#type','variation');await p.selectOption('#type','baseline');await click('#fault');const fault=await p.evaluate(()=>window.result.first);assert.equal(fault.id,'B02');log.fault=fault;
 console.log('negative control',fault.id,fault.field,'detected');assert.deepEqual(errors,[]);fs.writeFileSync(path.join(dir,'events.json'),JSON.stringify(log,null,2)+'\n');
 console.log('external requests=0 console errors=0 PASS');
 }finally{if(browser)await browser.close();server.kill()}
};
check().catch(e=>{console.error(e);process.exitCode=1});
