/* ============================================================
 * workbook_cleanup_phase1_20260804.js — セル上限解消 第一陣整理
 *
 * 【状況】Quick監査の本番実測（2026-08-04）
 *   総シート271 / 総割当 9,984,478セル / 上限まで残り 15,522セル
 *   → 1000行×26列のシートを1枚も新規作成できない。
 *
 * 【この第一陣でやること】
 *   下の WCP1_TARGETS に列挙した「25シートだけ」を、
 *   Drive上にブック全体のコピーを取ってから削除する。
 *   ★このリストに無いシートは、いかなる条件でも削除しない。
 *   ★行削除・列削除は一切しない。シート単位の削除のみ。
 *   ★顧客データ（01/03/06/09 ほか）には1セルも書き込まない。
 *
 * 【2つの関数】
 *   previewWorkbookCleanupPhase1_20260804() … 読み取り専用。何も消さない。
 *   applyWorkbookCleanupPhase1_20260804()   … Driveバックアップ→削除。
 *     実行トークンが完全一致し、候補が25件ちょうどのときだけ動く。
 *
 * ★どちらも自動実行しない。onOpen/onEditからも呼ばない。トリガーも追加しない。
 * ========================================================== */

/* 誤操作防止の実行トークン。apply関数内でこの値と完全一致しなければ削除しない。 */
var WCA_PHASE1_CONFIRM_TOKEN = 'DELETE_PHASE1_AFTER_FULL_DRIVE_BACKUP_20260804';
/* apply関数が「実際に照合する」値。上と1文字でも違えば停止する。 */
var WCP1_TOKEN_INPUT = 'DELETE_PHASE1_AFTER_FULL_DRIVE_BACKUP_20260804';
/* 候補は必ずこの件数。増減していたら停止する。 */
var WCP1_EXPECTED_COUNT = 25;
/* バックアップ名の接頭辞 */
var WCP1_BACKUP_PREFIX = '売り反響・追客対応_第一陣整理前バックアップ_';

/* 第一陣の削除候補（完全一致で判定する。前方一致・部分一致はしない）。 */
var WCP1_TARGETS = [
  '99_反響テキスト登録結果_20260718_1302',
  '99_番号誤り試験_復元結果_20260718_0141',
  '99_番号誤り試験結果_20260718_0124',
  '99_番号誤り試験_復元結果_20260718_0121',
  '99_番号誤り試験結果_20260718_0112',
  '99_番号誤り試験_復元結果_20260718_0108',
  '99_AO_AM_dryrun_20260718_0104',
  '99_番号誤り試験結果_20260718_0056',
  '99_番号誤り試験_復元結果_20260718_0048',
  '99_番号誤り試験結果_20260718_0037',
  '99_AO_AM_dryrun_20260718_0027',
  '99_AO_AM_dryrun_20260718_0023',
  '99_09メール承認済み反映結果_20260713_190149',
  '99_メール旧表現修正結果_20260713_0203',
  '99_メール旧表現修正結果_20260713_0103',
  '99_09メール本文差替結果_20260712_2303',
  '99_メール送信者署名修正結果_20260712_2224',
  '99_本日対応3分割結果_20260712_2033',
  '99_本日対応3分割結果_20260712_1723',
  '99_指示表示名変更結果_20260712_1640',
  '99_架電アクション誤判定診断_20260712_1324',
  '99_架電アクション誤判定サマリ_20260712_1324',
  '99_本日対応3分割結果_20260712_1234',
  '99_通電状況プルダウン_着信拒否追加結果_20260712_1129',
  '99_着信拒否チェックBOX追加結果_20260712_0956'
];

/* 数式を走査する正本シート。271シート全部は見ない（時間と安全のため範囲を限定）。 */
var WCP1_MASTER_SHEETS = [
  '00_操作盤', '01_顧客ステータス管理', '02_今日の営業指示', '02_本日対応リスト',
  '02_翌日対応リスト', '02_初回架電キャンペーン', '02_本日対応_杤岡', '02_本日対応_社長',
  '02_本日対応_フリー', '02_本日処理進捗', '02_SMSメール処理リスト',
  '02_初回架電キャンペーン運用ビュー', '03_顧客対応画面', '04_追客ルートマスタ',
  '05_文章部品マスタ', '06_対応ログ', '06_対応ログ_新着順', '07_マスタ設定',
  '08_対応結果ルール', '09_ルート別メール正本', '10_過去顧客取込サマリ',
  '11_KPIダッシュボード', '11_担当者別行動量', '12_見送り・長期追客ルール',
  '13_反響テキスト登録', '14_イエウール運営連絡'
];

