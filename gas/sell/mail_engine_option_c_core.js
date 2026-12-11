/* mail_engine_option_c_production_core_r3.js (r3 = r2 logic unchanged; header relabeled only) — 決定的コア（純粋判定+snapshot+preview/draft+flag/lock）。core/runtimeロジックはr2から不変。 */

var MEG_REASONS = ['相続', '離婚', '空き家', '住み替え・居住中', '価格だけ・理由不明'];

var MEG_VALID_REASON = ['相続', '離婚', '空き家', '住み替え・居住中', '価格だけ・理由不明'];

var MEG_VALID_L = ['', '未確認', '机上査定希望', '訪問査定希望'];

var MEG_VALID_N = ['未対応', '架電・通電', '架電・不通', '電話番号誤り', 'メール送信済み', 'メール希望', '折返し待ち', '机上査定希望', '訪問査定予定', '査定書作成中', '査定書送付済み', '査定書投函済み', '売却相談', '長期追客', '他社進行中', '見送り', '売却済み', '媒介取得済み', '連絡不要', '対応終了', '対応不要'];

var MEG_VALID_T = ['', '対応待ち', '次回対応待ち', '長期追客中', '完了', '対象外', '重複候補', '予定', '期限超過'];

var MEG_VALID_M = ['', '初動中', '査定前追客', '査定書送付後', '長期追客', '共通'];

var MEG_VALID_CONN = ['未通電', '通電済み', 'メール希望'];

var MEG_CONN_VARIANT = { '未架電': '未通電', '不通': '未通電', '架電・不通': '未通電', '架電不通': '未通電', '架電・通電': '通電済み', '架電通電': '通電済み', '通話済み': '通電済み' };

var MEG_TERMINAL_ACTION_RE = /連絡不要|対応終了|売却済み|媒介取得済み/;

var MEG_UNC_RE = /未通電|未架電|架電・不通|不通|留守電|電話出ず|未接触/;

var MEG_CON_RE = /通電済み|架電・通電|通話済み|接触済み|通話/;

var MEG_FOLLOW_WINDOW_DAYS = 30;

var MEG_UNRESOLVED_RE = /\{[^}]+\}/;

var MEG_COL = { receiveDate: 1, media: 2, customerName: 3, phone: 4, email: 5, reason: 9, callStatus: 10, callClass: 11, assessMethod: 12, stage: 13, status: 14, lastActionDate: 15, nextActionDate: 16, nextActionContent: 17, actionState: 20, routeKey: 21, customerKey: 32, repFlag: 50 };

var MAIL_PREVIEW_SNAPSHOT_KEY = 'MAIL_PREVIEW_SNAPSHOT_V1';

var MEGC5_CELL = { key: 'Z1', to: 'B23', subject: 'B24', body: 'A27', staff: 'B6' };

var MEGC5_DEFAULT_TTL_MIN = 30;      // 有効期限(分)・設計値。本番確定は別途

var MEGC5_LOCK_MS = 10000;           // DocumentLock tryLock タイムアウト

var MEGC5_SNAPSHOT_MAX_LEN = 9000;   // DocumentProperties 1プロパティ上限(約9KB)を超えたら不正扱い

var OWNER_MISMATCH_MSG = 'この画面は別の担当者によって更新されました。顧客を再選択してください。';

var MEGC7_FLAG = {
  enabled: 'MAIL_ENGINE_OPTION_C_V7_ENABLED',
  maintenance: 'MAIL_ENGINE_OPTION_C_V7_MAINTENANCE',
  buildId: 'MAIL_ENGINE_OPTION_C_V7_BUILD_ID',
  formulaBackup: 'MAIL_ENGINE_OPTION_C_V7_FORMULA_BACKUP'
};

var MEGC7_BUILD_ID = 'MAIL-OPTC-V7-20260715';

var MEGC71_FORMULA_SHA = {
  B23: '834de266a1fa4d0934eb5f6478cd279927fed06f6e3a01d302366d6e4cd08625',
  B24: '5c72a4c66aa01d9a560a66aafe92f5c252c469bd32d79decabf93920c9dc11fd',
  A27: '9adca6d3561ff51f2f337992d6334a40d690b8c006217ccfdfc94c21308702de'
};

var MEGC72_ENTRY_LOCK_MS = 2000;   /* r2: 入口Lock待ち2秒（applyAction_/sortの短時間保持を待って成功） */   // 入口は待たずに即判定（移行中は即 TRANSITION_IN_PROGRESS）

var MEGC72_NOOP_LOCK = { tryLock: function () { return true; }, releaseLock: function () { } };

function megNz_(v) { return String(v == null ? '' : v).trim(); }

function megIn_(arr, v) { for (var i = 0; i < arr.length; i++) { if (arr[i] === v) return true; } return false; }

function megKindOf_(v) { v = String(v == null ? '' : v); if (v === '') return 'empty'; if (/^[\s　]+$/.test(v)) return 'whitespace'; if (/^[A-Za-z0-9._@\-]+$/.test(v)) return 'latin'; if (/[ぁ-んァ-ヶ一-龠]/.test(v)) return 'japanese'; return 'other'; }

function megNormalizeDayJst_(d, tz) { tz = (tz == null ? 9 : tz); if (d == null || d === '') return null; var t = (d instanceof Date) ? d.getTime() : new Date(String(d).replace(/-/g, '/')).getTime(); if (isNaN(t)) return null; return Math.floor((t + tz * 3600000) / 86400000); }

function megDayDiffJst_(a, b, tz) { tz = (tz == null ? 9 : tz); var na = megNormalizeDayJst_(a, tz), nb = megNormalizeDayJst_(b, tz); return (na == null || nb == null) ? null : na - nb; }

function megPhoneInvalid_(p) { var s = String(p || ''); try { s = s.normalize('NFKC'); } catch (e) { } var d = s.replace(/[^0-9]/g, ''); if (!d || d.length < 10) return true; if (/^0{3,}/.test(d)) return true; if (/^(\d)\1+$/.test(d)) return true; return false; }

function megConnectedOf_(J, K, N) { var b = [J, K, N].map(function (x) { return String(x == null ? '' : x); }).join(' '); if (MEG_UNC_RE.test(b)) return false; if (MEG_CON_RE.test(b)) return true; return false; }

function megSha256Hex_(text) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < raw.length; i++) { var b = (raw[i] + 256) % 256; hex += (b < 16 ? '0' : '') + b.toString(16); }
  return hex;
}

/* 【2026-07-20 Phase2 正本】査定書送付「実績」の判定（共通純粋関数・ホワイトリスト完全一致方式）。
 * 部分一致は使わない。正規化(NFKC＋全半角空白除去)後、正式実施アクション名との完全一致でのみ実績と認める。
 * 実績に含めない（ホワイトリスト外なので自動的に除外される）:
 *   査定書作成中 / 査定書送付予定 / 査定書送付準備 / 査定書送付後フォロー / 査定書到着確認 / 次回対応内容の文言 等。
 * ★将来 別の正式アクションを追加する場合は、06ログを監査のうえ ASSESSMENT_SENT_ACTIONS_WHITELIST_ に追記すること。 */
