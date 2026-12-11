/* ============================================================
 * workbook_cell_audit_20260804.js — ブックのセル使用量 読み取り専用監査
 *
 * 【背景】
 *   Googleスプレッドシートの1ブックあたり1,000万セル上限に近づいているため、
 *   何がどれだけ占有しているかを可視化する。
 *
 * 【この関数がやらないこと（禁止API・コード上に一切書かない）】
 *   deleteSheet / insertSheet / deleteRows / deleteColumns / insertRows /
 *   insertColumns / clear / clearContent / setValue(s) / setFormula(s) /
 *   setName / hideSheet / showSheet / DriveApp
 *   → 出力は Logger だけ。シートもファイルも1つも作らない・消さない。
 *
 * 【使い方】
 *   Apps Scriptエディタから auditWorkbookCellUsage_20260804 を実行し、
 *   実行ログ（表示 → ログ）をコピーして持ち出す。
 *   シート数が多いと数十秒かかる。タイムアウトする場合は
 *   auditWorkbookCellUsageQuick_20260804（メタデータのみ・数式走査なし）を使う。
 *
 * ★この監査だけでは何も削除されない。削除は別途、人が判断して手作業で行う。
 * ========================================================== */

var WCA_LIMIT = 10000000;          // 1ブックあたりのセル上限
var WCA_TARGET = 5000000;          // 整理後の目標

/* 絶対保護（削除候補に入れない）シート名。前方一致ではなく完全一致で判定する。 */
var WCA_PROTECTED = [
  '00_操作盤', '01_顧客ステータス管理', '02_今日の営業指示', '02_本日対応リスト',
  '02_翌日対応リスト', '02_初回架電キャンペーン', '02_本日対応_杤岡', '02_本日対応_社長',
  '02_本日対応_フリー', '02_本日処理進捗', '02_SMSメール処理リスト',
  '02_初回架電キャンペーン運用ビュー', '03_顧客対応画面', '04_追客ルートマスタ',
  '05_文章部品マスタ', '06_対応ログ', '06_対応ログ_新着順', '07_マスタ設定',
  '08_AppsScript', '08_対応結果ルール', '09_ルート別メール正本', '10_過去顧客取込サマリ',
  '11_KPIダッシュボード', '11_担当者別行動量', '12_見送り・長期追客ルール',
  '13_反響テキスト登録', '14_イエウール運営連絡'
];
/* 削除はしないが「別ファイルへの退避候補」として扱うシート */
var WCA_EVACUATE = ['99_過去反響原本', '99_バックアップ索引'];

/* A候補（参照が無ければ明らかに不要）と判定する名前の断片 */
var WCA_DISPOSABLE_RE = /(診断|結果|プレビュー|一時|dryrun|dryRun|ダンプ|検証|復元結果|適用前バックアップ|修正前バックアップ|反映前バックアップ|補修前バックアップ|ブランド化前バックアップ|整理前バックアップ)/;
/* 安全案で削除対象にする、さらに限定した断片 */
var WCA_SAFE_RE = /(診断|結果|プレビュー|一時|dryrun|dryRun)/;
/* B候補（別ファイルへ退避してから削除）と判定する名前の断片 */
var WCA_EVAC_RE = /(過去反響原本|対応ログ|バックアップ|backup|メール正本)/i;
/* 正本シートのコピー。中身が顧客データ・対応ログ・メール正本なので必ずBへ倒す。 */
var WCA_MASTER_COPY_RE = /^(01_|03_|06_|09_)/;

/* Apps Scriptのソースは実行中のスクリプトからは読めないため、リポジトリ全体を
 *   getSheetByName('...') で機械抽出した「コードが存在を前提に読みに行くシート名」を
 *   ここに持つ（2026-08-04 時点。抽出元＝ローカルの91ファイル）。
 *   ★insertSheet で「作る」だけの名前は含めない。作る側は古い実体を必要としないため。
 *   このリストに一致したシートは、数式参照が無くても削除候補から外す。 */
