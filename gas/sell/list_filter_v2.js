/* ============================================================
 * list_filter_v2.js — 02本日/翌日対応リスト 抽出条件V2（2026-07-04 承認仕様・新設）
 *
 * 【目的】02リストに「今日対応すべきでない顧客」（連絡不要・対応終了・売却済み・
 *         媒介取得済み等）が出てしまう問題の修正。
 *         原因: 現行FILTERは P(次回対応日)/T(対応状態)/アラート枠しか見ておらず、
 *         N(現在ステータス)・J(通電状況)の停止系ステータスを除外していない
 *         （03を経由せずインポート/手動でNだけ変わった顧客が素通りする）。
 *
 * 【V2で追加する除外条件（2026-07-04 ユーザー承認・完全一致+TRIM・部分一致不使用）】
 *   - N列(現在ステータス)が次と完全一致: 連絡不要 / 対応終了 / 売却済み / 媒介取得済み /
 *     キャンセル / 追客停止
 *   - J列(通電状況)が「連絡不要」
 *   ※長期追客・見送り・他社進行中・訪問査定予定は完全除外しない（現行どおり
 *     P<=今日なら表示・P未来なら非表示。12_見送り・長期追客ルールの運用と整合）。
 *   ※アラート枠(初動漏れ確認/除外申請確認)は維持。除外条件は全体に掛かるため、
 *     停止系ステータスの顧客はアラート経由でも出なくなる。
 *
 * 【設計方針】
 *   - 既存 setupListFormulas / setOneListFormula_ は一切変更しない（コピー+条件追加）。
 *   - ロールバック: 既存 setupListFormulas() を1回実行すれば従来数式に完全復帰。
 *   - 現行からの意図的な省略（安全のため）:
 *       ヘッダー行の再書込なし（既存ヘッダーをそのまま使用・文言不変更）
 *       setupTodoJumpColumn_ 呼び出しなし（P列チェックボックス300個に一切触れない）
 *   - 書込はスピル領域 A2:O のクリアと A2 への数式設定のみ（数式差し替えに必要な最小限）。
 *
 * 実行はエディタから: runListFilterV2WithBackup_20260704（推奨・1シートずつバックアップ+検証つき）
 *   ※setupListFormulasV2 は両シート一括差し替え（ロールバック検証等の手動用途）。通常はランナーを使う。
 * ========================================================== */

/** V2除外ステータス一覧（N列・TRIM完全一致） */
const LIST_V2_EXCLUDE_STATUSES = ['連絡不要', '対応終了', '売却済み', '媒介取得済み', 'キャンセル', '追客停止'];

/* ============================================================
 * 安全ランナー: 1シートずつ「スナップショット→バックアップ→V2適用→検証→ログ」
 *   （2026-07-04 修正仕様: setupListFormulasV2() は呼ばない。
 *     setOneListFormulaV2_ をシート単位で呼び、02本日がNGなら
 *     02翌日は【未変更のまま】throw で停止する）
 *   検証（シートごと・適用直後）:
 *     ①消えた行が全件「N∈除外6種 または J=連絡不要」であること
 *     ②残存行に除外対象が0件であること
 *     ③A2がV2数式（除外条件入り）になっていること
 *   1つでもNGなら throw（エラー文に詳細とバックアップ名を含む）→以降のシートへ進まない。
 * ========================================================== */
