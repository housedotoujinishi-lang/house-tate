/* ============================================================
 * dup_rep_fix_preview.js — 重複代表補修 V2.2 プレビュー診断（2026-07-04 新設・読み取り専用）
 *
 * 【目的】重複グループの「代表が死に・非代表が生きている」逆転や「顧客ごと02から消失」を
 *         人間が確認できる一覧にする。判定と修正案の提示のみで、実データは一切変更しない。
 *
 * 【公開関数はこのファイルで1つだけ】previewDuplicateRepresentativeFixV22_20260704
 *   - 01_顧客ステータス管理 / 02_本日対応リスト / 02_翌日対応リスト を【読み取りのみ】
 *   - 出力は新規プレビューシート『99_重複代表補修プレビュー_日時』のみ（同名があればthrow）
 *   - 01/02/03/06/11には絶対に書き込まない。代表フラグ・P/Q/S/Tの書き換えはしない。
 *   - 自動適用はしない（適用ランナーは別ファイル・別承認）。
 *
 * 【リスク分類】
 *   OK: 現代表が生きており修正不要
 *   A : 生きた候補が1行だけ → AX/AY/BCの代表入替のみで直せる見込み
 *   B : 生きた候補が複数 → どれを代表にするか人間確認が必要
 *   C : 生きた候補がゼロで復元材料もない → 代表入替では直せない（運用判断）
 *   D : キー・氏名等が欠けていて自動判定不可 → 人間確認が必要
 *   E : 生きた候補はないが、退避列(重複除外前P〜T)か【重複除外】マーカーから
 *       P/Q/S/T復元で救える可能性 → 復元は危険なため候補表示のみ（今回は対象外）
 * ========================================================== */

/** 停止系ステータス（02抽出改善V2と同じ6種） */
var DUP_PREV_STOP_STATUSES = ['連絡不要', '対応終了', '売却済み', '媒介取得済み', 'キャンセル', '追客停止'];
/** 生きているとみなす対応状態T */
var DUP_PREV_LIVE_T = ['対応待ち', '次回対応待ち', '期限超過', '予定', '長期追客中'];

/** ヘッダー名で01の列番号を解決（見つからなければ0）。読み取り専用。 */
function dupPrevHeaderCol_(headers, name){
  var i = headers.indexOf(name);
  return i < 0 ? 0 : i + 1;
}

/** 行が「死んでいる」（02に出すべきでない/追客停止状態）か。 */
function dupPrevIsDead_(m){
  if (m.T === '対象外' || m.T === '完了') return true;
  if (DUP_PREV_STOP_STATUSES.indexOf(m.N) >= 0) return true;
  if (m.J === '連絡不要') return true;
  if (/^【除外】|^【重複除外】/.test(m.Q)) return true;
  if (m.P === '' && m.T === '重複候補') return true;   // 重複除外でPを消された行
  return false;
}

/** 行が「生きた予定を持つ」か（死んでいないことが前提）。 */
function dupPrevIsLive_(m){
  if (dupPrevIsDead_(m)) return false;
  return (m.P !== '') || (DUP_PREV_LIVE_T.indexOf(m.T) >= 0);
}

/** 現在の02数式と同じ表示予測（P到来 or 7日アラート。翌日はP=明日のみ）。deadは代表なら出うる点に注意し、ここでは「数式がその行を出すか」を機械的に判定する。 */
function dupPrevWouldShow_(m, today, isRep){
  if (!isRep) return { today: false, next: false, via: '' };            // 代表フラグ=重複は数式が無条件に落とす
  if (m.T === '完了' || !m.key || !m.name) return { today: false, next: false, via: '' };
  var via = [];
  var showToday = false, showNext = false;
  var p = m.pDate;
  if (p){
    if (p.getTime() <= today.getTime()) { showToday = true; via.push('P到来'); }
    if (p.getTime() === today.getTime() + 86400000) { showNext = true; }
  }
  var base = m.oDate || m.recvDate;
  if (m.N === '架電・不通' && base && (today.getTime() - base.getTime()) >= 7 * 86400000){ showToday = true; via.push('不通7日アラート'); }
  if (m.N === '未対応' && m.recvDate && (today.getTime() - m.recvDate.getTime()) >= 7 * 86400000){ showToday = true; via.push('未対応7日アラート'); }
  return { today: showToday, next: showNext, via: via.join('+') };
}

