/* ============================================================
 * night_ops_20260706.js — 夜間整備(フェーズA〜D)統合（2026-07-06 新設）
 *
 * A: 06_対応ログ_新着順 ビュー新設（06原本は不触・SORT数式で日時降順表示）
 * B: 重複代表再選定ヘルパー(reselectDuplicateRepresentativeAfterExclusion_)
 *    …重複除外/対象外化バッチが代表を殺した際に生きた非代表へ自動で代表を移す。
 *    ここではプレビュー(dryRun)のみ実行。既存データへの適用は別承認。
 * C: 未対応滞留プレビュー（読み取り診断のみ・補修案の提示まで）
 * D: T=対象外の02表示漏れチェック（読み取りのみ）
 *
 * 【このランナーが書くもの】新規シート(06_対応ログ_新着順/99プレビュー2枚/99結果ログ)のみ。
 * 01/06原本/02/03/07/11の既存値・数式・物理順は一切変更しない。
 * ========================================================== */

var NIGHT_LOG_PREFIX = '99_夜間整備結果_';
var LOG06_VIEW_SHEET = '06_対応ログ_新着順';
var NIGHT_STOP_N = ['連絡不要', '対応終了', '売却済み', '媒介取得済み', 'キャンセル', '追客停止'];

/* ---------- B: 重複代表再選定ヘルパー（コアバッチから呼ばれる再発防止部品） ---------- */

/**
 * 代表が死んだ重複グループの代表を、生きている非代表へ再選定する。
 * @param {Spreadsheet} ss
 * @param {boolean} apply true=実際にAX/AY/BCを書き換える / false=計画のみ返す(dryRun)
 * @return {Object} { groups:[{gid,oldRep,newRep,writes,reason}], changed:件数, hideOnly:件数 }
 * 【書換対象はAX(代表フラグ)/AY(代表顧客キー)/BC(02表示対象)のみ。P/Q/S/T/N/Jは触らない】
 */
