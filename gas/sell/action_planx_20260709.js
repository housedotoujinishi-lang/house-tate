/* ============================================================
 * action_planx_20260709.js — 03アクション欄 案X調整（2026-07-09 承認済み）
 *
 * 列挿入なし・コード変更なし・参照/数式/結合の意味は不変。列幅のみ自然に調整:
 *   C列 24→66(不自然な細さ解消) / A・D・G・J → 120統一 / E・H → 70 / B・K・F・I維持。
 * 既存のC:D・F:G結合(上部値の幅維持)はそのまま。アクション欄13-19は現配置のまま。
 *
 * 【安全設計】列幅のみ変更。書込前ガード→03全体バックアップ→列幅設定→
 *   上部顧客情報表示/アンカーB5-B9/メール数式/N21/Z-AA/アクション参照/B・K幅 の不変検証。
 *   書込後throwしない。
 * ========================================================== */

function runActionPlanX_20260709(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_03アクション欄_案X調整前バックアップ_' + stamp;
  var resName = '99_03アクション欄_案X調整結果_' + stamp;
  if (ss.getSheetByName(bkName) || ss.getSheetByName(resName)) throw new Error('[中止] 同名シートあり(無変更)');
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh) throw new Error('[中止] 03が見つかりません');

  // ---- 書込前ガード(現配置) ----
  if (nz(sh.getRange('A14').getDisplayValue()) !== '電話した') throw new Error('[中止] A14が「' + nz(sh.getRange('A14').getDisplayValue()) + '」(現配置ならA14=電話した)。無変更で停止');
  if (nz(sh.getRange('D14').getDisplayValue()) !== '架電・通電') throw new Error('[中止] D14が「' + nz(sh.getRange('D14').getDisplayValue()) + '」(現配置ならD14=架電・通電)。無変更で停止');

  // ---- スナップショット(不変検証) ----
  var snapB = sh.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|');
  var snapMail = sh.getRange('B23').getFormula() + '|' + sh.getRange('B24').getFormula() + '|' + sh.getRange('A27').getFormula();
  var snapZ = JSON.stringify(sh.getRange('Z1:AA135').getDisplayValues());
  var b5Dv = (sh.getRange('B5').getDataValidation() != null);
  var b6Dv = (sh.getRange('B6').getDataValidation() != null);
  var snapN21 = nz(sh.getRange('N21').getDisplayValue());
  var snapInfo = ['F5', 'F6', 'F7', 'H5', 'I5', 'K5', 'E5', 'A5'].map(function(a1){ return a1 + '=' + nz(sh.getRange(a1).getDisplayValue()).slice(0, 20); }).join(' / ');
  var snapAct = ['A14', 'D14', 'G14', 'J14'].map(function(a1){ return nz(sh.getRange(a1).getDisplayValue()); }).join('|');
  var snapMerges = sh.getRange('A1:AA45').getMergedRanges().map(function(m){ return m.getA1Notation(); }).sort().join(',');

  // ---- バックアップ ----
  var bk = sh.copyTo(ss);
  bk.setName(bkName);
  try { bk.hideSheet(); } catch (e0) {}

  // ---- 列幅調整(のみ) ----
  var note = [];
  var wPlan = { 1: 120, 3: 66, 4: 120, 5: 70, 7: 120, 8: 70, 10: 120 };   // A/C/D/E/G/H/J
  var wBefore = {}, wAfter = {};
  Object.keys(wPlan).forEach(function(k){
    var c = parseInt(k, 10);
    wBefore[c] = sh.getColumnWidth(c);
    try { sh.setColumnWidth(c, wPlan[k]); wAfter[c] = wPlan[k]; } catch (eW){ note.push('列幅' + c + '失敗:' + eW.message); wAfter[c] = wBefore[c]; }
  });
  var wKeep = {}; [2, 6, 9, 11, 12, 13].forEach(function(c){ wKeep[c] = sh.getColumnWidth(c); });   // B/F/I/K/L/M
  SpreadsheetApp.flush();

  // ---- 検証 ----
  var errs = [];
  if (['A14', 'D14', 'G14', 'J14'].map(function(a1){ return nz(sh.getRange(a1).getDisplayValue()); }).join('|') !== snapAct) errs.push('アクション欄配置が変化');
  var cbOk = 0;
  [[14, 2], [14, 5], [14, 8], [14, 11]].forEach(function(rc){ var dv = sh.getRange(rc[0], rc[1]).getDataValidation(); if (dv && String(dv.getCriteriaType()) === 'CHECKBOX') cbOk++; });
  if (cbOk !== 4) errs.push('CBが4ブロック揃わない(' + cbOk + '/4)');
  var infoNow = ['F5', 'F6', 'F7', 'H5', 'I5', 'K5', 'E5', 'A5'].map(function(a1){ return a1 + '=' + nz(sh.getRange(a1).getDisplayValue()).slice(0, 20); }).join(' / ');
  if (infoNow !== snapInfo) errs.push('上部顧客情報の表示が変化');
  ['F5', 'F6', 'I5', 'M4'].forEach(function(a1){ if (/#REF!|#ERROR!|#N\/A/.test(nz(sh.getRange(a1).getDisplayValue()))) errs.push(a1 + 'がエラー'); });
  if (sh.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|') !== snapB) errs.push('B5〜B9が変化');
  if ((sh.getRange('B23').getFormula() + '|' + sh.getRange('B24').getFormula() + '|' + sh.getRange('A27').getFormula()) !== snapMail) errs.push('メール数式が変化');
  if (JSON.stringify(sh.getRange('Z1:AA135').getDisplayValues()) !== snapZ) errs.push('Z/AA候補が変化');
  if ((sh.getRange('B5').getDataValidation() != null) !== b5Dv) errs.push('B5入力規則が変化');
  if ((sh.getRange('B6').getDataValidation() != null) !== b6Dv) errs.push('B6入力規則が変化');
  if (nz(sh.getRange('N21').getDisplayValue()) !== snapN21) errs.push('N21停止系警告が変化');
  if (sh.getColumnWidth(2) !== wKeep[2]) errs.push('B列幅が変化');
  if (sh.getColumnWidth(11) !== wKeep[11]) errs.push('K列幅が変化');
  var mergesNow = sh.getRange('A1:AA45').getMergedRanges().map(function(m){ return m.getA1Notation(); }).sort().join(',');
  if (mergesNow !== snapMerges) errs.push('結合が変化(意図せぬ)');

  // ---- 結果シート ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['03アクション欄 案X調整 結果', '生成: ' + stamp, '判定', errs.length ? '要確認' : 'OK']]);
  w([['採用した案', '案X(列挿入なし・列幅のみ調整・コード/参照/数式/結合の意味は不変)', 'CB設置', cbOk + '/4']]);
  w([['変更前の列幅', ['A', 'C', 'D', 'E', 'G', 'H', 'J'].map(function(L, i){ var c = [1, 3, 4, 5, 7, 8, 10][i]; return L + '=' + wBefore[c]; }).join(' / '), 'B/F/I/K/L/M', '維持(B=' + wKeep[2] + '/F=' + wKeep[6] + '/I=' + wKeep[9] + '/K=' + wKeep[11] + ')']]);
  w([['変更後の列幅', ['A', 'C', 'D', 'E', 'G', 'H', 'J'].map(function(L, i){ var c = [1, 3, 4, 5, 7, 8, 10][i]; return L + '=' + wAfter[c]; }).join(' / '), 'C列細さ解消', 'C ' + wBefore[3] + '→' + wAfter[3] + 'px(解消)']]);
  w([['変更した結合セル', '(なし=既存のC:D/F:G結合は維持)', 'コード変更', 'なし(参照/onEdit/PERFORMED/メール/SW すべて不変)']]);
  w([['アクション欄配置', ['A14', 'D14', 'G14', 'J14'].map(function(a1){ return nz(sh.getRange(a1).getDisplayValue()); }).join('|') === snapAct ? '不変(実施A:B/初動D:E/査定G:H/保留J:K)' : '⚠変化', '上部顧客情報', infoNow === snapInfo ? '不変(自然に表示)' : '⚠変化']]);
  w([['B5〜B9', snapB === sh.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|') ? '不変' : '⚠変化', 'メール作成エリア', '数式B23/B24/A27不変']]);
  w([['N21停止系警告', nz(sh.getRange('N21').getDisplayValue()) === snapN21 ? '不変' : '⚠変化', 'Z/AA候補', JSON.stringify(sh.getRange('Z1:AA135').getDisplayValues()) === snapZ ? '不変' : '⚠変化']]);
  w([['バックアップ', bkName + '(非表示・03全体copyTo)', '01/02/06/11/13・連絡先・トリガー', '不触']]);
  w([['備考', note.join(' / ') || 'なし', '検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(列幅のみ・配置/上部情報/アンカー/メール/N21/Z/結合すべて不変・#REFなし・C細さ解消)']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 360); out.setColumnWidth(4, 320); } catch (e4) {}
  ss.toast(errs.length ? '要確認: ' + errs.join('/') : '案X完了: C=' + wAfter[3] + '・A/D/G/J=120・E/H=70。B/K維持・崩れなし', '03案X', 10);
  return { errs: errs, backup: bkName, sheet: resName };
}
