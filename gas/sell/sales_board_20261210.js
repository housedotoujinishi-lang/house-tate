/* ============================================================
 * sales_board_20261210.gs — 営業ボード（2026-12-10 新設）
 *
 * 【目的】⚡顧客対応に「営業ボード」「カレンダー」タブと、顧客詳細の
 *         ステージ・想定価格・手動ランク・タグ入力欄を追加する。
 * 【原則】既存タブ・列・保存処理・保存キュー・対応ログ・次回対応日の自動設定には
 *         一切書き込まない。新しいデータは次の3タブだけに持つ。
 *           営業ボード_データ / 営業ボード_設定 / 営業ボード_ログ
 * 【ステージ】手動で動かした時だけ「営業ボード_データ」に記録する。
 *         自動分は 06_対応ログ と 現在ステータス から表示時に計算（前進のみ）。
 * 【既存コードとの接点】doGet の1行だけ（salesBoardInject20261210_ を通す）。
 * ========================================================== */

var SB1210_SHEET_DATA = '営業ボード_データ';
var SB1210_SHEET_SETTINGS = '営業ボード_設定';
var SB1210_SHEET_LOG = '営業ボード_ログ';
var SB1210_SHEET_CUSTOMERS = '01_顧客ステータス管理';
var SB1210_SHEET_ACTIONLOG = '06_対応ログ';
var SB1210_TZ = 'Asia/Tokyo';

var SB1210_DATA_HEADERS = ['反響ID', 'ステージ', '想定価格', '価格根拠', '手動ランク', 'タグ', 'ステージ更新日時', '更新者', '顧客キー', '最終更新日時'];
var SB1210_LOG_HEADERS = ['日時', '更新者', '反響ID', '顧客キー', '顧客名', '項目', '変更前', '変更後', '入力元'];
var SB1210_SETTINGS_HEADERS = ['区分', '項目', '値', '色', 'キーワード（、区切り）', '判定する項目（、区切り）', '説明'];

var SB1210_STAGES = ['新規・未接触', '接触済（ヒアリング）', '訪問査定アポ', '査定書提出', '媒介交渉中', '媒介取得', '長期追客', '失注'];

/** 設定タブの初期値（現場はこのタブを直せば反映される） */
function salesBoardDefaultSettingRows20261210_() {
  var rows = [];
  var stageDefaults = [
    ['新規・未接触', 10, '#94a3b8'], ['接触済（ヒアリング）', 20, '#3b82f6'], ['訪問査定アポ', 40, '#8b5cf6'],
    ['査定書提出', 50, '#f59e0b'], ['媒介交渉中', 60, '#f97316'], ['媒介取得', 80, '#16a34a'],
    ['長期追客', 5, '#64748b'], ['失注', 0, '#cbd5e1']
  ];
  stageDefaults.forEach(function (s) { rows.push(['ステージ', s[0], s[1], s[2], '', '', '確度（%）と列の色']); });
  var textFields = '売却理由、査定理由、備考、メモ';
  var tags = [
    ['#離婚', '#dc2626', '離婚、財産分与', textFields],
    ['#相続', '#7c3aed', '相続、遺産、亡くな、他界、遺品', textFields],
    ['#本人以外反響', '#ea580c', '家族、親族、代理人', '物件との関係'],
    ['#空き家', '#6b7280', '空き', '物件状況'],
    ['#空き家', '', '空き家、空家', textFields],
    ['#住み替え', '#2563eb', '住み替え、住替、買い替え、買替', textFields],
    ['#買取希望', '#15803d', '買取、買い取り', textFields]
  ];
  tags.forEach(function (t) { rows.push(['タグ', t[0], '', t[1], t[2], t[3], '自動付与のキーワード。同じタグを複数行に書くと、どれか1行に当たれば付与']); });
  rows.push(['重み', '見込み額', 40, '', '', '', '加重見込み額の点数（満点）']);
  rows.push(['重み', '見込み額の満点（円）', 300000, '', '', '', 'この加重見込み額以上で満点']);
  rows.push(['重み', '次回対応日', 35, '', '', '', '期限切れ=満点、今日=8割、3日以内=3割']);
  rows.push(['重み', '売却時期', 0, '', '', '', '売却時期の列が無いため初期値0（列を追加したら使う）']);
  rows.push(['重み', '放置日数', 25, '', '', '', '最終接触からの日数の点数（満点）']);
  rows.push(['重み', '放置日数の満点（日）', 30, '', '', '', 'この日数以上で満点']);
  rows.push(['手動ランク', 'A', 30, '', '', '', 'スコアに加算']);
  rows.push(['手動ランク', 'B', 0, '', '', '', 'スコアに加算']);
  rows.push(['手動ランク', 'C', -30, '', '', '', 'スコアに加算']);
  rows.push(['低廉特例', '有効', 'OFF', '', '', '', 'ON にすると、上限価格以下の対象物件の手数料を下の金額（税別）で計算']);
  rows.push(['低廉特例', '上限価格（円）', 8000000, '', '', '', '']);
  rows.push(['低廉特例', '手数料（円）', 300000, '', '', '', '']);
  rows.push(['低廉特例', '対象タグ', '#空き家', '', '', '', '空欄なら全件が対象']);
  var auto = [
    ['新規・未接触', '未対応、架電・不通、不通、初回架電済み、初回架電済み・不通、メール送信、メール送信済み、当日メール送信済み、送信済み、番号誤り、電話番号誤り、折返し待ち'],
    ['接触済（ヒアリング）', '架電・通電、通電、通電済み、メール希望、メール希望登録、メール受信、メール返信あり、SMS返信あり、ショートメッセージ受信、着信・折返しあり、売却相談、机上査定希望、追客中'],
    ['訪問査定アポ', '訪問査定予定、訪問査定希望'],
    ['査定書提出', '査定書作成中、査定書送付、査定書送付済み、送付済み、査定書投函、査定書投函済み、投函済み、査定書3日後フォロー済み、フォロー済み'],
    ['媒介交渉中', '査定訪問後・媒介未'],
    ['媒介取得', '媒介取得済み'],
    ['長期追客', '長期追客へ移行、長期追客、見送り、他社進行中'],
    ['失注', '対応終了、終了、連絡不要、売却済み、キャンセル、追客停止']
  ];
  auto.forEach(function (a) { rows.push(['自動ステージ', a[0], '', '', a[1], '対応結果・現在ステータス', '前進のみ自動。長期追客・失注へは自動で移る（媒介取得は除く）']); });
  return rows;
}