/** 推奨代表の並び（既存pickRepに準拠: ステージ進行→最終対応新→受付古→行小）。dupStageScore_はコード.jsの既存関数を参照するだけで変更しない。 */
function dupPrevRank_(a, b){
  var sa = dupStageScore_(a.N + a.stage + a.T), sb = dupStageScore_(b.N + b.stage + b.T);
  if (sb !== sa) return sb - sa;
  var la = a.oDate ? a.oDate.getTime() : 0, lb = b.oDate ? b.oDate.getTime() : 0;
  if (lb !== la) return lb - la;
  var ra = a.recvDate ? a.recvDate.getTime() : Infinity, rb = b.recvDate ? b.recvDate.getTime() : Infinity;
  if (ra !== rb) return ra - rb;
  return a.row - b.row;
}

/** メンバー1行の要約文字列（プレビューのセル内表示用） */
function dupPrevMemberStr_(m){
  return '行' + m.row + ' J=' + (m.J || '-') + ' N=' + (m.N || '-') + ' O=' + (m.O || '-') + ' P=' + (m.P || '-') +
    ' Q=' + (m.Q ? m.Q.slice(0, 20) : '-') + ' S=' + (m.S || '-') + ' T=' + (m.T || '-') +
    ' 生き予定=' + (dupPrevIsLive_(m) ? '有' : '無') + ' P今日以前=' + (m.pDate && m.pDate.getTime() <= m.todayMs ? '是' : '否') +
    ' 停止N=' + (DUP_PREV_STOP_STATUSES.indexOf(m.N) >= 0 ? '該当' : '非') + ' T対象外=' + (m.T === '対象外' ? '該当' : '非') +
    ' Q除外系=' + (/^【除外】|^【重複除外】/.test(m.Q) ? '該当' : '非');
}

