/** Read-only Gmail API FULL resource adapter. No Gmail/network calls or body logging. */
function crmApiBodyError_(code, detail) {
  var error = new Error('Gmail API メール要確認 [' + code + ']: ' + detail);
  error.name = 'CrmApiMessageError';
  error.code = code;
  error.pending = true;
  return error;
}

function crmApiHeader_(part, name) {
  var headers = part && part.headers;
  if (!Array.isArray(headers)) return '';
  for (var i = 0; i < headers.length; i++) {
    if (headers[i] && String(headers[i].name || '').toLowerCase() === name.toLowerCase()) {
      return String(headers[i].value || '').replace(/\r?\n[ \t]+/g, ' ');
    }
  }
  return '';
}

function crmApiUtilities_(deps) {
  var utilities = deps && deps.utilities;
  if (!utilities && typeof Utilities !== 'undefined') utilities = Utilities;
  if (!utilities || typeof utilities.base64DecodeWebSafe !== 'function' || typeof utilities.newBlob !== 'function') {
    throw crmApiBodyError_('DECODER_UNAVAILABLE', '文字コード変換サービスを利用できません');
  }
  return utilities;
}

function crmApiDecodeBase64_(data, deps) {
  if (typeof data !== 'string' || !/^[A-Za-z0-9_-]*={0,2}$/.test(data)) {
    throw crmApiBodyError_('INVALID_BASE64', '本文の base64url 形式が不正です');
  }
  var raw = data.replace(/=+$/, ''), remainder = raw.length % 4;
  var padding = data.length - raw.length;
  if (remainder === 1 || (padding && (data.length % 4 !== 0 || padding !== (4 - remainder) % 4))) {
    throw crmApiBodyError_('INVALID_BASE64', '本文の base64url 長が不正です');
  }
  var alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  var last = raw ? alphabet.indexOf(raw.charAt(raw.length - 1)) : 0;
  if ((remainder === 2 && (last & 15)) || (remainder === 3 && (last & 3))) {
    throw crmApiBodyError_('INVALID_BASE64', '本文の base64url 終端が不正です');
  }
  if (raw.length > 8 * 1024 * 1024) throw crmApiBodyError_('BODY_TOO_LARGE', '本文が処理上限を超えています');
  var bytes;
  try { bytes = crmApiUtilities_(deps).base64DecodeWebSafe(raw + (remainder ? '===='.slice(remainder) : '')); }
  catch (error) {
    if (error && error.code) throw error;
    throw crmApiBodyError_('INVALID_BASE64', '本文の base64url を変換できません');
  }
  if (!bytes || bytes.length !== Math.floor(raw.length * 6 / 8)) {
    throw crmApiBodyError_('INVALID_BASE64', '本文の変換結果が不正です');
  }
  return bytes;
}

function crmApiValidateBytes_(bytes, charset) {
  for (var i = 0; i < bytes.length; i++) {
    if (typeof bytes[i] !== 'number' || !isFinite(bytes[i]) || Math.floor(bytes[i]) !== bytes[i] || bytes[i] < -128 || bytes[i] > 255) {
      throw crmApiBodyError_('INVALID_ENCODING', '本文のバイト配列が不正です');
    }
  }
  var mode = 'ascii';
  for (var index = 0; index < bytes.length; index++) {
    var first = bytes[index] & 255;
    if (charset === 'ISO-2022-JP') {
      if (first > 127) throw crmApiBodyError_('INVALID_ENCODING', 'ISO-2022-JP 本文に不正なバイトがあります');
      if (first === 27) {
        var second = bytes[++index] & 255, third = bytes[++index] & 255;
        if (second === 40 && (third === 66 || third === 74)) mode = 'ascii';
        else if (second === 36 && (third === 64 || third === 66)) mode = 'jis';
        else throw crmApiBodyError_('INVALID_ENCODING', 'ISO-2022-JP の切替符号が不正です');
      } else if (mode === 'jis' && first >= 32) {
        var pair = bytes[++index];
        if (first < 33 || first > 126 || pair == null || (pair & 255) < 33 || (pair & 255) > 126) {
          throw crmApiBodyError_('INVALID_ENCODING', 'ISO-2022-JP の文字が途中で途切れています');
        }
      }
      continue;
    }
    if (charset === 'US-ASCII') {
      if (first > 127) throw crmApiBodyError_('INVALID_ENCODING', 'ASCII 本文に不正なバイトがあります');
      continue;
    }
    if (first < 128) continue;
    var count, minimum, code;
    if (first >= 194 && first <= 223) { count = 1; minimum = 128; code = first & 31; }
    else if (first >= 224 && first <= 239) { count = 2; minimum = 2048; code = first & 15; }
    else if (first >= 240 && first <= 244) { count = 3; minimum = 65536; code = first & 7; }
    else throw crmApiBodyError_('INVALID_ENCODING', 'UTF-8 本文に不正なバイトがあります');
    for (var j = 0; j < count; j++) {
      if (++index >= bytes.length || ((bytes[index] & 255) & 192) !== 128) {
        throw crmApiBodyError_('INVALID_ENCODING', 'UTF-8 の文字が途中で途切れています');
      }
      code = code * 64 + (bytes[index] & 63);
    }
    if (code < minimum || code > 1114111 || (code >= 55296 && code <= 57343)) {
      throw crmApiBodyError_('INVALID_ENCODING', 'UTF-8 の文字値が不正です');
    }
  }
}

