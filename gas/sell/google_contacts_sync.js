/*****************************************************************
 * google_contacts_sync.gs
 * Google連絡先（People API）同期機能
 *
 *  01_顧客ステータス管理 の顧客（氏名C / 電話D / メールE / 住所F）を
 *  Google連絡先（People API）へ登録・更新する。
 *  ※ 旧 ContactsApp は使用しない。People API（高度なGoogleサービス）のみ。
 *
 *  公開関数（メニューから呼ぶ）:
 *    - gcCreateColumns                         同期用の列を作成（01の右端に追加）
 *    - previewGoogleContactFromSelectedRow     選択行(01)の登録内容プレビュー（書込なし）
 *    - syncGoogleContactFromSelectedRow        選択行(01)をGoogle連絡先へ登録/更新
 *    - previewGoogleContactFromActionCustomer  03で選択中の顧客のプレビュー（書込なし）
 *    - syncGoogleContactFromActionCustomer     03で選択中の顧客を登録/更新
 *
 *  書き込み関数（固定列番号は使わず、毎回ヘッダー名で列を特定して書く）:
 *    - ensureGoogleContactColumns_        同期7列を保証して列番号を返す（冪等）
 *    - writeGcResult_                     結果(ID/URL/同期状態/最終同期日時/同期エラー)を書く
 *    - writeGcPreview_                    プレビュー(同期プレビュー/同期対象判定)を書く
 *    - findExistingGoogleContact_         電話/メールで既存連絡先を検索
 *    - upsertGoogleContactFromStatusRow_  顧客1件分を作成/更新
 *    - assertPeopleApi_                   People API 有効性チェック
 *
 *  安全方針:
 *    - 01の既存列は読むだけ。書込むのは新設の同期7列のみ。
 *      列は固定番号(AG等)ではなく、毎回1行目ヘッダーを読み「ヘッダー名」で特定する。
 *      不足列だけ現在の最終列の右へ追加し、既存列の位置・データは動かさない/消さない。
 *    - 03_顧客対応画面 へは一切書き込まない（顧客の解決は読み取りのみ）。
 *    - 列番号・シート名・顧客解決ロジックは コード.js の
 *      COL / SHEET_STATUS / SHEET_ACTION / ACTION_CELL /
 *      resolveCustomerDisplayToFullKey_ を再利用する（再定義しない）。
 *****************************************************************/

/* ===== 同期用の追加列（7列）。ヘッダー名は厳密一致で使用（固定列番号は使わない） ===== */
var GC_COLUMNS = {
  resourceName: 'Google連絡先ID',
  url:          'Google連絡先URL',
  syncStatus:   'Google連絡先同期状態',
  syncedAt:     'Google連絡先最終同期日時',
  syncError:    'Google連絡先同期エラー',
  preview:      'Google連絡先同期プレビュー',
  target:       'Google連絡先同期対象判定'
};
/* 列の並び順（左→右）。不足分はこの順で「最終列の右」に追加する。 */
var GC_COLUMN_ORDER = ['resourceName', 'url', 'syncStatus', 'syncedAt', 'syncError', 'preview', 'target'];

/* 連絡先メモ（biography）に入れる識別マーカー。再同期時はこのブロックだけ差し替える。 */
var GC_NOTE_MARKER = '【ハウステイト追客】';

/* 01台帳のふりがな列。列位置は変わり得るためヘッダー名で解決する。 */
var GC_FURIGANA_HEADER = 'フリガナ';
var GC_FURIGANA_COL_CACHE = 0;

/* ===== 一括同期の上限（定数で管理：将来ここだけ変えれば調整可） ===== */
var GC_BULK_SYNC_LIMIT    = 20;     // 1回の実行で「登録・更新」するPeople API件数の上限
var GC_BULK_PREVIEW_LIMIT = 180;    // 1回の実行で「プレビュー更新」する行数の上限
var GC_BULK_TIME_GUARD_MS = 270000; // 実行時間ガード（約4.5分）。超えそうなら上限未満でも安全終了

/* ===== 自動同期（時間トリガーで少量ずつ）の設定。20件/180件の定数とは別管理 ===== */
var GC_AUTO_SYNC_LIMIT           = 5;    // 1回の自動処理で登録・更新する最大件数
var GC_AUTO_SYNC_TRIGGER_MINUTES = 30;   // 時間トリガーの周期（分）。everyMinutesの有効値は 1/5/10/15/30
var GC_AUTO_SYNC_FN              = 'gcAutoSyncNewUnregistered';  // トリガーのハンドラ関数名

/* ============================================================
 * 公開関数（メニュー）
 * ========================================================== */

/** 同期用の7列を 01 のヘッダーに用意する（既存があれば再利用・不足分のみ最終列の右へ追加）。 */
function gcCreateColumns(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var cols = ensureGoogleContactColumns_();
  var parts = GC_COLUMN_ORDER.map(function(key){
    return GC_COLUMNS[key] + '(' + gcColLetter_(cols[key]) + ')';
  });
  ss.toast('同期列(7列)を用意しました: ' + parts.join(' / '), 'Google連絡先 同期列', 10);
}

/** 01でいま選択している行の「登録プレビュー」（Google連絡先には書き込まない）。 */
function previewGoogleContactFromSelectedRow(){
  gcPreview_(gcGetSelectedStatusRow_());
}

/** 01でいま選択している行を Google連絡先へ登録/更新する。 */
function syncGoogleContactFromSelectedRow(){
  gcSync_(gcGetSelectedStatusRow_());
}

/** 03_顧客対応画面 で選択中の顧客の「登録プレビュー」（書き込まない）。 */
function previewGoogleContactFromActionCustomer(){
  gcPreview_(gcGetActionCustomerRow_());
}

/** 03_顧客対応画面 で選択中の顧客を Google連絡先へ登録/更新する。 */
function syncGoogleContactFromActionCustomer(){
  gcSync_(gcGetActionCustomerRow_());
}

/* ============================================================
 * 同期列の保証
 * ========================================================== */

/**
 * 同期用の7列を保証し、各キー→列番号(1始まり)の対応を返す。
 *  仕様:
 *    - 01_顧客ステータス管理 の1行目ヘッダーを読む。
 *    - 同名ヘッダーが既にあれば、その列を再利用（重複追加しない＝冪等）。
 *    - 足りないヘッダーだけ「現在の最終列の右」へ順に追加する。
 *    - 既存列の位置は動かさない。既存データは消さない。固定列番号(AG等)は使わない。
 */
function ensureGoogleContactColumns_(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_STATUS);
  if (!sh) throw new Error('シートが見つかりません: ' + SHEET_STATUS);

  var lastCol = Math.max(sh.getLastColumn(), 1);
  var header  = sh.getRange(1, 1, 1, lastCol).getValues()[0];

  function findCol(name){
    for (var i = 0; i < header.length; i++){
      if (String(header[i] == null ? '' : header[i]).trim() === name) return i + 1;
    }
    return 0;
  }

  // 既存ヘッダー名から列を解決（あれば再利用）。
  var cols = {};
  GC_COLUMN_ORDER.forEach(function(key){ cols[key] = findCol(GC_COLUMNS[key]); });

  // 不足分だけ「現在の最終列の右」へ追加。既存列は動かさない・消さない。
  var nextCol = sh.getLastColumn() + 1;
  GC_COLUMN_ORDER.forEach(function(key){
    if (!cols[key]){
      sh.getRange(1, nextCol).setValue(GC_COLUMNS[key]).setFontWeight('bold');
      cols[key] = nextCol;
      nextCol++;
    }
  });
  return cols;
}

/* ============================================================
 * People API
 * ========================================================== */

/** People API（高度なGoogleサービス）が使える状態か確認する。 */
function assertPeopleApi_(){
  if (typeof People === 'undefined' || !People || !People.People){
    throw new Error(
      'People API（高度なGoogleサービス）が有効になっていません。\n' +
      'appsscript.json への People 追加を clasp push 後、Apps Scriptエディタを開き直し、\n' +
      '初回実行時の承認（連絡先へのアクセス）を許可してください。'
    );
  }
}

