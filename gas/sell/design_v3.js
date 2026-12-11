/* ============================================================
 * design_v3.js — 03_顧客対応画面 ハウスドゥブランド化 V3（書式のみ・新設）
 *
 * 【絶対制約（2026-07-03 承認条件）】
 *   - 書式変更のみ。以下のAPIは一切使わない:
 *     setValue / setValues / setFormula / setFormulas / clearContent / clear /
 *     insertRow* / deleteRow* / insertColumn* / deleteColumn* /
 *     merge / breakApart / insertCheckboxes / removeCheckboxes /
 *     setDataValidation / clearDataValidations / setNumberFormat / copyTo
 *   - 値・数式・結合・入力規則・チェックボックス・行列構成は不変。
 *   - Z/AA列（B5プルダウン候補: Z2:Z135=表示名 / AA=完全キー）には書式含め一切触れない。
 *   - 既存関数（onEdit/handleAction_/applyAction_/RULES/writeLog_/refreshRecentHistory_ ほか）は不変更。
 *   - restoreMailArea() は現レイアウトと不整合のため呼ばない。
 *   - アクション名セル・ラベル文言は変更しない（onEditが完全一致照合するため）。
 *
 * 【使用する書式API（ホワイトリスト）】
 *   setBackground(s) / setFontColor / setFontWeight / setFontSize /
 *   setHorizontalAlignment / setVerticalAlignment / setWrap / setBorder /
 *   setRowHeight / setColumnWidth(E列のみ) / setHiddenGridlines
 *   ※読み取り（getValue/getRange等）は位置特定のためのみ使用。
 *
 * 【レイアウト前提（2026-07-03 実測ダンプ確定）】
 *   1=タイトル(A1:M1) / 2,4=L:M列バッジ(通電分類/ルートキー) / 3=①見出し(A3:M3)
 *   5〜11=顧客情報3カード(左A:C 中E:F 右H:K) / 13〜19=アクション欄(A:B,D:E,G:H)
 *   21=②見出し(A21:M21) / 23=宛先 / 24=件名 / 26=本文ラベル / 27〜40=本文(A27:M40結合)
 *   42=GmailボタンK42:M42 / 43=④履歴見出し / 44=履歴ヘッダ / 45〜54=履歴10行
 *
 * 実行はエディタから（メニュー登録しない＝onOpen不変更）:
 *   applyCustomerScreenDesignV3Test  … テストシート「03_UI改修テスト」にのみ適用
 *   applyCustomerScreenDesignV3Main  … 本番03へ適用（承認後のみ実行すること）
 * ========================================================== */

/* ハウスドゥブランド配色（社内掲示物準拠） */
const BRAND3 = {
  NAVY:   '#1f3864', // 濃紺（既存コード定数と同一・修復関数再実行でも色ズレしない）
  YELLOW: '#ffd633', // ブランド黄（見出し下の黄色ライン）
  LABEL:  '#dce6f5', // ラベル・帯（薄い青グレー）
  PAGE:   '#eef1f5', // ページ地色（カード外）
  CARD:   '#c8d0dd', // カード枠線
  LINE:   '#e2e6ee', // 表の薄い横罫線
  WHITE:  '#ffffff',
  GREEN:  '#2e9e4f', // Gmailボタン（04見本の「登録する」風）
  HINT:   '#777777', // 注記グレー
  ZEBRA:  '#f4f7fc', // 履歴の縞
  BTN_FILL:  '#e9f0fa', // アクションボタン地（薄青）
  BTN_EDGE:  '#b7c9e3', // アクションボタン枠（1px）
  BTN_SHADE: '#8fa9cd'  // アクションボタン下エッジ（2px・押せる感）
};

const V3_TEST_SHEET = '03_UI改修テスト';

/** テストシートにのみ適用（本番03には触れない） */
function applyCustomerScreenDesignV3Test(){
  applyCustomerScreenDesignV3_(V3_TEST_SHEET);
}

/** 本番03へ適用（ユーザー承認後のみ実行・直前にシート複製バックアップを手動作成しておくこと） */
function applyCustomerScreenDesignV3Main(){
  applyCustomerScreenDesignV3_(SHEET_ACTION);
}

/**
 * 03画面ブランド化の本体（書式のみ・冪等・シート名引数）。
 * @param {string} sheetName 適用先シート名
 */
