const DONET_SPREADSHEET_ID = '1QViYETaeMldtVWSKTqctnHVsrPv1noguiSF2B7DHcRY';
const DONET_QUEUE_SHEET = '12_DoNET登録キュー';
const DONET_GMAIL_QUERY = 'newer_than:2d -in:trash {イエウール すまいステップ 住まいステップ "sumai-step.com/partner/conversions/" おうちクラベル SUUMO "LIFULL HOME\'S"} -"ステータスに変更されました" -"審査後課金対象" -"新着コメントがあります" -"運営事務局より新着コメント"';
const DONET_HEADERS = ['キューID','受信日時','メールID','媒体','顧客ID','顧客名','電話番号','担当者','メール原文','登録状態','ロック日時','実行端末','実行回数','DoNET顧客番号','登録日時','エラーコード','エラー内容','最終更新日時','手動実行','除外理由'];

function doPost(e) {
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    verifyToken_(req.token);
    if (req.action === 'list') return json_(listPending_());
    if (req.action === 'listTestCandidates') return json_(listTestCandidates_());
    if (req.action === 'getTestItem') return json_(getTestItem_(req.queueId));
    if (req.action === 'claim') return json_(claimNext_(req.device));
    if (req.action === 'claimById') return json_(claimById_(req.queueId, req.device));
    if (req.action === 'complete') return json_(finish_(req.queueId, '確認画面待ち', req.device, '', req.result));
    if (req.action === 'registered') return json_(finish_(req.queueId, '登録完了', req.device, '', req.result));
    if (req.action === 'fail') return json_(finish_(req.queueId, '要確認', req.device, req.error || '不明なエラー', null));
    return json_({success:false,error:'未対応のactionです'});
  } catch (err) {
    return json_({success:false,error:String(err && err.message || err)});
  }
}

function setupDoNetQueue() {
  const ss = SpreadsheetApp.openById(DONET_SPREADSHEET_ID);
  const sh = ss.getSheetByName(DONET_QUEUE_SHEET) || ss.insertSheet(DONET_QUEUE_SHEET);
  sh.getRange(1,1,1,DONET_HEADERS.length).setValues([DONET_HEADERS]).setFontWeight('bold').setBackground('#dbeafe');
  sh.setFrozenRows(1);
  sh.hideColumns(9);
  PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', ss.getId());
}

function enqueueDoNetMail(rawMail, meta) {
  meta = meta || {};
  if (!rawMail) throw new Error('メール原文が空です');
  const sh = sheet_();
  const mailId = String(meta.messageId || '');
  if (mailId && sh.getLastRow() > 1) {
    const found = sh.getRange(2,3,sh.getLastRow()-1,1).createTextFinder(mailId).matchEntireCell(true).findNext();
    if (found) return {success:true,duplicate:true,queueId:sh.getRange(found.getRow(),1).getValue()};
  }
  const id = Utilities.getUuid();
  sh.appendRow([id,new Date(),mailId,meta.source||'',meta.customerId||'',meta.customerName||'',meta.phone||'',meta.assignee||'',rawMail,'登録待ち','','',0,'','','','','',false,'']);
  sh.getRange(sh.getLastRow(),18).setValue(new Date());
  return {success:true,queueId:id};
}

function installDoNetGmailQueue() {
  setupDoNetQueue();
  const props = PropertiesService.getScriptProperties();
  props.setProperty('GMAIL_QUEUE_STARTED_AT_MS', String(Date.now()));
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'pollDoNetGmailQueue')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('pollDoNetGmailQueue').timeBased().everyMinutes(1).create();
  return {success:true,startedAt:props.getProperty('GMAIL_QUEUE_STARTED_AT_MS'),intervalMinutes:1};
}

