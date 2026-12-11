/* ============================================================
 * email_wording_fix_20260712.js — 09メール本文の旧表現修正（B区分26件）2026-07-12
 *
 * 監査でB区分となった26ルートのG列本文だけを、文脈単位で新表現へ置換する一度きりの関数。
 * G列全体への無差別置換はしない（26キーの許可リストのみ）。件名F・キーA・他列・他35件・
 * 修正済み基準ルート(住み替え・居住中|初動中|通電済み)・SMSは変更しない。
 *
 * 置換(文単位・前後文脈込み):
 *  R1 「お伺いした内容をもとに、査定方法や今後の進め方を確認してまいります。」→「お伺いした内容をもとに、査定を進めてまいります。」
 *  R2 「追加で確認したい点がある場合は、改めてご連絡いたします。」→「追加で確認させていただきたい点がある場合は、改めてご連絡いたします。」
 *  R3 「また、ご不明点やご希望の変更がございましたら、このメールにそのままご返信ください。」
 *      →「また、ご不明な点、ご希望やご状況の変化などがございましたら、このメールにそのままご返信いただければ幸いです。」
 *  R4a「次のお住まいの予定」→「次のお住まいへのご入居時期」
 *  R4b「無理のないスケジュールで確認いたします。」→「お客様にご負担の少ないスケジュールをご提案いたします。」
 *  R5 「まずは参考価格を確認したうえで、売却するかどうかをご判断いただければ大丈夫です。」
 *      →「参考価格をご確認いただいたうえで、売却するかどうかをご判断いただければと思います。」
 *  ※「番号だけのご返信でも大丈夫です。」は置換対象に含めず維持。
 *  ※再生成コード(コード.js MAIL_REASON_BLURBS/MAIL_REASON_BLURB_MAP/MAIL_APPLY_TEMPLATES/MAIL_TEMPLATES_V2)も同表現へ修正済み。
 *
 * 【ロールバック設計(2026-07-12追加)】26件の新本文を書込前にメモリ生成し旧本文も保持。
 *   書込途中の例外／事後検証NG のいずれでも、対象26件のG列を旧本文へ全件復元し、復元一致を再確認。
 *   判定: 正常=OK / 失敗後に完全復元=「NG・ロールバック完了」/ 復元不完全=「重大エラー・要手動復旧」。
 *   対象外35件・A〜F列・基準ルートには一切触れない。バックアップシートは証跡として残す。
 * ========================================================== */
