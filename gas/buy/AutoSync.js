/**
 * AutoSync.gs ― 買い反響の常設自動同期（本番専用・手書き）
 *
 * このファイルは build_prod.js の生成物ではない。StepTwoProd.gs と同じく手書きで、
 * 本番プロジェクトにだけ置く。
 *
 * 役割は1つだけ。
 *   新しい買い反響メールが届いたら、人が何も押さなくても
 *     Gmail → 06 → 顧客特定 → 01/04/12 → 06確定（取込済 + 顧客ID）
 *   まで進め、確実に特定できないものだけ「要確認」で止める。
 *
 * 過去データ移行用の入口（runProdB0Once / runProdB1Once / runProdMarkPendingOnce）と、
 * その工程ロック（S2P_ENABLE_B0 / S2P_ENABLE_B1 / S2P_ENABLE_MARK /
 * S2_ENABLE_WRITE / MI_ENABLE_WRITE）には一切触れない。すべて false のまま維持する。
 * 移行用ロックを常時 true にして運用する設計は採らない。
 *
 * 常設運用の解錠は、このファイルが持つ2つの値だけで決まる。
 *   S2A_ENABLE_AUTOSYNC   常設運用そのものの工程ロック（既定 true）
 *   S2A_AUTOSYNC_ACTIVE   runProdAutoSync() の実行中だけ true（finallyで必ず false へ戻す）
 *
 * 書込みへ到達するには、さらに次の全てが必要で、1つでも欠ければ1セルも書かない。
 *   ① 対象スプレッドシートIDが本番IDと完全一致
 *   ② S2_ENV.ALLOW_PRODUCTION === true
 *   ③ 対象スプレッドシートの timezone が Asia/Tokyo
 *   ④ ScriptLock を取得できること（取れなければ何もせず譲る）
 *   ⑤ 移行用ロックが1つも開いていないこと
 *
 * 途中で失敗しても、次の実行で続きから復旧する。
 *   06 は MessageID で冪等
 *   01 は電話/メール一致で既存を再利用（重複作成しない）
 *   04 は ensureSummaryRow_ が冪等
 *   12 は 顧客×物件キー で冪等
 *   06 の確定は W（顧客ID）→ V（取込済）の順。V=取込済 が完了マーカー
 */

'use strict';

// ============================================================
// 本番固定値
// ============================================================

/** このファイルが操作してよい唯一のスプレッドシート（独立したリテラルで持つ） */
var S2A_SPREADSHEET_ID = '1TFAfr5UqnW_xK0JtG-XvtAzpIveva4VJ6IU8Uunw_aY';

/** 対象スプレッドシートに要求する timezone */
var S2A_REQUIRED_TIMEZONE = 'Asia/Tokyo';

/**
 * 常設運用の工程ロック。
 *
 * 移行用の S2P_ENABLE_* / S2_ENABLE_WRITE / MI_ENABLE_WRITE とは完全に独立している。
 * 常設運用を止めたいときは、トリガーを消さずにこれを false にするだけでよい。
 */
var S2A_ENABLE_AUTOSYNC = true;

/**
 * runProdAutoSync() の実行中だけ true になる。
 * ソース上は常に false で、finally で必ず false へ戻す。
 *
 * MailIngest.gs の miAutoSyncActive_() と StepTwoWrite.gs の s2wAutoSyncActive_() は、
 * この値と S2A_ENABLE_AUTOSYNC の両方が true のときだけ解錠を認める。
 */
var S2A_AUTOSYNC_ACTIVE = false;

/** 時間主導トリガーの設定 */
var S2A_TRIGGER_HANDLER = 'runProdAutoSync';
// Gmailの1日あたりの呼び出し上限に対して余裕を持たせるため15分。
// 5分（1日288回）では2026/08/22に枠リセット後2時間半で上限へ到達した。
var S2A_TRIGGER_MINUTES = 15;

/**
 * ロック待ち。同時実行は待たずに譲る。
 * 定期トリガーなので、取れなければ次の回に回したほうが安全で速い。
 */
var S2A_LOCK_WAIT_MS = 5000;

/** 1回の実行の時間予算。GASの6分制限に対して余裕を取る */
var S2A_TOTAL_BUDGET_MS = 240000;

/** そのうちGmail取込に使ってよい上限。残りを01/04/12の展開に回す */
var S2A_INGEST_BUDGET_MS = 90000;

/** 次の顧客グループへ着手する前に残しておく時間 */
var S2A_EXPAND_RESERVE_MS = 30000;

/** 1回の実行で展開する顧客グループの上限（暴走防止） */
var S2A_MAX_GROUPS_PER_RUN = 40;

/** 直近の実行結果の保存先（運用の目視用。判定には使わない） */
var S2A_STATE_KEY = 'S2A_LAST_RUN';

/**
 * 取りこぼし回収を1回やり切ったかどうかの記録。
 *
 * 常設化した時点では、過去データ移行が終わった日から今日までの間に届いた
 * メールが06へ入っていない可能性がある。直近2日しか見ない通常運用のままだと
 * その分は永久に拾えないので、最初の1回だけ全期間を見る。
 *
 * やり切った（打ち切りなしで完走した）ときだけ 'done' を書く。
 * Gmailの日次上限などで落ちた回は書かないので、次の実行が自動で続きを拾う。
 */
// 媒体レジストリ（MEDIA_REGISTRY）を変えて新しいパターンを拾えるようにしたときは、
// このキーの末尾の版を上げる。過去分をもう一度全期間で見直させるため。
//   v2: 2026-08-22 ハウスドゥ「物件お問い合わせ」と SUUMO「仮予約」を追加
var S2A_BACKFILL_STATE_KEY = 'S2A_BACKFILL_DONE_v2';

/**
 * Gmailの1日あたりの上限に当たったあと、次にGmailを叩いてよくなる時刻（ミリ秒）。
 *
 * 上限に達したまま5分ごとに検索を投げ続けると、失敗した呼び出し自体が
 * 回数に乗り続けてカウンタが下がらず、いつまでも復旧しない。
 * 一度当たったらしばらくGmailに触らず、②③④だけを回して回復を待つ。
 */
var S2A_GMAIL_QUOTA_KEY = 'S2A_GMAIL_QUOTA_UNTIL';

/** Gmail上限に当たったあと、取込を見送る時間 */
var S2A_GMAIL_BACKOFF_MS = 26 * 60 * 60 * 1000;  // 26時間（日次上限の回復待ち）

/** 取りこぼし回収を最後に試みた時刻（ミリ秒） */
var S2A_BACKFILL_ATTEMPT_KEY = 'S2A_BACKFILL_LAST_ATTEMPT_v2';

/**
 * 取りこぼし回収を再試行する間隔。
 *
 * 全期間の検索はGmailの読み取り回数を大きく消費する。5分ごとに毎回やると
 * 日次上限を自分で焼き切ってしまい、いつまでも回収が終わらなくなる。
 * 失敗した回はしばらく通常運用（直近2日ぶん・軽い）に戻し、間隔をあけて試し直す。
 */
var S2A_BACKFILL_RETRY_MS = 2 * 60 * 60 * 1000;   // 2時間

// ============================================================
// 解錠判定
// ============================================================

/**
 * 常設自動同期が実行中で、かつ工程ロックが開いているか。
 *
 * MailIngest.gs / StepTwoWrite.gs はこの関数だけを見る。片方だけでは解錠しない。
 */
function s2aAutoSyncWriteActive_() {
  return S2A_ENABLE_AUTOSYNC === true && S2A_AUTOSYNC_ACTIVE === true;
}

function s2aAssertEnabled_() {
  if (S2A_ENABLE_AUTOSYNC !== true) {
    throw new Error(
      '【停止】S2A_ENABLE_AUTOSYNC が true ではありません。\n' +
      '  常設自動同期は停止中です。再開する場合だけ明示的に true にしてください。'
    );
  }
}

/**
 * 本番で動かしてよい状態かを確認する。
 * StepTwoProd.gs の s2pAssertProduction_ と同じ規約だが、IDは独立したリテラルで持つ。
 */
function s2aAssertProduction_() {
  if (S2_ENV.TARGET_SPREADSHEET_ID !== S2A_SPREADSHEET_ID) {
    throw new Error(
      '【停止】対象が本番スプレッドシートと一致しません。\n' +
      '現在: ' + S2_ENV.TARGET_SPREADSHEET_ID + '\n許可: ' + S2A_SPREADSHEET_ID
    );
  }
  if (S2_ENV.ALLOW_PRODUCTION !== true) {
    throw new Error('【停止】ALLOW_PRODUCTION が true ではありません。');
  }
  if (MI_ENV.TARGET_SPREADSHEET_ID !== S2A_SPREADSHEET_ID) {
    throw new Error(
      '【停止】MailIngest の対象が本番スプレッドシートと一致しません。\n' +
      '現在: ' + MI_ENV.TARGET_SPREADSHEET_ID + '\n許可: ' + S2A_SPREADSHEET_ID
    );
  }

  var ss = SpreadsheetApp.openById(S2A_SPREADSHEET_ID);
  if (ss.getId() !== S2A_SPREADSHEET_ID) {
    throw new Error('【停止】開いたスプレッドシートIDが一致しません。現在: ' + ss.getId());
  }

  var tz = ss.getSpreadsheetTimeZone();
  if (tz !== S2A_REQUIRED_TIMEZONE) {
    throw new Error(
      '【停止】対象スプレッドシートの timezone が ' + S2A_REQUIRED_TIMEZONE + ' ではありません。\n' +
      '  実際: ' + tz + '\n' +
      '  日時の正準化が ' + S2A_REQUIRED_TIMEZONE + ' 固定のため、書込みは行いません。'
    );
  }
  return ss;
}

/**
 * 移行用ロックが1つでも開いていないかを確認する。
 *
 * 常設運用と移行用の解錠が同時に成立している状態は想定していない。
 * 誰かが移行作業のためにロックを開けている最中に定期トリガーが走ると、
 * 想定していない組み合わせで書込みが起きうるため、その回は何もせず譲る。
 */
function s2aMigrationLocksOpen_() {
  var open = [];
  if (typeof S2P_ENABLE_MARK !== 'undefined' && S2P_ENABLE_MARK === true) open.push('S2P_ENABLE_MARK');
  if (typeof S2P_ENABLE_B0 !== 'undefined' && S2P_ENABLE_B0 === true) open.push('S2P_ENABLE_B0');
  if (typeof S2P_ENABLE_B1 !== 'undefined' && S2P_ENABLE_B1 === true) open.push('S2P_ENABLE_B1');
  if (typeof S2_ENABLE_WRITE !== 'undefined' && S2_ENABLE_WRITE === true) open.push('S2_ENABLE_WRITE');
  if (typeof MI_ENABLE_WRITE !== 'undefined' && MI_ENABLE_WRITE === true) open.push('MI_ENABLE_WRITE');
  return open;
}

// ============================================================
// 本番エントリポイント
// ============================================================

/**
 * 常設自動同期の本番入口。時間主導トリガーはこの関数を呼ぶ。引数は取らない。
 *
 * 直近（MI_RECENT_WINDOW = newer_than:2d）のメールだけを見る。
 * 配信遅延や実行失敗を吸収するため1日ではなく2日分を毎回見るが、
 * MessageIDで冪等なので同じメールが二重登録されることはない。
 */
function runProdAutoSync() {
  try { donetProbeOnce20261211(); } catch (e) { console.error('donetProbe: ' + e); }
  return s2aRun_({ mode: 'recent', label: '常設自動同期' });
}

/**
 * 取りこぼし回収。常設化の直前に1回だけ手で実行する。
 *
 * 検索範囲が MI_BACKFILL_DEFAULT_AFTER 以降の全期間になるだけで、
 * 解析・重複判定・展開はすべて runProdAutoSync() と同じ経路を通る。
 * 既存MessageIDはスキップし、新規分だけ登録する。
 */
function runProdAutoSyncBackfill() {
  // 手で押したときは待機を無視して必ず全期間を見る
  s2aRecordBackfillAttempt_(Date.now());
  return s2aRun_({ mode: 'backfill', label: '取りこぼし回収（バックフィル）' });
}