var ASSESSMENT_SENT_ACTIONS_WHITELIST_ = ['査定書送付', '査定書投函'];
function assessmentNormalizeAction_(s) {
  s = String(s == null ? '' : s);
  try { s = s.normalize('NFKC'); } catch (e) {}
  return s.replace(/[\s　]+/g, '');   // 前後・中間の空白（半角/全角）を除去
}
function isAssessmentActuallySentAction_(action) {
  var a = assessmentNormalizeAction_(action);
  if (!a) return false;
  for (var i = 0; i < ASSESSMENT_SENT_ACTIONS_WHITELIST_.length; i++) {
    if (a === assessmentNormalizeAction_(ASSESSMENT_SENT_ACTIONS_WHITELIST_[i])) return true;
  }
  return false;
}

/* buildCustomerFacts_(row, logs, nowJst, [tz|options], [options])
 *  logs === null / undefined または options.evaluateDataQuality===false → ログ未提供（データ品質判定しない）。
 *  logs が配列（空配列[]でも）または options.evaluateDataQuality===true → ログ提供済み（査定書送付-06ログ不一致を判定）。 */
function buildCustomerFacts_(row, logs, nowJst, tz, options) {
  if (tz && typeof tz === 'object') { options = tz; tz = 9; }
  tz = (tz == null ? 9 : tz);
  var evalDQ = (options && typeof options.evaluateDataQuality === 'boolean') ? options.evaluateDataQuality : (logs !== null && logs !== undefined);
  var J = megNz_(row.callStatus), K = megNz_(row.callClass), N = megNz_(row.status), M = megNz_(row.stage), L = megNz_(row.assessMethod), T = megNz_(row.actionState);
  var assessmentSentAt = null, longTermAt = null, terminalAt = null, lastContactAt = null, lastActionAt = null, lastActionName = '', assessSentCount = 0;
  (logs || []).forEach(function (e) {
    var a = megNz_(e.action), t = e.time ? new Date(e.time) : null; if (!t || isNaN(t)) return;
    if (isAssessmentActuallySentAction_(a)) { assessSentCount++; if (!assessmentSentAt || t > assessmentSentAt) assessmentSentAt = t; }
    if (a === '長期追客へ移行') { if (!longTermAt || t > longTermAt) longTermAt = t; }
    if (MEG_TERMINAL_ACTION_RE.test(a)) { if (!terminalAt || t > terminalAt) terminalAt = t; }
    if (/架電/.test(a)) { if (!lastContactAt || t > lastContactAt) lastContactAt = t; }
    if (!lastActionAt || t > lastActionAt) { lastActionAt = t; lastActionName = a; }
  });
  var callStop = (K === '停止');
  var hangup = (J === '着信拒否');
  // 【2026-07-20 Phase2】連絡方法制限の解析: 注意点(AA=連絡方法制限)/J/K/N から拒否・希望・矛盾・解析不能を判定。
  //   実データの制限文言は「メール優先」「電話不可」が主。SMS/メール拒否は防御的に検出。
  var caution = megNz_(row.caution);
  var cl = caution;
  var phoneRefusal = /電話[^ぁ-ん]{0,4}(不可|拒否|お断り|NG|ダメ)|架電[^ぁ-ん]{0,4}(不可|拒否)/i.test(cl);
  var smsRefusal   = /SMS[^ぁ-ん]{0,6}(不可|拒否|お断り|NG|ダメ|不要|停止)/i.test(cl + ' ' + N + ' ' + J) || /メールのみ|メール限定/.test(cl);
  var mailRefusal  = /メール[^ぁ-ん]{0,4}(不可|拒否|お断り|NG|ダメ)/.test(cl);
  // メール希望/優先（架電不可扱い）: J/K/N の「メール希望」＋ 注意点の「メール優先/のみ/だけ/希望」
  var mailWish = /メール希望/.test(J + K + N + M) || /メール(優先|のみ|だけ|希望)/.test(cl);
  // 制限マーカーはあるが既知パターンが1つも取れない＝解析不能。メール希望/優先とメール拒否の同時＝矛盾。
  var restrictionMarker = /連絡方法制限/.test(cl);
  var parsedAny = phoneRefusal || smsRefusal || mailRefusal || mailWish;
  var restrictionUnparseable = restrictionMarker && !parsedAny;
  var restrictionContradiction = (mailWish && mailRefusal);
  var connectivity = callStop ? '停止' : (mailWish ? 'メール希望' : (megConnectedOf_(J, K, N) ? '通電済み' : '未通電'));
  var afName = (String(row.customerKey || '').split('｜')[0] || '').trim();
  var afAddr = (String(row.customerKey || '').split('｜')[2] || '').trim();
  var cname = megNz_(row.customerName);
  var phoneWrong = (megPhoneInvalid_(row.phone) || /電話番号不備|電話番号無効/.test(M + N + J + K) || J === '番号誤り' || N === '電話番号誤り');
  var infoLack = (!cname && (phoneWrong || !megNz_(row.phone)) && !megNz_(row.address)) || (!cname && (afName === '' || afAddr === ''));
  return {
    rowNumber: row.rowNumber, customerKey: megNz_(row.customerKey), customerName: cname, media: megNz_(row.media),
    reason: megNz_(row.reason), rawStage: M, rawStatus: N, connectivity: connectivity, callStop: callStop, hangup: hangup, mailWish: mailWish,
    phoneRefusal: phoneRefusal, smsRefusal: smsRefusal, mailRefusal: mailRefusal, restrictionUnparseable: restrictionUnparseable, restrictionContradiction: restrictionContradiction, caution: caution, assessmentMethod: L,
    callStatusRaw: J, callClassRaw: K,
    nextActionDate: row.nextActionDate ? new Date(row.nextActionDate) : null, nextActionContent: megNz_(row.nextActionContent),
    receiveDate: row.receiveDate ? new Date(row.receiveDate) : null, lastActionDate: row.lastActionDate ? new Date(row.lastActionDate) : null,
    handlingState: T,
    isRepresentative: (megNz_(row.repFlag) === '代表'), isDuplicate: (megNz_(row.repFlag) === '重複'),
    isTest: /テスト|ダミー|サンプル|test/i.test(cname + ' ' + afName),
    isBossHandled: (row.bossHandled === true), infoLack: infoLack,
    hasValidEmail: (row.hasValidEmail !== false && /@/.test(String(row.email || ''))),
    phoneNumberWrong: phoneWrong,
    contactStop: /連絡不要|対応不要/.test(N) || J === '連絡不要',
    completed: (T === '完了' || /売却済み|媒介取得済み|対応終了/.test(N)),
    assessmentSentAt: assessmentSentAt, assessSentCount: assessSentCount, longTermAt: longTermAt, terminalAt: terminalAt, lastContactAt: lastContactAt, lastActionAt: lastActionAt, lastActionName: lastActionName,
    logsProvided: evalDQ,   // 【Phase2】データ品質判定を行うか（logs=null/evaluateDataQuality:false=未提供・logs配列[]含む=提供済み）
    daysSinceAssessmentSent: assessmentSentAt ? megDayDiffJst_(nowJst, assessmentSentAt, tz) : null
  };
}

