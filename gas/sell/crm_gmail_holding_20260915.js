/** Durable, bounded-retry holding store. IDs are never removed from the live queue before verified storage. */
var CRM_API_QUARANTINE_PREFIX_ = 'CRM_GMAIL_HOLD_V1_';
var CRM_API_QUARANTINE_MAX_BYTES_ = 2000;

function crmApiQuarantineError_(error) {
  var code = error && error.code != null ? String(error.code) : '';
  var message = String(error && error.message || error || '詳細不明');
  return ((code ? code + ': ' : '') + message).replace(/[\r\n\t]+/g, ' ').slice(0, 180);
}

function crmApiQuarantineMissing_(error) {
  var code = error && (error.code || error.statusCode || error.status || (error.details && error.details.code));
  return Number(code) === 404 || /\b404\b|requested entity was not found|message[^\n]*not found/i.test(String(error && error.message || error || ''));
}

function crmApiQuarantineRetryAt_(error, now) {
  if (!crmDeltaTime_(now)) throw new Error('保留メールの再試行時刻が不正です');
  return now + (crmApiQuarantineMissing_(error) ? 86400000 : 3600000);
}

function crmApiQuarantineFailure_(operation, error) {
  var failure = new Error('Gmail 保留ストアの' + operation + 'に失敗しました。未保存メールと保存位置を維持します。容量不足の場合は保留データの確認・退避が必要です。詳細: ' + crmApiQuarantineError_(error));
  failure.code = 'QUARANTINE_STORAGE';
  return failure;
}

function crmApiQuarantineValidate_(record, id, email) {
  if (!record || record.v !== 1 || record.email !== crmDeltaEmail_(email) ||
      !record.item || record.item.id !== crmDeltaId_(id) || record.item.status !== 'pending' ||
      !crmDeltaTime_(record.firstAt) || !crmDeltaTime_(record.updatedAt)) {
    throw new Error('保留メールの保存形式またはアカウントが不正です');
  }
  // Reuse the queue's provider, ID, retry time, and error validation for one isolated record.
  crmDeltaSerialize_({ v: 1, email: record.email, historyId: '', cursorAt: 0, bootstrap: null, queue: [record.item] });
  var text = JSON.stringify(record);
  if (crmDeltaUtf8Bytes_(text) > CRM_API_QUARANTINE_MAX_BYTES_) throw new Error('保留メール 1 件の保存容量を超えています');
  return text;
}

function crmApiQuarantineRead_(props, email) {
  var all, records = Object.create(null);
  try {
    all = props.getProperties();
    Object.keys(all).forEach(function(key) {
      if (key.indexOf(CRM_API_QUARANTINE_PREFIX_) !== 0) return;
      var id = key.slice(CRM_API_QUARANTINE_PREFIX_.length), record = JSON.parse(all[key]);
      crmApiQuarantineValidate_(record, id, email);
      records[id] = record;
    });
  } catch (error) { throw crmApiQuarantineFailure_('読取り', error); }
  return records;
}

/** Copy all affected IDs first; only after every write reads back exactly may the queue ACK publish. */
function crmApiQuarantinePark_(props, state, result, now) {
  crmDeltaSerialize_(state);
  if (!crmDeltaTime_(now) || !result || !Array.isArray(result.pendingIds)) throw new Error('保留メールの移設指定が不正です');
  var known = Object.create(null), selected = Object.create(null), ids = [], held = crmApiQuarantineRead_(props, state.email);
  state.queue.forEach(function(item) { known[item.id] = item; });
  result.pendingIds.forEach(function(id) {
    crmDeltaId_(id);
    if (!known[id]) throw new Error('保留対象に queue 外のメール ID があります');
    if (!selected[id]) { selected[id] = true; ids.push(id); }
  });
  if (!ids.length) return state;
  var records = ids.map(function(id) {
    var item = crmDeltaClone_(known[id]);
    item.status = 'pending';
    if (result.retryAt != null) item.retryAt = result.retryAt;
    if (result.error != null) item.error = crmApiQuarantineError_(result.error);
    var record = { v: 1, email: state.email, item: item, firstAt: held[id] ? held[id].firstAt : now, updatedAt: now };
    return { key: CRM_API_QUARANTINE_PREFIX_ + id, text: crmApiQuarantineValidate_(record, id, state.email) };
  });
  try {
    records.forEach(function(record) {
      props.setProperty(record.key, record.text);
      if (props.getProperty(record.key) !== record.text) throw new Error('保存内容の読戻しが一致しません');
    });
  } catch (error) { throw crmApiQuarantineFailure_('保存・検証', error); }
  // A failed / uncertain commit leaves either both copies or the durable holding copy.
  return crmDeltaCommit_(props, crmDeltaApplyResult_(state, { completedIds: ids }));
}

