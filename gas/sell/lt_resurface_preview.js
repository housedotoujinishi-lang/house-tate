/* ============================================================
 * lt_resurface_preview.js — 長期追客 月次再浮上プレビュー（2026-07-06 新設・読み取り専用）
 *
 * 【目的】長期追客中の顧客の段階管理(1回目SMS→2回目架電→3回目停止候補→半年)を
 *   Q文言ベースで判定できるか検証し、再浮上時の推奨更新案を一覧化する。
 *   01への書き込みなし。出力は『99_長期追客月次再浮上プレビュー_日時』のみ。
 *
 * 【段階判定(Q文言・新列なし)】
 *   Qが「長期追客1回目〜」→1回目済み(次=2回目) / 「長期追客2回目〜」→2回目済み(次=3回目)
 *   「長期追客3回目〜」→3回目済み(次=停止候補・手動) / 「半年追客〜」→半年運用中
 *   「長期未対応整理・状況確認」「状況確認」(移行直後)→未実施(次=1回目)
 *   上記以外のQ→手動判断(03アクション等で上書きされた行)
 *   ※受付から180日超の行は段階に関わらず「半年追客」を優先提案
 * ========================================================== */

function previewLongtermResurface_20260706(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1) throw new Error('[中止] 01が見つかりません');
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var stamp = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var outName = '99_長期追客月次再浮上プレビュー_' + stamp;
  if (ss.getSheetByName(outName)) throw new Error('[中止] 同名シートが既に存在: ' + outName);

  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var fd = function(d){ return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : ''; };
  var lastCol = sh1.getLastColumn();
  var headers = sh1.getRange(1, 1, 1, lastCol).getValues()[0].map(nz);
  var cRep = headers.indexOf('代表フラグ');
  var data = sh1.getRange(2, 1, sh1.getLastRow() - 1, lastCol).getValues();
  var disp = sh1.getRange(2, 1, sh1.getLastRow() - 1, lastCol).getDisplayValues();

  var rows = [];
  var cnt = { total: 0, due: 0, spread: 0, future: 0, s0: 0, s1: 0, s2: 0, s3: 0, half: 0, manual: 0, autoOk: 0 };
  data.forEach(function(r, i){
    var N = nz(r[COL.currentStatus - 1]), T = nz(r[COL.actionState - 1]);
    if (N !== '長期追客' || T !== '長期追客中') return;
    if (cRep >= 0 && nz(r[cRep]) === '重複') return;
    var row = i + 2;
    var d = disp[i];
    var name = nz(r[COL.customerName - 1]);
    var Q = nz(r[COL.nextActionContent - 1]);
    var P = toDateTime_(r[COL.nextActionDate - 1]);
    var PS = nz(d[COL.nextActionDate - 1]);
    var recv = toDateTime_(r[COL.receiveDate - 1]);
    var elapsed = recv ? Math.floor((today.getTime() - recv.getTime()) / 86400000) : null;
    cnt.total++;
    var due = P && P.getTime() <= today.getTime();
    if (due) cnt.due++;
    if (PS >= '2026/08/05' && PS <= '2026/08/09') cnt.spread++;
    else if (P && P.getTime() > today.getTime()) cnt.future++;

    // 段階判定
    var stage = '', nextAct = '', nextQ = '', auto = '自動更新OK', manualWhy = '';
    if (/^長期追客1回目/.test(Q)){ stage = '1回目済み'; cnt.s1++; nextAct = '再架電'; nextQ = '長期追客2回目・再架電'; }
    else if (/^長期追客2回目/.test(Q)){ stage = '2回目済み'; cnt.s2++; nextAct = '最終確認架電'; nextQ = '長期追客3回目・反応なければ追客停止候補'; }
    else if (/^長期追客3回目/.test(Q)){ stage = '3回目済み'; cnt.s3++; nextAct = '追客停止 or 半年追客へ(人間判断)'; nextQ = '(手動判断)'; auto = '手動判断'; manualWhy = '3回目実施済み→停止/継続はボス判断'; }
    else if (/^半年追客/.test(Q)){ stage = '半年運用中'; cnt.half++; nextAct = '相場変動連絡/売却意向確認'; nextQ = '半年追客・相場変動/売却意向確認'; }
    else if (Q === '長期未対応整理・状況確認' || Q === '状況確認'){ stage = '未実施(0回)'; cnt.s0++; nextAct = 'SMS/メールで状況確認'; nextQ = '長期追客1回目・SMS/メールで状況確認'; }
    else { stage = '判定不可(Q=' + Q.slice(0, 14) + ')'; auto = '手動判断'; manualWhy = 'Qが既定パターン外(03操作等で上書き)'; cnt.manual++; }
    // 半年優先提案(受付180日超)
    if (auto === '自動更新OK' && elapsed != null && elapsed >= 180 && stage !== '半年運用中'){
      nextAct = '半年追客へ(相場変動/売却意向確認)'; nextQ = '半年追客・相場変動/売却意向確認';
      manualWhy = '受付から' + elapsed + '日経過のため半年運用を提案';
    }
    if (auto === '自動更新OK') cnt.autoOk++;

    rows.push([row, name, nz(d[COL.phone - 1]), nz(r[COL.address - 1]).slice(0, 20), nz(r[COL.staff - 1]),
      PS, Q.slice(0, 24), T, stage, nextAct, nextQ, due ? '(実行日)+30日' : '現P(' + PS + ')到来時に+30日', auto, manualWhy]);
  });

  var out = ss.insertSheet(outName);
  var lr = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(lr, 1, nn.length, wd).setValues(nn); lr += nn.length; };
  w([['長期追客 月次再浮上プレビュー(読み取り専用・01未変更・本実行とトリガー化は別承認)', '生成: ' + stamp]]);
  w([['長期追客中(重複除く)', cnt.total, 'P到来(今日以前)', cnt.due, '8/5〜8/9分散待ち', cnt.spread, 'その他未来P', cnt.future]]);
  w([['段階: 未実施', cnt.s0, '1回目済み', cnt.s1, '2回目済み', cnt.s2, '3回目済み', cnt.s3, '半年', cnt.half]]);
  w([['自動更新OK', cnt.autoOk, '手動判断', cnt.total - cnt.autoOk, '判定不可(Q既定外)', cnt.manual]]);
  w([['設計結論', '段階はQ先頭文言(長期追客N回目/半年追客)で判定可能=**新列なしで運用可**。リスク: 03でアクション登録するとQが上書きされ段階が消える(→判定不可=手動判断に落ちるだけで壊れない)。より堅くするなら01のAL以降に「長期追客段階」列を追加する案もあるが現状は不要と判断']]);
  w([['12ルール整合', '12_見送り・長期追客ルールの「長期追客=P機構で再浮上」と一致。段階Q文言は12に追記推奨(運用メモ)']]);
  w([['本実行時の変更対象', 'P到来行のみ: Q=次段階文言 / P=実行日+30日 の2列のみ(M/N/T/S/BC不変)。月1回の手動実行を想定(トリガー化は誤発火・二重実行リスクがあるため当面手動を推奨)']]);
  w([['']]);
  w([['行', '顧客名', '電話', '住所', '担当者', '現在P', '現在Q', '現在T', '判定段階', '推奨アクション', '推奨Q', '推奨P', '自動更新可否', '手動判断理由']]);
  if (rows.length) w(rows); else w([['(長期追客中の顧客なし)']]);
  try { out.getRange(9, 1, 1, 14).setFontWeight('bold'); out.setFrozenRows(9); out.getRange(1, 1, 1, 2).setFontWeight('bold'); } catch (e) {}

  ss.toast('月次再浮上プレビュー: 長期追客' + cnt.total + '件(P到来' + cnt.due + '/自動可' + cnt.autoOk + ') → ' + outName, '再浮上プレビュー', 8);
  return outName;
}
