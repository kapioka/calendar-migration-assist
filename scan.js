/* User-triggered local visible-UI reader. No network or private API access. */
async function scanYahoo(mode,targetDate){
 try {
 const fail=message=>{throw new Error(message)};
 if(location.origin!=='https://calendar.yahoo.co.jp'||location.pathname!=='/')fail('Yahoo!カレンダーの月表示を開いてください。');
 const visible=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility==='visible';
 // Yahoo back control can be an SVG element. Only this named control
 // may use bubbling clicks; prefer the visible enclosing button/link.
 const activateKnown=e=>{
  if(!visible(e))fail('表示されている操作が確認できません');
  if(typeof e.click==='function'){e.click();return;}
  const name=e.getAttribute?.('data-testid');
  if(name!=='back-button'||e.namespaceURI!=='http://www.w3.org/2000/svg')fail('編集・戻る以外の操作はできません');
  const parent=e.closest?.('button,a,[role="button"]');
  if(parent&&visible(parent)&&!parent.disabled&&parent.getAttribute?.('aria-disabled')!=='true'&&typeof parent.click==='function'){parent.click();return;}
  if(typeof e.dispatchEvent!=='function')fail('編集・戻る操作が確認できません');
  e.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,composed:true,view:window}));
 };
 const wait=async(fn,label,ms=8000)=>{const until=performance.now()+ms;while(performance.now()<until){const r=fn();if(r)return r;await new Promise(r=>setTimeout(r,120))}fail(label+'を確認できません。')};
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const root=()=>document.getElementById('cl_month_list');
 const cells=()=>[...document.querySelectorAll('td.fc-daygrid-day[data-date]')].filter(visible);
 const focused=()=>cells().filter(e=>e.className.includes('_fc-daygrid-day-focused_'));
 const monthHeader=()=>[...document.querySelectorAll('button')].filter(visible).find(e=>/^\d{4}年\d{1,2}月$/.test(e.innerText.trim()))?.innerText.trim();
 const header=monthHeader();
 if(!header)fail('表示月を確認できません。');
 const mo=header.match(/^(\d{4})年(\d{1,2})月$/);const month=mo[1]+'-'+mo[2].padStart(2,'0');
 const expected=new Date(Date.UTC(+mo[1],+mo[2],0)).getUTCDate();
 const markers='.fc-daygrid-event,.fc-daygrid-more-link';
 // FullCalendar may anchor a multi-day event in a previous cell. Mark every
 // geometrically covered target cell; never silently assume an empty day.
 const covered=c=>{const r=c.getBoundingClientRect();return [...document.querySelectorAll('.fc-daygrid-event')].filter(visible).some(e=>{const q=e.getBoundingClientRect();return q.right>r.left+1&&q.left<r.right-1&&q.bottom>r.top+1&&q.top<r.bottom-1})};
 const buildPlan=()=>{if(monthHeader()!==header)fail('収集中に表示月が変わりました。');const cs=cells().filter(c=>c.dataset.date.startsWith(month+'-'));if(cs.length!==expected||new Set(cs.map(c=>c.dataset.date)).size!==expected)fail('月の全日付が表示されていません。');return cs.map(c=>{const own=[...c.querySelectorAll(markers)].filter(visible),visibleItems=[...c.querySelectorAll('.fc-daygrid-event')].filter(visible),more=[...c.querySelectorAll('.fc-daygrid-more-link')].filter(visible),counts=more.map(e=>{const m=e.innerText.trim().match(/\d+/);return m?Number(m[0]):null});return {date:c.dataset.date,visibleEvent:!!c.querySelector(markers)||covered(c),ownMarker:!!own.length,minCount:visibleItems.length+counts.reduce((n,v)=>n+(v||0),0),unknownOverflow:counts.includes(null),visibleText:own.map(e=>(e.textContent??e.innerText).trim().replace(/\s+/g," ")).sort().join("\n")}});};
 const plan=buildPlan();
 if(mode==='plan')return {month,plan,days:[],raw:[],manual:[]};
 if(mode!=='day')fail('収集方法が不明です。');
 const initial=await wait(()=>focused().length===1&&(!targetDate||focused()[0].dataset.date===targetDate)&&focused()[0],'選択日');
 const initialDate=initial.dataset.date;
 if(mode==='day'&&!initialDate.startsWith(month+'-'))fail('表示月に含まれる日を選んでください。');
 const targets=[initialDate];
 const rowId=/^[0-9a-f-]{36}_(?:undefined|\d{8}T\d{6}Z)$/i;
 function rows(){const panel=root();if(!visible(panel))return [];return [...panel.querySelectorAll('a')].filter(e=>visible(e)&&e.querySelector('[class*="_detail_"]')).map(e=>{const id=e.parentElement.id;const detail=e.querySelector('[class*="_detail_"]');const title=[...detail.querySelectorAll('p')].find(p=>!p.className.includes('_supplement_'))?.innerText.trim();if(!rowId.test(id)||!title)fail('一覧の予定ID・件名が不明です。');return {id,title,element:e,allDay:detail.innerText.split(/\r?\n/).some(x=>x.trim()==='終日')||e.innerText.split(/\r?\n/).some(x=>x.trim()==='終日')}});}
 const panelMatches=date=>{const p=root();const [y,m,d]=date.split('-').map(Number);if(!visible(p))return false;const txt=p.innerText.trim();return txt.startsWith(m+'月'+d+'日(')||txt.startsWith(m+'月'+d+'日（');};
 const sameFocus=date=>focused().length===1&&focused()[0].dataset.date===date;
 async function selectDay(date){
   if(!sameFocus(date))fail('選択日が変わりました。');
   await wait(()=>panelMatches(date),'日別一覧');await sleep(250);return true;
 }
 function detailText(detail,id,required=true){const e=detail.querySelector('[data-testid="'+id+'"]');if(!e||!visible(e)){if(required)fail('詳細項目が見つかりません: '+id);return ''}return e.innerText.trim()}
 function iconValue(detail,name){const icon=[...detail.querySelectorAll('svg[data-src]')].find(e=>visible(e)&&e.getAttribute('data-src').endsWith('/'+name+'.svg'));if(!icon)return '';const row=icon.closest('[class*="_wrapper_"]');const value=row?.querySelector('[class*="_center_"]');if(name==='url'){const link=value?.matches?.('a[href]')?value:value?.querySelector?.('a[href]');if(link&&visible(link)){const href=link.getAttribute('href');if(/^https?:\/\//i.test(href||''))return href;}}return value?.innerText.trim()||'';}
 const seen=new Map(),raw=[],completed=[],manual=[],dayChecks={};
 let examined=0;
 for(const date of targets){
   if(monthHeader()!==header)fail('収集中に表示月が変わりました。');
   await selectDay(date);
   const list=rows(),p=plan.find(p=>p.date===date);
   if(p?.unknownOverflow)fail('隠れた予定の件数を確認できません。');
   if(p&&list.length<p.minCount)fail('隠れた予定を含む表示件数と日別一覧が一致しません。');
   if(!list.length&&p?.visibleEvent)fail('月表示と日別一覧の件数が一致しません。');
   for(const entry of list){
    if(seen.has(entry.id))continue;
    if(++examined>100)fail('1回100件の上限に達しました。日単位で分けてください。今回の途中結果は保存しません。');
    if(!sameFocus(date)||!panelMatches(date))fail('収集中に選択日が変わりました。');
    const source=rows().filter(r=>r.id===entry.id);if(source.length!==1||source[0].title!==entry.title||source[0].allDay!==entry.allDay)fail('予定一覧が変わりました。');
    source[0].element.click();
    const d=await wait(()=>{let x=document.getElementById('cl_detail');return visible(x)&&x.querySelector('[data-testid="startTime.date.display"]')?x:null},'予定詳細');
    const title=[...d.querySelectorAll('p[class*="_summary_"]')].find(visible)?.innerText.trim();
    if(title!==entry.title)fail('予定詳細の件名が一覧と一致しません。');
    let startDate=detailText(d,'startTime.date.display'),endDate=detailText(d,'endTime.date.display',false);
    let startTime=detailText(d,'startTime.time.display',false),endTime=detailText(d,'endTime.time.display',false);
    if(entry.allDay){const weekday=/^[日月火水木金土]曜日$/;if(!weekday.test(startTime)||endTime&&!weekday.test(endTime))fail('終日の表示形式が不明です。');startDate+='('+startTime[0]+')';if(endDate){if(!endTime)fail('終日終了曜日が不明です。');endDate+='('+endTime[0]+')'}else endDate=startDate;startTime='';endTime=''}else if(!startTime||!endTime||!endDate)fail('時刻付き予定の日時が不足しています。');
    const recurrence=detailText(d,'recurrence'),reminders=detailText(d,'reminders',false);
    const calendar=iconValue(d,'calendar');if(!calendar)fail('保存元カレンダーを確認できません。');
    const event={id:entry.id,reference:date,title,calendar,startDate,endDate,startTime,endTime,recurrence,reminders,location:iconValue(d,'location'),description:iconValue(d,'description'),url:iconValue(d,'url')};
    raw.push(event);seen.set(entry.id,event);
    const back=document.getElementById('cl_detail')?.querySelector('[data-testid="back-button"]');if(!visible(back))fail('詳細から戻るボタンが不明です。');activateKnown(back);
    await wait(()=>location.pathname==='/'&&visible(root())&&sameFocus(date)&&panelMatches(date),'月表示への復帰');await sleep(400);
   }
   // Detect a row insertion/removal/change after details: prevents marking a day done
   // merely because its title list changed while we were collecting.
   const final=rows();if(final.length!==list.length||final.some((r,i)=>r.id!==list[i].id||r.title!==list[i].title||r.allDay!==list[i].allDay))fail('収集中に日別一覧が変わりました。');
   dayChecks[date]=list.map(x=>x.id).sort();completed.push(date);
 }
 if(mode==='day'&&!sameFocus(initialDate))fail('選択日が変わりました。');
 const finalPlan=buildPlan();if(JSON.stringify(plan)!==JSON.stringify(finalPlan))fail('収集中に月表示が変化しました。この回の分は保存しません。');
 return {month,days:completed,raw,plan,manual,dayChecks};
 }catch(e){return {error:String(e.message||e)}}
}
globalThis.scanYahoo=scanYahoo;
