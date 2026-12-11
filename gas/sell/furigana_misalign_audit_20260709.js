/* ============================================================
 * furigana_misalign_audit_20260709.js — 01フリガナ行ズレ監査（2026-07-09・読み取り専用）
 *
 * 発見された問題: 01のフリガナ列に「別人のフリガナ」が入っている行が複数
 * (例: 荻野浩一の行に「タナカ ミサコ」)。過去の補完バッチの行照合ズレの疑い。
 *
 * 本ランナーは読み取り専用で全行を監査:
 *   1. 取込ログ群から 電話下10桁→正フリガナ 対応表を再構築(leFuriganaMapFromLogs_流用)
 *   2. 01全行の現フリガナと突合し判定:
 *      - MATCH        : ログの正フリガナと一致(正しい)
 *      - MISALIGN     : ログの正フリガナと不一致=行ズレ疑い(修正案=ログ値)
 *      - DOUBLE       : 二重表記(まつおさなえ まつおさなえ 等。修正案=前半)
 *      - KANJI        : フリガナ欄に漢字混入(修正案=ログ値 or 空欄化)
 *      - FILL         : 現空欄・ログに正値あり(補完候補)
 *      - NO_LOG       : ログ対応なしで検証不能(現値は保持)
 *      - EMPTY_NO_LOG : 空欄・ログもなし
 *   3. おまけ: 顧客名の二重表記・電話が"0"/10桁未満の行も列挙(データ品質)
 * 【書込】99監査シート1枚のみ。01/02/03/06/11/13・連絡先・トリガー不触。
 * ========================================================== */

