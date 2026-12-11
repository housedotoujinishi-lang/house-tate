/* ============================================================
 * stop_warning_20260708.js — 03停止系顧客警告（2026-07-08 実装）
 *
 * B5で顧客を選択(または02からジャンプ)した時、01のJ/M/N/Q/Tを見て
 * 停止系・長期系ならN21に警告を表示する。表示のみ(登録ブロック・データ更新なし)。
 *   - 停止系(赤・責任者確認): 連絡不要/対応終了/対応停止/追客停止/見送り/売却意思なし/
 *     失注/キャンセル/売却済み/媒介取得済み/媒介済み/他社決定/査定不要/今は売らない/完了/対象外
 *   - 長期系(橙・方針確認): 長期追客/長期追客中/他社進行中 ※完全停止ではないため文言は控えめ
 * フック: refreshHistoryForSelected_ の末尾1行(B5編集と02ジャンプの両経路を通る)。
 * setupStopWarning_20260708 = バックアップ+N21空き検証+分類自己テスト+初回表示+結果シート。
 * ========================================================== */

var SW_CELL = 'N21';
var SW_HARD = ['連絡不要', '対応終了', '対応停止', '追客停止', '見送り', '売却意思なし', '失注', 'キャンセル', '売却済み', '媒介取得済み', '媒介済み', '他社決定', '査定不要', '今は売らない', '完了', '対象外'];
var SW_SOFT = ['長期追客', '長期追客中', '他社進行中'];

/** J/M/N/Q/T から警告レベルと文言を決める(純関数・テスト可能)。 */
function swClassify_(J, M, N, Q, T){
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  J = nz(J); M = nz(M); N = nz(N); Q = nz(Q); T = nz(T);
  var hardHit = '';
  [N, T, J].forEach(function(v){ if (!hardHit && v && SW_HARD.indexOf(v) >= 0) hardHit = v; });
  if (hardHit){
    return { level: 'hard', msg: '⚠ この顧客は「' + hardHit + '」扱いです。架電・SMS・メール前に責任者確認してください。' };
  }
  var softHit = '';
  [M, N, T].forEach(function(v){ if (!softHit && v && SW_SOFT.indexOf(v) >= 0) softHit = v; });
  if (softHit){
    return { level: 'soft', msg: '⚠ 現在「' + softHit + '」です。通常追客ではなく、次回対応日と方針' + (Q ? '(予定: ' + Q.slice(0, 20) + ')' : '') + 'を確認してください。' };
  }
  return { level: '', msg: '' };
}

/** 03のZ1(選択中の完全キー)から01を引いてN21の警告を更新(表示のみ)。 */
function updateStopWarning_(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  if (!sh3) return;
  var cell = sh3.getRange(SW_CELL);
  var key = String(sh3.getRange('Z1').getValue() || '').trim();
  var clear = function(){ cell.clearContent(); try { cell.setFontColor('#000000').setFontWeight('normal'); } catch (e) {} };
  if (!key){ clear(); return; }
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var last = sh1.getLastRow();
  if (last < 2){ clear(); return; }
  var keys = sh1.getRange(2, COL.customerKey, last - 1, 1).getDisplayValues();
  var row = 0;
  for (var i = 0; i < keys.length; i++){
    if (String(keys[i][0]).trim() === key){ row = i + 2; break; }
  }
  if (!row){ clear(); return; }
  var r = sh1.getRange(row, 1, 1, COL.customerKey).getDisplayValues()[0];
  var res = swClassify_(r[COL.callStatus - 1], r[COL.stage - 1], r[COL.currentStatus - 1], r[COL.nextActionContent - 1], r[COL.actionState - 1]);
  if (!res.level){ clear(); return; }
  cell.setValue(res.msg);
  try { cell.setFontWeight('bold').setFontColor(res.level === 'hard' ? '#cc0000' : '#b45309').setWrap(true); } catch (e) {}
}

