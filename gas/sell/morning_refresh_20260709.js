/* ============================================================
 * morning_refresh_20260709.js — 朝の一括リフレッシュ（2026-07-09 改善#2）
 *
 * 朝礼前に営業ビューの数字を一括で揃える。5つを1関数で再生成:
 *   ①02_今日の営業指示 + ②02_初回架電キャンペーン(refreshTodaySalesInstructions_20260706)
 *   ③02_本日処理進捗(leRebuildTodayProgress_)
 *   ④02_SMSメール処理リスト(内蔵・軽量版)
 *   ⑤03候補(refreshCustomerSelectorList_)
 * 各処理はtry/catchで独立。1つ失敗しても他は継続。結果は固定名99シートに上書き(蓄積なし)。
 * 【安全】再生成するのは"派生ビュー"のみ。01/06の顧客データは読むだけ・ソートなし・削除なし。
 * ========================================================== */

function runMorningRefresh_20260709(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');
  var results = [];

  // ① 今日の営業指示 + 初回架電キャンペーン
  try { var r1 = refreshTodaySalesInstructions_20260706(); results.push(['①今日の営業指示+初回架電キャンペーン', 'OK', '']); }
  catch (e1){ results.push(['①今日の営業指示+初回架電キャンペーン', '失敗', String(e1 && e1.message).slice(0, 80)]); }

  // ② 本日処理進捗
  try { leRebuildTodayProgress_(ss); results.push(['②本日処理進捗', 'OK', '']); }
  catch (e2){ results.push(['②本日処理進捗', '失敗', String(e2 && e2.message).slice(0, 80)]); }

  // ③ SMSメール処理リスト(内蔵・軽量)
  try { var m = mrRebuildSmsList_(ss, stamp); results.push(['③SMSメール処理リスト', 'OK', m + '件']); }
  catch (e3){ results.push(['③SMSメール処理リスト', '失敗', String(e3 && e3.message).slice(0, 80)]); }

  // ④ 03候補(顧客選択リスト)
  try { var selN = refreshCustomerSelectorList_(); results.push(['④03候補(顧客選択)', 'OK', (selN >= 0 ? selN + '件' : '')]); }
  catch (e4){ results.push(['④03候補(顧客選択)', '失敗', String(e4 && e4.message).slice(0, 80)]); }

  // ⑤【2026-07-18 最終安定化】運用UXを再適用(主要タブ順・表示/非表示・03入力規則/ラベル・02一覧ビュー・00警告)。
  //    朝リフレッシュのたびに、シート側へ手動反映したUI改善が元に戻らないよう冪等に強制する。
  try { applyOperationalUx_20260718(); results.push(['⑤運用UX再適用(タブ順/表示/03/02/00)', 'OK', '']); }
  catch (e5){ results.push(['⑤運用UX再適用', '失敗', String(e5 && e5.message).slice(0, 80)]); }

  // ---- 固定名の結果シートに上書き(蓄積しない) ----
  var okN = results.filter(function(r){ return r[1] === 'OK'; }).length;
  var logName = '99_朝リフレッシュ結果';
  var out = ss.getSheetByName(logName);
  if (!out) out = ss.insertSheet(logName); else out.clear();
  var rows = [['朝の一括リフレッシュ 結果', '実行: ' + stamp, okN + '/' + results.length + ' 成功']];
  rows.push(['処理', '結果', '備考']);
  results.forEach(function(r){ rows.push(r); });
  var eSh = ss.getSheetByName('02_今日の営業指示');
  rows.push(['']);
  rows.push(['朝礼の正本', '02_本日対応リスト(全員対応)。優先度=02_今日の営業指示、進捗=02_本日処理進捗', '']);
  rows.push(['営業指示 現在件数', eSh ? String(eSh.getRange('C1').getDisplayValue()) : '(なし)', '']);
  out.getRange(1, 1, rows.length, 3).setValues(rows.map(function(r0){ while (r0.length < 3) r0.push(''); return r0; }));
  out.getRange(1, 1, 1, 3).setFontWeight('bold');
  out.getRange(2, 1, 1, 3).setFontWeight('bold');
  try { out.setColumnWidth(1, 260); out.setColumnWidth(3, 260); } catch (e) {}

  // 【2026-07-20 Phase7 / 2026-07-22 P7-4】本処理は完了済。監視記録の失敗で中断させず、失敗は安定コード＋安全要約で可視化する。
  //   成功時刻は全処理OK時のみ記録。record/panel は throwしない。監視系失敗は本処理5/5とは区別して99へ追記。
  var recRes = { ok: true, skipped: (okN !== results.length) };
  if (okN === results.length){ recRes = mrRecordMorningSuccess_(); }
  var panelRes = writeOpsMonitorPanel_(ss, { recordError: recRes.ok ? null : recRes });
  var monErrs = [];
  if (!recRes.ok)   monErrs.push({ code: recRes.code });
  if (!panelRes.ok) monErrs.push({ code: panelRes.code });
  // エラー時のみ99へ「安定コード＋固定の安全な日本語要約」だけ追記（例外メッセージ/PIIはどこにも出さない・
  //   重複コードは1回・新規シートなし・追記失敗は握って再帰しない）。Logger は安定コードのみ。
  if (monErrs.length){
    try {
      var seen = {}, eRows = [['', '', ''], ['⚠監視記録エラー（本処理5工程は上記のとおり・別扱い）', '', '']];
      monErrs.forEach(function(me){
        if (!me.code || seen[me.code]) return; seen[me.code] = 1;
        eRows.push([me.code, mrErrorSummaryJa_(me.code), '']);           // 固定要約のみ
        try { Logger.log('P7-4 監視失敗コード: ' + me.code); } catch (_) {}  // Loggerも安定コードのみ
      });
      var start = out.getLastRow() + 1;
      out.getRange(start, 1, eRows.length, 3).setValues(eRows);
    } catch (eShow) { try { Logger.log('MR_ERROR_RENDER_FAIL'); } catch (_) {} }   // 表示失敗も固定コードのみ
  }

  ss.toast('朝リフレッシュ: ' + okN + '/' + results.length + '成功。詳細=' + logName + (monErrs.length ? ' ／⚠監視記録に問題(' + Object.keys(monErrs.reduce(function(a, e){ if (e.code) a[e.code] = 1; return a; }, {})).join(',') + ')' : ''), '朝リフレッシュ', 8);
  return { ok: okN, total: results.length, monitorOk: (monErrs.length === 0), monitorErrors: monErrs.map(function(e){ return e.code; }) };
}

