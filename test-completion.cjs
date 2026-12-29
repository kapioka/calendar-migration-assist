const test=require('node:test'),assert=require('node:assert/strict'),bg=require('./background');
const sid='22222222-2222-4222-8222-222222222222',sid2='33333333-3333-4333-8333-333333333333',sing='44444444-4444-4444-8444-444444444444';
const raw=(d,id=sid)=>({id:id+(id===sing?'_undefined':'_'+d.replaceAll('-','')+'T000000Z'),reference:d,title:id===sing?'単発':id===sid2?'未確認':'週次',calendar:'架空',startDate:d.replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$1年$2月$3日'),endDate:d.replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$1年$2月$3日'),startTime:'09:00',endTime:'10:00',recurrence:id===sing?'なし':'毎週木曜日',reminders:'10分前',location:'架空会議室',description:'架空'});
function fixture(extra=false){
 const month='2027-01',d1=month+'-07',d2=month+'-14',d3=month+'-21',d4=month+'-28';
 const rows=[raw(d1),raw(d2),raw(d4),raw(d1,sing),...(extra?[raw(d4,sid2)]:[])];
 const dayChecks={};for(const r of rows)(dayChecks[r.reference]??=[]).push(r.id);
 const plan=Array.from({length:31},(_,i)=>{const date=month+'-'+String(i+1).padStart(2,'0');return{date,visibleEvent:!!dayChecks[date],minCount:dayChecks[date]?.length||0,unknownOverflow:false};});
 const s={...bg.finalize(bg.begin(bg.fresh(),5,'initial',month,plan),5,'initial',{month,plan,raw:rows,days:Object.keys(dayChecks),dayChecks}),lastTabId:5};
 const n=bg.registerSource(s,5,'/folder/1/event/'+sid+'/edit',{seriesId:sid,source:'visible-original-settings',summary:'毎週木曜日、4回',original:raw(d1)});
 return {n,month,d3,plan,check:{month,plan,days:[d3],raw:[],dayChecks:{[d3]:[]}}};
}
test('only missing date can be repaired; previous records preserved with EXDATE; no full month re-read',()=>{
 const {n,d3,check}=fixture();assert.deepEqual(bg.repairDates(n),[d3]);const old=JSON.stringify(n);
 assert.throws(()=>bg.repairDay(n,4,d3,check));assert.throws(()=>bg.repairDay(n,5,'2027-01-07',check));assert.throws(()=>bg.repairDay(n,5,d3,{...check,days:['2027-01-07']}));
 const r=bg.repairDay(n,5,d3,check);assert.equal(JSON.stringify(n),old);assert.deepEqual(r.events,n.events);assert.deepEqual(r.seriesSources,n.seriesSources);assert.deepEqual(r.dayChecks[d3],[]);assert.deepEqual(bg.repairDates(r),[]);
 assert.throws(()=>bg.repairDay(r,5,d3,check));assert.match(bg.exportFaithful(r,'series').data,/EXDATE:20270121T000000Z/);
 const revived=bg.restoreState(bg.fresh(),8,JSON.parse(bg.recoveryData(r)));assert.deepEqual(revived.dayChecks,r.dayChecks);assert.deepEqual(revived.events,r.events);
});
test('known partial retains recurring masters; unresolved group omitted, not flattened; report shows target',()=>{
 const {n,d3}=fixture(true),p=bg.checkedExport(n);assert.ok(p.ok);assert.equal(p.omitted.length,1);assert.equal(p.omitted[0].id,sid2);assert.equal((p.data.match(/BEGIN:VEVENT/g)||[]).length,2);assert.match(p.data,/RRULE:/);assert.doesNotMatch(p.data,/未確認\r\n/);assert.match(p.data,/LOCATION:架空会議室/);
 const t=bg.issuesText(n);assert.match(t,/calendar-migration-issues.txt/);assert.match(t,/保存先/);assert.ok(t.includes('未確認日：'+d3));assert.match(t,/2027-01-07 09:00　週次/);assert.match(t,/理由：/);assert.doesNotMatch(t,/操作：|確認できた予定だけ保存する場合：|続きから作業するには|画面で日付をクリック/);
 assert.equal(bg.exportFaithful(n).checkedAvailable,true);assert.deepEqual(bg.exportFaithful(n).repairDates,[d3]);
});
test('guided next-date scan uses one targeted request and never begins or finalizes another month',async()=>{
 const {n,d3,check,month,plan}=fixture();let state=n,last,calls=[];
 const {createGuidedFlow}=require('./guided-flow');
 const f=await createGuidedFlow({scan:async(mode,date)=>{assert.equal(mode,'day');assert.equal(date,d3);return check;},makeSession:()=>{throw Error('must not restart');},status:s=>last=s,uuid:()=> 'x',request:async m=>{calls.push(m.type);if(m.type==='migrationExport')return bg.exportFaithful(state);if(m.type==='migrationRepairDay'){state=bg.repairDay(state,5,m.date,m.result);return {ok:true,count:state.events.length,repairDates:bg.repairDates(state)};}throw Error('unexpected');}},{month,plan,resume:{count:n.events.length,months:n.monthAttempts,items:[]}});
 await f.save();assert.deepEqual(last.missingDates,[d3]);assert.ok(f.canCollect(d3));assert.equal(f.canCollect('2027-01-07'),false);await f.collect(d3);assert.deepEqual(last.missingDates,[]);assert.deepEqual(calls,['migrationExport','migrationRepairDay']);assert.equal(state.events.length,n.events.length);
});
