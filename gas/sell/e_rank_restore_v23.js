/* ============================================================
 * e_rank_restore_v23.js — Eランク顧客復元ランナー V2.3（2026-07-05 新設）
 *
 * 【目的】サイレントソート競合(2026-07-05特定・自動実行は停止済み)で潰された
 *         Eランク6人の O/P/Q/S/T を復元し、02本日リストへ復帰させる。
 *
 * 【対象6人・復元値はコード内に固定定義（根拠つき）】
 *   復元のみ(AX/AY/BC不触): 西浦秀哉(行119)/赤尾久美子(行127)/長谷光宏(行113)/谷川満枝(行61)
 *   代表入替+復元:           森脇正剛(143→144)/青木真知(196→197)
 * 【対象外】川村隆(02表示中・根拠乏)/Aランク28件/OK・B・C・D
 *
 * 【安全装置】
 *   1. 実行時に対象行の 行番号/AF完全キー/顧客名/O/P/Q/S/T/AX/BC を期待現在値と照合。
 *      1件でもズレたら01書き込み前にthrow（全員分の検証が通ってから初めて書く）
 *   2. 書き込み前に01全体をcopyToバックアップ
 *   3. 1顧客ずつ適用→検証(変更列の値・変更外列の不変・入替組は代表1行/表示対象1行/AY統一)→NG即throw
 *   4. P次回対応日は「実行日当日」を設定（過去日で放置日数がずれるのを避け、当日の02本日に載せる）
 *   5. 2回実行対策: 復元済み状態はスキップ。前状態でも復元済みでもない中途半端はthrow
 * ========================================================== */

var ER23_BK_PREFIX  = '99_01_Eランク復元前バックアップ_';
var ER23_LOG_PREFIX = '99_Eランク復元V23結果_';

