/* ============================================================
 * action_refix_20260709.js — 03アクション欄レイアウト再修正（2026-07-09 承認待ち）
 *
 * 直前の"詰めすぎ"を撤回し、元の見やすい配置へ:
 *   初動=A(名)/B(cb) ・ 査定=D(名)/E(cb) ・ 保留=G(名)/H(cb)  ← 元のラベル左/CB右
 *   実施アクション=J(cb)/K(ラベル)  ← 右端N/Oはやめ、余白列C/F/Iを挟む
 * 列幅は直前バックアップ(99_03アクション欄レイアウト修正前バックアップ_20260709_0034=詰める前)から復元。
 * 旧N13:O19はクリア。
 *
 * 【安全設計】自作再描画で完結。書込前ガード→03全体バックアップ→列幅復元→
 *   A13:O19クリア→元配置+実施J/K描画→B5-B9/メール/Z-AA/N21/上部行高 不変検証。
 *   書込後throwしない。コード側はPANEL_BLOCKS/onEdit/PERFORMED定数を新配置に更新済み。
 * ========================================================== */

var REFIX_WIDTH_SRC = '99_03アクション欄レイアウト修正前バックアップ_20260709_0034';

function runActionPanelRefix_20260709(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_03アクション欄レイアウト再修正前バックアップ_' + stamp;
  var resName = '99_03アクション欄レイアウト再修正結果_' + stamp;
  if (ss.getSheetByName(bkName) || ss.getSheetByName(resName)) throw new Error('[中止] 同名シートあり(無変更)');
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh) throw new Error('[中止] 03が見つかりません');
  var wsrc = ss.getSheetByName(REFIX_WIDTH_SRC);
  if (!wsrc) throw new Error('[中止] 列幅復元元「' + REFIX_WIDTH_SRC + '」が見つかりません(無変更)');

  var NAVY = '#1f3a6e', WHITE = '#ffffff', YELLOW = '#ffd633', CELLBG = '#f5f8ff', CBBG = '#e9f0fa';
  var HDR = 13, R0 = 14, N = 6;

  // ---- 書込前ガード(直前の詰め配置=cb左/名右になっているはず) ----
  if (nz(sh.getRange('B14').getDisplayValue()) !== '架電・通電') throw new Error('[中止] B14が「' + nz(sh.getRange('B14').getDisplayValue()) + '」(直前配置ならB14=架電・通電のはず)。想定外のため無変更で停止');
  if (nz(sh.getRange('H14').getDisplayValue()) !== '電話した') throw new Error('[中止] H14が「' + nz(sh.getRange('H14').getDisplayValue()) + '」(直前配置ならH14=電話した)。無変更で停止');
  if (nz(sh.getRange('B5').getDisplayValue()) === '' && nz(sh.getRange('A5').getDisplayValue()) === '') throw new Error('[中止] B5周辺が想定外。無変更で停止');

  // ---- スナップショット(不変検証用) ----
  var snapB = sh.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|');
  var snapMail = sh.getRange('B23').getFormula() + '|' + sh.getRange('B24').getFormula() + '|' + sh.getRange('A27').getFormula();
  var snapZ = JSON.stringify(sh.getRange('Z1:AA135').getDisplayValues());
  var b5Dv = (sh.getRange('B5').getDataValidation() != null);
  var b6Dv = (sh.getRange('B6').getDataValidation() != null);
  var snapN21 = nz(sh.getRange('N21').getDisplayValue());
  // メール作成エリア(A20〜A27付近)の見出しを保全確認
  var mailHead = '';
  for (var mr = 20; mr <= 27; mr++){ var v = nz(sh.getRange(mr, 1).getDisplayValue()); if (v.indexOf('作成メール') >= 0 || v.indexOf('メール') >= 0){ mailHead = mr + ':' + v; break; } }

  // ---- バックアップ ----
  var bk = sh.copyTo(ss);
  bk.setName(bkName);
  try { bk.hideSheet(); } catch (e0) {}

  // ---- ①列幅を0034バックアップから復元(A:O=1..15) ----
  var note = [], widthsRestored = [];
  for (var c = 1; c <= 15; c++){
    try { var wpx = wsrc.getColumnWidth(c); sh.setColumnWidth(c, wpx); widthsRestored.push(String.fromCharCode(64 + c) + '=' + wpx); }
    catch (eW){ note.push('列幅復元失敗' + c + ':' + eW.message); }
  }

  // ---- ②旧アクション域クリア(A13:O19) ----
  try {
    sh.getRange('A14:A19').removeCheckboxes();  // 万一
    sh.getRange('B14:B19').removeCheckboxes();
    sh.getRange('C14:C19').removeCheckboxes();
    sh.getRange('D14:D19').removeCheckboxes();
    sh.getRange('E14:E19').removeCheckboxes();
    sh.getRange('F14:F19').removeCheckboxes();
    sh.getRange('G14:G19').removeCheckboxes();
    sh.getRange('H14:H19').removeCheckboxes();
    sh.getRange('N14:N18').removeCheckboxes();
  } catch (e1){ note.push('旧CB除去一部失敗:' + e1.message); }
  // 既存の見出し結合を解除してからクリア
  try { sh.getRange(HDR, 1, 1, 15).breakApart(); } catch (e2) {}
  var wipe = sh.getRange(HDR, 1, 19 - HDR + 1, 15);   // A13:O19
  wipe.clearContent();
  try { wipe.setBackground(null).setFontColor(null).setFontWeight('normal').setBorder(false, false, false, false, false, false).setWrap(false); } catch (e3){ note.push('書式クリア一部失敗:' + e3.message); }

  // ---- ③元配置(ラベル左/CB右)で結果3ブロック描画 ----
  var RESULT = [
    { title:'初動・連絡', nameCol:1, cbCol:2, names:['架電・通電','架電・不通','メール送信','折返し待ち','メール希望','売却相談'] },
    { title:'査定・進行', nameCol:4, cbCol:5, names:['机上査定希望','査定書作成中','査定書送付','訪問査定予定','他社進行中','媒介取得済み'] },
    { title:'保留・終了', nameCol:7, cbCol:8, names:['長期追客へ移行','見送り','連絡不要','売却済み','対応終了','メモ追加'] }
  ];
  RESULT.forEach(function(b){
    sh.getRange(HDR, b.nameCol, 1, 2).merge().setValue(b.title).setFontWeight('bold').setFontColor(WHITE).setBackground(NAVY).setHorizontalAlignment('center');
    sh.getRange(R0, b.nameCol, N, 1).setValues(b.names.map(function(x){ return [x]; })).setBackground(CELLBG).setVerticalAlignment('middle');
    var cb = sh.getRange(R0, b.cbCol, N, 1);
    cb.insertCheckboxes();
    cb.setBackground(CBBG).setHorizontalAlignment('center').setVerticalAlignment('middle');
    sh.getRange(HDR, b.nameCol, 19 - HDR + 1, 2).setBorder(true, true, true, true, true, true);
    sh.getRange(HDR, b.nameCol, 1, 2).setBorder(null, null, true, null, null, null, YELLOW, SpreadsheetApp.BorderStyle.SOLID_THICK);
  });

  // ---- ④実施アクション J(cb)/K(ラベル) 5項目 rows14-18・見出しJ13:K13 ----
  sh.getRange(HDR, 10, 1, 2).merge().setValue('実施アクション(やった行動に✓)').setFontWeight('bold').setFontColor(WHITE).setBackground(NAVY).setHorizontalAlignment('center');
  var pcb = sh.getRange(14, 10, 5, 1);
  pcb.insertCheckboxes();
  pcb.setBackground(CBBG).setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.getRange(14, 11, 5, 1).setValues(PERFORMED_LABEL_TEXTS.map(function(x){ return [x]; })).setBackground(CELLBG).setVerticalAlignment('middle');
  sh.getRange(HDR, 10, 19 - HDR + 1, 2).setBorder(true, true, true, true, true, true);
  sh.getRange(HDR, 10, 1, 2).setBorder(null, null, true, null, null, null, YELLOW, SpreadsheetApp.BorderStyle.SOLID_THICK);
  sh.getRange(PERFORMED_NOTE_CELL).setFontColor('#b00000').setFontWeight('bold');   // K19注意
  for (var r = HDR; r <= 19; r++){ try { sh.setRowHeight(r, 28); } catch (e) {} }
  SpreadsheetApp.flush();

  // ---- 検証 ----
  var errs = [];
  if (nz(sh.getRange(14, 1).getDisplayValue()) !== '架電・通電') errs.push('A14名前不正');
  if (nz(sh.getRange(14, 4).getDisplayValue()) !== '机上査定希望') errs.push('D14名前不正');
  if (nz(sh.getRange(14, 7).getDisplayValue()) !== '長期追客へ移行') errs.push('G14名前不正');
  if (nz(sh.getRange(14, 11).getDisplayValue()) !== '電話した') errs.push('K14ラベル不正');
  var cbOk = 0;
  [[14, 2], [14, 5], [14, 8], [14, 10]].forEach(function(rc){ var dv = sh.getRange(rc[0], rc[1]).getDataValidation(); if (dv && String(dv.getCriteriaType()) === 'CHECKBOX') cbOk++; });
  if (cbOk !== 4) errs.push('CBが4ブロック揃わない(' + cbOk + '/4)');
  if (nz(sh.getRange('O14').getDisplayValue()) !== '' || nz(sh.getRange('N13').getDisplayValue()) !== '') errs.push('旧N13:O19が残存');
  // 列幅復元(A列が0034と一致)
  var wA_now = sh.getColumnWidth(1), wA_src = wsrc.getColumnWidth(1);
  if (wA_now !== wA_src) errs.push('A列幅が復元元と不一致(' + wA_now + '/' + wA_src + ')');
  // 不変検証
  if (sh.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|') !== snapB) errs.push('B5〜B9が変化');
  if ((sh.getRange('B23').getFormula() + '|' + sh.getRange('B24').getFormula() + '|' + sh.getRange('A27').getFormula()) !== snapMail) errs.push('メール数式が変化');
  if (JSON.stringify(sh.getRange('Z1:AA135').getDisplayValues()) !== snapZ) errs.push('Z/AA候補が変化');
  if ((sh.getRange('B5').getDataValidation() != null) !== b5Dv) errs.push('B5入力規則が変化');
  if ((sh.getRange('B6').getDataValidation() != null) !== b6Dv) errs.push('B6入力規則が変化');
  if (nz(sh.getRange('N21').getDisplayValue()) !== snapN21) errs.push('N21停止系警告が変化');

  // ---- 結果シート ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['03アクション欄レイアウト 再修正 結果', '生成: ' + stamp, '判定', errs.length ? '要確認' : 'OK']]);
  w([['直前の崩れた配置', '初動=A(cb)/B(名)・査定=C(cb)/D(名)・保留=E(cb)/F(名)・実施=G(cb)/H(ラベル)。列幅を34px等に詰め上部まで崩壊', '再修正後の配置', '初動=A(名)/B(cb)・査定=D(名)/E(cb)・保留=G(名)/H(cb)・実施=J(cb)/K(ラベル)・余白C/F/I']]);
  w([['復元した列幅', 'A:O(1〜15)を' + REFIX_WIDTH_SRC + 'から復元: ' + widthsRestored.slice(0, 15).join(' '), '変更セル範囲', 'A13:O19再構築+旧N13:O19クリア']]);
  w([['コード参照更新', 'PANEL_BLOCKS(名左/CB右へ復帰)・onEdit(CB列2/5/8→名1/4/7)・PERFORMED_CHECK_CELLS=J14:J18・ラベルK14:K18・PERFORMED_NOTE_CELL=K19・PERFORMED_HEADER_CELL=J13', 'CB設置', cbOk + '/4']]);
  w([['対応結果CB', 'B14:B19 / E14:E19 / H14:H19(元配置に復帰)', '実施アクション', 'J14:J18(cb)/K14:K18(ラベル)']]);
  w([['06ログ記録', 'handleAction_→readPerformedActions_(J14:J18)→メモに「実施: 電話/SMS」付記(定数駆動)', '登録後クリア', 'clearPerformedActions_(J14:J18)']]);
  w([['B5〜B9', snapB === sh.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|') ? '不変' : '⚠変化', 'メール数式/入力規則', '不変']]);
  w([['メール作成エリア', mailHead || '(見出し未検出)', 'N21停止系警告', nz(sh.getRange('N21').getDisplayValue()) === snapN21 ? '不変' : '⚠変化']]);
  w([['バックアップ', bkName + '(非表示・03全体copyTo)', '01/02/06/11/13・連絡先・トリガー', '不触']]);
  w([['備考', note.join(' / ') || 'なし', '検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(元配置復帰・実施J/K・CB4個・旧N/Oクリア・列幅復元・B5-B9/メール/N21不変)']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 360); out.setColumnWidth(4, 320); } catch (e4) {}
  ss.toast(errs.length ? '要確認: ' + errs.join('/') : '再修正完了: 結果A/B・D/E・G/H(名左CB右)/実施J/K・列幅復元', '03再修正', 10);
  return { errs: errs, cbOk: cbOk, backup: bkName, sheet: resName };
}
