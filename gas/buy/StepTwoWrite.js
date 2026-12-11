/**
 * !!! このファイルは build_prod.js が生成しています。直接編集しないでください !!!
 *   生成元: StepTwoWrite.gs
 *   生成物を直すときは、元ファイルか build_prod.js を直して再生成します。
 */

/**
 * StepTwoWrite.gs  ―  STEP2 Phase B（TEST実書込み）
 *
 * StepTwo.gs は読み取り専用（Planner / dryRun / hash）のまま維持し、
 * 書込み処理はこのファイルにだけ置く。
 *
 * Phase B0  s2wRunB0Engine_(expectedMigrationHash)
 *             既存B顧客の12初回移行。12以外へは書かない。
 * Phase B1  s2wRunB1Engine_(expectedInputSnapshotHash, expectedPlanHash)
 *             承認済イベントを顧客グループ単位で01/04/12へ展開し、
 *             そのグループが完全成功したときだけ06のV/Wを確定する。
 *
 * 安全装置
 *   ・S2_ENABLE_WRITE が true でなければ1セルも書かない
 *   ・対象は検証用スプレッドシートに固定。本番は二重に拒否
 *   ・LockService を取得してから顧客IDを採番する
 *   ・2つのハッシュが一致しなければ書込みAPIを1回も呼ばずに停止
 *   ・承認済にUNRESOLVED/AMBIGUOUSが1件でもあればバッチ全体を停止
 *   ・書込みは S2B_WRITE_ALLOWLIST の列だけ。数式列には触れない
 */

'use strict';

// ============================================================
// 定数
// ============================================================

/** このファイルが独立に照合する検証用スプレッドシートID */
var S2B_ALLOWED_SPREADSHEET_ID = '1TFAfr5UqnW_xK0JtG-XvtAzpIveva4VJ6IU8Uunw_aY';
var S2B_PRODUCTION_SPREADSHEET_ID = '1TFAfr5UqnW_xK0JtG-XvtAzpIveva4VJ6IU8Uunw_aY';

/** 実行時間の予算。GASの6分制限に対して余裕を取る */
var S2B_TIME_BUDGET_MS = 240000;

/** 1グループを処理し切るための予備時間。これを割り込んだら次グループへ着手しない */
var S2B_GROUP_RESERVE_MS = 30000;

/** ロック取得の待ち時間 */
var S2B_LOCK_WAIT_MS = 30000;


/**
 * Phase Bが書き込んでよい列（1始まり）。
 * ここに無い列へは書かない。数式列は含めない。
 */
var S2B_WRITE_ALLOWLIST = Object.freeze({
  // 01：Z(26) AA(27) AB(28) AE(31) AO(41) は数式。F(6) フリガナはメール由来の確定値が無いため除外
  '01_顧客ステータス管理': Object.freeze({
    columns: [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22,
      23, 24, 25, 29, 30, 32, 33, 34, 35, 36, 37, 38, 39, 40],
    note: '新規行の作成のみ。既存行は更新しない'
  }),

  // 12：A列は履歴IDのARRAYFORMULA。B:Pの15列だけ
  '12_顧客物件履歴': Object.freeze({
    columns: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
    note: 'A列は書かない。appendRowも使わない'
  }),

  // 06：V(22) 取込状態 と W(23) 顧客ID のみ。必ず2列同時に更新する
  '06_メール取込原本': Object.freeze({
    columns: [22, 23],
    note: 'setValuesは原子的でないため、W→V の順に1列ずつ書く。Vが完了マーカー'
  }),

  // 04：v11の ensureSummaryRow_ へ委譲。このファイルからは1列も書かない
  '04_ヒアリング台帳': Object.freeze({ columns: [], note: 'ensureSummaryRow_ に委譲' }),

  // 参照のみ
  '11_手動顧客登録': Object.freeze({ columns: [], note: '参照のみ' }),
  '13_重複候補': Object.freeze({ columns: [], note: 'Phase Bでは書かない' })
});

/**
 * 01のC列「媒体」は入力規則付きのリスト。
 * 実シートの選択肢: LIFULL HOME'S / SUUMO / at home / ハウスドゥHP / 紹介 / 来店 / その他
 *
 * パーサの分類名（「LIFULL HOME'S（電話）」等）をそのまま書くと入力規則に弾かれる。
 */
var S2B_MEDIA_CANONICAL = Object.freeze({
  'at home': 'at home',
  "LIFULL HOME'S（メール）": "LIFULL HOME'S",
  "LIFULL HOME'S（電話）": "LIFULL HOME'S",
  'SUUMO（JDS反響）': 'SUUMO',
  'SUUMO（見学予約）': 'SUUMO',
  'HouseDo.com': 'ハウスドゥHP',
  'ハウスドゥマイページ': 'ハウスドゥHP'
});

/**
 * 01で必ず文字列として扱う列。
 *
 * D(4) 問合せ番号 と G(7) 電話番号 は数字だけの値になり得る。
 * 書式が「書式なしテキスト」でないと Google Sheets が数値へ変換し、
 * 先頭の0が落ちる（実シートで 09097059904 → 9097059904 が発生した）。
 * setValues の前に必ず setNumberFormat('@') を通す。
 */
var S2B_TEXT_COLUMNS_01 = [4, 7];

function s2wEnsureTextCells01_(sh, row) {
  for (var i = 0; i < S2B_TEXT_COLUMNS_01.length; i++) {
    sh.getRange(row, S2B_TEXT_COLUMNS_01[i], 1, 1).setNumberFormat('@');
  }
}

/** 先頭0を落とさないよう、数値で来ても文字列へ戻す */
function s2wAsText_(v) {
  if (v === null || v === undefined) return '';
  return String(v);
}

function s2wCanonicalMedia_(media) {
  var v = S2B_MEDIA_CANONICAL[String(media || '')];
  return v === undefined ? 'その他' : v;
}