/** 02_SMSメール処理リストを再生成(ops_packと同レイアウト・軽量版)。返り値=対象件数 */
function mrRebuildSmsList_(ss, stamp){
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var today = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd');
  var shE = ss.getSheetByName('02_今日の営業指示');
  if (!shE || shE.getLastRow() < 4) throw new Error('02_今日の営業指示が空');
  var eRows = shE.getRange(4, 1, shE.getLastRow() - 3, 17).getDisplayValues()
    .map(function(r){ return { pri: nz(r[0]), cls: nz(r[1]), name: nz(r[2]), phone: nz(r[3]), todo: nz(r[4]), means: nz(r[5]), staff: nz(r[9]), addr: nz(r[11]), key: nz(r[16]) }; })
    .filter(function(x){ return x.key && x.cls === 'SMS/メール'; });

  // 01: key→メール/方向性
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var mailByKey = {};
  var d1 = sh1.getRange(2, 1, sh1.getLastRow() - 1, 32).getDisplayValues();
  d1.forEach(function(r){ var k = nz(r[COL.customerKey - 1]); if (k) mailByKey[k] = { mail: nz(r[COL.email - 1]), dir: nz(r[COL.mailDirection - 1]) }; });

  // 06: 今日の実施
  var sh6 = ss.getSheetByName(SHEET_LOG);
  var doneMap = {};
  if (sh6 && sh6.getLastRow() >= 2){
    sh6.getRange(2, 1, sh6.getLastRow() - 1, 15).getDisplayValues().forEach(function(r){
      if (nz(r[0]).indexOf(today) !== 0) return;
      var k = nz(r[14]); if (!k) return;
      (doneMap[k] = doneMap[k] || []).push(nz(r[5]));
    });
  }

  var shM = ss.getSheetByName('02_SMSメール処理リスト');
  if (!shM) shM = ss.insertSheet('02_SMSメール処理リスト'); else shM.clear();
  shM.getRange(1, 1, 1, 3).setValues([['SMS/メール処理リスト(処理用ビュー・送信/下書きはしない)', '更新: ' + stamp, '対象' + eRows.length + '件']]).setFontWeight('bold');
  shM.getRange(2, 1, 1, 15).setValues([['優先', '顧客名', '電話', 'メール', '住所', '担当者', 'Q次回予定', '推奨手段', '推奨文面種別', '件名候補', '本文冒頭', '03で選ぶ顧客キー', '03メール導線', '本日処理済', '手動判断理由']]).setFontWeight('bold');
  if (eRows.length){
    var mOut = eRows.map(function(x){
      var mi = mailByKey[x.key] || { mail: '', dir: '' };
      var hasMail = mi.mail !== '';
      return [x.pri, x.name, x.phone, mi.mail, x.addr, x.staff, x.todo, x.means, mi.dir || '(未設定)',
        hasMail ? '03で顧客選択→B24に自動生成' : '(メール無し→SMSのみ)', hasMail ? '03で顧客選択→A27に自動生成' : '-',
        x.key, hasMail ? 'あり' : '⚠メール無し', doneMap[x.key] ? '済(' + doneMap[x.key].join('・') + ')' : '未',
        (!hasMail && !x.phone) ? '連絡手段なし→要確認' : ''];
    });
    shM.getRange(3, 3, mOut.length, 1).setNumberFormat('@');
    shM.getRange(3, 1, mOut.length, 15).setValues(mOut);
  }
  try { shM.setFrozenRows(2); shM.setColumnWidth(3, 130); shM.setColumnWidth(4, 200); shM.setColumnWidth(7, 220); } catch (e) {}
  return eRows.length;
}

