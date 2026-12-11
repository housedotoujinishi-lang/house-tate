/* ============================================================
 * kpi_refresh_safe_20260709.js — KPI再集計(7/9へ更新) 安全ラッパー（2026-07-09 承認済み・改善#1）
 *
 * 既存refreshKpiDashboardをバックアップ+検証付きで実行。集計終了日C2を今日に更新し
 * 06/01〜今日で再集計→11再構築+01のKPI列書戻し。01のコア顧客データ(1〜32列=A〜AF)と
 * 新3列(フリガナ/依頼者郵便番号/依頼者住所)は不変であることを検証する。
 *
 * 【安全設計】
 *   - 実行前に11と01をcopyToバックアップ
 *   - 01コア(1-32列)全行のハッシュ+新3列の値+行数+ヘッダーをスナップショット
 *   - 11のC2(集計終了日)を今日に設定 → refreshKpiDashboard実行
 *   - 実行後: 01コア/新3列/行数/ヘッダー 不変・11 E2=今日・#REFなし を検証
 *   - 書込後throwしない。結果シート作成
 * ========================================================== */

function runKpiRefreshSafe_20260709(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var today0 = new Date();
  today0 = new Date(today0.getFullYear(), today0.getMonth(), today0.getDate());
  var todayStr = Utilities.formatDate(today0, 'Asia/Tokyo', 'yyyy/MM/dd');
  var bk11 = '99_11KPI再集計前バックアップ_' + stamp;
  var bk01 = '99_01KPI再集計前バックアップ_' + stamp;
  var resName = '99_KPI再集計結果_' + stamp;
  [bk11, bk01, resName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートあり(無変更)'); });
  var nz = function(v){ return String(v == null ? '' : v).trim(); };

  var sh11 = ss.getSheetByName('11_KPIダッシュボード');
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh11 || !sh1) throw new Error('[中止] 11または01が見つかりません');

  // ---- スナップショット(01コア1-32列 + 新3列) ----
  var rows01 = sh1.getLastRow(), cols01 = sh1.getLastColumn();
  var header01 = sh1.getRange(1, 1, 1, cols01).getDisplayValues()[0].map(function(h){ return nz(h); });
  var coreHash = JSON.stringify(sh1.getRange(1, 1, rows01, 32).getDisplayValues());
  var cFu = header01.indexOf('フリガナ') + 1, cZip = header01.indexOf('依頼者郵便番号') + 1, cCa = header01.indexOf('依頼者住所') + 1;
  var new3Hash = '';
  if (cFu && cZip && cCa){
    new3Hash = JSON.stringify([sh1.getRange(1, cFu, rows01, 1).getDisplayValues(),
      sh1.getRange(1, cZip, rows01, 1).getDisplayValues(), sh1.getRange(1, cCa, rows01, 1).getDisplayValues()]);
  }
  var afKeysHash = JSON.stringify(sh1.getRange(2, COL.customerKey, rows01 - 1, 1).getDisplayValues());
  var oldE2 = nz(sh11.getRange('E2').getDisplayValue());
  var oldC2 = nz(sh11.getRange('C2').getDisplayValue());
  var oldB2 = nz(sh11.getRange('B2').getDisplayValue());

  // ---- バックアップ ----
  var note = [];
  try { var b11 = sh11.copyTo(ss); b11.setName(bk11); try { b11.hideSheet(); } catch (e) {} } catch (e1){ throw new Error('[中止] 11バックアップ失敗: ' + e1.message + '(無変更)'); }
  try { var b01 = sh1.copyTo(ss); b01.setName(bk01); try { b01.hideSheet(); } catch (e) {} } catch (e2){ throw new Error('[中止] 01バックアップ失敗: ' + e2.message + '(バックアップ11のみ作成済み・KPI未実行)'); }

  // ---- C2(集計終了日)を今日に設定してから再集計(ここからthrowしない) ----
  var ranErr = '';
  try { sh11.getRange('C2').setValue(today0).setNumberFormat('yyyy/mm/dd'); }
  catch (e3){ note.push('C2設定失敗:' + e3.message); }
  try { refreshKpiDashboard(); }
  catch (e4){ ranErr = String(e4 && e4.message).slice(0, 150); note.push('refreshKpiDashboardエラー: ' + ranErr); }
  SpreadsheetApp.flush();

  // ---- 検証 ----
  var errs = [];
  var rows01b = sh1.getLastRow(), cols01b = sh1.getLastColumn();
  if (rows01b !== rows01) errs.push('01行数が変化(' + rows01 + '→' + rows01b + ')');
  var header01b = sh1.getRange(1, 1, 1, cols01b).getDisplayValues()[0].map(function(h){ return nz(h); });
  for (var i = 0; i < 32; i++){ if (header01b[i] !== header01[i]){ errs.push('01の' + (i + 1) + '列目ヘッダーが変化'); break; } }
  if (JSON.stringify(sh1.getRange(1, 1, rows01, 32).getDisplayValues()) !== coreHash) errs.push('⚠01コア(A〜AF)が変化');
  if (JSON.stringify(sh1.getRange(2, COL.customerKey, rows01 - 1, 1).getDisplayValues()) !== afKeysHash) errs.push('⚠01のAF完全キー(行順)が変化');
  if (new3Hash){
    var cFu2 = header01b.indexOf('フリガナ') + 1, cZip2 = header01b.indexOf('依頼者郵便番号') + 1, cCa2 = header01b.indexOf('依頼者住所') + 1;
    if (!(cFu2 && cZip2 && cCa2)) errs.push('新3列が消失');
    else {
      var n3 = JSON.stringify([sh1.getRange(1, cFu2, rows01, 1).getDisplayValues(),
        sh1.getRange(1, cZip2, rows01, 1).getDisplayValues(), sh1.getRange(1, cCa2, rows01, 1).getDisplayValues()]);
      if (n3 !== new3Hash) errs.push('⚠新3列(フリガナ/依頼者郵便番号/依頼者住所)が変化');
    }
  }
  var newE2 = nz(sh11.getRange('E2').getDisplayValue());
  var newC2 = nz(sh11.getRange('C2').getDisplayValue());
  if (newE2.indexOf(todayStr) !== 0) errs.push('11 E2(最終更新)が今日でない(' + newE2 + ')');
  if (newC2.indexOf(todayStr) !== 0) errs.push('11 C2(集計終了日)が今日でない(' + newC2 + ')');
  // #REF
  var kdisp = sh11.getRange(1, 1, Math.min(sh11.getLastRow(), 12), Math.min(sh11.getLastColumn(), 10)).getDisplayValues();
  var refK = 0; kdisp.forEach(function(rr){ rr.forEach(function(v){ if (/#REF!|#ERROR!|#N\/A/.test(nz(v))) refK++; }); });
  if (refK) errs.push('11に#REF/エラー' + refK + '件');
  if (ranErr) errs.push('再集計エラーあり');

  // KPIカード値(参考)
  var card = sh11.getRange(4, 1, 2, Math.min(sh11.getLastColumn(), 10)).getDisplayValues();

  // ---- 結果シート ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['KPI再集計(7/9へ更新) 結果', '生成: ' + stamp, '判定', errs.length ? '要確認' : 'OK']]);
  w([['集計期間', '開始' + oldB2 + ' / 終了 ' + oldC2 + '→' + newC2 + '(今日に更新)', '最終更新E2', oldE2 + '→' + newE2]]);
  w([['KPIカード(4-5行)', (card[0] || []).slice(0, 6).join(' / '), '', (card[1] || []).slice(0, 6).join(' / ')]]);
  w([['01コア(A〜AF)', JSON.stringify(sh1.getRange(1, 1, rows01, 32).getDisplayValues()) === coreHash ? '不変(全' + rows01 + '行×32列一致)' : '⚠変化', '01のAF完全キー行順', JSON.stringify(sh1.getRange(2, COL.customerKey, rows01 - 1, 1).getDisplayValues()) === afKeysHash ? '不変' : '⚠変化']]);
  w([['新3列', new3Hash ? '検証済み' : '(列なし)', '01行数', rows01 + '→' + rows01b + (rows01 === rows01b ? '(不変)' : '(⚠変化)')]]);
  w([['#REF/エラー', refK + '件', 'バックアップ', bk11 + ' / ' + bk01 + '(非表示・復元用)']]);
  w([['01/02/03/06/13・連絡先・トリガー', '不触(11再構築+01のKPI列のみ・A〜AF不変)', '備考', note.join(' / ') || 'なし']]);
  w([['検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(01コア/AF/新3列/行数 不変・E2=今日・C2=今日・#REFなし)']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 340); out.setColumnWidth(4, 340); } catch (e5) {}
  ss.toast(errs.length ? '要確認: ' + errs.slice(0, 2).join('/') : 'KPI再集計完了: E2=' + newE2 + '・集計終了' + newC2, 'KPI再集計', 10);
  return { errs: errs, e2: newE2, c2: newC2, backup: bk11 + '/' + bk01, sheet: resName };
}
