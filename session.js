/* Isolated extension world; collect one day only following a real user click. */
function createClickSession(scan, status, initial) {
 const signature=p=>JSON.stringify(p.map(d=>[d.date,d.visibleEvent,d.minCount,d.unknownOverflow,d.visibleText]));
 const restored=initial.restoredDraft||null,expected=signature(initial.plan), raw=[...(restored?.raw||[])], checks={...(restored?.dayChecks||{})}, days=[...(restored?.days||[])], byDate=Object.fromEntries((restored?.days||[]).map(d=>[d,raw.filter(e=>e.reference===d)])), extraDates=new Set(initial.extraDates||[]);if(typeof CalendarSeries!=='undefined')for(const e of raw)if(e.seriesSource)for(const d of CalendarSeries.expectedFor(e.seriesSource,initial.month))extraDates.add(d);
 let busy=false,error='';
 const pending=()=>initial.plan.filter(d=>(d.visibleEvent||extraDates.has(d.date))&&!Object.hasOwn(checks,d.date)).map(d=>d.date);
 const update=()=>status({month:initial.month,busy,error,sourceWarnings:[...new Set(raw.map(e=>e.seriesSource?.error).filter(Boolean))],days:[...days],pending:pending(),count:new Set(raw.map(e=>e.id)).size,entries:raw.map(e=>({title:e.title,date:e.reference,startTime:e.startTime,endTime:e.endTime})),extraDates:[...extraDates]});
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
    if(Object.hasOwn(byDate,date)&&JSON.stringify(byDate[date])!==JSON.stringify(r.raw))throw Error('確認済みの日の予定詳細が変化しました。'); if(!Object.hasOwn(checks,date)){checks[date]=r.dayChecks[date];byDate[date]=r.raw;days.push(date);raw.push(...r.raw);if(typeof CalendarSeries!=='undefined')for(const e of r.raw)if(e.seriesSource)for(const d of CalendarSeries.expectedFor(e.seriesSource,initial.month))extraDates.add(d);}
   }catch(e){error=String(e.message||e);}
   finally{busy=false;update();}
  },
  draft(){if(busy)throw Error('収集中です。');return {month:initial.month,plan:initial.plan,raw:[...raw],days:[...days],manual:pending(),dayChecks:{...checks}}},result(){if(error)throw Error(error);return this.draft();}
 };
}
async function stableCalendarPlan(scan=scanYahoo,wait=ms=>new Promise(r=>setTimeout(r,ms))){
 const compare=typeof samePlan==='function'?samePlan:require('./guided-flow').samePlan;let prior=null,repeats=0,last;
 for(let i=0;i<20;i++){
  await wait(200);last=await scan('plan');
  if(last.error){prior=null;repeats=0;continue;}
  if(prior&&compare(prior,last))repeats++;else repeats=0;
  if(repeats>=2)return last;
  prior=last;
 }
 return {error:'月の表示が安定しません。表示が終わるまでお待ちください。'};
}
/* The panel can survive extension reload in the page DOM. Remove only known
   migration panels, never arbitrary page UI or the active panel. */