function crmApiDecodeBytes_(bytes, charset, deps) {
  var normalized = String(charset || 'UTF-8').trim().toUpperCase().replace(/_/g, '-');
  if (normalized === 'UTF8') normalized = 'UTF-8';
  if (normalized === 'ASCII') normalized = 'US-ASCII';
  if (normalized !== 'UTF-8' && normalized !== 'ISO-2022-JP' && normalized !== 'US-ASCII') {
    throw crmApiBodyError_('UNSUPPORTED_CHARSET', '未対応の本文文字コードです');
  }
  crmApiValidateBytes_(bytes, normalized);
  var value;
  try { value = crmApiUtilities_(deps).newBlob(bytes).getDataAsString(normalized); }
  catch (error) {
    if (error && error.code) throw error;
    throw crmApiBodyError_('INVALID_ENCODING', '本文の文字コードを変換できません');
  }
  if (typeof value !== 'string' || /\uFFFD|\u0000/.test(value)) {
    throw crmApiBodyError_('INVALID_ENCODING', '本文の文字コード変換で欠損が発生しました');
  }
  return value.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

function crmApiDecodedHeader_(part, name, deps) {
  var value = crmApiHeader_(part, name);
  // RFC 2047 whitespace between adjacent encoded words is not displayed.
  value = value.replace(/(\?=)[ \t]+(?==\?)/g, '$1');
  return value.replace(/=\?([^?\s]+)\?([bq])\?([^?]*)\?=/gi, function(all, charset, encoding, data) {
    var bytes;
    if (encoding.toLowerCase() === 'b') bytes = crmApiDecodeBase64_(data.replace(/\+/g, '-').replace(/\//g, '_'), deps);
    else {
      bytes = [];
      for (var i = 0; i < data.length; i++) {
        var char = data.charAt(i);
        if (char === '=') {
          var hex = data.slice(i + 1, i + 3);
          if (!/^[0-9a-f]{2}$/i.test(hex)) throw crmApiBodyError_('INVALID_HEADER', 'メール見出しの文字コードが不正です');
          bytes.push(parseInt(hex, 16)); i += 2;
        } else {
          var code = char === '_' ? 32 : data.charCodeAt(i);
          if (code < 32 || code > 126) throw crmApiBodyError_('INVALID_HEADER', 'メール見出しの文字コードが不正です');
          bytes.push(code);
        }
      }
    }
    return crmApiDecodeBytes_(bytes, charset, deps);
  });
}

function crmApiBodyParts_(part, walk, depth) {
  if (!part || typeof part !== 'object') throw crmApiBodyError_('MISSING_BODY', 'FULL 形式の本文がありません');
  if (++walk.count > 1000 || depth > 40) throw crmApiBodyError_('MIME_TOO_COMPLEX', 'メールの本文構造が処理上限を超えています');
  if (part.filename || /^\s*attachment\b/i.test(crmApiHeader_(part, 'Content-Disposition'))) return [];
  var mime = String(part.mimeType || crmApiHeader_(part, 'Content-Type').split(';')[0]).trim().toLowerCase();
  if (mime === 'text/plain' || mime === 'text/html') return [{ part: part, mime: mime }];
  // Attached messages, signatures, images, and other nontext resources are not lead bodies.
  if (mime.indexOf('multipart/') !== 0) return [];
  if (!Array.isArray(part.parts) || !part.parts.length) throw crmApiBodyError_('MISSING_BODY', 'MIME コンテナーの本文がありません');
  var choices = [], all = [];
  part.parts.forEach(function(child) {
    var selected = crmApiBodyParts_(child, walk, depth + 1);
    choices.push(selected);
    all = all.concat(selected);
  });
  if (mime !== 'multipart/alternative') return all;
  for (var i = choices.length - 1; i >= 0; i--) {
    if (choices[i].some(function(candidate) { return candidate.mime === 'text/plain'; })) return choices[i];
  }
  for (var j = choices.length - 1; j >= 0; j--) if (choices[j].length) return choices[j];
  return [];
}

function crmApiHtmlToText_(html) {
  var text = html.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|head|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(script|style|head|template)\b[^>]*>[\s\S]*$/gi, '')
    .replace(/<\s*br\b[^>]*>/gi, '\n')
    .replace(/<\/(?:td|th)\s*>/gi, '\t')
    .replace(/<\/?(?:p|div|tr|table|ul|ol|li|dl|dt|dd|section|article|header|footer|h[1-6]|pre|blockquote|hr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '');
  var entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', colon: ':', tab: '\t', newline: '\n', ensp: ' ', emsp: ' ', thinsp: ' ', ndash: '–', mdash: '—', hellip: '…', middot: '·', bull: '•', copy: '©', reg: '®' };
  text = text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]+);/gi, function(all, entity) {
    if (entity.charAt(0) !== '#') return Object.prototype.hasOwnProperty.call(entities, entity.toLowerCase()) ? entities[entity.toLowerCase()] : all;
    var code = entity.charAt(1).toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
    if (!code || code > 1114111 || (code >= 55296 && code <= 57343)) throw crmApiBodyError_('INVALID_HTML', 'HTML 本文の文字参照が不正です');
    return code <= 65535 ? String.fromCharCode(code) : String.fromCharCode(55296 + ((code - 65536) >> 10), 56320 + ((code - 65536) & 1023));
  });
  return text.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function crmApiPlainBody_(payload, deps) {
  var selected = crmApiBodyParts_(payload, { count: 0 }, 0);
  var plain = selected.filter(function(candidate) { return candidate.mime === 'text/plain'; });
  if (plain.length) selected = plain;
  if (!selected.length) throw crmApiBodyError_('UNSUPPORTED_BODY', '読み取れるテキスト本文がありません');
  var text = selected.map(function(candidate) {
    var part = candidate.part, body = part.body;
    if (!body || (typeof body.data !== 'string' && !Array.isArray(body.data))) {
      if (body && body.attachmentId) throw crmApiBodyError_('ATTACHMENT_BODY', '本文の別途取得が必要です');
      throw crmApiBodyError_('MISSING_BODY', '本文データがありません');
    }
    var contentType = crmApiHeader_(part, 'Content-Type');
    var charset = contentType.match(/(?:^|;)\s*charset\s*=\s*(?:"([^"]+)"|'([^']+)'|([^;\s]+))/i);
    // Advanced Gmail can expose schema bytes fields as Byte[] rather than REST base64url.
    // Preserve signed Apps Script bytes; decode/validate with the same charset path.
    var bytes = Array.isArray(body.data) ? body.data.slice() : crmApiDecodeBase64_(body.data, deps);
    if (bytes.length > 6 * 1024 * 1024) throw crmApiBodyError_('BODY_TOO_LARGE', '本文が処理上限を超えています');
    if (body.size != null && (typeof body.size !== 'number' || !isFinite(body.size) || body.size !== bytes.length)) {
      throw crmApiBodyError_('BODY_SIZE_MISMATCH', '本文データの長さが一致しません');
    }
    var value = crmApiDecodeBytes_(bytes, charset ? (charset[1] || charset[2] || charset[3]) : 'UTF-8', deps);
    return candidate.mime === 'text/html' ? crmApiHtmlToText_(value) : value;
  }).join('\n');
  if (!text.trim()) throw crmApiBodyError_('EMPTY_BODY', '本文が空のため内容を確認できません');
  return text;
}

function crmApiWrapMessage_(resource, deps) {
  if (!resource || typeof resource.id !== 'string' || !resource.id || typeof resource.threadId !== 'string' || !resource.threadId) {
    throw crmApiBodyError_('INVALID_MESSAGE', 'メール ID またはスレッド ID がありません');
  }
  var id = resource.id, threadId = resource.threadId;
  var cachedBody, hasBody = false;
  return {
    getId: function() { return id; },
    getThread: function() { return { getId: function() { return threadId; } }; },
    getSubject: function() { return crmApiDecodedHeader_(resource.payload, 'Subject', deps); },
    getFrom: function() { return crmApiDecodedHeader_(resource.payload, 'From', deps); },
    getDate: function() {
      if (!/^[0-9]+$/.test(String(resource.internalDate == null ? '' : resource.internalDate))) {
        throw crmApiBodyError_('INVALID_DATE', 'メール受信日時がありません');
      }
      var date = new Date(Number(resource.internalDate));
      if (!isFinite(date.getTime())) throw crmApiBodyError_('INVALID_DATE', 'メール受信日時が不正です');
      return date;
    },
    getPlainBody: function() {
      if (!hasBody) { cachedBody = crmApiPlainBody_(resource.payload, deps); hasBody = true; }
      return cachedBody;
    }
  };
}

/** Durable Gmail discovery checkpoint. All helpers are pure except Read/Init/Commit. */
var CRM_DELTA_PROPERTY_KEY_ = 'CRM_GMAIL_DELTA_V1';
var CRM_DELTA_MAX_BYTES_ = 7500;
var CRM_DELTA_MAX_QUEUE_ = 120;

function crmDeltaClone_(value) {
  return JSON.parse(JSON.stringify(value));
}

function crmDeltaUtf8Bytes_(text) {
  // GAS and Node both support encodeURIComponent; no runtime-specific dependency.
  return encodeURIComponent(String(text)).replace(/%[A-Fa-f0-9]{2}/g, 'x').length;
}

function crmDeltaId_(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error('Gmail queue のメール ID が不正です');
  return id;
}

function crmDeltaEmail_(email) {
  var normalized = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+$/.test(normalized)) throw new Error('Gmail アカウントを確認できません');
  return normalized;
}

