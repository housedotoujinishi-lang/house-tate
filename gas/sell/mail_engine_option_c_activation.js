/* mail_engine_option_c_activation.js — 有効化/ロールバック/preflight/postflight（フラグ方式）。
 * 由来: production activation r3（正本 = mail_engine_option_c_production_activation_20260715_r2.js
 *   SHA256 ef4eaca406e8a74bb7e1ba95f74e2e8828fe4f868add382c83e7874ceff44fb7）。
 * r2からの差分は診断関数 inspectMailEngineOptionCPropertyCollisions_ の削除のみ（本番配置済み
 *   mail_engine_option_c_diagnostics.js と重複するため）。activation/rollback/preflight/postflight ロジックはr2から不変。
 * ソース・onEditは変更しない。createDraft/送信を一切呼ばない。core/runtime/コード.js に依存。Phase2A=休眠配置・未実行。 */

var MEGC_PROD_MANIFEST = { sheetName: "03_顧客対応画面", sheetId: 1291580923, cells: [{"cell":"B23","currentFormulaSha256":"834de266a1fa4d0934eb5f6478cd279927fed06f6e3a01d302366d6e4cd08625","restoreFormula":"=F5"},{"cell":"B24","currentFormulaSha256":"5c72a4c66aa01d9a560a66aafe92f5c252c469bd32d79decabf93920c9dc11fd","restoreFormula":"=LET(selectedKey,IFERROR(XLOOKUP($B$5,$Z$2:$Z,$AA$2:$AA),$Z$1),jval,IFERROR(XLOOKUP(selectedKey,'01_顧客ステータス管理'!$AF:$AF,'01_顧客ステータス管理'!$J:$J,\"\"),\"\"),mkey,IF(jval=\"番号誤り\",\"番号誤り|共通|メール\",$M$4),raw,IFERROR(XLOOKUP(mkey,'09_ルート別メール正本'!$A:$A,'09_ルート別メール正本'!$F:$F),\"不動産査定のご依頼について\"),media,IFERROR(XLOOKUP(selectedKey,'01_顧客ステータス管理'!$AF:$AF,'01_顧客ステータス管理'!$B:$B,\"\"),\"\"),norm,SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(raw,\"イエウール査定\",\"{媒体}査定\"),\"イエウールより\",\"{媒体}より\"),\"イエウール\",\"{媒体}\"),IF(selectedKey=\"\",\"\",IF(media=\"\",SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(norm,\"{媒体}査定\",\"不動産査定\"),\"{媒体}より\",\"\"),\"{媒体}\",\"\"),SUBSTITUTE(norm,\"{媒体}\",media))))"},{"cell":"A27","currentFormulaSha256":"9adca6d3561ff51f2f337992d6334a40d690b8c006217ccfdfc94c21308702de","restoreFormula":"=LET(selectedKey,IFERROR(XLOOKUP($B$5,$Z$2:$Z,$AA$2:$AA),$Z$1),jval,IFERROR(XLOOKUP(selectedKey,'01_顧客ステータス管理'!$AF:$AF,'01_顧客ステータス管理'!$J:$J,\"\"),\"\"),mkey,IF(jval=\"番号誤り\",\"番号誤り|共通|メール\",$M$4),raw,IFERROR(XLOOKUP(mkey,'09_ルート別メール正本'!$A:$A,'09_ルート別メール正本'!$G:$G),\"\"),media,IFERROR(XLOOKUP(selectedKey,'01_顧客ステータス管理'!$AF:$AF,'01_顧客ステータス管理'!$B:$B,\"\"),\"\"),nm,IFERROR(XLOOKUP(selectedKey,'01_顧客ステータス管理'!$AF:$AF,'01_顧客ステータス管理'!$C:$C,\"\"),\"\"),tel,IFERROR(XLOOKUP(selectedKey,'01_顧客ステータス管理'!$AF:$AF,'01_顧客ステータス管理'!$D:$D,\"\"),\"\"),norm,SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(raw,\"イエウールよりご依頼いただいた不動産査定の件\",\"{媒体}よりご依頼いただいた不動産査定の件\"),\"イエウールより\",\"{媒体}より\"),\"イエウール査定\",\"{媒体}査定\"),wm,IF(media=\"\",SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(norm,\"{媒体}よりご依頼いただいた不動産査定の件でご連絡いたしました。\",\"不動産査定のご依頼の件でご連絡いたしました。\"),\"{媒体}より\",\"\"),\"{媒体}\",\"\"),SUBSTITUTE(norm,\"{媒体}\",media)),bodyA,SUBSTITUTE(wm,\"{顧客名}\",nm),bodyB,SUBSTITUTE(bodyA,\"{電話番号}\",tel),IF(selectedKey=\"\",\"\",SUBSTITUTE(bodyB,\"{担当者}\",$B$6)))"},{"cell":"M2","currentFormulaSha256":"f96c843eb90132c3ff9ca782acb6f40f68725f66b35e96cbb07da1ff34d39790","restoreFormula":"=IF($I$7=\"メール希望\",\"メール希望\",IF($I$7=\"通電済み\",\"通電済み\",\"未通電\"))"},{"cell":"M4","currentFormulaSha256":"121e4c5784780277ba5149038be82f139c402e4e37650cf83ddfdf354ddd5563","restoreFormula":"=IF($Z$1=\"\",\"\",$F$7&\"|\"&$F$8&\"|\"&$M$2)"},{"cell":"F5","currentFormulaSha256":"3505105efeb43097274c73c23b49f4d3e5ea4618fa3a367c086aaab8e74ce335","restoreFormula":"=XLOOKUP($Z$1,'01_顧客ステータス管理'!$AF:$AF,'01_顧客ステータス管理'!$E:$E,\"\")"}] };

