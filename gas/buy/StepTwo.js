/**
 * !!! このファイルは build_prod.js が生成しています。直接編集しないでください !!!
 *   生成元: StepTwo.gs
 *   生成物を直すときは、元ファイルか build_prod.js を直して再生成します。
 */

/**
 * StepTwo.gs  ―  06から01/04/12へ展開する判定（Phase A：読み取り専用）
 *
 * Phase A の役割は「何が起きるかを見せること」だけ。
 * このファイルには書込み系APIを一切持たせない。
 *   setValue / setValues / appendRow / setFormula / clear / delete / insert /
 *   setNumberFormat / setDataValidation / insertSheet / deleteSheet
 * のいずれも使わない。実書込みは Phase B で別途実装する。
 *
 * v11本体（BuyerHearing_Prod.gs）と MailIngest.gs は無改修。
 * MailIngest.gs の純粋関数（normalizePhone_ / toHalfWidth_ / blankIfDash_）だけ再利用する。
 * GASは全ファイルがグローバルスコープを共有するため、同一プロジェクトに置けば参照できる。
 */

'use strict';

// ============================================================
// 環境ガード（MailIngest.gs と同じ規約。独立したリテラルで持つ）
// ============================================================

var S2_ENV = Object.freeze({
  TARGET_SPREADSHEET_ID: '1TFAfr5UqnW_xK0JtG-XvtAzpIveva4VJ6IU8Uunw_aY',
  PRODUCTION_SPREADSHEET_ID: '1TFAfr5UqnW_xK0JtG-XvtAzpIveva4VJ6IU8Uunw_aY',
  ALLOW_PRODUCTION: true
});

/** Phase A は読み取りのみ。Phase B で書込みを解禁するときに使う別ロック */
var S2_ENABLE_WRITE = false;

// ============================================================
// シート定義
// ============================================================

var S2_SHEETS = Object.freeze({
  EVENTS: '06_メール取込原本',
  CUSTOMER: '01_顧客ステータス管理',
  MANUAL: '11_手動顧客登録',
  SUMMARY: '04_ヒアリング台帳',
  HISTORY: '12_顧客物件履歴',
  DUP: '13_重複候補'
});

/** 06の列（1始まり）。MailIngest.gs の MI_COL_06 と同じ23列 */
var S2_COL06 = Object.freeze({
  RECEIVED: 1, SUBJECT: 2, SENDER: 3, INQUIRY_NO: 4, NAME: 5, PHONE: 6,
  EMAIL: 7, CONTENT: 8, TRADE_IN: 9, PROP_KIND: 10, PROP_NAME: 11, PRICE: 12,
  ADDRESS: 13, ACCESS: 14, AREA: 15, LAYOUT: 16, PROP_NO: 17, OWN_NO: 18,
  PROP_URL: 19, USERPASS_URL: 20, MESSAGE_ID: 21, STATUS: 22, CUSTOMER_ID: 23
});

/** 06のV列（取込状態）が取りうる4状態 */
var S2_STATUS = Object.freeze({
  PENDING: '未処理',
  APPROVED: '承認済',
  NEEDS_REVIEW: '要確認',
  DONE: '取込済'
});

/** 01の列（1始まり）。TEST実シートで確認した41列構成 */
var S2_COL01 = Object.freeze({
  CUSTOMER_ID: 1, RECEIVED: 2, MEDIA: 3, INQUIRY_NO: 4, NAME: 5,
  KANA: 6,                      // F フリガナ。メール由来の確定値が無いため書かない
  PHONE: 7, EMAIL: 8, PROP_NAME: 9, PROP_KIND: 10, ADDRESS: 11, PRICE: 12,
  LAYOUT: 13, AREA: 14, ACCESS: 15, CONTENT: 16, TRADE_IN: 17, OWNER: 18,
  CONTACTED: 19, STAGE: 20, DEAL_STATE: 21, TEMPERATURE: 22,
  LAST_DATE: 23, NEXT_DATE: 24, NEXT_ACTION: 25,
  ELAPSED: 26, TODAY_FLAG: 27, PRIORITY: 28,          // Z / AA / AB = 数式
  TOUR_DATE: 29, LOAN: 30,
  SELECT_LABEL: 31,                                    // AE = 数式
  MEMO: 32, PROP_URL: 33, USERPASS_URL: 34, MESSAGE_ID: 35, UPDATED_AT: 36,
  WANT_TIMING: 37, WANT_AREA: 38, WANT_PRICE: 39, WANT_LAYOUT: 40,
  REQUIRED_MISSING: 41                                 // AO = 数式
});

/** 12の列（1始まり）。A列はARRAYFORMULAのため書込み禁止 */
var S2_COL12 = Object.freeze({
  HISTORY_ID: 1,              // A = ARRAYFORMULA。絶対に書かない
  DATE: 2, CUSTOMER_ID: 3, CUSTOMER_NAME: 4, KIND: 5, PROP_NAME: 6,
  ADDRESS: 7, PRICE: 8, LAYOUT: 9, PROP_URL: 10,
  RATING: 11, GOOD: 12, CONCERN: 13, REJECT_REASON: 14, NEXT_ACTION: 15, OWNER: 16
});

/** 12のデータ開始行。A5のARRAYFORMULAが B5:B を対象にしている */
var S2_HISTORY_START_ROW = 5;

/** 1回の計画で12へ確保する空き行の上限。実件数より十分大きくしておく */
var S2_MAX_PLANNED_12_ROWS = 200;

/**
 * 12のE列「種別」は入力規則付きのリストで、物件種別ではない。
 * 実シートの選択肢: 問い合わせ / 提案 / 内覧予定 / 内覧済 / 見送り / 申込 / 契約
 */
var S2_HISTORY_KIND_INQUIRY = '問い合わせ';

/**
 * SUUMO見学予約メールの12での種別。
 *
 * 12は履歴なので「見学予約があった」という事実を残す。
 * 過去日の予約でも実施したかどうかはメールから分からないため「内覧済」にはしない。
 * 01の営業ステージは別で、過去予約では 内覧予定 にしない（classifyTour_ の stage=null）。
 */
var S2_HISTORY_KIND_TOUR = '内覧予定';

/** 12のE列に入れてよい値。実シートの入力規則と同じ */
var S2_HISTORY_KINDS = Object.freeze(
  ['問い合わせ', '提案', '内覧予定', '内覧済', '見送り', '申込', '契約']);

/** そのイベントを12へ残すときの種別を決める */
function s2HistoryKindOf_(ev) {
  return (ev && ev.media === 'SUUMO（見学予約）') ? S2_HISTORY_KIND_TOUR : S2_HISTORY_KIND_INQUIRY;
}

/**
 * 12へ書き込むB:Pのターゲット値を組み立てる。
 *
 * migrationHash とB0の実書込みが同じ関数を使うことで、
 * マッピングを変えたら必ずハッシュも変わるようにする。
 *
 * K:N（総合評価・良かった点・懸念点・見送り理由）とO（次回アクション）は空欄。
 * P（担当者）は入力規則が担当者名のリストなので何も入れない。
 */
function s2BuildHistoryCells_(ev, propName, address, propUrl, customerId, customerName) {
  var raw = ev.raw || [];
  var cells = {};
  cells[S2_COL12.DATE] = raw[S2_COL06.RECEIVED - 1];       // B。空だと履歴IDが生成されない
  cells[S2_COL12.CUSTOMER_ID] = customerId;                 // C。同上
  cells[S2_COL12.CUSTOMER_NAME] = customerName;
  cells[S2_COL12.KIND] = s2HistoryKindOf_(ev);              // E。物件種別を入れてはいけない
  cells[S2_COL12.PROP_NAME] = propName;
  cells[S2_COL12.ADDRESS] = address;
  cells[S2_COL12.PRICE] = raw[S2_COL06.PRICE - 1] === undefined ? '' : raw[S2_COL06.PRICE - 1];
  cells[S2_COL12.LAYOUT] = raw[S2_COL06.LAYOUT - 1] === undefined ? '' : raw[S2_COL06.LAYOUT - 1];
  cells[S2_COL12.PROP_URL] = propUrl;
  return cells;
}

// ============================================================
// 書込みALLOWLIST（Phase Bで使う。Phase Aは読むだけ）
// ============================================================

/**
 * 「検出された数式列以外なら書いてよい」という設計にはしない。
 * シートごとに書いてよい列を明示的に列挙し、それ以外へは書かない。
 * さらに実シートの数式列を検出し、ALLOWLISTと衝突したら fail closed で停止する。
 */
var S2_WRITE_ALLOWLIST = Object.freeze({
  // 01：数式列 Z(26) AA(27) AB(28) AE(31) AO(41) と、見出し未確認の6列目を除く
  '01_顧客ステータス管理': Object.freeze({
    columns: [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22,
      23, 24, 25, 29, 30, 32, 33, 34, 35, 36, 37, 38, 39, 40],
    note: 'Z/AA/AB/AE/AO はARRAYFORMULA。F列はフリガナだが、メール由来の確定値が無いため書かない'
  }),

  // 12：A列は ARRAYFORMULA。B:P の15列のみ
  '12_顧客物件履歴': Object.freeze({
    columns: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
    note: 'A列は履歴ID自動生成。appendRow禁止。B:Pのみ'
  }),

  // 04：v11の ensureSummaryRow_ に委譲する。StepTwoからは直接書かない
  '04_ヒアリング台帳': Object.freeze({
    columns: [],
    note: 'ensureSummaryRow_ に委譲。BE:BH を含め StepTwo からは1列も書かない'
  }),

  // 11：既存M顧客の参照のみ。書込みは一切しない
  '11_手動顧客登録': Object.freeze({
    columns: [],
    note: '同定のため読むだけ。M顧客を01へコピーせず、1列も書かない'
  }),

  // 13：Phase Bで設計する
  '13_重複候補': Object.freeze({ columns: [], note: 'Phase Bで確定' })
});

/** 01で数式が入っていることを実シートで確認済みの列 */
var S2_KNOWN_FORMULA_COLS_01 = [26, 27, 28, 31, 41];

// ============================================================
// 環境ガード
// ============================================================

function s2AssertTargetSpreadsheet_() {
  var target = S2_ENV.TARGET_SPREADSHEET_ID;

  if (!target) throw new Error('【停止】S2_ENV.TARGET_SPREADSHEET_ID が未設定です。');
  if (target === S2_ENV.PRODUCTION_SPREADSHEET_ID && !S2_ENV.ALLOW_PRODUCTION) {
    throw new Error(
      '【停止】本番スプレッドシートは許可されていません。\n対象: ' + target
    );
  }

  var ss = SpreadsheetApp.openById(target);
  var id = ss.getId();
  if (id !== target) {
    throw new Error('【停止】開いたスプレッドシートIDが一致しません。現在: ' + id);
  }
  if (id === S2_ENV.PRODUCTION_SPREADSHEET_ID && !S2_ENV.ALLOW_PRODUCTION) {
    throw new Error('【停止】本番スプレッドシートを開こうとしました。');
  }
  return ss;
}

// ============================================================
// 数式列の検出とALLOWLIST衝突検査
// ============================================================

/**
 * データ領域を走査し、数式が1つでも入っている列番号を返す。
 * ARRAYFORMULAは先頭セルにだけ数式が入り、以降は配列出力なので、
 * 先頭行を含めて走査する必要がある。
 *
 * @return {Array<number>} 1始まりの列番号
 */