/**
 * 共通の実行本体。
 *
 * 各工程は独立して try/catch する。1つが落ちても残りは進め、
 * 最後にまとめて例外を投げる（トリガーの失敗通知を出すため）。
 * どの工程も冪等なので、次回の実行で続きから復旧する。
 */
function s2aRun_(cfg) {
  var startedAt = Date.now();

  var ss = s2aAssertProduction_();
  s2aAssertEnabled_();

  var openLocks = s2aMigrationLocksOpen_();
  if (openLocks.length) {
    Logger.log('ERROR: 移行用ロックが開いています（' + openLocks.join(', ') + '）。' +
      '常設自動同期は今回何もしません。');
    return { skipped: true, reason: 'migration-lock', openLocks: openLocks, wrote: false };
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(S2A_LOCK_WAIT_MS)) {
    Logger.log('他の実行がロックを保持しているため、今回は何もしません。');
    return { skipped: true, reason: 'lock', wrote: false };
  }

  // 取りこぼし回収がまだなら、通常運用の回でも1回だけ全期間を見る。
  // 人が別途ボタンを押さなくても、初回に過去分を拾い切る
  // Gmailの上限に当たっている間は、①をまるごと見送る。
  // ②③④はスプレッドシートだけなので通常どおり動かす
  var apiMode = typeof buyerApiEnabled_ === 'function' && buyerApiEnabled_();
  var blockExpansion = false;
  var gmailWait = apiMode ? buyerApiBackoffLeft_(startedAt) : s2aGmailBackoffLeft_(startedAt);

  var mode = cfg.mode;
  var catchUp = false;
  if (!apiMode && gmailWait <= 0 && mode === 'recent' && s2aBackfillPending_()) {
    var waited = s2aBackfillCooldownLeft_(startedAt);
    if (waited > 0) {
      Logger.log('取りこぼし回収は未完了ですが、前回の試行から ' +
        Math.round(waited / 60000) + ' 分の待機が残っています。今回は直近分だけを見ます。');
    } else {
      mode = 'backfill';
      catchUp = true;
      s2aRecordBackfillAttempt_(startedAt);
      Logger.log('取りこぼし回収が未完了のため、今回は全期間を見ます。');
    }
  }

  var deadline = startedAt + S2A_TOTAL_BUDGET_MS;
  var out = {
    mode: mode,
    catchUp: catchUp,
    skipped: false,
    ingest: { fetched: 0, accepted: 0, written: 0, skipped: 0, rejected: 0, truncated: false },
    mark: { pending: 0, approved: 0, review: 0, untouched: 0 },
    expand: {
      groupsDone: 0, groupsFailed: 0, conflicts: 0, stoppedByTime: false,
      created01: 0, created04: 0, created12: 0, committed06: 0, failures: []
    },
    nextDate: { candidates: 0, filled: 0, skipped: 0 },
    logs: { targets: 0, written: 0, existing: 0 },
    pref: { candidates: 0, applied: 0, skipped: 0 },
    staleTour: { candidates: 0, dated: 0, actioned: 0, memoed: 0 },
    opsView: null,
    verify: null,
    errors: []
  };

  Logger.log('===== ' + cfg.label + ' =====');
  Logger.log('対象スプレッドシート : ' + S2A_SPREADSHEET_ID);
  Logger.log('timezone             : ' + ss.getSpreadsheetTimeZone());
  Logger.log('S2A_ENABLE_AUTOSYNC  : ' + S2A_ENABLE_AUTOSYNC);
  Logger.log('移行用ロック          : すべて false（MARK/B0/B1/S2_ENABLE_WRITE/MI_ENABLE_WRITE）');
  Logger.log('');

  var before16 = s2aCount16_(ss);

  try {
    S2A_AUTOSYNC_ACTIVE = true;

    // ---- ① Gmail → 06 ----
    if (gmailWait > 0) {
      // 上限に当たった直後。Gmailには触らず、回数が戻るのを待つ。
      // 失敗として扱わない（②③④は正常に動くので、この回は完了させる）
      out.ingest.skippedByQuota = true;
      Logger.log('--- ① Gmail → 06 ---');
      Logger.log('  Gmailの1日あたりの上限に達しているため、今回は取込を見送ります' +
        '（あと ' + Math.ceil(gmailWait / 60000) + ' 分）。');
      Logger.log('  ②③④は通常どおり実行します。上限が戻り次第、自動で取込を再開します。');
    } else {
      try {
        out.ingest = s2aIngest_(mode, startedAt);

        // 打ち切りなしで完走したときだけ「回収済」を記録する。
        // 途中で切れた回は記録しないので、次の実行が自動で続きを拾う
        if (mode === 'backfill' && out.ingest.truncated !== true) {
          s2aMarkBackfillDone_();
          Logger.log('  取りこぼし回収を完了として記録しました。次回からは直近分だけを見ます。');
        }
      } catch (e) {
        if (apiMode && e && e.buyerBlockExpansion === true) blockExpansion = true;
        var msg = String(e && e.message || e);
        if (s2aIsGmailQuotaError_(msg)) {
          // 日次上限は想定内の一時停止として扱う。
          // 26時間はGmailへ再接続せず、スプレッドシート内の未処理分だけを進める。
          s2aSetGmailBackoff_(startedAt);
          out.ingest.skippedByQuota = true;
          out.ingest.quotaMessage = msg;
          Logger.log('WARN: 06取込を一時停止（Gmailの1日あたりの上限）: ' + msg);
          Logger.log('  以後 ' + Math.round(S2A_GMAIL_BACKOFF_MS / 60000) +
            ' 分は取込を見送り、②③④だけを回します。');
        } else {
          Logger.log('ERROR: 06取込で停止: ' + msg);
          out.errors.push({ stage: '06取込', message: msg });
        }
      }
    }

    if (apiMode) {
      try { buyerApiAssertExpansionSafe_(); }
      catch (e) {
        blockExpansion = true;
        out.errors.push({ stage: '原本安全確認', message: String(e && e.message || e) });
      }
    }
    // ---- ② 06の未処理を仕分ける（V列のみ） ----
    try {
      if (blockExpansion) throw new Error('原本の安全確認まで顧客反映を保留');
      out.mark = s2aMarkPending_(ss);
    } catch (e) {
      out.errors.push({ stage: '仕分け', message: String(e && e.message || e) });
      Logger.log('ERROR: 仕分けで停止: ' + (e && e.message));
    }

    // ---- ③ 承認済を 01/04/12 へ展開し、06を確定する ----
    try {
      if (blockExpansion) throw new Error('原本の安全確認まで顧客反映を保留');
      out.expand = s2aExpand_(ss, deadline);

      // グループ単位の失敗も実行全体の失敗として扱う。
      // ここで表に出さないと、トリガー実行が成功で終わって誰も気づけない。
      for (var f = 0; f < out.expand.failures.length; f++) {
        var fail = out.expand.failures[f];
        out.errors.push({
          stage: '展開',
          message: '06行[' + fail.rows.join(',') + '] ' +
            (fail.customerId ? '(' + fail.customerId + ') ' : '') + fail.message
        });
      }
    } catch (e) {
      out.errors.push({ stage: '展開', message: String(e && e.message || e) });
      Logger.log('ERROR: 展開で停止: ' + (e && e.message));
    }

    // ---- ⑤ 01の次回対応日を安全な範囲だけ補正する ----
    try {
      out.nextDate = s2aFillNextContactDates_(ss);
    } catch (e) {
      out.errors.push({ stage: '次回対応日', message: String(e && e.message || e) });
      Logger.log('ERROR: 次回対応日の補正で停止: ' + (e && e.message));
    }

    // ---- ⑧ 連絡希望（メール希望）を反映する ----
    try {
      out.pref = s2aApplyContactPreference_(ss);
    } catch (e) {
      out.errors.push({ stage: '連絡希望', message: String(e && e.message || e) });
      Logger.log('ERROR: 連絡希望の反映で停止: ' + (e && e.message));
    }

    // ---- ⑨ 過去日の内覧予定を確認対象にする ----
    try {
      out.staleTour = s2aFlagStaleTours_(ss);
    } catch (e) {
      out.errors.push({ stage: '内覧予定', message: String(e && e.message || e) });
      Logger.log('ERROR: 過去日の内覧予定で停止: ' + (e && e.message));
    }

    // ---- ⑥ 05_対応ログへ新規取込ログを残す ----
    try {
      out.logs = s2aEnsureIntakeLogs_(ss);
    } catch (e) {
      out.errors.push({ stage: '対応ログ', message: String(e && e.message || e) });
      Logger.log('ERROR: 対応ログで停止: ' + (e && e.message));
    }

    // ---- ⑦ 運用シートの表示を整える（表示だけ。判定ロジックは増やさない） ----
    try {
      out.opsView = s2aEnsureOpsView_(ss);
    } catch (e) {
      out.errors.push({ stage: '運用シート', message: String(e && e.message || e) });
      Logger.log('ERROR: 運用シートで停止: ' + (e && e.message));
    }
  } finally {
    S2A_AUTOSYNC_ACTIVE = false;
    lock.releaseLock();
  }

  // ---- ④ commit後の再読込検証（読み取りのみ） ----
  try {
    out.verify = s2aVerify_(ss, before16);
  } catch (e) {
    out.errors.push({ stage: '検証', message: String(e && e.message || e) });
    Logger.log('ERROR: 検証で停止: ' + (e && e.message));
  }

  out.elapsedMs = Date.now() - startedAt;
  s2aLogSummary_(out);
  if (apiMode) {
    try { buyerApiMonitor_(ss, out); }
    catch (e) { out.errors.push({ stage: '取込モニター', message: String(e && e.message || e) }); }
  }
  s2aSaveState_(out);

  if (out.errors.length) {
    var lines = [];
    for (var i = 0; i < out.errors.length; i++) {
      lines.push('  [' + out.errors[i].stage + '] ' + out.errors[i].message);
    }
    throw new Error(
      '【要確認】常設自動同期で ' + out.errors.length + ' 件の失敗がありました。\n' +
      lines.join('\n') + '\n' +
      '書き終えた分はそのまま残っています。次回の実行で続きから復旧します。'
    );
  }
  return out;
}

// ============================================================
// ① Gmail → 06
// ============================================================

/**
 * 既存MailIngestの媒体レジストリ・パーサ・除外ルールをそのまま使う。
 * 対象媒体は MEDIA_REGISTRY の定義がそのまま生きる
 * （LIFULL HOME'S メール/電話・SUUMO JDS/見学予約・HouseDo.com・ハウスドゥマイページ）。
 *
 * 書込みは appendTo06_ の1経路だけで、MessageIDで完全に冪等。
 * 06の既存23列のschemaには一切触れない。
 */
function s2aIngest_(mode, startedAt) {
  if (typeof buyerApiEnabled_ === 'function' && buyerApiEnabled_()) return buyerApiIngest_(mode, startedAt);
  var used = Date.now() - startedAt;
  var budget = Math.max(30000, S2A_INGEST_BUDGET_MS - used);

  var r;
  if (mode === 'backfill') {
    // 取りこぼし回収は件数上限を付けない。時間予算だけで区切る
    r = backfillBuyerMails(MI_BACKFILL_DEFAULT_AFTER, {
      dryRun: false,
      timeBudgetMs: Math.max(60000, S2A_TOTAL_BUDGET_MS - S2A_EXPAND_RESERVE_MS - used)
    });
  } else {
    r = ingestRecentBuyerMails({ dryRun: false, timeBudgetMs: budget });
  }

  Logger.log('--- ① Gmail → 06 ---');
  Logger.log('  展開message   : ' + r.fetched);
  Logger.log('  新規と判定     : ' + r.accepted);
  Logger.log('  06へ追加       : ' + r.written);
  Logger.log('  既存スキップ   : ' + r.skipped + '（MessageID重複）');
  Logger.log('  除外           : ' + r.rejected);
  Logger.log('  打ち切り        : ' + r.truncated);
  if (r.truncated) {
    Logger.log('  ※ 未取込のメールが残っています。次回の実行で続きを取り込みます。');
  }

  return {
    fetched: r.fetched, accepted: r.accepted, written: r.written,
    skipped: r.skipped, rejected: r.rejected, truncated: r.truncated === true
  };
}

// ============================================================
// ② 06の未処理を仕分ける（V列のみ）
// ============================================================

