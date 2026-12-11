/* ============================================================
 * today_split_20260711.js — ② 本日対応3分割ビュー ＋ ③ やること再判定
 *   （2026-07-11 承認済み・すべて読み取り→新規シート生成。01/06は一切変更しない）
 *
 * ② 02_本日対応_社長 / 02_本日対応_杤岡 / 02_本日対応_フリー を生成。
 *    元データ: 01_顧客ステータス管理 を「本日対応」条件で抽出(02_本日対応リストと同一条件)。
 *    ただし 02_本日対応リストが除外している「社長対応=TRUE」行は社長シートへ回収する。
 *    → 3シート合計 = (02相当の件数) + (社長回収件数)。両方を結果ログに明記。
 *
 * ③ やること列を新しい優先順位で再計算(01のV今日やることは使わない・読み取りのみ):
 *    着信拒否 → 査定書フォロー → 訪問査定 → 番号誤り → 再架電(電話履歴/最終対応日/次回=再架電)
 *    → 初回架電(履歴なし・最終対応日なし・初動/未通電) → その他
 *    「一度でも電話履歴があれば原則 再架電」「本当に初めて電話する人だけ 初回架電」。
 *    着信拒否は架電対象に戻さない(SMS/メール寄り)。
 *
 * 本ファイルの関数は 02_本日対応_* / 99_* の新規シートのみ書き込む。
 * ========================================================== */

/* ===== 3分割シート名/体裁 ===== */
var SPLIT_SHEETS = {
  pres: { name: '02_本日対応_社長', label: '社長(芳村/社長対応)', tint: '#fde3e3' },
  toka: { name: '02_本日対応_杤岡', label: '杤岡',              tint: '#ddebf7' },
  free: { name: '02_本日対応_フリー', label: 'フリー(担当未設定/その他)', tint: '#eeeeee' }
};
var SPLIT_HEADERS = ['対応順', '顧客選択名', '顧客名', '電話番号', '売却理由', '通電状況', '対応段階',
  '現在ステータス', '今日の実行指示（正本）', '推奨手段', '担当者', '放置日数', '最終対応日', '次回対応日', '次回対応内容', '注意/アラート', '判定', '01行'];

/** 日付を当日0時(date-only)に丸める。Dateでなければnull */
function jtDateOnly_(d){ return (d instanceof Date && !isNaN(d)) ? new Date(d.getFullYear(), d.getMonth(), d.getDate()) : null; }

/** 社長担当か(社長対応フラグ or 担当者=芳村/社長/ボス) */
function jtIsPresident_(r){ return !!r.pres || /社長|芳村|ボス/.test(String(r.staff || '')); }

/** 本日対応の抽出条件(02_本日対応リストと同一。社長除外だけは掛けない) */
function jtIsTodayTarget_(r, today){
  if (!r.name || !r.key) return false;
  if (r.AX === '重複') return false;          // 代表フラグ=重複の非代表は除外(02と同じ)
  if (r.T === '完了') return false;
  // 【2026-07-20 Phase2 連絡禁止ガード category1】終端(連絡不要/対応終了/売却済み/媒介取得済み等)は
  //   本日対応から除外(02_本日対応リストの listCommonExcludeCondition_ と同じ停止系N・J=連絡不要に整合)。
  if (/連絡不要|対応終了|売却済み|媒介取得済み|キャンセル|追客停止/.test(r.N) || r.J === '連絡不要') return false;
  var pd = jtDateOnly_(r.P);
  if (pd && pd.getTime() <= today.getTime()) return true;               // 次回対応日<=本日
  if (r.N === '架電・不通' && (n2Days_(today, r.O || r.recv) >= 7)) return true; // 7日以上不通
  if (r.N === '未対応' && (n2Days_(today, r.recv) >= 7)) return true;           // 未対応7日以上
  return false;
}

