/* ============================================================
 * design_brand.js — 03以外の表示シート ハウスドゥブランド化（書式のみ・新設）
 *
 * 【絶対制約（2026-07-03 承認条件・V3と同一）】
 *   - 書式変更のみ。以下のAPIは一切使わない:
 *     setValue / setValues / setFormula / setFormulas / clearContent / clear /
 *     insertRow* / deleteRow* / insertColumn* / deleteColumn* /
 *     merge / breakApart / insertCheckboxes / removeCheckboxes /
 *     setDataValidation / clearDataValidations / setNumberFormat / copyTo
 *   - 値・数式・入力規則・チェックボックス・行列構成・ヘッダー文言は不変。
 *   - 既存関数（onEdit/handleAction_/applyAction_/RULES/writeLog_/refreshRecentHistory_ ほか）不変更。
 *   - restoreMailArea() は呼ばない。04接続・onSelectionChange・図形ボタンはしない。
 *   - 03_顧客対応画面・04_追客入力UI_試作・04ルートマスタ/05/07/08/10/99系には触れない。
 *
 * 【使用する書式API（ホワイトリスト）】
 *   setBackground / setFontColor / setFontWeight / setFontSize /
 *   setHorizontalAlignment / setVerticalAlignment / setWrap / setBorder /
 *   setRowHeight（見出し行のみ） / setHiddenGridlines /
 *   getConditionalFormatRules / setConditionalFormatRules（縞・強調は条件付き書式=並べ替え/追記/スピルに追従）
 *   ※setFrozenRows（ヘッダー行固定）は「書式のみ」徹底のため不使用（2026-07-03ユーザー指示・必要なら後日別承認）。
 *   ※読み取り（getValues/getLastRow等）は位置特定のためのみ使用。
 *
 * 【実行はエディタから1シートずつ（承認手順どおり）】
 *   applyBrandTheme00 / applyBrandTheme12 / applyBrandTheme09 / applyBrandTheme06 /
 *   applyBrandTheme02Today / applyBrandTheme02Next / applyBrandTheme01 / applyBrandTheme11
 *   ※末尾アンダースコア付き関数はエディタの実行メニューに表示されないため、
 *     公開名は「_なし」とし、内部ヘルパーのみ「_付き」で隠している。
 *   ※一括実行関数は誤実行防止のため作らない。
 *   配色はV3の BRAND3（design_v3.js）を共有参照（再定義しない）。
 * ========================================================== */

/* ---- 公開エントリ（エディタ実行用・シート名固定） ---- */
function applyBrandTheme00(){ brandThemeInfoSheet_('00_操作盤'); }
function applyBrandTheme12(){ brandThemeInfoSheet_('12_見送り・長期追客ルール'); }
function applyBrandTheme09(){ brandThemeTable_('09_ルート別メール正本', { zebraMargin: 100 }); }
function applyBrandTheme06(){ brandThemeTable_('06_対応ログ', { zebraMargin: 2000 }); }
function applyBrandTheme02Today(){ brandTheme02_('02_本日対応リスト'); }
function applyBrandTheme02Next(){ brandTheme02_('02_翌日対応リスト'); }
function applyBrandTheme01(){ brandTheme01_(); }
function applyBrandTheme11(){ brandTheme11_(); }

/* ============================================================
 * 共通ヘルパー
 * ========================================================== */

/** 濃紺バー＋黄下線（行単位・値不触） */
function brandBar_(sh, row, nCols, fontSize){
  const rng = sh.getRange(row, 1, 1, nCols);
  rng.setBackground(BRAND3.NAVY).setFontColor(BRAND3.WHITE).setFontWeight('bold')
     .setFontSize(fontSize || 11).setVerticalAlignment('middle').setWrap(true);
  rng.setBorder(null, null, true, null, null, null, BRAND3.YELLOW, SpreadsheetApp.BorderStyle.SOLID_THICK);
}

/** ラベル帯（薄青グレー地×濃紺太字） */
function brandLabelRow_(sh, row, nCols){
  sh.getRange(row, 1, 1, nCols)
    .setBackground(BRAND3.LABEL).setFontColor(BRAND3.NAVY).setFontWeight('bold')
    .setFontSize(10).setVerticalAlignment('middle').setWrap(true);
}