function crmApiQuarantineSpill_(props, state, now) {
  var ids = state.queue.filter(function(item) { return item.status === 'pending'; }).map(function(item) { return item.id; });
  return ids.length ? crmApiQuarantinePark_(props, state, { pendingIds: ids }, now) : state;
}

/** Discovery replay must not put already-durable held IDs back into the capacity-limited live queue. */
function crmApiQuarantineFilter_(props, state, entries) {
  if (!Array.isArray(entries)) throw new Error('メール探索結果の形式が不正です');
  var held = crmApiQuarantineRead_(props, state.email);
  return entries.filter(function(entry) {
    var id = typeof entry === 'string' ? entry : entry && entry.id;
    return !held[crmDeltaId_(id)];
  });
}

/** At most one due held item enters each run; keep its holding copy until explicit completion. */
function crmApiQuarantinePromote_(props, state, now, onlyProvider) {
  if (!crmDeltaTime_(now)) throw new Error('保留メールの再試行時刻が不正です');
  var held = crmApiQuarantineRead_(props, state.email), active = Object.create(null);
  state.queue.forEach(function(item) { active[item.id] = true; });
  var due = Object.keys(held).map(function(id) { return held[id]; }).filter(function(record) {
    var item = record.item;
    return !active[item.id] && (item.retryAt || 0) <= now &&
      (!onlyProvider || !item.provider || item.provider === onlyProvider || (onlyProvider === 'ieul' && item.provider === 'ops'));
  });
  due.sort(function(a, b) { return (a.item.retryAt || 0) - (b.item.retryAt || 0) || a.firstAt - b.firstAt || (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0); });
  if (!due.length || state.queue.length >= CRM_API_DISCOVERY_QUEUE_TARGET_) return state;
  var next;
  try { next = crmDeltaMerge_(state, [due[0].item]); }
  catch (error) {
    // New messages own the available live-queue budget; the held ID stays durable for the next run.
    if (/queue が満杯|queue の保存容量/.test(String(error.message || error))) return state;
    throw error;
  }
  return crmDeltaCommit_(props, next);
}

/** Explicit completed IDs only. ACK first, then remove the extra holding copy. Cleanup failure is visible. */
function crmApiQuarantineAck_(props, state, ids, result) {
  var held = crmApiQuarantineRead_(props, state.email);
  var next = crmDeltaCommit_(props, crmDeltaApplyResult_(state, { completedIds: ids }));
  ids.forEach(function(id) {
    if (!held[id]) return;
    try {
      var key = CRM_API_QUARANTINE_PREFIX_ + id;
      props.deleteProperty(key);
      if (props.getProperty(key) !== null) throw new Error('削除結果を確認できません');
    } catch (error) {
      // Completion was durable before this cleanup. Retained copies may replay through existing duplicate checks.
      result.errors.push('完了済みメールの保留コピーを削除できませんでした。重複防止を使って再確認します: ' + crmApiQuarantineError_(error));
    }
  });
  return next;
}

function crmApiQuarantineCount_(props, state) {
  var held = crmApiQuarantineRead_(props, state.email), pending = Object.create(null);
  Object.keys(held).forEach(function(id) { pending[id] = true; });
  state.queue.forEach(function(item) { if (item.status === 'pending') pending[item.id] = true; });
  return { pending: Object.keys(pending).length, quarantined: Object.keys(held).length };
}