/**
 * 電話番号・メールアドレスで既存のGoogle連絡先を検索する。
 *  - メール一致を最優先、次に電話番号（下10桁）一致。
 *  - 氏名のみの一致では「既存」と判定しない（誤マージ防止）。
 *  返り値: { resourceName } または null
 */
function findExistingGoogleContact_(phone, email){
  assertPeopleApi_();
  var emailNorm   = gcCleanEmail_(email).toLowerCase();
  var phoneDigits = gcPhoneValid_(phone) ? gcPhoneDigits_(phone) : '';
  if (!emailNorm && !phoneDigits) return null;

  gcWarmupSearch_();  // searchContacts はキャッシュのウォームアップが要る

  function searchOnce(q){
    if (!q) return [];
    try {
      var res = People.People.searchContacts({
        query: q,
        readMask: 'names,emailAddresses,phoneNumbers,metadata'
      });
      return (res && res.results) ? res.results : [];
    } catch (e){ return []; }
  }

  if (emailNorm){
    var hit = gcMatchByEmail_(searchOnce(emailNorm), emailNorm);
    if (hit) return hit;
  }
  if (phoneDigits){
    var hit2 = gcMatchByPhone_(searchOnce(phoneDigits), phoneDigits);
    if (hit2) return hit2;
  }
  return null;
}

/**
 * 顧客フィールド f を Google連絡先へ作成/更新する（安全な3段階・重複作成しない）。
 *   ① existingResourceName（シートのGoogle連絡先ID）があれば、そのIDを直接更新（検索しない）。
 *   ② 無ければ 電話番号・メールアドレス で検索し、見つかれば更新。
 *   ③ どちらも無ければ新規作成。
 *  返り値: { action:'created'|'updated', resourceName, displayName }
 */
function upsertGoogleContactFromStatusRow_(f, existingResourceName){
  assertPeopleApi_();
  if (!gcHasAnyData_(f)){
    throw new Error('氏名・電話・メールのいずれも有効な値がありません。');
  }

  // ① シートにGoogle連絡先IDがあれば、そのIDの連絡先を直接更新（検索せず・重複作成しない）。
  if (existingResourceName){
    var byId = gcUpdateContact_(existingResourceName, f);
    return { action: 'updated', resourceName: byId.resourceName, displayName: gcDisplayName_(byId) };
  }
  // ② IDが無ければ 電話番号・メールアドレス で既存連絡先を検索。
  var existing = findExistingGoogleContact_(f.phone, f.email);
  if (existing && existing.resourceName){
    var byKey = gcUpdateContact_(existing.resourceName, f);
    return { action: 'updated', resourceName: byKey.resourceName, displayName: gcDisplayName_(byKey) };
  }
  // ③ 見つからなければ新規作成。
  var created = People.People.createContact(
    gcBuildPersonResource_(f),
    { personFields: 'names,emailAddresses,phoneNumbers,addresses,biographies' }
  );
  return { action: 'created', resourceName: created.resourceName, displayName: gcDisplayName_(created) };
}

/** 既存連絡先を非破壊で更新（既存の名前/メール/電話/住所/メモは消さず、足りない分だけ足す）。 */
function gcUpdateContact_(resourceName, f){
  var person = People.People.get(resourceName, {
    personFields: 'names,emailAddresses,phoneNumbers,addresses,biographies,metadata'
  });
  var body = { etag: person.etag };
  var updateFields = [];

  // 表示名: 短縮フォーマットへ更新（このツールが作る連絡先のため、表示名は新フォーマットで上書きする）
  body.names = [gcNameObjectForContact_(f)];
  updateFields.push('names');

  // メール: 既存に同じメールが無ければ追加（既存は保持）
  var em = gcCleanEmail_(f.email);
  if (em){
    var emails = (person.emailAddresses || []).slice();
    var hasEmail = emails.some(function(e){
      return String(e.value || '').trim().toLowerCase() === em.toLowerCase();
    });
    if (!hasEmail){ emails.push({ value: em }); body.emailAddresses = emails; updateFields.push('emailAddresses'); }
  }

  // 電話: 既存に同じ番号(下10桁)が無ければ追加（既存は保持）
  if (gcPhoneValid_(f.phone)){
    var phones = (person.phoneNumbers || []).slice();
    var target = gcLast10_(gcPhoneDigits_(f.phone));
    var hasPhone = phones.some(function(p){ return gcLast10_(gcPhoneDigits_(p.value)) === target; });
    if (!hasPhone){ phones.push({ value: f.phone, type: 'mobile' }); body.phoneNumbers = phones; updateFields.push('phoneNumbers'); }
  }

  // 住所: 既存に住所が無いときだけ追加
  if (f.address && (!person.addresses || !person.addresses.length)){
    body.addresses = [{ formattedValue: f.address, type: 'home' }];
    updateFields.push('addresses');
  }

  // メモ: 当ツールのブロックだけ差し替え（ユーザーのメモは保持）
  body.biographies = [{ value: gcMergeBiography_(person.biographies, f), contentType: 'TEXT_PLAIN' }];
  updateFields.push('biographies');

  return People.People.updateContact(body, resourceName, {
    updatePersonFields: updateFields.join(','),
    personFields: 'names,emailAddresses,phoneNumbers,addresses,biographies'
  });
}

/** 新規作成用の Person リソースを組み立てる。 */
function gcBuildPersonResource_(f){
  var person = {};
  // 短縮ラベルを姓・名へ構造化し、台帳のふりがなも People API の名前情報へ入れる。
  person.names = [gcNameObjectForContact_(f)];
  if (gcPhoneValid_(f.phone)) person.phoneNumbers = [{ value: f.phone, type: 'mobile' }];
  var em = gcCleanEmail_(f.email);
  if (em) person.emailAddresses = [{ value: em }];
  if (f.address) person.addresses = [{ formattedValue: f.address, type: 'home' }];
  person.biographies = [{ value: gcNoteText_(f), contentType: 'TEXT_PLAIN' }];
  return person;
}

/** 氏名文字列を日本語の順（姓→名）で分ける。空白が無い場合は姓として保持し、推測分割しない。 */
function gcSplitCustomerName_(name){
  var parts = String(name == null ? '' : name).replace(/　/g, ' ').trim().split(/\s+/).filter(String);
  return { family: parts[0] || '', given: parts.length >= 2 ? parts.slice(1).join(' ') : '' };
}

/** 台帳のフリガナを姓かな・名かなに分ける。区切りが無い場合は phoneticFullName として保持する。 */
function gcSplitCustomerKana_(furigana){
  var raw = String(furigana == null ? '' : furigana).replace(/　/g, ' ').trim();
  if (!raw) return null;
  var parts = raw.split(/\s+/).filter(String);
  if (parts.length >= 2) return { family: parts[0], given: parts.slice(1).join(''), full: raw.replace(/\s/g, '') };
  return { family: '', given: '', full: raw.replace(/\s/g, '') };
}

/** 01のヘッダー名から列番号を解決する（1実行内でキャッシュ）。 */
function gcStatusHeaderCol_(headerName){
  if (headerName === GC_FURIGANA_HEADER && GC_FURIGANA_COL_CACHE) return GC_FURIGANA_COL_CACHE;
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_STATUS);
  if (!sh) return 0;
  var header = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getDisplayValues()[0];
  var col = 0;
  for (var i = 0; i < header.length; i++){
    if (String(header[i] == null ? '' : header[i]).trim() === headerName){ col = i + 1; break; }
  }
  if (headerName === GC_FURIGANA_HEADER) GC_FURIGANA_COL_CACHE = col;
  return col;
}

/**
 * 既存の短縮表示ラベルを保ったまま、日本語の姓・名を正しい欄へ入れる。
 * 例: 【す】金田 蛯原｜10/28 → 姓「【す】金田」／名「蛯原｜10/28」。
 * フリガナに空白があれば姓かな・名かなへ分け、無ければ全体ふりがなとして検索可能にする。
 */
