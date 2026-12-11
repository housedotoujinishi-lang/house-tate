/**
 * 買い顧客・ヒアリング個票（本番版 v11）
 * ファイル名: BuyerHearing_Prod.gs
 *
 * ■ このファイルの前提
 *   - 「買い顧客・追客管理」本番スプレッドシート1件だけを対象に動作します。
 *   - 許可IDと完全一致しないスプレッドシートでは起動時に必ず停止します。
 *     （検証用コピー・売り顧客システム・その他すべてを含む）
 *   - 売り顧客システムのシート・コードには一切アクセスしません。
 *
 * ■ 初回導入時の必須手順
 *   1. 本番スプレッドシートのバックアップコピーを取る
 *   2. メニュー「⑤ 初期設定プレビュー（読取専用）」を実行し、変更予定範囲を確認する
 *   3. 内容に問題がなければ「⑥ ヒアリング機能を初期設定」を実行する
 *   setup には自動ロールバックがないため、1 のバックアップが唯一の復旧手段です。
 *
 * ■ 元コードからの主な変更（詳細は監査レポート参照）
 *   1  16_回答DB を clear() しない（データ保護）
 *   2  onEdit による自動保存を廃止
 *   3  保存は「ヒアリングを確定保存」からのみ
 *   4  04!C は 未確認 / 確認中 / 確認済
 *   5  01/11!T は更新可能ステージのホワイトリスト制
 *   6  実際に書き込まれた値だけをログの「更新後」に記録
 *   7  顧客選択時に前顧客のIDと回答を先にクリア
 *   8  顧客選択リストに顧客IDを含める（重複顧客の誤選択防止）
 *   9  必須項目は 17_マスター から動的取得
 *   10 「対象外」を必須確認完了として計上
 *   11 読込（読取専用）と 回答行の初期作成 を分離
 *   12 空欄回答の同期仕様を明示（BH_EMPTY_POLICY）
 *   13 日付は正規表現で厳密解析（new Date 任せにしない）
 *   14 許可した1件のスプレッドシート以外では実行しない
 */

// ============================================================
// 環境ガード（要件14）
// ============================================================

const BH_ENV = Object.freeze({
  /**
   * 唯一許可するスプレッドシート（本番「買い顧客・追客管理」）。
   * 完全一致した1件でしか動作しない。検証用コピー・売り追客・その他はすべて停止する。
   * 空文字にすると全機能が停止するため、緊急停止スイッチとしても使える。
   */
  ALLOWED_SPREADSHEET_ID: '1TFAfr5UqnW_xK0JtG-XvtAzpIveva4VJ6IU8Uunw_aY',
});

/**
 * すべての入口で最初に呼ぶ。許可IDと完全一致しないスプレッドシートでは例外を投げて停止する。
 * （関数名は検証環境で実機確認済みの呼出経路を維持するためv10から変更していない）
 */
function assertTestSpreadsheet_() {
  const ss = SpreadsheetApp.getActive();
  const id = ss.getId();

  if (!BH_ENV.ALLOWED_SPREADSHEET_ID) {
    throw new Error(
      '【停止】BH_ENV.ALLOWED_SPREADSHEET_ID が未設定です。'
    );
  }
  if (id !== BH_ENV.ALLOWED_SPREADSHEET_ID) {
    throw new Error(
      `【停止】このスプレッドシートでは実行できません。\n` +
      `現在: ${id}\n` +
      `許可: ${BH_ENV.ALLOWED_SPREADSHEET_ID}`
    );
  }
  return ss;
}

// ============================================================
// 定数
// ============================================================

const BH = Object.freeze({
  FORM: '15_ヒアリング個票',
  DB: '16_顧客別回答DB',
  MASTER: '17_ヒアリング質問マスター',
  SUMMARY: '04_ヒアリング台帳',
  LOG: '05_対応ログ',
  CUSTOMER_VIEW: '99_統合顧客ビュー',
  CUSTOMER_PRIMARY: '01_顧客ステータス管理',
  CUSTOMER_MANUAL: '11_手動顧客登録',
  SELECTOR_LIST: '_選択リスト_自動生成',

  SELECTOR_CELL: 'B3',
  CUSTOMER_ID_CELL: 'G3',

  FORM_SUMMARY_ROW: 10,          // 上部集計行（B10 必須項目数 / D10 必須確認済 / F10 必須確認率 / H10 未確認必須）
  FORM_REQUIRED_TOTAL_COL: 2,    // B10 必須項目数
  FORM_REQUIRED_DONE_COL: 4,     // D10 必須確認済
  FORM_REQUIRED_RATE_COL: 6,     // F10 必須確認率
  FORM_RATE_FORMAT: '0.0%',      // 25.8% のように表示する
  FORM_HEADER_ROW: 12,     // 質問表の見出し行（QUESTION_START_ROW - 1）
  QUESTION_START_ROW: 13,
  FORM_WIDTH: 9,           // A〜I
  PRIORITY_COL: 3, // C 優先度
  ITEM_COL: 5,     // E 確認項目
  STATUS_COL: 4,   // D 確認状況
  ANSWER_COL: 6,   // F 回答・メモ

  DB_HEADER_ROW: 3,
  DB_START_ROW: 4,
  DB_WIDTH: 8,

  MASTER_HEADER_ROW: 3,
  MASTER_START_ROW: 4,
  MASTER_WIDTH: 8,

  SUMMARY_HEADER_ROW: 3,
  SUMMARY_START_ROW: 4,
  SUMMARY_WIDE_COLS: 56,   // A〜BD（回答格納域）
  SUMMARY_STAT_COL: 57,    // BE 必須項目数
  SUMMARY_TOTAL_COL: 57,   // BE 必須項目数（数式）
  SUMMARY_DONE_COL: 58,    // BF 必須確認済（GASが数値で書く）
  SUMMARY_RATE_COL: 59,    // BG 必須確認率（数式）
  SUMMARY_MISSING_COL: 60, // BH 未確認必須（数式）
  SUMMARY_WIDTH: 60,       // A〜BH

  LOG_HEADER_ROW: 3,
  LOG_WIDTH: 15,
  LOG_PHONE_COL: 5,        // E 電話番号（テキスト書式で書く）

  CUSTOMER_HEADER_ROW: 4,
  CUSTOMER_START_ROW: 5,
  CUSTOMER_WIDTH: 41,      // A〜AO
  CUSTOMER_UPDATED_COL: 36,      // AJ 更新日時
  CUSTOMER_UPDATED_FORMAT: 'yyyy/mm/dd hh:mm',
});

/** 確認状況の選択肢 */
const BH_STATUS_LIST = Object.freeze(['未確認', '確認済', '対象外']);

/** 要件10: 「対象外」も必須確認完了として数える */
const BH_DONE_STATUSES = Object.freeze(['確認済', '対象外']);

/**
 * 要件5: 01/11!T（営業ステージ）を更新してよい値のホワイトリスト。
 * これ以外（物件提案・内覧調整中・内覧予定・内覧後検討・ローン事前審査・
 * 申込検討・契約予定・契約済・長期追客・見送り・対応終了 等）は一切上書きしない。
 */
const BH_STAGE_UPDATABLE = Object.freeze([
  '', '新規反響', '初回対応中', 'ヒアリング中', 'ヒアリング済',
]);

/**
 * 要件12: 回答を空欄へ戻した場合の同期仕様（明示）
 *
 *  - 16_顧客別回答DB : 空欄をそのまま保存する（消去を記録する。DBが正本）
 *  - 04_ヒアリング台帳: 空欄で上書きする（DBのミラーとして扱う）
 *  - 01/11 顧客正本    : 上書きしない（空欄では既存値を残す）
 *                        → メール取込など他経路で入った値を個票の空欄で消さないため。
 *                        顧客正本の値を消したい場合は 01/11 を直接編集する。
 *  - 05_対応ログ       : 追記のみ。過去行は書き換えない。
 */
const BH_EMPTY_POLICY = Object.freeze({
  DB: '空欄で保存（消去を反映）',
  SUMMARY_04: '空欄で上書き（16_回答DBが正本）',
  CUSTOMER_01_11: '上書きしない（空欄では既存値を維持）',
  LOG_05: '追記のみ',
});

// ============================================================
// 期待する見出し定義（preflightで照合）
// ============================================================

const BH_FORM_HEADERS = Object.freeze([
  'No.', '区分', '優先度', '確認状況', '確認項目', '回答・メモ', '質問の聞き方', '台帳列', '同期先',
]);

const BH_MASTER_HEADERS = Object.freeze([
  'No.', '区分', '優先度', '確認項目', '質問例', '台帳列', '個票行', '主な同期先',
]);

const BH_DB_HEADERS = Object.freeze([
  '顧客ID', '顧客名', '質問No.', '確認状況', '回答・メモ', '更新日時', '更新者', '台帳同期結果',
]);

const BH_LOG_HEADERS = Object.freeze([
  '日時', '担当者', '顧客ID', '顧客名', '電話番号', '問合せ物件', 'アクション', '結果',
  '送信メール・方向性', 'メモ', '次回対応日', '次回対応内容', '更新前ステータス',
  '更新後ステータス', '入力元',
]);

/** 04_ヒアリング台帳 の固定列（A〜C と 集計列 BE〜BH） */
const BH_SUMMARY_HEAD_A_C = Object.freeze(['顧客ID', '顧客名', '確認状態']);
const BH_SUMMARY_HEAD_STATS = Object.freeze(['必須項目数', '必須確認済', '必須確認率', '未確認必須']);

/** 01/11 顧客正本で位置が固定されていなければならない列 */
const BH_CUSTOMER_EXPECT = Object.freeze([
  { col: 1, name: '顧客ID' },
  { col: 5, name: '顧客名' },
  { col: 9, name: '問合せ物件' },
  { col: 20, name: '営業ステージ' },
  { col: 24, name: '次回対応日' },
  { col: 25, name: '次回対応内容' },
  { col: 29, name: '内覧予定日' },
  { col: 36, name: '更新日時' },
  { col: 37, name: '購入希望時期' },
  { col: 38, name: '希望エリア' },
  { col: 39, name: '希望価格上限' },
  { col: 40, name: '希望間取り' },
]);

// ============================================================
// preflight 検査（書き込み前の全件検査）
//
// saveBuyerHearing() / initializeBuyerAnswerRows() は、この検査に
// 1件でも失敗した場合、16 / 04 / 01・11 / 05 のどこにも書き込まずに停止する。
// ============================================================

/**
 * @param {Spreadsheet} ss
 * @param {string} customerId 検査対象の顧客ID
 * @return {string[]} エラーメッセージ配列（空なら合格）
 */