function salesBoardBook20261210_() {
  return crmFastBook20261020_();
}

function salesBoardSplit20261210_(v) {
  return String(v == null ? '' : v).split(/[、,，\n]/).map(function (s) { return s.trim(); }).filter(Boolean);
}

/** 設定タブを読む（無ければ初期値） */
function salesBoardReadSettings20261210_(ss) {
  var sh = ss.getSheetByName(SB1210_SHEET_SETTINGS);
  var rows = sh && sh.getLastRow() > 1
    ? sh.getRange(2, 1, sh.getLastRow() - 1, SB1210_SETTINGS_HEADERS.length).getValues()
    : salesBoardDefaultSettingRows20261210_();
  var s = {
    stages: SB1210_STAGES.map(function (name) { return { name: name, prob: 0, color: '#94a3b8' }; }),
    tags: [], tagRules: [], weights: {}, ranks: { A: 30, B: 0, C: -30 },
    lowCost: { on: false, maxPrice: 8000000, fee: 300000, tag: '#空き家' },
    autoMap: {}
  };
  var tagIndex = {};
  rows.forEach(function (r) {
    var kind = String(r[0] || '').trim(), key = String(r[1] || '').trim(), val = r[2], color = String(r[3] || '').trim();
    if (!kind || !key) return;
    if (kind === 'ステージ') {
      var st = s.stages.filter(function (x) { return x.name === key; })[0];
      if (st) { st.prob = Number(val) || 0; if (color) st.color = color; }
    } else if (kind === 'タグ') {
      if (!tagIndex[key]) { tagIndex[key] = { name: key, color: color || '#6b7280' }; s.tags.push(tagIndex[key]); }
      else if (color) tagIndex[key].color = color;
      var words = salesBoardSplit20261210_(r[4]);
      var fields = salesBoardSplit20261210_(r[5]);
      if (words.length) s.tagRules.push({ tag: key, words: words, fields: fields.length ? fields : ['売却理由', '査定理由', '備考', 'メモ'] });
    } else if (kind === '重み') {
      s.weights[key] = Number(val) || 0;
    } else if (kind === '手動ランク') {
      s.ranks[key] = Number(val) || 0;
    } else if (kind === '低廉特例') {
      if (key === '有効') s.lowCost.on = /^(ON|オン|有効|TRUE|1)$/i.test(String(val).trim());
      else if (key.indexOf('上限価格') === 0) s.lowCost.maxPrice = Number(val) || 0;
      else if (key.indexOf('手数料') === 0) s.lowCost.fee = Number(val) || 0;
      else if (key === '対象タグ') s.lowCost.tag = String(val || '').trim();
    } else if (kind === '自動ステージ') {
      if (SB1210_STAGES.indexOf(key) < 0) return;
      salesBoardSplit20261210_(r[4]).forEach(function (w) { s.autoMap[w] = key; });
    }
  });
  return s;
}

/** 反響ID列に「未対応」等のステータス文字が入っている行があるため、数字を含む値だけをIDとして使う（それ以外は顧客キーで特定） */
function salesBoardCleanId20261210_(v) {
  v = String(v == null ? '' : v).trim();
  return /\d/.test(v) ? v : '';
}

function salesBoardMs20261210_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? 0 : v.getTime();
  if (typeof v === 'number' && isFinite(v) && v > 0) return Math.round((v - 25569) * 86400000) - 9 * 3600000;
  var m = String(v || '').trim().match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (!m) return 0;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0) - 9, +(m[5] || 0));
}

/** 営業ボード_データ を {byId, byKey} で返す */
function salesBoardReadRecords20261210_(ss) {
  var sh = ss.getSheetByName(SB1210_SHEET_DATA);
  var out = { byId: {}, byKey: {} };
  if (!sh || sh.getLastRow() < 2) return out;
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, SB1210_DATA_HEADERS.length).getValues();
  rows.forEach(function (r, i) {
    var rec = salesBoardRecordFromRow20261210_(r, i + 2);
    if (rec.id && salesBoardCleanId20261210_(rec.id)) out.byId[rec.id] = rec;
    if (rec.key) out.byKey[rec.key] = rec;
  });
  return out;
}

function salesBoardRecordFromRow20261210_(r, row) {
  return {
    row: row,
    id: String(r[0] || '').trim(),
    stage: String(r[1] || '').trim(),
    price: r[2] === '' || r[2] == null ? null : Number(r[2]),
    priceBasis: String(r[3] || ''),
    rank: String(r[4] || '').trim(),
    tags: salesBoardSplit20261210_(r[5]),
    stageAt: salesBoardMs20261210_(r[6]),
    by: String(r[7] || ''),
    key: String(r[8] || '').trim()
  };
}