function crmDeltaTime_(value) {
  return typeof value === 'number' && isFinite(value) && value >= 0;
}

function crmDeltaHistoryId_(value) {
  return typeof value === 'string' && /^(?:[0-9]{1,128})?$/.test(value);
}

function crmDeltaToken_(value) {
  return value == null || (typeof value === 'string' && /^[\x21-\x7e]{1,2048}$/.test(value));
}

function crmDeltaSerialize_(state) {
  if (!state || state.v !== 1 || crmDeltaEmail_(state.email) !== state.email ||
      !crmDeltaHistoryId_(state.historyId) || !crmDeltaTime_(state.cursorAt) ||
      !Array.isArray(state.queue) || !crmDeltaToken_(state.historyPageToken)) {
    throw new Error('Gmail 差分取込の保存状態が不正です');
  }
  if (state.queue.length > CRM_DELTA_MAX_QUEUE_) throw new Error('Gmail queue が満杯です。保存位置は進めません');
  var seen = Object.create(null);
  state.queue.forEach(function(item) {
    if (!item || typeof item !== 'object') throw new Error('Gmail queue の保存形式が不正です');
    crmDeltaId_(item.id);
    if (seen[item.id]) throw new Error('Gmail queue にメール ID の重複があります');
    seen[item.id] = true;
    if (item.status !== 'new' && item.status !== 'pending') throw new Error('Gmail queue の処理状態が不正です');
    if (item.provider != null && (typeof item.provider !== 'string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(item.provider))) {
      throw new Error('Gmail queue の取込元が不正です');
    }
    if (item.retryAt != null && !crmDeltaTime_(item.retryAt)) throw new Error('Gmail queue の再試行時刻が不正です');
    if (item.error != null && typeof item.error !== 'string') throw new Error('Gmail queue のエラー形式が不正です');
  });
  if (state.bootstrap != null) {
    var boot = state.bootstrap;
    if (!crmDeltaHistoryId_(boot.anchor) || !crmDeltaTime_(boot.anchorAt) ||
        !crmDeltaTime_(boot.after) || !crmDeltaTime_(boot.before) || boot.before <= boot.after ||
        !Number.isInteger(boot.queryIndex) || boot.queryIndex < 0 || !crmDeltaToken_(boot.pageToken)) {
      throw new Error('Gmail 初回検索の保存状態が不正です');
    }
  }
  var text = JSON.stringify(state);
  if (crmDeltaUtf8Bytes_(text) > CRM_DELTA_MAX_BYTES_) throw new Error('Gmail queue の保存容量が不足しています。保存位置は進めません');
  return text;
}

function crmDeltaCheckedClone_(state) {
  return JSON.parse(crmDeltaSerialize_(state));
}

function crmDeltaRead_(props) {
  var text = props.getProperty(CRM_DELTA_PROPERTY_KEY_);
  if (!text) return null;
  var state;
  try { state = JSON.parse(text); }
  catch (_) { throw new Error('Gmail 差分取込の保存状態が壊れています。管理者確認が必要です'); }
  return crmDeltaCheckedClone_(state);
}

function crmDeltaCommit_(props, nextState) {
  var text = crmDeltaSerialize_(nextState);
  // Cursor and queue publish together; replay remains safe after an uncertain response.
  props.setProperty(CRM_DELTA_PROPERTY_KEY_, text);
  return JSON.parse(text);
}

/** now/cursorAt are milliseconds; priorAfter and the returned search bound are Unix seconds. */
function crmDeltaBootstrapAfter_(now, priorCursorAt, priorAfter) {
  if (!crmDeltaTime_(now)) throw new Error('Gmail 初回検索の時刻が不正です');
  var lower = Math.max(0, Math.floor((now - 30 * 86400000) / 1000));
  if (crmDeltaTime_(priorCursorAt) && priorCursorAt > 0) {
    lower = Math.min(lower, Math.max(0, Math.floor((priorCursorAt - 86400000) / 1000)));
  }
  if (crmDeltaTime_(priorAfter)) lower = Math.min(lower, Math.floor(priorAfter));
  return lower;
}

function crmDeltaInit_(props, email, now, options) {
  var account = crmDeltaEmail_(email), state = crmDeltaRead_(props);
  if (state) {
    if (state.email !== account) throw new Error('Gmail アカウントが初回設定と異なります。保存状態は変更していません');
    return state;
  }
  options = options || {};
  var historyId = options.historyId == null ? '' : options.historyId;
  state = {
    v: 1, email: account, historyId: historyId, cursorAt: 0,
    bootstrap: {
      anchor: historyId, anchorAt: now,
      after: crmDeltaBootstrapAfter_(now, options.priorCursorAt, options.priorAfter),
      before: Math.floor(now / 1000) + 1, queryIndex: 0
    },
    queue: []
  };
  return crmDeltaCommit_(props, state);
}

/** Merge an entire API page, including its checkpoint patch, without mutating state. */
function crmDeltaMerge_(state, entries, patch) {
  var next = crmDeltaCheckedClone_(state), byId = Object.create(null);
  if (!Array.isArray(entries)) throw new Error('Gmail queue への追加形式が不正です');
  next.queue.forEach(function(item) { byId[item.id] = item; });
  entries.forEach(function(entry) {
    var incoming = typeof entry === 'string' ? { id: entry, status: 'new' } : crmDeltaClone_(entry);
    if (!incoming || typeof incoming !== 'object') throw new Error('Gmail queue への追加形式が不正です');
    crmDeltaId_(incoming.id);
    var prior = byId[incoming.id];
    if (prior) {
      if (incoming.provider != null) {
        if (prior.provider != null && prior.provider !== incoming.provider) throw new Error('同じ Gmail メール ID に異なる取込元が指定されました');
        prior.provider = incoming.provider;
      }
      // Discovery replay never clears a prior parse failure or retry time.
    } else {
      if (incoming.status == null) incoming.status = 'new';
      next.queue.push(incoming);
      byId[incoming.id] = incoming;
    }
  });
  Object.keys(patch || {}).forEach(function(key) {
    if (['historyId', 'cursorAt', 'bootstrap', 'historyPageToken'].indexOf(key) < 0) throw new Error('Gmail 保存位置の更新項目が不正です: ' + key);
    if (key === 'historyPageToken' && patch[key] == null) delete next[key];
    else next[key] = crmDeltaClone_(patch[key]);
  });
  return crmDeltaCheckedClone_(next);
}

/** Fresh work comes first; reserve at most one slot for a due pending item. */
function crmDeltaSelect_(state, now, limit, provider) {
  crmDeltaSerialize_(state);
  if (!crmDeltaTime_(now) || !Number.isInteger(limit) || limit < 0) throw new Error('Gmail queue の処理上限が不正です');
  if (!limit) return [];
  var eligible = state.queue.filter(function(item) { return provider == null || item.provider === provider; });
  var fresh = eligible.filter(function(item) { return item.status === 'new'; });
  var due = eligible.filter(function(item) { return item.status === 'pending' && (item.retryAt || 0) <= now; });
  // Pick the oldest due retry; queue order is a deterministic tie breaker.
  due.sort(function(a, b) { return (a.retryAt || 0) - (b.retryAt || 0); });
  var includePending = due.length && (limit > 1 || !fresh.length);
  var selected = fresh.slice(0, limit - (includePending ? 1 : 0));
  if (includePending) selected.push(due[0]);
  return crmDeltaClone_(selected);
}

/** Only explicit completedIds are acknowledged. Missing IDs remain queued. */
function crmDeltaApplyResult_(state, result) {
  var next = crmDeltaCheckedClone_(state), known = Object.create(null), completed = Object.create(null), pending = Object.create(null);
  result = result || {};
  if (!Array.isArray(result.completedIds || []) || !Array.isArray(result.pendingIds || [])) throw new Error('Gmail 取込結果のメール ID 形式が不正です');
  next.queue.forEach(function(item) { known[item.id] = true; });
  (result.completedIds || []).forEach(function(id) {
    crmDeltaId_(id);
    if (!known[id]) throw new Error('Gmail 取込結果に queue 外のメール ID があります');
    completed[id] = true;
  });
  (result.pendingIds || []).forEach(function(id) {
    crmDeltaId_(id);
    if (!known[id] || completed[id]) throw new Error('Gmail 取込結果の要確認 ID が矛盾しています');
    pending[id] = true;
  });
  next.queue = next.queue.filter(function(item) { return !completed[item.id]; });
  next.queue.forEach(function(item) {
    if (!pending[item.id]) return;
    item.status = 'pending';
    if (result.retryAt != null) item.retryAt = result.retryAt;
    if (result.error != null) item.error = String(result.error.message || result.error).slice(0, 160);
  });
  return crmDeltaCheckedClone_(next);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    CRM_DELTA_PROPERTY_KEY_: CRM_DELTA_PROPERTY_KEY_,
    crmDeltaUtf8Bytes_: crmDeltaUtf8Bytes_, crmDeltaRead_: crmDeltaRead_,
    crmDeltaCommit_: crmDeltaCommit_, crmDeltaBootstrapAfter_: crmDeltaBootstrapAfter_,
    crmDeltaInit_: crmDeltaInit_, crmDeltaMerge_: crmDeltaMerge_,
    crmDeltaSelect_: crmDeltaSelect_, crmDeltaApplyResult_: crmDeltaApplyResult_
  };
}

