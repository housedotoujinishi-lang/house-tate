/* ============================================================
 * furigana_repreview_20260707.js — 連絡先ふりがな再補完プレビュー（2026-07-07・読み取り専用）
 *
 * 供給源: 01のフリガナ列(新3列補修で201/211件に整備済み)。
 * 方式: Connections.list全件取得→01電話とローカル突合→A〜Iで再判定。
 *   - 姓名分割可 → A_UPDATE_SPLIT(phoneticFamilyName/GivenName)
 *   - スペースなしだが純かな → B_UPDATE_FULLNAME_CANDIDATE(phoneticFullName・本更新前に1件テスト必須)
 *   - 漢字/記号混入・二重表記 → G_MANUAL_BAD_VALUE(松尾早苗さん・李信子さんタイプ)
 * 前回プレビュー(1903)の判定を突合し、F_MANUAL91件の行き先を集計。
 * 【本更新なし】連絡先・01・06・トリガーは一切変更しない。
 * ========================================================== */

var FRP_PREV_SHEET = '99_連絡先ふりがな補完プレビュー_20260707_1903';

function runFuriganaRePreview_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  assertPeopleApi_();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var outName = '99_連絡先ふりがな再補完プレビュー_' + stamp;
  if (ss.getSheetByName(outName)) throw new Error('[中止] 同名シートあり: ' + outName);
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var dig = function(v){ return nz(v).replace(/[^0-9]/g, ''); };
  var last10 = function(d){ d = String(d || ''); return d.length > 10 ? d.slice(-10) : d; };
  var KANA_RE = /^[ぁ-んァ-ヶー・\s　]+$/;

  // ---- 前回判定(1903)の読込 ----
  var prevMap = {};
  var pv = ss.getSheetByName(FRP_PREV_SHEET);
  if (pv && pv.getLastRow() > 7){
    var pd = pv.getRange(1, 1, pv.getLastRow(), 13).getDisplayValues();
    var hr = -1;
    pd.forEach(function(r, i){ if (hr < 0 && nz(r[0]) === '01行番号') hr = i; });
    if (hr >= 0){ for (var i = hr + 1; i < pd.length; i++){ var rr = pd[i]; if (nz(rr[0])) prevMap[nz(rr[0])] = nz(rr[10]); } }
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

  // ---- 01の突合・再判定 ----
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var lastCol = sh1.getLastColumn();
  var header = sh1.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(function(h){ return nz(h); });
  var cFu = header.indexOf('フリガナ') + 1;
  var marker = typeof GC_NOTE_MARKER !== 'undefined' ? GC_NOTE_MARKER : '―ハウステイト';
  var d1 = sh1.getRange(2, 1, sh1.getLastRow() - 1, lastCol).getDisplayValues();
  var seen = {};
  var rows = [], counts = { A_UPDATE_SPLIT: 0, B_UPDATE_FULLNAME_CANDIDATE: 0, C_ALREADY_OK: 0, D_NO_FURIGANA_IN_01: 0, E_NO_CONTACT: 0, F_DUPLICATE_PHONE: 0, G_MANUAL_BAD_VALUE: 0, H_TEST: 0, I_SKIP_UNRELATED: 0 };
  var prevManualTo = {};
  var custTotal = 0, dup01 = 0;

  d1.forEach(function(r, i){
    var name = nz(r[COL.customerName - 1]);
    if (!name) return;
    custTotal++;
    var telRaw = nz(r[COL.phone - 1]);
    var key10 = last10(dig(telRaw));
    var fu = cFu > 0 ? nz(r[cFu - 1]) : '';
    var media = nz(r[COL.media - 1]);
    if (key10.length >= 9 && seen[key10]){ dup01++; return; }
    if (key10.length >= 9) seen[key10] = 1;

    var judge, method = 'skip', reason = '', manual = '', disp = '', rn = '';
    var curSei = '', curMei = '', curFull = '', newSei = '', newMei = '', newFull = '';
    var hits = key10.length >= 9 ? (byPhone[key10] || []) : [];

    if (/テスト/.test(name)){ judge = 'H_TEST'; reason = 'テスト行'; }
    else if (key10.length < 9){ judge = 'E_NO_CONTACT'; reason = '電話番号なし/無効'; }
    else if (hits.length === 0){ judge = 'E_NO_CONTACT'; reason = 'Google連絡先未登録'; }
    else if (hits.length >= 2){ judge = 'F_DUPLICATE_PHONE'; disp = hits.map(function(h){ return gcDisplayName_(h); }).join(' / '); manual = '同一電話で' + hits.length + '件'; }
    else {
      var pn = hits[0];
      rn = pn.resourceName;
      var n0 = (pn.names && pn.names[0]) || {};
      disp = String(n0.displayName || n0.unstructuredName || '');
      curSei = nz(n0.phoneticFamilyName); curMei = nz(n0.phoneticGivenName); curFull = nz(n0.phoneticFullName);
      var bio = ((pn.biographies || [])[0] || {}).value || '';
      var related = bio.indexOf(marker) >= 0 || bio.indexOf('ハウステイト') >= 0 || bio.indexOf('媒体:') >= 0 || bio.indexOf('反響ID') >= 0 || bio.indexOf('管理番号') >= 0 || disp.indexOf(name.replace(/[\s　].*$/, '')) >= 0;
      if (/テスト 表示名/.test(disp)){ judge = 'H_TEST'; reason = '表示名テスト用ダミー'; }
      else if (curSei || curMei || curFull){ judge = 'C_ALREADY_OK'; }
      else if (!related){ judge = 'I_SKIP_UNRELATED'; manual = '当システム由来と確認できない(表示名=' + disp.slice(0, 22) + ')'; }
      else if (!fu){ judge = 'D_NO_FURIGANA_IN_01'; reason = '01フリガナ空欄(補完元なし10件のいずれか)'; }
      else {
        // 品質チェック
        var parts = fu.split(/[\s　]+/).filter(String);
        var doubled = parts.length === 2 && parts[0] === parts[1];
        var hasKanji = /[一-鿿]/.test(fu);
        var pureKana = KANA_RE.test(fu);
        var sameAsName = fu.replace(/[\s　]/g, '') === name.replace(/[\s　]/g, '');
        if (hasKanji || sameAsName){ judge = 'G_MANUAL_BAD_VALUE'; manual = hasKanji ? '漢字混入(' + fu + ')' : 'フリガナが氏名と同一'; }
        else if (doubled){ judge = 'G_MANUAL_BAD_VALUE'; manual = '二重表記(' + fu + ')'; }
        else if (!pureKana){ judge = 'G_MANUAL_BAD_VALUE'; manual = 'かな以外の文字混入(' + fu + ')'; }
        else {
          var k2 = leSplitKana_(fu, name);
          if (k2 && k2.sei){ judge = 'A_UPDATE_SPLIT'; method = 'split'; newSei = k2.sei; newMei = k2.mei; }
          else { judge = 'B_UPDATE_FULLNAME_CANDIDATE'; method = 'fullName'; newFull = fu; manual = '本更新前に1件テスト必須(phoneticFullNameの電話帳並び順への効果確認)'; }
        }
      }
    }
    counts[judge]++;
    var prevJ = prevMap[String(i + 2)] || '';
    if (prevJ === 'F_MANUAL') prevManualTo[judge] = (prevManualTo[judge] || 0) + 1;
    rows.push([i + 2, media, name, fu, telRaw, disp, curSei, curMei, curFull, newSei, newMei, newFull, rn, prevJ, judge, method, reason, manual]);
  });

  // ---- 出力 ----
  var out = ss.insertSheet(outName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['連絡先ふりがな再補完プレビュー(読み取り専用・本更新なし)', '生成: ' + stamp]]);
  w([['Google連絡先取得', totalContacts + '件', '01顧客', custTotal + '件(01重複行' + dup01 + '件は代表判定)']]);
  w([['判定内訳', Object.keys(counts).map(function(k){ return k + ':' + counts[k]; }).join(' / ')]]);
  w([['前回F_MANUAL(91件)の行き先', Object.keys(prevManualTo).map(function(k){ return k + ':' + prevManualTo[k]; }).join(' / ') || '(前回シート照合なし)']]);
  w([['本更新の進め方(承認後)', '①A_UPDATE_SPLITを一括補完(41件成功の実績方式) ②B候補はまずphoneticFullName1件テスト(ダミー連絡先で電話帳の並び順・検索への効果を確認)→OKなら一括。表示名/電話/メール/住所/メモ不変・削除/統合なし']]);
  w([['']]);
  w([['01行番号', '媒体', '顧客名', '01フリガナ', '電話番号', 'Google連絡先表示名', '現在の姓かな', '現在の名かな', '現在のfullNameかな', '補完候補_姓かな', '補完候補_名かな', '補完候補_fullNameかな', 'resourceName', '前回判定', '今回判定', '補完方式', '除外理由', '手動判断理由']]);
  if (rows.length){
    var order = { A_UPDATE_SPLIT: 0, B_UPDATE_FULLNAME_CANDIDATE: 1, G_MANUAL_BAD_VALUE: 2, F_DUPLICATE_PHONE: 3, I_SKIP_UNRELATED: 4, D_NO_FURIGANA_IN_01: 5, H_TEST: 6, C_ALREADY_OK: 7, E_NO_CONTACT: 8 };
    rows.sort(function(a, b){ return (order[a[14]] != null ? order[a[14]] : 9) - (order[b[14]] != null ? order[b[14]] : 9); });
    out.getRange(p, 5, rows.length, 1).setNumberFormat('@');
    w(rows);
  }
  try { out.setFrozenRows(7); out.setColumnWidth(6, 240); } catch (e) {}
  ss.toast('再判定完了: split' + counts.A_UPDATE_SPLIT + '/fullName候補' + counts.B_UPDATE_FULLNAME_CANDIDATE + '/済' + counts.C_ALREADY_OK + '/要手動' + counts.G_MANUAL_BAD_VALUE, 'ふりがな再補完', 10);
  return { sheet: outName, counts: counts, prevManualTo: prevManualTo, totalContacts: totalContacts };
}
