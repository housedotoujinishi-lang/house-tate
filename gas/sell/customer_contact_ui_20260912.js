/**
 * Explicit contact preferences shared by the CRM sheet and printable card.
 * Pure text processing only: no spreadsheet writes, mail reads or shared state.
 */
function crmPreferenceText_20260912_(value) {
  if (Array.isArray(value)) value = value.length ? value[0] : '';
  if (Array.isArray(value)) value = value.length ? value[0] : '';
  return value == null ? '' : String(value).trim();
}

function crmPreferenceLabel_20260912_(value) {
  var label = crmPreferenceText_20260912_(value).replace(/[\s　]/g, '');
  if (/^(希望曜日|連絡希望曜日|希望連絡曜日|連絡可能曜日)$/.test(label)) return 'days';
  if (/^(希望時間帯|連絡希望時間帯|希望連絡時間帯|連絡が取れやすい時間帯|希望連絡時間|連絡希望時間|連絡可能時間帯)$/.test(label)) return 'time';
  return '';
}

function crmPreferenceUnknown_20260912_(value) {
  return /^(?:未確認|不明|未登録|未入力|なし|無し|未設定|[―—\-])$/.test(value);
}

function crmPreferenceDay_20260912_(value) {
  var raw = crmPreferenceText_20260912_(value);
  if (!raw || crmPreferenceUnknown_20260912_(raw)) return '';
  var unit = '(?:全曜日|曜日指定なし|曜日不問|平日|土日祝日?|土日|週末|祝日|休日|毎日|[月火水木金土日](?:曜日|曜)?|祝)';
  var join = '[\\s　・、,，／/～〜~\\-－–—と]*';
  var re = new RegExp('^' + unit + '(?:' + join + unit + ')*(?:以外|のみ)?$');
  return re.test(raw) ? raw : '';
}

function crmPreferenceTime_20260912_(value) {
  var raw = crmPreferenceText_20260912_(value);
  if (!raw || raw.length > 512 || crmPreferenceUnknown_20260912_(raw)) return '';
  var slots = raw.split(/[、,，/／]/);
  if (slots.length > 1) {
    return slots.every(function(slot) { return !!crmPreferenceTime_20260912_(slot); }) ? raw : '';
  }
  var normalized = raw.replace(/[０-９]/g, function(c) {
    return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
  }).replace(/：/g, ':').replace(/[\s　]/g, '');
  if (/^(?:午前中?|午後|夕方|夜間?|早朝|終日|いつでも|時間指定なし|時間帯指定なし|指定なし)$/.test(normalized)) return raw;
  var hour = '(?:午前|午後)?(?:\\d{1,2}:\\d{2}|\\d{1,2}時(?:\\d{1,2}分|半)?)';
  var range = '(?:[～〜~\\-－–—]|から)';
  var re = new RegExp('^(?:' + hour + '(?:' + range + hour + ')?|(?:午前|午後)?\\d{1,2}' + range + hour + ')(?:以降|以後|以前|まで|から|頃|ごろ|前後)?$');
  if (!re.test(normalized)) return '';
  var valid = true;
  normalized.replace(/(午前|午後)?(\d{1,2})(?::(\d{2})|時(?:(\d{1,2})分|半)?)/g, function(all, ampm, h, minute1, minute2) {
    var n = Number(h), m = Number(minute1 || minute2 || 0);
    if (n > 24 || m > 59 || (n === 24 && (m !== 0 || /半/.test(all))) || (ampm && n > 12)) valid = false;
    return all;
  });
  // The abbreviated first endpoint in "8～12時" still needs hour validation.
  var abbreviated = normalized.match(/^(?:午前|午後)?(\d{1,2})(?=[～〜~\-－–—]|から)/);
  if (abbreviated && Number(abbreviated[1]) > 24) valid = false;
  return valid ? raw : '';
}