/** ③ やること再判定。{todo, means, cls} を返す
 * 【2026-07-20 Phase1一本化】連絡手段ガード(着信拒否/メール希望/番号誤り)を正本エンジン
 * (contactGuardForRow_) から取得し、jt独自の判定と統一。着信拒否は架電・SMS両禁止(メールのみ)、
 * メール希望は架電しない(旧版は未対応で電話指示になっていた不具合を是正)。段階(査定書/訪問/再架電/
 * 初回架電)のtodo文言は従来通りN基準を維持。 */
function jtJudgeTodo_(r, e, hasCall, hangup){
  var N = r.N, Q = r.Q, M = r.M;
  var guard = contactGuardForRow_(r);                 // 正本の連絡手段ガード
  var isHangup = guard.hangup || hangup || r.J === HANGUP_STATUS_VALUE;
  var phoneNg = (r.phone === '' || r.phone === '0');
  var res;
  // 【2026-07-21 正本チャネル優先順位】contactStop(上流除外) > 番号誤り > 着信拒否 > メール希望 > 通常。
  //   番号誤り=架電・SMS不可・メールのみ（メール宛先なし=要確認）。着信拒否より必ず先に判定する。
  if (guard.phoneWrong)         res = guard.contactNeedsReview
                                  ? { todo: '番号誤り・メール宛先なし→対応方針を要確認（架電・SMSしない）', means: '要確認', cls: '要判断' }
                                  : { todo: '番号誤り→メールで正しい電話番号を確認（架電・SMSしない）', means: 'メール', cls: 'メール' };
  // 【2026-07-20 Phase2 正本ルール】着信拒否=架電不可・SMS原則可能・メール可能（SMS拒否時のみメールのみ）
  else if (isHangup)            res = guard.smsAllowed ? { todo: 'SMS/メール対応（着信拒否・架電しない）', means: 'SMS/メール', cls: '着信拒否' } : { todo: 'メール対応（着信拒否・SMS不可）', means: 'メール', cls: '着信拒否' };
  else if (guard.mailWish)      res = { todo: 'メール対応（メール希望・架電しない）', means: 'メール', cls: 'SMS/メール' };
  // 【2026-07-20 Phase2 データ品質】N=査定書送付/投函済みだが06ログに送付記録なし → ルート未確定・自動追客せず履歴確認
  else if (/^(査定書送付済み|査定書投函済み)$/.test(N) && !(e && e.assess > 0)) res = { todo: '査定書送付履歴を確認（N=送付済みだが06ログに記録なし・自動メール候補は出さない）', means: '確認', cls: '要判断' };
  else if (/査定書送付済み|査定書投函済み|売却相談/.test(N))       res = { todo: '査定書フォロー（到着確認・次アクション合意）', means: '電話+メール', cls: '査定書フォロー' };
  else if (/査定書作成中|机上査定希望/.test(N))     res = { todo: '査定書フォロー（作成→送付→送付連絡）', means: '作業+電話', cls: '査定書フォロー' };
  else if (/訪問査定予定|訪問査定調整中/.test(N))   res = { todo: '訪問査定対応（日程確認・前日リマインド）', means: '電話', cls: '訪問査定' };
  else {
    var hist = hasCall || !!r.O || /再架電/.test(Q);
    if (hist){
      res = (e.noans >= 2)
        ? { todo: 'SMS送信＋メール追客（複数回不通）', means: 'SMS/メール', cls: '再架電' }
        : { todo: '再架電', means: '電話', cls: '再架電' };
    } else if (/未対応|未通電|初動/.test(N) || /初動/.test(M) || (!r.O && (e.count || 0) === 0)){
      res = { todo: '初回架電', means: '電話', cls: '初回架電' };
    } else {
      res = { todo: Q || ('状況確認（' + (N || '不明') + '）'), means: '電話', cls: 'その他' };
    }
  }
  // 電話不可(番号なし/正本callAllowed=false)は架電系→メールへ降格(着信拒否/番号誤り/メール希望は上で確定済)
  if ((phoneNg || guard.callAllowed === false) && /電話/.test(res.means)){ res.means = 'メール'; res.todo = res.todo + '（電話不可→メールで実施）'; }
  return res;
}

