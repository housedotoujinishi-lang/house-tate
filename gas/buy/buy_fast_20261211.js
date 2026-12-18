/* ============================================================
 * buy_fast_20261211.gs — 買い顧客 ⚡高速対応（2026-12-11 新設）
 *
 * 売り側「高速顧客対応」と同じUI・操作感を、買いシート用に自己完結で実装。
 * 関数名は売り版と同名（UI側コードを共通化するため）。
 * 書き込み先は次の3つだけ:
 *   01_顧客ステータス管理 の運用列（R担当者/S通電状況/T営業ステージ/U対応状態/
 *                                   W最終対応日/X次回対応日/Y次回対応内容/AJ更新日時）
 *   05_対応ログ（追記のみ）
 *   90_ログ訂正履歴（訂正時のみ・追記のみ）
 * 取込列（A〜Q など）・他タブには一切書かない。
 * ========================================================== */

var BF_SS_ID = '1TFAfr5UqnW_xK0JtG-XvtAzpIveva4VJ6IU8Uunw_aY';
var BF_SHEET_CUST = '01_顧客ステータス管理';
var BF_SHEET_LOG = '05_対応ログ';
var BF_SHEET_RULES = '07_追客ルール';
var BF_SHEET_MASTER = '09_マスタ設定';
var BF_SHEET_AUDIT = '90_ログ訂正履歴';
var BF_HEADER_ROW_CUST = 4;   // 01 はヘッダ4行目・データ5行目から
var BF_HEADER_ROW_LOG = 3;    // 05 はヘッダ3行目・データ4行目から
var BF_COLS = 41;             // 01 の列数 A..AO
var BF_PERFORMED = ['電話', 'SMS', 'メール', '留守電', '物件資料送付', '内覧調整'];
var BF_LOG_HEADERS = ['日時', '担当者', '顧客ID', '顧客名', '電話番号', '問合せ物件', 'アクション', '結果', '送信メール・方向性', 'メモ', '次回対応日', '次回対応内容', '更新前ステータス', '更新後ステータス', '入力元'];

function crmFastBook20261020_() { return SpreadsheetApp.getActive() || SpreadsheetApp.openById(BF_SS_ID); }
function crmFastString20261020_(v) { return v instanceof Date ? Utilities.formatDate(v, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm') : String(v == null ? '' : v); }
function bfDateOnly_(v) { return v instanceof Date ? Utilities.formatDate(v, 'Asia/Tokyo', 'yyyy/MM/dd') : String(v == null ? '' : v).trim(); }
function bfClean_(v) { var s = String(v == null ? '' : v).trim(); return /^(未確認|未設定|不明)$/.test(s) ? '' : s; }

function bfStaffList_(ss) {
  var sh = ss.getSheetByName(BF_SHEET_MASTER), out = [];
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach(function (r) {
      var v = String(r[0] || '').trim();
      if (v && v !== '未設定') out.push(v);
    });
  }
  if (!out.length) out = ['杤岡', '冨永'];
  return out;
}

/** 07_追客ルール（4行目から）: 対応結果→更新後ステージ/状態/次回日数/次回対応内容 */
function bfRules_(ss) {
  var sh = ss.getSheetByName(BF_SHEET_RULES), rules = {};
  if (sh && sh.getLastRow() > 3) {
    sh.getRange(4, 1, sh.getLastRow() - 3, 5).getValues().forEach(function (r) {
      var name = String(r[0] || '').trim();
      if (!name || name === '新規反響取込') return;
      rules[name] = {
        stage: String(r[1] || '').trim(), state: String(r[2] || '').trim(),
        nextDays: (r[3] === '' || r[3] == null) ? null : Number(r[3]),
        Q: String(r[4] || '').trim()
      };
    });
  }
  rules['メモ追加'] = { stage: '', state: '', nextDays: null, Q: '' };
  return rules;
}

/** 保存が書き換える列だけのハッシュ（競合検知） */
function crmFastRevision20261020_(r) {
  var span = [r[17], r[19], r[20], bfDateOnly_(r[22]), bfDateOnly_(r[23]), r[24]].map(function (v) { return String(v == null ? '' : v); });
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify([String(r[0] || '')].concat(span))));
}

function crmFastCustomer20261020_(r) {
  var s = crmFastString20261020_;
  var spec = [s(r[11]), s(r[12]), (r[13] !== '' && r[13] != null) ? s(r[13]) + '㎡' : ''].filter(Boolean).join(' ｜ ');
  var wish = [
    bfClean_(r[21]) ? '温度感:' + bfClean_(r[21]) : '',
    bfClean_(r[36]) ? '時期:' + bfClean_(r[36]) : '',
    bfClean_(r[37]) ? 'エリア:' + bfClean_(r[37]) : '',
    bfClean_(r[38]) ? '上限:' + bfClean_(r[38]) : '',
    bfClean_(r[39]) ? '間取り:' + bfClean_(r[39]) : '',
    bfClean_(r[29]) ? 'ローン事前審査:' + bfClean_(r[29]) : '',
    bfClean_(r[28]) ? '内覧予定:' + bfDateOnly_(r[28]) : ''
  ].filter(Boolean).join(' ／ ');
  var note = [s(r[15]) ? '問合せ内容: ' + s(r[15]) : '', s(r[31])].filter(Boolean).join('\n');
  return {
    key: String(r[0] || ''), cid: String(r[0] || ''), staff: bfClean_(r[17]), name: s(r[4]) || s(r[5]) || '（名前未登録）', noName: !s(r[4]), kana: s(r[5]),
    id: s(r[3]), media: s(r[2]), received: s(r[1]), phone: s(r[6]), email: s(r[7]),
    property: s(r[8]) + (s(r[9]) ? '（' + s(r[9]) + '）' : ''), address: s(r[10]),
    propertySpec: spec, wish: wish, replace: bfClean_(r[16]),
    status: [s(r[19]), s(r[20])].filter(Boolean).join('・'),
    next: bfDateOnly_(r[23]), nextContent: s(r[24]), note: note,
    revision: crmFastRevision20261020_(r)
  };
}