/** Read-only Gmail discovery: publish one complete API page and its checkpoint together. */
var CRM_API_DISCOVERY_QUEUE_TARGET_ = 80;

function crmApiDiscoveryMetric_(metrics, key) {
  metrics[key] = (Number(metrics[key]) || 0) + 1;
}

function crmApiDiscoveryFull_() {
  var error = new Error('Gmail queue が満杯です。既存メールの処理後に同じ保存位置から再開します');
  error.code = 'QUEUE_FULL';
  return error;
}

function crmApiDiscoveryCommit_(props, state, ids, patch) {
  var next;
  try { next = crmDeltaMerge_(state, crmApiQuarantineFilter_(props, state, ids), patch); }
  catch (error) {
    if (/queue が満杯|queue の保存容量/.test(String(error.message || error))) error.code = 'QUEUE_FULL';
    throw error;
  }
  // One history record can exceed the whole queue. Such pages need future staging support.
  if (next.queue.length > CRM_API_DISCOVERY_QUEUE_TARGET_) throw crmApiDiscoveryFull_();
  return crmDeltaCommit_(props, next);
}

function crmApiDiscoveryToken_(response) {
  var token = response.nextPageToken;
  if (token == null) return null;
  if (typeof token !== 'string' || !token || !crmDeltaToken_(token)) {
    throw new Error('Gmail API の次ページ位置が不正です。保存位置は進めません');
  }
  return token;
}

function crmApiDiscoveryHistoryId_(value) {
  if (!value || !crmDeltaHistoryId_(value)) throw new Error('Gmail API の履歴 ID が不正です。保存位置は進めません');
  return value;
}

function crmApiDiscoveryResponse_(response) {
  if (!response || typeof response !== 'object' || Array.isArray(response)) {
    throw new Error('Gmail API が有効な検索結果を返しませんでした');
  }
  return response;
}

function crmApiDiscoveryExpired_(error) {
  if (!error) return false;
  var code = error.code || error.statusCode || error.status;
  if (Number(code) === 404) return true;
  if (error.details && Number(error.details.code) === 404) return true;
  return /\b404\b|requested entity was not found|history[^\n]*(?:expired|not found)|(?:expired|not found)[^\n]*history/i.test(String(error.message || error));
}

function crmApiDiscoveryRecover_(props, state, metrics, now) {
  crmApiDiscoveryMetric_(metrics, 'profile');
  var profile = crmApiDiscoveryResponse_(Gmail.Users.getProfile('me'));
  if (crmDeltaEmail_(profile.emailAddress) !== state.email) {
    throw new Error('Gmail アカウントが初回設定と異なります。保存状態は変更していません');
  }
  var anchor = crmApiDiscoveryHistoryId_(profile.historyId);
  var bootstrap = {
    anchor: anchor, anchorAt: now,
    after: crmDeltaBootstrapAfter_(now, state.cursorAt, state.bootstrap ? state.bootstrap.after : undefined),
    before: Math.floor(now / 1000) + 1, queryIndex: 0
  };
  // Retain every queued/pending ID and the old checkpoint until bootstrap completes.
  return crmApiDiscoveryCommit_(props, state, [], { bootstrap: bootstrap, historyPageToken: null });
}

