/* ============================================================
 * dup_rep_fix_apply.js — 重複代表補修 V2.2 適用ランナー【Aランク限定】(2026-07-04 新設)
 *
 * 【目的】プレビュー(99_重複代表補修プレビュー_20260704_2345)でAランクと判定された
 *         28グループだけを対象に、死んだ代表と生きた非代表を入れ替える。
 *
 * 【書き換えるのは AX(代表フラグ)/AY(代表顧客キー)/BC(02表示対象) の3列のみ】
 *   - 旧代表: AX 代表→重複 / BC 表示対象→非表示候補
 *   - 新代表: AX 重複→代表 / BC 非表示候補→表示対象
 *   - AY: グループ内全行を新代表の完全キーに統一
 *   - P/Q/S/T は絶対に触らない（適用前後で不変を検証・変わっていたらthrow）
 *
 * 【安全装置】
 *   1. 実行時に01を再診断し、プレビューのAランク28件と
 *      グループID・顧客名・現代表行・推奨代表行が完全一致しなければ書き込み前にthrow
 *   2. 書き込み前に01全体をcopyToバックアップ(99_01重複代表Aランク補修前バックアップ_日時)
 *   3. 1グループずつ適用→検証(代表1行/表示対象1行/新旧の値/P・Q・S・T不変)→NGは即throw
 *   4. 全適用後に02本日/02翌日・03(B5/Z/AA)・06・11を検証
 *   5. 2回実行対策: 既に適用済みのグループはスキップ。全件適用済みなら01に触れず終了
 *
 * 【対象外】OK/B/C/D/Eランク（特にEのP/Q/S/T復元は絶対に行わない）
 * 【依存】dup_rep_fix_preview.js の判定ヘルパー(dupPrevIsDead_/IsLive_/WouldShow_/Rank_/HeaderCol_)と
 *         コード.jsの定数(SHEET_STATUS/SHEET_TODAY/SHEET_NEXT/COL)・columnToLetter_・toDateTime_を
 *         読み取り専用で参照する（既存コードは不変更）。
 * 【ロールバック】バックアップシートからAX/AY/BC列を戻す。または結果ログの適用前値から対象セルを戻す。
 * ========================================================== */

var DUP_A_PREVIEW_SHEET = '99_重複代表補修プレビュー_20260704_2345';
var DUP_A_EXPECTED = 28;

/** プレビューシートからAランク行を読み取る: [{gid, name, oldRepRow, newRepRow}] */
function dupApplyReadPreviewA_(ss){
  var sh = ss.getSheetByName(DUP_A_PREVIEW_SHEET);
  if (!sh) throw new Error('[中止] プレビューシートが見つかりません: ' + DUP_A_PREVIEW_SHEET);
  var vals = sh.getRange(1, 1, sh.getLastRow(), Math.min(sh.getLastColumn(), 33)).getDisplayValues();
  var out = [];
  vals.forEach(function(r){
    var gid = String(r[0] || '').trim();
    if (!/^G\d+$/.test(gid)) return;
    if (String(r[21] || '').trim() !== 'A') return;                    // リスク分類=A のみ
    var mNew = String(r[23] || '').match(/^行(\d+)/);                  // 推奨新代表「行176（…）」
    out.push({
      gid: gid,
      name: String(r[3] || '').trim(),
      oldRepRow: parseInt(String(r[7] || '').trim(), 10),              // 現代表行
      newRepRow: mNew ? parseInt(mNew[1], 10) : NaN
    });
  });
  return out;
}

