/* CRM reliability 2026-09-09: display-only maintenance; never adds action logs. */
function crmCaptureScreen_(sh) {
  var cap = { key: String(sh.getRange('Z1').getValue() || ''), display: String(sh.getRange('B5').getValue() || ''), mail: [], generated: false };
  cap.mail = ['B23','B24','A27'].map(function(a){ return String(sh.getRange(a).getValue() || ''); });
  try {
    var rd = megReadPreviewSnapshotV6_({props:PropertiesService.getDocumentProperties()});
    if (rd.ok) {
      var s = rd.snapshot;
      cap.generated = s.customerKeyHash === megSha256Hex_(cap.key) &&
        s.toHash === megSha256Hex_(cap.mail[0]) && s.subjectHash === megSha256Hex_(cap.mail[1]) && s.bodyHash === megSha256Hex_(cap.mail[2]);
    }
  } catch (_) {}
  return cap;
}

function crmScreenSame_(sh, cap) {
  if (!cap) return false;
  const selected=sh.getRange('B1:Z5').getValues();
  return String(selected[0][24] || '') === cap.key && String(selected[4][0] || '') === cap.display;
}

function crmMailSame_(sh, cap) {
  return ['B23','B24','A27'].every(function(a,i){ return String(sh.getRange(a).getValue() || '') === cap.mail[i]; });
}

function crmMailWarning_(sh, message) {
  sh.getRange('K42').setValue(message).setWrap(true);
}

function crmEmailRestriction_(key) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_STATUS);
  var rows = sh.getRange(2,1,Math.max(1,sh.getLastRow()-1),32).getValues();
  var found = rows.filter(function(r){ return String(r[31] || '') === key; });
  if (found.length !== 1) return '顧客を一意に確認できません';
  return /メール不可|メール送信不可|メール拒否/.test(String(found[0][26] || '')) ? 'メール不可の連絡条件があります' : '';
}

function crmRefreshMailAfterSave_(sh, cap) {
  if (!crmScreenSame_(sh,cap)) return {ok:true,skipped:true};
  if (!cap.generated || !crmMailSame_(sh,cap)) {
    crmMailWarning_(sh,'文面は保持しました。最新状態での再生成は「追客操作 → 表示を最新に更新」');
    return {ok:true,preserved:true};
  }
  var r = handleCustomerSelectionV6_(cap.key, cap) || {};
  if (crmScreenSame_(sh,cap)) crmMailWarning_(sh,r.ok ? '最新の対応状況でメールを更新しました' : '現在の状態ではメール作成不可。連絡条件・査定状況をご確認ください');
  return r;
}

function crmMarkViewsDirty_() {
  PropertiesService.getDocumentProperties().setProperty('CRM_VIEWS_DIRTY',String(Date.now()));
}

function crmRefreshViews_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var p = PropertiesService.getDocumentProperties();
  var token = p.getProperty('CRM_VIEWS_DIRTY');
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(0)) return {ok:false,pending:true};
  try {
    const viewStarted=Date.now(), metrics={};
    let phaseStarted=Date.now();
    refreshTodaySalesInstructions_20260706();
    metrics.instructionsMs=Date.now()-phaseStarted;
    phaseStarted=Date.now();
    leRebuildTodayProgress_(ss);
    metrics.progressMs=Date.now()-phaseStarted;
    phaseStarted=Date.now();
    refreshCustomerSelectorList_(true);
    SpreadsheetApp.flush();
    metrics.selectorAndFlushMs=Date.now()-phaseStarted;
    metrics.totalMs=Date.now()-viewStarted;
    Logger.log('P03_VIEWS|'+JSON.stringify(metrics));
    if (token === p.getProperty('CRM_VIEWS_DIRTY')) p.deleteProperty('CRM_VIEWS_DIRTY');
    p.setProperty('CRM_VIEWS_LAST_OK',String(Date.now()));
    p.deleteProperty('CRM_VIEWS_ERROR');
    return {ok:true};
  } catch(e) {
    p.setProperty('CRM_VIEWS_ERROR','一覧の再更新が必要');
    return {ok:false,pending:true};
  } finally { lock.releaseLock(); }
}