function preflightBuyerHearing_(ss, customerId) {
  const errors = [];
  const add = (code, msg) => errors.push(`[${code}] ${msg}`);

  // ---- P01 シートの存在 ----
  const sheet = {};
  [BH.FORM, BH.DB, BH.MASTER, BH.SUMMARY, BH.LOG].forEach(name => {
    const s = ss.getSheetByName(name);
    if (!s) add('P01', `シート「${name}」がありません。`);
    else sheet[name] = s;
  });

  const primary = ss.getSheetByName(BH.CUSTOMER_PRIMARY);
  const manual = ss.getSheetByName(BH.CUSTOMER_MANUAL);
  if (!primary && !manual) {
    add('P01', `「${BH.CUSTOMER_PRIMARY}」「${BH.CUSTOMER_MANUAL}」のいずれも存在しません。`);
  }

  // 前提が崩れているとこれ以降の検査が無意味なので、ここで打ち切る
  if (errors.length) return errors;

  // ---- P02 見出しと列数 ----
  checkHeader_(add, 'P02', sheet[BH.FORM], BH.FORM_HEADER_ROW, BH_FORM_HEADERS, BH.FORM_WIDTH);
  checkHeader_(add, 'P02', sheet[BH.DB], BH.DB_HEADER_ROW, BH_DB_HEADERS, BH.DB_WIDTH);
  checkHeader_(add, 'P02', sheet[BH.MASTER], BH.MASTER_HEADER_ROW, BH_MASTER_HEADERS, BH.MASTER_WIDTH);

  const summary = sheet[BH.SUMMARY];
  if (summary.getMaxColumns() < BH.SUMMARY_WIDTH) {
    add('P02', `「${BH.SUMMARY}」の列数が${summary.getMaxColumns()}列です（${BH.SUMMARY_WIDTH}列必要）。`);
  } else {
    const headAC = summary.getRange(BH.SUMMARY_HEADER_ROW, 1, 1, 3).getDisplayValues()[0];
    BH_SUMMARY_HEAD_A_C.forEach((h, i) => {
      if (String(headAC[i] || '').trim() !== h) {
        add('P02', `「${BH.SUMMARY}」${BH.SUMMARY_HEADER_ROW}行${i + 1}列目 期待「${h}」実際「${headAC[i]}」`);
      }
    });
    const headStats = summary.getRange(BH.SUMMARY_HEADER_ROW, BH.SUMMARY_STAT_COL, 1, 4).getDisplayValues()[0];
    BH_SUMMARY_HEAD_STATS.forEach((h, i) => {
      if (String(headStats[i] || '').trim() !== h) {
        add('P02', `「${BH.SUMMARY}」${columnNumberToLetter_(BH.SUMMARY_STAT_COL + i)}列 期待「${h}」実際「${headStats[i]}」`);
      }
    });
  }

  [primary, manual].forEach(s => {
    if (!s) return;
    if (s.getMaxColumns() < BH.CUSTOMER_WIDTH) {
      add('P02', `「${s.getName()}」の列数が${s.getMaxColumns()}列です（${BH.CUSTOMER_WIDTH}列必要）。`);
      return;
    }
    const head = s.getRange(BH.CUSTOMER_HEADER_ROW, 1, 1, BH.CUSTOMER_WIDTH).getDisplayValues()[0];
    BH_CUSTOMER_EXPECT.forEach(exp => {
      const actual = String(head[exp.col - 1] || '').trim();
      if (actual !== exp.name) {
        add('P02', `「${s.getName()}」${columnNumberToLetter_(exp.col)}列 期待「${exp.name}」実際「${actual}」`);
      }
    });
  });

  // ---- P03 05_対応ログの15列完全一致 ----
  const log = sheet[BH.LOG];
  if (log.getMaxColumns() < BH.LOG_WIDTH) {
    add('P03', `「${BH.LOG}」の列数が${log.getMaxColumns()}列です（${BH.LOG_WIDTH}列必要）。`);
  } else if (log.getLastRow() < BH.LOG_HEADER_ROW) {
    add('P03', `「${BH.LOG}」の見出し行（${BH.LOG_HEADER_ROW}行目）がありません。`);
  } else {
    const head = log.getRange(BH.LOG_HEADER_ROW, 1, 1, BH.LOG_WIDTH).getDisplayValues()[0];
    BH_LOG_HEADERS.forEach((h, i) => {
      if (String(head[i] || '').trim() !== h) {
        add('P03', `「${BH.LOG}」${i + 1}列目 期待「${h}」実際「${head[i]}」`);
      }
    });
  }

  // ---- P04 顧客IDが01/11に一意に存在すること ----
  const hits = [];
  [primary, manual].forEach(s => {
    if (!s || s.getLastRow() < BH.CUSTOMER_START_ROW) return;
    const ids = s.getRange(BH.CUSTOMER_START_ROW, 1, s.getLastRow() - BH.CUSTOMER_START_ROW + 1, 1)
      .getDisplayValues().flat();
    ids.forEach((id, i) => {
      if (String(id).trim() === customerId) hits.push(`${s.getName()}!${BH.CUSTOMER_START_ROW + i}行`);
    });
  });
  if (hits.length === 0) {
    add('P04', `顧客ID「${customerId}」が ${BH.CUSTOMER_PRIMARY} / ${BH.CUSTOMER_MANUAL} に存在しません。`);
  } else if (hits.length > 1) {
    add('P04', `顧客ID「${customerId}」が${hits.length}箇所に重複しています → ${hits.join(' , ')}`);
  }

  // ---- P05 17のNo.が連番であること ----
  const master = sheet[BH.MASTER];
  const masterLast = master.getLastRow();
  let masterRows = [];
  if (masterLast < BH.MASTER_START_ROW) {
    add('P05', `「${BH.MASTER}」に設問がありません。`);
  } else {
    masterRows = master
      .getRange(BH.MASTER_START_ROW, 1, masterLast - BH.MASTER_START_ROW + 1, BH.MASTER_WIDTH)
      .getDisplayValues()
      .filter(row => String(row[0] || '').trim() !== '');

    masterRows.forEach((row, i) => {
      const no = Number(row[0]);
      if (!Number.isFinite(no) || no !== i + 1) {
        add('P05', `「${BH.MASTER}」${BH.MASTER_START_ROW + i}行目のNo.が連番ではありません（期待 ${i + 1} / 実際「${row[0]}」）。`);
      }
    });
  }

  // ---- P06 17の個票行と15の実際の行が一致すること ----
  const form = sheet[BH.FORM];
  if (masterRows.length) {
    const lastQuestionRow = BH.QUESTION_START_ROW + masterRows.length - 1;
    if (form.getMaxRows() < lastQuestionRow) {
      add('P06', `「${BH.FORM}」の行数が${form.getMaxRows()}行です（${lastQuestionRow}行必要）。`);
    } else {
      const items = form
        .getRange(BH.QUESTION_START_ROW, BH.ITEM_COL, masterRows.length, 1)
        .getDisplayValues().flat();

      masterRows.forEach((row, i) => {
        const expectedRow = BH.QUESTION_START_ROW + i;
        const declaredRow = Number(row[6]);
        if (Number.isFinite(declaredRow) && declaredRow !== expectedRow) {
          add('P06', `「${BH.MASTER}」No.${row[0]} の個票行「${declaredRow}」が実際の行「${expectedRow}」と一致しません。`);
        }
        const masterItem = String(row[3] || '').trim();
        const formItem = String(items[i] || '').trim();
        if (masterItem && formItem && masterItem !== formItem) {
          add('P06', `「${BH.FORM}」${expectedRow}行の確認項目「${formItem}」がマスターNo.${row[0]}「${masterItem}」と一致しません。`);
        }
      });
    }
  }

  // ---- P07 16の 顧客ID＋質問No. が重複していないこと ----
  const dupKeys = findDuplicateDbKeys_(sheet[BH.DB]);
  dupKeys.forEach(d => {
    add('P07', `「${BH.DB}」で 顧客ID「${d.customerId}」× 質問No.${d.no} が${d.rows.length}行重複しています → ${d.rows.map(r => r + '行').join(' , ')}`);
  });

  // ---- P08 04の顧客IDが重複していないこと ----
  if (summary.getLastRow() >= BH.SUMMARY_START_ROW) {
    const ids = summary
      .getRange(BH.SUMMARY_START_ROW, 1, summary.getLastRow() - BH.SUMMARY_START_ROW + 1, 1)
      .getDisplayValues().flat();
    const rowsOf = new Map();
    ids.forEach((id, i) => {
      const key = String(id).trim();
      if (!key) return;
      if (!rowsOf.has(key)) rowsOf.set(key, []);
      rowsOf.get(key).push(BH.SUMMARY_START_ROW + i);
    });
    rowsOf.forEach((rows, key) => {
      if (rows.length > 1) {
        add('P08', `「${BH.SUMMARY}」で 顧客ID「${key}」が${rows.length}行重複しています → ${rows.map(r => r + '行').join(' , ')}`);
      }
    });
  }

  return errors;
}

function checkHeader_(add, code, sheet, headerRow, expected, width) {
  if (!sheet) return;
  if (sheet.getMaxColumns() < width) {
    add(code, `「${sheet.getName()}」の列数が${sheet.getMaxColumns()}列です（${width}列必要）。`);
    return;
  }
  if (sheet.getLastRow() < headerRow) {
    add(code, `「${sheet.getName()}」の見出し行（${headerRow}行目）がありません。`);
    return;
  }
  const head = sheet.getRange(headerRow, 1, 1, width).getDisplayValues()[0];
  expected.forEach((h, i) => {
    if (String(head[i] || '').trim() !== h) {
      add(code, `「${sheet.getName()}」${headerRow}行${columnNumberToLetter_(i + 1)}列 期待「${h}」実際「${head[i]}」`);
    }
  });
}

/**
 * 16_回答DB の 顧客ID＋質問No. 重複を検出する。
 * 重複があるとCOUNTIFSによる必須確認数が二重計上されるため、保存を止める根拠になる。
 * @return {{customerId:string,no:number,rows:number[]}[]}
 */
function findDuplicateDbKeys_(db, onlyCustomerId) {
  const lastRow = db.getLastRow();
  if (lastRow < BH.DB_START_ROW) return [];

  const values = db.getRange(BH.DB_START_ROW, 1, lastRow - BH.DB_START_ROW + 1, 3).getDisplayValues();
  const rowsOf = new Map();

  values.forEach((row, i) => {
    const id = String(row[0] || '').trim();
    const no = String(row[2] || '').trim();
    if (!id || !no) return;
    if (onlyCustomerId && id !== onlyCustomerId) return;
    const key = `${id}|${no}`;
    if (!rowsOf.has(key)) rowsOf.set(key, []);
    rowsOf.get(key).push(BH.DB_START_ROW + i);
  });

  const out = [];
  rowsOf.forEach((rows, key) => {
    if (rows.length > 1) {
      const parts = key.split('|');
      out.push({ customerId: parts[0], no: Number(parts[1]), rows });
    }
  });
  return out;
}

// ============================================================
// メニュー / 簡易トリガー
// ============================================================

function onOpen() {
  try { crmFastMenu20261211(); } catch (_) {}
  SpreadsheetApp.getUi()
    .createMenu('買い顧客ツール')
    .addItem('① 顧客選択リストを更新', 'refreshCustomerSelector')
    .addItem('② 選択顧客を読み込む（読取のみ）', 'loadBuyerHearing')
    .addItem('③ 回答行を初期作成（この顧客）', 'initializeBuyerAnswerRows')
    .addSeparator()
    .addItem('④ ヒアリングを確定保存', 'saveBuyerHearing')
    .addSeparator()
    .addItem('個票の入力欄をクリア', 'clearBuyerHearingForm')
    .addItem('⑤ 初期設定プレビュー（読取専用）', 'previewBuyerHearingSetup')
    .addItem('⑥ ヒアリング機能を初期設定', 'setupBuyerHearingSystem')
    .addToUi();
}

/**
 * 要件2・3・7:
 *   - 回答の自動保存は行わない（保存は ④ からのみ）
 *   - 顧客選択セルが変わったら、前顧客のIDと回答を即クリアするだけ
 *   - 読込も自動では行わない（誤爆と権限エラーを避けるため ② を明示実行）
 */
function onEdit(e) {
  if (!e || !e.range) return;

  const ss = SpreadsheetApp.getActive();
  if (ss.getId() !== BH_ENV.ALLOWED_SPREADSHEET_ID) return;  // 許可ID以外では何もしない

  const sheet = e.range.getSheet();
  if (sheet.getName() !== BH.FORM) return;
  if (e.range.getA1Notation() !== BH.SELECTOR_CELL) return;

  // 前顧客の残骸を残さない
  clearFormBody_(sheet);
  sheet.getRange(BH.CUSTOMER_ID_CELL).clearContent();
  clearCustomerHeader_(sheet);

  ss.toast(
    'メニュー「② 選択顧客を読み込む」を実行してください。（自動保存は行いません）',
    '買い顧客ツール',
    6
  );
}

// ============================================================
// ① 顧客選択リスト（要件8）
// ============================================================

/**
 * 要件8: 顧客IDを先頭に含む選択ラベルを生成し、専用の隠しシートへ書き出す。
 * 99_統合顧客ビューの数式を壊さないため、書き込み先は生成専用シートのみ。
 */