/** 実装セットアップ(バックアップ+N21検証+自己テスト+初回表示+結果シート)。 */
function setupStopWarning_20260708(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_03停止系警告_適用前バックアップ_' + stamp;
  var resName = '99_03停止系警告_実装結果_' + stamp;
  if (ss.getSheetByName(bkName) || ss.getSheetByName(resName)) throw new Error('[中止] 同名シートあり(無変更)');
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  if (!sh3) throw new Error('[中止] 03が見つかりません');

  // N21の空き検証(無変更区間)
  var n21 = String(sh3.getRange(SW_CELL).getDisplayValue() || '').trim();
  if (n21 && n21.indexOf('⚠') !== 0) throw new Error('[中止] N21に既存の値「' + n21.slice(0, 30) + '」があります(無変更)');
  var b5 = sh3.getRange('B5').getDisplayValue();
  var n20 = sh3.getRange('N20').getDisplayValue();
  var cb = sh3.getRange('N14:N18').getValues().map(function(r){ return String(r[0]); }).join(',');

  // 03バックアップ
  var bk = sh3.copyTo(ss);
  bk.setName(bkName);
  try { bk.hideSheet(); } catch (e0) {}

  // 分類自己テスト(純関数・シート不触)
  var tests = [
    ['連絡不要(J)', swClassify_('連絡不要', '', '未対応', '', '対応待ち'), 'hard'],
    ['対応終了(N)', swClassify_('', '', '対応終了', '', '完了'), 'hard'],
    ['見送り(N)', swClassify_('', '', '見送り', '90日後に状況確認', '長期追客中'), 'hard'],
    ['売却済み(N)', swClassify_('', '', '売却済み', '', '完了'), 'hard'],
    ['T=対象外', swClassify_('', '', '未対応', '', '対象外'), 'hard'],
    ['長期追客(M)', swClassify_('', '長期追客', '長期追客', '状況確認', '長期追客中'), 'soft'],
    ['他社進行中(N)', swClassify_('', '', '他社進行中', '状況確認（他社進捗）', '長期追客中'), 'soft'],
    ['通常顧客', swClassify_('未通電', '初動中', '未対応', '初回架電', '対応待ち'), ''],
    ['通電済み通常', swClassify_('通電済み', '初動中', '架電・通電', '査定方法確認・次回連絡', '次回対応待ち'), ''],
    ['空欄行', swClassify_('', '', '', '', ''), '']
  ];
  var pass = 0;
  var testRows = [['ケース', '期待', '判定', '文言', '結果']];
  tests.forEach(function(t){
    var ok = t[1].level === t[2];
    if (ok) pass++;
    testRows.push([t[0], t[2] || '(警告なし)', t[1].level || '(警告なし)', t[1].msg.slice(0, 60), ok ? 'PASS' : '**FAIL**']);
  });

  // 初回表示(現在の選択顧客に対して1回実行)
  var initErr = '';
  try { updateStopWarning_(); } catch (e1){ initErr = String(e1 && e1.message).slice(0, 80); }
  var n21After = sh3.getRange(SW_CELL).getDisplayValue();

  // 不変検証
  var errs = [];
  if (pass !== tests.length) errs.push('自己テスト' + pass + '/' + tests.length);
  if (sh3.getRange('B5').getDisplayValue() !== b5) errs.push('B5が変化');
  if (sh3.getRange('N20').getDisplayValue() !== n20) errs.push('N20が変化');
  if (sh3.getRange('N14:N18').getValues().map(function(r){ return String(r[0]); }).join(',') !== cb) errs.push('N14:N18チェックボックスが変化');
  if (initErr) errs.push('初回表示エラー: ' + initErr);

  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['03停止系警告 実装結果', '生成: ' + stamp, '判定', errs.length ? '要確認' : 'OK']]);
  w([['警告表示位置', SW_CELL + '(N20実施アクション注意の直下・表示のみ)', '03バックアップ', bkName + '(非表示)']]);
  w([['判定列', '01のJ通電状況/M対応段階/N現在ステータス/Q次回対応内容(文言表示用)/T対応状態', '更新契機', 'B5選択・02からのジャンプ(refreshHistoryForSelected_末尾フック)']]);
  w([['停止系(赤・責任者確認)', SW_HARD.join('/'), '長期系(橙・方針確認)', SW_SOFT.join('/')]]);
  w([['自己テスト', pass + '/' + tests.length + ' PASS', '現在の選択顧客のN21', n21After || '(警告なし=通常顧客)']]);
  w([['不変確認', errs.length ? 'NG: ' + errs.join(' / ') : 'B5/N20/N14:N18すべて不変。対応登録処理・01/06/02/連絡先/トリガー不触']]);
  w([['']]);
  w(testRows);
  try { out.setFrozenRows(7); out.setColumnWidth(4, 320); } catch (e2) {}
  ss.toast(errs.length ? '要確認: ' + errs.join('/') : '停止系警告を実装(自己テスト' + pass + '/' + tests.length + ')', '03警告', 8);
  return { sheet: resName, pass: pass, errs: errs };
}
