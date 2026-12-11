/** Limited operational diagnostics. No customer data or Gmail mutation. */
function crmQueueDiagnostic20260915() {
  var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty('CRM_GMAIL_DELTA_V1');
  if (!raw) throw new Error('差分保存状態がありません');
  var state = JSON.parse(raw), profile = Gmail.Users.getProfile('me');
  if (profile.emailAddress !== 'housedo.toujinishi@gmail.com') throw new Error('対象アカウントが異なります');
  var summary = {queue: state.queue.length, bytes: crmDeltaUtf8Bytes_(raw), samples: []};
  state.queue.slice(0, 3).forEach(function(item, index) {
    var sample = {index: index, status: item.status, provider: item.provider || 'unknown'};
    try {
      var resource = Gmail.Users.Messages.get('me', item.id, {format:'metadata', metadataHeaders:['From','Subject','Message-ID']});
      sample.hasPayload = !!resource.payload;
      sample.headerNames = ((resource.payload || {}).headers || []).map(function(h){return h.name;});
      var metrics = {list:0};
      sample.route = crmApiRoute_(resource, metrics);
      sample.listCalls = metrics.list;
    } catch (e) {
      sample.errorName = String(e.name || 'Error');
      sample.errorCode = String(e.code || '');
      sample.error = String(e.message || e).replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/ig,'[email]').slice(0,500);
    }
    summary.samples.push(sample);
  });
  Logger.log(JSON.stringify(summary));
  return summary;
}

/** Snapshot only the importer state, without enumerating unrelated secrets. */
function crmBackupImportState20260915() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw new Error('取込実行中です');
  try {
    var props = PropertiesService.getScriptProperties();
    var source = props.getProperty('CRM_GMAIL_DELTA_V1');
    if (!source) throw new Error('差分保存状態がありません');
    var key = 'CRM_GMAIL_DELTA_BACKUP_20260915';
    if (!props.getProperty(key)) props.setProperty(key, source);
    var saved = props.getProperty(key);
    if (!saved) throw new Error('バックアップ保存を確認できません');
    var state = JSON.parse(saved);
    Logger.log(JSON.stringify({backupKey:key, queue:state.queue.length, bytes:crmDeltaUtf8Bytes_(saved)}));
  } finally {lock.releaseLock();}
}

/** Exact, user-approved missing reactions only. Existing importer owns duplicate checks. */
function crmRecoveryBatch20260915_(ss) {
  var profile = Gmail.Users.getProfile('me');
  if (profile.emailAddress !== 'housedo.toujinishi@gmail.com') throw new Error('対象アカウントが異なります');
  var expected = {'5002471':'乾善子', '5005312':'井上訓子'};
  var list = Gmail.Users.Messages.list('me', {
    q:'from:ieul-support@ieul.jp subject:"【イエウール】不動産査定依頼のお知らせ" {5002471 5005312}', maxResults:10
  });
  if (list.nextPageToken) throw new Error('照合対象が多すぎるため中断しました');
  if (!Array.isArray(list.messages) || list.messages.length !== 2) throw new Error('承認済み2件のメールと検索件数が一致しません');
  var sourceMessageIds = Object.create(null);
  var batch = list.messages.map(function(item) {
    if (!item || typeof item.id !== 'string' || !item.id || sourceMessageIds[item.id]) throw new Error('照合対象のメールIDが無効または重複しています');
    sourceMessageIds[item.id] = true;
    var message = crmApiWrapMessage_(Gmail.Users.Messages.get('me', item.id, {format:'full'}));
    if (message.getId() !== item.id) throw new Error('取得したメールIDが照合対象と一致しません');
    return {m:message, th:message.getThread()};
  });
  var parsed = collectIeulLeads_(ss, {apiMessages:batch, apiPreview:true}), seen = {}, seenMessageIds = Object.create(null);
  if (!parsed || !Array.isArray(parsed.leads) || parsed.leads.length !== 2) throw new Error('承認済み2件のメールをすべて解析できません');
  parsed.leads.forEach(function(lead) {
    if (!lead || typeof lead.mid !== 'string' || !sourceMessageIds[lead.mid] || seenMessageIds[lead.mid]) throw new Error('解析結果と照合対象のメールIDが一致しません');
    seenMessageIds[lead.mid] = true;
    if (!expected[lead.leadId] || expected[lead.leadId] !== String(lead.name).replace(/\s/g,'')) throw new Error('反響IDと氏名が承認済みの対象に一致しません');
    if (seen[lead.leadId]) throw new Error('同一反響IDの候補が複数あります');
    if (lead.kahi !== '取込可' && !(lead.kahi === '取込不可' && /重複/.test(lead.dup))) throw new Error('反響情報を安全に解析できません: ' + lead.leadId);
    if (!String(lead.addr || '').trim() || !String(lead.mail || '').trim() || !lead.telValid || !lead.receiptObj || !isFinite(lead.receiptObj.getTime())) throw new Error('顧客情報の必須項目を確認できません: ' + lead.leadId);
    seen[lead.leadId] = true;
  });
  if (Object.keys(seen).length !== 2) throw new Error('未反映2件のメールがそろっていません');
  return {batch:batch, parsed:parsed.leads};
}

function crmPreviewMissingLeads20260915() {
  var checked = crmRecoveryBatch20260915_(SpreadsheetApp.getActiveSpreadsheet());
  var report = checked.parsed.map(function(lead){return {reactionId:lead.leadId, status:lead.kahi, duplicate:lead.dup};});
  Logger.log(JSON.stringify({preview:true, customers:report}));
  return report;
}

function crmRecoverMissingLeads20260915() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw new Error('取込実行中です');
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss.getId() !== '1QViYETaeMldtVWSKTqctnHVsrPv1noguiSF2B7DHcRY') throw new Error('対象台帳が異なります');
    if (!PropertiesService.getScriptProperties().getProperty('CRM_GMAIL_DELTA_BACKUP_20260915')) throw new Error('復旧前バックアップを確認できません');
    var checked = crmRecoveryBatch20260915_(ss);
    var result = importNewLeadsFromGmail_({crmManaged:true, apiMessages:checked.batch});
    SpreadsheetApp.flush();
    var ledger = ss.getSheetByName(SHEET_STATUS), counts = {'5002471':0, '5005312':0};
    ledger.getRange(2,31,ledger.getLastRow()-1,1).getDisplayValues().forEach(function(row){if (Object.prototype.hasOwnProperty.call(counts, row[0])) counts[row[0]]++;});
    if (counts['5002471'] !== 1 || counts['5005312'] !== 1) throw new Error('反映件数を確認してください。保存処理は繰り返さないでください');
    var report = {added:result.added, skipped:result.skipped, rowsVerified:counts, errors:result.errors || [], viewsPending:false};
    try {refreshCustomerSelectorList_(); report.viewsPending = !crmRefreshViews_().ok;}
    catch (e) {report.viewsPending=true;}
    PropertiesService.getScriptProperties().setProperty('CRM_RECOVERY_20260915', JSON.stringify({at:Date.now(),report:report}));
    Logger.log(JSON.stringify(report));
    return report;
  } finally {lock.releaseLock();}
}

if (typeof module !== 'undefined' && module.exports) module.exports = {crmRecoveryBatch20260915_:crmRecoveryBatch20260915_, crmRecoverMissingLeads20260915:crmRecoverMissingLeads20260915};