function crmAfterAction_(cap, startedAt) {
  // handleAction_ already queued CRM_VIEWS_DIRTY. A separate timer refreshes lists.
  return [];
}

function crmRefreshCurrentScreen() {
  var ss=SpreadsheetApp.getActiveSpreadsheet(), sh=ss.getSheetByName(SHEET_ACTION);
  var cap={key:String(sh.getRange('Z1').getValue()||''),display:String(sh.getRange('B5').getValue()||'')};
  if(!cap.key || !crmScreenSame_(sh,cap))return;
  refreshHistoryForSelected_();
  refreshCustomerSelectorList_();
  crmMarkViewsDirty_();
  var result=crmRefreshViews_();
  crmUpdateImportMonitor_(ss);
  ss.toast('対応画面を更新しました。メールは「メール作成」メニューで生成できます。','表示更新',6);
  return {views:result};
}

function crmImportDisplayState_(state, now, until) {
  if (until>now) return '上限待機';
  if (state.phase==='error' || state.phase==='pending') return '要確認';
  if (state.phase==='paging') return '続きの取込待ち';
  if (state.phase==='running') return now-Number(state.attempt||0)>10*60000?'実行状態を要確認':'実行中';
  if (state.phase==='cooldown') return '再試行待ち';
  if (!state.success) return '成功記録なし';
  if (now-state.success>35*60000) return '更新遅延';
  return 'OK';
}

function crmLegacyImportState_(ss, provider) {
  var sh=ss.getSheetByName(AUTOIMPORT_LOG_SHEET), s={};
  if (!sh || sh.getLastRow()<2) return s;
  var n=Math.min(600,sh.getLastRow()-1), rows=sh.getRange(sh.getLastRow()-n+1,1,n,8).getValues();
  var kind=provider==='ieul'?'自動取込':'おうちクラベル自動取込';
  rows.forEach(function(r){
    if (r[1]!==kind) return;
    var dt=mrParseDate_(r[0]), time=dt?dt.getTime():0;
    if (r[6]) {s.attempt=time;s.phase='error';s.error=String(r[6]);}
    else if (typeof r[3]==='number') {s.attempt=time;s.success=time;s.phase='ok';s.added=r[3];s.error='';}
  });
  return s;
}