function gcNameObjectForContact_(f){
  var label = gcContactLabel_(f);
  var split = gcSplitCustomerName_(f.name);
  if (!split.family) return { unstructuredName: label };

  var nameText = String(f.name || '').trim();
  var idx = label.indexOf(nameText);
  var prefix = idx >= 0 ? label.slice(0, idx) : '';
  var suffix = idx >= 0 ? label.slice(idx + nameText.length) : '';
  var obj = { familyName: prefix + split.family };
  if (split.given || suffix) obj.givenName = split.given + suffix;

  var kana = gcSplitCustomerKana_(f.furigana);
  if (kana){
    if (kana.family && kana.given){
      obj.phoneticFamilyName = kana.family;
      obj.phoneticGivenName = kana.given;
    } else {
      obj.phoneticFullName = kana.full;
    }
  }
  return obj;
}

/** 旧呼出し互換。 */
function gcNameObject_(name){
  var split = gcSplitCustomerName_(name);
  if (!split.family) return { unstructuredName: String(name || '') };
  var obj = { familyName: split.family };
  if (split.given) obj.givenName = split.given;
  return obj;
}

/** 純粋関数の回帰テスト（連絡先・シートへは書き込まない）。 */
function gcTestNameAndFurigana20261030(){
  var a = gcNameObjectForContact_({ name:'金田 蛯原', furigana:'かねだ えびはら', media:'住まいステップ', address:'京都市西京区', receiveDate:'2026/10/28' });
  var b = gcNameObjectForContact_({ name:'矢部 飛鳥', furigana:'やべあすか', media:'イエウール', address:'京都市西京区', receiveDate:'2026/07/04' });
  var ok = a.familyName.indexOf('金田') >= 0 && a.givenName.indexOf('蛯原') === 0 && a.phoneticFamilyName === 'かねだ' && a.phoneticGivenName === 'えびはら' && b.phoneticFullName === 'やべあすか';
  if (!ok) throw new Error('姓名・ふりがな構造化テストに失敗: ' + JSON.stringify({a:a, b:b}));
  Logger.log(JSON.stringify({ ok:true, spaced:a, unspaced:b }));
  return { ok:true, spaced:a, unspaced:b };
}

/** メモ本文（識別マーカー＋媒体/反響ID/売却理由/物件住所）。 */
function gcNoteText_(f){
  var lines = [GC_NOTE_MARKER];
  if (f.media)      lines.push('媒体: ' + f.media);
  var md = gcReceiveDateMd_(f.receiveDate);
  if (md)           lines.push('受付日: ' + md);
  if (f.reactionId) lines.push('反響ID: ' + f.reactionId);
  if (f.reason)     lines.push('売却理由: ' + f.reason);
  if (f.address)    lines.push('物件住所: ' + f.address);
  return lines.join('\n');
}

/** 既存メモから当ツールのブロックを除去し、最新ブロックを末尾に付け直す。 */
function gcMergeBiography_(biographies, f){
  var existing = (biographies && biographies.length) ? String(biographies[0].value || '') : '';
  var block = gcNoteText_(f);
  if (!existing) return block;
  var idx = existing.indexOf(GC_NOTE_MARKER);
  if (idx >= 0){
    var before = existing.slice(0, idx).replace(/\s+$/, '');
    return (before ? before + '\n\n' : '') + block;
  }
  return existing.replace(/\s+$/, '') + '\n\n' + block;
}

/* ============================================================
 * 表示名フォーマット 【媒体略称】顧客名｜町名｜受付日
 * ========================================================== */

/** 連絡先の表示名ラベル(2026-07-07 新ルールへ本差替: 【媒体1文字】顧客名｜代表エリア｜M/D)。
 *  実装は contact_label_20260707.js の leContactLabel2_。
 *  ロールバック: return gcContactLabelOld_(f); に戻すだけ。 */
function gcContactLabel_(f){
  return leContactLabel2_(f);
}

/** 旧表示名ルール(【媒体2文字】顧客名｜町名フル｜M/D)。ロールバック用に保存。 */
function gcContactLabelOld_(f){
  var label = '【' + gcMediaAbbr_(f.media) + '】' + gcDisplayCustomerName_(f) + '｜' + gcTownName_(f.address);
  var md = gcReceiveDateMd_(f.receiveDate);
  return md ? (label + '｜' + md) : label;
}

/** 媒体名 → 略称（完全一致がなくても部分一致で判定。該当なしは「売反」）。 */
function gcMediaAbbr_(media){
  var m = String(media == null ? '' : media);
  if (m.indexOf('イエ') >= 0) return 'イエ';                          // イエ / イエウール
  if (m.indexOf('住まい') >= 0 || m.indexOf('ステップ') >= 0) return '住ま';
  if (m.indexOf('クラベル') >= 0 || /SRE/i.test(m)) return 'クラ';    // おうちクラベル / SRE
  return '売反';
}

/** 顧客名（空欄ならメール/電話から仮名を作る。※連絡先表示名にのみ使用。alert/toast/logには出さない）。 */
function gcDisplayCustomerName_(f){
  if (f.name) return f.name;
  var em = gcCleanEmail_(f.email);
  if (em) return em.split('@')[0];
  if (gcPhoneValid_(f.phone)) return '電話' + gcLast4_(f.phone);
  return '名前未設定';
}

/** 電話番号の下4桁。 */
function gcLast4_(s){ var d = gcPhoneDigits_(s); return d.length > 4 ? d.slice(-4) : d; }

/* 京都市の主要 大字/町域プレフィックス（最長一致で町名を決定。未収録は控えめにフォールバック）。
   ※ 必要な地域はここに追記すれば精度が上がる。 */
var GC_TOWN_PREFIXES = [
  // 南区
  '吉祥院西ノ庄','吉祥院','西九条','東九条','唐橋','上鳥羽','久世','横大路','東寺','九条','八条',
  // 西京区
  '下津林','上桂','桂川','桂','川島','大原野','大枝','樫原','御陵','松室','松尾','嵐山','上里',
  // 伏見区
  '深草','桃山','醍醐','向島','淀','竹田','中島','日野','石田',
  // 右京区
  '西院','太秦','嵯峨野','嵯峨','梅津','鳴滝','花園','山ノ内','常盤','西京極',
  // その他主要
  '七条','五条','四条','烏丸'
];

/**
 * 物件住所から短い町名を抽出（京都市の住所前提）。
 *  主要プレフィックス辞書の最長一致で決定。未収録は「番地前の町域→末尾〜町除去→区名」の順でフォールバック。
 *  例: 京都市南区吉祥院西ノ庄西浦町74番1号 → 吉祥院西ノ庄 / 西九条大国町6-1 → 西九条。空欄は「住所未確認」。
 */
function gcTownName_(address){
  var a = String(address == null ? '' : address).trim();
  if (!a) return '住所未確認';
  try { a = a.normalize('NFKC'); } catch (_){}
  a = a.replace(/\s/g, '');
  a = a.replace(/^京都府/, '').replace(/^.{2,4}?市/, '');      // 都道府県・市を除去
  var ku = '';
  var km = a.match(/^(.{1,4}?区)/);
  if (km){ ku = km[1]; a = a.slice(ku.length); }
  var town = a.replace(/[0-9０-９].*$/, '').replace(/(丁目|番地|番|号).*$/, '');  // 番地以降を除去
  // 辞書：最長一致（吉祥院西ノ庄 を 吉祥院 より優先）
  var dict = GC_TOWN_PREFIXES.slice().sort(function(x, y){ return y.length - x.length; });
  for (var i = 0; i < dict.length; i++){
    if (town.indexOf(dict[i]) === 0) return dict[i];
  }
  // フォールバック：末尾の「〜町」を1つ控えめに落とす → だめなら町域そのまま → 区名
  var t2 = town.replace(/[^町]{1,3}町$/, '');
  if (t2 && t2.length >= 2 && t2.length <= 8) return t2;
  if (town && town.length <= 8) return town;
  return ku || town || '住所未確認';
}