function runListFilterV2WithBackup_20260704(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  try { ss.setSpreadsheetTimeZone('Asia/Tokyo'); } catch(e){}
  const stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  const TARGETS = [
    { sheet: SHEET_TODAY, label: '02本日対応リスト', mode: 'today' },
    { sheet: SHEET_NEXT,  label: '02翌日対応リスト', mode: 'next' }
  ];
  const isExcluded = function(nVal, jVal){
    const n = String(nVal == null ? '' : nVal).trim();
    const j = String(jVal == null ? '' : jVal).trim();
    return LIST_V2_EXCLUDE_STATUSES.indexOf(n) >= 0 || j === '連絡不要';
  };
  // 02の列: B(2)=顧客選択名 / F(6)=通電状況(01のJ由来) / H(8)=現在ステータス(01のN由来)
  const snap = function(sh){
    const last = Math.max(sh.getLastRow(), 2);
    const vals = sh.getRange(2, 1, last - 1, 15).getDisplayValues();
    return vals.filter(function(r){ return String(r[1] || '').trim() !== ''; })
      .map(function(r){ return { key: String(r[1]).trim(), j: String(r[5] || '').trim(), n: String(r[7] || '').trim() }; });
  };

  const report = [];
  // 1シートずつ完結させる（前のシートがOKになるまで次のシートには一切触れない）
  for (let i = 0; i < TARGETS.length; i++){
    const t = TARGETS[i];
    const sh = ss.getSheetByName(t.sheet);
    if (!sh) throw new Error('[V2ランナー停止] シートが見つかりません: ' + t.sheet + '（以降のシートは未変更）');

    // 1) 適用前スナップショット
    const before = snap(sh);

    // 2) バックアップ作成（このシートのみ）
    const backupName = '99_' + t.label + '_抽出改善前バックアップ_' + stamp;
    if (ss.getSheetByName(backupName)) throw new Error('[V2ランナー停止] 同名バックアップが既に存在: ' + backupName + '（' + t.sheet + 'は未変更）');
    sh.copyTo(ss).setName(backupName);

    // 3) このシートだけV2数式に差し替え（setupListFormulasV2 は呼ばない）
    setOneListFormulaV2_(ss, t.sheet, t.mode);
    SpreadsheetApp.flush();

    // 4) 適用後検証
    const after = snap(sh);
    const afterKeys = {};
    after.forEach(function(r){ afterKeys[r.key] = true; });
    // ①消えた行の全件が除外対象か
    const removed = before.filter(function(r){ return !afterKeys[r.key]; });
    const badRemoved = removed.filter(function(r){ return !isExcluded(r.n, r.j); });
    if (badRemoved.length > 0){
      throw new Error('[V2ランナー停止][' + t.sheet + '] 除外対象でない行が消えています(' + badRemoved.length + '件, 例:N=' +
        badRemoved[0].n + '/J=' + badRemoved[0].j + ')。バックアップ ' + backupName + ' から復元検討。以降のシートは未変更。');
    }
    // ②残存行に除外対象が0件か
    const badRemain = after.filter(function(r){ return isExcluded(r.n, r.j); });
    if (badRemain.length > 0){
      throw new Error('[V2ランナー停止][' + t.sheet + '] 除外対象が残存しています(' + badRemain.length + '件, 例:N=' +
        badRemain[0].n + '/J=' + badRemain[0].j + ')。バックアップ=' + backupName + '。以降のシートは未変更。');
    }
    // ③A2がV2数式か
    const f = sh.getRange('A2').getFormula();
    if (f.indexOf('$N$2:$N)<>"連絡不要"') < 0 || f.indexOf('$J$2:$J)<>"連絡不要"') < 0){
      throw new Error('[V2ランナー停止][' + t.sheet + '] A2数式に除外条件が見当たりません。バックアップ=' + backupName + '。以降のシートは未変更。');
    }

    // 5) OK→結果ログ（シートごとに即時記録。ここまで来た場合のみ次のシートへ進む）
    const line = t.sheet + ': OK（前' + before.length + '行→後' + after.length + '行 / 除外' + removed.length +
      '行[' + removed.map(function(r){ return r.n + (r.j === '連絡不要' ? '(J連絡不要)' : ''); }).join(',') +
      '] は全件が停止ステータス該当 / 残存に除外対象0件 / A2=V2数式 / バックアップ=' + backupName + '）';
    report.push(line);
    listV2Log_(ss, stamp, line);
    ss.toast((i + 1) + '/2 完了: ' + t.sheet, 'V2ランナー', 5);
  }

  ss.toast('02本日・02翌日ともOK（検証済み）', 'V2ランナー 完了', 10);
  return report;
}

/** 検証結果ログ（99_抽出改善V2結果_一時 に追記。対象シートには書かない） */
function listV2Log_(ss, stamp, line){
  let sh = ss.getSheetByName('99_抽出改善V2結果_一時');
  if (!sh) sh = ss.insertSheet('99_抽出改善V2結果_一時');
  sh.getRange(sh.getLastRow() + 1, 1, 1, 2).setValues([[stamp, line]]);
}

/** 02本日/翌日の抽出数式をV2（停止ステータス除外つき）へ差し替える */
function setupListFormulasV2(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  try { ss.setSpreadsheetTimeZone('Asia/Tokyo'); } catch(e){}
  setOneListFormulaV2_(ss, SHEET_TODAY, 'today');
  setOneListFormulaV2_(ss, SHEET_NEXT,  'next');
  SpreadsheetApp.flush();
  ss.toast('02リストの数式をV2（停止ステータス除外つき）に設定しました。戻す場合は setupListFormulas を実行。', '完了', 8);
}

