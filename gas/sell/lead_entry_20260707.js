/* ============================================================
 * lead_entry_20260707.js — 13_反響テキスト登録（2026-07-07 新設）
 *
 * 反響テキスト(住まいステップ等)貼り付け→解析→重複チェック→01登録→06ログ→Google連絡先。
 * 実行はメニュー「反響登録」(onOpen追加)または各公開関数から。
 *   setupLeadTextEntry_20260707        … 13画面の作成/再作成(冪等)
 *   previewLeadTextEntry_20260707     … 解析+必須チェック+重複チェック+01マッピング表示(読み取りのみ)
 *   registerParsedLead_20260707       … 01へ新規登録+06ログ(重複疑いはthrow・既存行上書きなし)
 *   previewContactUpsertFromLead_20260707 … Google連絡先登録プレビュー(読み取りのみ)
 *   upsertContactFromLead_20260707    … Google連絡先へ登録(新規 or 不足補完のみ・氏名/電話の上書きなし)
 *   clearLeadTextEntry_20260707       … 入力クリア
 *   previewContactsPhoneticBackfill_20260707 … 既存顧客のふりがな未反映診断(読み取りのみ)
 *   applyContactsPhoneticBackfill_20260707   … ふりがな補完の本実行(承認セル必須・別承認)
 *
 * 【査定対象物件住所と依頼者住所の分離方針】
 *   01のF列(住所)=査定対象物件住所。依頼者住所(お住まいの住所)/依頼者郵便番号/フリガナは
 *   01に専用列が存在する場合(ヘッダー名で解決)のみ列へ、無ければAK取込メモへ残す。
 *   列の途中挿入は一切しない(右端追加は別承認)。
 * ========================================================== */

var LE_SHEET = '13_反響テキスト登録';
var LE_CELL = { media: 'B2', staff: 'E2', status: 'B4', text: 'A6' };
var LE_MEDIA_LIST = ['住まいステップ', 'イエウール', 'おうちクラベル', '電話', '来店', '紹介', '手動登録', 'その他'];
var LE_RESULT_COL = 12;   // L列: 解析結果表示エリア
var LE_WARN_COL = 15;     // O列: 警告表示エリア
var LE_DUP_COL = 17;      // Q列: 重複チェック結果エリア
/** 01の任意列(存在すれば使う)。ヘッダー名で解決・無ければメモへ。 */
var LE_OPT_COLS = { furigana: 'フリガナ', clientAddress: '依頼者住所', clientZip: '依頼者郵便番号' };

/* ============================================================
 * ① 画面作成
 * ========================================================== */
function setupLeadTextEntry_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(LE_SHEET);
  if (!sh) sh = ss.insertSheet(LE_SHEET);
  sh.clear();
  try { sh.getRange('A1:V60').clearDataValidations(); } catch (e) {}

  sh.getRange('A1').setValue('13_反響テキスト登録  ①媒体選択 → ②担当者選択 → ③反響本文を貼付 → ④上部メニュー「反響登録」から解析').setFontWeight('bold').setFontSize(12).setFontColor('#ffffff').setBackground('#1f3a6e');
  sh.getRange('A1:K1').merge();

  sh.getRange('A2').setValue('①媒体選択→').setFontWeight('bold');
  sh.getRange(LE_CELL.media).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(LE_MEDIA_LIST, true).setAllowInvalid(false).build()).setBackground('#fff8dc');
  sh.getRange('D2').setValue('②担当者選択→').setFontWeight('bold');
  var staff = leStaffList_(ss);
  sh.getRange(LE_CELL.staff).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(staff, true).setAllowInvalid(false).build()).setBackground('#fff8dc');
  sh.getRange('G2').setValue('※④解析・登録は上部メニュー「反響登録」から（解析+登録プレビュー→登録実行→連絡先プレビュー→連絡先登録／クリア）').setFontColor('#666666');
  sh.getRange('A4').setValue('状態→').setFontWeight('bold');
  sh.getRange(LE_CELL.status).setValue('未解析').setBackground('#dce6f5');
  sh.getRange('B4:E4').merge();

  sh.getRange('A5').setValue('▼ ③反響本文を貼り付け（本文をそのまま貼る。項目名+値/次行値どちらの形式も可）').setFontWeight('bold');
  sh.getRange('A6:J40').merge();
  sh.getRange(LE_CELL.text).setNumberFormat('@').setWrap(true).setVerticalAlignment('top').setBackground('#f5f8ff');
  sh.getRange('A41').setValue('▼ 登録結果（②登録実行後にここへ表示。01は最終行に追加されます）').setFontWeight('bold');

  sh.getRange(1, LE_RESULT_COL).setValue('▼ 解析結果').setFontWeight('bold').setBackground('#ffd633').setFontColor('#1f3a6e');
  sh.getRange(1, LE_WARN_COL).setValue('▼ 警告/不足').setFontWeight('bold').setBackground('#ffd633').setFontColor('#1f3a6e');
  sh.getRange(1, LE_DUP_COL).setValue('▼ 重複チェック').setFontWeight('bold').setBackground('#ffd633').setFontColor('#1f3a6e');
  sh.setColumnWidth(1, 90); sh.setColumnWidths(2, 9, 70);
  sh.setColumnWidth(LE_RESULT_COL, 150); sh.setColumnWidth(LE_RESULT_COL + 1, 260);
  sh.setColumnWidth(LE_WARN_COL, 260);
  sh.setColumnWidths(LE_DUP_COL, 5, 150);
  try { sh.setFrozenRows(1); } catch (e) {}
  return LE_SHEET;
}

/** 07_マスタ設定 G列の担当者リスト(空欄除く)。 */
function leStaffList_(ss){
  var sh7 = ss.getSheetByName('07_マスタ設定');
  var out = [];
  if (sh7){
    sh7.getRange('G2:G20').getDisplayValues().forEach(function(r){ var v = String(r[0]).trim(); if (v) out.push(v); });
  }
  return out.length ? out : ['杤岡'];
}

/* ============================================================
 * ② 解析コア
 * ========================================================== */
var LE_LABELS = ['反響送信日時', '反響日時', '管理番号', '査定対象物件住所', '物件にお住まい', '物件種別', '物件住所', 'マンション名', '部屋番号',
  '専有面積', '延べ床面積', '建物面積', '土地面積', '築年', '間取り', '道路の接面状況', '現在の状況', '賃料', '物件の関係',
  '査定の理由', '査定の方法', '売却の希望時期', 'ご要望・ご質問', '連絡が取れやすい時間帯', '売却希望価格', '売却活動に関する要望',
  '氏名', 'フリガナ', 'セイ', 'メイ', '年齢', '電話番号', 'メールアドレス', '郵便番号', 'お住まいの住所', '依頼者住所', '姓', '名'];

function leNorm_(s){
  return String(s == null ? '' : s).replace(/　/g, ' ').replace(/[ \t]+$/g, '').trim();
}