/** 復元対象の固定定義。expect=実行時に一致必須の現在値 / set=復元値(P='TODAY'は実行日当日) */
function er23Targets_(){
  return [
    { name: '西浦 秀哉', kind: 'restore', row: 119,
      key: '西浦 秀哉｜2026/05/16｜京都府京都市南区久世高田町373｜IW-20260516-001',
      expect: { O: '2026/05/16', P: '', Q: '【重複除外】代表顧客で対応', S: '重複除外', T: '重複候補', AX: '代表', BC: '表示対象' },
      set:    { O: '2026/06/25', P: 'TODAY', Q: '査定書到着確認・内容説明', S: '電話追客', T: '次回対応待ち' },
      basis: '06ログ6/25査定書送付×2(次回対応日=6/28記録)+6/27・6/28バックアップ実測(P=6/28/Q=査定書到着確認/S=電話追客/T=次回対応待ち/O=6/25)' },
    { name: '赤尾 久美子', kind: 'restore', row: 127,
      key: '赤尾 久美子｜2026/05/15｜京都府京都市西京区御陵溝浦町8−75｜IW-20260515-001',
      expect: { O: '2026/07/04', P: '', Q: '【重複除外】代表顧客で対応', S: '重複除外', T: '重複候補', AX: '代表', BC: '表示対象' },
      set:    { O: null, P: 'TODAY', Q: '再架電＋追客メール送信', S: null, T: '次回対応待ち' },
      basis: '06ログ7/4 9:09架電・不通(次回対応日=7/5・次回予定=再架電＋追客メール送信の実記録)+RULES架電・不通(T=次回対応待ち)。O=7/4は正しく残存のため不変更。S列は根拠確定できず(applyAction_はSを書かない仕様・6/28実測は対象外化バッチの誤判定値)復元対象から除外=現状維持' },
    { name: '長谷 光宏', kind: 'restore', row: 113,
      key: '長谷 光宏｜2026/05/16｜京都府京都市西京区山田庄田町3-46｜IW-20260516-004',
      expect: { O: '2026/05/16', P: '', Q: '【重複除外】代表顧客で対応', S: '重複除外', T: '重複候補', AX: '代表', BC: '表示対象' },
      set:    { O: '2026/06/25', P: 'TODAY', Q: '査定書到着確認・内容説明', S: '電話追客', T: '次回対応待ち' },
      basis: '06ログ6/25査定書送付(最後の正アクション)+RULES査定書送付(Q/T)。O=6/25とS=電話追客は6/28バックアップ実測' },
    { name: '谷川 満枝', kind: 'restore', row: 61,
      key: '谷川 満枝｜2026/05/30｜京都府京都市南区東九条西札辻町28｜IW-20260530-001',
      expect: { O: '2026/06/25', P: '', Q: '【重複除外】代表顧客で対応', S: '重複除外', T: '重複候補', AX: '代表', BC: '表示対象' },
      set:    { O: null, P: 'TODAY', Q: 'メール後フォロー架電', S: '電話追客', T: '次回対応待ち' },
      basis: '06ログ6/25メール送信(最後の正アクション)+RULESメール送信(Q=メール後フォロー架電/T=次回対応待ち)。O=6/25は正しく残存のため不変更。S=電話追客は6/28バックアップ実測' },
    { name: '森脇 正剛', kind: 'swap', oldRow: 143, newRow: 144,
      oldKey: '森脇 正剛｜2026/05/12｜京都府京都市南区吉祥院東前田町27-9｜IW-20260512-005',
      newKey: '森脇 正剛｜2026/05/12｜京都府京都市南区吉祥院東前田町27-9｜未対応',
      expectOld: { AX: '代表', BC: '表示対象', Q: '【重複除外】代表顧客で対応', T: '重複候補', P: '' },
      expectNew: { AX: '重複', BC: '非表示候補', Q: '【重複除外】代表顧客で対応', T: '重複候補', P: '', O: '' },
      set:    { O: null, P: 'TODAY', Q: '【電話】追客架電（バックログ繰越）', S: '電話追客', T: '対応待ち' },
      basis: '行144自身の退避列(重複除外前P=6/23/前Q=【電話】追客架電（バックログ繰越）/前S=電話追客/前T=対応待ち・反映日2026/06/27)。144は電話番号(8015217215)を持つ唯一の行のため新代表に採用(現代表143は電話空欄)' },
    { name: '青木 真知', kind: 'swap', oldRow: 196, newRow: 197,
      oldKey: '青木 真知｜2026/04/18｜京都府京都市西京区大原野北春日町1051-3｜IW-20260418-001',
      newKey: '青木 真知｜2026/04/18｜京都府京都市西京区大原野北春日町1051-3｜IW-20260418-010',
      expectOld: { AX: '代表', BC: '表示対象', Q: '【重複除外】代表顧客で対応', T: '重複候補', P: '' },
      expectNew: { AX: '重複', BC: '非表示候補', Q: '【重複除外】代表顧客で対応', T: '重複候補', P: '', O: '' },
      set:    { O: null, P: 'TODAY', Q: '再架電＋追客メール送信', S: '毎日実行・期限超過', T: '次回対応待ち' },
      basis: '行197自身の退避列(重複除外前P=6/26/前Q=再架電＋追客メール送信/前S=毎日実行・期限超過/前T=次回対応待ち・反映日2026/06/27)' }
  ];
}

/** 行の O/P/Q/S/T/AX/AY/BC/AF/氏名 を表示値で取得 */
function er23ReadRow_(sh1, row, lastCol, cols){
  var v = sh1.getRange(row, 1, 1, lastCol).getDisplayValues()[0];
  var g = function(c){ return String(v[c - 1] == null ? '' : v[c - 1]).trim(); };
  return { row: row, name: g(COL.customerName), AF: g(COL.customerKey),
    O: g(COL.lastActionDate), P: g(COL.nextActionDate), Q: g(COL.nextActionContent), S: g(COL.execType), T: g(COL.actionState),
    AX: g(cols.rep), AY: g(cols.key), BC: g(cols.disp), all: v };
}

/** 期待値との照合。ok=一致 / applied=復元済み / '' =どちらでもない(中途半端) */
function er23StateOf_(cur, t){
  var setQ = t.set.Q, setS = t.set.S, setT = t.set.T;
  var applied = (cur.Q === setQ && (setS == null || cur.S === setS) && cur.T === setT && cur.P !== '');
  if (t.kind === 'restore'){
    var e = t.expect;
    var pre = (cur.AF === t.key && cur.O === e.O && cur.P === e.P && cur.Q === e.Q && cur.S === e.S && cur.T === e.T && cur.AX === e.AX && cur.BC === e.BC);
    return applied ? 'applied' : (pre ? 'pre' : '');
  }
  return '';   // swap系は er23StateOfSwap_ で判定
}

