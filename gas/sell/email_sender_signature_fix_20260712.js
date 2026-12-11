/* ============================================================
 * email_sender_signature_fix_20260712.js — メール送信者名の芳村統一＋末尾署名削除（2026-07-12）
 *
 * 【目的】09_ルート別メール正本 G列（本文）の全61テンプレを次の確定仕様へ統一。
 *   ・冒頭名乗り: 「ハウスドゥ 東寺西の{担当者}です。」→「ハウスドゥ東寺西の売却サポート担当です。」
 *     （担当が杤岡/芳村/その他でも、自動生成メールの送信者名は常に芳村に固定）
 *   ・末尾: 「よろしくお願いいたします。」で終了。以降の署名ブロック
 *     （空行＋ハウスドゥ 東寺西＋ハウステイト株式会社＋{担当者}）を削除。
 *   ・本文途中は変更しない。F列件名・A列ルートキー・その他列は不変。SMSは対象外。
 *
 * 【安全】実行前に 09全体を 99_09メール署名修正前バックアップ_日時 へ複製。
 *   61件全件が想定形式（冒頭名乗り＋末尾署名）であることを検証し、1件でも想定外なら無変更で中止。
 *   バックアップ失敗時も無変更で中止。書込は G列のみ。結果は 99_メール送信者署名修正結果_日時。
 *
 * ※再生成コード側（コード.js MAIL_APPLY_TEMPLATES/MAIL_TEMPLATES_V2、wrong_number.js WN_BODY）も
 *   同仕様へ別途修正済み（再実行時の再混入防止）。mailBodyFormula_ は差込のみで署名非関与＝変更なし。
 * ========================================================== */