/** Read-only monitor summary: only concretely saved 404 / not-found reasons count as notFound. */
function crmApiQuarantineSummary_(props, email, now) {
  if (!crmDeltaTime_(now)) throw new Error('保留メール集計の時刻が不正です');
  var held = crmApiQuarantineRead_(props, email), summary = { total: 0, notFound: 0, other: 0, due: 0, nextRetry: 0 };
  Object.keys(held).forEach(function(id) {
    var item = held[id].item, retryAt = item.retryAt || 0;
    summary.total++;
    if (crmApiQuarantineMissing_(item.error)) summary.notFound++; else summary.other++;
    if (retryAt <= now) summary.due++;
    if (summary.total === 1 || retryAt < summary.nextRetry) summary.nextRetry = retryAt;
  });
  return summary;
}

if (typeof module !== 'undefined' && module.exports) module.exports = {
  crmApiQuarantineError_: crmApiQuarantineError_, crmApiQuarantineRetryAt_: crmApiQuarantineRetryAt_, crmApiQuarantineRead_: crmApiQuarantineRead_,
  crmApiQuarantinePark_: crmApiQuarantinePark_, crmApiQuarantineSpill_: crmApiQuarantineSpill_,
  crmApiQuarantineFilter_: crmApiQuarantineFilter_, crmApiQuarantinePromote_: crmApiQuarantinePromote_,
  crmApiQuarantineAck_: crmApiQuarantineAck_, crmApiQuarantineCount_: crmApiQuarantineCount_, crmApiQuarantineSummary_: crmApiQuarantineSummary_
};

/** Show fresh-mail progress separately from retained unavailable/unparsed mail. */
function crmImportHoldingMonitor20260915_(props, now, states) {
  var state = crmDeltaRead_(props);
  if (!state) return null;
  var held = crmApiQuarantineRead_(props, state.email), count = Object.keys(held).length;
  if (!count) return null;
  var activeEmpty = !state.bootstrap && !state.historyPageToken && state.queue.length === 0;
  var healthyAttempt = Array.isArray(states) && states.length === 2 && states.every(function(s){
    return (s.phase === 'pending' || s.phase === 'ok') && Number(s.attempt) >= state.cursorAt && now - Number(s.attempt) >= 0 && now - Number(s.attempt) <= 1800000;
  });
  var freshChecked = activeEmpty && healthyAttempt && state.cursorAt > 0 && now >= state.cursorAt && now - state.cursorAt <= 1800000;
  return {count:count, cursorAt:state.cursorAt, freshChecked:freshChecked};
}

if (typeof module !== 'undefined' && module.exports) module.exports = {crmImportHoldingMonitor20260915_:crmImportHoldingMonitor20260915_};

/** Bounded operator catch-up. The established importer owns its lock and all writes. */
function crmCatchUpJst20260915_(value) {
  var at = Number(value);
  if (!isFinite(at) || at <= 0) return null;
  try { return new Date(at + 9 * 3600000).toISOString().replace(/Z$/, '+09:00'); }
  catch (_) { return null; }
}

function crmCatchUpCount20260915_(value) {
  var count = Number(value);
  return isFinite(count) && count >= 0 ? Math.floor(count) : null;
}

function crmCatchUpPhase20260915_(value) {
  return /^(ok|pending|paging|running|cooldown|busy|error)$/.test(String(value)) ? String(value) : 'unknown';
}

function crmCatchUpWorkbook20260915_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss || ss.getId() !== '1QViYETaeMldtVWSKTqctnHVsrPv1noguiSF2B7DHcRY') throw new Error('対象台帳が異なります');
  return ss;
}

function crmCatchUpState20260915_(props) {
  var state = crmDeltaRead_(props);
  if (!state || state.email !== 'housedo.toujinishi@gmail.com') throw new Error('対象アカウントの差分保存状態を確認できません');
  return state;
}