/** 受付日を M/d 形式に。Date/シリアル/文字列に対応。変換不能は ''（＝表示名で日付省略）。 */
function gcReceiveDateMd_(v){
  if (v == null || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]'){
    return isNaN(v.getTime()) ? '' : ((v.getMonth() + 1) + '/' + v.getDate());
  }
  if (typeof v === 'number' && isFinite(v) && v > 0){
    var d = new Date(Math.round((v - 25569) * 86400000));   // Sheetsシリアル → 日付
    return isNaN(d.getTime()) ? '' : ((d.getUTCMonth() + 1) + '/' + d.getUTCDate());
  }
  var s = String(v).trim();
  if (!s) return '';
  try { s = s.normalize('NFKC'); } catch (_){}
  var m = s.match(/(\d{4})[\/\-年.](\d{1,2})[\/\-月.](\d{1,2})/);   // YYYY/M/D
  if (m) return parseInt(m[2], 10) + '/' + parseInt(m[3], 10);
  m = s.match(/^(\d{1,2})[\/\-月.](\d{1,2})/);                      // M/D
  if (m) return parseInt(m[1], 10) + '/' + parseInt(m[2], 10);
  return '';
}

/* ============================================================
 * 行の取得（2つの入口）
 * ========================================================== */

/** 01_顧客ステータス管理 で選択中の行を取得する。01以外がアクティブならエラー。 */
function gcGetSelectedStatusRow_(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getActiveSheet();
  if (sh.getName() !== SHEET_STATUS){
    throw new Error('「' + SHEET_STATUS + '」シートで対象の行を選択してから実行してください。\n' +
                    '（現在のシート: ' + sh.getName() + '）');
  }
  var rng = sh.getActiveRange();
  var row = rng ? rng.getRow() : sh.getActiveCell().getRow();
  if (row < 2) throw new Error('1行目は見出しです。2行目以降の顧客データ行を選択してください。');
  var width = Math.max(sh.getLastColumn(), COL.customerKey);
  var values = sh.getRange(row, 1, 1, width).getValues()[0];
  return { sheet: sh, row: row, values: values };
}

/** 03_顧客対応画面 で選択中の顧客に対応する 01 の行を取得する（03へは書き込まない）。 */
function gcGetActionCustomerRow_(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var action = ss.getSheetByName(SHEET_ACTION);
  var status = ss.getSheetByName(SHEET_STATUS);
  if (!action) throw new Error('シートが見つかりません: ' + SHEET_ACTION);
  if (!status) throw new Error('シートが見つかりません: ' + SHEET_STATUS);

  var key = gcResolveActionCustomerKey_(action);  // 03は読み取りのみ
  if (!key) throw new Error('「' + SHEET_ACTION + '」の顧客選択(B5)で顧客を選択してください。');

  var data = status.getDataRange().getValues();
  var rowIndex = -1;
  for (var i = 1; i < data.length; i++){
    if (gcNorm_(data[i][COL.customerKey - 1]) === gcNorm_(key)){ rowIndex = i; break; }
  }
  if (rowIndex < 0){
    for (var k = 1; k < data.length; k++){
      var nm = gcNorm_(data[k][COL.customerName - 1]);
      if (nm && nm === gcNorm_(key)){ rowIndex = k; break; }
    }
  }
  if (rowIndex < 0) throw new Error('該当する顧客が見つかりません。顧客選択名または選択行を確認してください。');
  return { sheet: status, row: rowIndex + 1, values: data[rowIndex] };
}

/**
 * 03のB5(表示名) / Z1(完全キー) から完全キーを読み取り専用で解決する。
 *  画面に見えている選択(B5)を優先し、解決できなければ Z1 を使う。03へは一切書き込まない。
 */
function gcResolveActionCustomerKey_(actionSheet){
  var b5 = String(actionSheet.getRange(ACTION_CELL.customerKey).getValue() || '').trim();
  var z1 = String(actionSheet.getRange('Z1').getValue() || '').trim();
  if (b5){
    var k = resolveCustomerDisplayToFullKey_(b5);  // コード.js の既存関数（読み取り）
    if (k) return k;                               // 表示名→完全キーで解決
  }
  if (z1) return z1;                               // 補助セルの完全キー
  if (b5) return b5;                               // B5が既に完全キーのケース
  return '';
}

/* ============================================================
 * プレビュー / 同期 の共通処理
 * ========================================================== */

/** 行情報からプレビュー（People APIは一切呼ばない。新設のプレビュー2列にだけ記録）。 */
function gcPreview_(rowInfo){
  var ui = SpreadsheetApp.getUi();
  var f  = gcReadRowFields_(rowInfo.values);
  var cols = ensureGoogleContactColumns_();        // ヘッダー名で列取得（無ければ最終列の右へ追加）

  var target = gcJudgeTarget_(f);                  // 同期対象判定（ローカル判定のみ）
  // シートに既存のGoogle連絡先ID（前回同期の戻り値）があれば「更新予定」と表示。シート読み取りのみ・People API不使用。
  var existingId = String(gcReadCell_(rowInfo.sheet, rowInfo.row, cols.resourceName) || '').trim();
  var previewText = gcPreviewText_(f, existingId);

  // 新設の「同期プレビュー」「同期対象判定」列にだけ記録（既存データ・Google連絡先には触れない）。
  writeGcPreview_(rowInfo.sheet, rowInfo.row, cols, { preview: previewText, target: target });

  // ダイアログには個人情報（氏名/電話/メール/住所）を出さない。内容はシートのプレビュー列で確認してもらう。
  var msg =
    '対象: ' + rowInfo.sheet.getName() + '  ' + rowInfo.row + '行目\n' +
    '同期対象判定 : ' + target + '\n' +
    '--------------------------------------------------\n' +
    '・登録内容（氏名／電話／メール／住所／メモ）はシートの「Google連絡先同期プレビュー」列に記録しました。\n' +
    '・内容の確認はシート上のその列で行ってください（このダイアログには個人情報を表示しません）。\n' +
    (existingId
      ? '・この行には既にGoogle連絡先IDがあります → 登録時は「更新」になります。\n'
      : '・Google連絡先IDは未登録です → 登録時に電話/メールで照合し「新規 or 更新」を判定します。\n') +
    '\n※ プレビューのみ。People APIは呼びません（検索も作成も更新もしません）。';

  ui.alert('Google連絡先 登録プレビュー', msg, ui.ButtonSet.OK);
}

/** 行情報から登録/更新（確認ダイアログ→upsert→同期列へ書き戻し）。 */
function gcSync_(rowInfo){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ui = SpreadsheetApp.getUi();
  var f  = gcReadRowFields_(rowInfo.values);

  if (!f.name && !gcPhoneValid_(f.phone) && !gcCleanEmail_(f.email)){
    ui.alert('Google連絡先 登録・更新',
      '行 ' + rowInfo.row + ' は氏名・電話・メールのいずれも有効値がありません。登録できません。',
      ui.ButtonSet.OK);
    return;
  }

  // 確認ダイアログにも個人情報は出さない。対象は行番号で示し、内容はプレビュー列で確認してもらう。
  var confirm = ui.alert('Google連絡先へ登録・更新',
    rowInfo.sheet.getName() + ' の ' + rowInfo.row + '行目 の顧客を Google連絡先へ登録/更新します。\n' +
    '（登録内容はシートの「Google連絡先同期プレビュー」列で確認してください）\n\n' +
    'よろしいですか？',
    ui.ButtonSet.YES_NO);
  if (confirm !== ui.Button.YES){ ss.toast('中止しました。', 'Google連絡先', 4); return; }

  var cols = ensureGoogleContactColumns_();
  // シートに保存済みのGoogle連絡先ID（前回の戻り値）があれば最優先で更新（2回目以降の重複作成を防止）。
  var existingId = String(gcReadCell_(rowInfo.sheet, rowInfo.row, cols.resourceName) || '').trim();
  var result;
  try {
    result = upsertGoogleContactFromStatusRow_(f, existingId);
  } catch (e){
    var safe = gcSafeErr_(e);   // 個人情報を伏せたメッセージ
    writeGcResult_(rowInfo.sheet, rowInfo.row, cols, { status: 'エラー', error: safe });
    throw new Error('Google連絡先 登録・更新でエラーが発生しました: ' + safe);
  }
  writeGcResult_(rowInfo.sheet, rowInfo.row, cols, {
    resourceName: result.resourceName,
    url:          gcContactUrl_(result.resourceName),
    status:       (result.action === 'created' ? '新規作成' : '更新'),
    syncedAt:     gcNow_(),
    error:        ''
  });
  // 完了トーストにも氏名を出さない（行番号のみ）。
  ss.toast(
    (result.action === 'created' ? '新規作成しました（' : '更新しました（') + rowInfo.row + '行目）',
    'Google連絡先 完了', 6
  );
}