/**
 * 未処理行を「承認済」と「要確認」へ仕分ける。
 *
 * 判定は既存Plannerの結果をそのまま使う。判定ロジックは1行も変えない。
 *   電話/メールで既存顧客に一意に一致  → 承認済
 *   氏名+電話 などで新規顧客を作れる    → 承認済
 *   同一グループに別氏名が混じる        → 要確認
 *   複数の既存顧客候補が競合            → 要確認
 *   氏名もメールも無く電話も一致しない  → 要確認
 *
 * 書くのは V列（取込状態）だけ。W列（顧客ID）には触れない。
 * 要確認になった行の W は空欄のまま残る。
 */
function s2aMarkPending_(ss) {
  var plan = s2pBuildMarkPlan_(ss);
  var out = { pending: plan.items.length, approved: 0, review: 0, untouched: 0 };

  Logger.log('--- ② 06の仕分け（V列のみ）---');
  if (!plan.items.length) {
    Logger.log('  未処理           : 0 件');
    return out;
  }

  var sh06 = s2RequireSheet_(ss, S2_SHEETS.EVENTS);
  for (var i = 0; i < plan.items.length; i++) {
    var item = plan.items[i];

    // 書く直前に現在値を読む。人や他の処理が触った行は上書きしない
    var cur = String(sh06.getRange(item.row, S2_COL06.STATUS, 1, 1).getValues()[0][0] || '').trim();
    if (cur !== S2_STATUS.PENDING) { out.untouched++; continue; }

    sh06.getRange(item.row, S2_COL06.STATUS, 1, 1).setValues([[item.next]]);

    var after = String(sh06.getRange(item.row, S2_COL06.STATUS, 1, 1).getValues()[0][0] || '').trim();
    if (after !== item.next) {
      throw new Error('【停止】06行' + item.row + ' のV列を確定できませんでした（現在: ' + after + '）。');
    }

    if (item.next === S2_STATUS.APPROVED) out.approved++; else out.review++;
    Logger.log('  06行' + item.row + '  ' + item.next +
      '  ' + (item.name || '(氏名なし)') +
      ' / ' + (item.phone || '(電話なし)') +
      ' / ' + (item.email || '(メールなし)') +
      (item.reason ? '  ← ' + item.reason : ''));
  }

  Logger.log('  未処理           : ' + out.pending + ' 件');
  Logger.log('    → 承認済       : ' + out.approved + ' 件');
  Logger.log('    → 要確認       : ' + out.review + ' 件（W列は空欄のまま）');
  if (out.untouched) Logger.log('    → 変更なし     : ' + out.untouched + ' 件（直前に他が変更）');
  return out;
}

// ============================================================
// ③ 承認済を 01/04/12 へ展開し、06を確定する
// ============================================================

/**
 * 承認済イベントを顧客グループ単位で展開する。
 *
 * 中身は移行B1で完走した既存エンジン s2wProcessGroup_ をそのまま使う。
 *   ①01 → ②04 → ③12 → ④到達確認 → ⑤06確定
 * ①〜④が揃うまで06には一切触れないので、途中で落ちても壊れない。
 *
 * B1と違うのは3点だけ。
 *   ・2回押し承認を要求しない（planは実行直前にロック内で作る）
 *   ・1グループ落ちてもバッチ全体を止めず、次のグループへ進む
 *   ・グループを1つ処理するたびに計画を作り直す（12の書込み先行を実データで取り直す）
 */
function s2aExpand_(ss, deadline) {
  var out = {
    groupsDone: 0, groupsFailed: 0, conflicts: 0, stoppedByTime: false,
    created01: 0, created04: 0, created12: 0, committed06: 0, failures: []
  };

  Logger.log('--- ③ 01/04/12への展開 ---');

  // 解錠条件を明示的に通す。ここで落ちれば1セルも書かない
  s2wAssertWritable_();
  var pre = s2wPreflightWrite_(ss, true);

  var failed = {};
  var guard = 0;

  while (guard++ <= S2A_MAX_GROUPS_PER_RUN) {
    if (Date.now() > deadline - S2A_EXPAND_RESERVE_MS) {
      out.stoppedByTime = true;
      Logger.log('  時間予算に達したため、次のグループへ着手せず正常終了します。');
      break;
    }

    // グループを1つ処理するたびに作り直す。
    // 12のA列はARRAYFORMULAで行番号に依存するため、書込み先の行は毎回実データから取る
    var plan = buildStepTwoPlan_(ss, { includePending: false });

    var target = null;
    var conflicts = 0;
    for (var g = 0; g < plan.customerGroups.length; g++) {
      var grp = plan.customerGroups[g];

      // 承認済なのに顧客を特定できないグループ。人が承認した行の可能性があるので
      // 勝手に要確認へ書き換えず、記録だけ残して飛ばす
      if (grp.source === S2_SOURCE.UNRESOLVED || grp.source === S2_SOURCE.AMBIGUOUS) {
        conflicts++;
        continue;
      }
      if (failed[grp.groupKey]) continue;
      target = grp;
      break;
    }
    out.conflicts = conflicts;
    if (!target) break;

    // 直前に失敗したグループを飛ばした場合、計画時の12予定行は実際の空き行とずれる。
    // 実データから取り直してから渡す（ずれたまま書かないための検査はそのまま活かす）
    s2aRealign12Rows_(ss, target);

    try {
      var one = s2wProcessGroup_(ss, plan, target, pre.master);
      out.created01 += one.created01;
      out.created04 += one.created04;
      out.created12 += one.created12;
      out.committed06 += one.committed06;
      out.groupsDone++;
    } catch (e) {
      failed[target.groupKey] = true;
      out.groupsFailed++;
      out.failures.push({
        groupKey: target.groupKey,
        customerId: target.customerId,
        rows: target.eventRows,
        message: String(e && e.message || e)
      });
      Logger.log('ERROR: グループ ' + target.groupKey + ' の展開に失敗しました。' +
        '06行=[' + target.eventRows.join(',') + '] : ' + (e && e.message));
      Logger.log('  このグループは承認済のまま残ります。次回の実行で再試行します。');
    }
  }

  if (guard > S2A_MAX_GROUPS_PER_RUN) {
    Logger.log('  1回の上限 ' + S2A_MAX_GROUPS_PER_RUN + ' グループに達しました。残りは次回の実行で処理します。');
  }

  Logger.log('  展開したグループ : ' + out.groupsDone);
  Logger.log('  失敗したグループ : ' + out.groupsFailed);
  if (out.conflicts) {
    Logger.log('ERROR: 承認済だが顧客を特定できないグループが ' + out.conflicts + ' 件あります。' +
      '自動では書き換えません。06のV列を人が「要確認」へ直してください。');
  }
  Logger.log('  特定できず据置き : ' + out.conflicts + '（承認済のまま。人が要確認へ）');
  Logger.log('  01作成           : ' + out.created01);
  Logger.log('  04作成           : ' + out.created04);
  Logger.log('  12作成           : ' + out.created12);
  Logger.log('  06確定           : ' + out.committed06);
  return out;
}

/**
 * 12へ新規作成する予定の行を、実データの空き行で取り直す。
 *
 * 計画は「承認済グループを先頭から順に処理する」前提で空き行を配っている。
 * 失敗したグループを飛ばすと配り方がずれるため、これから処理するグループの分だけ
 * その場で取り直す。取り直したうえで、s2wEnsure12_ 側の
 * 「計画行と実際の空き行が一致すること」という検査はそのまま活かす。
 */
function s2aRealign12Rows_(ss, group) {
  var need = [];
  for (var i = 0; i < group.propertyGroups.length; i++) {
    var pg = group.propertyGroups[i];
    if (pg.targetRow12 !== undefined && pg.targetRow12 !== null && pg.targetRow12 !== '') need.push(pg);
  }
  if (!need.length) return;

  var sh12 = s2RequireSheet_(ss, S2_SHEETS.HISTORY);
  var rows = s2PlanFree12Rows_(sh12, need.length);
  if (rows.length < need.length) {
    throw new Error('【停止】12の空き行が足りません（必要 ' + need.length + ' / 取得 ' + rows.length + '）。');
  }
  for (var k = 0; k < need.length; k++) need[k].targetRow12 = rows[k];
}

// ============================================================
// ④ commit後の再読込検証（読み取りのみ）
// ============================================================

/**
 * 書込みが終わった状態を、もう一度実データから読み直して検査する。
 * 1セルも書かない。異常があれば例外にする（呼び出し側が失敗として記録する）。
 */
function s2aVerify_(ss, before16) {
  var issues = [];

  // ---- 06 ----
  var events = s2ReadEvents_(ss);
  var counts = { 未処理: 0, 承認済: 0, 取込済: 0, 要確認: 0, その他: 0 };
  var seenMsg = {}, dupMsg = [], doneNoId = [], reviewWithId = [], numericText = [];

  for (var i = 0; i < events.length; i++) {
    var e = events[i];
    if (counts[e.status] === undefined) counts['その他']++; else counts[e.status]++;

    if (seenMsg[e.messageId]) dupMsg.push('行' + e.row + ' ' + e.messageId);
    else seenMsg[e.messageId] = true;

    if (e.status === S2_STATUS.DONE && e.customerId === '') doneNoId.push('行' + e.row);
    if (e.status === S2_STATUS.NEEDS_REVIEW && e.customerId !== '') {
      reviewWithId.push('行' + e.row + ' ' + e.customerId);
    }

    // 先頭0が落ちていないこと。D（問合せ番号）とF（電話番号）は必ず文字列で保持する
    var d = e.raw[S2_COL06.INQUIRY_NO - 1];
    var f = e.raw[S2_COL06.PHONE - 1];
    if (typeof d === 'number') numericText.push('行' + e.row + ' D=' + d);
    if (typeof f === 'number') numericText.push('行' + e.row + ' F=' + f);
  }

  if (dupMsg.length) issues.push('06にMessageIDの重複: ' + dupMsg.slice(0, 10).join(' / '));
  if (doneNoId.length) issues.push('06に「取込済なのに顧客ID空欄」: ' + doneNoId.slice(0, 10).join(' / '));
  if (reviewWithId.length) issues.push('06に「要確認なのに顧客IDあり」: ' + reviewWithId.slice(0, 10).join(' / '));
  if (numericText.length) issues.push('06のD/F列が数値化しています（先頭0が落ちます）: ' + numericText.slice(0, 10).join(' / '));

  // ---- 01 ----
  var read = s2ReadCustomers_(ss);
  var byId = {}, dupId = [];
  for (var c = 0; c < read.customers.length; c++) {
    var cu = read.customers[c];
    if (cu.source !== '01') continue;
    if (byId[cu.customerId]) dupId.push(cu.customerId); else byId[cu.customerId] = true;
  }
  if (dupId.length) issues.push('01に顧客IDの重複: ' + dupId.slice(0, 10).join(' / '));

  // ---- 12 ----
  var history = s2ReadHistory_(ss);
  var seenProp = {}, dupProp = [];
  for (var h = 0; h < history.length; h++) {
    var row = history[h];
    var key = row.customerId + '|' +
      (row.propUrl ? ('u:' + row.propUrl)
        : ('n:' + normalizePropertyName_(row.propName) + '|' + normalizeAddress_(row.address)));
    if (seenProp[key]) dupProp.push('行' + row.row + ' ' + row.customerId);
    else seenProp[key] = true;
  }
  if (dupProp.length) issues.push('12に顧客×物件の重複: ' + dupProp.slice(0, 10).join(' / '));

  // ---- 16は自動生成しない ----
  var after16 = s2aCount16_(ss);
  if (before16 !== null && after16 !== null && after16 !== before16) {
    issues.push('16_顧客別回答DB の行数が変わりました（' + before16 + ' → ' + after16 +
      '）。メール取込では16を生成しません。');
  }

  // ---- 移行用ロック ----
  var openLocks = s2aMigrationLocksOpen_();
  if (openLocks.length) issues.push('移行用ロックが開いています: ' + openLocks.join(', '));

  Logger.log('--- ④ 再読込検証（読み取りのみ）---');
  Logger.log('  06 件数          : ' + JSON.stringify(counts));
  Logger.log('  MessageID重複    : ' + dupMsg.length);
  Logger.log('  取込済でW空欄    : ' + doneNoId.length);
  Logger.log('  01 顧客数        : ' + Object.keys(byId).length);
  Logger.log('  12 履歴行        : ' + history.length + '（重複 ' + dupProp.length + '）');
  Logger.log('  16 行数          : ' + (after16 === null ? '(シートなし)' : after16) +
    (before16 === after16 ? '（変化なし）' : '（変化あり）'));
  for (var q = 0; q < issues.length; q++) Logger.log('  NG: ' + issues[q]);
  if (!issues.length) Logger.log('  検証NG           : 0 件');

  var summary = {
    events: counts,
    duplicateMessageIds: dupMsg.length,
    doneWithoutCustomerId: doneNoId.length,
    customers01: Object.keys(byId).length,
    history12: history.length,
    duplicateHistory: dupProp.length,
    rows16Before: before16,
    rows16After: after16,
    issues: issues
  };

  if (issues.length) {
    throw new Error('【要確認】commit後の検証で ' + issues.length + ' 件の異常があります。\n  ' +
      issues.join('\n  '));
  }
  return summary;
}