function crmApiDiscover_(props, state, metrics, now) {
  state = crmDeltaCheckedClone_(state);
  metrics = metrics || {};
  if (!crmDeltaTime_(now)) throw new Error('Gmail 差分検索の実行時刻が不正です');
  // Leave space for provider routing and short pending error codes before body work.
  var free = CRM_API_DISCOVERY_QUEUE_TARGET_ - state.queue.length;
  if (free <= 0) throw crmApiDiscoveryFull_();
  var response, token, ids = [];

  if (state.bootstrap) {
    var boot = state.bootstrap;
    crmApiDiscoveryHistoryId_(boot.anchor);
    var query = '(' + ieulOpsBuildQuery_('') + ' OR ' + crmImportConfig_('ouchi').query + ' OR from:order@sell.yeay.jp subject:イエイからの査定依頼)'  +
      ' after:' + boot.after + ' before:' + boot.before;
    var listOptions = { q: query, maxResults: Math.min(20, free) };
    if (boot.pageToken != null) listOptions.pageToken = boot.pageToken;
    crmApiDiscoveryMetric_(metrics, 'list');
    response = crmApiDiscoveryResponse_(Gmail.Users.Messages.list('me', listOptions));
    token = crmApiDiscoveryToken_(response);
    if (response.messages != null && !Array.isArray(response.messages)) throw new Error('Gmail API のメール一覧が不正です');
    (response.messages || []).forEach(function(message) {
      ids.push(crmDeltaId_(message && message.id));
    });
    if (token) {
      var nextBoot = crmDeltaClone_(boot);
      nextBoot.pageToken = token;
      return crmApiDiscoveryCommit_(props, state, ids, { bootstrap: nextBoot });
    }
    return crmApiDiscoveryCommit_(props, state, ids, {
      historyId: boot.anchor, cursorAt: boot.anchorAt, bootstrap: null, historyPageToken: null
    });
  }

  crmApiDiscoveryHistoryId_(state.historyId);
  var historyOptions = { startHistoryId: state.historyId, historyTypes: ['messageAdded'], maxResults: Math.min(10, free) };
  if (state.historyPageToken != null) historyOptions.pageToken = state.historyPageToken;
  crmApiDiscoveryMetric_(metrics, 'history');
  try { response = Gmail.Users.History.list('me', historyOptions); }
  catch (error) {
    // A message.get 404 or a storage error must never trigger re-bootstrap.
    if (crmApiDiscoveryExpired_(error)) return crmApiDiscoveryRecover_(props, state, metrics, now);
    throw error;
  }
  response = crmApiDiscoveryResponse_(response);
  token = crmApiDiscoveryToken_(response);
  if (response.history != null && !Array.isArray(response.history)) throw new Error('Gmail API の履歴一覧が不正です');
  (response.history || []).forEach(function(record) {
    if (!record || typeof record !== 'object') throw new Error('Gmail API の履歴形式が不正です');
    if (record.messagesAdded != null && !Array.isArray(record.messagesAdded)) throw new Error('Gmail API の追加メール一覧が不正です');
    // Generic record.messages also includes unrelated changes; only additions are candidates.
    (record.messagesAdded || []).forEach(function(added) {
      ids.push(crmDeltaId_(added && added.message && added.message.id));
    });
  });
  if (token) return crmApiDiscoveryCommit_(props, state, ids, { historyPageToken: token });
  return crmApiDiscoveryCommit_(props, state, ids, {
    historyId: crmApiDiscoveryHistoryId_(response.historyId), cursorAt: now, historyPageToken: null
  });
}

if (typeof module !== 'undefined' && module.exports) module.exports = { crmApiDiscover_: crmApiDiscover_ };

/** Bounded read-only Gmail API sync. Existing Sheet importers perform authorized writes. */
function crmApiEnabled_() { return PropertiesService.getScriptProperties().getProperty('CRM_GMAIL_API_ENABLED') === '1'; }

function crmApiErrorKind_(e) {
  if (e && (e.code === 'QUARANTINE_STORAGE' || (e.pending === true && e.name === 'CrmApiMessageError'))) return 'other';
  var t = String((e && e.message) || e || '');
  if (/429|rateLimitExceeded|userRateLimitExceeded|quotaExceeded|dailyLimitExceeded|too many|割り当て|多すぎ|上限/i.test(t)) return 'quota';
  if (/401|403|authError|insufficientPermissions|permission|認証|権限/i.test(t)) return 'auth';
  return 'other';
}

function crmApiAccount_(metrics) {
  metrics.profile++;
  var p = Gmail.Users.getProfile('me');
  if (String(p.emailAddress).toLowerCase() !== 'housedo.toujinishi@gmail.com') throw new Error('取込対象とは別の Gmail アカウントです。顧客情報は変更していません');
  return p;
}

function crmApiKnown_(ss) {
  var out = { leads: {}, ops: {} }, sh = ss.getSheetByName(SHEET_STATUS);
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 37, sh.getLastRow() - 1, 1).getDisplayValues().forEach(function(r) {
    var m = String(r[0]).match(/msgId=([0-9a-f]+)/i); if (m) out.leads[m[1]] = true;
  });
  sh = ss.getSheetByName(IEUL_OPS_SHEET);
  if (sh && sh.getLastRow() > 1) {
    var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0];
    var index = headers.indexOf('GmailメッセージID');
    if (index < 0) throw new Error('運営連絡のメール ID 列が見つかりません');
    sh.getRange(2, index + 1, sh.getLastRow() - 1, 1).getDisplayValues().forEach(function(r) { if (r[0]) out.ops[String(r[0])] = true; });
  }
  return out;
}

