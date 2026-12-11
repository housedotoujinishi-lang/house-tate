/* ============================================================
 * contact_label_20260707.js — 連絡先表示名 新ルール（2026-07-07・プレビュー専用）
 *
 * 新表示名: 【媒体1文字】顧客名｜代表エリア｜反響日(M/D)
 *   - エリアは査定対象物件住所(01のF列)から抽出。依頼者住所は使わない
 *   - 住所全文・マンション名・部屋番号は表示名に入れない(連絡先メモに全文)
 * 【重要】既存のgcContactLabel_/gcMediaAbbr_/gcTownName_は変更していない
 *   (gcAutoSyncNewUnregisteredが30分毎に現行フォーマットで稼働中のため、
 *    切替は本更新の承認とセットで別途行う)。
 * runContactLabelPreview_20260707 = 12例の自己テスト+01全顧客の新旧表示名一覧(読み取りのみ)
 * ========================================================== */

/** 媒体→1文字略称 */
function leMediaAbbr2_(media){
  var m = String(media == null ? '' : media);
  if (m.indexOf('イエイ') >= 0) return 'ジ';
  if (m.indexOf('イエ') >= 0) return 'イ';
  if (m.indexOf('住まい') >= 0 || m.indexOf('すまい') >= 0 || m.indexOf('ステップ') >= 0) return 'す';
  if (m.indexOf('クラベル') >= 0 || /SRE/i.test(m)) return 'ク';
  if (m.indexOf('電話') >= 0) return '電';
  if (m.indexOf('来店') >= 0) return '来';
  if (m.indexOf('紹介') >= 0) return '紹';
  if (m.indexOf('手動') >= 0) return '手';
  return '他';
}

/** 代表エリア辞書(営業エリア: 京都市南区/西京区/右京区/伏見区ほか)。長い順に前方一致 */
var LE_AREA_DICT = [
  // 南区
  '吉祥院', '西九条', '東九条', '上鳥羽', '唐橋', '久世', '東寺', '八条', '四ツ塚', '西寺',
  // 西京区
  '下津林', '大原野', '御陵', '樫原', '松室', '松尾', '牛ケ瀬', '牛ヶ瀬', '上桂', '山田', '川島', '大枝', '嵐山',
  '桂上野', '桂浅原', '桂稲荷山', '桂乾', '桂徳大寺', '桂',   // 桂の複合地名は長い順一致で先に判定される
  // 右京区
  '西京極', '宇多野', '山ノ内', '嵯峨野', '嵯峨', '太秦', '梅津', '西院', '常盤', '花園', '鳴滝', '御室', '龍安寺', '谷口', '京北', '梅ケ畑', '梅ヶ畑', '山越',
  // 伏見区ほか
  '羽束師', '下鳥羽', '横大路', '久我', '深草', '醍醐', '桃山', '向島', '竹田', '中島', '淀',
  // 北部ほか
  '上賀茂', '下鴨', '西賀茂', '岩倉', '修学院', '一乗寺', '山科', '太閤'
].sort(function(a, b){ return b.length - a.length; });

/**
 * 査定対象物件住所→代表エリア名。
 *   ①都道府県/市/区・郡を除去 ②辞書の前方一致(長い順) ③辞書外は数字/空白の手前まで(最大5文字・末尾の町は落とす)
 *   返り値: { area, byDict }
 */
function leAreaName_(address){
  var a = String(address == null ? '' : address).trim();
  if (!a) return { area: '', byDict: false };
  a = a.replace(/^.{2,3}?[都道府県]/, '');
  a = a.replace(/^.{1,6}?市/, '');
  a = a.replace(/^.{1,4}?[区郡]/, '');
  a = a.replace(/^[\s　]+/, '');
  for (var i = 0; i < LE_AREA_DICT.length; i++){
    if (a.indexOf(LE_AREA_DICT[i]) === 0) return { area: LE_AREA_DICT[i], byDict: true };
  }
  // フォールバック: 数字・空白の手前まで→末尾の「町」を除去→最大5文字
  var head = (a.match(/^[^0-9０-９\s　]+/) || [''])[0];
  head = head.replace(/町$/, '');
  if (head.length > 5) head = head.slice(0, 5);
  return { area: head, byDict: false };
}

/** 新表示名: 【媒体1文字】顧客名｜代表エリア｜M/D */
function leContactLabel2_(f){
  var area = leAreaName_(f.address).area || '所在地不明';
  var label = '【' + leMediaAbbr2_(f.media) + '】' + gcDisplayCustomerName_(f) + '｜' + area;
  var md = gcReceiveDateMd_(f.receiveDate);
  return md ? (label + '｜' + md) : label;
}

