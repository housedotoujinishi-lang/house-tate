/* ============================================================
 * g59_bc_fix.js — G59山下敦グループ BC42補修（2026-07-06 新設・案②）
 * 【内容】01の行42のBC(02表示対象)を「非表示候補」→「表示対象」に戻す1セルのみ。
 *   行42は生存(AX=代表・T=次回対応待ち・P有り)でBCだけが誤って非表示候補の状態。
 *   AX/AY/P/Q/S/Tは触らない。行195への代表入替はしない。
 * 【ガード】行42/194/195の現在値がプレビュー時点と完全一致しなければ書き込み前にthrow。
 * ========================================================== */

function fixG59Bc42_20260706(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1) throw new Error('[中止] 01が見つかりません');
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName = '99_01_G59BC補修前バックアップ_' + stamp;
  var logName = '99_G59BC補修結果_' + stamp;
  [bkName, logName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートが既に存在: ' + n); });

  var lastCol = sh1.getLastColumn();
  var headers = sh1.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  var cRep = headers.indexOf('代表フラグ') + 1, cDisp = headers.indexOf('02表示対象') + 1;
  if (columnToLetter_(cDisp) !== 'BC' || columnToLetter_(cRep) !== 'AX') throw new Error('[中止] 管理列の位置が想定と不一致');

  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var fd = function(v){ var d = toDateTime_(v); return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : nz(v); };
  var read = function(row){
    var v = sh1.getRange(row, 1, 1, lastCol).getDisplayValues()[0];
    return { name: nz(v[2]), J: nz(v[9]), N: nz(v[13]), P: nz(v[15]), T: nz(v[19]), AX: nz(v[cRep - 1]), BC: nz(v[cDisp - 1]), all: v };
  };
  // 期待現在値(2026-07-06 0:33プレビュー+直前実測)
  var expect = {
    42:  { name: '山下 敦', AX: '代表', BC: '非表示候補', T: '次回対応待ち', P: '2026/06/26', N: '未対応' },
    194: { name: '山下 敦', AX: '重複', BC: '非表示候補', T: '重複候補', P: '', N: '未対応' },
    195: { name: '山下 敦', AX: '重複', BC: '非表示候補', T: '期限超過', P: '2026/04/19', N: '未対応' }
  };
  var cur = {};
  [42, 194, 195].forEach(function(rn){
    cur[rn] = read(rn);
    var e = expect[rn];
    Object.keys(e).forEach(function(k){
      if (cur[rn][k] !== e[k]) throw new Error('[中止] 行' + rn + 'の' + k + 'がプレビュー時点と不一致(現在=' + cur[rn][k] + '/期待=' + e[k] + ')。書き込みません');
    });
  });

  // 02の前スナップショット(表示件数への影響なしを確認するため)
  var listCount = function(name){ var sh = ss.getSheetByName(name); if (!sh || sh.getLastRow() < 2) return 0; return sh.getRange(2, 2, sh.getLastRow() - 1, 1).getDisplayValues().filter(function(r){ return nz(r[0]); }).length; };
  var tBefore = listCount(SHEET_TODAY), nBefore = listCount(SHEET_NEXT);

  sh1.copyTo(ss).setName(bkName);
  var formulas = sh1.getRange(42, 1, 1, lastCol).getFormulas()[0];
  sh1.getRange(42, cDisp).setValue('表示対象');
  SpreadsheetApp.flush();

  // 検証
  var errs = [];
  var after = read(42);
  if (after.BC !== '表示対象') errs.push('BC42が表示対象になっていない');
  for (var c = 1; c <= lastCol; c++){
    if (c === cDisp) continue;
    if (formulas[c - 1] !== '') continue;
    if (nz(cur[42].all[c - 1]) !== nz(after.all[c - 1])){ errs.push(columnToLetter_(c) + '42が意図せず変化'); break; }
  }
  [194, 195].forEach(function(rn){
    var a = read(rn);
    ['AX', 'BC', 'T', 'P'].forEach(function(k){ if (a[k] !== cur[rn][k]) errs.push('行' + rn + 'の' + k + 'が変化'); });
  });
  var tAfter = listCount(SHEET_TODAY), nAfter = listCount(SHEET_NEXT);
  if (tAfter !== tBefore) errs.push('02本日の件数が変化(' + tBefore + '→' + tAfter + ')');
  if (nAfter !== nBefore) errs.push('02翌日の件数が変化(' + nBefore + '→' + nAfter + ')');

  var out = ss.insertSheet(logName);
  out.getRange(1, 1, 5, 4).setValues([
    ['G59山下敦 BC42補修(案②) 結果', '生成: ' + stamp, '判定', errs.length ? 'NG' : 'OK'],
    ['変更セル', 'BC42のみ', '変更前→後', '非表示候補→表示対象'],
    ['バックアップ', bkName, '02件数', '本日' + tBefore + '→' + tAfter + ' / 翌日' + nBefore + '→' + nAfter],
    ['検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(BC42のみ変更・行42他列不変・行194/195不変・02件数不変)', '', ''],
    ['ロールバック', 'BC42を「非表示候補」に戻すだけ(' + bkName + 'からも復元可)', '', '']
  ]);
  if (errs.length) throw new Error('[停止] 検証NG: ' + errs.join(' / ') + '。バックアップ=' + bkName);
  ss.toast('G59補修完了(BC42=表示対象)。ログ=' + logName, 'G59補修', 8);
  return logName;
}
