/* mail_engine_option_c_production_runtime_r3.js (r3 = r2 logic unchanged; header relabeled only) — GAS配線＋公開入口候補。core/コード.js に依存。Phase1Aでは公開入口へ未委譲＝reach0。 */

function megReadCustomerRowFromSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_STATUS);          // '01_顧客ステータス管理'
  var C = MEG_COL;
  var maxCol = Math.max(C.customerKey, C.repFlag, C.routeKey);
  // ★毎回シートを再読込する（1回目/2回目の再検証で「作成中の状態変化」を実データから検知するため）。
  //   同一スナップショットを使い回すとフィンガープリント二重確認が無意味化する。
  return function (key) {
    var last = sh.getLastRow();
    if (last < 2) return { row: null, count: 0 };
    var vals = sh.getRange(2, 1, last - 1, maxCol).getValues();
    var found = null, count = 0;
    for (var i = 0; i < vals.length; i++) {
      if (megNz_(vals[i][C.customerKey - 1]) === key) {
        count++;
        if (!found) found = {
          rowNumber: i + 2, customerKey: vals[i][C.customerKey - 1], customerName: vals[i][C.customerName - 1],
          reason: vals[i][C.reason - 1], callStatus: vals[i][C.callStatus - 1], callClass: vals[i][C.callClass - 1],
          status: vals[i][C.status - 1], stage: vals[i][C.stage - 1], assessMethod: vals[i][C.assessMethod - 1],
          actionState: vals[i][C.actionState - 1], repFlag: vals[i][C.repFlag - 1], phone: vals[i][C.phone - 1],
          email: vals[i][C.email - 1], media: vals[i][C.media - 1], nextActionDate: vals[i][C.nextActionDate - 1],
          nextActionContent: vals[i][C.nextActionContent - 1], receiveDate: vals[i][C.receiveDate - 1],
          lastActionDate: vals[i][C.lastActionDate - 1], storedRouteKey: vals[i][C.routeKey - 1]
        };
      }
    }
    return { row: found, count: count };
  };
}

function megReadCustomerLogsFromSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('06_対応ログ');
  // ★毎回シートを再読込（作成中の「査定書送付ログ追加」等の状態変化を2回目検証で検知するため）。
  return function (key) {
    var last = sh.getLastRow();
    if (last < 2) return [];
    var lastCol = sh.getLastColumn();
    var header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (x) { return megNz_(x).replace(/\s/g, ''); });
    var li = function (names) { for (var n = 0; n < names.length; n++) { var k = header.indexOf(names[n].replace(/\s/g, '')); if (k >= 0) return k; } return -1; };
    var cD = li(['日時']), cO = li(['顧客選択名']), cA = li(['アクション']), cR = li(['結果']);
    var vals = sh.getRange(2, 1, last - 1, lastCol).getValues();
    var out = [];
    for (var i = 0; i < vals.length; i++) {
      if (megNz_(vals[i][cO]) !== key) continue;
      var a = megNz_(vals[i][cA]); if (!a && cR >= 0) a = megNz_(vals[i][cR]);
      var t = vals[i][cD]; var d = (t instanceof Date) ? t : (t === '' || t == null ? null : new Date(String(t).replace(/-/g, '/')));
      out.push({ action: a, time: (d && !isNaN(d)) ? d : null });
    }
    return out;
  };
}

function megBuildTemplateIndex_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_MAILMASTER);       // '09_ルート別メール正本'
  var m = new Map();
  var last = sh.getLastRow();
  if (last < 2) return m;
  var vals = sh.getRange(2, 1, last - 1, 7).getValues();   // A..G
  for (var i = 0; i < vals.length; i++) {
    var key = megNz_(vals[i][0]); if (!key) continue;
    m.set(key, { subject: String(vals[i][5] || ''), body: String(vals[i][6] || '') });  // F=件名 / G=本文
  }
  return m;
}

function megRenderTemplateFromMaster_(rowGetter, templateIndex, staffName) {
  return function (routeKey, key) {
    var tpl = templateIndex.get(routeKey); if (!tpl) return { subject: '', body: '' };
    var rr = rowGetter(key); var row = rr.row || {};
    var media = megNz_(row.media);
    var name = megNz_(row.customerName);
    var tel = megNz_(row.phone);
    var subj = String(tpl.subject || ''), body = String(tpl.body || '');
    // 媒体差込（既存 mailSubjectFormula_/mailBodyFormula_ に準拠。空欄時は媒体中立へフォールバック）
    var applyMedia = function (s) {
      s = s.replace(/イエウール査定/g, '{媒体}査定').replace(/イエウールより/g, '{媒体}より').replace(/イエウール/g, '{媒体}');
      if (media === '') s = s.replace(/\{媒体\}査定/g, '不動産査定').replace(/\{媒体\}より/g, '').replace(/\{媒体\}/g, '');
      else s = s.replace(/\{媒体\}/g, media);
      return s;
    };
    subj = applyMedia(subj); body = applyMedia(body);
    body = body.replace(/\{顧客名\}/g, name).replace(/\{電話番号\}/g, tel).replace(/\{担当者\}/g, megNz_(staffName));
    return { subject: subj, body: body };
  };
}

