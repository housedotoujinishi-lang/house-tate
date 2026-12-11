/**
 * StepTwoProd.gs ― 本番の実行入口
 *
 * このファイルだけが本番の書込みを開始できる。
 * StepTwoWrite.gs 側の入口は build_prod.js が private な engine へ改名しており、
 * Apps Script エディタの実行メニューには出てこない。
 *
 * 解錠には次の全てが必要で、1つでも欠ければ1セルも書かない。
 *   ① 対象スプレッドシートIDが本番IDと完全一致
 *   ② S2_ENV.ALLOW_PRODUCTION === true
 *   ③ 対象スプレッドシートの timezone が Asia/Tokyo
 *   ④ その工程専用の write lock（S2P_ENABLE_B0 / S2P_ENABLE_B1）が true
 *   ⑤ 同じ関数を2回押し、1回目と2回目で planHash が再現すること
 *
 * ②だけを true にしても動かない。④は工程ごとに独立している。
 */

'use strict';

// ============================================================
// 本番固定値
// ============================================================

/** このファイルが操作してよい唯一のスプレッドシート */
var S2P_SPREADSHEET_ID = '1TFAfr5UqnW_xK0JtG-XvtAzpIveva4VJ6IU8Uunw_aY';

/** 対象スプレッドシートに要求する timezone */
var S2P_REQUIRED_TIMEZONE = 'Asia/Tokyo';

/**
 * 工程ごとの write lock。既定は両方 false。
 *
 * B0（既存3件の12移行）と B1（承認済の01/04/12展開）を独立に解錠する。
 * 片方を開いても、もう片方は開かない。
 */
var S2P_ENABLE_B0 = false;
var S2P_ENABLE_B1 = false;

/** 2回押し承認の保存先と有効期限 */
var S2P_APPROVAL_TTL_MS = 30 * 60 * 1000;   // 30分
var S2P_APPROVAL_KEYS = Object.freeze({ B0: 'S2P_APPROVAL_B0', B1: 'S2P_APPROVAL_B1' });

// ============================================================
// 環境ガード
// ============================================================

/**
 * 本番で動かしてよい状態かを確認する。
 * 工程ごとの write lock はここでは見ない（呼び出し側で個別に確認する）。
 */
function s2pAssertProduction_() {
  if (S2_ENV.TARGET_SPREADSHEET_ID !== S2P_SPREADSHEET_ID) {
    throw new Error(
      '【停止】対象が本番スプレッドシートと一致しません。\n' +
      '現在: ' + S2_ENV.TARGET_SPREADSHEET_ID + '\n許可: ' + S2P_SPREADSHEET_ID
    );
  }
  if (S2_ENV.ALLOW_PRODUCTION !== true) {
    throw new Error('【停止】ALLOW_PRODUCTION が true ではありません。');
  }

  var ss = SpreadsheetApp.openById(S2P_SPREADSHEET_ID);
  if (ss.getId() !== S2P_SPREADSHEET_ID) {
    throw new Error('【停止】開いたスプレッドシートIDが一致しません。現在: ' + ss.getId());
  }

  var tz = ss.getSpreadsheetTimeZone();
  if (tz !== S2P_REQUIRED_TIMEZONE) {
    throw new Error(
      '【停止】対象スプレッドシートの timezone が ' + S2P_REQUIRED_TIMEZONE + ' ではありません。\n' +
      '  実際: ' + tz + '\n' +
      '  日時の正準化が ' + S2P_REQUIRED_TIMEZONE + ' 固定のため、書込みは行いません。'
    );
  }
  return ss;
}

/** 工程ごとの write lock */
function s2pAssertStageEnabled_(stage) {
  var on = (stage === 'B0') ? S2P_ENABLE_B0 : S2P_ENABLE_B1;
  if (on !== true) {
    throw new Error(
      '【停止】S2P_ENABLE_' + stage + ' が true ではありません。\n' +
      '  この工程を実行する場合だけ、明示的に true にしてください。\n' +
      '  もう一方の工程のロックは開きません。'
    );
  }
}

