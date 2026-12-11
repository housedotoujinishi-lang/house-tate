/**
 * DONET ログインページ偵察（2026-12-11）
 * 目的: manage.do-network.com のログインが「普通のID/PWフォーム」か
 *       （reCAPTCHA等が無いか）を調べ、結果を 99_買い取込実行ログ に記録する。
 * ログインは行わない。認証情報も一切使わない。読み取りのみ。
 * 一度実行したら DONET_PROBE_20261211A プロパティで再実行を止める。
 */
var DONET_PROBE_KEY_ = 'DONET_PROBE_20261211A';

function donetProbeOnce20261211() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty(DONET_PROBE_KEY_)) return;
  props.setProperty(DONET_PROBE_KEY_, 'running ' + new Date());
  var out = [];
  var seen = {};
  try {
    var url = 'https://manage.do-network.com/';
    for (var hop = 0; hop < 5 && url && !seen[url]; hop++) {
      seen[url] = true;
      var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: false });
      var code = res.getResponseCode();
      var h = res.getAllHeaders();
      var loc = h['Location'] || h['location'] || '';
      var sc = h['Set-Cookie'] || h['set-cookie'] || [];
      if (typeof sc === 'string') sc = [sc];
      var cookieNames = [];
      for (var i = 0; i < sc.length; i++) cookieNames.push(String(sc[i]).split('=')[0]);
      var entry = { url: url, code: code, loc: String(loc), cookies: cookieNames };
      if (code >= 200 && code < 300) {
        var html = res.getContentText();
        entry.len = html.length;
        entry.title = ((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').trim().slice(0, 80);
        entry.forms = (html.match(/<form[^>]*>/gi) || []).slice(0, 5);
        var inputs = html.match(/<input[^>]*>/gi) || [];
        entry.inputs = [];
        for (var j = 0; j < inputs.length && j < 25; j++) {
          var t = inputs[j];
          var nm = (t.match(/name=["']?([^"' >]+)/i) || [])[1] || '';
          var tp = (t.match(/type=["']?([^"' >]+)/i) || [])[1] || '';
          entry.inputs.push(tp + ':' + nm);
        }
        entry.captcha = /recaptcha|g-recaptcha|hcaptcha|turnstile|captcha/i.test(html);
        var hints = ['__NEXT_DATA__', '__nuxt', 'data-reactroot', 'ng-version', 'vue', 'csrf-token', 'authenticity_token', 'laravel_session', '_token'];
        entry.js = [];
        for (var k = 0; k < hints.length; k++) if (html.indexOf(hints[k]) >= 0) entry.js.push(hints[k]);
        entry.loginLinks = (html.match(/(?:href|action)=["'][^"']*(?:login|signin|auth)[^"']*["']/gi) || []).slice(0, 5);
        var scripts = html.match(/<script[^>]*src=["'][^"']+["']/gi) || [];
        entry.scripts = [];
        for (var sIdx = 0; sIdx < scripts.length && entry.scripts.length < 8; sIdx++) {
          var srcm = (scripts[sIdx].match(/src=["']([^"']+)/i) || [])[1] || '';
          entry.scripts.push(srcm.slice(0, 100));
        }
      }
      out.push(entry);
      url = '';
      if (code >= 300 && code < 400 && loc) {
        url = String(loc).indexOf('http') === 0 ? String(loc) : 'https://manage.do-network.com' + String(loc);
        if (url.indexOf('https://manage.do-network.com') !== 0) { out.push({ note: '外部へのリダイレクトのため追跡中止: ' + url.slice(0, 120) }); url = ''; }
      }
    }
  } catch (e) {
    out.push({ error: String(e && e.message || e).slice(0, 300) });
  }
  var s = JSON.stringify(out);
  props.setProperty(DONET_PROBE_KEY_, s.slice(0, 8000));
  try {
    var ss = crmFastBook20261020_();
    var ls = ss.getSheetByName('99_買い取込実行ログ');
    if (ls) {
      ls.insertRowAfter(1);
      ls.getRange(2, 1, 1, 5).setValues([[
        Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss'),
        'donet_probe',
        s.slice(0, 2000),
        s.slice(2000, 4000),
        s.slice(4000, 6000)
      ]]);
    }
  } catch (e2) {}
}
