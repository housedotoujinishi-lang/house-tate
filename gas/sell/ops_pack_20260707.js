/* ============================================================
 * ops_pack_20260707.js — 運用改善パック（2026-07-07 新設・読み取り+新規ビューのみ）
 *
 * ①02_本日処理進捗: 営業指示×06ログ(今日分)突合で処理率を見える化
 * ②02_SMSメール処理リスト: SMS/メール分類の処理用ビュー(送信・下書きは一切しない)
 * ③02_初回架電キャンペーン運用ビュー: 電話優先/SMSメール優先の振り分け表示
 * ④99_更新日時鮮度チェック_日時: 主要シートの鮮度診断
 * ⑤99_03停止系顧客警告設計_日時: 設計案+対象検出(03には書かない)
 * ⑥99_運用改善パック結果_日時: 検証つき結果ログ
 *
 * 【既存本番シートの値・式は一切変更しない】書込は上記の自作/新規シートのみ。
 * 突合キー=完全キー(営業指示17列目 ⇔ 06ログの顧客選択名列)。
 * ========================================================== */

function runOpsPack_20260707(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var todayS = Utilities.formatDate(today, 'Asia/Tokyo', 'yyyy/MM/dd');
  var stamp = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyyMMdd_HHmm');
  var logName = '99_運用改善パック結果_' + stamp;
  if (ss.getSheetByName(logName)) throw new Error('[中止] 同名ログが既に存在: ' + logName);
  var nz = function(v){ return String(v == null ? '' : v).trim(); };
  var reset = function(name){ var sh = ss.getSheetByName(name); if (!sh) sh = ss.insertSheet(name); else sh.clear(); return sh; };

  // ---- 共通読取 ----
  var shE = ss.getSheetByName('02_今日の営業指示');
  if (!shE || shE.getLastRow() < 4) throw new Error('[中止] 02_今日の営業指示が空です');
  var eRows = shE.getRange(4, 1, shE.getLastRow() - 3, 17).getDisplayValues()
    .map(function(r){ return { pri: nz(r[0]), cls: nz(r[1]), name: nz(r[2]), phone: nz(r[3]), todo: nz(r[4]), means: nz(r[5]), N: nz(r[6]), tsuden: nz(r[7]), P: nz(r[8]), staff: nz(r[9]), note: nz(r[10]), addr: nz(r[11]), media: nz(r[12]), lastO: nz(r[13]), idle: nz(r[14]), log6: nz(r[15]), key: nz(r[16]) }; })
    .filter(function(x){ return x.key; });
  var eCountRefTxt = nz(shE.getRange('C1').getDisplayValue());
  var eFormulaBefore = shE.getRange('A4').getFormula();

  // 06の今日分をキー別に集約
  var sh6 = ss.getSheetByName(SHEET_LOG);
  var doneMap = {};   // key -> { acts: [], staff }
  if (sh6 && sh6.getLastRow() >= 2){
    sh6.getRange(2, 1, sh6.getLastRow() - 1, 15).getDisplayValues().forEach(function(r){
      if (nz(r[0]).indexOf(todayS) !== 0) return;
      var k = nz(r[14]);
      if (!k) return;
      var memo = nz(r[8]);
      var pf = (memo.indexOf('実施:') === 0) ? memo.split(' / ')[0] : '';
      var e = (doneMap[k] = doneMap[k] || { acts: [], staff: nz(r[1]) });
      e.acts.push(nz(r[5]) + (pf ? '(' + pf + ')' : ''));
    });
  }

  // 01からメール/停止系情報
  var sh1 = ss.getSheetByName(SHEET_STATUS);
  var mailByKey = {}, keyByRow = {}, stop01 = { total: 0, inZ: 0 };
  var STOPN = ['連絡不要', '対応終了', '売却済み', '媒介取得済み', 'キャンセル', '追客停止'];
  var rows01Before = sh1.getLastRow();
  var d1 = sh1.getRange(2, 1, rows01Before - 1, Math.max(sh1.getLastColumn(), 32)).getDisplayValues();
  d1.forEach(function(r, i){
    var k = nz(r[COL.customerKey - 1]);
    if (!k) return;
    mailByKey[k] = { mail: nz(r[COL.email - 1]), dir: nz(r[COL.mailDirection - 1]) };
    keyByRow[i + 2] = k;
    if (STOPN.indexOf(nz(r[COL.currentStatus - 1])) >= 0 || nz(r[COL.actionState - 1]) === '対象外' || nz(r[COL.actionState - 1]) === '完了') stop01.total++;
  });
  var sh3 = ss.getSheetByName(SHEET_ACTION);
  var zNames = sh3 ? sh3.getRange('Z2:Z135').getDisplayValues().map(function(r){ return nz(r[0]); }).filter(function(v){ return v; }) : [];
  var b5Before = sh3 ? sh3.getRange('B5').getDisplayValue() : '';

  // ---- ①02_本日処理進捗 ----
  var done = eRows.filter(function(x){ return doneMap[x.key]; });
  var undone = eRows.filter(function(x){ return !doneMap[x.key]; });
  var rate = eRows.length ? Math.round(done.length * 1000 / eRows.length) / 10 : 0;
  var byCls = {}, byStaff = {};
  eRows.forEach(function(x){
    var c = (byCls[x.cls] = byCls[x.cls] || { t: 0, d: 0 }); c.t++; if (doneMap[x.key]) c.d++;
    var s = (byStaff[x.staff || '(未設定)'] = byStaff[x.staff || '(未設定)'] || { t: 0, d: 0 }); s.t++; if (doneMap[x.key]) s.d++;
  });
  var shP = reset('02_本日処理進捗');
  var pr = 1;
  var wP = function(a){ var wd = Math.max.apply(null, a.map(function(x){ return x.length; })); var nn = a.map(function(x){ var c = x.slice(); while (c.length < wd) c.push(''); return c; }); shP.getRange(pr, 1, nn.length, wd).setValues(nn); pr += nn.length; };
  wP([['本日処理進捗(営業指示×06ログ突合)', '更新: ' + stamp, '対象' + eRows.length + '件', '処理済' + done.length + '件', '未処理' + undone.length + '件', '処理率' + rate + '%']]);
  wP([['']]);
  wP([['― 区分別 ―', '対象', '処理済', '未処理', '処理率']]);
  Object.keys(byCls).forEach(function(k){ var c = byCls[k]; wP([[k, c.t, c.d, c.t - c.d, (c.t ? Math.round(c.d * 1000 / c.t) / 10 : 0) + '%']]); });
  wP([['']]);
  wP([['― 担当者別 ―', '対象', '処理済', '未処理', '処理率']]);
  Object.keys(byStaff).forEach(function(k){ var c = byStaff[k]; wP([[k, c.t, c.d, c.t - c.d, (c.t ? Math.round(c.d * 1000 / c.t) / 10 : 0) + '%']]); });
  wP([['']]);
  wP([['― 処理済(本日実施内容) ―']]);
  wP([['顧客名', '実施内容(06ログ)', '担当者']]);
  if (done.length) done.forEach(function(x){ wP([[x.name, doneMap[x.key].acts.join('・'), doneMap[x.key].staff]]); }); else wP([['(まだなし)']]);
  wP([['']]);
  var undoneHeaderRow = pr;
  wP([['― 未処理一覧 ―']]);
  wP([['優先', '指示区分', '顧客名', '電話', '今日やること', '推奨手段', '担当者', '次回対応日', '放置日数', '03で選ぶ顧客キー']]);
  if (undone.length){
    var uRows = undone.map(function(x){ return [x.pri, x.cls, x.name, x.phone, x.todo, x.means, x.staff, x.P, x.idle, x.key]; });
    shP.getRange(pr, 4, uRows.length, 1).setNumberFormat('@');
    shP.getRange(pr, 1, uRows.length, 10).setValues(uRows);
    pr += uRows.length;
  } else wP([['(全件処理済み)']]);
  try { shP.setFrozenRows(1); shP.setColumnWidth(4, 130); shP.setColumnWidth(5, 240); } catch (e) {}

  // ---- ②02_SMSメール処理リスト ----
  var mailRows = eRows.filter(function(x){ return x.cls === 'SMS/メール'; });
  var shM = reset('02_SMSメール処理リスト');
  shM.getRange(1, 1, 1, 3).setValues([['SMS/メール処理リスト(処理用ビュー・送信/下書きはしない)', '更新: ' + stamp, '対象' + mailRows.length + '件']]).setFontWeight('bold');
  shM.getRange(2, 1, 1, 15).setValues([['優先', '顧客名', '電話', 'メール', '住所', '担当者', 'Q次回予定', '推奨手段', '推奨文面種別', '件名候補', '本文冒頭', '03で選ぶ顧客キー', '03メール導線', '本日処理済', '手動判断理由']]).setFontWeight('bold');
  if (mailRows.length){
    var mOut = mailRows.map(function(x){
      var mi = mailByKey[x.key] || { mail: '', dir: '' };
      var hasMail = mi.mail !== '';
      return [x.pri, x.name, x.phone, mi.mail, x.addr, x.staff, x.todo, x.means, mi.dir || '(未設定)',
        hasMail ? '03で顧客選択→B24に自動生成' : '(メール無し→SMSのみ)', hasMail ? '03で顧客選択→A27に自動生成' : '-',
        x.key, hasMail ? 'あり' : '⚠メール無し', doneMap[x.key] ? '済(' + doneMap[x.key].acts.join('・') + ')' : '未',
        (!hasMail && !x.phone) ? '連絡手段なし→要確認' : ''];
    });
    shM.getRange(3, 3, mOut.length, 1).setNumberFormat('@');
    shM.getRange(3, 1, mOut.length, 15).setValues(mOut);
  }
  try { shM.setFrozenRows(2); shM.setColumnWidth(3, 130); shM.setColumnWidth(4, 200); shM.setColumnWidth(7, 220); } catch (e) {}

  // ---- ③02_初回架電キャンペーン運用ビュー ----
  var shB = ss.getSheetByName('02_初回架電キャンペーン');
  var bRows = (shB && shB.getLastRow() >= 3) ? shB.getRange(3, 1, shB.getLastRow() - 2, 21).getDisplayValues().filter(function(r){ return nz(r[2]); }) : [];
  var eByKey = {}; eRows.forEach(function(x){ eByKey[x.key] = x; });
  var shC = reset('02_初回架電キャンペーン運用ビュー');
  shC.getRange(1, 1, 1, 3).setValues([['初回架電キャンペーン運用ビュー(元シートは不変)', '更新: ' + stamp, '対象' + bRows.length + '件']]).setFontWeight('bold');
  shC.getRange(2, 1, 1, 13).setValues([['顧客名', '電話', '住所', '担当者', '現在ST', 'Q次回予定', '営業指示区分', '優先手段', '今日やること', '推奨手段', '03で選ぶ顧客キー', '本日処理済', '注意点']]).setFontWeight('bold');
  if (bRows.length){
    var cOut = bRows.map(function(r){
      var row01 = parseInt(nz(r[1]), 10);
      var key = keyByRow[row01] || '';
      var q = nz(r[14]);
      var mailPref = N2_MAILQ_RE.test(q);
      var e = eByKey[key];
      return [nz(r[2]), nz(r[3]), nz(r[4]), nz(r[6]), nz(r[11]), q, e ? e.cls : '(営業指示外)',
        mailPref ? 'SMSメール優先' : '電話優先', e ? e.todo : nz(r[18]), e ? e.means : (mailPref ? 'SMS/メール' : '電話'),
        key, doneMap[key] ? '済' : '未', nz(r[20])];
    });
    shC.getRange(3, 2, cOut.length, 1).setNumberFormat('@');
    shC.getRange(3, 1, cOut.length, 13).setValues(cOut);
  }
  try { shC.setFrozenRows(2); shC.setColumnWidth(2, 130); shC.setColumnWidth(6, 200); } catch (e) {}

  // ---- ④鮮度チェック ----
  var freshName = '99_更新日時鮮度チェック_' + stamp;
  var shF = reset(freshName);
  var targets = ['02_今日の営業指示', '02_本日処理進捗', '02_SMSメール処理リスト', '02_初回架電キャンペーン', '03_顧客対応画面', '06_対応ログ_新着順', '11_KPIダッシュボード', '11_担当者別行動量', '99_バックアップ索引'];
  var fRows = [['シート名', '最終更新推定', '最終行', '表示状態', '鮮度判定', '注意内容', '00に表示すべきか', '推奨文言']];
  targets.forEach(function(n){
    var s = ss.getSheetByName(n);
    if (!s){ fRows.push([n, '(なし)', '', '', '', 'シートが存在しない', '', '']); return; }
    var upd = '';
    var head = s.getRange(1, 1, 2, 6).getDisplayValues();
    head.forEach(function(rr){ rr.forEach(function(v){ var m = String(v).match(/(?:更新|生成|最終更新)[:：]?\s*([0-9\/: _-]{8,})/); if (m && !upd) upd = m[1].trim(); }); });
    if (n === '11_KPIダッシュボード') upd = nz(s.getRange('E2').getDisplayValue());
    if (n === '06_対応ログ_新着順') upd = nz(s.getRange('A2').getDisplayValue()) + '(最新ログ)';
    if (n === '03_顧客対応画面') upd = '(リアルタイム運用)';
    var fresh = (upd.indexOf(todayS.replace(/\//g, '')) >= 0 || upd.indexOf(todayS) >= 0 || upd.indexOf(stamp.slice(0, 8)) >= 0) ? '新鮮(今日)' : (upd ? '要更新の可能性' : '判定不可');
    if (n === '03_顧客対応画面' || n === '06_対応ログ_新着順') fresh = '常時最新';
    var note = (n === '11_KPIダッシュボード' && fresh !== '新鮮(今日)') ? '週1回程度のrefreshKpiDashboard実行を推奨(要承認運用)' : (fresh === '要更新の可能性' ? '朝のrefreshTodaySalesInstructions/夜間ランナーで更新される' : '');
    fRows.push([n, upd || '(記載なし)', s.getLastRow(), s.isSheetHidden() ? '非表示' : '表示', fresh, note, /営業指示|処理進捗|KPI/.test(n) ? '表示推奨' : '任意', fresh === '新鮮(今日)' || fresh === '常時最新' ? '' : '「' + n + 'は' + (upd || '不明') + '時点の数字」と添えて使う']);
  });
  shF.getRange(1, 1, fRows.length, 8).setValues(fRows);
  try { shF.getRange(1, 1, 1, 8).setFontWeight('bold'); } catch (e) {}

  // ---- ⑤03停止系顧客警告 設計+対象検出 ----
  zNames.forEach(function(nm){
    // Z候補の表示名に停止系ステータス文字列が含まれるか(表示名=名前|日付|状態)
    if (/連絡不要|対応終了|売却済み|媒介取得済み|キャンセル|追客停止/.test(nm)) stop01.inZ++;
  });
  var dsgName = '99_03停止系顧客警告設計_' + stamp;
  var shD = reset(dsgName);
  var dRows = [
    ['03停止系顧客警告 設計(読み取りのみ・03未変更・実装は別承認)', '生成: ' + stamp],
    [''],
    ['対象ステータス', STOPN.join('/') + ' + T=対象外/完了'],
    ['現状の停止系顧客数(01)', stop01.total + '件'],
    ['B5候補(Z列)に停止系表示名が含まれる件数', stop01.inZ + '件(候補の表示名は「名前|日付|状態」形式のため状態名で検出可能)'],
    [''],
    ['警告文案', '⚠この顧客は「(ステータス)」で追客停止中です。誤登録にご注意ください。再開する場合はメモに理由を残してください。'],
    ['警告表示候補セル', 'N21(実施アクション欄N20注意表示の直下・空きセル)'],
    ['実装する場合に触る関数', 'onEditのB5分岐(r===5&&c===2)で呼ばれるsyncSelectedCustomerKey_/refreshHistoryForSelected_の後に、選択顧客のN/Tを読んでN21へ警告をsetValueする小関数を1つ追加(既存関数の中身は変えず呼び出し1行の追加)'],
    ['影響範囲', '03のN21セルのみ書込。B5/Z/AA/履歴/メール数式/登録フローは不変。読み取りは01の該当行のN/Tのみ'],
    ['低リスク実装可否', '可(実施アクション欄設置と同型の1セル+フック1行。登録は止めない=警告表示のみ)'],
    ['停止条件', 'N21が空きでない場合/onEditのB5分岐構造が変わっている場合は中止して報告'],
    [''],
    ['備考', '停止系顧客はV2改修で02リストには出ないため、誤登録リスクはB5で直接選択した場合のみ。頻度は低いが保険として有効']
  ];
  dRows.forEach(function(r0, i){ shD.getRange(i + 1, 1, 1, Math.max(r0.length, 1)).setValues([r0.length ? r0 : ['']]); });

  // ---- 検証+⑥結果ログ ----
  var errs = [];
  var clsSum = 0; Object.keys(byCls).forEach(function(k){ clsSum += byCls[k].t; });
  var stfSum = 0; Object.keys(byStaff).forEach(function(k){ stfSum += byStaff[k].t; });
  if (clsSum !== eRows.length) errs.push('区分別合計' + clsSum + '≠全体' + eRows.length);
  if (stfSum !== eRows.length) errs.push('担当者別合計' + stfSum + '≠全体' + eRows.length);
  if (done.length + undone.length !== eRows.length) errs.push('処理済+未処理≠全体');
  var eMailCount = eRows.filter(function(x){ return x.cls === 'SMS/メール'; }).length;
  if (mailRows.length !== eMailCount) errs.push('SMSメールリスト' + mailRows.length + '≠営業指示のSMSメール' + eMailCount);
  var badPhone = 0;
  [[shP, 4], [shM, 3], [shC, 2]].forEach(function(pair){
    var s = pair[0], c = pair[1];
    if (s.getLastRow() < 3) return;
    s.getRange(2, c, s.getLastRow() - 1, 1).getDisplayValues().forEach(function(r){ var v = nz(r[0]); if (/^[1-9][0-9]{8,9}$/.test(v.replace(/-/g, ''))) badPhone++; });
  });
  if (badPhone) errs.push('電話0欠け' + badPhone + '件');
  if (shE.getRange('A4').getFormula() !== eFormulaBefore) errs.push('営業指示A4が変化');
  if (nz(shE.getRange('C1').getDisplayValue()) !== eCountRefTxt) errs.push('営業指示の件数表示が変化');
  if (sh3 && sh3.getRange('B5').getDisplayValue() !== b5Before) errs.push('03のB5が変化');
  if (sh1.getLastRow() !== rows01Before) errs.push('01の行数が変化');

  var out = ss.insertSheet(logName);
  var rowsL = [
    ['運用改善パック 結果', '生成: ' + stamp, '判定', errs.length ? 'NG' : 'OK'],
    ['実行関数', 'runOpsPack_20260707', '作成/更新ビュー', '02_本日処理進捗 / 02_SMSメール処理リスト / 02_初回架電キャンペーン運用ビュー / ' + freshName + ' / ' + dsgName],
    ['今日の対象', eRows.length + '件', '処理済/未処理', done.length + '件 / ' + undone.length + '件(処理率' + rate + '%)'],
    ['SMSメール対象', mailRows.length + '件', '初回架電キャンペーン', bRows.length + '件'],
    ['電話0欠け', badPhone + '件', '既存本番シート', '営業指示(式・件数)・03のB5・01行数すべて不変'],
    ['検証', errs.length ? 'NG: ' + errs.join(' / ') : 'OK(区分別/担当者別合計一致・処理済+未処理=全体・SMSメール件数一致・0欠けゼロ)'],
    ['次に人間判断が必要', '①削除候補15枚の実削除 ②03停止系警告の実装可否 ③KPIの定期更新運用(週1手動)']
  ];
  out.getRange(1, 1, rowsL.length, 4).setValues(rowsL.map(function(r0){ while (r0.length < 4) r0.push(''); return r0; }));
  if (errs.length) throw new Error('[停止] 検証NG: ' + errs.join(' / ') + '。ログ=' + logName);
  ss.toast('運用改善パック完了: 対象' + eRows.length + '/済' + done.length + '/未' + undone.length + '(' + rate + '%)', '運用改善パック', 8);
  return logName;
}