/**
 * 登録/更新の結果を 01 の結果列に書く（ヘッダー名で解決済みの cols を使用）。
 *  対象列: Google連絡先ID / Google連絡先URL / Google連絡先同期状態 /
 *          Google連絡先最終同期日時 / Google連絡先同期エラー
 *  - 値が undefined のフィールドは書き換えない（既存値を保持）。
 *  - 01 以外には書かない。
 */
function writeGcResult_(sheet, row, cols, result){
  try {
    if (sheet.getName() !== SHEET_STATUS) return;
    gcSetCell_(sheet, row, cols.resourceName, result.resourceName);
    gcSetCell_(sheet, row, cols.url,          result.url);
    gcSetCell_(sheet, row, cols.syncStatus,   result.status);
    gcSetCell_(sheet, row, cols.syncedAt,     result.syncedAt);
    gcSetCell_(sheet, row, cols.syncError,    result.error);
  } catch (e){ /* 書き戻し失敗は致命的でないため握りつぶす */ }
}

/**
 * プレビュー結果を 01 のプレビュー列に書く（ヘッダー名で解決済みの cols を使用）。
 *  対象列: Google連絡先同期プレビュー / Google連絡先同期対象判定
 *  - 01 以外には書かない。
 */
function writeGcPreview_(sheet, row, cols, preview){
  try {
    if (sheet.getName() !== SHEET_STATUS) return;
    gcSetCell_(sheet, row, cols.preview, preview.preview);
    gcSetCell_(sheet, row, cols.target,  preview.target);
  } catch (e){ /* 同上 */ }
}

/** col(1始まり)が有効かつ value!==undefined のときだけ書く。 */
function gcSetCell_(sheet, row, col, value){
  if (col && value !== undefined) sheet.getRange(row, col).setValue(value);
}

/** col(1始まり)が有効なら値を読む（無効なら ''）。読み取り専用。 */
function gcReadCell_(sheet, row, col){
  return col ? sheet.getRange(row, col).getValue() : '';
}

/**
 * エラーメッセージから個人情報を伏せて返す（ログ／同期エラー列／再throw用）。
 *  - メールアドレス → [メール]
 *  - 電話番号や長い数字列・ID → [番号]
 *  - 長すぎる場合は切り詰め
 *  ※ 顧客名は元々エラー文へ含めない方針（呼び出し側で出さない）。
 */
function gcSafeErr_(e){
  var msg = (e && e.message) ? e.message : String(e == null ? '' : e);
  msg = String(msg);
  msg = msg.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[メール]');   // メールアドレス
  msg = msg.replace(/[0-9][0-9\-\s()]{6,}[0-9]/g, '[番号]');   // 電話/長い数字列・ID
  if (msg.length > 300) msg = msg.slice(0, 300) + '…';
  return msg;
}

/* ============================================================
 * 小さなユーティリティ（このファイル内で完結・gc接頭辞で衝突回避）
 * ========================================================== */

/** 行(0始まり配列)から顧客フィールドを取り出す。 */
function gcReadRowFields_(rowVals){
  function g(col){ var v = col ? rowVals[col - 1] : ''; return (v == null) ? '' : String(v).trim(); }
  var furiganaCol = gcStatusHeaderCol_(GC_FURIGANA_HEADER);
  return {
    name:        g(COL.customerName),
    furigana:    g(furiganaCol),
    phone:       g(COL.phone),
    email:       g(COL.email),
    address:     g(COL.address),
    reason:      g(COL.reason),
    media:       g(COL.media),
    reactionId:  g(COL.reactionId),
    receiveDate: rowVals[COL.receiveDate - 1]   // 受付日は生値（Date/シリアル/文字列）のまま渡す
  };
}

/** 有効データ（氏名 or 有効電話 or 有効メール）が1つでもあるか。 */
function gcHasAnyData_(f){ return !!(f.name || gcPhoneValid_(f.phone) || gcCleanEmail_(f.email)); }

/** 連絡先照合キー（有効電話 or 有効メール）があるか。 */
function gcHasContactKey_(f){ return !!(gcPhoneValid_(f.phone) || gcCleanEmail_(f.email)); }

/** 同期対象判定の文字列を作る（照合キーの有無・無効値の注意を含む）。 */
function gcJudgeTarget_(f){
  var hasName  = !!f.name;
  var hasPhone = gcPhoneValid_(f.phone);
  var hasMail  = !!gcCleanEmail_(f.email);
  if (!hasName && !hasPhone && !hasMail) return '対象外：氏名・電話・メールなし';
  var notes = [];
  if (!hasPhone && !hasMail) notes.push('照合キー(電話/メール)なし→重複検出不可');
  if (f.phone && !hasPhone)  notes.push('電話無効');
  if (f.email && !hasMail)   notes.push('メール形式不正');
  return notes.length ? ('対象（注意：' + notes.join('・') + '）') : '対象';
}

/** プレビュー文字列（People API不使用。シートのID有無で予定を示す＋主要項目）。 */
function gcPreviewText_(f, existingId){
  var mode = existingId ? '更新予定（既存ID有り）' : '新規/更新は登録時に電話・メールで判定';
  return mode +
    ' / 表示名:' + gcContactLabel_(f) +
    ' / 電話:'   + (f.phone   || '-') +
    ' / メール:' + (f.email   || '-') +
    ' / 住所:'   + (f.address || '-');
}

