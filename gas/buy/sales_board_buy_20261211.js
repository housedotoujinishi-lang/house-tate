/* ============================================================
 * sales_board_buy_20261211.gs — 買い・営業ボード（2026-12-11 新設）
 *
 * 売りの sales_board_20261210 を買い用スプレッドシートの列構成に移植。
 * 関数名は売りと同じ（UI の google.script.run がそのまま使えるように）。
 * 【原則】既存タブ（01/05/07/09）には一切書き込まない。
 *         新しいデータは 営業ボード_データ / 営業ボード_設定 / 営業ボード_ログ だけ。
 * 【列対応（01・ヘッダ4行目/データ5行目）】
 *   A 顧客ID=キー / D 問合せ番号=ID / T 営業ステージ・U 対応状態=ステータス / W 最終対応日
 * 【05_対応ログ（ヘッダ3行目/データ4行目）】A 日時 / B 担当者 / C 顧客ID / D 顧客名 / G アクション / H 結果 / J メモ
 * ========================================================== */

var SB1210_SHEET_DATA = '営業ボード_データ';
var SB1210_SHEET_SETTINGS = '営業ボード_設定';
var SB1210_SHEET_LOG = '営業ボード_ログ';
var SB1210_TZ = 'Asia/Tokyo';

var SB1210_DATA_HEADERS = ['問合せ番号', 'ステージ', '想定価格', '価格根拠', '手動ランク', 'タグ', 'ステージ更新日時', '更新者', '顧客ID', '最終更新日時'];
var SB1210_LOG_HEADERS = ['日時', '更新者', '問合せ番号', '顧客ID', '顧客名', '項目', '変更前', '変更後', '入力元'];
var SB1210_SETTINGS_HEADERS = ['区分', '項目', '値', '色', 'キーワード（、区切り）', '判定する項目（、区切り）', '説明'];

var SB1210_STAGES = ['未接触', '接触済（返信のみ）', 'ヒアリング中', 'ヒアリング完了', '物件提案中', '内覧', '申込・ローン', '契約', '長期追客', '見送り'];

/** 設定タブの初期値（現場はこのタブを直せば反映される） */
function salesBoardDefaultSettingRows20261210_() {
  var rows = [];
  var stageDefaults = [
    ['未接触', 10, '#94a3b8'], ['接触済（返信のみ）', 15, '#06b6d4'], ['ヒアリング中', 20, '#3b82f6'], ['ヒアリング完了', 30, '#6366f1'],
    ['物件提案中', 35, '#a855f7'],
    ['内覧', 55, '#f59e0b'], ['申込・ローン', 75, '#f97316'], ['契約', 100, '#16a34a'],
    ['長期追客', 5, '#64748b'], ['見送り', 0, '#cbd5e1']
  ];
  stageDefaults.forEach(function (s) { rows.push(['ステージ', s[0], s[1], s[2], '', '', '確度（%）と列の色']); });
  var textFields = '問合せ内容、備考、メモ';
  var tags = [
    ['#買いかえ', '#2563eb', '有、あり、買いかえ、買い替え、住み替え、住替、売却', '買いかえ'],
    ['#買いかえ', '', '買いかえ、買い替え、住み替え、住替、今の家を売', textFields],
    ['#ローン相談', '#7c3aed', 'ローン、事前審査、借入、融資、仮審査', textFields + '、ローン事前審査'],
    ['#急ぎ', '#dc2626', '急ぎ、至急、すぐに、今すぐ、早めに、1ヶ月以内、１ヶ月以内', textFields + '、購入希望時期'],
    ['#現金', '#15803d', '現金、キャッシュ', textFields],
    ['#投資', '#ea580c', '投資、利回り、収益、賃貸に出', textFields]
  ];
  tags.forEach(function (t) { rows.push(['タグ', t[0], '', t[1], t[2], t[3], '自動付与のキーワード。同じタグを複数行に書くと、どれか1行に当たれば付与']); });
  rows.push(['重み', '見込み額', 40, '', '', '', '加重見込み額の点数（満点）']);
  rows.push(['重み', '見込み額の満点（円）', 300000, '', '', '', 'この加重見込み額以上で満点']);
  rows.push(['重み', '次回対応日', 35, '', '', '', '期限切れ=満点、今日=8割、3日以内=3割']);
  rows.push(['重み', '購入時期', 0, '', '', '', '初期値0（使う時に設定）']);
  rows.push(['重み', '放置日数', 25, '', '', '', '最終接触からの日数の点数（満点）']);
  rows.push(['重み', '放置日数の満点（日）', 30, '', '', '', 'この日数以上で満点']);
  rows.push(['手動ランク', 'A', 30, '', '', '', 'スコアに加算']);
  rows.push(['手動ランク', 'B', 0, '', '', '', 'スコアに加算']);
  rows.push(['手動ランク', 'C', -30, '', '', '', 'スコアに加算']);
  rows.push(['低廉特例', '有効', 'OFF', '', '', '', 'ON にすると、上限価格以下の物件の手数料を下の金額（税別）で計算']);
  rows.push(['低廉特例', '上限価格（円）', 8000000, '', '', '', '']);
  rows.push(['低廉特例', '手数料（円）', 300000, '', '', '', '']);
  rows.push(['低廉特例', '対象タグ', '', '', '', '', '空欄なら全件が対象']);
  var auto = [
    ['未接触', '新規反響、初回対応中、未対応、要確認、初回架電・不通、架電・不通、不通、SMS送信、メール送信、折返し待ち'],
    ['接触済（返信のみ）', 'メール返信あり、SMS返信あり、LINE返信あり、連絡あり'],
    ['ヒアリング中', 'ヒアリング中、初回架電・通電、架電・通電、通電、着信・折返しあり、追客中'],
    ['ヒアリング完了', 'ヒアリング完了、ヒアリング済、面談、資金計画'],
    ['物件提案中', '物件提案、物件資料送付、資料送付'],
    ['内覧', '内覧調整中、内覧予定、内覧後検討、内覧調整、内覧予定確定、内覧実施'],
    ['申込・ローン', 'ローン事前審査、申込検討、買付、契約予定'],
    ['契約', '契約済、成約'],
    ['長期追客', '長期追客、長期検討、他社進行中'],
    ['見送り', '見送り、対応終了、終了、連絡不要、キャンセル、追客停止、購入済み、中止、他決']
  ];
  auto.forEach(function (a) { rows.push(['自動ステージ', a[0], '', '', a[1], '対応結果・現在ステータス', '前進のみ自動。長期追客・見送りへは自動で移る（契約は除く）']); });
  rows.push(['自動見送り', '不通回数', 4, '', '', '', '未接触のまま、つながらなかった架電がこの回数以上…（0で無効）']);
  rows.push(['自動見送り', '受付からの日数', 90, '', '', '', '…かつ受付からこの日数以上たった顧客は、ボード上で自動的に見送りへ']);
  rows.push(['自動見送り', 'NAなし・未更新の日数', 60, '', '', '', '次回対応日・次回対応内容が両方空欄で、最終更新からこの日数以上たった顧客は見送りへ（契約は除く・0で無効）']);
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
    lowCost: { on: false, maxPrice: 8000000, fee: 300000, tag: '' },
    autoMap: {},
    autoDrop: { miss: 4, days: 90, idle: 60 }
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
      if (words.length) s.tagRules.push({ tag: key, words: words, fields: fields.length ? fields : ['問合せ内容', '備考', 'メモ'] });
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
    } else if (kind === '自動見送り') {
      if (key.indexOf('不通') === 0) s.autoDrop.miss = Number(val) || 0;
      else if (key.indexOf('受付') === 0) s.autoDrop.days = Number(val) || 0;
      else if (key.indexOf('NAなし') === 0) s.autoDrop.idle = Number(val) || 0;
    }
  });
  return s;
}

