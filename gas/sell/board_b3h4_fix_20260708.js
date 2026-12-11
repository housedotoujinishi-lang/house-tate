/* ============================================================
 * board_b3h4_fix_20260708.js — 00_操作盤 B3/H4 修正（2026-07-08 承認済み）
 *
 * B3「本日対応」=0(T列に存在しない"本日対応"をCOUNTIF)→02_本日対応リスト連動へ。
 * H4「メール希望」=0(廃れた概念)→SMS/メール作業数(02_SMSメール処理リスト)連動へ、
 *   ラベルG4も「メール希望」→「SMS/メール」に変更。
 * ⚠H4はA列が数字(優先)のためCOUNTIF"?*"では0になる→B列(顧客名=テキスト)を対象にする。
 * 【安全設計】
 *   - 書込前ガード: 00存在/B3・H4が現行の旧数式/02本日対応リストB1=顧客選択名/
 *     02SMSメールB2=顧客名/G4=メール希望 を確認、崩れていたら無変更で停止
 *   - 00全体をcopyToバックアップ
 *   - 変更はB3・H4・G4の3セルのみ。書込後はthrowしない(結果シート必ず作成)
 *   - 適用後: B3=本日対応リスト実件数・H4=SMSリスト実件数の一致、#REF/#ERROR不在を検証
 * ========================================================== */

