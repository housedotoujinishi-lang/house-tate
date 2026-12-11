/* ============================================================
 * instant_register_20260909.gs — 13画面のワンクリック登録＋顧客カード作成
 *
 * 既存の registerParsedLead_20260707() を唯一の登録経路として再利用する。
 * そのため、必須チェック・重複防止・01/02/03/06反映ルールは既存処理と同一。
 * DriveへのPDF保存が必要なため、単純onEditではなくインストール型onEditで動かす。
 * ========================================================== */
var INSTANT_REGISTER_SHEET_20260909 = '13_反響テキスト登録';
var INSTANT_REGISTER_CHECK_20260909 = 'H4';
var INSTANT_REGISTER_STATUS_20260909 = 'I4';

/** 一度だけ実行：H4を監視するインストール型編集トリガーを作成する。 */
function setupInstantRegister_20260909(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(INSTANT_REGISTER_SHEET_20260909);
  if (!sh) throw new Error('シートが見つかりません: ' + INSTANT_REGISTER_SHEET_20260909);

  // 同じハンドラの重複トリガーを防止する。
  ScriptApp.getProjectTriggers().forEach(function(t){
    if (t.getHandlerFunction() === 'instantRegisterOnEdit_20260909') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('instantRegisterOnEdit_20260909').forSpreadsheet(ss).onEdit().create();

  sh.getRange(INSTANT_REGISTER_CHECK_20260909).insertCheckboxes().setValue(false);
  sh.getRange(INSTANT_REGISTER_STATUS_20260909).setValue('チェックで即実行');
  ss.toast('13画面の「顧客登録＋カード作成」を有効にしました。', '設定完了', 8);
  return { ok: true };
}

/** 上部メニューから同じ即時処理を実行する。 */
function registerLeadAndCreateCardNow_20260909(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(INSTANT_REGISTER_SHEET_20260909);
  if (!sh) throw new Error('シートが見つかりません: ' + INSTANT_REGISTER_SHEET_20260909);
  var cell = sh.getRange(INSTANT_REGISTER_CHECK_20260909);
  cell.setValue(true);
  return instantRegisterOnEdit_20260909({ source:ss, range:cell, value:'TRUE' });
}

/** H4のチェックで、登録→全一覧反映→03で新規顧客選択→カードPDF作成まで行う。 */
function instantRegisterOnEdit_20260909(e){
  if (!e || !e.range) return;
  var sh = e.range.getSheet();
  if (sh.getName() !== INSTANT_REGISTER_SHEET_20260909) return;
  if (e.range.getA1Notation() !== INSTANT_REGISTER_CHECK_20260909) return;
  var checked = (e.value === true || e.value === 'TRUE' || e.range.getValue() === true);
  if (!checked) return;

  var ss = e.source || sh.getParent();
  var registered = null;
  try {
    sh.getRange(INSTANT_REGISTER_STATUS_20260909).setValue('登録・反映中…');
    SpreadsheetApp.flush();

    // 既存の正規登録経路。必須不足・重複疑いでは既存データを書き換えず中止する。
    registered = registerParsedLead_20260707();
    if (!registered || !registered.key) throw new Error('登録結果から顧客キーを取得できませんでした');

    var displayName = instantSelectRegisteredCustomer_20260909_(ss, registered.key);
    sh.getRange(INSTANT_REGISTER_STATUS_20260909).setValue('カード作成中…');
    SpreadsheetApp.flush();

    var card = createImmediateCustomerCard_20260909_(ss);
    sh.getRange(INSTANT_REGISTER_STATUS_20260909).setValue('✅登録・反映・カード作成完了');
    ss.toast('顧客登録とカード作成が完了しました。03画面で新規顧客を選択済みです。', '即時登録', 12);
    return { ok:true, row:registered.row, key:registered.key, displayName:displayName, card:card };
  } catch (err) {
    var prefix = registered && registered.key ? '⚠登録・反映済み／カード作成失敗: ' : '⚠登録中止: ';
    try { sh.getRange(INSTANT_REGISTER_STATUS_20260909).setValue(prefix + err.message); } catch (_) {}
    try { ss.toast(prefix + err.message, '即時登録', 12); } catch (_) {}
    return { ok:false, registered:!!(registered && registered.key), error:err.message };
  } finally {
    try { e.range.setValue(false); } catch (_) {}
  }
}

/** 登録した完全キーを03の選択候補から引き、B5/Z1へ安全に同期する。 */
function instantSelectRegisteredCustomer_20260909_(ss, key){
  refreshCustomerSelectorList_();
  var sh03 = ss.getSheetByName(SHEET_ACTION);
  if (!sh03) throw new Error('シートが見つかりません: ' + SHEET_ACTION);
  var pairs = sh03.getRange(2, 26, 999, 2).getDisplayValues();
  var displayName = '';
  for (var i = 0; i < pairs.length; i++){
    if (String(pairs[i][1] || '').trim() === String(key || '').trim()){
      displayName = String(pairs[i][0] || '').trim();
      break;
    }
  }
  if (!displayName) throw new Error('登録済みですが、03の顧客選択候補に反映できませんでした');
  sh03.getRange('B5').setValue(displayName);
  sh03.getRange('Z1').setValue(key);
  SpreadsheetApp.flush();
  try { refreshHistoryForSelected_(); } catch (_) {}
  return displayName;
}

/** 選択中の新規顧客1名を初回カードとして本番月フォルダへ出力する。 */
function createImmediateCustomerCard_20260909_(ss){
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var got = fpdfCollectSelectedCard_(ss, today);
  if (!got.card) throw new Error(got.reason || '顧客カードを作成できませんでした');

  var card = got.card;
  var opts = {
    kind: '顧客登録即時発行', withList:false, cards:[card],
    dateLabel:fpdfFmtYmdW_(today), createdLabel:fpdfFmtYmdHm_(now), author:fpdfAuthor_()
  };
  var html = fpdfBuildHtml_(opts);
  var folder = fpdfTargetFolder_(today, '');
  var safe = function(s){ return fpdfStr_(s).replace(/[\\/:*?"<>|]/g, '_'); };
  var base = safe(card.custNo) + '_' + safe(card.name) + '_追客カード_' + fpdfFmtCompact_(now) + '.pdf';
  var name = fpdfUniqueName_(folder, base, now);
  var file = fpdfSavePdf_(folder, name, html);

  fpdfWriteLog_(ss, {
    createdAt:now, author:opts.author, targetDate:fpdfFmtYmd_(today), count:1,
    custNos:[card.custNo], url:file.getUrl(), kind:'顧客登録即時発行',
    isReissue:false, version:1, fileName:name,
    note:'13_反響テキスト登録の即時登録ボタンから初回発行'
  });
  return { ok:true, url:file.getUrl(), fileName:name, custNo:card.custNo };
}


/* ============================================================
 * 00_操作盤：新規客を今すぐ一括取込（イエウール＋おうちクラベル）
 * ========================================================== */
var MANUAL_IMPORT_BUTTON_TITLE_20260909 = '新規客を今すぐ取り込む';

/** 操作盤の画像ボタンから実行する公開関数。Gmailは読み取りのみで、メール自体は変更しない。 */
function importAllNewLeadsNow(){ return crmRunLeadImports_(true); }

/** 00_操作盤 D5 に一括取込ボタンを設置・更新する。 */
function setupManualImportButton_20260909(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('00_操作盤');
  if (!sh) throw new Error('シートが見つかりません: 00_操作盤');
  var cell = sh.getRange('D5');
  cell.setValue('▶ 新規客を今すぐ取込')
    .setBackground('#1f3a6e').setFontColor('#ffffff').setFontWeight('bold').setFontSize(11)
    .setHorizontalAlignment('left').setVerticalAlignment('middle')
    .setBorder(true, true, true, true, true, true, '#ffd633', SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  if (sh.getRowHeight(5) < 64) sh.setRowHeight(5, 64);
  var blob = Utilities.newBlob(Utilities.base64Decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='), 'image/png', 'manual_import_button.png');
  var images = sh.getImages();
  var image = null;
  for (var i = 0; i < images.length; i++){
    if (images[i].getAltTextTitle() === MANUAL_IMPORT_BUTTON_TITLE_20260909){ image = images[i]; break; }
  }
  if (image) image.replace(blob);
  else image = sh.insertImage(blob, 4, 5);
  image.setAnchorCell(sh.getRange('D5'))
    .setAnchorCellXOffset(4).setAnchorCellYOffset(8)
    .setWidth(240).setHeight(48)
    .setAltTextTitle(MANUAL_IMPORT_BUTTON_TITLE_20260909)
    .setAltTextDescription('クリックするとイエウールとおうちクラベルの新規反響をGmailから取り込みます。')
    .assignScript('importAllNewLeadsNow');
  SpreadsheetApp.flush();
  ss.setActiveSheet(sh);
  ss.toast('操作盤に「新規客を今すぐ取り込む」ボタンを設置しました。', '設定完了', 6);
  return {ok:true,sheet:sh.getName(),anchor:image.getAnchorCell().getA1Notation(),script:image.getScript(),title:image.getAltTextTitle()};
}
