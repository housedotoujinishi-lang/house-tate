/* ============================================================
 * furigana_preview_20260707.js — 連絡先ふりがな補完プレビュー（2026-07-07・読み取りのみ）
 *
 * 方式: Connections.listで全Google連絡先を一括取得→01の電話とローカル突合
 *   (前回0251診断のF_MANUAL29件はsearchContactsのレート制限による検索エラー→本方式で再診断)
 * フリガナの出所: ①01のフリガナ列(94列) ②取込ログ群(leFuriganaMapFromLogs_)
 * 判定: A_UPDATE(姓名分割可・空欄補完のみ)/B_ALREADY_OK/C_NO_FURIGANA_IN_01/
 *       D_DUPLICATE_PHONE/E_NO_CONTACT/F_MANUAL(分割不可・無関係疑い等)/G_TEST_CONTACT
 * 【本更新はしない】表示名・電話・メール・住所・メモも不変(このランナーは読取専用)。
 * ========================================================== */

function runFuriganaBackfillPreview_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  assertPeopleApi_();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var outName = '99_連絡先ふりがな補完プレビュー_' + stamp;
  if (ss.getSheetByName(outName)) throw new Error('[中止] 同名シートあり: ' + outName);
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var dig = function(v){ return nz(v).replace(/[^0-9]/g, ''); };
  var last10 = function(d){ d = String(d || ''); return d.length > 10 ? d.slice(-10) : d; };

  // ---- 前回0251診断のF_MANUAL(検索エラー)行を控える ----
  var prevManualRows = {};
  var prev = ss.getSheetByName('99_連絡先ふりがな未反映診断_20260707_0251');
  if (prev && prev.getLastRow() > 2){
    prev.getRange(3, 1, prev.getLastRow() - 2, 15).getDisplayValues().forEach(function(r){
      if (nz(r[14]).indexOf('検索エラー') >= 0) prevManualRows[nz(r[0])] = 1;
    });
  }

  // ---- 全連絡先一括取得 ----
  var byPhone = {}, totalContacts = 0, pageToken = null;
  do {
    var params = { pageSize: 1000, personFields: 'names,phoneNumbers,biographies,metadata' };
    if (pageToken) params.pageToken = pageToken;
    var res = People.People.Connections.list('people/me', params);
    (res.connections || []).forEach(function(pn){
      totalContacts++;
      ((pn.phoneNumbers) || []).forEach(function(ph){
        var k = last10(dig(ph.value));
        if (k.length < 9) return;
        (byPhone[k] = byPhone[k] || []).push(pn);
      });
    });
    pageToken = res.nextPageToken;
  } while (pageToken);

  // ---- フリガナ出所 ----
  var logMap = leFuriganaMapFromLogs_(ss);
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var lastCol = sh1.getLastColumn();
  var header = sh1.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(function(h){ return nz(h); });
  var cFu = header.indexOf('フリガナ') + 1;
  var marker = typeof GC_NOTE_MARKER !== 'undefined' ? GC_NOTE_MARKER : '―ハウステイト';

  var d1 = sh1.getRange(2, 1, sh1.getLastRow() - 1, lastCol).getDisplayValues();
  var seen = {};
  var rows = [], counts = { A_UPDATE: 0, B_ALREADY_OK: 0, C_NO_FURIGANA_IN_01: 0, D_DUPLICATE_PHONE: 0, E_NO_CONTACT: 0, F_MANUAL: 0, G_TEST_CONTACT: 0 };
  var dupRows01 = 0, custTotal = 0, exManualResolved = [];

  d1.forEach(function(r, i){
    var name = nz(r[COL.customerName - 1]);
    if (!name) return;
    custTotal++;
    var telRaw = nz(r[COL.phone - 1]);
    var telD = dig(telRaw), key10 = last10(telD);
    var fu = cFu > 0 ? nz(r[cFu - 1]) : '';
    var fuSrc = fu ? '01フリガナ列' : '';
    if (!fu && telD.length >= 10){ var hit = logMap[key10]; if (hit){ fu = hit.furigana; fuSrc = hit.src; } }

    if (telD.length >= 9 && seen[key10]){ dupRows01++; return; }   // 01重複行は代表行で判定(表には出さない)
    if (telD.length >= 9) seen[key10] = 1;

    var judge, reason = '', manual = '', disp = '', rn = '', curSei = '', curMei = '', newSei = '', newMei = '';
    var hits = telD.length >= 9 ? (byPhone[key10] || []) : [];
    if (/テスト/.test(name)){ judge = 'G_TEST_CONTACT'; reason = 'テストデータ'; }
    else if (telD.length < 9){ judge = 'E_NO_CONTACT'; reason = '電話番号なし/無効'; }
    else if (hits.length === 0){ judge = 'E_NO_CONTACT'; reason = 'Google連絡先未登録'; }
    else if (hits.length >= 2){ judge = 'D_DUPLICATE_PHONE'; disp = hits.map(function(h){ return gcDisplayName_(h); }).join(' / '); manual = '同一電話で' + hits.length + '件(統合禁止・手動判断)'; }
    else {
      var pn = hits[0];
      rn = pn.resourceName;
      var n0 = (pn.names && pn.names[0]) || {};
      disp = String(n0.displayName || n0.unstructuredName || '');
      curSei = nz(n0.phoneticFamilyName); curMei = nz(n0.phoneticGivenName);
      var curFull = nz(n0.phoneticFullName);
      if (/テスト 表示名/.test(disp)){ judge = 'G_TEST_CONTACT'; reason = '表示名テスト用ダミー(手動削除待ち)'; }
      else if (curSei || curMei || curFull){ judge = 'B_ALREADY_OK'; reason = curFull && !curSei ? '全体かな入力済み' : ''; }
      else if (!fu){ judge = 'C_NO_FURIGANA_IN_01'; reason = '01列にも取込ログにもフリガナなし'; }
      else {
        var bio = ((pn.biographies || [])[0] || {}).value || '';
        var related = bio.indexOf(marker) >= 0 || bio.indexOf('ハウステイト') >= 0 || bio.indexOf('媒体:') >= 0 || bio.indexOf('反響ID') >= 0 || bio.indexOf('管理番号') >= 0 || disp.indexOf(name.replace(/[\s　].*$/, '')) >= 0;
        var k2 = leSplitKana_(fu, name);
        if (!related){ judge = 'F_MANUAL'; manual = '当システム由来と確認できない(表示名=' + disp.slice(0, 25) + ')'; }
        else if (!k2 || !k2.sei){ judge = 'F_MANUAL'; manual = '姓名分割不可(全体かな=' + fu + ')。区切りスペースなし'; }
        else { judge = 'A_UPDATE'; newSei = k2.sei; newMei = k2.mei; reason = '出所=' + fuSrc; }
      }
    }
    counts[judge]++;
    if (prevManualRows[String(i + 2)]) exManualResolved.push('行' + (i + 2) + ':' + name + '→' + judge);
    rows.push([i + 2, name, fu, telRaw, disp, curSei, curMei, newSei, newMei, rn, judge, reason, manual]);
  });

  // ---- 出力 ----
  var out = ss.insertSheet(outName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['連絡先ふりがな補完プレビュー(読み取りのみ・本更新なし)', '生成: ' + stamp]]);
  w([['Google連絡先取得', totalContacts + '件', '01顧客', custTotal + '件(うち01重複行' + dupRows01 + '件は代表行で判定)']]);
  w([['判定内訳', Object.keys(counts).map(function(k){ return k + ':' + counts[k]; }).join(' / ')]]);
  w([['前回F_MANUAL(検索エラー29件)の再診断', exManualResolved.length + '件を再判定: ' + exManualResolved.slice(0, 29).join(' / ').slice(0, 400)]]);
  w([['本更新の内容(承認後)', 'A_UPDATEのみ: names.phoneticFamilyName/phoneticGivenNameへ補完(表示名unstructuredNameは現状維持)。電話/メール/住所/メモ不変・削除/統合なし', 'ロールバック', '補完前は全件ふりがな空欄のため、A_UPDATE対象のresourceName一覧(このシート)がそのまま「ふりがな欄を空に戻す」対象台帳になる']]);
  w([['']]);
  w([['01行番号', '顧客名', 'フリガナ', '電話番号', 'Google連絡先表示名', '現在の姓かな', '現在の名かな', '補完後の姓かな', '補完後の名かな', 'resourceName', '判定', '除外理由', '手動判断理由']]);
  if (rows.length){
    var order = { A_UPDATE: 0, F_MANUAL: 1, D_DUPLICATE_PHONE: 2, C_NO_FURIGANA_IN_01: 3, G_TEST_CONTACT: 4, B_ALREADY_OK: 5, E_NO_CONTACT: 6 };
    rows.sort(function(a, b){ return (order[a[10]] != null ? order[a[10]] : 9) - (order[b[10]] != null ? order[b[10]] : 9); });
    out.getRange(p, 4, rows.length, 1).setNumberFormat('@');
    w(rows);
  }
  try { out.setFrozenRows(7); out.setColumnWidth(5, 240); } catch (e) {}
  ss.toast('ふりがなプレビュー完了: A補完可' + counts.A_UPDATE + '/済' + counts.B_ALREADY_OK + '/出所なし' + counts.C_NO_FURIGANA_IN_01 + '/手動' + counts.F_MANUAL, 'ふりがな補完', 10);
  return { sheet: outName, counts: counts, totalContacts: totalContacts };
}
