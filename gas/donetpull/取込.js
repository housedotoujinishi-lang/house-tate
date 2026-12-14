/**
 * DONET買い顧客 差分取込
 *
 * 入口は2つ：
 *  A) doGet: アップロード画面（店舗PCでブックマーク。顧客一覧/追客履歴/反響物件CSVを選んで送信）
 *  B) doPost: 自動化スクリプト用エンドポイント（token必須・JSON）
 *
 * ルール（7月の無上書き原則を厳守）：
 *  - 既存行のユーザー入力は一切上書きしない
 *  - 新規DONET顧客 → 01にD行を追加（媒体はC列の入力規則に合わせて自動補正）
 *  - 既存顧客（DONET番号が既知 or 電話/メール/氏名一致）→ 担当者がR=未設定の時のみ補完、
 *    T=新規反響の時のみ T/U を更新、AFメモは先頭に追記（マーカー付き・重複追記なし）
 *  - 追客履歴 → 05に未取込分だけ追加（顧客×日時×種別で重複判定）
 */

var DP_BOOK_ID_ = '1TFAfr5UqnW_xK0JtG-XvtAzpIveva4VJ6IU8Uunw_aY';
var DP_MARKER_RE_ = /DONET顧客番号[ 　]*(\d+)/g;

/* ---------- エントリ ---------- */