// ============================================================
// 2回押し承認
// ============================================================

function s2pReadApproval_(stage) {
  var raw = PropertiesService.getScriptProperties().getProperty(S2P_APPROVAL_KEYS[stage]);
  if (!raw) return null;
  try {
    var o = JSON.parse(raw);
    if (!o || !o.planHash || !o.at) return null;
    return o;
  } catch (e) {
    return null;
  }
}

function s2pSaveApproval_(stage, payload) {
  PropertiesService.getScriptProperties()
    .setProperty(S2P_APPROVAL_KEYS[stage], JSON.stringify(payload));
}

function s2pClearApproval_(stage) {
  PropertiesService.getScriptProperties().deleteProperty(S2P_APPROVAL_KEYS[stage]);
}

/**
 * 1回目なら承認を記録して false、2回目で一致していれば true を返す。
 * シートが変わっていれば承認は再現しないので、自動的に1回目へ戻る。
 */
function s2pApprovalSettled_(stage, hashes, now) {
  var prev = s2pReadApproval_(stage);
  var fresh = prev && (now - prev.at) <= S2P_APPROVAL_TTL_MS;
  var same = prev && prev.planHash === hashes.planHash && prev.inputHash === hashes.inputHash;

  if (prev && !fresh) Logger.log('前回の承認は期限切れです。取り直します。');
  if (prev && fresh && !same) Logger.log('前回の承認以降にシートが変わっています。取り直します。');

  if (prev && fresh && same) return true;
  s2pSaveApproval_(stage, { planHash: hashes.planHash, inputHash: hashes.inputHash, at: now });
  return false;
}

// ============================================================
// 本番B0：既存B000001〜B000003を12へ移行する
// ============================================================

/**
 * 12のA列 ARRAYFORMULA から、指定行で生成される履歴IDの文字列を求める。
 *
 * 例）=ARRAYFORMULA(IF((B5:B="")+(C5:C=""),"","P"&TEXT(B5:B,"yymmdd")&TEXT(ROW(B5:B)-4,"0000")))
 *     row5 / B=2026-07-18 → 'P2607180001'
 *
 * 数式が想定の形でなければ推測せずに停止する。
 * 分かったつもりで別のIDをハッシュに入れるくらいなら、書かないほうがよい。
 */
function s2pDeriveHistoryId_(idFormula, row, dateValue) {
  var f = String(idFormula || '').replace(/\s+/g, '');

  var mPrefix = /"([^"]*)"&TEXT\(B\d+:B,"([a-zA-Z]+)"\)/.exec(f);
  var mSeq = /TEXT\(ROW\(B\d+:B\)-(\d+),"(0+)"\)/.exec(f);
  if (!mPrefix || !mSeq) {
    throw new Error(
      '【停止】12の履歴ID数式が想定の形ではありません。履歴IDを決定できないため書き込みません。\n' +
      '  数式: ' + idFormula
    );
  }

  var prefix = mPrefix[1];
  var dateFormat = mPrefix[2];
  var offset = Number(mSeq[1]);
  var width = mSeq[2].length;

  if (dateFormat !== 'yymmdd') {
    throw new Error('【停止】履歴IDの日付書式が yymmdd ではありません: ' + dateFormat);
  }

  // 日付は Asia/Tokyo 固定の正準形から取り出す（実行環境のtimezoneに依存させない）
  var iso = s2CanonicalDateTime_(dateValue);          // YYYY-MM-DDTHH:MM:SS
  var yymmdd = iso.substring(2, 4) + iso.substring(5, 7) + iso.substring(8, 10);

  var seq = String(row - offset);
  if (seq.length > width) {
    throw new Error('【停止】履歴IDの連番が桁あふれします: row' + row + ' / 桁数' + width);
  }
  while (seq.length < width) seq = '0' + seq;

  return prefix + yymmdd + seq;
}

