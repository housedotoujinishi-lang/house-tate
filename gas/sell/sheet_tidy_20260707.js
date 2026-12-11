/* ============================================================
 * sheet_tidy_20260707.js — 不要シート整理・表示整理（2026-07-07 新設・削除なし）
 *
 * 【1回の実行で】
 *   ①99_バックアップ索引を最新版に再構築(推奨処理・削除前バックアップ要否列を追加)
 *   ②表示状態を「99_シート表示状態バックアップ_20260707_整理前」に保存
 *   ③KEEP_VISIBLE_SHEETS(15枚)+今回の成果物以外を非表示化(削除は一切しない)
 *   ④99_削除候補プレビュー_日時 を作成(削除は別承認・ここでは一覧化のみ)
 *   ⑤99_不要シート整理結果_日時 に検証つきで記録
 * 【値・数式の変更なし】表示/非表示と新規シート作成のみ。
 * ========================================================== */

/** 強い削除候補(旧版・試作) */
var TIDY_DELETE_STRONG = ['03_UI改修テスト', '04_追客入力UI_試作', '旧_対応アクション',
  '03_顧客対応画面_デザイン変更前_20260619_0149', '03_顧客対応画面_接続修復前_20260620_0153',
  '03_顧客対応画面_接続修復前_20260620_2108', '03_顧客対応画面_接続修復前_20260630_2131'];
/** 一時系の将来削除候補 */
var TIDY_DELETE_TEMP = ['99_新規顧客取込確認_一時', '99_Gmail新規反響取込ログ_一時', '99_取込分売却理由補正_一時',
  '99_09メール正本反映差分_一時', '99_不足メールルート提案_一時', '99_メール文面修正差分_一時',
  '99_おうちクラベル新規反響取込ログ_一時', '99_Gmail自動取込実行ログ_一時'];

