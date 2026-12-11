/* ============================================================
 * action_checks_20260706.js — 03実施アクション欄（2026-07-06 新設）
 *
 * 【目的】電話/SMS/メール/留守電/査定書送付を「実際にやった行動」として分けて記録する。
 *   - 03のN14:N18にチェックボックス(O列にラベル)を新設
 *   - handleAction_が読み取り、06ログのメモ欄先頭に「実施: 電話/SMS」形式で付記
 *     (チェックされたものだけ。自動補完はしない。チェック0個なら従来どおり付記なし)
 *   - 不通系(架電・不通/折返し待ち)で電話のみ(SMS/メール未チェック)なら注意表示(登録は止めない)
 *   - 登録後にN14:N18をクリア。B6担当者・既存のB7/B8クリア仕様は不変
 *
 * 【セル配置】N13=見出し / N14:N18=チェック / O14:O18=ラベル / N20=注意表示
 *   (onEditのアクション監視はB/E/H列のみのためN列チェックでは発火しない)
 * 【06ログ】新列は追加せず、既存のメモ列(I)に付記する方式。
 * ========================================================== */

// 2026-07-09 架電速度対応レイアウト: 見出し=A13:B13 / A14=架電速度プルダウン / B14=注意・補足表示 /
//   ラベル=A15:A19 / cb=B15:B19 (従来のA14:A18/B14:B18から1行下げ・A19の注意表示はB14へ移設)
var PERFORMED_CHECK_CELLS = ['B15', 'B16', 'B17', 'B18', 'B19'];
var PERFORMED_LABELS = ['電話', 'SMS', 'メール', '留守電', '査定書送付'];
var PERFORMED_LABEL_TEXTS = ['電話した', 'SMSした', 'メールした', '留守電した', '査定書送付した'];
var PERFORMED_NOTE_CELL = 'B14';
var PERFORMED_HEADER_CELL = 'A13';
var CALL_SPEED_CELL = 'A14';
var CALL_SPEED_OPTIONS = ['1分以内', '3分以内', '10分以内', '30分以内', '30分超', '不明'];
var PERFORMED_NOCONTACT_ACTIONS = ['架電・不通', '折返し待ち'];
// 【2026-07-09】B14(幅152px)で読み切れるよう短文化。詳しい案内はtoast側で表示
var PERFORMED_WARN_TEXT = '⚠SMS/メール送信を推奨(理由をメモに)';
// 【2026-07-10】B14の常設ヒント(A14架電速度プルダウンのラベル代わり)。警告解除時はこの文言に戻す
var PERFORMED_NOTE_DEFAULT = '←架電速度(任意)';

/** 03の実施アクションチェックを読む(チェックされたラベルの配列) */
function readPerformedActions_(sheet){
  var out = [];
  for (var i = 0; i < PERFORMED_CHECK_CELLS.length; i++){
    try { if (sheet.getRange(PERFORMED_CHECK_CELLS[i]).getValue() === true) out.push(PERFORMED_LABELS[i]); } catch (e) {}
  }
  return out;
}

/** メモ先頭に実施表記を付ける: 「実施: 電話/SMS / 元メモ」 */
function buildPerformedMemo_(performed, memo){
  var head = '実施: ' + performed.join('/');
  var m = String(memo == null ? '' : memo).trim();
  return m ? (head + ' / ' + m) : head;
}

/** 不通系で電話のみ(SMS/メール未実施)なら注意が必要か */
function needsNoContactWarning_(actionName, performed){
  if (PERFORMED_NOCONTACT_ACTIONS.indexOf(String(actionName || '').trim()) < 0) return false;
  if (performed.indexOf('電話') < 0) return false;
  return performed.indexOf('SMS') < 0 && performed.indexOf('メール') < 0;
}

/** 03の架電速度プルダウン(A14)を読む。候補外・空欄は'' */
function readCallSpeed_(sheet){
  try {
    var v = String(sheet.getRange(CALL_SPEED_CELL).getDisplayValue() || '').trim();
    return CALL_SPEED_OPTIONS.indexOf(v) >= 0 ? v : '';
  } catch (e) { return ''; }
}

