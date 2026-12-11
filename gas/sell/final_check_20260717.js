/* ============================================================
 * final_check_20260717.js — 2026-07-17 追加確認・修正の実行/検証ヘルパー
 *   ① dryRunAoAmImpact_20260717()      : AO/AM上書き影響の dry-run（読み取り専用・書込なし）
 *   ② runWrongNumberTest_20260717()    : 番号誤り通し試験（固定テスト顧客のみ・下書き作成まで）
 *   ③ finishWrongNumberTest_20260717() : 上記の後始末（テスト下書き削除＋テスト顧客の状態復元）
 *
 * 【安全】実顧客は一切対象にしない。テスト顧客は「テスト テスト」かつ反響ID IW-20260415-001 の
 *   完全一致でのみ実行。宛先は管理された内部テスト宛先（オーナー自身）へ一時変更し、後で必ず復元。
 *   メール送信はしない（下書きのみ）。既存の正規経路 createGmailDraftFromCustomerScreen を使用。
 * ========================================================== */

var FC_MANAGED_TEST_TO = 'housedo.toujinishi@gmail.com'; // 管理された内部テスト宛先（このシート/GASのオーナー自身）
var FC_TEST_NAME       = 'テスト テスト';
var FC_TEST_REACTION   = 'IW-20260415-001';              // 反響ID(31列)完全一致で本人確認

/* 本試験の途中で作られ得たテスト下書きを検出・削除（ゴミ箱へ）。
 *   直近2時間以内・件名がテンプレ件名・宛先がテスト系(yasashiihikari12/オーナー自身)の下書きだけを対象にする。
 *   まず listOnly=true で一覧確認 → 問題なければ削除実行。実顧客の既存下書きは対象にしない設計。 */
function cleanupWrongNumberTestDrafts_20260717(listOnly){
  var subjects = ['不動産査定のご依頼について', 'お電話番号確認のお願い'];
  var toTargets = ['yasashiihikari12@gmail.com', FC_MANAGED_TEST_TO];
  var nowMs = new Date().getTime();
  var windowMs = 2 * 60 * 60 * 1000; // 2時間
  var drafts = GmailApp.getDrafts();
  var listed = [], trashed = [];
  for (var i = 0; i < drafts.length; i++){
    var m = drafts[i].getMessage();
    var to = fcNz_(m.getTo()), subj = fcNz_(m.getSubject());
    var dt = m.getDate();
    var recent = dt && (nowMs - dt.getTime()) <= windowMs;
    var toHit = toTargets.some(function(t){ return to.indexOf(t) >= 0; });
    var subjHit = subjects.some(function(s){ return subj.indexOf(s) >= 0; });
    var isTest = recent && toHit && subjHit;
    listed.push((isTest ? '[TEST] ' : '') + (dt ? Utilities.formatDate(dt, 'Asia/Tokyo', 'MM/dd HH:mm') : '') + ' | ' + to + ' | ' + subj);
    if (isTest && !listOnly){ try { m.moveToTrash(); trashed.push(to + ' | ' + subj); } catch (e) {} }
  }
  Logger.log('DRAFT CLEANUP listOnly=' + (!!listOnly) + ' trashed=' + trashed.length);
  Logger.log('DRAFTS(' + listed.length + '): ' + listed.slice(0, 30).join('  ||  '));
  return { trashed: trashed.length, listed: listed };
}
/** 一覧のみ（削除しない）。まずこれで対象を確認する。 */
function listWrongNumberTestDrafts_20260717(){ return cleanupWrongNumberTestDrafts_20260717(true); }
var FC_SNAP_SHEET      = '99_番号誤り試験_状態退避';       // スナップショット/下書きID退避
var FC_RESULT_PREFIX   = '99_番号誤り試験結果_';

function fcNz_(v){ return String(v == null ? '' : v).trim(); }
function fcFmt_(v){
  if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
  return String(v == null ? '' : v);
}
function fcIsBlank_(v){ return v === '' || v == null; }

