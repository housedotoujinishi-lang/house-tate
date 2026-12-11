/* mail_engine_option_c_production_diagnostics_r3.js (r3) — 読取専用診断のみ。
 * 含むのは inspectMailEngineOptionCPropertyCollisions_ ただ1関数だけ。
 * Phase1Aから完全除外：activate / rollback / preflight / postflight / setProperty / deleteProperty /
 *   数式書込(setFormula) / シート書込(setValue) / 新規createDraft公開経路 / メニュー追加 / トリガー追加。
 * 依存定数 MEGC7_FLAG / MAIL_PREVIEW_SNAPSHOT_KEY と関数 megV7BuildId_ は core_r3 に定義（本ファイルで再宣言しない＝グローバル衝突0）。
 * getProperty のみ使用（読取専用）。値そのものは返却・ログ出力しない。本フェーズ未実行。 */

function inspectMailEngineOptionCPropertyCollisions_() {
  var props = PropertiesService.getDocumentProperties();
  var F = MEGC7_FLAG;
  var specs = [
    { keyName: F.enabled, kind: "flag-bool" },
    { keyName: F.maintenance, kind: "flag-bool" },
    { keyName: F.buildId, kind: "build-id" },
    { keyName: F.formulaBackup, kind: "json" },
    { keyName: MAIL_PREVIEW_SNAPSHOT_KEY, kind: "json" }
  ];
  var out = [];
  for (var i = 0; i < specs.length; i++) {
    var s = specs[i], raw = null, exists = false, validState = false;
    try { raw = props.getProperty(s.keyName); } catch (e) { raw = null; }   // 読取のみ
    exists = (raw != null);
    if (!exists) { validState = true; }                                     // 未設定＝Phase1Bにとって正常
    else if (s.kind === "flag-bool") { validState = (raw === "true" || raw === "false"); }
    else if (s.kind === "build-id") { validState = (raw === megV7BuildId_()); }
    else { try { JSON.parse(raw); validState = true; } catch (e) { validState = false; } }
    out.push({ keyName: s.keyName, exists: exists, validState: validState, collision: exists, safeForPhase1B: (!exists) });
    raw = null;   // 生値は保持しない
  }
  return out;   // 値そのものは含めない（keyName/真偽のみ）
}
