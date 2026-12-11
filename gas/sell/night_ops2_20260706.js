/* ============================================================
 * night_ops2_20260706.js — 夜間整備2(フェーズA〜H)統合（2026-07-06 新設）
 *
 * A: 03履歴の新着順 …コード調査で既に日時降順と判明→実データで裏取りのみ
 * B: 02_初回架電キャンペーン シート作成(B群13件の見える化・再実行で再生成)
 * C: DocumentLock化はコード.js側にパッチ済み→ここではロック取得テストのみ
 * D: 重複代表ヘルスチェック診断(99シート出力)
 * E: 02_今日の営業指示 シート作成(02本日を営業指示に翻訳・再実行で再生成)
 * F: 長期追客再浮上ルールの設計プレビュー(99シート・読み取りのみ)
 * G: 11_担当者別行動量 レポート作成(06集計・再実行で再生成)
 * H: 99_バックアップ索引 作成(全シートの索引化・削除なし)
 *
 * 【書き込み】新規/自作シート(02_初回架電キャンペーン・02_今日の営業指示・
 *   11_担当者別行動量・99_バックアップ索引・99診断/設計/結果ログ)のみ。
 *   01/02本日/02翌日/03/06原本/07/11KPI/12の既存値・数式は一切変更しない。
 * ========================================================== */

var NIGHT2_STOP_N = ['連絡不要', '対応終了', '売却済み', '媒介取得済み', 'キャンセル', '追客停止'];
var NIGHT2_PROTECT_RE = /訪問査定予定|査定書送付済み|査定書投函済み|売却相談|媒介|長期追客|他社進行中|見送り/;

/** 自作シートを再生成(存在すればclear・なければ新規) */
function n2ResetSheet_(ss, name){
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name); else sh.clear();
  return sh;
}

/** 01を読み込み、行オブジェクト配列を返す(読み取り専用) */
function n2Read01_(ss){
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var lastCol = sh1.getLastColumn();
  var headers = sh1.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  var cRep = headers.indexOf('代表フラグ'), cDisp = headers.indexOf('02表示対象'), cKeyC = headers.indexOf('代表顧客キー'), cGid = headers.indexOf('重複グループID'), cPres = headers.indexOf('社長対応');
  var cMemo = headers.indexOf('取込メモ'), cAssess = headers.indexOf('査定理由原文');   // 固定テスト顧客判定の note 用
  var cPhoneT = headers.indexOf('電話追客対象');   // 【2026-07-17】電話追客対象('対象'/'対象外')。初回架電キャンペーンの対象外除外に使用
  var vals = sh1.getRange(2, 1, sh1.getLastRow() - 1, lastCol).getValues();
  var disp = sh1.getRange(2, 1, sh1.getLastRow() - 1, lastCol).getDisplayValues();
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var rows = [];
  vals.forEach(function(r, i){
    var d = disp[i];
    rows.push({
      row: i + 2, name: nz(r[COL.customerName - 1]), key: nz(r[COL.customerKey - 1]),
      phone: nz(d[COL.phone - 1]), email: nz(r[COL.email - 1]), addr: nz(r[COL.address - 1]), media: nz(r[COL.media - 1]), staff: nz(r[COL.staff - 1]),
      recv: toDateTime_(r[COL.receiveDate - 1]), recvS: nz(d[COL.receiveDate - 1]), reason: nz(r[COL.reason - 1]),
      J: nz(r[COL.callStatus - 1]), K: nz(r[COL.callClass - 1]), M: nz(r[COL.stage - 1]), N: nz(r[COL.currentStatus - 1]),
      O: toDateTime_(r[COL.lastActionDate - 1]), OS: nz(d[COL.lastActionDate - 1]),
      P: toDateTime_(r[COL.nextActionDate - 1]), PS: nz(d[COL.nextActionDate - 1]),
      Q: nz(r[COL.nextActionContent - 1]), S: nz(r[COL.execType - 1]), T: nz(r[COL.actionState - 1]),
      caution: nz(r[COL.caution - 1]),   // 【2026-07-19】AA注意点（イエウール運営条件の表示に使用）
      AX: cRep >= 0 ? nz(r[cRep]) : '', AY: cKeyC >= 0 ? nz(r[cKeyC]) : '', BC: cDisp >= 0 ? nz(r[cDisp]) : '',
      note: (cMemo >= 0 ? nz(r[cMemo]) : '') + ' ' + (cAssess >= 0 ? nz(r[cAssess]) : ''),
      gid: cGid >= 0 ? nz(r[cGid]) : '', pres: cPres >= 0 ? String(r[cPres]) === 'true' : false,
      phoneTarget: cPhoneT >= 0 ? nz(r[cPhoneT]) : ''
    });
  });
  return rows;
}

/** 06をキー別に集約(読み取り専用) */
function n2Read06_(ss){
  var sh6 = ss.getSheetByName(SHEET_LOG);
  var ev = {};
  if (!sh6 || sh6.getLastRow() < 2) return { byKey: ev, rows: [] };
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var raw = sh6.getRange(2, 1, sh6.getLastRow() - 1, 15).getValues();
  var rows = [];
  raw.forEach(function(r){
    var key = nz(r[14]);
    var t = toDateTime_(r[0]);
    var act = nz(r[5]);
    rows.push({ t: t, staff: nz(r[1]), act: act, key: key, memo: nz(r[8]) });
    if (!key) return;
    var e = (ev[key] = ev[key] || { count: 0, last: null, lastAct: '', noans: 0, mail: 0, assess: 0 });
    e.count++;
    if (t && (!e.last || t > e.last)){ e.last = t; e.lastAct = act; }
    if (/架電・不通/.test(act)) e.noans++;
    if (/メール送信/.test(act)) e.mail++;
    if (isAssessmentActuallySentAction_(act)) e.assess++;   // 【Phase2】査定書送付「実績」の06ログ記録（正本判定・N=査定書送付/投函済みとの不一致検出用）
  });
  return { byKey: ev, rows: rows };
}