/** Internal equality only: IDs and continuation tokens never enter logs or reports. */
function crmCatchUpProgress20260915_(state) {
  return JSON.stringify({
    historyId: state.historyId, cursorAt: state.cursorAt,
    bootstrap: state.bootstrap || null, historyPageToken: state.historyPageToken || null,
    queue: state.queue
  });
}

function crmCatchUpSummary20260915_(state) {
  return {
    activeQueue: state.queue.length,
    cursorAtJst: crmCatchUpJst20260915_(state.cursorAt),
    hasPage: !!state.historyPageToken, hasBoot: !!state.bootstrap
  };
}

function crmCatchUpImport20260915() {
  crmCatchUpWorkbook20260915_();
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('CRM_GMAIL_DELTA_BACKUP_20260915')) throw new Error('復旧前バックアップを確認できません');
  var profile = Gmail.Users.getProfile('me');
  if (!profile || profile.emailAddress !== 'housedo.toujinishi@gmail.com') throw new Error('対象アカウントが異なります');
  crmCatchUpState20260915_(props);
  var started = Date.now(), report = {complete:false, stopReason:'max_runs', runs:0, added:0, skipped:0, steps:[]};
  for (var i = 0; i < 6; i++) {
    if (Date.now() - started >= 60000) { report.stopReason='time_limit'; break; }
    var before;
    try { before = crmCatchUpState20260915_(props); }
    catch (_) { report.stopReason='state_error'; break; }
    // Check again after the state read, immediately before starting another importer run.
    if (Date.now() - started >= 60000) { report.stopReason='time_limit'; break; }
    var result, runFailed = false;
    try { result = crmGmailApiRunNow(); }
    catch (_) { runFailed = true; }
    report.runs++;
    var after;
    try { after = crmCatchUpState20260915_(props); }
    catch (_) { report.stopReason='state_error'; break; }
    var summary = crmCatchUpSummary20260915_(after);
    var phase = crmCatchUpPhase20260915_(result && result.phase);
    var errors = result && result.errors;
    var hasErrors = !!(errors && (!Array.isArray(errors) || errors.length));
    var progressed = crmCatchUpProgress20260915_(before) !== crmCatchUpProgress20260915_(after);
    report.steps.push({run:report.runs, phase:runFailed?'error':phase, beforeQueue:before.queue.length,
      activeQueue:summary.activeQueue, cursorAtJst:summary.cursorAtJst,
      hasPage:summary.hasPage, hasBoot:summary.hasBoot, progressed:progressed});
    report.added += crmCatchUpCount20260915_(result && result.added) || 0;
    report.skipped += crmCatchUpCount20260915_(result && result.skipped) || 0;
    if (runFailed || !result || phase === 'error' || phase === 'unknown' || hasErrors) { report.stopReason='run_error'; break; }
    if (phase === 'cooldown' || phase === 'busy') { report.stopReason=phase; break; }
    if (after.queue.length === 0 && !after.bootstrap && !after.historyPageToken) {
      report.complete=true; report.stopReason='caught_up'; break;
    }
    if (!progressed) { report.stopReason='no_progress'; break; }
  }
  report.elapsedMs = Math.max(0, Date.now() - started);
  Logger.log(JSON.stringify(report));
  return report;
}

function crmCatchUpReadReport20260915_(props, key) {
  var raw = props.getProperty(key);
  if (!raw) return null;
  try { return JSON.parse(raw); }
  catch (_) { return {invalid:true}; }
}