/**
 * 本番B0の計画を毎回実データから作る。
 *
 * 固定ハッシュは持たない。承認は「1回目と2回目で同じ計画が再現すること」だけで行う。
 * 12のA列はARRAYFORMULAで行番号に依存するため、書込み先の行と
 * 履歴IDを生成している数式そのものを承認対象へ含める。
 */
function s2pBuildB0Plan_(ss) {
  var plan = buildStepTwoPlan_(ss, { includePending: false });
  var mp = plan.migrationPlans;

  var sh12 = s2RequireSheet_(ss, S2_SHEETS.HISTORY);
  var newRows = [];
  for (var i = 0; i < mp.rows.length; i++) {
    if (mp.rows[i].action === '新規作成') newRows.push(mp.rows[i]);
  }

  // 空き行はB/Cの実値で決める。getLastRow / appendRow は使わない
  var targetRows = s2PlanFree12Rows_(sh12, newRows.length);
  if (targetRows.length !== newRows.length) {
    throw new Error('【停止】12の空き行が ' + targetRows.length + ' 行しかありません（必要 ' +
      newRows.length + ' 行）。');
  }

  // 履歴IDを生成している数式。変わったら承認をやり直す
  var idFormula = String(sh12.getRange(S2_HISTORY_START_ROW, S2_COL12.HISTORY_ID).getFormula() || '');
  if (idFormula === '') {
    throw new Error('【停止】12の A' + S2_HISTORY_START_ROW + ' に履歴IDの数式がありません。');
  }

  var items = [];
  for (var k = 0; k < newRows.length; k++) {
    var r = newRows[k];
    var cells = r.cells12;

    if (String(cells[S2_COL12.KIND]) !== S2_HISTORY_KIND_INQUIRY) {
      throw new Error('【停止】' + r.customerId + ' のE列が「' + S2_HISTORY_KIND_INQUIRY +
        '」ではありません: ' + cells[S2_COL12.KIND]);
    }
    for (var c = S2_COL12.RATING; c <= S2_COL12.OWNER; c++) {
      if (String(cells[c] === undefined ? '' : cells[c]).trim() !== '') {
        throw new Error('【停止】' + r.customerId + ' のK:Pに値があります（列' + c + '）。');
      }
    }

    var cols = [];
    for (var cc = 2; cc <= 16; cc++) {
      cols.push(String(cc) + '=' + s2CanonicalCell12_(cc, cells[cc] === undefined ? '' : cells[cc]));
    }
    // その行で実際に生成される履歴IDの文字列。書込み後にA列と完全一致を確認する
    var derivedHistoryId = s2pDeriveHistoryId_(idFormula, targetRows[k], cells[S2_COL12.DATE]);

    items.push({
      messageId: r.messageId,
      customerId: r.customerId,
      targetRow: targetRows[k],
      derivedHistoryId: derivedHistoryId,
      cells: cells,
      line: [r.messageId,
        'customerId=' + r.customerId,
        r.propKey, r.ownNo,
        'targetRow=' + targetRows[k],
        'derivedHistoryId=' + derivedHistoryId,
        'historyIdFormula=' + idFormula]
        .concat(cols).join(S2_HASH_FIELD_SEP)
    });
  }

  // 書込みは行の昇順で行う。空き行は先頭から順に埋まるため、
  // ここを並べ替えると「計画row7 / 実際の空きrow5」でfail closedになる
  items.sort(function (a, b) { return a.targetRow - b.targetRow; });

  // ハッシュは行の並び順に左右されないよう、別途ソートした写しから作る
  var lines = [];
  for (var m = 0; m < items.length; m++) lines.push(items[m].line);
  lines.sort();

  return {
    items: items,
    targetRows: targetRows,
    idFormula: idFormula,
    inputHash: plan.inputSnapshot.hash,
    planHash: s2Sha256_(lines.join(S2_HASH_ITEM_SEP))
  };
}

/**
 * 本番B0。同じボタンを2回押す。
 *   1回目 : 何も書かずに計画とハッシュを出す
 *   2回目 : 同じ計画が再現したときだけ12へ書く（30分以内）
 */