function refreshCustomerSelector() {
  const ss = assertTestSpreadsheet_();
  const list = buildSelectorList_(ss);

  if (!list.length) {
    SpreadsheetApp.getUi().alert('01/11 に顧客が見つかりませんでした。');
    return;
  }

  const sheet = getOrCreateSelectorSheet_(ss);
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    sheet.getRange(2, 1, lastRow - 1, 3).clearContent();  // 生成専用シートのみクリア
  }
  sheet.getRange(2, 1, list.length, 3)
    .setValues(list.map(x => [x.label, x.id, x.source]));

  const form = requireSheet_(ss, BH.FORM);
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInRange(sheet.getRange(2, 1, list.length, 1), true)
    .setAllowInvalid(false)
    .build();
  form.getRange(BH.SELECTOR_CELL).setDataValidation(rule);

  ss.toast(`顧客選択リストを更新しました（${list.length}件）。`, '買い顧客ツール', 5);
}

function buildSelectorList_(ss) {
  const seen = new Set();
  const out = [];

  [BH.CUSTOMER_PRIMARY, BH.CUSTOMER_MANUAL].forEach(name => {
    const sheet = ss.getSheetByName(name);
    if (!sheet) return;
    const lastRow = sheet.getLastRow();
    if (lastRow < BH.CUSTOMER_START_ROW) return;

    const width = Math.min(sheet.getMaxColumns(), BH.CUSTOMER_WIDTH);
    const rows = sheet
      .getRange(BH.CUSTOMER_START_ROW, 1, lastRow - BH.CUSTOMER_START_ROW + 1, width)
      .getDisplayValues();

    rows.forEach(row => {
      const id = String(row[0] || '').trim();
      if (!id || seen.has(id)) return;
      seen.add(id);

      const customerName = String(row[4] || '').trim();
      const property = String(row[8] || '').trim();
      const received = String(row[1] || '').trim().slice(0, 10);
      // 顧客IDを先頭に置く。同名顧客・同一物件でも一意に識別できる。
      out.push({
        label: [id, customerName, property, received].filter(Boolean).join('｜'),
        id,
        source: name,
      });
    });
  });

  return out;
}

function getOrCreateSelectorSheet_(ss) {
  let sheet = ss.getSheetByName(BH.SELECTOR_LIST);
  if (!sheet) {
    sheet = ss.insertSheet(BH.SELECTOR_LIST);
    sheet.hideSheet();
  }
  if (sheet.getRange('A1').getDisplayValue() !== '選択ラベル') {
    sheet.getRange('A1:C1').setValues([['選択ラベル', '顧客ID', '取得元']]);
    sheet.setFrozenRows(1);
    sheet.setColumnWidth(1, 420);
  }
  return sheet;
}

// ============================================================
// ② 読込（読取専用・要件7/11）
// ============================================================

/**
 * 要件11: この関数はDBへ行を作らない。純粋な読込のみ。
 * 要件7 : 最初に前顧客のIDと回答をクリアしてから読み込む。
 */
function loadBuyerHearing() {
  const ss = assertTestSpreadsheet_();
  const form = requireSheet_(ss, BH.FORM);
  const master = getMasterRows_(ss);

  // --- 要件7: まず必ずクリア ---
  form.getRange(BH.CUSTOMER_ID_CELL).clearContent();
  clearCustomerHeader_(form);
  clearFormBody_(form, master.length);
  SpreadsheetApp.flush();

  const label = String(form.getRange(BH.SELECTOR_CELL).getDisplayValue() || '').trim();
  if (!label) {
    ss.toast('顧客が選択されていません。', '買い顧客ツール', 4);
    return;
  }

  const customer = findCustomerByLabel_(ss, label);
  if (!customer) {
    SpreadsheetApp.getUi().alert(
      '選択した顧客が 01/11 に見つかりません。\n' +
      '「① 顧客選択リストを更新」を実行してから選び直してください。'
    );
    return;
  }

  form.getRange(BH.CUSTOMER_ID_CELL).setValue(customer.id);
  writeCustomerHeader_(form, customer);

  const db = getDbSheet_(ss, false);        // 無ければ例外（勝手に作らない）
  const found = writeAnswersToForm_(db, form, customer.id, master);

  if (found === 0) {
    ss.toast(
      `${customer.name}様の回答行は未作成です。必要なら「③ 回答行を初期作成」を実行してください。`,
      '買い顧客ツール', 8
    );
  } else {
    ss.toast(`${customer.name}様の回答を読み込みました（${found}/${master.length}件）。`,
      '買い顧客ツール', 5);
  }
}

// ============================================================
// ③ 回答行の初期作成（要件11で分離）
// ============================================================

/**
 * 要件11: 読込とは別操作。選択中の顧客について
 *   - 04_ヒアリング台帳の行を確保
 *   - 16_回答DBに不足している質問行を追加（既存行は絶対に上書きしない）
 */
function initializeBuyerAnswerRows() {
  const ss = assertTestSpreadsheet_();
  const form = requireSheet_(ss, BH.FORM);
  const customerId = String(form.getRange(BH.CUSTOMER_ID_CELL).getDisplayValue() || '').trim();

  if (!customerId) {
    SpreadsheetApp.getUi().alert('先に「② 選択顧客を読み込む」を実行してください。');
    return;
  }

  // ---- preflight（読み取りのみ）: 1件でも失敗したら 16 / 04 へ一切書き込まない ----
  // 16 の作成・見出し設定は setupBuyerHearingSystem() だけが行う。ここでは作らない。
  const errors = preflightBuyerHearing_(ss, customerId);
  if (errors.length) {
    SpreadsheetApp.getUi().alert(buildPreflightMessage_(errors));
    return;
  }

  // preflight 通過後に取得する。作成はしない（allowCreate = false）
  const db = getDbSheet_(ss, false);

  const customer = findCustomerById_(ss, customerId);
  if (!customer) throw new Error(`顧客ID ${customerId} が見つかりません。`);

  const master = getMasterRows_(ss);
  const summaryRow = ensureSummaryRow_(ss, customer.id, customer.name, master);
  const added = addMissingDbRows_(ss, db, customer, master, summaryRow);

  // 既に16へ回答が入っている顧客でも集計が合うように、DBの実データから数え直す
  writeSummaryResolvedCount_(
    requireSheet_(ss, BH.SUMMARY), summaryRow,
    countResolvedRequiredFromDb_(db, customer.id, master)
  );

  SpreadsheetApp.flush();
  loadBuyerHearing();

  ss.toast(`${customer.name}様の回答行を${added}件作成しました。`, '買い顧客ツール', 5);
}

// ============================================================
// ④ 確定保存（要件3）
// ============================================================

/**
 * 要件3: 保存はこの関数からのみ。onEditからは呼ばない。
 */
function saveBuyerHearing() {
  const ss = assertTestSpreadsheet_();
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(10000)) {
    throw new Error('他の更新処理中です。数秒後にもう一度実行してください。');
  }

  try {
    const form = requireSheet_(ss, BH.FORM);
    const customerId = String(form.getRange(BH.CUSTOMER_ID_CELL).getDisplayValue() || '').trim();
    if (!customerId) {
      SpreadsheetApp.getUi().alert('先に「② 選択顧客を読み込む」で顧客を確定してください。');
      return;
    }

    // ---- preflight: ここを通らない限り 16 / 04 / 01・11 / 05 へ一切書き込まない ----
    const errors = preflightBuyerHearing_(ss, customerId);
    if (errors.length) {
      SpreadsheetApp.getUi().alert(buildPreflightMessage_(errors));
      return;
    }

    const customer = findCustomerById_(ss, customerId);
    if (!customer) throw new Error(`顧客ID ${customerId} が見つかりません。`);

    const master = getMasterRows_(ss);
    const n = master.length;

    const statuses = form
      .getRange(BH.QUESTION_START_ROW, BH.STATUS_COL, n, 1)
      .getDisplayValues().flat()
      .map(v => normalizeStatus_(v));
    const answers = form
      .getRange(BH.QUESTION_START_ROW, BH.ANSWER_COL, n, 1)
      .getDisplayValues().flat()
      .map(v => String(v == null ? '' : v).trim());

    const db = getDbSheet_(ss, false);          // 作成はしない（setup専用）
    const summarySheet = requireSheet_(ss, BH.SUMMARY);
    const logSheet = requireSheet_(ss, BH.LOG);

    // ---- 書込みは 16 → 04 → 01/11 → 05 の順。途中で失敗したら逆順にロールバック ----
    const undo = [];
    let result;

    try {
      // 1) 16_回答DB（正本）
      const dbPlan = planDbUpsert_(db, customer, master, statuses, answers);
      undo.push({ label: '16_顧客別回答DB', fn: () => undoDbUpsert_(db, dbPlan) });
      applyDbUpsert_(db, dbPlan);

      // 2) 04_ヒアリング台帳
      const summaryPlan = planSummary_(summarySheet, customer, master, statuses, answers);
      undo.push({ label: '04_ヒアリング台帳', fn: () => undoSummary_(summarySheet, summaryPlan) });
      applySummary_(summarySheet, summaryPlan, master);

      // 3) 01/11 顧客正本
      const customerPlan = planCustomerMaster_(ss, customer, master, statuses, answers);
      undo.push({ label: '01/11 顧客正本', fn: () => undoCustomerMaster_(customerPlan) });
      applyCustomerMaster_(customerPlan);
      result = customerPlan.result;

      // 4) 05_対応ログ
      const logPlan = planLog_(logSheet, customer, master, statuses, answers, result);
      undo.push({ label: '05_対応ログ', fn: () => undoLog_(logSheet, logPlan) });
      applyLog_(logSheet, logPlan);

      SpreadsheetApp.flush();

    } catch (saveError) {
      const rollbackErrors = runRollback_(undo);
      SpreadsheetApp.flush();
      throw new Error(buildSaveFailureMessage_(saveError, rollbackErrors));
    }

    let msg = `${customer.name}様のヒアリングを保存しました。`;
    if (!result.stageApplied) msg += `\n営業ステージは変更していません（${result.skipReason}）。`;
    if (result.dateWarnings.length) {
      msg += `\n日付として解釈できなかった回答: ${result.dateWarnings.join(' / ')}`;
    }
    SpreadsheetApp.getUi().alert(msg);

  } finally {
    lock.releaseLock();
  }
}

// ============================================================
// 初期設定
// ============================================================

/**
 * 【完全読み取り専用】setupBuyerHearingSystem() が何をするかを事前に表示する。
 *
 * このメソッドはシートの作成・書込み・書式変更・入力規則変更を一切行わない。
 * 結果は Logger（実行ログ）へ出力する。
 * setupBuyerHearingSystem() は、この内容を人が確認したうえで明示的に実行する前提。
 */