function deriveEffectiveCustomerState_(f) {
  // Phase1一本化(2026-07-20): 優先順位を正本化し、連絡手段ガード(callAllowed/smsAllowed/
  // emailAllowed/needsReview/guardReason)を追加フィールドとして返す。
  // 既存consumerは sendable/effectiveStage/blockedReason/effectiveConnectivity/warnings/sourceFacts
  // のみ参照するため、追加は非破壊。優先順位変更点=「机上/訪問/査定書作成中(査定準備中)」を
  // 「長期追客」より前へ（ユーザー指定tier6>tier7）。他の分岐は従来通り。
  var warnings = [], contactReview = false, dataReview = false;
  var callAllowed = true, smsAllowed = true, emailAllowed = (f.hasValidEmail !== false);
  var restr = [];
  var W = function (o) {
    if (o.callAllowed === undefined) o.callAllowed = callAllowed;
    if (o.smsAllowed === undefined) o.smsAllowed = smsAllowed;
    if (o.emailAllowed === undefined) o.emailAllowed = emailAllowed;
    var rr = (o.restrictionReason !== undefined) ? o.restrictionReason : restr.join('+');
    o.restrictionReason = rr; o.guardReason = rr;   // guardReason は restrictionReason の後方互換エイリアス
    // 【2026-07-20 Phase2】review分離: contact(連絡方法)/dataQuality(ルート確定不能)。needsReview=両者のOR。
    o.contactNeedsReview = contactReview;
    o.dataQualityNeedsReview = dataReview;
    o.needsReview = (contactReview || dataReview);
    o.reviewCategory = contactReview ? (dataReview ? '連絡方法+データ品質' : '連絡方法') : (dataReview ? 'データ品質' : '');
    if (o.reviewReason === undefined) o.reviewReason = '';
    if (o.routeConfirmed === undefined) o.routeConfirmed = !dataReview;          // データ品質問題があるとルート未確定
    if (o.autoActionAllowed === undefined) o.autoActionAllowed = !(contactReview || dataReview);
    return o;
  };
  // ---- 終端(全チャネル不可) ----
  if (f.completed) return W({ sendable: false, blockedReason: '完了', effectiveStage: '(送信停止)', effectiveConnectivity: f.connectivity, warnings: warnings, sourceFacts: ['T=' + f.handlingState, 'N=' + f.rawStatus], callAllowed: false, smsAllowed: false, emailAllowed: false, restrictionReason: '完了/終端' });
  if (f.contactStop) return W({ sendable: false, blockedReason: '連絡不要', effectiveStage: '(送信停止)', effectiveConnectivity: f.connectivity, warnings: warnings, sourceFacts: ['N=' + f.rawStatus], callAllowed: false, smsAllowed: false, emailAllowed: false, restrictionReason: '連絡不要' });
  if (/見送り/.test(f.rawStatus + f.rawStage)) return W({ sendable: false, blockedReason: '見送り', effectiveStage: '(送信停止)', effectiveConnectivity: f.connectivity, warnings: warnings, sourceFacts: [], restrictionReason: '見送り' });
  if (f.callStop) return W({ sendable: false, blockedReason: '停止(着信拒否)', effectiveStage: '(送信停止)', effectiveConnectivity: f.connectivity, warnings: warnings, sourceFacts: ['K=停止'], callAllowed: false, smsAllowed: false, emailAllowed: false, restrictionReason: '停止' });
  // ---- 連絡手段ガード(非終端・上位優先・下位で再許可しない)【2026-07-20 Phase2 正本ルール】 ----
  // 優先順: (1)contactStop[上で処理済] (2)明示的拒否 (3)番号誤り (4)着信拒否 (5)メール希望 (6)通常。
  //   各条件は禁止チャネルをOFFにするのみ（ONに戻さない）。制限文言なし＝希望指定なし＝全チャネル可・needsReview=false。
  // 制限文言が矛盾/解析不能 → 全自動連絡を保留し要確認（原文と理由を restrictionReason に記録）。
  if (f.restrictionContradiction || f.restrictionUnparseable) {
    contactReview = true;
    var rr0 = (f.restrictionContradiction ? '制限矛盾' : '制限解析不能') + ':' + (f.caution || '').slice(0, 60);
    return W({ sendable: false, blockedReason: '連絡方法不明', effectiveStage: '(送信停止)', effectiveConnectivity: f.connectivity, warnings: warnings, sourceFacts: ['連絡方法不明'], callAllowed: false, smsAllowed: false, emailAllowed: false, restrictionReason: rr0, reviewReason: rr0, routeConfirmed: false, autoActionAllowed: false });
  }
  // (2) 明示的拒否（禁止チャネルをOFF）
  if (f.phoneRefusal) { callAllowed = false; restr.push('電話拒否'); }
  if (f.smsRefusal)   { smsAllowed = false; restr.push('SMS拒否'); }
  if (f.mailRefusal)  { emailAllowed = false; restr.push('メール拒否'); }
  // (3) 電話番号誤り: 架電・SMS不可・メール可能（専用ルート。emailはメール拒否があればOFFのまま）
  //   メール宛先が無い(hasValidEmail=false)場合は全チャネル不可＝自動連絡せず要確認（連絡不要/対応終了にはしない）。
  if (f.phoneNumberWrong) {
    callAllowed = false; smsAllowed = false; restr.push('番号誤り');
    if (f.hasValidEmail === false || emailAllowed === false) {
      contactReview = true;
      return W({ sendable: false, blockedReason: '番号誤り・メール宛先なし', effectiveStage: '(要確認:連絡手段)', effectiveConnectivity: 'なし', warnings: warnings, sourceFacts: ['番号誤り', 'メール宛先なし'], callAllowed: false, smsAllowed: false, emailAllowed: false, restrictionReason: '番号誤り+メール宛先なし', reviewReason: '番号誤り+メール宛先なし', routeConfirmed: false, autoActionAllowed: false });
    }
    return W({ sendable: true, blockedReason: '', effectiveStage: '共通', effectiveConnectivity: 'メール', warnings: warnings, sourceFacts: ['番号誤り'], callAllowed: false, smsAllowed: false });
  }
  // (4) 着信拒否: 架電不可・SMS原則可能・メール可能
  if (f.hangup) { callAllowed = false; restr.push('着信拒否'); }
  // (5) メール希望/優先: 架電不可・SMS可能・メール可能
  if (f.mailWish) { callAllowed = false; restr.push('メール希望'); }
  // 【2026-07-20 Phase2 データ品質】N=査定書送付/投函済み だが06ログに送付記録なし(実ログ提供時のみ判定)。
  //   ルート未確定＝自動メール候補を出さない・査定前追客へ戻さない・査定書送付後とも確定しない。本日対応は「査定書送付履歴を確認」。
  if (f.logsProvided && /^(査定書送付済み|査定書投函済み)$/.test(f.rawStatus) && !f.assessmentSentAt) {
    dataReview = true;
    return W({ sendable: false, blockedReason: '査定書送付履歴未確認', effectiveStage: '(要確認:査定書送付履歴)', effectiveConnectivity: f.connectivity, warnings: warnings, sourceFacts: ['N=査定書送付/投函済み・06ログ根拠なし'], reviewReason: 'N=査定書送付/投函済みだが06ログに送付記録なし', routeConfirmed: false, autoActionAllowed: false });
  }
  var aAt = f.assessmentSentAt, lAt = f.longTermAt;
  var assessLatest = aAt && (!lAt || aAt >= lAt);
  var longLatest = lAt && (!aAt || lAt > aAt);
  if (assessLatest && f.daysSinceAssessmentSent != null && f.daysSinceAssessmentSent <= MEG_FOLLOW_WINDOW_DAYS) {
    if (lAt && aAt >= lAt) warnings.push('長期追客後に査定書送付(後アクション優先)');
    return W({ sendable: true, blockedReason: '', effectiveStage: '査定書送付後', effectiveConnectivity: f.connectivity, warnings: warnings, sourceFacts: ['assessmentSentAt(06log)', 'daysSince=' + f.daysSinceAssessmentSent] });
  }
  // tier6: 机上/訪問/査定書作成中（査定準備中）→ 長期追客より前
  if (f.assessmentMethod === '机上査定希望' || f.assessmentMethod === '訪問査定希望' || /机上査定希望|訪問査定予定|査定書作成中/.test(f.rawStatus)) {
    warnings.push('査定方法確定(L/N)');
    return W({ sendable: true, blockedReason: '', effectiveStage: '査定準備中', effectiveConnectivity: f.connectivity, warnings: warnings, sourceFacts: ['L=' + f.assessmentMethod, 'N=' + f.rawStatus] });
  }
  if (longLatest) return W({ sendable: true, blockedReason: '', effectiveStage: '長期追客', effectiveConnectivity: f.connectivity, warnings: warnings, sourceFacts: ['長期追客へ移行(06log)'] });
  if (f.rawStage === '長期追客') return W({ sendable: true, blockedReason: '', effectiveStage: '長期追客', effectiveConnectivity: f.connectivity, warnings: warnings, sourceFacts: ['M=長期追客'] });
  if (aAt && f.daysSinceAssessmentSent != null && f.daysSinceAssessmentSent > MEG_FOLLOW_WINDOW_DAYS) { warnings.push('査定書送付' + f.daysSinceAssessmentSent + '日経過→長期追客'); return W({ sendable: true, blockedReason: '', effectiveStage: '長期追客', effectiveConnectivity: f.connectivity, warnings: warnings, sourceFacts: ['assessmentSentAt>window'] }); }
  if (/^(査定書送付済み|査定書投函済み)$/.test(f.rawStatus) && !aAt) { warnings.push('N=送付済みだが06ログ根拠なし(不採用)'); }   // データ品質はwarningのみ。needsReviewは連絡方法不明専用（Phase2）
  if (f.connectivity === '通電済み') return W({ sendable: true, blockedReason: '', effectiveStage: '査定前追客', effectiveConnectivity: f.connectivity, warnings: warnings, sourceFacts: ['connected'] });
  return W({ sendable: true, blockedReason: '', effectiveStage: '初動中', effectiveConnectivity: f.connectivity, warnings: warnings, sourceFacts: [] });
}