/** 重複代表補修 V2.2 プレビュー診断（読み取り専用・出力は99_重複代表補修プレビュー_日時のみ） */
function previewDuplicateRepresentativeFixV22_20260704(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1 || sh1.getLastRow() < 2) throw new Error('[プレビュー中止] 01が見つからない/データなし');

  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var stamp = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var outName = '99_重複代表補修プレビュー_' + stamp;
  if (ss.getSheetByName(outName)) throw new Error('[プレビュー中止] 同名シートが既に存在: ' + outName);

  // ---- 01読み取り（ヘッダー名で管理列を解決） ----
  var lastCol = sh1.getLastColumn();
  var headers = sh1.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  var cGid  = dupPrevHeaderCol_(headers, '重複グループID');
  var cRep  = dupPrevHeaderCol_(headers, '代表フラグ');
  var cKey  = dupPrevHeaderCol_(headers, '代表顧客キー');
  var cDisp = dupPrevHeaderCol_(headers, '02表示対象');
  var cBkP  = dupPrevHeaderCol_(headers, '重複除外前P');
  var cBkQ  = dupPrevHeaderCol_(headers, '重複除外前Q');
  var cBkS  = dupPrevHeaderCol_(headers, '重複除外前S');
  var cBkT  = dupPrevHeaderCol_(headers, '重複除外前T');
  if (!cGid || !cRep || !cKey || !cDisp) throw new Error('[プレビュー中止] 01の重複管理列(重複グループID/代表フラグ/代表顧客キー/02表示対象)が見つからない');
  var LGid = columnToLetter_(cGid), LRep = columnToLetter_(cRep), LKey = columnToLetter_(cKey), LDisp = columnToLetter_(cDisp);

  var n = sh1.getLastRow() - 1;
  var data = sh1.getRange(2, 1, n, lastCol).getValues();
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var fd = function(d){ return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : ''; };

  // ---- 02本日/02翌日の現状（B列=完全キー）を読み取り ----
  var listKeys = function(name){
    var sh = ss.getSheetByName(name);
    var set = {};
    if (!sh || sh.getLastRow() < 2) return set;
    var vals = sh.getRange(2, 2, sh.getLastRow() - 1, 1).getDisplayValues();
    vals.forEach(function(r){ var k = nz(r[0]); if (k) set[k] = true; });
    return set;
  };
  var todaySet = listKeys(SHEET_TODAY);
  var nextSet  = listKeys(SHEET_NEXT);

  // ---- グループ構築（01に保存済みのグループID/代表フラグをそのまま使う。再分類はしない） ----
  var groups = {};
  data.forEach(function(rr, i){
    var gid = nz(rr[cGid - 1]);
    if (!gid) return;
    var pd = toDateTime_(rr[COL.nextActionDate - 1]);
    var od = toDateTime_(rr[COL.lastActionDate - 1]);
    var rd = toDateTime_(rr[COL.receiveDate - 1]);
    var m = {
      row: i + 2, gid: gid,
      name: nz(rr[COL.customerName - 1]), phone: nz(rr[COL.phone - 1]), email: nz(rr[COL.email - 1]), addr: nz(rr[COL.address - 1]),
      key: nz(rr[COL.customerKey - 1]), stage: nz(rr[COL.stage - 1]),
      J: nz(rr[COL.callStatus - 1]), N: nz(rr[COL.currentStatus - 1]),
      O: fd(od), P: fd(pd), Q: nz(rr[COL.nextActionContent - 1]), S: nz(rr[COL.execType - 1]), T: nz(rr[COL.actionState - 1]),
      pDate: pd ? new Date(pd.getFullYear(), pd.getMonth(), pd.getDate()) : null,
      oDate: od ? new Date(od.getFullYear(), od.getMonth(), od.getDate()) : null,
      recvDate: rd ? new Date(rd.getFullYear(), rd.getMonth(), rd.getDate()) : null,
      todayMs: today.getTime(),
      rep: nz(rr[cRep - 1]), repKey: nz(rr[cKey - 1]), disp: nz(rr[cDisp - 1]),
      bkP: fd(toDateTime_(cBkP ? rr[cBkP - 1] : '')), bkQ: nz(cBkQ ? rr[cBkQ - 1] : ''), bkS: nz(cBkS ? rr[cBkS - 1] : ''), bkT: nz(cBkT ? rr[cBkT - 1] : '')
    };
    (groups[gid] = groups[gid] || []).push(m);
  });

  // ---- グループごとに診断 ----
  var rows = [];
  var counts = { OK: 0, A: 0, B: 0, C: 0, D: 0, E: 0 };
  var predToday = { now: 0, after: 0 };
  var reviveCount = 0;
  var gids = Object.keys(groups).sort(function(a, b){
    var na = parseInt(a.replace(/\D/g, ''), 10) || 0, nb = parseInt(b.replace(/\D/g, ''), 10) || 0;
    return (a[0] === b[0]) ? (na - nb) : (a < b ? -1 : 1);
  });

  gids.forEach(function(gid){
    var mem = groups[gid];
    var reps = mem.filter(function(m){ return m.rep === '代表'; });
    var others = mem.filter(function(m){ return m.rep !== '代表'; });
    var rep = reps.length ? reps[0] : null;

    // 現状の02表示（実測: リストのB列キーと突合）
    var shownNowToday = mem.filter(function(m){ return todaySet[m.key]; });
    var shownNowNext  = mem.filter(function(m){ return nextSet[m.key]; });

    // 生きた候補（非代表側）と代表の生死
    var liveMembers = mem.filter(dupPrevIsLive_);
    var repDead = rep ? dupPrevIsDead_(rep) : true;
    var repLive = rep ? dupPrevIsLive_(rep) : false;

    // 判定不可条件（D）
    var broken = !rep || reps.length > 1 || mem.some(function(m){ return !m.key || !m.name; });

    // 推奨代表と分類
    var rank, reason, newRep = null, restoreNeeded = 'なし', restoreNote = '';
    if (broken){
      rank = 'D'; reason = !rep ? '代表フラグ行が無い' : (reps.length > 1 ? '代表フラグが複数行' : '完全キー/氏名欠落の行あり');
    } else if (repLive || (!repDead && liveMembers.length <= 1)){
      rank = 'OK'; reason = '現代表が生きている（修正不要）'; newRep = rep;
    } else if (liveMembers.length === 1){
      rank = 'A'; newRep = liveMembers[0];
      reason = '生きた行が' + newRep.row + '行のみ。代表入替(AX/AY/BC)だけで直せる見込み';
    } else if (liveMembers.length >= 2){
      var sorted = liveMembers.slice().sort(dupPrevRank_);
      rank = 'B'; newRep = sorted[0];
      reason = '生きた行が' + liveMembers.length + '行あり要人間確認。参考順位1位=行' + newRep.row + '（ステージ進行→最終対応新→受付古→行小）';
    } else {
      // 生きた候補ゼロ
      var restorable = mem.filter(function(m){ return (m.bkP || m.bkQ || m.bkT) || (/^【重複除外】/.test(m.Q) && DUP_PREV_STOP_STATUSES.indexOf(m.N) < 0 && m.T !== '対象外'); });
      if (restorable.length){
        rank = 'E'; newRep = restorable.slice().sort(dupPrevRank_)[0];
        restoreNeeded = '必要候補';
        restoreNote = restorable.map(function(m){ return '行' + m.row + '(退避P=' + (m.bkP || '-') + '/退避Q=' + (m.bkQ ? m.bkQ.slice(0, 14) : '-') + '/退避T=' + (m.bkT || '-') + ')'; }).join(' / ');
        reason = '生きた行なし。P/Q/S/T復元が絡む（今回は対象外・候補表示のみ）';
      } else {
        rank = 'C'; reason = '生きた行も復元材料もなし。代表入替では直せない（運用判断）';
      }
    }
    counts[rank]++;

    // 入替セルの提示（A/B/Eのみ。実行はしない）
    var swapCells = '';
    if (newRep && rep && newRep.row !== rep.row && rank !== 'OK' && rank !== 'D' && rank !== 'C'){
      var kparts = mem.map(function(m){ return LKey + m.row; });
      swapCells = LRep + rep.row + ':代表→重複 / ' + LRep + newRep.row + ':重複→代表 / ' +
        LDisp + rep.row + ':→非表示候補 / ' + LDisp + newRep.row + ':→表示対象 / ' +
        kparts.join('・') + ':→' + newRep.key;
    }

    // 02への影響予測（数式ロジックで機械判定）
    var nowShow = rep ? dupPrevWouldShow_(rep, today, true) : { today: false, next: false, via: '' };
    var afterRep = (newRep && rank !== 'OK' && rank !== 'D' && rank !== 'C') ? newRep : rep;
    var afterShow = afterRep ? dupPrevWouldShow_(afterRep, today, true) : { today: false, next: false, via: '' };
    if (nowShow.today) predToday.now++;
    if (afterShow.today) predToday.after++;
    var revived = (shownNowToday.length + shownNowNext.length === 0) && (afterShow.today || afterShow.next);
    if (revived && rank !== 'OK') reviveCount++;

    rows.push([
      gid, mem.map(function(m){ return m.row; }).join('・'), mem.length,
      (rep || mem[0]).name, (rep || mem[0]).phone, (rep || mem[0]).email, (rep || mem[0]).addr,
      rep ? rep.row : '', rep ? rep.key : '', rep ? rep.rep : '(代表なし)', rep ? rep.disp : '',
      rep ? rep.J : '', rep ? rep.N : '', rep ? rep.O : '', rep ? rep.P : '', rep ? rep.Q : '', rep ? rep.S : '', rep ? rep.T : '',
      shownNowToday.length ? shownNowToday.map(function(m){ return '行' + m.row; }).join('・') : '出ていない',
      shownNowNext.length ? shownNowNext.map(function(m){ return '行' + m.row; }).join('・') : '出ていない',
      others.length ? others.map(dupPrevMemberStr_).join('\n') : '(非代表行なし)',
      rank, reason,
      newRep ? '行' + newRep.row + '（' + newRep.key + '）' : 'なし',
      swapCells || '（入替不要/対象外）',
      restoreNeeded, restoreNote,
      nowShow.today ? ('出る（' + nowShow.via + '）') : '出ない',
      afterShow.today ? ('出る（' + afterShow.via + '）') : '出ない',
      revived ? '復活する' : (shownNowToday.length + shownNowNext.length ? '表示継続（行が入替わる）' : '復活しない'),
      (nowShow.today === afterShow.today) ? '増減なし' : (afterShow.today ? '+1' : '-1'),
      (rank === 'A' || rank === 'B') && repDead ? '逆転が直る見込み' : (rank === 'OK' ? '問題なし' : '入替のみでは直らない')
    ]);
  });

  // ---- プレビューシートへ出力（このシート以外に書き込まない） ----
  var out = ss.insertSheet(outName);
  var r = 1;
  var write = function(a){
    if (!a.length) return;
    var w = Math.max.apply(null, a.map(function(x){ return x.length; }));
    var nn = a.map(function(x){ var c = x.slice(); while (c.length < w) c.push(''); return c; });
    out.getRange(r, 1, nn.length, w).setValues(nn);
    r += nn.length;
  };
  write([['重複代表補修 V2.2 プレビュー診断（読み取り専用・01/02/03/06/11は未変更・自動適用なし）', '生成: ' + stamp]]);
  write([['グループ総数', gids.length, 'OK', counts.OK, 'A(入替のみで可)', counts.A, 'B(要人間確認)', counts.B]]);
  write([['C(直せない)', counts.C, 'D(判定不可)', counts.D, 'E(復元絡み・今回対象外)', counts.E, '修正で02復活見込み', reviveCount]]);
  write([['02本日の表示予測(重複グループ由来のみ)', '現在' + predToday.now + '行 → 修正後' + predToday.after + '行', '注記', '初回適用はAランクのみ想定。P/Q/S/T復元は表示のみで実行しない']]);
  write([['']]);
  var headerRow = r;
  write([['グループID', '行番号一覧', '件数', '氏名', '電話', 'メール', '住所',
    '現代表行', '現代表AF完全キー', '現代表AX代表フラグ', '現代表BC表示対象',
    '現代表J通電', '現代表N現在ST', '現代表O最終対応', '現代表P次回対応', '現代表Q次回予定', '現代表S実行区分', '現代表T対応状態',
    '02本日に現在出ている行', '02翌日に現在出ている行',
    '非代表行の状態(J/N/O/P/Q/S/T・生き予定・P到来・停止N・T対象外・Q除外系)',
    'リスク分類', '分類理由',
    '推奨新代表', '入替が必要なセル(AX/AY/BC)',
    'P/Q/S/T復元', '復元候補の内訳',
    '修正前02本日予測', '修正後02本日予測', '消えている顧客の復活', '02本日件数増減', '逆転解消見込み']]);
  write(rows);
  try { out.getRange(headerRow, 1, 1, 33).setFontWeight('bold'); out.setFrozenRows(headerRow); } catch (e) {}

  ss.toast('プレビュー完了: ' + gids.length + 'グループ（A=' + counts.A + '/B=' + counts.B + '/C=' + counts.C + '/D=' + counts.D + '/E=' + counts.E + '）→ ' + outName, '重複代表補修V2.2プレビュー', 8);
  return outName;
}
