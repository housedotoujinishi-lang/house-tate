/* ============================================================
 * backfill_apply_20260707.js — 既存行 新3列補修 本実行（2026-07-07 承認済み）
 *
 * 対象: 99_既存行新3列補修プレビュー_20260707_2316 の A_UPDATE 200件
 *   + 生田聡さん(行212)はAK212の同一行メモを本ランナーで再読取・個別検証し、
 *     安全に取得できた場合のみ追加(できなければ要手動として記録)。
 * 書込: 空欄のフリガナ列・依頼者住所列のみ。郵便番号は全件書かない。
 *   F列不触・既存値不上書き・06/連絡先/トリガー不触・ソートなし。
 * 【安全設計】
 *   - A_UPDATEが200件ちょうどでなければ無更新で停止
 *   - 書込前に行ごとへ本人性検証(顧客名一致+電話下10桁一致)・対象セル空欄検証
 *   - 106-6235/7桁郵便番号はそもそも書込経路なし+最終スキャンで0件検証
 *   - F列は全行スナップショット比較で不変検証
 *   - バックアップ(14列)を書込前に作成
 *   - 書込開始後はthrowしない(結果シート必ず作成)
 * ========================================================== */

var BFA_PREVIEW = '99_既存行新3列補修プレビュー_20260707_2316';
var BFA_EXPECTED = 200;
var BFA_IKUTA_ROW = 212;

