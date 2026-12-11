/* ============================================================
 * lead_original_info_20260804.js — 03_顧客対応画面へ「反響時の申告・注意」を追加
 *
 * 【目的】
 *   電話が急につながったときに、03画面の上半分だけで
 *     ・なぜ査定依頼をしたのか（査定理由）
 *     ・今、物件がどのような状態なのか（物件状況）
 *     ・依頼者と物件がどのような関係なのか（名義関係）
 *   を把握できるようにする。
 *
 * 【元データ（01_顧客ステータス管理）】
 *   AG列 査定理由原文 / AH列 物件状況原文 / AI列 物件との関係原文
 *   ★AI は列記号であって「AI査定額」ではない。
 *   ★AK列（取込メモ）は再解析しない。AG/AH/AI の正式列だけを直接参照する。
 *   ★原文を要約・分類・正規化しない。表示専用で、元データへ書き戻さない。
 *
 * 【03のレイアウト前提（design_v3.js のダンプ確定値）】
 *   1=タイトル(A1:M1) / 2,4=L:M列バッジ(通電分類 M2 / ルートキー M4) / 3=①見出し(A3:M3)
 *   5〜11=顧客情報3カード（左A:C 中E:F 右H:K。J5=禁止トークのラベル・K5=その値）
 *   13〜19=アクション欄 / 21=②見出し / 23〜40=メール欄
 *   → 右カード内の J6:K8 が未使用のため、既存セルを一切動かさずに追加できる。
 *
 * 【この追加で触るセルは J4:K4 と J6:J8 / K6:K8 だけ】
 *   B5:B10（顧客選択・担当者・メモ・次回日上書き・対応結果・番号誤り）、
 *   F7/F8（売却理由・対応段階）、I7/I9（通電状況・次回対応日）、M2/M4（通電分類・ルートキー）、
 *   Z1/Z2:Z1000（顧客キー・候補）、13行目以降のアクション欄とメール欄には触れない。
 *
 * 【実行方法】
 *   本番反映時に migrate03AddLeadOriginalInfo_20260804() をエディタから1回だけ実行する。
 *   何度実行しても同じ結果になる（冪等）。自動実行しない・トリガーも登録しない。
 *   事前確認は verify03LeadOriginalInfo_20260804()（読み取り専用）で行える。
 * ========================================================== */

/* 01側の元列（表示は短縮名。列名そのものは変更しない） */
var LOI_SRC_COLS = {
  key:    'AF',   // 完全キー（Z1と突き合わせる）
  reason: 'AG',   // 査定理由原文
  state:  'AH',   // 物件状況原文
  rel:    'AI'    // 物件との関係原文（AI査定額ではない）
};

/* 03へ追加するブロックの正本定義。セットアップ・修復・migration はすべてこれを見る。 */
var LOI_BLOCK_03 = {
  headCell:  'J4',
  headRange: 'J4:K4',
  headText:  '反響時の申告・注意',
  /* J5:K5（禁止トーク）は既存のまま。触らない。 */
  keepCells: ['J5', 'K5'],
  rows: [
    { label: 'J6', value: 'K6', text: '査定理由', col: LOI_SRC_COLS.reason, minHeight: 44 },
    { label: 'J7', value: 'K7', text: '物件状況', col: LOI_SRC_COLS.state,  minHeight: 26 },
    { label: 'J8', value: 'K8', text: '名義関係', col: LOI_SRC_COLS.rel,    minHeight: 26 }
  ],
  minWidthJ: 92,    // ラベル4文字が1行で収まる幅
  minWidthK: 230    // 原文が1〜2行で読める幅
};

/** 03に入れるXLOOKUP数式（選択中の顧客キーは現在仕様どおり $Z$1）。
 *   見つからない場合は空文字。「未入力」「不明」「—」は入れない。 */
function loiFormula_(srcCol){
  return '=XLOOKUP($Z$1,' + "'" + SHEET_STATUS + "'!$" + LOI_SRC_COLS.key + ':$' + LOI_SRC_COLS.key
       + ",'" + SHEET_STATUS + "'!$" + srcCol + ':$' + srcCol + ',"")';
}

/** このブロックの正本（セル→入れるべき内容）を返す。純粋関数・読み取りなし。 */
function loiExpected03_(){
  var out = [{ a1: LOI_BLOCK_03.headCell, kind: 'text', want: LOI_BLOCK_03.headText }];
  LOI_BLOCK_03.rows.forEach(function(r){
    out.push({ a1: r.label, kind: 'text',    want: r.text });
    out.push({ a1: r.value, kind: 'formula', want: loiFormula_(r.col) });
  });
  return out;
}

/** 数式の比較用に空白と全角空白を詰める（改行してあっても同じ数式とみなす）。 */
function loiNorm_(s){
  return String(s == null ? '' : s).replace(/[\s　]+/g, '');
}

/** 既存の結合セルと衝突しないか（J4:K4を結合してよいか）。 */
function loiMergeSafe_(sh){
  var target = sh.getRange(LOI_BLOCK_03.headRange);
  var merges = sh.getRange('A1:M60').getMergedRanges();
  for (var i = 0; i < merges.length; i++){
    var m = merges[i];
    if (m.getA1Notation() === target.getA1Notation()) return true;      // 既に同じ結合＝冪等
    var sameRow = (m.getRow() <= 4 && m.getLastRow() >= 4);
    var overlapCol = !(m.getLastColumn() < 10 || m.getColumn() > 11);   // J=10 / K=11
    if (sameRow && overlapCol) return false;                            // 別の結合と重なる
  }
  return true;
}

