/* ============================================================
 * kpi_refresh_runner.js — KPI再集計ランナー（2026-07-06 新設）
 *
 * 【処理】①11と01をcopyToバックアップ ②11のB2:C2を2026/06/01〜実行日に更新
 *         ③refreshKpiDashboard()を1回実行（buildKpiRows_は改修済み:
 *           代表フラグ=重複とT=対象外を集計除外）④検証 ⑤99結果ログ
 * 【書込】11全体(再構築) / 01のKPI管理7列のみ / バックアップ2枚 / 99ログ。
 *         01のKPI7列以外は不変検証(数式セル除く)・02の表示も前後不変を確認。
 * 【許容副作用】除外行(AX=重複/T=対象外)の01のKPI7列は空欄化される。
 * ========================================================== */

var KPI_RUN_COLS = ['初回架電日時', '初回架電分数', '初回接触日時', '初回接触分数', '最終対応日時', '放置日数', 'KPIアラート'];

/** KPI再集計（バックアップ+期間更新+refreshKpiDashboard+検証） */
function runKpiRefreshWithBackup_20260706(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var sh11 = ss.getSheetByName('11_KPIダッシュボード');
  if (!sh1 || !sh11) throw new Error('[中止] 01または11が見つかりません');

  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var stamp = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bk11 = '99_11KPI再集計前バックアップ_' + stamp;
  var bk01 = '99_01KPI再集計前バックアップ_' + stamp;
  var logName = '99_KPI再集計結果_' + stamp;
  [bk11, bk01, logName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートが既に存在: ' + n); });

  var nz = function(v){ return String(v == null ? '' : v).trim(); };

  // ---- 事前スナップショット ----
  var lastCol = sh1.getLastColumn();
  var last1 = sh1.getLastRow();
  var headers = sh1.getRange(1, 1, 1, lastCol).getValues()[0].map(nz);
  var kpiColIdx = {};
  KPI_RUN_COLS.forEach(function(name){ var c = headers.indexOf(name) + 1; if (c > 0) kpiColIdx[c] = 1; });
  var before01 = sh1.getRange(1, 1, last1, lastCol).getDisplayValues();
  var formulas01 = sh1.getRange(1, 1, last1, lastCol).getFormulas();
  var listSet = function(name){ var sh = ss.getSheetByName(name); var s = {}; if (!sh || sh.getLastRow() < 2) return s; sh.getRange(2, 2, sh.getLastRow() - 1, 1).getDisplayValues().forEach(function(r){ var k = nz(r[0]); if (k) s[k] = true; }); return s; };
  var tBefore = listSet(SHEET_TODAY), nBefore = listSet(SHEET_NEXT);
  // 除外条件の実数(検証基準): 代表フラグ≠重複 かつ T≠対象外 かつ 完全キーあり
  var cRep = headers.indexOf('代表フラグ');
  var d1 = sh1.getRange(2, 1, last1 - 1, lastCol).getValues();
  var expectedMax = 0;
  d1.forEach(function(r){
    if (!nz(r[COL.customerKey - 1])) return;
    if (cRep >= 0 && nz(r[cRep]) === '重複') return;
    if (nz(r[COL.actionState - 1]) === '対象外') return;
    expectedMax++;
  });

  // ---- バックアップ→期間更新→実行 ----
  sh11.copyTo(ss).setName(bk11);
  sh1.copyTo(ss).setName(bk01);
  sh11.getRange('B2').setValue(new Date(2026, 5, 1)).setNumberFormat('yyyy/mm/dd');
  sh11.getRange('C2').setValue(today).setNumberFormat('yyyy/mm/dd');
  refreshKpiDashboard();
  SpreadsheetApp.flush();

  // ---- 検証 ----
  var errs = [];
  // 11: 更新日時とカード
  var e2 = nz(sh11.getRange('E2').getDisplayValue());
  if (e2.indexOf(Utilities.formatDate(today, 'Asia/Tokyo', 'yyyy/MM/dd')) !== 0) errs.push('11のE2最終更新日時が今日でない(' + e2 + ')');
  var cardLabels = sh11.getRange(4, 1, 1, 12).getDisplayValues()[0].map(nz);
  var cardVals = sh11.getRange(5, 1, 1, 12).getDisplayValues()[0].map(nz);
  var idxT = cardLabels.indexOf('対象反響数');
  var taisho = idxT >= 0 ? Number(cardVals[idxT]) : NaN;
  if (isNaN(taisho) || taisho <= 0 || taisho > expectedMax) errs.push('対象反響数が異常(' + cardVals[idxT] + ' / 除外後実数上限=' + expectedMax + ')');
  // 11: アラート一覧に同一(顧客名+住所)の二重計上がないか
  var v11 = sh11.getDataRange().getDisplayValues();
  var alertStart = -1;
  v11.forEach(function(r, i){ if (nz(r[0]).indexOf('未対応アラート') >= 0) alertStart = i + 2; });
  var dupPairs = 0;
  if (alertStart > 0){
    var seen = {};
    for (var i = alertStart; i < v11.length; i++){
      var nm = nz(v11[i][0]), ad = nz(v11[i][7]);
      if (!nm) break;
      var k = nm + '|' + ad;
      if (seen[k]) dupPairs++;
      seen[k] = 1;
    }
  }
  if (dupPairs > 0) errs.push('アラート一覧に同一顧客名+住所の二重計上が' + dupPairs + '件残存');
  // 01: KPI7列以外が不変(数式セル除く)
  var after01 = sh1.getRange(1, 1, Math.min(sh1.getLastRow(), last1), lastCol).getDisplayValues();
  outer:
  for (var r0 = 0; r0 < Math.min(last1, after01.length); r0++){
    for (var c0 = 0; c0 < lastCol; c0++){
      if (kpiColIdx[c0 + 1]) continue;
      if (formulas01[r0][c0] !== '') continue;
      if (before01[r0][c0] !== after01[r0][c0]){
        errs.push('01の' + columnToLetter_(c0 + 1) + (r0 + 1) + 'が意図せず変化(' + String(before01[r0][c0]).slice(0, 12) + '→' + String(after01[r0][c0]).slice(0, 12) + ')');
        break outer;
      }
    }
  }
  // 02: 表示前後不変
  var tAfter = listSet(SHEET_TODAY), nAfter = listSet(SHEET_NEXT);
  var t1 = Object.keys(tBefore).length, t2 = Object.keys(tAfter).length;
  var diffT = Object.keys(tBefore).filter(function(k){ return !tAfter[k]; }).concat(Object.keys(tAfter).filter(function(k){ return !tBefore[k]; }));
  var diffN = Object.keys(nBefore).filter(function(k){ return !nAfter[k]; }).concat(Object.keys(nAfter).filter(function(k){ return !nBefore[k]; }));
  if (diffT.length || diffN.length) errs.push('02の表示が変化(本日差分' + diffT.length + '/翌日差分' + diffN.length + ')');

  // ---- 結果ログ ----
  var out = ss.insertSheet(logName);
  var lr = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(lr, 1, nn.length, wd).setValues(nn); lr += nn.length; };
  w([['KPI再集計 結果', '生成: ' + stamp, '判定', errs.length ? 'NG' : 'OK']]);
  w([['バックアップ', bk11, '', bk01]]);
  w([['集計期間', '2026/06/01〜' + Utilities.formatDate(today, 'Asia/Tokyo', 'yyyy/MM/dd'), '最終更新日時(E2)', e2]]);
  w([['対象反響数', cardVals[idxT] || '(取得不可)', '除外後実数の上限(代表フラグ≠重複かつT≠対象外)', expectedMax]]);
  w([['カード', cardLabels.filter(function(v){ return v; }).map(function(v, i){ return v; }).join(' / ')]]);
  w([['カード値', cardVals.filter(function(v, i){ return nz(cardLabels[i]); }).join(' / ')]]);
  w([['アラート二重計上', dupPairs + '件']]);
  w([['検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(11更新済み・01はKPI7列のみ変更・02不変・二重計上ゼロ)']]);
  w([['ロールバック', bk11 + 'と' + bk01 + 'から復元(11は全体・01はKPI7列)']]);
  if (errs.length) throw new Error('[停止] KPI再集計の検証NG: ' + errs.join(' / ') + '。バックアップ=' + bk11 + '/' + bk01);
  ss.toast('KPI再集計 完了(対象反響' + cardVals[idxT] + ')。ログ=' + logName, 'KPI再集計', 8);
  return logName;
}