function detectFormulaColumns_(sheet, startRow, numRows, numCols) {
  var rows = Math.max(0, Math.min(numRows, sheet.getMaxRows() - startRow + 1));
  var cols = Math.min(numCols, sheet.getMaxColumns());
  if (rows < 1 || cols < 1) return [];

  var formulas = sheet.getRange(startRow, 1, rows, cols).getFormulas();
  var found = {};
  for (var r = 0; r < formulas.length; r++) {
    for (var c = 0; c < formulas[r].length; c++) {
      if (String(formulas[r][c] || '') !== '') found[c + 1] = true;
    }
  }
  return Object.keys(found).map(Number).sort(function (a, b) { return a - b; });
}

/**
 * ALLOWLISTと実シートの数式列が衝突していないか検査する。
 * 衝突したら fail closed で停止する（黙って回避しない）。
 */
function assertAllowlistSafe_(sheetName, formulaCols) {
  var allow = S2_WRITE_ALLOWLIST[sheetName];
  if (!allow) throw new Error('【停止】ALLOWLIST未定義のシート: ' + sheetName);

  var conflict = [];
  for (var i = 0; i < formulaCols.length; i++) {
    if (allow.columns.indexOf(formulaCols[i]) !== -1) conflict.push(formulaCols[i]);
  }
  if (conflict.length) {
    throw new Error(
      '【停止】' + sheetName + ' の書込み許可列に数式列が含まれています: 列' + conflict.join(', ') + '\n' +
      '数式を壊す恐れがあるため中止します。ALLOWLISTを見直してください。'
    );
  }
  return { sheetName: sheetName, allowed: allow.columns, formulaCols: formulaCols, note: allow.note };
}

// ============================================================
// 読み取り
// ============================================================

function s2RequireSheet_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh) throw new Error('【停止】シートが存在しません: ' + name);
  return sh;
}

/** 06のヘッダ行を探す（MailIngest.gs と同じ判定） */
function s2Find06Header_(sh) {
  var last = sh.getLastRow();
  var scan = Math.min(last, 20);
  if (scan === 0) return 0;
  var values = sh.getRange(1, 1, scan, 23).getValues();
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0]).trim() === '受信日時' &&
        String(values[i][20]).trim() === 'MessageID') {
      return i + 1;
    }
  }
  return 0;
}

/** 06の全イベントを読む */
function s2ReadEvents_(ss) {
  var sh = s2RequireSheet_(ss, S2_SHEETS.EVENTS);
  var headerRow = s2Find06Header_(sh);
  if (headerRow === 0) throw new Error('【停止】06のヘッダ行が見つかりません。');

  var last = sh.getLastRow();
  if (last <= headerRow) return [];

  var n = last - headerRow;
  var values = sh.getRange(headerRow + 1, 1, n, 23).getValues();
  var out = [];

  for (var i = 0; i < values.length; i++) {
    var v = values[i];
    if (!String(v[S2_COL06.MESSAGE_ID - 1] || '').trim()) continue;

    out.push({
      row: headerRow + 1 + i,
      raw: v.slice(),                       // A:W の生値。inputSnapshotHash に使う
      receivedAt: v[S2_COL06.RECEIVED - 1],
      subject: String(v[S2_COL06.SUBJECT - 1] || ''),
      sender: String(v[S2_COL06.SENDER - 1] || ''),
      inquiryNo: String(v[S2_COL06.INQUIRY_NO - 1] || ''),
      name: String(v[S2_COL06.NAME - 1] || '').trim(),
      phone: normalizePhone_(v[S2_COL06.PHONE - 1]),
      email: String(v[S2_COL06.EMAIL - 1] || '').trim().toLowerCase(),
      content: String(v[S2_COL06.CONTENT - 1] || ''),
      propKind: String(v[S2_COL06.PROP_KIND - 1] || ''),
      propName: String(v[S2_COL06.PROP_NAME - 1] || '').trim(),
      price: v[S2_COL06.PRICE - 1],
      address: String(v[S2_COL06.ADDRESS - 1] || '').trim(),
      layout: String(v[S2_COL06.LAYOUT - 1] || ''),
      ownNo: String(v[S2_COL06.OWN_NO - 1] || '').trim(),
      propUrl: String(v[S2_COL06.PROP_URL - 1] || '').trim(),
      messageId: String(v[S2_COL06.MESSAGE_ID - 1] || '').trim(),
      status: String(v[S2_COL06.STATUS - 1] || '').trim(),
      customerId: String(v[S2_COL06.CUSTOMER_ID - 1] || '').trim(),
      media: s2MediaOf_(String(v[S2_COL06.SENDER - 1] || ''), String(v[S2_COL06.CONTENT - 1] || ''))
    });
  }
  return out;
}

/** 送信元と問合せ内容から媒体ラベルを判定する（表示用） */
function s2MediaOf_(sender, content) {
  var s = String(sender).toLowerCase();
  if (s === 'mailtofax@athome.jp') return 'at home';
  if (s === 'support@homes.co.jp') {
    return content.indexOf('電話問合せ') !== -1 ? "LIFULL HOME'S（電話）" : "LIFULL HOME'S（メール）";
  }
  if (s === 'system@jds.suumo.jp') return 'SUUMO（JDS反響）';
  if (s === 'reserve-info@kr-hometour.suumo.jp') return 'SUUMO（見学予約）';
  if (s === 'fc_customer@housedo.co.jp') return 'HouseDo.com';
  if (s === 'kikaku2@housedo.co.jp') return 'ハウスドゥマイページ';
  return '不明';
}

/**
 * 見出し行を名前で探し、必要な列の位置を返す。
 * 11_手動顧客登録は列構成が未確認のため、固定インデックスではなく見出しで解決する。
 *
 * @return {Object|null} { row, cols: {見出し名: 列番号} }
 */
function s2FindHeaderRow_(sheet, names, maxScan) {
  var last = sheet.getLastRow();
  var scan = Math.min(last, maxScan || 20);
  if (scan < 1) return null;

  var width = Math.min(sheet.getMaxColumns(), 80);
  var values = sheet.getRange(1, 1, scan, width).getValues();

  for (var r = 0; r < values.length; r++) {
    var cols = {};
    for (var c = 0; c < values[r].length; c++) {
      var v = String(values[r][c] || '').trim();
      if (names.indexOf(v) !== -1 && !cols[v]) cols[v] = c + 1;
    }
    if (cols[names[0]]) return { row: r + 1, cols: cols };
  }
  return null;
}

/**
 * 顧客台帳（01と11）を読む。
 *
 * B番号の新規採番からは M顧客を除くが、顧客の重複判定では 11 も必ず見る。
 * 電話やメールが既存M顧客と一致した場合、新しいB顧客を作ってはいけない。
 */
function s2ReadCustomers_(ss) {
  var out = [];
  var warnings = [];

  // ---- 01 ----
  var sh01 = s2RequireSheet_(ss, S2_SHEETS.CUSTOMER);
  var h01 = s2FindHeaderRow_(sh01, ['顧客ID', '氏名', '電話番号', 'メールアドレス']);
  if (!h01) throw new Error('【停止】' + S2_SHEETS.CUSTOMER + ' の見出し行が見つかりません。');

  out = out.concat(s2ReadCustomerSheet_(sh01, h01, '01'));

  // ---- 11 ----
  var sh11 = ss.getSheetByName(S2_SHEETS.MANUAL);
  if (!sh11) {
    warnings.push('【警告】' + S2_SHEETS.MANUAL + ' が存在しません。M顧客との重複判定ができません。');
  } else {
    var h11 = s2FindHeaderRow_(sh11, ['顧客ID', '氏名', '電話番号', 'メールアドレス']);
    if (!h11) {
      warnings.push('【警告】' + S2_SHEETS.MANUAL + ' の見出し行が見つかりません。M顧客との重複判定ができません。');
    } else {
      out = out.concat(s2ReadCustomerSheet_(sh11, h11, '11'));
    }
  }

  return { customers: out, warnings: warnings };
}

/** 顧客台帳1枚を読む。IDの接頭辞は問わない（B も M も拾う） */
function s2ReadCustomerSheet_(sh, header, source) {
  var last = sh.getLastRow();
  var out = [];
  if (last <= header.row) return out;

  var width = Math.max(
    header.cols['顧客ID'] || 1,
    header.cols['氏名'] || 1,
    header.cols['電話番号'] || 1,
    header.cols['メールアドレス'] || 1
  );
  var n = last - header.row;
  var values = sh.getRange(header.row + 1, 1, n, width).getValues();

  for (var i = 0; i < values.length; i++) {
    var id = String(values[i][(header.cols['顧客ID'] || 1) - 1] || '').trim();
    if (!id) continue;
    out.push({
      source: source,
      row: header.row + 1 + i,
      customerId: id,
      name: header.cols['氏名'] ? String(values[i][header.cols['氏名'] - 1] || '').trim() : '',
      phone: header.cols['電話番号'] ? normalizePhone_(values[i][header.cols['電話番号'] - 1]) : '',
      email: header.cols['メールアドレス']
        ? String(values[i][header.cols['メールアドレス'] - 1] || '').trim().toLowerCase() : ''
    });
  }
  return out;
}

/** 12の既存履歴を読む */
function s2ReadHistory_(ss) {
  var sh = s2RequireSheet_(ss, S2_SHEETS.HISTORY);
  var last = sh.getLastRow();
  var out = [];
  if (last < S2_HISTORY_START_ROW) return out;

  var n = last - S2_HISTORY_START_ROW + 1;
  var values = sh.getRange(S2_HISTORY_START_ROW, 1, n, 16).getValues();
  for (var i = 0; i < values.length; i++) {
    var cid = String(values[i][S2_COL12.CUSTOMER_ID - 1] || '').trim();
    if (!cid) continue;
    out.push({
      row: S2_HISTORY_START_ROW + i,
      customerId: cid,
      propName: String(values[i][S2_COL12.PROP_NAME - 1] || ''),
      address: String(values[i][S2_COL12.ADDRESS - 1] || ''),
      propUrl: String(values[i][S2_COL12.PROP_URL - 1] || '').trim()
    });
  }
  return out;
}

/**
 * 01の最初の空き行を探す。
 *
 * getLastRow() は Z/AA/AB/AE/AO のARRAYFORMULAが吐く値まで拾うため、
 * 実データが7行しか無くても1000行目を返してしまう（実際にB000004以降が
 * row1001から作られた）。A列の顧客IDと氏名・電話の実値だけで判定する。
 *
 * appendRow も同じ理由で使わない。
 */
function s2FindFirstFree01Row_(sh, headerRow) {
  var start = (headerRow || 0) + 1;
  if (start < 2) start = 2;

  var maxRows = sh.getMaxRows();
  if (maxRows < start) return start;

  var n = maxRows - start + 1;
  // A(顧客ID) 〜 G(電話番号)。数式列は26以降なので読み込まない
  var values = sh.getRange(start, 1, n, 7).getValues();

  for (var i = 0; i < values.length; i++) {
    if (s2Is01RowFree_(values[i])) return start + i;
  }
  return maxRows + 1;
}

/**
 * 01へn行書き込むとしたら、どの行が使われるかを先に求める（読み取り専用）。
 */
function s2PlanFree01Rows_(sh, headerRow, count) {
  var start = (headerRow || 0) + 1;
  if (start < 2) start = 2;

  var out = [];
  var maxRows = sh.getMaxRows();
  if (maxRows < start) return out;

  var n = maxRows - start + 1;
  var values = sh.getRange(start, 1, n, 7).getValues();
  for (var i = 0; i < values.length && out.length < count; i++) {
    if (s2Is01RowFree_(values[i])) out.push(start + i);
  }
  return out;
}