var WCA_CODE_READ_SHEETS = [
  '99_Gmail自動取込実行ログ_一時',            // yeul_audit_20260707.js
  '99_バックアップ索引',                      // sheet_tidy_20260707.js
  '99_取込分売却理由補正_一時',                // コード.js
  '99_抽出改善V2結果_一時',                   // list_filter_v2.js
  '99_不要シート整理結果_20260707_0032',      // tidy_ledger_fix_20260707.js
  '99_連絡先ふりがな未反映診断_20260707_0251'  // furigana_preview_20260707.js
];

/** シート名を数式内で表記しうる形に展開する（'付き・空白や記号を含む場合に備える）。 */
function wcaNameVariants_(name){
  var q = "'" + String(name).replace(/'/g, "''") + "'";
  return [name, q, q + '!', name + '!'];
}

/** 1シートぶんのメタデータを集める（読み取りのみ）。 */
function wcaSheetInfo_(sh, deep){
  // ★重いAPI（getDataRange/getCharts/getProtections）は deep のときだけ呼ぶ。
  //   2026-08-04: これらを deep 判定より前に呼んでいたため、Quick版でも
  //   1シートあたり7回の往復が発生し271シートで6分を超えていた。
  var maxR = sh.getMaxRows(), maxC = sh.getMaxColumns();
  var lastR = sh.getLastRow(), lastC = sh.getLastColumn();
  var info = {
    id: sh.getSheetId(), name: sh.getName(), hidden: sh.isSheetHidden(),
    maxRows: maxR, maxCols: maxC, allocated: maxR * maxC,
    lastRow: lastR, lastCol: lastC, used: lastR * lastC,
    wasteRows: Math.max(0, maxR - lastR), wasteCols: Math.max(0, maxC - lastC),
    shrinkable: (maxR * maxC) - (Math.max(lastR, 1) * Math.max(lastC, 1)),
    formulas: 0, hasValidation: false, hasProtection: false,
    hasChart: false, hasMerge: false, namedRefs: 0
  };
  if (!deep) return info;                       // ← 軽量パス。ここで打ち切る
  try { info.hasChart = sh.getCharts().length > 0; } catch (e) {}
  try { info.hasProtection = sh.getProtections(SpreadsheetApp.ProtectionType.RANGE).length > 0
    || sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length > 0; } catch (e) {}
  if (lastR === 0 || lastC === 0) return info;
  var rng = sh.getDataRange();
  try {
    info.hasMerge = rng.getMergedRanges().length > 0;
  } catch (e) {}
  try {
    var fs = rng.getFormulas(), n = 0;
    for (var i = 0; i < fs.length; i++)
      for (var j = 0; j < fs[i].length; j++) if (fs[i][j]) n++;
    info.formulas = n;
  } catch (e) {}
  try {
    var dv = rng.getDataValidations();
    outer: for (var a = 0; a < dv.length; a++)
      for (var b = 0; b < dv[a].length; b++) if (dv[a][b]){ info.hasValidation = true; break outer; }
  } catch (e) {}
  return info;
}

/** 入力規則・グラフ・条件付き書式が参照している「他シート名」を集める。
 *   数式文字列に出てこない参照（プルダウンの範囲・グラフの系列・書式のカスタム数式）を拾う。 */
function wcaNonFormulaRefs_(sh){
  var out = [];
  var add = function(rg){
    try { var n = rg.getSheet().getName(); if (n !== sh.getName()) out.push(n); } catch (e) {}
  };
  // ① データ入力規則（リスト範囲）
  try {
    if (sh.getLastRow() > 0 && sh.getLastColumn() > 0){
      var dv = sh.getDataRange().getDataValidations();
      for (var i = 0; i < dv.length; i++){
        for (var j = 0; j < dv[i].length; j++){
          var r = dv[i][j];
          if (!r) continue;
          var cv;
          try { cv = r.getCriteriaValues(); } catch (e) { continue; }
          for (var k = 0; k < cv.length; k++){
            if (cv[k] && typeof cv[k].getSheet === 'function') add(cv[k]);
            else if (typeof cv[k] === 'string') out.push(cv[k]);   // カスタム数式
          }
        }
      }
    }
  } catch (e) {}
  // ② グラフの元データ範囲
  try {
    sh.getCharts().forEach(function(c){ (c.getRanges() || []).forEach(add); });
  } catch (e) {}
  // ③ 条件付き書式（適用範囲とカスタム数式）
  try {
    (sh.getConditionalFormatRules() || []).forEach(function(rule){
      (rule.getRanges() || []).forEach(add);
      var bc = rule.getBooleanCondition && rule.getBooleanCondition();
      if (bc){
        var v = bc.getCriteriaValues() || [];
        for (var m = 0; m < v.length; m++) if (typeof v[m] === 'string') out.push(v[m]);
      }
    });
  } catch (e) {}
  return out;
}

/** 全シートの数式・入力規則・グラフ・条件付き書式・名前付き範囲を1回だけ読み、
 *   シート名ごとの被参照件数を数える。 */
function wcaBuildRefIndex_(ss, sheets){
  var refs = {};
  sheets.forEach(function(s){ refs[s.getName()] = 0; });
  var names = Object.keys(refs);
  // ① 数式からの参照
  sheets.forEach(function(sh){
    if (sh.getLastRow() === 0 || sh.getLastColumn() === 0) return;
    var fs;
    try { fs = sh.getDataRange().getFormulas(); } catch (e) { return; }
    var blob = '';
    for (var i = 0; i < fs.length; i++){
      var row = fs[i];
      for (var j = 0; j < row.length; j++) if (row[j]) blob += row[j] + '\n';
    }
    if (!blob) return;
    names.forEach(function(n){
      if (n === sh.getName()) return;                       // 自分自身は数えない
      var v = wcaNameVariants_(n);
      for (var k = 0; k < v.length; k++){
        if (blob.indexOf(v[k]) >= 0){ refs[n]++; return; }
      }
    });
  });
  // ② 入力規則・グラフ・条件付き書式からの参照（数式文字列に現れないもの）
  sheets.forEach(function(sh){
    var hits = wcaNonFormulaRefs_(sh);
    if (!hits.length) return;
    var blob = hits.join('\n');
    names.forEach(function(n){
      if (n === sh.getName()) return;
      if (hits.indexOf(n) >= 0){ refs[n]++; return; }          // 範囲オブジェクト由来
      var v = wcaNameVariants_(n);
      for (var k = 0; k < v.length; k++) if (blob.indexOf(v[k]) >= 0){ refs[n]++; return; }
    });
  });
  // ③ 名前付き範囲からの参照
  try {
    ss.getNamedRanges().forEach(function(nr){
      var sn = nr.getRange().getSheet().getName();
      if (refs[sn] !== undefined) refs[sn]++;
    });
  } catch (e) {}
  return refs;
}

/** 名前付き範囲が張られているシート名の集合（per-sheet の namedRefs 用）。 */
function wcaNamedRangeCounts_(ss){
  var m = {};
  try {
    ss.getNamedRanges().forEach(function(nr){
      var n = nr.getRange().getSheet().getName();
      m[n] = (m[n] || 0) + 1;
    });
  } catch (e) {}
  return m;
}

/** 削除候補の分類（A/B/C）。参照があるものは必ず「参照あり」に落とす。 */
function wcaClassify_(info, refCount){
  if (WCA_PROTECTED.indexOf(info.name) >= 0) return '保護';
  if (WCA_EVACUATE.indexOf(info.name) >= 0)  return 'B(退避)';
  if (refCount > 0) return '参照あり';
  // Apps Scriptが getSheetByName で読みに行くシートも削除候補から外す
  if (WCA_CODE_READ_SHEETS.indexOf(info.name) >= 0) return '参照あり(コード)';
  // ★正本シートのコピー（01/03/06/09 で始まるバックアップ）は、名前に「診断」等が
  //   含まれていても A には落とさない。中身が顧客データ・メール正本のため、
  //   必ず別ファイルへ退避してから削除する B とする（安全側へ倒す）。
  if (WCA_MASTER_COPY_RE.test(info.name)) return 'B(退避)';
  if (WCA_DISPOSABLE_RE.test(info.name)) return 'A';
  if (WCA_EVAC_RE.test(info.name)) return 'B(退避)';
  return 'C(要確認)';
}

/** 数値を3桁区切りにする（Loggerを読みやすくするためだけの整形）。 */
function wcaFmt_(n){
  var s = String(Math.round(n)), out = '', c = 0;
  for (var i = s.length - 1; i >= 0; i--){ out = s[i] + out; if (++c % 3 === 0 && i > 0) out = ',' + out; }
  return out;
}

/**
 * ブック全体のセル使用量を監査する（読み取り専用・Logger出力のみ）。
 * @param {boolean} deep 数式・入力規則・結合まで数えるか（既定true）
 * @return {Object} 集計結果（テストから参照できるよう戻り値も返す）
 */
function auditWorkbookCellUsage_20260804(deep){
  if (deep === undefined) deep = true;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheets = ss.getSheets();
  var refs = deep ? wcaBuildRefIndex_(ss, sheets) : {};
  var nrMap = deep ? wcaNamedRangeCounts_(ss) : {};   // 名前付き範囲もdeepのときだけ

  var rows = sheets.map(function(sh){
    var info = wcaSheetInfo_(sh, deep);
    info.refCount = refs[info.name] === undefined ? -1 : refs[info.name];
    info.namedRefs = nrMap[info.name] || 0;
    info.codeRead = WCA_CODE_READ_SHEETS.indexOf(info.name) >= 0;
    info.klass = wcaClassify_(info, info.refCount > 0 ? info.refCount : 0);
    return info;
  });

  var sum = function(f){ var t = 0; rows.forEach(function(r){ t += f(r) || 0; }); return t; };
  var total = sum(function(r){ return r.allocated; });
  var res = {
    sheets: rows.length,
    visible: rows.filter(function(r){ return !r.hidden; }).length,
    hidden: rows.filter(function(r){ return r.hidden; }).length,
    totalCells: total,
    remaining: WCA_LIMIT - total,
    visibleCells: sum(function(r){ return r.hidden ? 0 : r.allocated; }),
    hiddenCells: sum(function(r){ return r.hidden ? r.allocated : 0; }),
    cells99: sum(function(r){ return r.name.indexOf('99_') === 0 ? r.allocated : 0; }),
    cellsA: sum(function(r){ return r.klass === 'A' ? r.allocated : 0; }),
    cellsB: sum(function(r){ return r.klass === 'B(退避)' ? r.allocated : 0; }),
    cellsC: sum(function(r){ return r.klass === 'C(要確認)' ? r.allocated : 0; }),
    shrinkable: sum(function(r){ return r.shrinkable; }),
    rows: rows
  };
  // 3案のシミュレーション（削除はしない。数の見積りだけ）
  var safe = sum(function(r){ return (r.klass === 'A' && WCA_SAFE_RE.test(r.name)) ? r.allocated : 0; });
  var std  = safe + res.cellsA - safe + res.cellsB;   // 安全案 + 残りのA + Bの退避後削除
  var maxP = std + sum(function(r){
    return (r.klass === 'C(要確認)' ? r.allocated : 0) + (WCA_PROTECTED.indexOf(r.name) >= 0 ? r.shrinkable : 0);
  });
  res.plan = {
    safe: { cut: safe, after: total - safe },
    standard: { cut: std, after: total - std },
    max: { cut: maxP, after: total - maxP },
    target: WCA_TARGET
  };

  /* ---- Logger出力（シートへは書かない） ---- */
  Logger.log('==== ブック セル使用量監査 ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm') + ' ====');
  Logger.log('総シート ' + res.sheets + '（表示 ' + res.visible + ' / 非表示 ' + res.hidden + '）');
  Logger.log('総割当セル ' + wcaFmt_(res.totalCells) + ' / 上限 ' + wcaFmt_(WCA_LIMIT)
    + ' → 残り ' + wcaFmt_(res.remaining) + '（使用率 ' + (res.totalCells / WCA_LIMIT * 100).toFixed(1) + '%）');
  Logger.log('  表示 ' + wcaFmt_(res.visibleCells) + ' / 非表示 ' + wcaFmt_(res.hiddenCells)
    + ' / 99_ ' + wcaFmt_(res.cells99));
  Logger.log('  A ' + wcaFmt_(res.cellsA) + ' / B ' + wcaFmt_(res.cellsB) + ' / C ' + wcaFmt_(res.cellsC)
    + ' / 行列縮小で減らせる分 ' + wcaFmt_(res.shrinkable));
  Logger.log('【案】安全 -' + wcaFmt_(res.plan.safe.cut) + ' → ' + wcaFmt_(res.plan.safe.after)
    + ' / 標準 -' + wcaFmt_(res.plan.standard.cut) + ' → ' + wcaFmt_(res.plan.standard.after)
    + ' / 最大 -' + wcaFmt_(res.plan.max.cut) + ' → ' + wcaFmt_(res.plan.max.after)
    + '（目標 ' + wcaFmt_(WCA_TARGET) + '）');

  Logger.log('---- セル数 上位20 ----');
  rows.slice().sort(function(a, b){ return b.allocated - a.allocated; }).slice(0, 20)
    .forEach(function(r, i){
      Logger.log((i + 1) + '. ' + r.name + ' | ' + r.maxRows + '×' + r.maxCols + '=' + wcaFmt_(r.allocated)
        + ' | 使用 ' + r.lastRow + '×' + r.lastCol + ' | 縮小可 ' + wcaFmt_(r.shrinkable)
        + ' | ' + (r.hidden ? '非表示' : '表示') + ' | 参照 ' + r.refCount + ' | ' + r.klass);
    });

  ['A', 'B(退避)', 'C(要確認)', '参照あり', '参照あり(コード)'].forEach(function(k){
    var g = rows.filter(function(r){ return r.klass === k; });
    Logger.log('---- ' + k + ' : ' + g.length + 'シート / ' + wcaFmt_(g.reduce(function(s, r){ return s + r.allocated; }, 0)) + 'セル ----');
    g.sort(function(a, b){ return b.allocated - a.allocated; }).forEach(function(r){
      Logger.log('  ' + r.name + ' | ' + wcaFmt_(r.allocated) + ' | 参照 ' + r.refCount
        + (r.hasChart ? ' | グラフ' : '') + (r.hasProtection ? ' | 保護' : '')
        + (r.hasValidation ? ' | 入力規則' : '') + (r.formulas ? ' | 数式' + r.formulas : '')
        + (r.namedRefs ? ' | 名前付き範囲' + r.namedRefs : '') + (r.codeRead ? ' | コードが読む' : ''));
    });
  });

  Logger.log('---- 参照されている 99_ シート（削除候補から除外） ----');
  rows.filter(function(r){ return r.name.indexOf('99_') === 0 && (r.refCount > 0 || r.codeRead); })
    .forEach(function(r){ Logger.log('  ' + r.name + ' | 数式等の参照 ' + r.refCount
      + (r.codeRead ? ' | Apps Scriptが getSheetByName で読む' : '') + ' | ' + wcaFmt_(r.allocated)); });
  Logger.log('  ※Apps Scriptのソースは実行中に読めないため、コード側の参照は'
    + 'ローカルで getSheetByName を機械抽出した WCA_CODE_READ_SHEETS で補っている。');

  Logger.log('---- 別ファイルへの退避候補（削除しない） ----');
  WCA_EVACUATE.forEach(function(n){
    var r = rows.filter(function(x){ return x.name === n; })[0];
    Logger.log('  ' + n + (r ? ' | ' + wcaFmt_(r.allocated) + ' | 参照 ' + r.refCount : ' | 見つかりません'));
  });
  Logger.log('==== 監査ここまで（シートは1つも変更していません） ====');
  return res;
}