/** 注意/アラート文言を組み立て */
function jtAlert_(r, today){
  var a = [];
  if (r.N === '架電・不通' && n2Days_(today, r.O || r.recv) >= 7) a.push('7日以上不通→除外申請確認');
  if (r.N === '未対応' && n2Days_(today, r.recv) >= 7) a.push('未対応7日以上→初動漏れ確認');
  if (r.phone === '' || r.phone === '0') a.push('⚠電話番号なし→メール');
  if (r.pres) a.push('社長対応フラグ');
  return a.join(' / ');
}

/** 06ログから「電話系の接触履歴あり」「着信拒否履歴あり」のキー集合を作る */
function jtBuildCallMaps_(log06){
  var callByKey = {}, hangupByKey = {};
  (log06.rows || []).forEach(function(x){
    if (!x.key) return;
    if (/着信拒否/.test(x.memo)) hangupByKey[x.key] = true;
    if (/架電|電話|留守電|折返し|不通/.test(x.act) || /実施:[^\/]*(電話|留守電|折返し|不通)/.test(x.memo)) callByKey[x.key] = true;
  });
  return { call: callByKey, hangup: hangupByKey };
}

/** 1行分の出力配列を作る(SPLIT_HEADERS準拠) */
function jtRowValues_(r, e, judge, today){
  var idle = n2Days_(today, r.O || r.recv);
  return ['', r.key, r.name, n2PhoneStr_(r.phone), r.reason, r.J, r.M, r.N,
    judge.todo, judge.means, r.staff, (idle == null ? '' : idle), r.OS, r.PS, r.Q, jtAlert_(r, today), judge.cls, r.row];
}

/** 3分割の1シートを描画 */
function jtRenderSheet_(ss, conf, rowsOut, stamp){
  var sh = ss.getSheetByName(conf.name);
  if (!sh) sh = ss.insertSheet(conf.name); else sh.clear();
  sh.getRange(1, 1, 1, 4).setValues([['本日対応（' + conf.label + '）', '更新: ' + stamp, '件数', rowsOut.length]]).setFontWeight('bold');
  sh.getRange(2, 1, 1, SPLIT_HEADERS.length).setValues([SPLIT_HEADERS]).setFontWeight('bold').setBackground(conf.tint);
  if (rowsOut.length){
    rowsOut.forEach(function(rv, i){ rv[0] = i + 1; });                 // 対応順を採番
    sh.getRange(3, 4, rowsOut.length, 1).setNumberFormat('@');          // 電話列: 先に文字列書式(0保持)
    sh.getRange(3, 1, rowsOut.length, SPLIT_HEADERS.length).setValues(rowsOut);
  }
  try {
    sh.setFrozenRows(2);
    var widths = { 2: 130, 3: 110, 4: 130, 5: 150, 8: 130, 9: 260, 10: 110, 15: 200, 16: 200, 17: 90 };
    Object.keys(widths).forEach(function(c){ sh.setColumnWidth(Number(c), widths[c]); });
    sh.getRange(3, 9, Math.max(rowsOut.length, 1), 1).setWrap(true);
    var maxC = sh.getMaxColumns(); if (maxC > SPLIT_HEADERS.length) sh.deleteColumns(SPLIT_HEADERS.length + 1, maxC - SPLIT_HEADERS.length);
    var f = sh.getFilter(); if (f) f.remove();
    sh.getRange(2, 1, Math.max(rowsOut.length, 1) + 1, SPLIT_HEADERS.length).createFilter();
  } catch (e) {}
  return sh;
}