/** メモ末尾に「架電速度: 1分以内」を追記(speedが空なら何もしない) */
function appendCallSpeedMemo_(memo, speed){
  var m = String(memo == null ? '' : memo).trim();
  if (!speed) return m;
  return m ? (m + ' / 架電速度: ' + speed) : ('架電速度: ' + speed);
}

/** 実施アクションチェック(B15:B19)と架電速度(A14)を全クリア */
function clearPerformedActions_(sheet){
  PERFORMED_CHECK_CELLS.forEach(function(a1){ try { sheet.getRange(a1).setValue(false); } catch (e) {} });
  try { sheet.getRange(CALL_SPEED_CELL).setValue(''); } catch (e) {}
}

/** 03に実施アクション欄を設置(バックアップ+空きエリア検証+無傷検証つき)。冒頭でロジックの自己テストも実行 */
function setupPerformedActionChecks_20260706(){
  // ---- 0) ロジック自己テスト(シートに触れない) ----
  var t = [];
  if (buildPerformedMemo_(['電話'], '') !== '実施: 電話') t.push('memo組立1');
  if (buildPerformedMemo_(['電話', 'SMS'], '本人不在') !== '実施: 電話/SMS / 本人不在') t.push('memo組立2');
  if (buildPerformedMemo_(['メール', '査定書送付'], '') !== '実施: メール/査定書送付') t.push('memo組立3');
  if (needsNoContactWarning_('架電・不通', ['電話']) !== true) t.push('注意判定1');
  if (needsNoContactWarning_('架電・不通', ['電話', 'SMS']) !== false) t.push('注意判定2');
  if (needsNoContactWarning_('架電・不通', ['電話', 'メール']) !== false) t.push('注意判定3');
  if (needsNoContactWarning_('架電・通電', ['電話']) !== false) t.push('注意判定4(通電系)');
  if (needsNoContactWarning_('折返し待ち', ['電話']) !== true) t.push('注意判定5');
  if (needsNoContactWarning_('架電・不通', []) !== false) t.push('注意判定6(電話未チェック)');
  if (t.length) throw new Error('[中止] ロジック自己テストNG: ' + t.join(' / '));

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  if (!sh3) throw new Error('[中止] 03が見つかりません');
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_03顧客対応画面_実施アクション設置前バックアップ_' + stamp;
  var logName = '99_実施アクション設置結果_' + stamp;
  [bkName, logName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートが既に存在: ' + n); });

  // ---- 1) 設置エリア(N13:P20)が空であることの検証 ----
  var area = sh3.getRange('N13:P20');
  var areaVals = area.getValues();
  var areaFormulas = area.getFormulas();
  var occupied = [];
  areaVals.forEach(function(r, i){ r.forEach(function(v, j){ if (String(v == null ? '' : v).trim() !== '' || areaFormulas[i][j] !== '') occupied.push('N13:P20内の' + String.fromCharCode(78 + j) + (13 + i)); }); });
  if (occupied.length) throw new Error('[中止] 設置予定エリアに既存データあり: ' + occupied.slice(0, 5).join('、') + '。03には書き込みません');

  // ---- 2) 無傷検証用スナップショット ----
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var snapB = sh3.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|');
  var snapZ = JSON.stringify(sh3.getRange('Z1:AA135').getDisplayValues());
  var snapMail = sh3.getRange('B23').getFormula() + '|' + sh3.getRange('B24').getFormula() + '|' + sh3.getRange('A27').getFormula();
  var b5Dv = (sh3.getRange('B5').getDataValidation() != null);
  var b6Dv = (sh3.getRange('B6').getDataValidation() != null);
  var histStart = findHistoryStartRow_(sh3);
  var snapHist = JSON.stringify(sh3.getRange(histStart, 1, 10, 10).getDisplayValues());

  // ---- 3) バックアップ→設置 ----
  sh3.copyTo(ss).setName(bkName);
  sh3.getRange(PERFORMED_HEADER_CELL).setValue('実施アクション(やった行動に✓)').setFontWeight('bold').setFontColor('#ffffff').setBackground('#1f3864');
  sh3.getRange('O13:P13').setBackground('#1f3864');
  for (var i = 0; i < PERFORMED_CHECK_CELLS.length; i++){
    var cb = sh3.getRange(PERFORMED_CHECK_CELLS[i]);
    cb.insertCheckboxes();
    cb.setBackground('#e9f0fa').setBorder(true, true, true, true, false, false, '#b7c9e3', SpreadsheetApp.BorderStyle.SOLID);
    sh3.getRange('O' + (14 + i)).setValue(PERFORMED_LABEL_TEXTS[i]).setBackground('#e9f0fa')
      .setBorder(true, true, true, true, false, false, '#b7c9e3', SpreadsheetApp.BorderStyle.SOLID);
  }
  sh3.getRange(PERFORMED_NOTE_CELL).setFontColor('#b00000').setFontWeight('bold');
  try { sh3.setColumnWidth(14, 40); sh3.setColumnWidth(15, 150); } catch (e) {}
  SpreadsheetApp.flush();

  // ---- 4) 無傷検証 ----
  var errs = [];
  if (sh3.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|') !== snapB) errs.push('B5〜B9が変化');
  if (JSON.stringify(sh3.getRange('Z1:AA135').getDisplayValues()) !== snapZ) errs.push('Z/AA候補が変化');
  if ((sh3.getRange('B23').getFormula() + '|' + sh3.getRange('B24').getFormula() + '|' + sh3.getRange('A27').getFormula()) !== snapMail) errs.push('メール数式が変化');
  if ((sh3.getRange('B5').getDataValidation() != null) !== b5Dv) errs.push('B5入力規則が変化');
  if ((sh3.getRange('B6').getDataValidation() != null) !== b6Dv) errs.push('B6入力規則が変化');
  if (JSON.stringify(sh3.getRange(histStart, 1, 10, 10).getDisplayValues()) !== snapHist) errs.push('履歴表示が変化');
  var cbCount = 0;
  PERFORMED_CHECK_CELLS.forEach(function(a1){ var dv = sh3.getRange(a1).getDataValidation(); if (dv && String(dv.getCriteriaType()) === 'CHECKBOX') cbCount++; });
  if (cbCount !== 5) errs.push('チェックボックスが5個設置されていない(' + cbCount + ')');

  // ---- 5) 結果ログ ----
  var out = ss.insertSheet(logName);
  out.getRange(1, 1, 7, 4).setValues([
    ['03実施アクション欄 設置結果', '生成: ' + stamp, '判定', errs.length ? 'NG' : 'OK'],
    ['設置位置', 'N13見出し / N14:N18チェック / O14:O18ラベル(' + PERFORMED_LABEL_TEXTS.join('・') + ') / N20注意表示', '', ''],
    ['バックアップ', bkName, 'ロジック自己テスト', '9件すべてOK'],
    ['06ログ記録方式', '新列追加なし。メモ列(I)の先頭に「実施: 電話/SMS」形式で付記(チェックされたものだけ・チェック0個なら付記なし)', '', ''],
    ['注意表示', '不通系(架電・不通/折返し待ち)で電話のみの場合にN20+toastで注意(登録は止めない)。通電系は注意なし', '', ''],
    ['無傷検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(B5〜B9・Z/AA・メール数式・入力規則・履歴すべて不変/チェック5個設置)', '', ''],
    ['ロールバック', 'N13:P20をクリア+チェックボックス削除(値不変のため他の復元不要)。' + bkName + 'も参照可', '', '']
  ]);
  if (errs.length) throw new Error('[停止] 設置後検証NG: ' + errs.join(' / ') + '。バックアップ=' + bkName);
  ss.toast('実施アクション欄を設置しました(N13:O18)。ログ=' + logName, '実施アクション', 8);
  return logName;
}
