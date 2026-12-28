/* The extension service worker performs local-only, serialized writes. */
if(typeof importScripts==='function')importScripts('core.js');
const core=typeof module!=='undefined'?require('./core'):CalendarCore;
const fresh=()=>({events:[],batches:[],plans:{},dayChecks:{},monthAttempts:[],activeMonth:null});
const fail=m=>{throw Error(m)};
const unresolved=s=>[...new Set((s.monthAttempts||[]).flatMap(m=>(s.plans[m]||[]).filter(d=>d.visibleEvent&&!Object.hasOwn(s.dayChecks,d.date)).map(d=>d.date)))];
const signature=p=>JSON.stringify(p.map(x=>[x.date,x.visibleEvent,x.minCount,x.unknownOverflow]));
function validatePlan(month,plan){
 if(!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)||!Array.isArray(plan))fail('表示月を確認できません。');
 const n=new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).getUTCDate();
 if(plan.length!==n||new Set(plan.map(x=>x.date)).size!==n||plan.some(x=>!core.validDate(x.date)||!x.date.startsWith(month+'-')||typeof x.visibleEvent!=='boolean'||!Number.isSafeInteger(x.minCount)||x.minCount<0||typeof x.unknownOverflow!=='boolean'))fail('表示月の確認リストが不正です。');
}
function begin(s,tabId,sessionId,month,plan){
 validatePlan(month,plan);
 if(s.activeMonth)fail('別の月を収集中です。先に確定してください。');
 if(unresolved(s).some(d=>!d.startsWith(month+'-')))fail('前の月に未収集日があります。');
 if(s.plans[month]&&signature(s.plans[month])!==signature(plan))fail('収集済み月の表示が変わりました。');
 return {...s,activeMonth:{tabId,sessionId,month,signature:signature(plan)}};
}
function finalize(s,tabId,sessionId,r){
 if(!s.activeMonth||s.activeMonth.tabId!==tabId||s.activeMonth.sessionId!==sessionId||s.activeMonth.month!==r?.month)fail('収集中の月が一致しません。');
 validatePlan(r.month,r.plan);
 if(s.activeMonth.signature!==signature(r.plan))fail('月表示が変わりました。');
 if(!Array.isArray(r.raw)||r.raw.length>3100||!Array.isArray(r.days)||!r.dayChecks||new Set(r.days).size!==r.days.length||r.days.length!==Object.keys(r.dayChecks).length)fail('月間収集結果が不正です。');
 const check={...s.dayChecks},seen=new Set();
 for(const d of r.days){
  const p=r.plan.find(x=>x.date===d),ids=r.dayChecks[d];
  if(!p||!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.length>100||p.unknownOverflow||ids.length<p.minCount||(p.visibleEvent&&!ids.length))fail('未確認の予定日です。');
  const row=r.raw.filter(e=>e.reference===d).map(e=>e.id).sort();
  if(JSON.stringify(row)!==JSON.stringify([...ids].sort()))fail('日別件数の照合が一致しません。');
  if(check[d]&&JSON.stringify(check[d])!==JSON.stringify(ids))fail('収集済みの予定一覧が変化しました。');
  check[d]=ids;row.forEach(id=>seen.add(id));
 }
 if(r.raw.some(e=>!r.days.includes(e.reference)||!seen.has(e.id)))fail('確認対象外の予定が含まれます。');
 const normalized=core.merge([],r.raw.map(core.normalize));
 const manual=r.plan.filter(p=>p.visibleEvent&&!Object.hasOwn(check,p.date)).map(p=>p.date);
 const checkedDays=r.plan.filter(p=>Object.hasOwn(check,p.date)).map(p=>p.date);const ids=new Set(checkedDays.flatMap(d=>check[d]));const batch={label:r.month,count:ids.size,days:checkedDays,manual,mode:'month'};
 return {...s,activeMonth:null,plans:{...s.plans,[r.month]:r.plan},dayChecks:check,monthAttempts:[...new Set([...s.monthAttempts,r.month])],events:core.merge(s.events,normalized),batches:[...s.batches.filter(b=>b.label!==r.month),batch]};
}
function authorize(s,sender){
 if(!sender.tab?.id||typeof sender.url!=='string'||new URL(sender.url).origin!=='https://calendar.yahoo.co.jp')fail('Yahoo!カレンダーの対象タブではありません。');
 return sender.tab.id;
}
function exportData(s,kind){
 if(s.activeMonth||unresolved(s).length)fail('未確定・未収集の予定日があります。');
 if(!s.events.length)fail('収集した予定がありません。');
 return kind==='ics'?core.ical(s.events):JSON.stringify({batches:s.batches,events:s.events,unresolved:unresolved(s)},null,2);
}
if(typeof chrome!=='undefined'&&chrome.runtime?.onMessage){
 let tail=Promise.resolve();
 chrome.runtime.onMessage.addListener((m,sender,send)=>{
  if(!['migrationBegin','migrationFinalize','migrationExport','migrationCancel'].includes(m?.type))return false;
  tail=tail.catch(()=>{}).then(async()=>{
   try{
    const current={...fresh(),...(await chrome.storage.session.get('migration')).migration};
    const tabId=authorize(current,sender);
    if(m.type==='migrationExport'){
      if(current.lastTabId!==tabId)fail('収集したタブで保存してください。');
      send({ok:true,data:exportData(current,m.kind),pending:unresolved(current),count:current.events.length});return;
    }
    if(m.type==='migrationCancel'&&(current.activeMonth?.tabId!==tabId||current.activeMonth?.sessionId!==m.sessionId))fail('収集中の月が一致しません。');const next=m.type==='migrationBegin'?begin(current,tabId,m.sessionId,m.month,m.plan):m.type==='migrationCancel'?{...current,activeMonth:null}:finalize(current,tabId,m.sessionId,m.result);
    next.lastTabId=tabId;await chrome.storage.session.set({migration:next});
    send({ok:true,pending:unresolved(next),count:next.events.length});
   }catch(e){send({error:String(e.message||e)});}
  });
  return true;
 });
}
if(typeof module!=='undefined')module.exports={fresh,begin,finalize,unresolved,exportData,authorize};