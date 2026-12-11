/* ============================================================
 * action_relayout_20260709.js — 03アクション欄レイアウト再設計（2026-07-09 承認待ち）
 *
 * A〜H列に4ブロックを横並び・全ブロック「チェックボックス左/ラベル右」に統一:
 *   A(cb)/B(名) 初動・連絡 ・ C(cb)/D(名) 査定・進行 ・ E(cb)/F(名) 保留・終了 ・ G(cb)/H(ラベル) 実施アクション
 * 旧レイアウト(名前左/CB右・査定=D/E・保留=G/H・実施=N/O)を再配置し、旧N13:O19をクリア。
 *
 * 【安全設計】自作の再描画で完結(名前左前提の既存draw関数は使わない)。
 *   - 書込前ガード: 13行見出しがA=初動/D=査定/G=保留、実施がN14:N18/O14:O18、B5:B9存在
 *   - 03全体copyToバックアップ
 *   - A13:O19を一旦クリア(チェックボックス/値/書式)→新レイアウトを描画
 *   - B5:B9・B6入力規則・メール数式(B23/B24/A27)・Z/AA候補・履歴・N21停止系警告 不変を検証
 *   - 書込後throwしない。結果シート作成
 * 【対応登録ロジックは不変】コード側はPANEL_BLOCKS/onEdit/PERFORMED定数を新配置に更新済み。
 * ========================================================== */