function n2Fd_(d){ return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : ''; }
function n2Days_(today, base){ if (!base) return null; return Math.floor((today.getTime() - new Date(base.getFullYear(), base.getMonth(), base.getDate()).getTime()) / 86400000); }
/** 電話番号を0付き文字列に正規化(ハイフン無し9〜10桁で先頭0欠けなら0を付ける) */
function n2PhoneStr_(s){ var v = String(s == null ? '' : s).trim(); return /^[1-9][0-9]{8,9}$/.test(v) ? ('0' + v) : v; }
/** 06/01の担当者表記を正準名へ寄せる（安見◯◯→安見・メール→担当者名・空→未設定）。STAFF_NEW_LIST(6名)基準。 */
function n2CanonStaff_(raw, staff01){
  var s = String(raw == null ? '' : raw).trim();
  if (!s) return (staff01 ? String(staff01).trim() : '') || '未設定';
  if (s.indexOf('@') >= 0){                                          // メール表記
    var m = (typeof STAFF_EMAIL_MAP !== 'undefined') ? STAFF_EMAIL_MAP[s.toLowerCase()] : null;
    if (m) return m;
    if (staff01 && String(staff01).trim()) return String(staff01).trim();  // 顧客担当者(01 H列)にフォールバック
    return '未設定';
  }
  if (typeof STAFF_NEW_LIST !== 'undefined'){                        // 正準6名のいずれかで始まれば正準名へ(安見◯◯→安見)
    for (var i = 0; i < STAFF_NEW_LIST.length; i++){ if (s === STAFF_NEW_LIST[i] || s.indexOf(STAFF_NEW_LIST[i]) === 0) return STAFF_NEW_LIST[i]; }
  }
  return s;
}

/* ---------- B: 初回架電キャンペーン生成(電話列は'@'書式で0保持) ---------- */
function n2BuildCampaign_(ss, rows01, log06, today, stamp){
  // 【2026-07-17 確定仕様】受付30日超・K未通電・電話あり・P到来(空欄/当日以下)・停止/見送り/他社/テスト除外。
  //   受付日が古い順に並べ、上限20件。電話番号なしは 02_SMSメール処理リスト 側で扱う（ここでは除外）。
  var CAP = 20;
  var t0 = today.getTime();
  var cand = [];
  var target = [];                                                       // 【2026-07-17 修正】未宣言だった出力配列を明示宣言(従来はReferenceErrorで生成不可だった)
  rows01.forEach(function(r){
    if (!r.name || !r.key) return;                                       // 顧客名 + AF
    if (isFixedTestCustomer_(r.name, r.key, r.BC, r.note)) return;        // 固定テスト顧客除外(共通判定: BC/AF-ID/名前/取込メモ)
    if (r.pres) return;                                                  // CO(社長対応)=TRUE 除外
    // 【2026-07-18 重複候補の明示除外(恒久)】重複・非代表・重複候補・重複除外Q を初回架電キャンペーンから確実に外す。
    //   ・代表フラグが「代表」以外(=重複/非代表)は除外。空欄(=重複グループでない単独顧客)は維持する。
    if (r.AX && r.AX !== '代表') return;                                  // 代表フラグが代表以外(重複/非代表)
    if (String(r.AX == null ? '' : r.AX).indexOf('重複') >= 0) return;   // AXに重複判定(重複/重複候補 等)あり
    if (r.T === '重複候補') return;                                      // T状態=重複候補
    if (/^【重複除外】/.test(r.Q)) return;                              // Q次回予定が「【重複除外】」で始まる
    if (r.T === '完了' || r.T === '対象外' || r.T === '長期追客中') return; // T≠完了(対象外/長期追客中も除外)
    if (NIGHT2_STOP_N.indexOf(r.N) >= 0) return;                         // 停止系ステータス
    if (r.N === '見送り' || r.N === '他社進行中') return;                // 見送り/他社進行中 除外
    if (r.N === '電話番号誤り' || r.J === '番号誤り') return;            // 番号誤りは架電不可(メール追客側)
    if (r.J === '着信拒否') return;                                      // 【2026-07-17】着信拒否は架電禁止(メール系で扱う)
    if (r.phoneTarget === '対象外') return;                             // 【2026-07-17】電話追客対象外(小島和也等)は初回架電キャンペーンに出さない
    if (r.K !== '未通電') return;                                        // K=未通電 のみ
    if (r.phone === '' || r.phone === '0') return;                       // 電話番号あり(なしはSMSメール処理リストで扱う)
    var days = n2Days_(today, r.recv);                                   // 受付から30日以上(受付日基準)
    if (days == null || days < 30) return;
    // P次回対応日: 空欄 or 当日以下は対象。未来日は除外(長期追客もPが到来していれば対象)。
    if (r.P){ var pf = new Date(r.P.getFullYear(), r.P.getMonth(), r.P.getDate()).getTime(); if (pf > t0) return; }
    var e = log06.byKey[r.key] || { count: 0, last: null, lastAct: '', noans: 0, mail: 0 };
    var act = (e.count === 0) ? '初回架電(午前推奨)' : '再架電→不通ならメール';
    var talk = /相続/.test(r.reason) ? '相続物件の件でお電話しました。ご状況いかがでしょうか' :
               /住み替え/.test(r.reason) ? '住み替えに伴う査定の件でお電話しました' : '査定のお申込みの件でご連絡しました';
    var note = (e.noans >= 2 ? '複数回不通→SMS優先' : '反応なければ長期追客候補へ');
    cand.push({ rs: (r.recv ? r.recv.getTime() : Infinity),
      row: [0, r.row, r.name, n2PhoneStr_(r.phone), r.addr, r.media, r.staff, r.recvS, days, r.J, r.K, r.N, r.OS, r.PS, r.Q.slice(0, 20), r.T, e.count, e.last ? (n2Fd_(e.last) + ' ' + e.lastAct) : '(なし)', act, talk, note] });
  });
  cand.sort(function(a, b){ return a.rs - b.rs; });                      // 受付日が古い順
  var totalMatched = cand.length;
  cand.slice(0, CAP).forEach(function(c, i){ c.row[0] = i + 1; target.push(c.row); });   // 上限20件

  var sh = n2ResetSheet_(ss, '02_初回架電キャンペーン');
  sh.getRange(1, 1, 1, 3).setValues([['初回架電キャンペーン(受付30日超・K未通電・P到来の集中架電リスト)', '更新: ' + stamp, '表示' + target.length + '件（上限' + CAP + '／重複・電話なし・停止・テスト除外。該当' + totalMatched + '件）']]).setFontWeight('bold');
  sh.getRange(2, 1, 1, 21).setValues([['優先', '01行', '顧客名', '電話', '住所', '媒体', '担当者', '受付日', '放置日数', 'J通電', 'K分類', 'N現在ST', 'O最終対応', 'P次回', 'Q次回予定', 'T状態', '06件数', '06最終ログ', '推奨アクション', '架電トーク', '注意点']]).setFontWeight('bold');
  if (target.length){
    sh.getRange(3, 4, target.length, 1).setNumberFormat('@');   // 電話列: 先に文字列書式(0保持)
    sh.getRange(3, 1, target.length, 21).setValues(target);
  }
  try { sh.setFrozenRows(2); sh.setColumnWidth(3, 110); sh.setColumnWidth(4, 130); sh.setColumnWidth(19, 200); sh.setColumnWidth(20, 300); } catch (e) {}
  return target.length;
}