function er23StateOfSwap_(curOld, curNew, t){
  var applied = (curNew.AX === '代表' && curNew.BC === '表示対象' && curOld.AX === '重複' && curOld.BC === '非表示候補' &&
    curNew.Q === t.set.Q && curNew.T === t.set.T && curNew.P !== '' && curOld.AY === t.newKey && curNew.AY === t.newKey);
  var eo = t.expectOld, en = t.expectNew;
  var pre = (curOld.AF === t.oldKey && curNew.AF === t.newKey &&
    curOld.AX === eo.AX && curOld.BC === eo.BC && curOld.Q === eo.Q && curOld.T === eo.T && curOld.P === eo.P &&
    curNew.AX === en.AX && curNew.BC === en.BC && curNew.Q === en.Q && curNew.T === en.T && curNew.P === en.P && curNew.O === en.O);
  return applied ? 'applied' : (pre ? 'pre' : '');
}

/** 02リストのB列(完全キー)集合 */
function er23ListKeys_(ss, name){
  var sh = ss.getSheetByName(name); var set = {};
  if (!sh || sh.getLastRow() < 2) return set;
  sh.getRange(2, 2, sh.getLastRow() - 1, 1).getDisplayValues().forEach(function(r){ var k = String(r[0] || '').trim(); if (k) set[k] = true; });
  return set;
}