/** 反響テキスト→ {fields:{}, notes:[], rawLines} */
function leParse_(text){
  var f = {}, notes = [];
  var lines = String(text || '').replace(/\r/g, '').split('\n');
  var labels = LE_LABELS.slice().sort(function(a, b){ return b.length - a.length; });
  var pending = null;

  function matchLabel(line){
    for (var i = 0; i < labels.length; i++){
      var L = labels[i];
      if (line === L) return { label: L, value: null };
      if (line.indexOf(L) === 0){
        var rest = line.slice(L.length);
        if (/^[\s\t:：]/.test(rest)) return { label: L, value: leNorm_(rest.replace(/^[\s\t:：]+/, '')) };
      }
    }
    return null;
  }
  function put(label, value){
    if (value === '' || value == null) return;
    if (f[label] == null) f[label] = value;
    else notes.push(label + 'が複数回出現(2回目以降は無視: ' + value + ')');
  }

  lines.forEach(function(raw){
    var line = leNorm_(raw);
    if (!line) return;
    var m = matchLabel(line);
    if (m){
      if (pending) notes.push(pending + 'は空欄(次の項目名が先に出現)');
      if (m.value === null){ pending = m.label; }
      else { put(m.label, m.value); pending = null; }
    } else if (pending){
      put(pending, line);   // 項目名の次行に値が来る形式(テストケースC)
      pending = null;
    }
  });
  if (pending) notes.push(pending + 'は空欄(値なしで本文終了)');

  // ---- 補助抽出(正規表現) ----
  var whole = lines.join('\n');
  if (!f['電話番号']){
    var pm = whole.match(/0\d{1,4}[-‐ー ]?\d{1,4}[-‐ー ]?\d{3,4}/);
    if (pm){ f['電話番号'] = pm[0]; notes.push('電話番号は正規表現で補助抽出'); }
  }
  if (!f['メールアドレス']){
    var em = whole.match(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/);
    if (em){ f['メールアドレス'] = em[0]; notes.push('メールは正規表現で補助抽出'); }
  }
  // 面積の正規化(m2/㎡/平米→㎡)
  ['専有面積', '延べ床面積', '建物面積', '土地面積'].forEach(function(k){
    if (f[k]) f[k] = f[k].replace(/\s*(m2|m²|平米|㎡)\s*$/i, '㎡').replace(/\s+/g, '');
  });
  if (f['築年']) f['築年'] = f['築年'].replace(/\s*年\s*$/, '年').replace(/^(\d{4})$/, '$1年');
  // 間取り: 3LK/3LDK等の元文言は解析メモに残す
  if (f['間取り'] && /\//.test(f['間取り'])) notes.push('間取り元表記=' + f['間取り']);
  // 電話番号: 文字列固定・先頭0検証
  if (f['電話番号']){
    var digits = f['電話番号'].replace(/[^0-9]/g, '');
    if (!/^0/.test(digits)) notes.push('⚠電話番号が0始まりでない(' + f['電話番号'] + ')→0欠けの疑い・要確認');
    else if (digits.length < 10 || digits.length > 11) notes.push('⚠電話番号の桁数が' + digits.length + '桁・要確認');
    f['電話番号'] = digits;   // 文字列のまま保持(先頭0保持)
  }
  // 氏名/フリガナ: 姓名合成
  if (!f['氏名'] && (f['姓'] || f['名'])) f['氏名'] = leNorm_((f['姓'] || '') + ' ' + (f['名'] || ''));
  if (!f['フリガナ'] && (f['セイ'] || f['メイ'])) f['フリガナ'] = leNorm_((f['セイ'] || '') + ' ' + (f['メイ'] || ''));
  // 住所分離: 査定対象物件住所=物件住所 / 依頼者住所=お住まいの住所
  if (!f['査定対象物件住所'] && f['物件住所']) f['査定対象物件住所'] = f['物件住所'];
  if (!f['依頼者住所'] && f['お住まいの住所']) f['依頼者住所'] = f['お住まいの住所'];
  if (!f['依頼者住所'] && f['物件にお住まい'] === 'はい' && f['査定対象物件住所']){
    f['依頼者住所'] = f['査定対象物件住所'];
    notes.push('物件にお住まい=はい→依頼者住所は物件住所と同一とみなす');
  }
  // マンション名/部屋番号を物件住所から推定(住所は書き換えない)
  if (!f['マンション名'] && f['査定対象物件住所'] && /マンション/.test(f['物件種別'] || '')){
    var addr = f['査定対象物件住所'];
    var room = addr.match(/[\s　](\d{1,4})$/);
    var core = room ? addr.slice(0, addr.length - room[0].length) : addr;
    if (room && !f['部屋番号']){ f['部屋番号'] = room[1]; notes.push('部屋番号は物件住所末尾から推定'); }
    var bm = core.match(/(?:\d+番\d*号?|\d+号|[\d\-－]+)([^0-9０-９\s][^\s]*)$/);
    if (bm && bm[1] && bm[1].length >= 3){ f['マンション名'] = bm[1]; notes.push('マンション名は物件住所から推定'); }
  }
  return { fields: f, notes: notes };
}

/** フリガナを姓かな/名かなに分割。分割不可なら whole のみ。 */
function leSplitKana_(kana, name){
  var k = leNorm_(kana);
  if (!k) return null;
  var parts = k.split(/[\s　]+/).filter(String);
  if (parts.length >= 2) return { sei: parts[0], mei: parts.slice(1).join(''), whole: k };
  // 氏名の姓の文字数比で割れる場合のみ試す(不確実なら whole のみ)
  return { sei: '', mei: '', whole: k };
}

/* ============================================================
 * ③ 必須チェック・重複チェック・01マッピング
 * ========================================================== */
function leRequiredCheck_(f, media, staff){
  var miss = [], warn = [];
  if (!media) miss.push('媒体(B2)');
  if (!staff) miss.push('担当者(E2)');
  if (!f['氏名']) miss.push('氏名');
  if (!f['電話番号']) miss.push('電話番号');
  if (!f['査定対象物件住所']) miss.push('査定対象物件住所(物件住所)');
  if (!f['反響日時']) warn.push('反響日時なし→受付日=今日');
  if (!f['物件種別']) warn.push('物件種別なし');
  if (!f['査定の理由']) warn.push('査定の理由なし');
  if (!f['現在の状況']) warn.push('現在の状況なし');
  return { missing: miss, warnings: warn };
}

/** 01との重複チェック(読み取りのみ)。 */
function leDupCheck_(ss, f){
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var last = sh1.getLastRow();
  if (last < 2) return [];
  var data = sh1.getRange(2, 1, last - 1, 32).getDisplayValues();
  var dig = function(s){ return String(s || '').replace(/[^0-9]/g, ''); };
  var nrm = function(s){ return String(s || '').replace(/[\s　]/g, ''); };
  var tel = dig(f['電話番号']), mail = String(f['メールアドレス'] || '').trim().toLowerCase();
  var na = nrm(f['氏名']) + '|' + nrm(f['査定対象物件住所']);
  var addr4 = nrm(f['査定対象物件住所']) + '|' + tel.slice(-4);
  var rid = String(f['管理番号'] || '').trim();
  var hits = [];
  data.forEach(function(r, i){
    var reasons = [];
    var rTel = dig(r[COL.phone - 1]);
    if (tel && rTel && rTel === tel) reasons.push('電話番号一致');
    var rMail = String(r[COL.email - 1] || '').trim().toLowerCase();
    if (mail && rMail && rMail === mail) reasons.push('メール一致');
    var rNa = nrm(r[COL.customerName - 1]) + '|' + nrm(r[COL.address - 1]);
    if (na.length > 1 && rNa === na) reasons.push('顧客名+査定対象物件住所一致');
    if (tel.length >= 4 && nrm(r[COL.address - 1]) && (nrm(r[COL.address - 1]) + '|' + rTel.slice(-4)) === addr4) reasons.push('住所+電話末尾4桁一致');
    var rKey = String(r[COL.customerKey - 1] || '').trim();
    if (rKey && f['完全キー'] && rKey === f['完全キー']) reasons.push('完全キー一致');
    var rRid = String(r[COL.reactionId - 1] || '').trim();
    if (rid && rRid && rRid === rid) reasons.push('反響管理番号一致');
    if (reasons.length){
      hits.push({ row: i + 2, name: String(r[COL.customerName - 1] || ''), phone: String(r[COL.phone - 1] || ''), addr: String(r[COL.address - 1] || ''), reasons: reasons.join('・') });
    }
  });
  return hits;
}

/** 解析結果→01登録マッピング(A〜T + AC〜AK + 任意列 + メモ)。 */
function leMapping01_(ss, f, media, staff){
  var now = new Date();
  var today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var recv = null;
  if (f['反響日時']){
    var d = new Date(String(f['反響日時']).replace(/-/g, '/'));
    if (!isNaN(d.getTime())) recv = d;
  }
  var recvDay = recv ? new Date(recv.getFullYear(), recv.getMonth(), recv.getDate()) : today0;
  var pDate = (recvDay.getTime() <= today0.getTime()) ? today0 : recvDay;
  var ptypeRaw = f['物件種別'] || '';
  var ptype = (ptypeRaw === 'マンション一室') ? '分譲マンション' : ptypeRaw;
  var isDesk = /机上/.test(f['査定の方法'] || '');
  var q = isDesk ? '初回架電・机上査定内容確認' : '初回架電';
  var rid = String(f['管理番号'] || '').trim();
  var recvStr = Utilities.formatDate(recvDay, 'Asia/Tokyo', 'yyyy/MM/dd');
  var addr = f['査定対象物件住所'] || '';
  var key = (f['氏名'] || '') + '｜' + recvStr + '｜' + addr + '｜' + (rid || 'MANUAL' + Utilities.formatDate(now, 'Asia/Tokyo', 'yyyyMMddHHmm'));

  var memoParts = ['媒体：' + media + ' / 手動テキスト登録 ' + Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm')];
  var mm = function(label, v){ if (v) memoParts.push(label + '=' + v); };
  mm('管理番号', rid); mm('反響送信日時', f['反響送信日時']); mm('フリガナ', f['フリガナ']);
  mm('依頼者住所', f['依頼者住所']); mm('依頼者郵便番号', f['郵便番号']);
  mm('物件との関係', f['物件の関係']); mm('売却希望時期', f['売却の希望時期']);
  mm('連絡が取れやすい時間帯', f['連絡が取れやすい時間帯']); mm('売却希望価格', f['売却希望価格']);
  mm('売却活動に関する要望', f['売却活動に関する要望']); mm('ご要望・ご質問', f['ご要望・ご質問']);
  mm('道路の接面状況', f['道路の接面状況']); mm('賃料', f['賃料']);
  if (ptype !== ptypeRaw) mm('元の物件種別', ptypeRaw);
  mm('マンション名', f['マンション名']); mm('部屋番号', f['部屋番号']);
  mm('専有面積', f['専有面積']); mm('延べ床/建物面積', f['延べ床面積'] || f['建物面積']); mm('土地面積', f['土地面積']);
  mm('間取り', f['間取り']); mm('築年', f['築年']); mm('査定の方法', f['査定の方法']);
  mm('物件にお住まい', f['物件にお住まい']);

  return {
    receiveDay: recvDay, receiveDateTime: recv, media: media, name: f['氏名'] || '',
    phone: String(f['電話番号'] || ''), email: f['メールアドレス'] || '', address: addr,
    ptype: ptype, staff: staff, reason: f['査定の理由'] || '',
    J: '未通電', K: '未通電', L12: f['査定の方法'] || '', M: '初動中', N: '未対応',
    P: pDate, Q: q, S: '毎日実行', T: '対応待ち',
    AE: rid, AF: key, AG: f['査定の理由'] || '', AH: f['現在の状況'] || '', AI: f['物件の関係'] || '', AJ: '',
    AK: memoParts.join(' / '),
    furigana: f['フリガナ'] || '', clientAddress: f['依頼者住所'] || '', clientZip: f['郵便番号'] || '',
    deviations: 'J/K=未通電・S=毎日実行・T=対応待ち(既存取込と同一値。指示のJ=未架電/S=通常/T=未対応は本システムの既存語彙に無いため既存取込に合わせた)'
  };
}

/* ============================================================
 * ④ 解析+登録プレビュー(13画面へ表示・読み取りのみ)
 * ========================================================== */
function previewLeadTextEntry_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(LE_SHEET);
  if (!sh) throw new Error('[中止] ' + LE_SHEET + ' がありません。setupLeadTextEntry_20260707を先に実行');
  var media = String(sh.getRange(LE_CELL.media).getDisplayValue()).trim();
  var staff = String(sh.getRange(LE_CELL.staff).getDisplayValue()).trim();
  var text = sh.getRange(LE_CELL.text).getValue();
  if (!String(text).trim()) throw new Error('[中止] 貼り付け欄(A6)が空です');

  var p = leParse_(text);
  var req = leRequiredCheck_(p.fields, media, staff);
  var map = leMapping01_(ss, p.fields, media, staff);
  p.fields['完全キー'] = map.AF;
  var dups = leDupCheck_(ss, p.fields);

  // 表示クリア
  sh.getRange(2, LE_RESULT_COL, 55, 2).clearContent();
  sh.getRange(2, LE_WARN_COL, 55, 1).clearContent();
  sh.getRange(2, LE_DUP_COL, 55, 5).clearContent();

  // 解析結果
  var kv = [];
  Object.keys(p.fields).forEach(function(k){ if (k !== '完全キー') kv.push([k, p.fields[k]]); });
  kv.push(['―01登録案―', '']);
  kv.push(['A受付日', Utilities.formatDate(map.receiveDay, 'Asia/Tokyo', 'yyyy/MM/dd')]);
  kv.push(['F住所(=査定対象)', map.address]); kv.push(['G種別', map.ptype]); kv.push(['H担当', map.staff]);
  kv.push(['P次回対応日', Utilities.formatDate(map.P, 'Asia/Tokyo', 'yyyy/MM/dd')]); kv.push(['Q次回予定', map.Q]);
  kv.push(['AF完全キー', map.AF]);
  var rows = kv.slice(0, 55);
  sh.getRange(2, LE_RESULT_COL + 1, rows.length, 1).setNumberFormat('@');
  sh.getRange(2, LE_RESULT_COL, rows.length, 2).setValues(rows);

  // 警告
  var warns = [];
  req.missing.forEach(function(m){ warns.push(['❌必須不足: ' + m]); });
  req.warnings.forEach(function(w){ warns.push(['⚠' + w]); });
  p.notes.forEach(function(n){ warns.push(['・' + n]); });
  if (!warns.length) warns.push(['(警告なし)']);
  sh.getRange(2, LE_WARN_COL, Math.min(warns.length, 55), 1).setValues(warns.slice(0, 55));

  // 重複
  var dupRows = [['行', '既存顧客名', '既存電話', '既存住所', '重複理由']];
  dups.forEach(function(d){ dupRows.push([d.row, d.name, d.phone, d.addr, d.reasons]); });
  if (!dups.length) dupRows.push(['', '重複なし', '', '', '']);
  sh.getRange(3, LE_DUP_COL + 1, Math.max(dupRows.length - 1, 1), 1).setNumberFormat('@');
  sh.getRange(2, LE_DUP_COL, dupRows.length, 5).setValues(dupRows);

  var st = req.missing.length ? '登録不可(必須不足' + req.missing.length + ')' : dups.length ? '登録不可(重複疑い' + dups.length + '件)' : '解析済み・登録可(メニュー②で登録)';
  sh.getRange(LE_CELL.status).setValue(st + ' ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'HH:mm'));
  ss.toast('解析完了: ' + st, '反響登録', 6);
  return { fields: p.fields, notes: p.notes, req: req, dups: dups, map: map };
}

/* ============================================================
 * ⑤ 登録実行(01新規行+06ログ。既存行の上書きなし)
 * ========================================================== */
function registerParsedLead_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var pv = previewLeadTextEntry_20260707();   // 直前に必ず再解析+再チェック
  if (pv.req.missing.length) throw new Error('[中止] 必須不足: ' + pv.req.missing.join('、'));
  if (pv.dups.length) throw new Error('[中止] 重複疑い' + pv.dups.length + '件(13画面のQ列参照)。重複統合・上書きは禁止のため登録しません');
  var map = pv.map;
  var sh1 = ss.getSheetByName(SHEET_STATUS);

  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(20000)) throw new Error('[中止] 他の処理が実行中(ロック取得失敗)。少し待って再実行してください');
  var registrationSucceeded = false;   // 【2026-07-12 フェーズ2】01書込+06追記が確定したか(成功時のみ3分割自動更新)
  try {
    // 最終行(顧客名がある最後の行)の直下へ
    var last = sh1.getLastRow();
    var names = sh1.getRange(2, COL.customerName, Math.max(last - 1, 1), 1).getDisplayValues();
    var baseRow = 1;
    names.forEach(function(r, i){ if (String(r[0]).trim()) baseRow = i + 2; });
    var newRow = baseRow + 1;
    var existing = sh1.getRange(newRow, 1, 1, 32).getDisplayValues()[0].join('');
    if (existing.replace(/\s/g, '') !== '') throw new Error('[中止] 追加先の行' + newRow + 'が空ではありません(A〜AFに値あり)。01を確認してください');

    // A〜T
    var at = new Array(20).fill('');
    at[COL.receiveDate - 1] = map.receiveDay;
    at[COL.media - 1] = map.media;
    at[COL.customerName - 1] = map.name;
    at[COL.phone - 1] = map.phone;
    at[COL.email - 1] = map.email;
    at[COL.address - 1] = map.address;              // F=査定対象物件住所
    at[COL.propertyType - 1] = map.ptype;
    at[COL.staff - 1] = map.staff;
    at[COL.reason - 1] = map.reason;
    at[COL.callStatus - 1] = map.J;
    at[COL.callClass - 1] = map.K;
    at[COL.assessmentWant - 1] = map.L12;
    at[COL.stage - 1] = map.M;
    at[COL.currentStatus - 1] = map.N;
    at[COL.nextActionDate - 1] = map.P;
    at[COL.nextActionContent - 1] = map.Q;
    at[COL.execType - 1] = map.S;
    at[COL.actionState - 1] = map.T;
    sh1.getRange(newRow, COL.phone).setNumberFormat('@');   // 0欠け防止(書込前)
    sh1.getRange(newRow, 1, 1, 20).setValues([at]);
    try { sh1.getRange(newRow, COL.receiveDate).setNumberFormat('yyyy/mm/dd'); } catch (e) {}
    try { sh1.getRange(newRow, COL.nextActionDate).setNumberFormat('yyyy/mm/dd'); } catch (e) {}

    // AC〜AK(29〜37)
    var ak = new Array(9).fill('');
    ak[2] = map.AE; ak[3] = map.AF; ak[4] = map.AG; ak[5] = map.AH; ak[6] = map.AI; ak[7] = map.AJ; ak[8] = map.AK;
    sh1.getRange(newRow, 29, 1, 9).setValues([ak]);

    // 受付日時(時刻付き)・任意列(ヘッダー名で解決・あれば)
    var lastCol = sh1.getLastColumn();
    var header = sh1.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(function(h){ return String(h).trim(); });
    var hcol = function(name){ var i = header.indexOf(name); return i >= 0 ? i + 1 : 0; };
    var cDt = hcol('受付日時');
    if (cDt && map.receiveDateTime){ try { sh1.getRange(newRow, cDt).setValue(map.receiveDateTime).setNumberFormat('yyyy/mm/dd hh:mm'); } catch (e) {} }
    var cFu = hcol(LE_OPT_COLS.furigana), cCa = hcol(LE_OPT_COLS.clientAddress), cCz = hcol(LE_OPT_COLS.clientZip);
    if (cFu && map.furigana) sh1.getRange(newRow, cFu).setValue(map.furigana);
    if (cCa && map.clientAddress) sh1.getRange(newRow, cCa).setValue(map.clientAddress);
    if (cCz && map.clientZip){ sh1.getRange(newRow, cCz).setNumberFormat('@'); sh1.getRange(newRow, cCz).setValue(map.clientZip); }

    // 06ログ
    writeLog_(ss, {
      datetime: new Date(), staff: map.staff, customerKey: map.AF, customerName: map.name,
      action: '手動テキスト登録', result: '新規登録(13_反響テキスト登録・媒体=' + map.media + ')',
      mailDirection: '', memo: '管理番号=' + (map.AE || 'なし') + ' / 査定対象=' + map.address + (map.clientAddress && map.clientAddress !== map.address ? ' / 依頼者住所=' + map.clientAddress : ''),
      nextDate: map.P, nextContent: map.Q, newStatus: map.N, source: '13_反響テキスト登録',
      phone: map.phone, address: map.address, beforeStatus: ''
    });
    registrationSucceeded = true;   // 【2026-07-12 フェーズ2】01書込+06ログ追記が完了＝登録成功を確定(以降の後処理失敗は登録を取り消さない)

    // ---- 後処理(2026-07-07追加: 生田さんの実登録で判明した運用導線の穴を修正) ----
    var post = [];
    var logRow6 = 0;
    // ①06の電話セルを'@'+文字列で確定(writeLog_のappendRow数値化対策の二重ガード)
    try {
      var h6 = ss.getSheetByName(SHEET_LOG);
      var hh = h6.getRange(1, 1, 1, h6.getLastColumn()).getDisplayValues()[0].map(function(x){ return String(x).replace(/\s/g, ''); });
      var cKey6 = hh.indexOf('顧客選択名') + 1, cTel6 = hh.indexOf('電話番号') + 1;
      var lr6 = h6.getLastRow();
      if (cKey6 > 0 && String(h6.getRange(lr6, cKey6).getDisplayValue()).trim() === map.AF){
        logRow6 = lr6;
        if (cTel6 > 0 && map.phone){
          h6.getRange(lr6, cTel6).setNumberFormat('@');
          h6.getRange(lr6, cTel6).setValue(map.phone);
          post.push('06電話@化');
        }
      }
    } catch (eA){ post.push('06電話@化失敗:' + eA.message); }
    // ②03の顧客選択候補を再生成(新規顧客をB5候補に出す)
    try { refreshCustomerSelectorList_(); post.push('03候補再生成'); } catch (eB){ post.push('03候補失敗:' + eB.message); }
    // ③02_今日の営業指示+初回架電キャンペーンを再生成
    try { refreshTodaySalesInstructions_20260706(); post.push('02営業指示再生成'); } catch (eC){ post.push('営業指示失敗:' + eC.message); }
    // ④02_本日処理進捗を再生成
    try { leRebuildTodayProgress_(ss); post.push('02進捗再生成'); } catch (eD){ post.push('進捗失敗:' + eD.message); }
    // ⑤登録結果ログ
    try {
      var lgName = '99_反響テキスト登録結果_' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
      if (ss.getSheetByName(lgName)) lgName += '_2';
      var lg = ss.insertSheet(lgName);
      lg.getRange(1, 1, 4, 4).setValues([
        ['反響テキスト登録 結果', Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm'), '01行', newRow],
        ['顧客', map.name, '完全キー', map.AF],
        ['電話(文字列・0保持)', map.phone, '媒体/担当', map.media + ' / ' + map.staff],
        ['後処理', post.join(' / '), '', '']
      ]);
      lg.getRange(1, 1, 1, 4).setFontWeight('bold');
    } catch (eE){ post.push('結果ログ失敗:' + eE.message); }

    // ---- ⑥登録完了サマリー(反映確認つき・13画面A42〜に表示) ----
    var inE = false, in03 = false;
    try {
      var shE2 = ss.getSheetByName('02_今日の営業指示');
      if (shE2 && shE2.getLastRow() >= 4){
        shE2.getRange(4, 17, shE2.getLastRow() - 3, 1).getDisplayValues().forEach(function(r0){ if (String(r0[0]).trim() === map.AF) inE = true; });
      }
    } catch (eF) {}
    try {
      var shA = ss.getSheetByName(SHEET_ACTION);
      if (shA) shA.getRange('AA2:AA400').getDisplayValues().forEach(function(r0){ if (String(r0[0]).trim() === map.AF) in03 = true; });
    } catch (eG) {}
    var sh13 = ss.getSheetByName(LE_SHEET);
    try {
      sh13.getRange('A42:J52').clearContent();
      var sm = [
        ['✅ 登録完了: 01_顧客ステータス管理の 行' + newRow + ' に追加しました（最終行に追加されます。上の方には出ません）'],
        ['顧客名: ' + map.name + ' ／ 電話: ' + map.phone + ' ／ 媒体: ' + map.media + ' ／ 担当: ' + map.staff],
        ['02_今日の営業指示: ' + (inE ? '反映済み（リストに表示されています）' : '⚠未反映（P=' + Utilities.formatDate(map.P, 'Asia/Tokyo', 'yyyy/MM/dd') + 'が未来日の場合は当日になると表示されます）')],
        ['03_顧客対応画面: ' + (in03 ? '選択可能（B5の顧客選択に出ています）' : '⚠候補未反映（メニュー②を再実行せず、そのままお知らせください）')],
        ['06_対応ログ: ' + (logRow6 ? '行' + logRow6 + 'に「手動テキスト登録」を記録済み' : '記録済み（行番号取得失敗）')],
        ['Google連絡先: 未登録です。必要ならメニュー「📝反響登録」→③連絡先登録プレビュー→④連絡先登録 を実行してください'],
        ['後処理: ' + post.join('・')]
      ];
      sh13.getRange(42, 1, sm.length, 1).setValues(sm);
      sh13.getRange(42, 1).setFontWeight('bold').setFontColor('#1f3a6e');
    } catch (eH) {}
    // 【2026-07-12 フェーズ2安全対策】13画面statusセルは補助表示。失敗しても登録/06/自動更新/toast/returnを止めない。
    var statusUpdateWarning = '';
    try {
      sh13.getRange(LE_CELL.status).setValue('✅登録済み 01行' + newRow + '・02営業指示' + (inE ? '反映' : '未反映') + '・03候補' + (in03 ? '可' : '未') + ' / ' + map.AF);
    } catch (eS) {
      statusUpdateWarning = '13画面の完了表示のみ更新できませんでした。';   // throwし直さない。以降の処理は継続
    }
    // ※完了トーストと戻り値は DocumentLock 解放後に行う（3分割の自動更新結果を反映し、トースト重複も避けるため）
  } finally { lock.releaseLock(); }   // ここで DocumentLock を完全解放

  // ---- 【2026-07-12 フェーズ2】DocumentLock 解放後: 登録成功時だけ 本日対応3分割 を自動更新 ----
  //   ロックのネスト禁止: refreshTodaySplitAutomatically_20260712 は内部で ScriptLock→(コア内)
  //   DocumentLock を取得するため、必ず上の finally で lock を解放した後にだけ呼ぶ。
  //   3分割更新の失敗は登録の成否に影響させない（01/06はロールバックしない・例外はthrowしない）。
  var splitResult = null;
  if (registrationSucceeded){
    splitResult = refreshTodaySplitAutomatically_20260712();   // 設計上、例外は投げ返さず結果オブジェクトを返す
  }

  // 完了メッセージ（登録完了＋3分割更新状況を1つのトーストに統合・重複なし）
  var doneMsg;
  if (splitResult && splitResult.ok === true && splitResult.deferred === false){
    doneMsg = '顧客登録と本日対応3分割の更新が完了しました。';
  } else if (splitResult && splitResult.deferred === true){
    doneMsg = '顧客登録は完了しました。本日対応3分割の更新は保留中です。次回の自動更新または手動更新で反映されます。';
  } else if (splitResult && splitResult.ok === false){
    doneMsg = '顧客登録は完了しましたが、本日対応3分割の更新に失敗しました。顧客情報と対応ログは正常に登録されています。';
  } else {
    doneMsg = '顧客登録が完了しました。';   // 念のため(自動更新未実行時)
  }
  ss.toast(doneMsg + (statusUpdateWarning ? 'ただし、' + statusUpdateWarning : '') + '（01行' + newRow + '/06行' + logRow6 + '・詳細は13画面A42）', '反響登録', 12);
  return { row: newRow, key: map.AF, post: post, inE: inE, in03: in03, logRow6: logRow6, split: splitResult };
}

/**
 * 02_本日処理進捗の軽量再生成(営業指示×06今日分の突合・運用改善パックと同レイアウト)。
 */
function leRebuildTodayProgress_(ss){
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var today = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd');
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var shE = ss.getSheetByName('02_今日の営業指示');
  if (!shE || shE.getLastRow() < 4) return;
  var eRows = shE.getRange(4, 1, shE.getLastRow() - 3, 17).getDisplayValues()
    .map(function(r){ return { pri: nz(r[0]), cls: nz(r[1]), name: nz(r[2]), phone: nz(r[3]), todo: nz(r[4]), means: nz(r[5]), P: nz(r[8]), staff: nz(r[9]), idle: nz(r[14]), key: nz(r[16]) }; })
    .filter(function(x){ return x.key; });
  var sh6 = ss.getSheetByName(SHEET_LOG);
  var doneMap = {};
  if (sh6 && sh6.getLastRow() >= 2){
    sh6.getRange(2, 1, sh6.getLastRow() - 1, 15).getDisplayValues().forEach(function(r){
      if (nz(r[0]).indexOf(today) !== 0) return;
      var k = nz(r[14]);
      if (!k) return;
      var memo = nz(r[8]);
      var pf = (memo.indexOf('実施:') === 0) ? memo.split(' / ')[0] : '';
      var e = (doneMap[k] = doneMap[k] || { acts: [], staff: nz(r[1]) });
      e.acts.push(nz(r[5]) + (pf ? '(' + pf + ')' : ''));
    });
  }
  var done = eRows.filter(function(x){ return doneMap[x.key]; });
  var undone = eRows.filter(function(x){ return !doneMap[x.key]; });
  var rate = eRows.length ? Math.round(done.length * 1000 / eRows.length) / 10 : 0;
  var byCls = {}, byStaff = {};
  eRows.forEach(function(x){
    var c = (byCls[x.cls] = byCls[x.cls] || { t: 0, d: 0 }); c.t++; if (doneMap[x.key]) c.d++;
    var s = (byStaff[x.staff || '(未設定)'] = byStaff[x.staff || '(未設定)'] || { t: 0, d: 0 }); s.t++; if (doneMap[x.key]) s.d++;
  });
  var shP = ss.getSheetByName('02_本日処理進捗');
  if (!shP) shP = ss.insertSheet('02_本日処理進捗'); else shP.clearContents();
  var pr = 1, output = [];
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); Array.prototype.push.apply(output,nn); pr += nn.length; };
  w([['本日処理進捗(営業指示×06ログ突合)', '更新: ' + stamp, '対象' + eRows.length + '件', '処理済' + done.length + '件', '未処理' + undone.length + '件', '処理率' + rate + '%']]);
  w([['']]);
  w([['― 区分別 ―', '対象', '処理済', '未処理', '処理率']]);
  Object.keys(byCls).forEach(function(k){ var c = byCls[k]; w([[k, c.t, c.d, c.t - c.d, (c.t ? Math.round(c.d * 1000 / c.t) / 10 : 0) + '%']]); });
  w([['']]);
  w([['― 担当者別 ―', '対象', '処理済', '未処理', '処理率']]);
  Object.keys(byStaff).forEach(function(k){ var c = byStaff[k]; w([[k, c.t, c.d, c.t - c.d, (c.t ? Math.round(c.d * 1000 / c.t) / 10 : 0) + '%']]); });
  w([['']]);
  w([['― 処理済(本日実施内容) ―']]);
  w([['顧客名', '実施内容(06ログ)', '担当者']]);
  if (done.length) done.forEach(function(x){ w([[x.name, doneMap[x.key].acts.join('・'), doneMap[x.key].staff]]); }); else w([['(まだなし)']]);
  w([['']]);
  w([['― 未処理一覧 ―']]);
  w([['優先', '指示区分', '顧客名', '電話', '今日やること', '推奨手段', '担当者', '次回対応日', '放置日数', '03で選ぶ顧客キー']]);
  if (undone.length){
    var uRows = undone.map(function(x){ return [x.pri, x.cls, x.name, x.phone, x.todo, x.means, x.staff, x.P, x.idle, x.key]; });
    w(uRows);
  } else w([['(全件処理済み)']]);
  const width = Math.max.apply(null,output.map(function(r){return r.length;}));
  const values = output.map(function(r){while(r.length<width)r.push('');return r;});
  shP.getRange(1,4,values.length,1).setNumberFormat('@');
  shP.getRange(1,1,values.length,width).setValues(values);
  try { shP.setFrozenRows(1); } catch (e) {}
}

