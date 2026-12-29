const {test}=require('node:test'),assert=require('node:assert/strict'),core=require('./core'),bg=require('./background');
const series='12345678-1234-1234-1234-123456789abc', single='12345678-1234-1234-1234-123456789abd_undefined';
const dates=['2026-12-22','2026-12-29','2027-01-05','2027-01-12'];
const label=d=>Number(d.slice(5,7))+'月'+Number(d.slice(8,10))+'日';
const occurrence=d=>({id:series+'_'+d.replaceAll('-','')+'T000000Z',reference:d,title:'架空・毎週会議',calendar:'架空',startDate:label(d),endDate:label(d),startTime:'09:00',endTime:'10:00',recurrence:'毎週',reminders:'なし',location:'架空場所',description:'架空メモ'});
const independent={...occurrence(dates[1]),id:single,recurrence:'なし'};
function result(month,raw){
 const dayChecks={};for(const e of raw)(dayChecks[e.reference]??=[]).push(e.id);for(const ids of Object.values(dayChecks))ids.sort();
 const days=Object.keys(dayChecks),length=new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).getUTCDate();
 const plan=Array.from({length},(_,i)=>{const date=month+'-'+String(i+1).padStart(2,'0'),n=dayChecks[date]?.length||0;return{date,visibleEvent:n>0,minCount:n,unknownOverflow:false};});
 return{month,plan,days,raw,dayChecks};
}
const commit=(s,r,sid)=>bg.finalize(bg.begin(s,1,sid,r.month,r.plan),1,sid,r);
test('weekly series across December/January exports each occurrence; identical single event stays separate',()=>{
 const december=result('2026-12',[occurrence(dates[0]),occurrence(dates[1]),independent]);
 const january=result('2027-01',[occurrence(dates[2]),occurrence(dates[3])]);
 let s=commit(bg.fresh(),december,'dec');s=commit(s,january,'jan');
 assert.equal(s.events.length,5);assert.equal(s.events.filter(e=>e.recurring).length,4);
 assert.equal(new Set(s.events.map(e=>e.id)).size,5);assert.deepEqual(bg.unresolved(s),[]);
 const ics=bg.exportData(s,'ics');
 assert.equal((ics.match(/BEGIN:VEVENT/g)||[]).length,5);assert.equal(ics.includes('RRULE:'),false);
 for(const d of dates){const dt=d.replaceAll('-','');assert.ok(ics.includes('DTSTART:'+dt+'T000000Z'));assert.ok(ics.includes('DTEND:'+dt+'T010000Z'));}
 assert.equal((ics.match(/DTSTART:20261229T000000Z/g)||[]).length,2);
 assert.ok(ics.includes('LOCATION:架空場所'));assert.ok(ics.includes('DESCRIPTION:架空メモ'));
 // Recollection of the same month must not inflate the event count.
 s=commit(s,december,'dec-retry');assert.equal(s.events.length,5);assert.equal(new Set(s.events.map(e=>e.id)).size,5);
});
test('same weekly occurrence spanning year boundary is collected from both dates but exported once',()=>{
 const base={id:series+'_20261231T143000Z',title:'架空・夜間週次',calendar:'架空',startDate:'12月31日',endDate:'1月1日',startTime:'23:30',endTime:'01:00',recurrence:'毎週',reminders:'なし'};
 const d={...base,reference:'2026-12-31'},j={...base,reference:'2027-01-01'};
 assert.deepEqual(core.normalize(d),core.normalize(j));
 let s=commit(bg.fresh(),result('2026-12',[d]),'dec');s=commit(s,result('2027-01',[j]),'jan');
 assert.equal(s.events.length,1);
 const ics=bg.exportData(s,'ics');assert.ok(ics.includes('DTSTART:20261231T143000Z'));assert.ok(ics.includes('DTEND:20261231T160000Z'));assert.equal((ics.match(/BEGIN:VEVENT/g)||[]).length,1);
});
test('duplicate recurrence ID with conflicting date or time is blocked',()=>{
 const original=occurrence('2026-12-29'),changed={...original,endTime:'11:00'};
 let s=commit(bg.fresh(),result('2026-12',[original]),'first');
 assert.throws(()=>commit(s,result('2026-12',[changed]),'changed'),/変化|変更|変わり/);
 assert.equal(s.events.length,1);
});