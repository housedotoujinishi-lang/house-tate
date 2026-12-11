/* ============================================================
 * mail_body_replace_sumikae_20260712.js
 *   09_ルート別メール正本 の「住み替え・居住中|初動中|通電済み」1件のG列本文だけを、
 *   承認済みの新本文へ差し替える一度きりの関数（2026-07-12）。
 *
 * 【仕様】新本文は 〇〇様→{顧客名}様 / イエウール→{媒体} を差込プレースホルダ化し、
 *   冒頭「ハウスドゥ東寺西の売却サポート担当です。」・末尾署名なし（既存メール署名仕様に整合）。
 *   件名F・ルートキーA・他列・他ルートは一切変更しない。SMS非対象。
 *
 * 【安全】ルートキーで動的に対象行を特定（該当0件/複数なら中止）。実行前に09全体を
 *   99_09メール本文差替前バックアップ_日時 へ複製（失敗なら無変更で中止）。書込はG列のみ。
 *   事後検証（新本文一致・{担当者}0・署名0・{顧客名}/{媒体}差込あり・F件名/Aキー不変）。
 *   結果ログ 99_09メール本文差替結果_日時。
 * ========================================================== */
function replaceMailBodySumikaeShodoTsuden_20260712(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh9 = ss.getSheetByName('09_ルート別メール正本');
  if (!sh9) throw new Error('[中止] 09_ルート別メール正本が見つかりません(無変更)');

  var TARGET_KEY = '住み替え・居住中|初動中|通電済み';
  var NEW_BODY = [
    '{顧客名}様', '',
    'お世話になっております。', 'ハウスドゥ東寺西の売却サポート担当です。', '',
    'この度は、{媒体}より不動産査定をご依頼いただき、誠にありがとうございます。',
    'また、先ほどはお電話にてお時間をいただき、ありがとうございました。', '',
    'お伺いした内容をもとに、査定を進めてまいります。', '',
    '住み替えをご検討の場合は、売却時期や次のお住まいへのご入居時期などによって、最適な進め方が異なります。',
    'お客様にご負担の少ないスケジュールをご提案いたします。', '',
    'なお、査定を進める中で追加で確認させていただきたい点がございましたら、改めてご連絡いたします。', '',
    'ご不明な点、ご希望やご状況の変化などがございましたら、このメールにそのままご返信いただければ幸いです。', '',
    '引き続き、どうぞよろしくお願いいたします。'
  ].join('\n');

  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName  = '99_09メール本文差替前バックアップ_' + stamp;
  var resName = '99_09メール本文差替結果_' + stamp;
  [bkName, resName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートあり(無変更): ' + n); });

  // 新本文の健全性（署名/{担当者}混入がないこと）
  if (NEW_BODY.indexOf('{担当者}') >= 0) throw new Error('[中止] 新本文に{担当者}が含まれています(無変更)');
  if (/ハウステイト株式会社/.test(NEW_BODY)) throw new Error('[中止] 新本文に末尾署名が含まれています(無変更)');

  // ---- 対象行をルートキーで動的特定（0件/複数件なら中止） ----
  var last = sh9.getLastRow();
  if (last < 2) throw new Error('[中止] 09にデータがありません(無変更)');
  var keys = sh9.getRange(2, 1, last - 1, 1).getValues();
  var hits = [];
  keys.forEach(function(r, i){ if (nz(r[0]) === TARGET_KEY) hits.push(i + 2); });
  if (hits.length !== 1) throw new Error('[中止] ルートキー「' + TARGET_KEY + '」が' + hits.length + '件(期待1)。無変更で中止');
  var targetRow = hits[0];

  // ---- 事前確認（現状を記録） ----
  var beforeBody = String(sh9.getRange(targetRow, 7).getValue());
  var subjBefore = String(sh9.getRange(targetRow, 6).getValue());
  var keyBefore  = String(sh9.getRange(targetRow, 1).getValue());
  if (nz(beforeBody) === '') throw new Error('[中止] 対象行' + targetRow + 'のG本文が空(無変更)');

  // ---- バックアップ（09全体）。失敗なら無変更で中止 ----
  try { sh9.copyTo(ss).setName(bkName); }
  catch (eB){ throw new Error('[中止] 09バックアップ失敗のため本文未変更: ' + (eB && eB.message)); }

  // ---- 差し替え（G列=7 のみ） ----
  sh9.getRange(targetRow, 7).setValue(NEW_BODY);
  SpreadsheetApp.flush();

  // ---- 事後検証 ----
  var afterBody = String(sh9.getRange(targetRow, 7).getValue());
  var subjAfter = String(sh9.getRange(targetRow, 6).getValue());
  var keyAfter  = String(sh9.getRange(targetRow, 1).getValue());
  var errs = [];
  if (afterBody !== NEW_BODY) errs.push('本文が新本文と不一致');
  if (/\{担当者\}/.test(afterBody)) errs.push('{担当者}残存');
  if (/ハウステイト株式会社/.test(afterBody)) errs.push('末尾署名残存');
  if (afterBody.indexOf('{顧客名}') < 0) errs.push('{顧客名}差込なし');
  if (afterBody.indexOf('{媒体}') < 0) errs.push('{媒体}差込なし');
  if (afterBody.indexOf('ハウスドゥ東寺西の売却サポート担当です。') < 0) errs.push('冒頭「売却サポート担当」なし');
  if (subjAfter !== subjBefore) errs.push('F件名が変化(' + subjBefore + '→' + subjAfter + ')');
  if (keyAfter !== keyBefore) errs.push('Aルートキーが変化');

  // ---- 結果ログ ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['09メール本文 差替結果', '生成: ' + stamp, '判定', errs.length ? 'NG' : 'OK']]);
  w([['対象ルートキー', TARGET_KEY, '09の行', String(targetRow)]]);
  w([['件名(F・不変)', subjAfter, 'ルートキー(A・不変)', keyAfter === keyBefore ? 'OK(不変)' : '⚠変化']]);
  w([['変更列', 'G列(本文)のみ', '差込', '{顧客名}/{媒体}(担当者は不使用=常に芳村)']]);
  w([['{担当者}残', /\{担当者\}/.test(afterBody) ? '⚠あり' : 'なし', '末尾署名残', /ハウステイト株式会社/.test(afterBody) ? '⚠あり' : 'なし']]);
  w([['バックアップ', bkName]]);
  w([['変更前 本文(先頭120字)', beforeBody.replace(/\n/g, '⏎').slice(0, 120)]]);
  w([['変更後 本文(先頭120字)', afterBody.replace(/\n/g, '⏎').slice(0, 120)]]);
  w([['エラー', errs.length ? errs.join(' / ') : 'なし']]);
  w([['ロールバック', bkName + ' の行' + targetRow + ' G列を戻す(または同バックアップから復元)']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 420); } catch (e5) {}

  if (errs.length) throw new Error('[停止] 差替後検証NG: ' + errs.join(' / ') + '。バックアップ=' + bkName);
  ss.toast('09本文を差し替えました（' + TARGET_KEY + '・行' + targetRow + '）。件名/他列は不変。ログ=' + resName, 'メール本文差替', 8);
  return { key: TARGET_KEY, row: targetRow, backup: bkName, sheet: resName, errs: errs };
}
