/* ============================================================
 * design_brand_runner.js — 残り4シートの安全一括ランナー（2026-07-04 承認仕様・新設）
 *
 * 【目的】ブラウザUI操作が不安定なため、バックアップ作成→ブランド化適用→無傷検証を
 *         1実行でGAS側から安全に行う。NGが1つでも出たら throw して以降のシートへ進まない。
 *
 * 【処理対象（この順番・これ以外に触らない）】
 *   1. 02_本日対応リスト   → applyBrandTheme02Today
 *   2. 02_翌日対応リスト   → applyBrandTheme02Next
 *   3. 01_顧客ステータス管理 → applyBrandTheme01
 *   4. 11_KPIダッシュボード → applyBrandTheme11
 *
 * 【触らないもの】03_顧客対応画面 / 04_追客入力UI_試作 / 04ルートマスタ / 00 / 06 / 09 / 12 /
 *   05/07/08/10 / 99系（バックアップ作成と結果ログの新規作成を除く）。
 *   refreshKpiDashboard は呼ばない。restoreMailArea は絶対に呼ばない。既存処理コードは不変更。
 *
 * 【このランナーで特別に許可されたAPI（2026-07-04 ユーザー承認）】
 *   - copyTo / setName …… バックアップシート作成のためのみ（対象シート自体には使わない）
 *   - insertSheet / setValues …… 結果ログシート（99_ブランド化ランナー結果_一時）への追記のみ
 *   ※対象シートの値・数式・入力規則・チェックボックス・ヘッダー文言は一切変更しない。
 *     対象シートへの操作は applyBrandTheme**（書式＋条件付き書式のみ）経由に限る。
 *
 * 【検証（各シート・適用前後で比較）】
 *   - getDisplayValues の完全一致（表示値＝ヘッダー文言・スピル出力・KPI値を含む）
 *   - getFormulas の完全一致（A2スピル数式等の破壊検知）
 *   - getDataValidations の「存在マップ」完全一致＋総数＋CHECKBOX数の一致
 *     （02のP列チェックボックス300個の削除・再作成をここで検知）
 *   - 不一致は throw（Error内容に対象シートと差分種別を含む）→ 以降のシート処理は停止
 * ========================================================== */

const BRAND_RUNNER_LOG_SHEET = '99_ブランド化ランナー結果_一時';

/** 残り4シートを順番に「スナップショット→バックアップ→適用→検証」する安全ランナー */
function runRemainingBrandThemesWithBackup_20260704(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const STEPS = [
    { sheet: '02_本日対応リスト',     label: '02本日対応リスト',     apply: applyBrandTheme02Today },
    { sheet: '02_翌日対応リスト',     label: '02翌日対応リスト',     apply: applyBrandTheme02Next },
    { sheet: '01_顧客ステータス管理', label: '01顧客ステータス管理', apply: applyBrandTheme01 },
    { sheet: '11_KPIダッシュボード',  label: '11KPIダッシュボード',  apply: applyBrandTheme11 }
  ];
  const stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  const results = [];

  for (let i = 0; i < STEPS.length; i++){
    const step = STEPS[i];
    const sh = ss.getSheetByName(step.sheet);
    if (!sh) throw new Error('[ランナー停止] シートが見つかりません: ' + step.sheet);

    // 1) 適用前スナップショット（読み取りのみ）
    const rows = Math.max(sh.getLastRow(), 1);
    const cols = Math.max(sh.getLastColumn(), 1);
    const rng = sh.getRange(1, 1, rows, cols);
    const beforeVals  = rng.getDisplayValues();
    const beforeForms = rng.getFormulas();
    const beforeDv    = brandRunnerDvMap_(rng);

    // 2) バックアップ作成（copyTo→setName。対象シート本体には触れない）
    const backupName = '99_' + step.label + '_ブランド化前バックアップ_' + stamp;
    if (ss.getSheetByName(backupName)){
      throw new Error('[ランナー停止] 同名バックアップが既に存在します: ' + backupName);
    }
    sh.copyTo(ss).setName(backupName);

    // 3) ブランド化適用（書式＋条件付き書式のみ）
    step.apply();
    SpreadsheetApp.flush();

    // 4) 適用後検証（同一範囲で再取得して比較）
    const rng2 = sh.getRange(1, 1, rows, cols);
    const afterVals  = rng2.getDisplayValues();
    const afterForms = rng2.getFormulas();
    const afterDv    = brandRunnerDvMap_(rng2);

    if (JSON.stringify(beforeVals) !== JSON.stringify(afterVals)){
      throw new Error('[ランナー停止][' + step.sheet + '] 表示値に差分が検出されました。バックアップ: ' + backupName);
    }
    if (JSON.stringify(beforeForms) !== JSON.stringify(afterForms)){
      throw new Error('[ランナー停止][' + step.sheet + '] 数式に差分が検出されました。バックアップ: ' + backupName);
    }
    if (beforeDv.map !== afterDv.map || beforeDv.total !== afterDv.total || beforeDv.checkbox !== afterDv.checkbox){
      throw new Error('[ランナー停止][' + step.sheet + '] 入力規則/チェックボックスに差分（前:' +
        beforeDv.total + '/CB' + beforeDv.checkbox + ' 後:' + afterDv.total + '/CB' + afterDv.checkbox +
        '）。バックアップ: ' + backupName);
    }

    const line = step.sheet + ': OK（表示値' + rows + 'x' + cols + '一致 / 数式一致 / 入力規則' +
      afterDv.total + '件・CB' + afterDv.checkbox + '件一致 / バックアップ=' + backupName + '）';
    results.push(line);
    brandRunnerLog_(ss, stamp, line); // シートごとに即時記録（途中throw時も完了分が残る）
    ss.toast((i + 1) + '/4 完了: ' + step.sheet, 'ブランド化ランナー', 5);
  }

  ss.toast('全4シート完了（値・数式・入力規則すべて無傷確認済み）', 'ブランド化ランナー 完了', 8);
  return results;
}

/** 入力規則の存在マップ＋総数＋チェックボックス数（読み取りのみ） */
function brandRunnerDvMap_(rng){
  const dvs = rng.getDataValidations();
  let total = 0, checkbox = 0;
  const map = dvs.map(function(row){
    return row.map(function(dv){
      if (!dv) return 0;
      total++;
      let cb = false;
      try { cb = (String(dv.getCriteriaType()) === 'CHECKBOX'); } catch (e){}
      if (cb) checkbox++;
      return cb ? 2 : 1;
    }).join('');
  }).join('|');
  return { map: map, total: total, checkbox: checkbox };
}

/** 結果ログ（99_ブランド化ランナー結果_一時 に追記。対象シートには書かない） */
function brandRunnerLog_(ss, stamp, line){
  let sh = ss.getSheetByName(BRAND_RUNNER_LOG_SHEET);
  if (!sh) sh = ss.insertSheet(BRAND_RUNNER_LOG_SHEET);
  sh.getRange(sh.getLastRow() + 1, 1, 1, 2).setValues([[stamp, line]]);
}