function pollDoNetGmailQueue() {
  const props = PropertiesService.getScriptProperties();
  const startedAt = Number(props.getProperty('GMAIL_QUEUE_STARTED_AT_MS') || 0);
  if (!startedAt) throw new Error('installDoNetGmailQueue を先に実行してください');
  // Gmail読み取り上限対策（2026-12-11）:
  // 毎分トリガーのままでも、実際のGmail検索は5分間隔・前回確認以降の差分だけに絞る。
  // （毎分50スレッドを総なめする旧動作は1日あたりの読み取り上限を使い切り、日中ずっと失敗していた）
  const now = Date.now();
  const lastPoll = Number(props.getProperty('DONET_POLL_LAST_MS') || 0);
  if (now - lastPoll < 270000) return {success:true,skipped:true,reason:'前回確認から5分未満のため見送り'};
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return {success:true,skipped:true,reason:'別の取込処理が実行中です'};
  try {
    let added = 0, scanned = 0;
    const sinceSec = Math.floor(Math.max(startedAt, lastPoll - 600000) / 1000);
    const threads = GmailApp.search(DONET_GMAIL_QUERY + ' after:' + sinceSec, 0, 20);
    for (const thread of threads) {
      for (const message of thread.getMessages()) {
        if (message.getDate().getTime() <= startedAt) continue;
        scanned++;
        const rawMail = message.getPlainBody() || stripHtmlForQueue_(message.getBody());
        const source = classifyDoNetMail_(rawMail, message.getSubject());
        if (!source) continue;
        const result = enqueueDoNetMail(rawMail, {
          messageId: message.getId(),
          source,
          customerName: firstMailField_(rawMail, ['姓名','氏名','氏名（漢字）','名前']),
          phone: firstMailField_(rawMail, ['電話番号','発信者番号'])
        });
        if (!result.duplicate) added++;
      }
    }
    // 成功した時だけ確認時刻を進める（失敗時は次回60秒後に再試行される）
    props.setProperty('DONET_POLL_LAST_MS', String(now));
    return {success:true,added,scanned};
  } finally {
    lock.releaseLock();
  }
}

function enqueueLatestSupportedMailForTest() {
  const query = DONET_GMAIL_QUERY.replace('newer_than:2d', 'newer_than:30d');
  const messages = [];
  for (const thread of GmailApp.search(query, 0, 100)) {
    for (const message of thread.getMessages()) messages.push(message);
  }
  messages.sort((a,b) => b.getDate().getTime() - a.getDate().getTime());
  for (const message of messages) {
    const rawMail = message.getPlainBody() || stripHtmlForQueue_(message.getBody());
    const source = classifyDoNetMail_(rawMail, message.getSubject());
    if (!source) continue;
    const result = enqueueDoNetMail(rawMail, {
      messageId: message.getId(),
      source,
      customerName: firstMailField_(rawMail, ['姓名','氏名','氏名（漢字）','名前']),
      phone: firstMailField_(rawMail, ['電話番号','発信者番号'])
    });
    return {success:true,source,messageDate:message.getDate(),duplicate:!!result.duplicate,queueId:result.queueId};
  }
  return {success:false,error:'過去30日以内に対象メールが見つかりません'};
}

function enqueueLatestOuchiKuraberuMailForTest() {
  const query = 'newer_than:90d -in:trash {おうちクラベル おうちダイレクト "satei.partners-od.jp/assessments/"} -"ステータスに変更されました" -"審査後課金対象"';
  const messages = [];
  for (const thread of GmailApp.search(query, 0, 100)) {
    for (const message of thread.getMessages()) messages.push(message);
  }
  messages.sort((a,b) => b.getDate().getTime() - a.getDate().getTime());
  for (const message of messages) {
    const rawMail = message.getPlainBody() || stripHtmlForQueue_(message.getBody());
    const source = classifyDoNetMail_(rawMail, message.getSubject());
    if (source !== 'おうちクラベル') continue;
    const result = enqueueDoNetMail(rawMail, {
      messageId: message.getId(),
      source,
      customerName: firstMailField_(rawMail, ['姓名','氏名','氏名（漢字）','名前']),
      phone: firstMailField_(rawMail, ['電話番号','発信者番号'])
    });
    const sh = sheet_();
    const queueCell = sh.getRange('A:A').createTextFinder(String(result.queueId)).matchEntireCell(true).findNext();
    const status = queueCell ? String(sh.getRange(queueCell.getRow(), 10).getValue() || '') : '';
    const output = {
      success:true,
      source,
      subject:message.getSubject(),
      messageDate:message.getDate(),
      duplicate:!!result.duplicate,
      queueId:result.queueId,
      status
    };
    console.log(JSON.stringify(output));
    return output;
  }
  const output = {success:false,error:'過去90日以内におうちクラベルの査定依頼が見つかりません'};
  console.log(JSON.stringify(output));
  return output;
}