function bfLogView_(r, row) {
  return {
    row: row, hidden: false, time: crmFastString20261020_(r[0]), staff: String(r[1] || ''),
    action: String(r[6] || r[7] || ''), memo: String(r[9] || ''),
    next: bfDateOnly_(r[10]), nextContent: String(r[11] || '')
  };
}

function crmFastLoad20261020() {
  var started = Date.now(), ss = crmFastBook20261020_();
  var sh = ss.getSheetByName(BF_SHEET_CUST);
  if (!sh) throw new Error('01_顧客ステータス管理が見つかりません');
  var last = sh.getLastRow();
  var rows = last > BF_HEADER_ROW_CUST ? sh.getRange(BF_HEADER_ROW_CUST + 1, 1, last - BF_HEADER_ROW_CUST, BF_COLS).getValues() : [];
  var customers = [];
  rows.forEach(function (r, i) {
    if (!r[0] || !(r[4] || r[5] || r[6] || r[3])) return;  // 名前が空でも電話・問合せ番号があれば一覧に出す（例：HOME'Sの「電話がありました」通知）
    if (String(r[20] || '').trim() === '対応終了') return;  // 完了客は一覧から外す
    customers.push(Object.assign(crmFastCustomer20261020_(r), { row: BF_HEADER_ROW_CUST + 1 + i }));
  });
  var keys = {};
  customers.forEach(function (c) { keys[c.key] = 1; });
  var history = {};
  var log = ss.getSheetByName(BF_SHEET_LOG);
  if (log && log.getLastRow() > BF_HEADER_ROW_LOG) {
    var entries = [];
    log.getRange(BF_HEADER_ROW_LOG + 1, 1, log.getLastRow() - BF_HEADER_ROW_LOG, 15).getValues().forEach(function (r, i) {
      if (r[0] && r[2] && keys[String(r[2])]) entries.push({ row: BF_HEADER_ROW_LOG + 1 + i, r: r });
    });
    entries.sort(function (a, b) { return new Date(b.r[0]).getTime() - new Date(a.r[0]).getTime(); });
    entries.forEach(function (x) {
      var key = String(x.r[2]), g = history[key] || (history[key] = []);
      if (g.length < 10 || String(x.r[9] || '').trim()) g.push(bfLogView_(x.r, x.row));
    });
  }
  var rules = bfRules_(ss), outRules = {};
  Object.keys(rules).forEach(function (k) { outRules[k] = { Q: rules[k].Q || '', nextDays: rules[k].nextDays }; });
  Logger.log(JSON.stringify({ buyFastLoadMs: Date.now() - started, customers: customers.length }));
  return { customers: customers, history: history, staff: bfStaffList_(ss), actions: Object.keys(rules), rules: outRules, selected: '' };
}

function bfFindRow_(sh, key) {
  var last = sh.getLastRow();
  if (last <= BF_HEADER_ROW_CUST) return 0;
  var ids = sh.getRange(BF_HEADER_ROW_CUST + 1, 1, last - BF_HEADER_ROW_CUST, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === key) return BF_HEADER_ROW_CUST + 1 + i;
  return 0;
}

function crmFastSave20261020(req) {
  var t0 = Date.now();
  if (!req || !req.key || !/^[-\w]{10,80}$/.test(String(req.requestId || ''))) throw new Error('保存受付番号が不正です');
  var ss = crmFastBook20261020_();
  if (bfStaffList_(ss).indexOf(String(req.staff || '')) < 0) throw new Error('担当者を選択してください');
  var rules = bfRules_(ss);
  if (!Object.prototype.hasOwnProperty.call(rules, String(req.action || ''))) throw new Error('対応結果が不正です');
  if (String(req.memo || '').length > 12000) throw new Error('メモが長すぎます');
  if (req.next && !/^\d{4}-\d{2}-\d{2}$/.test(String(req.next))) throw new Error('次回対応日が不正です');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error('他の保存が実行中です。少し待って再試行してください');
  try {
    var cache = CacheService.getScriptCache(), token = 'buyfast:' + req.requestId, prior = cache.get(token);
    if (prior) {
      var p = JSON.parse(prior);
      if (p.state === 'done') return p.result;
      throw new Error('この保存は実行済み、または結果確認中です。最新データと履歴を再読込して確認してください');
    }
    var sh = ss.getSheetByName(BF_SHEET_CUST);
    var row = Number(req.row) || 0;
    var r = (row > BF_HEADER_ROW_CUST && row <= sh.getLastRow()) ? sh.getRange(row, 1, 1, BF_COLS).getValues()[0] : null;
    if (!r || String(r[0]) !== String(req.key)) {
      row = bfFindRow_(sh, String(req.key));
      r = row ? sh.getRange(row, 1, 1, BF_COLS).getValues()[0] : null;
    }
    if (!r) throw new Error('顧客が見つかりません。再読込してください');
    if (crmFastRevision20261020_(r) !== String(req.revision || '')) throw new Error('この顧客は他で更新されています。再読込してください');
    var logSh = ss.getSheetByName(BF_SHEET_LOG);
    if (!logSh) throw new Error('05_対応ログが見つかりません');
    var header = logSh.getRange(BF_HEADER_ROW_LOG, 1, 1, 15).getValues()[0];
    if (header.join('|') !== BF_LOG_HEADERS.join('|')) throw new Error('ログ列の構成が変わっています。保存を中止しました');

    var performed = (Array.isArray(req.performed) ? req.performed : []).filter(function (x) { return BF_PERFORMED.indexOf(x) >= 0; });
    if (req.hangup) performed.push('着信拒否');
    var memoBody = String(req.memo || '').trim();
    var memo = performed.length ? ('実施: ' + performed.join('/') + (memoBody ? ' / ' + memoBody : '')) : memoBody;
    var rule = rules[req.action], isMemo = req.action === 'メモ追加';
    var now = new Date();
    var nextDate = '';
    if (req.next) nextDate = String(req.next).replace(/-/g, '/');
    else if (!isMemo && rule.nextDays != null && !isNaN(rule.nextDays)) nextDate = Utilities.formatDate(new Date(now.getTime() + rule.nextDays * 86400000), 'Asia/Tokyo', 'yyyy/MM/dd');
    var customNext = String(req.nextContent || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    var nextContent = isMemo ? String(r[24] || '') : (customNext || rule.Q || '');
    var beforeStage = String(r[19] || '');
    var newStage = isMemo ? beforeStage : (rule.stage || beforeStage);
    var newState = isMemo ? String(r[20] || '') : (rule.state || String(r[20] || ''));

    cache.put(token, JSON.stringify({ state: 'pending' }), 21600);
    try {
      if (!bfClean_(r[17])) sh.getRange(row, 18).setValue(String(req.staff));
      if (!isMemo) {
        sh.getRange(row, 20, 1, 2).setValues([[newStage, newState]]);
        sh.getRange(row, 24, 1, 2).setValues([[nextDate, nextContent]]);
        if (req.hangup) sh.getRange(row, 19).setValue('着信拒否');
        else if (/通電/.test(req.action) && !/不通/.test(req.action)) sh.getRange(row, 19).setValue('通電');
        else if (/不通/.test(req.action) && !bfClean_(r[18])) sh.getRange(row, 19).setValue('不通');
      }
      sh.getRange(row, 23).setValue(Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy/MM/dd'));
      sh.getRange(row, 36).setValue(Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss'));
      var lr = Math.max(logSh.getLastRow(), BF_HEADER_ROW_LOG) + 1;
      logSh.getRange(lr, 1, 1, 1).setNumberFormat('yyyy/MM/dd HH:mm');
      logSh.getRange(lr, 5, 1, 1).setNumberFormat('@');
      logSh.getRange(lr, 1, 1, 15).setValues([[
        Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss'), String(req.staff), String(r[0]), String(r[4] || ''),
        String(r[6] || ''), String(r[8] || ''), String(req.action), String(req.action), '',
        memo, nextDate, nextContent, beforeStage, newStage, '高速顧客対応'
      ]]);
      SpreadsheetApp.flush();
      var updated = sh.getRange(row, 1, 1, BF_COLS).getValues()[0];
      var out = {
        customer: Object.assign(crmFastCustomer20261020_(updated), { row: row }),
        saveMs: Date.now() - t0,
        log: {
          row: lr, time: Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm'), staff: String(req.staff),
          action: String(req.action), memo: memo, hidden: false, next: nextDate, nextContent: nextContent
        }
      };
      cache.put(token, JSON.stringify({ state: 'done', result: out }), 21600);
      return out;
    } catch (e) {
      cache.put(token, JSON.stringify({ state: 'uncertain' }), 21600);
      throw e;
    }
  } finally { lock.releaseLock(); }
}

/* ---------- ログ訂正（追記監査つき・顧客ステータスは巻き戻さない） ---------- */
function crmFastLogHash20261021_(r) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(r.map(function (v) { return v instanceof Date ? v.toISOString() : v; })))); }