/* ============================================================
 * 【2026-07-20 Phase7 朝リフレッシュ・監視】
 *   ①runMorningRefresh_ 成功時刻を記録  ②毎朝8:45トリガーを1件だけ設定(冪等)
 *   ③00_操作盤に監視パネル(行15〜・自ブロックのみ更新。手動レイアウト行1-13は不可触)
 * ========================================================== */
var MR_PROP_LAST_OK = 'MORNING_REFRESH_LAST_OK';
var MR_TRIGGER_FN   = 'runMorningRefresh_20260709';
var MR_MONITOR_SHEET = '00_操作盤';
var MR_GMAIL_LOG    = '99_Gmail自動取込実行ログ_一時';
var MR_MONITOR_ROW  = 15;   // 監視パネル開始行(00の手動レイアウトは行1-13・行14は空け)

/** 安定エラーコード → シート表示用の固定・安全な日本語要約（例外メッセージ・PIIは一切含めない）。 */
function mrErrorSummaryJa_(code){
  switch (code){
    case 'MR_PROP_SAVE_FAIL':   return '成功時刻の保存に失敗（ScriptProperties）';
    case 'MR_PANEL_NO_SHEET':   return '監視パネル(00_操作盤)が見つかりません';
    case 'MR_PANEL_BUILD_FAIL': return '監視データの集計に失敗';
    case 'MR_PANEL_WRITE_FAIL': return '監視パネルの書込みに失敗';
    default:                    return '監視処理に失敗';
  }
}

/** 朝リフレッシュ成功時刻を記録（throwしない・戻り値は {ok} か {ok:false, code} だけ＝例外詳細/PIIを持たない）。 */
function mrRecordMorningSuccess_(){
  try { PropertiesService.getScriptProperties().setProperty(MR_PROP_LAST_OK, new Date().toISOString()); return { ok: true }; }
  catch (e) { return { ok: false, code: 'MR_PROP_SAVE_FAIL' }; }
}

/** 毎朝8:45の時間主導トリガーを1件だけ設定する（冪等・重複を作らない・複数あれば1件に整理） */
function ensureMorningRefreshTrigger845_(){
  var ex = ScriptApp.getProjectTriggers().filter(function(t){ return t.getHandlerFunction() === MR_TRIGGER_FN; });
  if (ex.length >= 1){
    for (var i = 1; i < ex.length; i++) ScriptApp.deleteTrigger(ex[i]);   // 重複は1件残して削除
    return { created: false, kept: 1, deleted: Math.max(0, ex.length - 1) };
  }
  ScriptApp.newTrigger(MR_TRIGGER_FN).timeBased().everyDays(1).atHour(8).nearMinute(45).create();
  return { created: true, kept: 1, deleted: 0 };
}

