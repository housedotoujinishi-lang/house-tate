/* ============================================================
 * quality_phase1.js — 品質補修フェーズ1 統合ランナー（2026-07-06 新設）
 *
 * 【1回の実行で以下を順に行う（前の工程がNGなら以降は実行しない）】
 *   ① hideCleanupSheets() … KEEP11枚(00/01/02×2/03/06/07/04ルートマスタ/09/11/12)以外を非表示
 *      （削除しない・実行前状態は99_シート表示状態バックアップ_一時に保存済み・
 *        restoreSheetVisibilityFromBackupで完全復元可）
 *   ② applyPhoneLeadingZeroFixWithBackup() … 01のD列0欠けを既存ツールで補修
 *      （01完全バックアップ+99_電話0補修結果_一時に明細）
 *   ③ 06_対応ログ D列の0欠け電話を先頭0付き文字列へ補正（このファイルで実装）
 *      （06完全バックアップ+D列以外不変検証+行数検証つき）
 *
 * 【検証】各工程後に実測検証。NGは即throw（以降の工程は未実行のまま停止）。
 * 【書込】シート表示状態 / 01のD列 / 06のD列 / バックアップ・結果ログのみ。
 * ========================================================== */

var QP1_LOG_PREFIX = '99_品質補修フェーズ1結果_';

/** 06のD列 0欠け電話補正（0付き文字列化）。戻り値=補正件数 */
function qp1Fix06Phones_(ss, logW){
  var sh6 = ss.getSheetByName(SHEET_LOG);
  if (!sh6 || sh6.getLastRow() < 2) throw new Error('[停止] 06が見つからない/データなし');
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_06対応ログ_電話補修前バックアップ_' + stamp;
  if (ss.getSheetByName(bkName)) throw new Error('[停止] 同名バックアップが既に存在: ' + bkName);

  var last0 = sh6.getLastRow();
  var lastCol = sh6.getLastColumn();
  var n = last0 - 1;
  var dBefore = sh6.getRange(2, 4, n, 1).getDisplayValues();
  var othersBefore = JSON.stringify(sh6.getRange(2, 1, n, 3).getDisplayValues()) +
                     JSON.stringify(sh6.getRange(2, 5, n, lastCol - 4).getDisplayValues());

  sh6.copyTo(ss).setName(bkName);

  // 0欠け判定: 表示値がハイフン無し9〜10桁で先頭が1-9 → 先頭に0を付けて文字列化
  var fixed = 0;
  for (var i = 0; i < n; i++){
    var v = String(dBefore[i][0] || '').trim();
    if (/^[1-9][0-9]{8,9}$/.test(v)){
      var cell = sh6.getRange(i + 2, 4);
      cell.setNumberFormat('@');
      cell.setValue('0' + v);
      fixed++;
    }
  }
  SpreadsheetApp.flush();

  // 検証
  var errs = [];
  var dAfter = sh6.getRange(2, 4, n, 1).getDisplayValues();
  var remain = 0;
  for (var j = 0; j < n; j++){
    var b = String(dBefore[j][0] || '').trim(), a = String(dAfter[j][0] || '').trim();
    if (/^[1-9][0-9]{8,9}$/.test(b)){
      if (a !== '0' + b){ errs.push('06のD' + (j + 2) + 'の補正結果が不正(' + a + ')'); break; }
    } else if (a !== b){ errs.push('06のD' + (j + 2) + 'が意図せず変化(' + b + '→' + a + ')'); break; }
    if (/^[1-9][0-9]{8,9}$/.test(a)) remain++;
  }
  var othersAfter = JSON.stringify(sh6.getRange(2, 1, n, 3).getDisplayValues()) +
                    JSON.stringify(sh6.getRange(2, 5, n, lastCol - 4).getDisplayValues());
  if (othersAfter !== othersBefore) errs.push('06のD列以外が変化');
  var lastNow = sh6.getLastRow();
  if (lastNow < last0) errs.push('06の行数が減少(' + last0 + '→' + lastNow + ')');
  if (remain !== 0) errs.push('0欠け表示が' + remain + '件残存');
  logW([['③06電話補正', '補正' + fixed + '件 / 残存' + remain + '件 / 行数' + last0 + '→' + lastNow + (lastNow > last0 ? '(実行中の追記あり・元範囲は無傷)' : '') + ' / バックアップ=' + bkName, errs.length ? 'NG: ' + errs.join(' / ') : 'OK']]);
  if (errs.length) throw new Error('[停止] ③06電話補正の検証NG: ' + errs.join(' / ') + '。バックアップ=' + bkName);
  return fixed;
}

/** 品質補修フェーズ1（①シート整理→②01電話0補修→③06電話補正） */
function runQualityPhase1_20260706(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var logName = QP1_LOG_PREFIX + stamp;
  if (ss.getSheetByName(logName)) throw new Error('[中止] 同名ログが既に存在: ' + logName);
  var out = ss.insertSheet(logName);
  var lr = 1;
  var logW = function(a){ var w = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < w) c.push(''); return c; }); out.getRange(lr, 1, nn.length, w).setValues(nn); lr += nn.length; };
  logW([['品質補修フェーズ1 結果', '生成: ' + stamp]]);

  // ---- ① シート整理（表示/非表示のみ・削除なし） ----
  hideCleanupSheets();
  var visible = ss.getSheets().filter(function(s){ return !s.isSheetHidden(); }).map(function(s){ return s.getName(); });
  var keepMiss = KEEP_VISIBLE_SHEETS.filter(function(n){ return visible.indexOf(n) < 0; });
  var extra = visible.filter(function(n){ return KEEP_VISIBLE_SHEETS.indexOf(n) < 0 && n !== logName; });
  logW([['①シート整理', '表示' + visible.length + '枚 / 非表示' + (ss.getSheets().length - visible.length) + '枚 / 復元=restoreSheetVisibilityFromBackup(記録先: ' + VISBACKUP_SHEET + ')', (keepMiss.length || extra.length) ? 'NG: KEEP未表示[' + keepMiss.join('、') + '] 想定外表示[' + extra.join('、') + ']' : 'OK']]);
  if (keepMiss.length || extra.length) throw new Error('[停止] ①シート整理の検証NG。復元はrestoreSheetVisibilityFromBackupで可能');

  // ---- ② 01の電話0補修（既存ツール・バックアップ付き） ----
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var n1 = sh1.getLastRow() - 1;
  var before01 = sh1.getRange(2, COL.phone, n1, 1).getDisplayValues().filter(function(r){ return /^[1-9][0-9]{8,9}$/.test(String(r[0] || '').trim()); }).length;
  applyPhoneLeadingZeroFixWithBackup();
  var after01 = sh1.getRange(2, COL.phone, n1, 1).getDisplayValues().filter(function(r){ return /^[1-9][0-9]{8,9}$/.test(String(r[0] || '').trim()); }).length;
  logW([['②01電話0補修', '0欠け表示 ' + before01 + '件→' + after01 + '件（明細と01バックアップ名は99_電話0補修結果_一時を参照）', after01 === 0 ? 'OK' : '注意: ' + after01 + '件残存(補修候補外=要個別確認)']]);

  // ---- ③ 06の電話補正 ----
  qp1Fix06Phones_(ss, logW);

  logW([['総合判定', 'フェーズ1完了（①表示整理 ②01電話 ③06電話）']]);
  ss.toast('品質補修フェーズ1 完了。ログ=' + logName, '品質補修', 8);
  return logName;
}
