/** イエイ査定依頼。既存Gmail API差分・ロック・登録・完了ID確認を使用。 */
function yeayParse_(body, mid, received) {
  body = String(body || '').replace(/\r\n?/g, '\n');
  var fields = {}, re = /^[ \t　]*［([^］\n]+)］[ \t　]*\n([\s\S]*?)(?=^[ \t　]*［|^▼|管理画面から|今後とも|※本メール|━|$(?![\s\S]))/gm, match;
  while ((match = re.exec(body))) fields[match[1].trim()] = match[2].trim();
  var nameLines = (fields['姓名'] || '').split('\n').map(function(s){return s.trim();}).filter(Boolean);
  var contact = fields['連絡先'] || '';
  function line(label) { var m = contact.match(new RegExp('^' + label + '[：:][ \\t]*([^\\n]*)', 'm')); return m ? m[1].trim() : ''; }
  var name = (nameLines[0] || '').replace(/[（(].*$/, '').trim();
  var furi = (nameLines.slice(1).join(' ') || ((nameLines[0] || '').match(/[（(]([^）)]+)[）)]/) || [])[1] || '').replace(/^[（(]|[）)]$/g, '').trim();
  var telRaw = line('電話番号1'), digits = telRaw.replace(/\D/g,''), mail = line('E-mailアドレス');
  var telValid = /^0\d{9,10}$/.test(digits) && !/^(\d)\1+$/.test(digits) && !/^000/.test(digits);
  var tel = digits.length === 11 ? digits.slice(0,3)+'-'+digits.slice(3,7)+'-'+digits.slice(7) : digits;
  var stamp = body.match(/[（(](\d{4}-\d{2}-\d{2})[ \t]+(\d{2}:\d{2}:\d{2})[）)]/);
  var date = stamp ? new Date(stamp[1]+'T'+stamp[2]+'+09:00') : new Date(received);
  if (!isFinite(date.getTime())) throw new Error('イエイ受付日時が不正です');
  var ptype = fields['物件種別'] || '', area = fields['建物(専有)面積'] || '';
  return {mid:mid, recvRaw:stamp ? stamp[1]+' '+stamp[2] : '', receiptObj:date,
    leadId:'YEAY-'+mid, detailUrl:'', name:name, furi:furi, telRaw:telRaw,tel:tel,telValid:telValid,
    tel2:line('電話番号2'),mail:mail,addr:fields['物件所在地'] || '',ptype:ptype,
    owner:fields['ご名義'] || '',genkyo:fields['現況'] || '',built:fields['築年'] || '',layout:fields['間取り'] || '',
    bArea:/マンション/.test(ptype)?'':area,eArea:/マンション/.test(ptype)?area:'',lArea:fields['土地面積'] || '',
    when:fields['売却時期'] || '',reason:fields['ご依頼理由'] || '',reasonOther:'',live:fields['住所'] || '',
    assessment:fields['査定方法'] || '',assessmentType:fields['査定種別'] || '',age:fields['年齢'] || '',
    contactDay:fields['連絡希望日'] || '',contactTime:fields['希望連絡時間'] || '',
    wishes:[fields['希望など'],fields['ご要望など']].filter(Boolean).join(' / '),
        isTest:/テストメール|テスト送信|動作確認用/.test(body) ||
      /テスト/.test([fields['物件所在地'], fields['住所'], fields['姓名']].join('\n'))};
}
function collectYeayLeads_(ss, opts) {
  opts=opts||{};
  if (!Array.isArray(opts.apiMessages)) throw new Error('イエイはGmail API経由で実行してください');
  var sh=ss.getSheetByName(SHEET_STATUS), ids={}, tels={}, mails={}, nas={}, matchRows=[];
  function norm(s){return String(s||'').replace(/\s/g,'');}
  if(sh && sh.getLastRow()>1) (matchRows=sh.getRange(2,1,sh.getLastRow()-1,37).getValues()).forEach(function(r){
    if(r[30])ids[norm(r[30])]=true;
    var tel=String(r[3]||'').replace(/\D/g,''); if(tel)tels[tel]=true;
    if(r[4])mails[norm(r[4]).toLowerCase()]=true;
    if(r[2]&&r[5])nas[norm(r[2])+'|'+norm(r[5])]=true;
  });
  var known=opts.apiPreview?{}:crmKnownMessages_('yeay'), completed=[], leads=[];
  opts.apiMessages.forEach(function(o){
    var m=o.m, mid=m.getId();
    if(known[mid]){completed.push(mid);return;}
    if(!/(?:^|[<\s])order@sell\.yeay\.jp(?:[>\s]|$)/i.test(m.getFrom()) || !/イエイからの査定依頼/.test(m.getSubject())) throw new Error('イエイ対象メールの照合に失敗');
    var L=yeayParse_(m.getPlainBody(),mid,m.getDate());
    L.receiptStr=Utilities.formatDate(L.receiptObj,'Asia/Tokyo','yyyy/MM/dd');
    L.reasonClass=normalizeSellReason_(L.reason,L.genkyo); L.memo=[];
    var duplicate=ids[norm(L.leadId)] || (L.telValid && tels[L.telRaw.replace(/\D/g,'')]) || (L.mail&&mails[norm(L.mail).toLowerCase()]) || (L.name&&L.addr&&nas[norm(L.name)+'|'+norm(L.addr)]);
    if(L.isTest){L.kahi='取込不可'; L.memo.push('テストメール除外');}
    else if(duplicate){if(!ids[norm(L.leadId)]&&yeayAdditionalMatch20261106_(matchRows,L)){L.kahi='追加反響';L.memo.push('既存顧客へ追加媒体・依頼内容・受信履歴を保存');}else{L.kahi='取込不可';L.memo.push('重複登録除外');}}
    else {if(!L.name)L.memo.push('顧客名なし');if(!L.addr)L.memo.push('物件住所なし');if(!L.telValid&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(L.mail))L.memo.push('有効な連絡先なし'); L.kahi=L.memo.length?'要確認':'取込可';}
    leads.push(L);
  });
  return {leads:leads,completedIds:completed,scan:{hasMore:false}};
}

