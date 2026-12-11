/* ============================================================
 * furigana_apply_20260707.js — 連絡先ふりがな補完 本実行（2026-07-07 承認済み・41件限定）
 *
 * 対象: 99_連絡先ふりがな補完プレビュー_20260707_1903 の A_UPDATE 43件から
 *   品質注意2件(松尾早苗さん・李信子さん)を除外した41件のみ。
 * 更新: names.phoneticFamilyName/phoneticGivenName のみ。
 *   表示名(unstructuredName)・電話・メール・住所・メモは不変。削除/統合なし。
 *   F_MANUAL/C/E/D/G判定は不触。トリガー変更なし。
 * 【安全設計】
 *   - 対象が正確に41件(除外2件)でなければ無更新で停止
 *   - 更新前バックアップ(12列)作成
 *   - 表示名がプレビュー時から変化した連絡先はスキップ/電話不一致はスキップ
 *   - 既にふりがな入りはスキップ(=再実行で続きから安全)
 *   - 更新後レスポンスで表示名不変を1件ずつ検証
 *   - 900ms間隔(クォータ対策)・4.5分自動中断→再実行で継続
 *   - 更新開始後はthrowしない(結果シート必ず作成)
 * ========================================================== */

var FGA_PREVIEW_SHEET = '99_連絡先ふりがな補完プレビュー_20260707_1903';
var FGA_EXCLUDE_NAMES = ['松尾早苗 松尾早苗', '李 信子'];
var FGA_EXPECTED = 41;