function previewBuyerHearingSetup() {
  const ss = assertTestSpreadsheet_();
  const out = [];
  const say = line => out.push(line);

  say('==================================================');
  say(' setupBuyerHearingSystem() 実行プレビュー（読み取り専用）');
  say('==================================================');
  say(`対象Spreadsheet ID : ${ss.getId()}`);
  say(`対象Spreadsheet名  : ${ss.getName()}`);
  say(`許可ID             : ${BH_ENV.ALLOWED_SPREADSHEET_ID}`);
  say(`許可IDと一致       : ${ss.getId() === BH_ENV.ALLOWED_SPREADSHEET_ID ? '一致（実行可）' : '★不一致★'}`);
  say('');

  // ---- 1. 必要シートの存在 ----
  say('--- 1. 必要シートの存在 ---');
  const names = [
    BH.FORM, BH.DB, BH.MASTER, BH.SUMMARY, BH.LOG,
    BH.CUSTOMER_PRIMARY, BH.CUSTOMER_MANUAL, BH.SELECTOR_LIST,
  ];
  const sheets = {};
  names.forEach(name => {
    const s = ss.getSheetByName(name);
    sheets[name] = s;
    say(`  ${s ? '○' : '×'} ${name}${s ? `（${s.getLastRow()}行 × ${s.getMaxColumns()}列）` : '（存在しない）'}`);
  });
  say('');

  // ---- 2. 現在の見出し ----
  say('--- 2. 現在の見出し ---');
  const showHeader = (name, headerRow, width) => {
    const s = sheets[name];
    if (!s) { say(`  ${name}: シートが無いため取得できません`); return; }
    if (s.getLastRow() < headerRow || s.getMaxColumns() < width) {
      say(`  ${name}: 見出し行${headerRow} / ${width}列に届きません`);
      return;
    }
    const head = s.getRange(headerRow, 1, 1, width).getDisplayValues()[0];
    say(`  ${name}（${headerRow}行目）: ${head.map(v => String(v || '').trim()).join(' | ')}`);
  };
  showHeader(BH.FORM, BH.FORM_HEADER_ROW, BH.FORM_WIDTH);
  showHeader(BH.DB, BH.DB_HEADER_ROW, BH.DB_WIDTH);
  showHeader(BH.MASTER, BH.MASTER_HEADER_ROW, BH.MASTER_WIDTH);
  showHeader(BH.LOG, BH.LOG_HEADER_ROW, BH.LOG_WIDTH);
  if (sheets[BH.SUMMARY]) {
    const s = sheets[BH.SUMMARY];
    if (s.getMaxColumns() >= BH.SUMMARY_WIDTH) {
      const ac = s.getRange(BH.SUMMARY_HEADER_ROW, 1, 1, 3).getDisplayValues()[0];
      const st = s.getRange(BH.SUMMARY_HEADER_ROW, BH.SUMMARY_STAT_COL, 1, 4).getDisplayValues()[0];
      say(`  ${BH.SUMMARY}（A:C）  : ${ac.join(' | ')}`);
      say(`  ${BH.SUMMARY}（BE:BH）: ${st.join(' | ')}`);
    } else {
      say(`  ${BH.SUMMARY}: ${s.getMaxColumns()}列しかありません（${BH.SUMMARY_WIDTH}列必要）`);
    }
  }
  [BH.CUSTOMER_PRIMARY, BH.CUSTOMER_MANUAL].forEach(name => {
    const s = sheets[name];
    if (!s || s.getMaxColumns() < BH.CUSTOMER_WIDTH) return;
    const head = s.getRange(BH.CUSTOMER_HEADER_ROW, 1, 1, BH.CUSTOMER_WIDTH).getDisplayValues()[0];
    const picked = BH_CUSTOMER_EXPECT
      .map(e => `${columnNumberToLetter_(e.col)}=${String(head[e.col - 1] || '').trim()}`)
      .join(' , ');
    say(`  ${name}（${BH.CUSTOMER_HEADER_ROW}行目・要点）: ${picked}`);
  });
  say('');

  // ---- 3. 16を新規作成する必要があるか ----
  say('--- 3. 16_顧客別回答DB ---');
  const db = sheets[BH.DB];
  if (!db) {
    say('  新規作成が必要: はい（setupが insertSheet して見出しを書きます）');
  } else {
    const headerOk = isDbHeaderValid_(db);
    const dataRows = Math.max(0, db.getLastRow() - BH.DB_START_ROW + 1);
    say(`  新規作成が必要: いいえ（既存 ${dataRows}行のデータ）`);
    say(`  見出しの状態  : ${headerOk ? '正常（変更しません）' : '不一致'}`);
    if (!headerOk) {
      say(dataRows > 0
        ? '  → データがあるため setup は例外で停止します（自動修復しません）'
        : '  → 空のため setup が見出し8列だけを書きます（clearはしません）');
    }
  }
  say('');

  // ---- 4〜7. 04の必須項目数 ----
  say('--- 4. 04_ヒアリング台帳 ---');
  let masterRequired = 0;
  try {
    const master = getMasterRows_(ss);
    masterRequired = master.filter(m => m.priority === '必須').length;
    say(`  17から算出した必須項目数 : ${masterRequired}`);
    say(`  17の設問総数             : ${master.length}`);
  } catch (err) {
    say(`  17の読み取りに失敗: ${err.message}`);
  }

  const summary = sheets[BH.SUMMARY];
  let customerRows = [];
  if (summary && summary.getLastRow() >= BH.SUMMARY_START_ROW) {
    const height = summary.getLastRow() - BH.SUMMARY_START_ROW + 1;
    const ids = summary.getRange(BH.SUMMARY_START_ROW, 1, height, 1).getDisplayValues().flat();
    const be = summary.getMaxColumns() >= BH.SUMMARY_STAT_COL
      ? summary.getRange(BH.SUMMARY_START_ROW, BH.SUMMARY_STAT_COL, height, 1).getDisplayValues().flat()
      : [];
    ids.forEach((id, i) => {
      if (String(id).trim()) {
        customerRows.push({ row: BH.SUMMARY_START_ROW + i, id: String(id).trim(), be: String(be[i] || '').trim() });
      }
    });
  }
  say(`  既存顧客数               : ${customerRows.length}`);

  const beCounts = {};
  customerRows.forEach(r => { beCounts[r.be] = (beCounts[r.be] || 0) + 1; });
  const beSummary = Object.keys(beCounts).map(k => `${k === '' ? '(空)' : k}:${beCounts[k]}行`).join(' , ');
  say(`  現在の必須項目数(BE)分布 : ${beSummary || '（データなし）'}`);

  const changing = customerRows.filter(r => String(r.be) !== String(masterRequired));
  say(`  ${beSummary ? Object.keys(beCounts).join('/') : '?'} → ${masterRequired} へ変わる対象行数 : ${changing.length}`);
  if (changing.length) {
    say(`    対象行: ${changing.map(r => `${r.row}行(${r.id}:${r.be || '空'})`).join(' , ')}`);
  }
  say(`  数式を変更する行数(BE:BH): ${customerRows.length}行 × 4列 = ${customerRows.length * 4}セル`);
  say('');

  // ---- 8. 01/11 のAJ列に文字列が残っている件数 ----
  say('--- 5. 01/11 のAJ列（更新日時） ---');
  [BH.CUSTOMER_PRIMARY, BH.CUSTOMER_MANUAL].forEach(name => {
    const s = sheets[name];
    if (!s) { say(`  ${name}: 存在しません`); return; }
    if (s.getMaxColumns() < BH.CUSTOMER_UPDATED_COL || s.getLastRow() < BH.CUSTOMER_START_ROW) {
      say(`  ${name}: 対象行なし`);
      return;
    }
    const height = s.getLastRow() - BH.CUSTOMER_START_ROW + 1;
    const values = s.getRange(BH.CUSTOMER_START_ROW, BH.CUSTOMER_UPDATED_COL, height, 1).getValues().flat();
    let text = 0, date = 0, empty = 0;
    values.forEach(v => {
      if (v === '' || v === null) empty++;
      else if (v instanceof Date) date++;
      else text++;
    });
    say(`  ${name}: 文字列 ${text}件 / Date ${date}件 / 空 ${empty}件`);
    if (text > 0) say(`    → 文字列 ${text}件 は、その顧客を保存するまで文字列のまま残ります`);
  });
  say('');

  // ---- 9. 選択リスト ----
  say('--- 6. 顧客選択リスト ---');
  let selectorCount = 0;
  try {
    selectorCount = buildSelectorList_(ss).length;
  } catch (err) {
    say(`  生成の試算に失敗: ${err.message}`);
  }
  say(`  作成予定の選択リスト件数 : ${selectorCount}`);
  say(`  出力先                   : ${BH.SELECTOR_LIST}（${sheets[BH.SELECTOR_LIST] ? '既存・A2:C を再生成' : '新規作成'}）`);
  say('');

  // ---- 10. 変更予定の範囲 ----
  say('--- 7. setup実行時に変更予定の範囲 ---');
  let questionCount = 0;
  try { questionCount = getMasterRows_(ss).length; } catch (err) { questionCount = 0; }
  const lastQ = BH.QUESTION_START_ROW + Math.max(questionCount, 1) - 1;

  say(`  [作成] ${BH.DB}                 : ${db ? '作成しない' : '新規シート＋見出し A1 / A3:H3'}`);
  say(`  [作成] ${BH.SELECTOR_LIST}      : ${sheets[BH.SELECTOR_LIST] ? 'A2:C を再生成' : '新規シート＋A1:C1'}`);
  say(`  [書式] ${BH.FORM}!A${BH.QUESTION_START_ROW}:I${lastQ}  : 折り返し・背景・条件付き書式`);
  say(`  [書式] ${BH.FORM}!B3:E3         : 背景・太字`);
  say(`  [数式] ${BH.FORM}!B${BH.FORM_SUMMARY_ROW}            : 必須項目数（C列から動的に集計）`);
  say(`  [数式] ${BH.FORM}!D${BH.FORM_SUMMARY_ROW}            : 必須確認済（確認済＋対象外を加算）`);
  say(`  [書式] ${BH.FORM} 列幅          : A〜I の9列`);
  say(`  [数式] ${BH.SUMMARY}!BE:BH      : ${customerRows.length}行`);
  say(`  [書式] ${BH.CUSTOMER_PRIMARY}!AJ / ${BH.CUSTOMER_MANUAL}!AJ : 表示形式 ${BH.CUSTOMER_UPDATED_FORMAT}`);
  say('');

  say('--- 8. 入力規則を変更する範囲 ---');
  say(`  ${BH.FORM}!${BH.SELECTOR_CELL}            : ${BH.SELECTOR_LIST}!A2:A${selectorCount + 1} の値`);
  say(`  ${BH.FORM}!D${BH.QUESTION_START_ROW}:D${lastQ} : ${BH_STATUS_LIST.join(' / ')}`);
  say('');

  say('--- 9. 変更しないもの ---');
  say('  00 / 02 / 03 / 06 / 07 / 08 / 09 / 10 / 12 / 13 / 14 / 99 : 読み書きとも一切なし');
  say(`  ${BH.DB} の既存データ行 : 変更なし（clearは行いません）`);
  say(`  ${BH.SUMMARY} のA〜BD   : 変更なし（setupは数式列のみ）`);
  say('');
  say('==================================================');
  say(' 以上はプレビューです。シートは一切変更していません。');
  say(' 内容を確認のうえ、setupBuyerHearingSystem() を手動で実行してください。');
  say('==================================================');

  const text = out.join('\n');
  Logger.log(text);
  return text;
}

function setupBuyerHearingSystem() {
  const ss = assertTestSpreadsheet_();
  const master = getMasterRows_(ss);

  const db = getDbSheet_(ss, true);   // 要件1: 既存データがあれば絶対にclearしない
  configureForm_(ss, master);
  configureSummaryCompletion_(ss, master, db);
  configureCustomerDateFormats_(ss);
  refreshCustomerSelector();

  SpreadsheetApp.flush();
  ss.toast('ヒアリング個票の初期設定が完了しました。', '買い顧客ツール', 5);
}

/**
 * 要件1: clear() を一切呼ばない。
 *  - シートが無い     → 新規作成して見出しを書く
 *  - 見出しが正しい   → そのまま使う
 *  - 見出しが違う
 *      - データあり   → 例外で停止（人が確認する。自動修復しない）
 *      - データ無し   → 見出しだけ書く（clearはしない）
 */
function getDbSheet_(ss, createIfMissing) {
  let sheet = ss.getSheetByName(BH.DB);

  if (!sheet) {
    if (!createIfMissing) {
      throw new Error(
        `シート「${BH.DB}」がありません（setup未実行）。\n` +
        '「⑥ ヒアリング機能を初期設定」を実行してください。' +
        `シートの作成と見出し設定は setupBuyerHearingSystem() だけが行います。`
      );
    }
    sheet = ss.insertSheet(BH.DB);
    writeDbHeader_(sheet);
    return sheet;
  }

  if (isDbHeaderValid_(sheet)) return sheet;

  const hasData = sheet.getLastRow() >= BH.DB_START_ROW;
  if (hasData) {
    throw new Error(
      `「${BH.DB}」の見出しが想定と異なりますが、データ行が存在します。\n` +
      'データ保護のため自動修復は行いません。見出し（3行目: 顧客ID / 顧客名 / 質問No. / ' +
      '確認状況 / 回答・メモ / 更新日時 / 更新者 / 台帳同期結果）を手動で確認してください。'
    );
  }
  if (!createIfMissing) {
    throw new Error(
      `「${BH.DB}」の見出しが未設定です（setup未実行）。「⑥ ヒアリング機能を初期設定」を実行してください。`
    );
  }
  writeDbHeader_(sheet);
  return sheet;
}

function isDbHeaderValid_(sheet) {
  if (sheet.getLastRow() < BH.DB_HEADER_ROW) return false;
  const header = sheet.getRange(BH.DB_HEADER_ROW, 1, 1, BH.DB_WIDTH).getDisplayValues()[0];
  return BH_DB_HEADERS.every((h, i) => String(header[i] || '').trim() === h);
}

