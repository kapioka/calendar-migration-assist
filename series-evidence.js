(function(root){
 const C=typeof module!=='undefined'?require('./core'):root.CalendarCore,F=typeof module!=='undefined'?require('./fidelity'):root.CalendarFidelity;
 const wd={日:'SU',月:'MO',火:'TU',水:'WE',木:'TH',金:'FR',土:'SA'};
 const check=(ok,m)=>{if(!ok)throw Error(m)};
 const valueAt=(d,e)=>e.allDay?d.replaceAll('-',''):new Date(d+'T'+e.startTime+':00+09:00').toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
 const localDate=(v,e)=>e.allDay?v.slice(0,4)+'-'+v.slice(4,6)+'-'+v.slice(6,8):new Date(Date.parse(v.slice(0,4)+'-'+v.slice(4,6)+'-'+v.slice(6,8)+'T'+v.slice(9,11)+':'+v.slice(11,13)+':'+v.slice(13,15)+'Z')+9*3600000).toISOString().slice(0,10);
 function parseVisibleSource(s){
  check(s?.source==='visible-original-settings'&&!s.error&&s.original,'繰り返し元設定未取得');
  const original=s.original.start?s.original:C.normalize(s.original);
  let r=s.ruleForm;
  if(!r){
   let text=String(s.summary).replace(/\s+/g,''),end,m=text.match(/[、,](\d+)回$/);
   if(m){end={kind:'count',count:+m[1]};text=text.slice(0,m.index);}
   else{m=text.match(/[、,](\d{4})[年/](\d{1,2})[月/](\d{1,2})日?まで$/);if(m){const date=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');check(C.validDate(date),'終了日不明');end={kind:'until',value:valueAt(date,original)};text=text.slice(0,m.index);}}
   if(!end){m=text.match(/[、,]期限なし$/);if(m){end={kind:'never',explicit:true};text=text.slice(0,m.index);}}
   check(end,'繰り返しの終了条件未確認');
   let match=text.match(/^(?:毎週|(\d+)週ごと)((?:[日月火水木金土]曜日[、,・]?)+)$/);
   if(match){r={freq:'WEEKLY',interval:match[1]?+match[1]:1,byDay:[...match[2].matchAll(/([日月火水木金土])曜日/g)].map(x=>wd[x[1]]),end};}
   else if((match=text.match(/^(?:毎日|(\d+)日ごと)$/)))r={freq:'DAILY',interval:match[1]?+match[1]:1,end};
   else if((match=text.match(/^(?:毎月|(\d+)か月ごと)(\d{1,2})日$/)))r={freq:'MONTHLY',interval:match[1]?+match[1]:1,byMonthDay:[+match[2]],end};
   else if((match=text.match(/^(?:毎年|(\d+)年ごと)(\d{1,2})月(\d{1,2})日$/)))r={freq:'YEARLY',interval:match[1]?+match[1]:1,byMonth:[+match[2]],byMonthDay:[+match[3]],end};
   else check(false,'繰り返しの詳細形式未対応');
  }
  F.rule(r,original);
  return {seriesId:s.seriesId,original,recurrence:r};
 }
 function expectedFor(source,month){
  try{
   const x=parseVisibleSource(source),e=x.original;
   const last=new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).toISOString().slice(0,10);
   if(last<e.start)return [];
   const set=F.expectedSet(x.recurrence,e,[valueAt(last,e)]);
   return [...set].map(v=>localDate(v,e)).filter(d=>d.startsWith(month+'-'));
  }catch{return [];}
 }
 function evidenceFrom(events,checks){
  const groups=new Map(),evidence=[],missing=[];
  for(const e of events)if(e.recurring){const id=e.id.split('_')[0];(groups.get(id)||groups.set(id,[]).get(id)).push(e);}
  for(const [id,items] of groups){
   try{
    const sources=items.filter(e=>e.seriesSource&&!e.seriesSource.error).map(e=>parseVisibleSource(e.seriesSource));
    check(sources.length,[...new Set(items.map(e=>e.seriesSource?.error).filter(Boolean))].join('／')||'元設定未取得（原本編集画面を確認できません）');
    const x=sources[0],e=x.original,semantic=y=>JSON.stringify({...y,original:{...y.original,id:undefined}});
    check(sources.every(y=>semantic(y)===semantic(x)),'複数の元設定が不一致');
    const checkedDates=Object.keys(checks),last=checkedDates.sort().at(-1)||e.start;
    const required=items.map(item=>e.allDay?F.fmt(item):item.id.split('_')[1]);
    if(x.recurrence.end.kind==='never')required.push(valueAt(last,e));
    const candidates=F.expectedSet(x.recurrence,e,required),byValue=new Map(),overrides=[],exdates=[],unknown=[];
    for(const item of items){
     const v=e.allDay?F.fmt(item):item.id.split('_')[1];check(candidates.has(v)&&!byValue.has(v),'元ルールと予定IDの不一致');
     byValue.set(v,item);
     if(item.exception){check(!e.allDay,'終日変更例外の元日付未確認');overrides.push({originalStart:v,event:item});}
    }
    for(const v of candidates){
     if(byValue.has(v))continue;
     const d=localDate(v,e);
     if(Object.hasOwn(checks,d)&&!(checks[d]||[]).includes(id+'_'+v)){exdates.push(v);}
     else unknown.push(d);
    }
    const complete=x.recurrence.end.kind!=='never'&&!unknown.length&&!exdates.length;
    const text=[x.recurrence.end.kind==='never'?'無期限の例外全範囲は未確認':'',unknown.length?'未確認の期待日 '+unknown.length+'日':'',exdates.length?'確認範囲内の欠落 '+exdates.length+'日（削除か期間外移動かは判別不能）':''].filter(Boolean).join('／');
    if(!complete)missing.push({seriesId:id,message:text||'例外完全性未確認',dates:unknown});
    evidence.push({...x,verified:true,completeRule:true,completeExceptions:complete,source:'visible-original-settings',exdates,rdates:[],overrides,coverageMessage:text});
   }catch(e){missing.push({seriesId:id,message:String(e.message||e),dates:[]});}
  }
  return {evidence,missing};
 }
 const api={parseVisibleSource,expectedFor,evidenceFrom};if(typeof module!=='undefined')module.exports=api;else root.CalendarSeries=api;
})(globalThis);