/** Read-only, whitelisted status. Never log raw property blobs, tokens, IDs, or email content. */
function crmImportStatus20260915() {
  crmCatchUpWorkbook20260915_();
  var props = PropertiesService.getScriptProperties(), state = crmCatchUpState20260915_(props);
  var summary = crmCatchUpSummary20260915_(state);
  var holding = crmApiQuarantineSummary_(props, state.email, Date.now());
  summary.holding = {total:crmCatchUpCount20260915_(holding.total), notFound:crmCatchUpCount20260915_(holding.notFound),
    other:crmCatchUpCount20260915_(holding.other), due:crmCatchUpCount20260915_(holding.due), nextRetryJst:crmCatchUpJst20260915_(holding.nextRetry)};
  var last = crmCatchUpReadReport20260915_(props, 'CRM_GMAIL_API_LAST_RUN');
  summary.lastRun = !last ? null : last.invalid ? {invalid:true} : {
    atJst:crmCatchUpJst20260915_(last.at), phase:crmCatchUpPhase20260915_(last.phase),
    added:crmCatchUpCount20260915_(last.added), pending:crmCatchUpCount20260915_(last.pending),
    queue:crmCatchUpCount20260915_(last.queue), quarantined:crmCatchUpCount20260915_(last.quarantined)
  };
  var recovery = crmCatchUpReadReport20260915_(props, 'CRM_RECOVERY_20260915');
  var recovered = recovery && recovery.report;
  summary.recovery = !recovery ? null : recovery.invalid ? {invalid:true} : {
    atJst:crmCatchUpJst20260915_(recovery.at), added:crmCatchUpCount20260915_(recovered && recovered.added),
    skipped:crmCatchUpCount20260915_(recovered && recovered.skipped),
    verifiedReactions: recovered && recovered.rowsVerified ? Object.keys(recovered.rowsVerified).filter(function(id) {
      return (id === '5002471' || id === '5005312') && recovered.rowsVerified[id] === 1;
    }).length : 0,
    errorCount:recovered && Array.isArray(recovered.errors) ? recovered.errors.length : null,
    viewsPending:!!(recovered && recovered.viewsPending)
  };
  Logger.log(JSON.stringify(summary));
  return summary;
}

if (typeof module !== 'undefined' && module.exports) module.exports = {
  crmCatchUpImport20260915:crmCatchUpImport20260915, crmImportStatus20260915:crmImportStatus20260915,
  crmCatchUpProgress20260915_:crmCatchUpProgress20260915_, crmCatchUpJst20260915_:crmCatchUpJst20260915_
};

function crmHoldingDiagnosis20261025() {
 crmCatchUpWorkbook20260915_(); var props=PropertiesService.getScriptProperties(),state=crmCatchUpState20260915_(props),held=crmApiQuarantineRead_(props,state.email);
 var report={total:0,providers:{},errors:{},firstAt:'',lastAt:'',due:0,queue:state.queue.length};
 var first=Infinity,last=0;
 Object.keys(held).forEach(function(id){var r=held[id],q=r.item,p=q.provider||'未判定',e=q.error||'理由なし';report.total++;report.providers[p]=(report.providers[p]||0)+1;report.errors[e]=(report.errors[e]||0)+1;if((q.retryAt||0)<=Date.now())report.due++; first=Math.min(first,r.firstAt);last=Math.max(last,r.firstAt);});
 report.firstAt=crmCatchUpJst20260915_(first);report.lastAt=crmCatchUpJst20260915_(last);Logger.log(JSON.stringify(report));return report;
}

