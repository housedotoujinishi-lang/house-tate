/**
 * !!! このファイルは build_prod.js が生成しています。直接編集しないでください !!!
 *   生成元: MailIngest.gs
 *   生成物を直すときは、元ファイルか build_prod.js を直して再生成します。
 */

/**
 * MailIngest.gs  ―  買い反響メール取込（STEP1）
 *
 * 役割は1つだけ。
 *   Gmail → 媒体判定 → 本文解析 → MessageID重複判定 → 06_メール取込原本 へ追記
 *
 * STEP1では 01 / 04 / 05 / 12 / 13 / 16 へ一切書き込まない。
 * 顧客の同定・生成（01/04）、物件履歴（12）、重複候補（13）、回答DB（16）は
 * すべてSTEP2（06の内容を人が確認・承認した後）で行う。
 *
 * 06の既存23列は変更しない。列追加・列移動・列名変更を行わない。
 * 媒体名は列として保存せず、送信元＋件名から都度判定する。
 *
 * v11本体（BuyerHearing_Prod.gs）には一切手を加えない。本ファイルは独立追加。
 */

'use strict';

// ============================================================
// 定数
// ============================================================

/**
 * 環境ガード（BuyerHearing_Test.gs の assertTestSpreadsheet_ と同じ規約）
 *
 * TARGET_SPREADSHEET_ID 以外のスプレッドシートは開かない。
 * 本番IDは ALLOW_PRODUCTION を明示的に true にしない限り拒否する。
 * 検証用コピーでは TARGET を検証用IDに固定し、ALLOW_PRODUCTION は false のままにする。
 */
var MI_ENV = Object.freeze({
  /** このコピーが操作してよい唯一のスプレッドシート（検証用に固定） */
  TARGET_SPREADSHEET_ID: '1TFAfr5UqnW_xK0JtG-XvtAzpIveva4VJ6IU8Uunw_aY',

  /** 本番。ALLOW_PRODUCTION が false の間は絶対に開かない */
  PRODUCTION_SPREADSHEET_ID: '1TFAfr5UqnW_xK0JtG-XvtAzpIveva4VJ6IU8Uunw_aY',

  /** 本番稼働を承認した時点で初めて true にする */
  ALLOW_PRODUCTION: true
});

/** STEP1が書き込んでよい唯一のシート */
var MI_SHEET_06 = '06_メール取込原本';

/**
 * STEP1が絶対に触れてはならないシート。
 * appendTo06_() 以外の書込み経路が無いことをコード上でも明示する。
 */
var MI_FORBIDDEN_SHEETS = [
  '01_顧客ステータス管理',
  '04_ヒアリング台帳',
  '05_対応ログ',
  '12_顧客物件履歴',
  '13_重複候補',
  '16_顧客別回答DB'
];

/** 06の列順（23列・既存のまま） */
var MI_COL_06 = [
  '受信日時',      // 1
  'メール件名',    // 2
  '送信元',        // 3
  '問合せ番号',    // 4
  '氏名',          // 5
  '電話番号',      // 6
  'メールアドレス',// 7
  '問合せ内容',    // 8
  '買いかえ',      // 9
  '物件種別',      // 10
  '物件名',        // 11
  '価格',          // 12
  '所在地',        // 13
  '交通',          // 14
  '面積㎡',        // 15
  '間取り',        // 16
  '物件番号',      // 17
  '自社管理番号',  // 18
  '物件URL',       // 19
  'ユーザーパスURL',// 20
  'MessageID',     // 21
  '取込状態',      // 22
  '顧客ID'         // 23
];

/**
 * 書込みロック（MI_ENV.ALLOW_PRODUCTION とは独立した別のロック）
 *
 * false の間は、dryRun以外の経路で06へ1セルも書き込まない。
 * Apps Scriptエディタから誤って ingestBuyerMails() を直接実行しても書込みは起きない。
 * 解析結果だけ見たい場合は dryRunBuyerMails() を使う。
 *
 * 初回TEST配置では false。検証用06へ実際に書き込む段階で true にする。
 */
var MI_ENABLE_WRITE = false;

/**
 * 常設自動同期（AutoSync.gs の runProdAutoSync）が実行中かどうか。
 *
 * MI_ENABLE_WRITE は過去データ移行用のロックで、常時 false のまま運用する。
 * 常設運用の06取込は AutoSync.gs 側の工程ロック（S2A_ENABLE_AUTOSYNC）と、
 * 実行中だけ true になる S2A_AUTOSYNC_ACTIVE の2つが揃ったときだけ解錠する。
 *
 * AutoSync.gs を含まないコピー（検証用など）では常に false を返すため、
 * このファイル単体の挙動は従来と1ミリも変わらない。
 */
function miAutoSyncActive_() {
  return typeof s2aAutoSyncWriteActive_ === 'function' && s2aAutoSyncWriteActive_() === true;
}

/**
 * TEST専用ラッパが独立に照合する検証用スプレッドシートID。
 *
 * MI_ENV.TARGET_SPREADSHEET_ID とは別にリテラルで持つ。
 * TARGET が書き換わっても、このリテラルと一致しなければ
 * runProdBackfillBuyerMails() は動かない。
 */
var MI_PROD_SPREADSHEET_ID = '1TFAfr5UqnW_xK0JtG-XvtAzpIveva4VJ6IU8Uunw_aY';

/** STEP1で書き込む取込状態。STEP2の処理待ちを表す */
var MI_STATUS_NEW = '未処理';

/**
 * 先頭0を落としてはならない列（1始まり）。
 *
 *   D列(4) 問合せ番号 … JDSの連番は 0143284357 のようにゼロ埋め10桁
 *   F列(6) 電話番号   … 09083768144 / 08038351289 など先頭0が必須
 *
 * Google Sheetsは書式が「自動」のセルに数字だけの文字列を書き込むと数値へ変換し、
 * 先頭0を落としてしまう。書込み直前にこの2列を書式なしテキスト（@）へ固定する。
 */
var MI_TEXT_COLUMNS = [4, 6];

/** 一度の実行で処理する上限（5分トリガーでの暴走防止） */
var MI_MAX_PER_RUN = 50;

/**
 * SUUMO見学予約メールの物件詳細URLは配信時点で壊れており復元できない
 * （例: https://suumo.jp/jj/bukken/shosai/JJ010FJ100?ar\x060&bs\x021&nc!423170）。
 * 同一物件のJDS反響メールで観測された正規形から物件コードで再構成する。
 * 再構成を望まない場合は false にすると物件URLは空欄になる。
 */
var MI_RECONSTRUCT_SUUMO_URL = false;

/** SUUMO物件詳細URLの bs コード（JDS実メールで観測） */
var MI_SUUMO_BS = {
  '中古一戸建て': '021',
  '新築一戸建て': '021',
  '土地': '023',
  '中古マンション': '011',
  '新築マンション': '011'
};

// ============================================================
// 媒体レジストリ
// ============================================================

/**
 * 判定は上から順に評価し、最初に一致したものを採用する。
 *   from     : 送信元アドレス（完全一致・小文字）
 *   subject  : 件名の判定（正規表現）
 *   require  : 本文に必ず含まれる語（設定通知・営業メールの除外に使う）
 *   exclude  : これが含まれたら買い反響ではないと判定
 *   excludeScope : exclude の判定範囲。省略時は本文全体。
 *                  HouseDoは「■■【加盟店の皆様へ】…」等の定型ヘッダが全通に入るため、
 *                  本文全体で判定すると正当な反響まで落ちる。顧客の記入欄だけを見る。
 *   parser   : 解析関数名
 */