function megReadEmailFromSheet_(rowGetter) {
  return function (key) { var rr = rowGetter(key); return rr.row ? megNz_(rr.row.email) : ''; };
}

function megBuildV5Deps_(sh, expectedScreen) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var expected = expectedScreen || crmCaptureScreen_(sh), firstWrite = true;
  var guard = function(){
    if(!crmScreenSame_(sh,expected) || (firstWrite && !crmMailSame_(sh,expected))) throw new Error('画面の選択または文面が変わったため更新を停止しました');
  };
  var staff = megNz_(sh.getRange(MEGC5_CELL.staff).getValue());
  var rowGetter = megReadCustomerRowFromSheet_();
  var logGetter = megReadCustomerLogsFromSheet_();
  var templateIndex = megBuildTemplateIndex_();
  return {
    props: PropertiesService.getDocumentProperties(),
    lock: LockService.getDocumentLock(),
    spreadsheetId: ss.getId(), sheetId: sh.getSheetId(),
    readCustomerRow: rowGetter, readCustomerLogs: logGetter, templateIndex: templateIndex,
    renderTemplate: megRenderTemplateFromMaster_(rowGetter, templateIndex, staff),
    readEmail: megReadEmailFromSheet_(rowGetter),
    writeCells: function (writes, clears) {
      guard(); firstWrite=false;
      (clears || []).forEach(function (a1) { guard(); sh.getRange(a1).clearContent(); });
      (writes || []).forEach(function (w) { guard(); sh.getRange(w.a1).setValue(w.value); });
      SpreadsheetApp.flush();
    },
    readScreen: function () {
      return {
        selectionKey: megNz_(sh.getRange(MEGC5_CELL.key).getValue()),
        to: String(sh.getRange(MEGC5_CELL.to).getDisplayValue() || ''),
        subject: String(sh.getRange(MEGC5_CELL.subject).getDisplayValue() || ''),
        body: String(sh.getRange(MEGC5_CELL.body).getDisplayValue() || '')
      };
    },
    createDraft: function (to, s, b) {
      guard();
      var blocked = crmEmailRestriction_(String(sh.getRange('Z1').getValue()||''));
      if(blocked) throw new Error(blocked);
      GmailApp.createDraft(to, s, b);
    }
  };
}

function megBuildV6Deps_(sh, expectedScreen) {
  var d = megBuildV5Deps_(sh, expectedScreen);   // v5のdeps（props/lock/read*/writeCells/readScreen/createDraft）
  d.getOwnerKey = function () { return Session.getTemporaryActiveUserKey(); };
  return d;
}

function handleCustomerSelectionV6_(customerKey, expectedScreen) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = crmMailSheet20260925_();
  if (!sh) return;
  var deps = megBuildV6Deps_(sh, expectedScreen);
  var key = megNz_(customerKey != null ? customerKey : sh.getRange(MEGC5_CELL.key).getValue());
  if (key !== String(sh.getRange('Z1').getValue()||'')) return {ok:false,reason:'選択変更'};
  if (!key) {
    if (deps.lock.tryLock(MEGC5_LOCK_MS)) {
      try { megClearPreviewSnapshot_(deps); deps.writeCells([], [MEGC5_CELL.subject, MEGC5_CELL.body, MEGC5_CELL.to]); }
      finally { try { deps.lock.releaseLock(); } catch (e) { } }
    }
    return { cleared: true };
  }
  var restriction=crmEmailRestriction_(key);
  if(restriction){
    if(!deps.lock.tryLock(MEGC5_LOCK_MS)) return {ok:false,reason:'別処理中'};
    try {
      megClearPreviewSnapshot_(deps);
      deps.writeCells([{a1:MEGC5_CELL.subject,value:'送信不可'},{a1:MEGC5_CELL.body,value:'メール作成を停止しています。'+restriction+'。連絡条件を確認してください。'}],[MEGC5_CELL.to]);
      return {ok:false,blocked:true,reason:restriction};
    } finally {deps.lock.releaseLock();}
  }
  return refreshCustomerScreenMailPreviewV6_(key, new Date(), deps, { ttlMinutes: MEGC5_DEFAULT_TTL_MIN });
}

