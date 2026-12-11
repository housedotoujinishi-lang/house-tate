/* ============================================================
 * staff_validation_preview.js — 担当者入力規則プレビュー（2026-07-05 新設・読み取り専用）
 *
 * 【目的】01のH列「担当者」プルダウンの実体(07マスタ参照か独立リストか・適用範囲・候補・
 *         リスト外許可)を確定し、「芳村」追加の正しい方式を決める材料を出す。
 *         あわせて07マスタの空き、02/03の担当者系規則、H列実値、
 *         社長対応判定(芳村)への影響の実測を1枚にまとめる。
 *
 * 【読み取り専用】書き込みは新規プレビューシート『99_担当者規則プレビュー_日時』のみ。
 *   01/07/02/03/06/11には一切書き込まない。入力規則・値・書式の変更なし。
 * ========================================================== */

/** 入力規則1件を文字列で説明する（null=規則なし） */
function svpDescribeRule_(rule){
  if (!rule) return { desc: '(規則なし)', sig: 'none' };
  var type = '', vals = '', allow = '';
  try { type = String(rule.getCriteriaType()); } catch (e) { type = '(取得不可)'; }
  try {
    var cv = rule.getCriteriaValues() || [];
    if (type === 'VALUE_IN_RANGE'){
      var rng = cv[0];
      vals = '参照範囲=' + rng.getSheet().getName() + '!' + rng.getA1Notation() +
        ' / 現在の候補=[' + rng.getValues().map(function(r){ return String(r[0] || '').trim(); }).filter(function(v){ return v; }).join('、') + ']';
    } else if (type === 'VALUE_IN_LIST'){
      vals = '独立リスト=[' + (cv[0] || []).join('、') + ']';
    } else {
      vals = 'criteria=' + cv.map(function(v){ return String(v); }).join(' / ').slice(0, 120);
    }
  } catch (e) { vals = '(値取得不可: ' + e.message + ')'; }
  try { allow = rule.getAllowInvalid() ? 'リスト外入力=許可' : 'リスト外入力=不可'; } catch (e) { allow = '(許可判定不可)'; }
  var desc = type + ' / ' + vals + ' / ' + allow;
  return { desc: desc, sig: desc };
}

/** 列の入力規則を行セグメントに圧縮して返す: [{from,to,desc}] */
function svpRuleSegments_(sheet, colA1Letter, fromRow, toRow){
  var n = toRow - fromRow + 1;
  if (n <= 0) return [];
  var dvs = sheet.getRange(colA1Letter + fromRow + ':' + colA1Letter + toRow).getDataValidations();
  var segs = [];
  var cur = null;
  for (var i = 0; i < n; i++){
    var d = svpDescribeRule_(dvs[i][0]);
    if (cur && cur.sig === d.sig){ cur.to = fromRow + i; }
    else { if (cur) segs.push(cur); cur = { from: fromRow + i, to: fromRow + i, sig: d.sig, desc: d.desc }; }
  }
  if (cur) segs.push(cur);
  return segs;
}