var MEDIA_REGISTRY = [
  {
    key: 'ATHOME_MAIL', label: 'at home',
    from: 'mailtofax@athome.jp',
    gmailQuery: 'subject:"反響" subject:"アットホーム"',
    subject: /^【反響】\s*アットホーム.*からのお知らせ/,
    require: ['＜お問合せされた物件の概要＞', '＜お客様のプロフィール＞', '＜物件に関するお問合せ内容＞'],
    exclude: [], parser: 'parseAthomeMail_'
  },
  {
    key: 'LIFULL_MAIL',
    label: "LIFULL HOME'S（メール問合せ）",
    from: 'support@homes.co.jp',
    gmailQuery: 'subject:"お客様からの問合せ"',
    subject: /お客様からの問合せ/,
    require: ['お客様より下記内容のお問合せがありました'],
    exclude: [],
    parser: 'parseLifullMail_'
  },
  {
    key: 'LIFULL_PHONE',
    label: "LIFULL HOME'S（電話問合せ）",
    from: 'support@homes.co.jp',
    gmailQuery: 'subject:"お客様からの問合せ"',
    subject: /お客様からの問合せ/,
    require: ['電話問合せがありました'],
    exclude: [],
    parser: 'parseLifullPhone_'
  },
  {
    key: 'SUUMO_JDS',
    label: 'SUUMO（JDS反響）',
    from: 'system@jds.suumo.jp',
    gmailQuery: 'subject:"反響お知らせメール"',
    subject: /反響お知らせメール/,
    // 同一送信元で「メールアドレス変更確認」「反響詳細情報送信先の確認」も届くため必須
    require: ['お客様からの反響です'],
    exclude: [],
    parser: 'parseJds_'
  },
  {
    key: 'SUUMO_TOUR',
    label: 'SUUMO（見学予約）',
    from: 'reserve-info@kr-hometour.suumo.jp',
    // 即時予約は「見学予約のお申し込み」、店舗確定待ちは「仮予約のお申し込み」で届く。
    // 本文構成はどちらも同じなので件名の共通部分で拾う（2026-08-22の全期間監査で判明）
    gmailQuery: 'subject:"お申し込みがありました"',
    subject: /(見学予約|仮予約)のお申し込み/,
    require: ['見学予約内容'],
    exclude: [],
    parser: 'parseSuumoTour_'
  },
  {
    key: 'HOUSEDO_COM',
    label: 'HouseDo.com',
    from: 'fc_customer@housedo.co.jp',
    gmailQuery: 'subject:"お問い合わせ"',
    subject: /お問い合わせ/,
    require: ['[氏名]'],
    // 同一フォーマットでBtoB営業が混入する。一般の購入検討者はまず使わない語を採用し、
    // 判定は顧客が書いた「お問い合わせ内容」欄に限定する（定型ヘッダを巻き込まないため）
    exclude: ['弊社', '貴社', 'ご送客', '提携', '加盟店'],
    excludeScope: 'housedoInquiry',
    parser: 'parseHousedoCom_'
  },
  {
    // DO SEARCH / HouseDo.com の物件個別問い合わせ。
    // 送信元は kikaku2@ だが件名が「希望条件の登録」ではないため、
    // 修正前は検索クエリにも媒体判定にも乗らず丸ごと取りこぼしていた。
    key: 'HOUSEDO_ESTATE',
    label: 'ハウスドゥ（物件お問い合わせ）',
    from: 'kikaku2@housedo.co.jp',
    gmailQuery: 'subject:"物件お問い合わせ"',
    subject: /物件お問い合わせ/,
    require: ['[氏名]'],
    // 同じ経路でBtoB営業が届きうる。判定範囲もHouseDo.comと同じく顧客記入欄に限る
    exclude: ['弊社', '貴社', 'ご送客', '提携', '加盟店'],
    excludeScope: 'housedoInquiry',
    parser: 'parseHousedoEstate_'
  },
  {
    key: 'HOUSEDO_MYPAGE',
    label: 'ハウスドゥマイページ（希望条件登録）',
    from: 'kikaku2@housedo.co.jp',
    // 同一送信元で入稿エラー通知が毎日2通届くため件名で厳格に絞る。
    // Gmail検索の段階で落とすので、入稿エラーは取得件数を一切消費しない
    gmailQuery: 'subject:"希望条件の登録"',
    subject: /^【希望条件の登録】/,
    require: ['希望条件'],
    exclude: ['入稿エラー'],
    parser: 'parseHousedoMypage_'
  }
];

// ============================================================
// 検索パラメータ
// ============================================================

/** 1ページあたりのスレッド取得数（GmailApp.search の max） */
var MI_PAGE_SIZE = 100;

/** ページングの安全弁。これに達したら未完了として返す（無限ループ防止） */
var MI_MAX_PAGES = 200;

/** 実行時間の予算。GASの6分制限に対して余裕を取る */
var MI_TIME_BUDGET_MS = 4 * 60 * 1000;

/** 定期実行が見る期間。実行失敗や配信遅延を吸収するため1日ではなく2日 */
var MI_RECENT_WINDOW = 'newer_than:2d';

/** バックフィルの既定開始日 */
var MI_BACKFILL_DEFAULT_AFTER = '2026/01/01';

// ============================================================
// エントリポイント
// ============================================================

/**
 * 初回バックフィル。指定日以降を媒体別クエリ＋ページングで全件取得する。
 *
 * 件数上限（MI_MAX_PER_RUN）は使わない。初回取込を黙って50件で打ち切らないため。
 * 実行時間の予算を超えた場合のみ中断し、再開用のcheckpointを返す。
 *
 * @param {string=} afterDate 'yyyy/MM/dd'。省略時は MI_BACKFILL_DEFAULT_AFTER
 * @param {Object=} opt { dryRun, messages, resume, timeBudgetMs }
 * @return {Object} 実行サマリ（checkpoint 付き）
 */
function backfillBuyerMails(afterDate, opt) {
  var options = opt || {};
  var after = afterDate || MI_BACKFILL_DEFAULT_AFTER;

  return runIngest_({
    label: 'backfill',
    dryRun: options.dryRun === true,
    dateFilter: 'after:' + after,
    maxPerRun: 0,                       // 上限なし
    resume: options.resume || null,
    timeBudgetMs: options.timeBudgetMs === undefined ? MI_TIME_BUDGET_MS : options.timeBudgetMs,
    messages: options.messages || null
  });
}

/**
 * 定期実行（5分トリガーの対象はこの関数）。直近だけを媒体別クエリで見る。
 *
 * 件数上限に達した場合は正常完了扱いにせず、truncated: true を返してERRORログを出す。
 *
 * @param {Object=} opt { dryRun, messages, window, timeBudgetMs }
 * @return {Object} 実行サマリ
 */
function ingestRecentBuyerMails(opt) {
  var options = opt || {};

  return runIngest_({
    label: 'recent',
    dryRun: options.dryRun === true,
    dateFilter: options.window || MI_RECENT_WINDOW,
    maxPerRun: options.maxPerRun === undefined ? MI_MAX_PER_RUN : options.maxPerRun,
    resume: null,
    timeBudgetMs: options.timeBudgetMs === undefined ? MI_TIME_BUDGET_MS : options.timeBudgetMs,
    messages: options.messages || null
  });
}

/**
 * 互換用。テストからのメッセージ注入と、明示的な after 指定に使う。
 * 5分トリガーには使わない（トリガーは ingestRecentBuyerMails）。
 *
 * @param {Object=} opt { dryRun, messages, after, maxPerRun }
 */
function ingestBuyerMails(opt) {
  var options = opt || {};

  return runIngest_({
    label: 'legacy',
    dryRun: options.dryRun === true,
    dateFilter: 'after:' + (options.after || MI_BACKFILL_DEFAULT_AFTER),
    maxPerRun: options.maxPerRun === undefined ? MI_MAX_PER_RUN : options.maxPerRun,
    resume: null,
    timeBudgetMs: MI_TIME_BUDGET_MS,
    messages: options.messages || null
  });
}


/**
 * 手動確認用のゼロ引数dryRun。Apps Scriptエディタから直接実行できる。
 *
 * バックフィルと同じ検索方式（媒体別クエリ＋ページング＋message展開）で解析し、
 * 結果をLoggerへ出すだけ。スプレッドシートへの書込みは行わない。
 * Gmailも読むだけで、既読化・ラベル付与・削除は一切行わない。
 */