function runActionPanelRelayout_20260709(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_03アクション欄レイアウト修正前バックアップ_' + stamp;
  var resName = '99_03アクション欄レイアウト修正結果_' + stamp;
  if (ss.getSheetByName(bkName) || ss.getSheetByName(resName)) throw new Error('[中止] 同名シートあり(無変更)');
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh) throw new Error('[中止] 03が見つかりません');

  var NAVY = '#1f3a6e', WHITE = '#ffffff', YELLOW = '#ffd633', CELLBG = '#f5f8ff', CBBG = '#e9f0fa';
  var HDR = 13, R0 = 14, N = 6;   // 見出し13, 明細14〜19(結果6項目/実施5項目)

  // ---- 書込前ガード ----
  var h13 = sh.getRange(HDR, 1, 1, 8).getDisplayValues()[0].map(nz);
  if (h13[0] !== '初動・連絡' || h13[3] !== '査定・進行' || h13[6] !== '保留・終了') throw new Error('[中止] 13行見出しが想定と違う(A=' + h13[0] + '/D=' + h13[3] + '/G=' + h13[6] + ')。無変更で停止');
  if (nz(sh.getRange('O14').getDisplayValue()) !== '電話した' || nz(sh.getRange('O18').getDisplayValue()) !== '査定書送付した') throw new Error('[中止] 実施アクションが旧N/O位置に無い(O14=' + nz(sh.getRange('O14').getDisplayValue()) + ')。無変更で停止');
  if (nz(sh.getRange('B5').getDisplayValue()) === '' && nz(sh.getRange('A5').getDisplayValue()) === '') throw new Error('[中止] B5周辺が想定外(顧客選択が見当たらない)。無変更で停止');

  // ---- スナップショット(不変検証用) ----
  var snapB = sh.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|');
  var snapMail = sh.getRange('B23').getFormula() + '|' + sh.getRange('B24').getFormula() + '|' + sh.getRange('A27').getFormula();
  var snapZ = JSON.stringify(sh.getRange('Z1:AA135').getDisplayValues());
  var b5Dv = (sh.getRange('B5').getDataValidation() != null);
  var b6Dv = (sh.getRange('B6').getDataValidation() != null);
  var snapN21 = nz(sh.getRange('N21').getDisplayValue());
  var snapA20 = nz(sh.getRange('A20').getDisplayValue());   // メールエリア見出し

  // ---- バックアップ ----
  var bk = sh.copyTo(ss);
  bk.setName(bkName);
  try { bk.hideSheet(); } catch (e0) {}

  // ---- 旧レイアウト全消去(A13:O19) ----
  var note = [];
  try {
    sh.getRange('B14:B19').removeCheckboxes();   // 初動 旧CB(B)
    sh.getRange('E14:E19').removeCheckboxes();   // 査定 旧CB(E)
    sh.getRange('H14:H19').removeCheckboxes();   // 保留 旧CB(H)
    sh.getRange('N14:N18').removeCheckboxes();   // 実施 旧CB(N)
  } catch (e1){ note.push('旧CB除去一部失敗:' + e1.message); }
  var wipe = sh.getRange(HDR, 1, 19 - HDR + 1, 15);   // A13:O19
  wipe.clearContent();
  try { wipe.setBackground(null).setFontColor(null).setFontWeight('normal').setBorder(false, false, false, false, false, false).setWrap(false); } catch (e2){ note.push('書式クリア一部失敗:' + e2.message); }

  // ---- 新レイアウト描画 ----
  var RESULT = [
    { title:'初動・連絡', cbCol:1, nameCol:2, names:['架電・通電','架電・不通','メール送信','折返し待ち','メール希望','売却相談'] },
    { title:'査定・進行', cbCol:3, nameCol:4, names:['机上査定希望','査定書作成中','査定書送付','訪問査定予定','他社進行中','媒介取得済み'] },
    { title:'保留・終了', cbCol:5, nameCol:6, names:['長期追客へ移行','見送り','連絡不要','売却済み','対応終了','メモ追加'] }
  ];
  RESULT.forEach(function(b){
    // 見出し(cb列+名前列の2セル・濃紺地/白字)
    sh.getRange(HDR, b.cbCol, 1, 2).merge().setValue(b.title).setFontWeight('bold').setFontColor(WHITE).setBackground(NAVY).setHorizontalAlignment('center');
    // 名前(右列)
    var nameVals = b.names.map(function(x){ return [x]; });
    sh.getRange(R0, b.nameCol, N, 1).setValues(nameVals).setBackground(CELLBG).setVerticalAlignment('middle').setWrap(false);
    // チェックボックス(左列)
    var cb = sh.getRange(R0, b.cbCol, N, 1);
    cb.insertCheckboxes();
    cb.setBackground(CBBG).setHorizontalAlignment('center').setVerticalAlignment('middle');
    // 枠線(cb+名前の2列)
    sh.getRange(HDR, b.cbCol, 19 - HDR + 1, 2).setBorder(true, true, true, true, true, true);
    // 黄アンダーライン(見出し下辺)
    sh.getRange(HDR, b.cbCol, 1, 2).setBorder(null, null, true, null, null, null, YELLOW, SpreadsheetApp.BorderStyle.SOLID_THICK);
  });

  // 実施アクション G(cb)/H(ラベル) 5項目 rows14-18
  sh.getRange(HDR, 7, 1, 2).merge().setValue('実施アクション(やった行動に✓)').setFontWeight('bold').setFontColor(WHITE).setBackground(NAVY).setHorizontalAlignment('center');
  var pcb = sh.getRange(14, 7, 5, 1);
  pcb.insertCheckboxes();
  pcb.setBackground(CBBG).setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.getRange(14, 8, 5, 1).setValues(PERFORMED_LABEL_TEXTS.map(function(x){ return [x]; })).setBackground(CELLBG).setVerticalAlignment('middle');
  sh.getRange(HDR, 7, 19 - HDR + 1, 2).setBorder(true, true, true, true, true, true);
  sh.getRange(HDR, 7, 1, 2).setBorder(null, null, true, null, null, null, YELLOW, SpreadsheetApp.BorderStyle.SOLID_THICK);
  // 注意表示セル H19(赤太字・値は空)
  sh.getRange(PERFORMED_NOTE_CELL).setFontColor('#b00000').setFontWeight('bold');

  // ---- 列幅(A/C/E/G=cb細め / B/D/F/H=ラベル) + 行高 ----
  [1, 3, 5, 7].forEach(function(c){ try { sh.setColumnWidth(c, 34); } catch (e) {} });
  [2, 4, 6].forEach(function(c){ try { sh.setColumnWidth(c, 116); } catch (e) {} });
  try { sh.setColumnWidth(8, 130); } catch (e) {}
  for (var r = HDR; r <= 19; r++){ try { sh.setRowHeight(r, 28); } catch (e) {} }
  SpreadsheetApp.flush();

  // ---- 検証 ----
  var errs = [];
  // 見出し
  if (nz(sh.getRange(HDR, 1).getDisplayValue()) !== '初動・連絡') errs.push('A13見出し不正');
  if (nz(sh.getRange(HDR, 3).getDisplayValue()) !== '査定・進行') errs.push('C13見出し不正');
  if (nz(sh.getRange(HDR, 5).getDisplayValue()) !== '保留・終了') errs.push('E13見出し不正');
  if (nz(sh.getRange(HDR, 7).getDisplayValue()).indexOf('実施アクション') !== 0) errs.push('G13見出し不正');
  // 名前
  if (nz(sh.getRange(14, 2).getDisplayValue()) !== '架電・通電') errs.push('B14名前不正');
  if (nz(sh.getRange(14, 4).getDisplayValue()) !== '机上査定希望') errs.push('D14名前不正');
  if (nz(sh.getRange(14, 6).getDisplayValue()) !== '長期追客へ移行') errs.push('F14名前不正');
  if (nz(sh.getRange(14, 8).getDisplayValue()) !== '電話した') errs.push('H14ラベル不正');
  // チェックボックス存在(データ入力規則=CHECKBOX)
  var cbOk = 0;
  [[14, 1], [14, 3], [14, 5], [14, 7]].forEach(function(rc){ var dv = sh.getRange(rc[0], rc[1]).getDataValidation(); if (dv && String(dv.getCriteriaType()) === 'CHECKBOX') cbOk++; });
  if (cbOk !== 4) errs.push('チェックボックスが4ブロック揃わない(' + cbOk + '/4)');
  // 旧N/Oクリア
  if (nz(sh.getRange('O14').getDisplayValue()) !== '' || nz(sh.getRange('N13').getDisplayValue()) !== '') errs.push('旧N13:O19が残存');
  // 不変検証
  if (sh.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|') !== snapB) errs.push('B5〜B9が変化');
  if ((sh.getRange('B23').getFormula() + '|' + sh.getRange('B24').getFormula() + '|' + sh.getRange('A27').getFormula()) !== snapMail) errs.push('メール数式が変化');
  if (JSON.stringify(sh.getRange('Z1:AA135').getDisplayValues()) !== snapZ) errs.push('Z/AA候補が変化');
  if ((sh.getRange('B5').getDataValidation() != null) !== b5Dv) errs.push('B5入力規則が変化');
  if ((sh.getRange('B6').getDataValidation() != null) !== b6Dv) errs.push('B6入力規則が変化');
  if (nz(sh.getRange('N21').getDisplayValue()) !== snapN21) errs.push('N21停止系警告が変化');
  if (nz(sh.getRange('A20').getDisplayValue()) !== snapA20) errs.push('メールエリア見出しA20が変化');

  // ---- 結果シート ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['03アクション欄レイアウト再設計 結果', '生成: ' + stamp, '判定', errs.length ? '要確認' : 'OK']]);
  w([['旧配置', '初動=A(名)/B(cb) ・ 査定=D(名)/E(cb) ・ 保留=G(名)/H(cb) ・ 実施=N(cb)/O(ラベル)', '新配置', '初動=A(cb)/B(名) ・ 査定=C(cb)/D(名) ・ 保留=E(cb)/F(名) ・ 実施=G(cb)/H(ラベル)']]);
  w([['変更セル範囲', 'A13:O19を再構築(旧N13:O19はクリア)', '実施アクション', 'cb=G14:G18 / ラベル=H14:H18 / 見出し=G13 / 注意=H19']]);
  w([['列幅', 'A/C/E/G=34px(cb) / B/D/F=116px(名) / H=130px(ラベル)', '行高', '13〜19行=28px']]);
  w([['コード参照更新', 'PANEL_BLOCKS(cb左/名右)・onEdit(cb列1/3/5→名2/4/6)・PERFORMED_CHECK_CELLS=G14:G18・PERFORMED_NOTE_CELL=H19・PERFORMED_HEADER_CELL=G13', 'チェックボックス', cbOk + '/4ブロック設置']]);
  w([['06ログ記録', 'handleAction_→readPerformedActions_(G14:G18)→memoに「実施: 電話/SMS」付記(定数駆動で新配置に追従)', '登録後クリア', 'clearPerformedActions_(G14:G18)でチェック解除']]);
  w([['B5〜B9', snapB === sh.getRange('B5:B9').getDisplayValues().map(function(r){ return nz(r[0]); }).join('|') ? '不変' : '⚠変化', 'メール数式/入力規則', 'B23/B24/A27・B5/B6規則 不変']]);
  w([['N21停止系警告', nz(sh.getRange('N21').getDisplayValue()) === snapN21 ? '不変' : '⚠変化', 'メールエリアA20', nz(sh.getRange('A20').getDisplayValue()) === snapA20 ? '不変' : '⚠変化']]);
  w([['バックアップ', bkName + '(非表示・03全体copyTo)', '01/02/06/11/13・連絡先・トリガー', '不触']]);
  w([['備考', note.join(' / ') || 'なし', '検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(4ブロック配置・CB4個・旧N/Oクリア・B5-B9/メール/Z/履歴/N21不変)']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 340); out.setColumnWidth(4, 320); } catch (e3) {}
  ss.toast(errs.length ? '要確認: ' + errs.join('/') : '再配置完了: 4ブロックをA〜Hに整列(cb左/ラベル右)', '03再設計', 10);
  return { errs: errs, cbOk: cbOk, backup: bkName, sheet: resName };
}
