/* ============================================================
 * inconsistency_preview.js — 01矛盾清掃プレビュー（2026-07-06 新設・読み取り専用）
 *
 * 【対象4分類】※実行時に01を再診断（件数が想定15件から増えていればシートに明記）
 *   A. J通電状況×K通電分類の不一致
 *   B. 停止系N(連絡不要/対応終了/売却済み/媒介取得済み/キャンセル/追客停止)なのにP次回対応日あり
 *   C. T=完了なのにBC(02表示対象)=表示対象
 *   D. AX(代表フラグ)=重複なのにBC=表示対象
 *
 * 【補修案のルール】
 *   A: 06ログに接触記録(架電・通電/査定書送付/訪問査定/売却相談/アポ/会話)があれば
 *      J=通電済み・K=通電済み を推奨。なければ K=未通電 とし、Jは06に架電・不通記録が
 *      あれば「不通」・なければ「未架電」を推奨。
 *      ※01のNが接触を示す(架電・通電/査定書送付済み/売却相談等)のに06に記録が無い行は
 *        「手動判断」に回す（01と06の矛盾のため自動判定しない）
 *   B: N(停止系)を正としてP=空/Q=空/T=完了 を推奨。Sは同じNを持つ他の完了行の最頻値を参考提示
 *   C: T=完了を正として BC=非表示候補 を推奨
 *   D: AX=重複を正として BC=非表示候補 を推奨
 *
 * 【読み取り専用】書き込みは『99_01矛盾清掃プレビュー_日時』のみ。01/06への書込なし。
 * ========================================================== */