/** 問合せ番号として数字を含む値だけをIDに使う（それ以外は顧客IDで特定） */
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
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, Math.min(12, sh.getMaxColumns())).getValues();
  rows.forEach(function (r, i) {
    while (r.length < 12) r.push('');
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
    key: String(r[8] || '').trim(),
    fm: salesBoardYm20261214_(r[10]),
    fa: r[11] === '' || r[11] == null || !isFinite(Number(r[11])) ? null : Number(r[11])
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
  var docs = [];
  try { docs = salesBoardDocsRead20261214_(ss); } catch (e) { Logger.log('docs ' + e); }
  Logger.log(JSON.stringify({ salesBoardLoadMs: Date.now() - started, cached: cached }));
  return { settings: settings, records: records, events: heavy.events, dict: heavy.dict, docs: docs, hide: salesGoalHideCached20261214_(), now: Date.now(), ms: Date.now() - started, cached: cached };
}

/** 01（T/U/W）と 05（A〜H）を一括で読み、顧客ごとのステータス履歴を作る（読むだけ） */
function salesBoardReadEvents20261210_(ss) {
  var dict = [], dictIndex = {};
  function vi(v) {
    v = String(v || '').trim();
    if (!(v in dictIndex)) { dictIndex[v] = dict.length; dict.push(v); }
    return dictIndex[v];
  }
  var events = {}, idByKey = {};
  var cs = ss.getSheetByName(BF_SHEET_CUST);
  var cn = Math.max(1, cs.getLastRow() - BF_HEADER_ROW_CUST);
  var idCols = cs.getRange(BF_HEADER_ROW_CUST + 1, 1, cn, 4).getValues();     // A 顧客ID … D 問合せ番号
  var statusCols = cs.getRange(BF_HEADER_ROW_CUST + 1, 20, cn, 4).getValues(); // T 営業ステージ / U 対応状態 / V / W 最終対応日
  idCols.forEach(function (r, i) {
    var key = String(r[0] || '').trim();
    if (!key) return;
    idByKey[key] = String(r[3] || '').trim();
    var t = salesBoardMs20261210_(statusCols[i][3]);
    var stage = String(statusCols[i][0] || '').trim();
    var state = String(statusCols[i][1] || '').trim();
    if (stage) (events[key] || (events[key] = [])).push([t, vi(stage), 1]);
    if (state && state !== stage) (events[key] || (events[key] = [])).push([t, vi(state), 1]);
  });
  var log = ss.getSheetByName(BF_SHEET_LOG);
  if (log && log.getLastRow() > BF_HEADER_ROW_LOG) {
    var ln = log.getLastRow() - BF_HEADER_ROW_LOG;
    var lrows = log.getRange(BF_HEADER_ROW_LOG + 1, 1, ln, 10).getValues();   // A 日時 / C 顧客ID / G アクション / H 結果 / J メモ
    lrows.forEach(function (r) {
      var key = String(r[2] || '').trim();
      if (!key || !(key in idByKey)) return;
      var g = String(r[6] || '').trim(), h = String(r[7] || '').trim();
      var result = (!g || g === '手動テキスト登録') && /^DONET:/.test(h) ? salesBoardDonetEvent20261214_(h, r[9]) : String(g || h).trim();
      if (!result) return;
      var t = salesBoardMs20261210_(r[0]);
      if (!t) return;
      (events[key] || (events[key] = [])).push([t, vi(result), 0]);
    });
  }
  Object.keys(events).forEach(function (k) { events[k].sort(function (a, b) { return a[0] - b[0] || b[2] - a[2]; }); });
  return { events: events, dict: dict };
}

/** DONETから取り込んだ履歴（05 G=手動テキスト登録 / H=DONET:種別）を、つながったかどうか分かる名前に置き換える */
var SB1214_NO_ANSWER = /不通|不在|留守|出ず|出られ|でない|出ない|繋がらず|つながらず|応答なし|コールのみ|呼び出し|反応なし/;
function salesBoardDonetEvent20261214_(h, memo) {
  var m = String(memo == null ? '' : memo).replace(/\s+/g, ' ').trim();
  switch (h) {
    case 'DONET:電話': return !m || SB1214_NO_ANSWER.test(m) ? '不通' : '通電';
    case 'DONET:Mail/SNS':
      if (/^(お世話|ハウスドゥ東寺西)/.test(m) || /返信待ち/.test(m)) return 'メール送信';
      return /返信あり|とのこと|との事|やりとり|やり取り|連絡あり|拝領|質問あり/.test(m) ? 'メール返信あり' : 'メール送信';
    case 'DONET:面談': return '面談';
    case 'DONET:資金計画': return '資金計画';
    case 'DONET:案内': return '内覧実施';
    case 'DONET:中止': return '中止';
    case 'DONET:他決': return '他決';
    default: return '';
  }
}

/* ステータス履歴は10分だけキャッシュ（読むだけのデータ。設定と営業ボード_データは毎回読む） */
var SB1210_CACHE_PREFIX = 'sb1211_buy_ev_v2_';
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
  var r = salesBoardSave20261210__impl_(req);
  if (!r || r.changed !== 0) liveTouch20261215_({ kind: 'board', key: req && req.key, name: req && req.name, by: req && req.by, what: '営業情報' });
  return r;
}
function salesBoardSave20261210__impl_(req) {
  if (!req || (!req.id && !req.key)) throw new Error('顧客が特定できません');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('他の保存が混み合っています。少し待ってから再度保存してください');
  try {
    var ss = salesBoardBook20261210_();
    var sh = salesBoardEnsureSheet20261210_(ss, SB1210_SHEET_DATA, SB1210_DATA_HEADERS);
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
      if (rank && !/^(?:[ABC]|固定[ABCD])$/.test(rank)) throw new Error('手動ランクは A・B・C・固定A〜固定D・空欄 のいずれかです');
      if (rank !== String(before[4] || '').trim()) { after[4] = rank; changes.push(['手動ランク', before[4], rank]); }
    }
    if ('tags' in req) {
      var tags = (Array.isArray(req.tags) ? req.tags : salesBoardSplit20261210_(req.tags))
        .map(function (t) { t = String(t).trim(); return t && t.charAt(0) !== '#' ? '#' + t : t; })
        .filter(function (t, j, a) { return t && t.length <= 30 && a.indexOf(t) === j; });
      var tagText = tags.join(',');
      if (tagText !== salesBoardSplit20261210_(before[5]).join(',')) { after[5] = tagText; changes.push(['タグ', before[5], tagText]); }
    }
    var fcBefore = ['', ''], fcAfter = null;
    if ('forecastMonth' in req || 'forecastAmount' in req) {
      salesBoardEnsureForecastCols20261214_(sh);
      if (idx >= 0) fcBefore = sh.getRange(idx + 2, 11, 1, 2).getValues()[0];
      fcAfter = fcBefore.slice();
      if ('forecastMonth' in req) {
        var fm = String(req.forecastMonth || '').trim();
        if (fm && !/^\d{4}-(0[1-9]|1[0-2])$/.test(fm)) throw new Error('見込み月が不正です（例：2027-01）');
        var fmB = salesBoardYm20261214_(fcBefore[0]);
        if (fm !== fmB) { fcAfter[0] = fm; changes.push(['見込み月', fmB, fm || '（なし）']); }
      }
      if ('forecastAmount' in req) {
        var fa = req.forecastAmount === '' || req.forecastAmount == null ? '' : Math.round(Number(req.forecastAmount) * 10) / 10;
        if (fa !== '' && (!isFinite(fa) || fa < 0 || fa > 100000)) throw new Error('見込み額は0以上の数字（万円）で入力してください');
        var faB = fcBefore[1] === '' || fcBefore[1] == null ? '' : Number(fcBefore[1]);
        if (String(fa) !== String(faB)) { fcAfter[1] = fa; changes.push(['見込み額（万円）', faB, fa === '' ? '（自動）' : fa]); }
      }
    }
    if (!changes.length) return { record: idx >= 0 ? salesBoardRecordFromRow20261210_(before.slice(0, 10).concat(fcBefore), idx + 2) : null, changed: 0 };
    after[0] = id || before[0];
    after[7] = by;
    after[8] = key || before[8];
    after[9] = now;
    var rowNo;
    if (idx >= 0) { rowNo = idx + 2; sh.getRange(rowNo, 1, 1, after.length).setValues([after]); }
    else { rowNo = Math.max(1, last) + 1; sh.getRange(rowNo, 1, 1, after.length).setValues([after]); }
    if (fcAfter) sh.getRange(rowNo, 11, 1, 2).setValues([fcAfter]);
    var logSh = salesBoardEnsureSheet20261210_(ss, SB1210_SHEET_LOG, SB1210_LOG_HEADERS);
    var logRows = changes.map(function (c) { return [now, by, after[0], after[8], String(req.name || ''), c[0], c[1] instanceof Date ? c[1] : String(c[1] == null ? '' : c[1]), String(c[2] == null ? '' : c[2]), '画面'] ; });
    logSh.getRange(logSh.getLastRow() + 1, 1, logRows.length, SB1210_LOG_HEADERS.length).setValues(logRows);
    return { record: salesBoardRecordFromRow20261210_(after.slice(0, 10).concat(fcAfter || (idx >= 0 ? sh.getRange(rowNo, 11, 1, 2).getValues()[0] : ['', ''])), rowNo), changed: changes.length };
  } finally {
    lock.releaseLock();
  }
}