/** ボード表示用データ（読み取りのみ・一括読み込み） */
function salesBoardLoad20261210(force) {
  var started = Date.now();
  var ss = salesBoardBook20261210_();
  var settings = salesBoardReadSettings20261210_(ss);
  var records = salesBoardReadRecords20261210_(ss);
  var heavy = force ? null : salesBoardCacheGet20261210_();
  var cached = !!heavy;
  if (!heavy) {
    heavy = salesBoardReadEvents20261210_(ss);
    salesBoardCachePut20261210_(heavy);
  }
  Logger.log(JSON.stringify({ salesBoardLoadMs: Date.now() - started, cached: cached }));
  return { settings: settings, records: records, events: heavy.events, dict: heavy.dict, now: Date.now(), ms: Date.now() - started, cached: cached };
}

/** 01（N/O/AE/AF）と 06（A〜G/O）を一括で読み、顧客ごとのステータス履歴を作る（読むだけ） */
function salesBoardReadEvents20261210_(ss) {
  var dict = [], dictIndex = {};
  function vi(v) {
    v = String(v || '').trim();
    if (!(v in dictIndex)) { dictIndex[v] = dict.length; dict.push(v); }
    return dictIndex[v];
  }
  var events = {}, idByKey = {};
  var cs = ss.getSheetByName(SB1210_SHEET_CUSTOMERS);
  var cn = Math.max(1, cs.getLastRow() - 1);
  var statusCols = cs.getRange(2, 14, cn, 2).getValues();   // N 現在ステータス / O 最終対応日
  var idCols = cs.getRange(2, 31, cn, 2).getValues();       // AE 反響ID / AF 顧客選択名
  idCols.forEach(function (r, i) {
    var key = String(r[1] || '').trim();
    if (!key) return;
    idByKey[key] = String(r[0] || '').trim();
    var status = String(statusCols[i][0] || '').trim();
    if (status) (events[key] || (events[key] = [])).push([salesBoardMs20261210_(statusCols[i][1]), vi(status), 1]);
  });
  var log = ss.getSheetByName(SB1210_SHEET_ACTIONLOG);
  if (log && log.getLastRow() > 1) {
    var ln = log.getLastRow() - 1;
    var lrows = log.getRange(2, 1, ln, 7).getValues();       // A 日時 … F アクション / G 結果
    var lkeys = log.getRange(2, 15, ln, 1).getValues();      // O 顧客選択名
    lrows.forEach(function (r, i) {
      var key = String(lkeys[i][0] || '').trim();
      if (!key || !(key in idByKey)) return;
      var result = String(r[6] || r[5] || '').trim();
      var t = salesBoardMs20261210_(r[0]);
      if (!t) return;
      (events[key] || (events[key] = [])).push([t, vi(result), 0]);
    });
  }
  Object.keys(events).forEach(function (k) { events[k].sort(function (a, b) { return a[0] - b[0] || b[2] - a[2]; }); });
  return { events: events, dict: dict };
}

/* ステータス履歴は10分だけキャッシュ（読むだけのデータ。設定と営業ボード_データは毎回読む）。
   画面を開いている間の変化は画面側で反映し、「ボードを再読込」でキャッシュを使わず読み直す。 */
var SB1210_CACHE_PREFIX = 'sb1210_ev_v1_';
var SB1210_CACHE_TTL = 600;
function salesBoardCachePut20261210_(heavy) {
  try {
    var json = JSON.stringify(heavy), size = 90000, parts = {}, n = Math.ceil(json.length / size);
    if (n > 40) return;
    for (var i = 0; i < n; i++) parts[SB1210_CACHE_PREFIX + i] = json.substr(i * size, size);
    parts[SB1210_CACHE_PREFIX + 'n'] = String(n);
    CacheService.getScriptCache().putAll(parts, SB1210_CACHE_TTL);
  } catch (e) { Logger.log('salesBoard cache put skipped: ' + e); }
}
function salesBoardCacheGet20261210_() {
  try {
    var c = CacheService.getScriptCache();
    var n = Number(c.get(SB1210_CACHE_PREFIX + 'n') || 0);
    if (!n) return null;
    var keys = [];
    for (var i = 0; i < n; i++) keys.push(SB1210_CACHE_PREFIX + i);
    var got = c.getAll(keys), json = '';
    for (var j = 0; j < n; j++) { if (got[keys[j]] == null) return null; json += got[keys[j]]; }
    return JSON.parse(json);
  } catch (e) { return null; }
}