/** Gmailの1日あたりの上限に当たったことを示すメッセージか */
function s2aIsGmailQuotaError_(message) {
  var m = String(message || '');
  return /too many times for one day/i.test(m) ||
    /Service invoked too many times/i.test(m) ||
    /サービスの呼び出し回数/.test(m);
}

/** Gmailを次に叩いてよくなるまで、あと何ミリ秒あるか。0以下なら今すぐ叩いてよい */
function s2aGmailBackoffLeft_(now) {
  var raw = PropertiesService.getScriptProperties().getProperty(S2A_GMAIL_QUOTA_KEY);
  if (!raw) return 0;
  var until = Number(raw);
  if (!until || isNaN(until)) return 0;
  return until - now;
}

/** Gmail上限に当たったので、しばらく取込を見送る */
function s2aSetGmailBackoff_(now) {
  PropertiesService.getScriptProperties()
    .setProperty(S2A_GMAIL_QUOTA_KEY, String(now + S2A_GMAIL_BACKOFF_MS));
}

/** Gmailの見送りを手動で解除する */
function clearProdAutoSyncGmailBackoff() {
  PropertiesService.getScriptProperties().deleteProperty(S2A_GMAIL_QUOTA_KEY);
  Logger.log('Gmail取込の見送りを解除しました。次の runProdAutoSync() から取込を再開します。');
  return { cleared: true };
}

/**
 * 取りこぼし回収の再試行まで、あと何ミリ秒待つ必要があるか。
 * 0以下なら今すぐ試してよい。
 */
function s2aBackfillCooldownLeft_(now) {
  var raw = PropertiesService.getScriptProperties().getProperty(S2A_BACKFILL_ATTEMPT_KEY);
  if (!raw) return 0;
  var last = Number(raw);
  if (!last || isNaN(last)) return 0;
  return (last + S2A_BACKFILL_RETRY_MS) - now;
}

/** 取りこぼし回収を試みたことを記録する（成否によらず） */
function s2aRecordBackfillAttempt_(now) {
  PropertiesService.getScriptProperties().setProperty(S2A_BACKFILL_ATTEMPT_KEY, String(now));
}

/** 取りこぼし回収がまだ済んでいないか */
function s2aBackfillPending_() {
  return PropertiesService.getScriptProperties()
    .getProperty(S2A_BACKFILL_STATE_KEY) !== 'done';
}

/** 取りこぼし回収をやり切ったことを記録する */
function s2aMarkBackfillDone_() {
  PropertiesService.getScriptProperties().setProperty(S2A_BACKFILL_STATE_KEY, 'done');
}

/**
 * 取りこぼし回収の記録を消し、次の実行でもう一度全期間を見させる。
 * 既存データはMessageIDで冪等なので、二重登録は起きない。
 */
function resetProdAutoSyncBackfill() {
  PropertiesService.getScriptProperties().deleteProperty(S2A_BACKFILL_STATE_KEY);
  PropertiesService.getScriptProperties().deleteProperty(S2A_BACKFILL_ATTEMPT_KEY);
  Logger.log('取りこぼし回収の記録を消しました。次の runProdAutoSync() が全期間を見ます。');
  return { reset: true };
}

/** 16_顧客別回答DB の行数。シートが無ければ null（自動作成はしない） */
function s2aCount16_(ss) {
  var sh = ss.getSheetByName('16_顧客別回答DB');
  if (!sh) return null;
  return sh.getLastRow();
}

// ============================================================
// ログと状態
// ============================================================

function s2aLogSummary_(out) {
  Logger.log('');
  Logger.log('--- 実行結果 ---');
  Logger.log('  06へ追加         : ' + out.ingest.written);
  Logger.log('  仕分け 承認済     : ' + out.mark.approved);
  Logger.log('  仕分け 要確認     : ' + out.mark.review);
  Logger.log('  01作成           : ' + out.expand.created01);
  Logger.log('  04作成           : ' + out.expand.created04);
  Logger.log('  12作成           : ' + out.expand.created12);
  Logger.log('  06確定           : ' + out.expand.committed06);
  Logger.log('  次回対応日補正   : ' + out.nextDate.filled);
  Logger.log('  05ログ追記       : ' + out.logs.written);
  Logger.log('  メール希望反映   : ' + out.pref.applied);
  Logger.log('  過去日内覧予定   : ' + out.staleTour.candidates);
  Logger.log('  失敗             : ' + out.errors.length);
  Logger.log('  所要             : ' + out.elapsedMs + 'ms');
}

/** 直近の実行結果を残す。運用の目視用で、判定には一切使わない */
function s2aSaveState_(out) {
  try {
    PropertiesService.getScriptProperties().setProperty(S2A_STATE_KEY, JSON.stringify({
      at: Utilities.formatDate(new Date(), S2A_REQUIRED_TIMEZONE, 'yyyy/MM/dd HH:mm:ss'),
      mode: out.mode,
      catchUp: out.catchUp === true,
      written06: out.ingest.written,
      approved: out.mark.approved,
      review: out.mark.review,
      created01: out.expand.created01,
      created04: out.expand.created04,
      created12: out.expand.created12,
      committed06: out.expand.committed06,
      errors: out.errors.length,
      elapsedMs: out.elapsedMs
    }));
  } catch (e) {
    Logger.log('（直近実行の記録に失敗しました: ' + (e && e.message) + '）');
  }
}

// ============================================================
// トリガー
// ============================================================

/**
 * S2A_TRIGGER_MINUTES おきの時間主導トリガーを設定する。
 *
 * 既存のトリガーは1つも削除しない。runProdAutoSync のトリガーが既にあれば何もしない。
 * 同時実行は runProdAutoSync 側の ScriptLock が防ぐ。
 */
function installProdAutoSyncTrigger() {
  s2aAssertProduction_();

  var all = ScriptApp.getProjectTriggers();
  Logger.log('===== トリガー設定 =====');
  Logger.log('既存トリガー : ' + all.length + ' 件');
  for (var i = 0; i < all.length; i++) {
    Logger.log('  ' + all[i].getHandlerFunction() + ' / ' + all[i].getEventType() +
      ' / uid=' + all[i].getUniqueId());
  }

  var already = 0;
  for (var k = 0; k < all.length; k++) {
    if (all[k].getHandlerFunction() === S2A_TRIGGER_HANDLER) already++;
  }
  if (already) {
    Logger.log('');
    Logger.log(S2A_TRIGGER_HANDLER + ' のトリガーは既に ' + already + ' 件あります。追加しません。');
    return { created: false, existing: already, total: all.length };
  }

  ScriptApp.newTrigger(S2A_TRIGGER_HANDLER)
    .timeBased()
    .everyMinutes(S2A_TRIGGER_MINUTES)
    .create();

  var after = ScriptApp.getProjectTriggers();
  var found = 0;
  for (var m = 0; m < after.length; m++) {
    if (after[m].getHandlerFunction() === S2A_TRIGGER_HANDLER) found++;
  }
  if (found !== 1) {
    throw new Error('【停止】トリガーの設定を確認できません（' + S2A_TRIGGER_HANDLER + ' が ' + found + ' 件）。');
  }

  Logger.log('');
  Logger.log(S2A_TRIGGER_HANDLER + ' を ' + S2A_TRIGGER_MINUTES + '分おきで設定しました。');
  Logger.log('既存の ' + all.length + ' 件は1つも削除していません。');
  return { created: true, existing: 0, total: after.length };
}

/** トリガーの一覧。読み取りのみ */
function listProdTriggers() {
  var all = ScriptApp.getProjectTriggers();
  Logger.log('===== 本番トリガー一覧 =====');
  Logger.log('件数 : ' + all.length);
  var out = [];
  for (var i = 0; i < all.length; i++) {
    var t = all[i];
    var row = {
      handler: t.getHandlerFunction(),
      eventType: String(t.getEventType()),
      uid: t.getUniqueId()
    };
    out.push(row);
    Logger.log('  ' + row.handler + ' / ' + row.eventType + ' / uid=' + row.uid);
  }
  return out;
}

/**
 * 常設自動同期のトリガーだけを外す。他のトリガーには一切触れない。
 */
function removeProdAutoSyncTrigger() {
  var all = ScriptApp.getProjectTriggers();
  var removed = 0;
  for (var i = 0; i < all.length; i++) {
    if (all[i].getHandlerFunction() !== S2A_TRIGGER_HANDLER) continue;
    ScriptApp.deleteTrigger(all[i]);
    removed++;
  }
  Logger.log(S2A_TRIGGER_HANDLER + ' のトリガーを ' + removed + ' 件外しました。他は触れていません。');
  return { removed: removed };
}

// ============================================================
// 読み取り専用の確認入口
// ============================================================

/**
 * 常設自動同期の状態をまとめて出す。1セルも書かない。
 */
function checkProdAutoSyncReadiness() {
  var ss = s2aAssertProduction_();

  Logger.log('===== 常設自動同期 事前確認（読み取りのみ）=====');
  Logger.log('対象スプレッドシート : ' + ss.getId());
  Logger.log('timezone             : ' + ss.getSpreadsheetTimeZone());
  Logger.log('ALLOW_PRODUCTION     : ' + S2_ENV.ALLOW_PRODUCTION);
  Logger.log('S2A_ENABLE_AUTOSYNC  : ' + S2A_ENABLE_AUTOSYNC);
  Logger.log('S2A_AUTOSYNC_ACTIVE  : ' + S2A_AUTOSYNC_ACTIVE + '（実行中だけ true）');
  Logger.log('');
  Logger.log('--- 移行用ロック（すべて false であること）---');
  Logger.log('  S2P_ENABLE_MARK    : ' + S2P_ENABLE_MARK);
  Logger.log('  S2P_ENABLE_B0      : ' + S2P_ENABLE_B0);
  Logger.log('  S2P_ENABLE_B1      : ' + S2P_ENABLE_B1);
  Logger.log('  S2_ENABLE_WRITE    : ' + S2_ENABLE_WRITE);
  Logger.log('  MI_ENABLE_WRITE    : ' + MI_ENABLE_WRITE);
  var openLocks = s2aMigrationLocksOpen_();
  Logger.log('  開いているロック    : ' + (openLocks.length ? openLocks.join(', ') : 'なし'));
  Logger.log('');

  var triggers = listProdTriggers();
  var mine = 0;
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].handler === S2A_TRIGGER_HANDLER) mine++;
  }
  Logger.log('  ' + S2A_TRIGGER_HANDLER + ' のトリガー : ' + mine + ' 件');
  Logger.log('');

  var events = s2ReadEvents_(ss);
  var counts = { 未処理: 0, 承認済: 0, 取込済: 0, 要確認: 0, その他: 0 };
  for (var k = 0; k < events.length; k++) {
    if (counts[events[k].status] === undefined) counts['その他']++; else counts[events[k].status]++;
  }
  Logger.log('  06 件数            : ' + JSON.stringify(counts));

  var last = PropertiesService.getScriptProperties().getProperty(S2A_STATE_KEY);
  Logger.log('  直近の実行          : ' + (last || '(記録なし)'));
  var gw = s2aGmailBackoffLeft_(Date.now());
  Logger.log('  Gmail取込        : ' + (gw > 0
    ? '見送り中（あと ' + Math.ceil(gw / 60000) + ' 分。1日あたりの上限に当たりました）'
    : '通常'));
  if (s2aBackfillPending_()) {
    var left = s2aBackfillCooldownLeft_(Date.now());
    Logger.log('  取りこぼし回収      : 未完了' +
      (left > 0 ? '（あと ' + Math.round(left / 60000) + ' 分待機）' : '（次回に全期間を見ます）'));
  } else {
    Logger.log('  取りこぼし回収      : 完了');
  }
  Logger.log('');
  Logger.log('※ 読み取りのみ。書込みは1件も行っていません。');

  return {
    timeZone: ss.getSpreadsheetTimeZone(),
    enabled: S2A_ENABLE_AUTOSYNC,
    openMigrationLocks: openLocks,
    triggers: triggers,
    autoSyncTriggers: mine,
    events: counts,
    lastRun: last ? JSON.parse(last) : null,
    backfillPending: s2aBackfillPending_(),
    gmailBackoffMinutes: Math.max(0, Math.ceil(s2aGmailBackoffLeft_(Date.now()) / 60000))
  };
}