/* ============================================================
 * ② + ③ 本日対応3分割ビュー — 共通コア＋手動用＋自動更新用（2026-07-12 フェーズ1）
 *
 * 【ロック設計（厳守）】取得順は必ず ScriptLock → DocumentLock。逆順禁止。
 *   DocumentLockは 01/06 の一貫スナップショット読取の間だけ保持し、
 *   3分割描画中は保持しない（描画中に登録/対応をブロックしないため）。
 *     1 ScriptLock取得(手動=待つ / 自動=tryLock(5000))
 *     2 DocumentLock取得 → flush → 01/06をメモリへ読取 → DocumentLock解放  (readTodaySplitSnapshot_)
 *     3 メモリ上で抽出・判定 (buildTodaySplitData_)
 *     4 3分割を描画 (renderTodaySplitData_)
 *     5 ScriptLock解放
 *
 * 【判定の非複製】抽出=jtIsTodayTarget_ / 判定=jtJudgeTodo_ / 06電話履歴=jtBuildCallMaps_ /
 *   行整形=jtRowValues_ / 社長判定=jtIsPresident_ を既存のまま使用（複製しない）。
 *
 * 【フェーズ1範囲】共通コア化＋手動回帰維持＋自動更新関数の新設のみ。
 *   lead_entry/handleAction_/scheduledGmailImport 等への接続・トリガー作成は次フェーズ。
 * ========================================================== */

/** 手順2: DocumentLock下で 01/06 を一貫読取して返す（描画は行わない）。必ずfinallyで解放。 */
function readTodaySplitSnapshot_20260712(ss){
  var dlock = LockService.getDocumentLock();
  if (!dlock.tryLock(20000)) throw new Error('[3分割] 01/06読取のDocumentLock取得失敗（登録/並べ替え実行中）。後で再試行してください');
  try {
    SpreadsheetApp.flush();                 // 保留中の書込を確定してから読む
    return { rows01: n2Read01_(ss), log06: n2Read06_(ss) };
  } finally {
    try { dlock.releaseLock(); } catch (e) {}   // 読取後は即解放（描画中はDocumentLockを持たない）
  }
}

/** 手順3: メモリ上で抽出・判定してバケット(社長/杤岡/フリー)を作る。シート書込なし。 */
function buildTodaySplitData_20260712(snap, today){
  var rows01 = snap.rows01, log06 = snap.log06;
  var maps = jtBuildCallMaps_(log06);
  var buckets = { pres: [], toka: [], free: [] };
  var presRecovered = 0, base = 0;
  var seen = {};   // AF完全キー重複ガード(3シート間で重複させない)

  rows01.forEach(function(r){
    if (!jtIsTodayTarget_(r, today)) return;
    if (seen[r.key]) return; seen[r.key] = true;
    base++;
    var e = log06.byKey[r.key] || { count: 0, last: null, lastAct: '', noans: 0 };
    var judge = jtJudgeTodo_(r, e, !!maps.call[r.key], !!maps.hangup[r.key]);
    var rv = jtRowValues_(r, e, judge, today);
    var bucket = jtIsPresident_(r) ? 'pres' : (r.staff === '杤岡' ? 'toka' : 'free');
    if (r.pres) presRecovered++;                     // 02本日から除外されていた社長対応行
    buckets[bucket].push(rv);
  });

  // 各シート内の並び: 次回対応日 昇順(空欄は後ろ) → 放置日数 降順
  Object.keys(buckets).forEach(function(k){
    buckets[k].sort(function(a, b){
      var pa = a[13] || '9999/99/99', pb = b[13] || '9999/99/99';
      if (pa !== pb) return pa < pb ? -1 : 1;
      return (Number(b[11]) || 0) - (Number(a[11]) || 0);
    });
  });

  return { buckets: buckets, base: base, presRecovered: presRecovered };
}

