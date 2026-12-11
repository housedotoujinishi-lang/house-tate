/* ============================================================
 * backfill_preview_20260707.js — 既存行 新3列一括補修プレビュー（2026-07-07・読み取り専用）
 *
 * 補完元(優先順):
 *   ①01自身のAK取込メモ(13登録が列追加前に「フリガナ=/依頼者住所=/依頼者郵便番号=」で退避した分)=同一行なのでHIGH
 *   ②取込ログ系シート(ヘッダーに電話番号+フリガナ等がある99系)=電話一致でHIGH
 *   ③直近メール解析(collectIeulLeads_/collectOuchiKurabelLeads_・再取込はしない)=電話+反響ID一致でHIGH/電話のみMEDIUM
 * 突合: 電話番号(下10桁)最優先+反響ID補助。顧客名だけ/住所だけの一致は候補にしない。
 * ガード: 既存値は上書き候補にしない(空欄のみ)。イエウール郵便番号は補完しない
 *   (106-6235等の署名〒はどのソース由来でも破棄)。F列は不触。
 * 【書込】99プレビューシート1枚のみ。01/06/連絡先/Gmail/トリガーは一切変更しない。
 * ========================================================== */

function runExtraColsBackfillPreview_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var outName = '99_既存行新3列補修プレビュー_' + stamp;
  if (ss.getSheetByName(outName)) throw new Error('[中止] 同名シートあり: ' + outName);
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var dig = function(v){ return nz(v).replace(/[^0-9]/g, ''); };
  var last10 = function(d){ d = String(d || ''); return d.length > 10 ? d.slice(-10) : d; };
  var BAD_ZIP = '1066235';
  var zipOk = function(z){ var d = dig(z); return d && d !== BAD_ZIP && (d.length === 7); };

  // ============ 補完元の収集 ============
  var byPhone = {};   // last10 -> [{src, name, furi, caddr, czip, leadId, conf}]
  var add = function(tel, rec){
    var k = last10(dig(tel));
    if (k.length < 9) return;
    if (!rec.furi && !rec.caddr && !rec.czip) return;
    (byPhone[k] = byPhone[k] || []).push(rec);
  };

  // ②取込ログ系シート走査
  var logSheets = 0;
  ss.getSheets().forEach(function(s){
    var name = s.getName();
    if (!/取込|反響|確認/.test(name)) return;
    if (/補修プレビュー|新仕様対応/.test(name)) return;
    var lr = s.getLastRow(), lc = s.getLastColumn();
    if (lr < 2 || lc < 3) return;
    var probe = s.getRange(1, 1, Math.min(lr, 8), lc).getDisplayValues();
    for (var hr = 0; hr < probe.length; hr++){
      var head = probe[hr].map(function(h){ return nz(h); });
      var cTel = head.indexOf('電話番号');
      if (cTel < 0) continue;
      var cFu = head.indexOf('フリガナ'), cCa = head.indexOf('お住まいの住所'), cZip = head.indexOf('郵便番号');
      var cId = ['問い合わせ番号', '反響ID', '推定反響ID', '管理番号'].map(function(x){ return head.indexOf(x); }).filter(function(x){ return x >= 0; })[0];
      var cNm = head.indexOf('顧客名');
      if (cFu < 0 && cCa < 0 && cZip < 0) break;
      logSheets++;
      var isIeulLog = /Gmail|イエ/.test(name);
      var data = s.getRange(hr + 2, 1, lr - hr - 1, lc).getDisplayValues();
      data.forEach(function(r){
        add(r[cTel], {
          src: 'ログ:' + name.slice(0, 24), conf: 'HIGH',
          name: cNm >= 0 ? nz(r[cNm]) : '',
          furi: cFu >= 0 ? nz(r[cFu]) : '',
          caddr: cCa >= 0 ? nz(r[cCa]) : '',
          czip: (cZip >= 0 && !isIeulLog && zipOk(r[cZip])) ? dig(r[cZip]) : '',
          leadId: cId != null && cId >= 0 ? nz(r[cId]) : ''
        });
      });
      break;
    }
  });

  // ③直近メール解析(再取込なし)
  try {
    collectIeulLeads_(ss).leads.forEach(function(L){
      if (L.error) return;
      add(L.tel, { src: 'イエウール直近メール', conf: 'MAIL', name: nz(L.name), furi: nz(L.furi), caddr: nz(L.clientAddr), czip: '', leadId: nz(L.leadId) });
    });
  } catch (e0) {}
  try {
    collectOuchiKurabelLeads_(ss).leads.forEach(function(L){
      if (L.error) return;
      add(L.tel, { src: 'おうちクラベル直近メール', conf: 'MAIL', name: nz(L.name), furi: nz(L.furi), caddr: nz(L.live), czip: '', leadId: nz(L.leadId) });
    });
  } catch (e1) {}

  // ============ 01の突合 ============
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var lastCol = sh1.getLastColumn();
  var header = sh1.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(function(h){ return nz(h); });
  var cFu1 = header.indexOf('フリガナ') + 1, cZip1 = header.indexOf('依頼者郵便番号') + 1, cCa1 = header.indexOf('依頼者住所') + 1;
  if (!(cFu1 && cZip1 && cCa1)) throw new Error('[中止] 01の新3列が見つかりません');
  var d1 = sh1.getRange(2, 1, sh1.getLastRow() - 1, lastCol).getDisplayValues();

  var rows = [], counts = { A_UPDATE: 0, B_ALREADY_FILLED: 0, C_NO_SOURCE: 0, D_CONFLICT: 0, E_WEAK_MATCH: 0, F_MANUAL: 0, G_SKIP_MEDIA: 0, H_TEST: 0 };
  var emptyStats = { furi: 0, zip: 0, caddr: 0 }, total01 = 0;
  var byMedia = {};

  d1.forEach(function(r, i){
    var name = nz(r[COL.customerName - 1]);
    if (!name) return;
    total01++;
    var media = nz(r[COL.media - 1]);
    var telRaw = nz(r[COL.phone - 1]);
    var key10 = last10(dig(telRaw));
    var rid = nz(r[COL.reactionId - 1]);
    var addr = nz(r[COL.address - 1]);
    var curFu = nz(r[cFu1 - 1]), curZip = nz(r[cZip1 - 1]), curCa = nz(r[cCa1 - 1]);
    if (!curFu) emptyStats.furi++;
    if (!curZip) emptyStats.zip++;
    if (!curCa) emptyStats.caddr++;

    // AKメモ(同一行)からの候補
    var memo = nz(r[36]);   // AK=37列
    var memoFu = (memo.match(/フリガナ=([^\/]+)/) || ['', ''])[1].trim();
    var memoCa = (memo.match(/依頼者住所=([^\/]+)/) || ['', ''])[1].trim();
    var memoZipRaw = (memo.match(/依頼者郵便番号=([^\/]+)/) || ['', ''])[1].trim();
    var memoZip = zipOk(memoZipRaw) ? dig(memoZipRaw) : '';

    var srcs = (key10.length >= 9 ? (byPhone[key10] || []) : []).slice();
    if (memoFu || memoCa || memoZip) srcs.unshift({ src: '01のAK取込メモ(同一行)', conf: 'HIGH', name: name, furi: memoFu, caddr: memoCa, czip: memoZip, leadId: rid });

    // 候補統合(フィールド別・不一致検出・名前正当性)
    var cand = { furi: {}, caddr: {}, czip: {} }, srcNames = [], keyKinds = {}, confBest = '', nameMismatch = false;
    srcs.forEach(function(sr){
      if (sr.name && name && sr.name.replace(/[\s　]/g, '').slice(0, 2) !== name.replace(/[\s　]/g, '').slice(0, 2)) { nameMismatch = true; return; }
      var idHit = sr.leadId && rid && sr.leadId === rid;
      var conf = (sr.src.indexOf('ログ:') === 0 || sr.src.indexOf('AK取込メモ') >= 0) ? 'HIGH' : (idHit ? 'HIGH' : 'MEDIUM');
      if (!curFu && sr.furi) cand.furi[sr.furi] = conf;
      if (!curCa && sr.caddr) cand.caddr[sr.caddr] = conf;
      if (!curZip && sr.czip) cand.czip[sr.czip] = conf;
      if (sr.furi || sr.caddr || sr.czip){ srcNames.push(sr.src); keyKinds[idHit ? '電話+反響ID' : (sr.src.indexOf('AK') >= 0 ? '同一行メモ' : '電話+ログ由来')] = 1; }
      if (conf === 'HIGH') confBest = 'HIGH'; else if (!confBest) confBest = 'MEDIUM';
    });
    var pick = function(obj){ var ks = Object.keys(obj); return { v: ks[0] || '', n: ks.length, conf: ks.length ? obj[ks[0]] : '' }; };
    var pFu = pick(cand.furi), pCa = pick(cand.caddr), pZip = pick(cand.czip);
    // 106-6235最終ガード
    if (pZip.v && !zipOk(pZip.v)){ pZip = { v: '', n: 0, conf: '' }; }

    var judge, reason = '', manual = '';
    var allFilled = curFu && curZip && curCa;
    var anyCand = pFu.v || pCa.v || pZip.v;
    var conflict = pFu.n > 1 || pCa.n > 1 || pZip.n > 1;
    if (/テスト/.test(name)){ judge = 'H_TEST'; reason = 'テスト行'; }
    else if (allFilled){ judge = 'B_ALREADY_FILLED'; reason = '3列とも既に値あり(上書きしない)'; }
    else if (nameMismatch && anyCand){ judge = 'F_MANUAL'; manual = '同一電話だがソースの顧客名が不一致'; }
    else if (conflict){ judge = 'D_CONFLICT'; manual = '複数ソースで値が不一致: ' + [pFu.n > 1 ? 'フリガナ' + pFu.n + '種' : '', pCa.n > 1 ? '依頼者住所' + pCa.n + '種' : '', pZip.n > 1 ? '郵便番号' + pZip.n + '種' : ''].filter(String).join('/'); }
    else if (anyCand){ judge = 'A_UPDATE'; reason = '空欄のみ補完(' + [pFu.v ? 'フリガナ' : '', pZip.v ? '郵便番号' : '', pCa.v ? '依頼者住所' : ''].filter(String).join('+') + ')'; }
    else if (['電話', '来店', '紹介', 'その他'].indexOf(media) >= 0){ judge = 'G_SKIP_MEDIA'; reason = '媒体仕様上ログ/メールに補完元がない'; }
    else { judge = 'C_NO_SOURCE'; reason = '補完元なし(ログ/メール/メモに該当データなし)'; }
    counts[judge]++;
    if (judge === 'A_UPDATE'){ var bm = (byMedia[media] = byMedia[media] || { f: 0, z: 0, c: 0, n: 0 }); bm.n++; if (pFu.v) bm.f++; if (pZip.v) bm.z++; if (pCa.v) bm.c++; }
    rows.push([i + 2, media, name, telRaw, rid, addr.slice(0, 32), curFu, pFu.v, curZip, pZip.v, curCa, pCa.v,
      srcNames.filter(function(x, xi){ return srcNames.indexOf(x) === xi; }).join('/').slice(0, 60), Object.keys(keyKinds).join('/'),
      judge === 'A_UPDATE' ? (confBest || 'MEDIUM') : '', judge, reason, manual]);
  });

  // ============ 出力 ============
  var out = ss.insertSheet(outName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['既存行 新3列一括補修プレビュー(読み取り専用・01未変更)', '生成: ' + stamp]]);
  w([['01全体', total01 + '件', '空欄状況', 'フリガナ' + emptyStats.furi + '/郵便番号' + emptyStats.zip + '/依頼者住所' + emptyStats.caddr, '補完元ログ', logSheets + 'シート+直近メール2媒体+AKメモ']]);
  w([['判定内訳', Object.keys(counts).map(function(k){ return k + ':' + counts[k]; }).join(' / ')]]);
  w([['媒体別A_UPDATE', Object.keys(byMedia).map(function(m){ var b = byMedia[m]; return m + ':' + b.n + '件(フ' + b.f + '/〒' + b.z + '/住' + b.c + ')'; }).join(' / ') || '(なし)']]);
  w([['ガード', '既存値は上書きしない(空欄のみ)・イエウール郵便番号は補完しない・〒106-6235は全ソースで破棄・F列不触・顧客名/住所だけの一致は候補外(LOWはA_UPDATEにしない)']]);
  w([['']]);
  w([['01行番号', '媒体', '顧客名', '電話番号', '反響ID/管理番号', '査定対象物件住所', '現在フリガナ', '補完候補フリガナ', '現在依頼者郵便番号', '補完候補依頼者郵便番号', '現在依頼者住所', '補完候補依頼者住所', '補完元', '一致キー', '信頼度', '判定', '除外理由', '手動判断理由']]);
  if (rows.length){
    var order = { A_UPDATE: 0, D_CONFLICT: 1, F_MANUAL: 2, B_ALREADY_FILLED: 3, C_NO_SOURCE: 4, G_SKIP_MEDIA: 5, H_TEST: 6, E_WEAK_MATCH: 7 };
    rows.sort(function(a, b){ return (order[a[15]] != null ? order[a[15]] : 9) - (order[b[15]] != null ? order[b[15]] : 9); });
    out.getRange(p, 4, rows.length, 1).setNumberFormat('@');
    out.getRange(p, 9, rows.length, 2).setNumberFormat('@');
    w(rows);
  }
  try { out.setFrozenRows(7); out.setColumnWidth(8, 160); out.setColumnWidth(12, 200); out.setColumnWidth(13, 200); } catch (e) {}
  ss.toast('補修プレビュー完了: A補完可' + counts.A_UPDATE + '/既値' + counts.B_ALREADY_FILLED + '/元なし' + counts.C_NO_SOURCE + '/競合' + counts.D_CONFLICT, '新3列補修', 10);
  return { sheet: outName, counts: counts, empty: emptyStats, total: total01 };
}