/* 01ヘッダから bc(02表示対象)/note(取込メモ+査定理由原文) を解決（isFixedTestCustomer_ 用） */
function fcResolveBcNote_(sh1, rowValues){
  var lc = sh1.getLastColumn();
  var hs = sh1.getRange(1, 1, 1, lc).getValues()[0].map(function(h){ return fcNz_(h); });
  var cBc = hs.indexOf('02表示対象'), cMemo = hs.indexOf('取込メモ'), cAssess = hs.indexOf('査定理由原文');
  var bc = cBc >= 0 ? rowValues[cBc] : '';
  var note = (cMemo >= 0 ? fcNz_(rowValues[cMemo]) : '') + ' ' + (cAssess >= 0 ? fcNz_(rowValues[cAssess]) : '');
  return { bc: bc, note: note };
}

/* ============================================================
 * ① AO/AM上書き影響の dry-run（読み取り専用・AO/AMには一切書き込まない）
 *   新ロジック(writeKpiBackTo01_)＝「初回架電/初回接触の日時・分数は既存非空なら維持・空欄のみ記入」
 *   を適用した場合の before/after を全行ぶん計算し、
 *     ・既存AM変更件数 / 既存AO変更件数（＝0 であるべき）
 *     ・AM空欄補填件数 / AO空欄補填件数
 *   を集計。詳細は 99_AO_AM_dryrun_<stamp> シートへ出力（AO/AM本体は不変更）。
 * ========================================================== */
function dryRunAoAmImpact_20260717(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1 || sh1.getLastRow() < 2) throw new Error('01が空');
  var now = new Date();
  var today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var stamp = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyyMMdd_HHmm');

  var events = readLogEvents_(ss);
  var rows = buildKpiRows_(ss, events, today0);        // 集計対象(テスト/重複/対象外は除外済み)
  var byRow = {}; rows.forEach(function(r){ byRow[r.row01] = r; });

  var cols = ensureKpiColumns_(sh1);                   // 列の確保のみ（既存ヘッダ/値は不変更）
  var n = sh1.getLastRow() - 1;
  var curAM = sh1.getRange(2, cols['初回架電日時'], n, 1).getValues();
  var curAO = sh1.getRange(2, cols['初回接触日時'], n, 1).getValues();
  var name1 = sh1.getRange(2, COL.customerName, n, 1).getValues();
  var key1  = sh1.getRange(2, COL.customerKey, n, 1).getValues();

  var amExistChg = 0, aoExistChg = 0, amFill = 0, aoFill = 0;
  var detail = [['01行', 'key', '顧客名', 'before_AM', 'after_AM', 'AM_changed', 'AM_kind', 'before_AO', 'after_AO', 'AO_changed', 'AO_kind']];
  for (var i = 0; i < n; i++){
    var row01 = i + 2;
    var r = byRow[row01];
    var bAM = curAM[i][0], bAO = curAO[i][0];
    var compAM = r ? (r.firstCall || '') : '';         // 集計対象外(r無)は計算値なし=空
    var compAO = r ? (r.firstContact || '') : '';
    var aAM = !fcIsBlank_(bAM) ? bAM : compAM;          // 既存非空は維持・空欄のみ計算値
    var aAO = !fcIsBlank_(bAO) ? bAO : compAO;
    var amChg = fcFmt_(bAM) !== fcFmt_(aAM);
    var aoChg = fcFmt_(bAO) !== fcFmt_(aAO);
    var amKind = '', aoKind = '';
    if (amChg){ if (!fcIsBlank_(bAM)){ amExistChg++; amKind = '既存変更(異常)'; } else { amFill++; amKind = '空欄補填'; } }
    if (aoChg){ if (!fcIsBlank_(bAO)){ aoExistChg++; aoKind = '既存変更(異常)'; } else { aoFill++; aoKind = '空欄補填'; } }
    if (amChg || aoChg){
      detail.push([row01, fcNz_(key1[i][0]), fcNz_(name1[i][0]), fcFmt_(bAM), fcFmt_(aAM), amChg ? 'Y' : '', amKind, fcFmt_(bAO), fcFmt_(aAO), aoChg ? 'Y' : '', aoKind]);
    }
  }

  var outName = '99_AO_AM_dryrun_' + stamp;
  var sh = ss.getSheetByName(outName); if (!sh) sh = ss.insertSheet(outName); else sh.clear();
  sh.getRange(1, 1, 1, 4).setValues([['AO/AM上書き影響 dry-run(読み取り専用)', '生成: ' + stamp,
    '既存AM変更:' + amExistChg + ' / 既存AO変更:' + aoExistChg, 'AM空欄補填:' + amFill + ' / AO空欄補填:' + aoFill]]).setFontWeight('bold');
  sh.getRange(3, 1, detail.length, detail[0].length).setValues(detail);
  Logger.log('AO/AM dry-run: 既存AM変更=' + amExistChg + ' 既存AO変更=' + aoExistChg + ' / AM空欄補填=' + amFill + ' AO空欄補填=' + aoFill + ' / 詳細=' + outName);
  return { amExistChg: amExistChg, aoExistChg: aoExistChg, amFill: amFill, aoFill: aoFill, sheet: outName, detailRows: detail.length - 1 };
}

