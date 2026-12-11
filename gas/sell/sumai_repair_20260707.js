/* ============================================================
 * sumai_repair_20260707.js — 住まいステップ登録(生田聡) 診断+補修（2026-07-07）
 *
 * 【1回の実行で】
 *   ①診断(読み取りのみ)→99_住まいステップ登録診断_日時
 *   ②前提が想定どおりの場合のみ補修:
 *     - 06ログの該当1件の電話番号 9047613249→09047613249('@'書式)
 *     - refreshCustomerSelectorList_() で03の顧客選択候補を再生成
 *     - refreshTodaySalesInstructions_20260706() で02_今日の営業指示+初回架電を再生成
 *     - leRebuildTodayProgress_() で02_本日処理進捗を再生成
 *   ③検証→99_住まいステップ登録補修結果_日時
 * 【安全設計】01は読み取りのみ。06は該当1件が特定できない場合は無書込で診断のみ。
 *   書込開始後はthrowしない(検証NGもログに書いて正常終了)。
 * ========================================================== */

var SUMAI_T = {
  name: '生田 聡',
  phone: '09047613249',
  phoneBroken: '9047613249',
  rid: 'CO2607-29264',
  key: '生田 聡｜2026/07/06｜京都府京都市右京区嵯峨大覚寺門前堂ノ前町24-4｜CO2607-29264'
};