function crmPreferenceSplit_20260912_(value, kind) {
  var raw = crmPreferenceText_20260912_(value);
  var result = { days: '', time: '' };
  if (!raw || raw.length > 512 || crmPreferenceUnknown_20260912_(raw)) return result;
  if (kind === 'days') {
    result.days = crmPreferenceDay_20260912_(raw);
    return result;
  }
  result.days = crmPreferenceDay_20260912_(raw);
  if (result.days) return result;
  result.time = crmPreferenceTime_20260912_(raw);
  if (result.time) return result;
  // Split only complete, validated day/time expressions. No arbitrary prose.
  for (var i = 1; i < raw.length; i++) {
    var day = crmPreferenceDay_20260912_(raw.slice(0, i).replace(/[\s　・、,，]+$/, ''));
    var time = crmPreferenceTime_20260912_(raw.slice(i).replace(/^[\s　・、,，]+/, ''));
    if (day && time) return { days: day, time: time };
  }
  return result;
}

function crmPreferenceCondition_20260912_(text, labelPattern) {
  var raw = crmPreferenceText_20260912_(text);
  var matches = [], re = new RegExp('(?:^|[^ぁ-んァ-ヶ一-龥A-Za-z0-9_])(?:' + labelPattern + ')\\s*[:：=＝]\\s*', 'g'), match;
  while ((match = re.exec(raw))) {
    var value = raw.slice(re.lastIndex).split(/[\r\n|｜;；]|[/／]\s*(?:■|【|[^0-9０-９\s:=：＝/／][^\s:=：＝/／]{0,29}\s*[:：=＝])|■|【/)[0].trim();
    if (value) matches.push(value);
  }
  if (!matches.length) return null;
  // Ambiguous duplicate conditions fail closed instead of choosing a stale value.
  var unique = matches.filter(function(value, index) { return matches.indexOf(value) === index; });
  return unique.length === 1 ? crmPreferenceSplit_20260912_(unique[0]) : { days: '', time: '' };
}

function crmPreferenceMemo_20260912_(importMemo) {
  var text = crmPreferenceText_20260912_(importMemo);
  var fields = text.split(/[\r\n|｜;；]+|[/／](?=\s*(?:【)?[^0-9０-９\s/／\r\n:=：＝][^/／\r\n:=：＝]{0,49}[】]?\s*[:：=＝])/);
  var values = { days: [], time: [] }, found = false;
  fields.forEach(function(field) {
    var match = field.trim().match(/^(?:【)?([^:：=＝】]+)(?:】)?\s*[:：=＝]\s*(.*)$/);
    if (!match) return;
    var kind = crmPreferenceLabel_20260912_(match[1]);
    if (!kind || !match[2].trim()) return;
    found = true;
    var condition = crmPreferenceSplit_20260912_(match[2], kind);
    ['days', 'time'].forEach(function(key) {
      if (condition[key] && values[key].indexOf(condition[key]) < 0) values[key].push(condition[key]);
    });
  });
  if (!found) return null;
  return { days: values.days.length === 1 ? values.days[0] : '', time: values.time.length === 1 ? values.time[0] : '' };
}

function crmContactPreferences_20260912_(caution, remarks, importMemo) {
  var cautionValue = crmPreferenceCondition_20260912_(caution, '電話可|連絡');
  if (cautionValue) return { days: cautionValue.days, time: cautionValue.time, source: '注意点' };
  var memoValue = crmPreferenceMemo_20260912_(importMemo);
  if (memoValue) return { days: memoValue.days, time: memoValue.time, source: '取込メモ' };
  var remarksValue = crmPreferenceCondition_20260912_(remarks, 'イエウール希望時間');
  if (remarksValue) return { days: remarksValue.days, time: remarksValue.time, source: '備考' };
  return { days: '', time: '', source: '' };
}

/**
 * Shows explicit preferred contact days and time in two vertical cells.
 * @param {string} caution The customer's 注意点.
 * @param {string} remarks The customer's 備考.
 * @param {string} importMemo The customer's 取込メモ.
 * @return {string[][]} Preferred days, then preferred time.
 * @customfunction
 */