/** 詳細画面・ボードからの保存（営業ボード_データ と 営業ボード_ログ にだけ書く） */
function salesBoardSave20261210(req) {
  if (!req || (!req.id && !req.key)) throw new Error('顧客が特定できません');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('他の保存が混み合っています。少し待ってから再度保存してください');
  try {
    var ss = salesBoardBook20261210_();
    var sh = salesBoardEnsureSheet20261210_(ss, SB1210_SHEET_DATA, SB1210_DATA_HEADERS);
    var settings = salesBoardReadSettings20261210_(ss);
    var id = salesBoardCleanId20261210_(req.id), key = String(req.key || '').trim();
    var last = sh.getLastRow();
    var rows = last > 1 ? sh.getRange(2, 1, last - 1, SB1210_DATA_HEADERS.length).getValues() : [];
    var idx = -1;
    for (var i = 0; i < rows.length; i++) {
      var rid = String(rows[i][0] || '').trim(), rkey = String(rows[i][8] || '').trim();
      if ((id && rid === id) || (!id && !rid && rkey === key) || (id && !rid && rkey === key)) { idx = i; break; }
    }
    var before = idx >= 0 ? rows[idx].slice() : [id, '', '', '', '', '', '', '', key, ''];
    var after = before.slice();
    var now = new Date();
    var by = salesBoardWho20261210_(req.by);
    var changes = [];
    if ('stage' in req) {
      var stage = String(req.stage || '').trim();
      if (stage && SB1210_STAGES.indexOf(stage) < 0) throw new Error('ステージが不正です: ' + stage);
      if (stage !== String(before[1] || '').trim()) { after[1] = stage; after[6] = now; changes.push(['ステージ', before[1], stage || '（自動に戻す）']); }
    }
    if ('price' in req) {
      var p = req.price === '' || req.price == null ? '' : Math.round(Number(req.price));
      if (p !== '' && (!isFinite(p) || p < 0)) throw new Error('想定価格が不正です');
      if (String(p) !== String(before[2] === '' ? '' : Number(before[2]))) {
        after[2] = p; after[3] = p === '' ? '' : '手入力';
        changes.push(['想定価格', before[2], p]);
      }
    }
    if ('rank' in req) {
      var rank = String(req.rank || '').trim().toUpperCase();
      if (rank && !/^[ABC]$/.test(rank)) throw new Error('手動ランクは A・B・C・空欄 のいずれかです');
      if (rank !== String(before[4] || '').trim()) { after[4] = rank; changes.push(['手動ランク', before[4], rank]); }
    }
    if ('tags' in req) {
      var tags = (Array.isArray(req.tags) ? req.tags : salesBoardSplit20261210_(req.tags))
        .map(function (t) { t = String(t).trim(); return t && t.charAt(0) !== '#' ? '#' + t : t; })
        .filter(function (t, j, a) { return t && t.length <= 30 && a.indexOf(t) === j; });
      var tagText = tags.join(',');
      if (tagText !== salesBoardSplit20261210_(before[5]).join(',')) { after[5] = tagText; changes.push(['タグ', before[5], tagText]); }
    }
    if (!changes.length) return { record: idx >= 0 ? salesBoardRecordFromRow20261210_(before, idx + 2) : null, changed: 0 };
    after[0] = id || before[0];
    after[7] = by;
    after[8] = key || before[8];
    after[9] = now;
    var rowNo;
    if (idx >= 0) { rowNo = idx + 2; sh.getRange(rowNo, 1, 1, after.length).setValues([after]); }
    else { rowNo = Math.max(1, last) + 1; sh.getRange(rowNo, 1, 1, after.length).setValues([after]); }
    var logSh = salesBoardEnsureSheet20261210_(ss, SB1210_SHEET_LOG, SB1210_LOG_HEADERS);
    var logRows = changes.map(function (c) { return [now, by, after[0], after[8], String(req.name || ''), c[0], c[1] instanceof Date ? c[1] : String(c[1] == null ? '' : c[1]), String(c[2] == null ? '' : c[2]), '画面'] ; });
    logSh.getRange(logSh.getLastRow() + 1, 1, logRows.length, SB1210_LOG_HEADERS.length).setValues(logRows);
    return { record: salesBoardRecordFromRow20261210_(after, rowNo), changed: changes.length };
  } finally {
    lock.releaseLock();
  }
}

function salesBoardWho20261210_(name) {
  var email = '';
  try { email = Session.getActiveUser().getEmail() || ''; } catch (e) {}
  name = String(name || '').trim();
  return [name, email].filter(Boolean).join(' / ') || '不明';
}

function salesBoardEnsureSheet20261210_(ss, name, headers) {
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name, ss.getSheets().length);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#e8eef7');
    sh.setFrozenRows(1);
  }
  return sh;
}

/** 3タブを作成（既にあれば何もしない）。設定タブには初期値を入れる */
function salesBoardSetup20261210() {
  var ss = salesBoardBook20261210_();
  var created = [];
  [[SB1210_SHEET_DATA, SB1210_DATA_HEADERS], [SB1210_SHEET_LOG, SB1210_LOG_HEADERS]].forEach(function (x) {
    if (!ss.getSheetByName(x[0])) { salesBoardEnsureSheet20261210_(ss, x[0], x[1]); created.push(x[0]); }
  });
  if (!ss.getSheetByName(SB1210_SHEET_SETTINGS)) {
    var sh = salesBoardEnsureSheet20261210_(ss, SB1210_SHEET_SETTINGS, SB1210_SETTINGS_HEADERS);
    var rows = salesBoardDefaultSettingRows20261210_();
    sh.getRange(2, 1, rows.length, SB1210_SETTINGS_HEADERS.length).setValues(rows);
    sh.setColumnWidth(5, 420); sh.setColumnWidth(6, 220); sh.setColumnWidth(7, 380);
    created.push(SB1210_SHEET_SETTINGS);
  }
  var data = ss.getSheetByName(SB1210_SHEET_DATA);
  data.getRange('C:C').setNumberFormat('#,##0');
  return { created: created };
}

/* ---------------- タグの一括自動付与 ---------------- */

/** 付与予定の一覧（書き込みなし） */
function salesBoardTagDryRun20261210() {
  var plan = salesBoardTagPlan20261210_();
  Logger.log('DRYRUN 対象顧客 ' + plan.items.length + ' 件 / 付与タグ ' + plan.tagCount + ' 個 / タグ別 ' + JSON.stringify(plan.byTag));
  plan.items.forEach(function (it, i) {
    Logger.log('DRY ' + (i + 1) + '\t' + it.name + '\t' + (it.id || '') + '\t' + it.add.map(function (a) { return a.tag + '（' + a.field + '「' + a.word + '」: …' + a.snippet + '…）'; }).join(' ／ '));
  });
  return { count: plan.items.length, tagCount: plan.tagCount, byTag: plan.byTag, items: plan.items };
}

