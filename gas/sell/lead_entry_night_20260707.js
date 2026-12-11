/* ============================================================
 * lead_entry_night_20260707.js — 反響テキスト登録 夜間ビルド（2026-07-07）
 *
 * 1回の実行で:
 *   ①13_反響テキスト登録 画面作成
 *   ②テストケースA/B/Cの解析+必須チェック+重複チェック+01マッピング案
 *     → 99_反響テキスト解析プレビュー_日時
 *   ③99_住所分離設計プレビュー_日時(01ヘッダー実態から設計)
 *   ④99_連絡先ふりがな未反映診断_日時(People API読み取りのみ)
 *   ⑤99_反響テキスト登録設計結果_日時(検証つき)
 * 【書込】13(新画面)+99系新規シートのみ。01/06/連絡先への登録は一切しない。
 * ========================================================== */

var LEN_TEST_A = '管理番号\tCO2607-29264\n反響日時\t2026/07/06 14:15:08\n反響送信日時\t2026/07/06 14:16:45\n物件種別\t一戸建て\n物件住所\t京都府京都市右京区嵯峨大覚寺門前堂ノ前町24-4\n物件にお住まい\tはい\n延べ床面積\t80 m2\n土地面積\t25 m2\n築年\t2017 年\n間取り\t3LK/3LDK\n現在の状況\t居住中\n物件の関係\t物件の名義人本人\n査定の理由\t相続\n売却の希望時期\t1年以内\n氏名\t生田 聡\nフリガナ\tいくた あきら\n電話番号\t09047613249\nメールアドレス\ta-ikuta@miyako-screen.com\nお住まいの住所\t京都府京都市右京区嵯峨大覚寺門前堂ノ前町24-4\n連絡が取れやすい時間帯\t9時～12時\n売却希望価格\t特になし\n売却活動に関する要望\t特にない';

var LEN_TEST_B = '管理番号 CO2606-22305\n反響日時 2026/06/20 15:19:25\n反響送信日時 2026/06/20 15:21:11\n物件種別 マンション一室\n物件住所 京都府京都市南区吉祥院西ノ庄西浦町74番1号エステムコート京都祥邸 816\n物件にお住まい いいえ\n専有面積 25 m2\n築年 2026 年\n間取り 2K/2DK\n現在の状況 賃貸中\n賃料 71,340円\n物件の関係 物件の名義人本人\n査定の理由 離婚\n査定の方法 机上査定\n売却の希望時期 1年以内\n氏名 菅原 隼\nフリガナ スガハラ シュン\n電話番号 08014906899\nメールアドレス sugasuga.1018@gmail.com\n郵便番号 9230983\nお住まいの住所 石川県小松市日末町わ11-2日末宿舎3号棟505号室\n売却希望価格 特になし';

var LEN_TEST_C = '管理番号\nCO2607-99999\n反響日時\n2026/07/07 09:00:00\n物件種別\n一戸建て\n物件住所\n京都府京都市南区久世中久世町1-1\n査定の理由\n相続\n現在の状況\n空き家\n氏名\n試験 太郎\nフリガナ\nシケン タロウ\n電話番号\n090-0000-0000';

