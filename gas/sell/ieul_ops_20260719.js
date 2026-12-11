/* ============================================================================
 * ieul_ops_20260719.js — イエウール運営連絡メールの自動解析・14シート管理・安全な01反映
 *
 * 目的: 今後届く（＆過去の）イエウール運営メールを自動解析し、反響ID単位で最新状態を
 *   14_イエウール運営連絡 に集約。課金審査状態と営業状態を分離し、営業に関わる明確な
 *   指示（キャンセル/連絡不要/番号誤り/住所訂正/連絡制限/電話可能時間 等）だけを安全に01へ反映。
 *
 * 【安全設計】
 *   ・Gmailは読むだけ（送信/下書き/既読化/ラベル/削除を一切しない）。
 *   ・GmailメッセージIDを一意キーに14へupsert（重複行を作らない・冪等・再実行可）。
 *   ・課金メールのみのときは01を変更しない（課金は14のH列で管理）。
 *   ・営業状態変更は「本人/運営の明確な指示」に限定。曖昧は01を触らず14の要確認へ。
 *   ・氏名/電話/住所を推測しない。反響ID完全一致＋明記された値のみ訂正。
 *   ・新規トリガーは作らない（既存 scheduledGmailImport の末尾に try/catch 分離で相乗り）。
 *   ・列は必ずヘッダー名で特定（列番号固定を避ける）。
 * ========================================================================== */

const IEUL_OPS_SHEET        = '14_イエウール運営連絡';
const IEUL_OPS_SENDERS      = ['ieul-support@ieul.jp']; // 実データで発見した送信元。追加可能。
const IEUL_OPS_PROP_CURSOR  = 'IEUL_OPS_BACKFILL_BEFORE'; // バックフィルの再開カーソル(Gmail before:yyyy/mm/dd)
const IEUL_OPS_PROP_DONE    = 'IEUL_OPS_BACKFILL_DONE';   // バックフィル完走フラグ
const IEUL_OPS_MARK         = '【イエウール運営】';        // 01注意点(caution)へ入れる管理ブロックの目印

const IEUL_OPS_HEADERS = [
  '受信日時','GmailメッセージID','GmailスレッドID','反響ID','顧客名','メール件名','メール種別',
  '課金審査状態','営業上の対応','希望曜日','希望時間','連絡方法制限','電話番号訂正','メール訂正',
  '住所訂正','運営コメント原文','運営コメント要約','01顧客行','01照合結果','自動反映結果','要確認理由','最終更新日時'
];

/* ============================================================
 * 14シートの用意（存在すれば再利用・重複作成しない）
 * ========================================================== */
function setupIeulOpsSheet_(ss){
  var sh = ss.getSheetByName(IEUL_OPS_SHEET);
  var created = false;
  if (!sh){ sh = ss.insertSheet(IEUL_OPS_SHEET); created = true; }

  // ヘッダーは「正本と違うときだけ」書く。
  //   毎回無条件に setValues すると、内容が同一でも15分ごとに書込みが発生し、
  //   さらに setActiveSheet/moveActiveSheet はユーザーの表示中タブを奪ううえ遅い。
  var needHeader = created;
  if (!needHeader){
    try {
      var cur = sh.getRange(1, 1, 1, IEUL_OPS_HEADERS.length).getValues()[0];
      for (var i = 0; i < IEUL_OPS_HEADERS.length; i++){
        if (String(cur[i] == null ? '' : cur[i]).trim() !== IEUL_OPS_HEADERS[i]){ needHeader = true; break; }
      }
    } catch (e) { needHeader = true; }
  }
  if (needHeader){
    sh.getRange(1, 1, 1, IEUL_OPS_HEADERS.length).setValues([IEUL_OPS_HEADERS]);
    try { sh.getRange(1, 1, 1, IEUL_OPS_HEADERS.length).setFontWeight('bold'); } catch (e) {}
  }
  try { if (sh.getFrozenRows() !== 1) sh.setFrozenRows(1); } catch (e) {}

  // タブ位置の整列は新規作成時だけ（既存シートの位置を毎回動かさない・アクティブタブを奪わない）
  if (created){
    try {
      var idx = (typeof KEEP_VISIBLE_SHEETS !== 'undefined') ? KEEP_VISIBLE_SHEETS.indexOf(IEUL_OPS_SHEET) : -1;
      ss.setActiveSheet(sh);
      ss.moveActiveSheet(idx >= 0 ? (idx + 1) : Math.min(ss.getNumSheets(), 12));
    } catch (e) {}
  }
  return sh;
}

/** 14シートのヘッダー名→列番号(1始まり)マップ */
function ieulOpsColMap_(sh){
  var lc = Math.max(sh.getLastColumn(), IEUL_OPS_HEADERS.length);
  var hdr = sh.getRange(1, 1, 1, lc).getValues()[0];
  var map = {};
  for (var i = 0; i < hdr.length; i++){ var h = String(hdr[i] == null ? '' : hdr[i]).trim(); if (h) map[h] = i + 1; }
  // 期待列が無ければヘッダーを敷き直す（自己修復）
  var missing = false;
  for (var k = 0; k < IEUL_OPS_HEADERS.length; k++){ if (!map[IEUL_OPS_HEADERS[k]]) { missing = true; break; } }
  if (missing){
    sh.getRange(1, 1, 1, IEUL_OPS_HEADERS.length).setValues([IEUL_OPS_HEADERS]);
    map = {}; for (var j = 0; j < IEUL_OPS_HEADERS.length; j++) map[IEUL_OPS_HEADERS[j]] = j + 1;
  }
  return map;
}

/* ============================================================
 * 本文フィールド抽出・反響ID抽出
 * ========================================================== */
