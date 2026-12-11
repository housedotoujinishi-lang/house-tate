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
var CRM_DELTA_PROPERTY_KEY_ = 'BUYER_GMAIL_DELTA_V1';
var CRM_DELTA_MAX_BYTES_ = 7500;
// 7500 は「これ以上増やさない」ための余裕枠。読込・縮小はサイズで失敗させない（構造検証のみ）。
// 物理上限(約9.2KB)超えの書込は setProperty 自体が拒否するため、9500 なら保存済みの状態は必ず読める。
// さもないと一度 7500 を超えた状態から二度と回復できない（2026-12-11 復旧対応）
var CRM_DELTA_HARD_BYTES_ = 9500;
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

function crmDeltaSerialize_(state, maxBytes) {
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
  var limit = typeof maxBytes === 'number' ? maxBytes : CRM_DELTA_MAX_BYTES_;
  if (crmDeltaUtf8Bytes_(text) > limit) throw new Error('Gmail queue の保存容量が不足しています。保存位置は進めません');
  return text;
}

function crmDeltaCheckedClone_(state, maxBytes) {
  return JSON.parse(crmDeltaSerialize_(state, maxBytes));
}

function crmDeltaRead_(props) {
  var text = props.getProperty(CRM_DELTA_PROPERTY_KEY_);
  if (!text) return null;
  var state;
  try { state = JSON.parse(text); }
  catch (_) { throw new Error('Gmail 差分取込の保存状態が壊れています。管理者確認が必要です'); }
  // 長い保存済みエラーメッセージが 7500 バイト上限を圧迫して全処理が止まるため、読込時に必ず刈り込む（2026-12-11 復旧対応）
  if (state && Array.isArray(state.queue)) {
    state.queue.forEach(function(item) {
      if (item && typeof item.error === 'string' && item.error.length > 60) item.error = item.error.slice(0, 60);
    });
  }
  return crmDeltaCheckedClone_(state, CRM_DELTA_HARD_BYTES_);
}

function crmDeltaCommit_(props, nextState) {
  // 保存自体は物理上限の手前まで許す。増加の抑制は crmDeltaMerge_（既定の7500）が担う
  var text = crmDeltaSerialize_(nextState, CRM_DELTA_HARD_BYTES_);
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

/** Merge an entire API page, including its checkpoint patch, without mutating state.
 * maxBytes 省略時は増加抑制の既定値（7500）。既存項目への provider 付与など微小更新は
 * 呼び出し側が CRM_DELTA_HARD_BYTES_ を渡して満杯状態でも通す（2026-12-11） */
function crmDeltaMerge_(state, entries, patch, maxBytes) {
  var next = crmDeltaCheckedClone_(state, maxBytes), byId = Object.create(null);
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
  return crmDeltaCheckedClone_(next, maxBytes);
}

/** Fresh work comes first; reserve at most one slot for a due pending item. */
function crmDeltaSelect_(state, now, limit, provider) {
  // 容量超過の状態でも選択（ドレイン）は通す。構造の破損だけは従来どおり止める（2026-12-11 復旧対応）
  try { crmDeltaSerialize_(state); }
  catch (e) { if (!/保存容量が不足/.test(String(e && e.message || e))) throw e; }
  if (!crmDeltaTime_(now) || !Number.isInteger(limit) || limit < 0) throw new Error('Gmail queue の処理上限が不正です');
  if (!limit) return [];
  var eligible = state.queue.filter(function(item) { return provider == null || item.provider === provider; });
  var fresh = eligible.filter(function(item) { return item.status === 'new'; });
  var due = eligible.filter(function(item) { return item.status === 'pending' && (item.retryAt || 0) <= now; });
  // Pick the oldest due retries first; queue order is a deterministic tie breaker.
  due.sort(function(a, b) { return (a.retryAt || 0) - (b.retryAt || 0); });
  var selected = fresh.slice(0, limit);
  if (selected.length < limit) {
    selected = selected.concat(due.slice(0, limit - selected.length));
  } else if (due.length) {
    // Fresh work fills the run: still reserve one slot for the oldest retry.
    selected[selected.length - 1] = due[0];
  }
  return crmDeltaClone_(selected);
}

/** Only explicit completedIds are acknowledged. Missing IDs remain queued. */
function crmDeltaApplyResult_(state, result) {
  // 縮小方向の操作なので物理上限まで許す（満杯状態からのドレインを可能にする）
  var next = crmDeltaCheckedClone_(state, CRM_DELTA_HARD_BYTES_), known = Object.create(null), completed = Object.create(null), pending = Object.create(null);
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
    if (result.error != null) item.error = String(result.error.message || result.error).slice(0, 60);
  });
  return crmDeltaCheckedClone_(next, CRM_DELTA_HARD_BYTES_);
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


/** Read-only buyer Gmail discovery: commit each whole API page with its checkpoint. */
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
  try { next = crmDeltaMerge_(state, ids, patch); }
  catch (error) {
    if (/queue が満杯|queue の保存容量/.test(String(error.message || error))) error.code = 'QUEUE_FULL';
    throw error;
  }
  // A history record exceeding the entire intake limit must be staged by a future extension.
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
  // Keep every pending/raw-ingest ID; only the root controller may acknowledge a durable 06 row.
  return crmApiDiscoveryCommit_(props, state, [], { bootstrap: bootstrap, historyPageToken: null });
}