/** 01を読み、グループID→メンバー配列(生死判定に必要な項目つき)を返す。読み取り専用。 */
function dupApplyBuildGroups_(ss, cols){
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var n = sh1.getLastRow() - 1;
  var data = sh1.getRange(2, 1, n, sh1.getLastColumn()).getValues();
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var fd = function(d){ return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : ''; };
  var groups = {};
  data.forEach(function(rr, i){
    var gid = nz(rr[cols.gid - 1]);
    if (!gid) return;
    var pd = toDateTime_(rr[COL.nextActionDate - 1]);
    var od = toDateTime_(rr[COL.lastActionDate - 1]);
    var rd = toDateTime_(rr[COL.receiveDate - 1]);
    var m = {
      row: i + 2, gid: gid,
      name: nz(rr[COL.customerName - 1]), key: nz(rr[COL.customerKey - 1]), stage: nz(rr[COL.stage - 1]),
      J: nz(rr[COL.callStatus - 1]), N: nz(rr[COL.currentStatus - 1]),
      O: fd(od), P: fd(pd), Q: nz(rr[COL.nextActionContent - 1]), S: nz(rr[COL.execType - 1]), T: nz(rr[COL.actionState - 1]),
      pDate: pd ? new Date(pd.getFullYear(), pd.getMonth(), pd.getDate()) : null,
      oDate: od ? new Date(od.getFullYear(), od.getMonth(), od.getDate()) : null,
      recvDate: rd ? new Date(rd.getFullYear(), rd.getMonth(), rd.getDate()) : null,
      rep: nz(rr[cols.rep - 1]), repKey: nz(rr[cols.key - 1]), disp: nz(rr[cols.disp - 1])
    };
    (groups[gid] = groups[gid] || []).push(m);
  });
  return groups;
}

/** 02リストのB列(完全キー)集合を返す。読み取り専用。 */
function dupApplyListKeys_(ss, sheetName){
  var sh = ss.getSheetByName(sheetName);
  var set = {};
  if (!sh || sh.getLastRow() < 2) return set;
  sh.getRange(2, 2, sh.getLastRow() - 1, 1).getDisplayValues().forEach(function(r){
    var k = String(r[0] || '').trim();
    if (k) set[k] = true;
  });
  return set;
}

/** グループの P/Q/S/T スナップショット文字列（不変検証用） */
function dupApplyPqstSnap_(mem){
  return mem.map(function(m){ return m.row + ':' + m.P + '|' + m.Q + '|' + m.S + '|' + m.T; }).join(' / ');
}

