/* ============================================================
 * hangup_reject_20260711.js — ① 着信拒否チェックBOX（2026-07-11 承認済み）
 *
 * 【目的】03_顧客対応画面から「着信拒否」を簡単に記録できるようにする。
 *   - 03の実施アクション欄(A15:A19ラベル/B15:B19チェック)の直下に
 *       A20=「着信拒否」ラベル / B20=着信拒否チェックボックス を新設。
 *   - 登録時(handleAction_)にB20がONなら:
 *       ① 06_対応ログのメモに「実施: 着信拒否」を残す(既存の実施メモ機構に相乗り)
 *       ② 01_顧客ステータス管理 の通電状況(J)を「着信拒否」に更新(callStatusOverride)
 *       ③ 登録後B20をクリアし、B14に「着信拒否を記録しました」を表示
 *     ※追客停止/完了/初回架電/再架電へは自動変更しない(通電状況Jのみ更新)。
 *
 * 【正式候補化】通電状況(01!J)には従来入力規則が無いため、
 *   setupCallStatusCandidate_20260711() で「実データの既存値 ∪ 標準候補 ∪ 着信拒否」を
 *   リスト外入力許可(allowInvalid=true)のプルダウンとして J2:J1000 に設定する
 *   (既存値は一切書き換えない・担当者H列と同じ非破壊方式)。
 *
 * 【既存への配慮】PERFORMED_CHECK_CELLS(B15:B19)や既存の自己テストには手を付けず、
 *   着信拒否は独立した専用セル/リーダーとして追加する。
 * ========================================================== */

/* ===== 着信拒否セル/文言 ===== */
var HANGUP_REJECT_CELL = 'B20';          // 着信拒否チェックボックス
var HANGUP_LABEL_CELL  = 'A20';          // ラベルセル
var HANGUP_LABEL_TEXT   = '着信拒否を確認';   // 【2026-07-18 最終安定化】「着信拒否した」→「着信拒否を確認」
var HANGUP_STATUS_VALUE = '着信拒否';    // 01通電状況(J)に書く値 / 実施メモの表記
var HANGUP_DONE_MSG     = '着信拒否を記録しました';

/* ===== 通電状況(J)の標準候補(実データ由来 + 着信拒否) ===== */
var CALL_STATUS_STANDARD = ['通電済み', '不通', '未通電', '未架電', '番号誤り', 'メール希望', '連絡不要', HANGUP_STATUS_VALUE];

/** 03の着信拒否チェック(B20)を読む。true/false */
function readHangupReject_(sheet){
  try { return sheet.getRange(HANGUP_REJECT_CELL).getValue() === true; }
  catch (e) { return false; }
}

/** 03の着信拒否チェック(B20)をクリア */
function clearHangupReject_(sheet){
  try { sheet.getRange(HANGUP_REJECT_CELL).setValue(false); } catch (e) {}
}

/* ============================================================
 * ①-a 03に着信拒否チェックボックス(A20ラベル/B20チェック)を設置
 *   バックアップ + 設置エリア空検証 + 無傷検証 + 結果ログ付き
 * ========================================================== */