function crmFastAuditSheet20261021_(ss, create) {
  var sh = ss.getSheetByName(BF_SHEET_AUDIT);
  var h = ['受付番号', '訂正日時', '訂正者', 'アカウント', '顧客ID', '対象ログ行', '訂正理由', '訂正前JSON', '訂正後JSON', '反映状態'];
  if (!sh && create) {
    sh = ss.insertSheet(BF_SHEET_AUDIT);
    sh.getRange(1, 1, 1, h.length).setValues([h]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, h.length).setBackground('#225d9c').setFontColor('#ffffff').setFontWeight('bold');
    sh.hideSheet();
  }
  if (sh && JSON.stringify(sh.getRange(1, 1, 1, h.length).getValues()[0]) !== JSON.stringify(h)) throw new Error('訂正履歴の列構成を確認してください');
  return sh;
}

function crmFastLogEditRead20261021(req) {
  var ss = crmFastBook20261020_(), sh = ss.getSheetByName(BF_SHEET_LOG), row = Number(req.row);
  if (!Number.isInteger(row) || row <= BF_HEADER_ROW_LOG || row > sh.getLastRow()) throw new Error('対象ログがありません');
  var r = sh.getRange(row, 1, 1, 15).getValues()[0];
  if (!r[0] || String(r[2]) !== String(req.key)) throw new Error('顧客とログが一致しません。再読込してください');
  var a = crmFastAuditSheet20261021_(ss, false);
  var audit = a && a.getLastRow() > 1 ? a.getRange(2, 1, a.getLastRow() - 1, 10).getDisplayValues()
    .filter(function (x) { return x[4] === String(req.key) && Number(x[5]) === row; })
    .map(function (x) { return { time: x[1], by: x[2], reason: x[6], before: x[7], after: x[8], state: x[9] }; }).reverse() : [];
  return { record: bfLogView_(r, row), hash: crmFastLogHash20261021_(r), audit: audit };
}

