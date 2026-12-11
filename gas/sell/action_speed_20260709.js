/* ============================================================
 * action_speed_20260709.js — 03 実施アクション欄に架電速度プルダウン追加（2026-07-09 承認済み）
 *
 * 新レイアウト:
 *   A13:B13 = 実施アクション見出し(既存A13見出しは不変)
 *   A14     = 架電速度プルダウン(1分以内/3分以内/10分以内/30分以内/30分超/不明)
 *   B14     = 空欄(登録後の注意表示欄=PERFORMED_NOTE_CELL。旧A19から移設)
 *   A15:A19 = 実施ラベル(電話した/SMSした/メールした/留守電した/査定書送付した)
 *   B15:B19 = 実施チェックボックス
 * 【コード側(push済み)】PERFORMED_CHECK_CELLS=B15:B19 / NOTE=B14 / readCallSpeed_ /
 *   appendCallSpeedMemo_ / clearPerformedActions_がA14もクリア / handleAction_がメモに架電速度追記
 * 【不変】B5:B9・メール数式・N21・Z/AA・D/E,G/H,J/Kパネル・履歴・01/02/06/11/13・連絡先・トリガー
 * ========================================================== */

function runCallSpeedSetup_20260709(){
  // ---- 0) ロジック自己テスト(シートに触れない) ----
  var t = [];
  if (appendCallSpeedMemo_('', '1分以内') !== '架電速度: 1分以内') t.push('速度メモ1');
  if (appendCallSpeedMemo_('実施: 電話', '3分以内') !== '実施: 電話 / 架電速度: 3分以内') t.push('速度メモ2');
  if (appendCallSpeedMemo_('実施: 電話 / 本人不在', '不明') !== '実施: 電話 / 本人不在 / 架電速度: 不明') t.push('速度メモ3');
  if (appendCallSpeedMemo_('本人不在', '') !== '本人不在') t.push('速度メモ4(空speed)');
  if (buildPerformedMemo_(['電話', 'SMS'], '折返し待ち') !== '実施: 電話/SMS / 折返し待ち') t.push('実施メモ互換');
  if (JSON.stringify(PERFORMED_CHECK_CELLS) !== JSON.stringify(['B15','B16','B17','B18','B19'])) t.push('CB定数');
  if (PERFORMED_NOTE_CELL !== 'B14' || CALL_SPEED_CELL !== 'A14') t.push('NOTE/SPEED定数');
  if (t.length) throw new Error('[中止] 自己テストNG: ' + t.join('/') + '(無変更)');

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  if (!sh3) throw new Error('[中止] 03が見つかりません(無変更)');
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_03架電速度プルダウン追加前バックアップ_' + stamp;
  var resName = '99_03架電速度プルダウン追加結果_' + stamp;
  [bkName, resName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートあり(無変更): ' + n); });
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var isCb = function(a1){ var dv = sh3.getRange(a1).getDataValidation(); return !!(dv && String(dv.getCriteriaType()) === 'CHECKBOX'); };

  // ---- 1) 現配置の検証(想定外なら無変更で中止) ----
  var curLabels = sh3.getRange('A14:A18').getDisplayValues().map(function(r){ return nz(r[0]); });
  if (JSON.stringify(curLabels) !== JSON.stringify(PERFORMED_LABEL_TEXTS)) {
    throw new Error('[中止] A14:A18が想定外(' + curLabels.join('/') + ')。現配置=ラベルA14:A18を前提(無変更)');
  }
  for (var ci = 14; ci <= 18; ci++){ if (!isCb('B' + ci)) throw new Error('[中止] B' + ci + 'がチェックボックスでない(無変更)'); }
  var a19 = nz(sh3.getRange('A19').getDisplayValue());
  if (a19 !== '' && a19 !== PERFORMED_WARN_TEXT) throw new Error('[中止] A19に想定外の値「' + a19.slice(0, 20) + '」(無変更)');
  if (nz(sh3.getRange('B19').getDisplayValue()) !== '' || isCb('B19')) throw new Error('[中止] B19が空でない(無変更)');

  // ---- 2) 無傷検証用スナップショット ----
  var snapB = sh3.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|');
  var b5Dv = (sh3.getRange('B5').getDataValidation() != null);
  var snapZ = JSON.stringify(sh3.getRange('Z1:AA135').getDisplayValues());
  var snapMail = sh3.getRange('B23').getFormula() + '|' + sh3.getRange('B24').getFormula() + '|' + sh3.getRange('A27').getFormula() + '|' + nz(sh3.getRange('B23').getDisplayValue());
  var snapN21 = nz(sh3.getRange('N21').getDisplayValue());
  var snapPanel = JSON.stringify(sh3.getRange('D13:K19').getDisplayValues());
  var panelCb = 0;
  ['E', 'H', 'K'].forEach(function(col){ for (var r = 14; r <= 19; r++){ if (isCb(col + r)) panelCb++; } });
  var histStart = findHistoryStartRow_(sh3);
  var snapHist = JSON.stringify(sh3.getRange(histStart, 1, 10, 10).getDisplayValues());
  var trigBefore = ScriptApp.getProjectTriggers().map(function(tr){ return tr.getHandlerFunction(); }).sort().join(',');
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var rows01 = sh1.getLastRow();
  var snap01 = JSON.stringify(sh1.getRange(1, 1, rows01, 32).getDisplayValues());
  var sh6 = ss.getSheetByName(SHEET_LOG);
  var rows06 = sh6 ? sh6.getLastRow() : -1;

  // ---- 3) バックアップ→改修 ----
  try { var bk = sh3.copyTo(ss); bk.setName(bkName); try { bk.hideSheet(); } catch (e) {} }
  catch (eB){ throw new Error('[中止] 03バックアップ失敗: ' + eB.message + '(無変更)'); }

  var note = [];
  try {
    // ①ラベルを1行下げ A15:A19(スタイルも統一)
    sh3.getRange('A15:A19').setValues(PERFORMED_LABEL_TEXTS.map(function(x){ return [x]; }))
      .setFontColor('#000000').setFontWeight('normal').setBackground('#e9f0fa')
      .setBorder(true, true, true, true, false, false, '#b7c9e3', SpreadsheetApp.BorderStyle.SOLID);
    // ②B19に5個目のチェックボックス
    var b19 = sh3.getRange('B19');
    b19.insertCheckboxes();
    b19.setValue(false).setBackground('#e9f0fa').setBorder(true, true, true, true, false, false, '#b7c9e3', SpreadsheetApp.BorderStyle.SOLID);
    // ③A14=架電速度プルダウン
    var a14 = sh3.getRange('A14');
    a14.setDataValidation(null);
    a14.setValue('');
    a14.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(CALL_SPEED_OPTIONS, true).setAllowInvalid(false)
      .setHelpText('実際に架電したのは反響受付から何分後か(任意)。選ぶと06ログに「架電速度: …」が記録され、登録後に自動クリアされます').build());
    a14.setBackground('#fff3cc').setFontWeight('bold')
      .setBorder(true, true, true, true, false, false, '#b7c9e3', SpreadsheetApp.BorderStyle.SOLID);
    a14.setNote('架電速度(任意): 実際に電話したのは反響受付から何分後?選ぶと06ログのメモに「架電速度: 1分以内」のように記録されます。登録後は自動でクリアされます。');
    // ④B14: チェックボックス解除→注意表示欄(旧A19から移設)
    var b14 = sh3.getRange('B14');
    b14.setDataValidation(null);
    b14.setValue('');
    b14.setFontColor('#b00000').setFontWeight('bold').setBackground('#fff3cc')
      .setBorder(true, true, true, true, false, false, '#b7c9e3', SpreadsheetApp.BorderStyle.SOLID);
    b14.setNote('登録後の注意表示欄(不通系で電話のみの場合に警告が出ます)');
    // ⑤旧A19の注意表示書式は①でラベル用に上書き済み。旧警告文が残っていた場合も①の setValues で消えている
  } catch (eT){ note.push('改修エラー: ' + String(eT && eT.message).slice(0, 100)); }
  SpreadsheetApp.flush();

  // ---- 4) 検証 ----
  var errs = [];
  var newLabels = sh3.getRange('A15:A19').getDisplayValues().map(function(r){ return nz(r[0]); });
  if (JSON.stringify(newLabels) !== JSON.stringify(PERFORMED_LABEL_TEXTS)) errs.push('A15:A19ラベル不一致(' + newLabels.join('/') + ')');
  var cbN = 0;
  PERFORMED_CHECK_CELLS.forEach(function(a1){ if (isCb(a1)) cbN++; });
  if (cbN !== 5) errs.push('B15:B19チェックボックスが' + cbN + '個');
  if (isCb('B14')) errs.push('B14にチェックボックスが残存');
  var a14dv = sh3.getRange('A14').getDataValidation();
  var a14ok = false, a14list = [];
  if (a14dv && String(a14dv.getCriteriaType()) === 'VALUE_IN_LIST'){ a14list = a14dv.getCriteriaValues()[0]; a14ok = JSON.stringify(a14list) === JSON.stringify(CALL_SPEED_OPTIONS); }
  if (!a14ok) errs.push('A14プルダウン候補が想定外(' + a14list.join(',') + ')');
  if (nz(sh3.getRange('A14').getDisplayValue()) !== '') errs.push('A14が空欄でない');
  if (nz(sh3.getRange('B14').getDisplayValue()) !== '') errs.push('B14が空欄でない');
  if (sh3.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|') !== snapB) errs.push('⚠B5〜B9が変化');
  if ((sh3.getRange('B5').getDataValidation() != null) !== b5Dv) errs.push('⚠B5入力規則が変化');
  if (JSON.stringify(sh3.getRange('Z1:AA135').getDisplayValues()) !== snapZ) errs.push('⚠Z/AA候補が変化');
  if ((sh3.getRange('B23').getFormula() + '|' + sh3.getRange('B24').getFormula() + '|' + sh3.getRange('A27').getFormula() + '|' + nz(sh3.getRange('B23').getDisplayValue())) !== snapMail) errs.push('⚠メール作成エリアが変化');
  if (nz(sh3.getRange('N21').getDisplayValue()) !== snapN21) errs.push('⚠N21停止系警告が変化');
  if (JSON.stringify(sh3.getRange('D13:K19').getDisplayValues()) !== snapPanel) errs.push('⚠対応結果パネル(D〜K)が変化');
  var panelCbAfter = 0;
  ['E', 'H', 'K'].forEach(function(col){ for (var r = 14; r <= 19; r++){ if (isCb(col + r)) panelCbAfter++; } });
  if (panelCbAfter !== panelCb) errs.push('⚠パネルのチェックボックス数が変化(' + panelCb + '→' + panelCbAfter + ')');
  if (JSON.stringify(sh3.getRange(histStart, 1, 10, 10).getDisplayValues()) !== snapHist) errs.push('⚠履歴表示が変化');
  if (sh1.getLastRow() !== rows01 || JSON.stringify(sh1.getRange(1, 1, rows01, 32).getDisplayValues()) !== snap01) errs.push('⚠01が変化');
  if ((sh6 ? sh6.getLastRow() : -1) !== rows06) errs.push('⚠06が変化');
  var trigAfter = ScriptApp.getProjectTriggers().map(function(tr){ return tr.getHandlerFunction(); }).sort().join(',');
  if (trigAfter !== trigBefore) errs.push('⚠トリガーが変化');
  var refK = 0;
  sh3.getRange(1, 1, 60, 13).getDisplayValues().forEach(function(rr){ rr.forEach(function(v){ if (/#REF!|#ERROR!|#N\/A/.test(nz(v))) refK++; }); });
  if (refK) errs.push('03に#REF/エラー' + refK + '件');
  if (note.length) errs.push(note.join(' / '));

  // ---- 5) 結果シート ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['03架電速度プルダウン追加 結果', '生成: ' + stamp, '判定', errs.length ? '要確認' : 'OK']]);
  w([['バックアップ', bkName + '(非表示・復元用)', '自己テスト', '7件OK']]);
  w([['新レイアウト', 'A13見出し / A14=架電速度プルダウン(' + CALL_SPEED_OPTIONS.join('・') + ') / B14=注意表示欄 / A15:A19ラベル / B15:B19チェック']]);
  w([['コード変更', 'PERFORMED_CHECK_CELLS=B15:B19 / NOTE=A19→B14 / readCallSpeed_+appendCallSpeedMemo_新設 / clearPerformedActions_がA14もクリア / handleAction_がメモ末尾に「架電速度: …」追記']]);
  w([['A15:A19ラベル', newLabels.join(' / '), 'B15:B19チェック', cbN + '/5個']]);
  w([['A14候補', a14list.join(' / '), 'B14', isCb('B14') ? '⚠CB残存' : '注意表示欄(空欄)']]);
  w([['不変検証', 'B5〜B9/Z・AA/メール数式/N21/D〜Kパネル/履歴 = ' + (errs.filter(function(e2){ return e2.indexOf('⚠') === 0; }).length ? '⚠変化あり' : '全て不変')]]);
  w([['01/06', errs.filter(function(e2){ return /01|06/.test(e2); }).length ? '⚠変化' : '不変', 'トリガー/連絡先', (trigAfter === trigBefore ? 'トリガー不変' : '⚠変化') + '・連絡先不触(People API不使用)']]);
  w([['#REF/エラー', refK + '件', '検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 480); } catch (e5) {}
  ss.toast(errs.length ? '要確認: ' + errs[0] : '架電速度プルダウン設置完了(A14)。実施チェックはB15:B19へ', '架電速度', 8);
  return { errs: errs, sheet: resName, backup: bkName };
}
