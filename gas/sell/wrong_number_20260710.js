/* ============================================================
 * wrong_number_20260710.js — 電話番号誤り対応セットアップ（2026-07-10 承認後実行）
 *
 * 目的: 電話したら番号が違った顧客を「電話番号誤り」として記録し、
 *       03のメール欄に「正しい連絡先の確認」メールを自動生成できるようにする。
 * 【コード側(push済み)】ACTIONS/RULESに「電話番号誤り」(J=番号誤り/N=電話番号誤り/3日後Q=連絡先確認)、
 *   追客操作メニュー、KPI架電/接触/初動カウント対象化、02営業指示=SMS/メール区分へ、
 *   初回架電キャンペーン除外、メール数式にJ=番号誤り→「番号誤り|共通|メール」切替分岐。
 * 【本ランナー】①09に共通テンプレ行を追加 ②03のB24/A27数式を新版に差替 ③B9プルダウン候補更新
 * 【安全】09/03をバックアップ。既存顧客(J≠番号誤り)の件名/本文表示値が不変であることを検証。
 * ========================================================== */

var WN_KEY = '番号誤り|共通|メール';
var WN_SUBJ = 'お電話番号確認のお願い（不動産査定の件）';
var WN_BODY = [
  '{顧客名}様', '',
  'お世話になっております。', 'ハウスドゥ東寺西の売却サポート担当です。', '',
  '{媒体}よりご依頼いただいた不動産査定の件でお電話いたしましたが、',
  'ご登録のお電話番号（{電話番号}）にお繋がりできませんでした。',
  '番号に誤りがある可能性がございましたので、メールでご連絡いたしました。', '',
  'お手数ですが、以下のいずれかをご返信いただけますでしょうか。', '',
  '1．正しいお電話番号（例：090-XXXX-XXXX）',
  '2．このままメールでのやり取りを希望',
  '3．今回はいったん見送りたい', '',
  '番号だけのご返信でも大丈夫です。', '',
  '売却を急かすものではございませんので、ご都合の良い方法でご連絡いただければと思います。', '',
  'よろしくお願いいたします。'
].join('\n');

