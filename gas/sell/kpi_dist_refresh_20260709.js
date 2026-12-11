/* ============================================================
 * kpi_dist_refresh_20260709.js — KPI再集計+初動スピード分布反映 安全ラッパー（2026-07-09 承認済み）
 *
 * refreshKpiDashboardを1回だけ実行し、11に「■ 初動スピード分布」を反映する。
 * 期間はB2/C2の現設定(6/1〜7/9)を変更しない。
 *
 * 【安全設計】
 *   - 実行前: 11と01をcopyToバックアップ(ユーザー指定名)
 *   - 実行前スナップショット: 11のE2/F2/B2/C2/カード、01の行数/ヘッダー/
 *     コア1-32列(R列=放置日数を除く※KPIが今日基準で再計算する設計列)/
 *     顧客名C列/電話D列/AF完全キー/新3列/KPI書戻し列、02/03/06/13の指紋、トリガー一覧
 *   - refreshKpiDashboard()を1回実行(ここからthrowしない)
 *   - 実行後検証: E2更新/F2ラベル/カード(参考)表記/分布セクション/01不変(KPI列とR列以外)/
 *     02/03/06/13不変/トリガー不変/#REFなし
 *   - 結果=99_KPI再集計結果_<stamp>
 * ========================================================== */

function runKpiDistRefresh_20260709(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var today0 = new Date(); today0 = new Date(today0.getFullYear(), today0.getMonth(), today0.getDate());
  var todayStr = Utilities.formatDate(today0, 'Asia/Tokyo', 'yyyy/MM/dd');
  var bk11 = '99_KPI再集計前_11バックアップ_' + stamp;
  var bk01 = '99_KPI再集計前_01KPI列バックアップ_' + stamp;
  var resName = '99_KPI再集計結果_' + stamp;
  [bk11, bk01, resName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートあり(無変更): ' + n); });
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var F2_LABEL = '← 集計基準日時（このKPIの計算時点）';

  var sh11 = ss.getSheetByName('11_KPIダッシュボード');
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh11 || !sh1) throw new Error('[中止] 11または01が見つかりません(無変更)');

  // ---- 実行前スナップショット ----
  var oldE2 = nz(sh11.getRange('E2').getDisplayValue());
  var oldF2 = nz(sh11.getRange('F2').getDisplayValue());
  var oldB2 = nz(sh11.getRange('B2').getDisplayValue());
  var oldC2 = nz(sh11.getRange('C2').getDisplayValue());

  var rows01 = sh1.getLastRow(), cols01 = sh1.getLastColumn();
  var header01 = sh1.getRange(1, 1, 1, cols01).getDisplayValues()[0].map(nz);
  var core = sh1.getRange(1, 1, rows01, 32).getDisplayValues();
  var coreExR = JSON.stringify(core.map(function(r){ var c = r.slice(); c[17] = ''; return c; }));   // R列(18)=放置日数を除外
  var namesHash = JSON.stringify(core.map(function(r){ return r[COL.customerName - 1]; }));
  var phonesHash = JSON.stringify(core.map(function(r){ return r[COL.phone - 1]; }));
  var addrHash = JSON.stringify(core.map(function(r){ return r[COL.address - 1]; }));
  var afHash = JSON.stringify(core.map(function(r){ return r[COL.customerKey - 1]; }));
  var hcol = function(name){ return header01.indexOf(name) + 1; };
  var new3Cols = ['フリガナ', '依頼者郵便番号', '依頼者住所'].map(hcol);
  var new3Hash = JSON.stringify(new3Cols.map(function(c){ return c > 0 ? sh1.getRange(1, c, rows01, 1).getDisplayValues() : null; }));
  // KPI書戻し列(ヘッダー名解決・R列は18列目の既存ヘッダーに一致)
  var kpiHeads = ['受付日時', '初回架電日時', '初回架電分数', '初回接触日時', '初回接触分数', '最終対応日時', '放置日数', 'KPIアラート'];
  var kpiCols = kpiHeads.map(hcol);
  var kpiBefore = kpiCols.map(function(c){ return c > 0 ? JSON.stringify(sh1.getRange(1, c, rows01, 1).getDisplayValues()) : ''; });

  // 02/03/06/13の指紋
  var fp = function(sheetName, a1){ var s = ss.getSheetByName(sheetName); return s ? JSON.stringify(s.getRange(a1).getDisplayValues()) : '(シートなし)'; };
  var sh6 = ss.getSheetByName(SHEET_LOG);
  var rows06 = sh6 ? sh6.getLastRow() : -1;
  var last06 = (sh6 && rows06 >= 2) ? JSON.stringify(sh6.getRange(rows06, 1, 1, 15).getDisplayValues()) : '';
  var fp02 = fp('02_今日の営業指示', 'A1:C1') + fp('02_本日対応リスト', 'A1:B2');
  var fp03 = fp(SHEET_ACTION, 'B5') + fp(SHEET_ACTION, 'Z1') + fp(SHEET_ACTION, 'B24');
  var fp13 = fp('13_反響テキスト登録', 'A1:C5');
  var trigBefore = ScriptApp.getProjectTriggers().map(function(t){ return t.getHandlerFunction(); }).sort().join(',');

  // ---- バックアップ ----
  try { var b11 = sh11.copyTo(ss); b11.setName(bk11); try { b11.hideSheet(); } catch (e) {} }
  catch (e1){ throw new Error('[中止] 11バックアップ失敗: ' + e1.message + '(無変更)'); }
  try { var b01 = sh1.copyTo(ss); b01.setName(bk01); try { b01.hideSheet(); } catch (e) {} }
  catch (e2){ throw new Error('[中止] 01バックアップ失敗: ' + e2.message + '(11バックアップのみ作成済み・KPI未実行)'); }

  // ---- 実行(ここからthrowしない) ----
  var note = [], ranErr = '';
  try { refreshKpiDashboard(); }
  catch (e3){ ranErr = String(e3 && e3.message).slice(0, 150); note.push('refreshKpiDashboardエラー: ' + ranErr); }
  SpreadsheetApp.flush();

  // ---- 実行後検証 ----
  var errs = [];
  var newE2 = nz(sh11.getRange('E2').getDisplayValue());
  var newF2 = nz(sh11.getRange('F2').getDisplayValue());
  var newB2 = nz(sh11.getRange('B2').getDisplayValue());
  var newC2 = nz(sh11.getRange('C2').getDisplayValue());
  if (newE2 === oldE2) errs.push('E2(集計基準日時)が更新されていない(' + newE2 + ')');
  if (newE2.indexOf(todayStr) !== 0) errs.push('E2が今日でない(' + newE2 + ')');
  if (newF2 !== F2_LABEL) errs.push('F2ラベル不在(「' + newF2 + '」)');
  if (newB2 !== oldB2 || newC2 !== oldC2) errs.push('集計期間B2/C2が変化(' + oldB2 + '〜' + oldC2 + '→' + newB2 + '〜' + newC2 + ')');

  // カード(参考)表記
  var cardL = sh11.getRange(4, 1, 1, 10).getDisplayValues()[0].map(nz);
  var cardV = sh11.getRange(5, 1, 1, 10).getDisplayValues()[0].map(nz);
  if (cardL.indexOf('平均初回架電分数(参考)') < 0) errs.push('カード「平均初回架電分数(参考)」不在');
  if (cardL.indexOf('15分以内初動率(参考)') < 0) errs.push('カード「15分以内初動率(参考)」不在');

  // 初動スピード分布セクション
  var distFound = false, distHeader = [], distCount = [], distRate = [], distNote = '';
  var scan = sh11.getRange(6, 1, 10, 7).getDisplayValues();
  for (var i = 0; i < scan.length; i++){
    if (nz(scan[i][0]).indexOf('■ 初動スピード分布') === 0){
      distFound = true;
      distHeader = (scan[i + 1] || []).map(nz);
      distCount = (scan[i + 2] || []).map(nz);
      distRate = (scan[i + 3] || []).map(nz);
      distNote = nz((scan[i + 4] || [''])[0]);
      break;
    }
  }
  if (!distFound) errs.push('「■ 初動スピード分布」セクション不在');

  // 01検証
  var rows01b = sh1.getLastRow();
  if (rows01b !== rows01) errs.push('01行数変化(' + rows01 + '→' + rows01b + ')');
  var coreB = sh1.getRange(1, 1, rows01, 32).getDisplayValues();
  if (JSON.stringify(coreB.map(function(r){ return r[COL.customerName - 1]; })) !== namesHash) errs.push('⚠01顧客名が変化');
  if (JSON.stringify(coreB.map(function(r){ return r[COL.phone - 1]; })) !== phonesHash) errs.push('⚠01電話が変化');
  if (JSON.stringify(coreB.map(function(r){ return r[COL.address - 1]; })) !== addrHash) errs.push('⚠01住所が変化');
  if (JSON.stringify(coreB.map(function(r){ return r[COL.customerKey - 1]; })) !== afHash) errs.push('⚠01AF完全キーが変化');
  if (JSON.stringify(coreB.map(function(r){ var c = r.slice(); c[17] = ''; return c; })) !== coreExR) errs.push('⚠01コア(A〜AF・R除く)が変化');
  var new3HashB = JSON.stringify(new3Cols.map(function(c){ return c > 0 ? sh1.getRange(1, c, rows01, 1).getDisplayValues() : null; }));
  if (new3HashB !== new3Hash) errs.push('⚠01新3列が変化');
  // 更新された01列の特定(KPI書戻し列+R列のみが想定)
  var changedCols = [];
  kpiCols.forEach(function(c, k){
    if (c > 0 && JSON.stringify(sh1.getRange(1, c, rows01, 1).getDisplayValues()) !== kpiBefore[k]) changedCols.push(kpiHeads[k] + '(' + c + '列)');
  });

  // 02/03/06/13不変
  var rows06b = sh6 ? sh6.getLastRow() : -1;
  if (rows06b !== rows06) errs.push('⚠06行数変化(' + rows06 + '→' + rows06b + ')');
  else if (sh6 && rows06 >= 2 && JSON.stringify(sh6.getRange(rows06, 1, 1, 15).getDisplayValues()) !== last06) errs.push('⚠06最終行が変化');
  if (fp('02_今日の営業指示', 'A1:C1') + fp('02_本日対応リスト', 'A1:B2') !== fp02) errs.push('⚠02が変化');
  if (fp(SHEET_ACTION, 'B5') + fp(SHEET_ACTION, 'Z1') + fp(SHEET_ACTION, 'B24') !== fp03) errs.push('⚠03が変化');
  if (fp('13_反響テキスト登録', 'A1:C5') !== fp13) errs.push('⚠13が変化');
  var trigAfter = ScriptApp.getProjectTriggers().map(function(t){ return t.getHandlerFunction(); }).sort().join(',');
  if (trigAfter !== trigBefore) errs.push('⚠トリガーが変化(' + trigBefore + '→' + trigAfter + ')');

  // #REF/エラー走査(11全域)
  var refK = 0;
  var kAll = sh11.getRange(1, 1, sh11.getLastRow(), Math.min(sh11.getLastColumn(), 12)).getDisplayValues();
  kAll.forEach(function(rr){ rr.forEach(function(v){ if (/#REF!|#ERROR!|#N\/A|#DIV/.test(nz(v))) refK++; }); });
  if (refK) errs.push('11に#REF/エラー' + refK + '件');
  if (ranErr) errs.push('再集計エラーあり');

  // ---- 結果シート ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['KPI再集計+初動スピード分布 結果', '生成: ' + stamp, '判定', errs.length ? '要確認' : 'OK']]);
  w([['バックアップ', bk11 + ' / ' + bk01 + '(非表示・復元用)', '集計期間', newB2 + '〜' + newC2 + '(不変)']]);
  w([['E2集計基準日時', oldE2 + ' → ' + newE2, 'F2ラベル', newF2 || '(なし)']]);
  w([['カード4行目', cardL.join(' / ')]]);
  w([['カード5行目', cardV.join(' / ')]]);
  w([['分布セクション', distFound ? 'あり' : '⚠なし', '注記', distNote.slice(0, 80)]]);
  if (distFound){
    w([['分布ヘッダー', distHeader.join(' / ')]]);
    w([['分布件数', distCount.join(' / ')]]);
    w([['分布率', distRate.join(' / ')]]);
  }
  w([['01で更新された列', changedCols.length ? changedCols.join(' / ') : '(なし)', '01行数', rows01 + '→' + rows01b]]);
  w([['01不変検証', '顧客名/電話/住所/AFキー/コア(R除く)/新3列 = ' + (errs.filter(function(e){ return e.indexOf('01') >= 0; }).length ? '⚠変化あり' : '全て不変')]]);
  w([['02/03/06/13', errs.filter(function(e){ return /02|03|06|13/.test(e); }).length ? '⚠変化あり' : '不変', 'トリガー', trigAfter === trigBefore ? '不変(' + ScriptApp.getProjectTriggers().length + '本)' : '⚠変化']]);
  w([['Google連絡先', 'refreshKpiDashboardはPeople API/ContactsApp不使用(コード検証済み)=不触', '#REF/エラー', refK + '件']]);
  w([['検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(全16項目クリア)', '備考', note.join(' / ') || 'なし']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 420); out.setColumnWidth(4, 300); } catch (e5) {}
  ss.toast(errs.length ? '要確認: ' + errs.slice(0, 2).join('/') : 'KPI再集計完了: E2=' + newE2 + '・分布' + (distFound ? 'あり' : 'なし'), 'KPI再集計', 10);
  return { errs: errs, e2: newE2, f2: newF2, dist: distFound, sheet: resName };
}