/** Google連絡先の表示URL（people/xxx → contacts.google.com/person/xxx）。 */
function gcContactUrl_(resourceName){
  if (!resourceName) return '';
  return 'https://contacts.google.com/person/' + String(resourceName).replace(/^people\//, '');
}

/** 現在時刻の文字列（スクリプトTZ）。 */
function gcNow_(){
  var tz = Session.getScriptTimeZone() || 'Asia/Tokyo';
  return Utilities.formatDate(new Date(), tz, 'yyyy/MM/dd HH:mm');
}

function gcNorm_(v){ return String(v == null ? '' : v).replace(/\s/g, '').trim(); }

function gcCleanEmail_(s){
  var e = String(s == null ? '' : s);
  try { e = e.normalize('NFKC'); } catch (_){}
  e = e.replace(/\s/g, '');
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : '';
}

function gcPhoneDigits_(s){
  var t = String(s == null ? '' : s);
  try { t = t.normalize('NFKC'); } catch (_){}
  return t.replace(/[^0-9]/g, '');
}

function gcPhoneValid_(s){
  var d = gcPhoneDigits_(s);
  if (!d || d.length < 10) return false;
  if (/^0{3,}/.test(d)) return false;     // 000... など
  if (/^(\d)\1+$/.test(d)) return false;  // 同一数字の連続
  return true;
}

function gcLast10_(d){ d = String(d || ''); return d.length > 10 ? d.slice(-10) : d; }

/** searchContacts のキャッシュウォームアップ（空クエリを一度投げる）。 */
function gcWarmupSearch_(){
  try {
    People.People.searchContacts({ query: '', readMask: 'names' });
    Utilities.sleep(300);
  } catch (_){}
}

function gcMatchByEmail_(results, emailNorm){
  for (var i = 0; i < results.length; i++){
    var p = results[i].person;
    if (!p || !p.emailAddresses) continue;
    for (var j = 0; j < p.emailAddresses.length; j++){
      if (String(p.emailAddresses[j].value || '').trim().toLowerCase() === emailNorm){
        return { resourceName: p.resourceName };
      }
    }
  }
  return null;
}

function gcMatchByPhone_(results, phoneDigits){
  var target = gcLast10_(phoneDigits);
  for (var i = 0; i < results.length; i++){
    var p = results[i].person;
    if (!p || !p.phoneNumbers) continue;
    for (var j = 0; j < p.phoneNumbers.length; j++){
      if (gcLast10_(gcPhoneDigits_(p.phoneNumbers[j].value)) === target){
        return { resourceName: p.resourceName };
      }
    }
  }
  return null;
}

/** People の Person から表示名を取り出す。 */
function gcDisplayName_(person){
  if (person && person.names && person.names.length){
    return person.names[0].displayName || person.names[0].unstructuredName || '(名前なし)';
  }
  if (person && person.emailAddresses && person.emailAddresses.length) return person.emailAddresses[0].value;
  if (person && person.phoneNumbers && person.phoneNumbers.length) return person.phoneNumbers[0].value;
  return '(名前なし)';
}

/** 列番号(1始まり) → A1表記の列文字。 */
function gcColLetter_(col){
  var s = '';
  while (col > 0){ var m = (col - 1) % 26; s = String.fromCharCode(65 + m) + s; col = Math.floor((col - 1) / 26); }
  return s;
}

/* ============================================================
 * 一括同期（未登録顧客・分割方式）
 *   - 個別同期(gcSync_)は触らず、その安全な内部処理
 *     (upsertGoogleContactFromStatusRow_ + writeGcResult_) を1行ずつ再利用。
 *   - 対象は Google連絡先ID が空欄の行のみ。IDがある行は必ずスキップ。
 *   - 1回の登録・更新は最大 GC_BULK_SYNC_LIMIT 件。複数回実行で進める。
 *   - 個人情報は alert/toast/ログに出さない（件数のみ。エラーは gcSafeErr_ で伏字）。
 * ========================================================== */

/** 明らかな空行か（氏名・電話・メール・住所・媒体すべて空）。 */
function gcIsBlankRow_(f){
  return !f.name && !f.phone && !f.email && !f.address && !f.media;
}

/** 明らかなテスト行か（明確なテストマーカーのみで判定。実顧客を誤除外しない範囲）。 */
function gcIsTestRow_(f){
  if (f.media === 'テスト') return true;
  if (gcCleanEmail_(f.email).toLowerCase() === 'test@example.com') return true;
  if (/^テスト\s*太郎/.test(String(f.name || ''))) return true;
  return false;
}

/**
 * 未登録顧客（Google連絡先ID空欄）を上から最大 GC_BULK_SYNC_LIMIT 件だけ登録・更新する。
 *  IDがある行・空行・テスト行・対象外行はスキップ。1行ごとに独立してエラー処理し、止めない。
 */
function gcBulkSyncUnregistered(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ui = SpreadsheetApp.getUi();
  var sh = ss.getSheetByName(SHEET_STATUS);
  if (!sh) throw new Error('シートが見つかりません: ' + SHEET_STATUS);
  assertPeopleApi_();

  var go = ui.alert('未登録顧客の一括登録・更新',
    '未登録顧客（Google連絡先IDが空欄の行）を、上から最大 ' + GC_BULK_SYNC_LIMIT + ' 件だけ Google連絡先へ登録・更新します。\n' +
    'IDが入っている行はスキップします。よろしいですか？',
    ui.ButtonSet.YES_NO);
  if (go !== ui.Button.YES){ ss.toast('中止しました。', 'Google連絡先 一括', 4); return; }

  var cols = ensureGoogleContactColumns_();
  var data = sh.getDataRange().getValues();
  var startMs = (new Date()).getTime();

  var created = 0, updated = 0, errors = 0, syncCount = 0;
  var remainingTaisho = 0, skippedTaishougai = 0;
  var stoppedEarly = false;

  for (var i = 1; i < data.length; i++){
    var rowVals = data[i];
    var idVal = String(rowVals[cols.resourceName - 1] == null ? '' : rowVals[cols.resourceName - 1]).trim();
    if (idVal) continue;                         // 既にID有り＝登録済み → スキップ（カウントしない）
    var f = gcReadRowFields_(rowVals);
    if (gcIsBlankRow_(f)) continue;              // 明らかな空行 → スキップ
    if (gcIsTestRow_(f)) continue;               // 明らかなテスト行 → 除外

    var target = gcJudgeTarget_(f);
    var isTaisho = target.indexOf('対象外') !== 0;

    if (!isTaisho){                              // 対象外 → スキップ（予算内なら理由を記録）
      skippedTaishougai++;
      if (syncCount < GC_BULK_SYNC_LIMIT && !stoppedEarly){
        writeGcPreview_(sh, i + 1, cols, { preview: gcPreviewText_(f, ''), target: target });
      }
      continue;
    }

    if (syncCount >= GC_BULK_SYNC_LIMIT || stoppedEarly){
      remainingTaisho++;                         // 今回は処理せず残す（次回実行で処理）
      continue;
    }

    syncCount++;
    try {
      var result = upsertGoogleContactFromStatusRow_(f, '');   // ID空欄→検索→新規/更新（ID優先ロジックそのまま）
      writeGcResult_(sh, i + 1, cols, {
        resourceName: result.resourceName,
        url:          gcContactUrl_(result.resourceName),
        status:       (result.action === 'created' ? '新規作成' : '更新'),
        syncedAt:     gcNow_(),
        error:        ''
      });
      if (result.action === 'created') created++; else updated++;
    } catch (e){
      writeGcResult_(sh, i + 1, cols, { status: 'エラー', error: gcSafeErr_(e) });   // 伏字化して記録・止めない
      errors++;
    }
    if (((new Date()).getTime() - startMs) > GC_BULK_TIME_GUARD_MS) stoppedEarly = true;
  }

  var totalTaisho = syncCount + remainingTaisho;          // 未登録の「対象」総数
  var remaining   = totalTaisho - created - updated;      // まだID未取得の対象（未処理＋エラー）

  var msg =
    '未登録顧客のGoogle連絡先同期が完了しました。\n' +
    '未登録候補（対象）：' + totalTaisho + '件\n' +
    '今回 登録・更新：' + syncCount + '件（上限 ' + GC_BULK_SYNC_LIMIT + '件）\n' +
    '　新規作成：' + created + '件\n' +
    '　更新：' + updated + '件\n' +
    '　エラー：' + errors + '件\n' +
    '対象外（スキップ）：' + skippedTaishougai + '件\n' +
    '残り未登録候補：' + remaining + '件' +
    (stoppedEarly ? '\n（時間制限前に安全停止しました。もう一度実行すると続きを処理します）' : '');
  ui.alert('Google連絡先 一括同期 完了', msg, ui.ButtonSet.OK);
}

/**
 * 未登録顧客（ID空欄）の「同期プレビュー」「同期対象判定」だけを最大 GC_BULK_PREVIEW_LIMIT 件更新する。
 *  People API は一切呼ばない。ID/URL/同期状態/最終同期日時は書かない。
 */
function gcBulkPreviewUnregistered(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ui = SpreadsheetApp.getUi();
  var sh = ss.getSheetByName(SHEET_STATUS);
  if (!sh) throw new Error('シートが見つかりません: ' + SHEET_STATUS);

  var cols = ensureGoogleContactColumns_();
  var data = sh.getDataRange().getValues();

  var examined = 0, taisho = 0, taishougai = 0;
  var reachedLimit = false;

  for (var i = 1; i < data.length; i++){
    if (examined >= GC_BULK_PREVIEW_LIMIT){ reachedLimit = true; break; }
    var rowVals = data[i];
    var idVal = String(rowVals[cols.resourceName - 1] == null ? '' : rowVals[cols.resourceName - 1]).trim();
    if (idVal) continue;                         // 登録済み → 対象外
    var f = gcReadRowFields_(rowVals);
    if (gcIsBlankRow_(f)) continue;              // 空行 → スキップ
    if (gcIsTestRow_(f)) continue;               // テスト行 → 除外

    examined++;
    var target = gcJudgeTarget_(f);
    writeGcPreview_(sh, i + 1, cols, { preview: gcPreviewText_(f, ''), target: target });   // People API不使用
    if (target.indexOf('対象外') === 0) taishougai++; else taisho++;
  }

  var msg =
    '未登録顧客の同期プレビューを更新しました。（People APIは呼んでいません）\n' +
    '確認対象：' + examined + '件' + (reachedLimit ? '（上限 ' + GC_BULK_PREVIEW_LIMIT + '件で停止）' : '') + '\n' +
    '対象（プレビュー更新）：' + taisho + '件\n' +
    '対象外：' + taishougai + '件';
  ui.alert('Google連絡先 一括プレビュー 完了', msg, ui.ButtonSet.OK);
}

/* 一括更新で「表示名更新済」を表す同期状態の値（再実行時にこの行はスキップ＝次へ進める）。 */
var GC_RELABEL_DONE = '表示名更新済';

/**
 * 登録済み顧客（Google連絡先ID有り）を上から最大 GC_BULK_SYNC_LIMIT 件、
 * 既存連絡先の「表示名（新フォーマット）」と「メモ」を更新する。新規作成はしない。
 *  - 既に「表示名更新済」の行はスキップ（複数回実行で先へ進める）。
 *  - 1行でエラーが出ても止めず、その行に伏字化エラーを書いて次へ。
 *  - 個人情報は alert/toast/ログに出さない（件数のみ）。
 */
function gcBulkUpdateRegistered(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ui = SpreadsheetApp.getUi();
  var sh = ss.getSheetByName(SHEET_STATUS);
  if (!sh) throw new Error('シートが見つかりません: ' + SHEET_STATUS);
  assertPeopleApi_();

  var go = ui.alert('登録済み顧客の表示名・メモ更新',
    'Google連絡先IDが入っている行を、上から最大 ' + GC_BULK_SYNC_LIMIT + ' 件だけ、既存連絡先の表示名（新フォーマット）とメモを更新します。\n' +
    '新規作成はしません。よろしいですか？',
    ui.ButtonSet.YES_NO);
  if (go !== ui.Button.YES){ ss.toast('中止しました。', 'Google連絡先 一括', 4); return; }

  var cols = ensureGoogleContactColumns_();
  var data = sh.getDataRange().getValues();
  var startMs = (new Date()).getTime();

  var updated = 0, errors = 0, processed = 0, remaining = 0, totalTarget = 0;
  var stoppedEarly = false;

  for (var i = 1; i < data.length; i++){
    var rowVals = data[i];
    var idVal = String(rowVals[cols.resourceName - 1] == null ? '' : rowVals[cols.resourceName - 1]).trim();
    if (!idVal) continue;                          // ID無し＝未登録 → このメニューの対象外（新規作成しない）
    var f = gcReadRowFields_(rowVals);
    if (gcIsBlankRow_(f)) continue;                // 空行 → スキップ
    if (gcIsTestRow_(f)) continue;                 // テスト行 → 除外
    var statusVal = String(rowVals[cols.syncStatus - 1] == null ? '' : rowVals[cols.syncStatus - 1]).trim();
    if (statusVal === GC_RELABEL_DONE) continue;   // 既に表示名更新済 → スキップ（再実行で先へ進む）

    totalTarget++;
    if (processed >= GC_BULK_SYNC_LIMIT || stoppedEarly){ remaining++; continue; }
    processed++;
    try {
      var p = gcUpdateContact_(idVal, f);          // 既存IDで更新（新規作成しない）。表示名＝新フォーマット＋メモ更新
      writeGcResult_(sh, i + 1, cols, {
        resourceName: p.resourceName,
        url:          gcContactUrl_(p.resourceName),
        status:       GC_RELABEL_DONE,
        syncedAt:     gcNow_(),
        error:        ''
      });
      updated++;
    } catch (e){
      writeGcResult_(sh, i + 1, cols, { status: 'エラー', error: gcSafeErr_(e) });
      errors++;
    }
    if (((new Date()).getTime() - startMs) > GC_BULK_TIME_GUARD_MS) stoppedEarly = true;
  }

  remaining = totalTarget - updated;               // まだ表示名更新済でない登録済み（未処理＋エラー）
  var msg =
    '登録済み顧客の表示名・メモ更新が完了しました。\n' +
    '更新対象（未処理の登録済み）：' + totalTarget + '件\n' +
    '今回 更新：' + processed + '件（上限 ' + GC_BULK_SYNC_LIMIT + '件）\n' +
    '　成功：' + updated + '件\n' +
    '　エラー：' + errors + '件\n' +
    '残り（未処理）：' + remaining + '件' +
    (stoppedEarly ? '\n（時間制限前に安全停止しました。もう一度実行すると続きを処理します）' : '');
  ui.alert('Google連絡先 表示名・メモ更新 完了', msg, ui.ButtonSet.OK);
}

/* ============================================================
 * 2026-10-30 既存連絡先の姓名欄・ふりがな補修
 * ========================================================== */
var GC_NAME_REPAIR_SHEET = '99_連絡先姓名ふりがな修正_20261030';
var GC_NAME_REPAIR_LIMIT = 100;
var GC_NAME_REPAIR_DONE = '姓名・ふりがな更新済';

/** 既存連絡先の names だけを更新。電話番号が明確に不一致なら誤更新防止で停止する。 */
function gcUpdateContactNameOnly20261030_(resourceName, f){
  var person = People.People.get(resourceName, { personFields:'names,phoneNumbers,metadata' });
  if (gcPhoneValid_(f.phone) && person.phoneNumbers && person.phoneNumbers.length){
    var target = gcLast10_(gcPhoneDigits_(f.phone));
    var matched = person.phoneNumbers.some(function(p){ return gcLast10_(gcPhoneDigits_(p.value)) === target; });
    if (!matched) throw new Error('電話照合不一致のため姓名更新を中止');
  }
  var before = gcDisplayName_(person);
  var updated = People.People.updateContact(
    { etag:person.etag, names:[gcNameObjectForContact_(f)] },
    resourceName,
    { updatePersonFields:'names', personFields:'names,phoneNumbers' }
  );
  return { before:before, after:gcDisplayName_(updated), person:updated };
}

/**
 * 既存のGoogle連絡先IDを100件ずつ補修する。重複IDは1回だけ更新し、全該当行を完了表示にする。
 * 進捗と更新前後は非表示の99_シートへ保存するため、再実行で続きから安全に進む。
 */
function gcBulkRepairStructuredNames20261030(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_STATUS);
  if (!sh) throw new Error('シートが見つかりません: ' + SHEET_STATUS);
  assertPeopleApi_();
  var cols = ensureGoogleContactColumns_();
  var log = ss.getSheetByName(GC_NAME_REPAIR_SHEET);
  if (!log){
    log = ss.insertSheet(GC_NAME_REPAIR_SHEET);
    log.getRange(1,1,1,8).setValues([['実行日時','01行','Google連絡先ID','更新前表示名','更新後表示名','台帳フリガナ','結果','エラー']]).setFontWeight('bold');
    try { log.hideSheet(); } catch (_){ }
  }

  var done = {};
  if (log.getLastRow() >= 2){
    log.getRange(2,1,log.getLastRow()-1,8).getDisplayValues().forEach(function(r){
      if (r[2] && r[6] === '成功') done[r[2]] = true;
    });
  }

  var data = sh.getDataRange().getValues();
  var records = {};
  for (var i=1; i<data.length; i++){
    var id = String(data[i][cols.resourceName-1] == null ? '' : data[i][cols.resourceName-1]).trim();
    if (!id) continue;
    var f = gcReadRowFields_(data[i]);
    if (gcIsBlankRow_(f) || gcIsTestRow_(f)) continue;
    if (!records[id]) records[id] = { id:id, row:i+1, rows:[i+1], f:f };
    else {
      records[id].rows.push(i+1);
      if (!records[id].f.furigana && f.furigana){ records[id].f = f; records[id].row = i+1; }
    }
  }

  var ids = Object.keys(records);
  var processed = 0, ok = 0, fail = 0, remaining = 0;
  var started = new Date().getTime();
  var logRows = [];
  for (var j=0; j<ids.length; j++){
    var rn = ids[j];
    if (done[rn]) continue;
    if (processed >= GC_NAME_REPAIR_LIMIT || (new Date().getTime()-started) > GC_BULK_TIME_GUARD_MS){ remaining++; continue; }
    processed++;
    var rec = records[rn];
    try {
      var result = gcUpdateContactNameOnly20261030_(rn, rec.f);
      rec.rows.forEach(function(row){
        writeGcResult_(sh, row, cols, { status:GC_NAME_REPAIR_DONE, syncedAt:gcNow_(), error:'' });
      });
      logRows.push([gcNow_(),rec.row,rn,result.before,result.after,rec.f.furigana,'成功','']);
      done[rn] = true;
      ok++;
    } catch (e){
      var err = gcSafeErr_(e);
      rec.rows.forEach(function(row){ writeGcResult_(sh, row, cols, { status:'姓名・ふりがな更新エラー', error:err }); });
      logRows.push([gcNow_(),rec.row,rn,'','',rec.f.furigana,'失敗',err]);
      fail++;
    }
    Utilities.sleep(250);
  }
  if (logRows.length) log.getRange(log.getLastRow()+1,1,logRows.length,8).setValues(logRows);
  var msg = '姓名・ふりがな補修：処理' + processed + '件（成功' + ok + ' / 失敗' + fail + '）・残り' + remaining + '件';
  try { ss.toast(msg, 'Google連絡先', 8); } catch (_){ }
  Logger.log(msg);
  return { processed:processed, success:ok, failed:fail, remaining:remaining };
}

