/* Runs only after an explicit click in the extension popup. Reads the visible UI.
 No API calls, fetch, cookies, credentials, page internals, form submissions, or remote scripts. */
async function scanYahoo(mode){
 try {
 const fail=(message)=>{throw new Error(message)};
 if(location.origin!=='https://calendar.yahoo.co.jp'||location.pathname!=='/')fail('Yahoo!カレンダーの月表示を開いてください。');
 const visible=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility==='visible';
 const wait=async(fn,label,ms=8000)=>{const until=performance.now()+ms;while(performance.now()<until){const r=fn();if(r)return r;await new Promise(r=>setTimeout(r,120))}fail(label+'を確認できません。')};
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const root=()=>document.getElementById('cl_month_list');
 const cells=()=>[...document.querySelectorAll('td.fc-daygrid-day[data-date]')].filter(visible);
 const focused=()=>cells().filter(e=>e.className.includes('_fc-daygrid-day-focused_'));
 const initial=await wait(()=>focused().length===1&&focused()[0],'選択日');
 const initialDate=initial.dataset.date;
 const monthButton=[...document.querySelectorAll('button')].filter(visible).find(e=>/^\d{4}年\d{1,2}月$/.test(e.innerText.trim()));
 if(!monthButton)fail('表示月を確認できません。');
 const mo=monthButton.innerText.trim().match(/^(\d{4})年(\d{1,2})月$/);const month=mo[1]+'-'+mo[2].padStart(2,'0');
 const monthCells=cells().filter(c=>c.dataset.date.startsWith(month+'-'));const monthDays=monthCells.map(c=>c.dataset.date);const days=[initialDate];
 const expected=new Date(Date.UTC(+mo[1],+mo[2],0)).getUTCDate();
 if(monthDays.length!==expected||new Set(monthDays).size!==expected)fail('月の全日付が表示されていません。');const plan=monthCells.map(c=>({date:c.dataset.date,visibleEvent:!!c.querySelector('.fc-daygrid-event,.fc-daygrid-more-link')}));if(mode==='plan')return {month,plan,days:[],raw:[]};if(mode!=='day')fail('日単位の収集を選択してください。');
 const rowId=/^[0-9a-f-]{36}_(?:undefined|\d{8}T\d{6}Z)$/i;
 function rows(){const panel=root();if(!visible(panel))return [];return [...panel.querySelectorAll('a')].filter(e=>visible(e)&&e.querySelector('[class*="_detail_"]')).map(e=>{const id=e.parentElement.id;const detail=e.querySelector('[class*="_detail_"]');const title=[...detail.querySelectorAll('p')].find(p=>!p.className.includes('_supplement_'))?.innerText.trim();if(!rowId.test(id)||!title)fail('一覧の予定ID・件名が不明です。');return {id,title,element:e,allDay:detail.innerText.split(/\r?\n/).some(x=>x.trim()==='終日')||e.innerText.split(/\r?\n/).some(x=>x.trim()==='終日')}})}
 async function selectDay(date){const current=focused();if(current.length===1&&current[0].dataset.date===date){await wait(()=>visible(root()),'日別一覧');return}
 const c=cells().find(e=>e.dataset.date===date);if(!c)fail('指定日が月表示から消えました。');
 fail('選択日が変わりました。対象日を手動で選択してからもう一度実行してください。');
 }
 function detailText(detail,id,required=true){const e=detail.querySelector('[data-testid="'+id+'"]');if(!e||!visible(e)){if(required)fail('詳細項目が見つかりません: '+id);return ''}return e.innerText.trim()}
 function iconValue(detail,name){const icon=[...detail.querySelectorAll('svg[data-src]')].find(e=>visible(e)&&e.getAttribute('data-src').endsWith('/'+name+'.svg'));if(!icon)return '';const row=icon.closest('[class*="_wrapper_"]');return row?.querySelector('[class*="_center_"]')?.innerText.trim()||'';}
 const seen=new Map();
 const raw=[];
 let examined=0;
 for(const date of days){
   await selectDay(date);
   const list=rows();
   const dayCell=cells().find(c=>c.dataset.date===date);
   if(!list.length&&dayCell?.querySelector('.fc-daygrid-event,.fc-daygrid-more-link'))fail('月表示と日別一覧の件数が一致しません。');
   for(const entry of list){
    if(seen.has(entry.id))continue;
    if(++examined>100)fail('1回100件の上限に達しました。日単位で分割してください。今回の途中結果は保存しません。');
    await selectDay(date);
    const source=rows().filter(r=>r.id===entry.id);if(source.length!==1)fail('予定一覧が変わりました。');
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
    const back=d.querySelector('[data-testid="back-button"]');if(!visible(back))fail('詳細から戻るボタンがありません。');back.click();
    await wait(()=>location.pathname==='/'&&visible(root()),'月表示への復帰');await sleep(400);
   }
 }
 await selectDay(initialDate);
 return {month,days,raw,plan};
 }catch(e){return {error:String(e.message||e)}}
}
globalThis.scanYahoo=scanYahoo;