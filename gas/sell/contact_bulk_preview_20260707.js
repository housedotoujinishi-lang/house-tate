/* ============================================================
 * contact_bulk_preview_20260707.js — 既存連絡先 表示名一括更新プレビュー（2026-07-07・読み取りのみ）
 *
 * 対象: 01_顧客ステータス管理に紐づく売却反響連絡先のみ
 *   (電話番号一致 or メモに当システム由来マーカー)。無関係な連絡先は対象外。
 * 方式: People.People.Connections.list で全連絡先を一括取得→ローカルで電話突合
 *   (per-row searchContactsのレート制限を回避)。
 * 出力: 99_連絡先表示名一括更新プレビュー_日時(A〜G判定・15列)
 * 【本更新はしない】gcContactLabel_差替の動作検証(新ルール返却)も同時に記録。
 * ========================================================== */

function runContactBulkLabelPreview_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  assertPeopleApi_();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var outName = '99_連絡先表示名一括更新プレビュー_' + stamp;
  if (ss.getSheetByName(outName)) throw new Error('[中止] 同名シートあり: ' + outName);
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var dig = function(v){ return nz(v).replace(/[^0-9]/g, ''); };
  var last10 = function(d){ d = String(d || ''); return d.length > 10 ? d.slice(-10) : d; };

  // ---- gcContactLabel_ 差替の動作検証 ----
  var probe = { name: '検証 太郎', media: 'イエウール', address: '京都府京都市西京区樫原秤谷町1-1', receiveDate: new Date(2026, 6, 7), phone: '', email: '' };
  var swapped = gcContactLabel_(probe);
  var swapOk = swapped === '【イ】検証 太郎｜樫原｜7/7';

  // ---- 全連絡先を一括取得(読み取りのみ) ----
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

  // ---- 01の顧客(電話あり)を突合 ----
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var lastCol = sh1.getLastColumn();
  var header = sh1.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(function(h){ return nz(h); });
  var cFu = header.indexOf('フリガナ') + 1;
  var d1 = sh1.getRange(2, 1, sh1.getLastRow() - 1, lastCol).getDisplayValues();
  var marker = typeof GC_NOTE_MARKER !== 'undefined' ? GC_NOTE_MARKER : '―ハウステイト';
  var seenPhone = {};
  var rows = [], counts = { A_UPDATE: 0, B_ALREADY_OK: 0, C_SKIP_UNRELATED: 0, D_DUPLICATE_PHONE: 0, E_NO_CONTACT: 0, F_MANUAL: 0, G_TEST_CONTACT: 0 };

  d1.forEach(function(r, i){
    var name = nz(r[COL.customerName - 1]);
    var telD = dig(r[COL.phone - 1]);
    if (!name || telD.length < 9) return;
    var media = nz(r[COL.media - 1]);
    var addr = nz(r[COL.address - 1]);
    var furi01 = cFu > 0 ? nz(r[cFu - 1]) : '';
    var key10 = last10(telD);
    var f = { name: name, media: media, address: addr, receiveDate: r[COL.receiveDate - 1], phone: nz(r[COL.phone - 1]), email: nz(r[COL.email - 1]) };
    var newLabel = '';
    try { newLabel = gcContactLabel_(f); } catch (e0){ newLabel = '(生成エラー)'; }

    // 01内の同一電話重複行は代表(先出)のみ判定
    if (seenPhone[key10]){
      rows.push([i + 2, name, nz(r[COL.phone - 1]), media, addr.slice(0, 35), '(01重複行)', newLabel, '-', '-', '-', 'C_SKIP_UNRELATED', '01の同一電話重複行(代表行' + seenPhone[key10] + 'で判定済み)', '', '不可', '重複顧客の代表行のみ更新対象']);
      counts.C_SKIP_UNRELATED++;
      return;
    }
    seenPhone[key10] = i + 2;

    var hits = byPhone[key10] || [];
    var judge, reason = '', manual = '', curName = '', rn = '', kana = '', memoJudge = '', needChange = '';
    if (/テスト/.test(name) || key10 === '8000000000'.slice(-10) && telD === '08000000000'){
      judge = 'G_TEST_CONTACT'; reason = 'テストデータ';
    } else if (hits.length === 0){
      judge = 'E_NO_CONTACT'; reason = '連絡先未登録(一括更新対象外・新規作成は別バッチ)';
    } else if (hits.length >= 2){
      judge = 'D_DUPLICATE_PHONE';
      curName = hits.map(function(h){ return gcDisplayName_(h); }).join(' / ');
      manual = '同一電話で' + hits.length + '件(統合禁止のため手動判断)';
    } else {
      var pn = hits[0];
      rn = pn.resourceName;
      var n0 = (pn.names && pn.names[0]) || {};
      curName = String(n0.displayName || n0.unstructuredName || '');
      kana = (n0.phoneticFamilyName || n0.phoneticGivenName || n0.phoneticFullName) ? 'あり' : 'なし';
      var bio = ((pn.biographies || [])[0] || {}).value || '';
      var hasMarker = bio.indexOf(marker) >= 0 || bio.indexOf('ハウステイト売却反響') >= 0 || bio.indexOf('媒体:') >= 0 || bio.indexOf('反響ID') >= 0 || bio.indexOf('管理番号') >= 0;
      memoJudge = hasMarker ? '当システム由来メモあり' : 'メモ由来情報なし';
      var nameHit = curName.indexOf(name.replace(/[\s　].*$/, '')) >= 0;   // 姓が表示名に含まれるか
      if (/テスト 表示名/.test(curName)){ judge = 'G_TEST_CONTACT'; reason = '表示名テスト用ダミー(手動削除待ち)'; }
      else if (curName === newLabel){ judge = 'B_ALREADY_OK'; }
      else if (hasMarker || nameHit){ judge = 'A_UPDATE'; needChange = curName + ' → ' + newLabel; }
      else { judge = 'F_MANUAL'; manual = '電話一致だがメモ由来情報なし・表示名に顧客姓も不一致(' + curName.slice(0, 20) + ')→無関係の可能性'; }
    }
    counts[judge]++;
    rows.push([i + 2, name, nz(r[COL.phone - 1]), media, addr.slice(0, 35), curName, newLabel,
      judge === 'A_UPDATE' ? '要変更' : judge === 'B_ALREADY_OK' ? '不要' : '-', kana,
      memoJudge, judge, reason || manual, rn,
      judge === 'A_UPDATE' ? '可' : '不可',
      judge === 'A_UPDATE' && furi01 && kana === 'なし' ? 'ふりがな補完も可(01フリガナ=' + furi01 + ')' : manual]);
  });

  // ---- 出力 ----
  var out = ss.insertSheet(outName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['連絡先表示名 一括更新プレビュー(読み取りのみ・本更新なし)', '生成: ' + stamp, 'gcContactLabel_差替検証', swapOk ? 'OK(新ルール返却: ' + swapped + ')' : '**NG(' + swapped + ')**']]);
  w([['Google連絡先総数', totalContacts + '件(うち対象候補=01電話一致分のみ・無関係な連絡先は判定対象外)', '01顧客(電話あり)', rows.length + '行']]);
  w([['判定内訳', Object.keys(counts).map(function(k){ return k + ':' + counts[k]; }).join(' / ')]]);
  w([['本更新の内容', 'A_UPDATEのみ: names(表示名+ふりがな空欄なら01フリガナ補完)を更新。電話/メール/住所は不変。メモは当システムブロックのみ差替', 'ロールバック', 'プレビューの「現在の表示名」列が旧値台帳。コード側はgcContactLabel_をgcContactLabelOld_委譲に戻すだけ']]);
  w([['']]);
  w([['01行番号', '顧客名', '電話番号', '媒体', '査定対象物件住所', '現在のGoogle連絡先表示名', '新表示名', '変更要否', 'ふりがな有無', 'メモ判定', '対象判定', '除外理由', 'resourceName', '更新可否', '手動判断理由']]);
  if (rows.length){
    out.getRange(p, 3, rows.length, 1).setNumberFormat('@');
    var order = { A_UPDATE: 0, D_DUPLICATE_PHONE: 1, F_MANUAL: 2, G_TEST_CONTACT: 3, B_ALREADY_OK: 4, E_NO_CONTACT: 5, C_SKIP_UNRELATED: 6 };
    rows.sort(function(a, b){ return (order[a[10]] || 9) - (order[b[10]] || 9); });
    w(rows);
  }
  try { out.setFrozenRows(6); out.setColumnWidth(6, 250); out.setColumnWidth(7, 250); } catch (e) {}
  ss.toast('プレビュー完了: A更新' + counts.A_UPDATE + '/既に新形式' + counts.B_ALREADY_OK + '/未登録' + counts.E_NO_CONTACT + '/重複' + counts.D_DUPLICATE_PHONE + '/手動' + counts.F_MANUAL, '一括更新プレビュー', 10);
  return { sheet: outName, counts: counts, swapOk: swapOk, totalContacts: totalContacts };
}