function deriveMailRoute_(state, facts, policy, approved61Set) {
  if (!state.sendable) return { routeKey: '', reasonKey: facts.reason, stage: state.effectiveStage, connectivity: state.effectiveConnectivity, templateExists: false, warnings: ['送信停止'] };
  if (state.effectiveStage === '共通') return { routeKey: '番号誤り|共通|メール', reasonKey: '番号誤り', stage: '共通', connectivity: 'メール', templateExists: (approved61Set ? approved61Set.has('番号誤り|共通|メール') : true), warnings: [] };
  var stage = state.effectiveStage;
  if (stage === '査定準備中' && policy === '61') stage = '査定前追客';
  var routeKey = facts.reason + '|' + stage + '|' + state.effectiveConnectivity;
  var templateExists = approved61Set ? approved61Set.has(routeKey) : true;
  var warnings = [];
  if (policy === 'expanded' && state.effectiveStage === '査定準備中') warnings.push('査定準備中=新段階(61テンプレなし)');
  return { routeKey: routeKey, reasonKey: facts.reason, stage: stage, connectivity: state.effectiveConnectivity, templateExists: templateExists, warnings: warnings };
}

/* Phase1一本化(2026-07-20): 本日キュー該当/除外の正本。deriveQueuePolicy_ の後継で、
 * 連絡手段ガードを尊重した推奨アクションを返す（架電不可顧客に架電系を出さない）。 */
function deriveDailyQueueDecision_(state, facts, todayJst) {
  var stop = function (r) { return { queueEligible: false, inclusionReason: '', exclusionReason: r, recommendedAction: '' }; };
  if (facts.completed) return stop('完了除外');
  if (facts.contactStop) return stop('連絡不要除外');
  if (facts.isTest) return stop('テスト除外');
  if (facts.isDuplicate) return stop('重複除外');
  if (facts.infoLack) return stop('顧客情報不足除外');
  var pOk = facts.nextActionDate && megDayDiffJst_(todayJst, facts.nextActionDate) >= 0;
  if (/見送り/.test(facts.rawStatus + facts.rawStage)) {
    return pOk ? { queueEligible: true, inclusionReason: '見送りP到来', exclusionReason: '', recommendedAction: '状況確認（メール優先）' } : stop('見送りP未来');
  }
  var baseD = facts.lastActionDate || facts.receiveDate;
  var fA = facts.rawStatus === '架電・不通' && baseD && megDayDiffJst_(todayJst, baseD) >= 7;
  var fB = facts.rawStatus === '未対応' && facts.receiveDate && megDayDiffJst_(todayJst, facts.receiveDate) >= 7;
  var inc = !!(pOk || fA || fB);
  var reason = inc ? (pOk ? 'P<=TODAY' : (fA ? '7日不通' : '初動漏れ')) : '';
  var act = '';
  if (inc) {
    if (state.callAllowed === false) {
      // 架電不可: SMS/メールの可否から推奨手段を決める（着信拒否=SMS原則可能）
      if (state.smsAllowed && state.emailAllowed !== false) act = 'SMS/メール対応';
      else if (state.emailAllowed !== false) act = 'メール対応';
      else if (state.smsAllowed) act = 'SMS対応';
      else act = '要確認（連絡手段なし）';
    }
    else if (fA) act = '除外申請確認';
    else if (fB) act = '初動漏れ確認・初回架電';
    else act = (state.effectiveStage === '初動中') ? '初回架電' : (facts.hasValidEmail ? '電話/メール' : '電話');
  }
  return { queueEligible: inc, inclusionReason: reason, exclusionReason: inc ? '' : '当日非該当', recommendedAction: act };
}

/* Phase1一本化(2026-07-20): 営業判断の上位API。ユーザー指定の必須戻り値を1オブジェクトで返す。
 * 02/03/担当者別/メール候補/U・V の各読み手が本関数を正本として参照する。 */