function dryRunBuyerMails() {
  var r = backfillBuyerMails(MI_BACKFILL_DEFAULT_AFTER, { dryRun: true });

  Logger.log('===== 買い反響メール dryRun =====');
  Logger.log('対象スプレッドシート : ' + MI_ENV.TARGET_SPREADSHEET_ID);
  Logger.log('書込みロック         : MI_ENABLE_WRITE = ' + MI_ENABLE_WRITE);
  Logger.log('検索範囲             : after:' + MI_BACKFILL_DEFAULT_AFTER);
  Logger.log('');

  Logger.log('--- 検索（送信元＋件名の媒体別クエリ）---');
  for (var g = 0; g < r.search.groups.length; g++) {
    var s = r.search.groups[g];
    Logger.log(
      '  ' + s.query + '\n' +
      '      thread=' + s.threadCount +
      ' / 展開message=' + s.messageCount +
      ' / ページ=' + s.pages +
      ' / 完了=' + (s.exhausted ? 'はい' : 'いいえ（打ち切り）') +
      ' / 対象外送信元=' + s.foreignSkipped +
      ' / 期間外=' + s.outOfRangeSkipped
    );
  }
  Logger.log('');

  Logger.log('--- 媒体別の判定結果 ---');
  for (var k = 0; k < MEDIA_REGISTRY.length; k++) {
    var mk = MEDIA_REGISTRY[k].key;
    var b = r.byMedia[mk] || { accepted: 0, rejected: 0, skipped: 0 };
    Logger.log(
      '  ' + MEDIA_REGISTRY[k].label +
      '  解析成功=' + b.accepted +
      ' / 除外=' + b.rejected +
      ' / 既存スキップ=' + b.skipped
    );
  }
  Logger.log('');

  Logger.log('--- 合計 ---');
  Logger.log('  展開message      : ' + r.fetched);
  Logger.log('  除外            : ' + r.rejected);
  Logger.log('  既存スキップ      : ' + r.skipped);
  Logger.log('  新規候補         : ' + r.accepted);
  Logger.log('  06への書込み      : ' + r.written + '（dryRunのため常に0）');
  Logger.log('  truncated       : ' + r.truncated);
  Logger.log('  検索完了         : ' + (r.checkpoint.completed ? 'はい' : 'いいえ（再開が必要）'));
  Logger.log('---------------------------------');

  for (var i = 0; i < r.records.length; i++) {
    var x = r.records[i];
    Logger.log(
      (i + 1) + '. [' + x.mediaLabel + '] ' +
      '問合せ番号=' + (x.inquiryNo || '(空)') + ' / ' +
      '氏名=' + (x.name || '(空)') + ' / ' +
      '電話=' + (x.phone || '(空)') + ' / ' +
      '物件=' + (x.propName || '(なし)')
    );
  }

  if (r.rejectedDetail.length) {
    Logger.log('--------- 除外の内訳 ---------');
    for (var j = 0; j < r.rejectedDetail.length; j++) {
      Logger.log('  ' + r.rejectedDetail[j].reason + ' : ' + r.rejectedDetail[j].subject);
    }
  }

  return r;
}

// ============================================================
// 取込コア
// ============================================================

/**
 * 取込の共通処理。エントリポイントはすべてここを通る。
 * 書込みロック → preflight → 検索 → 媒体判定 → 解析 → 重複判定 → 追記。
 */
function runIngest_(cfg) {
  var dryRun = cfg.dryRun === true;

  // 書込みロック。Gmailを読む前に落とすので、書込みは構造的に到達できない。
  // 常設自動同期（runProdAutoSync）の実行中だけ、そちらの工程ロックで解錠する。
  if (!dryRun && MI_ENABLE_WRITE !== true && !miAutoSyncActive_()) {
    throw new Error(
      '【停止】書込みロックが有効です（MI_ENABLE_WRITE = false）。\n' +
      '解析結果だけ確認するには dryRunBuyerMails() を実行してください。\n' +
      '06へ実際に書き込む場合は MI_ENABLE_WRITE を明示的に true にしてください。'
    );
  }

  // 解析より先にpreflightを通す。ここで落ちれば1セルも書かない
  var pf = preflight06_();
  var known = loadExistingMessageIds_(pf);

  var search;
  var messages;
  if (cfg.messages) {
    messages = cfg.messages;
    search = { groups: [], truncated: false, messages: messages };
  } else {
    search = collectBuyerMails_(cfg.dateFilter, {
      resume: cfg.resume,
      timeBudgetMs: cfg.timeBudgetMs
    });
    messages = search.messages;
  }

  var maxPerRun = (typeof cfg.maxPerRun === 'number' && cfg.maxPerRun > 0) ? cfg.maxPerRun : 0;

  var accepted = [];
  var skipped = [];
  var rejected = [];
  var seenInThisRun = {};
  var byMedia = {};
  var truncated = search.truncated === true;

  function bump_(key, field) {
    if (!byMedia[key]) byMedia[key] = { accepted: 0, rejected: 0, skipped: 0 };
    byMedia[key][field]++;
  }

  for (var i = 0; i < messages.length; i++) {
    // 本文を取りに行く前に、MessageIDだけで取込済かどうかを判定する。
    //
    // getPlainBody() はGmailの1日あたりの読み取り回数を消費する。
    // 先に本文を取ってから重複判定をすると、バックフィル（全期間）を回すたびに
    // 既に06へ入っているメールの本文を全件ダウンロードし直すことになり、
    // 「Service invoked too many times for one day: gmail」で取込が止まる。
    // getId() はスレッド取得済みの情報から返るため、ここでは追加の読み取りが発生しない。
    var seenId = String(messages[i].getId() || '');
    if (seenId && (known[seenId] || seenInThisRun[seenId])) {
      skipped.push({ messageId: seenId, reason: '取込済（MessageID重複）' });
      continue;
    }

    var ctx = toContext_(messages[i]);

    var media = detectMedia_(ctx.sender, ctx.subject, ctx.body);
    if (!media) {
      rejected.push({ messageId: ctx.messageId, subject: ctx.subject, reason: '媒体判定に該当せず' });
      continue;
    }
    if (media.rejected) {
      rejected.push({ messageId: ctx.messageId, subject: ctx.subject, reason: media.reason, media: media.key });
      bump_(media.key, 'rejected');
      continue;
    }

    // MessageID重複判定の予備。上のループ先頭で落ちているはずだが、
    // getId() と解析後の messageId が食い違った場合に備えて残す
    if (known[ctx.messageId] || seenInThisRun[ctx.messageId]) {
      skipped.push({ messageId: ctx.messageId, reason: '取込済（MessageID重複）' });
      bump_(media.key, 'skipped');
      continue;
    }

    var rec;
    try {
      rec = MI_PARSERS[media.parser](ctx);
    } catch (e) {
      rejected.push({ messageId: ctx.messageId, subject: ctx.subject, reason: '解析エラー: ' + e.message, media: media.key });
      bump_(media.key, 'rejected');
      continue;
    }

    rec.messageId = ctx.messageId;
    rec.receivedAt = ctx.date;
    rec.subject = ctx.subject;
    rec.sender = ctx.sender;
    rec.mediaKey = media.key;
    rec.mediaLabel = media.label;

    seenInThisRun[ctx.messageId] = true;
    accepted.push(rec);
    bump_(media.key, 'accepted');

    // 上限に達した場合は正常完了扱いにしない
    if (maxPerRun && accepted.length >= maxPerRun) {
      if (i < messages.length - 1) truncated = true;
      break;
    }
  }

  var written = 0;
  if (!dryRun && accepted.length > 0) {
    written = appendTo06_(accepted, pf);
  }

  var checkpoint = buildCheckpoint_(search, truncated);

  if (truncated) {
    Logger.log(
      'ERROR: [' + cfg.label + '] 取込が上限または時間予算で打ち切られました。' +
      ' 未処理のメールが残っています。' +
      ' accepted=' + accepted.length +
      ' / maxPerRun=' + (maxPerRun || 'なし') +
      ' / 検索完了=' + checkpoint.completed
    );
  }

  return {
    mode: cfg.label,
    dateFilter: cfg.dateFilter,
    fetched: messages.length,
    accepted: accepted.length,
    written: written,
    skipped: skipped.length,
    rejected: rejected.length,
    truncated: truncated,
    checkpoint: checkpoint,
    byMedia: byMedia,
    search: search,
    records: accepted,
    skippedDetail: skipped,
    rejectedDetail: rejected,
    dryRun: dryRun
  };
}

/**
 * 再開用のcheckpointを組み立てる。
 * PropertiesServiceへは保存しない。戻り値として返すだけ。
 * 未完了の場合は resume に渡せる形（グループキー→次のstart）を返す。
 */
function buildCheckpoint_(search, truncated) {
  var groups = [];
  var resume = {};
  var completed = true;

  for (var i = 0; i < search.groups.length; i++) {
    var s = search.groups[i];
    groups.push({
      key: s.key,
      from: s.from,
      gmailQuery: s.gmailQuery,
      query: s.query,
      threadCount: s.threadCount,
      messageCount: s.messageCount,
      pages: s.pages,
      nextStart: s.nextStart,
      exhausted: s.exhausted
    });
    if (!s.exhausted) {
      completed = false;
      resume[s.key] = s.nextStart;
    }
  }

  return {
    completed: completed && !truncated,
    searchCompleted: completed,
    groups: groups,
    resume: completed ? null : resume
  };
}

// ============================================================
// Gmail読み取り（媒体別クエリ＋ページング＋message展開）
// ============================================================

/**
 * 検索グループを作る。送信元＋件名条件が同じ媒体は1回の検索にまとめる。
 * LIFULLのメール型と電話型は同一件名のため、必ず同じグループになる。
 */