function enqueueLatestSumaiStepMailForTest() {
  const query = 'newer_than:90d -in:trash "sumai-step.com/partner/conversions/" -"ステータスに変更されました" -"審査後課金対象"';
  const messages = [];
  for (const thread of GmailApp.search(query, 0, 100)) {
    for (const message of thread.getMessages()) messages.push(message);
  }
  messages.sort((a,b) => b.getDate().getTime() - a.getDate().getTime());
  for (const message of messages) {
    const rawMail = message.getPlainBody() || stripHtmlForQueue_(message.getBody());
    const source = classifyDoNetMail_(rawMail, message.getSubject());
    if (source !== '住まいステップ') continue;
    const result = enqueueDoNetMail(rawMail, {
      messageId: message.getId(),
      source,
      customerName:'',
      phone:''
    });
    const sh = sheet_();
    const queueCell = sh.getRange('A:A').createTextFinder(String(result.queueId)).matchEntireCell(true).findNext();
    const status = queueCell ? String(sh.getRange(queueCell.getRow(), 10).getValue() || '') : '';
    if (queueCell) sh.getRange(queueCell.getRow(), 19).setValue(true);
    const output = {
      success:true,
      source,
      subject:message.getSubject(),
      messageDate:message.getDate(),
      duplicate:!!result.duplicate,
      queueId:result.queueId,
      status
    };
    console.log(JSON.stringify(output));
    return output;
  }
  const output = {success:false,error:'過去90日以内に住まいステップの査定依頼通知が見つかりません'};
  console.log(JSON.stringify(output));
  return output;
}

function enqueueLatestSuumoBuyerMailForTest() {
  const query = 'newer_than:90d -in:trash {SUUMO ＳＵＵＭＯ} "問合せ物件" "お客様プロフィール"';
  const messages = [];
  for (const thread of GmailApp.search(query, 0, 100)) {
    for (const message of thread.getMessages()) messages.push(message);
  }
  messages.sort((a,b) => b.getDate().getTime() - a.getDate().getTime());
  for (const message of messages) {
    const rawMail = message.getPlainBody() || stripHtmlForQueue_(message.getBody());
    const source = classifyDoNetMail_(rawMail, message.getSubject());
    if (source !== 'SUUMO') continue;
    const result = enqueueDoNetMail(rawMail, {
      messageId: message.getId(),
      source,
      customerName:firstMailField_(rawMail, ['氏名（漢字）','氏名','名前']),
      phone:firstMailField_(rawMail, ['電話番号'])
    });
    const sh = sheet_();
    const queueCell = sh.getRange('A:A').createTextFinder(String(result.queueId)).matchEntireCell(true).findNext();
    const status = queueCell ? String(sh.getRange(queueCell.getRow(), 10).getValue() || '') : '';
    if (queueCell && status === '登録待ち') sh.getRange(queueCell.getRow(), 19).setValue(true);
    const output = {
      success:true,
      source,
      subject:message.getSubject(),
      messageDate:message.getDate(),
      duplicate:!!result.duplicate,
      queueId:result.queueId,
      status
    };
    console.log(JSON.stringify(output));
    return output;
  }
  const output = {success:false,error:'過去90日以内にSUUMOの購入反響が見つかりません'};
  console.log(JSON.stringify(output));
  return output;
}