function judgeCustomer_(row, logs, nowJst, approved61Set, tz) {
  // 本判定は実ログ込み: logs=[]（0件）でも提供済みとしてデータ品質を判定する
  var facts = buildCustomerFacts_(row, logs, nowJst, tz, { evaluateDataQuality: true });
  var state = deriveEffectiveCustomerState_(facts);
  var mail = deriveMailRoute_(state, facts, '61', approved61Set);
  var queue = deriveDailyQueueDecision_(state, facts, nowJst);
  var stageAct = function () {
    if (!state.sendable) return '';
    switch (state.effectiveStage) {
      case '共通': return 'メールで正しい連絡先を確認';
      case '査定書送付後': return '査定書の到着確認・次アクション合意';
      case '査定準備中': return '査定方法確定・査定書作成/訪問日程';
      case '長期追客': return '状況確認（再浮上）';
      case '査定前追客': return '査定方法確定・次アクション';
      case '初動中': return '初回架電';
      default: return '状況確認';
    }
  };
  var recommendedAction = queue.queueEligible ? queue.recommendedAction : stageAct();
  if (state.callAllowed === false && /架電|電話/.test(recommendedAction)) {
    // 架電不可: SMS/メール可否から降格（着信拒否=SMS原則可能）
    if (state.smsAllowed && state.emailAllowed !== false) recommendedAction = 'SMS/メール対応';
    else if (state.emailAllowed !== false) recommendedAction = 'メール対応';
    else if (state.smsAllowed) recommendedAction = 'SMS対応';
    else recommendedAction = '要確認（連絡手段なし）';
  }
  // データ品質(ルート未確定)は自動アクションを出さず確認タスクを表示
  if (state.dataQualityNeedsReview) recommendedAction = '査定書送付履歴を確認';
  else if (state.contactNeedsReview) recommendedAction = '連絡方法を確認（制限矛盾/解析不能）';
  return {
    facts: facts, state: state,
    effectiveStage: state.effectiveStage, recommendedAction: recommendedAction,
    mailRoute: mail.routeKey, mailTemplateExists: mail.templateExists,
    sendable: state.sendable, callAllowed: state.callAllowed, smsAllowed: state.smsAllowed, emailAllowed: state.emailAllowed,
    contactStop: state.callAllowed === false && state.smsAllowed === false && state.emailAllowed === false,
    queueEligible: queue.queueEligible, exclusionReason: queue.exclusionReason || state.blockedReason || '',
    needsReview: state.needsReview, contactNeedsReview: state.contactNeedsReview, dataQualityNeedsReview: state.dataQualityNeedsReview,
    reviewCategory: state.reviewCategory, reviewReason: state.reviewReason,
    routeConfirmed: state.routeConfirmed, autoActionAllowed: state.autoActionAllowed,
    restrictionReason: state.restrictionReason, guardReason: state.guardReason, warnings: state.warnings
  };
}

/* Phase1一本化(2026-07-20): n2Read01_ / today_split の行オブジェクト(r)を
 * buildCustomerFacts_ が要求する row 形状へ変換する。02の指示生成が正本エンジンの
 * 連絡手段ガードを参照するための橋渡し。 */
function n2RowToFactsRow_(r) {
  return {
    rowNumber: r.row, receiveDate: r.recv, phone: r.phone, email: r.email, address: r.addr,
    reason: r.reason, callStatus: r.J, callClass: r.K, assessMethod: '', stage: r.M, status: r.N,
    lastActionDate: r.O, nextActionDate: r.P, nextActionContent: r.Q, actionState: r.T,
    customerName: r.name, customerKey: r.key, repFlag: r.AX, media: r.media, caution: r.caution
  };
}

/* 【2026-07-21】番号誤りの「推奨連絡手段」(01 X列=24)の正式ラベル。メール宛先ありは「メールのみ」、なしは「要確認」。
 * ※これは 01 X列のラベル。02の means/cls(業務カテゴリ「メール」)や pmのS(正式区分「メール追客」)とは別物＝混同しないこと。
 * applyAction_(コード.js) と reflectIeulLatestToStatus_(ieul_ops) が本関数を共用し、X列の正式値を一元化する。 */
function canonicalContactMethodLabel_(hasValidEmail) {
  return hasValidEmail ? 'メールのみ' : '要確認';
}

/* Phase1一本化(2026-07-20): 01行 r から連絡手段ガードを正本エンジンで解決する。
 * 02_今日の営業指示 / 02_本日対応3分割 の両方が本関数を参照し、着信拒否/メール希望/
 * 番号誤り の判定を統一する（06ログ非依存＝列情報のみで確定するガードを返す）。 */
function contactGuardForRow_(r) {
  // logs=null + evaluateDataQuality:false ＝ 連絡手段のみ判定（データ品質は判定しない）
  var facts = buildCustomerFacts_(n2RowToFactsRow_(r), null, new Date(), { evaluateDataQuality: false });
  var state = deriveEffectiveCustomerState_(facts);
  return {
    hangup: facts.hangup, mailWish: facts.mailWish, phoneWrong: facts.phoneNumberWrong, smsRefusal: facts.smsRefusal,
    phoneRefusal: facts.phoneRefusal, callStop: facts.callStop,
    contactStop: facts.contactStop, completed: facts.completed,
    callAllowed: state.callAllowed, smsAllowed: state.smsAllowed, emailAllowed: state.emailAllowed,
    // logs=[] で呼ぶため dataQuality は判定しない＝連絡手段のみ。contactNeedsReview のみ意味を持つ。
    needsReview: state.contactNeedsReview, contactNeedsReview: state.contactNeedsReview,
    restrictionReason: state.restrictionReason, guardReason: state.restrictionReason
  };
}

function megValidateCoreFields_(row) {
  var bad = function (reason, kind) { return { ok: false, reason: reason, kind: kind }; };
  var rs = megNz_(row.reason); if (rs === '' || !megIn_(MEG_VALID_REASON, rs)) return bad('INVALID_REASON', megKindOf_(rs));
  var l = megNz_(row.assessMethod); if (!megIn_(MEG_VALID_L, l)) return bad('INVALID_ASSESSMENT_METHOD', megKindOf_(l));
  var n = megNz_(row.status); if (n === '' || !megIn_(MEG_VALID_N, n)) return bad('INVALID_STATUS', megKindOf_(n));
  var t = megNz_(row.actionState); if (!megIn_(MEG_VALID_T, t)) return bad('INVALID_HANDLING_STATE', megKindOf_(t));
  var m = megNz_(row.stage); if (!megIn_(MEG_VALID_M, m)) return bad('INVALID_STAGE', megKindOf_(m));
  return { ok: true };
}

function megResolveConnectivity_(row, logs, facts) {
  var bad = function (reason, kind) { return { ok: false, reason: reason, kind: kind }; };
  var n = megNz_(row.status), m = megNz_(row.stage);
  var rawK = String(row.callClass == null ? '' : row.callClass); var kt = rawK.trim();
  var fld = megNz_(row.callStatus) + megNz_(row.status) + megNz_(row.stage);
  var mwEv = (logs || []).some(function (e) { return e.action === 'メール希望'; }) || /メール希望/.test(fld);
  var cnEv = (logs || []).some(function (e) { return ['架電・通電', '来電・通電', '売却相談', '訪問査定予定'].indexOf(e.action) >= 0; }) || /通電済み|架電・通電|通話済み|通話/.test(megNz_(row.callStatus) + megNz_(row.status));
  var conn;
  if (megIn_(MEG_VALID_CONN, kt) || MEG_CONN_VARIANT[kt]) conn = facts.connectivity;
  else if (kt === '') {
    var basis = (n === '未対応' && m === '初動中');
    if (basis) conn = facts.connectivity; else if (mwEv) conn = 'メール希望'; else if (cnEv) conn = '通電済み';
    else return bad('CONNECTIVITY_UNDETERMINED', 'empty');
  } else {
    if (mwEv) conn = 'メール希望'; else if (cnEv) conn = '通電済み';
    else return bad('INVALID_CONNECTIVITY_VALUE', megKindOf_(rawK));
  }
  return { ok: true, connectivity: conn };
}

