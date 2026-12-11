/* ============================================================
 * longterm_migrate_a39.js — A群39件の長期追客移行（2026-07-06 新設）
 *
 * 【対象】45日以上経過×06ログ0件×未架電 の39行(行番号固定・下記リスト)。
 * 【書換】RULES「長期追客へ移行」準拠: M=長期追客 / N=長期追客 / P=実行日+30日 /
 *         Q=長期未対応整理・状況確認 / T=長期追客中。S/BC/H/D/AX/AYは不変。
 * 【安全装置】
 *   - 実行前に全39行がA群条件(未架電・N=未対応系のアクティブ・06ログ0件・45日以上・02本日表示中)
 *     と一致することを検証。1行でもズレたら書き込みゼロでthrow
 *   - 保護群(通電済み/査定書送付済み/査定書投函済み/訪問査定予定/売却相談/媒介/社長対応)が混ざればthrow
 *   - 01をcopyToバックアップ→1行ずつ適用→検証(変更5列+他列不変)→NG即throw
 *   - 事後: 対象39行が02本日から消えたこと/02本日が約39件減/06原本不変
 * ========================================================== */

var A39_ROWS = [90, 91, 101, 106, 112, 115, 117, 121, 124, 125, 129, 134, 142, 144, 147, 150, 153, 154, 159, 160, 161, 162, 163, 164, 166, 171, 172, 173, 176, 177, 179, 181, 182, 184, 187, 193, 197, 198, 200];
var A39_Q = '長期未対応整理・状況確認';