function enqueueLatestHomesBuyerMailForTest() {
  const query = 'newer_than:90d -in:trash {"LIFULL HOME\'S" "LIFULL HOME" support@homes.co.jp} "自社管理番号" "問合せ番号"';
  const messages = [];
  for (const thread of GmailApp.search(query, 0, 100)) {
    for (const message of thread.getMessages()) messages.push(message);
  }
  messages.sort((a,b) => b.getDate().getTime() - a.getDate().getTime());
  for (const message of messages) {
    const rawMail = message.getPlainBody() || stripHtmlForQueue_(message.getBody());
    if (rawMail.includes('電話問合せがありました') || rawMail.includes('■着信情報')) continue;
    const source = classifyDoNetMail_(rawMail, message.getSubject());
    if (source !== "HOME'S") continue;
    const result = enqueueDoNetMail(rawMail, {
      messageId: message.getId(),
      source,
      customerName:firstMailField_(rawMail, ['名前','氏名（漢字）','氏名']),
      phone:firstMailField_(rawMail, ['電話番号'])
    });
    const sh = sheet_();
    const queueCell = sh.getRange('A:A').createTextFinder(String(result.queueId)).matchEntireCell(true).findNext();
    const status = queueCell ? String(sh.getRange(queueCell.getRow(), 10).getValue() || '') : '';
    if (queueCell && status === '登録待ち') sh.getRange(queueCell.getRow(), 19).setValue(true);
    const output = {
      success:true,
      source,
      kind:'通常問い合わせ',
      subject:message.getSubject(),
      messageDate:message.getDate(),
      duplicate:!!result.duplicate,
      queueId:result.queueId,
      status
    };
    console.log(JSON.stringify(output));
    return output;
  }
  const output = {success:false,error:'過去90日以内にHOME\'Sの通常問い合わせが見つかりません'};
  console.log(JSON.stringify(output));
  return output;
}

function retryLatestFailedQueueForTest() {
  const sh = sheet_();
  const values = sh.getDataRange().getValues();
  for (let r = values.length - 1; r >= 1; r--) {
    const status = String(values[r][9] || '');
    if (status !== '要確認' && status !== '登録中') continue;
    const row = r + 1;
    sh.getRange(row, 10).setValue('登録待ち');
    sh.getRange(row, 11).clearContent();
    sh.getRange(row, 12).clearContent();
    sh.getRange(row, 17).clearContent();
    sh.getRange(row, 18).setValue(new Date());
    return {success:true,queueId:String(values[r][0]),customerName:String(values[r][5]||''),previousStatus:status};
  }
  return {success:false,error:'再試行できるキューがありません'};
}

function retryLatestSumaiStepQueueForTest() {
  const sh = sheet_();
  const values = sh.getDataRange().getValues();
  for (let r = values.length - 1; r >= 1; r--) {
    if (String(values[r][3] || '') !== '住まいステップ') continue;
    const row = r + 1;
    const previousStatus = String(values[r][9] || '');
    sh.getRange(row, 10).setValue('登録待ち');
    sh.getRange(row, 11).clearContent();
    sh.getRange(row, 12).clearContent();
    sh.getRange(row, 17).clearContent();
    sh.getRange(row, 18).setValue(new Date());
    sh.getRange(row, 19).setValue(true);
    sh.getRange(row, 20).setValue('住まいステップ動作テスト');
    const output = {success:true,queueId:String(values[r][0]),previousStatus,status:'登録待ち'};
    console.log(JSON.stringify(output));
    return output;
  }
  const output = {success:false,error:'住まいステップのテストキューがありません'};
  console.log(JSON.stringify(output));
  return output;
}

function retryLatestHomesQueueForTest() {
  const sh = sheet_();
  const values = sh.getDataRange().getValues();
  for (let r = values.length - 1; r >= 1; r--) {
    if (String(values[r][3] || '') !== "HOME'S") continue;
    const row = r + 1;
    const previousStatus = String(values[r][9] || '');
    sh.getRange(row, 10).setValue('登録待ち');
    sh.getRange(row, 11).clearContent();
    sh.getRange(row, 12).clearContent();
    sh.getRange(row, 17).clearContent();
    sh.getRange(row, 18).setValue(new Date());
    sh.getRange(row, 19).setValue(true);
    sh.getRange(row, 20).setValue("HOME'S動作テスト");
    const output = {success:true,queueId:String(values[r][0]),previousStatus,status:'登録待ち'};
    console.log(JSON.stringify(output));
    return output;
  }
  const output = {success:false,error:"HOME'Sのテストキューがありません"};
  console.log(JSON.stringify(output));
  return output;
}