var EWF_BASIS_KEY_20260712 = '住み替え・居住中|初動中|通電済み';   // 修正済み基準・対象外
var EWF_TARGET_KEYS_20260712 = [
  '相続|初動中|通電済み', '離婚|初動中|通電済み', '空き家|初動中|通電済み',
  '住み替え・居住中|初動中|未通電', '住み替え・居住中|初動中|メール希望',
  '住み替え・居住中|査定前追客|未通電', '住み替え・居住中|査定前追客|通電済み', '住み替え・居住中|査定前追客|メール希望',
  '住み替え・居住中|査定書送付後|未通電', '住み替え・居住中|査定書送付後|通電済み', '住み替え・居住中|査定書送付後|メール希望',
  '住み替え・居住中|長期追客|未通電', '住み替え・居住中|長期追客|通電済み', '住み替え・居住中|長期追客|メール希望',
  '価格だけ・理由不明|初動中|未通電', '価格だけ・理由不明|初動中|通電済み', '価格だけ・理由不明|初動中|メール希望',
  '価格だけ・理由不明|査定前追客|未通電', '価格だけ・理由不明|査定前追客|通電済み', '価格だけ・理由不明|査定前追客|メール希望',
  '価格だけ・理由不明|査定書送付後|未通電', '価格だけ・理由不明|査定書送付後|通電済み', '価格だけ・理由不明|査定書送付後|メール希望',
  '価格だけ・理由不明|長期追客|未通電', '価格だけ・理由不明|長期追客|通電済み', '価格だけ・理由不明|長期追客|メール希望',
  '空き家|初動中|メール希望', '空き家|査定前追客|メール希望'   // 【2026-07-13追加】R6(まずは近接重複解消)
];
// 【2026-07-13】R6は「空き家2キー限定」。まずは近接重複(配慮文「まずは分かる範囲で…」と本文「まずは、現在のご希望…」)が
//   生じるのは配慮文側にも「まずは」を持つ空き家2本文のみ。R6文は全体共通の旧表現ではないため、
//   グローバル旧表現(EWF_OLD_MARKERS)から分離し、下記2キーに該当する本文だけ本文側「まずは、」を削除する。
//   R6旧文を持つ他8本文(相続/離婚/住み替え/価格だけ の各メール希望)はこの文を維持する。
var R6_TARGET_KEYS_20260712 = [
  '空き家|初動中|メール希望',
  '空き家|査定前追客|メール希望'
];
var EWF_R6_OLD_20260712 = 'まずは、現在のご希望に近いものを番号だけご返信ください。';
var EWF_R6_NEW_20260712 = '現在のご希望に近いものを番号だけご返信ください。';
var EWF_REPL_20260712 = [
  ['お伺いした内容をもとに、査定方法や今後の進め方を確認してまいります。', 'お伺いした内容をもとに、査定を進めてまいります。'],
  ['現在査定方法や今後の進め方について確認を進めております。', 'お伺いした内容をもとに、査定を進めてまいります。'],
  ['まずは参考価格を確認したうえで、売却するかどうかをご判断いただければ大丈夫です。', '参考価格をご確認いただいたうえで、売却するかどうかをご判断いただければと思います。'],
  ['参考価格を確認したうえで、売却するかどうかをご判断いただければ大丈夫です。', '参考価格をご確認いただいたうえで、売却するかどうかをご判断いただければと思います。'],
  ['追加で確認したい点がある場合は、改めてご連絡いたします。', '追加で確認させていただきたい点がある場合は、改めてご連絡いたします。'],
  ['追加で確認させていただきたい事項', '追加で確認させていただきたい点'],
  ['また、ご不明点やご希望の変更がございましたら、このメールにそのままご返信ください。', 'また、ご不明な点、ご希望やご状況の変化などがございましたら、このメールにそのままご返信いただければ幸いです。'],
  ['次のお住まいの予定', '次のお住まいへのご入居時期'],
  ['お客様にご負担の少ないスケジュールとなるよう、ご提案させていただきます。', 'お客様にご負担の少ないスケジュールをご提案いたします。'],
  ['無理のないスケジュールで確認いたします。', 'お客様にご負担の少ないスケジュールをご提案いたします。']
];
// R1〜R5の「全61件共通の旧表現」マーカー。R6文(まずは、現在のご希望に近いものを)は共通旧表現ではないため含めない。
var EWF_OLD_MARKERS_20260712 = ['査定方法や今後の進め方', '次のお住まいの予定', '無理のないスケジュールで確認いたします', '参考価格を確認したうえで', '追加で確認したい点', 'ご希望の変更', '追加で確認させていただきたい事項', '確認を進めております'];

