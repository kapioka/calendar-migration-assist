/* Read-only manual original settings. Never initiates any page operation. */
(function(root){
 const C=typeof module!=='undefined'?require('./core'):root.CalendarCore,S=typeof module!=='undefined'?require('./series-evidence'):root.CalendarSeries;
 const check=(x,m)=>{if(!x)throw Error(m)};
 const idRx=/^\/folder\/\d+\/event\/([0-9a-f-]{36})\/edit$/i;
 const visibleDefault=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility==='visible';
 function readEditor(doc,path,items,visible=visibleDefault){
  const id=path.match(idRx)?.[1];check(id,'「全ての予定を編集」の元設定画面を開いてください。');
  const found=items.find(x=>x.seriesId===id);check(found,'このシリーズは原本確認の対象ではありません。');
  const field=id=>{const n=doc.querySelector('#'+id);check(visible(n),'元設定の '+id+' 欄を確認できません');return n.value;};
  const title=field('summary'),dateButtons=[...doc.querySelectorAll('button[aria-label^="Choose date"]')].filter(visible);
  check(dateButtons.length===2,'元の開始・終了日を確認できません。');
  const date=b=>{const x=b.getAttribute('aria-label').match(/selected date is (\d{4})\/(\d{2})\/(\d{2})$/);check(x,'元の日付表示が不明');return x[1]+'-'+x[2]+'-'+x[3];};
  const start=date(dateButtons[0]),end=date(dateButtons[1]);
  const allDay=doc.querySelector('input[name="allDay"]')?.checked===true;
  const time=id=>{const n=doc.querySelector('[data-testid="'+id+'"]');check(visible(n),'元の時刻欄が不明');const parts=[...n.querySelectorAll('[role="spinbutton"]')].filter(visible).map(x=>x.innerText.trim());check(parts.length===2&&parts.every(x=>/^\d{1,2}$/.test(x)),'元時刻表示が不明');return parts.map(x=>x.padStart(2,'0')).join(':');};
  const text=n=>visible(n)?n.innerText.split(/\n+/).map(x=>x.trim()).filter(Boolean).at(-1):null;
  const summary=text(doc.querySelector('[data-testid="recurrence"]')),reminders=text(doc.querySelector('[data-testid="reminders"]'));
  const calendar=text([...doc.querySelectorAll('a[data-cl-params]')].find(x=>visible(x)&&x.getAttribute('data-cl-params')?.includes('calendar;')));
  check(title===found.title&&calendar===found.calendar&&allDay===found.allDay,'原本と収集済みの予定名・カレンダー・終日設定が一致しません。');
  check(summary&&reminders,'原本の繰り返し・通知欄が確認できません。');
  const format=d=>d.replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$1年$2月$3日');
  return {seriesId:id,source:'visible-original-settings',summary,original:{id:found.id,reference:start,title,calendar,startDate:format(start),endDate:format(end),startTime:allDay?'':time('startTime.time.display'),endTime:allDay?'':time('endTime.time.display'),recurrence:summary,reminders,location:field('location'),description:field('description'),url:field('url')}};
 }
 function ruleFromPage(doc,path,source,visible=visibleDefault){
  check(source,'先に全予定編集画面の原本を読み取ってください。');
  const start=source.original.reference;
  if(path==='/recurrence'){
   const selected=doc.querySelector('input[name="recurrence-type"]:checked');
   const preset=selected?.id?.match(/^recurrence-type-(DAILY|WEEKLY|MONTHLY|YEARLY)$/)?.[1];
   if(selected?.id==='recurrence-type-CUSTOM'||String(selected?.value).toLowerCase()==='custom')return {custom:true};
   check(preset,'選択中の標準設定が確認できません。');
   const rr={freq:preset,interval:1,end:{kind:'never',explicit:true}};
   if(preset==='WEEKLY'){const i=new Date(start+'T00:00:00Z').getUTCDay();check(source.summary==='毎週'+'日月火水木金土'[i]+'曜日','毎週の曜日が原本日時と一致しません');rr.byDay=[['SU','MO','TU','WE','TH','FR','SA'][i]];}
   else if(preset==='DAILY')check(source.summary==='毎日','毎日の原本表示が未確認');
   else check(false,'毎月・毎年の標準設定は詳細条件未確認');
   return {rule:rr};
  }
  check(path==='/recurrence/custom','繰り返し設定画面を開いてください。');
  const labels=[...doc.querySelectorAll('label')].filter(visible),checked=labels.map(l=>l.querySelector('input')).filter(x=>x?.checked);
  const endRadio=checked.find(x=>/\.endType-/.test(x.id)),freq=endRadio?.id.split('.')[0];
  check(['DAILY','WEEKLY','MONTHLY','YEARLY'].includes(freq),'繰り返し周期が不明');
  const interval=Number(doc.getElementById(freq+'.interval-display')?.value);
  check(Number.isInteger(interval)&&interval>0,'繰り返し間隔不明');
  check(checked.some(x=>x.id===freq+'.intervalType-day'),'特殊な周期は未対応');
  let end;if(endRadio.id.endsWith('-none'))end={kind:'never',explicit:true};
  else if(endRadio.id.endsWith('-count'))end={kind:'count',count:Number(doc.getElementById(freq+'.count-display')?.value)};
  else check(false,'終了日形式未確認');
  const rr={freq,interval,end};if(freq==='WEEKLY')rr.byDay=checked.filter(x=>x.id.startsWith('WEEKLY.byDay.')).map(x=>x.id.split('.').at(-1));else if(freq==='MONTHLY')check(false,'月次の詳細条件は未確認');
  return {rule:rr};
 }
 function compareDraft(a,b){return JSON.stringify(a)===JSON.stringify(b);}
 function validSource(s){return S.parseVisibleSource(s);}
 const api={readEditor,ruleFromPage,compareDraft,validSource};if(typeof module!=='undefined')module.exports=api;else root.CalendarManualSource=api;
})(globalThis);
