/* ============================================================
 * yeul_audit_20260707.js — イエウール自動取込 監査（2026-07-07・読み取りのみ）
 *
 * 【1回の実行で】
 *   ①トリガー監査: ScriptApp.getProjectTriggers()+99_Gmail自動取込実行ログ_一時の末尾
 *     → 99_Gmail取込トリガー監査_日時
 *   ②メール監査: collectIeulLeads_(既存コレクタ・読み取り専用)で直近メールを解析し
 *     直近7日分の件数/抽出/重複/除外を一覧化 → 99_イエウール自動取込監査_日時
 * 【書込】99監査シート2枚のみ。01/06/Gmail(既読・ラベル含む)は一切変更しない。
 * ========================================================== */

function runYeulImportAudit_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var trgName = '99_Gmail取込トリガー監査_' + stamp;
  var mailName = '99_イエウール自動取込監査_' + stamp;
  [trgName, mailName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートあり: ' + n); });
  var nz = function(v){ return String(v == null ? '' : v).trim(); };

  // ============ ①トリガー監査 ============
  var trs = ScriptApp.getProjectTriggers();
  var tRows = [['トリガー対象関数', '種類', 'イベント', 'トリガーID']];
  trs.forEach(function(t){
    tRows.push([t.getHandlerFunction(), String(t.getTriggerSource()), String(t.getEventType()), t.getUniqueId()]);
  });
  // 実行ログ末尾
  var logSh = ss.getSheetByName('99_Gmail自動取込実行ログ_一時');
  var tail = [], lastRun = '(ログなし)', lastErr = '(なし)';
  if (logSh && logSh.getLastRow() >= 2){
    var lr = logSh.getLastRow();
    var n0 = Math.min(12, lr - 1);
    tail = logSh.getRange(lr - n0 + 1, 1, n0, Math.min(logSh.getLastColumn(), 8)).getDisplayValues();
    lastRun = nz(tail[tail.length - 1][0]);
    for (var i = tail.length - 1; i >= 0; i--){
      var line = tail[i].join(' ');
      if (/エラー|Error|error/.test(line) && !/エラー\s*$/.test(line)){ lastErr = line.slice(0, 150); break; }
    }
  }
  var out1 = ss.insertSheet(trgName);
  var p = 1;
  var w1 = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out1.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w1([['Gmail取込トリガー監査(読み取りのみ)', '生成: ' + stamp]]);
  w1([['トリガー総数', trs.length + '個', 'scheduledGmailImport', trs.some(function(t){ return t.getHandlerFunction() === 'scheduledGmailImport'; }) ? 'あり(15分毎)' : '**なし**']]);
  w1([['最終実行(ログ末尾)', lastRun, '直近エラー', lastErr]]);
  w1([['Gmail watch/PubSub/CloudRun', 'GAS側は時間主導型トリガーのみ(ScriptApp)。watch/PubSub連携はこのプロジェクトに存在しない(影響なし)']]);
  w1([['']]);
  w1(tRows);
  w1([['']]);
  w1([['― 実行ログ末尾' + tail.length + '行 ―']]);
  if (tail.length) w1(tail);

  // ============ ②メール監査(collectIeulLeads_=読み取り専用) ============
  var res = collectIeulLeads_(ss);
  var now = new Date();
  var week = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
  var rows = [], cnt = { total7d: 0, reg: 0, unreg: 0, ok: 0, fail: 0, excl: 0 }, exclReasons = {};
  res.leads.forEach(function(L){
    if (L.error){ cnt.fail++; rows.push(['(解析エラー)', L.error, '', '解析不可', '', '', '', '', '', '', '', '', '', '', '', '抽出失敗', '要確認']); return; }
    var d = new Date(String(L.gmailDateStr || '').replace(/-/g, '/'));
    var in7d = isNaN(d.getTime()) ? true : d.getTime() >= week.getTime();
    if (!in7d) return;
    cnt.total7d++;
    var excluded = /対象外/.test(L.kahi || '') || (L.memo || []).some(function(m){ return /対象外/.test(m); });
    var dup = nz(L.dup);
    var canExtract = !!(nz(L.name) && nz(L.tel || L.mail));
    if (canExtract) cnt.ok++; else if (!excluded) cnt.fail++;
    if (excluded){
      cnt.excl++;
      var reason = (L.memo || []).filter(function(m){ return /対象外/.test(m); }).join('/') || L.kahi;
      exclReasons[reason] = (exclReasons[reason] || 0) + 1;
    } else if (dup) cnt.reg++;
    else if (L.kahi === '取込可') cnt.unreg++;
    var mapping = (L.kahi === '取込可' && !dup)
      ? ('A=' + (L.receiptStr || '') + '/B=イエウール/C=' + L.name + '/D=' + L.tel + "('@')/F=" + String(L.addr).slice(0, 20) + '…/AF=' + L.name + '｜' + (L.receiptStr || '') + '｜…｜' + L.leadId + '/J,K=未通電/P=今日/Q=初回架電')
      : '';
    var problem = excluded ? '除外' : dup ? '登録済み' : (L.kahi === '取込可' ? (canExtract ? '未登録(次回自動取込で入る)' : '抽出不足') : L.kahi);
    rows.push([L.gmailDateStr, String(L.subject).slice(0, 60), String(L.from).slice(0, 40), canExtract ? '可' : '不可',
      L.name, L.furi, L.tel, L.mail, String(L.addr).slice(0, 40), L.reason,
      dup ? 'あり(' + dup + ')' : 'なし', dup || '(なし)', excluded ? '除外' : '対象',
      excluded ? ((L.memo || []).join('/')) : '', mapping, problem,
      excluded || dup ? '不要' : (canExtract ? '不要(自動取込が拾う)' : '要確認')]);
  });

  var out2 = ss.insertSheet(mailName);
  var q = 1;
  var w2 = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out2.getRange(q, 1, nn.length, wd).setValues(nn); q += nn.length; };
  w2([['イエウール自動取込監査(読み取りのみ・本取込なし)', '生成: ' + stamp, '検索: ' + res.query + '(7日分に絞込)']]);
  w2([['直近7日件数', cnt.total7d, '登録済み', cnt.reg, '未登録らしき', cnt.unreg]]);
  w2([['抽出成功', cnt.ok, '抽出失敗', cnt.fail, '除外', cnt.excl]]);
  w2([['除外理由内訳', Object.keys(exclReasons).map(function(k){ return k + ':' + exclReasons[k]; }).join(' / ') || '(なし)']]);
  w2([['']]);
  var hdr = ['メール日時', '件名', 'From', '抽出可否', '顧客名', 'フリガナ', '電話番号', 'メール', '物件住所', '売却理由', '既存01登録有無', '重複判定', '除外判定', '除外理由', '取込した場合の01行マッピング案', '問題種別', '修正要否'];
  out2.getRange(q + 1, 7, Math.max(rows.length, 1), 1).setNumberFormat('@');
  w2([hdr]);
  if (rows.length) w2(rows); else w2([['(直近7日に該当メールなし)']]);
  try { out2.setFrozenRows(6); } catch (e) {}
  ss.toast('監査完了: 7日間' + cnt.total7d + '件(登録済' + cnt.reg + '/未登録' + cnt.unreg + '/除外' + cnt.excl + ')。トリガー' + trs.length + '個', 'イエウール監査', 10);
  return { mail: mailName, trigger: trgName, counts: cnt };
}