// ============================================================
// 入力規則のpreflight
// ============================================================

/**
 * 書込み予定の値が、実シートの入力規則に適合するか事前に確認する。
 *
 * 実シートの入力規則とコードの想定がずれていると、setValuesの途中で拒否され、
 * 一部のセルだけ書き込まれた状態が残る（実際に12で発生した）。
 * setValuesを呼ぶ前に全値を検査し、1つでも不適合ならfail closedする。
 */
function s2wAssertValidations_(sheet, row, cells) {
  var bad = [];
  for (var k in cells) {
    if (!cells.hasOwnProperty(k)) continue;
    var check = s2wCheckValidation_(sheet, row, Number(k), cells[k]);
    if (!check.ok) bad.push(check);
  }
  if (bad.length) {
    var msg = ['【停止】入力規則に適合しない値があります。書込みは1件も行っていません。'];
    for (var i = 0; i < bad.length; i++) {
      msg.push('  ' + sheet.getName() + ' 列' + bad[i].col +
        ' 値=「' + bad[i].value + '」 / ' + bad[i].reason);
    }
    throw new Error(msg.join('\n'));
  }
}

/** 1セル分の入力規則チェック。空欄は常に許容する */
function s2wCheckValidation_(sheet, row, col, value) {
  var v = (value === null || value === undefined) ? '' : value;
  if (String(v).trim() === '') return { ok: true };

  var dv = null;
  try { dv = sheet.getRange(row, col).getDataValidation(); } catch (e) { dv = null; }
  if (!dv) return { ok: true };

  var strict = false;
  try { strict = dv.getAllowInvalid() === false; } catch (e) { strict = false; }
  if (!strict) return { ok: true };

  var type = null;
  try { type = String(dv.getCriteriaType()); } catch (e) { type = null; }
  var args = [];
  try { args = dv.getCriteriaValues() || []; } catch (e) { args = []; }

  if (type === 'VALUE_IN_LIST') {
    var list = (args[0] || []).map(function (x) { return String(x); });
    if (list.indexOf(String(v)) !== -1) return { ok: true };
    return { ok: false, col: col, value: String(v), reason: '選択肢は [' + list.join(' / ') + ']' };
  }

  if (type === 'VALUE_IN_RANGE') {
    var vals = [];
    try {
      vals = args[0].getValues().map(function (r) { return String(r[0]); })
        .filter(function (x) { return x !== ''; });
    } catch (e) {
      return { ok: false, col: col, value: String(v), reason: '参照範囲を読めませんでした' };
    }
    if (vals.indexOf(String(v)) !== -1) return { ok: true };
    return { ok: false, col: col, value: String(v), reason: '参照範囲の選択肢に無い' };
  }

  if (type === 'DATE_IS_VALID_DATE') {
    if (Object.prototype.toString.call(v) === '[object Date]') return { ok: true };
    return { ok: false, col: col, value: String(v), reason: '日付が必要です' };
  }

  return { ok: false, col: col, value: String(v),
    reason: '評価できない厳格な入力規則です（' + type + '）' };
}

// ============================================================
// 安全装置
// ============================================================

/**
 * 書込みを許可してよい状態かを4段階で確認する。
 * どれか1つでも満たさなければ例外で停止する。
 */
function s2wAssertWritable_() {
  if (S2_ENV.TARGET_SPREADSHEET_ID !== S2B_ALLOWED_SPREADSHEET_ID) {
    throw new Error(
      '【停止】対象が検証用スプレッドシートではありません。\n' +
      '現在: ' + S2_ENV.TARGET_SPREADSHEET_ID + '\n許可: ' + S2B_ALLOWED_SPREADSHEET_ID
    );
  }
  if (S2_ENV.ALLOW_PRODUCTION !== true) {
    throw new Error('【停止】ALLOW_PRODUCTION が true ではありません。');
  }
  // 通常は S2_ENABLE_WRITE。runProdB1Once() の2回押し承認が成立している間か、
  // 常設自動同期（runProdAutoSync）の実行中だけ、そちらを解錠条件として認める
  // （どちらも実行中のみ true。finallyで必ず戻す）
  if (S2_ENABLE_WRITE !== true && S2P_APPROVAL_ACTIVE !== true && !s2wAutoSyncActive_()) {
    throw new Error(
      '【停止】S2_ENABLE_WRITE が true ではありません。\n' +
      '書込みを行う場合は S2_ENABLE_WRITE を明示的に true にするか、\n' +
      'runProdB1Once() の2回押し承認を通してください。'
    );
  }
  return s2AssertTargetSpreadsheet_();
}

/**
 * runProdB1Once() の承認が成立している実行中だけ true になる。
 * ソース上は常に false で、finally で必ず false へ戻す。
 */
var S2P_APPROVAL_ACTIVE = false;

/**
 * 常設自動同期（AutoSync.gs の runProdAutoSync）が実行中かどうか。
 *
 * S2_ENABLE_WRITE / S2P_ENABLE_B1 は過去データ移行用のロックで、常時 false のまま
 * 運用する。常設運用の01/04/12展開は AutoSync.gs 側の工程ロック
 * （S2A_ENABLE_AUTOSYNC）と、実行中だけ true になる S2A_AUTOSYNC_ACTIVE の
 * 2つが揃ったときだけ解錠する。
 *
 * AutoSync.gs を含まないコピー（検証用など）では常に false を返す。
 */
function s2wAutoSyncActive_() {
  return typeof s2aAutoSyncWriteActive_ === 'function' && s2aAutoSyncWriteActive_() === true;
}


/** 2つのハッシュを照合する。不一致なら書込み前に停止 */
function s2wAssertHashes_(plan, expectedInputHash, expectedPlanHash) {
  var actualInput = plan.inputSnapshot.hash;
  var actualPlan = plan.planHash;

  if (actualInput !== expectedInputHash || actualPlan !== expectedPlanHash) {
    throw new Error(
      '【停止】承認時点と現在の状態が一致しません。書込みは1件も行っていません。\n' +
      '  inputSnapshotHash 期待: ' + expectedInputHash + '\n' +
      '                    実際: ' + actualInput + '\n' +
      '  planHash          期待: ' + expectedPlanHash + '\n' +
      '                    実際: ' + actualPlan + '\n' +
      s2wResumeGuide_()
    );
  }
}