function applyEmailSenderSignatureFix_20260712(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh9 = ss.getSheetByName('09_ルート別メール正本');
  if (!sh9) throw new Error('[中止] 09_ルート別メール正本が見つかりません(無変更)');

  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName  = '99_09メール署名修正前バックアップ_' + stamp;
  var resName = '99_メール送信者署名修正結果_' + stamp;
  [bkName, resName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートあり(無変更): ' + n); });

  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var INTRO_OLD_SP = 'ハウスドゥ 東寺西の{担当者}です。';   // スペースあり
  var INTRO_OLD_NS = 'ハウスドゥ東寺西の{担当者}です。';    // スペースなし
  var INTRO_NEW    = 'ハウスドゥ東寺西の売却サポート担当です。';
  var CLOSING      = 'よろしくお願いいたします。';
  var SIG_TAIL_RE  = /よろしくお願いいたします。\s*ハウスドゥ ?東寺西\s*ハウステイト株式会社\s*\{担当者\}\s*$/;

  var last = sh9.getLastRow();
  if (last < 2) throw new Error('[中止] 09にデータがありません(無変更)');
  var rng = sh9.getRange(2, 1, last - 1, 7);   // A〜G
  var vals = rng.getValues();

  // ---- 事前検証: A/G有りの対象を収集し、全件に冒頭名乗り＋末尾署名があること ----
  var targets = [];
  var preErrs = [];
  vals.forEach(function(r, i){
    var key = nz(r[0]);
    var body = String(r[6] == null ? '' : r[6]);
    if (!key || nz(body) === '') return;
    var hasIntro = (body.indexOf(INTRO_OLD_SP) >= 0) || (body.indexOf(INTRO_OLD_NS) >= 0);
    var hasSig   = SIG_TAIL_RE.test(body);
    if (!hasIntro) preErrs.push('行' + (i + 2) + ' [' + key + '] 冒頭「{担当者}です。」名乗りなし');
    if (!hasSig)   preErrs.push('行' + (i + 2) + ' [' + key + '] 末尾署名が想定形式でない');
    targets.push({ idx: i, row: i + 2, key: key });
  });
  if (targets.length !== 61) preErrs.unshift('対象本文が' + targets.length + '件(期待61)');
  if (preErrs.length) throw new Error('[中止] 想定外の形式のため無変更で中止: ' + preErrs.slice(0, 6).join(' / ') + (preErrs.length > 6 ? ' …他' + (preErrs.length - 6) + '件' : ''));

  // ---- バックアップ(09全体)。失敗なら本文未変更で中止 ----
  try { sh9.copyTo(ss).setName(bkName); }
  catch (eB){ throw new Error('[中止] 09バックアップ失敗のため本文未変更: ' + (eB && eB.message)); }

  // ---- 変換(メモリ上・G列のみ) ----
  var introFixed = 0, sigRemoved = 0;
  var newG = vals.map(function(r){ return [r[6]]; });   // 既定は現状G(非対象行は不変)
  targets.forEach(function(t){
    var b = String(vals[t.idx][6]);
    var before = b;
    // 冒頭: 芳村へ固定(スペース有無どちらも吸収)
    b = b.split(INTRO_OLD_SP).join(INTRO_NEW).split(INTRO_OLD_NS).join(INTRO_NEW);
    if (b !== before) introFixed++;
    // 末尾: 「よろしくお願いいたします。」以降(署名ブロック)を削除して終了(末尾空白も残さない)
    var pos = b.lastIndexOf(CLOSING);
    if (pos >= 0){
      var cut = b.slice(0, pos + CLOSING.length);
      if (cut !== b) sigRemoved++;
      b = cut;
    }
    newG[t.idx] = [b];
  });

  // ---- 書込(G列=7 のみ) ----
  sh9.getRange(2, 7, newG.length, 1).setValues(newG);
  SpreadsheetApp.flush();

  // ---- 事後検証 ----
  var after = sh9.getRange(2, 1, last - 1, 7).getValues();
  var vFixed = 0, vTantoLeft = 0, vSigLeft = 0, vClosingEnd = 0, vSubjChanged = 0, vKeyChanged = 0, vOtherChanged = 0;
  after.forEach(function(r, i){
    if (String(r[5]) !== String(vals[i][5])) vSubjChanged++;   // F件名
    if (String(r[0]) !== String(vals[i][0])) vKeyChanged++;    // Aキー
    // B〜E(1..4)不変
    for (var c = 1; c <= 4; c++){ if (String(r[c]) !== String(vals[i][c])) { vOtherChanged++; break; } }
  });
  var closingEndRe = new RegExp('よろしくお願いいたします。\\s*$');
  targets.forEach(function(t){
    var body = String(after[t.idx][6]);
    if (body.indexOf(INTRO_NEW) >= 0) vFixed++;
    if (/\{担当者\}/.test(body)) vTantoLeft++;
    if (/ハウステイト株式会社/.test(body)) vSigLeft++;
    if (closingEndRe.test(body)) vClosingEnd++;
  });
  var errs = [];
  if (vFixed !== 61) errs.push('冒頭「芳村」が' + vFixed + '/61');
  if (vTantoLeft !== 0) errs.push('{担当者}残存' + vTantoLeft + '件');
  if (vSigLeft !== 0) errs.push('末尾署名(ハウステイト株式会社)残存' + vSigLeft + '件');
  if (vClosingEnd !== 61) errs.push('「よろしく…」終端が' + vClosingEnd + '/61');
  if (vSubjChanged !== 0) errs.push('F件名が変化' + vSubjChanged + '件');
  if (vKeyChanged !== 0) errs.push('Aキーが変化' + vKeyChanged + '件');
  if (vOtherChanged !== 0) errs.push('B〜E列が変化' + vOtherChanged + '件');

  // ---- 結果ログ ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['メール送信者署名 修正結果', '生成: ' + stamp, '判定', errs.length ? 'NG' : 'OK']]);
  w([['対象件数', targets.length + '件', '修正成功件数', vFixed + '件']]);
  w([['冒頭を芳村へ固定', introFixed + '件', '末尾署名を削除', sigRemoved + '件']]);
  w([['{担当者}残存', vTantoLeft + '件', '末尾署名残存', vSigLeft + '件']]);
  w([['「よろしく…」で終端', vClosingEnd + '/61', 'F列件名不変', vSubjChanged === 0 ? 'OK(不変)' : '⚠' + vSubjChanged + '件変化']]);
  w([['A列ルートキー不変', vKeyChanged === 0 ? 'OK(不変)' : '⚠' + vKeyChanged + '件変化', 'その他列(B〜E)不変', vOtherChanged === 0 ? 'OK(不変)' : '⚠' + vOtherChanged + '件変化']]);
  w([['変更列', 'G列(本文)のみ', 'SMS', '非対象(変更なし)']]);
  w([['バックアップ', bkName]]);
  w([['エラー', errs.length ? errs.join(' / ') : 'なし']]);
  w([['ロールバック', bkName + ' の G列を 09 に戻す(または同バックアップから復元)']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 240); out.setColumnWidth(4, 240); } catch (e5) {}

  if (errs.length) throw new Error('[停止] 修正後検証NG: ' + errs.join(' / ') + '。バックアップ=' + bkName);
  ss.toast('メール送信者名を芳村に統一＋末尾署名を削除(09本文' + vFixed + '件)。ログ=' + resName, 'メール署名修正', 8);
  return { target: targets.length, fixed: vFixed, introFixed: introFixed, sigRemoved: sigRemoved, backup: bkName, sheet: resName, errs: errs };
}