/* ---------- E: 今日の営業指示生成(電話'@'+区分色分け・営業列を左に集約) ---------- */
var N2_CLS_COLORS = { '最優先架電': '#fde3e3', '初回架電キャンペーン': '#fff3cc', '再架電': '#ddebf7', 'SMS/メール': '#e2f0e5', '査定書フォロー': '#ead1dc', '訪問査定フォロー': '#d9d2e9', '長期追客再浮上': '#efe6f7', '要判断': '#eeeeee' };
// 【2026-07-06 Qメール判定】Qにメール/SMS予定の文言があれば「SMS/メール」分類を優先する
//   (専用分類=査定書送付済み・売却相談・訪問査定・査定書作成中・長期追客 の確定後に適用)
var N2_MAILQ_RE = /【メール】|【電話＋メール】|SMS|追客メール|メール送信|メール後フォロー|査定書到着確認|査定書送付(?!済み)|P(?:10|[12378])(?![0-9])|メール/;
/* 【2026-07-19 追加】01のAA注意点に入っている【イエウール運営】ブロックを、
 *   02_今日の営業指示の「注意点」列へそのまま出す。さらに「電話可:」に時間指定がある場合、
 *   実行時点(朝リフレッシュ時)が時間外なら「現在は架電時間外」を先頭に付ける。
 *   ・揮発性数式(NOW())は使わない（onEditの再計算コストを増やさないため）。
 *   ・解析できない表記は何も足さない（推測しない）。
 */
function n2IeulWindows_(txt){
  var s = String(txt || '').replace(/[〜～－―ー]/g, '〜');
  var w = [];
  var re = /(\d{1,2})\s*時\s*〜\s*(\d{1,2})\s*時/g, m;
  while ((m = re.exec(s))) w.push([Number(m[1]), Number(m[2])]);
  var a = s.match(/(\d{1,2})\s*時\s*(以降|以後|過ぎ)/); if (a) w.push([Number(a[1]), 24]);
  var b = s.match(/(\d{1,2})\s*時\s*(まで|以前)/);      if (b) w.push([0, Number(b[1])]);
  if (/午前/.test(s)) w.push([9, 12]);
  if (/午後/.test(s)) w.push([12, 17]);
  if (/夕方/.test(s)) w.push([17, 19]);
  if (/夜間/.test(s)) w.push([19, 21]);
  return w;
}
function n2IeulNote_(caution, now){
  var c = String(caution || '');
  var m = c.match(/【イエウール運営】([^\n]*)/);
  if (!m) return '';
  var body = String(m[1] || '').trim();
  if (!body) return '';
  var jm = body.match(/電話可:([^\/]*)/);
  if (jm){
    var win = n2IeulWindows_(jm[1]);
    if (win.length){
      var h = now.getHours(), inWin = false;
      for (var i = 0; i < win.length; i++){ if (h >= win[i][0] && h < win[i][1]) { inWin = true; break; } }
      if (!inWin) body = '⏰現在は架電時間外 / ' + body;
    }
  }
  return '【イエウール運営】' + body;
}

