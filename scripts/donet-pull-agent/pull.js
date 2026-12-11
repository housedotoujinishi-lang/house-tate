/**
 * DONET買い顧客 自動吸い上げエージェント（店舗PC用）
 *
 * 使い方:
 *   node pull.js --setup   初回セットアップ（ブラウザが開く → DONETにログインし、
 *                          顧客一覧 / 追客履歴 / 反響物件 のCSVを1回ずつダウンロードする。
 *                          スクリプトがダウンロードを自動で覚え、GASへ送信する）
 *   node pull.js           通常実行（覚えたエクスポートURLをログイン済みセッションで再取得して送信。
 *                          セッション切れ等で失敗したらブラウザを開いて手動フォールバック）
 *
 * 認証情報の扱い:
 *   - DONETのID/パスワードはこのスクリプトにもファイルにも保存しません。
 *     初回に開くブラウザ（専用プロファイル profile/ ）に人がログインするだけです。
 *   - .env には GASアップロード先URLとトークンのみ書きます。
 */
const fs = require('fs');
const path = require('path');

const BASE = __dirname;
const PROFILE = path.join(BASE, 'profile');
const STATE_FILE = path.join(BASE, 'state.json');
const DL_DIR = path.join(BASE, 'downloads');

function loadEnv() {
  const env = {};
  const p = path.join(BASE, '.env');
  if (fs.existsSync(p)) {
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.+?)\s*$/);
      if (m) env[m[1]] = m[2];
    }
  }
  return env;
}

function classify(filename, text) {
  const head = text.slice(0, 400);
  if (/顧客ID.*顧客番号.*ステータス/s.test(head)) return 'kokyaku';
  if (/顧客ID.*追客日.*追客状況種別/s.test(head)) return 'rireki';
  if (/区分.*顧客番号.*反響日.*反響媒体/s.test(head)) return 'bukken';
  if (/顧客一覧|customer/i.test(filename)) return 'kokyaku';
  if (/追客|履歴|follow/i.test(filename)) return 'rireki';
  if (/反響|物件/i.test(filename)) return 'bukken';
  return null;
}

async function upload(env, files) {
  if (!env.UPLOAD_URL || !env.UPLOAD_TOKEN) throw new Error('.env に UPLOAD_URL / UPLOAD_TOKEN を設定してください');
  if (!files.kokyaku) throw new Error('顧客一覧CSVが取得できていません');
  const body = JSON.stringify({
    token: env.UPLOAD_TOKEN,
    kokyaku: files.kokyaku || '',
    rireki: files.rireki || '',
    bukken: files.bukken || '',
  });
  const res = await fetch(env.UPLOAD_URL, {
    method: 'POST', redirect: 'follow',
    headers: { 'Content-Type': 'application/json' }, body,
  });
  const txt = await res.text();
  console.log('[upload] HTTP', res.status, txt.slice(0, 500));
  let j; try { j = JSON.parse(txt); } catch (_) {}
  if (!j || j.ok !== true) throw new Error('アップロード失敗: ' + txt.slice(0, 300));
  return j;
}

async function collectViaBrowser(env, interactive) {
  const { chromium } = require('playwright');
  fs.mkdirSync(DL_DIR, { recursive: true });
  const ctx = await chromium.launchPersistentContext(PROFILE, {
    headless: false, acceptDownloads: true, viewport: null,
  });
  const page = ctx.pages()[0] || await ctx.newPage();
  const got = {};         // kind -> csv text
  const learned = {};     // kind -> download url
  ctx.on('page', p => watch(p));
  watch(page);
  function watch(p) {
    p.on('download', async d => {
      try {
        const fp = path.join(DL_DIR, Date.now() + '_' + d.suggestedFilename());
        await d.saveAs(fp);
        const text = fs.readFileSync(fp, 'utf8');
        const kind = classify(d.suggestedFilename(), text);
        if (kind) {
          got[kind] = text;
          if (d.url()) learned[kind] = d.url();
          console.log(`[取得] ${kind} ← ${d.suggestedFilename()}`);
        } else {
          console.log('[無視] 種類を判別できないCSV:', d.suggestedFilename());
        }
      } catch (e) { console.error('[download処理エラー]', e.message); }
    });
  }
  await page.goto('https://manage.do-network.com/').catch(() => {});
  console.log('');
  console.log('================================================================');
  console.log(' ブラウザで DONET にログインし、次の3つのCSVをダウンロードしてください:');
  console.log('   ① 顧客一覧  ② 追客履歴  ③ 反響物件（任意）');
  console.log(' ダウンロードは自動で検知します。終わったらブラウザを閉じてください。');
  console.log('================================================================');
  await new Promise(res => ctx.on('close', res));
  if (Object.keys(learned).length) {
    const state = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {};
    state.exportUrls = Object.assign(state.exportUrls || {}, learned);
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
    console.log('[学習] エクスポートURLを保存しました → 次回から自動取得を試みます');
  }
  return got;
}

async function collectViaReplay() {
  const state = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {};
  const urls = state.exportUrls || {};
  if (!urls.kokyaku) return null;
  const { chromium } = require('playwright');
  const ctx = await chromium.launchPersistentContext(PROFILE, { headless: true, acceptDownloads: true });
  try {
    const got = {};
    for (const kind of ['kokyaku', 'rireki', 'bukken']) {
      if (!urls[kind]) continue;
      const res = await ctx.request.get(urls[kind], { timeout: 60000 });
      if (!res.ok()) throw new Error(kind + ' の再取得に失敗 HTTP ' + res.status());
      const text = (await res.body()).toString('utf8');
      const k2 = classify('', text);
      if (k2 !== kind) throw new Error(kind + ' の応答がCSVではありません（ログイン切れの可能性）');
      got[kind] = text;
      console.log(`[自動取得] ${kind} OK (${text.length}文字)`);
    }
    return got;
  } finally { await ctx.close(); }
}

(async () => {
  const env = loadEnv();
  const mode = process.argv.includes('--setup') ? 'setup' : 'run';
  let files = null;
  if (mode === 'run') {
    try { files = await collectViaReplay(); }
    catch (e) { console.log('[自動取得失敗]', e.message); files = null; }
  }
  if (!files || !files.kokyaku) {
    console.log(mode === 'setup' ? '[セットアップ] ブラウザを開きます…' : '[フォールバック] 手動取得モードに切替えます…');
    files = await collectViaBrowser(env, true);
  }
  const result = await upload(env, files);
  console.log('[完了]', JSON.stringify(result));
})().catch(e => { console.error('[エラー]', e.message); process.exit(1); });