function writeDbHeader_(sheet) {
  sheet.getRange('A1').setValue('顧客別ヒアリング回答DB');
  sheet.getRange(BH.DB_HEADER_ROW, 1, 1, BH.DB_WIDTH).setValues([BH_DB_HEADERS.slice()]);
  sheet.setFrozenRows(BH.DB_HEADER_ROW);
  sheet.getRange('A1:H1')
    .setBackground('#1F4E78').setFontColor('#FFFFFF')
    .setFontWeight('bold').setFontSize(14);
  sheet.getRange(BH.DB_HEADER_ROW, 1, 1, BH.DB_WIDTH)
    .setBackground('#4472C4').setFontColor('#FFFFFF')
    .setFontWeight('bold').setHorizontalAlignment('center').setWrap(true);
  sheet.setColumnWidth(1, 95);
  sheet.setColumnWidth(2, 140);
  sheet.setColumnWidth(3, 90);
  sheet.setColumnWidth(4, 90);
  sheet.setColumnWidth(5, 380);
  sheet.setColumnWidth(6, 150);
  sheet.setColumnWidth(7, 150);
  sheet.setColumnWidth(8, 150);
}

function configureForm_(ss, master) {
  const form = requireSheet_(ss, BH.FORM);
  const n = master.length;
  const lastRow = BH.QUESTION_START_ROW + n - 1;

  const statusRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(BH_STATUS_LIST.slice(), true)
    .setAllowInvalid(false)
    .build();
  form.getRange(BH.QUESTION_START_ROW, BH.STATUS_COL, n, 1).setDataValidation(statusRule);

  setFormSummaryFormulas_(form, master);

  form.setFrozenRows(BH.QUESTION_START_ROW - 1);
  form.setHiddenGridlines(true);

  const widths = [45, 135, 85, 95, 190, 330, 330, 65, 130];
  widths.forEach((w, i) => form.setColumnWidth(i + 1, w));

  form.getRange(BH.QUESTION_START_ROW, BH.STATUS_COL, n, 1).setBackground('#FFF2CC').setWrap(true);
  form.getRange(BH.QUESTION_START_ROW, BH.ANSWER_COL, n, 1).setBackground('#FFF2CC').setWrap(true);
  form.getRange(BH.QUESTION_START_ROW, 1, n, 9).setVerticalAlignment('middle').setWrap(true);
  form.getRange('B3:E3').setBackground('#FFF2CC').setFontWeight('bold');

  const target = form.getRange(BH.QUESTION_START_ROW, 1, n, 9);
  const targetA1 = target.getA1Notation();
  const rules = form.getConditionalFormatRules()
    .filter(rule => !rule.getRanges().some(r => r.getA1Notation() === targetA1));

  const row0 = BH.QUESTION_START_ROW;
  rules.push(
    SpreadsheetApp.newConditionalFormatRule()
      // 要件10: 対象外も完了扱い → 赤くしない
      .whenFormulaSatisfied(`=AND($C${row0}="必須",NOT(OR($D${row0}="確認済",$D${row0}="対象外")))`)
      .setBackground('#FCE8E6').setRanges([target]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(`=OR($D${row0}="確認済",$D${row0}="対象外")`)
      .setBackground('#E2F0D9').setRanges([target]).build()
  );
  form.setConditionalFormatRules(rules);
}

// ============================================================
// 顧客の特定
// ============================================================

/**
 * 15_ヒアリング個票 上部集計行（10行目）の数式を設定する。
 * setup を実行・再実行すれば常にこの数式へ戻る。
 *
 *   B10 必須項目数 : =COUNTIF(C13:C67,"必須")
 *   D10 必須確認済 : =COUNTIFS(C13:C67,"必須",D13:D67,"確認済")
 *                    +COUNTIFS(C13:C67,"必須",D13:D67,"対象外")
 *
 * B10 は固定値ではなく個票のC列（優先度）から数える。C列は17_ヒアリング質問マスターから
 * 生成されるため、マスターの優先度を変えれば必須件数がそのまま追従する。
 * D10 は要件10と同じく「対象外」も完了として数え、04_ヒアリング台帳 BF列の
 * COUNTIFS（確認済＋対象外）と判定を一致させる。
 *
 * F10（必須確認率 =IFERROR(D10/B10,0)）と H10（未確認必須 =B10-D10）は
 * B10・D10 を参照するだけなので変更しない。
 */
function setFormSummaryFormulas_(form, master) {
  const first = BH.QUESTION_START_ROW;
  const last = first + master.length - 1;
  const pc = columnNumberToLetter_(BH.PRIORITY_COL);   // C
  const sc = columnNumberToLetter_(BH.STATUS_COL);     // D
  const priorityRange = `${pc}${first}:${pc}${last}`;
  const statusRange = `${sc}${first}:${sc}${last}`;

  const totalFormula = `=COUNTIF(${priorityRange},"必須")`;
  const doneFormula =
    `=COUNTIFS(${priorityRange},"必須",${statusRange},"確認済")` +
    `+COUNTIFS(${priorityRange},"必須",${statusRange},"対象外")`;

  form.getRange(BH.FORM_SUMMARY_ROW, BH.FORM_REQUIRED_TOTAL_COL).setFormula(totalFormula);
  form.getRange(BH.FORM_SUMMARY_ROW, BH.FORM_REQUIRED_DONE_COL).setFormula(doneFormula);

  // F10 必須確認率は =IFERROR(D10/B10,0) のまま。表示だけパーセントにする（0.258… → 25.8%）
  form.getRange(BH.FORM_SUMMARY_ROW, BH.FORM_REQUIRED_RATE_COL)
    .setNumberFormat(BH.FORM_RATE_FORMAT);

  return { total: totalFormula, done: doneFormula };
}

/**
 * 要件8: ラベル先頭の顧客IDで一意に特定する。
 *
 * 顧客IDの形式は正規表現で決め打ちしない。ラベル先頭の文字列をそのまま顧客IDとして
 * 01/11 のA列から探し、見つかればそれを採用する。
 * これにより B000001 / M260807151000 / 将来の別形式 のいずれでも、
 * A列に実在する顧客IDであれば読み込める。
 *
 * 先頭が顧客IDとして見つからない場合は、旧形式ラベル（AE列の顧客選択名）との
 * 完全一致にフォールバックする。一致が1件のときだけ許容し、複数一致なら停止する。
 */
function findCustomerByLabel_(ss, label) {
  const head = String(label).split(/[｜|]/)[0].trim();

  if (head) {
    const byId = findCustomerById_(ss, head);
    if (byId) return byId;
  }

  const matches = [];
  [BH.CUSTOMER_PRIMARY, BH.CUSTOMER_MANUAL].forEach(name => {
    const sheet = ss.getSheetByName(name);
    if (!sheet || sheet.getLastRow() < BH.CUSTOMER_START_ROW) return;
    const width = Math.min(sheet.getMaxColumns(), BH.CUSTOMER_WIDTH);
    const rows = sheet
      .getRange(BH.CUSTOMER_START_ROW, 1, sheet.getLastRow() - BH.CUSTOMER_START_ROW + 1, width)
      .getDisplayValues();
    rows.forEach((row, i) => {
      const selectorName = String(row[30] || '').trim();   // AE 顧客選択名
      if (selectorName && selectorName === label) {
        matches.push({ sheetName: name, rowNumber: BH.CUSTOMER_START_ROW + i, id: String(row[0] || '').trim() });
      }
    });
  });

  if (matches.length === 0) return null;
  if (matches.length > 1) {
    throw new Error(
      `選択名「${label}」が${matches.length}件重複しています（顧客ID: ${matches.map(m => m.id).join(', ')}）。\n` +
      '「① 顧客選択リストを更新」を実行し、顧客IDつきの選択肢から選び直してください。'
    );
  }
  return findCustomerById_(ss, matches[0].id);
}

function findCustomerById_(ss, customerId) {
  for (const name of [BH.CUSTOMER_PRIMARY, BH.CUSTOMER_MANUAL]) {
    const sheet = ss.getSheetByName(name);
    if (!sheet) continue;
    const lastRow = sheet.getLastRow();
    if (lastRow < BH.CUSTOMER_START_ROW) continue;

    const ids = sheet
      .getRange(BH.CUSTOMER_START_ROW, 1, lastRow - BH.CUSTOMER_START_ROW + 1, 1)
      .getDisplayValues().flat();
    const index = ids.findIndex(id => String(id).trim() === customerId);
    if (index < 0) continue;

    const rowNumber = BH.CUSTOMER_START_ROW + index;
    const width = Math.min(sheet.getMaxColumns(), BH.CUSTOMER_WIDTH);
    const range = sheet.getRange(rowNumber, 1, 1, width);
    return customerFromRow_(range.getValues()[0], range.getDisplayValues()[0], name, rowNumber);
  }
  return null;
}

/**
 * 顧客行を、生値（getValues）と表示値（getDisplayValues）の両方から組み立てる。
 *
 * - 日付・金額など「型を保ちたい項目」は raw を使う
 *     receivedAt / price / nextDate / viewingDate
 * - 電話番号・問合せ番号など「文字列として保ちたい項目」は display を使う
 *     id / media / inquiryNo / name / phone / email / property /
 *     staff / stage / temperature / nextAction / selectorName
 *
 * 電話番号「09000000000」の先頭0を絶対に落とさないための分離。
 * セルが数値として保存されていても、表示値なら書式込みの文字列が得られる。
 */
function customerFromRow_(raw, display, sourceSheet, sourceRow) {
  const text = i => String(display[i] == null ? '' : display[i]).trim();

  return {
    id: text(0),
    receivedAt: raw[1] || '',
    media: text(2),
    inquiryNo: text(3),
    name: text(4),
    phone: text(6),
    email: text(7),
    property: text(8),
    price: raw[11] === '' || raw[11] == null ? '' : raw[11],
    staff: text(17),
    stage: text(19),
    temperature: text(21),
    nextDate: raw[23] || '',
    nextAction: text(24),
    viewingDate: raw[28] || '',
    selectorName: text(30),
    sourceSheet,
    sourceRow,
  };
}

function writeCustomerHeader_(form, c) {
  form.getRange('B5').setValue(c.name);
  form.getRange('E5').setValue(c.receivedAt).setNumberFormat('yyyy/mm/dd hh:mm');
  form.getRange('H5').setValue(c.staff);
  // 電話番号は表示形式をテキストにしてから書く。
  // setValue は入力と同じ解釈が働くため、書式が標準のままだと
  // 文字列 "09000000000" が数値 9000000000 に変換され先頭0が失われる。
  form.getRange('B6').setNumberFormat('@').setValue(c.phone);
  form.getRange('E6').setValue(c.email);
  form.getRange('B7').setValue(c.property);
  form.getRange('E7').setValue(c.price).setNumberFormat('¥#,##0');
  form.getRange('H7').setValue(c.media);
  form.getRange('B8').setValue(c.nextDate).setNumberFormat('yyyy/mm/dd');
  form.getRange('E8').setValue(c.viewingDate).setNumberFormat('yyyy/mm/dd hh:mm');
  form.getRange('H8').setValue(c.temperature);
}

function clearCustomerHeader_(form) {
  form.getRangeList([
    'B5:C5', 'E5:F5', 'H5:I5',
    'B6:C6', 'E6:I6',
    'B7:C7', 'E7:F7', 'H7:I7',
    'B8:C8', 'E8:F8', 'H8:I8',
  ]).clearContent();
}

function clearFormBody_(form, count) {
  const n = count || countFormQuestionRows_(form);
  if (n <= 0) return;
  form.getRange(BH.QUESTION_START_ROW, BH.STATUS_COL, n, 1).clearContent();
  form.getRange(BH.QUESTION_START_ROW, BH.ANSWER_COL, n, 1).clearContent();
}

function countFormQuestionRows_(form) {
  const max = form.getMaxRows() - BH.QUESTION_START_ROW + 1;
  return Math.max(0, Math.min(max, 55));
}

function clearBuyerHearingForm() {
  const ss = assertTestSpreadsheet_();
  const form = requireSheet_(ss, BH.FORM);
  form.getRange(BH.CUSTOMER_ID_CELL).clearContent();
  clearCustomerHeader_(form);
  clearFormBody_(form);
  ss.toast('個票の入力欄をクリアしました。', '買い顧客ツール', 4);
}

// ============================================================
// 16_回答DB
// ============================================================

function getDbData_(db) {
  const lastRow = db.getLastRow();
  if (lastRow < BH.DB_START_ROW) return [];
  return db.getRange(BH.DB_START_ROW, 1, lastRow - BH.DB_START_ROW + 1, BH.DB_WIDTH).getValues();
}

function writeAnswersToForm_(db, form, customerId, master) {
  const map = new Map();
  getDbData_(db).forEach(row => {
    if (String(row[0]).trim() === customerId) map.set(Number(row[2]), row);
  });

  const statuses = [];
  const answers = [];
  master.forEach(m => {
    const row = map.get(m.no);
    statuses.push([row ? normalizeStatus_(row[3]) : '未確認']);
    answers.push([row ? (row[4] == null ? '' : row[4]) : '']);
  });

  form.getRange(BH.QUESTION_START_ROW, BH.STATUS_COL, master.length, 1).setValues(statuses);
  form.getRange(BH.QUESTION_START_ROW, BH.ANSWER_COL, master.length, 1).setValues(answers);
  return map.size;
}

/**
 * 要件11: 不足行の追加のみ。既存行には一切触れない。
 */
function addMissingDbRows_(ss, db, customer, master, summaryRow) {
  const existing = new Set();
  getDbData_(db).forEach(row => {
    if (String(row[0]).trim() === customer.id) existing.add(Number(row[2]));
  });

  const summary = requireSheet_(ss, BH.SUMMARY)
    .getRange(summaryRow, 1, 1, BH.SUMMARY_WIDE_COLS).getDisplayValues()[0];

  const now = new Date();
  const additions = [];
  master.forEach(m => {
    if (existing.has(m.no)) return;

    let answer = '';
    if (m.summaryColumn) {
      answer = String(summary[columnLetterToNumber_(m.summaryColumn) - 1] || '').trim();
    }
    if (!answer && m.no === 1) answer = String(customer.property || '').trim();

    // 事前入力値があっても確認状況は必ず「未確認」。
    // 「台帳・メールに値がある」ことと「電話で顧客に確認できた」ことは別物として扱う。
    additions.push([
      customer.id, customer.name, m.no,
      '未確認',
      answer, now, '初期作成（未確認）', '',
    ]);
  });

  if (additions.length) {
    db.getRange(db.getLastRow() + 1, 1, additions.length, BH.DB_WIDTH).setValues(additions);
  }
  return additions.length;
}

/**
 * 【計画】16_回答DB への更新内容と、更新前の値（ロールバック用スナップショット）を作る。
 * この関数はシートを一切変更しない。
 *
 * 要件1・12: 当該顧客の行だけを更新／追加する。DB全体の書き戻しは行わない。
 * 空欄はそのまま空欄で保存する（消去を記録する）。
 */
function planDbUpsert_(db, customer, master, statuses, answers) {
  // 保存直前の最終防衛線。preflightを通過していても、この顧客の重複キーがあれば書き込まない。
  const dup = findDuplicateDbKeys_(db, customer.id);
  if (dup.length) {
    throw new Error(
      `「${BH.DB}」に重複キーがあるため保存を中止しました。\n` +
      dup.map(d => `顧客ID「${d.customerId}」× 質問No.${d.no} → ${d.rows.map(r => r + '行').join(' , ')}`).join('\n') +
      '\n重複行を1行に統合してから再実行してください。'
    );
  }

  const data = getDbData_(db);
  const rowOf = new Map();
  data.forEach((row, i) => {
    if (String(row[0]).trim() === customer.id) rowOf.set(Number(row[2]), BH.DB_START_ROW + i);
  });

  const now = new Date();
  const editor = getEditor_();
  const updates = [];
  const additions = [];

  master.forEach((m, i) => {
    const values = [
      customer.id, customer.name, m.no,
      statuses[i], answers[i], now, editor,
      m.summaryColumn ? `04!${m.summaryColumn}` : '（台帳列なし）',
    ];
    if (rowOf.has(m.no)) {
      const row = rowOf.get(m.no);
      updates.push({ row, values, before: data[row - BH.DB_START_ROW].slice() });  // 更新前の8列を退避
    } else {
      additions.push(values);
    }
  });

  updates.sort((a, b) => a.row - b.row);

  return {
    updates,
    additions,
    lastRowBefore: db.getLastRow(),
    appliedAddStart: 0,
    appliedAddCount: 0,
  };
}

/** 【実行】16_回答DB へ書き込む */
function applyDbUpsert_(db, plan) {
  // 連続行はまとめて書き込む
  let i = 0;
  while (i < plan.updates.length) {
    let j = i;
    while (j + 1 < plan.updates.length && plan.updates[j + 1].row === plan.updates[j].row + 1) j++;
    const block = plan.updates.slice(i, j + 1).map(u => u.values);
    db.getRange(plan.updates[i].row, 1, block.length, BH.DB_WIDTH).setValues(block);
    i = j + 1;
  }

  if (plan.additions.length) {
    const start = db.getLastRow() + 1;
    db.getRange(start, 1, plan.additions.length, BH.DB_WIDTH).setValues(plan.additions);
    plan.appliedAddStart = start;
    plan.appliedAddCount = plan.additions.length;
  }
}

/**
 * 【復元】更新した行を元の値へ戻し、追加した行は A:H の内容だけを消す。
 *
 * 行削除（deleteRows）は行わない。物理行を消すと下の行が上へ詰まり、
 * 入力規則・書式・条件付き書式・行高が1行ずつズレるため。
 * この処理は insertRows 系APIを使わないので、削除すべき「今回追加した物理行」は存在しない。
 */
function undoDbUpsert_(db, plan) {
  if (plan.appliedAddCount > 0) {
    db.getRange(plan.appliedAddStart, 1, plan.appliedAddCount, BH.DB_WIDTH).clearContent();
    plan.appliedAddStart = 0;
    plan.appliedAddCount = 0;
  }
  let i = 0;
  while (i < plan.updates.length) {
    let j = i;
    while (j + 1 < plan.updates.length && plan.updates[j + 1].row === plan.updates[j].row + 1) j++;
    const block = plan.updates.slice(i, j + 1).map(u => u.before);
    db.getRange(plan.updates[i].row, 1, block.length, BH.DB_WIDTH).setValues(block);
    i = j + 1;
  }
}

// ============================================================
// 04_ヒアリング台帳
// ============================================================

/**
 * 04_ヒアリング台帳から顧客IDの行を探す。データ領域全体（4行目〜最終行）を対象にする。
 * @return {number} 見つかった行番号。無ければ 0
 */
function findSummaryRowById_(sheet, customerId) {
  const first = BH.SUMMARY_START_ROW;
  const maxRow = sheet.getMaxRows();
  if (maxRow < first) return 0;

  const ids = sheet.getRange(first, 1, maxRow - first + 1, 1).getDisplayValues().flat();
  const index = ids.findIndex(id => String(id).trim() === customerId);
  return index >= 0 ? first + index : 0;
}

/**
 * 新規顧客を書いてよい「安全な空き行」を探す。
 *
 * getLastRow() は使わない。04では空行の BE:BH にも集計数式が入っているため、
 * getLastRow() がシート末尾（例: 1000）を返し、新規行が1001行目に作られてしまう。
 *
 * 判定は A:BD（回答格納域）だけで行い、BE:BH の数式は空き判定から除外する。
 * A が空でも B:BD のどこかに値がある行は、書きかけの可能性があるため再利用しない。
 *
 * @return {number} 空き行の行番号。A:BD がすべて埋まっていれば 0
 */
function findFirstFreeSummaryRow_(sheet) {
  const first = BH.SUMMARY_START_ROW;
  const maxRow = sheet.getMaxRows();
  if (maxRow < first) return 0;

  const ids = sheet.getRange(first, 1, maxRow - first + 1, 1).getDisplayValues().flat();
  const width = Math.min(sheet.getMaxColumns(), BH.SUMMARY_WIDE_COLS);

  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i]).trim() !== '') continue;          // A に顧客IDがある行は使わない
    const row = first + i;
    if (width < 2) return row;
    const rest = sheet.getRange(row, 2, 1, width - 1).getDisplayValues()[0];
    if (rest.every(v => String(v == null ? '' : v).trim() === '')) return row;
    // B:BD に値が残っている行は再利用しない（次の候補へ）
  }
  return 0;
}