/* ============================================================
 * ⑥ Google連絡先(ふりがな対応upsert)
 * ========================================================== */
/** People API names用のふりがな注入(既存displayNameは保持)。 */
function leContactNote_(map){
  var lines = [typeof GC_NOTE_MARKER !== 'undefined' ? GC_NOTE_MARKER : '―ハウステイト売却反響―'];
  lines.push('ハウステイト売却反響');
  if (map.media) lines.push('媒体: ' + map.media);
  if (map.AE) lines.push('管理番号: ' + map.AE);
  if (map.address) lines.push('査定対象物件住所: ' + map.address);
  if (map.clientAddress && map.clientAddress !== map.address) lines.push('依頼者住所: ' + map.clientAddress);
  if (map.reason) lines.push('売却理由: ' + map.reason);
  if (map.L12) lines.push('査定方法: ' + map.L12);
  if (map.AH) lines.push('物件状況: ' + map.AH);
  var t = (map.AK.match(/連絡が取れやすい時間帯=([^\/]+)/) || [])[1];
  if (t) lines.push('連絡希望時間: ' + String(t).trim());
  return lines.join('\n');
}

function leContactPlanFromLead_(ss){
  var sh = ss.getSheetByName(LE_SHEET);
  if (!sh) throw new Error('[中止] ' + LE_SHEET + ' がありません');
  var media = String(sh.getRange(LE_CELL.media).getDisplayValue()).trim();
  var staff = String(sh.getRange(LE_CELL.staff).getDisplayValue()).trim();
  var p = leParse_(sh.getRange(LE_CELL.text).getValue());
  var map = leMapping01_(ss, p.fields, media, staff);
  var kana = leSplitKana_(map.furigana, map.name);
  var f = { name: map.name, phone: map.phone, email: map.email, address: map.address, reason: map.reason, media: map.media, reactionId: map.AE, receiveDate: map.receiveDay };
  var existing = findExistingGoogleContact_(map.phone, map.email);
  return { map: map, f: f, kana: kana, existing: existing };
}