/** 手順4: 既存jtRenderSheet_で3シートを描画（判定ロジックは複製しない）。 */
function renderTodaySplitData_20260712(ss, data, stamp){
  jtRenderSheet_(ss, SPLIT_SHEETS.pres, data.buckets.pres, stamp);
  jtRenderSheet_(ss, SPLIT_SHEETS.toka, data.buckets.toka, stamp);
  jtRenderSheet_(ss, SPLIT_SHEETS.free, data.buckets.free, stamp);
}

/** 手動用の詳細結果ログ 99_本日対応3分割結果_<日時> を作成（既存出力仕様を維持）。 */
function writeTodaySplitResultLog_20260712(ss, stamp, cP, cT, cF, total, base, presRecovered){
  var resName = '99_本日対応3分割結果_' + stamp;
  if (ss.getSheetByName(resName)) resName += '_2';
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  var okTotal = (total === base) && (cP + cT + cF === total);
  w([['② 本日対応3分割 結果', '生成: ' + stamp, '判定', okTotal ? 'OK' : '要確認']]);
  w([['元データ', '01_顧客ステータス管理（02_本日対応リストと同一の本日対応条件で抽出。社長対応行は社長シートへ回収）']]);
  w([['社長', cP + '件', '杤岡', cT + '件']]);
  w([['フリー', cF + '件', '3シート合計', total + '件']]);
  w([['本日対応(02相当=社長対応除外)', (base - presRecovered) + '件', '社長対応で回収した件数', presRecovered + '件']]);
  w([['件数整合', okTotal ? 'OK(社長+杤岡+フリー=抽出総数)' : '⚠不一致(社長' + cP + '+杤岡' + cT + '+フリー' + cF + '≠' + base + ')', '重複', '3シート間で顧客キー重複なし(seenガード)']]);
  w([['やること再判定', '着信拒否→査定書→訪問査定→番号誤り→再架電(電話履歴/最終対応日/次回=再架電)→初回架電(履歴なし)→その他。01のV今日やことは未使用(読み取りのみ)']]);
  w([['電話番号0保持', '電話列は@書式で先頭0を保持']]);
  w([['再生成', 'generateTodaySplit_20260711 を再実行すれば最新化(既存3シートはclearして再描画)']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 560); } catch (e5) {}
  return resName;
}

/* ============================================================
 * 共通生成コア: 読取(DocumentLock)→判定(メモリ)→描画。ScriptLockは呼び出し側で保持。
 *   options.writeResultLog : true=手動用に99結果シート作成 / false=自動用は作らない
 *   options.source         : 'manual' | 'automatic'（記録用）
 *   戻り: { pres, toka, free, total, base, presRecovered, sheet, updatedAt, source }
 * ========================================================== */
function refreshTodaySplitCore_20260712(options){
  options = options || {};
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var stamp = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyyMMdd_HHmm');

  var snap = readTodaySplitSnapshot_20260712(ss);      // DocumentLock取得→読取→解放
  var data = buildTodaySplitData_20260712(snap, today); // メモリ上で判定
  renderTodaySplitData_20260712(ss, data, stamp);       // 3シート描画(DocumentLock非保持)

  var cP = data.buckets.pres.length, cT = data.buckets.toka.length, cF = data.buckets.free.length;
  var total = cP + cT + cF;
  var resName = options.writeResultLog
    ? writeTodaySplitResultLog_20260712(ss, stamp, cP, cT, cF, total, data.base, data.presRecovered)
    : null;

  return {
    pres: cP, toka: cT, free: cF, total: total, base: data.base, presRecovered: data.presRecovered,
    sheet: resName, updatedAt: Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm'),
    source: options.source || ''
  };
}

/* ============================================================
 * 手動用（既存公開関数・名称/出力仕様を維持）
 *   ScriptLock待機取得 → 共通コア(writeResultLog:true, source:'manual') → 99結果シート作成 → トースト
 * ========================================================== */