/** メタデータだけを見る軽量版（数式・入力規則・グラフ・保護・名前付き範囲は見ない）。
 *   ★2026-08-04: 通常版の呼び出しをやめ、独立した集計に変更した。
 *     1シートあたりのAPI往復は 7回 → 7回中の重い3種を除いた分だけになる。
 *     それでも 271シートで足りない場合は auditWorkbookCellUsageUltraQuick_20260804 を使う。 */
function auditWorkbookCellUsageQuick_20260804(){
  var sheets = SpreadsheetApp.getActiveSpreadsheet().getSheets();
  var rows = sheets.map(function(sh){ return wcaSheetInfo_(sh, false); });
  var sum = function(f){ var t = 0; rows.forEach(function(r){ t += f(r) || 0; }); return t; };
  var total = sum(function(r){ return r.allocated; });
  Logger.log('[WCA-Q] シート ' + rows.length + ' / 総割当 ' + wcaFmt_(total)
    + ' / 残り ' + wcaFmt_(WCA_LIMIT - total)
    + ' / 縮小可 ' + wcaFmt_(sum(function(r){ return r.shrinkable; })));
  Logger.log('[WCA-Q] ※参照関係は見ていないため、削除判断には使わないこと。');
  rows.slice().sort(function(a, b){ return b.allocated - a.allocated; }).slice(0, 30)
    .forEach(function(r, i){
      Logger.log('  ' + (i + 1) + '. ' + r.name + ' | ' + r.maxRows + '×' + r.maxCols
        + '=' + wcaFmt_(r.allocated) + ' | 使用 ' + r.lastRow + '×' + r.lastCol
        + ' | ' + (r.hidden ? '非表示' : '表示'));
    });
  return { sheets: rows.length, totalCells: total, remaining: WCA_LIMIT - total, rows: rows };
}