function mrParseDate_(v){
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;          // Date値: 有効はそのまま・不正Dateはnull
  if (typeof v === 'number') return null;                               // 数値(シリアル等)は誤1970回避でnull
  var s = String(v == null ? '' : v).trim();
  if (!s) return null;                                                  // 空欄/null/undefined/空白
  var isIso = /\dT\d/.test(s) || /(Z|[+\-]\d\d:?\d\d)$/.test(s);        // ISO8601(T区切り or 末尾Z/±hh:mm)
  var t = new Date(isIso ? s : s.replace(/-/g, '/'));                   // ISOは置換せず・他はダッシュ→スラッシュ(従来互換)
  return isNaN(t.getTime()) ? null : t;                                 // 不正値→null
}
function mrSameDay_(a, b){ return a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }

/** 反響ID単位の未紐付け(要確認)件数。01のAE/AF末尾/AJ detail番号で照合し、14の反響IDが01に無い件数。 */
function ieulUnlinkedNeedCheckCount_(ss){
  try {
    var digits = function(s){ var m = String(s).match(/\d{5,}/); return m ? m[0] : ''; };
    var sh14 = ss.getSheetByName('14_イエウール運営連絡'), sh1 = ss.getSheetByName(SHEET_STATUS);
    if (!sh14 || sh14.getLastRow() < 2 || !sh1 || sh1.getLastRow() < 2) return 0;
    var idx = {};
    var d1 = sh1.getRange(2, 1, sh1.getLastRow() - 1, 36).getValues();
    for (var r = 0; r < d1.length; r++){
      var ae = digits(d1[r][COL.reactionId - 1]); if (ae) idx[ae] = 1;
      var af = String(d1[r][COL.customerKey - 1] || ''); var mm = af.match(/(\d{4,})\s*$/); if (mm) idx[mm[1]] = 1;
      var mj = String(d1[r][35] || '').match(/detail\/(\d{4,})/); if (mj) idx[mj[1]] = 1;
    }
    var v14 = sh14.getRange(2, 4, sh14.getLastRow() - 1, 1).getValues();   // D列=反響ID
    var uniq = {}, need = 0;
    for (var i = 0; i < v14.length; i++){ var rid = digits(v14[i][0]); if (!rid || uniq[rid]) continue; uniq[rid] = 1; if (!idx[rid]) need++; }
    return need;
  } catch (e) { return -1; }   // -1=計測不可
}

/** 次回対応日が未設定の顧客数（完了系・終端は除く）。 */
function mrNextUnsetCount_(ss){
  try {
    var sh1 = ss.getSheetByName(SHEET_STATUS); if (!sh1 || sh1.getLastRow() < 2) return 0;
    var d = sh1.getRange(2, 1, sh1.getLastRow() - 1, 32).getValues(); var n = 0;
    for (var r = 0; r < d.length; r++){
      var key = String(d[r][COL.customerKey - 1] || '').trim(); if (!key) continue;
      var t = String(d[r][COL.actionState - 1] || '').trim();
      var st = String(d[r][COL.currentStatus - 1] || '').trim();
      if (t === '完了' || /売却済み|媒介取得済み|対応終了|連絡不要/.test(st)) continue;
      var p = d[r][COL.nextActionDate - 1];
      if (p === '' || p == null) n++;
    }
    return n;
  } catch (e) { return -1; }
}

/** 監視データを構築（読み取りのみ） */
function buildOpsMonitorData_(ss){
  var props = PropertiesService.getScriptProperties();
  var now = new Date();
  var mrIso = props.getProperty(MR_PROP_LAST_OK);
  var mrLast = mrIso ? mrParseDate_(mrIso) : null;
  var gmailLast = null, gmailErr = false, lastErrText = '';
  var lg = ss.getSheetByName(MR_GMAIL_LOG);
  if (lg && lg.getLastRow() >= 2){
    var lr = lg.getRange(lg.getLastRow(), 1, 1, Math.min(lg.getLastColumn() || 1, 14)).getValues()[0];
    gmailLast = mrParseDate_(lr[0]);
    var joined = lr.join(' ');
    // 「エラー0」等の0件表記は除外し、実エラー記載のみ検出
    if (/エラー/.test(joined) && !/エラー[\s:：]*0(?!\d)/.test(joined)){ gmailErr = true; lastErrText = 'Gmail取込ログにエラー記載'; }
  }
  var needCheck = ieulUnlinkedNeedCheckCount_(ss);
  var nextUnset = mrNextUnsetCount_(ss);
  var warns = [];
  if (!gmailLast || (now.getTime() - gmailLast.getTime()) > 30 * 60000) warns.push('Gmail自動取込が30分以上成功していません');
  if (!mrLast || !mrSameDay_(mrLast, now)) warns.push('朝リフレッシュが本日未実行です');
  if (gmailErr) warns.push('自動処理でエラーが発生しています');
  if (needCheck > 0) warns.push('未紐付け要確認が' + needCheck + '件あります');
  return { gmailLast: gmailLast, morningLast: mrLast, gmailErr: gmailErr, needCheck: needCheck, nextUnset: nextUnset, warns: warns, lastErrText: lastErrText };
}