/**
 * 新規行の割り当て先を決める。空き行が無いときだけ末尾に物理行を追加する。
 * @return {{row:number, needsAppend:boolean}}
 */
function allocateSummaryRow_(sheet) {
  const free = findFirstFreeSummaryRow_(sheet);
  if (free) return { row: free, needsAppend: false };
  return { row: sheet.getMaxRows() + 1, needsAppend: true };
}

function ensureSummaryRow_(ss, customerId, customerName, master) {
  const sheet = requireSheet_(ss, BH.SUMMARY);

  const existing = findSummaryRowById_(sheet, customerId);
  if (existing) return existing;

  const alloc = allocateSummaryRow_(sheet);
  if (alloc.needsAppend) sheet.insertRowAfter(sheet.getMaxRows());

  const row = alloc.row;
  sheet.getRange(row, 1, 1, 2).setValues([[customerId, customerName]]);
  sheet.getRange(row, 3).setValue('未確認');           // 要件4
  setSummaryCompletionFormulaForRow_(sheet, row, master);
  writeSummaryResolvedCount_(sheet, row, 0);           // 新規行は解決済み0件から始まる
  return row;
}

/**
 * 【計画】04_ヒアリング台帳への書込み内容と、更新前の値を作る。シートは変更しない。
 *
 * 要件4・12: 台帳列が定義された設問だけを、必要な列にピンポイントで書き込む。
 * 空欄回答は空欄で上書きする（16_回答DBが正本）。
 * BD（自由メモ）など未マッピング列と、BE〜BHの数式列は触らない。
 */
function planSummary_(sheet, customer, master, statuses, answers) {
  let row = findSummaryRowById_(sheet, customer.id);
  const created = row === 0;
  let needsAppend = false;

  if (created) {
    const alloc = allocateSummaryRow_(sheet);
    row = alloc.row;
    needsAppend = alloc.needsAppend;
  }

  const cells = {};
  cells[3] = summaryConfirmState_(master, statuses, answers);   // C 確認状態
  // BF 必須確認済。個票の確定内容がそのまま16へ保存されるので、その件数を書く
  cells[BH.SUMMARY_DONE_COL] = countResolvedRequiredFromStatuses_(master, statuses);
  master.forEach((m, i) => {
    if (!m.summaryColumn) return;
    const col = columnLetterToNumber_(m.summaryColumn);
    if (col < 4 || col > BH.SUMMARY_WIDE_COLS) return;          // A/B と統計列は保護
    cells[col] = answers[i];                                    // 空欄は空欄で反映
  });

  const before = {};
  if (!created) {
    Object.keys(cells).map(Number).forEach(col => {
      before[col] = sheet.getRange(row, col).getValue();
    });
  }

  return {
    row, created, needsAppend, rowAppended: false,
    cells, before, customerId: customer.id, customerName: customer.name,
  };
}

/** 【実行】04_ヒアリング台帳へ書き込む */
function applySummary_(sheet, plan, master) {
  if (plan.created) {
    if (plan.needsAppend) {
      // A:BD に空き行が1つも無い場合だけ物理行を追加する。
      // 追加したことを記録し、ロールバック時はこの行だけを削除する。
      sheet.insertRowAfter(sheet.getMaxRows());
      plan.rowAppended = true;
    }
    sheet.getRange(plan.row, 1, 1, 2).setValues([[plan.customerId, plan.customerName]]);
    setSummaryCompletionFormulaForRow_(sheet, plan.row, master);
  }
  writeCellsBatched_(sheet, plan.row, plan.cells);
}

/**
 * 【復元】
 *  - 今回新しく使い始めた行 : A:BH の内容と数式だけを clearContent（行は削除しない）
 *  - 既存行                 : 今回変更した列だけを保存前の値へ戻す
 *
 * どちらの場合も書式・入力規則・条件付き書式は維持される。
 */