/** 担当者入力規則プレビュー（読み取り専用・出力は99_担当者規則プレビュー_日時のみ） */
function previewStaffValidation_20260705(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var sh7 = ss.getSheetByName('07_マスタ設定');
  var shT = ss.getSheetByName(SHEET_TODAY);
  var shN = ss.getSheetByName(SHEET_NEXT);
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  if (!sh1) throw new Error('[中止] 01が見つかりません');

  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var outName = '99_担当者規則プレビュー_' + stamp;
  if (ss.getSheetByName(outName)) throw new Error('[中止] 同名シートが既に存在: ' + outName);

  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var last1 = sh1.getLastRow();

  // ---- 1) 01 H列の規則(行セグメント) ----
  var hHeader = nz(sh1.getRange('H1').getValue());
  var hSegs = svpRuleSegments_(sh1, 'H', 2, last1);

  // ---- 2) 07マスタ G列 ----
  var m7 = { header: '(07なし)', values: [], firstEmptyCell: '(不明)' };
  if (sh7){
    var g = sh7.getRange('G1:G30').getValues().map(function(r){ return nz(r[0]); });
    m7.header = g[0];
    m7.values = g.slice(1).filter(function(v){ return v; });
    var firstEmpty = 0;
    for (var i = 1; i < g.length; i++){ if (g[i] === ''){ firstEmpty = i + 1; break; } }
    m7.firstEmptyCell = firstEmpty ? ('G' + firstEmpty) : '(G30まで空きなし)';
  }

  // ---- 3) 他シートの担当者系規則 ----
  var kSegsToday = shT ? svpRuleSegments_(shT, 'K', 2, Math.max(shT.getLastRow(), 2)) : [];
  var kSegsNext  = shN ? svpRuleSegments_(shN, 'K', 2, Math.max(shN.getLastRow(), 2)) : [];
  var b6Desc = sh3 ? svpDescribeRule_(sh3.getRange('B6').getDataValidation()).desc : '(03なし)';

  // ---- 4) H列の実値分布とリスト外判定 ----
  var hVals = sh1.getRange(2, 8, last1 - 1, 1).getValues().map(function(r){ return nz(r[0]); });
  var dist = {};
  hVals.forEach(function(v){ if (v) dist[v] = (dist[v] || 0) + 1; });
  // 規則候補の集合（先頭セグメントの候補を代表として使用）
  var candSet = {};
  var firstRuleDesc = hSegs.length ? hSegs[0].desc : '(規則なし)';
  var mCand = firstRuleDesc.match(/(?:現在の候補|独立リスト)=\[([^\]]*)\]/);
  if (mCand) mCand[1].split('、').forEach(function(v){ if (v) candSet[v] = 1; });
  var outOfList = Object.keys(dist).filter(function(k){ return mCand && !candSet[k]; });

  // ---- 5) 社長対応の実測（H=芳村の行のCOフラグと02表示） ----
  var headers = sh1.getRange(1, 1, 1, sh1.getLastColumn()).getValues()[0].map(function(h){ return nz(h); });
  var presCol = headers.indexOf('社長対応') + 1;
  var yoshiRows = [];
  var data1 = sh1.getRange(2, 1, last1 - 1, sh1.getLastColumn()).getValues();
  data1.forEach(function(rr, i){
    if (nz(rr[7]) === '芳村'){
      yoshiRows.push({ row: i + 2, name: nz(rr[COL.customerName - 1]), key: nz(rr[COL.customerKey - 1]),
        pres: presCol ? String(rr[presCol - 1]) : '(列なし)', N: nz(rr[COL.currentStatus - 1]), P: rr[COL.nextActionDate - 1], T: nz(rr[COL.actionState - 1]) });
    }
  });
  var listKeys = function(sh){ var set = {}; if (!sh || sh.getLastRow() < 2) return set; sh.getRange(2, 2, sh.getLastRow() - 1, 1).getDisplayValues().forEach(function(r){ var k = nz(r[0]); if (k) set[k] = true; }); return set; };
  var tKeys = listKeys(shT), nKeys = listKeys(shN);

  // ---- 出力 ----
  var out = ss.insertSheet(outName);
  var r = 1;
  var w = function(a){ if (!a.length) return; var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(r, 1, nn.length, wd).setValues(nn); r += nn.length; };
  var fd = function(v){ var d = toDateTime_(v); return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : nz(v); };

  w([['担当者入力規則プレビュー（読み取り専用・01/07/02/03は未変更）', '生成: ' + stamp]]);
  w([['']]);
  w([['― 1) 01 H列「' + hHeader + '」の入力規則（行セグメント別）―']]);
  w([['行範囲', '規則の内容']]);
  hSegs.forEach(function(s){ w([['H' + s.from + ':H' + s.to, s.desc]]); });
  w([['']]);
  w([['― 2) 07_マスタ設定 G列「' + m7.header + '」―']]);
  w([['現在の値', m7.values.join('、'), '芳村の有無', m7.values.indexOf('芳村') >= 0 ? 'あり' : 'なし', '追加するなら', m7.firstEmptyCell]]);
  w([['']]);
  w([['― 3) 他シートの担当者系入力規則 ―']]);
  w([['02本日 K列', kSegsToday.length ? kSegsToday.map(function(s){ return 'K' + s.from + ':K' + s.to + ' ' + s.desc; }).join(' / ') : '(行なし)']]);
  w([['02翌日 K列', kSegsNext.length ? kSegsNext.map(function(s){ return 'K' + s.from + ':K' + s.to + ' ' + s.desc; }).join(' / ') : '(行なし)']]);
  w([['03 B6', b6Desc]]);
  w([['']]);
  w([['― 4) 01 H列の実値 ―']]);
  Object.keys(dist).forEach(function(k){ w([[k, dist[k] + '件', candSet[k] ? '候補内' : (mCand ? 'リスト外' : '判定不可(規則候補未取得)')]]); });
  w([['リスト外の値', outOfList.length ? outOfList.join('、') : '(なし)' ]]);
  w([['']]);
  w([['― 5) 社長対応判定への影響（実測+コード仕様）―']]);
  w([['コード仕様', '02からの除外は「社長対応」チェック列(=' + (presCol ? columnToLetter_(presCol) + '列' : '未設置') + ')のTRUEのみが条件。STAFF_RE(/社長|芳村|ボス/)は診断(diagnosePresidentCustomers)の表示にのみ使用され、H=芳村で自動的にフラグが立つ処理は存在しない']]);
  w([['H=芳村の顧客', yoshiRows.length + '件']]);
  yoshiRows.forEach(function(y){
    w([['行' + y.row, y.name, '社長対応フラグ=' + y.pres, 'N=' + y.N, 'P=' + fd(y.P), 'T=' + y.T,
      '02本日=' + (tKeys[y.key] ? '表示中' : '出ていない'), '02翌日=' + (nKeys[y.key] ? '表示中' : '出ていない')]]);
  });
  try { out.getRange(1, 1, 1, 2).setFontWeight('bold'); } catch (e) {}

  ss.toast('担当者規則プレビュー完了 → ' + outName, '担当者規則', 8);
  return outName;
}
