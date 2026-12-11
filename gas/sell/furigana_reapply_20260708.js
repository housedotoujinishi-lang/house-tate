/* ============================================================
 * furigana_reapply_20260708.js — 連絡先ふりがな再補完 本実行（2026-07-08 承認済み・89件限定）
 *
 * 対象: 99_連絡先ふりがな再補完プレビュー_20260707_2358 の
 *   A_UPDATE_SPLIT 1件(phoneticFamilyName/GivenName) + B_UPDATE_FULLNAME_CANDIDATE 88件(phoneticFullName)。
 *   ※phoneticFullName方式はスマホ1件テストで並び・検索への効果確認済み(2026-07-08承認)。
 * 更新: names のふりがな欄のみ。表示名(unstructuredName)不変を更新後レスポンスで全件検証。
 *   電話/メール/住所/メモ不変・削除/統合なし・01/06/トリガー不触。
 * 【安全設計】
 *   - 対象がsplit1+fullName88=89件ちょうどでなければ無更新で停止
 *   - 除外6名(松尾早苗/李信子/たむらかずひこ/たなかいちろう/山下あかb/西浦秀哉)が
 *     対象に混入していたら無更新で停止
 *   - 行ごとに表示名一致+電話一致+ふりがな空欄を検証(不一致はスキップ)
 *   - バックアップ(14列)を書込前に作成
 *   - 900ms間隔(クォータ対策)・4.5分自動中断→再実行で継続(済みは自動スキップ)
 *   - 書込開始後はthrowしない(結果シート必ず作成)
 * ========================================================== */

var FRA_PREVIEW = '99_連絡先ふりがな再補完プレビュー_20260707_2358';
var FRA_EXPECT_SPLIT = 1;
var FRA_EXPECT_FULL = 88;
var FRA_EXCLUDE = ['松尾早苗', '李 信子', 'たむら かずひこ', 'たなか いちろう', '山下 あかb', '西浦 秀哉'];