function megStateFingerprint_(facts, routeKey, templateKey) {
  var iso = function (d) { return d ? new Date(d).toISOString() : ''; };
  var parts = [facts.customerKey, facts.rawStatus, facts.handlingState, facts.rawStage, facts.connectivity, facts.assessmentMethod,
    facts.phoneNumberWrong ? '番号誤り' : '', iso(facts.assessmentSentAt), iso(facts.longTermAt), iso(facts.terminalAt), routeKey, templateKey];
  return megSha256Hex_(parts.join('|'));
}

function megEffectiveRouteKey_(state, facts, conn) {
  if (state.effectiveStage === '共通') return '番号誤り|共通|メール';
  if (state.effectiveStage === '査定準備中') return '共通|査定準備中|' + conn;
  return facts.reason + '|' + state.effectiveStage + '|' + conn;
}

function deriveQueuePolicy_(state, facts, todayJst) {
  var stop = function (r, act) { return { includeToday: false, inclusionReason: r, recommendedAction: act || '' }; };
  if (facts.completed) return stop('完了除外');
  if (facts.contactStop) return stop('連絡不要除外');
  if (facts.isTest) return stop('テスト除外');
  if (facts.isDuplicate) return stop('重複除外');
  if (facts.callStop) return stop('着信拒否除外');
  var pOk = facts.nextActionDate && megDayDiffJst_(todayJst, facts.nextActionDate) >= 0;
  if (/見送り/.test(facts.rawStatus + facts.rawStage)) {
    return pOk ? { includeToday: true, inclusionReason: '見送りP到来', recommendedAction: '状況確認(メールでない)' } : stop('見送りP未来');
  }
  var baseD = facts.lastActionDate || facts.receiveDate;
  var fA = facts.rawStatus === '架電・不通' && baseD && megDayDiffJst_(todayJst, baseD) >= 7;
  var fB = facts.rawStatus === '未対応' && facts.receiveDate && megDayDiffJst_(todayJst, facts.receiveDate) >= 7;
  var inc = !!(pOk || fA || fB);
  var act = '';
  if (inc) act = (state.effectiveStage === '査定準備中') ? '担当者確認' : (facts.hasValidEmail ? '電話/メール' : '電話(メール不可)');
  return { includeToday: inc, inclusionReason: inc ? (pOk ? 'P<=TODAY' : (fA ? '7日不通' : '初動漏れ')) : '当日非該当', recommendedAction: act };
}

function validateMailActionBeforeDraft_(customerKey, nowJst, deps, policy) {
  var warnings = [];
  var genAt = nowJst ? new Date(nowJst).toISOString() : '';
  var R = function (allow, reason, ex) {
    ex = ex || {};
    return { allow: allow, blockedReason: allow ? '' : reason, customerKey: customerKey || '', routeKey: ex.routeKey || '', templateKey: ex.templateKey || '', stateFingerprint: ex.fp || '', generatedAt: genAt, facts: ex.facts || null, effectiveState: ex.state || null, warnings: warnings };
  };
  if (!customerKey) return R(false, 'キーなし');
  var rr = deps.readCustomerRow(customerKey);
  if (!rr || rr.count === 0 || !rr.row) return R(false, '顧客行なし');
  if (rr.count > 1) return R(false, '顧客キー重複');
  var logs = deps.readCustomerLogs(customerKey) || [];
  var rel = logs.filter(function (e) { return isAssessmentActuallySentAction_(e.action) || (e.action === '長期追客へ移行'); });   // 【Phase2】部分一致→正本判定
  if (rel.some(function (e) { return e.time != null && isNaN(new Date(e.time).getTime()); })) return R(false, 'STATE_TIMESTAMP_CONFLICT(日時解析不能)');
  var facts = buildCustomerFacts_(rr.row, logs, nowJst);
  if (facts.assessmentSentAt && facts.longTermAt && facts.assessmentSentAt.getTime() === facts.longTermAt.getTime()) { warnings.push('STATE_TIMESTAMP_CONFLICT'); return R(false, 'STATE_TIMESTAMP_CONFLICT', { facts: facts }); }
  var state = deriveEffectiveCustomerState_(facts);
  state.warnings.forEach(function (w) { warnings.push(w); });
  if (facts.isDuplicate) return R(false, '重複(非代表)', { facts: facts, state: state });
  if (facts.isTest) return R(false, 'テスト顧客', { facts: facts, state: state });
  if (!state.sendable) return R(false, state.blockedReason || '送信停止', { facts: facts, state: state });
  if (!facts.hasValidEmail) return R(false, 'メールアドレス無効', { facts: facts, state: state });
  // A#1 step6: I/M/L/T/N の健全性は番号誤りでも必ず検証（未知のT/N/M/I/Lを無視して番号誤りを許可しない）
  var cf = megValidateCoreFields_(rr.row);
  if (!cf.ok) { warnings.push(cf.reason + '(kind=' + cf.kind + ')'); return R(false, cf.reason, { facts: facts, state: state }); }
  // A#1 step8: 番号誤り専用ルート（J=番号誤り/無効電話/06ログで番号誤り確定。Kの未知値は番号誤りとして解決）
  if (facts.phoneNumberWrong) {
    if (state.effectiveStage !== '共通') return R(false, '番号誤り(専用ルート外)', { facts: facts, state: state });
    var rk = '番号誤り|共通|メール'; var te = deps.templateIndex.has(rk); var fpn = megStateFingerprint_(facts, rk, te ? rk : '');
    if (!te) return R(false, 'テンプレート未整備', { facts: facts, state: state, routeKey: rk, fp: fpn });
    return { allow: true, blockedReason: '', customerKey: customerKey, routeKey: rk, templateKey: rk, stateFingerprint: fpn, generatedAt: genAt, facts: facts, effectiveState: state, warnings: warnings };
  }
  // A#1 step7: J・K・06ログから連絡区分確定
  var fv = megResolveConnectivity_(rr.row, logs, facts);
  if (!fv.ok) { warnings.push(fv.reason + '(kind=' + fv.kind + ')'); return R(false, fv.reason, { facts: facts, state: state }); }
  var conn = fv.connectivity;
  var routeKey = megEffectiveRouteKey_(state, facts, conn);
  var templateExists = deps.templateIndex.has(routeKey);
  var fp = megStateFingerprint_(facts, routeKey, templateExists ? routeKey : '');
  if (state.effectiveStage === '査定準備中' && !templateExists) return R(false, '査定準備中(担当者確認・共通テンプレ未整備)', { facts: facts, state: state, routeKey: routeKey, fp: fp });
  if (!templateExists) return R(false, 'テンプレート未整備', { facts: facts, state: state, routeKey: routeKey, fp: fp });
  return { allow: true, blockedReason: '', customerKey: customerKey, routeKey: routeKey, templateKey: routeKey, stateFingerprint: fp, generatedAt: genAt, facts: facts, effectiveState: state, warnings: warnings };
}

function megSavePreviewSnapshot_(snapshot, deps) { deps.props.setProperty(MAIL_PREVIEW_SNAPSHOT_KEY, JSON.stringify(snapshot)); }

function megClearPreviewSnapshot_(deps) { try { deps.props.deleteProperty(MAIL_PREVIEW_SNAPSHOT_KEY); } catch (e) { } }

