/* ============================================================
 * followup_pdf_20260802.js — 紙の追客カード運用（PDF出力）
 *   2026-08-02 新規。既存の顧客更新処理・06対応ログ・B9デバウンスには一切触れない。
 *
 * 【この生成元が書き込むもの】
 *   ・Googleドライブ: 売り追客PDF/YYYY年/MM月/ 配下のPDFファイル（新規作成のみ）
 *   ・スプレッドシート: 15_PDF出力ログ（このファイルが新規作成するシート）1行追記
 *   それ以外（01/02/03/06/08/09/11/14 の値・数式・書式）は読み取りのみ。
 *
 * 【非複製の原則】
 *   ・01/06の読取は既存の n2Read01_ / n2Read06_ を使う（複製しない）。
 *   ・03の顧客特定は既存の resolveSelectedCustomerKeyForRead_（表示専用・寛容）を使う。
 *     ★登録用 resolver（resolveB5CustomerKeyStrict_）は書込み専用なので使わない。
 *   ・停止系Nの判定は 02本日/3分割と同じ集合（FPDF_STOP_N_RE）に合わせる。
 *
 * 【純粋層 / GAS層の分離】
 *   fpdf〜Pure（抽出判定・優先度・住所マスク・HTML生成）は SpreadsheetApp / DriveApp /
 *   Utilities / Session を一切参照しない。Node の vm サンドボックスでそのまま実行して
 *   レイアウトと抽出結果を検証できるようにするため。GAS依存は「GAS層」節にまとめる。
 * ========================================================== */

/* ===== 保存先・ログ ===== */
var FPDF_ROOT_FOLDER   = '売り追客PDF';        // マイドライブ直下のルート
var FPDF_TEST_SUBDIR   = '_テスト';            // テスト実行時のみ 月フォルダの下に作る
var FPDF_LOG_SHEET     = '15_PDF出力ログ';
var FPDF_LOG_HEADERS   = ['作成日時', '作成者', '対象日', '対象件数', '対象顧客番号',
                          '保存先URL', 'PDF種別', '再発行', '版番号', 'ファイル名', '備考'];
var FPDF_KIND_DAILY    = '本日追客一覧';
var FPDF_KIND_REISSUE  = 'カード再発行';
/* 【2026-08-03】テスト出力は2種類に分離。実行者が明示的に選んでいない実顧客は絶対に自動出力しない。
 *   ①架空サンプル … コード内で生成した架空5名のみ。01/03/06を一切読まない
 *   ②選択顧客テスト … 03のB5で選択中の1名のみ。実行前に確認ダイアログでキャンセル可能
 *   どちらも保存先は 売り追客PDF/YYYY年/MM月/_テスト/ 配下に固定（本番フォルダへは保存しない）。 */
var FPDF_KIND_SAMPLE        = '架空サンプル';
var FPDF_KIND_TEST_SELECTED = '選択顧客テスト';
var FPDF_SAMPLE_ROWS        = 5;               // 架空サンプルの人数
/* 顧客ページの全幅1行(高さ5mm)に収める最大文字数。8pt・実効幅約172mm＝全角約61字のため58字。
   注意事項・次回対応内容はこの長さで省略し、末尾に「…」を付ける（長文の全文表示はしない）。 */
var FPDF_ONELINE_MAX   = 58;
var FPDF_LOG_CELL_MAX  = 40000;                // 対象顧客番号の連結上限（セル5万字制限の安全域）

/* ===== 抽出条件（02本日/3分割と同一の停止系集合。ここを正本にせず既存に合わせる） ===== */
var FPDF_STOP_N_RE = /連絡不要|対応終了|売却済み|媒介取得済み|キャンセル|追客停止/;
/* 「熱い」段階＝期限超過が1日でもあれば最優先へ引き上げる現在ステータス */
var FPDF_HOT_N_RE  = /訪問査定|査定書送付済み|査定書投函済み|査定書作成中|机上査定|売却相談|媒介/;

/* ===== 次回対応日必須化（終了理由）のフィーチャーフラグ =====
 *  false = 既存挙動と完全に同一（validateCloseReasonRequired_ が即 ok を返す）。
 *  次回対応日・次回対応内容の必須化そのものは 2026-07-20 Phase4 の
 *  validateNextActionRequired_ で既に実装済み（完了系・メモ追加のみ免除）。
 *  本フラグは「完了系のときに終了理由(B7)を必須にする」追加分だけを制御する。
 *  ★本番へ効かせるときだけ true にする。 */
var FPDF_REQUIRE_CLOSE_REASON  = false;
var FPDF_CLOSE_REASON_MIN_LEN  = 2;

/* ============================================================
 * 純粋層 ①: 日付・文字列ユーティリティ（GAS非依存）
 * ========================================================== */