function buildSearchGroups_() {
  var groups = [];
  var index = {};

  for (var i = 0; i < MEDIA_REGISTRY.length; i++) {
    var m = MEDIA_REGISTRY[i];
    var gq = m.gmailQuery || '';
    var key = m.from + '|' + gq;

    if (index[key] === undefined) {
      index[key] = groups.length;
      groups.push({
        key: key,
        from: m.from,
        gmailQuery: gq,
        mediaKeys: [m.key],
        labels: [m.label]
      });
    } else {
      groups[index[key]].mediaKeys.push(m.key);
      groups[index[key]].labels.push(m.label);
    }
  }
  return groups;
}

/** 1グループ分のGmail検索クエリを組み立てる */
function buildMediaQuery_(group, dateFilter) {
  var q = 'from:' + group.from;
  if (group.gmailQuery) q += ' ' + group.gmailQuery;
  if (dateFilter) q += ' ' + dateFilter;
  return q;
}

/**
 * 日付条件から「これより古いメッセージは対象外」の基準時刻を求める。
 * thread.getMessages() は期間外のメッセージも返すため、展開後に自前で弾く。
 */
function parseAfterMillis_(dateFilter) {
  if (!dateFilter) return 0;

  var a = String(dateFilter).match(/after:(\d{4})\/(\d{1,2})\/(\d{1,2})/);
  if (a) return new Date(Number(a[1]), Number(a[2]) - 1, Number(a[3])).getTime();

  var n = String(dateFilter).match(/newer_than:(\d+)([dmy])/);
  if (n) {
    var v = Number(n[1]);
    var unit = n[2];
    var ms = unit === 'd' ? 86400000 : (unit === 'm' ? 30 * 86400000 : 365 * 86400000);
    // 実行遅延で取りこぼさないよう1時間の余裕を持たせる
    return Date.now() - (v * ms) - 3600000;
  }
  return 0;
}

/**
 * 1グループを0件になるまでページングして取得し、thread を message へ全件展開する。
 *
 * thread.getMessages() は自社の返信や期間外のメッセージも含むため、
 *   ・送信元が一致しないもの
 *   ・期間外のもの
 * を展開後に除外する。件数は戻り値へ残す。
 */
function searchGroupMessages_(group, dateFilter, opt) {
  var options = opt || {};
  var pageSize = options.pageSize || MI_PAGE_SIZE;
  var maxPages = options.maxPages || MI_MAX_PAGES;
  var start = options.start || 0;
  var budget = options.timeBudgetMs || 0;
  var startedAt = options.startedAt || Date.now();

  var query = buildMediaQuery_(group, dateFilter);
  var afterMs = parseAfterMillis_(dateFilter);

  var messages = [];
  var seen = {};
  var threadCount = 0;
  var pages = 0;
  var exhausted = false;
  var foreignSkipped = 0;
  var outOfRangeSkipped = 0;

  while (pages < maxPages) {
    if (budget && (Date.now() - startedAt) > budget) break;   // exhausted は false のまま

    var threads = GmailApp.search(query, start, pageSize);
    pages++;

    if (!threads || threads.length === 0) { exhausted = true; break; }
    threadCount += threads.length;

    // スレッドごとの個別呼出しは日次Gmail上限を消費するため、ページ単位で一括取得する。
    var messageBatches = GmailApp.getMessagesForThreads(threads);
    for (var t = 0; t < threads.length; t++) {
      var mm = messageBatches[t] || [];
      for (var k = 0; k < mm.length; k++) {
        var msg = mm[k];
        var id = msg.getId();
        if (seen[id]) continue;
        seen[id] = true;

        if (extractAddress_(msg.getFrom()) !== group.from) { foreignSkipped++; continue; }
        if (afterMs && msg.getDate().getTime() < afterMs) { outOfRangeSkipped++; continue; }

        messages.push(msg);
      }
    }

    start += threads.length;
    if (threads.length < pageSize) { exhausted = true; break; }
  }

  return {
    key: group.key,
    from: group.from,
    gmailQuery: group.gmailQuery,
    query: query,
    messages: messages,
    threadCount: threadCount,
    messageCount: messages.length,
    pages: pages,
    nextStart: start,
    exhausted: exhausted,
    foreignSkipped: foreignSkipped,
    outOfRangeSkipped: outOfRangeSkipped
  };
}

/**
 * 全媒体を媒体別に検索して1つのメッセージ配列にまとめる。
 * 媒体ごとに取得枠が独立するため、ノイズの多い媒体が他媒体を圧迫しない。
 */
function collectBuyerMails_(dateFilter, opt) {
  var options = opt || {};
  var groups = buildSearchGroups_();
  var startedAt = Date.now();

  var out = [];
  var stats = [];
  var seenId = {};
  var truncated = false;

  for (var g = 0; g < groups.length; g++) {
    var resumeStart = (options.resume && options.resume[groups[g].key]) || 0;

    var r = searchGroupMessages_(groups[g], dateFilter, {
      start: resumeStart,
      startedAt: startedAt,
      timeBudgetMs: options.timeBudgetMs
    });

    stats.push(r);
    if (!r.exhausted) truncated = true;

    for (var m = 0; m < r.messages.length; m++) {
      var id = r.messages[m].getId();
      if (seenId[id]) continue;
      seenId[id] = true;
      out.push(r.messages[m]);
    }
  }

  return { messages: out, groups: stats, truncated: truncated };
}

/**
 * 件名条件を付けない監査用クエリ。
 *
 * 取込には使わない。媒体が件名を変更した場合、件名で絞る通常の検索からは
 * 黙って消えてしまうため、定期的にこのクエリで拾い漏れを点検するために使う。
 */
function buildGmailQuery_(afterDate) {
  var parts = [];
  for (var i = 0; i < MEDIA_REGISTRY.length; i++) {
    parts.push('from:' + MEDIA_REGISTRY[i].from);
  }
  var uniq = [];
  for (var j = 0; j < parts.length; j++) {
    if (uniq.indexOf(parts[j]) === -1) uniq.push(parts[j]);
  }
  var q = '{' + uniq.join(' ') + '}';
  if (afterDate) q += ' after:' + afterDate;
  return q;
}

/** 互換用。注入されたメッセージがあればそれを、無ければ媒体別検索の結果を返す */
function fetchBuyerMails_(options) {
  if (options && options.messages) return options.messages;
  var dateFilter = options && options.dateFilter
    ? options.dateFilter
    : ('after:' + ((options && options.after) || MI_BACKFILL_DEFAULT_AFTER));
  return collectBuyerMails_(dateFilter, options || {}).messages;
}

/** GmailMessage → 解析用の素の値へ */
function toContext_(msg) {
  return {
    messageId: msg.getId(),
    subject: msg.getSubject(),
    sender: extractAddress_(msg.getFrom()),
    date: msg.getDate(),
    body: msg.getPlainBody()
  };
}

/** "名前 <a@b.jp>" → "a@b.jp" */
function extractAddress_(from) {
  var m = String(from || '').match(/<([^>]+)>/);
  return (m ? m[1] : String(from || '')).trim().toLowerCase();
}
// ============================================================
// 媒体判定
// ============================================================

/**
 * exclude の判定範囲を切り出す関数群。
 * 定型ヘッダ・フッタを判定対象から外したい媒体だけがここを使う。
 */
var MI_SCOPE_EXTRACTORS = {
  housedoInquiry: function (body) {
    var f = parseBracketFields_(body);
    return f['お問い合わせ内容'] || '';
  }
};

/**
 * @return {Object|null} 一致した媒体定義。除外の場合 {rejected:true, reason}
 */
function detectMedia_(sender, subject, body) {
  var from = String(sender || '').toLowerCase();
  var subj = String(subject || '');
  var text = String(body || '');
  var matchedButRejected = null;

  for (var i = 0; i < MEDIA_REGISTRY.length; i++) {
    var m = MEDIA_REGISTRY[i];
    if (m.from !== from) continue;
    if (m.subject && !m.subject.test(subj)) continue;

    var ok = true;
    for (var r = 0; r < m.require.length; r++) {
      if (text.indexOf(m.require[r]) === -1) { ok = false; break; }
    }
    if (!ok) continue;

    var scopeText = (m.excludeScope && MI_SCOPE_EXTRACTORS[m.excludeScope])
      ? MI_SCOPE_EXTRACTORS[m.excludeScope](text)
      : text;

    for (var e = 0; e < m.exclude.length; e++) {
      if (scopeText.indexOf(m.exclude[e]) !== -1 || subj.indexOf(m.exclude[e]) !== -1) {
        matchedButRejected = {
          rejected: true,
          key: m.key,
          reason: '除外語に該当（' + m.exclude[e] + '）'
        };
        ok = false;
        break;
      }
    }
    if (!ok) continue;

    return m;
  }
  return matchedButRejected;
}