/** 重複代表補修 適用ランナー【Aランク28件限定・AX/AY/BCのみ】 */
function applyDuplicateRepresentativeFixAOnlyV22_20260704(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1 || sh1.getLastRow() < 2) throw new Error('[中止] 01が見つからない/データなし');

  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var stamp = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var backupName = '99_01重複代表Aランク補修前バックアップ_' + stamp;
  var logName = '99_重複代表Aランク補修結果_' + stamp;
  if (ss.getSheetByName(backupName)) throw new Error('[中止] 同名バックアップが既に存在: ' + backupName);
  if (ss.getSheetByName(logName)) throw new Error('[中止] 同名ログが既に存在: ' + logName);

  // ---- 列解決（ヘッダー名）＋列位置がAX/AY/BCであることの二重検証 ----
  var lastCol = sh1.getLastColumn();
  var headers = sh1.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  var cols = {
    gid: dupPrevHeaderCol_(headers, '重複グループID'),
    rep: dupPrevHeaderCol_(headers, '代表フラグ'),
    key: dupPrevHeaderCol_(headers, '代表顧客キー'),
    disp: dupPrevHeaderCol_(headers, '02表示対象')
  };
  if (!cols.gid || !cols.rep || !cols.key || !cols.disp) throw new Error('[中止] 01の重複管理列が見つからない');
  if (columnToLetter_(cols.rep) !== 'AX' || columnToLetter_(cols.key) !== 'AY' || columnToLetter_(cols.disp) !== 'BC'){
    throw new Error('[中止] 管理列の位置が想定(AX/AY/BC)と不一致: 代表フラグ=' + columnToLetter_(cols.rep) +
      ' 代表顧客キー=' + columnToLetter_(cols.key) + ' 02表示対象=' + columnToLetter_(cols.disp) + '。01には書き込みません');
  }

  // ---- ①プレビューのAランクを読む ----
  var planned = dupApplyReadPreviewA_(ss);
  if (planned.length !== DUP_A_EXPECTED){
    throw new Error('[中止] プレビューのAランク件数が想定と不一致: ' + planned.length + '件(想定' + DUP_A_EXPECTED + ')。01には書き込みません');
  }

  // ---- ②現在の01を再診断し、プレビューと突合（1件でもズレたら書き込み前にthrow） ----
  var groups = dupApplyBuildGroups_(ss, cols);
  var pending = [], applied = [];
  planned.forEach(function(p){
    var mem = groups[p.gid];
    if (!mem) throw new Error('[中止] グループが見つからない: ' + p.gid + '。01には書き込みません');
    var oldRep = null, newRep = null;
    mem.forEach(function(m){ if (m.row === p.oldRepRow) oldRep = m; if (m.row === p.newRepRow) newRep = m; });
    if (!oldRep || !newRep || isNaN(p.newRepRow)){
      throw new Error('[中止] ' + p.gid + ' の行番号がプレビューと不一致(旧' + p.oldRepRow + '/新' + p.newRepRow + ')。01には書き込みません');
    }
    if (oldRep.name !== p.name && newRep.name !== p.name){
      throw new Error('[中止] ' + p.gid + ' の顧客名がプレビュー(' + p.name + ')と不一致。01には書き込みません');
    }
    // 2回実行対策: 既に適用済みか（新代表が代表・表示対象/旧代表が重複・非表示候補/AY統一済み）
    var isApplied = (newRep.rep === '代表' && newRep.disp === '表示対象' && oldRep.rep === '重複' && oldRep.disp === '非表示候補' &&
      mem.every(function(m){ return m.repKey === newRep.key; }));
    if (isApplied){ applied.push({ p: p, mem: mem, oldRep: oldRep, newRep: newRep }); return; }
    // 未適用: プレビュー時点と同じ前状態＋今もAランク相当（旧代表=死に・新代表=グループ唯一の生き）であることを確認
    if (oldRep.rep !== '代表' || newRep.rep !== '重複'){
      throw new Error('[中止] ' + p.gid + ' の代表フラグが前状態(旧=代表/新=重複)でも適用済みでもない(旧=' + oldRep.rep + '/新=' + newRep.rep + ')。01には書き込みません');
    }
    if (!dupPrevIsDead_(oldRep)) throw new Error('[中止] ' + p.gid + ' の旧代表(行' + oldRep.row + ')が死に状態でなくなっている。再プレビュー要。01には書き込みません');
    var liveNow = mem.filter(dupPrevIsLive_);
    if (liveNow.length !== 1 || liveNow[0].row !== newRep.row){
      throw new Error('[中止] ' + p.gid + ' の生きた行がプレビュー時と変化(現在' + liveNow.length + '件: ' +
        liveNow.map(function(m){ return m.row; }).join(',') + ')。再プレビュー要。01には書き込みません');
    }
    pending.push({ p: p, mem: mem, oldRep: oldRep, newRep: newRep });
  });

  // ---- 全件適用済みなら01に触れず終了（ログのみ） ----
  if (pending.length === 0){
    var out0 = ss.insertSheet(logName);
    out0.getRange(1, 1, 2, 4).setValues([
      ['重複代表Aランク補修 結果', '生成: ' + stamp, 'モード', '再実行検知'],
      ['判定', '全' + applied.length + '件が既に適用済み。01には一切書き込みませんでした（バックアップも作成なし）', '', '']
    ]);
    ss.toast('全' + applied.length + '件適用済み・01未変更', 'Aランク補修', 8);
    return logName;
  }

  // ---- ③適用前スナップショット（02/03/06/11） ----
  var todayBefore = dupApplyListKeys_(ss, SHEET_TODAY);
  var nextBefore  = dupApplyListKeys_(ss, SHEET_NEXT);
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  var b5Before = sh3 ? sh3.getRange('B5').getDisplayValue() : '';
  var zBefore  = sh3 ? JSON.stringify(sh3.getRange('Z2:AA135').getDisplayValues()) : '';
  var b5DvBefore = sh3 ? (sh3.getRange('B5').getDataValidation() != null) : false;
  var sh6 = ss.getSheetByName(SHEET_LOG);
  var log6Before = sh6 ? sh6.getLastRow() : -1;
  var sh11 = ss.getSheetByName('11_KPIダッシュボード');
  var kpiBefore = sh11 ? JSON.stringify(sh11.getRange('A1:C3').getDisplayValues()) : '';

  // ---- ④バックアップ（書き込みはこの後から） ----
  sh1.copyTo(ss).setName(backupName);

  // ---- ⑤結果ログシート作成 ----
  var out = ss.insertSheet(logName);
  var lr = 1;
  var logW = function(a){
    var w = Math.max.apply(null, a.map(function(x){ return x.length; }));
    var nn = a.map(function(x){ var c = x.slice(); while (c.length < w) c.push(''); return c; });
    out.getRange(lr, 1, nn.length, w).setValues(nn);
    lr += nn.length;
  };
  logW([['重複代表Aランク補修 結果', '生成: ' + stamp, 'バックアップ', backupName, '対象', pending.length + '件(適用済みスキップ' + applied.length + '件)']]);
  logW([['グループID', '顧客名', '旧代表行', '新代表行', '書き換えセル', '適用前値', '適用後値', '検証結果', '02本日/翌日への影響', '判定']]);

  // ---- ⑥1グループずつ適用→検証（NGは即throw・以降のグループ未変更） ----
  applied.forEach(function(a){
    logW([[a.p.gid, a.p.name, a.p.oldRepRow, a.p.newRepRow, '(なし)', '(適用済み)', '(適用済み)', '再実行検知によりスキップ', '変更なし', 'スキップ']]);
  });
  pending.forEach(function(t){
    var mem = t.mem, oldRep = t.oldRep, newRep = t.newRep;
    var pqstBefore = dupApplyPqstSnap_(mem);
    var beforeVals = mem.map(function(m){ return 'AX' + m.row + '=' + m.rep + '/AY' + m.row + '=' + (m.repKey ? '…' + m.repKey.slice(-16) : '') + '/BC' + m.row + '=' + m.disp; }).join(' , ');

    // 書き換え（AX/AY/BCのみ）
    sh1.getRange(oldRep.row, cols.rep).setValue('重複');
    sh1.getRange(newRep.row, cols.rep).setValue('代表');
    sh1.getRange(oldRep.row, cols.disp).setValue('非表示候補');
    sh1.getRange(newRep.row, cols.disp).setValue('表示対象');
    mem.forEach(function(m){ sh1.getRange(m.row, cols.key).setValue(newRep.key); });
    SpreadsheetApp.flush();

    // 検証（再読込）
    var chk = mem.map(function(m){
      var rowVals = sh1.getRange(m.row, 1, 1, lastCol).getValues()[0];
      var fdt = function(colIdx){ var d = toDateTime_(rowVals[colIdx - 1]); return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : String(rowVals[colIdx - 1] == null ? '' : rowVals[colIdx - 1]).trim(); };
      return {
        row: m.row,
        rep: String(rowVals[cols.rep - 1] || '').trim(), key: String(rowVals[cols.key - 1] || '').trim(), disp: String(rowVals[cols.disp - 1] || '').trim(),
        P: fdt(COL.nextActionDate), Q: String(rowVals[COL.nextActionContent - 1] || '').trim(), S: String(rowVals[COL.execType - 1] || '').trim(), T: String(rowVals[COL.actionState - 1] || '').trim()
      };
    });
    var repRows = chk.filter(function(c){ return c.rep === '代表'; });
    var dispRows = chk.filter(function(c){ return c.disp === '表示対象'; });
    var newChk = chk.filter(function(c){ return c.row === newRep.row; })[0];
    var oldChk = chk.filter(function(c){ return c.row === oldRep.row; })[0];
    var pqstAfter = chk.map(function(c){ return c.row + ':' + c.P + '|' + c.Q + '|' + c.S + '|' + c.T; }).join(' / ');
    var errs = [];
    if (repRows.length !== 1 || repRows[0].row !== newRep.row) errs.push('代表が1行(' + newRep.row + ')になっていない');
    if (dispRows.length !== 1 || dispRows[0].row !== newRep.row) errs.push('表示対象が1行(' + newRep.row + ')になっていない');
    if (!(newChk.rep === '代表' && newChk.disp === '表示対象')) errs.push('新代表の値が不正');
    if (!(oldChk.rep === '重複' && oldChk.disp === '非表示候補')) errs.push('旧代表の値が不正');
    if (chk.some(function(c){ return c.key !== newRep.key; })) errs.push('AYが統一されていない');
    if (pqstBefore !== pqstAfter) errs.push('P/Q/S/Tが変化: 前[' + pqstBefore + '] 後[' + pqstAfter + ']');
    var afterVals = chk.map(function(c){ return 'AX' + c.row + '=' + c.rep + '/AY' + c.row + '=…' + c.key.slice(-16) + '/BC' + c.row + '=' + c.disp; }).join(' , ');
    if (errs.length){
      logW([[t.p.gid, t.p.name, oldRep.row, newRep.row, 'AX/AY/BC', beforeVals, afterVals, 'NG: ' + errs.join(' / '), '未確認', 'NG']]);
      throw new Error('[停止] ' + t.p.gid + ' の適用検証NG: ' + errs.join(' / ') + '。以降のグループは未変更。バックアップ=' + backupName);
    }
    t.logRowIdx = lr;   // 02影響を後で書き足すための行
    logW([[t.p.gid, t.p.name, oldRep.row, newRep.row, 'AX/AY/BC', beforeVals, afterVals, 'OK(代表1行/表示対象1行/AY統一/PQST不変)', '(集計中)', 'OK']]);
  });

  // ---- ⑦02本日/02翌日への影響確認（旧代表が消え・新代表が予測どおりか） ----
  SpreadsheetApp.flush();
  var todayAfter = dupApplyListKeys_(ss, SHEET_TODAY);
  var nextAfter  = dupApplyListKeys_(ss, SHEET_NEXT);
  var impactErrs = [];
  pending.forEach(function(t){
    var oldK = t.oldRep.key, newK = t.newRep.key;
    var pred = dupPrevWouldShow_(t.newRep, today, true);
    var oldGone = !todayAfter[oldK] && !nextAfter[oldK];
    var newToday = !!todayAfter[newK], newNext = !!nextAfter[newK];
    var line = '旧' + (oldGone ? '消えた' : '⚠まだ表示') + ' / 新: 本日=' + (newToday ? '出た' : '出ない') + '(予測' + (pred.today ? '出る' : '出ない') + ') 翌日=' + (newNext ? '出た' : '出ない') + '(予測' + (pred.next ? '出る' : '出ない') + ')';
    if (!oldGone) impactErrs.push(t.p.gid + ': 旧代表がまだ02に表示');
    if (pred.today !== newToday) impactErrs.push(t.p.gid + ': 新代表の本日表示が予測と不一致');
    out.getRange(t.logRowIdx, 9).setValue(line);
  });
  var cnt = function(set){ return Object.keys(set).length; };
  logW([['02集計', '本日 ' + cnt(todayBefore) + '行→' + cnt(todayAfter) + '行 / 翌日 ' + cnt(nextBefore) + '行→' + cnt(nextAfter) + '行',
    '原美由紀確認', (todayAfter['原 美由紀｜2026/04/23｜京都府京都市南区東九条中札辻町51-11｜IW-20260423-012'] ? '行176のキーが02本日に表示' : '⚠行176キー不在') +
    (todayAfter['原 美由紀｜2026/04/23｜京都府京都市南区東九条中札辻町51-11｜IW-20260423-003'] ? '/⚠行175キーがまだ表示' : '/行175キーは消えた')]]);

  // ---- ⑧03(B5/Z/AA)・06・11の無傷確認 ----
  var b5After = sh3 ? sh3.getRange('B5').getDisplayValue() : '';
  var zAfter  = sh3 ? JSON.stringify(sh3.getRange('Z2:AA135').getDisplayValues()) : '';
  var b5DvAfter = sh3 ? (sh3.getRange('B5').getDataValidation() != null) : false;
  var log6After = sh6 ? sh6.getLastRow() : -1;
  var kpiAfter = sh11 ? JSON.stringify(sh11.getRange('A1:C3').getDisplayValues()) : '';
  var guardErrs = [];
  if (b5Before !== b5After) guardErrs.push('03のB5が変化(' + b5Before + '→' + b5After + ')');
  if (zBefore !== zAfter) guardErrs.push('03のZ/AA候補リストが変化');
  if (b5DvBefore !== b5DvAfter) guardErrs.push('03のB5入力規則が変化');
  if (log6Before !== log6After) guardErrs.push('06ログの行数が変化(' + log6Before + '→' + log6After + ')');
  if (kpiBefore !== kpiAfter) guardErrs.push('11KPIの表示が変化');
  logW([['03/06/11確認', guardErrs.length ? 'NG: ' + guardErrs.join(' / ') : 'OK(B5不変・Z/AA不変・入力規則あり・06行数不変・11表示不変)']]);

  if (impactErrs.length || guardErrs.length){
    throw new Error('[停止] 適用は完了したが事後検証NG: ' + impactErrs.concat(guardErrs).join(' / ') + '。バックアップ=' + backupName + ' / ログ=' + logName);
  }
  logW([['総合判定', 'OK: ' + pending.length + '件適用(スキップ' + applied.length + '件)・AX/AY/BC以外不変更・P/Q/S/T不変・02入替確認済み']]);
  ss.toast(pending.length + '件適用完了(スキップ' + applied.length + ')。ログ=' + logName, 'Aランク補修 完了', 8);
  return logName;
}