function doGet() {
  return HtmlService.createHtmlOutput(dpUploadPage_())
    .setTitle('DONET買い顧客 取込')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function doPost(e) {
  var out;
  try {
    var req = JSON.parse(e.postData.contents);
    out = importDonetCsv(req);
  } catch (err) {
    out = { ok: false, error: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** 初回に一度だけ実行：アップロード用トークンを生成して表示 */
function setupDonetUpload() {
  var props = PropertiesService.getScriptProperties();
  var t = props.getProperty('DONET_UPLOAD_TOKEN');
  if (!t) {
    t = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    props.setProperty('DONET_UPLOAD_TOKEN', t);
  }
  Logger.log('DONET_UPLOAD_TOKEN: ' + t);
  return t;
}

/* ---------- 取込本体 ---------- */

function importDonetCsv(req) {
  var expected = PropertiesService.getScriptProperties().getProperty('DONET_UPLOAD_TOKEN');
  if (!expected) throw new Error('スクリプトプロパティ DONET_UPLOAD_TOKEN が未設定です（setupDonetUpload を実行）');
  if (!req || !req.token || req.token !== expected) throw new Error('認証に失敗しました（合言葉が違います）');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var kok = dpParseCsv_(req.kokyaku || '');
    if (kok.length < 2) throw new Error('顧客一覧CSVが空、または解析できません');
    var rir = dpParseCsv_(req.rireki || '');
    var buk = dpParseCsv_(req.bukken || '');
    // 列は名前で解決（エクスポート項目の増減・順序変更に耐える）
    var K = dpHidx_(kok[0]);
    var ki = {
      num: (K('顧客ID') >= 0 ? K('顧客ID') : K('顧客番号', true)),
      staff: K('営業担当者', true), name: K('顧客氏名', true), contact: K('連絡先', true),
      addr: K('現住所'), memo1: K('備考情報｜備考'), memo2: K('備考情報｜メモ'),
      memo3: K('営業メモ'), recv: K('反響受付日')
    };
    var R2 = rir.length ? dpHidx_(rir[0]) : null;
    var rix = R2 ? { num: R2('顧客ID', true), name: R2('顧客氏名', true), day: R2('追客日', true),
      kind: R2('追客状況種別', true), biko: R2('備考'), staff: R2('担当営業'), reg: R2('登録日時') } : null;
    var B2 = buk.length ? dpHidx_(buk[0]) : null;
    var bix = B2 ? { kubun: B2('区分'), num: B2('顧客番号', true), day: B2('反響日'), media: B2('反響媒体'),
      ptype: B2('物件種別'), shin: B2('新築・中古'), pname: B2('物件名称'), price: B2('物件価格'),
      city: B2('市区町村'), town: B2('町域'), banchi: B2('以降番地'), eki: B2('駅1'),
      madoriN: B2('間取数'), madoriK: B2('間取種別'), menseki: B2('面積'), } : null;

    var ss = SpreadsheetApp.openById(DP_BOOK_ID_);
    var s01 = ss.getSheetByName('01_顧客ステータス管理');
    var s05 = ss.getSheetByName('05_対応ログ');
    var now = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');

    /* --- 現状読込 --- */
    var last01 = dpLastDataRow_(s01, 1, 5);
    var n01 = Math.max(0, last01 - 4);
    var cur = n01 ? s01.getRange(5, 1, n01, 41).getValues() : [];
    var numToRow = {};   // DONET番号 -> {row(1始まり), id}
    var byPhone = {}, byMail = {}, byName = {};
    cur.forEach(function (r, i) {
      var row = i + 5, id = String(r[0] || '');
      if (/^D\d+$/.test(id)) numToRow[id.slice(1)] = { row: row, id: id };
      var af = String(r[31] || ''), m;
      DP_MARKER_RE_.lastIndex = 0;
      while ((m = DP_MARKER_RE_.exec(af))) if (!numToRow[m[1]]) numToRow[m[1]] = { row: row, id: id };
      var ph = String(r[6] || '').replace(/\D/g, '');
      if (ph.length >= 9 && !byPhone[ph]) byPhone[ph] = { row: row, id: id };
      var ml = String(r[7] || '').trim().toLowerCase();
      if (ml && !byMail[ml]) byMail[ml] = { row: row, id: id };
      var nm = String(r[4] || '').replace(/[ 　]/g, '');
      if (nm && !byName[nm]) byName[nm] = { row: row, id: id };
    });

    /* --- 反響物件CSV: 顧客番号→物件情報 --- */
    var bukByNum = {};
    for (var bi = 1; bi < buk.length; bi++) {
      var b = buk[bi];
      if (!b || b.length < 7) continue;
      if (bix.kubun >= 0 && String(b[bix.kubun]).indexOf('査定') >= 0) continue; // 売り側の査定反響は対象外
      var bnum = String(b[bix.num] || '').trim();
      if (!bnum || bukByNum[bnum]) continue; // 最初の1件を採用
      bukByNum[bnum] = b;
    }

    /* --- 媒体の正規化（C列の入力規則から許可リスト取得） --- */
    var allowedMedia = {};
    try {
      var dv = s01.getRange(5, 3).getDataValidation();
      if (dv) (dv.getCriteriaValues()[0].getValues ? dv.getCriteriaValues()[0].getValues().map(function (x) { return x[0]; }) : dv.getCriteriaValues()[0])
        .forEach(function (v) { if (v) allowedMedia[String(v)] = true; });
    } catch (ignore) {}
    var staffList = { '冨永': 1, '芳村': 1, '杤岡': 1, '安見': 1, '佐野': 1 };

    /* --- 顧客一覧を走査 --- */
    var newRows = [], backfills = [], added = 0, matched = 0, skipped = 0;
    var kokIdx = {}; // num -> parsed customer（履歴用）
    for (var ki2 = 1; ki2 < kok.length; ki2++) {
      var c = kok[ki2];
      if (!c || c.length < 5) continue;
      var num = String(c[ki.num] || '').trim();
      if (!/^\d+$/.test(num)) continue;
      var nameRaw = String(c[ki.name] || '');
      var name = nameRaw.split(' / ')[0].trim();
      var kana = (nameRaw.split(' / ')[1] || '').trim();
      var contact = String(c[ki.contact] || '').split(' / ');
      var phone = '', mail = '';
      contact.forEach(function (x) {
        x = x.trim();
        if (/@/.test(x)) mail = mail || x;
        else if (/\d{6,}/.test(x.replace(/\D/g, ''))) phone = phone || x;
      });
      var staffRaw = String(c[ki.staff] || '').split(' / ')[0].trim();
      var staff = '';
      for (var sk in staffList) if (staffRaw.indexOf(sk) === 0) { staff = sk; break; }
      var memoParts = [];
      [ki.memo1 >= 0 ? c[ki.memo1] : '', ki.memo2 >= 0 ? c[ki.memo2] : '', ki.memo3 >= 0 ? c[ki.memo3] : '']
        .forEach(function (x) { x = String(x || '').trim(); if (x) memoParts.push(x); });
      kokIdx[num] = { name: name, phone: phone };

      var hit = numToRow[num];
      if (!hit) {
        var phd = phone.replace(/\D/g, '');
        hit = (phd.length >= 9 && byPhone[phd]) || (mail && byMail[mail.toLowerCase()]) || (name && byName[name.replace(/[ 　]/g, '')]) || null;
        if (hit) numToRow[num] = hit;
      } else { skipped++; continue; } // マーカー/既存D行あり＝取込済

      if (hit) { // 既存行に補完
        matched++;
        backfills.push({ row: hit.row, num: num, staff: staff, memo: memoParts.join('\n') });
        kokIdx[num].id = hit.id;
        continue;
      }

      /* 新規D行 */
      added++;
      var id = 'D' + num;
      var bk = bukByNum[num];
      var media = '', bDate = '', prop = '', pType = '', addr = '', price = '', madori = '', area = '', sta = '';
      var memo = '【DONET取込 ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd') + '】DONET顧客番号 ' + num;
      if (bk) {
        var mediaRaw = String(bk[bix.media] || '').trim();
        media = dpMediaNormalize_(mediaRaw, allowedMedia);
        if (media !== mediaRaw && mediaRaw) memo += '\n※DONET媒体表記：' + mediaRaw;
        bDate = dpDate_(bk[bix.day]);
        prop = String(bk[bix.pname] || bk[bix.town] || '').trim();
        pType = String(bk[bix.shin] || '') + String(bk[bix.ptype] || '');
        addr = (String(bk[bix.city] || '') + String(bk[bix.town] || '') + String(bk[bix.banchi] || '')).replace(/[ 　]+/g, '');
        var pv = parseFloat(String(bk[bix.price] || '').replace(/,/g, ''));
        if (pv) price = Math.round(pv * 10000);
        madori = (String(bk[bix.madoriN] || '') + String(bk[bix.madoriK] || '')).trim();
        area = String(bk[bix.menseki] || '').trim();
        sta = String(bk[bix.eki] || '').trim(); if (sta) sta += '駅';
      }
      if (memoParts.length) memo += '\n' + memoParts.join('\n');
      var recv = (ki.recv >= 0 ? dpDate_(c[ki.recv]) : '') || bDate;
      var label = name + '｜' + (prop || '物件未設定') + '｜' + (recv ? recv.replace(/^\d+\//, '').replace(/ .*$/, '') : '');
      var pref = (ki.addr >= 0 ? String(c[ki.addr] || '') : '').split(' / ')[0].trim();
      var row = new Array(41).fill('');
      row[0] = id; row[1] = recv ? recv + ' 00:00' : now; row[2] = media; row[3] = num;
      row[4] = name; row[5] = kana; row[6] = phone; row[7] = mail;
      row[8] = prop; row[9] = pType; row[10] = addr; row[11] = price;
      row[12] = madori; row[13] = area; row[14] = sta;
      row[16] = '未確認'; row[17] = staff || '未設定'; row[18] = '未確認';
      row[19] = '初回対応中'; row[20] = '対応中'; row[21] = '不明';
      row[29] = ''; row[30] = '';
      row[31] = memo;
      row[33] = '未確認'; row[34] = label;
      row[35] = now; // AJ
      row[36] = '未確認'; row[37] = pref || '京都府'; row[38] = '未確認'; row[39] = '未確認';
      // 正しい列: AD(30)=未確認, AE(31)… ※下の dpFixRow_ で整形
      newRows.push(dpFixRow_(row, { id: id, num: num, recv: recv, now: now, media: media, name: name, kana: kana, phone: phone, mail: mail, prop: prop, pType: pType, addr: addr, price: price, madori: madori, area: area, sta: sta, staff: staff, memo: memo, label: label, pref: pref }));
      kokIdx[num].id = id;
      numToRow[num] = { row: 0, id: id }; // 同一CSV内の重複番号・以降の実行での再追加を防ぐ
      var phd2 = phone.replace(/\D/g, '');
      if (phd2.length >= 9 && !byPhone[phd2]) byPhone[phd2] = numToRow[num];
      if (mail && !byMail[mail.toLowerCase()]) byMail[mail.toLowerCase()] = numToRow[num];
    }

    /* --- 01へ書込 --- */
    if (newRows.length) {
      s01.getRange(last01 + 1, 1, newRows.length, 41).setValues(newRows);
      last01 += newRows.length;
    }
    backfills.forEach(function (bf) {
      var marker = '【DONET取込 ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd') + '】DONET顧客番号 ' + bf.num;
      var afCell = s01.getRange(bf.row, 32);
      var old = String(afCell.getValue() || '');
      if (old.indexOf('DONET顧客番号 ' + bf.num) < 0) {
        var text = marker + (bf.memo ? '\n' + bf.memo : '');
        afCell.setValue(old ? text + '\n---\n' + old : text);
      }
      if (bf.staff) {
        var rCell = s01.getRange(bf.row, 18);
        if (String(rCell.getValue() || '') === '未設定') rCell.setValue(bf.staff);
      }
      var tCell = s01.getRange(bf.row, 20, 1, 2);
      var tu = tCell.getValues()[0];
      if (String(tu[0]) === '新規反響') tCell.setValues([['初回対応中', '対応中']]);
      s01.getRange(bf.row, 36).setValue(now);
    });

    /* --- 05 差分追加 --- */
    var last05 = dpLastDataRow_(s05, 1, 4);
    var n05 = Math.max(0, last05 - 3);
    var seen = {};
    if (n05) s05.getRange(4, 1, n05, 15).getValues().forEach(function (r) {
      if (String(r[14]) === 'DONET取込') seen[dpLogKey_(r[2], r[0], r[7])] = true;
    });
    var logRows = [];
    for (var ri = 1; ri < rir.length; ri++) {
      var h = rir[ri];
      if (!h || h.length < 4) continue;
      var hn = String(h[rix.num] || '').trim();
      var map = numToRow[hn] || (kokIdx[hn] && kokIdx[hn].id ? { id: kokIdx[hn].id } : null);
      var cid = map ? map.id : ('D' + hn);
      var when = (rix.reg >= 0 ? dpDateTime_(h[rix.reg]) : '') || (dpDate_(h[rix.day]) + ' 00:00');
      var kind = 'DONET:' + String(h[rix.kind] || '').trim();
      var key = dpLogKey_(cid, when, kind);
      if (seen[key]) continue;
      seen[key] = true;
      var ci = kokIdx[hn] || {};
      var staffL = '';
      var hStaff = rix.staff >= 0 ? String(h[rix.staff] || '') : '';
      for (var sk2 in staffList) if (hStaff.indexOf(sk2) === 0) { staffL = sk2; break; }
      logRows.push([when, staffL || hStaff.split(/[ 　]/)[0], cid,
        ci.name || String(h[rix.name] || '').split(' / ')[0].trim(), ci.phone || '', '',
        '手動テキスト登録', kind, '', (rix.biko >= 0 ? String(h[rix.biko] || '') : ''), '', '', '', '', 'DONET取込']);
    }
    if (logRows.length) s05.getRange(last05 + 1, 1, logRows.length, 15).setValues(logRows);

    /* --- ログ --- */
    var res = { ok: true, 新規顧客: added, 既存補完: matched, 既取込スキップ: skipped, 履歴追加: logRows.length };
    var ls = ss.getSheetByName('99_買い取込実行ログ');
    if (ls) {
      ls.insertRowAfter(1);
      ls.getRange(2, 1, 1, 4).setValues([[Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss'),
        'donet_diff_import', JSON.stringify(res), '']]);
    }
    return res;
  } finally {
    lock.releaseLock();
  }
}

/* 列ズレ防止のため、確定マッピングで組み直す */
function dpFixRow_(unused, v) {
  var r = new Array(41).fill('');
  r[0] = v.id;                       // A 顧客ID
  r[1] = v.recv ? v.recv + ' 00:00' : v.now; // B 反響日時
  r[2] = v.media;                    // C 媒体
  r[3] = v.num;                      // D DONET番号
  r[4] = v.name; r[5] = v.kana;      // E/F 氏名・カナ
  r[6] = v.phone; r[7] = v.mail;     // G/H 電話・メール
  r[8] = v.prop; r[9] = v.pType;     // I/J 物件・種別
  r[10] = v.addr; r[11] = v.price;   // K/L 所在地・価格
  r[12] = v.madori; r[13] = v.area; r[14] = v.sta; // M/N/O
  r[16] = '未確認';                  // Q
  r[17] = v.staff || '未設定';       // R 担当
  r[18] = '未確認';                  // S
  r[19] = '初回対応中'; r[20] = '対応中'; r[21] = '不明'; // T/U/V
  r[29] = '未確認';                  // AD
  r[30] = v.label;                   // AE ラベル
  r[31] = v.memo;                    // AF メモ
  r[35] = v.now;                     // AJ 最終更新
  r[36] = '未確認';                  // AK
  r[37] = v.pref || '京都府';        // AL
  r[38] = '未確認'; r[39] = '未確認';// AM/AN
  return r;
}

/* ---------- 小物 ---------- */

function dpMediaNormalize_(raw, allowed) {
  if (!raw) return '';
  if (allowed[raw]) return raw;
  var t = raw.toUpperCase();
  if (/HOME|ホームズ|LIFULL/i.test(raw)) return 'LIFULL HOME\'S';
  if (/SUUMO|スーモ/i.test(t)) return 'SUUMO';
  if (/AT ?HOME|アットホーム/i.test(t)) return 'at home';
  if (/ハウスドゥ/.test(raw)) return 'ハウスドゥHP';
  if (/紹介/.test(raw)) return '紹介';
  if (/来店/.test(raw)) return '来店';
  return 'その他';
}

function dpDate_(s) {
  s = String(s || '').trim();
  var m = s.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (!m) return '';
  return m[1] + '/' + ('0' + m[2]).slice(-2) + '/' + ('0' + m[3]).slice(-2);
}

function dpDateTime_(s) {
  s = String(s || '').trim();
  var m = s.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return '';
  return m[1] + '/' + ('0' + m[2]).slice(-2) + '/' + ('0' + m[3]).slice(-2) + ' ' +
    ('0' + m[4]).slice(-2) + ':' + m[5] + (m[6] ? ':' + m[6] : ':00');
}

function dpLogKey_(cid, when, kind) {
  var w;
  if (when instanceof Date) {
    w = Utilities.formatDate(when, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
  } else {
    w = dpDateTime_(when) || dpDate_(when);
  }
  return String(cid) + '|' + String(w).slice(0, 19) + '|' + String(kind);
}

function dpLastDataRow_(sheet, col, minRow) {
  var vals = sheet.getRange(1, col, sheet.getMaxRows(), 1).getValues();
  for (var i = vals.length - 1; i >= 0; i--) {
    if (String(vals[i][0]).trim() !== '') return Math.max(i + 1, minRow - 1);
  }
  return minRow - 1;
}

function dpParseCsv_(text) {
  if (!text) return [];
  text = String(text).replace(/^﻿/, '');
  return Utilities.parseCsv(text);
}

/* ---------- アップロード画面 ---------- */

function dpUploadPage_() {
  return '<!doctype html><html><head><meta charset="utf-8"><style>' +
    'body{font-family:sans-serif;max-width:560px;margin:30px auto;padding:0 16px;color:#222}' +
    'h2{font-size:18px}label{display:block;margin:14px 0 4px;font-weight:bold}' +
    'input[type=file]{width:100%}button{margin-top:20px;padding:10px 26px;font-size:15px;background:#1a73e8;color:#fff;border:none;border-radius:6px;cursor:pointer}' +
    'button:disabled{background:#9ab}#out{margin-top:16px;white-space:pre-wrap;background:#f5f5f5;padding:10px;border-radius:6px;font-size:13px}' +
    '#det{margin-top:10px;font-size:13px;line-height:1.9}.ok{color:#188038}.ng{color:#c5221f}.mu{color:#777}' +
    '</style></head><body>' +
    '<h2>DONET買い顧客 取込</h2>' +
    '<p>DONETからダウンロードしたCSVを<b>3つまとめて選択</b>してください（顧客一覧・追客履歴・反響物件）。中身を見て自動で振り分けます。</p>' +
    '<label>CSVファイル（複数選択OK）</label><input type="file" id="fs" accept=".csv" multiple>' +
    '<div id="det"></div>' +
    '<label>合言葉（初回のみ入力・次回から自動）</label><input type="password" id="tk" style="width:100%;padding:6px">' +
    '<button id="go">取込実行</button><div id="out"></div>' +
    '<scr' + 'ipt>' +
    'var D={kokyaku:"",rireki:"",bukken:""},N={kokyaku:"顧客一覧",rireki:"追客履歴",bukken:"反響物件"};' +
    'function cls(t){var h=(t||"").split(/\\r?\\n/)[0];' +
    'if(/追客状況種別/.test(h))return "rireki";' +
    'if(/反響媒体/.test(h))return "bukken";' +
    'if(/顧客/.test(h)&&(/連絡先/.test(h)||/営業担当者/.test(h)||/ステータス/.test(h)))return "kokyaku";' +
    'return "";}' +
    'function rd(f){return new Promise(function(ok){var r=new FileReader();r.onload=function(){ok(r.result)};r.readAsText(f,"utf-8");});}' +
    'function esc(s){return s.replace(/[<>&]/g,function(c){return {"<":"&lt;",">":"&gt;","&":"&amp;"}[c];});}' +
    'try{tk.value=localStorage.getItem("donet_tk")||""}catch(_){}' +
    'fs.onchange=function(){D={kokyaku:"",rireki:"",bukken:""};var fl=[].slice.call(fs.files);' +
    'Promise.all(fl.map(rd)).then(function(ts){var L=[];' +
    'ts.forEach(function(t,i){var k=cls(t),nm=esc(fl[i].name);' +
    'if(!k){L.push("<span class=ng>✕ "+nm+"：種類を判別できず（無視します）</span>");return;}' +
    'if(D[k]){L.push("<span class=ng>✕ "+nm+"："+N[k]+"が重複（無視します）</span>");return;}' +
    'D[k]=t;L.push("<span class=ok>✓ "+nm+" → "+N[k]+"</span>");});' +
    '["kokyaku","rireki","bukken"].forEach(function(k){if(!D[k])L.push(k=="kokyaku"?"<span class=ng>！ "+N[k]+"：未選択（必須です）</span>":"<span class=mu>− "+N[k]+"：未選択（任意）</span>");});' +
    'det.innerHTML=L.join("<br>");});};' +
    'document.getElementById("go").onclick=function(){var btn=this;' +
    'if(!D.kokyaku){out.textContent="顧客一覧CSVが見つかりません。ファイルを選択してください";return;}' +
    'btn.disabled=true;out.textContent="取込中…（1分ほどかかることがあります）";' +
    'google.script.run.withSuccessHandler(function(res){out.textContent="完了: "+JSON.stringify(res,null,1);btn.disabled=false;})' +
    '.withFailureHandler(function(e){out.textContent="エラー: "+e.message;btn.disabled=false;})' +
    '.importDonetCsv({token:tk.value,kokyaku:D.kokyaku,rireki:D.rireki,bukken:D.bukken});' +
    'try{localStorage.setItem("donet_tk",tk.value)}catch(_){}};' +
    '</scr' + 'ipt></body></html>';
}

/** ヘッダー行から「名前に keyword を含む最初の列」の番号を引く */
function dpHidx_(header) {
  var H = header.map(function (h) { return String(h || ''); });
  return function (keyword, required) {
    for (var i = 0; i < H.length; i++) if (H[i].indexOf(keyword) >= 0) return i;
    if (required) throw new Error('CSVに「' + keyword + '」列が見つかりません。エクスポート項目を確認してください。');
    return -1;
  };
}