/** 本番実行。ドライランの件数と一致した時だけ書き込む */
function salesBoardTagApply20261210(expectedTagCount, byName) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('他の保存が混み合っています');
  try {
    var plan = salesBoardTagPlan20261210_();
    if (plan.tagCount !== Number(expectedTagCount)) throw new Error('ドライラン時と付与件数が違います（今回 ' + plan.tagCount + ' 件）。もう一度ドライランしてください');
    if (!plan.items.length) return { applied: 0 };
    var ss = salesBoardBook20261210_();
    var sh = salesBoardEnsureSheet20261210_(ss, SB1210_SHEET_DATA, SB1210_DATA_HEADERS);
    var last = sh.getLastRow();
    var rows = last > 1 ? sh.getRange(2, 1, last - 1, SB1210_DATA_HEADERS.length).getValues() : [];
    var byId = {}, byKey = {};
    rows.forEach(function (r, i) { var id = String(r[0] || '').trim(), k = String(r[8] || '').trim(); if (id) byId[id] = i; else if (k) byKey[k] = i; });
    var now = new Date(), by = salesBoardWho20261210_(byName || 'タグ一括付与');
    var logRows = [];
    plan.items.forEach(function (it) {
      var i = it.id && it.id in byId ? byId[it.id] : (it.key in byKey ? byKey[it.key] : -1);
      if (i < 0) { rows.push([it.id, '', '', '', '', '', '', '', it.key, '']); i = rows.length - 1; if (it.id) byId[it.id] = i; else byKey[it.key] = i; }
      var beforeTags = salesBoardSplit20261210_(rows[i][5]);
      var tags = beforeTags.concat(it.add.map(function (a) { return a.tag; }).filter(function (t) { return beforeTags.indexOf(t) < 0; }));
      rows[i][5] = tags.join(',');
      rows[i][7] = by;
      rows[i][9] = now;
      logRows.push([now, by, it.id, it.key, it.name, 'タグ', beforeTags.join(','), rows[i][5], 'タグ一括付与: ' + it.add.map(function (a) { return a.tag + '（' + a.field + '「' + a.word + '」）'; }).join(' / ')]);
    });
    if (rows.length) sh.getRange(2, 1, rows.length, SB1210_DATA_HEADERS.length).setValues(rows);
    var logSh = salesBoardEnsureSheet20261210_(ss, SB1210_SHEET_LOG, SB1210_LOG_HEADERS);
    logSh.getRange(logSh.getLastRow() + 1, 1, logRows.length, SB1210_LOG_HEADERS.length).setValues(logRows);
    return { applied: plan.items.length, tagCount: plan.tagCount };
  } finally {
    lock.releaseLock();
  }
}

function salesBoardTagPlan20261210_() {
  var ss = salesBoardBook20261210_();
  var settings = salesBoardReadSettings20261210_(ss);
  var records = salesBoardReadRecords20261210_(ss);
  var cs = ss.getSheetByName(SB1210_SHEET_CUSTOMERS);
  var rows = cs.getRange(2, 1, Math.max(1, cs.getLastRow() - 1), 35).getValues();
  var memos = {};
  var log = ss.getSheetByName(SB1210_SHEET_ACTIONLOG);
  if (log && log.getLastRow() > 1) {
    log.getRange(2, 1, log.getLastRow() - 1, 15).getValues().forEach(function (r) {
      var k = String(r[14] || '').trim(), m = String(r[8] || '').trim();
      if (k && m) (memos[k] || (memos[k] = [])).push(m);
    });
  }
  var items = [], byTag = {}, tagCount = 0, seen = {};
  rows.forEach(function (r) {
    var key = String(r[31] || '').trim(), name = String(r[2] || '').trim();
    if (!key || !name || seen[key]) return;
    seen[key] = true;
    if (typeof isFixedTestCustomer_ === 'function' && isFixedTestCustomer_(name, key, '', r[29])) return;   // 既存のテスト顧客判定（読むだけ）
    var id = salesBoardCleanId20261210_(r[30]);
    var fields = {
      '売却理由': String(r[8] || ''), '査定理由': String(r[32] || ''), '物件状況': String(r[33] || ''),
      '物件との関係': String(r[34] || ''), '備考': String(r[29] || ''), '注意点': String(r[26] || ''),
      'メモ': (memos[key] || []).join('\n')
    };
    var rec = (id && records.byId[id]) || records.byKey[key];
    var have = rec ? rec.tags : [];
    var add = [];
    settings.tagRules.forEach(function (rule) {
      if (have.indexOf(rule.tag) >= 0 || add.some(function (a) { return a.tag === rule.tag; })) return;
      for (var f = 0; f < rule.fields.length; f++) {
        var text = fields[rule.fields[f]] || '';
        for (var w = 0; w < rule.words.length; w++) {
          var pos = text.indexOf(rule.words[w]);
          if (pos >= 0) {
            add.push({ tag: rule.tag, field: rule.fields[f], word: rule.words[w], snippet: text.slice(Math.max(0, pos - 15), pos + rule.words[w].length + 15).replace(/\s+/g, ' ') });
            return;
          }
        }
      }
    });
    if (add.length) {
      items.push({ id: id, key: key, name: name, add: add });
      add.forEach(function (a) { byTag[a.tag] = (byTag[a.tag] || 0) + 1; tagCount++; });
    }
  });
  return { items: items, byTag: byTag, tagCount: tagCount };
}