function previewContactUpsertFromLead_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var plan = leContactPlanFromLead_(ss);
  var sh = ss.getSheetByName(LE_SHEET);
  var lines = [['―連絡先登録プレビュー(未実行)―', '']];
  lines.push(['表示名', gcContactLabel_(plan.f)]);
  lines.push(['電話(文字列・0保持)', plan.map.phone]);
  lines.push(['メール', plan.map.email || '(なし)']);
  lines.push(['ふりがな', plan.kana ? (plan.kana.sei ? '姓かな=' + plan.kana.sei + ' / 名かな=' + plan.kana.mei : '全体かな=' + plan.kana.whole) : '(なし)']);
  lines.push(['既存連絡先', plan.existing ? '既存あり(' + plan.existing.resourceName + ')→不足のみ補完・氏名/電話は上書きしない' : 'なし→新規作成']);
  lines.push(['メモ', leContactNote_(plan.map).replace(/\n/g, ' | ')]);
  var start = 42;
  sh.getRange(start, LE_RESULT_COL, 20, 2).clearContent();
  sh.getRange(start, LE_RESULT_COL + 1, lines.length, 1).setNumberFormat('@');
  sh.getRange(start, LE_RESULT_COL, lines.length, 2).setValues(lines);
  ss.toast('連絡先プレビューを13画面の解析結果エリア下段に表示(登録はメニュー④)', '反響登録', 6);
  return plan;
}

