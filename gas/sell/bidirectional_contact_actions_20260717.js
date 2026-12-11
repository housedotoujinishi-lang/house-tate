/* ============================================================
 * bidirectional_contact_actions_20260717.js
 *   双方向接触3項目（メール返信あり / SMS返信あり / 着信・折返しあり）の
 *   08_対応結果ルール シートへの正式登録（GAS側 RULES/ACTIONS/KPI_CONTACT_ACTIONS は
 *   コード.js に恒久追加済み＝正本。本ファイルは08シートのデータ行を「11列すべて」登録する）。
 *
 * 【2026-07-18 改訂】08ヘッダーを動的に読み取り、11列を正しくマッピングして UPSERT（既存行は上書き・無ければ追記）。
 *   ・A列=アクション名（onEdit/findRuleInSheet_ が完全一致照合する値）。
 *   ・アクション(種別)/通電状況/査定方法/現在ST/対応段階/次回ルール/次回日数/ログ結果 をヘッダー名で列解決して書込。
 *   ・「変更なし」はそのまま文字列で記録（08は人が読むルール表。RULESが正本のため findRuleInSheet_ は本3項目では呼ばれない）。
 *   ・AO/AMの挙動（AO空欄時のみ記録・AM不変）はコード側 writeKpiBackTo01_ / KPI_CONTACT_ACTIONS で担保済み。
 *   ・08を丸ごとバックアップしてから書込。メール送信/架電/連絡先変更は一切行わない。
 * ========================================================== */

// 08へ登録する3行（RULES(コード.js)と整合。通電状況のみ着信=通電済み、他は変更なし。次回ルール=日数加算/日数=1）
var BIDIR_CONTACT_08_ROWS = [
  { name: 'メール返信あり',   action: 'メール', tsuden: '変更なし', satei: '変更なし', status: '変更なし', dankai: '変更なし', nextRule: '日数加算', nextDays: 1, logResult: 'メール返信あり' },
  { name: 'SMS返信あり',     action: 'SMS',   tsuden: '変更なし', satei: '変更なし', status: '変更なし', dankai: '変更なし', nextRule: '日数加算', nextDays: 1, logResult: 'SMS返信あり' },
  { name: '着信・折返しあり', action: '架電',  tsuden: '通電済み', satei: '変更なし', status: '変更なし', dankai: '変更なし', nextRule: '日数加算', nextDays: 1, logResult: '着信・折返しあり' }
];

function fcNz08_(v){ return String(v == null ? '' : v).trim(); }

/** 08ヘッダー配列から、パターンに最初に一致する列index(0始まり)を返す。usedを避ける。 */
function fcResolveCol08_(header, patterns, used){
  for (var i = 0; i < header.length; i++){
    if (used[i]) continue;
    for (var p = 0; p < patterns.length; p++){
      if (patterns[p].test(header[i])){ used[i] = true; return i; }
    }
  }
  return -1;
}

/** 08_対応結果ルール ヘッダーから各フィールドの列indexを解決して返す（読み取り専用）。 */
function fcMap08Columns_(header){
  var used = {};
  // A列(0)=アクション名 は固定
  used[0] = true;
  var m = {
    name:      0,
    action:    fcResolveCol08_(header, [/アクション/, /操作種別/, /種別/, /区分/], used),        // 種別(電話/SMS/メール/架電)
    tsuden:    fcResolveCol08_(header, [/通電/], used),                                          // 通電状況(J)
    satei:     fcResolveCol08_(header, [/査定/], used),                                          // 査定方法/査定希望(L)
    status:    fcResolveCol08_(header, [/現在.*ステータス/, /現在ST/, /ステータス/], used),      // 現在ステータス(N)
    dankai:    fcResolveCol08_(header, [/対応段階/, /段階/], used),                              // 対応段階(M)
    nextRule:  fcResolveCol08_(header, [/次回.*ルール/, /ルール/], used),                        // 次回ルール(G)
    nextDays:  fcResolveCol08_(header, [/次回.*日数/, /日数/], used),                            // 次回日数(H)
    logResult: fcResolveCol08_(header, [/ログ結果/, /ログ/, /記録結果/, /06.*結果/, /結果/], used) // ログ結果
  };
  return m;
}

