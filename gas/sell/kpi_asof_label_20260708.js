/* ============================================================
 * kpi_asof_label_20260708.js — 11_KPI 集計基準日時ラベル表示（2026-07-08 承認済み）
 *
 * E1が空→「集計基準日時」ラベルを設定。E2の既存日時値は保持し書式で強調(太字・色)。
 * F1に注記「※KPIはこの日時時点の集計です」。KPI数値・再集計は一切しない。
 * 【安全設計】
 *   - 書込前ガード: 11存在/E1が空(または既に集計基準日時)/E2に日時値がある
 *     /A1=追客KPIダッシュボード を確認。崩れていたら無変更で停止
 *   - 11全体copyToバックアップ
 *   - 変更はE1(ラベル)・E2(書式のみ・値保持)・F1(注記)の最大3セル
 *   - 書込後はthrowしない。E2値の前後不変・#REF不在・KPI値(A5等)不変を検証
 * ========================================================== */

function runKpiAsOfLabel_20260708(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_KPI基準日時表示_修正前バックアップ_' + stamp;
  var resName = '99_KPI基準日時表示_修正結果_' + stamp;
  if (ss.getSheetByName(bkName) || ss.getSheetByName(resName)) throw new Error('[中止] 同名シートあり(無変更)');
  var nz = function(v){ return String(v == null ? '' : v).trim(); };

  var kpi = ss.getSheetByName('11_KPIダッシュボード');
  if (!kpi) throw new Error('[中止] 11_KPIダッシュボードなし(無変更)');

  // ---- 書込前ガード ----
  var a1 = nz(kpi.getRange('A1').getDisplayValue());
  var oldE1 = nz(kpi.getRange('E1').getDisplayValue());
  var e2disp = nz(kpi.getRange('E2').getDisplayValue());
  var e2val = kpi.getRange('E2').getValue();
  var oldF1 = nz(kpi.getRange('F1').getDisplayValue());
  if (a1 !== '追客KPIダッシュボード') throw new Error('[中止] A1が「' + a1 + '」(期待=追客KPIダッシュボード)。レイアウト前提が違うため無変更で停止');
  if (oldE1 !== '' && oldE1 !== '集計基準日時' && oldE1 !== '最終更新日時') throw new Error('[中止] E1に想定外の値「' + oldE1 + '」。無変更で停止');
  if (!e2disp || !/20\d{2}/.test(e2disp)) throw new Error('[中止] E2に日時値が見当たらない(現=' + e2disp + ')。無変更で停止');
  if (oldF1 !== '' && oldF1.indexOf('KPIはこの日時') < 0) throw new Error('[中止] F1に既存の値「' + oldF1 + '」。上書きしないため無変更で停止');

  // KPI数値スナップショット(A4:H8=カード見出し/値・担当者別冒頭)で前後比較
  var snapRange = kpi.getRange(4, 1, Math.min(5, kpi.getLastRow() - 3), Math.min(kpi.getLastColumn(), 10));
  var kpiSnap = snapRange.getDisplayValues();

  // ---- バックアップ ----
  var bk = kpi.copyTo(ss);
  bk.setName(bkName);
  try { bk.hideSheet(); } catch (e0) {}

  // ---- 変更(以降throwしない) ----
  var note = [], changed = [];
  try { kpi.getRange('E1').setValue('集計基準日時').setFontWeight('bold'); changed.push('E1=集計基準日時(ラベル)'); } catch (e1){ note.push('E1失敗:' + e1.message); }
  try { kpi.getRange('E2').setFontWeight('bold').setFontColor('#1f3a6e').setBackground('#dce6f5'); changed.push('E2=書式強調(太字/紺字/薄青地・値は保持)'); } catch (e2){ note.push('E2書式失敗:' + e2.message); }
  try { kpi.getRange('F1').setValue('※KPIはこの日時時点の集計です').setFontColor('#666666'); changed.push('F1=注記'); } catch (e3){ note.push('F1失敗:' + e3.message); }
  SpreadsheetApp.flush();

  // ---- 検証 ----
  var errs = [];
  var newE1 = nz(kpi.getRange('E1').getDisplayValue());
  var newE2disp = nz(kpi.getRange('E2').getDisplayValue());
  var newE2val = kpi.getRange('E2').getValue();
  var newF1 = nz(kpi.getRange('F1').getDisplayValue());
  if (newE1 !== '集計基準日時') errs.push('E1ラベルが' + newE1);
  if (newE2disp !== e2disp) errs.push('⚠E2の日時表示が変化(' + e2disp + '→' + newE2disp + ')');
  var e2Same = (e2val instanceof Date && newE2val instanceof Date) ? (e2val.getTime() === newE2val.getTime()) : (String(e2val) === String(newE2val));
  if (!e2Same) errs.push('⚠E2の実値が変化');
  if (/#REF!|#ERROR!|#N\/A|#NAME\?/.test(newE1 + newE2disp + newF1)) errs.push('エラー表示発生');
  // KPI数値不変
  var kpiSnap2 = kpi.getRange(4, 1, kpiSnap.length, kpiSnap[0].length).getDisplayValues();
  var kpiDiff = 0;
  for (var r = 0; r < kpiSnap.length; r++){ for (var c = 0; c < kpiSnap[r].length; c++){ if (kpiSnap[r][c] !== kpiSnap2[r][c]) kpiDiff++; } }
  if (kpiDiff) errs.push('KPI数値が' + kpiDiff + 'セル変化');

  // ---- 結果シート ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['KPI 集計基準日時ラベル表示 結果', '生成: ' + stamp, '判定', errs.length ? '要確認' : 'OK']]);
  w([['E1 変更前', oldE1 || '(空)', 'E1 変更後', newE1]]);
  w([['E2 値(変更前)', e2disp, 'E2 値(変更後)', newE2disp + (newE2disp === e2disp ? '(維持)' : '(⚠変化)')]]);
  w([['E2 書式変更', '太字・紺字(#1f3a6e)・薄青地(#dce6f5)。日時値は不変', 'F1 注記', newF1 || '(なし)']]);
  w([['変更セル一覧', changed.join(' / ') || '(なし)', 'KPI数値', kpiDiff === 0 ? '不変(A4:H8比較)' : '⚠' + kpiDiff + 'セル変化']]);
  w([['refreshKpiDashboard', '未実行(再集計せず・既存E2日時をそのまま表示)', '01書き戻し', 'なし']]);
  w([['バックアップ', bkName + '(非表示・11全体copyTo)', '影響範囲', '11の表示のみ。01/02/03/06/13・KPI数値・数式参照元は不変']]);
  w([['#REF/エラー', /#/.test(newE1 + newE2disp + newF1) ? 'あり' : 'なし', '備考', note.join(' / ') || 'なし']]);
  w([['検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(E1ラベル追加・E2日時維持・KPI数値不変・エラーなし)']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 320); out.setColumnWidth(4, 320); } catch (e4) {}
  ss.toast(errs.length ? '要確認: ' + errs.join('/') : '完了: E1=集計基準日時/E2=' + newE2disp + '(強調)', 'KPI基準日時', 10);
  return { e1: newE1, e2: newE2disp, kpiDiff: kpiDiff, backup: bkName, sheet: resName, errs: errs };
}
