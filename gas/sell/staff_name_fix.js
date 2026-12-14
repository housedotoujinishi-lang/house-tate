/* ============================================================
 * staff_name_fix.js — 担当者名の記録修正（2026-07-05 新設）
 *
 * 【問題】03のB6(担当者)が空欄のままアクションを記録すると、共有Googleアカウントの
 *         メールアドレス(housedo.toujinishi@gmail.com)がそのまま06ログの担当者に残る
 *         (実績108件)。誰が対応したか追えない。
 *
 * 【対策】
 *   1. staffDisplayName_ : メールアドレス→担当者名の変換+顧客担当者(01のH列)フォールバック。
 *      applyAction_(コード.js)から1行で呼ばれる（コード.js側は1行追加のみ）。
 *   2. setupStaffSelectorB6_20260705 : 03のB6に担当者プルダウン(杤岡/芳村・自由入力も許可)を
 *      設置し、B6が空欄なら「杤岡」を初期値として入れる。実行前に03をバックアップ。
 *   3. cleanStaffEmailIn06Log_20260705 : 06ログの担当者列にある共有メールアドレス表記を
 *      「杤岡」へ一括置換（過去分の清掃・別途承認で実行）。実行前に06をバックアップ。
 * ========================================================== */

/** 共有アカウントのメール→担当者名（すべて小文字キーで定義） */
var STAFF_EMAIL_MAP = { 'housedo.toujinishi@gmail.com': '杤岡' };
/** B6プルダウンの担当者候補（自由入力も許可するので他の名前も手入力可能）
 *  【2026-07-18 最終安定化】6名に統一（杤岡・安見・佐野・冨永・伴・芳村）。 */
var STAFF_LIST = ['杤岡', '冨永', '伴', '芳村'];   // 【2026-12-14】退職の安見・佐野を外す（過去ログの名前はそのまま）

/**
 * 担当者の表示名を解決する。
 *   - B6等で名前が入っていればそのまま
 *   - メールアドレスなら STAFF_EMAIL_MAP で変換
 *   - 変換できないメールなら、その顧客の担当者(01のH列)にフォールバック
 *   - それも無ければ元の値のまま（情報を失わない）
 * @param {string} staff 現在の担当者候補（名前 or メール or 空）
 * @param {Array}  rowVals 01の該当顧客行の値配列（applyAction_のcurrent。省略可）
 */
function staffDisplayName_(staff, rowVals){
  var s = String(staff == null ? '' : staff).trim();
  if (s === '' || s.indexOf('@') < 0) return s;            // 空 or 既に名前 → そのまま
  var mapped = STAFF_EMAIL_MAP[s.toLowerCase()];
  if (mapped) return mapped;
  if (rowVals){
    var h = String(rowVals[COL.staff - 1] == null ? '' : rowVals[COL.staff - 1]).trim();
    if (h) return h;
  }
  return s;
}

/** 03のB6に担当者プルダウンを設置し、空欄なら「杤岡」を初期値に入れる（03バックアップ付き） */
function setupStaffSelectorB6_20260705(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  if (!sh3) throw new Error('[中止] 03が見つかりません');

  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var backupName = '99_03顧客対応画面_担当者PD設置前バックアップ_' + stamp;
  if (ss.getSheetByName(backupName)) throw new Error('[中止] 同名バックアップが既に存在: ' + backupName);

  // 事前スナップショット（B5/B6/Z/AA と B5入力規則の無傷検証用）
  var b5Before = sh3.getRange('B5').getDisplayValue();
  var b5DvBefore = (sh3.getRange('B5').getDataValidation() != null);
  var b6Before = sh3.getRange('B6').getDisplayValue();
  var zBefore = JSON.stringify(sh3.getRange('Z2:AA135').getDisplayValues());

  sh3.copyTo(ss).setName(backupName);

  // B6: プルダウン（リスト外の自由入力も許可）＋空欄なら初期値「杤岡」
  var rule = SpreadsheetApp.newDataValidation().requireValueInList(STAFF_LIST, true).setAllowInvalid(true).build();
  sh3.getRange('B6').setDataValidation(rule);
  if (b6Before === '') sh3.getRange('B6').setValue(STAFF_LIST[0]);
  SpreadsheetApp.flush();

  // 検証（B5とZ/AA候補が無傷であること）
  var errs = [];
  if (sh3.getRange('B5').getDisplayValue() !== b5Before) errs.push('B5が変化');
  if ((sh3.getRange('B5').getDataValidation() != null) !== b5DvBefore) errs.push('B5入力規則が変化');
  if (JSON.stringify(sh3.getRange('Z2:AA135').getDisplayValues()) !== zBefore) errs.push('Z/AA候補が変化');
  var b6After = sh3.getRange('B6').getDisplayValue();
  if (b6Before !== '' && b6After !== b6Before) errs.push('B6の既存値が変化(' + b6Before + '→' + b6After + ')');
  if (errs.length) throw new Error('[停止] 検証NG: ' + errs.join(' / ') + '。バックアップ=' + backupName);

  ss.toast('B6に担当者プルダウン(' + STAFF_LIST.join('/') + ')を設置。現在値=' + b6After + '。バックアップ=' + backupName, '担当者PD設置 完了', 8);
  return backupName;
}

/** 06ログの担当者列の共有メールアドレス表記を「杤岡」へ一括置換（06バックアップ付き・別途承認で実行） */
function cleanStaffEmailIn06Log_20260705(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh6 = ss.getSheetByName(SHEET_LOG);
  if (!sh6 || sh6.getLastRow() < 2) throw new Error('[中止] 06が見つからない/データなし');

  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var backupName = '99_06対応ログ_担当者清掃前バックアップ_' + stamp;
  if (ss.getSheetByName(backupName)) throw new Error('[中止] 同名バックアップが既に存在: ' + backupName);

  var n = sh6.getLastRow() - 1;
  var rng = sh6.getRange(2, 2, n, 1);                        // B列=担当者
  var before = rng.getValues();
  var targetMail = 'housedo.toujinishi@gmail.com';
  var hit = 0;
  var after = before.map(function(r){
    var v = String(r[0] == null ? '' : r[0]).trim();
    if (v.toLowerCase() === targetMail){ hit++; return ['杤岡']; }
    return [r[0]];
  });
  if (hit === 0){ ss.toast('置換対象0件（既に清掃済み）。06未変更・バックアップ作成なし', '担当者清掃', 8); return '対象なし'; }

  var otherColsBefore = JSON.stringify(sh6.getRange(2, 3, n, Math.max(sh6.getLastColumn() - 2, 1)).getDisplayValues());
  sh6.copyTo(ss).setName(backupName);
  rng.setValues(after);
  SpreadsheetApp.flush();

  // 検証: B列の置換件数どおり・他列不変・行数不変
  var check = sh6.getRange(2, 2, n, 1).getValues();
  var remain = check.filter(function(r){ return String(r[0] || '').trim().toLowerCase() === targetMail; }).length;
  var errs = [];
  if (remain !== 0) errs.push('メール表記が' + remain + '件残存');
  if (sh6.getLastRow() - 1 !== n) errs.push('行数が変化');
  if (JSON.stringify(sh6.getRange(2, 3, n, Math.max(sh6.getLastColumn() - 2, 1)).getDisplayValues()) !== otherColsBefore) errs.push('担当者列以外が変化');
  if (errs.length) throw new Error('[停止] 検証NG: ' + errs.join(' / ') + '。バックアップ=' + backupName);

  ss.toast(hit + '件を「杤岡」へ置換。他列不変。バックアップ=' + backupName, '担当者清掃 完了', 8);
  return backupName;
}