/** 条件付き書式の入替: 同一数式の既存自作ルールを除去して新ルール群を末尾追加（冪等・既存の他ルールは保持） */
function brandUpsertCfRules_(sh, defs){
  // defs: [{formula, rangeA1, bg, fontColor?, bold?}]
  const ours = {};
  defs.forEach(function(d){ ours[d.formula] = true; });
  const kept = sh.getConditionalFormatRules().filter(function(r){
    try {
      const bc = r.getBooleanCondition();
      if (!bc) return true;
      const vals = bc.getCriteriaValues();
      return !(vals && vals.length && ours[String(vals[0])]);
    } catch (e){ return true; }
  });
  defs.forEach(function(d){
    let b = SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(d.formula)
      .setBackground(d.bg)
      .setRanges([sh.getRange(d.rangeA1)]);
    if (d.fontColor) b = b.setFontColor(d.fontColor);
    if (d.bold) b = b.setBold(true);
    kept.push(b.build());
  });
  sh.setConditionalFormatRules(kept);
}

/** 列番号→A1列記号 */
function brandColLetter_(col){
  let s = '';
  while (col > 0){ const m = (col - 1) % 26; s = String.fromCharCode(65 + m) + s; col = (col - m - 1) / 26; }
  return s;
}

/* ============================================================
 * 情報パネル型（00_操作盤 / 12_見送り・長期追客ルール）
 *   A列の内容から行の役割を自動判定（文言は読み取りのみ・不変更）:
 *   1行目=タイトルバー / 非空セルが1個だけの行=セクション帯 /
 *   帯・タイトルの直下で複数セルが埋まる行=表ヘッダー / それ以外の内容行=白カード
 * ========================================================== */
function brandThemeInfoSheet_(sheetName){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(sheetName);
  if (!sh){ ss.toast('シートが見つかりません: ' + sheetName, 'ブランド化', 6); return; }

  const lastRow = Math.max(sh.getLastRow(), 1);
  const lastCol = Math.max(sh.getLastColumn(), 1);
  const vals = sh.getRange(1, 1, lastRow, lastCol).getValues();
  const nonEmpty = function(r){
    let n = 0;
    for (let c = 0; c < lastCol; c++){ if (String(vals[r - 1][c] == null ? '' : vals[r - 1][c]).trim() !== '') n++; }
    return n;
  };

  sh.setHiddenGridlines(true);

  // 1行目=タイトルバー
  brandBar_(sh, 1, lastCol, 13);
  sh.setRowHeight(1, 34);

  // 1行目が実質「表ヘッダー」(3セル以上埋まっている)場合は、2行目をヘッダー扱いせずデータ行にする
  // （00=結合タイトル1セル→直下は表ヘッダー / 12=1行目自体が表ヘッダー→直下はデータ）
  let prevKind = (nonEmpty(1) <= 2) ? 'title' : 'data';
  for (let r = 2; r <= lastRow; r++){
    const n = nonEmpty(r);
    if (n === 0){
      sh.getRange(r, 1, 1, lastCol).setBackground(BRAND3.PAGE);
      prevKind = 'blank';
    } else if (n === 1){
      // セクション帯（例: 毎日の運用手順）
      brandBar_(sh, r, lastCol, 11);
      sh.setRowHeight(r, 28);
      prevKind = 'band';
    } else if (prevKind === 'band' || prevKind === 'title'){
      // 帯・タイトル直下の複数列行=表ヘッダー
      brandLabelRow_(sh, r, lastCol);
      sh.setRowHeight(r, 26);
      prevKind = 'header';
    } else {
      // 内容行=白
      sh.getRange(r, 1, 1, lastCol)
        .setBackground(BRAND3.WHITE).setVerticalAlignment('middle').setWrap(true);
      prevKind = 'data';
    }
  }

  // 使用域の外枠＋周囲をページ地色に
  const rng = sh.getRange(1, 1, lastRow, lastCol);
  rng.setBorder(true, true, true, true, false, false, BRAND3.CARD, SpreadsheetApp.BorderStyle.SOLID);
  const maxR = Math.min(sh.getMaxRows(), lastRow + 20);
  const maxC = Math.min(sh.getMaxColumns(), lastCol + 5);
  if (maxR > lastRow) sh.getRange(lastRow + 1, 1, maxR - lastRow, maxC).setBackground(BRAND3.PAGE);
  if (maxC > lastCol) sh.getRange(1, lastCol + 1, lastRow, maxC - lastCol).setBackground(BRAND3.PAGE);

  SpreadsheetApp.flush();
  ss.toast('ブランド化を適用しました: ' + sheetName, 'ブランド化 完了', 6);
}

