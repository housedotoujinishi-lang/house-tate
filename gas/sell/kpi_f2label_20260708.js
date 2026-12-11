/* ============================================================
 * kpi_f2label_20260708.js — 11_KPI F2に集計基準日時ラベル（2026-07-08 承認済み・案①）
 *
 * 1行目は結合バナーのためE1/F1は使わず、E2日時の右隣の結合外セルF2にラベルを追加。
 * F2 = 「← 集計基準日時（このKPIの計算時点）」。F2の1セルのみ書込。
 * 【安全設計】
 *   - 書込前ガード: 11存在/A1=追客KPIダッシュボード/E2に日時値/F2が空/F2が非結合
 *     を確認。崩れていたら無変更で停止
 *   - 11全体copyToバックアップ
 *   - 変更はF2のみ。書込後throwしない。A1/E2値/E2書式/KPI値の不変を検証
 * ========================================================== */

function runKpiF2Label_20260708(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_KPI基準日時F2ラベル_修正前バックアップ_' + stamp;
  var resName = '99_KPI基準日時F2ラベル_修正結果_' + stamp;
  if (ss.getSheetByName(bkName) || ss.getSheetByName(resName)) throw new Error('[中止] 同名シートあり(無変更)');
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var LABEL = '← 集計基準日時（このKPIの計算時点）';

  var kpi = ss.getSheetByName('11_KPIダッシュボード');
  if (!kpi) throw new Error('[中止] 11_KPIダッシュボードなし(無変更)');

  // ---- 書込前ガード ----
  var a1 = nz(kpi.getRange('A1').getDisplayValue());
  var e2disp = nz(kpi.getRange('E2').getDisplayValue());
  var e2val = kpi.getRange('E2').getValue();
  var oldF2 = nz(kpi.getRange('F2').getDisplayValue());
  if (a1 !== '追客KPIダッシュボード') throw new Error('[中止] A1が「' + a1 + '」(期待=追客KPIダッシュボード)。無変更で停止');
  if (!e2disp || !/20\d{2}/.test(e2disp)) throw new Error('[中止] E2に日時値が見当たらない(現=' + e2disp + ')。無変更で停止');
  if (oldF2 !== '' && oldF2 !== LABEL) throw new Error('[中止] F2に既存の値「' + oldF2 + '」。上書きしないため無変更で停止');
  // F2が結合セルでないこと
  var f2merged = kpi.getRange('F2').isPartOfMerge();
  if (f2merged) throw new Error('[中止] F2が結合セルの一部です。結合外セルにラベルを置く方針のため無変更で停止');

  // E2書式スナップショット
  var e2FwBefore = kpi.getRange('E2').getFontWeight();
  var e2BgBefore = kpi.getRange('E2').getBackground();
  // KPI数値スナップショット
  var snapRange = kpi.getRange(4, 1, Math.min(5, kpi.getLastRow() - 3), Math.min(kpi.getLastColumn(), 10));
  var kpiSnap = snapRange.getDisplayValues();

  // ---- バックアップ ----
  var bk = kpi.copyTo(ss);
  bk.setName(bkName);
  try { bk.hideSheet(); } catch (e0) {}

  // ---- 変更(F2のみ・以降throwしない) ----
  var note = [], done = false;
  try { kpi.getRange('F2').setValue(LABEL).setFontColor('#1f3a6e').setFontWeight('bold'); done = true; }
  catch (e1){ note.push('F2設定失敗:' + e1.message); }
  SpreadsheetApp.flush();

  // ---- 検証 ----
  var errs = [];
  var newF2 = nz(kpi.getRange('F2').getDisplayValue());
  if (newF2 !== LABEL) errs.push('F2ラベルが入っていない(現=' + newF2 + ')。F2が結合の可能性=要確認');
  var newA1 = nz(kpi.getRange('A1').getDisplayValue());
  if (newA1 !== '追客KPIダッシュボード') errs.push('⚠A1タイトルが変化(' + newA1 + ')');
  var newE2disp = nz(kpi.getRange('E2').getDisplayValue());
  var newE2val = kpi.getRange('E2').getValue();
  if (newE2disp !== e2disp) errs.push('⚠E2日時表示が変化');
  var e2Same = (e2val instanceof Date && newE2val instanceof Date) ? (e2val.getTime() === newE2val.getTime()) : (String(e2val) === String(newE2val));
  if (!e2Same) errs.push('⚠E2実値が変化');
  if (kpi.getRange('E2').getFontWeight() !== e2FwBefore || kpi.getRange('E2').getBackground() !== e2BgBefore) errs.push('⚠E2書式が変化');
  if (/#REF!|#ERROR!|#N\/A|#NAME\?/.test(newF2 + newA1 + newE2disp)) errs.push('エラー表示発生');
  var kpiSnap2 = kpi.getRange(4, 1, kpiSnap.length, kpiSnap[0].length).getDisplayValues();
  var kpiDiff = 0;
  for (var r = 0; r < kpiSnap.length; r++){ for (var c = 0; c < kpiSnap[r].length; c++){ if (kpiSnap[r][c] !== kpiSnap2[r][c]) kpiDiff++; } }
  if (kpiDiff) errs.push('KPI数値が' + kpiDiff + 'セル変化');

  // ---- 結果シート ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['KPI F2 集計基準日時ラベル 結果', '生成: ' + stamp, '判定', errs.length ? '要確認' : 'OK']]);
  w([['F2 変更前', oldF2 || '(空)', 'F2 変更後', newF2 || '(空=失敗)']]);
  w([['A1タイトル', newA1 + (newA1 === '追客KPIダッシュボード' ? '(無傷)' : '(⚠変化)'), 'E2日時', newE2disp + (newE2disp === e2disp ? '(不変)' : '(⚠変化)')]]);
  w([['E2書式', (kpi.getRange('E2').getFontWeight() === e2FwBefore && kpi.getRange('E2').getBackground() === e2BgBefore) ? '維持(太字/薄青地)' : '⚠変化', 'KPI数値', kpiDiff === 0 ? '不変(A4:H8比較)' : '⚠' + kpiDiff + 'セル変化']]);
  w([['変更セル一覧', 'F2のみ', 'F2結合判定', f2merged ? '⚠結合(書込せず)' : '非結合(書込可)']]);
  w([['refreshKpiDashboard', '未実行', '01書き戻し', 'なし']]);
  w([['バックアップ', bkName + '(非表示・11全体copyTo)', '影響範囲', '11の表示のみ。01/02/03/06/13・KPI数値・数式参照元は不変']]);
  w([['#REF/エラー', /#/.test(newF2 + newA1 + newE2disp) ? 'あり' : 'なし', '備考', note.join(' / ') || 'なし']]);
  w([['検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(F2ラベル追加・A1無傷・E2日時/書式不変・KPI数値不変・エラーなし)']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 340); out.setColumnWidth(4, 320); } catch (e4) {}
  ss.toast(errs.length ? '要確認: ' + errs.join('/') : '完了: F2=' + newF2, 'KPI F2ラベル', 10);
  return { f2: newF2, a1: newA1, e2: newE2disp, kpiDiff: kpiDiff, backup: bkName, sheet: resName, errs: errs };
}
