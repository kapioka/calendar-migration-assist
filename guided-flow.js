/* User-controlled monthly progression. This controller never changes the Yahoo! view. */
function monthDistance(a,b){return (+b.slice(0,4)-+a.slice(0,4))*12+(+b.slice(5)-+a.slice(5));}
function samePlan(a,b){const sig=p=>JSON.stringify(p?.map(x=>[x.date,x.visibleEvent,x.minCount,x.unknownOverflow,x.visibleText]));return a?.month===b?.month&&sig(a?.plan)===sig(b?.plan);}
async function createGuidedFlow({scan,request,makeSession,status,uuid},initial){
 let active=null,busy=false,warning='',saved=false,readyToExport=false,lossyAvailable=false,seriesPartialAvailable=false,total=0,sessionStatus=null,displayMonth=initial.month,doneMonths=[],missingSeries=[],missingDates=[],checkedAvailable=false;
 function emit(){status({month:active?.plan.month||displayMonth,displayMonth,total,busy,warning,saved,lossyAvailable,seriesPartialAvailable,missingSeries:[...missingSeries],missingDates:[...missingDates],checkedAvailable,doneMonths:[...doneMonths],session:sessionStatus,canSave:!busy&&!saved&&(readyToExport&&!lossyAvailable||!!active&&!warning&&!sessionStatus?.busy&&!sessionStatus?.error&&!sessionStatus?.pending.length&&(total+(sessionStatus?.count||0)>0))});}
 async function begin(plan){
  if(plan.error)throw Error(plan.error);
  const id=uuid(),r=await request({type:'migrationBegin',sessionId:id,month:plan.month,plan:plan.plan});
  if(!r?.ok)throw Error(r?.error||'開始できません。');
  total=r.count;const session=makeSession(scan,s=>{sessionStatus=s;emit()},{...plan,extraDates:r.expectedDates||[]});
  active={plan,id,session};displayMonth=plan.month;warning='';emit();
 }
 async function finalize(before){
  if(!active||!samePlan(active.plan,before))throw Error('月の予定表示が変わりました。対象月をリセットしてから収集してください。');
  const result=active.session.result();
  if(result.manual.length)throw Error('未収集日：'+result.manual.map(d=>d.slice(-2)+'日').join('、')+'。元の月に戻って収集してください。');
  const r=await request({type:'migrationFinalize',sessionId:active.id,result});
  if(!r?.ok)throw Error(r?.error||'確定できません。');
  total=r.count;if(!doneMonths.includes(active.plan.month))doneMonths.push(active.plan.month);active=null;sessionStatus=null;emit();
 }
 if(initial.restored){const r=initial.restored;total=r.count;doneMonths=[...r.months];missingSeries=r.items||[];if(r.draft){const session=makeSession(scan,s=>{sessionStatus=s;emit();},{...initial,restoredDraft:r.draft,extraDates:r.expectedDates||[]});active={plan:initial,id:initial.sessionId,session};}else readyToExport=true;emit();}else if(initial.resume){total=initial.resume.count;doneMonths=[...initial.resume.months];readyToExport=true;missingSeries=initial.resume.items||[];emit();}else await begin(initial);
 return {
  get busy(){return busy||!!active?.session.busy},
  get month(){return active?.plan.month}, canCollect(date,actualVisible=false){if(!active)return !busy&&!saved&&readyToExport&&missingDates.includes(date);return !!active&&!warning&&!saved&&date.startsWith(active.plan.month+'-')&&(active.plan.plan.some(x=>x.date===date&&x.visibleEvent)||sessionStatus?.extraDates?.includes(date)||!sessionStatus?.days.length&&actualVisible)}, untrustedMove(month){if(!saved&&active&&month!==active.plan.month&&displayMonth!==month){displayMonth=month;warning='月は矢印で1か月ずつ移動してください。'+active.plan.month+' に戻るまで収集を停止します。';emit();}},
  async collect(date){
   if(!active&&readyToExport&&!busy&&!saved&&missingDates.includes(date)){
    busy=true;emit();try{const result=await scan('day',date);if(result.error)throw Error(result.error);const r=await request({type:'migrationRepairDay',date,result});if(!r?.ok)throw Error(r?.error||'追加確認に失敗しました。');total=r.count;missingDates=r.repairDates||[];warning='';lossyAvailable=false;seriesPartialAvailable=false;checkedAvailable=false;
    }catch(e){warning=String(e.message||e);}finally{busy=false;emit();}return;
   }
   if(busy||warning||!active||saved||!date.startsWith(active.plan.month+'-'))return;
   // A newly displayed month may still be rendering. Only before the first
   // collected day may we re-check and refresh the empty local session.
   // No collected or finalized event is discarded or reclassified.
   if(!sessionStatus?.days.length&&!sessionStatus?.error){
    busy=true;emit();
    try{
     const current=await scan('stable-plan');if(current.error)throw Error(current.error);
     if(current.month!==active.plan.month)throw Error('表示月が違います。元の月へ戻ってください。');
     if(!samePlan(active.plan,current)){
      const cancelled=await request({type:'migrationCancel',sessionId:active.id});
      if(!cancelled?.ok)throw Error(cancelled?.error||'月の再確認ができません。');
      active=null;sessionStatus=null;await begin(current);
     }
    }catch(e){warning=String(e.message||e);}
    finally{busy=false;emit();}
   }
   if(warning||!active||!(active.plan.plan.some(x=>x.date===date&&x.visibleEvent)||sessionStatus?.extraDates?.includes(date)))return;
   await active.session.collect(date);
  },
  async navigate(before,after,trusted){
   if(!trusted||busy||saved)return;if(!active){displayMonth=after.month||displayMonth;if(!after.error&&readyToExport&&!lossyAvailable&&!missingSeries.length&&!missingDates.length&&doneMonths.includes(before?.month)&&!doneMonths.includes(after.month)&&Math.abs(monthDistance(before.month,after.month))===1){busy=true;try{readyToExport=false;await begin(after);}catch(e){readyToExport=true;warning=String(e.message||e);}finally{busy=false;emit();}}else emit();return;}
   displayMonth=after.month||displayMonth;busy=true;emit();
   try{
    if(after.error)throw Error(after.error);
    if(after.month===active.plan.month){if(!samePlan(active.plan,after))throw Error('元の月の予定が変わりました。この月だけリセットしてください。');warning='';return;}
    if(before?.month!==active.plan.month)throw Error('収集途中の '+active.plan.month+' に戻ってください。移動先は未収集です。');
    if(Math.abs(monthDistance(active.plan.month,after.month))!==1)throw Error('複数月を飛ばしました。未収集の月があるため '+active.plan.month+' に戻り、1月ずつ移動してください。');
    await finalize(before);
    await begin(after);
   }catch(e){warning=String(e.message||e);}
   finally{busy=false;emit();}
  },
  async save(){
   if(busy||saved||lossyAvailable||(!readyToExport&&(warning||!active||sessionStatus?.pending.length||sessionStatus?.error||!total&&!sessionStatus?.count)))return {error:'収集未完了または保存済みです。'};
   busy=true;emit();
   try{
    if(!readyToExport){const current=await scan('plan');if(current.error)throw Error(current.error);await finalize(current);readyToExport=true;}
    // Source is confirmed first; export is local, and refuses any unresolved month.
    const r=await request({type:'migrationExport',kind:'ics'});
    if(!r?.ok){lossyAvailable=!!r?.lossyAvailable;seriesPartialAvailable=!!r?.seriesPartialAvailable;missingSeries=r?.missingSeries||[];missingDates=r?.repairDates||[];checkedAvailable=!!r?.checkedAvailable;throw Error(r?.error||'移行ファイルを保存できません。');}
    saved=true;missingSeries=[];warning='';return {ok:true,data:r.data};
   }catch(e){warning=String(e.message||e);return {error:warning};}
   finally{busy=false;emit();}
  },
  async registerSource(source){if(busy||saved||active||!readyToExport)return {error:'原本の確認は移行ファイル保存の確認後に行ってください。'};busy=true;emit();try{const r=await request({type:'migrationRegisterSource',source});if(!r?.ok)throw Error(r?.error||'原本を保存できません。');missingSeries=r.items||[];missingDates=r.repairDates||[];lossyAvailable=false;seriesPartialAvailable=false;checkedAvailable=false;warning='';return {ok:true};}catch(e){warning=String(e.message||e);return {error:warning};}finally{busy=false;emit();}},
  async savePartial(mode){
   if(busy||saved||!readyToExport||!lossyAvailable||(mode==='series'&&!seriesPartialAvailable)||(mode==='checked'&&!checkedAvailable))return {error:'不足項目の移行は確認されていません。'};
   busy=true;emit();
   try{const r=await request({type:'migrationExport',kind:mode==='series'?'ics-series-partial':mode==='checked'?'ics-checked':'ics-partial'});if(!r?.ok)throw Error(r?.error||'保存できません。');saved=true;warning='一部の元設定または例外範囲は未確認です。';return {ok:true,data:r.data};}catch(e){warning=String(e.message||e);return {error:warning};}finally{busy=false;emit();}
  },
  async reset(){
   if(busy||saved)return;
   busy=true;emit();
   try{
    const current=await scan('plan');if(current.error)throw Error(current.error);
    if(!active){readyToExport=false;lossyAvailable=false;seriesPartialAvailable=false;missingSeries=[];missingDates=[];checkedAvailable=false;await begin(current);return;}if(current.month!==active.plan.month)throw Error('先に '+active.plan.month+' に戻ってください。');
    const r=await request({type:'migrationCancel',sessionId:active.id});
    if(!r?.ok)throw Error(r?.error||'リセットできません。');
    active=null;sessionStatus=null;await begin(current);
   }catch(e){warning=String(e.message||e);}
   finally{busy=false;emit();}
  },
  async checkpoint(kind){try{if(kind==='recovery'&&active){return await request({type:'migrationExport',kind,sessionId:active.id,draft:active.session.draft()});}return await request({type:'migrationExport',kind});}catch(e){return {error:String(e.message||e)};}},async restore(data){if(busy||saved||total||sessionStatus?.days?.length)return {error:'空の状態でだけ復元できます。'};busy=true;emit();try{let view=null;if(data.draft){const p=await scan('plan');if(p.error)throw Error(p.error);view={...p,sessionId:uuid()};}const r=await request({type:'migrationRestore',data,view});if(!r?.ok)throw Error(r?.error||'復元できません。');active=null;sessionStatus=null;total=r.count;doneMonths=r.months;missingSeries=r.items;missingDates=[];checkedAvailable=false;readyToExport=!r.draft;lossyAvailable=false;seriesPartialAvailable=false;warning='';if(r.draft){const session=makeSession(scan,s=>{sessionStatus=s;emit();},{...view,extraDates:r.expectedDates||[],restoredDraft:r.draft});active={plan:view,id:view.sessionId,session};displayMonth=view.month;}return {ok:true};}catch(e){warning=String(e.message||e);return {error:warning};}finally{busy=false;emit();}},
  async review(){return request({type:'migrationSummary'});}, async json(){
   return request({type:'migrationExport',kind:'json'});
  },
 };
}
if(typeof module!=='undefined')module.exports={createGuidedFlow,monthDistance,samePlan};