function CRM_CONTACT_PREFERENCES(caution, remarks, importMemo) {
  var value = crmContactPreferences_20260912_(caution, remarks, importMemo);
  return [[value.days], [value.time]];
}

function crmContactPreferencePairs_20260912_(pairs) {
  var input = Array.isArray(pairs) ? pairs : [];
  var caution = [], remarks = [], memo = [], master = { days: [], time: [] };
  var rawMemoPairs = input.filter(function(pair) {
    return pair && pair.from === 'preference-raw' && crmPreferenceText_20260912_(pair.label) === '取込メモ';
  });
  var hasRawMemo = rawMemoPairs.length > 0;
  if (hasRawMemo) memo = rawMemoPairs.map(function(pair) { return crmPreferenceText_20260912_(pair.value); });
  input.forEach(function(pair) {
    if (!pair) return;
    var label = crmPreferenceText_20260912_(pair.label);
    var value = crmPreferenceText_20260912_(pair.value);
    var kind = crmPreferenceLabel_20260912_(label);
    if (label === '注意点' && value) caution.push(value);
    if (label === '備考' && value) remarks.push(value);
    if (!hasRawMemo && label === '取込メモ' && value) memo.push(value);
    if (!kind || !value) return;
    if (pair.from === '01' && /^(希望曜日|希望時間帯)$/.test(label)) {
      if (master[kind].indexOf(value) < 0) master[kind].push(value);
    } else if (!hasRawMemo && (pair.from === 'memo' || pair.from === 'preference' || !pair.from)) {
      memo.push(label + '=' + value);
    }
  });
  var preference = crmContactPreferences_20260912_(caution.join('\n'), remarks.join('\n'), memo.join('\n'));
  ['days', 'time'].forEach(function(kind) {
    if (!master[kind].length) return;
    var raw = master[kind].length === 1 ? master[kind][0] : '';
    preference[kind] = kind === 'days' ? crmPreferenceDay_20260912_(raw) : crmPreferenceTime_20260912_(raw);
  });
  var result = input.filter(function(pair) {
    if (!pair) return true;
    if (pair.from === 'preference-raw' && crmPreferenceText_20260912_(pair.label) === '取込メモ') return false;
    return !crmPreferenceLabel_20260912_(pair.label);
  }).map(function(pair) {
    if (!pair || typeof pair !== 'object') return pair;
    var copy = {};
    Object.keys(pair).forEach(function(key) { copy[key] = pair[key]; });
    return copy;
  });
  if (preference.days) result.push({ label: '希望曜日', value: preference.days, from: 'preference' });
  if (preference.time) result.push({ label: '希望時間帯', value: preference.time, from: 'preference' });
  return result;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    crmContactPreferences_20260912_: crmContactPreferences_20260912_,
    CRM_CONTACT_PREFERENCES: CRM_CONTACT_PREFERENCES,
    crmContactPreferencePairs_20260912_: crmContactPreferencePairs_20260912_
  };
}


/**
 * Clear only the temporary wrong-number checkbox after its own saved action.
 * Never saves an action, alters a customer's contact restrictions, or retries.
 */
var WRONG_NUMBER_EDIT_TOKEN_20260912_ = 'CRM_WRONG_NUMBER_EDIT_TOKEN_20260912';
var WRONG_NUMBER_CAPTURE_CELLS_20260912_ = ['B5', 'Z1', 'B7', 'B8', 'B6'];

function wrongNumberCellValue_20260912_(value) {
  // Preserve scalar types (including false and zero); support a date input too.
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return JSON.stringify(['date', value.getTime()]);
  }
  return JSON.stringify([typeof value, value]);
}

