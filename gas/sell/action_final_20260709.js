/* ============================================================
 * action_final_20260709.js — 03アクション欄 最終レイアウト（2026-07-09 承認待ち）
 *
 * 全ブロック「ラベル左/CB右」で統一・実施アクションを最左A/Bへ:
 *   実施=A(ラベル)/B(cb) ・ 初動=D(ラベル)/E(cb) ・ 査定=G(ラベル)/H(cb) ・ 保留=J(ラベル)/K(cb) ・ 余白C/F/I
 * 列幅は基本維持(上部顧客情報エリア保護)。保留ラベル用にJ列のみ90→150へ拡幅(上部はJ6=禁止トークラベルのみで安全)。
 * 旧N:O(および現J/Kの実施)を含む A13:O19 を一旦クリアして再描画。
 *
 * 【安全設計】自作再描画で完結。書込前ガード→03全体バックアップ→A13:O19クリア→
 *   最終配置描画→J列のみ拡幅→B5-B9/メール/Z-AA/N21/A21メール見出し 不変検証。書込後throwしない。
 * ========================================================== */

function runActionPanelFinal_20260709(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_03アクション欄最終レイアウト修正前バックアップ_' + stamp;
  var resName = '99_03アクション欄最終レイアウト修正結果_' + stamp;
  if (ss.getSheetByName(bkName) || ss.getSheetByName(resName)) throw new Error('[中止] 同名シートあり(無変更)');
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh) throw new Error('[中止] 03が見つかりません');

  var NAVY = '#1f3a6e', WHITE = '#ffffff', YELLOW = '#ffd633', CELLBG = '#f5f8ff', CBBG = '#e9f0fa';
  var HDR = 13, R0 = 14, N = 6;

  // ---- 書込前ガード(現在=前回配置: 初動A(名)/B(cb)・実施J(cb)/K(ラベル)) ----
  if (nz(sh.getRange('A14').getDisplayValue()) !== '架電・通電') throw new Error('[中止] A14が「' + nz(sh.getRange('A14').getDisplayValue()) + '」(前回配置ならA14=架電・通電)。無変更で停止');
  if (nz(sh.getRange('K14').getDisplayValue()) !== '電話した') throw new Error('[中止] K14が「' + nz(sh.getRange('K14').getDisplayValue()) + '」(前回配置ならK14=電話した)。無変更で停止');
  if (nz(sh.getRange('B5').getDisplayValue()) === '' && nz(sh.getRange('A5').getDisplayValue()) === '') throw new Error('[中止] B5周辺が想定外。無変更で停止');

  // ---- スナップショット(不変検証用) ----
  var snapB = sh.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|');
  var snapMail = sh.getRange('B23').getFormula() + '|' + sh.getRange('B24').getFormula() + '|' + sh.getRange('A27').getFormula();
  var snapZ = JSON.stringify(sh.getRange('Z1:AA135').getDisplayValues());
  var b5Dv = (sh.getRange('B5').getDataValidation() != null);
  var b6Dv = (sh.getRange('B6').getDataValidation() != null);
  var snapN21 = nz(sh.getRange('N21').getDisplayValue());
  var mailHead = '';
  for (var mr = 20; mr <= 27; mr++){ var v = nz(sh.getRange(mr, 1).getDisplayValue()); if (v.indexOf('作成メール') >= 0 || v.indexOf('メール') >= 0){ mailHead = mr + ':' + v; break; } }
  // 上部エリア(A1:M12)の主要ラベルを保全確認
  var snapTop = nz(sh.getRange('A6').getDisplayValue()) + '|' + nz(sh.getRange('E6').getDisplayValue()) + '|' + nz(sh.getRange('J6').getDisplayValue()) + '|' + nz(sh.getRange('K6').getDisplayValue()).slice(0, 10);
  var wBefore = {}; [1, 2, 3, 5, 6, 8, 9, 11, 12, 13].forEach(function(c){ wBefore[c] = sh.getColumnWidth(c); });

  // ---- バックアップ ----
  var bk = sh.copyTo(ss);
  bk.setName(bkName);
  try { bk.hideSheet(); } catch (e0) {}

  // ---- クリア(A13:O19) ----
  var note = [];
  try {
    ['A', 'B', 'D', 'E', 'G', 'H', 'J', 'K', 'N'].forEach(function(L){ try { sh.getRange(L + '14:' + L + '19').removeCheckboxes(); } catch (e) {} });
  } catch (e1){ note.push('旧CB除去一部失敗:' + e1.message); }
  try { sh.getRange(HDR, 1, 1, 15).breakApart(); } catch (e2) {}
  var wipe = sh.getRange(HDR, 1, 19 - HDR + 1, 15);
  wipe.clearContent();
  try { wipe.setBackground(null).setFontColor(null).setFontWeight('normal').setBorder(false, false, false, false, false, false).setWrap(false); } catch (e3){ note.push('書式クリア一部失敗:' + e3.message); }

  // ---- 実施アクション A(ラベル)/B(cb) 5項目 rows14-18 ----
  sh.getRange(HDR, 1, 1, 2).merge().setValue('実施アクション(やった行動に✓)').setFontWeight('bold').setFontColor(WHITE).setBackground(NAVY).setHorizontalAlignment('center');
  sh.getRange(14, 1, 5, 1).setValues(PERFORMED_LABEL_TEXTS.map(function(x){ return [x]; })).setBackground(CELLBG).setVerticalAlignment('middle');
  var pcb = sh.getRange(14, 2, 5, 1);
  pcb.insertCheckboxes();
  pcb.setBackground(CBBG).setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.getRange(HDR, 1, 19 - HDR + 1, 2).setBorder(true, true, true, true, true, true);
  sh.getRange(HDR, 1, 1, 2).setBorder(null, null, true, null, null, null, YELLOW, SpreadsheetApp.BorderStyle.SOLID_THICK);
  sh.getRange(PERFORMED_NOTE_CELL).setFontColor('#b00000').setFontWeight('bold');   // A19注意

  // ---- 結果3ブロック(ラベル左/CB右) 初動D/E・査定G/H・保留J/K ----
  var RESULT = [
    { title:'初動・連絡', nameCol:4,  cbCol:5,  names:['架電・通電','架電・不通','メール送信','折返し待ち','メール希望','売却相談'] },
    { title:'査定・進行', nameCol:7,  cbCol:8,  names:['机上査定希望','査定書作成中','査定書送付','訪問査定予定','他社進行中','媒介取得済み'] },
    { title:'保留・終了', nameCol:10, cbCol:11, names:['長期追客へ移行','見送り','連絡不要','売却済み','対応終了','メモ追加'] }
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

  // ---- 列幅: J列のみ拡幅(保留ラベル用・上部はJ6禁止トークラベルのみで安全)。他は維持 ----
  var jBefore = sh.getColumnWidth(10);
  try { if (jBefore < 150) sh.setColumnWidth(10, 150); } catch (eJ){ note.push('J列拡幅失敗:' + eJ.message); }
  for (var r = HDR; r <= 19; r++){ try { sh.setRowHeight(r, 28); } catch (e) {} }
  SpreadsheetApp.flush();

  // ---- 検証 ----
  var errs = [];
  if (nz(sh.getRange(14, 1).getDisplayValue()) !== '電話した') errs.push('A14ラベル不正(実施)');
  if (nz(sh.getRange(14, 4).getDisplayValue()) !== '架電・通電') errs.push('D14名前不正(初動)');
  if (nz(sh.getRange(14, 7).getDisplayValue()) !== '机上査定希望') errs.push('G14名前不正(査定)');
  if (nz(sh.getRange(14, 10).getDisplayValue()) !== '長期追客へ移行') errs.push('J14名前不正(保留)');
  var cbOk = 0;
  [[14, 2], [14, 5], [14, 8], [14, 11]].forEach(function(rc){ var dv = sh.getRange(rc[0], rc[1]).getDataValidation(); if (dv && String(dv.getCriteriaType()) === 'CHECKBOX') cbOk++; });
  if (cbOk !== 4) errs.push('CBが4ブロック揃わない(' + cbOk + '/4)');
  if (nz(sh.getRange('O14').getDisplayValue()) !== '' || nz(sh.getRange('N13').getDisplayValue()) !== '') errs.push('旧N:O実施が残存');
  // 上部エリア保全(J拡幅以外の列幅不変・主要ラベル不変)
  var topNow = nz(sh.getRange('A6').getDisplayValue()) + '|' + nz(sh.getRange('E6').getDisplayValue()) + '|' + nz(sh.getRange('J6').getDisplayValue()) + '|' + nz(sh.getRange('K6').getDisplayValue()).slice(0, 10);
  if (topNow !== snapTop) errs.push('上部ラベル(A6/E6/J6/K6)が変化');
  var wChanged = [];
  [1, 2, 3, 5, 6, 8, 9, 11, 12, 13].forEach(function(c){ if (sh.getColumnWidth(c) !== wBefore[c]) wChanged.push(String.fromCharCode(64 + c)); });
  if (wChanged.length) errs.push('J以外の列幅が変化: ' + wChanged.join(','));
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
  w([['03アクション欄 最終レイアウト 結果', '生成: ' + stamp, '判定', errs.length ? '要確認' : 'OK']]);
  w([['修正前配置', '初動=A(名)/B(cb)・査定=D(名)/E(cb)・保留=G(名)/H(cb)・実施=J(cb)/K(ラベル)', '修正後配置', '実施=A(ラベル)/B(cb)・初動=D(名)/E(cb)・査定=G(名)/H(cb)・保留=J(名)/K(cb)・余白C/F/I']]);
  w([['全ブロックの向き', 'ラベル左・チェック右に統一(実施も含む)', '変更セル範囲', 'A13:O19再構築+旧N:O(実施)クリア']]);
  w([['変更した列幅', 'J列 ' + jBefore + '→' + sh.getColumnWidth(10) + 'px(保留ラベル用)。他の列幅は全て維持', 'CB設置', cbOk + '/4']]);
  w([['実施アクション参照(コード)', 'PERFORMED_CHECK_CELLS=B14:B18・ラベル=A14:A18・PERFORMED_HEADER_CELL=A13・PERFORMED_NOTE_CELL=A19', '対応結果チェック参照(コード)', 'onEdit CB列 E(5)→名D(4)・H(8)→G(7)・K(11)→J(10)。PANEL_BLOCKS col4/7/10 cbCol5/8/11']]);
  w([['実施がA:Bへ', '見出しA13:B13・ラベルA14:A18・CB B14:B18', '対応結果CB', '初動E14:E19・査定H14:H19・保留K14:K19']]);
  w([['06ログ記録', 'handleAction_→readPerformedActions_(B14:B18)→メモに「実施: 電話/SMS」付記(定数駆動・記録内容不変)', '登録後クリア', 'clearPerformedActions_(B14:B18)']]);
  w([['上部顧客情報エリア', (topNow === snapTop && wChanged.length === 0) ? '不変(J拡幅のみ・主要ラベル/他列幅維持)' : '⚠要確認', 'B5〜B9', snapB === sh.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|') ? '不変' : '⚠変化']]);
  w([['メール作成エリア', mailHead || '(未検出)', 'N21停止系警告', nz(sh.getRange('N21').getDisplayValue()) === snapN21 ? '不変' : '⚠変化']]);
  w([['バックアップ', bkName + '(非表示・03全体copyTo)', '01/02/06/11/13・連絡先・トリガー', '不触']]);
  w([['備考', note.join(' / ') || 'なし', '検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(全ブロックラベル左/CB右・実施A:B・CB4個・旧N:Oクリア・上部/列幅保全・B5-B9/メール/N21不変)']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 360); out.setColumnWidth(4, 340); } catch (e4) {}
  ss.toast(errs.length ? '要確認: ' + errs.join('/') : '最終配置完了: 実施A/B・初動D/E・査定G/H・保留J/K(全てラベル左/CB右)', '03最終', 10);
  return { errs: errs, cbOk: cbOk, backup: bkName, sheet: resName };
}