function crmUpdateImportMonitor_(ss) {
  ss=ss||SpreadsheetApp.getActiveSpreadsheet();
  var sh=ss.getSheetByName('00_操作盤'); if(!sh)return {ok:false};
  var p=PropertiesService.getScriptProperties(), now=Date.now();
  var apiMode=typeof crmApiEnabled_==='function' && crmApiEnabled_();
  var until=Number(p.getProperty(apiMode?'CRM_GMAIL_API_RETRY_AT':'AUTOIMPORT_GMAIL_QUOTA_BACKOFF_UNTIL')||0);
  var states=['ieul','ouchi'].map(function(k){
    var s;try{s=JSON.parse(p.getProperty('CRM_IMPORT_'+k.toUpperCase()+'_STATE')||'null');}catch(_){}
    return s||crmLegacyImportState_(ss,k);
  });
  var holdView=null;
  if(apiMode && typeof crmImportHoldingMonitor20260915_==='function'){try{holdView=crmImportHoldingMonitor20260915_(p,now,states);}catch(_){}}
  if(holdView && until>now)holdView.freshChecked=false;
  var statuses=states.map(function(s){return holdView && holdView.freshChecked && s.phase==='pending' ? '新着確認済・別保留' : crmImportDisplayState_(s,now,until);});
  var overall=until>now?'上限待機':(holdView && holdView.freshChecked?'新着確認済・別保留':(statuses.every(function(v){return v==='OK';})?'OK':'要確認'));
  var fmt=function(t){return t?Utilities.formatDate(new Date(Number(t)),'Asia/Tokyo','MM/dd HH:mm'):'記録なし';};
  sh.getRange('A15:C16').setValues([
    [apiMode?'■ 自動処理モニター（新着差分取込）':'■ 自動処理モニター（取込のたびに更新）','',''],
    ['Gmail取込 最終試行',fmt(Math.max(states[0].attempt||0,states[1].attempt||0)),overall]
  ]);
  sh.getRange('A16:C19').setWrap(true);
  sh.getRange('C16').setBackground(overall==='OK'?'#1f3a6e':(overall==='新着確認済・別保留'?'#8a5b00':'#a61c00')).setFontColor('#ffffff').setFontWeight('bold');
  var warns=[];
  if(overall!=='OK' && !(holdView && holdView.freshChecked))warns.push(until>now?'Gmail上限到達。新規0件とは判定していません。':'取込元別の状態を確認してください');
  if(holdView && holdView.count)warns.push('別保留 '+holdView.count+' 件（新規取込とは分けて再確認）／新着確認 '+fmt(holdView.cursorAt));
  if(PropertiesService.getDocumentProperties().getProperty('CRM_VIEWS_DIRTY'))warns.push('対応一覧の再更新待ち');
  var details=[['取込元','最終成功','最終試行','現在の状態'],
    ['イエウール',fmt(states[0].success),fmt(states[0].attempt),statuses[0]],
    ['おうちクラベル',fmt(states[1].success),fmt(states[1].attempt),statuses[1]],
    ['次回再試行',until>now?fmt(until):'通常15分間隔','取込・表示の警告',warns.join(' / ')||'なし'],
    ['一覧の更新',fmt(Number(PropertiesService.getDocumentProperties().getProperty('CRM_VIEWS_LAST_OK')||0)),PropertiesService.getDocumentProperties().getProperty('CRM_VIEWS_DIRTY')?'再更新待ち':'','']];
  sh.getRange('A24:D28').setValues(details).setWrap(true);
  sh.getRange('A24:D24').setBackground('#1f3a6e').setFontColor('#ffffff').setFontWeight('bold');
  sh.getRange('A25:D28').setFontColor('#222222').setFontWeight('normal');
  // A20:C20 belongs to the existing morning/unlinked-customer warnings.
  // Keep the new import warnings inside the monitor's own A24:D28 block.
  return {ok:true,status:overall};
}

function applyCrmReliability_20260909() {
  var ss=SpreadsheetApp.getActiveSpreadsheet(), sh=ss.getSheetByName(SHEET_ACTION);
  var before=crmCaptureScreen_(sh);
  var mail=crmRefreshMailAfterSave_(sh,before);
  refreshCustomerSelectorList_();
  crmMarkViewsDirty_();
  var views=crmRefreshViews_();
  var monitor=crmUpdateImportMonitor_(ss);
  Logger.log(JSON.stringify({mailUpdated:!!mail.ok && !mail.preserved && !mail.skipped,mailPreserved:!!mail.preserved,views:views,monitor:monitor,customerKeyUnchanged:String(sh.getRange('Z1').getValue()||'')===before.key}));
  return {mail:mail,views:views,monitor:monitor};
}

/** Gmail lead-import coordination. No mail sending or customer-screen mutation. */
function crmImportConfig_(provider) {
  if (provider === 'yeay') return { label: 'イエイ', days: 30, query: 'from:order@sell.yeay.jp subject:イエイからの査定依頼' };
  if (provider === 'ieul') return { label: 'イエウール', days: 14, query: 'from:ieul-support@ieul.jp subject:"【イエウール】不動産査定依頼のお知らせ"' };
  if (provider === 'ouchi') return { label: 'おうちクラベル', days: 30, query: 'subject:"査定依頼が届きました 【おうちクラベル】"' };
  throw new Error('未知の取込元: ' + provider);
}

function crmImportKey_(provider, suffix) {
  crmImportConfig_(provider);
  return 'CRM_IMPORT_' + provider.toUpperCase() + '_' + suffix;
}

