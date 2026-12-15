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
 *  - 取込済み顧客でも、DONETの顧客メモ（備考・メモ・営業メモ）が変わっていればAFの先頭に追記（上書きしない）
 *  - 取込済み履歴の備考がDONETで書き足されていたら、その05行（入力元=DONET取込）のメモだけ最新にする
 */

var DP_BOOK_ID_ = '1TFAfr5UqnW_xK0JtG-XvtAzpIveva4VJ6IU8Uunw_aY';
var DP_MARKER_RE_ = /DONET顧客番号[ 　]*(\d+)/g;
/* 顧客メモの指紋（空白を除いた本文のMD5先頭10文字）。2026/12/14 のCSVを基準にする。
   以後はスクリプトプロパティ dpm_<DONET番号> に最新を保存し、変わった顧客だけAFに追記する */
var DP_MEMO_BASE_20261214_ = {"2355960":"1B2M2Y8Asg","2358889":"1B2M2Y8Asg","2360255":"1B2M2Y8Asg","2362167":"1v1aJTAq7+","2363447":"ErooE/KF5V","2377989":"1B2M2Y8Asg","2378064":"1B2M2Y8Asg","2378103":"1B2M2Y8Asg","2381949":"1B2M2Y8Asg","2383320":"1B2M2Y8Asg","2385298":"+2H8BLY6uY","2392772":"1B2M2Y8Asg","2394546":"TcGAxr7OFl","2397531":"F0K13C27U1","2397715":"b2KuqBTq1C","2399423":"dHNaKlumbX","2401484":"Npgwg9THWh","2401486":"7MYHgrvJQ9","2401494":"1B2M2Y8Asg","2407257":"/AwDYIyykJ","2407264":"YA0qivVmc1","2408704":"wlRedmloq2","2416590":"weO64kIfav","2417185":"ZRru6r/cgM","2417967":"O3D9l7HOxN","2418776":"vr7tP10TJh","2419699":"1B2M2Y8Asg","2419700":"1B2M2Y8Asg","2419702":"1B2M2Y8Asg","2419703":"i+8wvKZhU8","2419704":"1B2M2Y8Asg","2419707":"u9ZBT9Osef","2420957":"1B2M2Y8Asg","2422615":"1B2M2Y8Asg","2423773":"1B2M2Y8Asg","2423776":"UJyR561IZo","2426273":"qg3iL1Iin9","2426519":"1B2M2Y8Asg","2427552":"eQ8hngOiI8","2428968":"1B2M2Y8Asg","2430277":"1B2M2Y8Asg","2430328":"1B2M2Y8Asg","2430839":"xyJBG92em/","2431046":"wquETkTDwR","2432056":"1B2M2Y8Asg","2432140":"1B2M2Y8Asg","2433509":"LtEPkvJVsa","2433534":"1B2M2Y8Asg","2434299":"1B2M2Y8Asg","2434909":"1B2M2Y8Asg","2435593":"1B2M2Y8Asg","2435597":"1B2M2Y8Asg","2435879":"1B2M2Y8Asg","2436352":"1B2M2Y8Asg","2436365":"1B2M2Y8Asg","2436565":"VlKAZAvZoD","2436606":"1B2M2Y8Asg","2436615":"1B2M2Y8Asg","2436636":"1B2M2Y8Asg","2436751":"8VDYjuA4sT","2437706":"1B2M2Y8Asg","2438639":"qAZHE/YnTd","2439749":"0JO/XGY/m/","2439752":"0JO/XGY/m/","2439777":"1B2M2Y8Asg","2441712":"1B2M2Y8Asg","2441720":"1B2M2Y8Asg","2441729":"1B2M2Y8Asg","2442572":"1B2M2Y8Asg","2442772":"1B2M2Y8Asg","2442776":"1B2M2Y8Asg","2442778":"1B2M2Y8Asg","2442843":"1B2M2Y8Asg","2443393":"dBF2meN+FB","2444320":"1B2M2Y8Asg","2446525":"1B2M2Y8Asg","2446527":"1B2M2Y8Asg","2446667":"1B2M2Y8Asg","2447388":"VoNy6ICKgt","2447389":"1B2M2Y8Asg","2447399":"1B2M2Y8Asg","2447461":"1B2M2Y8Asg","2448152":"1B2M2Y8Asg","2450671":"3RPHmLFhZs","2457421":"1B2M2Y8Asg","2457434":"1B2M2Y8Asg","2457438":"1B2M2Y8Asg","2457441":"1B2M2Y8Asg","2458718":"1B2M2Y8Asg","2460875":"1B2M2Y8Asg","2462060":"1B2M2Y8Asg","2462072":"1B2M2Y8Asg","2462083":"1B2M2Y8Asg","2462186":"1B2M2Y8Asg","2463783":"1B2M2Y8Asg","2467139":"1B2M2Y8Asg","2468865":"1B2M2Y8Asg","2469705":"1B2M2Y8Asg","2471488":"1B2M2Y8Asg","2473285":"1B2M2Y8Asg","2475390":"1B2M2Y8Asg","2476904":"1B2M2Y8Asg","2478952":"1B2M2Y8Asg","2478954":"1B2M2Y8Asg","2478955":"1B2M2Y8Asg","2480210":"1B2M2Y8Asg","2480224":"1B2M2Y8Asg","2481454":"1B2M2Y8Asg","2482026":"1B2M2Y8Asg","2484695":"1B2M2Y8Asg","2486269":"1B2M2Y8Asg","2486282":"1B2M2Y8Asg","2490569":"1B2M2Y8Asg","2490572":"1B2M2Y8Asg","2491323":"1B2M2Y8Asg","2493292":"1B2M2Y8Asg","2494431":"1B2M2Y8Asg","2494441":"JAXDWT1e4y","2495659":"1B2M2Y8Asg","2497557":"kYBWCsXR66","2499287":"1B2M2Y8Asg","2499288":"1B2M2Y8Asg","2501965":"1B2M2Y8Asg","2501974":"1B2M2Y8Asg","2503630":"suOcoFdc6p","2503635":"uHe1t8i94B","2503636":"CTPstH3+AW","2503642":"baD42MxGfX","2503644":"nC5BupaVLZ","2503647":"6X+w1oS7Sj","2503653":"kD1+1uqKVE","2503660":"u05DLCU/CI","2503663":"f6QBFipoQw","2503815":"1B2M2Y8Asg","2504674":"1B2M2Y8Asg","2505854":"1B2M2Y8Asg","2506307":"1B2M2Y8Asg","2506309":"1B2M2Y8Asg","2506897":"tskPcK9owz","2506898":"9zzTUB/qtG","2506920":"1B2M2Y8Asg","2506921":"1B2M2Y8Asg","2507557":"1B2M2Y8Asg","2507975":"1B2M2Y8Asg","2509052":"1B2M2Y8Asg","2511065":"5D4MsW/MxP","2511067":"VjWy1Wwez8","2511068":"o5PAhEqDC5","2511069":"O4iwQWBcYc","2512024":"1B2M2Y8Asg","2513002":"l0plmdVkaV","2513008":"AiGeB5ii1C","2513020":"CE48hXHYNv","2515795":"JP1HrazJEn","2515801":"ntCjHSIXO2"};
function dpMemoFp_(memo) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, String(memo || '').replace(/\s+/g, ''), Utilities.Charset.UTF_8);
  return Utilities.base64Encode(b).slice(0, 10);
}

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
    /* 売上目標CSV（DONET目標状況管理）は別処理。顧客CSVの取込とは独立（売上目標取込.js） */
    var goalRes = null, goalErr = '';
    if (req.goal) { try { goalRes = dpgImportGoal_(SpreadsheetApp.openById(DP_BOOK_ID_), req.goal); } catch (ge) { goalErr = String(ge && ge.message || ge); } }
    if (!req.kokyaku && !req.rireki && !req.bukken) {
      if (!req.goal) throw new Error('CSVが選ばれていません');
      if (goalErr) throw new Error('売上目標：' + goalErr);
      return dpgResult_({ ok: true }, goalRes, goalErr);
    }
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
    var newRows = [], backfills = [], memoUpdates = [], added = 0, matched = 0, skipped = 0;
    var normMemo = function (v) { return String(v || '').replace(/\s+/g, ''); };
    var props = PropertiesService.getScriptProperties();
    var fpStore = props.getProperties(), fpNew = {}, fpKnown = 0;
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
      } else { // マーカー/既存D行あり＝取込済。顧客メモが変わっていたら追記だけする
        skipped++;
        var known = numToRow[num];
        var newMemo = memoParts.join('\n'), fp = dpMemoFp_(newMemo);
        var prevFp = fpStore['dpm_' + num] || DP_MEMO_BASE_20261214_[num] || '';
        if (prevFp) fpKnown++;
        if (prevFp !== fp) fpNew['dpm_' + num] = fp;
        if (known.row && prevFp && prevFp !== fp && newMemo) memoUpdates.push({ row: known.row, num: num, memo: newMemo });
        if (known.row && staff && String((cur[known.row - 5] || [])[17] || '') === '未設定') backfills.push({ row: known.row, num: num, staff: staff, memo: '', staffOnly: true });
        continue;
      }

      if (hit) { // 既存行に補完
        matched++;
        fpNew['dpm_' + num] = dpMemoFp_(memoParts.join('\n'));
        backfills.push({ row: hit.row, num: num, staff: staff, memo: memoParts.join('\n') });
        kokIdx[num].id = hit.id;
        continue;
      }

      /* 新規D行 */
      added++;
      fpNew['dpm_' + num] = dpMemoFp_(memoParts.join('\n'));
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
      if (bf.staffOnly) {
        var rc = s01.getRange(bf.row, 18);
        if (String(rc.getValue() || '') === '未設定') { rc.setValue(bf.staff); s01.getRange(bf.row, 36).setValue(now); }
        return;
      }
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

    // 安全装置：指紋の計算が基準とずれた等で大半が「変更あり」になったら、追記せず指紋の保存だけ行う
    var memoGuard = memoUpdates.length > 20 && memoUpdates.length > fpKnown * 0.5;
    if (memoGuard) memoUpdates = [];
    memoUpdates.forEach(function (mu) {
      var cell = s01.getRange(mu.row, 32);
      var old = String(cell.getValue() || '');
      if (normMemo(old).indexOf(normMemo(mu.memo)) >= 0) return;
      cell.setValue('【DONETメモ更新 ' + now.slice(0, 10) + '】DONET顧客番号 ' + mu.num + '\n' + mu.memo + (old ? '\n---\n' + old : ''));
      s01.getRange(mu.row, 36).setValue(now);
    });

    /* --- 05 差分追加 --- */
    var last05 = dpLastDataRow_(s05, 1, 4);
    var n05 = Math.max(0, last05 - 3);
    var seen = {};
    if (n05) s05.getRange(4, 1, n05, 15).getValues().forEach(function (r, i) {
      if (String(r[14]) === 'DONET取込') seen[dpLogKey_(r[2], r[0], r[7])] = { row: i + 4, memo: String(r[9] || '') };
    });
    var memoFix = 0;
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
      if (seen[key]) {
        // 取込済みの履歴：DONET側で備考が書き足されていたら、その行のメモ（J列）だけ最新にする
        var hb = rix.biko >= 0 ? String(h[rix.biko] || '') : '';
        var sk = seen[key];
        if (sk.row && hb.trim() && normMemo(hb) !== normMemo(sk.memo)) { s05.getRange(sk.row, 10).setValue(hb); sk.memo = hb; memoFix++; }
        continue;
      }
      seen[key] = { row: 0, memo: '' };
      var ci = kokIdx[hn] || {};
      var staffL = '';
      var hStaff = rix.staff >= 0 ? String(h[rix.staff] || '') : '';
      for (var sk2 in staffList) if (hStaff.indexOf(sk2) === 0) { staffL = sk2; break; }
      logRows.push([when, staffL || hStaff.split(/[ 　]/)[0], cid,
        ci.name || String(h[rix.name] || '').split(' / ')[0].trim(), ci.phone || '', '',
        '手動テキスト登録', kind, '', (rix.biko >= 0 ? String(h[rix.biko] || '') : ''), '', '', '', '', 'DONET取込']);
    }
    if (logRows.length) s05.getRange(last05 + 1, 1, logRows.length, 15).setValues(logRows);
    if (Object.keys(fpNew).length) props.setProperties(fpNew);

    /* --- ログ --- */
    var res = { ok: true, 新規顧客: added, 既存補完: matched, 既取込スキップ: skipped, 顧客メモ更新: memoGuard ? '保留（安全装置）' : memoUpdates.length, 履歴追加: logRows.length, 履歴メモ更新: memoFix };
    if (req.goal) dpgResult_(res, goalRes, goalErr);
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
    '<p>DONETからダウンロードしたCSVを<b>3つまとめて選択</b>してください（顧客一覧・追客履歴・反響物件）。中身を見て自動で振り分けます。<br>目標状況管理の<b>売上目標CSV</b>も一緒に選べます（売上目標だけでも可）。</p>' +
    '<label>CSVファイル（複数選択OK）</label><input type="file" id="fs" accept=".csv" multiple>' +
    '<div id="det"></div>' +
    '<label>合言葉（初回のみ入力・次回から自動）</label><input type="password" id="tk" style="width:100%;padding:6px">' +
    '<button id="go">取込実行</button><div id="out"></div>' +
    '<scr' + 'ipt>' +
    'var D={kokyaku:"",rireki:"",bukken:"",goal:""},N={kokyaku:"顧客一覧",rireki:"追客履歴",bukken:"反響物件",goal:"売上目標"};' +
    'function cls(t){var h=(t||"").replace(/^\\uFEFF/,"").split(/\\r?\\n/)[0];' +
    'if(/^"?年月"?,"?担当者"?,"?項目"?,"?区分"?,"?目標"?,"?実績"?/.test(h))return "goal";' +
    'if(/追客状況種別/.test(h))return "rireki";' +
    'if(/反響媒体/.test(h))return "bukken";' +
    'if(/顧客/.test(h)&&(/連絡先/.test(h)||/営業担当者/.test(h)||/ステータス/.test(h)))return "kokyaku";' +
    'return "";}' +
    'function rd(f){return new Promise(function(ok){var r=new FileReader();r.onload=function(){ok(r.result)};r.readAsText(f,"utf-8");});}' +
    'function esc(s){return s.replace(/[<>&]/g,function(c){return {"<":"&lt;",">":"&gt;","&":"&amp;"}[c];});}' +
    'try{tk.value=localStorage.getItem("donet_tk")||""}catch(_){}' +
    'fs.onchange=function(){D={kokyaku:"",rireki:"",bukken:"",goal:""};var fl=[].slice.call(fs.files);' +
    'Promise.all(fl.map(rd)).then(function(ts){var L=[];' +
    'ts.forEach(function(t,i){var k=cls(t),nm=esc(fl[i].name);' +
    'if(!k){L.push("<span class=ng>✕ "+nm+"：種類を判別できず（無視します）</span>");return;}' +
    'if(D[k]){L.push("<span class=ng>✕ "+nm+"："+N[k]+"が重複（無視します）</span>");return;}' +
    'D[k]=t;L.push("<span class=ok>✓ "+nm+" → "+N[k]+"</span>");});' +
    '["kokyaku","rireki","bukken","goal"].forEach(function(k){if(!D[k])L.push(k=="kokyaku"&&(!D.goal||D.rireki||D.bukken)?"<span class=ng>！ "+N[k]+"：未選択（必須です）</span>":k=="kokyaku"?"<span class=mu>− "+N[k]+"：未選択（売上目標だけ取り込みます）</span>":"<span class=mu>− "+N[k]+"：未選択（任意）</span>");});' +
    'det.innerHTML=L.join("<br>");});};' +
    'document.getElementById("go").onclick=function(){var btn=this;' +
    'if(!D.kokyaku&&!D.goal){out.textContent="顧客一覧CSVが見つかりません。ファイルを選択してください";return;}' +
    'if(!D.kokyaku&&(D.rireki||D.bukken)){out.textContent="追客履歴・反響物件を取り込むときは顧客一覧CSVも選んでください";return;}' +
    'btn.disabled=true;out.textContent="取込中…（1分ほどかかることがあります）";' +
    'google.script.run.withSuccessHandler(function(res){out.textContent="完了: "+JSON.stringify(res,null,1);btn.disabled=false;})' +
    '.withFailureHandler(function(e){out.textContent="エラー: "+e.message;btn.disabled=false;})' +
    '.importDonetCsv({token:tk.value,kokyaku:D.kokyaku,rireki:D.rireki,bukken:D.bukken,goal:D.goal});' +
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