function runFuriganaBackfillApply_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  assertPeopleApi_();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_連絡先ふりがな補完前バックアップ_' + stamp;
  var resName = '99_連絡先ふりがな補完結果_' + stamp;
  if (ss.getSheetByName(bkName) || ss.getSheetByName(resName)) throw new Error('[中止] 同名シートあり(無更新)');
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var dig = function(v){ return nz(v).replace(/[^0-9]/g, ''); };

  // ---- 対象読込(無更新区間・throw可) ----
  var pv = ss.getSheetByName(FGA_PREVIEW_SHEET);
  if (!pv) throw new Error('[中止] プレビューシートなし: ' + FGA_PREVIEW_SHEET);
  var data = pv.getRange(1, 1, pv.getLastRow(), 13).getDisplayValues();
  var hr = -1;
  data.forEach(function(r, i){ if (hr < 0 && nz(r[0]) === '01行番号') hr = i; });
  if (hr < 0) throw new Error('[中止] プレビューのヘッダー行なし(無更新)');
  var targets = [], excluded = [];
  for (var i = hr + 1; i < data.length; i++){
    var r = data[i];
    if (nz(r[10]) !== 'A_UPDATE') continue;
    var rec = { row01: nz(r[0]), name: nz(r[1]), furi: nz(r[2]), phone: nz(r[3]), disp: nz(r[4]),
      curSei: nz(r[5]), curMei: nz(r[6]), newSei: nz(r[7]), newMei: nz(r[8]), rn: nz(r[9]) };
    if (FGA_EXCLUDE_NAMES.indexOf(rec.name) >= 0){ excluded.push(rec); continue; }
    if (!rec.rn || !rec.newSei) continue;
    targets.push(rec);
  }
  if (excluded.length !== 2) throw new Error('[中止] 除外対象が' + excluded.length + '件(期待2件: 松尾早苗さん/李信子さん)。無更新で停止');
  if (targets.length !== FGA_EXPECTED) throw new Error('[中止] 対象が' + targets.length + '件(承認は' + FGA_EXPECTED + '件)。無更新で停止');

  // ---- バックアップ(12列) ----
  var bk = ss.insertSheet(bkName);
  var bkRows = [['resourceName', '現在の表示名', '現在の姓かな', '現在の名かな', '補完後の姓かな', '補完後の名かな', '電話番号', '01行番号', '顧客名', '判定', '除外理由', '実行前タイムスタンプ']];
  targets.forEach(function(t){ bkRows.push([t.rn, t.disp, t.curSei, t.curMei, t.newSei, t.newMei, t.phone, t.row01, t.name, 'A_UPDATE(実行対象)', '', stamp]); });
  excluded.forEach(function(t){ bkRows.push([t.rn, t.disp, t.curSei, t.curMei, '', '', t.phone, t.row01, t.name, 'A_UPDATE(除外)', t.name === '李 信子' ? 'フリガナ欄に漢字(品質注意)' : '氏名/かなの二重表記(品質注意)', stamp]); });
  bk.getRange(1, 7, bkRows.length, 1).setNumberFormat('@');
  bk.getRange(1, 1, bkRows.length, 12).setValues(bkRows);
  bk.getRange(1, 1, 1, 12).setFontWeight('bold');
  try { bk.hideSheet(); } catch (e0) {}

  // ---- 本更新(throwしない) ----
  var t0 = new Date().getTime();
  var LIMIT_MS = 270000;
  var results = [], ok = 0, fail = 0, skip = 0, dispChanged = 0;
  targets.forEach(function(t){
    var status, detail = '';
    if (new Date().getTime() - t0 > LIMIT_MS){
      status = 'スキップ'; detail = '時間切れ(再実行で継続)'; skip++;
      results.push([t.rn, t.name, t.newSei, t.newMei, status, detail]);
      return;
    }
    try {
      var person = People.People.get(t.rn, { personFields: 'names,phoneNumbers,metadata' });
      var n0 = (person.names && person.names[0]) || {};
      var curDisp = String(n0.displayName || n0.unstructuredName || '');
      var hasKana = !!(n0.phoneticFamilyName || n0.phoneticGivenName || n0.phoneticFullName);
      var telOk = !(person.phoneNumbers || []).length || (person.phoneNumbers || []).some(function(pp){ return dig(pp.value).slice(-10) === dig(t.phone).slice(-10); });
      if (hasKana){ status = 'スキップ'; detail = '既にふりがなあり(済み)'; skip++; }
      else if (curDisp !== t.disp){ status = 'スキップ'; detail = 'プレビュー時から表示名が変化(' + curDisp.slice(0, 30) + ')'; skip++; }
      else if (!telOk){ status = 'スキップ'; detail = '電話不一致(別人の可能性)'; skip++; }
      else {
        var nn = {};
        Object.keys(n0).forEach(function(k){ if (k !== 'metadata' && k !== 'displayName' && k !== 'displayNameLastFirst') nn[k] = n0[k]; });
        nn.phoneticFamilyName = t.newSei;
        nn.phoneticGivenName = t.newMei;
        var updated = People.People.updateContact({ etag: person.etag, names: [nn] }, t.rn, { updatePersonFields: 'names', personFields: 'names' });
        var u0 = (updated.names && updated.names[0]) || {};
        var afterDisp = String(u0.displayName || u0.unstructuredName || '');
        if (afterDisp !== curDisp){ dispChanged++; detail = '⚠表示名が変化(' + afterDisp.slice(0, 30) + ')要確認'; }
        status = '成功'; ok++;
      }
    } catch (e){ status = '失敗'; detail = String(e && e.message).slice(0, 100); fail++; }
    results.push([t.rn, t.name, t.newSei, t.newMei, status, detail]);
    Utilities.sleep(status === '成功' || status === '失敗' ? 900 : 250);
  });

  // ---- 結果シート ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn2 = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn2.length, wd).setValues(nn2); p += nn2.length; };
  w([['連絡先ふりがな補完 結果', '生成: ' + stamp, '判定', fail === 0 && dispChanged === 0 ? 'OK' : '要確認']]);
  w([['対象', targets.length + '件(A_UPDATE43−除外2)', '成功/失敗/スキップ', ok + ' / ' + fail + ' / ' + skip]]);
  w([['除外2件', excluded.map(function(t){ return t.name + '(' + (t.name === '李 信子' ? 'フリガナ欄に漢字' : '二重表記') + ')'; }).join(' / '), '表示名不変検証', dispChanged === 0 ? '全件不変' : dispChanged + '件で変化(要確認)']]);
  w([['更新内容', 'phoneticFamilyName/phoneticGivenNameのみ。表示名/電話/メール/住所/メモ不変・削除/統合なし・F_MANUAL等不触', 'バックアップ', bkName + '(非表示・12列・ロールバック用=ふりがな欄を空へ戻す台帳)']]);
  w([['']]);
  w([['resourceName', '顧客名', '姓かな', '名かな', '結果', '詳細']]);
  w(results);
  try { out.setFrozenRows(6); } catch (e2) {}
  ss.toast('ふりがな補完完了: 成功' + ok + '/失敗' + fail + '/スキップ' + skip, 'ふりがな補完', 10);
  return { ok: ok, fail: fail, skip: skip, backup: bkName, sheet: resName };
}