/** V2除外条件式を生成（N列完全一致6種 + J列=連絡不要。すべてTRIM＋完全一致） */
function listV2ExcludeCondition_(Q){
  let c = '';
  LIST_V2_EXCLUDE_STATUSES.forEach(function(s){
    c += '*(TRIM(' + Q + '!$N$2:$N)<>"' + s + '")';
  });
  c += '*(TRIM(' + Q + '!$J$2:$J)<>"連絡不要")';
  return c;
}

/* setOneListFormula_（コード.js）の忠実なコピーに exCond を1項追加したもの。
 * 数式構造・並び順・アラート枠・社長対応/重複除外・日付条件(本日P<=TODAY/翌日P=TODAY+1)は
 * 現行と完全に同一。差分は FILTER 条件末尾の exCond のみ。 */
function setOneListFormulaV2_(ss, sheetName, mode){
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) return;

  // ヘッダー行は再書込しない（既存の1行目をそのまま使用）。
  // A2:O の既存（#REF!・古い数式・spill残骸）をクリア。ヘッダ1行目・P列(16)以降は触らない。
  const maxRow = sheet.getMaxRows();
  if (maxRow >= 2) sheet.getRange(2, 1, maxRow - 1, 15).clearContent();

  const Q = "'" + SHEET_STATUS + "'";
  const cmp = (mode === 'today') ? (Q + '!$P$2:$P<=TODAY()') : (Q + '!$P$2:$P=TODAY()+1');
  const pCond = presidentExcludeCondition_(ss, Q);
  const dupCond = representativeExcludeCondition_(ss, Q);
  const exCond = listV2ExcludeCondition_(Q); // ★V2追加: 停止ステータス除外
  const isToday = (mode === 'today');
  const fA = isToday
    ? '((' + Q + '!$N$2:$N="架電・不通")*((TODAY()-IF(' + Q + '!$O$2:$O="",' + Q + '!$A$2:$A,' + Q + '!$O$2:$O))>=7))'
    : '((' + Q + '!$A$2:$A<>"")*0)';
  const fB = isToday
    ? '((' + Q + '!$N$2:$N="未対応")*((TODAY()-' + Q + '!$A$2:$A)>=7))'
    : '((' + Q + '!$A$2:$A<>"")*0)';
  const todoExpr = isToday
    ? 'MAP(CHOOSECOLS(srt,15),CHOOSECOLS(srt,16),CHOOSECOLS(srt,2),CHOOSECOLS(srt,23),LAMBDA(n,o,a,v,IF((n="架電・不通")*((TODAY()-IF(o="",a,o))>=7),"除外申請確認",IF((n="未対応")*((TODAY()-a)>=7),"初動漏れ確認",v))))'
    : 'CHOOSECOLS(srt,23)';
  const aimExpr = isToday
    ? 'MAP(CHOOSECOLS(srt,15),CHOOSECOLS(srt,16),CHOOSECOLS(srt,2),CHOOSECOLS(srt,24),LAMBDA(n,o,a,w,IF((n="架電・不通")*((TODAY()-IF(o="",a,o))>=7),"7日以上不通のため媒体除外申請を確認",IF((n="未対応")*((TODAY()-a)>=7),"未対応のまま7日以上経過。初回架電・担当確認",w))))'
    : 'CHOOSECOLS(srt,24)';
  const formula =
'=IFERROR(LET(' +
  'base,FILTER(HSTACK(SEQUENCE(ROWS(' + Q + '!$A$2:$A),1,2,1),' + Q + '!$A$2:$AK),(' +
    '((' + Q + '!$P$2:$P<>"")*(' + cmp + ')+(' + fA + ')+(' + fB + '))>0)' +
    '*(' + Q + '!$T$2:$T<>"完了")*(' + Q + '!$AF$2:$AF<>"")*(' + Q + '!$C$2:$C<>"")' + pCond + dupCond + exCond + '),' +
  'pri,IF((CHOOSECOLS(base,14)="初動中")*(CHOOSECOLS(base,15)="未対応"),0,1),' +
  'wp,HSTACK(base,pri),' +
  'srt,SORT(wp,COLUMNS(wp),TRUE,2,FALSE,17,TRUE),' +
  'todo,' + todoExpr + ',' +
  'aim,' + aimExpr + ',' +
  'HSTACK(SEQUENCE(ROWS(srt)),CHOOSECOLS(srt,33,4,5,10,11,14,15),todo,aim,CHOOSECOLS(srt,9,19,28,18,1))),"")';

  sheet.getRange(2, 1).setFormula(formula);
  // setupTodoJumpColumn_ は呼ばない（P列チェックボックスは既設のまま不触）。
}
