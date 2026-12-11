/**
 * remote_readonly_20260712.js
 *
 * clasp run 用の読み取り専用ブリッジ。
 * Claude Code から `clasp run` で呼び出し、ライブの「売り反響・追客対応」
 * スプレッドシートの内容を確認するための公開関数のみを提供する。
 *
 * 制約（厳守）:
 *  - 読み取り専用。setValue / setValues / appendRow / insert / delete / sort /
 *    clear 等の書き込み・破壊系 API は一切使用しない。
 *  - 公開関数（関数名の末尾にアンダースコアを付けない）＝ clasp run から呼べる。
 *  - 既存の本番ロジック（着信拒否・本日3分割・初回架電判定 等）には触れない。
 */

var REMOTE_SS_ID_20260712 = '1QViYETaeMldtVWSKTqctnHVsrPv1noguiSF2B7DHcRY';

/**
 * スプレッドシートの基本情報を返す（読み取りのみ）。
 * @return {Object} title / sheetCount / sheetNames / has(主要4シートの存在)
 */
function remoteSpreadsheetInfo20260712() {
  var ss = SpreadsheetApp.openById(REMOTE_SS_ID_20260712);
  var names = ss.getSheets().map(function (s) { return s.getName(); });
  function has(n) { return names.indexOf(n) !== -1; }
  return {
    ok: true,
    spreadsheetIdTail: REMOTE_SS_ID_20260712.slice(-4),
    title: ss.getName(),
    sheetCount: names.length,
    sheetNames: names,
    has: {
      '01_顧客ステータス管理': has('01_顧客ステータス管理'),
      '03_顧客対応画面': has('03_顧客対応画面'),
      '06_対応ログ': has('06_対応ログ'),
      '13_反響テキスト登録': has('13_反響テキスト登録')
    }
  };
}

/**
 * 指定シートの指定 A1 範囲を表示値で返す（読み取りのみ・最大500行）。
 * getDisplayValues を使うため、電話番号の先頭0や書式はシート表示のまま維持される。
 * @param {string} sheetName 例: "03_顧客対応画面"
 * @param {string} a1Range   例: "A14:B20"
 * @return {Object} range / rowCount / colCount / values(2次元配列)
 */
function remoteReadRange20260712(sheetName, a1Range) {
  if (!sheetName || typeof sheetName !== 'string') {
    throw new Error('sheetName が不正です（シート名を文字列で指定してください）。');
  }
  if (!a1Range || typeof a1Range !== 'string') {
    throw new Error('a1Range が不正です（例: "A14:B20"）。');
  }

  var ss = SpreadsheetApp.openById(REMOTE_SS_ID_20260712);
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    throw new Error('シートが見つかりません: ' + sheetName);
  }

  var range;
  try {
    range = sheet.getRange(a1Range);
  } catch (e) {
    throw new Error('範囲指定が不正です: ' + a1Range + ' (' + (e && e.message ? e.message : e) + ')');
  }

  var numRows = range.getNumRows();
  if (numRows > 500) {
    throw new Error('範囲が大きすぎます（' + numRows + '行）。最大500行までにしてください。');
  }

  // 読み取りのみ。表示値なので先頭0・書式はシート表示どおり。
  var values = range.getDisplayValues();
  return {
    ok: true,
    sheetName: sheetName,
    range: range.getA1Notation(),
    rowCount: values.length,
    colCount: values.length ? values[0].length : 0,
    values: values
  };
}