function megReadPreviewSnapshot_(deps) {
  var raw;
  try { raw = deps.props.getProperty(MAIL_PREVIEW_SNAPSHOT_KEY); } catch (e) { return { ok: false, reason: 'PREVIEW_SNAPSHOT_INVALID' }; }
  if (raw == null || raw === '') return { ok: false, reason: 'PREVIEW_NOT_GENERATED' };
  if (String(raw).length > MEGC5_SNAPSHOT_MAX_LEN) return { ok: false, reason: 'PREVIEW_SNAPSHOT_INVALID' };
  var snap;
  try { snap = JSON.parse(raw); } catch (e) { return { ok: false, reason: 'PREVIEW_SNAPSHOT_INVALID' }; }
  if (!snap || snap.version !== 1) return { ok: false, reason: 'PREVIEW_SNAPSHOT_INVALID' };
  var req = ['customerKeyHash', 'routeKey', 'stateFingerprint', 'toHash', 'subjectHash', 'bodyHash', 'generatedAt', 'expiresAt'];
  for (var i = 0; i < req.length; i++) { if (snap[req[i]] == null || snap[req[i]] === '') return { ok: false, reason: 'PREVIEW_SNAPSHOT_INVALID' }; }
  return { ok: true, snapshot: snap };
}

function megIsPreviewExpired_(snapshot, nowJst) { var exp = new Date(snapshot.expiresAt).getTime(); if (isNaN(exp)) return true; return new Date(nowJst).getTime() > exp; }

function megCurrentOwnerHash_(deps) {
  var k;
  try { k = deps.getOwnerKey ? deps.getOwnerKey() : ''; } catch (e) { return { ok: false, hash: '' }; }
  k = String(k == null ? '' : k).trim();
  if (!k) return { ok: false, hash: '' };
  return { ok: true, hash: megSha256Hex_(k) };
}

function megReadPreviewSnapshotV6_(deps) {
  var rd = megReadPreviewSnapshot_(deps);   // v5（version/欠損/oversize/JSON）
  if (!rd.ok) return rd;
  if (rd.snapshot.ownerUserKeyHash == null || rd.snapshot.ownerUserKeyHash === '') return { ok: false, reason: 'PREVIEW_SNAPSHOT_INVALID' };
  return rd;
}

function refreshCustomerScreenMailPreviewV6_(customerKey, nowJst, deps, policy) {
  var C = MEGC5_CELL;
  var ttl = (policy && policy.ttlMinutes) ? Number(policy.ttlMinutes) : MEGC5_DEFAULT_TTL_MIN;
  var out = { ok: false, writes: [], clears: [], blockedReason: '', routeKey: '', stateFingerprint: '', snapshot: null, warnings: [] };
  if (!deps.lock.tryLock(MEGC5_LOCK_MS)) { out.blockedReason = 'LOCK_ACQUISITION_FAILED'; return out; }
  try {
    megClearPreviewSnapshot_(deps);
    var blockDisplay = function (reason) {
      out.blockedReason = reason;
      out.writes = [{ a1: C.subject, value: '送信不可｜' + reason }, { a1: C.body, value: 'この顧客は現在メール送信の対象外です（' + reason + '）。\n顧客を再選択して画面を再表示してください。' }];
      out.clears = [C.to];
      try { deps.writeCells(out.writes, out.clears); } catch (e) { }
      return out;
    };
    if (!customerKey) return blockDisplay('SCREEN_KEY_EMPTY');
    var g = validateMailActionBeforeDraft_(customerKey, nowJst, deps, policy);
    out.warnings = g.warnings || []; out.routeKey = g.routeKey || ''; out.stateFingerprint = g.stateFingerprint || '';
    if (!g.allow) return blockDisplay(g.blockedReason);
    var rendered = deps.renderTemplate ? deps.renderTemplate(g.routeKey, customerKey) : null;
    if (!rendered || !rendered.subject || !String(rendered.body || '').trim()) return blockDisplay('件名/本文空');
    if (MEG_UNRESOLVED_RE.test(String(rendered.subject)) || MEG_UNRESOLVED_RE.test(String(rendered.body))) return blockDisplay('UNRESOLVED_PLACEHOLDER');
    var to = deps.readEmail ? deps.readEmail(customerKey) : (g.facts.email || '');
    if (!to) return blockDisplay('宛先空');
    out.writes = [{ a1: C.to, value: to }, { a1: C.subject, value: rendered.subject }, { a1: C.body, value: rendered.body }];
    try { deps.writeCells(out.writes, []); } catch (e) { return blockDisplay('SCREEN_WRITE_FAILED'); }
    var oh = megCurrentOwnerHash_(deps);   // 所有者（取得不可なら空＝draftで必ずINVALID/ミスマッチ＝安全側）
    var genMs = new Date(nowJst).getTime();
    var snap = {
      version: 1, spreadsheetId: deps.spreadsheetId || '', sheetId: deps.sheetId || 0,
      customerKeyHash: megSha256Hex_(String(customerKey)), routeKey: g.routeKey, stateFingerprint: g.stateFingerprint,
      toHash: megSha256Hex_(String(to)), subjectHash: megSha256Hex_(String(rendered.subject)), bodyHash: megSha256Hex_(String(rendered.body)),
      ownerUserKeyHash: oh.ok ? oh.hash : '',
      generatedAt: new Date(nowJst).toISOString(), expiresAt: new Date(genMs + ttl * 60000).toISOString()
    };
    try { megSavePreviewSnapshot_(snap, deps); } catch (e) { megClearPreviewSnapshot_(deps); return blockDisplay('SNAPSHOT_SAVE_FAILED'); }
    out.ok = true; out.snapshot = snap; out.subject = rendered.subject; out.body = rendered.body; out.to = to;
    return out;
  } catch (e) {
    try { deps.writeCells([{ a1: C.subject, value: '送信不可｜生成エラー' }, { a1: C.body, value: 'メールプレビューの生成に失敗しました。顧客を再選択して画面を再表示してください。' }], [C.to]); } catch (e2) { }
    megClearPreviewSnapshot_(deps);
    out.ok = false; out.blockedReason = 'PREVIEW_GENERATION_FAILED'; out.snapshot = null; return out;
  } finally { try { deps.lock.releaseLock(); } catch (e) { } }
}