function runBoardB3H4Fix_20260708(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_00操作盤_B3H4修正前バックアップ_' + stamp;
  var resName = '99_00操作盤_B3H4修正結果_' + stamp;
  if (ss.getSheetByName(bkName) || ss.getSheetByName(resName)) throw new Error('[中止] 同名シートあり(無変更)');
  var nz = function(v){ return String(v == null ? '' : v).trim(); };

  var sh00 = ss.getSheetByName('00_操作盤');
  if (!sh00) throw new Error('[中止] 00_操作盤なし(無変更)');
  var shT = ss.getSheetByName('02_本日対応リスト');
  var shM = ss.getSheetByName('02_SMSメール処理リスト');
  if (!shT || !shM) throw new Error('[中止] 02_本日対応リスト/02_SMSメール処理リストが見つからない(無変更)');

  // ---- 書込前ガード ----
  var oldB3 = nz(sh00.getRange('B3').getFormula()) || '(値のみ)';
  var oldH4 = nz(sh00.getRange('H4').getFormula()) || '(値のみ)';
  var oldG4 = nz(sh00.getRange('G4').getDisplayValue());
  var a3 = nz(sh00.getRange('A3').getDisplayValue());
  if (a3 !== '本日対応') throw new Error('[中止] A3ラベルが「' + a3 + '」(期待=本日対応)。レイアウト前提が違うため無変更で停止');
  if (oldB3.indexOf('COUNTIF') < 0 || oldB3.indexOf('本日対応') < 0) throw new Error('[中止] B3が想定の旧数式でない(現=' + oldB3 + ')。無変更で停止');
  if (oldH4.indexOf('COUNTIF') < 0 || oldH4.indexOf('メール希望') < 0) throw new Error('[中止] H4が想定の旧数式でない(現=' + oldH4 + ')。無変更で停止');
  if (oldG4 !== 'メール希望') throw new Error('[中止] G4ラベルが「' + oldG4 + '」(期待=メール希望)。無変更で停止');
  // 02のヘッダー確認
  var tB1 = nz(shT.getRange('B1').getDisplayValue());
  if (tB1 !== '顧客選択名') throw new Error('[中止] 02_本日対応リストB1が「' + tB1 + '」(期待=顧客選択名)。無変更で停止');
  var mB2 = nz(shM.getRange('B2').getDisplayValue());
  if (mB2 !== '顧客名') throw new Error('[中止] 02_SMSメール処理リストB2が「' + mB2 + '」(期待=顧客名)。無変更で停止');

  // ---- 期待件数を実データから算出(非空テキスト) ----
  var countNonEmpty = function(sh, col, startRow){
    var lr = sh.getLastRow();
    if (lr < startRow) return 0;
    var d = sh.getRange(startRow, col, lr - startRow + 1, 1).getDisplayValues();
    var n = 0; d.forEach(function(r){ if (nz(r[0])) n++; }); return n;
  };
  var expToday = countNonEmpty(shT, 2, 2);   // 02本日対応 B2:B
  var expSms = countNonEmpty(shM, 2, 3);     // 02SMSメール B3:B(顧客名)

  // B3/H4が他セルから参照されていないか(00内の数式スキャン)
  var RN = Math.min(sh00.getLastRow(), 40), CN = Math.min(Math.max(sh00.getLastColumn(), 11), 15);
  var allF = sh00.getRange(1, 1, RN, CN).getFormulas();
  var refB3 = 0, refH4 = 0;
  allF.forEach(function(rr, ri){ rr.forEach(function(f, ci){ if (!f) return; if (ri === 2 && ci === 1) return; if (ri === 3 && ci === 7) return; if (/\bB3\b/.test(f)) refB3++; if (/\bH4\b/.test(f)) refH4++; }); });

  // ---- バックアップ ----
  var bk = sh00.copyTo(ss);
  bk.setName(bkName);
  try { bk.hideSheet(); } catch (e0) {}

  // ---- 修正(以降throwしない) ----
  var note = [];
  var newB3 = "=COUNTIF('02_本日対応リスト'!B2:B1000,\"?*\")";
  var newH4 = "=COUNTIF('02_SMSメール処理リスト'!B3:B1000,\"?*\")";  // A列は数字のためB列(顧客名)を対象
  var newG4 = 'SMS/メール';
  try { sh00.getRange('B3').setFormula(newB3); } catch (e1){ note.push('B3設定失敗:' + e1.message); }
  try { sh00.getRange('H4').setFormula(newH4); } catch (e2){ note.push('H4設定失敗:' + e2.message); }
  try { sh00.getRange('G4').setValue(newG4); } catch (e3){ note.push('G4ラベル設定失敗:' + e3.message); }
  SpreadsheetApp.flush();

  // ---- 検証 ----
  var b3Disp = nz(sh00.getRange('B3').getDisplayValue());
  var h4Disp = nz(sh00.getRange('H4').getDisplayValue());
  var g4Disp = nz(sh00.getRange('G4').getDisplayValue());
  var errs = [];
  if (/#REF!|#ERROR!|#N\/A|#NAME\?/.test(b3Disp)) errs.push('B3がエラー表示(' + b3Disp + ')');
  if (/#REF!|#ERROR!|#N\/A|#NAME\?/.test(h4Disp)) errs.push('H4がエラー表示(' + h4Disp + ')');
  if (b3Disp !== String(expToday)) errs.push('B3=' + b3Disp + 'が本日対応リスト件数' + expToday + 'と不一致');
  if (h4Disp !== String(expSms)) errs.push('H4=' + h4Disp + 'がSMSメールリスト件数' + expSms + 'と不一致');
  if (g4Disp !== newG4) errs.push('G4ラベルが' + g4Disp);
  // A3ラベル不変
  if (nz(sh00.getRange('A3').getDisplayValue()) !== '本日対応') errs.push('A3が変化');

  // ---- 結果シート ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['00_操作盤 B3/H4 修正結果', '生成: ' + stamp, '判定', errs.length ? '要確認' : 'OK']]);
  w([['B3 旧数式', oldB3, 'B3 新数式', newB3]]);
  w([['B3 修正後表示', b3Disp, '02_本日対応リスト件数', expToday + '(' + (b3Disp === String(expToday) ? '一致' : '不一致') + ')']]);
  w([['H4 旧数式', oldH4, 'H4 新数式', newH4 + ' ※A列は数字(優先)のためB列顧客名を対象に補正']]);
  w([['H4 修正後表示', h4Disp, '02_SMSメール処理リスト件数', expSms + '(' + (h4Disp === String(expSms) ? '一致' : '不一致') + ')']]);
  w([['G4ラベル', oldG4 + ' → ' + g4Disp, 'ラベル変更', oldG4 !== g4Disp ? 'あり(メール希望→SMS/メール)' : 'なし']]);
  w([['変更セル一覧', 'B3(数式)/H4(数式)/G4(ラベル) の3セルのみ', 'B3/H4の被参照', refB3 + refH4 === 0 ? 'なし(終端表示セル)' : '⚠B3被参照' + refB3 + '/H4被参照' + refH4]]);
  w([['バックアップ', bkName + '(非表示・00全体copyTo)', '影響範囲', '00の表示のみ。01/02/03/06/11/13・他数式の参照元は不変']]);
  w([['#REF/エラー', (/#/.test(b3Disp) || /#/.test(h4Disp)) ? 'あり' : 'なし', '備考', note.join(' / ') || 'なし']]);
  w([['検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(B3=本日対応リスト一致・H4=SMSリスト一致・エラーなし・A3/他数式不変)']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 340); out.setColumnWidth(4, 340); } catch (e4) {}
  ss.toast(errs.length ? '要確認: ' + errs.join('/') : '修正完了: B3=' + b3Disp + '/H4=' + h4Disp + '(ラベルSMS/メール)', '00修正', 10);
  return { b3: b3Disp, h4: h4Disp, expToday: expToday, expSms: expSms, backup: bkName, sheet: resName, errs: errs };
}
