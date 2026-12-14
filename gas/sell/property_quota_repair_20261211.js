/** Script Properties 容量の読取専用診断。値はログへ出さない。 */
function propertyQuotaDiagnostic20261211() {
  var props=PropertiesService.getScriptProperties(), values=props.getProperties();
  var rows=Object.keys(values).map(function(key){var value=String(values[key]==null?'':values[key]);return {key:key,bytes:propertyQuotaUtf8Bytes20261211_(key)+propertyQuotaUtf8Bytes20261211_(value),valueBytes:propertyQuotaUtf8Bytes20261211_(value)};});
  rows.sort(function(a,b){return b.bytes-a.bytes||(a.key<b.key?-1:1);});
  var hold=rows.filter(function(row){return row.key.indexOf('CRM_GMAIL_HOLD_V1_')===0;});
  var result={propertyCount:rows.length,totalBytesApprox:rows.reduce(function(sum,row){return sum+row.bytes;},0),holdCount:hold.length,holdBytesApprox:hold.reduce(function(sum,row){return sum+row.bytes;},0),largest:rows.slice(0,30)};
  Logger.log(JSON.stringify(result)); return result;
}
function propertyQuotaHoldDiagnostic20261211(){
  var props=PropertiesService.getScriptProperties(), values=props.getProperties(), now=Date.now();
  var state=JSON.parse(values.CRM_GMAIL_DELTA_V1||'{"queue":[]}'), active={}; (state.queue||[]).forEach(function(x){active[x.id]=true;});
  var known=crmApiKnown_(SpreadsheetApp.getActiveSpreadsheet()), byProvider={}, byReason={}, knownCounts={both:0,leadOnly:0,opsOnly:0,unknown:0}, firstMin=0, updatedMax=0, due=0, future=0, activeOverlap=0;
  Object.keys(values).forEach(function(key){
    if(key.indexOf('CRM_GMAIL_HOLD_V1_')!==0)return;
    var id=key.slice('CRM_GMAIL_HOLD_V1_'.length), record=JSON.parse(values[key]), item=record.item||{}, provider=item.provider||'unclassified'; byProvider[provider]=(byProvider[provider]||0)+1;
    var error=String(item.error||''); var reason=/write_pending/.test(error)?'write_pending':/404|not found|見つかりません/i.test(error)?'not_found':/解析|parse/i.test(error)?'parse':/反映|reflect/i.test(error)?'reflect':error?'other_error':'no_error'; byReason[reason]=(byReason[reason]||0)+1;
    var lead=!!known.leads[id], ops=!!known.ops[id]; var k=lead?(ops?'both':'leadOnly'):(ops?'opsOnly':'unknown'); knownCounts[k]++;
    if(active[id])activeOverlap++; if((item.retryAt||0)<=now)due++;else future++; if(!firstMin||record.firstAt<firstMin)firstMin=record.firstAt;if(record.updatedAt>updatedMax)updatedMax=record.updatedAt;
  });
  var result={holdCount:Object.keys(values).filter(function(k){return k.indexOf('CRM_GMAIL_HOLD_V1_')===0;}).length,activeQueue:(state.queue||[]).length,activeOverlap:activeOverlap,due:due,future:future,byProvider:byProvider,byReason:byReason,known:knownCounts,firstAt:firstMin?new Date(firstMin).toISOString():null,lastUpdated:updatedMax?new Date(updatedMax).toISOString():null};
  Logger.log(JSON.stringify(result));return result;
}
function propertyQuotaUtf8Bytes20261211_(text){return Utilities.newBlob(String(text),'text/plain').getBytes().length;}

/** 2026-12-11: 承認済みの旧再試行記録のみを整理する。 */
function purgeOldMissingRetries20261211() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss.getId() !== '1QViYETaeMldtVWSKTqctnHVsrPv1noguiSF2B7DHcRY') throw new Error('対象台帳が異なります');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('自動取込が実行中です');
  try {
    var props = PropertiesService.getScriptProperties();
    var state = crmDeltaRead_(props);
    if (!state) throw new Error('取込状態を確認できません');
    var held = crmApiQuarantineRead_(props, state.email);
    var known = crmApiKnown_(ss);
    var active = new Set(state.queue.map(function(item) { return item.id; }));
    var cutoff = Date.parse('2026-12-10T06:42:33.508Z');
    var ids = Object.keys(held).filter(function(id) {
      var record = held[id];
      return record.updatedAt <= cutoff && !record.item.provider &&
        crmApiQuarantineMissing_(record.item.error) && !active.has(id) && !known.leads[id] && !known.ops[id];
    });
    if (ids.length !== 1689) throw new Error('承認済みの件数と不一致: ' + ids.length);
    var prefix = CRM_API_QUARANTINE_PREFIX_;
    var deleted = 0;
    try {
      ids.forEach(function(id) { props.deleteProperty(prefix + id); deleted++; });
    } finally {
      var after = props.getProperties();
      Logger.log(JSON.stringify({deleted:deleted, remainingTargets:ids.filter(function(id){return Object.prototype.hasOwnProperty.call(after,prefix+id);}).length, preservedQueue:crmDeltaRead_(props).queue.length}));
    }
  } finally { lock.releaseLock(); }
}