function retryCurrentTestQueueItem() {
  const queueId = '15622b02-5824-4c95-bd1b-ac0331454500';
  const sh = sheet_();
  const cell = sh.getRange('A:A').createTextFinder(queueId).matchEntireCell(true).findNext();
  if (!cell) throw new Error('対象のテストキューが見つかりません');
  const row = cell.getRow();
  const previousStatus = String(sh.getRange(row, 10).getValue() || '');
  sh.getRange(row, 10).setValue('登録待ち');
  sh.getRange(row, 11).clearContent();
  sh.getRange(row, 12).clearContent();
  sh.getRange(row, 17).clearContent();
  sh.getRange(row, 18).setValue(new Date());
  return {success:true,queueId,previousStatus,status:'登録待ち'};
}

function markCurrentTestQueueConfirmed() {
  return finish_(
    '15622b02-5824-4c95-bd1b-ac0331454500',
    '確認画面待ち',
    '店舗PC',
    '',
    {stoppedBeforeFinalSubmit:true,manualAssist:true,source:'イエウール'}
  );
}

function excludeQueuedStatusChangeNotifications() {
  const sh = sheet_();
  const values = sh.getDataRange().getValues();
  let excluded = 0;
  for (let r = 1; r < values.length; r++) {
    const rawMail = String(values[r][8] || '');
    const status = String(values[r][9] || '');
    if (!isDoNetStatusChangeNotification_('', rawMail) || status === '除外') continue;
    const row = r + 1;
    sh.getRange(row, 10).setValue('除外');
    sh.getRange(row, 11).clearContent();
    sh.getRange(row, 12).clearContent();
    sh.getRange(row, 17).clearContent();
    sh.getRange(row, 18).setValue(new Date());
    sh.getRange(row, 20).setValue('媒体のステータス変更・コメント通知');
    excluded++;
  }
  return {success:true,excluded};
}

function classifyDoNetMail_(text, subject) {
  const raw = String(text || '');
  if (isDoNetStatusChangeNotification_(subject, raw)) return '';
  if ((raw.includes('ＳＵＵＭＯ') || raw.includes('SUUMO')) && raw.includes('問合せ物件') && raw.includes('お客様プロフィール')) return 'SUUMO';
  if ((raw.includes('LIFULL HOME') || raw.includes('support@homes.co.jp')) && raw.includes('自社管理番号') && raw.includes('問合せ番号')) return "HOME'S";
  if (raw.includes('satei.partners-od.jp/assessments/') || (raw.includes('■オーナー情報') && raw.includes('■査定依頼情報'))) return 'おうちクラベル';
  if (/https:\/\/sumai-step\.com\/partner\/conversions\/[A-Za-z0-9-]+/.test(raw) && (raw.includes('反響番号') || raw.includes('査定依頼'))) return '住まいステップ';
  if (raw.includes('反響送信日時') && (raw.includes('管理番号') || raw.includes('アンケート結果'))) return '住まいステップ';
  if ((raw.includes('イエウール') || raw.includes('査定依頼')) && raw.includes('物件住所') && raw.includes('電話番号')) return 'イエウール';
  return '';
}

function isDoNetStatusChangeNotification_(subject, text) {
  const combined = String(subject || '') + '\n' + String(text || '');
  return /ステータス(?:が|を|の)?[^\n]{0,30}変更|ステータスに変更されました|審査後課金対象|課金対象外|審査結果のお知らせ|反響管理画面に運営事務局より新着コメント|運営事務局より新着コメント|新着コメントがあります/.test(combined);
}

function firstMailField_(text, labels) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  for (const label of labels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('^' + escaped + '[ \\t　]*(?:[:：]|\\t)[ \\t　]*(.+)$');
    for (const line of lines) {
      const match = line.trim().replace(/^[■・][ \\t　]*/, '').match(re);
      if (match && match[1].trim()) return match[1].trim();
    }
  }
  return '';
}