function runFuriganaMisalignAudit_20260709(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var outName = '99_フリガナ行ズレ監査_' + stamp;
  if (ss.getSheetByName(outName)) throw new Error('[中止] 同名シートあり: ' + outName);
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  // カタカナ→ひらがな・空白/長音無視の比較用正規化
  var norm = function(s){
    return nz(s).replace(/[ァ-ヶ]/g, function(ch){ return String.fromCharCode(ch.charCodeAt(0) - 0x60); })
      .replace(/[\s　ー・]/g, '');
  };
  var hasKanji = function(s){ return /[一-鿿]/.test(s); };
  // 「X X」型の二重表記(空白区切りで前半=後半)
  var splitDouble = function(s){
    var t = nz(s).replace(/　/g, ' ');
    var parts = t.split(/\s+/).filter(function(x){ return x; });
    if (parts.length >= 2 && parts.length % 2 === 0){
      var half = parts.length / 2;
      var a = parts.slice(0, half).join(' '), b = parts.slice(half).join(' ');
      if (a === b) return a;
    }
    return null;
  };

  var sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1) throw new Error('[中止] 01が見つかりません');
  var lastCol = sh1.getLastColumn();
  var header = sh1.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(nz);
  var cFu = header.indexOf(LE_OPT_COLS.furigana) + 1;
  if (!cFu) throw new Error('[中止] 01にフリガナ列がありません');

  var logMap = leFuriganaMapFromLogs_(ss);   // 電話下10桁 → {furigana, src}

  var lastRow = sh1.getLastRow();
  var data = sh1.getRange(2, 1, lastRow - 1, Math.max(32, cFu)).getDisplayValues();

  var rows = [], counts = { MATCH:0, MISALIGN:0, DOUBLE:0, KANJI:0, FILL:0, NO_LOG:0, EMPTY_NO_LOG:0 };
  var nameDouble = [], phoneBad = [];
  data.forEach(function(r, i){
    var row = i + 2;
    var name = nz(r[COL.customerName - 1]);
    if (!name) return;
    var telRaw = nz(r[COL.phone - 1]);
    var tel = telRaw.replace(/[^0-9]/g, '');
    var fu = nz(r[cFu - 1]);
    var hit = tel.length >= 10 ? logMap[tel.slice(-10)] : null;
    var logFu = hit ? hit.furigana : '';
    var src = hit ? hit.src : '';

    // データ品質(おまけ)
    var nd = splitDouble(name);
    if (nd) nameDouble.push(['行' + row, name, '修正案: ' + nd, '※顧客名はAF完全キーの一部→修正は影響調査後に別承認']);
    if (telRaw !== '' && tel.length < 10) phoneBad.push(['行' + row, name, '電話=「' + telRaw + '」', '10桁未満・架電不可']);

    // フリガナ判定
    var judge, fix = '', reason = '';
    var dd = splitDouble(fu);
    if (!fu){
      if (logFu){ judge = 'FILL'; fix = logFu; reason = '空欄・ログに正値あり(' + src + ')'; }
      else { judge = 'EMPTY_NO_LOG'; reason = '空欄・ログ対応なし'; }
    } else if (dd){
      judge = 'DOUBLE'; fix = (logFu && norm(logFu) !== norm(dd)) ? logFu : dd;
      reason = '二重表記' + (logFu ? '(ログ=' + logFu + ')' : '');
    } else if (hasKanji(fu)){
      judge = 'KANJI'; fix = logFu || '';
      reason = 'フリガナ欄に漢字混入' + (logFu ? '(ログ正値で置換可)' : '(ログなし→空欄化を提案)');
    } else if (logFu){
      if (norm(fu) === norm(logFu)){ judge = 'MATCH'; }
      else { judge = 'MISALIGN'; fix = logFu; reason = '現値「' + fu + '」≠ログ正値「' + logFu + '」(' + src + ')=行ズレ疑い'; }
    } else {
      judge = 'NO_LOG'; reason = 'ログ対応なし・検証不能(現値保持)';
    }
    counts[judge]++;
    if (judge !== 'MATCH' && judge !== 'EMPTY_NO_LOG' && judge !== 'NO_LOG'){
      rows.push(['行' + row, name, telRaw, fu, logFu, src, judge, fix, reason]);
    }
  });

  // ---- 監査シート出力 ----
  var out = ss.insertSheet(outName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['01フリガナ行ズレ監査(読み取り専用)', '生成: ' + stamp, '対象' + data.length + '行', 'ログ対応表' + Object.keys(logMap).length + '件']]);
  w([['判定内訳', 'MATCH(正常)' + counts.MATCH, '行ズレ疑い' + counts.MISALIGN, '二重表記' + counts.DOUBLE, '漢字混入' + counts.KANJI, '補完候補' + counts.FILL, '検証不能' + counts.NO_LOG, '空欄(ログ無)' + counts.EMPTY_NO_LOG]]);
  w([['']]);
  w([['■ 要修正候補(' + rows.length + '件) — 本修正は別承認(runFuriganaMisalignFix_20260709)']]);
  w([['01行', '顧客名', '電話', '現フリガナ', 'ログ正フリガナ', 'ログ出典', '判定', '修正案', '理由']]);
  if (rows.length) w(rows); else w([['(なし)']]);
  w([['']]);
  w([['■ 顧客名の二重表記(' + nameDouble.length + '件) — 名前はAFキーの一部のため本ランナーでは触らない']]);
  if (nameDouble.length) w(nameDouble); else w([['(なし)']]);
  w([['']]);
  w([['■ 電話番号の不正値(' + phoneBad.length + '件) — 修正は別承認']]);
  if (phoneBad.length) w(phoneBad); else w([['(なし)']]);
  out.getRange(1, 1, 2, 8).setFontWeight('bold');
  try { out.setColumnWidth(2, 130); out.setColumnWidth(4, 170); out.setColumnWidth(5, 170); out.setColumnWidth(9, 320); out.setFrozenRows(2); } catch (e) {}
  ss.toast('フリガナ監査: 要修正候補' + rows.length + '件(行ズレ' + counts.MISALIGN + '/二重' + counts.DOUBLE + '/漢字' + counts.KANJI + '/補完' + counts.FILL + ')', 'フリガナ監査', 10);
  return { candidates: rows.length, counts: counts, sheet: outName };
}

/* ============================================================
 * 本修正(承認後に実行): 最新の監査シートの修正案を01フリガナ列にだけ適用
 *   - 対象判定: MISALIGN / DOUBLE / KANJI / FILL のうち修正案が入っている行
 *     (KANJIで修正案空欄=空欄化も適用)
 *   - 01はフリガナ列(1セル単位)のみ書換。名前/電話/その他は一切触らない
 *   - 実行前に01をcopyToバックアップ。書込後throwしない
 * ========================================================== */
