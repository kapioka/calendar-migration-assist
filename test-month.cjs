const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),core=require('./core');
const source=fs.readFileSync(__dirname+'/scan.js','utf8');
const id=n=>'12345678-1234-1234-1234-'+String(n).padStart(12,'0')+'_undefined';
const date=n=>'2026-12-'+String(n).padStart(2,'0');
const wd=d=>'日月火水木金土'[new Date(d+'T00:00:00Z').getUTCDay()];
const label=d=>Number(d.slice(5,7))+'月'+Number(d.slice(8,10))+'日('+wd(d)+')';
const ev=(n,d,title='架空'+n,end=d)=>({id:id(n),title,day:d,end,startTime:'09:00',endTime:'10:00'});
function fixture({initial=29,items={},more={},clickFails=false,changed=false,badTitle=false,spans=[]}={}){
 let focus=date(initial),detail=null,clock=0,clickHistory=[],rowReads=0;
 const rect=n=>({left:(n-1)%7*100,right:(n-1)%7*100+99,top:Math.floor((n-1)/7)*100,bottom:Math.floor((n-1)/7)*100+99});
 const visible=(attrs={})=>Object.defineProperties({getClientRects:()=>[{}],innerText:''},Object.getOwnPropertyDescriptors(attrs));
 const eventElements=new Map();
 function marker(n,evs){return evs.map((e,i)=>visible({innerText:e.title,getBoundingClientRect:()=>{const r=rect(n),span=spans.find(s=>s.from===n&&s.index===i);return {...r,top:r.top+5,bottom:r.top+15,right:span?rect(span.to).right:r.right}},isConnected:true,dispatchEvent:e=>{if(e.type==='mouseup'){clickHistory.push(n);if(!clickFails)focus=date(n)}return true}}))}
 const cells=Array.from({length:31},(_,idx)=>{const n=idx+1,evs=items[n]||[],only=marker(n,evs),ml=more[n]===undefined?[]:[visible({innerText:more[n],isConnected:true,dispatchEvent:e=>{if(e.type==='mouseup'){clickHistory.push(n);if(!clickFails)focus=date(n)}return true}})];eventElements.set(n,only);return visible({dataset:{date:date(n)},get className(){return focus===date(n)?'_fc-daygrid-day-focused_fixture':''},querySelectorAll:s=>s==='.fc-daygrid-event'?only:s==='.fc-daygrid-more-link'?ml:[...only,...ml],querySelector:s=>[...only,...ml][0]||null,getBoundingClientRect:()=>rect(n)})});
 function dayRows(){const n=Number(focus.slice(-2));const entries=items[n]||[];return entries.map(entry=>{const p=visible({innerText:entry.title,className:'title'}),d=visible({innerText:entry.allDay?'終日\n'+entry.title:entry.title,querySelectorAll:()=>[p]});const a=visible({parentElement:{id:entry.id},innerText:d.innerText,querySelector:()=>d,click(){detail=entry}});return a})}
 function panel(){if(detail)return null;return visible({innerText:label(focus),querySelectorAll:()=>{rowReads++;const rs=dayRows();if(changed&&rowReads>2)return rs.slice(0,-1);return rs}})}
 function details(){if(!detail)return null;const e=detail;
 const values={'startTime.date.display':label(e.day),'endTime.date.display':label(e.end),'startTime.time.display':e.startTime,'endTime.time.display':e.endTime,'recurrence':e.recurrence||'なし','reminders':'なし'};
 const icons=['calendar','location','description'].map(name=>visible({getAttribute:()=>'/'+name+'.svg',closest:()=>({querySelector:()=>({innerText:name==='calendar'?'架空':'メモ'})})}));
 return visible({querySelector:s=>{const key=s.match(/data-testid="([^"]+)"/)?.[1];return key==='back-button'?visible({click:()=>{detail=null}}):values[key]!==undefined?visible({innerText:values[key]}):null},querySelectorAll:s=>s==='svg[data-src]'?icons:[visible({innerText:badTitle?'偽の名前':e.title})]})}
 const doc={getElementById:k=>k==='cl_month_list'?panel():k==='cl_detail'?details():null,querySelectorAll:s=>s==='button'?[visible({innerText:'2026年12月'})]:s==='.fc-daygrid-event'?[...eventElements.values()].flat():cells};
 class UIEvent {constructor(type,settings){this.type=type;Object.assign(this,settings)}}; const ctx={PointerEvent:UIEvent,MouseEvent:UIEvent,document:doc,location:{origin:'https://calendar.yahoo.co.jp',pathname:'/'},getComputedStyle:()=>({visibility:'visible'}),performance:{now:()=>clock+=200},setTimeout:fn=>fn(),Date,Error,Map,Set,JSON,String,Number,Promise,console};
 vm.createContext(ctx);vm.runInContext(source,ctx);return {run:m=>ctx.scanYahoo(m),clickHistory};
}
test('day list collects every displayed same-day event and exports valid ICS',async()=>{let a=ev(1,date(22)),b=ev(2,date(22));let f=fixture({initial:22,items:{22:[a,b],29:[ev(3,date(29))]}});let r=await f.run('day');assert.ifError(r.error);assert.deepEqual([...r.days],[date(22)]);assert.equal(r.dayChecks[date(22)].length,2);assert.equal(core.ical(r.raw.map(core.normalize)).match(/BEGIN:VEVENT/g).length,2);assert.deepEqual(f.clickHistory,[]);});
test('automatic date switching no longer supported',async()=>{let f=fixture({initial:25,items:{22:[ev(1,date(22))]}});let r=await f.run('month');assert.ok(r.error);assert.deepEqual(f.clickHistory,[]);});
test('visible overflow larger than list blocks day',async()=>{let f=fixture({initial:22,items:{22:[ev(1,date(22))]},more:{22:'+3'}});assert.ok((await f.run('day')).error);});
test('unknown overflow text cannot be treated as full list',async()=>{let f=fixture({initial:22,items:{22:[ev(1,date(22))]},more:{22:'ほかの予定'}});assert.ok((await f.run('day')).error);});
test('spanning event marks all covered dates, including non-anchor cell',async()=>{let a=ev(1,date(22),'跨ぎ',date(23));let f=fixture({initial:22,items:{22:[a]},spans:[{from:22,to:23,index:0}]});let r=await f.run('plan');assert.ifError(r.error);assert.equal(r.plan.find(p=>p.date===date(23)).visibleEvent,true);});
test('spanning visible marker with no day list is incomplete',async()=>{let a=ev(1,date(22),'跨ぎ',date(23));let f=fixture({initial:23,items:{22:[a]},spans:[{from:22,to:23,index:0}]});let r=await f.run('day');assert.ok(r.error);});
test('changed list or detail identity aborts entire day',async()=>{for(const opt of [{badTitle:true},{changed:true}]){let f=fixture({initial:22,items:{22:[ev(1,date(22))]},...opt});let r=await f.run('day');assert.ok(r.error);assert.equal('raw'in r,false);}});
test('plan lists all days without collecting arbitrary data',async()=>{let f=fixture({initial:22,items:{22:[ev(1,date(22))],29:[ev(2,date(29))]}});let r=await f.run('plan');assert.ifError(r.error);assert.equal(r.plan.length,31);assert.equal(r.raw.length,0);assert.deepEqual(f.clickHistory,[]);});
test('empty visible month never invents events',async()=>{let f=fixture();let r=await f.run('plan');assert.ifError(r.error);assert.equal(r.plan.length,31);assert.ok(r.plan.every(p=>!p.visibleEvent));});
test('recurring instances retain occurrence identity',async()=>{let a={...ev(4,date(22)),id:id(4).replace('undefined','20261222T000000Z'),recurrence:'毎週'};let f=fixture({initial:22,items:{22:[a]}});let r=await f.run('day');assert.ifError(r.error);assert.equal(core.normalize(r.raw[0]).recurring,true);});
test('popup blocks ICS save until unresolved month date is collected',async()=>{
 const elements=new Map(),buttons=['scan','month','finish','day','clear','download','manifest'];for(const k of [...buttons,'count','months','plan','pending','status','preview'])elements.set(k,{textContent:'',disabled:false,replaceChildren(){},append(){}});
 const e=core.normalize({id:id(1),reference:date(22),title:'架空',calendar:'架空',startDate:label(date(22)),endDate:label(date(22)),startTime:'9:00',endTime:'10:00',recurrence:'なし'});
 let saved={events:[e],batches:[{label:'2026-12',count:1,days:[date(22)]}],plans:{'2026-12':[{date:date(22),visibleEvent:true,minCount:1,unknownOverflow:false},{date:date(29),visibleEvent:true,minCount:1,unknownOverflow:false}]},dayChecks:{[date(22)]:[id(1)]},monthAttempts:['2026-12']},downloads=0;
 const res={month:'2026-12',plan:saved.plans['2026-12'],days:[date(29)],raw:[{id:id(2),reference:date(29),title:'架空2',calendar:'架空',startDate:label(date(29)),endDate:label(date(29)),startTime:'9:00',endTime:'10:00',recurrence:'なし'}],manual:[],dayChecks:{[date(29)]:[id(2)]}};
 const chrome={storage:{session:{get:async()=>({migration:saved}),set:async o=>{saved=o.migration}}},tabs:{query:async()=>[{id:1,url:'https://calendar.yahoo.co.jp/'}]},scripting:{executeScript:async()=>[{result:res}]}};
 const ctx={document:{getElementById:k=>elements.get(k),createElement:()=>({click:()=>downloads++})},chrome,CalendarCore:core,scanYahoo:()=>{},URL:{createObjectURL:()=>'',revokeObjectURL:()=>{}},Blob:global.Blob,setTimeout:fn=>fn(),confirm:()=>false};
 vm.createContext(ctx);vm.runInContext(fs.readFileSync(__dirname+'/popup.js','utf8'),ctx);await new Promise(setImmediate);
 assert.equal(elements.get('download').disabled,true);assert.ok(elements.get('pending').textContent.includes(date(29)));
 elements.get('download').onclick();assert.equal(downloads,0);
 await elements.get('day').onclick();assert.equal(elements.get('download').disabled,false);assert.equal(saved.events.length,2);assert.equal(elements.get('pending').textContent,'');
 elements.get('download').onclick();assert.equal(downloads,1);
});

test('month plan works even when no visible day is selected',async()=>{let f=fixture({initial:0});let r=await f.run('plan');assert.ifError(r.error);assert.equal(r.plan.length,31);});