function stripHtmlForQueue_(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>|<\/div>|<\/tr>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function claimNext_(device) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('別の端末が処理中です');
  try {
    const sh = sheet_(), values = sh.getDataRange().getValues();
    const now = new Date();
    const rowIndexes = Array.from({length:Math.max(0,values.length-1)},(_,i)=>i+1)
      .sort((a,b)=>Number(Boolean(values[b][18]))-Number(Boolean(values[a][18])) || a-b);
    for (const r of rowIndexes) {
      const status=String(values[r][9]||'');
      const lockedAt=values[r][10] instanceof Date ? values[r][10] : null;
      const stale=status==='登録中' && lockedAt && now-lockedAt>10*60*1000;
      if (status!=='登録待ち' && !stale) continue;
      if (isDoNetStatusChangeNotification_('', values[r][8])) {
        sh.getRange(r+1,10).setValue('除外');
        sh.getRange(r+1,11).clearContent();
        sh.getRange(r+1,12).clearContent();
        sh.getRange(r+1,18).setValue(now);
        sh.getRange(r+1,20).setValue('媒体のステータス変更・コメント通知');
        continue;
      }
      sh.getRange(r+1,10,1,9).setValues([['登録中',now,device||'',Number(values[r][12]||0)+1,values[r][13]||'',values[r][14]||'',values[r][15]||'',values[r][16]||'',now]]);
      return {success:true,item:{queueId:String(values[r][0]),receivedAt:values[r][1],messageId:String(values[r][2]||''),source:String(values[r][3]||''),customerId:String(values[r][4]||''),customerName:String(values[r][5]||''),phone:String(values[r][6]||''),assignee:String(values[r][7]||''),rawMail:String(values[r][8]||'')}};
    }
    return {success:true,item:null};
  } finally { lock.releaseLock(); }
}

function listPending_() {
  const sh = sheet_(), values = sh.getDataRange().getValues();
  const items = [];
  for (let r = 1; r < values.length; r++) {
    const status = String(values[r][9] || '');
    if (status !== '登録待ち') continue;
    if (isDoNetStatusChangeNotification_('', values[r][8])) continue;
    const rawMail = String(values[r][8] || '');
    const source = String(values[r][3] || '');
    const customerName = String(values[r][5] || '') || firstMailField_(rawMail, ['姓名','氏名','氏名（漢字）','名前']);
    const phone = String(values[r][6] || '') || firstMailField_(rawMail, ['電話番号','発信者番号']);
    const warnings = [];
    if (!customerName) warnings.push(source === '住まいステップ' ? '氏名は媒体画面から取得' : '氏名を要確認');
    if (!phone) warnings.push(source === '住まいステップ' ? '電話番号は媒体画面から取得' : '電話番号を要確認');
    items.push({
      queueId:String(values[r][0]),
      receivedAt:values[r][1],
      source,
      customerName,
      phone,
      assignee:String(values[r][7] || ''),
      manual:Boolean(values[r][18]),
      warnings
    });
  }
  items.sort((a,b) => Number(b.manual) - Number(a.manual) || new Date(a.receivedAt) - new Date(b.receivedAt));
  return {success:true,items};
}

function listTestCandidates_() {
  const wanted = ['イエウール','住まいステップ','おうちクラベル','SUUMO',"HOME'S"];
  const sh = sheet_(), values = sh.getDataRange().getValues();
  const latest = {};
  for (let r = values.length - 1; r >= 1; r--) {
    const source = String(values[r][3] || '');
    if (!wanted.includes(source) || latest[source]) continue;
    const rawMail = String(values[r][8] || '');
    const status = String(values[r][9] || '');
    if (!rawMail || status === '除外' || isDoNetStatusChangeNotification_('', rawMail)) continue;
    const customerName = String(values[r][5] || '') || firstMailField_(rawMail, ['姓名','氏名','氏名（漢字）','名前']);
    const phone = String(values[r][6] || '') || firstMailField_(rawMail, ['電話番号','発信者番号']);
    latest[source] = {
      queueId:String(values[r][0]),
      receivedAt:values[r][1],
      source,
      customerName,
      phone,
      status,
      testOnly:true,
      warnings:[source === '住まいステップ' && !customerName ? '氏名は媒体画面から取得' : '', '最終登録しないテスト'].filter(Boolean)
    };
  }
  const items = wanted.map(source => latest[source]).filter(Boolean);
  const missing = wanted.filter(source => !latest[source]);
  return {success:true,items,missing,testOnly:true};
}