function s2wResumeGuide_() {
  return '部分完了しています。\n' +
    'dryRunStepTwo() を再実行し、\n' +
    '新しい inputSnapshotHash / planHash を確認して再実行してください。\n' +
    '完了済みグループは06が取込済のため、次回の対象から自動的に外れます。';
}

/**
 * 承認済に UNRESOLVED / AMBIGUOUS が混ざっていないか確認する。
 *
 * 1件でもあればバッチ全体を停止する。正常なグループも書き始めない。
 * V列を機械的に要確認へ書き換えることはしない（承認ミスを見えなくしないため）。
 */
function s2wAssertNoUnresolvedApproved_(plan) {
  var bad = [];
  for (var i = 0; i < plan.eventPlans.length; i++) {
    var p = plan.eventPlans[i];
    if (p.status06 !== S2_STATUS.APPROVED) continue;
    if (p.source === S2_SOURCE.UNRESOLVED || p.source === S2_SOURCE.AMBIGUOUS) bad.push(p);
  }
  if (!bad.length) return;

  Logger.log('【停止】承認状態に矛盾があります。書込みは1件も行っていません。');
  for (var j = 0; j < bad.length; j++) {
    Logger.log(
      '  06行' + bad[j].row +
      ' / 問合せ番号=' + (bad[j].inquiryNo || '(空)') +
      ' / source=' + bad[j].source +
      ' / 要確認理由=' + bad[j].reviewReason
    );
  }
  throw new Error(
    '【停止】承認状態に矛盾があります。承認済に ' + bad.length + ' 件の ' +
    'UNRESOLVED / AMBIGUOUS が含まれています。\n' +
    '対象行を人間が要確認へ修正し、dryRunStepTwo() を再実行して\n' +
    '新しい inputSnapshotHash / planHash を取得してください。'
  );
}

/** 書込み先シートの存在と、ALLOWLISTと数式列の衝突を確認する */
/**
 * 対象スプレッドシートのtimezoneを確認する。B0/B1どちらもここを通る。
 *
 * 判定の正は「対象ssのtimezone」であって、スクリプトのtimezoneではない。
 * getActiveSpreadsheet() は実行元のシートを返すため、対象ssとは限らず使わない。
 *
 * migrationHash の日時canonicalは Asia/Tokyo 固定（UTC+9）で組み立てている。
 * シートのtimezoneがずれていると、同じシリアル値が別の時刻を指すことになり、
 * ハッシュが通っても書き込まれる日時が意図とずれる。
 */
var S2B_REQUIRED_TIMEZONE = 'Asia/Tokyo';

function s2wAssertTimezone_(ss) {
  var ssTz = ss.getSpreadsheetTimeZone();

  // スクリプト側は参考情報。書込み可否は判定しない
  var scriptTz = '(取得不可)';
  try { scriptTz = Session.getScriptTimeZone(); } catch (e) { }
  Logger.log('スクリプトtimezone   : ' + scriptTz + '（参考。判定には使いません）');
  Logger.log('シートtimezone       : ' + ssTz);

  if (ssTz !== S2B_REQUIRED_TIMEZONE) {
    throw new Error(
      '【停止】対象スプレッドシートのtimezoneが ' + S2B_REQUIRED_TIMEZONE + ' ではありません。\n' +
      '  実際: ' + ssTz + '\n' +
      '  migrationHash の日時は ' + S2B_REQUIRED_TIMEZONE + ' 固定で正準化しているため、\n' +
      '  ずれたまま書き込むと12の日時が意図と変わります。書込みは1件も行っていません。'
    );
  }
  return ssTz;
}

function s2wPreflightWrite_(ss, needMaster) {
  // 書込み系APIを1つも呼ぶ前に、いちばん最初に確認する
  s2wAssertTimezone_(ss);

  var checks = [];
  var targets = [
    { name: S2_SHEETS.CUSTOMER, start: 1, rows: 50, cols: 41 },
    { name: S2_SHEETS.HISTORY, start: S2_HISTORY_START_ROW, rows: 50, cols: 16 },
    { name: S2_SHEETS.EVENTS, start: 1, rows: 50, cols: 23 }
  ];

  for (var i = 0; i < targets.length; i++) {
    var t = targets[i];
    var sh = s2RequireSheet_(ss, t.name);
    var formulaCols = detectFormulaColumns_(sh, t.start, t.rows, t.cols);
    var allow = S2B_WRITE_ALLOWLIST[t.name];
    if (!allow) throw new Error('【停止】S2B_WRITE_ALLOWLIST 未定義: ' + t.name);

    var conflict = [];
    for (var c = 0; c < formulaCols.length; c++) {
      if (allow.columns.indexOf(formulaCols[c]) !== -1) conflict.push(formulaCols[c]);
    }
    if (conflict.length) {
      throw new Error(
        '【停止】' + t.name + ' の書込み許可列に数式列が含まれています: 列' + conflict.join(', ')
      );
    }
    checks.push({ sheet: t.name, allowed: allow.columns.length, formulaCols: formulaCols });
  }

  // 04はv11へ委譲するため、シートの存在と必須設問だけ先に確認する
  s2RequireSheet_(ss, S2_SHEETS.SUMMARY);
  var master = null;
  if (needMaster) {
    master = getMasterRows_(ss);
    var required = 0;
    for (var m = 0; m < master.length; m++) if (master[m].priority === '必須') required++;
    if (!required) {
      throw new Error(
        '【停止】17_ヒアリング質問マスターに優先度「必須」の設問がありません。\n' +
        '04の行作成が途中で失敗するため、書込みを開始しません。'
      );
    }
    checks.push({ sheet: S2_SHEETS.SUMMARY, requiredQuestions: required });
  }

  return { checks: checks, master: master };
}

