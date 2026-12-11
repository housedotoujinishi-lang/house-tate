/* ============================================================
 * kpi_dist_format_fix_20260709.js — 11 初動スピード分布 件数行の書式修正（2026-07-09 承認済み）
 *
 * 対象: 11_KPIダッシュボードの「■ 初動スピード分布」件数行(B〜G)の表示書式のみ。
 * 旧レイアウトの%書式が残り「21」が「2100.00%」表示になっているのを整数表示に直す。
 * 【変更しないもの】値・集計ロジック・率行・カード・01/02/03/06/13・連絡先・トリガー
 * 【安全】11をcopyToバックアップ→setNumberFormat('0')のみ→値の前後一致検証→結果シート
 * ========================================================== */

function runKpiDistFormatFix_20260709(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_KPI分布件数書式修正前バックアップ_' + stamp;
  var resName = '99_KPI分布件数書式修正結果_' + stamp;
  [bkName, resName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートあり(無変更): ' + n); });
  var nz = function(v){ return String(v == null ? '' : v).trim(); };

  var sh11 = ss.getSheetByName('11_KPIダッシュボード');
  if (!sh11) throw new Error('[中止] 11が見つかりません(無変更)');

  // ---- 分布セクションの件数行を特定 ----
  var scan = sh11.getRange(6, 1, 10, 7).getDisplayValues();
  var countRow = -1;
  for (var i = 0; i < scan.length; i++){
    if (nz(scan[i][0]).indexOf('■ 初動スピード分布') === 0){ countRow = 6 + i + 2; break; }   // 見出し+1=ヘッダー, +2=件数行
  }
  if (countRow < 0) throw new Error('[中止] 分布セクションが見つかりません(無変更)');
  if (nz(sh11.getRange(countRow, 1).getDisplayValue()) !== '件数(以内=累計)') throw new Error('[中止] 件数行の位置が想定外(A' + countRow + '=' + nz(sh11.getRange(countRow, 1).getDisplayValue()) + ')(無変更)');
  var rateRow = countRow + 1;

  // ---- 実行前スナップショット ----
  var valBefore = JSON.stringify(sh11.getRange(countRow, 1, 2, 7).getValues());          // 件数行+率行の実値
  var dispCountBefore = sh11.getRange(countRow, 1, 1, 7).getDisplayValues()[0].map(nz);
  var dispRateBefore = sh11.getRange(rateRow, 1, 1, 7).getDisplayValues()[0].map(nz);
  var e2Before = nz(sh11.getRange('E2').getDisplayValue());
  var cardBefore = JSON.stringify(sh11.getRange(4, 1, 2, 10).getDisplayValues());
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var rows01 = sh1.getLastRow();
  var core01 = JSON.stringify(sh1.getRange(1, 1, rows01, 32).getDisplayValues());
  var fp = function(sheetName, a1){ var s = ss.getSheetByName(sheetName); return s ? JSON.stringify(s.getRange(a1).getDisplayValues()) : '(シートなし)'; };
  var sh6 = ss.getSheetByName(SHEET_LOG);
  var rows06 = sh6 ? sh6.getLastRow() : -1;
  var fpAll = fp('02_今日の営業指示', 'A1:C1') + fp(SHEET_ACTION, 'B5') + fp(SHEET_ACTION, 'Z1') + fp('13_反響テキスト登録', 'A1:C5');
  var trigBefore = ScriptApp.getProjectTriggers().map(function(t){ return t.getHandlerFunction(); }).sort().join(',');

  // ---- バックアップ ----
  try { var bk = sh11.copyTo(ss); bk.setName(bkName); try { bk.hideSheet(); } catch (e) {} }
  catch (e1){ throw new Error('[中止] 11バックアップ失敗: ' + e1.message + '(無変更)'); }

  // ---- 書式のみ適用(ここからthrowしない) ----
  var note = [];
  try { sh11.getRange(countRow, 2, 1, 6).setNumberFormat('0'); }
  catch (e2){ note.push('書式適用失敗: ' + e2.message); }
  SpreadsheetApp.flush();

  // ---- 検証 ----
  var errs = [];
  var valAfter = JSON.stringify(sh11.getRange(countRow, 1, 2, 7).getValues());
  if (valAfter !== valBefore) errs.push('⚠件数/率行の実値が変化');
  var dispCountAfter = sh11.getRange(countRow, 1, 1, 7).getDisplayValues()[0].map(nz);
  var dispRateAfter = sh11.getRange(rateRow, 1, 1, 7).getDisplayValues()[0].map(nz);
  var pctLeft = dispCountAfter.slice(1).filter(function(v){ return v.indexOf('%') >= 0; });
  if (pctLeft.length) errs.push('件数行に%表示が残存(' + pctLeft.join(',') + ')');
  if (JSON.stringify(dispRateAfter) !== JSON.stringify(dispRateBefore)) errs.push('⚠率行の表示が変化');
  if (nz(sh11.getRange('E2').getDisplayValue()) !== e2Before) errs.push('⚠E2が変化');
  if (JSON.stringify(sh11.getRange(4, 1, 2, 10).getDisplayValues()) !== cardBefore) errs.push('⚠カードが変化');
  if (sh1.getLastRow() !== rows01 || JSON.stringify(sh1.getRange(1, 1, rows01, 32).getDisplayValues()) !== core01) errs.push('⚠01が変化');
  if ((sh6 ? sh6.getLastRow() : -1) !== rows06) errs.push('⚠06が変化');
  if (fp('02_今日の営業指示', 'A1:C1') + fp(SHEET_ACTION, 'B5') + fp(SHEET_ACTION, 'Z1') + fp('13_反響テキスト登録', 'A1:C5') !== fpAll) errs.push('⚠02/03/13が変化');
  var trigAfter = ScriptApp.getProjectTriggers().map(function(t){ return t.getHandlerFunction(); }).sort().join(',');
  if (trigAfter !== trigBefore) errs.push('⚠トリガーが変化');
  var refK = 0;
  sh11.getRange(1, 1, sh11.getLastRow(), Math.min(sh11.getLastColumn(), 12)).getDisplayValues().forEach(function(rr){ rr.forEach(function(v){ if (/#REF!|#ERROR!|#N\/A|#DIV/.test(nz(v))) refK++; }); });
  if (refK) errs.push('11に#REF/エラー' + refK + '件');
  if (note.length) errs.push(note.join(' / '));

  // ---- 結果シート ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['KPI分布件数書式修正 結果', '生成: ' + stamp, '判定', errs.length ? '要確認' : 'OK']]);
  w([['バックアップ', bkName + '(非表示・復元用)', '変更範囲', '11のB' + countRow + ':G' + countRow + ' 表示書式のみ(値不変)']]);
  w([['件数行(修正前)', dispCountBefore.join(' / ')]]);
  w([['件数行(修正後)', dispCountAfter.join(' / ')]]);
  w([['率行(不変確認)', dispRateAfter.join(' / ')]]);
  w([['実値の前後一致', valAfter === valBefore ? '一致(値変更なし)' : '⚠不一致', 'E2/カード', errs.filter(function(e){ return /E2|カード/.test(e); }).length ? '⚠変化' : '不変']]);
  w([['01/02/03/06/13', errs.filter(function(e){ return /01|02|03|06|13/.test(e); }).length ? '⚠変化あり' : '不変', 'トリガー', trigAfter === trigBefore ? '不変' : '⚠変化']]);
  w([['Google連絡先', '不触(本ランナーはPeople API不使用)', '#REF/エラー', refK + '件']]);
  w([['検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 420); } catch (e3) {}
  ss.toast(errs.length ? '要確認: ' + errs[0] : '書式修正完了: 件数行=' + dispCountAfter.slice(1).join('/'), '分布書式修正', 8);
  return { errs: errs, countRow: countRow, after: dispCountAfter, sheet: resName };
}
