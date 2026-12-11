/* ============================================================
 * tidy_ledger_fix_20260707.js — シート表示状態 復元台帳の補修（2026-07-07 新設）
 *
 * 【目的】1:22のrunSheetTidy誤実行(キャンセル)で
 *   99_シート表示状態バックアップ_20260707_整理前 が整理後状態で上書きされたため、
 *   99_不要シート整理結果_20260707_0032 の「表示維持」「非表示化した一覧」から
 *   整理前(30枚表示)の状態を再構成した復元台帳を新規作成する。
 * 【書込】新規シート 99_シート表示状態復元台帳_20260707_補修 の作成のみ。
 *   値変更・表示状態変更・削除・既存台帳の上書きは一切しない。
 * ========================================================== */

function runTidyLedgerFix_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var newName = '99_シート表示状態復元台帳_20260707_補修';
  if (ss.getSheetByName(newName)) throw new Error('[中止] 同名シートが既に存在: ' + newName);
  var src = ss.getSheetByName('99_不要シート整理結果_20260707_0032');
  if (!src) throw new Error('[中止] 参照元 99_不要シート整理結果_20260707_0032 が見つかりません');
  var nz = function(v){ return String(v == null ? '' : v).trim(); };

  // 0032ログから「表示維持」「非表示化した一覧」の行を探して読む(行位置に依存しない)
  var data = src.getRange(1, 1, src.getLastRow(), 2).getDisplayValues();
  var kept = null, hidden = null;
  data.forEach(function(r){
    if (nz(r[0]) === '表示維持') kept = nz(r[1]);
    if (nz(r[0]) === '非表示化した一覧') hidden = nz(r[1]);
  });
  if (!kept || !hidden) throw new Error('[中止] 0032ログに「表示維持」「非表示化した一覧」が見つかりません');
  var keptArr = kept.split('、').map(nz).filter(String);
  var hiddenArr = hidden.split('、').map(nz).filter(String);

  // 整理前に「表示」だったシート = 表示維持 + 非表示化した一覧。
  // ただし 99_シート表示状態バックアップ_20260707_整理前 はtidy実行中に作られたため整理前には存在しない
  var VISBK = '99_シート表示状態バックアップ_20260707_整理前';
  var preVisible = keptArr.filter(function(n){ return n !== VISBK; }).concat(hiddenArr);
  var expected = 30;
  if (preVisible.length !== expected) throw new Error('[中止] 整理前表示の再構成が' + preVisible.length + '枚(期待' + expected + '枚)。keptArr=' + keptArr.length + '/hiddenArr=' + hiddenArr.length);

  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var out = ss.insertSheet(newName);
  var rows = [
    ['シート表示状態 復元台帳(整理前=2026-07-07 0:32実行前の状態)', '生成: ' + stamp, '', ''],
    ['出典: 99_不要シート整理結果_20260707_0032(誤実行で上書きされた整理前台帳の代替)。復元時はこの台帳の「整理前の表示状態」どおりに表示/非表示を戻す。台帳に無いシートはすべて非表示にする(0:32以降に作成されたシートは対象外として現状維持)', '', '', ''],
    ['シート名', '整理前の表示状態', '現在の状態(参考・' + stamp + '時点)', '備考']
  ];
  preVisible.forEach(function(n){
    var s = ss.getSheetByName(n);
    var cur = s ? (s.isSheetHidden() ? '非表示' : '表示') : '(現存せず)';
    var note = hiddenArr.indexOf(n) >= 0 ? '0:32のtidyで非表示化された' : '表示維持のまま';
    rows.push([n, '表示', cur, note]);
  });
  rows.push(['(上記30枚以外の全シート)', '非表示', '-', '0:32時点で既に非表示だった約114枚。' + VISBK + 'は整理中に作成されたため整理前には存在しない']);
  out.getRange(1, 1, rows.length, 4).setValues(rows);
  try { out.getRange(3, 1, 1, 4).setFontWeight('bold'); out.setFrozenRows(3); out.setColumnWidth(1, 340); out.setColumnWidth(4, 260); } catch (e) {}
  ss.toast('復元台帳を作成: ' + newName + '(整理前表示' + preVisible.length + '枚)。表示状態は変更していません', '台帳補修', 8);
  return newName;
}

// repush 20260707-0147 (stale-tab save clobbered previous push)