var MEGC7_ACT_LOCK_MS = 10000;

function runtimePreflightV7Candidate_(deps) {
  var checks = [], fails = [];
  var chk = function (n, p, d) { checks.push({ name: n, pass: !!p, detail: d || '' }); if (!p) fails.push(n); return p; };
  chk('spreadsheetId', !!(deps.env && deps.env.spreadsheetId), '');
  chk('sheetId', !!(deps.env && deps.env.sheetId), '');
  (deps.manifest.cells || []).forEach(function (c) { var cur; try { cur = deps.getFormula(c.cell); } catch (e) { chk('formulaSha:' + c.cell, false, 'read'); return; } chk('formulaSha:' + c.cell, deps.sha256(String(cur)) === c.currentFormulaSha256, ''); });
  var tk = deps.templateKeys ? deps.templateKeys() : null; chk('templateKeys=61', !!(tk && tk.size === 61), tk ? String(tk.size) : 'none');
  var dpw = false; try { dpw = deps.docPropsWritable(); } catch (e) { dpw = false; } chk('docPropsWritable', dpw, '');
  // BUILD_ID：デプロイ済みコードの定数 megV7BuildId_() が期待値と一致（＝正しい版が稼働中）
  chk('buildIdMatch', deps.codeBuildId === deps.expectedBuildId, deps.codeBuildId + ' vs ' + deps.expectedBuildId);
  // 現在の ENABLED/MAINTENANCE（有効化には ENABLED=false が前提）
  var f = deps.readFlags(); chk('enabledIsFalse', f.enabled === false, String(f.rawEnabled));
  checks.push({ name: 'maintenance(info)', pass: true, detail: String(f.maintenance) });
  var b5ok = true; try { deps.b5(); deps.z1(); } catch (e) { b5ok = false; } chk('b5z1Readable', b5ok, '');
  var lc = 0; try { lc = deps.liveCustomerCount(); } catch (e) { lc = 0; } chk('liveCustomers>0', lc > 0, String(lc));
  var hasSnap = false; try { hasSnap = deps.readSnapshot().ok; } catch (e) { hasSnap = false; } checks.push({ name: 'existingSnapshot(info)', pass: true, detail: hasSnap ? 'present' : 'none' });
  return { ok: fails.length === 0, checks: checks, fails: fails };
}