/* ---------------- 画面への差し込み ---------------- */

/** 既存HTMLの </body> の直前にタブUIを差し込む。失敗時は既存HTMLをそのまま返す */
function salesBoardInject20261210_(html) {
  try {
    var add = HtmlService.createHtmlOutputFromFile('sales_board_ui_20261210').getContent();
    var i = html.lastIndexOf('</body>');
    return i < 0 ? html + add : html.slice(0, i) + add + html.slice(i);
  } catch (e) {
    console.error('salesBoardInject20261210_ ' + e);
    return html;
  }
}

/* =====================================================================
 * AI概算（想定価格の一括下書き）2026-12-10 追加
 * 01 には面積・築年が無いため、住所のエリア × 物件種別 の「標準的な広さ・築年」の
 * 相場感から概算し、少し高め（×1.1）に置く。想定価格が空欄の顧客だけに入れる。
 * 手入力の価格は上書きしない。価格根拠に「AI概算：…」と残す。
 * ===================================================================== */
var SB1210_AI_UPLIFT = 1.1;
// [エリア名, 住所の判定, 戸建て(万円), マンション(万円), 土地(万円)] 上から順に最初に当たったもの
var SB1210_AI_AREAS = [
  ['右京区・京北', /右京区京北/, 700, 600, 400],
  ['右京区・嵯峨', /右京区嵯峨/, 3300, 2600, 3000],
  ['右京区・梅ケ畑/鳴滝', /右京区(梅ケ畑|梅ヶ畑|鳴滝)/, 2800, 2000, 2000],
  ['右京区・太秦/花園/西院', /右京区(太秦|花園|常盤|山ノ内|西院|西京極|梅津)/, 3000, 2400, 2700],
  ['右京区', /右京区/, 2900, 2300, 2600],
  ['西京区・洛西', /西京区(大枝|大原野|御陵)/, 1900, 1300, 1400],
  ['西京区・嵐山/松尾', /西京区(嵐山|松尾|松室)/, 3000, 2300, 2600],
  ['西京区・桂', /西京区(桂|上桂|下津林|川島|牛ケ瀬|牛ヶ瀬|樫原|山田)/, 2900, 2400, 2600],
  ['西京区', /西京区/, 2600, 2000, 2200],
  ['南区・東寺/九条/唐橋', /南区(東寺|西九条|東九条|唐橋|八条)/, 2600, 2400, 2400],
  ['南区・吉祥院/久世/上鳥羽', /南区(吉祥院|久世|上鳥羽)/, 2300, 1800, 2000],
  ['南区', /南区/, 2400, 2000, 2100],
  ['伏見区', /伏見区/, 2300, 1800, 1900],
  ['東京都港区', /東京都港区/, 12000, 9000, 15000],
  ['京都市（その他）', /京都市/, 2800, 2300, 2500]
];

function salesBoardAiEstimate20261210_(address, type) {
  var a = String(address || '').replace(/\s+/g, '');
  var t = String(type || '');
  var kind = /マンション/.test(t) ? 1 : (/土地/.test(t) ? 2 : 0);
  var label = ['戸建て', 'マンション', '土地'][kind] + (t ? '' : '（種別空欄→戸建て扱い）');
  for (var i = 0; i < SB1210_AI_AREAS.length; i++) {
    var r = SB1210_AI_AREAS[i];
    if (r[1].test(a)) {
      var man = Math.round(r[2 + kind] * SB1210_AI_UPLIFT / 10) * 10;
      return { price: man * 10000, area: r[0], kind: label,
        basis: 'AI概算：' + r[0] + '／' + label + '（標準的な広さ・築年を想定した相場×1.1。面積・築年未反映）' };
    }
  }
  return null;
}

function salesBoardPricePlan20261210_() {
  var ss = salesBoardBook20261210_();
  var records = salesBoardReadRecords20261210_(ss);
  var cs = ss.getSheetByName(SB1210_SHEET_CUSTOMERS);
  var rows = cs.getRange(2, 1, Math.max(1, cs.getLastRow() - 1), 32).getValues();
  var items = [], skipped = [], seen = {}, byArea = {};
  rows.forEach(function (r) {
    var key = String(r[31] || '').trim(), name = String(r[2] || '').trim();
    if (!key || !name || seen[key]) return;
    seen[key] = true;
    if (typeof isFixedTestCustomer_ === 'function' && isFixedTestCustomer_(name, key, '', r[29])) return;
    var id = salesBoardCleanId20261210_(r[30]);
    var rec = (id && records.byId[id]) || records.byKey[key];
    if (rec && rec.price != null && rec.price > 0) return;          // 価格が入っている顧客は触らない
    var est = salesBoardAiEstimate20261210_(r[5], r[6]);
    if (!est) { skipped.push(name + '（' + String(r[5] || '住所なし') + '）'); return; }
    items.push({ id: id, key: key, name: name, address: String(r[5] || ''), type: String(r[6] || ''), price: est.price, basis: est.basis, area: est.area, kind: est.kind });
    var k = est.area + '／' + est.kind;
    byArea[k] = (byArea[k] || 0) + 1;
  });
  return { items: items, skipped: skipped, byArea: byArea };
}