function upsertContactFromLead_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  assertPeopleApi_();
  var sh = ss.getSheetByName(LE_SHEET);
  var st = String(sh.getRange(LE_CELL.status).getDisplayValue());
  if (st.indexOf('✅登録済み') !== 0) throw new Error('[中止] 01への登録が完了していません(状態=' + st + ')。メニュー②の後に実行してください');
  var plan = leContactPlanFromLead_(ss);
  var kana = plan.kana, f = plan.f, map = plan.map;

  if (plan.existing && plan.existing.resourceName){
    // 既存: 不足のみ補完(氏名・既存電話は上書きしない/ふりがなは空欄のみ補完/メール空欄なら追加/メモはブロック差替)
    var person = People.People.get(plan.existing.resourceName, { personFields: 'names,emailAddresses,phoneNumbers,biographies,metadata' });
    var body = { etag: person.etag }, up = [];
    var n0 = (person.names && person.names[0]) || {};
    var hasKana = !!(n0.phoneticFamilyName || n0.phoneticGivenName || n0.phoneticFullName);
    if (kana && !hasKana){
      var nn = {};
      Object.keys(n0).forEach(function(k){ if (k !== 'metadata') nn[k] = n0[k]; });   // 既存表示名を完全保持
      if (kana.sei){ nn.phoneticFamilyName = kana.sei; nn.phoneticGivenName = kana.mei; }
      else nn.phoneticFullName = kana.whole;
      body.names = [nn]; up.push('names');
    }
    var em = gcCleanEmail_(f.email);
    if (em && !(person.emailAddresses || []).some(function(e){ return String(e.value || '').toLowerCase() === em.toLowerCase(); })){
      body.emailAddresses = (person.emailAddresses || []).concat([{ value: em }]); up.push('emailAddresses');
    }
    if (gcPhoneValid_(f.phone)){
      var t10 = gcLast10_(gcPhoneDigits_(f.phone));
      if (!(person.phoneNumbers || []).some(function(pp){ return gcLast10_(gcPhoneDigits_(pp.value)) === t10; })){
        body.phoneNumbers = (person.phoneNumbers || []).concat([{ value: f.phone, type: 'mobile' }]); up.push('phoneNumbers');
      }
    }
    var oldBio = (person.biographies && person.biographies.length) ? String(person.biographies[0].value || '') : '';
    var marker = typeof GC_NOTE_MARKER !== 'undefined' ? GC_NOTE_MARKER : '―ハウステイト売却反響―';
    var block = leContactNote_(map);
    var newBio = oldBio.indexOf(marker) >= 0 ? oldBio.slice(0, oldBio.indexOf(marker)).replace(/\s+$/, '') : oldBio.replace(/\s+$/, '');
    body.biographies = [{ value: (newBio ? newBio + '\n\n' : '') + block, contentType: 'TEXT_PLAIN' }]; up.push('biographies');
    if (!up.length){ ss.toast('既存連絡先に不足なし(何も変更しませんでした)', '連絡先', 6); return { action: 'no-change' }; }
    var updated = People.People.updateContact(body, plan.existing.resourceName, { updatePersonFields: up.join(','), personFields: 'names' });
    ss.toast('既存連絡先を補完(' + up.join(',') + ')。氏名・既存電話は不変', '連絡先', 8);
    return { action: 'updated', resourceName: updated.resourceName, fields: up };
  }
  // 新規作成(表示名=既存フォーマット+ふりがな)
  var personNew = gcBuildPersonResource_(f);
  if (kana){
    if (kana.sei){ personNew.names[0].phoneticFamilyName = kana.sei; personNew.names[0].phoneticGivenName = kana.mei; }
    else personNew.names[0].phoneticFullName = kana.whole;
  }
  personNew.biographies = [{ value: leContactNote_(map), contentType: 'TEXT_PLAIN' }];
  var created = People.People.createContact(personNew, { personFields: 'names,phoneNumbers' });
  ss.toast('連絡先を新規作成: ' + gcDisplayName_(created), '連絡先', 8);
  return { action: 'created', resourceName: created.resourceName };
}