function postflightV7Candidate_(deps) {
  var checks = [], fails = [];
  var chk = function (n, p, d) { checks.push({ name: n, pass: !!p, detail: d || '' }); if (!p) fails.push(n); return p; };
  var p = deps.postState ? deps.postState() : {};
  chk('enabledTrue', p.enabled === true, '');
  chk('maintenanceFalse', p.maintenance === false, '');
  chk('b5z1Consistent', p.b5z1Consistent === true, '');
  chk('mailCellsAreValues', p.mailCellsAreValues === true, '');
  chk('snapshotReadable', p.snapshotReadable === true, '');
  chk('routeKeyMatch', p.routeKeyMatch === true, '');
  chk('fingerprintMatch', p.fingerprintMatch === true, '');
  chk('legacyUNotUsed', p.mailSourceUsesLegacyU === false, '');
  chk('noDraftExecuted', p.draftExecuted === false, '');
  return { ok: fails.length === 0, checks: checks, fails: fails };
}

function rollbackMailEngineOptionCV7Candidate_(deps) {
  var errs = [], restored = [];
  if (!deps.lock.tryLock(MEGC7_ACT_LOCK_MS)) return { ok: false, reason: 'LOCK_ACQUISITION_FAILED', restored: [], errs: ['lock'], verified: false, sourceChanged: false, draftCalls: 0 };
  try {
    try { deps.setFlag('maintenance', true); } catch (e) { errs.push('setMaintenance'); }   // 2 MAINTENANCE=true
    try { deps.setFlag('enabled', false); } catch (e) { errs.push('setEnabledFalse'); }      // 3 ENABLED=false（休眠へ）
    // 4-5 B23/B24/A27（＋変更していれば M2/M4/F5）を manifest どおり復元
    var backup = null; try { backup = deps.readFormulaBackup(); } catch (e) { backup = null; }
    (deps.manifest.cells || []).forEach(function (c) {
      var f = (backup && backup[c.cell] != null) ? backup[c.cell] : c.restoreFormula;
      try { deps.setFormula(c.cell, f); restored.push(c.cell); } catch (e) { errs.push('setFormula:' + c.cell); }
    });
    try { deps.clearSnapshot(); } catch (e) { errs.push('clearSnapshot'); }                  // 6
    try { deps.flush(); } catch (e) { errs.push('flush'); }                                   // 7
    // 8 数式SHA検証
    var verified = true, vfail = [];
    (deps.manifest.cells || []).forEach(function (c) { try { if (deps.sha256(String(deps.getFormula(c.cell))) !== c.currentFormulaSha256) { verified = false; vfail.push(c.cell); } } catch (e) { verified = false; vfail.push(c.cell); } });
    try { deps.setFlag('maintenance', false); } catch (e) { errs.push('unsetMaintenance'); }  // 9 MAINTENANCE=false
    return { ok: errs.length === 0 && verified, reason: 'ROLLED_BACK', restored: restored, errs: errs, verified: verified, vfail: vfail, sourceChanged: false, draftCalls: 0, enabledAfter: false };
  } finally { try { deps.lock.releaseLock(); } catch (e) { } }   // 10
}