function applyEmailWordingFix_20260712(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh9 = ss.getSheetByName('09_ルート別メール正本');
  if (!sh9) throw new Error('[中止] 09_ルート別メール正本が見つかりません(無変更)');

  // ---- ScriptLock(最外側): 取得前は一切書き換えない。取得失敗時はバックアップも作らず09未変更で中止 ----
  var scriptLock = LockService.getScriptLock();
  if (!scriptLock.tryLock(20000)) throw new Error('別のメール本文修正処理が実行中のため中止しました。');
  try {
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName  = '99_09メール旧表現修正前バックアップ_' + stamp;
  var resName = '99_メール旧表現修正結果_' + stamp;
  [bkName, resName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートあり(無変更): ' + n); });

  var last = sh9.getLastRow();
  if (last < 2) throw new Error('[中止] 09にデータがありません(無変更)');
  var vals = sh9.getRange(2, 1, last - 1, 7).getValues();   // A〜G(読み取りのみ・旧値保持)

  // ---- 事前検証（バックアップ前・シート変更前） ----
  var preErrs = [];
  var totalBodies = vals.filter(function(r){ return nz(r[0]) !== '' && nz(r[6]) !== ''; }).length;
  if (totalBodies !== 61) preErrs.push('対象本文が' + totalBodies + '件(期待61)');
  if (EWF_TARGET_KEYS_20260712.length !== 28) preErrs.push('許可リストが' + EWF_TARGET_KEYS_20260712.length + 'キー(期待28)');
  var dupKeys = EWF_TARGET_KEYS_20260712.filter(function(k, i){ return EWF_TARGET_KEYS_20260712.indexOf(k) !== i; });
  if (dupKeys.length) preErrs.push('許可リスト内重複: ' + dupKeys.join(','));
  if (EWF_TARGET_KEYS_20260712.indexOf(EWF_BASIS_KEY_20260712) >= 0) preErrs.push('基準ルートが許可リストに含まれる');
  // R6専用キーの整合(2キー・重複0・許可リスト28に含む。09の各1件存在は下記targetsループで検証)
  if (R6_TARGET_KEYS_20260712.length !== 2) preErrs.push('R6対象が' + R6_TARGET_KEYS_20260712.length + 'キー(期待2)');
  var r6Dup = R6_TARGET_KEYS_20260712.filter(function(k, i){ return R6_TARGET_KEYS_20260712.indexOf(k) !== i; });
  if (r6Dup.length) preErrs.push('R6対象に重複: ' + r6Dup.join(','));
  R6_TARGET_KEYS_20260712.forEach(function(k){ if (EWF_TARGET_KEYS_20260712.indexOf(k) < 0) preErrs.push('R6対象[' + k + ']が許可リスト28に不在'); });
  var byKey = {};
  vals.forEach(function(r, i){ var k = nz(r[0]); if (k){ (byKey[k] = byKey[k] || []).push(i); } });
  var targets = [];
  EWF_TARGET_KEYS_20260712.forEach(function(k){
    var idxs = byKey[k] || [];
    if (idxs.length !== 1){ preErrs.push('[' + k + ']が' + idxs.length + '件(期待1)'); return; }
    var i = idxs[0];
    var body = String(vals[i][6]);
    if (nz(body) === ''){ preErrs.push('[' + k + ']G本文が空'); return; }
    var isR6 = (R6_TARGET_KEYS_20260712.indexOf(k) >= 0);
    var hasOld = EWF_OLD_MARKERS_20260712.some(function(m){ return body.indexOf(m) >= 0; });
    var hasR6 = isR6 && (body.indexOf(EWF_R6_OLD_20260712) >= 0);   // R6対象は本文側「まずは、現在の…」を持つ
    if (!hasOld && !hasR6){ preErrs.push('[' + k + ']に修正対象の旧表現なし'); return; }
    targets.push({ idx: i, key: k, row: i + 2, before: body });
  });
  if (targets.length !== 28) preErrs.unshift('対象確定が' + targets.length + '件(期待28)');
  if (preErrs.length) throw new Error('[中止] 事前検証NGのため無変更で中止: ' + preErrs.slice(0, 8).join(' / ') + (preErrs.length > 8 ? ' …他' + (preErrs.length - 8) : ''));

  // ---- 26件の新本文をメモリ上で事前生成（書込前・旧本文t.beforeは保持済み） ----
  targets.forEach(function(t){
    var b = t.before;
    EWF_REPL_20260712.forEach(function(pair){ b = b.split(pair[0]).join(pair[1]); });   // R1〜R5(全対象共通)
    if (R6_TARGET_KEYS_20260712.indexOf(t.key) >= 0){ b = b.split(EWF_R6_OLD_20260712).join(EWF_R6_NEW_20260712); }   // R6は空き家2キーのみ
    t.after = b;
  });

  // ---- 旧表現の修正前件数(全61) ＋ 「番号だけ…」件数 ----
  var perOldBefore = {}; EWF_OLD_MARKERS_20260712.forEach(function(m){ perOldBefore[m] = 0; });
  var banzenBefore = 0;
  vals.forEach(function(r){ var b = String(r[6] || ''); EWF_OLD_MARKERS_20260712.forEach(function(m){ if (b.indexOf(m) >= 0) perOldBefore[m]++; }); if (/^1．/m.test(b) && b.indexOf('番号だけのご返信でも大丈夫です。') >= 0) banzenBefore++; });

  // ---- バックアップ（09全体）。失敗なら無変更で中止 ----
  try { sh9.copyTo(ss).setName(bkName); }
  catch (eB){ throw new Error('[中止] 09バックアップ失敗のため本文未変更: ' + (eB && eB.message)); }

  // ---- 書込（対象26行のG列のみ）。例外時は書込済みを旧本文へ全件ロールバック ----
  var writeStarted = 0, writeDone = 0, rolledBack = false, restoreCount = 0, restoreOK = false, writeErr = '';
  var written = [];
  try {
    targets.forEach(function(t){ writeStarted++; sh9.getRange(t.row, 7).setValue(t.after); written.push(t); writeDone++; });
    SpreadsheetApp.flush();
  } catch (eW){
    writeErr = (eW && eW.message) ? eW.message : String(eW);
    rolledBack = true;
    written.forEach(function(t){ try { sh9.getRange(t.row, 7).setValue(t.before); restoreCount++; } catch (eR) {} });
    try { SpreadsheetApp.flush(); } catch (e) {}
  }

  // ---- 事後検証（書込成功時のみ・全61再読） ----
  var after = sh9.getRange(2, 1, last - 1, 7).getValues();
  var perOldAfter = {}; EWF_OLD_MARKERS_20260712.forEach(function(m){ perOldAfter[m] = 0; });
  var errs = [], unchangedOutside = 0, banzenAfter = 0, basisUnchanged = true;
  var aKeyChanged = 0, fSubjChanged = 0, beChanged = 0, fixed = 0, tantoLeft = 0, sigLeft = 0, spaceLeft = 0, phLeft = 0, mazeNearDup = 0;
  // R6(まずは近接重複)は空き家2キー限定。R6文はグローバル旧表現から分離し専用検証する。
  var r6TargetCount = R6_TARGET_KEYS_20260712.length;          // 期待2
  var r6Fixed = 0, r6OldLeftTargets = 0, r6NewInTargets = 0;   // 対象内: 旧文除去数/旧文残存数/新文存在数
  // R6対象外で「R6旧文」を修正前に持つ本文(全61) → 修正後も維持されるべき8件(相続2/離婚2/住み替え2/価格だけ2)
  var r6OutsideKeysBefore = [];
  vals.forEach(function(r){ var k = nz(r[0]); var b = String(r[6] || ''); if (b.indexOf(EWF_R6_OLD_20260712) >= 0 && R6_TARGET_KEYS_20260712.indexOf(k) < 0) r6OutsideKeysBefore.push(k); });
  var r6OutsideMaintained = 0, r6OutsideChanged = 0;
  if (!rolledBack) {
    after.forEach(function(r, i){
      var k = nz(r[0]); var b = String(r[6] || '');
      EWF_OLD_MARKERS_20260712.forEach(function(m){ if (b.indexOf(m) >= 0) perOldAfter[m]++; });
      if (String(r[0]) !== String(vals[i][0])) aKeyChanged++;
      if (String(r[5]) !== String(vals[i][5])) fSubjChanged++;
      for (var c = 1; c <= 4; c++){ if (String(r[c]) !== String(vals[i][c])){ beChanged++; break; } }
      var isTarget = (EWF_TARGET_KEYS_20260712.indexOf(k) >= 0);
      if (k && !isTarget){ if (b === String(vals[i][6])) unchangedOutside++; else errs.push('対象外[' + k + ']のG変化'); }
      if (k === EWF_BASIS_KEY_20260712 && b !== String(vals[i][6])) basisUnchanged = false;
      if (/^1．/m.test(b) && b.indexOf('番号だけのご返信でも大丈夫です。') >= 0) banzenAfter++;
      if (/まずは[\s\S]{0,40}まずは/.test(b)) mazeNearDup++;   // 全61件: 同一本文内で「まずは」が近接して2回=近接重複
    });
    targets.forEach(function(t){
      var b = String(after[t.idx][6]);
      if (b === t.after) fixed++;
      if (/\{担当者\}/.test(b)) tantoLeft++;
      if (/ハウステイト株式会社/.test(b)) sigLeft++;
      if (/ハウスドゥ 東寺西/.test(b)) spaceLeft++;
      var stripped = b.replace(/\{顧客名\}|\{媒体\}|\{電話番号\}/g, '');
      if (/〇〇|\{[^}]+\}/.test(stripped)) phLeft++;
    });
    // R6専用検証(対象=空き家2キーのみ): 旧文除去/新文存在
    R6_TARGET_KEYS_20260712.forEach(function(k){
      var idxs = byKey[k] || []; if (idxs.length !== 1) return;
      var beforeB = String(vals[idxs[0]][6]); var afterB = String(after[idxs[0]][6]);
      if (afterB.indexOf(EWF_R6_OLD_20260712) >= 0) r6OldLeftTargets++;   // 対象内に旧文残存
      if (afterB.indexOf(EWF_R6_NEW_20260712) >= 0 && afterB.indexOf(EWF_R6_OLD_20260712) < 0) r6NewInTargets++;   // 新文存在
      if (beforeB.indexOf(EWF_R6_OLD_20260712) >= 0 && afterB.indexOf(EWF_R6_OLD_20260712) < 0) r6Fixed++;   // R6修正済み
    });
    // R6対象外8件のR6旧文が維持されているか(R1〜R5修正は許容・R6文だけは不変であること)
    r6OutsideKeysBefore.forEach(function(k){
      var idxs = byKey[k] || []; if (idxs.length !== 1) return;
      var afterB = String(after[idxs[0]][6]);
      if (afterB.indexOf(EWF_R6_OLD_20260712) >= 0) r6OutsideMaintained++; else r6OutsideChanged++;
    });
    var oldLeftTotal = EWF_OLD_MARKERS_20260712.reduce(function(a, m){ return a + perOldAfter[m]; }, 0);
    if (fixed !== 28) errs.push('修正成功' + fixed + '/28');
    if (oldLeftTotal !== 0) errs.push('旧表現(R1〜R5)残存' + oldLeftTotal);
    if (mazeNearDup !== 0) errs.push('まずは近接重複残存' + mazeNearDup);
    if (r6TargetCount !== 2) errs.push('R6対象' + r6TargetCount + '(期待2)');
    if (r6Fixed !== 2) errs.push('R6修正' + r6Fixed + '/2');
    if (r6OldLeftTargets !== 0) errs.push('R6対象内旧文残存' + r6OldLeftTargets);
    if (r6NewInTargets !== 2) errs.push('R6対象内新文' + r6NewInTargets + '/2');
    if (r6OutsideMaintained !== r6OutsideKeysBefore.length) errs.push('R6対象外維持' + r6OutsideMaintained + '/' + r6OutsideKeysBefore.length);
    if (r6OutsideChanged !== 0) errs.push('R6対象外誤変更' + r6OutsideChanged);
    if (tantoLeft !== 0) errs.push('{担当者}残存' + tantoLeft);
    if (sigLeft !== 0) errs.push('署名残存' + sigLeft);
    if (spaceLeft !== 0) errs.push('不要空白残存' + spaceLeft);
    if (phLeft !== 0) errs.push('未定義プレースホルダ' + phLeft);
    if (aKeyChanged !== 0) errs.push('Aキー変化' + aKeyChanged);
    if (fSubjChanged !== 0) errs.push('F件名変化' + fSubjChanged);
    if (beChanged !== 0) errs.push('B〜E列変化' + beChanged);
    if (!basisUnchanged) errs.push('基準ルート本文が変化');
    if (banzenAfter !== banzenBefore) errs.push('「番号だけ…大丈夫です」件数が変化(' + banzenBefore + '→' + banzenAfter + ')');

    // 事後検証NG → 対象26件を旧本文へ全件ロールバック
    if (errs.length) {
      rolledBack = true;
      targets.forEach(function(t){ try { sh9.getRange(t.row, 7).setValue(t.before); restoreCount++; } catch (eR) {} });
      try { SpreadsheetApp.flush(); } catch (e) {}
    }
  }

  // ---- ロールバック後の復元確認（対象26件が旧本文へ戻ったか） ----
  if (rolledBack) {
    var chk = sh9.getRange(2, 1, last - 1, 7).getValues();
    var mism = 0;
    targets.forEach(function(t){ if (String(chk[t.idx][6]) !== String(t.before)) mism++; });
    restoreOK = (mism === 0);
  }

  // ---- 最終判定 ----
  var verdict;
  if (!rolledBack && errs.length === 0) verdict = 'OK';
  else if (rolledBack && restoreOK) verdict = 'NG・ロールバック完了';
  else verdict = '重大エラー・要手動復旧';

  // ---- 結果ログ ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['メール旧表現 修正結果', '生成: ' + stamp, '判定', verdict]]);
  w([['全テンプレート数', String(totalBodies), '対象キー数', String(EWF_TARGET_KEYS_20260712.length)]]);
  w([['書き込み開始件数', String(writeStarted), '書き込み完了件数', String(writeDone)]]);
  w([['事後検証結果', rolledBack ? (writeErr ? '書込例外' : 'NG(' + errs.length + '件)') : 'OK', '修正成功数', fixed + '/28']]);
  w([['R1〜R5対象キー数', String(EWF_TARGET_KEYS_20260712.length - r6TargetCount), 'R6対象キー数', String(r6TargetCount)]]);
  w([['R6修正成功数', r6Fixed + '/2', 'R6対象内旧文残存', String(r6OldLeftTargets)]]);
  w([['R6対象内新文存在', r6NewInTargets + '/2', 'R6対象外の同文維持', r6OutsideMaintained + '/' + r6OutsideKeysBefore.length]]);
  w([['R6対象外への誤変更', String(r6OutsideChanged), 'まずは近接重複残存', String(mazeNearDup)]]);
  w([['ロールバック実施有無', rolledBack ? 'あり' : 'なし', 'ロールバック復元件数', String(restoreCount)]]);
  w([['ロールバック後の一致確認', rolledBack ? (restoreOK ? 'OK(全28件を旧本文へ復元)' : '⚠不一致あり(要手動復旧)') : '(不要)', '対象外不変', unchangedOutside + '/33']]);
  w([['基準ルート不変', basisUnchanged ? 'OK(不変)' : '⚠変化', '「番号だけ…大丈夫です」維持', banzenBefore + '→' + banzenAfter]]);
  w([['旧表現(修正前→修正後残存)', '', '', '']]);
  EWF_OLD_MARKERS_20260712.forEach(function(m){ w([['  ' + m, perOldBefore[m] + '→' + perOldAfter[m], '', '']]); });
  w([['{担当者}残存', String(tantoLeft), '署名残存', String(sigLeft)]]);
  w([['A列不変', aKeyChanged === 0 ? 'OK' : '⚠' + aKeyChanged, 'F列不変', fSubjChanged === 0 ? 'OK' : '⚠' + fSubjChanged]]);
  w([['B〜E列不変', beChanged === 0 ? 'OK' : '⚠' + beChanged, 'バックアップ', bkName]]);
  w([['エラー内容', writeErr ? ('書込例外: ' + writeErr) : (errs.length ? errs.join(' / ') : 'なし')]]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(1, 300); } catch (e5) {}

  if (verdict === 'OK') {
    ss.toast('メール旧表現を修正(B区分' + fixed + '件・うちR6' + r6Fixed + '件)。件名/他33件/基準ルートは不変。ログ=' + resName, 'メール旧表現修正', 8);
    return { target: 28, fixed: fixed, r6Fixed: r6Fixed, verdict: verdict, backup: bkName, sheet: resName };
  }
  throw new Error('[' + verdict + '] ' + (writeErr ? ('書込例外: ' + writeErr) : errs.join(' / ')) + '。バックアップ=' + bkName + ' / 結果=' + resName);
  } finally { try { scriptLock.releaseLock(); } catch (e) {} }   // 正常/異常/ロールバックの全経路で解放
}
