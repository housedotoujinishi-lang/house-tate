/* ============================================================
 * delete_sheets_20260708.js — 削除候補15枚の削除 本実行（2026-07-08 承認済み）
 *
 * 対象: 99_削除候補プレビュー_20260707_0032 の15枚(強7=旧版/試作+一時8)。
 * 【安全設計】
 *   ①削除前に**別ファイル**のバックアップスプレッドシートを新規作成し、
 *     存在する対象シートを全てコピーしてから削除(復元=バックアップからcopyToで戻す)
 *   ②固定リスト15枚のみ対象。KEEP_VISIBLE_SHEETSとの重複があれば無削除で停止
 *   ③1枚ずつ削除・結果を記録。削除開始後はthrowしない(結果シート必ず作成)
 *   ④99_Gmail自動取込実行ログ_一時は現役ログ先だが、logAutoGmailImport_が
 *     次回実行時に自動再作成するため削除可(過去履歴はバックアップに保全)
 * ========================================================== */

var DEL15 = [
  // 強い削除候補7(旧版/試作)
  '03_UI改修テスト', '04_追客入力UI_試作', '旧_対応アクション',
  '03_顧客対応画面_デザイン変更前_20260619_0149', '03_顧客対応画面_接続修復前_20260620_0153',
  '03_顧客対応画面_接続修復前_20260620_2108', '03_顧客対応画面_接続修復前_20260630_2131',
  // 一時系8
  '99_新規顧客取込確認_一時', '99_Gmail新規反響取込ログ_一時', '99_取込分売却理由補正_一時',
  '99_09メール正本反映差分_一時', '99_不足メールルート提案_一時', '99_メール文面修正差分_一時',
  '99_おうちクラベル新規反響取込ログ_一時', '99_Gmail自動取込実行ログ_一時'
];

function runDeleteCandidates_20260708(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var resName = '99_不要シート削除結果_' + stamp;
  if (ss.getSheetByName(resName)) throw new Error('[中止] 同名ログあり(無削除)');

  // ---- 前提ガード(無削除区間・throw可) ----
  if (DEL15.length !== 15) throw new Error('[中止] 対象リストが15枚でない(無削除)');
  var keepHit = DEL15.filter(function(n){ return KEEP_VISIBLE_SHEETS.indexOf(n) >= 0; });
  if (keepHit.length) throw new Error('[中止] KEEPシートが対象に混入: ' + keepHit.join('/') + '(無削除)');
  var existing = DEL15.filter(function(n){ return !!ss.getSheetByName(n); });
  if (!existing.length) throw new Error('[中止] 対象15枚がいずれも存在しません(無削除)');
  var totalBefore = ss.getSheets().length;
  var shE = ss.getSheetByName('02_今日の営業指示');
  var eCnt = shE ? String(shE.getRange('C1').getDisplayValue()) : '';

  // ---- ①別ファイルへバックアップ ----
  var bkFile = SpreadsheetApp.create('99_削除シートバックアップ_' + stamp + '(売り反響・追客対応)');
  var copied = [], copyFail = [];
  existing.forEach(function(n){
    try {
      var cp = ss.getSheetByName(n).copyTo(bkFile);
      cp.setName(n);
      copied.push(n);
    } catch (e){ copyFail.push(n + '(' + String(e && e.message).slice(0, 40) + ')'); }
  });
  try { bkFile.deleteSheet(bkFile.getSheetByName('シート1') || bkFile.getSheets()[0]); } catch (e0) {}
  if (copyFail.length) throw new Error('[中止] バックアップコピー失敗: ' + copyFail.join('/') + '。削除は行っていません');

  // ---- ②削除(ここからthrowしない・1枚ずつ) ----
  var results = [], ok = 0, fail = 0, miss = 0;
  DEL15.forEach(function(n){
    var s = ss.getSheetByName(n);
    if (!s){ results.push([n, 'スキップ', '存在しない(削除済み/改名済み)']); miss++; return; }
    try { ss.deleteSheet(s); results.push([n, '削除', DEL15.indexOf(n) < 7 ? '旧版/試作' : '一時ログ(再生成可)']); ok++; }
    catch (e){ results.push([n, '失敗', String(e && e.message).slice(0, 80)]); fail++; }
  });
  SpreadsheetApp.flush();

  // ---- ③検証(throwしない) ----
  var errs = [];
  KEEP_VISIBLE_SHEETS.forEach(function(n){ if (!ss.getSheetByName(n)) errs.push('KEEPシート消失: ' + n); });
  if (shE && String(shE.getRange('C1').getDisplayValue()) !== eCnt) errs.push('02営業指示の件数が変化');
  var totalAfter = ss.getSheets().length;

  // ---- 結果シート ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['不要シート削除 結果', '生成: ' + stamp, '判定', (fail === 0 && errs.length === 0) ? 'OK' : '要確認']]);
  w([['削除/失敗/対象外', ok + ' / ' + fail + ' / ' + miss, 'シート総数', totalBefore + '枚→' + totalAfter + '枚']]);
  w([['バックアップ(別ファイル)', bkFile.getName(), 'URL', bkFile.getUrl()]]);
  w([['復元方法', 'バックアップファイルを開く→対象シートを右クリック→「別のワークブックにコピー」で本体へ戻し名前を戻す', '検証', errs.length ? 'NG: ' + errs.join('/') : 'OK(KEEP全数存在・営業指示件数不変)']]);
  w([['補足', '99_Gmail自動取込実行ログ_一時は次回の自動取込(15分毎)で自動再作成されます(過去履歴はバックアップ側に保全済み)']]);
  w([['']]);
  w([['シート名', '結果', '備考']]);
  w(results);
  try { out.setFrozenRows(6); out.setColumnWidth(1, 320); } catch (e) {}
  ss.toast('削除完了: ' + ok + '枚(失敗' + fail + ')。バックアップ=' + bkFile.getName(), 'シート削除', 10);
  return { deleted: ok, fail: fail, backupUrl: bkFile.getUrl(), sheet: resName };
}
