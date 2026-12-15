/**
 * DONET「目標状況管理」の目標・実績CSV → 買いスプレッドシート「売上目標_自動集計」（区分=DONET の行だけ）
 *
 * CSVの形（docs/DONET_GOAL_MONTH_SCRAPE_INSTRUCTIONS.md）:
 *   年月,担当者,項目,区分,目標,実績,達成率,単位,備考
 * 変換ルールは scripts/donet_goal_to_snap.py と同じ:
 *  - 項目に「売上」を含む行だけ使う／区分は「合計」（空欄）だけ受け付ける
 *  - 担当者はフルネームの姓だけ（杤岡　歩→杤岡）。店舗合計 → 店舗全体（店舗の実績は入れない）
 *  - 目標・実績とも空欄の月は入れない。空欄の値は行を作らない
 *  - 単位：万円／千円／円。空欄は扱いが決まるまで取り込まない（エラー）
 *  - 年月が yyyy-mm でない行（2026-計・2026年合計など）は書かず、月の合計との一致確認だけに使う
 * 入れ替え：CSVに含まれる年の、区分=DONET の行だけを削除して書き直す（何回実行しても同じ結果）。
 * 区分=DONET 以外の行（売り/買いの見込み・別シート取込）には触れない。
 */
var DPG_SHEET_ = '売上目標_自動集計';
var DPG_HEADERS_ = ['区分', '種類', '年月', '担当者', '金額（万円）', '件数', '更新日時'];
var DPG_CSV_HEAD_ = ['年月', '担当者', '項目', '区分', '目標', '実績', '達成率', '単位', '備考'];
var DPG_LOG_SHEET_ = '営業ボード_ログ';
var DPG_LOG_HEADERS_ = ['日時', '更新者', '問合せ番号', '顧客ID', '顧客名', '項目', '変更前', '変更後', '入力元'];

/** 売上目標CSVかどうか（1行目の見出しで判定） */
function dpgIsGoalCsv_(rows) {
  if (!rows || !rows.length) return false;
  var h = rows[0].map(function (v) { return String(v || '').replace(/^﻿/, '').trim(); });
  for (var i = 0; i < 6; i++) if (h[i] !== DPG_CSV_HEAD_[i]) return false;
  return true;
}

function dpgNum_(v) {
  v = String(v == null ? '' : v).replace(/[,，\s]/g, '');
  if (v === '') return null;
  var n = Number(v);
  if (!isFinite(n)) throw new Error('数字ではない値があります: ' + v);
  return n;
}

/** CSV（2次元配列）→ { items:[{kind,ym,staff,amt}], years:[], mismatch:[] } */
function dpgConvert_(rows) {
  if (!dpgIsGoalCsv_(rows)) throw new Error('売上目標CSVの見出しが違います（' + DPG_CSV_HEAD_.join(',') + '）');
  var H = {};
  rows[0].forEach(function (h, i) { H[String(h || '').replace(/^﻿/, '').trim()] = i; });
  var col = function (r, name) { return H[name] == null ? '' : String(r[H[name]] == null ? '' : r[H[name]]).trim(); };
  var items = [], sums = {}, totals = {}, years = {}, blankUnit = 0;
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r || !r.join('').trim()) continue;
    if (col(r, '項目').indexOf('売上') < 0) continue;
    var kubun = col(r, '区分');
    if (kubun !== '' && kubun !== '合計') throw new Error(i + 1 + '行目：区分が「' + kubun + '」です（売り/買い別の数字は未対応。読み取り方を確認してください）');
    var unit = col(r, '単位');
    var k = { '万円': 1, '千円': 0.1, '円': 0.0001 }[unit];
    if (unit === '') { blankUnit++; continue; }
    if (k == null) throw new Error(i + 1 + '行目：単位「' + unit + '」が分かりません（万円・千円・円）');
    var name = col(r, '担当者');
    var staff = /^(店舗合計|店舗全体|店舗)$/.test(name) ? '店舗全体' : name.split(/[ 　]+/)[0];
    if (!staff) continue;
    var t = dpgNum_(col(r, '目標')), a = dpgNum_(col(r, '実績'));
    if (t != null) t = Math.round(t * k * 10) / 10;
    if (a != null) a = Math.round(a * k * 10) / 10;
    var ym = col(r, '年月');
    var ymd = ym.match(/^(\d{4})-(\d{2})$/);
    if (!ymd) {
      var y = (ym.match(/^(\d{4})/) || [])[1];
      if (y) years[y] = true;
      totals[staff] = { t: t, a: a };
      continue;
    }
    years[ymd[1]] = true;
    if (t == null && a == null) continue;
    if (t != null) items.push({ kind: '取込目標', ym: ym, staff: staff, amt: t });
    if (a != null && staff !== '店舗全体') items.push({ kind: '取込実績', ym: ym, staff: staff, amt: a });
    var s = sums[staff] || (sums[staff] = { t: 0, a: 0 });
    s.t += t || 0; s.a += a || 0;
  }
  if (blankUnit) throw new Error('単位が空欄の行が ' + blankUnit + ' 行あります。単位（万円・千円・円）の扱いが決まるまで売上目標は取り込みません');
  var mismatch = [];
  Object.keys(totals).forEach(function (st) {
    var s = sums[st] || { t: 0, a: 0 }, tt = totals[st];
    var ok = (tt.t == null || Math.abs(s.t - tt.t) < 0.05) && (st === '店舗全体' || tt.a == null || Math.abs(s.a - tt.a) < 0.05);
    if (!ok) mismatch.push(st);
  });
  return { items: items, years: Object.keys(years).sort(), mismatch: mismatch };
}