/** ドライラン（書き込みなし）。実行ログに一覧を出す */
function salesBoardPriceDryRun20261210() {
  var plan = salesBoardPricePlan20261210_();
  Logger.log('PRICEDRY 対象 ' + plan.items.length + ' 件 / 判定不可 ' + plan.skipped.length + ' 件 ' + JSON.stringify(plan.skipped));
  Logger.log('PRICEDRY エリア別 ' + JSON.stringify(plan.byArea));
  plan.items.forEach(function (it, i) {
    Logger.log('PD ' + (i + 1) + '\t' + it.name + '\t' + (it.id || '(キー)') + '\t' + it.area + '\t' + it.kind + '\t' + (it.price / 10000) + '万円\t' + it.address);
  });
  return { count: plan.items.length, skipped: plan.skipped, byArea: plan.byArea };
}

/** 本番実行。ドライランの件数と一致した時だけ、想定価格が空欄の行にだけ書き込む */
function salesBoardPriceApply20261210(expectedCount, byName) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('他の保存が混み合っています');
  try {
    var plan = salesBoardPricePlan20261210_();
    if (plan.items.length !== Number(expectedCount)) throw new Error('ドライラン時と件数が違います（今回 ' + plan.items.length + ' 件）。もう一度ドライランしてください');
    if (!plan.items.length) return { applied: 0 };
    var ss = salesBoardBook20261210_();
    var sh = salesBoardEnsureSheet20261210_(ss, SB1210_SHEET_DATA, SB1210_DATA_HEADERS);
    var last = sh.getLastRow();
    var rows = last > 1 ? sh.getRange(2, 1, last - 1, SB1210_DATA_HEADERS.length).getValues() : [];
    var byId = {}, byKey = {};
    rows.forEach(function (r, i) { var id = String(r[0] || '').trim(), k = String(r[8] || '').trim(); if (id) byId[id] = i; if (k) byKey[k] = i; });
    var now = new Date(), by = salesBoardWho20261210_(byName || 'AI概算');
    var logRows = [], applied = 0;
    plan.items.forEach(function (it) {
      var i = it.id && it.id in byId ? byId[it.id] : (it.key in byKey ? byKey[it.key] : -1);
      if (i < 0) { rows.push([it.id, '', '', '', '', '', '', '', it.key, '']); i = rows.length - 1; if (it.id) byId[it.id] = i; byKey[it.key] = i; }
      if (rows[i][2] !== '' && rows[i][2] != null && Number(rows[i][2]) > 0) return;   // 念のため：入っていたら触らない
      rows[i][2] = it.price; rows[i][3] = it.basis; rows[i][7] = by; rows[i][9] = now;
      logRows.push([now, by, it.id, it.key, it.name, '想定価格', '', it.price, it.basis]);
      applied++;
    });
    if (rows.length) sh.getRange(2, 1, rows.length, SB1210_DATA_HEADERS.length).setValues(rows);
    if (logRows.length) {
      var logSh = salesBoardEnsureSheet20261210_(ss, SB1210_SHEET_LOG, SB1210_LOG_HEADERS);
      logSh.getRange(logSh.getLastRow() + 1, 1, logRows.length, SB1210_LOG_HEADERS.length).setValues(logRows);
    }
    return { applied: applied };
  } finally {
    lock.releaseLock();
  }
}

/* =====================================================================
 * 月別進捗（2026-12-10 追加）読むだけ。06_対応ログ と 01 の受付日・媒体から集計用の行を返す。
 * 顧客名・電話などは返さない（顧客は番号だけ）。
 * 区分: 0 架電・不通 / 1 架電・通電 / 2 メール送信 / 3 返信・受信 / 4 訪問査定 / 5 査定書送付
 *       6 媒介取得 / 7 長期追客へ / 8 終了・連絡不要 / 9 その他の接点
 * ===================================================================== */
function salesBoardMonthlyCat20261210_(action, result) {
  var a = String(action || '').trim(), r = String(result || '').trim();
  if (!a || /^(データ補修|誤操作取消|手動テキスト登録|メモ追加)$/.test(a)) return -1;
  if (a === '架電') return /不通/.test(r) ? 0 : 1;
  if (/^架電・不通/.test(a)) return 0;
  if (/^架電・通電/.test(a)) return 1;
  if (/^メール(送信)?$/.test(a)) return 2;
  if (/SMS返信|メール受信/.test(a)) return 3;
  if (/訪問査定/.test(a)) return 4;
  if (/査定書(送付|投函)/.test(a)) return 5;
  if (/媒介取得/.test(a)) return 6;
  if (/長期追客/.test(a)) return 7;
  if (/対応終了|連絡不要|見送り/.test(a)) return 8;
  return 9;
}
function salesBoardMonthly20261210() {
  var t0 = Date.now();
  var ss = salesBoardBook20261210_();
  var day = function (v) { var ms = salesBoardMs20261210_(v); return ms ? Math.floor((ms + 9 * 3600000) / 86400000) : null; };
  var staff = [], staffIdx = {}, cust = {}, custN = 0, rows = [], wins = [], names = [], nameIdx = {}, medSeen = {};
  var log = ss.getSheetByName(SB1210_SHEET_ACTIONLOG);
  if (log && log.getLastRow() > 1) {
    var n = log.getLastRow() - 1;
    var ab = log.getRange(2, 1, n, 3).getValues();      // A 日時 / B 担当者 / C 顧客名
    var fg = log.getRange(2, 6, n, 2).getValues();      // F アクション / G 結果
    var oo = log.getRange(2, 15, n, 1).getValues();     // O 顧客選択名（番号に置き換える）
    for (var i = 0; i < n; i++) {
      var cat = salesBoardMonthlyCat20261210_(fg[i][0], fg[i][1]);
      if (cat < 0) continue;
      var d = day(ab[i][0]); if (d == null) continue;
      var s = String(ab[i][1] || '').trim() || '未入力';
      if (!(s in staffIdx)) { staffIdx[s] = staff.length; staff.push(s); }
      var k = String(oo[i][0] || '').trim(); var ci = -1;
      if (k) { if (!(k in cust)) cust[k] = custN++; ci = cust[k]; }
      var nm = String(ab[i][2] || '').trim();
      if (cat === 6) { var mk = nm || k; if (mk && medSeen[mk]) cat = 9; else if (mk) medSeen[mk] = 1; }   // 同じ顧客の媒介取得は最初の1回だけ
      rows.push([d, staffIdx[s], cat, ci]);
      if ((cat === 4 || cat === 6) && nm) { if (!(nm in nameIdx)) { nameIdx[nm] = names.length; names.push(nm); } wins.push([d, staffIdx[s], cat, nameIdx[nm]]); }
    }
  }
  var media = [], mediaIdx = {}, inq = [];
  var cs = ss.getSheetByName(SB1210_SHEET_CUSTOMERS);
  if (cs && cs.getLastRow() > 1) {
    var cr = cs.getRange(2, 1, cs.getLastRow() - 1, 2).getValues();   // A 受付日 / B 媒体
    cr.forEach(function (r) {
      var d = day(r[0]); if (d == null) return;
      var m = String(r[1] || '').trim() || '不明';
      if (!(m in mediaIdx)) { mediaIdx[m] = media.length; media.push(m); }
      inq.push([d, mediaIdx[m]]);
    });
  }
  return { rows: rows, staff: staff, inq: inq, media: media, wins: wins, names: names, ms: Date.now() - t0 };
}

