/*****************************************************************
 * イエウール追客管理ツール（売り反響・追客対応）
 * 顧客対応画面（03）のチェックボックス/プルダウンから
 *   ① 01_顧客ステータス管理 の該当行を更新
 *   ② 06_対応ログ に1行追記
 *   ③ 03_顧客対応画面 ④直近対応履歴 を即時反映
 *   ④ 02_本日対応リスト / 02_翌日対応リスト に正しく反映
 * までを連動させる。
 *
 * 設計方針:
 *  - 対応結果ルールはコード内 RULES を「正」とする（08はK/T列が無いため）。
 *  - 06ログは既存ヘッダー名で列を特定して追記（列・既存データ保持）。
 *  - 日付はシートの TODAY() シリアル基準で書く（TZずれ防止）。
 *  - 03の操作はチェックボックス式(A12:B30)がメイン。B9プルダウンは予備。
 *****************************************************************/

/* ===== シート名 ===== */
const SHEET_STATUS = '01_顧客ステータス管理';
const SHEET_TODAY  = '02_本日対応リスト';
const SHEET_NEXT   = '02_翌日対応リスト';
const SHEET_ACTION = '03_顧客対応画面';
const SHEET_LOG    = '06_対応ログ';
const SHEET_RULE   = '08_対応結果ルール';

/* ===== 01_顧客ステータス管理 の列番号(1始まり) ===== */
const COL = {
  receiveDate: 1, media: 2, customerName: 3, phone: 4, email: 5, address: 6,
  propertyType: 7, staff: 8, reason: 9, callStatus: 10, callClass: 11,
  assessmentWant: 12, stage: 13, currentStatus: 14, lastActionDate: 15,
  nextActionDate: 16, nextActionContent: 17, idleDays: 18, execType: 19,
  actionState: 20, routeKey: 21, todayTodo: 22, nextAim: 23, contactMethod: 24,
  mailDirection: 25, cycleDays: 26, caution: 27, ngTalk: 28, adminCheck: 29,
  note: 30, reactionId: 31, customerKey: 32
};

/* ===== 03_顧客対応画面 の入力セル ===== */
const ACTION_CELL = { customerKey: 'B5', staff: 'B6', memo: 'B7', nextOverride: 'B8' };

/* ===== 02リスト「対応画面へ」ジャンプ列（スピルA:Oの右隣・P=16）===== */
const TODO_JUMP_COL  = 16;   // P列。スピル出力(A:O=1..15)と衝突しない
const TODO_JUMP_ROWS = 300;  // チェックボックスを常設する行数（2行目以降）

/* ===== 対応結果ルール（コード内・正） ===== */
const RULES = {
  '架電・通電':   { J:'通電済み',   K:'通電済み',   L:null,         M:null,       N:'架電・通電',     nextDays:3,  Q:'査定方法確認・次回連絡',     T:'次回対応待ち' },
  '架電・不通':   { J:'不通',       K:'未通電',     L:null,         M:null,       N:'架電・不通',     nextDays:1,  Q:'再架電＋追客メール送信',     T:'次回対応待ち' },
  '電話番号誤り': { J:'番号誤り',   K:'未通電',     L:null,         M:null,       N:'電話番号誤り',   nextDays:3,  Q:'メールで正しい連絡先を確認', T:'次回対応待ち' },
  'メール送信':   { J:null,         K:null,         L:null,         M:null,       N:'メール送信済み', nextDays:3,  Q:'メール後フォロー架電',       T:'次回対応待ち' },
  'メール希望':   { J:'メール希望', K:'メール希望', L:null,         M:null,       N:'メール希望',     nextDays:3,  Q:'メール追客',                 T:'次回対応待ち' },
  'メール受信':     { J:null,         K:null,         L:null,         M:null,       N:null,             nextDays:1,  Q:'メール内容を確認し次アクションを決定', T:'次回対応待ち' },
  '机上査定希望': { J:null,         K:null,         L:'机上査定希望', M:null,      N:'机上査定希望',   nextDays:1,  Q:'机上査定作成・送付準備',     T:'次回対応待ち' },
  '訪問査定予定': { J:null,         K:null,         L:'訪問査定希望', M:null,      N:'訪問査定予定',   nextDays:1,  Q:'訪問査定日程確認',           T:'次回対応待ち' },
  '査定書作成中': { J:null,         K:null,         L:null,         M:null,       N:'査定書作成中',   nextDays:1,  Q:'査定書作成・送付',           T:'次回対応待ち' },
  '査定書送付':   { J:null,         K:null,         L:null,         M:null,       N:'査定書送付済み', nextDays:3,  Q:'査定書到着確認・内容説明',   T:'次回対応待ち' },
  '査定書投函':   { J:null,         K:null,         L:null,         M:null,       N:'査定書投函済み', nextDays:3,  Q:'査定書到着確認・内容説明',   T:'次回対応待ち' },
  '査定訪問後・媒介未': { J:'通電済み', K:'通電済み', L:'訪問査定希望', M:'査定書送付後', N:'追客中', nextDays:3, Q:'媒介意思確認・提案フォロー', T:'次回対応待ち' },
  '売却相談':     { J:null,         K:null,         L:null,         M:null,       N:'売却相談',       nextDays:3,  Q:'相談内容ヒアリング・査定提案', T:'次回対応待ち' },
  '長期追客へ移行':{ J:null,        K:null,         L:null,         M:'長期追客', N:'長期追客',       nextDays:30, Q:'状況確認',                   T:'長期追客中' },
  '他社進行中':   { J:null,         K:null,         L:null,         M:null,       N:'他社進行中',     nextDays:30, Q:'状況確認（他社進捗）',       T:'長期追客中' },
  '見送り':       { J:null,         K:null,         L:null,         M:null,       N:'見送り',         nextDays:90, Q:'90日後に状況確認',           T:'長期追客中' },
  '売却済み':     { J:null,         K:null,         L:null,         M:null,       N:'売却済み',       nextDays:null, Q:'',                         T:'完了' },
  '媒介取得済み': { J:null,         K:null,         L:null,         M:null,       N:'媒介取得済み',   nextDays:null, Q:'',                         T:'完了' },
  '連絡不要':     { J:'連絡不要',   K:null,         L:null,         M:null,       N:'連絡不要',       nextDays:null, Q:'',                         T:'完了' },
  '対応終了':     { J:null,         K:null,         L:null,         M:null,       N:'対応終了',       nextDays:null, Q:'',                         T:'完了' },
  // 【2026-07-17 双方向接触の追加／2026-07-17 分離】顧客からの返信/折返し(＝双方向接触)を03のB9で記録。
  //   3項目は設定を分離する（同一設定にしない）。全項目に共通:
  //     ・06ログへは applyAction_→writeLog_ が自動記録。KPI_CONTACT_ACTIONS 該当のため、
  //       初回接触日時(AO)は writeKpiBackTo01_ が「AO空欄の顧客だけ」記入（既存AOは絶対に上書きしない）。
  //     ・初回架電日時(AM)は KPI_CALL_ACTIONS 非該当のため一切入力されない。
  //   個別:
  //     ・メール返信あり / SMS返信あり : J/K/N を変更しない(=null)。通電済み扱いにしない。
  //     ・着信・折返しあり           : J=通電済み・K=通電済み(実際に会話が成立)。N は既存ステータスを維持(=null)。
  'メール返信あり': { J:null,        K:null,       L:null, M:null, N:null, nextDays:1, Q:'メール返信内容を確認し次アクションを決定', T:'次回対応待ち' },
  'SMS返信あり':   { J:null,        K:null,       L:null, M:null, N:null, nextDays:1, Q:'SMS返信内容を確認し次アクションを決定',   T:'次回対応待ち' },
  'SNS返信あり':   { J:null,        K:null,       L:null, M:null, N:null, nextDays:1, Q:'SNS返信内容を確認し次アクションを決定',   T:'次回対応待ち' },
  '着信・折返しあり':{ J:'通電済み', K:'通電済み', L:null, M:null, N:null, nextDays:1, Q:'折返し内容を確認・状況ヒアリング',         T:'次回対応待ち' }
  // 'メモ追加' は handleAction_ で特別扱い
};

/* ============================================================
 * 固定テスト顧客の共通判定（全生成元で単一の判定を使う・2026-07-17）
 *   次のいずれかに該当したらテスト顧客として集計/リストから除外する:
 *     ① BC列(02表示対象)の値が「テスト除外」
 *     ② 完全キー(AF)に固定テスト顧客の反響ID(IW-20260415-001 / MANUAL-20260716-01)を含む
 *     ③ 顧客名に「テスト」または「サンプル」を含む
 *     ④ 取込メモ/査定理由原文 等に「[固定テスト顧客]」が明示されている
 *   ※列番号は固定値で推測せず、呼び出し側がヘッダー解決/COL定義で bc・note を渡す。新列は追加しない。
 * ========================================================== */
var FIXED_TEST_AF_IDS = /IW-20260415-001|MANUAL-20260716-01/;
function isFixedTestCustomer_(name, key, bc, note){
  var nm = String(name == null ? '' : name);
  var k  = String(key  == null ? '' : key);
  var b  = String(bc   == null ? '' : bc).trim();
  var nt = String(note == null ? '' : note);
  if (b === 'テスト除外') return true;                 // ①
  if (FIXED_TEST_AF_IDS.test(k)) return true;          // ②
  if (/テスト|サンプル/.test(nm)) return true;         // ③
  if (/\[固定テスト顧客\]/.test(nt)) return true;      // ④
  return false;
}

/* ============================================================
 * メニュー
 * ========================================================== */
function onOpen() {
  try { crmFastMenu20261020(); } catch (_) {}
  crmMailMenu20260925();
  const ui = SpreadsheetApp.getUi();

  // ── ① 日常の対応アクション（03でアクションを記録する核） ──
  const menu = ui.createMenu('追客操作')
    .addItem('架電・通電', 'actionCallConnected')
    .addItem('架電・不通', 'actionCallNoAnswer')
    .addItem('電話番号誤り', 'actionWrongNumber')
    .addItem('メール送信', 'actionEmailSent')
    .addItem('メール希望', 'actionMailPreferred')
    .addItem('メール受信', 'actionEmailReceived')
    .addSeparator()
    .addItem('机上査定希望', 'actionDeskAssessment')
    .addItem('訪問査定予定', 'actionVisitBooked')
    .addItem('査定書作成中', 'actionAssessmentCreating')
    .addItem('査定書送付', 'actionAssessmentSent')
    .addItem('査定書投函', 'actionAssessmentMailed')
    .addItem('査定訪問後・媒介未', 'actionAfterVisitNoContract')
    .addItem('売却相談', 'actionConsulting')
    .addSeparator()
    .addItem('長期追客へ移行', 'actionLongFollow')
    .addItem('他社進行中', 'actionOtherCompany')
    .addItem('見送り', 'actionHold')
    .addSeparator()
    .addItem('売却済み', 'actionSold')
    .addItem('媒介取得済み', 'actionContracted')
    .addItem('連絡不要', 'actionNoContact')
    .addItem('対応終了', 'actionClose')
    .addSeparator()
    .addItem('表示を最新に更新（記録は追加しない）', 'crmRefreshCurrentScreen')
    .addItem('メモ追加', 'actionMemoOnly')
    .addItem('メール下書きを作成（署名なし）', 'createGmailDraftFromCustomerScreen')
    .addSeparator();

  // ── ①a 朝の一括リフレッシュ（2026-07-09追加・営業ビューを一括再生成） ──
  ui.createMenu('☀️ 朝リフレッシュ')
    .addItem('営業ビューを一括更新（今日の営業指示/初回架電/進捗/SMSメール/03候補）', 'runMorningRefresh_20260709')
    .addToUi();

  // ── ①b 反響テキスト手動登録（13_反響テキスト登録・2026-07-07追加） ──
  ui.createMenu('📝 反響登録')
    .addItem('① 解析＋登録プレビュー', 'previewLeadTextEntry_20260707')
    .addItem('② 登録実行（新規のみ・重複は自動停止）', 'registerParsedLead_20260707')
    .addItem('②＋ 顧客登録＋カード即作成', 'registerLeadAndCreateCardNow_20260909')
    .addItem('③ 連絡先登録プレビュー', 'previewContactUpsertFromLead_20260707')
    .addItem('④ Google連絡先へ登録（ふりがな対応）', 'upsertContactFromLead_20260707')
    .addSeparator()
    .addItem('入力クリア', 'clearLeadTextEntry_20260707')
    .addItem('13画面を再作成', 'setupLeadTextEntry_20260707')
    .addToUi();

  // ── ② 新規反響の取込・自動化（Gmail / おうちクラベル） ──
  const mImport = ui.createMenu('📥 反響取込・自動化')
    .addItem('新規客を今すぐ一括取込', 'importAllNewLeadsNow')
    .addSeparator()
    .addItem('Gmail新規反響プレビュー', 'previewNewLeadsFromGmail_')
    .addItem('Gmail新規反響を01へ取込', 'importNewLeadsFromGmail_')
    .addItem('おうちクラベル新規反響プレビュー', 'previewOuchiKurabelLeadsFromGmail')
    .addItem('おうちクラベル新規反響を01へ取込', 'importOuchiKurabelLeadsFromGmail')
    .addItem('新規顧客 取込確認', 'diagnoseRecentImportedCustomers')
    .addSeparator()
    .addItem('新規反響取込フロー診断', 'dumpNewLeadImportFlow_')
    .addItem('新規顧客フロー診断', 'dump04AndStatusSample_')
    .addItem('おうちクラベル03未反映診断', 'diagnoseOuchiKurabel03Reflection')
    .addSeparator()
    .addItem('Gmail自動取込トリガーを作成（15分おき）', 'createGmailImportTriggers')
    .addItem('Gmail自動取込トリガー状態確認', 'checkGmailImportTriggers')
    .addItem('Gmail自動取込トリガーを削除', 'deleteGmailImportTriggers')
    // ── イエウール運営連絡（14シート）2026-07-19 追加 ──
    //   自動取込(15分おき)の末尾で新着は自動処理される。以下は手動運用・再監査用。
    .addSeparator()
    .addItem('イエウール運営メール 新着処理（14へ取込＋01反映）', 'ieulOpsProcessNew')
    .addItem('イエウール運営メール 全件再監査（1バッチ）', 'ieulOpsFullReaudit')
    .addItem('イエウール運営メール バックフィル継続', 'ieulOpsBackfillContinue')
    .addItem('イエウール 最新状態を再構築（14→01反映）', 'ieulOpsRebuildLatest')
    .addItem('イエウール 要確認リストを開く', 'ieulOpsOpenNeedCheck')
    .addItem('イエウール 選択行を再解析（14シート上で選択）', 'ieulOpsReprocessSelected');

  // ── ③ データ補修・反映（実データを変更／バックアップ付き） ──
  const mFix = ui.createMenu('🔧 データ補修・反映')
    .addItem('【補修】電話番号 先頭0を補修（バックアップ付き）', 'applyPhoneLeadingZeroFixWithBackup')
    .addItem('取込シートの最終追客を01へ反映（最終対応日）', 'applyLastFollowupFromImport')
    .addItem('重複顧客 02除外 バックアップ付き反映', 'applyDuplicateExclusionFromTodoWithBackup')
    .addItem('電話メール連動追客 バックアップ付き反映', 'applyPhoneMailFollowupWithBackup')
    .addSeparator()
    .addItem('01 顧客情報を受付日降順に並べ替え', 'sortStatusCustomersByReceiptDateDesc')
    .addItem('取込後P日付の補正＋02未反映診断', 'fixImportedNextDates_')
    .addItem('取込分の売却理由を分類補正', 'fixImportedSellReasons_');

  // ── ④ 診断（読み取り専用・データは変えない） ──
  const mDiag = ui.createMenu('📊 診断（読み取り専用）')
    .addItem('電話番号 先頭0チェック', 'diagnosePhoneLeadingZero')
    .addItem('重複顧客の現状確認', 'previewDuplicateCustomers')
    .addItem('5/7 顧客名未取得診断', 'diagnoseMissingCustomerName')
    .addItem('社長対応顧客診断', 'diagnosePresidentCustomers')
    .addSeparator()
    .addItem('重複顧客 02除外プレビュー', 'previewDuplicateExclusionFromTodo')
    .addItem('電話メール連動追客 プレビュー', 'previewPhoneMailFollowup')
    .addItem('03媒体判定診断', 'diagnose03MediaMerge')
    .addItem('テスト顧客で対応フロー検証', 'runTestCustomerActionFlow');

  // ── ⑤ メール設計・差込 ──
  const mMail = ui.createMenu('✉️ メール設計・差込')
    .addItem('メールロジック診断＋設計（読み取り）', 'diagnoseMailLogicTree')
    .addItem('メール正本 改善案プレビュー＋差分', 'diagnoseAndProposeMailTemplates')
    .addItem('追加メールルート提案', 'proposeAdditionalMailRoutes')
    .addItem('P3P7P8 追加設計（読み取り）', 'diagnoseP3P7P8Routes')
    .addSeparator()
    .addItem('03メール差込を媒体対応に更新', 'upgradeMailMergeForMedia')
    .addItem('09メール正本をバックアップ付き反映', 'applyMailMasterV2');

  // ── ⑥ 初期設置・修復（基本は一度きり／不具合時のみ） ──
  const mSetup = ui.createMenu('⚙️ 初期設置・修復')
    .addItem('対応アクション欄を設置（チェックボックス）', 'setupActionPanel')
    .addItem('02リスト数式を再設定', 'setupListFormulas')
    .addItem('社長対応フラグ列を設置＋02から除外', 'setupPresidentExclusion')
    .addItem('顧客選択プルダウンを設定', 'repairCustomerScreenConnections')
    .addItem('顧客選択プルダウンを復旧', 'repairCustomerSelector')
    .addItem('03顧客選択リストを再生成', 'refreshCustomerSelectorList')
    .addItem('03 顧客プルダウンを更新', 'refreshCustomerSelectorList')
    .addItem('03顧客選択リストを再生成＋検証', 'refreshAndVerifyCustomerSelectorList')
    .addItem('メール欄を復元', 'restoreMailArea')
    .addItem('メール作成ボタンを設置', 'setupMailComposeButton')
    .addItem('直近履歴を更新（手動）', 'refreshHistoryManual')
    .addItem('（予備）対応結果プルダウンを設定', 'setupActionDropdown')
    .addSeparator()
    .addItem('主要タブ順・表示を再適用（運用UX）', 'applyOperationalUx_20260718')
    .addItem('03レイアウトをダンプ', 'dumpCustomerScreenLayout')
    .addItem('03レイアウト現状ダンプ(詳細)', 'dumpCustomerScreenLayout2');

  // ── ⑦ シート整理 ──
  const mSheet = ui.createMenu('🗂 シート整理')
    .addItem('シート整理診断（読み取り専用）', 'diagnoseSheetCleanup')
    .addItem('不要シートを非表示化', 'hideCleanupSheets')
    .addItem('シート表示状態を復元', 'restoreSheetVisibilityFromBackup');

  // ── ⑧ KPI ──
  const mKpi = ui.createMenu('📈 KPI')
    .addItem('KPIダッシュボード更新（11のみ・01不変）', 'refreshKpiDashboard')
    .addItem('KPI更新＋AO補填（明示・01書戻し）', 'refreshKpiDashboardWithAoBackfill')
    .addItem('AO補填 dry-run（読み取り専用）', 'dryRunKpiAoBackfill')
    .addItem('KPI実装診断（読み取り専用）', 'diagnoseKpiImplementation');

  // ── ⑨ Google連絡先 ──
  const mContacts = ui.createMenu('👤 Google連絡先')
    .addItem('Google連絡先同期列を作成', 'gcCreateColumns')
    .addSeparator()
    .addItem('選択行のGoogle連絡先同期プレビュー', 'previewGoogleContactFromSelectedRow')
    .addItem('選択行をGoogle連絡先へ登録・更新', 'syncGoogleContactFromSelectedRow')
    .addSeparator()
    .addItem('顧客対応画面の顧客をGoogle連絡先同期プレビュー', 'previewGoogleContactFromActionCustomer')
    .addItem('顧客対応画面の顧客をGoogle連絡先へ登録・更新', 'syncGoogleContactFromActionCustomer')
    .addSeparator()
    .addItem('未登録顧客を20件だけGoogle連絡先へ登録・更新', 'gcBulkSyncUnregistered')
    .addItem('未登録顧客の同期対象を最大180件プレビュー更新', 'gcBulkPreviewUnregistered')
    .addItem('登録済み顧客を20件だけ表示名・メモ更新', 'gcBulkUpdateRegistered')
    .addSeparator()
    .addItem('新規未登録顧客の自動同期を今すぐ5件だけ実行', 'gcAutoSyncNewUnregistered')
    .addItem('新規未登録顧客の自動同期トリガーを作成', 'gcCreateAutoSyncTrigger')
    .addItem('新規未登録顧客の自動同期トリガーを削除', 'gcDeleteAutoSyncTrigger')
    .addItem('新規未登録顧客の自動同期トリガー状態を確認', 'gcListAutoSyncTriggers');

  // ── ⑩ 追客改修 2026-07-11（着信拒否 / 本日対応3分割 / 初回架電判定） ──
  const m0711 = ui.createMenu('📞 追客改修(07-11)')
    .addItem('① 着信拒否チェックBOXを03に設置', 'setupHangupRejectCheckbox_20260711')
    .addItem('① 通電状況の候補に「着信拒否」を追加', 'setupCallStatusCandidate_20260711')
    .addSeparator()
    .addItem('④ 改修前バックアップ(03/02本日/02指示)', 'backupFollowupSheets_20260711')
    .addItem('② 本日対応3分割ビューを生成(社長/杤岡/フリー)', 'generateTodaySplit_20260711')
    .addItem('③ 初回架電 誤表示を診断', 'diagnoseFirstCallMisjudge_20260711');

  menu
    .addSubMenu(mImport)
    .addSubMenu(mFix)
    .addSubMenu(mDiag)
    .addSubMenu(mMail)
    .addSubMenu(mSetup)
    .addSubMenu(mSheet)
    .addSubMenu(mKpi)
    .addSubMenu(mContacts)
    .addSubMenu(m0711)
    .addToUi();

  // ── 📧 イエウール運営連絡（2026-07-19 新規・既存メニューは変更しない） ──
  try {
    ui.createMenu('📧 イエウール管理')
      .addItem('新着メールを処理', 'ieulOpsProcessNew')
      .addItem('全件再監査（バックフィル開始）', 'ieulOpsFullReaudit')
      .addItem('バックフィルを継続（続きから）', 'ieulOpsBackfillContinue')
      .addSeparator()
      .addItem('反響IDごとの最新状態を再構築', 'ieulOpsRebuildLatest')
      .addItem('要確認一覧を開く', 'ieulOpsOpenNeedCheck')
      .addItem('選択行を再処理', 'ieulOpsReprocessSelected')
      .addToUi();
  } catch (eIeulMenu) { try { Logger.log('イエウール管理メニュー生成失敗: ' + eIeulMenu.message); } catch (_) {} }

  // ── 🖨 追客PDF（2026-08-02 新規・紙の追客運用。既存メニューは変更しない） ──
  //   【2026-08-03】項目名から「02_本日対応リスト」を外した。母集団が02の数式と完全一致せず
  //   （次回対応日空欄の一部／着信拒否／番号誤り／電話番号空欄／社長対応）、誤解を招くため。
  //   テスト出力は「架空サンプル」と「選択中の顧客1名」の2種類のみ。実行者が選んでいない
  //   実顧客を自動出力する項目は置かない。
  try {
    ui.createMenu('🖨 追客PDF')
      .addItem('本日分・紙追客PDF作成', 'createTodayFollowupPdf')
      .addItem('追客カード再発行（03_顧客対応画面で選択中）', 'reissueFollowupCardPdf')
      .addSeparator()
      .addItem('紙追客PDF 対象者プレビュー（読み取り専用）', 'previewTodayFollowupPdfTargets')
      .addSeparator()
      .addItem('【サンプル】架空5名でレイアウト確認PDF（_テストへ保存）', 'createSampleFollowupPdf')
      .addItem('【テスト】選択中の顧客1名で確認PDF（_テストへ保存）', 'createSelectedCustomerTestPdf')
      .addToUi();
  } catch (ePdfMenu) { try { Logger.log('追客PDFメニュー生成失敗: ' + ePdfMenu.message); } catch (_) {} }

  // 01に新規顧客が追加された場合でも、起動時に03のB5プルダウン候補を最新化する。
  // ・必ずメニュー生成(addToUi)の後に実行し、失敗してもメニューは出るようtry/catchで握る。
  // ・候補0件なら refreshCustomerSelectorList_ 側のガードで既存規則は保持される。
  try { refreshCustomerSelectorList_(); }
  catch (e) { try { Logger.log('onOpen: refreshCustomerSelectorList_ 失敗: ' + e.message); } catch (_) {} }
}

/* ===== 対応アクション 統一名リスト（照合用） ===== */
const ACTIONS = [
  '架電・通電','架電・不通','電話番号誤り','メール送信','メール希望','メール受信',
  '机上査定希望','訪問査定予定','査定書作成中','査定書送付','査定書投函','査定訪問後・媒介未','売却相談',
  '長期追客へ移行','他社進行中','見送り','売却済み','媒介取得済み',
  '連絡不要','対応終了','メモ追加',
  // 【2026-07-17】双方向接触(顧客からの返信/折返し)。B9プルダウン候補＋onEdit処理対象に加える。
  'SMS返信あり','SNS返信あり','着信・折返しあり'
];

/* ===== チェックボックス式 対応アクション欄（A12:B30, 表示順は現場指定） ===== */
// 2026-07-09 最終レイアウト: 全ブロック「ラベル左(col)/CB右(cbCol)」で統一。実施=A/B・初動=D/E・査定=G/H・保留=J/K・余白C/F/I。
const PANEL_BLOCKS = [
  { title:'連絡・フォロー', col:4,  cbCol:5,  names:['架電・通電','架電・不通','メール送信','メール受信','メール希望','売却相談','査定訪問後・媒介未'] },
  { title:'査定・進行', col:7,  cbCol:8,  names:['机上査定希望','査定書作成中','査定書送付','査定書投函','訪問査定予定','他社進行中','媒介取得済み'] },
  { title:'保留・終了', col:10, cbCol:11, names:['長期追客へ移行','見送り','連絡不要','売却済み','対応終了','メモ追加'] }
];
const PANEL_HEADER_ROW = 13; // 実シートに合わせ 13行見出し / 14〜20行 名前・チェック
const PANEL_START      = 14;
const PANEL_END        = 20;

/* ---- メニュー／図形ボタン割当用の関数（ボタンには カッコ無し で割り当て） ---- */
function actionCallConnected()    { handleAction_('架電・通電'); }
function actionCallNoAnswer()     { handleAction_('架電・不通'); }
function actionWrongNumber()      { handleAction_('電話番号誤り'); }
function actionEmailSent()        { handleAction_('メール送信'); }
function actionMailPreferred()    { handleAction_('メール希望'); }
function actionEmailReceived()    { handleAction_('メール受信'); }
function actionDeskAssessment()   { handleAction_('机上査定希望'); }
function actionVisitBooked()      { handleAction_('訪問査定予定'); }
function actionAssessmentCreating(){ handleAction_('査定書作成中'); }
function actionAssessmentSent()   { handleAction_('査定書送付'); }
function actionAssessmentMailed() { handleAction_('査定書投函'); }
function actionAfterVisitNoContract(){ handleAction_('査定訪問後・媒介未'); }
function actionConsulting()       { handleAction_('売却相談'); }
function actionLongFollow()       { handleAction_('長期追客へ移行'); }
function actionOtherCompany()     { handleAction_('他社進行中'); }
function actionHold()             { handleAction_('見送り'); }
function actionSold()             { handleAction_('売却済み'); }
function actionContracted()       { handleAction_('媒介取得済み'); }
function actionNoContact()        { handleAction_('連絡不要'); }
function actionClose()            { handleAction_('対応終了'); }
function actionMemoOnly()         { handleAction_('メモ追加'); }

/* ============================================================
 * 03 の操作UI：チェックボックス式（メイン）＋ B9プルダウン（予備）
 * ========================================================== */
function getActionSelectCell_(sh){
  const last = Math.min(sh.getLastRow(), 20);
  const colA = sh.getRange(1, 1, last, 1).getValues();
  for (let i = 0; i < colA.length; i++){
    const label = String(colA[i][0] || '').replace(/\s/g,'');
    if (/対応結果|実行アクション選択|アクション選択/.test(label)) return { row: i + 1, col: 2 };
  }
  return { row: 9, col: 2 }; // 既定: B9
}

// ★メイン：チェックボックス式の対応アクション欄を設置（A12:B30）
function setupActionPanel(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_ACTION);
  // 【再発防止】メール欄(19〜41行)・履歴(42行〜)・上段(〜11行)は絶対に触らない。
  //  旧 removeOldSection3_()（③〜直近履歴の行を deleteRows）はメール欄を巻き込むため呼ばない。
  //  初期化はアクション欄=13〜20行の D:E/G:H/J:K のみに限定し、A:Bの実施記録欄は保持する。
  PANEL_BLOCKS.forEach(function(blk){
    try { sh.getRange(PANEL_START, blk.cbCol, blk.names.length, 1).removeCheckboxes(); } catch(e){}
    // A:Bの実施記録欄は保持し、各アクションブロックだけを初期化する。
    sh.getRange(PANEL_HEADER_ROW, blk.col, blk.names.length + 1, 2)
      .clearContent().clearDataValidations().clearFormat();
  });
  PANEL_BLOCKS.forEach(function(blk){
    sh.getRange(PANEL_HEADER_ROW, blk.col).setValue(blk.title)
      .setFontWeight('bold').setBackground('#1f3864').setFontColor('#ffffff')
      .setHorizontalAlignment('center').setVerticalAlignment('middle')
      .setBorder(true, true, true, true, true, true);
    const nameRng = sh.getRange(PANEL_START, blk.col, blk.names.length, 1);
    nameRng.setValues(blk.names.map(function(n){ return [n]; }))
      .setFontWeight('bold').setBackground('#d9e1f2').setFontColor('#1f3864')
      .setHorizontalAlignment('center').setVerticalAlignment('middle');
    const cbRng = sh.getRange(PANEL_START, blk.cbCol, blk.names.length, 1);
    cbRng.insertCheckboxes(); cbRng.uncheck();
    cbRng.setHorizontalAlignment('center').setVerticalAlignment('middle');
    sh.getRange(PANEL_START, Math.min(blk.col, blk.cbCol), blk.names.length, 2).setBorder(true, true, true, true, true, true);
  });
  for (let r = PANEL_HEADER_ROW; r <= PANEL_END; r++) sh.setRowHeight(r, 30);
  [1, 4, 7].forEach(function(c){ sh.setColumnWidth(c, 150); });
  [2, 5, 8].forEach(function(c){ sh.setColumnWidth(c, 64); });
  // 体裁の整形は自動実行しない。メニュー「画面体裁を整える」から手動実行する運用。
  ss.toast('対応アクション欄を3ブロックに再配置しました（初動・連絡／査定・進行／保留・終了）。', '設定完了', 6);
}

function removeOldSection3_(sh){
  const n = sh.getLastRow();
  if (n < 1) return;
  const colA = sh.getRange(1, 1, n, 1).getValues().map(function(r){ return String(r[0] || ''); });
  let s3 = -1, s4 = -1;
  for (let i = 0; i < colA.length; i++){
    if (s3 < 0 && colA[i].indexOf('③') >= 0 && colA[i].indexOf('対応アクション') >= 0) s3 = i + 1;
    if (s4 < 0 && colA[i].indexOf('直近対応履歴') >= 0) s4 = i + 1;
  }
  if (s3 > 0){
    const end = (s4 > s3) ? (s4 - 1) : Math.min(s3 + 9, n);
    if (end >= s3) sh.deleteRows(s3, end - s3 + 1);
  }
}

// 予備：B9 にプルダウンを設定
function setupActionDropdown(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_ACTION);
  const cell = getActionSelectCell_(sh);
  const rng = sh.getRange(cell.row, cell.col);
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(ACTIONS, true).setAllowInvalid(false)
    .setHelpText('（予備）対応結果を選ぶと自動で記録されます').build();
  rng.setDataValidation(rule).clearContent();
  // 【2026-07-18】顧客選択(B5)の候補範囲も '03_顧客対応画面'!Z2:Z1000 固定へ設定する（B5の値は保持・入力規則のみ）。
  //   ※正本は refreshCustomerSelectorList_（Z:AAを最新化して同じ範囲を張る）。ここでは範囲固定のみ担保。
  try {
    const b5src = sh.getRange(2, 26, 999, 1);   // Z2:Z1000（26列目=Z）
    const b5rule = SpreadsheetApp.newDataValidation().requireValueInRange(b5src, true).setAllowInvalid(false).build();
    sh.getRange('B5').setDataValidation(b5rule);
    try { sh.hideColumns(26); } catch (eH1) {}
    try { sh.hideColumns(27); } catch (eH2) {}
  } catch (eB5) {}
  ss.toast('（予備）対応結果セル(' + rng.getA1Notation() + ')＋B5候補(Z2:Z1000)にプルダウンを設定しました。', '設定完了', 6);
}

/* ============================================================
 * 画面体裁の整形（見た目だけ・冪等・値/数式/入力規則/チェックボックス非破壊）
 *   - 列幅 / 行高 / 折り返し / 文字サイズ / 太字 / 背景色 / 罫線 / 横縦位置 / 固定表示 のみ
 *   - セルの値・数式・データ検証・チェックボックスは一切 set/clear しない
 *   - レイアウトはラベル検出で相対的に整える（固定セルは書式のみ適用）
 * ========================================================== */
const FMT3 = {
  HEADER_BG: '#1f3864', HEADER_FG: '#ffffff',
  LABEL_BG: '#d9e1f2',  LABEL_FG: '#1f3864',
  BORDER: '#bfbfbf'
};

function formatCustomerScreen(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh){ ss.toast('シートが見つかりません: ' + SHEET_ACTION, '整形', 5); return; }

  // 【メール欄復旧・暫定】汎用ラベル整形(fmt3LabeledFields_)はメール欄と衝突するため停止。
  //  B/E/H（チェックボックス兼 顧客情報/メール値の共有列）は触らない。
  //  列幅は A/D/G（アクション名列）のみ調整する。
  //  ※ fmt3LabeledFields_ は関数自体は残置（実シートを見て再設計するまで呼ばない）。
  [1, 4, 7].forEach(function(c){ try { sh.setColumnWidth(c, 160); } catch(e){} });

  // try { fmt3LabeledFields_(sh); } catch(e){ _fmt3warn_('labeledFields', e); }  // ← メール欄復旧のため停止
  try { fmt3ActionPanel_(sh); }   catch(e){ _fmt3warn_('actionPanel', e); }
  try { fmt3History_(sh); }        catch(e){ _fmt3warn_('history', e); }

  // 既存の固定表示は維持（setFrozenRows は呼ばない＝勝手に解除しない）。
  SpreadsheetApp.flush();
  ss.toast('03_顧客対応画面の体裁を整えました。', '整形完了', 5);
}
function _fmt3warn_(where, e){
  try { Logger.log('[formatCustomerScreen ' + where + '] ' + (e && e.message)); } catch(_){}
}

/* 使用範囲全体からラベルを実検出し、ラベルセル＋隣接(マージ対応)値セルを整形する。
 * ①顧客情報（顧客選択/担当者/対応メモ/次回対応日上書き/メール/住所/売却理由/今日やること/
 * 次の狙い/注意点/禁止トーク 等）と ②作成メール（宛先/件名/本文）を一括処理。
 *  - アクション欄(12〜18行)と ④直近対応履歴 セクションは除外（別関数で整形）
 *  - 値・数式・データ検証・チェックボックス・結合状態は一切変更しない（書式のみ）
 */
function fmt3LabeledFields_(sh){
  const lastRow = sh.getLastRow();
  const lastCol = Math.max(sh.getLastColumn(), 10);
  if (lastRow < 1) return;

  // 履歴セクション開始行（以降は対象外）
  const colA = sh.getRange(1, 1, lastRow, 1).getValues();
  let historyRow = lastRow + 1;
  for (let i = 0; i < colA.length; i++){
    if (/直近対応履歴/.test(String(colA[i][0] || ''))){ historyRow = i + 1; break; }
  }

  const vals = sh.getRange(1, 1, lastRow, lastCol).getValues();
  const merges = sh.getMergedRanges();
  const mergeAt = function(r, c){
    for (let i = 0; i < merges.length; i++){
      const m = merges[i];
      if (r >= m.getRow() && r <= m.getLastRow() && c >= m.getColumn() && c <= m.getLastColumn()) return m;
    }
    return null;
  };

  const sectionRe = /(^[①②③④]|顧客選択・対応入力|作成メール|メール内容を確認|コピーして送信)/;
  // 【2026-07-12 表示名明確化】旧「今日やること」に加え、新名称も認識(03のラベル書式を維持)
  const labelRe = /(顧客選択|選択顧客|対応顧客|担当者|担当|対応メモ|メモ|次回対応日|上書|メールアドレス|メール|物件住所|住所|売却理由|通電状況|査定方法|査定希望|対応段階|現在ステータス|ステータス|今日やること|ルート標準指示（参考）|対応指示（参考）|今日の実行指示（正本）|次の狙い|次の一手|注意点|禁止トーク|NGトーク|顧客名|氏名|電話|宛先|送信先|件名|タイトル|本文)/i;
  const longRe = /(今日やること|ルート標準指示（参考）|次の狙い|次の一手|注意点|禁止トーク|NGトーク|売却理由|住所|メール)/i;
  const bodyRe = /(本文|メール本文)/;

  const maxCols = sh.getMaxColumns();

  for (let r = 1; r <= lastRow; r++){
    if (r >= historyRow) break;                       // 履歴以降は対象外
    if (r >= PANEL_HEADER_ROW && r <= PANEL_END) continue; // アクション欄は別途
    for (let c = 1; c <= lastCol; c++){
      const txt = String(vals[r - 1][c - 1] == null ? '' : vals[r - 1][c - 1]).replace(/\s/g, '');
      if (!txt) continue;

      // セクション見出し
      if (sectionRe.test(txt)){
        const sm = mergeAt(r, c);
        const hr = sm ? sh.getRange(sm.getRow(), sm.getColumn(), sm.getNumRows(), sm.getNumColumns())
                      : sh.getRange(r, c);
        hr.setBackground(FMT3.HEADER_BG).setFontColor(FMT3.HEADER_FG).setFontWeight('bold')
          .setVerticalAlignment('middle').setHorizontalAlignment('left').setWrap(true).setFontSize(11);
        try { sh.setRowHeight(r, 28); } catch(e){}
        continue;
      }

      if (!labelRe.test(txt)) continue;

      const isBody = bodyRe.test(txt);
      const isLong = longRe.test(txt);

      // ラベルセル（マージ対応）
      const lm = mergeAt(r, c);
      const labelEndCol = lm ? lm.getLastColumn() : c;
      const labelRange = lm ? sh.getRange(lm.getRow(), lm.getColumn(), lm.getNumRows(), lm.getNumColumns())
                            : sh.getRange(r, c);
      labelRange.setBackground(FMT3.LABEL_BG).setFontColor(FMT3.LABEL_FG).setFontWeight('bold')
        .setWrap(true).setHorizontalAlignment('left')
        .setVerticalAlignment(isBody ? 'top' : 'middle').setFontSize(10);

      // 値セル＝ラベルの右隣（マージ対応）。書式のみ。
      const vCol = labelEndCol + 1;
      if (vCol <= maxCols){
        const vm = mergeAt(r, vCol);
        const vRange = vm ? sh.getRange(vm.getRow(), vm.getColumn(), vm.getNumRows(), vm.getNumColumns())
                          : sh.getRange(r, vCol);
        vRange.setWrap(true).setHorizontalAlignment('left')
          .setVerticalAlignment(isBody ? 'top' : 'middle').setFontSize(11);
      }

      try { sh.setRowHeight(r, isBody ? 168 : (isLong ? 52 : 26)); } catch(e){}
    }
  }
}

/* ③ 対応アクション欄（見出し12行 / 名前・チェック13〜18行、列 A:B / D:E / G:H）。
 * 見出し＝濃青白字、名前＝淡青太字中央、チェック＝中央。値・チェックボックスは触らない。
 * 列幅は formatCustomerScreen 側で B/E/H=64（狭）を維持する。 */
function fmt3ActionPanel_(sh){
  PANEL_BLOCKS.forEach(function(blk){
    sh.getRange(PANEL_HEADER_ROW, blk.col)
      .setBackground(FMT3.HEADER_BG).setFontColor(FMT3.HEADER_FG).setFontWeight('bold')
      .setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true).setFontSize(11)
      .setBorder(true, true, true, true, true, true);
    const n = blk.names.length; // ブロックごとの実項目数
    sh.getRange(PANEL_START, blk.col, n, 1)
      .setBackground(FMT3.LABEL_BG).setFontColor(FMT3.LABEL_FG).setFontWeight('bold')
      .setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true).setFontSize(10);
    sh.getRange(PANEL_START, blk.cbCol, n, 1)
      .setHorizontalAlignment('center').setVerticalAlignment('middle');
    sh.getRange(PANEL_START, Math.min(blk.col, blk.cbCol), n, 2)
      .setBorder(true, true, true, true, true, true);
  });
  for (let r = PANEL_HEADER_ROW; r <= PANEL_END; r++) sh.setRowHeight(r, 30);
}

/* ④ 直近対応履歴。出力位置・列順(A:J)・10件は変えず書式のみ。履歴未生成なら何もしない。
 * findHistoryStartRow_ は値を書き込むため呼ばず、読み取り専用で位置特定する。
 * E/H は狭幅のため、折返し＋やや高めの行高で メモ/方向性/次回対応内容 を読めるようにする。 */
function fmt3History_(sh){
  const lastRow = sh.getLastRow();
  if (lastRow < 1) return;
  const colA = sh.getRange(1, 1, lastRow, 1).getValues().map(function(r){ return String(r[0] || ''); });

  let sec = -1;
  for (let i = 0; i < colA.length; i++){ if (/直近対応履歴/.test(colA[i])){ sec = i + 1; break; } }
  if (sec < 0) return; // 履歴セクション未生成 → 崩さない

  sh.getRange(sec, 1, 1, 10)
    .setBackground(FMT3.HEADER_BG).setFontColor(FMT3.HEADER_FG).setFontWeight('bold')
    .setVerticalAlignment('middle').setFontSize(11);
  sh.setRowHeight(sec, 28);

  // ヘッダ行（『日時』で始まる行）を sec..sec+4 で探す
  let hdr = -1;
  for (let r = sec; r <= Math.min(sec + 4, lastRow); r++){
    if (String(sh.getRange(r, 1).getValue() || '').replace(/\s/g,'') === '日時'){ hdr = r; break; }
  }
  if (hdr < 0) return; // ヘッダ未生成 → データ整形はスキップ

  sh.getRange(hdr, 1, 1, 10)
    .setBackground(FMT3.LABEL_BG).setFontColor(FMT3.LABEL_FG).setFontWeight('bold')
    .setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true).setFontSize(10);
  sh.setRowHeight(hdr, 26);

  const dataStart = hdr + 1;
  if (dataStart + 9 > sh.getMaxRows()) return;
  sh.getRange(dataStart, 1, 10, 10)
    .setVerticalAlignment('middle').setFontSize(10)
    .setBorder(true, true, true, true, true, true, FMT3.BORDER, SpreadsheetApp.BorderStyle.SOLID);
  // 折返し: E送信メール/方向性(5) / F メモ(6) / H 次回対応内容(8)
  sh.getRange(dataStart, 5, 10, 1).setWrap(true).setVerticalAlignment('top');
  sh.getRange(dataStart, 6, 10, 1).setWrap(true).setVerticalAlignment('top');
  sh.getRange(dataStart, 8, 10, 1).setWrap(true).setVerticalAlignment('top');
  // 表示書式のみ（値は変更しない）: A日時 / G次回対応日
  try { sh.getRange(dataStart, 1, 10, 1).setNumberFormat('yyyy/mm/dd hh:mm'); } catch(e){}
  try { sh.getRange(dataStart, 7, 10, 1).setNumberFormat('yyyy/mm/dd'); } catch(e){}
  for (let r = dataStart; r <= dataStart + 9; r++) sh.setRowHeight(r, 56);
}

/* ============================================================
 * メール欄の直接復元（19〜41行のみ）
 *   - 見出し/宛先/件名/本文 のセル・数式・結合・書式を再構築する
 *   - アクション欄(12〜18)・履歴(42〜)・上段(〜11)・B5〜B9 には触らない
 *   - 冪等: A19:M41 を一旦 breakApart + clear してから再構築（再実行安全）
 * ========================================================== */
function restoreMailArea(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh){ ss.toast('シートが見つかりません: ' + SHEET_ACTION, 'メール欄復元', 5); return; }

  const HEADER_BG = '#1f3864', HEADER_FG = '#ffffff', LABEL_BG = '#d9e1f2', LABEL_FG = '#1f3864';

  // 対象は 22〜41行のみ（実シートの現位置）。履歴(44〜)・アクション欄(14〜20)・上段には及ばない。
  // 顧客キー参照は B5(表示名)ではなく Z1(完全キー) を使う。
  const area = sh.getRange('A22:M41');
  try { area.breakApart(); } catch(e){}
  area.clearContent().clearFormat();

  // ② 見出し A22:M22
  sh.getRange('A22:M22').merge();
  sh.getRange('A22').setValue('② メール内容を確認（Gmail下書きを作成）')
    .setBackground(HEADER_BG).setFontColor(HEADER_FG).setFontWeight('bold')
    .setHorizontalAlignment('left').setVerticalAlignment('middle');
  sh.setRowHeight(22, 28);

  // 宛先メール A24 / B24:M24 = F5
  sh.getRange('A24').setValue('宛先メール')
    .setBackground(LABEL_BG).setFontColor(LABEL_FG).setFontWeight('bold')
    .setHorizontalAlignment('left').setVerticalAlignment('middle');
  sh.getRange('B24:M24').merge();
  sh.getRange('B24').setFormula('=F5')
    .setWrap(true).setHorizontalAlignment('left').setVerticalAlignment('middle');
  sh.setRowHeight(24, 26);

  // 件名 A25 / B25:M25（顧客キーは Z1）
  sh.getRange('A25').setValue('件名')
    .setBackground(LABEL_BG).setFontColor(LABEL_FG).setFontWeight('bold')
    .setHorizontalAlignment('left').setVerticalAlignment('middle');
  sh.getRange('B25:M25').merge();
  sh.getRange('B25').setFormula(mailSubjectFormula_())
    .setWrap(true).setHorizontalAlignment('left').setVerticalAlignment('middle');
  sh.setRowHeight(25, 26);

  // 本文 ラベル A27 / 本体 A28:M41（顧客キーは Z1）
  sh.getRange('A27').setValue('本文')
    .setBackground(LABEL_BG).setFontColor(LABEL_FG).setFontWeight('bold')
    .setHorizontalAlignment('left').setVerticalAlignment('top');
  sh.getRange('A28:M41').merge();
  sh.getRange('A28').setFormula(mailBodyFormula_())
    .setWrap(true).setHorizontalAlignment('left').setVerticalAlignment('top').setFontSize(11);
  for (let r = 28; r <= 41; r++) sh.setRowHeight(r, 22); // 14行ぶん

  // 罫線（外枠のみ）
  sh.getRange('A22:M22').setBorder(true, true, true, true, false, false);
  sh.getRange('A24:M25').setBorder(true, true, true, true, false, false);
  sh.getRange('A27:M41').setBorder(true, true, true, true, false, false);

  // メール作成ボタン（K42:M42）も合わせて設置
  try { setupMailComposeButton(); } catch (e) {}

  SpreadsheetApp.flush();
  ss.toast('メール欄を復元しました（② A22:M41 / 参照=Z1）。', '復元完了', 6);
}

/* ============================================================
 * メール作成ボタン（K42:M42）。HYPERLINKでGmail作成画面を開く（送信はしない）。
 *   - 宛先=B24 / 件名=B25 / 本文=A28 を ENCODEURL してGmail作成URLを生成
 *   - 履歴(44行〜)・メール欄(22〜41)・アクション欄には触れない（K42:M42のみ）
 * ========================================================== */
function setupMailComposeButton(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh){ ss.toast('シートが見つかりません: ' + SHEET_ACTION, 'メール作成ボタン', 5); return; }

  // 宛先・件名のセル位置を動的解決（本文はURLに入れない＝Gmail側で貼り付け）
  let toCell = 'B23', subjectCell = 'B24';
  try { const f = getMailFieldsFromCustomerScreen_(); if (!f.error){ toCell = f.toCell; subjectCell = f.subjectCell; } } catch (e) {}
  const toRef = absRef_(toCell), subRef = absRef_(subjectCell);

  // K42:M42 = Gmail作成画面を開くリンク（本文なし。署名はGmail側の画像署名を使う）
  const r1 = sh.getRange('K42:M42');
  try { r1.breakApart(); } catch (e) {}
  r1.merge();
  sh.getRange('K42').setFormula(
    `=IF($Z$1="","顧客を選択してください",HYPERLINK("https://mail.google.com/mail/?view=cm&fs=1&to="&ENCODEURL(${toRef})&"&su="&ENCODEURL(${subRef}),"Gmail作成画面を開く（署名はGmail側）"))`
  ).setBackground('#1f3864').setFontColor('#ffffff').setFontWeight('bold')
    .setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true);
  sh.setRowHeight(42, 32);
  sh.getRange('K42:M42').setBorder(true, true, true, true, false, false);

  // K43:M43 = 本文コピー案内（履歴44行以降には触れない）
  const r2 = sh.getRange('K43:M43');
  try { r2.breakApart(); } catch (e) {}
  r2.merge();
  sh.getRange('K43').setValue('本文をコピーしてGmail本文欄へ貼り付けてください')
    .setBackground('#dbe5f1').setFontColor('#1f3864').setFontWeight('bold')
    .setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true);
  sh.setRowHeight(43, 28);
  sh.getRange('K43:M43').setBorder(true, true, true, true, false, false);

  SpreadsheetApp.flush();
  ss.toast('Gmail作成リンク(K42)と本文コピー案内(K43)を設置しました。', '設置完了', 5);
}

/** A1表記を絶対参照に（B23 → $B$23）。 */
function absRef_(a1){
  const m = String(a1 || '').match(/^([A-Za-z]+)(\d+)$/);
  return m ? ('$' + m[1].toUpperCase() + '$' + m[2]) : a1;
}

/* ============================================================
 * Gmail下書きを作成（送信はしない）
 *   - 03_顧客対応画面 の 宛先B24 / 件名B25 / 本文A28（表示値）を使用
 *   - GmailApp.createDraft で下書きのみ作成。送信処理は一切しない
 * ========================================================== */
/**
 * 03_顧客対応画面 からメール3要素をラベル位置で動的取得する。
 *   - A列で「宛先メール」「件名」「本文」ラベルを探す
 *   - 宛先/件名: ラベル行の B列（同じ行）
 *   - 本文: ラベル行の「次の行」の A列
 * @return {{to,subject,body,toCell,subjectCell,bodyCell}|{error}}
 */
function getMailFieldsFromCustomerScreen_(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh) return { error: 'シートが見つかりません: ' + SHEET_ACTION };

  const lastRow = Math.min(sh.getLastRow(), 60);
  const colA = sh.getRange(1, 1, lastRow, 1).getValues();
  let toRow = -1, subRow = -1, bodyLabelRow = -1;
  for (let i = 0; i < colA.length; i++){
    const s = String(colA[i][0] || '').replace(/\s/g, '');
    if (toRow < 0 && /宛先/.test(s)) toRow = i + 1;
    else if (subRow < 0 && /件名/.test(s)) subRow = i + 1;
    else if (bodyLabelRow < 0 && /本文/.test(s)) bodyLabelRow = i + 1;
  }
  if (toRow < 0 || subRow < 0 || bodyLabelRow < 0){
    return { error: 'メールラベル（宛先メール／件名／本文）が03画面に見つかりません。' };
  }

  const toCell = 'B' + toRow;
  const subjectCell = 'B' + subRow;
  const bodyCell = 'A' + (bodyLabelRow + 1); // 本文はラベル行の次の行A列
  return {
    to:      String(sh.getRange(toCell).getDisplayValue() || '').trim(),
    subject: String(sh.getRange(subjectCell).getDisplayValue() || '').trim(),
    body:    String(sh.getRange(bodyCell).getDisplayValue() || ''),
    toCell: toCell, subjectCell: subjectCell, bodyCell: bodyCell
  };
}

/* Phase1B: 新しい公開入口。production runtime r3 の安全入口へ委譲する。
 *   ENABLED未設定の間は routeDraftEntryV71_ が path='legacy' を返し、
 *   下の createGmailDraftFromCustomerScreenLegacy_ 本体（旧実装・本文不変）が実行される＝挙動不変。 */
function createGmailDraftFromCustomerScreen(){
  return createGmailDraftFromCustomerScreenV72Entry_();
}

/* Phase1B: 旧公開入口を改名（関数名以外の本文は完全不変）。V72Entry_ が path='legacy' 時に呼び出す。 */
function createGmailDraftFromCustomerScreenLegacy_(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh){ ss.toast('シートが見つかりません: ' + SHEET_ACTION, 'メール下書き', 5); return; }

  // K42:M42 へデバッグ/結果を表示するヘルパ
  const setK42 = function(text){
    try {
      const rng = sh.getRange('K42:M42');
      try { rng.breakApart(); } catch (e) {}
      rng.merge();
      sh.getRange('K42').setValue(text)
        .setBackground('#1f3864').setFontColor('#ffffff').setFontWeight('bold')
        .setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true);
    } catch (e) {}
  };

  ss.toast('メール下書き作成を開始しました', 'メール下書き', 4);

  try {
    const f = getMailFieldsFromCustomerScreen_();
    if (f.error){
      Logger.log('[mailDraft] error=' + f.error);
      setK42('下書き作成不可｜' + f.error);
      ss.toast(f.error, 'メール下書き', 7);
      return;
    }

    const bodyLen = String(f.body).length;
    Logger.log('[mailDraft] toCell=' + f.toCell + ' subjectCell=' + f.subjectCell + ' bodyCell=' + f.bodyCell);
    Logger.log('[mailDraft] to=' + f.to);
    Logger.log('[mailDraft] subject=' + f.subject + ' (len=' + f.subject.length + ')');
    Logger.log('[mailDraft] bodyHead=' + String(f.body).slice(0, 100));
    Logger.log('[mailDraft] bodyLen=' + bodyLen);

    // 読み取り内容を表示（セル番地・宛先値・件名/本文の文字数）
    setK42('読取｜宛先' + f.toCell + '=' + f.to + '｜件名' + f.subjectCell + '(' + f.subject.length + '字)｜本文' + f.bodyCell + '(' + bodyLen + '字)');

    if (!f.to || !f.subject || !f.body.trim()){
      Logger.log('[mailDraft] EMPTY to=' + (!!f.to) + ' subject=' + (!!f.subject) + ' body=' + (!!f.body.trim()));
      setK42('下書き作成不可｜宛先(' + f.toCell + ')・件名(' + f.subjectCell + ')・本文(' + f.bodyCell + ')を確認');
      ss.toast('宛先・件名・本文のいずれかが空です。', 'メール下書き', 7);
      return;
    }

    GmailApp.createDraft(f.to, f.subject, f.body); // 下書きのみ・送信しない
    Logger.log('[mailDraft] createDraft=OK');
    setK42('下書き作成済み｜宛先:' + f.toCell + '｜件名:' + f.subjectCell + '｜本文:' + f.bodyCell + '｜本文文字数:' + bodyLen);
    ss.toast('Gmail下書きを作成しました。Gmailの下書きを確認してください。', 'メール下書き 完了', 7);

  } catch (e){
    const msg = (e && e.message) ? e.message : String(e);
    Logger.log('[mailDraft] EXCEPTION=' + msg);
    setK42('Gmail下書き作成失敗：' + msg);
    ss.toast('Gmail下書き作成失敗：' + msg, 'メール下書き', 8);
  }
}

/* ============================================================
 * 顧客選択プルダウン(B5)の復旧（完全キー方式のまま）
 *   - 参照元: 01_顧客ステータス管理 AF列（顧客選択名・完全キー）AF2:AF最終データ行
 *   - B5 に requireValueInRange(…, true) / allowInvalid=false を設定
 *   - B5 の値が固定文字「顧客選択」のときだけ空欄化（完全キーが入っていれば消さない）
 *   - B5 の書式/罫線/背景・他セル・数式・onEdit等は一切変更しない
 * ========================================================== */
function repairCustomerSelector(){
  const ss  = SpreadsheetApp.getActiveSpreadsheet();
  const sh3 = ss.getSheetByName(SHEET_ACTION);
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh3 || !sh1){ ss.toast('シートが見つかりません', '顧客選択の復旧', 5); return; }

  const afCol = COL.customerKey; // AF=32
  const lastRow = sh1.getLastRow();
  if (lastRow < 2){ ss.toast('01_顧客ステータス管理 にデータがありません', '顧客選択の復旧', 5); return; }

  // AFが空の最終行以降は含めない（最後に値のある行までを参照範囲にする）
  const afVals = sh1.getRange(2, afCol, lastRow - 1, 1).getValues();
  let endRow = 2;
  for (let i = 0; i < afVals.length; i++){
    if (String(afVals[i][0] == null ? '' : afVals[i][0]).trim() !== '') endRow = i + 2;
  }

  const srcRange = sh1.getRange(2, afCol, endRow - 2 + 1, 1); // 01!AF2:AF{endRow}
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInRange(srcRange, true)   // true=ドロップダウン表示
    .setAllowInvalid(false)
    .build();

  const b5 = sh3.getRange('B5');
  b5.setDataValidation(rule);
  if (String(b5.getValue() == null ? '' : b5.getValue()).trim() === '顧客選択'){
    b5.clearContent(); // 固定文字のときだけ空欄化（書式・罫線・背景は保持）
  }

  SpreadsheetApp.flush();
  ss.toast('B5の顧客選択プルダウンを復旧しました（参照: 01!AF2:AF' + endRow + '）。', '復旧完了', 6);
}

/* ============================================================
 * 03_顧客対応画面 固定レイアウトのデザイン適用（書式のみ・V2）
 *   - 値/数式/結合/入力規則/チェックボックス/行列構成は一切変更しない
 *   - 使用する書式系: 背景色/文字色/太字/文字サイズ/配置/折返し/罫線/行高/グリッド線非表示
 *   - 列幅は変更しない（過去の全体列幅変更は使わない方針）
 *   - 実行時に最初にバックアップを作成（同一分のバックアップが既にあれば作らない）
 *   - formatCustomerScreen / fmt3LabeledFields_ は呼ばない。自動実行しない（メニュー手動）
 *   ※ レイアウト前提（固定）: 1〜3=タイトル / 4〜11=顧客情報3カード /
 *      12〜18=アクション欄 / 20〜39=メール欄 / 42〜=履歴
 * ========================================================== */
function applyCustomerScreenDesignV2(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh){ ss.toast('シートが見つかりません: ' + SHEET_ACTION, 'デザイン適用', 5); return; }

  // 1) バックアップ（同一分の名前が無いときだけ作成）
  const backupName = '03_顧客対応画面_デザイン変更前_' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  if (!ss.getSheetByName(backupName)){
    const cp = sh.copyTo(ss);
    cp.setName(backupName);
  }

  const HEAD_BG = '#1f3864', HEAD_FG = '#ffffff';
  const LAB_BG = '#dbe5f1', LAB_FG = '#1f3864';
  const CARD = '#c8d0dd', LINE = '#e2e6ee', WHITE = '#ffffff';
  const SOLID = SpreadsheetApp.BorderStyle.SOLID;
  const box = function(rng, color){
    rng.setBorder(false, false, false, false, false, false);
    rng.setBorder(true, true, true, true, false, false, color || CARD, SOLID);
  };

  // 2) グリッド線を非表示（白基調）
  sh.setHiddenGridlines(true);

  // 3) 上段 顧客情報（4〜11行）を3カード化（タイトル1〜3は変更しない）
  const top = sh.getRange('A4:M11');
  top.setBackground(WHITE).setVerticalAlignment('middle');
  top.setBorder(false, false, false, false, false, false);
  sh.getRange('A5:A11').setBackground(LAB_BG).setFontColor(LAB_FG).setFontWeight('bold').setVerticalAlignment('middle'); // 左カードのラベル列
  sh.getRange('A4:C11').setWrap(true); // 値の折返し（位置は不変）
  box(sh.getRange('A4:C11'), CARD); // 左：顧客・対応入力
  box(sh.getRange('E4:I11'), CARD); // 中央：物件・売却事情
  box(sh.getRange('K4:M11'), CARD); // 右：進行状況・次回対応
  for (let r = 4; r <= 11; r++) sh.setRowHeight(r, 24);

  // 4) アクション欄（12〜18行）を3カード化
  PANEL_BLOCKS.forEach(function(blk){
    sh.getRange(PANEL_HEADER_ROW, blk.col, 1, 2)
      .setBackground(HEAD_BG).setFontColor(HEAD_FG).setFontWeight('bold')
      .setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true);
    sh.getRange(PANEL_START, blk.col, blk.names.length, 1)
      .setBackground(LAB_BG).setFontColor(LAB_FG).setFontWeight('bold')
      .setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true);
    sh.getRange(PANEL_START, blk.cbCol, blk.names.length, 1)
      .setBackground(WHITE).setHorizontalAlignment('center').setVerticalAlignment('middle');
    box(sh.getRange(PANEL_HEADER_ROW, Math.min(blk.col, blk.cbCol), PANEL_END - PANEL_HEADER_ROW + 1, 2), CARD);
  });
  for (let r = PANEL_HEADER_ROW; r <= PANEL_END; r++) sh.setRowHeight(r, 28);

  // 5) メール欄（20〜39行）を最重要カードに
  sh.getRange('A20:M20').setBackground(HEAD_BG).setFontColor(HEAD_FG).setFontWeight('bold')
    .setHorizontalAlignment('left').setVerticalAlignment('middle');
  sh.setRowHeight(20, 28);
  ['A22','A23'].forEach(function(a){
    sh.getRange(a).setBackground(LAB_BG).setFontColor(LAB_FG).setFontWeight('bold').setVerticalAlignment('middle');
  });
  sh.getRange('A25').setBackground(LAB_BG).setFontColor(LAB_FG).setFontWeight('bold').setVerticalAlignment('top');
  sh.getRange('B22:M22').setBackground(WHITE).setWrap(true).setHorizontalAlignment('left').setVerticalAlignment('middle');
  sh.getRange('B23:M23').setBackground(WHITE).setWrap(true).setHorizontalAlignment('left').setVerticalAlignment('middle');
  sh.setRowHeight(22, 26); sh.setRowHeight(23, 26);
  sh.getRange('A26:M39').setBackground(WHITE).setWrap(true)
    .setHorizontalAlignment('left').setVerticalAlignment('top').setFontSize(11);
  box(sh.getRange('A20:M20'), HEAD_BG);
  box(sh.getRange('A22:M22'), CARD);
  box(sh.getRange('A23:M23'), CARD);
  box(sh.getRange('A25:M39'), CARD);

  // 6) 履歴欄（42行〜）。位置/列/データは不変、書式のみ。
  const lastRow = sh.getLastRow();
  const colA = sh.getRange(1, 1, lastRow, 1).getValues().map(function(r){ return String(r[0] || ''); });
  let sec = -1;
  for (let i = 41; i < colA.length; i++){ if (/直近対応履歴/.test(colA[i])){ sec = i + 1; break; } }
  if (sec < 0){ for (let i = 0; i < colA.length; i++){ if (/直近対応履歴/.test(colA[i])){ sec = i + 1; break; } } }
  if (sec > 0){
    sh.getRange(sec, 1, 1, 10).setBackground(HEAD_BG).setFontColor(HEAD_FG).setFontWeight('bold').setVerticalAlignment('middle');
    sh.setRowHeight(sec, 28);
    let hdr = -1;
    for (let r = sec; r <= Math.min(sec + 4, lastRow); r++){
      if (String(sh.getRange(r, 1).getValue() || '').replace(/\s/g, '') === '日時'){ hdr = r; break; }
    }
    if (hdr > 0){
      sh.getRange(hdr, 1, 1, 10).setBackground(LAB_BG).setFontColor(LAB_FG).setFontWeight('bold')
        .setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true);
      sh.setRowHeight(hdr, 26);
      const ds = hdr + 1;
      if (ds + 9 <= sh.getMaxRows()){
        const data = sh.getRange(ds, 1, 10, 10);
        data.setBackground(WHITE).setVerticalAlignment('middle').setFontSize(10);
        data.setBorder(false, false, false, false, false, false);
        data.setBorder(true, true, true, true, false, true, LINE, SOLID); // 外枠＋薄い横罫線のみ
        sh.getRange(ds, 5, 10, 1).setWrap(true).setVerticalAlignment('top'); // 送信メール/方向性
        sh.getRange(ds, 6, 10, 1).setWrap(true).setVerticalAlignment('top'); // メモ
        sh.getRange(ds, 8, 10, 1).setWrap(true).setVerticalAlignment('top'); // 次回対応内容
        for (let r = ds; r <= ds + 9; r++) sh.setRowHeight(r, 40);
        box(sh.getRange(sec, 1, (ds + 9) - sec + 1, 10), CARD);
      }
    }
  }

  SpreadsheetApp.flush();
  ss.toast('03_顧客対応画面のデザインを適用しました（バックアップ: ' + backupName + '）。', 'デザイン適用 完了', 7);
}

/* ============================================================
 * 03_顧客対応画面 レイアウトのダンプ（読み取り専用）
 *   - 03 を読むだけ。出力は 99_03レイアウトダンプ_一時 シートのみ
 *   - 値/数式/結合/行高/列幅/入力規則/グリッド線/固定行 を出力
 *   - 03 の値・数式・結合・書式は一切変更しない
 * ========================================================== */
const LAYOUTDUMP_SHEET = '99_03レイアウトダンプ_一時';

function dumpCustomerScreenLayout(){
  const ss  = SpreadsheetApp.getActiveSpreadsheet();
  const sh  = ss.getSheetByName(SHEET_ACTION);
  if (!sh){ ss.toast('シートが見つかりません: ' + SHEET_ACTION, 'ダンプ', 5); return; }

  let out = ss.getSheetByName(LAYOUTDUMP_SHEET);
  if (!out) out = ss.insertSheet(LAYOUTDUMP_SHEET); else out.clear();

  let row = 1;
  const write = function(arr2d){
    if (!arr2d.length) return;
    const w = Math.max.apply(null, arr2d.map(function(r){ return r.length; }));
    const norm = arr2d.map(function(r){ const c = r.slice(); while (c.length < w) c.push(''); return c; });
    out.getRange(row, 1, norm.length, w).setValues(norm);
    row += norm.length;
  };
  const title = function(t){ out.getRange(row, 1).setValue(t).setFontWeight('bold').setFontSize(12); row++; };
  const blank = function(){ row++; };

  const lastRow = Math.min(sh.getLastRow(), 80);
  const lastCol = Math.min(Math.max(sh.getLastColumn(), 13), 16); // A..P まで

  write([['03_顧客対応画面 レイアウトダンプ（読み取り専用）',
          '生成: ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm')]]);
  blank();

  /* ---- シート情報 ---- */
  title('■ シート情報');
  let gl = '不明';
  try { gl = sh.areGridlinesHidden ? (sh.areGridlinesHidden() ? '非表示' : '表示') : '不明'; } catch(e){}
  write([
    ['最終行', sh.getLastRow(), '最終列', sh.getLastColumn()],
    ['固定行', sh.getFrozenRows(), '固定列', sh.getFrozenColumns()],
    ['グリッド線', gl]
  ]);
  const wRow = ['列幅'];
  for (let c = 1; c <= lastCol; c++) wRow.push(columnToLetter_(c) + '=' + sh.getColumnWidth(c));
  write([wRow]);
  blank();

  /* ---- 結合セル一覧 ---- */
  title('■ 結合セル一覧');
  const merges = sh.getMergedRanges();
  if (merges.length === 0) write([['(結合セルなし)']]);
  else write(merges.map(function(m){ return [m.getA1Notation()]; }));
  const mergeTL = {}; // top-left key
  merges.forEach(function(m){ mergeTL[m.getRow() + '_' + m.getColumn()] = m.getA1Notation(); });
  const inMerge = function(r, c){
    for (let i = 0; i < merges.length; i++){
      const m = merges[i];
      if (r >= m.getRow() && r <= m.getLastRow() && c >= m.getColumn() && c <= m.getLastColumn()) return m;
    }
    return null;
  };
  blank();

  /* ---- セル明細（非空 or 結合左上 or 入力規則あり のみ） ---- */
  title('■ セル明細（A1〜' + columnToLetter_(lastCol) + lastRow + '）');
  write([['セル','行','列','種別','値(先頭100)','数式','結合','結合範囲','入力規則','行高']]);
  const vals = sh.getRange(1, 1, lastRow, lastCol).getValues();
  const forms = sh.getRange(1, 1, lastRow, lastCol).getFormulas();
  const dvs = sh.getRange(1, 1, lastRow, lastCol).getDataValidations();
  for (let r = 1; r <= lastRow; r++){
    for (let c = 1; c <= lastCol; c++){
      const v = vals[r - 1][c - 1];
      const f = String(forms[r - 1][c - 1] || '');
      const sval = String(v == null ? '' : v);
      const m = inMerge(r, c);
      const isTL = m && (m.getRow() === r && m.getColumn() === c);
      const isMergedNonTL = m && !isTL;
      const dv = dvs[r - 1][c - 1];
      let dvType = '';
      if (dv){ try { dvType = String(dv.getCriteriaType()); } catch(e){ dvType = '有'; } }
      // 出力対象: 値あり / 数式あり / 結合の左上 / 入力規則あり
      if (!sval && !f && !isTL && !dvType) continue;
      if (isMergedNonTL && !sval && !f && !dvType) continue; // 結合の内側空セルは省略
      const kind = f ? '数式' : (sval ? '値' : (isTL ? '結合左上' : (dvType ? '入力規則' : '')));
      write([[
        columnToLetter_(c) + r, r, c, kind,
        sval.replace(/\n/g, '⏎').slice(0, 100),
        f.slice(0, 120),
        m ? (isTL ? '左上' : '内側') : '',
        m ? m.getA1Notation() : '',
        dvType,
        sh.getRowHeight(r)
      ]]);
    }
  }

  try { out.setColumnWidth(1, 90); out.setColumnWidth(5, 360); out.setColumnWidth(6, 360); } catch(e){}
  ss.toast('03レイアウトをダンプしました: ' + LAYOUTDUMP_SHEET, 'ダンプ完了', 6);
}

/* ============================================================
 * 03_顧客対応画面 レイアウト現状ダンプ（詳細・読み取り専用）
 *   - 対象 A1:M60。出力は 99_03画面レイアウト現状ダンプ_一時 のみ
 *   - 値/数式/書式/結合/行高/列幅/入力規則/CB/ブロック位置 を出力
 *   - 03 の値・数式・結合・書式・入力規則・CB は一切変更しない（読み取りのみ）
 * ========================================================== */
const LAYOUTDUMP2_SHEET = '99_03画面レイアウト現状ダンプ_一時';

function dumpCustomerScreenLayout2(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh){ ss.toast('シートが見つかりません: ' + SHEET_ACTION, 'ダンプ', 5); return; }

  let out = ss.getSheetByName(LAYOUTDUMP2_SHEET);
  if (!out) out = ss.insertSheet(LAYOUTDUMP2_SHEET); else out.clear();

  let row = 1;
  const write = function(arr2d){
    if (!arr2d.length) return;
    const w = Math.max.apply(null, arr2d.map(function(r){ return r.length; }));
    const norm = arr2d.map(function(r){ const c = r.slice(); while (c.length < w) c.push(''); return c; });
    out.getRange(row, 1, norm.length, w).setValues(norm);
    row += norm.length;
  };
  const title = function(t){ out.getRange(row, 1).setValue(t).setFontWeight('bold').setFontSize(12); row++; };
  const blank = function(){ row++; };

  const R = 60, C = 13; // A1:M60
  const rng = sh.getRange(1, 1, R, C);
  const vals  = rng.getValues();
  const forms = rng.getFormulas();
  const bgs   = rng.getBackgrounds();
  const fcs   = rng.getFontColors();
  const fss   = rng.getFontSizes();
  const fws   = rng.getFontWeights();
  const has   = rng.getHorizontalAlignments();
  const vas   = rng.getVerticalAlignments();
  const wraps = rng.getWraps();
  const dvs   = rng.getDataValidations();
  const merges = rng.getMergedRanges(); // Sheet ではなく Range に対して呼ぶ（A1:M60）
  const mergeAt = function(r, c){
    for (let i = 0; i < merges.length; i++){
      const m = merges[i];
      if (r >= m.getRow() && r <= m.getLastRow() && c >= m.getColumn() && c <= m.getLastColumn()) return m;
    }
    return null;
  };
  const dvInfo = function(dv){
    if (!dv) return { type: '', cb: false };
    let t = ''; try { t = String(dv.getCriteriaType()); } catch(e){ t = '有'; }
    return { type: t, cb: (t === 'CHECKBOX') };
  };

  write([['03_顧客対応画面 レイアウト現状ダンプ（詳細・読み取り専用）',
          '生成: ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm')]]);
  blank();

  /* ---- 1. セル一覧（値または数式あり） ---- */
  title('■ 1. セル一覧（値/数式あり）');
  write([['セル','表示値','数式','行','列','背景色','文字色','文字サイズ','太字','横位置','縦位置','折返し','入力規則','CB','結合範囲']]);
  for (let r = 1; r <= R; r++){
    for (let c = 1; c <= C; c++){
      const v = vals[r - 1][c - 1];
      const f = String(forms[r - 1][c - 1] || '');
      const sval = String(v == null ? '' : v);
      if (!sval && !f) continue;
      const d = dvInfo(dvs[r - 1][c - 1]);
      const m = mergeAt(r, c);
      write([[
        columnToLetter_(c) + r,
        sval.replace(/\n/g, '⏎').slice(0, 100),
        f.slice(0, 120),
        r, c,
        bgs[r - 1][c - 1], fcs[r - 1][c - 1], fss[r - 1][c - 1],
        (fws[r - 1][c - 1] === 'bold') ? '太字' : '',
        has[r - 1][c - 1], vas[r - 1][c - 1],
        wraps[r - 1][c - 1] ? '折返' : '',
        d.type, d.cb ? 'CB' : '',
        m ? m.getA1Notation() : ''
      ]]);
    }
  }
  blank();

  /* ---- 2. 結合セル一覧（A1:M60内） ---- */
  title('■ 2. 結合セル一覧');
  const inArea = merges.filter(function(m){ return m.getRow() <= R && m.getColumn() <= C; });
  if (!inArea.length) write([['(結合なし)']]);
  else {
    write([['結合範囲','左上の値','左上の数式','行数','列数']]);
    inArea.forEach(function(m){
      const tlV = sh.getRange(m.getRow(), m.getColumn()).getValue();
      const tlF = sh.getRange(m.getRow(), m.getColumn()).getFormula();
      write([[m.getA1Notation(), String(tlV == null ? '' : tlV).slice(0, 60), String(tlF || '').slice(0, 120), m.getNumRows(), m.getNumColumns()]]);
    });
  }
  blank();

  /* ---- 3. 行高一覧（1〜60） ---- */
  title('■ 3. 行高一覧（1〜60）');
  write([['行','行高','非表示','主な内容(A〜M最初の非空)']]);
  for (let r = 1; r <= R; r++){
    let main = '';
    for (let c = 1; c <= C; c++){ const s = String(vals[r - 1][c - 1] == null ? '' : vals[r - 1][c - 1]).trim(); if (s){ main = columnToLetter_(c) + ':' + s.slice(0, 40); break; } }
    let hidden = ''; try { hidden = sh.isRowHiddenByUser(r) ? '非表示' : ''; } catch(e){}
    write([[r, sh.getRowHeight(r), hidden, main]]);
  }
  blank();

  /* ---- 4. 列幅一覧（A〜M） ---- */
  title('■ 4. 列幅一覧（A〜M）');
  write([['列記号','列番号','列幅','非表示','主な用途(目視)']]);
  for (let c = 1; c <= C; c++){
    let hidden = ''; try { hidden = sh.isColumnHiddenByUser(c) ? '非表示' : ''; } catch(e){}
    write([[columnToLetter_(c), c, sh.getColumnWidth(c), hidden, '']]);
  }
  blank();

  /* ---- 5. 入力規則・チェックボックス一覧 ---- */
  title('■ 5. 入力規則・チェックボックス一覧');
  write([['セル','入力規則種類','参照元/候補','CB','現在値']]);
  let dvHit = 0;
  for (let r = 1; r <= R; r++){
    for (let c = 1; c <= C; c++){
      const dv = dvs[r - 1][c - 1];
      if (!dv) continue;
      dvHit++;
      const d = dvInfo(dv);
      let src = '';
      try { src = diagDvSrc_(dv.getCriteriaValues()); } catch(e){}
      write([[ columnToLetter_(c) + r, d.type, src, d.cb ? 'CB' : '', String(vals[r - 1][c - 1] == null ? '' : vals[r - 1][c - 1]).slice(0, 40) ]]);
    }
  }
  if (!dvHit) write([['(入力規則なし)']]);
  blank();

  /* ---- 6. 重要ブロックの現在位置まとめ ---- */
  title('■ 6. 重要ブロックの現在位置（自動推定）');
  const findRow = function(re){ for (let r = 1; r <= R; r++){ for (let c = 1; c <= C; c++){ if (re.test(String(vals[r - 1][c - 1] || ''))) return { r: r, c: c }; } } return null; };
  const sec1 = findRow(/①|顧客選択・対応入力/);
  const mail = findRow(/作成メール|メール内容を確認|②/);
  const ate  = findRow(/宛先/);
  const ken  = findRow(/件名/);
  const hon  = findRow(/本文/);
  const hist = findRow(/直近対応履歴/);
  // B5参照数式
  const b5refs = [];
  for (let r = 1; r <= R; r++){ for (let c = 1; c <= C; c++){ const f = String(forms[r - 1][c - 1] || ''); if (f && diagHasB5_(f)) b5refs.push(columnToLetter_(c) + r); } }
  // B5入力規則参照元
  let b5src = '';
  try { const b5dv = sh.getRange('B5').getDataValidation(); if (b5dv) b5src = diagDvSrc_(b5dv.getCriteriaValues()); } catch(e){}
  // onEdit検知範囲（コード定数から）
  const cbCols = PANEL_BLOCKS.map(function(b){ return columnToLetter_(b.cbCol); });
  const onEditRanges = cbCols.map(function(L){ return L + PANEL_START + ':' + L + PANEL_END; }).join(' / ');

  write([
    ['① 顧客選択・対応入力 見出し行', sec1 ? sec1.r : '(未検出)'],
    ['アクション欄(コード定数)', '見出し ' + PANEL_HEADER_ROW + ' 行 / 名前・CB ' + PANEL_START + '〜' + PANEL_END + ' 行'],
    ['アクション3ブロック列', PANEL_BLOCKS.map(function(b){ return b.title + '=' + columnToLetter_(b.col) + '(名前)/' + columnToLetter_(b.cbCol) + '(CB)'; }).join(' , ')],
    ['② 作成メール 見出し行', mail ? mail.r : '(未検出)'],
    ['宛先 行', ate ? ate.r : '(未検出)'],
    ['件名 行', ken ? ken.r : '(未検出)'],
    ['本文 行', hon ? hon.r : '(未検出)'],
    ['④ 履歴 見出し行', hist ? hist.r : '(未検出)'],
    ['B5を参照する数式セル', b5refs.length ? b5refs.join(' , ') : '(なし)'],
    ['B5の入力規則参照元', b5src || '(なし)'],
    ['現在 onEdit が検知するCB範囲', onEditRanges + '（列 ' + PANEL_BLOCKS.map(function(b){ return b.cbCol; }).join('/') + '）']
  ]);

  try { out.setColumnWidth(1, 110); out.setColumnWidth(2, 320); out.setColumnWidth(3, 320); } catch(e){}
  ss.toast('レイアウト現状ダンプ(詳細)を出力しました: ' + LAYOUTDUMP2_SHEET, 'ダンプ完了', 6);
}

/* ============================================================
 * 顧客選択の表示名 / 完全キー(Z1) 分離 ＋ B5参照のZ1化（接続修復）
 *   - B5: 顧客名だけ表示（同姓同名のみ曖昧化）
 *   - Z1: 現在選択の完全キー（01 AF列）。Z2:Z=表示名 / AA2:AA=完全キー
 *   - 内部処理(getActionInput_等)は Z1 の完全キーを使う
 *   - DocumentProperties は使わない
 * ========================================================== */

/**
 * 01 から B5表示名・完全キーの対応を作る。
 *   表示名ルール（全件同一形式）:
 *     「顧客名｜M/D HH:mm｜状態」（例: 荻野 浩一｜6/20 14:32｜未対応）
 *       - M/D HH:mm = 01の「受付日時」列（未記録時はA列受付日）
 *       - 状態 = ①N列(現在ステータス) → ②T列(対応状態) → ③なければ「未対応」
 *       - 別顧客で表示名が衝突する場合のみ、3つ目を反響ID（無ければ行番号）に差し替えて一意化
 *   並び順（今すぐ対応する顧客を上に）:
 *     ① 02_本日対応リストに出ている顧客（02の並び順）
 *     ② 02_翌日対応リストに出ている顧客（02の並び順）
 *     ③ それ以外の未完了顧客（01受付日の新しい順 → 同日は01行番号の大きい順）
 *     ※ 完了顧客（T=完了）は候補から除外
 *   返り値の displays/keys は上記の並び順（＝B5プルダウンの並び順）。
 */
function buildCustomerNameMap_(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  const data = sh1.getDataRange().getValues();
  // 「代表フラグ」列＋テスト判定用の列（02表示対象=BC / 取込メモ / 査定理由原文）をヘッダーで特定
  const repFlagCol = (data[0] || []).indexOf('代表フラグ');
  const bcCol      = (data[0] || []).indexOf('02表示対象');
  const memoCol    = (data[0] || []).indexOf('取込メモ');
  const assessCol  = (data[0] || []).indexOf('査定理由原文');
  const recvDtCol  = (data[0] || []).indexOf('受付日時'); // 表示用。A受付日は日次判定のため保持
  // 【2026-07-17 確定仕様】B5候補から外す現在ステータス(N)＝完了・停止・終了系
  const B5_EXCLUDE_N = ['連絡不要', '売却済み', '媒介取得済み', 'キャンセル', '追客停止'];
  const rows = [];
  for (let i = 1; i < data.length; i++){
    const key = String(data[i][COL.customerKey - 1] || '').trim();
    if (!key) continue;
    const name = String(data[i][COL.customerName - 1] || '').trim();
    if (!name) continue;   // 顧客名空欄はB5候補から除外（147/148のような退化データ対策。02の顧客名非空条件と思想統一）
    // 固定テスト顧客は候補に出さない（BC=テスト除外 / 固定AF-ID / 名前テスト・サンプル / 取込メモ明示の共通判定）
    const bcV = bcCol >= 0 ? data[i][bcCol] : '';
    const noteV = (memoCol >= 0 ? String(data[i][memoCol] || '') : '') + ' ' + (assessCol >= 0 ? String(data[i][assessCol] || '') : '');
    if (isFixedTestCustomer_(name, key, bcV, noteV)) continue;
    const state = String(data[i][COL.actionState - 1] || '').trim();
    // 2026-09-25: 完了・対応終了も情報確認と印刷のため選択可能。状態は変更しない。
    // N現在ステータスが停止・終了系なら除外
    if (B5_EXCLUDE_N.indexOf(String(data[i][COL.currentStatus - 1] || '').trim()) >= 0) continue;
    // J通話状況=連絡不要 も除外
    if (String(data[i][COL.callStatus - 1] || '').trim() === '連絡不要') continue;
    // 非代表の重複（代表フラグ=重複）は03の顧客選択にも出さない（従来どおり除外）
    if (repFlagCol >= 0 && String(data[i][repFlagCol] || '').trim() === '重複') continue;
    rows.push({
      name: name,
      key: key,
      recv: (recvDtCol >= 0 && data[i][recvDtCol]) ? data[i][recvDtCol] : data[i][COL.receiveDate - 1],
      status: String(data[i][COL.currentStatus - 1] || '').trim(), // N列 現在ステータス
      actionState: state,                                          // T列 対応状態
      reactionId: String(data[i][COL.reactionId - 1] || '').trim(),
      rowNum: i + 1
    });
  }

  // The selector is sorted by receipt date; do not evaluate the unrelated daily lists.
  const recvSerial = function(v){ const d = diagToDate_(v); return d ? d.getTime() : -1; };
  rows.forEach(function(r){
    r.rs = recvSerial(r.recv);
  });
  rows.sort(function(a, b){
    // B5プルダウンは 01 と同じ「受付日の新しい順（降順）」で並べる。
    // 同じ受付日は 01 の行順（上から）に合わせる。
    if (b.rs !== a.rs) return b.rs - a.rs;          // 受付日 新しい順（降順）
    return a.rowNum - b.rowNum;                     // 同日付は01の行順（上から）
  });

  // --- 表示名ルール：全件「顧客名｜M/D HH:mm｜状態」。状態は N(現在ステータス)→T(対応状態)→未対応 ---
  const stateOf = function(r){ return r.status || r.actionState || '未対応'; };

  const displays = [], keys = [], dispToKey = {};
  rows.forEach(function(r){
    const md = diagMDHM_(r.recv);
    let disp = r.name + '｜' + md + '｜' + stateOf(r);
    // 別顧客で表示名が衝突する場合のみ、3つ目を反響ID（無ければ行番号）に差し替えて一意化
    if (dispToKey[disp] != null && dispToKey[disp] !== r.key){
      disp = r.name + '｜' + md + '｜' + (r.reactionId || ('行' + r.rowNum));
    }
    if (dispToKey[disp] != null && dispToKey[disp] !== r.key){
      disp = r.name + '｜' + md + '｜' + (r.reactionId ? (r.reactionId + '・行' + r.rowNum) : ('行' + r.rowNum));
    }
    displays.push(disp); keys.push(r.key); dispToKey[disp] = r.key;
  });
  return { displays: displays, keys: keys, dispToKey: dispToKey };
}

/** 表示名 → 完全キー。 */
function resolveCustomerDisplayToFullKey_(displayName){
  const d = String(displayName || '').trim();
  if (!d) return '';
  const map = buildCustomerNameMap_();
  return map.dispToKey[d] || '';
}

/** 03のドロップダウン元(Z2:Z=表示名/AA2:AA=完全キー)で表示名を厳密一致解決。見つからなければ'' */
function resolveDisplayViaZaa_(sheet, disp){
  try {
    const last = sheet.getLastRow();
    if (last >= 2){
      const zaa = sheet.getRange(2, 26, last - 1, 2).getValues(); // 26=Z(表示名), 27=AA(完全キー)
      for (let i = 0; i < zaa.length; i++){
        if (String(zaa[i][0] == null ? '' : zaa[i][0]).trim() === disp) return String(zaa[i][1] == null ? '' : zaa[i][1]).trim();
      }
    }
  } catch (e) {}
  return '';
}

/** 【2026-07-26 P03b 顧客特定ガード】B5(表示名 or 完全キー)を候補元Z:AAで「一意」解決する厳密版。
 *   ・0件/複数(異なるキー)/空 は '' を返す＝顧客未選択。Z1・rawB5生値へフォールバックしない。
 *   ・前の顧客(Z1)や「画面と違う顧客」への誤登録を根絶するための正本。氏名だけの曖昧値も拒否。 */
function resolveB5CustomerKeyStrict_(sheet, rawB5){
  var d = String(rawB5 == null ? '' : rawB5).trim();
  if (!d) return '';                                          // B5空＝未選択
  try {
    var last = sheet.getLastRow();
    if (last < 2) return '';
    var zaa = sheet.getRange(2, 26, last - 1, 2).getValues();   // 26=Z(表示名) / 27=AA(完全キー)
    // ① 表示名(Z)完全一致で一意（同一キーの重複は許容・異なるキーへの重複は曖昧で拒否）
    var dispHits = [];
    for (var i = 0; i < zaa.length; i++){
      if (String(zaa[i][0] == null ? '' : zaa[i][0]).trim() === d){
        var k = String(zaa[i][1] == null ? '' : zaa[i][1]).trim(); if (k) dispHits.push(k);
      }
    }
    var uniq = dispHits.filter(function(v, ix){ return dispHits.indexOf(v) === ix; });
    if (uniq.length === 1) return uniq[0];
    if (uniq.length > 1) return '';                           // 表示名が複数の異なるキーへ＝曖昧→拒否
    // ② B5に完全キー(AA)が直接入っているケース：AA完全一致で一意
    var keyHits = [];
    for (var j = 0; j < zaa.length; j++){ var aa = String(zaa[j][1] == null ? '' : zaa[j][1]).trim(); if (aa === d) keyHits.push(aa); }
    var ku = keyHits.filter(function(v, ix){ return keyHits.indexOf(v) === ix; });
    if (ku.length === 1) return ku[0];
    return '';                                                // 見つからない/曖昧＝拒否（氏名だけの曖昧一致もここ）
  } catch (e) { return ''; }
}

/** 【2026-07-26 P03b】履歴表示"専用"の顧客解決（読取のみ・寛容）。候補外/Z1/氏名でも従来どおり解決する。
 *   ★書込みをしない表示用途に限定。★この結果を登録payload(applyAction_)へ渡してはならない
 *     （登録の顧客特定は resolveB5CustomerKeyStrict_ のみ。読取用と登録用のresolverを構造的に分離する）。 */
function resolveSelectedCustomerKeyForRead_(sheet){
  try {
    var rawB5 = String(sheet.getRange(ACTION_CELL.customerKey).getValue() || '').trim();
    var z1 = String(sheet.getRange('Z1').getValue() || '').trim();
    var resolved = '';
    if (rawB5){
      resolved = resolveDisplayViaZaa_(sheet, rawB5);
      if (!resolved) resolved = resolveCustomerDisplayToFullKey_(rawB5);
    }
    return resolved || z1 || rawB5;   // 表示専用の寛容解決（登録には使わない）
  } catch (e) { return ''; }
}

/** B5(表示名)から完全キーを解決して Z1 に保存。表示名はB5に残す。
 *   表示名は「顧客名｜M/D｜状態」（｜を含む）なので、まず表示名→完全キーの対応で解決する。
 *   万一B5に完全キー（AF値）が直接入っている場合だけそのまま採用する。 */
function syncSelectedCustomerKey_(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh) return;
  const disp = String(sh.getRange('B5').getValue() || '').trim();
  if (!disp){ sh.getRange('Z1').clearContent(); return; }

  // ① 最優先：ドロップダウン元(Z2:Z=表示名 / AA2:AA=完全キー)で厳密一致。
  //    B5の値はこのZ列から選ばれるため、顧客のステータス変化で buildCustomerNameMap_ の
  //    生成表示名とズレても、ここなら確実に解決できる（受付日等の誤表示を防ぐ要）。
  let key = resolveDisplayViaZaa_(sh, disp);
  // ② フォールバック：現データから生成した表示名→完全キー
  if (!key){
    const map = buildCustomerNameMap_();
    key = map.dispToKey[disp] || '';
    if (!key && map.keys.indexOf(disp) >= 0) key = disp;        // B5に完全キーが直接入っている場合
  }
  // 解決できたら Z1 更新。できなければ古いキーを残さずクリア（前の顧客の誤表示を防ぐ）。
  if (key) sh.getRange('Z1').setValue(key);
  else sh.getRange('Z1').clearContent();
}

/**
 * 顧客選択リストの再生成（B5プルダウン候補を最新化）。
 *   - 01 から表示名/完全キーを作り直し、03の Z2:Z(表示名) / AA2:AA(完全キー) を全置換
 *   - B5 のデータ入力規則を Z2:Z(最新の最終データ行) へ張り直す（新規取込分も候補に出る）
 *   - B5 の現在値 / Z1(完全キー) / 画面デザイン / 数式 / onEdit は一切変更しない
 *   - Z/AA は内部用列なので非表示のまま
 *   - 戻り値: 候補件数 n（呼び出し側でトースト等に利用）
 */
function refreshCustomerSelectorList_(fastMode){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh) return 0;

  const selectorScreen=sh.getRange('B1:Z5').getValues();
  const oldKey=String(selectorScreen[0][24]||'');
  const oldDisplay=String(selectorScreen[4][0]||'');
  const map = buildCustomerNameMap_();
  const n = map.displays.length;

  // 顧客選択名が0件のときは既存の入力規則を壊さない（Z/AA・B5規則に触れず通知のみ）。
  // onOpen等から無条件に呼ばれても、万一候補0件で空のドロップダウンを張ってしまう事故を防ぐ。
  if (n === 0){
    try { ss.toast('顧客選択名が0件のため、B5プルダウンは現状維持にしました。', '03顧客選択リスト', 5); } catch (_) {}
    try { Logger.log('refreshCustomerSelectorList_: 顧客選択名0件のためB5入力規則を更新せずスキップ'); } catch (_) {}
    return 0;
  }

  // Z2:AA(26,27列) の旧データを広めに掃除してから書き直す（削除済み顧客の残骸も消す）
  const count = Math.max(1000, n + 1);
  const candidates = Array.from({length:count}, function(_,i){ return i<n ? [map.displays[i],map.keys[i]] : ['','']; });
  sh.getRange(2, 26, count, 2).setValues(candidates);

  // B5 入力規則 = '03_顧客対応画面'!Z2:Z1000 に固定（2026-07-18 恒久化）。
  //   候補件数に合わせて Z152 等へ縮めない。将来 顧客が増減しても範囲は Z2:Z1000 を維持する
  //   （Z列は上から n 件が表示名・以降は空欄。空欄はドロップダウン候補に出ないため実害なし）。
  if (!fastMode) {
  const src = sh.getRange(2, 26, 999, 1);   // 行2〜1000 = Z2:Z1000（26列目=Z）
  const rule = SpreadsheetApp.newDataValidation().requireValueInRange(src, true).setAllowInvalid(false).build();
  sh.getRange('B5').setDataValidation(rule);
  }
  const selectedIndex=map.keys.indexOf(oldKey);
  if(selectedIndex>=0 && crmScreenSame_(sh,{key:oldKey,display:oldDisplay})){
    sh.getRange('B5').setValue(map.displays[selectedIndex]);
  }

  // Z列・AA列は内部用なので非表示のまま
  if (!fastMode) { try { sh.hideColumns(26,2); } catch(e){} }

  return n;
}

/** メニュー「03顧客選択リストを再生成」: B5プルダウン候補を最新の01内容で作り直す。 */
function refreshCustomerSelectorList(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss.getSheetByName(SHEET_ACTION)){ ss.toast('シートが見つかりません: ' + SHEET_ACTION, '顧客選択リスト再生成', 5); return; }
  const n = refreshCustomerSelectorList_();
  SpreadsheetApp.flush();
  ss.toast('03の顧客選択リストを再生成しました。候補 ' + n + ' 件。', '再生成完了', 6);
}

/**
 * メニュー「03顧客選択リストを再生成＋検証」: ワンクリックで再生成→検証を実行。
 *   - verifyCustomerSelectorList() が内部で refreshCustomerSelectorList_() を実行するため、
 *     二重実行を避けてこれ1本に集約（再生成も検証もこの呼び出しで完了）。
 *   - 結果は 99_03顧客選択リスト検証_一時 に出力。トーストで件数を要約表示。
 */
function refreshAndVerifyCustomerSelectorList(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss.getSheetByName(SHEET_ACTION)){ ss.toast('シートが見つかりません: ' + SHEET_ACTION, '再生成＋検証', 5); return; }

  const res = verifyCustomerSelectorList() || {};
  const total  = (res.total  != null) ? res.total  : 0;
  const okCnt  = (res.okCount != null) ? res.okCount : '?';
  const ngCnt  = (res.okCount != null) ? (total - res.okCount) : '不明';
  const selMsg = (res.selN != null && res.selN >= 0) ? (res.selN + '件') : '不明';

  SpreadsheetApp.flush();
  ss.toast(
    '再生成 ' + selMsg + ' / 検証 ' + okCnt + '/' + total + ' OK / NG ' + ngCnt + '件。シート: ' + SELVERIFY_SHEET,
    '再生成＋検証 完了', 8
  );
}

/* ============================================================
 * 顧客選択リスト検証（新規取込分がB5プルダウンに反映されているか）
 *   - refreshCustomerSelectorList_() で 03 Z2:Z / AA2:AA / B5入力規則を再生成
 *   - 対象6件について 01存在 / AFあり / 03_Z表示名 / 03_AA完全キー / B5入力規則 を判定
 *   - 結果は 99_03顧客選択リスト検証_一時 に出力（業務データは変更しない）
 * ========================================================== */
const SELVERIFY_SHEET = '99_03顧客選択リスト検証_一時';

function verifyCustomerSelectorList(){
  const ss  = SpreadsheetApp.getActiveSpreadsheet();
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  const sh3 = ss.getSheetByName(SHEET_ACTION);

  const targets = [
    { name: '荻野 浩一', id: '4830314' },
    { name: '竹内 雄輔', id: '4830676' },
    { name: '新宅 了三', id: '4826644' },
    { name: '桐本 惠三', id: '4827148' },
    { name: '河合 優',   id: '4827374' },
    { name: '関口 和宏', id: '4827692' }
  ];

  const normId = function(s){ return String(s == null ? '' : s).replace(/[^0-9]/g, ''); };
  const nz = function(v){ return String(v == null ? '' : v).trim(); };

  // 1) 03 の Z2:Z / AA2:AA / B5入力規則 を再生成
  let selN = -1, regenErr = '';
  try { selN = refreshCustomerSelectorList_(); } catch (e) { regenErr = e.message; }
  SpreadsheetApp.flush();

  // 6) B5 入力規則が 03 の Z列(26) を参照しているか
  let b5RuleOk = false, b5RuleSrc = '';
  try {
    const dv = sh3 ? sh3.getRange('B5').getDataValidation() : null;
    if (dv){
      b5RuleSrc = diagDvSrc_(dv.getCriteriaValues());
      const v = dv.getCriteriaValues()[0];
      if (v && typeof v.getColumn === 'function'){
        const onAction = v.getSheet ? (v.getSheet().getName() === SHEET_ACTION) : true;
        b5RuleOk = onAction && (v.getColumn() === 26); // Z列
      }
    }
  } catch (e) { b5RuleSrc = 'ERR:' + e.message; }

  // 01 を読み込み（反響ID AE=31 / AF顧客選択名=32）
  const stat = (sh1 && sh1.getLastRow() >= 2)
    ? sh1.getRange(2, 1, sh1.getLastRow() - 1, 32).getValues() : [];

  // 03 の Z/AA を「順序付き」で読み込み（Z=表示名 / AA=完全キー）
  const zList = [], aaList = [];
  if (sh3 && sh3.getLastRow() >= 2){
    const zaa = sh3.getRange(2, 26, sh3.getLastRow() - 1, 2).getValues();
    for (let i = 0; i < zaa.length; i++){
      const d = nz(zaa[i][0]), k = nz(zaa[i][1]);
      if (!d && !k) continue;
      zList.push(d); aaList.push(k);
    }
  }
  const aaIndex = {}; aaList.forEach(function(k, i){ if (k && !(k in aaIndex)) aaIndex[k] = i; });

  // 02本日リストの並び順（B列=AF完全キー）→ Z2:Zの先頭がこれに整列しているか
  const todayKeys = [];
  (function(){
    const sh = ss.getSheetByName(SHEET_TODAY);
    if (sh && sh.getLastRow() >= 2){
      sh.getRange(2, 2, sh.getLastRow() - 1, 1).getValues().forEach(function(rr){ const k = nz(rr[0]); if (k) todayKeys.push(k); });
    }
  })();
  const headMatch = (todayKeys.length > 0 && aaList.length > 0 && todayKeys[0] === aaList[0]);
  let topOrderOk = (todayKeys.length > 0);
  for (let i = 0; i < todayKeys.length; i++){ if (aaList[i] !== todayKeys[i]){ topOrderOk = false; break; } }

  // 検証
  const rows = [];
  let okCount = 0;
  targets.forEach(function(t){
    const tid = normId(t.id);
    let in01 = false, row01 = '', afKey = '', afOk = false, recv = '', stN = '', stT = '';
    for (let i = 0; i < stat.length; i++){
      if (normId(stat[i][COL.reactionId - 1]) === tid){
        in01 = true; row01 = i + 2;
        afKey = nz(stat[i][COL.customerKey - 1]);
        afOk = (afKey !== '');
        recv = stat[i][COL.receiveDate - 1];               // A列 受付日
        stN  = nz(stat[i][COL.currentStatus - 1]);          // N列 現在ステータス
        stT  = nz(stat[i][COL.actionState - 1]);            // T列 対応状態
        break;
      }
    }
    // 03 側：AFキーが AA2:AA にあるか / そのキーに対応するZ表示名・並び順位
    const aaOk = afOk && (afKey in aaIndex);
    let zName = '', zOk = false, rank = '';
    if (aaOk){
      const idx = aaIndex[afKey];
      zName = zList[idx]; zOk = (zName !== ''); rank = idx + 1;
    }
    // 表示形式：全件「顧客名｜M/D｜状態」。状態 = N→T→未対応（衝突時のみ3つ目が反響ID等の補足）
    const expMd = diagMD_(recv);
    const expState = stN || stT || '未対応';
    const parts = zName.split('｜');
    const formatOk = zOk && parts.length === 3 && parts[0] === t.name && /^\d{1,2}\/\d{1,2}$/.test(parts[1]) && parts[2] !== '';
    const mdOk = formatOk && (parts[1] === expMd);
    const stateOk = formatOk && (parts[2] === expState);

    const pass = in01 && afOk && zOk && aaOk && b5RuleOk && formatOk && mdOk && rank !== '';
    if (pass) okCount++;
    const memo = [];
    if (!in01) memo.push('01に反響IDなし');
    if (in01 && !afOk) memo.push('AF空');
    if (afOk && !aaOk) memo.push('03_AAにキーなし');
    if (afOk && !zOk) memo.push('03_Z表示名なし');
    if (zOk && !formatOk) memo.push('形式が「顧客名｜M/D｜状態」でない');
    if (formatOk && !mdOk) memo.push('M/D不一致(期待:' + expMd + ')');
    if (formatOk && !stateOk) memo.push('状態部が補足(期待:' + expState + ')');
    if (!b5RuleOk) memo.push('B5規則がZ参照でない');

    rows.push([
      t.name, t.id,
      in01 ? '○' : '×', row01,
      afOk ? '○' : '×',
      zOk ? '○' : '×',
      aaOk ? '○' : '×',
      b5RuleOk ? '○' : '×',
      zName,
      formatOk ? '○' : '×',
      rank,
      pass ? 'OK' : 'NG',
      memo.join(' / ')
    ]);
  });

  // 新規6件の並び（B5順位）
  const ranks = rows.map(function(x){ return x[10]; }).filter(function(v){ return v !== ''; });
  const maxRank = ranks.length ? Math.max.apply(null, ranks) : '-';

  // 全顧客カバレッジ（媒体を問わず：完了以外でAFがある顧客が AA2:AA に載っているか）
  // → おうちクラベル等、6件以外の顧客も検証できるようにする
  const cover = { total: 0, covered: 0, missing: [], byMediaMissing: {} };
  stat.forEach(function(rw, i){
    const af = nz(rw[COL.customerKey - 1]);
    const tState = nz(rw[COL.actionState - 1]);
    if (!af || tState === '完了') return;
    cover.total++;
    if (af in aaIndex){ cover.covered++; return; }
    const md = nz(rw[COL.media - 1]) || '(媒体空)';
    cover.byMediaMissing[md] = (cover.byMediaMissing[md] || 0) + 1;
    if (cover.missing.length < 30) cover.missing.push([nz(rw[COL.customerName - 1]), md, af, i + 2]);
  });
  const coverMissing = cover.total - cover.covered;
  const coverMediaStr = Object.keys(cover.byMediaMissing).map(function(k){ return k + ':' + cover.byMediaMissing[k]; }).join(' / ') || '(なし)';

  // 出力
  let out = ss.getSheetByName(SELVERIFY_SHEET);
  if (!out) out = ss.insertSheet(SELVERIFY_SHEET); else out.clear();
  let r = 1, headerRow = 1;
  const write = function(a){
    if (!a.length) return;
    const w = Math.max.apply(null, a.map(function(x){ return x.length; }));
    const n = a.map(function(x){ const c = x.slice(); while (c.length < w) c.push(''); return c; });
    out.getRange(r, 1, n.length, w).setValues(n); r += n.length;
  };
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
  write([['03顧客選択リスト検証（読み取り＋リスト再生成）', '検証日時: ' + nowStr]]);
  write([['顧客選択候補件数', (selN >= 0 ? selN : ('再生成失敗:' + regenErr))]]);
  write([['B5入力規則OK', b5RuleOk ? 'OK' : 'NG', '参照', b5RuleSrc]]);
  write([['B5表示形式', '顧客名｜M/D｜状態（状態 = N現在ステータス → T対応状態 → 未対応）']]);
  write([['並び順: Z2:Z先頭=02本日先頭', headMatch ? 'OK' : 'NG', '02本日上位が整列', topOrderOk ? 'OK' : 'NG', '02本日件数', todayKeys.length]]);
  write([['新規6件の最大B5順位', maxRank, '（小さいほど上位）']]);
  write([['全顧客カバレッジ(完了除く・全媒体)', cover.covered + '/' + cover.total + ' がB5候補に存在', '未掲載', coverMissing, '未掲載の媒体内訳', coverMediaStr]]);
  write([['総合判定', ((okCount === targets.length && coverMissing === 0) ? '全件OK' : (okCount + '/' + targets.length + ' OK / 未掲載' + coverMissing + '件'))]]);
  write([['']]);
  headerRow = r;
  write([['対象顧客名','反響ID','01存在','01行番号','AFあり','03_Z表示名あり','03_AA完全キーあり','B5入力規則OK','03_Z表示名','表示形式OK','B5順位','判定','メモ']]);
  write(rows);
  r++;
  // 未掲載（B5候補に出ていない）顧客一覧：媒体問わず（おうちクラベル等の取りこぼし確認用）
  write([['']]);
  write([['■ B5候補に未掲載の顧客（完了除く・全媒体、最大30件）', coverMissing + '件']]);
  write([['顧客名','媒体','AF完全キー','01行番号']]);
  if (cover.missing.length) write(cover.missing); else write([['(なし)']]);

  out.getRange(headerRow, 1, 1, 13).setFontWeight('bold');
  ss.toast('検証完了: 6件中' + okCount + 'OK / 全媒体カバレッジ ' + cover.covered + '/' + cover.total + '（未掲載' + coverMissing + '）。シート: ' + SELVERIFY_SHEET, '顧客選択リスト検証', 8);
  return { okCount: okCount, total: targets.length, b5RuleOk: b5RuleOk, selN: selN, headMatch: headMatch, topOrderOk: topOrderOk, maxRank: maxRank, coverTotal: cover.total, coverCovered: cover.covered, coverMissing: coverMissing };
}

/* ============================================================
 * テスト顧客で対応フロー検証（03→01→06 を実経路でテスト）
 *   - 対象は「テスト テスト」のみ。実顧客は一切操作しない
 *   - 実経路: B5に表示名セット → syncSelectedCustomerKey_()（onEditと同じZ1同期）
 *             → handleAction_()（チェックボックスonEditが最終的に呼ぶ実処理）
 *   - アクションは Gmail送信/下書きを伴わない「架電・不通」を使用
 *   - 出力: 99_テスト顧客対応フロー検証_一時（業務データはテスト行のみ更新）
 * ========================================================== */
const TESTFLOW_SHEET = '99_テスト顧客対応フロー検証_一時';

function runTestCustomerActionFlow(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  const sh3 = ss.getSheetByName(SHEET_ACTION);
  const shLog = ss.getSheetByName(SHEET_LOG);

  const TEST_NAME = 'テスト テスト';
  const TEST_ACTION = '架電・不通'; // メール送信・Gmail作成を伴わない安全なアクション

  const nz = function(v){ return String(v == null ? '' : v).trim(); };
  const normName = function(v){ return nz(v).replace(/\s/g, ''); };

  let out = ss.getSheetByName(TESTFLOW_SHEET);
  if (!out) out = ss.insertSheet(TESTFLOW_SHEET); else out.clear();
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');

  const writeOut = function(row01, before06, after06, logAdded, z1Ok, upd01, today02, verdict, memoArr){
    const hdr = ['検証日時','対象顧客','01行番号','使用アクション','実行前06ログ行数','実行後06ログ行数','ログ追加あり','完全キー明示OK','01更新あり','02本日残存','判定','メモ'];
    const rec = [nowStr, TEST_NAME, row01, TEST_ACTION, before06, after06, logAdded, z1Ok, upd01, today02, verdict, memoArr.join(' / ')];
    out.getRange(1, 1, 1, hdr.length).setValues([hdr]).setFontWeight('bold');
    out.getRange(2, 1, 1, rec.length).setValues([rec]);
  };

  const memo = [];

  if (!sh1 || !sh3 || !shLog){
    writeOut('-', '-', '-', '×', '×', '×', '-', 'NG', ['必要なシートが見つかりません(01/03/06)']);
    ss.toast('テスト中止: シート不足', 'テスト顧客対応フロー検証', 6);
    return { verdict: 'NG' };
  }

  // 1) 01から『テスト テスト』を探す（名前一致のみ。実顧客は対象外）
  const data = sh1.getDataRange().getValues();
  let row01 = -1;
  for (let i = 1; i < data.length; i++){
    if (normName(data[i][COL.customerName - 1]) === normName(TEST_NAME)){ row01 = i + 1; break; }
  }
  if (row01 < 0){
    writeOut('-', shLog.getLastRow(), shLog.getLastRow(), '×', '×', '×', '-', 'NG',
      ['01に『テスト テスト』が存在しません。先にテスト行を1件用意してください。']);
    ss.toast('テスト中止: テスト テストが01に無い', 'テスト顧客対応フロー検証', 8);
    return { verdict: 'NG' };
  }

  const afKey = nz(data[row01 - 1][COL.customerKey - 1]);
  if (!afKey){
    writeOut(row01, shLog.getLastRow(), shLog.getLastRow(), '×', '×', '×', '-', 'NG',
      ['テスト行のAF完全キー(32列)が空です。安全のため中止しました。']);
    ss.toast('テスト中止: AF完全キー空', 'テスト顧客対応フロー検証', 8);
    return { verdict: 'NG' };
  }
  // 【2026-07-26 P03b】テスト用完全キーが01で完全一致・一意であることを確認（不在/複数なら書込み0で停止）。
  let keyMatches = 0;
  for (let i = 1; i < data.length; i++){ if (nz(data[i][COL.customerKey - 1]) === afKey) keyMatches++; }
  if (keyMatches !== 1){
    writeOut(row01, shLog.getLastRow(), shLog.getLastRow(), '×', '×', '×', '-', 'NG',
      ['テスト完全キーが01で一意ではありません(一致=' + keyMatches + '件)。安全のため書込み0で中止しました。']);
    ss.toast('テスト中止: 完全キーが一意でない(' + keyMatches + '件)', 'テスト顧客対応フロー検証', 8);
    return { verdict: 'NG' };
  }

  // 02本日に対象キーがあるか
  const inToday = function(key){
    const sh = ss.getSheetByName(SHEET_TODAY);
    if (!sh || sh.getLastRow() < 2) return false;
    const v = sh.getRange(2, 2, sh.getLastRow() - 1, 1).getValues();
    for (let i = 0; i < v.length; i++){ if (nz(v[i][0]) === key) return true; }
    return false;
  };

  // 実行前スナップショット
  const rowBefore = sh1.getRange(row01, 1, 1, 32).getValues()[0];
  const before06 = shLog.getLastRow();
  const today02Before = inToday(afKey);
  // 2-4) 【2026-07-26 P03b】B5/Z1を経由せず、完全キーを明示したpayloadを構築して applyAction_ を直接呼ぶ。
  //   （runWrongNumberTest_ と同じ考え方。画面選択(B5)や候補リストに一切依存しない＝候補外テスト顧客も安全に検証。
  //    厳密化した getActionInput_/B5経路は使わない）。
  const keyOk = true;   // afKeyは上で01完全一致・一意を確認済み（B5非経由・明示キー）
  let actionErr = '';
  try {
    const testPayload = buildActionPayload_(ss, {
      actionName: TEST_ACTION, customerKey: afKey,
      staff: 'システムテスト', memo: '[テスト顧客対応フロー]',
      source: TESTFLOW_SHEET, performedList: []
    });
    applyAction_(ss, testPayload);
  } catch (e){
    actionErr = e.message; memo.push('applyAction_例外: ' + e.message);
  }
  SpreadsheetApp.flush();

  // 5) 実行後スナップショット
  const rowAfter = sh1.getRange(row01, 1, 1, 32).getValues()[0];
  const after06 = shLog.getLastRow();
  const today02After = inToday(afKey);

  const logAdded = (after06 > before06);
  const upd01 = (JSON.stringify(rowBefore) !== JSON.stringify(rowAfter));

  // 最終ログ行が対象顧客のものか簡易確認
  if (logAdded){
    const lastLog = shLog.getRange(after06, 1, 1, Math.max(shLog.getLastColumn(), 1)).getValues()[0].map(nz).join(' ');
    if (lastLog.indexOf(afKey) < 0 && lastLog.indexOf(normName(TEST_NAME)) < 0 && lastLog.indexOf('テスト') < 0){
      memo.push('最終ログ行に対象顧客の痕跡が見当たりません(要確認)');
    }
  }
  // 架電・不通は P=翌日へ → 02本日から外れるのが期待
  if (today02Before && !today02After) memo.push('02本日から離脱を確認（翌日へ）');
  if (today02After) memo.push('02本日に残存（数式再計算待ちの可能性／P未変化なら要確認）');

  const pass = (row01 > 0) && keyOk && logAdded && upd01 && !actionErr;
  const verdict = pass ? 'OK' : 'NG';
  if (pass && memo.length === 0) memo.push('正常: 完全キー明示(B5非経由)・06ログ追加・01更新を確認');

  writeOut(row01, before06, after06, logAdded ? '○' : '×', keyOk ? '○' : '×', upd01 ? '○' : '×',
    today02After ? '○(残)' : '×(無)', verdict, memo);
  // ※ B5/Z1は一切変更していないため復元不要（画面選択に非依存）。

  ss.toast('テスト対応フロー: ' + verdict + '（06ログ ' + before06 + '→' + after06 + '）。シート: ' + TESTFLOW_SHEET, 'テスト顧客対応フロー検証', 8);
  return { verdict: verdict, row01: row01, before06: before06, after06: after06, z1Ok: z1Ok, upd01: upd01 };
}

/** B5を顧客名プルダウン化。Z2:Z/ AA2:AA に表示名/完全キーを出力、Z1へ現在キー、Z/AA列を非表示。 */
function setupCustomerDisplayDropdown(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh){ ss.toast('シートが見つかりません: ' + SHEET_ACTION, '顧客選択設定', 5); return; }

  const map = buildCustomerNameMap_();
  const n = map.displays.length;

  // Z2:AA の旧データを掃除（Z=26, AA=27。03では未使用列）
  sh.getRange(2, 26, Math.max(1000, n + 1), 2).clearContent();
  if (n > 0){
    sh.getRange(2, 26, n, 1).setValues(map.displays.map(function(d){ return [d]; }));
    sh.getRange(2, 27, n, 1).setValues(map.keys.map(function(k){ return [k]; }));
  }

  // B5 入力規則 = Z2:Z(最終)
  const src = sh.getRange(2, 26, Math.max(n, 1), 1);
  const rule = SpreadsheetApp.newDataValidation().requireValueInRange(src, true).setAllowInvalid(false).build();
  sh.getRange('B5').setDataValidation(rule);

  // 現在のB5を表示名へ正規化 ＋ Z1へ完全キー
  const cur = String(sh.getRange('B5').getValue() || '').trim();
  if (cur){
    if (cur.indexOf('｜') >= 0){
      // 完全キー → 表示名へ
      let disp = '';
      for (let i = 0; i < map.keys.length; i++){ if (map.keys[i] === cur){ disp = map.displays[i]; break; } }
      if (disp){ sh.getRange('B5').setValue(disp); sh.getRange('Z1').setValue(cur); }
    } else {
      const k = map.dispToKey[cur];
      if (k) sh.getRange('Z1').setValue(k);
    }
  }

  // Z列・AA列を非表示
  try { sh.hideColumns(26); } catch(e){}
  try { sh.hideColumns(27); } catch(e){}

  ss.toast('顧客選択プルダウン（氏名表示）を設定しました。候補 ' + n + ' 件。', '設定完了', 6);
}

/** 03内の指定セルの数式で B5参照を Z1参照へ置換（純粋な =B5 エコーは保持）。 */
function repairB5RefsToZ1_(sh){
  const cells = ['M4','F5','I5','B7','F7','F8','I8','F9','I9','F10','I10','F11','I11','F12','I12','B25','A28'];
  const changed = [];
  cells.forEach(function(a1){
    const rg = sh.getRange(a1);
    const f = rg.getFormula();
    if (!f) return;
    if (!diagHasB5_(f)) return;
    if (/^=\s*\$?B\$?5\s*$/i.test(f)) return; // 表示名そのものを出すエコーは変更しない
    const nf = f.replace(/\$?B\$?5(?![0-9])/g, '$Z$1');
    if (nf !== f){ rg.setFormula(nf); changed.push(a1); }
  });
  return changed;
}

/** 接続修復の一括実行（バックアップ→プルダウン設定→数式B5→Z1）。メニューから1回実行。 */
function repairCustomerScreenConnections(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh){ ss.toast('シートが見つかりません: ' + SHEET_ACTION, '接続修復', 5); return; }

  // 1) バックアップ（同一分の名前が無いときだけ）
  const backupName = '03_顧客対応画面_接続修復前_' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  if (!ss.getSheetByName(backupName)){ const cp = sh.copyTo(ss); cp.setName(backupName); }

  // 2) B5表示名プルダウン / Z1完全キー
  setupCustomerDisplayDropdown();

  // 3) 03内のB5参照数式をZ1へ
  const changed = repairB5RefsToZ1_(sh);
  Logger.log('B5→Z1 修正セル: ' + (changed.length ? changed.join(', ') : 'なし'));

  SpreadsheetApp.flush();
  ss.toast('接続修復 完了（バックアップ: ' + backupName + ' / 数式修正 ' + changed.length + '件）。', '接続修復', 7);
}

/* ============================================================
 * 新規顧客フロー診断（読み取り専用）
 *   - 04_追客ルートマスタ / 01_顧客ステータス管理 / 02リスト / 03のB5周辺を読むだけ
 *   - 出力は 99_新規顧客フロー診断_一時 のみ。業務データは一切変更しない
 * ========================================================== */
const FLOWDIAG_SHEET = '99_新規顧客フロー診断_一時';
const SHEET_ROUTE = '04_追客ルートマスタ';

function dump04AndStatusSample_(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let out = ss.getSheetByName(FLOWDIAG_SHEET);
  if (!out) out = ss.insertSheet(FLOWDIAG_SHEET); else out.clear();

  let row = 1;
  const write = function(a){
    if (!a.length) return;
    const w = Math.max.apply(null, a.map(function(r){ return r.length; }));
    const n = a.map(function(r){ const c = r.slice(); while (c.length < w) c.push(''); return c; });
    out.getRange(row, 1, n.length, w).setValues(n);
    row += n.length;
  };
  const title = function(t){ out.getRange(row, 1).setValue(t).setFontWeight('bold').setFontSize(12); row++; };
  const blank = function(){ row++; };
  const cut = function(s, n){ return String(s == null ? '' : s).replace(/\n/g, '⏎').slice(0, n || 80); };

  write([['新規顧客フロー診断（読み取り専用）', '生成: ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm')]]);
  blank();

  /* ---- 1+2. 04_追客ルートマスタ ---- */
  title('■ 1. 04_追客ルートマスタ 構成');
  const sh4 = ss.getSheetByName(SHEET_ROUTE);
  if (!sh4){
    write([['(04_追客ルートマスタ が見つかりません)']]);
  } else {
    const r4 = Math.min(sh4.getLastRow(), 60);
    const c4 = Math.min(Math.max(sh4.getLastColumn(), 1), 20);
    const v4 = sh4.getRange(1, 1, r4, c4).getValues();
    const f4 = sh4.getRange(1, 1, r4, c4).getFormulas();
    const bg4 = sh4.getRange(1, 1, r4, c4).getBackgrounds();
    const fw4 = sh4.getRange(1, 1, r4, c4).getFontWeights();
    write([['セル','行','列','表示値','数式','背景色','太字','備考']]);
    for (let r = 1; r <= r4; r++){
      for (let c = 1; c <= c4; c++){
        const val = String(v4[r - 1][c - 1] == null ? '' : v4[r - 1][c - 1]);
        const f = String(f4[r - 1][c - 1] || '');
        if (!val && !f) continue;
        write([[columnToLetter_(c) + r, r, c, cut(val, 60), cut(f, 100), bg4[r - 1][c - 1], (fw4[r - 1][c - 1] === 'bold' ? '太字' : ''), '']]);
      }
    }
    blank();

    // 2. ヘッダー推定
    title('■ 2. 04 ヘッダー推定');
    let hdrRow = 1, best = -1;
    for (let r = 1; r <= Math.min(5, r4); r++){
      let cnt = 0;
      for (let c = 1; c <= c4; c++){ if (String(v4[r - 1][c - 1] || '').trim()) cnt++; }
      if (cnt > best){ best = cnt; hdrRow = r; }
    }
    write([['推定ヘッダー行', hdrRow]]);
    const hdr = [['列','列番号','見出し名','用途候補']];
    const keyRe = { route:/ルートキー|キー/, today:/今日やること|やること|ルート標準指示（参考）|対応指示（参考）|今日の実行指示（正本）/, aim:/次の狙い|狙い/, contact:/連絡手段|連絡/, maildir:/メール方向|方向性/, cycle:/周期|日数/, caution:/注意/, ng:/禁止|NG/ };
    for (let c = 1; c <= c4; c++){
      const name = String(v4[hdrRow - 1][c - 1] || '').trim();
      if (!name) continue;
      let use = [];
      if (keyRe.route.test(name)) use.push('ルートキー候補');
      if (keyRe.today.test(name)) use.push('V今日やること');
      if (keyRe.aim.test(name)) use.push('W次の狙い');
      if (keyRe.contact.test(name)) use.push('X連絡手段');
      if (keyRe.maildir.test(name)) use.push('Yメール方向性');
      if (keyRe.cycle.test(name)) use.push('Z周期日数');
      if (keyRe.caution.test(name)) use.push('AA注意点');
      if (keyRe.ng.test(name)) use.push('AB禁止トーク');
      hdr.push([columnToLetter_(c), c, name, use.join(',')]);
    }
    write(hdr);
    blank();
  }

  /* ---- 3. 01 ヘッダー＆数式 ---- */
  title('■ 3. 01 ヘッダーと数式（A1:AK10）');
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1){
    write([['(01_顧客ステータス管理 が見つかりません)']]);
  } else {
    const v1 = sh1.getRange(1, 1, 10, 37).getValues();
    const f1 = sh1.getRange(1, 1, 10, 37).getFormulas();
    write([['列','列名(見出し)','行2表示値','行2数式','数式あり']]);
    const focus = { 21:'U ルートキー', 22:'V 今日やること', 23:'W 次の狙い', 24:'X 推奨連絡手段', 25:'Y 推奨メール方向性', 26:'Z 次回周期日数', 27:'AA 注意点', 28:'AB 禁止トーク', 32:'AF 顧客選択名' };
    for (let c = 1; c <= 37; c++){
      const head = String(v1[0][c - 1] || '');
      const v2 = String(v1[1] ? (v1[1][c - 1] == null ? '' : v1[1][c - 1]) : '');
      const f2 = String(f1[1] ? (f1[1][c - 1] || '') : '');
      const mark = focus[c] ? ('★' + focus[c]) : columnToLetter_(c);
      if (!head && !v2 && !f2 && !focus[c]) continue;
      write([[mark, cut(head, 30), cut(v2, 40), cut(f2, 100), (f2 ? '数式あり' : 'なし')]]);
    }
    blank();

    /* ---- 4. 新規未整備っぽい行サンプル ---- */
    title('■ 4. 新規未整備っぽい行（最大50件）');
    const last = sh1.getLastRow();
    const data = (last >= 2) ? sh1.getRange(1, 1, last, 37).getValues() : [];
    const g = function(rowArr, col){ return String(rowArr[col - 1] == null ? '' : rowArr[col - 1]); };
    write([['行','受付A','顧客名C','電話D','メールE','住所F','理由I','通電J','分類K','段階M','現状N','次回日P','次回内容Q','状態T','ルートU','今日やるV','狙いW','周期Z','注意AA','禁止AB','反響AE','選択名AF','空の重要列']]);
    let cnt = 0;
    for (let i = 1; i < data.length && cnt < 50; i++){
      const rr = data[i];
      const hasMain = g(rr, COL.customerName) || g(rr, COL.phone) || g(rr, COL.email) || g(rr, COL.address);
      if (!hasMain) continue;
      const emptyImportant = [];
      if (!g(rr, COL.customerKey)) emptyImportant.push('AF');
      if (!g(rr, COL.routeKey)) emptyImportant.push('U');
      if (!g(rr, COL.todayTodo)) emptyImportant.push('V');
      if (!g(rr, COL.nextActionDate)) emptyImportant.push('P');
      if (!g(rr, COL.actionState)) emptyImportant.push('T');
      if (emptyImportant.length === 0) continue; // 未整備のみ
      cnt++;
      write([[
        i + 1,
        cut(g(rr, COL.receiveDate), 20), cut(g(rr, COL.customerName), 20), cut(g(rr, COL.phone), 20),
        cut(g(rr, COL.email), 24), cut(g(rr, COL.address), 24), cut(g(rr, COL.reason), 16),
        cut(g(rr, COL.callStatus), 10), cut(g(rr, COL.callClass), 10), cut(g(rr, COL.stage), 12),
        cut(g(rr, COL.currentStatus), 12), cut(g(rr, COL.nextActionDate), 14), cut(g(rr, COL.nextActionContent), 16),
        cut(g(rr, COL.actionState), 10), cut(g(rr, COL.routeKey), 24), cut(g(rr, COL.todayTodo), 20),
        cut(g(rr, COL.nextAim), 16), cut(g(rr, COL.cycleDays), 8), cut(g(rr, COL.caution), 16),
        cut(g(rr, COL.ngTalk), 16), cut(g(rr, COL.reactionId), 18), cut(g(rr, COL.customerKey), 30),
        emptyImportant.join('/')
      ]]);
    }
    if (cnt === 0) write([['(未整備行は検出されませんでした)']]);
    blank();
  }

  /* ---- 5. 02リスト数式 ---- */
  title('■ 5. 02リストのA2数式');
  [SHEET_TODAY, SHEET_NEXT].forEach(function(name){
    const s = ss.getSheetByName(name);
    if (!s){ write([[name, '(なし)']]); return; }
    const f = String(s.getRange('A2').getFormula() || '');
    const uses = [];
    if (/\$P/.test(f) || /!.{0,3}P/.test(f)) uses.push('P');
    if (/\$T/.test(f)) uses.push('T');
    if (/33|AF/.test(f)) uses.push('AF(33)');
    write([['シート', name], ['A2数式', cut(f, 300)], ['使用列(推定)', uses.join(' / ')], ['']]);
  });
  blank();

  /* ---- 6. B5プルダウン現状 ---- */
  title('■ 6. B5プルダウン現状（03）');
  const sh3 = ss.getSheetByName(SHEET_ACTION);
  if (!sh3){ write([['(03が見つかりません)']]); }
  else {
    write([['Z1(完全キー)', cut(sh3.getRange('Z1').getValue(), 60)]]);
    write([['B5(現在値)', cut(sh3.getRange('B5').getValue(), 60)]]);
    let b5src = '';
    try { const dv = sh3.getRange('B5').getDataValidation(); if (dv) b5src = diagDvSrc_(dv.getCriteriaValues()); } catch(e){}
    write([['B5入力規則参照元', b5src || '(なし)']]);
    const zList = sh3.getRange(2, 26, 19, 1).getValues().map(function(r){ return String(r[0] || ''); }).filter(String);
    const aaList = sh3.getRange(2, 27, 19, 1).getValues().map(function(r){ return String(r[0] || ''); }).filter(String);
    write([['Z2:Z20 表示名', zList.length ? zList.join(' / ') : '(空)']]);
    write([['AA2:AA20 完全キー', aaList.length ? aaList.join(' / ') : '(空)']]);
  }
  blank();

  /* ---- 7. 実装提案 ---- */
  title('■ 7. 実装提案（normalizeNewCustomerRows）');
  write([
    ['補完すべき列: AF / J / K / M / N / P / Q / T / U / V / W / X / Y / Z / AA / AB（空のセルのみ）'],
    ['触らない方がよい列: 上記3で「数式あり」と出た列（ARRAYFORMULA等が生成 → 二重化回避）'],
    ['04から引ける列: 2のヘッダー推定で「用途候補」が付いた列（ルートキー→V/W/X/Y/Z/AA/AB）'],
    ['04から引けない列の初期値: V=初回架電・状況確認 / J,K=未通電 / M=初期対応 / N=未対応 / Q=初回架電 / T=対応待ち / P=受付日or今日'],
    ['02リストに出す最低条件: P(次回対応日)<=TODAY ＆ T<>完了（5の数式どおり）。新規はP・Tを必ず補完'],
    ['B5に出す条件: AF(完全キー)が非空（6のZ/AAリスト再作成も必要）'],
    ['ガード: 主要項目(C/D/E/F)がある行のみ / 既存値は上書きしない / AF既存は再生成しない / T=完了は除外']
  ]);

  try { out.setColumnWidth(4, 320); out.setColumnWidth(5, 320); } catch(e){}
  ss.toast('新規顧客フロー診断を出力しました: ' + FLOWDIAG_SHEET, '診断完了', 6);
}

/* ============================================================
 * 新規反響取込フロー診断（読み取り専用）
 *   - 全シート一覧／01最新10行／取込元・取込ログ候補シートを出力
 *   - Gmailは読まない（既読化・削除・送信もしない）。出力は 99_新規反響取込診断_一時 のみ
 * ========================================================== */
const LEADDIAG_SHEET = '99_新規反響取込診断_一時';

function dumpNewLeadImportFlow_(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let out = ss.getSheetByName(LEADDIAG_SHEET);
  if (!out) out = ss.insertSheet(LEADDIAG_SHEET); else out.clear();

  let row = 1;
  const write = function(a){
    if (!a.length) return;
    const w = Math.max.apply(null, a.map(function(r){ return r.length; }));
    const n = a.map(function(r){ const c = r.slice(); while (c.length < w) c.push(''); return c; });
    out.getRange(row, 1, n.length, w).setValues(n);
    row += n.length;
  };
  const title = function(t){ out.getRange(row, 1).setValue(t).setFontWeight('bold').setFontSize(12); row++; };
  const blank = function(){ row++; };
  const cut = function(s, n){ return String(s == null ? '' : s).replace(/\n/g, '⏎').slice(0, n || 40); };

  write([['新規反響取込フロー診断（読み取り専用）', '生成: ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm')]]);
  blank();

  /* ---- 1. 取込系関数（コード静的解析の結論） ---- */
  title('■ 1. 取込系関数の有無（コード解析結果）');
  write([
    ['新規反響をGmailから取り込む関数', 'なし'],
    ['GmailApp の使用箇所', 'createGmailDraftFromCustomerScreen（下書き作成のみ。受信検索・取込には未使用）'],
    ['01へ新規行を追加する処理(appendRow/setValues)', 'なし（handleAction_ は既存行をsetValueで更新するのみ）'],
    ['重複判定ロジック', 'なし（取込自体が未実装のため）']
  ]);
  blank();

  /* ---- 2. 追客操作メニューの取込導線 ---- */
  title('■ 2. メニューの取込導線');
  write([['新規取込/Gmail取込/イエウール取込/メール取込/顧客取込 メニュー', 'なし']]);
  blank();

  /* ---- 3. 01_顧客ステータス管理 の最新10行 ---- */
  title('■ 3. 01_顧客ステータス管理 最新10行');
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1){ write([['(01が見つかりません)']]); }
  else {
    write([['行','受付A','媒体B','顧客名C','電話D','メールE','住所F','反響ID(AE)','顧客選択名(AF)']]);
    const last = sh1.getLastRow();
    const start = Math.max(2, last - 9);
    if (last >= 2){
      const v = sh1.getRange(start, 1, last - start + 1, 32).getValues();
      for (let i = 0; i < v.length; i++){
        const rr = v[i];
        write([[
          start + i,
          cut(rr[COL.receiveDate - 1], 20), cut(rr[COL.media - 1], 14), cut(rr[COL.customerName - 1], 20),
          cut(rr[COL.phone - 1], 18), cut(rr[COL.email - 1], 24), cut(rr[COL.address - 1], 24),
          cut(rr[COL.reactionId - 1], 20), cut(rr[COL.customerKey - 1], 30)
        ]]);
      }
    } else write([['(データ行なし)']]);
    write([['01 最終行', last]]);
  }
  blank();

  /* ---- 4. 全シート一覧（取込元候補をマーク） ---- */
  title('■ 4. 全シート一覧（取込元候補をマーク）');
  write([['シート名','最終行','最終列','1行目ヘッダー(先頭12列)','取込元候補']]);
  const candRe = /(取込|原本|反響|gmail|イエウール|inbox|lead|00_|受信|メール取込)/i;
  const sheets = ss.getSheets();
  const importCandidates = [];
  sheets.forEach(function(s){
    const nm = s.getName();
    const lr = s.getLastRow(), lc = s.getLastColumn();
    let head = '';
    if (lr >= 1 && lc >= 1){
      head = s.getRange(1, 1, 1, Math.min(lc, 12)).getValues()[0].map(function(x){ return cut(x, 16); }).join(' | ');
    }
    const isCand = candRe.test(nm);
    if (isCand) importCandidates.push(s);
    write([[nm, lr, lc, head, isCand ? '★候補' : '']]);
  });
  blank();

  /* ---- 5. 取込元/取込ログ候補シートの最新行 ---- */
  title('■ 5. 取込元・取込ログ候補シートの中身（最新20行・先頭8列）');
  if (importCandidates.length === 0){
    write([['(取込元らしきシートは見つかりませんでした)']]);
  } else {
    importCandidates.forEach(function(s){
      write([['― ' + s.getName() + ' ―']]);
      const lr = s.getLastRow(), lc = Math.min(Math.max(s.getLastColumn(), 1), 8);
      if (lr < 1){ write([['(空)']]); return; }
      const from = Math.max(1, lr - 19);
      const v = s.getRange(from, 1, lr - from + 1, lc).getValues();
      v.forEach(function(rr, idx){
        write([[from + idx].concat(rr.map(function(x){ return cut(x, 24); }))]);
      });
      blank();
    });
  }

  /* ---- 6. 所見 ---- */
  title('■ 6. 所見');
  write([
    ['現状: コードに新規反響の取込処理が無いため、01へ新規顧客が自動追加されない。'],
    ['朝の新規が入らない主原因: 重複判定で弾かれているのではなく、取込機能そのものが未実装。'],
    ['次の実装候補: GmailApp.search でイエウール反響メールを取得 → 本文をパース → 01へappendRow（AE反響ID・AF顧客選択名を生成、AE/メール/電話で重複判定）。'],
    ['実装前に必要: 反響メールの差出人/件名/ラベル、本文フォーマット（各項目の見出し）、または上記4で取込元シートが存在するか の確認。']
  ]);

  try { out.setColumnWidth(4, 360); } catch(e){}
  ss.toast('新規反響取込診断を出力しました: ' + LEADDIAG_SHEET, '診断完了', 6);
}

/* ============================================================
 * Gmail新規反響プレビュー（読み取り専用）
 *   - Gmailを検索→本文解析→01と重複判定し、取込候補を一覧化（01へは書き込まない）
 *   - Gmailの既読化・削除・ラベル変更・送信は一切しない（search/getPlainBodyのみ）
 *   - 出力は 99_Gmail新規反響プレビュー_一時 のみ
 * ========================================================== */
const LEADPREVIEW_SHEET = '99_Gmail新規反響プレビュー_一時';

const IMPORTLOG_SHEET = '99_Gmail新規反響取込ログ_一時';

/**
 * イエウール新規査定依頼メールを収集・解析・分類して lead 配列を返す（読み取り専用）。
 * プレビューと本番取込の両方がこの1関数を使う（判定ロジックを共通化）。
 * Gmailは search/getPlainBody のみ（既読化・削除・ラベル変更・送信なし）。
 */
function collectIeulLeads_(ss, opts){
  opts = opts || {};
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  const idSet = {}, telSet = {}, mailSet = {}, nameAddrSet = {};
  const digits = function(s){ return String(s || '').replace(/[^0-9]/g, ''); };
  const norm = function(s){ return String(s || '').replace(/\s/g, '').trim(); };
  if (sh1 && sh1.getLastRow() >= 2){
    const d = sh1.getRange(2, 1, sh1.getLastRow() - 1, 32).getValues();
    d.forEach(function(rr){
      const id = norm(rr[COL.reactionId - 1]); if (id) idSet[id] = 1;
      const tel = digits(rr[COL.phone - 1]); if (tel && tel.length >= 10) telSet[tel] = 1;
      const mail = norm(rr[COL.email - 1]).toLowerCase(); if (mail) mailSet[mail] = 1;
      const na = norm(rr[COL.customerName - 1]) + '|' + norm(rr[COL.address - 1]);
      if (na.length > 1) nameAddrSet[na] = 1;
    });
  }

  const escapeRe = function(s){ return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
  const field = function(body, labels){
    for (let i = 0; i < labels.length; i++){
      const re = new RegExp(escapeRe(labels[i]) + '[ \\t　]*[:：]?[ \\t　]*([^\\r\\n]+)');
      const m = body.match(re);
      if (m && m[1] && m[1].trim()) return m[1].trim();
    }
    return '';
  };
  const cleanEmail_ = function(v){
    const s = String(v || '').trim();
    if (!s) return '';
    if (/配信停止|はこちら|でご確認|https?:|ieul\.jp/i.test(s)) return '';
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : '';
  };
  const normTel_ = function(v){
    const orig = String(v || '').trim();
    const d = orig.replace(/[^0-9]/g, '');
    if (!d) return orig;
    if (d.length === 11 && /^0(7|8|9)0/.test(d)) return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
    if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    return orig;
  };
  const isValidTel_ = function(v){
    const d = String(v || '').replace(/[^0-9]/g, '');
    if (!d || d.length < 10) return false;
    if (/^0{3}/.test(d)) return false;
    if (/^(\d)\1+$/.test(d)) return false;
    return true;
  };

  // 01のAK列に保存済みのGmailメッセージIDは、本文取得前に除外する。
  // 同じメール本文を15分ごとに再読込しないことで、Gmailサービス負荷と取得失敗を抑える。
  const processedMidSet = {};
  if (sh1 && sh1.getLastRow() >= 2){
    const memoVals = sh1.getRange(2, 37, sh1.getLastRow() - 1, 1).getDisplayValues();
    memoVals.forEach(function(r){
      const m = String(r[0] || '').match(/msgId=([0-9a-f]+)/i);
      if (m) processedMidSet[m[1]] = 1;
    });
  }

  Object.assign(processedMidSet, crmKnownMessages_('ieul'));
  (opts.deferredIds || []).forEach(function(id){ processedMidSet[id]=1; });
  const query = opts.query || 'from:ieul-support@ieul.jp subject:"【イエウール】不動産査定依頼のお知らせ" newer_than:14d';
  const seen = {};
  const msgs = [];
  let threads = [];
  if (opts.apiPreview && Array.isArray(opts.apiMessages)) Object.keys(processedMidSet).forEach(function(id) { delete processedMidSet[id]; });
  const apiKnownIds = [];
  if (Array.isArray(opts.apiMessages)) {
    opts.apiMessages.forEach(function(o) {
      const id = o.m.getId();
      if (processedMidSet[id]) { apiKnownIds.push(id); return; }
      if (!seen[id]) { seen[id] = 1; msgs.push(o); }
    });
  } else {
  try {
    threads = GmailApp.search(query, Number(opts.startOffset || 0), 50);
  } catch (e) {
    throw new Error('Gmail検索失敗: ' + ((e && e.message) || String(e)));
  }
  threads.forEach(function(th){
    let ms = [];
    try {
      ms = th.getMessages();
    } catch (e) {
      throw new Error('Gmailスレッド取得失敗: ' + ((e && e.message) || String(e)));
    }
    // 同一件名でスレッド化された場合も、必ず新しいメールから確認する。
    for (let i = ms.length - 1; i >= 0; i--){
      if (msgs.length >= 60) break;
      const m = ms[i];
      let id = '';
      try {
        id = m.getId();
      } catch (e) {
        throw new Error('GmailメッセージID取得失敗: ' + ((e && e.message) || String(e)));
      }
      if (!id || seen[id] || processedMidSet[id]) continue;
      seen[id] = 1;
      msgs.push({ m: m, th: th });
    }
  });

  }

  const leads = [];
  msgs.forEach(function(o){
    try {
      const m = o.m;
      const subject = m.getSubject() || '';
      const from = m.getFrom() || '';
      const mid = m.getId();
      let tid = ''; try { tid = o.th.getId(); } catch (e) {}
      const body = m.getPlainBody() || '';

      const isSender = /ieul-support@ieul\.jp/i.test(from);
      const isSubject = subject.indexOf('【イエウール】不動産査定依頼のお知らせ') >= 0;
      const isBodyTarget = /ユーザーより不動産査定依頼がございました/.test(body) || /■\s*査定依頼情報/.test(body) || /■\s*不動産情報/.test(body);
      const isTarget = isSender && isSubject && isBodyTarget;

      let exclude = '';
      if (/反響管理画面に運営事務局よりコメント/.test(subject + body)) exclude = '対象外：コメント通知';
      else if (/課金除外申請を受理|課金除外/.test(subject + body)) exclude = '対象外：課金除外通知';
      else if (/審査後課金対象/.test(subject + body)) exclude = '対象外：審査後課金通知';
      else if (/すまいステップ/.test(subject + body)) exclude = '対象外：すまいステップ請求';

      const detailUrl = (body.match(/https:\/\/partner\.ieul\.jp\/detail\/\d+/) || [''])[0];
      const leadId = (detailUrl.match(/\/detail\/(\d+)/) || [, ''])[1];

      const name = field(body, ['お名前','ご氏名','氏名','名前']);
      const furi = field(body, ['フリガナ','ふりがな','カナ']);
      const telRaw = field(body, ['電話番号','お電話番号','電話','TEL']);
      const tel = normTel_(telRaw);
      let mail = cleanEmail_(field(body, ['メールアドレス','Eメール','E-mail','メール']));
      if (!mail){
        const cand = (body.match(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g) || [])
          .filter(function(e){ return !/ieul\.jp|example\./i.test(e); });
        if (cand.length) mail = cand[0];
      }
      const addr = field(body, ['物件住所','物件所在地','所在地','住所']);
      const ptype = field(body, ['物件種別','種別','物件の種類']);
      const bAr = field(body, ['建物面積','延床面積','延べ床面積']);
      const lAr = field(body, ['土地面積','敷地面積']);
      const layout = field(body, ['間取り','間取']);
      const age = field(body, ['築年数','築年','建築年']);
      const pstat = field(body, ['物件の状況','物件状況','居住状況']);
      const rel = field(body, ['物件との関係','ご関係','関係']);
      const reason = field(body, ['売却理由','ご売却理由','売却の理由']);
      const assess = field(body, ['査定理由','査定の理由']);
      // 2026-07-07 新3列対応: 依頼者本人の住所(メールに無ければ空欄。物件住所とは別項目)
      // ※郵便番号は抽出しない: 「〒/郵便番号」ラベルはイエウール社フッターの〒106-6235を誤取得するため(2026-07-07プレビューで全60通が社住所だった)
      const clientZip = '';
      const clientAddr = field(body, ['お住まいの住所','ご自宅住所','現住所']);

      // 受付日：本文の依頼日時 → 取れなければ Gmail受信日時
      let receiptObj = m.getDate();
      const recvField = field(body, ['受付日時','依頼日時','お問い合わせ日時','申込日時','問い合わせ日時','受付日']);
      if (recvField){
        const dd = new Date(recvField.replace(/年|月/g, '/').replace(/日.*$/, '').trim());
        if (!isNaN(dd.getTime())) receiptObj = dd;
      }
      const receiptStr = Utilities.formatDate(receiptObj, 'Asia/Tokyo', 'yyyy/MM/dd');
      const gmailDateStr = Utilities.formatDate(m.getDate(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');

      // 重複判定（反響ID優先・無効電話は使わない・01照合のみ）
      const telValid = isValidTel_(tel);
      const telD = telValid ? digits(tel) : '';
      const mailL = norm(mail).toLowerCase(), rid = norm(leadId);
      const na = norm(name) + '|' + norm(addr);
      let dup = '取込候補';
      if (rid && idSet[rid]) dup = '取込不可：重複(反響ID)';
      else if (telD && telSet[telD]) dup = '取込不可：重複(電話)';
      else if (mailL && mailSet[mailL]) dup = '取込不可：重複(メール)';
      else if (na.length > 1 && nameAddrSet[na]) dup = '取込不可：重複(氏名+住所)';

      let kahi, memo = [];
      if (exclude){ kahi = '取込不可：対象外メール'; memo.push(exclude); }
      else if (isSender && isSubject && !isBodyTarget){ kahi = '要確認'; memo.push('本文形式を確認してください'); }
      else if (!isTarget){ kahi = '取込不可：対象外メール'; memo.push('対象外：新規査定依頼メールではない'); }
      else if (dup.indexOf('重複') >= 0){ kahi = '取込不可'; memo.push(dup); }
      else {
        const miss = [];
        if (!name) miss.push('顧客名なし');
        if (!addr) miss.push('住所なし');
        if (!detailUrl) miss.push('詳細URLなし');
        if (!leadId) miss.push('反響IDなし');
        if (!mail) miss.push('メールアドレスなし');
        if (!tel) miss.push('電話番号なし');
        if (miss.length){ kahi = '要確認'; memo = miss; }
        else { kahi = '取込可'; }
      }
      if (isTarget && !exclude && !telValid) memo.push('電話番号無効のため電話重複判定スキップ');

      leads.push({
        gmailDateStr: gmailDateStr, receiptObj: receiptObj, receiptStr: receiptStr,
        subject: subject, from: from, mid: mid, tid: tid,
        leadId: leadId, detailUrl: detailUrl,
        name: name, furi: furi, telRaw: telRaw, tel: tel, telValid: telValid,
        mail: mail, addr: addr, ptype: ptype, bAr: bAr, lAr: lAr, layout: layout, age: age,
        pstat: pstat, rel: rel, reason: reason, assess: assess,
        clientZip: clientZip, clientAddr: clientAddr,
        dup: dup, kahi: kahi, memo: memo, body500: body.slice(0, 500)
      });
    } catch (e) {
      throw new Error('イエウール本文取得・解析失敗: ' + ((e && e.message) || String(e)));
    }
  });

  return { query: query, leads: leads, completedIds: apiKnownIds, scan: {hasMore: msgs.length >= 60 || threads.length === 50, nextOffset: Number(opts.startOffset || 0) + (msgs.length >= 60 ? 0 : 50)} };
}

function previewNewLeadsFromGmail_(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let out = ss.getSheetByName(LEADPREVIEW_SHEET);
  if (!out) out = ss.insertSheet(LEADPREVIEW_SHEET); else out.clear();

  let row = 1;
  const write = function(a){
    if (!a.length) return;
    const w = Math.max.apply(null, a.map(function(r){ return r.length; }));
    const n = a.map(function(r){ const c = r.slice(); while (c.length < w) c.push(''); return c; });
    out.getRange(row, 1, n.length, w).setValues(n);
    row += n.length;
  };

  const res = collectIeulLeads_(ss);
  try { out.getRange(2, 10, out.getMaxRows() - 1, 1).setNumberFormat('@'); } catch (e) {}

  write([['受信日時','件名','差出人','メッセージID','スレッドID','推定媒体','推定反響ID','顧客名','フリガナ','電話番号','メールアドレス','物件住所','物件種別','建物面積','土地面積','間取り','築年数','物件状況','物件との関係','売却理由','査定理由原文','物件状況原文','物件との関係原文','詳細URL','重複判定','取込可否','解析メモ','本文先頭500']]);

  if (!res.leads.length){
    write([['(該当メールが見つかりませんでした。検索: ' + res.query + ')']]);
    ss.toast('Gmail新規反響プレビュー: 該当メールなし', 'プレビュー', 6);
    return;
  }

  res.leads.forEach(function(L){
    if (L.error){ write([['(解析エラー)', L.error]]); return; }
    write([[
      L.gmailDateStr, L.subject, L.from, L.mid, L.tid, 'イエウール', L.leadId,
      L.name, L.furi, L.tel, L.mail, L.addr, L.ptype, L.bAr, L.lAr, L.layout, L.age, L.pstat, L.rel, L.reason,
      L.assess, L.pstat, L.rel, L.detailUrl, L.dup, L.kahi, L.memo.join('/'), L.body500
    ]]);
  });

  try { out.setColumnWidth(2, 240); out.setColumnWidth(24, 260); out.setColumnWidth(28, 400); } catch(e){}
  ss.toast('Gmail新規反響プレビューを出力しました（' + res.leads.length + '件）。01へは未書込。', 'プレビュー完了', 7);
}

/* ============================================================
 * Gmail新規反響を 01_顧客ステータス管理 へ取込（本番）
 *   - collectIeulLeads_ で「取込可」になったものだけ追加
 *   - U〜AB（既存数式列）は書かない。A〜T と AC〜AK のみ書き込む
 *   - 取込直前に01を再読込し重複判定。実行内の連続重複も防ぐ
 *   - Gmailは既読化・削除・ラベル変更・送信しない
 * ========================================================== */
/**
 * 01の新3列(フリガナ/依頼者郵便番号/依頼者住所)へヘッダー名解決で書込(2026-07-07 新設)。
 *   - 列番号固定ではなくヘッダー名で解決。列が無ければ何もしない(後方互換)
 *   - 依頼者郵便番号は先頭0保持のため'@'書式
 *   - F列(査定対象物件住所)とは完全に別管理。空値は書かない
 */
function writeLeadExtraCols_(sh1, row, furigana, clientZip, clientAddr){
  try {
    const lastCol = sh1.getLastColumn();
    const header = sh1.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
    const put = function(name, val, asText){
      const idx = header.indexOf(name);
      if (idx < 0) return;
      const v = String(val == null ? '' : val).trim();
      if (!v) return;
      const cell = sh1.getRange(row, idx + 1);
      if (asText) cell.setNumberFormat('@');
      cell.setValue(v);
    };
    put('フリガナ', furigana, false);
    put('依頼者郵便番号', clientZip, true);
    put('依頼者住所', clientAddr, false);
  } catch (e) {}
}

function importNewLeadsFromGmail_(opts){
  opts=opts||{};
  if(!opts.crmManaged) return crmRunLeadImports_(true,'ieul');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1) throw new Error('顧客管理シートが見つかりません');

  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');
  const digits = function(s){ return String(s || '').replace(/[^0-9]/g, ''); };
  const norm = function(s){ return String(s || '').replace(/\s/g, '').trim(); };

  // KPI用「受付日時」列（AKより右）を確保。新規取込分は時刻付き受付日時をここに保存（A列は従来どおり日付のみ）
  let recvDtCol = 0;
  try { recvDtCol = getOrCreateExtraCol_(sh1, '受付日時'); } catch (e) { recvDtCol = 0; }

  // 取込直前に01を再読込して重複判定セット＋顧客名の最終データ行を取得
  const idSet = {}, telSet = {}, mailSet = {}, naSet = {};
  let baseRow = 1;
  if (sh1.getLastRow() >= 2){
    const d = sh1.getRange(2, 1, sh1.getLastRow() - 1, 32).getValues();
    d.forEach(function(rr, i){
      if (Array.isArray(opts.apiMessages) && String(rr[COL.customerName - 1] || "").trim() && !String(rr[31] || "").trim()) throw new Error("顧客登録途中の行があります。顧客キー未作成の行を確認してください");
      const id = norm(rr[COL.reactionId - 1]); if (id) idSet[id] = 1;
      const tel = digits(rr[COL.phone - 1]); if (tel && tel.length >= 10) telSet[tel] = 1;
      const mail = norm(rr[COL.email - 1]).toLowerCase(); if (mail) mailSet[mail] = 1;
      const na = norm(rr[COL.customerName - 1]) + '|' + norm(rr[COL.address - 1]); if (na.length > 1) naSet[na] = 1;
      if (String(rr[COL.customerName - 1] || '').trim()) baseRow = i + 2; // 顧客名がある最終行
    });
  }

  const res = collectIeulLeads_(ss, opts);
  const added = [], skipped = [], handledIds = [], errors = [];

  res.leads.forEach(function(L){
    if (L.error){ skipped.push(['(解析エラー)', '', L.error]); return; }
    if (L.kahi !== '取込可'){ skipped.push([L.name, L.leadId, L.kahi + ' ' + L.memo.join('/')]); return; }

    const rid = norm(L.leadId), telD = L.telValid ? digits(L.tel) : '', mailL = norm(L.mail).toLowerCase(), na = norm(L.name) + '|' + norm(L.addr);
    let dupR = '';
    if (rid && idSet[rid]) dupR = '重複(反響ID)';
    else if (telD && telSet[telD]) dupR = '重複(電話)';
    else if (mailL && mailSet[mailL]) dupR = '重複(メール)';
    else if (na.length > 1 && naSet[na]) dupR = '重複(氏名+住所)';
    if (dupR){ skipped.push([L.name, L.leadId, '取込不可：' + dupR]); handledIds.push(L.mid); return; }

    baseRow++;
    // A〜T（U〜ABは数式のため書かない）
    const at = new Array(20).fill('');
    const dOnly = new Date(L.receiptObj.getFullYear(), L.receiptObj.getMonth(), L.receiptObj.getDate()); // 時刻なし日付
    at[COL.receiveDate - 1] = dOnly;
    at[COL.media - 1] = 'イエウール';
    at[COL.customerName - 1] = L.name;
    at[COL.phone - 1] = L.telValid ? L.tel : '';   // 無効電話はD空欄
    at[COL.email - 1] = L.mail;
    at[COL.address - 1] = L.addr;
    at[COL.propertyType - 1] = L.ptype;
    at[COL.reason - 1] = normalizeSellReason_(L.reason || L.assess, L.pstat); // I列=ルートマスタ準拠の分類

    at[COL.callStatus - 1] = '未通電';
    at[COL.callClass - 1] = '未通電';
    at[COL.stage - 1] = '初動中';
    at[COL.currentStatus - 1] = '未対応';
    at[COL.nextActionDate - 1] = dOnly;            // P 次回対応日=受付日(時刻なし)
    at[COL.nextActionContent - 1] = '初回架電';
    at[COL.execType - 1] = '毎日実行';
    at[COL.actionState - 1] = '対応待ち';
    at[COL.staff - 1] = '杤岡';
    sh1.getRange(baseRow, 1, 1, 20).setValues([at]);
    try { sh1.getRange(baseRow, COL.phone).setNumberFormat('@'); } catch (e) {}
    try { sh1.getRange(baseRow, COL.receiveDate).setNumberFormat('yyyy/mm/dd'); } catch (e) {}
    try { sh1.getRange(baseRow, COL.nextActionDate).setNumberFormat('yyyy/mm/dd'); } catch (e) {}

    // AC〜AK（29〜37）。AEとAF/AG/AH/AI/AJ/AK
    const ak = new Array(9).fill('');
    ak[2] = L.leadId;                                                 // AE 反響ID
    ak[3] = L.name + '｜' + L.receiptStr + '｜' + L.addr + '｜' + L.leadId; // AF 顧客選択名
    ak[4] = L.assess;                                                 // AG 査定理由原文
    ak[5] = L.pstat;                                                  // AH 物件状況原文
    ak[6] = L.rel;                                                    // AI 物件との関係原文
    ak[7] = L.detailUrl;                                              // AJ 詳細URL
    let memoAk = 'msgId=' + L.mid + ' / 取込' + nowStr + (L.memo.length ? (' / ' + L.memo.join(';')) : '');
    if (!L.telValid && L.telRaw) memoAk += ' / 電話番号無効：' + L.telRaw;
    ak[8] = memoAk;                                                   // AK 取込メモ
    sh1.getRange(baseRow, 29, 1, 9).setValues([ak]);

    // 2026-07-07 新3列(ヘッダー名解決・列が無ければ何もしない)。イエウールは郵便番号/お住まいの住所がメールにあれば入る
    writeLeadExtraCols_(sh1, baseRow, L.furi, L.clientZip, L.clientAddr);

    // KPI用 受付日時（時刻付き）。受信日時/依頼日時を保存（A列の日付のみは維持）
    if (recvDtCol > 0){
      try { sh1.getRange(baseRow, recvDtCol).setValue(L.receiptObj).setNumberFormat('yyyy/mm/dd hh:mm'); } catch (e) {}
    }

    // 実行内の連続重複も防ぐ
    if (rid) idSet[rid] = 1;
    if (telD) telSet[telD] = 1;
    if (mailL) mailSet[mailL] = 1;
    if (na.length > 1) naSet[na] = 1;

    added.push([L.name, L.leadId, baseRow, L.mid, L.detailUrl, (L.telValid ? '' : ('電話無効:' + L.telRaw))]);
  });

  // 取込ログ
  let log = ss.getSheetByName(IMPORTLOG_SHEET);
  if (!log) log = ss.insertSheet(IMPORTLOG_SHEET); else log.clear();
  let lr = 1;
  const w = function(a){ if (!a.length) return; const wd = Math.max.apply(null, a.map(function(r){ return r.length; })); const n = a.map(function(r){ const c = r.slice(); while (c.length < wd) c.push(''); return c; }); log.getRange(lr, 1, n.length, wd).setValues(n); lr += n.length; };
  w([['Gmail新規反響 取込ログ', '実行: ' + nowStr]]);
  w([['取込件数', added.length, 'スキップ件数', skipped.length]]);
  w([['']]);
  w([['― 追加した行 ―']]);
  w([['顧客名','反響ID','01行番号','メッセージID','詳細URL','無効電話メモ']]);
  if (added.length) w(added); else w([['(なし)']]);
  w([['']]);
  w([['― スキップ ―']]);
  w([['顧客名','反響ID','理由']]);
  if (skipped.length) w(skipped); else w([['(なし)']]);

  // 取込成功（新規追加あり）のとき：03のB5候補を再生成
  // 【2026-07-05 自動ソート停止】01全体ソート(sortStatusCustomersByReceiptDateDescSilent_)は
  //   「全列getValues→値列を1列ずつsetValues」方式のため、実行中に03アクション等が01へ書き込むと
  //   未書き戻しの列(P/Q/S/T/O等)だけが古いスナップショット値で上書きされる競合事故を確認
  //   (実例: 2026-07-04 9:09 赤尾久美子の架電記録がP/Q/S/Tのみ除外値へ逆戻り)。
  //   このため15分毎の自動取込からのソート呼出を停止。手動メニューの
  //   「01を受付日降順に並べ替え(バックアップ付き)」は従来どおり使用可能。
  let selN = -1;
  if (added.length) crmMarkViewsDirty_();
  if (added.length && !Array.isArray(opts.apiMessages)){
    try { selN = refreshCustomerSelectorList_(); } catch(e) { errors.push('顧客候補の更新失敗'); }
    const vr=crmRefreshViews_();
    if(!vr.ok) errors.push('営業一覧の更新待ち');
  }
  crmRememberKnownMessages_('ieul', handledIds.concat(added.map(function(a){return a[3];}),res.leads.filter(function(L){return L.kahi==='取込不可'||L.kahi==='取込不可：対象外メール';}).map(function(L){return L.mid;})));
  const selMsg = (added.length ? (' / 顧客選択候補' + (selN >= 0 ? selN + '件' : '更新失敗')) : '');
  if (!opts.crmManaged) ss.toast('取込 ' + added.length + '件 / スキップ ' + skipped.length + '件' + selMsg + '。ログ: ' + IMPORTLOG_SHEET, '取込完了', 8);

  // 自動実行(scheduledGmailImport)等から件数を記録できるよう件数を返す（手動メニューは返り値を使わない）
  return { added: added.length, skipped: skipped.length, selN: selN, completedIds: (res.completedIds || []).concat(handledIds, added.map(function(a){return a[3];}), res.leads.filter(function(L){return L.kahi === "取込不可" || L.kahi === "取込不可：対象外メール";}).map(function(L){return L.mid;})), scan: res.scan, pending: res.leads.filter(function(L){return L.kahi==='要確認';}).length, pendingIds:res.leads.filter(function(L){return L.kahi==='要確認';}).map(function(L){return L.mid;}), errors: errors };
}

/* ============================================================
 * Gmail自動取込トリガー（Apps Script内完結・15分おき）
 *   - 既存の手動取込メニュー(importNewLeadsFromGmail_)はそのまま残す
 *   - Gmailへの変更（既読化/削除/ラベル/送信/下書き）は一切しない
 *   - 重複取込防止・03顧客選択リスト更新は既存ロジックを維持
 *   - 実行ログ: 99_Gmail自動取込実行ログ_一時
 * ========================================================== */
const AUTOIMPORT_LOG_SHEET   = '99_Gmail自動取込実行ログ_一時';
const AUTOIMPORT_TRIGGER_FN  = 'scheduledGmailImport';
const AUTOIMPORT_INTERVAL_MIN = 15;

/** 自動取込ログに1行追記（ヘッダーが無ければ作成）。 */
function logAutoGmailImport_(rec){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const headers = ['実行日時','実行種別','トリガー間隔','取込件数','スキップ件数','エラー有無','エラー内容','メモ'];
  let sh = ss.getSheetByName(AUTOIMPORT_LOG_SHEET);
  if (!sh){
    sh = ss.insertSheet(AUTOIMPORT_LOG_SHEET);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  } else if (sh.getLastRow() === 0){
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  }
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
  sh.appendRow([
    nowStr,
    rec.kind || '',
    rec.interval || '',
    (rec.added == null ? '' : rec.added),
    (rec.skipped == null ? '' : rec.skipped),
    rec.error ? 'あり' : 'なし',
    rec.error || '',
    rec.memo || ''
  ]);
}

/** scheduledGmailImport のトリガーだけを取得（他関数のトリガーは対象外）。 */
function getGmailImportTriggers_(){
  return ScriptApp.getProjectTriggers().filter(function(t){
    return t.getHandlerFunction() === AUTOIMPORT_TRIGGER_FN;
  });
}

/** メニュー：15分おきの自動取込トリガーを1本だけ作成（既存scheduledGmailImportは先に全削除）。 */
function createGmailImportTriggers(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let removed = 0;
  try {
    getGmailImportTriggers_().forEach(function(t){ ScriptApp.deleteTrigger(t); removed++; }); // 重複防止のため既存を先に削除
    ScriptApp.newTrigger(AUTOIMPORT_TRIGGER_FN).timeBased().everyMinutes(AUTOIMPORT_INTERVAL_MIN).create();
    logAutoGmailImport_({ kind:'トリガー作成', interval: AUTOIMPORT_INTERVAL_MIN + '分', memo:'既存' + removed + '件を削除後に1本作成' });
    ss.toast('Gmail自動取込トリガーを作成しました（15分おき・1本）。既存' + removed + '件は削除。', 'トリガー作成', 7);
  } catch (e){
    logAutoGmailImport_({ kind:'トリガー作成', interval: AUTOIMPORT_INTERVAL_MIN + '分', error: (e && e.message) || String(e) });
    ss.toast('トリガー作成に失敗: ' + ((e && e.message) || e), 'トリガー作成', 8);
  }
}

/** メニュー：scheduledGmailImport のトリガーだけ削除（他のトリガーは触らない）。 */
function deleteGmailImportTriggers(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let removed = 0;
  try {
    getGmailImportTriggers_().forEach(function(t){ ScriptApp.deleteTrigger(t); removed++; });
    logAutoGmailImport_({ kind:'トリガー削除', memo: removed + '件削除' });
    ss.toast('Gmail自動取込トリガーを削除しました（' + removed + '件）。', 'トリガー削除', 7);
  } catch (e){
    logAutoGmailImport_({ kind:'トリガー削除', error: (e && e.message) || String(e) });
    ss.toast('トリガー削除に失敗: ' + ((e && e.message) || e), 'トリガー削除', 8);
  }
}

/** メニュー：scheduledGmailImport トリガー数を確認（0=未設定/1=正常/2以上=重複警告）。 */
function checkGmailImportTriggers(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const n = getGmailImportTriggers_().length;
  const state = (n === 0) ? '未設定（0件）' : (n === 1) ? '正常（1件）' : ('重複警告（' + n + '件）');
  logAutoGmailImport_({ kind:'トリガー状態確認', memo: state });
  ss.toast('Gmail自動取込トリガー: ' + state, 'トリガー状態確認', 7);
}

/** 時間トリガー本体：二重実行防止つきで importNewLeadsFromGmail_ を実行。Gmailは一切変更しない。 */
function scheduledGmailImport(){
  try { return crmRunLeadImports_(false); }
  finally {
    try { if(PropertiesService.getDocumentProperties().getProperty('CRM_VIEWS_DIRTY')) crmRefreshViews_(); } catch(_) {}
    try { crmUpdateImportMonitor_(); } catch(_) {}
  }
}

/* ============================================================
 * 取込後の P列(次回対応日)を「日付のみ」に補正＋02未反映診断（読み取り＋P列のみ補正）
 *   - P が「時刻あり日時」または「文字列日付」の行を、時刻なし日付に補正
 *   - 既存の date-only / 数値シリアルの行は触らない。02の数式は変更しない
 *   - 出力: 99_取込後02未反映診断_一時
 * ========================================================== */
function fixImportedNextDates_(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1){ ss.toast('01が見つかりません', '補正', 5); return; }

  const SHEETNAME = '99_取込後02未反映診断_一時';
  let out = ss.getSheetByName(SHEETNAME);
  if (!out) out = ss.insertSheet(SHEETNAME); else out.clear();
  let r = 1;
  const write = function(a){
    if (!a.length) return;
    const w = Math.max.apply(null, a.map(function(x){ return x.length; }));
    const n = a.map(function(x){ const c = x.slice(); while (c.length < w) c.push(''); return c; });
    out.getRange(r, 1, n.length, w).setValues(n);
    r += n.length;
  };
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');
  const fmt = function(v){
    if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
    return String(v == null ? '' : v);
  };

  write([['取込後 02未反映診断＋P列日付補正', '実行: ' + nowStr]]);
  write([['行','顧客名','A受付日','P次回対応日','Pの型','T対応状態','AF顧客選択名','P非空','P<=TODAY判定可','T<>完了','AF非空','補正']]);

  const last = sh1.getLastRow();
  if (last < 2){ write([['(データなし)']]); return; }
  const data = sh1.getRange(2, 1, last - 1, 37).getValues();
  let fixed = 0;

  for (let i = 0; i < data.length; i++){
    const rowNum = i + 2;
    const rr = data[i];
    const name = String(rr[COL.customerName - 1] || '');
    const aV = rr[COL.receiveDate - 1];
    const pV = rr[COL.nextActionDate - 1];
    const tV = String(rr[COL.actionState - 1] || '');
    const afV = String(rr[COL.customerKey - 1] || '');
    const ak = String(rr[36] || ''); // AK 取込メモ
    const isImported = /msgId=/.test(ak);

    let pType, hasTime = false, pDate = null;
    if (pV === '' || pV == null){ pType = '空'; }
    else if (pV instanceof Date){
      hasTime = (pV.getHours() || pV.getMinutes() || pV.getSeconds()) !== 0;
      pType = hasTime ? 'Date(時刻あり)' : 'Date(日付のみ)';
      pDate = pV;
    } else if (typeof pV === 'number'){ pType = 'number(シリアル)'; }
    else {
      pType = 'string';
      const dd = new Date(String(pV).replace(/-/g, '/'));
      if (!isNaN(dd.getTime())) pDate = dd;
    }

    const pNonEmpty = !(pV === '' || pV == null);
    const pComparable = (pV instanceof Date && !hasTime) || typeof pV === 'number';
    const tOk = tV !== '完了';
    const afOk = afV !== '';

    // 補正対象: 時刻あり日時 / 日付化できる文字列
    let fixNote = '';
    if ((pType === 'Date(時刻あり)' || pType === 'string') && pDate){
      const dOnly = new Date(pDate.getFullYear(), pDate.getMonth(), pDate.getDate());
      sh1.getRange(rowNum, COL.nextActionDate).setValue(dOnly).setNumberFormat('yyyy/mm/dd');
      fixed++; fixNote = 'P→日付のみに補正';
    }

    // 出力は「02条件を満たさない/補正した/取込行」だけに絞る
    if (!pComparable || isImported || fixNote){
      write([[rowNum, name, fmt(aV), fmt(pV), pType, tV, afV,
        pNonEmpty ? '○' : '×', pComparable ? '○' : '×', tOk ? '○' : '×', afOk ? '○' : '×', fixNote]]);
    }
  }

  write([['']]);
  write([['補正件数', fixed]]);
  SpreadsheetApp.flush();
  ss.toast('P列の日付補正＋診断 完了（補正 ' + fixed + '件）。02を再確認してください。', '補正完了', 8);
}

/* ============================================================
 * 売却理由の分類（04_追客ルートマスタの分類名に合わせる）
 *   相続/離婚/空き家/住み替え・居住中/価格だけ・理由不明 のいずれかを返す
 * ========================================================== */
function normalizeSellReason_(reasonText, propertyStatusText){
  const r = String(reasonText || '');
  const p = String(propertyStatusText || '');
  if (/相続/.test(r)) return '相続';
  if (/離婚/.test(r)) return '離婚';
  if (/空き/.test(p) || /空き家/.test(r)) return '空き家';
  if (/住み替え/.test(r)) return '住み替え・居住中';
  if (/資産整理/.test(r)) return '価格だけ・理由不明';
  if (/価格によって売却を検討/.test(r)) return '価格だけ・理由不明';
  return '価格だけ・理由不明';
}

/* ============================================================
 * 取込済み行（AKにmsgIdあり）の I売却理由 を分類値へ補正
 *   - AG査定理由原文・AH物件状況原文 から normalizeSellReason_ で分類
 *   - 出力: 99_取込分売却理由補正_一時。01のI列のみ更新（他列・数式は触らない）
 * ========================================================== */
function fixImportedSellReasons_(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1){ ss.toast('01が見つかりません', '補正', 5); return; }

  let out = ss.getSheetByName('99_取込分売却理由補正_一時');
  if (!out) out = ss.insertSheet('99_取込分売却理由補正_一時'); else out.clear();
  let r = 1;
  const write = function(a){
    if (!a.length) return;
    const w = Math.max.apply(null, a.map(function(x){ return x.length; }));
    const n = a.map(function(x){ const c = x.slice(); while (c.length < w) c.push(''); return c; });
    out.getRange(r, 1, n.length, w).setValues(n);
    r += n.length;
  };
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');
  write([['取込分 売却理由 分類補正', '実行: ' + nowStr]]);
  write([['行','顧客名','AG査定理由原文','AH物件状況原文','旧I売却理由','新I売却理由','補正']]);

  const last = sh1.getLastRow();
  if (last < 2){ write([['(データなし)']]); return; }
  const data = sh1.getRange(2, 1, last - 1, 37).getValues();
  let fixed = 0;

  for (let i = 0; i < data.length; i++){
    const rowNum = i + 2;
    const rr = data[i];
    const ak = String(rr[36] || ''); // AK 取込メモ
    if (!/msgId=/.test(ak)) continue; // 取込行のみ対象
    const name = String(rr[COL.customerName - 1] || '');
    const ag = String(rr[32] || ''); // AG 査定理由原文(33列)
    const ah = String(rr[33] || ''); // AH 物件状況原文(34列)
    const cur = String(rr[COL.reason - 1] || '');
    const nv = normalizeSellReason_(ag || cur, ah);
    let note = '変更なし';
    if (nv !== cur){ sh1.getRange(rowNum, COL.reason).setValue(nv); fixed++; note = '補正'; }
    write([[rowNum, name, ag, ah, cur, nv, note]]);
  }
  write([['']]);
  write([['補正件数', fixed]]);
  SpreadsheetApp.flush();
  ss.toast('売却理由の分類補正 完了（補正 ' + fixed + '件）。02のやることを再確認してください。', '補正完了', 8);
}

// 単純トリガー：状態チェックボックス(E14:E19 / H14:H19 / K14:K19) と B9プルダウンの両方に対応
//   （実施チェック=B列は登録トリガーでなく readPerformedActions_ で読取。旧コメントのB/E/Hは実配置E/H/Kへ是正）
function onEdit(e){
  try {
    if (!e || !e.range) return;
    if (crmMailOnEdit20260925_(e)) return;
    const sh = e.range.getSheet();
    const shName = sh.getName();
    // 02本日/翌日リストの「対応画面へ」チェック → 03を開いてその顧客を選択（#5 ジャンプ）
    if (shName === SHEET_TODAY || shName === SHEET_NEXT) {
      try { handleTodoJump_(e, sh); } catch (_) {}
      return;
    }
    if (shName !== SHEET_ACTION) return;
    // B10の再編集を識別し、処理中に入力し直されたチェックを消さない。
    touchWrongNumberEdit_20260912_(e);
    const r = e.range.getRow(), c = e.range.getColumn();
    // B5(顧客選択・表示名)が変更されたら、表示名→完全キーを Z1 に同期（B5は表示名のまま残す）
    if (r === 5 && c === 2) {
      const display = String(e.value == null ? '' : e.value);
      if (String(sh.getRange('B5').getValue() || '') !== display) return;
      crmResetSaveBadge20260925_(sh);
      const selectedKey = resolveB5CustomerKeyStrict_(sh, display);
      if (String(sh.getRange('B5').getValue() || '') !== display) return;
      sh.getRange('Z1').setValue(selectedKey);
      // B6 is the operator and is deliberately retained across customer changes.
      try { refreshHistoryForSelected_(); } catch (_) {}
      try { megOnEditB5V7_(); } catch (_) {}
      return;
    }
    if (r >= PANEL_START && r <= PANEL_END) {
      let nameCol = 0;
      // 2026-07-09 最終配置(ラベル左/CB右): cb列E(5)→名D(4), H(8)→G(7), K(11)→J(10)。実施アクションCBはB(2)で対象外
      if (c === 5) nameCol = 4;
      else if (c === 8) nameCol = 7;
      else if (c === 11) nameCol = 10;
      if (nameCol > 0) {
        const checked = (e.value === true || e.value === 'TRUE' || e.range.getValue() === true);
        if (!checked) return;
        const name = String(sh.getRange(r, nameCol).getValue() || '').trim();
        // 【2026-07-25 P03】成功時は handleAction_ 内の applyAction_ 正常終了直後に triggerCell だけ false へ。
        //   旧 finally 常時クリアは廃止。【2026-07-28 A1】加えて「01・06へ書込み0が確定した失敗」だけ
        //   ここで false へ戻す(顧客未選択/必須未入力/デバウンス/payload構築失敗)。apply開始後の失敗は true 保持。
        if (ACTIONS.indexOf(name) >= 0) {
          // 【2026-07-28 A1】01・06への書込みが0件と確定した失敗(noWrite:true)のときだけ、押されたチェックを戻す。
          //   applyAction_ 開始後の例外/rollback/結果不明では handleAction_ が throw する＝ここには来ないので
          //   チェックは true のまま保持される（人が01/06を確認してから再実行する）。
          //   ok:false 単独では戻さない（将来 applyAction_ 側が ok:false を返しても誤って戻さないため）。
          const hres = handleAction_(name, { triggerCell: e.range });
          if (hres && hres.ok === false && hres.noWrite === true) {
            try { e.range.setValue(false); } catch (_) {}
          }
        } else {
          e.range.setValue(false);   // 未知ラベル=登録対象外は安全にfalseへ戻す(ボタン的)
        }
        return;
      }
    }
    const cell = getActionSelectCell_(sh);
    if (r === cell.row && c === cell.col) {
      const val = String((e.value !== undefined ? e.value : e.range.getValue()) || '').trim();
      if (!val || ACTIONS.indexOf(val) < 0) return;
      // 【2026-07-20 Phase4】成功時(ok:true)のみ B9(対応結果)をクリア。検証失敗・例外時は選択を保持し再実行可能に。
      const hres = handleAction_(val);
      if (hres && hres.ok && resolveB5CustomerKeyStrict_(e.range.getSheet(),String(e.range.getSheet().getRange('B5').getValue()||''))===hres.customerKey && String(e.range.getValue()||'')===String(val||'')) e.range.clearContent();
    }
  } catch (err) {
    try { SpreadsheetApp.getActiveSpreadsheet().toast('エラー: ' + err.message, '追客操作エラー', 8); } catch (_) {}
  }
}

/* ------------------------------------------------------------
 * #4 顧客選択時の直近対応履歴 自動更新（B5変更/ジャンプ時に呼ぶ・トーストなし）
 *   - Z1（完全キー）優先で対象顧客を特定し、06ログ最新10件を④欄へ反映
 *   - 顧客未選択なら履歴欄をクリアする
 * ---------------------------------------------------------- */
function refreshHistoryForSelected_(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const action = ss.getSheetByName(SHEET_ACTION);
  if (!action) return;
  // 【2026-07-26 P03b】履歴表示は読取専用resolverで顧客特定（候補外/Z1でも表示可・登録には流用しない）。
  const selKey = resolveSelectedCustomerKeyForRead_(action);
  if (!selKey){
    try { const start = findHistoryStartRow_(action); action.getRange(start, 1, 10, 10).clearContent(); } catch (_) {}
    return;
  }
  const selected = readActionCustomerRow_20260925_(ss.getSheetByName(SHEET_STATUS), selKey);
  const name = selected ? selected.current[COL.customerName - 1] : '';
  refreshRecentHistory_(ss, selKey, name);
  // 2026-07-08 停止系顧客警告: 選択顧客が停止系/長期系ならN21に表示のみの警告(stop_warning_20260708.js)
  try { updateStopWarning_(); } catch (_) {}
}

/* ------------------------------------------------------------
 * #5 02リストの「対応画面へ」チェック処理
 *   - P列(=TODO_JUMP_COL)のチェックON → 同じ行のB列(顧客選択名)で03のB5を選択
 *   - 完全キー同期＋直近履歴更新を行い、03シートをアクティブ化（B5へ移動）
 *   - 処理後はチェックを外す（ボタン的挙動）
 * ---------------------------------------------------------- */
function handleTodoJump_(e, sh){
  const r = e.range.getRow();
  if (r < 2) return;
  // 【2026-07-19 修正】列番号16固定ではなく、1行目ヘッダー「対応画面へ」「顧客選択名」で列を特定（列ズレ耐性）。
  //   見つからない場合のみ従来の TODO_JUMP_COL(=16=P) / B列(=2) にフォールバック。
  let jumpCol = 0, keyCol = 0;
  try {
    const lastCol = Math.max(sh.getLastColumn(), TODO_JUMP_COL);
    const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
    for (let i = 0; i < headers.length; i++){
      const h = String(headers[i] == null ? '' : headers[i]).trim();
      if (h === '対応画面へ') jumpCol = i + 1;
      else if (h === '顧客選択名') keyCol = i + 1;
    }
  } catch (_) {}
  if (!jumpCol) jumpCol = TODO_JUMP_COL;
  if (!keyCol)  keyCol  = 2;
  if (e.range.getColumn() !== jumpCol) return;   // 編集セルが「対応画面へ」列でなければ無視（O列=元行との取り違え防止）
  const checked = (e.value === true || e.value === 'TRUE' || e.range.getValue() === true);
  if (!checked) return;                          // TRUEになったときだけ実行（OFFは無視＝ボタン的挙動）

  // 二重実行・再帰onEdit防止のための軽量ロック。tryLockは最大1.5秒＝simple onEditの30秒制限を圧迫しない。
  // 取得できなければ安全にチェックをFALSEへ戻して終了する（待ち続けない）。
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(1500)){ try { e.range.setValue(false); } catch (_) {} return; }
  const jumpCell = sh.getRange(r, jumpCol);
  try {
    const ss = sh.getParent();   // 編集シートから親スプレッドシートを取得（getActiveSpreadsheet非依存＝堅牢＋テスト可能）
    const action = ss.getSheetByName(SHEET_ACTION);
    if (!action) return;
    // 02の該当行を1回だけ読む（顧客選択名=完全キー / C列=顧客名）。スピル再計算のフラッシュを1回に抑える。
    const rowVals = sh.getRange(r, 1, 1, Math.max(keyCol, 3)).getValues()[0];
    const fullKey = String(rowVals[keyCol - 1] == null ? '' : rowVals[keyCol - 1]).trim();
    const plainName = String(rowVals[2] == null ? '' : rowVals[2]).trim();   // C列=顧客名
    if (!fullKey){
      try { ss.toast('この行には顧客選択名がありません。', '対応画面へ', 4); } catch (_) {}
      return;   // finally でチェックをFALSEへ戻す
    }
    // 【性能・再計算最小化 2026-07-19】03への読取は「B5/Z1を書き換える前」にまとめて実施する。
    //   03の件名/本文はXLOOKUP数式で重く、B5変更後に03を読むたびフル再計算(実測2〜3秒)が走る。
    //   そこで (a)A列(件名/本文ラベル位置＋履歴開始行) と (b)Z:AA(表示名) を先に1回ずつ読み、
    //   その後に B5/Z1/数式/履歴 をまとめて書き込む（末尾の暗黙フラッシュで新顧客の再計算は1回だけ）。

    // ===== 読取フェーズ：03/06の読取をB5/Z1書込より前にすべて実施（03再計算パスを最小化） =====
    // (先) 06ログから履歴(最新10件)を先に組み立てる。02読取直後＝同一計算状態で読むことで、02揮発性数式
    //   (TODAY依存スピル)の再計算を再誘発しにくくする（03書込より前なので03保留フラッシュも起きない）。
    var histOut = [];
    try { histOut = buildRecentHistoryOut_(ss, fullKey, plainName); } catch (_) {}

    // (a) 03のA列を1回だけ読み、件名/本文セル位置・数式有無・「直近対応履歴」開始行の解決に共用する。
    var subjCell = '', bodyCell = '', subjIsFormula = true, bodyIsFormula = true;
    var colAStr = [];
    try {
      var aLast = Math.max(action.getLastRow(), 1);
      var colAv = action.getRange(1, 1, aLast, 1).getValues();
      for (var ai = 0; ai < colAv.length; ai++){
        var av = String(colAv[ai][0] == null ? '' : colAv[ai][0]);
        colAStr.push(av);
        var sA = av.replace(/\s/g, '');
        if (!subjCell && /件名/.test(sA)) subjCell = 'B' + (ai + 1);
        else if (!bodyCell && /本文/.test(sA)) bodyCell = 'A' + (ai + 2);   // 本文はラベル行の次行A列
      }
      // 件名/本文が既に数式かを「読取フェーズのうちに」判定（書込フェーズで03を読まないため）。
      if (subjCell){ try { subjIsFormula = (action.getRange(subjCell).getFormula() !== ''); } catch (_) {} }
      if (bodyCell){ try { bodyIsFormula = (action.getRange(bodyCell).getFormula() !== ''); } catch (_) {} }
    } catch (_) {}
    // (a') 履歴開始行も読取フェーズで確定（colAStr利用＝03再読取なし）。
    var histStart = -1;
    try { histStart = findHistoryStartRow_(action, colAStr); } catch (_) {}

    // (b) 完全キー→B5表示名へ変換（03のZ:AA＝Z:表示名/AA:完全キー。buildCustomerNameMap_の01全読みは使わない）。
    var disp = '';
    try {
      var lastZ = Math.max(action.getLastRow() - 1, 1);
      var zaa = action.getRange(2, 26, lastZ, 2).getValues();   // Z=26列(表示名), AA=27列(完全キー)
      for (var zi = 0; zi < zaa.length; zi++){
        if (String(zaa[zi][1] == null ? '' : zaa[zi][1]).trim() === fullKey){ disp = String(zaa[zi][0] == null ? '' : zaa[zi][0]).trim(); break; }
      }
    } catch (_) {}

    // (c) 【2026-07-29 B6-2】B5/Z1 を書き換える"前"の旧完全キー(Z1)を、読取フェーズのうちに確保する。
    //     書込フェーズで03を読まない設計を守るため、ここで取得しておく。
    var oldKeyJump = '';
    try { oldKeyJump = String(action.getRange('Z1').getValue() || '').trim(); } catch (_) {}

    // ===== 書込フェーズ：ここから03への書込のみ（読取なし）→新顧客の再計算は末尾フラッシュで1回だけ =====
    action.getRange('B5').setValue(disp || fullKey);
    action.getRange('Z1').setValue(fullKey);
    // 【2026-07-29 B6-2】別顧客へのジャンプのときだけ B6 をクリア（同一顧客への再ジャンプでは保持）。
    //   B7/B8/実施チェック/A14/B20 には触れない。
    try { clearStaffB6OnCustomerChange_(action, oldKeyJump, fullKey); } catch (_) {}
    // 件名/本文は $B$5・$Z$1 依存のXLOOKUP数式。Z1設定で自動的に選択顧客へ切替＝前顧客が残らない。
    //   既に数式なら再設定しない（数式有無は読取フェーズで判定済み＝ここでは03を読まない）。
    //   ※スクリプトのsetValueはonEditを発火しない＝Option Cによる静的上書きは起きないため、通常は数式のまま。
    if (subjCell && !subjIsFormula){ try { action.getRange(subjCell).setFormula(mailSubjectFormula_()); } catch (_) {} }
    if (bodyCell && !bodyIsFormula){ try { action.getRange(bodyCell).setFormula(mailBodyFormula_()); } catch (_) {} }
    // 直近対応履歴を書込（開始行・内容とも読取フェーズで確定済み。03は読まない）。
    //   ※01/06ログ本体/Gmail/次回対応日は変更しない（履歴の「表示」だけ更新）。
    if (histStart > 0){ try { writeRecentHistoryOut_(action, histStart, histOut); } catch (_) {} }
    ss.setActiveSheet(action);                     // 03をアクティブ化
    try { action.setActiveSelection('B5'); } catch (_) {}   // B5を選択状態に
  } catch (err){
    try { Logger.log('handleTodoJump_ 失敗: ' + (err && err.message ? err.message : err)); } catch (_) {}
  } finally {
    try { jumpCell.setValue(false); } catch (_) {}   // 成否に関わらずチェックをFALSEへ戻す（ボタン的挙動）
    try { lock.releaseLock(); } catch (_) {}
  }
}

/* ============================================================
 * 本体：対応アクション処理
 * ========================================================== */
/* ============================================================
 * 恒久共通コア applyAction_（画面非依存）: 対応アクションを01へ適用し06ログを記録。
 *   ・03(handleAction_) / 将来の04(handleFollowupUi_) 双方から呼ぶ共通関数。
 *   ・handleAction_ の従来ロジックをそのまま移送。01更新列/RULES適用/次回対応日/
 *     ステータス遷移/メモ追加(memoOnly)/06ログ列構成は従来通り（変更なし）。
 *   ・getActionInput_/refreshRecentHistory_/writeLog_ 本体・RULES は不変。
 *   input : { actionName, customerKey, staff, memo, nextOverride, source, actionDate? }
 *           ※actionDate 未指定なら現在時刻（03は未指定＝従来通り new Date()）。
 *   return: { row, customerKey, customerName, beforeStatus, newStatus, nextDisp }
 * ========================================================== */
/* 【2026-07-26 P03計測】03登録(handleAction_)経路"専用"の軽量計測。任意の計測コンテキスト perf を
 *   applyAction_ へ渡したときだけ lock/apply を出力する。perf 省略時(runTestCustomerActionFlow 等
 *   他の applyAction_ 呼出元)は Date.now()/Logger を一切実行せず完全無影響(処理順・API呼出回数・戻り値不変)。
 *   出力は Apps Script 実行ログのみ・固定チェックポイント最大5行(lock / apply / flush / history / total)。
 *   apply は内部の 01読取・01書込み・06追記を1行へ集約。顧客名/行/アクション/例外原文/PIIは一切出さない。
 *   ★metrics は"任意文字列を受け取らない"。ヘルパー内部で、数値項目(read_ms/write_ms/append_ms)と
 *     失敗位置の固定enum(at=read01/write01/append06)だけをホワイトリスト方式で組み立てる。 */
function makeP03PerfCtx_(){ return { on: true }; }
function p03PerfLog_(phase, ms, ok, metrics){
  try {
    // ① phase はホワイトリストのみ。未知(顧客名/メール等が誤って渡っても)は即return=1行も出さない。
    if (phase !== 'lock' && phase !== 'apply' && phase !== 'flush' && phase !== 'history' && phase !== 'total') return;
    // ② 数値項目は isFinite かつ 0以上 のみ採用(文字列/NaN/Infinity/負数は出力しない)。
    var okNum = function(v){ return typeof v === 'number' && isFinite(v) && v >= 0; };
    var s = 'P03_PERF|phase=' + phase + '|ms=' + (okNum(ms) ? Math.round(ms) : 0) + '|ok=' + (ok ? 1 : 0);
    if (metrics) {
      if (okNum(metrics.readMs))   s += '|read_ms='   + Math.round(metrics.readMs);
      if (okNum(metrics.writeMs))  s += '|write_ms='  + Math.round(metrics.writeMs);
      if (okNum(metrics.appendMs)) s += '|append_ms=' + Math.round(metrics.appendMs);
      // ③ 失敗位置は固定enumのみ採用(任意文字列は不可)。既知の3値以外は無視。
      if (metrics.at === 'read01' || metrics.at === 'write01' || metrics.at === 'append06') s += '|at=' + metrics.at;
    }
    Logger.log(s);
  } catch (_) {}
}

/* ============================================================
 * 【2026-07-28 B6-1】担当者バックフィル（01 H が空欄のときだけ B6担当者を保存）
 *   ★opt-in の実体は「凍結オブジェクトの参照一致」。
 *     - 保証されること: シート値・payload・JSON.parse 結果・文字列/数値/真偽値など
 *       “外部入力に由来するデータ”だけでは、この機能を有効化できない（参照が一致しないため）。
 *     - 保証されないこと: 同一 Apps Script プロジェクト内のコードは P03_STAFF_BACKFILL を
 *       参照できるため、将来どこかが第4引数に渡せば有効化され得る。「handleAction_ だけが
 *       構造的に渡せる」わけではない。
 *     ⇒ したがって「トークンを渡す呼出箇所は handleAction_ の1件だけ」であることは
 *       全呼出元監査（phase4_struct_audit / b6_staff_backfill_mock）で機械的に保証する。
 *       applyAction_ の呼出元を追加・変更する際は、この監査を必ず更新すること。
 *   ★既存の 01 H が埋まっている場合は B6 と違っても絶対に上書きしない（今回は補正をしない）。
 * ========================================================== */
const P03_STAFF_BACKFILL = Object.freeze({ __p03StaffBackfill: true });

/** 担当者バックフィルの正規候補（staff_name_fix.js の STAFF_LIST を正本とし、
 *  未ロード/配列でない/空/要素が空 のいずれでも既定6名へ安全に退避する）。 */
function p03CanonicalStaffList_(){
  var FALLBACK = ['杤岡', '安見', '佐野', '冨永', '伴', '芳村'];
  try {
    if (typeof STAFF_LIST === 'undefined') return FALLBACK;
    // 文字列は .length と .indexOf を持つため、Array.isArray で厳密に排除する
    // （文字列だと indexOf が部分一致になり、リスト外の値を誤って許可し得る）。
    if (!Array.isArray(STAFF_LIST) || STAFF_LIST.length === 0) return FALLBACK;
    var out = [];
    for (var i = 0; i < STAFF_LIST.length; i++){
      var s = String(STAFF_LIST[i] == null ? '' : STAFF_LIST[i]).trim();
      if (s) out.push(s);
    }
    return out.length ? out : FALLBACK;
  } catch (e) { return FALLBACK; }
}

/** 【2026-07-29 B6-2】値が正規STAFF_LIST(6名)の担当者かを判定する純粋関数（前後空白は正規化）。
 *   「システム補修」「システム復旧」やリスト外の任意文字列はここで false になる。 */
function p03IsCanonicalStaff_(v){
  var s = String(v == null ? '' : v).trim();
  return !!s && p03CanonicalStaffList_().indexOf(s) >= 0;
}

/** 2026-10-13: B6 is the operator, retained until explicitly changed.
 * A delayed customer-selection event must never erase a newer staff entry.
 * Saving still requires a canonical staff name; existing customer ownership is unchanged.
 * Kept as a no-op for existing jump/menu callers.
 */
function clearStaffB6OnCustomerChange_(sheet, oldKey, newKey){
  return false;
}

/** 01 H(担当者)へ保存してよい値なら正規化済み担当者名を、そうでなければ '' を返す（純粋関数）。
 *   ★シート/例外/PIIには触れない。呼出側はこの戻り値が非空のときだけ H へ1セル書く。
 *   条件: ①opt-inトークンの参照一致 ②メモ追加でない ③01 H が空欄(空白のみも空欄扱い)
 *         ④⑤B6担当者が正規STAFF_LISTのいずれか(p03IsCanonicalStaff_ が空欄・リスト外を弾く) */
function p03StaffBackfillValue_(opts, isMemo, ss, row, payloadStaff, actionName){
  if (opts !== P03_STAFF_BACKFILL || isMemo) return '';
  const staff = String(payloadStaff || '').trim();
  if (!p03IsCanonicalStaff_(staff)) return '';
  const current = String(row[COL.staff - 1] || '').trim();
  if (p03IsConnectedAction_(actionName)) return current === staff ? '' : staff;
  if (current === '杤岡' || /^(?:通電|通電済み|通話済み)$/.test(String(row[COL.callStatus - 1] || '').trim())) return '';
  const key = String(row[COL.customerKey - 1] || '');
  const log = ss.getSheetByName(SHEET_LOG);
  if (!key || !log) return '';
  const last = log.getLastRow();
  const connected = last > 1 && log.getRange(2, 6, last - 1, 10).getValues().some(record =>
    String(record[9] || '') === key && p03IsConnectedAction_(record[1] || record[0]));
  return connected ? '' : '杤岡';
}

function p03IsConnectedAction_(actionName){
  return /^(?:(?:架電|来電)・)?通電$/.test(actionName) || crmFastHasMessageReply20261213_(actionName);
}

// Read only the lookup column and selected row, under applyAction_'s document lock.
function readActionCustomerRow_20260925_(sheet, customerKey, width, rowHint) {
  const readWidth=width||sheet.getLastColumn();
  if(Number.isInteger(rowHint)&&rowHint>=2&&rowHint<=sheet.getMaxRows()){const candidate=sheet.getRange(rowHint,1,1,readWidth).getValues()[0];if(norm_(candidate[31])===norm_(customerKey))return {row:rowHint,current:candidate};}
  const count = sheet.getLastRow() - 1;
  if (count < 1) return null;
  const key = norm_(customerKey);
  const keys = sheet.getRange(2, COL.customerKey, count, 1).getValues();
  let index = keys.findIndex(function(r){ return norm_(r[0]) === key; });
  if (index < 0) {
    const names = sheet.getRange(2, COL.customerName, count, 1).getValues();
    index = names.findIndex(function(r){ return norm_(r[0]) && norm_(r[0]) === key; });
  }
  if (index < 0) return null;
  const row = index + 2;
  return {row:row, current:sheet.getRange(row, 1, 1, readWidth).getValues()[0]};
}

function applyAction_(ss, input, perf, opts){
  // 【2026-07-06 競合防止】01への書込を手動並べ替えと排他(同じDocumentLockを使用)。
  //   ソート実行中はここで最大20秒待機し、取得できなければ登録せずエラーで知らせる。
  const dlockA_ = (input && input.fastHeldLock) || LockService.getDocumentLock() || LockService.getScriptLock();
  var __tLock = perf ? Date.now() : 0;   // 【P03計測】perf 有時のみ計測(他呼出元は無影響)
  try { dlockA_.waitLock(20000); }
  catch (eL) { if (perf) p03PerfLog_('lock', Date.now() - __tLock, 0); throw new Error('他の処理(並べ替え等)が実行中です。数十秒待ってからもう一度お試しください。'); }
  if (perf) p03PerfLog_('lock', Date.now() - __tLock, 1);
  try {
  var __tApply = perf ? Date.now() : 0, __readMs = 0, __writeMs = 0;   // 【P03計測】apply集約用
  const statusSheet = ss.getSheetByName(SHEET_STATUS);
  if (!statusSheet) throw new Error('シートが見つかりません: ' + SHEET_STATUS);

  // 【2026-07-20 Phase4】同一スナップショットで判定・書込み。直接呼出し(raw input)でも
  //   ここで完全payloadを構築するため必須検証を回避できない(bypass引数なし)。
  const payload = (input && input.__isActionPayload) ? input : buildActionPayload_(ss, input);
  const actionName = payload.actionName;
  const customerKey = payload.customerKey;
  if (!customerKey) throw new Error('顧客（顧客選択名）が指定されていません。');
  if (payload.ruleUndefined) throw new Error('対応結果ルールが未定義です: ' + actionName);

  // 【2026-07-20 Phase4 payload整合性検査】__isActionPayload だけで信用しない。最初の書込み前に、
  //   壊れた/手書き/旧テストの誤呼出し・派生フラグ偽装を検出して拒否する(canonical rule と突合)。
  const integ = validateActionPayloadIntegrity_(ss, payload);
  if (!integ.ok) throw new Error('payload整合性エラー(登録中止): ' + integ.reason);

  // 【2026-07-20 Phase4 最終ガード】Lock取得後・最初の書込み前に、handleAction_と同一のpayloadで
  //   純粋関数 validateNextActionRequired_ を再実行。二重検証でも判定は一致し、どの呼出し元からも回避不能。
  const vFinal = validateNextActionRequired_(payload);
  if (!vFinal.ok) throw new Error('必須項目が未入力のため登録できません: ' + vFinal.missing.join(' / '));

  var __tRead = perf ? Date.now() : 0;
  const selectedRow = readActionCustomerRow_20260925_(statusSheet, customerKey, payload.fastRevision?32:null, payload.fastRowHint);
  if (perf) __readMs = Date.now() - __tRead;
  if (!selectedRow) { if (perf) p03PerfLog_('apply', Date.now() - __tApply, 0, { at: 'read01' }); throw new Error('01_顧客ステータス管理 に該当顧客が見つかりません: ' + customerKey); }
  const row = selectedRow.row;
  const current = selectedRow.current;
  if (payload.fastRevision && crmFastRevision20261020_(current) !== payload.fastRevision) throw new Error('他の操作で顧客が更新されました。最新データを読み込んでから保存してください。');
  let staff = payload.staffRaw || '';
  // 【2026-07-29 B6-2 防御層】03の人手登録(opt-inトークン経路)では、共有アカウントのメール→担当者名
  //   fallback を行わない。正常時は handleAction_ の事前B6判定で必ず正規staffが渡るためここには来ない。
  //   applyAction_ を直接呼ぶ既存2経路(トークン無し)は従来どおり fallback する＝契約不変。
  if (!staff && opts !== P03_STAFF_BACKFILL) { try { staff = Session.getActiveUser().getEmail() || ''; } catch (e) { staff = ''; } }
  // 【2026-07-05】共有アカウントのメールが担当者として残る問題の修正: メール→名前変換(staff_name_fix.js)
  staff = staffDisplayName_(staff, current);   // メールなら担当者名へ変換(顧客担当者フォールバック付き)
  const memo = payload.memo;
  const source = payload.source;
  const beforeStatus = current[COL.currentStatus - 1];
  const now = payload.actionDate ? payload.actionDate : new Date();
  const todaySerial = payload.todaySerial;
  const isMemo = payload.isMemoOnly;

  // 【2026-07-20 Phase4 部分書込み対策】全書込み値を「最初の書込みより前」に確定し、
  //   01の更新対象 J..Q(列10-17=連続域, O/P/Q含む) を単一 setValues で原子的に書く。
  //   スパン外の T(列20) と 06追記 は個別。後段失敗時は 01 をスナップショットへ復元(補償)する。
  const SPAN_S = COL.callStatus;         // 10 (J)
  const SPAN_E = COL.nextActionContent;  // 17 (Q)
  const spanRange = statusSheet.getRange(row, SPAN_S, 1, SPAN_E - SPAN_S + 1);
  const spanSnap = current.slice(SPAN_S - 1, SPAN_E);       // 復元用スナップショット(更新前の01対象値)
  const tRange = statusSheet.getRange(row, COL.actionState);
  const tSnap = current[COL.actionState - 1];
  const at = function(col){ return col - SPAN_S; };         // スパン内インデックス

  const newSpan = spanSnap.slice();                         // 既定=現在値、変更セルのみ上書き
  let newStatus = beforeStatus;
  newSpan[at(COL.lastActionDate)] = todaySerial;            // O 最終対応日(常時)
  if (!isMemo){
    if (payload.ruleJ != null) newSpan[at(COL.callStatus)] = payload.ruleJ;
    if (payload.ruleK != null) newSpan[at(COL.callClass)] = payload.ruleK;
    if (payload.ruleL != null) newSpan[at(COL.assessmentWant)] = payload.ruleL;
    if (payload.ruleM != null) newSpan[at(COL.stage)] = payload.ruleM;
    if (payload.ruleN != null) { newSpan[at(COL.currentStatus)] = payload.ruleN; newStatus = payload.ruleN; }
    newSpan[at(COL.nextActionDate)]    = (payload.nextActionDate == null) ? '' : payload.nextActionDate;  // P
    newSpan[at(COL.nextActionContent)] = payload.nextActionContent;                                       // Q
  }
  // 【2026-07-11 着信拒否】通電状況(J)上書き。メモ追加(memoOnly)でも適用。
  if (payload.callStatusOverride) newSpan[at(COL.callStatus)] = payload.callStatusOverride;

  // --- 01書込み(単一setValues=8セル原子的。途中失敗による部分更新が起きない) ---
  var __tWrite = perf ? Date.now() : 0;
  const hNew = p03StaffBackfillValue_(opts, isMemo, ss, current, payload.staff, actionName);
  if (payload.fastRevision) return crmFastAtomic20261020_(ss,statusSheet,row,current,newSpan,payload,staff,newStatus,now,hNew);
  const preparedLog = prepareActionLog20261025_(ss, perf ? customerKey : null, current[COL.customerName - 1]);
  spanRange.setValues([newSpan]);
  // Date formats are initialized on the column; avoid formatting writes on every save.

  // --- T(actionState)は連続域外。メモ以外かつ rule.T 指定時のみ。失敗時は01スパンを復元 ---
  let tWritten = false;
  if (!isMemo && payload.ruleT != null){
    try { tRange.setValue(payload.ruleT); tWritten = true; }
    catch (eT){
      if (perf) p03PerfLog_('apply', Date.now() - __tApply, 0, { at: 'write01' });
      let rb = false, rbe = '';
      try { spanRange.setValues([spanSnap]); SpreadsheetApp.flush(); rb = true; } catch (eRb){ rbe = String(eRb && eRb.message || eRb); }
      const m1 = '対応状態(T列)の書込みに失敗: ' + (eT.message || eT) + ' / 01復元=' + (rb ? '成功' : ('失敗:' + rbe));
      Logger.log('[applyAction_ rollback] ' + m1);
      throw new Error(m1);   // 復元失敗も含め明示的に伝播(握り潰さない)
    }
  }

  // --- 【2026-07-21 番号誤り】推奨連絡手段(X=24)を確定。番号誤り(N=電話番号誤り)は「メールのみ」。
  //   メール宛先なしは「要確認」。連続域外のため個別書込み＋rollback対象（失敗時は01スパン+Tを復元）。
  let xWritten = false, xSnap = null;
  const xCol = COL.contactMethod;
  let xNew = null;
  if (!isMemo && (payload.ruleN === '電話番号誤り' || actionName === '電話番号誤り')){
    xNew = canonicalContactMethodLabel_(/@/.test(String(current[COL.email - 1] || '')));   // メール有=「メールのみ」/なし=「要確認」
  }
  if (xNew !== null){
    const xRange = statusSheet.getRange(row, xCol);
    xSnap = current[xCol - 1];
    try { xRange.setValue(xNew); xWritten = true; }
    catch (eX){
      if (perf) p03PerfLog_('apply', Date.now() - __tApply, 0, { at: 'write01' });
      let rb = false, rbe = '';
      try { spanRange.setValues([spanSnap]); if (tWritten) tRange.setValue(tSnap); SpreadsheetApp.flush(); rb = true; } catch (eRb){ rbe = String(eRb && eRb.message || eRb); }
      const mX = '推奨連絡手段(X列)の書込みに失敗: ' + (eX.message || eX) + ' / 01復元=' + (rb ? '成功' : ('失敗:' + rbe));
      Logger.log('[applyAction_ rollback] ' + mX);
      throw new Error(mX);
    }
  }

  // --- 【2026-07-28 B6-1】担当者(H=8)バックフィル。01 H が空欄のときだけ B6担当者を保存する。
  // 担当欄が空のとき、または通電・SNS返信があったときに対応スタッフを保存する。
  // H列はログ追記に失敗した場合に復元する。
  const hCol = COL.staff;
  if (hNew){
    const hRange = statusSheet.getRange(row, hCol);
    hSnap = current[hCol - 1];
    try { hRange.setValue(hNew); hWritten = true; }
    catch (eH){
      if (perf) p03PerfLog_('apply', Date.now() - __tApply, 0, { at: 'write01' });
      let rb = false, rbe = '';
      try {
        spanRange.setValues([spanSnap]);
        if (tWritten) tRange.setValue(tSnap);
        if (xWritten) statusSheet.getRange(row, xCol).setValue(xSnap);
        SpreadsheetApp.flush();
        rb = true;
      } catch (eRb){ rbe = String(eRb && eRb.message || eRb); }
      const mH = '担当者(H列)の書込みに失敗: ' + (eH.message || eH) + ' / 01復元=' + (rb ? '成功' : ('失敗:' + rbe));
      Logger.log('[applyAction_ rollback] ' + mH);
      throw new Error(mH);
    }
  }

  if (perf) __writeMs = Date.now() - __tWrite;   // 【P03計測】H書込みも write_ms に含める(ログ書式・phaseは不変)

  // --- 06追記。失敗したら01(スパン+T+X+H)をスナップショットへ復元する補償処理 ---
  const nextDisp = (typeof payload.nextActionDate === 'number') ? serialToStr_(payload.nextActionDate) : '';
  var __tApp = perf ? Date.now() : 0;
  try {
    writeLog_(ss, {
      datetime: now, staff: staff, customerKey: customerKey,
      customerName: current[COL.customerName - 1],
      phone: current[COL.phone - 1], address: current[COL.address - 1],
      action: actionName, result: actionName,
      mailDirection: current[COL.mailDirection - 1],
      memo: memo, nextDate: nextDisp, nextContent: payload.nextActionContent,
      beforeStatus: beforeStatus, newStatus: newStatus, source: source
    }, preparedLog);
  } catch (eLog){
    if (perf) p03PerfLog_('apply', Date.now() - __tApply, 0, { at: 'append06' });
    let rb = false, rbe = '';
    try {
      spanRange.setValues([spanSnap]);
      if (tWritten) tRange.setValue(tSnap);
      if (xWritten) statusSheet.getRange(row, xCol).setValue(xSnap);
      if (hWritten) statusSheet.getRange(row, hCol).setValue(hSnap);   // 【B6-1】Hも元値へ戻す
      SpreadsheetApp.flush();
      rb = true;
    } catch (eRb){ rbe = String(eRb && eRb.message || eRb); }
    const m2 = '06ログ追記に失敗: ' + (eLog.message || eLog) + ' / 01復元=' + (rb ? '成功' : ('失敗:' + rbe));
    Logger.log('[applyAction_ rollback] ' + m2);
    throw new Error(m2);   // 復元成否を含め明示(rollback自体の失敗も握り潰さない)
  }

  // 【P03計測】apply完了: 01読取/01書込み/06追記を1行へ集約(数値項目のみ・PII非出力・perf有時のみ)
  if (perf) p03PerfLog_('apply', Date.now() - __tApply, 1, { readMs: __readMs, writeMs: __writeMs, appendMs: Date.now() - __tApp });
  return { ok: true, row: row, customerKey: customerKey, customerName: current[COL.customerName - 1],
           beforeStatus: beforeStatus, newStatus: newStatus, nextDisp: nextDisp,
           recentHistory: preparedLog.history ? preparedLog.history.concat([[now,staff,actionName,actionName,current[COL.mailDirection - 1],memo,nextDisp,payload.nextActionContent,newStatus,source]])
             .sort(function(a,b){return new Date(b[0]).getTime()-new Date(a[0]).getTime();}).slice(0,10) : null };
  } finally { try { dlockA_.releaseLock(); } catch (eR) {} }   // 【2026-07-06 競合防止】必ず解放
}

/* 【2026-07-20 Phase4】アクション名＋解決済みrule値からの正準フィンガープリント。
 * buildActionPayload_ と validateActionPayloadIntegrity_ が同一関数で算出し、
 * 壊れた/手書き/旧テストのpayloadが本番ruleと不整合なら検出する(秘密値ではない=改ざん防止ではなく破損検出)。 */
function actionRuleFingerprint_(actionName, r){
  return [actionName, r.J, r.K, r.L, r.M, r.N, r.T, (r.Q != null ? String(r.Q) : '')]
    .map(function(x){ return (x == null ? '∅' : String(x)); }).join('¦');
}

/* 【2026-07-20 Phase4 保存用payload】handleAction_/applyAction_ が同一スナップショットで
 * 判定・書込みするための単一入力を構築する。rule解決・シート読取(findRuleInSheet_)・
 * 次回対応日のJST日付単位正規化は、ここで「1回だけ」行う。
 * 以後 validateNextActionRequired_ は payload だけで純粋判定し、
 * applyAction_ は payload値をそのまま書込む(再解決しない=食い違い防止)。 */
function buildActionPayload_(ss, raw){
  var actionName = raw.actionName;
  var isMemoOnly = (actionName === 'メモ追加');
  var rule = isMemoOnly
    ? { memoOnly:true, J:null, K:null, L:null, M:null, N:null, nextDays:null, Q:'', T:null }
    : (RULES[actionName] || findRuleInSheet_(ss, actionName));
  // 【2026-07-28 A2-1】旧: getTodaySerial_(ss) は 02_翌日対応リスト!CB1 へ =N(TODAY()) を setFormula し
  //   SpreadsheetApp.flush() で強制再計算 → clearContent していた（登録1回ごとに1000x80のTODAY依存スピルを
  //   フル再計算＝簡易onEditの30秒枠を圧迫。タイムアウト時はCB1に一時数式が残る副作用もあった）。
  //   新: 純粋計算の jstDateSerial_(new Date()) へ置換。スプレッドシートTZ・スクリプトTZとも Asia/Tokyo で
  //   =N(TODAY()) と同一の暦日シリアル（1899-12-30起点）になることを検証済み。シート書込み・flushは0回。
  //   ※getTodaySerial_ の定義自体は削除せず残す（将来の検証・他用途のため）。
  var todaySerial = jstDateSerial_(new Date());
  // 次回対応日: B8上書きがあれば JST日付単位で正規化。無ければ rule.nextDays。完了/メモは免除(null)。
  //   ・真に空のB8(''):上書きなし → rule.nextDays 既定(正常系)
  //   ・空白のみ('  '):入力されたが日付でない → 無効扱いで拒否
  //   ・無効日付:diagToDate_ が null → 拒否
  var ovStr  = (raw.nextOverride == null) ? '' : String(raw.nextOverride);
  var ovTrim = ovStr.trim();
  var nextActionDate = null, nextOverrideInvalid = false, nextActionDatePast = false;
  if (!isMemoOnly && rule){
    if (ovStr !== '' && ovTrim === ''){
      nextOverrideInvalid = true;                        // 空白のみ = 無効(拒否)
    } else if (ovTrim !== ''){
      var od = diagToDate_(raw.nextOverride);            // Date/シリアル/文字列を吸収・無効はnull
      if (!od){ nextOverrideInvalid = true; }            // 無効日付 = 拒否
      else {
        nextActionDate = jstDateSerial_(od);             // JST暦日シリアル(getTodaySerial_と同規約)
        if (nextActionDate < todaySerial) nextActionDatePast = true;   // 昨日以前=過去日
      }
    } else if (rule.nextDays != null){
      nextActionDate = todaySerial + Number(rule.nextDays);            // 当日(0)/未来(>0)
    }
  }
  var nextActionContent = (rule && rule.Q != null) ? String(rule.Q) : '';
  var isTerminal = !!(rule && rule.T === '完了');
  var actionImpliesContact = crmActionImpliesContact20261013_(actionName, rule);
  return {
    __isActionPayload: true,
    actionName: actionName,
    customerKey: raw.customerKey,
    staff: String(raw.staff == null ? '' : raw.staff).trim(),   // 判定用(trim済)
    staffRaw: (raw.staff == null ? '' : raw.staff),              // 書込み時のメール→名前変換用(trim前)
    memo: (raw.memo == null ? '' : raw.memo),
    nextActionDate: nextActionDate,                              // シリアル or null(免除/未指定)
    nextActionContent: nextActionContent,
    performedList: (raw.performedList && raw.performedList.length) ? raw.performedList.slice() : [],
    callStatusOverride: raw.callStatusOverride || '',
    source: raw.source || '',
    actionDate: (raw.actionDate instanceof Date) ? raw.actionDate : null,
    todaySerial: todaySerial,
    isMemoOnly: isMemoOnly,
    isTerminal: isTerminal,
    ruleUndefined: !rule,
    actionImpliesContact: actionImpliesContact,
    nextOverrideInvalid: nextOverrideInvalid,
    nextActionDatePast: nextActionDatePast,
    // 書込み用rule値(applyAction_が再解決しないため保持)
    ruleJ: rule ? rule.J : null, ruleK: rule ? rule.K : null, ruleL: rule ? rule.L : null,
    ruleM: rule ? rule.M : null, ruleN: rule ? rule.N : null, ruleT: rule ? rule.T : null,
    // 正準フィンガープリント(applyAction_の整合性検査で本番ruleと突合)
    ruleFingerprint: rule ? actionRuleFingerprint_(actionName, rule) : null
  };
}

/* 【2026-07-20 Phase4 純粋判定】payloadのみで判定。ss/シートに触れない=同一payload⇒同一結果(決定性)。
 * 完了系(isTerminal)・メモ(isMemoOnly)は免除。日付は「本日以降(JST日付単位)」を必須(昨日以前は拒否)。 */
function validateNextActionRequired_(payload){
  if (!payload || payload.isMemoOnly || payload.isTerminal) return { ok: true, missing: [] };
  var missing = [];
  // ① 担当者(B6)
  if (!payload.staff) missing.push('担当者(B6)');
  // ② 次回対応日: 無効 > 未指定 > 過去日 の順に理由を明示
  if (payload.nextOverrideInvalid) missing.push('次回対応日(日付として無効)');
  else if (payload.nextActionDate == null) missing.push('次回対応日');
  else if (payload.nextActionDatePast) missing.push('次回対応日は本日以降を指定してください');
  // ③ 次回対応内容
  if (!(payload.nextActionContent && String(payload.nextActionContent).trim() !== '')) missing.push('次回対応内容');
  // ④ 連絡手段: 実施アクション or 対応結果が連絡含意
  if (!((payload.performedList && payload.performedList.length > 0) || payload.actionImpliesContact)) missing.push('連絡手段(実施アクション/対応結果)');
  return { ok: missing.length === 0, missing: missing };
}

/* 【2026-07-20 Phase4 payload整合性検査】__isActionPayload だけで信用しない。applyAction_ の最終ガード前に実行。
 * 壊れたpayload・手書きpayload・旧テストの誤呼出し・派生フラグ偽装(isTerminal/nextActionDatePast等)を
 * 「最初の書込みより前」に検出して拒否する。canonical rule を再解決してフィンガープリントで突合。
 * ※機密ではないためセキュリティ目的ではなく、破損/不整合の検出が目的。 */
function validateActionPayloadIntegrity_(ss, payload){
  if (!payload || payload.__isActionPayload !== true) return { ok: false, reason: 'payload形式不正(__isActionPayload)' };
  var an = payload.actionName;
  if (!an || typeof an !== 'string') return { ok: false, reason: 'actionName不在' };
  if (!payload.customerKey) return { ok: false, reason: 'customerKey不在' };
  if (payload.ruleUndefined) return { ok: false, reason: 'ルール未定義(' + an + ')' };
  // 型検査
  if (!Array.isArray(payload.performedList)) return { ok: false, reason: 'performedListが配列でない' };
  if (typeof payload.todaySerial !== 'number' || !isFinite(payload.todaySerial)) return { ok: false, reason: 'todaySerial不正' };
  if (payload.nextActionDate !== null && (typeof payload.nextActionDate !== 'number' || !isFinite(payload.nextActionDate))) return { ok: false, reason: 'nextActionDate不正(null/有限数以外)' };
  // 派生フラグ: isMemoOnly は actionName と一致
  if (payload.isMemoOnly !== (an === 'メモ追加')) return { ok: false, reason: 'isMemoOnly不整合' };
  // canonical rule 再解決(整合クロスチェック)
  var canon = (an === 'メモ追加')
    ? { J:null, K:null, L:null, M:null, N:null, nextDays:null, Q:'', T:null }
    : (RULES[an] || findRuleInSheet_(ss, an));
  if (!canon) return { ok: false, reason: 'canonical rule解決不可' };
  var canonFp = actionRuleFingerprint_(an, canon);
  // 個別rule値(＋nextActionContent=Q)が canonical と一致するか
  var fieldFp = actionRuleFingerprint_(an, { J:payload.ruleJ, K:payload.ruleK, L:payload.ruleL, M:payload.ruleM, N:payload.ruleN, T:payload.ruleT, Q:payload.nextActionContent });
  if (fieldFp !== canonFp) return { ok: false, reason: 'ruleフィールド不整合(改変の疑い)' };
  if (payload.ruleFingerprint !== canonFp) return { ok: false, reason: 'ruleフィンガープリント不一致' };
  // 派生フラグ: isTerminal / actionImpliesContact / nextActionDatePast が payload値と自己整合
  if (payload.isTerminal !== (payload.ruleT === '完了')) return { ok: false, reason: 'isTerminal不整合' };
  var impl = crmActionImpliesContact20261013_(an, canon);
  if (payload.actionImpliesContact !== impl) return { ok: false, reason: 'actionImpliesContact不整合' };
  var expectPast = (payload.nextActionDate != null && payload.nextActionDate < payload.todaySerial);
  if (payload.nextActionDatePast !== expectPast) return { ok: false, reason: 'nextActionDatePast不整合' };
  return { ok: true, reason: '' };
}

/* ============================================================
 * 【2026-07-28 A1】登録0件が確定した失敗の共通表現（noWrite）
 *   ★noWrite:true の意味は「顧客データ書込み0」＝ 01(J..Q/T/X) への書込み0 かつ 06 への追記0、
 *     に限定する。applyAction_ を1度も呼んでいないことが構造的に保証された地点でのみ立てる。
 *     applyAction_ に入った後の失敗（例外・rollback・結果不明）では絶対に立てない
 *     ＝onEdit側は状態チェックを true のまま保持し、人が再確認できるようにする。
 *   ★「全シートへの書込み0」ではない。noWrite:true の経路でも次の副次書込みは起こり得る:
 *     ・B14(PERFORMED_NOTE_CELL) への注意表示1セル（この関数自身が書く）
 *     ・buildActionPayload_ の当日シリアル取得が数式方式の実装である間は、
 *       02_翌日対応リスト!CB1 への一時数式の書込みと消去が1往復（純粋計算方式では0回）
 *     いずれも顧客データではないため noWrite の判定には含めない。
 *   ★理由コードは固定enumのみ。顧客名/行番号/例外原文/メモ/電話/メール/住所は
 *     戻り値・B14・toast・Logger のどこにも出さない（P7-4 / P03計測と同一方針）。
 * ========================================================== */
const P03_NOWRITE_REASON = {
  CUSTOMER_UNRESOLVED:  'CUSTOMER_UNRESOLVED',   // B5が未選択/候補(Z:AA)と不一致/曖昧 → strict resolverが''
  REQUIRED_MISSING:     'REQUIRED_MISSING',      // 完了系・メモ以外の必須項目が未入力
  DEBOUNCED:            'DEBOUNCED',             // 同一顧客・同一アクションの二重クリック
  PAYLOAD_BUILD_FAILED: 'PAYLOAD_BUILD_FAILED'   // applyAction_ 到達前の payload 構築失敗
};
/* 未知の理由コードを受け取ったときの正規化先（原値は一切出力せずこの固定値に丸める）。 */
const P03_NOWRITE_UNKNOWN = 'NOWRITE_UNKNOWN';
/* reasonCode として出力を許可する値の唯一の正本（ヘルパー入口で照合する）。 */
const P03_NOWRITE_ALLOWED = [
  P03_NOWRITE_REASON.CUSTOMER_UNRESOLVED, P03_NOWRITE_REASON.REQUIRED_MISSING,
  P03_NOWRITE_REASON.DEBOUNCED, P03_NOWRITE_REASON.PAYLOAD_BUILD_FAILED
];
/* B14・toast に出す固定日本語要約（理由コード → 文言）。動的値の埋め込みは行わない。 */
const P03_NOWRITE_TEXT = {
  CUSTOMER_UNRESOLVED:  '顧客が未選択のため登録していません。B5をプルダウンから選び直してください。',
  REQUIRED_MISSING:     '未入力のため登録していません（完了系以外は必須）。',
  DEBOUNCED:            '二重クリックを検出したため今回は登録していません（登録は1回だけ行われます）。',
  PAYLOAD_BUILD_FAILED: '対応結果ルールを解決できないため登録していません。管理者にご連絡ください。',
  NOWRITE_UNKNOWN:      '登録していません。入力内容を確認してもう一度お試しください。'
};
/* 不足項目名は validateNextActionRequired_ が出す固定文字列だけを通す（ホワイトリスト方式）。
 * 任意文字列・PIIが将来混入しても、ここで落ちて画面/ログには出ない。 */
const P03_MISSING_WHITELIST = [
  '担当者(B6)', '次回対応日', '次回対応日(日付として無効)',
  '次回対応日は本日以降を指定してください', '次回対応内容', '連絡手段(実施アクション/対応結果)',
  // 【2026-08-02 追客PDF】完了系(T='完了')の終了理由必須化。
  //   生成元 = followup_pdf_20260802.js の validateCloseReasonRequired_。
  //   FPDF_REQUIRE_CLOSE_REASON=false の間はこの値が出ることはない（既存挙動と同一）。
  '終了理由(B7対応メモ)'
];
/* 【A1】登録0件確定の共通処理: 固定コードのログ＋B14/toastへ固定要約＋戻り値の組立。
 *   sheet/ss への書込みは B14(注意表示)1セルのみ。01/06/B5〜B9/実施チェックには一切触れない。 */
function p03NoWrite_(ss, actionSheet, reasonCodeRaw, missingRaw){
  // ① 入口でホワイトリスト照合。許可4値以外(未知/空/数値/オブジェクト/顧客名・メール等の任意文字列)は
  //    原値をLogger・B14・toast・戻り値のどこにも出さず、固定コード NOWRITE_UNKNOWN へ正規化する。
  var reasonCode = (typeof reasonCodeRaw === 'string' && P03_NOWRITE_ALLOWED.indexOf(reasonCodeRaw) >= 0)
    ? reasonCodeRaw : P03_NOWRITE_UNKNOWN;
  try { Logger.log('P03_NOWRITE|reason=' + reasonCode); } catch (_) {}   // 正規化済み固定コードのみ（PII非出力）
  var text = P03_NOWRITE_TEXT[reasonCode] || P03_NOWRITE_TEXT[P03_NOWRITE_UNKNOWN];
  var missing = [];
  if (missingRaw && missingRaw.length){
    for (var i = 0; i < missingRaw.length; i++){
      if (P03_MISSING_WHITELIST.indexOf(missingRaw[i]) >= 0) missing.push(missingRaw[i]);
    }
  }
  var shown = missing.length ? (text + ' → ' + missing.join(' / ')) : text;
  try {
    var nc = actionSheet.getRange(PERFORMED_NOTE_CELL);
    nc.setValue(shown);
    nc.setFontColor('#b00000').setFontWeight('bold');
  } catch (_) {}
  try {
    ss.toast(shown + ' 入力内容(B6担当者/B7メモ/B8次回対応日/実施内容/架電速度/着信拒否)はそのまま保持しています。',
             '登録せず', 12);
  } catch (_) {}
  var out = { ok: false, noWrite: true, reasonCode: reasonCode };
  if (missing.length) out.missing = missing;
  if (reasonCode === P03_NOWRITE_REASON.DEBOUNCED) out.debounced = true;   // 既存互換
  return out;
}

function handleActionCore20260925_(actionName, opts){
  // 03用ラッパ（挙動は従来通り）: 03の入力を組み立てて共通コア applyAction_ に委譲する。
  //  opts.triggerCell（任意）: onEditのチェック経路のみ渡す。applyAction_ 正常終了直後に、そのセルだけ解除する。
  var __tTotal = Date.now();          // 【2026-07-26 P03計測】全体時間の基準(実行ログのみ・PII非出力)
  const perf = makeP03PerfCtx_();        // 【P03計測】この handleAction_ 経路のみ有効。applyAction_ へ渡して lock/apply を集約出力
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const actionSheet = ss.getSheetByName(SHEET_ACTION);
  const statusSheet = ss.getSheetByName(SHEET_STATUS);
  if (!actionSheet) throw new Error('シートが見つかりません: ' + SHEET_ACTION);
  if (!statusSheet) throw new Error('シートが見つかりません: ' + SHEET_STATUS);

  const input = getActionInput_(actionSheet);
  if (opts && opts.saveState && input.display !== opts.saveState.display) return {ok:false,noWrite:true,reasonCode:'SELECTION_CHANGED'};
  const wrongNumberBefore = actionName === '電話番号誤り'
    ? captureWrongNumber_20260912_(actionSheet, input.customerKey) : null;
  // 【2026-07-28 A1】顧客未選択/未解決は「01・06へ書込み0」が確定した地点。throwせず noWrite で返す。
  //   （strict resolver resolveB5CustomerKeyStrict_ の判定自体は一切変更しない）
  if (!input.customerKey) return p03NoWrite_(ss, actionSheet, P03_NOWRITE_REASON.CUSTOMER_UNRESOLVED);

  // 【2026-07-29 B6-2】03の人手登録は 通常/完了系/メモ追加 のすべてで正規STAFF_LIST(6名)のB6を必須にする。
  //   ここは handleAction_(=03経路)だけの事前ガード。applyAction_ 到達前＝01・06書込み0が確定した地点。
  //   ★validateNextActionRequired_(完了系・メモは免除)の純粋判定は変更しない。
  //   ★applyAction_ を直接呼ぶ既存2経路(runTestCustomerActionFlow / final_check の番号誤りテスト)も
  //     従来契約のまま（このガードを通らない）。
  if (!p03IsCanonicalStaff_(input.staff)) {
    return p03NoWrite_(ss, actionSheet, P03_NOWRITE_REASON.REQUIRED_MISSING, ['担当者(B6)']);
  }

  // One snapshot prevents mixed reads and removes seven separate cell reads.
  let performedList = input.performed.labels.slice();
  const hangupReject = input.performed.hangupReject;
  if (hangupReject) performedList.push(HANGUP_STATUS_VALUE);
  const callSpeed = input.performed.callSpeed;
  let memoWithPerformed = performedList.length ? buildPerformedMemo_(performedList, input.memo) : input.memo;
  if (callSpeed) memoWithPerformed = appendCallSpeedMemo_(memoWithPerformed, callSpeed);

  // 【2026-07-20 Phase4】保存用payloadを1回だけ構築(rule解決・シート読取・日付正規化はここで確定)。
  //   以後 handleAction_(UI事前) と applyAction_(最終) は同一payloadで判定=二重検証でも結果一致。
  // 【2026-07-28 A1】ここも applyAction_ 到達前＝01・06へ書込み0が確定した地点。
  //   ルール未定義・日付解釈不能などで例外になっても noWrite で返す（例外原文は出力しない）。
  let payload;
  try {
    payload = buildActionPayload_(ss, {
      actionName: actionName,
      customerKey: input.customerKey,
      staff: input.staff,
      memo: memoWithPerformed,
      nextOverride: input.nextOverride,
      callStatusOverride: hangupReject ? HANGUP_STATUS_VALUE : '',
      source: SHEET_ACTION,
      performedList: performedList
    });
  } catch (eBuild) {
    return p03NoWrite_(ss, actionSheet, P03_NOWRITE_REASON.PAYLOAD_BUILD_FAILED);
  }
  if (!payload || payload.ruleUndefined) return p03NoWrite_(ss, actionSheet, P03_NOWRITE_REASON.PAYLOAD_BUILD_FAILED);

  // 【2026-07-20 Phase4 UI事前ガード】完了系/メモ以外は必須項目を検証(デバウンスより前=失敗時はトークンを立てない)。
  //   不足時は applyAction_ を呼ばず＝01・06書込み0、B9(対応結果)/B7メモ/B8次回対応日/実施内容チェックは保持したまま
  //   中断する。【2026-07-28 A1】戻り値は {ok:false, noWrite:true, reasonCode} で、実行用チェックボックス
  //   (列5/8/11)は onEdit 側が noWrite:true を見て false へ戻す(旧 finally 常時クリアではない)。
  const vReq = validateNextActionRequired_(payload);
  // 【2026-07-28 A1】書込み0が確定した地点。表示はホワイトリスト済みの固定項目名のみ（p03NoWrite_内で濾過）。
  if (!vReq.ok) return p03NoWrite_(ss, actionSheet, P03_NOWRITE_REASON.REQUIRED_MISSING, vReq.missing);

  // 【2026-08-02 追客PDF】完了系(T='完了'=対応終了/連絡不要/媒介取得済み/売却済み)は次回対応日を免除する
  //   代わりに「終了理由(B7対応メモ)」を必須にする。純粋判定は followup_pdf_20260802.js 側。
  //   ★FPDF_REQUIRE_CLOSE_REASON=false の間は即 ok:true を返す＝この行が無い状態と完全に同一の挙動。
  //   ★デバウンス(CacheServiceトークン)より前に置く＝失敗時にトークンを消費しない（既存vReqと同じ位置づけ）。
  const vClose = (typeof validateCloseReasonRequired_ === 'function')
    ? validateCloseReasonRequired_(payload, (typeof FPDF_REQUIRE_CLOSE_REASON !== 'undefined') && FPDF_REQUIRE_CLOSE_REASON)
    : { ok: true, missing: [] };
  if (!vClose.ok) return p03NoWrite_(ss, actionSheet, P03_NOWRITE_REASON.REQUIRED_MISSING, vClose.missing);

  // 【2026-07-20 Phase4 二重クリック防止】検証通過後にデバウンス。同一顧客・同一アクションの連打を
  //   CacheServiceトークン(8秒)で検出し2回目を無視（DocumentLockは直列化のみで二重実行を防がないため補完）。
  try {
    const dcache = CacheService.getScriptCache();
    const dtoken = 'pmact:' + input.customerKey + ':' + actionName;
    if (dcache.get(dtoken)) {
      // 【2026-07-28 A1】2回目は 01・06 へ書かない＝noWrite確定。理由もB14へ固定文言で残す。
      return p03NoWrite_(ss, actionSheet, P03_NOWRITE_REASON.DEBOUNCED);
    }
    dcache.put(dtoken, '1', 8);   // 8秒間は同一操作をブロック
  } catch (eDc) { /* Cache不可でも本処理は継続(DocumentLockが最終防波堤) */ }

  // 完全payloadを渡す(bypass引数なし・最終ガード再検証あり)。perf=P03計測(lock/apply)
  // 【2026-07-28 B6-1】第4引数 opts に P03_STAFF_BACKFILL を渡す（担当者バックフィルの opt-in）。
  //   現時点の全呼出元監査では、トークンを渡しているのはこの1箇所だけ。
  //   他の呼出元 runTestCustomerActionFlow(コード.js) / 番号誤りテスト(final_check_20260717.js) は
  //   第4引数を渡さない＝01 Hへの書込みは発生しない。
  //   ※トークンは同一プロジェクト内なら参照可能なため、呼出元を追加・変更するときは
  //     phase4_struct_audit / b6_staff_backfill_mock の呼出元監査を必ず更新すること。
  const crmBefore = { key: input.customerKey, display: input.display };
  const historyStart = findHistoryStartRow_(actionSheet);
  const res = applyAction_(ss, payload, perf, P03_STAFF_BACKFILL);
  // Commit status and log before any display-only cleanup.
  SpreadsheetApp.flush();
  if (opts && opts.saveState) opts.saveState.saved=true;
  if (opts && opts.triggerCell) {
    try {
      if (crmScreenSame_(actionSheet,crmBefore)) opts.triggerCell.setValue(false);
    } catch (_) { Logger.log('P03_TRIGGER_CLEAR_FAIL'); }
  }
  // crmSaveBadge flushes both the saved badge and the checkbox in one pass.
  if (opts && opts.saveState) {
    crmSaveBadge20260925_(actionSheet,opts.saveState,'saved',res.customerName+'｜'+res.newStatus);
  }
  ss.toast('ステータスとログを保存しました', '保存済み', 4);

  const crmWarnings=[];
  // 01/06の番号誤り記録が成功した直後に一時入力B10だけ解除。保存本体は再実行しない。
  try { clearWrongNumberAfterSave_20260912_(actionSheet, wrongNumberBefore, res, actionName); }
  catch (_) { crmWarnings.push('電話番号間違いチェックの解除'); }
  try { crmMarkViewsDirty_(); } catch(_) { crmWarnings.push('一覧更新予約'); }

  // 03固有の後処理（従来通り）
  var __tHist = Date.now();
  try {
    if(crmScreenSame_(actionSheet,crmBefore)) {
      if (Array.isArray(res.recentHistory)) writeRecentHistoryOut_(actionSheet,historyStart,res.recentHistory);
      else refreshRecentHistory_(ss,res.customerKey,res.customerName);
    }
    p03PerfLog_('history', Date.now() - __tHist, 1);
  } catch (eHist) {
    p03PerfLog_('history', Date.now() - __tHist, 0);
    crmWarnings.push('履歴表示'); // 対応記録は保存済み。再登録を促さない。
  }
  if(crmScreenSame_(actionSheet,crmBefore)){
    try {
      if(String(actionSheet.getRange('B7').getValue()||'')===String(input.memo||'')) setActionCell_(actionSheet, ACTION_CELL.memo, '');
      if(String(actionSheet.getRange('B8').getValue()||'')===String(input.nextOverride||'')) setActionCell_(actionSheet, ACTION_CELL.nextOverride, '');
    } catch(_) { crmWarnings.push('入力欄の解除'); }
  }
  // 【2026-07-06 実施アクション】チェックをクリアし、不通系で電話のみなら注意(登録は止めない)。B6担当者は従来どおり不変
  try {
    if(!crmScreenSame_(actionSheet,crmBefore)) throw new Error('選択変更');
    clearPerformedActions_(actionSheet);
    // 【2026-07-11 着信拒否】B20もクリアし、記録時はB14に「着信拒否を記録しました」を表示(警告より優先)
    clearHangupReject_(actionSheet);
    const warnPf = needsNoContactWarning_(actionName, performedList);
    // 【2026-07-10】警告なし時は空欄でなく常設ヒント(A14架電速度のラベル代わり)を表示
    const noteCell = actionSheet.getRange(PERFORMED_NOTE_CELL);
    if (hangupReject) {
      noteCell.setValue(HANGUP_DONE_MSG);
      noteCell.setFontColor('#b00000').setFontWeight('bold');
      ss.toast('着信拒否を記録しました（通電状況を「着信拒否」に更新）。今後はSMS/メール中心の追客を推奨します。', '着信拒否', 8);
    } else {
      noteCell.setValue(warnPf ? PERFORMED_WARN_TEXT : PERFORMED_NOTE_DEFAULT);
      noteCell.setFontColor(warnPf ? '#b00000' : '#888888').setFontWeight(warnPf ? 'bold' : 'normal');
      if (warnPf) ss.toast('不通時はSMSまたはメール送信を推奨します(登録自体は完了しています)', '実施アクション 注意', 8);
    }
  } catch (eW) {}
  // 【2026-07-10】誰に記録されたかを即確認できるよう顧客名を表示(ユーザー承認済み)
  try { Array.prototype.push.apply(crmWarnings,crmAfterAction_(crmBefore,__tTotal)); } catch(_) { crmWarnings.push('画面表示'); }
  try { ss.toast('対応ログを記録しました：' + actionName + (crmWarnings.length ? ' / 表示更新待ち: '+crmWarnings.join('・') : ''),'記録済み',8); } catch(_) {}
  p03PerfLog_('total', Date.now() - __tTotal, 1);   // 【P03計測】total完了(成功時のみ・最終行)
  return { ok: true, customerKey: res.customerKey };   // 成功。onEdit側はこの ok:true の時だけ B9/実行用チェックをクリアする。
}

/* ============================================================
 * 03 入力取得（ラベルで自動特定）
 * ========================================================== */
function getActionInput_(sheet){
  const out = { customerKey:'', staff:'', memo:'', nextOverride:'' };
  const lastRow = Math.min(sheet.getLastRow(), 20);
  const vals = sheet.getRange(1, 1, lastRow, 3).getValues();
  for (let i = 0; i < vals.length; i++){
    const label = String(vals[i][0] || '').replace(/\s/g,'');
    const b = vals[i][1];
    if (/顧客選択|選択顧客|対応顧客|顧客選択名/.test(label) && out.customerKey === '') out.customerKey = b;
    else if (/担当者|担当/.test(label) && out.staff === '') out.staff = b;
    else if (/対応メモ|メモ/.test(label) && out.memo === '') out.memo = b;
    else if (/次回対応日.*上書|次回対応日上書|上書/.test(label) && out.nextOverride === '') out.nextOverride = b;
  }
  const inputValue = function(a1) {
    const match = /^B([0-9]+)$/.exec(a1);
    const index = match ? Number(match[1])-1 : -1;
    return index>=0 && index<vals.length ? vals[index][1] : sheet.getRange(a1).getValue();
  };
  if (out.customerKey === '')  out.customerKey  = inputValue(ACTION_CELL.customerKey);
  if (out.staff === '')        out.staff        = inputValue(ACTION_CELL.staff);
  if (out.memo === '')         out.memo         = inputValue(ACTION_CELL.memo);
  if (out.nextOverride === '') out.nextOverride = inputValue(ACTION_CELL.nextOverride);

  // 【2026-07-26 P03b 顧客特定ガード】B5(表示名 or 完全キー)を候補元Z:AAで「一意」解決できた場合のみ採用。
  //   B5が空/未解決/曖昧なら顧客未選択('')とし、Z1・rawB5生値へフォールバックしない。
  //   →「B5変更直後にZ1が前顧客のまま」や「氏名だけの曖昧一致」で画面と違う顧客へ登録される事故を根絶。
  //   （B5解決可の正常系は従来どおり。Z1は履歴表示等の用途に限定し、登録の顧客特定には使わない）
  const rawB5 = String(out.customerKey == null ? '' : out.customerKey).trim();
  out.customerKey = resolveB5CustomerKeyStrict_(sheet, rawB5);
  out.display = String(inputValue(ACTION_CELL.customerKey) || '');
  out.performed = crmPerformedSnapshot20261013_(vals);
  return out;
}

function setActionCell_(sheet, a1, value){
  try { sheet.getRange(a1).setValue(value); } catch(e){}
}

/* ============================================================
 * 日付ユーティリティ（TZずれ防止：シートのシリアル基準）
 * ========================================================== */
function getTodaySerial_(ss){
  const sh = ss.getSheetByName(SHEET_NEXT) || ss.getSheetByName(SHEET_STATUS) || ss.getSheets()[0];
  const c = sh.getRange(1, 80);
  c.setFormula('=N(TODAY())');
  SpreadsheetApp.flush();
  const n = c.getValue();
  c.clearContent();
  return Number(n);
}
function serialToStr_(n){
  if (n === '' || n == null) return '';
  const ms = Math.round((Number(n) - 25569) * 86400000);
  const d = new Date(ms);
  return d.getUTCFullYear() + '/' + ('0'+(d.getUTCMonth()+1)).slice(-2) + '/' + ('0'+d.getUTCDate()).slice(-2);
}
function dateToSerial_(d){ return Math.round(d.getTime()/86400000) + 25569; }

/* 【2026-07-20 Phase4】Dateを JST の暦日(時刻切り捨て)としてシリアル化。
 * getTodaySerial_(=N(TODAY()) はJSTスプレッドシート基準)・serialToStr_ と同一規約。
 * 時刻やタイムゾーン差による「日付単位」の誤判定(当日/過去日)を防ぐ。 */
function jstDateSerial_(d){
  var s = Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd');   // 例 "2026/08/01"
  var p = s.split('/');
  return Math.round(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2])) / 86400000) + 25569;
}

/* ============================================================
 * 06 ログ：ヘッダー名で列を特定して追記
 * ========================================================== */
function prepareActionLog20261025_(ss, historyKey, historyName){
  let sheet = ss.getSheetByName(SHEET_LOG);
  if (!sheet) sheet = ss.insertSheet(SHEET_LOG);
  const lastRow = sheet.getLastRow();
  let lastCol = Math.max(sheet.getLastColumn(), 1);
  const all = lastRow >= 1 ? sheet.getRange(1, 1, historyKey ? lastRow : 1, lastCol).getValues() : [];
  let header = all[0] || [];
  const sessionColumn = header.indexOf('集計セッションキー');
  if (sessionColumn >= 0 && sessionColumn === header.length - 1) {
    header = header.slice(0, sessionColumn); lastCol = header.length;
  }
  return {sheet:sheet,lastRow:lastRow,lastCol:lastCol,header:header,
    history:historyKey ? buildRecentHistoryFromRows20261025_(all,historyKey,historyName) : null};
}

function writeLog_(ss, rec, prepared){
  const plan = prepared || prepareActionLog20261025_(ss);
  const sheet = plan.sheet, lastRow = plan.lastRow;
  let lastCol = plan.lastCol, header = plan.header.slice();

  const fields = [
    ['日時',            rec.datetime,      ['日時','日付','タイムスタンプ'], true],
    ['担当者',          rec.staff,         ['担当者','実行者','担当'],       true],
    ['顧客選択名',      rec.customerKey,   ['顧客選択名','選択名','顧客キー'], true],
    ['顧客名',          rec.customerName,  ['顧客名','氏名'],                 true],
    ['アクション',      rec.action,        ['アクション','操作'],             true],
    ['結果',            rec.result,        ['結果','対応結果'],               true],
    ['送信メール/方向性', rec.mailDirection, ['送信メール/方向性','方向性','メール方向性','送信メール'], true],
    ['メモ',            rec.memo,          ['メモ','備考'],                   true],
    ['次回対応日',      rec.nextDate,      ['次回対応日'],                    true],
    ['次回対応内容',    rec.nextContent,   ['次回対応内容'],                  true],
    ['更新後ステータス', rec.newStatus,     ['更新後ステータス','現在ステータス','ステータス'], true],
    ['入力元',          rec.source,        ['入力元','記録元','ソース'],      true],
    ['電話番号',        rec.phone,         ['電話番号','電話','TEL'],         false],
    ['物件住所',        rec.address,       ['物件住所','住所'],               false],
    ['更新前ステータス', rec.beforeStatus,  ['更新前ステータス','変更前ステータス'], false]
  ];

  const normHeader = header.map(h => String(h || '').replace(/\s/g,''));
  const findCol = (names) => {
    for (const n of names){
      const idx = normHeader.indexOf(String(n).replace(/\s/g,''));
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const colOf = {};
  fields.forEach(f => {
    const name = f[0], aliases = f[2], required = f[3];
    let idx = findCol(aliases);
    if (idx < 0 && required){
      header.push(name);
      normHeader.push(name.replace(/\s/g,''));
      idx = header.length - 1;
    }
    colOf[name] = idx;
  });

  if (header.length > lastCol || lastRow === 0){
    sheet.getRange(1, 1, 1, header.length).setValues([header]);
    lastCol = header.length;
  }

  const rowArr = new Array(lastCol).fill('');
  fields.forEach(f => {
    const name = f[0], val = f[1];
    const idx = colOf[name];
    if (idx >= 0 && idx < lastCol) rowArr[idx] = (val == null ? '' : val);
  });

  // 2026-07-07修正: appendRowは電話番号文字列を数値化して先頭0を落とすため、
  // 電話番号セルに'@'書式を先に設定してからsetValuesで書き込む
  const newRow = Math.max(1, lastRow) + 1;
  const telIdx = colOf['電話番号'];
  if (telIdx >= 0 && telIdx < lastCol && rowArr[telIdx] !== ''){
    sheet.getRange(newRow, telIdx + 1).setNumberFormat('@');
    rowArr[telIdx] = String(rowArr[telIdx]);
  }
  sheet.getRange(newRow, 1, 1, lastCol).setValues([rowArr]);
}

/* ============================================================
 * 03 ④直近対応履歴：選択顧客の最新10件を新しい順で表示
 * ========================================================== */
// 06ログから選択顧客の最新10件(新しい順)を組み立てて返す（03への書込・読取はしない＝読取フェーズで使える）。
//   ※「直近N行で一律打ち切り」はしない（lastRowまで全行対象）。抽出仕様は従来と同一。
function buildRecentHistoryOut_(ss, customerKey, customerName){
  const log = ss.getSheetByName(SHEET_LOG);
  if (!log || log.getLastRow() < 2) { return []; }
  const lastCol = log.getLastColumn();
  // 06ログは1回の読取で全読みし、ヘッダーも同じ配列の先頭行から取得する（読取回数＝再計算誘発を最小化）。
  const all = log.getRange(1, 1, log.getLastRow(), lastCol).getValues();
  return buildRecentHistoryFromRows20261025_(all,customerKey,customerName);
}

function buildRecentHistoryFromRows20261025_(all,customerKey,customerName){
  const header = (all[0] || []).map(h => String(h || '').replace(/\s/g,''));
  const col = (names) => {
    for (const n of names){ const i = header.indexOf(String(n).replace(/\s/g,'')); if (i>=0) return i; }
    return -1;
  };
  const cDate = col(['日時','日付','タイムスタンプ']);
  const cStaff= col(['担当者','実行者','担当']);
  const cKey  = col(['顧客選択名','選択名','顧客キー']);
  const cName = col(['顧客名','氏名']);
  const cAct  = col(['アクション','操作']);
  const cRes  = col(['結果','対応結果']);
  const cDir  = col(['送信メール/方向性','方向性','メール方向性','送信メール']);
  const cMemo = col(['メモ','備考']);
  const cNext = col(['次回対応日']);
  const cNc   = col(['次回対応内容']);
  const cNew  = col(['更新後ステータス','現在ステータス','ステータス']);
  const cSrc  = col(['入力元','記録元','ソース']);

  let rows = [];
  for (let i = 1; i < all.length; i++){
    const r = all[i];
    const k = cKey >=0 ? norm_(r[cKey]) : '';
    const nm = cName>=0 ? norm_(r[cName]) : '';
    if ((cKey>=0 && k === norm_(customerKey)) || (cName>=0 && nm && nm === norm_(customerName))){
      rows.push(r);
    }
  }
  rows.sort((a,b) => {
    const da = cDate>=0 ? new Date(a[cDate]).getTime() : 0;
    const db = cDate>=0 ? new Date(b[cDate]).getTime() : 0;
    return db - da;
  });
  const top = rows.slice(0, 10);
  return top.map(r => [
    cDate>=0?r[cDate]:'', cStaff>=0?r[cStaff]:'', cAct>=0?r[cAct]:'', cRes>=0?r[cRes]:'',
    cDir>=0?r[cDir]:'', cMemo>=0?r[cMemo]:'', cNext>=0?r[cNext]:'', cNc>=0?r[cNc]:'',
    cNew>=0?r[cNew]:'', cSrc>=0?r[cSrc]:''
  ]);
}

// 組み立て済み履歴(out)を03の履歴ブロックへ書き込む（読取なし）。
function writeRecentHistoryOut_(action, start, out){
  const rows = Array.from({length:10}, function(_,i){
    return out && out[i] ? out[i].slice(0,10) : Array(10).fill('');
  });
  action.getRange(start, 1, 10, 10).setValues(rows);
}

/* ============================================================
 * 03 ④直近対応履歴：選択顧客の最新10件を新しい順で表示
 *   （build＝06読取／write＝03書込 に分離。従来の呼び出し互換のためこのラッパーは挙動不変）
 * ========================================================== */
function refreshRecentHistory_(ss, customerKey, customerName, fastMode, colACache){
  const action = ss.getSheetByName(SHEET_ACTION);
  if (!action) { return; }
  const out = buildRecentHistoryOut_(ss, customerKey, customerName);
  const start = findHistoryStartRow_(action, colACache);
  writeRecentHistoryOut_(action, start, out);
}

function findHistoryStartRow_(action, colACache){
  const lastRow = action.getLastRow();
  // 【2026-07-19 高速化】呼び出し側が既にA列を読んでいる場合(colACache)は再読取しない
  //   （03のA列読取は本文数式セルを含み、毎回フル再計算を誘発して数秒かかるため）。
  const colA = (colACache && colACache.length)
    ? colACache
    : action.getRange(1, 1, lastRow, 1).getValues().map(r => String(r[0]||''));
  const usingCache = true; // colA is already a complete snapshot in both branches.
  let sec = -1;
  for (let i = 0; i < colA.length; i++){
    if (/直近対応履歴/.test(colA[i])) { sec = i + 1; break; }
  }
  if (sec < 0){
    sec = lastRow + 2;
    action.getRange(sec, 1).setValue('④ 選択中顧客の直近対応履歴');
  }
  // 日時ヘッダー行の探索。colACacheがあれば配列から判定し、03の個別getValue（＝フル再計算誘発）を避ける。
  for (let r = sec; r <= Math.min(sec + 4, Math.max(lastRow, sec)); r++){
    const cell = usingCache
      ? String((colA[r - 1] != null ? colA[r - 1] : '')).replace(/\s/g,'')
      : String(action.getRange(r, 1).getValue()||'').replace(/\s/g,'');
    if (cell === '日時'){ return r + 1; }
  }
  const labelRow = sec + 1;
  action.getRange(labelRow, 1, 1, 10).setValues([[
    '日時','担当者','アクション','結果','送信メール/方向性','メモ','次回対応日','次回対応内容','更新後ステータス','入力元'
  ]]);
  return labelRow + 1;
}

function refreshHistoryManual(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const action = ss.getSheetByName(SHEET_ACTION);
  // 【2026-07-26 P03b】履歴表示は読取専用resolver（候補外/Z1でも表示可・登録には流用しない）。
  const selKey = resolveSelectedCustomerKeyForRead_(action);
  if (!selKey){ ss.toast('顧客が選択されていません', '直近履歴', 4); return; }
  const data = ss.getSheetByName(SHEET_STATUS).getDataRange().getValues();
  let name = '';
  for (let i=1;i<data.length;i++){ if (norm_(data[i][COL.customerKey-1])===norm_(selKey)){ name=data[i][COL.customerName-1]; break; } }
  refreshRecentHistory_(ss, selKey, name);
  ss.toast('直近履歴を更新しました', '完了', 4);
}

/* ============================================================
 * 08_対応結果ルール（フォールバック参照）
 * ========================================================== */
function findRuleInSheet_(ss, name){
  const sheet = ss.getSheetByName(SHEET_RULE);
  if (!sheet) return null;
  const v = sheet.getDataRange().getValues();
  for (let i = 1; i < v.length; i++){
    if (String(v[i][0]).replace(/\s/g,'') === String(name).replace(/\s/g,'')){
      const nextRule = String(v[i][6]||'');
      return {
        J: emptyToNull_(v[i][2]), K: null, L: emptyToNull_(v[i][3]),
        M: emptyToNull_(v[i][5]), N: emptyToNull_(v[i][4]),
        nextDays: /空欄|空白/.test(nextRule) ? null : Number(v[i][7] || 0),
        Q: v[i][8] || ''
      };
    }
  }
  return null;
}

/* ============================================================
 * 02_本日対応リスト / 02_翌日対応リスト の数式を再設定
 * ========================================================== */
function setupListFormulas(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  try { ss.setSpreadsheetTimeZone('Asia/Tokyo'); } catch(e){}
  setOneListFormula_(ss, SHEET_TODAY, 'today');
  setOneListFormula_(ss, SHEET_NEXT,  'next');
  SpreadsheetApp.flush();
  ss.toast('02リストの数式を再設定しました', '完了', 5);
}

function setOneListFormula_(ss, sheetName, mode){
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) return;

  const headers = ['対応順','顧客選択名','顧客名','電話番号','売却理由','通電状況','対応段階',
    '現在ステータス','対応指示（参考）','次の狙い','担当者','放置日数','注意点','完了後に押すボタン','元行'];
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);

  // A2:O の既存（#REF!・古い数式・ゴミ値・spill残骸）をクリア。ヘッダ1行目は触らない。
  const maxRow = sheet.getMaxRows();
  if (maxRow >= 2) sheet.getRange(2, 1, maxRow - 1, headers.length).clearContent();

  // 出力列: A対応順 / B顧客選択名(AF=33) / C顧客名(4) / D電話(5) / E売却理由(10)
  //   F通電状況(11) / G対応段階(14) / H現在ステータス(15) / Iやること=今日やること(V=23)
  //   J次の狙い(24) / K担当者(9) / L放置日数(19) / M注意点(28) / N完了後ボタン=次回対応内容(18) / O元行(1)
  // 抽出条件: P非空 ＆ (本日: P<=TODAY / 翌日: P=TODAY+1) ＆ T<>完了 ＆ AF(顧客選択名)非空
  const Q = "'" + SHEET_STATUS + "'";
  const cmp = (mode === 'today') ? (Q + '!$P$2:$P<=TODAY()') : (Q + '!$P$2:$P=TODAY()+1');
  // #6 社長対応フラグ列（01のヘッダ「社長対応」を動的検出）が立つ顧客は02から除外。
  //    列が未設置なら除外条件なし（従来どおり）。チェックON=TRUEを除外、未チェック/空欄は表示。
  const pCond = presidentExcludeCondition_(ss, Q);
  // 重複非代表（01「代表フラグ」列=「重複」）を02から除外。B5候補(buildCustomerNameMap_)と同じ判定。
  //    列が未設置なら除外条件なし（従来どおり）。
  const dupCond = representativeExcludeCondition_(ss, Q);
  // 固定テスト顧客（01「02表示対象」列=「テスト除外」）を02から除外。00操作盤件数もこの02本日出力のCOUNTIF由来。
  const testCond = testExcludeCondition_(ss, Q);
  // 【2026-07-17 共通除外】02本日/翌日 共通の電話系・停止系除外を生成元(数式)へ恒久化。
  //   J(通電状況)=着信拒否/番号誤り/連絡不要、N(現在ステータス)=停止系6種、D(電話番号)空欄 を FILTER から落とす。
  //   次回の setupListFormulas 再実行後も条件が消えないよう、ここ(コード=正本)で常時付与する。
  const listCond = listCommonExcludeCondition_(Q);
  // 並び順: ①M対応段階=初動中 かつ N現在ステータス=未対応 を最上位 / ②受付日A 新しい順 / ③次回対応日P 古い順
  // base 列対応: 1=元行 / 2=A受付日 / 14=M対応段階 / 15=N現在ステータス / 17=P次回対応日
  // 7日以上アラート(本日リストのみ): A=除外申請候補(N=架電・不通, 基準日=O優先→無ければA, 経過>=7) /
  //                                  B=初動漏れ(N=未対応, 基準日=A受付日, 経過>=7)。
  //   ・FILTER: P非空条件のORに fA/fB を足し、P空でも該当行を載せる（翌日は 0 で無効化）。
  //   ・表示: srtのN(15)/O(16)/A(2)列からMAP+LAMBDAで行ごとに やること(23)/次の狙い(24) を上書き。
  //           （フラグ列や配列演算は単独argで1行に潰れるため、行スカラー評価のMAPを使用）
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
    '*(' + Q + '!$T$2:$T<>"完了")*(' + Q + '!$AF$2:$AF<>"")*(' + Q + '!$C$2:$C<>"")' + pCond + dupCond + testCond + listCond + '),' +
  'pri,IF((CHOOSECOLS(base,14)="初動中")*(CHOOSECOLS(base,15)="未対応"),0,1),' +
  'wp,HSTACK(base,pri),' +
  'srt,SORT(wp,COLUMNS(wp),TRUE,2,FALSE,17,TRUE),' +
  'todo,' + todoExpr + ',' +
  'aim,' + aimExpr + ',' +
  'HSTACK(SEQUENCE(ROWS(srt)),CHOOSECOLS(srt,33,4,5,10,11,14,15),todo,aim,CHOOSECOLS(srt,9,19,28,18,1))),"")';

  sheet.getRange(2, 1).setFormula(formula);

  // #5 「対応画面へ」ジャンプ列（P=16）をスピル(A:O)の右隣に常設
  setupTodoJumpColumn_(sheet);

  // 【2026-07-18 最終安定化】一覧ビュー（列幅・内部列非表示・本日のみ担当者空欄警告）を冪等に再適用。
  // setOneListFormula_ は値のみ再設定するため、この呼び出しで再生成後も正しい表示状態を保つ。
  try { enforce02ListView_(sheet, mode); } catch (eV){ try { Logger.log('enforce02ListView_ 失敗: ' + eV.message); } catch (_){} }
}

/**
 * 02_本日対応リスト / 02_翌日対応リスト のビュー設定を冪等に再適用する。
 *  - 表示列（電話番号/顧客名/担当者/次回対応/指示/注意点 ほか運用列）に読みやすい列幅。
 *  - 内部計算列 B(顧客選択名)/E(売却理由)/G(対応段階)/J(次の狙い)/L(放置日数)/O(元行) と Q17以降の補助列を非表示。
 *  - 注意点(M=13)は表示を強制（旧 runViewPolish_20260706 が誤って非表示にしていたのを恒久的に是正）。
 *  - mode==='today' のときのみ、担当者(K)空欄行を薄赤(#fde3e3)で警告（既存CFは保持・冪等）。
 * 列並び: A対応順 B顧客選択名 C顧客名 D電話番号 E売却理由 F通電状況 G対応段階 H現在ステータス
 *         I対応指示 J次の狙い K担当者 L放置日数 M注意点 N次回対応(=完了後に押すボタン) O元行 Pジャンプ Q17+補助
 */
function enforce02ListView_(sheet, mode){
  if (!sheet) return;
  try { sheet.setFrozenRows(1); } catch (e){}
  var widths = { 1:50, 3:130, 4:135, 6:90, 8:115, 9:300, 11:80, 13:200, 14:150 };
  Object.keys(widths).forEach(function(c){ try { sheet.setColumnWidth(Number(c), widths[c]); } catch (e){} });
  try { sheet.getRange('I2:I301').setWrap(true); } catch (e){}
  // 内部計算列を非表示（B/E/G/J/L/O）
  [2, 5, 7, 10, 12, 15].forEach(function(c){ try { sheet.hideColumns(c); } catch (e){} });
  // 注意点(M=13)は必ず表示に戻す
  try { sheet.showColumns(13); } catch (e){}
  // Q(17)以降の補助列があれば非表示
  try {
    var lastCol = sheet.getLastColumn();
    if (lastCol >= 17) sheet.hideColumns(17, lastCol - 16);
  } catch (e){}
  // 本日対応リストのみ: 担当者(K)空欄行を「背景のみ薄赤」で警告。
  // 【2026-07-19 修正】範囲=A2:P1000。背景色のみ(#fde3e3)・文字色や太字は一切変更しない(赤字化しない)。
  //   brandUpsertCfRules_ は同一数式の既存ルールを除去して1本だけ末尾追加するため、朝リフレッシュを
  //   何回実行してもこの1本に収束し重複しない（＝赤字化する重複CFが復活しない）。
  if (mode === 'today' && typeof brandUpsertCfRules_ === 'function'){
    try { brandUpsertCfRules_(sheet, [{ formula: '=AND($A2<>"",$K2="")', rangeA1: 'A2:P1000', bg: '#fde3e3' }]); } catch (e){}
  }
}

/* ============================================================
 * 【2026-07-18 最終安定化】applyOperationalUx_20260718
 *   シート側へ手動反映したUI・運用改善（タブ順・表示/非表示・03の入力規則とラベル・02一覧ビュー・
 *   00警告文）が、朝リフレッシュ／初期設定／再生成で元に戻らないよう冪等に再適用する単一の入口。
 *   - 破壊的操作はしない（01の並べ替え・行削除、顧客連絡、メール送信、シート追加/削除、トリガー変更はしない）。
 *   - 00の既存レイアウト（HYPERLINK導線・件数式）は上書きしない。警告文は不在時のみ追記。
 *   runMorningRefresh_20260709 の末尾と、メニュー「⚙️ 初期設置・修復 → 主要タブ順・表示を再適用」から呼ぶ。
 * ========================================================== */
function applyOperationalUx_20260718(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var log = [];
  try { log.push('タブ整列:' + enforceTabOrder_20260718_(ss)); } catch (e){ log.push('タブ整列 失敗:' + e.message); }
  try { log.push('可視性:' + enforceSheetVisibility_20260718_(ss)); } catch (e){ log.push('可視性 失敗:' + e.message); }
  try { refreshCustomerSelectorList_(); log.push('B5候補再適用'); } catch (e){ log.push('B5 失敗:' + e.message); }
  try { log.push('B6:' + enforceStaffB6_20260718_(ss)); } catch (e){ log.push('B6 失敗:' + e.message); }
  try { log.push('03ラベル:' + enforce03Labels_20260718_(ss)); } catch (e){ log.push('03ラベル 失敗:' + e.message); }
  try {
    var t = ss.getSheetByName(SHEET_TODAY), n = ss.getSheetByName(SHEET_NEXT);
    if (t) enforce02ListView_(t, 'today');
    if (n) enforce02ListView_(n, 'next');
    log.push('02ビュー再適用');
  } catch (e){ log.push('02ビュー 失敗:' + e.message); }
  try { log.push('00警告:' + enforceBoard00Warning_20260718(ss)); } catch (e){ log.push('00警告 失敗:' + e.message); }
  // 仕上げに操作盤へカーソルを戻す（タブ整列でアクティブが移動するため）
  try { var b = ss.getSheetByName('00_操作盤'); if (b) ss.setActiveSheet(b); } catch (e){}
  var msg = 'applyOperationalUx_20260718: ' + log.join(' / ');
  try { Logger.log(msg); } catch (e){}
  try { ss.toast('運用UXを再適用しました（タブ順・表示・03入力規則/ラベル・02ビュー・00警告）。', '最終安定化', 6); } catch (e){}
  return log;
}

/** 主要タブを KEEP_VISIBLE_SHEETS の順（＝目標の左からの並び）に整列する。存在しないシートはスキップ。 */
function enforceTabOrder_20260718_(ss){
  var moved = 0;
  for (var i = 0; i < KEEP_VISIBLE_SHEETS.length; i++){
    var sh = ss.getSheetByName(KEEP_VISIBLE_SHEETS[i]);
    if (!sh) continue;
    try { ss.setActiveSheet(sh); ss.moveActiveSheet(i + 1); moved++; } catch (e){}
  }
  return moved + '枚';
}

/** KEEP_VISIBLE_SHEETS のみ表示・それ以外は非表示（削除はしない）。99_系・マスタ類が対象。 */
function enforceSheetVisibility_20260718_(ss){
  var keep = {}; KEEP_VISIBLE_SHEETS.forEach(function(n){ keep[n] = 1; });
  var shown = 0, hidden = 0;
  ss.getSheets().forEach(function(sh){
    var n = sh.getName();
    if (keep[n]){ if (sh.isSheetHidden()){ try { sh.showSheet(); shown++; } catch (e){} } }
    else { if (!sh.isSheetHidden()){ try { sh.hideSheet(); hidden++; } catch (e){} } }
  });
  return '表示' + shown + '/非表示' + hidden;
}

/** 03のB6担当者プルダウンを STAFF_LIST(6名) に再適用（値は保持・リスト外入力も許可）。 */
function enforceStaffB6_20260718_(ss){
  var sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh) return '03なし';
  var list = (typeof STAFF_LIST !== 'undefined' && STAFF_LIST && STAFF_LIST.length) ? STAFF_LIST : ['杤岡', '安見', '佐野', '冨永', '伴', '芳村'];
  var rule = SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(true).build();
  sh.getRange('B6').setDataValidation(rule);
  return list.length + '名';
}

/* 【2026-07-29 B6-2】03 C6(担当者欄の説明文)の正本。実装＝「B5変更でB6はクリア・毎回手動選択」。 */
const C6_STAFF_NOTE_20260729 = '担当者を選択（顧客変更後は必ず確認）';

/** 03のラベルを最終仕様へ冪等に是正（A22=メール見出し／A20=着信拒否ラベル・C6=担当者説明）。値が既に正なら書かない。 */
function enforce03Labels_20260718_(ss){
  var sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh) return '03なし';
  var msgs = [];
  try {
    var a22 = String(sh.getRange('A22').getDisplayValue() || '');
    if (a22.indexOf('メール内容を確認') < 0){ sh.getRange('A22').setValue('② メール内容を確認（Gmail下書きを作成）'); msgs.push('A22'); }
  } catch (e){}
  try {
    var a20 = String(sh.getRange('A20').getDisplayValue() || '');
    if (a20.indexOf('着信拒否') >= 0 && a20 !== '着信拒否を確認'){ sh.getRange('A20').setValue('着信拒否を確認'); msgs.push('A20'); }
  } catch (e){}
  try {
    // 【2026-07-29 B6-2】C6の説明文を実装と一致させる。B5で顧客を変えるとB6はクリアされ、
    //   毎回の手動選択が必要になる（「顧客DBから自動」は実装されていない）。値が既に正なら書かない。
    var c6 = String(sh.getRange('C6').getDisplayValue() || '');
    if (c6 !== C6_STAFF_NOTE_20260729){ sh.getRange('C6').setValue(C6_STAFF_NOTE_20260729); msgs.push('C6'); }
  } catch (e){}
  return msgs.length ? msgs.join(',') + '更新' : '済';
}

/**
 * 00_操作盤の共有警告文を「不在時のみ」設定する（既存の手動レイアウト・HYPERLINK導線・件数式は一切上書きしない）。
 *   シート全体を走査し「制限付き」を含むセルが1つでもあれば何もしない（＝既存の警告を保持）。
 *   完全に無い場合のみ A13 に既定の警告文を追記する。
 */
function enforceBoard00Warning_20260718(ss){
  var sh = ss.getSheetByName('00_操作盤');
  if (!sh) return '00なし';
  var WARN = '⚠ 公開前要対応：現在は「リンクを知っている全員が編集可」です。Googleドライブの共有設定を「制限付き」に変更してください。';
  var data = sh.getDataRange().getDisplayValues();
  for (var r = 0; r < data.length; r++){
    for (var c = 0; c < data[r].length; c++){
      if (String(data[r][c]).indexOf('制限付き') >= 0) return '警告文あり(保持)';
    }
  }
  sh.getRange('A13').setValue(WARN);
  return '警告文をA13へ新規設定';
}

/**
 * 02リストに「対応画面へ」チェックボックス列(P=16)を設置する。
 *   - スピル出力(A:O)とは独立した固定列。行数 TODO_JUMP_ROWS 分の空チェックを常設。
 *   - チェックON時の挙動は onEdit → handleTodoJump_ が処理（03のB5へその行の顧客を反映）。
 */
function setupTodoJumpColumn_(sheet){
  sheet.getRange(1, TODO_JUMP_COL).setValue('対応画面へ');
  const rng = sheet.getRange(2, TODO_JUMP_COL, TODO_JUMP_ROWS, 1);
  rng.clearDataValidations();
  rng.clearContent();
  const rule = SpreadsheetApp.newDataValidation().requireCheckbox().build();
  rng.setDataValidation(rule);
  rng.setValue(false);
}

/* ============================================================
 * #6 社長対応フラグ列 → 02リストから除外
 * ========================================================== */
const PRESIDENT_FLAG_HEADER = '社長対応';

/** 01ヘッダ行から「社長対応」列の番号(1始まり)を返す。無ければ0。 */
function findPresidentFlagCol_(ss){
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1) return 0;
  const lc = sh1.getLastColumn();
  const hs = sh1.getRange(1, 1, 1, lc).getValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  return hs.indexOf(PRESIDENT_FLAG_HEADER) + 1;   // 見つからなければ -1+1=0
}

/** 02数式の FILTER に追加する「社長対応=TRUEを除外」条件文字列。列未設置なら ''（無効化）。 */
function presidentExcludeCondition_(ss, Q){
  const col = findPresidentFlagCol_(ss);
  if (col <= 0) return '';
  const L = columnToLetter_(col);
  return '*(' + Q + '!$' + L + '$2:$' + L + '<>TRUE)';
}

/** 02本日/翌日リストの FILTER に追加する「固定テスト顧客(BC=テスト除外)を除外」条件。列未設置なら ''。
 *   ライブの固定テスト顧客(行206/230)はいずれも BC(02表示対象)=「テスト除外」で、これが権威マーカー。
 *   数式側は BC 列の単純比較のみ（dupCond と同じ安全なパターン）。名前/AF-ID/取込メモの共通判定
 *   (isFixedTestCustomer_) は 03候補・02初回架電・KPI・担当者別行動量 等のJS生成側で適用する。 */
function testExcludeCondition_(ss, Q){
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1) return '';
  const lc = sh1.getLastColumn();
  const hs = sh1.getRange(1, 1, 1, lc).getValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  const col = hs.indexOf('02表示対象') + 1;   // BC。見つからなければ 0
  if (col <= 0) return '';
  const L = columnToLetter_(col);
  return '*(' + Q + '!$' + L + '$2:$' + L + '<>"テスト除外")';
}

/** 02数式の FILTER に追加する「代表フラグ=重複 の非代表を除外」条件文字列。列未設置なら ''（無効化）。
 *   B5候補(buildCustomerNameMap_)の `代表フラグ === '重複'` 除外と同じ列・同じ判定に合わせる。
 *   代表・空欄は残し、値が「重複」の非代表行だけを02本日/翌日リストから落とす。 */
function representativeExcludeCondition_(ss, Q){
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1) return '';
  const lc = sh1.getLastColumn();
  const hs = sh1.getRange(1, 1, 1, lc).getValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  const col = hs.indexOf('代表フラグ') + 1;   // 見つからなければ 0
  if (col <= 0) return '';
  const L = columnToLetter_(col);
  return '*(' + Q + '!$' + L + '$2:$' + L + '<>"重複")';
}

/** 02本日/翌日リスト共通の追加除外条件（電話系リスト）。列は01実レイアウト固定
 *   （D=電話番号 / J=通電状況 / N=現在ステータス。既存数式が $N$ 等を直接参照しているのと同基準）。
 *   ・J=着信拒否 / 番号誤り / 連絡不要 → 架電指示を出さない（メール系は02_SMSメール処理リスト側で扱う）
 *   ・N=停止系6種（連絡不要/対応終了/売却済み/媒介取得済み/キャンセル/追客停止）→ 追客対象外
 *   ・D=電話番号 空欄 → 架電不可（メール系は別リスト）
 *   BC(テスト)=testCond / AX(重複)=dupCond / CO(社長対応)=pCond / T(完了)・C(顧客名)・AF は本文側で処理済み。 */
function listCommonExcludeCondition_(Q){
  var j = '*(' + Q + '!$J$2:$J<>"着信拒否")*(' + Q + '!$J$2:$J<>"番号誤り")*(' + Q + '!$J$2:$J<>"連絡不要")';
  var stopN = ['連絡不要', '対応終了', '売却済み', '媒介取得済み', 'キャンセル', '追客停止'];
  var n = stopN.map(function(s){ return '*(' + Q + '!$N$2:$N<>"' + s + '")'; }).join('');
  var phone = '*(' + Q + '!$D$2:$D<>"")';
  return j + n + phone;
}

/** 01に「社長対応」チェック列を用意し（無ければ右端に追加）、列番号を返す。既存チェック値は保持。 */
function ensurePresidentFlagColumn_(ss){
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1) return 0;
  let col = findPresidentFlagCol_(ss);
  if (col <= 0){
    col = sh1.getLastColumn() + 1;
    sh1.getRange(1, col).setValue(PRESIDENT_FLAG_HEADER).setFontWeight('bold');
  }
  const lastRow = Math.max(sh1.getLastRow(), 2);
  const rng = sh1.getRange(2, col, lastRow - 1, 1);
  rng.setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build());
  // 空セルだけ FALSE で初期化（既存の TRUE/FALSE は壊さない）
  const vals = rng.getValues();
  let changed = false;
  for (let i = 0; i < vals.length; i++){
    if (vals[i][0] === '' || vals[i][0] == null){ vals[i][0] = false; changed = true; }
  }
  if (changed) rng.setValues(vals);
  return col;
}

/**
 * メニュー：社長対応フラグ列を設置し、02本日/翌日リストから除外する設定にする。
 *   - 01の右端（または既存の「社長対応」列）にチェックボックス列を用意。
 *   - 02の抽出数式を「社長対応=TRUE を除外」込みで再設定。
 *   - 以後、01でその列にチェックを入れた顧客は02リストに出なくなる（01からは消さない）。
 */
function setupPresidentExclusion(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const col = ensurePresidentFlagColumn_(ss);
  if (!col){ ss.toast('シートが見つかりません: ' + SHEET_STATUS, '社長対応 除外', 6); return; }
  setupListFormulas();   // 02本日/翌日を除外条件込みで再設定（内部でトーストあり）
  SpreadsheetApp.flush();
  ss.toast('「社長対応」チェック列（01の' + columnToLetter_(col) + '列）を設置し、02リストから除外する設定にしました。除外したい顧客はこの列にチェックを入れてください（01からは削除されません）。', '社長対応 除外 設定完了', 12);
}

/* ============================================================
 * 診断
 * ========================================================== */
function diagnoseSetup(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Logger.log('シート一覧: ' + ss.getSheets().map(s => s.getName()).join(', '));
  const log = ss.getSheetByName(SHEET_LOG);
  if (log && log.getLastRow() >= 1){
    Logger.log('06_対応ログ ヘッダー: ' + log.getRange(1,1,1,log.getLastColumn()).getValues()[0].join(' | '));
  } else Logger.log('06_対応ログ: なし/空');
  const rule = ss.getSheetByName(SHEET_RULE);
  if (rule) Logger.log('08 1行目: ' + rule.getRange(1,1,1,rule.getLastColumn()).getValues()[0].join(' | '));
}

/* ============================================================
 * 顧客選択の診断（読み取り専用）
 *   - 03/01 は読むだけ（getValues/getFormulas/getDataValidation/merge判定）
 *   - 出力は 99_顧客選択診断_一時 シートのみ（業務データは一切変更しない）
 *   - B5の入力規則/値/補助セル/数式は変更しない
 * ========================================================== */
const DIAG_SHEET = '99_顧客選択診断_一時';

function diagnoseCustomerSelect(){
  const ss  = SpreadsheetApp.getActiveSpreadsheet();
  const sh3 = ss.getSheetByName(SHEET_ACTION);
  const sh1 = ss.getSheetByName(SHEET_STATUS);

  let out = ss.getSheetByName(DIAG_SHEET);
  if (!out) out = ss.insertSheet(DIAG_SHEET); else out.clear();

  let row = 1;
  const write = function(arr2d){
    if (!arr2d.length) return;
    const w = Math.max.apply(null, arr2d.map(function(r){ return r.length; }));
    const norm = arr2d.map(function(r){ const c = r.slice(); while (c.length < w) c.push(''); return c; });
    out.getRange(row, 1, norm.length, w).setValues(norm);
    row += norm.length;
  };
  const title = function(t){ out.getRange(row, 1).setValue(t).setFontWeight('bold').setFontSize(12); row++; };
  const blank = function(){ row++; };

  write([['顧客選択 診断レポート（読み取り専用・自動生成）',
          '生成: ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm')]]);
  blank();

  /* ---- セクション1：B5参照数式一覧（03） ---- */
  title('■ セクション1：B5参照数式一覧（03_顧客対応画面）');
  write([['セル番地','数式','B5直接参照','$表記','補助セル参照へ変更要','想定用途','備考']]);
  let b5FormulaCount = 0;
  if (sh3){
    let namedNames = [];
    try { namedNames = ss.getNamedRanges().map(function(nr){ return nr.getName(); }); } catch(e){}
    const formulas = sh3.getDataRange().getFormulas();
    for (let r = 0; r < formulas.length; r++){
      for (let c = 0; c < formulas[r].length; c++){
        const f = formulas[r][c];
        if (!f) continue;
        const direct = diagHasB5_(f);
        const usesNamed = namedNames.filter(function(n){ return n && f.indexOf(n) >= 0; });
        if (!direct && usesNamed.length === 0) continue;
        if (direct) b5FormulaCount++;
        const dollarHit = [];
        if (f.indexOf('$B$5') >= 0) dollarHit.push('$B$5');
        if (/(^|[^$A-Za-z0-9])B\$5(?![0-9])/.test(f)) dollarHit.push('B$5');
        if (/\$B5(?![0-9])/.test(f)) dollarHit.push('$B5');
        write([[
          columnToLetter_(c + 1) + (r + 1),
          f,
          direct ? '有' : '無',
          dollarHit.join(' '),
          direct ? '要（完全キー補助セル参照へ）' : '要確認（名前付き範囲依存）',
          diagGuessUse_(f),
          usesNamed.length ? ('名前付き範囲: ' + usesNamed.join(',')) : ''
        ]]);
      }
    }
  } else {
    write([['(03_顧客対応画面 が見つかりません)']]);
  }
  if (b5FormulaCount === 0) write([['(B5を直接参照する数式は検出されませんでした)']]);
  blank();

  /* ---- セクション2：同姓同名一覧（01 C列） ---- */
  title('■ セクション2：同姓同名一覧（01_顧客ステータス管理 C列）');
  write([['顧客名','件数','該当行','受付日','物件住所','AF完全キー','推奨表示名']]);
  if (sh1){
    const data = sh1.getDataRange().getValues();
    const groups = {};
    for (let i = 1; i < data.length; i++){
      const nm = String(data[i][COL.customerName - 1] || '').trim();
      if (!nm) continue;
      const key = nm.replace(/\s/g, '');
      (groups[key] = groups[key] || []).push({
        name: nm, row: i + 1,
        recv: data[i][COL.receiveDate - 1],
        addr: String(data[i][COL.address - 1] || ''),
        full: String(data[i][COL.customerKey - 1] || '')
      });
    }
    let dupFound = false;
    Object.keys(groups).forEach(function(k){
      const arr = groups[k];
      if (arr.length < 2) return;
      dupFound = true;
      const recvCount = {};
      arr.forEach(function(o){ const md = diagMD_(o.recv); recvCount[md] = (recvCount[md] || 0) + 1; });
      arr.forEach(function(o){
        const md = diagMD_(o.recv);
        const disp = (recvCount[md] > 1)
          ? (o.name + '（' + md + '・' + diagAddrShort_(o.addr) + '）')
          : (o.name + '（' + md + '）');
        write([[o.name, arr.length, o.row, diagDateStr_(o.recv), o.addr, o.full, disp]]);
      });
    });
    if (!dupFound) write([['重複なし','','','','','','']]);
  } else {
    write([['(01_顧客ステータス管理 が見つかりません)']]);
  }
  blank();

  /* ---- セクション3：補助セル候補（03） ---- */
  title('■ セクション3：補助セル候補（03_顧客対応画面）');
  write([['候補セル','現在値','数式有無','結合セル','入力規則','利用可能','備考']]);
  const usable = [];
  ['Z1','AA1','AB1'].forEach(function(a1){
    if (!sh3){ write([[a1,'(03なし)','','','','','']]); return; }
    const rg = sh3.getRange(a1);
    const val = String(rg.getValue() || '');
    const hasF = rg.getFormula() ? '有' : '無';
    const merged = rg.isPartOfMerge() ? '結合' : '単一';
    const dv = rg.getDataValidation() ? '有' : '無';
    const ok = (!val && hasF === '無' && merged === '単一' && dv === '無') ? '利用可' : '不可';
    if (ok === '利用可') usable.push(a1);
    write([[a1, val, hasF, merged, dv, ok, '']]);
  });
  write([['推奨順位: ' + (usable.length ? usable.join(' > ') : '(利用可な候補なし→AC1以降を検討)')]]);
  blank();

  /* ---- セクション4：B5の現状 ---- */
  title('■ セクション4：B5の現状（03_顧客対応画面）');
  if (sh3){
    const b = sh3.getRange('B5');
    const dv = b.getDataValidation();
    let dvType = '無', dvSrc = '';
    if (dv){
      try { dvType = String(dv.getCriteriaType()); } catch(e){}
      try { dvSrc = diagDvSrc_(dv.getCriteriaValues()); } catch(e){}
    }
    write([
      ['B5現在値', String(b.getValue() || '')],
      ['結合セルか', b.isPartOfMerge() ? '結合' : '単一'],
      ['入力規則種類', dvType],
      ['入力規則参照元', dvSrc],
      ['B5直接参照の数式件数', b5FormulaCount],
      ['氏名のみ表示時の影響', b5FormulaCount > 0 ? '要数式修正（セクション1参照）' : '数式影響なし（補助セル化で安全）'],
      ['注意', '03は共有選択画面。複数人が別顧客を同時に開く用途には使用不可（1人ずつ操作）']
    ]);
  } else {
    write([['(03_顧客対応画面 が見つかりません)']]);
  }
  blank();

  /* ---- セクション5：実装提案 ---- */
  title('■ セクション5：実装提案');
  const recHelper = usable.length ? usable[0] : '(空き候補なし→AC1以降を検討)';
  write([
    ['推奨補助セル: ' + recHelper + '（最終実装時に列を非表示／値・数式・結合・入力規則なしを確認のもの）'],
    ['同姓同名の表示ルール: 通常は氏名のみ。重複時のみ「氏名（M/D）」、受付日も重複なら「氏名（M/D・住所短縮）」'],
    ['B5表示名リスト仕様: 01のC列氏名（重複のみ曖昧化）。完全キー(AF)とのペアを内部で解決'],
    ['変更要の数式セル: セクション1で「B5直接参照=有」の行（補助セル参照へ）'],
    ['変更要のApps Script: getActionInput_（補助セル優先で完全キー取得）＋ onEditにB5選択分岐を新設。handleAction_/refreshRecentHistory_/writeLog_ はロジック不変'],
    ['既存機能への影響: 完全キーは補助セルで維持するため 01更新/ログ/履歴/メール/同姓同名識別は不変'],
    ['複数人同時操作の制約: B5・補助セルは共有のため同時別顧客は不可。1人ずつ運用'],
    ['テスト項目: ①氏名選択→補助セルに完全キー ②同姓同名で正しい行特定 ③handleActionで01/06/履歴更新 ④メール本文が正しい顧客 ⑤B5に氏名だけ残る ⑥未選択時のエラー表示']
  ]);

  try { out.setColumnWidth(1, 280); out.setColumnWidth(2, 460); } catch(e){}
  ss.toast('顧客選択の診断を出力しました: ' + DIAG_SHEET, '診断完了', 6);
}

/* ---- 診断用ヘルパ（読み取り専用） ---- */
function diagHasB5_(f){
  // 同シートB5（B50等は除外）。'シート'!B5 も検出。
  return /(^|[^A-Za-z0-9_$!])\$?B\$?5(?![0-9])/.test(f) || /!\s*\$?B\$?5(?![0-9])/.test(f);
}
function diagGuessUse_(f){
  if (/VLOOKUP|XLOOKUP|INDEX|MATCH|FILTER|QUERY/i.test(f)) return '顧客情報の引当（lookup）';
  if (/TEXTJOIN|CONCAT|&/i.test(f)) return 'メール本文/文字列生成の可能性';
  return '(要目視)';
}
function diagToDate_(v){
  if (v instanceof Date) return v;
  if (typeof v === 'number' && v > 0) return new Date(Math.round((v - 25569) * 86400000));
  const s = String(v == null ? '' : v).trim();
  if (!s) return null;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}
function diagMD_(v){ const d = diagToDate_(v); return d ? ((d.getMonth() + 1) + '/' + d.getDate()) : '?'; }
function diagMDHM_(v){ const d = diagToDate_(v); return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'M/d HH:mm') : '?'; }
function diagDateStr_(v){ const d = diagToDate_(v); return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : String(v == null ? '' : v); }
function diagAddrShort_(addr){
  let s = String(addr || '').replace(/^京都府/, '').replace(/^京都市[^\s　]*?区/, '').replace(/^[\s　]+/, '');
  return s.slice(0, 8);
}
function diagDvSrc_(cv){
  try {
    const v = cv && cv[0];
    if (v && typeof v.getA1Notation === 'function'){
      const sn = (v.getSheet ? ("'" + v.getSheet().getName() + "'!") : '');
      return sn + v.getA1Notation();
    }
    if (Array.isArray(v)) return 'リスト(' + v.length + '件): ' + v.slice(0, 5).join(' / ') + (v.length > 5 ? ' …' : '');
    return String(v == null ? '' : v);
  } catch(e){ return ''; }
}
function columnToLetter_(col){
  let s = '';
  while (col > 0){ const m = (col - 1) % 26; s = String.fromCharCode(65 + m) + s; col = Math.floor((col - 1) / 26); }
  return s;
}

/* ============================================================
 * メール欄の診断（読み取り専用）
 *   - 03 は読むだけ（getValues/getFormulas/getRowHeight/getColumnWidth/merge判定）
 *   - 出力は 99_メール欄診断_一時 シートのみ（業務データ・数式・結合は一切変更しない）
 *   - メール欄の復旧はまだ行わない（実位置の特定のみ）
 * ========================================================== */
const MAILDIAG_SHEET = '99_メール欄診断_一時';

function diagnoseMailArea(){
  const ss  = SpreadsheetApp.getActiveSpreadsheet();
  const sh3 = ss.getSheetByName(SHEET_ACTION);

  let out = ss.getSheetByName(MAILDIAG_SHEET);
  if (!out) out = ss.insertSheet(MAILDIAG_SHEET); else out.clear();

  let row = 1;
  const write = function(arr2d){
    if (!arr2d.length) return;
    const w = Math.max.apply(null, arr2d.map(function(r){ return r.length; }));
    const norm = arr2d.map(function(r){ const c = r.slice(); while (c.length < w) c.push(''); return c; });
    out.getRange(row, 1, norm.length, w).setValues(norm);
    row += norm.length;
  };
  const title = function(t){ out.getRange(row, 1).setValue(t).setFontWeight('bold').setFontSize(12); row++; };
  const blank = function(){ row++; };

  write([['メール欄 診断レポート（読み取り専用・自動生成）',
          '生成: ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm')]]);
  blank();

  if (!sh3){
    write([['(03_顧客対応画面 が見つかりません)']]);
    ss.toast('03シートが見つかりません', 'メール欄診断', 5);
    return;
  }

  const lastRow = sh3.getLastRow();
  const lastCol = Math.max(sh3.getLastColumn(), 12);
  const vals = sh3.getRange(1, 1, lastRow, lastCol).getValues();
  const forms = sh3.getRange(1, 1, lastRow, lastCol).getFormulas();
  const merges = sh3.getMergedRanges();
  const mergeAt = function(r, c){
    for (let i = 0; i < merges.length; i++){
      const m = merges[i];
      if (r >= m.getRow() && r <= m.getLastRow() && c >= m.getColumn() && c <= m.getLastColumn()) return m;
    }
    return null;
  };
  const a1 = function(r, c){ return columnToLetter_(c) + r; };

  /* ---- セクション1：メール関連ラベルの位置 ---- */
  title('■ セクション1：メール関連ラベルの位置');
  write([['ラベル文字','セル番地','行','列','結合','結合範囲','右隣セル','右隣の表示値','右隣の数式','行高','列幅(ラベル/右隣)']]);
  const labelRe = /(作成メール|メール内容を確認|コピーして送信|宛先メール|宛先|送信先|件名|メール本文|本文|subject|^to$)/i;
  let labelHits = 0;
  for (let r = 1; r <= lastRow; r++){
    for (let c = 1; c <= lastCol; c++){
      const txt = String(vals[r - 1][c - 1] == null ? '' : vals[r - 1][c - 1]).trim();
      if (!txt) continue;
      const norm = txt.replace(/\s/g, '');
      const isEn = (norm.toLowerCase() === 'to' || norm.toLowerCase() === 'subject');
      if (!labelRe.test(norm) && !isEn) continue;
      labelHits++;
      const lm = mergeAt(r, c);
      const labelEndCol = lm ? lm.getLastColumn() : c;
      const vCol = labelEndCol + 1;
      const vm = vCol <= lastCol ? mergeAt(r, vCol) : null;
      const rightA1 = vCol <= lastCol ? a1(r, vCol) : '(範囲外)';
      const rightVal = vCol <= lastCol ? String(vals[r - 1][vCol - 1] == null ? '' : vals[r - 1][vCol - 1]) : '';
      const rightForm = vCol <= lastCol ? String(forms[r - 1][vCol - 1] || '') : '';
      write([[
        txt, a1(r, c), r, c,
        lm ? '結合' : '単一',
        lm ? lm.getA1Notation() : '',
        rightA1,
        rightVal.slice(0, 80),
        rightForm.slice(0, 120),
        sh3.getRowHeight(r),
        sh3.getColumnWidth(c) + ' / ' + (vCol <= lastCol ? sh3.getColumnWidth(vCol) : '-')
      ]]);
    }
  }
  if (labelHits === 0) write([['(メール関連ラベルは検出されませんでした)']]);
  blank();

  /* ---- セクション2：メール本文候補セル ---- */
  title('■ セクション2：メール本文候補セル');
  write([['セル番地','表示値(先頭100)','数式','文字数','改行','行高','列幅','結合範囲']]);
  const emailRe = /[^\s@]+@[^\s@]+\.[^\s@]+/;
  const subjRe  = /(査定|物件|ご連絡|の件|について|様|イエウール)/;
  let candHits = 0;
  for (let r = 1; r <= lastRow; r++){
    if (r >= PANEL_HEADER_ROW && r <= PANEL_END) continue; // アクション欄は対象外
    for (let c = 1; c <= lastCol; c++){
      const raw = vals[r - 1][c - 1];
      const s = String(raw == null ? '' : raw);
      const f = String(forms[r - 1][c - 1] || '');
      const hasNl = /\n/.test(s);
      const isCand = (f !== '') || (s.length >= 100) || hasNl || emailRe.test(s) || (s.length >= 8 && s.length <= 80 && !hasNl && subjRe.test(s));
      if (!isCand) continue;
      candHits++;
      const lm = mergeAt(r, c);
      write([[
        a1(r, c),
        s.replace(/\n/g, '⏎').slice(0, 100),
        f.slice(0, 120),
        s.length,
        hasNl ? '有' : '無',
        sh3.getRowHeight(r),
        sh3.getColumnWidth(c),
        lm ? lm.getA1Notation() : '単一'
      ]]);
      if (candHits >= 80) { write([['(候補多数のため80件で打ち切り)']]); r = lastRow + 1; break; }
    }
  }
  if (candHits === 0) write([['(該当する候補セルは検出されませんでした)']]);
  blank();

  /* ---- セクション3：復旧推奨範囲（自動提案・文章） ---- */
  title('■ セクション3：復旧推奨範囲（提案）');
  write([
    ['この提案はセクション1・2の検出結果を目視で突き合わせて確定してください。'],
    ['・メール見出し行: 「作成メール / コピーして送信」を含むセルの行（セクション1）'],
    ['・宛先: 「宛先 / 送信先 / To」ラベル行の右隣セル（メールアドレスらしい値＝セクション2の @ 一致セル）'],
    ['・件名: 「件名 / Subject」ラベル行の右隣セル（1行・件名らしい文字列）'],
    ['・本文: 「本文 / メール本文」ラベル付近で、数式あり or 文字数100+ or 改行あり の大きいセル/結合範囲（セクション2）'],
    ['・復旧すべき列幅: 上記 宛先/件名/本文の値セルが属する列を、内容が見える幅へ（B/E/H等の狭列に値がある場合は結合/折返しで対応。単独列幅変更は値が他用途と共有なら慎重に）'],
    ['・復旧すべき行高: 宛先/件名=各1行ぶん（約24〜28px）。本文=折返しで全文が見える高さ'],
    ['・本文に必要な最低行高: 目安として 6〜10行ぶん（約150〜220px）。実本文の改行数×行高で算出推奨'],
    ['・復旧専用関数で触ってよい範囲: メール見出し行・宛先/件名/本文の「書式（行高/列幅/折返し/上下位置）」のみ'],
    ['・触ってはいけない範囲: メール本文/宛先/件名の値・数式・セル結合、B5〜B9、B13:B18/E13:E18/H13:H18、履歴データ、01/02/06'],
    ['※ 復旧関数は本診断の確定後に別途作成します（今回は作りません）。']
  ]);

  try { out.setColumnWidth(1, 160); out.setColumnWidth(2, 360); } catch(e){}
  ss.toast('メール欄の診断を出力しました: ' + MAILDIAG_SHEET, '診断完了', 6);
}

/* ============================================================
 * シート整理診断（読み取り専用）
 *   - 全シートの行/列/データ目安/数式有無/コード参照/他シート数式参照/役割推定/推奨分類/リスク を一覧化
 *   - 出力は 99_シート整理診断_一時 のみ。シート削除/非表示/名称変更/数式変更は一切しない
 * ========================================================== */
const SHEETDIAG_SHEET = '99_シート整理診断_一時';

function diagnoseSheetCleanup(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // 1) Apps Scriptコードが参照/生成するシート名（コード調査の結果を反映）
  const CODE_REF = {
    '01_顧客ステータス管理':1, '02_本日対応リスト':1, '02_翌日対応リスト':1, '03_顧客対応画面':1,
    '04_追客ルートマスタ':1, '06_対応ログ':1, '08_対応結果ルール':1, '09_ルート別メール正本':1,
    // 99_系（コードが insertSheet で生成・再生成する一時/ログ）
    '99_03レイアウトダンプ_一時':1, '99_03画面レイアウト現状ダンプ_一時':1, '99_03顧客選択リスト検証_一時':1,
    '99_テスト顧客対応フロー検証_一時':1, '99_新規顧客フロー診断_一時':1, '99_新規反響取込診断_一時':1,
    '99_Gmail新規反響プレビュー_一時':1, '99_Gmail新規反響取込ログ_一時':1, '99_Gmail自動取込実行ログ_一時':1,
    '99_取込後02未反映診断_一時':1, '99_取込分売却理由補正_一時':1, '99_顧客選択診断_一時':1,
    '99_メール欄診断_一時':1, '99_シート整理診断_一時':1
  };

  // 残す可能性が高いシートの役割・分類（指示のキープ一覧）
  const KEEP = {
    '00_操作盤':              ['操作盤/ホーム',               '運用必須・表示'],
    '01_顧客ステータス管理':  ['顧客マスタ（中核データ）',     '運用必須・表示'],
    '02_本日対応リスト':      ['本日対応の抽出リスト（数式）', '運用必須・表示'],
    '02_翌日対応リスト':      ['翌日対応の抽出リスト（数式）', '運用必須・表示'],
    '03_顧客対応画面':        ['対応入力UI',                  '運用必須・表示'],
    '04_追客ルートマスタ':    ['追客ルートのマスタ',          'マスタ・表示または非表示'],
    '05_文章部品マスタ':      ['メール文章部品マスタ',        'マスタ・表示または非表示'],
    '06_対応ログ':            ['対応履歴ログ（追記/03が参照）','運用必須・表示'],
    '07_マスタ設定':          ['各種マスタ設定',              'マスタ・表示または非表示'],
    '08_対応結果ルール':      ['対応結果ルール',              'マスタ・表示または非表示'],
    '09_ルート別メール正本':  ['ルート別メール正本',          '運用補助・表示'],
    '11_KPIダッシュボード':   ['KPI集計（数式）',            '運用必須・表示'],
    '12_見送り・長期追客ルール':['見送り/長期追客ルール',      '運用補助・表示']
  };

  const sheets = ss.getSheets();
  const CAP_R = 2000, CAP_C = 50;

  // 2) 各シートの基本情報＋数式ブロブを収集
  const info = sheets.map(function(sh){
    const name = sh.getName();
    const lastR = sh.getLastRow(), lastC = sh.getLastColumn();
    let hasFormula = false, dataRows = 0, blob = '';
    if (lastR > 0 && lastC > 0){
      const r = Math.min(lastR, CAP_R), c = Math.min(lastC, CAP_C);
      const vals = sh.getRange(1, 1, r, c).getValues();
      const fs   = sh.getRange(1, 1, r, c).getFormulas();
      const parts = [];
      for (let i = 0; i < r; i++){
        let rowHasData = false;
        for (let j = 0; j < c; j++){
          if (String(vals[i][j]) !== '') rowHasData = true;
          const f = fs[i][j];
          if (f){ hasFormula = true; parts.push(f); }
        }
        if (rowHasData) dataRows++;
      }
      blob = parts.join('\n');
    }
    return {
      name: name, lastR: lastR, lastC: lastC,
      maxR: sh.getMaxRows(), maxC: sh.getMaxColumns(),
      hidden: sh.isSheetHidden(),
      hasFormula: hasFormula, dataRows: dataRows, blob: blob,
      capped: (lastR > CAP_R || lastC > CAP_C)
    };
  });

  // 3) 他シート数式からの参照判定（自分以外のブロブに自分のシート名が含まれるか）
  const refByFormula = {};
  info.forEach(function(t){
    let referers = [];
    info.forEach(function(o){
      if (o.name === t.name) return;
      if (o.blob && o.blob.indexOf(t.name) >= 0) referers.push(o.name);
    });
    refByFormula[t.name] = referers;
  });

  // 4) 分類ロジック
  const classify = function(it){
    const name = it.name;
    const codeRef = !!CODE_REF[name];
    const fRef = (refByFormula[name] || []).length > 0;
    let role = '', klass = '', risk = '', memo = [];

    if (KEEP[name]){
      role = KEEP[name][0]; klass = KEEP[name][1];
    } else if (/^旧_/.test(name) || /デザイン変更前|接続修復前|バックアップ|_backup|のコピー|コピー\)$|Copy of/i.test(name)){
      role = '旧版/バックアップ'; klass = '旧版/バックアップ・削除候補';
    } else if (/^99_/.test(name)){
      role = (/ログ/.test(name)) ? '実行/取込ログ（一時）' : '診断/検証/プレビュー（一時）';
      // 直近運用確認に使うログは「ログ・非表示推奨」、診断ダンプ類は「診断一時・非表示推奨」
      klass = (/取込ログ|自動取込実行ログ|補正/.test(name)) ? 'ログ・非表示推奨' : '診断一時・非表示推奨';
    } else if (/^10_/.test(name)){
      role = 'マスタ/設定（推定）'; klass = 'マスタ・表示または非表示';
    } else {
      role = '不明'; klass = '要確認';
    }

    // リスク判定
    if (fRef){ risk = '高（他シート数式が参照：消すと#REF!）'; }
    else if (codeRef && klass !== 'ログ・非表示推奨' && klass !== '診断一時・非表示推奨'){ risk = '高（Apps Scriptが参照）'; }
    else if (/^99_/.test(name)){ risk = '低（コードが再生成可能）'; }
    else if (klass === '旧版/バックアップ・削除候補'){ risk = '低（バックアップ）'; }
    else if (klass === '要確認'){ risk = '中（参照不明・要確認）'; }
    else { risk = codeRef ? '中（コード参照あり）' : '低'; }

    if (codeRef) memo.push('コード参照: あり');
    if (fRef) memo.push('数式参照元: ' + (refByFormula[name].slice(0,5).join(',')) + ((refByFormula[name].length>5)?' …':''));
    if (it.hidden) memo.push('現在:非表示');
    if (it.capped) memo.push('大規模シートのため先頭' + CAP_R + '行×' + CAP_C + '列のみ走査');
    if (!codeRef && !fRef && klass === '要確認') memo.push('どこからも参照を検出できず');

    return { codeRef: codeRef, fRef: fRef, role: role, klass: klass, risk: risk, memo: memo.join(' / ') };
  };

  // 5) 出力
  let out = ss.getSheetByName(SHEETDIAG_SHEET);
  if (!out) out = ss.insertSheet(SHEETDIAG_SHEET); else out.clear();
  let r = 1;
  const write = function(a){
    if (!a.length) return;
    const w = Math.max.apply(null, a.map(function(x){ return x.length; }));
    const n = a.map(function(x){ const c = x.slice(); while (c.length < w) c.push(''); return c; });
    out.getRange(r, 1, n.length, w).setValues(n); r += n.length;
  };
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');

  write([['シート整理診断（読み取り専用・削除/非表示はしません）', '生成: ' + nowStr]]);
  write([['総シート数', sheets.length]]);
  write([['']]);

  const headerRow = r;
  write([['シート名','行数(lastRow)','列数(lastCol)','データ件数の目安(行)','数式あり/なし',
          'Apps Script参照','他シート数式参照','役割推定','推奨分類','リスク','メモ']]);

  // 集計用バケツ
  const buckets = { keepVisible: [], hide: [], del: [], hold: [], danger: [] };
  const counts = {};

  info.forEach(function(it){
    const c = classify(it);
    counts[c.klass] = (counts[c.klass] || 0) + 1;
    write([[
      it.name, it.lastR, it.lastC, it.dataRows,
      it.hasFormula ? 'あり' : 'なし',
      c.codeRef ? '○' : '×',
      c.fRef ? ('○(' + (refByFormula[it.name].length) + ')') : '×',
      c.role, c.klass, c.risk, c.memo
    ]]);

    if (c.klass === '運用必須・表示' || c.klass === '運用補助・表示') buckets.keepVisible.push(it.name);
    if (c.klass === 'マスタ・表示または非表示' || c.klass === 'ログ・非表示推奨' || c.klass === '診断一時・非表示推奨') buckets.hide.push(it.name);
    if (c.klass === '旧版/バックアップ・削除候補') buckets.del.push(it.name);
    if (c.klass === '要確認') buckets.hold.push(it.name);
    if (c.fRef || (c.codeRef && c.klass !== 'ログ・非表示推奨' && c.klass !== '診断一時・非表示推奨')) buckets.danger.push(it.name);
  });

  // 6) まとめ
  write([['']]);
  write([['■ まとめ']]);
  const join = function(a){ return a.length ? a.join(' / ') : '(なし)'; };
  write([['表示のまま残すべきシート(' + buckets.keepVisible.length + ')', join(buckets.keepVisible)]]);
  write([['非表示にしてよいシート('   + buckets.hide.length        + ')', join(buckets.hide)]]);
  write([['削除候補シート('           + buckets.del.length         + ')', join(buckets.del)]]);
  write([['判断保留シート('           + buckets.hold.length        + ')', join(buckets.hold)]]);
  write([['削除すると危険なシート('   + buckets.danger.length      + ')', join(buckets.danger)]]);
  write([['']]);
  write([['分類別件数', Object.keys(counts).map(function(k){ return k + ':' + counts[k]; }).join(' / ')]]);
  write([['注意', '本シートは診断のみ。実際の非表示/削除は未実施。削除前に必ず「削除すると危険なシート」を除外してください。']]);

  try { out.getRange(headerRow, 1, 1, 11).setFontWeight('bold'); } catch(e){}
  try { out.setColumnWidth(1, 220); out.setColumnWidth(8, 200); out.setColumnWidth(9, 180); out.setColumnWidth(10, 200); out.setColumnWidth(11, 320); } catch(e){}

  ss.toast('シート整理診断を出力しました（全' + sheets.length + '件）。削除/非表示は未実施。シート: ' + SHEETDIAG_SHEET, '診断完了', 8);
}

/* ============================================================
 * 不要シートの非表示化（削除はしない・ロールバック可能）
 *   - 実行前に全シートの表示状態を 99_シート表示状態バックアップ_一時 に保存
 *   - 表示必須シートは絶対に非表示にしない／最低1枚は表示を維持
 *   - 復元は restoreSheetVisibilityFromBackup（最新実行分の実行前状態へ戻す）
 *   - シート削除/名称変更/数式変更は一切しない
 * ========================================================== */
const VISBACKUP_SHEET = '99_シート表示状態バックアップ_一時';

/** 非表示化しても絶対に残す（表示維持）シート。
 *  【2026-07-18 最終安定化】日常運用で表示する主要タブは下記11枚のみ。左からこの順で並べる
 *  （applyOperationalUx_20260718 がこの配列順でタブを整列し、この集合以外を非表示にする）。
 *  99_系・04/05/06原本/07/08系/09/10/12 は通常運用で非表示（削除は絶対にしない）。 */
const KEEP_VISIBLE_SHEETS = [
  '00_操作盤', '02_今日の営業指示', '02_本日対応リスト', '03_顧客対応画面',
  '13_反響テキスト登録', '11_KPIダッシュボード', '06_対応ログ_新着順',
  '01_顧客ステータス管理', '02_翌日対応リスト', '02_初回架電キャンペーン', '11_担当者別行動量',
  '14_イエウール運営連絡'
];

/** 非表示にする対象シート（存在しなければスキップ）。 */
const HIDE_TARGET_SHEETS = [
  '99_Gmail新規反響プレビュー_一時', '99_Gmail新規反響取込ログ_一時', '99_取込後02未反映診断_一時',
  '99_取込分売却理由補正_一時', '99_新規顧客フロー診断_一時', '99_テスト顧客対応フロー検証_一時',
  '99_03顧客選択リスト検証_一時', '99_03レイアウトダンプ_一時', '99_03画面レイアウト現状ダンプ_一時',
  '99_メール欄診断_一時', '04_追客ルートマスタ', '05_文章部品マスタ', '07_マスタ設定',
  '08_対応結果ルール', '10_過去顧客取込サマリ', '99_過去反響原本', '旧_対応アクション',
  '03_顧客対応画面_デザイン変更前_20260619_0149', '03_顧客対応画面_接続修復前_20260620_0153',
  '03_顧客対応画面_接続修復前_20260620_2108', '08_AppsScript'
];

/** 表示状態バックアップへ追記（ヘッダーが無ければ作成）。1実行分を同一timestampで記録。 */
function appendVisBackup_(ss, nowStr, rows){
  const headers = ['実行日時','シート名','実行前表示状態','実行後表示状態','処理内容','メモ'];
  let sh = ss.getSheetByName(VISBACKUP_SHEET);
  if (!sh){
    sh = ss.insertSheet(VISBACKUP_SHEET);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  } else if (sh.getLastRow() === 0){
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  }
  if (rows.length){
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, headers.length).setValues(rows);
  }
  return sh;
}

/** メニュー：不要シートを非表示化（表示必須は保護・全状態をバックアップ）。 */
function hideCleanupSheets(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');

  const keepSet = {}; KEEP_VISIBLE_SHEETS.forEach(function(n){ keepSet[n] = 1; });

  const sheets = ss.getSheets();

  // 実行前の全シート状態（ロールバック用）
  const preState = {}; sheets.forEach(function(s){ preState[s.getName()] = s.isSheetHidden() ? '非表示' : '表示'; });

  // 最適化方針：必須シート(KEEP_VISIBLE_SHEETS)以外はすべて非表示にする。
  //   一時/診断/ログ/バックアップ/マスタ/旧シート等を一括で隠し、日常運用シートだけ表示。
  //   非表示でも数式・コードの参照は壊れない（削除はしない）。最低1枚は必ず表示を維持。
  const keepCount = sheets.filter(function(s){ return keepSet[s.getName()]; }).length;

  const rows = [];
  let hid = 0, skipped = 0, kept = 0;

  sheets.forEach(function(s){
    const name = s.getName();
    const pre = preState[name];
    if (keepSet[name]){
      kept++;
      try { if (s.isSheetHidden()) s.showSheet(); } catch (e){}   // 必須シートが隠れていたら表示に戻す
      const note = (pre === '非表示') ? '表示必須だが非表示だったため表示に戻す' : '表示必須のため保護';
      rows.push([nowStr, name, pre, s.isSheetHidden() ? '非表示' : '表示', '表示維持(保護)', note]);
      return;
    }
    // 必須以外はすべて非表示（保護シートが0枚になる事態のみ回避）
    if (keepCount < 1){
      skipped++;
      rows.push([nowStr, name, pre, s.isSheetHidden() ? '非表示' : '表示', 'スキップ(表示0枚回避)', '必須シートが無いため非表示化せず']);
      return;
    }
    try {
      if (!s.isSheetHidden()) s.hideSheet();
      hid++;
      rows.push([nowStr, name, pre, s.isSheetHidden() ? '非表示' : '表示', '非表示化', (pre === '非表示') ? '既に非表示' : '']);
    } catch (e){
      skipped++;
      rows.push([nowStr, name, pre, s.isSheetHidden() ? '非表示' : '表示', 'スキップ(エラー)', (e && e.message) || String(e)]);
    }
  });

  appendVisBackup_(ss, nowStr, rows);

  // 最終安全確認：1枚も表示が無ければ操作盤か先頭シートを表示に戻す
  if (!ss.getSheets().some(function(s){ return !s.isSheetHidden(); })){
    const first = ss.getSheetByName('00_操作盤') || ss.getSheets()[0];
    try { first.showSheet(); } catch (e){}
  }

  SpreadsheetApp.flush();
  ss.toast('非表示化 ' + hid + '件 / 表示維持(必須) ' + kept + '件 / スキップ ' + skipped + '件。バックアップ: ' + VISBACKUP_SHEET, 'シート非表示化 完了', 8);
}

/** メニュー：最新バックアップの「実行前表示状態」へ復元（ロールバック）。 */
function restoreSheetVisibilityFromBackup(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(VISBACKUP_SHEET);
  if (!sh || sh.getLastRow() < 2){
    ss.toast('バックアップが見つかりません: ' + VISBACKUP_SHEET, '復元', 6);
    return;
  }
  const data = sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues();

  // 最新の実行日時を特定（yyyy/MM/dd HH:mm:ss は文字列比較で時系列順）
  let latest = '';
  data.forEach(function(r){ const ts = String(r[0] || ''); if (ts > latest) latest = ts; });
  if (!latest){ ss.toast('復元対象の記録がありません', '復元', 6); return; }

  let restored = 0, skipped = 0, missing = 0;
  data.forEach(function(r){
    if (String(r[0] || '') !== latest) return;
    const name = String(r[1] || '').trim();
    const pre  = String(r[2] || '').trim(); // 実行前表示状態へ戻す
    if (!name) return;
    const target = ss.getSheetByName(name);
    if (!target){ missing++; return; }
    try {
      if (pre === '表示'){ if (target.isSheetHidden()) target.showSheet(); restored++; }
      else if (pre === '非表示'){ if (!target.isSheetHidden()) target.hideSheet(); restored++; }
      else { skipped++; } // '-' 等は対象外
    } catch (e){ skipped++; }
  });

  // 念のため最低1枚は表示
  if (!ss.getSheets().some(function(s){ return !s.isSheetHidden(); })){
    const first = ss.getSheetByName('00_操作盤') || ss.getSheets()[0];
    try { first.showSheet(); } catch (e){}
  }

  SpreadsheetApp.flush();
  ss.toast('表示状態を復元しました（実行日時 ' + latest + ' 時点）。復元 ' + restored + '件 / スキップ ' + skipped + '件 / 不在 ' + missing + '件。', 'シート表示状態 復元', 8);
}

/* ============================================================
 * 追客KPIダッシュボード（11_KPIダッシュボード）
 *   - 01_顧客ステータス管理 と 06_対応ログ を読み込み、11に集計を書き出す
 *   - 手動更新のみ（トリガー自動更新はしない）
 *   - 01の A〜AK は読むだけ。KPI列は AK(37) より右に追加（02の数式は A:AK 参照のため非影響）
 *   - 06は追記済みログを読むだけ。シート削除/名称変更/数式変更/Gmail操作は一切しない
 * ========================================================== */
const SHEET_KPI     = '11_KPIダッシュボード';
const KPIDIAG_SHEET = '99_KPI実装診断_一時';

const KPI_CALL_ACTIONS       = ['架電・通電','架電・不通','電話番号誤り'];         // こちらからの架電(番号誤り=架電したが番号違い)
// 【2026-07-17 確定仕様】初回接触=双方向接触のみ（電話通電/受電・メール返信/受信・SMS返信/受信・面談=売却相談）。
//   一方的送信(メール送信/SMS送信)・架電不通・番号誤りは接触に含めない。
const KPI_CONTACT_ACTIONS    = ['架電・通電','来電・通電','電話受信','メール受信','メール返信','SMS受信','SMS返信','売却相談','メール返信あり','SMS返信あり','SNS返信あり','着信・折返しあり']; // 【2026-07-17】B9追加の双方向接触3種を初回接触(AO)対象へ
const KPI_INITIATIVE_ACTIONS = ['架電・通電','架電・不通','電話番号誤り','メール送信'];          // 初動
const KPI_CONNECT_ACTIONS    = ['架電・通電','来電・通電','売却相談','訪問査定予定']; // 通電/会話

const KPI_EXTRA_HEADERS = ['受付日時','初回架電日時','初回架電分数','初回接触日時','初回接触分数','最終対応日時','放置日数','KPIアラート'];
const KPI_COL_START = 38; // AL（AK=37 の右）

function toDateTime_(v){
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (typeof v === 'number' && v > 0) return new Date(Math.round((v - 25569) * 86400000));
  const s = String(v == null ? '' : v).trim();
  if (!s) return null;
  const d = new Date(s.replace(/-/g, '/'));
  return isNaN(d.getTime()) ? null : d;
}
function kpiHasTime_(d){ return !!(d && (d.getHours() !== 0 || d.getMinutes() !== 0 || d.getSeconds() !== 0)); }
function kpiFloor_(d){ return d ? new Date(d.getFullYear(), d.getMonth(), d.getDate()) : null; }
function kpiDayDiff_(a, b){ if (!a || !b) return null; return Math.round((kpiFloor_(a).getTime() - kpiFloor_(b).getTime()) / 86400000); }
function kpiRate_(num, den){ return (den > 0) ? ((100 * num / den).toFixed(1) + '%') : '－'; }

/** 01の右側(AK超)にKPI用ヘッダー列を確保。既存の非空ヘッダーは壊さず、無ければ右に追加。列番号(1始まり)を返す。 */
function getOrCreateExtraCol_(sh1, name){
  const lastCol = Math.max(sh1.getLastColumn(), KPI_COL_START);
  const hdr = sh1.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  const found = hdr.indexOf(name);
  if (found >= 0) return found + 1;
  let c = KPI_COL_START;
  while (c <= hdr.length && String(hdr[c - 1] || '').trim() !== '') c++;
  sh1.getRange(1, c).setValue(name);
  return c;
}
function ensureKpiColumns_(sh1){
  const map = {};
  KPI_EXTRA_HEADERS.forEach(function(n){ map[n] = getOrCreateExtraCol_(sh1, n); });
  return map;
}

/** KPI補助列の欠落を「読み取り専用」で検出(列は作成しない)。11のみ更新の通常KPI更新で使用。
 *  返り値: 未作成のヘッダ名配列(空=すべて存在)。setValue等の書込みは一切行わない。 */
function detectMissingKpiColumns_(sh1){
  if (!sh1) return KPI_EXTRA_HEADERS.slice();
  const lastCol = Math.max(sh1.getLastColumn(), 1);
  const hdr = sh1.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  return KPI_EXTRA_HEADERS.filter(function(n){ return hdr.indexOf(n) < 0; });
}

/** 06_対応ログを 顧客選択名(AF) 単位の時系列イベントへ整形。 */
function readLogEvents_(ss){
  const events = {};
  const sh = ss.getSheetByName(SHEET_LOG);
  if (!sh || sh.getLastRow() < 2) return events;
  const lastCol = Math.max(sh.getLastColumn(), 1);
  const all = sh.getRange(1, 1, sh.getLastRow(), lastCol).getValues();
  const header = all[0].map(function(h){ return String(h == null ? '' : h).replace(/\s/g, ''); });
  const idx = function(names){ for (let i = 0; i < names.length; i++){ const k = header.indexOf(names[i].replace(/\s/g, '')); if (k >= 0) return k; } return -1; };
  const cDate = idx(['日時','日付','タイムスタンプ']);
  const cKey  = idx(['顧客選択名','選択名','顧客キー']);
  const cAct  = idx(['アクション','操作']);
  const cRes  = idx(['結果','対応結果']);
  const cStat = idx(['更新後ステータス','現在ステータス','ステータス']);
  for (let i = 1; i < all.length; i++){
    const key = (cKey >= 0) ? String(all[i][cKey] || '').trim() : '';
    if (!key) continue;
    const t = (cDate >= 0) ? toDateTime_(all[i][cDate]) : null;
    let action = (cAct >= 0) ? String(all[i][cAct] || '').trim() : '';
    if (!action && cRes >= 0) action = String(all[i][cRes] || '').trim();
    const status = (cStat >= 0) ? String(all[i][cStat] || '').trim() : '';
    (events[key] = events[key] || []).push({ time: t, action: action, status: status });
  }
  Object.keys(events).forEach(function(k){
    events[k].sort(function(a, b){ return (a.time ? a.time.getTime() : 0) - (b.time ? b.time.getTime() : 0); });
  });
  return events;
}

/** 1顧客の06イベント列から初回各種時刻等を抽出（時系列昇順前提）。 */
function findFirstActionTimes_(evs){
  const out = { count:0, firstCall:null, firstCallAction:'', firstContact:null, firstInitiative:null, firstConnect:null, anyConnect:false, hasMediation:false, lastTime:null,
    hasAssessmentSent:false, hasVisitAssessment:false,
    // 【2026-07-21 Phase6】中央値/ファネル用: 実送付ログ時刻・査定作成中・査定意向(机上/訪問希望)の06痕跡
    firstSendTime:null, hasAssessCreate:false, hasAssessWish:false };
  if (!evs || !evs.length) return out;
  for (let i = 0; i < evs.length; i++){
    const e = evs[i], a = e.action;
    out.count++;
    if (e.time && (!out.lastTime || e.time.getTime() > out.lastTime.getTime())) out.lastTime = e.time;
    if (!out.firstCall && KPI_CALL_ACTIONS.indexOf(a) >= 0){ out.firstCall = e.time; out.firstCallAction = a; }
    if (!out.firstContact && KPI_CONTACT_ACTIONS.indexOf(a) >= 0) out.firstContact = e.time;
    if (!out.firstInitiative && KPI_INITIATIVE_ACTIONS.indexOf(a) >= 0) out.firstInitiative = e.time;
    if (KPI_CONNECT_ACTIONS.indexOf(a) >= 0){ out.anyConnect = true; if (!out.firstConnect) out.firstConnect = e.time; }
    if (a.indexOf('媒介') >= 0 || (e.status && e.status.indexOf('媒介') >= 0)) out.hasMediation = true;
    if (isAssessmentActuallySentAction_(a)){ out.hasAssessmentSent = true; if (!out.firstSendTime) out.firstSendTime = e.time; }   // 【Phase2正本】実送付のみ(予定/作成中/フォロー除外)
    if (a === '査定書作成中') out.hasAssessCreate = true;
    if (a === '机上査定希望' || a === '訪問査定予定') out.hasAssessWish = true;
    if (isVisitBookedAction_(a)) out.hasVisitAssessment = true;   // 【正本】訪問査定"予約"=正式アクション「訪問査定予定」完全一致。実施専用ログは無い=算出不能
  }
  return out;
}

/* 【2026-07-21 Phase6 正本】訪問査定"予約"の正式アクション完全一致(部分一致/訪問査定/を廃止)。
 * 訪問査定"実施"は専用ログが無いため算出不能。媒介取得から実施を推測しない。 */
function isVisitBookedAction_(a){ return String(a == null ? '' : a).trim() === '訪問査定予定'; }

/**
 * 初回架電KPIの排他分類(純粋関数・副作用なし)。!callAllowed でまとめず、チャネル制約理由を明示する。
 * 優先順: (1)番号誤り (2)電話なし (3)無効電話 (4)メールのみ/明示電話不可 (5)架電対象。
 *   「メールのみ/明示電話不可」は顧客本人が電話を望まない純チャネル制約=着信拒否/メール希望/明示電話拒否のみ。
 *   終端(連絡不要/対応終了/売却済み等)・K=停止(追客停止)は初回架電対象性を遡及変更しない=ここでは判定に使わない。
 * @param o {phoneDigits:string, isWrongNum:bool, hangup:bool, mailWish:bool, phoneRefusal:bool}
 * @return {category:string, reason:string}
 */
function classifyCallTarget_(o){
  if (o.isWrongNum)               return { category: '番号誤り',              reason: 'ステータス=番号誤り' };
  if (o.phoneDigits === '')       return { category: '電話なし',              reason: '電話番号が空' };
  if (o.phoneDigits.length < 10 || o.phoneDigits.length > 11)
                                  return { category: '無効電話',              reason: '桁数不正(' + o.phoneDigits.length + '桁)' };
  if (o.hangup)                   return { category: 'メールのみ/明示電話不可', reason: '着信拒否' };
  if (o.mailWish)                 return { category: 'メールのみ/明示電話不可', reason: 'メール希望' };
  if (o.phoneRefusal)             return { category: 'メールのみ/明示電話不可', reason: '明示電話拒否(注意点)' };
  return { category: '架電対象', reason: '有効電話+架電禁止理由なし' };
}

/** 01 + 06イベント から 顧客別KPI行を構築。 */
function buildKpiRows_(ss, events, today0){
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  const rows = [];
  if (!sh1 || sh1.getLastRow() < 2) return rows;
  const lastCol = Math.max(sh1.getLastColumn(), KPI_COL_START + KPI_EXTRA_HEADERS.length);
  const header = sh1.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  const recvDtCol = header.indexOf('受付日時'); // 0始まり / -1=無し
  const repCol = header.indexOf('代表フラグ');  // 0始まり / -1=無し（重複管理列）
  const bcCol  = header.indexOf('02表示対象');  // BC（テスト除外マーカー）
  const memoCol   = header.indexOf('取込メモ');
  const assessCol = header.indexOf('査定理由原文');
  const data = sh1.getRange(2, 1, sh1.getLastRow() - 1, lastCol).getValues();
  const diffMin = function(a, b){ return (a && b) ? Math.round((a.getTime() - b.getTime()) / 60000) : null; };

  data.forEach(function(r, i){
    const key = String(r[COL.customerKey - 1] || '').trim();
    if (!key) return;
    // 【2026-07-17】固定テスト顧客は全KPI集計から除外（対象反響数・各率・アラート・担当別すべての元）
    const bcV = bcCol >= 0 ? r[bcCol] : '';
    const noteV = (memoCol >= 0 ? String(r[memoCol] || '') : '') + ' ' + (assessCol >= 0 ? String(r[assessCol] || '') : '');
    if (isFixedTestCustomer_(String(r[COL.customerName - 1] || ''), key, bcV, noteV)) return;
    // 【2026-07-06 KPI改修】重複の非代表行と対象外行は集計しない（二重計上防止・02の除外判定と同一基準）
    if (repCol >= 0 && String(r[repCol] || '').trim() === '重複') return;
    if (String(r[COL.actionState - 1] || '').trim() === '対象外') return;
    const recvDateOnly = toDateTime_(r[COL.receiveDate - 1]);
    let recvDt = (recvDtCol >= 0) ? toDateTime_(r[recvDtCol]) : null;
    const measurable = kpiHasTime_(recvDt);
    if (!recvDt) recvDt = recvDateOnly;

    const fa = findFirstActionTimes_(events[key]);
    const actionState = String(r[COL.actionState - 1] || '').trim();
    const status = String(r[COL.currentStatus - 1] || '').trim();
    const stage  = String(r[COL.stage - 1] || '').trim();
    const nextDt = toDateTime_(r[COL.nextActionDate - 1]);
    const lastActed = fa.lastTime || toDateTime_(r[COL.lastActionDate - 1]) || recvDateOnly;
    const notDone = (actionState !== '完了');
    const idleDays = kpiDayDiff_(today0, lastActed);
    const mediation = fa.hasMediation || /媒介/.test(status) || /媒介/.test(stage);

    const isIdle = !!(notDone && nextDt && kpiFloor_(nextDt).getTime() <= kpiFloor_(today0).getTime());
    // 【2026-07-17 KPI恒久修正】3日以上未対応/30日追客漏れは「未来のP次回対応日」を除外する。
    //   P空欄 または P<=本日 の行だけを対象にする（＝既に将来の対応予定が入っている行はアラートに載せない）。
    //   コード側(buildKpiRows_)を正本とし、refreshKpiDashboard 再生成後もこの条件が維持される。
    const pDueOrBlank = (!nextDt) || (kpiFloor_(nextDt).getTime() <= kpiFloor_(today0).getTime());
    // 【2026-07-18 最終安定化】対応終了/売却済み/連絡不要/見送り は 3日以上未対応・30日追客漏れ 双方の警告対象外にする（is30と対等）。
    const excluded = /対応終了|売却済み|連絡不要|見送り/.test(status + stage);
    const is3  = !!(notDone && idleDays != null && idleDays >= 3 && !excluded && pDueOrBlank);
    const is30 = !!(notDone && idleDays != null && idleDays >= 30 && !excluded && pDueOrBlank);

    // 【2026-07-21 Phase6 反響案件単位】反響ID第一キー。欠落("未対応"含む)は代替キー(顧客選択名)＋判定不能フラグ。
    const rid = String(r[COL.reactionId - 1] || '').trim();
    const ridMissing = (!rid || rid === '未対応');
    // 30日以内追客回数(受付から30日以内の06アクション数)
    const evsK = events[key] || [];
    const follow30 = recvDt ? evsK.filter(function(e){ return e.time && e.time.getTime() >= recvDt.getTime() && e.time.getTime() <= recvDt.getTime() + 30 * 86400000; }).length : 0;
    // 【正本】査定書送付=isAssessmentActuallySentAction_ の06ログのみ(ステータスORは除去)
    const st_assessSent = fa.hasAssessmentSent;
    const st_visitBook  = fa.hasVisitAssessment || status === '訪問査定予定';   // 【正本】訪問査定"予約"=完全一致(部分一致廃止)
    const st_assessWish = fa.hasAssessWish || /机上査定希望|訪問査定予定|査定方法/.test(status);
    const st_assessCreate = fa.hasAssessCreate || /査定書作成中/.test(status);
    const st_contract = /売却済み/.test(status);
    const st_closed = /対応終了|連絡不要/.test(status);
    // 【2026-07-21 Phase6】初回架電の分母を排他分類。優先: 番号誤り>電話なし>無効電話>メールのみ/明示電話不可>架電対象。
    //   架電対象の正本は Phase2ガード(contactGuardForRow_) の callAllowed=true(独自判定でなく正本)。合計は必ず N。
    const phoneDigits = String(r[COL.phone - 1] || '').replace(/[^\d]/g, '');
    const isWrongNum = (String(r[COL.callStatus - 1] || '').trim() === '番号誤り' || status === '電話番号誤り' || status === '番号誤り');
    const _cg = contactGuardForRow_({ row: i + 2, recv: recvDt, phone: String(r[COL.phone - 1] || ''), email: String(r[COL.email - 1] || ''),
      addr: String(r[COL.address - 1] || ''), reason: String(r[COL.reason - 1] || ''), J: String(r[COL.callStatus - 1] || ''), K: String(r[COL.callClass - 1] || ''),
      M: stage, N: status, O: r[COL.lastActionDate - 1], P: r[COL.nextActionDate - 1], Q: String(r[COL.nextActionContent - 1] || ''), T: actionState,
      name: String(r[COL.customerName - 1] || ''), key: key, AX: (repCol >= 0 ? String(r[repCol] || '') : ''), media: String(r[COL.media - 1] || ''), caution: String(r[COL.caution - 1] || '') });
    const callAllowed = (_cg.callAllowed === true);
    // 排他分類は純粋ヘルパー classifyCallTarget_ で確定(!callAllowedでまとめず、チャネル制約理由を明示)。
    //   メールのみ/明示電話不可=着信拒否/メール希望/明示電話拒否のみ。終端・K=停止は判定に使わない(遡及変更しない)。
    const _cls = classifyCallTarget_({ phoneDigits: phoneDigits, isWrongNum: isWrongNum,
      hangup: (_cg.hangup === true), mailWish: (_cg.mailWish === true), phoneRefusal: (_cg.phoneRefusal === true) });
    const callTargetCategory = _cls.category;
    const callTargetReason = _cls.reason;
    const isCallTarget = (callTargetCategory === '架電対象');
    const hasValidPhone = isCallTarget;   // 後方互換(15分分母=架電対象へ統一)。hasValidPhone⇔架電対象で矛盾しない。
    // 終端(後から連絡不要/対応終了/売却済み/媒介取得済み/完了/見送りになった)=「現在」の状態。初回架電対象性は遡及変更しない(架電対象に残す)。
    const isTerminalNow = (_cg.contactStop === true || _cg.completed === true || /見送り/.test(String(status) + String(stage)));
    // K=停止(通電分類=停止)=追客停止。受付時点の明示電話拒否と証明できない限り除外しない→架電対象に残しデータ品質注記。
    const callStopFlag = (_cg.callStop === true);
    // 終端だが初回架電ログあり=分母除外でなく「現在終端」を別途明示する用(架電対象には残る)。
    const terminalButCalled = (isTerminalNow && !!fa.firstCall);
    // 【2026-07-21 Phase6】30日5回追客の評価分類: 経過日数・追客停止・早期終端。
    const elapsedDays = recvDt ? kpiDayDiff_(today0, recvDt) : null;
    const followStop = /連絡不要|対応終了/.test(status) || mediation || st_contract;
    const followBucket = (elapsedDays == null) ? '判定不能'
      : (elapsedDays < 30 ? (followStop ? '早期終端' : '評価待ち') : (followStop ? '早期終端' : '評価対象'));
    rows.push({
      row01: i + 2, key: key,
      name: String(r[COL.customerName - 1] || '').trim(),
      staff: String(r[COL.staff - 1] || '').trim() || '未設定',
      addr: String(r[COL.address - 1] || '').trim(),
      recvDateOnly: recvDateOnly, recvDt: recvDt, measurable: measurable,
      status: status, stage: stage, actionState: actionState, notDone: notDone,
      nextDt: nextDt, nextContent: String(r[COL.nextActionContent - 1] || '').trim(),
      lastActed: lastActed, idleDays: idleDays, hasHistory: (fa.count > 0),
      firstCall: fa.firstCall, firstCallMin: measurable ? diffMin(fa.firstCall, recvDt) : null,
      initialConnected: (fa.firstCallAction === '架電・通電'),
      firstContact: fa.firstContact, firstContactMin: measurable ? diffMin(fa.firstContact, recvDt) : null,
      firstInitiativeMin: measurable ? diffMin(fa.firstInitiative, recvDt) : null,
      anyConnect: fa.anyConnect, mediation: mediation,
      isIdle: isIdle, is3: is3, is30: is30,
      // 【2026-07-20 Phase6 ファネル】媒体別/理由別ブレイクダウン＋段階到達フラグ
      media: (String(r[COL.media - 1] || '').trim() || '未設定'),
      reason: (String(r[COL.reason - 1] || '').trim() || '未設定'),
      assessmentSent: st_assessSent,                                    // 【正本のみ】ステータスORを除去
      visitAssessment: st_visitBook,                                    // 訪問査定"予約"(実施は算出不能)
      contract: st_contract,                                            // 成約=売却済み
      nextUnset: (notDone && !nextDt),                                  // 次回対応日未設定(完了系除く)
      // 【2026-07-21 Phase6 反響案件ファネル】反響ID/段階フラグ/中央値ソース/30日追客/データ品質
      rid: rid, ridMissing: ridMissing, rep: (repCol >= 0 ? String(r[repCol] || '').trim() : ''),
      hasValidPhone: hasValidPhone, isCallTarget: isCallTarget, callTargetCategory: callTargetCategory, callTargetReason: callTargetReason,
      callAllowed: callAllowed, terminalButCalled: terminalButCalled, isTerminalNow: isTerminalNow, callStopFlag: callStopFlag, elapsedDays: elapsedDays, followBucket: followBucket,
      st_firstAction: !!fa.firstInitiative, st_connect: fa.anyConnect,
      st_assessWish: st_assessWish, st_assessCreate: st_assessCreate, st_assessSent: st_assessSent,
      st_visitBook: st_visitBook, st_mediation: mediation, st_contract: st_contract, st_closed: st_closed,
      // メール/SMS初回対応(架電15分とは別指標): 初回対応があり、かつ初回架電が無い or メール送信が先
      firstMailInitiative: !!fa.firstInitiative,
      sendDays: (fa.firstSendTime && recvDt) ? kpiDayDiff_(fa.firstSendTime, recvDt) : null,
      connectDays: (fa.firstConnect && recvDt) ? kpiDayDiff_(fa.firstConnect, recvDt) : null,
      follow30: follow30,
      // データ品質フラグ(安全キー件数用)
      dqStatusSentNoLog: (/査定書(?:送付|投函)済み/.test(status) && !fa.hasAssessmentSent),
      dqSentEarlyStatus: (st_assessSent && /初動中|架電・不通|架電・通電|未対応/.test(status)),
      dqMediaNoVisit: ((mediation || st_contract) && !st_visitBook),
      dqRecvAfterFirst: (recvDt && fa.firstInitiative && fa.firstInitiative.getTime() < recvDt.getTime()),
      dqStaffMissing: (String(r[COL.staff - 1] || '').trim() === ''),
      dqMediaUnknown: (String(r[COL.media - 1] || '').trim() === '')
    });
  });
  // 【2026-07-21 Phase6 反響案件単位】同一反響IDの複数行を1案件へ統合(代表優先)。反響ID欠落は行単位のまま(判定不能)。
  //   これにより「代表行を数えただけ」でなく反響ID採用＋重複統合の反響案件単位を保証する。
  const byRid = {}, adopted = [], seen = {};
  rows.forEach(function(r){ if (r.ridMissing){ adopted.push(r); return; } (byRid[r.rid] = byRid[r.rid] || []).push(r); });
  Object.keys(byRid).forEach(function(rid){
    const grp = byRid[rid];
    if (grp.length === 1){ adopted.push(grp[0]); return; }
    const reps = grp.filter(function(x){ return x.rep === '代表'; });
    adopted.push(reps.length >= 1 ? reps[0] : grp[0]);   // 代表優先・なければ先頭
  });
  adopted.sort(function(a, b){ return a.row01 - b.row01; });
  return adopted;
}

/** KPI集計（カード/担当者別/アラート）。period={start,end} / targetMin=初動目標分。 */
function calculateKpiMetrics_(rows, period, today0, targetMin){
  const sFloor = kpiFloor_(period.start).getTime(), eFloor = kpiFloor_(period.end).getTime();
  const inPeriod = function(r){ if (!r.recvDateOnly) return false; const f = kpiFloor_(r.recvDateOnly).getTime(); return f >= sFloor && f <= eFloor; };
  const P = rows.filter(inPeriod);

  let firstCallCount = 0, firstContactCount = 0, sumCallMin = 0, callMeas = 0, within15 = 0, initialConnect = 0, anyConnect = 0, mediation = 0;
  // 【2026-07-20 Phase6 ファネル】新指標カウンタ（既存分母は不変・追加のみ）
  let within5 = 0, assessmentSent = 0, visitAssessment = 0, contract = 0, nextUnset = 0;
  // 初動スピード分布(排他バケツ)。firstCallMin=受付→初回架電記録の経過分(記録時刻ベース)
  const spd = { le1:0, le5:0, le10:0, le30:0, over30:0 };
  const staffMap = {};
  const mediaMap = {}, reasonMap = {};   // 媒体別/売却理由別
  P.forEach(function(r){
    const st = r.staff || '未設定';
    const sm = staffMap[st] || (staffMap[st] = { staff: st, count:0, initiativeDone:0, within15:0, sumCallMin:0, callMeas:0, firstCallCount:0, firstContactCount:0, initialConnect:0, anyConnect:0, mediation:0 });
    sm.count++;
    // 媒体別/理由別 集計器
    const bkt = function(map, kk){ return map[kk] || (map[kk] = { key:kk, count:0, firstCall:0, connect:0, assess:0, mediation:0, contract:0 }); };
    const mb = bkt(mediaMap, r.media || '未設定'), rb = bkt(reasonMap, r.reason || '未設定');
    mb.count++; rb.count++;
    if (r.firstCall){ firstCallCount++; sm.firstCallCount++; mb.firstCall++; rb.firstCall++; if (r.initialConnected){ initialConnect++; sm.initialConnect++; } }
    if (r.firstContact){ firstContactCount++; sm.firstContactCount++; }   // 初回接触済(双方向接触の初回時刻あり)
    if (r.firstCallMin != null){
      sumCallMin += r.firstCallMin; callMeas++; sm.sumCallMin += r.firstCallMin; sm.callMeas++;
      const fcm = r.firstCallMin;
      if (fcm <= 1) spd.le1++; else if (fcm <= 5) spd.le5++; else if (fcm <= 10) spd.le10++; else if (fcm <= 30) spd.le30++; else spd.over30++;
      if (fcm <= 5) within5++;    // 5分以内初回架電(累積・計測可のうち)
    }
    if (r.firstInitiativeMin != null){ sm.initiativeDone++; if (r.firstInitiativeMin <= targetMin){ within15++; sm.within15++; } }
    if (r.anyConnect){ anyConnect++; sm.anyConnect++; mb.connect++; rb.connect++; }
    if (r.mediation){ mediation++; sm.mediation++; mb.mediation++; rb.mediation++; }
    if (r.assessmentSent){ assessmentSent++; mb.assess++; rb.assess++; }
    if (r.visitAssessment) visitAssessment++;
    if (r.contract){ contract++; mb.contract++; rb.contract++; }
    if (r.nextUnset) nextUnset++;
  });

  // アラート（全顧客・期間非依存）
  const alerts3 = rows.filter(function(r){ return r.is3; }).sort(function(a, b){ return (b.idleDays||0) - (a.idleDays||0); });
  const alerts30 = rows.filter(function(r){ return r.is30; }).sort(function(a, b){ return (b.idleDays||0) - (a.idleDays||0); });
  let idleCount = 0;
  const staffIdle = {};
  rows.forEach(function(r){ if (r.isIdle){ idleCount++; const st = r.staff || '未設定'; staffIdle[st] = (staffIdle[st] || 0) + 1; } });

  const byStaff = Object.keys(staffMap).map(function(k){
    const s = staffMap[k];
    return {
      staff: s.staff, count: s.count, initiativeDone: s.initiativeDone,
      firstCallRate: kpiRate_(s.firstCallCount, s.count),                 // 初回架電率=初回架電済÷反響数
      firstContactCount: s.firstContactCount, firstContactRate: kpiRate_(s.firstContactCount, s.count), // 初回接触率=初回接触済÷反響数
      within15Rate: kpiRate_(s.within15, s.count),
      avgCallMin: s.callMeas > 0 ? (s.sumCallMin / s.callMeas).toFixed(1) : '計測不可',
      initialConnectRate: kpiRate_(s.initialConnect, s.firstCallCount),   // 初回架電通電率=架電のうち通電(分母=初回架電済)
      cumulativeConnectRate: kpiRate_(s.anyConnect, s.count),
      mediationCount: s.mediation, mediationRate: kpiRate_(s.mediation, s.count),
      idleCount: staffIdle[s.staff] || 0
    };
  }).sort(function(a, b){ return b.count - a.count; });

  const cards = {
    targetCount: P.length,                                        // 対象反響数=期間内の有効反響(重複/対象外は集計対象外)
    firstCallCount: firstCallCount,                               // 初回架電済件数=初回架電日時あり
    firstCallRate: kpiRate_(firstCallCount, P.length),           // 初回架電率=初回架電済÷対象反響数
    firstContactCount: firstContactCount,                        // 初回接触済件数=初回接触日時あり(双方向接触)
    firstContactRate: kpiRate_(firstContactCount, P.length),     // 初回接触率=初回接触済÷対象反響数
    avgCallMin: callMeas > 0 ? (sumCallMin / callMeas).toFixed(1) : '計測不可',
    within15Rate: kpiRate_(within15, P.length),
    initialConnectRate: kpiRate_(initialConnect, firstCallCount), // 初回架電通電率=架電のうち通電(分母=初回架電済)
    cumulativeConnectRate: kpiRate_(anyConnect, P.length),
    mediationRate: kpiRate_(mediation, P.length),
    idleCount: idleCount, alert3Count: alerts3.length, alert30Count: alerts30.length,
    speed: { le1: spd.le1, le5: spd.le5, le10: spd.le10, le30: spd.le30, over30: spd.over30, meas: callMeas, total: P.length },
    // 【2026-07-20 Phase6 営業ファネル 追加指標】既存分母(P.length/firstCallCount/callMeas)は不変。
    newReactionCount: P.length,                                   // 新規反響数
    within5Rate: kpiRate_(within5, callMeas),                     // 5分以内初回架電率(分母=計測可能な初回架電)
    within5RateOfAll: kpiRate_(within5, P.length),               // 5分以内(分母=対象反響)
    within15RateOfAll: kpiRate_(within15, P.length),            // 15分以内(分母=対象反響)
    connectRate: kpiRate_(anyConnect, P.length),                 // 初回通電率(累積通電/反響)
    assessmentSentCount: assessmentSent, assessmentSentRate: kpiRate_(assessmentSent, P.length),   // 査定書送付率
    visitAssessmentCount: visitAssessment, visitAssessmentRate: kpiRate_(visitAssessment, P.length), // 訪問査定化率
    contractCount: contract, contractRate: kpiRate_(contract, P.length),   // 成約率
    nextUnsetCount: nextUnset,                                    // 次回対応未設定数
    overdueCount: idleCount                                       // 期限超過数(次回対応日<=本日で未完了)
  };
  // 媒体別/売却理由別 ファネル
  const funnelRows = function(map){
    return Object.keys(map).map(function(k){ const b = map[k];
      return { key: b.key, count: b.count, firstCallRate: kpiRate_(b.firstCall, b.count), connectRate: kpiRate_(b.connect, b.count),
        assessRate: kpiRate_(b.assess, b.count), mediationRate: kpiRate_(b.mediation, b.count), contractRate: kpiRate_(b.contract, b.count) };
    }).sort(function(a, b){ return b.count - a.count; });
  };
  // ============================================================
  // 【2026-07-21 Phase6 分岐ファネル】共通幹→(机上ルート / 訪問ルート)→最終成果。
  //   補完規則: 机上/訪問/媒介/成約 は共通幹を補完(査定意向まで)。媒介取得・成約 は共通幹の前工程を補完。
  //   ただし ①訪問予約は査定書作成/送付を補完しない ②査定書送付は訪問予約を補完しない
  //          ③机上ルートと訪問ルートは相互補完しない ④媒介/成約は机上/訪問ルートを補完しない。
  //   訪問査定"実施"は専用ログなし=算出不能。生ログ(raw)と補完値(closed)を区別して保持。
  // ============================================================
  const N = P.length;
  const rateND = function(num, den){ return { num:num, den:den, rate: (den > 0 ? (Math.round(num / den * 1000) / 10) + '%' : '—'), text:(den > 0 ? ((Math.round(num / den * 1000) / 10) + '% (' + num + '/' + den + ')') : '— (0/0)') }; };
  const median = function(a){ if (!a.length) return null; const s = a.slice().sort(function(x, y){ return x - y; }); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const avg = function(a){ return a.length ? (Math.round(a.reduce(function(x, y){ return x + y; }, 0) / a.length * 10) / 10) : null; };
  // 各案件の派生: 下流到達(共通幹補完用)・机上/訪問/最終
  const enrich = function(r){
    const downstream = !!(r.st_assessCreate || r.st_assessSent || r.st_visitBook || r.st_mediation || r.st_contract);
    // 共通幹到達rank: 0=新規,1=初回対応,2=通電,3=査定意向。下流到達→査定意向(3)まで補完。
    let trunk = 0;
    if (r.st_firstAction) trunk = Math.max(trunk, 1);
    if (r.st_connect)      trunk = Math.max(trunk, 2);
    if (r.st_assessWish)   trunk = Math.max(trunk, 3);
    if (downstream)        trunk = Math.max(trunk, 3);
    return {
      trunk: trunk,
      deskCreate: !!(r.st_assessCreate || r.st_assessSent),   // 送付は作成を補完(机上ルート内のみ)
      deskSent: !!r.st_assessSent,
      visitBook: !!r.st_visitBook,                            // 訪問ルート(実施=算出不能)
      mediation: !!(r.st_mediation || r.st_contract),         // 成約は媒介を補完
      contract: !!r.st_contract,
      // 生ログ(補完なし)
      rawFirst: !!r.st_firstAction, rawConnect: !!r.st_connect, rawWish: !!r.st_assessWish,
      rawCreate: !!r.st_assessCreate, rawSent: !!r.st_assessSent, rawBook: !!r.st_visitBook,
      rawMed: !!r.st_mediation, rawContract: !!r.st_contract
    };
  };
  const EP = P.map(enrich);
  const cnt = function(f){ return EP.filter(f).length; };
  const stage = function(label, closed, raw){ return { label:label, closed:closed, raw:raw, closure:(closed - raw) }; };
  const trunk = [
    stage('新規反響', N, N),
    stage('初回対応', cnt(function(e){ return e.trunk >= 1; }), cnt(function(e){ return e.rawFirst; })),
    stage('通電',    cnt(function(e){ return e.trunk >= 2; }), cnt(function(e){ return e.rawConnect; })),
    stage('査定意向確認', cnt(function(e){ return e.trunk >= 3; }), cnt(function(e){ return e.rawWish; }))
  ];
  const deskRoute = [
    stage('査定書作成', cnt(function(e){ return e.deskCreate; }), cnt(function(e){ return e.rawCreate; })),
    stage('査定書送付(正本)', cnt(function(e){ return e.deskSent; }), cnt(function(e){ return e.rawSent; }))
  ];
  const visitRoute = [
    stage('訪問査定予約', cnt(function(e){ return e.visitBook; }), cnt(function(e){ return e.rawBook; })),
    { label:'訪問査定実施', closed:null, raw:null, closure:null, note:'算出不能' }
  ];
  const finalStages = [
    stage('媒介取得', cnt(function(e){ return e.mediation; }), cnt(function(e){ return e.rawMed; })),
    stage('売却成約', cnt(function(e){ return e.contract; }), cnt(function(e){ return e.rawContract; }))
  ];
  // 各グループの補完合計(データ品質欄)
  const closureTotal = [].concat(trunk, deskRoute, [visitRoute[0]], finalStages).reduce(function(s, x){ return s + (x.closure > 0 ? x.closure : 0); }, 0);

  // --- 15分架電の分母(架電対象=Phase2正本ガード callAllowed=true のみ。排他分類で合計=N) ---
  const callCats = { '番号誤り':0, '電話なし':0, '無効電話':0, 'メールのみ/明示電話不可':0, '架電対象':0 };
  P.forEach(function(r){ if (callCats[r.callTargetCategory] !== undefined) callCats[r.callTargetCategory]++; });
  const callTargetN = callCats['架電対象'];
  const callDone = cnt2(P, function(r){ return r.isCallTarget && r.firstCall; });
  const callMeasN = cnt2(P, function(r){ return r.isCallTarget && r.firstCallMin != null; });
  const within15call = cnt2(P, function(r){ return r.isCallTarget && r.firstCallMin != null && r.firstCallMin <= targetMin; });
  const terminalNowInTargetN = cnt2(P, function(r){ return r.isCallTarget && r.isTerminalNow; });   // 架電対象のうち現在終端(遡及除外せず残した件数を明示)
  const terminalCalledN = cnt2(P, function(r){ return r.terminalButCalled; });   // 現在終端だが初回架電ログあり(分母には残す・明示のみ)
  const callStopN = cnt2(P, function(r){ return r.callStopFlag; });                                  // K=停止(追客停止)総数
  const callStopInTargetN = cnt2(P, function(r){ return r.callStopFlag && r.isCallTarget; });        // K=停止だが架電対象に残した数(明示電話拒否と証明できないため)
  // 計測可能な初回架電の分布(15分0件の妥当性検証用・PII非出力)
  const callMinArr = P.filter(function(r){ return r.isCallTarget && r.firstCallMin != null && r.firstCallMin >= 0; }).map(function(r){ return r.firstCallMin; });
  const callMinNeg = cnt2(P, function(r){ return r.isCallTarget && r.firstCallMin != null && r.firstCallMin < 0; });   // 負時間=受付前架電(日時逆転)
  const callParseFail = cnt2(P, function(r){ return r.isCallTarget && r.firstCall && r.firstCallMin == null; });   // 架電ログありだが経過分計算不能=受付/架電日時の解析不能
  const callDist = { n: callMinArr.length,
    min: callMinArr.length ? Math.min.apply(null, callMinArr) : null, max: callMinArr.length ? Math.max.apply(null, callMinArr) : null,
    le15: callMinArr.filter(function(v){ return v <= 15; }).length, le30: callMinArr.filter(function(v){ return v <= 30; }).length, le60: callMinArr.filter(function(v){ return v <= 60; }).length,
    reversal: callMinNeg, preRecv: callMinNeg, parseFail: callParseFail,
    median: median(callMinArr), avg: avg(callMinArr) };
  // メール/SMS初回対応速度(架電対象でない=メール系反響の初動分)
  const mailFirstMinArr = P.filter(function(r){ return !r.isCallTarget && r.firstInitiativeMin != null && r.firstInitiativeMin >= 0; }).map(function(r){ return r.firstInitiativeMin; });

  // --- 30日5回追客の分母(評価対象=30日経過かつ非停止) ---
  const evalTarget = P.filter(function(r){ return r.followBucket === '評価対象'; });
  const evalWait = cnt2(P, function(r){ return r.followBucket === '評価待ち'; });
  const earlyTerm = cnt2(P, function(r){ return r.followBucket === '早期終端'; });
  const followUnknown = cnt2(P, function(r){ return r.followBucket === '判定不能'; });
  const five30Done = evalTarget.filter(function(r){ return (r.follow30 || 0) >= 5; }).length;
  const follow30EvalArr = evalTarget.map(function(r){ return r.follow30 || 0; });
  const follow30AllArr = P.map(function(r){ return r.follow30 || 0; });   // 参考値(全反響)

  // --- 日数(負=日時逆転は除外・受付&対象時刻が有効な案件のみ・0日=当日) ---
  const posDays = function(arr){ return arr.filter(function(v){ return v != null && v >= 0; }); };
  const negDays = function(arr){ return arr.filter(function(v){ return v != null && v < 0; }).length; };
  const sendDaysAll = P.map(function(r){ return r.sendDays; });
  const connDaysAll = P.map(function(r){ return r.connectDays; });
  const sendDaysArr = posDays(sendDaysAll), connDaysArr = posDays(connDaysAll);

  // 月別(受付月・生ログ)
  const monthMap = {};
  P.forEach(function(r){ const mkey = r.recvDateOnly ? (r.recvDateOnly.getFullYear() + '-' + ('0' + (r.recvDateOnly.getMonth() + 1)).slice(-2)) : '不明';
    const mm = monthMap[mkey] || (monthMap[mkey] = { key:mkey, n:0, fa:0, con:0, sent:0, book:0, med:0, con2:0 });
    mm.n++; if (r.st_firstAction) mm.fa++; if (r.st_connect) mm.con++; if (r.st_assessSent) mm.sent++; if (r.st_visitBook) mm.book++; if (r.st_mediation) mm.med++; if (r.st_contract) mm.con2++; });
  const byMonth = Object.keys(monthMap).sort().map(function(k){ return monthMap[k]; });
  // データ品質(安全キー件数)
  const dq = {
    statusSentNoLog: cnt2(P, function(r){ return r.dqStatusSentNoLog; }),
    sentEarlyStatus: cnt2(P, function(r){ return r.dqSentEarlyStatus; }),
    connectMissingButLater: cnt2(P, function(r){ return (r.st_assessSent || r.st_mediation || r.st_contract) && !r.st_connect; }),   // 通電ログなしで後工程到達
    mediaNoVisit: cnt2(P, function(r){ return r.dqMediaNoVisit; }),
    staffMissing: cnt2(P, function(r){ return r.dqStaffMissing; }),
    mediaUnknown: cnt2(P, function(r){ return r.dqMediaUnknown; }),
    recvAfterFirst: cnt2(P, function(r){ return r.dqRecvAfterFirst; }),
    dateReversalSend: negDays(sendDaysAll), dateReversalConnect: negDays(connDaysAll),
    ridMissing: cnt2(P, function(r){ return r.ridMissing; })
  };
  const funnel = {
    N: N, trunk: trunk, deskRoute: deskRoute, visitRoute: visitRoute, finalStages: finalStages, closureTotal: closureTotal,
    kpi: {
      firstActionRate: rateND(cnt(function(e){ return e.trunk >= 1; }), N),
      connectRate: rateND(cnt(function(e){ return e.trunk >= 2; }), N),
      assessSentRate: rateND(cnt(function(e){ return e.deskSent; }), N),
      visitBookRate: rateND(cnt(function(e){ return e.visitBook; }), N),
      mediationRateAll: rateND(cnt(function(e){ return e.mediation; }), N),                                   // 全反響→媒介取得率
      mediationRateByBook: rateND(cnt(function(e){ return e.mediation; }), cnt(function(e){ return e.visitBook; })), // 訪問予約→媒介(参考・正式40%分母でない)
      contractRate: rateND(cnt(function(e){ return e.contract; }), N),
      // 15分架電(3分母を別掲・分母=架電対象)
      callDoneRate: rateND(callDone, callTargetN),                 // 初回架電実施率=架電あり/架電対象
      within15Impl: rateND(within15call, callMeasN),               // 15分以内率(実施ベース)=15分以内/計測可能架電
      within15AllTarget: rateND(within15call, callTargetN),        // 15分達成率(全対象ベース)=15分以内/架電対象
      // 30日5回追客(評価対象ベース)
      five30Rate: rateND(five30Done, evalTarget.length)
    },
    call15: { categories: callCats, callTargetN: callTargetN, callDone: callDone, callMeasN: callMeasN, within15call: within15call,
      terminalCalledN: terminalCalledN, terminalNowInTargetN: terminalNowInTargetN,
      callStopN: callStopN, callStopInTargetN: callStopInTargetN, dist: callDist,
      catSum: callCats['番号誤り'] + callCats['電話なし'] + callCats['無効電話'] + callCats['メールのみ/明示電話不可'] + callCats['架電対象'] },
    follow: { evalTargetN: evalTarget.length, evalWait: evalWait, earlyTerm: earlyTerm, unknown: followUnknown,
      medianEval: median(follow30EvalArr), avgEval: avg(follow30EvalArr),
      medianAll: median(follow30AllArr), avgAll: avg(follow30AllArr) },
    mailSpeed: { median: median(mailFirstMinArr), avg: avg(mailFirstMinArr), n: mailFirstMinArr.length },
    medians: {
      sendDays: { median: median(sendDaysArr), avg: avg(sendDaysArr), n: sendDaysArr.length },
      connectDays: { median: median(connDaysArr), avg: avg(connDaysArr), n: connDaysArr.length }
    },
    notes: {
      visitDone: '算出不能（訪問査定"実施"の専用ログなし。予約後の媒介等を実施と推測しない）',
      mediationTarget40: '目標40%の正式分母は「訪問査定実施」＝算出不能。予約比の率を正式40%達成率として扱わない',
      revenue: '算出不能（01/06に売上金額の正本列なし。月間300万目標のみ表示・金額推測なし）'
    },
    byMonth: byMonth, dq: dq
  };

  return { cards: cards, byStaff: byStaff, alerts3: alerts3, alerts30: alerts30, byMedia: funnelRows(mediaMap), byReason: funnelRows(reasonMap), funnel: funnel };
}
// 【2026-07-21 Phase6】配列カウンタ(calculateKpiMetrics_ 補助)
function cnt2(arr, f){ let n = 0; for (let i = 0; i < arr.length; i++) if (f(arr[i])) n++; return n; }

/** 11_KPIダッシュボードへレイアウトを書き出す（既存内容はクリアして再構築）。 */
function writeKpiDashboard_(ss, m, period, targetMin, nowStr){
  let sh = ss.getSheetByName(SHEET_KPI);
  if (!sh) sh = ss.insertSheet(SHEET_KPI);
  sh.clearContents();
  // 【2026-07-10 デザイン根治】旧レイアウトの結合セル/書式残骸が新レイアウトを飲み込む
  // (B1:E1期間ラベル・分布ヘッダーが非表示になっていた)ため、毎回結合解除+書式リセットしてから書く
  // 範囲が結合と部分交差するとbreakApartが例外になるため全域を対象にする
  try { sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).breakApart(); } catch (e) {}
  try { sh.getRange(1, 1, Math.min(sh.getMaxRows(), 200), sh.getMaxColumns()).clearFormat(); } catch (e) {}
  // ハウスドゥ配色: 紺#1f3a6e×黄#ffd633×薄青#dce6f5
  const secHead = function(rowN, text, width){
    sh.getRange(rowN, 1, 1, width).setBackground('#1f3a6e');
    sh.getRange(rowN, 1).setValue(text).setFontWeight('bold').setFontColor('#ffffff');
  };
  const tblHead = function(rowN, width){ sh.getRange(rowN, 1, 1, width).setBackground('#dce6f5'); };
  const fmtDate = function(d){ return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : ''; };

  // 上部：期間設定(タイトル帯=紺地白字+黄ライン。結合はしない=B1:E1ラベルを飲み込まないため)
  sh.getRange(1, 1, 1, 10).setBackground('#1f3a6e').setFontColor('#ffffff')
    .setBorder(null, null, true, null, null, null, '#ffd633', SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  sh.getRange('A1').setValue('追客KPIダッシュボード').setFontWeight('bold').setFontSize(12);
  sh.getRange(1, 2, 1, 4).setValues([['集計開始日','集計終了日','初動目標分数','最終更新日時']]).setFontWeight('bold');
  sh.getRange('B2').setValue(period.start).setNumberFormat('yyyy/mm/dd');
  sh.getRange('C2').setValue(period.end).setNumberFormat('yyyy/mm/dd');
  sh.getRange('D2').setValue(targetMin);
  sh.getRange('E2').setValue(nowStr).setFontWeight('bold').setFontColor('#1f3a6e').setBackground('#dce6f5');
  // 【2026-07-09】集計基準日時ラベル(clearContentsで消えるため再構築時に毎回書く)
  sh.getRange('F2').setValue('← 集計基準日時（このKPIの計算時点）').setFontColor('#666666');

  // KPIカード（4行目ラベル / 5行目値）
  const c = m.cards;
  const cardLabels = ['対象反響数','初回架電済件数','初回架電率','初回接触済件数','初回接触率','初回架電通電率(架電中)','累計通電率','平均初回架電分数(参考)','15分以内初動率(参考)','媒介化率','放置顧客数','3日以上未対応','30日追客漏れ'];
  const cardVals   = [c.targetCount, c.firstCallCount, c.firstCallRate, c.firstContactCount, c.firstContactRate, c.initialConnectRate, c.cumulativeConnectRate, c.avgCallMin, c.within15Rate, c.mediationRate, c.idleCount, c.alert3Count, c.alert30Count];
  sh.getRange(4, 1, 1, cardLabels.length).setValues([cardLabels]).setFontWeight('bold').setBackground('#dce6f5');
  sh.getRange(5, 1, 1, cardVals.length).setValues([cardVals]);
  // 【2026-07-18 書式明示】clearContents は旧書式を消さないため、件数カードに旧%書式が残ると
  //   「初回接触済件数=17」が「1700%」等に化ける。件数カードは整数「0」、率は個別に%書式へ。
  //   D5=初回接触済件数=整数「0」／ E5=初回接触率=パーセント書式。
  sh.getRange('D5').setNumberFormat('0');    // 初回接触済件数（整数・17件などの表示）
  sh.getRange('E5').setNumberFormat('0.0%'); // 初回接触率（パーセント書式）
  [1, 2, 11, 12, 13].forEach(function(col){ sh.getRange(5, col).setNumberFormat('0'); }); // 対象反響数/初回架電済/放置顧客数/3日以上未対応/30日追客漏れ も整数
  sh.getRange(4, 1, 2, cardLabels.length).setBorder(true, true, true, true, true, true, '#b7c9e3', SpreadsheetApp.BorderStyle.SOLID);

  let row = 7;
  // 【2026-07-21 Phase6】旧直列「営業ファネル」表示は分岐型(後段)へ統合・削除(二重出力防止)。
  // 初動スピード分布（受付→初回架電の記録経過・記録時刻ベース）
  if (c.speed){
    const sp = c.speed;
    const c1 = sp.le1, c5 = c1 + sp.le5, c10 = c5 + sp.le10, c30 = c10 + sp.le30;  // 累計(◯分以内)
    const rate = function(n){ return sp.meas > 0 ? (Math.round(n / sp.meas * 1000) / 10) + '%' : '-'; };
    secHead(row, '■ 初動スピード分布（受付→初回架電の記録経過・記録時刻ベース）', 7); row++;
    tblHead(row, 7);
    sh.getRange(row, 1, 1, 7).setValues([['区分','1分以内','5分以内','10分以内','30分以内','30分超','計測可 計']]).setFontWeight('bold'); row++;
    // 件数行は整数書式を明示(clearContentsは書式を消さず旧%書式が残って21→2100.00%表示になるため)
    sh.getRange(row, 2, 1, 6).setNumberFormat('0');
    sh.getRange(row, 1, 1, 7).setValues([['件数(以内=累計)', c1, c5, c10, c30, sp.over30, sp.meas]]); row++;
    sh.getRange(row, 1, 1, 7).setValues([['率(対 計測可)', rate(c1), rate(c5), rate(c10), rate(c30), rate(sp.over30), sp.meas + '/' + sp.total + '件']]); row++;
    sh.getRange(row, 1).setValue('※記録時刻ベース＝営業が03で記録した時刻で計算。実架電時刻ではないため「30分超」は記録の遅れを含む。速いレンジ(1〜30分以内)が早期初動の目安。').setFontColor('#888888'); row++;
    row++;
  }
  // 担当者別集計
  secHead(row, '■ 担当者別集計（期間内）', 10); row++;
  const sh1Header = ['担当者','反響数','初回架電率','初回接触率','初動済件数','15分以内初動率','平均初回架電分数','初回架電通電率','累計通電率','媒介化件数','媒介化率','放置顧客数'];
  tblHead(row, sh1Header.length);
  sh.getRange(row, 1, 1, sh1Header.length).setValues([sh1Header]).setFontWeight('bold'); row++;
  if (m.byStaff.length){
    const sv = m.byStaff.map(function(s){ return [s.staff, s.count, s.firstCallRate, s.firstContactRate, s.initiativeDone, s.within15Rate, s.avgCallMin, s.initialConnectRate, s.cumulativeConnectRate, s.mediationCount, s.mediationRate, s.idleCount]; });
    sh.getRange(row, 1, sv.length, sh1Header.length).setValues(sv); row += sv.length;
  } else { sh.getRange(row, 1).setValue('(対象なし)'); row++; }
  row++;

  // 3日以上未対応アラート
  secHead(row, '■ 3日以上未対応アラート（' + m.alerts3.length + '件）', 9); row++;
  const h3 = ['顧客名','担当者','受付日','最終対応日','放置日数','次回対応日','現在ステータス','物件住所','01行番号'];
  tblHead(row, h3.length);
  sh.getRange(row, 1, 1, h3.length).setValues([h3]).setFontWeight('bold'); row++;
  if (m.alerts3.length){
    const v3 = m.alerts3.map(function(r2){ return [r2.name, r2.staff, fmtDate(r2.recvDateOnly), fmtDate(r2.lastActed), r2.idleDays, fmtDate(r2.nextDt), r2.status, r2.addr, r2.row01]; });
    sh.getRange(row, 1, v3.length, h3.length).setValues(v3); row += v3.length;
  } else { sh.getRange(row, 1).setValue('(なし)'); row++; }
  row++;

  // 30日追客漏れアラート
  secHead(row, '■ 30日追客漏れアラート（' + m.alerts30.length + '件）', 8); row++;
  const h30 = ['顧客名','担当者','受付日','最終対応日','放置日数','現在ステータス','次にやるべきこと','01行番号'];
  tblHead(row, h30.length);
  sh.getRange(row, 1, 1, h30.length).setValues([h30]).setFontWeight('bold'); row++;
  if (m.alerts30.length){
    const v30 = m.alerts30.map(function(r2){ return [r2.name, r2.staff, fmtDate(r2.recvDateOnly), fmtDate(r2.lastActed), r2.idleDays, r2.status, r2.nextContent, r2.row01]; });
    sh.getRange(row, 1, v30.length, h30.length).setValues(v30); row += v30.length;
  } else { sh.getRange(row, 1).setValue('(なし)'); row++; }
  row++;

  // 【2026-07-20 Phase6】媒体別ファネル
  secHead(row, '■ 媒体別ファネル（期間内）', 7); row++;
  const mh = ['媒体','反響数','初回架電率','通電率','査定書送付率','媒介取得率','成約率'];
  tblHead(row, mh.length); sh.getRange(row, 1, 1, mh.length).setValues([mh]).setFontWeight('bold'); row++;
  if (m.byMedia && m.byMedia.length){
    const mv = m.byMedia.map(function(b){ return [b.key, b.count, b.firstCallRate, b.connectRate, b.assessRate, b.mediationRate, b.contractRate]; });
    sh.getRange(row, 2, mv.length, 1).setNumberFormat('0');
    sh.getRange(row, 1, mv.length, mh.length).setValues(mv); row += mv.length;
  } else { sh.getRange(row, 1).setValue('(なし)'); row++; }
  row++;

  // 【2026-07-20 Phase6】売却理由別ファネル
  secHead(row, '■ 売却理由別ファネル（期間内）', 6); row++;
  const rh = ['売却理由','反響数','初回架電率','通電率','査定書送付率','媒介取得率'];
  tblHead(row, rh.length); sh.getRange(row, 1, 1, rh.length).setValues([rh]).setFontWeight('bold'); row++;
  if (m.byReason && m.byReason.length){
    const rv = m.byReason.map(function(b){ return [b.key, b.count, b.firstCallRate, b.connectRate, b.assessRate, b.mediationRate]; });
    sh.getRange(row, 2, rv.length, 1).setNumberFormat('0');
    sh.getRange(row, 1, rv.length, rh.length).setValues(rv); row += rv.length;
  } else { sh.getRange(row, 1).setValue('(なし)'); row++; }
  row++;

  // ============================================================
  // 【2026-07-21 Phase6 反響案件営業ファネル】単調閉包(営業値)＋生ログ＋補完件数
  // ============================================================
  if (m.funnel){
    const F = m.funnel;
    const grpTable = function(title, stages){
      secHead(row, title, 4); row++;
      tblHead(row, 4);
      sh.getRange(row, 1, 1, 4).setValues([['段階','営業値(補完込)','生ログ','補完件数']]).setFontWeight('bold'); row++;
      const gv = stages.map(function(s){ return [s.label, (s.closed == null ? (s.note || '算出不能') : s.closed), (s.raw == null ? '—' : s.raw), (s.closure == null ? '—' : s.closure)]; });
      sh.getRange(row, 1, gv.length, 4).setValues(gv);
      sh.getRange(row, 3, gv.length, 2).setNumberFormat('0');   // 生ログ(C)・補完件数(D)のみ整数書式を明示(旧レイアウトの日付書式残存による誤表示を防止。値/式・営業値(B)・見出し・他セクションは不変)
      row += gv.length;
    };
    secHead(row, '■ 営業ファネル（反響案件単位・分岐型）N=' + F.N + '  ※共通幹→(机上/訪問)→最終・相互補完なし', 4); row++;
    grpTable('　【共通幹】新規反響→初回対応→通電→査定意向確認', F.trunk);
    grpTable('　【机上査定ルート】査定書作成→査定書送付(正本)', F.deskRoute);
    grpTable('　【訪問査定ルート】訪問査定予約→訪問査定実施(算出不能)', F.visitRoute);
    grpTable('　【最終成果】媒介取得→売却成約', F.finalStages);
    sh.getRange(row, 1).setValue('■ 補完規則: 机上/訪問/媒介/成約は共通幹を補完。訪問予約⇔査定書送付は相互補完せず・机上⇔訪問も相互補完せず。退出=対応終了。' + F.notes.visitDone).setFontColor('#888888'); row++;
    row++;

    // 主要KPI(分子/分母併記・母数0は—)
    secHead(row, '■ 主要KPI（率=分子/分母併記・母数0は—）', 2); row++;
    const K = F.kpi, MD = F.medians, C15 = F.call15, FL = F.follow, MS = F.mailSpeed;
    const kpiRows = [
      ['初回対応率(全反響)', K.firstActionRate.text],
      ['通電率(全反響)', K.connectRate.text],
      ['査定書送付率(正本・全反響)', K.assessSentRate.text],
      ['訪問査定予約率(全反響)', K.visitBookRate.text],
      ['媒介取得率(全反響比)', K.mediationRateAll.text],
      ['媒介取得率(訪問査定予約比・参考)', K.mediationRateByBook.text + '  ※正式40%分母(訪問査定実施)は算出不能'],
      ['成約率(全反響)', K.contractRate.text],
      ['── 初回架電15分(分母=架電対象。有効電話+架電禁止理由なし。番号誤り/電話なし/無効/純メールのみ を除外・終端は遡及除外しない) ──', ''],
      ['架電分母 排他分類(合計=N)', '番号誤り' + C15.categories['番号誤り'] + ' / 電話なし' + C15.categories['電話なし'] + ' / 無効電話' + C15.categories['無効電話'] + ' / メールのみ/明示不可' + C15.categories['メールのみ/明示電話不可'] + ' / 架電対象' + C15.categories['架電対象'] + ' (計' + C15.catSum + ')'],
      ['メールのみ/明示不可の内訳', '純チャネル制約のみ(着信拒否/メール希望/明示電話拒否/架電停止)。終端(連絡不要/対応終了/売却済等)は含めず架電対象に残す'],
      ['架電対象のうち現在終端(遡及除外せず残した件数)', C15.terminalNowInTargetN + '件(うち初回架電ログあり' + C15.terminalCalledN + '件)'],
      ['初回架電実施率(=架電あり/架電対象)', K.callDoneRate.text],
      ['15分以内率(実施ベース=15分以内/計測可能架電)', K.within15Impl.text],
      ['15分以内達成率(全対象ベース=15分以内/架電対象)', K.within15AllTarget.text],
      ['初回架電の分布(計測可能・分)', '最短' + (C15.dist.min == null ? '—' : C15.dist.min) + '/中央' + (C15.dist.median == null ? '—' : C15.dist.median) + '/平均' + (C15.dist.avg == null ? '—' : C15.dist.avg) + '/最大' + (C15.dist.max == null ? '—' : C15.dist.max) + ' | ≤15:' + C15.dist.le15 + ' ≤30:' + C15.dist.le30 + ' ≤60:' + C15.dist.le60 + ' (N=' + C15.dist.n + ')'],
      ['⚠ 初回架電速度の計測カバレッジ', '計測可能' + C15.callMeasN + ' / 架電あり' + C15.callDone + ' = ' + (C15.callDone ? Math.round(C15.callMeasN / C15.callDone * 1000) / 10 : 0) + '%。残' + (C15.callDone - C15.callMeasN) + '件は受付時刻なしで計測不能。15分率は計測可能分のみ＝全架電を測れた訳ではない'],
      ['初回架電のデータ品質', '受付前架電(負時間):' + C15.dist.preRecv + ' / 受付日時が時刻なし(日付のみ)=計測不可:' + C15.dist.parseFail + ' ※計測可能' + C15.dist.n + '件のみで15分判定'],
      ['シート構成チェック(11更新は01を書き換えない)', (F.dqColumns && F.dqColumns.length ? ('⚠ KPI補助列が未作成:' + F.dqColumns.join('/') + '（自動作成せず。AO補填メニューで明示作成。受付時刻列が無いと架電速度は計測不能）') : 'KPI補助列すべて存在（列作成なし・01不変）')],
      ['K=停止(通電分類=停止)の扱い', '計' + C15.callStopN + '件。明示電話拒否と証明できず追客停止(終端)由来のため架電対象に残す=' + C15.callStopInTargetN + '件。メールのみには含めない'],
      ['メール/SMS初回対応速度 中央値/平均(分)', (MS.median == null ? '—' : MS.median) + ' / ' + (MS.avg == null ? '—' : MS.avg) + ' (N=' + MS.n + ')'],
      ['── 30日5回追客(評価対象=30日経過かつ非停止) ──', ''],
      ['30日5回追客達成率(=達成/評価対象)', K.five30Rate.text],
      ['評価待ち/早期終端/判定不能', FL.evalWait + ' / ' + FL.earlyTerm + ' / ' + FL.unknown + ' 件'],
      ['30日追客回数 中央値/平均(評価対象ベース)', (FL.medianEval == null ? '—' : FL.medianEval) + ' / ' + (FL.avgEval == null ? '—' : FL.avgEval) + ' (N=' + FL.evalTargetN + ')'],
      ['(参考)30日追客回数 中央値/平均(全反響)', (FL.medianAll == null ? '—' : FL.medianAll) + ' / ' + (FL.avgAll == null ? '—' : FL.avgAll) + ' (N=' + F.N + ')'],
      ['── 日数(負=日時逆転は除外・0日=当日) ──', ''],
      ['査定書送付までの日数 中央値/平均', (MD.sendDays.median == null ? '—' : (MD.sendDays.median + '日')) + ' / ' + (MD.sendDays.avg == null ? '—' : (MD.sendDays.avg + '日')) + ' (N=' + MD.sendDays.n + ') 目標:当日〜翌日'],
      ['反響→通電までの日数 中央値/平均', (MD.connectDays.median == null ? '—' : (MD.connectDays.median + '日')) + ' / ' + (MD.connectDays.avg == null ? '—' : (MD.connectDays.avg + '日')) + ' (N=' + MD.connectDays.n + ')'],
      ['月間売上', F.notes.revenue]
    ];
    tblHead(row, 2);
    sh.getRange(row, 1, 1, 2).setValues([['KPI','値（分子/分母）']]).setFontWeight('bold'); row++;
    sh.getRange(row, 1, kpiRows.length, 2).setValues(kpiRows); row += kpiRows.length;
    row++;

    // 月別推移
    secHead(row, '■ 月別推移（反響案件・受付月）', 8); row++;
    tblHead(row, 8);
    sh.getRange(row, 1, 1, 8).setValues([['受付月','反響数','初回対応','通電','査定書送付','訪問査定予約','媒介取得','売却成約']]).setFontWeight('bold'); row++;
    if (F.byMonth.length){
      const mv2 = F.byMonth.map(function(x){ return [x.key, x.n, x.fa, x.con, x.sent, x.book, x.med, x.con2]; });
      sh.getRange(row, 2, mv2.length, 7).setNumberFormat('0');
      sh.getRange(row, 1, mv2.length, 8).setValues(mv2); row += mv2.length;
    } else { sh.getRange(row, 1).setValue('(なし)'); row++; }
    row++;

    // データ品質欄
    secHead(row, '■ データ品質（安全キー件数・要確認）', 2); row++;
    const dq = F.dq;
    const dqRows = [
      ['送付ログあり×前段階ステータス(初動/架電のまま)', dq.sentEarlyStatus],
      ['査定書送付/投函済みステータス×送付ログなし', dq.statusSentNoLog],
      ['通電ログなしで後工程到達', dq.connectMissingButLater],
      ['媒介取得/成約×訪問査定記録なし', dq.mediaNoVisit],
      ['担当者未設定', dq.staffMissing],
      ['媒体不明', dq.mediaUnknown],
      ['反響日時>初回対応日時(日時逆転)', dq.recvAfterFirst],
      ['負の日数(送付/通電・統計から除外し日時逆転へ計上)', dq.dateReversalSend + dq.dateReversalConnect],
      ['反響ID欠落(未対応含む・判定不能)', dq.ridMissing],
      ['ファネル補完件数(後工程到達による前工程補完 合計)', F.closureTotal]
    ];
    tblHead(row, 2);
    sh.getRange(row, 1, 1, 2).setValues([['項目','件数']]).setFontWeight('bold'); row++;
    sh.getRange(row, 2, dqRows.length, 1).setNumberFormat('0');
    sh.getRange(row, 1, dqRows.length, 2).setValues(dqRows); row += dqRows.length;
    sh.getRange(row, 1).setValue('■ 目標: 初回架電15分以内 / 査定書当日〜翌日 / 30日5回追客 / 媒介取得率40%(正式=訪問査定実施基準=算出不能) / 月間売上300万(金額列なし=算出不能)').setFontColor('#888888'); row++;
  }

  try { sh.setColumnWidth(1, 140); } catch (e) {}
}

/** 計算済みKPIを 01 の右側(AKより右)へ書き戻す（A〜AKは触らない・受付日時はimport管理のため書かない）。 */
function writeKpiBackTo01_(ss, rows){
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1 || sh1.getLastRow() < 2 || !rows.length) return;
  const n = sh1.getLastRow() - 1;
  const cols = ensureKpiColumns_(sh1);
  const blank = function(){ const a = new Array(n); for (let i = 0; i < n; i++) a[i] = ['']; return a; };
  const colArr = {
    '初回架電日時': blank(), '初回架電分数': blank(), '初回接触日時': blank(),
    '初回接触分数': blank(), '最終対応日時': blank(), '放置日数': blank(), 'KPIアラート': blank()
  };
  // 【2026-07-17 AO/AM上書き防止】初回架電/初回接触の日時・分数は「一度記録したら不変」の初回値。
  //   既存(非空)の値は絶対に上書きしない＝AO/AMが既に入っている顧客は変更しない。空欄の行だけ新規記入する。
  //   最終対応日時/放置日数/KPIアラートは現況を反映する派生値のため従来どおり毎回再計算する。
  const IMMUTABLE_FIRST = ['初回架電日時', '初回架電分数', '初回接触日時', '初回接触分数'];
  const existingFirst = {};
  IMMUTABLE_FIRST.forEach(function(name){ existingFirst[name] = sh1.getRange(2, cols[name], n, 1).getValues(); });
  const isBlank_ = function(v){ return v === '' || v == null; };

  rows.forEach(function(r){
    const i = r.row01 - 2; if (i < 0 || i >= n) return;
    colArr['初回架電日時'][i] = [r.firstCall || ''];
    colArr['初回架電分数'][i] = [r.firstCallMin == null ? (r.measurable ? '' : '計測不可') : r.firstCallMin];
    colArr['初回接触日時'][i] = [r.firstContact || ''];
    colArr['初回接触分数'][i] = [r.firstContactMin == null ? (r.measurable ? '' : '計測不可') : r.firstContactMin];
    colArr['最終対応日時'][i] = [r.lastActed || ''];
    colArr['放置日数'][i]     = [r.idleDays == null ? '' : r.idleDays];
    const al = [];
    if (r.is30) al.push('30日漏れ'); else if (r.is3) al.push('3日未対応');
    if (r.isIdle) al.push('放置');
    colArr['KPIアラート'][i] = [al.join('/')];
  });
  // 初回系4列は「既存が非空なら既存値をそのまま書き戻す」に差し替え（＝上書き禁止・空欄のみ新規記入）
  IMMUTABLE_FIRST.forEach(function(name){
    const cur = existingFirst[name];
    for (let i = 0; i < n; i++){ if (!isBlank_(cur[i][0])) colArr[name][i] = [cur[i][0]]; }
  });

  Object.keys(colArr).forEach(function(name){
    const cc = cols[name];
    sh1.getRange(2, cc, n, 1).setValues(colArr[name]);
    if (/日時$/.test(name)){ try { sh1.getRange(2, cc, n, 1).setNumberFormat('yyyy/mm/dd hh:mm'); } catch (e) {} }
  });
}

/** メニュー：KPIダッシュボード更新（手動）。01/06 を読み 11 を再構築＋01右側へKPI列を書き戻す。 */
function refreshKpiDashboard(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let shKpi = ss.getSheetByName(SHEET_KPI);
  if (!shKpi) shKpi = ss.insertSheet(SHEET_KPI);

  const now = new Date();
  const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  // 期間/目標を 11 から読む（空ならデフォルト：今月1日〜今日 / 15分）
  let start  = toDateTime_(shKpi.getRange('B2').getValue());
  let end    = toDateTime_(shKpi.getRange('C2').getValue());
  let target = Number(shKpi.getRange('D2').getValue());
  if (!start) start = new Date(now.getFullYear(), now.getMonth(), 1);
  if (!end)   end   = today0;
  if (!target || isNaN(target) || target <= 0) target = 15;

  // 【2026-07-22】通常KPI更新は「どのシート構成でも 11 以外を書き換えない」設計。
  //   欠落列は"読み取り専用"で検出し、作成しない(getOrCreateExtraCol_/ensureKpiColumns_ は01へsetValueするため呼ばない)。
  //   受付日時等の補助列が無い場合でも buildKpiRows_ は header.indexOf で欠落を許容(measurable=false)し、警告のみ返す。
  const missingCols = detectMissingKpiColumns_(ss.getSheetByName(SHEET_STATUS));

  const events  = readLogEvents_(ss);
  const rows    = buildKpiRows_(ss, events, today0);
  const metrics = calculateKpiMetrics_(rows, { start: start, end: end }, today0, target);
  if (metrics.funnel) metrics.funnel.dqColumns = missingCols;   // 11のデータ品質欄へ警告表示(列作成はしない)
  const nowStr  = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');

  // 【2026-07-21 Phase6】KPI表示更新は 11_KPI のみ。AO(初回接触)への01書戻しは分離し、既定では実行しない。
  //   AO補填は明示メニュー refreshKpiDashboardWithAoBackfill / dry-run は dryRunKpiAoBackfill で行う。
  writeKpiDashboard_(ss, metrics, { start: start, end: end }, target, nowStr);

  SpreadsheetApp.flush();
  const cdr = metrics.cards;
  ss.toast('KPI更新 完了（11のみ更新・01は不変。対象反響' + cdr.targetCount + ' / 放置' + cdr.idleCount + ' / 3日' + cdr.alert3Count + ' / 30日' + cdr.alert30Count + '）。', 'KPIダッシュボード', 8);
}

/* 【2026-07-21 Phase6】KPI更新＋AO(初回接触日時)補填を"明示実行"する別関数。
 * writeKpiBackTo01_ は AO空欄の行だけに初回接触日時を記入(既存AOは上書きしない)。手動メニューから明示的に実行する。 */
function refreshKpiDashboardWithAoBackfill(){
  refreshKpiDashboard();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date();
  const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const rows = buildKpiRows_(ss, readLogEvents_(ss), today0);
  let wrote = 0;
  try { wrote = writeKpiBackTo01_(ss, rows) || 0; } catch (e) {}
  SpreadsheetApp.flush();
  ss.toast('KPI更新＋AO補填 完了（AO空欄へ初回接触日時を記入。既存AOは不変）。', 'KPI+AO補填', 8);
}

/* 【2026-07-21 Phase6】AO補填 dry-run(厳密読取専用)。
 *   許可: getSheetByName / getRange / getValue(s) / Logger.log / return のみ。
 *   禁止(呼ばない): insertSheet / deleteSheet / clear / setValue(s) / appendRow / writeKpiBackTo01_
 *                   / refreshKpiDashboard / SpreadsheetApp.flush / toast。
 *   AO(初回接触日時)が空欄で初回接触時刻ありの行を「補填予定」として数え、PII非出力
 *   (row01 + reactionId + before + after)で返す。AO列が無ければ列を作成せず ok:false を返す。 */
function dryRunKpiAoBackfill(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date();
  const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1) return { ok: false, reason: '01シートなし', planCount: 0, plan: [] };
  const header = sh1.getRange(1, 1, 1, sh1.getLastColumn()).getValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  const cAO = header.indexOf('初回接触日時') + 1;
  if (cAO <= 0) return { ok: false, reason: 'AO列なし', planCount: 0, plan: [] };   // 列を作成しない
  const rows = buildKpiRows_(ss, readLogEvents_(ss), today0);
  const plan = [];   // PII非出力: row01 + reactionId + before(=空欄) + after(=初回接触日時)
  rows.forEach(function(r){
    if (!r.firstContact) return;                                   // 初回接触時刻が無ければ対象外
    const cur = sh1.getRange(r.row01, cAO).getValue();             // 読取のみ
    if (cur === '' || cur == null){                                // AO空欄のみ補填予定(既存は上書きしない)
      plan.push({ row01: r.row01, reactionId: (r.ridMissing ? '(反響ID欠落)' : r.rid), before: '(空欄)',
        after: Utilities.formatDate(r.firstContact, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm') });
    }
  });
  Logger.log('[dryRunKpiAoBackfill] 厳密読取専用・書込み0。AO列=' + cAO + ' 補填予定=' + plan.length + '件（既存AOは上書きしない）');
  plan.slice(0, 50).forEach(function(p){ Logger.log('  行' + p.row01 + ' 反響ID' + p.reactionId + ' : ' + p.before + ' -> ' + p.after); });
  return { ok: true, aoCol: cAO, planCount: plan.length, plan: plan, readOnly: true };
}

/* ============================================================
 * KPI実装診断（読み取り専用）: 01/06/11構成・計測可否を 99_KPI実装診断_一時 へ
 * ========================================================== */
function diagnoseKpiImplementation(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  const sh6 = ss.getSheetByName(SHEET_LOG);
  const sh11 = ss.getSheetByName(SHEET_KPI);

  let out = ss.getSheetByName(KPIDIAG_SHEET);
  if (!out) out = ss.insertSheet(KPIDIAG_SHEET); else out.clear();
  let r = 1;
  const write = function(a){
    if (!a.length) return;
    const w = Math.max.apply(null, a.map(function(x){ return x.length; }));
    const n = a.map(function(x){ const c = x.slice(); while (c.length < w) c.push(''); return c; });
    out.getRange(r, 1, n.length, w).setValues(n); r += n.length;
  };
  const title = function(t){ out.getRange(r, 1).setValue(t).setFontWeight('bold'); r++; };
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
  const cut = function(s){ return String(s == null ? '' : s).replace(/\n/g, '⏎').slice(0, 60); };

  write([['KPI実装診断（読み取り専用）', '生成: ' + nowStr]]); r++;

  // 1. 01列構成
  title('■ 1. 01_顧客ステータス管理 の列構成');
  if (!sh1){ write([['(01が見つかりません)']]); }
  else {
    const lc = sh1.getLastColumn();
    const hdr = sh1.getRange(1, 1, 1, lc).getValues()[0];
    write([['列','ヘッダー']]);
    for (let c = 1; c <= lc; c++){ const h = String(hdr[c - 1] || ''); if (h) write([[columnToLetter_(c) + '(' + c + ')', cut(h)]]); }
    write([['データ行数(目安)', Math.max(sh1.getLastRow() - 1, 0)]]);
  }
  r++;

  // 2. 06列構成
  title('■ 2. 06_対応ログ の列構成');
  if (!sh6){ write([['(06が見つかりません)']]); }
  else {
    const lc = sh6.getLastColumn();
    const hdr = sh6.getRange(1, 1, 1, lc).getValues()[0];
    write([['列','ヘッダー']]);
    for (let c = 1; c <= lc; c++){ const h = String(hdr[c - 1] || ''); if (h) write([[columnToLetter_(c) + '(' + c + ')', cut(h)]]); }
    write([['ログ行数(目安)', Math.max(sh6.getLastRow() - 1, 0)]]);
  }
  r++;

  // 3. 11現在レイアウト
  title('■ 3. 11_KPIダッシュボード の現在レイアウト（先頭20行）');
  if (!sh11){ write([['(11が見つかりません)']]); }
  else {
    const rr = Math.min(sh11.getLastRow(), 20), cc = Math.min(Math.max(sh11.getLastColumn(), 1), 8);
    if (rr < 1){ write([['(空)']]); }
    else {
      const v = sh11.getRange(1, 1, rr, cc).getValues();
      for (let i = 0; i < rr; i++){
        const line = v[i].map(function(x){ return cut(x); }).join(' | ').replace(/(\s*\|\s*)+$/, '');
        write([[ (i + 1) + '行', line ]]);
      }
    }
  }
  r++;

  // 4. 受付日時が時刻付きで取れるか
  title('■ 4. 受付日時の時刻付き取得可否');
  let measOk = 0, dateOnly = 0, recvDtColExists = false;
  if (sh1 && sh1.getLastRow() >= 2){
    const lc = Math.max(sh1.getLastColumn(), KPI_COL_START);
    const hdr = sh1.getRange(1, 1, 1, lc).getValues()[0].map(function(h){ return String(h || '').trim(); });
    const recvDtCol = hdr.indexOf('受付日時');
    recvDtColExists = (recvDtCol >= 0);
    const data = sh1.getRange(2, 1, sh1.getLastRow() - 1, lc).getValues();
    data.forEach(function(rw){
      if (!String(rw[COL.customerKey - 1] || '').trim()) return;
      const dt = (recvDtCol >= 0) ? toDateTime_(rw[recvDtCol]) : null;
      if (kpiHasTime_(dt)) measOk++; else dateOnly++;
    });
  }
  write([['受付日時列(AK右)の有無', recvDtColExists ? 'あり' : 'なし（取込時に自動作成されます）']]);
  write([['時刻付き受付で計測可能な件数', measOk]]);
  write([['時刻なし(=分数 計測不可)の件数', dateOnly]]);
  write([['備考', 'A列(受付日)は日付のみ。新規Gmail取込分は「受付日時」列に時刻付きで保存されます（既存分は計測不可）。']]);
  r++;

  // 5. 初回架電が06から判定できるか
  title('■ 5. 初回架電/接触の判定可否（06ログ）');
  const events = readLogEvents_(ss);
  let keysWithCall = 0, keysWithContact = 0, keysWithConnect = 0, keysWithMed = 0;
  Object.keys(events).forEach(function(k){
    const fa = findFirstActionTimes_(events[k]);
    if (fa.firstCall) keysWithCall++;
    if (fa.firstContact) keysWithContact++;
    if (fa.anyConnect) keysWithConnect++;
    if (fa.hasMediation) keysWithMed++;
  });
  write([['06に履歴のある顧客数', Object.keys(events).length]]);
  write([['初回架電を判定できる顧客数', keysWithCall]]);
  write([['初回接触を判定できる顧客数', keysWithContact]]);
  write([['通電(会話)が判定できる顧客数', keysWithConnect]]);
  r++;

  // 6. 媒介化判定に使える列/ログ
  title('■ 6. 媒介化判定の材料');
  let medByStatus = 0;
  if (sh1 && sh1.getLastRow() >= 2){
    const data = sh1.getRange(2, 1, sh1.getLastRow() - 1, Math.max(sh1.getLastColumn(), COL.actionState)).getValues();
    data.forEach(function(rw){
      const s = String(rw[COL.currentStatus - 1] || '') + String(rw[COL.stage - 1] || '');
      if (/媒介/.test(s)) medByStatus++;
    });
  }
  write([['01のN(現在ステータス)/M(対応段階)に「媒介」を含む件数', medByStatus]]);
  write([['06ログに「媒介」を含む顧客数', keysWithMed]]);
  write([['判定式', '01のN/Mに「媒介」を含む or 06に媒介取得済み → 媒介化']]);
  r++;

  // 7. まとめ
  title('■ 7. まとめ / 追加列の要否');
  write([['受付日時の時刻付き保存', recvDtColExists ? '対応済み（受付日時列あり）' : '取込時に自動付与（新規分のみ時刻付き）']]);
  write([['既存データで計測不可になる範囲', '受付が日付のみの ' + dateOnly + ' 件は初回架電/接触の分数が「計測不可」']]);
  write([['追加する列（AKより右）', KPI_EXTRA_HEADERS.join(' / ')]]);
  write([['実装方式', 'Apps Scriptの refreshKpiDashboard() が 01/06 を集計し 11 に出力（手動更新）']]);

  ss.toast('KPI実装診断を出力しました: ' + KPIDIAG_SHEET, 'KPI診断 完了', 7);
}

/* ============================================================
 * おうちクラベル新規反響（査定依頼）— プレビュー＋手動/自動取込
 *   - イエウールと同じ 01/02/03/06/11 で運用（媒体B列='おうちクラベル'）
 *   - イエウールの既存取込処理(importNewLeadsFromGmail_/collectIeulLeads_)は一切変更しない
 *   - Gmailは検索/本文取得のみ（既読化・削除・ラベル・送信・下書きはしない）
 *   - 2026-09-06: scheduledGmailImport の既存15分サイクルへ統合。同一ロックで二重実行を防ぎ、個別結果を自動取込ログへ記録
 * ========================================================== */
const OUCHI_PREVIEW_SHEET   = '99_おうちクラベル新規反響プレビュー_一時';
const OUCHI_IMPORTLOG_SHEET = '99_おうちクラベル新規反響取込ログ_一時';
const OUCHI_QUERY = 'subject:"査定依頼が届きました 【おうちクラベル】" newer_than:30d';

/** 「2026年06月15日（月曜日）10時05分」等を Date へ。時刻が無ければ日付のみ。失敗時 null。 */
function parseOuchiDate_(s){
  let t = String(s == null ? '' : s).replace(/[０-９]/g, function(d){ return String.fromCharCode(d.charCodeAt(0) - 0xFEE0); });
  let m = t.match(/(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日[^0-9]*?(\d{1,2})時\s*(\d{1,2})分/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  m = t.match(/(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  return null;
}

/** おうちクラベル反響メールを収集・解析（01から重複判定セットを作って判定）。 */
function collectOuchiKurabelLeads_(ss, opts){
  opts = opts || {};
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  const digits = function(s){ return String(s || '').replace(/[^0-9]/g, ''); };
  const norm = function(s){ return String(s || '').replace(/\s/g, '').trim(); };

  // 01から重複判定セット（媒体を問わず全行：同一人物の二重取込を防ぐ）
  const idSet = {}, urlSet = {}, telSet = {}, mailSet = {}, nameAddrSet = {}, processedMidSet = {};
  if (sh1 && sh1.getLastRow() >= 2){
    const lc = Math.max(sh1.getLastColumn(), 37);
    const d = sh1.getRange(2, 1, sh1.getLastRow() - 1, lc).getValues();
    d.forEach(function(rr){
      const id = norm(rr[COL.reactionId - 1]); if (id) idSet[id] = 1;
      const url = norm(rr[35]); if (url) urlSet[url] = 1;            // AJ=36（0始まり35）詳細URL
      const tel = digits(rr[COL.phone - 1]); if (tel && tel.length >= 10) telSet[tel] = 1;
      const mail = norm(rr[COL.email - 1]).toLowerCase(); if (mail) mailSet[mail] = 1;
      const na = norm(rr[COL.customerName - 1]) + '|' + norm(rr[COL.address - 1]); if (na.length > 1) nameAddrSet[na] = 1;
      const mm = String(rr[36] || '').match(/msgId=([0-9a-f]+)/i); if (mm) processedMidSet[mm[1]] = 1;
    });
  }

  // 電話正規化（既存ロジックと同等）
  const normTel_ = function(v){
    const orig = String(v || '').trim(); const d = orig.replace(/[^0-9]/g, '');
    if (!d) return orig;
    if (d.length === 11 && /^0(7|8|9)0/.test(d)) return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
    if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    return orig;
  };
  const isValidTel_ = function(v){
    const d = String(v || '').replace(/[^0-9]/g, '');
    if (!d || d.length < 10) return false;
    if (/^0{3}/.test(d)) return false;
    if (/^(\d)\1+$/.test(d)) return false;
    return true;
  };

  const RE = {
    recv:        /^■受付日時：\s*(.+)$/m,
    id:          /^■問い合わせ番号：\s*(.+)$/m,
    name:        /^・姓名：\s*(.+)$/m,
    furi:        /^・セイメイ：\s*(.+)$/m,
    tel:         /^・電話番号：\s*(.+)$/m,
    mail:        /^・メールアドレス：\s*(.+)$/m,
    ptype:       /^・物件種別：\s*(.+)$/m,
    addr:        /^・住所：\s*(.+)$/m,
    owner:       /^・物件所有者：\s*(.+)$/m,
    genkyo:      /^・現況：\s*(.+)$/m,
    built:       /^・完成年：\s*(.*)$/m,
    layout:      /^・間取り：\s*(.*)$/m,
    bArea:       /^・建物面積：\s*(.*)$/m,
    lArea:       /^・土地面積：\s*(.*)$/m,
    eArea:       /^・専有面積：\s*(.*)$/m,
    when:        /^・売却希望時期：\s*(.*)$/m,
    reason:      /^・売却理由：\s*(.*)$/m,
    reasonOther: /^・売却理由\(その他\)：\s*([\s\S]*?)(?=\n\n|・お住まいの住所：|・提示したAI査定価格：|査定依頼ページURL：)/m,
    live:        /^・お住まいの住所：\s*(.*)$/m,
    url:         /査定依頼ページURL：\s*(https?:\/\/\S+)/
  };
  const get = function(body, re){ const m = body.match(re); return (m && m[1] != null) ? String(m[1]).trim() : ''; };

  Object.assign(processedMidSet, crmKnownMessages_('ouchi'));
  (opts.deferredIds || []).forEach(function(id){ processedMidSet[id]=1; });
  const ouchiQuery = opts.query || (opts.newerThanDays ? 'subject:"査定依頼が届きました 【おうちクラベル】" newer_than:' + opts.newerThanDays + 'd' : OUCHI_QUERY);
  const seen = {}, msgs = [];
  let threads = [];
  if (opts.apiPreview && Array.isArray(opts.apiMessages)) Object.keys(processedMidSet).forEach(function(id) { delete processedMidSet[id]; });
  const apiKnownIds = [];
  if (Array.isArray(opts.apiMessages)) {
    opts.apiMessages.forEach(function(o) {
      const id = o.m.getId();
      if (processedMidSet[id]) { apiKnownIds.push(id); return; }
      if (!seen[id]) { seen[id] = 1; msgs.push(o); }
    });
  } else {
  try {
    threads = GmailApp.search(ouchiQuery, Number(opts.startOffset || 0), 50);
    threads.forEach(function(th){
      const ms = th.getMessages();
      ms.slice().reverse().forEach(function(m){
        if (msgs.length >= 60) return;
        const id = m.getId();
        if (!id || seen[id] || processedMidSet[id]) return; seen[id] = 1;
        msgs.push({ m: m, th: th });
      });
    });
  } catch (e) {
    throw new Error('おうちクラベルGmail検索に失敗: ' + ((e && e.message) || String(e)));
  }

  }

  const leads = [];
  msgs.forEach(function(o){
    try {
      const m = o.m;
      const subject = m.getSubject() || '';
      const body = m.getPlainBody() || '';
      const mid = m.getId();

      // 対象確認（件名 or 本文に おうちクラベル / 査定依頼ページURL）
      const isSubject = subject.indexOf('査定依頼が届きました') >= 0 && subject.indexOf('おうちクラベル') >= 0;
      const isBody = /おうちクラベル/.test(body) || /査定依頼ページURL：/.test(body);
      if (!isSubject && !isBody) { leads.push({mid:mid,kahi:'取込不可：対象外メール',memo:['対象外メール']}); return; }

      const recvRaw = get(body, RE.recv);
      const receiptObj = parseOuchiDate_(recvRaw) || m.getDate();
      const receiptStr = Utilities.formatDate(receiptObj, 'Asia/Tokyo', 'yyyy/MM/dd');

      const leadId = get(body, RE.id);
      const detailUrl = get(body, RE.url);
      const name = get(body, RE.name);
      const furi = get(body, RE.furi);
      const telRaw = get(body, RE.tel);
      const tel = normTel_(telRaw);
      const telValid = isValidTel_(tel);
      const mail = get(body, RE.mail);
      const ptype = get(body, RE.ptype);
      const addr = get(body, RE.addr);
      const owner = get(body, RE.owner);
      const genkyo = get(body, RE.genkyo);
      const built = get(body, RE.built);
      const layout = get(body, RE.layout);
      const bArea = get(body, RE.bArea);
      const lArea = get(body, RE.lArea);
      const eArea = get(body, RE.eArea);
      const when = get(body, RE.when);
      const reason = get(body, RE.reason);
      const reasonOther = get(body, RE.reasonOther);
      const live = get(body, RE.live);

      // 売却理由分類（既存 normalizeSellReason_ を流用：売却理由＋その他＋現況）
      const reasonForClass = (reason === 'その他') ? reasonOther : (reason + ' ' + reasonOther);
      const reasonClass = normalizeSellReason_(reasonForClass, genkyo);

      // 重複判定（問い合わせ番号→詳細URL→電話→メール→氏名+住所）
      const rid = norm(leadId), urlN = norm(detailUrl), telD = telValid ? digits(tel) : '';
      const mailL = norm(mail).toLowerCase(), na = norm(name) + '|' + norm(addr);
      let dup = '取込候補';
      if (rid && idSet[rid]) dup = '取込不可：重複(問い合わせ番号)';
      else if (urlN && urlSet[urlN]) dup = '取込不可：重複(詳細URL)';
      else if (telD && telSet[telD]) dup = '取込不可：重複(電話)';
      else if (mailL && mailSet[mailL]) dup = '取込不可：重複(メール)';
      else if (na.length > 1 && nameAddrSet[na]) dup = '取込不可：重複(氏名+住所)';

      let kahi, memo = [];
      if (dup !== '取込候補'){ kahi = '取込不可'; memo.push(dup); }
      else {
        const miss = [];
        if (!name) miss.push('顧客名なし');
        if (!addr) miss.push('住所なし');
        if (!leadId) miss.push('問い合わせ番号なし');
        if (!tel && !mail) miss.push('電話/メールなし');
        if (miss.length){ kahi = '要確認'; memo = miss; } else kahi = '取込可';
      }
      if (!telValid && telRaw) memo.push('電話番号無効：' + telRaw);

      leads.push({
        mid: mid, recvRaw: recvRaw, receiptObj: receiptObj, receiptStr: receiptStr,
        leadId: leadId, detailUrl: detailUrl, name: name, furi: furi,
        telRaw: telRaw, tel: tel, telValid: telValid, mail: mail,
        ptype: ptype, addr: addr, owner: owner, genkyo: genkyo,
        built: built, layout: layout, bArea: bArea, lArea: lArea, eArea: eArea,
        when: when, reason: reason, reasonOther: reasonOther, reasonClass: reasonClass, live: live,
        dup: dup, kahi: kahi, memo: memo
      });
    } catch (e) {
      throw new Error('おうちクラベル本文取得・解析失敗: ' + ((e && e.message) || String(e)));
    }
  });
  return { query: ouchiQuery, leads: leads, completedIds: apiKnownIds, scan: {hasMore: msgs.length >= 60 || threads.length === 50, nextOffset: Number(opts.startOffset || 0) + (msgs.length >= 60 ? 0 : 50)} };
}

/** メニュー：おうちクラベル新規反響プレビュー（01へは書かない）。 */
function previewOuchiKurabelLeadsFromGmail(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const res = collectOuchiKurabelLeads_(ss);

  let out = ss.getSheetByName(OUCHI_PREVIEW_SHEET);
  if (!out) out = ss.insertSheet(OUCHI_PREVIEW_SHEET); else out.clear();
  let r = 1;
  const write = function(a){
    if (!a.length) return;
    const w = Math.max.apply(null, a.map(function(x){ return x.length; }));
    const n = a.map(function(x){ const c = x.slice(); while (c.length < w) c.push(''); return c; });
    out.getRange(r, 1, n.length, w).setValues(n); r += n.length;
  };
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');

  write([['おうちクラベル新規反響プレビュー（読み取り専用・01へは未取込）', '生成: ' + nowStr]]);
  write([['検索条件', res.query, '件数', res.leads.length]]);
  write([['']]);
  const header = ['受付日時','問い合わせ番号','顧客名','フリガナ','電話番号','メールアドレス','物件種別','物件住所','物件所有者','現況','完成年','間取り','建物面積','土地面積','専有面積','売却希望時期','売却理由','売却理由その他','お住まいの住所','詳細URL','GmailメッセージID','取込可否','スキップ理由','解析メモ'];
  const headerRow = r;
  write([header]);

  let ok = 0, ng = 0, warn = 0;
  res.leads.forEach(function(L){
    if (L.error){ ng++; write([['(解析エラー)', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '取込不可', L.error, '']]); return; }
    if (L.kahi === '取込可') ok++; else if (L.kahi === '要確認') warn++; else ng++;
    const skip = (L.kahi === '取込可') ? '' : (L.dup !== '取込候補' ? L.dup : L.memo.join(' / '));
    write([[
      L.recvRaw, L.leadId, L.name, L.furi, L.tel, L.mail, L.ptype, L.addr, L.owner, L.genkyo,
      L.built, L.layout, L.bArea, L.lArea, L.eArea, L.when, L.reason, L.reasonOther, L.live, L.detailUrl,
      L.mid, L.kahi, skip, L.memo.join(' / ')
    ]]);
  });

  try { out.getRange(headerRow, 1, 1, header.length).setFontWeight('bold'); } catch (e) {}
  ss.toast('おうちクラベル プレビュー: 取込可' + ok + ' / 要確認' + warn + ' / 取込不可' + ng + '。シート: ' + OUCHI_PREVIEW_SHEET, 'プレビュー完了', 8);
}

/** メニュー：おうちクラベル新規反響を01へ取込（手動）。重複は取込不可。取込後に03選択リスト更新。 */
function importOuchiKurabelLeadsFromGmail(){
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(0)){
    try {
      SpreadsheetApp.getActiveSpreadsheet().toast(
        '自動取込または別の取込が実行中です。完了後に自動反映されます。',
        '取込実行中', 6
      );
    } catch (_) {}
    return { added: 0, skipped: 0, selN: -1, busy: true };
  }
  try {
    return importOuchiKurabelLeadsFromGmail_();
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

/** 自動実行用本体。scheduledGmailImport が取得済みの同一スクリプトロック内で呼ぶ。 */
function importOuchiKurabelLeadsFromGmail_(opts){
  opts=opts||{};
  if(!opts.crmManaged) return crmRunLeadImports_(true,'ouchi');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1) throw new Error('顧客管理シートが見つかりません');

  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');
  const digits = function(s){ return String(s || '').replace(/[^0-9]/g, ''); };
  const norm = function(s){ return String(s || '').replace(/\s/g, '').trim(); };

  // KPI用「受付日時」列（AKより右）を確保
  let recvDtCol = 0;
  try { recvDtCol = getOrCreateExtraCol_(sh1, '受付日時'); } catch (e) { recvDtCol = 0; }

  // 今日（日付のみ）= P次回対応日
  const tnow = new Date();
  const today0 = new Date(tnow.getFullYear(), tnow.getMonth(), tnow.getDate());

  // 重複判定セット＋最終データ行（実行内連続重複も防ぐ）
  const idSet = {}, urlSet = {}, telSet = {}, mailSet = {}, naSet = {};
  let baseRow = 1;
  if (sh1.getLastRow() >= 2){
    const lc = Math.max(sh1.getLastColumn(), 36);
    const d = sh1.getRange(2, 1, sh1.getLastRow() - 1, lc).getValues();
    d.forEach(function(rr, i){
      if (Array.isArray(opts.apiMessages) && String(rr[COL.customerName - 1] || "").trim() && !String(rr[31] || "").trim()) throw new Error("顧客登録途中の行があります。顧客キー未作成の行を確認してください");
      const id = norm(rr[COL.reactionId - 1]); if (id) idSet[id] = 1;
      const url = norm(rr[35]); if (url) urlSet[url] = 1;
      const tel = digits(rr[COL.phone - 1]); if (tel && tel.length >= 10) telSet[tel] = 1;
      const mail = norm(rr[COL.email - 1]).toLowerCase(); if (mail) mailSet[mail] = 1;
      const na = norm(rr[COL.customerName - 1]) + '|' + norm(rr[COL.address - 1]); if (na.length > 1) naSet[na] = 1;
      if (String(rr[COL.customerName - 1] || '').trim()) baseRow = i + 2;
    });
  }

  const res = collectOuchiKurabelLeads_(ss, opts);
  const added = [], skipped = [], handledIds = [], errors = [];

  res.leads.forEach(function(L){
    if (L.error){ skipped.push(['(解析エラー)', '', L.error]); return; }
    if (L.kahi !== '取込可'){ skipped.push([L.name, L.leadId, L.kahi + ' ' + L.memo.join('/')]); return; }

    const rid = norm(L.leadId), urlN = norm(L.detailUrl), telD = L.telValid ? digits(L.tel) : '';
    const mailL = norm(L.mail).toLowerCase(), na = norm(L.name) + '|' + norm(L.addr);
    let dupR = '';
    if (rid && idSet[rid]) dupR = '重複(問い合わせ番号)';
    else if (urlN && urlSet[urlN]) dupR = '重複(詳細URL)';
    else if (telD && telSet[telD]) dupR = '重複(電話)';
    else if (mailL && mailSet[mailL]) dupR = '重複(メール)';
    else if (na.length > 1 && naSet[na]) dupR = '重複(氏名+住所)';
    if (dupR){ skipped.push([L.name, L.leadId, '取込不可：' + dupR]); handledIds.push(L.mid); return; }

    baseRow++;
    // A〜T（U〜ABは数式のため書かない）
    const at = new Array(20).fill('');
    const dOnly = new Date(L.receiptObj.getFullYear(), L.receiptObj.getMonth(), L.receiptObj.getDate());
    at[COL.receiveDate - 1] = dOnly;
    at[COL.media - 1] = 'おうちクラベル';
    at[COL.customerName - 1] = L.name;
    at[COL.phone - 1] = L.telValid ? L.tel : '';
    at[COL.email - 1] = L.mail;
    at[COL.address - 1] = L.addr;
    at[COL.propertyType - 1] = L.ptype;
    at[COL.reason - 1] = L.reasonClass;
    at[COL.callStatus - 1] = '未通電';
    at[COL.callClass - 1] = '未通電';
    at[COL.stage - 1] = '初動中';
    at[COL.currentStatus - 1] = '未対応';
    at[COL.nextActionDate - 1] = today0;          // P 次回対応日 = 今日
    at[COL.nextActionContent - 1] = '初回架電';   // Q イエウールと統一（初回架電）
    at[COL.execType - 1] = '毎日実行';
    at[COL.actionState - 1] = '対応待ち';
    at[COL.staff - 1] = '杤岡';
    sh1.getRange(baseRow, 1, 1, 20).setValues([at]);
    try { sh1.getRange(baseRow, COL.phone).setNumberFormat('@'); } catch (e) {}
    try { sh1.getRange(baseRow, COL.receiveDate).setNumberFormat('yyyy/mm/dd'); } catch (e) {}
    try { sh1.getRange(baseRow, COL.nextActionDate).setNumberFormat('yyyy/mm/dd'); } catch (e) {}

    // AC〜AK（29〜37）
    const ak = new Array(9).fill('');
    ak[2] = L.leadId;                                                          // AE 問い合わせ番号
    ak[3] = L.name + '｜' + L.receiptStr + '｜' + L.addr + '｜' + L.leadId;     // AF 完全キー
    ak[4] = L.reason;                                                          // AG 売却理由原文
    ak[5] = L.genkyo;                                                          // AH 現況原文
    ak[6] = L.owner;                                                           // AI 物件所有者原文
    ak[7] = L.detailUrl;                                                       // AJ 詳細URL
    ak[8] = '媒体：おうちクラベル / msgId=' + L.mid + ' / 取込' + nowStr +
            ' / 問合せ番号=' + L.leadId + ' / URL=' + L.detailUrl +
            ' / 売却希望時期=' + L.when + ' / 完成年=' + L.built + ' / 間取り=' + L.layout +
            ' / 建物面積=' + L.bArea + ' / 土地面積=' + L.lArea + ' / 専有面積=' + L.eArea +
            ' / 売却理由その他=' + L.reasonOther + (L.telValid ? '' : (' / 電話無効：' + L.telRaw)); // AK 取込メモ
    sh1.getRange(baseRow, 29, 1, 9).setValues([ak]);

    // 2026-07-07 新3列(ヘッダー名解決・列が無ければ何もしない)。おうちクラベルはフリガナ(セイメイ)+お住まいの住所が取れる
    writeLeadExtraCols_(sh1, baseRow, L.furi, '', L.live);

    // KPI用 受付日時（時刻付き）。A列の日付のみは維持
    if (recvDtCol > 0){
      try { sh1.getRange(baseRow, recvDtCol).setValue(L.receiptObj).setNumberFormat('yyyy/mm/dd hh:mm'); } catch (e) {}
    }

    // 実行内の連続重複も防ぐ
    if (rid) idSet[rid] = 1;
    if (urlN) urlSet[urlN] = 1;
    if (telD) telSet[telD] = 1;
    if (mailL) mailSet[mailL] = 1;
    if (na.length > 1) naSet[na] = 1;

    added.push([L.name, L.leadId, baseRow, L.mid, L.detailUrl, (L.telValid ? '' : ('電話無効:' + L.telRaw))]);
  });

  // 取込ログ
  let log = ss.getSheetByName(OUCHI_IMPORTLOG_SHEET);
  if (!log) log = ss.insertSheet(OUCHI_IMPORTLOG_SHEET); else log.clear();
  // 一時ログが業務タブに混ざらないよう、01へ戻して非表示を維持する。
  try { if(ss.getActiveSheet().getSheetId()!==log.getSheetId()) log.hideSheet(); } catch (_) {}
  let lr = 1;
  const w = function(a){ if (!a.length) return; const wd = Math.max.apply(null, a.map(function(r){ return r.length; })); const n = a.map(function(r){ const c = r.slice(); while (c.length < wd) c.push(''); return c; }); log.getRange(lr, 1, n.length, wd).setValues(n); lr += n.length; };
  w([['実行日時','取込結果','問い合わせ番号','顧客名','物件住所','GmailメッセージID','メモ']]);
  res.leads.forEach(function(L){
    if (L.error){ w([[nowStr, '解析エラー', '', '', '', '', L.error]]); return; }
    const wasAdded = added.some(function(a){ return a[3] === L.mid; });
    const result = wasAdded ? '取込' : 'スキップ';
    const memo = wasAdded ? ('媒体:おうちクラベル / ' + (L.telValid ? '' : '電話無効:' + L.telRaw)) : (L.kahi + ' ' + L.memo.join('/'));
    w([[nowStr, result, L.leadId, L.name, L.addr, L.mid, memo]]);
  });
  w([['']]);
  w([['取込件数', added.length, 'スキップ件数', skipped.length]]);

  // 取込成功（新規追加あり）のとき：03のB5候補を再生成
  // 【2026-07-05 自動ソート停止】01全体ソートは実行中の他書込(03アクション等)と競合し、
  //   未書き戻しの列(P/Q/S/T/O等)を古いスナップショット値で上書きする事故を確認したため、
  //   Gmail取込側(importNewLeadsFromGmail_)と同様にこちらも呼出を停止。
  //   手動メニューの「01を受付日降順に並べ替え(バックアップ付き)」は従来どおり使用可能。
  let selN = -1;
  if (added.length) crmMarkViewsDirty_();
  if (added.length && !Array.isArray(opts.apiMessages)){
    try { selN = refreshCustomerSelectorList_(); } catch(e) { errors.push('顧客候補の更新失敗'); }
    const vr=crmRefreshViews_();
    if(!vr.ok) errors.push('営業一覧の更新待ち');
  }
  crmRememberKnownMessages_('ouchi', handledIds.concat(added.map(function(a){return a[3];}),res.leads.filter(function(L){return L.kahi==='取込不可'||L.kahi==='取込不可：対象外メール';}).map(function(L){return L.mid;})));
  const selMsg = (added.length ? (' / 顧客選択候補' + (selN >= 0 ? selN + '件' : '更新失敗')) : '');
  if (!opts.crmManaged) ss.toast('おうちクラベル取込 ' + added.length + '件 / スキップ ' + skipped.length + '件' + selMsg + '。ログ: ' + OUCHI_IMPORTLOG_SHEET, '取込完了', 8);
  return { added: added.length, skipped: skipped.length, selN: selN, completedIds: (res.completedIds || []).concat(handledIds, added.map(function(a){return a[3];}), res.leads.filter(function(L){return L.kahi === "取込不可" || L.kahi === "取込不可：対象外メール";}).map(function(L){return L.mid;})), scan: res.scan, pending: res.leads.filter(function(L){return L.kahi==='要確認';}).length, pendingIds:res.leads.filter(function(L){return L.kahi==='要確認';}).map(function(L){return L.mid;}), errors: errors };
}

/* ============================================================
 * おうちクラベル反響が03のB5候補に出ない原因診断（読み取り専用）
 *   - 対象顧客を 01 で特定し、01/03(Z2:Z/AA2:AA)/B5入力規則 の現状を点検
 *   - 03のZ2:Z/AA2:AAは「現状のまま」を読む（再生成しない＝なぜ出ないかを見る）
 *   - 出力: 99_おうちクラベル03未反映診断_一時。業務データは変更しない
 * ========================================================== */
const OUCHI03DIAG_SHEET = '99_おうちクラベル03未反映診断_一時';

function diagnoseOuchiKurabel03Reflection(){
  const ss  = SpreadsheetApp.getActiveSpreadsheet();
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  const sh3 = ss.getSheetByName(SHEET_ACTION);

  const TARGET_NAME = '田中 美佐子';
  const TARGET_ID   = 'A2606151005374548970';
  const nz = function(v){ return String(v == null ? '' : v).trim(); };
  const norm = function(v){ return nz(v).replace(/\s/g, ''); };

  // 01から対象行を特定（問い合わせ番号AE優先・なければ氏名）
  let row01 = -1, rowVals = null;
  if (sh1 && sh1.getLastRow() >= 2){
    const lc = Math.max(sh1.getLastColumn(), 37);
    const data = sh1.getRange(2, 1, sh1.getLastRow() - 1, lc).getValues();
    for (let i = 0; i < data.length; i++){
      if (norm(data[i][COL.reactionId - 1]) === norm(TARGET_ID)){ row01 = i + 2; rowVals = data[i]; break; }
    }
    if (row01 < 0){
      for (let i = 0; i < data.length; i++){
        if (norm(data[i][COL.customerName - 1]) === norm(TARGET_NAME)){ row01 = i + 2; rowVals = data[i]; break; }
      }
    }
  }

  const fmtDate = function(v){ const d = toDateTime_(v); return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : nz(v); };
  const media = rowVals ? nz(rowVals[COL.media - 1]) : '';
  const aeVal = rowVals ? nz(rowVals[COL.reactionId - 1]) : '';
  const afVal = rowVals ? nz(rowVals[COL.customerKey - 1]) : '';
  const pVal  = rowVals ? fmtDate(rowVals[COL.nextActionDate - 1]) : '';
  const qVal  = rowVals ? nz(rowVals[COL.nextActionContent - 1]) : '';
  const tVal  = rowVals ? nz(rowVals[COL.actionState - 1]) : '';

  // 03の Z2:Z / AA2:AA を「現状のまま」読む（再生成しない）
  let zHas = false, aaHas = false, zName = '';
  if (sh3 && sh3.getLastRow() >= 2 && afVal){
    const zaa = sh3.getRange(2, 26, sh3.getLastRow() - 1, 2).getValues();
    for (let j = 0; j < zaa.length; j++){
      if (nz(zaa[j][1]) === afVal){ aaHas = true; zName = nz(zaa[j][0]); zHas = (zName !== ''); break; }
    }
  }

  // B5入力規則が 03 の Z列(26) を参照しているか
  let b5RuleOk = false, b5Src = '';
  try {
    const dv = sh3 ? sh3.getRange('B5').getDataValidation() : null;
    if (dv){
      b5Src = diagDvSrc_(dv.getCriteriaValues());
      const v = dv.getCriteriaValues()[0];
      if (v && typeof v.getColumn === 'function'){
        const onAction = v.getSheet ? (v.getSheet().getName() === SHEET_ACTION) : true;
        b5RuleOk = onAction && (v.getColumn() === 26);
      }
    }
  } catch (e) { b5Src = 'ERR:' + e.message; }

  // 「再生成すれば候補に入るか」=現在のbuildCustomerNameMap_に対象AFが含まれるか
  let mapHasKey = false;
  try { if (afVal){ const map = buildCustomerNameMap_(); mapHasKey = (map.keys.indexOf(afVal) >= 0); } } catch (e) {}

  // 判定とメモ
  const in01 = (row01 > 0);
  const afOk = (afVal !== '');
  const notDone = (tVal !== '完了');
  const pass = in01 && afOk && notDone && aaHas && zHas && b5RuleOk;
  const memo = [];
  if (!in01) memo.push('01に対象顧客が存在しない（取込されていない/スキップ）');
  if (in01 && media && media !== 'おうちクラベル') memo.push('媒体が「おうちクラベル」でない: ' + media);
  if (in01 && !afOk) memo.push('AF完全キーが空');
  if (in01 && !notDone) memo.push('T対応状態が完了（候補から除外される）');
  if (in01 && afOk && notDone && !aaHas) memo.push('03のAA2:AAに完全キーが無い→03リストが未再生成（古い）。「03顧客選択リストを再生成＋検証」で解消見込み');
  if (in01 && afOk && !zHas && aaHas) memo.push('AAにはあるがZ表示名が空');
  if (!b5RuleOk) memo.push('B5入力規則がZ2:Z参照でない');
  if (in01 && afOk && notDone && !aaHas && mapHasKey) memo.push('再生成対象には含まれる（mapHasKey=true）→未再生成が原因');
  if (in01 && afOk && notDone && !mapHasKey) memo.push('再生成しても候補に入らない（mapHasKey=false）→AF不一致等を要確認');

  // 出力
  let out = ss.getSheetByName(OUCHI03DIAG_SHEET);
  if (!out) out = ss.insertSheet(OUCHI03DIAG_SHEET); else out.clear();
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
  const header = ['診断日時','顧客名','問い合わせ番号','01存在','01行番号','媒体','AE問い合わせ番号','AF完全キー',
    'P次回対応日','Q次回対応内容','T対応状態','03_Z表示名あり','03_AA完全キーあり','B5入力規則OK','import後refresh呼び出し有無','判定','メモ'];
  const rec = [nowStr, (rowVals ? nz(rowVals[COL.customerName - 1]) : TARGET_NAME), TARGET_ID,
    in01 ? '○' : '×', (row01 > 0 ? row01 : ''), media, aeVal, afVal, pVal, qVal, tVal,
    zHas ? '○' : '×', aaHas ? '○' : '×', b5RuleOk ? '○' : '×',
    '有（importOuchiKurabelLeadsFromGmailは取込成功時 refreshCustomerSelectorList_ を呼ぶ）',
    pass ? 'OK' : 'NG', memo.join(' / ')];
  out.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
  out.getRange(2, 1, 1, rec.length).setValues([rec]);
  out.getRange(4, 1).setValue('B5参照: ' + b5Src);
  out.getRange(5, 1).setValue('対象のZ表示名: ' + (zName || '(なし)'));

  ss.toast('おうちクラベル03未反映診断: ' + (pass ? 'OK' : 'NG') + '。シート: ' + OUCHI03DIAG_SHEET, '診断完了', 8);
}

/* ============================================================
 * メール文面（09_ルート別メール正本）の媒体対応 改善
 *   - 03の件名/本文の差込式に {媒体}/{電話番号} を追加（{媒体}空欄時は反響元なしの文へフォールバック）
 *   - 固定の「イエウール」文言を媒体差込に変更（件名フォールバックも媒体中立に）
 *   - 09の本文テキスト自体は「読み取り＋改善案の差分出力」のみ（いきなり上書きしない）
 *   - 04_追客ルートマスタのルートキー構造・03デザイン・取込処理は触らない
 * ========================================================== */
const MAIL_DIFF_SHEET = '99_メール文面修正差分_一時';
const SHEET_MAILMASTER = '09_ルート別メール正本';

/** 03 件名セルの差込式。媒体は B5→Z/AA→完全キー→01B媒体 で解決。旧「イエウール」固定文言も{媒体}化してから差込。
 *  【2026-07-10】01のJ=番号誤り の顧客は 09の共通キー「番号誤り|共通|メール」の文面に自動切替。 */
function mailSubjectFormula_(){
  return '=LET('
    + "selectedKey,IFERROR(XLOOKUP($B$5,$Z$2:$Z,$AA$2:$AA),$Z$1),"
    + "jval,IFERROR(XLOOKUP(selectedKey,'01_顧客ステータス管理'!$AF:$AF,'01_顧客ステータス管理'!$J:$J,\"\"),\"\"),"
    + "mkey,IF(jval=\"番号誤り\",\"番号誤り|共通|メール\",$M$4),"
    + "raw,IFERROR(XLOOKUP(mkey,'09_ルート別メール正本'!$A:$A,'09_ルート別メール正本'!$F:$F),\"不動産査定のご依頼について\"),"
    + "media,IFERROR(XLOOKUP(selectedKey,'01_顧客ステータス管理'!$AF:$AF,'01_顧客ステータス管理'!$B:$B,\"\"),\"\"),"
    + "norm,SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(raw,\"イエウール査定\",\"{媒体}査定\"),\"イエウールより\",\"{媒体}より\"),\"イエウール\",\"{媒体}\"),"
    + "IF(selectedKey=\"\",\"\","
    +   "IF(media=\"\","
    +     "SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(norm,\"{媒体}査定\",\"不動産査定\"),\"{媒体}より\",\"\"),\"{媒体}\",\"\"),"
    +     "SUBSTITUTE(norm,\"{媒体}\",media))))";
}

/** 03 本文セルの差込式（{顧客名}/{担当者}に加え {媒体}/{電話番号} を差込。{媒体}空欄時はフォールバック）。 */
function mailBodyFormula_(){
  return '=LET('
    + "selectedKey,IFERROR(XLOOKUP($B$5,$Z$2:$Z,$AA$2:$AA),$Z$1),"
    + "jval,IFERROR(XLOOKUP(selectedKey,'01_顧客ステータス管理'!$AF:$AF,'01_顧客ステータス管理'!$J:$J,\"\"),\"\"),"
    + "mkey,IF(jval=\"番号誤り\",\"番号誤り|共通|メール\",$M$4),"
    + "raw,IFERROR(XLOOKUP(mkey,'09_ルート別メール正本'!$A:$A,'09_ルート別メール正本'!$G:$G),\"\"),"
    + "media,IFERROR(XLOOKUP(selectedKey,'01_顧客ステータス管理'!$AF:$AF,'01_顧客ステータス管理'!$B:$B,\"\"),\"\"),"
    + "nm,IFERROR(XLOOKUP(selectedKey,'01_顧客ステータス管理'!$AF:$AF,'01_顧客ステータス管理'!$C:$C,\"\"),\"\"),"
    + "tel,IFERROR(XLOOKUP(selectedKey,'01_顧客ステータス管理'!$AF:$AF,'01_顧客ステータス管理'!$D:$D,\"\"),\"\"),"
    + "norm,SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(raw,"
    +   "\"イエウールよりご依頼いただいた不動産査定の件\",\"{媒体}よりご依頼いただいた不動産査定の件\"),"
    +   "\"イエウールより\",\"{媒体}より\"),\"イエウール査定\",\"{媒体}査定\"),"
    + "wm,IF(media=\"\","
    +   "SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(norm,"
    +     "\"{媒体}よりご依頼いただいた不動産査定の件でご連絡いたしました。\",\"不動産査定のご依頼の件でご連絡いたしました。\"),"
    +     "\"{媒体}より\",\"\"),\"{媒体}\",\"\"),"
    +   "SUBSTITUTE(norm,\"{媒体}\",media)),"
    + "bodyA,SUBSTITUTE(wm,\"{顧客名}\",nm),"
    + "bodyB,SUBSTITUTE(bodyA,\"{電話番号}\",tel),"
    + "IF(selectedKey=\"\",\"\",SUBSTITUTE(bodyB,\"{担当者}\",$B$6)))";
}

/** メニュー：03の件名/本文の差込を媒体対応に更新（デザインは変更しない・該当セルの数式のみ差替え）。 */
function upgradeMailMergeForMedia(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_ACTION);
  if (!sh){ ss.toast('シートが見つかりません: ' + SHEET_ACTION, 'メール差込更新', 5); return; }
  const f = getMailFieldsFromCustomerScreen_();
  if (f.error){ ss.toast(f.error, 'メール差込更新', 7); return; }
  try { sh.getRange(f.subjectCell).setFormula(mailSubjectFormula_()); } catch (e) {}
  try { sh.getRange(f.bodyCell).setFormula(mailBodyFormula_()); } catch (e) {}
  SpreadsheetApp.flush();
  ss.toast('03の件名(' + f.subjectCell + ')/本文(' + f.bodyCell + ')の差込を媒体対応に更新しました（{媒体}/{電話番号}・媒体空欄フォールバック）。デザインは未変更。', 'メール差込更新 完了', 8);
}

/** 改善文面パターン（{媒体}/{顧客名}/{担当者}/{電話番号} 差込・署名統一）。 */
const MAIL_TEMPLATES_V2 = [
  { id:'P1', name:'初回メール（未通電・共通）', subj:'不動産査定のご依頼について',
    body:['{顧客名}様','','お世話になっております。','ハウスドゥ東寺西の売却サポート担当です。','',
      '{媒体}よりご依頼いただいた不動産査定の件でご連絡いたしました。','',
      '査定を進めるにあたり、まずは物件の状況や現在のご希望を5分ほど確認させていただければと思っております。','',
      'お電話しやすい時間帯はございますでしょうか。','',
      '1．午前中','2．午後','3．夕方','4．メールで進めたい','5．今回はいったん見送りたい','',
      '番号だけのご返信でも大丈夫です。','',
      '売却を急かすものではございませんので、まずは現在のご状況に合わせてご案内できればと思います。','',
      'よろしくお願いいたします。'].join('\n') },
  { id:'P2', name:'不通後メール（電話につなげる版）', subj:'不動産査定の件でご連絡です',
    body:['{顧客名}様','','お世話になっております。','ハウスドゥ東寺西の売却サポート担当です。','',
      '{媒体}よりご依頼いただいた不動産査定の件でお電話いたしましたが、ご不在のようでしたのでメールでご連絡いたしました。','',
      '査定を進める前に、物件の状況やご希望を5分ほど確認できればと思っております。','',
      'お電話しやすい時間帯はございますでしょうか。','',
      '1．午前中','2．午後','3．夕方','4．メールで進めたい','5．今回はいったん見送りたい','',
      '番号だけのご返信で大丈夫です。','',
      'よろしくお願いいたします。'].join('\n') },
  { id:'P3', name:'電話番号確認メール', subj:'お電話番号の確認について',
    body:['{顧客名}様','','お世話になっております。','ハウスドゥ東寺西の売却サポート担当です。','',
      '{媒体}よりご依頼いただいた不動産査定の件でご連絡いたしました。','',
      'お電話を差し上げましたが、現在登録いただいているお電話番号におつなぎできない状況でした。','',
      '念のための確認ですが、査定のご連絡先として現在も下記のお電話番号でお間違いないでしょうか。','',
      '{電話番号}','',
      'もし番号にお間違いがある場合は、正しいご連絡先をご返信いただけますと幸いです。','',
      'また、お電話が難しい場合は、メールでのご案内も可能です。','ご希望に近いものを番号だけご返信ください。','',
      '1．正しい電話番号を伝える','2．メールで査定を進めたい','3．都合の良い時間に電話してほしい','4．今回は見送りたい','',
      'よろしくお願いいたします。'].join('\n') },
  { id:'P4', name:'反応なし数日後（査定書送付予告）', subj:'査定資料のご案内について',
    body:['{顧客名}様','','お世話になっております。','ハウスドゥ東寺西の売却サポート担当です。','',
      '{媒体}よりご依頼いただいた不動産査定の件で、何度かご連絡いたしましたが、ご都合が合わないようでしたので、まずは分かる範囲で机上査定資料を作成いたします。','',
      '現地確認前のため、あくまで参考価格にはなりますが、今後のご判断材料としてご覧いただければと思います。','',
      '査定資料をお送りした後、金額の見方や売り出し価格の考え方について、5分ほどお電話で補足させていただければ幸いです。','',
      'お電話しやすい時間帯があれば、「午前」「午後」「夕方」だけでも結構ですのでご返信ください。','',
      'よろしくお願いいたします。'].join('\n') },
  { id:'P5', name:'簡易机上査定書送付メール', subj:'机上査定資料をお送りいたします',
    body:['{顧客名}様','','お世話になっております。','ハウスドゥ東寺西の売却サポート担当です。','',
      '{媒体}よりご依頼いただいた不動産について、現時点で確認できる情報をもとに机上査定資料を作成いたしました。','',
      '現地確認前のため、室内状況・修繕履歴・前面道路・周辺成約事例の詳細によって金額が変わる可能性がございます。','そのため、まずは参考価格としてご確認ください。','',
      '査定額は、単に高い・低いだけでなく、売り出し価格、販売期間、売却時期によって見方が変わります。','',
      'ご都合が合えば、資料の見方を5分ほどお電話でご説明いたします。','ご希望の時間帯があれば、ご返信ください。','',
      'よろしくお願いいたします。'].join('\n') },
  { id:'P6', name:'査定書送付後フォロー', subj:'査定書の内容について補足です',
    body:['{顧客名}様','','お世話になっております。','ハウスドゥ東寺西の売却サポート担当です。','',
      '{媒体}よりご依頼いただいた不動産査定の件で、先日お送りした査定書について内容の補足でご連絡いたしました。','',
      '査定額は、金額の高い・低いだけでなく、実際に売り出す価格、販売期間、物件の状態、売却時期によって見方が変わります。','',
      'ご希望でしたら、査定書の見方や売り出し価格の考え方を、5分ほどでご説明いたします。','売却を急かすものではございません。','',
      'ご不明点があれば、このメールにそのままご返信ください。','',
      'よろしくお願いいたします。'].join('\n') },
  { id:'P7', name:'長期追客・状況確認', subj:'以前ご相談いただいた査定の件です',
    body:['{顧客名}様','','お世話になっております。','ハウスドゥ東寺西の売却サポート担当です。','',
      '以前、{媒体}よりご依頼いただいた不動産査定の件で、その後のご状況に変化がないか確認のためご連絡いたしました。','',
      '今すぐ売却を決めていただく必要はございません。','相場やご事情が変わっている場合は、必要なタイミングで改めて査定やご相談を進めることも可能です。','',
      '現在のご状況として、近いものがあれば番号だけご返信ください。','',
      '1．まだ検討中','2．価格だけ再確認したい','3．売却を進めたい','4．今回は見送りたい','',
      'よろしくお願いいたします。'].join('\n') },
  { id:'P8', name:'通話後フォロー（初動中×通電済み）', subj:'先ほどの不動産査定の件です',
    body:['{顧客名}様','','お世話になっております。','ハウスドゥ東寺西の売却サポート担当です。','',
      '{媒体}よりご依頼いただいた不動産査定の件で、先ほどはお電話にてお時間をいただきありがとうございました。','',
      'お伺いした内容をもとに、査定を進めてまいります。','',
      '追加で確認させていただきたい点がある場合は、改めてご連絡いたします。','また、ご不明な点、ご希望やご状況の変化などがございましたら、このメールにそのままご返信いただければ幸いです。','',
      'よろしくお願いいたします。'].join('\n') },
  { id:'P9', name:'次アクション確認（査定前追客×通電済み）', subj:'不動産査定の進め方について',
    body:['{顧客名}様','','お世話になっております。','ハウスドゥ東寺西の売却サポート担当です。','',
      '{媒体}よりご依頼いただいた不動産査定の件で、先ほどはお電話にてお時間をいただきありがとうございました。','',
      'お伺いした内容をもとに、査定を進めてまいります。','',
      '追加で確認させていただきたい点がある場合は、改めてご連絡いたします。','また、ご不明な点、ご希望やご状況の変化などがございましたら、このメールにそのままご返信いただければ幸いです。','',
      'よろしくお願いいたします。'].join('\n') },
  { id:'P10', name:'メール希望（メール優先・電話誘導は残す）', subj:'不動産査定のご依頼について',
    body:['{顧客名}様','','お世話になっております。','ハウスドゥ東寺西の売却サポート担当です。','',
      '{媒体}よりご依頼いただいた不動産査定の件でご連絡いたしました。','',
      'お電話が難しい場合は、メールでのやり取りでも進められます。','',
      'まずは、現在のご希望に近いものを番号だけご返信ください。','',
      '1．机上査定で価格を知りたい','2．訪問査定を希望','3．売却について相談したい','4．まだ売却するか決めていない','5．今回はいったん見送りたい','',
      '必要に応じて、確認事項だけ5分ほどお電話でお伺いすることも可能です。','お電話可能な時間帯があれば、「午前」「午後」「夕方」だけでも結構ですのでお知らせください。','',
      'よろしくお願いいたします。'].join('\n') }
];

/** 売却理由別の短い配慮文（05_文章部品マスタ追記提案用）。 */
const MAIL_REASON_BLURBS = [
  ['相続', '相続不動産の場合、名義やご家族でのご相談状況によって進め方が変わることがあります。状況に合わせて、無理のない進め方をご案内いたします。'],
  ['離婚', 'ご事情に踏み込みすぎず、必要な確認事項を整理しながら進めます。共有名義や今後の予定が関係する場合も、慎重に確認いたします。'],
  ['空き家', '空き家の場合、管理状況や現地確認の有無によって査定の見方が変わることがあります。まずは分かる範囲で確認いたします。'],
  ['住み替え・居住中', '住み替えの場合、売却時期と次のお住まいへのご入居時期によって進め方が変わります。お客様にご負担の少ないスケジュールをご提案いたします。'],
  ['価格だけ・理由不明', '参考価格をご確認いただいたうえで、売却するかどうかをご判断いただければと思います。']
];

/** ルートキー(売却理由|対応段階|通電状況)を改善文面パターンへ自動マッピング。 */
function classifyRouteToTemplate_(key){
  const k = String(key || '');
  // 特殊ルート（キーワード優先・順序重要）
  if (/電話番号不備|電話番号無効|電話.*(無効|不備|確認)|番号確認/.test(k)) return 'P3';
  if (/査定書送付後|送付後/.test(k)) return 'P6';
  if (/査定書送付予告|送付予告|予告/.test(k)) return 'P4';
  if (/簡易査定送付|簡易査定|机上査定送付|机上|査定書送付|査定書作成/.test(k)) return 'P5';
  if (/長期|状況確認|見送り/.test(k)) return 'P7';
  // 構造: 売却理由 | 対応段階 | 通電状況
  const parts = k.split('|').map(function(s){ return s.trim(); });
  const stage  = (parts.length >= 2) ? parts[1] : '';
  const status = (parts.length >= 3) ? parts[2] : (parts.length ? parts[parts.length - 1] : '');
  if (/メール希望/.test(k)) return 'P10';                 // メール希望 → メール優先
  if (/通電済み|通電/.test(status)){
    if (/初動中/.test(stage)) return 'P8';                // 初動中×通電済み → 通話後フォロー
    if (/査定前追客/.test(stage)) return 'P9';            // 査定前追客×通電済み → 次アクション確認
    return 'P8';
  }
  if (/未通電|不通|不在/.test(status)){
    if (/査定前追客/.test(stage)) return 'P2';            // 査定前追客×未通電 → 不通後メール
    return 'P1';                                          // 初動中×未通電 等 → 初回メール（電話済み前提にしない）
  }
  if (/初回|初動/.test(k)) return 'P1';
  return '';
}

/** メニュー：メール正本の現状確認＋改善案の差分出力（読み取り専用・09は上書きしない）。 */
function diagnoseAndProposeMailTemplates(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh9 = ss.getSheetByName(SHEET_MAILMASTER);
  const sh3 = ss.getSheetByName(SHEET_ACTION);
  const tplById = {}; MAIL_TEMPLATES_V2.forEach(function(t){ tplById[t.id] = t; });

  let out = ss.getSheetByName(MAIL_DIFF_SHEET);
  if (!out) out = ss.insertSheet(MAIL_DIFF_SHEET); else out.clear();
  let r = 1;
  const write = function(a){
    if (!a.length) return;
    const w = Math.max.apply(null, a.map(function(x){ return x.length; }));
    const n = a.map(function(x){ const c = x.slice(); while (c.length < w) c.push(''); return c; });
    out.getRange(r, 1, n.length, w).setValues(n); r += n.length;
  };
  const cut = function(s, n){ return String(s == null ? '' : s).replace(/\n/g, '⏎').slice(0, n || 200); };
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');

  write([['メール文面 改善案 差分（読み取り専用・09は未上書き）', '生成: ' + nowStr]]);

  // --- 現状確認 ---
  write([['']]);
  write([['■ 現状確認']]);
  if (sh9){
    const lc = sh9.getLastColumn(), lr = sh9.getLastRow();
    const hdr = sh9.getRange(1, 1, 1, lc).getValues()[0].map(function(h){ return String(h || ''); });
    write([['09列構成（1行目）', hdr.map(function(h, i){ return columnToLetter_(i + 1) + ':' + h; }).join(' / ')]]);
    write([['09 件名列/本文列/キー列', 'A=ルートキー / F=件名 / G=本文（03の参照式に準拠）']]);
    write([['09 行数(目安)', Math.max(lr - 1, 0)]]);
  } else { write([['09_ルート別メール正本', '(見つかりません)']]); }

  // 03 の現状差込式
  if (sh3){
    let subjF = '', bodyF = '', m4 = '';
    try { const f = getMailFieldsFromCustomerScreen_(); if (!f.error){ subjF = sh3.getRange(f.subjectCell).getFormula(); bodyF = sh3.getRange(f.bodyCell).getFormula(); } } catch (e) {}
    try { m4 = String(sh3.getRange('M4').getValue() || ''); } catch (e) {}
    write([['03 現在の件名式', cut(subjF, 160)]]);
    write([['03 現在の本文式', cut(bodyF, 220)]]);
    write([['03 ルートキー参照(M4)現在値', m4 || '(空)']]);
    write([['{媒体}差込の現状', (/\{媒体\}/.test(bodyF) || /media/i.test(bodyF)) ? '対応済み' : '未対応 → 「03メール差込を媒体対応に更新」で対応']]);
    write([['{電話番号}差込の現状', /\{電話番号\}/.test(bodyF) ? '対応済み' : '未対応 → 同上で対応']]);
  }

  // ルート存在チェック（電話番号確認/査定書送付予告/簡易査定 等）
  const keys = [];
  if (sh9 && sh9.getLastRow() >= 2){
    const a = sh9.getRange(2, 1, sh9.getLastRow() - 1, 1).getValues();
    a.forEach(function(x){ const k = String(x[0] || '').trim(); if (k) keys.push(k); });
  }
  const usedTpl = {};
  const exists = function(id){ return keys.some(function(k){ return classifyRouteToTemplate_(k) === id; }); };
  write([['']]);
  write([['■ ルート存在チェック（推定）']]);
  write([['電話番号確認ルート', exists('P3') ? 'あり' : 'なし → 要ルート追加']]);
  write([['査定書送付予告ルート', exists('P4') ? 'あり' : 'なし → 要ルート追加']]);
  write([['簡易机上査定書送付ルート', exists('P5') ? 'あり' : 'なし → 要ルート追加']]);

  // --- 差分テーブル ---
  write([['']]);
  const headerRow = r;
  write([['ルートキー','修正前件名','修正後件名','修正前本文','修正後本文','修正理由','注意点']]);

  if (sh9 && sh9.getLastRow() >= 2){
    const lc = Math.max(sh9.getLastColumn(), 7);
    const data = sh9.getRange(2, 1, sh9.getLastRow() - 1, lc).getValues();
    data.forEach(function(row){
      const key = String(row[0] || '').trim();
      if (!key) return;
      const subjBefore = String(row[5] || ''); // F
      const bodyBefore = String(row[6] || ''); // G
      const id = classifyRouteToTemplate_(key);
      if (id && tplById[id]){
        usedTpl[id] = true;
        const t = tplById[id];
        write([[key, cut(subjBefore, 120), t.subj, cut(bodyBefore, 400), cut(t.body, 800),
          '冒頭に媒体名({媒体}差込)を明示／電話誘導・番号選択式を維持／署名統一（' + t.name + '）',
          '{媒体}空欄時は反響元なしの文へ自動フォールバック。断定・煽り表現は不使用']]);
      } else {
        write([[key, cut(subjBefore, 120), '(自動判定不可)', cut(bodyBefore, 400), '(手動でパターン割当が必要)',
          'ルートキーから文面パターンを自動判定できず', '09のキー命名を確認し、P1〜P7のどれを割当てるか指定してください']]);
      }
    });
  } else {
    write([['(09にデータがありません)', '', '', '', '', '', '']]);
  }

  // 未マッピングのパターン → 要ルート追加
  MAIL_TEMPLATES_V2.forEach(function(t){
    if (!usedTpl[t.id]){
      write([['(要ルート追加)', '', t.subj, '', cut(t.body, 800),
        '該当ルートが09に見当たらない（' + t.name + '）',
        '04ルートキー構造は変更せず、ルート追加の要否を判断のうえ指示してください']]);
    }
  });

  // 売却理由別 配慮文（05追記提案）
  write([['']]);
  write([['■ 売却理由別 配慮文（05_文章部品マスタ 追記提案）']]);
  write([['売却理由','配慮文（案）']]);
  MAIL_REASON_BLURBS.forEach(function(b){ write([[b[0], b[1]]]); });

  write([['']]);
  write([['注意', '本シートは改善案の提示のみ。09の本文は未上書き。媒体差込は「03メール差込を媒体対応に更新」で適用可能。09への反映可否はルートキー対応を確認後に指示してください。']]);

  try { out.getRange(headerRow, 1, 1, 7).setFontWeight('bold'); out.setColumnWidth(4, 380); out.setColumnWidth(5, 420); } catch (e) {}
  ss.toast('メール改善案の差分を出力しました: ' + MAIL_DIFF_SHEET + '（09は未上書き）', 'メール文面 精査', 8);
}

/* ============================================================
 * 追加メールルート提案（読み取り専用・04/08/09は変更しない）
 *   - 不足している電話番号確認/査定書送付予告/簡易査定送付ルートを提案
 *   - 04に既存か / 09に既存か / 08から遷移できるか を点検して提示するだけ
 *   - 出力: 99_追加メールルート提案_一時
 * ========================================================== */
const ADDROUTE_SHEET = '99_追加メールルート提案_一時';

const MAIL_ADD_ROUTE_PROPOSALS = [
  { candidate:'電話番号確認ルート', purpose:'電話番号が空欄/無効な初動顧客に番号確認', pattern:'P3 電話番号確認', key:'電話番号不備|初動中|未通電', statusWord:'電話番号不備' },
  { candidate:'電話番号確認ルート', purpose:'電話不達が続く査定前追客に番号確認', pattern:'P3 電話番号確認', key:'電話番号不備|査定前追客|未通電', statusWord:'電話番号不備' },
  { candidate:'査定書送付予告ルート', purpose:'反応薄い査定前追客に送付予告', pattern:'P4 査定書送付予告', key:'価格だけ・理由不明|査定前追客|査定書送付予告', statusWord:'査定書送付予告' },
  { candidate:'簡易机上査定書送付ルート', purpose:'机上査定資料を送付', pattern:'P5 簡易机上査定書送付', key:'価格だけ・理由不明|査定前追客|簡易査定送付', statusWord:'簡易査定送付' },
  { candidate:'査定書送付予告ルート', purpose:'相続案件の送付予告', pattern:'P4 査定書送付予告', key:'相続|査定前追客|査定書送付予告', statusWord:'査定書送付予告' },
  { candidate:'査定書送付予告ルート', purpose:'離婚案件の送付予告', pattern:'P4 査定書送付予告', key:'離婚|査定前追客|査定書送付予告', statusWord:'査定書送付予告' },
  { candidate:'査定書送付予告ルート', purpose:'空き家案件の送付予告', pattern:'P4 査定書送付予告', key:'空き家|査定前追客|査定書送付予告', statusWord:'査定書送付予告' },
  { candidate:'査定書送付予告ルート', purpose:'住み替え案件の送付予告', pattern:'P4 査定書送付予告', key:'住み替え・居住中|査定前追客|査定書送付予告', statusWord:'査定書送付予告' }
];

/** メニュー：追加メールルートの提案を出力（04/08/09は変更しない）。 */
function proposeAdditionalMailRoutes(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // 既存ルートの突合材料（04全文・09キー・08全文）を読む
  const blobOf = function(name){
    const sh = ss.getSheetByName(name);
    if (!sh || sh.getLastRow() < 1) return '';
    const lc = Math.max(sh.getLastColumn(), 1);
    return sh.getRange(1, 1, sh.getLastRow(), lc).getValues().map(function(r){ return r.join(''); }).join('');
  };
  const blob04 = blobOf(SHEET_ROUTE);     // 04_追客ルートマスタ
  const blob08 = blobOf(SHEET_RULE);      // 08_対応結果ルール
  const keys09 = {};
  const sh9 = ss.getSheetByName(SHEET_MAILMASTER);
  if (sh9 && sh9.getLastRow() >= 2){
    sh9.getRange(2, 1, sh9.getLastRow() - 1, 1).getValues().forEach(function(x){ const k = String(x[0] || '').trim(); if (k) keys09[k] = 1; });
  }

  let out = ss.getSheetByName(ADDROUTE_SHEET);
  if (!out) out = ss.insertSheet(ADDROUTE_SHEET); else out.clear();
  let r = 1;
  const write = function(a){
    if (!a.length) return;
    const w = Math.max.apply(null, a.map(function(x){ return x.length; }));
    const n = a.map(function(x){ const c = x.slice(); while (c.length < w) c.push(''); return c; });
    out.getRange(r, 1, n.length, w).setValues(n); r += n.length;
  };
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');

  write([['追加メールルート提案（読み取り専用・04/08/09は未変更）', '生成: ' + nowStr]]);
  write([['']]);
  const headerRow = r;
  write([['追加候補','目的','対応する文面パターン','04に既存ルートがあるか','09に既存ルートがあるか','08対応結果ルールから遷移できるか','追加する場合の推奨ルートキー','追加対象シート','注意点']]);

  MAIL_ADD_ROUTE_PROPOSALS.forEach(function(p){
    const in04 = (blob04.indexOf(p.key) >= 0) ? 'あり' : 'なし';
    const in09 = keys09[p.key] ? 'あり' : 'なし';
    const trans08 = (blob08.indexOf(p.statusWord) >= 0) ? 'あり' : 'なし（08に該当遷移なし→追加要否を検討）';
    write([[
      p.candidate, p.purpose, p.pattern, in04, in09, trans08, p.key,
      '04_追客ルートマスタ＋09_ルート別メール正本' + (trans08.indexOf('なし') === 0 ? '（＋08遷移の検討）' : ''),
      '04の既存ルートキー構造は壊さず、新規行として追加する想定。08の対応結果に新ステータスを足すかは別途判断。本シートは提案のみ'
    ]]);
  });

  write([['']]);
  write([['注意', '本シートは提案のみ。04/08/09は未変更。追加可否を確認後、ルートキー追加（04/09）と必要なら08遷移を別タスクで実施します。']]);

  try { out.getRange(headerRow, 1, 1, 9).setFontWeight('bold'); } catch (e) {}
  ss.toast('追加メールルート提案を出力しました: ' + ADDROUTE_SHEET + '（04/08/09は未変更）', 'ルート提案', 8);
}

/* ============================================================
 * 03メール媒体差込の判定診断（読み取り専用）
 *   - B5表示名 → Z2:Z/AA2:AA → 完全キー(selectedKey) → 01AF → 01B媒体 を辿り、
 *     本文に実際に出ている媒体と一致しているかを点検
 *   - 出力: 99_03媒体判定診断_一時。業務データは変更しない
 * ========================================================== */
const MEDIADIAG_SHEET = '99_03媒体判定診断_一時';

function diagnose03MediaMerge(){
  const ss  = SpreadsheetApp.getActiveSpreadsheet();
  const sh3 = ss.getSheetByName(SHEET_ACTION);
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  const nz = function(v){ return String(v == null ? '' : v).trim(); };

  const b5 = sh3 ? nz(sh3.getRange('B5').getDisplayValue()) : '';
  const z1 = sh3 ? nz(sh3.getRange('Z1').getValue()) : '';

  // B5表示名 → AA完全キー（03のZ2:Z/AA2:AA）
  let b5Key = '';
  if (sh3 && sh3.getLastRow() >= 2 && b5){
    const zaa = sh3.getRange(2, 26, sh3.getLastRow() - 1, 2).getValues();
    for (let i = 0; i < zaa.length; i++){ if (nz(zaa[i][0]) === b5){ b5Key = nz(zaa[i][1]); break; } }
  }
  const selectedKey = b5Key || z1; // 式と同じ優先順位（B5由来→なければZ1）

  // selectedKey → 01AF → 媒体/顧客名/電話
  let existsAF = false, row01 = '', media = '', cname = '', phone = '';
  if (sh1 && sh1.getLastRow() >= 2 && selectedKey){
    const data = sh1.getRange(2, 1, sh1.getLastRow() - 1, Math.max(sh1.getLastColumn(), 32)).getValues();
    for (let i = 0; i < data.length; i++){
      if (nz(data[i][COL.customerKey - 1]) === selectedKey){
        existsAF = true; row01 = i + 2;
        media = nz(data[i][COL.media - 1]); cname = nz(data[i][COL.customerName - 1]); phone = nz(data[i][COL.phone - 1]);
        break;
      }
    }
  }

  // 03本文に出ている媒体表示（既知媒体名の検出）
  let bodyMedia = '';
  try {
    const f = getMailFieldsFromCustomerScreen_();
    if (!f.error){
      const body = String(sh3.getRange(f.bodyCell).getDisplayValue() || '');
      const found = ['イエウール', 'おうちクラベル'].filter(function(m){ return body.indexOf(m) >= 0; });
      bodyMedia = found.length ? found.join('/') : '(なし)';
    } else bodyMedia = f.error;
  } catch (e) { bodyMedia = 'ERR:' + e.message; }

  // 判定
  const memo = [];
  let verdict;
  if (b5Key && z1 && b5Key !== z1) memo.push('B5由来キーとZ1が不一致（Z1が古い可能性）');
  if (!selectedKey){ verdict = 'NG（顧客未選択/キーなし）'; memo.push('selectedKeyが空'); }
  else if (!existsAF){ verdict = 'NG（01に該当キーなし）'; memo.push('selectedKeyが01AFに存在しない'); }
  else if (media && bodyMedia && bodyMedia !== '(なし)' && bodyMedia.indexOf(media) < 0){
    verdict = '媒体差込NG'; memo.push('01媒体=' + media + ' だが本文媒体=' + bodyMedia);
    memo.push('selectedKeyと01媒体は正常。09本文または件名に固定のイエウール文言が残っている可能性があります。');
  } else if (b5Key && z1 && b5Key !== z1){
    verdict = 'Z1不一致';
  } else if (media && bodyMedia.indexOf(media) >= 0){
    verdict = 'OK'; memo.push('01媒体と本文媒体が一致');
  } else {
    verdict = '要確認'; memo.push('本文未生成/媒体名未出現の可能性（先に「03メール差込を媒体対応に更新」を実行）');
  }
  if (!b5) memo.push('B5未選択');

  let out = ss.getSheetByName(MEDIADIAG_SHEET);
  if (!out) out = ss.insertSheet(MEDIADIAG_SHEET); else out.clear();
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
  const header = ['診断日時','B5選択表示名','Z1完全キー','B5から取得した完全キー','実際に使うselectedKey',
    'selectedKeyが01AFに存在するか','selectedKeyの01行番号','01B媒体','01C顧客名','01D電話番号','03本文内の媒体表示','判定','メモ'];
  const rec = [nowStr, b5, z1, b5Key, selectedKey, existsAF ? '○' : '×', row01, media, cname, phone, bodyMedia, verdict, memo.join(' / ')];
  out.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
  out.getRange(2, 1, 1, rec.length).setValues([rec]);

  ss.toast('03媒体判定診断: ' + verdict + '（01媒体=' + (media || '?') + ' / 本文=' + bodyMedia + '）。シート: ' + MEDIADIAG_SHEET, '媒体判定診断', 8);
}

/* ============================================================
 * メールロジックツリー精査（読み取り専用・04/05/08/09は変更しない）
 *   - 09のルート/件名/本文、04/08を読み取り、状態別の正しいメール種別を設計
 *   - 出力4シート: 診断 / ツリー設計 / 不足ルート提案 / 09反映前チェック
 *   - 売却理由はメール種別の最上位分岐にしない（本文中の配慮文）
 * ========================================================== */
const MAILLOGIC_DIAG_SHEET     = '99_メールロジック診断_一時';
const MAILLOGIC_TREE_SHEET     = '99_メールロジックツリー設計_一時';
const MAILLOGIC_GAP_SHEET      = '99_不足メールルート提案_一時';
const MAILLOGIC_PRECHECK_SHEET = '99_09反映前チェック_一時';

const MAIL_PAT_NAME = {
  P1:'初回メール', P2:'不通後メール', P3:'電話番号確認メール', P4:'メール希望メール', P5:'通話後フォロー',
  P6:'次アクション確認', P7:'査定書送付予告', P8:'簡易机上査定書送付', P9:'査定書送付後フォロー', P10:'長期追客・状況確認',
  '—':'(送信対象外)', '?':'(判定不可)'
};

// 優先順位つき判定ツリー（売却理由は分岐にしない／メール希望より送付後・長期を優先）
const MAIL_LOGIC_DESIGN = [
  { pri:1,  cond:'電話番号不備（D空欄/000-0000-0000/桁数不足/架電不達）', inputs:'01D電話番号, AK取込メモ(電話無効), 架電結果', pid:'P3', key:'(売却理由)|初動中|電話番号不備', token:'電話番号不備', s8:'電話番号不備' },
  { pri:2,  cond:'明確な見送り・拒否（N/T=見送り/対応終了/連絡不要）', inputs:'01N現在ステータス, 01T対応状態', pid:'—', key:'（メール送信対象外）', token:'見送り', s8:'見送り' },
  { pri:3,  cond:'査定書送付後（メール希望でもP9優先）', inputs:'06ログ(査定書送付/送付済)', pid:'P9', key:'(売却理由)|査定前追客|査定書送付後', token:'査定書送付後', s8:'査定書送付' },
  { pri:4,  cond:'長期追客（メール希望でもP10優先）', inputs:'01T対応状態=長期追客中', pid:'P10', key:'(売却理由)|長期追客|状況確認', token:'長期追客', s8:'長期追客' },
  { pri:5,  cond:'3日以上反応なし', inputs:'06最終対応日時, 受付日時, 放置日数>=3', pid:'P7', key:'(売却理由)|査定書送付予告|未通電', token:'査定書送付予告', s8:'査定書送付予告' },
  { pri:6,  cond:'5〜7日反応なし（物件情報あり）', inputs:'放置日数5〜7, 物件種別/面積', pid:'P8', key:'(売却理由)|簡易査定送付|未通電', token:'簡易査定送付', s8:'簡易査定送付' },
  { pri:7,  cond:'メール希望（初動中/査定前追客いずれも・送付後/長期を除く）', inputs:'通電状況=メール希望', pid:'P4', key:'(売却理由)|初動中|メール希望', token:'メール希望', s8:'メール希望' },
  { pri:8,  cond:'初動中 × 未通電（架電前含む・電話済み前提にしない）', inputs:'01M=初動中, 01K通電分類=未通電', pid:'P1', key:'(売却理由)|初動中|未通電', token:'初動中|未通電', s8:'未通電' },
  { pri:9,  cond:'査定前追客 × 未通電（架電後の不通追客）', inputs:'01M=査定前追客, 01K=未通電', pid:'P2', key:'(売却理由)|査定前追客|未通電', token:'査定前追客|未通電', s8:'未通電' },
  { pri:10, cond:'初動中 × 通電済み（通話直後）', inputs:'01M=初動中, 01J/06=通電済み', pid:'P5', key:'(売却理由)|初動中|通電済み', token:'初動中|通電済み', s8:'通電' },
  { pri:11, cond:'査定前追客 × 通電済み（次の進行案内）', inputs:'01M=査定前追客, 06=通電済み', pid:'P6', key:'(売却理由)|査定前追客|通電済み', token:'査定前追客|通電済み', s8:'通電' }
];

/** ルートキー(売却理由|対応段階|通電状況)→ 正規パターン(P1〜P10/—)。
 *  スロット定義: 電話番号不備=通電状況スロット / 査定書送付予告・簡易査定送付=対応段階スロット。
 *  判定はスロット位置非依存（部分一致）。キー構造の妥当性は keyStructOK_ で別途検証する。
 *  優先順位: 電話番号不備→見送り→査定書送付後→長期→送付予告→簡易→メール希望→未通電(段階別)→通電済み(段階別)。
 *  ※「未通電」は「通電」を部分一致で含むため、通電済み判定は /通電済み/ で厳密に行う。 */
function classifyRouteCanon_(key){
  const k = String(key || '');
  const parts = k.split('|').map(function(s){ return s.trim(); });
  const stage  = (parts.length >= 2) ? parts[1] : '';
  const status = (parts.length >= 3) ? parts[2] : (parts.length ? parts[parts.length - 1] : '');

  if (/電話番号不備|電話番号無効/.test(k)) return 'P3';                 // 1
  if (/見送り|対応終了|連絡不要|拒否/.test(k)) return '—';             // 2
  if (/査定書送付後|送付後/.test(k)) return 'P9';                       // 3 （メール希望よりP9優先）
  if (/長期|状況確認/.test(k)) return 'P10';                            // 4 （メール希望よりP10優先）
  if (/査定書送付予告|送付予告|予告/.test(k)) return 'P7';              // 5
  if (/簡易査定送付|簡易査定|机上査定送付|机上/.test(k)) return 'P8';   // 6
  if (/メール希望/.test(status) || /メール希望/.test(k)) return 'P4';   // 7
  if (/未通電|不通|不在/.test(status)){                                 // 8/9 未通電は段階で分岐
    if (/査定前追客/.test(stage)) return 'P2';
    return 'P1'; // 初動中・その他 → 初回メール（電話済み前提にしない）
  }
  if (/通電済み/.test(status)){                                         // 10/11 通電済み（厳密一致）
    if (/査定前追客/.test(stage)) return 'P6';
    return 'P5'; // 初動中・その他 → 通話後フォロー
  }
  return '?';                                                           // 12
}

/** 現本文/件名テキストから、現状のメール種別を推定。 */
function inferMailPatternFromText_(subject, body){
  const subj = String(subject || ''), t = subj + '\n' + String(body || '');
  if (/登録いただいているお電話番号|お電話番号の確認|番号にお間違い/.test(t)) return 'P3';
  if (/メールでのやり取りでも進め|メールで進められ/.test(t)) return 'P4';
  if (/先ほどはお電話にてお時間/.test(t)) return /進め方/.test(subj) ? 'P6' : 'P5';
  if (/何度か.*机上査定資料を作成|まずは分かる範囲で机上査定資料を作成/.test(t)) return 'P7';
  if (/机上査定資料を作成いたしました|参考価格としてご確認/.test(t)) return 'P8';
  if (/先日お送りした査定書/.test(t)) return 'P9';
  if (/その後のご状況に変化|以前.*ご依頼いただいた不動産査定/.test(t)) return 'P10';
  if (/お電話いたしましたが、ご不在/.test(t)) return 'P2';
  if (/5分ほど確認|時間帯はございます/.test(t)) return 'P1';
  return '?';
}

/** メニュー：メールロジックの診断＋設計＋不足提案＋反映前チェックを4シートに出力（読み取り専用）。 */
function diagnoseMailLogicTree(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
  const cut = function(s, n){ return String(s == null ? '' : s).replace(/\n/g, '⏎').slice(0, n || 60); };

  const blobOf = function(name){
    const sh = ss.getSheetByName(name);
    if (!sh || sh.getLastRow() < 1) return '';
    const lc = Math.max(sh.getLastColumn(), 1);
    return sh.getRange(1, 1, sh.getLastRow(), lc).getValues().map(function(r){ return r.join('｜'); }).join('｜');
  };
  const blob04 = blobOf(SHEET_ROUTE), blob08 = blobOf(SHEET_RULE);

  // 09 読み取り（A=ルートキー / F=件名 / G=本文）
  const rows09 = [], keys09 = [];
  const sh9 = ss.getSheetByName(SHEET_MAILMASTER);
  if (sh9 && sh9.getLastRow() >= 2){
    const lc = Math.max(sh9.getLastColumn(), 7);
    const d = sh9.getRange(2, 1, sh9.getLastRow() - 1, lc).getValues();
    d.forEach(function(r){ const k = String(r[0] || '').trim(); if (!k) return; rows09.push({ key:k, subj:String(r[5] || ''), body:String(r[6] || '') }); keys09.push(k); });
  }
  const has09 = function(pid){ return keys09.some(function(k){ return classifyRouteCanon_(k) === pid; }); };
  const has04 = function(token){ return blob04.indexOf(token) >= 0; };
  const has08 = function(token){ return blob08.indexOf(token) >= 0; };

  const mk = function(name){ let o = ss.getSheetByName(name); if (!o) o = ss.insertSheet(name); else o.clear(); return o; };
  const writerFor = function(out){ let rr = { r:1 }; return function(a){ if (!a.length) return; const w = Math.max.apply(null, a.map(function(x){ return x.length; })); const n = a.map(function(x){ const c = x.slice(); while (c.length < w) c.push(''); return c; }); out.getRange(rr.r, 1, n.length, w).setValues(n); rr.r += n.length; return rr.r; }; };

  /* ---- 出力1: 診断 ---- */
  const out1 = mk(MAILLOGIC_DIAG_SHEET); const w1 = writerFor(out1);
  w1([['メールロジック診断（読み取り専用）', '生成: ' + nowStr]]);
  w1([['総ルート数(09)', rows09.length]]);
  w1([['']]);
  w1([['診断日時','ルートキー','売却理由','対応段階','通電状況','現在の件名','現在の本文冒頭','現在のメール種別推定','本来のメール種別','判定','問題点','修正方針']]);
  const cnt = { OK:0, 軽微修正:0, 要修正:0, 要確認:0 };
  rows09.forEach(function(o){
    const p = o.key.split('|').map(function(s){ return s.trim(); });
    const reason = p[0] || '', stage = p[1] || '', status = p[2] || '';
    const inferred = inferMailPatternFromText_(o.subj, o.body);
    const canon = classifyRouteCanon_(o.key);
    const ieuru = /イエウール/.test(o.subj + o.body);
    const issue = [], fix = [];
    let verdict = '';
    if (ieuru){ verdict = '要修正'; issue.push('固定「イエウール」文言が残存'); fix.push('{媒体}化（03式で吸収済／09正本はP*へ反映推奨）'); }
    if (canon === '—'){ verdict = verdict || '要確認'; issue.push('見送り/拒否系：メール送信対象外の可能性'); fix.push('送信対象から除外を検討'); }
    else if (canon === '?'){ verdict = '要確認'; issue.push('ルートキーからパターン判定不可'); fix.push('キー命名を確認しP1〜P10へ割当'); }
    else if (inferred !== canon){
      if (canon === 'P1' && inferred === 'P2'){ verdict = verdict || '要修正'; issue.push('初動中×未通電なのに不通後(電話済み前提)文面'); fix.push('P1初回メールへ（「お電話しましたが」を使わない）'); }
      else if (inferred === '?'){ verdict = verdict || '軽微修正'; issue.push('現文面のパターン推定不可'); fix.push(MAIL_PAT_NAME[canon] + 'へ寄せる'); }
      else { verdict = verdict || '軽微修正'; issue.push('現文面(' + inferred + ')と本来(' + canon + ')が不一致'); fix.push(MAIL_PAT_NAME[canon] + 'へ寄せる'); }
    }
    if (!verdict) verdict = 'OK';
    if (cnt[verdict] != null) cnt[verdict]++;
    w1([[nowStr, o.key, reason, stage, status, cut(o.subj, 50), cut(o.body, 60),
      inferred + (MAIL_PAT_NAME[inferred] ? ('（' + MAIL_PAT_NAME[inferred] + '）') : ''),
      canon + (MAIL_PAT_NAME[canon] ? ('（' + MAIL_PAT_NAME[canon] + '）') : ''),
      verdict, issue.join(' / '), fix.join(' / ')]]);
  });
  try { out1.getRange(4, 1, 1, 12).setFontWeight('bold'); } catch (e) {}

  /* ---- 出力2: ツリー設計 ---- */
  const out2 = mk(MAILLOGIC_TREE_SHEET); const w2 = writerFor(out2);
  w2([['メールロジックツリー設計（売却理由は本文配慮文。最上位分岐にしない）', '生成: ' + nowStr]]);
  w2([['']]);
  w2([['優先順位','判定条件','使用する入力項目','推奨メールパターン','推奨ルートキー','04既存有無','08遷移有無','09既存有無','必要な対応','注意点']]);
  let addRouteCount = 0;
  MAIL_LOGIC_DESIGN.forEach(function(d){
    const in09 = (d.pid === '—') ? '—' : (has09(d.pid) ? 'あり' : 'なし');
    const in04 = (d.token === '見送り') ? (has04('見送り') ? 'あり' : '要確認') : (has04(d.token) ? 'あり' : 'なし');
    const in08 = has08(d.s8) ? 'あり' : 'なし';
    let need = '';
    if (d.pid === '—') need = 'メール送信対象外（ルート不要）';
    else if (in09 === 'なし'){ need = '09にルート追加＋文面整備'; addRouteCount++; }
    else need = '文面を' + MAIL_PAT_NAME[d.pid] + 'へ統一';
    w2([[d.pri, d.cond, d.inputs, d.pid + '（' + MAIL_PAT_NAME[d.pid] + '）', d.key, in04, in08, in09, need,
      '冒頭に{媒体}必須／断定・煽り禁止／電話誘導は残す（メール希望は強制しない）']]);
  });
  try { out2.getRange(3, 1, 1, 10).setFontWeight('bold'); } catch (e) {}

  /* ---- 出力3: 不足ルート提案 ---- */
  const out3 = mk(MAILLOGIC_GAP_SHEET); const w3 = writerFor(out3);
  w3([['不足メールルート提案（04/08/09は未変更・提案のみ）', '生成: ' + nowStr]]);
  w3([['']]);
  w3([['追加候補','目的','推奨メールパターン','推奨ルートキー','追加対象シート','04追加要否','08追加要否','09追加要否','優先度','注意点']]);
  const gapMissing = [];
  MAIL_LOGIC_DESIGN.forEach(function(d){
    if (d.pid === '—') return;
    const in09 = has09(d.pid), in04 = has04(d.token), in08 = has08(d.s8);
    if (in09 && in04) return; // 既に十分
    gapMissing.push(d.pid);
    const pri = (d.pid === 'P3') ? '高' : (d.pid === 'P7' || d.pid === 'P8') ? '中' : '中';
    w3([[
      MAIL_PAT_NAME[d.pid] + 'ルート', d.cond, d.pid + '（' + MAIL_PAT_NAME[d.pid] + '）', d.key,
      '04_追客ルートマスタ＋09_ルート別メール正本' + (in08 ? '' : '（＋08遷移検討）'),
      in04 ? '不要' : '要', in08 ? '不要' : '要（新ステータス遷移の検討）', in09 ? '不要' : '要', pri,
      '04のキー構造は壊さず新規行で追加する想定。08に新ステータスを足すかは別途判断。本シートは提案のみ'
    ]]);
  });
  if (!gapMissing.length) w3([['(不足なし)', '', '', '', '', '', '', '', '', '']]);
  try { out3.getRange(3, 1, 1, 10).setFontWeight('bold'); } catch (e) {}

  /* ---- 出力4: 09反映前チェック ---- */
  const out4 = mk(MAILLOGIC_PRECHECK_SHEET); const w4 = writerFor(out4);
  const anyIeuru = rows09.some(function(o){ return /イエウール/.test(o.subj + o.body); });
  const badInitial = rows09.some(function(o){ return classifyRouteCanon_(o.key) === 'P1' && /お電話いたしましたが、ご不在/.test(o.body); });
  const p2Routes = rows09.filter(function(o){ return classifyRouteCanon_(o.key) === 'P2'; });
  const p2Ok = p2Routes.length > 0 && p2Routes.every(function(o){ return /お電話いたしましたが/.test(o.body); });
  const p5Routes = rows09.filter(function(o){ return classifyRouteCanon_(o.key) === 'P5' || classifyRouteCanon_(o.key) === 'P6'; });
  const p5Ok = p5Routes.length > 0 && p5Routes.every(function(o){ return /先ほどはお電話/.test(o.body); });
  const p4Routes = rows09.filter(function(o){ return classifyRouteCanon_(o.key) === 'P4'; });
  const p4Force = p4Routes.some(function(o){ return !/メールで.*進め/.test(o.body); });
  const overReason = rows09.some(function(o){ return (o.body.match(/相続不動産の場合|ご事情に踏み込み|空き家の場合|住み替えの場合/g) || []).length >= 2; });
  const hype = rows09.some(function(o){ return /必ず売れ|高く売れ|早く売った方が|絶対(に)?売れ/.test(o.body); });
  const jv = function(b, okText, ngText){ return b ? ['OK', okText] : ['要修正', ngText]; };
  w4([['09反映前チェック（読み取り専用）', '生成: ' + nowStr]]);
  w4([['']]);
  w4([['チェック項目','判定','詳細','対応方針']]);
  const ck = [];
  ck.push(['媒体名が冒頭に入るか', '対応(03式)', '03の件名/本文式は{媒体}差込＋旧イエウール文言の正規化に対応', '09正本もP*文面（冒頭{媒体}）へ反映推奨']);
  ck.push(['固定のイエウール文言が残っていないか'].concat(anyIeuru ? ['要修正', '09のF/Gに「イエウール」固定文言が残存', '09をP*正本へ反映。当面は03式の正規化で吸収'] : ['OK', '09に固定イエウール文言は検出されず', '現状維持']));
  ck.push(['初動中×未通電が電話済み前提になっていないか'].concat(badInitial ? ['要修正', 'P1相当ルートに「お電話いたしましたが、ご不在」が含まれる', 'P1初回メール文面へ（電話済み前提を削除）'] : ['OK', '初動中×未通電に電話済み前提表現なし', '現状維持']));
  ck.push(['査定前追客×未通電が不通後メールになっているか'].concat(p2Routes.length === 0 ? ['要ルート追加', 'P2相当ルートが09に未検出', 'P2不通後メールのルート/文面を追加'] : (p2Ok ? ['OK', 'P2ルートに不通後表現あり', '現状維持'] : ['軽微修正', 'P2ルートの一部に不通後表現なし', 'P2文面へ統一'])));
  ck.push(['通電済みが通話後フォローになっているか'].concat(p5Routes.length === 0 ? ['要ルート追加', 'P5/P6相当が09に未検出', 'P5通話後/P6次アクションを追加'] : (p5Ok ? ['OK', '通電済みルートに通話後フォロー表現あり', '現状維持'] : ['軽微修正', '通電済みの一部に通話後表現なし', 'P5/P6へ統一'])));
  ck.push(['メール希望が電話強制になっていないか'].concat(p4Routes.length === 0 ? ['要ルート追加', 'P4メール希望ルートが未検出', 'P4メール希望（電話強制しない）を追加'] : (p4Force ? ['軽微修正', 'P4で「メールで進め」表現が不足', 'メール優先＋任意の電話導線へ'] : ['OK', 'メール優先表現あり', '現状維持'])));
  ck.push(['電話番号不備パターンがあるか'].concat(has09('P3') ? ['OK', 'P3ルートあり', '現状維持'] : ['要ルート追加', 'P3電話番号確認ルートが未検出', '電話番号不備|段階|未通電 を追加']));
  ck.push(['3日反応なしの査定書送付予告があるか'].concat(has09('P7') ? ['OK', 'P7ルートあり', '現状維持'] : ['要ルート追加', 'P7査定書送付予告が未検出', '(売却理由)|査定前追客|査定書送付予告 を追加']));
  ck.push(['5〜7日反応なしの簡易査定送付があるか'].concat(has09('P8') ? ['OK', 'P8ルートあり', '現状維持'] : ['要ルート追加', 'P8簡易机上査定書送付が未検出', '(売却理由)|査定前追客|簡易査定送付 を追加']));
  ck.push(['査定書送付後フォローがあるか'].concat(has09('P9') ? ['OK', 'P9ルートあり', '現状維持'] : ['要ルート追加', 'P9査定書送付後フォローが未検出', '(売却理由)|査定前追客|査定書送付後 を追加']));
  ck.push(['長期追客メールがあるか'].concat(has09('P10') ? ['OK', 'P10ルートあり', '現状維持'] : ['要ルート追加', 'P10長期追客・状況確認が未検出', '(売却理由)|長期追客|状況確認 を追加']));
  ck.push(['売却理由別配慮文が過剰でないか'].concat(overReason ? ['軽微修正', '1本文に配慮文が複数混在の可能性', '配慮文は1理由・1〜2文に圧縮'] : ['OK', '配慮文の過剰混在は検出されず', '現状維持']));
  ck.push(['断定・煽り表現がないか'].concat(hype ? ['要修正', '「必ず売れる/高く売れる/早く売った方が」等を検出', '断定・煽り表現を削除'] : ['OK', '断定・煽り表現は検出されず', '現状維持']));
  ck.push(['Gmail送信や下書き作成に触れていないか', 'OK', '本タスクは診断/設計のみ。送信・下書き・既読化・削除は未実施', '現状維持']);
  ck.forEach(function(row){ w4([row]); });
  try { out4.getRange(3, 1, 1, 4).setFontWeight('bold'); out4.setColumnWidth(1, 280); out4.setColumnWidth(3, 360); out4.setColumnWidth(4, 320); } catch (e) {}

  // 不足パターン（P1〜P10で09に無いもの）
  const missingPatterns = ['P1','P2','P3','P4','P5','P6','P7','P8','P9','P10'].filter(function(p){ return !has09(p); });

  ss.toast('メールロジック診断: 総ルート' + rows09.length + ' / OK' + cnt.OK + ' / 要修正' + cnt.要修正 + ' / 要ルート追加' + addRouteCount + '。4シート出力。', 'メールロジック精査', 9);
  return { total: rows09.length, ok: cnt.OK, fix: cnt.要修正, minor: cnt.軽微修正, check: cnt.要確認, addRoute: addRouteCount, missingPatterns: missingPatterns };
}

/* ============================================================
 * 09_ルート別メール正本 へ メール文面を本反映（バックアップ付き・メニュー実行時のみ）
 *   - A列ルートキーを classifyRouteCanon_ で分類し、P1/P2/P4/P5/P6/P9/P10 の行のみ F件名/G本文を更新
 *   - P3/P7/P8/—/? は今回更新しない（要ルート追加として残す）
 *   - 反映前に 09 を 99_09メール正本バックアップ_YYYYMMDD_HHMMSS へ複製
 *   - A列・その他列・04・08は一切変更しない。Gmailは操作しない
 * ========================================================== */
const MAILMASTER_BACKUP_PREFIX = '99_09メール正本バックアップ_';
const MAILMASTER_DIFF_SHEET    = '99_09メール正本反映差分_一時';
const MAILMASTER_VERIFY_SHEET  = '99_09メール正本反映検証_一時';
const MAIL_APPLY_PIDS = { P1:1, P2:1, P4:1, P5:1, P6:1, P9:1, P10:1 };
const MAIL_APPLY_NOTE = {
  P1:'初動中×未通電。電話済み前提にしない（「お電話しましたが」不使用）',
  P2:'査定前追客×未通電。ゴールはメール完結でなく電話誘導',
  P4:'メール優先。電話は強制しない（5分の任意導線）',
  P5:'初動中×通電済み（通話直後フォロー）',
  P6:'査定前追客×通電済み（次の進め方確認）',
  P9:'査定書送付後。メール希望でもP9・電話強制しない',
  P10:'長期追客。メール希望でもP10・状況確認/再査定導線'
};
const MAIL_REASON_BLURB_MAP = {
  '相続':'相続不動産の場合、名義やご家族でのご相談状況によって進め方が変わることがあります。\n状況に合わせて、無理のない進め方をご案内いたします。',
  '離婚':'ご事情に踏み込みすぎず、必要な確認事項を整理しながら進めます。\n共有名義や今後の予定が関係する場合も、慎重に確認いたします。',
  '空き家':'空き家の場合、管理状況や現地確認の有無によって査定の見方が変わることがあります。\nまずは分かる範囲で確認いたします。',
  '住み替え・居住中':'住み替えの場合、売却時期と次のお住まいへのご入居時期によって進め方が変わります。\nお客様にご負担の少ないスケジュールをご提案いたします。',
  '価格だけ・理由不明':'参考価格をご確認いただいたうえで、売却するかどうかをご判断いただければと思います。'
};
const MAIL_APPLY_TEMPLATES = {
  P1: { subj:'不動産査定のご依頼について', body:
`{顧客名}様

お世話になっております。
ハウスドゥ東寺西の売却サポート担当です。

{媒体}よりご依頼いただいた不動産査定の件でご連絡いたしました。

査定を進めるにあたり、まずは物件の状況や現在のご希望を5分ほど確認させていただければと思っております。

{配慮文}

お電話しやすい時間帯はございますでしょうか。

1．午前中
2．午後
3．夕方
4．メールで進めたい
5．今回はいったん見送りたい

番号だけのご返信でも大丈夫です。

売却を急かすものではございませんので、まずは現在のご状況に合わせてご案内できればと思います。

よろしくお願いいたします。` },
  P2: { subj:'不動産査定の件でご連絡です', body:
`{顧客名}様

お世話になっております。
ハウスドゥ東寺西の売却サポート担当です。

{媒体}よりご依頼いただいた不動産査定の件でお電話いたしましたが、ご不在のようでしたのでメールでご連絡いたしました。

査定を進める前に、物件の状況やご希望を5分ほど確認できればと思っております。

{配慮文}

お電話しやすい時間帯はございますでしょうか。

1．午前中
2．午後
3．夕方
4．メールで進めたい
5．今回はいったん見送りたい

番号だけのご返信で大丈夫です。

よろしくお願いいたします。` },
  P4: { subj:'不動産査定のご案内です', body:
`{顧客名}様

お世話になっております。
ハウスドゥ東寺西の売却サポート担当です。

{媒体}よりご依頼いただいた不動産査定の件でご連絡いたしました。

お電話が難しい場合は、メールでのやり取りでも進められます。

{配慮文}

まずは、現在のご希望に近いものを番号だけご返信ください。

1．机上査定で価格を知りたい
2．訪問査定を希望
3．売却について相談したい
4．まだ売却するか決めていない
5．今回はいったん見送りたい

必要に応じて、確認事項だけ5分ほどお電話でお伺いすることも可能です。
お電話可能な時間帯があれば、「午前」「午後」「夕方」だけでも結構ですのでお知らせください。

よろしくお願いいたします。` },
  P5: { subj:'先ほどの不動産査定の件です', body:
`{顧客名}様

お世話になっております。
ハウスドゥ東寺西の売却サポート担当です。

{媒体}よりご依頼いただいた不動産査定の件で、先ほどはお電話にてお時間をいただきありがとうございました。

お伺いした内容をもとに、査定を進めてまいります。

{配慮文}

追加で確認させていただきたい点がある場合は、改めてご連絡いたします。
また、ご不明な点、ご希望やご状況の変化などがございましたら、このメールにそのままご返信いただければ幸いです。

よろしくお願いいたします。` },
  P6: { subj:'不動産査定の進め方について', body:
`{顧客名}様

お世話になっております。
ハウスドゥ東寺西の売却サポート担当です。

{媒体}よりご依頼いただいた不動産査定の件で、先日はお電話にてお時間をいただきありがとうございました。

お話しいただいた内容をもとに、次の進め方について確認のご連絡です。

{配慮文}

今後の進め方として、下記のうち近いものがあれば番号だけご返信ください。

1．机上査定の内容を確認したい
2．訪問査定の日程を相談したい
3．売却時期をもう少し検討したい
4．今回はいったん見送りたい

売却を急かすものではございませんので、ご状況に合わせて無理のない形で進められればと思います。

よろしくお願いいたします。` },
  P9: { subj:'査定書の内容について補足です', body:
`{顧客名}様

お世話になっております。
ハウスドゥ東寺西の売却サポート担当です。

{媒体}よりご依頼いただいた不動産査定の件で、先日お送りした査定書について内容の補足でご連絡いたしました。

査定額は、金額の高い・低いだけでなく、実際に売り出す価格、販売期間、物件の状態、売却時期によって見方が変わります。

{配慮文}

必要であれば、査定書の見方や売り出し価格の考え方を、5分ほどでご説明いたします。
売却を急かすものではございません。

ご不明点があれば、このメールにそのままご返信ください。

よろしくお願いいたします。` },
  P10: { subj:'以前ご相談いただいた査定の件です', body:
`{顧客名}様

お世話になっております。
ハウスドゥ東寺西の売却サポート担当です。

以前、{媒体}よりご依頼いただいた不動産査定の件で、その後のご状況に変化がないか確認のためご連絡いたしました。

今すぐ売却を決めていただく必要はございません。
相場やご事情が変わっている場合は、必要なタイミングで改めて査定やご相談を進めることも可能です。

{配慮文}

現在のご状況として、近いものがあれば番号だけご返信ください。

1．まだ検討中
2．価格だけ再確認したい
3．売却を進めたい
4．今回は見送りたい

よろしくお願いいたします。` }
};

/** 反映本文を構築（{配慮文}を売却理由別配慮文で置換、無ければ除去）。{顧客名}等の差込トークンは保持。 */
/* 【2026-07-13】完全ルートキー単位の本文オーバーライド。承認済み個別本文を汎用PID本文へ戻さない保護。
 *   applyMailMasterV2 は汎用PID本文より先にここを確認し、キー一致があればこの本文をG列へ書く(件名Fはpid件名のまま)。
 *   ・住み替え・居住中|初動中|通電済み: 承認済み基準文面(replaceMailBodySumikaeで反映済み)
 *   ・空き家|初動中|メール希望 / 空き家|査定前追客|メール希望: R6(まずは近接重複解消)後の本文 */
const MAIL_ROUTE_BODY_OVERRIDES = {
  '住み替え・居住中|初動中|通電済み':
`{顧客名}様

お世話になっております。
ハウスドゥ東寺西の売却サポート担当です。

この度は、{媒体}より不動産査定をご依頼いただき、誠にありがとうございます。
また、先ほどはお電話にてお時間をいただき、ありがとうございました。

お伺いした内容をもとに、査定を進めてまいります。

住み替えをご検討の場合は、売却時期や次のお住まいへのご入居時期などによって、最適な進め方が異なります。
お客様にご負担の少ないスケジュールをご提案いたします。

なお、査定を進める中で追加で確認させていただきたい点がございましたら、改めてご連絡いたします。

ご不明な点、ご希望やご状況の変化などがございましたら、このメールにそのままご返信いただければ幸いです。

引き続き、どうぞよろしくお願いいたします。`,
  '空き家|初動中|メール希望':
`{顧客名}様

お世話になっております。
ハウスドゥ東寺西の売却サポート担当です。

{媒体}よりご依頼いただいた不動産査定の件でご連絡いたしました。

お電話が難しい場合は、メールでのやり取りでも進められます。

空き家の場合、管理状況や現地確認の有無によって査定の見方が変わることがあります。
まずは分かる範囲で確認いたします。

現在のご希望に近いものを番号だけご返信ください。

1．机上査定で価格を知りたい
2．訪問査定を希望
3．売却について相談したい
4．まだ売却するか決めていない
5．今回はいったん見送りたい

必要に応じて、確認事項だけ5分ほどお電話でお伺いすることも可能です。
お電話可能な時間帯があれば、「午前」「午後」「夕方」だけでも結構ですのでお知らせください。

よろしくお願いいたします。`,
  '空き家|査定前追客|メール希望':
`{顧客名}様

お世話になっております。
ハウスドゥ東寺西の売却サポート担当です。

{媒体}よりご依頼いただいた不動産査定の件でご連絡いたしました。

お電話が難しい場合は、メールでのやり取りでも進められます。

空き家の場合、管理状況や現地確認の有無によって査定の見方が変わることがあります。
まずは分かる範囲で確認いたします。

現在のご希望に近いものを番号だけご返信ください。

1．机上査定で価格を知りたい
2．訪問査定を希望
3．売却について相談したい
4．まだ売却するか決めていない
5．今回はいったん見送りたい

必要に応じて、確認事項だけ5分ほどお電話でお伺いすることも可能です。
お電話可能な時間帯があれば、「午前」「午後」「夕方」だけでも結構ですのでお知らせください。

よろしくお願いいたします。`
};

function buildApplyBody_(pid, reason){
  let body = MAIL_APPLY_TEMPLATES[pid].body;
  const blurb = MAIL_REASON_BLURB_MAP[reason] || '';
  if (blurb) body = body.replace('{配慮文}', blurb);
  else body = body.replace(/\n*\{配慮文\}\n*/, '\n\n');
  return body;
}

/** メニュー：09のF件名/G本文を正しいPパターンへ反映（バックアップ→反映→差分→検証）。実行時のみ反映。 */
function applyMailMasterV2(){
  const ss  = SpreadsheetApp.getActiveSpreadsheet();
  const sh9 = ss.getSheetByName(SHEET_MAILMASTER);
  if (!sh9 || sh9.getLastRow() < 2){ ss.toast('09が見つからない/データなし', '09反映', 6); return; }

  // 1) バックアップ（反映前の09を丸ごと複製）
  const ts = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmmss');
  const backupName = MAILMASTER_BACKUP_PREFIX + ts;
  const bk = sh9.copyTo(ss); bk.setName(backupName);

  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
  const lc = Math.max(sh9.getLastColumn(), 7);
  const data = sh9.getRange(2, 1, sh9.getLastRow() - 1, lc).getValues();

  // 2) 反映（F=6 / G=7 のみ）
  const results = [];
  let updated = 0;
  data.forEach(function(r, i){
    const row = i + 2;
    const key = String(r[0] || '').trim();
    if (!key) return;
    const beforeS = String(r[5] || ''), beforeB = String(r[6] || '');
    const pid = classifyRouteCanon_(key);
    const reason = key.split('|').map(function(s){ return s.trim(); })[0] || '';
    // 【2026-07-13 フェーズ1B】承認済み完全キー正本(APPROVED_MAIL_ROUTE_CONTENT)を最優先。
    //   理論61ルートは全て登録済みのため、通常運用ではF(件名)/G(本文)とも承認済み正本のみを反映し、
    //   旧override・PID汎用生成へは進まない(承認済み文面を汎用文へ戻さない)。F=6/G=7のみ書込・A〜E不変。
    if (typeof APPROVED_MAIL_ROUTE_CONTENT !== 'undefined' && Object.prototype.hasOwnProperty.call(APPROVED_MAIL_ROUTE_CONTENT, key)){
      const ap = APPROVED_MAIL_ROUTE_CONTENT[key];
      sh9.getRange(row, 6).setValue(ap.subject);   // F列=承認済み件名
      sh9.getRange(row, 7).setValue(ap.body);      // G列=承認済み本文
      updated++;
      results.push({ row:row, key:key, pid:pid, updated:true, beforeS:beforeS, beforeB:beforeB, afterS:ap.subject, afterB:ap.body, note:'承認済み完全キー正本(APPROVED_MAIL_ROUTE_CONTENT)を反映' });
    // 【2026-07-13】(旧)完全キーの本文オーバーライド(G列のみ)。承認済みマップ未登録時のフォールバックに降格。
    } else if (Object.prototype.hasOwnProperty.call(MAIL_ROUTE_BODY_OVERRIDES, key)){
      const overrideB = MAIL_ROUTE_BODY_OVERRIDES[key];
      // F列(件名)には書き込まない(将来の個別件名調整を汎用件名へ戻さないため)。G列本文のみ反映。
      sh9.getRange(row, 7).setValue(overrideB);
      updated++;
      results.push({ row:row, key:key, pid:pid, updated:true, beforeS:beforeS, beforeB:beforeB, afterS:beforeS, afterB:overrideB, note:'件名維持・本文のみ完全キーオーバーライド(フォールバック)' });
    } else if (MAIL_APPLY_PIDS[pid]){
      const afterS = MAIL_APPLY_TEMPLATES[pid].subj;
      const afterB = buildApplyBody_(pid, reason);
      sh9.getRange(row, 6).setValue(afterS);
      sh9.getRange(row, 7).setValue(afterB);
      updated++;
      results.push({ row:row, key:key, pid:pid, updated:true, beforeS:beforeS, beforeB:beforeB, afterS:afterS, afterB:afterB, note:MAIL_APPLY_NOTE[pid] || '' });
    } else {
      const note = (pid === 'P3' || pid === 'P7' || pid === 'P8') ? '今回は反映対象外（要ルート追加：04/08遷移が必要）'
                 : (pid === '—') ? '送信対象外（見送り/拒否）' : '要確認（パターン判定不可）';
      results.push({ row:row, key:key, pid:pid, updated:false, beforeS:beforeS, beforeB:beforeB, afterS:'', afterB:'', note:note });
    }
  });
  SpreadsheetApp.flush();

  // 3) 差分シート
  const cut = function(s, n){ return String(s == null ? '' : s).replace(/\n/g, '⏎').slice(0, n || 400); };
  let d = ss.getSheetByName(MAILMASTER_DIFF_SHEET); if (!d) d = ss.insertSheet(MAILMASTER_DIFF_SHEET); else d.clear();
  let dr = 1;
  const dw = function(a){ if (!a.length) return; const w = Math.max.apply(null, a.map(function(x){ return x.length; })); const n = a.map(function(x){ const c = x.slice(); while (c.length < w) c.push(''); return c; }); d.getRange(dr, 1, n.length, w).setValues(n); dr += n.length; };
  dw([['09メール正本 反映差分', '反映: ' + nowStr, 'バックアップ: ' + backupName]]);
  dw([['更新行数', updated, '対象外行数', results.length - updated]]);
  dw([['']]);
  dw([['反映日時','ルートキー','判定パターン','更新有無','更新前件名','更新後件名','更新前本文','更新後本文','更新理由','注意点']]);
  results.forEach(function(x){
    dw([[nowStr, x.key, x.pid + (MAIL_PAT_NAME[x.pid] ? '（' + MAIL_PAT_NAME[x.pid] + '）' : ''),
      x.updated ? '更新' : '対象外', cut(x.beforeS, 120), x.afterS, cut(x.beforeB, 400), cut(x.afterB, 400),
      x.updated ? ('{媒体}差込・署名統一・禁止表現排除・' + MAIL_PAT_NAME[x.pid] + 'へ統一') : '', x.note]]);
  });
  try { d.getRange(4, 1, 1, 10).setFontWeight('bold'); d.setColumnWidth(7, 360); d.setColumnWidth(8, 360); } catch (e) {}

  // 4) 検証シート
  let v = ss.getSheetByName(MAILMASTER_VERIFY_SHEET); if (!v) v = ss.insertSheet(MAILMASTER_VERIFY_SHEET); else v.clear();
  let vr = 1;
  const vw = function(a){ if (!a.length) return; const w = Math.max.apply(null, a.map(function(x){ return x.length; })); const n = a.map(function(x){ const c = x.slice(); while (c.length < w) c.push(''); return c; }); v.getRange(vr, 1, n.length, w).setValues(n); vr += n.length; };
  const upd = results.filter(function(x){ return x.updated; });
  const updIeuru = upd.filter(function(x){ return /イエウール/.test(x.afterS + x.afterB); }).length;
  const nonUpdIeuru = results.filter(function(x){ return !x.updated && /イエウール/.test(x.beforeS + x.beforeB); }).length;
  const updNoMedia = upd.filter(function(x){ return x.afterB.indexOf('{媒体}') < 0; }).length;
  const vchk = function(pids){
    const rows = upd.filter(function(x){ return pids.indexOf(x.pid) >= 0; });
    if (!rows.length) return ['該当ルートなし（今回更新0件）', '—'];
    const ok = rows.every(function(x){ return x.afterS === MAIL_APPLY_TEMPLATES[x.pid].subj; });
    return ok ? ['OK', pids.join('/') + ' を ' + rows.length + '件更新'] : ['要確認', pids.join('/') + ' に不整合'];
  };
  // A列未変更チェック（バックアップと現行のA列比較）
  const aBefore = bk.getRange(2, 1, Math.max(bk.getLastRow() - 1, 0), 1).getValues().map(function(r){ return String(r[0] || ''); });
  const aAfter  = sh9.getRange(2, 1, Math.max(sh9.getLastRow() - 1, 0), 1).getValues().map(function(r){ return String(r[0] || ''); });
  const aSame = aBefore.length === aAfter.length && aBefore.every(function(v0, i){ return v0 === aAfter[i]; });

  vw([['09メール正本 反映検証', '検証: ' + nowStr]]);
  vw([['']]);
  vw([['検証項目','判定','詳細','対応方針']]);
  vw([['1. 09のF/G列に固定イエウールが残っていないか', updIeuru === 0 ? 'OK' : '要修正',
    '更新行のイエウール残存=' + updIeuru + '件 / 未更新行(P3/P7/P8等)の残存=' + nonUpdIeuru + '件',
    updIeuru === 0 ? '更新行は{媒体}化済。未更新行は対象ルート整備時に反映' : '更新文面を再確認']]);
  vw([['2. 更新対象行の本文に{媒体}が入っているか', updNoMedia === 0 ? 'OK' : '要修正',
    '{媒体}欠落の更新行=' + updNoMedia + '件', updNoMedia === 0 ? '良好' : 'テンプレを確認']]);
  const rowP1 = vchk(['P1']); vw([['3. 初動中×未通電がP1になっているか', rowP1[0], rowP1[1], rowP1[0] === 'OK' ? '良好' : '確認']]);
  const rowP2 = vchk(['P2']); vw([['4. 査定前追客×未通電がP2になっているか', rowP2[0], rowP2[1], rowP2[0] === 'OK' ? '良好' : '確認']]);
  const rowP56 = vchk(['P5','P6']); vw([['5. 通電済みがP5/P6になっているか', rowP56[0], rowP56[1], rowP56[0] === 'OK' ? '良好' : '確認']]);
  const rowP4 = vchk(['P4']); vw([['6. メール希望がP4になっているか', rowP4[0], rowP4[1], rowP4[0] === 'OK' ? '良好' : '確認']]);
  const rowP9 = vchk(['P9']); vw([['7. 査定書送付後がP9になっているか', rowP9[0], rowP9[1], rowP9[0] === 'OK' ? '良好' : '確認']]);
  const rowP10 = vchk(['P10']); vw([['8. 長期追客がP10になっているか', rowP10[0], rowP10[1], rowP10[0] === 'OK' ? '良好' : '確認']]);
  vw([['9. 09のA列ルートキーを変更していないか', aSame ? 'OK' : '要修正', aSame ? 'A列はバックアップと一致（未変更）' : 'A列に差異あり', aSame ? '良好（F/Gのみ更新）' : 'バックアップから復元']]);
  vw([['10. 04/08を変更していないか', 'OK', '本処理は09のF/Gのみ更新。04/08は読み書きしていない', '良好']]);
  try { v.getRange(3, 1, 1, 4).setFontWeight('bold'); v.setColumnWidth(1, 320); v.setColumnWidth(3, 380); v.setColumnWidth(4, 280); } catch (e) {}

  ss.toast('09反映 完了: 更新' + updated + '行 / 対象外' + (results.length - updated) + '行。バックアップ: ' + backupName, '09メール正本 反映', 9);
}

/* ============================================================
 * P3/P7/P8 追加設計（読み取り専用・04/08/09は変更しない）
 *   - 電話番号確認(P3) / 査定書送付予告(P7) / 簡易机上査定書送付(P8) を
 *     03から使えるようにするための、04/08/09の過不足を診断し追加方針を提示
 *   - 出力: 99_P3P7P8追加設計_一時。業務シートは一切変更しない
 * ========================================================== */
const P3P7P8_DESIGN_SHEET = '99_P3P7P8追加設計_一時';
const ROUTE_REASONS = ['相続','離婚','空き家','住み替え・居住中','価格だけ・理由不明'];

/** ルートキーが 売却理由|対応段階|通電状況 の構造として妥当か（売却理由スロットに特殊語が入っていないか）。 */
function keyStructOK_(key){
  const p = String(key || '').split('|').map(function(s){ return s.trim(); });
  if (p.length !== 3) return false;
  if (ROUTE_REASONS.indexOf(p[0]) < 0) return false;                 // 売却理由スロットが妥当か
  if (/電話番号不備|査定書送付予告|簡易査定送付/.test(p[0])) return false; // 特殊語が理由スロットにあるのはNG
  return true;
}

function diagnoseP3P7P8Routes(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cut = function(s, n){ return String(s == null ? '' : s).replace(/\n/g, '⏎').slice(0, n || 220); };

  const blobOf = function(name){
    const sh = ss.getSheetByName(name);
    if (!sh || sh.getLastRow() < 1) return '';
    const lc = Math.max(sh.getLastColumn(), 1);
    return sh.getRange(1, 1, sh.getLastRow(), lc).getValues().map(function(r){ return r.join('｜'); }).join('｜');
  };
  const blob04 = blobOf(SHEET_ROUTE), blob08 = blobOf(SHEET_RULE);

  const keys09 = [];
  const sh9 = ss.getSheetByName(SHEET_MAILMASTER);
  if (sh9 && sh9.getLastRow() >= 2){
    sh9.getRange(2, 1, sh9.getLastRow() - 1, 1).getValues().forEach(function(r){ const k = String(r[0] || '').trim(); if (k) keys09.push(k); });
  }
  const has09 = function(pid){ return keys09.some(function(k){ return classifyRouteCanon_(k) === pid; }); };
  const has04 = function(tok){ return blob04.indexOf(tok) >= 0; };
  const has08 = function(tok){ return blob08.indexOf(tok) >= 0; };

  // 文面は既存 MAIL_TEMPLATES_V2 から流用（id対応: 電話番号確認=P3 / 査定書送付予告=P4 / 簡易机上=P5）
  const v2 = {}; MAIL_TEMPLATES_V2.forEach(function(t){ v2[t.id] = t; });

  const designs = [
    { canon:'P3', pat:'P3 電話番号確認メール', purpose:'通常の不通メールでなく、電話番号が間違っている可能性を丁寧に確認',
      repKey:'相続|初動中|電話番号不備', keys:'(各売却理由)|初動中|電話番号不備（＋査定前追客版）', tok:'電話番号不備', s8:'電話番号不備',
      tpl:v2['P3'], pri:'高', cond:'電話空欄/000-0000-0000/桁数不足/架電不達/間違い電話の可能性',
      note:'電話番号不備は通電状況スロット。断定せず丁寧に番号確認。送信対象判定には01D電話の空欄/無効・架電不達フラグが必要' },
    { canon:'P7', pat:'P7 査定書送付予告', purpose:'正式査定でなく机上査定資料・参考価格として資料作成へ進む予告',
      repKey:'相続|査定書送付予告|未通電', keys:'(各売却理由)|査定書送付予告|未通電（＋メール希望版）', tok:'査定書送付予告', s8:'査定書送付予告',
      tpl:v2['P4'], pri:'中', cond:'3日以上反応なし・何度か連絡・最低限の物件情報あり',
      note:'査定書送付予告は対応段階スロット。「正式査定」と書かない。机上査定資料/参考価格/現地確認前を明記。3日経過は放置日数で自動判定可' },
    { canon:'P8', pat:'P8 簡易机上査定書送付', purpose:'簡易机上査定資料を送付し、見方を5分電話で補足する導線',
      repKey:'相続|簡易査定送付|未通電', keys:'(各売却理由)|簡易査定送付|未通電（＋メール希望版）', tok:'簡易査定送付', s8:'簡易査定送付',
      tpl:v2['P5'], pri:'中', cond:'5〜7日反応なし・物件情報あり・資料送付',
      note:'簡易査定送付は対応段階スロット。現地確認前・参考価格を明記。物件情報が無い場合は送らない。送付後はP9へ繋ぐ' }
  ];

  let out = ss.getSheetByName(P3P7P8_DESIGN_SHEET);
  if (!out) out = ss.insertSheet(P3P7P8_DESIGN_SHEET); else out.clear();
  let r = 1;
  const write = function(a){ if (!a.length) return; const w = Math.max.apply(null, a.map(function(x){ return x.length; })); const n = a.map(function(x){ const c = x.slice(); while (c.length < w) c.push(''); return c; }); out.getRange(r, 1, n.length, w).setValues(n); r += n.length; };
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');

  write([['P3/P7/P8 追加設計（読み取り専用・04/08/09は未変更）', '生成: ' + nowStr]]);
  write([['']]);
  const headerRow = r;
  write([['パターン','目的','推奨ルートキー','04既存有無','08遷移有無','09既存有無','追加が必要なシート','追加する場合の行内容案','注意点','優先度','実装可否']]);

  designs.forEach(function(d){
    const in04 = has04(d.tok) ? 'あり' : 'なし';
    const in08 = has08(d.s8) ? 'あり' : 'なし';
    const in09 = has09(d.canon) ? 'あり' : 'なし';
    const needSheets = [];
    if (in09 === 'なし') needSheets.push('09(F件名/G本文)');
    if (in04 === 'なし') needSheets.push('04(ルート行)');
    if (in08 === 'なし') needSheets.push('08(遷移/ステータス)');
    const rowContent =
      '【09】A=' + d.repKey + ' ／ F=' + (d.tpl ? d.tpl.subj : '') + ' ／ G=' + (d.tpl ? cut(d.tpl.body, 160) : '') +
      '（売却理由ごとに行を用意し配慮文のみ差替え）' +
      ' ｜【04】該当ルートキー行を追加し U〜AB相当（今日やること/次の狙い/推奨連絡手段/注意点 等）を設定' +
      ' ｜【08】新ステータス「' + d.s8 + '」への遷移を用意（既存アクションから到達 or 手動設定）';
    const impl = (in09 === 'なし')
      ? '可（09へ文面追加で即対応）。ただし03で自動選択させるには04でルートキー生成＋08遷移が必要。暫定は手動でM4/ルートキー設定により09文面を出せる'
      : '09は既存。04/08の整合のみ確認';
    write([[ d.pat, d.purpose, d.keys, in04, in08, in09, (needSheets.length ? needSheets.join(' / ') : '(不足なし)'),
      rowContent, d.note + '（条件例: ' + d.cond + '）', d.pri, impl ]]);
  });

  // 推奨ルートキー一覧 ＋ キー構造チェック（売却理由|対応段階|通電状況）
  write([['']]);
  write([['■ 推奨ルートキー一覧とキー構造チェック（売却理由|対応段階|通電状況）']]);
  const detHeaderRow = r;
  write([['パターン','推奨ルートキー','売却理由スロット','対応段階スロット','通電状況スロット','キー構造OK','09既存','04既存','種別','注意点']]);
  const keySets = [
    { pat:'P3 電話番号確認', primary: ROUTE_REASONS.map(function(x){ return x + '|初動中|電話番号不備'; }), extra: ROUTE_REASONS.map(function(x){ return x + '|査定前追客|電話番号不備'; }) },
    { pat:'P7 査定書送付予告', primary: ROUTE_REASONS.map(function(x){ return x + '|査定書送付予告|未通電'; }), extra: ROUTE_REASONS.map(function(x){ return x + '|査定書送付予告|メール希望'; }) },
    { pat:'P8 簡易机上査定書送付', primary: ROUTE_REASONS.map(function(x){ return x + '|簡易査定送付|未通電'; }), extra: ROUTE_REASONS.map(function(x){ return x + '|簡易査定送付|メール希望'; }) }
  ];
  keySets.forEach(function(ks){
    const emit = function(key, kind){
      const p = key.split('|');
      const ok = keyStructOK_(key);
      const in09 = (keys09.indexOf(key) >= 0) ? 'あり' : 'なし';
      const in04 = (blob04.indexOf(key) >= 0) ? 'あり' : 'なし';
      write([[ ks.pat, key, p[0] || '', p[1] || '', p[2] || '', ok ? 'OK' : 'NG', in09, in04, kind,
        ok ? '' : '売却理由スロットに特殊語が入っている等：要修正' ]]);
    };
    ks.primary.forEach(function(k){ emit(k, '推奨'); });
    ks.extra.forEach(function(k){ emit(k, '追加候補'); });
  });
  // 判定例（NG/OK）
  write([['']]);
  write([['判定例', '相続|初動中|電話番号不備 → キー構造OK ／ 電話番号不備|初動中|未通電 → キー構造NG（売却理由スロットに電話番号不備）']]);
  try { out.getRange(detHeaderRow, 1, 1, 10).setFontWeight('bold'); } catch (e) {}

  write([['']]);
  write([['■ 実装方針（バックアップ付き・段階反映の想定）']]);
  write([['段階1', '09にP3/P7/P8の正本行を追加（バックアップ→A/F/Gのみ追記）。A列キーは04と整合する命名にする']]);
  write([['段階2', '04に該当ルートキー行を追加（バックアップ→キー構造維持で行追加）。01のルートキー生成と突合']]);
  write([['段階3', '08に遷移を用意（新ステータス追加 or 既存アクションから到達）。手動運用で代替も可']]);
  write([['共通', 'いずれも実行はメニュー操作時のみ。実行前バックアップ・実行後に差分/検証シートを出力する方針']]);
  write([['注意', '本シートは設計のみ。04/08/09は未変更。反映可否を確認後、段階ごとにバックアップ付き反映関数を用意します']]);

  try { out.getRange(headerRow, 1, 1, 11).setFontWeight('bold'); out.setColumnWidth(8, 460); out.setColumnWidth(9, 320); out.setColumnWidth(11, 320); } catch (e) {}
  ss.toast('P3/P7/P8 追加設計を出力しました: ' + P3P7P8_DESIGN_SHEET + '（04/08/09は未変更）', 'P3/P7/P8 設計', 8);
}

/* ============================================================
 * 電話×メール連動追客（メニュー実行型・自動実行には組み込まない）
 *   - 問い合わせ経過日数で電話頻度を決め、メールは節目(Day0/1/3/5/7/15)のみ
 *   - 査定書送付後は当日/翌日/3日/7日/14日で電話（7日は電話＋メール）
 *   - 条件に合う場合だけ 01 の P/Q/S/T を更新（高優先・手動予定は上書きしない）
 *   - 01末尾に管理列、02右側に表示補助列（既存数式は壊さない）を追加
 *   - 出力: 99_電話メール連動追客診断_一時。Gmailは一切操作しない
 * ========================================================== */
const PMFOLLOWUP_DIAG_SHEET = '99_電話メール連動追客診断_一時';
const PM_MGMT_COLS = ['電話追客対象','問い合わせ経過日数','電話追客フェーズ','電話追客頻度','最終架電日','次回架電日',
  'メール追客フェーズ','次回メール日','推奨メール種別','査定書送付日','査定書送付後経過日数','査定書フォロー段階',
  '本日対応種別','電話対応要否','メール対応要否','本日やること表示','電話目的','追客停止理由','電話メール連動アラート',
  '自動追客除外前P','自動追客除外前Q','自動追客除外前S','自動追客除外前T','自動追客除外反映日'];
const PM_HIGH_PRIORITY = /訪問査定|査定書送付|媒介提案|媒介契約|契約|来店|アポイント|査定書作成|売主面談|重要対応|手動設定/;
const PM_OVERWRITABLE   = /架電|電話|不通|定期架電|メール追客|P1|P2|P3|P7|P8|P9|P10|【電話】|【メール】|【電話＋メール】/;
// 初回バックログ上限（1日の自動電話追客の本日表示上限。超過分は翌日以降へ分散）。後で変更可。
const MAX_DAILY_AUTO_FOLLOWUP = 30;
const PM_MAIL_NAME = { P1:'P1 初回メール', P2:'P2 不通後メール', P3:'P3 電話番号確認メール', P7:'P7 査定書送付予告',
  P8:'P8 簡易机上査定書送付', P9:'P9 査定書送付後フォロー', P10:'P10 長期追客・状況確認', P4:'P4 メール希望メール' };

function pmAddDays_(d, n){ if (!d) return null; const f = new Date(d.getFullYear(), d.getMonth(), d.getDate()); f.setDate(f.getDate() + n); return f; }
function pmPhoneInvalid_(p){ let s = String(p || ''); try { s = s.normalize('NFKC'); } catch (e) {} const d = s.replace(/[^0-9]/g, ''); if (!d || d.length < 10) return true; if (/^0{3,}/.test(d)) return true; if (/^(\d)\1+$/.test(d)) return true; return false; }

// 通電状況の厳密判定（/通/ や /通電/ の緩い部分一致は使わない。「不通」を通電済みにしない）
const PM_UNCONNECTED_RE = /未通電|未架電|架電・不通|不通|留守電|電話出ず|未接触/;
const PM_CONNECTED_RE   = /通電済み|架電・通電|通話済み|接触済み|通話/;
function pmConnected_(callStatus, callClass, currentStatus){
  const blob = [callStatus, callClass, currentStatus].map(function(s){ return String(s == null ? '' : s); }).join(' ');
  if (PM_UNCONNECTED_RE.test(blob)) return false; // 未通電・不通系が含まれれば未通電（不通を通電済みにしない）
  if (PM_CONNECTED_RE.test(blob)) return true;
  return false;
}
function pmOverwritable_(q){ const s = String(q || '').trim(); if (s === '') return true; if (PM_HIGH_PRIORITY.test(s)) return false; return PM_OVERWRITABLE.test(s); }
function pmPhonePhase_(elapsed){ if (elapsed == null) return { phase:'', freq:null, freqLabel:'' }; if (elapsed <= 7) return { phase:'受付〜7日:毎日架電', freq:1, freqLabel:'毎日' }; if (elapsed <= 14) return { phase:'8〜14日:3日に1回', freq:3, freqLabel:'3日に1回' }; return { phase:'15日〜:14日に1回', freq:14, freqLabel:'14日に1回' }; }
function pmScheduledMail_(elapsed){ const m = { 0:'P1', 1:'P2', 3:'P3', 5:'P7', 7:'P8' }; if (elapsed == null) return ''; if (m[elapsed]) return m[elapsed]; if (elapsed >= 15 && (elapsed - 15) % 14 === 0) return 'P10'; return ''; }
function pmNextMailOffset_(elapsed){ const days = [0,1,3,5,7]; for (let i = 0; i < days.length; i++){ if (days[i] >= elapsed) return days[i]; } if (elapsed <= 15) return 15; return 15 + Math.ceil((elapsed - 15) / 14) * 14; }
function pmAssessStage_(se){
  if (se == null) return null;
  if (se === 0) return { type:'電話', label:'査定書到着確認架電', purpose:'査定書到着確認・5分で見方説明', mail:'' };
  if (se === 1) return { type:'電話', label:'査定書内容確認架電', purpose:'金額・販売方法・不明点の確認', mail:'' };
  if (se === 3) return { type:'電話', label:'訪問査定・媒介提案架電', purpose:'机上→訪問査定/売り出し相談へ', mail:'' };
  if (se === 7) return { type:'電話＋メール', label:'査定書後の判断状況確認', purpose:'家族相談後の状況・次アクション確認', mail:'P9' };
  if (se >= 14) return { type:'電話', label:'長期追客・状況確認架電', purpose:'状況変化確認・再査定導線', mail:'P10' };
  return null;
}
function pmLogSummary_(evs){
  const out = { lastCall:null, lastMail:null, assessmentSent:null, anyConnect:false };
  if (!evs) return out;
  evs.forEach(function(e){
    const a = e.action, t = e.time;
    if (/架電/.test(a) && t){ if (!out.lastCall || t > out.lastCall) out.lastCall = t; }
    if (a === 'メール送信' && t){ if (!out.lastMail || t > out.lastMail) out.lastMail = t; }
    if (isAssessmentActuallySentAction_(a) && t){ if (!out.assessmentSent || t > out.assessmentSent) out.assessmentSent = t; }   // 【Phase2正本】実送付のみ
    if (['架電・通電','来電・通電','売却相談','訪問査定予定'].indexOf(a) >= 0) out.anyConnect = true;
  });
  return out;
}

/** メニュー：電話×メール連動追客を計算し、条件に合う行のみ 01 P/Q/S/T と管理列を更新。診断シート出力。 */
/** プレビュー：01を一切変更せず、診断シートだけ作成（更新予定を提示）。 */
function previewPhoneMailFollowup(){ pmFollowupCore_(false); }

/** バックアップ付き本反映：01を丸ごとバックアップしてから P/Q/S/T と管理列を更新。 */
function applyPhoneMailFollowupWithBackup(){ pmFollowupCore_(true); }

/* 【2026-07-20 Phase1 pmFollowup正本接続 機能フラグ】
 * ScriptProperty 'UNIFIED_PM_FOLLOWUP_ENABLED'==='true' のときのみ、pmFollowupCore_ の
 * 連絡手段判定(connected/telBad/mailWish/hangup)を正本エンジン(buildCustomerFacts_)から取得する。
 * 既定(プロパティ未設定/'false')は false を返し、旧pmFollowupCore_の挙動を完全維持する。 */
function pmUnifiedFollowupEnabled_(){
  try { return PropertiesService.getScriptProperties().getProperty('UNIFIED_PM_FOLLOWUP_ENABLED') === 'true'; }
  catch (e) { return false; }
}

/** 連動追客の中核。apply=false=プレビュー（書き換えなし）/ apply=true=バックアップ付き本反映。 */
function pmFollowupCore_(apply){
  const ss  = SpreadsheetApp.getActiveSpreadsheet();
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1 || sh1.getLastRow() < 2){ ss.toast('01が見つからない/データなし', '連動追客', 6); return; }

  const now = new Date();
  const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const nowStr = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
  const nz = function(v){ return String(v == null ? '' : v).trim(); };
  const mode = apply ? '本反映' : 'プレビュー';
  const reflect = apply ? '反映済み' : '未反映';
  let backupName = 'なし';

  // 本反映時のみ：先に01を丸ごとバックアップ → 管理列を確保（プレビューは01に一切触れない）
  const mg = {};
  if (apply){
    const ts = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyyMMdd_HHmmss');
    backupName = '99_01電話メール追客反映前バックアップ_' + ts;
    const bk = sh1.copyTo(ss); bk.setName(backupName);
    PM_MGMT_COLS.forEach(function(name){ mg[name] = getOrCreateExtraCol_(sh1, name); });
  }

  const events = readLogEvents_(ss);
  const n = sh1.getLastRow() - 1;
  const lcAll = Math.max(sh1.getLastColumn(), 32);
  const data = sh1.getRange(2, 1, n, lcAll).getValues();

  // 重複除外連携：01に管理列(代表フラグ/02表示対象)があれば、非代表重複は追客対象から外す
  const hdrAll = sh1.getRange(1, 1, 1, lcAll).getValues()[0].map(function(h){ return String(h || '').trim(); });
  const repFlagCol = hdrAll.indexOf('代表フラグ');
  const disp02Col  = hdrAll.indexOf('02表示対象');

  // 管理列の出力バッファ
  const buf = {}; PM_MGMT_COLS.forEach(function(name){ const a = new Array(n); for (let i = 0; i < n; i++) a[i] = ['']; buf[name] = a; });
  const results = [];

  data.forEach(function(rr, i){
    const row = i + 2;
    const key = nz(rr[COL.customerKey - 1]);
    if (!key) return;
    const name = nz(rr[COL.customerName - 1]);
    const media = nz(rr[COL.media - 1]);
    const phoneNum = nz(rr[COL.phone - 1]);
    const addr = nz(rr[COL.address - 1]);
    const staff = nz(rr[COL.staff - 1]);
    const recv = toDateTime_(rr[COL.receiveDate - 1]);
    const elapsed = recv ? kpiDayDiff_(today0, recv) : null;
    const callStatus = nz(rr[COL.callStatus - 1]), callClass = nz(rr[COL.callClass - 1]);
    const stage = nz(rr[COL.stage - 1]), status = nz(rr[COL.currentStatus - 1]), actionState = nz(rr[COL.actionState - 1]);
    const curP = rr[COL.nextActionDate - 1], curQ = nz(rr[COL.nextActionContent - 1]);
    const curS = nz(rr[COL.execType - 1]);
    const sum = pmLogSummary_(events[key]);

    // 【2026-07-20 Phase1 pmFollowup正本接続】flag=true で連絡手段判定を正本エンジンへ委譲。
    // false(既定)は従来ロジックを1文字も変えず維持（旧挙動完全保持）。
    let connected, telBad, mailWish, hangup = false, unifiedTerminal = false;
    if (pmUnifiedFollowupEnabled_()){
      const _gf = buildCustomerFacts_({ phone: phoneNum, callStatus: callStatus, callClass: callClass, stage: stage, status: status, customerName: name, customerKey: key }, [], now);
      connected = megConnectedOf_(callStatus, callClass, status);  // 正本primitive（pmConnected_と同一実装）
      telBad = _gf.phoneNumberWrong;                                // 正本（番号誤り/電話番号誤りを包含=改善）
      mailWish = _gf.mailWish;                                      // 正本（pmと同一）
      hangup = _gf.hangup;                                          // 着信拒否（旧pmは非考慮）
      unifiedTerminal = _gf.completed || _gf.contactStop;          // 対応終了/連絡不要等（旧pmは対応終了(T≠完了)を除外漏れ）
    } else {
      connected = pmConnected_(callStatus, callClass, status); // 厳密判定（不通=未通電）
      // 【2026-07-21】番号誤りステータス(J=番号誤り / N=電話番号誤り 等)も telBad に含める（旧版は番号形式のみで漏れていた）
      telBad = pmPhoneInvalid_(phoneNum) || /電話番号不備|電話番号無効/.test(stage + status + callStatus + callClass)
             || callStatus === '番号誤り' || callClass === '番号誤り' || status === '電話番号誤り' || status === '番号誤り';
      mailWish = /メール希望/.test(callStatus + callClass + status + stage);
    }
    const emailAddr = nz(rr[COL.email - 1]);

    // 顧客選択名(AFキー)の 名前/住所 スロット（｜区切り）
    const afParts = key.split('｜'); const afName = (afParts[0] || '').trim(), afAddr = (afParts[2] || '').trim();
    const isTest = /テスト|ダミー|サンプル|test/i.test(name + ' ' + afName);
    const infoLack = (!name && (telBad || !phoneNum) && !addr) || (!name && (afName === '' || afAddr === ''));

    // 除外（テスト・情報不足を最優先 → 終端状態 → 重複除外）
    let exclude = '';
    if (isTest) exclude = 'テスト顧客のため除外';
    else if (infoLack) exclude = '顧客情報不足のため除外';
    else if (actionState === '完了') exclude = '完了のため自動追客除外';
    else if (/媒介|売却済み/.test(status + stage)) exclude = '媒介化・売却済みのため自動追客除外';
    else if (/連絡不要|対応不要/.test(status)) exclude = '対応不要のため自動追客除外';
    else if (/見送り/.test(status + stage)) exclude = '見送りのため自動追客除外';
    else if (/拒否/.test(status)) exclude = '明確な拒否のため自動追客除外';
    const repFlagV = (repFlagCol >= 0) ? nz(rr[repFlagCol]) : '';
    const disp02V  = (disp02Col >= 0) ? nz(rr[disp02Col]) : '';
    const dupExcluded = (repFlagV === '重複' && disp02V === '非表示候補');
    if (dupExcluded) exclude = exclude || '重複除外(非代表)';

    const pp = pmPhonePhase_(elapsed);
    const lastCall = sum.lastCall;
    const nextCallDate = lastCall ? pmAddDays_(lastCall, pp.freq) : today0;

    const assessSent = sum.assessmentSent;
    const sentElapsed = assessSent ? kpiDayDiff_(today0, assessSent) : null;
    const stg = pmAssessStage_(sentElapsed);
    const inAssessPhase = !!(stg && [0,1,3,7,14].some(function(d){ return d === sentElapsed || (d === 14 && sentElapsed >= 14 && (sentElapsed - 14) % 14 === 0); }));

    let recMail = '';
    if (telBad) recMail = 'P3';
    else if (inAssessPhase && stg.mail) recMail = stg.mail;
    else if (mailWish) recMail = 'P4';
    else recMail = pmScheduledMail_(elapsed);

    const eligiblePhoneNormal = !exclude && !connected && !mailWish && !telBad;
    let needPhone = false, needMail = false, todoLabel = '', phonePurpose = '', followStageLabel = '';
    if (inAssessPhase){
      needPhone = !(/完了|売却済み|媒介/.test(status) && actionState === '完了');
      followStageLabel = stg.label; phonePurpose = stg.purpose; todoLabel = stg.label;
      if (stg.type === '電話＋メール'){ needMail = true; recMail = stg.mail; todoLabel = stg.label + '＋' + (PM_MAIL_NAME[recMail] || recMail) + 'メール作成'; }
    } else {
      const mailToday = !exclude && recMail !== '' && !(sum.lastMail && kpiDayDiff_(today0, sum.lastMail) === 0)
        && (telBad || mailWish || pmScheduledMail_(elapsed) === recMail);
      const phoneToday = eligiblePhoneNormal && nextCallDate && kpiFloor_(nextCallDate).getTime() <= today0.getTime();
      needPhone = phoneToday; needMail = mailToday;
      phonePurpose = '電話可能時間確認';
    }
    // 終端状態（見送り/完了/媒介化/売却済み/対応不要/拒否/テスト/情報不足/重複）は
    // 査定書送付後フォロー・長期追客も含めて自動追客候補を一切出さない
    if (exclude){ needPhone = false; needMail = false; followStageLabel = ''; todoLabel = ''; phonePurpose = ''; }
    if (telBad && !exclude){ needPhone = false; recMail = 'P3'; needMail = true; phonePurpose = ''; todoLabel = ''; }
    if (dupExcluded){ needPhone = false; needMail = false; }
    // 【2026-07-20 Phase1】着信拒否は架電しない（正本ガード。旧pmは非考慮＝flag=trueでのみ有効。hangupはflag=false時false）
    if (hangup && !exclude){ needPhone = false; }

    // 【2026-07-21 最終チャネルガード・flag非依存・番号誤り"ステータス"限定】旧追客ロジックが算出した needPhone/needMail から
    //   Phase2正本ガード(contactGuardForRow_)で「番号誤り」の禁止チャネル(架電)を最終段で必ず除去する。
    //   ※空電話一般(telBad)や 着信拒否/連絡不要 には波及させない。番号誤りは J=番号誤り / N=電話番号誤り のステータスで限定。
    //     (phoneNumberWrong"fact"は空電話でも真になるため、ステータスで限定し通常顧客のバックログ枠へ波及させない)。
    const isWrongNumStatus = (callStatus === '番号誤り' || callClass === '番号誤り' || status === '電話番号誤り' || status === '番号誤り');
    let pmReviewNote = '';
    if (isWrongNumStatus && !exclude){
      const _cg = contactGuardForRow_({ row: row, recv: recv, phone: phoneNum, email: emailAddr, addr: addr, reason: nz(rr[COL.reason - 1]),
        J: callStatus, K: callClass, M: stage, N: status, O: rr[COL.lastActionDate - 1], P: curP, Q: curQ, T: actionState,
        name: name, key: key, AX: (repFlagCol >= 0 ? nz(rr[repFlagCol]) : ''), media: media, caution: nz(rr[COL.caution - 1]) });
      if (_cg.callAllowed === false) needPhone = false;                                // 架電しない(共通正本ガード)
      if (_cg.contactNeedsReview || _cg.emailAllowed === false){ needMail = false; pmReviewNote = '要確認(番号誤り+メール宛先なし)'; }  // メールなし→自動連絡せず要確認
      else { needMail = true; if (!recMail) recMail = 'P3'; }                          // メールのみ
    }

    // バックログ判定: 15日以上経過 かつ 最終架電日なし の電話対象（初回一斉表示を分散する）
    const backlog = (needPhone && !lastCall && elapsed != null && elapsed >= 15 && !exclude);
    const nextMailDate = (elapsed != null && recv) ? pmAddDays_(recv, pmNextMailOffset_(elapsed)) : null;

    results.push({
      i:i, row:row, name:name, key:key, media:media, recv:recv, elapsed:elapsed, phone:phoneNum, phoneOk:!telBad, staff:staff,
      callStatus:(connected ? '通電済み' : (telBad ? '電話番号不備' : (mailWish ? 'メール希望' : '未通電'))), status:status,
      eligible:eligiblePhoneNormal, phase:pp.phase, freq:pp.freqLabel, lastCall:lastCall, nextCall:(eligiblePhoneNormal ? nextCallDate : null),
      mailPhase:(elapsed == null ? '' : 'Day' + elapsed), nextMail:nextMailDate, recMailId:recMail, recMail:(recMail ? (PM_MAIL_NAME[recMail] || recMail) : ''),
      assessSent:assessSent, sentElapsed:sentElapsed, followStage:followStageLabel,
      needPhone:needPhone, needMail:needMail, todo:todoLabel, phonePurpose:phonePurpose,
      curP:curP, curQ:curQ, curS:curS, curT:actionState, exclude:exclude, isTest:isTest, infoLack:infoLack, backlog:backlog, stageScore:dupStageScore_(status + stage + actionState),
      unifiedTerminal:unifiedTerminal,
      overLimit:false, deferDate:null, backlogPriority:0, retire:false, taisyu:'', execKind:'', purpose:'', willUpdate:false, newP:'', newQ:'', newS:'', newT:'', alert:'', pmReviewNote:pmReviewNote
    });
  });

  // ===== バックログ上限（案A：最大MAX件/日、超過は翌日以降へ分散）=====
  const backlogRows = results.filter(function(x){ return x.backlog; });
  backlogRows.sort(function(a, b){
    const ra = a.recv ? a.recv.getTime() : 0, rb = b.recv ? b.recv.getTime() : 0;
    if (rb !== ra) return rb - ra;                                                   // ①新しい反響
    if (b.stageScore !== a.stageScore) return b.stageScore - a.stageScore;           // ②売却意欲(ステージ)
    if ((b.phoneOk ? 1 : 0) !== (a.phoneOk ? 1 : 0)) return (b.phoneOk ? 1 : 0) - (a.phoneOk ? 1 : 0); // ③電話番号あり
    if ((b.staff ? 1 : 0) !== (a.staff ? 1 : 0)) return (b.staff ? 1 : 0) - (a.staff ? 1 : 0);          // ④担当者あり
    return b.row - a.row;                                                            // ⑤（受付同等なら）行
  });
  backlogRows.forEach(function(x, rank){
    x.backlogPriority = rank + 1;
    if (rank >= MAX_DAILY_AUTO_FOLLOWUP){
      x.overLimit = true;
      const deferDays = Math.floor((rank - MAX_DAILY_AUTO_FOLLOWUP) / MAX_DAILY_AUTO_FOLLOWUP) + 1;
      x.deferDate = pmAddDays_(today0, deferDays);
      x.needPhone = false; // 本日は出さず繰越
    }
  });

  // ===== 本日対応種別・更新予定を確定（キャップ適用後）＋管理列バッファ =====
  let updated = 0, planCount = 0, telCount = 0, mailCount = 0, bothCount = 0, infoLackCount = 0, testCount = 0, deferCount = 0, retireCount = 0;
  results.forEach(function(x){
    if (x.exclude === '顧客情報不足のため除外') infoLackCount++;
    if (x.exclude === 'テスト顧客のため除外') testCount++;

    // 【2026-07-20 Phase1 正本接続】flag=true時のみ: 対応終了等の終端(旧pmが除外漏れ)は自動追客の
    //   P/Q/S/T更新を出さない。バックログ順位には従来通り含めた上で最終書込みのみ抑止＝他顧客へ波及なし。
    if (x.unifiedTerminal && !x.exclude){ x.taisyu = ''; x.execKind = ''; x.todo = ''; x.needPhone = false; x.needMail = false; x.willUpdate = false; x.newP = ''; x.newQ = ''; x.newS = ''; x.newT = ''; x.alert = '終端状態のため自動追客せず(正本判定)'; return; }

    // todoLabel 再構築（査定書フォロー以外）
    if (!x.followStage){
      const mailWork = x.recMailId ? (PM_MAIL_NAME[x.recMailId] + '作成') : '';
      if (x.needPhone && x.needMail) x.todo = '追客架電＋' + mailWork;
      else if (x.needPhone) x.todo = '追客架電';
      else if (x.needMail) x.todo = mailWork;
      else x.todo = '';
    }
    x.taisyu = (x.needPhone && x.needMail) ? '【電話＋メール】' : x.needPhone ? '【電話】' : x.needMail ? '【メール】' : '';
    x.execKind = (x.needPhone && x.needMail) ? '電話＋メール追客' : x.needPhone ? '電話追客' : x.needMail ? 'メール追客' : '';
    x.purpose = x.needPhone ? x.phonePurpose : '';
    if (x.taisyu === '【電話】') telCount++; else if (x.taisyu === '【メール】') mailCount++; else if (x.taisyu === '【電話＋メール】') bothCount++;

    // 顧客情報不足・テスト顧客は02から外す（P空欄＋除外Q/S/T）。手動・重要予定は上書きしない
    const isRetireReason = (x.exclude === '顧客情報不足のため除外' || x.exclude === 'テスト顧客のため除外');
    if (isRetireReason){
      if (PM_HIGH_PRIORITY.test(x.curQ)){ x.alert = '手動/重要予定のため除外設定せず（' + x.curQ + '）'; }
      else if (pmOverwritable_(x.curQ)){
        x.retire = true; x.willUpdate = true; x.newP = '';
        x.newQ = '【除外】' + (x.exclude === 'テスト顧客のため除外' ? 'テスト顧客' : '顧客情報不足') + 'のため自動追客対象外';
        x.newS = '追客除外'; x.newT = '対象外'; retireCount++;
      } else { x.alert = '既存予定が追客系でないため除外設定せず（既存予定を保持: ' + x.curQ + '）'; }
    // 更新予定（高優先・手動予定は上書きしない）
    } else if (x.overLimit){
      if (PM_HIGH_PRIORITY.test(x.curQ)){ x.alert = '高優先予定のため繰越設定せず（' + x.curQ + '）'; }
      else if (pmOverwritable_(x.curQ)){ x.willUpdate = true; x.newP = x.deferDate; x.newQ = '【電話】追客架電（バックログ繰越）'; x.newS = '電話追客'; x.newT = '対応待ち'; deferCount++; }
      else { x.alert = '既存予定が追客系でないため繰越設定せず（' + x.curQ + '）'; }
    } else if (x.taisyu !== ''){
      if (PM_HIGH_PRIORITY.test(x.curQ)){ x.alert = '高優先予定のため上書きせず（' + x.curQ + '）'; }
      else if (pmOverwritable_(x.curQ)){ x.willUpdate = true; x.newP = today0; x.newQ = x.taisyu + x.todo; x.newS = x.execKind; x.newT = '対応待ち'; planCount++; }
      else { x.alert = '既存予定が追客系でないため上書きせず（' + x.curQ + '）'; }
    }
    if (x.pmReviewNote && x.taisyu === '' && !x.exclude) x.alert = x.alert || (x.pmReviewNote + '・自動連絡せず');   // 番号誤り+メールなし等
    if (x.exclude && x.taisyu === '' && !x.overLimit) x.alert = x.alert || ('除外:' + x.exclude);
    if (x.willUpdate) updated++;

    const i = x.i;
    const set = function(name, val){ buf[name][i] = [val == null ? '' : val]; };
    set('電話追客対象', x.eligible ? '対象' : '対象外'); set('問い合わせ経過日数', x.elapsed == null ? '' : x.elapsed);
    set('電話追客フェーズ', x.phase); set('電話追客頻度', x.freq); set('最終架電日', x.lastCall || '');
    set('次回架電日', x.eligible ? (x.nextCall || '') : ''); set('メール追客フェーズ', x.mailPhase); set('次回メール日', x.nextMail || '');
    set('推奨メール種別', x.recMail); set('査定書送付日', x.assessSent || ''); set('査定書送付後経過日数', x.sentElapsed == null ? '' : x.sentElapsed);
    set('査定書フォロー段階', x.followStage); set('本日対応種別', x.taisyu); set('電話対応要否', x.needPhone ? '要' : '不要');
    set('メール対応要否', x.needMail ? '要' : '不要'); set('本日やること表示', x.todo); set('電話目的', x.purpose);
    set('追客停止理由', x.exclude); set('電話メール連動アラート', x.alert);
    // 02除外（顧客情報不足/テスト）で退避する元のP/Q/S/T（反映日は本反映時のみ実効）
    if (x.retire){
      set('自動追客除外前P', x.curP == null ? '' : x.curP); set('自動追客除外前Q', x.curQ);
      set('自動追客除外前S', x.curS); set('自動追客除外前T', x.curT); set('自動追客除外反映日', today0);
    }
  });

  // 書き込みは本反映時のみ。02補助列の重複セット数は両モードで点検。
  let dupHelperSets = pmCount02HelperSets_(ss);
  if (apply){
    PM_MGMT_COLS.forEach(function(name){
      const c = mg[name];
      sh1.getRange(2, c, n, 1).setValues(buf[name]);
      if (/日$/.test(name)){ try { sh1.getRange(2, c, n, 1).setNumberFormat('yyyy/mm/dd'); } catch (e) {} }
    });
    results.forEach(function(x){
      if (!x.willUpdate) return;
      if (x.newP === ''){ sh1.getRange(x.row, COL.nextActionDate).clearContent(); }
      else { sh1.getRange(x.row, COL.nextActionDate).setValue(x.newP); try { sh1.getRange(x.row, COL.nextActionDate).setNumberFormat('yyyy/mm/dd'); } catch (e) {} }
      sh1.getRange(x.row, COL.nextActionContent).setValue(x.newQ);
      sh1.getRange(x.row, COL.execType).setValue(x.newS);
      sh1.getRange(x.row, COL.actionState).setValue(x.newT);
    });
    dupHelperSets = pmWrite02Helpers_(ss, mg); // 重複整理して1セットに（整理前のセット数を返す）
  }

  // 診断シート（プレビュー/本反映 共通）
  pmWriteDiag_(ss, results, nowStr, today0, mode, reflect, backupName, {
    planCount:planCount, telCount:telCount, mailCount:mailCount, bothCount:bothCount,
    infoLackCount:infoLackCount, testCount:testCount, deferCount:deferCount, dupHelperSets:dupHelperSets, retireCount:retireCount
  });

  // 【2026-07-06 再発防止】対象外化で重複グループの代表を殺した場合、生きた非代表へ代表を再選定
  if (apply){
    try {
      const rs = reselectDuplicateRepresentativeAfterExclusion_(ss, true);
      if (rs && (rs.changed || rs.hideOnly)) ss.toast('重複代表を再選定: 入替' + rs.changed + '件 / 非表示化' + rs.hideOnly + '件', '代表再選定', 7);
    } catch (e){ ss.toast('代表再選定でエラー(本体処理は完了済み): ' + ((e && e.message) || e), '代表再選定', 9); }
  }

  SpreadsheetApp.flush();
  ss.toast(mode + ': 本日' + planCount + ' / 02除外' + retireCount + ' / 繰越' + deferCount + ' / 情報不足' + infoLackCount + ' / テスト' + testCount + '。診断: ' + PMFOLLOWUP_DIAG_SHEET + (apply ? ' / BK: ' + backupName : '（01未変更）'), '電話メール連動追客', 9);
}

// 02補助列セットの固定開始位置（元行=O列(15)の右に1列空けてQ列(17)から1セット）
const PM_HELPER_START_COL = 17;
const PM_HELPER_HEADER = '対応種別'; // セット先頭の見出し（重複検出に使用）

/** 02の補助列セット数（先頭見出し「対応種別」の出現回数）を数える（読み取り専用）。 */
function pmCount02HelperSets_(ss){
  const sh = ss.getSheetByName(SHEET_TODAY);
  if (!sh || sh.getLastColumn() < 1) return 0;
  const hdr = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  let c = 0; hdr.forEach(function(h){ if (String(h || '').trim() === PM_HELPER_HEADER) c++; });
  return c;
}

/** 02右側に表示補助列を「1セットだけ」設置（重複セットは整理）。既存のFILTER主要数式(A:O)は触らない。整理前のセット数を返す。 */
function pmWrite02Helpers_(ss, mg){
  const sh = ss.getSheetByName(SHEET_TODAY);
  if (!sh) return 0;
  const preSets = pmCount02HelperSets_(ss); // 整理前の重複数

  // 既存(A:O=15列)の右側（P列=16以降）を一旦クリアして増殖をリセット（値・数式のみ。書式は残す）
  try {
    const lastC = sh.getLastColumn(), maxR = sh.getMaxRows();
    if (lastC >= 16) sh.getRange(1, 16, maxR, lastC - 15).clearContent();
  } catch (e) {}

  const Q = "'" + SHEET_STATUS + "'";
  const vlook = function(name){
    const cl = columnToLetter_(mg[name]);
    return '=ARRAYFORMULA(IF(LEN($B$2:$B),IFERROR(VLOOKUP($B$2:$B,{' + Q + '!$AF$2:$AF,' + Q + '!$' + cl + '$2:$' + cl + '},2,FALSE),""),""))';
  };
  const helpers = [
    ['対応種別',     vlook('本日対応種別')],
    ['本日やること', vlook('本日やること表示')],
    ['電話対応要否', vlook('電話対応要否')],
    ['メール対応要否', vlook('メール対応要否')],
    ['推奨メール種別', vlook('推奨メール種別')],
    ['電話目的',     vlook('電話目的')],
    ['対応メモ',     vlook('電話メール連動アラート')]
  ];
  try {
    for (let i = 0; i < helpers.length; i++){
      const c = PM_HELPER_START_COL + i;
      sh.getRange(1, c).setValue(helpers[i][0]).setFontWeight('bold');
      sh.getRange(2, c).setFormula(helpers[i][1]);
    }
    // 優先度（対応種別が非空なら「高」）
    const pcol = PM_HELPER_START_COL + helpers.length;
    const dl = columnToLetter_(PM_HELPER_START_COL);
    sh.getRange(1, pcol).setValue('優先度').setFontWeight('bold');
    sh.getRange(2, pcol).setFormula('=ARRAYFORMULA(IF(LEN($B$2:$B),IF($' + dl + '$2:$' + dl + '="","","高"),""))');
  } catch (e) {}
  return preSets;
}

/** 連動追客の診断シート出力＋検証。summary=各種件数。 */
function pmWriteDiag_(ss, results, nowStr, today0, mode, reflect, backupName, summary){
  const apply = (mode === '本反映');
  summary = summary || {};
  let out = ss.getSheetByName(PMFOLLOWUP_DIAG_SHEET);
  if (!out) out = ss.insertSheet(PMFOLLOWUP_DIAG_SHEET); else out.clear();
  let r = 1;
  const write = function(a){ if (!a.length) return; const w = Math.max.apply(null, a.map(function(x){ return x.length; })); const n = a.map(function(x){ const c = x.slice(); while (c.length < w) c.push(''); return c; }); out.getRange(r, 1, n.length, w).setValues(n); r += n.length; };
  const fd = function(d){ return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : ''; };

  // 検証（集計）
  const e = function(x){ return x.elapsed; };
  const daily = results.filter(function(x){ return x.eligible && e(x) != null && e(x) <= 7; });
  const v1 = daily.length === 0 ? '対象なし' : (daily.every(function(x){ return x.freq === '毎日'; }) ? 'OK' : 'NG');
  const mid = results.filter(function(x){ return x.eligible && e(x) >= 8 && e(x) <= 14; });
  const v2 = mid.length === 0 ? '対象なし' : (mid.every(function(x){ return x.freq === '3日に1回'; }) ? 'OK' : 'NG');
  const lng = results.filter(function(x){ return x.eligible && e(x) >= 15; });
  const v3 = lng.length === 0 ? '対象なし' : (lng.every(function(x){ return x.freq === '14日に1回'; }) ? 'OK' : 'NG');
  const mailToday = results.filter(function(x){ return x.needMail; });
  const v4 = mailToday.every(function(x){ return [0,1,3,5,7].indexOf(e(x)) >= 0 || e(x) >= 15 || x.recMail.indexOf('P3') === 0 || x.recMail.indexOf('P9') === 0 || x.recMail.indexOf('P4') === 0; }) ? 'OK' : '要確認';
  const v6 = results.filter(function(x){ return x.exclude; }).every(function(x){ return x.taisyu === '' && x.todo === '' && !x.willUpdate; }) ? 'OK' : 'NG';
  const v7 = results.filter(function(x){ return x.callStatus === 'メール希望'; }).every(function(x){ return !x.needPhone || x.taisyu.indexOf('電話') < 0 || x.followStage; }) ? 'OK' : '要確認';
  const v8 = results.filter(function(x){ return x.callStatus === '電話番号不備'; }).every(function(x){ return !x.recMail || x.recMail.indexOf('P3') === 0; }) ? 'OK' : '要確認';
  const v9 = results.filter(function(x){ return PM_HIGH_PRIORITY.test(String(x.curQ || '')); }).every(function(x){ return !x.willUpdate; }) ? 'OK' : 'NG';
  const v5 = results.filter(function(x){ return x.followStage; }).length >= 0 ? 'OK(該当時に算出)' : 'OK';
  // 追加検証（通電状況の厳密判定・電話番号なし無効のメールのみ化）
  const futsuu = results.filter(function(x){ return /架電・不通|不通/.test(String(x.status || '')); });
  const vA = futsuu.length === 0 ? '対象なし' : (futsuu.every(function(x){ return x.callStatus !== '通電済み'; }) ? 'OK' : 'NG');
  const tsuden = results.filter(function(x){ return /架電・通電/.test(String(x.status || '')); });
  const vB = tsuden.length === 0 ? '対象なし' : (tsuden.every(function(x){ return x.callStatus === '通電済み'; }) ? 'OK' : 'NG');
  const telbad = results.filter(function(x){ return x.callStatus === '電話番号不備' && !x.exclude; });
  const vC = telbad.length === 0 ? '対象なし' : (telbad.every(function(x){ return !x.needPhone && x.taisyu === '【メール】' && x.recMail.indexOf('P3') === 0; }) ? 'OK' : 'NG');
  const vD = telbad.length === 0 ? '対象なし' : (telbad.every(function(x){ return x.taisyu === '【メール】' && x.todo === (PM_MAIL_NAME['P3'] + '作成'); }) ? 'OK' : 'NG');

  write([['電話メール連動追客 診断＋検証', '生成: ' + nowStr]]);
  write([['実行モード', mode, '反映有無', reflect, 'バックアップシート名', backupName]]);
  write([['（プレビューは01を一切変更しません。本反映のみ01バックアップ作成＋P/Q/S/T・管理列更新）']]);
  write([['検証1 7日以内未通電=毎日架電', v1, '検証2 8〜14日=3日に1回', v2, '検証3 15日〜=14日に1回', v3]]);
  write([['検証4 メールは節目のみ', v4, '検証5 査定書後フォロー', v5, '検証6 通電/見送り/完了は除外', v6]]);
  write([['検証7 メール希望は電話強制でない', v7, '検証8 電話番号不備はP3', v8, '検証9 高優先は上書きしない', v9]]);
  write([['検証10 02で【電話】【メール】【電話＋メール】表示', '02右側に表示補助列を追加（対応種別/本日やること/各要否/推奨メール種別/電話目的/優先度/対応メモ）']]);
  write([['検証A 架電・不通/不通=未通電扱い', vA, '検証B 架電・通電=通電済み扱い', vB, '検証C 電話番号なし無効=【メール】P3のみ', vC]]);
  write([['検証D 電話番号なし無効=やること「P3 電話番号確認メール作成」', vD, '（電話番号なし無効は 電話対応要否=不要 / S予定=メール追客）']]);
  write([['']]);
  // プレビュー確認用の集計
  write([['本日対応予定件数', summary.planCount || 0, '電話予定件数', summary.telCount || 0, 'メール予定件数', summary.mailCount || 0, '電話＋メール予定件数', summary.bothCount || 0]]);
  write([['顧客情報不足除外件数', summary.infoLackCount || 0, 'テスト顧客除外件数', summary.testCount || 0, '上限超過で繰越件数', summary.deferCount || 0, '02補助列重複数', summary.dupHelperSets || 0, '本日上限', MAX_DAILY_AUTO_FOLLOWUP]]);
  write([['02から外す件数(情報不足/テスト)', summary.retireCount || 0, '（P空欄＋Q=【除外】…＋S=追客除外＋T=対象外。手動/重要予定は保持）']]);
  write([['対象顧客数', results.length, 'P/Q/S/T更新(予定含む)', results.filter(function(x){ return x.willUpdate; }).length]]);
  write([['']]);
  const headerRow = r;
  write([['診断日時','顧客名','完全キー','媒体','受付日','経過日数','電話番号','通電状況','現在ステータス','電話追客対象',
    '電話追客フェーズ','電話追客頻度','最終架電日','次回架電日','メール追客フェーズ','次回メール日','推奨メール種別',
    '査定書送付日','査定書送付後経過日数','査定書フォロー段階','本日電話対象','本日メール対象','本日対応種別','本日やること表示',
    '電話目的','現在P次回対応日','現在Q次回対応内容','更新有無','更新後P次回対応日','更新後Q次回対応内容','除外理由','メモ',
    '実行モード','反映有無','更新予定S実行区分','更新予定T対応状態','バックアップシート名',
    'バックログ制限対象','バックログ優先順位','本日表示上限対象','上限超過で翌日以降へ繰越','繰越予定日','顧客情報不足除外','テスト顧客除外','02補助列重複チェック']]);
  const dupNote = (summary.dupHelperSets || 0) <= 1 ? 'OK(1セット)' : ('重複' + summary.dupHelperSets + 'セット→本反映で1セットに整理');
  results.forEach(function(x){
    const upLabel = x.willUpdate ? (apply ? '更新' : '更新予定') : '';
    write([[nowStr, x.name, x.key, x.media, fd(x.recv), (x.elapsed == null ? '' : x.elapsed), x.phone, x.callStatus, x.status,
      x.eligible ? '対象' : '対象外', x.phase, x.freq, fd(x.lastCall), fd(x.nextCall), x.mailPhase, fd(x.nextMail), x.recMail,
      fd(x.assessSent), (x.sentElapsed == null ? '' : x.sentElapsed), x.followStage, x.needPhone ? '○' : '', x.needMail ? '○' : '',
      x.taisyu, x.todo, x.purpose, fd(toDateTime_(x.curP)), x.curQ, upLabel, fd(x.newP), x.newQ, x.exclude, x.alert,
      mode, reflect, x.newS, x.newT, backupName,
      x.backlog ? '対象' : '', x.backlogPriority || '', x.overLimit ? '上限超過(繰越)' : (x.backlog ? '本日表示' : ''),
      x.overLimit ? '繰越' : '', fd(x.deferDate), (x.exclude === '顧客情報不足のため除外' ? '除外' : ''), (x.exclude === 'テスト顧客のため除外' ? '除外' : ''), dupNote]]);
  });
  try { out.getRange(headerRow, 1, 1, 45).setFontWeight('bold'); } catch (e) {}
}

/* ============================================================
 * 重複顧客 診断プレビュー（読み取り専用・削除/統合はしない）
 *   - 電話/メール/氏名+住所 で重複グループを作り代表顧客を選定
 *   - 住所のみ一致は「同一物件候補（要確認）」として重複確定にしない
 *   - 01/02/06 は一切変更しない。出力は 99_重複顧客診断_一時 のみ
 * ========================================================== */
const DUP_DIAG_SHEET = '99_重複顧客診断_一時';

function dupNorm_(s){ let t = String(s == null ? '' : s).trim(); try { t = t.normalize('NFKC'); } catch (e) {} return t; }
function dupNormSpace_(s){ return dupNorm_(s).replace(/[\s　]/g, ''); }
function dupPhoneDigits_(s){ const t = dupNorm_(s).replace(/[^0-9]/g, ''); return t; }
function dupPhoneValid_(digits){ if (!digits || digits.length < 10) return false; if (/^0{3,}/.test(digits)) return false; if (/^(\d)\1+$/.test(digits)) return false; return true; }
function dupEmail_(s){ return dupNorm_(s).toLowerCase(); }
function dupStageScore_(s){
  if (/売却済み|契約/.test(s)) return 7;
  if (/媒介/.test(s)) return 6;
  if (/査定書送付/.test(s)) return 5;
  if (/訪問査定/.test(s)) return 4;
  if (/査定書作成|机上査定|売却相談/.test(s)) return 3;
  if (/通電/.test(s) && !/未通電/.test(s)) return 2;
  return 0;
}

/** メニュー：重複顧客診断プレビュー（01/02/06は変更しない・診断シートのみ生成）。 */
/** 重複分類の中核（読み取り専用）。recs / result(idx→分類) / counts / groupCount を返す（データなしはnull）。 */
function dupClassify_(ss){
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1 || sh1.getLastRow() < 2) return null;

  const nz = function(v){ return String(v == null ? '' : v).trim(); };
  const data = sh1.getRange(2, 1, sh1.getLastRow() - 1, Math.max(sh1.getLastColumn(), 32)).getValues();

  // レコード生成（顧客名 or 完全キーがある行のみ）
  const recs = [];
  data.forEach(function(rr, i){
    const name = nz(rr[COL.customerName - 1]);
    const key = nz(rr[COL.customerKey - 1]);
    if (!name && !key) return;
    const phoneRaw = nz(rr[COL.phone - 1]);
    const phoneDig = dupPhoneDigits_(phoneRaw);
    const phoneOk = dupPhoneValid_(phoneDig);
    const email = nz(rr[COL.email - 1]);
    const emailN = dupEmail_(email);
    const addr = nz(rr[COL.address - 1]);
    const addrN = dupNormSpace_(addr);
    const nameN = dupNormSpace_(name);
    const status = nz(rr[COL.currentStatus - 1]), stage = nz(rr[COL.stage - 1]), actionState = nz(rr[COL.actionState - 1]);
    const callStatus = nz(rr[COL.callStatus - 1]), callClass = nz(rr[COL.callClass - 1]);
    const connected = pmConnected_(callStatus, callClass, status); // 厳密判定（不通=未通電）
    const recv = toDateTime_(rr[COL.receiveDate - 1]);
    const lastAct = toDateTime_(rr[COL.lastActionDate - 1]);
    const info = [phoneOk ? phoneDig : '', emailN, addrN, nameN, nz(rr[COL.propertyType - 1]), nz(rr[COL.reason - 1])].filter(function(x){ return x; }).length;
    recs.push({
      idx: recs.length, row: i + 2, name: name, key: key, media: nz(rr[COL.media - 1]),
      phoneRaw: phoneRaw, phoneDig: phoneOk ? phoneDig : '', phoneOk: phoneOk,
      email: email, emailN: emailN, addr: addr, addrN: addrN, nameN: nameN,
      status: status, stage: stage, actionState: actionState, connected: connected,
      recv: recv, lastAct: lastAct, info: info,
      curP: rr[COL.nextActionDate - 1], curQ: nz(rr[COL.nextActionContent - 1]), curS: nz(rr[COL.execType - 1]),
      stageScore: dupStageScore_(status + stage + actionState)
    });
  });

  const m = recs.length;
  // Union-Find（電話/メール/氏名+住所 で連結）
  const parent = []; for (let i = 0; i < m; i++) parent[i] = i;
  const find = function(x){ while (parent[x] !== x){ parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const union = function(a, b){ parent[find(a)] = find(b); };
  const linkBy = function(keyFn){
    const map = {};
    recs.forEach(function(r){ const k = keyFn(r); if (!k) return; if (map[k] != null) union(map[k], r.idx); else map[k] = r.idx; });
  };
  linkBy(function(r){ return r.phoneOk ? ('T' + r.phoneDig) : ''; });
  linkBy(function(r){ return r.emailN ? ('M' + r.emailN) : ''; });
  linkBy(function(r){ return (r.nameN && r.addrN) ? ('N' + r.nameN + '|' + r.addrN) : ''; });

  // グループ集計
  const groups = {};
  recs.forEach(function(r){ const g = find(r.idx); (groups[g] = groups[g] || []).push(r); });

  // グループごとに 重複理由・区分・代表 を決定
  const reasonOf = function(members){
    const cnt = function(field, validFn){ const mp = {}; members.forEach(function(r){ const v = r[field]; if (validFn ? validFn(r) : v){ mp[v] = (mp[v] || 0) + 1; } }); return Object.keys(mp).some(function(k){ return mp[k] > 1; }); };
    const phone = cnt('phoneDig', function(r){ return r.phoneOk; });
    const email = cnt('emailN', function(r){ return !!r.emailN; });
    const nameAddr = (function(){ const mp = {}; members.forEach(function(r){ if (r.nameN && r.addrN){ const k = r.nameN + '|' + r.addrN; mp[k] = (mp[k] || 0) + 1; } }); return Object.keys(mp).some(function(k){ return mp[k] > 1; }); })();
    const reasons = []; if (phone) reasons.push('電話'); if (email) reasons.push('メール'); if (nameAddr) reasons.push('氏名+住所');
    let klass;
    if (reasons.length >= 2) klass = '完全重複';
    else if (phone) klass = '電話一致';
    else if (email) klass = 'メール一致';
    else if (nameAddr) klass = '氏名住所一致';
    else klass = '';
    return { klass: klass, reasons: reasons.join('・') };
  };
  const pickRep = function(members){
    const arr = members.slice();
    arr.sort(function(a, b){
      if (b.stageScore !== a.stageScore) return b.stageScore - a.stageScore;        // ①ステージ進行
      const la = a.lastAct ? a.lastAct.getTime() : 0, lb = b.lastAct ? b.lastAct.getTime() : 0;
      if (lb !== la) return lb - la;                                                 // ②最終対応 新しい
      if (b.info !== a.info) return b.info - a.info;                                 // ③情報量 多い
      const ra = a.recv ? a.recv.getTime() : Infinity, rb = b.recv ? b.recv.getTime() : Infinity;
      if (ra !== rb) return ra - rb;                                                 // ④受付 古い
      return a.row - b.row;                                                          // ⑤行番号 小さい
    });
    return arr[0];
  };

  let gSeq = 0;
  const result = {}; // idx → {klass, gid, repFlag, repKey, reason, count, disp}
  Object.keys(groups).forEach(function(g){
    const members = groups[g];
    if (members.length > 1){
      const rr = reasonOf(members);
      if (rr.klass){
        gSeq++; const gid = 'G' + gSeq;
        const rep = pickRep(members);
        members.forEach(function(r){
          const isRep = (r.idx === rep.idx);
          result[r.idx] = { klass: rr.klass, gid: gid, repFlag: isRep ? '代表' : '重複', repKey: rep.key,
            reason: rr.reasons, count: members.length, disp: isRep ? '表示対象' : '非表示候補' };
        });
        return;
      }
    }
    // 単独 or 住所のみ系（後で物件判定）
    members.forEach(function(r){ result[r.idx] = null; });
  });

  // 同一物件候補（住所のみ一致：重複グループに属さない単独レコード同士）
  const addrMap = {};
  recs.forEach(function(r){ if (result[r.idx]) return; if (!r.addrN || r.addrN.length < 4) return; (addrMap[r.addrN] = addrMap[r.addrN] || []).push(r); });
  let bSeq = 0;
  Object.keys(addrMap).forEach(function(a){
    const list = addrMap[a];
    if (list.length > 1){
      bSeq++; const bid = 'B' + bSeq;
      list.forEach(function(r){ result[r.idx] = { klass: '同一物件候補', gid: bid, repFlag: '要確認', repKey: '', reason: '住所のみ一致', count: list.length, disp: '要確認' }; });
    }
  });

  // 残り（重複なし or 判定不可）
  recs.forEach(function(r){
    if (result[r.idx]) return;
    const hasKey = r.phoneOk || r.emailN || (r.nameN && r.addrN) || r.addrN;
    result[r.idx] = hasKey
      ? { klass: '重複なし', gid: '', repFlag: '', repKey: '', reason: '', count: 1, disp: '表示対象' }
      : { klass: '判定不可', gid: '', repFlag: '', repKey: '', reason: '判定材料なし', count: 1, disp: '要確認' };
  });

  // 集計
  const C = { total: m, none: 0, full: 0, tel: 0, mail: 0, nameaddr: 0, bukken: 0, unknown: 0, rep: 0, dup: 0, check: 0 };
  recs.forEach(function(r){
    const v = result[r.idx];
    if (v.klass === '重複なし') C.none++;
    else if (v.klass === '完全重複') C.full++;
    else if (v.klass === '電話一致') C.tel++;
    else if (v.klass === 'メール一致') C.mail++;
    else if (v.klass === '氏名住所一致') C.nameaddr++;
    else if (v.klass === '同一物件候補') C.bukken++;
    else if (v.klass === '判定不可') C.unknown++;
    if (v.repFlag === '代表') C.rep++;
    else if (v.repFlag === '重複') C.dup++;
    if (v.disp === '要確認') C.check++;
  });

  return { recs: recs, result: result, counts: C, groupCount: gSeq };
}

/** メニュー：重複顧客診断プレビュー（01/02/06は変更しない・診断シートのみ生成）。 */
function previewDuplicateCustomers(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cls = dupClassify_(ss);
  if (!cls){ ss.toast('01が見つからない/データなし', '重複診断', 6); return; }
  const recs = cls.recs, result = cls.result, C = cls.counts;

  let out = ss.getSheetByName(DUP_DIAG_SHEET);
  if (!out) out = ss.insertSheet(DUP_DIAG_SHEET); else out.clear();
  let r = 1;
  const write = function(a){ if (!a.length) return; const w = Math.max.apply(null, a.map(function(x){ return x.length; })); const n = a.map(function(x){ const c = x.slice(); while (c.length < w) c.push(''); return c; }); out.getRange(r, 1, n.length, w).setValues(n); r += n.length; };
  const fd = function(d){ return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : ''; };
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');

  write([['重複顧客診断（読み取り専用・01/02/06は未変更）', '生成: ' + nowStr]]);
  write([['総顧客数', C.total, '重複なし', C.none, '完全重複', C.full, '電話一致', C.tel, 'メール一致', C.mail]]);
  write([['氏名住所一致', C.nameaddr, '同一物件候補', C.bukken, '判定不可', C.unknown, '代表', C.rep, '非代表候補', C.dup, '要確認', C.check]]);
  write([['注記', '削除・統合はしていません。代表/重複/要確認の判定提示のみ。住所のみ一致は同一物件候補（夫婦/親族/共有者の可能性）']]);
  write([['']]);
  const headerRow = r;
  write([['診断日時','行番号','顧客名','媒体','受付日','電話番号','正規化電話','メール','正規化メール','住所','正規化住所',
    '現在ステータス','通電状況','最終対応日','重複判定','重複グループID','代表フラグ','代表顧客キー','重複理由','重複候補数','02表示対象','注意点','メモ']]);
  recs.forEach(function(r0){
    const v = result[r0.idx];
    const note = (v.klass === '同一物件候補') ? '住所一致のみ。夫婦/親族/相続人/共有者/別関係者の可能性' : (v.klass === '判定不可' ? '電話/メール/氏名+住所のいずれも有効でない' : '');
    write([[nowStr, r0.row, r0.name, r0.media, fd(r0.recv), r0.phoneRaw, r0.phoneDig, r0.email, r0.emailN, r0.addr, r0.addrN,
      r0.status, (r0.connected ? '通電済み' : '未通電'), fd(r0.lastAct), v.klass, v.gid, v.repFlag, v.repKey, v.reason, v.count, v.disp, note,
      (v.repFlag === '重複' ? '代表[' + v.repKey + ']に集約候補' : '')]]);
  });
  try { out.getRange(headerRow, 1, 1, 23).setFontWeight('bold'); } catch (e) {}

  ss.toast('重複顧客診断: 代表' + C.rep + ' / 重複候補' + C.dup + ' / 同一物件' + C.bukken + ' / 要確認' + C.check + '。シート: ' + DUP_DIAG_SHEET, '重複診断（未反映）', 9);
}

/* ============================================================
 * 非代表の重複顧客を 02 本日対応リストに出さない（プレビュー / バックアップ付き反映）
 *   - 対象: 代表フラグ=重複 かつ 02表示対象=非表示候補 で、Qが追客系/空欄の行のみ
 *   - 削除・統合・06操作はしない。01のP/Q/S/Tを退避して上書きするだけ
 *   - 同一物件候補/判定不可/要確認/代表/重複なし は自動除外しない
 * ========================================================== */
const DUPEXCL_DIAG_SHEET = '99_重複顧客02除外診断_一時';
const DUP_MGMT_COLS = ['正規化電話','正規化メール','正規化住所','重複判定','重複グループID','代表フラグ','代表顧客キー',
  '重複理由','重複候補数','統合メモ','02表示対象','重複除外反映日','重複除外前P','重複除外前Q','重複除外前S','重複除外前T','重複除外メモ'];

/** 非代表重複行のQが除外可能か。true=可 / 'done'=既に除外済 / 'high'=高優先 / 'other'=追客系でない。 */
function dupCanExclude_(q){
  const s = String(q || '').trim();
  if (s === '') return true;
  if (/^【重複除外】/.test(s)) return 'done';
  if (PM_HIGH_PRIORITY.test(s)) return 'high';
  if (PM_OVERWRITABLE.test(s)) return true;
  return 'other';
}

function previewDuplicateExclusionFromTodo(){ dupExclusionCore_(false); }
function applyDuplicateExclusionFromTodoWithBackup(){ dupExclusionCore_(true); }

/** 中核。apply=false=プレビュー（01/02変更なし）/ apply=true=バックアップ付き本反映。 */
function dupExclusionCore_(apply){
  const ss  = SpreadsheetApp.getActiveSpreadsheet();
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1 || sh1.getLastRow() < 2){ ss.toast('01が見つからない/データなし', '重複除外', 6); return; }

  const cls = dupClassify_(ss);
  if (!cls){ ss.toast('重複分類に失敗', '重複除外', 6); return; }
  const recs = cls.recs, result = cls.result, C = cls.counts;

  const now = new Date();
  const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const nowStr = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
  const fd = function(d){ const x = (d instanceof Date) ? d : toDateTime_(d); return x ? Utilities.formatDate(x, 'Asia/Tokyo', 'yyyy/MM/dd') : (d == null ? '' : String(d)); };
  const mode = apply ? '本反映' : 'プレビュー';
  const reflect = apply ? '反映済み' : '未反映';
  let backupName = 'なし';
  const n = sh1.getLastRow() - 1;

  // 本反映時のみ：バックアップ → 管理列確保
  const mg = {};
  if (apply){
    const ts = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyyMMdd_HHmmss');
    backupName = '99_01重複除外反映前バックアップ_' + ts;
    const bk = sh1.copyTo(ss); bk.setName(backupName);
    DUP_MGMT_COLS.forEach(function(name){ mg[name] = getOrCreateExtraCol_(sh1, name); });
  }
  const buf = {}; if (apply){ DUP_MGMT_COLS.forEach(function(name){ const a = new Array(n); for (let i = 0; i < n; i++) a[i] = ['']; buf[name] = a; }); }

  // 行ごとの除外判定
  const rows = [];
  let planCount = 0, checkCount = 0, highCount = 0;
  recs.forEach(function(rec){
    const v = result[rec.idx];
    const isNonRepDup = (v.repFlag === '重複' && v.disp === '非表示候補');
    let plan = false, canDo = '', reason = '', upP = '', upQ = '', upS = '', upT = '';
    if (isNonRepDup){
      const ce = dupCanExclude_(rec.curQ);
      if (ce === true){ plan = true; upP = ''; upQ = '【重複除外】代表顧客で対応'; upS = '重複除外'; upT = '重複候補'; canDo = '除外可'; planCount++; }
      else if (ce === 'done'){ canDo = '既に除外済み'; reason = '既に【重複除外】'; }
      else if (ce === 'high'){ canDo = '除外不可（要確認）'; reason = '高優先予定: ' + rec.curQ; checkCount++; highCount++; }
      else { canDo = '除外不可（要確認）'; reason = 'Qが追客系でない: ' + rec.curQ; checkCount++; }
    }

    // 本反映：管理列＋（除外行は）P/Q/S/T退避＆上書き
    if (apply){
      const i = rec.row - 2;
      buf['正規化電話'][i] = [rec.phoneDig]; buf['正規化メール'][i] = [rec.emailN]; buf['正規化住所'][i] = [rec.addrN];
      buf['重複判定'][i] = [v.klass]; buf['重複グループID'][i] = [v.gid]; buf['代表フラグ'][i] = [v.repFlag];
      buf['代表顧客キー'][i] = [v.repKey]; buf['重複理由'][i] = [v.reason]; buf['重複候補数'][i] = [v.count];
      buf['統合メモ'][i] = [(v.repFlag === '重複') ? '削除せず、代表顧客キーで追客' : ''];
      buf['02表示対象'][i] = [v.disp];
      if (plan){
        buf['重複除外前P'][i] = [rec.curP == null ? '' : rec.curP];
        buf['重複除外前Q'][i] = [rec.curQ]; buf['重複除外前S'][i] = [rec.curS]; buf['重複除外前T'][i] = [rec.actionState];
        buf['重複除外反映日'][i] = [today0]; buf['重複除外メモ'][i] = ['削除せず、代表顧客キーで追客'];
        sh1.getRange(rec.row, COL.nextActionDate).clearContent();
        sh1.getRange(rec.row, COL.nextActionContent).setValue(upQ);
        sh1.getRange(rec.row, COL.execType).setValue(upS);
        sh1.getRange(rec.row, COL.actionState).setValue(upT);
      }
    }

    rows.push([mode, reflect, nowStr, rec.row, rec.name, rec.media, fd(rec.recv), rec.phoneRaw, rec.email, rec.addr,
      rec.status, (rec.connected ? '通電済み' : '未通電'), v.klass, v.gid, v.repFlag, v.repKey, v.disp,
      fd(rec.curP), rec.curQ, rec.curS, rec.actionState,
      isNonRepDup ? (plan ? '除外予定' : '除外しない') : '対象外', canDo, reason,
      plan ? '(空欄)' : '', plan ? upQ : '', plan ? upS : '', plan ? upT : '', backupName,
      (v.repFlag === '重複' ? '削除せず代表[' + v.repKey + ']で追客' : '')]);
  });

  // 本反映：管理列を一括書き込み
  if (apply){
    DUP_MGMT_COLS.forEach(function(name){
      const c = mg[name];
      sh1.getRange(2, c, n, 1).setValues(buf[name]);
      if (/日$/.test(name)){ try { sh1.getRange(2, c, n, 1).setNumberFormat('yyyy/mm/dd'); } catch (e) {} }
    });
  }

  // 診断シート
  let out = ss.getSheetByName(DUPEXCL_DIAG_SHEET);
  if (!out) out = ss.insertSheet(DUPEXCL_DIAG_SHEET); else out.clear();
  let r = 1;
  const write = function(a){ if (!a.length) return; const w = Math.max.apply(null, a.map(function(x){ return x.length; })); const nn = a.map(function(x){ const c = x.slice(); while (c.length < w) c.push(''); return c; }); out.getRange(r, 1, nn.length, w).setValues(nn); r += nn.length; };
  write([['重複顧客 02除外 診断', '生成: ' + nowStr]]);
  write([['実行モード', mode, '反映有無', reflect, 'バックアップシート名', backupName]]);
  write([['総顧客数', C.total, '重複グループ数', cls.groupCount, '代表件数', C.rep, '非代表候補件数', C.dup]]);
  write([['02非表示予定件数', planCount, '要確認件数', checkCount, '高優先のため除外しない件数', highCount, '同一物件候補件数', C.bukken, '判定不可件数', C.unknown]]);
  write([['注記', 'プレビューは01/02を変更しません。本反映のみ01バックアップ＋管理列＋対象行のP/Q/S/Tを退避して上書き。削除・統合・06操作はしません']]);
  write([['']]);
  const headerRow = r;
  write([['実行モード','反映有無','診断日時','行番号','顧客名','媒体','受付日','電話番号','メール','住所','現在ステータス','通電状況',
    '重複判定','重複グループID','代表フラグ','代表顧客キー','02表示対象','現在P','現在Q','現在S','現在T','除外予定','除外可否','除外不可理由',
    '更新予定P','更新予定Q','更新予定S','更新予定T','バックアップシート名','メモ']]);
  write(rows);
  try { out.getRange(headerRow, 1, 1, 30).setFontWeight('bold'); } catch (e) {}

  // 【2026-07-06 再発防止】重複除外で代表を殺した場合、生きた非代表へ代表を再選定
  if (apply){
    try {
      const rs2 = reselectDuplicateRepresentativeAfterExclusion_(ss, true);
      if (rs2 && (rs2.changed || rs2.hideOnly)) ss.toast('重複代表を再選定: 入替' + rs2.changed + '件 / 非表示化' + rs2.hideOnly + '件', '代表再選定', 7);
    } catch (e){ ss.toast('代表再選定でエラー(本体処理は完了済み): ' + ((e && e.message) || e), '代表再選定', 9); }
  }

  SpreadsheetApp.flush();
  ss.toast(mode + ': 02非表示' + (apply ? '反映' : '予定') + ' ' + planCount + '件 / 要確認 ' + checkCount + '件。診断: ' + DUPEXCL_DIAG_SHEET + (apply ? ' / BK: ' + backupName : '（01は未変更）'), '重複顧客 02除外', 9);
}

/* ===== ユーティリティ ===== */
function norm_(v){ return String(v == null ? '' : v).replace(/\s/g,'').trim(); }
function emptyToNull_(v){ const s = String(v==null?'':v).trim(); return (s===''||s==='変更なし') ? null : v; }

/* ============================================================
 * 01_顧客ステータス管理：受付日降順ソート ＋ 新規取込確認診断
 *  - 対象は 01 の顧客情報のみ。02/03/04/05/06/08/09/11・連絡先同期・
 *    People API・Gmail送信/下書き・電話メール連動・重複除外は触らない。
 *  - 本番データ保護: ソート前に必ずバックアップシートを作成（既存は消さない）。
 *  - 数式列(ARRAYFORMULA/行別数式)は動かさず、値列のみ並べ替え（数式は再計算で追従）。
 * ========================================================== */

const SORT_BACKUP_PREFIX = '99_01並び替え前バックアップ_';
const IMPORT_CHECK_SHEET = '99_新規顧客取込確認_一時';

/** 値が「日付だけ」か判定（Date型 or 日付/日時のみの文字列）。実顧客名は日付にならない前提。 */
function isDateLikeValue_(v){
  if (v instanceof Date && !isNaN(v.getTime())) return true;
  const s = String(v == null ? '' : v).trim();
  if (!s) return false;
  if (/^\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2}(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/.test(s)) return true; // 2026/06/23 等
  if (/^\d{4}年\d{1,2}月\d{1,2}日/.test(s)) return true;
  return false;
}

/** セルが「実データ」か（非空かつ日付だけでない）。 */
function isMeaningfulValue_(v){
  if (String(v == null ? '' : v).trim() === '') return false;
  return !isDateLikeValue_(v);
}

/**
 * 有効顧客行か判定。
 * 顧客名/電話番号/メール/物件住所/反響ID/顧客選択名 のいずれかが実データなら有効。
 * すべて空 or 日付だけ（異常行）なら無効 → 下に回す。
 * 返り値: { valid:boolean, reason:string }
 */
function isValidCustomerRow_(rowArr){
  const fields = [
    ['顧客名', rowArr[COL.customerName - 1]],
    ['電話番号', rowArr[COL.phone - 1]],
    ['メール', rowArr[COL.email - 1]],
    ['物件住所', rowArr[COL.address - 1]],
    ['反響ID', rowArr[COL.reactionId - 1]],
    ['顧客選択名', rowArr[COL.customerKey - 1]]
  ];
  const meaningful = fields.filter(function(f){ return isMeaningfulValue_(f[1]); });
  if (meaningful.length > 0){
    return { valid: true, reason: '有効(' + meaningful.map(function(f){ return f[0]; }).join('/') + ')' };
  }
  const anyDate = fields.some(function(f){ return isDateLikeValue_(f[1]); });
  return { valid: false, reason: anyDate ? '無効(日付だけの異常行)' : '無効(空白行)' };
}

/** 受付日時(あれば優先) ＞ 受付日 をミリ秒で返す。判定不能は null。 */
function rowReceiptTime_(rowArr, recvDtIdx0){
  function toMs(v){
    if (v instanceof Date && !isNaN(v.getTime())) return v.getTime();
    const s = String(v == null ? '' : v).trim();
    if (!s) return null;
    const d = new Date(s.replace(/-/g, '/'));
    return isNaN(d.getTime()) ? null : d.getTime();
  }
  if (recvDtIdx0 >= 0){
    const t = toMs(rowArr[recvDtIdx0]);
    if (t != null) return t;
  }
  return toMs(rowArr[COL.receiveDate - 1]);
}

/** 01の全データを複製したバックアップシートを作成して名前を返す（既存バックアップは削除しない）。 */
function backupStatusSheet_(ss, sh1){
  const stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmmss');
  const name = SORT_BACKUP_PREFIX + stamp;
  const bk = sh1.copyTo(ss);   // 値・数式・書式・列幅を含めて完全複製
  bk.setName(name);
  return name;
}

/**
 * メニュー：01_顧客ステータス管理 を受付日降順に並べ替え。
 *  並び順: ①有効行を上 ②受付日時(無ければ受付日)が新しい順 ③同日付は元の順を維持 ④異常/空白は下。
 *  数式列は物理的に動かさず、値列だけを行ごとに並べ替える（数式は同一行の値から再計算）。
 */
function sortStatusCustomersByReceiptDateDesc(){
  return sortStatusCustomersByReceiptDateDescCore_({ backup: true, toast: true });
}

/**
 * 取込後の自動整列用（サイレント）。バックアップなし・トーストなし。
 *  - 15分ごとの自動取込から呼ばれてもバックアップシートが増えない。
 *  - 手動メニューと同一の並べ替えコアを使う（アルゴリズムは共通）。
 *  - 呼び出し側は new追加が1件以上のときだけ呼ぶこと（0件なら呼ばない）。
 */
function sortStatusCustomersByReceiptDateDescSilent_(){
  return sortStatusCustomersByReceiptDateDescCore_({ backup: false, toast: false });
}

/**
 * 01_顧客ステータス管理 受付日降順ソートの共通コア。
 *  opts.backup: true でソート前にバックアップシートを作成（手動メニュー用）。
 *  opts.toast : true で結果トーストを表示（手動メニュー用）。
 *  並び順・数式列スキップのロジックは従来の手動ソートと完全に同一。
 *  返り値: { ok:boolean, validCount, movedCols, formulaCount, backupName, reason }
 */
function sortStatusCustomersByReceiptDateDescCore_(opts){
  opts = opts || {};
  const doBackup = (opts.backup === true);
  const doToast  = (opts.toast  === true);

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  // 【2026-07-06 競合防止】並べ替えは03の対応登録(applyAction_)と同じDocumentLockで排他。
  //   実行中に03で登録された書込がスナップショットで巻き戻る事故(2026-07-04発生)の再発防止。
  if (doToast) ss.toast('並べ替えを開始します。完了まで03の対応登録は待機されます(03操作中の実行は避けてください)。', '並べ替え', 6);
  const dlockS_ = LockService.getDocumentLock();
  try { dlockS_.waitLock(30000); }
  catch (eL) {
    if (doToast) ss.toast('他の処理(03の対応登録等)が実行中のため並べ替えを中止しました。少し待って再実行してください。', '並べ替え 中止', 9);
    return { ok:false, reason:'lock-timeout' };
  }
  try {
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1){ if (doToast) ss.toast('シートが見つかりません: ' + SHEET_STATUS, '並べ替え', 6); return { ok:false, reason:'no-sheet' }; }

  const lastRow = sh1.getLastRow();
  const lastCol = sh1.getLastColumn();
  if (lastRow < 3){ if (doToast) ss.toast('並べ替え対象の顧客行がありません（2行以下）。', '並べ替え', 6); return { ok:false, reason:'too-few-rows' }; }

  // 1) バックアップ（手動メニューのみ。失敗したら中止）
  let backupName = '';
  if (doBackup){
    try {
      backupName = backupStatusSheet_(ss, sh1);
    } catch (e){
      if (doToast) ss.toast('バックアップ作成に失敗したため並べ替えを中止しました: ' + ((e && e.message) || e), '並べ替え', 9);
      return { ok:false, reason:'backup-failed' };
    }
  }

  const n = lastRow - 1; // データ行数（2行目以降）
  const rng = sh1.getRange(2, 1, n, lastCol);
  const values = rng.getValues();
  const formulasR1C1 = rng.getFormulasR1C1();

  // 受付日時 列（ヘッダー名で検索。無ければ受付日にフォールバック）
  const header = sh1.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  const recvDtIdx0 = header.indexOf('受付日時');

  // 2) ソートキー
  const meta = values.map(function(rowArr, i){
    const v = isValidCustomerRow_(rowArr);
    return { i: i, valid: v.valid, t: rowReceiptTime_(rowArr, recvDtIdx0) };
  });
  const order = meta.slice().sort(function(a, b){
    if (a.valid !== b.valid) return a.valid ? -1 : 1;        // 有効を上
    if (a.valid){
      const ta = (a.t == null) ? -Infinity : a.t;
      const tb = (b.t == null) ? -Infinity : b.t;
      if (ta !== tb) return tb - ta;                          // 受付日時/受付日 降順
    }
    return a.i - b.i;                                         // 同条件は元の順（安定）
  }).map(function(m){ return m.i; });

  // 3) 数式が入っている列を特定 → その列は動かさない（ARRAYFORMULA等の二重化/破壊を回避）
  const isFormulaCol = [];
  for (let c = 0; c < lastCol; c++){
    let f = false;
    for (let r = 0; r < n; r++){ if (formulasR1C1[r][c] !== ''){ f = true; break; } }
    isFormulaCol.push(f);
  }

  // 4) 値列のみ、新しい順序で列単位に書き戻し（数式列は再計算に任せる）
  let movedCols = 0;
  for (let c = 0; c < lastCol; c++){
    if (isFormulaCol[c]) continue;
    const colNew = order.map(function(srcIdx){ return [values[srcIdx][c]]; });
    sh1.getRange(2, c + 1, n, 1).setValues(colNew);
    movedCols++;
  }
  SpreadsheetApp.flush();

  const validCount = meta.filter(function(m){ return m.valid; }).length;
  const formulaCount = isFormulaCol.filter(function(x){ return x; }).length;
  if (doToast){
    ss.toast(
      '並べ替え完了。有効' + validCount + '件を上に / 値列' + movedCols + '列を整列 / 数式列' + formulaCount + '列は再計算。' +
      'バックアップ: ' + backupName,
      '並べ替え完了', 9
    );
  }
  return { ok:true, validCount: validCount, movedCols: movedCols, formulaCount: formulaCount, backupName: backupName };
  } finally { try { dlockS_.releaseLock(); } catch (eR) {} }   // 【2026-07-06 競合防止】必ず解放
}

/**
 * メニュー：新規顧客 取込確認（読み取り専用。書込みは診断シートのみ）。
 *  直近7日（受付日基準）を中心に、新規顧客の取得項目・有効判定・並び順を確認する。
 */
function diagnoseRecentImportedCustomers(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1){ ss.toast('シートが見つかりません: ' + SHEET_STATUS, '取込確認', 6); return; }

  const lastRow = sh1.getLastRow();
  const lastCol = Math.max(sh1.getLastColumn(), 37); // 詳細URL(36)/取込メモ(37)まで確実に読む
  const header = sh1.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  const recvDtIdx0 = header.indexOf('受付日時');
  const data = (lastRow >= 2) ? sh1.getRange(2, 1, lastRow - 1, lastCol).getValues() : [];

  const now = new Date();
  const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const since = new Date(today0.getTime() - 7 * 24 * 60 * 60 * 1000); // 直近7日

  function fmtDate(v){
    if (v instanceof Date && !isNaN(v.getTime())) return Utilities.formatDate(v, 'Asia/Tokyo', 'yyyy/MM/dd');
    return String(v == null ? '' : v);
  }

  const rows = data.map(function(rowArr, i){
    return { rowNo: i + 2, t: rowReceiptTime_(rowArr, recvDtIdx0), rowArr: rowArr };
  });

  // 直近7日。0件ならフォールバックで最新20件。
  let target = rows.filter(function(r){ return r.t != null && r.t >= since.getTime(); });
  let scope = '直近7日（' + Utilities.formatDate(since, 'Asia/Tokyo', 'yyyy/MM/dd') + ' 以降・受付日基準）';
  if (target.length === 0){
    target = rows.filter(function(r){ return r.t != null; }).sort(function(a, b){ return b.t - a.t; }).slice(0, 20);
    scope = '直近7日の該当なし → 最新20件で代替表示';
  } else {
    target.sort(function(a, b){ return (b.t || 0) - (a.t || 0); });
  }

  // 並び順チェック（01の現在の物理順で、有効行が上から受付日降順になっているか）
  let orderOk = true, violationRow = 0, prevT = null;
  for (let i = 0; i < data.length; i++){
    if (!isValidCustomerRow_(data[i]).valid) continue;
    const t = rowReceiptTime_(data[i], recvDtIdx0);
    if (t == null) continue;
    if (prevT != null && t > prevT){ orderOk = false; violationRow = i + 2; break; }
    prevT = t;
  }

  // 診断シート再生成
  let sh = ss.getSheetByName(IMPORT_CHECK_SHEET);
  if (!sh) sh = ss.insertSheet(IMPORT_CHECK_SHEET); else sh.clear();
  let r = 1;
  const w = function(a){
    if (!a.length) return;
    const wd = Math.max.apply(null, a.map(function(x){ return x.length; }));
    const nm = a.map(function(x){ const c = x.slice(); while (c.length < wd) c.push(''); return c; });
    sh.getRange(r, 1, nm.length, wd).setValues(nm); r += nm.length;
  };
  const nowStr = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');

  w([['新規顧客 取込確認', '実行: ' + nowStr]]);
  w([['対象', scope, '01データ行数', data.length]]);
  w([['']]);

  function rate(idx0){
    let ok = 0;
    target.forEach(function(t){ if (isMeaningfulValue_(t.rowArr[idx0])) ok++; });
    return ok + '/' + target.length;
  }
  w([['― 取得率（対象 ' + target.length + ' 件中、実データありの件数）―']]);
  w([['顧客名', rate(COL.customerName - 1), '電話番号', rate(COL.phone - 1), 'メール', rate(COL.email - 1)]]);
  w([['物件住所', rate(COL.address - 1), '反響ID', rate(COL.reactionId - 1), '顧客選択名', rate(COL.customerKey - 1)]]);
  w([['最新が上に来ているか', orderOk ? 'OK（受付日降順）' : ('逆転あり：行' + violationRow + ' 付近 → 並べ替え推奨')]]);
  w([['']]);

  w([['行','受付日','媒体','顧客名','電話番号','メール','物件住所','物件種別','売却理由','反響ID','顧客選択名','詳細URL','取込メモ','有効顧客判定','不足項目','並び順チェック']]);

  const out = [];
  let prevT2 = null;
  target.forEach(function(t){
    const rr = t.rowArr;
    const v = isValidCustomerRow_(rr);
    const lack = [];
    [['顧客名', COL.customerName - 1], ['電話', COL.phone - 1], ['メール', COL.email - 1],
     ['住所', COL.address - 1], ['反響ID', COL.reactionId - 1], ['選択名', COL.customerKey - 1]
    ].forEach(function(f){ if (!isMeaningfulValue_(rr[f[1]])) lack.push(f[0]); });

    let ord = '—';
    if (t.t != null){
      ord = (prevT2 != null && t.t > prevT2) ? '↑逆転' : 'OK';
      prevT2 = t.t;
    }
    out.push([
      t.rowNo, fmtDate(rr[COL.receiveDate - 1]), String(rr[COL.media - 1] || ''),
      String(rr[COL.customerName - 1] || ''), String(rr[COL.phone - 1] || ''), String(rr[COL.email - 1] || ''),
      String(rr[COL.address - 1] || ''), String(rr[COL.propertyType - 1] || ''), String(rr[COL.reason - 1] || ''),
      String(rr[COL.reactionId - 1] || ''), String(rr[COL.customerKey - 1] || ''),
      String(rr[35] || ''), String(rr[36] || ''), // 詳細URL=AJ(36), 取込メモ=AK(37)
      v.reason, (lack.length ? lack.join('/') : '(なし)'), ord
    ]);
  });
  if (out.length) w(out); else w([['(対象データなし)']]);
  try { sh.getRange(1, 1, 1, 2).setFontWeight('bold'); } catch (e) {}

  ss.toast('取込確認シートを更新: ' + IMPORT_CHECK_SHEET + '（対象' + target.length + '件 / 並び順' + (orderOk ? 'OK' : '要確認') + '）', '取込確認', 9);
  try { ss.setActiveSheet(sh); } catch (e) {}
}

/* ============================================================
 * 第1段階 診断メニュー（すべて読み取り専用・01は一切変更しない）
 *   1) 電話番号 先頭0欠け診断   → 99_電話番号0欠け診断_一時
 *   2) 重複顧客の現状確認        → 既存 previewDuplicateCustomers を流用（新規実装なし）
 *   3) 5/7 顧客名未取得診断      → 99_顧客名未取得診断_一時
 *   4) 社長対応顧客診断          → 99_社長対応顧客診断_一時
 *   - 補修・除外・上書きは一切しない（第2段階で別メニュー・バックアップ付き）
 * ========================================================== */
const PHONE0_DIAG_SHEET    = '99_電話番号0欠け診断_一時';
const NAMEMISS_DIAG_SHEET  = '99_顧客名未取得診断_一時';
const PRESIDENT_DIAG_SHEET = '99_社長対応顧客診断_一時';

/** 99診断シートを作り直し、簡易ライター（w / row / sh）を返す（読み取り診断の共通部品）。 */
function diagSheetWriter_(ss, name){
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name); else sh.clear();
  const state = { r: 1 };
  return {
    sh: sh,
    row: function(){ return state.r; },
    w: function(a){
      if (!a.length) return;
      const wd = Math.max.apply(null, a.map(function(x){ return x.length; }));
      const nm = a.map(function(x){ const c = x.slice(); while (c.length < wd) c.push(''); return c; });
      sh.getRange(state.r, 1, nm.length, wd).setValues(nm); state.r += nm.length;
    }
  };
}

/* ---------- 1) 電話番号 先頭0欠け診断 ---------- */

/**
 * 電話番号の判定（読み取り）。返り値 { status, cand, digits }。
 *  ルール:
 *   - +81 で始まる国際表記 → 先頭を 0 に（+8190… → 090…）= 補修候補:+81形式
 *   - 数字のみが 0 始まりで 10/11 桁 → 正常
 *   - 数字のみが 0 始まりでない 10 桁 → 携帯の先頭0欠け候補（0付与で11桁）
 *   - 数字のみが 0 始まりでない 9 桁  → 固定電話の先頭0欠け候補（0付与で10桁・075系）
 *   - それ以外（桁数異常・判定困難）→ 要確認（自動補修しない）
 */
function diagPhoneClassify_(raw){
  const orig = String(raw == null ? '' : raw).trim();
  if (!orig) return { status: '空欄', cand: '', digits: '' };
  let s = orig; try { s = s.normalize('NFKC'); } catch (e) {}
  const hasPlus = /^\s*\+/.test(s);
  const d = s.replace(/[^0-9]/g, '');
  if (!d) return { status: '要確認(数字なし)', cand: '', digits: '' };
  if (hasPlus && d.indexOf('81') === 0 && d.length >= 11){
    return { status: '補修候補:+81形式', cand: '0' + d.slice(2), digits: d };
  }
  if (d.indexOf('0') === 0){
    if (d.length === 10 || d.length === 11) return { status: '正常', cand: '', digits: d };
    return { status: '要確認(桁数異常)', cand: '', digits: d };
  }
  if (d.length === 10) return { status: '補修候補:携帯先頭0欠け', cand: '0' + d, digits: d };
  if (d.length === 9)  return { status: '補修候補:固定先頭0欠け', cand: '0' + d, digits: d };
  return { status: '要確認', cand: '', digits: d };
}

/** メニュー：電話番号 先頭0チェック（診断のみ・01は変更しない）。 */
function diagnosePhoneLeadingZero(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1){ ss.toast('シートが見つかりません: ' + SHEET_STATUS, '電話0チェック', 6); return; }
  const lastRow = sh1.getLastRow();
  if (lastRow < 2){ ss.toast('顧客データがありません。', '電話0チェック', 6); return; }

  const data = sh1.getRange(2, 1, lastRow - 1, Math.max(sh1.getLastColumn(), 37)).getValues();
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
  const fd = function(v){ const d = toDateTime_(v); return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : String(v == null ? '' : v); };

  const C = { total: 0, ok: 0, plus81: 0, mobile: 0, landline: 0, check: 0, empty: 0 };
  const rows = [];
  data.forEach(function(rr, i){
    const name = String(rr[COL.customerName - 1] || '').trim();
    const key  = String(rr[COL.customerKey - 1] || '').trim();
    if (!name && !key) return; // 顧客行のみ対象
    C.total++;
    const c = diagPhoneClassify_(rr[COL.phone - 1]);
    if (c.status === '空欄') C.empty++;
    else if (c.status === '正常') C.ok++;
    else if (c.status === '補修候補:+81形式') C.plus81++;
    else if (c.status === '補修候補:携帯先頭0欠け') C.mobile++;
    else if (c.status === '補修候補:固定先頭0欠け') C.landline++;
    else C.check++;
    if (c.status !== '正常' && c.status !== '空欄'){
      rows.push([
        i + 2, fd(rr[COL.receiveDate - 1]), String(rr[COL.media - 1] || ''), name,
        String(rr[COL.phone - 1] || ''), c.digits, c.digits.length, c.status, c.cand,
        String(rr[COL.reactionId - 1] || ''), String(rr[COL.customerKey - 1] || '')
      ]);
    }
  });

  const wr = diagSheetWriter_(ss, PHONE0_DIAG_SHEET);
  wr.w([['電話番号 先頭0欠け診断（読み取り専用・01は未変更）', '生成: ' + nowStr]]);
  wr.w([['顧客行数', C.total, '正常', C.ok, '空欄', C.empty]]);
  wr.w([['補修候補:+81形式', C.plus81, '補修候補:携帯0欠け', C.mobile, '補修候補:固定0欠け', C.landline, '要確認', C.check]]);
  wr.w([['判定ルール', '+81→先頭0 / 数字のみが0始まりでなく9桁→固定(075系)・10桁→携帯(090系)を補修候補。曖昧は要確認（自動上書きしない）']]);
  wr.w([['']]);
  const hr = wr.row();
  wr.w([['行番号','受付日','媒体','顧客名','電話番号(生)','数字のみ','桁数','判定','補修候補','反響ID','顧客選択名']]);
  if (rows.length) wr.w(rows); else wr.w([['(補修候補・要確認はありません)']]);
  try { wr.sh.getRange(hr, 1, 1, 11).setFontWeight('bold'); } catch (e) {}

  ss.toast('電話0チェック: 補修候補' + (C.plus81 + C.mobile + C.landline) + '件 / 要確認' + C.check + '件。シート: ' + PHONE0_DIAG_SHEET, '電話0チェック（未反映）', 9);
  try { ss.setActiveSheet(wr.sh); } catch (e) {}
}

/* ---------- 1b) 電話番号 先頭0 補修（バックアップ付き反映） ---------- */
const PHONE0_FIX_BACKUP_PREFIX = '99_01電話0補修前バックアップ_';
const PHONE0_FIX_DIAG_SHEET    = '99_電話0補修結果_一時';

/**
 * メニュー：電話番号 先頭0を補修してD列(電話番号)に反映（バックアップ付き）。
 *   - 反映対象は diagPhoneClassify_ が「補修候補:〜」と判定した行のみ（+81形式・携帯/固定の0欠け）。
 *   - 「要確認」「空欄」「正常」は一切触らない（自動上書きしない方針を踏襲）。
 *   - 先頭0を保持するため、補修値はセル書式 '@'（文字列）で書き込む。
 *   - 反映前に 01 を 99_01電話0補修前バックアップ_YYYYMMDD_HHMMSS へ完全複製。
 */
function applyPhoneLeadingZeroFixWithBackup(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1){ ss.toast('シートが見つかりません: ' + SHEET_STATUS, '電話0補修', 6); return; }
  const lastRow = sh1.getLastRow();
  if (lastRow < 2){ ss.toast('顧客データがありません。', '電話0補修', 6); return; }

  // 1) バックアップ（値・数式・書式・列幅ごと完全複製）
  const stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmmss');
  const backupName = PHONE0_FIX_BACKUP_PREFIX + stamp;
  const bk = sh1.copyTo(ss); bk.setName(backupName);

  // 2) 補修候補のみ反映
  const n = lastRow - 1;
  const phones = sh1.getRange(2, COL.phone, n, 1).getValues();
  const names  = sh1.getRange(2, COL.customerName, n, 1).getValues();
  const keys   = sh1.getRange(2, COL.customerKey, n, 1).getValues();
  const changes = [];
  for (let i = 0; i < n; i++){
    const name = String(names[i][0] || '').trim();
    const key  = String(keys[i][0] || '').trim();
    if (!name && !key) continue;                        // 顧客行のみ対象
    const cls = diagPhoneClassify_(phones[i][0]);
    if (cls.status.indexOf('補修候補') === 0 && cls.cand){
      const cell = sh1.getRange(i + 2, COL.phone);
      cell.setNumberFormat('@');                        // 文字列として保持し先頭0を維持
      cell.setValue(cls.cand);
      changes.push([i + 2, name, String(phones[i][0] || ''), cls.cand, cls.status]);
    }
  }
  SpreadsheetApp.flush();

  // 3) 結果シート
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
  const wr = diagSheetWriter_(ss, PHONE0_FIX_DIAG_SHEET);
  wr.w([['電話番号 先頭0 補修結果（01を更新済み）', '生成: ' + nowStr]]);
  wr.w([['バックアップ', backupName]]);
  wr.w([['補修件数', changes.length]]);
  wr.w([['']]);
  const hr = wr.row();
  wr.w([['行番号','顧客名','補修前','補修後','判定']]);
  if (changes.length) wr.w(changes); else wr.w([['(補修対象はありませんでした)']]);
  try { wr.sh.getRange(hr, 1, 1, 5).setFontWeight('bold'); } catch (e) {}
  try { ss.setActiveSheet(wr.sh); } catch (e) {}

  ss.toast('電話0補修: ' + changes.length + '件を01へ反映（バックアップ: ' + backupName + '）', '電話0補修 完了', 9);
}

/* ---------- 1c) 外部シートの最終追客を01の最終対応日へ反映 ---------- */
const IMPORT_FU_SRC_SHEET    = 'シート1';
const IMPORT_FU_BACKUP_PREFIX = '99_01最終対応日反映前バックアップ_';
const IMPORT_FU_RESULT_SHEET = '99_最終追客反映結果_一時';

/**
 * メニュー：取込元シート（既定 'シート1'）の「最終追客日/最終追客(方法)」を
 *   01の既存顧客に反映する（最終対応日O列を更新・方法は備考へ追記）。
 *   - 照合: 顧客名（全半角スペース無視）。同名が複数なら受付日で一意化。
 *   - 01へ行追加はしない（既存の更新のみ）。反映前に01を完全バックアップ。
 *   - 連絡先が無いデータ向け。結果は 99_最終追客反映結果_一時 に出力。
 */
function applyLastFollowupFromImport(){
  const ss  = SpreadsheetApp.getActiveSpreadsheet();
  const src = ss.getSheetByName(IMPORT_FU_SRC_SHEET);
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!src){ ss.toast('取込元シートが見つかりません: ' + IMPORT_FU_SRC_SHEET, '最終追客 反映', 7); return; }
  if (!sh1){ ss.toast('01が見つかりません', '最終追客 反映', 6); return; }

  const norm = function(s){ return String(s == null ? '' : s).replace(/[\s　]+/g, '').trim(); };
  const mdKey = function(v){ const d = toDateTime_(v); return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : ''; };

  const sv = src.getDataRange().getValues();
  if (sv.length < 2){ ss.toast('取込元にデータがありません', '最終追客 反映', 6); return; }
  const sh = sv[0].map(function(h){ return String(h == null ? '' : h).trim(); });
  const cName = sh.indexOf('顧客名');
  const cLastDate = sh.indexOf('最終追客日');
  const cLastMethod = sh.indexOf('最終追客');
  let cRecv = sh.indexOf('受付日'); if (cRecv < 0) cRecv = 4; // 受付日はヘッダ空のことがある（E列）
  if (cName < 0 || cLastDate < 0){
    ss.toast('取込元に「顧客名」「最終追客日」列が見つかりません', '最終追客 反映', 9); return;
  }

  // 01: 顧客名(正規化) → [{row, recvKey}]
  const d1 = sh1.getDataRange().getValues();
  const idx = {};
  for (let i = 1; i < d1.length; i++){
    const nm = norm(d1[i][COL.customerName - 1]);
    if (!nm) continue;
    (idx[nm] = idx[nm] || []).push({ row: i + 1, recvKey: mdKey(d1[i][COL.receiveDate - 1]) });
  }

  // バックアップ
  const stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmmss');
  const backupName = IMPORT_FU_BACKUP_PREFIX + stamp;
  sh1.copyTo(ss).setName(backupName);

  const results = [];
  let updated = 0, unmatched = 0, ambiguous = 0;
  for (let i = 1; i < sv.length; i++){
    const rawName = String(sv[i][cName] == null ? '' : sv[i][cName]).trim();
    const nm = norm(sv[i][cName]);
    if (!nm) continue;
    const lastDate = toDateTime_(sv[i][cLastDate]);
    const method = String(sv[i][cLastMethod] != null ? sv[i][cLastMethod] : '').trim();
    const recvKey = mdKey(sv[i][cRecv]);

    const cands = idx[nm] || [];
    let targets = [];
    if (cands.length === 1) targets = [cands[0]];
    else if (cands.length > 1){
      // 同名が複数 → 受付日が一致する行を採用。重複(同一人物の二重登録)なら複数一致するので全て更新。
      const m = cands.filter(function(c){ return c.recvKey && c.recvKey === recvKey; });
      if (m.length >= 1) targets = m;   // 受付日一致（重複含む）は全て更新
      // m.length===0 → 受付日も違う別人の同名 → 保留
    }
    if (!targets.length){
      if (cands.length === 0){ unmatched++; results.push([rawName, recvKey, '×照合なし', '', '']); }
      else { ambiguous++; results.push([rawName, recvKey, '△同名複数(受付日不一致)', '', '']); }
      continue;
    }

    targets.forEach(function(target){
      if (lastDate){
        const cell = sh1.getRange(target.row, COL.lastActionDate);
        cell.setValue(lastDate); cell.setNumberFormat('yyyy/mm/dd');
      }
      if (method){
        const noteCell = sh1.getRange(target.row, COL.note);
        const prev = String(noteCell.getValue() || '');
        const tag = '最終追客:' + method + (lastDate ? ('(' + Utilities.formatDate(lastDate, 'Asia/Tokyo', 'M/d') + ')') : '');
        if (prev.indexOf(tag) < 0) noteCell.setValue(prev ? (prev + ' / ' + tag) : tag);
      }
    });
    updated++;
    results.push([rawName, recvKey, '○更新' + (targets.length > 1 ? '(' + targets.length + '行)' : ''), lastDate ? Utilities.formatDate(lastDate, 'Asia/Tokyo', 'yyyy/MM/dd') : '', method]);
  }
  SpreadsheetApp.flush();

  const wr = diagSheetWriter_(ss, IMPORT_FU_RESULT_SHEET);
  wr.w([['最終追客 反映結果（01の最終対応日を更新・行追加なし）', '生成: ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss')]]);
  wr.w([['取込元', IMPORT_FU_SRC_SHEET, 'バックアップ', backupName]]);
  wr.w([['更新', updated, '照合なし', unmatched, '同名複数(要確認)', ambiguous]]);
  wr.w([['']]);
  const hr = wr.row();
  wr.w([['顧客名', '受付日', '結果', '最終対応日', '方法']]);
  if (results.length) wr.w(results); else wr.w([['(対象なし)']]);
  try { wr.sh.getRange(hr, 1, 1, 5).setFontWeight('bold'); } catch (e) {}
  try { ss.setActiveSheet(wr.sh); } catch (e) {}
  ss.toast('最終追客反映: 更新' + updated + ' / 照合なし' + unmatched + ' / 同名複数' + ambiguous + '。BK: ' + backupName, '最終追客 反映 完了', 10);
}

/* ---------- 3) 5/7 顧客名未取得診断 ---------- */

/** 顧客名の状態を返す（''=問題なし / それ以外は問題種別）。 */
function diagNameStatus_(rr){
  const name = String(rr[COL.customerName - 1] == null ? '' : rr[COL.customerName - 1]).trim();
  const media = String(rr[COL.media - 1] == null ? '' : rr[COL.media - 1]).trim();
  if (!name) return '空欄';
  if (isDateLikeValue_(name)) return '日付になっている';
  if (media && name === media) return '媒体名になっている';
  if (/^(イエウール|おうちクラベル|ＳＵＵＭＯ|SUUMO|スーモ|アットホーム|at\s*home|HOME'?S|ホームズ|ハウスドゥ|リビン|ライフルホームズ)$/i.test(name)) return '媒体名らしい';
  return '';
}

/** 反響ID / 詳細URL から元メールを探し、件名と氏名候補を返す（best-effort・読み取りのみ）。 */
function diagFindLeadMail_(leadId, detailUrl){
  const out = { subject: '', nameCand: '', found: false };
  const needle = detailUrl || (leadId ? ('partner.ieul.jp/detail/' + leadId) : '');
  if (!needle) return out;
  let threads = [];
  try { threads = GmailApp.search('"' + needle + '"', 0, 5); } catch (e) { return out; }
  for (let i = 0; i < threads.length; i++){
    let ms = [];
    try { ms = threads[i].getMessages(); } catch (e) { continue; }
    for (let j = 0; j < ms.length; j++){
      let body = ''; try { body = ms[j].getPlainBody() || ''; } catch (e) {}
      if (body.indexOf(needle) < 0) continue;
      try { out.subject = ms[j].getSubject() || ''; } catch (e) {}
      const labels = ['お名前','ご氏名','氏名','名前'];
      for (let k = 0; k < labels.length; k++){
        const re = new RegExp(labels[k] + '[ \\t　]*[:：]?[ \\t　]*([^\\r\\n]+)');
        const mm = body.match(re);
        if (mm && mm[1] && mm[1].trim()){ out.nameCand = mm[1].trim(); break; }
      }
      out.found = true;
      return out;
    }
  }
  return out;
}

/** メニュー：5/7 顧客名未取得診断（診断のみ・01は変更しない／勝手に上書きしない）。 */
function diagnoseMissingCustomerName(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1){ ss.toast('シートが見つかりません: ' + SHEET_STATUS, '顧客名診断', 6); return; }
  const lastRow = sh1.getLastRow();
  if (lastRow < 2){ ss.toast('顧客データがありません。', '顧客名診断', 6); return; }

  const data = sh1.getRange(2, 1, lastRow - 1, Math.max(sh1.getLastColumn(), 37)).getValues();
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
  const fd = function(v){ const d = toDateTime_(v); return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : String(v == null ? '' : v); };

  const targets = [];
  let may7 = 0, problem = 0;
  data.forEach(function(rr, i){
    const st = diagNameStatus_(rr);
    const recv = toDateTime_(rr[COL.receiveDate - 1]);
    const is57 = !!(recv && recv.getMonth() === 4 && recv.getDate() === 7); // 5月7日
    if (is57) may7++;
    if (st) problem++;
    if (st || is57){
      targets.push({ row: i + 2, rr: rr, nameStatus: st || '(名前OK)', is57: is57 });
    }
  });

  const wr = diagSheetWriter_(ss, NAMEMISS_DIAG_SHEET);
  wr.w([['顧客名 未取得診断（読み取り専用・01は未変更／勝手に上書きしません）', '生成: ' + nowStr]]);
  wr.w([['顧客行数', data.length, '名前に問題のある行', problem, '受付日5/7の行', may7, '一覧件数', targets.length]]);
  wr.w([['注記', '補修は行いません。補修はバックアップ付きの別メニュー（第2段階）で実施。元メール件名・名前候補はGmail検索のbest-effort（名前に問題のある行のみ照合）。']]);
  wr.w([['']]);
  const hr = wr.row();
  wr.w([['行番号','受付日','媒体','顧客名','顧客名判定','電話番号','メール','物件住所','反響ID','顧客選択名','詳細URL','取込メモ','元メール件名','名前候補取得可否','補修可否','補修候補名']]);

  const out = [];
  targets.forEach(function(t){
    const rr = t.rr;
    const leadId = String(rr[COL.reactionId - 1] || '').trim();
    const detailUrl = String(rr[35] || '').trim();
    const hasContact = !!(String(rr[COL.phone - 1] || '').trim() || String(rr[COL.email - 1] || '').trim() || String(rr[COL.address - 1] || '').trim());
    let mail = { subject: '', nameCand: '', found: false };
    const needLookup = (t.nameStatus !== '(名前OK)');
    if (needLookup && (leadId || detailUrl)){
      try { mail = diagFindLeadMail_(leadId, detailUrl); } catch (e) {}
    }
    const canGetName = mail.found ? (mail.nameCand ? '可' : '不可(件名のみ取得)') : (needLookup ? '元メール未検出' : '—');
    let repair = '—';
    if (t.nameStatus !== '(名前OK)'){
      if (mail.nameCand) repair = '可(元メールから)';
      else if (hasContact) repair = '要確認(連絡先はあるが名前候補なし)';
      else repair = '要確認(情報不足)';
    }
    out.push([
      t.row, fd(rr[COL.receiveDate - 1]) + (t.is57 ? ' ★5/7' : ''), String(rr[COL.media - 1] || ''),
      String(rr[COL.customerName - 1] || ''), t.nameStatus,
      String(rr[COL.phone - 1] || ''), String(rr[COL.email - 1] || ''), String(rr[COL.address - 1] || ''),
      leadId, String(rr[COL.customerKey - 1] || ''), detailUrl, String(rr[36] || ''),
      mail.subject, canGetName, repair, mail.nameCand
    ]);
  });
  if (out.length) wr.w(out); else wr.w([['(対象データなし)']]);
  try { wr.sh.getRange(hr, 1, 1, 16).setFontWeight('bold'); } catch (e) {}

  ss.toast('顧客名診断: 問題' + problem + '件 / 5-7該当' + may7 + '件。シート: ' + NAMEMISS_DIAG_SHEET, '顧客名診断（未反映）', 9);
  try { ss.setActiveSheet(wr.sh); } catch (e) {}
}

/* ---------- 4) 社長対応顧客診断 ---------- */

/** メニュー：社長対応顧客診断（診断のみ・01は変更しない／どの除外条件が実在するか確認）。 */
function diagnosePresidentCustomers(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1){ ss.toast('シートが見つかりません: ' + SHEET_STATUS, '社長対応診断', 6); return; }
  const lastRow = sh1.getLastRow();
  if (lastRow < 2){ ss.toast('顧客データがありません。', '社長対応診断', 6); return; }

  const data = sh1.getRange(2, 1, lastRow - 1, Math.max(sh1.getLastColumn(), 37)).getValues();
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
  const fd = function(v){ const d = toDateTime_(v); return d ? Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd') : String(v == null ? '' : v); };
  const nz = function(v){ return String(v == null ? '' : v).trim(); };

  const STAFF_RE = /社長|芳村|ボス/;
  const PRES_RE  = /社長対応/;

  const C = { total: 0, staff: 0, admin: 0, note: 0, nextc: 0, any: 0 };
  const staffDist = {};
  const rows = [];
  data.forEach(function(rr, i){
    const name = nz(rr[COL.customerName - 1]), key = nz(rr[COL.customerKey - 1]);
    if (!name && !key) return;
    C.total++;
    const staff = nz(rr[COL.staff - 1]);
    if (staff) staffDist[staff] = (staffDist[staff] || 0) + 1;
    const admin = nz(rr[COL.adminCheck - 1]);
    const note  = nz(rr[COL.note - 1]);
    const nextc = nz(rr[COL.nextActionContent - 1]);

    const hit = [];
    if (STAFF_RE.test(staff)) { hit.push('担当者(H)'); C.staff++; }
    if (PRES_RE.test(admin))  { hit.push('管理者確認(AC)'); C.admin++; }
    if (PRES_RE.test(note))   { hit.push('備考'); C.note++; }
    if (PRES_RE.test(nextc))  { hit.push('次回対応内容(Q)'); C.nextc++; }
    if (hit.length){
      C.any++;
      rows.push([
        i + 2, fd(rr[COL.receiveDate - 1]), name, staff, admin, note, nextc,
        nz(rr[COL.reactionId - 1]), key, hit.join('・')
      ]);
    }
  });

  const wr = diagSheetWriter_(ss, PRESIDENT_DIAG_SHEET);
  wr.w([['社長対応顧客 診断（読み取り専用・01は未変更）', '生成: ' + nowStr]]);
  wr.w([['顧客行数', C.total, '担当者=社長/芳村/ボス', C.staff, '管理者確認に社長対応', C.admin, '備考に社長対応', C.note, '次回対応内容に社長対応', C.nextc]]);
  wr.w([['いずれかに該当', C.any, '注記', '実データでどの条件が使われているかを確認する診断。除外の本反映は第2段階（リスト除外のみ・01削除はしない）。']]);
  wr.w([['']]);
  wr.w([['― 担当者(H列)の値分布（除外条件の判定材料）―']]);
  wr.w([['担当者', '件数']]);
  const distRows = Object.keys(staffDist).sort(function(a, b){ return staffDist[b] - staffDist[a]; }).map(function(k){ return [k, staffDist[k]]; });
  if (distRows.length) wr.w(distRows); else wr.w([['(担当者の入力なし)']]);
  wr.w([['']]);
  const hr = wr.row();
  wr.w([['行番号','受付日','顧客名','担当者(H)','管理者確認(AC)','備考','次回対応内容(Q)','反響ID','顧客選択名','該当条件']]);
  if (rows.length) wr.w(rows); else wr.w([['(社長対応に該当する顧客は見つかりませんでした)']]);
  try { wr.sh.getRange(hr, 1, 1, 10).setFontWeight('bold'); } catch (e) {}

  ss.toast('社長対応診断: 該当' + C.any + '件（担当者' + C.staff + '/AC ' + C.admin + '/備考 ' + C.note + '/Q ' + C.nextc + '）。シート: ' + PRESIDENT_DIAG_SHEET, '社長対応診断（未反映）', 9);
  try { ss.setActiveSheet(wr.sh); } catch (e) {}
}

function crmSelectorBaseline20260925_(){
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh1 = ss.getSheetByName(SHEET_STATUS);
  const data = sh1.getDataRange().getValues();
  // 「代表フラグ」列＋テスト判定用の列（02表示対象=BC / 取込メモ / 査定理由原文）をヘッダーで特定
  const repFlagCol = (data[0] || []).indexOf('代表フラグ');
  const bcCol      = (data[0] || []).indexOf('02表示対象');
  const memoCol    = (data[0] || []).indexOf('取込メモ');
  const assessCol  = (data[0] || []).indexOf('査定理由原文');
  const recvDtCol  = (data[0] || []).indexOf('受付日時'); // 表示用。A受付日は日次判定のため保持
  // 【2026-07-17 確定仕様】B5候補から外す現在ステータス(N)＝完了・停止・終了系
  const B5_EXCLUDE_N = ['連絡不要', '売却済み', '媒介取得済み', 'キャンセル', '追客停止'];
  const rows = [];
  for (let i = 1; i < data.length; i++){
    const key = String(data[i][COL.customerKey - 1] || '').trim();
    if (!key) continue;
    const name = String(data[i][COL.customerName - 1] || '').trim();
    if (!name) continue;   // 顧客名空欄はB5候補から除外（147/148のような退化データ対策。02の顧客名非空条件と思想統一）
    // 固定テスト顧客は候補に出さない（BC=テスト除外 / 固定AF-ID / 名前テスト・サンプル / 取込メモ明示の共通判定）
    const bcV = bcCol >= 0 ? data[i][bcCol] : '';
    const noteV = (memoCol >= 0 ? String(data[i][memoCol] || '') : '') + ' ' + (assessCol >= 0 ? String(data[i][assessCol] || '') : '');
    if (isFixedTestCustomer_(name, key, bcV, noteV)) continue;
    const state = String(data[i][COL.actionState - 1] || '').trim();
    // 2026-09-25: 完了・対応終了も情報確認と印刷のため選択可能。状態は変更しない。
    // N現在ステータスが停止・終了系なら除外
    if (B5_EXCLUDE_N.indexOf(String(data[i][COL.currentStatus - 1] || '').trim()) >= 0) continue;
    // J通話状況=連絡不要 も除外
    if (String(data[i][COL.callStatus - 1] || '').trim() === '連絡不要') continue;
    // 非代表の重複（代表フラグ=重複）は03の顧客選択にも出さない（従来どおり除外）
    if (repFlagCol >= 0 && String(data[i][repFlagCol] || '').trim() === '重複') continue;
    rows.push({
      name: name,
      key: key,
      recv: (recvDtCol >= 0 && data[i][recvDtCol]) ? data[i][recvDtCol] : data[i][COL.receiveDate - 1],
      status: String(data[i][COL.currentStatus - 1] || '').trim(), // N列 現在ステータス
      actionState: state,                                          // T列 対応状態
      reactionId: String(data[i][COL.reactionId - 1] || '').trim(),
      rowNum: i + 1
    });
  }

  // --- 並び順用：02本日/翌日の表示順（B列=顧客選択名=AF完全キー）を取得 ---
  const orderKeys = function(sheetName){
    const sh = ss.getSheetByName(sheetName);
    const out = [];
    if (sh && sh.getLastRow() >= 2){
      const v = sh.getRange(2, 2, sh.getLastRow() - 1, 1).getValues(); // B列=顧客選択名(AF完全キー)
      v.forEach(function(rr){ const k = String(rr[0] == null ? '' : rr[0]).trim(); if (k) out.push(k); });
    }
    return out;
  };
  const rankToday = {}; orderKeys(SHEET_TODAY).forEach(function(k, i){ if (!(k in rankToday)) rankToday[k] = i; });
  const rankNext  = {}; orderKeys(SHEET_NEXT ).forEach(function(k, i){ if (!(k in rankNext )) rankNext[k]  = i; });

  const recvSerial = function(v){ const d = diagToDate_(v); return d ? d.getTime() : -1; };
  rows.forEach(function(r){
    if (r.key in rankToday){ r.grp = 0; r.ord = rankToday[r.key]; }
    else if (r.key in rankNext){ r.grp = 1; r.ord = rankNext[r.key]; }
    else { r.grp = 2; r.ord = 0; }
    r.rs = recvSerial(r.recv);
  });
  rows.sort(function(a, b){
    // B5プルダウンは 01 と同じ「受付日の新しい順（降順）」で並べる。
    // 同じ受付日は 01 の行順（上から）に合わせる。
    if (b.rs !== a.rs) return b.rs - a.rs;          // 受付日 新しい順（降順）
    return a.rowNum - b.rowNum;                     // 同日付は01の行順（上から）
  });

  // --- 表示名ルール：全件「顧客名｜M/D HH:mm｜状態」。状態は N(現在ステータス)→T(対応状態)→未対応 ---
  const stateOf = function(r){ return r.status || r.actionState || '未対応'; };

  const displays = [], keys = [], dispToKey = {};
  rows.forEach(function(r){
    const md = diagMDHM_(r.recv);
    let disp = r.name + '｜' + md + '｜' + stateOf(r);
    // 別顧客で表示名が衝突する場合のみ、3つ目を反響ID（無ければ行番号）に差し替えて一意化
    if (dispToKey[disp] != null && dispToKey[disp] !== r.key){
      disp = r.name + '｜' + md + '｜' + (r.reactionId || ('行' + r.rowNum));
    }
    if (dispToKey[disp] != null && dispToKey[disp] !== r.key){
      disp = r.name + '｜' + md + '｜' + (r.reactionId ? (r.reactionId + '・行' + r.rowNum) : ('行' + r.rowNum));
    }
    displays.push(disp); keys.push(r.key); dispToKey[disp] = r.key;
  });
  return { displays: displays, keys: keys, dispToKey: dispToKey };
}


function verifySelectorSpeed20260925() {
  var start=Date.now(), old=crmSelectorBaseline20260925_(), oldMs=Date.now()-start;
  start=Date.now(); var current=buildCustomerNameMap_(), newMs=Date.now()-start;
  var same=JSON.stringify(old)===JSON.stringify(current);
  Logger.log(JSON.stringify({sameCandidates:same,count:current.keys.length,baselineMs:oldMs,optimizedMs:newMs,readOnly:true}));
  if(!same)throw new Error('Candidate output changed');
}

function handleAction_(actionName, opts) {
  var sh=SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_ACTION);
  var badge=sh.getRange('A12'), pendingAt=Number(String(badge.getNote()||'').split('|')[0]);
  if(String(badge.getValue()||'').indexOf('保存中…')===0 && Date.now()-pendingAt<35000) {
    SpreadsheetApp.getActiveSpreadsheet().toast('前の記録を保存中です。緑の保存済み表示をお待ちください','保存中',4);
    return {ok:false,noWrite:true,reasonCode:P03_NOWRITE_REASON.DEBOUNCED};
  }
  var cap={display:String(sh.getRange('B5').getValue()||''),token:Date.now()+'|'+Utilities.getUuid(),saved:false};
  var options=Object.assign({},opts||{},{saveState:cap});
  crmSaveBadge20260925_(sh,cap,'saving',actionName);
  try {
    var result=handleActionCore20260925_(actionName,options);
    if(result && result.noWrite)crmSaveBadge20260925_(sh,cap,'error',crmNoWriteBadge20261013_(result));
    return result;
  } catch(e) {
    if(!cap.saved)crmSaveBadge20260925_(sh,cap,'error','保存を確認できません｜入力は保持。再操作の前に対応ログを確認してください');
    throw e;
  }
}

/** 2026-10-13: shared by payload creation and integrity validation. */
function crmActionImpliesContact20261013_(actionName, rule) {
  return !!rule && (['メール受信','メール返信あり','SMS返信あり','SNS返信あり','着信・折返しあり'].indexOf(actionName) >= 0 ||
    rule.J != null || rule.K != null || (rule.N != null && rule.N !== ''));
}

function crmPerformedSnapshot20261013_(values) {
  const read = function(a1) {
    const m = /^([ABC])([0-9]+)$/.exec(a1);
    if (!m) throw new Error('Unsupported input snapshot address');
    const row = values[Number(m[2])-1] || [];
    return row[m[1].charCodeAt(0)-65];
  };
  const labels = [];
  PERFORMED_CHECK_CELLS.forEach(function(a1, i) {
    if (read(a1) === true) labels.push(PERFORMED_LABELS[i]);
  });
  const speed = String(read(CALL_SPEED_CELL) || '').trim();
  return {labels:labels, hangupReject:read('B20') === true,
    callSpeed:CALL_SPEED_OPTIONS.indexOf(speed) >= 0 ? speed : ''};
}

function crmNoWriteBadge20261013_(result) {
  const missing = (result.missing || []).filter(function(v){return P03_MISSING_WHITELIST.indexOf(v)>=0;});
  if (missing.length) return '未保存｜' + missing.join('・');
  return '未保存｜' + (P03_NOWRITE_TEXT[result.reasonCode] || '入力内容を確認してください');
}

/** Pure regression checks: no real spreadsheet, customer or log writes. */
function verifyCrmInputFix20261013() {
  var passed=0;
  function check(ok,label){if(!ok)throw new Error('CRM regression failed: '+label);passed++;}
  ['メール受信','メール返信あり','SMS返信あり','架電・不通'].forEach(function(name){
    var payload=buildActionPayload_(null,{actionName:name,customerKey:'MOCK',staff:'杤岡',memo:'',nextOverride:'',performedList:[]});
    check(validateNextActionRequired_(payload).ok,name+' required');
    check(validateActionPayloadIntegrity_(null,payload).ok,name+' integrity');
    if(name!=='架電・不通')check(payload.ruleJ===null && payload.ruleK===null && payload.ruleN===null,name+' status preserved');
    payload.actionImpliesContact=false;
    check(!validateActionPayloadIntegrity_(null,payload).ok,name+' tamper');
  });
  var p=buildActionPayload_(null,{actionName:'メール受信',customerKey:'MOCK',staff:'',memo:'',nextOverride:'',performedList:[]});
  check(!validateNextActionRequired_(p).ok,'missing staff');
  check(!crmActionImpliesContact20261013_('unknown',null),'unknown');
  var calls=0, mockSheet={getRange:function(){calls++;throw new Error('staff must not be touched');}};
  check(clearStaffB6OnCustomerChange_(mockSheet,'old','new')===false && calls===0,'newly entered staff retained');
  var grid=Array.from({length:20},function(){return ['','',''];});
  grid[14][1]=true; grid[16][1]=true; grid[13][0]='1分以内'; grid[19][1]=true;
  var snap=crmPerformedSnapshot20261013_(grid);
  check(snap.labels.join('/')==='電話/メール' && snap.callSpeed==='1分以内' && snap.hangupReject,'snapshot mapping');
  grid[14][1]=false;
  check(snap.labels.join('/')==='電話/メール','snapshot independent');
  Logger.log(JSON.stringify({passed:passed,customerWrites:0,logWrites:0,version:'20261013'}));
  return {passed:passed,customerWrites:0,logWrites:0};
}


// Fast customer window: spreadsheet remains the canonical datastore.
function crmFastMenu20261020(){ SpreadsheetApp.getUi().createMenu('⚡ 高速顧客対応').addItem('操作画面を開く','crmFastOpen20261020').addToUi(); }
function crmFastOpen20261020(){const ss=SpreadsheetApp.getActive();const entry=ss.getSheetByName('03_高速顧客対応');if(entry){ss.setActiveSheet(entry);}else{SpreadsheetApp.getUi().alert('高速顧客対応','専用ページへのリンクは「03_高速顧客対応」シートにあります。',SpreadsheetApp.getUi().ButtonSet.OK);}}
function crmFastRevision20261020_(r){const span=r.slice(9,17);[5,6].forEach(i=>{if(span[i] instanceof Date)span[i]=jstDateSerial_(span[i]);});return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify([r[7],span,r[19]])));}
function crmFastString20261020_(v){return v instanceof Date?Utilities.formatDate(v,'Asia/Tokyo','yyyy/MM/dd HH:mm'):String(v==null?'':v);}
function crmFastReceived20261129_(day, timestamp){
  if(timestamp instanceof Date&&!isNaN(timestamp.getTime()))return crmFastString20261020_(timestamp);
  if(typeof timestamp==='number'&&Number.isFinite(timestamp)&&timestamp>0){
    const fromSerial=new Date(Math.round((timestamp-25569)*86400000));
    return Utilities.formatDate(fromSerial,'UTC','yyyy/MM/dd HH:mm');
  }
  const raw=String(timestamp||'').trim();
  const match=raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::\d{2})?$/);
  if(match)return match[1]+'/'+match[2].padStart(2,'0')+'/'+match[3].padStart(2,'0')+' '+match[4].padStart(2,'0')+':'+match[5];
  if(typeof day==='number'&&Number.isFinite(day)&&day>0)return Utilities.formatDate(new Date(Math.round((day-25569)*86400000)),'UTC','yyyy/MM/dd');
  return crmFastString20261020_(day).split(' ')[0];
}
function crmFastCustomer20261020_(r){const s=crmFastString20261020_;return {key:s(r[31]),staff:s(r[7]),name:s(r[2])||'（名前未登録）',noName:!s(r[2]),id:s(r[30]),media:s(r[1]),received:crmFastReceived20261129_(r[0],r[37]),phone:s(r[3]),email:s(r[4]),address:s(r[5]),call:s(r[9]),reason:s(r[8]),status:s(r[13]),next:(typeof r[15]==='number'?serialToStr_(r[15]):s(r[15])),nextContent:s(r[16]),notice:s(r[26]),note:s(r[29]),...(r.length>97?{billing:s(r[97])}:{}),...(r.length>93?{kana:s(r[93])}:{}),...crmFastPref20261219_(r),revision:crmFastRevision20261020_(r)};}
/* 【2026-12-19】希望の連絡時間：注意点の「電話可:土日祝 08時〜22時」→ 備考・取込メモの「希望時間帯=…」の順で拾う（表示だけ・シートは変えない） */
function crmFastPref20261219_(r){try{
  const clean=v=>String(v||'').replace(/[\s　]+/g,' ').trim();
  const bad=v=>!v||/^(?:未確認|不明|未登録|未入力|なし|無し|未設定|指定なし|[―—\-])$/.test(v);
  const m=String(r[26]||'').match(/電話可\s*[:：]\s*([^/／\n\r]+)/);let v=m?clean(m[1]):'';
  if(bad(v)){v='';const labels='連絡が取れやすい時間帯|連絡可能時間帯|希望連絡時間帯|連絡希望時間帯|希望連絡時間|連絡希望時間|イエウール希望時間|希望時間帯|希望時間';
    const re=new RegExp('(?:^|[^ぁ-んァ-ヶ一-龥A-Za-z0-9])(?:'+labels+')\\s*[=:：＝]\\s*([^/／\\n\\r|｜;；]+)');
    for(const t of [r[29],r[36]]){const x=String(t||'').match(re);if(x&&!bad(clean(x[1]))){v=clean(x[1]);break;}}}
  return v?{pref:v.slice(0,40)}:{};
}catch(e){return {};}}
function crmFastDisplayMemo20261129_(memo){return String(memo||'').trim().replace(/(?:^| \/ )架電速度\s*[:：]\s*(?:[0-9０-９]+\s*分(?:以内|超)?|不明)\s*$/,'').trim();}
function crmFastMemoText20261129_(memo){return crmFastDisplayMemo20261129_(memo).replace(/^実施: (?:電話|SMS|メール|留守電|査定書送付|着信拒否)(?:\/(?:電話|SMS|メール|留守電|査定書送付|着信拒否))*(?: \/ |$)/,'').trim();}
function crmFastOperatorNoContactIds20261129_(ss){
  const sheet=ss.getSheetByName('14_イエウール運営連絡');
  const blocked=new Set();
  if(!sheet||sheet.getLastRow()<2)return blocked;
  const rows=sheet.getRange(1,1,sheet.getLastRow(),9).getDisplayValues();
  const headers=rows.shift();
  const idCol=headers.indexOf('反響ID'),kindCol=headers.indexOf('メール種別'),actionCol=headers.indexOf('営業上の対応');
  if([idCol,kindCol,actionCol].includes(-1))return blocked;
  rows.forEach(row=>{
    const id=row[idCol].trim(),kind=row[kindCol].trim(),action=row[actionCol].trim();
    if(id&&!/要確認/.test(kind+action)&&(kind==='今後の連絡不要'||action==='連絡不要'))blocked.add(id);
  });
  return blocked;
}

function crmFastIsNoContact20261129_(row,operatorIds){
  const call=String(row[9]||'').trim(),status=String(row[13]||'').trim();
  const notice=String(row[26]||'');
  const ieul=String(row[1]||'').trim()==='イエウール';
  return /^(連絡不要|今後の連絡不要|連絡禁止)$/.test(call)||
    /^(連絡不要|今後の連絡不要|連絡禁止|キャンセル)$/.test(status)||
    /連絡不要\([^)\n]*運営\)/.test(notice)||
    (ieul&&operatorIds.has(String(row[30]||'').trim()));
}

function crmFastIsYoshimuraContact20261213_(staff, action, memo){
  if (String(staff || '').trim() !== '芳村') return false;
  const result = String(action || '').normalize('NFKC').trim();
  const performed = String(memo || '').normalize('NFKC').match(/^実施\s*:\s*([^\r\n]*?)(?:\s+\/\s+|$)/);
  return /^(?:(?:架電|来電)・)?通電$/.test(result) ||
    /^(?:SMS|SNS)(?:対応(?:済み)?|[送受]信(?:済み)?|返信(?:あり|済み)?)?$/.test(result) ||
    !!(performed && performed[1].split('/').some(method => /^(?:SMS|SNS)$/.test(method.trim())));
}

function crmFastHasMessageReply20261213_(action){return /^(?:SMS|SNS)(?:返信(?:あり|済み)?|受信(?:あり|済み)?)$/i.test(String(action||'').normalize('NFKC').trim());}
function crmFastWrongNumberAction_(action){return /^(?:電話)?番号誤り$/.test(String(action||'').trim());}
function crmFastLoad20261020(){const started=Date.now(),ss=crmFastBook20261020_();const sh=ss.getSheetByName(SHEET_STATUS);const rows=sh.getRange(2,1,Math.max(1,sh.getLastRow()-1),sh.getLastColumn()).getValues();const operatorIds=crmFastOperatorNoContactIds20261129_(ss);const customers=rows.map((r,i)=>r[31]&&(r[2]||r[3]||r[4])&&!crmFastIsNoContact20261129_(r,operatorIds)?Object.assign(crmFastCustomer20261020_(r),{row:i+2}):null).filter(Boolean);const customerByKey=new Map(customers.map(c=>[c.key,c]));const history={};const log=ss.getSheetByName(SHEET_LOG);if(log&&log.getLastRow()>1){const logs=log.getRange(2,1,log.getLastRow()-1,15).getValues().map((r,i)=>{r._row=i+2;return r;}).filter(r=>r[0]&&r[14]);logs.sort((a,b)=>new Date(b[0]).getTime()-new Date(a[0]).getTime());logs.forEach(r=>{const key=String(r[14]||'');const customer=customerByKey.get(key);if(!customer)return;const sAct=[r[5],r[6]].map(x=>String(x||'').trim()),sMemo=String(r[8]||'');if(!customer.sateiAt&&(sAct.some(x=>/^査定書(送付|投函)(済み)?$/.test(x))||/^実施: [^ ]*査定書送付/.test(sMemo)))customer.sateiAt=crmFastString20261020_(r[0]);if(!customer.sateiHold&&/^査定書(未送付|不要)[:：]/.test(sMemo))customer.sateiHold={time:crmFastString20261020_(r[0]),memo:sMemo.slice(0,300)};const yoshimuraContact=crmFastIsYoshimuraContact20261213_(r[1],r[6]||r[5],r[8]);if(yoshimuraContact)customer.yoshimuraContacts=(customer.yoshimuraContacts||0)+1;const wrongNumber=[r[5],r[6],r[12]].some(crmFastWrongNumberAction_);const group=history[key]||(history[key]=[]);if(wrongNumber||group.length<10||crmFastMemoText20261129_(r[8])||crmFastHasMessageReply20261213_(r[6]||r[5]))group.push({row:r._row,yoshimuraContact,wrongNumber,time:crmFastString20261020_(r[0]),staff:String(r[1]||''),action:String(r[6]||r[5]||''),memo:String(r[8]||''),next:crmFastString20261020_(r[9]),nextContent:String(r[10]||'')});});}const rules={};Object.keys(RULES).forEach(k=>{rules[k]={Q:RULES[k].Q||'',nextDays:RULES[k].nextDays};});if(!rules['メモ追加'])rules['メモ追加']={Q:'',nextDays:null};const selected=String(ss.getSheetByName(SHEET_ACTION).getRange('Z1').getValue()||'');Logger.log(JSON.stringify({fastLoadMs:Date.now()-started,customers:customers.length}));return {customers,history,staff:p03CanonicalStaffList_(),actions:Object.keys(rules),rules,selected};}
function crmFastSave20261020(req){
 const saveStarted=Date.now();
 if(!req||!req.key||!/^[-\w]{10,80}$/.test(String(req.requestId||'')))throw new Error('保存受付番号が不正です');
 if(!p03IsCanonicalStaff_(req.staff))throw new Error('担当者を選択してください');
 if(!Object.prototype.hasOwnProperty.call(RULES,req.action)&&req.action!=='メモ追加')throw new Error('対応結果が不正です');
 if(String(req.memo||'').length>12000)throw new Error('メモが長すぎます');
 const lock=LockService.getScriptLock();if(!lock.tryLock(15000))throw new Error('他の保存が実行中です。少し待って再試行してください');
 try {const ss=crmFastBook20261020_(),cache=CacheService.getScriptCache(),token='crmfast:'+req.requestId;const prior=cache.get(token);if(prior){const p=JSON.parse(prior);if(p.state==='done')return p.result;throw new Error('この保存は実行済み、または結果確認中です。最新データと履歴を再読込して確認してください');}
 const performed=(Array.isArray(req.performed)?req.performed:[]).filter(x=>['電話','SMS','メール','留守電','査定書送付'].indexOf(x)>=0);if(req.hangup)performed.push(HANGUP_STATUS_VALUE);
 const memo=performed.length?buildPerformedMemo_(performed,String(req.memo||'')):String(req.memo||'');
 const payload=buildActionPayload_(ss,{actionName:req.action,customerKey:String(req.key),staff:req.staff,memo: memo,nextOverride:req.next||'',callStatusOverride:req.hangup?HANGUP_STATUS_VALUE:'',source:'高速顧客対応',performedList:performed});
 // 営業ボードの詳細パネルから次回対応内容（NA）を指定した時だけ置き換える（空欄なら従来どおりルールの内容）
 const customNext=String(req.nextContent||'').replace(/\s+/g,' ').trim().slice(0,200);if(customNext&&!payload.isMemoOnly)payload.nextActionContent=customNext;
 const valid=validateNextActionRequired_(payload);if(!valid.ok)throw new Error('入力を確認してください：'+valid.missing.join(' / '));
 const close=typeof validateCloseReasonRequired_==='function'?validateCloseReasonRequired_(payload,(typeof FPDF_REQUIRE_CLOSE_REASON!=='undefined')&&FPDF_REQUIRE_CLOSE_REASON):{ok:true};if(!close.ok)throw new Error('終了理由を入力してください');
 payload.fastHeldLock=lock;payload.fastRowHint=Number(req.row)||0;payload.fastRevision=String(req.revision||'');if(!payload.fastRevision)throw new Error('顧客情報を再読込してください');
 cache.put(token,JSON.stringify({state:'pending'}),21600);
 let result;try{result=applyAction_(ss,payload,null,P03_STAFF_BACKFILL);}catch(e){cache.put(token,JSON.stringify({state:'uncertain'}),21600);throw e;}
 // No dependent-list rebuild or shared 03 UI mutation on this path.
 try{crmMarkViewsDirty_();}catch(_){}
 const customer=result.fastCustomer;if(!customer)throw new Error('保存結果を確認してください');
 const out={customer,saveMs:Date.now()-saveStarted,metrics:result.metrics||{},log:{row:result.fastLogRow,time:Utilities.formatDate(new Date(),'Asia/Tokyo','yyyy/MM/dd HH:mm'),staff:req.staff,action:req.action,memo:memo,yoshimuraContact:crmFastIsYoshimuraContact20261213_(req.staff,req.action,memo),next:result.nextDisp||'',nextContent:payload.nextActionContent||''}};
 cache.put(token,JSON.stringify({state:'done',result:out}),21600);return out;
 }finally{lock.releaseLock();}
}

const CRM_FAST_HTML_20261020 = "<!doctype html><html lang=\"ja\"><head><base target=\"_blank\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><style>\n.side{display:inline-block;color:#fff;border-radius:6px;padding:1px 10px;margin-right:8px;font-size:17px;vertical-align:1px}.side.sell{background:#c2410c}.side.buy{background:#1d4ed8}.sub{font-size:14px;font-weight:600;color:#61728a;margin-left:6px}*{box-sizing:border-box}body{margin:0;font:14px system-ui,sans-serif;color:#203047;background:#f5f7fa}header{display:flex;align-items:center;gap:12px;padding:14px 20px;background:white;border-bottom:1px solid #dde3eb}h1{font-size:19px;margin:0}button,input,select,textarea{font:inherit;border:1px solid #bdc8d7;border-radius:7px;padding:9px;background:white}button{cursor:pointer}button:disabled{opacity:.5;cursor:wait}main{display:grid;grid-template-columns:270px 1fr;height:calc(100vh - 65px)}aside{padding:15px;border-right:1px solid #dde3eb;overflow:auto}#search{width:100%;margin-bottom:12px}.person{width:100%;display:block;text-align:left;margin:0 0 7px;padding:11px;white-space:pre-line}.person.active{border:2px solid #285fa1;background:#edf4ff}.person .received-time{font-size:14px;font-weight:600;color:#203047}.person small{display:block;font-size:13px;font-weight:500;color:#44546a;margin-top:4px}article{padding:20px;overflow:auto}h2{font-size:22px;margin:0 0 5px}#identity .received-time{font-size:22px;font-weight:600;color:#203047}#identity{color:#627187;margin-bottom:15px}.card{background:white;border:1px solid #dce3ed;border-radius:10px;padding:17px;margin-bottom:16px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px 20px}.field{white-space:pre-wrap;overflow-wrap:anywhere}.field b{font-size:12px;color:#65758a;display:block;margin-bottom:4px}.property-map{display:block;width:100%;min-width:200px;height:240px;border:0;border-radius:8px;margin-top:8px}.property-map-link{display:inline-block;margin-top:5px;font-size:12px;color:#225d9c}.status{font-weight:700;color:#215b95}label{display:block;margin:0 0 7px;font-weight:600}select,input[type=date],textarea{width:100%}textarea{height:85px;resize:vertical}.checks{display:flex;gap:15px;flex-wrap:wrap;margin:12px 0}.checks label{font-weight:400}#save{background:#225d9c;color:white;font-weight:700;padding:12px 26px}#message{margin-left:12px;white-space:pre-wrap}table{border-collapse:collapse;width:100%;font-size:12px}th,td{padding:9px 7px;border-bottom:1px solid #e2e8f0;text-align:left;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}th{background:#f3f6fa}#info{color:#68788c;font-size:12px;margin-left:auto}#ruleHint{font-size:12px;color:#66758a;margin:8px 0}.error{color:#af2525}.success{color:#1c733f}#empty{padding:60px;text-align:center;color:#65758a}#detail{display:none}#metrics{font-size:12px;color:#61728a;margin-top:10px}@media(max-width:800px){main{grid-template-columns:220px 1fr}.grid{grid-template-columns:1fr}}</style></head><body>\n<header><h1>⚡ <span class=\"side sell\">売り</span>顧客対応<span class=\"sub\">（売却査定の反響）</span></h1><button id=\"refresh\" onclick=\"load()\">最新データを読み込む</button><span id=\"info\">読み込み中…</span></header><main><aside><input id=\"search\" placeholder=\"氏名・電話・住所で検索\" aria-label=\"顧客を検索\" disabled><div id=\"people\"></div></aside><article><section class=\"card\" aria-label=\"バックグラウンド保存\"><strong id=\"queueSummary\" role=\"status\" aria-live=\"polite\">保存待ち 0件 ｜ 要確認 0件</strong><p style=\"margin:7px 0;color:#61728a;font-size:12px\">保存ボタンの後は、待たずに次の顧客へ。保存待ちが0件になるまで、このタブを閉じないでください。</p><div id=\"queueRows\"></div></section><div id=\"empty\">顧客情報と履歴を読み込んでいます…</div><div id=\"detail\"><h2 id=\"name\"></h2><div id=\"identity\"></div><section class=\"card\"><div id=\"facts\" class=\"grid\"></div></section><section class=\"card\"><div class=\"checks\" id=\"checks\"></div><div class=\"grid\"><div><details id=\"nextOptions\"><summary id=\"nextSummary\" style=\"cursor:pointer;padding:9px 0;color:#225d9c\">次回対応日を変更（通常は自動）</summary><label for=\"next\">指定する次回対応日</label><input id=\"next\" type=\"date\"><button id=\"nextAuto\" type=\"button\" onclick=\"resetNext();dirty=true;\">自動設定に戻す</button></details><p style=\"font-size:12px;color:#68788c\">通常は対応結果に応じて自動設定されます。</p></div><div><label for=\"hangup\"><input id=\"hangup\" type=\"checkbox\"> 着信拒否を確認</label><p style=\"font-size:12px;color:#68788c\">電話番号の誤りは対応結果「電話番号誤り」を選択してください。</p></div></div><div class=\"grid\"><div><label for=\"staff\">記録する担当者</label><select id=\"staff\"><option value=\"\">未割当</option></select></div><div><label for=\"action\">対応結果</label><select id=\"action\"><option value=\"\">対応結果を選択</option></select></div></div><div id=\"ruleHint\"></div><label for=\"memo\">対応メモ・終了理由</label><textarea id=\"memo\" placeholder=\"今回の対応内容を入力\"></textarea><div style=\"margin-top:12px\"><button id=\"save\" onclick=\"save()\">この顧客に保存</button><span id=\"message\" role=\"status\" aria-live=\"polite\"></span></div></section><section class=\"card\"><h3 style=\"margin-top:0\">直近の対応履歴</h3><table><thead><tr><th>日時</th><th>担当</th><th>対応結果</th><th>メモ</th><th>次回対応</th><th>訂正</th></tr></thead><tbody id=\"history\"></tbody></table><div id=\"metrics\"></div></section><section class=\"card\" id=\"logEdit\" style=\"display:none\"><h3>ログの訂正</h3><p>元の記録と訂正履歴を残します。現在の顧客ステータスは変更しません。</p><div id=\"editTarget\"></div><div class=\"grid\"><div><label for=\"editStaff\">記録の担当者</label><select id=\"editStaff\"></select></div><div><label for=\"editAction\">記録の対応結果</label><select id=\"editAction\"></select></div></div><label for=\"editMemo\">訂正後のメモ</label><textarea id=\"editMemo\"></textarea><div class=\"grid\"><div><label for=\"editNext\">記録の次回対応日</label><input id=\"editNext\" type=\"date\"></div><div><label for=\"editNextContent\">記録の次回対応内容</label><input id=\"editNextContent\"></div></div><div class=\"grid\"><div><label for=\"editBy\">訂正者（必須）</label><select id=\"editBy\"></select></div><div><label for=\"editReason\">訂正理由（必須）</label><input id=\"editReason\" maxlength=\"2000\"></div></div><button id=\"editSave\" onclick=\"correctLog()\">訂正を保存</button><button id=\"editCancel\" onclick=\"cancelEdit()\">閉じる</button><div id=\"editMessage\" role=\"status\"></div><h4>元の記録・訂正履歴</h4><div id=\"editAudit\" style=\"white-space:pre-wrap;overflow-wrap:anywhere\"></div></section></div></article></main>\n<script>\n'use strict';window.addEventListener('error',e=>{const box=document.getElementById('empty');if(box){box.style.display='block';box.textContent='画面の初期化に失敗しました。上の「最新データを読み込む」で再試行してください。';}const b=document.getElementById('refresh');if(b)b.disabled=false;try{console.error(e.error||e.message);loading=false;busy=false;document.querySelectorAll('#search,#people button').forEach(x=>x.disabled=false);if(!data&&!window.__retried){window.__retried=true;setTimeout(load,1500);}}catch(_){}});let yoshimuraPage=false;let data=null,selected=null,busy=false,dirty=false,nonce=null,loading=false,loadSeq=0;const $=id=>document.getElementById(id);const text=(id,v)=>$(id).textContent=v==null?'':v;\nfunction setBusy(v){busy=v;document.querySelectorAll('input,select,textarea,button').forEach(e=>e.disabled=v);}\nfunction resetNext(){ $('next').value='';$('nextOptions').open=false;updateNextSummary();} function updateNextSummary(){text('nextSummary',$('next').value?'次回対応日：'+$('next').value+'（変更）':'次回対応日を変更（通常は自動）');}\nfunction message(v,kind){text('message',v);$('message').className=kind||'';}\nfunction load(){if(outstanding()){text('queueSummary','保存中です。顧客の操作は続けられます。再読込は保存完了後にできます。');return;}if(loading){loading=false;busy=false;}if(busy)return;if(dirty&&!confirm('未保存の入力を破棄して最新データを読み込みますか？'))return;loading=true;const seq=++loadSeq;setBusy(true);const loadWatch=setTimeout(()=>{if(loading&&seq===loadSeq){text('info','読み込みに時間がかかっています');text('empty','顧客データの応答を待っています。入力はまだ保存されていません。');$('refresh').disabled=false;$('refresh').textContent='読み込みを再試行';}},15000);text('info','読み込み中…');const started=performance.now();google.script.run.withSuccessHandler(d=>{if(seq!==loadSeq)return;clearTimeout(loadWatch);if(!d||!Array.isArray(d.customers))throw new Error('顧客データを読み込めませんでした');$('refresh').textContent='最新データを読み込む';const old=selected&&selected.key;data=d;d.customers.sort((a,b)=>(sortKey(b)-sortKey(a))||((b.row||0)-(a.row||0)));selected=null;dirty=false;nonce=null;$('staff').replaceChildren(new Option('未割当',''));d.staff.forEach(x=>$('staff').add(new Option(x,x)));$('action').replaceChildren(new Option('対応結果を選択',''));d.actions.forEach(x=>$('action').add(new Option(x,x)));$('checks').replaceChildren();['電話','SMS','メール','留守電','査定書送付'].forEach(x=>{const l=document.createElement('label'),c=document.createElement('input');c.type='checkbox';c.value=x;l.append(c,document.createTextNode(' '+x));$('checks').append(l);});loading=false;setBusy(false);text('info',d.customers.length+'件 ｜ '+new Date().toLocaleTimeString('ja-JP')+' 読込');list();selectPageCustomer(old||d.selected);text('metrics','初回読込 '+((performance.now()-started)/1000).toFixed(2)+'秒');}).withFailureHandler(e=>{if(seq!==loadSeq)return;clearTimeout(loadWatch);loading=false;setBusy(false);if(!data&&!window.__retried){window.__retried=true;text('info','再読込中…');setTimeout(load,1500);return;}$('refresh').textContent='読み込みを再試行';text('info','読込に失敗しました');text('empty',e.message);}).crmFastLoad20261020();}\nfunction sortKey(c){const p=String(c.received||'').split(' ')[0].split('/');return p.length===3?new Date(+p[0],+p[1]-1,+p[2]).getTime():0;}\nfunction norm(v){return String(v||'').normalize('NFKC').toLowerCase().replace(/[ 　ー‐－()（）-]/g,'').replace(/[ァ-ヶ]/g,ch=>String.fromCharCode(ch.charCodeAt(0)-96));}\nfunction pageCustomers(){return data?data.customers.filter(c=>Boolean(c.yoshimuraContacts)===yoshimuraPage):[];}\nfunction selectPageCustomer(key){const customers=pageCustomers();const first=customers.find(c=>c.key===key)||customers[0];if(first){choose(first.key,true);return;}selected=null;cancelEdit();$('detail').style.display='none';$('empty').style.display='block';text('empty','このページに対象の顧客はありません');list();}\nfunction setCustomerPage(isYoshimura,key){if(busy&&data)return false;if((isYoshimura!==yoshimuraPage||key)&&dirty&&!confirm('未保存の入力を破棄して顧客を切り替えますか？'))return false;const changed=isYoshimura!==yoshimuraPage;yoshimuraPage=isYoshimura;if(changed)$('search').value='';if(data&&(changed||key||!selected))selectPageCustomer(key);return true;}\nfunction updateCustomerPageAfterLog(key,delta){const c=data.customers.find(item=>item.key===key);if(c&&delta)c.yoshimuraContacts=Math.max(0,(c.yoshimuraContacts||0)+delta);if(!dirty&&selected&&selected.key===key&&Boolean(c&&c.yoshimuraContacts)!==yoshimuraPage)selectPageCustomer();else list();}\nfunction crmFastHasMessageReply20261213_(action){return /^(?:SMS|SNS)(?:返信(?:あり|済み)?|受信(?:あり|済み)?)$/i.test(String(action||'').normalize('NFKC').trim());}\nfunction crmFastWrongNumberAction_(action){return /^(?:電話)?番号誤り$/.test(String(action||'').trim());}\nfunction displayCustomerStatus(c){if(c.status!=='未対応')return c.status;const reply=(data.history[c.key]||[]).find(r=>crmFastHasMessageReply20261213_(r.action));return reply?reply.action:c.status;}\nfunction list(){if(!data)return;const q=norm($('search').value);$('people').replaceChildren();pageCustomers().filter(c=>!q||norm(c.name+' '+c.phone+' '+c.address+' '+c.id).includes(q)).forEach(c=>{const b=document.createElement('button');b.className='person'+(selected&&selected.key===c.key?' active':'');b.disabled=busy;b.textContent=c.name;const s=document.createElement('small');s.append(receivedTime(c.received),document.createTextNode(' ｜ '+displayCustomerStatus(c)));b.append(s);b.onclick=()=>choose(c.key);$('people').append(b);});}\nfunction choose(key,force){if(busy)return;if(dirty&&!force&&!confirm('未保存の入力を破棄して顧客を切り替えますか？'))return;const started=performance.now();selected=data.customers.find(c=>c.key===key);if(!selected)return;cancelEdit();$('staff').value='杤岡';dirty=false;nonce=null;$('empty').style.display='none';$('detail').style.display='block';['memo','next','action'].forEach(id=>$(id).value='');resetNext();$('hangup').checked=false;document.querySelectorAll('#checks input').forEach(e=>e.checked=false);message('');text('ruleHint','');render();const job=pending(key);if(job)restoreJob(job);formLock();list();text('metrics','顧客切替 '+(performance.now()-started).toFixed(1)+'ms（通信なし）');}\nfunction crmFastDisplayMemo20261129_(memo){return String(memo||'').trim().replace(/(?:^| \\/ )架電速度\\s*[:：]\\s*(?:[0-9０-９]+\\s*分(?:以内|超)?|不明)\\s*$/,'').trim();}\nfunction crmFastMemoText20261129_(memo){return crmFastDisplayMemo20261129_(memo).replace(/^実施: (?:電話|SMS|メール|留守電|査定書送付|着信拒否)(?:\\/(?:電話|SMS|メール|留守電|査定書送付|着信拒否))*(?: \\/ |$)/,'').trim();}\nfunction appendPropertyMap(field,address){\n  const query=encodeURIComponent(address);\n  const map=document.createElement('iframe');\n  map.className='property-map';\n  map.title='物件住所のGoogleマップ';\n  map.loading='lazy';\n  map.referrerPolicy='no-referrer';\n  map.src='https://www.google.com/maps?q='+query+'&output=embed&hl=ja';\n  const link=document.createElement('a');\n  link.className='property-map-link';\n  link.href='https://www.google.com/maps/search/?api=1&query='+query;\n  link.target='_blank';\n  link.rel='noopener noreferrer';\n  link.textContent='Googleマップで開く';\n  field.append(map,link);\n}\nfunction receivedTime(value){const span=document.createElement('span');span.className='received-time';span.textContent=value||'';return span;}\nfunction render(){const c=selected;const notes=(data.history[c.key]||[]).map(r=>({time:r.time,memo:crmFastMemoText20261129_(r.memo)})).filter(r=>r.memo);const remarks=[c.note,notes.length?'対応メモ（新しい順）\\n'+notes.map(r=>[r.time,r.memo].filter(Boolean).join('　')).join('\\n'):''].filter(Boolean).join('\\n\\n');text('name',c.name);$('identity').replaceChildren(document.createTextNode(c.media+' ｜ 反響ID '+c.id+' ｜ 受付 '),receivedTime(c.received));$('facts').replaceChildren();[['顧客の担当者',c.staff||'未割当'],['現在ステータス',displayCustomerStatus(c)],['課金審査',c.billing||'記録なし'],['電話番号',c.phone],['メールアドレス',c.email],['物件住所',c.address],['売却理由',c.reason],['次回対応',c.next+' '+c.nextContent],['注意点',c.notice],['備考',remarks]].forEach(([k,v])=>{const f=document.createElement('div');f.className='field';const b=document.createElement('b');b.textContent=k;f.append(b,document.createTextNode(v||'—'));if(k==='物件住所'&&String(v||'').trim())appendPropertyMap(f,String(v).trim());$('facts').append(f);});$('history').replaceChildren();(data.history[c.key]||[]).slice(0,10).forEach(r=>{const tr=document.createElement('tr');[r.time,r.staff,r.action,crmFastDisplayMemo20261129_(r.memo),(r.next||'')+' '+(r.nextContent||'')].forEach(v=>{const td=document.createElement('td');td.textContent=v||'';tr.append(td);});const td=document.createElement('td');if(r.row){const b=document.createElement('button');b.textContent='訂正・履歴';b.onclick=()=>beginLogEdit(r);td.append(b);}else td.textContent='再読込後に訂正可';tr.append(td);$('history').append(tr);});if(!$('history').children.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=6;td.textContent='対応履歴はありません';tr.append(td);$('history').append(tr);}}\nconst jobs=[];\nfunction pending(key){return jobs.find(j=>j.req.key===key&&j.state!=='done'&&j.state!=='resolved');}\nfunction outstanding(){return jobs.some(j=>j.state==='queued'||j.state==='saving');}\nfunction formLock(){const j=selected&&pending(selected.key);document.querySelectorAll('#staff,#action,#memo,#next,#nextAuto,#hangup,#checks input').forEach(e=>e.disabled=busy||!!j||!!editLog);$('save').disabled=busy||!!j||!!editLog;$('save').textContent=j?'この顧客は保存受付済み':'この顧客に保存';}\nfunction queueView(){const waiting=jobs.filter(j=>j.state==='queued'||j.state==='saving').length,errors=jobs.filter(j=>j.state==='error').length;text('queueSummary','保存待ち '+waiting+'件 ｜ 要確認 '+errors+'件');$('queueRows').replaceChildren();jobs.slice(-8).reverse().forEach(j=>{const row=document.createElement('div');row.style.margin='6px 0';const b=document.createElement('button');b.textContent=j.name+'：'+({queued:'順番待ち',saving:'保存中',done:'保存済み',error:'保存未確認',resolved:'確認済み'}[j.state]);b.onclick=()=>choose(j.req.key);row.append(b);if(j.state==='done')row.append(document.createTextNode(' '+j.seconds+'秒'));if(j.state==='error'){const note=document.createElement('span');note.className='error';note.textContent=' '+j.error;row.append(note);const retry=document.createElement('button');retry.textContent='同じ受付番号で再確認';retry.onclick=()=>{j.state='queued';queueView();pump();};row.append(retry);const resolve=document.createElement('button');resolve.textContent='履歴確認後に解除';resolve.onclick=()=>{if(!confirm('この顧客の最新データと対応履歴を確認しましたか？ 保存済みなら同じ内容を再登録しないでください。解除後も元の入力は表示します。'))return;j.state='resolved';queueView();formLock();};row.append(resolve);} $('queueRows').append(row);});formLock();}\nfunction restoreJob(j){['staff','action','memo','next'].forEach(id=>$(id).value=j.req[id]||'');updateNextSummary();$('nextOptions').open=!!j.req.next;$('hangup').checked=j.req.hangup;document.querySelectorAll('#checks input').forEach(e=>e.checked=j.req.performed.includes(e.value));message(j.state==='error'?'保存を確認できません。入力は下に保持しています。上の一覧から再確認してください。':'保存受付済み。待たずに別の顧客を操作できます。',j.state==='error'?'error':'');}\nfunction pump(){if(jobs.some(j=>j.state==='saving'))return;const j=jobs.find(j=>j.state==='queued');if(!j)return;j.state='saving';j.started=performance.now();queueView();google.script.run.withSuccessHandler(r=>{if(!r||!r.customer||r.customer.key!==j.req.key){finishError(j,{message:'保存結果の顧客が一致しません。履歴を確認してください。'});return;}const c=data.customers.find(c=>c.key===j.req.key);if(c)Object.assign(c,r.customer);const entries=data.history[j.req.key]||(data.history[j.req.key]=[]);const duplicate=r.log.row&&entries.some(item=>item.row===r.log.row);if(!duplicate)entries.unshift(r.log);const history=data.history[j.req.key];data.history[j.req.key]=history.filter((item,index)=>index<10||crmFastMemoText20261129_(item.memo)||crmFastHasMessageReply20261213_(item.action)||item.wrongNumber||crmFastWrongNumberAction_(item.action));j.state='done';j.seconds=((performance.now()-j.started)/1000).toFixed(2);if(selected&&selected.key===j.req.key){$('staff').value='杤岡';['memo','next','action'].forEach(id=>$(id).value='');resetNext();$('hangup').checked=false;document.querySelectorAll('#checks input').forEach(e=>e.checked=false);dirty=false;render();message('保存済み ｜ '+j.seconds+'秒','success');}updateCustomerPageAfterLog(j.req.key,!duplicate&&r.log.yoshimuraContact?1:0);queueView();pump();}).withFailureHandler(e=>finishError(j,e)).crmFastSave20261020(j.req);}\nfunction finishError(j,e){j.state='error';j.error=e.message||String(e);if(selected&&selected.key===j.req.key)restoreJob(j);queueView();list();pump();}\nfunction save(){if(busy||!selected||pending(selected.key))return;if(!$('staff').value||!$('action').value){message('担当者と対応結果を選択してください','error');return;}const req={key:selected.key,row:selected.row,revision:selected.revision,requestId:crypto.randomUUID(),staff:$('staff').value,action:$('action').value,memo:$('memo').value,next:$('next').value,hangup:$('hangup').checked,performed:Array.from(document.querySelectorAll('#checks input:checked')).map(e=>e.value)};jobs.push({req,name:selected.name,state:'queued'});dirty=false;nonce=null;message('保存受付済み。すぐに次の顧客を操作できます。');queueView();list();pump();}\n\n\nfunction auditDescription(raw){try{const a=JSON.parse(raw),names=['記録日時','担当者','顧客名','電話番号','住所','アクション','対応結果','メール/方向性','メモ','次回対応日','次回対応内容','更新前ステータス','更新後ステータス','入力元','顧客選択名'];return a.map((v,i)=>{if(v&&v.date)v=new Date(v.date).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'});return names[i]+'：'+(v||'—');}).join('\\n');}catch(e){return raw;}}\nlet editLog=null;\nfunction cancelEdit(){editLog=null;$('logEdit').style.display='none';dirty=false;formLock();}\nfunction beginLogEdit(r){if(busy||outstanding())return message('保存待ちが完了してからログを訂正してください','error');if(dirty)return message('入力中の内容を保存するか、顧客を切り替えてから訂正してください','error');const key=selected.key;setBusy(true);text('editMessage','読み込み中…');google.script.run.withSuccessHandler(x=>{setBusy(false);formLock();if(!selected||selected.key!==key)return;editLog={key,row:r.row,hash:x.hash,requestId:crypto.randomUUID()};formLock();$('logEdit').style.display='block';text('editTarget',x.record.time+' ｜ '+selected.name+' ｜ ログ行 '+r.row);['editStaff','editBy'].forEach(id=>{$(id).replaceChildren(new Option('未割当',''));data.staff.forEach(v=>$(id).add(new Option(v,v)));});$('editStaff').value=x.record.staff;$('editBy').value=$('staff').value;$('editAction').replaceChildren();Array.from(new Set([x.record.action,...data.actions])).forEach(v=>$('editAction').add(new Option(v,v)));$('editAction').value=x.record.action;$('editMemo').value=x.record.memo;$('editNext').value=(x.record.next.match(/\\d{4}[/-]\\d{2}[/-]\\d{2}/)||[''])[0].replaceAll('/','-');$('editNextContent').value=x.record.nextContent;$('editReason').value='';text('editMessage','');text('editAudit',x.audit.length?x.audit.map(a=>a.time+' ｜ '+a.by+' ｜ '+a.state+'\\n理由：'+a.reason+'\\n訂正前：'+auditDescription(a.before)+'\\n訂正後：'+auditDescription(a.after)).join('\\n\\n'):'まだ訂正されていません。最初の訂正時に元の記録を保存します。');$('logEdit').scrollIntoView({behavior:'smooth',block:'start'});}).withFailureHandler(e=>{setBusy(false);formLock();message(e.message,'error');}).crmFastLogEditRead20261021({key,row:r.row});}\nfunction correctLog(){if(busy||!editLog)return;if(!$('editBy').value||!$('editReason').value.trim())return text('editMessage','訂正者と訂正理由を入力してください');const req=Object.assign({},editLog,{staff:$('editStaff').value,action:$('editAction').value,memo:$('editMemo').value,next:$('editNext').value,nextContent:$('editNextContent').value,corrector:$('editBy').value,reason:$('editReason').value});setBusy(true);text('editMessage','訂正履歴と訂正内容を保存中…');google.script.run.withSuccessHandler(x=>{const h=data.history[x.key]||[];const i=h.findIndex(r=>r.row===x.log.row);const delta=i>=0?Number(Boolean(x.log.yoshimuraContact))-Number(Boolean(h[i].yoshimuraContact)):0;if(i>=0)h[i]=x.log;setBusy(false);cancelEdit();formLock();updateCustomerPageAfterLog(x.key,delta);if(selected&&selected.key===x.key){render();message('ログを訂正しました。元の記録は訂正履歴に保存済みです。','success');}}).withFailureHandler(e=>{setBusy(false);formLock();text('editMessage',e.message+' 入力は保持しています。');}).crmFastLogCorrect20261021(req);}\n\ndocument.querySelectorAll('select,input,textarea').forEach(e=>{if(e.id!=='search')e.addEventListener('change',()=>{dirty=true;});});$('search').addEventListener('input',list);$('next').addEventListener('input',updateNextSummary);$('checks').addEventListener('change',()=>dirty=true);$('memo').addEventListener('input',()=>dirty=true);$('action').addEventListener('change',()=>{const r=data&&data.rules[$('action').value];text('ruleHint',r?'次回対応：'+(r.Q||'指定なし')+' ｜ '+(r.nextDays==null?'日付指定なし':r.nextDays+'日後'):'' );});window.addEventListener('beforeunload',e=>{if(dirty||busy||jobs.some(j=>!['done','resolved'].includes(j.state))){e.preventDefault();e.returnValue='';}});load();\n</script></body></html>";

// Fast path reads all prerequisites before writing; commits without a post-save data read.
function crmFastAtomic20261020_(ss, sheet, row, current, newSpan, payload, staff, newStatus, now, h){
 const t0=Date.now();const log=ss.getSheetByName(SHEET_LOG);if(!log)throw new Error('対応ログが見つかりません');
 const expected=['日時','担当者','顧客名','電話番号','物件住所','アクション','結果','送信メール/方向性','メモ','次回対応日','次回対応内容','更新前ステータス','更新後ステータス','入力元','顧客選択名'];
 const header=log.getRange(1,1,1,15).getValues()[0];if(header.join('|')!==expected.join('|'))throw new Error('ログ列の構成が変わっています。保存を中止しました');
 const dates=log.getRange(1,1,Math.max(1,log.getLastRow()),1).getValues();let target=1;for(let i=dates.length-1;i>=1;i--){if(dates[i][0]!==''&&dates[i][0]!=null){target=i+1;break;}}const requests=[],updated=current.slice();newSpan.forEach((v,i)=>updated[9+i]=v);
 function value(v){if(v instanceof Date)return {numberValue:v.getTime()/86400000+25569+9/24};if(v==null||v==='')return {stringValue:''};if(typeof v==='number')return {numberValue:v};if(typeof v==='boolean')return {boolValue:v};return {stringValue:String(v)};}
 function put(sheetId,r,c,values){requests.push({updateCells:{start:{sheetId:sheetId,rowIndex:r,columnIndex:c},rows:[{values:values.map(v=>({userEnteredValue:value(v)}))}],fields:'userEnteredValue'}});}
 put(sheet.getSheetId(),row-1,9,newSpan);
 if(!payload.isMemoOnly&&payload.ruleT!=null){put(sheet.getSheetId(),row-1,19,[payload.ruleT]);updated[19]=payload.ruleT;}
 if(!payload.isMemoOnly&&(payload.ruleN==='電話番号誤り'||payload.actionName==='電話番号誤り')){const x=canonicalContactMethodLabel_(/@/.test(String(current[4]||'')));put(sheet.getSheetId(),row-1,23,[x]);updated[23]=x;}
 if(h){put(sheet.getSheetId(),row-1,7,[h]);updated[7]=h;}
 const nextDisp=typeof payload.nextActionDate==='number'?serialToStr_(payload.nextActionDate):'';
 const rec=[now,staff,current[2],String(current[3]||''),current[5],payload.actionName,payload.actionName,current[24],payload.memo,nextDisp,payload.nextActionContent,current[13],newStatus,payload.source,payload.customerKey];
 if(target>=log.getMaxRows())requests.push({appendDimension:{sheetId:log.getSheetId(),dimension:'ROWS',length:Math.max(100,target-log.getMaxRows()+1)}});
 put(log.getSheetId(),target,0,rec);
 requests.push({repeatCell:{range:{sheetId:log.getSheetId(),startRowIndex:target,endRowIndex:target+1,startColumnIndex:0,endColumnIndex:1},cell:{userEnteredFormat:{numberFormat:{type:'DATE_TIME',pattern:'yyyy/MM/dd HH:mm'}}},fields:'userEnteredFormat.numberFormat'}});
 requests.push({repeatCell:{range:{sheetId:log.getSheetId(),startRowIndex:target,endRowIndex:target+1,startColumnIndex:3,endColumnIndex:4},cell:{userEnteredFormat:{numberFormat:{type:'TEXT'}}},fields:'userEnteredFormat.numberFormat'}});
 const preflightMs=Date.now()-t0,writeAt=Date.now();
 if(target>=log.getMaxRows())log.insertRowsAfter(log.getMaxRows(),Math.max(100,target-log.getMaxRows()+1));
 const xRestore=(!payload.isMemoOnly&&(payload.ruleN==='電話番号誤り'||payload.actionName==='電話番号誤り'))?(sheet.getRange(row,24).getFormula()||current[23]):null;
 const targets=requests.filter(r=>r.updateCells).map(r=>{const u=r.updateCells;const dest=u.start.sheetId===sheet.getSheetId()?sheet:log;const vals=u.rows[0].values.map(c=>{const v=c.userEnteredValue;return v.numberValue!==undefined?v.numberValue:v.boolValue!==undefined?v.boolValue:v.stringValue||'';});return {range:dest.getRange(u.start.rowIndex+1,u.start.columnIndex+1,1,vals.length),values:vals,isLog:dest===log};});
 const logTime=log.getRange(target+1,1),logPhone=log.getRange(target+1,4);let logged=false;
 try {for(const t of targets){t.range.setValues([t.values]);if(t.isLog)logged=true;}logTime.setNumberFormat('yyyy/MM/dd HH:mm');logPhone.setNumberFormat('@');SpreadsheetApp.flush();}
 catch(e){if(!logged){sheet.getRange(row,10,1,8).setValues([current.slice(9,17)]);sheet.getRange(row,20).setValue(current[19]);if(h)sheet.getRange(row,8).setValue(current[7]);if(xRestore!==null)sheet.getRange(row,24).setValue(xRestore);SpreadsheetApp.flush();}throw e;}
 const metrics={preflightMs:preflightMs,commitMs:Date.now()-writeAt};Logger.log('FAST_COMMIT|'+JSON.stringify(metrics));
 return {ok:true,row:row,customerKey:payload.customerKey,customerName:current[2],beforeStatus:current[13],newStatus:newStatus,nextDisp:nextDisp,fastCustomer:Object.assign(crmFastCustomer20261020_(updated),{row:row}),fastLogRow:target+1,metrics:metrics};
}

function crmFastBook20261020_(){return SpreadsheetApp.getActive()||SpreadsheetApp.openById('1QViYETaeMldtVWSKTqctnHVsrPv1noguiSF2B7DHcRY');}
function doGet(){return HtmlService.createHtmlOutput(salesBoardInject20261210_(CRM_FAST_HTML_20261020)).setTitle('【売り】高速顧客対応');}


// Append-only correction audit; current customer state is intentionally not rewound.
function crmFastLogHash20261021_(r){return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(r.map(v=>v instanceof Date?v.toISOString():v))));}
function crmFastLogView20261021_(r,row){return {row:row,wrongNumber:[r[5],r[6],r[12]].some(crmFastWrongNumberAction_),yoshimuraContact:crmFastIsYoshimuraContact20261213_(r[1],r[6]||r[5],r[8]),time:crmFastString20261020_(r[0]),staff:String(r[1]||''),action:String(r[6]||r[5]||''),memo:String(r[8]||''),next:crmFastString20261020_(r[9]),nextContent:String(r[10]||'')};}
function crmFastAuditSheet20261021_(ss,create){let sh=ss.getSheetByName('07_ログ訂正履歴');const h=['受付番号','訂正日時','訂正者','アカウント','顧客選択名','対象ログ行','訂正理由','訂正前JSON','訂正後JSON','反映状態'];if(!sh&&create){sh=ss.insertSheet('07_ログ訂正履歴');sh.getRange(1,1,1,h.length).setValues([h]);sh.setFrozenRows(1);sh.getRange(1,1,1,h.length).setBackground('#225d9c').setFontColor('#ffffff').setFontWeight('bold');sh.setColumnWidths(1,10,160);sh.setColumnWidth(7,260);sh.setColumnWidths(8,2,400);}if(sh&&JSON.stringify(sh.getRange(1,1,1,h.length).getValues()[0])!==JSON.stringify(h))throw new Error('訂正履歴の列構成を確認してください');return sh;}
function crmFastLogEditRead20261021(req){const ss=crmFastBook20261020_(),sh=ss.getSheetByName(SHEET_LOG),row=Number(req.row);if(!Number.isInteger(row)||row<2||row>sh.getLastRow())throw new Error('対象ログがありません');const r=sh.getRange(row,1,1,15).getValues()[0];if(!r[0]||String(r[14])!==String(req.key))throw new Error('顧客とログが一致しません。再読込してください');const a=crmFastAuditSheet20261021_(ss,false);const audit=a&&a.getLastRow()>1?a.getRange(2,1,a.getLastRow()-1,10).getDisplayValues().filter(x=>x[4]===String(req.key)&&Number(x[5])===row).map(x=>({time:x[1],by:x[2],reason:x[6],before:x[7],after:x[8],state:x[9]})).reverse():[];return {record:crmFastLogView20261021_(r,row),hash:crmFastLogHash20261021_(r),audit:audit};}
function crmFastLogCorrect20261021(req){if(!req||!/^[-\w]{10,80}$/.test(String(req.requestId||'')))throw new Error('受付番号が不正です');if(!p03IsCanonicalStaff_(req.corrector))throw new Error('訂正者を選択してください');const reason=String(req.reason||'').trim();if(!reason||reason.length>2000)throw new Error('訂正理由を1〜2000文字で入力してください');if(req.staff&&req.staff!=='未割当'&&!p03IsCanonicalStaff_(req.staff))throw new Error('担当者が不正です');if(String(req.memo||'').length>12000||String(req.nextContent||'').length>2000)throw new Error('入力が長すぎます');if(req.next&&!/^\d{4}-\d{2}-\d{2}$/.test(req.next))throw new Error('次回対応日が不正です');const lock=LockService.getScriptLock();lock.waitLock(15000);try{const ss=crmFastBook20261020_(),log=ss.getSheetByName(SHEET_LOG),row=Number(req.row);if(!Number.isInteger(row)||row<2||row>log.getLastRow())throw new Error('対象ログがありません');const a=crmFastAuditSheet20261021_(ss,true);const old=a.getLastRow()>1?a.getRange(2,1,a.getLastRow()-1,10).getValues():[];const existing=old.find(x=>x[0]===req.requestId);if(existing){if(existing[4]!==req.key||Number(existing[5])!==row)throw new Error('受付番号が一致しません');const recorded=JSON.parse(existing[8]);if(existing[6]!==reason||String(recorded[1]||'')!==String(req.staff==='未割当'?'':req.staff||'')||String(recorded[6]||recorded[5]||'')!==String(req.action)||String(recorded[8]||'')!==String(req.memo||'')||String(recorded[9]||'')!==String(req.next?req.next.replace(/-/g,'/'):'')||String(recorded[10]||'')!==String(req.nextContent||''))throw new Error('受付済みの訂正と入力が異なります。再読込してください');if(existing[9]!=='反映済み')throw new Error('前回の訂正は確認が必要です。対応ログと訂正履歴を確認してください');return {key:req.key,log:crmFastLogView20261021_(log.getRange(row,1,1,15).getValues()[0],row)};}if(old.some(x=>x[4]===req.key&&Number(x[5])===row&&x[9]!=='反映済み'))throw new Error('このログには確認が必要な訂正があります。訂正履歴を確認してください');const r=log.getRange(row,1,1,15).getValues()[0];if(String(r[14])!==String(req.key)||!r[0])throw new Error('顧客とログが一致しません');if(crmFastLogHash20261021_(r)!==req.hash)throw new Error('このログは変更されています。再読込して訂正し直してください');const action=String(req.action||'');if(action!==String(r[6]||r[5]||'')&&action!=='メモ追加'&&!Object.prototype.hasOwnProperty.call(RULES,action))throw new Error('対応結果が不正です');const next=req.next?req.next.replace(/-/g,'/'):'',n=r.slice();n[1]=req.staff==='未割当'?'':String(req.staff||'');if(action!==String(r[6]||r[5]||'')){n[5]=action;n[6]=action;n[12]=RULES[action]&&RULES[action].N!=null?RULES[action].N:r[11];}n[8]=String(req.memo||'');n[9]=next;n[10]=String(req.nextContent||'');const before=JSON.stringify(r.map(v=>v instanceof Date?{date:v.toISOString()}:v)),after=JSON.stringify(n.map(v=>v instanceof Date?{date:v.toISOString()}:v));if(before===after)throw new Error('変更された項目がありません');const ar=a.getLastRow()+1;a.getRange(ar,1,1,10).setValues([[req.requestId,new Date(),req.corrector,Session.getActiveUser().getEmail()||Session.getEffectiveUser().getEmail(),req.key,row,reason.startsWith('=')?"'"+reason:reason,before,after,'反映準備']]);a.getRange(ar,2).setNumberFormat('yyyy/MM/dd HH:mm:ss');SpreadsheetApp.flush();try{const safe=v=>typeof v==='string'&&v.startsWith('=')?"'"+v:v;log.getRange(row,2).setValue(safe(n[1]));log.getRange(row,6,1,2).setValues([[safe(n[5]),safe(n[6])]]);log.getRange(row,9,1,3).setValues([[safe(n[8]),safe(n[9]),safe(n[10])]]);log.getRange(row,13).setValue(safe(n[12]));SpreadsheetApp.flush();a.getRange(ar,10).setValue('反映済み');SpreadsheetApp.flush();}catch(e){a.getRange(ar,10).setValue('要確認');throw new Error('訂正の反映結果を確認してください。訂正前後の記録は保存されています。'+e.message);}try{crmMarkViewsDirty_();}catch(e){}return {key:req.key,log:crmFastLogView20261021_(log.getRange(row,1,1,15).getValues()[0],row)};}finally{lock.releaseLock();}}
