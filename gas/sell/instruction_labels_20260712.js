/* ============================================================
 * instruction_labels_20260712.js — 方式C 表示名の明確化（2026-07-12）
 *
 * 目的: 「参考情報(ルート標準指示)」と「正本(3分割の実行指示)」を営業が
 *   区別できるよう、ヘッダー表示名7セルのみを変更し、01!V1/03!F10へ注釈を付ける。
 *   数式・判定ロジック(jtJudgeTodo_/n2BuildInstructions_)・U/V数式・04・顧客データ・
 *   件数・並び順は一切変更しない。
 *
 * 恒久化(再生成後も戻らない対応)は別途コード側で実施済み:
 *   - setOneListFormula_ の headers（02本日/翌日）: 'やること'→'対応指示（参考）'
 *   - SPLIT_HEADERS（3分割）: 'やること'→'今日の実行指示（正本）'
 *   - 03デザイン整形 labelRe/longRe・列用途監査 keyRe.today: 新旧名称の両対応
 *   ※ setOneListFormulaV2_(list_filter_v2)はヘッダーを再書込しないため対象外。
 *
 * 本関数は「現在シートの7セル + 2メモ + 結果ログ」だけを作る非破壊関数。手動で1回実行。
 * ========================================================== */
function applyInstructionHeaderLabels_20260712(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var resName = '99_指示表示名変更結果_' + stamp;
  if (ss.getSheetByName(resName)) throw new Error('[中止] 同名結果シートあり(無変更): ' + resName);

  var nz = function(v){ return String(v == null ? '' : v).trim(); };

  // 変更対象7セル: sheet / cell / before(期待現在値) / after(新名称)
  var T = [
    { s: '01_顧客ステータス管理', c: 'V1',  before: '今日やること', after: 'ルート標準指示（参考）' },
    { s: '03_顧客対応画面',       c: 'E10', before: '今日やること', after: 'ルート標準指示（参考）' },
    { s: '02_本日対応リスト',     c: 'I1',  before: 'やること',     after: '対応指示（参考）' },
    { s: '02_翌日対応リスト',     c: 'I1',  before: 'やること',     after: '対応指示（参考）' },
    { s: '02_本日対応_社長',      c: 'I2',  before: 'やること',     after: '今日の実行指示（正本）' },
    { s: '02_本日対応_杤岡',      c: 'I2',  before: 'やること',     after: '今日の実行指示（正本）' },
    { s: '02_本日対応_フリー',    c: 'I2',  before: 'やること',     after: '今日の実行指示（正本）' }
  ];

  // ---- 1) 事前検証: 全シート存在 + 各セルが非数式で現在値=期待値。1つでも想定外なら中止(無変更) ----
  for (var i = 0; i < T.length; i++){
    var sh = ss.getSheetByName(T[i].s);
    if (!sh) throw new Error('[中止] シートなし(無変更): ' + T[i].s);
    var rng = sh.getRange(T[i].c);
    if (rng.getFormula() !== '') throw new Error('[中止] ' + T[i].s + '!' + T[i].c + ' が数式(無変更): ' + rng.getFormula());
    var cur = nz(rng.getValue());
    if (cur !== T[i].before) throw new Error('[中止] ' + T[i].s + '!' + T[i].c + ' の現在値が想定外「' + cur + '」(期待「' + T[i].before + '」)。無変更で中止');
  }

  // ---- 2) ヘッダー値のみ変更(setValueで値のみ・書式は変えない) ----
  T.forEach(function(t){ ss.getSheetByName(t.s).getRange(t.c).setValue(t.after); });

  // ---- 3) 注釈メモ設定 ----
  var note03 = 'ルート条件から生成された参考情報です。\n本日の実行指示は\n02_本日対応_社長・02_本日対応_杤岡・\n02_本日対応_フリーを確認してください。';
  var note01 = '04_追客ルートマスタから生成される標準指示です。\n実際の本日対応は3分割シートの\n『今日の実行指示（正本）』を確認してください。';
  ss.getSheetByName('03_顧客対応画面').getRange('F10').setNote(note03);
  ss.getSheetByName('01_顧客ステータス管理').getRange('V1').setNote(note01);
  SpreadsheetApp.flush();

  // ---- 4) 変更後検証 ----
  var errs = [];
  T.forEach(function(t){
    var rng = ss.getSheetByName(t.s).getRange(t.c);
    if (nz(rng.getValue()) !== t.after) errs.push(t.s + '!' + t.c + ' が「' + t.after + '」でない');
    if (rng.getFormula() !== '') errs.push(t.s + '!' + t.c + ' が数式化');
  });
  var n03ok = (ss.getSheetByName('03_顧客対応画面').getRange('F10').getNote() === note03);
  var n01ok = (ss.getSheetByName('01_顧客ステータス管理').getRange('V1').getNote() === note01);
  if (!n03ok) errs.push('03!F10メモ未設定');
  if (!n01ok) errs.push('01!V1メモ未設定');

  // ---- 5) 結果ログ 99_指示表示名変更結果 ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['指示表示名 変更結果', '生成: ' + stamp, '判定', errs.length ? 'NG' : 'OK']]);
  w([['シート', 'セル', '変更前', '変更後']]);
  T.forEach(function(t){ w([[t.s, t.c, t.before, t.after]]); });
  w([['メモ 03!F10', n03ok ? '設定OK' : 'NG', 'メモ 01!V1', n01ok ? '設定OK' : 'NG']]);
  w([['変更対象', '7セルのみ(＋メモ2件)', '数式変更', 'なし(全セル非数式を事前/事後に確認)']]);
  w([['判定詳細', errs.length ? errs.join(' / ') : 'OK(7セル全て期待値へ変更・数式化なし・メモ2件設定・エラーなし)']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  out.getRange(2, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(1, 190); out.setColumnWidth(3, 150); out.setColumnWidth(4, 200); } catch (e) {}

  if (errs.length) throw new Error('[停止] 変更後検証NG: ' + errs.join(' / ') + '。結果=' + resName);
  ss.toast('指示表示名を変更(7セル)＋注釈メモ2件。ログ=' + resName, '表示名明確化', 8);
  return { changed: T.length, sheet: resName, errs: errs };
}