function undoSummary_(sheet, plan) {
  if (plan.created) {
    if (plan.rowAppended) {
      // 今回の処理で物理的に追加した行なので、この行だけ削除して元の行数へ戻す
      sheet.deleteRows(plan.row, 1);
      plan.rowAppended = false;
      return;
    }
    sheet.getRange(plan.row, 1, 1, BH.SUMMARY_WIDTH).clearContent();
    return;
  }
  writeCellsBatched_(sheet, plan.row, plan.before);
}

/** 要件4: 04!C は 未確認 / 確認中 / 確認済 */
function summaryConfirmState_(master, statuses, answers) {
  const required = master.filter(m => m.priority === '必須');
  const doneRequired = required.filter(m =>
    BH_DONE_STATUSES.indexOf(statuses[indexOfNo_(master, m.no)]) >= 0
  );
  if (required.length > 0 && doneRequired.length === required.length) return '確認済';

  const touched =
    statuses.some(s => BH_DONE_STATUSES.indexOf(s) >= 0) ||
    answers.some(a => String(a || '').trim() !== '');
  return touched ? '確認中' : '未確認';
}

/**
 * 04の集計列を再生成する。必須件数（BE）と確認済件数（BF）を
 * 17_マスターと16_回答DBの現在値から作り直す。
 */
function configureSummaryCompletion_(ss, master, db) {
  const sheet = requireSheet_(ss, BH.SUMMARY);
  const lastRow = Math.max(sheet.getLastRow(), BH.SUMMARY_START_ROW);

  for (let row = BH.SUMMARY_START_ROW; row <= lastRow; row++) {
    const id = String(sheet.getRange(row, 1).getDisplayValue() || '').trim();
    if (!id) continue;
    setSummaryCompletionFormulaForRow_(sheet, row, master);
    writeSummaryResolvedCount_(sheet, row, countResolvedRequiredFromDb_(db, id, master));
  }
}

/**
 * 要件9: 必須No.と必須件数を 17_マスター から動的生成する。
 * 要件10: 「対象外」も確認完了として加算する。
 */
function setSummaryCompletionFormulaForRow_(sheet, row, master) {
  const requiredNos = master.filter(m => m.priority === '必須').map(m => m.no);
  if (!requiredNos.length) {
    throw new Error(`「${BH.MASTER}」に優先度「必須」の設問がありません。マスターを確認してください。`);
  }

  // BE 必須項目数: 17_マスター由来の件数。setup で再生成できる。
  sheet.getRange(row, BH.SUMMARY_TOTAL_COL)
    .setFormula(`=IF(A${row}="","",${requiredNos.length})`);

  // BF 必須確認済: 数式ではなく GAS が数値で書く（理由は countResolvedRequiredFromDb_ 参照）
  // BG 必須確認率 / BH 未確認必須: BE と BF から導出するだけなので数式のまま
  sheet.getRange(row, BH.SUMMARY_RATE_COL)
    .setFormula(`=IF(A${row}="","",IFERROR(BF${row}/BE${row},0))`);
  sheet.getRange(row, BH.SUMMARY_MISSING_COL)
    .setFormula(`=IF(A${row}="","",BE${row}-BF${row})`);
}

/**
 * BF（必須確認済）を数値で書く。
 *
 * 【なぜ数式をやめたか】
 * 旧実装は COUNTIFS の criteria に配列 {1,2,3,…} を渡していたが、
 * Google Sheets の実機では ARRAYFORMULA 文脈が無いと配列criteriaが
 * 先頭要素だけに畳み込まれる。結果、質問No.1（未確認）しか数えず常に0になっていた。
 *
 * SUMPRODUCT+MATCH で書き直す案もあるが、04の最大1000行 ×
 * 16の全行×3列を毎回走査するため再計算が重くなる。
 * 保存・初期作成・setup のいずれでも GAS が正確な件数を持っているので、
 * その値を数値として書き込む方式にした。実機の評価器に依存せず確実に動く。
 */
function writeSummaryResolvedCount_(sheet, row, count) {
  sheet.getRange(row, BH.SUMMARY_DONE_COL).setValue(count);
}

/** 個票の入力状態から「必須かつ解決済み（確認済・対象外）」件数を数える */
function countResolvedRequiredFromStatuses_(master, statuses) {
  return master
    .filter(m => m.priority === '必須')
    .filter(m => BH_DONE_STATUSES.indexOf(statuses[indexOfNo_(master, m.no)]) >= 0)
    .length;
}

/**
 * 16_回答DB から「必須かつ解決済み」件数を数える。
 * 同一質問No.は Set で1回だけ数えるため、万一重複行があっても二重計上しない。
 */
function countResolvedRequiredFromDb_(db, customerId, master) {
  const required = {};
  master.forEach(m => { if (m.priority === '必須') required[m.no] = true; });

  const counted = {};
  let count = 0;
  getDbData_(db).forEach(row => {
    if (String(row[0]).trim() !== customerId) return;
    const no = Number(row[2]);
    if (!required[no] || counted[no]) return;
    if (BH_DONE_STATUSES.indexOf(normalizeStatus_(row[3])) < 0) return;
    counted[no] = true;
    count++;
  });
  return count;
}

// ============================================================
// 01/11 顧客正本
// ============================================================

/**
 * 要件5 : 営業ステージはホワイトリストに載る値のときだけ更新する。
 * 要件6 : 実際に書き込んだ値を after として返す（書かなければ before のまま）。
 * 要件12: 空欄回答では顧客正本を上書きしない。
 * 要件13: 日付は厳密解析に成功したときだけ書き込む。
 */
function planCustomerMaster_(ss, customer, master, statuses, answers) {
  const source = findEditableCustomerSource_(ss, customer.id);
  const dateWarnings = [];

  if (!source) {
    return {
      sheet: null, row: 0, cells: {}, before: {}, formatBefore: '',
      result: {
        before: customer.stage || '', after: customer.stage || '',
        stageApplied: false, skipReason: '01/11に該当行が無いため', dateWarnings,
        writtenColumns: [],
      },
    };
  }

  const sheet = source.sheet;
  const row = source.row;
  const width = Math.min(sheet.getMaxColumns(), BH.CUSTOMER_WIDTH);
  const current = sheet.getRange(row, 1, 1, width).getDisplayValues()[0];
  const beforeStage = String(current[19] || '').trim();   // T

  const requiredDone = master
    .filter(m => m.priority === '必須')
    .every(m => BH_DONE_STATUSES.indexOf(statuses[indexOfNo_(master, m.no)]) >= 0);
  const computedStage = requiredDone ? 'ヒアリング済' : 'ヒアリング中';

  const cells = {};
  let stageApplied = false;
  let skipReason = '';

  if (BH_STAGE_UPDATABLE.indexOf(beforeStage) < 0) {
    skipReason = `現在のステージ「${beforeStage}」は後工程のため保護`;
  } else if (beforeStage === computedStage) {
    skipReason = '変更なし';
  } else {
    cells[20] = computedStage;   // T
    stageApplied = true;
  }

  // 個票 → 顧客正本（空欄では上書きしない）
  const put = (colNumber, no) => {
    const v = String(answers[indexOfNo_(master, no)] || '').trim();
    if (v) cells[colNumber] = v;
  };
  put(9, 1);     // I  問合せ物件
  put(37, 6);    // AK 購入希望時期
  put(38, 18);   // AL 希望エリア
  put(39, 21);   // AM 希望価格上限
  put(40, 23);   // AN 希望間取り
  put(25, 55);   // Y  次回対応内容

  const putDate = (colNumber, no, label) => {
    const raw = String(answers[indexOfNo_(master, no)] || '').trim();
    if (!raw) return;
    const parsed = parseJapaneseDate_(raw);
    if (parsed.ok) cells[colNumber] = parsed.date;
    else dateWarnings.push(`${label}「${raw}」`);
  };
  putDate(29, 50, '内覧・来店希望日時');   // AC 内覧予定日
  putDate(24, 54, '次回連絡日時');         // X  次回対応日

  // AJ 更新日時: 文字列ではなく Date 値で保存する（並べ替え・比較・書式が効くようにする）
  cells[BH.CUSTOMER_UPDATED_COL] = new Date();

  // ロールバック用に、これから書き込む列の現在値と AJ の書式を退避する
  const before = {};
  Object.keys(cells).map(Number).forEach(col => {
    before[col] = sheet.getRange(row, col).getValue();
  });
  const formatBefore = sheet.getRange(row, BH.CUSTOMER_UPDATED_COL).getNumberFormat();

  return {
    sheet, row, cells, before, formatBefore,
    result: {
      before: beforeStage,
      after: stageApplied ? computedStage : beforeStage,   // 要件6
      stageApplied,
      skipReason: skipReason || '—',
      dateWarnings,
      writtenColumns: Object.keys(cells).map(Number).sort((a, b) => a - b),
      sheetName: sheet.getName(),
      rowNumber: row,
    },
  };
}

/** 【実行】01/11 顧客正本へ書き込む */
function applyCustomerMaster_(plan) {
  if (!plan.sheet) return;
  writeCellsBatched_(plan.sheet, plan.row, plan.cells);
  plan.sheet.getRange(plan.row, BH.CUSTOMER_UPDATED_COL).setNumberFormat(BH.CUSTOMER_UPDATED_FORMAT);
}

/** 【復元】書き込んだ列だけを元の値・元の書式へ戻す（他列・他行には触れない） */
function undoCustomerMaster_(plan) {
  if (!plan.sheet) return;
  writeCellsBatched_(plan.sheet, plan.row, plan.before);
  if (plan.formatBefore) {
    plan.sheet.getRange(plan.row, BH.CUSTOMER_UPDATED_COL).setNumberFormat(plan.formatBefore);
  }
}

function findEditableCustomerSource_(ss, customerId) {
  for (const name of [BH.CUSTOMER_PRIMARY, BH.CUSTOMER_MANUAL]) {
    const sheet = ss.getSheetByName(name);
    if (!sheet || sheet.getLastRow() < BH.CUSTOMER_START_ROW) continue;
    const ids = sheet
      .getRange(BH.CUSTOMER_START_ROW, 1, sheet.getLastRow() - BH.CUSTOMER_START_ROW + 1, 1)
      .getDisplayValues().flat();
    const index = ids.findIndex(id => String(id).trim() === customerId);
    if (index >= 0) return { sheet, row: BH.CUSTOMER_START_ROW + index };
  }
  return null;
}

// ============================================================
// 05_対応ログ
// ============================================================

/**
 * 要件6: stageResult.after は「実際に書き込まれた値」。
 * 未反映の場合は before と同値になり、変更扱いにならない。
 */
function planLog_(sheet, customer, master, statuses, answers, result) {
  assertLogHeader_(sheet);

  const nextRaw = String(answers[indexOfNo_(master, 54)] || '').trim();
  const parsed = nextRaw ? parseJapaneseDate_(nextRaw) : { ok: false, date: null };
  const nextDate = parsed.ok ? parsed.date : '';
  const nextAction = String(answers[indexOfNo_(master, 55)] || '').trim();

  const requiredMissing = master
    .filter(m => m.priority === '必須')
    .filter(m => BH_DONE_STATUSES.indexOf(statuses[indexOfNo_(master, m.no)]) < 0)
    .length;

  const notes = [`必須未確認：${requiredMissing}件`];
  if (!result.stageApplied) notes.push(`ステージ未変更（${result.skipReason}）`);
  if (result.dateWarnings.length) notes.push(`日付未解析：${result.dateWarnings.join('・')}`);

  const targetRow = sheet.getLastRow() + 1;

  return {
    lastRowBefore: sheet.getLastRow(),
    appliedRow: 0,
    // 電話番号列（E）はテキスト書式で書く。復元できるよう元の書式を退避しておく。
    phoneFormatBefore: sheet.getRange(targetRow, BH.LOG_PHONE_COL).getNumberFormat(),
    formatApplied: false,
    values: [
      new Date(),
      getEditor_(),
      customer.id,
      customer.name,
      customer.phone,
      customer.property,
      'ヒアリング保存',
      '個票更新',
      '初回電話ヒアリング個票',
      notes.join(' / '),
      nextDate,
      nextAction,
      result.before,
      result.after,
      BH.FORM,
    ],
  };
}