function previewInconsistencyFix_20260706(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var sh6 = ss.getSheetByName(SHEET_LOG);
  if (!sh1 || !sh6) throw new Error('[中止] 01または06が見つかりません');

  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var outName = '99_01矛盾清掃プレビュー_' + stamp;
  if (ss.getSheetByName(outName)) throw new Error('[中止] 同名シートが既に存在: ' + outName);

  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var STOP = ['連絡不要', '対応終了', '売却済み', '媒介取得済み', 'キャンセル', '追客停止'];
  var CONTACT_RE = /架電・通電|査定書送付|訪問査定|売却相談|アポ|会話/;
  var NOANSWER_RE = /架電・不通/;
  var N_CONTACT_RE = /架電・通電|査定書送付済み|売却相談|訪問査定予定|媒介取得済み|売却済み/;

  // ---- 06ログを顧客選択名(完全キー)ごとに集約 ----
  var last6 = sh6.getLastRow();
  var d6 = last6 >= 2 ? sh6.getRange(2, 1, last6 - 1, 15).getValues() : [];
  var ev = {};   // key -> { contact:[], noans:[], other:[] }
  d6.forEach(function(r){
    var key = nz(r[14]);                                  // O列=顧客選択名
    var act = nz(r[5]) + '/' + nz(r[6]) + '/' + nz(r[12]); // アクション/結果/更新後ステータス
    var dt = nz(r[0]);
    if (!key) return;
    var e = (ev[key] = ev[key] || { contact: [], noans: [], all: 0 });
    e.all++;
    if (CONTACT_RE.test(act)) e.contact.push(dt.split(' ')[0] + ' ' + nz(r[5]));
    else if (NOANSWER_RE.test(act)) e.noans.push(dt.split(' ')[0] + ' ' + nz(r[5]));
  });

  // ---- 01を再診断 ----
  var last1 = sh1.getLastRow();
  var lastCol1 = sh1.getLastColumn();
  var headers = sh1.getRange(1, 1, 1, lastCol1).getValues()[0].map(nz);
  var cRep = headers.indexOf('代表フラグ') + 1, cDisp = headers.indexOf('02表示対象') + 1;
  var d1 = sh1.getRange(2, 1, last1 - 1, lastCol1).getValues();
  var fd = function(v){ var d = toDateTime_(v); return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : nz(v); };

  // Sの参考値: 完了行のNごとの最頻S
  var sFreq = {};
  d1.forEach(function(r){
    var N = nz(r[COL.currentStatus - 1]), T = nz(r[COL.actionState - 1]), S = nz(r[COL.execType - 1]);
    if (T === '完了' && S){ (sFreq[N] = sFreq[N] || {})[S] = (sFreq[N][S] || 0) + 1; }
  });
  var sTypical = function(N){
    var m = sFreq[N] || {};
    var best = '', cnt = 0;
    Object.keys(m).forEach(function(k){ if (m[k] > cnt){ best = k; cnt = m[k]; } });
    return best;
  };

  var rows = [];   // [分類, 行, 顧客名, 現在値, 06根拠, 推奨補修(セル=値), 自動/手動, 備考]
  var counts = { A: 0, B: 0, C: 0, D: 0, auto: 0, manual: 0 };

  d1.forEach(function(r, i){
    var row = i + 2;
    var name = nz(r[COL.customerName - 1]);
    if (!name) return;
    var key = nz(r[COL.customerKey - 1]);
    var J = nz(r[COL.callStatus - 1]), K = nz(r[COL.callClass - 1]), N = nz(r[COL.currentStatus - 1]);
    var P = fd(r[COL.nextActionDate - 1]), Q = nz(r[COL.nextActionContent - 1]), S = nz(r[COL.execType - 1]), T = nz(r[COL.actionState - 1]);
    var AX = cRep ? nz(r[cRep - 1]) : '', BC = cDisp ? nz(r[cDisp - 1]) : '';
    var cur = 'J=' + J + '/K=' + K + '/N=' + N + '/P=' + (P || '-') + '/Q=' + Q.slice(0, 16) + '/S=' + S + '/T=' + T + '/AX=' + AX + '/BC=' + BC;
    var e = ev[key] || { contact: [], noans: [], all: 0 };

    // A: J/K不一致
    if (J && K){
      var okPairs = ['未架電/未通電', '不通/未通電', '通電済み/通電済み', '連絡不要/未通電', '未通電/未通電', 'メール希望/メール希望', '連絡不要/停止'];
      if (okPairs.indexOf(J + '/' + K) < 0){
        counts.A++;
        var basis6 = e.contact.length ? ('接触記録あり: ' + e.contact.slice(-2).join('・') + '(計' + e.contact.length + '件)')
          : (e.noans.length ? ('接触記録なし・不通記録' + e.noans.length + '件') : '接触・不通とも記録なし(ログ' + e.all + '件)');
        if (e.contact.length){
          rows.push(['A:J/K不一致', row, name, cur, basis6, 'J' + row + '=通電済み, K' + row + '=通電済み', '自動補修OK', '']);
          counts.auto++;
        } else if (N_CONTACT_RE.test(N)){
          rows.push(['A:J/K不一致', row, name, cur, basis6, '(提示保留)', '手動判断', '01のN(' + N + ')は接触を示すが06に接触記録なし=01と06が矛盾']);
          counts.manual++;
        } else {
          var jFix = e.noans.length ? '不通' : '未架電';
          rows.push(['A:J/K不一致', row, name, cur, basis6, 'J' + row + '=' + jFix + ', K' + row + '=未通電', '自動補修OK', '']);
          counts.auto++;
        }
      }
    }
    // B: 停止系NなのにPあり
    if (STOP.indexOf(N) >= 0 && P){
      counts.B++;
      var sRef = sTypical(N);
      rows.push(['B:停止系なのにP有', row, name, cur, '06最終記録: ' + (e.contact.concat(e.noans).slice(-1)[0] || '記録なし'),
        'P' + row + '=空, Q' + row + '=空, T' + row + '=完了' + (sRef ? ', S' + row + '=' + sRef + '(同N完了行の最頻値・参考)' : '(Sは現状維持)'),
        '自動補修OK', 'N=' + N + 'を正とする']);
      counts.auto++;
    }
    // C: T=完了なのにBC=表示対象
    if (T === '完了' && BC === '表示対象'){
      counts.C++;
      rows.push(['C:完了なのに表示対象', row, name, cur, '-', 'BC' + row + '=非表示候補', '自動補修OK', 'T=完了を正とする']);
      counts.auto++;
    }
    // D: AX=重複なのにBC=表示対象
    if (AX === '重複' && BC === '表示対象'){
      counts.D++;
      rows.push(['D:重複なのに表示対象', row, name, cur, '-', 'BC' + row + '=非表示候補', '自動補修OK', 'AX=重複を正とする']);
      counts.auto++;
    }
  });

  var total = counts.A + counts.B + counts.C + counts.D;

  // ---- 出力 ----
  var out = ss.insertSheet(outName);
  var lr = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(lr, 1, nn.length, wd).setValues(nn); lr += nn.length; };
  w([['01矛盾清掃プレビュー（読み取り専用・01/06は未変更・補修は未実行）', '生成: ' + stamp]]);
  w([['検出合計', total + '件(想定15件' + (total === 15 ? '・一致' : '・⚠不一致') + ')', 'A:J/K不一致', counts.A, 'B:停止系P有', counts.B, 'C:完了表示', counts.C, 'D:重複表示', counts.D]]);
  w([['自動補修OK', counts.auto, '手動判断', counts.manual]]);
  w([['']]);
  w([['分類', '行', '顧客名', '現在値', '06ログ根拠', '推奨補修(セル=値)', '自動/手動', '備考']]);
  w(rows.length ? rows : [['(検出なし)']]);
  try { out.getRange(5, 1, 1, 8).setFontWeight('bold'); } catch (e) {}

  ss.toast('矛盾清掃プレビュー完了: ' + total + '件(自動' + counts.auto + '/手動' + counts.manual + ') → ' + outName, '矛盾清掃プレビュー', 8);
  return outName;
}