/** Eランク復元ランナー V2.3（対象6人・O/P/Q/S/T復元+森脇/青木の代表入替） */
function restoreERankFollowupV23_20260705(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1 || sh1.getLastRow() < 2) throw new Error('[中止] 01が見つからない/データなし');

  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var stamp = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var backupName = ER23_BK_PREFIX + stamp, logName = ER23_LOG_PREFIX + stamp;
  if (ss.getSheetByName(backupName)) throw new Error('[中止] 同名バックアップが既に存在: ' + backupName);
  if (ss.getSheetByName(logName)) throw new Error('[中止] 同名ログが既に存在: ' + logName);

  // 管理列の解決＋AX/AY/BC位置の二重検証
  var lastCol = sh1.getLastColumn();
  var headers = sh1.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  var cols = { rep: dupPrevHeaderCol_(headers, '代表フラグ'), key: dupPrevHeaderCol_(headers, '代表顧客キー'), disp: dupPrevHeaderCol_(headers, '02表示対象') };
  if (!cols.rep || !cols.key || !cols.disp) throw new Error('[中止] 01の重複管理列が見つからない');
  if (columnToLetter_(cols.rep) !== 'AX' || columnToLetter_(cols.key) !== 'AY' || columnToLetter_(cols.disp) !== 'BC'){
    throw new Error('[中止] 管理列の位置が想定(AX/AY/BC)と不一致。01には書き込みません');
  }

  // ---- ①全対象の事前検証（1件でもNGなら書き込みゼロで停止） ----
  var targets = er23Targets_();
  var plan = [];
  targets.forEach(function(t){
    if (t.kind === 'restore'){
      var cur = er23ReadRow_(sh1, t.row, lastCol, cols);
      if (cur.name !== t.name) throw new Error('[中止] 行' + t.row + 'の顧客名が不一致(' + cur.name + '≠' + t.name + ')。01には書き込みません');
      var st = er23StateOf_(cur, t);
      if (st === '') throw new Error('[中止] ' + t.name + '(行' + t.row + ')の現在値が期待とも復元済みとも一致しない(O=' + cur.O + '/P=' + cur.P + '/Q=' + cur.Q.slice(0, 18) + '/S=' + cur.S + '/T=' + cur.T + ')。再調査要。01には書き込みません');
      plan.push({ t: t, state: st, cur: cur });
    } else {
      var curOld = er23ReadRow_(sh1, t.oldRow, lastCol, cols);
      var curNew = er23ReadRow_(sh1, t.newRow, lastCol, cols);
      if (curOld.name !== t.name || curNew.name !== t.name) throw new Error('[中止] ' + t.name + 'の行(' + t.oldRow + '/' + t.newRow + ')の顧客名が不一致。01には書き込みません');
      var st2 = er23StateOfSwap_(curOld, curNew, t);
      if (st2 === '') throw new Error('[中止] ' + t.name + '(行' + t.oldRow + '/' + t.newRow + ')の現在値が期待とも復元済みとも一致しない。再調査要。01には書き込みません');
      plan.push({ t: t, state: st2, curOld: curOld, curNew: curNew });
    }
  });

  var pendings = plan.filter(function(p){ return p.state === 'pre'; });

  // ---- 全員復元済みなら01に触れず終了 ----
  if (pendings.length === 0){
    var out0 = ss.insertSheet(logName);
    out0.getRange(1, 1, 2, 3).setValues([[ '重複Eランク復元V2.3 結果', '生成: ' + stamp, '再実行検知' ],
      [ '判定', '全' + plan.length + '人が復元済み。01未変更・バックアップ作成なし', '' ]]);
    ss.toast('全' + plan.length + '人復元済み・01未変更', 'Eランク復元V2.3', 8);
    return logName;
  }

  // ---- ②適用前スナップショット(02/03/06/11) ----
  var todayBefore = er23ListKeys_(ss, SHEET_TODAY), nextBefore = er23ListKeys_(ss, SHEET_NEXT);
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  var b5Before = sh3 ? sh3.getRange('B5').getDisplayValue() : '';
  var zBefore  = sh3 ? JSON.stringify(sh3.getRange('Z2:AA135').getDisplayValues()) : '';
  var b5DvBefore = sh3 ? (sh3.getRange('B5').getDataValidation() != null) : false;
  var sh6 = ss.getSheetByName(SHEET_LOG); var log6Before = sh6 ? sh6.getLastRow() : -1;
  var sh11 = ss.getSheetByName('11_KPIダッシュボード'); var kpiBefore = sh11 ? JSON.stringify(sh11.getRange('A1:C3').getDisplayValues()) : '';

  // ---- ③バックアップ→ログシート ----
  sh1.copyTo(ss).setName(backupName);
  var out = ss.insertSheet(logName); var lr = 1;
  var logW = function(a){ var w = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < w) c.push(''); return c; }); out.getRange(lr, 1, nn.length, w).setValues(nn); lr += nn.length; };
  logW([['重複Eランク復元V2.3 結果', '生成: ' + stamp, 'バックアップ', backupName, '対象', pendings.length + '人(復元済みスキップ' + (plan.length - pendings.length) + '人)']]);
  logW([['顧客名', '対象行', '復元分類', '書き換えセル', '適用前値', '適用後値', '根拠', '検証結果', '02への影響', '判定']]);
  plan.filter(function(p){ return p.state === 'applied'; }).forEach(function(p){
    logW([[p.t.name, p.t.kind === 'restore' ? p.t.row : (p.t.oldRow + '/' + p.t.newRow), p.t.kind, '(なし)', '(復元済み)', '(復元済み)', p.t.basis, '再実行検知によりスキップ', '変更なし', 'スキップ']]);
  });

  // ---- ④1顧客ずつ適用→検証（01への書込は必要セルへのsetValueのみ。書式・clearContentは使わない） ----
  var setCell = function(row, col, val){ sh1.getRange(row, col).setValue(val); };
  var toD = function(s){ var m = String(s).match(/(\d{4})\/(\d{1,2})\/(\d{1,2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  var fmt = function(d){ return Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd'); };

  pendings.forEach(function(p){
    var t = p.t;
    var targetRow = (t.kind === 'restore') ? t.row : t.newRow;
    var touched = {};                                  // 変更した列番号の集合
    var beforeRows = {};                               // 行番号→適用前スナップショット(全列表示値)
    var rowsToCheck = (t.kind === 'restore') ? [t.row] : [t.oldRow, t.newRow];
    rowsToCheck.forEach(function(r){ beforeRows[r] = er23ReadRow_(sh1, r, lastCol, cols); });
    var beforeStr = rowsToCheck.map(function(r){ var c = beforeRows[r]; return '行' + r + ': O=' + c.O + '/P=' + c.P + '/Q=' + c.Q.slice(0, 20) + '/S=' + c.S + '/T=' + c.T + '/AX=' + c.AX + '/BC=' + c.BC; }).join(' , ');

    // 書き込み
    if (t.kind === 'swap'){
      setCell(t.oldRow, cols.rep, '重複');           touched[t.oldRow + ':' + cols.rep] = 1;
      setCell(t.newRow, cols.rep, '代表');           touched[t.newRow + ':' + cols.rep] = 1;
      setCell(t.oldRow, cols.disp, '非表示候補');    touched[t.oldRow + ':' + cols.disp] = 1;
      setCell(t.newRow, cols.disp, '表示対象');      touched[t.newRow + ':' + cols.disp] = 1;
      setCell(t.oldRow, cols.key, t.newKey);         touched[t.oldRow + ':' + cols.key] = 1;
      setCell(t.newRow, cols.key, t.newKey);         touched[t.newRow + ':' + cols.key] = 1;
    }
    if (t.set.O != null){ setCell(targetRow, COL.lastActionDate, toD(t.set.O)); touched[targetRow + ':' + COL.lastActionDate] = 1; }
    setCell(targetRow, COL.nextActionDate, today);         touched[targetRow + ':' + COL.nextActionDate] = 1;
    setCell(targetRow, COL.nextActionContent, t.set.Q);    touched[targetRow + ':' + COL.nextActionContent] = 1;
    if (t.set.S != null){ setCell(targetRow, COL.execType, t.set.S); touched[targetRow + ':' + COL.execType] = 1; }
    setCell(targetRow, COL.actionState, t.set.T);          touched[targetRow + ':' + COL.actionState] = 1;
    SpreadsheetApp.flush();

    // 検証
    var errs = [];
    var afterStrs = [];
    rowsToCheck.forEach(function(r){
      var after = er23ReadRow_(sh1, r, lastCol, cols);
      afterStrs.push('行' + r + ': O=' + after.O + '/P=' + after.P + '/Q=' + after.Q.slice(0, 20) + '/S=' + after.S + '/T=' + after.T + '/AX=' + after.AX + '/BC=' + after.BC);
      // 変更列以外が不変であること（数式セルは再計算のため除外）
      var formulas = sh1.getRange(r, 1, 1, lastCol).getFormulas()[0];
      for (var c = 1; c <= lastCol; c++){
        if (touched[r + ':' + c]) continue;
        if (formulas[c - 1] !== '') continue;
        var b = String(beforeRows[r].all[c - 1] == null ? '' : beforeRows[r].all[c - 1]).trim();
        var a = String(after.all[c - 1] == null ? '' : after.all[c - 1]).trim();
        if (b !== a) errs.push('行' + r + 'の' + columnToLetter_(c) + '列が意図せず変化(' + b.slice(0, 12) + '→' + a.slice(0, 12) + ')');
      }
      if (r === targetRow){
        if (after.P !== fmt(today)) errs.push('Pが当日になっていない(' + after.P + ')');
        if (after.Q !== t.set.Q) errs.push('Q不一致');
        if (t.set.S != null && after.S !== t.set.S) errs.push('S不一致');
        if (after.T !== t.set.T) errs.push('T不一致');
        if (t.set.O != null && after.O !== t.set.O) errs.push('O不一致(' + after.O + '≠' + t.set.O + ')');
      }
    });
    if (t.kind === 'swap'){
      var ao = er23ReadRow_(sh1, t.oldRow, lastCol, cols), an = er23ReadRow_(sh1, t.newRow, lastCol, cols);
      if (!(an.AX === '代表' && an.BC === '表示対象')) errs.push('新代表の値が不正');
      if (!(ao.AX === '重複' && ao.BC === '非表示候補')) errs.push('旧代表の値が不正');
      if (!(ao.AY === t.newKey && an.AY === t.newKey)) errs.push('AYが統一されていない');
    }
    var cells = (t.kind === 'swap' ? 'AX/AY/BC(' + t.oldRow + '・' + t.newRow + ')+' : '') + (t.set.O != null ? 'O/' : '') + 'P/Q/' + (t.set.S != null ? 'S/' : '') + 'T(' + targetRow + ')';
    if (errs.length){
      logW([[t.name, t.kind === 'restore' ? t.row : (t.oldRow + '/' + t.newRow), t.kind, cells, beforeStr, afterStrs.join(' , '), t.basis, 'NG: ' + errs.join(' / '), '未確認', 'NG']]);
      throw new Error('[停止] ' + t.name + ' の復元検証NG: ' + errs.join(' / ') + '。以降の顧客は未変更。バックアップ=' + backupName);
    }
    p.logRowIdx = lr;
    logW([[t.name, t.kind === 'restore' ? t.row : (t.oldRow + '/' + t.newRow), t.kind, cells, beforeStr, afterStrs.join(' , '), t.basis, 'OK(変更列一致/変更外列不変' + (t.kind === 'swap' ? '/代表1行/表示対象1行/AY統一' : '') + ')', '(集計中)', 'OK']]);
  });

  // ---- ⑤02本日/翌日への影響確認 ----
  SpreadsheetApp.flush();
  var todayAfter = er23ListKeys_(ss, SHEET_TODAY), nextAfter = er23ListKeys_(ss, SHEET_NEXT);
  var impactErrs = [];
  pendings.forEach(function(p){
    var t = p.t;
    var newKey = (t.kind === 'restore') ? t.key : t.newKey;
    var oldKey = (t.kind === 'swap') ? t.oldKey : null;
    var inToday = !!todayAfter[newKey], wasToday = !!todayBefore[newKey];
    var oldGone = oldKey ? (!todayAfter[oldKey] && !nextAfter[oldKey]) : true;
    var inNext = !!nextAfter[newKey];
    if (!inToday) impactErrs.push(t.name + ': 復元したのに02本日に出ていない');
    if (!oldGone) impactErrs.push(t.name + ': 旧代表キーがまだ02に表示');
    if (inNext) impactErrs.push(t.name + ': 02翌日に想定外の表示');
    out.getRange(p.logRowIdx, 9).setValue('本日=' + (inToday ? '出た' : '出ない') + (wasToday ? '(復元前から表示)' : '(復活)') + (oldKey ? ' / 旧代表=' + (oldGone ? '消えた' : '⚠残存') : '') + ' / 翌日=' + (inNext ? '⚠出た' : '出ない'));
  });
  var cnt = function(s){ return Object.keys(s).length; };
  logW([['02集計', '本日 ' + cnt(todayBefore) + '行→' + cnt(todayAfter) + '行 / 翌日 ' + cnt(nextBefore) + '行→' + cnt(nextAfter) + '行']]);

  // ---- ⑥03/06/11無傷確認 ----
  var guardErrs = [];
  if (sh3){
    if (b5Before !== sh3.getRange('B5').getDisplayValue()) guardErrs.push('03のB5が変化');
    if (zBefore !== JSON.stringify(sh3.getRange('Z2:AA135').getDisplayValues())) guardErrs.push('03のZ/AA候補が変化');
    if (b5DvBefore !== (sh3.getRange('B5').getDataValidation() != null)) guardErrs.push('03のB5入力規則が変化');
  }
  if (sh6 && log6Before !== sh6.getLastRow()) guardErrs.push('06ログ行数が変化');
  if (sh11 && kpiBefore !== JSON.stringify(sh11.getRange('A1:C3').getDisplayValues())) guardErrs.push('11KPI表示が変化');
  logW([['03/06/11確認', guardErrs.length ? 'NG: ' + guardErrs.join(' / ') : 'OK(B5不変・Z/AA不変・入力規則あり・06行数不変・11表示不変)']]);

  if (impactErrs.length || guardErrs.length){
    throw new Error('[停止] 適用は完了したが事後検証NG: ' + impactErrs.concat(guardErrs).join(' / ') + '。バックアップ=' + backupName + ' / ログ=' + logName);
  }
  logW([['総合判定', 'OK: ' + pendings.length + '人復元(スキップ' + (plan.length - pendings.length) + '人)・変更列限定・02復帰確認済み']]);
  ss.toast(pendings.length + '人復元完了。ログ=' + logName, 'Eランク復元V2.3 完了', 8);
  return logName;
}
