/* ============================================================
 * contact_bulk_update_20260707.js — 連絡先表示名 一括更新 本実行（2026-07-07 承認済み）
 *
 * 【対象】99_連絡先表示名一括更新プレビュー_20260707_1719 で A_UPDATE 判定の142件のみ。
 * 【更新内容】names(表示名→新ルール。ふりがな欄が空でプレビューに01フリガナがある場合のみ補完)。
 *   電話/メール/住所/メモは一切変更しない。削除・統合なし。C/D/F/G判定は不触。
 * 【安全設計】
 *   - 実行前に対象台帳をバックアップシートへ保存(9列+タイムスタンプ)
 *   - A_UPDATE件数が142件と一致しなければ無更新で停止
 *   - 現在の表示名がプレビュー時から変化していた場合はその1件をスキップ(上書きしない)
 *   - 既に新表示名なら「済み」スキップ(=時間切れ後の再実行で続きから安全に再開可)
 *   - 実行時間4.5分で自動中断し残りをスキップ記録(再実行で継続)
 *   - 更新開始後はthrowしない(結果シートを必ず作成)
 * ========================================================== */

var CBU_PREVIEW_SHEET = '99_連絡先表示名一括更新プレビュー_20260707_1719';
var CBU_EXPECTED = 142;

function runContactBulkLabelUpdate_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  assertPeopleApi_();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_連絡先表示名更新前バックアップ_' + stamp;
  var resName = '99_連絡先表示名一括更新結果_' + stamp;
  if (ss.getSheetByName(bkName) || ss.getSheetByName(resName)) throw new Error('[中止] 同名シートあり(無更新)');
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var dig = function(v){ return nz(v).replace(/[^0-9]/g, ''); };

  // ---- 対象読込(プレビューのA_UPDATEのみ・無更新区間) ----
  var pv = ss.getSheetByName(CBU_PREVIEW_SHEET);
  if (!pv) throw new Error('[中止] プレビューシートが見つかりません: ' + CBU_PREVIEW_SHEET);
  var data = pv.getRange(1, 1, pv.getLastRow(), 15).getDisplayValues();
  var hr = -1;
  data.forEach(function(r, i){ if (hr < 0 && nz(r[0]) === '01行番号') hr = i; });
  if (hr < 0) throw new Error('[中止] プレビューのヘッダー行が見つかりません(無更新)');
  var targets = [];
  for (var i = hr + 1; i < data.length; i++){
    var r = data[i];
    if (nz(r[10]) !== 'A_UPDATE') continue;
    if (!nz(r[12])) continue;
    var kanaM = nz(r[14]).match(/01フリガナ=([^)]+)\)/);
    targets.push({ row01: nz(r[0]), name: nz(r[1]), phone: nz(r[2]), media: nz(r[3]),
      curLabel: nz(r[5]), newLabel: nz(r[6]), rn: nz(r[12]), kana01: kanaM ? nz(kanaM[1]) : '' });
  }
  if (targets.length !== CBU_EXPECTED) throw new Error('[中止] A_UPDATEが' + targets.length + '件(承認は' + CBU_EXPECTED + '件)。プレビューと不一致のため無更新で停止');

  // ---- バックアップ(更新前台帳) ----
  var bk = ss.insertSheet(bkName);
  var bkRows = [['resourceName', '現在のGoogle連絡先表示名', '新表示名', '電話番号', '01行番号', '顧客名', '媒体', '判定', '実行前タイムスタンプ']];
  targets.forEach(function(t){ bkRows.push([t.rn, t.curLabel, t.newLabel, t.phone, t.row01, t.name, t.media, 'A_UPDATE', stamp]); });
  bk.getRange(1, 4, bkRows.length, 1).setNumberFormat('@');
  bk.getRange(1, 1, bkRows.length, 9).setValues(bkRows);
  bk.getRange(1, 1, 1, 9).setFontWeight('bold');
  try { bk.hideSheet(); } catch (e0) {}

  // ---- 本更新(ここからthrowしない・1件ずつ記録) ----
  var t0 = new Date().getTime();
  var LIMIT_MS = 270000;   // 4.5分で自動中断→再実行で継続
  var results = [], ok = 0, fail = 0, skip = 0;
  targets.forEach(function(t){
    var status, detail = '';
    if (new Date().getTime() - t0 > LIMIT_MS){
      status = 'スキップ'; detail = '時間切れ(再実行で継続・既済みは自動スキップ)'; skip++;
      results.push([t.rn, t.name, t.curLabel, t.newLabel, status, detail]);
      return;
    }
    try {
      var person = People.People.get(t.rn, { personFields: 'names,phoneNumbers,metadata' });
      var n0 = (person.names && person.names[0]) || {};
      var cur = String(n0.displayName || n0.unstructuredName || '');
      if (cur === t.newLabel){ status = 'スキップ'; detail = '既に新表示名(済み)'; skip++; }
      else if (cur !== t.curLabel){ status = 'スキップ'; detail = 'プレビュー時から表示名が変化(' + cur.slice(0, 30) + ')→上書きせず手動確認'; skip++; }
      else {
        var telNow = (person.phoneNumbers || []).map(function(pp){ return dig(pp.value).slice(-10); });
        if (telNow.length && telNow.indexOf(dig(t.phone).slice(-10)) < 0){
          status = 'スキップ'; detail = '電話不一致(別人の可能性)'; skip++;
        } else {
          var nn = {};
          Object.keys(n0).forEach(function(k){ if (k !== 'metadata' && k !== 'displayName' && k !== 'displayNameLastFirst') nn[k] = n0[k]; });
          nn.unstructuredName = t.newLabel;
          delete nn.familyName; delete nn.givenName; delete nn.middleName;
          delete nn.honorificPrefix; delete nn.honorificSuffix;
          if (t.kana01 && !(nn.phoneticFamilyName || nn.phoneticGivenName || nn.phoneticFullName)){
            var k2 = leSplitKana_(t.kana01, t.name);
            if (k2){ if (k2.sei){ nn.phoneticFamilyName = k2.sei; nn.phoneticGivenName = k2.mei; } else nn.phoneticFullName = k2.whole; detail = 'ふりがな補完あり'; }
          }
          People.People.updateContact({ etag: person.etag, names: [nn] }, t.rn, { updatePersonFields: 'names', personFields: 'names' });
          status = '成功'; ok++;
        }
      }
    } catch (e){ status = '失敗'; detail = String(e && e.message).slice(0, 100); fail++; }
    results.push([t.rn, t.name, t.curLabel, t.newLabel, status, detail]);
    // 2026-07-07修正: 350msでは1回目実行時に分間クォータ超過(54件失敗)→900msに拡大。
    // 済みスキップは軽いget1回のみのため再実行でも時間内に収まる
    Utilities.sleep(status === '成功' || status === '失敗' ? 900 : 250);
  });

  // ---- 検証+結果シート ----
  var checkOk = false, checkLabel = '';
  try {
    var probe = { name: '検証 太郎', media: 'イエウール', address: '京都府京都市西京区樫原秤谷町1-1', receiveDate: new Date(2026, 6, 7), phone: '', email: '' };
    checkLabel = gcContactLabel_(probe);
    checkOk = checkLabel === '【イ】検証 太郎｜樫原｜7/7';
  } catch (e1){ checkLabel = 'エラー: ' + e1.message; }

  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn2 = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn2.length, wd).setValues(nn2); p += nn2.length; };
  w([['連絡先表示名 一括更新 結果', '生成: ' + stamp, '判定', fail === 0 ? (skip === 0 ? 'OK(全件成功)' : 'OK(スキップあり)') : '要確認(失敗あり)']]);
  w([['対象', targets.length + '件(A_UPDATEのみ)', '成功/失敗/スキップ', ok + ' / ' + fail + ' / ' + skip]]);
  w([['更新内容', 'names(表示名' + '+ふりがな補完該当分)のみ。電話/メール/住所/メモ不変・削除/統合なし・C/D/F/G不触', 'バックアップ', bkName + '(非表示・旧表示名台帳=ロールバック用)']]);
  w([['gcContactLabel_検証', checkOk ? 'OK(新ルール維持: ' + checkLabel + ')' : 'NG(' + checkLabel + ')', 'トリガー', '未変更']]);
  w([['']]);
  w([['resourceName', '顧客名', '旧表示名', '新表示名', '結果', '詳細']]);
  w(results);
  try { out.setFrozenRows(6); out.setColumnWidth(3, 250); out.setColumnWidth(4, 250); } catch (e2) {}
  ss.toast('一括更新完了: 成功' + ok + '/失敗' + fail + '/スキップ' + skip + (skip && results.some(function(r){ return r[5].indexOf('時間切れ') >= 0; }) ? '。時間切れ分は再実行で継続' : ''), '表示名一括更新', 10);
  return { ok: ok, fail: fail, skip: skip, backup: bkName, sheet: resName };
}
