

/* 2026-10-30 媒体略号変更: イエイ=ジ / すまいステップ=す */
function gcRepairMediaAbbreviations20261030(){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_STATUS);
  if (!sh) throw new Error('シートが見つかりません: ' + SHEET_STATUS);
  assertPeopleApi_();
  var cols = ensureGoogleContactColumns_();
  var data = sh.getDataRange().getValues();
  var records = {};
  for (var i = 1; i < data.length; i++){
    var f = gcReadRowFields_(data[i]);
    var media = String(f.media == null ? '' : f.media).trim();
    var target = media.indexOf('イエイ') >= 0 || media.indexOf('住まい') >= 0 || media.indexOf('すまい') >= 0 || media.indexOf('ステップ') >= 0;
    if (!target) continue;
    var id = String(data[i][cols.resourceName - 1] == null ? '' : data[i][cols.resourceName - 1]).trim();
    if (!id || gcIsBlankRow_(f) || gcIsTestRow_(f)) continue;
    if (!records[id]) records[id] = { id:id, row:i+1, rows:[i+1], f:f };
    else { records[id].row = i+1; records[id].rows.push(i+1); records[id].f = f; }
  }
  var ids = Object.keys(records);
  var ok = 0, fail = 0;
  ids.forEach(function(id){
    var rec = records[id];
    try {
      var p = gcUpdateContactNameOnly20261030_(id, rec.f);
      rec.rows.forEach(function(row){ writeGcResult_(sh, row, cols, { resourceName:p.person.resourceName, url:gcContactUrl_(p.person.resourceName), status:'媒体略号更新済', syncedAt:gcNow_(), error:'' }); });
      ok++;
    } catch (e){
      var err = gcSafeErr_(e);
      rec.rows.forEach(function(row){ writeGcResult_(sh, row, cols, { status:'媒体略号更新エラー', error:err }); });
      fail++;
    }
    Utilities.sleep(250);
  });
  var msg = '媒体略号更新：対象' + ids.length + '件（成功' + ok + ' / 失敗' + fail + '）';
  Logger.log(msg);
  try { ss.toast(msg, 'Google連絡先', 8); } catch (_){ }
  return { processed:ids.length, success:ok, failed:fail };
}