function crmImportErrorText_(error) {
  if (error == null) return '';
  return String(error.message || error).slice(0, 2000);
}

function crmIsQuotaError_(error) {
  var text = crmImportErrorText_(error);
  return /gmail|gメール|メール/i.test(text) && /quota|too many times|limit|割り当て|割当|上限|制限|多すぎ/i.test(text);
}

function crmImportNumber_(value) {
  var result = Number(value);
  return isFinite(result) && result >= 0 ? result : 0;
}

function crmImportReadJson_(props, key, fallback) {
  var text = props.getProperty(key);
  if (!text) return fallback;
  try { return JSON.parse(text); }
  catch (error) { throw new Error('取込の保存状態が壊れています。管理者確認が必要です: ' + key); }
}

function crmImportDeferredIds_(previous, incoming) {
  if (!Array.isArray(previous) || !Array.isArray(incoming)) throw new Error('要確認メール ID の保存形式が不正です');
  var seen = Object.create(null), ids = [];
  previous.concat(incoming).forEach(function(id) {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error('要確認メール ID が不正です');
    if (!seen[id]) { seen[id] = true; ids.push(id); }
  });
  if (ids.length > 300) throw new Error('要確認メールが 300 件を超えました。検索完了時刻を維持しています。管理者確認が必要です');
  return ids;
}

function crmImportWriteWindow_(props, key, window) {
  var json = JSON.stringify(window);
  if (json.length > 8000) throw new Error('要確認メールの保存容量を超えました。検索完了時刻を維持しています。管理者確認が必要です');
  props.setProperty(key, json);
}

function crmKnownMessages_(provider) {
  var props = PropertiesService.getScriptProperties();
  var ids = crmImportReadJson_(props, crmImportKey_(provider, 'KNOWN'), []);
  var known = Object.create(null);
  if (!Array.isArray(ids)) throw new Error('既知メール ID の保存形式が不正です: ' + provider);
  ids.forEach(function(id) { if (typeof id === 'string') known[id] = true; });
  return known;
}

function crmRememberKnownMessages_(provider, ids) {
  var props = PropertiesService.getScriptProperties();
  var key = crmImportKey_(provider, 'KNOWN');
  var previous = crmImportReadJson_(props, key, []);
  if (!Array.isArray(previous)) throw new Error('既知メール ID の保存形式が不正です: ' + provider);
  var incoming = Array.isArray(ids) ? ids : Object.keys(ids || {});
  var all = previous.concat(incoming), seen = Object.create(null), retained = [];
  for (var index = all.length - 1; index >= 0 && retained.length < 300; index--) {
    var id = all[index];
    // Gmail IDs are ASCII; this also makes the property byte limit deterministic.
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id) || seen[id]) continue;
    seen[id] = true;
    retained.unshift(id);
  }
  while (JSON.stringify(retained).length > 8000) retained.shift();
  props.setProperty(key, JSON.stringify(retained));
  return retained.length;
}

function crmImportResultErrors_(result) {
  if (!result) return ['取込処理が結果を返しませんでした'];
  var errors = [];
  if (result.error) errors.push(crmImportErrorText_(result.error));
  var extra = result.errors || [];
  if (!Array.isArray(extra)) extra = [extra];
  extra.forEach(function(error) { if (error) errors.push(crmImportErrorText_(error)); });
  if (result.ok === false && !errors.length) errors.push('取込処理が失敗を返しました');
  return errors;
}

function crmImportLog_(manual, provider, result, error, memo) {
  if (typeof logAutoGmailImport_ !== 'function') return;
  try {
    logAutoGmailImport_({
      kind: manual ? '手動一括取込' : (provider === 'ouchi' ? 'おうちクラベル自動取込' : '自動取込'),
      interval: manual ? '手動' : '15分',
      added: result ? crmImportNumber_(result.added) : null,
      skipped: result ? crmImportNumber_(result.skipped) : null,
      error: error || '',
      memo: (provider ? crmImportConfig_(provider).label + ': ' : '') + (memo || '')
    });
  } catch (logError) {
    if (typeof Logger !== 'undefined') Logger.log('取込履歴の記録失敗: ' + crmImportErrorText_(logError));
  }
}