function runProdB0Once() {
  var ss = s2pAssertProduction_();

  var plan = s2pBuildB0Plan_(ss);
  var now = Date.now();

  Logger.log('===== 本番B0（既存顧客の12移行）=====');
  Logger.log('対象スプレッドシート : ' + S2P_SPREADSHEET_ID);
  Logger.log('timezone             : ' + ss.getSpreadsheetTimeZone());
  Logger.log('S2P_ENABLE_B0        : ' + S2P_ENABLE_B0);
  Logger.log('inputSnapshotHash    : ' + plan.inputHash);
  Logger.log('planHash             : ' + plan.planHash + '（予定行と履歴ID数式を含む）');
  Logger.log('12 作成予定           : ' + plan.items.length + ' 行');
  Logger.log('12 予定行             : [' + plan.targetRows.join(', ') + ']');
  Logger.log('履歴IDの数式          : ' + plan.idFormula);
  for (var i = 0; i < plan.items.length; i++) {
    var it = plan.items[i];
    Logger.log('  row' + it.targetRow + ' ' + it.customerId +
      ' / 履歴ID=' + it.derivedHistoryId +
      ' / E=' + it.cells[S2_COL12.KIND] +
      ' / F=' + it.cells[S2_COL12.PROP_NAME]);
  }

  if (!s2pApprovalSettled_('B0', { planHash: plan.planHash, inputHash: plan.inputHash }, now)) {
    Logger.log('');
    Logger.log('--- 1回目：書込みは行っていません ---');
    Logger.log('この内容でよければ、30分以内に runProdB0Once() をもう一度実行してください。');
    return { phase: '承認待ち', wrote: false, planHash: plan.planHash, created12: 0 };
  }

  // 承認が成立してから、はじめて工程ロックを見る
  s2pAssertStageEnabled_('B0');

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(S2B_LOCK_WAIT_MS)) {
    throw new Error('【停止】他の実行がロックを保持しています。書込みは行っていません。');
  }

  var created = 0;
  try {
    // ロック取得後にもう一度計画を作り、承認した内容と一致することを確かめる
    var again = s2pBuildB0Plan_(ss);
    if (again.planHash !== plan.planHash) {
      throw new Error('【停止】ロック取得の間にシートが変わりました。書込みは行っていません。');
    }

    s2wPreflightWrite_(ss, false);

    var sh12 = s2RequireSheet_(ss, S2_SHEETS.HISTORY);
    for (var w = 0; w < again.items.length; w++) {
      var item = again.items[w];

      // 直前にもう一度、その行が空いていることを確かめる
      var actual = s2FindFirstFree12Row_(sh12);
      if (actual !== item.targetRow) {
        throw new Error('【停止】12の書込み先が計画と違います。計画 row' + item.targetRow +
          ' / 実際の空き行 row' + actual + '。ここまでに書いた ' + created + ' 行は残っています。');
      }

      s2wAssertValidations_(sh12, item.targetRow, item.cells);
      s2wWriteNewRowCells_(sh12, item.targetRow, item.cells);

      // A列は書かない。ARRAYFORMULAが生成したことを読んで確かめる
      var historyId = String(sh12.getRange(item.targetRow, S2_COL12.HISTORY_ID).getValues()[0][0] || '').trim();
      if (historyId === '') {
        throw new Error('【停止】row' + item.targetRow + ' の履歴IDが生成されませんでした。' +
          'B列の日付かC列の顧客IDを確認してください。');
      }
      if (historyId !== item.derivedHistoryId) {
        throw new Error('【停止】row' + item.targetRow + ' の履歴IDが承認内容と一致しません。\n' +
          '  承認: ' + item.derivedHistoryId + ' / 実際: ' + historyId + '\n' +
          '  ここまでに書いた ' + created + ' 行は残っています。');
      }
      created++;
      Logger.log('  書込み row' + item.targetRow + ' ' + item.customerId + ' / 履歴ID=' + historyId);
    }
  } finally {
    lock.releaseLock();
  }

  s2pClearApproval_('B0');
  Logger.log('12 作成 : ' + created + ' 行');
  Logger.log('01/04/06 : 変更なし');
  return { phase: '実行済', wrote: true, planHash: plan.planHash, created12: created };
}