/* ============================================================
 * 超軽量版（メタデータのみ・O(シート数)）
 *   使うAPIは1シートあたり5つだけ:
 *     getName / getSheetId / isSheetHidden / getMaxRows / getMaxColumns
 *   セル内容・数式・入力規則・条件付き書式・グラフ・保護範囲・結合・
 *   名前付き範囲・getDataRange・getLastRow/Column は一切呼ばない。
 *   ★参照関係を見ないため、ここでの分類は「参考候補」であって削除可否ではない。
 * ========================================================== */
/* 名称だけの参考分類（UltraQuick専用。通常版の判定には影響しない） */
var WCA_UQ_A_RE = /(診断|結果|プレビュー|一時|dryrun|dryRun|ダンプ|検証|復元結果)/;
var WCA_UQ_B_RE = /(バックアップ|適用前|修正前|反映前|補修前|ブランド化前|整理前)/;
/* 1シート分の参考分類。B（バックアップ系）を先に見て、安全側へ倒す。 */
function wcaUqClassify_(name){
  if (WCA_PROTECTED.indexOf(name) >= 0) return '保護';
  if (WCA_EVACUATE.indexOf(name) >= 0)  return '保護(退避候補)';
  if (WCA_UQ_B_RE.test(name)) return 'B参考候補';
  if (WCA_UQ_A_RE.test(name)) return 'A参考候補';
  return '—';
}
/** 名前の配列を1行ずつLoggerへ出す。50件ごとに区切りを入れる（巨大な1文字列にしない）。 */
function wcaUqDump_(title, list){
  Logger.log('[WCA-UQ] ' + title + ' : ' + list.length + '件');
  for (var i = 0; i < list.length; i++){
    if (i % 50 === 0) Logger.log('[WCA-UQ] ' + title + ' ' + (i + 1) + '〜'
      + Math.min(i + 50, list.length) + '件目');
    Logger.log('  ' + list[i].name + ' | ' + wcaFmt_(list[i].cells)
      + ' | ' + (list[i].hidden ? '非表示' : '表示'));
  }
}