function clearLeadTextEntry_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(LE_SHEET);
  if (!sh) return;
  sh.getRange(LE_CELL.text).clearContent();
  sh.getRange(2, LE_RESULT_COL, 60, 2).clearContent();
  sh.getRange(2, LE_WARN_COL, 60, 1).clearContent();
  sh.getRange(2, LE_DUP_COL, 60, 5).clearContent();
  sh.getRange('A42:J52').clearContent();   // 登録結果サマリーもクリア
  sh.getRange(LE_CELL.status).setValue('未解析');
  ss.toast('入力をクリアしました(媒体・担当者は保持)', '反響登録', 4);
}

/* ============================================================
 * ⑦ 既存顧客のふりがな未反映診断(読み取りのみ)
 * ========================================================== */
var LE_DIAG_MEDIA = ['イエウール', 'おうちクラベル', '住まいステップ', '手動登録', 'その他'];
var LE_DIAG_MAX = 120;

/** 取込ログ系シートから 電話下10桁→フリガナ の対応表を作る(全シート走査・読み取りのみ)。 */
function leFuriganaMapFromLogs_(ss){
  var map = {};
  ss.getSheets().forEach(function(s){
    var lr = s.getLastRow(), lc = s.getLastColumn();
    if (lr < 2 || lc < 3) return;
    var name = s.getName();
    if (!/取込|反響|確認/.test(name)) return;
    var probe = s.getRange(1, 1, Math.min(lr, 8), lc).getDisplayValues();
    for (var hr = 0; hr < probe.length; hr++){
      var head = probe[hr].map(function(h){ return String(h).trim(); });
      var cf = head.indexOf('フリガナ'), cp = head.indexOf('電話番号');
      if (cf < 0 || cp < 0) continue;
      var data = s.getRange(hr + 2, 1, lr - hr - 1, Math.max(cf, cp) + 1).getDisplayValues();
      data.forEach(function(r){
        var tel = String(r[cp] || '').replace(/[^0-9]/g, '');
        var fu = String(r[cf] || '').trim();
        if (tel.length >= 10 && fu && !map[tel.slice(-10)]) map[tel.slice(-10)] = { furigana: fu, src: name };
      });
      break;
    }
  });
  return map;
}