function importYeayLeadsFromGmail_(opts){
  opts=opts||{};
  if(!opts.crmManaged) return crmRunLeadImports_(true,'yeay');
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

  const res = collectYeayLeads_(ss, opts);
  const added = [], linked = [], skipped = [], handledIds = [], errors = [];

  res.leads.forEach(function(L){
    if (L.error){ skipped.push(['(解析エラー)', '', L.error]); return; }
    if(L.kahi==='追加反響'){yeayRecordAdditional20261106_(ss,L,false);linked.push(L.mid);handledIds.push(L.mid);return;}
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
    at[COL.media - 1] = 'イエイ';
    at[COL.customerName - 1] = L.name;
    at[COL.phone - 1] = L.telValid ? L.tel : '';
    at[COL.email - 1] = L.mail;
    at[COL.address - 1] = L.addr;
    at[COL.propertyType - 1] = L.ptype;
    at[COL.reason - 1] = L.reasonClass;
    at[COL.assessmentWant - 1] = /訪問/.test(L.assessment) ? '訪問査定希望' : /机上/.test(L.assessment) ? '机上査定希望' : '未確認';
    at[COL.callStatus - 1] = '未架電';
    at[COL.callClass - 1] = '未通電';
    at[COL.stage - 1] = '初動中';
    at[COL.currentStatus - 1] = '未対応';
    at[COL.nextActionDate - 1] = today0;          // P 次回対応日 = 今日
    at[COL.nextActionContent - 1] = '初回架電';   // Q イエウールと統一（初回架電）
    at[COL.execType - 1] = '毎日実行';
    at[COL.actionState - 1] = '対応待ち';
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
    ak[8] = '媒体：イエイ / msgId=' + L.mid + ' / 取込' + nowStr +
            ' / 問合せ番号=' + L.leadId + ' / URL=' + L.detailUrl +
            ' / 売却希望時期=' + L.when + ' / 完成年=' + L.built + ' / 間取り=' + L.layout +
            ' / 建物面積=' + L.bArea + ' / 土地面積=' + L.lArea + ' / 専有面積=' + L.eArea +
            ' / 査定方法=' + L.assessment + ' / 査定種別=' + L.assessmentType + ' / 連絡希望日=' + L.contactDay + ' / 希望連絡時間=' + L.contactTime + ' / 年齢=' + L.age + ' / 電話番号2=' + L.tel2 + ' / 希望・要望=' + L.wishes + ' / 売却理由その他=' + L.reasonOther + (L.telValid ? '' : (' / 電話無効：' + L.telRaw)); // AK 取込メモ
    sh1.getRange(baseRow, 29, 1, 9).setValues([ak]);

    // 2026-07-07 新3列(ヘッダー名解決・列が無ければ何もしない)。イエイはフリガナ(セイメイ)+お住まいの住所が取れる
    writeLeadExtraCols_(sh1, baseRow, L.furi, L.age, L.live);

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
  let log = ss.getSheetByName('99_イエイ新規反響取込ログ_一時');
  if (!log) log = ss.insertSheet('99_イエイ新規反響取込ログ_一時'); else log.clear();
  // 一時ログが業務タブに混ざらないよう、01へ戻して非表示を維持する。
  try { if(ss.getActiveSheet().getSheetId()!==log.getSheetId()) log.hideSheet(); } catch (_) {}
  let lr = 1;
  const w = function(a){ if (!a.length) return; const wd = Math.max.apply(null, a.map(function(r){ return r.length; })); const n = a.map(function(r){ const c = r.slice(); while (c.length < wd) c.push(''); return c; }); log.getRange(lr, 1, n.length, wd).setValues(n); lr += n.length; };
  w([['実行日時','取込結果','問い合わせ番号','顧客名','物件住所','GmailメッセージID','メモ']]);
  res.leads.forEach(function(L){
    if (L.error){ w([[nowStr, '解析エラー', '', '', '', '', L.error]]); return; }
    const wasAdded = added.some(function(a){ return a[3] === L.mid; });
    const result = wasAdded ? '取込' : linked.indexOf(L.mid)>=0 ? '追加反響を紐付け' : 'スキップ';
    const memo = wasAdded ? ('媒体:イエイ / ' + (L.telValid ? '' : '電話無効:' + L.telRaw)) : (L.kahi + ' ' + L.memo.join('/'));
    w([[nowStr, result, L.leadId, L.name, L.addr, L.mid, memo]]);
  });
  w([['']]);
  w([['取込件数', added.length, 'スキップ件数', skipped.length, '追加反響紐付け件数', linked.length]]);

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
  crmRememberKnownMessages_('yeay', handledIds.concat(added.map(function(a){return a[3];}),res.leads.filter(function(L){return L.kahi==='取込不可'||L.kahi==='取込不可：対象外メール';}).map(function(L){return L.mid;})));
  const selMsg = (added.length ? (' / 顧客選択候補' + (selN >= 0 ? selN + '件' : '更新失敗')) : '');
  if (!opts.crmManaged) ss.toast('イエイ取込 ' + added.length + '件 / スキップ ' + skipped.length + '件' + selMsg + '。ログ: ' + '99_イエイ新規反響取込ログ_一時', '取込完了', 8);
  return { added: added.length, skipped: skipped.length, selN: selN, completedIds: (res.completedIds || []).concat(handledIds, added.map(function(a){return a[3];}), res.leads.filter(function(L){return L.kahi === "取込不可" || L.kahi === "取込不可：対象外メール";}).map(function(L){return L.mid;})), scan: res.scan, pending: res.leads.filter(function(L){return L.kahi==='要確認';}).length, pendingIds:res.leads.filter(function(L){return L.kahi==='要確認';}).map(function(L){return L.mid;}), errors: errors };
}
function yeayParserSelfTest20261025() {
 var b='（2026-10-22 14:54:29）にイエイ経由で\n▼物件情報\n［査定方法］\n訪問査定\n［物件種別］\n分譲マンション\n［物件所在地］\n検証住所テストメールになります\n［建物(専有)面積］\n150㎡(45.4坪)\n［土地面積］\n\n［間取り］\n5LDK\n［ご依頼理由］\n住み替えのため\n［希望連絡時間］\n9時〜12時\n▼お客様情報\n［姓名］\n検証 太郎\n（けんしょう たろう）\n［年齢］\n98\n［住所］\n検証居住住所\n［連絡先］\n電話番号1：07000001234\n電話番号2：\nE-mailアドレス：sample@example.com\n管理画面から';
 var p=yeayParse_(b,'abc123',new Date()), tests=[p.name==='検証 太郎',p.furi==='けんしょう たろう',p.tel==='070-0000-1234',p.mail==='sample@example.com',p.eArea==='150㎡(45.4坪)',p.bArea==='',p.lArea==='',p.contactTime==='9時〜12時',p.receiptObj.toISOString()==='2026-10-22T05:54:29.000Z',p.isTest,p.live==='検証居住住所',yeayParse_(b.replace('テストメールになります','テスト'),'def456',new Date()).isTest,!yeayParse_(b.replace('テストメールになります','本番'),'ghi789',new Date()).isTest];
 if(tests.some(function(x){return !x;}))throw new Error('イエイ解析テスト失敗 '+JSON.stringify(tests));
 var report={parserPassed:tests.length, routeOK:crmApiRoute_({payload:{headers:[{name:'From',value:'order@sell.yeay.jp'},{name:'Subject',value:'イエイからの査定依頼です。'}]}},{list:0})==='yeay'};
 if(!report.routeOK)throw new Error('イエイ経路テスト失敗');
 Logger.log(JSON.stringify(report)); return report;
}
function yeayReadOnlyTrial20261025() {
 yeayParserSelfTest20261025(); crmApiAccount_({profile:0});
 var list=Gmail.Users.Messages.list('me',{q:crmImportConfig_('yeay').query+' newer_than:30d',maxResults:100});
 if(list.nextPageToken)throw new Error('イエイ過去メールが100件を超えています。対象期間の確認が必要です');
 var messages=(list.messages||[]).map(function(x){var m=crmApiWrapMessage_(Gmail.Users.Messages.get('me',x.id,{format:'full'}));return {m:m,th:m.getThread()};});
 var result=collectYeayLeads_(SpreadsheetApp.getActiveSpreadsheet(),{apiMessages:messages,apiPreview:true});
 var counts={messages:messages.length,eligible:0,test:0,duplicate:0,pending:0};
 result.leads.forEach(function(l){if(l.isTest)counts.test++;else if(l.kahi==='取込可')counts.eligible++;else if(l.kahi==='要確認')counts.pending++;else counts.duplicate++;});
 Logger.log(JSON.stringify(counts));return counts;
}
function yeayQueueRecent20261025() {
 yeayParserSelfTest20261025(); crmApiAccount_({profile:0});
 var lock=LockService.getScriptLock();if(!lock.tryLock(0))throw new Error('自動取り込み実行中のため再実行してください');
 try {
 var props=PropertiesService.getScriptProperties(),state=crmDeltaRead_(props);
 if(!state)throw new Error('既存差分状態がありません');
 var list=Gmail.Users.Messages.list('me',{q:crmImportConfig_('yeay').query+' newer_than:30d',maxResults:100});
 if(list.nextPageToken)throw new Error('過去メールが100件超のため未変更');
 var queueIds={};state.queue.forEach(function(q){queueIds[q.id]=true;});
 var additions=(list.messages||[]).filter(function(m){return !queueIds[m.id];}).map(function(m){return {id:m.id,provider:'yeay'};});
 if(state.queue.length+additions.length>80)throw new Error('既存キュー処理後に再実行してください');
 var next=crmDeltaCommit_(props,crmDeltaMerge_(state,additions,{}));
 Logger.log(JSON.stringify({queued:additions.length,queue:next.queue.length,historyPreserved:next.historyId===state.historyId,cursorPreserved:next.cursorAt===state.cursorAt}));
 }finally{lock.releaseLock();}
}

/** Additional Yeay inquiries link to one existing customer; outreach state is never reset. */
function yeayAdditionalMatch20261106_(rows,L){
 const norm=function(v){return String(v||'').replace(/\s/g,'');},digits=function(v){return String(v||'').replace(/\D/g,'');};
 if(L.isTest||!norm(L.name)||!norm(L.addr))return null;
 const candidates=[];
 rows.forEach(function(r,i){
  if(norm(r[30])===norm(L.leadId))return;
  if(String(r[1]||'')==='イエイ')return;
  const sameContact=(L.telValid&&digits(r[3])===digits(L.tel))||(L.mail&&norm(r[4]).toLowerCase()===norm(L.mail).toLowerCase());
  if(sameContact&&norm(r[2])===norm(L.name)&&norm(r[5])===norm(L.addr)&&norm(r[31]))candidates.push({row:i+2,key:String(r[31])});
 });
 return candidates.length===1?candidates[0]:null;
}
function yeayAdditionalSummary20261106_(L){
 return '【追加反響】イエイ '+Utilities.formatDate(L.receiptObj,'Asia/Tokyo','yyyy/MM/dd HH:mm:ss')+
  '\n査定方法: '+L.assessment+' / 売却理由: '+L.reason+' / 売却時期: '+L.when+
  '\n現況: '+L.genkyo+' / 名義: '+L.owner+' / 連絡希望: '+L.contactDay+' '+L.contactTime+
  '\n物件: '+L.ptype+' / 築年: '+L.built+' / 間取り: '+L.layout+' / 建物: '+(L.bArea||L.eArea)+' / 土地: '+L.lArea+
  '\n希望・要望: '+L.wishes+'\n元メール: https://mail.google.com/mail/u/0/#all/'+L.mid;
}
function yeayRecordAdditional20261106_(ss,L,preview){
 if(!/^[0-9a-f]{12,32}$/i.test(String(L.mid||''))||L.isTest)throw new Error('追加反響の対象が不正です');
 const lock=LockService.getDocumentLock();lock.waitLock(15000);
 try{
  const sh=ss.getSheetByName(SHEET_STATUS),last=sh.getLastRow();
  const rows=last>1?sh.getRange(2,1,last-1,37).getValues():[];
  const target=yeayAdditionalMatch20261106_(rows,L);if(!target)throw new Error('追加反響を既存顧客へ一意に紐付けできません');
  const row=rows[target.row-2],memoCell=sh.getRange(target.row,30),importCell=sh.getRange(target.row,37);
  if(memoCell.getFormula()||importCell.getFormula())throw new Error('追記先が数式のため停止しました');
  const header=['受信日時','媒体','反響ID','顧客選択名','顧客名','物件住所','査定方法','売却理由','売却時期','連絡希望','元メール','GmailメッセージID','依頼内容JSON','反映状態','記録日時'];
  let ledger=ss.getSheetByName('19_反響受信履歴');
  if(ledger&&ledger.getRange(1,1,1,15).getValues()[0].join('|')!==header.join('|'))throw new Error('反響受信履歴の列構成が一致しません');
  const existing=ledger&&ledger.getLastRow()>1?ledger.getRange(2,1,ledger.getLastRow()-1,15).getValues():[];
  const matches=existing.map(function(r,i){return {r:r,row:i+2};}).filter(function(x){return String(x.r[11])===L.mid;});
  if(matches.length>1||matches.some(function(x){return String(x.r[3])!==target.key;}))throw new Error('受信履歴の識別に不一致があります');
  const marker='https://mail.google.com/mail/u/0/#all/'+L.mid,summary=yeayAdditionalSummary20261106_(L);
  const oldMemo=String(row[29]||''),oldImport=String(row[36]||'');
  const note=oldMemo.indexOf(marker)>=0?oldMemo:(oldMemo?oldMemo+'\n\n':'')+summary;
  const importNote=oldImport.indexOf(marker)>=0?oldImport:(oldImport?oldImport+'\n\n':'')+summary;
  if(note.length>49000||importNote.length>49000)throw new Error('追記先が長すぎるため要確認');
  if(preview)return {matched:true,row:target.row,existingLedger:matches.length,memoAlreadyRecorded:oldMemo.indexOf(marker)>=0};
  if(!ledger){ledger=ss.insertSheet('19_反響受信履歴');ledger.getRange(1,1,1,15).setValues([header]).setFontWeight('bold').setBackground('#1f3a6e').setFontColor('#ffffff');ledger.setFrozenRows(1);ledger.setColumnWidths(1,15,140);ledger.setColumnWidth(1,180);ledger.setColumnWidth(5,140);ledger.setColumnWidth(6,300);ledger.setColumnWidth(13,420);ledger.hideColumns(3,2);ledger.hideColumns(12,2);}
  let entryRow=matches.length?matches[0].row:ledger.getLastRow()+1;
  if(!matches.length){
   const vals=[L.receiptObj,'イエイ',L.leadId,target.key,L.name,L.addr,L.assessment,L.reason,L.when,L.contactDay+' '+L.contactTime,'https://mail.google.com/mail/u/0/#all/'+L.mid,L.mid,JSON.stringify(L),'反映準備',new Date()];
   ledger.getRange(entryRow,1,1,15).setValues([vals.map(function(v){return typeof v==='string'&&v[0]==='='?"'"+v:v;})]);ledger.getRange(entryRow,1).setNumberFormat('yyyy/MM/dd HH:mm:ss');ledger.getRange(entryRow,15).setNumberFormat('yyyy/MM/dd HH:mm:ss');SpreadsheetApp.flush();
  }
  try{
   if(oldMemo!==note)memoCell.setValue(note);
   if(oldImport!==importNote)importCell.setValue(importNote);
   SpreadsheetApp.flush();
   if(String(memoCell.getValue()).indexOf(marker)<0||String(importCell.getValue()).indexOf(marker)<0)throw new Error('追記の確認に失敗');
   ledger.getRange(entryRow,14).setValue('既存顧客へ反映済み');SpreadsheetApp.flush();
  }catch(e){ledger.getRange(entryRow,14).setValue('要確認');throw e;}
  return {matched:true,row:target.row,ledgerRow:entryRow,alreadyRecorded:matches.length===1};
 }finally{lock.releaseLock();}
}
function yeayReadRecoveryTarget20261106_(){
 crmApiAccount_({profile:0});const mid='1a1aeb9b2933c31d';const m=crmApiWrapMessage_(Gmail.Users.Messages.get('me',mid,{format:'full'}));
 if(!/(?:^|[<\s])order@sell\.yeay\.jp(?:[>\s]|$)/i.test(m.getFrom())||!/イエイからの査定依頼/.test(m.getSubject()))throw new Error('対象メールの照合不一致');
 return yeayParse_(m.getPlainBody(),m.getId(),m.getDate());
}
function previewYeayRecovery20261106(){const result=yeayRecordAdditional20261106_(SpreadsheetApp.getActiveSpreadsheet(),yeayReadRecoveryTarget20261106_(),true);Logger.log(JSON.stringify(result));return result;}
function recoverYeayInquiry20261106(){
 const lock=LockService.getScriptLock();if(!lock.tryLock(1000))throw new Error('自動取込中です。終了後に再実行してください');
 try{
  const ss=SpreadsheetApp.getActiveSpreadsheet(),L=yeayReadRecoveryTarget20261106_(),sh=ss.getSheetByName(SHEET_STATUS);
  const before=sh.getRange(2,1,sh.getLastRow()-1,37).getValues();const result=yeayRecordAdditional20261106_(ss,L,false);
  const after=sh.getRange(2,1,sh.getLastRow()-1,37).getValues();
  const protectedBefore=before.map(function(r){return r.filter(function(_,i){return i!==29&&i!==36;});});
  const protectedAfter=after.map(function(r){return r.filter(function(_,i){return i!==29&&i!==36;});});
  if(JSON.stringify(protectedBefore)!==JSON.stringify(protectedAfter))throw new Error('営業状態等の差分を確認してください');
  if(after.length!==before.length)throw new Error('顧客行数の差分を確認してください');
  const repeat=yeayRecordAdditional20261106_(ss,L,false);if(!repeat.alreadyRecorded||repeat.ledgerRow!==result.ledgerRow)throw new Error('冪等性確認に不一致');
  const out={linked:true,row:result.row,ledgerRow:result.ledgerRow,customerCountUnchanged:true,outreachStateUnchanged:true,replayDidNotDuplicate:true};Logger.log(JSON.stringify(out));return out;
 }finally{lock.releaseLock();}
}