function applyCustomerScreenDesignV3_(sheetName){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(sheetName);
  if (!sh){ ss.toast('シートが見つかりません: ' + sheetName, 'V3デザイン適用', 6); return; }

  const B = BRAND3;
  const SOLID = SpreadsheetApp.BorderStyle.SOLID;
  const THICK = SpreadsheetApp.BorderStyle.SOLID_THICK;
  const MEDIUM = SpreadsheetApp.BorderStyle.SOLID_MEDIUM;

  /* 枠線ヘルパ: 外枠のみカード色（内側の既存罫線はリセット） */
  const box = function(a1){
    const rng = sh.getRange(a1);
    rng.setBorder(false, false, false, false, false, false);
    rng.setBorder(true, true, true, true, false, false, B.CARD, SOLID);
  };
  /* 見出し帯ヘルパ: 濃紺地＋白太字＋黄色の太い下線 */
  const navyBar = function(a1, fontSize){
    sh.getRange(a1)
      .setBackground(B.NAVY).setFontColor(B.WHITE).setFontWeight('bold')
      .setFontSize(fontSize || 11)
      .setHorizontalAlignment('left').setVerticalAlignment('middle').setWrap(true);
    sh.getRange(a1).setBorder(null, null, true, null, null, null, B.YELLOW, THICK);
  };
  /* ラベルセルヘルパ */
  const label = function(a1, vAlign){
    sh.getRange(a1)
      .setBackground(B.LABEL).setFontColor(B.NAVY).setFontWeight('bold')
      .setFontSize(10).setHorizontalAlignment('left')
      .setVerticalAlignment(vAlign || 'middle').setWrap(true);
  };

  /* ---- 0. 全体 ---- */
  sh.setHiddenGridlines(true);

  /* ---- 1. タイトルバー（1行目）＋バッジ行（2・4行） ---- */
  navyBar('A1:M1', 14);
  sh.setRowHeight(1, 34);

  sh.getRange('A2:K2').setBackground(B.PAGE);
  label('L2'); sh.getRange('M2').setBackground(B.WHITE).setFontSize(10)
    .setHorizontalAlignment('left').setVerticalAlignment('middle').setWrap(true);
  box('L2:M2');
  sh.setRowHeight(2, 26);

  /* ---- 2. ①見出し（3行目）＋ルートキーバッジ（4行目） ---- */
  navyBar('A3:M3', 11);
  sh.setRowHeight(3, 30);

  sh.getRange('A4:K4').setBackground(B.PAGE);
  label('L4'); sh.getRange('M4').setBackground(B.WHITE).setFontSize(10)
    .setHorizontalAlignment('left').setVerticalAlignment('middle').setWrap(true);
  box('L4:M4');
  sh.setRowHeight(4, 26);

  /* ---- 3. 顧客情報3カード（5〜11行） ---- */
  // カード内部を白に（値・数式は不触）
  sh.getRange('A5:C11').setBackground(B.WHITE).setVerticalAlignment('middle').setWrap(true);
  sh.getRange('E5:F11').setBackground(B.WHITE).setVerticalAlignment('middle').setWrap(true);
  sh.getRange('H5:K11').setBackground(B.WHITE).setVerticalAlignment('middle').setWrap(true);
  // ガター・余白をページ地色に
  sh.getRange('D5:D11').setBackground(B.PAGE);
  sh.getRange('G5:G11').setBackground(B.PAGE);
  sh.getRange('L5:M11').setBackground(B.PAGE);

  // ラベル（左カード A5:A9 / 中カード E5:E11 / 右カード H5:H11・J5）
  label('A5:A9');
  label('E5:E11');
  label('H5:H11');
  label('J5'); // 「禁止トーク」: 実測で太字漏れ＋白地だったのを他ラベルと統一

  // 値セル
  sh.getRange('B5:B9').setFontSize(11).setHorizontalAlignment('left').setVerticalAlignment('middle').setWrap(true);
  sh.getRange('B5').setFontWeight('bold'); // 選択中顧客は強調
  sh.getRange('F5:F11').setFontSize(11).setHorizontalAlignment('left').setVerticalAlignment('middle').setWrap(true);
  sh.getRange('I5:I11').setFontSize(11).setHorizontalAlignment('left').setVerticalAlignment('middle').setWrap(true);
  sh.getRange('K5:K11').setFontSize(11).setHorizontalAlignment('left').setVerticalAlignment('middle').setWrap(true);

  // 注記（C列グレー小字）
  sh.getRange('C6:C9').setFontColor(B.HINT).setFontSize(9).setWrap(true).setVerticalAlignment('middle');

  // カード外枠
  box('A5:C11'); box('E5:F11'); box('H5:K11');
  for (let r = 5; r <= 11; r++) sh.setRowHeight(r, 26);

  /* ---- 4. スペーサー（12行） ---- */
  sh.getRange('A12:M12').setBackground(B.PAGE);
  sh.setRowHeight(12, 12);

  /* ---- 5. アクション欄（13〜19行・3ブロック）: 1アクション=1ボタン風（案A・立体エッジ） ----
   * PANEL_BLOCKS（コード.js定数）を参照。名前セルの文言・CB・入力規則は不触。
   * ボタン表現: 名前+CBの2セルを同色BTN_FILLで塗り、枠BTN_EDGE(1px)+下辺BTN_SHADE(MEDIUM)で立体感。
   * 罫線の適用順が重要: box(外枠)→ボタン枠→見出し黄下線（後勝ちで上書きされるため）。 */
  PANEL_BLOCKS.forEach(function(blk){
    // ブロック全体の外枠（先に引いて内側罫線をリセット）
    const blockA1 = sh.getRange(PANEL_HEADER_ROW, blk.col, PANEL_END - PANEL_HEADER_ROW + 1, 2).getA1Notation();
    box(blockA1);
    // 見出し（2列ぶん）: 濃紺
    const head = sh.getRange(PANEL_HEADER_ROW, blk.col, 1, 2);
    head.setBackground(B.NAVY).setFontColor(B.WHITE).setFontWeight('bold')
      .setFontSize(11).setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true);
    // ボタン行: 名前+CBを1ボタンとして装飾（下エッジ濃色=押せる感）
    for (let i = 0; i < blk.names.length; i++){
      const btn = sh.getRange(PANEL_START + i, blk.col, 1, 2);
      btn.setBackground(B.BTN_FILL);
      btn.setBorder(true, true, true, true, false, false, B.BTN_EDGE, SOLID);
      btn.setBorder(null, null, true, null, null, null, B.BTN_SHADE, MEDIUM);
    }
    // アクション名: 中央寄せ紺太字（ボタンラベル風・文言は不変更）
    sh.getRange(PANEL_START, blk.col, blk.names.length, 1)
      .setFontColor(B.NAVY).setFontWeight('bold').setFontSize(10)
      .setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true);
    // チェックボックス列: 中央（塗りはボタン装飾で設定済み）
    sh.getRange(PANEL_START, blk.cbCol, blk.names.length, 1)
      .setHorizontalAlignment('center').setVerticalAlignment('middle');
    // 見出しの黄下線は最後に再適用（ボタン枠との共有辺を黄で確定させる）
    head.setBorder(null, null, true, null, null, null, B.YELLOW, THICK);
  });
  // ガター・余白
  sh.getRange('C13:C19').setBackground(B.PAGE);
  sh.getRange('F13:F19').setBackground(B.PAGE);
  sh.getRange('I13:M19').setBackground(B.PAGE);
  sh.setRowHeight(PANEL_HEADER_ROW, 30);
  for (let r = PANEL_START; r <= PANEL_END; r++) sh.setRowHeight(r, 36); // ボタン風の余白＋スマホタップ対応

  /* ---- 6. スペーサー（20行） ---- */
  sh.getRange('A20:M20').setBackground(B.PAGE);
  sh.setRowHeight(20, 12);

  /* ---- 7. メール作成カード（21〜42行） ---- */
  navyBar('A21:M21', 11);
  sh.setRowHeight(21, 30);

  // カード内スペーサー行（白）
  sh.getRange('A22:M22').setBackground(B.WHITE);
  sh.getRange('A25:M25').setBackground(B.WHITE);
  sh.getRange('A41:M41').setBackground(B.WHITE);

  // ラベル
  label('A23'); label('A24'); label('A26', 'top');
  sh.getRange('B26:M26').setBackground(B.WHITE);

  // 値（B23:M23結合 / B24:M24結合 / A27:M40結合 — 結合・数式は不触、書式のみ）
  sh.getRange('B23:M23').setBackground(B.WHITE).setFontSize(11)
    .setHorizontalAlignment('left').setVerticalAlignment('middle').setWrap(true);
  sh.getRange('B24:M24').setBackground(B.WHITE).setFontSize(11)
    .setHorizontalAlignment('left').setVerticalAlignment('middle').setWrap(true);
  sh.getRange('A27:M40').setBackground(B.WHITE).setFontSize(11)
    .setHorizontalAlignment('left').setVerticalAlignment('top').setWrap(true);

  // Gmailボタン（K42:M42・HYPERLINK数式は不触）: 緑ボタン風
  sh.getRange('A42:J42').setBackground(B.WHITE);
  sh.getRange('K42:M42').setBackground(B.GREEN).setFontColor(B.WHITE).setFontWeight('bold')
    .setFontSize(11).setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true);
  sh.setRowHeight(42, 36);

  // メールカード全体の外枠（見出し行の黄下線はnavyBarで設定済みのため上書きしない:
  //   box()は内側罫線をリセットするので、外枠→黄下線の順に再適用する）
  box('A21:M42');
  sh.getRange('A21:M21').setBorder(null, null, true, null, null, null, B.YELLOW, THICK);

  /* ---- 8. 直近対応履歴（位置はラベル検出・現状43行〜） ---- */
  let sec = -1;
  const lastRow = sh.getLastRow();
  const colA = sh.getRange(1, 1, lastRow, 1).getValues(); // 読み取りのみ
  for (let i = 0; i < colA.length; i++){
    if (/直近対応履歴/.test(String(colA[i][0] || ''))){ sec = i + 1; break; }
  }
  if (sec > 0){
    navyBar('A' + sec + ':M' + sec, 11);
    sh.setRowHeight(sec, 30);

    // ヘッダ行（sec+1〜sec+4の範囲で『日時』を探す。読み取りのみ）
    let hdr = -1;
    for (let r = sec; r <= Math.min(sec + 4, lastRow); r++){
      if (String(sh.getRange(r, 1).getValue() || '').replace(/\s/g, '') === '日時'){ hdr = r; break; }
    }
    if (hdr > 0){
      sh.getRange(hdr, 1, 1, 10)
        .setBackground(B.LABEL).setFontColor(B.NAVY).setFontWeight('bold')
        .setFontSize(10).setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true);
      sh.getRange(hdr, 11, 1, 3).setBackground(B.WHITE);
      sh.setRowHeight(hdr, 26);

      const ds = hdr + 1;
      if (ds + 9 <= sh.getMaxRows()){
        const data = sh.getRange(ds, 1, 10, 13);
        data.setBackground(B.WHITE).setFontSize(10).setVerticalAlignment('middle');
        // 縞模様（静的・値非依存。refreshRecentHistory_のclearContentでは消えない）
        for (let r = ds; r <= ds + 9; r++){
          if ((r - ds) % 2 === 1) sh.getRange(r, 1, 1, 10).setBackground(B.ZEBRA);
          sh.setRowHeight(r, 40);
        }
        // 長文列は折返し＋上寄せ（E=送信メール/方向性, F=メモ, H=次回対応内容）
        sh.getRange(ds, 5, 10, 1).setWrap(true).setVerticalAlignment('top');
        sh.getRange(ds, 6, 10, 1).setWrap(true).setVerticalAlignment('top');
        sh.getRange(ds, 8, 10, 1).setWrap(true).setVerticalAlignment('top');
        // データ部: 外枠＋薄い横罫線
        const dr = sh.getRange(ds, 1, 10, 10);
        dr.setBorder(false, false, false, false, false, false);
        dr.setBorder(true, true, true, true, false, true, B.LINE, SOLID);
        // 履歴カード全体の外枠＋見出しの黄下線を再適用
        box('A' + sec + ':M' + (ds + 9));
        sh.getRange('A' + sec + ':M' + sec).setBorder(null, null, true, null, null, null, B.YELLOW, THICK);
        // カード下の余白
        if (ds + 10 <= 60) sh.getRange(ds + 10, 1, Math.max(1, 60 - (ds + 9)), 13).setBackground(B.PAGE);
      }
    }
  }

  /* ---- 9. 周辺をページ地色に（Z/AA列は不触） ---- */
  sh.getRange('N1:Y60').setBackground(B.PAGE); // Z列(26)以降には触れない

  /* ---- 10. 列幅（承認済みのE列のみ: 64→104。CB中央寄せのため見た目影響なし） ---- */
  sh.setColumnWidth(5, 104);

  SpreadsheetApp.flush();
  ss.toast('ブランドデザインV3を適用しました: ' + sheetName, 'V3デザイン適用 完了', 6);
}