function crmApiRoute_(resource, metrics) {
  var payload = resource.payload || {}, from = crmApiDecodedHeader_(payload, 'From'), subject = crmApiDecodedHeader_(payload, 'Subject');
  if (/(?:^|[<\s])order@sell\.yeay\.jp(?:[>\s]|$)/i.test(from) && /イエイからの査定依頼/.test(subject)) return 'yeay';
  if (/査定依頼が届きました/.test(subject) && /おうちクラベル/.test(subject)) return 'ouchi';
  if (/ieul-support@ieul\.jp/i.test(from) && subject.indexOf('【イエウール】不動産査定依頼のお知らせ') >= 0) return 'ieul';
  if (/@(?:[a-z0-9-]+\.)?ieul\.jp(?:[>\s]|$)/i.test(from)) return 'ops';
  // Preserve the legacy body-link query for forwarded operational notices, without downloading unrelated bodies.
  var messageId = crmApiHeader_(payload, 'Message-ID').trim();
  if (!messageId || /[\s"\\]/.test(messageId)) throw new Error('メール見出しの照合 ID がなく対象判定を保留しました');
  metrics.list++;
  var matched = Gmail.Users.Messages.list('me', { q: '(' + ieulOpsBuildQuery_('') + ') rfc822msgid:' + messageId, maxResults: 10 });
  if ((matched.messages || []).some(function(m) { return m.id === resource.id; })) return 'ops';
  if (matched.nextPageToken) throw new Error('対象判定の検索に続きがあるため確認を保留しました');
  return 'other';
}

function crmApiUpdateStates_(props, state, result, now) {
  var held = state ? crmApiQuarantineRead_(props, state.email) : {};
  ['ieul', 'ouchi', 'yeay'].forEach(function(provider) {
    var key = crmImportKey_(provider, 'STATE'), previous = crmImportReadJson_(props, key, {});
    var providerHeld = Object.keys(held).some(function(id) { var q = held[id].item; return !q.provider || q.provider === provider || (provider === 'ieul' && q.provider === 'ops'); });
    var uncertain = !state || !!state.bootstrap || !!state.historyPageToken || providerHeld || state.queue.some(function(q) { return !q.provider || q.provider === provider || (provider === 'ieul' && q.provider === 'ops'); });
    var phase = result.phase === 'cooldown' || result.phase === 'error' ? result.phase : (uncertain ? (providerHeld || (state && state.queue.some(function(q) { return q.status === 'pending'; })) ? 'pending' : 'paging') : 'ok');
    props.setProperty(key, JSON.stringify({ phase: phase, attempt: now, success: phase === 'ok' ? state.cursorAt : Number(previous.success || 0), added: Number((result.byProvider || {})[provider] || 0), error: result.errors.join(' / ').slice(0, 500), nextRetry: result.nextRetry || 0 }));
  });
}

function crmRunApiLeadImports_(manual, onlyProvider) {
  if (onlyProvider) crmImportConfig_(onlyProvider);
  var result = { ok: false, complete: false, phase: 'running', added: 0, skipped: 0, pending: 0, errors: [], byProvider: {}, nextRetry: 0 };
  var metrics = { profile: 0, history: 0, list: 0, metadata: 0, full: 0 }, now = Date.now(), deadline = now + 210000;
  var lock = LockService.getScriptLock(), locked = false, ss, props, state;
  try {
    ss = SpreadsheetApp.getActiveSpreadsheet(); props = PropertiesService.getScriptProperties();
    locked = lock.tryLock(0);
    if (!locked) { result.phase = 'busy'; return result; }
    var backoff = Number(props.getProperty('CRM_GMAIL_API_RETRY_AT') || 0);
    if (backoff > now) { result.phase = 'cooldown'; result.nextRetry = backoff; state = crmDeltaRead_(props); return result; }
    var profile = crmApiAccount_(metrics);
    var windows = ['ieul', 'ouchi'].map(function(p) { return crmImportReadJson_(props, crmImportKey_(p, 'WINDOW'), null); }).filter(Boolean);
    var priorAfter = windows.length ? Math.min.apply(null, windows.map(function(w) { return w.after; })) : undefined;
    state = crmDeltaInit_(props, profile.emailAddress, now, { historyId: String(profile.historyId), priorAfter: priorAfter });
    state = crmApiQuarantineSpill_(props, state, now);
    var discoveryError = null;
    try { state = crmApiDiscover_(props, state, metrics, now); }
    catch (e) { if (e.code === 'QUEUE_FULL') discoveryError = e; else throw e; }
    state = crmApiQuarantinePromote_(props, state, now, onlyProvider);
    var selectionState = crmDeltaClone_(state);
    if (onlyProvider) selectionState.queue = selectionState.queue.filter(function(q) { return !q.provider || q.provider === onlyProvider || (onlyProvider === 'ieul' && q.provider === 'ops'); });
    var known = crmApiKnown_(ss), selected = crmDeltaSelect_(selectionState, now, 20), groups = { ieul: [], ouchi: [], yeay: [], ops: [] };
    var grouped = 0, reservePending = selected.some(function(q) { return q.status === 'pending'; });
    for (var i = 0; i < selected.length && Date.now() < deadline; i++) {
      var item = selected[i];
      try {
        var provider = item.provider;
        if (!provider) {
          metrics.metadata++;
          var meta = Gmail.Users.Messages.get('me', item.id, { format: 'metadata', metadataHeaders: ['From', 'Subject', 'Message-ID'] });
          provider = crmApiRoute_(meta, metrics);
          state = crmDeltaCommit_(props, crmDeltaMerge_(state, [{ id: item.id, provider: provider }]));
        }
        if (provider === 'other') { state = crmApiQuarantineAck_(props, state, [item.id], result); continue; }
        if (onlyProvider && provider !== onlyProvider && !(onlyProvider === 'ieul' && provider === 'ops')) continue;
        var leadKnown = known.leads[item.id], opsKnown = known.ops[item.id];
        if (!item.retryAt && (((provider === 'ouchi' || provider === 'yeay') && leadKnown) || (provider === 'ieul' && leadKnown && opsKnown) || (provider === 'ops' && opsKnown))) {
          state = crmApiQuarantineAck_(props, state, [item.id], result); result.skipped++; continue;
        }
        if (grouped >= (reservePending && item.status !== 'pending' ? 3 : 4)) continue;
        metrics.full++; grouped++;
        var message = crmApiWrapMessage_(Gmail.Users.Messages.get('me', item.id, { format: 'full' }));
        message.getPlainBody(); message.getSubject(); message.getFrom(); message.getDate();
        groups[provider].push({ m: message, th: message.getThread() });
      } catch (e) {
        if (e.code === 'QUARANTINE_STORAGE' || crmApiErrorKind_(e) !== 'other') throw e;
        // Gmail が元メールを取得できない場合は再確認し、再試行を積み増さない。
        if (!provider && crmApiQuarantineMissing_(e)) {
          var messageMissing = false;
          try {
            metrics.metadata++;
            Gmail.Users.Messages.get('me', item.id, { format: 'minimal' });
          } catch (checkError) {
            if (crmApiErrorKind_(checkError) !== 'other') throw checkError;
            messageMissing = crmApiQuarantineMissing_(checkError);
          }
          if (messageMissing) {
            state = crmApiQuarantineAck_(props, state, [item.id], result);
            result.skipped++;
            continue;
          }
        }
        state = crmApiQuarantinePark_(props, state, { pendingIds: [item.id], retryAt: crmApiQuarantineRetryAt_(e, now), error: e }, now);
      }
    }
    // Write-ahead marker survives forced termination between record storage and reflection.
    var writeIds = groups.ieul.concat(groups.ouchi, groups.yeay, groups.ops).map(function(o) { return o.m.getId(); });
    if (writeIds.length) state = crmDeltaCommit_(props, crmDeltaApplyResult_(state, { pendingIds: writeIds, retryAt: now + 900000, error: 'write_pending' }));
    // All lead writes go through the established duplicate checks. ACK only explicit successful IDs.
    var leadComplete = {}, opsComplete = {};
    ['ieul', 'ouchi', 'yeay'].forEach(function(provider) {
      if (!groups[provider].length) return;
      var batch = groups[provider], ids = batch.map(function(o) { return o.m.getId(); });
      try {
        var options = { crmManaged: true, apiMessages: batch };
        var imported = provider === 'ieul' ? importNewLeadsFromGmail_(options) : provider === 'yeay' ? importYeayLeadsFromGmail_(options) : importOuchiKurabelLeadsFromGmail_(options);
        result.added += Number(imported.added || 0); result.byProvider[provider] = Number(imported.added || 0);
        result.skipped += Number(imported.skipped || 0);
        if (!Array.isArray(imported.completedIds) || imported.completedIds.some(function(id) { return ids.indexOf(id) < 0; })) throw new Error('取込結果の ID が今回の対象と一致しません');
        imported.completedIds.forEach(function(id) { leadComplete[id] = true; });
        if ((imported.errors || []).length) result.errors = result.errors.concat(imported.errors);
        var pendingIds = ids.filter(function(id) { return !leadComplete[id]; });
        if (pendingIds.length) state = crmDeltaCommit_(props, crmDeltaApplyResult_(state, { pendingIds: pendingIds, retryAt: now + 3600000, error: '顧客情報の解析を要確認' }));
      } catch (e) {
        state = crmDeltaCommit_(props, crmDeltaApplyResult_(state, { pendingIds: ids, retryAt: now + 3600000, error: '顧客反映処理を再確認' }));
        result.errors.push(crmImportErrorText_(e));
      }
    });
    var opsBatch = groups.ieul.concat(groups.ops);
    if (opsBatch.length) {
      try {
        var ops = processIeulOperationalEmails_(ss, { apiMessages: opsBatch, forceReflect: true });
        if (!ops || ops.skippedByLock || ops.error || (ops.errors || []).length) throw new Error('運営連絡の反映が未完了です');
        var expectedOps = opsBatch.map(function(o) { return o.m.getId(); });
        if (!Array.isArray(ops.completedIds) || expectedOps.some(function(id) { return ops.completedIds.indexOf(id) < 0; })) throw new Error('運営連絡の完了 ID が不足しています');
        if (ops.completedIds.some(function(id) { return expectedOps.indexOf(id) < 0; })) throw new Error('運営連絡の完了 ID が今回の対象と異なります');
        ops.completedIds.forEach(function(id) { opsComplete[id] = true; });
      } catch (e) {
        var opsIds = opsBatch.map(function(o) { return o.m.getId(); });
        state = crmDeltaCommit_(props, crmDeltaApplyResult_(state, { pendingIds: opsIds, retryAt: now + 3600000, error: '運営連絡の反映を要確認' }));
        result.errors.push(crmImportErrorText_(e));
      }
    }
    var completeIds = state.queue.filter(function(q) { return (q.provider === 'ouchi' || q.provider === 'yeay') ? leadComplete[q.id] : (q.provider === 'ieul' ? leadComplete[q.id] && opsComplete[q.id] : opsComplete[q.id]); }).map(function(q) { return q.id; });
    if (completeIds.length) state = crmApiQuarantineAck_(props, state, completeIds, result);
    state = crmApiQuarantineSpill_(props, state, now);
    if (discoveryError) result.errors.push('保留メールの保存容量に達しました。保存位置を維持しています');
    var holdCounts = crmApiQuarantineCount_(props, state);
    result.pending = holdCounts.pending; result.quarantined = holdCounts.quarantined;
    result.phase = result.errors.length ? 'error' : result.pending ? 'pending' : (state.bootstrap || state.historyPageToken || state.queue.length) ? 'paging' : 'ok';
    result.ok = result.complete = result.phase === 'ok';
    props.deleteProperty('CRM_GMAIL_API_RETRY_AT'); props.deleteProperty('CRM_GMAIL_API_FAILURES');
    return result;
  } catch (e) {
    result.errors.push(crmImportErrorText_(e)); result.phase = 'error';
    if (props && crmApiErrorKind_(e) === 'quota') {
      var count = Math.min(3, Number(props.getProperty('CRM_GMAIL_API_FAILURES') || 0) + 1);
      result.nextRetry = Date.now() + 3600000 * Math.pow(2, count - 1); result.phase = 'cooldown';
      props.setProperty('CRM_GMAIL_API_FAILURES', String(count)); props.setProperty('CRM_GMAIL_API_RETRY_AT', String(result.nextRetry));
    }
    return result;
  } finally {
    if (locked) {
      try { crmApiUpdateStates_(props, state, result, now); } catch (e) { result.errors.push('取込状態の保存失敗'); }
      try {
        if (PropertiesService.getDocumentProperties().getProperty('CRM_VIEWS_DIRTY')) {
          refreshCustomerSelectorList_(); result.viewsPending = !crmRefreshViews_().ok;
        }
      } catch (e) { result.viewsPending = true; }
      try { crmUpdateImportMonitor_(ss); } catch (e) { result.errors.push('取込状態の表示失敗'); }
      try {
        result.metrics = metrics; result.queue = state ? state.queue.length : null;
        props.setProperty('CRM_GMAIL_API_LAST_RUN', JSON.stringify({ at: now, phase: result.phase, added: result.added, pending: result.pending, queue: result.queue, quarantined: Number(result.quarantined || 0), metrics: metrics }));
        crmImportLog_(!!manual, null, result, result.errors.join(' / '), 'Gmail API差分 / 本文取得=' + metrics.full + ' / 残り=' + result.queue + ' / 状態=' + result.phase);
        Logger.log(JSON.stringify(result));
      } catch (e) {}
      lock.releaseLock();
    }
    if (manual && ss) crmImportManualToast_(ss, result);
  }
}

function crmEnableGmailApiSync() {
  var props = PropertiesService.getScriptProperties();
  var trial = crmImportReadJson_(props, 'CRM_GMAIL_API_TRIAL', {});
  var parserTrial = crmImportReadJson_(props, 'CRM_GMAIL_API_PARSER_TRIAL', {});
  if (!trial.ok || !parserTrial.ok || Date.now() - trial.at > 86400000 || Date.now() - parserTrial.at > 86400000) throw new Error('24時間以内の読取・解析テスト成功が必要です');
  var metrics = { profile: 0 }; crmApiAccount_(metrics);
  props.setProperty('CRM_GMAIL_API_ENABLED', '1');
  Logger.log('Gmail API 差分取込を有効化しました。既存15分トリガーと手動取込が同じ保存位置を使います');
}

function crmGmailApiRunNow() {
  if (!crmApiEnabled_()) throw new Error('本番切替前です');
  return crmRunApiLeadImports_(true);
}

/** Read-only connection/MIME trial. Does not change Gmail or customer sheets. */
function crmGmailApiReadOnlyTrial() {
  var profile = Gmail.Users.getProfile('me');
  if (String(profile.emailAddress).toLowerCase() !== 'housedo.toujinishi@gmail.com') throw new Error('取込対象とは別のメールアカウントです');
  var report = { at: Date.now(), accountOK: true, historyAvailable: !!profile.historyId, samples: [], bodyReads: 0 };
  ['ieul', 'ouchi'].forEach(function(provider) {
    var list = Gmail.Users.Messages.list('me', { q: crmImportConfig_(provider).query + ' newer_than:30d', maxResults: 2 });
    (list.messages || []).forEach(function(item) {
      var resource = Gmail.Users.Messages.get('me', item.id, { format: 'full' });
      var m = crmApiWrapMessage_(resource);
      function shape(part) { var data = (part.body || {}).data; return { mime: part.mimeType, bodyKeys: Object.keys(part.body || {}), dataType: typeof data, dataArray: Array.isArray(data), dataLength: data && data.length, elementType: data && typeof data[0], parts: (part.parts || []).map(shape) }; }
      Logger.log(JSON.stringify({ provider: provider, mimeShape: shape(resource.payload || {}) }));
      var body = m.getPlainBody();
      report.bodyReads++;
      var labelsOK = provider === 'ieul' ? /お名前|ご氏名|氏名/.test(body) && /物件住所|物件所在地|所在地/.test(body) : /・姓名：/.test(body) && /■問い合わせ番号：/.test(body);
      report.samples.push({ provider: provider, subjectOK: provider === 'ieul' ? /不動産査定依頼のお知らせ/.test(m.getSubject()) : /査定依頼が届きました/.test(m.getSubject()), bodyOK: body.length > 100 && labelsOK, dateOK: isFinite(m.getDate().getTime()) });
    });
  });
  report.ok = report.historyAvailable && report.samples.length >= 2 && report.samples.every(function(s) { return s.subjectOK && s.bodyOK && s.dateOK; });
  PropertiesService.getScriptProperties().setProperty('CRM_GMAIL_API_TRIAL', JSON.stringify(report));
  Logger.log(JSON.stringify(report));
  if (!report.ok) throw new Error('API 読取確認が未完了です。本番切替は行いません');
  return report;
}

function crmGmailApiParserTrial() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), props = PropertiesService.getScriptProperties();
  var report = { at: Date.now(), samples: [], ok: false };
  crmApiAccount_({ profile: 0 });
  ['ieul', 'ouchi'].forEach(function(provider) {
    var list = Gmail.Users.Messages.list('me', { q: crmImportConfig_(provider).query + ' newer_than:30d', maxResults: 2 });
    var messages = (list.messages || []).map(function(item) {
      var m = crmApiWrapMessage_(Gmail.Users.Messages.get('me', item.id, { format: 'full' }));
      return { m: m, th: m.getThread() };
    });
    var options = { apiMessages: messages, apiPreview: true };
    var parsed = provider === 'ieul' ? collectIeulLeads_(ss, options) : collectOuchiKurabelLeads_(ss, options);
    report.samples.push({ provider: provider, sourceCount: messages.length, parsedCount: parsed.leads.length, fieldsOK: parsed.leads.every(function(l) { return !!(l.name && l.addr && l.leadId && l.receiptObj && isFinite(l.receiptObj.getTime())); }) });
  });
  report.ok = report.samples.length === 2 && report.samples.every(function(s) { return s.sourceCount > 0 && s.sourceCount === s.parsedCount && s.fieldsOK; });
  props.setProperty('CRM_GMAIL_API_PARSER_TRIAL', JSON.stringify(report));
  Logger.log(JSON.stringify(report));
  if (!report.ok) throw new Error('既存顧客解析との接続確認が未完了です。本番切替は行いません');
  return report;
}