function megBuildV7FlagDeps_() { return { props: PropertiesService.getDocumentProperties() }; }

function megOnEditB5V7_() { /* Mail generation is explicit in the separate workspace. */ }

function megOnJumpV7_(fullKey) { /* Customer navigation does not generate email. */ }

function megBuildV71RouterDeps_(sh) {
  return {
    props: PropertiesService.getDocumentProperties(),
    getFormula: function (a1) { return sh.getRange(a1).getFormula(); }
  };
}

function createGmailDraftOptionCV7NoLock_(sh) {
  var deps = megBuildV6Deps_(sh);
  deps.lock = MEGC72_NOOP_LOCK;   // ★DocumentLockを再取得しない（入口が保持）
  return orchestrateOptionCV6Draft_(new Date(), deps, { ttlMinutes: MEGC5_DEFAULT_TTL_MIN });
}

function createGmailDraftFromCustomerScreenV72Entry_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = crmMailSheet20260925_();
  var toast = function (m) { try { ss.toast(m, 'メール下書き', 8); } catch (e) { } };
  var setK42 = function (text) { try { if (!sh) return; var rng = sh.getRange('K42:M42'); try { rng.breakApart(); } catch (e) { } rng.merge(); sh.getRange('K42').setValue(text).setBackground('#1f3864').setFontColor('#ffffff').setFontWeight('bold').setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true); } catch (e) { } };
  if (!sh) { toast('シートが見つかりません'); return; }

  if (!crmMailReady20260925_(sh)) { toast('メール作成画面で、先にメールを生成してください'); return {drafted:false,blocked:true}; }
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(MEGC72_ENTRY_LOCK_MS)) {
    setK42('下書き作成不可｜MAIL_ENGINE_BUSY｜別の処理と重なっています。数秒後にもう一度お試しください。');
    toast('別の処理と重なっています。数秒後にもう一度お試しください。');
    return;
  }
  try {
    var restriction=crmEmailRestriction_(String(sh.getRange('Z1').getValue()||''));
    if(restriction){setK42('下書き作成不可｜'+restriction);toast('下書きは作成していません。'+restriction);return {drafted:false,blocked:true,reason:restriction};}
    var r = routeDraftEntryV71_(megBuildV71RouterDeps_(sh));
    if (r.path === 'legacy') {
      if (r.warning) { try { Logger.log('[v7.2] ' + r.warning); } catch (e) { } }
      toast('メール生成機能が無効です。設定を確認してください'); return {drafted:false,blocked:true};   // Legacyはロックを持たない（旧実装）＝二重ロックなし
    }
    if (r.path === 'v7') {
      var out=createGmailDraftOptionCV7NoLock_(sh);
      var message=out && out.drafted ? '下書きを作成しました（メール送信はしていません）' : '下書きは作成していません。顧客情報・文面が変わった可能性があります。「メール作成 → 選択顧客のメールを生成」で再確認してください。';
      setK42(message); toast(message); return out;
    }
    if (r.reason === 'MAINTENANCE') { setK42('下書き作成不可｜メンテナンス中'); toast('メンテナンス中のため下書き作成を停止しています。'); return; }
    setK42('下書き作成不可｜機能フラグ状態が不確定（' + r.reason + '）。管理者に連絡してください。');
    toast('機能フラグ状態が不確定のため、安全のため下書き作成を停止しました。');
  } finally {
    try { lock.releaseLock(); } catch (e) { }
  }
}