function generateTodaySplit_20260711(){
  var slock = LockService.getScriptLock();
  slock.waitLock(30000);   // 手動は待つ(自動更新が走っていれば終わるまで待機)
  try {
    var r = refreshTodaySplitCore_20260712({ writeResultLog: true, source: 'manual' });
    SpreadsheetApp.getActiveSpreadsheet().toast(
      '本日対応3分割を生成: 社長' + r.pres + ' / 杤岡' + r.toka + ' / フリー' + r.free + '（合計' + r.total + '）。ログ=' + r.sheet, '② 3分割', 8);
    return r;
  } finally { try { slock.releaseLock(); } catch (e) {} }   // 必ず解放
}

/* ============================================================
 * 自動更新用（新設・フェーズ1では未接続/未実行）— リクエストトークン方式
 *   処理済みの正本は REQUEST_TOKEN と LAST_PROCESSED_TOKEN の一致/不一致（PENDINGは補助表示）。
 *   ロック取得前にトークン発行→PENDING=true。ロック取得後は最大2回まで、
 *   「実行→処理トークン確定→最新トークン再取得」を行い、実行中に来た追加要求を1回だけ回収する。
 *   ScriptLock→(コア内)DocumentLock の順序は不変。正常時は99シートを作らない。
 *   戻り: { ok, deferred, error, [message] }
 * ========================================================== */