// ============================================================
// 書込みの唯一の経路
// ============================================================

/**
 * 新規行へ値を書く。ALLOWLISTにある列だけを、連続する範囲ごとにまとめて書く。
 *
 * 既存行の部分更新には使わない（未指定列を空欄で上書きしてしまうため）。
 * 呼び出せるのは、まだ何も入っていない行に対してだけ。
 */
function s2wWriteNewRowCells_(sheet, row, cells) {
  var name = sheet.getName();
  var allow = S2B_WRITE_ALLOWLIST[name];
  if (!allow) throw new Error('【停止】S2B_WRITE_ALLOWLIST 未定義: ' + name);

  var cols = [];
  for (var k in cells) if (cells.hasOwnProperty(k)) cols.push(Number(k));
  for (var i = 0; i < cols.length; i++) {
    if (allow.columns.indexOf(cols[i]) === -1) {
      throw new Error('【停止】' + name + ' の列' + cols[i] + 'は書込み許可されていません。');
    }
  }

  // 許可列のうち、今回書く範囲を連続ブロックへまとめる
  var sorted = allow.columns.slice().sort(function (a, b) { return a - b; });
  var runs = [];
  for (var s = 0; s < sorted.length; s++) {
    if (runs.length && sorted[s] === runs[runs.length - 1].end + 1) runs[runs.length - 1].end = sorted[s];
    else runs.push({ start: sorted[s], end: sorted[s] });
  }

  var written = 0;
  for (var r = 0; r < runs.length; r++) {
    var run = runs[r];
    var used = false;
    var line = [];
    for (var c = run.start; c <= run.end; c++) {
      var v = cells[c];
      if (v !== undefined) used = true;
      line.push(v === undefined ? '' : v);
    }
    if (!used) continue;
    sheet.getRange(row, run.start, 1, line.length).setValues([line]);
    written += line.length;
  }
  return written;
}

/**
 * 06のV/Wを確定する。
 *
 * setValuesは原子的ではない。実シートで、複数セルへのsetValuesが入力規則エラーで
 * 途中まで書き込まれた状態が確認されている（12でB:Dだけ書かれた）。
 * したがってV:Wを1回のsetValuesで書く方式は使えない。
 *
 * 順序を固定して、途中で落ちても壊れない状態にする。
 *   ① W = 顧客ID を書く → 再読込で一致確認
 *   ② V = 取込済 を書く → 再読込で一致確認
 *
 * ①の後で落ちれば「承認済 / W=顧客ID」となり、再開可能な状態になる。
 * Vを先に書くと「取込済 / W空欄」が生じるため、この順序は禁止。
 * V=取込済 が完了マーカーである。
 */
function s2wCommit06_(sheet, row, customerId) {
  if (!customerId) throw new Error('【停止】顧客IDが空のまま06を確定しようとしました。行' + row);
  if (sheet.getName() !== S2_SHEETS.EVENTS) {
    throw new Error('【停止】06以外へ確定書込みしようとしました: ' + sheet.getName());
  }

  // ① W を先に書く
  sheet.getRange(row, 23, 1, 1).setValues([[customerId]]);
  var w = String(sheet.getRange(row, 23, 1, 1).getValues()[0][0] || '').trim();
  if (w !== customerId) {
    throw new Error('【停止】06行' + row + ' のW列を書けませんでした（現在: ' + w + '）。V列は変更していません。');
  }

  // ② V を完了マーカーとして最後に書く
  sheet.getRange(row, 22, 1, 1).setValues([[S2_STATUS.DONE]]);
  var v = String(sheet.getRange(row, 22, 1, 1).getValues()[0][0] || '').trim();
  if (v !== S2_STATUS.DONE) {
    throw new Error('【停止】06行' + row + ' のV列を書けませんでした（現在: ' + v + '）。');
  }
}

// ============================================================
// Phase B1：承認済イベントの展開
// ============================================================

/**
 * TEST専用のSTEP2実書込み。
 *
 * @param {string} expectedInputSnapshotHash dryRunで取得した値
 * @param {string} expectedPlanHash          dryRunで取得した値
 */