/** 12例の自己テスト+01全顧客の新旧表示名プレビュー(読み取りのみ・連絡先未更新) */
function runContactLabelPreview_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var outName = '99_連絡先表示名プレビュー_' + stamp;
  if (ss.getSheetByName(outName)) throw new Error('[中止] 同名シートあり: ' + outName);

  // ---- 自己テスト(ボス指定の12例) ----
  var tests = [
    ['京都府京都市右京区嵯峨大覚寺門前堂ノ前町24-4', '嵯峨'],
    ['京都府京都市南区吉祥院西ノ庄西浦町74番1号エステムコート京都祥邸 816', '吉祥院'],
    ['京都府京都市西京区山田北山田町18-8', '山田'],
    ['京都府京都市南区唐橋堂ノ前町27-9', '唐橋'],
    ['京都府京都市南区久世大薮町177-1', '久世'],
    ['京都府京都市南区西九条南田町38-14', '西九条'],
    ['京都府京都市南区東九条明田町48-2', '東九条'],
    ['京都府京都市南区上鳥羽大物町61-8', '上鳥羽'],
    ['京都府京都市南区吉祥院西ノ庄東屋敷町55-5', '吉祥院'],
    ['京都府京都市西京区下津林前泓町98-1', '下津林'],
    ['京都府京都市西京区川島莚田町40-7', '川島'],
    ['京都府京都市西京区嵐山薬師下町39-21', '嵐山']
  ];
  var testRows = [['住所(査定対象)', '期待', '抽出結果', '辞書', '判定']];
  var pass = 0;
  tests.forEach(function(t){
    var r = leAreaName_(t[0]);
    var ok = r.area === t[1];
    if (ok) pass++;
    testRows.push([t[0], t[1], r.area, r.byDict ? '辞書' : 'フォールバック', ok ? 'PASS' : '**FAIL**']);
  });

  // ---- 01全顧客の新旧表示名 ----
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var d1 = sh1.getRange(2, 1, sh1.getLastRow() - 1, 32).getDisplayValues();
  var rows = [], fallbackCnt = 0, total = 0;
  d1.forEach(function(r, i){
    var name = String(r[COL.customerName - 1]).trim();
    if (!name) return;
    total++;
    var f = { name: name, media: r[COL.media - 1], address: String(r[COL.address - 1]).trim(), receiveDate: r[COL.receiveDate - 1], email: r[COL.email - 1], phone: r[COL.phone - 1] };
    var ar = leAreaName_(f.address);
    var oldLabel = '', newLabel = '';
    try { oldLabel = gcContactLabel_(f); } catch (e0){ oldLabel = '(生成エラー)'; }
    try { newLabel = leContactLabel2_(f); } catch (e1){ newLabel = '(生成エラー)'; }
    if (!ar.byDict && ar.area) fallbackCnt++;
    rows.push([i + 2, name, String(r[COL.media - 1]).trim(), f.address.slice(0, 40), ar.area || '(住所なし)', ar.byDict ? '辞書' : (ar.area ? '⚠フォールバック(辞書追加候補)' : '-'), newLabel, oldLabel]);
  });

  var out = ss.insertSheet(outName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['連絡先表示名 新ルールプレビュー(読み取りのみ・連絡先/gc関数は未変更)', '生成: ' + stamp]]);
  w([['新ルール', '【媒体1文字】顧客名｜代表エリア(査定対象物件住所から・依頼者住所不使用)｜反響日M/D。住所全文/マンション名/部屋番号はメモへ']]);
  w([['自己テスト', pass + '/12 PASS', '01対象', total + '件(エリア辞書外=' + fallbackCnt + '件)']]);
  w([['']]);
  w(testRows);
  w([['']]);
  w([['― 01全顧客の新旧表示名 ―']]);
  w([['01行', '顧客名', '媒体', '査定対象物件住所', '代表エリア', '抽出方法', '新表示名', '旧表示名(現行)']]);
  if (rows.length) w(rows);
  try { out.setFrozenRows(3); out.setColumnWidth(4, 240); out.setColumnWidth(7, 260); out.setColumnWidth(8, 260); } catch (e) {}
  ss.toast('表示名プレビュー完了: 自己テスト' + pass + '/12・対象' + total + '件(辞書外' + fallbackCnt + ')', '表示名プレビュー', 8);
  return { sheet: outName, pass: pass, total: total, fallback: fallbackCnt };
}
