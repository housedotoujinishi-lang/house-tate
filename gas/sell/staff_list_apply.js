/* ============================================================
 * staff_list_apply.js — 担当者リストへ「芳村」追加（2026-07-05 新設）
 *
 * 【処理内容】
 *   1. 01_顧客ステータス管理 H2:H1000 の入力規則を
 *      独立リスト[杤岡/安見/佐野/冨永/伴/芳村]・リスト外入力許可 で再設定
 *      （現状はH2:H500に5名リスト・H501以降規則なし → 範囲拡張を兼ねる）
 *   2. 07_マスタ設定 G7 に「芳村」を追記（G2:G6の既存5名は不変）
 *
 * 【書き込み】上記2点+バックアップ2枚+99ログのみ。既存値(H列含む)は一切変更しない。
 * 【安全弁】
 *   - 実行前検証: 現在のH2規則が実測どおり(5名+許可)か / H500とH2の規則一致 /
 *     H501が規則なし / 07のG7が空欄 / 1つでもズレたら書き込み前にthrow
 *   - 01の総行数が1000行未満の場合は行追加せずthrow（行追加は別承認）
 *   - 実行後検証: H2/H500/H501/H1000に6名+許可 / H列既存値全件不変 /
 *     01全体の値(数式セル除く)不変 / 07はG7以外不変 / NGはthrow
 * 【ロールバック】01のH2:H1000を旧5名リスト(許可)で再設定 + 07のG7をクリア。
 *   バックアップ: 99_01担当者規則変更前バックアップ_日時 / 99_07マスタ_芳村追加前バックアップ_日時
 * ========================================================== */

var STAFF_OLD_LIST = ['杤岡', '安見', '佐野', '冨永', '伴'];
var STAFF_NEW_LIST = ['杤岡', '安見', '佐野', '冨永', '伴', '芳村'];

/** 規則が「指定リスト+リスト外許可」の独立リストかを判定 */
function slaRuleMatches_(rule, list){
  if (!rule) return false;
  try {
    if (String(rule.getCriteriaType()) !== 'VALUE_IN_LIST') return false;
    var cv = rule.getCriteriaValues() || [];
    var vals = (cv[0] || []).map(function(v){ return String(v).trim(); });
    if (vals.length !== list.length) return false;
    for (var i = 0; i < list.length; i++){ if (vals.indexOf(list[i]) < 0) return false; }
    return rule.getAllowInvalid() === true;
  } catch (e) { return false; }
}