/** 候補名を数式内の表記ゆれ（'囲み・末尾!）まで含めて探せる形にする。 */
function wcp1Variants_(name){
  var q = "'" + String(name).replace(/'/g, "''") + "'";
  return [name, q, q + '!', name + '!'];
}

/** 正本シートの数式・グラフから、候補名がどこに現れるかを集める。
 *   戻り値: { 候補名: ['01_顧客ステータス管理(数式)', ...] } */
function wcp1ScanMasters_(ss){
  var hits = {};
  WCP1_TARGETS.forEach(function(n){ hits[n] = []; });
  WCP1_MASTER_SHEETS.forEach(function(mn){
    var sh = ss.getSheetByName(mn);
    if (!sh) return;
    // ① 数式
    if (sh.getLastRow() > 0 && sh.getLastColumn() > 0){
      var blob = '';
      try {
        var fs = sh.getDataRange().getFormulas();
        for (var i = 0; i < fs.length; i++){
          var row = fs[i];
          for (var j = 0; j < row.length; j++) if (row[j]) blob += row[j] + '\n';
        }
      } catch (e) {}
      if (blob){
        WCP1_TARGETS.forEach(function(n){
          var v = wcp1Variants_(n);
          for (var k = 0; k < v.length; k++){
            if (blob.indexOf(v[k]) >= 0){ hits[n].push(mn + '(数式)'); return; }
          }
        });
      }
    }
    // ② グラフの元データ
    try {
      sh.getCharts().forEach(function(c){
        (c.getRanges() || []).forEach(function(rg){
          var sn;
          try { sn = rg.getSheet().getName(); } catch (e) { return; }
          if (hits[sn]) hits[sn].push(mn + '(グラフ)');
        });
      });
    } catch (e) {}
  });
  return hits;
}

/** 名前付き範囲が張られているシート名 → 件数。 */
function wcp1NamedRanges_(ss){
  var m = {};
  try {
    ss.getNamedRanges().forEach(function(nr){
      var n;
      try { n = nr.getRange().getSheet().getName(); } catch (e) { return; }
      m[n] = (m[n] || 0) + 1;
    });
  } catch (e) {}
  return m;
}

/** コード参照保護リスト（監査ファイル側の定数）。未定義でも動くようにする。 */
function wcp1CodeProtected_(name){
  if (typeof WCA_CODE_READ_SHEETS === 'undefined') return false;
  return WCA_CODE_READ_SHEETS.indexOf(name) >= 0;
}
/** 絶対保護シートか（監査ファイル側の定数。未定義なら正本リストで代替）。 */
function wcp1AbsoluteProtected_(name){
  if (typeof WCA_PROTECTED !== 'undefined' && WCA_PROTECTED.indexOf(name) >= 0) return true;
  if (typeof WCA_EVACUATE !== 'undefined' && WCA_EVACUATE.indexOf(name) >= 0) return true;
  return WCP1_MASTER_SHEETS.indexOf(name) >= 0;
}

/**
 * 1候補ぶんの調査結果を作る（読み取りのみ）。
 * @return {Object} 削除可否(deletable)と理由(reasons)を含む
 */
function wcp1Inspect_(ss, name, masterHits, nrMap){
  var r = { name: name, exists: false, deletable: false, reasons: [] };
  var sh = ss.getSheetByName(name);
  if (!sh){ r.reasons.push('存在しない（既に削除済み）'); return r; }
  r.exists = true;
  r.id = sh.getSheetId();
  r.hidden = sh.isSheetHidden();
  r.maxRows = sh.getMaxRows();
  r.maxCols = sh.getMaxColumns();
  r.allocated = r.maxRows * r.maxCols;
  r.lastRow = sh.getLastRow();
  r.lastCol = sh.getLastColumn();
  r.used = r.lastRow * r.lastCol;
  r.freed = r.allocated;                       // 削除で空くのは割当セル全部
  try {
    r.hasProtection = sh.getProtections(SpreadsheetApp.ProtectionType.RANGE).length > 0
      || sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length > 0;
  } catch (e) { r.hasProtection = false; }
  try { r.hasChart = sh.getCharts().length > 0; } catch (e) { r.hasChart = false; }
  r.namedRefs = nrMap[name] || 0;
  r.masterRefs = (masterHits[name] || []).slice();
  r.codeProtected = wcp1CodeProtected_(name);

  /* ---- 削除可能条件（1つでも欠けたら要確認） ---- */
  if (WCP1_TARGETS.indexOf(name) < 0) r.reasons.push('候補リストに完全一致しない');
  if (name.indexOf('99_') !== 0)      r.reasons.push('99_で始まらない');
  if (!r.hidden)                      r.reasons.push('表示中のシート');
  if (wcp1AbsoluteProtected_(name))   r.reasons.push('絶対保護シート');
  if (r.codeProtected)                r.reasons.push('コード参照保護リストに該当');
  if (r.masterRefs.length)            r.reasons.push('正本から参照: ' + r.masterRefs.join(','));
  if (r.namedRefs > 0)                r.reasons.push('名前付き範囲から参照 ' + r.namedRefs + '件');
  if (r.hasChart)                     r.reasons.push('シート内にグラフがある');
  if (r.hasProtection)                r.reasons.push('保護範囲がある');
  r.deletable = r.reasons.length === 0;
  return r;
}

/** 候補リスト自体の健全性（件数・重複・空文字）を確かめる。 */
function wcp1ValidateTargets_(){
  var errs = [];
  if (WCP1_TARGETS.length !== WCP1_EXPECTED_COUNT)
    errs.push('候補件数が' + WCP1_EXPECTED_COUNT + '件ではない: ' + WCP1_TARGETS.length + '件');
  var seen = {};
  WCP1_TARGETS.forEach(function(n){
    if (!n) errs.push('空の候補名がある');
    if (seen[n]) errs.push('候補名が重複: ' + n);
    seen[n] = true;
    if (String(n).indexOf('99_') !== 0) errs.push('99_で始まらない候補: ' + n);
  });
  return errs;
}

/**
 * 第一陣候補の削除プレビュー（読み取り専用・Logger出力のみ）。
 *   シートもファイルも一切作らない・消さない・書き換えない。
 * @return {Object}
 */
function previewWorkbookCleanupPhase1_20260804(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Logger.log('[WCP1] PREVIEW START ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss'));
  var errs = wcp1ValidateTargets_();
  if (errs.length){ errs.forEach(function(e){ Logger.log('[WCP1] ★候補リスト異常: ' + e); }); }
  Logger.log('[WCP1] 候補 ' + WCP1_TARGETS.length + '件 / 数式走査は正本 '
    + WCP1_MASTER_SHEETS.length + 'シートに限定（271シート全走査はしない）');

  var masterHits = wcp1ScanMasters_(ss);
  var nrMap = wcp1NamedRanges_(ss);
  var rows = WCP1_TARGETS.map(function(n){ return wcp1Inspect_(ss, n, masterHits, nrMap); });

  var exists = rows.filter(function(r){ return r.exists; });
  var del = rows.filter(function(r){ return r.deletable; });
  var hold = exists.filter(function(r){ return !r.deletable; });
  var freed = del.reduce(function(s, r){ return s + r.freed; }, 0);

  Logger.log('[WCP1] ---- 候補ごとの判定 ----');
  rows.forEach(function(r, i){
    if (!r.exists){ Logger.log('  ' + (i + 1) + '. ' + r.name + ' | 存在しない'); return; }
    Logger.log('  ' + (i + 1) + '. ' + r.name + ' | id=' + r.id + ' | '
      + r.maxRows + '×' + r.maxCols + '=' + r.allocated + ' | 使用 ' + r.lastRow + '×' + r.lastCol
      + ' | ' + (r.hidden ? '非表示' : '表示')
      + ' | 保護' + (r.hasProtection ? 'あり' : 'なし')
      + ' | グラフ' + (r.hasChart ? 'あり' : 'なし')
      + ' | 名前付き範囲' + r.namedRefs
      + ' | コード保護' + (r.codeProtected ? 'あり' : 'なし')
      + ' | ' + (r.deletable ? '削除可能' : '要確認: ' + r.reasons.join(' / ')));
  });

  var totalNow = 9984478;   // Quick監査の実測値（参考表示用。ここでは何も読み直さない）
  Logger.log('[WCP1] ---- SUMMARY ----');
  Logger.log('  候補：            ' + WCP1_TARGETS.length + '件');
  Logger.log('  存在：            ' + exists.length + '件');
  Logger.log('  削除可能判定：    ' + del.length + '件');
  Logger.log('  要確認：          ' + hold.length + '件');
  Logger.log('  見込み削減セル数：' + freed);
  Logger.log('  整理後の見込み総セル数（実測9,984,478基準）：' + (totalNow - freed));
  Logger.log('  上限までの見込み余裕：' + (10000000 - (totalNow - freed)));
  Logger.log('[WCP1] ※このプレビューは何も削除していません。');
  return { rows: rows, exists: exists.length, deletable: del.length,
    hold: hold.length, freed: freed, errors: errs };
}