// ============================================================
// 運用シート（00 / 02 / 05 / 08 / 10）
// ============================================================

/** 営業時間。既存運用に合わせて 9:00〜18:00 / 水曜定休 */
var S2A_OPEN_HOUR = 9;
var S2A_CLOSE_HOUR = 18;

/** 定休日の曜日（0=日 … 3=水 … 6=土） */
var S2A_CLOSED_WEEKDAY = 3;

/** 新規反響の初動内容。01と05で同じ文言を使う */
var S2A_FIRST_ACTION = '初回架電→不通時SMS・メール';

/** 運用シート名 */
var S2A_SHEET_DASHBOARD = '00_操作盤';
var S2A_SHEET_TODAY = '02_本日対応リスト';
var S2A_SHEET_LOG = '05_対応ログ';
var S2A_SHEET_SPEC = '08_GAS実装仕様';
var S2A_SHEET_AUDIT = '10_取込候補監査';

/** 05_対応ログ の列（1始まり） */
var S2A_COL05 = Object.freeze({
  AT: 1, OWNER: 2, CUSTOMER_ID: 3, CUSTOMER_NAME: 4, PHONE: 5, PROP_NAME: 6,
  ACTION: 7, RESULT: 8, MAIL: 9, MEMO: 10, NEXT_DATE: 11, NEXT_ACTION: 12
});

/** 05へ残す新規取込ログの固定文言。冪等判定のキーにも使う */
var S2A_LOG_ACTION = '新規反響取込';
var S2A_LOG_RESULT = 'Gmail取込';
var S2A_LOG_OWNER = 'システム';

/** 1回の実行で書く05ログの上限（暴走防止） */
var S2A_MAX_LOGS_PER_RUN = 60;

/** 1回の実行で補正する01の次回対応日の上限 */
var S2A_MAX_NEXTDATE_PER_RUN = 60;

// ------------------------------------------------------------
// 営業日計算
// ------------------------------------------------------------

/**
 * 受信日時から「次に店が開いている営業日」を求める。
 *
 *   営業時間内に受信            → 受付日そのもの
 *   営業開始前に受信（同じ営業日）→ 受付日（その日の9時に開くので当日対応）
 *   営業終了後・定休日に受信     → 次の営業日
 *
 * 日付は Asia/Tokyo 固定の正準形から取り出す。実行環境のtimezoneに依存させない。
 * 戻り値は時刻を持たない日付（00:00）。01のX列（次回対応日）へそのまま入れる。
 */
function s2aNextContactDate_(receivedAt) {
  if (receivedAt === null || receivedAt === undefined || receivedAt === '') return null;

  var iso;
  try {
    iso = s2CanonicalDateTime_(receivedAt);          // YYYY-MM-DDTHH:MM:SS（Asia/Tokyo）
  } catch (e) {
    return null;
  }
  if (!iso || iso.length < 19) return null;

  var y = Number(iso.substring(0, 4));
  var m = Number(iso.substring(5, 7));
  var d = Number(iso.substring(8, 10));
  var hh = Number(iso.substring(11, 13));
  if (!y || !m || !d) return null;

  // 営業終了後に届いたら翌日以降へ送る。開店前は当日のうちに対応できる
  if (hh >= S2A_CLOSE_HOUR) {
    var next = s2aAddDays_(y, m, d, 1);
    y = next.y; m = next.m; d = next.d;
  }

  // 定休日に当たっている間は翌日へ送り続ける
  var guard = 0;
  while (s2aWeekday_(y, m, d) === S2A_CLOSED_WEEKDAY && guard++ < 14) {
    var skip = s2aAddDays_(y, m, d, 1);
    y = skip.y; m = skip.m; d = skip.d;
  }

  return new Date(y, m - 1, d);
}

