/* ============================================================
 * view_polish_20260706.js — 02本日の見た目整理+営業ビュー再生成（2026-07-06 新設）
 *
 * 【処理】
 *   ①02_本日対応リストの表示整理(値・数式・行は不変更):
 *     - バックアップ(copyTo)
 *     - 列非表示: B顧客選択名/E売却理由/G対応段階/J次の狙い/M注意点
 *       + Q列以降に管理列(対応種別/本日やること/電話対応要否/メール対応要否/
 *         推奨メール種別/電話目的/対応メモ/優先度)があれば非表示
 *       ※P列「対応画面へ」は03へのジャンプ運用ボタンのため表示維持
 *     - 列幅調整・1行目固定・I列折り返し
 *     - 条件付き書式を追加(既存ルールは保持): 放置日数L≧7=赤太字 /
 *       通電状況F: 不通=橙背景・未架電=灰背景・通電済み=緑背景
 *   ②02_今日の営業指示・02_初回架電キャンペーンを再生成
 *     (night_ops2の改修済みビルダー: 電話列'@'書式で0保持+区分色分け)
 *   ③検証: 02本日の件数/A2数式/03候補の不変、両ビューの電話0始まり全件
 * ========================================================== */

function runViewPolish_20260706(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var shT = ss.getSheetByName(SHEET_TODAY);
  if (!shT) throw new Error('[中止] 02本日が見つかりません');
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var stamp = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_02本日_表示整理前バックアップ_' + stamp;
  var logName = '99_表示整理結果_' + stamp;
  [bkName, logName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートが既に存在: ' + n); });

  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var keys = function(){ return shT.getRange(2, 2, Math.max(shT.getLastRow() - 1, 1), 1).getDisplayValues().map(function(r){ return nz(r[0]); }).filter(function(v){ return v; }); };
  var beforeKeys = keys();
  var beforeFormula = shT.getRange('A2').getFormula();
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  var zBefore = sh3 ? JSON.stringify(sh3.getRange('Z2:AA135').getDisplayValues()) : '';

  // ---- ①バックアップ→02本日の表示整理 ----
  shT.copyTo(ss).setName(bkName);
  var lastColT = shT.getLastColumn();
  var headersT = shT.getRange(1, 1, 1, lastColT).getDisplayValues()[0].map(nz);
  var hideFixed = [2, 5, 7, 10, 13];   // B/E/G/J/M
  var MGMT_RE = /^(対応種別|本日やること|本日対応種別|電話対応要否|メール対応要否|推奨メール種別|電話目的|対応メモ|優先度)$/;
  var hidden = [], keptExtra = [];
  hideFixed.forEach(function(c){ shT.hideColumns(c); hidden.push(columnToLetter_(c) + ':' + headersT[c - 1]); });
  for (var c = 17; c <= lastColT; c++){
    var h = headersT[c - 1];
    if (!h) continue;
    if (MGMT_RE.test(h)){ shT.hideColumns(c); hidden.push(columnToLetter_(c) + ':' + h); }
    else keptExtra.push(columnToLetter_(c) + ':' + h);
  }
  try {
    shT.setFrozenRows(1);
    shT.setColumnWidth(1, 50);    // A対応順
    shT.setColumnWidth(3, 110);   // C顧客名
    shT.setColumnWidth(4, 135);   // D電話
    shT.setColumnWidth(6, 90);    // F通電
    shT.setColumnWidth(8, 115);   // H現在ST
    shT.setColumnWidth(9, 300);   // Iやること
    shT.setColumnWidth(11, 70);   // K担当者
    shT.setColumnWidth(12, 70);   // L放置日数
    shT.setColumnWidth(14, 150);  // N完了後ボタン
    shT.setColumnWidth(15, 55);   // O元行
    shT.getRange('I2:I301').setWrap(true);
  } catch (e) {}
  // 条件付き書式の追加(既存は保持)
  var rules = shT.getConditionalFormatRules();
  rules.push(SpreadsheetApp.newConditionalFormatRule().whenNumberGreaterThanOrEqualTo(7).setFontColor('#b00000').setBold(true).setRanges([shT.getRange('L2:L301')]).build());
  rules.push(SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('不通').setBackground('#fce4d6').setRanges([shT.getRange('F2:F301')]).build());
  rules.push(SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('未架電').setBackground('#efefef').setRanges([shT.getRange('F2:F301')]).build());
  rules.push(SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('通電済み').setBackground('#e2f0e5').setRanges([shT.getRange('F2:F301')]).build());
  shT.setConditionalFormatRules(rules);
  SpreadsheetApp.flush();

  // ①検証(値・数式・03候補の不変)
  var errs = [];
  var afterKeys = keys();
  if (afterKeys.length !== beforeKeys.length) errs.push('02本日の件数が変化(' + beforeKeys.length + '→' + afterKeys.length + ')');
  if (shT.getRange('A2').getFormula() !== beforeFormula) errs.push('A2数式が変化');
  if (sh3 && JSON.stringify(sh3.getRange('Z2:AA135').getDisplayValues()) !== zBefore) errs.push('03のZ/AA候補が変化');
  if (errs.length) throw new Error('[停止] ①02本日整理の検証NG: ' + errs.join(' / ') + '。バックアップ=' + bkName);

  // ---- ②営業ビュー再生成(電話'@'+色分け) ----
  var rows01 = n2Read01_(ss);
  var log06 = n2Read06_(ss);
  var todaySet = {};
  afterKeys.forEach(function(k){ todaySet[k] = true; });
  var bCount = n2BuildCampaign_(ss, rows01, log06, today, stamp);
  var eRes = n2BuildInstructions_(ss, rows01, log06, todaySet, today, stamp);
  SpreadsheetApp.flush();

  // ③電話番号の0始まり検証(両ビュー全件)
  var badPhones = function(sheetName, col, startRow){
    var sh = ss.getSheetByName(sheetName);
    if (!sh || sh.getLastRow() < startRow) return { total: 0, bad: 0 };
    var vals = sh.getRange(startRow, col, sh.getLastRow() - startRow + 1, 1).getDisplayValues().map(function(r){ return nz(r[0]); }).filter(function(v){ return v; });
    var bad = vals.filter(function(v){ return /^[1-9][0-9]{8,9}$/.test(v.replace(/-/g, '')); }).length;
    return { total: vals.length, bad: bad };
  };
  var pE = badPhones('02_今日の営業指示', 4, 4);
  var pB = badPhones('02_初回架電キャンペーン', 4, 3);
  if (pE.bad || pB.bad) errs.push('電話0欠けが残存(営業指示' + pE.bad + '/キャンペーン' + pB.bad + ')');

  // ---- 結果ログ ----
  var out = ss.insertSheet(logName);
  out.getRange(1, 1, 8, 4).setValues([
    ['表示整理+営業ビュー再生成 結果', '生成: ' + stamp, '判定', errs.length ? 'NG' : 'OK'],
    ['02本日バックアップ', bkName, '02本日件数', beforeKeys.length + '→' + afterKeys.length],
    ['非表示にした列', hidden.join('、') || '(なし)', 'P列(対応画面へ)', '03ジャンプ運用のため表示維持'],
    ['Q列以降で残した列', keptExtra.join('、') || '(なし)', '', ''],
    ['営業指示', eRes.total + '件(' + eRes.countsStr + ')', '電話0欠け', pE.bad + '/' + pE.total + '件'],
    ['初回架電キャンペーン', bCount + '件', '電話0欠け', pB.bad + '/' + pB.total + '件'],
    ['検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(02本日件数不変・A2数式不変・03候補不変・電話0欠けゼロ)', '', ''],
    ['ロールバック', '02本日の表示: 列の再表示+条件付き書式の削除で戻る(値不変のためデータ復元不要)。' + bkName + 'も参照可', '', '']
  ]);
  if (errs.length) throw new Error('[停止] 検証NG: ' + errs.join(' / ') + '。バックアップ=' + bkName);
  ss.toast('表示整理完了: 02本日' + afterKeys.length + '件 / 営業指示' + eRes.total + '件 / キャンペーン' + bCount + '件・電話0欠けゼロ', '表示整理', 8);
  return logName;
}
