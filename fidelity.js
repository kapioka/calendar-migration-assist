/* Local-only, evidence-gated RFC5545 serializer. No rule inference from occurrence gaps. */
(function(root){
 const core=typeof module!=='undefined'?require('./core'):root.CalendarCore;
 const check=(ok,m)=>{if(!ok)throw Error(m)};
 const UUID=/^[0-9a-f-]{36}$/i,DAY=/^(?:[+-]?[1-5])?(?:MO|TU|WE|TH|FR|SA|SU)$/;
 const dt=(d,t)=>{check(core.validDate(d)&&/^\d{2}:\d{2}$/.test(t),'日時不足');const x=new Date(d+'T'+t+':00+09:00');check(Number.isFinite(+x),'日時不正');return x.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'')};
 const day=d=>{check(core.validDate(d),'日付不正');return d.replace(/-/g,'')};
 const fmt=(e,end=false)=>e.allDay?day(end?core.addDays(e.end,1):e.start):dt(end?e.end:e.start,end?e.endTime:e.startTime);
 const tp=e=>e.allDay?';VALUE=DATE':'';
 function occurrenceValue(v,e){
  if(e.allDay){check(/^\d{8}$/.test(v)&&core.validDate(v.slice(0,4)+'-'+v.slice(4,6)+'-'+v.slice(6,8)),'例外の終日型不正');return v;}
  check(/^\d{8}T\d{6}Z$/.test(v),'例外の日時型不正');
  const iso=v.slice(0,4)+'-'+v.slice(4,6)+'-'+v.slice(6,8)+'T'+v.slice(9,11)+':'+v.slice(11,13)+':'+v.slice(13,15)+'Z';
  const parsed=new Date(iso);check(Number.isFinite(+parsed)&&parsed.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'')===v,'例外日時不正');return v;
 }
 function rule(meta,e){
  check(meta&&['DAILY','WEEKLY','MONTHLY','YEARLY'].includes(meta.freq),'繰り返し周期未確認');
  const i=meta.interval;check(Number.isInteger(i)&&i>0&&i<=365,'繰り返し間隔未確認');
  const lines=['FREQ='+meta.freq,'INTERVAL='+i];
  if(meta.byDay?.length){check(meta.byDay.every(x=>DAY.test(x))&&new Set(meta.byDay).size===meta.byDay.length,'曜日未確認');if(['DAILY','WEEKLY'].includes(meta.freq))check(meta.byDay.every(x=>/^[A-Z]{2}$/.test(x)),'曜日序数が周期と不一致');lines.push('BYDAY='+meta.byDay.join(','));}
  for(const [name,prop,min,max,negative] of [['BYMONTH','byMonth',1,12,false],['BYMONTHDAY','byMonthDay',1,31,true],['BYSETPOS','bySetPos',1,366,true]]){
   if(meta[prop]?.length){check(meta[prop].every(x=>Number.isInteger(x)&&(negative?Math.abs(x)>=min&&Math.abs(x)<=max:x>=min&&x<=max)),name+'未確認');lines.push(name+'='+meta[prop].join(','));}
  }
  if(meta.weekStart){check(/^(MO|TU|WE|TH|FR|SA|SU)$/.test(meta.weekStart),'週の開始曜日未確認');lines.push('WKST='+meta.weekStart);}
  const end=meta.end;check(end&&['count','until','never'].includes(end.kind),'終了条件未確認');
  if(end.kind==='count'){check(Number.isInteger(end.count)&&end.count>=1&&end.count<=730,'回数がGoogle対応目安を超過または不明');lines.push('COUNT='+end.count);}
  if(end.kind==='until'){const v=e.allDay?occurrenceValue(end.value,e):occurrenceValue(end.value,e);check(v>=fmt(e),'終了が開始前');lines.push('UNTIL='+v);}
  if(end.kind==='never')check(end.explicit===true,'無期限と明示確認できません');
  return 'RRULE:'+lines.join(';');
 }
 function expectedSet(meta,master,requiredValues){
  // Only rule shapes we can independently expand are accepted. More exotic
  // RFC rule combinations must remain a visible migration limitation.
  check(!meta.bySetPos?.length,'BYSETPOSの展開未検証');
  const anchor=master.start,anchorDate=new Date(anchor+'T00:00:00Z'),anchorDay=anchorDate.getUTCDate(),anchorMonth=anchorDate.getUTCMonth()+1;
  const w=['SU','MO','TU','WE','TH','FR','SA'];
  const daynum=d=>Date.parse(d+'T00:00:00Z')/86400000,weekStart=w.indexOf(meta.weekStart||'MO');
  const weekIndex=d=>Math.floor((daynum(d)-((new Date(d+'T00:00:00Z').getUTCDay()-weekStart+7)%7))/7);
  const parseDateValue=v=>master.allDay?v.slice(0,4)+'-'+v.slice(4,6)+'-'+v.slice(6,8):new Date(Date.parse(v.slice(0,4)+'-'+v.slice(4,6)+'-'+v.slice(6,8)+'T'+v.slice(9,11)+':'+v.slice(11,13)+':'+v.slice(13,15)+'Z')+9*3600000).toISOString().slice(0,10);
  if(meta.freq==='YEARLY'&&meta.byDay?.some(x=>x.length>2)&&!meta.byMonth?.length)check(false,'年間曜日序数の展開未検証');
  if(meta.freq==='WEEKLY'&&meta.byMonthDay?.length)check(false,'週次月日の組み合わせ未検証');
  function match(d){
   const x=new Date(d+'T00:00:00Z'),month=x.getUTCMonth()+1,nd=x.getUTCDate(),dow=w[x.getUTCDay()],last=new Date(Date.UTC(x.getUTCFullYear(),month,0)).getUTCDate();
   const from=daynum(d)-daynum(anchor),months=(x.getUTCFullYear()-anchorDate.getUTCFullYear())*12+month-anchorMonth;
   if(meta.freq==='DAILY'&&from%meta.interval)return false;
   if(meta.freq==='WEEKLY'&&(weekIndex(d)-weekIndex(anchor))%meta.interval)return false;
   if(meta.freq==='MONTHLY'&&months%meta.interval)return false;
   if(meta.freq==='YEARLY'&&(x.getUTCFullYear()-anchorDate.getUTCFullYear())%meta.interval)return false;
   if(meta.byMonth?.length&&!meta.byMonth.includes(month))return false;
   if(meta.byMonthDay?.length&&!meta.byMonthDay.some(n=>n>0?n===nd:last+n+1===nd))return false;
   if(meta.byDay?.length&&!meta.byDay.some(s=>{if(!s.endsWith(dow))return false;const n=Number(s.slice(0,-2));return !n||n>0&&Math.ceil(nd/7)===n||n<0&&-Math.ceil((last-nd+1)/7)===n;}))return false;
   if(meta.freq==='WEEKLY'&&!meta.byDay?.length&&dow!==w[anchorDate.getUTCDay()])return false;
   if(['MONTHLY','YEARLY'].includes(meta.freq)&&!meta.byMonthDay?.length&&!meta.byDay?.length&&nd!==anchorDay)return false;
   if(meta.freq==='YEARLY'&&!meta.byMonth?.length&&!meta.byMonthDay?.length&&!meta.byDay?.length&&month!==anchorMonth)return false;
   return true;
  }
  check(match(anchor),'開始日と繰り返し条件が不一致');
  const end=meta.end;let max=requiredValues.length?requiredValues.map(parseDateValue).sort().at(-1):anchor;if(end.kind==='until')max=parseDateValue(end.value);
  if(end.kind==='never'&&max<anchor)max=anchor;
  const result=new Set();
  for(let i=0;i<=36600;i++){
   const d=core.addDays(anchor,i);if(end.kind!=='count'&&d>max)break;
   if(match(d)){const v=master.allDay?day(d):dt(d,master.startTime);if(end.kind==='until'&&v>end.value)break;result.add(v);}
   if(end.kind==='count'&&result.size===end.count)break;
   if(result.size>730)check(false,'繰り返し展開がGoogle対応目安を超過');
   if(i===36600)check(false,'繰り返し日付範囲が長すぎる');
  }
  if(end.kind==='count')check(result.size===end.count,'回数を展開できません');
  return result;
 }
 function alarms(text,allDay){
  const raw=String(text||'').trim();
  if(raw==='なし'||raw==='通知なし')return {minutes:[],issues:[]};
  if(!raw)return {minutes:[],issues:['通知設定が未取得']};
  const minutes=[],issues=[];
  for(const t of raw.split(/[\n、,;]+/).map(x=>x.trim()).filter(Boolean)){
   if(/^(予定時間|開始時刻|予定の時間|開始時刻ちょうど|0分前)$/.test(t)){minutes.push(0);continue;}
   let m=t.match(/^(\d+)\s*(分|時間|日|週間)前$/);if(m){minutes.push(Number(m[1])*({分:1,時間:60,日:1440,週間:10080}[m[2]]));continue;}
   m=t.match(/^(前日|当日)(?:の)?\s*(\d{1,2})(?:時|:)(?:(\d{1,2})(?:分)?)?$/);
   if(m&&allDay&&Number(m[2])<24&&Number(m[3]||0)<60){const n=(m[1]==='前日'?1440:0)-Number(m[2])*60-Number(m[3]||0);if(n>=0){minutes.push(n);continue;}}
   issues.push('通知形式未対応');
  }
  const unique=[...new Set(minutes)].sort((a,b)=>a-b);
  if(unique.length>5||unique.some(n=>!Number.isSafeInteger(n)||n<0||n>40320))issues.push('Google通知の対応範囲外');
  return {minutes:issues.length?[]:unique,issues};
 }
 function eventLines(e,uid,stamp,extra=[],issues=[]){
  const lines=['BEGIN:VEVENT','UID:'+uid,'DTSTAMP:'+stamp,'DTSTART'+tp(e)+':'+fmt(e),'DTEND'+tp(e)+':'+fmt(e,true),'SUMMARY:'+core.esc(e.title),...extra];
  if(e.location)lines.push('LOCATION:'+core.esc(e.location));
  let memo=e.description||'';
  if(e.url){if(/^https?:\/\/[^\s\r\n]+$/i.test(e.url)){lines.push('URL:'+e.url);if(!memo.includes(e.url))memo+=(memo?'\n\n':'')+'元URL：'+e.url;}else if(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?:[/?#][^\s\r\n]*)?$/i.test(e.url)){if(!memo.includes(e.url))memo+=(memo?'\n\n':'')+'元URL：'+e.url;}else issues.push('URL形式未対応');}
  if(memo)lines.push('DESCRIPTION:'+core.esc(memo));
  const a=alarms(e.reminders,e.allDay);issues.push(...a.issues);
  for(const n of a.minutes)lines.push('BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:'+core.esc(e.title),'TRIGGER:'+(n===0?'PT0M':'-PT'+n+'M'),'END:VALARM');
  lines.push('END:VEVENT');return lines;
 }
 function buildFidelity(events,seriesEvidence=[],{allowLossy=false,allowIncompleteSeries=false,stamp=new Date()}={}){
  const problems=[],advisories=[],lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Local Calendar Migration Assist//JA','CALSCALE:GREGORIAN'];const timestamp=stamp.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
  const groups=new Map(),ordinary=[];
  for(const e of events){if(e.recurring){const prefix=e.id.split('_')[0];(groups.get(prefix)||groups.set(prefix,[]).get(prefix)).push(e);}else ordinary.push(e);}
  function add(e,uid,extra=[]){const issues=[];lines.push(...eventLines(e,uid,timestamp,extra,issues));for(const message of issues)problems.push({kind:'field',message,id:e.id});}
  for(const e of ordinary)add(e,'yahoo-migrate-'+e.id+'@local.invalid');
  for(const [id,items] of groups){
   try{
    check(UUID.test(id),'シリーズID不明');
    const evidence=seriesEvidence.filter(x=>x.seriesId===id);check(evidence.length===1,'繰り返し原本未取得');
    const x=evidence[0];check(x.verified===true&&x.completeRule===true&&(x.completeExceptions===true||allowIncompleteSeries&&x.completeExceptions===false)&&x.source==='visible-original-settings','繰り返し原本または例外の完全確認が不足');
    if(!x.completeExceptions)advisories.push(x.coverageMessage||'元の繰り返しを維持しますが、例外の全範囲は未確認です。');const master=x.original;check(master&&master.recurring&&master.id.split('_')[0]===id,'元の開始日時未確認');
    const r=rule(x.recurrence,master),ex=(x.exdates||[]).map(v=>occurrenceValue(v,master)),rd=(x.rdates||[]).map(v=>occurrenceValue(v,master)),overrides=x.overrides||[];
    check(new Set(ex).size===ex.length&&new Set(rd).size===rd.length&&!ex.some(v=>rd.includes(v)),'例外の重複・矛盾');
    const byOverride=new Map();for(const o of overrides){const v=occurrenceValue(o.originalStart,master);check(!byOverride.has(v)&&!ex.includes(v)&&o.event?.allDay===master.allDay,'変更例外の重複・矛盾');byOverride.set(v,o.event);}
    const requiredValues=[...ex,...rd,...byOverride.keys(),...items.map(item=>master.allDay?fmt(item):item.id.split('_')[1])];const expected=expectedSet(x.recurrence,master,requiredValues);for(const v of [...ex,...byOverride.keys()])check(expected.has(v)||rd.includes(v),'例外日が元の繰り返し範囲外');const fields=e=>JSON.stringify([e.title,e.calendar,e.allDay,e.location||'',e.description||'',e.url||'',e.reminders||'']);
    const duration=e=>e.allDay?(Date.parse(e.end)-Date.parse(e.start))/86400000+1:Date.parse(e.end+'T'+e.endTime+':00+09:00')-Date.parse(e.start+'T'+e.startTime+':00+09:00');
    for(const item of items){
     const suffix=item.id.split('_')[1];const v=master.allDay?(item.originalStartVerified?occurrenceValue(item.originalStartVerified,master):(check(!overrides.length,'終日の移動例外の元日付未確認'),fmt(item))):occurrenceValue(suffix,master);
     check((expected.has(v)||rd.includes(v))&&!ex.includes(v),'取得済み予定が元の繰り返し範囲外または除外日と矛盾');
     const ov=byOverride.get(v);
     if(ov){check(fmt(ov)===fmt(item)&&fmt(ov,true)===fmt(item,true)&&fields(ov)===fields(item),'変更例外の内容が不一致');}
     else {const different=[];if(fmt(item)!==v)different.push('開始日時');if(duration(master)!==duration(item))different.push('長さ');for(const [k,label] of [['title','件名'],['calendar','カレンダー'],['allDay','終日'],['location','場所'],['description','詳細'],['url','URL'],['reminders','通知']])if((master[k]??'')!==(item[k]??''))different.push(label);check(!different.length,'未確認の変更例外が存在：'+different.join('・'));}
    }
    const extra=[r];if(ex.length)extra.push('EXDATE'+tp(master)+':'+ex.join(','));if(rd.length)extra.push('RDATE'+tp(master)+':'+rd.join(','));
    const uid='yahoo-series-'+id+'@local.invalid',groupLines=[],groupIssues=[];groupLines.push(...eventLines(master,uid,timestamp,extra,groupIssues));for(const [v,e] of byOverride)groupLines.push(...eventLines(e,uid,timestamp,['RECURRENCE-ID'+tp(master)+':'+v],groupIssues));lines.push(...groupLines);for(const message of groupIssues)problems.push({kind:'field',message,seriesId:id});if(x.recurrence.end.kind==='never')advisories.push('元の設定は終了なし。Google側の繰り返し上限の影響を受ける可能性があります。');
   }catch(e){
    problems.push({kind:'series',message:String(e.message||e),seriesId:id});
    if(allowLossy)for(const item of items)add(item,'yahoo-migrate-'+item.id+'@local.invalid');
   }
  }
  lines.push('END:VCALENDAR');
  return {ics:problems.length&&!allowLossy?null:lines.map(core.fold).join('\r\n')+'\r\n',problems,advisories,fullyVerified:problems.length===0&&advisories.length===0};
 }
 const api={buildFidelity,alarms,rule,expectedSet,fmt,occurrenceValue};if(typeof module!=='undefined')module.exports=api;else root.CalendarFidelity=api;
})(globalThis);