// ============================================================
// 共通ユーティリティ
// ============================================================

/** 全角英数記号 → 半角 */
function toHalfWidth_(s) {
  if (s === null || s === undefined) return '';
  return String(s)
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
    })
    .replace(/[！-～]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
    })
    .replace(/　/g, ' ')
    .replace(/／/g, '/')
    .replace(/：/g, ':')
    .replace(/．/g, '.')
    .replace(/－/g, '-')
    .replace(/ー/g, '-');
}

/** 電話番号を数字のみへ正規化。取得できなければ空文字 */
function normalizePhone_(s) {
  if (!s) return '';
  var t = toHalfWidth_(String(s)).replace(/[^0-9]/g, '');
  return t;
}

/** 「1,000万円」「1180万円」「３２８０万円」→ 円の数値。不能なら空文字 */
function normalizePrice_(s) {
  if (!s) return '';
  var t = toHalfWidth_(String(s)).replace(/[,\s]/g, '');
  var m = t.match(/([0-9]+(?:\.[0-9]+)?)億/);
  var total = 0;
  var hit = false;
  if (m) { total += parseFloat(m[1]) * 100000000; hit = true; t = t.replace(m[0], ''); }
  var m2 = t.match(/([0-9]+(?:\.[0-9]+)?)万円?/);
  if (m2) { total += parseFloat(m2[1]) * 10000; hit = true; }
  if (!hit) {
    var m3 = t.match(/([0-9]+)円/);
    if (m3) { total = parseInt(m3[1], 10); hit = true; }
  }
  return hit ? Math.round(total) : '';
}

/** 「77.83m2」「41.16㎡（12.45坪）」→ 77.83 / 41.16。不能なら空文字 */
function normalizeArea_(s) {
  if (!s) return '';
  var t = toHalfWidth_(String(s));
  var m = t.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:m2|㎡|m²)/i);
  return m ? parseFloat(m[1]) : '';
}

/** 「-」「‐」「未入力」等を空文字として扱う */
function blankIfDash_(s) {
  var t = String(s === null || s === undefined ? '' : s).trim();
  if (t === '-' || t === '‐' || t === '－' || t === 'ー') return '';
  return t;
}

/** 行頭の空白・全角空白・罫線記号を落とす */
function stripLead_(line) {
  return String(line).replace(/^[\s　=＝■◆◇★☆]+/, '');
}

/**
 * 「ラベル：値」形式の本文を解析する。
 * 同一行に複数ラベルが連結する場合（LIFULLの お買いかえ＋お問合せ内容）も分解する。
 *
 * @param {string} body       本文
 * @param {Array<string>} labels 拾うラベル名
 * @param {RegExp=} stopAt    ここに一致した行以降は読まない
 * @return {Object} { ラベル: [値, ...] }
 */
function parseLabeled_(body, labels, stopAt) {
  var result = {};
  // 長いラベルから先に照合する（物件番号 と 自社管理番号 の取り違え防止）
  var sorted = labels.slice().sort(function (a, b) { return b.length - a.length; });
  var lines = String(body).split(/\r\n|\r|\n/);
  var lastLabel = null;

  for (var i = 0; i < lines.length; i++) {
    var raw = lines[i];
    if (stopAt && stopAt.test(raw)) break;

    var line = stripLead_(raw);
    if (line === '') { lastLabel = null; continue; }

    var found = findLabels_(line, sorted);

    if (found.length === 0) {
      // 直前のラベルの値が次行へ折り返しているケース（LIFULLの備考など）
      if (lastLabel && result[lastLabel] && result[lastLabel].length > 0) {
        var idx = result[lastLabel].length - 1;
        result[lastLabel][idx] = (result[lastLabel][idx] + '\n' + line).trim();
      }
      continue;
    }

    for (var f = 0; f < found.length; f++) {
      var cur = found[f];
      var valueEnd = (f + 1 < found.length) ? found[f + 1].start : line.length;
      var value = line.substring(cur.valueStart, valueEnd).trim();
      if (!result[cur.label]) result[cur.label] = [];
      result[cur.label].push(value);
      lastLabel = cur.label;
    }
  }
  return result;
}

/** 1行の中に現れるラベルの位置を左から順に返す */
function findLabels_(line, sortedLabels) {
  var found = [];
  var pos = 0;
  while (pos < line.length) {
    var best = null;
    for (var i = 0; i < sortedLabels.length; i++) {
      var lab = sortedLabels[i];
      var at = line.indexOf(lab + '：', pos);
      var at2 = line.indexOf(lab + ':', pos);
      var use = -1;
      var sepLen = 0;
      if (at !== -1 && (at2 === -1 || at <= at2)) { use = at; sepLen = 1; }
      else if (at2 !== -1) { use = at2; sepLen = 1; }
      if (use === -1) continue;
      if (best === null || use < best.start) {
        best = { label: lab, start: use, valueStart: use + lab.length + sepLen };
      }
    }
    if (best === null) break;
    found.push(best);
    pos = best.valueStart;
  }
  return found;
}

/** parseLabeled_ の結果から先頭1件を取り出す */
function first_(map, label) {
  var v = map[label];
  if (!v || v.length === 0) return '';
  return blankIfDash_(v[0]);
}

/** parseLabeled_ の結果を全件連結する */
function joinAll_(map, label, sep) {
  var v = map[label];
  if (!v || v.length === 0) return '';
  var out = [];
  for (var i = 0; i < v.length; i++) {
    var t = blankIfDash_(v[i]);
    if (t !== '' && out.indexOf(t) === -1) out.push(t);
  }
  return out.join(sep || '、');
}

/**
 * 物件種別に応じて採用する面積を選ぶ。
 *   戸建 → 建物面積 / マンション → 専有面積 / 土地 → 土地面積
 */
function pickArea_(kind, areas) {
  var k = String(kind || '');
  if (/土地/.test(k)) return normalizeArea_(areas.land);
  if (/マンション/.test(k)) return normalizeArea_(areas.exclusive || areas.building);
  if (/戸建/.test(k)) return normalizeArea_(areas.building);
  // 判定不能時は単一値があればそれを使う
  return normalizeArea_(areas.building || areas.exclusive || areas.land);
}

// ============================================================
// 媒体別パーサ
// ============================================================

var MI_LIFULL_LABELS = [
  '物件種別', '物件名', '価格', '所在地', '交通', '面積', '間取',
  '物件番号', '自社管理番号', '問合せ番号', '名前', 'メールアドレス',
  '電話番号', 'お買いかえ', 'お問合せ内容', '備考', '発信者番号',
  '着信日時', '通話時間'
];

var MI_LIFULL_STOP = /LIFULL HOME'Sではお客様からのお問合せについて|無料で営業ノウハウ資料|LINE公式アカウント|サポートデスク/;

