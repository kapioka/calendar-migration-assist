const {test}=require('node:test'),assert=require('node:assert/strict');
const {createClickSession}=require('./session');
const A='2026-12-22',B='2026-12-29';
const plan=[A,B].map(date=>({date,visibleEvent:true,minCount:1,unknownOverflow:false}));
const result=(date,id='id-'+date)=>({month:'2026-12',plan,days:[date],raw:[{id,title:'架空'}],dayChecks:{[date]:[id]}});
test('one session collects two actual user-selected dates, no repeated popup',async()=>{let n=0;const statuses=[];const s=createClickSession(async()=>result(n++?B:A),x=>statuses.push(x),{month:'2026-12',plan});await s.collect(A);await s.collect(B);assert.deepEqual(s.result().days,[A,B]);assert.deepEqual(s.result().manual,[]);assert.equal(statuses.at(-1).count,2);});
test('partial click session exposes uncollected dates',async()=>{const s=createClickSession(async()=>result(A),()=>{},{month:'2026-12',plan});await s.collect(A);assert.deepEqual(s.result().manual,[B]);});
test('wrong focus or date stops session',async()=>{let calls=0;const s=createClickSession(async()=>{calls++;return result(B)},()=>{},{month:'2026-12',plan});await s.collect(A);await s.collect(B);assert.equal(calls,1);assert.throws(()=>s.result(),/一致/);});
test('month or plan changes stop session',async()=>{const s=createClickSession(async()=>({...result(A),plan:[]}),()=>{},{month:'2026-12',plan});await s.collect(A);assert.throws(()=>s.result(),/変化/);});
test('click while collecting does not start second scan, cannot finalize',async()=>{let resolve;let count=0;const s=createClickSession(()=>{count++;return new Promise(r=>resolve=r)},()=>{},{month:'2026-12',plan});const p=s.collect(A);await s.collect(B);assert.throws(()=>s.result(),/収集中/);resolve(result(A));await p;assert.equal(count,1);assert.deepEqual(s.result().manual,[B]);});
test('repeated date does not duplicate or swallow changed detail',async()=>{let n=0;const s=createClickSession(async()=>{let r=result(A);if(n++===2)r.raw[0].title='変更';return r},()=>{},{month:'2026-12',plan});await s.collect(A);await s.collect(A);assert.equal(s.result().raw.length,1);await s.collect(A);assert.throws(()=>s.result(),/詳細が変化/);});
test('cross-date duplicated ID count only once; month final merge normalizes events',async()=>{let n=0;let status;const s=createClickSession(async()=>result(n++?B:A,'spanning'),x=>status=x,{month:'2026-12',plan});await s.collect(A);await s.collect(B);assert.equal(status.count,1);assert.equal(s.result().raw.length,2);});
test('scan error is terminal; cannot finalize or silently pretend completion',async()=>{const s=createClickSession(async()=>({error:'件数不一致'}),()=>{},{month:'2026-12',plan});await s.collect(A);assert.throws(()=>s.result(),/不一致/);});
test('month render settles across three matching snapshots despite transient markers',async()=>{const {stableCalendarPlan}=require('./session');let n=0;let plans=[[],plan,plan,plan];const r=await stableCalendarPlan(async()=>({month:'2026-12',plan:plans[Math.min(n++,3)]}),async()=>{});assert.deepEqual(r.plan,plan);assert.equal(n,4);});
test('unstable render fails rather than accepting partially displayed month',async()=>{const {stableCalendarPlan}=require('./session');let n=0;const r=await stableCalendarPlan(async()=>({month:'2026-12',plan:n++%2?plan:[]}),async()=>{});assert.ok(r.error);assert.equal(n,20);});
test('extension reload cleans only tagged or exact legacy right-bottom panels, retaining active one',()=>{
 const {removeDuplicateMigrationPanels}=require('./session');const tag=(tagName,textContent='')=>({tagName,textContent});
 function panel({marked=false,legacy=true,position='fixed'}={}){return {style:{position,zIndex:'2147483647',right:'12px'},children:legacy?[tag('DIV'),tag('DIV'),tag('BUTTON','移行ファイルを保存'),tag('BUTTON','確認する'),tag('DIV'),tag('DETAILS')]:[tag('DIV')],getAttribute:k=>marked?'migration-assist-v1':null,removed:false,remove(){this.removed=true;}};}
 const active=panel({marked:true}),staleLegacy=panel(),staleTagged=panel({marked:true}),unrelated=panel({legacy:false}),notFixed=panel({marked:true,position:'absolute'});
 const doc={querySelectorAll:()=>[active,staleLegacy,staleTagged,unrelated,notFixed]};
 assert.equal(removeDuplicateMigrationPanels(doc,active),2);
 assert.equal(active.removed,false);assert.equal(staleLegacy.removed,true);assert.equal(staleTagged.removed,true);assert.equal(unrelated.removed,false);assert.equal(notFixed.removed,false);
});