function previewContactsPhoneticBackfill_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  assertPeopleApi_();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var outName = '99_連絡先ふりがな未反映診断_' + stamp;
  if (ss.getSheetByName(outName)) throw new Error('[中止] 同名シートあり: ' + outName);

  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var lastCol = sh1.getLastColumn();
  var header = sh1.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(function(h){ return String(h).trim(); });
  var cFu = header.indexOf(LE_OPT_COLS.furigana) + 1;       // 01にフリガナ列があれば使う
  var cCa = header.indexOf(LE_OPT_COLS.clientAddress) + 1;
  var logMap = leFuriganaMapFromLogs_(ss);

  var data = sh1.getRange(2, 1, sh1.getLastRow() - 1, lastCol).getDisplayValues();
  var cands = [];
  data.forEach(function(r, i){
    var name = String(r[COL.customerName - 1] || '').trim();
    var tel = String(r[COL.phone - 1] || '').replace(/[^0-9]/g, '');
    var media = String(r[COL.media - 1] || '').trim();
    if (!name || tel.length < 10) return;
    if (LE_DIAG_MEDIA.indexOf(media) < 0) return;
    var fu = cFu > 0 ? String(r[cFu - 1] || '').trim() : '';
    var src = fu ? '01フリガナ列' : '';
    if (!fu){ var hit = logMap[tel.slice(-10)]; if (hit){ fu = hit.furigana; src = hit.src; } }
    cands.push({ row: i + 2, name: name, tel: tel, telDisp: String(r[COL.phone - 1] || ''), mail: String(r[COL.email - 1] || '').trim(), media: media, addr: String(r[COL.address - 1] || '').trim(), caddr: cCa > 0 ? String(r[cCa - 1] || '').trim() : '', furigana: fu, fuSrc: src });
  });
  var capped = cands.length > LE_DIAG_MAX;
  if (capped) cands = cands.slice(0, LE_DIAG_MAX);

  gcWarmupSearch_();
  Utilities.sleep(2000);
  var rows = [], counts = { A_OK: 0, B_MISSING_PHONETIC: 0, C_NO_CONTACT: 0, D_DUPLICATE_CONTACTS: 0, E_NO_FURIGANA_IN_01: 0, F_MANUAL: 0 };
  cands.forEach(function(c){
    var judge = '', dispName = '', hasKana = '', plan = '', auto = '', manual = '';
    var results = [];
    try {
      var res = People.People.searchContacts({ query: c.tel.slice(-10), readMask: 'names,phoneNumbers,metadata' });
      results = ((res && res.results) || []).filter(function(x){
        return ((x.person && x.person.phoneNumbers) || []).some(function(p){ return gcLast10_(gcPhoneDigits_(p.value)) === c.tel.slice(-10); });
      });
    } catch (e){ judge = 'F_MANUAL'; manual = '検索エラー: ' + String(e && e.message).slice(0, 60); }
    Utilities.sleep(300);
    if (!judge){
      if (!c.furigana){ judge = 'E_NO_FURIGANA_IN_01'; manual = 'フリガナの出所がない(01列なし・取込ログにもなし)'; }
      else if (results.length === 0){ judge = 'C_NO_CONTACT'; plan = '連絡先を新規作成(氏名+ふりがな+電話+メモ)'; auto = '可(新規作成)'; }
      else if (results.length >= 2){ judge = 'D_DUPLICATE_CONTACTS'; manual = '同一電話で' + results.length + '件。統合禁止のため手動判断'; dispName = results.map(function(x){ return gcDisplayName_(x.person); }).join(' / '); }
      else {
        var n0 = ((results[0].person || {}).names || [])[0] || {};
        dispName = gcDisplayName_(results[0].person);
        var kanaExists = !!(n0.phoneticFamilyName || n0.phoneticGivenName || n0.phoneticFullName);
        hasKana = kanaExists ? 'あり' : 'なし';
        if (kanaExists){ judge = 'A_OK'; }
        else {
          judge = 'B_MISSING_PHONETIC';
          var k = leSplitKana_(c.furigana, c.name);
          plan = 'namesにふりがな追加のみ(' + (k.sei ? '姓かな=' + k.sei + '/名かな=' + k.mei : '全体かな=' + k.whole) + ')。表示名・電話・メールは不変';
          auto = '可(空欄補完のみ)';
        }
      }
    }
    counts[judge] = (counts[judge] || 0) + 1;
    rows.push([c.row, c.name, c.furigana, c.telDisp, c.mail, c.media, c.addr, c.caddr, results.length ? 'あり(' + results.length + ')' : 'なし', dispName, hasKana, judge === 'B_MISSING_PHONETIC' ? 'ふりがな補完' : judge === 'C_NO_CONTACT' ? '新規作成' : '', plan, auto, manual || (c.fuSrc ? '出所=' + c.fuSrc : '')]);
  });

  var out = ss.insertSheet(outName);
  out.getRange(1, 1, 1, 4).setValues([['連絡先ふりがな未反映診断(読み取りのみ・更新はしていない)', '生成: ' + stamp, '対象' + rows.length + '件' + (capped ? '(上限' + LE_DIAG_MAX + 'で打切・残あり)' : ''), Object.keys(counts).map(function(k){ return k + ':' + counts[k]; }).join(' / ')]]).setFontWeight('bold');
  out.getRange(2, 1, 1, 15).setValues([['行', '顧客名', 'フリガナ', '電話番号', 'メール', '媒体', '査定対象物件住所', '依頼者住所', '連絡先存在', '連絡先表示名', 'ふりがな有無', '更新推奨', '更新内容案', '自動更新可否', '手動判断理由/出所']]).setFontWeight('bold');
  if (rows.length){
    out.getRange(3, 4, rows.length, 1).setNumberFormat('@');
    out.getRange(3, 1, rows.length, 15).setValues(rows);
  }
  try { out.setFrozenRows(2); } catch (e) {}
  return { sheet: outName, counts: counts, total: rows.length, capped: capped };
}

/** ふりがな補完の本実行(別承認)。診断シートのP1セルに「承認: はい」が必要。 */
function applyContactsPhoneticBackfill_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var diag = null;
  ss.getSheets().forEach(function(s){ if (s.getName().indexOf('99_連絡先ふりがな未反映診断_') === 0) diag = (!diag || s.getName() > diag.getName()) ? s : diag; });
  if (!diag) throw new Error('[中止] 診断シートがありません。先にpreviewContactsPhoneticBackfill_20260707を実行');
  if (String(diag.getRange('P1').getDisplayValue()).trim() !== '承認: はい'){
    throw new Error('[中止] 本実行にはボス承認が必要です。' + diag.getName() + ' のP1に「承認: はい」と入力してから再実行してください(今回は何も更新していません)');
  }
  throw new Error('[中止] 本実行ロジックは承認後に有効化します(2026-07-07設計時点では安全のため未実装)。診断のB_MISSING_PHONETIC行に対しnames空欄補完のみを行う設計です');
}