function orchestrateOptionCV6Draft_(nowJst, deps, policy) {
  var out = { drafted: false, createDraftCalls: 0, blockedReason: '', loggedAsSent: false, routeKey: '', fingerprint: '', latest: null };
  var R = function (br) { out.blockedReason = br; return out; };
  if (!deps.lock.tryLock(MEGC5_LOCK_MS)) return R('LOCK_ACQUISITION_FAILED');
  try {
    var rd = megReadPreviewSnapshotV6_(deps);
    if (!rd.ok) return R(rd.reason);
    var snap = rd.snapshot;
    if (megIsPreviewExpired_(snap, nowJst)) return R('PREVIEW_EXPIRED');
    // 所有者照合（共有03の後勝ち対策）
    var co = megCurrentOwnerHash_(deps);
    if (!co.ok || co.hash !== snap.ownerUserKeyHash) return R('PREVIEW_OWNER_MISMATCH');
    var screen = deps.readScreen();
    var key = megNz_(screen.selectionKey);
    if (!key || megSha256Hex_(key) !== snap.customerKeyHash) return R('PREVIEW_CUSTOMER_MISMATCH');
    if (megSha256Hex_(String(screen.to || '')) !== snap.toHash || megSha256Hex_(String(screen.subject || '')) !== snap.subjectHash || megSha256Hex_(String(screen.body || '')) !== snap.bodyHash) return R('PREVIEW_CONTENT_MODIFIED');
    var g = validateMailActionBeforeDraft_(key, nowJst, deps, policy);
    out.latest = g;
    if (!g.allow) {
      var b = g.blockedReason || '';
      if (/メールアドレス無効/.test(b)) return R('INVALID_EMAIL');
      if (/査定準備中/.test(b)) return R('ASSESSMENT_PREPARATION_BLOCKED');
      if (/テンプレート未整備/.test(b)) return R('TEMPLATE_NOT_FOUND');
      return R('STATE_CHANGED_AFTER_PREVIEW:' + b);
    }
    if (g.routeKey !== snap.routeKey) return R('PREVIEW_ROUTE_MISMATCH');
    if (g.stateFingerprint !== snap.stateFingerprint) return R('STATE_CHANGED_AFTER_PREVIEW');
    var rendered = deps.renderTemplate ? deps.renderTemplate(g.routeKey, key) : null;
    if (!rendered || !rendered.subject || !String(rendered.body || '').trim()) return R('件名/本文空');
    if (MEG_UNRESOLVED_RE.test(String(rendered.subject)) || MEG_UNRESOLVED_RE.test(String(rendered.body))) return R('UNRESOLVED_PLACEHOLDER');
    if (megSha256Hex_(String(rendered.subject)) !== snap.subjectHash || megSha256Hex_(String(rendered.body)) !== snap.bodyHash) return R('STATE_CHANGED_AFTER_PREVIEW');
    var to = deps.readEmail ? deps.readEmail(key) : (g.facts.email || '');
    if (!to) return R('INVALID_EMAIL');
    if (megSha256Hex_(String(to)) !== snap.toHash) return R('PREVIEW_CONTENT_MODIFIED');
    try { deps.createDraft(to, rendered.subject, rendered.body); }
    catch (e) { out.createDraftCalls = 1; out.error = String(e && e.message ? e.message : e); out.loggedAsSent = false; return R('createDraft例外:' + out.error); }
    out.drafted = true; out.createDraftCalls = 1; out.routeKey = g.routeKey; out.fingerprint = g.stateFingerprint; out.loggedAsSent = false;
    megClearPreviewSnapshot_(deps);
    return out;
  } finally { try { deps.lock.releaseLock(); } catch (e) { } }
}

function megV7BuildId_() { return MEGC7_BUILD_ID; }

function megV7ReadFlags_(deps) {
  try {
    var e = deps.props.getProperty(MEGC7_FLAG.enabled);
    var m = deps.props.getProperty(MEGC7_FLAG.maintenance);
    return { error: false, enabled: (e === 'true'), maintenance: (m === 'true'), rawEnabled: e, rawMaintenance: m };
  } catch (err) { return { error: true, enabled: false, maintenance: false }; }
}

function megV7IsEnabled_(deps) { var f = megV7ReadFlags_(deps); return f.error ? false : f.enabled === true; }

function megV71ReadProp_(deps, key) {
  var raw;
  try { raw = deps.props.getProperty(key); } catch (e) { return { state: 'error' }; }
  if (raw == null || raw === '') return { state: 'missing', raw: raw };
  if (raw === 'true') return { state: 'true', raw: raw };
  if (raw === 'false') return { state: 'false', raw: raw };
  return { state: 'invalid', raw: raw };
}

function megV71FormulaState_(deps) {
  var cells = ['B23', 'B24', 'A27'];
  for (var i = 0; i < cells.length; i++) {
    var f; try { f = deps.getFormula(cells[i]); } catch (e) { return 'unreadable'; }
    if (f == null) return 'unreadable';
    if (megSha256Hex_(String(f)) !== MEGC71_FORMULA_SHA[cells[i]]) return 'mismatch';
  }
  return 'match';
}

function routeDraftEntryV71_(deps) {
  var e = megV71ReadProp_(deps, MEGC7_FLAG.enabled);
  var m = megV71ReadProp_(deps, MEGC7_FLAG.maintenance);

  // Properties読取エラー（どちらか）：旧数式完全一致のときだけ Legacy 限定フォールバック。それ以外は遮断。
  if (e.state === 'error' || m.state === 'error') {
    var fsE = megV71FormulaState_(deps);
    if (fsE === 'match') return { path: 'legacy', reason: 'FLAG_READ_FAILED_DORMANT_FALLBACK', warning: 'FLAG_READ_FAILED_DORMANT_FALLBACK' };
    return { path: 'block', reason: 'FEATURE_FLAG_STATE_UNCERTAIN' };
  }

  // MAINTENANCE を明示取得できた場合：true は常に遮断／invalid は遮断／missing・false は継続
  if (m.state === 'true') return { path: 'block', reason: 'MAINTENANCE' };
  if (m.state === 'invalid') return { path: 'block', reason: 'FEATURE_FLAG_STATE_UNCERTAIN' };

  // ENABLED 判定
  if (e.state === 'true') return { path: 'v7', reason: 'ENABLED' };
  if (e.state === 'invalid') return { path: 'block', reason: 'FEATURE_FLAG_STATE_UNCERTAIN' };
  // missing / false：旧数式が完全一致（＝真に休眠）のときだけ Legacy。移行済み/途中/判定不能は遮断。
  var fs = megV71FormulaState_(deps);
  if (fs === 'match') return { path: 'legacy', reason: 'DISABLED' };
  return { path: 'block', reason: 'FEATURE_FLAG_STATE_UNCERTAIN' };
}

function draftEntryV72_(deps) {
  var out = { path: '', blockedReason: '', drafted: false, createDraftCalls: 0, ranLegacy: false, lockAcquired: false, lockReleased: false, warning: undefined };
  // 1-2. まず DocumentLock。取得失敗＝activate/rollback等が保持中＝移行中 → 全面遮断（createDraft 0）
  if (!deps.lock.tryLock(deps.lockMs == null ? MEGC72_ENTRY_LOCK_MS : deps.lockMs)) {
    out.blockedReason = 'MAIL_ENGINE_BUSY';
    return out;
  }
  out.lockAcquired = true;
  try {
    // 3. ロック取得後にフラグ＋数式判定（移行中はここへ来ない＝activateがロック保持中のため）
    var r = routeDraftEntryV71_({ props: deps.props, getFormula: deps.getFormula });
    out.path = r.path; out.reason = r.reason; out.warning = r.warning;
    // 4. Legacy または v7安全処理（いずれも no-lock。入口が既にロック保持）
    if (r.path === 'legacy') { out.ranLegacy = true; if (deps.runLegacy) deps.runLegacy(); return out; }
    if (r.path === 'v7') { var res = deps.runV7 ? deps.runV7() : { drafted: false, createDraftCalls: 0 }; out.drafted = !!res.drafted; out.createDraftCalls = res.createDraftCalls || 0; return out; }
    out.blockedReason = r.reason; return out;   // block（MAINTENANCE / FEATURE_FLAG_STATE_UNCERTAIN）
  } finally {
    // 5. finallyで必ず解放
    try { deps.lock.releaseLock(); out.lockReleased = true; } catch (e) { }
  }
}