/**
 * ブックのセル割当だけを数える超軽量監査（読み取り専用・Logger出力のみ）。
 *   計算量は O(シート数)。セル数に比例するループは持たない。
 * @return {Object} 集計結果
 */
function auditWorkbookCellUsageUltraQuick_20260804(){
  var t0 = new Date().getTime();
  Logger.log('[WCA-UQ] START ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss'));
  var sheets = SpreadsheetApp.getActiveSpreadsheet().getSheets();
  var total = sheets.length;
  Logger.log('[WCA-UQ] 対象シート数 ' + total);

  var rows = [], sumAll = 0, visible = 0, hidden = 0, n99 = 0, c99 = 0;
  for (var i = 0; i < total; i++){
    var sh = sheets[i];
    var name = sh.getName();
    var isHidden = sh.isSheetHidden();
    var maxR = sh.getMaxRows(), maxC = sh.getMaxColumns();
    var cells = maxR * maxC;
    rows.push({ id: sh.getSheetId(), name: name, hidden: isHidden,
      maxRows: maxR, maxCols: maxC, cells: cells, klass: wcaUqClassify_(name) });
    sumAll += cells;
    if (isHidden) hidden++; else visible++;
    if (name.indexOf('99_') === 0){ n99++; c99 += cells; }
    if ((i + 1) % 50 === 0) Logger.log('[WCA-UQ] progress ' + (i + 1) + '/' + total);
  }
  if (total % 50 !== 0) Logger.log('[WCA-UQ] progress ' + total + '/' + total);

  var res = {
    sheets: total, visible: visible, hidden: hidden,
    totalCells: sumAll, remaining: WCA_LIMIT - sumAll,
    usageRate: sumAll / WCA_LIMIT * 100,
    sheets99: n99, cells99: c99, cellsOther: sumAll - c99, rows: rows
  };

  Logger.log('[WCA-UQ] SUMMARY');
  Logger.log('  総シート数： ' + res.sheets);
  Logger.log('  表示：       ' + res.visible);
  Logger.log('  非表示：     ' + res.hidden);
  Logger.log('  総割当セル数：' + wcaFmt_(res.totalCells));
  Logger.log('  上限残数：   ' + wcaFmt_(res.remaining) + '（上限 ' + wcaFmt_(WCA_LIMIT) + '）');
  Logger.log('  使用率：     ' + res.usageRate.toFixed(1) + '%');
  Logger.log('  99_シート数：' + res.sheets99);
  Logger.log('  99_セル数：  ' + wcaFmt_(res.cells99));
  Logger.log('  99_以外：    ' + wcaFmt_(res.cellsOther));

  Logger.log('[WCA-UQ] セル数 上位30');
  rows.slice().sort(function(a, b){ return b.cells - a.cells; }).slice(0, 30)
    .forEach(function(r, i){
      Logger.log('  ' + (i + 1) + '. ' + r.name + ' | ' + r.maxRows + '×' + r.maxCols
        + '=' + wcaFmt_(r.cells) + ' | ' + (r.hidden ? '非表示' : '表示') + ' | ' + r.klass);
    });

  var pick = function(k){
    return rows.filter(function(r){ return r.klass === k; })
      .sort(function(a, b){ return b.cells - a.cells; });
  };
  var a = pick('A参考候補'), b = pick('B参考候補');
  Logger.log('[WCA-UQ] A参考候補 ' + a.length + '件 / ' + wcaFmt_(a.reduce(function(s, r){ return s + r.cells; }, 0)) + 'セル');
  Logger.log('[WCA-UQ] B参考候補 ' + b.length + '件 / ' + wcaFmt_(b.reduce(function(s, r){ return s + r.cells; }, 0)) + 'セル');
  wcaUqDump_('A参考候補', a);
  wcaUqDump_('B参考候補', b);

  Logger.log('[WCA-UQ] ★参照関係（数式・入力規則・グラフ・条件付き書式・名前付き範囲・'
    + 'Apps Script）は一切確認していない。ここでの分類は「参考候補」であり削除可否ではない。'
    + '削除判断は auditWorkbookCellUsage_20260804 の結果で行うこと。');
  Logger.log('[WCA-UQ] DONE ' + ((new Date().getTime() - t0) / 1000).toFixed(1) + '秒'
    + '（シートは1つも変更していません）');
  return res;
}