function setupHangupRejectCheckbox_20260711(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  if (!sh3) throw new Error('[中止] 03が見つかりません(無変更)');

  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var isCb = function(a1){ var dv = sh3.getRange(a1).getDataValidation(); return !!(dv && String(dv.getCriteriaType()) === 'CHECKBOX'); };

  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName  = '99_03着信拒否チェックBOX追加前バックアップ_' + stamp;
  var resName = '99_着信拒否チェックBOX追加結果_' + stamp;
  [bkName, resName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートあり(無変更): ' + n); });

  // ---- 1) 前提配置の検証(既存レイアウト B15:B19 が想定どおりか) ----
  var curLabels = sh3.getRange('A15:A19').getDisplayValues().map(function(r){ return nz(r[0]); });
  if (JSON.stringify(curLabels) !== JSON.stringify(PERFORMED_LABEL_TEXTS)) {
    throw new Error('[中止] A15:A19ラベルが想定外(' + curLabels.join('/') + ')。先に架電速度レイアウト(A15:A19)が必要(無変更)');
  }
  for (var ci = 15; ci <= 19; ci++){ if (!isCb('B' + ci)) throw new Error('[中止] B' + ci + 'がチェックボックスでない(無変更)'); }

  // ---- 2) 設置エリア(A20/B20)が空であることの検証 ----
  if (nz(sh3.getRange(HANGUP_LABEL_CELL).getDisplayValue()) !== '' || sh3.getRange(HANGUP_LABEL_CELL).getFormula() !== '') {
    throw new Error('[中止] ' + HANGUP_LABEL_CELL + 'に既存データあり(無変更)');
  }
  if (nz(sh3.getRange(HANGUP_REJECT_CELL).getDisplayValue()) !== '' || isCb(HANGUP_REJECT_CELL) || sh3.getRange(HANGUP_REJECT_CELL).getFormula() !== '') {
    throw new Error('[中止] ' + HANGUP_REJECT_CELL + 'が空でない/既にチェックボックス(無変更)');
  }

  // ---- 3) 無傷検証用スナップショット ----
  var snapB    = sh3.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|');
  var b5Dv     = (sh3.getRange('B5').getDataValidation() != null);
  var snapZ    = JSON.stringify(sh3.getRange('Z1:AA135').getDisplayValues());
  var snapMail = sh3.getRange('B23').getFormula() + '|' + sh3.getRange('B24').getFormula() + '|' + sh3.getRange('A27').getFormula();
  var snapLabels5 = JSON.stringify(sh3.getRange('A15:A19').getDisplayValues());
  var cb5Before = 0; PERFORMED_CHECK_CELLS.forEach(function(a1){ if (isCb(a1)) cb5Before++; });
  var histStart = findHistoryStartRow_(sh3);
  var snapHist  = JSON.stringify(sh3.getRange(histStart, 1, 10, 10).getDisplayValues());
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var rows01 = sh1.getLastRow();
  var snap01 = JSON.stringify(sh1.getRange(1, 1, rows01, 32).getDisplayValues());
  var sh6 = ss.getSheetByName(SHEET_LOG);
  var rows06 = sh6 ? sh6.getLastRow() : -1;
  var trigBefore = ScriptApp.getProjectTriggers().map(function(tr){ return tr.getHandlerFunction(); }).sort().join(',');

  // ---- 4) バックアップ→設置 ----
  try { var bk = sh3.copyTo(ss); bk.setName(bkName); try { bk.hideSheet(); } catch (e) {} }
  catch (eB){ throw new Error('[中止] 03バックアップ失敗: ' + eB.message + '(無変更)'); }

  var note = [];
  try {
    // A20ラベル(B15:B19と同じ体裁)
    sh3.getRange(HANGUP_LABEL_CELL).setValue(HANGUP_LABEL_TEXT)
      .setFontColor('#000000').setFontWeight('normal').setBackground('#fde3e3')
      .setBorder(true, true, true, true, false, false, '#e0a3a3', SpreadsheetApp.BorderStyle.SOLID);
    // B20チェックボックス
    var b20 = sh3.getRange(HANGUP_REJECT_CELL);
    b20.insertCheckboxes();
    b20.setValue(false).setBackground('#fde3e3')
      .setBorder(true, true, true, true, false, false, '#e0a3a3', SpreadsheetApp.BorderStyle.SOLID);
    b20.setNote('着信拒否: ✓を入れて登録すると、06メモに「実施: 着信拒否」を残し、01の通電状況を「着信拒否」に更新します。追客停止や完了へは自動変更しません。登録後は自動クリアされます。');
  } catch (eT){ note.push('設置エラー: ' + String(eT && eT.message).slice(0, 100)); }
  SpreadsheetApp.flush();

  // ---- 5) 検証 ----
  var errs = [];
  if (nz(sh3.getRange(HANGUP_LABEL_CELL).getDisplayValue()) !== HANGUP_LABEL_TEXT) errs.push('A20ラベル不一致');
  if (!isCb(HANGUP_REJECT_CELL)) errs.push('B20チェックボックス未設置');
  if (sh3.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|') !== snapB) errs.push('⚠B5〜B9が変化');
  if ((sh3.getRange('B5').getDataValidation() != null) !== b5Dv) errs.push('⚠B5入力規則が変化');
  if (JSON.stringify(sh3.getRange('Z1:AA135').getDisplayValues()) !== snapZ) errs.push('⚠Z/AA候補が変化');
  if ((sh3.getRange('B23').getFormula() + '|' + sh3.getRange('B24').getFormula() + '|' + sh3.getRange('A27').getFormula()) !== snapMail) errs.push('⚠メール数式が変化');
  if (JSON.stringify(sh3.getRange('A15:A19').getDisplayValues()) !== snapLabels5) errs.push('⚠A15:A19ラベルが変化');
  var cb5After = 0; PERFORMED_CHECK_CELLS.forEach(function(a1){ if (isCb(a1)) cb5After++; });
  if (cb5After !== cb5Before) errs.push('⚠B15:B19チェック数が変化(' + cb5Before + '→' + cb5After + ')');
  if (JSON.stringify(sh3.getRange(histStart, 1, 10, 10).getDisplayValues()) !== snapHist) errs.push('⚠履歴表示が変化');
  if (sh1.getLastRow() !== rows01 || JSON.stringify(sh1.getRange(1, 1, rows01, 32).getDisplayValues()) !== snap01) errs.push('⚠01が変化');
  if ((sh6 ? sh6.getLastRow() : -1) !== rows06) errs.push('⚠06が変化');
  var trigAfter = ScriptApp.getProjectTriggers().map(function(tr){ return tr.getHandlerFunction(); }).sort().join(',');
  if (trigAfter !== trigBefore) errs.push('⚠トリガーが変化');
  if (note.length) errs.push(note.join(' / '));

  // ---- 6) 結果ログ ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['① 着信拒否チェックBOX 追加結果', '生成: ' + stamp, '判定', errs.length ? '要確認' : 'OK']]);
  w([['設置位置', 'A20=「' + HANGUP_LABEL_TEXT + '」ラベル / B20=着信拒否チェックボックス(実施アクション欄B15:B19の直下)']]);
  w([['登録時の挙動', 'B20がON→06メモに「実施: ' + HANGUP_STATUS_VALUE + '」/ 01通電状況(J)を「' + HANGUP_STATUS_VALUE + '」に更新 / 登録後B20クリア+B14に「' + HANGUP_DONE_MSG + '」']]);
  w([['自動変更しないもの', '追客停止・完了・初回架電/再架電・次回対応日/内容(通電状況Jのみ更新)']]);
  w([['バックアップ', bkName + '(非表示・復元用)']]);
  w([['不変検証', errs.filter(function(e2){ return e2.indexOf('⚠') === 0; }).length ? '⚠変化あり: ' + errs.join(' / ') : 'OK(B5〜B9/Z・AA/メール数式/A15:A19/履歴/01/06/トリガー すべて不変)']]);
  w([['ロールバック', 'A20とB20をクリア(チェックボックス削除)。' + bkName + 'からも復元可']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 520); } catch (e5) {}

  if (errs.length) throw new Error('[停止] 設置後検証NG: ' + errs.join(' / ') + '。バックアップ=' + bkName);
  ss.toast('着信拒否チェックBOXを設置しました(A20/B20)。ログ=' + resName, '① 着信拒否', 8);
  return { errs: errs, sheet: resName, backup: bkName };
}

/* ============================================================
 * ①-b 通電状況(01!J)に「着信拒否」を正式候補として追加
 *   実データの既存値 ∪ 標準候補 ∪ 着信拒否 を、リスト外入力許可の
 *   プルダウンとして J2:J1000 に設定(既存値は一切書き換えない)。
 * ========================================================== */
function setupCallStatusCandidate_20260711(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1) throw new Error('[中止] 01が見つかりません(無変更)');
  if (sh1.getMaxRows() < 1000) throw new Error('[中止] 01が' + sh1.getMaxRows() + '行のためJ2:J1000に適用できません(行追加は別承認)。無変更');

  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName  = '99_01通電状況候補追加前バックアップ_' + stamp;
  var resName = '99_通電状況候補_着信拒否追加結果_' + stamp;
  [bkName, resName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートあり(無変更): ' + n); });

  // ---- 1) 実データの既存J値を収集(重複排除・非破壊) ----
  var last1 = sh1.getLastRow();
  var jDisp = sh1.getRange(2, COL.callStatus, Math.max(last1 - 1, 1), 1).getDisplayValues();
  var live = [];
  jDisp.forEach(function(r){ var v = nz(r[0]); if (v && live.indexOf(v) < 0) live.push(v); });
  // 候補 = 標準候補 ∪ 実データ値 (着信拒否を含む)。順序は標準候補→実データの残り
  var cand = CALL_STATUS_STANDARD.slice();
  live.forEach(function(v){ if (cand.indexOf(v) < 0) cand.push(v); });

  // ---- 2) 無傷検証用スナップショット(J列の実値) ----
  var jBefore = sh1.getRange(2, COL.callStatus, Math.max(last1 - 1, 1), 1).getValues().map(function(r){ return String(r[0]); });

  // ---- 3) バックアップ→入力規則設定(値は書き換えない) ----
  sh1.copyTo(ss).setName(bkName);
  var rule = SpreadsheetApp.newDataValidation().requireValueInList(cand, true).setAllowInvalid(true).build();
  sh1.getRange('J2:J1000').setDataValidation(rule);
  SpreadsheetApp.flush();

  // ---- 4) 検証(J値が1つも変わっていないこと / 規則に着信拒否が含まれること) ----
  var errs = [];
  var jAfter = sh1.getRange(2, COL.callStatus, Math.max(last1 - 1, 1), 1).getValues().map(function(r){ return String(r[0]); });
  for (var i = 0; i < jBefore.length; i++){ if (jBefore[i] !== jAfter[i]){ errs.push('J' + (i + 2) + 'の値が変化(' + jBefore[i] + '→' + jAfter[i] + ')'); break; } }
  var dvJ2 = sh1.getRange('J2').getDataValidation();
  var okList = false, gotList = [];
  if (dvJ2 && String(dvJ2.getCriteriaType()) === 'VALUE_IN_LIST'){ gotList = dvJ2.getCriteriaValues()[0]; okList = gotList.indexOf(HANGUP_STATUS_VALUE) >= 0 && dvJ2.getAllowInvalid() === true; }
  if (!okList) errs.push('J2の入力規則に着信拒否が無い/リスト外許可でない');

  // ---- 5) 結果ログ ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['通電状況(J)候補「着信拒否」追加結果', '生成: ' + stamp, '判定', errs.length ? 'NG' : 'OK']]);
  w([['適用範囲', '01!J2:J1000(入力規則のみ・リスト外入力許可=true)']]);
  w([['候補一覧', cand.join(' / ')]]);
  w([['実データ既存値', live.length ? live.join(' / ') : '(なし)']]);
  w([['既存値不変', errs.filter(function(e2){ return /値が変化/.test(e2); }).length ? '⚠変化あり' : 'OK(J列の実値は一切変更なし)']]);
  w([['バックアップ', bkName]]);
  w([['ロールバック', '01!J2:J1000の入力規則を削除(setDataValidation(null))。既存値は不変のため復元不要。' + bkName + 'からも復元可']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 520); } catch (e5) {}

  if (errs.length) throw new Error('[停止] 適用後検証NG: ' + errs.join(' / ') + '。バックアップ=' + bkName);
  ss.toast('通電状況の候補に「着信拒否」を追加(J2:J1000・リスト外許可)。ログ=' + resName, '① 通電状況候補', 8);
  return { errs: errs, sheet: resName, backup: bkName, candidates: cand };
}