/* ============================================================
 * ② 番号誤り通し試験（固定テスト顧客のみ・下書き作成まで）
 * ========================================================== */
function runWrongNumberTest_20260717(){
  var ss  = SpreadsheetApp.getActiveSpreadsheet();
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  var sh6 = ss.getSheetByName(SHEET_LOG);
  if (!sh1 || !sh3 || !sh6) throw new Error('[中止] 必要シート不足(01/03/06)');
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');

  // 1) 固定テスト顧客を「名前＋反響ID」完全一致で特定（実顧客保護）
  var lastCol = sh1.getLastColumn();
  var data = sh1.getRange(1, 1, sh1.getLastRow(), lastCol).getValues();
  var rowIdx = -1;
  for (var i = 1; i < data.length; i++){
    if (fcNz_(data[i][COL.customerName - 1]) === FC_TEST_NAME && fcNz_(data[i][COL.reactionId - 1]) === FC_TEST_REACTION){ rowIdx = i; break; }
  }
  if (rowIdx < 0) throw new Error('[中止] 固定テスト顧客(name=' + FC_TEST_NAME + ' / 反響ID=' + FC_TEST_REACTION + ')が01に無い。実顧客保護のため中止。');
  var row01 = rowIdx + 1;
  var afKey = fcNz_(data[rowIdx][COL.customerKey - 1]);
  if (!afKey) throw new Error('[中止] テスト顧客のAF完全キー(32列)が空。中止。');
  // 二重ガード: 反響ID一致＋isFixedTestCustomer_ 判定
  var bn = fcResolveBcNote_(sh1, data[rowIdx]);
  if (data[rowIdx][COL.reactionId - 1] !== FC_TEST_REACTION && fcNz_(data[rowIdx][COL.reactionId - 1]) !== FC_TEST_REACTION) throw new Error('[中止] 反響ID不一致。中止。');
  if (!isFixedTestCustomer_(FC_TEST_NAME, afKey, bn.bc, bn.note)) throw new Error('[中止] isFixedTestCustomer_ が false。実顧客の可能性→中止。');

  // 2) スナップショット（テスト前の全列値を退避＝復元用）
  var snapRow = data[rowIdx].slice();
  var prevB5 = sh3.getRange('B5').getValue();
  var prevZ1 = sh3.getRange('Z1').getValue();
  var snap = { stamp: stamp, row01: row01, afKey: afKey, lastCol: lastCol,
    snapRow: snapRow.map(function(v){ return (v instanceof Date) ? { __d: v.getTime() } : v; }),
    prevB5: prevB5, prevZ1: prevZ1, origEmail: fcNz_(data[rowIdx][COL.email - 1]),
    log6BeforeLastRow: sh6.getLastRow(), draftId: '' };

  // 3) 03の顧客選択をテスト顧客へ。固定テスト顧客はB5候補(Z:AA)に無く入力規則で弾かれるため、
  //    B5の入力規則を一時解除し、B5に「候補外の非空値(=テスト顧客の表示名)」を入れる。
  //    03メール数式 selectedKey=IFERROR(XLOOKUP($B$5,Z:AA),$Z$1) は、B5がZ:AAに無ければ Z1 にフォールバックする。
  //    ※B5を空にすると XLOOKUP("") が別の空行にマッチし誤った顧客に解決するため、必ず非空値にする。
  //   ※B5にはZ列(候補表示名)に「絶対に存在しないセンチネル文字列」を入れる。afKeyや表示名を入れると
  //     XLOOKUP($B$5,Z:AA)が成功してAA側の別キーに解決してしまう（テスト顧客のキーは表示風でZに載るため）。
  //     センチネルなら XLOOKUP は#N/A→IFERROR→$Z$1(=afKey) にフォールバックし、正しくテスト顧客へ解決する。
  var b5range = sh3.getRange('B5');
  var b5rule = b5range.getDataValidation();       // 復元用（in-memory）
  var disp = '__WN_TEST_SELECT_' + stamp + '__';  // Z列に存在しないセンチネル
  b5range.clearDataValidations();                 // 一時解除
  b5range.setValue(disp);                          // 候補外の非空値 → XLOOKUP不一致 → Z1(afKey)へフォールバック
  sh3.getRange('Z1').setValue(afKey);

  // 4) 宛先を管理された内部テスト宛先へ一時変更（01メール列・復元対象）
  sh1.getRange(row01, COL.email).setValue(FC_MANAGED_TEST_TO);
  SpreadsheetApp.flush();

  // 5) 電話番号誤り を既存正規経路 applyAction_ で適用（01更新＋06記録）
  var log6Before = sh6.getLastRow();
  var jBefore = fcNz_(snapRow[COL.callStatus - 1]);
  var nBefore = fcNz_(snapRow[COL.currentStatus - 1]);
  // 【2026-07-20 Phase4】通常保存と同一の完全payloadを渡す。必須条件を満たさなければ書込み拒否される(迂回不能)。
  var wnPayload = buildActionPayload_(ss, { actionName: '電話番号誤り', customerKey: afKey, staff: 'システムテスト', memo: '[番号誤り通し試験]', source: '99_番号誤り試験', performedList: [] });
  applyAction_(ss, wnPayload);
  SpreadsheetApp.flush();

  // 6) 検証: 01のJ・N と 06ログ増加
  var after = sh1.getRange(row01, 1, 1, lastCol).getValues()[0];
  var jAfter = fcNz_(after[COL.callStatus - 1]);
  var nAfter = fcNz_(after[COL.currentStatus - 1]);
  var log6After = sh6.getLastRow();
  var jnOk = (jAfter === '番号誤り' && nAfter === '電話番号誤り');
  var logOk = (log6After === log6Before + 1);

  // 7) 03メール件名/本文が「番号誤り専用」へ切替（getMailFieldsFromCustomerScreen_）
  var mail = getMailFieldsFromCustomerScreen_();
  var subjOk = /お電話番号確認のお願い/.test(mail.subject || '');
  var toOk = (fcNz_(mail.to) === FC_MANAGED_TEST_TO);
  // 【DBG】selectedKey 解決の切り分け
  var dbgB5 = fcNz_(sh3.getRange('B5').getDisplayValue());
  var dbgZ1 = fcNz_(sh3.getRange('Z1').getDisplayValue());
  var dbgJofTest = fcNz_(sh1.getRange(row01, COL.callStatus).getValue());
  var dbgEmailOfTest = fcNz_(sh1.getRange(row01, COL.email).getValue());
  Logger.log('DBG disp=[' + disp + '] afKey=[' + afKey + '] B5now=[' + dbgB5 + '] Z1now=[' + dbgZ1 + '] | 01test J=' + dbgJofTest + ' email=' + dbgEmailOfTest + ' | toCell=' + mail.toCell + '=' + mail.to + ' | subjCell=' + mail.subjectCell + '="' + String(mail.subject).slice(0, 40) + '"');

  // 8) 既存正規経路で Gmail下書きを作成（送信しない）
  createGmailDraftFromCustomerScreen();
  SpreadsheetApp.flush();
  Utilities.sleep(1500);

  // 9) 作成された下書きを件名一致で特定（宛先も管理宛先で二重確認）
  var mydraft = null, draftId = '', draftTo = '', draftSubj = '', draftBodyHead = '';
  var drafts = GmailApp.getDrafts();
  for (var d = drafts.length - 1; d >= 0; d--){
    var msg = drafts[d].getMessage();
    if (fcNz_(msg.getSubject()) === fcNz_(mail.subject) && fcNz_(msg.getTo()).indexOf(FC_MANAGED_TEST_TO) >= 0){ mydraft = drafts[d]; break; }
  }
  if (mydraft){ var m2 = mydraft.getMessage(); draftId = mydraft.getId(); draftTo = m2.getTo(); draftSubj = m2.getSubject(); draftBodyHead = String(m2.getPlainBody() || '').slice(0, 120); }
  snap.draftId = draftId;

  // 9.5) 03の顧客選択(B5/Z1)を元へ戻し、B5の入力規則を復元（下書きは捕捉済み）。
  //      01テスト行(J/N/email)＋06テストログは finishWrongNumberTest_20260717 が復元する。
  try { b5range.setValue(snap.prevB5); } catch (eR1) {}
  try { sh3.getRange('Z1').setValue(snap.prevZ1); } catch (eR2) {}
  try { if (b5rule) b5range.setDataValidation(b5rule); } catch (eR3) {}

  // 退避シートへ snapshot(JSON) を保存（復元関数が読む）
  var shSnap = ss.getSheetByName(FC_SNAP_SHEET); if (!shSnap) shSnap = ss.insertSheet(FC_SNAP_SHEET); else shSnap.clear();
  shSnap.getRange(1, 1).setValue(JSON.stringify(snap));
  try { shSnap.hideSheet(); } catch (e) {}

  // 結果シートへ before/after を記録
  var resName = FC_RESULT_PREFIX + stamp;
  var shR = ss.getSheetByName(resName); if (!shR) shR = ss.insertSheet(resName); else shR.clear();
  var rec = [
    ['番号誤り通し試験 結果', '生成: ' + stamp, ''],
    ['対象顧客', FC_TEST_NAME, '反響ID=' + FC_TEST_REACTION + ' / AF=' + afKey + ' / 01行=' + row01],
    ['― テスト前 ―', '', ''],
    ['J(通電状況)', jBefore, ''],
    ['N(現在ステータス)', nBefore, ''],
    ['メール(01)', snap.origEmail, '→ テスト中は ' + FC_MANAGED_TEST_TO + ' に一時変更'],
    ['06ログ最終行', log6Before, ''],
    ['― テスト後 ―', '', ''],
    ['J(通電状況)', jAfter, jnOk ? 'OK(番号誤り)' : '要確認'],
    ['N(現在ステータス)', nAfter, jnOk ? 'OK(電話番号誤り)' : '要確認'],
    ['06ログ最終行', log6After, logOk ? 'OK(+1)' : '要確認'],
    ['03メール件名', mail.subject, subjOk ? 'OK(番号誤り専用へ切替)' : '要確認'],
    ['03メール宛先', mail.to, toOk ? 'OK(管理テスト宛先)' : '要確認'],
    ['― Gmail下書き ―', '', ''],
    ['下書きID', draftId, draftId ? '作成OK(送信していない)' : '⚠下書き未検出'],
    ['下書き宛先', draftTo, ''],
    ['下書き件名', draftSubj, ''],
    ['下書き本文(冒頭)', draftBodyHead, ''],
    ['判定', (jnOk && logOk && subjOk && toOk && draftId) ? '成功' : '要確認',
      '確認後 finishWrongNumberTest_20260717() を実行して下書き削除＋状態復元'],
    ['本文全文(参考)', String(mail.body || '').slice(0, 800), '']
  ];
  shR.getRange(1, 1, rec.length, 3).setValues(rec);

  Logger.log('番号誤り試験: J=' + jAfter + ' N=' + nAfter + ' 06=' + log6Before + '→' + log6After + ' 件名OK=' + subjOk + ' 宛先=' + mail.to + ' 下書きID=' + draftId);
  ss.toast('番号誤り試験(下書き作成まで)完了。結果=' + resName + '。確認後 finishWrongNumberTest_20260717 を実行。', '番号誤り試験', 10);
  return { jAfter: jAfter, nAfter: nAfter, log6Before: log6Before, log6After: log6After, subjOk: subjOk, toOk: toOk, draftId: draftId, result: resName, jnOk: jnOk, logOk: logOk };
}