function runFuriganaMisalignFix_20260709(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var nz = function(v){ return String(v == null ? '' : v).trim(); };

  // 最新の監査シートを特定
  var audits = ss.getSheets().map(function(s){ return s.getName(); }).filter(function(n){ return n.indexOf('99_フリガナ行ズレ監査_') === 0; }).sort();
  if (!audits.length) throw new Error('[中止] 監査シートがありません。先にrunFuriganaMisalignAudit_20260709を実行してください');
  var aud = ss.getSheetByName(audits[audits.length - 1]);

  var bkName = '99_01フリガナ修正前バックアップ_' + stamp;
  var resName = '99_フリガナ修正結果_' + stamp;
  [bkName, resName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートあり(無変更)'); });

  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var lastCol = sh1.getLastColumn();
  var header = sh1.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(nz);
  var cFu = header.indexOf(LE_OPT_COLS.furigana) + 1;
  if (!cFu) throw new Error('[中止] 01にフリガナ列がありません');

  // 監査シートから候補行を読む(ヘッダー「01行」を探す)
  var aData = aud.getRange(1, 1, aud.getLastRow(), 9).getDisplayValues();
  var hIdx = -1;
  for (var i = 0; i < aData.length; i++){ if (nz(aData[i][0]) === '01行' && nz(aData[i][6]) === '判定'){ hIdx = i; break; } }
  if (hIdx < 0) throw new Error('[中止] 監査シートの形式が想定外');
  var APPLY = { MISALIGN:1, DOUBLE:1, KANJI:1, FILL:1 };
  var jobs = [];
  for (var j = hIdx + 1; j < aData.length; j++){
    var a = aData[j];
    var rowLabel = nz(a[0]);
    if (rowLabel.indexOf('行') !== 0) break;   // セクション終わり
    var judge = nz(a[6]);
    if (!APPLY[judge]) continue;
    jobs.push({ row: parseInt(rowLabel.replace('行', ''), 10), name: nz(a[1]), cur: nz(a[3]), fix: nz(a[7]), judge: judge });
  }
  if (!jobs.length) throw new Error('[中止] 適用対象0件(無変更)');

  // バックアップ(ここまで無変更・以降throwしない)
  try { var bk = sh1.copyTo(ss); bk.setName(bkName); try { bk.hideSheet(); } catch (e) {} }
  catch (e1){ throw new Error('[中止] 01バックアップ失敗: ' + e1.message + '(無変更)'); }

  var ok = 0, skip = 0, results = [];
  jobs.forEach(function(t){
    try {
      var cell = sh1.getRange(t.row, cFu);
      var cur = nz(cell.getDisplayValue());
      if (cur !== t.cur){ skip++; results.push(['行' + t.row, t.name, 'スキップ', '現値が監査時と不一致(「' + cur + '」)—手動確認を']); return; }
      cell.setValue(t.fix);   // KANJIでfix空欄なら空欄化
      ok++; results.push(['行' + t.row, t.name, 'OK(' + t.judge + ')', '「' + t.cur + '」→「' + t.fix + '」']);
    } catch (e2){ skip++; results.push(['行' + t.row, t.name, 'エラー', String(e2 && e2.message).slice(0, 60)]); }
  });
  SpreadsheetApp.flush();

  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['01フリガナ修正 結果', '生成: ' + stamp, '成功' + ok + '/スキップ' + skip + '/対象' + jobs.length, '判定', skip === 0 ? 'OK' : '要確認']]);
  w([['変更範囲', 'フリガナ列(' + cFu + '列目)の該当セルのみ。名前/電話/AFキー不触', 'バックアップ', bkName]]);
  w([['監査シート', aud.getName(), '※Google連絡先側の修正は別途(承認後)', '']]);
  w([['']]);
  w([['行', '顧客名', '結果', '内容']]);
  w(results);
  out.getRange(1, 1, 1, 5).setFontWeight('bold');
  try { out.setColumnWidth(4, 380); } catch (e3) {}
  ss.toast('フリガナ修正: 成功' + ok + '/スキップ' + skip, 'フリガナ修正', 10);
  return { ok: ok, skip: skip, backup: bkName, sheet: resName };
}