/**
 * 第一陣候補の削除を実行する。
 *   ① 実行トークンと候補件数を検査 → 不一致なら何もしない
 *   ② Drive上にブック全体のコピーを作成 → 失敗したら1枚も削除せず例外
 *   ③ プレビューと同じ安全条件を再判定し、満たす候補だけ deleteSheet
 *   行削除・列削除・セルへの書き込みは一切しない。
 * @return {Object}
 */
function applyWorkbookCleanupPhase1_20260804(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Logger.log('[WCP1] APPLY START ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss'));

  /* ---- ① 事前ゲート ---- */
  if (WCP1_TOKEN_INPUT !== WCA_PHASE1_CONFIRM_TOKEN){
    Logger.log('[WCP1] 中止: 実行トークンが一致しません。1枚も削除していません。');
    return { ok: false, reason: 'TOKEN_MISMATCH', deleted: 0, freed: 0 };
  }
  var errs = wcp1ValidateTargets_();
  if (errs.length){
    errs.forEach(function(e){ Logger.log('[WCP1] 中止: ' + e); });
    Logger.log('[WCP1] 1枚も削除していません。');
    return { ok: false, reason: 'TARGET_LIST_INVALID', errors: errs, deleted: 0, freed: 0 };
  }

  /* ---- ② Driveでブック全体をコピー（失敗したら削除しない） ---- */
  var backup = null;
  try {
    var name = WCP1_BACKUP_PREFIX + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmmss');
    var copy = DriveApp.getFileById(ss.getId()).makeCopy(name);
    backup = { id: copy.getId(), url: copy.getUrl(), name: name };
    Logger.log('[WCP1] バックアップ作成: ' + backup.name);
    Logger.log('[WCP1]   fileId = ' + backup.id);
    Logger.log('[WCP1]   url    = ' + backup.url);
  } catch (e) {
    Logger.log('[WCP1] 中止: Driveバックアップに失敗しました → ' + e);
    Logger.log('[WCP1] シートは1枚も削除していません。');
    throw new Error('Driveバックアップに失敗したため中止しました: ' + e);
  }
  if (!backup || !backup.id){
    Logger.log('[WCP1] 中止: バックアップIDを取得できませんでした。1枚も削除していません。');
    throw new Error('Driveバックアップの確認に失敗したため中止しました');
  }

  /* ---- ③ 安全条件を再判定して削除 ---- */
  var masterHits = wcp1ScanMasters_(ss);
  var nrMap = wcp1NamedRanges_(ss);
  var deleted = 0, freed = 0, skipped = [];
  for (var i = 0; i < WCP1_TARGETS.length; i++){
    var target = WCP1_TARGETS[i];
    // ★対象リストに載っている名前だけを扱う（ここが最後の砦）
    if (WCP1_TARGETS.indexOf(target) < 0) continue;
    var r = wcp1Inspect_(ss, target, masterHits, nrMap);
    if (!r.exists){ skipped.push(target + '（存在しない）'); continue; }
    if (!r.deletable){ skipped.push(target + '（' + r.reasons.join(' / ') + '）'); continue; }
    var sh = ss.getSheetByName(target);
    if (!sh || sh.getName() !== target){ skipped.push(target + '（名前の再確認に失敗）'); continue; }
    ss.deleteSheet(sh);
    deleted++; freed += r.freed;
    Logger.log('[WCP1] 削除 ' + deleted + ': ' + target + ' | id=' + r.id + ' | -' + r.freed + 'セル');
  }

  Logger.log('[WCP1] ---- RESULT ----');
  Logger.log('  削除件数：    ' + deleted + ' / 候補 ' + WCP1_TARGETS.length);
  Logger.log('  削減セル数：  ' + freed);
  Logger.log('  スキップ：    ' + skipped.length + '件');
  skipped.forEach(function(s){ Logger.log('    ' + s); });
  Logger.log('  バックアップ：' + backup.name + ' / ' + backup.url);
  Logger.log('[WCP1] APPLY DONE（行削除・列削除・セル書き込みは行っていません）');
  return { ok: true, deleted: deleted, freed: freed, skipped: skipped, backup: backup };
}