function runLeadEntryNightBuild_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var parseName = '99_反響テキスト解析プレビュー_' + stamp;
  var addrName = '99_住所分離設計プレビュー_' + stamp;
  var resName = '99_反響テキスト登録設計結果_' + stamp;
  [parseName, addrName, resName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートあり: ' + n); });
  var errs = [];

  // ---- 事前スナップショット(不変検証用) ----
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var rows01 = sh1.getLastRow(), cols01 = sh1.getLastColumn();
  var sh6 = ss.getSheetByName(SHEET_LOG);
  var rows06 = sh6 ? sh6.getLastRow() : 0;
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  var b5 = sh3 ? sh3.getRange('B5').getDisplayValue() : '';

  // ---- ①13画面 ----
  setupLeadTextEntry_20260707();

  // ---- ②テストA/B/C 解析 ----
  var tests = [['A(戸建・相続・本人=物件住所)', LEN_TEST_A], ['B(マンション・離婚・机上・住所分離)', LEN_TEST_B], ['C(項目名の次行に値)', LEN_TEST_C]];
  var out = ss.insertSheet(parseName);
  var lr = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(lr, 1, nn.length, wd).setValues(nn); lr += nn.length; };
  w([['反響テキスト解析プレビュー(読み取りのみ・登録なし)', '生成: ' + stamp]]);
  var badPhone = 0, testSummary = [];
  tests.forEach(function(t){
    var p = leParse_(t[1]);
    var req = leRequiredCheck_(p.fields, '住まいステップ', '杤岡');
    var map = leMapping01_(ss, p.fields, '住まいステップ', '杤岡');
    p.fields['完全キー'] = map.AF;
    var dups = leDupCheck_(ss, p.fields);
    if (map.phone && !/^0\d{9,10}$/.test(map.phone)) badPhone++;
    w([['']]);
    w([['■ テストケース' + t[0], '必須不足=' + (req.missing.join('、') || 'なし'), '準必須警告=' + (req.warnings.join('、') || 'なし'), '重複疑い=' + dups.length + '件']]);
    var kv = [['項目', '解析値']];
    Object.keys(p.fields).forEach(function(k){ if (k !== '完全キー') kv.push([k, p.fields[k]]); });
    out.getRange(lr + 1, 2, kv.length - 1, 1).setNumberFormat('@');
    w(kv);
    w([['解析メモ', p.notes.join(' / ') || '(なし)']]);
    w([['―01登録マッピング案―', 'A受付日=' + Utilities.formatDate(map.receiveDay, 'Asia/Tokyo', 'yyyy/MM/dd') + ' / B媒体=住まいステップ / C=' + map.name + ' / D電話=' + map.phone + "('@'書式) / E=" + map.email + ' / F住所(査定対象)=' + map.address + ' / G=' + map.ptype + ' / H=' + map.staff + ' / I=' + map.reason + ' / L=' + map.L12]]);
    w([['', 'J=' + map.J + ' K=' + map.K + ' M=' + map.M + ' N=' + map.N + ' P=' + Utilities.formatDate(map.P, 'Asia/Tokyo', 'yyyy/MM/dd') + ' Q=' + map.Q + ' S=' + map.S + ' T=' + map.T]]);
    w([['', 'AE管理番号=' + map.AE + ' / AF完全キー=' + map.AF]]);
    w([['', 'AKメモ=' + map.AK.slice(0, 250)]]);
    w([['―06ログ案―', '日時=登録時刻 / 担当=' + map.staff + ' / 顧客選択名=AF / アクション=手動テキスト登録 / 結果=新規登録(13_反響テキスト登録・媒体=住まいステップ) / 次回対応日=' + Utilities.formatDate(map.P, 'Asia/Tokyo', 'yyyy/MM/dd') + ' / 次回対応内容=' + map.Q + ' / 入力元=13_反響テキスト登録']]);
    var kana = leSplitKana_(map.furigana, map.name);
    w([['―連絡先登録案―', '表示名=' + gcContactLabel_({ name: map.name, media: '住まいステップ', address: map.address, receiveDate: map.receiveDay }) + ' / 電話=' + map.phone + ' / ふりがな=' + (kana ? (kana.sei ? '姓かな:' + kana.sei + ' 名かな:' + kana.mei : '全体かな:' + kana.whole) : 'なし') + ' / メモ=媒体・管理番号・査定対象住所・依頼者住所・売却理由・査定方法・物件状況・連絡希望時間・ハウステイト売却反響']]);
    testSummary.push({ label: t[0], missing: req.missing, warnings: req.warnings, dups: dups.length, fields: p.fields, map: map });
  });
  w([['']]);
  w([['マッピング上の既存仕様との調整', testSummary[0].map.deviations]]);

  // ---- ③住所分離設計プレビュー ----
  var header = sh1.getRange(1, 1, 1, cols01).getDisplayValues()[0].map(function(h){ return String(h).trim(); });
  var addrCols = [];
  header.forEach(function(h, i){ if (h && /住所|郵便|フリガナ|カナ/.test(h)) addrCols.push('列' + (i + 1) + '=' + h); });
  var hasFu = header.indexOf('フリガナ') >= 0, hasCa = header.indexOf('依頼者住所') >= 0, hasCz = header.indexOf('依頼者郵便番号') >= 0;
  var outA = ss.insertSheet(addrName);
  var aRows = [
    ['住所分離設計プレビュー(読み取りのみ・列追加はしていない)', '生成: ' + stamp],
    [''],
    ['01の住所/かな系 既存列', addrCols.join(' / ') || '(F列=住所のみ)'],
    ['査定対象物件住所として使う列', 'F列(既存の住所列)=査定対象物件住所として扱う(現行の全取込・02/03/06/11の参照と互換)'],
    ['依頼者住所として使える列', hasCa ? '依頼者住所列あり' : 'なし(現状はAK取込メモへ「依頼者住所=…」で残す)'],
    ['依頼者郵便番号', hasCz ? 'あり' : 'なし(同上・メモへ)'],
    ['フリガナ', hasFu ? 'あり' : '**なし**(Gmail/おうちクラベル取込はフリガナを解析済みだが01に列がなく捨てている。一時ログにのみ残存)'],
    ['不足列', [hasFu ? '' : 'フリガナ', hasCz ? '' : '依頼者郵便番号', hasCa ? '' : '依頼者住所'].filter(String).join('・') || 'なし'],
    ['右端追加が必要か', (hasFu && hasCa && hasCz) ? '不要' : '必要(承認待ち)。追加候補=フリガナ/依頼者郵便番号/依頼者住所(+任意: 査定対象物件住所_正規化/元反響テキスト要約)。反響管理番号は既存AE列で代替済みのため不要'],
    ['追加方式', 'ensureGoogleContactColumns_と同方式: ヘッダー名で解決→無い分だけ最終列の右へ追加(固定列番号を使わない・途中挿入なし・既存列不動)。追加前に01をcopyToバックアップ'],
    ['既存式への影響', 'なし(U〜ABの数式・02スピル・BC/AX/AY管理列は列位置不変。右端追加は参照を壊さない。GC系列(Google連絡先ID等)の右に付く)'],
    ['02/03/06/11への影響', 'なし(いずれも列番号1〜55参照andヘッダー名解決。右端の新列は参照外)'],
    ['実装可否', '可(低リスク)。13登録関数は既にヘッダー名解決で対応済み=列が増えた瞬間から自動で列へ書き、無い間はメモへ書く(コード変更不要)'],
    [''],
    ['方針確認', '物件住所を依頼者住所で上書きしない/依頼者住所を物件住所で上書きしない(leParse_で分離保持・F列には査定対象のみ書く設計)']
  ];
  aRows.forEach(function(r0, i){ outA.getRange(i + 1, 1, 1, Math.max(r0.length, 1)).setValues([r0.length ? r0 : ['']]); });
  outA.getRange(1, 1, 1, 2).setFontWeight('bold');

  // ---- ④ふりがな未反映診断 ----
  var diag = { sheet: '(スキップ)', counts: {}, total: 0, capped: false };
  var diagErr = '';
  try { diag = previewContactsPhoneticBackfill_20260707(); }
  catch (e){ diagErr = String(e && e.message).slice(0, 200); }

  // ---- 不変検証 ----
  if (sh1.getLastRow() !== rows01) errs.push('01の行数が変化(' + rows01 + '→' + sh1.getLastRow() + ')');
  if (sh1.getLastColumn() !== cols01) errs.push('01の列数が変化(' + cols01 + '→' + sh1.getLastColumn() + ')');
  if (sh6 && sh6.getLastRow() !== rows06) errs.push('06の行数が変化');
  if (sh3 && sh3.getRange('B5').getDisplayValue() !== b5) errs.push('03のB5が変化');
  if (badPhone) errs.push('テスト解析で電話0欠け/桁不正' + badPhone + '件');
  if (diagErr) errs.push('ふりがな診断エラー: ' + diagErr);

  // ---- ⑤結果ログ ----
  var res = ss.insertSheet(resName);
  var rr = [
    ['反響テキスト登録 設計結果', '生成: ' + stamp, '判定', errs.length ? 'NG(要確認)' : 'OK'],
    ['実行関数', 'runLeadEntryNightBuild_20260707', '作成シート', LE_SHEET + ' / ' + parseName + ' / ' + addrName + ' / ' + String(diag.sheet) + ' / ' + resName],
    ['作成関数', 'setup/preview/register/clear LeadTextEntry + previewContactUpsert/upsertContactFromLead + preview/applyContactsPhoneticBackfill(apply=承認ガード付き未実装)', 'メニュー', 'onOpenに「反響登録」メニュー追加(コード.js)'],
    ['解析テスト', tests.map(function(t, i){ var s = testSummary[i]; return t[0].slice(0, 1) + ':必須不足' + s.missing.length + '/警告' + s.warnings.length + '/重複' + s.dups; }).join(' ・ '), '電話0欠け', badPhone + '件'],
    ['ふりがな診断', diagErr ? 'エラー(' + diagErr + ')' : (diag.total + '件 ' + Object.keys(diag.counts).map(function(k){ return k + ':' + diag.counts[k]; }).join('/') + (diag.capped ? ' ※上限打切あり' : '')), 'ふりがな反映', 'People API names.phoneticFamilyName/phoneticGivenName(分割不可時はphoneticFullName)で登録可能(高度サービス有効・upsertに実装済み)'],
    ['住所分離', 'F列=査定対象物件住所 / 依頼者住所・郵便番号・フリガナは01に列なし→右端追加を提案(承認待ち)。それまでは登録時AKメモへ保持', '既存本番シート', errs.length ? errs.join(' / ') : '01行数/列数・06行数・03のB5すべて不変'],
    ['実登録', '未実行(テストは解析のみ)。registerParsedLead_は重複throw・既存行上書きなし・DocumentLock・電話@書式を実装済み', '連絡先', '未登録(プレビューのみ)。既存一括更新はapplyが承認ガードで停止する設計'],
    ['次に承認が必要な作業', '①01右端への列追加(フリガナ/依頼者郵便番号/依頼者住所) ②実反響での登録テスト(13画面から) ③ふりがな一括補完の本実行(B_MISSING_PHONETIC分) ④住まいステップGmail取込の自動化(現在は請求メール扱いで対象外)']
  ];
  res.getRange(1, 1, rr.length, 4).setValues(rr.map(function(r0){ while (r0.length < 4) r0.push(''); return r0; }));
  res.getRange(1, 1, 1, 4).setFontWeight('bold');
  if (errs.length) throw new Error('[要確認] ' + errs.join(' / ') + '。詳細=' + resName);
  ss.toast('夜間ビルド完了: 13画面+解析テスト3件+住所設計+ふりがな診断' + diag.total + '件', '反響登録', 8);
  return resName;
}