function n2BuildInstructions_(ss, rows01, log06, todaySet, today, stamp){
  var CLS = { 1: '最優先架電', 2: '初回架電キャンペーン', 3: '再架電', 4: 'SMS/メール', 5: '査定書フォロー', 6: '訪問査定フォロー', 7: '長期追客再浮上', 8: '要判断' };
  var nowTs = new Date();   // 【2026-07-19】架電時間外判定に使用（生成時刻）
  var items = [];
  rows01.forEach(function(r){
    if (!r.key || !todaySet[r.key]) return;
    if (isFixedTestCustomer_(r.name, r.key, r.BC, r.note)) return;        // 固定テスト顧客除外(共通判定)
    var e = log06.byKey[r.key] || { count: 0, last: null, lastAct: '', noans: 0, assess: 0 };
    var days = n2Days_(today, r.O || r.recv);
    var cls = 8, means = '電話', todo = r.Q || '状況確認';
    // 【2026-07-20 Phase1一本化】連絡手段ガードを正本エンジンから取得（着信拒否/メール希望/番号誤りを統一）。
    var guard = contactGuardForRow_(r);
    // 【2026-07-17 着信拒否(改訂)】J=着信拒否は「架電禁止・SMSも禁止」。メールアドレスがある場合のみメール対応、
    //   メールアドレスが無い場合は要判断(cls=8)。SMS/メール一括区分には載せない(SMS送信を誘発しないため)。
    var isHangup = guard.hangup;
    // 【2026-07-20 Phase2 正本ルール】着信拒否=架電不可・SMS原則可能・メール可能（SMS拒否時のみメール、両不可なら要判断）
    if (isHangup){
      if (guard.smsAllowed){ cls = 4; means = 'SMS/メール'; todo = '着信拒否：架電しない。SMS/メールで対応（' + (r.Q || '状況確認') + '）'; }
      else if (r.email){ cls = 4; means = 'メール'; todo = '着信拒否・SMS不可：メールで対応（' + (r.Q || '状況確認') + '）'; }
      else { cls = 8; means = '要判断'; todo = '着信拒否かつSMS/メール不可→対応方針を要判断（架電しない）'; }
    }
    // 【2026-07-20 Phase1一本化】メール希望(J/K/N=メール希望)は架電しない。旧版はN=メール希望が
    //   どの分岐にも当たらず cls=8/電話 になっていた不具合を是正。メール有=メールのみ、無=要判断。
    else if (guard.mailWish){
      if (r.email){ cls = 4; means = 'メールのみ'; todo = 'メール希望：架電しない。メールで対応（' + (r.Q || '状況確認') + '）'; }
      else { cls = 8; means = '要判断'; todo = 'メール希望かつメール無し→対応方針を要判断（架電しない）'; }
    }
    // 【2026-07-20 Phase2 データ品質】N=査定書送付/投函済みだが06ログに送付記録なし → ルート未確定・自動追客せず履歴確認
    else if (/^(査定書送付済み|査定書投函済み)$/.test(r.N) && !(e && e.assess > 0)){ cls = 8; means = '確認'; todo = '査定書送付履歴を確認（N=送付済みだが06ログに記録なし・自動メール候補は出さない）'; }
    else if (/査定書送付済み|査定書投函済み|売却相談/.test(r.N)){ cls = 1; means = '電話'; todo = '査定書の到着確認・次アクションの合意'; }
    else if (r.N === '訪問査定予定'){ cls = 6; means = '電話'; todo = '訪問日程の確認・前日リマインド'; }
    else if (/査定書作成中|机上査定希望/.test(r.N)){ cls = 5; means = '作業+電話'; todo = '査定書作成→送付→送付連絡'; }
    else if (r.N === '長期追客'){ cls = 7; means = 'メール→電話'; todo = '状況確認(再浮上)'; }
    else if (r.J === '番号誤り' || r.N === '電話番号誤り'){ cls = 4; means = 'メール'; todo = '番号誤り→メールで正しい連絡先を確認'; }
    else if (N2_MAILQ_RE.test(r.Q)){ cls = 4; means = /電話/.test(r.Q) ? '電話+メール' : 'SMS/メール'; todo = r.Q; }
    else if (r.N === '未対応' && days != null && days >= 30 && e.count <= 3){ cls = 2; means = '電話(午前)'; todo = '初回架電'; }
    else if (r.N === '架電・不通'){ cls = (e.noans >= 2) ? 4 : 3; means = (e.noans >= 2) ? 'SMS/メール' : '電話'; todo = (e.noans >= 2) ? 'SMS送信+メール追客' : '再架電'; }
    else if (r.N === '未対応'){ cls = 1; means = '電話'; todo = '初回架電(新規反響・最優先)'; }
    else if (r.N === 'メール送信済み'){ cls = 3; means = '電話'; todo = 'メール後フォロー架電'; }
    // 【2026-07-09】電話なし(空欄/"0")は架電系区分(1〜3)に載せず「SMS/メール」へ振る(メール優先を明示)
    //   ※着信拒否は上で確定済み(メールのみ/要判断)のため、電話なし振替の対象外にする(メール無しなのに"メール"化しない)。
    var phoneNg = (r.phone === '' || r.phone === '0');
    if (!isHangup && phoneNg && (cls === 1 || cls === 2 || cls === 3)){ cls = 4; means = 'メール'; todo = todo + '(電話不可→メールで実施)'; }
    else if (!isHangup && phoneNg){ means = 'メール'; }
    var note = isHangup ? '着信拒否：架電・SMS禁止' : (phoneNg ? '⚠電話なし→メール優先' : (r.pres ? '社長対応' : ''));
    // 【2026-07-19】イエウール運営の条件（連絡制限/電話可能時間/番号誤り 等）を注意点へ併記
    var ieulNote = n2IeulNote_(r.caution, nowTs);
    if (ieulNote) note = note ? (note + ' ／ ' + ieulNote) : ieulNote;
    items.push({ cls: cls, days: days == null ? 0 : days, row: [null, CLS[cls], r.name, n2PhoneStr_(r.phone), todo, means, r.N, r.J, r.PS, r.staff, note, r.addr, r.media, r.OS, days == null ? '' : days, e.last ? (n2Fd_(e.last) + ' ' + e.lastAct) : '(なし)', r.key] });
  });
  items.sort(function(a, b){ return (a.cls - b.cls) || (b.days - a.days); });
  var outRows = items.map(function(it, i){ it.row[0] = i + 1; return it.row; });
  var counts = {};
  items.forEach(function(it){ counts[CLS[it.cls]] = (counts[CLS[it.cls]] || 0) + 1; });
  var countsStr = Object.keys(counts).map(function(k){ return k + ':' + counts[k]; }).join(' / ');
  var sh = n2ResetSheet_(ss, '02_今日の営業指示');
  sh.getRange(1, 1, 1, 3).setValues([['今日の営業指示(朝礼用・上から順に対応。更新=refreshTodaySalesInstructions_20260706)', '更新: ' + stamp, '対象' + items.length + '件']]).setFontWeight('bold');
  sh.getRange(2, 1, 1, 2).setValues([['区分内訳', countsStr]]);
  sh.getRange(3, 1, 1, 17).setValues([['優先', '指示区分', '顧客名', '電話', '今日やること', '推奨手段', '現在ST', '通電', '次回対応日', '担当者', '注意点', '住所', '媒体', '最終対応日', '放置日数', '06最終ログ', '03で選ぶ顧客キー']]).setFontWeight('bold');
  if (outRows.length){
    sh.getRange(4, 4, outRows.length, 1).setNumberFormat('@');   // 電話列: 先に文字列書式(0保持)
    sh.getRange(4, 1, outRows.length, 17).setValues(outRows);
    var bgs = outRows.map(function(r0){ var c = N2_CLS_COLORS[r0[1]] || '#ffffff'; var a = []; for (var i = 0; i < 17; i++) a.push(c); return a; });
    sh.getRange(4, 1, outRows.length, 17).setBackgrounds(bgs);
  }
  try {
    sh.setFrozenRows(3);
    sh.setColumnWidth(2, 150); sh.setColumnWidth(3, 110); sh.setColumnWidth(4, 130); sh.setColumnWidth(5, 260); sh.setColumnWidth(11, 180); sh.setColumnWidth(12, 200); sh.setColumnWidth(17, 60);
    sh.getRange(4, 5, Math.max(outRows.length, 1), 1).setWrap(true);
  } catch (e) {}
  return { total: items.length, countsStr: countsStr, counts: counts };
}