function reselectDuplicateRepresentativeAfterExclusion_(ss, apply){
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var res = { groups: [], changed: 0, hideOnly: 0 };
  if (!sh1 || sh1.getLastRow() < 2) return res;
  var lastCol = sh1.getLastColumn();
  var headers = sh1.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  var cGid = headers.indexOf('重複グループID') + 1, cRep = headers.indexOf('代表フラグ') + 1,
      cKey = headers.indexOf('代表顧客キー') + 1, cDisp = headers.indexOf('02表示対象') + 1;
  if (!cGid || !cRep || !cKey || !cDisp) return res;

  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var data = sh1.getRange(2, 1, sh1.getLastRow() - 1, lastCol).getValues();
  var groups = {};
  data.forEach(function(r, i){
    var gid = nz(r[cGid - 1]);
    if (!gid) return;
    var pd = toDateTime_(r[COL.nextActionDate - 1]);
    var od = toDateTime_(r[COL.lastActionDate - 1]);
    var rd = toDateTime_(r[COL.receiveDate - 1]);
    (groups[gid] = groups[gid] || []).push({
      row: i + 2, name: nz(r[COL.customerName - 1]), key: nz(r[COL.customerKey - 1]),
      N: nz(r[COL.currentStatus - 1]), P: pd, T: nz(r[COL.actionState - 1]),
      O: od, recv: rd, AX: nz(r[cRep - 1]), AY: nz(r[cKey - 1]), BC: nz(r[cDisp - 1])
    });
  });

  var repDead = function(m){
    return m.T === '対象外' || m.T === '完了' || NIGHT_STOP_N.indexOf(m.N) >= 0 || m.BC === '非表示候補';
  };
  var alive = function(m){
    if (m.T === '対象外' || m.T === '完了') return false;
    if (NIGHT_STOP_N.indexOf(m.N) >= 0) return false;
    if (!m.name || !m.key) return false;
    var activeT = ['対応待ち', '次回対応待ち', '期限超過', '予定', '長期追客中'].indexOf(m.T) >= 0;
    return !!(m.P || activeT);
  };
  // 優先順位: ①Pあり ②T=対応待ち/次回対応待ち ③最終対応日が新しい ④受付日が新しい ⑤行番号が新しい(大きい)
  var rank = function(a, b){
    var pa = a.P ? 1 : 0, pb = b.P ? 1 : 0;
    if (pa !== pb) return pb - pa;
    var ta = (a.T === '対応待ち' || a.T === '次回対応待ち') ? 1 : 0, tb = (b.T === '対応待ち' || b.T === '次回対応待ち') ? 1 : 0;
    if (ta !== tb) return tb - ta;
    var oa = a.O ? a.O.getTime() : 0, ob = b.O ? b.O.getTime() : 0;
    if (oa !== ob) return ob - oa;
    var ra = a.recv ? a.recv.getTime() : 0, rb = b.recv ? b.recv.getTime() : 0;
    if (ra !== rb) return rb - ra;
    return b.row - a.row;
  };

  Object.keys(groups).forEach(function(gid){
    var mem = groups[gid];
    var reps = mem.filter(function(m){ return m.AX === '代表'; });
    if (reps.length !== 1) return;                       // 代表不在/複数は対象外(手動)
    var rep = reps[0];
    if (!repDead(rep)) return;                           // 代表が生きていれば何もしない
    var cands = mem.filter(function(m){ return m.AX === '重複' && alive(m); });
    if (cands.length === 0){
      // 生きた候補なし: 全行BC=非表示候補(既にそうなら何もしない)。AX/AYは不変。
      var hideWrites = mem.filter(function(m){ return m.BC !== '非表示候補'; })
        .map(function(m){ return { row: m.row, col: cDisp, val: '非表示候補', label: 'BC' + m.row + '=非表示候補' }; });
      if (!hideWrites.length) return;
      res.groups.push({ gid: gid, oldRep: rep.row, newRep: null, reason: '生きた候補なし→全行非表示候補',
        writes: hideWrites.map(function(w){ return w.label; }) });
      if (apply){ hideWrites.forEach(function(w){ sh1.getRange(w.row, w.col).setValue(w.val); }); }
      res.hideOnly++;
      return;
    }
    var newRep = cands.slice().sort(rank)[0];
    var writes = [];
    writes.push({ row: rep.row, col: cRep, val: '重複', label: 'AX' + rep.row + '=重複' });
    writes.push({ row: newRep.row, col: cRep, val: '代表', label: 'AX' + newRep.row + '=代表' });
    writes.push({ row: rep.row, col: cDisp, val: '非表示候補', label: 'BC' + rep.row + '=非表示候補' });
    writes.push({ row: newRep.row, col: cDisp, val: '表示対象', label: 'BC' + newRep.row + '=表示対象' });
    mem.forEach(function(m){ if (m.AY !== newRep.key) writes.push({ row: m.row, col: cKey, val: newRep.key, label: 'AY' + m.row + '=新代表キー' }); });
    res.groups.push({ gid: gid, oldRep: rep.row, newRep: newRep.row,
      reason: '代表死亡(' + (rep.T || rep.N) + ')→行' + newRep.row + 'へ再選定(候補' + cands.length + '件)',
      writes: writes.map(function(w){ return w.label; }) });
    if (apply){ writes.forEach(function(w){ sh1.getRange(w.row, w.col).setValue(w.val); }); }
    res.changed++;
  });
  if (apply && (res.changed || res.hideOnly)) SpreadsheetApp.flush();
  return res;
}

/* ---------- A: 06新着順ビュー ---------- */