function getTestItem_(queueId) {
  if (!queueId) throw new Error('queueIdがありません');
  const sh = sheet_();
  const cell = sh.getRange('A:A').createTextFinder(String(queueId)).matchEntireCell(true).findNext();
  if (!cell || cell.getRow() === 1) throw new Error('テスト対象が見つかりません');
  const values = sh.getRange(cell.getRow(), 1, 1, DONET_HEADERS.length).getValues()[0];
  const rawMail = String(values[8] || '');
  if (!rawMail || String(values[9] || '') === '除外' || isDoNetStatusChangeNotification_('', rawMail)) throw new Error('このデータはテスト対象にできません');
  return {success:true,item:{queueId:String(values[0]),receivedAt:values[1],messageId:String(values[2]||''),source:String(values[3]||''),customerId:String(values[4]||''),customerName:String(values[5]||''),phone:String(values[6]||''),assignee:String(values[7]||''),rawMail,testOnly:true}};
}

function claimById_(queueId, device) {
  if (!queueId) throw new Error('queueIdがありません');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('別の端末が処理中です');
  try {
    const sh = sheet_();
    const cell = sh.getRange('A:A').createTextFinder(String(queueId)).matchEntireCell(true).findNext();
    if (!cell || cell.getRow() === 1) throw new Error('対象キューが見つかりません');
    const row = cell.getRow();
    const values = sh.getRange(row, 1, 1, DONET_HEADERS.length).getValues()[0];
    const status = String(values[9] || '');
    const lockedAt = values[10] instanceof Date ? values[10] : null;
    const stale = status === '登録中' && lockedAt && new Date() - lockedAt > 10 * 60 * 1000;
    if (status !== '登録待ち' && !stale) throw new Error('この案件は現在「' + status + '」です。対象一覧を読み直してください');
    if (isDoNetStatusChangeNotification_('', values[8])) {
      sh.getRange(row,10).setValue('除外');
      sh.getRange(row,11).clearContent();
      sh.getRange(row,12).clearContent();
      sh.getRange(row,18).setValue(new Date());
      sh.getRange(row,20).setValue('媒体のステータス変更・コメント通知');
      throw new Error('媒体の通知メールだったため除外しました');
    }
    const now = new Date();
    sh.getRange(row,10,1,9).setValues([['登録中',now,device||'',Number(values[12]||0)+1,values[13]||'',values[14]||'',values[15]||'',values[16]||'',now]]);
    return {success:true,item:{queueId:String(values[0]),receivedAt:values[1],messageId:String(values[2]||''),source:String(values[3]||''),customerId:String(values[4]||''),customerName:String(values[5]||''),phone:String(values[6]||''),assignee:String(values[7]||''),rawMail:String(values[8]||'')}};
  } finally { lock.releaseLock(); }
}

function finish_(queueId, status, device, error, result) {
  if (!queueId) throw new Error('queueIdがありません');
  const sh=sheet_(), cell=sh.getRange('A:A').createTextFinder(String(queueId)).matchEntireCell(true).findNext();
  if (!cell) throw new Error('対象キューが見つかりません');
  const row=cell.getRow(), now=new Date();
  sh.getRange(row,10).setValue(status); sh.getRange(row,12).setValue(device||'');
  sh.getRange(row,17).setValue(error||''); sh.getRange(row,18).setValue(now);
  if (status === '登録完了') sh.getRange(row,15).setValue(now);
  if (result) sh.getRange(row,16).setValue(JSON.stringify(result));
  return {success:true,queueId:queueId,status:status};
}

function verifyToken_(token) {
  const expected=PropertiesService.getScriptProperties().getProperty('QUEUE_TOKEN');
  if (!expected) throw new Error('スクリプトプロパティ QUEUE_TOKEN が未設定です');
  if (!token || token !== expected) throw new Error('認証に失敗しました');
}
function sheet_() {
  const id=PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('setupDoNetQueue を先に実行してください');
  const sh=SpreadsheetApp.openById(id).getSheetByName(DONET_QUEUE_SHEET);
  if (!sh) throw new Error(DONET_QUEUE_SHEET+' がありません'); return sh;
}
function json_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