/* ---------- メインランナー ---------- */
function runNightOpsNext_20260706(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var stamp = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var logName = '99_夜間整備2結果_' + stamp;
  if (ss.getSheetByName(logName)) throw new Error('[中止] 同名ログが既に存在: ' + logName);
  var out = ss.insertSheet(logName);
  var lr = 1;
  var logW = function(a){ var w = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < w) c.push(''); return c; }); out.getRange(lr, 1, nn.length, w).setValues(nn); lr += nn.length; };
  logW([['夜間整備2(A〜H) 結果', '生成: ' + stamp]]);

  var rows01 = n2Read01_(ss);
  var log06 = n2Read06_(ss);
  var listKeys = function(name){ var sh = ss.getSheetByName(name); var s = {}; if (!sh || sh.getLastRow() < 2) return s; sh.getRange(2, 2, sh.getLastRow() - 1, 1).getDisplayValues().forEach(function(r){ var k = String(r[0] || '').trim(); if (k) s[k] = true; }); return s; };
  var todaySet = listKeys(SHEET_TODAY);

  // ---- A: 03履歴の並び順を実データで裏取り(読み取りのみ) ----
  (function(){
    var sh3 = ss.getSheetByName(SHEET_ACTION);
    var start = findHistoryStartRow_(sh3);
    var hist = sh3.getRange(start, 1, 10, 1).getValues().map(function(r){ var d = toDateTime_(r[0]); return d ? d.getTime() : null; }).filter(function(x){ return x != null; });
    var desc = true;
    for (var i = 1; i < hist.length; i++){ if (hist[i - 1] < hist[i]){ desc = false; break; } }
    logW([['A:03履歴新着順', 'コード上refreshRecentHistory_は日時降順で実装済み。現在の表示' + hist.length + '件も' + (desc ? '降順を確認' : '⚠昇順あり') + '(改修不要・06原本/B5/Z/AA不触)', desc ? 'OK' : '要確認']]);
  })();

  // ---- C: DocumentLockの取得テスト(本番データは書かない) ----
  (function(){
    var lk = LockService.getDocumentLock();
    var ok = false;
    try { lk.waitLock(5000); ok = true; } catch (e) {}
    if (ok){ Utilities.sleep(200); lk.releaseLock(); }
    logW([['C:DocumentLockテスト', 'applyAction_と手動ソートに同一DocumentLockを導入(コード.jsパッチ済み)。取得/解放テスト=' + (ok ? '成功' : '失敗'), ok ? 'OK' : 'NG']]);
    if (!ok) throw new Error('[停止] DocumentLock取得テストに失敗');
  })();

  // ---- B: 02_初回架電キャンペーン ----
  var bCount = n2BuildCampaign_(ss, rows01, log06, today, stamp);
  logW([['B:初回架電キャンペーン', '02_初回架電キャンペーン 作成: 対象' + bCount + '件(B群13件想定・電話は文字列書式で0保持)。長期追客移行済み/保護対象/重複は除外', (bCount >= 10 && bCount <= 20) ? 'OK' : '要確認(想定13件±)']]);

  // ---- D: 重複代表ヘルスチェック ----
  (function(){
    var issues = [];
    var groups = {};
    rows01.forEach(function(r){
      if (r.AX === '代表' || r.AX === '重複'){
        var g = r.gid || r.AY || ('(単独)' + r.row);
        (groups[g] = groups[g] || []).push(r);
        if (!r.AY && !r.gid) issues.push(['9:AY/GID空欄なのにAXあり', g, r.row, r]);
      }
      if (r.AX === '代表' && r.BC === '非表示候補') issues.push(['1:代表なのに非表示候補', r.gid, r.row, r]);
      if (r.AX === '重複' && r.BC === '表示対象') issues.push(['2:重複なのに表示対象', r.gid, r.row, r]);
      if ((r.AX === '代表' || r.AX === '重複') && r.BC !== '表示対象' && r.BC !== '非表示候補' && r.BC !== '要確認' && r.BC !== '') issues.push(['10:BC異常値(' + r.BC + ')', r.gid, r.row, r]);
    });
    var alive = function(m){
      if (m.T === '対象外' || m.T === '完了') return false;
      if (NIGHT2_STOP_N.indexOf(m.N) >= 0) return false;
      return !!(m.name && (m.phone || m.addr));
    };
    Object.keys(groups).forEach(function(g){
      var mem = groups[g];
      if (mem.length < 2) return;
      var reps = mem.filter(function(m){ return m.AX === '代表'; });
      var shown = mem.filter(function(m){ return m.BC === '表示対象'; });
      if (reps.length > 1) mem.forEach(function(m){ if (m.AX === '代表') issues.push(['3:代表が複数', g, m.row, m]); });
      if (shown.length > 1) shown.forEach(function(m){ issues.push(['4:表示対象が複数', g, m.row, m]); });
      var liveMem = mem.filter(alive);
      if (shown.length === 0 && liveMem.length > 0) issues.push(['5:表示0だが生存行あり', g, liveMem[0].row, liveMem[0]]);
      if (reps.length === 1){
        var rep = reps[0];
        if (rep.T === '対象外' || rep.T === '完了') issues.push(['6:代表がT=' + rep.T, g, rep.row, rep]);
        if (NIGHT2_STOP_N.indexOf(rep.N) >= 0) issues.push(['7:代表がN停止系(' + rep.N + ')', g, rep.row, rep]);
        var deadRep = (rep.T === '対象外' || rep.T === '完了' || NIGHT2_STOP_N.indexOf(rep.N) >= 0 || rep.BC === '非表示候補');
        var liveCands = mem.filter(function(m){ return m.AX === '重複' && alive(m) && (m.P || ['対応待ち', '次回対応待ち', '期限超過', '予定', '長期追客中'].indexOf(m.T) >= 0); });
        if (deadRep && liveCands.length) issues.push(['8:代表死亡・生存候補あり', g, rep.row, rep]);
      }
    });
    var sh = n2ResetSheet_(ss, '99_重複代表ヘルスチェック_' + stamp);
    sh.getRange(1, 1, 1, 3).setValues([['重複代表ヘルスチェック(読み取り専用・補修なし)', '生成: ' + stamp, '異常' + issues.length + '件']]).setFontWeight('bold');
    sh.getRange(2, 1, 1, 15).setValues([['異常種別', 'グループ', '行', '顧客名', '電話', '住所', 'AX', 'AY(末尾)', 'BC', 'N', 'P', 'Q', 'T', '推奨対応', '自動補修可否']]).setFontWeight('bold');
    if (issues.length){
      var outRows = issues.map(function(x){
        var r = x[3];
        var rec = x[0].indexOf('8:') === 0 ? '代表再選定ヘルパーの適用(要承認)' : x[0].indexOf('1:') === 0 ? 'BCを表示対象へ(生存なら)' : x[0].indexOf('2:') === 0 ? 'BCを非表示候補へ' : '手動確認';
        var auto = (x[0].indexOf('2:') === 0 || x[0].indexOf('8:') === 0) ? '自動可(要承認)' : '手動判断';
        return [x[0], x[1], x[2], r.name, r.phone, r.addr.slice(0, 16), r.AX, r.AY.slice(-14), r.BC, r.N, r.PS, r.Q.slice(0, 14), r.T, rec, auto];
      });
      sh.getRange(3, 1, outRows.length, 15).setValues(outRows);
    } else {
      sh.getRange(3, 1).setValue('(異常なし: 全重複グループの代表・表示状態は健全)');
    }
    logW([['D:重複代表ヘルスチェック', '異常' + issues.length + '件 → 99_重複代表ヘルスチェック_' + stamp + '(G59補修後の残存異常の有無を確認)', issues.length === 0 ? 'OK(異常なし)' : '要確認(' + issues.length + '件)']]);
  })();

  // ---- E: 02_今日の営業指示 ----
  var eRes = n2BuildInstructions_(ss, rows01, log06, todaySet, today, stamp);
  logW([['E:今日の営業指示', '02_今日の営業指示 作成: ' + eRes.total + '件(' + eRes.countsStr + ')・電話は文字列書式で0保持・区分色分けつき', eRes.total > 0 ? 'OK' : '要確認(0件)']]);

  // ---- F: 長期追客再浮上ルール設計プレビュー(読み取りのみ) ----
  (function(){
    var lt = rows01.filter(function(r){ return r.N === '長期追客' && r.T !== '対象外' && r.T !== '完了'; });
    var p85 = lt.filter(function(r){ return r.PS === '2026/08/05'; });
    var qSeiri = lt.filter(function(r){ return r.Q === '長期未対応整理・状況確認'; });
    var sh = n2ResetSheet_(ss, '99_長期追客再浮上設計_' + stamp);
    var rowsF = [
      ['長期追客 再浮上ルール設計(読み取り専用・実装は別承認)', '生成: ' + stamp],
      [''],
      ['― 現状 ―'],
      ['長期追客中の件数', lt.length],
      ['P=2026/08/05に集中', p85.length + '件(今回のA群整理分。8/5に一斉再浮上する)'],
      ['Q=長期未対応整理・状況確認', qSeiri.length + '件'],
      [''],
      ['― 設計案(新列なし・Q文言で段階管理) ―'],
      ['1回目(30日後)', 'Q=長期追客1回目・状況確認 / 手段=SMS/メール中心 / 反応なければ2回目へ(P=+30日)'],
      ['2回目(60日後)', 'Q=長期追客2回目・再架電 / 手段=架電1回 / 反応なければ3回目へ(P=+30日)'],
      ['3回目(90日後)', 'Q=長期追客3回目・最終確認 / 反応なしなら追客停止候補として手動判断へ'],
      ['半年(180日後)', 'Q=長期追客・相場変動案内 / 売却意向の再確認'],
      ['段階判定', 'Qの先頭文字列(長期追客N回目)で判定できるため新列不要。03のアクション「長期追客へ移行」を挟むとQが状況確認に戻る点に注意'],
      [''],
      ['― 新列案(参考・より堅い) ―'],
      ['「長期追客段階」列をAL以降に追加(1/2/3/半年)', 'バッチが段階+1しながらP/Qを更新。KPI集計にも使える。ただし列追加が必要(要承認)'],
      [''],
      ['― 8/5一斉再浮上の緩和案(要承認・P変更を伴う) ―'],
      ['案: ' + p85.length + '件のPを8/5〜8/9の平日5日へ週割り分散(1日あたり約' + Math.ceil(p85.length / 5) + '件)', '02本日への一斉流入を防ぐ。実行は別承認(P変更のため)'],
      [''],
      ['― リスク ―'],
      ['Q文言方式: 03でアクションを記録するとQが上書きされ段階情報が消える(実害小・次回バッチが1回目から再開するだけ)'],
      ['新列方式: 列追加+各バッチ改修が必要。ソート(値列移動)とも整合確認要'],
      [''],
      ['― 次回実行案 ―'],
      ['①8/5分散(P変更・要承認) ②再浮上バッチ(長期追客中でP≦今日の行のQ/Pを段階更新する月次関数)の実装(要承認)']
    ];
    rowsF.forEach(function(r0, i){ sh.getRange(i + 1, 1, 1, Math.max(r0.length, 1)).setValues([r0.length ? r0 : ['']]); });
    logW([['F:長期追客再浮上設計', '長期追客' + lt.length + '件(8/5集中' + p85.length + '件)。設計と分散案を99_長期追客再浮上設計_' + stamp + 'に出力(実装・P変更は別承認)', 'OK(設計のみ)']]);
  })();

  // ---- G: 11_担当者別行動量 ----
  (function(){
    var sh11 = ss.getSheetByName('11_KPIダッシュボード');
    var start = sh11 ? toDateTime_(sh11.getRange('B2').getValue()) : null;
    var end = sh11 ? toDateTime_(sh11.getRange('C2').getValue()) : null;
    if (!start) start = new Date(2026, 5, 1);
    if (!end) end = today;
    var endX = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59);
    // 【2026-07-17 確定仕様】担当者名を正準化(安見の重複行を解消)・システム/テスト/サンプルを除外・空欄は未設定。
    var keyToStaff01 = {}, testKeys = {};
    rows01.forEach(function(r0){ if (r0.key){ keyToStaff01[r0.key] = r0.staff; if (isFixedTestCustomer_(r0.name, r0.key, r0.BC, r0.note)) testKeys[r0.key] = true; } });   // 固定テスト顧客(共通判定)
    var EXCLUDE_STAFF_RE = /システム補修|システム復旧|サンプル|テスト/;
    var agg = {};
    log06.rows.forEach(function(r){
      if (!r.t || r.t < start || r.t > endX) return;
      if (EXCLUDE_STAFF_RE.test(r.staff)) return;                     // システム補修/復旧/サンプル/テストの操作行を除外
      if (r.key && testKeys[r.key]) return;                           // 固定テスト/サンプル顧客への操作を除外
      var s = n2CanonStaff_(r.staff, keyToStaff01[r.key]);            // 正準名へ寄せる(安見◯◯→安見・メール→名・空→未設定)
      var a = (agg[s] = agg[s] || { call: 0, conn: 0, noans: 0, sms: 0, mail: 0, satei: 0, homon: 0, longt: 0, fin: 0, total: 0, last: null });
      a.total++;
      // メモ列の「実施: 電話/SMS/メール」表記(2026-07-06実施アクション欄)も集計対象に含める
      var pf = (r.memo && r.memo.indexOf('実施:') === 0) ? r.memo.split(' / ')[0] : '';
      var txt = r.act + ' ' + pf;
      if (/架電|実施:.*電話/.test(txt)) a.call++;
      if (r.act === '架電・通電') a.conn++;
      if (r.act === '架電・不通') a.noans++;
      if (/SMS/.test(txt)) a.sms++;
      if (/メール送信|実施:.*メール/.test(txt)) a.mail++;
      if (isAssessmentActuallySentAction_(r.act)) a.satei++;   // 【Phase2】部分一致(txt)→正本判定(実施アクション)
      if (/訪問査定/.test(r.act)) a.homon++;
      if (/長期追客/.test(r.act)) a.longt++;
      if (/対応終了|連絡不要/.test(r.act)) a.fin++;
      if (!a.last || r.t > a.last) a.last = r.t;
    });
    var daysSpan = Math.max(1, Math.round((endX.getTime() - start.getTime()) / 86400000));
    var sh = n2ResetSheet_(ss, '11_担当者別行動量');
    sh.getRange(1, 1, 1, 3).setValues([['担当者別行動量(06ログ集計・更新=refreshStaffActivityReport_20260706)', '期間: ' + n2Fd_(start) + '〜' + n2Fd_(end), '更新: ' + stamp]]).setFontWeight('bold');
    sh.getRange(2, 1, 1, 13).setValues([['担当者', '総対応数', '架電数', '通電数', '不通数', 'SMS数', 'メール数', '査定書送付', '訪問査定化', '長期追客移行', '対応終了', '1日平均', '最終対応日時']]).setFontWeight('bold');
    var names = Object.keys(agg).sort(function(a, b){ return agg[b].total - agg[a].total; });
    var outG = names.map(function(s){ var a = agg[s]; return [s, a.total, a.call, a.conn, a.noans, a.sms, a.mail, a.satei, a.homon, a.longt, a.fin, Math.round(a.total / daysSpan * 10) / 10, a.last ? Utilities.formatDate(a.last, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm') : '']; });
    if (outG.length) sh.getRange(3, 1, outG.length, 13).setValues(outG);
    var hasEmail = names.some(function(s){ return s.indexOf('@') >= 0; });
    logW([['G:担当者別行動量', '11_担当者別行動量 作成: 担当者' + names.length + '名(' + names.slice(0, 4).join('/') + ') 期間' + n2Fd_(start) + '〜' + n2Fd_(end) + (hasEmail ? ' ⚠メール表記の担当者が残存' : ' メール表記なし'), hasEmail ? '要確認' : 'OK']]);
  })();

  // ---- H: 99_バックアップ索引 ----
  (function(){
    var sheets = ss.getSheets();
    var idx = [];
    sheets.forEach(function(s){
      var name = s.getName();
      if (name === '99_バックアップ索引') return;
      var kind = /バックアップ|原本/.test(name) ? 'バックアップ' : /結果/.test(name) ? '結果ログ' : /プレビュー/.test(name) ? 'プレビュー' : /診断|チェック|ダンプ|検証|設計/.test(name) ? '診断' : /一時/.test(name) ? '一時' : /^(0\d|1[012])_|^シート1$|^旧_/.test(name) ? '本番/運用' : '不明';
      var target = (name.match(/(00|01|02本日|02翌日|02|03|06|07|09|11|12)/) || ['', ''])[1] || '';
      var dm = name.match(/(2026\d{4})[_]?(\d{4,6})?/);
      var dateS = dm ? (dm[1].slice(0, 4) + '/' + dm[1].slice(4, 6) + '/' + dm[1].slice(6, 8) + (dm[2] ? ' ' + dm[2].slice(0, 2) + ':' + dm[2].slice(2, 4) : '')) : '';
      var recent = dm ? (dm[1] >= '20260704') : false;
      var imp = '低', del = '将来削除候補', why = '古い一時/使い捨て';
      if (kind === 'バックアップ' && recent){ imp = '高'; del = '削除禁止'; why = '直近の本番補修前バックアップ(復元に必要)'; }
      else if (kind === 'バックアップ'){ imp = '中'; del = '要確認'; why = '直近以外のバックアップ(1〜2週間は保持推奨)'; }
      else if (kind === '結果ログ' && recent){ imp = '高'; del = '削除禁止'; why = '今回フェーズの結果ログ(変更前値=ロールバック台帳)'; }
      else if (kind === '結果ログ' || kind === 'プレビュー' || kind === '診断'){ imp = '中'; del = '要確認'; why = '検証・監査の参照用'; }
      else if (kind === '本番/運用'){ imp = '高'; del = '削除禁止'; why = '本番/運用シート'; }
      if (/^99_/.test(name) === false && kind !== '本番/運用'){ imp = '中'; del = '要確認'; why = '旧版/試作(03旧版・旧_対応アクション等)'; }
      idx.push([name, s.isSheetHidden() ? '非表示' : '表示', kind, target, dateS, imp, del, why]);
    });
    var sh = n2ResetSheet_(ss, '99_バックアップ索引');
    sh.getRange(1, 1, 1, 3).setValues([['バックアップ・シート索引(削除・非表示変更はしていません)', '生成: ' + stamp, '全' + idx.length + '枚']]).setFontWeight('bold');
    sh.getRange(2, 1, 1, 8).setValues([['シート名', '表示状態', '種別', '対象', '作成日時(推定)', '重要度', '削除可否', '理由']]).setFontWeight('bold');
    sh.getRange(3, 1, idx.length, 8).setValues(idx);
    try { sh.setFrozenRows(2); } catch (e) {}
    logW([['H:バックアップ索引', '99_バックアップ索引 作成: 全' + idx.length + '枚を種別/重要度/削除可否つきで索引化(削除・非表示変更なし)', 'OK']]);
  })();

  logW([['総合', 'A裏取り/Cロックテスト/B・D・E・F・G・H作成。01/02本日翌日/03/06原本/07/11KPI/12の既存値は不変更']]);
  ss.toast('夜間整備2(A〜H)完了。ログ=' + logName, '夜間整備2', 8);
  return logName;
}

/** 毎朝用: 今日の営業指示+初回架電キャンペーンだけを再生成(99シートは増やさない) */
function refreshTodaySalesInstructions_20260706(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var stamp = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var rows01 = n2Read01_(ss);
  var log06 = n2Read06_(ss);
  var todaySet = {};
  var shT = ss.getSheetByName(SHEET_TODAY);
  if (shT && shT.getLastRow() >= 2){ shT.getRange(2, 2, shT.getLastRow() - 1, 1).getDisplayValues().forEach(function(r){ var k = String(r[0] || '').trim(); if (k) todaySet[k] = true; }); }
  var b = n2BuildCampaign_(ss, rows01, log06, today, stamp);
  var e = n2BuildInstructions_(ss, rows01, log06, todaySet, today, stamp);
  ss.toast('営業指示' + e.total + '件(' + e.countsStr + ') / 初回架電' + b + '件を更新', '朝の更新', 8);
  return { campaign: b, instructions: e.total };
}

/** G: 担当者別行動量だけを更新したい場合(現状は統合ランナーで再生成) */
function refreshStaffActivityReport_20260706(){ return runNightOpsNext_20260706(); }