function runExtraColsBackfillApply_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_既存行新3列補修前バックアップ_' + stamp;
  var resName = '99_既存行新3列補修結果_' + stamp;
  if (ss.getSheetByName(bkName) || ss.getSheetByName(resName)) throw new Error('[中止] 同名シートあり(無更新)');
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var dig = function(v){ return nz(v).replace(/[^0-9]/g, ''); };
  var last10 = function(d){ d = String(d || ''); return d.length > 10 ? d.slice(-10) : d; };

  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(30000)) throw new Error('[中止] ロック取得失敗。1分後に再実行(無更新)');
  try {
    // ---- 対象読込(無更新区間・throw可) ----
    var pv = ss.getSheetByName(BFA_PREVIEW);
    if (!pv) throw new Error('[中止] プレビューなし: ' + BFA_PREVIEW);
    var pd = pv.getRange(1, 1, pv.getLastRow(), 18).getDisplayValues();
    var hr = -1;
    pd.forEach(function(r, i){ if (hr < 0 && nz(r[0]) === '01行番号') hr = i; });
    if (hr < 0) throw new Error('[中止] プレビューのヘッダー行なし(無更新)');
    var targets = [];
    for (var i = hr + 1; i < pd.length; i++){
      var r = pd[i];
      if (nz(r[15]) !== 'A_UPDATE') continue;
      targets.push({ row: parseInt(nz(r[0]), 10), media: nz(r[1]), name: nz(r[2]), phone: nz(r[3]),
        newFu: nz(r[7]), newZip: nz(r[9]), newCa: nz(r[11]), src: nz(r[12]), key: nz(r[13]), judge: 'A_UPDATE' });
    }
    if (targets.length !== BFA_EXPECTED) throw new Error('[中止] A_UPDATEが' + targets.length + '件(承認は' + BFA_EXPECTED + '件)。無更新で停止');
    if (targets.some(function(t){ return t.newZip; })) throw new Error('[中止] 郵便番号の補完候補が存在(全件書かない承認と矛盾)。無更新で停止');

    var sh1 = ss.getSheetByName(SHEET_STATUS);
    var lastCol = sh1.getLastColumn();
    var header = sh1.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(function(h){ return nz(h); });
    var cFu = header.indexOf('フリガナ') + 1, cZip = header.indexOf('依頼者郵便番号') + 1, cCa = header.indexOf('依頼者住所') + 1;
    if (!(cFu && cZip && cCa)) throw new Error('[中止] 新3列が見つからない(無更新)');

    // ---- 生田さん(行212)の個別検証 ----
    var ikuta = { status: '', detail: '', fu: '', ca: '' };
    var ikName = nz(sh1.getRange(BFA_IKUTA_ROW, COL.customerName).getDisplayValue());
    if (ikName !== '生田 聡'){
      ikuta.status = '要手動'; ikuta.detail = '行212の顧客名が「' + ikName + '」(期待=生田 聡)のためスキップ';
    } else {
      var memoVal = String(sh1.getRange(BFA_IKUTA_ROW, 37).getValue() || '');
      var memoDisp = sh1.getRange(BFA_IKUTA_ROW, 37).getDisplayValue();
      var mFu = (memoVal.match(/フリガナ=([^\/]+)/) || ['', ''])[1].trim();
      var mCa = (memoVal.match(/依頼者住所=([^\/]+)/) || ['', ''])[1].trim();
      var curFuI = nz(sh1.getRange(BFA_IKUTA_ROW, cFu).getDisplayValue());
      var curCaI = nz(sh1.getRange(BFA_IKUTA_ROW, cCa).getDisplayValue());
      ikuta.detail = 'AKメモ長: getValue=' + memoVal.length + '字/getDisplayValue=' + String(memoDisp).length + '字 / 抽出: フリガナ=' + (mFu || 'なし') + ' / 依頼者住所=' + (mCa ? mCa.slice(0, 25) + '…' : 'なし');
      if (mFu && !curFuI){
        ikuta.status = '追加対象'; ikuta.fu = mFu; ikuta.ca = (!curCaI && mCa) ? mCa : '';
        targets.push({ row: BFA_IKUTA_ROW, media: '住まいステップ', name: '生田 聡', phone: '09047613249',
          newFu: mFu, newZip: '', newCa: ikuta.ca, src: 'AK212メモ(本ランナー個別検証)', key: '同一行メモ', judge: 'A_UPDATE(個別追加)' });
      } else {
        ikuta.status = '要手動'; ikuta.detail += ' / ' + (curFuI ? '既にフリガナあり' : 'メモから抽出不可');
      }
    }

    // ---- バックアップ(書込前・14列) ----
    var bk = ss.insertSheet(bkName);
    var bkRows = [['01行番号', '媒体', '顧客名', '電話番号', '現在フリガナ', '補完後フリガナ', '現在依頼者郵便番号', '補完後依頼者郵便番号', '現在依頼者住所', '補完後依頼者住所', '補完元', '一致キー', '判定', '実行前タイムスタンプ']];
    var liveSnap = {};
    targets.forEach(function(t){
      var row = sh1.getRange(t.row, 1, 1, lastCol).getDisplayValues()[0];
      liveSnap[t.row] = row;
      bkRows.push([t.row, t.media, t.name, t.phone, nz(row[cFu - 1]), t.newFu, nz(row[cZip - 1]), '', nz(row[cCa - 1]), t.newCa, t.src, t.key, t.judge, stamp]);
    });
    bk.getRange(1, 4, bkRows.length, 1).setNumberFormat('@');
    bk.getRange(1, 1, bkRows.length, 14).setValues(bkRows);
    bk.getRange(1, 1, 1, 14).setFontWeight('bold');
    try { bk.hideSheet(); } catch (e0) {}

    // F列全行スナップショット(不変検証用)
    var rowsAll = sh1.getLastRow();
    var fBefore = sh1.getRange(2, COL.address, rowsAll - 1, 1).getDisplayValues();
    var rows06 = ss.getSheetByName(SHEET_LOG).getLastRow();

    // ---- 本更新(ここからthrowしない) ----
    var results = [], ok = 0, fail = 0, skip = 0, fuCnt = 0, caCnt = 0;
    targets.forEach(function(t){
      var status = '成功', detail = [];
      try {
        var live = liveSnap[t.row];
        var liveName = nz(live[COL.customerName - 1]);
        var livePhone = last10(dig(live[COL.phone - 1]));
        if (liveName !== t.name){ status = 'スキップ'; detail.push('顧客名不一致(' + liveName + ')'); }
        else if (t.phone && livePhone !== last10(dig(t.phone))){ status = 'スキップ'; detail.push('電話不一致'); }
        else {
          var wrote = false;
          if (t.newFu){
            if (nz(live[cFu - 1])){ detail.push('フリガナ既値のためスキップ'); }
            else { sh1.getRange(t.row, cFu).setValue(t.newFu); fuCnt++; wrote = true; detail.push('フリガナ=' + t.newFu); }
          }
          if (t.newCa){
            if (nz(live[cCa - 1])){ detail.push('依頼者住所既値のためスキップ'); }
            else { sh1.getRange(t.row, cCa).setValue(t.newCa); caCnt++; wrote = true; detail.push('依頼者住所=' + t.newCa.slice(0, 20)); }
          }
          if (!wrote) status = 'スキップ';
        }
      } catch (e){ status = '失敗'; detail.push(String(e && e.message).slice(0, 80)); }
      if (status === '成功') ok++; else if (status === '失敗') fail++; else skip++;
      results.push([t.row, t.name, t.judge, status, detail.join(' / ')]);
    });
    SpreadsheetApp.flush();

    // ---- 検証(throwしない) ----
    var errs = [];
    var fAfter = sh1.getRange(2, COL.address, rowsAll - 1, 1).getDisplayValues();
    var fDiff = 0;
    for (var fi = 0; fi < fBefore.length; fi++){ if (fBefore[fi][0] !== fAfter[fi][0]) fDiff++; }
    if (fDiff) errs.push('F列が' + fDiff + 'セル変化(あり得ない・要確認)');
    var zipVals = sh1.getRange(2, cZip, rowsAll - 1, 1).getDisplayValues();
    var zipWritten = 0, bad6235 = 0;
    zipVals.forEach(function(zr){ var z = nz(zr[0]); if (z) zipWritten++; if (dig(z) === '1066235') bad6235++; });
    if (bad6235) errs.push('106-6235が' + bad6235 + '件存在');
    if (ss.getSheetByName(SHEET_LOG).getLastRow() !== rows06) errs.push('06行数が変化');

    // ---- 結果シート ----
    var out = ss.insertSheet(resName);
    var p = 1;
    var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
    w([['既存行 新3列補修 結果', '生成: ' + stamp, '判定', (fail === 0 && errs.length === 0) ? 'OK' : '要確認']]);
    w([['対象', targets.length + '件(A_UPDATE200' + (ikuta.status === '追加対象' ? '+生田さん1' : '') + ')', '成功/失敗/スキップ', ok + ' / ' + fail + ' / ' + skip]]);
    w([['補完件数', 'フリガナ' + fuCnt + '件 / 依頼者住所' + caCnt + '件 / 郵便番号0件(承認どおり全件書かない)', '106-6235', bad6235 + '件(ゼロ)']]);
    w([['生田聡さん(行212)', ikuta.status, '詳細', ikuta.detail]]);
    w([['F列検証', fDiff === 0 ? '全' + fBefore.length + '行不変' : 'NG', '06/連絡先/トリガー', '不触(このランナーは01の対象セル+99シートのみ書込)']]);
    w([['検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK', 'バックアップ', bkName + '(非表示・14列・補完前は対象セル全て空欄=空へ戻す台帳)']]);
    w([['']]);
    w([['01行番号', '顧客名', '判定', '結果', '詳細']]);
    w(results);
    try { out.setFrozenRows(7); } catch (e2) {}
    ss.toast('補修完了: 成功' + ok + '/失敗' + fail + '/スキップ' + skip + '(フリガナ' + fuCnt + '/住所' + caCnt + ')', '新3列補修', 10);
    return { ok: ok, fail: fail, skip: skip, fu: fuCnt, ca: caCnt, ikuta: ikuta.status };
  } finally { lock.releaseLock(); }
}