/** Existing buyer media registry remains the sole source of bootstrap search conditions. */
function crmApiDiscoveryBuyerQuery_() {
  var groups = buildSearchGroups_();
  if (!Array.isArray(groups) || !groups.length) throw new Error('買い反響の検索媒体が設定されていません');
  return groups.map(function(group) {
    var query = buildMediaQuery_(group, '');
    if (typeof query !== 'string' || !query.trim()) throw new Error('買い反響の検索条件が空です');
    return '(' + query + ')';
  }).join(' OR ');
}

function crmApiDiscover_(props, state, metrics, now) {
  // 入口の防御的コピーは物理上限で通す。増加の抑制は crmApiDiscoveryCommit_ 側が担う（2026-12-11）
  state = crmDeltaCheckedClone_(state, CRM_DELTA_HARD_BYTES_);
  metrics = metrics || {};
  if (!crmDeltaTime_(now)) throw new Error('Gmail 差分検索の実行時刻が不正です');
  var free = CRM_API_DISCOVERY_QUEUE_TARGET_ - state.queue.length;
  if (free <= 0) throw crmApiDiscoveryFull_();
  var response, token, ids = [];

  if (state.bootstrap) {
    var boot = state.bootstrap;
    crmApiDiscoveryHistoryId_(boot.anchor);
    var query = '(' + crmApiDiscoveryBuyerQuery_() + ')' +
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
    // Only History.list 404 means the saved history expired; other 404s must not reset discovery.
    if (crmApiDiscoveryExpired_(error)) return crmApiDiscoveryRecover_(props, state, metrics, now);
    throw error;
  }
  response = crmApiDiscoveryResponse_(response);
  token = crmApiDiscoveryToken_(response);
  if (response.history != null && !Array.isArray(response.history)) throw new Error('Gmail API の履歴一覧が不正です');
  (response.history || []).forEach(function(record) {
    if (!record || typeof record !== 'object') throw new Error('Gmail API の履歴形式が不正です');
    if (record.messagesAdded != null && !Array.isArray(record.messagesAdded)) throw new Error('Gmail API の追加メール一覧が不正です');
    // Capture all additions; controller routes buyer messages before requesting a FULL body.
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


/** Buyer-only compatibility for Advanced Gmail text already transcoded to UTF-8 Byte[].
 * No source/body text is rewritten. A single wave-dash equivalence is used ONLY to
 * verify ISO-2022-JP roundtripping and its original byte length. A Windows ISO
 * variant is accepted only with an exact, unmodified-text roundtrip. Other
 * uncertainty stays pending through the shared strict adapter. No Gmail or Sheet calls.
 */
function buyerApiCompatFailure_() {
  return crmApiBodyError_('BUYER_BODY_COMPAT_UNVERIFIED', '本文の文字コード変換を安全に検証できません');
}

function buyerApiCompatClone_(value, depth) {
  if (value == null || typeof value !== 'object') return value;
  if (depth > 60) throw crmApiBodyError_('MIME_TOO_COMPLEX', '本文構造の複製上限を超えています');
  if (Array.isArray(value)) {
    if (value.length > 6 * 1024 * 1024) throw crmApiBodyError_('BODY_TOO_LARGE', '本文が処理上限を超えています');
    return value.map(function(item) { return buyerApiCompatClone_(item, depth + 1); });
  }
  var copied = Object.create(null);
  Object.keys(value).forEach(function(key) { copied[key] = buyerApiCompatClone_(value[key], depth + 1); });
  return copied;
}

function buyerApiCompatEncode_(text, charset, utilities, validationCharset) {
  try {
    var blob = utilities.newBlob('');
    if (!blob || typeof blob.setDataFromString !== 'function') throw buyerApiCompatFailure_();
    blob = blob.setDataFromString(text, charset);
    if (!blob || typeof blob.getBytes !== 'function') throw buyerApiCompatFailure_();
    var bytes = blob.getBytes();
    if (!Array.isArray(bytes)) throw buyerApiCompatFailure_();
    crmApiValidateBytes_(bytes, validationCharset || charset);
    return bytes;
  } catch (e) {
    if (e && e.name === 'CrmApiMessageError') throw e;
    throw buyerApiCompatFailure_();
  }
}

function buyerApiCompatIsoRoundTrip_(text, charset, size, utilities, waveDashEquivalent) {
  try {
    // Both encoders must emit strict seven-bit ISO-2022-JP structure. The shared
    // validator does not recognize the Java Windows charset identifier itself.
    var iso = buyerApiCompatEncode_(text, charset, utilities, 'ISO-2022-JP');
    if (iso.length !== size) return false;
    var restored = utilities.newBlob(iso).getDataAsString(charset);
    if (typeof restored !== 'string') return false;
    return waveDashEquivalent ? restored.replace(/\uFF5E/g, '\u301C') === text : restored === text;
  } catch (_) { return false; }
}

function buyerApiCompatPart_(part, deps) {
  var body = part.body;
  if (!body || body.attachmentId || !Array.isArray(body.data) ||
      typeof body.size !== 'number' || !isFinite(body.size) || body.size <= 0 ||
      Math.floor(body.size) !== body.size || body.size === body.data.length ||
      !body.data.some(function(byte) { return typeof byte === 'number' && (byte & 255) > 127; })) return false;
  var headers = (part.headers || []).filter(function(header) {
    return header && String(header.name || '').toLowerCase() === 'content-type';
  });
  if (headers.length !== 1) return false;
  var contentType = crmApiHeader_(part, 'Content-Type');
  if ((contentType.match(/(?:^|;)\s*charset\s*=/gi) || []).length !== 1) return false;
  var declaration = contentType.match(/(?:^|;)\s*charset\s*=\s*(?:"([^"]+)"|'([^']+)'|([^;\s]+))/i);
  if (!declaration || String(declaration[1] || declaration[2] || declaration[3]).toUpperCase() !== 'ISO-2022-JP') return false;
  if (body.data.length > 6 * 1024 * 1024) throw crmApiBodyError_('BODY_TOO_LARGE', '本文が処理上限を超えています');

  var bytes = body.data, utilities = crmApiUtilities_(deps), raw;
  crmApiValidateBytes_(bytes, 'UTF-8');
  try { raw = utilities.newBlob(bytes).getDataAsString('UTF-8'); }
  catch (_) { throw buyerApiCompatFailure_(); }
  // This comparison intentionally precedes the shared adapter's newline/BOM normalization.
  if (typeof raw !== 'string' || /\uFFFD|\u0000/.test(raw)) throw buyerApiCompatFailure_();
  var utf8 = buyerApiCompatEncode_(raw, 'UTF-8', utilities);
  if (utf8.length !== bytes.length || utf8.some(function(byte, i) { return (byte & 255) !== (bytes[i] & 255); })) throw buyerApiCompatFailure_();

  // Java's ISO encoder substitutes FF5E. Verify only its single known JIS equivalent,
  // never alter the returned body, and reject every other lossy substitution.
  var verificationText = raw.replace(/\uFF5E/g, '\u301C');
  // Some ISO decoders map the same JIS wave dash back to FF5E rather than 301C.
  // Accept exactly that same equivalence on both verification sides, nothing else.
  var verified = buyerApiCompatIsoRoundTrip_(verificationText, 'ISO-2022-JP', body.size, utilities, true);
  // Some source mail uses the MS932-based ISO variant for characters such as ㎡.
  // Try only this known Java charset, using the ORIGINAL text with no equivalences.
  // Exact length, strict ISO structure, and exact roundtrip are all mandatory.
  if (!verified) verified = buyerApiCompatIsoRoundTrip_(raw, 'x-windows-iso2022jp', body.size, utilities, false);
  if (!verified) throw buyerApiCompatFailure_();

  // The original bytes, Subject, From, internalDate, and ID remain unchanged.
  body.size = bytes.length;
  headers[0].value = contentType.replace(/((?:^|;)\s*charset\s*=\s*)(?:"[^"]*"|'[^']*'|[^;\s]+)/i, '$1UTF-8');
  return true;
}

function buyerApiCompatResource_(resource, deps) {
  // Validate/bound MIME traversal before cloning. Only the same chosen plain/HTML
  // parts used by crmApiPlainBody_ are eligible; attachments/unused alternatives aren't.
  crmApiBodyParts_(resource.payload, { count: 0 }, 0);
  var copied = buyerApiCompatClone_(resource, 0);
  var selected = crmApiBodyParts_(copied.payload, { count: 0 }, 0);
  var plain = selected.filter(function(candidate) { return candidate.mime === 'text/plain'; });
  if (plain.length) selected = plain;
  var changed = false;
  selected.forEach(function(candidate) { if (buyerApiCompatPart_(candidate.part, deps)) changed = true; });
  // Non-candidates retain exactly the shared adapter's behavior, not a relaxed copy.
  return changed ? copied : resource;
}

function buyerApiWrapMessage_(resource, deps) {
  var wrapped = crmApiWrapMessage_(resource, deps), bodyWrapper;
  wrapped.getPlainBody = function() {
    if (!bodyWrapper) bodyWrapper = crmApiWrapMessage_(buyerApiCompatResource_(resource, deps), deps);
    return bodyWrapper.getPlainBody();
  };
  return wrapped;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { buyerApiWrapMessage_: buyerApiWrapMessage_, buyerApiCompatResource_: buyerApiCompatResource_ };


/** Buyer Gmail API stage. The existing AutoSync ScriptLock and production guards own execution. */
var BUYER_API_FLAG_ = 'BUYER_GMAIL_API_ENABLED';
var BUYER_API_RETRY_ = 'BUYER_GMAIL_API_RETRY_AT';
var BUYER_API_STATE_ = 'BUYER_GMAIL_API_LAST_RUN';

function buyerApiEnabled_() { return PropertiesService.getScriptProperties().getProperty(BUYER_API_FLAG_) === '1'; }
function buyerApiBackoffLeft_(now) { return Math.max(0, Number(PropertiesService.getScriptProperties().getProperty(BUYER_API_RETRY_) || 0) - now); }
function buyerApiErrorKind_(e) {
  if (e && e.name === 'CrmApiMessageError') return 'other';
  var text = String(e && e.message || e);
  if (/429|rateLimitExceeded|userRateLimitExceeded|quotaExceeded|dailyLimitExceeded|too many|割り当て|上限/i.test(text)) return 'quota';
  if (/401|403|authError|insufficientPermissions|permission|認証|権限/i.test(text)) return 'auth';
  return 'other';
}
function buyerApiAccount_(metrics) {
  metrics.profile++;
  var p = Gmail.Users.getProfile('me');
  if (String(p.emailAddress).toLowerCase() !== 'housedo.toujinishi@gmail.com') throw new Error('取込対象と異なる Gmail アカウントです');
  crmApiDiscoveryHistoryId_(p.historyId);
  return p;
}
function buyerApiIsCandidate_(resource) {
  var payload = resource.payload || {};
  var from = extractAddress_(crmApiDecodedHeader_(payload, 'From'));
  var subject = crmApiDecodedHeader_(payload, 'Subject');
  if (!from || !subject) throw new Error('メール見出しが不足しているため判定を保留しました');
  return MEDIA_REGISTRY.some(function(m) {
    if (m.subject) m.subject.lastIndex = 0;
    return m.from === from && (!m.subject || m.subject.test(subject));
  });
}
function buyerApiResource_(resource, id) {
  if (!resource || resource.id !== id) throw new Error('取得したメール ID が要求と一致しません');
  return resource;
}
/** 06 is the durable downstream work queue. ACK here means original saved, NOT customer expansion complete. */
function buyerApiReadOriginals_(pf) {
  var sh = pf.sheet, last = sh.getLastRow(), out = {};
  if (last <= pf.headerRow) return out;
  sh.getRange(pf.headerRow + 1, 1, last - pf.headerRow, 23).getValues().forEach(function(r, i) {
    var id = String(r[20] || '').trim();
    if (!id) return;
    if (out[id]) throw new Error('原本に同じメール ID が重複しています（行' + (pf.headerRow + 1 + i) + '）');
    var status = String(r[21] || '').trim();
    out[id] = { row: pf.headerRow + 1 + i, values: r, valid: !!r[0] && !!r[1] && !!r[2] &&
      ['未処理', '承認済', '要確認', '取込済'].indexOf(status) >= 0 && (status !== '取込済' || !!r[22]) };
  });
  return out;
}
function buyerApiAck_(props, state, selectedIds, ids) {
  if (ids.some(function(id) { return selectedIds.indexOf(id) < 0; })) throw new Error('今回の対象外 ID は完了にできません');
  return crmDeltaCommit_(props, crmDeltaApplyResult_(state, { completedIds: ids }));
}
function buyerApiPending_(props, state, id, now, code) {
  return crmDeltaCommit_(props, crmDeltaApplyResult_(state, { pendingIds: [id], retryAt: now + 3600000, error: code || 'parse_pending' }));
}
function buyerApiOriginalMismatch_() {
  var error = new Error('原本の保存内容が解析結果と一致しません。原本を確認するまで完了扱いにしません');
  error.code = 'original_mismatch'; return error;
}
function buyerApiBlockExpansion_() {
  var error = new Error('不一致原本の隔離を確認できないため、承認処理と顧客展開を停止します');
  error.code = 'original_quarantine_failed'; error.buyerBlockExpansion = true; return error;
}
/** Quarantine only V, then verify that the same U message ID is still held for review. */
function buyerApiQuarantineOriginal_(pf, id) {
  try {
    var originals = buyerApiReadOriginals_(pf), original = originals[id];
    if (!original) throw buyerApiBlockExpansion_();
    var status = String(original.values[21] || '').trim();
    if (status === '取込済' && String(original.values[22] || '').trim()) throw buyerApiBlockExpansion_();
    if (status !== '要確認') pf.sheet.getRange(original.row, 22, 1, 1).setValues([['要確認']]);
    SpreadsheetApp.flush();
    var checked = buyerApiReadOriginals_(pf), held = checked[id];
    if (!held || held.row !== original.row || String(held.values[21] || '').trim() !== '要確認' ||
        String(held.values[22] || '') !== String(original.values[22] || '')) throw buyerApiBlockExpansion_();
    return checked;
  } catch (_) { throw buyerApiBlockExpansion_(); }
}
/** 解析できない形式のメールは 06 に「要確認」行だけ残して queue から外す（2026-12-11）。
 * 放置すると queue が膨らみ保存容量を圧迫するため、人の確認に回して流れを止めない。
 */
function buyerApiWriteReviewStub_(pf, id, ctx) {
  var row = [];
  for (var i = 0; i < 23; i++) row.push('');
  row[0] = (ctx && ctx.date instanceof Date) ? ctx.date : new Date();
  row[1] = String((ctx && ctx.subject) || '').replace(/^[=+]/, '').slice(0, 200);
  row[2] = String((ctx && ctx.sender) || '');
  row[7] = '自動解析できないメール形式のため要確認（Gmailで本文を確認してください）';
  row[20] = id;
  row[21] = '要確認';
  pf.sheet.appendRow(row);
  SpreadsheetApp.flush();
  var checked = buyerApiReadOriginals_(pf);
  if (!checked[id]) throw new Error('要確認行の保存を確認できません');
  return checked;
}
/** Called by AutoSync before every mark/expand stage, even during Gmail cooldown.
 * No Gmail calls; every saved mismatch is checked regardless of its retryAt.
 */
function buyerApiAssertExpansionSafe_() {
  if (!buyerApiEnabled_()) return { checked: 0 };
  try {
    var props = PropertiesService.getScriptProperties(), state = crmDeltaRead_(props);
    var items = state ? state.queue.filter(function(item) {
      return item.error === 'original_mismatch' || item.error === 'original_write_pending';
    }) : [];
    if (!items.length) return { checked: 0 };
    var pf = preflight06_(), originals = buyerApiReadOriginals_(pf), checked = 0;
    items.forEach(function(item) {
      // No original exists yet: normal body/write retry remains safe.
      if (item.error === 'original_write_pending' && !originals[item.id]) return;
      var markerError;
      if (item.error === 'original_write_pending') {
        try { state = crmDeltaCommit_(props, crmDeltaApplyResult_(state, { pendingIds: [item.id], error: 'original_mismatch' })); }
        catch (_) { markerError = buyerApiBlockExpansion_(); }
      }
      // A property failure must not prevent attempting the protective V write.
      originals = buyerApiQuarantineOriginal_(pf, item.id);
      if (markerError) throw markerError;
      checked++;
    });
    return { checked: checked };
  } catch (_) { throw buyerApiBlockExpansion_(); }
}
function buyerApiPriorAfter_(props) {
  // Preserve an unfinished full backfill, rather than silently reducing it to 30 days.
  if (props.getProperty(S2A_BACKFILL_STATE_KEY) === 'done') return undefined;
  var parts = String(MI_BACKFILL_DEFAULT_AFTER).match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (!parts) throw new Error('旧取込の開始日を確認できません');
  return Math.floor(Date.UTC(+parts[1], +parts[2] - 1, +parts[3]) / 1000) - 86400;
}
function buyerApiIngest_(mode, startedAt) {
  if (!buyerApiEnabled_() || !miAutoSyncActive_()) throw new Error('常設同期のロック内でのみ Gmail API 取込を実行できます');
  var now = Date.now(), deadline = Math.min(startedAt + S2A_INGEST_BUDGET_MS, now + 90000);
  var props = PropertiesService.getScriptProperties(), state;
  var out = { fetched: 0, accepted: 0, written: 0, skipped: 0, rejected: 0, truncated: true, pending: 0, phase: 'running', errors: [], metrics: { profile: 0, history: 0, list: 0, metadata: 0, full: 0 } };
  try {
    if (buyerApiBackoffLeft_(now) > 0) { out.phase = 'cooldown'; out.skippedByQuota = true; state = crmDeltaRead_(props); return out; }
    var pf = preflight06_(), known = buyerApiReadOriginals_(pf), profile = buyerApiAccount_(out.metrics);
    state = crmDeltaInit_(props, profile.emailAddress, now, { historyId: profile.historyId, priorAfter: buyerApiPriorAfter_(props) });
    // Explicit backfill reuses the durable cursor while one is running. Completed syncs can be rescanned manually.
    if (mode === 'backfill' && !state.bootstrap && !state.historyPageToken && !state.queue.length) {
      var after = Math.floor(parseAfterMillis_('after:' + MI_BACKFILL_DEFAULT_AFTER) / 1000) - 86400;
      state = crmApiDiscoveryCommit_(props, state, [], { bootstrap: { anchor: profile.historyId, anchorAt: now, after: after, before: Math.floor(now / 1000) + 1, queryIndex: 0 }, historyPageToken: null });
    }
    var capacityWarning = false;
    try { state = crmApiDiscover_(props, state, out.metrics, now); }
    catch (e) { if (e.code === 'QUEUE_FULL') capacityWarning = true; else throw e; }
    var selected = crmDeltaSelect_(state, now, 20), selectedIds = selected.map(function(q) { return q.id; });
    var hasRetry = selected.some(function(q) { return q.status === 'pending'; });
    for (var i = 0; i < selected.length && Date.now() < deadline; i++) {
      var item = selected[i], originalWriteStarted = false;
      try {
        if (item.error === 'original_mismatch') throw buyerApiOriginalMismatch_();
        if (item.error === 'original_write_pending' && known[item.id]) throw buyerApiOriginalMismatch_();
        // One atomic A:W write creates the original. Downstream work is resumed from its status even after Gmail ACK.
        if (known[item.id]) {
          if (!known[item.id].valid) throw new Error('原本行が未完成です');
          state = buyerApiAck_(props, state, selectedIds, [item.id]); out.skipped++; continue;
        }
        var candidate = item.provider === 'buyer';
        if (!item.provider) {
          out.metrics.metadata++;
          candidate = buyerApiIsCandidate_(buyerApiResource_(Gmail.Users.Messages.get('me', item.id, { format: 'metadata', metadataHeaders: ['From', 'Subject'] }), item.id));
          state = crmDeltaCommit_(props, crmDeltaMerge_(state, [{ id: item.id, provider: candidate ? 'buyer' : 'other' }], null, CRM_DELTA_HARD_BYTES_));
        }
        if (!candidate) { state = buyerApiAck_(props, state, selectedIds, [item.id]); out.rejected++; continue; }
        if (out.metrics.full >= (hasRetry && item.status !== 'pending' ? 6 : 8)) continue;
        out.metrics.full++; out.fetched++;
        var msg = buyerApiWrapMessage_(buyerApiResource_(Gmail.Users.Messages.get('me', item.id, { format: 'full' }), item.id));
        var ctx = toContext_(msg), media = detectMedia_(ctx.sender, ctx.subject, ctx.body);
        // A recognized sender/subject with changed body is a review, not a permanent discard.
        if (!media) {
          // 形式不明のメールは要確認行として 06 に残し、queue からは完了扱いで外す（2026-12-11）
          known = buyerApiWriteReviewStub_(pf, item.id, ctx);
          state = buyerApiAck_(props, state, selectedIds, [item.id]);
          out.skipped++;
          continue;
        }
        if (media.rejected) { state = buyerApiAck_(props, state, selectedIds, [item.id]); out.rejected++; continue; }
        state = crmDeltaCommit_(props, crmDeltaApplyResult_(state, { pendingIds: [item.id], retryAt: now + 900000, error: 'original_write_pending' }));
        originalWriteStarted = true;
        var r = runIngest_({ label: 'gmail-api', dryRun: false, dateFilter: '', maxPerRun: 0, messages: [msg] });
        if (r.rejected || r.truncated || r.accepted !== 1 || r.written !== 1 || !r.records || r.records.length !== 1 || r.records[0].messageId !== item.id) {
          throw new Error('メール解析または原本保存が未完了です');
        }
        SpreadsheetApp.flush();
        known = buyerApiReadOriginals_(pf);
        if (!known[item.id] || !known[item.id].valid) throw new Error('原本の保存結果を確認できません');
        // Verify original parsed fields. A mismatch must quarantine V before downstream work.
        var expected = toRow06_(r.records[0]), actual = known[item.id].values;
        for (var col = 1; col < 21; col++) {
          if (String(expected[col] == null ? '' : expected[col]) !== String(actual[col] == null ? '' : actual[col])) throw buyerApiOriginalMismatch_();
        }
        state = buyerApiAck_(props, state, selectedIds, [item.id]); out.accepted++; out.written++;
      } catch (e) {
        if (e && e.code === 'original_mismatch') {
          var isolationError;
          try { state = buyerApiPending_(props, state, item.id, now, 'original_mismatch'); }
          catch (_) { isolationError = buyerApiBlockExpansion_(); }
          // Attempt quarantine even when publishing the pending marker failed.
          try { known = buyerApiQuarantineOriginal_(pf, item.id); }
          catch (quarantineError) { isolationError = quarantineError; }
          if (isolationError) throw isolationError;
          continue;
        }
        if (e && e.buyerBlockExpansion) throw e;
        if (buyerApiErrorKind_(e) !== 'other') throw e;
        // メールが受信箱・ゴミ箱から完全に削除済み（30日超の自動削除など）。再取得は不可能なので完了扱いで外す（2026-12-11）
        if (!originalWriteStarted && /Requested entity was not found/i.test(String(e && e.message || e))) {
          state = buyerApiAck_(props, state, selectedIds, [item.id]);
          if (out.gone == null) out.gone = 0;
          out.gone++;
          continue;
        }
        // 原因調査のため実メッセージの先頭を保留コードとログに残す（2026-12-11）
        if (out.itemErrors == null) out.itemErrors = [];
        if (out.itemErrors.length < 3) out.itemErrors.push(String(e && e.message || e).slice(0, 110));
        state = buyerApiPending_(props, state, item.id, now, originalWriteStarted ? 'original_write_pending' : e.code || ('P:' + String(e && e.message || e).slice(0, 45)));
      }
    }
    out.pending = state.queue.filter(function(q) { return q.status === 'pending'; }).length;
    out.truncated = !!state.bootstrap || !!state.historyPageToken || !!state.queue.length;
    out.phase = capacityWarning ? 'capacity' : out.pending ? 'pending' : out.truncated ? 'paging' : 'ok';
    if (capacityWarning) out.errors.push('保存枠が満杯のため取得位置を維持しています');
    props.deleteProperty(BUYER_API_RETRY_); props.deleteProperty('BUYER_GMAIL_API_FAILURES');
    return out;
  } catch (e) {
    out.phase = 'error'; out.errors.push(String(e && e.message || e).slice(0, 300));
    if (e && e.buyerBlockExpansion) { out.buyerBlockExpansion = true; throw e; }
    if (buyerApiErrorKind_(e) === 'quota') {
      var count = Math.min(3, Number(props.getProperty('BUYER_GMAIL_API_FAILURES') || 0) + 1);
      props.setProperty('BUYER_GMAIL_API_FAILURES', String(count));
      props.setProperty(BUYER_API_RETRY_, String(Date.now() + 3600000 * Math.pow(2, count - 1)));
      out.phase = 'cooldown'; out.skippedByQuota = true;
      return out;
    }
    throw e;
  } finally {
    out.queue = state ? state.queue.length : null;
    out.at = now;
    try { props.setProperty(BUYER_API_STATE_, JSON.stringify(out)); }
    catch (stateError) { if (out.buyerBlockExpansion) throw buyerApiBlockExpansion_(); throw stateError; }
    Logger.log('Gmail API 原本取込: ' + JSON.stringify(out));
    buyerApiLogRun_(out, state);
  }
}

/** 実行結果を 99_買い取込実行ログ に残す（最新100行）。可視化専用で、失敗しても本処理に影響させない（2026-12-11） */
function buyerApiLogRun_(out, state) {
  try {
    var ss = SpreadsheetApp.openById(S2A_SPREADSHEET_ID);
    var sh = ss.getSheetByName('99_買い取込実行ログ');
    if (!sh) {
      sh = ss.insertSheet('99_買い取込実行ログ');
      sh.getRange(1, 1, 1, 4).setValues([['日時', 'phase', 'metrics / queue', '詳細（エラー・保留内訳）']]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
    var codes = {};
    if (state && state.queue) {
      state.queue.forEach(function(q) {
        if (q.status === 'pending') { var k = String(q.error || '?').slice(0, 40); codes[k] = (codes[k] || 0) + 1; }
      });
    }
    sh.insertRowAfter(1);
    sh.getRange(2, 1, 1, 4).setValues([[
      new Date(),
      String(out.phase || ''),
      JSON.stringify(out.metrics || {}) + ' queue=' + (state && state.queue ? state.queue.length : '?') + ' fetched=' + out.fetched + ' accepted=' + out.accepted + ' skipped=' + out.skipped + ' rejected=' + out.rejected + ' 削除済みメール除外=' + (out.gone || 0),
      (out.errors || []).concat(out.itemErrors || []).join(' | ').slice(0, 400) + ' / 保留内訳: ' + JSON.stringify(codes).slice(0, 400)
    ]]);
    var last = sh.getLastRow();
    if (last > 101) sh.deleteRows(102, last - 101);
  } catch (_) {}
}

function buyerGmailApiReadOnlyTrial() {
  s2aAssertProduction_();
  var metrics = { profile: 0 }, profile = buyerApiAccount_(metrics), groups = buildSearchGroups_(), checked = [];
  for (var g = 0; g < groups.length; g++) {
    var found = Gmail.Users.Messages.list('me', { q: buildMediaQuery_(groups[g], 'after:' + MI_BACKFILL_DEFAULT_AFTER), maxResults: 1 });
    if (!(found.messages || []).length) { checked.push({ group: g, samples: 0 }); continue; }
    var id = found.messages[0].id;
    var msg = buyerApiWrapMessage_(buyerApiResource_(Gmail.Users.Messages.get('me', id, { format: 'full' }), id));
    var ctx = toContext_(msg), media = detectMedia_(ctx.sender, ctx.subject, ctx.body);
    if (!media || media.rejected) throw new Error('読取試験で媒体を解析できません（グループ' + g + '）');
    var rec = MI_PARSERS[media.parser](ctx);
    if (!rec || (!rec.name && !rec.phone && !rec.email)) throw new Error('読取試験で顧客識別情報を確認できません');
    checked.push({ group: g, media: media.key, samples: 1, name: !!rec.name, phone: !!rec.phone, email: !!rec.email, date: !isNaN(ctx.date.getTime()) });
  }
  if (!checked.some(function(x) { return x.samples; })) throw new Error('試験対象メールが見つかりません');
  var out = { ok: true, at: Date.now(), account: profile.emailAddress, checked: checked,
    legacyBackfillDone: PropertiesService.getScriptProperties().getProperty(S2A_BACKFILL_STATE_KEY) === 'done',
    legacyQuotaWaitMinutes: Math.max(0, Math.ceil(s2aGmailBackoffLeft_(Date.now()) / 60000)) };
  PropertiesService.getScriptProperties().setProperty('BUYER_GMAIL_API_TRIAL', JSON.stringify(out));
  Logger.log(JSON.stringify(out)); return out;
}
function buyerEnableGmailApiSync() {
  var props = PropertiesService.getScriptProperties(), trial = JSON.parse(props.getProperty('BUYER_GMAIL_API_TRIAL') || '{}');
  s2aAssertProduction_(); s2aAssertEnabled_();
  if (!trial.ok || Date.now() - trial.at > 86400000) throw new Error('24時間以内の実メール解析試験成功が必要です');
  buyerApiAccount_({ profile: 0 });
  props.setProperty(BUYER_API_FLAG_, '1');
  Logger.log('買い反響 Gmail API 差分取込を有効化しました。既存15分トリガーを維持しています');
}
function buyerGmailApiBodyDiagnostic() {
  s2aAssertProduction_(); buyerApiAccount_({ profile: 0 });
  var reports = buildSearchGroups_().map(function(group, groupIndex) {
  var found = Gmail.Users.Messages.list('me', { q: buildMediaQuery_(group, 'after:' + MI_BACKFILL_DEFAULT_AFTER), maxResults: 1 });
  if (!(found.messages || []).length) return { group: groupIndex, samples: 0 };
  var resource = Gmail.Users.Messages.get('me', found.messages[0].id, { format: 'full' });
  var report = crmApiBodyParts_(resource.payload, { count: 0 }, 0).map(function(c) {
    var b = c.part.body || {}, bytes = Array.isArray(b.data) ? b.data : crmApiDecodeBase64_(b.data);
    crmApiValidateBytes_(bytes, 'UTF-8');
    var utf8 = Utilities.newBlob(bytes).getDataAsString('UTF-8');
    var utf8 = utf8.replace(/\uFF5E/g, '\u301C');
    var iso = Utilities.newBlob('').setDataFromString(utf8, 'ISO-2022-JP').getBytes();
    var back = Utilities.newBlob(iso).getDataAsString('ISO-2022-JP'), diffs = [];
    for (var i = 0; i < Math.max(back.length, utf8.length); i++) if (back.charAt(i) !== utf8.charAt(i) && diffs.length < 10) diffs.push([utf8.charCodeAt(i), back.charCodeAt(i)]);
    return { mime: c.mime, contentType: crmApiHeader_(c.part, 'Content-Type'), size: b.size, sizeType: typeof b.size, dataType: typeof b.data, array: Array.isArray(b.data), dataLength: b.data && b.data.length, bytesLength: bytes.length, negativeBytes: bytes.filter(function(v) { return v < 0; }).length, strictUtf8: true, isoRoundtripBytes: iso.length, isoRoundtripEqual: back === utf8, codePointDifferences: diffs, sameCharLength: back.length === utf8.length };
  });
  var compat = 'ok'; try { buyerApiWrapMessage_(resource).getPlainBody(); } catch (e) { compat = e.code || 'error'; }
  var item = { group: groupIndex, samples: 1, parts: report, compat: compat }; Logger.log(JSON.stringify(item)); return item;
  });
  return reports;
}
function buyerGmailApiRunNow() {
  if (!buyerApiEnabled_()) throw new Error('切替前です');
  var out = runProdAutoSync();
  Logger.log('買い差分同期結果: ' + JSON.stringify({ ingest: out.ingest, expand: out.expand, verify: out.verify, errors: out.errors }));
  return out;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { buyerApiIngest_: buyerApiIngest_, buyerApiIsCandidate_: buyerApiIsCandidate_, buyerApiReadOriginals_: buyerApiReadOriginals_, buyerApiAck_: buyerApiAck_, buyerApiPriorAfter_: buyerApiPriorAfter_ };


/** Grounded spare area only: 00_操作盤 A18:D25, checked blank before deployment. */
function buyerApiMonitor_(ss, out) {
  var sh = ss.getSheetByName('00_操作盤');
  if (!sh) throw new Error('操作盤が見つかりません');
  var area = sh.getRange('A18:D25'), title = 'メール自動取込（新着差分）';
  var current = area.getValues();
  if (area.getFormulas().some(function(r) { return r.some(function(f) { return f !== ''; }); })) throw new Error('モニター予定位置に数式があるため上書きしません');
  if (current[0][0] !== title && current.some(function(r) { return r.some(function(v) { return v !== ''; }); })) throw new Error('取込モニター予定位置に別の入力があるため上書きしません');
  var allowedMerges = current[0][0] === title ? ['A18:D18', 'A24:D24', 'A25:D25'] : [];
  if (area.getMergedRanges().some(function(r) { return allowedMerges.indexOf(r.getA1Notation()) < 0; })) throw new Error('モニター予定位置に別の結合セルがあるため上書きしません');
  var props = PropertiesService.getScriptProperties(), state = crmDeltaRead_(props);
  var last = JSON.parse(props.getProperty(BUYER_API_STATE_) || '{}'), wait = buyerApiBackoffLeft_(Date.now());
  var phases = { running: '処理中', cooldown: '上限回復待ち', error: '要確認', capacity: '保存枠を要確認', pending: '解析を要確認', paging: '過去分確認中', ok: '正常' };
  var phase = wait > 0 ? 'cooldown' : last.phase || 'running';
  if (out.errors.length) phase = 'error';
  var events = out.verify && out.verify.events;
  var remaining = events ? Number(events['未処理'] || 0) + Number(events['承認済'] || 0) : '未確認';
  var review = events ? Number(events['要確認'] || 0) : '未確認';
  var pending = state ? state.queue.filter(function(q) { return q.status === 'pending'; }).length : '未確認';
  var note = '原本保存後、顧客登録まで自動処理。要確認は06へ。';
  var retry = wait > 0 ? '再試行予定: ' + Utilities.formatDate(new Date(Date.now() + wait), 'Asia/Tokyo', 'M/d HH:mm') : '15分ごとに自動確認（既存設定）';
  if (current[0][0] !== title) {
    if (area.getMergedRanges().length) throw new Error('モニター予定位置に結合セルがあるため上書きしません');
    area.setFontSize(10).setFontColor('#1f2937').setBackground('#ffffff').setVerticalAlignment('middle').setWrap(true);
    sh.getRange('A18:D18').merge().setBackground('#4472c4').setFontColor('#ffffff').setFontWeight('bold');
    sh.getRange('A24:D24').merge(); sh.getRange('A25:D25').merge();
    sh.setRowHeights(18, 8, 30);
  }
  area.setValues([
    [title, '', '', ''],
    ['最終試行', last.at ? Utilities.formatDate(new Date(last.at), 'Asia/Tokyo', 'M/d HH:mm') : '未実行', '状態', phases[phase] || phase],
    ['取得待ち', state ? state.queue.length : '未確認', '解析保留', pending],
    ['今回原本追加', Number(out.ingest.written || 0), '今回顧客登録', Number(out.expand.created01 || 0)],
    ['原本の要確認', review, '原本の未展開', remaining],
    ['今回本文取得', Number((last.metrics || {}).full || 0), '処理エラー', out.errors.length],
    [note, '', '', ''],
    [retry, '', '', '']
  ]);
}
