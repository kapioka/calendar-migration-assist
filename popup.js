const $=id=>document.getElementById(id);let state={events:[],batches:[],plans:{},dayChecks:{},monthAttempts:[]},busy=false;
async function restore(){const x=await chrome.storage.session.get('migration');if(x.migration)state={...state,...x.migration};render()}
function unresolved(){const check=new Set(Object.keys(state.dayChecks||{}));return (state.monthAttempts||[]).flatMap(m=>(state.plans[m]||[]).filter(d=>d.visibleEvent&&!check.has(d.date)).map(d=>d.date));}
function render(){const all=state.events;$('count').textContent=all.length+'件の予定（重複除外）';$('months').textContent=state.batches.map(x=>x.label+'：'+x.count+'件').join(' / ');const plans=state.plans||{},key=Object.keys(plans).at(-1),checked=new Set(Object.keys(state.dayChecks||{})),pending=unresolved();$('plan').textContent=key?key+' 確認リスト：'+plans[key].map(x=>x.date.slice(-2)+'日'+(checked.has(x.date)?'✓':x.visibleEvent?'●':'○')).join(' ')+' ／ ●予定表示あり・○表示なし（要目視確認）・✓収集済み':'';$('pending').textContent=pending.length?'未収集の予定日：'+pending.join('、')+'。該当日をYahoo!で選び、収集してください。':'';$('preview').replaceChildren();for(const e of all.slice(0,20)){const li=document.createElement('li');li.textContent=e.start+' '+(e.allDay?'終日'+(e.end!==e.start?'～'+e.end:''):e.startTime+'～'+(e.end!==e.start?e.end+' ':'')+e.endTime)+' '+e.title+(e.recurring?'（繰り返しの発生分）':'');$('preview').append(li)}$('download').disabled=busy||!all.length||!!pending.length||!!state.activeMonth;$('manifest').disabled=busy||!all.length||!!state.activeMonth;for(const b of ['scan','month','day'])$(b).disabled=busy||!!state.activeMonth;$('clear').disabled=busy;$('manifest').disabled=busy||!all.length||!!state.activeMonth;}
async function run(mode){if(busy||state.activeMonth||!['day','plan'].includes(mode))return;busy=true;render();$('status').textContent='収集中です。終了までブラウザを操作せず、この画面を閉じないでください…';try{const [tab]=await chrome.tabs.query({active:true,currentWindow:true});if(!tab?.id||!tab.url?.startsWith('https://calendar.yahoo.co.jp/'))throw Error('Yahoo!カレンダーの月表示で実行してください。');const result=await chrome.scripting.executeScript({target:{tabId:tab.id},func:scanYahoo,args:[mode]});const res=result[0]?.result;if(!res)throw Error('収集結果がありません。');if(res.error)throw Error(res.error);
const plans={...(state.plans||{})};
const signature=p=>p.map(x=>[x.date,x.visibleEvent,x.minCount,x.unknownOverflow]);
if((state.monthAttempts||[]).includes(res.month)&&plans[res.month]&&JSON.stringify(signature(plans[res.month]))!==JSON.stringify(signature(res.plan)))throw Error('収集済み月の表示内容が変わりました。カレンダー表示を戻すか、収集データを確認して消去してください。');
delete plans[res.month];plans[res.month]=res.plan;
let next={...state,plans};
if(mode==='plan'){$('status').textContent='確認リストを更新しました。●の予定を目視確認してください。'}
else{
 const events=res.raw.map(CalendarCore.normalize);
 const checks={...(state.dayChecks||{})};
 for(const [date,ids] of Object.entries(res.dayChecks||{})){
  if(checks[date]&&JSON.stringify(checks[date])!==JSON.stringify(ids))throw Error(date+'の予定一覧が変わりました。収集データを確認し、必要なら消去して最初から取得してください。');
  checks[date]=ids;
 }
 const label=mode==='month'?res.month:res.days[0];
 if(!label)throw Error('対象日を確認できません。');
 const batch={label,count:events.length,days:res.days,manual:res.manual||[],mode};
 const monthAttempts=mode==='month'?[...new Set([...(state.monthAttempts||[]),res.month])]:state.monthAttempts||[];
 const oldBatch=state.batches.find(x=>x.label===label);
 // A month retry can resolve dates that were previously manual; compare day ID sets
 // (including zero), not aggregate counts, to reject edits without rejecting progress.
 if(mode==='day'&&oldBatch&&oldBatch.count!==events.length)throw Error('収集済みの件数が変化しました。元の予定を確認してください。');
 next={plans,dayChecks:checks,monthAttempts,activeMonth:null,events:CalendarCore.merge(state.events,events),batches:[...state.batches.filter(x=>x.label!==label),batch]};
 $('status').textContent=(mode==='month'?'月間':'日別')+'収集：'+events.length+'件／確認済み日 '+res.days.length+'日。'+((res.manual||[]).length?'未収集日があるため、日別収集を行ってください。':'元の予定と結果を比較してください。');
 }
 await chrome.storage.session.set({migration:next});state=next;
}catch(e){$('status').textContent='停止：'+e.message+'（この回の分は未保存）';}
finally{busy=false;render()}}
function save(data,mime,name){const url=URL.createObjectURL(new Blob([data],{type:mime}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
$('scan').onclick=()=>run('plan');$('month').onclick=startMonth;$('day').onclick=()=>run('day');$('download').onclick=()=>{try{if(state.activeMonth||unresolved().length)throw Error('未収集の日を先に確認してください。');save(CalendarCore.ical(state.events),'text/calendar;charset=utf-8','yahoo-calendar-migration.ics');$('status').textContent='ICSの保存を開始しました。ダウンロード後、Googleの新規カレンダーに1回だけ読み込んでください。'}catch(e){$('status').textContent=e.message}};
$('manifest').onclick=()=>save(JSON.stringify({batches:state.batches,events:state.events,unresolved:unresolved()},null,2),'application/json','migration-check.json');$('clear').onclick=async()=>{if(!confirm('このブラウザに一時保存した収集データのみを消去しますか？'))return;if(state.activeMonth||state.lastTabId){try{await chrome.scripting.executeScript({target:{tabId:state.activeMonth?.tabId||state.lastTabId},func:()=>monthClickSession('cancel')});}catch{}}state={events:[],batches:[],plans:{},dayChecks:{},monthAttempts:[]};await chrome.storage.session.remove('migration');render();$('status').textContent='収集データのみ消去しました。'};restore().then(()=>{$('status').textContent='Yahoo!カレンダーを開き、収集を開始できます。'}).catch(e=>$('status').textContent=e.message);
async function startMonth(){
 if(busy||state.activeMonth)return;busy=true;render();
 try{
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  if(!tab?.id||!tab.url?.startsWith('https://calendar.yahoo.co.jp/'))throw Error('Yahoo!カレンダーの月表示で実行してください。');
  await chrome.scripting.executeScript({target:{tabId:tab.id},files:['scan.js','session.js']});
  const r=(await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>monthClickSession('start')}))[0]?.result;
  if(!r?.ok)throw Error(r?.error||'収集開始できませんでした。');
  await restore();
  $('status').textContent='準備完了。拡張画面を閉じ、Yahoo!の予定日をクリックしてください。';
 }catch(e){$('status').textContent='停止：'+e.message;}
 finally{busy=false;render();}
}