// ============================================================
// 本番B1：承認済イベントを01/04/12へ展開する
// ============================================================

/**
 * 本番B1。同じボタンを2回押す。
 *
 * 中身はTESTで完走したB1エンジンをそのまま使う。
 * グループ単位コミット、06は W→V の順、途中で止まっても再実行できる。
 */
function runProdB1Once() {
  var ss = s2pAssertProduction_();

  var now = Date.now();
  var plan = buildStepTwoPlan_(ss, { includePending: false });
  var inputHash = plan.inputSnapshot.hash;
  var planHash = plan.planHash;

  s2wAssertNoUnresolvedApproved_(plan);

  var counts = s2wSummarizeB1_(plan);
  Logger.log('===== 本番B1 =====');
  Logger.log('対象スプレッドシート : ' + S2P_SPREADSHEET_ID);
  Logger.log('timezone             : ' + ss.getSpreadsheetTimeZone());
  Logger.log('S2P_ENABLE_B1        : ' + S2P_ENABLE_B1);
  Logger.log('inputSnapshotHash    : ' + inputHash);
  Logger.log('planHash             : ' + planHash + '（12の書込み予定行を含む）');
  Logger.log('B1対象イベント        : ' + counts.targets);
  Logger.log('01 作成予定           : ' + counts.create01);
  Logger.log('04 作成予定           : ' + counts.create04);
  Logger.log('12 作成予定           : ' + counts.create12);
  Logger.log('要確認で除外          : ' + counts.needsReview);
  Logger.log('12 予定行             : [' + counts.rows12.join(', ') + ']');
  Logger.log('12 種別の内訳         : ' + counts.kindSummary);

  if (!s2pApprovalSettled_('B1', { planHash: planHash, inputHash: inputHash }, now)) {
    Logger.log('');
    Logger.log('--- 1回目：書込みは行っていません ---');
    Logger.log('この内容でよければ、30分以内に runProdB1Once() をもう一度実行してください。');
    return { phase: '承認待ち', wrote: false, planHash: planHash, counts: counts };
  }

  s2pAssertStageEnabled_('B1');

  // 承認が成立している間だけ書込みを解錠する。finallyで必ず戻す
  S2P_APPROVAL_ACTIVE = true;
  var result;
  try {
    result = s2wRunB1Engine_(inputHash, planHash);
  } finally {
    S2P_APPROVAL_ACTIVE = false;
  }

  // 承認は使い切り。残りがある場合はもう一度2回押す
  s2pClearApproval_('B1');
  result.phase = '実行済';
  result.wrote = true;
  return result;
}


// ============================================================
// 本番：未処理行の仕分け（06のV列だけを書く）
// ============================================================

/**
 * 未処理行を「承認済」と「要確認」へ仕分けする工程のロック。
 *
 * B0 / B1 とは独立していて、既定は false。
 * 06のV列だけを書き、W列（顧客ID）には触れない。
 */
var S2P_ENABLE_MARK = false;

/** 仕分けの2回押し承認キー */
var S2P_MARK_APPROVAL_KEY = 'S2P_APPROVAL_MARK';

/**
 * 未処理行の仕分け計画を作る。
 *
 * 判定はPlannerの結果をそのまま使う。
 *   顧客を特定できた           → 承認済
 *   氏名もメールも無い等で特定できない → 要確認
 *   同一グループに別氏名が混じる       → 要確認
 *
 * 「特定できたつもり」で承認済にしないよう、Plannerが needsReview を立てた
 * イベントは1件残らず要確認へ回す。
 */