function s2wRunB1Engine_(expectedInputSnapshotHash, expectedPlanHash) {
  if (!expectedInputSnapshotHash || !expectedPlanHash) {
    throw new Error(
      '【停止】expectedInputSnapshotHash と expectedPlanHash は必須です。\n' +
      'dryRunStepTwo() を実行して両方を取得してください。'
    );
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(S2B_LOCK_WAIT_MS)) {
    throw new Error('【停止】他の実行がロックを保持しています。書込みは行っていません。');
  }

  try {
    var startedAt = Date.now();
    var ss = s2wAssertWritable_();

    // ロック取得後にPlannerを回す。顧客IDの採番はここで初めて確定する
    var plan = buildStepTwoPlan_(ss, { includePending: false });
    s2wAssertHashes_(plan, expectedInputSnapshotHash, expectedPlanHash);
    s2wAssertNoUnresolvedApproved_(plan);

    var pre = s2wPreflightWrite_(ss, true);

    Logger.log('===== STEP2 Phase B1 実書込み =====');
    Logger.log('対象スプレッドシート : ' + S2_ENV.TARGET_SPREADSHEET_ID + '（検証用）');
    Logger.log('S2_ENABLE_WRITE      : ' + S2_ENABLE_WRITE);
    Logger.log('inputSnapshotHash    : ' + plan.inputSnapshot.hash);
    Logger.log('planHash             : ' + plan.planHash);
    Logger.log('対象イベント          : ' + plan.eventPlans.length);
    Logger.log('顧客グループ          : ' + plan.customerGroups.length);
    Logger.log('');

    var result = {
      groupsDone: 0, groupsSkipped: 0, stoppedByTime: false,
      created01: 0, created04: 0, created12: 0, committed06: 0,
      groups: []
    };

    for (var g = 0; g < plan.customerGroups.length; g++) {
      var group = plan.customerGroups[g];

      if (group.source === S2_SOURCE.UNRESOLVED || group.source === S2_SOURCE.AMBIGUOUS) {
        result.groupsSkipped++;
        continue;
      }

      var elapsed = Date.now() - startedAt;
      if (elapsed > S2B_TIME_BUDGET_MS - S2B_GROUP_RESERVE_MS) {
        result.stoppedByTime = true;
        Logger.log('時間予算に達したため、次のグループへ着手せず正常終了します。');
        Logger.log('  経過 ' + elapsed + 'ms / 予算 ' + S2B_TIME_BUDGET_MS + 'ms');
        break;
      }

      var one = s2wProcessGroup_(ss, plan, group, pre.master);
      result.created01 += one.created01;
      result.created04 += one.created04;
      result.created12 += one.created12;
      result.committed06 += one.committed06;
      result.groupsDone++;
      result.groups.push(one);
    }

    Logger.log('');
    Logger.log('--- 実行結果 ---');
    Logger.log('  完了グループ  : ' + result.groupsDone);
    Logger.log('  スキップ      : ' + result.groupsSkipped + '（UNRESOLVED/AMBIGUOUS）');
    Logger.log('  01作成        : ' + result.created01);
    Logger.log('  04作成        : ' + result.created04);
    Logger.log('  12作成        : ' + result.created12);
    Logger.log('  06確定        : ' + result.committed06);
    Logger.log('  時間予算で中断: ' + result.stoppedByTime);
    if (result.stoppedByTime) Logger.log(s2wResumeGuide_());

    return result;
  } finally {
    lock.releaseLock();
  }
}

/**
 * 顧客グループ1つを完結させる。
 * ①01 → ②04 → ③12 → ④到達確認 → ⑤06確定 の順で、
 * ①〜④が揃うまで06には一切触れない。
 */
function s2wProcessGroup_(ss, plan, group, master) {
  var out = {
    customerId: '', source: group.source, eventRows: group.eventRows,
    created01: 0, created04: 0, created12: 0, committed06: 0
  };

  // ---- ① 01 ----
  var customerId = s2wEnsure01_(ss, group, out);
  out.customerId = customerId;

  // ---- ② 04 ----
  var summaryRow = s2wEnsure04_(ss, customerId, group, master, out);

  // ---- ③ 12 ----
  for (var p = 0; p < group.propertyGroups.length; p++) {
    s2wEnsure12_(ss, customerId, group, group.propertyGroups[p], out);
  }

  // ---- ④ 到達確認 ----
  s2wVerifyGroup_(ss, customerId, group, summaryRow);

  // ---- ⑤ 06確定 ----
  var events = ss.getSheetByName(S2_SHEETS.EVENTS);
  var rows = group.eventRows.slice().sort(function (a, b) { return a - b; });
  for (var r = 0; r < rows.length; r++) {
    s2wCommit06Checked_(events, rows[r], customerId);
    out.committed06++;
  }

  Logger.log('  [' + customerId + '] source=' + group.source +
    ' / 01=' + out.created01 + ' 04=' + out.created04 + ' 12=' + out.created12 +
    ' 06確定=' + out.committed06 + ' 行=[' + rows.join(',') + ']');

  return out;
}

/** ① 01。NEWなら作成、既存なら実在を確認するだけ */
function s2wEnsure01_(ss, group, out) {
  var sh = s2RequireSheet_(ss, S2_SHEETS.CUSTOMER);
  var read = s2ReadCustomers_(ss);
  var customers = read.customers;

  if (group.source === S2_SOURCE.EXISTING_01 || group.source === S2_SOURCE.EXISTING_11) {
    for (var i = 0; i < customers.length; i++) {
      if (customers[i].customerId === group.customerId) return group.customerId;
    }
    throw new Error('【停止】既存顧客が見つかりません: ' + group.customerId);
  }

  // NEW。計画時点で存在しなかったはずなので、実在したら計画とのずれとして停止する
  var byKey = {};
  for (var c = 0; c < customers.length; c++) {
    if (customers[c].customerId === group.customerId) {
      throw new Error(
        '【停止】新規予定の顧客ID ' + group.customerId + ' が既に存在します。\n' + s2wResumeGuide_()
      );
    }
    if (customers[c].phone) byKey['p:' + customers[c].phone] = customers[c].customerId;
    if (customers[c].email) byKey['m:' + customers[c].email] = customers[c].customerId;
  }
  for (var ph = 0; ph < group.phones.length; ph++) {
    if (byKey['p:' + group.phones[ph]]) {
      throw new Error(
        '【停止】新規予定ですが電話 ' + group.phones[ph] + ' の顧客が既に存在します（' +
        byKey['p:' + group.phones[ph]] + '）。\n' + s2wResumeGuide_()
      );
    }
  }
  for (var em = 0; em < group.emails.length; em++) {
    if (byKey['m:' + group.emails[em]]) {
      throw new Error(
        '【停止】新規予定ですがメール ' + group.emails[em] + ' の顧客が既に存在します（' +
        byKey['m:' + group.emails[em]] + '）。\n' + s2wResumeGuide_()
      );
    }
  }

  var header = s2FindHeaderRow_(sh, ['顧客ID', '氏名', '電話番号', 'メールアドレス']);
  if (!header) throw new Error('【停止】01の見出し行が見つかりません。');
  // getLastRow() は Z/AA/AB/AE/AO のARRAYFORMULAが吐く値まで拾うため使わない。
  // A列の顧客IDと氏名・電話の実値で最初の空き行を探す
  var row = s2FindFirstFree01Row_(sh, header.row);

  var cells01 = s2wBuild01Cells_(group);
  s2wAssertValidations_(sh, row, cells01);
  s2wEnsureTextCells01_(sh, row);          // D/G を文字列にしてから書く
  s2wWriteNewRowCells_(sh, row, cells01);
  out.created01++;
  return group.customerId;
}