/** A(顧客ID) / E(氏名) / G(電話番号) がすべて空ならその行は未使用とみなす */
function s2Is01RowFree_(rowValues) {
  function v(i) {
    var x = rowValues[i];
    return String(x === null || x === undefined ? '' : x).trim();
  }
  return v(S2_COL01.CUSTOMER_ID - 1) === '' && v(S2_COL01.NAME - 1) === '' && v(S2_COL01.PHONE - 1) === '';
}

/**
 * 12の書込み先となる最初の空き行を返す。
 *
 * A列はARRAYFORMULAのspillがあるため空き行判定に使わない。
 * getLastRow() / getMaxRows()+1 も使わない。入力規則や書式だけが設定された行が
 * データ行として数えられてしまい、シート末尾へ書きに行ってしまう。
 *
 * データ開始行5から、B（日付）とC（顧客ID）が両方とも空の最初の行を採る。
 */
function s2FindFirstFree12Row_(sh) {
  var maxRows = sh.getMaxRows();
  if (maxRows < S2_HISTORY_START_ROW) return S2_HISTORY_START_ROW;

  var n = maxRows - S2_HISTORY_START_ROW + 1;
  var values = sh.getRange(S2_HISTORY_START_ROW, S2_COL12.DATE, n, 2).getValues();  // B:C

  for (var i = 0; i < values.length; i++) {
    var b = String(values[i][0] === null || values[i][0] === undefined ? '' : values[i][0]).trim();
    var c = String(values[i][1] === null || values[i][1] === undefined ? '' : values[i][1]).trim();
    if (b === '' && c === '') return S2_HISTORY_START_ROW + i;
  }
  // 空き行が本当に無い場合だけ末尾追加を検討する
  return maxRows + 1;
}

/**
 * 12へn行書き込むとしたら、どの行が使われるかを先に求める（読み取り専用）。
 * B/Cの実値が空の行を先頭から順にn個取る。
 */
function s2PlanFree12Rows_(sh, count) {
  var maxRows = sh.getMaxRows();
  var out = [];
  if (maxRows < S2_HISTORY_START_ROW) return out;

  var n = maxRows - S2_HISTORY_START_ROW + 1;
  var values = sh.getRange(S2_HISTORY_START_ROW, S2_COL12.DATE, n, 2).getValues();

  for (var i = 0; i < values.length && out.length < count; i++) {
    var b = String(values[i][0] === null || values[i][0] === undefined ? '' : values[i][0]).trim();
    var c = String(values[i][1] === null || values[i][1] === undefined ? '' : values[i][1]).trim();
    if (b === '' && c === '') out.push(S2_HISTORY_START_ROW + i);
  }
  while (out.length < count) out.push(maxRows + 1 + (out.length - count));
  return out;
}

/** 04にある顧客IDを読む */
function s2ReadSummaryIds_(ss) {
  var sh = s2RequireSheet_(ss, S2_SHEETS.SUMMARY);
  var last = sh.getLastRow();
  var map = {};
  if (last < 4) return map;

  var values = sh.getRange(4, 1, last - 3, 1).getValues();
  for (var i = 0; i < values.length; i++) {
    var id = String(values[i][0] || '').trim();
    if (id) map[id] = 4 + i;
  }
  return map;
}

// ============================================================
// 正規化（比較専用。保存する値は正規化しない）
// ============================================================

/** 物件名の比較用正規化。表示値には使わない */
function normalizePropertyName_(s) {
  var t = toHalfWidth_(String(s || ''));
  t = t.replace(/[（(][^）)]*[）)]/g, '');            // 括弧と中身
  t = t.replace(/[0-9,]+\s*万円/g, '');               // 末尾の価格
  t = t.replace(/中古一戸建て|新築一戸建て|中古戸建|中古マンション|新築マンション|売土地|土地|一戸建て|戸建|マンション/g, '');
  t = t.replace(/[\s　]/g, '');
  return t.toLowerCase();
}

/** 所在地の比較用正規化。番地・建物名以降を落として町名までにする */
function normalizeAddress_(s) {
  var t = toHalfWidth_(String(s || ''));
  t = t.replace(/[\s　]/g, '');
  t = t.replace(/[0-9][0-9\-‐−ー番地丁目号]*.*$/, '');  // 最初の数字以降を除去
  return t.toLowerCase();
}