function s2pBuildMarkPlan_(ss) {
  var plan = buildStepTwoPlan_(ss, { includePending: true });

  var items = [];
  for (var i = 0; i < plan.eventPlans.length; i++) {
    var p = plan.eventPlans[i];
    if (p.status06 !== S2_STATUS.PENDING) continue;   // 未処理だけが対象

    items.push({
      row: p.row,
      messageId: p.messageId,
      name: p.name,
      phone: p.phone,
      email: p.email,
      next: p.needsReview ? S2_STATUS.NEEDS_REVIEW : S2_STATUS.APPROVED,
      reason: p.needsReview ? (p.reviewReason || p.customerBasis || '') : ''
    });
  }
  items.sort(function (a, b) { return a.row - b.row; });

  var lines = [];
  for (var k = 0; k < items.length; k++) {
    var it = items[k];
    lines.push([it.messageId, 'row=' + it.row, 'next=' + it.next].join(S2_HASH_FIELD_SEP));
  }
  lines.sort();

  var approved = 0, review = 0;
  for (var m = 0; m < items.length; m++) {
    if (items[m].next === S2_STATUS.APPROVED) approved++; else review++;
  }

  return {
    items: items,
    approved: approved,
    review: review,
    inputHash: plan.inputSnapshot.hash,
    planHash: s2Sha256_(lines.join(S2_HASH_ITEM_SEP))
  };
}

/**
 * 本番：未処理行の仕分け。同じボタンを2回押す。
 *   1回目 : 何も書かずに仕分け内容を出す
 *   2回目 : 同じ仕分けが再現したときだけ06のV列を書く（30分以内）
 *
 * 書くのは V列（取込状態）だけで、W列（顧客ID）には触れない。
 * 既に承認済/要確認/取込済になっている行は対象外なので、何度実行してもよい。
 */
function runProdMarkPendingOnce() {
  var ss = s2pAssertProduction_();

  var plan = s2pBuildMarkPlan_(ss);
  var now = Date.now();

  Logger.log('===== 本番：未処理行の仕分け =====');
  Logger.log('対象スプレッドシート : ' + S2P_SPREADSHEET_ID);
  Logger.log('timezone             : ' + ss.getSpreadsheetTimeZone());
  Logger.log('S2P_ENABLE_MARK      : ' + S2P_ENABLE_MARK);
  Logger.log('inputSnapshotHash    : ' + plan.inputHash);
  Logger.log('planHash             : ' + plan.planHash);
  Logger.log('未処理                : ' + plan.items.length + ' 件');
  Logger.log('  → 承認済           : ' + plan.approved + ' 件');
  Logger.log('  → 要確認           : ' + plan.review + ' 件');
  Logger.log('');
  for (var i = 0; i < plan.items.length; i++) {
    var it = plan.items[i];
    Logger.log('  06行' + it.row + '  ' + it.next +
      '  ' + (it.name || '(氏名なし)') +
      ' / ' + (it.phone || '(電話なし)') +
      ' / ' + (it.email || '(メールなし)') +
      (it.reason ? '  ← ' + it.reason : ''));
  }

  var prev = s2pReadMarkApproval_();
  var fresh = prev && (now - prev.at) <= S2P_APPROVAL_TTL_MS;
  var same = prev && prev.planHash === plan.planHash && prev.inputHash === plan.inputHash;
  if (prev && !fresh) Logger.log('前回の承認は期限切れです。取り直します。');
  if (prev && fresh && !same) Logger.log('前回の承認以降に06が変わっています。取り直します。');

  if (!(prev && fresh && same)) {
    PropertiesService.getScriptProperties().setProperty(S2P_MARK_APPROVAL_KEY,
      JSON.stringify({ planHash: plan.planHash, inputHash: plan.inputHash, at: now }));
    Logger.log('');
    Logger.log('--- 1回目：書込みは行っていません ---');
    Logger.log('この仕分けでよければ、30分以内に runProdMarkPendingOnce() をもう一度実行してください。');
    return { phase: '承認待ち', wrote: false, planHash: plan.planHash,
      pending: plan.items.length, approved: plan.approved, review: plan.review };
  }

  s2pAssertStageEnabledMark_();

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(S2B_LOCK_WAIT_MS)) {
    throw new Error('【停止】他の実行がロックを保持しています。書込みは行っていません。');
  }

  var wrote = 0;
  try {
    // ロック取得後にもう一度計画を作り、承認した内容と一致することを確かめる
    var again = s2pBuildMarkPlan_(ss);
    if (again.planHash !== plan.planHash) {
      throw new Error('【停止】ロック取得の間に06が変わりました。書込みは行っていません。');
    }

    var sh06 = s2RequireSheet_(ss, S2_SHEETS.EVENTS);
    for (var w = 0; w < again.items.length; w++) {
      var item = again.items[w];

      // 書く直前に現在値を読み、未処理のままであることを確かめる
      var cur = String(sh06.getRange(item.row, S2_COL06.STATUS, 1, 1).getValues()[0][0] || '').trim();
      if (cur !== S2_STATUS.PENDING) {
        throw new Error('【停止】06行' + item.row + ' が未処理ではありません（現在: ' + cur + '）。' +
          'ここまでに ' + wrote + ' 行を書き換えています。');
      }

      // V列だけを書く。W列（顧客ID）には触れない
      sh06.getRange(item.row, S2_COL06.STATUS, 1, 1).setValues([[item.next]]);

      var after = String(sh06.getRange(item.row, S2_COL06.STATUS, 1, 1).getValues()[0][0] || '').trim();
      if (after !== item.next) {
        throw new Error('【停止】06行' + item.row + ' のV列を確定できませんでした（現在: ' + after + '）。');
      }
      wrote++;
    }
  } finally {
    lock.releaseLock();
  }

  PropertiesService.getScriptProperties().deleteProperty(S2P_MARK_APPROVAL_KEY);
  Logger.log('');
  Logger.log('V列を書き換え : ' + wrote + ' 行');
  Logger.log('W列（顧客ID）  : 変更なし');
  Logger.log('01/04/12       : 変更なし');
  return { phase: '実行済', wrote: true, marked: wrote,
    approved: plan.approved, review: plan.review, planHash: plan.planHash };
}

