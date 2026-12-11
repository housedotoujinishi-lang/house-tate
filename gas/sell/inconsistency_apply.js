/* ============================================================
 * inconsistency_apply.js — 01矛盾15件の清掃 適用ランナー（2026-07-06 新設）
 *
 * 【対象】プレビュー(99_01矛盾清掃プレビュー_20260705_2257)で確定した15行・28セルのみ
 *   A: J/K不一致8件(9セル) / B: 停止系P有4件(P/Q/T/BC=16セル・Sは触らない) /
 *   C: 完了なのに表示対象2件(BC2セル) / D: 重複なのに表示対象1件(BC1セル)
 * 【安全装置】
 *   - 実行前に全15行の現在値(顧客名+関連列)がプレビュー時点と完全一致することを検証。
 *     1件でもズレたら書き込みゼロでthrow
 *   - 書き込み直前に01全体をcopyToバックアップ
 *   - 1行ずつ適用→検証(変更セル=意図値/その行の変更外セル不変※数式セル除く)→NG即throw
 *   - 対象15行のAFキーの02本日/翌日への表示有無が前後で不変であることを確認
 * 【P/Qの空化】clearContent(applyAction_の終端処理と同方式)
 * ========================================================== */

/** 補修計画（expect=実行時に一致必須の現在値 / set=書き込み値。setのnull=クリア） */
function icaPlan_(){
  return [
    { row: 6,   name: '月城 隆幸',    cat: 'A', expect: { J: '通電済み', K: '未通電' },   set: { K: '通電済み' }, basis: '06に架電・通電の接触記録あり' },
    { row: 23,  name: '竹内 雄輔',    cat: 'A', expect: { J: '未通電', K: '通電済み' },   set: { J: '未架電', K: '未通電' }, basis: '06に接触記録なし(未通電側を正)' },
    { row: 31,  name: '田中 美佐子',  cat: 'A', expect: { J: '通電済み', K: '未通電' },   set: { K: '通電済み' }, basis: '06に架電・通電の接触記録あり' },
    { row: 52,  name: '山田 恭弘',    cat: 'A', expect: { J: '通電済み', K: '未通電' },   set: { K: '通電済み' }, basis: '06に架電・通電の接触記録あり' },
    { row: 172, name: '上門 俊二',    cat: 'A', expect: { J: '未架電', K: '通電済み' },   set: { K: '未通電' }, basis: '06に接触記録なし(未通電側を正)' },
    { row: 176, name: '原 美由紀',    cat: 'A', expect: { J: '未架電', K: '通電済み' },   set: { K: '未通電' }, basis: '06に接触記録なし(未通電側を正)' },
    { row: 182, name: '長井 順子',    cat: 'A', expect: { J: '未架電', K: '通電済み' },   set: { K: '未通電' }, basis: '06に接触記録なし(未通電側を正)' },
    { row: 203, name: '野田 幸司',    cat: 'A', expect: { J: '通電済み', K: '未通電' },   set: { K: '通電済み' }, basis: '06に架電・通電+査定書送付の接触記録あり(計7件)' },
    { row: 9,   name: '中田 秀',      cat: 'B', expect: { N: '対応終了', P: '2026/07/03', T: '次回対応待ち', BC: '表示対象' }, set: { P: null, Q: null, T: '完了', BC: '非表示候補' }, basis: 'N=対応終了を正とする(S不変更)' },
    { row: 18,  name: '村田 宗彦',    cat: 'B', expect: { N: '対応終了', P: '2026/06/21', T: '対応待ち', BC: '表示対象' }, set: { P: null, Q: null, T: '完了', BC: '非表示候補' }, basis: 'N=対応終了を正とする(S不変更)' },
    { row: 20,  name: '李 信子',      cat: 'B', expect: { N: '連絡不要', P: '2026/06/21', T: '対応待ち', BC: '表示対象' }, set: { P: null, Q: null, T: '完了', BC: '非表示候補' }, basis: 'N=連絡不要を正とする(S不変更)' },
    { row: 22,  name: '古田 邦夫',    cat: 'B', expect: { N: '連絡不要', P: '2026/06/26', T: '次回対応待ち', BC: '表示対象' }, set: { P: null, Q: null, T: '完了', BC: '非表示候補' }, basis: 'N=連絡不要を正とする(S不変更)' },
    { row: 13,  name: 'たむら かずひこ', cat: 'C', expect: { T: '完了', BC: '表示対象' }, set: { BC: '非表示候補' }, basis: 'T=完了を正とする' },
    { row: 15,  name: '長瀬 美穂',    cat: 'C', expect: { T: '完了', BC: '表示対象' }, set: { BC: '非表示候補' }, basis: 'T=完了を正とする' },
    { row: 194, name: '山下 敦',      cat: 'D', expect: { AX: '重複', BC: '表示対象' }, set: { BC: '非表示候補' }, basis: 'AX=重複を正とする' }
  ];
}