/**
 * 03へ「反響時の申告・注意」ブロックを差分追加する（冪等）。
 *   ・J4:K4 と J6:J8 / K6:K8 以外は書き換えない
 *   ・対象セルに別の内容が入っている場合は上書きせずスキップして報告する
 *   ・行高とJ:K列幅は「不足しているときだけ」広げる（縮めない）
 *   ・B5:B10・チェックボックス・メール数式・顧客データには触れない
 *   ・トリガーを追加しない／自動実行しない
 * @return {{applied:string[], skipped:string[], already:string[]}}
 */
function migrate03AddLeadOriginalInfo_20260804(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh) throw new Error('シートが見つかりません: ' + SHEET_ACTION);

  var applied = [], skipped = [], already = [];
  var expect = loiExpected03_();

  expect.forEach(function(e){
    var rg = sh.getRange(e.a1);
    var curF = rg.getFormula(), curV = String(rg.getValue() == null ? '' : rg.getValue());
    if (e.kind === 'formula'){
      if (loiNorm_(curF) === loiNorm_(e.want)){ already.push(e.a1); return; }
      if (curF || curV){ skipped.push(e.a1 + '（既存の内容あり: ' + (curF || curV).slice(0, 40) + '）'); return; }
      rg.setFormula(e.want); applied.push(e.a1);
    } else {
      if (curV === e.want){ already.push(e.a1); return; }
      if (curF || curV){ skipped.push(e.a1 + '（既存の内容あり: ' + (curF || curV).slice(0, 40) + '）'); return; }
      rg.setValue(e.want); applied.push(e.a1);
    }
  });

  /* ---- 書式（既存デザイン体系に合わせる。値・数式はここでは触らない） ---- */
  // 見出し: 濃紺地＋白文字＋下に黄色の太罫線（既存の小見出しと同じ体系）
  var head = sh.getRange(LOI_BLOCK_03.headRange);
  head.setBackground(BRAND3.NAVY).setFontColor(BRAND3.WHITE).setFontWeight('bold')
      .setFontSize(10).setHorizontalAlignment('left').setVerticalAlignment('middle');
  head.setBorder(null, null, true, null, null, null, BRAND3.YELLOW, SpreadsheetApp.BorderStyle.SOLID_THICK);
  if (loiMergeSafe_(sh) && !head.isPartOfMerge()) head.merge();

  // ラベル（薄青・太字・左寄せ）と値（白・折り返し・上下中央＝既存の参照値セルと同じ）
  var labels = LOI_BLOCK_03.rows.map(function(r){ return r.label; }).join(',');
  sh.getRangeList(labels.split(',')).setBackground(BRAND3.LABEL).setFontWeight('bold')
    .setFontSize(10).setHorizontalAlignment('left').setVerticalAlignment('middle');
  var vals = LOI_BLOCK_03.rows.map(function(r){ return r.value; });
  sh.getRangeList(vals).setBackground(BRAND3.WHITE).setFontSize(10)
    .setHorizontalAlignment('left').setVerticalAlignment('middle').setWrap(true);
  sh.getRange('J6:K8').setBorder(true, true, true, true, true, true,
    BRAND3.CARD, SpreadsheetApp.BorderStyle.SOLID);

  // 行高・列幅は不足時のみ広げる（下の入力欄は行位置が固定なので押し下げない）
  LOI_BLOCK_03.rows.forEach(function(r){
    var row = Number(r.value.replace(/\D/g, ''));
    if (sh.getRowHeight(row) < r.minHeight) sh.setRowHeight(row, r.minHeight);
  });
  if (sh.getColumnWidth(10) < LOI_BLOCK_03.minWidthJ) sh.setColumnWidth(10, LOI_BLOCK_03.minWidthJ);
  if (sh.getColumnWidth(11) < LOI_BLOCK_03.minWidthK) sh.setColumnWidth(11, LOI_BLOCK_03.minWidthK);

  SpreadsheetApp.flush();
  Logger.log('migrate03AddLeadOriginalInfo_20260804: 追加=' + (applied.join(',') || 'なし')
    + ' / 既に正 =' + (already.join(',') || 'なし')
    + ' / スキップ=' + (skipped.join(' | ') || 'なし'));
  return { applied: applied, skipped: skipped, already: already };
}

/**
 * 追加ブロックが正しく入っているかを確認する（読み取り専用・書き込み一切なし）。
 * @return {{ok:boolean, detail:Array}}
 */
function verify03LeadOriginalInfo_20260804(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh) return { ok: false, detail: [['シートなし', SHEET_ACTION]] };
  var detail = [], ok = true;
  loiExpected03_().forEach(function(e){
    var rg = sh.getRange(e.a1);
    var cur = e.kind === 'formula' ? rg.getFormula() : String(rg.getValue() == null ? '' : rg.getValue());
    var hit = loiNorm_(cur) === loiNorm_(e.want);
    if (!hit) ok = false;
    detail.push([e.a1, hit ? 'OK' : 'NG', cur.slice(0, 60)]);
  });
  // 触ってはいけないセルが残っているかの確認（値の中身は見ない）
  LOI_BLOCK_03.keepCells.forEach(function(a1){
    detail.push([a1 + '(禁止トーク・不変)', sh.getRange(a1).getFormula() || sh.getRange(a1).getValue() ? '存在' : '空', '']);
  });
  Logger.log(JSON.stringify(detail));
  return { ok: ok, detail: detail };
}
