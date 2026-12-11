/* ============================================================
 * design_fix03_20260710.js — 03デザイン改修（2026-07-10 承認済み・書式のみ）
 *
 * ①B14に常設ヒント「←架電速度(任意)」(グレー小字。A14プルダウンのラベル代わり)
 * ②紺色2種混在の統一: #1f4e78/#1f3864 → ブランド紺#1f3a6e(背景色の一括置換)
 * ③L2/M2(通電分類)・L4/M4(ルートキー)を控えめ表示(フォント8pt・グレー。内部キーのため)
 * 【変更するもの】B14の文言1セル+背景色/フォント書式のみ
 * 【不変】上記以外の全値・数式・B5/Z1/Z・AA・メール数式・N21・チェックボックス・01/02/06/11/13
 * ========================================================== */

function runDesignFix03_20260710(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  if (!sh3) throw new Error('[中止] 03が見つかりません(無変更)');
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_03デザイン改修前バックアップ_' + stamp;
  var resName = '99_03デザイン改修結果_' + stamp;
  [bkName, resName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートあり(無変更): ' + n); });
  var nz = function(v){ return String(v == null ? '' : v).trim(); };

  var R = 60, C = 13;   // A1:M60
  // ---- スナップショット(値・数式・重要セル) ----
  var valsBefore = sh3.getRange(1, 1, R, C).getDisplayValues();
  var fmB23 = sh3.getRange('B23').getFormula(), fmB24 = sh3.getRange('B24').getFormula(), fmA27 = sh3.getRange('A27').getFormula();
  var b5 = nz(sh3.getRange('B5').getDisplayValue()), z1 = nz(sh3.getRange('Z1').getDisplayValue());
  var n21 = nz(sh3.getRange('N21').getDisplayValue());
  var snapZ = JSON.stringify(sh3.getRange('Z1:AA150').getDisplayValues());
  var isCb = function(a1){ var dv = sh3.getRange(a1).getDataValidation(); return !!(dv && String(dv.getCriteriaType()) === 'CHECKBOX'); };
  var cbBefore = 0;
  ['B', 'E', 'H', 'K'].forEach(function(col){ for (var r = 14; r <= 19; r++){ if (isCb(col + r)) cbBefore++; } });

  // ---- バックアップ ----
  try { var bk = sh3.copyTo(ss); bk.setName(bkName); try { bk.hideSheet(); } catch (e) {} }
  catch (eB){ throw new Error('[中止] 03バックアップ失敗: ' + eB.message + '(無変更)'); }

  // ---- 改修(ここからthrowしない・書式+B14文言のみ) ----
  var note = [], navyCount = 0;
  // ①B14常設ヒント
  try {
    sh3.getRange('B14').setValue(PERFORMED_NOTE_DEFAULT).setFontColor('#888888').setFontWeight('normal').setFontSize(9);
  } catch (e1){ note.push('B14ヒント失敗: ' + e1.message); }
  // ②紺統一(#1f4e78/#1f3864→#1f3a6e)
  try {
    var bgs = sh3.getRange(1, 1, R, C).getBackgrounds();
    for (var r = 0; r < R; r++){
      for (var c = 0; c < C; c++){
        var b = String(bgs[r][c] || '').toLowerCase();
        if (b === '#1f4e78' || b === '#1f3864'){ bgs[r][c] = '#1f3a6e'; navyCount++; }
      }
    }
    if (navyCount) sh3.getRange(1, 1, R, C).setBackgrounds(bgs);
  } catch (e2){ note.push('紺統一失敗: ' + e2.message); }
  // ③L2/M2・L4/M4を控えめ表示
  try { sh3.getRange('L2:M2').setFontSize(8).setFontColor('#999999'); sh3.getRange('L4:M4').setFontSize(8).setFontColor('#999999'); }
  catch (e3){ note.push('右上整理失敗: ' + e3.message); }
  SpreadsheetApp.flush();

  // ---- 検証 ----
  var errs = [];
  var valsAfter = sh3.getRange(1, 1, R, C).getDisplayValues();
  var diffs = [];
  for (var r2 = 0; r2 < R; r2++){
    for (var c2 = 0; c2 < C; c2++){
      if (valsBefore[r2][c2] !== valsAfter[r2][c2]) diffs.push(String.fromCharCode(65 + c2) + (r2 + 1));
    }
  }
  if (!(diffs.length === 1 && diffs[0] === 'B14')) errs.push('⚠値の変化が想定外(' + (diffs.length ? diffs.slice(0, 6).join(',') : 'B14未変更') + ' / 想定=B14のみ)');
  if (nz(sh3.getRange('B14').getDisplayValue()) !== PERFORMED_NOTE_DEFAULT) errs.push('B14ヒント未反映');
  if ((sh3.getRange('B23').getFormula() + sh3.getRange('B24').getFormula() + sh3.getRange('A27').getFormula()) !== (fmB23 + fmB24 + fmA27)) errs.push('⚠メール数式が変化');
  if (nz(sh3.getRange('B5').getDisplayValue()) !== b5 || nz(sh3.getRange('Z1').getDisplayValue()) !== z1) errs.push('⚠B5/Z1が変化');
  if (nz(sh3.getRange('N21').getDisplayValue()) !== n21) errs.push('⚠N21が変化');
  if (JSON.stringify(sh3.getRange('Z1:AA150').getDisplayValues()) !== snapZ) errs.push('⚠Z/AA候補が変化');
  var cbAfter = 0;
  ['B', 'E', 'H', 'K'].forEach(function(col){ for (var r3 = 14; r3 <= 19; r3++){ if (isCb(col + r3)) cbAfter++; } });
  if (cbAfter !== cbBefore) errs.push('⚠チェックボックス数が変化(' + cbBefore + '→' + cbAfter + ')');
  // 旧紺の残存確認
  var leftover = 0;
  sh3.getRange(1, 1, R, C).getBackgrounds().forEach(function(rr){ rr.forEach(function(v){ var b2 = String(v || '').toLowerCase(); if (b2 === '#1f4e78' || b2 === '#1f3864') leftover++; }); });
  if (leftover) errs.push('旧紺が' + leftover + 'セル残存');
  var refK = 0;
  valsAfter.forEach(function(rr){ rr.forEach(function(v){ if (/#REF!|#ERROR!/.test(nz(v))) refK++; }); });
  if (refK) errs.push('#REF/エラー' + refK + '件');
  if (note.length) errs.push(note.join(' / '));

  // ---- 結果シート ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c3 = x.slice(); while (c3.length < wd) c3.push(''); return c3; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['03デザイン改修 結果', '生成: ' + stamp, '判定', errs.length ? '要確認' : 'OK']]);
  w([['バックアップ', bkName + '(非表示・復元用)', '変更', '書式のみ+B14文言1セル']]);
  w([['①B14常設ヒント', nz(sh3.getRange('B14').getDisplayValue()), '②紺統一', navyCount + 'セルを#1f3a6eへ置換(残存' + leftover + ')']]);
  w([['③右上整理', 'L2:M2/L4:M4を8pt・グレー化(値不変)', '値の変化', diffs.length === 1 && diffs[0] === 'B14' ? 'B14のみ ✓' : '⚠' + diffs.slice(0, 6).join(',')]]);
  w([['B5/Z1/Z・AA/メール数式/N21/CB数', errs.filter(function(x){ return x.indexOf('⚠') === 0; }).length ? '⚠変化あり' : '全て不変', '#REF/エラー', refK + '件']]);
  w([['検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(書式のみ変更・機能面すべて不変)']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 420); } catch (e5) {}
  ss.toast(errs.length ? '要確認: ' + errs[0] : '03デザイン改修完了(紺' + navyCount + 'セル統一・B14ヒント設置)', '03デザイン', 8);
  return { errs: errs, navy: navyCount, sheet: resName };
}
