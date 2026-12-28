const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),bg=require('./background');
const code=fs.readFileSync(__dirname+'/session.js','utf8');
function fixture({emptyJanuary=false}={}){
 let month='2026-12',date=month+'-22',state=bg.fresh(),downloads=[],handler=null;const keys=['2026-12-22','2026-12-29',...(emptyJanuary?[]:['2027-01-02'])];
 const plan=()=>Array.from({length:31},(_,i)=>{const d=month+'-'+String(i+1).padStart(2,'0');return{date:d,visibleEvent:keys.includes(d),minCount:keys.includes(d)?1:0,unknownOverflow:false};});
 const id=d=>'12345678-1234-1234-1234-'+d.replaceAll('-','').padStart(12,'0')+'_undefined';
 const raw=d=>({id:id(d),title:'架空',calendar:'架空',reference:d,startDate:Number(d.slice(5,7))+'月'+Number(d.slice(8,10))+'日',endDate:Number(d.slice(5,7))+'月'+Number(d.slice(8,10))+'日',startTime:'09:00',endTime:'10:00',recurrence:'なし'});
 const make=(tag='div')=>({tag,style:{},children:[],textContent:'',disabled:false,attrs:{},setAttribute(k,v){this.attrs[k]=v},append(...x){this.children.push(...x);x.forEach(c=>c.parent=this)},replaceChildren(){this.children=[]},remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this)},contains(e){return this===e||this.children.some(c=>c.contains(e))},addEventListener(k,fn){this.listener=fn},click(){downloads.push(this.download)}});
 const body=make(),document={body,createElement:make,addEventListener(t,fn){handler=fn},removeEventListener(){handler=null}};
 let timerFn=null;
 const ctx={document,scanYahoo:async mode=>mode==='plan'?{month,plan:plan()}:{month,plan:plan(),days:[date],raw:[raw(date)],dayChecks:{[date]:[id(date)]}},crypto:{randomUUID:()=>Math.random().toString()},chrome:{runtime:{sendMessage:async m=>{try{if(m.type==='migrationBegin')state=bg.begin(state,1,m.sessionId,m.month,m.plan);if(m.type==='migrationFinalize')state=bg.finalize(state,1,m.sessionId,m.result);if(m.type==='migrationExport')return {ok:true,data:bg.exportData(state,m.kind)};return {ok:true,count:state.events.length,pending:bg.unresolved(state)}}catch(e){return{error:e.message}}}}},setTimeout:fn=>{timerFn=fn;return 1},clearTimeout:()=>{timerFn=null},URL:{createObjectURL:()=>'',revokeObjectURL(){}},Blob,confirm:()=>false,console};
 vm.createContext(ctx);vm.runInContext(code,ctx);
 const panel=()=>body.children[0],buttons=()=>panel().children[1].children,button=t=>buttons().find(b=>b.textContent.includes(t));
 const click=async b=>{b.listener({isTrusted:true,stopPropagation(){}});for(let i=0;i<10;i++)await new Promise(setImmediate)};
 const day=async d=>{date=d;handler({isTrusted:true,target:{closest:()=>({dataset:{date}})},preventDefault(){},stopImmediatePropagation(){}});const fn=timerFn;timerFn=null;if(fn)fn();for(let i=0;i<10;i++)await new Promise(setImmediate);};
 return {start:()=>ctx.monthClickSession('start'),view:()=>panel().children[0].textContent,button,click,day,change:m=>{month=m;date=m+'-02'},state:()=>state,downloads};
}
test('trusted on-page controls complete month then save and advance without reopening popup',async()=>{
 let f=fixture();assert.ok((await f.start()).ok);await f.day('2026-12-22');assert.match(f.view(),/確認済み1日/);await f.day('2026-12-29');assert.match(f.view(),/確認済み2日/);
 await f.click(f.button('確定'));assert.equal(f.state().events.length,2);assert.match(f.view(),/確定しました/);await f.click(f.button('照合用JSON'));assert.deepEqual(f.downloads,['migration-check.json']);assert.equal(f.button('保存を開始済み').disabled,true);
 await f.click(f.button('次の月'));assert.match(f.view(),/先にYahoo/);f.change('2027-01');await f.click(f.button('次の月'));await f.day('2027-01-02');await f.click(f.button('確定'));assert.equal(f.state().events.length,3);await f.click(f.button('ICSを保存'));assert.deepEqual(f.downloads,['migration-check.json','yahoo-calendar-migration.ics']);
});
test('partial month cannot be silently finalized or exported',async()=>{
 let f=fixture();await f.start();await f.day('2026-12-22');await f.click(f.button('確定'));assert.equal(f.state().events.length,0);assert.ok(f.state().activeMonth);assert.equal(f.button('ICSを保存'),undefined);
});
test('empty month can be confirmed even if a blank date is clicked; prior month remains intact',async()=>{
 let f=fixture({emptyJanuary:true});await f.start();await f.day('2026-12-22');await f.day('2026-12-29');await f.click(f.button('確定'));f.change('2027-01');await f.click(f.button('次の月'));assert.match(f.view(),/予定はありません/);await f.day('2027-01-02');await f.click(f.button('確定'));assert.equal(f.state().events.length,2);assert.equal(f.state().batches.find(b=>b.label==='2027-01').count,0);assert.deepEqual(bg.unresolved(f.state()),[]);
});