/** LIFULL HOME'S メール問合せ型 */
function parseLifullMail_(ctx) {
  var map = parseLabeled_(ctx.body, MI_LIFULL_LABELS, MI_LIFULL_STOP);
  var kind = first_(map, '物件種別');

  var content = joinAll_(map, 'お問合せ内容');
  var note = first_(map, '備考');
  if (note) content = content ? (content + '／備考:' + note) : ('備考:' + note);

  return {
    inquiryNo: first_(map, '問合せ番号'),
    name: first_(map, '名前'),
    phone: normalizePhone_(first_(map, '電話番号')),
    email: first_(map, 'メールアドレス'),
    content: content,
    tradeIn: first_(map, 'お買いかえ'),
    propKind: kind,
    propName: first_(map, '物件名'),
    price: normalizePrice_(first_(map, '価格')),
    address: first_(map, '所在地'),
    access: first_(map, '交通'),
    area: normalizeArea_(first_(map, '面積')),
    layout: first_(map, '間取'),
    propNo: first_(map, '物件番号'),
    ownNo: first_(map, '自社管理番号'),
    propUrl: matchFirst_(ctx.body, /https:\/\/www\.homes\.co\.jp\/[a-z]+\/b-[0-9]+\//),
    userPassUrl: matchFirst_(ctx.body, /https:\/\/userpass\.homes\.jp\/customer\/detail\/[0-9]+/)
  };
}

/**
 * LIFULL HOME'S 電話問合せ型。
 * 構造上、氏名とメールアドレスが存在しない。電話番号は「発信者番号」に入る。
 * 問合せ番号の桁数体系がメール型（8桁）と異なる（9桁）が、媒体側の実値なので加工しない。
 */
function parseLifullPhone_(ctx) {
  var map = parseLabeled_(ctx.body, MI_LIFULL_LABELS, MI_LIFULL_STOP);
  var kind = first_(map, '物件種別');

  return {
    inquiryNo: first_(map, '問合せ番号'),
    name: '',
    phone: normalizePhone_(first_(map, '発信者番号')),
    email: '',
    content: '電話問合せ（通話成立）',
    tradeIn: '',
    propKind: kind,
    propName: first_(map, '物件名'),
    price: normalizePrice_(first_(map, '価格')),
    address: first_(map, '所在地'),
    access: first_(map, '交通'),
    area: normalizeArea_(first_(map, '面積')),
    layout: first_(map, '間取'),
    propNo: first_(map, '物件番号'),
    ownNo: first_(map, '自社管理番号'),
    propUrl: matchFirst_(ctx.body, /https:\/\/www\.homes\.co\.jp\/[a-z]+\/b-[0-9]+\//),
    userPassUrl: ''
  };
}

var MI_JDS_LABELS = [
  '連番', 'お問合せ企画', 'お問合せ日時', '物件種別', '物件コード', '物件名',
  '貴社物件コード', '最寄り駅', 'バス／歩', '所在地', '価格', '間取り',
  '建物面積', '土地面積', '専有面積', '物件詳細画面',
  '氏名（漢字）', '氏名（カナ）', '郵便番号', '住所', 'メールアドレス',
  '電話番号', 'ＦＡＸ番号', '希望連絡方法', 'お問合せ内容コメント', 'お問合せ内容'
];

/** SUUMO JDS反響 */
function parseJds_(ctx) {
  var map = parseLabeled_(ctx.body, MI_JDS_LABELS, /※このメールは（株）リクルート/);
  var kind = first_(map, '物件種別');

  var content = joinAll_(map, 'お問合せ内容');
  var comment = first_(map, 'お問合せ内容コメント');
  if (comment) content = content ? (content + '／' + comment) : comment;

  return {
    inquiryNo: first_(map, '連番'),
    name: first_(map, '氏名（漢字）'),
    phone: normalizePhone_(first_(map, '電話番号')),
    email: first_(map, 'メールアドレス'),
    content: content,
    tradeIn: '',
    propKind: kind,
    propName: first_(map, '物件名'),
    price: normalizePrice_(first_(map, '価格')),
    address: first_(map, '所在地'),
    access: first_(map, '最寄り駅'),
    area: pickArea_(kind, {
      building: first_(map, '建物面積'),
      exclusive: first_(map, '専有面積'),
      land: first_(map, '土地面積')
    }),
    layout: first_(map, '間取り'),
    propNo: first_(map, '物件コード'),
    ownNo: first_(map, '貴社物件コード'),
    propUrl: first_(map, '物件詳細画面') || matchFirst_(ctx.body, /https:\/\/suumo\.jp\/jj\/bukken\/shosai\/[^\s]+/),
    userPassUrl: ''
  };
}

var MI_TOUR_LABELS = [
  '受付日時', 'お問い合わせ企画', '予約ID', '予約状況', '案内日時', '集合場所',
  '物件種別', '物件コード', '物件名', '貴社物件コード', '所在地', '価格',
  '氏名（漢字）', '氏名（カナ）', '郵便番号', '住所', 'メールアドレス',
  '電話番号', '連絡事項'
];

/**
 * SUUMO 見学予約。
 * 区切り線と次のラベルが改行なしで連結する（"=====見学予約内容\n=====予約ID：..."）ため、
 * stripLead_ で行頭の "=" を落としてから解析する。
 * 案内日時はSTEP2で01の内覧予定日に反映するため、問合せ内容へ保持する（06に専用列が無いため）。
 */
function parseSuumoTour_(ctx) {
  var map = parseLabeled_(ctx.body, MI_TOUR_LABELS, /※このメールアドレスは送信専用です/);
  var kind = first_(map, '物件種別');
  var propCode = first_(map, '物件コード');

  var content = '見学予約';
  var when = first_(map, '案内日時');
  var place = first_(map, '集合場所');
  if (when) content += '／案内日時:' + when;
  if (place) content += '／集合場所:' + place;

  return {
    inquiryNo: first_(map, '予約ID'),
    name: first_(map, '氏名（漢字）'),
    phone: normalizePhone_(first_(map, '電話番号')),
    email: first_(map, 'メールアドレス'),
    content: content,
    tradeIn: '',
    propKind: kind,
    propName: first_(map, '物件名'),
    price: normalizePrice_(first_(map, '価格')),
    address: first_(map, '所在地'),
    access: '',
    area: '',
    layout: '',
    propNo: propCode,
    ownNo: first_(map, '貴社物件コード'),
    propUrl: buildSuumoUrl_(kind, propCode),
    userPassUrl: ''
  };
}

/** 壊れたSUUMO URLの代わりに物件コードから正規形を組み立てる */
function buildSuumoUrl_(kind, propCode) {
  if (!MI_RECONSTRUCT_SUUMO_URL) return '';
  if (!propCode) return '';
  var bs = MI_SUUMO_BS[String(kind || '').trim()];
  if (!bs) return '';
  return 'https://suumo.jp/jj/bukken/shosai/JJ010FJ100/?ar=060&bs=' + bs + '&nc=' + propCode;
}

/**
 * HouseDo.com / DO SEARCH。
 * 「[ラベル]」が単独行、値が次行以降という形式。
 * 電話番号のフィールドが存在しない。問合せ番号も採番されないため空欄のままとする。
 * 物件情報は自由文中にあり、URLは全角かつ行折り返しで分断される。
 */
function parseHousedoCom_(ctx) {
  var fields = parseBracketFields_(ctx.body);
  var inquiry = fields['お問い合わせ内容'] || '';

  var prop = extractHousedoProperty_(inquiry);

  return {
    inquiryNo: '',            // 媒体側に採番が無い。人工IDは作らない
    name: (fields['氏名'] || '').replace(/\s+/g, ' ').trim(),
    phone: '',                // 媒体仕様として存在しない
    email: fields['メールアドレス'] || '',
    content: inquiry.replace(/\s*\n\s*/g, ' ').trim(),
    tradeIn: '',
    propKind: '',
    propName: prop.name,
    price: prop.price,
    address: '',
    access: '',
    area: '',
    layout: '',
    propNo: '',
    ownNo: '',
    propUrl: prop.url,
    userPassUrl: ''
  };
}

/** 「[ラベル]\n値」形式を解析する */
function parseBracketFields_(body) {
  var lines = String(body).split(/\r\n|\r|\n/);
  var out = {};
  var cur = null;
  var buf = [];
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    var m = line.match(/^\s*\[([^\]]+)\]\s*$/);
    if (m) {
      if (cur) out[cur] = buf.join('\n').trim();
      cur = m[1];
      buf = [];
      continue;
    }
    if (/^={5,}$/.test(line.trim()) || /DO NETWORK/.test(line)) {
      if (cur) { out[cur] = buf.join('\n').trim(); cur = null; buf = []; }
      continue;
    }
    if (cur) buf.push(line);
  }
  if (cur) out[cur] = buf.join('\n').trim();
  return out;
}