function runWrongNumberSetup_20260710(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bk09 = '99_09番号誤りテンプレ追加前バックアップ_' + stamp;
  var bk03 = '99_03番号誤り数式差替前バックアップ_' + stamp;
  var resName = '99_電話番号誤り対応結果_' + stamp;
  [bk09, bk03, resName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートあり(無変更): ' + n); });
  var nz = function(v){ return String(v == null ? '' : v).trim(); };

  var sh9 = ss.getSheetByName(SHEET_MAILMASTER);
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  if (!sh9 || !sh3) throw new Error('[中止] 09または03が見つかりません(無変更)');
  if (ACTIONS.indexOf('電話番号誤り') < 0 || !RULES['電話番号誤り']) throw new Error('[中止] コード側のACTIONS/RULESが未反映(pushを確認)(無変更)');

  // ---- 事前確認: 09の列構成とキー未存在 ----
  var head9 = sh9.getRange(1, 1, 1, 8).getDisplayValues()[0].map(nz);
  if (head9[0] !== 'ルートキー' || head9[5] !== '件名' || head9[6].indexOf('本文') !== 0) throw new Error('[中止] 09の列構成が想定外(' + head9.join('/') + ')(無変更)');
  var keys9 = sh9.getRange(2, 1, sh9.getLastRow() - 1, 1).getDisplayValues().map(function(r){ return nz(r[0]); });
  var wnExists = keys9.indexOf(WN_KEY) >= 0;

  // ---- 03スナップショット(既存顧客の表示値=数式差替で変わってはいけない) ----
  var f = getMailFieldsFromCustomerScreen_();
  if (f.error) throw new Error('[中止] 03のメール欄特定失敗: ' + f.error + '(無変更)');
  var oldSubjF = sh3.getRange(f.subjectCell).getFormula();
  var oldBodyF = sh3.getRange(f.bodyCell).getFormula();
  var oldSubjV = nz(sh3.getRange(f.subjectCell).getDisplayValue());
  var oldBodyV = nz(sh3.getRange(f.bodyCell).getDisplayValue());
  var b5 = nz(sh3.getRange('B5').getDisplayValue()), z1 = nz(sh3.getRange('Z1').getDisplayValue());
  var n21 = nz(sh3.getRange('N21').getDisplayValue());
  var snapPanel = JSON.stringify(sh3.getRange('A13:K19').getDisplayValues());
  var trigBefore = ScriptApp.getProjectTriggers().map(function(t){ return t.getHandlerFunction(); }).sort().join(',');
  var rows09 = sh9.getLastRow();

  // ---- バックアップ ----
  try { var b9s = sh9.copyTo(ss); b9s.setName(bk09); try { b9s.hideSheet(); } catch (e) {} }
  catch (e1){ throw new Error('[中止] 09バックアップ失敗: ' + e1.message + '(無変更)'); }
  try { var b3s = sh3.copyTo(ss); b3s.setName(bk03); try { b3s.hideSheet(); } catch (e) {} }
  catch (e2){ throw new Error('[中止] 03バックアップ失敗: ' + e2.message + '(09バックアップのみ作成済み・未変更)'); }

  // ---- 改修(ここからthrowしない) ----
  var note = [];
  // ①09にテンプレ行追加(既存なら上書きせずスキップ)
  try {
    if (!wnExists){
      var newRow = rows09 + 1;
      // 【2026-07-13 フェーズ1B】新規行のF(件名)/G(本文)は承認済み正本(APPROVED_MAIL_ROUTE_CONTENT)を最優先。
      //   これにより再作成時も旧WN_BODYへ戻らない。マップ未定義時のみ旧WN_SUBJ/WN_BODYへフォールバック。{電話番号}は承認本文に保持。
      var _wnAppr = (typeof APPROVED_MAIL_ROUTE_CONTENT !== 'undefined' && APPROVED_MAIL_ROUTE_CONTENT[WN_KEY]) ? APPROVED_MAIL_ROUTE_CONTENT[WN_KEY] : null;
      var _wnSubj = _wnAppr ? _wnAppr.subject : WN_SUBJ;
      var _wnBody = _wnAppr ? _wnAppr.body : WN_BODY;
      sh9.getRange(newRow, 1, 1, 8).setValues([[WN_KEY, '番号誤り', '共通', 'メール', '正しい連絡先の確認', _wnSubj, _wnBody, '正しい電話番号の返信 or メール継続の合意']]);
    } else note.push('09キー既存のためテンプレ追加スキップ');
  } catch (e3){ note.push('09追加失敗: ' + e3.message); }
  // ②03のメール数式を新版へ
  try { sh3.getRange(f.subjectCell).setFormula(mailSubjectFormula_()); } catch (e4){ note.push('件名式差替失敗: ' + e4.message); }
  try { sh3.getRange(f.bodyCell).setFormula(mailBodyFormula_()); } catch (e5){ note.push('本文式差替失敗: ' + e5.message); }
  // ③B9プルダウン候補を最新ACTIONSに更新
  try {
    var cell = getActionSelectCell_(sh3);
    var rule = SpreadsheetApp.newDataValidation().requireValueInList(ACTIONS, true).setAllowInvalid(false)
      .setHelpText('対応結果を選ぶと自動で記録されます').build();
    sh3.getRange(cell.row, cell.col).setDataValidation(rule);
  } catch (e6){ note.push('B9候補更新失敗: ' + e6.message); }
  SpreadsheetApp.flush();

  // ---- 検証 ----
  var errs = [];
  var keys9b = sh9.getRange(2, 1, sh9.getLastRow() - 1, 1).getDisplayValues().map(function(r){ return nz(r[0]); });
  if (keys9b.indexOf(WN_KEY) < 0) errs.push('09に番号誤りキーが無い');
  if (!wnExists && sh9.getLastRow() !== rows09 + 1) errs.push('09行数が想定外(' + rows09 + '→' + sh9.getLastRow() + ')');
  var newSubjF = sh3.getRange(f.subjectCell).getFormula();
  var newBodyF = sh3.getRange(f.bodyCell).getFormula();
  if (newSubjF.indexOf('番号誤り') < 0) errs.push('件名式に番号誤り分岐なし');
  if (newBodyF.indexOf('番号誤り') < 0) errs.push('本文式に番号誤り分岐なし');
  var newSubjV = nz(sh3.getRange(f.subjectCell).getDisplayValue());
  var newBodyV = nz(sh3.getRange(f.bodyCell).getDisplayValue());
  if (newSubjV !== oldSubjV) errs.push('⚠既存顧客の件名表示が変化(「' + oldSubjV.slice(0, 20) + '」→「' + newSubjV.slice(0, 20) + '」)');
  if (newBodyV !== oldBodyV) errs.push('⚠既存顧客の本文表示が変化');
  var dv9 = sh3.getRange(getActionSelectCell_(sh3).row, 2).getDataValidation();
  var b9ok = false;
  try { b9ok = dv9 && dv9.getCriteriaValues()[0].indexOf('電話番号誤り') >= 0; } catch (e7) {}
  if (!b9ok) errs.push('B9候補に電話番号誤りなし');
  if (nz(sh3.getRange('B5').getDisplayValue()) !== b5 || nz(sh3.getRange('Z1').getDisplayValue()) !== z1) errs.push('⚠B5/Z1が変化');
  if (nz(sh3.getRange('N21').getDisplayValue()) !== n21) errs.push('⚠N21が変化');
  if (JSON.stringify(sh3.getRange('A13:K19').getDisplayValues()) !== snapPanel) errs.push('⚠アクション欄が変化');
  var trigAfter = ScriptApp.getProjectTriggers().map(function(t){ return t.getHandlerFunction(); }).sort().join(',');
  if (trigAfter !== trigBefore) errs.push('⚠トリガーが変化');
  var refK = 0;
  sh3.getRange(1, 1, 60, 13).getDisplayValues().forEach(function(rr){ rr.forEach(function(v){ if (/#REF!|#ERROR!|#N\/A/.test(nz(v))) refK++; }); });
  if (refK) errs.push('03に#REF/エラー' + refK + '件');
  if (note.length) errs.push(note.join(' / '));

  // ---- 結果シート ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['電話番号誤り対応 セットアップ結果', '生成: ' + stamp, '判定', errs.length ? '要確認' : 'OK']]);
  w([['バックアップ', bk09 + ' / ' + bk03 + '(非表示・復元用)']]);
  w([['①09テンプレ', wnExists ? '既存(追加スキップ)' : ('追加: ' + WN_KEY + '(行' + sh9.getLastRow() + ')'), '件名', WN_SUBJ]]);
  w([['②03メール式', '件名/本文とも番号誤り分岐入りに差替', '既存顧客の表示値', (newSubjV === oldSubjV && newBodyV === oldBodyV) ? '不変 ✓(J≠番号誤りは従来文面)' : '⚠変化']]);
  w([['③B9候補', b9ok ? '電話番号誤り 追加済み(' + ACTIONS.length + '件)' : '⚠未反映', '追客操作メニュー', '電話番号誤り 追加済み(要リロード)']]);
  w([['運用フロー', '架電→番号違い→B9で「電話番号誤り」選択(または追客操作メニュー)→06記録+N=電話番号誤り+P=3日後→メール欄に連絡先確認メールが自動生成→コピー送信']]);
  w([['02への反映', '次回の営業指示再生成からSMS/メール区分「番号誤り→メールで正しい連絡先を確認」・初回架電キャンペーン対象外']]);
  w([['B5/Z1/N21/アクション欄/トリガー', errs.filter(function(x){ return x.indexOf('⚠') === 0; }).length ? '⚠変化あり' : '全て不変', '#REF/エラー', refK + '件']]);
  w([['検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 440); out.setColumnWidth(4, 300); } catch (e8) {}
  ss.toast(errs.length ? '要確認: ' + errs[0] : '電話番号誤り対応セットアップ完了', '番号誤り対応', 8);
  return { errs: errs, sheet: resName };
}