function runLongtermMigrateA39_20260706(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var sh6 = ss.getSheetByName(SHEET_LOG);
  if (!sh1 || !sh6) throw new Error('[中止] 01または06が見つかりません');

  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var nextP = new Date(today.getTime() + 30 * 86400000);
  var stamp = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_01_A群長期移行前バックアップ_' + stamp;
  var logName = '99_A群長期移行結果_' + stamp;
  [bkName, logName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートが既に存在: ' + n); });
  if (A39_ROWS.length !== 39) throw new Error('[中止] 対象が39件でない(' + A39_ROWS.length + ')');

  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var lastCol = sh1.getLastColumn();
  var headers = sh1.getRange(1, 1, 1, lastCol).getValues()[0].map(nz);
  var cRep = headers.indexOf('代表フラグ'), cPres = headers.indexOf('社長対応');

  // 06ログ件数(キー別)
  var logCount = {};
  var last6 = sh6.getLastRow();
  if (last6 >= 2){ sh6.getRange(2, 15, last6 - 1, 1).getValues().forEach(function(r){ var k = nz(r[0]); if (k) logCount[k] = (logCount[k] || 0) + 1; }); }
  var log6Before = last6;
  var log6Sum = last6 >= 2 ? JSON.stringify(sh6.getRange(2, 1, Math.min(last6 - 1, 50), 6).getDisplayValues()) : '';

  var listSet = function(name){ var sh = ss.getSheetByName(name); var s = {}; if (!sh || sh.getLastRow() < 2) return s; sh.getRange(2, 2, sh.getLastRow() - 1, 1).getDisplayValues().forEach(function(r){ var k = nz(r[0]); if (k) s[k] = true; }); return s; };
  var tBefore = listSet(SHEET_TODAY);
  var tCountBefore = Object.keys(tBefore).length;

  // ---- 実行前検証（全行OKまで書き込みゼロ） ----
  var D = 86400000;
  var plans = [];
  A39_ROWS.forEach(function(rn){
    var v = sh1.getRange(rn, 1, 1, lastCol).getValues()[0];
    var name = nz(v[COL.customerName - 1]), key = nz(v[COL.customerKey - 1]);
    var J = nz(v[COL.callStatus - 1]), N = nz(v[COL.currentStatus - 1]), T = nz(v[COL.actionState - 1]);
    var od = toDateTime_(v[COL.lastActionDate - 1]), rd = toDateTime_(v[COL.receiveDate - 1]);
    var base = od || rd;
    var days = base ? Math.floor((today.getTime() - new Date(base.getFullYear(), base.getMonth(), base.getDate()).getTime()) / D) : null;
    var pres = (cPres >= 0) ? String(v[cPres]) : '';
    // 【再実行対策】既に移行済みの行はスキップ(前回実行が途中で停止した場合の続きを安全に処理)
    var Q = nz(v[COL.nextActionContent - 1]);
    if (N === '長期追客' && T === '長期追客中' && Q === A39_Q){
      plans.push({ row: rn, name: name, key: key, skip: true });
      return;
    }
    var errs = [];
    if (!name || !key) errs.push('顧客名/キーなし');
    if (J !== '未架電') errs.push('J=' + J + '(未架電でない)');
    if ((logCount[key] || 0) !== 0) errs.push('06ログ' + logCount[key] + '件あり');
    if (days == null || days < 45) errs.push('経過' + days + '日(45日未満)');
    if (!tBefore[key]) errs.push('02本日に表示されていない');
    if (/通電済み|査定書送付済み|査定書投函済み|訪問査定予定|売却相談|媒介|長期追客/.test(J + N)) errs.push('保護対象(' + N + ')');
    if (pres === 'true') errs.push('社長対応');
    if (cRep >= 0 && nz(v[cRep]) === '重複') errs.push('重複行');
    if (T === '対象外' || T === '完了') errs.push('T=' + T);
    if (errs.length) throw new Error('[中止] 行' + rn + '(' + name + ')がA群条件と不一致: ' + errs.join(' / ') + '。書き込みません');
    // 変更外列の不変検証は「表示値同士」で比較する(生値booleanと表示値FALSEの表記差による誤検知を防ぐ)
    var disp = sh1.getRange(rn, 1, 1, lastCol).getDisplayValues()[0];
    plans.push({ row: rn, name: name, key: key, skip: false, before: { M: nz(v[COL.stage - 1]), N: N, P: nz(disp[COL.nextActionDate - 1]), Q: nz(v[COL.nextActionContent - 1]), T: T }, disp: disp });
  });
  var pendings = plans.filter(function(p){ return !p.skip; });
  var skipped = plans.filter(function(p){ return p.skip; });

  // ---- バックアップ→ログ ----
  sh1.copyTo(ss).setName(bkName);
  var out = ss.insertSheet(logName);
  var lr = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(lr, 1, nn.length, wd).setValues(nn); lr += nn.length; };
  w([['A群39件 長期追客移行 結果', '生成: ' + stamp, 'バックアップ', bkName, '今回対象', pendings.length + '件(移行済みスキップ' + skipped.length + '件)']]);
  w([['書換内容', 'M=長期追客 / N=長期追客 / P=' + Utilities.formatDate(nextP, 'Asia/Tokyo', 'yyyy/MM/dd') + ' / Q=' + A39_Q + ' / T=長期追客中(S/BC/H/D/AX/AY不変)']]);
  w([['ロールバック', bkName + 'から対象行のM/N/P/Q/T列を戻す(下記の変更前値からも復元可)']]);
  w([['行', '顧客名', '変更前(M/N/P/Q/T)', '変更後', '判定']]);
  skipped.forEach(function(p){ w([[p.row, p.name, '(前回実行で移行済み)', '(スキップ)', 'スキップ']]); });

  // ---- 1行ずつ適用→検証 ----
  var touchedCols = [COL.stage, COL.currentStatus, COL.nextActionDate, COL.nextActionContent, COL.actionState];
  pendings.forEach(function(p){
    var formulas = sh1.getRange(p.row, 1, 1, lastCol).getFormulas()[0];
    sh1.getRange(p.row, COL.stage).setValue('長期追客');
    sh1.getRange(p.row, COL.currentStatus).setValue('長期追客');
    sh1.getRange(p.row, COL.nextActionDate).setValue(nextP);
    sh1.getRange(p.row, COL.nextActionContent).setValue(A39_Q);
    sh1.getRange(p.row, COL.actionState).setValue('長期追客中');
    SpreadsheetApp.flush();
    var a = sh1.getRange(p.row, 1, 1, lastCol).getDisplayValues()[0];
    var errs = [];
    if (nz(a[COL.stage - 1]) !== '長期追客') errs.push('M不正');
    if (nz(a[COL.currentStatus - 1]) !== '長期追客') errs.push('N不正');
    if (nz(a[COL.nextActionDate - 1]) !== Utilities.formatDate(nextP, 'Asia/Tokyo', 'yyyy/MM/dd')) errs.push('P不正(' + a[COL.nextActionDate - 1] + ')');
    if (nz(a[COL.nextActionContent - 1]) !== A39_Q) errs.push('Q不正');
    if (nz(a[COL.actionState - 1]) !== '長期追客中') errs.push('T不正');
    for (var c = 1; c <= lastCol; c++){
      if (touchedCols.indexOf(c) >= 0) continue;
      if (formulas[c - 1] !== '') continue;
      if (nz(p.disp[c - 1]) !== nz(a[c - 1])){ errs.push(columnToLetter_(c) + p.row + 'が意図せず変化(' + nz(p.disp[c - 1]).slice(0, 12) + '→' + nz(a[c - 1]).slice(0, 12) + ')'); break; }
    }
    var beforeStr = p.before.M + '/' + p.before.N + '/' + p.before.P + '/' + p.before.Q.slice(0, 14) + '/' + p.before.T;
    w([[p.row, p.name, beforeStr, '長期追客/長期追客/' + Utilities.formatDate(nextP, 'Asia/Tokyo', 'yyyy/MM/dd') + '/' + A39_Q + '/長期追客中', errs.length ? 'NG: ' + errs.join('/') : 'OK']]);
    if (errs.length) throw new Error('[停止] 行' + p.row + 'の検証NG: ' + errs.join(' / ') + '。以降未変更。バックアップ=' + bkName);
  });

  // ---- 事後検証 ----
  SpreadsheetApp.flush();
  var tAfter = listSet(SHEET_TODAY);
  var tCountAfter = Object.keys(tAfter).length;
  var stillShown = plans.filter(function(p){ return tAfter[p.key]; });
  var errsPost = [];
  if (stillShown.length) errsPost.push('移行後も02本日に残存: ' + stillShown.map(function(p){ return '行' + p.row; }).join('・'));
  var drop = tCountBefore - tCountAfter;
  if (drop < pendings.length - 2 || drop > pendings.length + 4) errsPost.push('02本日の減少が想定外(' + tCountBefore + '→' + tCountAfter + '・今回対象' + pendings.length + '件)');
  if (sh6.getLastRow() < log6Before) errsPost.push('06の行数が減少');
  if (log6Sum && JSON.stringify(sh6.getRange(2, 1, Math.min(log6Before - 1, 50), 6).getDisplayValues()) !== log6Sum) errsPost.push('06の既存ログが変化');
  w([['02本日', tCountBefore + '件→' + tCountAfter + '件(' + drop + '件減)', '06原本', '行数・先頭50件とも不変' + (errsPost.length ? '(要確認)' : '')]]);
  w([['総合判定', errsPost.length ? 'NG: ' + errsPost.join(' / ') : 'OK: 39件移行・変更5列限定・02から39件退出・06不変']]);
  if (errsPost.length) throw new Error('[停止] 事後検証NG: ' + errsPost.join(' / ') + '。バックアップ=' + bkName);
  ss.toast('A群39件を長期追客へ移行。02本日' + tCountBefore + '→' + tCountAfter + '。ログ=' + logName, 'A群長期移行', 8);
  return logName;
}