function crmImportSetBackoff_(props, now) {
  var count = Math.min(3, crmImportNumber_(props.getProperty('CRM_IMPORT_QUOTA_FAILURES')) + 1);
  var until = now + Math.min(240, 60 * Math.pow(2, count - 1)) * 60000;
  props.setProperty('CRM_IMPORT_QUOTA_FAILURES', String(count));
  props.setProperty('AUTOIMPORT_GMAIL_QUOTA_BACKOFF_UNTIL', String(until));
  return until;
}

function crmImportMarkCooldown_(props, provider, until, error) {
  var key = crmImportKey_(provider, 'STATE');
  var state = crmImportReadJson_(props, key, {});
  state.phase = 'cooldown';
  state.attempt = crmImportNumber_(state.attempt);
  state.success = crmImportNumber_(state.success);
  state.added = crmImportNumber_(state.added);
  state.error = error || state.error || 'Gmail の利用上限により取込を一時停止しています';
  state.nextRetry = until;
  props.setProperty(key, JSON.stringify(state));
  return state;
}

function crmImportManualToast_(ss, result) {
  var added = crmImportNumber_(result.added);
  var title, message;
  if (result.phase === 'ok') {
    title = '新規客の取込が完了しました';
    message = '新規 ' + added + ' 件を反映しました。重複・確認済み ' + crmImportNumber_(result.skipped) + ' 件。';
  } else if (result.phase === 'paging') {
    title = '取込の続きがあります';
    message = '新規 ' + added + ' 件を反映しました。残りは次の自動取込、または同じボタンで続行します。';
  } else if (result.phase === 'pending') {
    title = '要確認のメールがあります';
    message = '新規 ' + added + ' 件を反映しました。要確認 ' + crmImportNumber_(result.pending) + ' 件。取込は完了扱いにせず、過去の要確認と新着を再点検します。';
  } else if (result.phase === 'cooldown') {
    title = 'Gmail の利用上限で待機中';
    var retry = result.nextRetry ? Utilities.formatDate(new Date(result.nextRetry), 'Asia/Tokyo', 'M/d HH:mm') + '（日本時間）' : '操作盤をご確認ください';
    message = '新規 0 件とは判定していません。次回再試行: ' + retry + '。';
    if (added) message = '新規 ' + added + ' 件は反映済みです。' + message;
  } else if (result.phase === 'busy') {
    title = '別の取込を実行中です';
    message = '重複実行を防ぐため、今回は取込を開始していません。完了後に操作盤をご確認ください。';
  } else {
    title = '取込が途中で停止しました';
    message = (added ? '新規 ' + added + ' 件は反映済みです。' : '新規 0 件とは判定していません。') +
      String((result.errors || [])[0] || '操作盤の取込状態をご確認ください').slice(0, 250);
  }
  if (result.viewsPending) message += ' 対応一覧は自動再更新待ちです。';
  ss.toast(message, title, 12);
}