/** 01の新規行に入れる値。メール由来の値はすべて未確認扱いにする */
function s2wBuild01Cells_(group) {
  var rep = group.representative;
  var raw = rep.raw || [];
  function col(n) { return raw[n - 1] === undefined ? '' : raw[n - 1]; }

  // グループ内に未来の見学予約があれば内覧予定として扱う
  var tourAt = null;
  var tourMemo = [];
  for (var i = 0; i < group.events.length; i++) {
    var ev = group.events[i];
    if (ev.media !== 'SUUMO（見学予約）') continue;
    var t = classifyTour_(parseTourDateTime_(ev.content, ev.receivedAt), new Date());
    if (t.memo) tourMemo.push(t.memo);
    if (t.setTourDate && (!tourAt || t.tourAt.getTime() < tourAt.getTime())) tourAt = t.tourAt;
  }

  var cells = {};
  cells[S2_COL01.CUSTOMER_ID] = group.customerId;
  cells[S2_COL01.RECEIVED] = col(S2_COL06.RECEIVED);
  cells[S2_COL01.MEDIA] = s2wCanonicalMedia_(rep.media);   // 01のC列は入力規則付きリスト
  cells[S2_COL01.INQUIRY_NO] = s2wAsText_(rep.inquiryNo);   // D。数値化させない
  cells[S2_COL01.NAME] = rep.name;
  cells[S2_COL01.PHONE] = s2wAsText_(rep.phone);            // G。同上
  cells[S2_COL01.EMAIL] = rep.email;
  cells[S2_COL01.PROP_NAME] = rep.propName;
  cells[S2_COL01.PROP_KIND] = col(S2_COL06.PROP_KIND);
  cells[S2_COL01.ADDRESS] = rep.address;
  cells[S2_COL01.PRICE] = col(S2_COL06.PRICE);
  cells[S2_COL01.LAYOUT] = rep.layout;
  cells[S2_COL01.AREA] = col(S2_COL06.AREA);
  cells[S2_COL01.ACCESS] = col(S2_COL06.ACCESS);
  cells[S2_COL01.CONTENT] = rep.content;
  cells[S2_COL01.TRADE_IN] = col(S2_COL06.TRADE_IN);
  cells[S2_COL01.OWNER] = '未設定';
  cells[S2_COL01.CONTACTED] = '未確認';
  // 本文でメール連絡を明示しているなら、架電前提の初動にしない。
  // 一律の「初回架電→不通時SMS・メール」を入れると希望に反した架電を促してしまう
  var mailOnly = s2wAutoSyncActive_() &&
    typeof s2aGroupWantsMailOnly_ === 'function' && s2aGroupWantsMailOnly_(group);
  if (mailOnly) cells[S2_COL01.CONTACTED] = S2A_MAIL_CONTACTED;
  cells[S2_COL01.STAGE] = tourAt ? '内覧予定' : '新規反響';
  cells[S2_COL01.DEAL_STATE] = tourAt ? '要確認' : '未対応';
  cells[S2_COL01.TEMPERATURE] = '不明';
  cells[S2_COL01.NEXT_ACTION] = mailOnly ? S2A_MAIL_ACTION : '初回架電→不通時SMS・メール';

  // 次回対応日は常設自動同期（AutoSync）で作る新規反響にだけ入れる。
  // 営業時間内の受信ならその日、時間外・定休日なら次に店が開く営業日。
  // 空欄のままだと 02_本日対応リスト で「未設定」に落ちて初動が抜けるため。
  // 移行用B1の挙動は変えない（B1は施錠済みで、当時の計画と1バイトも変えない）。
  if (s2wAutoSyncActive_() && typeof s2aNextContactDate_ === 'function') {
    var nextDate = s2aNextContactDate_(col(S2_COL06.RECEIVED));
    if (nextDate) cells[S2_COL01.NEXT_DATE] = nextDate;
  }

  if (tourAt) cells[S2_COL01.TOUR_DATE] = tourAt;
  cells[S2_COL01.LOAN] = '未確認';
  cells[S2_COL01.MEMO] = tourMemo.length
    ? tourMemo.join(' / ')
    : 'メール取込。実際の対応状況を確認してください。';
  cells[S2_COL01.PROP_URL] = rep.propUrl;
  cells[S2_COL01.USERPASS_URL] = col(S2_COL06.USERPASS_URL);
  cells[S2_COL01.MESSAGE_ID] = rep.messageId;
  cells[S2_COL01.WANT_TIMING] = '未確認';
  cells[S2_COL01.WANT_AREA] = '未確認';
  cells[S2_COL01.WANT_PRICE] = '未確認';
  cells[S2_COL01.WANT_LAYOUT] = '未確認';
  return cells;
}

/** ② 04。v11の ensureSummaryRow_ へ委譲する（冪等） */
function s2wEnsure04_(ss, customerId, group, master, out) {
  var sh = s2RequireSheet_(ss, S2_SHEETS.SUMMARY);
  var before = findSummaryRowById_(sh, customerId);
  var row = ensureSummaryRow_(ss, customerId, group.representativeName, master);
  if (!before) out.created04++;
  return row;
}