/** Read-only compatibility reader for existing operations searches and backfills. */
function crmApiOpsReaderDeadline_(deadline) {
  if (Date.now() >= deadline) {
    var error = new Error('運営連絡の読み取り時間を超えました。対象期間または最大件数を絞って再実行してください');
    error.code = 'GMAIL_API_DEADLINE';
    throw error;
  }
}

function crmApiOpsReaderToken_(value) {
  if (value == null) return null;
  if (typeof value !== 'string' || !/^[\x21-\x7e]{1,2048}$/.test(value)) {
    throw new Error('Gmail API の次ページ位置が不正です。運営連絡の読み取りを完了扱いにできません');
  }
  return value;
}

function crmApiSearchOperationalMessages_(query, maxMsgs, known) {
  var started = Date.now(), deadline = started + 120000;
  if (typeof query !== 'string') throw new Error('運営連絡の検索条件が不正です');
  var cap = maxMsgs == null || maxMsgs === 0 ? 200 : Number(maxMsgs);
  if (typeof maxMsgs === 'boolean' || !isFinite(cap) || cap <= 0 || Math.floor(cap) !== cap) {
    throw new Error('運営連絡の最大読取件数は正の整数で指定してください');
  }
  if (known != null && (typeof known !== 'object' || Array.isArray(known))) {
    throw new Error('運営連絡の既知メール ID の形式が不正です');
  }
  var props = PropertiesService.getScriptProperties();
  var retryAt = Number(props.getProperty('CRM_GMAIL_API_RETRY_AT') || 0);
  if (retryAt > started) {
    var cooldown = new Error('Gmail API は再試行待機中です。操作盤の次回再試行時刻以降に実行してください');
    cooldown.code = 'GMAIL_API_COOLDOWN';
    cooldown.retryAt = retryAt;
    throw cooldown;
  }
  crmApiAccount_({ profile: 0 });
  var messages = [], seen = Object.create(null), seenTokens = Object.create(null), pageToken = null;
  do {
    crmApiOpsReaderDeadline_(deadline);
    var options = { q: query, maxResults: Math.min(100, cap - messages.length) };
    if (pageToken) options.pageToken = pageToken;
    var response = Gmail.Users.Messages.list('me', options);
    if (!response || typeof response !== 'object' || Array.isArray(response) ||
        (response.messages != null && !Array.isArray(response.messages))) {
      throw new Error('Gmail API の運営連絡一覧が不正です');
    }
    var nextPageToken = crmApiOpsReaderToken_(response.nextPageToken);
    if (nextPageToken && seenTokens[nextPageToken]) throw new Error('Gmail API の次ページ位置が繰り返されています');
    if (nextPageToken) seenTokens[nextPageToken] = true;
    var page = response.messages || [];
    for (var index = 0; index < page.length && messages.length < cap; index++) {
      crmApiOpsReaderDeadline_(deadline);
      var id = page[index] && page[index].id;
      if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error('Gmail API の運営連絡メール ID が不正です');
      if (seen[id]) continue;
      seen[id] = true;
      if (known && Object.prototype.hasOwnProperty.call(known, id)) continue;
      var resource = Gmail.Users.Messages.get('me', id, { format: 'full' });
      if (!resource || resource.id !== id) throw new Error('Gmail API の運営連絡メール ID が取得対象と一致しません');
      var message = crmApiWrapMessage_(resource);
      // Legacy parsers catch some getter failures; validate before returning any messages.
      message.getPlainBody();
      message.getSubject();
      message.getFrom();
      message.getDate();
      if (message.getId() !== id) throw new Error('運営連絡メール ID の変換結果が一致しません');
      var thread = message.getThread();
      if (!thread) throw new Error('運営連絡のスレッドを確認できません');
      messages.push({ m: message, th: thread });
    }
    pageToken = nextPageToken;
  } while (pageToken && messages.length < cap);
  return messages;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { crmApiSearchOperationalMessages_: crmApiSearchOperationalMessages_ };