/** URLから物件コードを取り出す（HouseDo等、自社管理番号が無い場合の補助） */
function s2PropertyCodeFromUrl_(url) {
  var u = String(url || '');
  var m = u.match(/nc[_=]?(\d{6,})/);            // suumo
  if (m) return 'suumo:' + m[1];
  var h = u.match(/\/b-(\d+)\//);                // homes
  if (h) return 'homes:' + h[1];
  return '';
}

/**
 * イベントの物件同定キー。
 * 第一は06のR列 自社管理番号。無ければURL内の物件コード、
 * それも無ければ正規化物件名＋所在地。
 */
function s2PropertyKey_(ev) {
  if (ev.ownNo) return { key: 'own:' + ev.ownNo, basis: '自社管理番号 ' + ev.ownNo, strong: true };

  var code = s2PropertyCodeFromUrl_(ev.propUrl);
  if (code) return { key: 'url:' + code, basis: '物件URLの物件コード ' + code, strong: false };

  var n = normalizePropertyName_(ev.propName);
  var a = normalizeAddress_(ev.address);
  if (n || a) return { key: 'name:' + n + '|' + a, basis: '正規化物件名+所在地', strong: false };

  return { key: '', basis: '物件情報なし', strong: false };
}

// ============================================================
// 見学予約の判定
// ============================================================

/**
 * 06の問合せ内容から案内日時を解析する。
 * 「見学予約／案内日時:8/9(日) 13:00／集合場所:…」の形式で、年が入っていない。
 * 受信日時の年を補い、受信日より前になる場合は翌年と解釈する。
 *
 * @return {Date|null}
 */
function parseTourDateTime_(content, receivedAt) {
  var m = String(content || '').match(/案内日時[:：]\s*(\d{1,2})\/(\d{1,2})[^\d]*?(\d{1,2}):(\d{2})/);
  if (!m) return null;

  var base = receivedAt instanceof Date ? receivedAt : new Date(receivedAt);
  if (isNaN(base.getTime())) return null;

  var y = base.getFullYear();
  var dt = new Date(y, Number(m[1]) - 1, Number(m[2]), Number(m[3]), Number(m[4]), 0);
  if (dt.getTime() < base.getTime() - 86400000) {
    dt = new Date(y + 1, Number(m[1]) - 1, Number(m[2]), Number(m[3]), Number(m[4]), 0);
  }
  return dt;
}

/**
 * 見学予約を「過去 / 未来」に分類する。
 *
 * 未来予約でも、変更・キャンセルのparserが無い以上は確定扱いにしない。
 * 内覧予定として登録するが、対応状態は「要確認」とする。
 */
function classifyTour_(tourAt, now) {
  if (!tourAt) return { kind: 'なし' };

  if (tourAt.getTime() <= now.getTime()) {
    return {
      kind: '過去予約',
      setTourDate: false,
      stage: null,
      memo: '過去に見学予約メールあり（案内日時 ' + s2FormatDate_(tourAt) + '）／実施状況未確認'
    };
  }
  return {
    kind: '未来予約',
    setTourDate: true,
    tourAt: tourAt,
    stage: '内覧予定',
    dealState: '要確認',
    memo: 'SUUMO見学予約（案内日時 ' + s2FormatDate_(tourAt) + '）／キャンセル・変更有無未確認'
  };
}

function s2FormatDate_(d) {
  if (!(d instanceof Date) || isNaN(d.getTime())) return '';
  function p(n) { return (n < 10 ? '0' : '') + n; }
  return d.getFullYear() + '/' + p(d.getMonth() + 1) + '/' + p(d.getDate()) +
    ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

// ============================================================
// 顧客ID採番の予測
// ============================================================

/**
 * 01のB始まり顧客IDの最大値から、次に発行される予定のIDを予測する。
 *
 * これは「予定顧客ID」であり、確定IDではない。
 * 実際の採番は Phase B で LockService 取得後に行い、そこで確定する。
 */
function predictCustomerId_(maxSeq, offset) {
  var seq = maxSeq + offset;
  var s = String(seq);
  while (s.length < 6) s = '0' + s;
  return 'B' + s;
}

/**
 * B番号の最大値。M始まりは採番に影響させない。
 * 01と11の両方を見る（11にB顧客が居ても採番が衝突しないようにするため）。
 */
function s2MaxCustomerSeq_(customers) {
  var max = 0;
  for (var i = 0; i < customers.length; i++) {
    var m = String(customers[i].customerId).match(/^B(\d{6})$/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

// ============================================================
// 共通Planner（dryRunとPhase Bで同一の計画ロジックを使う）
// ============================================================

/**
 * イベントのsource分類。
 *   01           既存01顧客と一致
 *   11           既存11（手動登録）顧客と一致
 *   NEW          新規顧客を作る。このイベントがグループの代表
 *   PLANNED_NEW  同一グループの代表が作る新規顧客に属する（自分では作らない）
 *   UNRESOLVED   情報不足で顧客を確定できない
 *   AMBIGUOUS    複数の既存顧客候補が競合、またはグループ内で氏名が衝突
 */
var S2_SOURCE = Object.freeze({
  EXISTING_01: '01',
  EXISTING_11: '11',
  NEW: 'NEW',
  PLANNED_NEW: 'PLANNED_NEW',
  UNRESOLVED: 'UNRESOLVED',
  AMBIGUOUS: 'AMBIGUOUS'
});

/**
 * 氏名の比較用正規化。安全側に限定する。
 *
 * やること：Unicode正規化（NFKC）／全角半角の空白除去／英字のlowercase
 * やらないこと：読みの推測、別漢字の同一視、ローマ字と日本語の同一視
 */
function normalizeName_(s) {
  var t = String(s === null || s === undefined ? '' : s);
  if (t.normalize) t = t.normalize('NFKC');
  t = t.replace(/[\s　]/g, '');
  return t.toLowerCase();
}

/**
 * 電話・メールを辺として、イベントを顧客グループへまとめる。
 *
 * 行単位で処理すると、匿名電話が「まだ存在しない顧客」を既存扱いしてしまう。
 * 先に全イベントをグループ化し、グループ単位で顧客を1回だけ作る。
 */
function s2GroupEvents_(events) {
  var parent = [];
  function find_(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
  function union_(a, b) { a = find_(a); b = find_(b); if (a !== b) parent[b] = a; }

  for (var i = 0; i < events.length; i++) parent[i] = i;

  var byKey = {};
  for (var e = 0; e < events.length; e++) {
    var keys = [];
    if (events[e].phone) keys.push('p:' + events[e].phone);
    if (events[e].email) keys.push('m:' + events[e].email);
    for (var k = 0; k < keys.length; k++) {
      if (byKey[keys[k]] === undefined) byKey[keys[k]] = e;
      else union_(byKey[keys[k]], e);
    }
  }

  var buckets = {};
  for (var g = 0; g < events.length; g++) {
    var root = find_(g);
    (buckets[root] = buckets[root] || []).push(events[g]);
  }

  var out = [];
  for (var b in buckets) if (buckets.hasOwnProperty(b)) out.push(buckets[b]);
  out.sort(function (x, y) { return s2MinRow_(x) - s2MinRow_(y); });
  return out;
}

function s2MinRow_(evs) {
  var m = Infinity;
  for (var i = 0; i < evs.length; i++) m = Math.min(m, evs[i].row);
  return m;
}

/** 代表イベントの優先度。小さいほど優先 */
function s2RepresentativeTier_(ev) {
  if (ev.name && ev.phone && ev.email) return 1;
  if (ev.name && ev.phone) return 2;
  if (ev.name && ev.email) return 3;
  return 4;
}

/** 埋まっている項目の数。同ティア内の比較に使う */
function s2InfoScore_(ev) {
  var fields = [ev.name, ev.phone, ev.email, ev.propName, ev.address,
    ev.layout, ev.ownNo, ev.propUrl, ev.inquiryNo];
  var n = 0;
  for (var i = 0; i < fields.length; i++) {
    if (String(fields[i] === null || fields[i] === undefined ? '' : fields[i]).trim() !== '') n++;
  }
  return n;
}

function s2Millis_(d) {
  if (Object.prototype.toString.call(d) === '[object Date]') return d.getTime();
  var t = new Date(d);
  return isNaN(t.getTime()) ? 0 : t.getTime();
}

/**
 * グループの代表イベントを選ぶ。
 * ティア → 情報量 → 受信日時の新しさ、の順で決める。
 * 匿名イベントを代表にして氏名空欄の顧客を作ってはいけない。
 */
function s2PickRepresentative_(evs) {
  var best = null;
  for (var i = 0; i < evs.length; i++) {
    var ev = evs[i];
    if (!best) { best = ev; continue; }

    var a = s2RepresentativeTier_(ev), b = s2RepresentativeTier_(best);
    if (a !== b) { if (a < b) best = ev; continue; }

    var ia = s2InfoScore_(ev), ib = s2InfoScore_(best);
    if (ia !== ib) { if (ia > ib) best = ev; continue; }

    if (s2Millis_(ev.receivedAt) > s2Millis_(best.receivedAt)) best = ev;
  }
  return best;
}

/** 氏名のあるイベントの最小行。無ければ全体の最小行（匿名グループは後ろへ） */
function s2FirstNamedRow_(evs) {
  var m = Infinity;
  for (var i = 0; i < evs.length; i++) if (evs[i].name) m = Math.min(m, evs[i].row);
  if (m === Infinity) m = s2MinRow_(evs) + 1000000;
  return m;
}

/** 物件グループの代表。情報量が多いもの、同じなら受信が古いもの（初回問合せ日を残す） */
function s2PickPropertyRepresentative_(evs) {
  var best = null;
  for (var i = 0; i < evs.length; i++) {
    var ev = evs[i];
    if (!best) { best = ev; continue; }
    var ia = s2InfoScore_(ev), ib = s2InfoScore_(best);
    if (ia !== ib) { if (ia > ib) best = ev; continue; }
    if (s2Millis_(ev.receivedAt) < s2Millis_(best.receivedAt)) best = ev;
  }
  return best;
}

// ============================================================
// 読み込みと計画
// ============================================================

/** 必要なシートを1回だけ読み、ALLOWLISTと数式列の衝突検査も行う */
function s2LoadAll_(ss) {
  var guards = [];
  guards.push(assertAllowlistSafe_(S2_SHEETS.CUSTOMER,
    detectFormulaColumns_(s2RequireSheet_(ss, S2_SHEETS.CUSTOMER), 1, 50, 41)));
  guards.push(assertAllowlistSafe_(S2_SHEETS.HISTORY,
    detectFormulaColumns_(s2RequireSheet_(ss, S2_SHEETS.HISTORY), S2_HISTORY_START_ROW, 50, 16)));

  var read = s2ReadCustomers_(ss);
  return {
    guards: guards,
    events: s2ReadEvents_(ss),
    customers: read.customers,
    warnings: read.warnings,
    history: s2ReadHistory_(ss),
    summaryIds: s2ReadSummaryIds_(ss)
  };
}

/**
 * 計画の本体。読み込み済みデータだけを使う純粋な処理。
 * 同じデータから「承認済のみ」と「未処理を含む」の2通りを作れるようにするため分離してある。
 */
function s2Plan_(data, opt) {
  var options = opt || {};
  var now = options.now || new Date();
  var includePending = options.includePending === true;
  // 12へ新規作成するときに使う空き行。commit順に先頭から配る
  var freeRows12 = (options.freeRows12 || []).slice();
  var freeCursor = 0;

  var events = data.events;
  var customers = data.customers;
  var history = data.history;
  var summaryIds = data.summaryIds;

  var targets = events.filter(function (e) {
    if (e.status === S2_STATUS.APPROVED) return true;
    return includePending && e.status === S2_STATUS.PENDING;
  });

  // ---- 既存顧客の索引（01と11の両方） ----
  var byPhone = {}, byEmail = {};
  for (var c = 0; c < customers.length; c++) {
    if (customers[c].phone) (byPhone[customers[c].phone] = byPhone[customers[c].phone] || []).push(customers[c]);
    if (customers[c].email) (byEmail[customers[c].email] = byEmail[customers[c].email] || []).push(customers[c]);
  }

  var maxSeq = s2MaxCustomerSeq_(customers);
  var buckets = s2GroupEvents_(targets);

  // 新規顧客の採番順を安定させるため、氏名のあるイベントの最小行で並べる
  var ordered = buckets.slice().sort(function (x, y) {
    return s2FirstNamedRow_(x) - s2FirstNamedRow_(y);
  });

  var customerGroups = [];
  var seq = 0;

  for (var g = 0; g < ordered.length; g++) {
    var evs = ordered[g];
    var phones = {}, emails = {}, names = {};
    for (var i2 = 0; i2 < evs.length; i2++) {
      if (evs[i2].phone) phones[evs[i2].phone] = true;
      if (evs[i2].email) emails[evs[i2].email] = true;
      if (evs[i2].name) names[normalizeName_(evs[i2].name)] = evs[i2].name;
    }
    var phoneList = Object.keys(phones).sort();
    var emailList = Object.keys(emails).sort();
    var nameKeys = Object.keys(names);

    var rep = s2PickRepresentative_(evs);
    var named = s2RepresentativeTier_(rep) <= 3;

    var groupKey = (phoneList.length || emailList.length)
      ? ('P:' + phoneList.join(',') + '|M:' + emailList.join(','))
      : ('ROW:' + s2MinRow_(evs));

    var group = {
      groupIndex: customerGroups.length,
      groupKey: groupKey,
      events: evs,
      eventRows: evs.map(function (x) { return x.row; }).sort(function (a, b) { return a - b; }),
      phones: phoneList,
      emails: emailList,
      names: nameKeys.map(function (k) { return names[k]; }),
      representative: rep,
      representativeRow: rep ? rep.row : 0,
      representativeName: rep ? rep.name : '',
      representativeMessageId: rep ? rep.messageId : '',
      customerId: '',
      source: '',
      basis: '',
      candidates: null,
      plan01: '',
      plan04: '',
      propertyGroups: []
    };

    // 既存顧客の候補を引く
    var hits = [];
    for (var pi = 0; pi < phoneList.length; pi++) if (byPhone[phoneList[pi]]) hits = hits.concat(byPhone[phoneList[pi]]);
    for (var ei = 0; ei < emailList.length; ei++) if (byEmail[emailList[ei]]) hits = hits.concat(byEmail[emailList[ei]]);

    var ids = {}, srcs = {};
    for (var h = 0; h < hits.length; h++) { ids[hits[h].customerId] = true; srcs[hits[h].source] = true; }
    var uniqueIds = Object.keys(ids).sort();

    if (nameKeys.length > 1) {
      // 電話やメールで同一グループになったが、氏名が2種類以上ある。
      // 家族での共用や入力誤りの可能性があり、機械的に統合してはいけない。
      group.source = S2_SOURCE.AMBIGUOUS;
      group.candidates = uniqueIds.length ? uniqueIds : null;
      group.basis = '同一グループ内に異なる氏名が存在（' + group.names.join(' / ') + '）';
      group.plan01 = 'なし';
      group.plan04 = 'なし';
    } else if (uniqueIds.length > 1) {
      group.source = S2_SOURCE.AMBIGUOUS;
      group.candidates = uniqueIds;
      group.basis = '同一の電話/メールが複数の既存顧客に一致（' + uniqueIds.join(' / ') + '）';
      group.plan01 = 'なし';
      group.plan04 = 'なし';
    } else if (uniqueIds.length === 1) {
      group.customerId = uniqueIds[0];
      group.source = (Object.keys(srcs)[0] === '11') ? S2_SOURCE.EXISTING_11 : S2_SOURCE.EXISTING_01;
      group.basis = '既存顧客と電話/メール一致（' + group.source + ' の ' + group.customerId + '）';
      group.plan01 = (group.source === S2_SOURCE.EXISTING_11)
        ? 'なし（11の既存顧客 ' + group.customerId + ' を再利用）'
        : 'なし（01の既存顧客 ' + group.customerId + ' を利用）';
      group.plan04 = summaryIds[group.customerId] ? '既存あり' : '作成';
    } else if (!named) {
      group.source = S2_SOURCE.UNRESOLVED;
      group.basis = '氏名・メールが無く、既存顧客とも電話が一致しない';
      group.plan01 = 'なし';
      group.plan04 = 'なし';
    } else {
      seq++;
      group.customerId = predictCustomerId_(maxSeq, seq);
      group.source = S2_SOURCE.NEW;
      group.basis = '新規（代表 行' + rep.row + ' ' + rep.name +
        (rep.phone ? ' / 電話 ' + rep.phone : '') + (rep.email ? ' / メール ' + rep.email : '') + '）';
      group.plan01 = '新規作成 ' + group.customerId;
      group.plan04 = '作成';
    }

    customerGroups.push(group);
  }

  // ---- 物件グループ（顧客×物件で1行） ----
  var plannedHistory = [];
  for (var cg = 0; cg < customerGroups.length; cg++) {
    var grp = customerGroups[cg];
    if (!grp.customerId) continue;

    var byProp = {};
    for (var pe = 0; pe < grp.events.length; pe++) {
      var pev = grp.events[pe];
      var pk = s2PropertyKey_(pev);
      if (!pk.key) continue;
      (byProp[pk.key] = byProp[pk.key] || { key: pk.key, basis: pk.basis, events: [] }).events.push(pev);
    }

    var propKeys = Object.keys(byProp).sort();
    for (var pkk = 0; pkk < propKeys.length; pkk++) {
      var pg = byProp[propKeys[pkk]];
      var repEv = s2PickPropertyRepresentative_(pg.events);
      var hit = s2FindHistory_(grp.customerId, repEv, history, plannedHistory, pg.key);

      var entry = {
        customerId: grp.customerId,
        propKey: pg.key,
        propertyBasis: pg.basis,
        representative: repEv,
        eventRows: pg.events.map(function (x) { return x.row; }).sort(function (a, b) { return a - b; }),
        propName: repEv.propName,
        address: repEv.address,
        propUrl: repEv.propUrl,
        plan12: hit.hit ? ('既存統合（' + hit.where + ' / ' + hit.basis + '）') : '新規作成'
      };
      if (!hit.hit) {
        plannedHistory.push({
          customerId: grp.customerId, propKey: pg.key,
          propName: repEv.propName, address: repEv.address, propUrl: repEv.propUrl
        });
        // 12のA列（履歴ID）はARRAYFORMULAで行番号に依存するため、
        // どの行へ書くかも承認対象に含める。UNRESOLVED等の書かないグループには配らない
        if (grp.source !== S2_SOURCE.UNRESOLVED && grp.source !== S2_SOURCE.AMBIGUOUS) {
          entry.targetRow12 = freeCursor < freeRows12.length ? freeRows12[freeCursor] : null;
          freeCursor++;
        }
      }
      entry.kind12 = s2HistoryKindOf_(repEv);
      grp.propertyGroups.push(entry);
    }
  }

  // ---- イベント単位の計画 ----
  var eventPlans = [];
  for (var q = 0; q < customerGroups.length; q++) {
    var G = customerGroups[q];
    for (var r2 = 0; r2 < G.events.length; r2++) {
      var ev2 = G.events[r2];
      var isRep = G.representative && ev2.row === G.representative.row;

      var src = G.source;
      if (G.source === S2_SOURCE.NEW && !isRep) src = S2_SOURCE.PLANNED_NEW;

      var pk2 = s2PropertyKey_(ev2);
      var pgEntry = null;
      for (var z = 0; z < G.propertyGroups.length; z++) {
        if (G.propertyGroups[z].propKey === pk2.key) { pgEntry = G.propertyGroups[z]; break; }
      }

      var unresolved = (G.source === S2_SOURCE.UNRESOLVED || G.source === S2_SOURCE.AMBIGUOUS);
      var tour = ev2.media === 'SUUMO（見学予約）'
        ? classifyTour_(parseTourDateTime_(ev2.content, ev2.receivedAt), now)
        : { kind: 'なし' };

      eventPlans.push({
        row: ev2.row,
        messageId: ev2.messageId,
        receivedAt: ev2.receivedAt,
        media: ev2.media,
        inquiryNo: ev2.inquiryNo,
        name: ev2.name,
        phone: ev2.phone,
        email: ev2.email,
        propName: ev2.propName,
        ownNo: ev2.ownNo,
        status06: ev2.status,
        groupIndex: G.groupIndex,
        customerGroupKey: G.groupKey,
        representativeMessageId: G.representativeMessageId,
        customerId: G.customerId,
        source: src,
        isRepresentative: isRep === true,
        customerBasis: G.basis,
        propertyGroupKey: pk2.key,
        propertyBasis: pk2.basis,
        candidates: G.candidates,
        plan01: unresolved ? 'なし' : (isRep ? G.plan01 : 'なし（グループ代表が作成）'),
        plan04: unresolved ? 'なし' : (isRep ? G.plan04 : 'なし（グループ代表が作成）'),
        plan12: unresolved ? 'なし'
          : (!pgEntry ? 'なし（物件情報なし）'
            : (pgEntry.representative.row === ev2.row ? pgEntry.plan12 : '同一物件グループへ統合')),
        targetRow12: (!unresolved && pgEntry && pgEntry.representative.row === ev2.row &&
          pgEntry.targetRow12 !== undefined) ? pgEntry.targetRow12 : '',
        kind12: (!unresolved && pgEntry) ? (pgEntry.kind12 || '') : '',
        tour: tour.kind,
        tourDetail: tour.memo || '',
        needsReview: unresolved,
        reviewReason: unresolved ? G.basis : '',
        status06Next: unresolved ? S2_STATUS.NEEDS_REVIEW : S2_STATUS.DONE
      });
    }
  }
  eventPlans.sort(function (a, b) { return a.row - b.row; });

  var migrationPlans = s2BuildMigrationPlans_(events, history, plannedHistory);

  var propertyGroups = [];
  for (var pgi = 0; pgi < customerGroups.length; pgi++) {
    propertyGroups = propertyGroups.concat(customerGroups[pgi].propertyGroups);
  }

  return {
    now: now,
    includePending: includePending,
    events: events,
    targets: targets,
    maxSeq: maxSeq,
    customerGroups: customerGroups,
    propertyGroups: propertyGroups,
    eventPlans: eventPlans,
    newCustomerPlans: customerGroups.filter(function (x) { return x.source === S2_SOURCE.NEW; }),
    existingCustomerPlans: customerGroups.filter(function (x) {
      return x.source === S2_SOURCE.EXISTING_01 || x.source === S2_SOURCE.EXISTING_11;
    }),
    unresolvedPlans: customerGroups.filter(function (x) {
      return x.source === S2_SOURCE.UNRESOLVED || x.source === S2_SOURCE.AMBIGUOUS;
    }),
    migrationPlans: migrationPlans,
    summary: s2Summarize_(customerGroups, propertyGroups, eventPlans, migrationPlans)
  };
}

/**
 * STEP2の実行計画を組み立てる。完全読み取り専用。
 *
 * dryRunも将来のPhase Bも、この関数が返すplanだけを使う。
 * planHash は「V=承認済」だけで計算する。プレビューで未処理を含めても、
 * Phase Bが実際に処理する集合とハッシュがずれないようにするため。
 */
function buildStepTwoPlan_(ss, opt) {
  var options = opt || {};
  var now = options.now || new Date();
  var includePending = options.includePending === true;

  var data = s2LoadAll_(ss);

  // 12の空き行はB/Cの実値で決める。ARRAYFORMULAのspillがあるA列やgetLastRowは使わない
  var sh12 = s2RequireSheet_(ss, S2_SHEETS.HISTORY);
  var freeRows12 = s2PlanFree12Rows_(sh12, S2_MAX_PLANNED_12_ROWS);

  var plan = s2Plan_(data, { now: now, includePending: includePending, freeRows12: freeRows12 });

  // Phase B用のハッシュは常に承認済のみ。未処理は混ぜない
  var approvedPlan = includePending
    ? s2Plan_(data, { now: now, includePending: false, freeRows12: freeRows12 })
    : plan;

  plan.guards = data.guards;
  plan.warnings = data.warnings;
  plan.inputSnapshot = s2BuildInputSnapshot_(data.events);
  plan.planHash = s2ComputePlanHash_(approvedPlan);
  plan.planHashScope = '承認済のみ ' + approvedPlan.eventPlans.length + ' 件';
  return plan;
}

/** 06の取込済（B始まり）から12初回移行の計画を作る */
function s2BuildMigrationPlans_(events, history, plannedHistory) {
  var done = events.filter(function (e) {
    return e.status === S2_STATUS.DONE && /^B\d{6}$/.test(e.customerId);
  });

  var planned = [];
  var rows = [];
  for (var i = 0; i < done.length; i++) {
    var ev = done[i];
    var pk = s2PropertyKey_(ev);
    var hit = s2FindHistory_(ev.customerId, ev, history, planned.concat(plannedHistory || []), pk.key);
    var action = hit.hit ? ('既存統合（' + hit.basis + '）') : '新規作成';
    if (!hit.hit) {
      planned.push({
        customerId: ev.customerId, propKey: pk.key,
        propName: ev.propName, address: ev.address, propUrl: ev.propUrl
      });
    }
    rows.push({
      row: ev.row,
      messageId: ev.messageId,
      customerId: ev.customerId,
      customerName: ev.name,
      propKey: pk.key,
      propName: ev.propName,
      address: ev.address,
      price: ev.price,
      layout: ev.layout,
      ownNo: ev.ownNo,
      propUrl: ev.propUrl,
      propertyBasis: pk.basis,
      // 12へ書くB:Pのターゲット値。ハッシュも実書込みもこれを使う
      cells12: s2BuildHistoryCells_(ev, ev.propName, ev.address, ev.propUrl, ev.customerId, ev.name),
      action: action
    });
  }
  return { targets: done.length, create12: planned.length, rows: rows };
}

// ============================================================
// ハッシュ（Phase Bの fail closed 判定に使う）
// ============================================================

/**
 * 日時のcanonical形式。Asia/Tokyo固定の yyyy-MM-ddTHH:mm:ss。
 *
 * Node mock と Apps Script で同じ文字列になるよう、
 * toString / toJSON / toLocaleString / Utilities.formatDate には依存しない。
 * epochミリ秒に固定オフセット +09:00 を足し、getUTC* だけで組み立てる。
 * Asia/Tokyo は夏時間が無いため、固定オフセットで通年正しい。
 *
 * 1秒未満は、シートのシリアル値（例 46221.63927083334）を
 * Dateへ変換する際の丸め差でしかないので、四捨五入して捨てる。
 * 元データに秒が無い場合は 00 になる。
 */
/**
 * ハッシュ用の区切り文字。値の中に現れ得ない制御文字を使う。
 * 文字列連結だけだと "AB"+"C" と "A"+"BC" が区別できないため。
 */
var S2_HASH_FIELD_SEP = String.fromCharCode(31);   // Unit Separator
var S2_HASH_ITEM_SEP = String.fromCharCode(30);    // Record Separator

var S2_CANONICAL_TZ_OFFSET_MIN = 540;   // Asia/Tokyo = UTC+9。appsscript.json の timeZone と一致

function s2CanonicalDate_(d) {
  var ms = d.getTime();
  if (isNaN(ms)) return 'INVALID';
  var t = new Date(Math.round(ms / 1000) * 1000 + S2_CANONICAL_TZ_OFFSET_MIN * 60000);
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  return t.getUTCFullYear() + '-' + p2(t.getUTCMonth() + 1) + '-' + p2(t.getUTCDate()) +
    'T' + p2(t.getUTCHours()) + ':' + p2(t.getUTCMinutes()) + ':' + p2(t.getUTCSeconds());
}

/**
 * 日時セルのcanonical形式。Date でも文字列でも同じ結果にする。
 *
 * 06のA列は MailIngest が 'yyyy/MM/dd HH:mm' の文字列で書き込むが、
 * Google Sheets が日時値へ変換するため、読み戻すと Date になる。
 * 同じ瞬間を指しているのに型が違うだけでハッシュが変わるのを防ぐ。
 *
 * 文字列は Date へ変換せず、正規表現で桁を取り出して組み立てる。
 * new Date('2026/07/16 21:01') の解釈は実行環境のtimezoneに依存するため使わない。
 * 秒が元データに無い場合は 00 で固定する。
 */
function s2CanonicalDateTime_(v) {
  var raw = function (why) {
    // 正準化できない値をハッシュへ流すと、内容が違うのに同じハッシュになり得る。
    // 「よく分からない値」を握りつぶさず、ここで止める。
    throw new Error(
      '【停止】日時を正準化できません（' + why + '）。\n' +
      '  型  : ' + (v === null ? 'null' : (v === undefined ? 'undefined' : typeof v)) + '\n' +
      '  値  : ' + s2SafeDisplay_(v) + '\n' +
      '  対応: Date、または yyyy/MM/dd HH:mm[:ss] 形式の文字列のみ正準化できます。'
    );
  };

  if (v === null || v === undefined || v === '') return raw('空欄');

  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return raw('不正なDate');
    return s2CanonicalDate_(v);
  }
  if (typeof v !== 'string' && typeof v !== 'number') return raw('日時として扱えない型');

  var m = /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(v).trim());
  if (!m) return raw('未対応の形式');

  var yr = Number(m[1]), mo = Number(m[2]), da = Number(m[3]);
  var ho = Number(m[4]), mi = Number(m[5]);
  var se = m[6] === undefined ? 0 : Number(m[6]);
  if (mo < 1 || mo > 12 || da < 1 || ho > 23 || mi > 59 || se > 59) return raw('範囲外の日時');
  // 2026/02/31 のような存在しない日付を弾く。閏年も込みで実在日だけ通す
  if (da > s2DaysInMonth_(yr, mo)) return raw('存在しない日付');

  function p2(n) { return (n < 10 ? '0' : '') + n; }
  return m[1] + '-' + p2(mo) + '-' + p2(da) + 'T' + p2(ho) + ':' + p2(mi) + ':' + p2(se);
}

/** その月の日数。Dateを作らずに判定するので実行環境のtimezoneに依存しない */
function s2DaysInMonth_(year, month) {
  var days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month !== 2) return days[month - 1];
  var leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return leap ? 29 : 28;
}

/** エラーメッセージ用。長すぎる値や循環参照でさらに例外を出さない */
function s2SafeDisplay_(v) {
  try {
    var s = (typeof v === 'object' && v !== null) ? JSON.stringify(v) : String(v);
    if (s === undefined) s = String(v);
    return s.length > 120 ? s.substring(0, 120) + '…' : s;
  } catch (e) {
    return '(表示不能)';
  }
}

/** セルを型込みで正準文字列にする。Dateは実現値、数値と文字列も区別する */
function s2CanonicalCell_(v) {
  if (v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return 'D' + s2CanonicalDate_(v);
  if (typeof v === 'number') return 'N' + v;
  if (typeof v === 'boolean') return 'B' + v;
  return 'S' + String(v);
}

/**
 * 12のB列（日時）専用のcanonical。
 * 型が Date か文字列かでハッシュが変わらないよう、必ずこちらを通す。
 */
function s2CanonicalCell12_(col, v) {
  if (col === S2_COL12.DATE) return 'T' + s2CanonicalDateTime_(v);
  return s2CanonicalCell_(v);
}

/**
 * 承認済イベントの入力スナップショット。
 *
 * 対象は V=承認済 の06行だけ。A:Wの全23列をそのままハッシュ対象にするので、
 * STEP2の結果に影響し得る値が1つでも変われば必ずハッシュが変わる。
 * 未処理行が増えただけでは承認済集合が変わらないためハッシュは不変。
 */
function s2BuildInputSnapshot_(events) {
  var approved = events.filter(function (e) { return e.status === S2_STATUS.APPROVED; });

  var rows = approved.map(function (e) {
    var cells = [];
    for (var i = 0; i < MI_COL_06.length; i++) {
      cells.push(s2CanonicalCell_(e.raw ? e.raw[i] : ''));
    }
    return { messageId: e.messageId, line: cells.join('') };
  });

  rows.sort(function (a, b) {
    return a.messageId < b.messageId ? -1 : (a.messageId > b.messageId ? 1 : 0);
  });

  var canonical = rows.map(function (r) { return r.line; }).join('');
  return {
    count: rows.length,
    columns: MI_COL_06.length,
    hash: s2Sha256_(canonical)
  };
}

/**
 * 既存顧客の12移行ハッシュ。
 *
 * 「最終的に12へ存在すべき状態」だけをハッシュする。
 * 現在12に何行あるか、各行が新規作成か既存統合かは含めない。
 * そのため1件だけ作成済みになっても migrationHash は変わらず、
 * 部分成功後も同じ expectedMigrationHash で冪等に再実行できる。
 */
function s2ComputeMigrationHash_(migrationPlans) {
  var items = s2BuildMigrationPayload_(migrationPlans);
  var lines = [];
  for (var i = 0; i < items.length; i++) lines.push(items[i].line);
  return s2Sha256_(lines.join(S2_HASH_ITEM_SEP));
}

/**
 * migrationHashの対象となるcanonical payloadを組み立てる。
 *
 * ハッシュ計算もデバッグ出力も必ずこの1関数を通す。
 * 「ハッシュはこう作っているつもり」と実際が食い違わないように、
 * デバッグ用に別の組み立てを書かない。
 */
function s2BuildMigrationPayload_(migrationPlans) {
  var items = [];
  for (var i = 0; i < migrationPlans.rows.length; i++) {
    var r = migrationPlans.rows[i];
    // 実際に12へ書くB:Pの値そのものをハッシュ対象にする。
    // マッピングを変えれば必ずハッシュが変わる。
    var cols = [];
    for (var c = 2; c <= 16; c++) {
      cols.push(String(c) + '=' + s2CanonicalCell12_(c, r.cells12[c] === undefined ? '' : r.cells12[c]));
    }
    var head = [r.messageId, r.customerId, r.propKey, r.ownNo];
    items.push({
      messageId: r.messageId,
      customerId: r.customerId,
      propKey: r.propKey,
      ownNo: r.ownNo,
      cols: cols,
      line: head.concat(cols).join(S2_HASH_FIELD_SEP)
    });
  }
  // 行の並び順でハッシュが変わらないようにする（従来と同じ既定の文字列ソート）
  items.sort(function (a, b) { return a.line < b.line ? -1 : (a.line > b.line ? 1 : 0); });
  return items;
}

/** Logger.log の1行が長すぎると読めないので分割して出す */
function s2LogChunks_(label, text, size) {
  var n = size || 300;
  Logger.log(label + ' (length=' + text.length + ')');
  for (var i = 0; i < text.length; i += n) {
    Logger.log('  [' + (Math.floor(i / n) + 1) + '] ' + text.substring(i, i + n));
  }
}

/** 12のB:Pがどの見出しかを対応づける（デバッグ表示用） */
var S2_COL12_LABEL = Object.freeze({
  2: 'B 日付', 3: 'C 顧客ID', 4: 'D 顧客名', 5: 'E 種別', 6: 'F 物件名',
  7: 'G 所在地', 8: 'H 価格', 9: 'I 間取り', 10: 'J 物件URL',
  11: 'K 総合評価', 12: 'L 良かった点', 13: 'M 懸念点', 14: 'N 見送り理由',
  15: 'O 次回アクション', 16: 'P 担当'
});

/**
 * migrationHash が mock と実シートで食い違うとき、
 * どの列のどの値が違うのかを突き合わせるための関数。
 *
 * ハッシュ本体と同じ s2BuildMigrationPayload_ を通すので、
 * 「デバッグ出力では一致するのにハッシュは違う」が起きない。
 * 読み取り専用で、書込みAPIは1つも呼ばない。
 */
function debugStepTwoMigrationHashPayload() {
  var ss = s2AssertTargetSpreadsheet_();
  var plan = buildStepTwoPlan_(ss, { includePending: false });

  // 正準化できない値があると payload生成もハッシュも例外で止まる（fail closed）。
  // どのセルが原因かを列単位で出したいので、ここでは握って先へ進む。
  var items = null, hash = null, buildError = null;
  try {
    items = s2BuildMigrationPayload_(plan.migrationPlans);
    hash = s2ComputeMigrationHash_(plan.migrationPlans);
  } catch (e) {
    buildError = e;
  }

  Logger.log('===== migrationHash canonical payload =====');
  // mock harness は S2_RUNTIME_LABEL を定義する。Apps Scriptでは未定義
  Logger.log('実行環境               : ' + (typeof S2_RUNTIME_LABEL === 'undefined' ? 'Apps Script' : S2_RUNTIME_LABEL));
  Logger.log('対象スプレッドシート   : ' + S2_ENV.TARGET_SPREADSHEET_ID);
  Logger.log('スクリプトtimezone     : ' + Session.getScriptTimeZone());
  Logger.log('シートtimezone         : ' + ss.getSpreadsheetTimeZone());
  Logger.log('canonical日時オフセット: UTC+' + (S2_CANONICAL_TZ_OFFSET_MIN / 60) + '（固定・環境非依存）');
  Logger.log('対象行数               : ' + plan.migrationPlans.rows.length);
  Logger.log('migrationHash          : ' + (hash === null ? '(算出不能)' : hash));
  if (buildError) {
    Logger.log('');
    Logger.log('!!! canonical化に失敗しました。ハッシュは生成していません !!!');
    Logger.log(String(buildError.message || buildError));
  }
  Logger.log('');

  var byId = {};
  for (var k = 0; k < plan.migrationPlans.rows.length; k++) {
    byId[plan.migrationPlans.rows[k].messageId] = plan.migrationPlans.rows[k];
  }

  // payloadが作れていればハッシュ対象の並び順で、作れていなければ元の並び順で出す
  var listed = items !== null ? items : plan.migrationPlans.rows;
  for (var i = 0; i < listed.length; i++) {
    var it = listed[i];
    var r = byId[it.messageId];
    Logger.log('--- [' + i + '] ' + it.customerId + ' / messageId=' + it.messageId + ' ---');
    Logger.log('  propKey=' + JSON.stringify(it.propKey) + ' / ownNo=' + JSON.stringify(it.ownNo));
    for (var c = 2; c <= 16; c++) {
      var v = (r && r.cells12[c] !== undefined) ? r.cells12[c] : '';
      var type = (v === null || v === undefined) ? 'null'
        : (Object.prototype.toString.call(v) === '[object Date]' ? 'Date' : typeof v);
      var before;
      if (type === 'Date') {
        // canonical化前の生の姿。環境差があればここに出る
        before = 'getTime()=' + v.getTime() + ' / toISOString()=' + v.toISOString();
      } else {
        before = JSON.stringify(v === undefined ? '' : v);
      }
      var after, note = '';
      try {
        after = s2CanonicalCell12_(c, v);
      } catch (e) {
        after = null;
        note = ' | !!! canonical化不能: ' + String(e.message || e).split(String.fromCharCode(10))[0];
      }
      Logger.log('  ' + (S2_COL12_LABEL[c] || c) +
        ' | type=' + type +
        ' | before=' + before +
        ' | after=' + (after === null ? '(不能)' : JSON.stringify(after)) +
        ' | len=' + (after === null ? '-' : after.length) + note);
    }
    Logger.log('');
  }

  if (items === null) {
    Logger.log('canonical化に失敗したため payload と migrationHash は出せません。');
    Logger.log('※ 読み取りのみ。書込みは1件も行っていません。');
    throw buildError;
  }

  // mockと1文字ずつ比較するための正本。区切り文字は制御文字なのでJSONで見えるようにする
  var json = JSON.stringify(items.map(function (x) { return x.line; }));
  s2LogChunks_('canonicalPayload JSON', json, 300);
  Logger.log('');
  Logger.log('payloadJsonSha256      : ' + s2Sha256_(json));
  Logger.log('migrationHash          : ' + hash);
  Logger.log('※ 読み取りのみ。書込みは1件も行っていません。');

  return { hash: hash, payloadJsonSha256: s2Sha256_(json), json: json, items: items };
}

/**
 * 12初回移行の入力スナップショット（読み取り専用）。
 * Phase B0 の expectedMigrationHash はここで取得する。
 */
function buildStepTwoMigrationSnapshot() {
  var ss = s2AssertTargetSpreadsheet_();
  var plan = buildStepTwoPlan_(ss, { includePending: false });
  var hash = s2ComputeMigrationHash_(plan.migrationPlans);

  Logger.log('===== 既存顧客12移行 スナップショット =====');
  Logger.log('対象スプレッドシート : ' + S2_ENV.TARGET_SPREADSHEET_ID);
  Logger.log('対象イベント          : ' + plan.migrationPlans.targets + ' 件');
  Logger.log('12へ作成予定          : ' + plan.migrationPlans.create12 + ' 行');
  Logger.log('migrationHash         : ' + hash);
  Logger.log('※ このハッシュは「最終的に12へ存在すべき状態」のみを対象とし、');
  Logger.log('   現在の12の行数や新規作成/既存統合の別は含みません。');
  Logger.log('');

  for (var j = 0; j < plan.migrationPlans.rows.length; j++) {
    var r = plan.migrationPlans.rows[j];
    Logger.log('  06行' + r.row + ' ' + r.customerId + ' / ' + r.customerName +
      ' / ' + r.propName + ' / ' + r.propertyBasis + ' → ' + r.action);
  }

  // ---- B0で実際にどこへ何を書くかを先に見せる ----
  var sh12 = s2RequireSheet_(ss, S2_SHEETS.HISTORY);
  var newRows = plan.migrationPlans.rows.filter(function (x) { return x.action === '新規作成'; });
  var plannedRows = s2PlanFree12Rows_(sh12, newRows.length);

  var kinds = [];
  var kpAllEmpty = true;
  Logger.log('');
  Logger.log('--- 12への予定書込み ---');
  Logger.log('  予定行 : [' + plannedRows.join(', ') + ']');
  for (var k = 0; k < newRows.length; k++) {
    var cells = newRows[k].cells12;
    kinds.push(String(cells[S2_COL12.KIND] || ''));
    for (var col = 11; col <= 16; col++) {
      if (String(cells[col] === undefined || cells[col] === null ? '' : cells[col]).trim() !== '') {
        kpAllEmpty = false;
      }
    }
    Logger.log(
      '  行' + plannedRows[k] +
      '  B=' + s2FormatDate_(cells[S2_COL12.DATE]) +
      ' / C=' + cells[S2_COL12.CUSTOMER_ID] +
      ' / D=' + cells[S2_COL12.CUSTOMER_NAME] +
      ' / E=' + cells[S2_COL12.KIND] +
      ' / F=' + cells[S2_COL12.PROP_NAME] +
      ' / G=' + cells[S2_COL12.ADDRESS] +
      ' / H=' + cells[S2_COL12.PRICE] +
      ' / I=' + cells[S2_COL12.LAYOUT] +
      ' / J=' + (cells[S2_COL12.PROP_URL] || '(空)')
    );
  }

  var kindAllInquiry = kinds.length > 0 && kinds.every(function (x) { return x === S2_HISTORY_KIND_INQUIRY; });
  Logger.log('');
  Logger.log('  E列が全て「' + S2_HISTORY_KIND_INQUIRY + '」 : ' + (kindAllInquiry ? 'はい' : 'いいえ → ' + kinds.join(',')));
  Logger.log('  K:P が全て空欄                : ' + (kpAllEmpty ? 'はい' : 'いいえ'));
  Logger.log('  A列（履歴ID）                 : 書き込みません。ARRAYFORMULAが自動生成します');

  return {
    targets: plan.migrationPlans.targets,
    create12: plan.migrationPlans.create12,
    migrationHash: hash,
    plannedRows: plannedRows,
    kinds: kinds,
    kindAllInquiry: kindAllInquiry,
    kpAllEmpty: kpAllEmpty,
    rows: plan.migrationPlans.rows
  };
}

/**
 * 計画のハッシュ。承認済のみのplanから作る。
 * 顧客同定や物件同定の結果が変われば必ず変わる。
 */
function s2ComputePlanHash_(plan) {
  var items = [];
  for (var i = 0; i < plan.eventPlans.length; i++) {
    var p = plan.eventPlans[i];
    items.push([
      p.messageId,
      p.customerId,
      p.source,
      p.customerGroupKey,
      p.representativeMessageId,
      p.plan01,
      p.plan04,
      p.plan12,
      p.propertyGroupKey,
      p.propertyBasis,
      // 12のA列（履歴ID）はARRAYFORMULAで行番号に依存するため、
      // 書込み先の行と種別も承認対象に含める
      'row12=' + (p.targetRow12 === undefined || p.targetRow12 === null ? '' : p.targetRow12),
      'kind12=' + (p.kind12 || ''),
      p.status06Next
    ].join(S2_HASH_FIELD_SEP));
  }
  items.sort();
  return s2Sha256_(items.join(S2_HASH_ITEM_SEP));
}

// ============================================================
// 12の冪等性判定
// ============================================================

/**
 * 顧客IDと物件が12に既にあるか判定する。
 *
 * 同一実行内は06のR列 自社管理番号が使えるので、最も強いキーで先に判定する。
 * 12には自社管理番号列が無いため、既存行はURLと正規化名+所在地で照合する。
 * incoming側と既存12側の両方を同じ正規化関数へ通す。
 */
function s2FindHistory_(customerId, ev, historyRows, plannedRows, propKey) {
  var url = String(ev.propUrl || '').trim();
  var n = normalizePropertyName_(ev.propName);
  var a = normalizeAddress_(ev.address);

  for (var q = 0; q < (plannedRows || []).length; q++) {
    var pr = plannedRows[q];
    if (pr.customerId !== customerId) continue;
    if (propKey && pr.propKey && pr.propKey === propKey) {
      return { hit: true, where: '同一実行内', basis: '自社管理番号など物件キー一致' };
    }
  }

  var pools = [historyRows, plannedRows];
  for (var p = 0; p < pools.length; p++) {
    var pool = pools[p] || [];
    for (var i = 0; i < pool.length; i++) {
      var h = pool[i];
      if (h.customerId !== customerId) continue;

      if (url && h.propUrl && h.propUrl === url) {
        return { hit: true, where: p === 0 ? '12既存行' : '同一実行内', basis: '物件URL一致', row: h.row || null };
      }
      if ((n || a) && normalizePropertyName_(h.propName) === n && normalizeAddress_(h.address) === a) {
        return { hit: true, where: p === 0 ? '12既存行' : '同一実行内', basis: '正規化物件名+所在地一致', row: h.row || null };
      }
    }
  }
  return { hit: false };
}

// ============================================================
// 承認バッチのスナップショット
// ============================================================

/**
 * 承認済バッチの入力スナップショット。
 *
 * 対象は V=承認済 の06イベントだけ。各行の A:W 全23列をハッシュ対象にするため、
 * 氏名・受信日時・媒体・問合せ内容・物件名・価格・所在地・交通・面積・間取り・URL・V・W
 * のいずれが変わっても inputSnapshotHash が変化する。
 * 未処理行が追加されただけなら、承認済集合が同じ限りハッシュは不変。
 *
 * Phase Bでは expectedInputSnapshotHash と実行直前の再計算値が一致しなければ
 * 書込みAPIを1回も呼ばずに停止する（この関数自体は読み取り専用）。
 */
function buildStepTwoApprovalSnapshot() {
  var ss = s2AssertTargetSpreadsheet_();
  var events = s2ReadEvents_(ss);
  var snap = s2BuildInputSnapshot_(events);

  var approved = events.filter(function (e) { return e.status === S2_STATUS.APPROVED; });
  approved.sort(function (a, b) {
    return a.messageId < b.messageId ? -1 : (a.messageId > b.messageId ? 1 : 0);
  });

  Logger.log('===== 承認済バッチ 入力スナップショット =====');
  Logger.log('対象スプレッドシート  : ' + S2_ENV.TARGET_SPREADSHEET_ID);
  Logger.log('承認済イベント        : ' + snap.count + ' 件');
  Logger.log('ハッシュ対象列        : A:W ' + snap.columns + ' 列');
  Logger.log('inputSnapshotHash     : ' + snap.hash);
  for (var i = 0; i < approved.length; i++) {
    Logger.log('  ' + approved[i].messageId + ' / 行' + approved[i].row +
      ' / ' + (approved[i].inquiryNo || '(空)') +
      ' / ' + (approved[i].name || '(氏名なし)'));
  }

  return {
    count: snap.count,
    columns: snap.columns,
    inputSnapshotHash: snap.hash,
    snapshotHash: snap.hash,        // 旧名の互換
    items: approved.map(function (e) {
      return { messageId: e.messageId, row: e.row, inquiryNo: e.inquiryNo, name: e.name };
    })
  };
}

/** SHA-256の16進文字列 */
function s2Sha256_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  var out = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
    out += (b < 16 ? '0' : '') + b.toString(16);
  }
  return out;
}

// ============================================================
// エントリポイント（すべて読み取り専用）
// ============================================================

/**
 * 06の「未処理」行を分類し、承認済推奨 / 要確認推奨 を提案する。
 * V列は書き換えない。判断と入力は人間が行う。
 */
function reviewPendingRows() {
  var ss = s2AssertTargetSpreadsheet_();
  var plan = buildStepTwoPlan_(ss, { includePending: true });

  var rows = [];
  for (var i = 0; i < plan.eventPlans.length; i++) {
    var p = plan.eventPlans[i];
    if (p.status06 !== S2_STATUS.PENDING) continue;
    rows.push({
      row: p.row, receivedAt: p.receivedAt, media: p.media,
      inquiryNo: p.inquiryNo, name: p.name, phone: p.phone, propName: p.propName,
      source: p.source,
      suggestion: p.needsReview ? S2_STATUS.NEEDS_REVIEW : S2_STATUS.APPROVED,
      reason: p.customerBasis
    });
  }

  Logger.log('===== 06 未処理行の分類提案（V列は変更しません）=====');
  Logger.log('対象スプレッドシート : ' + S2_ENV.TARGET_SPREADSHEET_ID);
  for (var w = 0; w < plan.warnings.length; w++) Logger.log(plan.warnings[w]);
  Logger.log('未処理 ' + rows.length + ' 件');
  Logger.log('  承認済推奨 : ' + rows.filter(function (r) { return r.suggestion === S2_STATUS.APPROVED; }).length);
  Logger.log('  要確認推奨 : ' + rows.filter(function (r) { return r.suggestion === S2_STATUS.NEEDS_REVIEW; }).length);
  Logger.log('');
  for (var j = 0; j < rows.length; j++) {
    var r = rows[j];
    Logger.log(
      '  行' + r.row + ' [' + r.media + '] ' + (r.inquiryNo || '(空)') +
      ' / ' + (r.name || '(氏名なし)') + ' / ' + (r.phone || '(電話なし)') +
      ' → ' + r.suggestion + ' / source=' + r.source + '（' + r.reason + '）'
    );
  }

  return { pending: rows.length, rows: rows, warnings: plan.warnings };
}

/**
 * Phase A用のゼロ引数プレビュー。Apps Scriptエディタから安全に実行できる。
 *
 * 06がまだ全件「未処理」の段階で、承認前に全体像を確認するためのもの。
 * 完全読み取り専用。
 *
 *   runPreviewStepTwo() … 未処理を含めた事前レビュー
 *   dryRunStepTwo()     … 承認済を対象にした本来のdryRun
 */
function runPreviewStepTwo() {
  return dryRunStepTwo({ includePending: true });
}

/**
 * STEP2のdryRun。01/04/05/06/12/13/16へ一切書き込まない。
 * 計画は buildStepTwoPlan_ が作り、この関数は表示するだけ。
 */
function dryRunStepTwo(opt) {
  var options = opt || {};
  var ss = s2AssertTargetSpreadsheet_();
  var plan = buildStepTwoPlan_(ss, {
    includePending: options.includePending === true,
    now: options.now
  });

  s2LogPlan_(plan);

  return {
    dryRun: true,
    now: plan.now,
    guards: plan.guards,
    warnings: plan.warnings,
    inputSnapshotHash: plan.inputSnapshot.hash,
    inputSnapshotCount: plan.inputSnapshot.count,
    planHash: plan.planHash,
    planHashScope: plan.planHashScope,
    events: plan.events.length,
    targets: plan.targets.length,
    plan: plan.eventPlans,
    customerGroups: plan.customerGroups,
    propertyGroups: plan.propertyGroups,
    newCustomerPlans: plan.newCustomerPlans,
    existingCustomerPlans: plan.existingCustomerPlans,
    unresolvedPlans: plan.unresolvedPlans,
    migrationPlans: plan.migrationPlans,
    plannedCustomers: plan.newCustomerPlans.map(function (g) {
      return { customerId: g.customerId, name: g.representativeName, rows: g.eventRows };
    }),
    summary: plan.summary,
    writes: { '01': 0, '04': 0, '05': 0, '06': 0, '12': 0, '13': 0, '16': 0 }
  };
}

/** 既存B000001〜B000003の12初回移行をシミュレートする */
function migrateExistingTo12DryRun() {
  var ss = s2AssertTargetSpreadsheet_();
  var plan = buildStepTwoPlan_(ss, { includePending: false });
  var m = plan.migrationPlans;

  Logger.log('===== 既存顧客の12初回移行 dryRun =====');
  Logger.log('対象（06の取込済かつB始まり）: ' + m.targets + ' 件');
  Logger.log('12へ新規作成予定           : ' + m.create12 + ' 行');
  Logger.log('01変更 : なし / 04変更 : なし / 06変更 : なし');
  for (var j = 0; j < m.rows.length; j++) {
    Logger.log('  行' + m.rows[j].row + ' ' + m.rows[j].customerId + ' / ' + m.rows[j].propName +
      ' / ' + m.rows[j].propertyBasis + ' → ' + m.rows[j].action);
  }

  return { dryRun: true, targets: m.targets, plan12: m.create12, rows: m.rows, writes: { '12': 0 } };
}

// ============================================================
// 集計と出力
// ============================================================

function s2Summarize_(customerGroups, propertyGroups, eventPlans, migrationPlans) {
  var new01 = 0, new04 = 0, reuse04 = 0, unresolved = 0, ambiguous = 0, existing = 0;

  for (var i = 0; i < customerGroups.length; i++) {
    var g = customerGroups[i];
    if (g.source === S2_SOURCE.NEW) { new01++; if (g.plan04 === '作成') new04++; }
    else if (g.source === S2_SOURCE.UNRESOLVED) unresolved++;
    else if (g.source === S2_SOURCE.AMBIGUOUS) ambiguous++;
    else { existing++; if (g.plan04 === '作成') new04++; else reuse04++; }
  }

  var new12 = 0, merged12 = 0;
  for (var p = 0; p < propertyGroups.length; p++) {
    if (propertyGroups[p].plan12 === '新規作成') new12++;
    else merged12++;
  }

  var reviewEvents = 0;
  for (var e = 0; e < eventPlans.length; e++) if (eventPlans[e].needsReview) reviewEvents++;

  return {
    events: eventPlans.length,
    groups: customerGroups.length,
    new01: new01,
    existingGroups: existing,
    new04: new04,
    reuse04: reuse04,
    new12: new12,
    merged12: merged12,
    migration12: migrationPlans ? migrationPlans.create12 : 0,
    total12: new12 + (migrationPlans ? migrationPlans.create12 : 0),
    unresolvedGroups: unresolved,
    ambiguousGroups: ambiguous,
    needsReviewEvents: reviewEvents
  };
}

function s2LogPlan_(plan) {
  var sm = plan.summary;

  Logger.log('===== STEP2 dryRun（書込みは一切行いません）=====');
  Logger.log('対象スプレッドシート : ' + S2_ENV.TARGET_SPREADSHEET_ID);
  Logger.log('実行時刻             : ' + s2FormatDate_(plan.now));
  Logger.log('未処理も含める       : ' + plan.includePending);
  for (var w = 0; w < plan.warnings.length; w++) Logger.log(plan.warnings[w]);
  Logger.log('');

  Logger.log('--- 書込みALLOWLISTと数式列の検査 ---');
  for (var g = 0; g < plan.guards.length; g++) {
    Logger.log('  ' + plan.guards[g].sheetName +
      ' 許可列=' + plan.guards[g].allowed.length + '列' +
      ' / 実シート数式列=[' + plan.guards[g].formulaCols.join(',') + ']' +
      ' / 衝突なし');
  }
  Logger.log('');

  Logger.log('--- 06各行の判定 ---');
  for (var i = 0; i < plan.eventPlans.length; i++) {
    var p = plan.eventPlans[i];
    Logger.log(
      '行' + p.row + ' ' + s2FormatDate_(p.receivedAt) + ' [' + p.media + ']' +
      ' 問合せ番号=' + (p.inquiryNo || '(空)') +
      ' 氏名=' + (p.name || '(空)') +
      ' 電話=' + (p.phone || '(空)') +
      ' 物件=' + (p.propName || '(なし)') +
      ' 自社管理番号=' + (p.ownNo || '(なし)') +
      '\n      顧客=' + (p.customerId || '—') +
      ' / source=' + p.source +
      (p.isRepresentative ? ' / 代表' : '') +
      ' / 同定根拠=' + p.customerBasis +
      '\n      01=' + p.plan01 + ' / 04=' + p.plan04 + ' / 12=' + p.plan12 +
      ' / 物件同定=' + p.propertyBasis +
      '\n      06状態=' + p.status06 + ' → ' + p.status06Next +
      (p.tour !== 'なし' ? ' / 見学予約=' + p.tour + '（' + p.tourDetail + '）' : '') +
      (p.needsReview ? ' / 要確認理由=' + p.reviewReason : '')
    );
  }

  Logger.log('');
  Logger.log('--- 顧客グループ ---');
  for (var cg = 0; cg < plan.customerGroups.length; cg++) {
    var G = plan.customerGroups[cg];
    Logger.log(
      '  [' + (G.customerId || '—') + '] source=' + G.source +
      ' / 代表=行' + G.representativeRow + ' ' + (G.representativeName || '(氏名なし)') +
      '\n      電話=' + (G.phones.join(',') || '(なし)') +
      ' / メール=' + (G.emails.join(',') || '(なし)') +
      '\n      所属06行=[' + G.eventRows.join(',') + ']' +
      ' / イベント数=' + G.events.length +
      ' / 物件数=' + G.propertyGroups.length +
      '\n      01=' + G.plan01 + ' / 04=' + G.plan04 +
      (G.candidates ? '\n      競合候補=' + G.candidates.join(' / ') : '')
    );
  }

  Logger.log('');
  Logger.log('--- 予定集計 ---');
  Logger.log('  対象イベント     : ' + sm.events);
  Logger.log('  顧客グループ     : ' + sm.groups);
  Logger.log('  01 新規          : +' + sm.new01);
  Logger.log('  01 既存グループ  : ' + sm.existingGroups);
  Logger.log('  04 作成          : +' + sm.new04 + '（既存再利用 ' + sm.reuse04 + '）');
  Logger.log('  12 新規(通常)    : +' + sm.new12 + '（既存統合 ' + sm.merged12 + '）');
  Logger.log('  12 初回移行      : +' + sm.migration12);
  Logger.log('  12 合計          : +' + sm.total12);
  Logger.log('  13               : +0');
  Logger.log('  16               : +0（自動生成禁止）');
  Logger.log('  05               : +0');
  Logger.log('  UNRESOLVED       : ' + sm.unresolvedGroups + ' グループ');
  Logger.log('  AMBIGUOUS        : ' + sm.ambiguousGroups + ' グループ');
  Logger.log('  要確認イベント   : ' + sm.needsReviewEvents);
  Logger.log('');
  Logger.log('--- Phase B用ハッシュ ---');
  Logger.log('  inputSnapshotHash : ' + plan.inputSnapshot.hash +
    '（承認済 ' + plan.inputSnapshot.count + ' 件 / A:W ' + plan.inputSnapshot.columns + '列）');
  Logger.log('  planHash          : ' + plan.planHash + '（' + plan.planHashScope + '）');
  Logger.log('');
  Logger.log('  実書込み         : 01=0 04=0 05=0 06=0 12=0 13=0 16=0（dryRun）');
}

// ============================================================
// テスト用エクスポート（GAS実行時は module が未定義のため無視される）
// ============================================================
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    S2_ENV: S2_ENV,
    S2_WRITE_ALLOWLIST: S2_WRITE_ALLOWLIST,
    S2_STATUS: S2_STATUS,
    S2_SOURCE: S2_SOURCE,
    reviewPendingRows: reviewPendingRows,
    dryRunStepTwo: dryRunStepTwo,
    runPreviewStepTwo: runPreviewStepTwo,
    migrateExistingTo12DryRun: migrateExistingTo12DryRun,
    buildStepTwoPlan_: buildStepTwoPlan_,
    buildStepTwoApprovalSnapshot: buildStepTwoApprovalSnapshot,
    s2LoadAll_: s2LoadAll_,
    s2Plan_: s2Plan_,
    s2GroupEvents_: s2GroupEvents_,
    s2PickRepresentative_: s2PickRepresentative_,
    s2BuildInputSnapshot_: s2BuildInputSnapshot_,
    s2ComputePlanHash_: s2ComputePlanHash_,
    s2ComputeMigrationHash_: s2ComputeMigrationHash_,
    s2BuildMigrationPayload_: s2BuildMigrationPayload_,
    s2CanonicalCell_: s2CanonicalCell_,
    s2CanonicalDate_: s2CanonicalDate_,
    s2CanonicalDateTime_: s2CanonicalDateTime_,
    s2CanonicalCell12_: s2CanonicalCell12_,
    debugStepTwoMigrationHashPayload: debugStepTwoMigrationHashPayload,
    s2BuildHistoryCells_: s2BuildHistoryCells_,
    s2FindFirstFree12Row_: s2FindFirstFree12Row_,
    s2FindFirstFree01Row_: s2FindFirstFree01Row_,
    s2PlanFree01Rows_: s2PlanFree01Rows_,
    s2Is01RowFree_: s2Is01RowFree_,
    s2PlanFree12Rows_: s2PlanFree12Rows_,
    S2_HISTORY_KIND_INQUIRY: S2_HISTORY_KIND_INQUIRY,
    S2_HISTORY_KIND_TOUR: S2_HISTORY_KIND_TOUR,
    S2_HISTORY_KINDS: S2_HISTORY_KINDS,
    s2HistoryKindOf_: s2HistoryKindOf_,
    s2DaysInMonth_: s2DaysInMonth_,
    buildStepTwoMigrationSnapshot: buildStepTwoMigrationSnapshot,
    s2FindHeaderRow_: s2FindHeaderRow_,
    s2FindHistory_: s2FindHistory_,
    s2PropertyKey_: s2PropertyKey_,
    s2ReadEvents_: s2ReadEvents_,
    s2ReadCustomers_: s2ReadCustomers_,
    s2ReadHistory_: s2ReadHistory_,
    s2RequireSheet_: s2RequireSheet_,
    S2_COL06: S2_COL06,
    S2_COL01: S2_COL01,
    S2_COL12: S2_COL12,
    S2_SHEETS: S2_SHEETS,
    S2_HISTORY_START_ROW: S2_HISTORY_START_ROW,
    normalizeName_: normalizeName_,
    s2Sha256_: s2Sha256_,
    detectFormulaColumns_: detectFormulaColumns_,
    assertAllowlistSafe_: assertAllowlistSafe_,
    normalizePropertyName_: normalizePropertyName_,
    normalizeAddress_: normalizeAddress_,
    parseTourDateTime_: parseTourDateTime_,
    classifyTour_: classifyTour_,
    predictCustomerId_: predictCustomerId_,
    s2PropertyKey_: s2PropertyKey_,
  };
}