/** 担当者リストへ「芳村」追加（01のH列規則をH2:H1000へ6名で再設定+07のG7追記） */
function addYoshimuraToStaffList_20260705(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var sh7 = ss.getSheetByName('07_マスタ設定');
  if (!sh1) throw new Error('[中止] 01が見つかりません');
  if (!sh7) throw new Error('[中止] 07_マスタ設定が見つかりません');

  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bk1Name = '99_01担当者規則変更前バックアップ_' + stamp;
  var bk7Name = '99_07マスタ_芳村追加前バックアップ_' + stamp;
  var logName = '99_担当者リスト追加結果_' + stamp;
  [bk1Name, bk7Name, logName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートが既に存在: ' + n); });

  // ---- 実行前検証（1つでもNGなら書き込みゼロで停止） ----
  if (sh1.getMaxRows() < 1000){
    throw new Error('[中止] 01の総行数が' + sh1.getMaxRows() + '行のためH2:H1000に適用できません。行追加が必要です（別承認）。01/07には書き込みません');
  }
  var ruleH2 = sh1.getRange('H2').getDataValidation();
  var ruleH500 = sh1.getRange('H500').getDataValidation();
  var ruleH501 = sh1.getRange('H501').getDataValidation();
  if (!slaRuleMatches_(ruleH2, STAFF_OLD_LIST)) throw new Error('[中止] H2の現規則が実測(5名リスト+リスト外許可)と不一致。再プレビュー要。書き込みません');
  if (!slaRuleMatches_(ruleH500, STAFF_OLD_LIST)) throw new Error('[中止] H500の現規則が実測と不一致。書き込みません');
  if (ruleH501 !== null) throw new Error('[中止] H501に想定外の規則あり。書き込みません');
  var g7 = String(sh7.getRange('G7').getValue() == null ? '' : sh7.getRange('G7').getValue()).trim();
  if (g7 !== '') throw new Error('[中止] 07のG7が空欄でない(現在値: ' + g7 + ')。書き込みません');

  // ---- 事前スナップショット ----
  var last1 = sh1.getLastRow();
  var lastCol1 = sh1.getLastColumn();
  var hBefore = sh1.getRange(2, 8, 999, 1).getValues();                       // H2:H1000の値
  var allBefore = sh1.getRange(1, 1, last1, lastCol1).getDisplayValues();     // 01全体(値不変検証用)
  var formulas1 = sh1.getRange(1, 1, last1, lastCol1).getFormulas();          // 数式セルは比較除外
  var g7Region = sh7.getRange('G1:G30').getDisplayValues();                   // 07のG列(G7以外不変検証用)

  // ---- バックアップ ----
  sh1.copyTo(ss).setName(bk1Name);
  sh7.copyTo(ss).setName(bk7Name);

  // ---- 適用（書込はこの2点のみ） ----
  var newRule = SpreadsheetApp.newDataValidation().requireValueInList(STAFF_NEW_LIST, true).setAllowInvalid(true).build();
  sh1.getRange('H2:H1000').setDataValidation(newRule);
  sh7.getRange('G7').setValue('芳村');
  SpreadsheetApp.flush();

  // ---- 実行後検証 ----
  var errs = [];
  ['H2', 'H500', 'H501', 'H1000'].forEach(function(a1){
    if (!slaRuleMatches_(sh1.getRange(a1).getDataValidation(), STAFF_NEW_LIST)) errs.push(a1 + 'の規則が6名リスト+許可になっていない');
  });
  var hAfter = sh1.getRange(2, 8, 999, 1).getValues();
  for (var i = 0; i < 999; i++){
    if (String(hBefore[i][0]) !== String(hAfter[i][0])){ errs.push('H' + (i + 2) + 'の値が変化'); break; }
  }
  var allAfter = sh1.getRange(1, 1, last1, lastCol1).getDisplayValues();
  outer:
  for (var r0 = 0; r0 < last1; r0++){
    for (var c0 = 0; c0 < lastCol1; c0++){
      if (formulas1[r0][c0] !== '') continue;
      if (allBefore[r0][c0] !== allAfter[r0][c0]){
        errs.push('01の' + columnToLetter_(c0 + 1) + (r0 + 1) + 'が意図せず変化(' + String(allBefore[r0][c0]).slice(0, 12) + '→' + String(allAfter[r0][c0]).slice(0, 12) + ')');
        break outer;
      }
    }
  }
  var g7After = sh7.getRange('G1:G30').getDisplayValues();
  for (var j = 0; j < 30; j++){
    var expected = (j === 6) ? '芳村' : String(g7Region[j][0]);
    if (String(g7After[j][0]) !== expected){ errs.push('07のG' + (j + 1) + 'が想定外(' + g7After[j][0] + ')'); break; }
  }

  // ---- 99ログ ----
  var out = ss.insertSheet(logName);
  var lr = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(lr, 1, nn.length, wd).setValues(nn); lr += nn.length; };
  w([['担当者リスト「芳村」追加 結果', '生成: ' + stamp, '判定', errs.length ? 'NG' : 'OK']]);
  w([['適用範囲', '01!H2:H1000(入力規則のみ)', '07変更', 'G7=芳村(1セルのみ)']]);
  w([['変更前候補', STAFF_OLD_LIST.join('、') + '(H2:H500・リスト外許可)', '変更後候補', STAFF_NEW_LIST.join('、') + '(H2:H1000・リスト外許可)']]);
  w([['バックアップ', bk1Name, '', bk7Name]]);
  w([['既存値不変確認', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(H列999セル一致・01全体の非数式セル一致・07はG7以外一致)']]);
  w([['ロールバック手順', '①01のH2:H1000をリスト[' + STAFF_OLD_LIST.join('、') + ']・リスト外許可で再設定 ②07のG7を空欄に戻す ③既存値は触らない(バックアップ2枚からも復元可)']]);

  if (errs.length) throw new Error('[停止] 適用後検証NG: ' + errs.join(' / ') + '。バックアップ=' + bk1Name + ' / ' + bk7Name);
  ss.toast('担当者リストに芳村を追加(H2:H1000・6名・リスト外許可維持)。ログ=' + logName, '担当者リスト追加 完了', 8);
  return logName;
}