function ieulField_(body, labels){
  var esc = function(s){ return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
  for (var i = 0; i < labels.length; i++){
    var re = new RegExp(esc(labels[i]) + '[ \\t　]*[:：]?[ \\t　]*([^\\r\\n]+)');
    var m = body.match(re);
    if (m && m[1] && m[1].trim()) return m[1].trim();
  }
  return '';
}

/** 運営メールの「コメント内容」セクションだけを取り出す（フッターの営業時間等を分類対象から除外）。
 *   例: -----------コメント内容----------- 〜 ---------------------------------- / -------------反響情報------------- */
function ieulExtractCommentSection_(body){
  var s = String(body || '').replace(/\r/g, '');
  var m = s.match(/コメント内容[^\n]*\n([\s\S]*?)(?:\n[-‐ー─=]{4,}|\n[-‐ー─=]*\s*反響情報|査定依頼者)/);
  if (m && m[1] && m[1].trim()) return m[1].trim();
  return '';
}

/** 分類対象スコープ: 件名＋（フッター/反響情報を除いた本文冒頭）。会社フッターの営業時間を拾わないため。 */
function ieulOpsHead_(subject, body){
  var s = String(body || '').replace(/\r/g, '');
  var head = s.split(/[-‐ー─=]{4,}\s*反響情報|査定依頼者氏名|お問い合わせ先|本メールは|配信停止/)[0];
  return String(subject || '') + '\n' + head;
}

/** 営業停止判定のスコープ: 件名＋本文全体（会社フッター以降のみ除去）。
 *   運営は「課金除外」「審査後課金対象」のメール本文中に営業停止の意思を書いてくることがあるため、
 *   コメント欄だけに限定すると取りこぼす（実データで確認）。
 *   一方フッターには営業時間(10:00〜18:00)や住所が入り誤検出源になるので、そこだけ落とす。 */
function ieulOpsStopScope_(subject, body){
  var s = String(body || '').replace(/\r/g, '');
  s = s.split(/={5,}|株式会社Speee|メールの配信停止|■お問い合わせに関して/)[0];
  return String(subject || '') + '\n' + s;
}

/** 反響IDの正本抽出: ①detail/ID ②本文の反響ID項目 ③件名の数字ID ④取れなければ '' */
function ieulExtractReactionId_(subject, body){
  var t = String(body || '') + '\n' + String(subject || '');
  var m = t.match(/partner\.ieul\.jp\/detail\/(\d{4,})/);
  if (m) return m[1];
  m = t.match(/(?:反響ID|反響番号|問合せ番号|問い合わせ番号|お問い合わせ番号|案件番号|受付番号)[ \t　]*[:：#＃]?[ \t　]*(\d{4,})/);
  if (m) return m[1];
  m = String(subject || '').match(/\b(\d{6,})\b/);
  if (m) return m[1];
  return '';
}

/* ============================================================
 * 連絡曜日・時間・連絡制限の抽出
 * ========================================================== */
function ieulExtractYoubi_(t){
  var s = String(t || '');
  if (/全\s*曜日|毎日|いつでも|終日/.test(s)) return '全曜日';
  var hasSat = /土曜|土日/.test(s), hasSun = /日曜|土日/.test(s), hasHol = /祝日|祝/.test(s);
  // 土曜・日曜・祝 が揃えば「土日祝」に正規化
  if (hasSat && hasSun && hasHol) return '土日祝';
  if (hasSat && hasSun) return '土日';
  var out = [];
  if (/平日/.test(s)) out.push('平日');
  var days = ['月','火','水','木','金','土','日'];
  var picked = [];
  for (var i = 0; i < days.length; i++){ if (new RegExp(days[i] + '曜').test(s)) picked.push(days[i] + '曜'); }
  if (picked.length) out.push(picked.join('・'));
  if (hasHol && out.length) out.push('祝');
  return out.join('・');
}

function ieulExtractJikan_(t){
  var s = String(t || '').replace(/[〜～－―ー]/g, '〜');
  var out = [];
  // 具体的な時刻レンジ: 16時〜17時 / 19:00〜22:00 / 18時以降 / 10時まで
  var re = /(\d{1,2})\s*(?:時|:)\s*(\d{0,2})?\s*(?:〜|から)\s*(\d{1,2})\s*(?:時|:)\s*(\d{0,2})?/g, m;
  while ((m = re.exec(s))){ out.push(m[1] + '時' + '〜' + m[3] + '時'); if (out.length >= 3) break; }
  if (!out.length){
    var m2 = s.match(/(\d{1,2})\s*時\s*(以降|以後|過ぎ)/); if (m2) out.push(m2[1] + '時' + m2[2]);
    var m3 = s.match(/(\d{1,2})\s*時\s*(まで|以前)/); if (m3) out.push(m3[1] + '時' + m3[2]);
  }
  if (/午前中|午前/.test(s)) out.push('午前');
  if (/午後/.test(s)) out.push('午後');
  if (/夕方|夕刻/.test(s)) out.push('夕方');
  if (/夜間|夜/.test(s) && !/夜勤/.test(s)) out.push('夜間');
  // 重複除去
  var seen = {}, uniq = [];
  out.forEach(function(x){ if (!seen[x]) { seen[x] = 1; uniq.push(x); } });
  return uniq.join('・');
}

function ieulExtractContactLimit_(t){
  var s = String(t || '');
  var out = [];
  if (/電話.*(不可|お断り|しないで|控え)|お電話.*(不可|控え)/.test(s)) out.push('電話不可');
  if (/メール(のみ|だけ|で(のみ)?希望|でお願い|での連絡希望)/.test(s)) out.push('メールのみ');
  if (/SMS.*(のみ|希望|優先)/.test(s)) out.push('SMS希望');
  if (/(電話|お電話).*(希望|優先)/.test(s) && out.indexOf('電話不可') < 0) out.push('電話優先');
  if (/(訪問|来社|面談).*(のみ|希望)/.test(s)) out.push('訪問希望');
  var seen = {}, uniq = []; out.forEach(function(x){ if (!seen[x]) { seen[x] = 1; uniq.push(x); } });
  return uniq.join('・');
}

/* ============================================================
 * メール分類（種別・課金状態・営業対応・訂正・要確認）
 *   返り値の各フィールドは「取れたものだけ」埋める。曖昧なら needCheck=true。
 * ========================================================== */
function classifyIeulOpsMail_(subject, body, from){
  var s = String(subject || '');
  // 運営発のメールか（＝営業停止/課金審査の判定根拠として採用してよいか）。
  //   転送や自社送信メールには顧客とのやり取りが引用されることがあり、
  //   そこから停止意思を拾うと誤検知になるため、判定根拠は運営発に限定する。
  var isOfficial = /ieul\.jp/i.test(String(from || '')) || /コメント内容/.test(String(body || ''));
  var comment = ieulExtractCommentSection_(body);   // 運営の連絡本体（フッター営業時間を含まない）
  var head = ieulOpsHead_(subject, body);           // 件名＋本文冒頭（反響情報/フッター除外）
  var scope = s + '\n' + comment;                    // 分類の主スコープ＝件名＋コメント内容
  var opScope = comment || head;                     // 営業/連絡条件抽出スコープ（コメント優先）
  var R = {
    kind: '', kachin: '', eigyo: '',            // G種別 / H課金審査状態 / I営業上の対応
    eigyoStop: false, eigyoStatus: '', callStatusVal: '', stopActive: false,
    youbi: '', jikan: '', contactLimit: '',      // J/K/L
    telFix: '', mailFix: '', addrFix: '',        // M/N/O
    comment: '', summary: '',                     // P/Q
    needCheck: false, reasons: [], isLeadNotice: false
  };

  // 新規査定依頼メール（別処理=lead importerが担当）。14には記録するが01営業反映はしない。
  if (/不動産査定依頼のお知らせ/.test(s) || /ユーザーより不動産査定依頼がございました/.test(head)){
    R.isLeadNotice = true; R.kind = '査定依頼受付';
    // 査定依頼通知そのものは営業停止シグナルを含まないため停止判定はしない（定型文の誤検出防止）。
    // ただし「希望連絡時間」はユーザー本人の申告で架電タイミングに直結するため取り込む。
    var hopeT = ieulField_(body, ['希望連絡時間', 'ご希望連絡時間']);
    if (hopeT && !/指定なし|特になし|なし$/.test(hopeT)){
      R.jikan = ieulExtractJikan_(hopeT);
      R.youbi = ieulExtractYoubi_(hopeT);
      if (R.jikan || R.youbi) R.kind = '査定依頼受付(希望時間あり)';
    }
    R.summary = ieulOpsMakeSummary_(R);
    return R;
  }

  // コメント原文（P列・要約用）
  R.comment = comment || ieulOpsCommentExtract_(body);
  R.phoneWrongDefinite = false;  // 明確な番号誤り（架電ハード停止）
  R.phoneWrongPossible = false;  // 番号誤りの可能性（メール優先・ソフト警告）

  // ---- 課金審査状態（01は触らない。過去形の受理/承認のみ。未来の助言「申請をお願い」は除外） ----
  // ★正本シグナル: 運営が本文冒頭へ機械的に付ける「反響が「◯◯」ステータスに変更されました」を最優先。
  //   コメント本文の言い回しは揺れる（「課金対象とさせて頂きます」「電話にてご連絡を確認」等）ため、
  //   ステータス行が最も確実。手動監査の件数もこの行が基準。
  var statusLine = '';
  var smt = String(body || '').replace(/\r/g, '').match(/反響が[「｢]([^」｣]+)[」｣]\s*ステータスに変更されました/);
  if (smt) statusLine = String(smt[1] || '').trim();
  R.statusLine = statusLine;
  if (statusLine){
    if (/課金除外/.test(statusLine))            R.kachin = '課金除外承認';
    else if (/審査後課金対象/.test(statusLine)) R.kachin = '審査後課金対象';
    else if (/課金対象/.test(statusLine))       R.kachin = '審査後課金対象';
    else                                        R.kachin = statusLine;   // 未知ステータスは原文のまま記録
  }
  // 以降はステータス行が無いメール向けのフォールバック
  if (!R.kachin && /課金除外の?申請を受理|課金除外申請を受理/.test(scope + head)) R.kachin = '課金除外申請受付';
  else if (!R.kachin && /課金対象から除外(いたし|しま|させて|されました)|除外いたしました/.test(scope + head)) R.kachin = '課金除外承認';
  else if (!R.kachin && /課金対象と(なりました|なります|判定|いたします|させて)/.test(scope)) R.kachin = '審査後課金対象';
  else if (!R.kachin && /(審査).*(保留|審査中|確認中)|保留と(なり|なりました)/.test(scope)) R.kachin = '審査保留';
  // 本人確認済み（SMS等）＝課金対象が確定＝審査後課金対象（課金状態のみ・営業には効かせない）
  if (!R.kachin && /(SMS|ＳＭＳ).*(本人|ご本人)|ご本人様であることを確認|本人確認(が|を)?(でき|し|完了|取れ)/.test(scope)) R.kachin = '審査後課金対象';

  // ---- 本人確認後の連絡条件（希望曜日/時間） … 営業は継続。連絡タイミングだけ表示 ----
  var hopeYoubi = ieulField_(comment, ['希望曜日','ご希望曜日','連絡希望曜日']);
  var hopeJikan = ieulField_(comment, ['希望時間','希望時間帯','ご希望の時間','連絡希望時間','希望のお時間']);

  // ---- 営業に関わる指示（スコープ＝★メール本文全体。コメント欄に限定しない） ----
  //   実データで「課金除外」「審査後課金対象」メールの本文中に営業停止の意思が
  //   埋め込まれている例を確認したため、課金状態とは独立に本文全体から停止意思を抽出する。
  //     例1) 課金除外 ＋「査定のご対応が難しい旨をお伝えいただければと存じます」(真鍋様/4752637)
  //     例2) 審査後課金対象 ＋「これ以上のご連絡が必要ないと伺いました」(長谷部様/4864047)
  //   ※フッター(営業時間10:00〜18:00等)は ieulOpsStopScope_ で除去済み。
  //   ※運営発（またはコメント内容を含む転送）でないメールは停止判定に使わない。
  //     自社送信・転送メールには顧客とのやり取りが引用され得るため、誤検知を避ける。
  var stopScope = isOfficial ? ieulOpsStopScope_(subject, body) : '';
  if (!isOfficial){
    R.kind = R.kind || '参考記録(運営発でないメール)';
    R.needCheck = true; R.reasons.push('運営発でないため営業判定の根拠にしない（記録のみ）');
  }

  // 本人キャンセル
  //   ★「明確な報告」と「課金ルールの説明文」を区別する。
  //     明確 : 「ユーザー様からキャンセル依頼がございましたので…」(赤木様/4787792)
  //     ルール説明: 「査定のキャンセルに関しては、三日以内のご連絡をいただいておりませんため
  //                 当該査定依頼は課金対象とさせていただきます」(清水様/4798792・森田様/4717389)
  //     後者は“本人がキャンセルした”という運営の報告ではなく課金可否の説明。
  //     14には営業停止候補として記録するが、01へは自動反映せず要確認に送る。
  var cancelClear = /(キャンセル|取り消し|取消|取下げ|取り下げ|中止|辞退)(のご依頼|依頼|のご連絡|の申し出|のお申し出)?(が|を)?(ございました|ありました|されました|となりました|いたしました|とのこと|承りました|希望|ご希望)/.test(stopScope)
                 || /(査定|依頼|申込|申し込み)[^。\n]{0,15}(キャンセル|取り消し|取消|中止)[^。\n]{0,10}(されました|となりました|いたしました|希望)/.test(stopScope);
  var cancelPolicy = /(キャンセル|取り消し|取消)[^。\n]{0,40}(いただいておりません|いただいた場合|三日以内|3日以内|に関しては|場合に限)/.test(stopScope);
  if (cancelClear && !cancelPolicy){
    R.kind = '本人キャンセル'; R.eigyo = 'キャンセル'; R.eigyoStop = true; R.eigyoStatus = 'キャンセル';
  } else if (cancelPolicy || cancelClear){
    R.kind = R.kind || '本人キャンセル(要確認)'; R.eigyo = R.eigyo || 'キャンセル(要確認)';
    R.eigyoStop = true; R.stopUnconfirmed = true;
    R.needCheck = true;
    R.reasons.push('キャンセル語が課金ルールの説明文脈で出現。本人のキャンセル意思か要目視（01へは自動反映しない）');
  }
  // 今後の連絡不要（「これ以上の連絡が必要ない」「連絡を希望しない」等の言い換えを網羅）
  if (/(今後|これ以上|以後|今後一切)[^。\n]{0,20}(連絡|ご連絡)[^。\n]{0,20}(不要|必要ない|必要ありません|いらない|希望されない|希望しない|望まない|お控え|遠慮|しないで)/.test(stopScope)
      || /(連絡|ご連絡)(は|を)?(不要|必要ない|必要ありません|希望しない|希望されない|望まない|お断り)/.test(stopScope)
      || /(電話|架電|メール|SMS|ＳＭＳ|営業)[^。\n]{0,20}(しないで(ほしい|欲しい)?|されないよう|お控え|ご遠慮|お断り|不要と)/.test(stopScope)
      || /連絡を(希望|望んで)(され)?(ない|いない|ておられない)/.test(stopScope)){
    R.kind = R.kind || '今後の連絡不要'; R.eigyo = R.eigyo || '連絡不要'; R.eigyoStop = true; R.eigyoStatus = R.eigyoStatus || '連絡不要'; R.callStatusVal = '連絡不要';
  }
  // 売却済み・他社決着（営業継続の余地なし）
  if (/(既に|すでに|他社|別の会社|他の会社)[^。\n]{0,25}(売却|成約|契約|媒介)[^。\n]{0,10}(済|しました|されました|完了|決ま)/.test(stopScope)
      || /(売却|成約|契約)(が)?(済みました|済です|済み|完了しました|完了しております)/.test(stopScope)
      || /他社[^。\n]{0,20}(決ま(り|っ)|成約|契約|媒介)/.test(stopScope)){
    R.kind = R.kind || '売却済み・他社決着'; R.eigyo = R.eigyo || '売却済み'; R.eigyoStop = true; R.eigyoStatus = R.eigyoStatus || '対応終了';
  }
  // 個人情報削除依頼 … 運用ルール上「本人キャンセル/連絡不要」と同じく営業停止対象。
  //   ただしイエウール側だけの削除で自社対応は継続可の場合もあるため、停止と同時に要確認フラグも立てる。
  if (/個人情報[^。\n]{0,20}(削除|消去)|情報[^。\n]{0,10}(削除依頼|削除のご依頼|削除をご希望|削除してほしい)/.test(stopScope)){
    R.kind = R.kind || '個人情報削除依頼'; R.eigyo = R.eigyo || '個人情報削除依頼(営業停止)';
    R.eigyoStop = true; R.eigyoStatus = R.eigyoStatus || '連絡不要';
    R.needCheck = true; R.reasons.push('個人情報削除依頼のため営業停止。自社で連絡中の案件は継続可否を要目視');
  }
  // 当社対応不可 / 査定対応困難 / エリア外
  //   「査定のご対応が難しい旨をお伝えいただければ」＝運営から当社へ“対応を打ち切ってよい”指示。
  if (/当社[^。\n]{0,15}(対応不可|対応できません|対象外|お受けできません)/.test(stopScope)
      || /(対応|営業|査定)[^。\n]{0,5}エリア外|エリア対象外/.test(stopScope)
      || /査定[^。\n]{0,10}(ご)?対応が(難しい|困難)/.test(stopScope)
      || /(査定|ご)?対応が難しい旨/.test(stopScope)
      || /査定[^。\n]{0,10}(対応)?(は)?(不要|不可|できません|お断り)/.test(stopScope)){
    R.kind = R.kind || '当社対応不可'; R.eigyo = R.eigyo || '当社対応不可'; R.eigyoStop = true; R.eigyoStatus = R.eigyoStatus || '対応終了';
  }

  // ---- 電話番号誤り: 明確 vs 可能性 を区別 ----
  if (/電話番号(が)?誤り(です|でした|があります)|電話番号.*(使われて(おり|い)ません|使用されて(おり|い)ません|欠番|通じ(ず|ません)|現在使われて)|番号.*(誤|違).*(訂正|修正)/.test(scope)){
    R.kind = R.kind || '電話番号誤り'; R.eigyo = R.eigyo || '架電対象外(番号誤り)'; R.callStatusVal = R.callStatusVal || '番号誤り'; R.phoneWrongDefinite = true;
    var tf = ieulField_(opScope, ['正しい電話番号','訂正後電話番号','正しい番号','新しい電話番号','変更後の電話番号']);
    if (tf && /\d{9,}/.test(tf.replace(/[^0-9]/g, ''))) R.telFix = tf.trim();
  } else if (/電話番号に誤りがある可能性/.test(scope)){
    R.kind = R.kind || '電話番号誤りの可能性'; R.eigyo = R.eigyo || 'メール優先(番号誤りの可能性)'; R.phoneWrongPossible = true;
  }

  // ---- メール不達 / メール送受信不可 ----
  if (/メールアドレスに誤り|送受信できていない|送信.*(できていない|したところ.*検知)|メール.*(不達|届かない|届きません|届いていない|エラー|送信できません|宛先不明|受信されません)/.test(scope)){
    R.kind = R.kind || 'メール不達'; R.eigyo = R.eigyo || 'メール不可・電話/SMS優先';
    var mf = ieulField_(opScope, ['正しいメールアドレス','訂正後メールアドレス','新しいメールアドレス','変更後のメールアドレス']);
    if (mf && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mf.trim())) R.mailFix = mf.trim();
  }

  // ---- 連絡待ち・資料待ち（営業終了にはしない） ----
  if (/(お客様|顧客|本人|ご本人).*(から)?(ご連絡|連絡|折り返し|お返事).*(お待ち|待ち|します|いたします|予定)|折り返し.*(お待ち|連絡)|こちらから.*連絡.*(控え|待ち)/.test(scope)){
    R.kind = R.kind || '顧客からの連絡待ち'; R.eigyo = R.eigyo || '顧客からの連絡待ち'; R.stopActive = true;
  }
  if (/(資料|書類|土地資料|測量図|謄本).*(準備|用意|揃|そろ).*(待ち|次第|後|してから)/.test(scope)){
    R.kind = R.kind || '資料準備待ち'; R.eigyo = R.eigyo || '資料準備待ち'; R.stopActive = true;
  }

  // ---- 住所訂正 / 登録情報訂正（正しい住所が明記されている場合のみ反映候補） ----
  var af = ieulField_(opScope, ['正しい住所','訂正後住所','訂正後の住所','正しい物件住所','変更後の住所','新しい住所']);
  if (!af && /(登録情報の訂正|情報の訂正|変更のあった箇所|最新の情報を以下|ご登録情報.*訂正|訂正に関するご連絡)/.test(scope)){
    af = ieulField_(comment, ['物件住所','物件所在地','所在地','住所']);
    if (!af || af.length < 6){ R.kind = R.kind || '住所訂正'; R.needCheck = true; R.reasons.push('登録情報の訂正だが正しい住所を特定できない'); }
  }
  if (af && af.length >= 6 && !/^[×xＸ〇]+$/.test(af)){ R.kind = R.kind || '住所訂正'; R.addrFix = af.trim(); }
  else if (/物件住所.*(訂正|修正|変更|誤り|間違)|住所.*(訂正|修正)(いたし|願)/.test(scope) && !R.addrFix){ R.kind = R.kind || '住所訂正'; if (!R.needCheck){ R.needCheck = true; R.reasons.push('住所訂正だが正しい住所が明記されていない'); } }

  // ---- 所有者との関係確認 / 訪問希望 / 再登録・重複 ----
  if (/(所有者|名義).*(関係|確認|本人ではない|代理|相続)/.test(scope)){ R.kind = R.kind || '所有者との関係確認'; }
  if (/(訪問|来社|面談).*(希望|予定|日程|ご都合)/.test(scope)){ R.kind = R.kind || '訪問希望'; }
  if (/(再登録|再反響|重複.*案件|同一.*案件|既に.*登録)/.test(scope)){ R.kind = R.kind || '再登録・重複案件'; }

  // ---- 連絡曜日・時間・連絡制限（★コメント内容スコープ限定＝フッター営業時間を拾わない） ----
  R.youbi = ieulExtractYoubi_(hopeYoubi || comment);
  R.jikan = ieulExtractJikan_(hopeJikan || comment);
  R.contactLimit = ieulExtractContactLimit_(comment);
  if (R.phoneWrongPossible && R.contactLimit.indexOf('メール') < 0) R.contactLimit = (R.contactLimit ? R.contactLimit + '・' : '') + 'メール優先';
  if (R.contactLimit && !R.eigyo){ R.kind = R.kind || '連絡方法制限'; }
  // 「電話不可 / メールのみ希望」は営業停止ではないが架電対象から外すべき指示。
  // ただし01のステータス/通電状況を自動で書き換えると営業終了と区別が付かなくなるため、
  // 注意点への表示＋要確認送りに留め、01の状態変更は人の判断に委ねる（推測で止めない）。
  if (/電話不可|メールのみ/.test(R.contactLimit)){
    R.needCheck = true;
    R.reasons.push('本人が電話以外を希望（' + R.contactLimit + '）。架電対象から外すかは01で人が判断');
  }
  if ((R.youbi || R.jikan) && (!R.kind || R.kind === '審査後課金対象')){ R.kind = '電話可能時間'; }

  // ---- 種別の最終決定 ----
  if (!R.kind && R.kachin) R.kind = R.kachin;
  if (!R.kind){
    if (comment){ R.kind = '運営コメント'; R.needCheck = true; R.reasons.push('運営コメントだが自動分類できない（内容を目視確認）'); }
    else { R.kind = '運営メール(分類要確認)'; R.needCheck = true; R.reasons.push('本文からコメント内容を抽出できない'); }
  }

  // ---- 要約 ----
  R.summary = ieulOpsMakeSummary_(R);

  return R;
}

/** 運営コメント本文の主要部を抽出（署名・フッター・配信停止を軽く除去、長さ制限） */
function ieulOpsCommentExtract_(b){
  var s = String(b || '');
  // フッター以降を切る
  s = s.split(/―{3,}|─{3,}|={3,}|配信停止|お問い合わせ先|本メールは|copyright|Copyright|株式会社Speee/)[0];
  s = s.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return s.slice(0, 800);
}

/** 14のQ列/01注意点用の1行要約 */
function ieulOpsMakeSummary_(R){
  var parts = [];
  if (R.eigyo) parts.push(R.eigyo);
  if (R.kachin) parts.push('課金:' + R.kachin);
  if (R.contactLimit) parts.push('連絡:' + R.contactLimit);
  if (R.youbi || R.jikan) parts.push('電話可:' + [R.youbi, R.jikan].filter(String).join(' '));
  if (R.telFix) parts.push('新番号:' + R.telFix);
  if (R.mailFix) parts.push('新メール:' + R.mailFix);
  if (R.addrFix) parts.push('新住所:' + R.addrFix);
  return parts.join(' / ');
}

/* ============================================================
 * Gmail検索（読むだけ・重複メッセージ除去）
 * ========================================================== */
/** 検索クエリ。単一送信元を前提にしない。
 *   実データ監査(2026-07-19)で、from:ieul-support@ieul.jp が409通なのに対し
 *   "partner.ieul.jp/detail/" では464通ヒットした（差55通＝自社アカウントによる査定依頼通知の転送）。
 *   取りこぼしを防ぐため、送信元と反響URLのORで検索する。
 *   ※運営発でないメール（転送/自社送信）は営業停止判定に使わない（classify側で制御）。 */
function ieulOpsBuildQuery_(extra){
  var from = IEUL_OPS_SENDERS.map(function(a){ return 'from:' + a; }).join(' OR ');
  var base = '(' + from + ' OR from:ieul.jp OR "partner.ieul.jp/detail/")';
  return base + (extra ? (' ' + extra) : '');
}

function ieulOpsSearchMessages_(query, maxMsgs, known){
  if (typeof crmApiEnabled_ === 'function' && crmApiEnabled_()) return crmApiSearchOperationalMessages_(query, maxMsgs, known);
  var out=[],seen={},cap=maxMsgs||200;
  var threads=GmailApp.search(query,0,Math.min(cap,300));
  for(var i=0;i<threads.length;i++){
    var ms=threads[i].getMessages();
    for(var j=ms.length-1;j>=0;j--){
      if(out.length>=cap) return out;
      var id=ms[j].getId();
      if(!id || seen[id] || (known && known[id])) continue;
      seen[id]=true; out.push({m:ms[j],th:threads[i]});
    }
  }
  return out;
}

/* ============================================================
 * 1メッセージ → 解析レコード
 * ========================================================== */
function ieulOpsParseMessage_(o){
  var m = o.m, th = o.th;
  var subject = '', from = '', mid = '', tid = '', body = '', dateObj = null;
  try { subject = m.getSubject() || ''; } catch (e) {}
  try { from = m.getFrom() || ''; } catch (e) {}
  try { mid = m.getId() || ''; } catch (e) {}
  try { tid = th.getId() || ''; } catch (e) {}
  try { body = m.getPlainBody() || ''; } catch (e) {}
  try { dateObj = m.getDate(); } catch (e) { dateObj = new Date(); }

  var rid = ieulExtractReactionId_(subject, body);
  var name = ieulField_(body, ['お名前','ご氏名','氏名','名前','お客様名']);
  var C = classifyIeulOpsMail_(subject, body, from);

  var needCheck = C.needCheck, reasons = C.reasons.slice();
  if (!rid){ needCheck = true; reasons.push('反響IDを取得できない'); }

  return {
    dateObj: dateObj,
    dateStr: Utilities.formatDate(dateObj, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm'),
    mid: mid, tid: tid, subject: subject, from: from, body: body,
    rid: rid, name: name, cls: C, needCheck: needCheck, reasons: reasons
  };
}

/* ============================================================
 * 差分判定（無駄な再書込みの廃止）
 *   同じメールを再走査しただけの回でシートAPIを一切呼ばないための正規化・比較。
 * ========================================================== */

/** 解析内容の同一性を判定する業務列（R/S/T=01反映結果・V=最終更新日時は除外）。 */
var IEUL_OPS_DIFF_COLS = [
  '受信日時','GmailメッセージID','GmailスレッドID','反響ID','顧客名','メール件名','メール種別',
  '課金審査状態','営業上の対応','希望曜日','希望時間','連絡方法制限','電話番号訂正','メール訂正',
  '住所訂正','運営コメント原文','運営コメント要約','要確認理由'
];

/** このうち1つでも実変更があれば01再構築が必要。
 *  ★推測ではなく rebuildIeulLatestState_ / ieulOpsAggregateConditions_ /
 *    reflectIeulLatestToStatus_ が実際に読む列から逆算している（2026-07-20 検証）。
 *
 *  rebuildIeulLatestState_ が読む14の列          : 反響ID / 受信日時(並び順) / メール種別・営業上の対応(優先度)
 *  ieulOpsAggregateConditions_ が読む14の列      : メール種別・営業上の対応(flags) /
 *                                                  希望曜日・希望時間・連絡方法制限・
 *                                                  電話番号訂正・メール訂正・住所訂正・課金審査状態(pick)
 *  reflectIeulLatestToStatus_ が参照する agg キー : flags / youbi / jikan / contactLimit /
 *                                                  telFix / mailFix / addrFix / kachin
 *    → 01注意点(AA)の noteParts は flags と上記 agg だけで組み立てられ、
 *       「運営コメント原文(P)」「運営コメント要約(Q)」は01のどこからも参照されない。
 *       同様に 顧客名(E) / メール件名(F) / GmailスレッドID(C) も01へ到達しない。
 *    → bestRow は reflect の引数にあるが本体で未使用（受信日時は agg の新しい順pickに効く）。
 *
 *  「要確認理由(U)」も実際には01から参照されない（stopUnconfirmed は
 *  「営業上の対応」の"(要確認)"文字列から立つ）が、要確認の増減は運用判断に直結するため
 *  意図的に保守側へ倒して含める（過剰に再構築する方向＝取りこぼしは起きない）。 */
var IEUL_OPS_IMPACT01_COLS = [
  '受信日時','反響ID','メール種別','課金審査状態','営業上の対応','希望曜日','希望時間',
  '連絡方法制限','電話番号訂正','メール訂正','住所訂正','要確認理由'
];

/** セル値の正規化。null/undefined/空文字・改行コード・全角空白・前後空白の差を吸収する。 */
function ieulOpsNormCell_(v){
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return ieulOpsNormDate_(v);
  var s = String(v);
  s = s.replace(/\r\n/g, '\n').replace(/\r/g, '\n');  // 改行コード統一
  s = s.replace(/　/g, ' ');                       // 全角空白→半角
  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n'); // 行端の空白
  return s.trim();
}

/** 受信日時の正規化。Date型と文字列表現の差で誤判定しないよう「分単位のepochミリ秒」で比較する。 */
function ieulOpsNormDate_(v){
  if (v === null || v === undefined || v === '') return '';
  var t;
  if (v instanceof Date) t = v.getTime();
  else {
    var s = String(v).trim().replace(/-/g, '/');
    if (!s) return '';
    t = new Date(s).getTime();
    if (isNaN(t)) return s;   // 解釈できない文字列はそのまま比較対象にする
  }
  if (isNaN(t)) return '';
  return String(Math.floor(t / 60000) * 60000);  // 秒・ミリ秒の差を無視
}

/** 解析結果recを「列名→値」の平坦なオブジェクトへ変換（V列=最終更新日時は含めない）。 */
function ieulOpsRecToFields_(rec){
  var C = rec.cls;
  return {
    '受信日時': rec.dateStr,
    'GmailメッセージID': rec.mid,
    'GmailスレッドID': rec.tid,
    '反響ID': rec.rid,
    '顧客名': rec.name,
    'メール件名': rec.subject,
    'メール種別': C.kind,
    '課金審査状態': C.kachin,
    '営業上の対応': C.eigyo,
    '希望曜日': C.youbi,
    '希望時間': C.jikan,
    '連絡方法制限': C.contactLimit,
    '電話番号訂正': C.telFix,
    'メール訂正': C.mailFix,
    '住所訂正': C.addrFix,
    '運営コメント原文': C.comment,
    '運営コメント要約': C.summary,
    '要確認理由': rec.needCheck ? rec.reasons.join(' / ') : ''
  };
}

/** 既存行(配列)と解析結果(fields)を業務列で比較し、差分列名の配列を返す（空配列＝変更なし）。 */
function ieulOpsDiffCols_(cm, existingRowVals, fields){
  var diffs = [];
  for (var i = 0; i < IEUL_OPS_DIFF_COLS.length; i++){
    var name = IEUL_OPS_DIFF_COLS[i];
    var c = cm[name];
    if (!c) continue;
    var oldV = existingRowVals[c - 1];
    var newV = fields[name];
    var a, b;
    if (name === '受信日時'){ a = ieulOpsNormDate_(oldV); b = ieulOpsNormDate_(newV); }
    else { a = ieulOpsNormCell_(oldV); b = ieulOpsNormCell_(newV); }
    if (a !== b) diffs.push(name);
  }
  return diffs;
}

/* ============================================================
 * 14へupsert（GmailメッセージID一意・冪等・変更なしは無書込み）
 *   idx   : ieulOpsBuildIndex_ が作る {byMid:{mid:{row,vals}}, lastRow}
 *   batch : ieulOpsNewBatch_ が作る書込みバッファ（呼び出し側で最後にflushする）
 *   戻り値: { row, status:'new'|'changed'|'same', diffs:[列名], impact01:bool }
 * ========================================================== */
function ieulOpsUpsertRow_(sh, cm, idx, rec, batch){
  var width = IEUL_OPS_HEADERS.length;
  var fields = ieulOpsRecToFields_(rec);
  var nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');
  var hit = idx.byMid[rec.mid];

  if (hit){
    var diffs = ieulOpsDiffCols_(cm, hit.vals, fields);
    if (!diffs.length){
      // ★変更なし: シートAPIを一切呼ばない。V列(最終更新日時)も書き換えない。
      return { row: hit.row, status: 'same', diffs: [], impact01: false };
    }
    // 実変更: 業務列 + V列だけを更新（R/S/T=01反映結果は rebuild 側の管理なので触らない）
    var vals = hit.vals.slice();
    Object.keys(fields).forEach(function(name){ var c = cm[name]; if (c) vals[c - 1] = fields[name]; });
    vals[cm['最終更新日時'] - 1] = nowStr;
    hit.vals = vals;
    batch.changed.push({ row: hit.row, vals: vals });
    var impact = diffs.some(function(n){ return IEUL_OPS_IMPACT01_COLS.indexOf(n) >= 0; });
    return { row: hit.row, status: 'changed', diffs: diffs, impact01: impact };
  }

  // 新規: 追記バッファへ貯め、最後に1回のsetValuesでまとめて書く
  var arr = new Array(width).fill('');
  Object.keys(fields).forEach(function(name){ var c = cm[name]; if (c) arr[c - 1] = fields[name]; });
  arr[cm['最終更新日時'] - 1] = nowStr;
  var newRow = idx.nextRow++;
  batch.added.push(arr);
  idx.byMid[rec.mid] = { row: newRow, vals: arr };
  return { row: newRow, status: 'new', diffs: IEUL_OPS_DIFF_COLS.slice(), impact01: true };
}

/** 書込みバッファ */
function ieulOpsNewBatch_(){ return { added: [], changed: [] }; }

/** バッファをまとめてシートへ書く。書くものが無ければシートAPIを一切呼ばない。
 *  idx を渡すと、upsertが返した行番号と実際の追記位置の整合を検証する。
 *  戻り値: { calls, addedStartRow, rowShift } — rowShift!==0 は索引作成後に
 *          他処理が行を追加したことを示す（ロック運用下では0のはず）。 */
function ieulOpsFlushBatch_(sh, cm, batch, idx){
  var width = IEUL_OPS_HEADERS.length;
  var calls = 0, addedStartRow = 0, rowShift = 0;

  // --- 実変更行: 連続行をまとめ、業務列A:Q と U:V の2ブロックだけ書く ---
  // 全幅で書くと R/S/T(01反映結果) を古い値で上書きしてしまうため、意図的に列を分ける。
  if (batch.changed.length){
    var sorted = batch.changed.slice().sort(function(a, b){ return a.row - b.row; });
    var runs = [], cur = null;
    sorted.forEach(function(item){
      if (cur && item.row === cur.end + 1){ cur.end = item.row; cur.items.push(item); }
      else { cur = { start: item.row, end: item.row, items: [item] }; runs.push(cur); }
    });
    var cA = cm['受信日時'], cQ = cm['運営コメント要約'], cU = cm['要確認理由'], cV = cm['最終更新日時'];
    runs.forEach(function(run){
      var n = run.items.length;
      if (cQ >= cA){
        var blockAQ = run.items.map(function(it){ return it.vals.slice(cA - 1, cQ); });
        sh.getRange(run.start, cA, n, cQ - cA + 1).setValues(blockAQ); calls++;
      }
      if (cV >= cU){
        var blockUV = run.items.map(function(it){ return it.vals.slice(cU - 1, cV); });
        sh.getRange(run.start, cU, n, cV - cU + 1).setValues(blockUV); calls++;
      }
    });
  }

  // --- 新規行: 最後に1回だけ追記 ---
  if (batch.added.length){
    // upsert が採番した先頭行（idx.nextRow は採番済みぶん進んでいる）
    var reserved = idx ? (idx.nextRow - batch.added.length) : 0;
    // 実際の追記位置。索引作成後に他処理が行を足していれば後ろにずれる。
    var actual = Math.max(sh.getLastRow() + 1, 2);
    if (reserved && actual !== reserved){
      // 既存行を絶対に踏まないよう、常に「実際の末尾+1」を優先する。
      rowShift = actual - reserved;
      // 採番済みの行番号を実位置へ補正して整合を保つ
      var midsByRow = {};
      Object.keys(idx.byMid).forEach(function(m){ var e = idx.byMid[m]; if (e.row >= reserved) midsByRow[e.row] = m; });
      Object.keys(midsByRow).forEach(function(r){ idx.byMid[midsByRow[r]].row = Number(r) + rowShift; });
      idx.nextRow += rowShift;
    }
    addedStartRow = Math.max(actual, reserved || actual);
    sh.getRange(addedStartRow, 1, batch.added.length, width).setValues(batch.added); calls++;
  }
  return { calls: calls, addedStartRow: addedStartRow, rowShift: rowShift };
}

/* ============================================================
 * 同時実行の排他制御
 *   15分トリガー（scheduledGmailImport 経由）と手動メニューが同時に走り得るため、
 *   14への書込みを DocumentLock で直列化する。
 *   ・親の scheduledGmailImport は ScriptLock を使うので種別が異なり自己デッドロックしない。
 *   ・長時間待たない（自動=3秒 / 手動=15秒）。取得できなければ安全にスキップして記録する。
 * ========================================================== */
var IEUL_OPS_LOCK_MS_AUTO   = 3000;
var IEUL_OPS_LOCK_MS_MANUAL = 15000;

/** ロックを取って fn() を実行。取得できなければ fn を実行せず null を返す（書込み0）。 */
function ieulOpsWithLock_(waitMs, fn){
  var lock = null;
  try { lock = LockService.getDocumentLock(); } catch (e) { lock = null; }
  if (!lock) return fn();               // ロックが使えない環境では従来どおり実行
  if (!lock.tryLock(waitMs == null ? IEUL_OPS_LOCK_MS_AUTO : waitMs)) return null;
  try { return fn(); }
  finally { try { lock.releaseLock(); } catch (e) {} }
}

/** 14全体を1回だけ読み、GmailメッセージID→{行番号, 既存値} の索引を作る。
 *  メール1通ごとのシート検索（find/TextFinder/getRangeの繰り返し）を無くすための要。 */
function ieulOpsBuildIndex_(sh, cm){
  var width = IEUL_OPS_HEADERS.length;
  var last = sh.getLastRow();
  var idx = { byMid: {}, lastRow: last, nextRow: Math.max(last + 1, 2) };
  if (last < 2) return idx;
  var vals = sh.getRange(2, 1, last - 1, Math.max(width, sh.getLastColumn())).getValues();
  var col = cm['GmailメッセージID'];
  for (var i = 0; i < vals.length; i++){
    var id = String(vals[i][col - 1] || '').trim();
    if (!id) continue;
    // 万一の重複は最初の行を正本とし、後続は上書きしない（重複行を新たに作らない）
    if (!idx.byMid[id]) idx.byMid[id] = { row: i + 2, vals: vals[i] };
  }
  return idx;
}

/* ============================================================
 * メイン処理: 指定クエリのメールを14へ取り込む（01反映は rebuild 側で実施）
 * ========================================================== */
function processIeulOperationalEmails_(ss, opts){
  opts = opts || {};
  // 排他制御。取得できなければ何も読まず・書かずにスキップする（他実行が同じ仕事をしている）。
  var waitMs = (opts.lockMs != null) ? opts.lockMs : (opts.forceReflect ? IEUL_OPS_LOCK_MS_MANUAL : IEUL_OPS_LOCK_MS_AUTO);
  var res = ieulOpsWithLock_(waitMs, function(){ return processIeulOperationalEmailsLocked_(ss, opts); });
  if (res === null){
    return { scanned: 0, added: 0, changed: 0, unchanged: 0, needCheck: 0, error: 0, leadNotice: 0,
             impact01: 0, writeCalls: 0, rebuilt: false, ms: 0, skippedByLock: true,
             reflect: { note: 'ロック取得失敗のためスキップ（14・01とも未読・未変更）' } };
  }
  return res;
}

function processIeulOperationalEmailsLocked_(ss, opts){
  opts = opts || {};
  var t0 = new Date().getTime();
  var sh = setupIeulOpsSheet_(ss);
  var cm = ieulOpsColMap_(sh);
  var idx = ieulOpsBuildIndex_(sh, cm);   // ★14は1回だけ読む
  var batch = ieulOpsNewBatch_();

  var extra = opts.query || (opts.newerThanDays ? ('newer_than:' + opts.newerThanDays + 'd') : 'newer_than:30d');
  var q = ieulOpsBuildQuery_(extra);
  var msgs = Array.isArray(opts.apiMessages) ? opts.apiMessages : ieulOpsSearchMessages_(q, opts.max || 200, opts.skipKnown ? idx.byMid : null);

  // added=新規 / changed=実変更 / unchanged=変更なし（従来の「更新」は差分がある分だけを数える）
  var candidateIds = [];
  var stats = { scanned: msgs.length, added: 0, changed: 0, unchanged: 0, needCheck: 0, error: 0, errors: [], leadNotice: 0, impact01: 0, writeCalls: 0 };
  msgs.forEach(function(o){
    try {
      if (Array.isArray(opts.apiMessages)) { o.m.getPlainBody(); o.m.getSubject(); o.m.getFrom(); o.m.getDate(); }
      var rec = ieulOpsParseMessage_(o);
      if (rec.cls.isLeadNotice) stats.leadNotice++;
      var r = ieulOpsUpsertRow_(sh, cm, idx, rec, batch);
      candidateIds.push(rec.mid);
      if (r.status === 'new') stats.added++;
      else if (r.status === 'changed') stats.changed++;
      else stats.unchanged++;
      if (r.impact01) stats.impact01++;
      if (rec.needCheck) stats.needCheck++;
    } catch (e){ if(crmIsQuotaError_(e)) throw e; stats.error++; stats.errors.push('運営通知の本文取得・解析失敗: '+((e&&e.message)||String(e))); }
  });

  // 変更が1件も無ければ setValues は1回も呼ばれない（変更なし行はシートAPIを触らない）
  var flushed = ieulOpsFlushBatch_(sh, cm, batch, idx);
  stats.writeCalls = flushed.calls;
  stats.addedStartRow = flushed.addedStartRow;
  stats.rowShift = flushed.rowShift;

  // 01反映（反響ID単位の最新状態）。
  //   ・opts.noReflect=true … 14の記録だけ行い01を一切触らない（検証用）
  //   ・再構築は「新規あり」または「01へ影響し得る実変更あり」のときだけ。
  //     同じメールを再走査しただけの回は01を一切読まず・書かない（15分トリガーの実行時間短縮）。
  //     手動メニューは forceReflect で常に実行。
  var reflect = { rebuilt: 0, reflected: 0, matched: 0, unmatched: 0, skipped: 0 };
  var needRebuild = !!(opts.forceReflect || stats.added > 0 || stats.impact01 > 0);
  stats.rebuilt = false;
  if (opts.noReflect){
    reflect.note = 'noReflect指定のため01は未変更';
  } else if (needRebuild){
    stats.rebuilt = true;
    try { reflect = rebuildIeulLatestState_(ss); } catch (e) { reflect.error = (e && e.message) || String(e); stats.error++; stats.errors.push(reflect.error); }
  } else {
    reflect.note = '新規0・01影響のある実変更0のため再構築をスキップ（01は未読・未変更）';
  }

  stats.ms = new Date().getTime() - t0;
  stats.query = q;
  stats.reflect = reflect;
  stats.completedIds = (stats.error === 0 && !opts.noReflect) ? candidateIds : [];
  return stats;
}

/* ============================================================
 * 反響ID単位の最新状態を再構築 → 安全に01へ反映
 *   優先: 1.本人キャンセル/連絡不要 2.運営最終審査 3.運営本人確認後の連絡条件
 *         4.審査保留 5.課金除外申請受付 6.初回査定依頼
 *   ・課金状態(H)は営業に反映しない。営業停止は明確指示のみ。
 *   ・14の R(01顧客行)/S(01照合結果)/T(自動反映結果) を更新。
 * ========================================================== */
function ieulOpsKindPriority_(kind, eigyo){
  if (/キャンセル|連絡不要|個人情報削除|当社対応不可|売却済み/.test(kind + eigyo)) return 1;
  if (/審査後課金対象|課金除外承認|審査.*確定/.test(kind)) return 2;
  if (/連絡方法制限|電話可能時間|電話番号誤り|メール不達|住所訂正|所有者との関係|訪問希望/.test(kind)) return 3;
  if (/審査保留/.test(kind)) return 4;
  if (/課金除外申請受付/.test(kind)) return 5;
  if (/査定依頼受付/.test(kind)) return 6;
  return 5; // 既定
}

/* 【2026-07-20 Phase5 A-3手順1 機能フラグ】ScriptProperty 'IEUL_AJ_MATCH_ENABLED'==='true' の時のみ
 * ridToRow に AJ(詳細URL)のdetail番号を照合キーとして追加する。既定(未設定/'false')は false=旧挙動。
 * 有効化すると、AE/AFで照合できなかった反響が detail番号で01へ紐付き、次回の01再構築で運営指示が反映される。 */
function ieulAjMatchEnabled_(){
  try { return PropertiesService.getScriptProperties().getProperty('IEUL_AJ_MATCH_ENABLED') === 'true'; }
  catch (e) { return false; }
}

/* 【2026-07-21 Phase5 純粋判定群 v2】候補収集と最終判断を分離。いずれもシートを書き換えない純粋関数。
 * flag=true(AJ照合)時のみ使用。代表行優先(正式値'代表'のみ)・キー矛盾/別人/別物件/別反響/代表なし/複数はneedsReview。 */

/** 01の代表フラグ(AX)の正式値。'代表'のみ代表・'重複'は非代表・それ以外(空欄/未知)は不定として代表寄せに使わない。 */
var IEUL_REP_FLAG_VALUE_ = '代表';
var IEUL_DUP_FLAG_VALUE_ = '重複';

/** AJ(詳細URL)を分類し、正式host/pathホワイトリストに完全一致した時だけ番号を返す。
 *  正式: https://partner.ieul.jp/detail/<数字>  (末尾 / ? # クエリ許容)。
 *  別ホスト(satei.partners-od.jp/assessments 等)・形式違い・複数・不正は使わない(unsupported/multi/invalid)。 */
function parseIeulAjDetail_(ajRaw){
  var s = String(ajRaw == null ? '' : ajRaw).trim();
  if (!s) return { kind: 'empty', num: null };
  var m = s.match(/^https?:\/\/partner\.ieul\.jp\/detail\/(\d{4,})(?:[\/?#].*)?$/);
  if (m) return { kind: 'ok', num: m[1] };
  // 正式host/detailが複数含まれる場合はmulti、それ以外(別host/別path/不正)はunsupported
  var all = s.match(/partner\.ieul\.jp\/detail\/(\d{4,})/g) || [];
  var nums = []; all.forEach(function(x){ var mm = x.match(/(\d{4,})/); if (mm && nums.indexOf(mm[1]) < 0) nums.push(mm[1]); });
  if (nums.length > 1) return { kind: 'multi', num: null };
  return { kind: 'unsupported', num: null };
}

/** 同一顧客・同一物件か。氏名・正規化電話・物件住所のいずれかが食い違えば別(別人 or 別物件)。片方空欄は不一致にしない。 */
function ieulSameParty_(a, b){
  var pairs = [['name'], ['phone'], ['address']];
  for (var i = 0; i < pairs.length; i++){
    var k = pairs[i][0];
    var v1 = String(a[k] == null ? '' : a[k]).trim(), v2 = String(b[k] == null ? '' : b[k]).trim();
    if (v1 && v2 && v1 !== v2) return false;
  }
  return true;
}

/** 候補収集(純粋): rows=[{rn,ae,af,ajNum,repFlag,ajKind,name,phone,address}] のうち rid にキー一致する行。
 *  各候補は「どのキーで一致したか(keys)」と「その行自身の反響ID(ownAe)」等を保持する。 */
function collectIeulMatchCandidates_(rid, rows){
  var out = [];
  for (var i = 0; i < rows.length; i++){
    var r = rows[i], keys = [];
    if (r.ae && r.ae === rid) keys.push('AE');
    if (r.af && r.af === rid) keys.push('AF');
    if (r.ajNum && r.ajNum === rid) keys.push('AJ');
    if (keys.length) out.push({
      rn: r.rn, keys: keys, repFlag: String(r.repFlag == null ? '' : r.repFlag).trim(),
      ownAe: r.ae || '', ownAf: r.af || '', ownAj: r.ajNum || '', ajKind: r.ajKind || '',
      name: r.name || '', phone: r.phone || '', address: r.address || ''
    });
  }
  return out;
}

/** review分類(純粋): 複数候補時の危険パターンを判定。空categoryなら代表寄せ可。 */
function classifyIeulReview_(rid, cands){
  // 1) 別人 or 別物件(氏名/電話/住所が不一致)
  for (var i = 1; i < cands.length; i++){
    if (!ieulSameParty_(cands[0], cands[i])) return { category: '別人/別物件混在', reason: '候補の氏名/電話/物件住所が不一致' };
  }
  // 2) 異なる反響ID(候補の自前AEが2種以上)＝別反響を潰さない
  var aes = {}; cands.forEach(function(c){ if (c.ownAe) aes[c.ownAe] = 1; });
  if (Object.keys(aes).length > 1) return { category: '別反響混在', reason: '候補が異なる反響IDを持つ(別反響)' };
  // 3) 強いキーの行集合が食い違う(AE/AF/AJを別集合で比較)
  var setOf = function(key){ return cands.filter(function(c){ return c.keys.indexOf(key) >= 0; }).map(function(c){ return c.rn; }).sort(function(a, b){ return a - b; }).join(','); };
  var ae = setOf('AE'), af = setOf('AF'), aj = setOf('AJ');
  var nonEmpty = [ae, af, aj].filter(function(s){ return s !== ''; });
  var allEqual = nonEmpty.every(function(s){ return s === nonEmpty[0]; });
  if (nonEmpty.length >= 2 && !allEqual) return { category: 'キー矛盾', reason: 'AE/AF/AJが別の行集合を指す' };
  // 4) 正式な代表('代表'値のみ)。空欄/未知/重複は代表に数えない。
  var reps = cands.filter(function(c){ return c.repFlag === IEUL_REP_FLAG_VALUE_; });
  if (reps.length === 0) return { category: '代表なし', reason: '複数候補だが正式な代表行(代表)がない' };
  if (reps.length > 1)  return { category: '代表複数', reason: '複数候補に正式な代表行が複数' };
  return { category: '', reason: '' };   // OK: 同一人物・同一物件・同一反響・キー整合・代表1
}

/** 最終判定(純粋・シート非書換): matched/needsReview/unmatched を返す。matched時は matched行のAJ品質も確認する。 */
function decideIeulMatch_(rid, cands){
  var reps = cands.filter(function(c){ return c.repFlag === IEUL_REP_FLAG_VALUE_; });
  var base = { candCount: cands.length, repCount: reps.length,
    candKeys: cands.map(function(c){ return c.rn + ':' + c.keys.join('+'); }).join(' , ') };
  var ajQ = function(rn){ var c = cands.filter(function(x){ return x.rn === rn; })[0]; var k = c ? c.ajKind : ''; return (k === 'multi' || k === 'unsupported') ? k : ''; };
  if (!rid || cands.length === 0) return Object.assign({ result: 'unmatched', row01: 0, matchedKey: '', reviewCategory: '', reviewReason: '', ajQualityReview: '' }, base);
  if (cands.length === 1) return Object.assign({ result: 'matched', row01: cands[0].rn, matchedKey: cands[0].keys.join('+'), reviewCategory: '', reviewReason: '', ajQualityReview: ajQ(cands[0].rn) }, base);
  var rv = classifyIeulReview_(rid, cands);
  if (rv.category) return Object.assign({ result: 'needsReview', row01: 0, matchedKey: '', reviewCategory: rv.category, reviewReason: rv.reason, ajQualityReview: '' }, base);
  // 同一人物・同一物件・同一反響・キー整合・代表1 → 代表へ寄せる（行順の先頭ではなく正式代表行）
  return Object.assign({ result: 'matched', row01: reps[0].rn, matchedKey: '代表寄せ(' + reps[0].keys.join('+') + ')', reviewCategory: '', reviewReason: '', ajQualityReview: ajQ(reps[0].rn) }, base);
}

function rebuildIeulLatestState_(ss){
  var sh = ss.getSheetByName(IEUL_OPS_SHEET);
  if (!sh || sh.getLastRow() < 2) return { rebuilt: 0, reflected: 0, matched: 0, unmatched: 0, skipped: 0 };
  var cm = ieulOpsColMap_(sh);
  var last = sh.getLastRow(), width = IEUL_OPS_HEADERS.length;
  var data = sh.getRange(2, 1, last - 1, width).getValues();

  // 反響ID → その顧客の全メール（新しい順）
  var byRid = {};
  for (var i = 0; i < data.length; i++){
    var row = data[i];
    var rid = String(row[cm['反響ID'] - 1] || '').trim();
    if (!rid) continue;
    (byRid[rid] = byRid[rid] || []).push({ idx: i, row: row });
  }

  // 01を1回読み: 反響ID/顧客選択名(AF)/詳細URL(AJ) → 行
  // 【2026-07-20 Phase5 A-3手順1】照合キーに AJ(詳細URL)のdetail番号を追加。
  //   優先順: AE(反響ID数値) → AF末尾数字 → AJ detail番号。01のデータは書き換えない(読取キーを増やすだけ)。
  //   これにより AE="未対応"/IW-形式 等で AE/AF照合できない反響も detail番号で01へ紐付く。
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var ridToRow = {}, afToRow = {}, d1 = null;
  var COL_DETAIL_URL = 36;                       // AJ列(詳細URL)
  var ajOn = ieulAjMatchEnabled_();              // 機能フラグ(既定false=旧挙動: AJ照合しない)
  if (sh1 && sh1.getLastRow() >= 2){
    d1 = sh1.getRange(2, 1, sh1.getLastRow() - 1, Math.max(COL.customerKey, ajOn ? COL_DETAIL_URL : 32)).getValues();
    for (var r = 0; r < d1.length; r++){
      var id1 = String(d1[r][COL.reactionId - 1] || '').trim(); if (id1) ridToRow[id1] = r + 2;
      var af = String(d1[r][COL.customerKey - 1] || ''); var mm = af.match(/(\d{4,})\s*$/); if (mm && !ridToRow[mm[1]]) ridToRow[mm[1]] = r + 2;
      if (ajOn){ var aj = String(d1[r][COL_DETAIL_URL - 1] || ''); var mj = aj.match(/detail\/(\d{4,})/); if (mj && !ridToRow[mj[1]]) ridToRow[mj[1]] = r + 2; }
    }
  }

  // 【2026-07-21 Phase5 P5-1/P5-2】flag=true時は「候補を全収集してから代表行優先＋review分岐」で判定する。
  //   flag=false時は上の ridToRow(AE/AF・行順先頭) をそのまま使う＝従来挙動を1ビットも変えない。
  var ridDecision = null;
  if (ajOn && d1){
    var COL_REP_FLAG = 50;                                // 代表フラグ=AX(50列)
    var COL_ADDRESS  = (typeof COL !== 'undefined' && COL.address) ? COL.address : 6;
    var normRows = [];
    for (var nr = 0; nr < d1.length; nr++){
      var dr = d1[nr];
      var afRaw2 = String(dr[COL.customerKey - 1] || ''); var afM2 = afRaw2.match(/(\d{4,})\s*$/);
      var ajP = parseIeulAjDetail_(dr[COL_DETAIL_URL - 1]);
      normRows.push({
        rn: nr + 2,
        ae: String(dr[COL.reactionId - 1] || '').trim(),
        af: afM2 ? afM2[1] : '',
        ajNum: ajP.num,                                   // 正式host/path一致時のみ番号(なければnull=AJ照合に使わない)
        ajKind: ajP.kind,                                 // AJ品質(empty/ok/multi/unsupported)
        repFlag: String(dr[COL_REP_FLAG - 1] || '').trim(),   // 代表フラグ実値(代表/重複/空欄)
        name: String(dr[COL.customerName - 1] || '').trim(),
        phone: String(dr[COL.phone - 1] || '').replace(/[^\d]/g, ''),
        address: String(dr[COL_ADDRESS - 1] || '').trim()
      });
    }
    ridDecision = {};
    Object.keys(byRid).forEach(function(rid){
      ridDecision[rid] = decideIeulMatch_(rid, collectIeulMatchCandidates_(rid, normRows));
    });
  }

  // 戻り値の形は従来どおり。needsReviewカウンタは flag=true 時のみ付与する(flag=falseの戻り値をdeepEqualで不変に保つ)。
  var out = { rebuilt: 0, reflected: 0, matched: 0, unmatched: 0, skipped: 0 };
  if (ajOn) out.needsReview = 0;
  var updates = []; // [{idxInData, r01, matchResult, reflectResult}]

  Object.keys(byRid).forEach(function(rid){
    out.rebuilt++;
    var list = byRid[rid];
    // 受信日時の新しい順
    list.sort(function(a, b){
      var da = ieulOpsParseDate_(a.row[cm['受信日時'] - 1]);
      var db = ieulOpsParseDate_(b.row[cm['受信日時'] - 1]);
      return db - da;
    });
    // 最新の「営業に効く指示」を優先度で決定（全メールを走査し最良を選ぶ）
    var best = null, bestScore = 999, bestTime = -1;
    for (var k = 0; k < list.length; k++){
      var rw = list[k].row;
      var kind = String(rw[cm['メール種別'] - 1] || ''), eigyo = String(rw[cm['営業上の対応'] - 1] || '');
      var p = ieulOpsKindPriority_(kind, eigyo);
      var tm = ieulOpsParseDate_(rw[cm['受信日時'] - 1]);
      // 優先度小さいほど強い。同優先度は新しい方。
      if (p < bestScore || (p === bestScore && tm > bestTime)){ best = list[k]; bestScore = p; bestTime = tm; }
    }

    // 01照合（flag=true時は代表優先＋review、flag=false時は従来のridToRow）
    var r01, matchResult, reviewNote = '';
    var decision = ridDecision ? ridDecision[rid] : null;
    if (decision){
      if (decision.result === 'matched'){
        r01 = decision.row01; matchResult = '01一致(行' + r01 + '・' + decision.matchedKey + ')'; out.matched++;
        if (decision.ajQualityReview){ matchResult += ' [AJ_DATA_QUALITY_REVIEW:' + decision.ajQualityReview + ']'; }   // 別キー一致でもAJ品質reviewを保持
      } else if (decision.result === 'needsReview'){
        r01 = 0; out.unmatched++; out.needsReview++;
        matchResult = '要確認(' + decision.reviewCategory + '):候補' + decision.candCount + '/代表' + decision.repCount + '[' + decision.candKeys + ']';
        reviewNote = '要確認のため01反映せず:' + decision.reviewReason;
      } else {
        r01 = 0; matchResult = '01該当なし'; out.unmatched++;
      }
    } else {
      r01 = ridToRow[rid] || 0;
      matchResult = r01 ? ('01一致(行' + r01 + ')') : '01該当なし';
      if (r01) out.matched++; else out.unmatched++;
    }

    // 集約した連絡条件（全メールから最新の非空を採用）
    var agg = ieulOpsAggregateConditions_(list, cm);

    // 反映
    var reflectResult = '';
    if (r01){
      try {
        // d1 は01の一括読み（2行目=index0）。1セルずつ読むと反響ID数×数回のAPI呼び出しになり
        // 実行時間上限に達するため、現在値の参照はこの配列から行う。
        var cur01 = (d1 && d1[r01 - 2]) ? d1[r01 - 2] : null;
        reflectResult = reflectIeulLatestToStatus_(ss, sh1, r01, best ? best.row : null, agg, cm, rid, cur01);
        if (reflectResult && reflectResult.indexOf('反映') >= 0) out.reflected++;
        else out.skipped++;
      } catch (e){ reflectResult = '反映エラー:' + ((e && e.message) || e); }
    } else {
      reflectResult = reviewNote || '01該当なしのため反映せず';   // 要確認は01を一切更新しない(理由を14 T列へ)
      out.skipped++;
    }

    // 14の R/S/T を全該当行へ書き戻し
    list.forEach(function(it){
      updates.push({ dataIdx: it.idx, r01: r01, matchResult: matchResult, reflectResult: reflectResult });
    });
  });

  // 14へ R/S/T を一括反映（R=01顧客行, S=01照合結果, T=自動反映結果 は隣接列なので1回のsetValuesで書く。
  //   行ごとにsetValueすると 行数×3回 のAPI呼び出しとなり実行時間上限に達するため）
  out.writeCalls = 0;
  if (updates.length){
    var colR = cm['01顧客行'], colS = cm['01照合結果'], colT = cm['自動反映結果'];
    if (colS === colR + 1 && colT === colR + 2){
      // 既存値は data（冒頭の一括読み）に入っているので再読み込みしない。
      // 新しいR/S/Tを組み立て、★実際に変わった行だけ・連続範囲にまとめて書く。
      //   以前は毎回 data.length 行ぶんの R:T を丸ごと書き戻していたため、
      //   内容が同一でも再構築のたびに全行書込みが発生していた。
      var newBlock = [], oldBlock = [];
      for (var bi = 0; bi < data.length; bi++){
        oldBlock.push([data[bi][colR - 1], data[bi][colS - 1], data[bi][colT - 1]]);
        newBlock.push([data[bi][colR - 1], data[bi][colS - 1], data[bi][colT - 1]]);
      }
      updates.forEach(function(u){
        newBlock[u.dataIdx][0] = u.r01 || '';
        newBlock[u.dataIdx][1] = u.matchResult;
        newBlock[u.dataIdx][2] = u.reflectResult;
      });
      var norm3 = function(t){ return t.map(function(v){ return ieulOpsNormCell_(v); }).join(''); };
      var dirty = [];
      for (var di = 0; di < newBlock.length; di++){
        if (norm3(newBlock[di]) !== norm3(oldBlock[di])) dirty.push(di);
      }
      // 連続する行をまとめて1回のsetValuesにする
      var run = null, runs = [];
      dirty.forEach(function(di){
        if (run && di === run.end + 1) run.end = di;
        else { run = { start: di, end: di }; runs.push(run); }
      });
      runs.forEach(function(rn){
        var n = rn.end - rn.start + 1;
        sh.getRange(rn.start + 2, colR, n, 3).setValues(newBlock.slice(rn.start, rn.end + 1));
        out.writeCalls++;
      });
      out.dirtyRows = dirty.length;
    } else {
      updates.forEach(function(u){
        var rowNum = u.dataIdx + 2;
        try {
          sh.getRange(rowNum, colR).setValue(u.r01 || '');
          sh.getRange(rowNum, colS).setValue(u.matchResult);
          sh.getRange(rowNum, colT).setValue(u.reflectResult);
          out.writeCalls += 3;
        } catch (e) {}
      });
    }
  }
  return out;
}

function ieulOpsParseDate_(v){
  if (v instanceof Date) return v.getTime();
  var d = new Date(String(v || '').replace(/-/g, '/'));
  return isNaN(d.getTime()) ? 0 : d.getTime();
}

/** 同一反響IDの全メールから、連絡条件・訂正・営業シグナルを集約。
 *   条件系は新しい順で最初の非空を採用。営業シグナルは全メール横断でOR。 */
function ieulOpsAggregateConditions_(sortedNewestFirst, cm){
  var pick = function(colName){
    for (var i = 0; i < sortedNewestFirst.length; i++){
      var v = String(sortedNewestFirst[i].row[cm[colName] - 1] || '').trim();
      if (v) return v;
    }
    return '';
  };
  var flags = {
    cancel: false, noContact: false, closeArea: false, personalDelete: false, sold: false,
    stopUnconfirmed: false,
    phoneWrongDefinite: false, phoneWrongPossible: false, mailFail: false,
    waitingCustomer: false, waitingDocs: false
  };
  var kinds = {};
  for (var i = 0; i < sortedNewestFirst.length; i++){
    var row = sortedNewestFirst[i].row;
    var k = String(row[cm['メール種別'] - 1] || ''), e = String(row[cm['営業上の対応'] - 1] || '');
    var ke = k + '|' + e;
    if (k) kinds[k] = 1;
    // 「(要確認)」付きは根拠が曖昧＝01へ自動反映しない。14には停止候補として残す。
    if (/要確認/.test(e)) flags.stopUnconfirmed = true;
    else if (/本人キャンセル|^キャンセル/.test(ke) || e === 'キャンセル') flags.cancel = true;
    if (/今後の連絡不要/.test(k) || e === '連絡不要') flags.noContact = true;
    if (/当社対応不可/.test(ke)) flags.closeArea = true;
    if (/売却済み・他社決着/.test(k) || e === '売却済み') flags.sold = true;
    if (/個人情報削除/.test(ke)) flags.personalDelete = true;
    if (/電話番号誤り(?!の可能性)/.test(k) || e.indexOf('架電対象外(番号誤り)') >= 0) flags.phoneWrongDefinite = true;
    if (/電話番号誤りの可能性/.test(k) || e.indexOf('メール優先(番号誤り') >= 0) flags.phoneWrongPossible = true;
    if (/メール不達/.test(k)) flags.mailFail = true;
    if (/顧客からの連絡待ち/.test(ke)) flags.waitingCustomer = true;
    if (/資料準備待ち/.test(ke)) flags.waitingDocs = true;
  }
  return {
    youbi: pick('希望曜日'), jikan: pick('希望時間'), contactLimit: pick('連絡方法制限'),
    telFix: pick('電話番号訂正'), mailFix: pick('メール訂正'), addrFix: pick('住所訂正'),
    kachin: pick('課金審査状態'), flags: flags, kinds: Object.keys(kinds)
  };
}

/* ============================================================
 * 01への安全反映（1顧客ぶん）
 *   best.row = 最優先メール行 / agg = 集約連絡条件
 *   戻り値: 反映内容の文字列（"変更なし" も明示）
 * ========================================================== */
function reflectIeulLatestToStatus_(ss, sh1, r01, bestRow, agg, cm, rid, cur01){
  if (!sh1 || !r01) return '01該当なし';
  var applied = [], skipped = [];
  var F = agg.flags || {};

  // 現在の01値。cur01（呼び出し側の一括読み配列の該当行）があればAPI呼び出しを増やさずに参照する。
  var g1 = function(col){
    if (cur01 && cur01.length >= col) return cur01[col - 1];
    return sh1.getRange(r01, col).getValue();
  };
  var curCall   = String(g1(COL.callStatus) || '').trim();       // J(10)通電状況
  var curStatus = String(g1(COL.currentStatus) || '').trim();    // N(14)現在ステータス
  var curCaution= String(g1(COL.caution) || '');                 // AA(27)注意点
  var STOP = ['連絡不要', '対応終了', '売却済み', '媒介取得済み', 'キャンセル', '追客停止'];
  var isStopped = STOP.indexOf(curStatus) >= 0;

  // ---- 営業停止系（明確なキャンセル/連絡不要/当社対応不可のみハード反映。個人情報削除は要確認扱いで停止しない） ----
  // 営業停止は「本人キャンセル / 今後の連絡不要 / 個人情報削除依頼 / 当社対応不可」の明確な指示のみ。
  // 課金審査状態（課金除外承認・審査後課金対象）は営業状態に一切影響させない。
  var hardStop = F.cancel ? 'キャンセル'
               : (F.noContact ? '連絡不要'
               : (F.personalDelete ? '連絡不要'
               : (F.sold ? '売却済み'
               : (F.closeArea ? '対応終了' : ''))));
  if (hardStop){
    if (isStopped){
      skipped.push('既に停止(' + curStatus + ')のため営業状態は上書きせず注意点のみ追記');
    } else {
      sh1.getRange(r01, COL.currentStatus).setValue(hardStop); applied.push('現在ステータス→' + hardStop);
      if (hardStop === '連絡不要' && curCall !== '着信拒否' && curCall !== '番号誤り'){
        sh1.getRange(r01, COL.callStatus).setValue('連絡不要'); applied.push('通電状況→連絡不要');
      }
      try { sh1.getRange(r01, COL.nextActionContent).setValue('（イエウール運営:' + hardStop + 'のため追客停止）'); applied.push('次回内容→停止'); } catch (e) {}
    }
  }

  // ---- 電話番号誤り（明確な場合のみ通電状況をハード変更。「可能性」は注意点表示のみ） ----
  if (F.phoneWrongDefinite){
    if (curCall === '番号誤り' || curCall === '着信拒否'){
      skipped.push('通電状況は既に' + curCall + 'のため据え置き');
    } else {
      sh1.getRange(r01, COL.callStatus).setValue('番号誤り'); applied.push('通電状況→番号誤り');
    }
    if (agg.telFix){
      var d = agg.telFix.replace(/[^0-9]/g, '');
      if (d.length >= 10 && d.length <= 11){ try { sh1.getRange(r01, COL.phone).setValue(agg.telFix).setNumberFormat('@'); applied.push('電話番号訂正→' + agg.telFix); } catch (e) {} }
    }
    // 【2026-07-21】推奨連絡手段(X)を「メールのみ」に確定（メール宛先なしは要確認）。冪等（相違時のみ書込み）。
    var wnX = canonicalContactMethodLabel_(/@/.test(String(g1(COL.email) || '')));   // 「メールのみ」/「要確認」
    if (String(g1(COL.contactMethod) || '') !== wnX){ try { sh1.getRange(r01, COL.contactMethod).setValue(wnX); applied.push('推奨連絡手段→' + wnX); } catch (e) {} }
  }

  // ---- メール不達（アドレス推測しない・正しいアドレス明記時のみ更新） ----
  if (F.mailFail && agg.mailFix && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(agg.mailFix)){
    try { sh1.getRange(r01, COL.email).setValue(agg.mailFix); applied.push('メール訂正→' + agg.mailFix); } catch (e) {}
  }

  // ---- 住所訂正（反響ID完全一致＋明記時のみ） ----
  if (agg.addrFix && agg.addrFix.length >= 6){
    var curAddr = String(g1(COL.address) || '');
    if (curAddr !== agg.addrFix){
      try { sh1.getRange(r01, COL.address).setValue(agg.addrFix); applied.push('住所訂正: ' + curAddr + ' → ' + agg.addrFix); } catch (e) {}
    }
  }

  // ---- 注意点(caution=AA=27) に運営条件サマリを冪等追記（02本日/翌日M列・03へ自動表示） ----
  var noteParts = [];
  if (F.cancel) noteParts.push('🔴キャンセル(イエウール運営)');
  else if (F.noContact) noteParts.push('🔴連絡不要(イエウール運営)');
  else if (F.closeArea) noteParts.push('🔴当社対応不可(イエウール運営)');
  else if (F.sold) noteParts.push('🔴売却済み・他社決着(イエウール運営)');
  if (F.personalDelete) noteParts.push('🔴個人情報削除依頼→営業停止(自社対応の可否は要確認)');
  if (F.phoneWrongDefinite) noteParts.push('🔴架電不可(電話番号誤り)');
  else if (F.phoneWrongPossible) noteParts.push('🟡電話番号誤りの可能性・メール優先');
  if (F.stopUnconfirmed && !F.cancel && !F.noContact && !F.closeArea && !F.sold && !F.personalDelete){
    noteParts.push('🟡営業停止の可能性(根拠が課金ルール文脈のため要確認・自動停止していません)');
  }
  if (F.mailFail) noteParts.push('🟡メール不可・電話/SMS優先');
  if (F.waitingCustomer) noteParts.push('🟡顧客からの連絡待ち(積極架電停止)');
  if (F.waitingDocs) noteParts.push('🟡資料準備待ち(積極架電停止)');
  if (agg.contactLimit) noteParts.push('🟡連絡:' + agg.contactLimit);
  if (agg.youbi || agg.jikan) noteParts.push('🟡電話可:' + [agg.youbi, agg.jikan].filter(String).join(' '));
  if (agg.kachin) noteParts.push('🔵課金審査:' + agg.kachin);
  var summary = noteParts.join(' / ');
  var newCaution = ieulOpsUpdateCautionBlock_(curCaution, summary);
  if (newCaution !== curCaution){ try { sh1.getRange(r01, COL.caution).setValue(newCaution); applied.push('注意点更新'); } catch (e) {} }

  var msg = applied.length ? ('反映: ' + applied.join(' / ')) : '変更なし';
  if (skipped.length) msg += ' ／ 据置: ' + skipped.join(' / ');
  return msg;
}

/** 注意点内の【イエウール運営】管理ブロックを冪等に置換（重複追記しない） */
function ieulOpsUpdateCautionBlock_(existing, summary){
  var base = String(existing || '');
  // 既存の管理ブロック（目印〜行末/文字列末）を除去
  var re = new RegExp(ieulOpsEscapeRe_(IEUL_OPS_MARK) + '[^\\n]*', 'g');
  base = base.replace(re, '').replace(/\s+$/,'').replace(/^\s+/, '');
  if (!summary) return base;
  var block = IEUL_OPS_MARK + summary;
  return base ? (base.replace(/\s+$/,'') + '\n' + block) : block;
}
function ieulOpsEscapeRe_(s){ return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/* ============================================================
 * バックフィル（過去メールの全件取込・カーソルで自動再開）
 *   Gmail検索は before: を進めて古い方向へページ送り。
 *   1回で処理しきれない場合は before カーソルを ScriptProperties に保存し、次回続行。
 * ========================================================== */
function backfillIeulOperationalEmails_(ss, opts){
  opts = opts || {};
  var waitMs = (opts.lockMs != null) ? opts.lockMs : IEUL_OPS_LOCK_MS_MANUAL;
  var res = ieulOpsWithLock_(waitMs, function(){ return backfillIeulOperationalEmailsLocked_(ss, opts); });
  if (res === null){
    return { scanned: 0, added: 0, changed: 0, unchanged: 0, impact01: 0, writeCalls: 0, rebuilt: false,
             needCheck: 0, rounds: 0, cursor: '', done: false, oldest: '', skippedByLock: true,
             reflect: { note: 'ロック取得失敗のためスキップ（14・01とも未読・未変更）' } };
  }
  return res;
}

function backfillIeulOperationalEmailsLocked_(ss, opts){
  opts = opts || {};
  var props = PropertiesService.getScriptProperties();
  var sh = setupIeulOpsSheet_(ss);
  var cm = ieulOpsColMap_(sh);
  var idx = ieulOpsBuildIndex_(sh, cm);   // ★14は1回だけ読む
  var batch = ieulOpsNewBatch_();

  var beforeCursor = props.getProperty(IEUL_OPS_PROP_CURSOR) || ''; // '' なら最新から
  var totalAdded = 0, totalChanged = 0, totalUnchanged = 0, totalImpact = 0, totalScanned = 0, rounds = 0, needCheck = 0;
  var oldestDate = null;
  // 1実行あたりの上限（タイムアウト回避）。呼び出し側で更に小さくできる。
  // ※Webアプリ経由の実行は上限が短いため、外側から maxRounds=1 で刻んで呼ぶ運用も可能。
  var BATCH_THREADS = opts.batchThreads || 40;
  var MAX_ROUNDS    = opts.maxRounds    || 8;

  for (var round = 0; round < MAX_ROUNDS; round++){
    var extra = beforeCursor ? ('before:' + beforeCursor) : '';
    var q = ieulOpsBuildQuery_(extra);
    var msgs = ieulOpsSearchMessages_(q, BATCH_THREADS * 5);
    if (!msgs.length) { props.setProperty(IEUL_OPS_PROP_DONE, '1'); break; }
    rounds++;
    totalScanned += msgs.length;
    var minTime = Infinity;
    msgs.forEach(function(o){
      try {
        var rec = ieulOpsParseMessage_(o);
        var r = ieulOpsUpsertRow_(sh, cm, idx, rec, batch);
        if (r.status === 'new') totalAdded++;
        else if (r.status === 'changed') totalChanged++;
        else totalUnchanged++;
        if (r.impact01) totalImpact++;
        if (rec.needCheck) needCheck++;
        var tm = rec.dateObj ? rec.dateObj.getTime() : Infinity;
        if (tm < minTime) minTime = tm;
      } catch (e) {}
    });
    if (minTime === Infinity) { props.setProperty(IEUL_OPS_PROP_DONE, '1'); break; }
    oldestDate = new Date(minTime);
    // 次のカーソル = 最古メールの前日（重複は msgId で吸収）
    var nextBefore = Utilities.formatDate(new Date(minTime + 24 * 3600 * 1000), 'Asia/Tokyo', 'yyyy/MM/dd');
    // 進捗が無い（同じ日で止まる）場合は1日引く
    if (nextBefore === beforeCursor) nextBefore = Utilities.formatDate(new Date(minTime - 24 * 3600 * 1000), 'Asia/Tokyo', 'yyyy/MM/dd');
    beforeCursor = nextBefore;
    props.setProperty(IEUL_OPS_PROP_CURSOR, beforeCursor);
    // このバッチがしきい値未満なら、もう古いメールは尽きた可能性が高い
    if (msgs.length < BATCH_THREADS){ props.setProperty(IEUL_OPS_PROP_DONE, '1'); break; }
  }

  // 貯めた新規・実変更をまとめて書き出す（変更が無ければシートAPIは呼ばれない）
  var writeCalls = ieulOpsFlushBatch_(sh, cm, batch, idx).calls;

  // 反映（反響ID単位）。opts.noReflect=true なら01を一切触らない。
  //   新規0・01影響のある実変更0のときは01を読まない（再走査だけの回で01を触らない）。
  var reflect = {};
  var needRebuild = !!(opts.forceReflect || totalAdded > 0 || totalImpact > 0);
  if (opts.noReflect){
    reflect.note = 'noReflect指定のため01は未変更';
  } else if (needRebuild){
    try { reflect = rebuildIeulLatestState_(ss); } catch (e) { reflect.error = (e && e.message) || e; }
  } else {
    reflect.note = '新規0・01影響のある実変更0のため再構築をスキップ（01は未読・未変更）';
  }

  return {
    scanned: totalScanned, added: totalAdded, changed: totalChanged, unchanged: totalUnchanged,
    impact01: totalImpact, writeCalls: writeCalls, rebuilt: needRebuild && !opts.noReflect,
    needCheck: needCheck,
    rounds: rounds, cursor: beforeCursor, done: props.getProperty(IEUL_OPS_PROP_DONE) === '1',
    oldest: oldestDate ? Utilities.formatDate(oldestDate, 'Asia/Tokyo', 'yyyy/MM/dd') : '', reflect: reflect
  };
}

/* ============================================================
 * 既存 scheduledGmailImport から呼ぶ相乗りフック（失敗しても全体を止めない）
 * ========================================================== */
function ieulOpsAutoHook_(){
  try {
    // 【2026-09-09 Gmail日次上限対策】重い運営メール再解析は1時間に1回だけ実行。
    // 新規査定依頼の取込は従来どおり15分おきのため、顧客登録の速さは落とさない。
    var autoNowMs = new Date().getTime();
    var autoProps = PropertiesService.getScriptProperties();
    var quotaUntil=Number(autoProps.getProperty('AUTOIMPORT_GMAIL_QUOTA_BACKOFF_UNTIL')||0);
    if(quotaUntil>autoNowMs) return {error:'Gmail利用上限の待機中',cooldown:true};
    var lastAutoAt = Number(autoProps.getProperty('IEUL_OPS_LAST_AUTO_AT') || 0);
    if (lastAutoAt && autoNowMs - lastAutoAt < 50 * 60 * 1000){
      return { scanned:0, added:0, changed:0, unchanged:0, needCheck:0, error:0, throttled:true, ms:0, reflect:{ note:'Gmail上限対策のため前回から50分未満はスキップ' } };
    }
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    // 15分おきの自動取込に相乗りするため軽量設定。取りこぼしはメッセージID一意のupsertで
    // 次回以降に自動回収され、全件再監査はメニューから実行できる。
    var stats = processIeulOperationalEmails_(ss, { newerThanDays: 3, max: 40, skipKnown: true });
    if(!stats.error && !stats.skippedByLock) autoProps.setProperty('IEUL_OPS_LAST_AUTO_AT', String(autoNowMs));
    try {
      var sh = ss.getSheetByName(AUTOIMPORT_LOG_SHEET);
      if (sh){
        // 走査/新規/実変更/変更なし/要確認/01再構築有無/01反映/処理時間/エラー を分けて記録する。
        if (stats.skippedByLock){
          sh.appendRow([
            Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm'),
            'イエウール運営メール処理',
            'ロック取得失敗のためスキップ（14・01とも未読・未変更・書込0）'
          ]);
          return stats;
        }
        sh.appendRow([
          Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm'),
          'イエウール運営メール処理',
          '走査' + stats.scanned + ' 新規' + stats.added + ' 実変更' + stats.changed + ' 変更なし' + stats.unchanged +
          ' 要確認' + stats.needCheck +
          ' 再構築' + (stats.rebuilt ? 'あり' : 'なし') +
          ' 反映' + (stats.reflect && stats.reflect.reflected != null ? stats.reflect.reflected : '-') +
          ' 一致' + (stats.reflect && stats.reflect.matched != null ? stats.reflect.matched : '-') +
          ' エラー' + stats.error + ' ' + stats.ms + 'ms'
        ]);
      }
    } catch (eLog) {}
    return stats;
  } catch (e){
    try { Logger.log('ieulOpsAutoHook_ 失敗: ' + ((e && e.message) || e)); } catch (_) {}
    return { error: (e && e.message) || String(e) };
  }
}

/* ============================================================
 * メニュー用ラッパー
 * ========================================================== */
function ieulOpsProcessNew(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var st = processIeulOperationalEmails_(ss, { newerThanDays: 30, max: 200, forceReflect: true });
  if (st.skippedByLock){ ss.toast('他の処理が実行中のため中止しました（14・01とも未変更）。少し待って再実行してください。', 'イエウール管理', 8); return; }
  ss.toast('イエウール新着処理: 走査' + st.scanned + ' 新規' + st.added + ' 実変更' + st.changed + ' 変更なし' + st.unchanged +
           ' 要確認' + st.needCheck + ' / 01反映' + (st.reflect && st.reflect.reflected) + '件 ' + st.ms + 'ms',
           'イエウール管理', 8);
}
function ieulOpsFullReaudit(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var props = PropertiesService.getScriptProperties();
  props.deleteProperty(IEUL_OPS_PROP_CURSOR); props.deleteProperty(IEUL_OPS_PROP_DONE);
  var st = backfillIeulOperationalEmails_(ss);
  if (st.skippedByLock){ ss.toast('他の処理が実行中のため中止しました（14・01とも未変更）。', 'イエウール管理', 8); return; }
  ss.toast('イエウール全件再監査(1バッチ): 走査' + st.scanned + ' 新規' + st.added + ' 実変更' + st.changed +
           ' 変更なし' + st.unchanged + ' done=' + st.done + ' / 続きは再実行', 'イエウール管理', 10);
}
function ieulOpsBackfillContinue(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var st = backfillIeulOperationalEmails_(ss);
  if (st.skippedByLock){ ss.toast('他の処理が実行中のため中止しました（14・01とも未変更）。', 'イエウール管理', 8); return; }
  ss.toast('イエウール バックフィル継続: 走査' + st.scanned + ' 新規' + st.added + ' done=' + st.done +
           ' cursor=' + st.cursor, 'イエウール管理', 10);
}
function ieulOpsRebuildLatest(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  // 15分トリガーの取込と同じDocumentLockを通す（rebuildは14のR:Tと01へ書くため）。
  var r = ieulOpsWithLock_(IEUL_OPS_LOCK_MS_MANUAL, function(){ return rebuildIeulLatestState_(ss); });
  if (r === null){ ss.toast('他の処理が実行中のため中止しました（14・01とも未変更）。', 'イエウール管理', 8); return; }
  ss.toast('最新状態を再構築: 反響ID' + r.rebuilt + ' 一致' + r.matched + ' 反映' + r.reflected + ' 該当なし' + r.unmatched, 'イエウール管理', 8);
}
function ieulOpsOpenNeedCheck(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(IEUL_OPS_SHEET);
  if (!sh){ ss.toast('14シートがありません', 'イエウール管理', 5); return; }
  ss.setActiveSheet(sh);
  ss.toast('14の「要確認理由」列に値がある行を確認してください（フィルタ推奨）', 'イエウール管理', 8);
}
function ieulOpsReprocessSelected(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getActiveSheet();
  if (sh.getName() !== IEUL_OPS_SHEET){ ss.toast('14シートで対象行を選択してください', 'イエウール管理', 6); return; }
  var rng = sh.getActiveRange();
  var startRow = rng.getRow(), n = rng.getNumRows();
  // 15分トリガーの取込と同じDocumentLockを通す（この関数も14へ書き、01再構築を呼ぶため）。
  var out = ieulOpsWithLock_(IEUL_OPS_LOCK_MS_MANUAL, function(){
    return ieulOpsReprocessSelectedLocked_(ss, sh, startRow, n);
  });
  if (out === null){ ss.toast('他の処理が実行中のため中止しました（14・01とも未変更）。', 'イエウール管理', 8); return; }
  ss.toast('選択行を再処理: ' + out.reproc + '件（実変更' + out.changed + ' / 変更なし' + out.same + '）', 'イエウール管理', 6);
}

function ieulOpsReprocessSelectedLocked_(ss, sh, startRow, n){
  var cm = ieulOpsColMap_(sh);
  var idx = ieulOpsBuildIndex_(sh, cm);   // ★14は1回だけ読む（行ごとのgetRange反復をしない）
  var batch = ieulOpsNewBatch_();
  // 行番号→メッセージID の逆引きを1回だけ作る（行ごとにgetRangeを呼ばないため）
  var rowToMid = {};
  Object.keys(idx.byMid).forEach(function(m){ rowToMid[idx.byMid[m].row] = m; });
  var reproc = 0, changed = 0, same = 0, impact = 0;
  for (var r = startRow; r < startRow + n; r++){
    if (r < 2) continue;
    var mid = rowToMid[r] || '';
    if (!mid) continue;
    try {
      var msg = GmailApp.getMessageById(mid);
      var th = msg.getThread();
      var rec = ieulOpsParseMessage_({ m: msg, th: th });
      var res = ieulOpsUpsertRow_(sh, cm, idx, rec, batch);
      // 人による再処理でも、解析結果が変わった行だけを更新する（変更なしはV列も触らない）
      if (res.status === 'changed') changed++; else if (res.status === 'same') same++;
      if (res.impact01) impact++;
      reproc++;
    } catch (e) {}
  }
  ieulOpsFlushBatch_(sh, cm, batch, idx);
  // ロックは呼び出し側(ieulOpsWithLock_)が保持しているので、ここでは取り直さない（二重取得の回避）
  if (changed > 0 || impact > 0){ try { rebuildIeulLatestState_(ss); } catch (e) {} }
  return { reproc: reproc, changed: changed, same: same, impact: impact };
}

/* 2026-07-19: �ۋ��R����Ԃ̓X�e�[�^�X�s�u�������u�����v�X�e�[�^�X�ɕύX����܂����v�𐳖{�Ƃ��Ĕ��肷��B */