/** 00_操作盤 行15〜へ監視パネルを書き込む（自ブロックのみ・手動レイアウト行1-13は不可触）。
 *  throwせず {ok, code?, msg?, data?} を返す。opts.recordError があれば警告行へ合流（正常時は表示不変）。 */
function writeOpsMonitorPanel_(ss, opts){
  var sh = ss.getSheetByName(MR_MONITOR_SHEET); if (!sh) return { ok: false, code: 'MR_PANEL_NO_SHEET' };
  var d;
  try { d = buildOpsMonitorData_(ss); }
  catch (eB) { return { ok: false, code: 'MR_PANEL_BUILD_FAIL' }; }
  // 監視記録(成功時刻保存)の失敗を警告へ合流（正常時=recordErrorなし=表示不変）
  if (opts && opts.recordError && opts.recordError.code){ d.warns = d.warns.concat(['監視記録失敗(' + opts.recordError.code + ')']); }
  var fmt = function(dt){ return dt ? Utilities.formatDate(dt, 'Asia/Tokyo', 'MM/dd HH:mm') : '(記録なし)'; };
  var today = new Date();
  var rows = [
    ['■ 自動処理モニター（朝リフレッシュ再生成時に更新）', '', ''],
    ['Gmail自動取込 最終実行', fmt(d.gmailLast), (d.gmailErr ? '⚠エラーあり' : ((d.gmailLast && (today.getTime() - d.gmailLast.getTime()) <= 30 * 60000) ? 'OK' : '⚠30分以上未実行'))],
    ['朝リフレッシュ 最終成功', fmt(d.morningLast), (d.morningLast && mrSameDay_(d.morningLast, today)) ? '本日実行済' : '⚠本日未実行'],
    ['未紐付け 要確認件数', (d.needCheck < 0 ? '計測不可' : d.needCheck), (d.needCheck > 0 ? '⚠要確認' : 'OK')],
    ['次回対応 未設定件数', (d.nextUnset < 0 ? '計測不可' : d.nextUnset), ''],
    ['警告', (d.warns.length ? d.warns.join(' / ') : 'なし'), (d.warns.length ? '⚠' : 'OK')]
  ];
  // 本体を先に書く（clearContentを先行させない＝setValues失敗時に既存パネルを消さない）。
  try {
    sh.getRange(MR_MONITOR_ROW, 1, rows.length, 3).setValues(rows);
  } catch (eW) { return { ok: false, code: 'MR_PANEL_WRITE_FAIL' }; }
  // 余剰(D〜F列・直下1行)のクリアと書式は装飾的処理として分離（失敗しても本体パネルは残る）。
  try {
    sh.getRange(MR_MONITOR_ROW, 4, rows.length, 3).clearContent();          // D〜F列の残存
    sh.getRange(MR_MONITOR_ROW + rows.length, 1, 1, 6).clearContent();      // 直下の余剰1行
    sh.getRange(MR_MONITOR_ROW, 1, 1, 3).setFontWeight('bold').setBackground('#1f3a6e').setFontColor('#ffffff');
    for (var i = 1; i < rows.length; i++){
      if (/⚠/.test(String(rows[i][2]))) sh.getRange(MR_MONITOR_ROW + i, 3).setFontColor('#b00000').setFontWeight('bold');
    }
  } catch (eF) {}
  if(typeof crmUpdateImportMonitor_==='function') crmUpdateImportMonitor_(ss);
  return { ok: true, data: d };
}

/* ============================================================
 * 【2026-07-20 Phase8 シート保護】
 *   01/マスタは正本のため保護、03/13の入力セルだけ編集可、99系は非表示。
 *   ★GAS実行が必要（Protection API）。ブラウザバッチで適用・検証する。
 *   ★オーナー(スクリプト)は保護下でも編集可のため applyAction_ 等は影響を受けない。
 * ========================================================== */