function crmImportProviderPage_(props, provider, manual, now) {
  var config = crmImportConfig_(provider);
  var stateKey = crmImportKey_(provider, 'STATE');
  var windowKey = crmImportKey_(provider, 'WINDOW');
  var state = crmImportReadJson_(props, stateKey, {});
  var previousSuccess = crmImportNumber_(state.success);
  state = { phase: 'running', attempt: now, success: previousSuccess, added: 0, error: '', nextRetry: 0 };
  props.setProperty(stateKey, JSON.stringify(state));
  var result = null;
  try {
    var window = crmImportReadJson_(props, windowKey, null);
    if (!window) {
      window = {
        after: Math.max(0, Math.floor((previousSuccess ? previousSuccess - 86400000 : now - config.days * 86400000) / 1000)),
        before: Math.floor(now / 1000), offset: 0, pending: 0, deferredIds: []
      };
      crmImportWriteWindow_(props, windowKey, window);
    }
    if (window.refreshBefore) {
      // A completed pass with unresolved mail must also admit mail arriving later.
      // Extend only between full passes; never change a period while paging it.
      window.before = Math.floor(now / 1000);
      delete window.refreshBefore;
      crmImportWriteWindow_(props, windowKey, window);
    }
    if (!isFinite(window.after) || !isFinite(window.before) || window.after < 0 || window.before <= window.after ||
        !isFinite(window.offset) || window.offset < 0 || !isFinite(window.pending) || window.pending < 0) {
      throw new Error('取込期間の保存状態が不正です。管理者確認が必要です: ' + provider);
    }
    var options = {
      crmManaged: true,
      query: config.query + ' after:' + window.after + ' before:' + window.before,
      startOffset: window.offset,
      deferredIds: crmImportDeferredIds_(window.deferredIds || [], [])
    };
    result = provider === 'ieul' ? importNewLeadsFromGmail_(options) : importOuchiKurabelLeadsFromGmail_(options);
    state.added = crmImportNumber_(result && result.added);
    var errors = crmImportResultErrors_(result);
    if (errors.length) throw new Error(errors.join(' / '));
    if (!result.scan || typeof result.scan.hasMore !== 'boolean' || !isFinite(result.scan.nextOffset) ||
        result.scan.nextOffset < window.offset) {
      throw new Error('取込の続行位置が不正です。検索を完了扱いにできません');
    }
    var deferredIds = crmImportDeferredIds_(options.deferredIds, result.pendingIds || []);
    var pending = window.pending + Math.max(crmImportNumber_(result.pending), deferredIds.length - options.deferredIds.length);
    if (result.scan.hasMore && result.scan.nextOffset === window.offset && crmImportNumber_(result.pending) &&
        deferredIds.length - options.deferredIds.length < crmImportNumber_(result.pending)) {
      throw new Error('要確認メールの ID が不足し、同じ検索位置から安全に続行できません');
    }
    if (result.scan.hasMore) {
      window.offset = result.scan.nextOffset;
      window.pending = pending;
      window.deferredIds = deferredIds;
      crmImportWriteWindow_(props, windowKey, window);
      state.phase = 'paging';
      state.error = pending ? '要確認 ' + pending + ' 件。残りの検索後に再点検します' : '';
    } else if (pending) {
      // Keep the original lower bound; unresolved mail must not disappear behind a success cursor.
      window.offset = 0;
      window.pending = 0;
      window.deferredIds = [];
      window.refreshBefore = true;
      crmImportWriteWindow_(props, windowKey, window);
      state.phase = 'pending';
      state.error = '要確認 ' + pending + ' 件。前回成功時刻を維持し、過去の要確認と新着を再点検します';
    } else {
      state.phase = 'ok';
      state.success = window.before * 1000;
      // Persist success first. If deleting the window fails, replaying it remains safe.
      props.setProperty(stateKey, JSON.stringify(state));
      props.deleteProperty(windowKey);
    }
    props.setProperty(stateKey, JSON.stringify(state));
    crmImportLog_(manual, provider, result, state.error, '状態=' + state.phase + ' / 検索位置=' + window.offset);
    return { state: state, added: state.added, skipped: crmImportNumber_(result.skipped), pending: pending, errors: [], quota: false };
  } catch (error) {
    state.phase = 'error';
    state.success = previousSuccess;
    state.error = crmImportErrorText_(error);
    props.setProperty(stateKey, JSON.stringify(state));
    crmImportLog_(manual, provider, result, state.error, '処理途中の書込は保持。検索完了時刻は更新していません');
    return { state: state, added: state.added, skipped: crmImportNumber_(result && result.skipped), pending: crmImportNumber_(result && result.pending), errors: [config.label + ': ' + state.error], quota: crmIsQuotaError_(error) };
  }
}