/* ============================================================
 * 表型（09_ルート別メール正本 / 06_対応ログ）
 *   1行目=濃紺ヘッダー＋黄下線＋固定表示。データ行の縞は条件付き書式
 *   （行番号ベース×A列非空）なので、並べ替え・追記でも自動追従し、
 *   手動で塗られた既存セル色は消さない（データ背景は塗らない）。
 * ========================================================== */
function brandThemeTable_(sheetName, opts){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(sheetName);
  if (!sh){ ss.toast('シートが見つかりません: ' + sheetName, 'ブランド化', 6); return; }
  const o = opts || {};

  const lastRow = Math.max(sh.getLastRow(), 2);
  const lastCol = Math.max(sh.getLastColumn(), 1);
  const L = brandColLetter_(lastCol);

  sh.setHiddenGridlines(true);
  brandBar_(sh, 1, lastCol, 10);
  sh.getRange(1, 1, 1, lastCol).setHorizontalAlignment('center');
  sh.setRowHeight(1, 32);

  const end = lastRow + (o.zebraMargin || 100); // 追記・並べ替えに備えた余裕
  brandUpsertCfRules_(sh, [
    { formula: '=AND($A2<>"",ISEVEN(ROW()))', rangeA1: 'A2:' + L + end, bg: BRAND3.ZEBRA }
  ]);

  SpreadsheetApp.flush();
  ss.toast('ブランド化を適用しました: ' + sheetName, 'ブランド化 完了', 6);
}

/* ============================================================
 * 02_本日/翌日対応リスト（スピル画面）
 *   A2のスピル数式・P列チェックボックス・入力規則は不触。
 *   ヘッダーは setOneListFormula_ が値のみ再設定するため書式は残る。
 *   縞・アラート強調は条件付き書式（スピル行数の増減に自動追従）。
 * ========================================================== */
function brandTheme02_(sheetName){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(sheetName);
  if (!sh){ ss.toast('シートが見つかりません: ' + sheetName, 'ブランド化', 6); return; }

  const lastCol = Math.max(sh.getLastColumn(), 16); // A:O=スピル + P=対応画面へ
  const L = brandColLetter_(lastCol);

  sh.setHiddenGridlines(true);
  brandBar_(sh, 1, lastCol, 10);
  sh.getRange(1, 1, 1, lastCol).setHorizontalAlignment('center');
  sh.setRowHeight(1, 32);

  // P列チェックボックス（2〜301行）: 中央寄せのみ（値・入力規則は不触）
  sh.getRange(2, 16, 300, 1).setHorizontalAlignment('center').setVerticalAlignment('middle');

  brandUpsertCfRules_(sh, [
    // 縞（データがある行のみ）
    { formula: '=AND($A2<>"",ISEVEN(ROW()))', rangeA1: 'A2:' + L + '301', bg: BRAND3.ZEBRA },
    // アラート: I列（やること）の要確認2種を黄バッジ強調（I〜J列のみ着色）
    { formula: '=OR($I2="除外申請確認",$I2="初動漏れ確認")', rangeA1: 'I2:J301',
      bg: BRAND3.YELLOW, fontColor: BRAND3.NAVY, bold: true }
  ]);

  SpreadsheetApp.flush();
  ss.toast('ブランド化を適用しました: ' + sheetName, 'ブランド化 完了', 6);
}

/* ============================================================
 * 01_顧客ステータス管理（データ台帳・大型）
 *   ヘッダー文言はGoogle連絡先同期/KPI/社長対応/重複管理が名前検出で使うため
 *   一切変更しない（書式のみ）。データ行の背景は塗らない
 *   （手動の色分けを保護）。縞・KPIアラート強調は条件付き書式。
 * ========================================================== */