function s2pReadMarkApproval_() {
  var raw = PropertiesService.getScriptProperties().getProperty(S2P_MARK_APPROVAL_KEY);
  if (!raw) return null;
  try {
    var o = JSON.parse(raw);
    if (!o || !o.planHash || !o.at) return null;
    return o;
  } catch (e) {
    return null;
  }
}

function s2pAssertStageEnabledMark_() {
  if (S2P_ENABLE_MARK !== true) {
    throw new Error(
      '【停止】S2P_ENABLE_MARK が true ではありません。\n' +
      '  この工程を実行する場合だけ、明示的に true にしてください。'
    );
  }
}

// ============================================================
// 読み取り専用の確認入口
// ============================================================

/**
 * 本番で最初に押す関数。1セルも書かない。
 * 環境・構造・件数・ハッシュをまとめて出す。
 */
function checkProdReadiness() {
  var ss = s2pAssertProduction_();

  Logger.log('===== 本番 事前確認（読み取りのみ）=====');
  Logger.log('対象スプレッドシート : ' + ss.getId());
  Logger.log('timezone             : ' + ss.getSpreadsheetTimeZone());
  Logger.log('ALLOW_PRODUCTION     : ' + S2_ENV.ALLOW_PRODUCTION);
  Logger.log('S2P_ENABLE_B0        : ' + S2P_ENABLE_B0 + '（false なら書けません）');
  Logger.log('S2P_ENABLE_B1        : ' + S2P_ENABLE_B1 + '（false なら書けません）');
  Logger.log('MI_ENABLE_WRITE      : ' + MI_ENABLE_WRITE);
  Logger.log('S2_ENABLE_WRITE      : ' + S2_ENABLE_WRITE);
  Logger.log('');

  // ---- シート構造 ----
  var sh06 = s2RequireSheet_(ss, S2_SHEETS.EVENTS);
  var sh01 = s2RequireSheet_(ss, S2_SHEETS.CUSTOMER);
  var sh04 = s2RequireSheet_(ss, S2_SHEETS.SUMMARY);
  var sh12 = s2RequireSheet_(ss, S2_SHEETS.HISTORY);

  var h01 = s2FindHeaderRow_(sh01, ['顧客ID', '氏名', '電話番号', 'メールアドレス']);
  Logger.log('01 見出し行           : ' + (h01 ? h01.row : '(見つからない)'));
  Logger.log('01 次の空き行         : ' + (h01 ? s2FindFirstFree01Row_(sh01, h01.row) : '-'));
  Logger.log('01 数式列             : [' + detectFormulaColumns_(sh01, 1, 50, 41).join(', ') + ']');
  Logger.log('12 次の空き行         : ' + s2FindFirstFree12Row_(sh12));
  Logger.log('12 履歴IDの数式       : ' +
    String(sh12.getRange(S2_HISTORY_START_ROW, S2_COL12.HISTORY_ID).getFormula() || '(なし)'));
  Logger.log('12 数式列             : [' +
    detectFormulaColumns_(sh12, S2_HISTORY_START_ROW, 50, 16).join(', ') + ']');
  Logger.log('04 シート             : ' + sh04.getName());
  Logger.log('06 見出し             : ' +
    (s2FindHeaderRow_(sh06, ['受信日時', 'メール件名', '送信元']) ? 'あり' : '(見つからない)'));
  Logger.log('');

  // ---- ALLOWLISTと数式列の衝突 ----
  assertAllowlistSafe_(S2_SHEETS.CUSTOMER, detectFormulaColumns_(sh01, 1, 50, 41));
  assertAllowlistSafe_(S2_SHEETS.HISTORY, detectFormulaColumns_(sh12, S2_HISTORY_START_ROW, 50, 16));
  Logger.log('ALLOWLISTと数式列の衝突: なし');

  // ---- 件数 ----
  var events = s2ReadEvents_(ss);
  var counts = { 未処理: 0, 承認済: 0, 取込済: 0, 要確認: 0, その他: 0 };
  for (var i = 0; i < events.length; i++) {
    var st = events[i].status;
    if (counts[st] === undefined) counts['その他']++; else counts[st]++;
  }
  Logger.log('');
  Logger.log('06 件数               : ' + JSON.stringify(counts));

  var read = s2ReadCustomers_(ss);
  var c01 = 0, c11 = 0;
  for (var k = 0; k < read.customers.length; k++) {
    if (read.customers[k].source === '01') c01++; else c11++;
  }
  Logger.log('既存顧客 01           : ' + c01 + ' 件');
  Logger.log('既存顧客 11           : ' + c11 + ' 件（参照のみ。01へコピーしません）');
  Logger.log('12 既存履歴           : ' + s2ReadHistory_(ss).length + ' 行');
  Logger.log('');
  Logger.log('※ 読み取りのみ。書込みは1件も行っていません。');

  return {
    timeZone: ss.getSpreadsheetTimeZone(),
    header01: h01 ? h01.row : null,
    free01: h01 ? s2FindFirstFree01Row_(sh01, h01.row) : null,
    free12: s2FindFirstFree12Row_(sh12),
    events: counts,
    customers01: c01,
    customers11: c11,
    customers: read.customers.length,
    history: s2ReadHistory_(ss).length
  };
}

// ============================================================
// テスト用エクスポート（GAS実行時は module が未定義のため無視される）
// ============================================================
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    S2P_SPREADSHEET_ID: S2P_SPREADSHEET_ID,
    runProdB0Once: runProdB0Once,
    runProdB1Once: runProdB1Once,
    checkProdReadiness: checkProdReadiness,
    s2pAssertProduction_: s2pAssertProduction_,
    s2pBuildB0Plan_: s2pBuildB0Plan_,
    runProdMarkPendingOnce: runProdMarkPendingOnce,
    s2pBuildMarkPlan_: s2pBuildMarkPlan_,
    s2pDeriveHistoryId_: s2pDeriveHistoryId_
  };
}