var P8_MASTER_SHEETS = ['04_追客ルートマスタ', '05_文章部品マスタ', '07_マスタ設定', '08_対応結果ルール', '09_ルート別メール正本', '12_見送り・長期追客ルール', '10_過去顧客取込サマリ'];
var P8_INPUT_03 = ['B5', 'B6', 'B7', 'B8', 'A14', 'B15:B20'];   // 03のスタッフ入力セル（顧客選択/担当者/メモ/次回上書/架電速度/実施アクション・着信拒否）
var P8_PROTECT_DESC = '正本のため保護（Phase8 2026-07-20・編集は管理者/スクリプトのみ）';

/** シート全体を保護（オーナーのみ編集可＝非オーナー編集者を除外）。既にあれば説明のみ更新。 */
function p8ProtectSheet_(sh, desc, unprotectedA1s){
  if (!sh) return false;
  var ps = sh.getProtections(SpreadsheetApp.ProtectionType.SHEET);
  var p = ps.length ? ps[0] : sh.protect();
  p.setDescription(desc);
  try { var me = Session.getEffectiveUser(); p.addEditor(me); p.removeEditors(p.getEditors().filter(function(u){ return u.getEmail() !== me.getEmail(); }).map(function(u){ return u.getEmail(); })); } catch (e) {}
  try { if (p.canDomainEdit && p.canDomainEdit()) p.setDomainEdit(false); } catch (e) {}
  if (unprotectedA1s && unprotectedA1s.length){ try { p.setUnprotectedRanges(unprotectedA1s.map(function(a){ return sh.getRange(a); })); } catch (e) {} }
  return true;
}

/** メニュー：シート保護を一括適用（マスタ/01は保護・03/13は入力セルのみ編集可・99系は非表示）。GAS実行が必要。 */
function applySheetProtections_20260720(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var out = { masters: 0, hidden99: 0, done: [] };
  // マスタ保護
  P8_MASTER_SHEETS.forEach(function(nm){ var sh = ss.getSheetByName(nm); if (sh && p8ProtectSheet_(sh, P8_PROTECT_DESC)){ out.masters++; out.done.push('protect:' + nm); } });
  // 01保護（03/GASから書くためオーナーは編集可・スタッフの直接編集を防止）
  var sh1 = ss.getSheetByName(SHEET_STATUS); if (sh1 && p8ProtectSheet_(sh1, '01は正本。編集は03画面から。' + P8_PROTECT_DESC)){ out.done.push('protect:01'); }
  // 03は入力セルのみ編集可
  var sh3 = ss.getSheetByName('03_顧客対応画面'); if (sh3 && p8ProtectSheet_(sh3, '03は入力セルのみ編集可。' + P8_PROTECT_DESC, P8_INPUT_03)){ out.done.push('protect:03(入力セル除外)'); }
  // 13は反響貼付/必要入力のみ編集可（貼付範囲はブラウザバッチで確認して指定）
  var sh13 = ss.getSheetByName('13_反響テキスト登録'); if (sh13){ out.done.push('note:13はブラウザバッチで貼付範囲を確認して保護'); }
  // 99系を非表示
  ss.getSheets().forEach(function(sh){ var nm = sh.getName(); if (/^99[_０-９]/.test(nm) || nm.indexOf('99_') === 0){ if (!sh.isSheetHidden()){ try { sh.hideSheet(); out.hidden99++; } catch (e) {} } } });
  ss.toast('保護: マスタ' + out.masters + '/01/03 + 99系非表示' + out.hidden99 + '件。※03入力セル・GAS/オーナーは編集可', 'Phase8 保護', 9);
  return out;
}

/** メニュー：8:45トリガーを1件だけ設定し、00監視パネルを更新する（GAS実行が必要）。手動メニューは残す。 */
function setupMorningMonitorAndTrigger_20260720(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tg = ensureMorningRefreshTrigger845_();
  var pr = writeOpsMonitorPanel_(ss);
  var d = pr.data || null;
  ss.toast('朝8:45トリガー: ' + (tg.created ? '新規作成' : '既存維持') + (tg.deleted ? ('・重複' + tg.deleted + '件削除') : '') + ' / 00監視パネル' + (pr.ok ? '更新' : ('更新失敗(' + pr.code + ')')) + '。警告' + (d ? d.warns.length : '?') + '件', 'Phase7 監視', 8);
  return { trigger: tg, monitor: d, panelResult: pr };
}