function runFuriganaReApply_20260708(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  assertPeopleApi_();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_連絡先ふりがな再補完前バックアップ_' + stamp;
  var resName = '99_連絡先ふりがな再補完結果_' + stamp;
  if (ss.getSheetByName(bkName) || ss.getSheetByName(resName)) throw new Error('[中止] 同名シートあり(無更新)');
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var dig = function(v){ return nz(v).replace(/[^0-9]/g, ''); };
  var last10 = function(d){ d = String(d || ''); return d.length > 10 ? d.slice(-10) : d; };

  // ---- 対象読込(無更新区間・throw可) ----
  var pv = ss.getSheetByName(FRA_PREVIEW);
  if (!pv) throw new Error('[中止] プレビューなし: ' + FRA_PREVIEW);
  var pd = pv.getRange(1, 1, pv.getLastRow(), 18).getDisplayValues();
  var hr = -1;
  pd.forEach(function(r, i){ if (hr < 0 && nz(r[0]) === '01行番号') hr = i; });
  if (hr < 0) throw new Error('[中止] プレビューのヘッダー行なし(無更新)');
  var targets = [], splitN = 0, fullN = 0;
  for (var i = hr + 1; i < pd.length; i++){
    var r = pd[i];
    var judge = nz(r[14]);
    if (judge !== 'A_UPDATE_SPLIT' && judge !== 'B_UPDATE_FULLNAME_CANDIDATE') continue;
    var t = { row01: nz(r[0]), name: nz(r[2]), fu: nz(r[3]), phone: nz(r[4]), disp: nz(r[5]),
      newSei: nz(r[9]), newMei: nz(r[10]), newFull: nz(r[11]), rn: nz(r[12]), judge: judge,
      method: judge === 'A_UPDATE_SPLIT' ? 'split' : 'fullName' };
    if (!t.rn) continue;
    if (judge === 'A_UPDATE_SPLIT') splitN++; else fullN++;
    targets.push(t);
  }
  if (splitN !== FRA_EXPECT_SPLIT || fullN !== FRA_EXPECT_FULL) throw new Error('[中止] 対象がsplit' + splitN + '+fullName' + fullN + '(承認はsplit1+fullName88)。無更新で停止');
  var excludeHit = [];
  targets.forEach(function(t){ FRA_EXCLUDE.forEach(function(x){ if (t.name.indexOf(x) >= 0) excludeHit.push(t.name); }); });
  if (excludeHit.length) throw new Error('[中止] 除外対象が混入: ' + excludeHit.join('/') + '。無更新で停止');

  // ---- バックアップ(14列・書込前) ----
  var bk = ss.insertSheet(bkName);
  var bkRows = [['resourceName', '現在表示名', '現在の姓かな', '現在の名かな', '現在のfullNameかな', '補完後の姓かな', '補完後の名かな', '補完後のfullNameかな', '電話番号', '01行番号', '顧客名', '判定', '補完方式', '実行前タイムスタンプ']];
  targets.forEach(function(t){ bkRows.push([t.rn, t.disp, '', '', '', t.newSei, t.newMei, t.newFull, t.phone, t.row01, t.name, t.judge, t.method, stamp]); });
  bk.getRange(1, 9, bkRows.length, 1).setNumberFormat('@');
  bk.getRange(1, 1, bkRows.length, 14).setValues(bkRows);
  bk.getRange(1, 1, 1, 14).setFontWeight('bold');
  try { bk.hideSheet(); } catch (e0) {}

  // ---- 本更新(throwしない) ----
  var t0 = new Date().getTime();
  var LIMIT_MS = 270000;
  var results = [], ok = 0, fail = 0, skip = 0, okSplit = 0, okFull = 0, dispChanged = 0;
  targets.forEach(function(t){
    var status, detail = '';
    if (new Date().getTime() - t0 > LIMIT_MS){
      status = 'スキップ'; detail = '時間切れ(再実行で継続)'; skip++;
      results.push([t.rn, t.name, t.method, t.newSei || t.newFull, status, detail]);
      return;
    }
    try {
      var person = People.People.get(t.rn, { personFields: 'names,phoneNumbers,metadata' });
      var n0 = (person.names && person.names[0]) || {};
      var curDisp = String(n0.displayName || n0.unstructuredName || '');
      var hasKana = !!(n0.phoneticFamilyName || n0.phoneticGivenName || n0.phoneticFullName);
      var telOk = !(person.phoneNumbers || []).length || (person.phoneNumbers || []).some(function(pp){ return dig(pp.value).slice(-10) === last10(dig(t.phone)); });
      if (hasKana){ status = 'スキップ'; detail = '既にふりがなあり(済み)'; skip++; }
      else if (curDisp !== t.disp){ status = 'スキップ'; detail = 'プレビュー時から表示名が変化(' + curDisp.slice(0, 28) + ')'; skip++; }
      else if (!telOk){ status = 'スキップ'; detail = '電話不一致(別人の可能性)'; skip++; }
      else {
        var nn = {};
        Object.keys(n0).forEach(function(k){ if (k !== 'metadata' && k !== 'displayName' && k !== 'displayNameLastFirst') nn[k] = n0[k]; });
        if (t.method === 'split'){ nn.phoneticFamilyName = t.newSei; nn.phoneticGivenName = t.newMei; }
        else { nn.phoneticFullName = t.newFull; }
        var updated = People.People.updateContact({ etag: person.etag, names: [nn] }, t.rn, { updatePersonFields: 'names', personFields: 'names' });
        var u0 = (updated.names && updated.names[0]) || {};
        var afterDisp = String(u0.displayName || u0.unstructuredName || '');
        if (afterDisp !== curDisp){ dispChanged++; detail = '⚠表示名が変化(' + afterDisp.slice(0, 28) + ')要確認'; }
        status = '成功'; ok++;
        if (t.method === 'split') okSplit++; else okFull++;
      }
    } catch (e){ status = '失敗'; detail = String(e && e.message).slice(0, 90); fail++; }
    results.push([t.rn, t.name, t.method, t.newSei ? (t.newSei + '/' + t.newMei) : t.newFull, status, detail]);
    Utilities.sleep(status === '成功' || status === '失敗' ? 900 : 250);
  });

  // ---- 結果シート ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn2 = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn2.length, wd).setValues(nn2); p += nn2.length; };
  w([['連絡先ふりがな再補完 結果', '生成: ' + stamp, '判定', (fail === 0 && dispChanged === 0) ? 'OK' : '要確認']]);
  w([['対象', targets.length + '件(split1+fullName88)', '成功/失敗/スキップ', ok + '(split' + okSplit + '/fullName' + okFull + ') / ' + fail + ' / ' + skip]]);
  w([['除外6名', FRA_EXCLUDE.join('・') + ' → 対象混入なしを実行前に機械確認済み(混入時は無更新停止)', '表示名不変検証', dispChanged === 0 ? '全件不変' : dispChanged + '件で変化(要確認)']]);
  w([['更新内容', 'ふりがな欄のみ(split=姓名かな/fullName=全体かな)。表示名/電話/メール/住所/メモ不変・削除/統合なし・01/06/トリガー不触', 'バックアップ', bkName + '(非表示・14列・補完前は全件ふりがな空欄=空へ戻す台帳)']]);
  w([['']]);
  w([['resourceName', '顧客名', '方式', '補完かな', '結果', '詳細']]);
  w(results);
  try { out.setFrozenRows(6); } catch (e2) {}
  ss.toast('ふりがな再補完完了: 成功' + ok + '(split' + okSplit + '/full' + okFull + ')/失敗' + fail + '/スキップ' + skip, 'ふりがな再補完', 10);
  return { ok: ok, fail: fail, skip: skip, backup: bkName, sheet: resName };
}
