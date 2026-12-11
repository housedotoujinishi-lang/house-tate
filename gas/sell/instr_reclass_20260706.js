/* ============================================================
 * instr_reclass_20260706.js — 営業指示のQメール判定 再分類ランナー（2026-07-06 新設）
 *
 * 【処理】①現在の02_今日の営業指示から「顧客キー→旧分類」を控える
 *   ②refreshTodaySalesInstructions_20260706で再生成(Qメール判定入り・電話'@'書式)
 *   ③新旧の分類を突合し、変更行の一覧を99ログに出力
 * 【書込】02_今日の営業指示/02_初回架電キャンペーン(再生成)+99ログのみ。
 *   01/02本日/02翌日/03/06/07/11は読み取りのみ。
 * ========================================================== */

function runInstructionReclass_20260706(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var logName = '99_営業指示再分類結果_' + stamp;
  if (ss.getSheetByName(logName)) throw new Error('[中止] 同名ログが既に存在: ' + logName);
  var nz = function(v){ return String(v == null ? '' : v).trim(); };

  // ---- ①旧分類を控える(顧客キー列=17列目) ----
  var oldMap = {};
  var shE = ss.getSheetByName('02_今日の営業指示');
  if (shE && shE.getLastRow() >= 4){
    shE.getRange(4, 1, shE.getLastRow() - 3, 17).getDisplayValues().forEach(function(r){
      var k = nz(r[16]);
      if (k) oldMap[k] = { cls: nz(r[1]), name: nz(r[2]), Q: nz(r[4]) };
    });
  }
  var oldCount = Object.keys(oldMap).length;

  // ---- ②再生成 ----
  var res = refreshTodaySalesInstructions_20260706();
  SpreadsheetApp.flush();

  // ---- ③新旧突合 ----
  shE = ss.getSheetByName('02_今日の営業指示');
  var changes = [], newCounts = {}, badPhone = 0, total = 0, keyMissing = 0;
  shE.getRange(4, 1, Math.max(shE.getLastRow() - 3, 1), 17).getDisplayValues().forEach(function(r){
    var k = nz(r[16]);
    if (!k) return;
    total++;
    var cls = nz(r[1]);
    newCounts[cls] = (newCounts[cls] || 0) + 1;
    var ph = nz(r[3]);
    if (/^[1-9][0-9]{8,9}$/.test(ph.replace(/-/g, ''))) badPhone++;
    var old = oldMap[k];
    if (old && old.cls !== cls) changes.push([nz(r[2]), old.cls, cls, nz(r[4]).slice(0, 30), k.slice(-16)]);
    if (!old) keyMissing++;
  });
  var toMail = changes.filter(function(c){ return c[2] === 'SMS/メール'; }).length;

  // ---- 99ログ ----
  var out = ss.insertSheet(logName);
  var lr = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(lr, 1, nn.length, wd).setValues(nn); lr += nn.length; };
  w([['営業指示 Qメール判定 再分類結果', '生成: ' + stamp, '判定', badPhone === 0 ? 'OK' : 'NG(電話0欠け' + badPhone + '件)']]);
  w([['件数', '旧' + oldCount + '件→新' + total + '件', '分類変更', changes.length + '件(うちSMS/メールへ移動' + toMail + '件)', '新規キー(旧に無し)', keyMissing]]);
  w([['新分類内訳', Object.keys(newCounts).map(function(k){ return k + ':' + newCounts[k]; }).join(' / ')]]);
  w([['']]);
  w([['顧客名', '旧分類', '新分類', '今日やること(=Q)', 'キー末尾']]);
  if (changes.length) w(changes); else w([['(分類変更なし)']]);
  if (badPhone > 0) throw new Error('[停止] 電話0欠けが' + badPhone + '件再発。ログ=' + logName);
  ss.toast('再分類完了: ' + total + '件中' + changes.length + '件が分類変更(SMS/メールへ' + toMail + '件)。ログ=' + logName, '営業指示再分類', 8);
  return logName;
}