function brandTheme01_(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName('01_顧客ステータス管理');
  if (!sh){ ss.toast('シートが見つかりません: 01_顧客ステータス管理', 'ブランド化', 6); return; }

  const lastRow = Math.max(sh.getLastRow(), 2);
  const lastCol = Math.max(sh.getLastColumn(), 32);
  const L = brandColLetter_(lastCol);

  sh.setHiddenGridlines(true);
  brandBar_(sh, 1, lastCol, 9);
  sh.getRange(1, 1, 1, lastCol).setHorizontalAlignment('center');
  sh.setRowHeight(1, 36);

  const defs = [
    // 縞（顧客名C列が入っている行のみ・並べ替えに追従）
    { formula: '=AND($C2<>"",ISEVEN(ROW()))', rangeA1: 'A2:' + L + (lastRow + 500), bg: BRAND3.ZEBRA }
  ];
  // KPIアラート列（ヘッダー名で動的検出・列位置固定に依存しない）
  const header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  const alertIdx = header.indexOf('KPIアラート');
  if (alertIdx >= 0){
    const AL = brandColLetter_(alertIdx + 1);
    defs.push({ formula: '=LEN($' + AL + '2)>0', rangeA1: AL + '2:' + AL + (lastRow + 500),
      bg: BRAND3.YELLOW, fontColor: BRAND3.NAVY, bold: true });
  }
  brandUpsertCfRules_(sh, defs);

  SpreadsheetApp.flush();
  ss.toast('ブランド化を適用しました: 01_顧客ステータス管理', 'ブランド化 完了', 6);
}

/* ============================================================
 * 11_KPIダッシュボード（再構築型・要注意）
 *   refreshKpiDashboard は clearContents（値のみ削除・書式保持）→再書込のため、
 *   固定位置（1〜5行）は静的書式でよい。位置が変動するセクション
 *   （■見出し・その直下のヘッダー行）は条件付き書式で値に追従させる。
 * ========================================================== */
function brandTheme11_(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName('11_KPIダッシュボード');
  if (!sh){ ss.toast('シートが見つかりません: 11_KPIダッシュボード', 'ブランド化', 6); return; }

  const lastCol = Math.max(sh.getLastColumn(), 10);
  const L = brandColLetter_(lastCol);

  sh.setHiddenGridlines(true);

  // 固定部（writeKpiDashboard_の出力位置は1〜5行で不変）
  sh.getRange('A1').setBackground(BRAND3.NAVY).setFontColor(BRAND3.WHITE).setFontWeight('bold')
    .setFontSize(12).setVerticalAlignment('middle').setWrap(true);
  sh.getRange(1, 2, 1, 4).setBackground(BRAND3.LABEL).setFontColor(BRAND3.NAVY).setFontWeight('bold')
    .setFontSize(10).setVerticalAlignment('middle').setWrap(true);
  sh.getRange(1, 1, 1, 5).setBorder(null, null, true, null, null, null, BRAND3.YELLOW, SpreadsheetApp.BorderStyle.SOLID_THICK);
  sh.setRowHeight(1, 32);
  sh.getRange(2, 2, 1, 4).setBackground(BRAND3.WHITE);
  // KPIカード（4行目ラベル/5行目値）
  sh.getRange(4, 1, 1, 10).setBackground(BRAND3.LABEL).setFontColor(BRAND3.NAVY).setFontWeight('bold')
    .setFontSize(10).setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true);
  sh.getRange(5, 1, 1, 10).setBackground(BRAND3.WHITE).setFontSize(12).setFontWeight('bold')
    .setHorizontalAlignment('center').setVerticalAlignment('middle');
  sh.setRowHeight(4, 30); sh.setRowHeight(5, 30);

  // 変動部（7行目以降）: 値に追従する条件付き書式
  brandUpsertCfRules_(sh, [
    // ■で始まる行=セクション見出し（濃紺×白）
    { formula: '=LEFT($A7,1)="■"', rangeA1: 'A7:' + L + '300',
      bg: BRAND3.NAVY, fontColor: BRAND3.WHITE, bold: true },
    // ■見出しの直下の行=表ヘッダー（薄青×濃紺）
    { formula: '=AND($A7<>"",LEFT(INDIRECT("A"&ROW()-1),1)="■")', rangeA1: 'A7:' + L + '300',
      bg: BRAND3.LABEL, fontColor: BRAND3.NAVY, bold: true }
  ]);

  SpreadsheetApp.flush();
  ss.toast('ブランド化を適用しました: 11_KPIダッシュボード（更新後も自動追従）', 'ブランド化 完了', 6);
}
