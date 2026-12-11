/* ============================================================
 * hangup_dropdown_20260712.js — 通電状況(01!J)プルダウンに「着信拒否」だけ追加
 *
 * 【背景】setupCallStatusCandidate_20260711 は候補を標準リスト(CALL_STATUS_STANDARD)
 *   ∪ 実データ値 で作り直すため、現行プルダウンにある「折返し待ち」(標準候補にも
 *   実データ値にも無い)が候補から消え、順序もリセットされてしまう。
 *
 * 【この関数】現行の J2 データ入力規則(候補リスト)を読み、
 *   ▸ 順序をそのまま維持
 *   ▸ 末尾に「着信拒否」だけを追加(既にあれば中止)
 *   ▸ リスト外入力許可(allowInvalid)は現状維持
 *   ▸ J列のセル値は一切変更しない(非破壊)
 *   を J2:J1000 に再設定する。バックアップ + 不変検証 + 結果ログ付き。
 *
 * 依存: SHEET_STATUS / COL.callStatus / HANGUP_STATUS_VALUE(='着信拒否')
 * ========================================================== */
function addHangupToCallStatusDropdown_20260712(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  if (!sh1) throw new Error('[中止] 01が見つかりません(無変更)');
  if (sh1.getMaxRows() < 1000) throw new Error('[中止] 01が' + sh1.getMaxRows() + '行のためJ2:J1000に適用できません(無変更)');

  var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var bkName  = '99_01通電状況プルダウン_着信拒否追加前バックアップ_' + stamp;
  var resName = '99_通電状況プルダウン_着信拒否追加結果_' + stamp;
  [bkName, resName].forEach(function(n){ if (ss.getSheetByName(n)) throw new Error('[中止] 同名シートあり(無変更): ' + n); });

  // ---- 1) 現行 J2 の入力規則から候補・設定を読む(順序保持) ----
  var dvOld = sh1.getRange('J2').getDataValidation();
  if (!dvOld || String(dvOld.getCriteriaType()) !== 'VALUE_IN_LIST') {
    throw new Error('[中止] J2が候補リスト型プルダウンでない(無変更)。現状の入力規則を要確認');
  }
  var oldCand = dvOld.getCriteriaValues()[0].slice();  // 現行候補(順序そのまま)
  var allowInvalid = dvOld.getAllowInvalid();           // リスト外許可の現状維持
  if (oldCand.indexOf(HANGUP_STATUS_VALUE) >= 0) {
    throw new Error('[中止] 既に「' + HANGUP_STATUS_VALUE + '」が候補にあります(無変更)');
  }
  var newCand = oldCand.concat([HANGUP_STATUS_VALUE]);  // 末尾に着信拒否だけ追加

  // ---- 2) 不変検証用スナップショット(J列の実値) ----
  var last1 = sh1.getLastRow();
  var nRows = Math.max(last1 - 1, 1);
  var jBefore = sh1.getRange(2, COL.callStatus, nRows, 1).getValues().map(function(r){ return String(r[0]); });

  // ---- 3) バックアップ→入力規則を再設定(候補=旧+着信拒否 / allowInvalidは現状維持) ----
  sh1.copyTo(ss).setName(bkName);
  var rule = SpreadsheetApp.newDataValidation().requireValueInList(newCand, true).setAllowInvalid(allowInvalid).build();
  sh1.getRange('J2:J1000').setDataValidation(rule);
  SpreadsheetApp.flush();

  // ---- 4) 検証 ----
  var errs = [];
  var jAfter = sh1.getRange(2, COL.callStatus, nRows, 1).getValues().map(function(r){ return String(r[0]); });
  for (var i = 0; i < jBefore.length; i++){ if (jBefore[i] !== jAfter[i]){ errs.push('J' + (i + 2) + '値が変化(' + jBefore[i] + '→' + jAfter[i] + ')'); break; } }
  var dvNew = sh1.getRange('J2').getDataValidation();
  var got = (dvNew && String(dvNew.getCriteriaType()) === 'VALUE_IN_LIST') ? dvNew.getCriteriaValues()[0] : [];
  if (JSON.stringify(got) !== JSON.stringify(newCand)) errs.push('候補が想定外(順序含む): ' + JSON.stringify(got));
  if (dvNew && dvNew.getAllowInvalid() !== allowInvalid) errs.push('リスト外許可が変化(' + allowInvalid + '→' + dvNew.getAllowInvalid() + ')');

  // ---- 5) 結果ログ ----
  var out = ss.insertSheet(resName);
  var p = 1;
  var w = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); out.getRange(p, 1, nn.length, wd).setValues(nn); p += nn.length; };
  w([['通電状況(J)プルダウン「着信拒否」追加結果', '生成: ' + stamp, '判定', errs.length ? 'NG' : 'OK']]);
  w([['適用範囲', '01!J2:J1000(入力規則のみ・リスト外許可=' + allowInvalid + ')']]);
  w([['既存候補(順序維持・削除なし)', oldCand.join(' / ')]]);
  w([['実行後候補', newCand.join(' / ')]]);
  w([['変更内容', '末尾に「' + HANGUP_STATUS_VALUE + '」を1つ追加のみ(削除・並び替えなし)']]);
  w([['既存値不変', errs.filter(function(e2){ return /値が変化/.test(e2); }).length ? '⚠変化あり' : 'OK(J列の実値' + nRows + '行は一切変更なし)']]);
  w([['バックアップ', bkName]]);
  w([['ロールバック', '01!J2:J1000の入力規則を旧候補[' + oldCand.join('/') + ']に戻す(setDataValidationで再設定)。' + bkName + 'からも復元可']]);
  out.getRange(1, 1, 1, 4).setFontWeight('bold');
  try { out.setColumnWidth(2, 560); } catch (e5) {}

  if (errs.length) throw new Error('[停止] 適用後検証NG: ' + errs.join(' / ') + '。バックアップ=' + bkName);
  ss.toast('通電状況プルダウンに「着信拒否」を末尾追加(折返し待ち等は維持)。ログ=' + resName, '① 通電状況候補', 8);
  return { errs: errs, sheet: resName, backup: bkName, oldCand: oldCand, newCand: newCand };
}