/** 【実行】05_対応ログへ1行追記する */
function applyLog_(sheet, plan) {
  const row = plan.lastRowBefore + 1;
  // 先頭0を保つため、電話番号セルをテキスト書式にしてから書き込む
  sheet.getRange(row, BH.LOG_PHONE_COL).setNumberFormat('@');
  plan.formatApplied = true;                 // 値の書込みに失敗しても書式は戻せるようにする
  sheet.getRange(row, 1, 1, BH.LOG_WIDTH).setValues([plan.values]);
  plan.appliedRow = row;
}

/**
 * 【復元】今回追記した行の A:O だけを clearContent する。
 * 行削除はしない（過去ログや下の空き行を移動させないため）。
 */
function undoLog_(sheet, plan) {
  // 値の書込み前（書式だけ変えた直後）に失敗した場合も書式を戻す
  const row = plan.appliedRow || (plan.formatApplied ? plan.lastRowBefore + 1 : 0);
  if (!row) return;

  if (plan.appliedRow) {
    sheet.getRange(plan.appliedRow, 1, 1, BH.LOG_WIDTH).clearContent();
  }
  if (plan.formatApplied && plan.phoneFormatBefore) {
    sheet.getRange(row, BH.LOG_PHONE_COL).setNumberFormat(plan.phoneFormatBefore);
    plan.formatApplied = false;
  }
  plan.appliedRow = 0;
}

/**
 * ロールバックを逆順に実行する。
 * 個々の復元が失敗しても残りを試み、失敗内容をすべて返す。
 * @return {string[]} 復元に失敗した内容
 */
function runRollback_(undo) {
  const failures = [];
  for (let i = undo.length - 1; i >= 0; i--) {
    try {
      undo[i].fn();
    } catch (err) {
      failures.push(`${undo[i].label}: ${err && err.message ? err.message : err}`);
    }
  }
  return failures;
}

/** 保存失敗時のメッセージ。元エラーとロールバック結果の両方を明示する。 */
function buildSaveFailureMessage_(saveError, rollbackErrors) {
  const original = saveError && saveError.message ? saveError.message : String(saveError);

  if (!rollbackErrors.length) {
    return (
      '【保存失敗】書き込みを中止し、保存前の状態へ戻しました。\n' +
      '─ 元のエラー ─\n' + original + '\n' +
      '─ ロールバック ─\n成功（16 / 04 / 01・11 / 05 はすべて保存前の状態です）'
    );
  }

  return (
    '【保存失敗・ロールバック失敗】データが中途半端な状態の可能性があります。手動で確認してください。\n' +
    '─ 元のエラー ─\n' + original + '\n' +
    `─ ロールバック失敗（${rollbackErrors.length}件） ─\n` + rollbackErrors.join('\n')
  );
}

function assertLogHeader_(sheet) {
  if (sheet.getLastRow() < BH.LOG_HEADER_ROW) {
    throw new Error(`「${BH.LOG}」の見出し行（${BH.LOG_HEADER_ROW}行目）が見つかりません。`);
  }
  const header = sheet.getRange(BH.LOG_HEADER_ROW, 1, 1, BH.LOG_WIDTH).getDisplayValues()[0];
  const mismatch = BH_LOG_HEADERS
    .map((h, i) => (String(header[i] || '').trim() === h ? null : `${i + 1}列目 期待「${h}」実際「${header[i]}」`))
    .filter(Boolean);
  if (mismatch.length) {
    throw new Error(
      `「${BH.LOG}」の列順が想定と異なります。ログ追記を中止しました。\n` + mismatch.join('\n')
    );
  }
}

// ============================================================
// 17_ヒアリング質問マスター（要件9）
// ============================================================

function getMasterRows_(ss) {
  const sheet = requireSheet_(ss, BH.MASTER);
  const lastRow = sheet.getLastRow();
  if (lastRow < BH.MASTER_START_ROW) {
    throw new Error(`「${BH.MASTER}」に設問がありません。`);
  }

  const rows = sheet
    .getRange(BH.MASTER_START_ROW, 1, lastRow - BH.MASTER_START_ROW + 1, 8)
    .getDisplayValues()
    .filter(row => String(row[0] || '').trim() !== '');

  const master = rows.map(row => ({
    no: Number(row[0]),
    category: String(row[1] || '').trim(),
    priority: String(row[2] || '').trim(),
    item: String(row[3] || '').trim(),
    question: String(row[4] || '').trim(),
    summaryColumn: String(row[5] || '').trim().toUpperCase(),
    formRow: Number(row[6]),
    syncTarget: String(row[7] || '').trim(),
  }));

  // 行ズレ検知（No.の連番と個票行の整合）
  master.forEach((m, i) => {
    if (!Number.isFinite(m.no) || m.no !== i + 1) {
      throw new Error(`「${BH.MASTER}」のNo.が連番ではありません（${i + BH.MASTER_START_ROW}行目: ${m.no}）。`);
    }
    const expectedRow = BH.QUESTION_START_ROW + i;
    if (Number.isFinite(m.formRow) && m.formRow !== expectedRow) {
      throw new Error(
        `「${BH.MASTER}」No.${m.no} の個票行(${m.formRow})が個票の実際の行(${expectedRow})と一致しません。`
      );
    }
  });

  return master;
}

function indexOfNo_(master, no) {
  const i = master.findIndex(m => m.no === no);
  if (i < 0) throw new Error(`質問No.${no} が「${BH.MASTER}」にありません。`);
  return i;
}

// ============================================================
// 日付解析（要件13）
// ============================================================

/**
 * 自由記述を安全に日付へ変換する。
 * new Date(文字列) の暗黙解析には依存しない。解釈できない場合は必ず ok:false を返す。
 *
 * 対応: Dateオブジェクト / 2026年7月20日 / 2026-07-20 / 2026/7/20 / 7月20日 / 7/20 /
 *       今日・本日・明日・明後日 / 時刻（14:30・14時30分・午後2時・午後2時半）
 *
 * @param {*} value 解析対象
 * @param {Date=} nowOverride 基準日時（省略時は実行時の現在日時）。テスト用の固定時計。
 */
function parseJapaneseDate_(value, nowOverride) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return { ok: true, date: value, note: '' };
  }

  let text = String(value == null ? '' : value).trim();
  if (!text) return { ok: false, date: null, note: '空欄' };

  // 全角→半角
  text = text
    .replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/[／]/g, '/').replace(/[－ー―]/g, '-').replace(/[：]/g, ':')
    .replace(/　/g, ' ')
    .trim();

  // 基準日。テストから固定時計を注入できるようにする（未指定なら実行時の現在日時）
  const base = (nowOverride && typeof nowOverride.getTime === 'function' && !isNaN(nowOverride.getTime()))
    ? new Date(nowOverride.getTime())
    : new Date();
  const today = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  today.setHours(0, 0, 0, 0);

  let y = null, mo = null, d = null;
  let note = '';

  // 相対日付
  if (/(今日|本日)/.test(text)) {
    y = today.getFullYear(); mo = today.getMonth() + 1; d = today.getDate();
  } else if (/(明後日)/.test(text)) {
    const t = new Date(today.getTime() + 2 * 86400000);
    y = t.getFullYear(); mo = t.getMonth() + 1; d = t.getDate();
  } else if (/(明日|翌日)/.test(text)) {
    const t = new Date(today.getTime() + 86400000);
    y = t.getFullYear(); mo = t.getMonth() + 1; d = t.getDate();
  }

  if (y === null) {
    let m = text.match(/(\d{4})\s*[\/\-年]\s*(\d{1,2})\s*[\/\-月]\s*(\d{1,2})\s*日?/);
    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  }
  if (y === null) {
    const m = text.match(/(?:^|[^\d])(\d{1,2})\s*[\/\-月]\s*(\d{1,2})\s*日?/);
    if (m) {
      mo = +m[1]; d = +m[2]; y = today.getFullYear();
      const candidate = new Date(y, mo - 1, d);
      if (candidate.getTime() < today.getTime() - 30 * 86400000) {
        y += 1;
        note = '年の記載が無いため翌年と解釈';
      } else {
        note = '年の記載が無いため本年と解釈';
      }
    }
  }
  if (y === null) return { ok: false, date: null, note: '日付として解釈できません' };

  if (mo < 1 || mo > 12 || d < 1 || d > 31) {
    return { ok: false, date: null, note: '月日の値が不正です' };
  }

  // 時刻
  let hh = 0, mi = 0;
  const tm = text.match(/(午前|午後)?\s*(\d{1,2})\s*[:時]\s*(\d{1,2})?\s*分?(半)?/);
  if (tm) {
    hh = +tm[2];
    mi = tm[3] ? +tm[3] : (tm[4] ? 30 : 0);
    if (tm[1] === '午後' && hh < 12) hh += 12;
    if (tm[1] === '午前' && hh === 12) hh = 0;
    if (hh > 23 || mi > 59) { hh = 0; mi = 0; note = (note ? note + ' / ' : '') + '時刻は解釈できず0:00'; }
  }

  const date = new Date(y, mo - 1, d, hh, mi, 0, 0);
  // 実在日チェック（2月30日などを弾く）
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) {
    return { ok: false, date: null, note: '存在しない日付です' };
  }
  return { ok: true, date, note };
}

// ============================================================
// 共通ユーティリティ
// ============================================================

function requireSheet_(ss, name) {
  const sheet = ss.getSheetByName(name);
  if (!sheet) throw new Error(`シート「${name}」が見つかりません。`);
  return sheet;
}

/** 01/11 の AJ列（更新日時）へ日時書式を設定する */
function configureCustomerDateFormats_(ss) {
  [BH.CUSTOMER_PRIMARY, BH.CUSTOMER_MANUAL].forEach(name => {
    const sheet = ss.getSheetByName(name);
    if (!sheet) return;
    if (sheet.getMaxColumns() < BH.CUSTOMER_UPDATED_COL) return;
    const rows = sheet.getMaxRows() - BH.CUSTOMER_START_ROW + 1;
    if (rows <= 0) return;
    sheet
      .getRange(BH.CUSTOMER_START_ROW, BH.CUSTOMER_UPDATED_COL, rows, 1)
      .setNumberFormat(BH.CUSTOMER_UPDATED_FORMAT);
  });
}

function buildPreflightMessage_(errors) {
  return (
    `【preflight失敗】${errors.length}件の問題が見つかったため、書き込みを中止しました。\n` +
    '16_顧客別回答DB / 04_ヒアリング台帳 / 01・11 / 05_対応ログ のいずれにも書き込んでいません。\n\n' +
    errors.join('\n')
  );
}

function columnNumberToLetter_(num) {
  let s = '';
  let n = Number(num);
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function getEditor_() {
  try {
    return Session.getActiveUser().getEmail() || 'スプレッドシート利用者';
  } catch (err) {
    return 'スプレッドシート利用者';
  }
}

function normalizeStatus_(value) {
  const v = String(value == null ? '' : value).trim();
  return BH_STATUS_LIST.indexOf(v) >= 0 ? v : '未確認';
}

/** {列番号: 値} を連続ブロックにまとめて書き込む（未指定列には触れない） */
function writeCellsBatched_(sheet, row, cells) {
  const cols = Object.keys(cells).map(Number).sort((a, b) => a - b);
  let i = 0;
  while (i < cols.length) {
    let j = i;
    while (j + 1 < cols.length && cols[j + 1] === cols[j] + 1) j++;
    const block = cols.slice(i, j + 1).map(c => cells[c]);
    sheet.getRange(row, cols[i], 1, block.length).setValues([block]);
    i = j + 1;
  }
}

function columnLetterToNumber_(letters) {
  return String(letters).toUpperCase().split('').reduce(
    (sum, ch) => sum * 26 + ch.charCodeAt(0) - 64, 0
  );
}

function formatDate_(date, pattern) {
  if (!(date instanceof Date) || isNaN(date.getTime())) return String(date || '');
  return Utilities.formatDate(date, Session.getScriptTimeZone() || 'Asia/Tokyo', pattern);
}