function runSheetTidy_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var now = new Date();
  var stamp = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var visBkName = '99_シート表示状態バックアップ_20260707_整理前';
  var delPrevName = '99_削除候補プレビュー_' + stamp;
  var logName = '99_不要シート整理結果_' + stamp;
  [delPrevName, logName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートが既に存在: ' + n); });
  var nz = function(v){ return String(v == null ? '' : v).trim(); };

  // 今回の成果物(非表示にしない)
  var keepExtra = {}; [visBkName, delPrevName, logName].forEach(function(n){ keepExtra[n] = 1; });
  var keepSet = {}; KEEP_VISIBLE_SHEETS.forEach(function(n){ keepSet[n] = 1; });

  // ---- 事前検証用スナップショット ----
  var shE = ss.getSheetByName('02_今日の営業指示');
  var eCountBefore = shE ? nz(shE.getRange('C1').getDisplayValue()) : '';
  var sh3 = ss.getSheetByName('03_顧客対応画面');
  var b5Before = sh3 ? sh3.getRange('B5').getDisplayValue() : '';
  var sh1 = ss.getSheetByName('01_顧客ステータス管理');
  var rows01Before = sh1 ? sh1.getLastRow() : 0;

  var sheets = ss.getSheets();
  var visBefore = sheets.filter(function(s){ return !s.isSheetHidden(); }).length;

  // ---- ②表示状態バックアップ ----
  var vb = ss.getSheetByName(visBkName);
  if (!vb) vb = ss.insertSheet(visBkName); else vb.clear();
  var stateRows = [['シート名', '整理前の表示状態', '記録: ' + stamp]];
  sheets.forEach(function(s){ if (s.getName() !== visBkName) stateRows.push([s.getName(), s.isSheetHidden() ? '非表示' : '表示', '']); });
  vb.getRange(1, 1, stateRows.length, 3).setValues(stateRows);

  // ---- ①索引の再構築 ----
  var strongSet = {}; TIDY_DELETE_STRONG.forEach(function(n){ strongSet[n] = 1; });
  var tempSet = {}; TIDY_DELETE_TEMP.forEach(function(n){ tempSet[n] = 1; });
  var idx = [];
  sheets.forEach(function(s){
    var name = s.getName();
    if (name === '99_バックアップ索引') return;
    var kind = /バックアップ|原本|表示状態/.test(name) ? 'バックアップ' : /結果/.test(name) ? '結果ログ' : /プレビュー/.test(name) ? 'プレビュー' : /診断|チェック|ダンプ|検証|設計/.test(name) ? '診断' : /一時/.test(name) ? '一時' : /^(0\d|1[012])_|^シート1$|^旧_/.test(name) ? '本番/運用' : '不明';
    var target = (name.match(/(00|01|02本日|02翌日|02|03|06|07|09|11|12)/) || ['', ''])[1] || '';
    var dm = name.match(/(2026\d{4})[_]?(\d{4,6})?/);
    var dateS = dm ? (dm[1].slice(0, 4) + '/' + dm[1].slice(4, 6) + '/' + dm[1].slice(6, 8) + (dm[2] ? ' ' + dm[2].slice(0, 2) + ':' + dm[2].slice(2, 4) : '')) : '';
    var recent = dm ? (dm[1] >= '20260704') : false;
    var imp = '低', del = '将来削除候補', why = '古い一時/使い捨て', act = '非表示推奨', preBk = '不要';
    if (keepSet[name]){ imp = '高'; del = '削除禁止'; why = '日常運用/管理者用の表示シート'; act = '表示維持'; }
    else if (strongSet[name]){ imp = '低'; del = '削除候補'; why = '旧版/試作(現行本番が安定稼働)'; act = '削除候補'; preBk = '要(コピーを別ファイル保管推奨)'; }
    else if (tempSet[name]){ imp = '低'; del = '将来削除候補'; why = '再生成可能な一時ログ'; act = '削除候補'; preBk = (name === '99_Gmail自動取込実行ログ_一時') ? '要確認(自動取込の現役ログ先)' : '不要'; }
    else if (kind === 'バックアップ' && recent){ imp = '高'; del = '削除禁止'; why = '直近の本番補修前バックアップ(復元に必要)'; act = '非表示推奨'; }
    else if (kind === 'バックアップ'){ imp = '中'; del = '要確認'; why = '直近以外のバックアップ(1〜2週間は保持推奨)'; act = '非表示推奨'; }
    else if (kind === '結果ログ' && recent){ imp = '高'; del = '削除禁止'; why = '直近フェーズの結果ログ(変更前値=ロールバック台帳)'; act = '非表示推奨'; }
    else if (kind === '結果ログ' || kind === 'プレビュー' || kind === '診断'){ imp = '中'; del = '要確認'; why = '検証・監査の参照用'; act = '非表示推奨'; }
    else if (kind === '本番/運用'){ imp = '高'; del = '削除禁止'; why = '本番/運用シート(非表示でも参照は生きる)'; act = keepSet[name] ? '表示維持' : '非表示推奨'; }
    idx.push([name, s.isSheetHidden() ? '非表示' : '表示', kind, target, dateS, imp, del, why, act, preBk]);
  });
  var ix = ss.getSheetByName('99_バックアップ索引');
  if (!ix) ix = ss.insertSheet('99_バックアップ索引'); else ix.clear();
  ix.getRange(1, 1, 1, 3).setValues([['バックアップ・シート索引(2026-07-07更新・削除はしていません)', '生成: ' + stamp, '全' + idx.length + '枚']]).setFontWeight('bold');
  ix.getRange(2, 1, 1, 10).setValues([['シート名', '表示状態(更新時点)', '種別', '対象', '作成日時(推定)', '重要度', '削除可否', '理由', '推奨処理', '削除前バックアップ要否']]).setFontWeight('bold');
  ix.getRange(3, 1, idx.length, 10).setValues(idx);
  try { ix.setFrozenRows(2); } catch (e) {}

  // ---- ③非表示化(削除なし) ----
  var hidden = [], failed = [], keptVisible = [];
  ss.getSheets().forEach(function(s){
    var name = s.getName();
    if (keepSet[name] || keepExtra[name] || name === '99_バックアップ索引'){
      try { if (s.isSheetHidden()) s.showSheet(); } catch (e) {}
      keptVisible.push(name);
      return;
    }
    if (!s.isSheetHidden()){
      try { s.hideSheet(); hidden.push(name); } catch (e) { failed.push(name + '(' + e.message + ')'); }
    }
  });
  SpreadsheetApp.flush();

  // ---- ④削除候補プレビュー ----
  var dp = ss.insertSheet(delPrevName);
  var rowsD = [['削除候補プレビュー(削除は別承認・今回は一覧化のみ)', '生成: ' + stamp, '', '', '', '', '', ''],
    ['シート名', '現在表示状態', '種別', '推奨', '削除候補理由', '消してはいけない可能性', '削除前バックアップ要否', '最終判断']];
  TIDY_DELETE_STRONG.forEach(function(n){
    var s = ss.getSheetByName(n);
    var state = s ? (s.isSheetHidden() ? '非表示' : '表示') : '(存在せず)';
    var risk = (n === '04_追客入力UI_試作') ? 'デザイン見本として参照する方針だった(2026-07-03)' :
               (n === '03_UI改修テスト') ? 'V3検証の証跡(99_03バックアップでも代替可)' :
               (n === '旧_対応アクション') ? 'RULESはコード内が正のため実害なし(旧ルールの記録のみ)' : '99_03系バックアップで代替可';
    rowsD.push([n, state, '旧版/試作', '削除候補(強)', '現行本番が安定稼働し役目を終えた', risk, '要(削除前に複製かエクスポート)', 'ボス判断']);
  });
  TIDY_DELETE_TEMP.forEach(function(n){
    var s = ss.getSheetByName(n);
    var state = s ? (s.isSheetHidden() ? '非表示' : '表示') : '(存在せず)';
    var risk = (n === '99_Gmail自動取込実行ログ_一時') ? '⚠自動取込(15分毎)の現役ログ先。削除しても自動再作成されるが履歴は消える' : '再生成可能(実行すれば再作成)';
    rowsD.push([n, state, '一時ログ', '削除候補(弱)', '使い捨ての一時ログ・再生成可能', risk, n === '99_Gmail自動取込実行ログ_一時' ? '要確認' : '不要', 'ボス判断']);
  });
  dp.getRange(1, 1, rowsD.length, 8).setValues(rowsD);
  try { dp.getRange(2, 1, 1, 8).setFontWeight('bold'); dp.setFrozenRows(2); } catch (e) {}

  // ---- ⑤検証+結果ログ ----
  var visAfter = ss.getSheets().filter(function(s){ return !s.isSheetHidden(); }).length;
  var errs = [];
  KEEP_VISIBLE_SHEETS.forEach(function(n){ var s = ss.getSheetByName(n); if (!s) errs.push(n + 'が存在しない'); else if (s.isSheetHidden()) errs.push(n + 'が非表示になっている'); });
  var eCountAfter = shE ? nz(shE.getRange('C1').getDisplayValue()) : '';
  if (eCountBefore !== eCountAfter) errs.push('02今日の営業指示の件数表示が変化(' + eCountBefore + '→' + eCountAfter + ')');
  if (sh3 && sh3.getRange('B5').getDisplayValue() !== b5Before) errs.push('03のB5が変化');
  if (sh1 && sh1.getLastRow() < rows01Before) errs.push('01の行数が減少');
  if (failed.length) errs.push('非表示化失敗: ' + failed.join('、'));

  var out = ss.insertSheet(logName);
  var lr = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(lr, 1, nn.length, wd).setValues(nn); lr += nn.length; };
  w([['不要シート整理 結果(削除なし・非表示のみ)', '生成: ' + stamp, '判定', errs.length ? 'NG' : 'OK']]);
  w([['表示シート数', visBefore + '枚→' + visAfter + '枚', '非表示化', hidden.length + '枚', '削除', '0枚']]);
  w([['表示維持', keptVisible.join('、')]]);
  w([['非表示化した一覧', hidden.join('、') || '(なし)']]);
  w([['削除候補プレビュー', delPrevName + '(強7+一時8=15枚・削除は別承認)']]);
  w([['ロールバック', visBkName + 'の記録どおりに表示状態を戻す(またはrestoreSheetVisibilityFromBackupは99_シート表示状態バックアップ_一時基準のため今回は' + visBkName + 'を参照して手動/次回ランナーで復元)']]);
  w([['検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(KEEP15枚表示・営業指示件数不変・03のB5不変・01行数不変・値/式の変更なし)']]);
  if (errs.length) throw new Error('[停止] 検証NG: ' + errs.join(' / ') + '。表示状態は' + visBkName + 'から復元可能');
  ss.toast('シート整理完了: 表示' + visBefore + '→' + visAfter + '枚(非表示' + hidden.length + '/削除0)。ログ=' + logName, 'シート整理', 8);
  return logName;
}