function removeDuplicateMigrationPanels(doc,current=null){
 const candidates=[...doc.querySelectorAll('[data-kapioka-calendar-panel],div[style]')];
 let removed=0;
 for(const p of candidates){
  if(p===current||p.style?.position!=='fixed'||p.style?.zIndex!=='2147483647')continue;
  const children=[...p.children||[]],tag=e=>(e?.tagName||e?.tag||'').toLowerCase(),label=e=>String(e?.innerText||e?.textContent||'').trim();
  const tagged=p.getAttribute?.('data-kapioka-calendar-panel')==='migration-assist-v1';
  const legacyRight=p.style.right==='12px'&&children.length===6&&tag(children[2])==='button'&&tag(children[3])==='button'&&tag(children[5])==='details'&&['移行ファイルを保存','保存開始済み'].includes(label(children[2]))&&['確認する','確認を閉じる'].includes(label(children[3]));
  if(tagged||legacyRight){p.remove();removed++;}
 }
 return removed;
}
async function monthClickSession(action,restored=null){
 const key='__calendarMigrationClickSession',old=globalThis[key];
 if(action==='cancel'){if(old){old.cleanup();delete globalThis[key];}return {ok:true};}
 if(old){removeDuplicateMigrationPanels(document,old.panel||null);return {ok:true,existing:true};} removeDuplicateMigrationPanels(document);
 let plan;
 if(restored){plan={...restored.view,restored:restored.result};}
 else if(/\/edit$/.test(location.pathname)){
  const resumed=await chrome.runtime.sendMessage({type:'migrationSourceList'});if(!resumed?.ok||!resumed.months?.length)return {error:'先に月表示で予定を確定してください。'};
  plan={month:resumed.months.at(-1),resume:resumed};
 }else{
  if(location.pathname.startsWith('/recurrence'))return {error:'再読み込み後は元の編集画面へ戻り、拡張アイコンを押し直してください。'};
  plan=await stableCalendarPlan();if(plan.error)return plan;const resumed=await chrome.runtime.sendMessage({type:'migrationResume',month:plan.month,plan:plan.plan});if(resumed?.ok)plan.resume=resumed;
 }
 const reportInfo=document.createElement('div'),checkedButton=document.createElement('button'),panel=document.createElement('div'),msg=document.createElement('div'),warning=document.createElement('div'),save=document.createElement('button'),detail=document.createElement('details'),summary=document.createElement('summary'),list=document.createElement('div'),review=document.createElement('button'),json=document.createElement('button'),reset=document.createElement('button'),partial=document.createElement('button'),seriesPartial=document.createElement('button'),sourceButton=document.createElement('button'),sourceInfo=document.createElement('div'),saveInfo=document.createElement('div'),reasonInfo=document.createElement('div'),verifiedButton=document.createElement('button'),issuesButton=document.createElement('button'),recoveryButton=document.createElement('button'),restoreButton=document.createElement('button'),restoreFile=document.createElement('input'),tech=document.createElement('details'),techSummary=document.createElement('summary'),aux=document.createElement('div');
 panel.setAttribute('data-kapioka-calendar-panel','migration-assist-v1');msg.setAttribute('role','status');msg.setAttribute('aria-live','polite');warning.setAttribute('role','alert');warning.style.color='#ffdddd';
 Object.assign(panel.style,{position:'fixed',bottom:'12px',right:'12px',maxWidth:'min(480px,85vw)',zIndex:'2147483647',padding:'14px',borderRadius:'10px',font:'15px/1.5 system-ui,sans-serif',background:'#093749',color:'#fff',boxShadow:'0 4px 15px #0004'});
 for(const b of [checkedButton,save,review,json,reset,partial,seriesPartial,sourceButton,verifiedButton,issuesButton,recoveryButton,restoreButton]){b.type='button';Object.assign(b.style,{font:'bold 14px system-ui,sans-serif',padding:'9px 12px',border:'1px solid #d4ece9',borderRadius:'7px',background:'#fff',color:'#093749',cursor:'pointer',marginTop:'8px',marginRight:'5px'});}
 save.textContent='Google用ファイルを保存';summary.textContent='確認・困ったとき';techSummary.textContent='技術者向け';json.textContent='全予定の照合JSONを保存';reset.textContent='この月だけやり直す';
 review.textContent='予定の確認一覧';list.hidden=true;Object.assign(list.style,{maxHeight:'35vh',overflow:'auto',whiteSpace:'pre-wrap',marginTop:'8px',fontSize:'13px'});partial.textContent='確認済みの発生分だけ保存';seriesPartial.textContent='Google用ファイルを保存（例外未確認あり）';partial.hidden=true;seriesPartial.hidden=true;verifiedButton.textContent='照合済みJSON';issuesButton.textContent='未確認一覧をテキストで保存';checkedButton.textContent='確認できた予定だけGoogle用に保存';checkedButton.hidden=true;issuesButton.hidden=true;recoveryButton.textContent='途中保存';restoreButton.textContent='続きから再開';restoreFile.type='file';restoreFile.accept='.json,application/json';restoreFile.hidden=true;tech.append(techSummary,verifiedButton,json,partial);detail.append(summary,review,list,reset,tech);aux.append(recoveryButton,restoreButton,restoreFile);sourceButton.textContent='原本を読み取る';sourceButton.hidden=true;sourceInfo.hidden=true;sourceInfo.setAttribute('role','status');sourceInfo.style.whiteSpace='pre-wrap';saveInfo.setAttribute('role','status');saveInfo.setAttribute('aria-live','polite');saveInfo.style.whiteSpace='pre-wrap';reasonInfo.setAttribute('role','status');reasonInfo.style.whiteSpace='pre-wrap';reportInfo.hidden=true;reportInfo.setAttribute('role','status');reportInfo.style.whiteSpace='pre-wrap';panel.append(msg,warning,reportInfo,saveInfo,sourceInfo,sourceButton,save,seriesPartial,checkedButton,issuesButton,aux,reasonInfo,detail);document.body.append(panel);
 let navigation=false,waiting=false,flow,observer,lastState,manualDraft=null,manualPhase='',manualRule=null,manualNote='',lastPath=location.pathname;
 function header(){return [...document.querySelectorAll('button')].find(e=>/^\d{4}年\d{1,2}月$/.test(e.innerText.trim())&&e.getClientRects().length);}
 function visibleMonth(){const m=header()?.innerText.trim().match(/^(\d{4})年(\d{1,2})月$/);return m?m[1]+'-'+m[2].padStart(2,'0'):null;}
 const request=m=>chrome.runtime.sendMessage(m);
 const download=(data,name,mime)=>{const url=URL.createObjectURL(new Blob([data],{type:mime})),a=document.createElement('a');a.href=url;a.download=name;a.click();saveInfo.textContent='保存開始：'+name+'（ダウンロード先を確認してください）';if(name==='calendar-migration-issues.txt'){reportInfo.hidden=false;reportInfo.textContent='未確認一覧：'+name+'\n保存先：Chromeのダウンロード先（Ctrl+Jで確認）';}setTimeout(()=>URL.revokeObjectURL(url),1000);};
 const disabledStyle=b=>{b.style.background=b.disabled?'#cbd5d8':'#fff';b.style.color=b.disabled?'#43545a':'#093749';b.style.cursor=b.disabled?'not-allowed':'pointer';};
 const styleButtons=()=>{[checkedButton,save,review,json,reset,partial,seriesPartial,sourceButton,verifiedButton,issuesButton,recoveryButton,restoreButton].forEach(disabledStyle);for(const b of [recoveryButton,restoreButton]){b.style.font='normal 13px system-ui,sans-serif';b.style.padding='5px 8px';if(!b.disabled){b.style.background='transparent';b.style.color='#e5f3f5';}}};
 function manualDisplay(s){
  const items=s?.missingSeries||[],path=location.pathname,editing=/\/edit$/.test(path),recur=path==='/recurrence'||path==='/recurrence/custom';
  sourceButton.hidden=!items.length&&!manualDraft;sourceInfo.hidden=!items.length&&!manualDraft&&!manualNote;
  const currentId=path.match(/\/event\/([0-9a-f-]{36})\/edit$/i)?.[1],targetHere=items.some(x=>x.seriesId===currentId);
  sourceButton.disabled=!!s?.busy||(!editing&&!recur)||editing&&!manualDraft&&!targetHere||recur&&!manualDraft;
  if(sourceButton.disabled&&items.length)sourceButton.title=editing?'この原本は確認済みか対象外です。編集をキャンセルしてください。':'対象予定の「全ての予定を編集」を開いてください';else sourceButton.title='';
  let instruction='';
  if(manualDraft){if(manualPhase==='open')instruction='原本を読み取り済み。元の繰り返しリンクを開き、原本を読み取るを押してください。設定は変更しないでください。';else if(manualPhase==='custom')instruction='選択済みの「カスタム」を開き、原本を読み取るを押してください。';else if(manualPhase==='return')instruction='元の編集画面に戻り、原本を読み取るをもう一度押してください。保存は押さないでください。';else instruction='元の繰り返し設定を確認してください。';}
  else if(items.length){const first=targetHere?items.find(x=>x.seriesId===currentId):items[0];instruction=editing&&!targetHere?'編集を保存せずキャンセルしてください。':'次に確認：'+first.start+' '+(first.startTime||'終日')+' '+first.title+'（残り'+items.length+'種類）\n'+(editing?'「原本を読み取る」を押してください。':'この予定を開き「全ての予定を編集」を選んでください。');}
  if(!manualDraft&&!items.length&&s?.missingDates?.length&&!s.saved){sourceInfo.hidden=false;const next=s.missingDates[0];instruction='次に確認する日：'+next+'（残り'+s.missingDates.length+'日）\nその月の日付の数字をクリックしてください。確認済みの予定は残します。';}
  let fallback='';
  if(!s?.saved&&!s?.session&&(items.length||s?.lossyAvailable||s?.missingDates?.length)){
   sourceInfo.hidden=false;
   if(path!=='/')fallback='読み取れない場合は、Yahoo!の編集を保存せずキャンセルして月画面へ戻ってください。';
   else if(!s.lossyAvailable)fallback='読み取れない場合は「Google用ファイルを保存」で照合し、未確認一覧を保存できます。';
   else if(s.seriesPartialAvailable)fallback='読み取れない場合は、未確認一覧を保存し、例外未確認ありのGoogle用ファイルを1回だけ読み込みます。未確認分は重複がないか確認して手入力してください。';
   else if(s.checkedAvailable)fallback='読み取れない場合は、未確認一覧を保存し、確認できた予定だけGoogle用に保存します。Googleで足りない予定や項目だけ手入力してください。';
   else fallback='保存できる確認済み予定がない場合は、未確認一覧を保存し、Yahoo!の元予定を見ながらGoogleに手入力してください。';
  }
  const text=[manualNote,instruction,fallback].filter(Boolean).join('\n');if(sourceInfo.textContent!==text)sourceInfo.textContent=text;
 }
 const show=s=>{lastState=s;manualDisplay(s);if(list.hidden)review.textContent=s.missingSeries?.length||s.lossyAvailable?'未確認の予定一覧':'予定の確認一覧';
  save.disabled=!s.canSave||navigation||waiting||location.pathname!=='/';save.hidden=s.lossyAvailable&&!!s.missingSeries?.length||!!manualDraft||s.lossyAvailable&&s.seriesPartialAvailable;partial.hidden=!s.lossyAvailable||s.saved;seriesPartial.hidden=!s.seriesPartialAvailable||s.saved||!!s.missingSeries?.length||!!manualDraft;partial.disabled=seriesPartial.disabled=s.busy||location.pathname!=='/';checkedButton.hidden=!s.lossyAvailable||!s.checkedAvailable||s.seriesPartialAvailable||s.saved||!!manualDraft;checkedButton.disabled=s.busy||location.pathname!=='/';issuesButton.hidden=!!s.session||!(s.lossyAvailable||s.missingSeries?.length||s.missingDates?.length);json.disabled=s.busy||!!s.session||!s.total;for(const b of [verifiedButton,issuesButton])b.disabled=s.busy||!!s.session||!s.total;const hasProgress=!!s.total||!!s.session?.days?.length;recoveryButton.hidden=s.saved&&!s.lossyAvailable||!hasProgress;recoveryButton.disabled=s.busy||!!s.session?.busy||navigation||waiting;restoreButton.hidden=s.saved||hasProgress;restoreButton.disabled=s.busy||!!s.session?.busy||navigation||waiting||s.saved||hasProgress;reset.disabled=s.busy||s.saved||navigation||waiting;
  if(s.saved){msg.textContent='移行ファイルの保存を開始しました。Googleへの読み込みは1回だけです。';save.textContent='保存開始済み';save.hidden=false;}
  else if(s.busy||navigation||waiting)msg.textContent='処理中です。少しお待ちください。';
  else if(s.session?.busy)msg.textContent=s.month+' 詳細を収集中。少しお待ちください。';
  else if(s.session?.error)msg.textContent=s.month+' 収集を停止しました。';
  else if(s.session?.pending.length)msg.textContent=s.month+'｜'+s.session.count+'件取得・残り'+s.session.pending.length+'日。次は '+Number(s.session.pending[0].slice(-2))+'日 の数字をクリック。';
  else if(!s.session&&s.lossyAvailable)msg.textContent='確定済み '+s.total+'件。'+(s.missingSeries?.length?'未確認の元設定があります。':s.seriesPartialAvailable?'例外の全範囲を確認できません。保存前に下の確認をお読みください。':'完全移行できません。詳細で不足項目を確認してください。');
  else if(!s.session)msg.textContent='確定済み合計 '+s.total+'件。保存準備済みです。';
  else msg.textContent=s.month+'｜'+(s.session?.count||0)+'件確認済み。次の月は矢印、最後ならGoogle用ファイルを保存。';
  if(!s.session&&s.missingDates?.length&&!s.missingSeries?.length&&!s.saved){msg.textContent='取得済み '+s.total+'件。未確認日のみ追加確認できます。';}
  const originalWarning=s.warning||s.session?.error||s.session?.sourceWarnings?.join('／')||'';warning.textContent=originalWarning.startsWith('完全移行に必要な項目が未確認です：')?(s.missingSeries?.length?'元設定の確認が必要です。':s.seriesPartialAvailable?'例外の未確認範囲が残っています。':'詳細の不整合一覧を確認してください。'):originalWarning.split('／')[0];warning.hidden=!warning.textContent;
  if(!s.canSave&&!s.saved){save.title='未収集・未確認の月があるため保存できません。';}else save.title='';
  const block=s.session?.pending?.length?'未収集日をクリックし、Google用ファイルを保存してから利用できます。':s.session?'この月の照合はGoogle用ファイルを保存すると開始します。途中保存もできます。':!s.total?'まだ確定済みの予定がありません。':s.busy?'処理中です。少しお待ちください。':'';
  for(const b of [verifiedButton,issuesButton,json])b.title=b.disabled?block:'';recoveryButton.title=recoveryButton.disabled?'収集中です。少しお待ちください。':'今までの作業を保存し、後で続きから再開できます。';
  reasonInfo.textContent=s.saved?'':block;reasonInfo.hidden=!reasonInfo.textContent||!!s.session?.pending?.length;
  styleButtons();
 };
 try{flow=await createGuidedFlow({scan:(mode,date)=>mode==='stable-plan'?stableCalendarPlan():scanYahoo(mode,date),request,makeSession:createClickSession,status:show,uuid:()=>crypto.randomUUID()},plan);}
 catch(e){const r=await request({type:'migrationRecovery'});if(r?.ok&&r.activeMonth){msg.textContent='未確定の月が残っています。確定済みの月は保持し、未確定分だけやり直せます。';warning.textContent=String(e.message||e);save.hidden=true;review.hidden=true;detail.open=true;json.hidden=true;sourceButton.hidden=true;seriesPartial.hidden=true;recoveryButton.hidden=true;restoreButton.hidden=false;restoreButton.disabled=false;reset.disabled=false;styleButtons();restoreButton.addEventListener('click',ev=>{if(ev.isTrusted&&!restoreButton.disabled)restoreFile.click();});restoreFile.addEventListener('change',async ev=>{if(!ev.isTrusted||!restoreFile.files?.[0])return;restoreButton.disabled=true;styleButtons();try{const f=restoreFile.files[0];if(f.size>10*1024*1024)throw Error('ファイルが大きすぎます。');const data=JSON.parse(await f.text());if(!data.draft)throw Error('途中の月を保存したファイルを選んでください。');const p=await stableCalendarPlan();if(p.error)throw Error(p.error);const view={...p,sessionId:crypto.randomUUID()},r=await request({type:'migrationRestore',data,view});if(!r?.ok)throw Error(r?.error||'復元できません。');panel.remove();delete globalThis[key];const next=await monthClickSession('start',{view,result:r});if(!next?.ok)alert(next?.error||'再開できません。');}catch(err){warning.textContent=String(err.message||err);restoreButton.disabled=false;styleButtons();}finally{restoreFile.value='';}});reset.addEventListener('click',async ev=>{if(!ev.isTrusted||reset.disabled||!confirm('未確定分だけを破棄して再開しますか？'))return;reset.disabled=true;const cancel=await request({type:'migrationCancel',sessionId:r.activeMonth.sessionId});if(cancel?.ok){panel.remove();delete globalThis[key];const next=await monthClickSession('start');if(!next?.ok)alert(next?.error||'再開できません。');}else{warning.textContent=cancel?.error||'再開できません。';reset.disabled=false;}});globalThis[key]={panel,cleanup(){panel.remove()}};return {ok:true,recovery:true};}panel.remove();return {error:String(e.message||e)};}
 function bind(b,fn){b.addEventListener('click',e=>{if(!e.isTrusted||b.disabled)return;e.stopPropagation();void fn();});}
 bind(sourceButton,async()=>{
  try{
   const path=location.pathname,items=lastState?.missingSeries||[];
   if(/\/edit$/.test(path)){
    const current=CalendarManualSource.readEditor(document,path,items);
    if(manualDraft&&manualPhase==='return'){
     if(!CalendarManualSource.compareDraft(manualDraft,current))throw Error('元の編集画面が変わりました。変更があればキャンセルし、再確認してください。');
     const source={...current,ruleForm:manualRule};CalendarManualSource.validSource(source);const r=await flow.registerSource(source);if(!r.ok)throw Error(r.error);manualDraft=null;manualPhase='';manualRule=null;manualNote='原本を確認しました。編集は保存せずキャンセルしてください。月画面に戻って再保存できます。';
    }else{
     manualDraft=null;manualRule=null;manualPhase='';manualNote='';
     let parsed=false;try{CalendarManualSource.validSource(current);parsed=true;}catch{}
     if(parsed){const r=await flow.registerSource(current);if(!r.ok)throw Error(r.error);manualNote='原本を確認しました。保存せずキャンセルしてください。月画面で再保存できます。';}
     else{manualDraft=current;manualPhase='open';}
    }
   }else if(path==='/recurrence'||path==='/recurrence/custom'){
    if(!manualDraft||!['recurrence','custom-page'].includes(manualPhase))throw Error('原本画面から繰り返し設定へ移動し、設定を変えず確認してください。');
    const r=CalendarManualSource.ruleFromPage(document,path,manualDraft);if(r.custom){manualPhase='custom';}else{manualRule=r.rule;manualPhase='return';}
   }else throw Error('全ての予定を編集した画面で原本を読み取ってください。');
  }catch(e){manualDraft=null;manualPhase='';manualRule=null;manualNote=String(e.message||e);}
  if(lastState)show(lastState);
 });
 bind(review,async()=>{if(!list.hidden){list.hidden=true;review.textContent=lastState?.missingSeries?.length||lastState?.lossyAvailable?'未確認の予定一覧':'予定の確認一覧';return;}const r=await flow.review();const lines=[];if(r?.issues?.length){for(const x of r.issues)lines.push(x.date+' '+x.title+'：'+x.reasons.join('／')+(x.dates?.length?'（'+x.dates.join('、')+'）':''));}else if(lastState?.missingSeries?.length){for(const x of lastState.missingSeries)lines.push(x.start+' '+(x.startTime||'終日')+' '+x.title);}else if(r?.ok){lines.push('確定済みの月：'+(r.months.join('、')||'なし'));for(const e of r.entries)lines.push(e.start+' '+(e.startTime||'終日')+' '+e.title);}if(lastState?.session){lines.push('現在の月：'+lastState.month+'／確認済み '+lastState.session.days.length+'日');lines.push('未収集日：'+(lastState.session.pending.join('、')||'なし'));for(const e of lastState.session.entries)lines.push(e.date+' '+(e.startTime||'終日')+' '+e.title);}list.textContent=lines.join('\n');list.hidden=false;review.textContent='一覧を閉じる';});bind(save,async()=>{const r=await flow.save();if(r.ok){manualNote='';if(lastState)show(lastState);download(r.data,'yahoo-calendar-migration.ics','text/calendar;charset=utf-8');}});
 for(const [b,kind,name,mime] of [[verifiedButton,'verified','migration-verified.json','application/json'],[issuesButton,'issues','calendar-migration-issues.txt','text/plain;charset=utf-8'],[recoveryButton,'recovery','calendar-migration-progress.json','application/json']])bind(b,async()=>{const r=await flow.checkpoint(kind);if(r?.ok)download(r.data,name,mime);else warning.textContent=r?.error||'保存できません。';});bind(restoreButton,()=>restoreFile.click());restoreFile.addEventListener('change',async e=>{if(!e.isTrusted)return;const f=restoreFile.files?.[0];if(!f)return;try{if(f.size>10*1024*1024)throw Error('ファイルが大きすぎます。');const r=await flow.restore(JSON.parse(await f.text()));if(!r.ok)throw Error(r.error);manualNote='途中保存を読み込みました。前回の続きから作業できます。';}catch(err){manualNote=String(err.message||err);}finally{restoreFile.value='';if(lastState)show(lastState);}});bind(json,async()=>{const r=await flow.json();if(r?.ok)download(r.data,'migration-check.json','application/json');else warning.textContent=r?.error||'保存できません。';});
 bind(checkedButton,async()=>{if(confirm('確認できた予定だけを保存します。元設定や項目が不明な予定は除外し、未確認一覧で確認してください。Googleには最終ファイルを1回だけ読み込んでください。')){const r=await flow.savePartial('checked');if(r.ok)download(r.data,'yahoo-calendar-migration-checked.ics','text/calendar;charset=utf-8');}});
 bind(seriesPartial,async()=>{if(confirm('元の繰り返しルールを維持し、確認済みの変更・欠落日のみ反映します。欠落日は削除なのか未確認期間へ移動したのか判別できず、未確認の例外は引き継げません。承知して保存しますか？')){const r=await flow.savePartial('series');if(r.ok)download(r.data,'yahoo-calendar-migration-series-partial.ics','text/calendar;charset=utf-8');}});
 bind(partial,async()=>{if(confirm('繰り返し原本・不明な通知は引き継がず、確認済みの発生分を個別予定として保存します。よろしいですか？')){const r=await flow.savePartial('individual');if(r.ok)download(r.data,'yahoo-calendar-migration-individual.ics','text/calendar;charset=utf-8');}});bind(reset,async()=>{if(confirm('この月を再収集します。確定済みの予定は残り、原本の未取得項目だけを補完できます。'))await flow.reset();});
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 let timer=null;
 const handler=e=>{
  if(panel.isConnected===false){globalThis[key]?.cleanup();delete globalThis[key];return;}if(!e.isTrusted||panel.contains(e.target))return;
  if(manualDraft){const path=location.pathname,target=e.target;
   if(manualPhase==='open'&&/\/edit$/.test(path)&&target.closest?.('[data-testid="recurrence"]'))manualPhase='recurrence';
   else if(manualPhase==='custom'&&path==='/recurrence'&&target.closest?.('label,button,a,div')?.innerText?.trim()==='カスタム')manualPhase='custom-page';
   else if(manualPhase==='return'&&path.startsWith('/recurrence')&&(target.closest?.('[data-testid="back-button"]')||target.closest?.('button,a,[role="button"]')?.querySelector?.('[data-testid="back-button"]'))){}
   else{manualDraft=null;manualRule=null;manualPhase='';manualNote='設定画面の操作が変わったため原本確認を取り消しました。元の画面からやり直してください。';}
  }
  if(flow.busy||navigation||waiting){e.preventDefault();e.stopImmediatePropagation();return;}
  const h=header(),b=e.target?.closest?.('button'),arrows=h?[...h.parentElement.querySelectorAll('button')].filter(x=>x!==h):[];
  if(arrows.length===2&&arrows.includes(b)){if(!list.hidden){list.hidden=true;review.textContent='予定の確認一覧';}
   const beforeMonth=visibleMonth(),before=scanYahoo('plan');navigation=true;save.disabled=true;reset.disabled=true;recoveryButton.disabled=true;restoreButton.disabled=true;styleButtons();
   void (async()=>{try{
    let next=visibleMonth();for(let n=0;n<35&&next===beforeMonth;n++){await sleep(120);next=visibleMonth();}
    if(next!==beforeMonth&&next){const a=await stableCalendarPlan();navigation=false;await flow.navigate(await before,a,true);}
    else{navigation=false;await flow.navigate(await before,await before,true);}
   }catch(e){navigation=false;warning.hidden=false;warning.textContent='月移動を確認できません。'+String(e.message||e);}})();
   return;
  }
  const date=e.target?.closest?.('td.fc-daygrid-day[data-date]')?.dataset?.date;
  const cell=e.target?.closest?.('td.fc-daygrid-day[data-date]');const actualVisible=!!cell?.querySelector?.('.fc-daygrid-event,.fc-daygrid-more-link');if(!date||!flow.canCollect(date,actualVisible))return;if(!list.hidden){list.hidden=true;review.textContent='予定の確認一覧';}
  waiting=true;save.disabled=true;reset.disabled=true;recoveryButton.disabled=true;restoreButton.disabled=true;styleButtons();
  timer=setTimeout(()=>{waiting=false;void flow.collect(date);},650);
 };
 document.addEventListener('click',handler,true);
 const manualChange=e=>{if(e.isTrusted&&manualDraft&&location.pathname.startsWith('/recurrence')){manualDraft=null;manualRule=null;manualPhase='';manualNote='設定変更を検出したため原本確認を取り消しました。元の編集画面からやり直してください。';if(lastState)show(lastState);}};document.addEventListener('change',manualChange,true);
 observer=new MutationObserver(()=>{if(panel.isConnected===false){globalThis[key]?.cleanup();delete globalThis[key];return;}if(lastPath!==location.pathname){lastPath=location.pathname;if(lastState)show(lastState);}if(navigation)return;const m=visibleMonth();if(m&&flow.month&&m!==flow.month)flow.untrustedMove(m);});
 observer.observe(document.body,{childList:true,subtree:true,characterData:true});
 globalThis[key]={panel,cleanup(){clearTimeout(timer);observer?.disconnect();document.removeEventListener('click',handler,true);document.removeEventListener('change',manualChange,true);panel.remove()}};
 return {ok:true,month:plan.month};
}
if(typeof module!=='undefined')module.exports={createClickSession,stableCalendarPlan,removeDuplicateMigrationPanels};