/** ③ 12。B:Pの15列だけを書く。A列の履歴IDは自動生成に任せる */
function s2wEnsure12_(ss, customerId, group, propertyGroup, out) {
  var sh = s2RequireSheet_(ss, S2_SHEETS.HISTORY);
  var history = s2ReadHistory_(ss);
  var repEv = propertyGroup.representative;

  var hit = s2FindHistory_(customerId, repEv, history, [], propertyGroup.propKey);
  if (hit.hit) return;   // 既にある。冪等

  // A列はARRAYFORMULAのspillがあるため空き行判定に使わない。B/Cの実値で探す
  var row = s2FindFirstFree12Row_(sh);

  // 12のA列は行番号依存なので、planHashに含めた予定行と実際の空き行が
  // ずれたまま書かない。ずれたら承認をやり直す
  if (propertyGroup.targetRow12 !== undefined && propertyGroup.targetRow12 !== null &&
    propertyGroup.targetRow12 !== '' && propertyGroup.targetRow12 !== row) {
    throw new Error(
      '【停止】12の書込み先が承認時の計画と違います。\n' +
      '  顧客: ' + customerId + ' / 物件: ' + propertyGroup.propName + '\n' +
      '  計画行: ' + propertyGroup.targetRow12 + ' / 実際の空き行: ' + row + '\n' +
      '  12が承認後に変更されています。承認をやり直してください。'
    );
  }

  var cells = s2BuildHistoryCells_(
    repEv, propertyGroup.propName, propertyGroup.address, propertyGroup.propUrl,
    customerId, group.representativeName
  );

  s2wAssertValidations_(sh, row, cells);
  s2wWriteNewRowCells_(sh, row, cells);
  out.created12++;
}

/** ④ 01/04/12の到達状態を再読込して確認する。1つでも欠けたら06に触れない */
function s2wVerifyGroup_(ss, customerId, group, summaryRow) {
  var read = s2ReadCustomers_(ss);
  var found01 = false;
  for (var i = 0; i < read.customers.length; i++) {
    if (read.customers[i].customerId === customerId) { found01 = true; break; }
  }
  if (!found01) throw new Error('【停止】01に顧客 ' + customerId + ' が見つかりません。06は変更していません。');

  var sh04 = s2RequireSheet_(ss, S2_SHEETS.SUMMARY);
  if (!findSummaryRowById_(sh04, customerId)) {
    throw new Error('【停止】04に顧客 ' + customerId + ' の行がありません。06は変更していません。');
  }

  var history = s2ReadHistory_(ss);
  for (var p = 0; p < group.propertyGroups.length; p++) {
    var pg = group.propertyGroups[p];
    var hit = s2FindHistory_(customerId, pg.representative, history, [], pg.propKey);
    if (!hit.hit) {
      throw new Error(
        '【停止】12に ' + customerId + ' × ' + pg.propName + ' の行がありません。06は変更していません。'
      );
    }
  }
}

/** ⑤ 06確定。書き込む直前に対象行を再読込し、想定外の変更を上書きしない */
function s2wCommit06Checked_(sheet, row, customerId) {
  var cur = sheet.getRange(row, 22, 1, 2).getValues()[0];
  var v = String(cur[0] === null || cur[0] === undefined ? '' : cur[0]).trim();
  var w = String(cur[1] === null || cur[1] === undefined ? '' : cur[1]).trim();

  if (v !== S2_STATUS.APPROVED) {
    throw new Error(
      '【停止】06行' + row + ' の取込状態が「' + S2_STATUS.APPROVED + '」ではありません（現在: ' + v + '）。\n' +
      '別の処理か人が変更した可能性があるため、上書きしません。'
    );
  }
  if (w !== '' && w !== customerId) {
    throw new Error(
      '【停止】06行' + row + ' の顧客IDが既に別の値です（現在: ' + w + ' / 今回: ' + customerId + '）。\n' +
      '上書きしません。'
    );
  }

  s2wCommit06_(sheet, row, customerId);
}

// ============================================================
// Phase B0：既存顧客の12初回移行
// ============================================================

/**
 * 既存B顧客（06が取込済）の物件履歴を12へ作る。
 * 01・04・06は一切変更しない。12にあるものは何もしない（冪等）。
 *
 * @param {string} expectedMigrationHash buildStepTwoMigrationSnapshot() で取得した値
 */