function nightCreateLog06View_(ss, logW){
  var sh6 = ss.getSheetByName(SHEET_LOG);
  if (!sh6 || sh6.getLastRow() < 2) throw new Error('[停止] 06が見つからない/データなし');
  if (ss.getSheetByName(LOG06_VIEW_SHEET)) throw new Error('[停止] ' + LOG06_VIEW_SHEET + ' が既に存在');

  var last6 = sh6.getLastRow();
  var lastCol6 = Math.min(sh6.getLastColumn(), 15);
  var beforeCount = last6;
  var view = ss.insertSheet(LOG06_VIEW_SHEET);
  var header = sh6.getRange(1, 1, 1, lastCol6).getDisplayValues()[0];
  header[0] = header[0] || '日時';
  view.getRange(1, 1, 1, lastCol6).setValues([header]).setFontWeight('bold');
  view.getRange('A2').setFormula("=IFERROR(SORT('" + SHEET_LOG + "'!A2:O, 1, FALSE),\"\")");
  try {
    view.getRange('A2:A').setNumberFormat('yyyy/mm/dd hh:mm');
    view.getRange('J2:J').setNumberFormat('yyyy/mm/dd');
    view.setFrozenRows(1);
  } catch (e) {}
  SpreadsheetApp.flush();

  // 検証: 原本不変・ビューが降順・件数一致
  var errs = [];
  if (sh6.getLastRow() < beforeCount) errs.push('06原本の行数が減少');
  var vLast = view.getLastRow();
  var dataRows6 = sh6.getLastRow() - 1;
  if (vLast - 1 < dataRows6) errs.push('ビューの行数不足(' + (vLast - 1) + '<' + dataRows6 + ')');
  var top5 = view.getRange(2, 1, Math.min(5, vLast - 1), 1).getValues().map(function(r){ var d = toDateTime_(r[0]); return d ? d.getTime() : 0; });
  for (var i = 1; i < top5.length; i++){ if (top5[i - 1] < top5[i]){ errs.push('ビュー先頭5件が降順でない'); break; } }
  var newest6 = 0;
  sh6.getRange(2, 1, dataRows6, 1).getValues().forEach(function(r){ var d = toDateTime_(r[0]); if (d && d.getTime() > newest6) newest6 = d.getTime(); });
  if (top5.length && top5[0] !== newest6) errs.push('ビュー先頭が最新ログでない');
  logW([['A:06新着順ビュー', LOG06_VIEW_SHEET + ' を新設(SORT数式・原本不変・行数' + dataRows6 + '件表示・先頭=最新ログ)', errs.length ? 'NG: ' + errs.join(' / ') : 'OK']]);
  if (errs.length) throw new Error('[停止] A検証NG: ' + errs.join(' / '));
}

/* ---------- C: 未対応滞留プレビュー ---------- */