var CRM_HOLD_AUDIT_20261025_='99_保留メール再確認_20261025';
function crmHoldingAuditInit20261025() {
 var ss=crmCatchUpWorkbook20260915_(),props=PropertiesService.getScriptProperties();crmApiAccount_({profile:0});
 var lock=LockService.getScriptLock();if(!lock.tryLock(0))throw new Error('取り込み実行中');
 try{if(ss.getSheetByName(CRM_HOLD_AUDIT_20261025_))throw new Error('再確認表は既にあります。初期化せず続きを実行してください');
 var state=crmCatchUpState20260915_(props),held=crmApiQuarantineRead_(props,state.email),ids=Object.keys(held).sort();
 var sh=ss.insertSheet(CRM_HOLD_AUDIT_20261025_);sh.getRange(1,1,1,8).setValues([['GmailメッセージID','保留レコード退避','初回保留日時','再確認結果','判定媒体','確認日時','詳細','取り込み状態']]);
 if(ids.length)sh.getRange(2,1,ids.length,3).setValues(ids.map(function(id){return [id,JSON.stringify(held[id]),new Date(held[id].firstAt)];}));
 SpreadsheetApp.flush();var saved=sh.getRange(2,1,ids.length,2).getValues();if(saved.some(function(r,i){return r[0]!==ids[i]||r[1]!==JSON.stringify(held[ids[i]]);}))throw new Error('退避の検証失敗');
 sh.setFrozenRows(1);sh.getRange(1,1,1,8).setFontWeight('bold').setBackground('#d9ead3');sh.getRange(2,3,Math.max(1,ids.length),1).setNumberFormat('yyyy/mm/dd hh:mm');sh.setColumnWidth(4,180);sh.setColumnWidth(7,350);sh.hideSheet();
 Logger.log(JSON.stringify({backedUp:ids.length,liveHoldUnchanged:Object.keys(crmApiQuarantineRead_(props,state.email)).length===ids.length}));
 }finally{lock.releaseLock();}
}
function crmHoldingAuditNext20261025() {
 var ss=crmCatchUpWorkbook20260915_(),props=PropertiesService.getScriptProperties();crmApiAccount_({profile:0});
 var retry=Number(props.getProperty('CRM_HOLD_AUDIT_RETRY_AT_20261025')||0);if(retry>Date.now())throw new Error('Gmail API再試行待機中');
 var sh=ss.getSheetByName(CRM_HOLD_AUDIT_20261025_);if(!sh)throw new Error('退避表がありません');
 var rows=sh.getRange(2,1,sh.getLastRow()-1,8).getValues(),start=Date.now(),count=0,stats={};
 for(var i=0;i<rows.length&&count<100&&Date.now()-start<45000;i++){
 if(rows[i][3] && !(rows[i][3]==='要確認' && /quota|割り当て|上限/i.test(String(rows[i][6]))))continue;var status='',provider='',detail='';
 try{var r=Gmail.Users.Messages.get('me',String(rows[i][0]),{format:'metadata',metadataHeaders:['From','Subject','Message-ID']});
 if(!r||r.id!==String(rows[i][0]))throw new Error('取得ID不一致');provider=crmApiRoute_(r,{list:0});status=provider==='other'?'対象外メール':'取得可能';
 }catch(e){if(crmApiQuarantineMissing_(e)){status='再照合でも参照不可';detail=crmApiQuarantineError_(e);}
 else {var kind=crmApiErrorKind_(e);if(kind==='quota'||/quota|units per minute/i.test(String(e.message||e))){props.setProperty('CRM_HOLD_AUDIT_RETRY_AT_20261025',String(Date.now()+65000));Logger.log(JSON.stringify({processed:count,stop:'quota',errors:stats}));return;}
 if(kind==='auth')throw e;status='要確認';detail=crmApiQuarantineError_(e);}}
 sh.getRange(i+2,4,1,4).setValues([[status,provider,new Date(),detail]]);count++;stats[status]=(stats[status]||0)+1;
 }
 SpreadsheetApp.flush();var all=sh.getRange(2,4,rows.length,1).getValues(),done=all.filter(function(r){return !!r[0];}).length;
 Logger.log(JSON.stringify({processed:count,done:done,total:rows.length,remaining:rows.length-done,batch:stats}));
}
function crmHoldingAuditReport20261025() {
 var ss=crmCatchUpWorkbook20260915_(),sh=ss.getSheetByName(CRM_HOLD_AUDIT_20261025_),rows=sh.getRange(2,1,sh.getLastRow()-1,8).getValues(),stats={},providers={};
 rows.forEach(function(r){var k=r[3]||'未確認';stats[k]=(stats[k]||0)+1;if(r[4])providers[r[4]]=(providers[r[4]]||0)+1;});
 Logger.log(JSON.stringify({total:rows.length,results:stats,providers:providers}));
}

