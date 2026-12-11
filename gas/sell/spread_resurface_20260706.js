/* ============================================================
 * spread_resurface_20260706.js — 長期追客39件の再浮上日分散（2026-07-06 新設）
 *
 * 【目的】7/6にA群長期追客移行した39件(P=2026/08/05に集中)の再浮上日を
 *   8/5〜8/9の5日間へ 8/8/8/8/7件 に分散する。**P列のみ変更**。
 *   営業状態(M/N/Q/T/S/BC等)は一切変更しない。
 * 【対象】longterm_migrate_a39.jsのA39_ROWS(39行固定)。
 * 【安全装置】実行前に全39行が「M=長期追客/N=長期追客/T=長期追客中/
 *   Q=長期未対応整理・状況確認/P=2026/08/05」に完全一致しなければ書き込みゼロでthrow。
 *   再実行対策: 既に分散済み(P=8/6〜8/9)の行があれば中途半端としてthrow(手動確認へ)。
 * ========================================================== */

function runSpreadLongtermResurface_20260706(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1) throw new Error('[中止] 01が見つかりません');
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_01長期追客再浮上分散前バックアップ_' + stamp;
  var logName = '99_長期追客再浮上分散結果_' + stamp;
  [bkName, logName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートが既に存在: ' + n); });

  var ROWS = A39_ROWS.slice().sort(function(a, b){ return a - b; });   // 行番号順
  if (ROWS.length !== 39) throw new Error('[中止] 対象が39件でない(' + ROWS.length + ')');
  // 分散計画: 8/5×8, 8/6×8, 8/7×8, 8/8×8, 8/9×7
  var DATES = [new Date(2026, 7, 5), new Date(2026, 7, 6), new Date(2026, 7, 7), new Date(2026, 7, 8), new Date(2026, 7, 9)];
  var COUNTS = [8, 8, 8, 8, 7];
  var assign = [];
  var di = 0, used = 0;
  ROWS.forEach(function(rn){
    if (used >= COUNTS[di]){ di++; used = 0; }
    assign.push({ row: rn, newP: DATES[di] });
    used++;
  });

  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var fd = function(d){ return Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd'); };
  var lastCol = sh1.getLastColumn();

  // ---- 実行前検証(全39行が期待状態でなければ書き込みゼロ) ----
  var plans = [];
  assign.forEach(function(a){
    var d = sh1.getRange(a.row, 1, 1, lastCol).getDisplayValues()[0];
    var name = nz(d[COL.customerName - 1]);
    var M = nz(d[COL.stage - 1]), N = nz(d[COL.currentStatus - 1]), P = nz(d[COL.nextActionDate - 1]),
        Q = nz(d[COL.nextActionContent - 1]), T = nz(d[COL.actionState - 1]);
    var errs = [];
    if (M !== '長期追客') errs.push('M=' + M);
    if (N !== '長期追客') errs.push('N=' + N);
    if (T !== '長期追客中') errs.push('T=' + T);
    if (Q !== '長期未対応整理・状況確認') errs.push('Q=' + Q.slice(0, 16));
    if (P !== '2026/08/05') errs.push('P=' + P + '(8/5でない)');
    if (errs.length) throw new Error('[中止] 行' + a.row + '(' + name + ')が条件不一致: ' + errs.join(' / ') + '。書き込みません');
    plans.push({ row: a.row, name: name, phone: nz(d[COL.phone - 1]), addr: nz(d[COL.address - 1]), newP: a.newP, disp: d });
  });

  // 02の現在表示(影響なし検証用: 対象39件はP未来のため現在02に出ていないはず)
  var listCount = function(sheetName){ var sh = ss.getSheetByName(sheetName); if (!sh || sh.getLastRow() < 2) return 0; return sh.getRange(2, 2, sh.getLastRow() - 1, 1).getDisplayValues().filter(function(r){ return nz(r[0]); }).length; };
  var tBefore = listCount(SHEET_TODAY), nBefore = listCount(SHEET_NEXT);

  // ---- バックアップ→適用(P列のみ) ----
  sh1.copyTo(ss).setName(bkName);
  var out = ss.insertSheet(logName);
  var lr = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(lr, 1, nn.length, wd).setValues(nn); lr += nn.length; };
  w([['長期追客 再浮上日分散 結果', '生成: ' + stamp, 'バックアップ', bkName, '対象', '39件(P列のみ変更)']]);
  w([['分散計画', '8/5:8件 / 8/6:8件 / 8/7:8件 / 8/8:8件 / 8/9:7件(行番号順に割当)']]);
  w([['ロールバック', bkName + 'から対象39行のP列を戻す(全行P=2026/08/05に戻すだけでも可)']]);
  w([['行', '顧客名', '電話', '住所', '変更前P', '変更後P', '理由', '判定']]);

  plans.forEach(function(p){
    var formulas = sh1.getRange(p.row, 1, 1, lastCol).getFormulas()[0];
    var cell = sh1.getRange(p.row, COL.nextActionDate);
    cell.setValue(p.newP);
    SpreadsheetApp.flush();
    var after = sh1.getRange(p.row, 1, 1, lastCol).getDisplayValues()[0];
    var errs = [];
    if (nz(after[COL.nextActionDate - 1]) !== fd(p.newP)) errs.push('Pが意図値でない(' + after[COL.nextActionDate - 1] + ')');
    for (var c = 1; c <= lastCol; c++){
      if (c === COL.nextActionDate) continue;
      if (formulas[c - 1] !== '') continue;
      if (nz(p.disp[c - 1]) !== nz(after[c - 1])){ errs.push(columnToLetter_(c) + p.row + 'が意図せず変化'); break; }
    }
    w([[p.row, p.name, p.phone, p.addr.slice(0, 20), '2026/08/05', fd(p.newP), '8/5一斉再浮上の回避(状態は長期追客中のまま)', errs.length ? 'NG: ' + errs.join('/') : 'OK']]);
    if (errs.length) throw new Error('[停止] 行' + p.row + 'の検証NG: ' + errs.join(' / ') + '。以降未変更。バックアップ=' + bkName);
  });

  // ---- 事後検証 ----
  SpreadsheetApp.flush();
  var errsPost = [];
  var dist = {};
  plans.forEach(function(p){
    var pv = nz(sh1.getRange(p.row, COL.nextActionDate).getDisplayValue());
    dist[pv] = (dist[pv] || 0) + 1;
  });
  var expect = { '2026/08/05': 8, '2026/08/06': 8, '2026/08/07': 8, '2026/08/08': 8, '2026/08/09': 7 };
  Object.keys(expect).forEach(function(k){ if ((dist[k] || 0) !== expect[k]) errsPost.push(k + 'が' + (dist[k] || 0) + '件(期待' + expect[k] + ')'); });
  var tAfter = listCount(SHEET_TODAY), nAfter = listCount(SHEET_NEXT);
  if (tAfter !== tBefore) errsPost.push('02本日の件数が変化(' + tBefore + '→' + tAfter + ')');
  if (nAfter !== nBefore) errsPost.push('02翌日の件数が変化(' + nBefore + '→' + nAfter + ')');
  w([['分散結果', Object.keys(dist).sort().map(function(k){ return k + ':' + dist[k] + '件'; }).join(' / '), '02影響', '本日' + tBefore + '→' + tAfter + ' / 翌日' + nBefore + '→' + nAfter]]);
  w([['総合判定', errsPost.length ? 'NG: ' + errsPost.join(' / ') : 'OK: 39件をP列のみ5日間へ分散・他列不変・02現在表示への影響なし']]);
  if (errsPost.length) throw new Error('[停止] 事後検証NG: ' + errsPost.join(' / ') + '。バックアップ=' + bkName);
  ss.toast('再浮上日を分散しました(8/5〜8/9に8/8/8/8/7件)。ログ=' + logName, '再浮上分散', 8);
  return logName;
}