function nightUnattendedPreview_(ss, stamp, logW){
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var sh6 = ss.getSheetByName(SHEET_LOG);
  var outName = '99_未対応滞留プレビュー_' + stamp;
  if (ss.getSheetByName(outName)) throw new Error('[停止] 同名シートが既に存在: ' + outName);
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var today = new Date(); today = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  var D = 86400000;

  // 06をキー別に集約
  var ev = {};
  if (sh6 && sh6.getLastRow() >= 2){
    sh6.getRange(2, 1, sh6.getLastRow() - 1, 15).getValues().forEach(function(r){
      var key = nz(r[14]); if (!key) return;
      var t = toDateTime_(r[0]);
      var e = (ev[key] = ev[key] || { count: 0, last: null, lastAct: '', noans: 0, mail: 0 });
      e.count++;
      if (t && (!e.last || t > e.last)){ e.last = t; e.lastAct = nz(r[5]); }
      if (/架電・不通/.test(nz(r[5]))) e.noans++;
      if (/メール送信/.test(nz(r[5]))) e.mail++;
    });
  }

  var lastCol = sh1.getLastColumn();
  var headers = sh1.getRange(1, 1, 1, lastCol).getValues()[0].map(nz);
  var cRep = headers.indexOf('代表フラグ'), cPres = headers.indexOf('社長対応');
  var data = sh1.getRange(2, 1, sh1.getLastRow() - 1, lastCol).getValues();
  var fd = function(d){ return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : ''; };
  var rows = [], cnt = { long14: 0, long30: 0, stop45: 0, protect: 0 };

  data.forEach(function(r, i){
    var row = i + 2;
    var name = nz(r[COL.customerName - 1]);
    var key = nz(r[COL.customerKey - 1]);
    if (!name || !key) return;
    if (cRep >= 0 && nz(r[cRep]) === '重複') return;
    var T = nz(r[COL.actionState - 1]);
    if (T === '対象外' || T === '完了') return;
    var N = nz(r[COL.currentStatus - 1]);
    if (NIGHT_STOP_N.indexOf(N) >= 0) return;
    var J = nz(r[COL.callStatus - 1]);
    var od = toDateTime_(r[COL.lastActionDate - 1]);
    var rd = toDateTime_(r[COL.receiveDate - 1]);
    var base = od || rd;
    var days = base ? Math.floor((today.getTime() - new Date(base.getFullYear(), base.getMonth(), base.getDate()).getTime()) / D) : null;
    if (days == null || days < 14) return;
    var e = ev[key] || { count: 0, last: null, lastAct: '', noans: 0, mail: 0 };
    var pres = (cPres >= 0) ? String(r[cPres]) : '';
    var connected = (J === '通電済み');
    var protectedN = /訪問査定予定|査定書送付済み|査定書投函済み|売却相談|媒介|長期追客|他社進行中|見送り/.test(N);

    var cls = '', fix = '', auto = '', reason = '';
    if (protectedN || pres === 'true' || connected){
      cls = '保護(自動停止しない)'; fix = '(なし)'; auto = '対象外';
      reason = protectedN ? ('N=' + N + 'のため保護') : (connected ? '通電済みのため保護' : '社長対応のため保護');
      cnt.protect++;
    } else if (days > 45 && e.noans >= 2 && e.mail >= 1){
      cls = '45日超・複数回不通+メール済み'; fix = 'N=長期追客, P=+30日, Q=状況確認, T=長期追客中(または追客停止は手動判断)'; auto = '手動判断';
      reason = '不通' + e.noans + '回+メール' + e.mail + '回で反応なし'; cnt.stop45++;
    } else if (days > 30 && !connected){
      cls = '30日超・通電なし'; fix = 'N=長期追客, P=+30日, Q=状況確認, T=長期追客中'; auto = '自動補修OK(案)';
      reason = '30日超で通電に至らず'; cnt.long30++;
    } else {
      var recentLog = e.last && ((today.getTime() - e.last.getTime()) / D) <= 14;
      if (!recentLog && !connected){
        cls = '14日超・直近ログなし'; fix = '長期追客候補(移行は30日超時点で)'; auto = '経過観察';
        reason = '14日超・直近2週間の対応ログなし'; cnt.long14++;
      } else { return; }
    }
    rows.push([row, name, nz(r[COL.phone - 1]), nz(r[COL.address - 1]).slice(0, 20), nz(r[COL.media - 1]), nz(r[COL.staff - 1]),
      J, nz(r[COL.callClass - 1]), N, fd(od), fd(toDateTime_(r[COL.nextActionDate - 1])), nz(r[COL.nextActionContent - 1]).slice(0, 18),
      nz(r[COL.execType - 1]), T, days, e.last ? (fd(e.last) + ' ' + e.lastAct) : '(なし)', e.count, cls, fix, auto, reason]);
  });

  var out = ss.insertSheet(outName);
  var lr = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(lr, 1, nn.length, wd).setValues(nn); lr += nn.length; };
  w([['未対応滞留プレビュー(読み取り専用・補修は未実行・実行は別承認)', '生成: ' + stamp]]);
  w([['対象(14日超滞留)', rows.length, '内訳: 14日超観察', cnt.long14, '30日超移行候補', cnt.long30, '45日超要判断', cnt.stop45, '保護', cnt.protect]]);
  w([['']]);
  w([['行', '顧客名', '電話', '住所', '媒体', '担当者', 'J通電', 'K分類', 'N現在ST', 'O最終対応', 'P次回', 'Q次回予定', 'S実行区分', 'T対応状態', '放置日数', '06最終ログ', '06件数', '推奨分類', '推奨補修', '自動/手動', '理由']]);
  if (rows.length) w(rows); else w([['(対象なし)']]);
  try { out.getRange(4, 1, 1, 21).setFontWeight('bold'); out.setFrozenRows(4); } catch (e) {}
  logW([['C:未対応滞留プレビュー', outName + ' 作成: 対象' + rows.length + '件(観察' + cnt.long14 + '/30日超候補' + cnt.long30 + '/45日超要判断' + cnt.stop45 + '/保護' + cnt.protect + ')。補修は未実行', 'OK']]);
  return { name: outName, counts: cnt, total: rows.length };
}