/* ============================================================
 * 自動同期（時間トリガーで新規未登録顧客を少量ずつ）
 *   - 既存の手動同期・20件一括・表示名更新は変更しない。内部の安全処理を再利用するだけ。
 *   - トリガー文脈では getUi() を使わない（throwしない／件数は toast のみ）。
 * ========================================================== */

/**
 * 【時間トリガー本体／手動「今すぐ5件」兼用】
 * 未登録（ID空欄）の新規顧客を上から最大 GC_AUTO_SYNC_LIMIT 件だけ登録・更新する。
 *  - 空行・テスト行・対象外はスキップ。対象は既存 upsert（ID優先ロジック）で登録・更新。
 *  - 1行でエラーが出ても止めず、その行に伏字化エラーを書いて次へ。
 *  - getUi() は使わない（トリガーから呼ばれても安全）。個人情報は出さない（件数のみ toast）。
 */
function gcAutoSyncNewUnregistered(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_STATUS);
  if (!sh) return;
  // People API 未有効ならトリガーを失敗させず静かに終了（手動実行時のみ toast で通知）。
  if (typeof People === 'undefined' || !People || !People.People){
    try { ss.toast('People APIが未有効のため自動同期をスキップしました。', 'Google連絡先 自動同期', 5); } catch (_){}
    return;
  }

  var cols = ensureGoogleContactColumns_();
  var data = sh.getDataRange().getValues();
  var startMs = (new Date()).getTime();

  var created = 0, updated = 0, errors = 0, processed = 0, skipped = 0;
  var stoppedEarly = false;

  for (var i = 1; i < data.length; i++){
    if (processed >= GC_AUTO_SYNC_LIMIT || stoppedEarly) break;
    var rowVals = data[i];
    var idVal = String(rowVals[cols.resourceName - 1] == null ? '' : rowVals[cols.resourceName - 1]).trim();
    if (idVal) continue;                         // 登録済み → スキップ
    var f = gcReadRowFields_(rowVals);
    if (gcIsBlankRow_(f)) continue;              // 空行 → スキップ
    if (gcIsTestRow_(f)) continue;               // テスト行 → 除外
    var target = gcJudgeTarget_(f);
    if (target.indexOf('対象外') === 0){ skipped++; continue; }   // 対象外 → スキップ（書き込みはしない）

    processed++;
    try {
      var result = upsertGoogleContactFromStatusRow_(f, '');     // ID空欄→検索→新規/更新（ID優先ロジックそのまま）
      writeGcResult_(sh, i + 1, cols, {
        resourceName: result.resourceName,
        url:          gcContactUrl_(result.resourceName),
        status:       (result.action === 'created' ? '新規作成' : '更新'),
        syncedAt:     gcNow_(),
        error:        ''
      });
      if (result.action === 'created') created++; else updated++;
    } catch (e){
      writeGcResult_(sh, i + 1, cols, { status: 'エラー', error: gcSafeErr_(e) });   // 伏字化・止めない
      errors++;
    }
    if (((new Date()).getTime() - startMs) > GC_BULK_TIME_GUARD_MS) stoppedEarly = true;
  }

  // 件数のみ通知（個人情報なし）。トリガー文脈では表示されないが無害。
  try {
    ss.toast('自動同期：処理 ' + processed + '件（新規 ' + created + ' / 更新 ' + updated + ' / エラー ' + errors + '）',
             'Google連絡先 自動同期', 6);
  } catch (_){}
}