function crmRunLeadImports_(manual, onlyProvider) {
  if (typeof crmApiEnabled_ === 'function' && crmApiEnabled_()) return crmRunApiLeadImports_(manual, onlyProvider);
  var providers = onlyProvider ? [String(onlyProvider).toLowerCase()] : ['ieul', 'ouchi'];
  providers.forEach(function(provider) { crmImportConfig_(provider); });
  var result = { ok: false, complete: false, phase: 'running', added: 0, skipped: 0, pending: 0, errors: [], providers: {}, nextRetry: 0 };
  var lock = LockService.getScriptLock(), locked = false, ss = null;
  try {
    ss = SpreadsheetApp.getActiveSpreadsheet();
    locked = lock.tryLock(0);
    if (!locked) { result.phase = 'busy'; return result; }
    var props = PropertiesService.getScriptProperties();
    var now = Date.now();
    var until = crmImportNumber_(props.getProperty('AUTOIMPORT_GMAIL_QUOTA_BACKOFF_UNTIL'));
    if (until > now) {
      providers.forEach(function(provider) { result.providers[provider] = crmImportMarkCooldown_(props, provider, until); });
      result.phase = 'cooldown';
      result.nextRetry = until;
      return result;
    }
    for (var index = 0; index < providers.length; index++) {
      var provider = providers[index];
      var page = crmImportProviderPage_(props, provider, !!manual, Date.now());
      result.providers[provider] = page.state;
      result.added += page.added;
      result.skipped += page.skipped;
      result.pending += page.pending;
      result.errors = result.errors.concat(page.errors);
      if (page.quota) {
        result.nextRetry = crmImportSetBackoff_(props, Date.now());
        result.phase = 'cooldown';
        for (var waitingIndex = index; waitingIndex < providers.length; waitingIndex++) {
          var waitingProvider = providers[waitingIndex];
          result.providers[waitingProvider] = crmImportMarkCooldown_(props, waitingProvider, result.nextRetry, page.state.error);
        }
        return result;
      }
    }
    if (!manual && typeof ieulOpsAutoHook_ === 'function') {
      try {
        var ops = ieulOpsAutoHook_();
        // Legacy hooks may return nothing on a clean/throttled execution.
        var opsErrors = ops ? crmImportResultErrors_(ops) : [];
        if (opsErrors.length) throw new Error(opsErrors.join(' / '));
      } catch (opsError) {
        var opsText = '運営通知: ' + crmImportErrorText_(opsError);
        result.errors.push(opsText);
        crmImportLog_(false, null, null, opsText, '反響取込と同じ Gmail 利用上限休止を適用');
        if (crmIsQuotaError_(opsError)) {
          result.nextRetry = crmImportSetBackoff_(props, Date.now());
          result.phase = 'cooldown';
          providers.forEach(function(item) { result.providers[item] = crmImportMarkCooldown_(props, item, result.nextRetry, opsText); });
          return result;
        }
      }
    }
    if (!result.errors.length) {
      props.deleteProperty('CRM_IMPORT_QUOTA_FAILURES');
      props.deleteProperty('AUTOIMPORT_GMAIL_QUOTA_BACKOFF_UNTIL');
    }
    var paging = providers.some(function(item) { return result.providers[item].phase === 'paging'; });
    result.phase = result.errors.length ? 'error' : (result.pending ? 'pending' : (paging ? 'paging' : 'ok'));
    result.complete = result.phase === 'ok';
    result.ok = result.complete;
    return result;
  } catch (error) {
    result.phase = 'error';
    result.errors.push(crmImportErrorText_(error));
    crmImportLog_(!!manual, null, null, crmImportErrorText_(error), '取込制御で停止');
    return result;
  } finally {
    try {
      if (locked && typeof crmRefreshViews_ === 'function' &&
          PropertiesService.getDocumentProperties().getProperty('CRM_VIEWS_DIRTY')) {
        var views = crmRefreshViews_();
        result.viewsPending = !views || views.ok !== true;
      }
    } catch (viewsError) {
      result.viewsPending = true;
      crmImportLog_(!!manual, null, null, crmImportErrorText_(viewsError), '対応一覧は自動再更新待ち');
    }
    try {
      if (ss && typeof crmUpdateImportMonitor_ === 'function') crmUpdateImportMonitor_(ss);
    } catch (monitorError) {
      crmImportLog_(!!manual, null, null, crmImportErrorText_(monitorError), '取込状態表示の更新失敗');
    }
    try {
      if (manual && ss) crmImportManualToast_(ss, result);
    } catch (toastError) {
      crmImportLog_(true, null, null, crmImportErrorText_(toastError), '手動取込の結果表示失敗');
    }
    if (locked) lock.releaseLock();
  }
}