/* ---------- メインランナー(A→Bプレビュー→Cプレビュー→Dチェック) ---------- */

function runNightOpsAtoD_20260706(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var logName = NIGHT_LOG_PREFIX + stamp;
  if (ss.getSheetByName(logName)) throw new Error('[中止] 同名ログが既に存在: ' + logName);
  var out = ss.insertSheet(logName);
  var lr = 1;
  var logW = function(a){ var w = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < w) c.push(''); return c; }); out.getRange(lr, 1, nn.length, w).setValues(nn); lr += nn.length; };
  logW([['夜間整備(A〜D) 結果', '生成: ' + stamp]]);

  // A: 06新着順ビュー
  nightCreateLog06View_(ss, logW);

  // B: 代表再選定プレビュー(dryRun・書き込みなし)
  var plan = reselectDuplicateRepresentativeAfterExclusion_(ss, false);
  var bName = '99_代表再選定プレビュー_' + stamp;
  var bs = ss.insertSheet(bName);
  var br = 1;
  var bw = function(a){ var w = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < w) c.push(''); return c; }); bs.getRange(br, 1, nn.length, w).setValues(nn); br += nn.length; };
  bw([['重複代表再選定プレビュー(dryRun・書き込みなし)', '生成: ' + stamp]]);
  bw([['再選定が必要なグループ', plan.changed, '全行非表示のみのグループ', plan.hideOnly]]);
  bw([['グループID', '旧代表行', '新代表行', '理由', '書き換え予定セル']]);
  if (plan.groups.length) plan.groups.forEach(function(g){ bw([[g.gid, g.oldRep, g.newRep == null ? '(なし)' : g.newRep, g.reason, g.writes.join('・')]]); });
  else bw([['(対象なし: すべての重複グループで代表は健全)']]);
  logW([['B:代表再選定プレビュー', bName + ': 再選定要=' + plan.changed + '件 / 非表示化のみ=' + plan.hideOnly + '件(既存データへの適用は別承認・今回は計画表示のみ)', 'OK']]);

  // C: 未対応滞留プレビュー
  nightUnattendedPreview_(ss, stamp, logW);

  // D: T=対象外の02表示漏れ
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var lastCol = sh1.getLastColumn();
  var d1 = sh1.getRange(2, 1, sh1.getLastRow() - 1, lastCol).getValues();
  var taishogai = [];
  d1.forEach(function(r, i){ if (nz(r[COL.actionState - 1]) === '対象外') taishogai.push({ row: i + 2, key: nz(r[COL.customerKey - 1]), name: nz(r[COL.customerName - 1]) }); });
  var listSet = function(name){ var sh = ss.getSheetByName(name); var s = {}; if (!sh || sh.getLastRow() < 2) return s; sh.getRange(2, 2, sh.getLastRow() - 1, 1).getDisplayValues().forEach(function(r){ var k = nz(r[0]); if (k) s[k] = true; }); return s; };
  var tSet = listSet(SHEET_TODAY), nSet = listSet(SHEET_NEXT);
  var leaks = taishogai.filter(function(x){ return tSet[x.key] || nSet[x.key]; });
  logW([['D:T=対象外チェック', 'T=対象外は' + taishogai.length + '行(' + taishogai.map(function(x){ return '行' + x.row; }).join('・') + ') / 02本日・翌日への表示漏れ=' + leaks.length + '件' + (leaks.length ? '(' + leaks.map(function(x){ return '行' + x.row + x.name; }).join('・') + ')' : '(漏れなし・式変更は不要)'), leaks.length ? '要判断' : 'OK']]);

  logW([['総合', 'A完了 / Bプレビューのみ / Cプレビューのみ / D診断のみ。01/06原本/02/03/07/11の既存値は不変更']]);
  ss.toast('夜間整備A〜D完了。ログ=' + logName, '夜間整備', 8);
  return logName;
}

/** B: 既存データに対する再選定プレビュー(dryRun・書き込みなし)。※メインランナー内でも実行される */
function previewDuplicateRepresentativeReselect_20260706(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return reselectDuplicateRepresentativeAfterExclusion_(ss, false);
}
