/* Isolated extension world; collect one day only following a real user click. */
function createClickSession(scan, status, initial) {
 const signature=p=>JSON.stringify(p.map(d=>[d.date,d.visibleEvent,d.minCount,d.unknownOverflow]));
 const expected=signature(initial.plan), raw=[], checks={}, days=[], byDate={};
 let busy=false,error='';
 const pending=()=>initial.plan.filter(d=>d.visibleEvent&&!Object.hasOwn(checks,d.date)).map(d=>d.date);
 const update=()=>status({month:initial.month,busy,error,days:[...days],pending:pending(),count:new Set(raw.map(e=>e.id)).size});
 update();
 return {
  get busy(){return busy},
  async collect(date){
   if(busy||error||!date.startsWith(initial.month+'-'))return;
   busy=true;update();
   try{
    const r=await scan('day',date);
    if(r.error)throw Error(r.error);
    if(r.month!==initial.month||signature(r.plan)!==expected)throw Error('表示月または予定一覧が変化しました。');
    if(r.days.length!==1||r.days[0]!==date||!Object.hasOwn(r.dayChecks,date))throw Error('クリックした日と実際の選択日が一致しません。');
    if(Object.hasOwn(checks,date)&&JSON.stringify(checks[date])!==JSON.stringify(r.dayChecks[date]))throw Error('確認済みの日の予定が変化しました。');
    if(Object.hasOwn(byDate,date)&&JSON.stringify(byDate[date])!==JSON.stringify(r.raw))throw Error('確認済みの日の予定詳細が変化しました。'); if(!Object.hasOwn(checks,date)){checks[date]=r.dayChecks[date];byDate[date]=r.raw;days.push(date);raw.push(...r.raw);}
   }catch(e){error=String(e.message||e);}
   finally{busy=false;update();}
  },
  result(){if(busy)throw Error('収集中です。');if(error)throw Error(error);return {month:initial.month,plan:initial.plan,raw:[...raw],days:[...days],manual:pending(),dayChecks:{...checks}}}
 };
}
async function monthClickSession(action){
 const key='__calendarMigrationClickSession',old=globalThis[key];
 if(action==='cancel'){if(old){old.cleanup();delete globalThis[key];}return {ok:true};}
 if(old)return {error:'このタブの左下にある収集パネルを使用してください。'};
 const plan=await scanYahoo('plan');if(plan.error)return plan;
 const sessionId=crypto.randomUUID();
 const opened=await chrome.runtime.sendMessage({type:'migrationBegin',sessionId,month:plan.month,plan:plan.plan});
 if(!opened?.ok)return {error:opened?.error||'収集を開始できません。'};
 const panel=document.createElement('div'),msg=document.createElement('div'),buttons=document.createElement('div');
 msg.setAttribute('role','status');msg.setAttribute('aria-live','polite');
 Object.assign(panel.style,{position:'fixed',bottom:'12px',left:'12px',maxWidth:'min(470px,85vw)',zIndex:'2147483647',padding:'14px',borderRadius:'10px',font:'15px/1.5 system-ui,sans-serif',background:'#093749',color:'#fff',boxShadow:'0 4px 15px #0004'});
 Object.assign(buttons.style,{display:'flex',gap:'8px',flexWrap:'wrap',marginTop:'10px'});
 panel.append(msg,buttons);document.body.append(panel);
 function button(label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;Object.assign(b.style,{font:'bold 14px system-ui,sans-serif',padding:'9px 12px',border:'1px solid #d4ece9',borderRadius:'7px',background:'#fff',color:'#093749',cursor:'pointer'});b.addEventListener('click',e=>{if(!e.isTrusted)return;e.stopPropagation();void fn(b);});buttons.append(b);return b;}
 function download(label,kind,name,mime){return button(label,async b=>{
  if(b.disabled)return;b.disabled=true;
  try{
   const r=await chrome.runtime.sendMessage({type:'migrationExport',kind});
   if(!r?.ok)throw Error(r?.error||'保存できません。');
   const url=URL.createObjectURL(new Blob([r.data],{type:mime})),a=document.createElement('a');
   a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   msg.textContent='保存を開始しました。ダウンロード先を確認してください。Googleへの読み込みは1回だけです。';
   b.textContent='保存を開始済み';
  }catch(e){msg.textContent='停止：'+String(e.message||e);b.disabled=false;}
 });}
 let pendingTimer=null,finishing=false,last;
 const finish=button('この月の収集を確定',async b=>{
  if(finishing||session.busy||pendingTimer!==null||b.disabled)return;
  if(last.pending.length&&!confirm('未収集日 '+last.pending.length+'日が残っています。未完了として確定しますか？ ICS保存はできません。'))return;
  finishing=true;b.disabled=true;
  try{
   const check=await scanYahoo('plan');if(check.error)throw Error(check.error);
   if(check.month!==plan.month||JSON.stringify(check.plan)!==JSON.stringify(plan.plan))throw Error('月または表示内容が変わりました。元の月に戻して確定してください。');
   const r=await chrome.runtime.sendMessage({type:'migrationFinalize',sessionId,result:session.result()});
   if(!r?.ok)throw Error(r?.error||'確定できませんでした。');
   document.removeEventListener('click',handler,true);buttons.replaceChildren();
   msg.textContent=plan.month+' 確定しました。全体 '+r.count+'件。'+(r.pending.length?'未収集日：'+r.pending.join('、')+'。同じ月の不足分を補ってください。':'上の矢印で次の月を表示してから、下の開始ボタンを押すか保存してください。');
   button(r.pending.length?'不足の月をもう一度開始':'月をめくった後、次の月を開始',async next=>{
    if(next.disabled)return;next.disabled=true;
    const p=await scanYahoo('plan');if(p.error){msg.textContent=p.error;next.disabled=false;return;}
    if(!r.pending.length&&p.month===plan.month){msg.textContent='先にYahoo!の矢印で次の月を表示してください。';next.disabled=false;return;}
    panel.remove();delete globalThis[key];const x=await monthClickSession('start');if(!x?.ok){document.body.append(panel);msg.textContent=x.error;globalThis[key]={cleanup(){panel.remove()}};next.disabled=false;}
   });
   if(!r.pending.length&&r.count){download('ICSを保存','ics','yahoo-calendar-migration.ics','text/calendar;charset=utf-8');download('照合用JSONを保存','json','migration-check.json','application/json');}
  }catch(e){finishing=false;msg.textContent='停止：'+String(e.message||e);b.disabled=false;}
 });
 const cancel=button('この月だけリセット',async b=>{
  if(session.busy||pendingTimer!==null||finishing||b.disabled)return;
  if(!confirm('この月の未確定データだけを取り消して再開します。確定済みの月は残します。よろしいですか？'))return;
  b.disabled=true;
  try{const r=await chrome.runtime.sendMessage({type:'migrationCancel',sessionId});if(!r?.ok)throw Error(r?.error||'中止できません。');globalThis[key].cleanup();delete globalThis[key];const x=await monthClickSession('start');if(!x?.ok)throw Error(x?.error||'再開できません。');}catch(e){msg.textContent='停止：'+String(e.message||e);b.disabled=false;}
 });
 const session=createClickSession(scanYahoo,s=>{
  last=s;finish.disabled=s.busy||!!s.error||finishing;cancel.disabled=s.busy||finishing;
  msg.textContent=s.error?'月間収集を停止しました：'+s.error:s.month+' 収集補助｜'+s.count+'件、確認済み'+s.days.length+'日。'+(s.busy?' 詳細収集中。お待ちください。':s.pending.length?' 未収集：'+s.pending.map(d=>d.slice(-2)+'日').join('、')+'。予定日を1つずつクリックしてください。':(s.days.length?' 表示上の予定日は収集済み。':' 表示上の予定はありません。日をクリックする必要はありません。')+' 元の予定と照合し、この月の収集を確定してください。');
 },plan);
 const handler=e=>{
  if(!e.isTrusted||panel.contains(e.target))return;
  if(finishing||session.busy||pendingTimer!==null){e.preventDefault();e.stopImmediatePropagation();return;}
  const date=e.target?.closest?.('td.fc-daygrid-day[data-date]')?.dataset?.date;
  if(!date||!date.startsWith(plan.month+'-')||!plan.plan.some(d=>d.date===date&&d.visibleEvent))return;
  pendingTimer=setTimeout(()=>{pendingTimer=null;void session.collect(date);},650);
 };
 document.addEventListener('click',handler,true);
 globalThis[key]={session,cleanup(){clearTimeout(pendingTimer);document.removeEventListener('click',handler,true);panel.remove()}};
 return {ok:true,month:plan.month};
}
if(typeof module!=='undefined')module.exports={createClickSession};