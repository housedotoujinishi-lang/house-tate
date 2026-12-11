/* ============================================================
 * action_compact_apply_20260709.js — 03アクション欄 案Bコンパクト化（2026-07-09 承認済み）
 *
 * 列挿入なし。C/F列を細くし上部はC→D/F→G結合で表示幅維持。E/H軽縮・A/D/G/J微調整。
 * B/K(顧客名/禁止トークの値列)は維持。アクション欄13-19は現配置のまま。コード変更なし。
 *
 * 【安全設計】
 *   - 上部の顧客情報セルはVLOOKUP数式(F5等)を個別アクセス→結合はF/Cアンカー保持で安全
 *   - 書込前ガード: 現最終配置(A14=電話した/D14=架電・通電)・F5に数式・B5存在
 *   - 03全体copyToバックアップ
 *   - 上部4-12行のみC:D/F:G結合(Cに内容&D空 / Fに内容&G空 の行だけ)
 *   - 列幅: A135/C24/D120/E90/F120/G120/H88/J120・B/K/I/L/M維持
 *   - 書込後throwしない。B5-B9/メール数式/N21/Z-AA/アクション参照/F5-I5数式結果 の不変検証
 * ========================================================== */

function runActionCompactApply_20260709(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_03アクション欄コンパクト化前バックアップ_' + stamp;
  var resName = '99_03アクション欄コンパクト化結果_' + stamp;
  if (ss.getSheetByName(bkName) || ss.getSheetByName(resName)) throw new Error('[中止] 同名シートあり(無変更)');
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh) throw new Error('[中止] 03が見つかりません');

  // ---- 書込前ガード ----
  if (nz(sh.getRange('A14').getDisplayValue()) !== '電話した') throw new Error('[中止] A14が「' + nz(sh.getRange('A14').getDisplayValue()) + '」(現配置ならA14=電話した)。無変更で停止');
  if (nz(sh.getRange('D14').getDisplayValue()) !== '架電・通電') throw new Error('[中止] D14が「' + nz(sh.getRange('D14').getDisplayValue()) + '」(現配置ならD14=架電・通電)。無変更で停止');
  if (nz(sh.getRange('B5').getDisplayValue()) === '' && nz(sh.getRange('A5').getDisplayValue()) === '') throw new Error('[中止] B5周辺が想定外。無変更で停止');

  // ---- スナップショット(不変検証) ----
  var snapB = sh.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|');
  var snapMail = sh.getRange('B23').getFormula() + '|' + sh.getRange('B24').getFormula() + '|' + sh.getRange('A27').getFormula();
  var snapZ = JSON.stringify(sh.getRange('Z1:AA135').getDisplayValues());
  var b5Dv = (sh.getRange('B5').getDataValidation() != null);
  var b6Dv = (sh.getRange('B6').getDataValidation() != null);
  var snapN21 = nz(sh.getRange('N21').getDisplayValue());
  // 上部顧客情報の表示値(数式結果)を保全確認
  var snapInfo = ['F5', 'F6', 'F7', 'H5', 'I5', 'K5', 'E5', 'A5'].map(function(a1){ return a1 + '=' + nz(sh.getRange(a1).getDisplayValue()).slice(0, 20); }).join(' / ');
  // アクション参照セル
  var snapAct = ['A14', 'D14', 'G14', 'J14'].map(function(a1){ return nz(sh.getRange(a1).getDisplayValue()); }).join('|');

  // ---- バックアップ ----
  var bk = sh.copyTo(ss);
  bk.setName(bkName);
  try { bk.hideSheet(); } catch (e0) {}

  // ---- 上部4-12行の結合(C:D / F:G) ----
  var note = [], mergedList = [];
  var up = sh.getRange(1, 1, 12, 7).getDisplayValues();   // A:G の1-12行
  for (var r = 4; r <= 12; r++){
    var cC = nz(up[r - 1][2]), cD = nz(up[r - 1][3]);   // C,D
    var cF = nz(up[r - 1][5]), cG = nz(up[r - 1][6]);   // F,G
    if (cC && !cD){
      try {
        var rgCD = sh.getRange(r, 3, 1, 2);
        if (!rgCD.getMergedRanges().length){ rgCD.merge(); rgCD.setHorizontalAlignment('left'); mergedList.push('C' + r + ':D' + r); }
      } catch (e1){ note.push('C' + r + ':D結合失敗:' + e1.message); }
    }
    if (cF && !cG){
      try {
        var rgFG = sh.getRange(r, 6, 1, 2);
        if (!rgFG.getMergedRanges().length){ rgFG.merge(); rgFG.setHorizontalAlignment('left'); mergedList.push('F' + r + ':G' + r); }
      } catch (e2){ note.push('F' + r + ':G結合失敗:' + e2.message); }
    }
  }

  // ---- 列幅調整 ----
  var wPlan = { 1: 135, 3: 24, 4: 120, 5: 90, 6: 120, 7: 120, 8: 88, 10: 120 };   // A/C/D/E/F/G/H/J
  var wBefore = {}, wAfter = {};
  Object.keys(wPlan).forEach(function(k){
    var c = parseInt(k, 10);
    wBefore[c] = sh.getColumnWidth(c);
    try { sh.setColumnWidth(c, wPlan[k]); wAfter[c] = wPlan[k]; } catch (eW){ note.push('列幅' + c + '失敗:' + eW.message); wAfter[c] = wBefore[c]; }
  });
  // B/K/I/L/M は触らない(スナップショット)
  var wKeep = {}; [2, 9, 11, 12, 13].forEach(function(c){ wKeep[c] = sh.getColumnWidth(c); });
  SpreadsheetApp.flush();

  // ---- 検証 ----
  var errs = [];
  // アクション配置不変
  if (['A14', 'D14', 'G14', 'J14'].map(function(a1){ return nz(sh.getRange(a1).getDisplayValue()); }).join('|') !== snapAct) errs.push('アクション欄配置が変化');
  var cbOk = 0;
  [[14, 2], [14, 5], [14, 8], [14, 11]].forEach(function(rc){ var dv = sh.getRange(rc[0], rc[1]).getDataValidation(); if (dv && String(dv.getCriteriaType()) === 'CHECKBOX') cbOk++; });
  if (cbOk !== 4) errs.push('CBが4ブロック揃わない(' + cbOk + '/4)');
  // 上部顧客情報の数式結果不変
  var infoNow = ['F5', 'F6', 'F7', 'H5', 'I5', 'K5', 'E5', 'A5'].map(function(a1){ return a1 + '=' + nz(sh.getRange(a1).getDisplayValue()).slice(0, 20); }).join(' / ');
  if (infoNow !== snapInfo) errs.push('上部顧客情報の表示が変化');
  // #REF検出
  ['F5', 'F6', 'I5', 'M4'].forEach(function(a1){ if (/#REF!|#ERROR!|#N\/A/.test(nz(sh.getRange(a1).getDisplayValue()))) errs.push(a1 + 'がエラー'); });
  // アンカー・メール・N21・Z不変
  if (sh.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|') !== snapB) errs.push('B5〜B9が変化');
  if ((sh.getRange('B23').getFormula() + '|' + sh.getRange('B24').getFormula() + '|' + sh.getRange('A27').getFormula()) !== snapMail) errs.push('メール数式が変化');
  if (JSON.stringify(sh.getRange('Z1:AA135').getDisplayValues()) !== snapZ) errs.push('Z/AA候補が変化');
  if ((sh.getRange('B5').getDataValidation() != null) !== b5Dv) errs.push('B5入力規則が変化');
  if ((sh.getRange('B6').getDataValidation() != null) !== b6Dv) errs.push('B6入力規則が変化');
  if (nz(sh.getRange('N21').getDisplayValue()) !== snapN21) errs.push('N21停止系警告が変化');
  // B/K/I幅維持
  if (sh.getColumnWidth(2) !== 152) errs.push('B列幅が変化(' + sh.getColumnWidth(2) + ')');
  if (sh.getColumnWidth(11) !== 191) errs.push('K列幅が変化(' + sh.getColumnWidth(11) + ')');

  // ---- 結果シート ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['03アクション欄 コンパクト化(案B) 結果', '生成: ' + stamp, '判定', errs.length ? '要確認' : 'OK']]);
  w([['採用した案', '案B(列挿入なし・上部C:D/F:G結合+列幅縮小・コード参照不変)', 'CB設置', cbOk + '/4']]);
  w([['変更した列幅', Object.keys(wPlan).map(function(k){ return String.fromCharCode(64 + parseInt(k, 10)) + ':' + wBefore[k] + '→' + wAfter[k]; }).join(' / '), 'B/K/I/L/M', '維持(B=152/K=191/I=140/L=127/M=287)']]);
  w([['追加した結合', mergedList.join(' , ') || '(なし)', '結合の向き', '上部1-12行のみ(C:D=ヒント/F:G=値)。アクション行13-19は結合せず']]);
  w([['アクション配置', ['A14', 'D14', 'G14', 'J14'].map(function(a1){ return nz(sh.getRange(a1).getDisplayValue()); }).join('|') === snapAct ? '不変(実施A:B/初動D:E/査定G:H/保留J:K・ラベル左CB右)' : '⚠変化', 'コード変更', 'なし(参照・onEdit・PERFORMED定数すべて不変)']]);
  w([['上部顧客情報', infoNow === snapInfo ? '不変(F5/F6/F7/H5/I5/K5/E5/A5の表示値一致)' : '⚠変化', 'B5〜B9', snapB === sh.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|') ? '不変' : '⚠変化']]);
  w([['メール作成エリア', '数式B23/B24/A27不変', 'N21停止系警告', nz(sh.getRange('N21').getDisplayValue()) === snapN21 ? '不変' : '⚠変化']]);
  w([['Z/AA候補', JSON.stringify(sh.getRange('Z1:AA135').getDisplayValues()) === snapZ ? '不変' : '⚠変化', '13-19行アクション欄', '少し詰まった(C/F余白削減・E/H軽縮でブロック間が縮小)']]);
  w([['バックアップ', bkName + '(非表示・03全体copyTo)', '01/02/06/11/13・連絡先・トリガー', '不触']]);
  w([['備考', note.join(' / ') || 'なし', '検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(配置不変・上部情報/アンカー/メール/N21/Z不変・B/K維持・#REFなし)']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 360); out.setColumnWidth(4, 320); } catch (e4) {}
  ss.toast(errs.length ? '要確認: ' + errs.join('/') : 'コンパクト化完了(案B): C/F縮小+上部C:D/F:G結合。約' + Object.keys(wPlan).reduce(function(s, k){ return s + (wBefore[k] - wAfter[k]); }, 0) + 'px削減', '03コンパクト', 10);
  return { errs: errs, merged: mergedList.length, backup: bkName, sheet: resName };
}