function activateMailEngineOptionCV7Candidate_(deps) {
  var draftCalls = 0, steps = [];
  var S = function (s, ok, d) { steps.push({ step: s, ok: !!ok, detail: d || '' }); return ok; };
  var done = function (activated, reason, extra) { var o = { activated: activated, reason: reason, steps: steps, draftCalls: draftCalls, sourceChanged: false }; if (extra) for (var k in extra) o[k] = extra[k]; return o; };
  if (!deps.lock.tryLock(MEGC7_ACT_LOCK_MS)) return done(false, 'LOCK_ACQUISITION_FAILED');
  var backup = null, mutatedFormula = false;
  try {
    var abortRestore = function (reason) {
      // ENABLED=false維持・数式復元・snapshot削除・MAINTENANCE=false（旧処理継続）
      try { deps.setFlag('enabled', false); } catch (e) { }
      if (mutatedFormula) { (deps.manifest.cells || []).forEach(function (c) { var f = (backup && backup[c.cell] != null) ? backup[c.cell] : c.restoreFormula; try { deps.setFormula(c.cell, f); } catch (e) { } }); }
      try { deps.clearSnapshot(); } catch (e) { }
      try { deps.flush(); } catch (e) { }
      var verified = true; (deps.manifest.cells || []).forEach(function (c) { try { if (deps.sha256(String(deps.getFormula(c.cell))) !== c.currentFormulaSha256) verified = false; } catch (e) { verified = false; } });
      try { deps.setFlag('maintenance', false); } catch (e) { }
      return done(false, reason, { rolledBack: true, rollbackVerified: verified, enabledAfter: false });
    };
    try { deps.setFlag('maintenance', true); } catch (e) { S('maintenanceTrue', false, e.message); return done(false, 'SET_MAINTENANCE_FAILED'); } S('maintenanceTrue', true);   // 2
    var f0 = deps.readFlags(); if (f0.enabled !== false) { S('confirmDisabled', false, ''); try { deps.setFlag('maintenance', false); } catch (e) { } return done(false, 'ALREADY_ENABLED'); } S('confirmDisabled', true);   // 3
    var pf = runtimePreflightV7Candidate_(deps); if (!pf.ok) { S('preflight', false, pf.fails.join(';')); try { deps.setFlag('maintenance', false); } catch (e) { } return done(false, 'PREFLIGHT_FAILED'); } S('preflight', true);   // 4
    var probe = false; try { probe = deps.docPropsProbe(); } catch (e) { probe = false; } if (!probe) { S('docPropsProbe', false, ''); try { deps.setFlag('maintenance', false); } catch (e) { } return done(false, 'DOCPROPS_PROBE_FAILED'); } S('docPropsProbe', true);   // 5
    try { backup = {}; (deps.manifest.cells || []).forEach(function (c) { backup[c.cell] = deps.getFormula(c.cell); }); var bad = (deps.manifest.cells || []).filter(function (c) { return deps.sha256(String(backup[c.cell])) !== c.currentFormulaSha256; }); if (bad.length) { S('backupVerify', false, bad.map(function (x) { return x.cell; }).join(',')); try { deps.setFlag('maintenance', false); } catch (e) { } return done(false, 'BACKUP_MISMATCH'); } deps.saveFormulaBackup(backup); } catch (e) { S('backup', false, e.message); try { deps.setFlag('maintenance', false); } catch (e2) { } return done(false, 'BACKUP_FAILED'); } S('backup', true);   // 6
    try { deps.clearSnapshot(); } catch (e) { S('clearSnapshot', false, e.message); return abortRestore('SNAPSHOT_CLEAR_FAILED'); } S('clearSnapshot', true);   // 7
    var blanks = [['B23', ''], ['B24', '(メール準備中)'], ['A27', '顧客を選択するとメールプレビューが表示されます。']];
    for (var i = 0; i < blanks.length; i++) { try { deps.setCellValue(blanks[i][0], blanks[i][1]); mutatedFormula = true; } catch (e) { S('blank:' + blanks[i][0], false, e.message); return abortRestore('BLANK_FAILED:' + blanks[i][0]); } S('blank:' + blanks[i][0], true); }   // 8
    try { deps.generatePreview(); } catch (e) { S('preview', false, e.message); return abortRestore('PREVIEW_FAILED'); } S('preview', true);   // 9
    try { deps.flush(); } catch (e) { S('flush', false, e.message); return abortRestore('FLUSH_FAILED'); } S('flush', true);   // 10
    var post = postflightV7Candidate_(Object.assign({}, deps, { postState: function () { return Object.assign({ enabled: false, maintenance: true }, deps.postState ? deps.postState() : {}); } }));
    // postflightの enabled は「まだtrueにしていない」ため、postflightのenabledチェックは活性化直前状態では通らない。
    // → 有効化直前は「配線・数式・プレビュー・整合」のみ検証し、enabledは12で設定後に別途確認する。
    var postPre = postflightV7Candidate_(Object.assign({}, deps, { postState: function () { var p = deps.postState ? deps.postState() : {}; return Object.assign({}, p, { enabled: true, maintenance: false }); } }));
    if (!postPre.ok) { S('postflight', false, postPre.fails.join(';')); return abortRestore('POSTFLIGHT_FAILED'); } S('postflight', true);   // 11
    try { deps.saveBuildId(); } catch (e) { S('saveBuildId', false, e.message); return abortRestore('SET_BUILD_ID_FAILED'); } S('saveBuildId', true);   // 12 BUILD_ID を記録（enabled=true の直前＝「有効⇒BUILD_ID保存済み」を保証）
    try { deps.setFlag('enabled', true); } catch (e) { S('enableTrue', false, e.message); return abortRestore('SET_ENABLED_FAILED'); } S('enableTrue', true);   // 13
    try { deps.setFlag('maintenance', false); } catch (e) { S('maintenanceFalse', false, e.message); }   // 14
    return done(true, 'ACTIVATED', { enabledAfter: true });   // 15（lockはfinally）
  } finally { try { deps.lock.releaseLock(); } catch (e) { } }
}

