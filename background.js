/* The extension service worker performs local-only, serialized writes. */
if(typeof importScripts==='function')importScripts('core.js','fidelity.js','series-evidence.js');
const core=typeof module!=='undefined'?require('./core'):CalendarCore;const fidelity=typeof module!=='undefined'?require('./fidelity'):CalendarFidelity;const series=typeof module!=='undefined'?require('./series-evidence'):CalendarSeries;
const fresh=()=>({events:[],batches:[],plans:{},dayChecks:{},monthAttempts:[],activeMonth:null,seriesSources:{}});
const fail=m=>{throw Error(m)};
const unresolved=s=>[...new Set((s.monthAttempts||[]).flatMap(m=>(s.plans[m]||[]).filter(d=>d.visibleEvent&&!Object.hasOwn(s.dayChecks,d.date)).map(d=>d.date)))];
const signature=p=>JSON.stringify(p.map(x=>[x.date,x.visibleEvent,x.minCount,x.unknownOverflow,x.visibleText]));
function validatePlan(month,plan){
 if(!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)||!Array.isArray(plan))fail('表示月を確認できません。');
 const n=new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).getUTCDate();
 if(plan.length!==n||new Set(plan.map(x=>x.date)).size!==n||plan.some(x=>!core.validDate(x.date)||!x.date.startsWith(month+'-')||typeof x.visibleEvent!=='boolean'||!Number.isSafeInteger(x.minCount)||x.minCount<0||typeof x.unknownOverflow!=='boolean'||(x.visibleText!==undefined&&(typeof x.visibleText!=='string'||x.visibleText.length>10000))))fail('表示月の確認リストが不正です。');
}
function begin(s,tabId,sessionId,month,plan){
 validatePlan(month,plan);
 if(s.activeMonth)fail('別の月を収集中です。先に確定してください。');
 if(unresolved(s).some(d=>!d.startsWith(month+'-')))fail('前の月に未収集日があります。');
 if(s.plans[month]&&signature(s.plans[month])!==signature(plan))fail('収集済み月の表示が変わりました。');
 return {...s,activeMonth:{tabId,sessionId,month,signature:signature(plan)}};
}
function finalize(s,tabId,sessionId,r,{draftOnly=false}={}){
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
 const normalized=core.merge([],r.raw.map(core.normalize));const needs=expectedDates(withSources(s,[...s.events,...normalized]),r.month);if(!draftOnly&&needs.some(d=>!Object.hasOwn(check,d)))fail('繰り返しの例外確認日が未収集です。');
 const manual=r.plan.filter(p=>p.visibleEvent&&!Object.hasOwn(check,p.date)).map(p=>p.date);
 const checkedDays=r.plan.filter(p=>Object.hasOwn(check,p.date)).map(p=>p.date);const ids=new Set(checkedDays.flatMap(d=>check[d]));const batch={label:r.month,count:ids.size,days:checkedDays,manual,mode:'month'};
 return {...s,activeMonth:null,plans:{...s.plans,[r.month]:r.plan},dayChecks:check,monthAttempts:[...new Set([...s.monthAttempts,r.month])],events:mergeSourceRecovery(s.events,normalized),batches:[...s.batches.filter(b=>b.label!==r.month),batch]};
}
function mergeSourceRecovery(old,added){
 const prior=new Map(old.map(e=>[e.id,e]));
 const merged=added.map(e=>{const before=prior.get(e.id);if(!before)return e;const {seriesSource:a,...baseA}=before,{seriesSource:b,...baseB}=e;if(JSON.stringify(baseA)!==JSON.stringify(baseB))fail('同じ予定の内容が変わりました。収集内容を確認してください。');if(a&&!a.error&&(!b||b.error))return before;if((!a||a.error)&&b&&!b.error)return e;if((!a||a.error)&&(!b||b.error))return e;return core.merge([before],[e])[0];});
 const recovered=new Map(merged.map(e=>[e.id,e]));return core.merge(old.filter(e=>!recovered.has(e.id)),merged);
}
function authorize(s,sender){
 if(!sender.tab?.id||typeof sender.url!=='string'||new URL(sender.url).origin!=='https://calendar.yahoo.co.jp')fail('Yahoo!カレンダーの対象タブではありません。');
 return sender.tab.id;
}
function exportData(s,kind){
 if(s.activeMonth||unresolved(s).length)fail('未確定・未収集の予定日があります。');
 if(!s.events.length)fail('収集した予定がありません。');
 return kind==='ics'?core.ical(s.events):JSON.stringify({batches:s.batches,events:withSources(s),unresolved:unresolved(s)},null,2);
}
function expectedDates(events,month){
 return [...new Set(events.flatMap(e=>e.seriesSource?series.expectedFor(e.seriesSource,month):[]))].sort();
}
function withSources(s,events=s.events){return events.map(e=>{const src=s.seriesSources?.[e.id.split('_')[0]];return e.recurring&&src?{...e,seriesSource:src}:e;});}
function sourceList(s){const seen=new Map();for(const e of s.events){if(e.recurring&&!e.exception&&!s.seriesSources?.[e.id.split('_')[0]]&&!seen.has(e.id.split('_')[0]))seen.set(e.id.split('_')[0],{seriesId:e.id.split('_')[0],id:e.id,title:e.title,calendar:e.calendar,allDay:e.allDay,start:e.start,startTime:e.startTime});}return [...seen.values()];}
async function currentOriginalPath(s,sender,getTab,source){
 const tabId=authorize(s,sender);
 if(sender.frameId!==0||sender.origin&&sender.origin!=='https://calendar.yahoo.co.jp'||s.lastTabId!==tabId||s.activeMonth)fail('確定済みの収集タブのメイン画面で原本を確認してください。');
 // sender.url can be the original document URL after a same-document SPA
 // navigation. Ask Chrome for the CURRENT URL of the same sender tab.
 const tab=await getTab(tabId);
 if(!tab||tab.id!==tabId||typeof tab.url!=='string'||tab.pendingUrl&&tab.pendingUrl!==tab.url)fail('現在のタブURLが確認できません。');
 let url;try{url=new URL(tab.url);}catch{fail('現在のタブURLが確認できません。');}
 if(url.origin!=='https://calendar.yahoo.co.jp')fail('現在のタブはYahoo!カレンダーではありません。');
 const id=url.pathname.match(/^\/folder\/\d+\/event\/([0-9a-f-]{36})\/edit$/i)?.[1];if(!id||id!==source?.seriesId)fail('現在の全予定編集画面のシリーズIDが一致しません。');
 return url.pathname;
}
function reconciledObservedUrl(source,original,items){
 const raw=source.originalUrlObserved??original.url;
 // Only this narrowly evidenced equivalence is permitted: the editor
 // displays a bare URL and every ordinary occurrence explicitly displays
 // the same full href. The scheme is not invented or changed.
 if(typeof raw!=='string'||!raw||/^https?:\/\//i.test(raw))return {original};
 if(!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d{1,5})?(?:[/?#][^\s\r\n\\]*)?$/i.test(raw))return {original};
 const ordinary=items.filter(e=>!e.exception);if(!ordinary.length)return {original};
 const hrefs=[...new Set(ordinary.map(e=>e.url))];if(hrefs.length!==1||typeof hrefs[0]!=='string'||!/^https?:\/\//i.test(hrefs[0]))return {original};
 const href=hrefs[0];if(source.originalUrlObserved!==undefined&&original.url!==href)fail('URL原本と以前の明示リンクが一致しません。');
 let a,b;try{b=new URL(href);a=new URL(b.protocol+'//'+raw);}catch{return {original};}
 if(!['http:','https:'].includes(b.protocol)||a.username||a.password||b.username||b.password||a.host!==b.host||a.pathname!==b.pathname||a.search!==b.search||a.hash!==b.hash)return {original};
 return {original:{...original,url:href},originalUrlObserved:raw,urlEvidence:'all-ordinary-occurrence-visible-href'};
}
function registerSource(s,tabId,path,source){
 if(s.lastTabId!==tabId||s.activeMonth)fail('確定済みの収集タブで原本を確認してください。');
 const id=path.match(/^\/folder\/\d+\/event\/([0-9a-f-]{36})\/edit$/i)?.[1];if(!id||id!==source?.seriesId)fail('原本のシリーズIDが一致しません。');
 if(s.seriesSources?.[id])fail('このシリーズは確認済みです。');
 const target=sourceList(s).find(e=>e.seriesId===id);if(!target||source.original?.id!==target.id)fail('確認対象外のシリーズ');
 const parsed=series.parseVisibleSource(source),e=parsed.original;
 if(e.title!==target.title||e.calendar!==target.calendar||e.allDay!==target.allDay)fail('原本と収集済み予定が一致しません。');
 const relevant=s.events.filter(item=>item.id.split('_')[0]===id);
 const reconciled=reconciledObservedUrl(source,e,relevant);
 if(source.originalUrlObserved!==undefined&&reconciled.originalUrlObserved===undefined)fail('保存されたURL照合根拠を再確認できません。');
 const normalized={...source,...reconciled};
 const next={...s,seriesSources:{...s.seriesSources,[id]:normalized}};
 const group=withSources(next).filter(item=>item.id.split('_')[0]===id),ev=series.evidenceFrom(group,s.dayChecks);
 if(!ev.evidence.length)fail(ev.missing.map(x=>x.message).join('／')||'原本を照合できません。');
 const verified=fidelity.buildFidelity(group,ev.evidence,{allowIncompleteSeries:true});
 if(verified.problems.some(p=>p.kind==='series'))fail(verified.problems.filter(p=>p.kind==='series').map(p=>p.message).join('／'));
 return next;
}
function verificationReport(s){
 if(s.activeMonth||unresolved(s).length)fail('未確定・未収集の予定日があります。');
 const events=withSources(s), groups=new Map(),verified=[],issues=[];
 for(const e of events){const k=e.recurring?e.id.split('_')[0]:e.id;(groups.get(k)||groups.set(k,[]).get(k)).push(e);}
 for(const [id,items] of groups){const ev=series.evidenceFrom(items,s.dayChecks),r=fidelity.buildFidelity(items,ev.evidence);if(r.ics&&r.fullyVerified)verified.push({id,events:items,series:ev.evidence});else issues.push({id,date:items[0].start,title:items[0].title,count:items.length,eventDates:[...new Set(items.map(e=>e.start+' '+(e.startTime||'終日')))].sort(),reasons:[...new Set([...r.problems.map(p=>p.message),...ev.missing.map(p=>p.message)])],dates:[...new Set(ev.missing.flatMap(x=>x.dates||[]))],action:items[0].recurring?(s.seriesSources?.[id]?'対象月の未確認日を確認、または未確認の例外範囲を承知して保存':'対象予定を開く → 全ての予定を編集 → 右下の案内に従って原本・繰り返し設定を確認 → 保存せずキャンセル'):'対象日の元予定を確認して再収集'});}
 return {verified:{format:'calendar-migration-verified-v1',verified,verifiedCount:verified.reduce((n,x)=>n+x.events.length,0),unverifiedCount:issues.reduce((n,x)=>n+x.count,0)},issues};
}
// Only one already-identified missing date in a previously collected month.
function repairDates(s){
 if(s.activeMonth||unresolved(s).length)return [];
 return [...new Set(series.evidenceFrom(withSources(s),s.dayChecks).missing.flatMap(x=>x.dates||[]))].filter(d=>s.monthAttempts.includes(d.slice(0,7))&&!Object.hasOwn(s.dayChecks,d)).sort();
}
function repairDay(s,tabId,date,r){
 if(s.lastTabId!==tabId||!repairDates(s).includes(date))fail('未確認の対象日ではありません。');
 const month=date.slice(0,7);
 if(r?.error||r?.month!==month||r.days?.length!==1||r.days[0]!==date||!Object.hasOwn(r.dayChecks||{},date))fail('対象日と読み取り結果が一致しません。');
 // Reuse all existing validation, merge and prior-record conflict checks.
 const next=finalize(begin(s,tabId,'repair',month,r.plan),tabId,'repair',r,{draftOnly:true});
 if(unresolved(next).length)fail('既存月の確認情報が変化しました。');
 return next;
}
function checkedExport(s){
 const report=verificationReport(s),events=withSources(s),groups=new Map(),blocks=[],omitted=[],advisories=[];
 const stamp=new Date();
 for(const e of events){const key=e.recurring?e.id.split('_')[0]:e.id;(groups.get(key)||groups.set(key,[]).get(key)).push(e);}
 for(const [id,items] of groups){
  const ev=series.evidenceFrom(items,s.dayChecks),r=fidelity.buildFidelity(items,ev.evidence,{allowIncompleteSeries:true,stamp});
  if(!r.ics){omitted.push({id,count:items.length});continue;}
  const body=r.ics.slice(r.ics.indexOf('BEGIN:VEVENT'),r.ics.lastIndexOf('END:VCALENDAR'));
  if(body.startsWith('BEGIN:VEVENT'))blocks.push(body);
  advisories.push(...r.advisories);
 }
 if(!blocks.length)return {error:'保存できる確認済み予定がまだありません。',omitted,advisories};
 return {ok:true,data:'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Local Calendar Migration Assist//JA\r\nCALSCALE:GREGORIAN\r\n'+blocks.join('')+'END:VCALENDAR\r\n',omitted,advisories,issues:report.issues};
}
function issuesText(s){
 const report=verificationReport(s);
 return ['未確認の予定一覧 | calendar-migration-issues.txt',
 '保存先：ブラウザのダウンロード先（保存時に選択したフォルダー）',
 '作成日時：'+new Date().toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})+' JST',
 '',...report.issues.flatMap(x=>[x.eventDates[0]+'　'+x.title,
 ...(x.eventDates.length>1?['取得済み日：'+x.eventDates.join('、')]:[]),
 ...(x.dates.length?['未確認日：'+x.dates.join('、')]:[]),
 ...x.reasons.filter(y=>!(x.reasons.length>1&&y==='繰り返し原本または例外の完全確認が不足')).map(y=>'理由：'+y.replace(/未確認の期待日 (\d+)日/g,'繰り返し予定の未確認日 $1日').replace('無期限の例外全範囲は未確認','無期限の繰り返しの変更・削除は全範囲を確認できません')),'']),
 ...(!report.issues.length?['未確認の予定はありません。']:[])].join('\r\n');
}
function recoveryData(s,draft=null,tabId=null,sessionId=null){
 if(unresolved(s).length)fail('確定済み月の収集情報が不完全です。');
 if(s.activeMonth){if(!draft)fail('収集中の月の途中保存データがありません。');finalize(s,tabId,sessionId,draft,{draftOnly:true});}
 else if(draft)fail('途中保存の対象月が一致しません。');
 return JSON.stringify({format:'calendar-migration-resume-v1',events:s.events,batches:s.batches,plans:s.plans,dayChecks:s.dayChecks,monthAttempts:s.monthAttempts,seriesSources:s.seriesSources||{},...(draft?{draft}:{})},null,2);
}
function restoreState(current,tabId,data,view=null){
 const existing=!!current.events.length||!!Object.keys(current.dayChecks).length;
 if(current.activeMonth&&current.activeMonth.tabId!==tabId||existing&&(!data?.draft||!current.activeMonth||current.lastTabId!==tabId))fail('既存収集には上書きしません。空の状態で復元してください。');
 if(data?.format!=='calendar-migration-resume-v1'||!Array.isArray(data.events)||data.events.length>50000||!Array.isArray(data.monthAttempts)||data.monthAttempts.length>240||new Set(data.monthAttempts).size!==data.monthAttempts.length||!data.plans||!data.dayChecks||!data.seriesSources||!Array.isArray(data.batches))fail('再開JSON形式が不正です。');
 const ids=new Set(),dates=new Set();
 for(const month of data.monthAttempts){const plan=data.plans[month];validatePlan(month,plan);for(const p of plan){dates.add(p.date);if(p.visibleEvent&&!Object.hasOwn(data.dayChecks,p.date))fail('未収集日があります。');const a=data.dayChecks[p.date];if(a&&(!Array.isArray(a)||a.length>100||new Set(a).size!==a.length||p.unknownOverflow||a.length<p.minCount||p.visibleEvent&&!a.length))fail('日別照合の形式不正');}}
 for(const [d,a] of Object.entries(data.dayChecks)){if(!dates.has(d)||!Array.isArray(a))fail('対象外の日付');for(const id of a)ids.add(id);}
 const events=data.events.map(e=>{if(!e||typeof e.title!=='string'||typeof e.calendar!=='string'||typeof e.id!=='string'||typeof e.recurrence!=='string'||!core.validDate(e.start)||!core.validDate(e.end))fail('予定情報の形式不正');const ref=Object.keys(data.dayChecks).find(d=>data.dayChecks[d].includes(e.id)&&d>=e.start&&d<=e.end);if(!ref)fail('予定と日別照合が一致しません。');const f=d=>d.replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$1年$2月$3日');const r=core.normalize({id:e.id,reference:ref,title:e.title,calendar:e.calendar,startDate:f(e.start),endDate:f(e.end),startTime:e.startTime,endTime:e.endTime,recurrence:e.recurrence,reminders:e.reminders,location:e.location,description:e.description,url:e.url});for(const k of ['title','calendar','description','location','url','reminders'])if(typeof r[k]!=='string'||r[k].length>100000)fail('予定項目の形式不正');return r;});
 if(new Set(events.map(e=>e.id)).size!==events.length||ids.size!==events.length||events.some(e=>!ids.has(e.id)))fail('予定ID重複または照合不一致');
 const byId=new Map(events.map(e=>[e.id,e]));for(const [d,a] of Object.entries(data.dayChecks))for(const id of a){const e=byId.get(id);if(!e||d<e.start||d>e.end)fail('日付と予定IDの照合不一致');}
 if(Object.keys(data.plans).length!==data.monthAttempts.length||data.batches.length!==data.monthAttempts.length||new Set(data.batches.map(b=>b.label)).size!==data.monthAttempts.length||data.batches.some(b=>!data.monthAttempts.includes(b.label)||!Array.isArray(b.days)||!Array.isArray(b.manual)||b.manual.length||b.days.some(d=>!Object.hasOwn(data.dayChecks,d)||!d.startsWith(b.label+'-'))||b.count!==new Set(b.days.flatMap(d=>data.dayChecks[d])).size))fail('収集月の照合不一致');
 let next={...fresh(),events:core.merge([],events),batches:data.batches,plans:data.plans,dayChecks:data.dayChecks,monthAttempts:data.monthAttempts,lastTabId:tabId};
 for(const [id,source] of Object.entries(data.seriesSources)){if(source.seriesId!==id)fail('原本ID不一致');next=registerSource(next,tabId,'/folder/1/event/'+id+'/edit',source);}
 if(existing){const confirmed=x=>JSON.stringify([x.events,x.batches,x.plans,x.dayChecks,x.monthAttempts,x.seriesSources||{}]);if(confirmed(current)!==confirmed(next)||current.activeMonth.month!==data.draft.month||current.activeMonth.signature!==signature(data.draft.plan))fail('今の確定済み予定と保存ファイルが一致しません。上書きしません。');}
 if(data.draft){if(!view||view.month!==data.draft.month)fail('途中保存した '+data.draft.month+' の月表示に合わせて、続きから再開してください。');validatePlan(view.month,view.plan);validatePlan(data.draft.month,data.draft.plan);if(signature(view.plan)!==signature(data.draft.plan))fail('途中保存時から予定一覧が変わっています。元の予定を確認してからやり直してください。');next=begin(next,tabId,view.sessionId,view.month,view.plan);finalize(next,tabId,view.sessionId,data.draft,{draftOnly:true});}
 return next;
}
function exportFaithful(s,mode='strict'){
 if(s.activeMonth||unresolved(s).length)fail('未確定・未収集の予定日があります。');
 if(!s.events.length)fail('収集した予定がありません。');
 const events=withSources(s),result=series.evidenceFrom(events,s.dayChecks),opts={allowLossy:mode==='individual',allowIncompleteSeries:mode==='series'};
 const r=fidelity.buildFidelity(events,mode==='individual'?[]:result.evidence,opts);
 if(!r.ics){const reasons=[...new Set([...r.problems.map(x=>x.message),...result.missing.map(x=>x.message)])].join('／');const partialSeries=fidelity.buildFidelity(events,result.evidence,{allowIncompleteSeries:true});return {error:'完全移行に必要な項目が未確認です：'+reasons,lossyAvailable:true,seriesPartialAvailable:!!partialSeries.ics,missingSeries:sourceList(s),repairDates:repairDates(s),checkedAvailable:!!checkedExport(s).ok,issues:r.problems.map(x=>({kind:x.kind,message:x.message}))};}
 return {ok:true,data:r.ics,issues:r.problems.map(x=>({kind:x.kind,message:x.message})),advisories:r.advisories,coverage:result.missing.map(x=>x.message)};
}
if(typeof chrome!=='undefined'&&chrome.runtime?.onMessage){
 let tail=Promise.resolve();
 chrome.runtime.onMessage.addListener((m,sender,send)=>{
  if(!['migrationBegin','migrationFinalize','migrationExport','migrationCancel','migrationSummary','migrationRecovery','migrationSourceList','migrationRegisterSource','migrationResume','migrationRestore','migrationRepairDay'].includes(m?.type))return false;
  tail=tail.catch(()=>{}).then(async()=>{
   try{
    const current={...fresh(),...(await chrome.storage.session.get('migration')).migration};
    const tabId=authorize(current,sender);
    if(m.type==='migrationSourceList'||m.type==='migrationResume'){if(current.lastTabId!==tabId||current.activeMonth)fail('確定済みの収集タブで確認してください。');if(m.type==='migrationResume'){validatePlan(m.month,m.plan);if(!current.plans[m.month]||signature(current.plans[m.month])!==signature(m.plan))fail('表示中の月は未確定または変更済みです。');}send({ok:true,items:sourceList(current),count:current.events.length,months:current.monthAttempts});return;}
    if(m.type==='migrationRestore'){const next=restoreState(current,tabId,m.data,m.view);await chrome.storage.session.set({migration:next});send({ok:true,count:next.events.length,months:next.monthAttempts,items:sourceList(next),draft:m.data.draft||null,expectedDates:next.activeMonth?expectedDates(withSources(next),next.activeMonth.month):[]});return;}
    if(m.type==='migrationRepairDay'){if(sender.frameId!==0)fail('対象タブのメイン画面で確認してください。');const next=repairDay(current,tabId,m.date,m.result);await chrome.storage.session.set({migration:next});send({ok:true,count:next.events.length,repairDates:repairDates(next)});return;}
    if(m.type==='migrationRegisterSource'){const path=await currentOriginalPath(current,sender,id=>chrome.tabs.get(id),m.source);const next=registerSource(current,tabId,path,m.source);await chrome.storage.session.set({migration:next});send({ok:true,items:sourceList(next),count:next.events.length,repairDates:repairDates(next)});return;}
    if(m.type==='migrationRecovery'){if(current.activeMonth?.tabId!==tabId)fail('別のタブで開始した収集が残っています。');send({ok:true,activeMonth:current.activeMonth});return;} if(m.type==='migrationSummary'){if(current.lastTabId!==tabId&&current.activeMonth?.tabId!==tabId)fail('収集したタブで確認してください。');send({ok:true,months:current.monthAttempts,entries:current.events.map(e=>({title:e.title,start:e.start,startTime:e.startTime})),issues:!current.activeMonth&&current.events.length?verificationReport(current).issues:[]});return;} if(m.type==='migrationExport'){
      if(current.lastTabId!==tabId)fail('収集したタブで保存してください。');
      if(['verified','issues','recovery'].includes(m.kind)){if(m.kind==='recovery'){send({ok:true,data:recoveryData(current,m.draft||null,tabId,m.sessionId)});return;}const report=verificationReport(current);send({ok:true,data:m.kind==='verified'?JSON.stringify(report.verified,null,2):issuesText(current)});return;}
      if(m.kind==='ics-checked'){send(checkedExport(current));return;}
      send(m.kind==='ics'||m.kind==='ics-partial'||m.kind==='ics-series-partial'?exportFaithful(current,m.kind==='ics-partial'?'individual':m.kind==='ics-series-partial'?'series':'strict'):{ok:true,data:exportData(current,'json'),pending:unresolved(current),count:current.events.length});return;
    }
    if(m.type==='migrationCancel'&&(current.activeMonth?.tabId!==tabId||current.activeMonth?.sessionId!==m.sessionId))fail('収集中の月が一致しません。');const next=m.type==='migrationBegin'?begin(current,tabId,m.sessionId,m.month,m.plan):m.type==='migrationCancel'?{...current,activeMonth:null}:finalize(current,tabId,m.sessionId,m.result);
    next.lastTabId=tabId;await chrome.storage.session.set({migration:next});
    send({ok:true,pending:unresolved(next),count:next.events.length,expectedDates:m.type==='migrationBegin'?expectedDates(withSources(next),m.month):[]});
   }catch(e){send({error:String(e.message||e)});}
  });
  return true;
 });
}
if(typeof module!=='undefined')module.exports={fresh,begin,finalize,unresolved,exportData,exportFaithful,expectedDates,authorize,mergeSourceRecovery,sourceList,registerSource,withSources,verificationReport,recoveryData,restoreState,currentOriginalPath,reconciledObservedUrl,repairDates,repairDay,checkedExport,issuesText};
if(typeof chrome!=='undefined'&&chrome.action?.onClicked){
 chrome.action.onClicked.addListener(async tab=>{
  if(!tab?.id||!tab.url?.startsWith('https://calendar.yahoo.co.jp/'))return;
  try{
   const existing=(await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>!!globalThis.__calendarMigrationClickSession}))[0]?.result;if(existing){await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>monthClickSession('focus')});return;}await chrome.scripting.executeScript({target:{tabId:tab.id},files:['core.js','fidelity.js','series-evidence.js','scan.js','manual-source.js','guided-flow.js','session.js']});
   const r=(await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>monthClickSession('start')}))[0]?.result;
   if(!r?.ok)await chrome.scripting.executeScript({target:{tabId:tab.id},func:message=>alert(message),args:[r?.error||'開始できませんでした。']});
  }catch(e){try{await chrome.scripting.executeScript({target:{tabId:tab.id},func:message=>alert(message),args:[String(e.message||e)]});}catch{}}
 });
}