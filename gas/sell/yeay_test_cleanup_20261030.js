/* 2026-10-30 イエイの誤取込テストデータを限定整理 */
function yeayTestCleanupTargets20261030_(){
  var ss=SpreadsheetApp.getActiveSpreadsheet();
  var sh=ss.getSheetByName('01_顧客ステータス管理');
  var log=ss.getSheetByName('06_対応ログ');
  var audit=ss.getSheetByName('99_イエイ新規反響取込ログ_一時');
  if(!sh||!log||!audit) throw new Error('必要なシートが見つかりません');
  var targetReaction='YEAY-1a17ad9657d6df88';
  var values=sh.getDataRange().getValues();
  var found=[];
  for(var i=1;i<values.length;i++){
    var r=values[i];
    if(String(r[30]||'')===targetReaction) found.push({row:i+1,media:String(r[1]||''),address:String(r[5]||''),customerKey:String(r[31]||''),contactId:String(r[85]||'')});
  }
  if(found.length!==1) throw new Error('対象顧客行が1件ではありません: '+found.length);
  var t=found[0];
  if(t.media!=='イエイ'||t.address.indexOf('テスト')<0||!t.customerKey||!t.contactId) throw new Error('対象顧客の安全条件が一致しません');
  var logRows=[];
  if(log.getLastRow()>1){
    var keys=log.getRange(2,15,log.getLastRow()-1,1).getValues();
    for(var j=0;j<keys.length;j++) if(String(keys[j][0]||'')===t.customerKey) logRows.push(j+2);
  }
  if(logRows.length!==2) throw new Error('対象対応ログが2件ではありません: '+logRows.length);
  return {ss:ss,sh:sh,log:log,audit:audit,customerRow:t.row,contactId:t.contactId,customerKey:t.customerKey,logRows:logRows};
}

function previewYeayTestCleanup20261030(){
  var t=yeayTestCleanupTargets20261030_();
  var result={customerRows:1,contactRows:1,sourceLogRows:t.logRows.length,auditRowsToAdd:1};
  Logger.log(JSON.stringify(result));
  return result;
}

function applyYeayTestCleanup20261030(){
  var lock=LockService.getScriptLock();
  if(!lock.tryLock(30000)) throw new Error('別処理が実行中です');
  try{
    var t=yeayTestCleanupTargets20261030_();
    try{ People.People.deleteContact(t.contactId); }
    catch(e){ if(!/404|not found/i.test(String(e))) throw e; }
    t.logRows.slice().sort(function(a,b){return b-a;}).forEach(function(row){t.log.deleteRow(row);});
    t.sh.deleteRow(t.customerRow);
    var summaryRow=0;
    var colA=t.audit.getRange(1,1,Math.max(t.audit.getLastRow(),1),1).getValues();
    for(var i=0;i<colA.length;i++) if(String(colA[i][0]||'')==='取込件数'){summaryRow=i+1;break;}
    var insertAt=summaryRow>0?summaryRow:Math.max(t.audit.getLastRow()+1,2);
    if(summaryRow>0)t.audit.insertRowBefore(summaryRow);
    t.audit.getRange(insertAt,1,1,7).setValues([[new Date(),'スキップ','YEAY-1a17ad9657d6df88','','','1a17ad9657d6df88','取込不可 テストメール除外（既存取込を取消）']]);
    var newLast=t.audit.getLastRow();
    var aVals=t.audit.getRange(1,1,newLast,1).getValues();
    for(var k=0;k<aVals.length;k++) if(String(aVals[k][0]||'')==='取込件数') t.audit.getRange(k+1,2,1,3).setValues([[0,'スキップ件数',2]]);
    SpreadsheetApp.flush();
    var result={deletedCustomerRows:1,deletedContacts:1,deletedSourceLogRows:t.logRows.length,skipCount:2};
    Logger.log(JSON.stringify(result));
    return result;
  }finally{lock.releaseLock();}
}