function captureWrongNumber_20260912_(sheet, customerKey) {
  if (!sheet || typeof customerKey !== 'string' || !customerKey) {
    return { valid: false, reason: 'missing-customer' };
  }
  if (sheet.getRange('B10').getValue() !== true) {
    return { valid: false, reason: 'not-checked' };
  }
  var props, token;
  try {
    props = PropertiesService.getDocumentProperties();
    token = props.getProperty(WRONG_NUMBER_EDIT_TOKEN_20260912_);
  } catch (_) {
    return { valid: false, reason: 'token-unavailable' };
  }
  var values = {};
  WRONG_NUMBER_CAPTURE_CELLS_20260912_.forEach(function(address) {
    values[address] = wrongNumberCellValue_20260912_(sheet.getRange(address).getValue());
  });
  if (values.Z1 !== wrongNumberCellValue_20260912_(customerKey)) {
    return { valid: false, reason: 'customer-mismatch' };
  }
  try {
    if (props.getProperty(WRONG_NUMBER_EDIT_TOKEN_20260912_) !== token) {
      return { valid: false, reason: 'input-changed' };
    }
  } catch (_) {
    return { valid: false, reason: 'token-unavailable' };
  }
  if (sheet.getRange('B10').getValue() !== true) {
    return { valid: false, reason: 'input-changed' };
  }
  return { valid: true, customerKey: customerKey, values: values, editToken: token };
}

function clearWrongNumberAfterSave_20260912_(sheet, snapshot, result, actionName) {
  var skip = function(reason) { return { ok: true, cleared: false, reason: reason }; };
  if (!snapshot || snapshot.valid !== true) return skip('no-valid-snapshot');
  if (!result || result.ok !== true || result.customerKey !== snapshot.customerKey) {
    return skip('save-not-confirmed');
  }
  if (actionName !== '電話番号誤り') return skip('different-action');
  if (!snapshot.values || !snapshot.customerKey ||
      snapshot.values.Z1 !== wrongNumberCellValue_20260912_(snapshot.customerKey)) {
    return skip('invalid-snapshot');
  }

  // Property/read/write/flush errors deliberately propagate. The caller reports
  // a post-save warning; it must never repeat the already completed action.
  var props = PropertiesService.getDocumentProperties();
  if (props.getProperty(WRONG_NUMBER_EDIT_TOKEN_20260912_) !== snapshot.editToken) {
    return skip('input-changed');
  }
  if (sheet.getRange('B10').getValue() !== true) return skip('not-checked');
  var same = WRONG_NUMBER_CAPTURE_CELLS_20260912_.every(function(address) {
    return snapshot.values[address] === wrongNumberCellValue_20260912_(sheet.getRange(address).getValue());
  });
  if (!same) return skip('selection-or-input-changed');
  if (props.getProperty(WRONG_NUMBER_EDIT_TOKEN_20260912_) !== snapshot.editToken) {
    return skip('input-changed');
  }
  sheet.getRange('B10').setValue(false);
  SpreadsheetApp.flush();
  return { ok: true, cleared: true };
}

function touchWrongNumberEdit_20260912_(event) {
  var range = event && event.range;
  if (!range) return { touched: false };
  var sheet = range.getSheet();
  var actionSheetName = typeof SHEET_ACTION === 'string' ? SHEET_ACTION : '03_顧客対応画面';
  if (sheet.getName() !== actionSheetName) return { touched: false };
  var row = range.getRow(), column = range.getColumn();
  var lastRow = row + range.getNumRows() - 1;
  var lastColumn = column + range.getNumColumns() - 1;
  if (!(row <= 10 && lastRow >= 10 && column <= 2 && lastColumn >= 2)) {
    return { touched: false };
  }
  PropertiesService.getDocumentProperties().setProperty(
    WRONG_NUMBER_EDIT_TOKEN_20260912_, Utilities.getUuid()
  );
  return { touched: true };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    captureWrongNumber_20260912_: captureWrongNumber_20260912_,
    clearWrongNumberAfterSave_20260912_: clearWrongNumberAfterSave_20260912_,
    touchWrongNumberEdit_20260912_: touchWrongNumberEdit_20260912_
  };
}
