/**
 * at home residential-sale inquiry parser. Pure parsing only: no Gmail/Sheet calls.
 * Keep customer fields inside the profile section and property links inside the
 * property section. A changed/ambiguous format throws so the API queue can retry
 * or request review, never register the portal's support contact as a customer.
 */
function buyerAthomeError_(reason) {
  var error = new Error('アットホーム反響の解析を保留しました: ' + reason);
  error.code = 'athome_parse_pending';
  return error;
}

function buyerAthomeNarrow_(value) {
  // ASCII fullwidth characters only. NFKC would rewrite Japanese text and units.
  return String(value == null ? '' : value).replace(/[\uFF01-\uFF5E]/g, function(c) {
    return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
  }).replace(/\u3000/g, ' ').trim();
}

function buyerAthomeLabel_(value) {
  return buyerAthomeNarrow_(value).replace(/\s+/g, '').toLowerCase();
}

function buyerAthomeSeparator_(line) {
  return /^[\s\u3000─━―—–‐‑\-_=＝*＊□■◇◆・･]{5,}$/.test(line);
}

function buyerAthomeFields_(lines, allowed, inlineOnly) {
  var keys = Object.create(null), result = Object.create(null), current = '';
  allowed.forEach(function(key) { keys[buyerAthomeLabel_(key)] = key; });
  lines.forEach(function(line) {
    var trimmed = line.trim(), match = line.match(/^\s*([^:：]+?)\s*[:：]\s*(.*)$/);
    if (match) {
      var key = keys[buyerAthomeLabel_(match[1])];
      current = key || '';
      if (key) {
        if (Object.prototype.hasOwnProperty.call(result, key)) throw buyerAthomeError_('項目が重複しています');
        result[key] = match[2].trim();
      }
    } else if (buyerAthomeSeparator_(line) || /^(?:https?:\/\/|詳しい物件情報|[▼＜<>])/.test(trimmed)) {
      current = '';
    } else if (trimmed && current && !inlineOnly) {
      // Some plain-text mail wraps a field value onto the following line. Only
      // extend a known field, and never cross an unknown label or section fence.
      result[current] += (result[current] ? '\n' : '') + trimmed;
    }
  });
  return result;
}

function buyerAthomeSingle_(value, label) {
  var text = buyerAthomeNarrow_(value);
  if (/\n/.test(text)) throw buyerAthomeError_(label + 'が複数行で判定できません');
  return text;
}

function buyerAthomePhone_(value) {
  var text = buyerAthomeSingle_(value, '電話番号');
  if (!text) return '';
  if (!/^[+\d\s()\-‐‑‒–—―]+$/.test(text)) throw buyerAthomeError_('電話番号の書式が不明です');
  var compact = text.replace(/[\s()\-‐‑‒–—―]/g, '');
  if (!/^(?:0\d{9,10}|\+81[1-9]\d{8,9})$/.test(compact)) throw buyerAthomeError_('電話番号の桁数が不明です');
  // Preserve a leading zero by returning text, never Number.
  return compact;
}