var CRM_RECOVER_SCAN_20261025_='99_反響再探索_20261025';
function crmHoldingRecoverySearch20261025() {
 var ss=crmCatchUpWorkbook20260915_(),props=PropertiesService.getScriptProperties();crmApiAccount_({profile:0});
 var lock=LockService.getScriptLock();if(!lock.tryLock(0))throw new Error('取り込み実行中');
 try{var sh=ss.getSheetByName(CRM_RECOVER_SCAN_20261025_);if(!sh){sh=ss.insertSheet(CRM_RECOVER_SCAN_20261025_);sh.getRange(1,1,1,4).setValues([['GmailメッセージID','探索時状態','判定媒体','処理結果']]);sh.setFrozenRows(1);sh.hideSheet();}
 var seen={},known=crmApiKnown_(ss).leads;
 ['ieul','ouchi','yeay'].forEach(function(p){Object.assign(known,crmKnownMessages_(p));});
 if(sh.getLastRow()>1)sh.getRange(2,1,sh.getLastRow()-1,1).getValues().forEach(function(r){seen[r[0]]=true;});
 var providers=['ieul','ouchi','yeay'],index=Number(props.getProperty('CRM_HOLD_SCAN_INDEX_20261025')||0);if(index>=providers.length){Logger.log('探索完了');return;}var provider=providers[index],query=crmImportConfig_(provider).query+' after:2026/08/15';
 var token=props.getProperty('CRM_HOLD_SCAN_TOKEN_20261025')||'',options={q:query,maxResults:500};if(token)options.pageToken=token;
 var list=Gmail.Users.Messages.list('me',options),rows=[];
 (list.messages||[]).forEach(function(m){if(!seen[m.id])rows.push([m.id,known[m.id]?'取込済み':'未照合',provider,'']);});
 if(rows.length)sh.getRange(sh.getLastRow()+1,1,rows.length,4).setValues(rows);
 SpreadsheetApp.flush();if(list.nextPageToken)props.setProperty('CRM_HOLD_SCAN_TOKEN_20261025',list.nextPageToken);else {props.deleteProperty('CRM_HOLD_SCAN_TOKEN_20261025');props.setProperty('CRM_HOLD_SCAN_INDEX_20261025',String(index+1));}
 var all=sh.getLastRow()>1?sh.getRange(2,2,sh.getLastRow()-1,1).getValues():[];Logger.log(JSON.stringify({provider:provider,pageCount:(list.messages||[]).length,providerIndex:index,scanned:all.length,known:all.filter(function(r){return r[0]==='取込済み';}).length,unmatched:all.filter(function(r){return r[0]==='未照合';}).length,hasNext:!!list.nextPageToken}));
 }finally{lock.releaseLock();}
}
function crmHoldingRecoveryQueue20261025() {
 var ss=crmCatchUpWorkbook20260915_(),props=PropertiesService.getScriptProperties();crmApiAccount_({profile:0});var lock=LockService.getScriptLock();if(!lock.tryLock(0))throw new Error('取り込み実行中');
 try{var sh=ss.getSheetByName(CRM_RECOVER_SCAN_20261025_),rows=sh.getRange(2,1,sh.getLastRow()-1,4).getValues(),state=crmCatchUpState20260915_(props),items=[],updates=[];
 for(var i=0;i<rows.length&&items.length<16;i++){if(rows[i][1]!=='未照合')continue;
 var r=Gmail.Users.Messages.get('me',String(rows[i][0]),{format:'metadata',metadataHeaders:['From','Subject','Message-ID']}),provider=crmApiRoute_(r,{list:0});
 if(provider==='other'||provider==='ops'){sh.getRange(i+2,2,1,3).setValues([['対象外',provider,'顧客依頼対象外']]);continue;}
 items.push({id:String(rows[i][0]),provider:provider});updates.push({row:i+2,provider:provider});}
 if(state.queue.length+items.length>80)throw new Error('既存キュー処理後に再実行してください');
 var next=crmDeltaCommit_(props,crmDeltaMerge_(state,items,{}));updates.forEach(function(u){sh.getRange(u.row,2,1,3).setValues([['取り込み待ち',u.provider,'既存の重複判定を使用']]);});
 Logger.log(JSON.stringify({queued:items.length,queue:next.queue.length,historyPreserved:state.historyId===next.historyId,cursorPreserved:state.cursorAt===next.cursorAt}));
 }finally{lock.releaseLock();}
}