/* ============================================================
 * ③ 後始末: テスト下書き削除（ゴミ箱へ）＋テスト顧客の状態を完全復元
 * ========================================================== */
function finishWrongNumberTest_20260717(){
  var ss  = SpreadsheetApp.getActiveSpreadsheet();
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  var sh6 = ss.getSheetByName(SHEET_LOG);
  var shSnap = ss.getSheetByName(FC_SNAP_SHEET);
  if (!shSnap) throw new Error('[中止] 退避シートが無い。runWrongNumberTest_20260717 を先に実行。');
  var snap = JSON.parse(fcNz_(shSnap.getRange(1, 1).getValue()));
  var row01 = snap.row01, lastCol = snap.lastCol, afKey = snap.afKey;

  // 安全確認: 復元対象行が今もテスト顧客であること
  var curName = fcNz_(sh1.getRange(row01, COL.customerName).getValue());
  var curReact = fcNz_(sh1.getRange(row01, COL.reactionId).getValue());
  if (curName !== FC_TEST_NAME || curReact !== FC_TEST_REACTION) throw new Error('[中止] 復元対象行が固定テスト顧客でない。中止。');

  var log = [];

  // (a) テスト下書きをゴミ箱へ（恒久削除でなくtrash＝復元可）
  var draftDeleted = false;
  if (snap.draftId){
    try {
      var drafts = GmailApp.getDrafts();
      for (var d = 0; d < drafts.length; d++){
        if (drafts[d].getId() === snap.draftId){ drafts[d].getMessage().moveToTrash(); draftDeleted = true; break; }
      }
    } catch (e) { log.push('下書き削除エラー:' + e.message); }
  }
  log.push('テスト下書き削除(ゴミ箱)=' + (draftDeleted ? 'OK' : '未実施/未検出'));

  // (b) 01テスト行を全列スナップショットへ復元
  var restore = snap.snapRow.map(function(v){ return (v && v.__d != null) ? new Date(v.__d) : v; });
  sh1.getRange(row01, 1, 1, lastCol).setValues([restore]);
  log.push('01テスト行 全列復元=OK');

  // (c) 06に追加された当試験のログ行を削除（最終行がテストキー＋テストメモの時のみ）
  var removed6 = false;
  if (sh6.getLastRow() > snap.log6BeforeLastRow){
    var lr = sh6.getLastRow();
    var vals = sh6.getRange(lr, 1, 1, 15).getValues()[0];
    var keyCol = fcNz_(vals[14]);      // O列=顧客選択名(キー)
    var memoJoined = vals.map(function(x){ return fcNz_(x); }).join(' ');
    if (keyCol === afKey && /番号誤り通し試験/.test(memoJoined) && lr === snap.log6BeforeLastRow + 1){
      sh6.deleteRow(lr); removed6 = true;
    }
  }
  log.push('06テストログ行 削除=' + (removed6 ? 'OK' : 'スキップ(条件不一致/既に無し)'));

  // (d) 03の選択を元へ
  sh3.getRange('B5').setValue(snap.prevB5);
  sh3.getRange('Z1').setValue(snap.prevZ1);
  try { refreshHistoryForSelected_(); } catch (e) {}
  log.push('03選択(B5/Z1)復元=OK');

  SpreadsheetApp.flush();

  // 復元後の値を確認
  var after = sh1.getRange(row01, 1, 1, lastCol).getValues()[0];
  var jNow = fcNz_(after[COL.callStatus - 1]), nNow = fcNz_(after[COL.currentStatus - 1]), mailNow = fcNz_(after[COL.email - 1]);
  log.push('復元後 J=' + jNow + ' N=' + nNow + ' メール=' + mailNow);

  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var resName = '99_番号誤り試験_復元結果_' + stamp;
  var shR = ss.getSheetByName(resName); if (!shR) shR = ss.insertSheet(resName); else shR.clear();
  shR.getRange(1, 1, log.length, 1).setValues(log.map(function(x){ return [x]; }));
  try { snap.finished = true; snap.draftDeleted = draftDeleted; shSnap.getRange(1, 1).setValue(JSON.stringify(snap)); } catch (e) {}

  ss.toast('番号誤り試験の後始末完了(下書き削除＋テスト顧客復元)。結果=' + resName, '番号誤り試験 復元', 10);
  Logger.log(log.join(' / '));
  return { draftDeleted: draftDeleted, removed6: removed6, jNow: jNow, nNow: nNow, mailNow: mailNow, result: resName };
}