function buyerAthomeEmail_(value) {
  var text = buyerAthomeSingle_(value, 'メールアドレス');
  if (!text) return '';
  if (!/^[A-Za-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(text) ||
      text.indexOf('..') >= 0 || text.charAt(0) === '.' || text.indexOf('.@') >= 0) {
    throw buyerAthomeError_('メールアドレスの書式が不明です');
  }
  return text;
}

function buyerAthomePrice_(value) {
  var text = buyerAthomeSingle_(value, '価格').replace(/\s+/g, '');
  if (!text) return '';
  var number = '(?:\\d+|\\d{1,3}(?:,\\d{3})+)(?:\\.\\d+)?';
  var billions = text.match(new RegExp('^(' + number + ')億(?:(' + number + ')万)?円$'));
  var yen = text.match(new RegExp('^(' + number + ')(万)?円$'));
  var price;
  if (billions) price = Number(billions[1].replace(/,/g, '')) * 100000000 + Number((billions[2] || '0').replace(/,/g, '')) * 10000;
  else if (yen) price = Number(yen[1].replace(/,/g, '')) * (yen[2] ? 10000 : 1);
  else throw buyerAthomeError_('価格の単位または書式が不明です');
  if (!isFinite(price) || price <= 0 || Math.floor(price) !== price || price > 9007199254740991) throw buyerAthomeError_('価格を安全な円単位に変換できません');
  return price;
}

function buyerAthomeArea_(value) {
  var text = buyerAthomeSingle_(value, '面積').replace(/\s+/g, '');
  if (!text) return '';
  var match = text.match(/^((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?)(?:平米|m2|m²|㎡|平方メートル)$/i);
  if (!match) throw buyerAthomeError_('面積の単位または書式が不明です');
  var area = Number(match[1].replace(/,/g, ''));
  if (!isFinite(area) || area <= 0 || area > 9007199254740991) throw buyerAthomeError_('面積を安全に変換できません');
  return area;
}

function parseAthomeMail_(ctx) {
  if (!ctx || typeof ctx.body !== 'string' || !ctx.body.trim()) throw buyerAthomeError_('本文が空です');
  var body = ctx.body.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (/\uFFFD|\u0000/.test(body)) throw buyerAthomeError_('本文の文字を確認できません');
  var lines = body.split('\n'), positions = [[], [], []];
  var headings = ['お問合せされた物件の概要', 'お客様のプロフィール', '物件に関するお問合せ内容'];
  lines.forEach(function(line, index) {
    var normalized = buyerAthomeNarrow_(line).replace(/\s+/g, '');
    headings.forEach(function(heading, kind) {
      if (normalized === '<' + heading + '>') positions[kind].push(index);
    });
  });
  if (positions.some(function(found) { return found.length !== 1; }) ||
      !(positions[0][0] < positions[1][0] && positions[1][0] < positions[2][0])) {
    throw buyerAthomeError_('必須の区切りを一意に確認できません');
  }
  var propertyLines = lines.slice(positions[0][0] + 1, positions[1][0]);
  var profileLines = lines.slice(positions[1][0] + 1, positions[2][0]);
  var detailLines = lines.slice(positions[2][0] + 1), end = detailLines.length;
  for (var i = 0; i < detailLines.length; i++) {
    if (buyerAthomeSeparator_(detailLines[i]) || /^\s*▼/.test(detailLines[i]) ||
        /^\s*https?:\/\/hankyo-plus\.athome\.jp\//i.test(detailLines[i])) { end = i; break; }
  }
  // Without an end fence, the portal footer cannot safely be distinguished from
  // free-form customer text. Do not let a partially downloaded body look valid.
  if (end === detailLines.length) throw buyerAthomeError_('問合せ本文の終端を確認できません');
  var content = detailLines.slice(0, end).join('\n').trim();
  if (!content) throw buyerAthomeError_('問合せ内容が空です');

  var prop = buyerAthomeFields_(propertyLines, ['物件種目', '建物名', '交通', '駅名', '徒歩', 'バス停名', 'バス乗車分', 'バス停歩分', '所在地', '価格', '間取り', '専有・建物面積', '土地面積', 'at home 物件番号', '貴社物件管理番号']);
  var profile = buyerAthomeFields_(profileLines, ['お名前', 'メールアドレス', '郵便番号', '住所', '電話番号', '連絡希望の時間帯', 'その他の連絡方法', '性別', '入居希望時期']);
  var propKind = buyerAthomeSingle_(prop['物件種目'], '物件種目');
  if (!/^(?:(?:新築|中古)(?:一戸建て|戸建て?|マンション)|土地|売地)$/.test(propKind)) throw buyerAthomeError_('対応する住宅売買の物件種目ではありません');
  var name = String(profile['お名前'] || '').trim();
  if (!name || /\n|https?:\/\/|@/.test(name) || /^(?:[-―—・ー]+|なし|無し|未入力|未記入|不明|匿名|null|undefined)$/i.test(buyerAthomeNarrow_(name))) {
    throw buyerAthomeError_('お客様の氏名を確認できません');
  }
  var phone = buyerAthomePhone_(profile['電話番号']), email = buyerAthomeEmail_(profile['メールアドレス']);
  if (!phone && !email) throw buyerAthomeError_('お客様の連絡先がありません');
  var propNo = buyerAthomeSingle_(prop['at home 物件番号'], '物件番号');
  if (propNo && !/^\d+$/.test(propNo)) throw buyerAthomeError_('物件番号の書式が不明です');
  var propertyUrls = propertyLines.map(function(line) { return line.trim(); }).filter(function(line) {
    return /^https:\/\/(?:www\.)?athome\.co\.jp\/(?:kodate|mansion|tochi)\/\d+\/?(?:\?[^\s<>「」]*)?$/i.test(line);
  });
  var uniqueUrls = propertyUrls.filter(function(url, index, all) { return all.indexOf(url) === index; });
  if (uniqueUrls.length > 1) throw buyerAthomeError_('物件リンクが複数あります');
  var propUrl = uniqueUrls[0] || '';
  if (propUrl && propNo && propUrl.match(/\/(\d+)\/?(?:\?|$)/)[1] !== propNo) throw buyerAthomeError_('物件番号とリンクが一致しません');

  var inquiry = buyerAthomeFields_(lines.slice(0, positions[0][0]), ['お問合せ番号', 'お問い合わせ番号', '問合せ番号', '反響番号'], true);
  var inquiryValues = Object.keys(inquiry).map(function(key) { return buyerAthomeSingle_(inquiry[key], '問合せ番号'); }).filter(function(value) { return !!value; });
  if (inquiryValues.length > 1) throw buyerAthomeError_('問合せ番号が複数あります');
  var inquiryNo = inquiryValues[0] || '';
  if (inquiryNo && !/^[A-Za-z0-9_-]+$/.test(inquiryNo)) throw buyerAthomeError_('問合せ番号の書式が不明です');
  var access = ['交通', '駅名', '徒歩'].map(function(key) {
    var value = buyerAthomeSingle_(prop[key], key);
    return value ? (key === '徒歩' ? '徒歩' : '') + value : '';
  }).filter(function(value) { return !!value; });
  ['バス乗車分', 'バス停名', 'バス停歩分'].forEach(function(key) {
    var value = buyerAthomeSingle_(prop[key], key);
    if (value) access.push((key === 'バス停名' ? 'バス停 ' : key === 'バス乗車分' ? 'バス乗車 ' : 'バス停徒歩 ') + value);
  });
  var notes = ['連絡希望の時間帯', 'その他の連絡方法', '入居希望時期'].map(function(key) {
    return profile[key] ? key + '：' + profile[key].trim() : '';
  }).filter(function(value) { return !!value; });
  if (notes.length) content += '\n\n' + notes.join('\n');
  return {
    inquiryNo: inquiryNo, name: name, phone: phone, email: email, content: content,
    tradeIn: '', propKind: propKind, propName: buyerAthomeSingle_(prop['建物名'], '建物名'),
    price: buyerAthomePrice_(prop['価格']), address: buyerAthomeSingle_(prop['所在地'], '所在地'),
    access: access.join(' '), area: buyerAthomeArea_(/^(?:土地|売地)$/.test(propKind) ? prop['土地面積'] : prop['専有・建物面積']),
    layout: buyerAthomeSingle_(prop['間取り'], '間取り'), propNo: propNo,
    ownNo: buyerAthomeSingle_(prop['貴社物件管理番号'], '自社管理番号'), propUrl: propUrl, userPassUrl: ''
  };
}

if (typeof module !== 'undefined' && module.exports) module.exports = {
  parseAthomeMail_: parseAthomeMail_, buyerAthomeNarrow_: buyerAthomeNarrow_
};


/** Bounded at home recovery. Only the queue entry point writes, and only the existing delta queue. */
var BUYER_ATHOME_RECOVERY_MAX_ = 20;

function buyerAthomeQuery_(now) {
  var after = String(MI_BACKFILL_DEFAULT_AFTER), parts = after.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (!parts || !crmDeltaTime_(now)) throw new Error('アットホーム回収の対象期間が不正です');
  var date = new Date(Date.UTC(+parts[1], +parts[2] - 1, +parts[3]));
  if (date.getUTCFullYear() !== +parts[1] || date.getUTCMonth() !== +parts[2] - 1 || date.getUTCDate() !== +parts[3] || date.getTime() > now) {
    throw new Error('アットホーム回収の開始日が不正です');
  }
  return 'from:mailtofax@athome.jp subject:反響 subject:アットホーム after:' + after + ' before:' + (Math.floor(now / 1000) + 1);
}

function buyerAthomeAssertReady_(now) {
  s2aAssertProduction_();
  s2aAssertEnabled_();
  if (!buyerApiEnabled_()) throw new Error('Gmail API 差分取込が有効ではありません');
  if (buyerApiBackoffLeft_(now) > 0) throw new Error('Gmail API の上限回復待ちです。回収はまだ実行しません');
}

/** One complete, bounded page only. A larger result never publishes a partial recovery. */
function buyerAthomeCollect_(now, known) {
  var query = buyerAthomeQuery_(now);
  var found = crmApiDiscoveryResponse_(Gmail.Users.Messages.list('me', { q: query, maxResults: BUYER_ATHOME_RECOVERY_MAX_ }));
  if (crmApiDiscoveryToken_(found)) throw new Error('アットホームの対象が複数ページあります。専用の継続回収が必要です。今回は追加していません');
  if (found.messages != null && !Array.isArray(found.messages)) throw new Error('アットホーム検索結果の形式が不正です');
  var messages = found.messages || [], seen = Object.create(null), ids = [];
  if (messages.length > BUYER_ATHOME_RECOVERY_MAX_) throw new Error('アットホーム検索結果が一回の確認上限を超えています');
  messages.forEach(function(message) {
    var id = crmDeltaId_(message && message.id);
    if (seen[id]) throw new Error('アットホーム検索結果に同じメール ID が重複しています');
    seen[id] = true; ids.push(id);
    if (known[id] && !known[id].valid) throw new Error('対象メールの既存原本が未完成です。原本確認後に回収してください');
  });
  var checks = ids.map(function(id) {
    var resource = buyerApiResource_(Gmail.Users.Messages.get('me', id, { format: 'full' }), id);
    var ctx = toContext_(buyerApiWrapMessage_(resource));
    if (String(ctx.sender).toLowerCase() !== 'mailtofax@athome.jp' || !/反響/.test(ctx.subject) || !/アットホーム/.test(ctx.subject)) {
      throw new Error('アットホームの検索条件と実メールの見出しが一致しません');
    }
    var media = detectMedia_(ctx.sender, ctx.subject, ctx.body);
    if (!media || media.rejected || media.key !== 'ATHOME_MAIL' || media.parser !== 'parseAthomeMail_' || !MI_PARSERS || typeof MI_PARSERS[media.parser] !== 'function') {
      Logger.log('アットホーム判定診断: ' + JSON.stringify({id:id, mediaKey:media && media.key, mediaParser:media && media.parser, candidates: MEDIA_REGISTRY.filter(function(m) { return m.from === ctx.sender; }).map(function(m) { return { key:m.key, subject:m.subject.test(ctx.subject), required:m.require.map(function(word) { return ctx.body.indexOf(word) >= 0; }), parser:typeof MI_PARSERS[m.parser] }; })}));
      throw new Error('アットホームの通常取込パーサを確認できません。今回は追加していません');
    }
    var rec = MI_PARSERS[media.parser](ctx);
    if (!rec || ctx.messageId !== id || (!rec.name && !rec.phone && !rec.email) || !ctx.date || !isFinite(ctx.date.getTime())) {
      throw new Error('アットホームの顧客識別情報または受信日時を確認できません');
    }
    return {
      id: id, receivedAt: ctx.date.toISOString(), name: !!rec.name, phone: !!rec.phone, email: !!rec.email,
      inquiry: !!rec.inquiryNo, property: !!(rec.propName || rec.propNo || rec.address),
      originalSaved: !!known[id], customerLinked: !!(known[id] && known[id].values[22])
    };
  });
  return { ids: ids, checks: checks, newIds: ids.filter(function(id) { return !known[id]; }) };
}

/** Read-only production parse trial. No properties, sheet data, mail flags or labels are written. */
function buyerAthomeReadOnlyTrial() {
  var now = Date.now(); buyerAthomeAssertReady_(now); buyerApiAccount_({ profile: 0 });
  var known = buyerApiReadOriginals_(preflight06_()), found = buyerAthomeCollect_(now, known);
  var out = { ok: true, at: now, matched: found.ids.length, parsed: found.checks.length,
    originalSaved: found.ids.length - found.newIds.length, needsRecovery: found.newIds.length, checks: found.checks };
  Logger.log('アットホーム読取試験: ' + JSON.stringify(out)); return out;
}

/** Queue only; do not call runProdAutoSync while holding this non-reentrant ScriptLock. */
function buyerAthomeQueueRecovery() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error('別の同期が実行中です。終了後に回収を再実行してください');
  try {
    var now = Date.now(); buyerAthomeAssertReady_(now);
    var props = PropertiesService.getScriptProperties(), state = crmDeltaRead_(props);
    if (!state) throw new Error('通常同期の保存位置が未初期化です。先に通常同期を確認してください');
    if (state.bootstrap || state.historyPageToken || state.queue.length) throw new Error('通常同期に取得待ち・保留・ページ処理があります。解消後に回収してください');
    var profile = buyerApiAccount_({ profile: 0 });
    if (crmDeltaEmail_(profile.emailAddress) !== state.email) throw new Error('通常同期の保存アカウントが一致しません');
    var known = buyerApiReadOriginals_(preflight06_()), found = buyerAthomeCollect_(now, known);
    // Every message is parsed before this single queue write; normal history/checkpoints remain unchanged.
    if (found.newIds.length) state = crmApiDiscoveryCommit_(props, state, found.newIds, {});
    var out = { ok: true, at: now, matched: found.ids.length, queued: found.newIds.length,
      originalSaved: found.ids.length - found.newIds.length, queue: state.queue.length,
      checkpointsPreserved: true, customerImportRun: false, checks: found.checks };
    Logger.log('アットホーム回収準備: ' + JSON.stringify(out)); return out;
  } finally { lock.releaseLock(); }
}

/** Read-only original/queue verification, not a claim that customer-sheet fields have been verified. */
function buyerAthomeReadOnlyVerify() {
  s2aAssertProduction_();
  var state = crmDeltaRead_(PropertiesService.getScriptProperties()), originals = buyerApiReadOriginals_(preflight06_());
  var statuses = {}, matching = [];
  Object.keys(originals).forEach(function(id) {
    var item = originals[id], row = item.values;
    if (extractAddress_(String(row[2] || '')).toLowerCase() !== 'mailtofax@athome.jp' || !/反響/.test(String(row[1])) || !/アットホーム/.test(String(row[1]))) return;
    var status = String(row[21] || ''); statuses[status] = (statuses[status] || 0) + 1;
    matching.push({ id: id, row: item.row, valid: item.valid, status: status, customerLinked: !!row[22] });
  });
  var out = { at: Date.now(), queue: state ? state.queue.length : null,
    pending: state ? state.queue.filter(function(item) { return item.status === 'pending'; }).length : null,
    paging: state ? !!(state.bootstrap || state.historyPageToken) : null,
    originals: matching.length, statuses: statuses, checks: matching, customerFieldsVerified: false };
  Logger.log('アットホーム原本確認: ' + JSON.stringify(out)); return out;
}

/** Safe to deploy and run before the at home registry/parser is added. */
function buyerAthomeSyncStatus() {
  s2aAssertProduction_();
  var profile = buyerApiAccount_({ profile: 0 });
  var state = crmDeltaRead_(PropertiesService.getScriptProperties());
  if (state && crmDeltaEmail_(profile.emailAddress) !== state.email) throw new Error('通常同期の保存アカウントが一致しません');
  var out = {
    bootstrap: state ? !!state.bootstrap : null,
    historyPageToken: state ? !!state.historyPageToken : null,
    queue: state ? state.queue.length : null,
    pending: state ? state.queue.filter(function(item) { return item.status === 'pending'; }).length : null,
    cooldownMinutes: Math.ceil(buyerApiBackoffLeft_(Date.now()) / 60000)
  };
  Logger.log('アットホーム対応前同期状態: ' + JSON.stringify(out)); return out;
}

if (typeof module !== 'undefined' && module.exports) module.exports = {
  buyerAthomeReadOnlyTrial: buyerAthomeReadOnlyTrial,
  buyerAthomeQueueRecovery: buyerAthomeQueueRecovery,
  buyerAthomeReadOnlyVerify: buyerAthomeReadOnlyVerify,
  buyerAthomeSyncStatus: buyerAthomeSyncStatus
};