/** 売上目標CSVを取り込む（区分=DONET・CSVに含まれる年の行だけ入れ替え）。戻り値は完了メッセージ用 */
function dpgImportGoal_(ss, csvText) {
  var conv = dpgConvert_(dpParseCsv_(csvText));
  if (!conv.years.length) throw new Error('売上目標CSVに年月の行がありません');
  var sh = ss.getSheetByName(DPG_SHEET_);
  if (!sh) {
    sh = ss.insertSheet(DPG_SHEET_, ss.getSheets().length);
    sh.getRange(1, 1, 1, DPG_HEADERS_.length).setValues([DPG_HEADERS_]).setFontWeight('bold').setBackground('#e8eef7');
    sh.setFrozenRows(1);
  }
  var inYears = function (ym) {
    ym = dpgYm_(ym);
    for (var i = 0; i < conv.years.length; i++) if (ym.indexOf(conv.years[i] + '-') === 0) return true;
    return false;
  };
  /* 1) 削除：区分=DONET かつ CSVの年の行（下から。連続する行はまとめて） */
  var last = sh.getLastRow(), del = [];
  if (last >= 2) {
    var vals = sh.getRange(2, 1, last - 1, 3).getValues();
    for (var i = 0; i < vals.length; i++) if (String(vals[i][0]).trim() === 'DONET' && inYears(vals[i][2])) del.push(i + 2);
  }
  if (del.length && sh.getMaxRows() - del.length < 2) sh.insertRowsAfter(sh.getMaxRows(), 1); /* 全行削除にならないように */
  for (var j = del.length - 1; j >= 0;) {
    var end = del[j], start = end;
    while (j - 1 >= 0 && del[j - 1] === start - 1) { j--; start--; }
    sh.deleteRows(start, end - start + 1);
    j--;
  }
  /* 2) 追加：末尾に書く（年月はテキスト） */
  var now = new Date();
  var out = conv.items.map(function (it) { return ['DONET', it.kind, it.ym, it.staff, it.amt, '', now]; });
  if (out.length) {
    var row = Math.max(1, sh.getLastRow()) + 1;
    if (sh.getMaxRows() < row + out.length - 1) sh.insertRowsAfter(sh.getMaxRows(), row + out.length - 1 - sh.getMaxRows());
    sh.getRange(row, 3, out.length, 1).setNumberFormat('@');
    sh.getRange(row, 1, out.length, DPG_HEADERS_.length).setValues(out);
  }
  /* 3) ログ */
  var ls = ss.getSheetByName(DPG_LOG_SHEET_);
  if (!ls) {
    ls = ss.insertSheet(DPG_LOG_SHEET_, ss.getSheets().length);
    ls.getRange(1, 1, 1, DPG_LOG_HEADERS_.length).setValues([DPG_LOG_HEADERS_]).setFontWeight('bold');
    ls.setFrozenRows(1);
  }
  ls.getRange(ls.getLastRow() + 1, 1, 1, DPG_LOG_HEADERS_.length).setValues([[now, 'DONET取込ページ', '', '', '',
    '売上目標_自動集計（区分=DONET・' + conv.years.join('/') + '年）', '削除 ' + del.length + '行',
    '追加 ' + out.length + '行' + (conv.mismatch.length ? ' ／ 年合計がDONETと不一致: ' + conv.mismatch.join('、') : ''), '売上目標CSV']]);
  var res = { 件数: out.length, 削除: del.length };
  if (conv.mismatch.length) res.注意 = '年合計がDONETと不一致: ' + conv.mismatch.join('、');
  return res;
}

function dpgYm_(v) {
  if (v instanceof Date || Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, 'Asia/Tokyo', 'yyyy-MM');
  return String(v == null ? '' : v).trim();
}

/** 完了メッセージに売上目標の結果を足す */
function dpgResult_(res, goalRes, goalErr) {
  if (goalRes) { res['売上目標'] = goalRes.件数 + '件'; if (goalRes.注意) res['売上目標の注意'] = goalRes.注意; }
  else if (goalErr) res['売上目標'] = 'エラー（取り込んでいません）: ' + goalErr;
  return res;
}