function s2wRunB0Engine_(expectedMigrationHash) {
  if (!expectedMigrationHash) {
    throw new Error(
      '【停止】expectedMigrationHash は必須です。\n' +
      'buildStepTwoMigrationSnapshot() を実行して取得してください。'
    );
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(S2B_LOCK_WAIT_MS)) {
    throw new Error('【停止】他の実行がロックを保持しています。書込みは行っていません。');
  }

  try {
    var ss = s2wAssertWritable_();
    var plan = buildStepTwoPlan_(ss, { includePending: false });
    var actual = s2ComputeMigrationHash_(plan.migrationPlans);

    if (actual !== expectedMigrationHash) {
      throw new Error(
        '【停止】migrationHash が一致しません。書込みは1件も行っていません。\n' +
        '  期待: ' + expectedMigrationHash + '\n  実際: ' + actual + '\n' +
        'buildStepTwoMigrationSnapshot() を再実行して確認してください。'
      );
    }

    s2wPreflightWrite_(ss, false);

    Logger.log('===== STEP2 Phase B0 既存顧客の12移行 =====');
    Logger.log('対象スプレッドシート : ' + S2_ENV.TARGET_SPREADSHEET_ID + '（検証用）');
    Logger.log('migrationHash        : ' + actual);
    Logger.log('対象イベント          : ' + plan.migrationPlans.targets);

    var sh = s2RequireSheet_(ss, S2_SHEETS.HISTORY);
    var created = 0, skipped = 0;

    for (var i = 0; i < plan.migrationPlans.rows.length; i++) {
      var r = plan.migrationPlans.rows[i];
      var ev = null;
      for (var e = 0; e < plan.events.length; e++) {
        if (plan.events[e].row === r.row) { ev = plan.events[e]; break; }
      }
      if (!ev) throw new Error('【停止】06行' + r.row + ' を再取得できません。');

      var history = s2ReadHistory_(ss);
      var hit = s2FindHistory_(r.customerId, ev, history, [], r.propKey);
      if (hit.hit) { skipped++; continue; }

      var row = s2FindFirstFree12Row_(sh);
      var cells = r.cells12;                      // migrationHashと同じターゲット値

      s2wAssertValidations_(sh, row, cells);
      s2wWriteNewRowCells_(sh, row, cells);
      created++;
      Logger.log('  12へ作成: ' + r.customerId + ' / ' + r.propName);
    }

    Logger.log('');
    Logger.log('  12作成 : ' + created + ' 行');
    Logger.log('  既存   : ' + skipped + ' 行（何もしていません）');
    Logger.log('  01/04/06 : 変更なし');

    return { created12: created, skipped: skipped, migrationHash: actual, wrote01: 0, wrote04: 0, wrote06: 0 };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================
// 部分書込みのcleanup（TEST専用・厳格な前提条件付き）
// ============================================================


// ============================================================
// 01の行位置リカバリ（TEST専用）
// ============================================================


/** 01の許可列を連続ブロックへまとめる（読み書き・消去で共通に使う） */
function s2wAllowRuns01_() {
  var cols = S2B_WRITE_ALLOWLIST[S2_SHEETS.CUSTOMER].columns.slice()
    .sort(function (a, b) { return a - b; });
  var runs = [];
  for (var i = 0; i < cols.length; i++) {
    if (runs.length && cols[i] === runs[runs.length - 1].end + 1) runs[runs.length - 1].end = cols[i];
    else runs.push({ start: cols[i], end: cols[i] });
  }
  return runs;
}

/** 1行分の許可列を { 列番号: 値 } で読み出す。数式列は読まない */
function s2wRead01AllowedCells_(sh, row) {
  var runs = s2wAllowRuns01_();
  var cells = {};
  for (var r = 0; r < runs.length; r++) {
    var run = runs[r];
    var vals = sh.getRange(row, run.start, 1, run.end - run.start + 1).getValues()[0];
    for (var c = run.start; c <= run.end; c++) {
      var v = vals[c - run.start];
      if (v === null || v === undefined || String(v) === '') continue;
      cells[c] = v;
    }
  }
  return cells;
}



/** 移動前後で値がずれた列を返す */


// ============================================================
// Apps Scriptエディタからの実行用ラッパ
// ============================================================


// ============================================================
// B1。TEST専用の実行ラッパー（2回押し承認）
// ============================================================

/**
 * B1の承認を保存しておくScriptPropertyのキーと有効期限。
 *
 * 1回目の実行は必ず何も書かず、計画とハッシュを出したうえでここへ記録する。
 * 2回目の実行で同じハッシュが再現できたときだけ書く。
 * 途中でシートが変われば再現しないので、承認は自動的に無効になる。
 */
var S2P_UNUSED_APPROVAL_KEY = 'S2B_B1_APPROVAL';
var S2B_B1_APPROVAL_TTL_MS = 30 * 60 * 1000;   // 30分

function s2wReadB1Approval_() {
  var raw = PropertiesService.getScriptProperties().getProperty(S2P_UNUSED_APPROVAL_KEY);
  if (!raw) return null;
  try {
    var o = JSON.parse(raw);
    if (!o || !o.inputHash || !o.planHash || !o.at) return null;
    return o;
  } catch (e) {
    return null;
  }
}

function s2wSaveB1Approval_(inputHash, planHash, now) {
  PropertiesService.getScriptProperties().setProperty(S2P_UNUSED_APPROVAL_KEY,
    JSON.stringify({ inputHash: inputHash, planHash: planHash, at: now }));
}

function s2wClearB1Approval_() {
  PropertiesService.getScriptProperties().deleteProperty(S2P_UNUSED_APPROVAL_KEY);
}



/** B1の計画を件数へまとめる（読み取りのみ） */
function s2wSummarizeB1_(plan) {
  var create01 = 0, create04 = 0, create12 = 0, needsReview = 0;
  var rows12 = [], kinds = {};

  for (var i = 0; i < plan.eventPlans.length; i++) {
    var p = plan.eventPlans[i];
    if (p.needsReview) needsReview++;
    if (String(p.plan01).indexOf('新規作成') === 0) create01++;
    if (p.plan04 === '作成') create04++;
    if (p.plan12 === '新規作成') {
      create12++;
      if (p.targetRow12 !== '' && p.targetRow12 !== null && p.targetRow12 !== undefined) {
        rows12.push(p.targetRow12);
      }
      kinds[p.kind12] = (kinds[p.kind12] || 0) + 1;
    }
  }
  rows12.sort(function (a, b) { return a - b; });

  var ks = [];
  var keys = Object.keys(kinds).sort();
  for (var k = 0; k < keys.length; k++) ks.push(keys[k] + '=' + kinds[keys[k]]);

  return {
    targets: plan.eventPlans.length,
    create01: create01,
    create04: create04,
    create12: create12,
    needsReview: needsReview,
    rows12: rows12,
    kindSummary: ks.join(' / ') || '(なし)'
  };
}


// ============================================================
// テスト用エクスポート（GAS実行時は module が未定義のため無視される）
// ============================================================
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    S2B_WRITE_ALLOWLIST: S2B_WRITE_ALLOWLIST,
    S2B_TIME_BUDGET_MS: S2B_TIME_BUDGET_MS,
    s2wRunB1Engine_: s2wRunB1Engine_,
    s2wRunB0Engine_: s2wRunB0Engine_,
    s2wAssertValidations_: s2wAssertValidations_,
    s2wCheckValidation_: s2wCheckValidation_,
    s2wCanonicalMedia_: s2wCanonicalMedia_,
    s2wAssertWritable_: s2wAssertWritable_,
    s2wAssertHashes_: s2wAssertHashes_,
    s2wAssertNoUnresolvedApproved_: s2wAssertNoUnresolvedApproved_,
    s2wPreflightWrite_: s2wPreflightWrite_,
    s2wWriteNewRowCells_: s2wWriteNewRowCells_,
    s2wCommit06_: s2wCommit06_,
    s2wCommit06Checked_: s2wCommit06Checked_
  };
}