// Separate, on-demand mail workspace. No action logs or outgoing sends here.
var CRM_MAIL_SHEET_20260925 = '03_メール作成';
function crmMailSheet20260925_() {
  return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CRM_MAIL_SHEET_20260925);
}
function crmMailMenu20260925() {
  SpreadsheetApp.getUi().createMenu('メール作成')
    .addItem('03の選択顧客をメール画面へ', 'crmOpenMail20260925')
    .addItem('選択顧客のメールを生成', 'crmGenerateMail20260925')
    .addItem('Gmail下書きを作成（送信しません）', 'createGmailDraftFromCustomerScreen')
    .addToUi();
}
function crmMailPickKey20260925_(display, previousDisplay, previousKey, pairs) {
  display=String(display||'');
  if(!display) return '';
  var matches=pairs.filter(function(r){return String(r[0]||'')===display && r[1];});
  if(matches.length===1) return String(matches[0][1]);
  if(matches.length>1) return '';
  return display===String(previousDisplay||'') ? String(previousKey||'') : '';
}
function crmMailKey20260925_(sh) {
  var source=SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_ACTION);
  return crmMailPickKey20260925_(sh.getRange('B5').getValue(),sh.getRange('AA1').getValue(),sh.getRange('Z1').getValue(),source.getRange('Z2:AA1000').getValues());
}
function crmMailReady20260925_(sh) {
  var display=String(sh.getRange('B5').getValue()||'');
  return !!display && !!sh.getRange('Z1').getValue() && display===String(sh.getRange('AA1').getValue()||'') && sh.getRange('AA2').getValue()===true;
}
function crmMailOnEdit20260925_(e) {
  var sh=e.range.getSheet();
  if(sh.getName()!==CRM_MAIL_SHEET_20260925) return false;
  var r=e.range;
  if(r.getRow()<=6 && r.getLastRow()>=5 && r.getColumn()<=2 && r.getLastColumn()>=2) {
    sh.getRange('AA2').setValue(false);
    sh.getRange('K42').setValue('未生成｜「メール作成 → 選択顧客のメールを生成」を押してください');
    if(r.getRow()<=5 && r.getLastRow()>=5) {
      sh.getRange('Z1:AA1').clearContent();
      sh.getRangeList(['B23','B24','A27']).clearContent();
    }
  }
  return true;
}
function crmOpenMail20260925() {
  var ss=SpreadsheetApp.getActiveSpreadsheet(), source=ss.getSheetByName(SHEET_ACTION), sh=crmMailSheet20260925_();
  if(!sh) throw new Error('メール作成シートが見つかりません');
  var key=resolveB5CustomerKeyStrict_(source, source.getRange('B5').getValue());
  if(!key){ss.toast('03で顧客を選択してください','メール作成',5);return;}
  var display=String(source.getRange('B5').getValue()||''), staff=source.getRange('B6').getValue();
  if(String(sh.getRange('Z1').getValue()||'')!==key || String(sh.getRange('B6').getValue()||'')!==String(staff||'')) {
    sh.getRange('AA2').setValue(false);
    sh.getRangeList(['B23','B24','A27']).clearContent();
  }
  sh.getRange('B5').setValue(display);
  sh.getRange('B6').setValue(staff);
  sh.getRange('Z1:AA1').setValues([[key,display]]);
  sh.getRange('K42').setValue('「メール作成 → 選択顧客のメールを生成」を押してください');
  ss.setActiveSheet(sh);
}
function crmGenerateMail20260925() {
  var ss=SpreadsheetApp.getActiveSpreadsheet(), sh=crmMailSheet20260925_();
  if(!sh) throw new Error('メール作成シートが見つかりません');
  ss.setActiveSheet(sh);
  var display=String(sh.getRange('B5').getValue()||''), key=crmMailKey20260925_(sh);
  if(!key){ss.toast('メール作成画面で顧客を選択してください','メール作成',5);return {ok:false};}
  sh.getRange('AA2').setValue(false);
  if(String(sh.getRange('B5').getValue()||'')!==display)return {ok:false};
  sh.getRange('Z1:AA1').setValues([[key,display]]);
  var cap=crmCaptureScreen_(sh), result;
  try { result=handleCustomerSelectionV6_(key,cap)||{}; }
  catch(e){if(crmScreenSame_(sh,cap))sh.getRange('K42').setValue('生成できませんでした。少し待ってから再度生成してください');throw e;}
  if(crmScreenSame_(sh,cap)) {
    sh.getRange('AA2').setValue(result.ok===true);
    sh.getRange('K42').setValue(result.ok ? '生成済み｜内容を確認し「メール作成 → Gmail下書きを作成」' : '生成不可｜本文の案内と顧客の連絡条件を確認してください');
  }
  ss.toast(result.ok?'メールを生成しました（送信していません）':'メールを生成できませんでした。画面の案内を確認してください','メール作成',6);
  return result;
}
function verifySeparateMail20260925() {
  var ss=SpreadsheetApp.getActiveSpreadsheet(), sh=crmMailSheet20260925_(), source=ss.getSheetByName(SHEET_ACTION);
  if(!sh)throw new Error('mail sheet missing');
  var formulas=sh.getRange('A1:AA42').getFormulas().flat().filter(function(x){return !!x;});
  var oldFormulas=source.getRange('A22:M42').getFormulas().flat().filter(function(x){return !!x;});
  var result={mailSheet:sh.getName(),mailFormulaCount:formulas.length,oldMailFormulaCount:oldFormulas.length,selector:!!sh.getRange('B5').getDataValidation(),historyRetained:/直近対応履歴/.test(String(source.getRange('A43').getValue()||'')),automaticMailGeneration:false};
  Logger.log(JSON.stringify(result));
  if(formulas.length || oldFormulas.length || !result.selector || !result.historyRetained)throw new Error('Mail separation verification failed');
  return result;
}