function refreshTodaySplitAutomatically_20260712(){
  var props = PropertiesService.getScriptProperties();

  // --- ロック取得前: この呼び出しの更新要求トークンを発行し、保留を立てる ---
  var requestToken = Utilities.getUuid();
  props.setProperty('TODAY_SPLIT_REFRESH_REQUEST_TOKEN', requestToken);
  props.setProperty('TODAY_SPLIT_REFRESH_PENDING', 'true');

  var slock = LockService.getScriptLock();
  if (!slock.tryLock(5000)){
    // 別実行中: トークンとPENDINGを残したまま終了（実行中の側が最新トークンを回収する）
    return { ok: false, deferred: true, error: null };
  }

  try {
    var lastResult = null;
    for (var i = 0; i < 2; i++){                                   // 最大2回まで
      // 1) この回で処理する対象トークン＝現時点の最新の更新要求
      var tokenToProcess = props.getProperty('TODAY_SPLIT_REFRESH_REQUEST_TOKEN');

      // 2) 共通コア実行（3分割更新のみ。失敗しても例外は投げ返さない）
      var r;
      try {
        r = refreshTodaySplitCore_20260712({ writeResultLog: false, source: 'automatic' });
      } catch (e){
        var msg = (e && e.message) ? e.message : String(e);
        // エラー時: PENDING維持 / REQUEST_TOKEN維持 / LAST_PROCESSED_TOKENは更新しない
        props.setProperty('TODAY_SPLIT_LAST_ERROR', msg);
        props.setProperty('TODAY_SPLIT_LAST_ERROR_AT', Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm'));
        props.setProperty('TODAY_SPLIT_REFRESH_PENDING', 'true');
        return { ok: false, deferred: false, error: msg };
      }

      // 3) 成功: この回で処理したトークンを処理済みに記録＋成功状態を保存
      props.setProperty('TODAY_SPLIT_REFRESH_LAST_PROCESSED_TOKEN', tokenToProcess);
      props.setProperties({
        'TODAY_SPLIT_LAST_SUCCESS_AT': r.updatedAt,
        'TODAY_SPLIT_LAST_SOURCE': 'automatic',
        'TODAY_SPLIT_LAST_TOTAL': String(r.total),
        'TODAY_SPLIT_LAST_COUNTS': '社長' + r.pres + '/杤岡' + r.toka + '/フリー' + r.free
      });
      props.deleteProperty('TODAY_SPLIT_LAST_ERROR');
      props.deleteProperty('TODAY_SPLIT_LAST_ERROR_AT');
      lastResult = r;

      // 4) 最新のREQUEST_TOKENを再取得  5) 一致なら現時点までの全要求を処理済みとして終了
      var latest = props.getProperty('TODAY_SPLIT_REFRESH_REQUEST_TOKEN');
      if (latest === tokenToProcess){
        props.setProperty('TODAY_SPLIT_REFRESH_PENDING', 'false');   // REQUEST==LAST_PROCESSEDのときだけ解消
        return { ok: true, deferred: false, error: null, total: r.total, counts: { pres: r.pres, toka: r.toka, free: r.free }, updatedAt: r.updatedAt };
      }
      // 6) 実行中に別の更新要求が発生 → もう1回だけ（ループ継続・最大2回）
    }

    // 2回実行してもトークン不一致 → 保留を残して終了（次の更新/トリガーで回収）
    props.setProperty('TODAY_SPLIT_REFRESH_PENDING', 'true');
    return {
      ok: true, deferred: true, error: null, message: '追加の更新要求が保留中',
      total: lastResult ? lastResult.total : null,
      counts: lastResult ? { pres: lastResult.pres, toka: lastResult.toka, free: lastResult.free } : null,
      updatedAt: lastResult ? lastResult.updatedAt : null
    };
  } finally { try { slock.releaseLock(); } catch (e) {} }   // 必ず解放
}

/* ============================================================
 * ③ 初回架電/再架電 誤判定の診断（読み取りのみ→99シート2枚）
 *   99_初回架電誤表示診断_日時  … 誤表示の明細
 *   99_初回架電判定修正結果_日時 … 集計サマリ
 * ========================================================== */
function diagnoseFirstCallMisjudge_20260711(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var stamp = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyyMMdd_HHmm');

  var rows01 = n2Read01_(ss);
  var log06 = n2Read06_(ss);
  var maps = jtBuildCallMaps_(log06);

  // 01のV(今日やること=22列)を行番号→値で取得(表示値)
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var last1 = sh1.getLastRow();
  var vDisp = sh1.getRange(2, COL.todayTodo, Math.max(last1 - 1, 1), 1).getDisplayValues();
  var vByRow = {};
  vDisp.forEach(function(rr, i){ vByRow[i + 2] = String(rr[0] == null ? '' : rr[0]).trim(); });

  var detail = [];
  rows01.forEach(function(r){
    if (!jtIsTodayTarget_(r, today)) return;        // 本日対応に載る行だけを診断対象
    var cur = vByRow[r.row] || '';
    if (!/初回/.test(cur)) return;                  // 現在「初回架電」表示のものだけ
    var e = log06.byKey[r.key] || { count: 0, last: null, lastAct: '', noans: 0 };
    var judge = jtJudgeTodo_(r, e, !!maps.call[r.key], !!maps.hangup[r.key]);
    if (judge.cls === '初回架電') return;           // 再判定でも初回架電なら誤りではない
    var reason = [];
    if (maps.call[r.key]) reason.push('06に電話履歴');
    if (e.count) reason.push('06ログ' + e.count + '件');
    if (r.O) reason.push('最終対応日あり(' + r.OS + ')');
    if (/再架電/.test(r.Q)) reason.push('次回内容に再架電');
    if (r.J === HANGUP_STATUS_VALUE || maps.hangup[r.key]) reason.push('通電=着信拒否');
    if (/査定書送付済み|査定書投函済み|売却相談|査定書作成中|机上査定希望/.test(r.N)) reason.push('現在ST=' + r.N);
    if (/訪問査定/.test(r.N)) reason.push('訪問査定系');
    detail.push([r.row, r.name, n2PhoneStr_(r.phone), r.staff, cur, judge.cls + '（' + judge.todo + '）',
      reason.join(' / ') || '初回以外の条件に合致', e.count || 0, r.OS, r.PS, r.Q, r.J]);
  });

  // ---- 明細シート 99_初回架電誤表示診断 ----
  var dName = '99_初回架電誤表示診断_' + stamp;
  if (ss.getSheetByName(dName)) dName += '_2';
  var d = ss.insertSheet(dName);
  d.getRange(1, 1, 1, 3).setValues([['初回架電 誤表示 診断（読み取りのみ）', '生成: ' + stamp, '誤表示 ' + detail.length + '件']]).setFontWeight('bold');
  var dh = ['01行番号', '顧客名', '電話番号', '担当者', '現在のやること表示', '本来の判定', '判定理由', '06ログ件数', '最終対応日', '次回対応日', '次回対応内容', '通電状況'];
  d.getRange(2, 1, 1, dh.length).setValues([dh]).setFontWeight('bold').setBackground('#fff3cc');
  if (detail.length){
    d.getRange(3, 3, detail.length, 1).setNumberFormat('@');   // 電話列0保持
    d.getRange(3, 1, detail.length, dh.length).setValues(detail);
  }
  try { d.setFrozenRows(2); [110, 90, 130, 90, 200, 240, 320, 90, 110, 110, 220, 110].forEach(function(wd, i){ d.setColumnWidth(i + 1, wd); }); d.getRange(3, 7, Math.max(detail.length, 1), 1).setWrap(true); } catch (e) {}

  // ---- サマリ 99_初回架電判定修正結果 ----
  var sName = '99_初回架電判定修正結果_' + stamp;
  if (ss.getSheetByName(sName)) sName += '_2';
  var s = ss.insertSheet(sName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); s.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['③ 初回架電/再架電 判定修正 結果', '生成: ' + stamp, '誤表示', detail.length + '件']]);
  w([['問題', '本日対応リストのやること列(=01のV今日やこと)で、電話履歴/最終対応日/再架電予定がある行まで「初回架電」と表示されていた']]);
  w([['修正方針', '新3シート(02_本日対応_社長/杤岡/フリー)では やことを再判定して表示。優先: 着信拒否→査定書→訪問査定→番号誤り→再架電→初回架電→その他']]);
  w([['修正の反映先', '02_本日対応_* の3シート(generateTodaySplit_20260711)。01のV列・02_本日対応リストの数式・01/06の値は一切変更していない']]);
  w([['誤字', '再家電/初回家電 の誤字は全ソース0件(修正不要)']]);
  w([['誤表示 明細', dName + ' を参照(該当' + detail.length + '件)']]);
  w([['初回架電の定義', '06に電話履歴なし・最終対応日なし・次回内容に再架電なし・現在STが初動/未対応/未通電、の行だけ「初回架電」。一度でも電話履歴があれば原則「再架電」。着信拒否は架電に戻さない']]);
  s.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { s.setColumnWidth(2, 620); } catch (e5) {}

  ss.toast('初回架電の誤表示診断: ' + detail.length + '件。明細=' + dName + ' / サマリ=' + sName, '③ 診断', 8);
  return { misjudged: detail.length, detailSheet: dName, summarySheet: sName };
}

/* ============================================================
 * ④ 実装前バックアップ（03/02_本日対応リスト/02_今日の営業指示を非表示バックアップ）
 *   01/06は値変更しないため参照用のみ(ここでは複製しない)。
 * ========================================================== */
function backupFollowupSheets_20260711(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var targets = [SHEET_ACTION, SHEET_TODAY, '02_今日の営業指示'];
  var done = [], miss = [];
  targets.forEach(function(nm){
    var sh = ss.getSheetByName(nm);
    if (!sh){ miss.push(nm); return; }
    var bk = sh.copyTo(ss).setName('99_' + nm.replace(/[^0-9A-Za-z一-龠ぁ-んァ-ヶ_]/g, '') + '_改修前バックアップ_' + stamp);
    try { bk.hideSheet(); } catch (e) {}
    done.push(bk.getName());
  });
  ss.toast('バックアップ作成: ' + done.length + '枚' + (miss.length ? '（無シート: ' + miss.join('・') + '）' : ''), '④ バックアップ', 8);
  return { backups: done, missing: miss };
}