/* ---------------- NA（次回対応日・次回対応内容）だけの変更 ---------------- */
/**
 * 営業ボードから NA だけを書き換える（01 の P:次回対応日・Q:次回対応内容）。
 * 対応ログ（06）には書かない（対応した記録ではないため）。変更前後は 営業ボード_ログ に残す。
 * 他で更新されていたら（revision 不一致）保存しない。
 */
function salesBoardNaSave20261214(req) {
  if (!req || !req.key) throw new Error('顧客が特定できません');
  var next = String(req.next || '').trim();
  if (next && !/^\d{4}-\d{2}-\d{2}$/.test(next)) throw new Error('次回対応日が不正です');
  var content = String(req.nextContent || '').replace(/\s+/g, ' ').trim();
  if (content.length > 200) throw new Error('次回対応内容は200文字までです');
  if (!next) throw new Error('次回対応日を入れてください（追客をやめる時はステージを見送りへ）');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error('他の保存が実行中です。少し待って再試行してください');
  try {
    var ss = crmFastBook20261020_(), sh = ss.getSheetByName(SHEET_STATUS);
    var last = sh.getLastRow(), width = sh.getLastColumn(), key = String(req.key);
    var row = Number(req.row) || 0;
    var r = (row >= 2 && row <= last) ? sh.getRange(row, 1, 1, width).getValues()[0] : null;
    if (!r || String(r[COL.customerKey - 1]) !== key) {
      r = null; row = 0;
      var keys = last >= 2 ? sh.getRange(2, COL.customerKey, last - 1, 1).getValues() : [];
      for (var i = 0; i < keys.length; i++) if (String(keys[i][0]) === key) { row = i + 2; break; }
      if (row) r = sh.getRange(row, 1, 1, width).getValues()[0];
    }
    if (!r) throw new Error('顧客が見つかりません。再読込してください');
    if (crmFastRevision20261020_(r) !== String(req.revision || '')) throw new Error('この顧客は他で更新されています。ボードを再読込してください');
    var bd = r[COL.nextActionDate - 1];
    var beforeD = typeof bd === 'number' ? serialToStr_(bd) : (bd instanceof Date ? Utilities.formatDate(bd, 'Asia/Tokyo', 'yyyy/MM/dd') : String(bd || '').trim());
    var beforeC = String(r[COL.nextActionContent - 1] == null ? '' : r[COL.nextActionContent - 1]);
    var nextStr = next ? next.replace(/-/g, '/') : '';
    if (nextStr === beforeD && content === beforeC.replace(/\s+/g, ' ').trim()) {
      return { customer: Object.assign(crmFastCustomer20261020_(r), { row: row }), changed: 0 };
    }
    var p = next.split('-');
    var serial = next ? Math.round(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2])) / 86400000) + 25569 : '';
    sh.getRange(row, COL.nextActionDate, 1, 2).setValues([[serial, content]]);
    var now = new Date();
    var logSh = salesBoardEnsureSheet20261210_(ss, SB1210_SHEET_LOG, SB1210_LOG_HEADERS);
    logSh.getRange(logSh.getLastRow() + 1, 1, 1, SB1210_LOG_HEADERS.length).setValues([[
      now, salesBoardWho20261210_(req.by), String(r[COL.reactionId - 1] || ''), key, String(r[COL.customerName - 1] || ''), 'NA',
      (beforeD || '（日付なし）') + ' ／ ' + (beforeC || '（内容なし）'), (nextStr || '（日付なし）') + ' ／ ' + (content || '（内容なし）'), '営業ボード'
    ]]);
    try { crmMarkViewsDirty_(); } catch (e) {}
    // flush・再読込はしない（02リスト等の再計算待ちで遅くなるため）。書いた値から返す
    var updated = r.slice(); updated[COL.nextActionDate - 1] = serial; updated[COL.nextActionContent - 1] = content;
    return { customer: Object.assign(crmFastCustomer20261020_(updated), { row: row }), changed: 1 };
  } finally {
    lock.releaseLock();
  }
}