/** 【読み取り専用】08_対応結果ルールのヘッダーと列解決結果・先頭数行をログ出力。書込なし。 */
function dump08Layout_20260718(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_RULE);
  if (!sh) throw new Error('シートが見つかりません: ' + SHEET_RULE);
  var lastCol = Math.max(sh.getLastColumn(), 11);
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(fcNz08_);
  Logger.log('08ヘッダー(' + header.length + '列): ' + header.map(function(h, i){ return i + ':' + h; }).join(' | '));
  var m = fcMap08Columns_(header.slice());
  Logger.log('08列解決: name=' + m.name + ' action=' + m.action + ' 通電=' + m.tsuden + ' 査定=' + m.satei + ' 現在ST=' + m.status + ' 段階=' + m.dankai + ' 次回ルール=' + m.nextRule + ' 次回日数=' + m.nextDays + ' ログ結果=' + m.logResult);
  var lastRow = sh.getLastRow();
  var sample = sh.getRange(1, 1, Math.min(lastRow, 6), lastCol).getValues();
  sample.forEach(function(r, i){ Logger.log('08行' + (i + 1) + ': ' + r.map(fcNz08_).join(' | ')); });
  return { header: header, map: m };
}

/** 08_対応結果ルール に双方向接触3項目を「11列すべて」登録（UPSERT・バックアップ付き）。 */
function setupBidirectionalContactRules_20260717(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_RULE);
  if (!sh) throw new Error('シートが見つかりません: ' + SHEET_RULE);

  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_08登録前バックアップ_' + stamp;
  if (ss.getSheetByName(bkName)) throw new Error('[中止] 同名バックアップが既に存在: ' + bkName);

  var lastCol = Math.max(sh.getLastColumn(), 11);   // 11列を担保
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(fcNz08_);
  var m = fcMap08Columns_(header.slice());
  Logger.log('08登録 列解決: ' + JSON.stringify(m) + ' / header=' + header.join(','));

  // バックアップ（08丸ごと複製）
  var bk = sh.copyTo(ss); bk.setName(bkName); try { bk.hideSheet(); } catch (e) {}

  // 既存行(A列=アクション名)をindex化 → UPSERT
  var lastRow = Math.max(sh.getLastRow(), 1);
  var nameToRow = {};
  if (lastRow >= 2){
    sh.getRange(2, 1, lastRow - 1, 1).getValues().forEach(function(r, i){
      var n = fcNz08_(r[0]).replace(/\s/g, '');
      if (n) nameToRow[n] = i + 2;   // シート行番号
    });
  }

  var setCell = function(rowArr, colIdx, val){ if (colIdx >= 0 && colIdx < rowArr.length) rowArr[colIdx] = val; };
  var results = [];
  BIDIR_CONTACT_08_ROWS.forEach(function(x){
    var key = x.name.replace(/\s/g, '');
    var targetRow = nameToRow[key];
    var isUpdate = !!targetRow;
    // 既存行があれば現状値を土台に、無ければ空11列
    var rowArr;
    if (isUpdate){ rowArr = sh.getRange(targetRow, 1, 1, lastCol).getValues()[0]; if (rowArr.length < lastCol){ while (rowArr.length < lastCol) rowArr.push(''); } }
    else { rowArr = []; for (var i = 0; i < lastCol; i++) rowArr.push(''); }
    // 11列マッピングで各フィールドを設定
    setCell(rowArr, m.name,      x.name);
    setCell(rowArr, m.action,    x.action);
    setCell(rowArr, m.tsuden,    x.tsuden);
    setCell(rowArr, m.satei,     x.satei);
    setCell(rowArr, m.status,    x.status);
    setCell(rowArr, m.dankai,    x.dankai);
    setCell(rowArr, m.nextRule,  x.nextRule);
    setCell(rowArr, m.nextDays,  x.nextDays);
    setCell(rowArr, m.logResult, x.logResult);
    var writeRow = isUpdate ? targetRow : (sh.getLastRow() + 1);
    sh.getRange(writeRow, 1, 1, lastCol).setValues([rowArr]);
    results.push((isUpdate ? '更新' : '追加') + ' 行' + writeRow + ': ' + rowArr.map(fcNz08_).join('|'));
  });
  results.forEach(function(s){ Logger.log('08 ' + s); });

  ss.toast('08_対応結果ルールに双方向接触3項目を11列で登録しました（バックアップ=' + bkName + '）。', '双方向接触 08登録', 8);
  return { rows: BIDIR_CONTACT_08_ROWS.length, map: m, backup: bkName, results: results };
}