/** 01矛盾15件の清掃 適用（28セル限定・S/AX/AY/H/D不触） */
function runInconsistencyFix_20260706(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1) throw new Error('[中止] 01が見つかりません');

  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_01矛盾清掃前バックアップ_' + stamp;
  var logName = '99_01矛盾清掃結果_' + stamp;
  [bkName, logName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートが既に存在: ' + n); });

  var lastCol = sh1.getLastColumn();
  var headers = sh1.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  var cRep = headers.indexOf('代表フラグ') + 1, cDisp = headers.indexOf('02表示対象') + 1;
  if (!cRep || !cDisp) throw new Error('[中止] 代表フラグ/02表示対象列が見つかりません');
  if (columnToLetter_(cDisp) !== 'BC') throw new Error('[中止] 02表示対象列の位置がBCでない(' + columnToLetter_(cDisp) + ')');
  var COLMAP = { J: COL.callStatus, K: COL.callClass, N: COL.currentStatus, P: COL.nextActionDate, Q: COL.nextActionContent, T: COL.actionState, AX: cRep, BC: cDisp };

  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var fd = function(v){ var d = toDateTime_(v); return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : nz(v); };
  var readRow = function(row){
    var v = sh1.getRange(row, 1, 1, lastCol).getDisplayValues()[0];
    return { name: nz(v[COL.customerName - 1]), J: nz(v[COL.callStatus - 1]), K: nz(v[COL.callClass - 1]), N: nz(v[COL.currentStatus - 1]),
      P: nz(v[COL.nextActionDate - 1]), Q: nz(v[COL.nextActionContent - 1]), T: nz(v[COL.actionState - 1]),
      AX: nz(v[cRep - 1]), BC: nz(v[cDisp - 1]), all: v };
  };

  var plan = icaPlan_();
  var cellCount = 0;
  plan.forEach(function(p){ cellCount += Object.keys(p.set).length; });
  if (plan.length !== 15 || cellCount !== 28) throw new Error('[中止] 計画が15件/28セルでない(' + plan.length + '件/' + cellCount + 'セル)');

  // ---- 実行前検証（全行一致しなければ書き込みゼロ） ----
  var states = {};
  plan.forEach(function(p){
    var cur = readRow(p.row);
    if (cur.name !== p.name) throw new Error('[中止] 行' + p.row + 'の顧客名不一致(' + cur.name + '≠' + p.name + ')。書き込みません');
    Object.keys(p.expect).forEach(function(k){
      if (cur[k] !== p.expect[k]) throw new Error('[中止] 行' + p.row + '(' + p.name + ')の' + k + 'がプレビュー時点と不一致(現在=' + cur[k] + '/期待=' + p.expect[k] + ')。再プレビュー要。書き込みません');
    });
    states[p.row] = cur;
  });

  // 対象15行のAFキーの02表示状態(前)
  var keys = {};
  plan.forEach(function(p){ keys[p.row] = nz(sh1.getRange(p.row, COL.customerKey).getDisplayValue()); });
  var listSet = function(name){ var sh = ss.getSheetByName(name); var s = {}; if (!sh || sh.getLastRow() < 2) return s; sh.getRange(2, 2, sh.getLastRow() - 1, 1).getDisplayValues().forEach(function(r){ var k = nz(r[0]); if (k) s[k] = true; }); return s; };
  var tBefore = listSet(SHEET_TODAY), nBefore = listSet(SHEET_NEXT);

  // ---- バックアップ ----
  sh1.copyTo(ss).setName(bkName);

  // ---- ログ ----
  var out = ss.insertSheet(logName);
  var lr = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(lr, 1, nn.length, wd).setValues(nn); lr += nn.length; };
  w([['01矛盾清掃 結果', '生成: ' + stamp, 'バックアップ', bkName, '対象', '15行/28セル']]);
  w([['ロールバック手順', bkName + 'から該当セルを戻す(下記の変更前値からも復元可)。S/AX/AY/H/Dは不変更のため対象外']]);
  w([['分類', '行', '顧客名', '変更セル', '変更前値', '変更後値', '根拠', '判定']]);

  // ---- 1行ずつ適用→検証 ----
  plan.forEach(function(p){
    var beforeAll = states[p.row].all;
    var formulas = sh1.getRange(p.row, 1, 1, lastCol).getFormulas()[0];
    var touched = {};
    var beforeStr = [], afterStr = [];
    Object.keys(p.set).forEach(function(k){
      var c = COLMAP[k];
      touched[c] = 1;
      beforeStr.push(k + '=' + states[p.row][k]);
      var rng = sh1.getRange(p.row, c);
      if (p.set[k] === null) rng.clearContent(); else rng.setValue(p.set[k]);
    });
    SpreadsheetApp.flush();
    var after = readRow(p.row);
    var errs = [];
    Object.keys(p.set).forEach(function(k){
      var want = (p.set[k] === null) ? '' : p.set[k];
      if (after[k] !== want) errs.push(k + 'が意図値になっていない(' + after[k] + ')');
      afterStr.push(k + '=' + (want === '' ? '(空)' : want));
    });
    for (var c = 1; c <= lastCol; c++){
      if (touched[c]) continue;
      if (formulas[c - 1] !== '') continue;
      var b = nz(beforeAll[c - 1]), a = nz(after.all[c - 1]);
      if (b !== a){ errs.push(columnToLetter_(c) + p.row + 'が意図せず変化(' + b.slice(0, 12) + '→' + a.slice(0, 12) + ')'); break; }
    }
    w([[p.cat, p.row, p.name, Object.keys(p.set).map(function(k){ return k + p.row; }).join('・'), beforeStr.join(' / '), afterStr.join(' / '), p.basis, errs.length ? 'NG: ' + errs.join(' / ') : 'OK']]);
    if (errs.length) throw new Error('[停止] 行' + p.row + 'の検証NG: ' + errs.join(' / ') + '。以降の行は未変更。バックアップ=' + bkName);
  });

  // ---- 02への無影響確認（対象15行のキーの表示有無が前後不変） ----
  SpreadsheetApp.flush();
  var tAfter = listSet(SHEET_TODAY), nAfter = listSet(SHEET_NEXT);
  var impErrs = [];
  plan.forEach(function(p){
    var k = keys[p.row];
    if (!k) return;
    if (!!tBefore[k] !== !!tAfter[k]) impErrs.push('行' + p.row + 'の02本日表示が変化');
    if (!!nBefore[k] !== !!nAfter[k]) impErrs.push('行' + p.row + 'の02翌日表示が変化');
  });
  w([['02影響確認', impErrs.length ? 'NG: ' + impErrs.join(' / ') : 'OK(対象15行の02本日/翌日の表示有無は前後不変)']]);
  if (impErrs.length) throw new Error('[停止] 02影響検証NG: ' + impErrs.join(' / ') + '。バックアップ=' + bkName);

  w([['総合判定', 'OK: 15行/28セル補修・S/AX/AY/H/D不変更・02無影響']]);
  ss.toast('01矛盾清掃 完了(15行/28セル)。ログ=' + logName, '矛盾清掃', 8);
  return logName;
}