/** 30分おきに gcAutoSyncNewUnregistered を実行する時間トリガーを作成（既にあれば重複作成しない）。 */
function gcCreateAutoSyncTrigger(){
  var ui = SpreadsheetApp.getUi();
  var existing = ScriptApp.getProjectTriggers().filter(function(t){ return t.getHandlerFunction() === GC_AUTO_SYNC_FN; });
  if (existing.length > 0){
    ui.alert('自動同期トリガー',
      '既に自動同期トリガーがあります（' + existing.length + '件）。重複作成はしません。',
      ui.ButtonSet.OK);
    return;
  }
  ScriptApp.newTrigger(GC_AUTO_SYNC_FN).timeBased().everyMinutes(GC_AUTO_SYNC_TRIGGER_MINUTES).create();
  ui.alert('自動同期トリガー',
    GC_AUTO_SYNC_TRIGGER_MINUTES + '分おきに自動同期（最大 ' + GC_AUTO_SYNC_LIMIT + '件/回）を実行するトリガーを作成しました。',
    ui.ButtonSet.OK);
}

/** gcAutoSyncNewUnregistered の時間トリガーを削除（件数のみ表示）。 */
function gcDeleteAutoSyncTrigger(){
  var ui = SpreadsheetApp.getUi();
  var targets = ScriptApp.getProjectTriggers().filter(function(t){ return t.getHandlerFunction() === GC_AUTO_SYNC_FN; });
  for (var i = 0; i < targets.length; i++) ScriptApp.deleteTrigger(targets[i]);
  ui.alert('自動同期トリガー', '自動同期トリガーを ' + targets.length + ' 件削除しました。', ui.ButtonSet.OK);
}

/** 自動同期トリガーが存在するか確認（件数のみ表示）。 */
function gcListAutoSyncTriggers(){
  var ui = SpreadsheetApp.getUi();
  var n = ScriptApp.getProjectTriggers().filter(function(t){ return t.getHandlerFunction() === GC_AUTO_SYNC_FN; }).length;
  ui.alert('自動同期トリガー',
    (n > 0 ? ('自動同期トリガーは稼働中です（' + n + '件・' + GC_AUTO_SYNC_TRIGGER_MINUTES + '分おき・最大 ' + GC_AUTO_SYNC_LIMIT + '件/回）。')
           : '自動同期トリガーはありません。'),
    ui.ButtonSet.OK);
}


/** 2026-10-30: 残りの既存連絡先を重複実行せず順次補修する一時スケジュール */
function gcScheduleRemainingNameRepair20261030() {
  var handler = 'gcBulkRepairStructuredNames20261030';
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === handler) ScriptApp.deleteTrigger(trigger);
  });
  [1, 7, 13, 19, 25, 31].forEach(function(minutes) {
    ScriptApp.newTrigger(handler).timeBased().after(minutes * 60 * 1000).create();
  });
  Logger.log('既存連絡先の姓名・ふりがな補修を6回予約しました。');
}