function crmFastLogCorrect20261021(req) {
  if (!req || !/^[-\w]{10,80}$/.test(String(req.requestId || ''))) throw new Error('受付番号が不正です');
  var ss = crmFastBook20261020_();
  var staffList = bfStaffList_(ss);
  if (staffList.indexOf(String(req.corrector || '')) < 0) throw new Error('訂正者を選択してください');
  var reason = String(req.reason || '').trim();
  if (!reason || reason.length > 2000) throw new Error('訂正理由を1〜2000文字で入力してください');
  if (req.staff && req.staff !== '未割当' && staffList.indexOf(String(req.staff)) < 0) throw new Error('担当者が不正です');
  if (String(req.memo || '').length > 12000 || String(req.nextContent || '').length > 2000) throw new Error('入力が長すぎます');
  if (req.next && !/^\d{4}-\d{2}-\d{2}$/.test(req.next)) throw new Error('次回対応日が不正です');
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var log = ss.getSheetByName(BF_SHEET_LOG), row = Number(req.row);
    if (!Number.isInteger(row) || row <= BF_HEADER_ROW_LOG || row > log.getLastRow()) throw new Error('対象ログがありません');
    var a = crmFastAuditSheet20261021_(ss, true);
    var old = a.getLastRow() > 1 ? a.getRange(2, 1, a.getLastRow() - 1, 10).getValues() : [];
    var existing = old.filter(function (x) { return x[0] === req.requestId; })[0];
    if (existing) {
      if (existing[4] !== req.key || Number(existing[5]) !== row) throw new Error('受付番号が一致しません');
      if (existing[9] !== '反映済み') throw new Error('前回の訂正は確認が必要です。対応ログと訂正履歴を確認してください');
      return { key: req.key, log: bfLogView_(log.getRange(row, 1, 1, 15).getValues()[0], row) };
    }
    if (old.some(function (x) { return x[4] === req.key && Number(x[5]) === row && x[9] !== '反映済み'; })) throw new Error('このログには確認が必要な訂正があります。訂正履歴を確認してください');
    var r = log.getRange(row, 1, 1, 15).getValues()[0];
    if (String(r[2]) !== String(req.key) || !r[0]) throw new Error('顧客とログが一致しません');
    if (crmFastLogHash20261021_(r) !== req.hash) throw new Error('このログは変更されています。再読込して訂正し直してください');
    var rules = bfRules_(ss), action = String(req.action || '');
    if (action !== String(r[6] || r[7] || '') && !Object.prototype.hasOwnProperty.call(rules, action)) throw new Error('対応結果が不正です');
    var next = req.next ? req.next.replace(/-/g, '/') : '';
    var n = r.slice();
    n[1] = req.staff === '未割当' ? '' : String(req.staff || '');
    if (action !== String(r[6] || r[7] || '')) { n[6] = action; n[7] = action; }
    n[9] = String(req.memo || '');
    n[10] = next;
    n[11] = String(req.nextContent || '');
    var before = JSON.stringify(r.map(function (v) { return v instanceof Date ? { date: v.toISOString() } : v; }));
    var after = JSON.stringify(n.map(function (v) { return v instanceof Date ? { date: v.toISOString() } : v; }));
    if (before === after) throw new Error('変更された項目がありません');
    var ar = a.getLastRow() + 1;
    a.getRange(ar, 1, 1, 10).setValues([[req.requestId, new Date(), req.corrector, Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail(), req.key, row, reason.indexOf('=') === 0 ? "'" + reason : reason, before, after, '反映準備']]);
    a.getRange(ar, 2).setNumberFormat('yyyy/MM/dd HH:mm:ss');
    SpreadsheetApp.flush();
    try {
      var safe = function (v) { return typeof v === 'string' && v.indexOf('=') === 0 ? "'" + v : v; };
      log.getRange(row, 2).setValue(safe(n[1]));
      log.getRange(row, 7, 1, 2).setValues([[safe(n[6]), safe(n[7])]]);
      log.getRange(row, 10, 1, 3).setValues([[safe(n[9]), safe(n[10]), safe(n[11])]]);
      SpreadsheetApp.flush();
      a.getRange(ar, 10).setValue('反映済み');
      SpreadsheetApp.flush();
    } catch (e) {
      a.getRange(ar, 10).setValue('要確認');
      throw new Error('訂正の反映結果を確認してください。訂正前後の記録は保存されています。' + e.message);
    }
    return { key: req.key, log: bfLogView_(log.getRange(row, 1, 1, 15).getValues()[0], row) };
  } finally { lock.releaseLock(); }
}

/* ---------- スプレッドシート上部メニュー ---------- */
function crmFastMenu20261211() {
  SpreadsheetApp.getUi().createMenu('⚡ 高速顧客対応')
    .addItem('操作画面を開く', 'crmFastOpen20261211')
    .addToUi();
}
function crmFastOpen20261211() {
  var ss = SpreadsheetApp.getActive();
  var entry = ss.getSheetByName('⚡買い顧客対応');
  if (entry) { ss.setActiveSheet(entry); }
  else {
    SpreadsheetApp.getUi().alert('高速顧客対応', '専用ページへのリンクは「⚡買い顧客対応」シートにあります。', SpreadsheetApp.getUi().ButtonSet.OK);
  }
}

/* ---------- Webアプリ入口 ---------- */
/** 営業ボードUI（sales_board_ui_buy_20261211）を </body> 直前に差し込む */
function buyBoardInject20261211_(html) { return salesBoardInject20261210_(html); }

function doGet() {
  return HtmlService.createHtmlOutput(buyBoardInject20261211_(BUY_FAST_HTML_20261211)).setTitle('【買い】高速顧客対応');
}