/** HouseDo自由文から物件名・価格・URLを取り出す */
function extractHousedoProperty_(text) {
  var half = toHalfWidth_(text);
  var result = { name: '', price: '', url: '' };

  // 「高野泉町（一乗寺駅） ３２８０万円」のように 物件名＋価格 が1行に入る
  var lines = half.split(/\r\n|\r|\n/);
  for (var i = 0; i < lines.length; i++) {
    var m = lines[i].match(/^(.+?)\s*([0-9,]+万円)\s*$/);
    if (m && !/^https?:/.test(lines[i])) {
      result.name = m[1].trim();
      result.price = normalizePrice_(m[2]);
      break;
    }
  }

  // URLは全角かつ折り返しで分断されるため、http以降を行連結して復元する
  var idx = half.indexOf('http');
  if (idx !== -1) {
    var rest = half.substring(idx).split(/\r\n|\r|\n/);
    var url = '';
    for (var j = 0; j < rest.length; j++) {
      var seg = rest[j].trim();
      if (seg === '' || /^by\s/i.test(seg) || /^[（(]/.test(seg)) break;
      if (j > 0 && /\s/.test(seg)) break;
      url += seg;
    }
    result.url = url;
  }
  return result;
}

/**
 * ハウスドゥマイページ 希望条件登録。
 * 問合せ物件が存在しない。物件系の列はすべて空欄になる。
 * 希望条件はSTEP2で01/04へ引き渡すため問合せ内容へ保持する（06に専用列が無いため）。
 */
/**
 * ブラケット項目の値から先頭の非空行だけを取る。
 * [電話番号] は値の次行に「※ご連絡可能な時間帯」という注記が入るため、
 * そのまま使うと電話番号に注記が混ざる。
 */
function firstLine_(s) {
  var lines = String(s === null || s === undefined ? '' : s).split(/\r\n|\r|\n/);
  for (var i = 0; i < lines.length; i++) {
    var v = lines[i].trim();
    if (v !== '') return v;
  }
  return '';
}

/**
 * ハウスドゥ「物件お問い合わせ」（DO SEARCH / HouseDo.com）。
 *
 * fc_customer の「お問い合わせ」とは本文構成が別物で、
 * 物件情報も顧客情報もブラケット項目として独立して並ぶ。
 * parseHousedoCom_ は本文中に「物件名 価格万円」が1行で入る前提なので流用できない
 * （流用すると電話番号と物件情報が全部空になる）。
 *
 * 取り扱いの注意
 *   [電話番号]     値の次行に注記が入るので先頭行だけ取る
 *   [所在地]       1行目が郵便番号、2行目以降が住所
 *   [業者電話番号] 売主・元付業者の番号。顧客の電話として絶対に使わない
 *   [物件番号]     06のQ列（物件番号）へそのまま入れる。
 *                  自社管理番号と同一かは媒体仕様として確認できていないため
 *                  R列（自社管理番号）には入れない（物件キーを誤って統合しないため）
 */
function parseHousedoEstate_(ctx) {
  var f = parseBracketFields_(ctx.body);

  var parts = [];
  if (String(f['お問い合わせ内容'] || '').trim() !== '') parts.push(f['お問い合わせ内容']);
  if (String(f['ご質問やご要望はございますか？'] || '').trim() !== '') {
    parts.push(f['ご質問やご要望はございますか？']);
  }
  var inquiry = parts.join(' / ');

  // [所在地] は「郵便番号\n住所」。数字だけの行は郵便番号として捨てる
  var address = '';
  var addrLines = String(f['所在地'] || '').split(/\r\n|\r|\n/);
  for (var i = 0; i < addrLines.length; i++) {
    var line = addrLines[i].trim();
    if (line === '' || /^[0-9-]+$/.test(line)) continue;
    address = line;
    break;
  }

  return {
    inquiryNo: '',                                  // 媒体側に採番が無い。人工IDは作らない
    name: (f['氏名'] || '').replace(/\s+/g, ' ').trim(),
    phone: normalizePhone_(firstLine_(f['電話番号'])),
    email: firstLine_(f['メールアドレス']),
    content: inquiry.replace(/\s*\n\s*/g, ' ').trim(),
    tradeIn: '',
    propKind: firstLine_(f['物件種別']),
    propName: firstLine_(f['物件名']),
    price: normalizePrice_(f['価格']),
    address: address,
    access: '',
    area: '',
    layout: '',
    propNo: firstLine_(f['物件番号']),
    ownNo: '',
    propUrl: '',
    userPassUrl: ''
  };
}

function parseHousedoMypage_(ctx) {
  var f = parseKakkoFields_(ctx.body);

  var wants = [];
  var lines = String(ctx.body).split(/\r\n|\r|\n/);
  for (var i = 0; i < lines.length; i++) {
    var m = lines[i].match(/^\s*・(.+)$/);
    if (m) wants.push(m[1].trim());
  }

  var content = '希望条件登録';
  if (wants.length) content += '／' + wants.join('、');
  if (f['都道府県'] || f['エリア']) {
    content += '／希望エリア:' + [f['都道府県'], f['エリア']].filter(Boolean).join(' ');
  }

  return {
    inquiryNo: '',            // 媒体側に採番が無い。人工IDは作らない
    name: (f['氏名'] || '').replace(/\s+/g, ' ').trim(),
    phone: normalizePhone_(f['電話番号']),
    email: f['メールアドレス'] || '',
    content: content,
    tradeIn: '',
    propKind: '',
    propName: '',
    price: '',
    address: '',
    access: '',
    area: '',
    layout: '',
    propNo: '',
    ownNo: '',
    propUrl: '',
    userPassUrl: ''
  };
}

/** 「【ラベル】 値」形式を解析する */
function parseKakkoFields_(body) {
  var out = {};
  var lines = String(body).split(/\r\n|\r|\n/);
  for (var i = 0; i < lines.length; i++) {
    var m = lines[i].match(/^\s*【([^】]+)】\s*(.*)$/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

/** 正規表現の最初の一致を返す */
function matchFirst_(text, re) {
  var m = String(text).match(re);
  return m ? m[0] : '';
}

/** parser名 → 関数 */
var MI_PARSERS = {
  parseAthomeMail_: parseAthomeMail_,
  parseLifullMail_: parseLifullMail_,
  parseLifullPhone_: parseLifullPhone_,
  parseJds_: parseJds_,
  parseSuumoTour_: parseSuumoTour_,
  parseHousedoCom_: parseHousedoCom_,
  parseHousedoEstate_: parseHousedoEstate_,
  parseHousedoMypage_: parseHousedoMypage_
};

// ============================================================
// 06 への読み書き（STEP1が触れる唯一のシート）
// ============================================================

/**
 * 環境ガード。許可されたスプレッドシート以外は開かない。
 * openById へ渡すIDは MI_ENV.TARGET_SPREADSHEET_ID の1箇所だけに集約する。
 */
function assertTargetSpreadsheet_() {
  var target = MI_ENV.TARGET_SPREADSHEET_ID;

  if (!target) {
    throw new Error('【停止】MI_ENV.TARGET_SPREADSHEET_ID が未設定です。');
  }
  if (target === MI_ENV.PRODUCTION_SPREADSHEET_ID && !MI_ENV.ALLOW_PRODUCTION) {
    throw new Error(
      '【停止】本番スプレッドシートは許可されていません。\n' +
      '対象: ' + target + '\n' +
      '本番で動かすには MI_ENV.ALLOW_PRODUCTION を明示的に true にしてください。'
    );
  }

  var ss = SpreadsheetApp.openById(target);
  var id = ss.getId();
  if (id !== target) {
    throw new Error('【停止】開いたスプレッドシートIDが一致しません。現在: ' + id + ' / 許可: ' + target);
  }
  if (id === MI_ENV.PRODUCTION_SPREADSHEET_ID && !MI_ENV.ALLOW_PRODUCTION) {
    throw new Error('【停止】本番スプレッドシートを開こうとしました。');
  }
  return ss;
}

/**
 * 書込み前preflight。ここを通らない限り1セルも書かない。
 *
 * 確認するのは3点だけ。
 *   1. 対象スプレッドシートIDが許可されたものか
 *   2. 06_メール取込原本 が存在するか
 *   3. 23列ヘッダが完全一致するか
 *
 * どれか1つでも満たさなければ例外で停止する。
 * シート作成・列追加・列移動・clear は一切行わない。
 *
 * @return {Object} { sheet, headerRow }
 */
function preflight06_() {
  var ss = assertTargetSpreadsheet_();

  var sh = ss.getSheetByName(MI_SHEET_06);
  if (!sh) {
    throw new Error(
      '【停止】シートが存在しません: ' + MI_SHEET_06 + '\n' +
      'シートは自動作成しません。手動で用意してください。'
    );
  }

  var headerRow = find06Header_(sh);
  if (headerRow === 0) {
    throw new Error(
      '【停止】' + MI_SHEET_06 + ' のヘッダ行が見つかりません。\n' +
      '1行目から20行目までに「受信日時 … MessageID」の見出し行が必要です。'
    );
  }

  var header = sh.getRange(headerRow, 1, 1, MI_COL_06.length).getValues()[0];
  for (var i = 0; i < MI_COL_06.length; i++) {
    var actual = String(header[i] === null || header[i] === undefined ? '' : header[i]).trim();
    if (actual !== MI_COL_06[i]) {
      throw new Error(
        '【停止】列' + (i + 1) + 'のヘッダが一致しません。\n' +
        '期待: ' + MI_COL_06[i] + ' / 実際: ' + actual + '\n' +
        '列の追加・移動・改名は行いません。'
      );
    }
  }

  var lastCol = sh.getLastColumn();
  if (lastCol > MI_COL_06.length) {
    var extra = sh.getRange(headerRow, MI_COL_06.length + 1, 1, lastCol - MI_COL_06.length).getValues()[0];
    for (var e = 0; e < extra.length; e++) {
      if (String(extra[e] || '').trim() !== '') {
        throw new Error(
          '【停止】24列目以降に見出しがあります（列' + (MI_COL_06.length + 1 + e) + ': ' + extra[e] + '）。\n' +
          '想定は23列です。列構成が変わっている可能性があるため停止します。'
        );
      }
    }
  }

  return { sheet: sh, headerRow: headerRow };
}

/** 06のヘッダ行を検出する（先頭に空行・見出し行があるため走査する） */
function find06Header_(sh) {
  var last = sh.getLastRow();
  var scan = Math.min(last, 20);
  if (scan === 0) return 0;
  var values = sh.getRange(1, 1, scan, MI_COL_06.length).getValues();
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0]).trim() === MI_COL_06[0] &&
        String(values[i][20]).trim() === 'MessageID') {
      return i + 1;
    }
  }
  return 0;
}