function crmResetSaveBadge20260925_(sh) {
  sh.getRange('A12').setNote('').setValue('記録待ち｜保存済みが緑で表示されるまでお待ちください').setBackground('#eef2f6').setFontColor('#334155');
}
function crmSaveBadge20260925_(sh, cap, state, detail) {
  try {
    var cell=sh.getRange('A12');
    if(String(sh.getRange('B5').getValue()||'')!==cap.display)return false;
    if(state!=='saving' && cell.getNote()!==cap.token)return false;
    if(state==='saving')cell.setNote(cap.token);
    var time=Utilities.formatDate(new Date(),'Asia/Tokyo','HH:mm:ss');
    var text, bg, fg;
    if(state==='saving'){text='保存中…｜'+detail+'｜'+time;bg='#fff2cc';fg='#7f6000';}
    else if(state==='saved'){if(!cap.saved)return false;text='✓ 保存済み｜'+detail+'｜'+time;bg='#d9ead3';fg='#274e13';}
    else {text=detail+'｜'+time;bg='#f4cccc';fg='#990000';}
    cell.setValue(text).setBackground(bg).setFontColor(fg);
    SpreadsheetApp.flush();
    return true;
  } catch(e){Logger.log('SAVE_BADGE_DISPLAY_FAILED');return false;}
}
function crmDeferredViews20260925() {
  if(!PropertiesService.getDocumentProperties().getProperty('CRM_VIEWS_DIRTY'))return;
  return crmRefreshViews_();
}
function installDeferredViews20260925() {
  var found=ScriptApp.getProjectTriggers().some(function(t){return t.getHandlerFunction()==='crmDeferredViews20260925';});
  if(!found)ScriptApp.newTrigger('crmDeferredViews20260925').timeBased().everyMinutes(1).create();
  Logger.log('Deferred view refresh: every minute; no customer log writes');
}

function verifySaveBadge20260925() {
  var value='',note='',bg='',display='mock customer';
  var cell={getNote:function(){return note;},setNote:function(v){note=v;return cell;},setValue:function(v){value=v;return cell;},setBackground:function(v){bg=v;return cell;},setFontColor:function(){return cell;}};
  var sh={getRange:function(a){return a==='B5'?{getValue:function(){return display;}}:cell;}};
  var cap={display:display,token:'mock-token',saved:false}, count=0;
  function check(ok){if(!ok)throw new Error('Badge verification failed at '+count);count++;}
  check(crmSaveBadge20260925_(sh,cap,'saving','test') && bg==='#fff2cc');
  check(!crmSaveBadge20260925_(sh,cap,'saved','test') && bg==='#fff2cc');
  cap.saved=true;
  check(crmSaveBadge20260925_(sh,cap,'saved','test') && bg==='#d9ead3');
  display='other customer';check(!crmSaveBadge20260925_(sh,cap,'saved','test'));
  display=cap.display;note='another operation';check(!crmSaveBadge20260925_(sh,cap,'error','test'));
  note=cap.token;check(crmSaveBadge20260925_(sh,cap,'error','test') && bg==='#f4cccc');
  Logger.log(JSON.stringify({passed:count,realCustomerWrites:0,realLogWrites:0}));
}