function runSumaiStepRepair_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var diagName = '99_住まいステップ登録診断_' + stamp;
  var resName = '99_住まいステップ登録補修結果_' + stamp;
  var bk06Name = '99_06ログ電話補修前バックアップ_' + stamp;
  [diagName, resName, bk06Name].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートあり(無書込)'); });
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var dig = function(v){ return nz(v).replace(/[^0-9]/g, ''); };

  // ============ ①診断(読み取りのみ) ============
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var d1 = sh1.getRange(2, 1, sh1.getLastRow() - 1, 32).getDisplayValues();
  var rows01 = [];
  d1.forEach(function(r, i){
    if (nz(r[COL.customerKey - 1]) === SUMAI_T.key || dig(r[COL.phone - 1]) === dig(SUMAI_T.phone) || nz(r[COL.reactionId - 1]) === SUMAI_T.rid) rows01.push({ row: i + 2, phone: nz(r[COL.phone - 1]), key: nz(r[COL.customerKey - 1]) });
  });

  var sh6 = ss.getSheetByName(SHEET_LOG);
  var h6 = sh6.getRange(1, 1, 1, sh6.getLastColumn()).getDisplayValues()[0].map(function(h){ return nz(h).replace(/\s/g, ''); });
  var c6key = h6.indexOf('顧客選択名') + 1, c6tel = h6.indexOf('電話番号') + 1, c6name = h6.indexOf('顧客名') + 1;
  var rows06 = [];
  if (c6key > 0 && sh6.getLastRow() >= 2){
    var d6 = sh6.getRange(2, 1, sh6.getLastRow() - 1, sh6.getLastColumn()).getDisplayValues();
    d6.forEach(function(r, i){
      if (nz(r[c6key - 1]) === SUMAI_T.key || (c6name > 0 && nz(r[c6name - 1]) === SUMAI_T.name && dig(r[c6tel - 1]).slice(-9) === dig(SUMAI_T.phone).slice(-9))) rows06.push({ row: i + 2, tel: c6tel > 0 ? nz(r[c6tel - 1]) : '' });
    });
  }
  var brokenRows = rows06.filter(function(x){ return x.tel === SUMAI_T.phoneBroken; });

  var shT = ss.getSheetByName('02_本日対応リスト');
  var inToday = false;
  if (shT && shT.getLastRow() >= 2){
    shT.getRange(2, 2, shT.getLastRow() - 1, 1).getDisplayValues().forEach(function(r){ if (nz(r[0]) === SUMAI_T.key) inToday = true; });
  }
  var shE = ss.getSheetByName('02_今日の営業指示');
  var inE = false;
  if (shE && shE.getLastRow() >= 4){
    shE.getRange(4, 17, shE.getLastRow() - 3, 1).getDisplayValues().forEach(function(r){ if (nz(r[0]) === SUMAI_T.key) inE = true; });
  }
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  var in03 = false;
  if (sh3){
    sh3.getRange('AA2:AA400').getDisplayValues().forEach(function(r){ if (nz(r[0]) === SUMAI_T.key) in03 = true; });
  }
  var sh13 = ss.getSheetByName('13_反響テキスト登録');
  var st13 = sh13 ? nz(sh13.getRange('B4').getDisplayValue()) : '(13なし)';
  var b5 = sh3 ? sh3.getRange('B5').getDisplayValue() : '';
  var eCntBefore = shE ? nz(shE.getRange('C1').getDisplayValue()) : '';

  var dg = ss.insertSheet(diagName);
  var dRows = [
    ['住まいステップ登録診断(生田聡・読み取りのみ)', '生成: ' + stamp, '', ''],
    ['1. 01の行数', rows01.length + '行(行' + rows01.map(function(x){ return x.row; }).join(',') + ')', '01の電話', rows01.map(function(x){ return x.phone; }).join(',')],
    ['2. 06ログの件数', rows06.length + '件(行' + rows06.map(function(x){ return x.row; }).join(',') + ')', '3. 06の電話0欠け', brokenRows.length + '件(' + rows06.map(function(x){ return x.tel; }).join(',') + ')'],
    ['4. 02_本日対応リスト', inToday ? '表示あり' : '表示なし', '5. 02_今日の営業指示', inE ? '表示あり' : '**表示なし(補修対象)**'],
    ['6. 03選択候補(AA列)', in03 ? 'あり' : '**なし(補修対象)**', '7. 13の状態表示', st13],
    ['重複再登録ガード', '01に電話/管理番号/完全キーが存在するため、registerParsedLead_の重複チェック(6条件)が発動して再登録はthrowで止まる', '', '']
  ];
  dg.getRange(1, 1, dRows.length, 4).setValues(dRows);
  dg.getRange(1, 1, 1, 4).setFontWeight('bold');

  // ---- 補修前提チェック(満たさなければ診断のみで正常終了) ----
  var pre = [];
  if (rows01.length !== 1) pre.push('01の該当が' + rows01.length + '行(1行のはず)');
  if (brokenRows.length !== 1) pre.push('06の0欠け該当が' + brokenRows.length + '件(1件に限定できない)');
  if (pre.length){
    dg.getRange(dRows.length + 2, 1, 1, 2).setValues([['⚠補修は未実施', pre.join(' / ') + ' → 手動確認が必要なため診断のみで停止']]);
    ss.toast('診断のみ完了(補修は前提不一致で未実施): ' + pre.join('/'), '住まいステップ診断', 10);
    return diagName;
  }

  // ============ ②補修(ここからthrowしない) ============
  var note = [], fixed = [];
  try { var bk = sh6.copyTo(ss); bk.setName(bk06Name); try { bk.hideSheet(); } catch (e0) {} }
  catch (e1){ note.push('06バックアップ失敗: ' + e1.message); }

  // 06電話補修(該当1件のみ)
  try {
    var cell = sh6.getRange(brokenRows[0].row, c6tel);
    cell.setNumberFormat('@');
    cell.setValue(SUMAI_T.phone);
    fixed.push('06行' + brokenRows[0].row + 'の電話: ' + SUMAI_T.phoneBroken + '→' + SUMAI_T.phone);
  } catch (e2){ note.push('06電話補修失敗: ' + e2.message); }

  // 03候補再生成
  try { refreshCustomerSelectorList_(); fixed.push('03候補再生成'); } catch (e3){ note.push('03候補再生成失敗: ' + e3.message); }
  // 02_今日の営業指示+初回架電キャンペーン再生成
  try { refreshTodaySalesInstructions_20260706(); fixed.push('02営業指示+初回架電再生成'); } catch (e4){ note.push('営業指示再生成失敗: ' + e4.message); }
  // 02_本日処理進捗再生成
  try { leRebuildTodayProgress_(ss); fixed.push('02本日処理進捗再生成'); } catch (e5){ note.push('進捗再生成失敗: ' + e5.message); }
  SpreadsheetApp.flush();

  // ============ ③検証(throwしない) ============
  var errs = [];
  var telNow = nz(sh6.getRange(brokenRows[0].row, c6tel).getDisplayValue());
  if (telNow !== SUMAI_T.phone) errs.push('06電話が' + telNow + 'のまま');
  var inE2 = false;
  shE = ss.getSheetByName('02_今日の営業指示');
  if (shE && shE.getLastRow() >= 4){
    shE.getRange(4, 17, shE.getLastRow() - 3, 1).getDisplayValues().forEach(function(r){ if (nz(r[0]) === SUMAI_T.key) inE2 = true; });
  }
  if (!inE2) errs.push('02_今日の営業指示に生田さんが出ていない');
  var in032 = false;
  sh3.getRange('AA2:AA400').getDisplayValues().forEach(function(r){ if (nz(r[0]) === SUMAI_T.key) in032 = true; });
  if (!in032) errs.push('03候補に生田さんが出ていない');
  var inToday2 = false;
  if (shT && shT.getLastRow() >= 2){
    shT.getRange(2, 2, shT.getLastRow() - 1, 1).getDisplayValues().forEach(function(r){ if (nz(r[0]) === SUMAI_T.key) inToday2 = true; });
  }
  if (!inToday2) errs.push('02_本日対応リストから消えた');
  if (sh3.getRange('B5').getDisplayValue() !== b5) note.push('03のB5が変化(候補再生成に伴う表示名形式の更新の可能性)');
  // 電話0欠け(01+新営業指示)
  var bad = 0;
  sh1.getRange(2, COL.phone, sh1.getLastRow() - 1, 1).getDisplayValues().forEach(function(r){ var v = dig(r[0]); if (v && !/^0/.test(v) && v.length >= 9) bad++; });
  if (shE && shE.getLastRow() >= 4){
    shE.getRange(4, 4, shE.getLastRow() - 3, 1).getDisplayValues().forEach(function(r){ var v = dig(r[0]); if (v && !/^0/.test(v) && v.length >= 9) bad++; });
  }
  if (bad) errs.push('電話0欠け' + bad + '件');
  // 01の生田さんが増えていないか
  var cnt01 = 0;
  sh1.getRange(2, COL.customerKey, sh1.getLastRow() - 1, 1).getDisplayValues().forEach(function(r){ if (nz(r[0]) === SUMAI_T.key) cnt01++; });
  if (cnt01 !== 1) errs.push('01の生田さんが' + cnt01 + '行');

  var out = ss.insertSheet(resName);
  var rr = [
    ['住まいステップ登録補修 結果', '生成: ' + stamp, '判定', errs.length ? 'NG(要確認)' : 'OK'],
    ['補修内容', fixed.join(' / '), 'バックアップ', bk06Name + '(非表示)'],
    ['検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(01は1行のまま・06電話=09047613249・02本日/02営業指示/03候補すべて表示・0欠け0件)', '備考', note.join(' / ') || 'なし'],
    ['再登録ガード', '重複チェック6条件(電話/管理番号/完全キー等)が既存行にヒットするため再登録はthrowで停止する', '営業指示件数', eCntBefore + '→' + (shE ? nz(shE.getRange('C1').getDisplayValue()) : '')]
  ];
  out.getRange(1, 1, rr.length, 4).setValues(rr.map(function(r0){ while (r0.length < 4) r0.push(''); return r0; }));
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  ss.toast(errs.length ? '補修一部NG(' + errs.join('/') + ')' : '補修完了: 06電話・02営業指示・03候補・進捗すべて反映', '住まいステップ補修', 10);
  return resName;
}