const BUY_FAST_HTML_20261211 = "<!doctype html><html lang=\"ja\"><head><base target=\"_blank\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><style>\n.side{display:inline-block;color:#fff;border-radius:6px;padding:1px 10px;margin-right:8px;font-size:17px;vertical-align:1px}.side.sell{background:#c2410c}.side.buy{background:#1d4ed8}.sub{font-size:14px;font-weight:600;color:#61728a;margin-left:6px}*{box-sizing:border-box}body{margin:0;font:14px system-ui,sans-serif;color:#203047;background:#f5f7fa}header{display:flex;align-items:center;gap:12px;padding:14px 20px;background:white;border-bottom:1px solid #dde3eb}h1{font-size:19px;margin:0}button,input,select,textarea{font:inherit;border:1px solid #bdc8d7;border-radius:7px;padding:9px;background:white}button{cursor:pointer}button:disabled{opacity:.5;cursor:wait}main{display:grid;grid-template-columns:270px 1fr;height:calc(100vh - 65px)}aside{padding:15px;border-right:1px solid #dde3eb;overflow:auto}#search{width:100%;margin-bottom:12px}.person{width:100%;display:block;text-align:left;margin:0 0 7px;padding:11px;white-space:pre-line}.person.active{border:2px solid #285fa1;background:#edf4ff}.person .received-time{font-size:14px;font-weight:600;color:#203047}.person small{display:block;font-size:13px;font-weight:500;color:#44546a;margin-top:4px}article{padding:20px;overflow:auto}h2{font-size:22px;margin:0 0 5px}#identity .received-time{font-size:22px;font-weight:600;color:#203047}#identity{color:#627187;margin-bottom:15px}.card{background:white;border:1px solid #dce3ed;border-radius:10px;padding:17px;margin-bottom:16px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px 20px}.field{white-space:pre-wrap;overflow-wrap:anywhere}.field b{font-size:12px;color:#65758a;display:block;margin-bottom:4px}.property-map{display:block;width:100%;min-width:200px;height:240px;border:0;border-radius:8px;margin-top:8px}.property-map-link{display:inline-block;margin-top:5px;font-size:12px;color:#225d9c}.status{font-weight:700;color:#215b95}label{display:block;margin:0 0 7px;font-weight:600}select,input[type=date],textarea{width:100%}textarea{height:85px;resize:vertical}.checks{display:flex;gap:15px;flex-wrap:wrap;margin:12px 0}.checks label{font-weight:400}#save{background:#225d9c;color:white;font-weight:700;padding:12px 26px}#message{margin-left:12px;white-space:pre-wrap}table{border-collapse:collapse;width:100%;font-size:12px}th,td{padding:9px 7px;border-bottom:1px solid #e2e8f0;text-align:left;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}th{background:#f3f6fa}#info{color:#68788c;font-size:12px;margin-left:auto}#ruleHint{font-size:12px;color:#66758a;margin:8px 0}.error{color:#af2525}.success{color:#1c733f}#empty{padding:60px;text-align:center;color:#65758a}#detail{display:none}#metrics{font-size:12px;color:#61728a;margin-top:10px}@media(max-width:800px){main{grid-template-columns:220px 1fr}.grid{grid-template-columns:1fr}}</style></head><body>\n<header><h1>⚡ <span class=\"side buy\">買い</span>顧客対応<span class=\"sub\">（物件問合せの反響）</span></h1><button id=\"refresh\" onclick=\"load()\">最新データを読み込む</button><span id=\"info\">読み込み中…</span></header><main><aside><input id=\"search\" placeholder=\"氏名・電話・物件名で検索\" aria-label=\"顧客を検索\" disabled><div id=\"people\"></div></aside><article><section class=\"card\" aria-label=\"バックグラウンド保存\"><strong id=\"queueSummary\" role=\"status\" aria-live=\"polite\">保存待ち 0件 ｜ 要確認 0件</strong><p style=\"margin:7px 0;color:#61728a;font-size:12px\">保存ボタンの後は、待たずに次の顧客へ。保存待ちが0件になるまで、このタブを閉じないでください。</p><div id=\"queueRows\"></div></section><div id=\"empty\">顧客情報と履歴を読み込んでいます…</div><div id=\"detail\"><h2 id=\"name\"></h2><div id=\"identity\"></div><section class=\"card\"><div id=\"facts\" class=\"grid\"></div></section><section class=\"card\"><div class=\"checks\" id=\"checks\"></div><div class=\"grid\"><div><details id=\"nextOptions\"><summary id=\"nextSummary\" style=\"cursor:pointer;padding:9px 0;color:#225d9c\">次回対応日を変更（通常は自動）</summary><label for=\"next\">指定する次回対応日</label><input id=\"next\" type=\"date\"><button id=\"nextAuto\" type=\"button\" onclick=\"resetNext();dirty=true;\">自動設定に戻す</button></details><p style=\"font-size:12px;color:#68788c\">通常は対応結果に応じて自動設定されます。</p></div><div><label for=\"hangup\"><input id=\"hangup\" type=\"checkbox\"> 着信拒否を確認</label><p style=\"font-size:12px;color:#68788c\">番号誤り等はメモに残してください。</p></div></div><div class=\"grid\"><div><label for=\"staff\">記録する担当者</label><select id=\"staff\"><option value=\"\">未割当</option></select></div><div><label for=\"action\">対応結果</label><select id=\"action\"><option value=\"\">対応結果を選択</option></select></div></div><div id=\"ruleHint\"></div><label for=\"memo\">対応メモ・終了理由</label><textarea id=\"memo\" placeholder=\"今回の対応内容を入力\"></textarea><div style=\"margin-top:12px\"><button id=\"save\" onclick=\"save()\">この顧客に保存</button><span id=\"message\" role=\"status\" aria-live=\"polite\"></span></div></section><section class=\"card\"><h3 style=\"margin-top:0\">直近の対応履歴</h3><table><thead><tr><th>日時</th><th>担当</th><th>対応結果</th><th>メモ</th><th>次回対応</th><th>訂正</th></tr></thead><tbody id=\"history\"></tbody></table><div id=\"metrics\"></div></section><section class=\"card\" id=\"logEdit\" style=\"display:none\"><h3>ログの訂正</h3><p>元の記録と訂正履歴を残します。現在の顧客ステータスは変更しません。</p><div id=\"editTarget\"></div><div class=\"grid\"><div><label for=\"editStaff\">記録の担当者</label><select id=\"editStaff\"></select></div><div><label for=\"editAction\">記録の対応結果</label><select id=\"editAction\"></select></div></div><label for=\"editMemo\">訂正後のメモ</label><textarea id=\"editMemo\"></textarea><div class=\"grid\"><div><label for=\"editNext\">記録の次回対応日</label><input id=\"editNext\" type=\"date\"></div><div><label for=\"editNextContent\">記録の次回対応内容</label><input id=\"editNextContent\"></div></div><div class=\"grid\"><div><label for=\"editBy\">訂正者（必須）</label><select id=\"editBy\"></select></div><div><label for=\"editReason\">訂正理由（必須）</label><input id=\"editReason\" maxlength=\"2000\"></div></div><button id=\"editSave\" onclick=\"correctLog()\">訂正を保存</button><button id=\"editCancel\" onclick=\"cancelEdit()\">閉じる</button><div id=\"editMessage\" role=\"status\"></div><h4>元の記録・訂正履歴</h4><div id=\"editAudit\" style=\"white-space:pre-wrap;overflow-wrap:anywhere\"></div></section></div></article></main>\n<script>\n'use strict';window.addEventListener('error',e=>{const box=document.getElementById('empty');if(box){box.style.display='block';box.textContent='画面の初期化に失敗しました。上の「最新データを読み込む」で再試行してください。';}const b=document.getElementById('refresh');if(b)b.disabled=false;try{console.error(e.error||e.message);loading=false;busy=false;document.querySelectorAll('#search,#people button').forEach(x=>x.disabled=false);if(!data&&!window.__retried){window.__retried=true;setTimeout(load,1500);}}catch(_){}});let data=null,selected=null,busy=false,dirty=false,nonce=null,loading=false,loadSeq=0;const $=id=>document.getElementById(id);const text=(id,v)=>$(id).textContent=v==null?'':v;\nfunction setBusy(v){busy=v;document.querySelectorAll('input,select,textarea,button').forEach(e=>e.disabled=v);}\nfunction resetNext(){ $('next').value='';$('nextOptions').open=false;updateNextSummary();} function updateNextSummary(){text('nextSummary',$('next').value?'次回対応日：'+$('next').value+'（変更）':'次回対応日を変更（通常は自動）');}\nfunction message(v,kind){text('message',v);$('message').className=kind||'';}\nfunction load(){if(outstanding()){text('queueSummary','保存中です。顧客の操作は続けられます。再読込は保存完了後にできます。');return;}if(loading){loading=false;busy=false;}if(busy)return;if(dirty&&!confirm('未保存の入力を破棄して最新データを読み込みますか？'))return;loading=true;const seq=++loadSeq;setBusy(true);const loadWatch=setTimeout(()=>{if(loading&&seq===loadSeq){text('info','読み込みに時間がかかっています');text('empty','顧客データの応答を待っています。入力はまだ保存されていません。');$('refresh').disabled=false;$('refresh').textContent='読み込みを再試行';}},15000);text('info','読み込み中…');const started=performance.now();google.script.run.withSuccessHandler(d=>{if(seq!==loadSeq)return;clearTimeout(loadWatch);if(!d||!Array.isArray(d.customers))throw new Error('顧客データを読み込めませんでした');$('refresh').textContent='最新データを読み込む';const old=selected&&selected.key;data=d;d.customers.sort((a,b)=>(sortKey(b)-sortKey(a))||((b.row||0)-(a.row||0)));selected=null;dirty=false;nonce=null;$('staff').replaceChildren(new Option('未割当',''));d.staff.forEach(x=>$('staff').add(new Option(x,x)));$('action').replaceChildren(new Option('対応結果を選択',''));d.actions.forEach(x=>$('action').add(new Option(x,x)));$('checks').replaceChildren();['電話','SMS','メール','留守電','物件資料送付','内覧調整'].forEach(x=>{const l=document.createElement('label'),c=document.createElement('input');c.type='checkbox';c.value=x;l.append(c,document.createTextNode(' '+x));$('checks').append(l);});loading=false;setBusy(false);text('info',d.customers.length+'件 ｜ '+new Date().toLocaleTimeString('ja-JP')+' 読込');list();const first=d.customers.find(c=>c.key===old)||d.customers.find(c=>c.key===d.selected)||d.customers[0];if(first)choose(first.key,true);else text('empty','顧客が見つかりません');text('metrics','初回読込 '+((performance.now()-started)/1000).toFixed(2)+'秒');}).withFailureHandler(e=>{if(seq!==loadSeq)return;clearTimeout(loadWatch);loading=false;setBusy(false);if(!data&&!window.__retried){window.__retried=true;text('info','再読込中…');setTimeout(load,1500);return;}$('refresh').textContent='読み込みを再試行';text('info','読込に失敗しました');text('empty',e.message);}).crmFastLoad20261020();}\nfunction sortKey(c){const p=String(c.received||'').split(' ')[0].split('/');return p.length===3?new Date(+p[0],+p[1]-1,+p[2]).getTime():0;}\nfunction norm(v){return String(v||'').normalize('NFKC').toLowerCase().replace(/[ 　ー‐－()（）-]/g,'').replace(/[ァ-ヶ]/g,ch=>String.fromCharCode(ch.charCodeAt(0)-96));}\nfunction hideFromList(key){data.customers=data.customers.filter(c=>c.key!==key);$('info').textContent=$('info').textContent.replace(/^\\d+件/,data.customers.length+'件');list();}\nfunction list(){if(!data)return;const q=norm($('search').value);$('people').replaceChildren();data.customers.filter(c=>!q||norm(c.name+' '+(c.kana||'')+' '+c.phone+' '+c.address+' '+c.id+' '+c.property).includes(q)).forEach(c=>{const b=document.createElement('button');b.className='person'+(selected&&selected.key===c.key?' active':'');b.disabled=busy;b.textContent=c.name;const s=document.createElement('small');s.append(receivedTime(c.received),document.createTextNode(' ｜ '+c.status));b.append(s);b.onclick=()=>choose(c.key);$('people').append(b);});}\nfunction choose(key,force){if(busy)return;if(dirty&&!force&&!confirm('未保存の入力を破棄して顧客を切り替えますか？'))return;const started=performance.now();selected=data.customers.find(c=>c.key===key);if(!selected)return;cancelEdit();$('staff').value=(selected&&selected.staff)||'杤岡';dirty=false;nonce=null;$('empty').style.display='none';$('detail').style.display='block';['memo','next','action'].forEach(id=>$(id).value='');resetNext();$('hangup').checked=false;document.querySelectorAll('#checks input').forEach(e=>e.checked=false);message('');text('ruleHint','');render();const job=pending(key);if(job)restoreJob(job);formLock();list();text('metrics','顧客切替 '+(performance.now()-started).toFixed(1)+'ms（通信なし）');}\nfunction crmFastDisplayMemo20261129_(memo){return String(memo||'').trim().replace(/(?:^| \\/ )架電速度\\s*[:：]\\s*(?:[0-9０-９]+\\s*分(?:以内|超)?|不明)\\s*$/,'').trim();}\nfunction crmFastMemoText20261129_(memo){return crmFastDisplayMemo20261129_(memo).replace(/^実施: (?:電話|SMS|メール|留守電|物件資料送付|内覧調整|着信拒否)(?:\\/(?:電話|SMS|メール|留守電|物件資料送付|内覧調整|着信拒否))*(?: \\/ |$)/,'').trim();}\nfunction appendPropertyMap(field,address){\n  const query=encodeURIComponent(address);\n  const map=document.createElement('iframe');\n  map.className='property-map';\n  map.title='問合せ物件のGoogleマップ';\n  map.loading='lazy';\n  map.referrerPolicy='no-referrer';\n  map.src='https://www.google.com/maps?q='+query+'&output=embed&hl=ja';\n  const link=document.createElement('a');\n  link.className='property-map-link';\n  link.href='https://www.google.com/maps/search/?api=1&query='+query;\n  link.target='_blank';\n  link.rel='noopener noreferrer';\n  link.textContent='Googleマップで開く';\n  field.append(map,link);\n}\nfunction receivedTime(value){const span=document.createElement('span');span.className='received-time';span.textContent=value||'';return span;}\nfunction render(){const c=selected;const notes=(data.history[c.key]||[]).map(r=>({time:r.time,memo:crmFastMemoText20261129_(r.memo)})).filter(r=>r.memo);const remarks=[c.note,notes.length?'対応メモ（新しい順）\\n'+notes.map(r=>[r.time,r.memo].filter(Boolean).join('　')).join('\\n'):''].filter(Boolean).join('\\n\\n');text('name',c.name);$('identity').replaceChildren(document.createTextNode(c.media+' ｜ 問合せNo '+c.id+' ｜ 顧客ID '+c.cid+' ｜ 受付 '),receivedTime(c.received));$('facts').replaceChildren();[['顧客の担当者',c.staff||'未割当'],['現在ステータス',c.status],['電話番号',c.phone],['メールアドレス',c.email],['問合せ物件',c.property],['物件所在地',c.address],['価格・間取り・面積',c.propertySpec],['希望条件（ヒアリング）',c.wish],['買いかえ',c.replace],['次回対応',c.next+' '+c.nextContent],['備考',remarks]].forEach(([k,v])=>{const f=document.createElement('div');f.className='field';const b=document.createElement('b');b.textContent=k;f.append(b,document.createTextNode(v||'—'));if(k==='物件所在地'&&String(v||'').trim())appendPropertyMap(f,String(v).trim());$('facts').append(f);});$('history').replaceChildren();(data.history[c.key]||[]).slice(0,10).forEach(r=>{const tr=document.createElement('tr');[r.time,r.staff,r.action,crmFastDisplayMemo20261129_(r.memo),(r.next||'')+' '+(r.nextContent||'')].forEach(v=>{const td=document.createElement('td');td.textContent=v||'';tr.append(td);});const td=document.createElement('td');if(r.row){const b=document.createElement('button');b.textContent='訂正・履歴';b.onclick=()=>beginLogEdit(r);td.append(b);}else td.textContent='再読込後に訂正可';tr.append(td);$('history').append(tr);});if(!$('history').children.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=6;td.textContent='対応履歴はありません';tr.append(td);$('history').append(tr);}}\nconst jobs=[];\nfunction pending(key){return jobs.find(j=>j.req.key===key&&j.state!=='done'&&j.state!=='resolved');}\nfunction outstanding(){return jobs.some(j=>j.state==='queued'||j.state==='saving');}\nfunction formLock(){const j=selected&&pending(selected.key);document.querySelectorAll('#staff,#action,#memo,#next,#nextAuto,#hangup,#checks input').forEach(e=>e.disabled=busy||!!j||!!editLog);$('save').disabled=busy||!!j||!!editLog;$('save').textContent=j?'この顧客は保存受付済み':'この顧客に保存';}\nfunction queueView(){const waiting=jobs.filter(j=>j.state==='queued'||j.state==='saving').length,errors=jobs.filter(j=>j.state==='error').length;text('queueSummary','保存待ち '+waiting+'件 ｜ 要確認 '+errors+'件');$('queueRows').replaceChildren();jobs.slice(-8).reverse().forEach(j=>{const row=document.createElement('div');row.style.margin='6px 0';const b=document.createElement('button');b.textContent=j.name+'：'+({queued:'順番待ち',saving:'保存中',done:'保存済み',error:'保存未確認',resolved:'確認済み'}[j.state]);b.onclick=()=>choose(j.req.key);row.append(b);if(j.state==='done')row.append(document.createTextNode(' '+j.seconds+'秒'));if(j.state==='error'){const note=document.createElement('span');note.className='error';note.textContent=' '+j.error;row.append(note);const retry=document.createElement('button');retry.textContent='同じ受付番号で再確認';retry.onclick=()=>{j.state='queued';queueView();pump();};row.append(retry);const resolve=document.createElement('button');resolve.textContent='履歴確認後に解除';resolve.onclick=()=>{if(!confirm('この顧客の最新データと対応履歴を確認しましたか？ 保存済みなら同じ内容を再登録しないでください。解除後も元の入力は表示します。'))return;j.state='resolved';queueView();formLock();};row.append(resolve);} $('queueRows').append(row);});formLock();}\nfunction restoreJob(j){['staff','action','memo','next'].forEach(id=>$(id).value=j.req[id]||'');updateNextSummary();$('nextOptions').open=!!j.req.next;$('hangup').checked=j.req.hangup;document.querySelectorAll('#checks input').forEach(e=>e.checked=j.req.performed.includes(e.value));message(j.state==='error'?'保存を確認できません。入力は下に保持しています。上の一覧から再確認してください。':'保存受付済み。待たずに別の顧客を操作できます。',j.state==='error'?'error':'');}\nfunction pump(){if(jobs.some(j=>j.state==='saving'))return;const j=jobs.find(j=>j.state==='queued');if(!j)return;j.state='saving';j.started=performance.now();queueView();google.script.run.withSuccessHandler(r=>{if(!r||!r.customer||r.customer.key!==j.req.key){finishError(j,{message:'保存結果の顧客が一致しません。履歴を確認してください。'});return;}const c=data.customers.find(c=>c.key===j.req.key);if(c)Object.assign(c,r.customer);(data.history[j.req.key]||(data.history[j.req.key]=[])).unshift(r.log);const history=data.history[j.req.key];data.history[j.req.key]=history.filter((item,index)=>index<10||crmFastMemoText20261129_(item.memo));j.state='done';j.seconds=((performance.now()-j.started)/1000).toFixed(2);if(selected&&selected.key===j.req.key){$('staff').value=(selected&&selected.staff)||'杤岡';['memo','next','action'].forEach(id=>$(id).value='');resetNext();$('hangup').checked=false;document.querySelectorAll('#checks input').forEach(e=>e.checked=false);dirty=false;render();message('保存済み ｜ '+j.seconds+'秒','success');}if(r.log.hidden)hideFromList(j.req.key);else list();queueView();pump();}).withFailureHandler(e=>finishError(j,e)).crmFastSave20261020(j.req);}\nfunction finishError(j,e){j.state='error';j.error=e.message||String(e);if(selected&&selected.key===j.req.key)restoreJob(j);queueView();list();pump();}\nfunction save(){if(busy||!selected||pending(selected.key))return;if(!$('staff').value||!$('action').value){message('担当者と対応結果を選択してください','error');return;}const req={key:selected.key,row:selected.row,revision:selected.revision,requestId:crypto.randomUUID(),staff:$('staff').value,action:$('action').value,memo:$('memo').value,next:$('next').value,hangup:$('hangup').checked,performed:Array.from(document.querySelectorAll('#checks input:checked')).map(e=>e.value)};jobs.push({req,name:selected.name,state:'queued'});dirty=false;nonce=null;message('保存受付済み。すぐに次の顧客を操作できます。');queueView();list();pump();}\n\n\nfunction auditDescription(raw){try{const a=JSON.parse(raw),names=['記録日時','担当者','顧客ID','顧客名','電話番号','問合せ物件','アクション','対応結果','送信メール・方向性','メモ','次回対応日','次回対応内容','更新前ステータス','更新後ステータス','入力元'];return a.map((v,i)=>{if(v&&v.date)v=new Date(v.date).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'});return names[i]+'：'+(v||'—');}).join('\\n');}catch(e){return raw;}}\nlet editLog=null;\nfunction cancelEdit(){editLog=null;$('logEdit').style.display='none';dirty=false;formLock();}\nfunction beginLogEdit(r){if(busy||outstanding())return message('保存待ちが完了してからログを訂正してください','error');if(dirty)return message('入力中の内容を保存するか、顧客を切り替えてから訂正してください','error');const key=selected.key;setBusy(true);text('editMessage','読み込み中…');google.script.run.withSuccessHandler(x=>{setBusy(false);formLock();if(!selected||selected.key!==key)return;editLog={key,row:r.row,hash:x.hash,requestId:crypto.randomUUID()};formLock();$('logEdit').style.display='block';text('editTarget',x.record.time+' ｜ '+selected.name+' ｜ ログ行 '+r.row);['editStaff','editBy'].forEach(id=>{$(id).replaceChildren(new Option('未割当',''));data.staff.forEach(v=>$(id).add(new Option(v,v)));});$('editStaff').value=x.record.staff;$('editBy').value=$('staff').value;$('editAction').replaceChildren();Array.from(new Set([x.record.action,...data.actions])).forEach(v=>$('editAction').add(new Option(v,v)));$('editAction').value=x.record.action;$('editMemo').value=x.record.memo;$('editNext').value=(x.record.next.match(/\\d{4}[/-]\\d{2}[/-]\\d{2}/)||[''])[0].replaceAll('/','-');$('editNextContent').value=x.record.nextContent;$('editReason').value='';text('editMessage','');text('editAudit',x.audit.length?x.audit.map(a=>a.time+' ｜ '+a.by+' ｜ '+a.state+'\\n理由：'+a.reason+'\\n訂正前：'+auditDescription(a.before)+'\\n訂正後：'+auditDescription(a.after)).join('\\n\\n'):'まだ訂正されていません。最初の訂正時に元の記録を保存します。');$('logEdit').scrollIntoView({behavior:'smooth',block:'start'});}).withFailureHandler(e=>{setBusy(false);formLock();message(e.message,'error');}).crmFastLogEditRead20261021({key,row:r.row});}\nfunction correctLog(){if(busy||!editLog)return;if(!$('editBy').value||!$('editReason').value.trim())return text('editMessage','訂正者と訂正理由を入力してください');const req=Object.assign({},editLog,{staff:$('editStaff').value,action:$('editAction').value,memo:$('editMemo').value,next:$('editNext').value,nextContent:$('editNextContent').value,corrector:$('editBy').value,reason:$('editReason').value});setBusy(true);text('editMessage','訂正履歴と訂正内容を保存中…');google.script.run.withSuccessHandler(x=>{const h=data.history[x.key]||[];const i=h.findIndex(r=>r.row===x.log.row);if(i>=0)h[i]=x.log;setBusy(false);cancelEdit();formLock();if(x.log.hidden)hideFromList(x.key);if(selected&&selected.key===x.key){render();message('ログを訂正しました。元の記録は訂正履歴に保存済みです。','success');}}).withFailureHandler(e=>{setBusy(false);formLock();text('editMessage',e.message+' 入力は保持しています。');}).crmFastLogCorrect20261021(req);}\n\ndocument.querySelectorAll('select,input,textarea').forEach(e=>{if(e.id!=='search')e.addEventListener('change',()=>{dirty=true;});});$('search').addEventListener('input',list);$('next').addEventListener('input',updateNextSummary);$('checks').addEventListener('change',()=>dirty=true);$('memo').addEventListener('input',()=>dirty=true);$('action').addEventListener('change',()=>{const r=data&&data.rules[$('action').value];text('ruleHint',r?'次回対応：'+(r.Q||'指定なし')+' ｜ '+(r.nextDays==null?'日付指定なし':r.nextDays+'日後'):'' );});window.addEventListener('beforeunload',e=>{if(dirty||busy||jobs.some(j=>!['done','resolved'].includes(j.state))){e.preventDefault();e.returnValue='';}});load();\n</script></body></html>";