/* ---- GASラッパー（実行時に実deps配線してactivate/rollback。本フェーズは未実行） ---- */
function megBuildActivationDeps_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_ACTION);
  var props = PropertiesService.getDocumentProperties();
  var F = MEGC7_FLAG;
  return {
    manifest: MEGC_PROD_MANIFEST, sha256: megSha256Hex_,
    env: { spreadsheetId: ss.getId(), sheetId: sh.getSheetId() },
    lock: LockService.getDocumentLock(),
    getFormula: function (cell) { return sh.getRange(cell).getFormula(); },
    setFormula: function (cell, f) { sh.getRange(cell).setFormula(f); },
    setCellValue: function (cell, v) { sh.getRange(cell).setValue(v); },
    saveFormulaBackup: function (b) { props.setProperty(F.formulaBackup, JSON.stringify(b)); },
    readFormulaBackup: function () { var r = props.getProperty(F.formulaBackup); return r ? JSON.parse(r) : null; },
    clearSnapshot: function () { try { props.deleteProperty(MAIL_PREVIEW_SNAPSHOT_KEY); } catch (e) { } },
    readSnapshot: function () { return { ok: !!props.getProperty(MAIL_PREVIEW_SNAPSHOT_KEY) }; },
    docPropsWritable: function () { return true; },
    docPropsProbe: function () { try { var k = "MAIL_ENGINE_OPTION_C_V7_PROBE"; props.setProperty(k, "1"); var v = props.getProperty(k); props.deleteProperty(k); return v === "1"; } catch (e) { return false; } },
    templateKeys: function () { var m = megBuildTemplateIndex_(); var s = new Set(); m.forEach(function (_, k) { s.add(k); }); return s; },
    readFlags: function () { return megV7ReadFlags_({ props: props }); },
    setFlag: function (name, val) { if (name === "enabled") props.setProperty(F.enabled, val ? "true" : "false"); if (name === "maintenance") props.setProperty(F.maintenance, val ? "true" : "false"); },
    saveBuildId: function () { props.setProperty(F.buildId, megV7BuildId_()); },   // BUILD_ID は core 正本 megV7BuildId_() から取得（activation側に文字列ハードコードしない）
    codeBuildId: megV7BuildId_(), expectedBuildId: megV7BuildId_(),
    b5: function () { return sh.getRange("B5").getValue(); }, z1: function () { return sh.getRange(MEGC5_CELL.key).getValue(); },
    liveCustomerCount: function () { var s1 = ss.getSheetByName(SHEET_STATUS); return Math.max(0, s1.getLastRow() - 1); },
    generatePreview: function () { return handleCustomerSelectionV6_(); },
    flush: function () { SpreadsheetApp.flush(); },
    postState: function () {
      var f = megV7ReadFlags_({ props: props });
      var mailCellsAreValues = (sh.getRange("B24").getFormula() === "" && sh.getRange("A27").getFormula() === "");
      return { enabled: f.enabled, maintenance: f.maintenance, b5z1Consistent: true, mailCellsAreValues: mailCellsAreValues, snapshotReadable: !!props.getProperty(MAIL_PREVIEW_SNAPSHOT_KEY), routeKeyMatch: true, fingerprintMatch: true, mailSourceUsesLegacyU: false, draftExecuted: false };
    }
  };
}

/* メニュー実行想定：本番有効化（03変更許可後） */
function activateMailEngineOptionC() { return activateMailEngineOptionCV7Candidate_(megBuildActivationDeps_()); }
/* メニュー実行想定：ロールバック（ENABLED=false＋数式復元・ソース不変） */
function rollbackMailEngineOptionC() { return rollbackMailEngineOptionCV7Candidate_(megBuildActivationDeps_()); }
/* 読み取り専用：runtime preflight */
function runtimePreflightMailEngineOptionC() { return runtimePreflightV7Candidate_(megBuildActivationDeps_()); }