function fpdfToDate_(v){
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (typeof v === 'number' && v > 0) return new Date(Math.round((v - 25569) * 86400000));
  var s = String(v == null ? '' : v).trim();
  if (!s) return null;
  var d = new Date(s.replace(/-/g, '/'));
  return isNaN(d.getTime()) ? null : d;
}
function fpdfDateOnly_(v){
  var d = fpdfToDate_(v);
  return d ? new Date(d.getFullYear(), d.getMonth(), d.getDate()) : null;
}
function fpdfPad2_(n){ return (n < 10 ? '0' : '') + n; }
function fpdfFmtYmd_(v){
  var d = fpdfToDate_(v); if (!d) return '';
  return d.getFullYear() + '/' + fpdfPad2_(d.getMonth() + 1) + '/' + fpdfPad2_(d.getDate());
}
function fpdfFmtMd_(v){
  var d = fpdfToDate_(v); if (!d) return '';
  return (d.getMonth() + 1) + '/' + d.getDate();
}
function fpdfFmtYmdHm_(v){
  var d = fpdfToDate_(v); if (!d) return '';
  return fpdfFmtYmd_(d) + ' ' + fpdfPad2_(d.getHours()) + ':' + fpdfPad2_(d.getMinutes());
}
function fpdfFmtCompact_(v){
  var d = fpdfToDate_(v); if (!d) return '';
  return String(d.getFullYear()) + fpdfPad2_(d.getMonth() + 1) + fpdfPad2_(d.getDate())
       + '-' + fpdfPad2_(d.getHours()) + fpdfPad2_(d.getMinutes());
}
/** 曜日つきの見出し用表記（例: 2026/08/03(月)） */
var FPDF_WD = ['日', '月', '火', '水', '木', '金', '土'];
function fpdfFmtYmdW_(v){
  var d = fpdfToDate_(v); if (!d) return '';
  return fpdfFmtYmd_(d) + '(' + FPDF_WD[d.getDay()] + ')';
}
/** today(0時) から base(0時) までの経過日数。base が未来なら負。 */
function fpdfDaysBetween_(today, base){
  var a = fpdfDateOnly_(today), b = fpdfDateOnly_(base);
  if (!a || !b) return null;
  return Math.round((a.getTime() - b.getTime()) / 86400000);
}
function fpdfStr_(v){ return String(v == null ? '' : v).trim(); }
function fpdfEsc_(v){
  return fpdfStr_(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
                    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
/** 白黒印刷でも判別できるよう、絵文字マーカーを記号へ置換する */
function fpdfPlainMark_(s){
  return fpdfStr_(s).replace(/🔴/g, '●').replace(/🟡/g, '▲').replace(/🔵/g, '■')
                    .replace(/🟢/g, '□').replace(/⚠/g, '!');
}
/** 長すぎる値をカードの枠に収める（末尾に…） */
function fpdfClip_(s, n){
  var v = fpdfStr_(s);
  return (v.length > n) ? (v.substring(0, n - 1) + '…') : v;
}

/* ============================================================
 * 純粋層 ②: 物件所在地のマスク（個人情報保護・町名程度まで）
 *   方針: 先頭から走査し「番地に相当する数字」が現れた地点で切る。
 *         ただし 丁目/条/線/軒/番町/地割 のような町名の一部となる数字は残す。
 *         数字が無くても建物名らしき語（マンション/ハイツ 等）が来たらそこで切る。
 *   例) 東京都世田谷区北沢2-1-5 サンハイツ301 → 東京都世田谷区北沢
 *       札幌市中央区北1条西2丁目1-1           → 札幌市中央区北1条西2丁目
 * ========================================================== */
var FPDF_ADDR_KEEP_SUFFIX = /^(丁目|条|線|軒|番町|地割|の丸)/;
/* 建物・施設を示す“接尾語”のみを列挙する。固有名詞やカタカナ一般は入れない
 * （町名にカタカナが含まれる例: アーバン町 / みなとみらい / センター北 を壊さないため）。 */
var FPDF_ADDR_BUILDING_RE = /(マンション|ハイツ|コーポ|アパート|ビル|レジデンス|パレス|ハイム|メゾン|タワー|シティ|ヴィラ|ヒルズ|ガーデン|プラザ|スクエア|テラス|コート|パーク|ハウス|アネックス|フラット|荘|号室|号館|会館|団地|官舎|寮|棟)/;
/* 町名の終端マーカー。「丁目」と「町」のみ（条/線は札幌等の住居表示で町名の途中に来るため使わない）。 */
var FPDF_ADDR_TOWN_RE = /(丁目|町)/g;
/* 市区町村郡の境界。町名マーカーが無い住所で「末尾の残り」が長すぎる場合の切り戻し位置。 */
var FPDF_ADDR_CITY_RE = /[市区町村郡]/g;
/* 町名マーカーが無いとき、市区町村郡の後ろに許す最大文字数。これを超えたら施設名の疑いとして切る。 */
var FPDF_ADDR_TAIL_MAX = 10;

/** ①番地・建物接尾語で切る（従来処理）。数字が丁目/条/線等を伴う場合だけ数字を残す。 */
function fpdfAddrCutAtNumber_(s){
  var out = '', i = 0;
  while (i < s.length){
    var c = s.charAt(i);
    if (c >= '0' && c <= '9'){
      var j = i;
      while (j < s.length && s.charAt(j) >= '0' && s.charAt(j) <= '9') j++;
      var m = s.substring(j).match(FPDF_ADDR_KEEP_SUFFIX);
      if (m){ out += s.substring(i, j) + m[1]; i = j + m[1].length; continue; }
      break;                                     // 番地とみなしてここで打ち切り
    }
    if (c === '-') break;                        // ハイフン以降は番地
    if (s.substring(i).search(FPDF_ADDR_BUILDING_RE) === 0) break;   // 建物接尾語がここから始まる
    out += c; i++;
  }
  return out;
}
/** ②「丁目」「町」のうち最も右で終わる位置で切る。見つからなければ '' */
function fpdfAddrCutAtTown_(s){
  var end = -1, m;
  FPDF_ADDR_TOWN_RE.lastIndex = 0;
  while ((m = FPDF_ADDR_TOWN_RE.exec(s)) !== null) end = m.index + m[1].length;
  return end > 0 ? s.substring(0, end) : '';
}
/** ③町名マーカーが無い住所で、市区町村郡より後ろが長すぎる場合は境界まで切り戻す（安全側） */
function fpdfAddrCutLongTail_(s){
  if (fpdfAddrCutAtTown_(s)) return s;           // 丁目/町があるなら②で判定済み
  var end = -1, m;
  FPDF_ADDR_CITY_RE.lastIndex = 0;
  while ((m = FPDF_ADDR_CITY_RE.exec(s)) !== null) end = m.index + 1;
  if (end <= 0) return s;
  return (s.length - end > FPDF_ADDR_TAIL_MAX) ? s.substring(0, end) : s;
}
/** 物件所在地を町名程度までにマスクする。①②③の結果のうち最も短いものを採る＝安全側。 */
function fpdfMaskAddress_(addr){
  var s = fpdfStr_(addr);
  if (!s) return '';
  // 全角数字→半角、各種ダッシュ→ハイフンに正規化
  //   ★長音記号「ー」(U+30FC)は変換しない（アーバン町 等の町名を壊すため）。
  s = s.replace(/[０-９]/g, function(c){ return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
       .replace(/[‐‑‒–—―−－]/g, '-');
  var safe = fpdfAddrCutAtNumber_(s);            // ①番地・建物接尾語より前（ここに番地は残らない）
  var town = fpdfAddrCutAtTown_(safe);           // ②safeの中の丁目/町まで（建物名だけを落とす）
  var out  = (town && town.length < safe.length) ? town : safe;
  out = fpdfAddrCutLongTail_(out);               // ③判別不能なら市区町村郡まで切り戻す
  out = out.replace(/[\s　]+$/, '').replace(/[-、,]+$/, '');
  return out || '（表示省略）';
}

/* ============================================================
 * 純粋層 ③: 抽出条件
 *   ・代表フラグが「代表」… 01の正式値は '代表'/'重複' の2値だが、重複グループに
 *     属さない単独顧客はAX空欄で運用されている（ieul_ops / jtIsTodayTarget_ と同じ扱い）。
 *     そのため「非代表＝AX='重複' の行だけを除外」と定義する。空欄＝単独顧客＝代表扱い。
 *   ・「連絡不要または対応終了ではない」は、02本日リスト/3分割と同じ停止系集合で判定する
 *     （売却済み・媒介取得済み・キャンセル・追客停止・J=連絡不要 を含む）。
 *   ・次回対応日(P)が空欄の行は対象外（本仕様は「次回対応日が本日以前」が必須条件のため）。
 * ========================================================== */
function fpdfIsRepresentative_(ax){ return fpdfStr_(ax) !== '重複'; }
function fpdfIsStopped_(r){
  return FPDF_STOP_N_RE.test(fpdfStr_(r.N)) || fpdfStr_(r.J) === '連絡不要';
}
function fpdfIsPdfTarget_(r, today){
  if (!r) return false;
  if (!fpdfStr_(r.key)) return false;             // 顧客選択名(AF)が空欄
  if (!fpdfStr_(r.name)) return false;            // 顧客名なしはカードとして成立しない
  if (!fpdfIsRepresentative_(r.AX)) return false; // 代表フラグ=重複
  if (fpdfStr_(r.T) === '完了') return false;     // 対応状態=完了
  if (fpdfIsStopped_(r)) return false;            // 連絡不要 / 対応終了 等の停止系
  var pd = fpdfDateOnly_(r.P);
  if (!pd) return false;                          // 次回対応日なし
  var t = fpdfDateOnly_(today);
  return pd.getTime() <= t.getTime();             // 次回対応日 <= 本日（超過分も対象）
}

/* ============================================================
 * 純粋層 ④: 優先度（白黒印刷で判別できるよう記号＋濃淡の二重表現）
 * ========================================================== */
function fpdfPriority_(r, overdue){
  var od  = Number(overdue) || 0;
  var hot = FPDF_HOT_N_RE.test(fpdfStr_(r.N));
  if (od >= 7 || (hot && od >= 1)) return { rank: 1, label: '最優先', mark: '★★★', cls: 'p1' };
  if (od >= 1 || hot)              return { rank: 2, label: '優先',   mark: '★★',  cls: 'p2' };
  return { rank: 3, label: '通常', mark: '★', cls: 'p3' };
}
function fpdfOverdueLabel_(overdue){
  var od = Number(overdue) || 0;
  if (od > 0) return '期限超過' + od + '日';
  return '本日';
}

/* ============================================================
 * 純粋層 ④-2: 顧客カルテ（2026-08-03 新設）
 *
 * 【設計】03_顧客対応画面の表示値は、すべて 01_顧客ステータス管理 を Z1(完全キー)で
 *   引いた VLOOKUP 系数式である（repairB5RefsToZ1_ の対象セル M4/F5/I5/B7/F7/F8/I8/
 *   F9/I9/F10/I10/F11/I11/F12/I12 が該当。B25/A28 はメール欄なので印刷対象外）。
 *   したがってカルテの正本は 01 の行そのものとする。
 *   ★項目を列挙して固定しない。01のヘッダー行を実データから読み、
 *     「システム列・操作列のブロックリスト」に載っていない列を原則すべて印刷する。
 *     こうすることで、存在しない項目を捏造せず、03に出ている情報を取りこぼさない。
 *   ★取込メモ(AK)には lead_entry_20260707.js が「ラベル=値 / ラベル=値」形式で
 *     マンション名・部屋番号・専有面積・間取り・築年・連絡が取れやすい時間帯 等を
 *     退避しているため、これを展開して独立項目として印刷する。
 * ========================================================== */

/* 印刷しない列（システム内部・重複管理・同期管理・自動計算・操作補助）。§4 の除外指定に対応。 */
var FPDF_KARTE_EXCLUDE = [
  // 重複管理（DUP_MGMT_COLS）
  '正規化電話', '正規化メール', '正規化住所', '重複判定', '重複グループID', '代表フラグ', '代表顧客キー',
  '重複理由', '重複候補数', '統合メモ', '02表示対象', '重複除外反映日', '重複除外前P', '重複除外前Q',
  '重複除外前S', '重複除外前T', '重複除外メモ',
  // Google連絡先同期（GC_COLUMNS）
  'Google連絡先ID', 'Google連絡先URL', 'Google連絡先同期状態', 'Google連絡先最終同期日時',
  'Google連絡先同期エラー', 'Google連絡先同期プレビュー', 'Google連絡先同期対象判定',
  // 電話メール連動追客の内部計算列（PM_MGMT_COLS のうち自動計算・操作補助）
  '問い合わせ経過日数', '電話追客フェーズ', '電話追客頻度', 'メール追客フェーズ', '次回メール日',
  '推奨メール種別', '査定書送付後経過日数', '査定書フォロー段階', '本日対応種別', '電話対応要否',
  'メール対応要否', '本日やること表示', '電話目的', '電話メール連動アラート',
  '自動追客除外前P', '自動追客除外前Q', '自動追客除外前S', '自動追客除外前T', '自動追客除外反映日',
  // 02リスト用の自動生成列・システムキー・KPI内部値
  '今日やること', '次の狙い', '推奨手段', '放置日数', '循環日数', 'ルートキー', '実行種別',
  '送信メール/方向性', 'メール方向性', '社長対応', '管理者確認', '初回架電日時', '初回接触日時',
  '完全キー', '顧客選択名', '顧客キー'
];
/* 取込メモ(AK)を展開するときに使う列名。実データのヘッダー名で解決する。 */
var FPDF_KARTE_MEMO_COLS = ['取込メモ', '解析メモ'];
/* セクション分類（上から順に判定。どれにも当たらない列は「その他の登録情報」へ入れる）。 */
/* ★判定順が意味を持つ。「物件住所」を連絡先に入れないため、物件情報を連絡先より前に置く。 */
var FPDF_KARTE_SECTIONS = [
  // 反響時の申告原文（01 AG/AH/AI）。「物件」「名義」を含むため物件情報より先に判定し、
  //   固定配置ブロックのある「売却条件」へ確実に入れる（2026-08-04）。
  { title: '売却条件',     re: /^(査定理由原文|物件状況原文|物件との関係原文)$/ },
  { title: '顧客基本情報', re: /^(受付日|反響日|反響日時|媒体|反響媒体|顧客名|氏名|フリガナ|ふりがな|年齢|担当者|反響ID|反響管理番号|管理番号|問い合わせ番号|反響送信日時)/ },
  { title: '物件情報',     re: /(物件|マンション|部屋番号|号棟|土地面積|建物面積|専有面積|延べ床|間取り|築年|現況|完成年|名義|共有|所有者|道路|賃料)/ },
  { title: '連絡先',       re: /(電話|TEL|携帯|スマホ|固定|メール|E-?mail|連絡|希望曜日|希望時間帯|郵便番号|お住まい|住所)/ },
  { title: '売却条件',     re: /(売却|査定|希望価格|希望時期|他社|媒介|要望|質問)/ },
  { title: '現在の対応状況', re: /(通電状況|通電区分|対応段階|現在ステータス|最終対応日|対応状態|停止|進捗|最終架電日|電話追客対象)/ },
  { title: '次回対応',     re: /(次回)/ },
  { title: '重要メモ',     re: /(注意|NG|禁止|メモ|備考)/ }
];
var FPDF_KARTE_OTHER = 'その他の登録情報';
/* 特に視認性を上げる項目。顧客名・電話・メール・物件住所・次回対応日。 */
var FPDF_KARTE_EMPH = /(顧客名|氏名|電話|TEL|携帯|固定|メール|E-?mail|物件住所|査定対象物件住所|次回対応日)/;

/* 【2026-08-04】必ず印刷する項目。値が入っていれば行数制限で絶対に落とさない。
 *   この紙は「03_顧客対応画面を開かずに追客できること」が目的のため、
 *   下記に該当する列は省略の対象外とする。行数が足りないときに落とすのは
 *   ★この一覧に無い列だけ★。件数の代替表示（未表示のN件）は行わない。 */
var FPDF_KARTE_REQUIRED_RE = new RegExp('^(' + [
  '受付日時', '受付日', '反響日', '反響日時', '媒体', '反響媒体',
  '顧客番号', '反響ID', '反響管理番号', '管理番号', '問い合わせ番号',
  '顧客名', '氏名', 'フリガナ', 'ふりがな', '年齢', '担当者',
  '電話番号', '携帯電話番号', '固定電話番号', 'メールアドレス', 'メール',
  '依頼者郵便番号', '郵便番号', '依頼者住所', '顧客住所', 'お住まいの住所',
  '希望曜日', '希望時間帯',
  '連絡が取れやすい時間帯', '連絡可能時間帯', '希望連絡時間', '連絡希望時間',
  '物件種別', '物件住所', '査定対象物件住所', 'マンション名', '建物名', '部屋番号', '号棟',
  '土地面積', '建物面積', '専有面積', '延べ床面積', '間取り', '築年', '築年数',
  '売却理由', '売却希望時期', '売却希望価格', '希望価格', '査定価格', '査定書送付日',
  // 反響時の申告原文（01のAG/AH/AI列）。電話が急に繋がったときの背景把握に必須。
  '査定理由原文', '物件状況原文', '物件との関係原文',
  '通電状況', '対応段階', '現在ステータス', '最終対応日', '前回対応結果', '対応状態',
  '次回対応日', '次回対応内容', '注意点', '注意事項', '連絡上の注意事項', '重要メモ', 'メモ', '備考'
].join('|') + ')$');
/* 途中で省略してはいけない項目（電話・メール・住所・建物・ステータス・次回対応日）。
 *   長さに関わらず全文をそのまま印刷する。 */
var FPDF_KARTE_NOCLIP_RE = /(電話|TEL|携帯|固定|メール|E-?mail|希望曜日|希望時間帯|住所|マンション名|建物名|部屋番号|号室|号棟|現在ステータス|次回対応日)/;
/** 必須項目か（行数制限で落としてはいけない項目か） */
function fpdfKarteIsRequired_(label){ return FPDF_KARTE_REQUIRED_RE.test(fpdfStr_(label)); }

/** 日本の電話番号から種別を判定する。070/080/090＝携帯、それ以外の0始まり＝固定。 */
function fpdfPhoneKind_(v){
  var s = fpdfStr_(v).replace(/[‐‑‒–—―−－\-\s()（）]/g, '');
  s = s.replace(/[０-９]/g, function(c){ return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
  if (/^0[789]0\d{8}$/.test(s)) return 'mobile';
  if (/^0\d{8,9}$/.test(s))     return 'landline';
  if (/^[789]0\d{8}$/.test(s))  return 'mobile';       // 先頭0欠け
  if (/^[1-9]\d{8,9}$/.test(s)) return 'landline';     // 先頭0欠け
  return '';
}
/** 取込メモ「ラベル=値 / ラベル=値」を項目配列へ展開する。 */
function fpdfParseMemoPairs_(memo){
  var s = fpdfStr_(memo);
  if (!s) return [];
  var out = [], parts = s.split('/');
  for (var i = 0; i < parts.length; i++){
    var m = parts[i].match(/^\s*([^=:：]{1,24})\s*[=:：]\s*(.+?)\s*$/);
    if (!m) continue;
    var label = fpdfStr_(m[1]), value = fpdfStr_(m[2]);
    if (!label || !value) continue;
    if (/^媒体$/.test(label)) continue;                 // 01のB列と重複
    out.push({ label: label, value: value, from: 'memo' });
  }
  return out;
}
/** ラベルからセクションを決める。 */
function fpdfKarteSectionOf_(label){
  for (var i = 0; i < FPDF_KARTE_SECTIONS.length; i++){
    if (FPDF_KARTE_SECTIONS[i].re.test(label)) return FPDF_KARTE_SECTIONS[i].title;
  }
  return FPDF_KARTE_OTHER;
}

/** 01の1行（ヘッダー名→値）と取込メモからカルテの項目セクションを組み立てる（純粋）。 */
function fpdfBuildKarteSections_(pairs){
  // 03画面と同じ優先順位で希望曜日・時間帯を解決し、古い別表記との重複を防ぐ。
  pairs = crmContactPreferencePairs_20260912_(pairs);
  var order = FPDF_KARTE_SECTIONS.map(function(s){ return s.title; }).concat([FPDF_KARTE_OTHER]);
  var bucket = {};
  order.forEach(function(t){ bucket[t] = []; });
  var seen = {};
  for (var i = 0; i < pairs.length; i++){
    var label = fpdfStr_(pairs[i].label), value = fpdfStr_(pairs[i].value);
    if (!label) continue;
    if (FPDF_KARTE_EXCLUDE.indexOf(label) >= 0) continue;   // システム列・操作列は印刷しない
    if (value === '') continue;                             // 空欄項目は省略（§9）
    var k = JSON.stringify([label, value]);                 // 区切り文字の混入を避ける
    if (seen[k]) continue; seen[k] = true;                  // 01列と取込メモの重複を排除
    bucket[fpdfKarteSectionOf_(label)].push({
      label: label, value: value,
      emph: FPDF_KARTE_EMPH.test(label) ? 1 : 0,
      req:  fpdfKarteIsRequired_(label) ? 1 : 0,
      from: pairs[i].from || '01'
    });
  }
  var out = [];
  order.forEach(function(t){ if (bucket[t].length) out.push({ title: t, items: bucket[t] }); });
  // ★件数上限による打ち切りはしない。行数調整は描画時 fpdfFitKarteGroups_ が担当し、
  //   そこでも必須項目(req=1)は絶対に落とさない（落とすのは必須以外の列のみ）。
  return out;
}

/* ---- 06ログ → 追客記録表の行（2026-08-03 A4横向き版。25行→30行へ再調整） ----
 *   実紙で手書き欄をさらに増やすため、既存履歴の枠は5件のまま空欄だけを増やす。
 *   経緯: 18行(履歴10/空欄8) → 20行(履歴8/空欄12) → 25行(履歴5/空欄20) → 30行(履歴5/空欄25)。 */
var FPDF_REC_HIST_MAX  = 5;    // 既存履歴として印字する最大件数（超過時は直近5件）
var FPDF_REC_BLANK_MIN = 25;   // 手書き用に必ず残す空欄の行数
/** 06の1件から連絡方法/対応結果の○を決める。明記されていないものは推測しない（§7）。 */
function fpdfRecordFlags_(act, memo, phones){
  var t = fpdfStr_(act) + ' ' + fpdfStr_(memo);
  var w = { 'スマホ': false, '固定電話': false, 'SMS': false, 'メール': false };
  // 対応結果は6区分。既存列へ安全に分類できない内容は●を推測せず、
  //   「簡単なメモ」列（memo）に文字として残す（2026-08-04「その他」列の廃止に伴う方針）。
  var r = { '不通': false, '通電': false, '留守電': false, '送信': false, '返信': false, 'アポ': false };
  var note = '';
  if (/SMS|ＳＭＳ|ショートメール/.test(t)) w['SMS'] = true;
  if (/メール|mail|Mail/.test(t))          w['メール'] = true;
  var isPhone = /架電|電話|留守電|不通|通電|折返し|着信/.test(t);
  if (/携帯|スマホ|ケータイ|mobile|モバイル/.test(t))      w['スマホ'] = true;
  else if (/固定電話|固定|自宅電話/.test(t))               w['固定電話'] = true;
  else if (isPhone){
    var hasM = !!(phones && phones.mobile), hasL = !!(phones && phones.landline);
    if (hasM && !hasL)      w['スマホ'] = true;
    else if (!hasM && hasL) w['固定電話'] = true;
    else if (hasM && hasL)  note = '電話・種別不明';     // 両方あり＝推測しない（§7）
  }
  if (/留守電|留守番/.test(t))                        r['留守電'] = true;
  if (/不通|出ず|応答なし|不在/.test(t))               r['不通'] = true;
  if (/通電|通話|本人と話|会話成立/.test(t))            r['通電'] = true;
  // 「送信」はSMS/メールを実際に使った記録のときだけ。架電の「発信」や「送付を希望」は対象外（推測しない）
  if ((w['SMS'] || w['メール']) && /送信|送付/.test(t)) r['送信'] = true;
  if (/返信|返答|返事|折返しあり|着信・折返し/.test(t)) r['返信'] = true;
  if (/アポ|訪問予定|面談予定|日程確定|来店予約|訪問査定予定/.test(t)) r['アポ'] = true;
  return { ways: w, results: r, note: note };
}
/** 06の履歴配列を記録表の行へ変換する。
 *   既存履歴は最大 FPDF_REC_HIST_MAX(5) 件・超過時は直近5件を「古い順」で印字し、
 *   残りは手書き用の空欄にして合計 FPDF_REC_ROWS(30) 行へ揃える（空欄は最低25行）。 */
function fpdfBuildRecordRows_(logRows, phones){
  var src = (logRows || []).slice().filter(function(x){ return !!x.t; });
  src.sort(function(a, b){ return a.t - b.t; });                       // 古い順
  var truncated = src.length > FPDF_REC_HIST_MAX;
  if (truncated) src = src.slice(src.length - FPDF_REC_HIST_MAX);      // 直近5件（並びは古い順のまま）
  var rows = [];
  for (var i = 0; i < src.length; i++){
    var x = src[i];
    var f = fpdfRecordFlags_(x.act, x.memo, phones);
    var memo = fpdfStr_(x.memo).replace(/^実施:\s*[^\s]*(\s*\/\s*)?/, '');
    if (f.note) memo = memo ? (f.note + ' / ' + memo) : f.note;
    if (!memo) memo = fpdfStr_(x.act);
    rows.push({
      filled: true,
      date: fpdfFmtMd_(x.t),
      time: fpdfPad2_(x.t.getHours()) + ':' + fpdfPad2_(x.t.getMinutes()),
      ways: f.ways, results: f.results,
      next: fpdfStr_(x.nextDate) ? fpdfFmtMd_(x.nextDate) : '',
      memo: fpdfClip_(memo, 22)
    });
  }
  // 残りは手書き用の空欄。既存履歴が上限5件でも 30-5=25行 の空欄が必ず残る。
  while (rows.length < FPDF_REC_ROWS){
    rows.push({ filled: false, date: '', time: '', ways: {}, results: {}, next: '', memo: '' });
  }
  return { rows: rows, truncated: truncated, filledCount: src.length };
}

/* ============================================================
 * 純粋層 ⑤: 取込メモ/注意点からの項目抽出
 * ========================================================== */
function fpdfPickFromText_(text, labels){
  var s = fpdfStr_(text);
  if (!s) return '';
  for (var i = 0; i < labels.length; i++){
    var re = new RegExp(labels[i] + '\\s*[=:：]\\s*([^/\\n\\r]+)');
    var m = s.match(re);
    if (m && fpdfStr_(m[1])) return fpdfStr_(m[1]);
  }
  return '';
}
/** 希望連絡時間帯: 01注意点(AA)の運営条件 → 取込メモ(AK) の順で拾う */
function fpdfHopeTime_(caution, note){
  var hits = [];
  var c = fpdfPlainMark_(caution);
  var m1 = c.match(/電話可\s*[:：]\s*([^/\n\r]+)/);        if (m1) hits.push(fpdfStr_(m1[1]));
  var m2 = c.match(/連絡\s*[:：]\s*([^/\n\r]+)/);          if (m2) hits.push(fpdfStr_(m2[1]));
  var n1 = fpdfPickFromText_(note, ['連絡が取れやすい時間帯', '希望連絡時間', '連絡希望時間', '希望時間帯']);
  if (n1) hits.push(n1);
  var uniq = [];
  for (var i = 0; i < hits.length; i++){ if (hits[i] && uniq.indexOf(hits[i]) < 0) uniq.push(hits[i]); }
  return uniq.join(' / ');
}
/** 売却希望時期: 専用列があればそれ、無ければ取込メモから */
function fpdfSellTiming_(colVal, note){
  var v = fpdfStr_(colVal);
  return v || fpdfPickFromText_(note, ['売却希望時期', '売却の希望時期']);
}

/* ============================================================
 * 純粋層 ⑥: 1顧客ぶんのカードモデル組み立て
 *   src = n2Read01_ の行オブジェクト + extras(顧客番号/売却希望時期/査定書送付日)
 *   ev  = n2Read06_ の byKey エントリ（無ければ null）
 *   last06 = その顧客の06最終行 {t, staff, act, memo} （無ければ null）
 * ========================================================== */
function fpdfBuildCardModel_(src, extras, ev, last06, today){
  var ex      = extras || {};
  var overdue = Math.max(0, fpdfDaysBetween_(today, src.P) || 0);
  var pri     = fpdfPriority_(src, overdue);
  var lastRes = fpdfStr_(last06 && last06.act) || fpdfStr_(src.N) || '（記録なし）';
  return {
    key:        fpdfStr_(src.key),
    custNo:     fpdfStr_(ex.custNo) || ('R' + src.row),
    name:       fpdfStr_(src.name),
    staff:      fpdfStr_(src.staff) || '未設定',
    nextDate:   fpdfFmtYmdW_(src.P),
    nextDateMd: fpdfFmtMd_(src.P),
    overdue:    overdue,
    overdueLbl: fpdfOverdueLabel_(overdue),
    priRank:    pri.rank,
    priLabel:   pri.label,
    priMark:    pri.mark,
    priCls:     pri.cls,
    recvDate:   fpdfFmtYmd_(src.recv),
    media:      fpdfStr_(src.media) || '—',
    address:    fpdfMaskAddress_(src.addr),
    sellTiming: fpdfSellTiming_(ex.sellTiming, src.note) || '—',
    reason:     fpdfStr_(src.reason) || '—',
    status:     fpdfStr_(src.N) || '—',
    assessSent: fpdfFmtYmd_(ex.assessSent) || (last06 && last06.assessDate ? fpdfFmtYmd_(last06.assessDate) : '') || '—',
    lastDate:   fpdfFmtYmd_(src.O) || '—',
    lastResult: lastRes,
    nextContent: fpdfStr_(src.Q) || '—',
    caution:    fpdfPlainMark_(src.caution) || '—',
    // 顧客ページの全幅1行(5mm)に収める省略版。8pt・実効幅約172mm＝全角約61字のため58字で切る。
    nextContentShort: fpdfClip_(fpdfStr_(src.Q) || '—', FPDF_ONELINE_MAX),
    cautionShort:     fpdfClip_(fpdfPlainMark_(src.caution) || '—', FPDF_ONELINE_MAX),
    hopeTime:   ex.contactPreference ? ([ex.contactPreference.days, ex.contactPreference.time].filter(function(v){ return !!v; }).join(' ') || '—') : (fpdfHopeTime_(src.caution, src.note) || '—'),
    callCount:  (ev && ev.count) ? ev.count : 0,
    row01:      src.row
  };
}

/* ============================================================
 * 純粋層 ⑦: 並び順（優先順位）
 *   ランク昇順 → 超過日数降順 → 次回対応日昇順 → 担当者 → 顧客名
 * ========================================================== */
function fpdfSortCards_(cards){
  return cards.slice().sort(function(a, b){
    if (a.priRank !== b.priRank) return a.priRank - b.priRank;
    if (a.overdue !== b.overdue) return b.overdue - a.overdue;
    if (a.nextDate !== b.nextDate) return a.nextDate < b.nextDate ? -1 : 1;
    if (a.staff !== b.staff) return a.staff < b.staff ? -1 : 1;
    return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0);
  });
}

/* ============================================================
 * 純粋層 ⑧: HTML生成
 *   opts = { kind, dateLabel, createdLabel, author, cards, withList, reissue }
 *     kind         : FPDF_KIND_DAILY / FPDF_KIND_REISSUE / FPDF_KIND_SAMPLE / FPDF_KIND_TEST_SELECTED
 *     withList     : 1ページ目に本日の追客一覧を出すか
 *     reissue      : { at:'2026/08/02 10:30', version: 2 } 再発行時のみ
 * ========================================================== */
/* ============================================================
 * 用紙設計（2026-08-05 改訂 / A4横向き・1顧客1ページ・右側に手書きメモ欄）
 *
 *   @page size = A4 landscape / margin = 6mm  →  印刷可能領域 285mm × 198mm
 *   すべての要素に box-sizing:border-box を適用し、罫線・paddingを幅に含める
 *
 *   横配分（合計 285mm）:
 *     左カルテ欄 200mm ＋ 中央余白 3mm ＋ 右メモ欄 82mm
 *
 *   縦配分:
 *     ① 上部共通ヘッダー（左右共通）                                          11mm
 *     ② 本文                                                              187mm
 *     ────────────────────────────────────────────────────────────
 *     合計 198mm（＝印刷可能高）
 *
 *   左カルテ欄の縦配分（187mm の中）:
 *     ⓐ 顧客情報グリッド（見出し帯3.8mm×4 + 明細16行×3.7mm）                74.4mm
 *     ⓑ 間隔                                                            0.5mm
 *     ⓒ 記録表 見出し（上段3.5mm + 下段4.5mm）                                8mm
 *     ⓓ 記録行 30行 × 3.15mm                                             94.5mm
 *     ⓔ 間隔                                                            0.5mm
 *     ⓕ 下部注意書き                                                        4mm
 *     ────────────────────────────────────────────────────────────
 *     合計 181.9mm / 187mm → 縦の余裕 5.1mm
 *   ★記録行は空欄セルも含めて font-size/line-height を明示する。指定しないと body の
 *     8pt/1.3 を継承して行が約3.9mmまで伸び、30行が1ページに収まらない（ピクセル実測で確認）。
 *
 *   右メモ欄の縦配分（187mm の中・手書きチェック2段＋メモ3ブロック）:
 *     査定書作成済み・査定書投函済み(6.5×2)       13mm
 *     会話メモ(見出し4.5 + 罫線6.5×16)            108.5mm
 *     顧客の反応・懸念(見出し4.5 + 罫線6.5×4)       30.5mm
 *     約束事項(見出し4.5 + 罫線6.5×4)              30.5mm
 *     ────────────────────────────────────────────
 *     合計 182.5mm / 187mm → 縦の余裕 4.5mm
 *
 *   ★必須項目（FPDF_KARTE_REQUIRED_RE）は明細16行の上限に関係なく必ず載せる。
 *     上限で落とすのは必須以外の列だけで、「未表示のN件」といった代替表示は行わない。
 *   ★右メモ欄は見出しと罫線だけを印刷し、顧客データ・既存履歴は自動記入しない。
 *
 *   .cust は height:198mm(=印刷可能高) + overflow:hidden + page-break-inside:avoid。
 *   変換器が page-break-inside を無視しても、中身が198mmを超えないため2ページに割れない。
 * ========================================================== */
var FPDF_CSS = [
  '@page{size:A4 landscape;margin:6mm;}',
  '*{box-sizing:border-box;}',
  'html,body{margin:0;padding:0;}',
  "body{font-family:'Noto Sans JP','Yu Gothic','Hiragino Kaku Gothic ProN','MS PGothic',sans-serif;",
  '      color:#000;background:#fff;font-size:8pt;line-height:1.3;}',
  'table{box-sizing:border-box;}',
  'th,td{box-sizing:border-box;}',
  '.page{width:285mm;page-break-after:always;}',
  '.page:last-child{page-break-after:auto;}',
  'thead{display:table-header-group;}',
  'tr{page-break-inside:avoid;}',
  /* ---- 一覧ページ（A4横向き・幅285mm） ---- */
  '.lst-head{display:block;border-bottom:2px solid #000;padding-bottom:2mm;margin-bottom:3mm;}',
  '.lst-title{font-size:15pt;font-weight:bold;}',
  '.lst-sub{font-size:8pt;margin-top:1mm;}',
  '.lst{width:285mm;border-collapse:collapse;table-layout:fixed;font-size:7.2pt;}',
  '.lst th,.lst td{border:0.4mm solid #000;padding:0.8mm 1mm;vertical-align:top;word-wrap:break-word;}',
  '.lst th{background:#000;color:#fff;font-weight:bold;text-align:center;}',
  '.lst td.c{text-align:center;}',
  '.lst tr.odd td{background:#f2f2f2;}',
  '.chk{display:inline-block;width:4mm;height:4mm;border:0.4mm solid #000;}',
  /* 優先度: 白黒でも判別できるよう 記号＋地の濃さ を重ねる */
  '.p1{background:#000;color:#fff;font-weight:bold;}',
  '.p2{background:#b8b8b8;color:#000;font-weight:bold;}',
  '.p3{background:#fff;color:#000;}',
  '.sum{margin-top:4mm;width:285mm;border-collapse:collapse;font-size:8pt;}',
  '.sum th{border:0.4mm solid #000;background:#e0e0e0;padding:1.5mm;width:40mm;text-align:left;}',
  '.sum td{border:0.4mm solid #000;padding:1.5mm;}',
  '.sum .box{display:inline-block;min-width:16mm;border-bottom:0.4mm solid #000;}',
  '.note{font-size:7pt;margin-top:2mm;}',
  /* ---- 顧客カルテ（1顧客=A4横向き・片面1ページ） ---- */
  '.cust{width:285mm;height:198mm;overflow:hidden;page-break-after:always;page-break-inside:avoid;}',
  '.cust:last-child{page-break-after:auto;}',
  /* ① 上部共通ヘッダー 11mm（左右にまたがる） */
  '.ph{width:285mm;height:11mm;border:0.5mm solid #000;padding:0.8mm 1.5mm;}',
  '.ph table{width:100%;border-collapse:collapse;}',
  '.ph td{vertical-align:middle;padding:0;border:none;font-size:6.5pt;line-height:1.15;}',
  '.ph .v{font-size:9pt;font-weight:bold;}',
  '.ph .nm{font-size:12pt;font-weight:bold;}',
  '.ph .rd{font-size:16pt;font-weight:bold;white-space:nowrap;}',
  '.ph .title{font-size:10pt;font-weight:bold;text-align:right;letter-spacing:0.3mm;}',
  '.badge{display:inline-block;border:0.4mm solid #000;padding:0.2mm 1.2mm;font-size:8pt;font-weight:bold;}',
  '.badge.over{background:#000;color:#fff;}',
  '.badge.today{background:#fff;color:#000;}',
  '.pri-box{display:inline-block;border:0.5mm solid #000;padding:0.2mm 1.5mm;font-size:9pt;font-weight:bold;}',
  /* ② 本文 187mm を 左200mm / 余白3mm / 右82mm に分ける（tableで確実に分割） */
  '.body{width:285mm;height:187mm;border-collapse:collapse;table-layout:fixed;}',
  '.body td{padding:0;border:none;vertical-align:top;}',
  '.lcol{width:200mm;}',
  '.mid{width:3mm;}',
  '.rcol{width:82mm;}',
  /* ⓐ 顧客情報グリッド（4対/行・見出し帯3.8mm・明細3.7mm） */
  '.kg{width:200mm;border-collapse:collapse;table-layout:fixed;}',
  // ラベルは 5.5pt。14mm(内寸12.6mm)に全角6字=11.6mmが1行で収まり、行が2行に伸びない
  // ラベルは原則1行（nowrap）。5字までは5.5pt、6〜7字は5.0pt(.lb6)、
  //   8字以上(.lbw)だけ折り返しを許して文字の欠落を防ぐ。「…」での省略はしない。
  '.kg th{background:#eee;border:0.2mm solid #000;padding:0.1mm 0.7mm;text-align:left;',
  '      font-weight:normal;font-size:5.5pt;line-height:1.0;white-space:nowrap;}',
  '.kg th.lb6{font-size:5pt;}',
  '.kg th.lbw{font-size:5pt;white-space:normal;word-wrap:break-word;}',
  '.kg td{border:0.2mm solid #000;padding:0.1mm 0.7mm;font-size:7pt;line-height:1.0;',
  '      word-wrap:break-word;overflow:hidden;}',
  // ★CSSのheightは「最小値」で、行の実高さは font-size + line-height + padding + border で決まる。
  //   実測で設計値74.4mmを超えていたため、値7pt/強調8.5pt/padding0.15mmまで詰めて
  //   1行=約3.3mm、強調行=約3.9mm、全幅2行=約6mm に収めている（2026-08-05 ピクセル実測で是正）。
  '.kg tr{height:3.5mm;}',
  '.kg tr.kw2{height:5.5mm;}',                              // 長文の全幅2行（6.5pt×2行=約4.8mm）
  '.kg td.em{font-size:8.5pt;font-weight:bold;}',
  '.kg tr.kb td{background:#000;color:#fff;font-size:7pt;font-weight:bold;padding:0.2mm 1.5mm;',
  '            border:0.2mm solid #000;}',
  '.kg tr.kb{height:3.8mm;}',
  '.kg td.wide{font-size:6.5pt;line-height:1.05;}',
  '.kg td.wide.em{font-size:8.5pt;font-weight:bold;}',
  // 2slot分の横長セル（査定理由の原文）。全文を出すため折り返しを許し、
  //   長さに応じて段階的に縮小する（「…」での省略・途中切り捨ては行わない）。
  '.kg td.sp2{font-size:7pt;line-height:1.05;white-space:normal;word-wrap:break-word;}',
  '.kg td.sp2.lg65{font-size:6.5pt;}',
  '.kg td.sp2.lg60{font-size:6pt;}',
  '.kg td.sp2.lg55{font-size:5.5pt;}',
  /* 間隔 */
  '.gap{height:0.5mm;font-size:0;line-height:0;}',
  /* ⓒⓓ 記録表（30行） */
  '.rec{width:200mm;border-collapse:collapse;table-layout:fixed;}',
  '.rec th,.rec td{border:0.25mm solid #000;padding:0;text-align:center;overflow:hidden;}',
  '.rec th{background:#e8e8e8;font-weight:bold;}',
  '.rec th.g1{height:3.5mm;font-size:7pt;}',
  // 個別列名は必ず1行。7mm列(内寸6.5mm)に対し 2字=5.5pt(3.9mm) / 3字=5.0pt(5.3mm)。
  //   nowrap でブラウザの自動折り返しを止め、clip も「…」も起こさない幅に収めている。
  '.rec th.g2{height:4.5mm;font-size:5.5pt;line-height:1.0;white-space:nowrap;',
  '           padding:0 0.2mm;overflow:visible;}',
  '.rec th.g2.h3{font-size:5pt;}',                          // 3字（スマホ／メール）
  // 空欄セルも font-size/line-height を明示する。未指定だと body の 8pt/1.3 を継承し、
  //   高さ指定(最小値)を超えて実描画が約3.9mmになり30行が収まらない（ピクセル実測で是正）。
  '.rec td{height:3.15mm;font-size:6pt;line-height:1.0;}', // 30行 × 3.15mm = 94.5mm
  '.rec td.pre{font-size:7pt;font-weight:bold;line-height:1.0;}',     // ●（登録済み履歴の印）
  '.rec td.txt{font-size:6pt;text-align:left;padding:0 0.5mm;line-height:1.0;}',
  /* 連絡方法/対応結果の境界＝太い縦罫 */
  '.rec .vl{border-left-width:0.7mm;}',
  '.rec .vr{border-right-width:0.7mm;}',
  /* 5行ごとの太い横罫（数えやすさ） */
  '.rec tr.b5 td{border-bottom-width:0.7mm;}',
  /* ⓕ 下部注意書き 4mm */
  '.cnote{width:200mm;height:4mm;border:0.4mm solid #000;padding:0.35mm 1.5mm;font-size:5.5pt;',
  '      font-weight:bold;line-height:1.05;overflow:hidden;}',
  '.cnote.auto{height:auto;}',
  /* ---- 右メモ欄（見出しと罫線だけ・データは入れない） ---- */
  '.memo{width:82mm;border:0.5mm solid #000;height:187mm;overflow:hidden;}',
  '.memo .mh{height:4.5mm;background:#000;color:#fff;font-size:7pt;font-weight:bold;',
  '         padding:0.5mm 1.5mm;line-height:1.1;}',
  '.memo .ml{height:6.5mm;border-bottom:0.25mm solid #777;}',
  '.reissue{font-size:7pt;font-weight:normal;background:#e0e0e0;padding:0.4mm 1.5mm;border:0.3mm solid #000;}'
].join('\n');

/* 一覧の1ページあたり行数。変換器まかせの自然改ページだと各ページの見出し繰り返しと
 *   ページ数が読めないため、自前で区切って確定させる。
 *   【2026-08-05 A4横向き】198mm − 見出し18mm − 集計/注記26mm(最終ページのみ) ÷ 行高5.5mm ≒ 28行。 */
var FPDF_LIST_ROWS_PER_PAGE = 28;

/** 一覧ページのHTML（複数ページ。各ページ先頭に見出し行を繰り返す）。 */
function fpdfRenderListPages_(cards, opts){
  var h = [];
  var pages = Math.max(1, Math.ceil(cards.length / FPDF_LIST_ROWS_PER_PAGE));
  for (var p = 0; p < pages; p++){
    var from = p * FPDF_LIST_ROWS_PER_PAGE, to = Math.min(from + FPDF_LIST_ROWS_PER_PAGE, cards.length);
    var isLast = (p === pages - 1);
    h.push('<div class="page">');
    h.push('<div class="lst-head">');
    h.push('<div class="lst-title">本日の追客一覧　' + fpdfEsc_(opts.dateLabel)
         + (pages > 1 ? ('　（' + (p + 1) + '/' + pages + '）') : '') + '</div>');
    h.push('<div class="lst-sub">作成: ' + fpdfEsc_(opts.createdLabel) + '　／　作成者: ' + fpdfEsc_(opts.author)
         + '　／　対象: ' + cards.length + '件　／　優先度: ★★★=最優先　★★=優先　★=通常</div>');
    h.push('</div>');
    // 列幅合計 = 8+18+18+35+28+23+30+70+25+14+8+8 = 285mm（A4横向きの印刷可能幅）
    h.push('<table class="lst"><colgroup>'
      + '<col style="width:8mm"><col style="width:18mm"><col style="width:18mm"><col style="width:35mm">'
      + '<col style="width:28mm"><col style="width:23mm"><col style="width:30mm"><col style="width:70mm">'
      + '<col style="width:25mm"><col style="width:14mm"><col style="width:8mm"><col style="width:8mm">'
      + '</colgroup><thead><tr>'
      + '<th>順</th><th>優先度</th><th>担当者</th><th>顧客名</th><th>顧客番号</th><th>前回対応日</th>'
      + '<th>前回対応結果</th><th>本日行う内容</th><th>希望連絡時間</th><th>期限超過</th><th>完了</th><th>次回日</th>'
      + '</tr></thead><tbody>');
    if (!cards.length){
      h.push('<tr><td class="c" colspan="12">本日の対象はありません</td></tr>');
    }
    for (var i = from; i < to; i++){
      var c = cards[i];
      h.push('<tr' + (i % 2 ? ' class="odd"' : '') + '>'
        + '<td class="c">' + (i + 1) + '</td>'
        + '<td class="c ' + c.priCls + '">' + c.priMark + '<br>' + fpdfEsc_(c.priLabel) + '</td>'
        + '<td>' + fpdfEsc_(fpdfClip_(c.staff, 8)) + '</td>'
        + '<td>' + fpdfEsc_(fpdfClip_(c.name, 14)) + '</td>'
        + '<td>' + fpdfEsc_(fpdfClip_(c.custNo, 16)) + '</td>'
        + '<td class="c">' + fpdfEsc_(c.lastDate) + '</td>'
        + '<td>' + fpdfEsc_(fpdfClip_(c.lastResult, 14)) + '</td>'
        + '<td>' + fpdfEsc_(fpdfClip_(c.nextContent, 34)) + '</td>'
        + '<td>' + fpdfEsc_(fpdfClip_(c.hopeTime, 12)) + '</td>'
        + '<td class="c">' + (c.overdue > 0 ? (c.overdue + '日') : '—') + '</td>'
        + '<td class="c"><span class="chk"></span></td>'
        + '<td class="c"><span class="chk"></span></td>'
        + '</tr>');
    }
    h.push('</tbody></table>');
    if (isLast){
      // 集計欄: 対象件数だけ印字済み。残りは対応後に手書きで集計する記入欄。
      h.push('<table class="sum">'
        + '<tr><th>本日の対象件数</th><td>' + cards.length + ' 件</td>'
        + '<th>対応完了件数</th><td><span class="box">&nbsp;</span> 件 / ' + cards.length + '</td></tr>'
        + '<tr><th>次回日設定済み件数</th><td><span class="box">&nbsp;</span> 件 / ' + cards.length + '</td>'
        + '<th>未対応件数</th><td><span class="box">&nbsp;</span> 件 / ' + cards.length + '</td></tr>'
        + '<tr><th>対応終了件数</th><td colspan="3"><span class="box">&nbsp;</span> 件（連絡不要・対応終了・売却済み・媒介取得済み等）</td></tr>'
        + '</table>');
      h.push('<div class="note">※この一覧と各カルテの正本は追客ツール（スプレッドシート）です。'
           + '対応後は必ずツールへ結果・次回対応日・次回対応内容を登録してください。</div>');
    }
    h.push('</div>');
  }
  return { html: h.join('\n'), pages: pages };
}

/* 記録表の14列。幅合計 = 14+14+7*10+26+76 = 200mm（左カルテ欄の幅）
 *   3〜6列目 = 連絡方法（担当者が手書きで○）／7〜12列目 = 対応結果（同）
 *   【2026-08-04 改訂】
 *     ・見出しを短縮し、<br>と複数spanによる強制改行を廃止して全て1行表示にした。
 *       7mm(内寸6.5mm)に対し、3字は5.0pt=5.3mm・2字は5.5pt=3.9mm で収まる。
 *     ・「その他」列を削除（15列→14列）。この列は●が付く条件が元々存在せず
 *       手書き用の空列だったため、情報は失われない。既存列へ安全に分類できない
 *       履歴内容は推測で●を付けず「簡単なメモ」列に文字として残す（従来どおり）。
 *     ・空いた7mmは「簡単なメモ」列へ回す（69mm→76mm）。○列の幅は7mmのまま。
 *   name は06ログの判定キー（fpdfRecordFlags_ の戻り値）で、表示ラベルとは独立。 */
var FPDF_REC_CONTACT = [
  { label: 'スマホ', name: 'スマホ',   cls: 'h3' },   // 3字＝5.0pt
  { label: '固定',   name: '固定電話' },
  { label: 'SMS',    name: 'SMS' },
  { label: 'メール', name: 'メール',   cls: 'h3' }    // 3字＝5.0pt
];
var FPDF_REC_RESULT = [
  { label: '不通', name: '不通' },
  { label: '通電', name: '通電' },
  { label: '留守', name: '留守電' },
  { label: '送信', name: '送信' },
  { label: '返信', name: '返信' },
  { label: 'アポ', name: 'アポ' }
];
/* 記録表の行数。既存履歴 最大5件 ＋ 手書き用空欄 最低25行 = 30行（2026-08-03 A4横向き版） */
var FPDF_REC_ROWS = FPDF_REC_HIST_MAX + FPDF_REC_BLANK_MIN;   // 5 + 25 = 30

/** 記録表（30行 × 14列）のHTML。5行ごと（5/10/15/20/25/30行目）の下に太い横罫を入れる。
 *   records を渡すと既存06履歴を●で印字する（渡さなければ全行空欄＝手書き用）。 */
function fpdfRenderRecordTable_(records){
  var h = [];
  h.push('<table class="rec"><colgroup>');
  h.push('<col style="width:14mm"><col style="width:14mm">');                 // 日付 / 時間
  for (var a = 0; a < FPDF_REC_CONTACT.length + FPDF_REC_RESULT.length; a++)  // ○列10本
    h.push('<col style="width:7mm">');
  h.push('<col style="width:26mm"><col style="width:76mm">');                 // 次回対応日時 / メモ
  h.push('</colgroup><thead>');
  // 上段: グループ見出し
  h.push('<tr>'
    + '<th class="g1" rowspan="2">日付</th>'
    + '<th class="g1 vr" rowspan="2">時間</th>'
    + '<th class="g1" colspan="' + FPDF_REC_CONTACT.length + '">連絡方法</th>'
    + '<th class="g1 vl vr" colspan="' + FPDF_REC_RESULT.length + '">対応結果</th>'
    + '<th class="g1" rowspan="2">次回対応日時</th>'
    + '<th class="g1" rowspan="2">簡単なメモ</th>'
    + '</tr>');
  // 下段: 個別列名（すべて1行表示。cls が付く列だけフォントを1段小さくする）
  h.push('<tr>');
  FPDF_REC_CONTACT.forEach(function(c){
    h.push('<th class="g2' + (c.cls ? ' ' + c.cls : '') + '">' + fpdfEsc_(c.label) + '</th>');
  });
  FPDF_REC_RESULT.forEach(function(c, i){
    var cls = 'g2' + (c.cls ? ' ' + c.cls : '')
            + (i === 0 ? ' vl' : '') + (i === FPDF_REC_RESULT.length - 1 ? ' vr' : '');
    h.push('<th class="' + cls + '">' + fpdfEsc_(c.label) + '</th>');
  });
  h.push('</tr></thead><tbody>');
  // 列: 1=日付 2=時間 / 3〜6=連絡方法 / 7〜12=対応結果 / 13=次回対応日時 14=メモ
  //   太い縦罫: 時間の右(vr) / 対応結果の左(vl=メール列の右) / 対応結果の右(vr=アポ列の右)
  var recs = records || [];
  for (var r = 1; r <= FPDF_REC_ROWS; r++){
    var rec = recs[r - 1] || null;
    var filled = !!(rec && rec.filled);
    h.push('<tr' + (r % 5 === 0 ? ' class="b5"' : '') + '>');
    // 日付 / 時間
    h.push('<td class="txt">' + (filled ? fpdfEsc_(rec.date) : '&nbsp;') + '</td>');
    h.push('<td class="txt vr">' + (filled ? fpdfEsc_(rec.time) : '&nbsp;') + '</td>');
    // 連絡方法4列
    FPDF_REC_CONTACT.forEach(function(w, i){
      var on = filled && rec.ways && rec.ways[w.name];
      h.push('<td' + (on ? ' class="pre"' : '') + '>' + (on ? '●' : '&nbsp;') + '</td>');
    });
    // 対応結果6列
    FPDF_REC_RESULT.forEach(function(x, i){
      var on = filled && rec.results && rec.results[x.name];
      var cls = (i === 0 ? 'vl ' : '') + (i === FPDF_REC_RESULT.length - 1 ? 'vr ' : '') + (on ? 'pre' : '');
      cls = cls.replace(/\s+$/, '');
      h.push('<td' + (cls ? ' class="' + cls + '"' : '') + '>' + (on ? '●' : '&nbsp;') + '</td>');
    });
    // 次回対応日時 / 簡単なメモ
    h.push('<td class="txt">' + (filled ? fpdfEsc_(rec.next) : '&nbsp;') + '</td>');
    h.push('<td class="txt">' + (filled ? fpdfEsc_(rec.memo) : '&nbsp;') + '</td>');
    h.push('</tr>');
  }
  h.push('</tbody></table>');
  return h.join('\n');
}

/** カルテ上部の共通ヘッダー 11mm（左右にまたがる。幅285mm）。
 *   反響受付日時／顧客番号／顧客名／年齢／期限超過日数／優先度／表題「売り追客カルテ」。
 *   ★片面印刷のみを前提とし、印刷面や綴じ方向に関する表記は一切持たない。 */
function fpdfCardReceipt_20260925_(card){
  var items = [];
  ((card && card.sections) || []).forEach(function(section){
    items = items.concat(section.items || []);
  });
  var labels = ['受付日時', '反響日時', '反響送信日時', '受付日', '反響日'];
  for (var i = 0; i < labels.length; i++){
    var matches = items.filter(function(it){ return it.label === labels[i] && fpdfStr_(it.value); });
    var master = matches.filter(function(it){ return it.from === '01'; });
    var pick = (master.length ? master : matches)[0];
    if (pick) return fpdfStr_(pick.value);
  }
  return fpdfStr_(card && card.recvDate) || '未登録';
}

function fpdfRenderPageHeader_(k){
  return '<div class="ph"><table><tr>'
    + '<td style="width:64mm">反響対応日（反響受付日時）<br><span class="rd">' + fpdfEsc_(fpdfCardReceipt_20260925_(k)) + '</span></td>'
    + '<td style="width:27mm">顧客番号<br><span class="v">' + fpdfEsc_(k.custNo) + '</span></td>'
    + '<td style="width:60mm">顧客名<br><span class="nm">' + fpdfEsc_(k.name) + '</span></td>'
    + '<td style="width:17mm">年齢<br><span class="v">' + fpdfEsc_(fpdfCardAge_20260911_(k)) + '</span></td>'
    + '<td style="width:32mm"><span class="badge ' + (k.overdue > 0 ? 'over' : 'today') + '">'
    +   fpdfEsc_(k.overdueLbl) + '</span></td>'
    + '<td style="width:28mm"><span class="pri-box">' + k.priMark + ' ' + fpdfEsc_(k.priLabel) + '</span></td>'
    + '<td class="title">売り追客カルテ</td>'
    + '</tr></table></div>';
}

/* 右メモ欄の構成（見出し4.5mm ＋ 罫線6.5mm × 本数）。★顧客データは一切入れない。
 *   【2026-08-05 改訂】「次回対応日時・内容」ブロックは廃止した。
 *     左の記録表に「次回対応日時」「簡単なメモ」列が既にあり内容が重複するため。
 *     空いた分は 会話メモ 15→18行 / 反応・懸念 3→4行 / 約束事項 3→4行 へ再配分。
 *   2026-09-11: 会話メモを2行分下げ、先頭に手書きの査定書チェック2段を追加。
 *   合計 = 13 + (4.5+16×6.5) + (4.5+4×6.5) + (4.5+4×6.5) = 182.5mm */
var FPDF_MEMO_BLOCKS = [
  { title: '会話メモ',           lines: 16 },
  { title: '顧客の反応・懸念',    lines: 4 },
  { title: '約束事項',           lines: 4 }
];

/** 右メモ欄（82mm × 187mm）。見出しと罫線のみを印刷する。 */
function fpdfRenderMemoColumn_(){
  var h = ['<div class="memo">' + fpdfAssessmentChecks_20260911_()];
  FPDF_MEMO_BLOCKS.forEach(function(b){
    h.push('<div class="mh">' + fpdfEsc_(b.title) + '</div>');
    for (var i = 0; i < b.lines; i++) h.push('<div class="ml"></div>');
  });
  h.push('</div>');
  return h.join('\n');
}

/* 顧客情報グリッドの表示グループ。黒帯の本数を抑えるため分類セクションを4群へまとめる。 */
var FPDF_KARTE_GROUPS = [
  { title: '顧客・連絡先',       from: ['顧客基本情報', '連絡先'] },
  { title: '物件情報',           from: ['物件情報'] },
  { title: '売却条件・対応状況',  from: ['売却条件', '現在の対応状況'] },
  { title: '次回対応・メモ',      from: ['次回対応', '重要メモ', 'その他の登録情報'] }
];
/* 明細の最大行数（必須以外の列を落とす基準）。実測で1行≒3.6mm・黒帯4本≒15.2mm。
 *   ★必須項目(req=1)はこの上限に関係なく必ず載せるため、必須だけで上限を超えることはある。
 *     その場合でも左カルテ欄が198mmを超えないよう、行のフォント・padding・kw2高さを
 *     詰めてある（PNGのピクセル実測で検証）。 */
/*   【2026-08-04】行数の数え方を描画（fpdfKarteRowsOf_）と一致させた。従来の
 *     「ceil(狭い項目数/4)+全幅行」は、全幅項目に割り込まれてできる半端行を数えられず
 *     実際の描画行数より少なく出ていた。正確化に伴い、現在の表示内容を1件も落とさない
 *     実測値（架空サンプルで17行）に上限を合わせる。左カルテ欄の物理的な収まりは
 *     PNGのピクセル実測で別途担保している（下端まで余裕7mm前後）。 */
var FPDF_KARTE_GRID_ROWS = 18;
/* 全幅1行（colspan）にする値の長さのしきい値。 */
var FPDF_KARTE_WIDE_LEN = 26;
/* 長さに関わらず必ず全幅1行にする項目。住所・メールは全文を1行で読めることを優先する。
 *   （2026-08-05 実紙確認: 物件住所とメールアドレスが狭いセルで2行に折れ、
 *     その行だけ高さが倍になって顧客情報欄が設計値74.4mmを超え、
 *     下部注意書きが overflow:hidden で切れていたため。） */
var FPDF_KARTE_FORCE_WIDE_RE = /^(物件住所|査定対象物件住所|メールアドレス)$/;
/* 全幅セルの1行に収まる文字数（197−ラベル17−padding ≒ 178mm / 7.5pt=2.65mm ≒ 67字。安全側で60）。 */
var FPDF_KARTE_WIDE_1LINE = 60;
/* 全幅セルの最大表示長（2行相当）。これを超えた分だけ末尾を「…」にする。
 *   ★FPDF_KARTE_NOCLIP_RE に該当する項目（電話/メール/住所/建物/ステータス/次回対応日）は
 *     長さに関わらず省略しない。 */
var FPDF_KARTE_WIDE_MAX = 120;

/* PDFに印刷するときだけ使う短縮ラベル（2026-08-04）。
 *   ★元データの列名・取得処理・検索処理・分類判定（FPDF_KARTE_* の正規表現群）は
 *     すべて元ラベルのまま動く。ここで置き換えるのは <th> に出す文字だけ。
 *   ★意味が変わる／分かりにくくなるものは短縮しない（例: 電話番号・顧客名・注意点）。
 *   ★「依頼者住所→顧客住所」と「査定対象物件住所→物件住所」は別物として区別する。 */
var FPDF_KARTE_LABEL_SHORT = {
  '現在ステータス': 'ステータス',
  '連絡が取れやすい時間帯': '連絡時間',
  'メールアドレス': 'メール',
  '携帯電話番号': '携帯',
  '固定電話番号': '固定電話',
  '依頼者郵便番号': '郵便番号',
  '依頼者住所': '顧客住所',
  '査定対象物件住所': '物件住所',
  '前回対応結果': '前回結果',
  '次回対応日': '次回日',
  '次回対応内容': '次回内容',
  '売却希望時期': '売却時期',
  // 価格系は「希望額」へ統一（固定配置ブロックの1段目）。同義列が複数あっても表示は1項目。
  '売却希望価格': '希望額',
  '希望価格': '希望額',
  '査定価格': '査定額',
  // 反響時の申告原文（01 AG/AH/AI列）。原文は加工せず、表示名だけ短くする。
  '査定理由原文': '査定理由',
  '物件状況原文': '物件状況',
  '物件との関係原文': '名義関係',
  '査定書送付日': '査定送付日',
  '連絡上の注意事項': '連絡注意',
  'マンション名': 'マンション',
  '部屋番号': '部屋',
  '建物面積': '建物㎡',
  '土地面積': '土地㎡',
  '専有面積': '専有㎡',
  '延べ床面積': '延床㎡'
};
/** 表示用ラベル（未登録のものは元のまま）。判定には使わない。 */
function fpdfKarteLabelText_(label){
  var s = fpdfStr_(label);
  return FPDF_KARTE_LABEL_SHORT[s] || s;
}
/* ---- 顧客情報の固定配置（2026-08-04・表示レイアウトのみ） ----
 *   4対/行の自動配置に任せると、関連項目が横並びになったり列位置がずれたりするため、
 *   下記の2ブロックだけは「同じslot（＝同じラベル列・値列）の連続行」へ明示配置する。
 *     slot0: 希望額 → 査定額 → AI査定額     （価格を縦に見比べる）
 *     slot1: 対応段階 → ステータス           （対応状況を縦に見る）
 *   ★スプレッドシートの列名・ヘッダー検索・データ取得処理は一切変更していない。
 *     ここで行うのは「表示ラベルの付け替え」と「表示位置の固定」だけ。
 *   ★査定額・AI査定額は元データを持たない手書き記入欄。値は必ず空文字にし、
 *     0円・未入力・— などの文字は入れない（from は同名列があった場合に
 *     通常配置へ二重表示させないための除外指定であって、取得元ではない）。 */
var FPDF_KARTE_FIXED_GROUP = '売却条件・対応状況';
/* 固定項目の定義。from は「取得元の候補列（優先順）」で、同名の列を通常配置から
 *   外す指定も兼ねる。blank=true はデータを取らない手書き欄。span=2 は値欄を
 *   2slot分の横長にする（査定理由の原文を1〜2行で全文表示するため）。 */
var FPDF_KARTE_FIXED_DEFS = {
  '希望額':     { from: ['売却希望価格', '希望価格', '希望額'] },
  '査定額':     { from: ['査定額', '査定価格'],     blank: true },
  'AI査定額':   { from: ['AI査定額', 'AI査定価格'], blank: true },
  '対応段階':   { from: ['対応段階'] },
  'ステータス': { from: ['現在ステータス'] },
  // 査定理由は AG「査定理由原文」を優先し、空欄のときだけ既存の「売却理由」へフォールバック。
  //   どちらを採用しても表示は1項目だけ（もう一方は通常配置から除外される）。
  '査定理由':   { from: ['査定理由原文', '売却理由'], span: 2 },
  '物件状況':   { from: ['物件状況原文'] },
  '名義関係':   { from: ['物件との関係原文'] }
};
/* 固定領域の並び（3行 × 4slot）。null のセルは通常項目を流し込む空きslot。
 *     行0: 希望額   / 対応段階   / 査定理由（2slot分の横長）
 *     行1: 査定額   / ステータス / 物件状況 / 名義関係
 *     行2: AI査定額 / （以降は残りの項目を現在の優先順位で配置）        */
var FPDF_KARTE_FIXED_LAYOUT = [
  ['希望額',   '対応段階',   '査定理由', null],
  ['査定額',   'ステータス', '物件状況', '名義関係'],
  ['AI査定額', null,         null,       null]
];
/** 固定項目1つ分を作る。同義列はすべて通常配置から除外し、表示は1項目だけにする。
 *   値の選択: from の優先順に見て「値が入っている最初の列」。全部空なら先頭列（空欄表示）。
 *   連結・大小比較による選択はしない。 */
function fpdfKarteFixedPick_(items, used, label){
  var def = FPDF_KARTE_FIXED_DEFS[label] || {};
  var found = [];
  (def.from || []).forEach(function(name){
    items.forEach(function(it, j){
      if (used[j] || fpdfStr_(it.label) !== name) return;
      used[j] = true;                       // 同義列は通常配置から外す（重複表示の防止）
      found.push(it);
    });
  });
  var base = { label: label, req: 1, fixed: 1, span: def.span || 1 };
  if (def.blank){ base.value = ''; base.emph = 0; return base; }
  var pick = null;
  for (var i = 0; i < found.length; i++){ if (fpdfStr_(found[i].value)){ pick = found[i]; break; } }
  if (!pick) pick = found.length ? found[0] : null;
  base.value = pick ? fpdfStr_(pick.value) : '';
  base.emph = pick ? (pick.emph || 0) : 0;
  return base;
}
/** グループ1つ分の行構成を作る（数え上げと描画で同じ結果を使う）。
 *   戻り値: [{ cells:[4つ分] } | { wide: item, two: 0|1 }] */
function fpdfKarteRowsOf_(group){
  var items = group.items || [], used = {}, fixedRows = null;
  if (group.title === FPDF_KARTE_FIXED_GROUP){
    fixedRows = FPDF_KARTE_FIXED_LAYOUT.map(function(defRow){
      return defRow.map(function(label){
        return label ? fpdfKarteFixedPick_(items, used, label) : null;
      });
    });
  }
  var rest = items.filter(function(it, j){ return !used[j]; });
  var rows = [];
  if (!fixedRows){
    // 固定配置なしのグループは従来どおり「出現順に4対/行、長い値はその場で全幅行」
    var cur = null;
    rest.forEach(function(it){
      if (fpdfKarteIsWide_(it)){
        cur = null;
        rows.push({ wide: it, two: fpdfKarteItemRows_(it) === 2 ? 1 : 0 });
        return;
      }
      if (!cur || cur.n === 4){ cur = { cells: [null, null, null, null], n: 0 }; rows.push(cur); }
      cur.cells[cur.n] = it; cur.n++;
    });
    return rows;
  }
  // 固定配置あり: 予約行を先に作り、空きslotへ通常項目を流し込む
  var narrowQ = [], wideQ = [];
  rest.forEach(function(it){ (fpdfKarteIsWide_(it) ? wideQ : narrowQ).push(it); });
  fixedRows.forEach(function(cells){
    // span=2 の直後のslotは値欄に飲み込まれるため、通常項目を入れない
    for (var c = 0; c < 4; c++){
      if (cells[c] && cells[c].span === 2){ cells[c + 1] = undefined; c++; continue; }
      if (!cells[c] && narrowQ.length) cells[c] = narrowQ.shift();
    }
    rows.push({ cells: cells });
  });
  while (narrowQ.length){
    var cs = [null, null, null, null];
    for (var c2 = 0; c2 < 4 && narrowQ.length; c2++) cs[c2] = narrowQ.shift();
    rows.push({ cells: cs });
  }
  wideQ.forEach(function(it){ rows.push({ wide: it, two: fpdfKarteItemRows_(it) === 2 ? 1 : 0 }); });
  return rows;
}

/* 2slotの横長セル（査定理由）の値の長さ別クラス。
 *   幅は 36+14+36 = 86mm（内寸約84mm）。7pt=2.47mm/字なら1行に約34字、2行で約68字。
 *   「…」での省略や途中切り捨てはせず、字数に応じて 7pt → 6.5pt → 6pt → 5.5pt と
 *   段階的に縮める。5.5ptでも2行に収まらない長さは縮小せずそのまま出す（切らない）。 */
var FPDF_KARTE_LONG_STEPS = [
  { max: 68, cls: '' },        // 7pt で2行以内
  { max: 78, cls: 'lg65' },    // 6.5pt
  { max: 90, cls: 'lg60' },    // 6pt
  { max: 104, cls: 'lg55' }    // 5.5pt（下限）
];
function fpdfKarteLongClass_(value){
  var n = fpdfStr_(value).length;
  for (var i = 0; i < FPDF_KARTE_LONG_STEPS.length; i++){
    if (n <= FPDF_KARTE_LONG_STEPS[i].max) return FPDF_KARTE_LONG_STEPS[i].cls;
  }
  return 'lg55';               // 下限。これ以上は縮めず、切りもしない
}

/** ラベルセルのクラス。14mm(内寸12.6mm)に1行で収める。
 *   5.5pt: 全角5字=9.7mm / 6〜7字は5.0pt(最大12.3mm)へ落として1行を維持。
 *   8字以上は稀なため折り返しを許可する（clipや「…」で欠落させないことを優先）。 */
function fpdfKarteLabelClass_(label){
  var n = fpdfKarteLabelText_(label).length;
  if (n <= 5) return '';
  return n <= 7 ? 'lb6' : 'lbw';
}

/** 分類セクションを表示グループ4つへまとめる（純粋）。 */
function fpdfKarteGroups_(sections){
  var byTitle = {};
  (sections || []).forEach(function(s){ byTitle[s.title] = s.items; });
  var out = [];
  FPDF_KARTE_GROUPS.forEach(function(g){
    var items = [];
    g.from.forEach(function(t){ if (byTitle[t]) items = items.concat(byTitle[t]); });
    if (items.length) out.push({ title: g.title, items: items });
  });
  return out;
}
/** その項目を全幅1行で出すか（長さしきい値 or 強制指定）。 */
function fpdfKarteIsWide_(it){
  return FPDF_KARTE_FORCE_WIDE_RE.test(fpdfStr_(it.label))
      || fpdfStr_(it.value).length > FPDF_KARTE_WIDE_LEN;
}
/** 1項目が占める行数。狭い項目は1/4行、全幅は1行（長文は2行）。 */
function fpdfKarteItemRows_(it){
  if (!fpdfKarteIsWide_(it)) return 0;                        // 狭い＝4対/行でまとめて数える
  return fpdfStr_(it.value).length > FPDF_KARTE_WIDE_1LINE ? 2 : 1;   // 全幅1行 or 2行
}
/** グリッドの行数を数える（黒帯は含めない）。描画と同じ fpdfKarteRowsOf_ で数えるため、
 *   固定配置で予約された行や、査定額・AI査定額の手書き行も正しく計上される。 */
function fpdfKarteGridRows_(groups){
  var rows = 0;
  (groups || []).forEach(function(g){
    fpdfKarteRowsOf_(g).forEach(function(r){ rows += r.wide ? (r.two ? 2 : 1) : 1; });
  });
  return rows;
}
/** 行数上限に収まるよう調整する。
 *   ★落とすのは必須以外(req=0)の項目だけ。必須項目は上限を超えても必ず残す。
 *   ★「未表示のN件」といった代替表示は行わない（2026-08-04 の確定仕様）。 */
function fpdfFitKarteGroups_(groups, maxRows){
  var g = groups.map(function(x){ return { title: x.title, items: x.items.slice() }; });
  var droppedOptional = 0;
  var findLastOptional = function(){
    for (var i = g.length - 1; i >= 0; i--){
      for (var j = g[i].items.length - 1; j >= 0; j--){ if (!g[i].items[j].req) return [i, j]; }
    }
    return null;
  };
  while (fpdfKarteGridRows_(g) > maxRows){
    var at = findLastOptional();
    if (!at) break;                       // 残りは必須のみ＝これ以上は落とさない
    g[at[0]].items.splice(at[1], 1);
    droppedOptional++;
  }
  return { groups: g.filter(function(x){ return x.items.length; }), droppedOptional: droppedOptional };
}

/** 顧客情報グリッド（4対/行）のHTML。列幅 = (14 + 36) × 4 = 200mm（左カルテ欄の幅）
 *   ★ラベル16→14mm / 値34→36mm。メールアドレス(半角25字≒33mm)が1行に収まる幅を確保し、
 *     「メールアドレ/ス」のようなラベル折返しも減らす（2026-08-05 実紙確認の是正）。 */
function fpdfRenderKarteGrid_(groups){
  var h = ['<table class="kg"><colgroup>'];
  for (var c = 0; c < 4; c++) h.push('<col style="width:14mm"><col style="width:36mm">');
  h.push('</colgroup><tbody>');
  groups.forEach(function(g){
    h.push('<tr class="kb"><td colspan="8">' + fpdfEsc_(g.title) + '</td></tr>');
    fpdfKarteRowsOf_(g).forEach(function(row){
      if (row.wide){
        var it = row.wide, v = fpdfStr_(it.value);
        // 電話/メール/住所/建物/ステータス/次回対応日は長さに関わらず全文（省略しない）。
        //   それ以外の長文（次回対応内容・注意点・重要メモ等）は最大2行＝120字で「…」。
        var noClip = FPDF_KARTE_NOCLIP_RE.test(it.label);
        var shown  = noClip ? v : fpdfClip_(v, FPDF_KARTE_WIDE_MAX);
        var two    = shown.length > FPDF_KARTE_WIDE_1LINE;
        var lc = fpdfKarteLabelClass_(it.label);
        h.push('<tr' + (two ? ' class="kw2"' : '') + '><th' + (lc ? ' class="' + lc + '"' : '')
             + '>' + fpdfEsc_(fpdfKarteLabelText_(it.label))
             + '</th><td class="wide' + (it.emph ? ' em' : '') + '" colspan="7">'
             + fpdfEsc_(shown) + '</td></tr>');
        return;
      }
      // 4対/行。固定slotに項目が無い行や、行末の余りは空セルで埋めて列位置を保つ。
      //   undefined のセルは直前の span=2 に飲み込まれた分なので何も出さない。
      h.push('<tr>');
      row.cells.forEach(function(it){
        if (it === undefined) return;
        if (!it){ h.push('<th></th><td></td>'); return; }
        var lcn = fpdfKarteLabelClass_(it.label);
        var span = it.span === 2 ? ' colspan="3"' : '';
        var cs = [];
        if (it.emph) cs.push('em');
        // 2slotの横長セルは、原文を切らずに収めるため長さに応じて段階的に縮小する
        if (it.span === 2){
          cs.push('sp2');
          var lg = fpdfKarteLongClass_(it.value);
          if (lg) cs.push(lg);
        }
        h.push('<th' + (lcn ? ' class="' + lcn + '"' : '') + '>'
             + fpdfEsc_(fpdfKarteLabelText_(it.label)) + '</th><td' + span
             + (cs.length ? ' class="' + cs.join(' ') + '"' : '') + '>'
             + fpdfEsc_(fpdfStr_(it.value)) + '</td>');
      });
      h.push('</tr>');
    });
  });
  h.push('</tbody></table>');
  return h.join('\n');
}

/** 顧客カルテ1ページ（A4横向き・片面）。
 *   上部11mm=共通ヘッダー／本文187mm＝左200mm(顧客情報＋追客記録30行) ＋ 余白3mm ＋ 右82mm(手書きメモ)。 */
function fpdfRenderKartePage_(k, opts){
  var reissue = opts && opts.reissue;
  var fit = fpdfFitKarteGroups_(fpdfKarteGroups_(k.sections), FPDF_KARTE_GRID_ROWS);
  // ★「未表示の登録項目N件」という代替表示は行わない。
  //   必須項目は fpdfFitKarteGroups_ が落とさないため、この紙だけで追客できる。
  var note = '●は追客ツール登録済み履歴です。手書きした内容は対応後に追客ツールへ登録してください。'
           + '紙への記載だけでは対応完了になりません。';
  if (k.recordNote) note = k.recordNote + '　／　' + note;
  var left = [];
  left.push(fpdfRenderKarteGrid_(fit.groups));
  left.push('<div class="gap"></div>');
  left.push(fpdfRenderRecordTable_(k.records));
  left.push('<div class="gap"></div>');
  left.push('<div class="cnote' + (reissue ? ' auto' : '') + '">' + fpdfEsc_(note));
  if (reissue){
    left.push('<div class="reissue">【再発行】' + fpdfEsc_(reissue.at)
         + '　／　第' + fpdfEsc_(String(reissue.version)) + '版'
         + '　／　第' + fpdfEsc_(String(Math.max(1, Number(reissue.version) - 1)))
         + '版以前の旧用紙は破棄してください。</div>');
  }
  left.push('</div>');
  return '<div class="cust">' + fpdfRenderPageHeader_(k)
    + '<table class="body"><tr>'
    + '<td class="lcol">' + left.join('\n') + '</td>'
    + '<td class="mid"></td>'
    + '<td class="rcol">' + fpdfRenderMemoColumn_() + '</td>'
    + '</tr></table></div>';
}

/** 対象顧客ごとにA4縦・片面1ページを並べる。 */
function fpdfRenderCardPages_(kartes, opts){
  var h = [];
  for (var i = 0; i < kartes.length; i++) h.push(fpdfRenderKartePage_(kartes[i], opts));
  return h.join('\n');
}

/** PDF全体のHTML。
 *   ページ順: 一覧(1ページ以上) → 顧客A → 顧客B → …（1顧客=A4縦・片面1ページ）
 *   ★両面印刷用の空白調整ページ・表裏合わせ処理は 2026-08-04 に廃止した。 */
function fpdfBuildHtml_(opts){
  var cards = opts.cards || [];
  var h = [];
  h.push('<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8">');
  h.push('<title>' + fpdfEsc_(opts.kind) + ' ' + fpdfEsc_(opts.dateLabel) + '</title>');
  h.push('<style>' + FPDF_CSS + '</style></head><body>');
  if (opts.withList) h.push(fpdfRenderListPages_(cards, opts).html);
  h.push(fpdfRenderCardPages_(cards, opts));
  h.push('</body></html>');
  return h.join('\n');
}

/* ============================================================
 * 純粋層 ⑨: 終了理由の必須化（完了系のときのみ）
 *   ★ FPDF_REQUIRE_CLOSE_REASON=false の間は常に ok:true を返す＝既存挙動と完全同一。
 *   免除の設計対応:
 *     対応終了 / 連絡不要 / 媒介取得済み(=媒介契約済み) / 売却済み  … RULES で T='完了'
 *     他社決定                                                     … '他社進行中'(T=長期追客中)
 *                                                                     ＝次回対応日ありで運用する
 *     顧客から明確な連絡拒否                                        … '連絡不要'(J=連絡不要/T=完了)
 *   → 完了系(T='完了')は「次回対応日は不要／終了理由が必須」となる。
 * ========================================================== */
/* 自動付記（buildPerformedMemo_ / appendCallSpeedMemo_ が付けた部分）を除いた「人が書いた本文」を返す。
 *   実施ラベルは PERFORMED_LABELS(電話/SMS/メール/留守電/査定書送付)＋着信拒否を '/' 無空白で連結し、
 *   本文とは ' / '(前後スペースあり)で区切られる。この差でヘッダ部だけを落とす。 */
function fpdfStripAutoMemo_(memo){
  return fpdfStr_(memo)
    .replace(/^実施:\s*[^\s]*(\s*\/\s*)?/, '')   // 先頭の「実施: 電話/SMS / 」
    .replace(/(^|\s\/\s)架電速度:\s*[^/]*/, '')  // 末尾の「 / 架電速度: 1分以内」
    .trim();
}
function validateCloseReasonRequired_(payload, enabled){
  if (!enabled) return { ok: true, missing: [] };
  if (!payload || payload.isMemoOnly || !payload.isTerminal) return { ok: true, missing: [] };
  var reason = fpdfStripAutoMemo_(payload.memo);
  if (reason.length >= FPDF_CLOSE_REASON_MIN_LEN) return { ok: true, missing: [] };
  return { ok: false, missing: ['終了理由(B7対応メモ)'] };
}

/* ============================================================
 * ここから GAS 層（SpreadsheetApp / DriveApp / Session / Utilities を使う）
 * ========================================================== */

/** 01のヘッダー行と全行の「表示値」を読む（読み取り専用）。
 *   ★カルテは項目を固定列挙せず、ここで読んだ実ヘッダーを正本にする（§2 推測で項目を決めない）。
 *   ★getDisplayValues を使う＝03の画面に出ているのと同じ表記（日付書式・電話の先頭0）で印刷する。 */
function fpdfRead01Full_(ss){
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var lastRow = sh1.getLastRow(), lastCol = sh1.getLastColumn();
  var out = { headers: [], byRow: {} };
  if (lastRow < 2) return out;
  out.headers = sh1.getRange(1, 1, 1, lastCol).getValues()[0]
    .map(function(h){ return String(h == null ? '' : h).trim(); });
  var disp = sh1.getRange(2, 1, lastRow - 1, lastCol).getDisplayValues();
  for (var i = 0; i < disp.length; i++) out.byRow[i + 2] = disp[i];
  return out;
}

/** 01の1行を「ラベル=値」の配列へ。取込メモ(AK)は個別項目へ展開して連結する。 */
function fpdfRowToPairs_(full, rowNo){
  var vals = full.byRow[rowNo];
  if (!vals) return [];
  var pairs = [], memoText = '';
  for (var i = 0; i < full.headers.length; i++){
    var label = full.headers[i];
    if (!label) continue;
    var v = String(vals[i] == null ? '' : vals[i]).trim();
    if (FPDF_KARTE_MEMO_COLS.indexOf(label) >= 0){ memoText += ' / ' + v; continue; }
    pairs.push({ label: label, value: v, from: '01' });
  }
  // 希望時間内のスラッシュを保持するため、生メモを表示専用ヘルパーへ渡す（生メモ自体は印刷しない）。
  return pairs.concat(fpdfParseMemoPairs_(memoText), [{ label: '取込メモ', value: memoText, from: 'preference-raw' }]);
}

/** カルテ用の補助値（顧客番号・売却希望時期・査定書送付日・電話種別）をヘッダー名で解決する。 */
function fpdfExtrasFromPairs_(full, rowNo){
  var vals = full.byRow[rowNo] || [];
  var at = function(name){ var i = full.headers.indexOf(name); return i >= 0 ? String(vals[i] == null ? '' : vals[i]).trim() : ''; };
  var cNo = COL.reactionId;   // AE 反響ID＝顧客番号の正本
  return {
    custNo:     String(vals[cNo - 1] == null ? '' : vals[cNo - 1]).trim(),
    sellTiming: at('売却希望時期'),
    assessSent: at('査定書送付日'),
    contactPreference: crmContactPreferences_20260912_(at('注意点'), at('備考'), at('取込メモ'))
  };
}

/** カルテの項目から電話種別の有無を判定する（既存履歴の連絡方法○の推測回避に使う）。 */
function fpdfPhonesOfPairs_(pairs){
  var res = { mobile: false, landline: false };
  for (var i = 0; i < pairs.length; i++){
    if (!/(電話|TEL|携帯|スマホ|固定)/.test(pairs[i].label)) continue;
    var k = fpdfPhoneKind_(pairs[i].value);
    if (k === 'mobile') res.mobile = true;
    else if (k === 'landline') res.landline = true;
  }
  return res;
}

/** 06をカルテ用に読む（ヘッダー名解決・読み取り専用）。
 *   n2Read06_ は 次回対応日 を返さないため、記録表の「次回対応日時」列を埋める目的で別途読む。
 *   ★n2Read06_ 自体は一切変更しない（他機能の回帰を避けるため）。 */
function fpdfRead06ForKarte_(ss){
  var sh = ss.getSheetByName(SHEET_LOG);
  var byKey = {};
  if (!sh || sh.getLastRow() < 2) return byKey;
  var lastCol = sh.getLastColumn();
  var head = sh.getRange(1, 1, 1, lastCol).getValues()[0]
    .map(function(h){ return String(h == null ? '' : h).replace(/\s/g, ''); });
  var idx = function(names){ for (var i = 0; i < names.length; i++){ var j = head.indexOf(names[i]); if (j >= 0) return j; } return -1; };
  var cT = idx(['日時', '日付', 'タイムスタンプ']), cAct = idx(['アクション', '操作']),
      cRes = idx(['結果', '対応結果']), cMemo = idx(['メモ', '備考']),
      cNext = idx(['次回対応日']), cKey = idx(['顧客選択名', '選択名', '顧客キー']);
  if (cT < 0 || cKey < 0) return byKey;
  var vals = sh.getRange(2, 1, sh.getLastRow() - 1, lastCol).getValues();
  for (var i = 0; i < vals.length; i++){
    var row = vals[i];
    var key = String(row[cKey] == null ? '' : row[cKey]).trim();
    if (!key) continue;
    var t = fpdfToDate_(row[cT]);
    if (!t) continue;
    (byKey[key] = byKey[key] || []).push({
      t: t,
      act: (cAct >= 0 ? String(row[cAct] == null ? '' : row[cAct]).trim() : '')
         + (cRes >= 0 && row[cRes] ? (' ' + String(row[cRes]).trim()) : ''),
      memo: cMemo >= 0 ? String(row[cMemo] == null ? '' : row[cMemo]).trim() : '',
      nextDate: cNext >= 0 ? fpdfToDate_(row[cNext]) : null
    });
  }
  return byKey;
}

/** カルテ（顧客情報面＋追客記録面）をモデルへ付加する。pairs/logRows は純粋層で処理する。 */
function fpdfAttachKarte_(card, pairs, logRows){
  var phones = fpdfPhonesOfPairs_(pairs);
  var rec = fpdfBuildRecordRows_(logRows, phones);
  var secs = fpdfBuildKarteSections_(pairs);
  // 「前回対応結果」は01の列ではなく06ログの最終アクションから導く値のため、
  //   01列に同名項目が無ければ対応状況セクションへ足す（§6の必須項目）。
  if (card.lastResult && card.lastResult !== '—'){
    var hasLast = false;
    secs.forEach(function(s){ s.items.forEach(function(it){ if (it.label === '前回対応結果') hasLast = true; }); });
    if (!hasLast){
      var target = null;
      secs.forEach(function(s){ if (s.title === '現在の対応状況') target = s; });
      if (!target){ target = { title: '現在の対応状況', items: [] }; secs.push(target); }
      target.items.push({ label: '前回対応結果', value: card.lastResult, emph: 0, req: 1, from: '06' });
    }
  }
  card.sections   = secs;
  card.records    = rec.rows;
  // 注記は上限件数の定数から組み立てる（上限変更時に文言がずれないようにする）
  card.recordNote = rec.truncated
    ? ('直近' + FPDF_REC_HIST_MAX + '件を表示。以前の履歴は追客ツールを確認') : '';
  card.filledRows = rec.filledCount;
  card.phones     = phones;
  return card;
}

/** 06から顧客キー別の「最終対応」を作る（前回対応結果に使う）。読み取り専用。 */
function fpdfLast06ByKey_(log06){
  var out = {};
  var rows = (log06 && log06.rows) || [];
  for (var i = 0; i < rows.length; i++){
    var x = rows[i];
    if (!x.key || !x.t) continue;
    var cur = out[x.key];
    if (!cur || x.t > cur.t) out[x.key] = { t: x.t, staff: x.staff, act: x.act, memo: x.memo, assessDate: null };
    if (/査定書(?:送付|投函)/.test(String(x.act || ''))){
      var e = out[x.key];
      if (e && (!e.assessDate || x.t > e.assessDate)) e.assessDate = x.t;
    }
  }
  return out;
}

/** 本日の対象カルテ一覧を組み立てる（01/06 読み取りのみ）。
 *   opts.karte=true のとき、顧客情報面のセクションと追客記録面の既存履歴も付加する。 */
function fpdfCollectTodayCards_(ss, today, opts){
  var o       = opts || {};
  var rows01  = n2Read01_(ss);
  var log06   = n2Read06_(ss);
  var full    = fpdfRead01Full_(ss);
  var last06  = fpdfLast06ByKey_(log06);
  var byKeyRows = o.karte ? fpdfRead06ForKarte_(ss) : {};
  var cards = [], seen = {}, testSkipped = 0;
  for (var i = 0; i < rows01.length; i++){
    var r = rows01[i];
    if (!fpdfIsPdfTarget_(r, today)) continue;
    // 固定テスト顧客は本番PDFからは除外。プレビュー(opts.includeTest)だけは件数突合のため含める。
    if (!o.includeTest && isFixedTestCustomer_(r.name, r.key, r.BC, r.note)){ testSkipped++; continue; }
    if (seen[r.key]) continue;
    seen[r.key] = true;
    var card = fpdfBuildCardModel_(r, fpdfExtrasFromPairs_(full, r.row), (log06.byKey || {})[r.key], last06[r.key], today);
    if (o.karte) fpdfAttachKarte_(card, fpdfRowToPairs_(full, r.row), byKeyRows[r.key] || []);
    cards.push(card);
  }
  // 【2026-08-03】件数の上限打ち切り(limit)は廃止。実行者が選んでいない実顧客を
  //   「優先度上位N名」で自動抽出する経路を構造的に無くすため。
  return { cards: fpdfSortCards_(cards), testSkipped: testSkipped, total01: rows01.length };
}

/** 03のB5で選択中の顧客1名のカードモデルを組み立てる（読み取りのみ）。 */
function fpdfCollectSelectedCard_(ss, today){
  var sh03 = ss.getSheetByName(SHEET_ACTION);
  if (!sh03) throw new Error('シートが見つかりません: ' + SHEET_ACTION);
  // 表示専用の寛容resolver（登録用strict resolverは使わない＝書込み経路と完全に分離）
  var key = resolveSelectedCustomerKeyForRead_(sh03);
  if (!key) return { card: null, reason: '03のB5で顧客が選択されていません' };
  var rows01 = n2Read01_(ss);
  var hit = null;
  for (var i = 0; i < rows01.length; i++){ if (rows01[i].key === key){ hit = rows01[i]; break; } }
  if (!hit) return { card: null, reason: '選択中の顧客が01で特定できません' };
  var log06  = n2Read06_(ss);
  var full   = fpdfRead01Full_(ss);
  var last06 = fpdfLast06ByKey_(log06);
  var card = fpdfBuildCardModel_(hit, fpdfExtrasFromPairs_(full, hit.row), (log06.byKey || {})[key], last06[key], today);
  fpdfAttachKarte_(card, fpdfRowToPairs_(full, hit.row), fpdfRead06ForKarte_(ss)[key] || []);
  return { card: card, reason: '' };
}

/* ===== Drive ===== */
function fpdfGetOrCreateFolder_(parent, name){
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
/** 売り追客PDF / YYYY年 / MM月 [ / sub ] を作って返す */
function fpdfTargetFolder_(d, sub){
  var root = fpdfGetOrCreateFolder_(DriveApp.getRootFolder(), FPDF_ROOT_FOLDER);
  var y    = fpdfGetOrCreateFolder_(root, d.getFullYear() + '年');
  var m    = fpdfGetOrCreateFolder_(y, fpdfPad2_(d.getMonth() + 1) + '月');
  return sub ? fpdfGetOrCreateFolder_(m, sub) : m;
}
/** 同名ファイルがある場合は「_再作成HHmm」を付けて既存を保護する（上書きしない） */
function fpdfUniqueName_(folder, baseName, now){
  if (!folder.getFilesByName(baseName).hasNext()) return baseName;
  var stamp = fpdfPad2_(now.getHours()) + fpdfPad2_(now.getMinutes());
  var dot   = baseName.lastIndexOf('.');
  var stem  = dot > 0 ? baseName.substring(0, dot) : baseName;
  var ext   = dot > 0 ? baseName.substring(dot) : '';
  var name  = stem + '_再作成' + stamp + ext, n = 2;
  while (folder.getFilesByName(name).hasNext()){ name = stem + '_再作成' + stamp + '_' + n + ext; n++; }
  return name;
}
/** HTML → PDF を作成して保存し、ファイルを返す */
function fpdfSavePdf_(folder, fileName, html){
  var blob = Utilities.newBlob(html, 'text/html', 'src.html').getAs('application/pdf').setName(fileName);
  return folder.createFile(blob);
}

/* ===== 実行者 ===== */
function fpdfAuthor_(){
  var mail = '';
  try { mail = Session.getActiveUser().getEmail() || ''; } catch (e) {}
  try {
    if (mail && typeof STAFF_EMAIL_MAP !== 'undefined' && STAFF_EMAIL_MAP[mail.toLowerCase()]){
      return STAFF_EMAIL_MAP[mail.toLowerCase()] + '（' + mail + '）';
    }
  } catch (e2) {}
  return mail || '（不明）';
}

/* ===== 処理ログ（15_PDF出力ログ） ===== */
function fpdfLogSheet_(ss){
  var sh = ss.getSheetByName(FPDF_LOG_SHEET);
  if (!sh){
    sh = ss.insertSheet(FPDF_LOG_SHEET);
    sh.getRange(1, 1, 1, FPDF_LOG_HEADERS.length).setValues([FPDF_LOG_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    try {
      sh.setColumnWidth(1, 140); sh.setColumnWidth(2, 200); sh.setColumnWidth(5, 320);
      sh.setColumnWidth(6, 320); sh.setColumnWidth(10, 260); sh.setColumnWidth(11, 240);
    } catch (e) {}
  }
  return sh;
}
function fpdfWriteLog_(ss, rec){
  var sh  = fpdfLogSheet_(ss);
  var nos = (rec.custNos || []).join(',');
  if (nos.length > FPDF_LOG_CELL_MAX) nos = nos.substring(0, FPDF_LOG_CELL_MAX) + '…(以下省略)';
  var row = [
    fpdfFmtYmdHm_(rec.createdAt), rec.author, rec.targetDate, rec.count, nos,
    rec.url, rec.kind, rec.isReissue ? 'はい' : 'いいえ',
    (rec.version == null ? '' : rec.version), rec.fileName, (rec.note || '')
  ];
  var r = sh.getLastRow() + 1;
  sh.getRange(r, 1, 1, row.length).setValues([row]);
  return r;
}
/** その顧客が過去に何回PDFへ載ったか＋1 ＝ 今回の版番号（初回印刷=第1版） */
function fpdfNextCardVersion_(ss, custNo){
  var sh = ss.getSheetByName(FPDF_LOG_SHEET);
  if (!sh || sh.getLastRow() < 2 || !custNo) return 1;
  var vals = sh.getRange(2, 5, sh.getLastRow() - 1, 1).getValues();   // E列=対象顧客番号
  var n = 0;
  for (var i = 0; i < vals.length; i++){
    var list = String(vals[i][0] == null ? '' : vals[i][0]).split(',');
    for (var j = 0; j < list.length; j++){ if (list[j].trim() === custNo){ n++; break; } }
  }
  return n + 1;
}

/* ============================================================
 * メニュー関数 ①: 本日分・紙追客PDF作成
 *   ★メニュー名に「02_本日対応リスト」とは書かない。母集団が02の数式と完全一致しないため
 *     （未解決差分は followup_pdf_result_20260803.md 第9節。抽出条件自体は変更していない）。
 * ========================================================== */
function createTodayFollowupPdf(){
  var ss    = SpreadsheetApp.getActiveSpreadsheet();
  var now   = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  var got   = fpdfCollectTodayCards_(ss, today, { karte: true });
  var cards = got.cards;
  if (!cards.length){
    try { ss.toast('本日の追客対象が0件のためPDFは作成していません。', '本日分・紙追客PDF', 8); } catch (e) {}
    return { ok: false, count: 0, reason: '対象0件' };
  }

  var opts = {
    kind: FPDF_KIND_DAILY, withList: true, cards: cards,
    dateLabel: fpdfFmtYmdW_(today), createdLabel: fpdfFmtYmdHm_(now), author: fpdfAuthor_()
  };
  var html   = fpdfBuildHtml_(opts);
  var folder = fpdfTargetFolder_(today, '');                      // 本番＝月フォルダ直下
  var base   = fpdfFmtYmd_(today).replace(/\//g, '-') + '_本日追客一覧.pdf';
  var name   = fpdfUniqueName_(folder, base, now);
  var file   = fpdfSavePdf_(folder, name, html);

  fpdfWriteLog_(ss, {
    createdAt: now, author: opts.author, targetDate: fpdfFmtYmd_(today), count: cards.length,
    custNos: cards.map(function(c){ return c.custNo; }), url: file.getUrl(),
    kind: FPDF_KIND_DAILY, isReissue: false, version: '', fileName: name,
    note: 'A4横向き=一覧1ページ以上＋顧客ごとに1ページ(記録30行＋右メモ欄)'
        + (got.testSkipped ? ' / 固定テスト顧客' + got.testSkipped + '件を除外' : '')
  });
  try {
    ss.toast(cards.length + '件のPDFを作成しました（' + name + '）。ドライブ: '
      + FPDF_ROOT_FOLDER + '/' + today.getFullYear() + '年/' + fpdfPad2_(today.getMonth() + 1) + '月',
      '本日分・紙追客PDF', 12);
  } catch (e) {}
  return { ok: true, count: cards.length, url: file.getUrl(), fileName: name };
}

/* ============================================================
 * 純粋層 ⑪: 架空サンプル顧客（レイアウト確認専用）
 *   ★実在しない値だけで構成する。電話番号・メールアドレス・実在住所・実在顧客名は使わない。
 *   ★この関数は 01/03/06 を一切参照しない純粋関数（GAS APIも使わない）。
 *   優先度3段階・期限超過の有無・長文の省略表示を1回で目視確認できる組合せにしてある。
 * ========================================================== */
function fpdfSampleCards_(){
  // 58字省略（末尾「…」）が効くことを目視確認できるよう、意図的に58字を超える長文にしてある
  var long1 = '査定書の到着確認と内容説明のうえ訪問査定を打診し、価格の根拠と近隣成約事例を提示したうえで媒介契約の意向を確認する（想定20分）';
  var long2 = '▲電話可:平日18時以降 / ■課金審査:審査後課金対象 / 家族と相談中のため強い提案は避ける / 資料は郵送を希望されている';
  var base = [
    { no: 'SAMPLE-001', nm: 'サンプル 太郎', st: '担当A', nd: '2026/07/27(月)', od: 7,
      pr: 1, media: 'サンプル媒体A', addr: 'サンプル県サンプル市見本町', tim: '3ヶ月以内',
      sts: '査定書送付済み', lr: '査定書送付', nc: long1, ca: long2 },
    { no: 'SAMPLE-002', nm: 'サンプル 花子', st: '担当B', nd: '2026/07/31(金)', od: 3,
      pr: 2, media: 'サンプル媒体B', addr: 'サンプル県見本市サンプル町2丁目', tim: '半年以内',
      sts: '架電・不通', lr: '架電・不通', nc: '再架電＋追客メール送信', ca: '—' },
    { no: 'SAMPLE-003', nm: 'サンプル 次郎', st: '担当C', nd: '2026/08/03(月)', od: 0,
      pr: 3, media: 'サンプル媒体A', addr: 'サンプル県サンプル市架空町', tim: '未定',
      sts: '未対応', lr: '（記録なし）', nc: '初回架電', ca: '▲電話番号誤りの可能性・メール優先' },
    { no: 'SAMPLE-004', nm: 'サンプル 三郎', st: '担当D', nd: '2026/08/01(土)', od: 2,
      pr: 2, media: 'サンプル媒体B', addr: 'サンプル県架空市見本町', tim: '1年以内',
      sts: '訪問査定予定', lr: '訪問査定予定', nc: '訪問査定日程確認（前日リマインド）', ca: '—' },
    { no: 'SAMPLE-005', nm: 'サンプル 四郎', st: '担当E', nd: '2026/08/03(月)', od: 0,
      pr: 3, media: 'サンプル媒体A', addr: 'サンプル県見本市架空町1丁目', tim: '3ヶ月以内',
      sts: 'メール希望', lr: 'メール送信', nc: 'メール追客（架電しない）', ca: '▲メール希望のため架電しない' }
  ];
  // §16 の確認用に、携帯・固定・メール・マンション名・部屋番号・既存ステータス・既存履歴・
  //   次回対応日・SMS送信履歴・留守電履歴 をすべて含む架空データを持たせる。
  var extra = [
    { zip: '000-0001', caddr: 'サンプル県サンプル市見本町', age: '52歳',
      mob: '090-0000-0001', tel: '03-0000-0001', mail: 'sample001@example.invalid',
      ptype: '分譲マンション', paddr: 'サンプル県サンプル市見本町1-2-3',
      mansion: 'サンプルレジデンス見本', room: '801号室', menseki: '75.20㎡', madori: '3LDK', chiku: '2008年',
      agReason: '価格によって売却を検討したいから（住み替え）', ahState: '居住中', aiRel: '物件の名義人です' },
    { zip: '000-0002', caddr: 'サンプル県見本市サンプル町2丁目', age: '61歳',
      mob: '080-0000-0002', tel: '', mail: 'sample002@example.invalid',
      ptype: '一戸建て', paddr: 'サンプル県見本市サンプル町2丁目4-5',
      mansion: '', room: '', menseki: '', madori: '4LDK', chiku: '1998年',
      agReason: '相続したが利用予定がないため', ahState: '空き家', aiRel: '相続人（共有名義）' },
    { zip: '000-0003', caddr: 'サンプル県サンプル市架空町', age: '44歳',
      mob: '', tel: '06-0000-0003', mail: 'sample003@example.invalid',
      ptype: '土地', paddr: 'サンプル県サンプル市架空町6-7',
      mansion: '', room: '', menseki: '', madori: '', chiku: '',
      agReason: '', ahState: '更地', aiRel: '本人' },
    { zip: '000-0004', caddr: 'サンプル県架空市見本町', age: '38歳',
      mob: '070-0000-0004', tel: '011-000-0004', mail: 'sample004@example.invalid',
      ptype: '分譲マンション', paddr: 'サンプル県架空市見本町8-9',
      mansion: 'サンプルタワー架空', room: '1503号室', menseki: '68.00㎡', madori: '2LDK', chiku: '2015年',
      agReason: '住宅ローンの返済が難しくなったため早期に売却したいと考えているため相談したい', ahState: '居住中', aiRel: '名義人本人' },
    { zip: '000-0005', caddr: 'サンプル県見本市架空町1丁目', age: '57歳',
      mob: '090-0000-0005', tel: '', mail: 'sample005@example.invalid',
      ptype: '一戸建て', paddr: 'サンプル県見本市架空町1丁目10-11',
      mansion: '', room: '', menseki: '', madori: '5LDK', chiku: '1990年',
      agReason: '売却するため（離婚）', ahState: '賃貸中', aiRel: '共有者の一人' }
  ];
  // 架空の06履歴（SMS送信・留守電・不通・通電・返信を含む）
  var D = function(m, d, hh, mm){ return new Date(2026, m - 1, d, hh || 0, mm || 0); };
  var hist = [
    // SAMPLE-001 は履歴10件。上限5件を超えるので「直近5件＋空欄25行」と注記の出方を目視確認できる
    [{ t: D(6, 21, 10, 30), act: '架電・不通', memo: '実施: 電話 / 携帯へ発信、応答なし', nextDate: D(6, 22) },
     { t: D(6, 22, 14, 5),  act: '架電・不通', memo: '実施: 電話/SMS / 携帯不通のためSMS送信', nextDate: D(6, 25) },
     { t: D(6, 25, 11, 0),  act: '架電・通電', memo: '実施: 電話 / 携帯で本人と会話。査定書送付を希望', nextDate: D(7, 2) },
     { t: D(7, 2, 15, 10),  act: '架電・不通', memo: '実施: 電話 / 携帯へ発信、応答なし', nextDate: D(7, 6) },
     { t: D(7, 6, 9, 20),   act: 'メール送信', memo: '実施: メール / 査定準備の連絡を送信', nextDate: D(7, 10) },
     { t: D(7, 10, 13, 45), act: '架電・通電', memo: '実施: 電話 / 固定電話で本人と会話。訪問査定を検討', nextDate: D(7, 15) },
     { t: D(7, 15, 17, 0),  act: '架電・不通', memo: '実施: 電話 / 留守番電話へ切替', nextDate: D(7, 18) },
     { t: D(7, 18, 9, 40),  act: '査定書送付', memo: '実施: メール / 査定書をメール送信', nextDate: D(7, 24) },
     { t: D(7, 21, 11, 30), act: 'メール返信あり', memo: '顧客より返信あり。価格の根拠を質問', nextDate: D(7, 24) },
     { t: D(7, 24, 16, 20), act: '架電・不通', memo: '実施: 電話 / 留守番電話へ切替。伝言あり', nextDate: D(7, 27) }],
    [{ t: D(7, 12, 13, 0),  act: '架電・不通', memo: '実施: 電話 / 携帯へ発信、応答なし', nextDate: D(7, 15) },
     { t: D(7, 29, 17, 10), act: '架電・不通', memo: '実施: 電話/SMS / 不通のためSMS送信', nextDate: D(7, 31) }],
    [],
    [{ t: D(7, 28, 15, 45), act: '訪問査定予定', memo: '実施: 電話 / 固定電話で本人と会話。訪問日程を確定', nextDate: D(8, 1) }],
    [{ t: D(7, 31, 10, 15), act: 'メール送信', memo: '実施: メール / 追客メール送信', nextDate: D(8, 3) },
     { t: D(7, 31, 18, 0),  act: 'メール返信あり', memo: '顧客より返信あり。相場感の質問', nextDate: D(8, 3) }]
  ];
  var mark = ['★★★', '★★', '★'], label = ['最優先', '優先', '通常'], cls = ['p1', 'p2', 'p3'];
  var out = [];
  for (var i = 0; i < base.length && i < FPDF_SAMPLE_ROWS; i++){
    var b = base[i], e = extra[i];
    var pairs = [
      { label: '受付日時', value: '2026/06/20 14:32' }, { label: '媒体', value: b.media },
      { label: '顧客名', value: b.nm }, { label: 'フリガナ', value: 'サンプル' },
      { label: '年齢', value: e.age }, { label: '担当者', value: b.st },
      { label: '反響ID', value: b.no },
      { label: '電話番号', value: e.mob || e.tel },
      { label: '携帯電話番号', value: e.mob }, { label: '固定電話番号', value: e.tel },
      { label: 'メールアドレス', value: e.mail },
      { label: '依頼者郵便番号', value: e.zip }, { label: '依頼者住所', value: e.caddr },
      { label: '連絡が取れやすい時間帯', value: '平日18時以降' },
      { label: '物件種別', value: e.ptype }, { label: '物件住所', value: e.paddr },
      { label: 'マンション名', value: e.mansion }, { label: '建物名', value: e.mansion ? '' : 'サンプル見本ハイツ' },
      { label: '部屋番号', value: e.room },
      { label: '専有面積', value: e.menseki }, { label: '土地面積', value: e.menseki ? '' : '120.50㎡' },
      { label: '建物面積', value: e.menseki ? '' : '98.30㎡' },
      { label: '間取り', value: e.madori }, { label: '築年', value: e.chiku },
      { label: '売却理由', value: '住み替え（架空）' }, { label: '売却希望時期', value: b.tim },
      { label: '売却希望価格', value: '3,500万円' }, { label: '査定書送付日', value: i === 0 ? '2026/07/18' : '' },
      { label: '通電状況', value: i === 0 ? '通電済み' : '未通電' },
      // 反響時の申告原文（01のAG/AH/AI列に相当する架空値）。要約・分類はしない。
      { label: '査定理由原文', value: e.agReason }, { label: '物件状況原文', value: e.ahState },
      { label: '物件との関係原文', value: e.aiRel },
      { label: '対応段階', value: i === 0 ? '査定書送付後' : '追客中' },
      { label: '現在ステータス', value: i === 0 ? '売却検討中' : b.sts },
      { label: '最終対応日', value: '2026/07/24' },
      { label: '次回対応日', value: b.nd.replace(/\(.\)$/, '') }, { label: '次回対応内容', value: b.nc },
      { label: '注意点', value: b.ca }, { label: '対応状態', value: '次回対応待ち' },
      // 印刷されないことを検証するためのシステム列（FPDF_KARTE_EXCLUDE 該当）
      { label: '代表フラグ', value: '代表' }, { label: '完全キー', value: 'SAMPLE-KEY-' + (i + 1) },
      { label: 'Google連絡先ID', value: 'people/xxxxx' }, { label: '正規化電話', value: '9000000001' }
    ];
    var karte = { sections: [], records: [], recordNote: '', phones: {} };
    fpdfAttachKarte_(karte, pairs, hist[i] || []);
    out.push({
      key: 'SAMPLE-KEY-' + (i + 1), custNo: b.no, name: b.nm, staff: b.st,
      nextDate: b.nd, nextDateMd: '', overdue: b.od, overdueLbl: fpdfOverdueLabel_(b.od),
      priRank: b.pr, priLabel: label[b.pr - 1], priMark: mark[b.pr - 1], priCls: cls[b.pr - 1],
      recvDate: '2026/06/20', media: b.media, address: b.addr, sellTiming: b.tim,
      reason: '住み替え（架空）', status: b.sts, assessSent: '—', lastDate: '2026/07/24',
      lastResult: b.lr, nextContent: b.nc, caution: b.ca,
      nextContentShort: fpdfClip_(b.nc, FPDF_ONELINE_MAX),
      cautionShort: fpdfClip_(b.ca, FPDF_ONELINE_MAX),
      hopeTime: '平日 18時以降', callCount: 0, row01: 0,
      sections: karte.sections, records: karte.records, droppedItems: karte.droppedItems,
      recordNote: karte.recordNote, filledRows: karte.filledRows, phones: karte.phones
    });
  }
  return fpdfSortCards_(out);
}

/* ============================================================
 * メニュー関数 ③: 【サンプル】架空5名でレイアウト確認PDF
 *   ★01/03/06 を一切読まない。実顧客は1名も出力しない。
 *   ★保存先は 売り追客PDF/YYYY年/MM月/_テスト/、ファイル名は SAMPLE_ 始まり。
 * ========================================================== */
function createSampleFollowupPdf(){
  var ss    = SpreadsheetApp.getActiveSpreadsheet();   // 15_PDF出力ログの追記とtoastにのみ使用
  var now   = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var cards = fpdfSampleCards_();                      // ← 顧客データの読み込みは発生しない

  var opts = {
    kind: FPDF_KIND_SAMPLE, withList: true, cards: cards,
    dateLabel: fpdfFmtYmdW_(today) + '　【架空サンプル・実顧客データではありません】',
    createdLabel: fpdfFmtYmdHm_(now), author: fpdfAuthor_()
  };
  var html   = fpdfBuildHtml_(opts);
  var folder = fpdfTargetFolder_(today, FPDF_TEST_SUBDIR);         // 必ず _テスト 配下
  var base   = 'SAMPLE_' + fpdfFmtYmd_(today).replace(/\//g, '-') + '_紙追客PDFレイアウト見本.pdf';
  var name   = fpdfUniqueName_(folder, base, now);
  var file   = fpdfSavePdf_(folder, name, html);

  fpdfWriteLog_(ss, {
    createdAt: now, author: opts.author, targetDate: fpdfFmtYmd_(today), count: cards.length,
    custNos: cards.map(function(c){ return c.custNo; }), url: file.getUrl(),
    kind: FPDF_KIND_SAMPLE, isReissue: false, version: '', fileName: name,
    note: '架空サンプル（01/03/06の顧客データは未読込・実顧客0名・レイアウト確認専用）'
  });
  try {
    ss.toast('架空サンプル' + cards.length + '名のレイアウト確認PDFを作成しました（' + name
      + '）。実顧客は含まれません。保存先: ' + FPDF_ROOT_FOLDER + '/' + today.getFullYear() + '年/'
      + fpdfPad2_(today.getMonth() + 1) + '月/' + FPDF_TEST_SUBDIR, '架空サンプル', 12);
  } catch (e) {}
  return { ok: true, count: cards.length, url: file.getUrl(), fileName: name, sample: true };
}

/* ============================================================
 * メニュー関数 ④: 【テスト】選択中の顧客1名で確認PDF
 *   ★03のB5で選択している1名のみ。実行前に確認ダイアログを出しキャンセル可能。
 *   ★保存先は 売り追客PDF/YYYY年/MM月/_テスト/、ファイル名は TEST_SELECTED_ 始まり。
 * ========================================================== */
function createSelectedCustomerTestPdf(){
  var ss    = SpreadsheetApp.getActiveSpreadsheet();
  var now   = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var got   = fpdfCollectSelectedCard_(ss, today);
  if (!got.card){
    try { ss.toast(got.reason + '（PDFは作成していません）', '選択顧客テスト', 10); } catch (e) {}
    return { ok: false, reason: got.reason };
  }
  var card = got.card;
  var dir  = FPDF_ROOT_FOLDER + '/' + today.getFullYear() + '年/'
           + fpdfPad2_(today.getMonth() + 1) + '月/' + FPDF_TEST_SUBDIR;
  // 実行前確認（キャンセル可）。ここで OK 以外なら PDFもドライブも作らない。
  var ui = SpreadsheetApp.getUi();
  var res = ui.alert('選択中の顧客1名でテストPDFを作成します',
    '顧客名: ' + card.name + '\n顧客番号: ' + card.custNo + '\n保存先: ' + dir + '\n\n'
    + 'この1名だけをテスト用フォルダへ出力します。本番フォルダには保存しません。よろしいですか？',
    ui.ButtonSet.OK_CANCEL);
  if (res !== ui.Button.OK){
    try { ss.toast('キャンセルしました（PDFもドライブも作成していません）', '選択顧客テスト', 8); } catch (e) {}
    return { ok: false, reason: 'キャンセル', canceled: true };
  }

  var opts = {
    kind: FPDF_KIND_TEST_SELECTED, withList: false, cards: [card],
    dateLabel: fpdfFmtYmdW_(today) + '　【テスト出力】',
    createdLabel: fpdfFmtYmdHm_(now), author: fpdfAuthor_()
  };
  var html   = fpdfBuildHtml_(opts);
  var folder = fpdfTargetFolder_(today, FPDF_TEST_SUBDIR);         // 必ず _テスト 配下
  var safe   = function(s){ return fpdfStr_(s).replace(/[\\\/:*?"<>|]/g, '_'); };
  var base   = 'TEST_SELECTED_' + safe(card.custNo) + '_' + safe(card.name) + '_' + fpdfFmtCompact_(now) + '.pdf';
  var name   = fpdfUniqueName_(folder, base, now);
  var file   = fpdfSavePdf_(folder, name, html);

  fpdfWriteLog_(ss, {
    createdAt: now, author: opts.author, targetDate: fpdfFmtYmd_(today), count: 1,
    custNos: [card.custNo], url: file.getUrl(), kind: FPDF_KIND_TEST_SELECTED,
    isReissue: false, version: '', fileName: name,
    note: '選択顧客テスト（03のB5で選択中の1名のみ・_テストフォルダ・版番号は採番しない）'
  });
  try {
    ss.toast(card.name + ' のテストPDFを作成しました（' + name + '）。保存先: ' + dir, '選択顧客テスト', 12);
  } catch (e) {}
  return { ok: true, count: 1, url: file.getUrl(), fileName: name, custNo: card.custNo };
}

/* ============================================================
 * メニュー関数 ②: 追客カード再発行（03_顧客対応画面で選択中の1名）
 * ========================================================== */
function reissueFollowupCardPdf(){
  var ss    = SpreadsheetApp.getActiveSpreadsheet();
  var now   = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var got   = fpdfCollectSelectedCard_(ss, today);
  if (!got.card){
    try { ss.toast(got.reason + '（PDFは作成していません）', '追客カード再発行', 10); } catch (e) {}
    return { ok: false, reason: got.reason };
  }
  var card    = got.card;
  var version = fpdfNextCardVersion_(ss, card.custNo);
  var opts = {
    kind: FPDF_KIND_REISSUE, withList: false, cards: [card],
    dateLabel: fpdfFmtYmdW_(today), createdLabel: fpdfFmtYmdHm_(now), author: fpdfAuthor_(),
    reissue: { at: fpdfFmtYmdHm_(now), version: version }
  };
  var html   = fpdfBuildHtml_(opts);
  var folder = fpdfTargetFolder_(today, '');
  var safe   = function(s){ return fpdfStr_(s).replace(/[\\\/:*?"<>|]/g, '_'); };
  var base   = safe(card.custNo) + '_' + safe(card.name) + '_追客カード_' + fpdfFmtCompact_(now) + '.pdf';
  var name   = fpdfUniqueName_(folder, base, now);
  var file   = fpdfSavePdf_(folder, name, html);

  fpdfWriteLog_(ss, {
    createdAt: now, author: opts.author, targetDate: fpdfFmtYmd_(today), count: 1,
    custNos: [card.custNo], url: file.getUrl(), kind: FPDF_KIND_REISSUE, isReissue: true,
    version: version, fileName: name, note: '第' + version + '版（第' + Math.max(1, version - 1) + '版以前は破棄）'
  });
  try {
    ss.toast(card.name + ' の追客カードを再発行しました（第' + version + '版・' + name
      + '）。旧カードは破棄してください。', '追客カード再発行', 12);
  } catch (e) {}
  return { ok: true, url: file.getUrl(), fileName: name, version: version };
}

/* ============================================================
 * 純粋層 ⑩: 対象抽出プレビューのHTML（モーダル画面用）
 *   ★シート・ドライブ・PDFを一切作らない読み取り専用の表示。
 * ========================================================== */
function fpdfBuildPreviewHtml_(cards, dateLabel, createdLabel){
  var h = [];
  h.push('<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8"><style>');
  h.push("body{font-family:'Noto Sans JP','Yu Gothic','Meiryo',sans-serif;font-size:13px;margin:0;padding:12px;color:#111;}");
  h.push('h2{font-size:16px;margin:0 0 4px;}');
  h.push('.sub{font-size:12px;color:#555;margin-bottom:10px;}');
  h.push('.cnt{display:inline-block;background:#111;color:#fff;font-weight:bold;padding:3px 10px;border-radius:3px;margin-right:8px;}');
  h.push('.ro{display:inline-block;border:1px solid #999;padding:2px 8px;border-radius:3px;font-size:11px;color:#555;}');
  h.push('table{border-collapse:collapse;width:100%;font-size:12px;}');
  h.push('th,td{border:1px solid #bbb;padding:4px 6px;text-align:left;vertical-align:top;}');
  h.push('th{background:#222;color:#fff;position:sticky;top:0;}');
  h.push('tr:nth-child(even) td{background:#f6f6f6;}');
  h.push('td.c{text-align:center;}');
  h.push('.od{font-weight:bold;}');
  h.push('.none{padding:20px;text-align:center;color:#666;}');
  h.push('</style></head><body>');
  h.push('<h2>紙追客PDF 対象者プレビュー</h2>');
  h.push('<div class="sub"><span class="cnt">対象件数 ' + cards.length + ' 件</span>'
       + '<span class="ro">読み取り専用：シート・セル・ドライブ・PDFのいずれも作成しません</span><br>'
       + '対象日 ' + fpdfEsc_(dateLabel) + '　／　表示時刻 ' + fpdfEsc_(createdLabel) + '</div>');
  if (!cards.length){
    h.push('<div class="none">本日の対象はありません。</div>');
  } else {
    h.push('<table><thead><tr><th>顧客番号</th><th>顧客名</th><th>担当者</th>'
         + '<th>次回対応日</th><th>期限超過日数</th><th>本日行う内容</th></tr></thead><tbody>');
    for (var i = 0; i < cards.length; i++){
      var c = cards[i];
      h.push('<tr><td>' + fpdfEsc_(c.custNo) + '</td><td>' + fpdfEsc_(c.name) + '</td>'
           + '<td>' + fpdfEsc_(c.staff) + '</td><td class="c">' + fpdfEsc_(c.nextDate) + '</td>'
           + '<td class="c od">' + (c.overdue > 0 ? (c.overdue + '日') : '—') + '</td>'
           + '<td>' + fpdfEsc_(c.nextContent) + '</td></tr>');
    }
    h.push('</tbody></table>');
  }
  h.push('</body></html>');
  return h.join('\n');
}

/* ============================================================
 * メニュー関数 ③: 対象抽出プレビュー（完全非書き込み）
 *   【2026-08-03 A-3】次のいずれも行わない:
 *     シートの新規作成 / セルへの書き込み / アクティブシートの変更 /
 *     ドライブへの保存 / PDF作成 / 既存データの変更
 *   結果はモーダルダイアログ(HtmlService)に表示するだけ。
 *   ★この関数から到達する全経路に insertSheet / setValue / setValues / DriveApp が
 *     存在しないことを scratchpad/engine/fpdf_layout_mock.mjs の T8 が機械検証する。
 * ========================================================== */
function previewTodayFollowupPdfTargets(){
  var ss    = SpreadsheetApp.getActiveSpreadsheet();
  var now   = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var got   = fpdfCollectTodayCards_(ss, today, { includeTest: true });
  var html  = fpdfBuildPreviewHtml_(got.cards, fpdfFmtYmdW_(today), fpdfFmtYmdHm_(now));
  var out   = HtmlService.createHtmlOutput(html).setWidth(1000).setHeight(620);
  SpreadsheetApp.getUi().showModalDialog(out, '紙追客PDF 対象者プレビュー');
  return { ok: true, count: got.cards.length };
}


/** Paper customer-card layout helpers. No writes, Gmail calls, or status changes. */
function fpdfCardAge_20260911_(card) {
  var master = [], other = [];
  ((card && card.sections) || []).forEach(function(section) {
    (section.items || []).forEach(function(item) {
      if (String(item.label || '').trim() !== '年齢') return;
      var raw = String(item.value == null ? '' : item.value).trim();
      if (!raw) return;
      (item.from === '01' ? master : other).push(raw);
    });
  });
  var candidates = master.length ? master : other;
  var values = [];
  candidates.forEach(function(raw) {
    var value = raw.replace(/[０-９]/g, function(c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
    }).replace(/\s+/g, '').replace(/才$/, '歳');
    if (/^\d{1,3}(?:歳)?$/.test(value)) {
      var n = Number(value.replace(/歳$/, ''));
      value = n >= 0 && n <= 130 ? String(n) + '歳' : '';
    } else if (!/^\d{2}代(?:前半|後半)?$/.test(value)) {
      value = '';
    }
    if (value && values.indexOf(value) < 0) values.push(value);
  });
  // Conflicting ages remain blank; never infer from birth/building dates or staff.
  return values.length === 1 ? values[0] : '';
}

function fpdfAssessmentChecks_20260911_() {
  var box = '<span aria-hidden="true" style="display:inline-block;width:3.8mm;height:3.8mm;'
    + 'border:0.35mm solid #000;vertical-align:middle;margin-right:2mm;"></span>';
  return ['査定書作成済み', '査定書投函済み'].map(function(label) {
    return '<div class="assessment-check" style="height:6.5mm;padding:0.8mm 1.5mm;'
      + 'font-size:9pt;font-weight:bold;line-height:1;white-space:nowrap;'
      + 'border-bottom:0.25mm solid #777;">' + box + label + '</div>';
  }).join('');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { fpdfCardAge_20260911_: fpdfCardAge_20260911_,
    fpdfAssessmentChecks_20260911_: fpdfAssessmentChecks_20260911_ };
}