function salesBoardWho20261210_(name) {
  var email = '';
  try { email = Session.getActiveUser().getEmail() || ''; } catch (e) {}
  name = String(name || '').trim();
  // 画面・ログには名前だけを残す（メールアドレスは載せない）
  return name || (email ? email.split('@')[0] : '') || '不明';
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
  var cs = ss.getSheetByName(BF_SHEET_CUST);
  var cn = Math.max(1, cs.getLastRow() - BF_HEADER_ROW_CUST);
  var rows = cs.getRange(BF_HEADER_ROW_CUST + 1, 1, cn, 40).getValues();
  var memos = {};
  var log = ss.getSheetByName(BF_SHEET_LOG);
  if (log && log.getLastRow() > BF_HEADER_ROW_LOG) {
    log.getRange(BF_HEADER_ROW_LOG + 1, 1, log.getLastRow() - BF_HEADER_ROW_LOG, 10).getValues().forEach(function (r) {
      var k = String(r[2] || '').trim(), m = String(r[9] || '').trim();
      if (k && m) (memos[k] || (memos[k] = [])).push(m);
    });
  }
  var items = [], byTag = {}, tagCount = 0, seen = {};
  rows.forEach(function (r) {
    var key = String(r[0] || '').trim(), name = String(r[4] || '').trim();
    if (!key || !name || seen[key]) return;
    seen[key] = true;
    var id = salesBoardCleanId20261210_(r[3]);
    var fields = {
      '問合せ内容': String(r[15] || ''), '備考': String(r[31] || ''), '買いかえ': String(r[16] || ''),
      '購入希望時期': String(r[36] || ''), '希望エリア': String(r[37] || ''), 'ローン事前審査': String(r[29] || ''),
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
    var add = HtmlService.createHtmlOutputFromFile('sales_board_ui_buy_20261211').getContent();
    try {
      /* 「再読み込み」の行き先は本番の公開URLに固定（getUrl() はテスト用URLを返すことがあり、開けない画面になるため） */
      var url = 'https://script.google.com/macros/s/AKfycbz7scXqbh7Wbs9O_6uDCOAnnwtW8me4t1GHfPUoKSbqpBTe3vd5Cd1q-JWMGNet8R9prQ/exec';
      add = add.replace("'__SB_BUILD__'", JSON.stringify(SB1215_BUILD)).replace("'__SB_URL__'", JSON.stringify(url));
    } catch (e) {}
    var i = html.lastIndexOf('</body>');
    return i < 0 ? html + add : html.slice(0, i) + add + html.slice(i);
  } catch (e) {
    console.error('salesBoardInject20261210_ ' + e);
    return html;
  }
}

/* =====================================================================
 * AI概算（想定価格の一括下書き）
 * 買いは「問合せ物件の価格（L列）」があるため、それをそのまま概算に使う。
 * 無い場合は「希望価格上限（AM列）」を使う。想定価格が空欄の顧客だけに入れる。
 * ===================================================================== */
function salesBoardParsePrice20261211_(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number' && isFinite(v) && v > 0) return v < 100000 ? v * 10000 : v;   // 2980 → 万円とみなす
  var s = String(v).replace(/[，,\s]/g, '');
  var m = s.match(/([\d.]+)\s*億/);
  var man = 0;
  if (m) { man += Number(m[1]) * 10000; s = s.slice(s.indexOf('億') + 1); }
  var m2 = s.match(/([\d.]+)\s*万/);
  if (m2) man += Number(m2[1]);
  if (man > 0) return Math.round(man) * 10000;
  var m3 = s.match(/^(\d+)(?:円)?$/);
  if (m3) { var n = Number(m3[1]); return n >= 1000000 ? n : (n >= 100 ? n * 10000 : null); }
  return null;
}

function salesBoardPricePlan20261210_() {
  var ss = salesBoardBook20261210_();
  var records = salesBoardReadRecords20261210_(ss);
  var cs = ss.getSheetByName(BF_SHEET_CUST);
  var cn = Math.max(1, cs.getLastRow() - BF_HEADER_ROW_CUST);
  var rows = cs.getRange(BF_HEADER_ROW_CUST + 1, 1, cn, 40).getValues();
  var items = [], skipped = [], seen = {}, byArea = {};
  rows.forEach(function (r) {
    var key = String(r[0] || '').trim(), name = String(r[4] || '').trim();
    if (!key || !name || seen[key]) return;
    seen[key] = true;
    var id = salesBoardCleanId20261210_(r[3]);
    var rec = (id && records.byId[id]) || records.byKey[key];
    if (rec && rec.price != null && rec.price > 0) return;          // 価格が入っている顧客は触らない
    var src = '', price = salesBoardParsePrice20261211_(r[11]);
    if (price) src = '問合せ物件の価格';
    else { price = salesBoardParsePrice20261211_(r[38]); if (price) src = '希望価格上限'; }
    if (!price) { skipped.push(name + '（価格情報なし）'); return; }
    var basis = 'AI概算：' + src + '（' + Math.round(price / 10000) + '万円）';
    items.push({ id: id, key: key, name: name, address: String(r[10] || ''), type: String(r[9] || ''), price: price, basis: basis, area: src, kind: String(r[9] || '種別不明') });
    byArea[src] = (byArea[src] || 0) + 1;
  });
  return { items: items, skipped: skipped, byArea: byArea };
}

/** ドライラン（書き込みなし）。実行ログに一覧を出す */
function salesBoardPriceDryRun20261210() {
  var plan = salesBoardPricePlan20261210_();
  Logger.log('PRICEDRY 対象 ' + plan.items.length + ' 件 / 判定不可 ' + plan.skipped.length + ' 件 ' + JSON.stringify(plan.skipped));
  Logger.log('PRICEDRY 根拠別 ' + JSON.stringify(plan.byArea));
  plan.items.forEach(function (it, i) {
    Logger.log('PD ' + (i + 1) + '\t' + it.name + '\t' + (it.id || '(キー)') + '\t' + it.area + '\t' + (it.price / 10000) + '万円\t' + it.address);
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
 * 月別進捗（読むだけ）。05_対応ログ と 01 の受付日・媒体から集計用の行を返す。
 * 顧客名・電話などは返さない（顧客は番号だけ。内覧・申込の顧客名のみ wins に載せる）。
 * 区分: 0 架電・不通 / 1 架電・通電 / 2 SMS・メール送信 / 3 返信・受信 / 4 内覧実施
 *       5 物件提案・内覧調整 / 6 申込・ローン審査 / 7 長期追客へ / 8 終了・見送り / 9 その他の接点
 * ===================================================================== */
function salesBoardMonthlyCat20261210_(action, result) {
  var a = String(action || '').trim(), r = String(result || '').trim();
  if (!a || /^(データ補修|誤操作取消|手動テキスト登録|メモ追加|新規反響取込)$/.test(a)) return -1;
  if (a === '架電') return /不通/.test(r) ? 0 : 1;
  if (/不通/.test(a)) return 0;
  if (/通電|ヒアリング完了/.test(a)) return 1;
  if (/^(SMS|メール)送信$/.test(a)) return 2;
  if (/返信|受信|折返しあり/.test(a)) return 3;
  if (/内覧実施/.test(a)) return 4;
  if (/物件提案|物件資料|内覧調整|内覧予定/.test(a)) return 5;
  if (/ローン事前審査|申込|買付/.test(a)) return 6;
  if (/長期/.test(a)) return 7;
  if (/対応終了|連絡不要|見送り/.test(a)) return 8;
  return 9;
}
function salesBoardMonthly20261210() {
  var t0 = Date.now();
  var ss = salesBoardBook20261210_();
  var day = function (v) { var ms = salesBoardMs20261210_(v); return ms ? Math.floor((ms + 9 * 3600000) / 86400000) : null; };
  var staff = [], staffIdx = {}, cust = {}, custN = 0, rows = [], wins = [], names = [], nameIdx = {}, medSeen = {};
  var log = ss.getSheetByName(BF_SHEET_LOG);
  if (log && log.getLastRow() > BF_HEADER_ROW_LOG) {
    var n = log.getLastRow() - BF_HEADER_ROW_LOG;
    var ab = log.getRange(BF_HEADER_ROW_LOG + 1, 1, n, 4).getValues();  // A 日時 / B 担当者 / C 顧客ID / D 顧客名
    var fg = log.getRange(BF_HEADER_ROW_LOG + 1, 7, n, 2).getValues();  // G アクション / H 結果
    for (var i = 0; i < n; i++) {
      var cat = salesBoardMonthlyCat20261210_(fg[i][0], fg[i][1]);
      if (cat < 0) continue;
      var d = day(ab[i][0]); if (d == null) continue;
      var s = String(ab[i][1] || '').trim() || '未入力';
      if (!(s in staffIdx)) { staffIdx[s] = staff.length; staff.push(s); }
      var k = String(ab[i][2] || '').trim(); var ci = -1;
      if (k) { if (!(k in cust)) cust[k] = custN++; ci = cust[k]; }
      var nm = String(ab[i][3] || '').trim();
      if (cat === 6) { var mk = nm || k; if (mk && medSeen[mk]) cat = 9; else if (mk) medSeen[mk] = 1; }   // 同じ顧客の申込・審査は最初の1回だけ
      rows.push([d, staffIdx[s], cat, ci]);
      if ((cat === 4 || cat === 6) && nm) { if (!(nm in nameIdx)) { nameIdx[nm] = names.length; names.push(nm); } wins.push([d, staffIdx[s], cat, nameIdx[nm]]); }
    }
  }
  var media = [], mediaIdx = {}, inq = [];
  var cs = ss.getSheetByName(BF_SHEET_CUST);
  if (cs && cs.getLastRow() > BF_HEADER_ROW_CUST) {
    var cr = cs.getRange(BF_HEADER_ROW_CUST + 1, 2, cs.getLastRow() - BF_HEADER_ROW_CUST, 2).getValues();   // B 受付日時 / C 媒体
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
 * 営業ボードから NA だけを書き換える（01 の X:次回対応日・Y:次回対応内容、AJ:更新日時）。
 * 対応ログ（05）には書かない（対応した記録ではないため。放置日数・ステージ判定にも影響しない）。
 * 変更前後は 営業ボード_ログ に残す。他で更新されていたら（revision 不一致）保存しない。
 */
function salesBoardNaSave20261214(req) {
  var r = salesBoardNaSave20261214__impl_(req);
  if (!r || r.changed !== 0) liveTouch20261215_({ kind: 'board', key: req && req.key, name: req && req.name, by: req && req.by, what: 'NA' });
  return r;
}
function salesBoardNaSave20261214__impl_(req) {
  if (!req || !req.key) throw new Error('顧客が特定できません');
  var next = String(req.next || '').trim();
  if (next && !/^\d{4}-\d{2}-\d{2}$/.test(next)) throw new Error('次回対応日が不正です');
  var content = String(req.nextContent || '').replace(/\s+/g, ' ').trim();
  if (content.length > 200) throw new Error('次回対応内容は200文字までです');
  if (!next) throw new Error('次回対応日を入れてください（追客をやめる時はステージを見送りへ）');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error('他の保存が実行中です。少し待って再試行してください');
  try {
    var ss = crmFastBook20261020_(), sh = ss.getSheetByName(BF_SHEET_CUST);
    var row = Number(req.row) || 0;
    var r = (row > BF_HEADER_ROW_CUST && row <= sh.getLastRow()) ? sh.getRange(row, 1, 1, BF_COLS).getValues()[0] : null;
    if (!r || String(r[0]) !== String(req.key)) {
      row = bfFindRow_(sh, String(req.key));
      r = row ? sh.getRange(row, 1, 1, BF_COLS).getValues()[0] : null;
    }
    if (!r) throw new Error('顧客が見つかりません。再読込してください');
    if (crmFastRevision20261020_(r) !== String(req.revision || '')) throw new Error('この顧客は他で更新されています。ボードを再読込してください');
    var nextStr = next ? next.replace(/-/g, '/') : '';
    var beforeD = bfDateOnly_(r[23]), beforeC = String(r[24] == null ? '' : r[24]);
    if (nextStr === beforeD && content === beforeC.replace(/\s+/g, ' ').trim()) {
      return { customer: Object.assign(crmFastCustomer20261020_(r), { row: row }), changed: 0 };
    }
    var now = new Date();
    sh.getRange(row, 24, 1, 2).setValues([[nextStr, content]]);
    sh.getRange(row, 36).setValue(Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss'));
    var logSh = salesBoardEnsureSheet20261210_(ss, SB1210_SHEET_LOG, SB1210_LOG_HEADERS);
    logSh.getRange(logSh.getLastRow() + 1, 1, 1, SB1210_LOG_HEADERS.length).setValues([[
      now, salesBoardWho20261210_(req.by), String(r[3] || ''), String(r[0] || ''), String(r[4] || ''), 'NA',
      (beforeD || '（日付なし）') + ' ／ ' + (beforeC || '（内容なし）'), (nextStr || '（日付なし）') + ' ／ ' + (content || '（内容なし）'), '営業ボード'
    ]]);
    // flush・再読込はしない（関連シートの再計算待ちで遅くなるため）。書いた値から返す
    var updated = r.slice(); updated[23] = nextStr; updated[24] = content;
    return { customer: Object.assign(crmFastCustomer20261020_(updated), { row: row }), changed: 1 };
  } finally {
    lock.releaseLock();
  }
}


/* ---------------- 見込み（月・金額）と 売上目標 ---------------- */
function salesBoardYm20261214_(v) {
  if (v instanceof Date || Object.prototype.toString.call(v) === '[object Date]') return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, SB1210_TZ, 'yyyy-MM');
  var m = String(v == null ? '' : v).match(/(\d{4})\s*[-\/年.]\s*(\d{1,2})/);
  return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? m[1] + '-' + ('0' + Number(m[2])).slice(-2) : '';
}
/** 営業ボード_データ に K 見込み月 / L 見込み額（万円）の見出しを用意（既存の値には触らない） */
function salesBoardEnsureForecastCols20261214_(sh) {
  if (sh.getMaxColumns() < 12) sh.insertColumnsAfter(sh.getMaxColumns(), 12 - sh.getMaxColumns());
  var h = sh.getRange(1, 11, 1, 2).getValues()[0];
  if (!String(h[0] || '') && !String(h[1] || '')) {
    sh.getRange(1, 11, 1, 2).setValues([['見込み月', '見込み額（万円）']]).setFontWeight('bold').setBackground('#e8eef7');
  }
  sh.getRange(2, 11, Math.max(1, sh.getMaxRows() - 1), 1).setNumberFormat('@');   // 2027-01 が日付に化けないよう文字列で保存
}

/*
 * 売上目標は売り・買い共通（1人1つの目標）。保存先は「買い」のスプレッドシート（売りのアプリはオーナー権限で読み書き）。
 *  売上目標           … 年月×担当者：目標（共通）・実績（売り）・実績（買い）・メモ（手入力）
 *  売上目標_自動集計   … 売り/買いそれぞれの見込み（営業ボードの見込み月・額の合計）と、別シートから取り込んだ実績・目標
 *  売上目標_設定       … 表示しない担当者（退職者など）
 */
var SB1214_SIDE = '買い';
var SB1214_GOAL_BOOK_ID = '1TFAfr5UqnW_xK0JtG-XvtAzpIveva4VJ6IU8Uunw_aY';
var SB1214_GOAL_SHEET = '売上目標';
var SB1214_GOAL_HEADERS = ['年月', '担当者', '売上目標（万円・売買共通）', '実績・売り（万円）', '実績・買い（万円）', 'メモ', '更新者', '更新日時', '更新元'];
var SB1214_SNAP_SHEET = '売上目標_自動集計';
var SB1214_SNAP_HEADERS = ['区分', '種類', '年月', '担当者', '金額（万円）', '件数', '更新日時'];
var SB1214_GSET_SHEET = '売上目標_設定';
var SB1214_GSET_HEADERS = ['項目', '値', '説明'];
var SB1214_HIDE_LABEL = '表示しない担当者（退職者など）';
var SB1214_IMP_SHEET = '売上目標_取込設定';
var SB1214_IMP_HEADERS = ['項目', '値', '説明'];
var SB1214_IMP_ITEMS = [
  ['src', '取込元スプレッドシート（URLかID）', '空欄なら取り込まない（手入力だけ）'],
  ['sheet', 'シート名', '例：売上台帳'],
  ['header', '見出しの行', '見出しが何行目か（数字）。例：1'],
  ['ym', '日付（年月）の列', '列の記号（例：A）か見出しの文字（例：契約日）。日付でも「2027/01」でも可'],
  ['staff', '担当者の列', '列の記号か見出しの文字'],
  ['actual', '実績金額の列', '列の記号か見出しの文字（空欄なら取り込まない）'],
  ['target', '目標金額の列', '列の記号か見出しの文字（空欄なら取り込まない）'],
  ['unit', '金額の単位', '「円」か「万円」']
];
function salesGoalBook20261214_() { return salesBoardBook20261210_(); }
function salesGoalSplit20261214_(v) { return String(v == null ? '' : v).split(/[、,，\s]+/).map(function (t) { return t.trim(); }).filter(Boolean); }
function salesGoalReadCfg20261214_(ss) {
  var sh = ss.getSheetByName(SB1214_IMP_SHEET), cfg = {};
  SB1214_IMP_ITEMS.forEach(function (it) { cfg[it[0]] = ''; });
  if (!sh || sh.getLastRow() < 2) return cfg;
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
    SB1214_IMP_ITEMS.forEach(function (it) { if (String(r[0]).trim() === it[1]) cfg[it[0]] = String(r[1] == null ? '' : r[1]).trim(); });
  });
  return cfg;
}
function salesGoalNum20261214_(v) {
  if (typeof v === 'number') return v;
  var t = String(v == null ? '' : v).replace(/[,，円\s]/g, '');
  var man = /万$/.test(t); t = t.replace(/万$/, '');
  if (t === '' || !isFinite(Number(t))) return null;
  return man ? Number(t) * 10000 : Number(t);
}
function salesGoalCol20261214_(spec, head) {
  spec = String(spec || '').trim(); if (!spec) return -1;
  if (/^[A-Za-z]{1,2}$/.test(spec)) { var u = spec.toUpperCase(), n = 0; for (var i = 0; i < u.length; i++) n = n * 26 + (u.charCodeAt(i) - 64); return n - 1; }
  for (var j = 0; j < head.length; j++) if (String(head[j]).trim() === spec) return j;
  throw new Error('列「' + spec + '」が見つかりません（列の記号か、見出しの文字をそのまま入れてください）');
}
/** 別シートから 年月×担当者 の実績・目標を集計（読むだけ） */
function salesGoalImport20261214_(cfg) {
  if (!cfg.src) return { on: false };
  var m = String(cfg.src).match(/\/d\/([-\w]{20,})/), id = m ? m[1] : String(cfg.src).trim();
  var book = SpreadsheetApp.openById(id);
  var sh = cfg.sheet ? book.getSheetByName(cfg.sheet) : book.getSheets()[0];
  if (!sh) throw new Error('シート「' + cfg.sheet + '」が見つかりません');
  var hr = Math.max(1, Number(cfg.header) || 1), last = sh.getLastRow();
  var vals = last >= hr ? sh.getRange(hr, 1, last - hr + 1, sh.getLastColumn()).getValues() : [[]];
  var head = vals[0] || [];
  var cy = salesGoalCol20261214_(cfg.ym, head), cs = salesGoalCol20261214_(cfg.staff, head);
  var ca = salesGoalCol20261214_(cfg.actual, head), ct = salesGoalCol20261214_(cfg.target, head);
  if (cy < 0) throw new Error('日付（年月）の列を指定してください');
  if (ca < 0 && ct < 0) throw new Error('実績金額か目標金額の列を指定してください');
  var div = /^円$/.test(String(cfg.unit || '').trim()) ? 10000 : 1, agg = {}, used = 0, skipped = 0;
  for (var i = 1; i < vals.length; i++) {
    var r = vals[i], ym = salesBoardYm20261214_(r[cy]);
    if (!ym) { if (r.join('') !== '') skipped++; continue; }
    var st = (cs >= 0 ? String(r[cs] == null ? '' : r[cs]).trim() : '') || '（担当者なし）';
    var k = ym + '|' + st, o = agg[k] || (agg[k] = { ym: ym, staff: st, actual: null, target: null });
    if (ca >= 0) { var a = salesGoalNum20261214_(r[ca]); if (a != null) o.actual = Math.round(((o.actual || 0) + a / div) * 10) / 10; }
    if (ct >= 0) { var t = salesGoalNum20261214_(r[ct]); if (t != null) o.target = Math.round(((o.target || 0) + t / div) * 10) / 10; }
    used++;
  }
  return { on: true, src: book.getName() + ' ／ ' + sh.getName(), rows: Object.keys(agg).map(function (k) { return agg[k]; }), used: used, skipped: skipped };
}
function salesGoalReadSnap20261214_(gb) {
  var sh = gb.getSheetByName(SB1214_SNAP_SHEET), out = [];
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, SB1214_SNAP_HEADERS.length).getValues().forEach(function (r) {
    var ym = salesBoardYm20261214_(r[2]); if (!ym || !r[0]) return;
    out.push({ side: String(r[0]).trim(), kind: String(r[1]).trim(), ym: ym, staff: String(r[3] || '').trim(), amt: r[4] === '' || r[4] == null ? null : Number(r[4]), n: r[5] === '' || r[5] == null ? 0 : Number(r[5]),
      at: r[6] instanceof Date || Object.prototype.toString.call(r[6]) === '[object Date]' ? Utilities.formatDate(r[6], SB1210_TZ, 'MM/dd HH:mm') : String(r[6] || '') });
  });
  return out;
}
/** 自動集計の「この区分・種類」の行だけを入れ替える（内容が同じなら書かない） */
function salesGoalSnapPut20261214_(gb, side, kinds, items) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error('他の保存が実行中です。少し待って再試行してください');
  try {
    var sh = salesBoardEnsureSheet20261210_(gb, SB1214_SNAP_SHEET, SB1214_SNAP_HEADERS);
    var last = sh.getLastRow(), rows = last >= 2 ? sh.getRange(2, 1, last - 1, SB1214_SNAP_HEADERS.length).getValues() : [];
    var mine = function (r) { return String(r[0]).trim() === side && kinds.indexOf(String(r[1]).trim()) >= 0; };
    var sig = function (list) { return list.map(function (r) { return [r[1], r[2], r[3], Number(r[4]) || 0, Number(r[5]) || 0].join('|'); }).sort().join('\n'); };
    var now = new Date();
    var next = items.map(function (it) { return [side, it.kind, it.ym, it.staff, it.amt, it.n == null ? '' : it.n, now]; });
    if (sig(rows.filter(mine).map(function (r) { return [r[0], r[1], salesBoardYm20261214_(r[2]), String(r[3]).trim(), r[4], r[5]]; })) === sig(next)) return false;
    var keep = rows.filter(function (r) { return !mine(r) && String(r[0]).trim(); });
    var all = keep.concat(next);
    if (last >= 2) sh.getRange(2, 1, last - 1, SB1214_SNAP_HEADERS.length).clearContent();
    if (all.length) { sh.getRange(2, 3, all.length, 1).setNumberFormat('@'); sh.getRange(2, 1, all.length, SB1214_SNAP_HEADERS.length).setValues(all); }
    return true;
  } finally {
    lock.releaseLock();
  }
}
function salesGoalHide20261214_(gb) {
  var sh = gb.getSheetByName(SB1214_GSET_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  var v = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().filter(function (r) { return String(r[0]).trim() === SB1214_HIDE_LABEL; })[0];
  return v ? salesGoalSplit20261214_(v[1]) : [];
}
/** 表示しない担当者（退職者など）。営業ボードの担当者絞り込み用に10分キャッシュ */
function salesGoalHideCached20261214_() {
  var c = CacheService.getScriptCache(), k = 'sb1214_hide_v1', v = c.get(k);
  if (v != null) { try { return JSON.parse(v); } catch (e) {} }
  var h = [];
  try { h = salesGoalHide20261214_(salesGoalBook20261214_()); } catch (e) { Logger.log('hide ' + e); }
  try { c.put(k, JSON.stringify(h), 600); } catch (e) {}
  return h;
}
/** 売上目標タブ用（目標・実績の手入力、売り/買いの見込み・取込、表示しない担当者） */
function salesGoalLoad20261214() {
  var own = salesBoardBook20261210_(), cfg = salesGoalReadCfg20261214_(own), imp;
  try { imp = salesGoalImport20261214_(cfg); } catch (e) { imp = { on: true, err: e.message || String(e) }; }
  var gb;
  try { gb = salesGoalBook20261214_(); } catch (e) {
    return { side: SB1214_SIDE, err: '共通の売上目標（買いのスプレッドシート）を開けませんでした：' + (e.message || e), rows: [], snap: [], hide: [], cfg: cfg, imp: imp };
  }
  if (imp.on && !imp.err) {
    var items = [];
    imp.rows.forEach(function (r) {
      if (r.actual != null) items.push({ kind: '取込実績', ym: r.ym, staff: r.staff, amt: r.actual, n: '' });
      if (r.target != null) items.push({ kind: '取込目標', ym: r.ym, staff: r.staff, amt: r.target, n: '' });
    });
    try { salesGoalSnapPut20261214_(gb, SB1214_SIDE, ['取込実績', '取込目標'], items); } catch (e) { imp.err = '取込結果を保存できませんでした：' + (e.message || e); }
  } else if (!imp.on) {
    try { salesGoalSnapPut20261214_(gb, SB1214_SIDE, ['取込実績', '取込目標'], []); } catch (e) {}
  }
  var sh = gb.getSheetByName(SB1214_GOAL_SHEET), rows = [];
  if (sh && sh.getLastRow() >= 2) {
    var num = function (v) { return v === '' || v == null || !isFinite(Number(v)) ? null : Number(v); };
    sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues().forEach(function (r, i) {
      var ym = salesBoardYm20261214_(r[0]); if (!ym) return;
      rows.push({ row: i + 2, ym: ym, staff: String(r[1] || '').trim(), target: num(r[2]), actSell: num(r[3]), actBuy: num(r[4]), memo: String(r[5] || '') });
    });
  }
  return { side: SB1214_SIDE, rows: rows, snap: salesGoalReadSnap20261214_(gb), hide: salesGoalHide20261214_(gb), cfg: cfg, imp: imp };
}
/** この側（売り/買い）の見込み（年月×担当者の合計）を自動集計に保存（同じなら書かない） */
function salesGoalFcSync20261214(req) {
  var items = (req && Array.isArray(req.items) ? req.items : []).slice(0, 2000).map(function (it) {
    var ym = salesBoardYm20261214_(it.ym), amt = Math.round(Number(it.amt) * 10) / 10, n = Math.round(Number(it.n) || 0);
    if (!ym || !isFinite(amt) || amt < 0) throw new Error('見込みの値が不正です');
    return { kind: '見込み', ym: ym, staff: String(it.staff || '').trim().slice(0, 40) || '未割当', amt: amt, n: n };
  });
  // 【2026-12-15】月を問わない「売上見込（手入力の合計）」を担当者別に。もう片方のアプリの営業ボード上部（売＋買の合算）に出すため
  var kinds = ['見込み'];
  if (req && Array.isArray(req.total)) {
    var asOf = Utilities.formatDate(new Date(), SB1210_TZ, 'yyyy-MM');
    kinds.push('見込み合計');
    req.total.slice(0, 500).forEach(function (it) {
      var amt = Math.round(Number(it.amt) * 10) / 10, n = Math.round(Number(it.n) || 0);
      if (!isFinite(amt) || amt < 0) throw new Error('見込みの値が不正です');
      items.push({ kind: '見込み合計', ym: asOf, staff: String(it.staff || '').trim().slice(0, 40) || '未割当', amt: amt, n: n });
    });
  }
  var gb = salesGoalBook20261214_();
  var changed = salesGoalSnapPut20261214_(gb, SB1214_SIDE, kinds, items);
  return { changed: changed ? 1 : 0, snap: salesGoalReadSnap20261214_(gb) };
}
/** 目標（共通）・実績（売り/買い）・メモを1か所だけ保存。変更前後は この側の 営業ボード_ログ へ */
function salesGoalSave20261214(req) {
  var r = salesGoalSave20261214__impl_(req);
  if (!r || r.changed !== 0) liveTouch20261215_({ kind: 'goal', key: req && req.key, name: req && req.name, by: req && req.by, what: '売上目標' });
  return r;
}
function salesGoalSave20261214__impl_(req) {
  var ym = salesBoardYm20261214_(req && req.ym), staff = String(req && req.staff || '').trim(), field = String(req && req.field || '');
  if (!ym || !staff) throw new Error('年月と担当者が必要です');
  var col = { target: 3, actSell: 4, actBuy: 5, memo: 6 }[field];
  if (!col) throw new Error('保存する項目が不正です');
  var v;
  if (field === 'memo') v = String(req.value == null ? '' : req.value).slice(0, 200);
  else {
    v = req.value === '' || req.value == null ? '' : Math.round(Number(req.value) * 10) / 10;
    if (v !== '' && (!isFinite(v) || v < 0 || v > 1000000)) throw new Error('金額は0以上の数字（万円）で入力してください');
  }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error('他の保存が実行中です。少し待って再試行してください');
  try {
    var gb = salesGoalBook20261214_(), sh = salesBoardEnsureSheet20261210_(gb, SB1214_GOAL_SHEET, SB1214_GOAL_HEADERS), last = sh.getLastRow(), row = 0;
    var keys = last >= 2 ? sh.getRange(2, 1, last - 1, 2).getValues() : [];
    for (var i = 0; i < keys.length; i++) if (salesBoardYm20261214_(keys[i][0]) === ym && String(keys[i][1]).trim() === staff) { row = i + 2; break; }
    var before = row ? sh.getRange(row, col).getValue() : '';
    if (String(before) === String(v)) return { ym: ym, staff: staff, field: field, value: v, changed: 0 };
    var by = salesBoardWho20261210_(req.by), now = new Date();
    if (!row) { row = Math.max(1, last) + 1; sh.getRange(row, 1).setNumberFormat('@'); sh.getRange(row, 1, 1, 2).setValues([[ym, staff]]); }
    sh.getRange(row, col).setValue(v);
    sh.getRange(row, 7, 1, 3).setValues([[by, now, SB1214_SIDE + 'の営業ボード']]);
    var label = { target: '売上目標（売買共通）', actSell: '実績・売り', actBuy: '実績・買い', memo: '売上メモ' }[field];
    var logSh = salesBoardEnsureSheet20261210_(salesBoardBook20261210_(), SB1210_SHEET_LOG, SB1210_LOG_HEADERS);
    logSh.getRange(logSh.getLastRow() + 1, 1, 1, SB1210_LOG_HEADERS.length).setValues([[now, by, '', '', staff, label + '（' + ym + '）', String(before), String(v), '売上目標タブ']]);
    return { ym: ym, staff: staff, field: field, value: v, changed: 1 };
  } finally {
    lock.releaseLock();
  }
}
/** 表示しない担当者（退職者など）を保存（売り・買い共通） */
function salesGoalHideSave20261214(req) {
  var r = salesGoalHideSave20261214__impl_(req);
  if (!r || r.changed !== 0) liveTouch20261215_({ kind: 'goal', key: req && req.key, name: req && req.name, by: req && req.by, what: '売上目標' });
  return r;
}
function salesGoalHideSave20261214__impl_(req) {
  var names = salesGoalSplit20261214_(req && req.hide).slice(0, 30), text = names.join('、');
  var gb = salesGoalBook20261214_(), sh = salesBoardEnsureSheet20261210_(gb, SB1214_GSET_SHEET, SB1214_GSET_HEADERS);
  var last = sh.getLastRow(), labels = last >= 2 ? sh.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return String(r[0]).trim(); }) : [];
  var i = labels.indexOf(SB1214_HIDE_LABEL), row = i >= 0 ? i + 2 : Math.max(1, last) + 1;
  var before = i >= 0 ? String(sh.getRange(row, 2).getValue() || '') : '';
  try { CacheService.getScriptCache().remove('sb1214_hide_v1'); } catch (e) {}
  if (before !== text) {
    sh.getRange(row, 1, 1, 3).setValues([[SB1214_HIDE_LABEL, text, 'ここに入れた担当者は売上目標タブに出しません（、区切り）。売り・買い共通']]);
    var logSh = salesBoardEnsureSheet20261210_(salesBoardBook20261210_(), SB1210_SHEET_LOG, SB1210_LOG_HEADERS);
    logSh.getRange(logSh.getLastRow() + 1, 1, 1, SB1210_LOG_HEADERS.length).setValues([[new Date(), salesBoardWho20261210_(req && req.by), '', '', '', '売上目標：' + SB1214_HIDE_LABEL, before, text, '売上目標タブ']]);
  }
  return salesGoalLoad20261214();
}
/** 取込設定（この側の実績を取り込む元）を保存して、すぐ読み直す（取込元へは読むだけ） */
function salesGoalCfgSave20261214(req) {
  var r = salesGoalCfgSave20261214__impl_(req);
  if (!r || r.changed !== 0) liveTouch20261215_({ kind: 'goal', key: req && req.key, name: req && req.name, by: req && req.by, what: '売上目標' });
  return r;
}
function salesGoalCfgSave20261214__impl_(req) {
  var ss = salesBoardBook20261210_();
  var sh = ss.getSheetByName(SB1214_IMP_SHEET);
  if (!sh) {
    sh = salesBoardEnsureSheet20261210_(ss, SB1214_IMP_SHEET, SB1214_IMP_HEADERS);
    sh.getRange(2, 1, SB1214_IMP_ITEMS.length, 3).setValues(SB1214_IMP_ITEMS.map(function (it) { return [it[1], '', it[2]]; }));
    sh.setColumnWidth(1, 220); sh.setColumnWidth(2, 360); sh.setColumnWidth(3, 460);
  }
  var cur = salesGoalReadCfg20261214_(ss), labels = sh.getRange(2, 1, Math.max(1, sh.getLastRow() - 1), 1).getValues().map(function (r) { return String(r[0]).trim(); });
  var by = salesBoardWho20261210_(req && req.by), now = new Date(), logs = [];
  SB1214_IMP_ITEMS.forEach(function (it) {
    if (!req || !(it[0] in req)) return;
    var v = String(req[it[0]] == null ? '' : req[it[0]]).trim().slice(0, 300);
    if (v === cur[it[0]]) return;
    var i = labels.indexOf(it[1]), row;
    if (i < 0) { row = sh.getLastRow() + 1; sh.getRange(row, 1, 1, 3).setValues([[it[1], '', it[2]]]); labels.push(it[1]); } else row = i + 2;
    sh.getRange(row, 2).setNumberFormat('@').setValue(v);
    logs.push([now, by, '', '', '', '売上取込設定（' + SB1214_SIDE + '）：' + it[1], cur[it[0]], v, '売上目標タブ']);
  });
  if (logs.length) {
    var logSh = salesBoardEnsureSheet20261210_(ss, SB1210_SHEET_LOG, SB1210_LOG_HEADERS);
    logSh.getRange(logSh.getLastRow() + 1, 1, logs.length, SB1210_LOG_HEADERS.length).setValues(logs);
  }
  return salesGoalLoad20261214();
}

/* =====================================================================
 * 【2026-12-15】詳細パネルから顧客情報をその場で直す ／ 古いNAの一括整理
 * どちらも「変更前の値が画面で見た値と同じ時だけ」書き換え、営業ボード_ログに変更前後を残す。
 * ===================================================================== */
function sb1215Cfg_() {
  if (SB1214_SIDE === '売り') return {
    sheet: '01_顧客ステータス管理', first: 2, keyCol: 32, nameCol: 3, idCol: 31, staffCol: 8, statusCols: [14], naCol: 16, stampCol: 0,
    fields: {
      name: { col: 3, label: '顧客名', max: 60 }, phone: { col: 4, label: '電話番号', type: 'phone' }, email: { col: 5, label: 'メール', type: 'email' },
      address: { col: 6, label: '物件住所', max: 200 }, ptype: { col: 7, label: '物件種別', max: 40 }, staff: { col: 8, label: '担当者', type: 'staff' },
      reason: { col: 9, label: '売却理由', max: 500 }
    }
  };
  return {
    sheet: '01_顧客ステータス管理', first: 5, keyCol: 1, nameCol: 5, idCol: 4, staffCol: 18, statusCols: [20, 21], naCol: 24, stampCol: 36,
    fields: {
      name: { col: 5, label: '顧客名', max: 60 }, phone: { col: 7, label: '電話番号', type: 'phone' }, email: { col: 8, label: 'メール', type: 'email' },
      property: { col: 9, label: '問合せ物件', max: 200 }, ptype: { col: 10, label: '物件種別', max: 40 }, address: { col: 11, label: '所在地', max: 200 },
      staff: { col: 18, label: '担当者', type: 'staff' }, temp: { col: 22, label: '温度感', max: 40 }, when: { col: 37, label: '購入希望時期', max: 60 },
      area: { col: 38, label: '希望エリア', max: 200 }, budget: { col: 39, label: '希望価格上限', max: 60 }, madori: { col: 40, label: '希望間取り', max: 60 }
    }
  };
}
function sb1215Str_(v) {
  if (v instanceof Date || Object.prototype.toString.call(v) === '[object Date]') return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, SB1210_TZ, 'yyyy/MM/dd');
  return String(v == null ? '' : v).replace(/\r\n/g, '\n').trim();
}
function sb1215StaffList_(ss) {
  try { if (typeof bfStaffList_ === 'function') return bfStaffList_(ss); } catch (e) {}
  try { if (typeof p03CanonicalStaffList_ === 'function') return p03CanonicalStaffList_(); } catch (e) {}
  return [];
}
function sb1215FindRow_(sh, cfg, key, hint) {
  var last = sh.getLastRow();
  if (hint >= cfg.first && hint <= last && String(sh.getRange(hint, cfg.keyCol).getValue()).trim() === key) return hint;
  var n = last - cfg.first + 1; if (n < 1) return 0;
  var keys = sh.getRange(cfg.first, cfg.keyCol, n, 1).getValues();
  for (var i = 0; i < keys.length; i++) if (String(keys[i][0]).trim() === key) return cfg.first + i;
  return 0;
}
function sb1215Customer_(vals, row) {
  try { if (typeof crmFastCustomer20261020_ === 'function') { var c = crmFastCustomer20261020_(vals); c.row = row; return c; } } catch (e) {}
  return null;
}
/** 詳細パネルの項目をその場で変更（mode:'read' は今の値を返すだけ） */
function salesBoardCustEdit20261215(req) {
  var r = salesBoardCustEdit20261215__impl_(req);
  if (r && r.changed) liveTouch20261215_({ kind: 'cust', key: req.key, name: r.customer && r.customer.name, by: req.by, what: (sb1215Cfg_().fields[req.field] || {}).label || '顧客情報' });
  return r;
}
function salesBoardCustEdit20261215__impl_(req) {
  var cfg = sb1215Cfg_(), ss = salesBoardBook20261210_(), sh = ss.getSheetByName(cfg.sheet);
  var key = String(req && req.key || '').trim();
  if (!sh || !key) throw new Error('顧客が見つかりません');
  var row = sb1215FindRow_(sh, cfg, key, Number(req.row));
  if (!row) throw new Error('顧客が見つかりません（行が移動した可能性があります。再読み込みしてください）');
  var width = sh.getLastColumn();
  if (req.mode === 'read') {
    var rv = sh.getRange(row, 1, 1, width).getValues()[0], out = {};
    Object.keys(cfg.fields).forEach(function (k) { out[k] = sb1215Str_(rv[cfg.fields[k].col - 1]); });
    return { key: key, row: row, values: out, staff: sb1215StaffList_(ss) };
  }
  var f = cfg.fields[String(req.field || '')];
  if (!f) throw new Error('変更できない項目です');
  var v = String(req.value == null ? '' : req.value).replace(/\r\n/g, '\n').trim();
  if (v.length > (f.max || 300)) throw new Error(f.label + 'が長すぎます');
  if (f.type === 'staff' && v && v !== '未設定' && sb1215StaffList_(ss).indexOf(v) < 0) throw new Error('担当者を一覧から選んでください');
  if (f.type === 'email' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new Error('メールアドレスの形が正しくありません');
  if (f.type === 'phone') { v = v.replace(/[０-９]/g, function (d) { return String.fromCharCode(d.charCodeAt(0) - 0xFEE0); }).replace(/[‐－ー−]/g, '-').replace(/\s+/g, ''); if (v && !/^\+?[\d-]{6,20}$/.test(v)) throw new Error('電話番号は数字（とハイフン）で入力してください'); }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error('他の保存が実行中です。少し待って再試行してください');
  try {
    row = sb1215FindRow_(sh, cfg, key, row);
    if (!row) throw new Error('顧客が見つかりません');
    var cell = sh.getRange(row, f.col), before = sb1215Str_(cell.getValue());
    if (req.ifUnassigned && f.type === 'staff' && before && !/^(?:未設定|担当者?未設定|未割当|担当未割当|未確認|不明)$/.test(before)) {
      throw new Error('ほかの人が先に担当者を「' + before + '」にしました。再読み込みしてください');
    }
    if ('before' in req && before !== sb1215Str_(req.before)) {
      throw new Error('ほかの人が先に「' + f.label + '」を変更しました（今：' + (before || '空欄') + '）。もう一度開いて入力してください');
    }
    var changed = before !== v;
    if (changed) {
      if (f.type === 'phone' || f.type === 'email') cell.setNumberFormat('@');
      cell.setValue(v);
      if (cfg.stampCol) sh.getRange(row, cfg.stampCol).setValue(new Date());
      var rv2 = sh.getRange(row, 1, 1, width).getValues()[0];
      var logSh = salesBoardEnsureSheet20261210_(ss, SB1210_SHEET_LOG, SB1210_LOG_HEADERS);
      logSh.getRange(logSh.getLastRow() + 1, 1, 1, SB1210_LOG_HEADERS.length).setValues([[new Date(), salesBoardWho20261210_(req.by), sb1215Str_(rv2[cfg.idCol - 1]), key, sb1215Str_(rv2[cfg.nameCol - 1]), f.label, before, v, '詳細パネル']]);
    }
    var cur = sh.getRange(row, 1, 1, width).getValues()[0];
    return { changed: changed ? 1 : 0, field: String(req.field), before: before, value: v, customer: sb1215Customer_(cur, row) };
  } finally {
    lock.releaseLock();
  }
}
function sb1215Day_(v) {   // 次回対応日 → 'yyyy/MM/dd'（読めなければ ''）
  if (v instanceof Date || Object.prototype.toString.call(v) === '[object Date]') return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, SB1210_TZ, 'yyyy/MM/dd');
  if (typeof v === 'number' && v > 20000 && v < 80000) return Utilities.formatDate(new Date(Math.round((v - 25569) * 86400000)), 'UTC', 'yyyy/MM/dd');
  var m = String(v == null ? '' : v).match(/(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})/);
  return m ? m[1] + '/' + ('0' + m[2]).slice(-2) + '/' + ('0' + m[3]).slice(-2) : '';
}
/* 自動で入る定型のNA（明確な理由とは見なさない） */
var SB1215_NA_AUTO = /^$|^（イエウール運営:|初回架電|再架電|追客メール|^状況確認$|長期未対応整理|バックログ繰越|査定方法確認・次回連絡|査定書到着確認|査定書作成・送付|メール後フォロー架電|^メール追客$|媒介意思確認・提案フォロー|訪問査定日程確認|正しい(電話番号|連絡先)|内容を確認し次アクション|メールで初回連絡|長期状況確認メール|^再架電・SMS・メール$/;
/** NAの日付が days 日以上前の顧客を一覧（mode:'apply' で選んだ行のNA＝次回対応日・内容を空欄に） */
function salesBoardNaCleanup20261215(req) {
  var cfg = sb1215Cfg_(), ss = salesBoardBook20261210_(), sh = ss.getSheetByName(cfg.sheet);
  if (!sh) throw new Error('顧客シートが見つかりません');
  var days = Math.max(30, Math.min(365, Number(req && req.days) || 60));
  var today = Utilities.formatDate(new Date(), SB1210_TZ, 'yyyy/MM/dd');
  var cut = Utilities.formatDate(new Date(new Date(today.replace(/\//g, '-') + 'T00:00:00+09:00').getTime() - days * 86400000), SB1210_TZ, 'yyyy/MM/dd');
  var last = sh.getLastRow(), n = last - cfg.first + 1;
  if (n < 1) return { cut: cut, days: days, items: [] };
  var width = Math.max(cfg.keyCol, cfg.naCol + 1, cfg.staffCol, cfg.nameCol, cfg.idCol, Math.max.apply(null, cfg.statusCols));
  if (req && req.mode === 'apply') {
    var want = Array.isArray(req.items) ? req.items.slice(0, 2000) : [];
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) throw new Error('他の保存が実行中です。少し待って再試行してください');
    try {
      var vals = sh.getRange(cfg.first, 1, n, width).getValues(), done = [], skipped = [], logs = [], now = new Date(), by = salesBoardWho20261210_(req.by);
      var naA1 = [], stA1 = [];
      want.forEach(function (it) {
        var i = Number(it.row) - cfg.first, r = vals[i];
        var ok = r && String(r[cfg.keyCol - 1]).trim() === String(it.key) && sb1215Day_(r[cfg.naCol - 1]) === String(it.next) && sb1215Str_(r[cfg.naCol]) === sb1215Str_(it.content) && String(it.next) <= cut;
        if (!ok) { skipped.push(it.key); return; }
        naA1.push(sh.getRange(Number(it.row), cfg.naCol, 1, 2).getA1Notation());
        if (cfg.stampCol) stA1.push(sh.getRange(Number(it.row), cfg.stampCol).getA1Notation());
        logs.push([now, by, sb1215Str_(r[cfg.idCol - 1]), String(it.key), sb1215Str_(r[cfg.nameCol - 1]), 'NA一括整理（' + days + '日以上前のNAを消す）', it.next + ' ' + sb1215Str_(it.content), '（なし）', '営業ボード']);
        done.push(String(it.key));
      });
      if (naA1.length) sh.getRangeList(naA1).clearContent();   // NA（次回対応日・内容）だけを空欄に（書式はそのまま）
      if (stA1.length) sh.getRangeList(stA1).setValue(now);
      if (logs.length) {
        var logSh = salesBoardEnsureSheet20261210_(ss, SB1210_SHEET_LOG, SB1210_LOG_HEADERS);
        logSh.getRange(logSh.getLastRow() + 1, 1, logs.length, SB1210_LOG_HEADERS.length).setValues(logs);
        liveTouch20261215_({ kind: 'cust', by: req.by, what: 'NA一括整理 ' + logs.length + '件' });
      }
      return { done: done, skipped: skipped, cut: cut };
    } finally {
      lock.releaseLock();
    }
  }
  var rows = sh.getRange(cfg.first, 1, n, width).getValues(), freq = {}, items = [];
  rows.forEach(function (r) { var c = sb1215Str_(r[cfg.naCol]); if (c) freq[c] = (freq[c] || 0) + 1; });
  rows.forEach(function (r, i) {
    var key = String(r[cfg.keyCol - 1] || '').trim(), next = sb1215Day_(r[cfg.naCol - 1]);
    if (!key || !next || next > cut) return;
    var content = sb1215Str_(r[cfg.naCol]);
    var auto = SB1215_NA_AUTO.test(content) || (freq[content] || 0) >= 3;
    items.push({ row: cfg.first + i, key: key, name: sb1215Str_(r[cfg.nameCol - 1]), staff: sb1215Str_(r[cfg.staffCol - 1]), status: cfg.statusCols.map(function (c) { return sb1215Str_(r[c - 1]); }).filter(Boolean).join('・'), next: next, content: content, auto: auto });
  });
  items.sort(function (a, b) { return a.next < b.next ? -1 : a.next > b.next ? 1 : a.row - b.row; });
  return { cut: cut, days: days, items: items };
}

/* =====================================================================
 * 【2026-12-15】複数人の更新をすぐ知らせる（ライブ更新）
 * 保存のたびに「最終更新の目印」をスクリプトのキャッシュに残し、開いている画面が約20秒ごとに確認する。
 * シートを直接編集した場合も onEdit で同じ目印を更新。シートの中身は読まない・書かない。
 * ===================================================================== */
var SB1215_LIVE_KEY = 'sb1215_live_v1';
/** 画面の版。デプロイのたびに変える → 古い画面を開いたままの人に「再読み込み」を案内する */
var SB1215_BUILD = '20261225-4';
function liveTouch20261215_(ev) {
  try {
    var c = CacheService.getScriptCache(), lock = LockService.getScriptLock(), got = false;
    try { got = lock.tryLock(1500); } catch (e) {}
    try {
      var cur = null; try { cur = JSON.parse(c.get(SB1215_LIVE_KEY) || 'null'); } catch (e) {}
      cur = cur || { v: 0, ev: [] };
      var now = Date.now(), v = Math.max(now, (Number(cur.v) || 0) + 1);
      var e2 = { v: v, at: now, kind: String(ev && ev.kind || 'cust'), key: String(ev && ev.key || '').slice(0, 200), name: String(ev && ev.name || '').slice(0, 60), by: String(ev && ev.by || '').replace(/\s*\/\s*\S+@\S+/g, '').replace(/\S+@\S+/g, '').slice(0, 60), what: String(ev && ev.what || '').slice(0, 40) };
      var list = (cur.ev || []).filter(function (x) { return now - (x.at || 0) < 15 * 60 * 1000; });
      list.push(e2); if (list.length > 40) list = list.slice(-40);
      c.put(SB1215_LIVE_KEY, JSON.stringify({ v: v, ev: list }), 21600);
    } finally { if (got) lock.releaseLock(); }
  } catch (e) { try { Logger.log('liveTouch ' + e); } catch (x) {} }
}
/** 画面から約20秒ごとに呼ぶ（キャッシュを1つ読むだけ） */
function liveCheck20261215(since) {
  var c = CacheService.getScriptCache(), raw = c.get(SB1215_LIVE_KEY), o = null;
  try { o = JSON.parse(raw || 'null'); } catch (e) {}
  if (!o) { o = { v: Date.now(), ev: [] }; c.put(SB1215_LIVE_KEY, JSON.stringify(o), 21600); }
  var s = Number(since) || 0;
  return { v: o.v, ev: (o.ev || []).filter(function (x) { return x.v > s; }), now: Date.now(), hook: SB1215_LIVE_HOOK, build: SB1215_BUILD };
}
/* 既存の保存処理（顧客対応の記録・履歴訂正）と onEdit は中身を変えずに「保存の後に目印を残す」だけ足す */
var SB1215_LIVE_HOOK = {};
(function () {
  var G = (typeof globalThis !== 'undefined') ? globalThis : this;
  function wrap(name, mk) {
    try {
      var o = G[name];
      if (typeof o !== 'function' || o.__live1215) return;
      var w = function () {
        var r = o.apply(this, arguments);
        try { var ev = mk(arguments[0] || {}, r); if (ev) liveTouch20261215_(ev); } catch (e) {}
        return r;
      };
      w.__live1215 = 1;
      G[name] = w;
      SB1215_LIVE_HOOK[name] = 1;
    } catch (e) {}
  }
  wrap('crmFastSave20261020', function (q, r) { var c = r && r.customer || {}; return { kind: 'cust', key: q.key, name: c.name || '', by: q.staff || '', what: q.action || '対応' }; });
  wrap('crmFastLogCorrect20261021', function (q) { return { kind: 'cust', key: q.key, by: q.corrector || '', what: '履歴の訂正' }; });
  wrap('onEdit', function (e) {
    var sh = ''; try { sh = e && e.range ? e.range.getSheet().getName() : ''; } catch (x) {}
    return { kind: /売上目標/.test(sh) ? 'goal' : 'sheet', what: 'シート直接編集' + (sh ? '（' + sh + '）' : '') };
  });
})();

/* ---------------- 提案書・資料の保存（ドロップで保存 → Drive の専用フォルダ）【2026-12-19 売りから移植】
 * 買いの Web アプリは「開いた人のアカウント」で動くため、保存先フォルダは最初に作った人が
 * 買いのスプレッドシートの編集者全員と共有する。2人目以降はそのフォルダへ保存する（各自で別フォルダを作らない）。
 * ---------------------------------------------------------------------------------- */
var SB1214_DOC_SHEET = '営業ボード_資料';
var SB1214_DOC_HEADERS = ['登録日時', '問合せ番号', '顧客ID', '顧客名', 'ファイル名', 'ファイルID', '種類', 'サイズ', '登録者', '状態'];
var SB1214_DOC_ROOT = '営業ボード_提案書・資料（買い・自動保存）';
var SB1214_DOC_MAX = 15 * 1024 * 1024;
function salesBoardDocRoot20261214_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('SB1214_DOC_FOLDER_ID');
  if (id) {
    var f = null;
    try { f = DriveApp.getFolderById(id); } catch (e) { f = null; }
    if (f && !f.isTrashed()) return f;
    if (!f) throw new Error('資料の保存先フォルダ「' + SB1214_DOC_ROOT + '」を開けません。フォルダを作った人に共有を頼んでください');
  }
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var again = props.getProperty('SB1214_DOC_FOLDER_ID');
    if (again && again !== id) return DriveApp.getFolderById(again);
    var folder = DriveApp.getRootFolder().createFolder(SB1214_DOC_ROOT);
    try {
      var me = String(Session.getActiveUser().getEmail() || '').toLowerCase();
      var eds = salesBoardBook20261210_().getEditors().map(function (u) { return String(u.getEmail() || ''); })
        .filter(function (m) { return m && m.toLowerCase() !== me; });
      if (eds.length) folder.addEditors(eds);
    } catch (e) { Logger.log('doc share ' + e); }
    props.setProperty('SB1214_DOC_FOLDER_ID', folder.getId());
    return folder;
  } finally { lock.releaseLock(); }
}
function salesBoardDocFromRow20261214_(r, row) {
  return { row: row, time: r[0] instanceof Date ? Utilities.formatDate(r[0], SB1210_TZ, 'yyyy/MM/dd HH:mm') : String(r[0] || ''), id: String(r[1] || '').trim(), key: String(r[2] || '').trim(),
    file: String(r[4] || ''), fileId: String(r[5] || ''), mime: String(r[6] || ''), size: Number(r[7]) || 0, by: String(r[8] || '') };
}
/** 顧客ごとの資料一覧（読むだけ・非表示は除く） */
function salesBoardDocsRead20261214_(ss) {
  var sh = ss.getSheetByName(SB1214_DOC_SHEET), out = [];
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, SB1214_DOC_HEADERS.length).getValues().forEach(function (r, i) {
    if (String(r[9] || '').trim() === '非表示' || !r[5]) return;
    out.push(salesBoardDocFromRow20261214_(r, i + 2));
  });
  return out;
}
function salesBoardDocList20261214() { return salesBoardDocsRead20261214_(salesBoardBook20261210_()); }
/** ドロップされたファイルを Drive の「営業ボード_提案書・資料（買い・自動保存）／顧客」フォルダへ保存し、一覧シートに1行追加 */
function salesBoardDocUpload20261214(req) {
  var r = salesBoardDocUpload20261214__impl_(req);
  if (!r || r.changed !== 0) liveTouch20261215_({ kind: 'board', key: req && req.key, name: req && req.name, by: req && req.by, what: '資料' });
  return r;
}
function salesBoardDocUpload20261214__impl_(req) {
  if (!req || (!req.id && !req.key)) throw new Error('顧客が特定できません');
  var name = String(req.file || '').replace(/[\\\/:*?"<>|\r\n]+/g, '_').trim().slice(0, 120) || '資料';
  var mime = String(req.mime || 'application/octet-stream');
  if (!/^(application\/pdf|image\/|application\/vnd\.openxmlformats|application\/vnd\.ms-excel|application\/msword)/.test(mime)) throw new Error('PDF・画像・Excel・Word のファイルだけ保存できます');
  var bytes = Utilities.base64Decode(String(req.b64 || ''));
  if (!bytes.length) throw new Error('ファイルが空です');
  if (bytes.length > SB1214_DOC_MAX) throw new Error('ファイルが大きすぎます（15MBまで）');
  var root = salesBoardDocRoot20261214_();
  var label = (String(req.key || '').trim() || String(req.id || '').trim() || 'ID無し') + '_' + String(req.name || '').replace(/[\\\/:*?"<>|\r\n]+/g, '_').trim().slice(0, 40);
  var it = root.getFoldersByName(label), sub = it.hasNext() ? it.next() : root.createFolder(label);
  var file = sub.createFile(Utilities.newBlob(bytes, mime, name));
  var now = new Date(), by = salesBoardWho20261210_(req.by);
  var ss = salesBoardBook20261210_();
  var sh = salesBoardEnsureSheet20261210_(ss, SB1214_DOC_SHEET, SB1214_DOC_HEADERS);
  var row = [now, String(req.id || '').trim(), String(req.key || '').trim(), String(req.name || ''), name, file.getId(), mime, bytes.length, by, ''];
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  var rowNo;
  try { rowNo = sh.getLastRow() + 1; sh.getRange(rowNo, 1, 1, row.length).setValues([row]); } finally { lock.releaseLock(); }
  var logSh = salesBoardEnsureSheet20261210_(ss, SB1210_SHEET_LOG, SB1210_LOG_HEADERS);
  logSh.getRange(logSh.getLastRow() + 1, 1, 1, SB1210_LOG_HEADERS.length).setValues([[now, by, row[1], row[2], row[3], '資料', '', name, '営業ボード']]);
  return salesBoardDocFromRow20261214_(row, rowNo);
}
/** 一覧から外す（Drive のファイルは消さない。状態に「非表示」と入れるだけ） */
function salesBoardDocHide20261214(req) {
  var r = salesBoardDocHide20261214__impl_(req);
  if (!r || r.changed !== 0) liveTouch20261215_({ kind: 'board', key: req && req.key, name: req && req.name, by: req && req.by, what: '資料' });
  return r;
}
function salesBoardDocHide20261214__impl_(req) {
  var ss = salesBoardBook20261210_(), sh = ss.getSheetByName(SB1214_DOC_SHEET), row = Number(req && req.row) || 0;
  if (!sh || row < 2 || row > sh.getLastRow()) throw new Error('対象が見つかりません。再読込してください');
  var r = sh.getRange(row, 1, 1, SB1214_DOC_HEADERS.length).getValues()[0];
  if (String(r[5]) !== String(req.fileId || '')) throw new Error('対象が見つかりません。再読込してください');
  sh.getRange(row, 10).setValue('非表示');
  var logSh = salesBoardEnsureSheet20261210_(ss, SB1210_SHEET_LOG, SB1210_LOG_HEADERS);
  logSh.getRange(logSh.getLastRow() + 1, 1, 1, SB1210_LOG_HEADERS.length).setValues([[new Date(), salesBoardWho20261210_(req.by), r[1], r[2], r[3], '資料（一覧から外す）', r[4], '非表示（Driveのファイルは残す）', '営業ボード']]);
  return { row: row, hidden: 1 };
}


/* =====================================================================
 * 【2026-12-22】日別目標（朝礼で目標・夕礼で結果）売り・買い共通
 *  目標（手入力）   … 買いのスプレッドシート「日別目標」（日付×区分×担当者×項目）
 *  実績（自動集計） … 買いのスプレッドシート「日別実績_自動集計」
 *     架電・アポ・媒介/買付 … それぞれのアプリが自分の対応ログ（＋営業ボードのステージ変更）から数えて書く
 *     チラシ             … 日報報告「日別入力…」シート（チラシ管理）の配布枚数。査定チラシ・売却募集＝売り、それ以外＝買い
 *  シートの顧客データは書き換えない（読むだけ）。目標の変更前後は この側の 営業ボード_ログ へ。
 * ===================================================================== */
var SB1222_GOAL_SHEET = '日別目標';
var SB1222_GOAL_HEADERS = ['日付', '区分', '担当者', '項目', '目標', '更新者', '更新日時'];
var SB1222_ACT_SHEET = '日別実績_自動集計';
var SB1222_ACT_HEADERS = ['区分', '日付', '担当者', '項目', '件数', '更新日時'];
var SB1222_FLYER_BOOK = '10ZQUrlsCgvpcXybcZg-vV76jlpMaUVFiAQUWT-oa83w';   // 日報報告（チラシ管理）
var SB1222_FLYER_SELL = /査定|売却/;                                     // チラシ種類がこれなら売り。ほかは買い
var SB1222_ITEMS = { '売り': ['チラシ', '架電', 'アポ', '媒介'], '買い': ['チラシ', '架電', 'アポ', '買付'] };
function dailyCfg20261222_() {
  if (SB1214_SIDE === '売り') return {
    log: '06_対応ログ', head: 1, width: 9, cStaff: 1, cCust: 2, cAct: 5, cRes: 6, cMemo: 8,
    apo: /訪問査定(予定|アポ)/, win: /媒介取得/, winNot: null, apoStage: '訪問査定アポ', winStage: '媒介取得', call: /^電話番号誤り$/, boardCust: 4
  };
  return {
    log: '05_対応ログ', head: 3, width: 10, cStaff: 1, cCust: 2, cAct: 6, cRes: 7, cMemo: 9,
    apo: /内覧(予定|確定|日程確定)/, win: /申込|買付/, winNot: /検討/, apoStage: '内覧', winStage: '申込・ローン', call: null, boardCust: 3
  };
}
function dailyDay20261222_(v) {
  var ms = salesBoardMs20261210_(v);
  return ms ? Utilities.formatDate(new Date(ms), SB1210_TZ, 'yyyy-MM-dd') : '';
}
function dailyYm20261222_(v) { var m = String(v || '').match(/^(\d{4})-(\d{2})$/); return m ? m[0] : ''; }
/** 実施: 電話/SMS … の「電話」（☎ワンクリックの記録もここに入る） */
function dailyPhoned20261222_(memo) {
  var m = String(memo || '').normalize('NFKC').match(/^実施\s*:\s*([^\r\n]*?)(?:\s+\/\s+|$)/);
  return !!(m && m[1].split('/').some(function (t) { return t.trim() === '電話'; }));
}
/** この側の 架電・アポ・媒介/買付 を 日付×担当者 で数える（媒介・買付は同じ顧客の最初の1回だけ） */
function dailyOwnActuals20261222_(ss, ym) {
  var C = dailyCfg20261222_(), items = SB1222_ITEMS[SB1214_SIDE], out = {}, evs = [];
  var add = function (d, staff, item) { var k = d + '|' + staff + '|' + item; out[k] = (out[k] || 0) + 1; };
  var log = ss.getSheetByName(C.log);
  if (log && log.getLastRow() > C.head) {
    var vals = log.getRange(C.head + 1, 1, log.getLastRow() - C.head, C.width).getValues();
    vals.forEach(function (r) {
      var ms = salesBoardMs20261210_(r[0]); if (!ms) return;
      var act = String(r[C.cAct] || '').trim(); if (!act) return;
      var staff = dailyName20261223_(r[C.cStaff]) || '未入力', cust = String(r[C.cCust] || '').trim();
      var cat = salesBoardMonthlyCat20261210_(act, r[C.cRes]);
      if (cat === 0 || cat === 1 || (C.call && C.call.test(act)) || dailyPhoned20261222_(r[C.cMemo])) evs.push([ms, staff, '架電', '']);
      if (C.apo.test(act)) evs.push([ms, staff, 'アポ', cust]);
      if (C.win.test(act) && !(C.winNot && C.winNot.test(act))) evs.push([ms, staff, items[3], cust]);
    });
  }
  var bl = ss.getSheetByName(SB1210_SHEET_LOG);
  if (bl && bl.getLastRow() > 1) {
    bl.getRange(2, 1, bl.getLastRow() - 1, 8).getValues().forEach(function (r) {
      if (String(r[5]).trim() !== 'ステージ') return;
      var ms = salesBoardMs20261210_(r[0]); if (!ms) return;
      var to = String(r[7] || '').trim(), staff = dailyName20261223_(r[1]) || '未入力', cust = String(r[C.boardCust] || '').trim();
      if (to === C.apoStage) evs.push([ms, staff, 'アポ', cust]);
      if (to === C.winStage) evs.push([ms, staff, items[3], cust]);
    });
  }
  evs.sort(function (a, b) { return a[0] - b[0]; });
  var winSeen = {}, apoSeen = {};
  evs.forEach(function (e) {
    var d = Utilities.formatDate(new Date(e[0]), SB1210_TZ, 'yyyy-MM-dd');
    if (e[2] === items[3]) { if (e[3]) { if (winSeen[e[3]]) return; winSeen[e[3]] = 1; } }
    else if (e[2] === 'アポ' && e[3]) { var k = d + '|' + e[3]; if (apoSeen[k]) return; apoSeen[k] = 1; }   // 同じ日・同じ顧客のアポは1件
    if (d.slice(0, 7) === ym) add(d, e[1], e[2]);
  });
  return out;
}
/** チラシ管理（日報報告の「日別入力…」シート）の配布枚数を 区分×日付×担当者 で（読むだけ） */
function dailyFlyers20261222_(ym) {
  var book = SpreadsheetApp.openById(SB1222_FLYER_BOOK), out = {}, used = 0;
  book.getSheets().forEach(function (sh) {
    if (!/^日別入力/.test(sh.getName()) || sh.getLastRow() < 2) return;
    var vals = sh.getRange(1, 1, sh.getLastRow(), Math.min(sh.getLastColumn(), 20)).getValues(), hr = -1, col = {};
    for (var i = 0; i < Math.min(5, vals.length) && hr < 0; i++) {
      var h = vals[i].map(function (x) { return String(x || '').replace(/\s+/g, ''); });
      if (h.indexOf('日付') >= 0 && h.indexOf('配布枚数') >= 0) { hr = i; col = { d: h.indexOf('日付'), s: h.indexOf('担当者'), k: h.indexOf('チラシ種類'), n: h.indexOf('配布枚数') }; }
    }
    if (hr < 0) return;
    for (var j = hr + 1; j < vals.length; j++) {
      var r = vals[j], d = dailyDay20261222_(r[col.d]); if (!d || d.slice(0, 7) !== ym) continue;
      var n = Number(String(r[col.n] == null ? '' : r[col.n]).replace(/[,，枚\s]/g, '')); if (!isFinite(n) || n <= 0) continue;
      var side = col.k >= 0 && SB1222_FLYER_SELL.test(String(r[col.k] || '')) ? '売り' : '買い';
      var staff = (col.s >= 0 ? dailyName20261223_(r[col.s]) : '') || '未入力', key = side + '|' + d + '|' + staff;
      out[key] = (out[key] || 0) + Math.round(n); used++;
    }
  });
  return { rows: out, used: used };
}
/** 自動集計シートのうち「この側の 架電・アポ・媒介/買付（その月）」と「チラシ（その月・取れた時だけ）」を入れ替える。同じなら書かない */
function dailyActPut20261222_(gb, ym, own, fly) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return false;
  try {
    var sh = salesBoardEnsureSheet20261210_(gb, SB1222_ACT_SHEET, SB1222_ACT_HEADERS), last = sh.getLastRow();
    var rows = last >= 2 ? sh.getRange(2, 1, last - 1, SB1222_ACT_HEADERS.length).getValues() : [];
    var ownItems = SB1222_ITEMS[SB1214_SIDE].slice(1);
    var mine = function (r) {
      var d = dailyDay20261222_(r[1]); if (d.slice(0, 7) !== ym) return false;
      var it = String(r[3]).trim();
      return (String(r[0]).trim() === SB1214_SIDE && ownItems.indexOf(it) >= 0) || (fly && it === 'チラシ');
    };
    var now = new Date(), next = [];
    Object.keys(own).forEach(function (k) { var p = k.split('|'); next.push([SB1214_SIDE, p[0], p[1], p[2], own[k], now]); });
    if (fly) Object.keys(fly).forEach(function (k) { var p = k.split('|'); next.push([p[0], p[1], p[2], 'チラシ', fly[k], now]); });
    var sig = function (list) { return list.map(function (r) { return [String(r[0]).trim(), dailyDay20261222_(r[1]), String(r[2]).trim(), String(r[3]).trim(), Number(r[4]) || 0].join('|'); }).sort().join('\n'); };
    var old = rows.filter(mine);
    if (sig(old) === sig(next)) return false;
    var keep = rows.filter(function (r) { return !mine(r) && String(r[0]).trim(); });
    var all = keep.concat(next);
    if (last >= 2) sh.getRange(2, 1, last - 1, SB1222_ACT_HEADERS.length).clearContent();
    if (all.length) { sh.getRange(2, 2, all.length, 1).setNumberFormat('@'); sh.getRange(2, 1, all.length, SB1222_ACT_HEADERS.length).setValues(all); }
    return true;
  } finally { lock.releaseLock(); }
}
/** 実績の時点（区分ごと）を覚えておく：変わらず書かなかった時も「何時に確認したか」を出す */
function dailyStamp20261222_(gb, keys) {
  try {
    var p = PropertiesService.getScriptProperties(), now = Utilities.formatDate(new Date(), SB1210_TZ, 'MM/dd HH:mm');
    var sh = salesBoardEnsureSheet20261210_(gb, SB1214_GSET_SHEET, SB1214_GSET_HEADERS), last = sh.getLastRow();
    var labels = last >= 2 ? sh.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return String(r[0]).trim(); }) : [];
    keys.forEach(function (k) {
      var lab = '日別実績の確認時刻：' + k, i = labels.indexOf(lab), row = i >= 0 ? i + 2 : sh.getLastRow() + 1;
      if (i < 0) labels.push(lab);
      sh.getRange(row, 1, 1, 3).setValues([[lab, now, '日別目標タブの「実績がいつ時点か」の表示用（自動）']]);
    });
  } catch (e) { Logger.log('dailyStamp ' + e); }
}
function dailyStamps20261222_(gb) {
  var out = {}, sh = gb.getSheetByName(SB1214_GSET_SHEET);
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getDisplayValues().forEach(function (r) {
    var m = String(r[0]).match(/^日別実績の確認時刻：(.+)$/); if (m) out[m[1]] = String(r[1]);
  });
  return out;
}
/** この側の実績（＋取れればチラシ）を集計して共通シートへ。画面を開いていなくても数分おきに呼ばれる */
function dailyGoalSync20261222(req) {
  var ym = dailyYm20261222_(req && req.ym) || Utilities.formatDate(new Date(), SB1210_TZ, 'yyyy-MM');
  var c = CacheService.getScriptCache(), ck = 'sb1222_sync_' + ym;
  if (req && req.quiet && c.get(ck)) return { skipped: 1 };
  var gb = salesGoalBook20261214_(), own = dailyOwnActuals20261222_(salesBoardBook20261210_(), ym), fly = null, flyErr = '';
  try { fly = dailyFlyers20261222_(ym).rows; } catch (e) { flyErr = e.message || String(e); }
  var changed = dailyActPut20261222_(gb, ym, own, fly);
  dailyStamp20261222_(gb, fly ? [SB1214_SIDE, 'チラシ'] : [SB1214_SIDE]);
  try { c.put(ck, '1', 240); } catch (e) {}
  return { changed: changed ? 1 : 0, flyErr: flyErr };
}
/** 日別目標タブ：その月の 目標・実績（売り・買いとも）を返す */
function dailyGoalLoad20261222(req) {
  var ym = dailyYm20261222_(req && req.ym) || Utilities.formatDate(new Date(), SB1210_TZ, 'yyyy-MM');
  var sync = { flyErr: '' };
  try { sync = dailyGoalSync20261222({ ym: ym }); } catch (e) { sync = { flyErr: '', err: e.message || String(e) }; }
  var gb = salesGoalBook20261214_(), goals = [], acts = [];
  var gs = gb.getSheetByName(SB1222_GOAL_SHEET);
  if (gs && gs.getLastRow() >= 2) gs.getRange(2, 1, gs.getLastRow() - 1, 5).getValues().forEach(function (r) {
    var d = dailyDay20261222_(r[0]); if (d.slice(0, 7) !== ym || r[4] === '' || r[4] == null) return;
    goals.push({ d: d, side: String(r[1]).trim(), staff: dailyName20261223_(r[2]), item: String(r[3]).trim(), v: Number(r[4]) || 0 });
  });
  var as = gb.getSheetByName(SB1222_ACT_SHEET);
  if (as && as.getLastRow() >= 2) as.getRange(2, 1, as.getLastRow() - 1, 5).getValues().forEach(function (r) {
    var d = dailyDay20261222_(r[1]); if (d.slice(0, 7) !== ym) return;
    acts.push({ d: d, side: String(r[0]).trim(), staff: dailyName20261223_(r[2]), item: String(r[3]).trim(), n: Number(r[4]) || 0 });
  });
  return { side: SB1214_SIDE, ym: ym, items: SB1222_ITEMS, goals: goals, acts: acts, at: dailyStamps20261222_(gb), hide: salesGoalHide20261214_(gb),
    flyErr: sync.flyErr || '', err: sync.err || '', today: Utilities.formatDate(new Date(), SB1210_TZ, 'yyyy-MM-dd') };
}
/** 目標を保存（1件でも、前日のコピーなど複数でも）。同じ値なら書かない。変更前後は 営業ボード_ログ へ */
function dailyGoalSave20261222(req) {
  var r = dailyGoalSave20261222__impl_(req);
  if (r && r.changed) liveTouch20261215_({ kind: 'dgoal', by: req && req.by, what: '日別目標' });
  return r;
}
function dailyGoalSave20261222__impl_(req) {
  var list = (req && Array.isArray(req.items) ? req.items : [req]).slice(0, 400).map(function (it) {
    var d = String(it && it.d || '').trim(), side = String(it && it.side || '').trim(), staff = dailyName20261223_(it && it.staff).slice(0, 40), item = String(it && it.item || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('日付が不正です');
    if (!SB1222_ITEMS[side] || SB1222_ITEMS[side].indexOf(item) < 0) throw new Error('項目が不正です');
    if (!staff) throw new Error('担当者が必要です');
    var v = it.v === '' || it.v == null ? '' : Math.round(Number(it.v));
    if (v !== '' && (!isFinite(v) || v < 0 || v > 1000000)) throw new Error('目標は0以上の数字で入力してください');
    return { d: d, side: side, staff: staff, item: item, v: v };
  });
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error('他の保存が実行中です。少し待って再試行してください');
  try {
    var gb = salesGoalBook20261214_(), sh = salesBoardEnsureSheet20261210_(gb, SB1222_GOAL_SHEET, SB1222_GOAL_HEADERS), last = sh.getLastRow();
    var keys = last >= 2 ? sh.getRange(2, 1, last - 1, 5).getValues() : [], idx = {};
    keys.forEach(function (r, i) { idx[[dailyDay20261222_(r[0]), String(r[1]).trim(), String(r[2]).trim(), String(r[3]).trim()].join('|')] = { row: i + 2, v: r[4] }; });
    var by = salesBoardWho20261210_(req && req.by), now = new Date(), logs = [], changed = 0, out = [];
    list.forEach(function (it) {
      var k = [it.d, it.side, it.staff, it.item].join('|'), cur = idx[k], before = cur ? cur.v : '';
      out.push(it);
      if (String(before) === String(it.v)) return;
      if (!cur) { if (it.v === '') return; var row = sh.getLastRow() + 1; sh.getRange(row, 1).setNumberFormat('@'); sh.getRange(row, 1, 1, 7).setValues([[it.d, it.side, it.staff, it.item, it.v, by, now]]); idx[k] = { row: row, v: it.v }; }
      else { sh.getRange(cur.row, 5, 1, 3).setValues([[it.v, by, now]]); cur.v = it.v; }
      changed++;
      logs.push([now, by, '', '', it.staff, '日別目標（' + it.side + '・' + it.item + '・' + it.d + '）', String(before), String(it.v), '日別目標タブ']);
    });
    if (logs.length) {
      var logSh = salesBoardEnsureSheet20261210_(salesBoardBook20261210_(), SB1210_SHEET_LOG, SB1210_LOG_HEADERS);
      logSh.getRange(logSh.getLastRow() + 1, 1, logs.length, SB1210_LOG_HEADERS.length).setValues(logs);
    }
    return { changed: changed, items: out };
  } finally { lock.releaseLock(); }
}

// 担当者名だけにする（「名前 / メールアドレス」やアドレスだけの古い記録をそろえる）
function dailyName20261223_(v) {
  var s = String(v == null ? '' : v).replace(/\s*\/\s*\S+@\S+/g, '').trim();
  return /@/.test(s) ? '' : s;
}