/** 曜日（0=日）。UTCで計算するので実行環境のtimezoneに影響されない */
function s2aWeekday_(y, m, d) {
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** 日付にn日足す。月末・年末をまたいでも正しく繰り上がる */
function s2aAddDays_(y, m, d, n) {
  var t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() + n);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/** 列番号を列記号へ。v11の同名関数には依存しない */
function s2aColLetter_(num) {
  var out = '';
  var n = Number(num);
  while (n > 0) {
    var r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** 見出し行を内容で探す。行番号を決め打ちしない */
function s2aFindHeaderRow_(sheet, names, maxScan) {
  var last = Math.min(sheet.getLastRow(), maxScan || 30);
  if (last < 1) return 0;
  var width = Math.min(sheet.getLastColumn(), 40);
  if (width < 1) return 0;

  var values = sheet.getRange(1, 1, last, width).getValues();
  for (var r = 0; r < values.length; r++) {
    var row = values[r].map(function (v) { return String(v === null || v === undefined ? '' : v).trim(); });
    var ok = true;
    for (var n = 0; n < names.length; n++) {
      if (row.indexOf(names[n]) === -1) { ok = false; break; }
    }
    if (ok) return r + 1;
  }
  return 0;
}

// ------------------------------------------------------------
// ⑤ 01の次回対応日を安全な範囲だけ補正する
// ------------------------------------------------------------

/**
 * 過去に取り込んだ新規反響で、次回対応日が空欄のまま止まっているものを埋める。
 *
 * 全件書き換えはしない。次の3つを同時に満たす行だけが対象。
 *   ・次回対応日（X列）が空欄
 *   ・営業ステージ（T列）が「新規反響」
 *   ・対応状態（U列）が「未対応」または「要確認」
 *
 * 人が触った行（ステージが進んでいる／既に次回日が入っている）には一切触れない。
 * 埋めたあとは空欄でなくなるので、次回以降の実行では自動的に対象から外れる。
 */
function s2aFillNextContactDates_(ss) {
  var out = { candidates: 0, filled: 0, skipped: 0 };
  var sh = s2RequireSheet_(ss, S2_SHEETS.CUSTOMER);

  var header = s2FindHeaderRow_(sh, ['顧客ID', '氏名', '電話番号', 'メールアドレス']);
  if (!header) throw new Error('【停止】01の見出し行が見つかりません。');

  var first = header.row + 1;
  var lastRow = s2FindFirstFree01Row_(sh, header.row) - 1;
  if (lastRow < first) return out;

  var n = lastRow - first + 1;
  var values = sh.getRange(first, 1, n, S2_COL01.REQUIRED_MISSING).getValues();

  Logger.log('--- ⑤ 01の次回対応日を補正 ---');

  for (var i = 0; i < values.length && out.filled < S2A_MAX_NEXTDATE_PER_RUN; i++) {
    var row = values[i];
    var id = String(row[S2_COL01.CUSTOMER_ID - 1] || '').trim();
    if (!/^B\d{6}$/.test(id)) continue;

    var nextDate = row[S2_COL01.NEXT_DATE - 1];
    var stage = String(row[S2_COL01.STAGE - 1] || '').trim();
    var state = String(row[S2_COL01.DEAL_STATE - 1] || '').trim();

    if (String(nextDate === null || nextDate === undefined ? '' : nextDate).trim() !== '') continue;
    if (stage !== '新規反響') continue;
    if (state !== '未対応' && state !== '要確認') continue;

    out.candidates++;

    var computed = s2aNextContactDate_(row[S2_COL01.RECEIVED - 1]);
    if (!computed) { out.skipped++; continue; }

    var rowNo = first + i;

    // 書く直前にもう一度読み、空欄のままであることを確かめる
    var cur = sh.getRange(rowNo, S2_COL01.NEXT_DATE, 1, 1).getValues()[0][0];
    if (String(cur === null || cur === undefined ? '' : cur).trim() !== '') { out.skipped++; continue; }

    sh.getRange(rowNo, S2_COL01.NEXT_DATE, 1, 1).setValues([[computed]]);

    var after = sh.getRange(rowNo, S2_COL01.NEXT_DATE, 1, 1).getValues()[0][0];
    if (String(after === null || after === undefined ? '' : after).trim() === '') {
      throw new Error('【停止】01行' + rowNo + ' の次回対応日を確定できませんでした。');
    }

    // 次回対応内容が空欄なら初動の文言も入れる。入っていれば触らない
    var action = sh.getRange(rowNo, S2_COL01.NEXT_ACTION, 1, 1).getValues()[0][0];
    if (String(action === null || action === undefined ? '' : action).trim() === '') {
      sh.getRange(rowNo, S2_COL01.NEXT_ACTION, 1, 1).setValues([[S2A_FIRST_ACTION]]);
    }

    out.filled++;
    Logger.log('  ' + id + ' → ' + Utilities.formatDate(computed, S2A_REQUIRED_TIMEZONE, 'yyyy/MM/dd'));
  }

  Logger.log('  対象           : ' + out.candidates + ' 件');
  Logger.log('  補正           : ' + out.filled + ' 件');
  if (out.skipped) Logger.log('  見送り         : ' + out.skipped + ' 件（受付日時が読めない等）');
  return out;
}

// ------------------------------------------------------------
// ⑥ 05_対応ログへ新規取込ログを残す
// ------------------------------------------------------------

/**
 * 06で取込済になっている顧客に対して、05へ「新規反響取込」を1件だけ残す。
 *
 * 冪等の判定は2本立て。
 *   ・同じ顧客IDで アクション=新規反響取込 の行が既にある → 書かない
 *   ・メモ欄に同じMessageIDが記録済み                     → 書かない
 * 05にはMessageID列が無く、列追加はしない方針なので、
 * MessageIDはメモ欄へ「MessageID:xxxx」の形で残して突合できるようにする。
 *
 * 顧客が複数回問い合わせている場合は、いちばん古い受信日時の1件だけを初回として残す。
 */
function s2aEnsureIntakeLogs_(ss) {
  var out = { targets: 0, written: 0, existing: 0, repaired: 0 };

  var sh = ss.getSheetByName(S2A_SHEET_LOG);
  if (!sh) {
    Logger.log('--- ⑥ 05_対応ログ ---');
    Logger.log('  05_対応ログ が無いため記録しません（シートは自動作成しません）。');
    return out;
  }

  var header = s2aFindHeaderRow_(sh, ['日時', '顧客ID', 'アクション', '結果']);
  if (!header) {
    Logger.log('--- ⑥ 05_対応ログ ---');
    Logger.log('  05の見出し行が見つからないため記録しません。');
    return out;
  }

  // ---- 既存ログを読む ----
  var logged = {};
  var loggedMsg = {};
  var lastRow = sh.getLastRow();
  if (lastRow > header) {
    var existing = sh.getRange(header + 1, 1, lastRow - header, S2A_COL05.NEXT_ACTION).getValues();
    for (var e = 0; e < existing.length; e++) {
      var eid = String(existing[e][S2A_COL05.CUSTOMER_ID - 1] || '').trim();
      var eact = String(existing[e][S2A_COL05.ACTION - 1] || '').trim();
      if (eid && eact === S2A_LOG_ACTION) logged[eid] = true;
      var memo = String(existing[e][S2A_COL05.MEMO - 1] || '');
      var m = memo.match(/MessageID:([0-9a-zA-Z_-]+)/);
      if (m) loggedMsg[m[1]] = true;
    }
  }

  // ---- 06の取込済から顧客ごとの初回イベントを作る ----
  var events = s2ReadEvents_(ss);
  var firstByCustomer = {};
  for (var i = 0; i < events.length; i++) {
    var ev = events[i];
    if (ev.status !== S2_STATUS.DONE) continue;
    if (!/^B\d{6}$/.test(ev.customerId)) continue;

    var prev = firstByCustomer[ev.customerId];
    if (!prev || s2Millis_(ev.receivedAt) < s2Millis_(prev.receivedAt)) {
      firstByCustomer[ev.customerId] = ev;
    }
  }

  // ---- 01から顧客名・電話を引く ----
  var names01 = s2aReadCustomerNames_(ss);
  var byId = {};
  var read = s2ReadCustomers_(ss);
  for (var c = 0; c < read.customers.length; c++) byId[read.customers[c].customerId] = read.customers[c];

  var ids = Object.keys(firstByCustomer).sort();
  var rows = [];
  for (var k = 0; k < ids.length; k++) {
    var id = ids[k];
    var ev2 = firstByCustomer[id];

    if (logged[id]) {
      out.existing++;
      out.repaired += s2aRepairLogRow_(sh, header, id, ev2, names01[id], byId[id]);
      continue;
    }
    if (ev2.messageId && loggedMsg[ev2.messageId]) { out.existing++; continue; }

    out.targets++;
    if (rows.length >= S2A_MAX_LOGS_PER_RUN) continue;

    var cust = byId[id];
    var line = [];
    for (var z = 0; z < S2A_COL05.NEXT_ACTION; z++) line.push('');
    line[S2A_COL05.AT - 1] = ev2.raw[S2_COL06.RECEIVED - 1];
    line[S2A_COL05.OWNER - 1] = S2A_LOG_OWNER;
    line[S2A_COL05.CUSTOMER_ID - 1] = id;
    line[S2A_COL05.CUSTOMER_NAME - 1] = s2aLogName_(ev2, names01[id]);
    line[S2A_COL05.PHONE - 1] = s2aLogPhone_(ev2, cust);
    line[S2A_COL05.PROP_NAME - 1] = ev2.propName;
    line[S2A_COL05.ACTION - 1] = S2A_LOG_ACTION;
    line[S2A_COL05.RESULT - 1] = S2A_LOG_RESULT;
    line[S2A_COL05.MAIL - 1] = ev2.media;
    line[S2A_COL05.MEMO - 1] = 'MessageID:' + ev2.messageId;
    var nd = s2aNextContactDate_(ev2.raw[S2_COL06.RECEIVED - 1]);
    line[S2A_COL05.NEXT_DATE - 1] = nd || '';
    line[S2A_COL05.NEXT_ACTION - 1] = S2A_FIRST_ACTION;
    rows.push({ id: id, line: line });
  }

  Logger.log('--- ⑥ 05_対応ログ ---');
  if (!rows.length) {
    Logger.log('  追記なし（既存 ' + out.existing + ' 件 / 不足 ' + out.targets + ' 件' +
      (out.repaired ? ' / 修復 ' + out.repaired + ' セル' : '') + '）');
    return out;
  }

  var start = Math.max(sh.getLastRow(), header) + 1;
  for (var w = 0; w < rows.length; w++) {
    var target = start + w;

    // 書く直前に空行であることを確かめる
    var cur = sh.getRange(target, 1, 1, S2A_COL05.CUSTOMER_ID).getValues()[0];
    var used = false;
    for (var q = 0; q < cur.length; q++) {
      if (String(cur[q] === null || cur[q] === undefined ? '' : cur[q]).trim() !== '') used = true;
    }
    if (used) {
      Logger.log('  ERROR: 05行' + target + ' が空行ではありません。ここで追記を止めます。');
      break;
    }

    // 値を入れる前に電話番号列を書式なしテキストへ固定する。
    // 逆順だと '08038207655' が数値 8038207655 になり先頭0が落ちる
    s2aForceTextCell_(sh, target, S2A_COL05.PHONE);
    sh.getRange(target, 1, 1, S2A_COL05.NEXT_ACTION).setValues([rows[w].line]);

    var after = String(sh.getRange(target, S2A_COL05.CUSTOMER_ID, 1, 1).getValues()[0][0] || '').trim();
    if (after !== rows[w].id) {
      throw new Error('【停止】05行' + target + ' を確定できませんでした（現在: ' + after + '）。');
    }
    out.written++;
    Logger.log('  ' + rows[w].id + ' の新規反響取込を記録');
  }

  Logger.log('  追記           : ' + out.written + ' 件');
  Logger.log('  既存でスキップ : ' + out.existing + ' 件');
  if (out.repaired) Logger.log('  既存ログの修復 : ' + out.repaired + ' セル');
  return out;
}

/**
 * 01の顧客名を顧客IDで引く。
 *
 * s2ReadCustomers_ は見出し「氏名」しか見ないが、本番01の見出しは「顧客名」。
 * そのため s2ReadCustomers_ の name は本番では常に空になる。
 * ここは両方の見出しを受けて、01の値を正として拾う。
 */
function s2aReadCustomerNames_(ss) {
  var map = {};
  var sh = s2RequireSheet_(ss, S2_SHEETS.CUSTOMER);
  var header = s2FindHeaderRow_(sh, ['顧客ID', '顧客名', '氏名']);
  if (!header) return map;

  var idCol = header.cols['顧客ID'];
  var nameCol = header.cols['顧客名'] || header.cols['氏名'];
  if (!idCol || !nameCol) return map;

  var last = sh.getLastRow();
  if (last <= header.row) return map;

  var width = Math.max(idCol, nameCol);
  var values = sh.getRange(header.row + 1, 1, last - header.row, width).getValues();
  for (var i = 0; i < values.length; i++) {
    var id = String(values[i][idCol - 1] || '').trim();
    if (!/^B\d{6}$/.test(id)) continue;
    var nm = String(values[i][nameCol - 1] || '').trim();
    if (nm) map[id] = nm;
  }
  return map;
}

/**
 * 05へ残す顧客名。01の値を正とする。
 * 匿名の電話反響が初回イベントだと06側に氏名が無く、01から引けないと空欄になる。
 */
function s2aLogName_(ev, name01) {
  var n = String(name01 || '').trim();
  if (n) return n;
  return String(ev && ev.name ? ev.name : '').trim();
}

/** 05へ残す電話番号。必ず文字列で返す（先頭0を守る） */
function s2aLogPhone_(ev, cust) {
  var tel = String(ev && ev.phone ? ev.phone : '').trim();
  if (!tel) tel = String(cust && cust.phone ? cust.phone : '').trim();
  return tel;
}

/** セルを書式なしテキストへ固定する。使えない環境では何もしない */
function s2aForceTextCell_(sh, row, col) {
  var range = sh.getRange(row, col, 1, 1);
  if (typeof range.setNumberFormat === 'function') range.setNumberFormat('@');
}

/**
 * 既にある新規反響取込ログの顧客名・電話番号を直す。
 *
 * 先に書いた分で、顧客名が空欄だったり電話の先頭0が落ちていたものを埋め戻す。
 * 値が既に正しければ1セルも書かない（何度実行しても同じ状態になる）。
 */
function s2aRepairLogRow_(sh, header, id, ev, name01, cust) {
  var last = sh.getLastRow();
  if (last <= header) return 0;

  var values = sh.getRange(header + 1, 1, last - header, S2A_COL05.MEMO).getValues();
  var fixed = 0;

  for (var i = 0; i < values.length; i++) {
    if (String(values[i][S2A_COL05.CUSTOMER_ID - 1] || '').trim() !== id) continue;
    if (String(values[i][S2A_COL05.ACTION - 1] || '').trim() !== S2A_LOG_ACTION) continue;

    var row = header + 1 + i;

    var wantName = s2aLogName_(ev, name01);
    var curName = String(values[i][S2A_COL05.CUSTOMER_NAME - 1] || '').trim();
    if (wantName && curName !== wantName) {
      sh.getRange(row, S2A_COL05.CUSTOMER_NAME, 1, 1).setValues([[wantName]]);
      fixed++;
    }

    var wantTel = s2aLogPhone_(ev, cust);
    var curTel = String(values[i][S2A_COL05.PHONE - 1] === null ||
      values[i][S2A_COL05.PHONE - 1] === undefined ? '' : values[i][S2A_COL05.PHONE - 1]).trim();
    if (wantTel && curTel !== wantTel) {
      s2aForceTextCell_(sh, row, S2A_COL05.PHONE);
      sh.getRange(row, S2A_COL05.PHONE, 1, 1).setValues([[wantTel]]);
      fixed++;
    }
    break;
  }
  return fixed;
}

// ------------------------------------------------------------
// ⑦ 操作盤・本日対応リスト・仕様シートを現状に合わせる
// ------------------------------------------------------------

/**
 * 運用シートの表示まわりを整える。判定ロジックは増やさない。
 *
 *   00 : 「取込要確認件数」と06への導線を足す（既存の集計は触らない）
 *   02 : 担当者が未設定の行を色で目立たせる（並び順・数式は変えない）
 *   06 : V列が「要確認」の行を色で目立たせる（列は増やさない・schemaも変えない）
 *   08 : 実装仕様を現在の常設運用に書き換える
 *   10 : 取込候補監査を現在の対応状況に書き換える
 *
 * すべて何度実行しても同じ状態になる。
 */
function s2aEnsureOpsView_(ss) {
  var out = { dashboard: false, today: false, events: false, spec: false, audit: false };
  Logger.log('--- ⑦ 運用シートの表示 ---');

  try { out.dashboard = s2aEnsureDashboard_(ss); } catch (e) { Logger.log('  ERROR 00: ' + e.message); }
  try { out.today = s2aEnsureTodayHighlight_(ss); } catch (e) { Logger.log('  ERROR 02: ' + e.message); }
  try { out.events = s2aEnsureEventsHighlight_(ss); } catch (e) { Logger.log('  ERROR 06: ' + e.message); }
  try { out.spec = s2aEnsureSpecSheet_(ss); } catch (e) { Logger.log('  ERROR 08: ' + e.message); }
  try { out.audit = s2aEnsureAuditSheet_(ss); } catch (e) { Logger.log('  ERROR 10: ' + e.message); }

  return out;
}

/** 00_操作盤に「取込要確認件数」と06への導線を足す */
function s2aEnsureDashboard_(ss) {
  var sh = ss.getSheetByName(S2A_SHEET_DASHBOARD);
  if (!sh) return false;

  var header = s2aFindHeaderRow_(sh, ['登録顧客数', '担当未設定', '物件履歴数'], 20);
  if (!header) return false;

  var width = Math.min(sh.getLastColumn(), 30);
  var labels = sh.getRange(header, 1, 1, width).getValues()[0]
    .map(function (v) { return String(v === null || v === undefined ? '' : v).trim(); });

  // 既にあれば数式だけ確認して終わる
  var col = labels.indexOf('取込要確認件数') + 1;
  if (!col) {
    // 既存見出しの右隣の空き列に置く
    var lastLabel = 0;
    for (var i = 0; i < labels.length; i++) if (labels[i] !== '') lastLabel = i + 1;
    col = lastLabel + 1;
    if (col > width) sh.insertColumnsAfter(width, col - width);
    sh.getRange(header, col, 1, 1).setValues([['取込要確認件数']]);
  }

  var countFormula = "=COUNTIF('" + S2_SHEETS.EVENTS + "'!V:V,\"" + S2_STATUS.NEEDS_REVIEW + "\")";
  var cur = String(sh.getRange(header + 1, col, 1, 1).getFormula() || '');
  if (cur !== countFormula) sh.getRange(header + 1, col, 1, 1).setFormula(countFormula);

  // 06への導線。件数セルの下に置く
  var linkRow = header + 2;
  var linkFormula = '=HYPERLINK("#gid=' + ss.getSheetByName(S2_SHEETS.EVENTS).getSheetId() +
    '","06の要確認を開く")';
  var curLink = String(sh.getRange(linkRow, col, 1, 1).getFormula() || '');
  if (curLink !== linkFormula) sh.getRange(linkRow, col, 1, 1).setFormula(linkFormula);

  Logger.log('  00 : 取込要確認件数を列' + col + 'に用意');
  return true;
}

/** 02_本日対応リストで担当者が未設定の行を目立たせる */
function s2aEnsureTodayHighlight_(ss) {
  var sh = ss.getSheetByName(S2A_SHEET_TODAY);
  if (!sh) return false;

  var header = s2aFindHeaderRow_(sh, ['顧客ID', '担当者', '次回対応日'], 20);
  if (!header) return false;

  var labels = sh.getRange(header, 1, 1, Math.min(sh.getLastColumn(), 30)).getValues()[0]
    .map(function (v) { return String(v === null || v === undefined ? '' : v).trim(); });
  var ownerCol = labels.indexOf('担当者') + 1;
  if (!ownerCol) return false;

  var letter = s2aColLetter_(ownerCol);
  var rule = '$' + letter + (header + 1) + '="未設定"';
  s2aSetRowRule_(sh, header + 1, Math.max(sh.getMaxRows(), header + 1), labels.length, rule, '#fff2cc');
  Logger.log('  02 : 担当未設定の行を強調');

  // 期限が過ぎた内覧予定は、既存の優先度数式では「最優先」にならない
  // （このシートの最優先は期限超過だけ）。数式は変えずに色で先に目に入るようにする
  var stageCol = labels.indexOf('営業ステージ') + 1;
  var nextCol = labels.indexOf('次回対応日') + 1;
  if (stageCol && nextCol) {
    var sLetter = s2aColLetter_(stageCol);
    var nLetter = s2aColLetter_(nextCol);
    var tourRule = 'AND($' + sLetter + (header + 1) + '="' + S2A_STAGE_TOUR + '",$' +
      nLetter + (header + 1) + '<>"",$' + nLetter + (header + 1) + '<=TODAY())';
    s2aSetRowRule_(sh, header + 1, Math.max(sh.getMaxRows(), header + 1), labels.length,
      tourRule, '#f4cccc');
    Logger.log('  02 : 期限が過ぎた内覧予定の行を強調');
  }
  return true;
}

/** 06_メール取込原本でV列が要確認の行を目立たせる（列は増やさない） */
function s2aEnsureEventsHighlight_(ss) {
  var sh = s2RequireSheet_(ss, S2_SHEETS.EVENTS);
  var header = s2Find06Header_(sh);
  if (!header) return false;

  var letter = s2aColLetter_(S2_COL06.STATUS);
  var rule = '$' + letter + (header + 1) + '="' + S2_STATUS.NEEDS_REVIEW + '"';
  s2aSetRowRule_(sh, header + 1, Math.max(sh.getMaxRows(), header + 1), 23, rule, '#fce5cd');
  Logger.log('  06 : 要確認の行を強調（列追加なし）');
  return true;
}

/**
 * 行全体を条件付き書式で塗る。同じ条件のルールが既にあれば作り直さない。
 * 他のルールには触れない。
 */
function s2aSetRowRule_(sh, firstRow, lastRow, width, formula, color) {
  if (lastRow < firstRow || width < 1) return;
  if (typeof sh.getConditionalFormatRules !== 'function' ||
    typeof SpreadsheetApp.newConditionalFormatRule !== 'function') return;
  var range = sh.getRange(firstRow, 1, lastRow - firstRow + 1, width);

  var rules = sh.getConditionalFormatRules();
  for (var i = 0; i < rules.length; i++) {
    var c = rules[i].getBooleanCondition();
    if (!c) continue;
    var vals = c.getCriteriaValues() || [];
    if (String(vals[0] || '') === formula) return;   // 同じ条件が既にある
  }

  var rule = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied(formula)
    .setBackground(color)
    .setRanges([range])
    .build();
  rules.push(rule);
  sh.setConditionalFormatRules(rules);
}

/** 08_GAS実装仕様を現在の常設運用に合わせる */
function s2aEnsureSpecSheet_(ss) {
  var sh = ss.getSheetByName(S2A_SHEET_SPEC);
  if (!sh) return false;

  var header = s2aFindHeaderRow_(sh, ['処理', '入力', '重複防止・判定', '実装要点'], 20);
  if (!header) return false;

  var rows = [
    ['1', 'Gmail検索', "LIFULL HOME'S / SUUMO / ハウスドゥ の買い反響メール", '06_メール取込原本',
      'MessageIDで重複除外', '15分毎トリガー runProdAutoSync'],
    ['2', '本文解析', 'メール本文', '氏名・電話・メール・物件情報',
      '媒体レジストリで送信元＋件名判定', '媒体別パーサ。本文取得は重複判定の後'],
    ['3', '仕分け', '06の未処理行', '06のV列のみ',
      '電話・メールで顧客を一意特定', '特定できないものは要確認。W列は空欄のまま'],
    ['4', '顧客登録', '承認済イベント', '01_顧客ステータス管理 と 04_ヒアリング台帳',
      '電話・メール一致で既存を再利用', '担当未設定・次回対応日は営業日判定で自動設定'],
    ['5', '物件履歴', '承認済イベント', '12_顧客物件履歴',
      '顧客×物件キーで冪等', 'A列はARRAYFORMULA。B:Pのみ書込'],
    ['6', '初回ログ', '受付日時・顧客情報', '05_対応ログ',
      '顧客ID＋MessageIDで重複不可', '新規反響取込をシステムログとして1件記録'],
    ['7', '06確定', '01/04/12の到達確認', '06のW列→V列',
      'V=取込済が完了マーカー', 'W→Vの順。途中で落ちても再実行で復旧'],
    ['8', '再読込検証', '01/04/06/12/16', '実行ログ',
      'MessageID重複・取込済でW空欄を検査', '異常があれば失敗として通知'],
    ['9', 'Gmail上限', '取込エラー', '取込の見送り',
      '上限メッセージを検出', '1時間は取込を見送り、②以降だけ実行して回復を待つ'],
    ['10', '取りこぼし回収', '全期間のGmail', '06_メール取込原本',
      'S2A_BACKFILL_DONE_v2で1回だけ', '媒体レジストリを変えたら版を上げて再回収'],
    ['11', '本日対応', '次回対応日', '02_本日対応リスト',
      '終了系を除外', '本日・期限超過を表示。担当未設定は強調'],
    ['12', '対象外', '—', '16_顧客別回答DB',
      '—', 'メール取込では16を自動生成しない']
  ];

  return s2aRewriteTable_(sh, header, rows, 6, '08');
}

/** 10_取込候補監査を現在の対応状況に合わせる */
function s2aEnsureAuditSheet_(ss) {
  var sh = ss.getSheetByName(S2A_SHEET_AUDIT);
  if (!sh) return false;

  var header = s2aFindHeaderRow_(sh, ['判定', '媒体', 'メール種別', '現在の状態'], 20);
  if (!header) return false;

  var rows = [
    ['対応済', "LIFULL HOME'S", 'Web問合せ（お客様からの問合せ）', '', '顧客作成',
      '自動取込・自動反映', 'support@homes.co.jp。件名で判定'],
    ['対応済', "LIFULL HOME'S", '電話問合せ（同一件名）', '', '匿名は要確認',
      '自動取込・自動反映', '氏名もメールも無い回は要確認で停止'],
    ['対応済', 'SUUMO', 'JDS反響お知らせメール', '', '顧客作成',
      '自動取込・自動反映', '設定通知メールは除外語で除外'],
    ['対応済', 'SUUMO', '見学予約のお申し込み', '', '顧客作成・内覧予定',
      '自動取込・自動反映', 'reserve-info@kr-hometour.suumo.jp'],
    ['対応済', 'SUUMO', '仮予約のお申し込み', '', '顧客作成・内覧予定',
      '自動取込・自動反映', '2026-08-22追加。件名の共通部分で拾う'],
    ['対象外', 'SUUMO', '予約リマインダー・前日確認', '', '取込しない',
      '除外', 'remind-info@。既存予約の再通知で新規反響ではない'],
    ['対応済', 'HouseDo.com', '店舗/企業宛お問い合わせ', '', '購入意図ありのみ作成',
      '自動取込・自動反映', 'fc_customer@。BtoB営業は除外語で除外'],
    ['対応済', 'DO SEARCH', '物件お問い合わせ', '', '顧客作成',
      '自動取込・自動反映', '2026-08-22追加。kikaku2@。件名「物件お問い合わせ」'],
    ['対応済', 'ハウスドゥマイページ', '希望条件の登録', '', '顧客作成',
      '自動取込・自動反映', 'kikaku2@。入稿エラー通知は件名で除外'],
    ['対象外', 'イエウール / すまいステップ', '査定依頼・反響通知', '', '取込しない',
      '除外', '売り反響。買い顧客システムの対象外'],
    ['対応済', 'at home', '物件反響（通知・案内は除外）', '', '顧客作成',
      '自動取込・自動反映', 'mailtofax@athome.jp。反響件名＋本文3区分を確認。2026-09-10追加']
  ];

  return s2aRewriteTable_(sh, header, rows, 7, '10');
}

/**
 * 見出し行の下の表を書き換える。
 * 既存行が多ければ余りを消し、少なければ足す。中身が同じなら書かない。
 */
function s2aRewriteTable_(sh, header, rows, width, label) {
  var first = header + 1;

  // 既存のデータ行数を数える（A列が空になるまで）
  var maxScan = Math.min(sh.getMaxRows() - first + 1, 200);
  if (maxScan < 1) return false;
  var cur = sh.getRange(first, 1, maxScan, width).getValues();

  var existing = 0;
  for (var i = 0; i < cur.length; i++) {
    var used = false;
    for (var c = 0; c < width; c++) {
      if (String(cur[i][c] === null || cur[i][c] === undefined ? '' : cur[i][c]).trim() !== '') used = true;
    }
    if (!used) break;
    existing++;
  }

  // 中身が既に同じなら何もしない
  var same = (existing === rows.length);
  if (same) {
    for (var r = 0; r < rows.length && same; r++) {
      for (var q = 0; q < width; q++) {
        var a = String(cur[r][q] === null || cur[r][q] === undefined ? '' : cur[r][q]).trim();
        var b = String(rows[r][q] === undefined ? '' : rows[r][q]).trim();
        if (a !== b) { same = false; break; }
      }
    }
  }
  if (same) {
    Logger.log('  ' + label + ' : 変更なし');
    return true;
  }

  var need = rows.length;
  if (first + Math.max(need, existing) - 1 > sh.getMaxRows()) {
    sh.insertRowsAfter(sh.getMaxRows(), first + Math.max(need, existing) - 1 - sh.getMaxRows());
  }

  var payload = [];
  for (var w = 0; w < need; w++) {
    var line = [];
    for (var x = 0; x < width; x++) line.push(rows[w][x] === undefined ? '' : rows[w][x]);
    payload.push(line);
  }
  sh.getRange(first, 1, need, width).setValues(payload);

  // 余った古い行を消す（行は削除せず内容だけ消す）
  if (existing > need) {
    sh.getRange(first + need, 1, existing - need, width).clearContent();
  }

  Logger.log('  ' + label + ' : ' + need + ' 行を現行仕様へ更新');
  return true;
}


// ============================================================
// 連絡希望の尊重 / 過去日の内覧予定
// ============================================================

/**
 * 本文に「メールで連絡してほしい」旨が明示されているかを判定する語。
 *
 * 「メール」だけでは判定しない（メールアドレスの記載などで誤検出するため）。
 * 逆に「電話でお願いします」のような電話希望は1つも拾わない。
 */
var S2A_MAIL_ONLY_PATTERNS = [
  'メールのみ',
  'メールだけ',
  'メールで連絡',
  'メールでご連絡',
  'メールでの連絡',
  'メールでのご連絡',
  'メールにて連絡',
  'メールにてご連絡',
  'メールにてお願い',
  'メールでお願い',
  'メールでよろしく',
  '返信はメール',
  '連絡はメール',
  'お電話は控え',
  'お電話はご遠慮',
  '電話は控え',
  '電話を控え',
  '電話はご遠慮',
  '電話はしないで',
  '電話はご不要',
  '電話不要',
  '電話不可'
];

/** メール希望のときに入れる初動内容 */
var S2A_MAIL_ACTION = 'メールで初回連絡';

/** メール希望のときに入れる通電状況。01のS列の入力規則にある値 */
var S2A_MAIL_CONTACTED = 'メールのみ';

/** 過去日になった内覧予定へ入れる初動内容 */
var S2A_TOUR_ACTION = '内覧結果の確認';

/** 14_停滞顧客一覧のメモ欄へ出す理由。14の理由列は数式なので、メモ経由で見せる */
var S2A_TOUR_REASON = '内覧結果未確認';

/** 営業ステージ「内覧予定」 */
var S2A_STAGE_TOUR = '内覧予定';

/** 1回の実行で補正する上限 */
var S2A_MAX_PREF_PER_RUN = 60;

/** 本文にメール希望が明示されているか */
function s2aWantsMailOnly_(text) {
  var t = String(text === null || text === undefined ? '' : text);
  if (!t) return false;
  for (var i = 0; i < S2A_MAIL_ONLY_PATTERNS.length; i++) {
    if (t.indexOf(S2A_MAIL_ONLY_PATTERNS[i]) !== -1) return true;
  }
  return false;
}

/** 顧客グループのイベントに1件でもメール希望があるか */
function s2aGroupWantsMailOnly_(group) {
  if (!group || !group.events) return false;
  for (var i = 0; i < group.events.length; i++) {
    if (s2aWantsMailOnly_(group.events[i].content)) return true;
  }
  return false;
}

/** 今日（Asia/Tokyo）の日付。時刻は持たない */
function s2aToday_() {
  var iso = Utilities.formatDate(new Date(), S2A_REQUIRED_TIMEZONE, 'yyyy/MM/dd');
  var p = iso.split('/');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
}

/** その行が「まだ人が触っていない新規反響」か */
function s2aUntouchedNewRow_(row) {
  var stage = String(row[S2_COL01.STAGE - 1] || '').trim();
  var state = String(row[S2_COL01.DEAL_STATE - 1] || '').trim();
  var contacted = String(row[S2_COL01.CONTACTED - 1] || '').trim();
  var action = String(row[S2_COL01.NEXT_ACTION - 1] || '').trim();

  if (stage !== '新規反響') return false;
  if (state !== '未対応' && state !== '要確認') return false;
  if (contacted !== '未確認') return false;              // 架電の記録があれば触らない
  if (action !== S2A_FIRST_ACTION) return false;          // 人が書き換えていれば触らない
  return true;
}

// ------------------------------------------------------------
// ⑧ 連絡希望（メール希望）を反映する
// ------------------------------------------------------------

/**
 * 本文でメール連絡を明示している顧客の初動を、架電前提から変える。
 *
 *   次回対応内容 : 初回架電→不通時SMS・メール → メールで初回連絡
 *   通電状況     : 未確認                     → メールのみ
 *
 * 触るのは「まだ実対応されていない新規反響」だけ。
 * 人が架電結果を入れた行・初動内容を書き換えた行・ステージが進んだ行には一切触れない。
 * 1度変えると次回対応内容が既定値でなくなるので、次回以降は自動的に対象から外れる。
 */
function s2aApplyContactPreference_(ss) {
  var out = { candidates: 0, applied: 0, skipped: 0 };

  // ---- 06からメール希望の顧客IDを集める ----
  var wants = {};
  var events = s2ReadEvents_(ss);
  for (var i = 0; i < events.length; i++) {
    var ev = events[i];
    if (!/^B\d{6}$/.test(ev.customerId)) continue;
    if (s2aWantsMailOnly_(ev.content)) wants[ev.customerId] = true;
  }

  Logger.log('--- ⑧ 連絡希望（メール希望）の反映 ---');
  var ids = Object.keys(wants);
  if (!ids.length) {
    Logger.log('  該当なし');
    return out;
  }

  var sh = s2RequireSheet_(ss, S2_SHEETS.CUSTOMER);
  var header = s2FindHeaderRow_(sh, ['顧客ID', '氏名', '電話番号', 'メールアドレス']);
  if (!header) throw new Error('【停止】01の見出し行が見つかりません。');

  var first = header.row + 1;
  var lastRow = s2FindFirstFree01Row_(sh, header.row) - 1;
  if (lastRow < first) return out;

  var values = sh.getRange(first, 1, lastRow - first + 1, S2_COL01.REQUIRED_MISSING).getValues();

  for (var r = 0; r < values.length && out.applied < S2A_MAX_PREF_PER_RUN; r++) {
    var row = values[r];
    var id = String(row[S2_COL01.CUSTOMER_ID - 1] || '').trim();
    if (!wants[id]) continue;

    out.candidates++;
    if (!s2aUntouchedNewRow_(row)) { out.skipped++; continue; }

    var rowNo = first + r;

    // 書く直前に読み直し、まだ既定値のままであることを確かめる
    var cur = sh.getRange(rowNo, S2_COL01.NEXT_ACTION, 1, 1).getValues()[0][0];
    if (String(cur || '').trim() !== S2A_FIRST_ACTION) { out.skipped++; continue; }

    sh.getRange(rowNo, S2_COL01.NEXT_ACTION, 1, 1).setValues([[S2A_MAIL_ACTION]]);

    var curContacted = sh.getRange(rowNo, S2_COL01.CONTACTED, 1, 1).getValues()[0][0];
    if (String(curContacted || '').trim() === '未確認') {
      sh.getRange(rowNo, S2_COL01.CONTACTED, 1, 1).setValues([[S2A_MAIL_CONTACTED]]);
    }

    out.applied++;
    Logger.log('  ' + id + ' → ' + S2A_MAIL_ACTION + ' / ' + S2A_MAIL_CONTACTED);
  }

  Logger.log('  メール希望の顧客 : ' + out.candidates + ' 件');
  Logger.log('  反映             : ' + out.applied + ' 件');
  if (out.skipped) Logger.log('  対応済のため見送り: ' + out.skipped + ' 件');
  return out;
}

// ------------------------------------------------------------
// ⑨ 過去日になった内覧予定を確認対象にする
// ------------------------------------------------------------

/**
 * 内覧予定日が過ぎたのに営業ステージが「内覧予定」のままの顧客を拾う。
 *
 * 結果が分からないので、勝手に「内覧済」へ進めることはしない。
 * 代わりに人が確認しにいけるようにする。
 *   ・次回対応日が空なら今日を入れる  → 02_本日対応リストに本日分として出る
 *   ・次回対応内容が既定のままなら「内覧結果の確認」にする
 *   ・01のメモへ「内覧結果未確認」を足す → 14_停滞顧客一覧のメモ欄に出る
 *
 * 14の理由列は01から導出する数式のため、こちらでは書き換えない。
 * 何度実行しても同じ状態になる。
 */
function s2aFlagStaleTours_(ss) {
  var out = { candidates: 0, dated: 0, actioned: 0, memoed: 0 };

  var sh = s2RequireSheet_(ss, S2_SHEETS.CUSTOMER);
  var header = s2FindHeaderRow_(sh, ['顧客ID', '氏名', '電話番号', 'メールアドレス']);
  if (!header) throw new Error('【停止】01の見出し行が見つかりません。');

  var first = header.row + 1;
  var lastRow = s2FindFirstFree01Row_(sh, header.row) - 1;
  Logger.log('--- ⑨ 過去日の内覧予定 ---');
  if (lastRow < first) { Logger.log('  対象なし'); return out; }

  var values = sh.getRange(first, 1, lastRow - first + 1, S2_COL01.REQUIRED_MISSING).getValues();
  var today = s2aToday_();

  for (var r = 0; r < values.length; r++) {
    var row = values[r];
    var id = String(row[S2_COL01.CUSTOMER_ID - 1] || '').trim();
    if (!/^B\d{6}$/.test(id)) continue;

    var stage = String(row[S2_COL01.STAGE - 1] || '').trim();
    if (stage !== S2A_STAGE_TOUR) continue;               // ステージは変えない。判定にだけ使う

    var tourAt = row[S2_COL01.TOUR_DATE - 1];
    if (Object.prototype.toString.call(tourAt) !== '[object Date]') continue;
    if (tourAt.getTime() >= today.getTime()) continue;    // これからの予定は対象外

    out.candidates++;
    var rowNo = first + r;

    // 次回対応日が空なら今日を入れて確認対象にする。入っていれば触らない
    var nextDate = sh.getRange(rowNo, S2_COL01.NEXT_DATE, 1, 1).getValues()[0][0];
    if (String(nextDate === null || nextDate === undefined ? '' : nextDate).trim() === '') {
      sh.getRange(rowNo, S2_COL01.NEXT_DATE, 1, 1).setValues([[today]]);
      out.dated++;
    }

    // 初動内容が既定のままなら、やることを内覧結果の確認に変える
    var action = String(sh.getRange(rowNo, S2_COL01.NEXT_ACTION, 1, 1).getValues()[0][0] || '').trim();
    if (action === '' || action === S2A_FIRST_ACTION) {
      sh.getRange(rowNo, S2_COL01.NEXT_ACTION, 1, 1).setValues([[S2A_TOUR_ACTION]]);
      out.actioned++;
    }

    // 14のメモ欄に理由が出るよう、01のメモの先頭へ印を足す（既にあれば足さない）
    var memo = String(sh.getRange(rowNo, S2_COL01.MEMO, 1, 1).getValues()[0][0] || '');
    if (memo.indexOf(S2A_TOUR_REASON) === -1) {
      var next = memo ? (S2A_TOUR_REASON + ' / ' + memo) : S2A_TOUR_REASON;
      sh.getRange(rowNo, S2_COL01.MEMO, 1, 1).setValues([[next]]);
      out.memoed++;
    }

    Logger.log('  ' + id + ' 内覧予定 ' +
      Utilities.formatDate(tourAt, S2A_REQUIRED_TIMEZONE, 'yyyy/MM/dd') +
      ' が過去日。ステージは変更せず確認対象にしました');
  }

  Logger.log('  該当           : ' + out.candidates + ' 件');
  Logger.log('  次回対応日設定 : ' + out.dated + ' 件');
  Logger.log('  初動内容変更   : ' + out.actioned + ' 件');
  Logger.log('  メモへ理由追記 : ' + out.memoed + ' 件');
  return out;
}

// ============================================================
// テスト用エクスポート（GAS実行時は module が未定義のため無視される）
// ============================================================
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    S2A_SPREADSHEET_ID: S2A_SPREADSHEET_ID,
    runProdAutoSync: runProdAutoSync,
    runProdAutoSyncBackfill: runProdAutoSyncBackfill,
    checkProdAutoSyncReadiness: checkProdAutoSyncReadiness,
    installProdAutoSyncTrigger: installProdAutoSyncTrigger,
    listProdTriggers: listProdTriggers,
    removeProdAutoSyncTrigger: removeProdAutoSyncTrigger,
    resetProdAutoSyncBackfill: resetProdAutoSyncBackfill,
    clearProdAutoSyncGmailBackoff: clearProdAutoSyncGmailBackoff,
    s2aGmailBackoffLeft_: s2aGmailBackoffLeft_,
    s2aIsGmailQuotaError_: s2aIsGmailQuotaError_,
    s2aBackfillPending_: s2aBackfillPending_,
    S2A_BACKFILL_ATTEMPT_KEY: S2A_BACKFILL_ATTEMPT_KEY,
    S2A_GMAIL_QUOTA_KEY: S2A_GMAIL_QUOTA_KEY,
    s2aAutoSyncWriteActive_: s2aAutoSyncWriteActive_,
    s2aAssertProduction_: s2aAssertProduction_,
    s2aMigrationLocksOpen_: s2aMigrationLocksOpen_,
    s2aNextContactDate_: s2aNextContactDate_,
    s2aFillNextContactDates_: s2aFillNextContactDates_,
    s2aEnsureIntakeLogs_: s2aEnsureIntakeLogs_,
    s2aEnsureOpsView_: s2aEnsureOpsView_,
    s2aColLetter_: s2aColLetter_,
    S2A_COL05: S2A_COL05,
    S2A_LOG_ACTION: S2A_LOG_ACTION,
    S2A_FIRST_ACTION: S2A_FIRST_ACTION,
    s2aWantsMailOnly_: s2aWantsMailOnly_,
    s2aGroupWantsMailOnly_: s2aGroupWantsMailOnly_,
    s2aApplyContactPreference_: s2aApplyContactPreference_,
    s2aFlagStaleTours_: s2aFlagStaleTours_,
    s2aToday_: s2aToday_,
    S2A_MAIL_ACTION: S2A_MAIL_ACTION,
    S2A_MAIL_CONTACTED: S2A_MAIL_CONTACTED,
    S2A_TOUR_ACTION: S2A_TOUR_ACTION,
    S2A_TOUR_REASON: S2A_TOUR_REASON
  };
}
