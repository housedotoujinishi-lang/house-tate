/* ============================================================
 * lead_cols_clean_20260707.js — 01残骸除去+検証 確定版（2026-07-07 案A+C承認済み）
 *
 * 【確定した実状態(3:06実行の結果)】
 *   93列=社長対応(現役・不触) / 94〜96列=フリガナ・依頼者郵便番号・依頼者住所(ヘッダー設置済み=正しい右端)
 *   94〜96列(と97列以降の可能性)のデータ行に、値なしチェックボックス残骸のfalse値。
 *   ※「97〜99列」は誤認だった: getLastColumnがfalse値の帯を内容と数えないため、
 *     3:06時点の右端は93列で、ヘッダーは94〜96列に正しく書かれていた。
 *
 * 【本ランナー】①前提検証(無書込・throw可) ②バックアップ ③94〜99列のデータ行のfalse除去
 *   ④残骸入力規則除去+郵便番号列'@' ⑤検証→結果ログ(書込後はthrowしない)
 * ========================================================== */

function runLeadColsFinal2_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var logName = '99_01住所分離列追加結果_' + stamp;
  var bkName = '99_01残骸除去前バックアップ_' + stamp;
  var NEW_HEADERS = ['フリガナ', '依頼者郵便番号', '依頼者住所'];
  if (ss.getSheetByName(logName) || ss.getSheetByName(bkName)) throw new Error('[中止] 同名シートあり(無書込)');

  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(30000)) throw new Error('[中止] ロック取得失敗。1分後に再実行(無書込)');
  try {
    var sh1 = ss.getSheetByName(SHEET_STATUS);
    var rowsB = sh1.getLastRow();
    var maxCols = sh1.getMaxColumns();
    var readCols = Math.min(Math.max(sh1.getLastColumn(), 99), maxCols);

    // ---- ①前提検証(無書込・throw可) ----
    var headerB = sh1.getRange(1, 1, 1, readCols).getDisplayValues()[0].map(function(h){ return String(h).trim(); });
    NEW_HEADERS.forEach(function(nm, j){
      if (headerB[93 + j] !== nm) throw new Error('[中止] ' + (94 + j) + '列目のヘッダーが「' + headerB[93 + j] + '」(期待=' + nm + ')。無書込で停止');
    });
    var dupIdx = headerB.indexOf('フリガナ');
    if (dupIdx !== 93) throw new Error('[中止] フリガナ列の位置が94列目でない(' + (dupIdx + 1) + ')。無書込で停止');
    // 94〜99列のデータ行: false/空以外があれば停止
    var n = Math.max(rowsB - 1, 1);
    var scanW = Math.min(6, maxCols - 93);   // 94〜99列(最大6列)
    var pre = sh1.getRange(2, 94, n, scanW).getValues();
    var realVals = 0, falseCnt = 0, sample = '';
    pre.forEach(function(rr, ri){
      rr.forEach(function(v, ci){
        if (v === false) falseCnt++;
        else if (v !== '' && v !== null){ realVals++; if (!sample) sample = 'R' + (ri + 2) + 'C' + (94 + ci) + '=' + String(v).slice(0, 30); }
      });
    });
    if (realVals) throw new Error('[中止] 94列目以降にfalse以外の値が' + realVals + '個(例: ' + sample + ')。無書込で停止');

    var snap93 = sh1.getRange(1, 1, rowsB, 93).getDisplayValues();
    var shE = ss.getSheetByName('02_今日の営業指示');
    var eCnt = shE ? String(shE.getRange('C1').getDisplayValue()) : '';
    var sh3 = ss.getSheetByName(SHEET_ACTION);
    var b5 = sh3 ? sh3.getRange('B5').getDisplayValue() : '';
    var sh6 = ss.getSheetByName(SHEET_LOG);
    var rows06 = sh6 ? sh6.getLastRow() : 0;
    var badPhoneB = lcCountBadPhone_(sh1, rowsB);

    // ---- ②バックアップ(以降throwしない) ----
    var note = [];
    try { var bk = sh1.copyTo(ss); bk.setName(bkName); try { bk.hideSheet(); } catch (e0) {} }
    catch (e1){ note.push('バックアップ失敗: ' + e1.message); }

    // ---- ③残骸false除去(94列目以降のデータ行のみ・93列と1行目は不触) ----
    try { sh1.getRange(2, 94, n, scanW).clearContent(); } catch (e2){ note.push('clearContent失敗: ' + e2.message); }
    // ---- ④残骸入力規則の除去(94列目以降・ヘッダー行含む=テキストは消えない)+'@'書式 ----
    try { sh1.getRange(1, 94, sh1.getMaxRows(), scanW).clearDataValidations(); } catch (e3){ note.push('規則除去失敗: ' + e3.message); }
    try { sh1.getRange(2, 95, Math.max(sh1.getMaxRows() - 1, 1), 1).setNumberFormat('@'); } catch (e4){ note.push('@書式失敗: ' + e4.message); }
    try { sh1.getRange(1, 94, 1, 3).setFontWeight('bold'); } catch (e5) {}
    SpreadsheetApp.flush();

    // ---- ⑤検証(NGでもthrowしない) ----
    var errs = [];
    var rowsA = sh1.getLastRow();
    if (rowsA < rowsB) errs.push('01行数が減少');
    else if (rowsA > rowsB) note.push('実行中に行が' + (rowsA - rowsB) + '行増加(自動取込・正常)');
    var headerA = sh1.getRange(1, 1, 1, readCols).getDisplayValues()[0].map(function(h){ return String(h).trim(); });
    NEW_HEADERS.forEach(function(nm, j){ if (headerA[93 + j] !== nm) errs.push((94 + j) + '列目ヘッダーが消えた(' + headerA[93 + j] + ')'); });
    for (var i = 0; i < 93; i++){ if (headerA[i] !== headerB[i]){ errs.push('既存ヘッダー' + (i + 1) + '列目が変化'); break; } }
    var post = sh1.getRange(2, 94, n, scanW).getValues();
    var remain = 0;
    post.forEach(function(rr){ rr.forEach(function(v){ if (v !== '' && v !== null) remain++; }); });
    if (remain) errs.push('94列目以降に値が' + remain + '個残存');
    var after93 = sh1.getRange(1, 1, rowsB, 93).getDisplayValues();
    var diffs = 0, firstDiff = '';
    for (var r = 0; r < rowsB; r++){
      for (var c = 0; c < 93; c++){
        if (snap93[r][c] !== after93[r][c]){ diffs++; if (!firstDiff) firstDiff = 'R' + (r + 1) + 'C' + (c + 1); }
      }
    }
    if (diffs) errs.push('1〜93列(社長対応含む)で' + diffs + 'セル変化(最初=' + firstDiff + ')');
    if (shE && String(shE.getRange('C1').getDisplayValue()) !== eCnt) errs.push('02件数が変化');
    if (sh3 && sh3.getRange('B5').getDisplayValue() !== b5) errs.push('03のB5が変化');
    if (sh6 && sh6.getLastRow() < rows06) errs.push('06行数が減少');
    var badPhoneA = lcCountBadPhone_(sh1, rowsB);
    if (badPhoneA !== badPhoneB) errs.push('電話0欠けが変化');
    var resolveOk = NEW_HEADERS.every(function(nm, j){ return headerA.indexOf(nm) === 93 + j; });
    if (!resolveOk) errs.push('列名解決NG');

    // ---- 結果ログ(必ず書く) ----
    var out = ss.insertSheet(logName);
    var rr2 = [
      ['01右端3列追加+残骸除去 結果(確定版・案A+C)', '生成: ' + stamp, '判定', errs.length ? 'NG(要確認)' : 'OK'],
      ['列の実位置', 'フリガナ=94 / 依頼者郵便番号=95(@書式) / 依頼者住所=96列目(93列=社長対応の右隣=正しい右端)', 'バックアップ', bkName + '(非表示)'],
      ['残骸除去', '94列目以降のデータ行からfalse ' + falseCnt + '個をclearContent+チェックボックス規則除去(false以外の実値0を事前確認)', '93列(社長対応)', diffs === 0 ? '不触・1〜93列全行完全一致' : '要確認'],
      ['周辺', '02件数・03のB5不変/06・01は自動取込の行追加のみ許容', '電話0欠け', badPhoneA + '件(変化なし)'],
      ['13登録関数の列名解決', resolveOk ? 'OK(94/95/96列目・ヘッダー名解決のため位置に依存しない)' : 'NG', '検証詳細', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(10項目すべてパス)'],
      ['備考', note.join(' / ') || 'なし', '経緯', '3:06にヘッダーは94〜96列へ正しく設置済みだった(getLastColumnがfalse帯を数えず右端=93列)。以降の失敗は位置誤認の前提チェックによる安全停止で実害なし'],
      ['次に承認が必要', '①実反響での登録テスト(13画面) ②ふりがな一括補完+連絡先新規作成の本実行 ③F_MANUAL29件の再診断']
    ];
    out.getRange(1, 1, rr2.length, 4).setValues(rr2.map(function(r0){ while (r0.length < 4) r0.push(''); return r0; }));
    out.getRange(1, 1, 1, 4).setFontWeight('bold');
    ss.toast(errs.length ? '検証NG(' + errs.length + ')・ログ=' + logName : '完了: 残骸' + falseCnt + '個除去・3列(94〜96)運用開始可', '列整備', 10);
    return logName;
  } finally { lock.releaseLock(); }
}

/** 01のD列(電話)で先頭0が欠けている表示値の件数。 */
function lcCountBadPhone_(sh1, rows){
  if (rows < 2) return 0;
  var vals = sh1.getRange(2, COL.phone, rows - 1, 1).getDisplayValues();
  var bad = 0;
  vals.forEach(function(r){
    var v = String(r[0] || '').replace(/[^0-9]/g, '');
    if (v && !/^0/.test(v) && v.length >= 9) bad++;
  });
  return bad;
}