/** 06に既にあるMessageIDを集める。preflightを通過した情報だけを使う */
function loadExistingMessageIds_(pf) {
  var sh = pf.sheet;
  var headerRow = pf.headerRow;
  var map = {};

  var last = sh.getLastRow();
  if (last <= headerRow) return map;

  var n = last - headerRow;
  var ids = sh.getRange(headerRow + 1, 21, n, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    var id = String(ids[i][0] || '').trim();
    if (id) map[id] = true;
  }
  return map;
}

/** 解析結果 → 06の23列 */
function toRow06_(rec) {
  return [
    formatDateTime_(rec.receivedAt),
    rec.subject,
    rec.sender,
    String(rec.inquiryNo || ''),   // D列。数値化させないため必ず文字列で渡す
    rec.name || '',
    String(rec.phone || ''),       // F列。同上
    rec.email || '',
    rec.content || '',
    rec.tradeIn || '',
    rec.propKind || '',
    rec.propName || '',
    rec.price === 0 ? 0 : (rec.price || ''),
    rec.address || '',
    rec.access || '',
    rec.area === 0 ? 0 : (rec.area || ''),
    rec.layout || '',
    rec.propNo || '',
    rec.ownNo || '',
    rec.propUrl || '',
    rec.userPassUrl || '',
    rec.messageId,
    MI_STATUS_NEW,
    ''   // 顧客IDはSTEP2で採番する。STEP1では必ず空欄
  ];
}

function formatDateTime_(d) {
  if (!d) return '';
  return Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');
}

/**
 * 06の末尾へ追記する。STEP1で書き込むのはここだけ。
 * preflightを通過した結果を必ず受け取る（単独では呼べない）。
 */
function appendTo06_(records, pf) {
  if (!records || records.length === 0) return 0;

  // 二重ロック。ingestBuyerMails を経由せず直接呼ばれても書き込まない
  if (MI_ENABLE_WRITE !== true && !miAutoSyncActive_()) {
    throw new Error('【停止】書込みロックが有効です（MI_ENABLE_WRITE = false）。');
  }
  if (!pf || !pf.sheet || !pf.headerRow) {
    throw new Error('【停止】preflight未通過のため書き込みません。');
  }
  if (pf.sheet.getName() !== MI_SHEET_06) {
    throw new Error('【停止】書込み先が ' + MI_SHEET_06 + ' ではありません: ' + pf.sheet.getName());
  }

  var sh = pf.sheet;
  var rows = [];
  for (var i = 0; i < records.length; i++) rows.push(toRow06_(records[i]));

  var startRow = Math.max(sh.getLastRow(), pf.headerRow) + 1;

  // 値を入れる前に書式を確定させる。順序が逆だと先頭0が落ちる
  ensureTextColumns_(sh, startRow, rows.length);

  sh.getRange(startRow, 1, rows.length, MI_COL_06.length).setValues(rows);
  return rows.length;
}

/**
 * 問合せ番号と電話番号の列を書式なしテキスト（@）に固定する。
 *
 * setValues より前に呼ぶこと。書式が「自動」のままだと
 * '0143284357' が数値 143284357 に、'09083768144' が 9083768144 になる。
 *
 * 変更するのは対象2列の表示書式だけで、値・列構成・他の列には触れない。
 */
function ensureTextColumns_(sh, startRow, numRows) {
  if (!numRows || numRows < 1) return;
  for (var i = 0; i < MI_TEXT_COLUMNS.length; i++) {
    sh.getRange(startRow, MI_TEXT_COLUMNS[i], numRows, 1).setNumberFormat('@');
  }
}

// ============================================================
// テスト用エクスポート（GAS実行時は module が未定義のため無視される）
// ============================================================
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    MEDIA_REGISTRY: MEDIA_REGISTRY,
    MI_COL_06: MI_COL_06,
    MI_ENV: MI_ENV,
    MI_FORBIDDEN_SHEETS: MI_FORBIDDEN_SHEETS,
    assertTargetSpreadsheet_: assertTargetSpreadsheet_,
    preflight06_: preflight06_,
    ingestBuyerMails: ingestBuyerMails,
    backfillBuyerMails: backfillBuyerMails,
    ingestRecentBuyerMails: ingestRecentBuyerMails,
    dryRunBuyerMails: dryRunBuyerMails,
    MI_PROD_SPREADSHEET_ID: MI_PROD_SPREADSHEET_ID,
    buildSearchGroups_: buildSearchGroups_,
    buildMediaQuery_: buildMediaQuery_,
    searchGroupMessages_: searchGroupMessages_,
    collectBuyerMails_: collectBuyerMails_,
    parseAfterMillis_: parseAfterMillis_,
    MI_PAGE_SIZE: MI_PAGE_SIZE,
    MI_MAX_PER_RUN: MI_MAX_PER_RUN,
    MI_RECENT_WINDOW: MI_RECENT_WINDOW,
    buildGmailQuery_: buildGmailQuery_,
    detectMedia_: detectMedia_,
    parseLifullMail_: parseLifullMail_,
    parseLifullPhone_: parseLifullPhone_,
    parseJds_: parseJds_,
    parseSuumoTour_: parseSuumoTour_,
    parseHousedoCom_: parseHousedoCom_,
    parseHousedoEstate_: parseHousedoEstate_,
    parseHousedoMypage_: parseHousedoMypage_,
    normalizePhone_: normalizePhone_,
    normalizePrice_: normalizePrice_,
    normalizeArea_: normalizeArea_,
    toHalfWidth_: toHalfWidth_,
    pickArea_: pickArea_,
    toRow06_: toRow06_
  };
}


// ============================================================
// 本番の実書込み入口
// ============================================================

/**
 * 本番の 06_メール取込原本 へ取込む。
 *
 * dryRunBuyerMails() と同じ検索・解析・重複判定を通り、違いは書込みの有無だけ。
 * MessageIDで既存行を除くので、途中で止まってももう一度実行できる。
 */
function runProdBackfillBuyerMails() {
  if (MI_ENV.TARGET_SPREADSHEET_ID !== MI_PROD_SPREADSHEET_ID) {
    throw new Error(
      '【停止】対象が本番スプレッドシートではありません。\n' +
      '現在: ' + MI_ENV.TARGET_SPREADSHEET_ID + '\n' +
      '許可: ' + MI_PROD_SPREADSHEET_ID
    );
  }
  if (MI_ENV.ALLOW_PRODUCTION !== true) {
    throw new Error('【停止】ALLOW_PRODUCTION が true ではありません。');
  }
  if (MI_ENABLE_WRITE !== true) {
    throw new Error(
      '【停止】MI_ENABLE_WRITE が true ではありません。\n' +
      '書込みを行う場合は MI_ENABLE_WRITE を true にしてください。'
    );
  }

  Logger.log('===== 本番 06 実書込み backfill =====');
  Logger.log('対象スプレッドシート : ' + MI_ENV.TARGET_SPREADSHEET_ID + '（本番）');
  Logger.log('ALLOW_PRODUCTION     : ' + MI_ENV.ALLOW_PRODUCTION);
  Logger.log('MI_ENABLE_WRITE      : ' + MI_ENABLE_WRITE);
  Logger.log('検索範囲             : after:' + MI_BACKFILL_DEFAULT_AFTER);

  var r = backfillBuyerMails(MI_BACKFILL_DEFAULT_AFTER, { dryRun: false });

  Logger.log('---------------------------------');
  Logger.log('  展開message      : ' + r.fetched);
  Logger.log('  買い反響と判定   : ' + r.accepted);
  Logger.log('  既存でスキップ   : ' + r.skipped);
  Logger.log('  06へ追加         : ' + r.written);
  Logger.log('  除外             : ' + r.rejected);
  return r;
}