/** 【読み取り専用】2026-07-18 round3の最終検証: 初回架電キャンペーン重複0件 / KPI D5・E5 / B5範囲 をログ出力。書込なし。 */
function verifyRound3_20260718(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  // ① 初回架電キャンペーンの重複候補件数
  var shC = ss.getSheetByName('02_初回架電キャンペーン');
  var dupHit = 0, campN = 0, dupSamples = [];
  if (shC && shC.getLastRow() >= 3){
    // ヘッダー(2行目)からT状態/Q次回予定/N現在ST列を推定。列名: T状態/Q次回予定/N現在ST 等
    var hdr = shC.getRange(2, 1, 1, shC.getLastColumn()).getValues()[0].map(nz);
    var cT = -1, cQ = -1, cN = -1;
    hdr.forEach(function(h, i){ if (/T状態/.test(h)) cT = i; if (/Q次回/.test(h)) cQ = i; if (/N現在/.test(h)) cN = i; });
    var rows = shC.getRange(3, 1, shC.getLastRow() - 2, shC.getLastColumn()).getValues();
    campN = rows.filter(function(r){ return nz(r[2]); }).length; // 顧客名(3列目)非空でカウント
    rows.forEach(function(r){
      var t = cT >= 0 ? nz(r[cT]) : '', q = cQ >= 0 ? nz(r[cQ]) : '', n = cN >= 0 ? nz(r[cN]) : '';
      if (t === '重複候補' || /^【重複除外】/.test(q)){ dupHit++; if (dupSamples.length < 5) dupSamples.push(nz(r[2]) + '(T=' + t + '/Q=' + q + ')'); }
    });
    Logger.log('① 初回架電キャンペーン: 表示' + campN + '件 / 重複候補・重複除外Q = ' + dupHit + '件' + (dupSamples.length ? ' 例:' + dupSamples.join(',') : ''));
  } else { Logger.log('① 初回架電キャンペーン: シート無し/空'); }
  // ② KPI D4/D5 / E4/E5
  var shK = ss.getSheetByName(SHEET_KPI);
  if (shK){
    var d4 = nz(shK.getRange('D4').getValue()), d5 = shK.getRange('D5').getValue(), d5f = shK.getRange('D5').getNumberFormat();
    var e4 = nz(shK.getRange('E4').getValue()), e5 = shK.getRange('E5').getValue(), e5f = shK.getRange('E5').getNumberFormat();
    Logger.log('② KPI D4=[' + d4 + '] D5=[' + d5 + '] D5書式=[' + d5f + ']  /  E4=[' + e4 + '] E5=[' + e5 + '] E5書式=[' + e5f + ']');
  } else { Logger.log('② KPIシート無し'); }
  // ③ B5入力規則
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  if (sh3){
    try {
      var dv = sh3.getRange('B5').getDataValidation();
      var crit = dv ? dv.getCriteriaValues() : null;
      var rng = (crit && crit[0] && crit[0].getA1Notation) ? (crit[0].getSheet().getName() + '!' + crit[0].getA1Notation()) : String(crit);
      Logger.log('③ B5入力規則 範囲=' + rng);
    } catch (e) { Logger.log('③ B5入力規則 取得エラー:' + e.message); }
  }
  return true;
}

/** 読み取り専用: RULES/ACTIONS/KPI_CONTACT_ACTIONS/08 への3項目登録有無を点検してログ出力。 */
function verifyBidirectionalContactSetup_20260717(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var out = [];
  BIDIR_CONTACT_08_ROWS.forEach(function(x){
    out.push([
      x.name,
      (typeof RULES !== 'undefined' && RULES[x.name]) ? 'RULES:有' : 'RULES:無',
      (typeof ACTIONS !== 'undefined' && ACTIONS.indexOf(x.name) >= 0) ? 'ACTIONS:有' : 'ACTIONS:無',
      (typeof KPI_CONTACT_ACTIONS !== 'undefined' && KPI_CONTACT_ACTIONS.indexOf(x.name) >= 0) ? 'KPI接触:有' : 'KPI接触:無',
      (findRuleInSheet_(ss, x.name)) ? '08:有' : '08:無'
    ]);
  });
  out.forEach(function(r){ Logger.log(r.join(' / ')); });
  return out;
}
