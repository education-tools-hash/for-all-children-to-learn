// オフライン束B(教材7本と詳細ページを、オフライン対象へ加える)の確認。Chromium で service worker を実際に登録して確かめる。
//  S  静的: 7教材+詳細7件が対象に入る・process-record-viewer.js(カップゲーム用)が入る・詳細ページの画像(icon/mockup)は必須に入らない・
//     7教材の外部参照はGoogle Fontsだけ・トップだけの変更でビルドIDが変わらない・再生成で差分が出ない・登録スクリプトの対象は増やしていない
//  B  ブラウザ: 新しい端末の初回installで7教材+詳細が入り、訪問時キャッシュが空のオフラインでも、トップから詳細→教材へ到達できる。
//     詳細ページをオンラインで開くと、その画像(icon・紹介画像)が訪問時キャッシュに入り、オフラインで画像が出る。
//     一度も開いていない詳細ページの画像は、オフラインでは出ない(事前キャッシュにも入れていない)。マッチングの IndexedDB はオフラインでも開ける。
// 使い方: BASELINE_DIR=<変更前> node tools/offline-bundle-b/offline-bundle-b-test.js [配信するルート]
//   BASELINE_DIR を渡すと、同じ手順を変更前に走らせ、7教材が対象外・詳細ページの画像が保存されないことを再現する(検出力)。
// 自動の headless Chromium のみ(iPad Safari・ホーム画面アプリ・機内モード・Google Fonts が使えないときの見え方・実機のキャッシュ容量の確認ではない)。失敗があれば exit 1。
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const BASE = process.env.BASELINE_DIR ? path.resolve(process.env.BASELINE_DIR) : null;
const MIME = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };
const APPS = ['katachi-awase-app', 'kurabeyou-app', 'sawatte-hirogaru-app', 'shiritori2', 'suji-manabou', 'cup_game', 'matching-app'];
const OLD_PILOT = ['/', '/learning-records.html', '/janken-app.html', '/tokei-app.html'];
function serve(root) {
  return new Promise(res => {
    const s = http.createServer((req, rs) => {
      let u = decodeURIComponent(req.url.split('?')[0]); if (u.endsWith('/')) u += 'index.html';
      const p = path.join(root, u);
      if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { rs.writeHead(404); return rs.end('not found'); }
      rs.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' });
      fs.createReadStream(p).pipe(rs);
    });
    s.listen(0, () => res({ s, origin: 'http://127.0.0.1:' + s.address().port }));
  });
}
let pass = 0, fail = 0;
const check = (l, ok, d) => { if (ok) pass++; else { fail++; console.log('  [FAIL] ' + l + (d !== undefined ? ' — ' + (typeof d === 'string' ? d : JSON.stringify(d)) : '')); } };
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const toFile = u => (u === '/' ? 'index.html' : u.replace(/^\//, ''));
function readSw(root) {
  const t = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
  const arr = n => { const m = t.match(new RegExp('var ' + n + " = \\[([^\\]]*)\\]")); return m ? [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]) : []; };
  return { text: t, buildId: (t.match(/var PRECACHE_BUILD_ID = '([0-9a-f]+)'/) || [])[1], gen: arr('GENERATED_PRECACHE_SCRIPTS'), pilot: arr('PILOT_PATHS'), detail: arr('PILOT_DETAIL_PATHS'), optional: arr('OPTIONAL_PRECACHE_URLS') };
}
const required = sw => sw.pilot.concat(sw.detail, sw.gen);
const sizeOf = (root, urls) => urls.reduce((a, u) => a + fs.statSync(path.join(root, toFile(u))).size, 0);
function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules') continue;
    const a = path.join(src, e.name), b = path.join(dst, e.name);
    if (e.isDirectory()) copyTree(a, b); else fs.copyFileSync(a, b);
  }
}
const gen = dir => execFileSync('node', ['generate.js'], { cwd: dir, stdio: 'pipe', maxBuffer: 1 << 26 });
const detailImages = (root, app) => {
  const t = fs.readFileSync(path.join(root, 'app-details', app + '-detail.html'), 'utf8');
  return [...t.matchAll(/<img\b[^>]*?\bsrc="([^"]+)"/g)].map(m => m[1]).filter(s => !/^(https?:)?\/\//.test(s) && !s.startsWith('data:')).map(s => '/' + path.posix.normalize('app-details/' + s).replace(/^\.\.\//, '').replace(/^\//, ''));
};
async function ctxOpen(browser, origin) {
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const page = await ctx.newPage();
  await page.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
  return { ctx, page };
}
const swReady = page => page.evaluate(async () => { const reg = await navigator.serviceWorker.ready; return !!reg.active; });
const cacheUrls = (page, prefix) => page.evaluate(async p => { const out = []; for (const k of await caches.keys()) if (k.startsWith(p)) { const c = await caches.open(k); out.push(...(await c.keys()).map(r => new URL(r.url).pathname)); } return out; }, prefix);
async function tryGo(page, url) { try { const r = await page.goto(url, { waitUntil: 'load', timeout: 15000 }); return r ? r.status() : null; } catch (e) { return 'ERR'; } }
const imgLoaded = (page, frag) => page.evaluate(f => { const i = [...document.images].find(x => x.src.includes(f)); return i ? i.complete && i.naturalWidth > 0 : null; }, frag);

// 新しい端末: 登録だけして、訪問時キャッシュを空にしてから、機内モード相当で トップ → 詳細 → 教材 へ進む
async function offlineWalk(browser, origin, apps, root) {
  const { ctx, page } = await ctxOpen(browser, origin);
  const r = { apps: {} };
  await page.goto(origin + '/', { waitUntil: 'load' }); await swReady(page); await sleep(1200);
  r.shell = await cacheUrls(page, 'donomana-shell-');
  await page.evaluate(async () => { for (const k of await caches.keys()) if (k.startsWith('donomana-runtime-')) await caches.delete(k); });
  await ctx.setOffline(true);
  const bad = [], okJs = new Set();
  page.on('requestfailed', q => { if (q.url().startsWith(origin)) bad.push(new URL(q.url()).pathname); });
  page.on('response', s => { if (s.url().startsWith(origin) && s.url().endsWith('.js') && s.ok()) okJs.add(new URL(s.url()).pathname); });
  r.top = await tryGo(page, origin + '/');
  for (const a of apps) {
    const x = {};
    x.detail = await tryGo(page, origin + '/app-details/' + a + '-detail.html');
    await sleep(300);
    const link = await page.evaluate(h => !![...document.querySelectorAll('a')].find(e => e.getAttribute('href') === h || e.getAttribute('href') === '../' + h), a + '.html').catch(() => false);
    x.linkToApp = link;
    okJs.clear(); bad.length = 0;
    x.app = await tryGo(page, origin + '/' + a + '.html');
    await sleep(400);
    x.title = await page.title().catch(() => null);
    const t = fs.readFileSync(path.join(root, a + '.html'), 'utf8');
    const need = [...t.matchAll(/<script\b[^>]*?\bsrc="([^"]+)"/g)].map(m => m[1]).filter(s => !/^(https?:)?\/\//.test(s)).map(s => '/' + s.replace(/^\//, '').split('?')[0]);
    x.missingJs = need.filter(u => !okJs.has(u));
    x.bad = bad.filter(u => !u.endsWith('.png')).slice();
    r.apps[a] = x;
  }
  await ctx.close();
  return r;
}

(async () => {
  const sw = readSw(ROOT);
  // ================= S. 静的 =================
  check('S1 教材7本が対象ページ(PILOT_PATHS)に入り、束Aの4ページも残っている', APPS.every(a => sw.pilot.includes('/' + a + '.html')) && OLD_PILOT.every((u, i) => sw.pilot[i] === u), sw.pilot);
  check('S2 7教材の詳細ページ(PILOT_DETAIL_PATHS)が入り、じゃんけん・とけいの詳細も残っている', APPS.every(a => sw.detail.includes('/app-details/' + a + '-detail.html')) && sw.detail.includes('/app-details/janken-app-detail.html') && sw.detail.includes('/app-details/tokei-app-detail.html'), sw.detail);
  check('S3 カップゲームに必要な process-record-viewer.js が、生成で事前キャッシュの一覧に入っている', sw.gen.includes('/assets/js/process-record-viewer.js') && /\/\* precache-build: 自動挿入/.test(sw.text));
  const miss = []; for (const a of APPS) for (const u of ['/' + a + '.html'].concat(readLocalScripts(ROOT, a + '.html'))) if (!required(sw).includes(u)) miss.push(u);
  check('S4 7教材が読み込む同一サイトのスクリプトは、すべて必須の一覧に入っている', miss.length === 0, miss);
  const imgs = required(sw).concat(sw.optional).filter(u => /^\/assets\/(icons|mockups)\//.test(u));
  check('S5 詳細ページの画像(assets/icons・assets/mockups)は、必須にも任意の一覧にも入っていない', imgs.length === 0, imgs);
  check('S6 必須の一覧の全ファイルが実在する・重複がない', required(sw).every(u => fs.existsSync(path.join(ROOT, toFile(u)))) && new Set(required(sw)).size === required(sw).length);
  const ext = [];
  for (const a of APPS) {
    const t = fs.readFileSync(path.join(ROOT, a + '.html'), 'utf8');
    for (const m of t.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) if (!/^(fonts\.googleapis\.com|fonts\.gstatic\.com|donomana\.jp|www\.w3\.org)$/.test(m[1])) ext.push(a + ':' + m[1]);
    if (/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/.test(t)) ext.push(a + ':通信API');
  }
  check('S7 7教材の外部参照は Google Fonts だけ(CDN・外部API・別ドメイン・通信APIなし)', ext.length === 0, ext);
  check('S8 service-worker.js は localStorage / IndexedDB / sessionStorage に触れない(記録・設定・周辺ボタン・視線の保存を変えない)', !/localStorage|indexedDB|sessionStorage/.test(sw.text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')));
  const gjs = fs.readFileSync(path.join(ROOT, 'generate.js'), 'utf8');
  const reg = (gjs.match(/const PWA_REGISTER_TARGET_FILES = \[([^\]]*)\]/) || [])[1] || '';
  check('S9 登録スクリプトの対象(PWA_REGISTER_TARGET_FILES)は、束Aと同じ4ページのまま(教材HTMLに生成ブロックを足していない)', APPS.every(a => !reg.includes(a)) && /index\.html/.test(reg) && /tokei-app\.html/.test(reg), reg.replace(/\s+/g, ' '));
  check('S9b 7教材のHTMLに pwa-register の生成ブロックが入っていない', APPS.every(a => !/pwa-register: 自動挿入/.test(fs.readFileSync(path.join(ROOT, a + '.html'), 'utf8'))));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'obB-'));
  try {
    copyTree(ROOT, tmp);
    gen(tmp); const a1 = fs.readFileSync(path.join(tmp, 'service-worker.js'), 'utf8'); gen(tmp); const a2 = fs.readFileSync(path.join(tmp, 'service-worker.js'), 'utf8');
    check('S10 再生成しても service-worker.js が変わらない(冪等)・本体と同じ', a1 === a2 && a1 === sw.text);
    const id0 = readSw(tmp).buildId;
    fs.appendFileSync(path.join(tmp, 'index.html'), '\n<!-- top-only -->\n'); gen(tmp);
    check('S11 トップ(index.html)だけを変えても、ビルドIDは変わらない(案2のまま)', readSw(tmp).buildId === id0 && readSw(tmp).text === sw.text);
    for (const f of ['katachi-awase-app.html', 'cup_game.html', 'matching-app.html', 'assets/js/process-record-viewer.js', 'assets/js/suji-record-detail.js']) {
      const p = path.join(tmp, f); const orig = fs.readFileSync(p);
      fs.appendFileSync(p, f.endsWith('.js') ? '\n/* x */\n' : '\n<!-- x -->\n'); gen(tmp);
      check('S12 ' + f + ' を変えると、ビルドIDが変わる(対象になっている)', readSw(tmp).buildId !== id0, readSw(tmp).buildId);
      fs.writeFileSync(p, orig); gen(tmp);
    }
    check('S12b 元に戻すと、ビルドIDも service-worker.js も元に戻る', readSw(tmp).buildId === id0 && readSw(tmp).text === sw.text);
    const icon = path.join(tmp, 'assets/icons/katachi-awase-app.png'); fs.appendFileSync(icon, Buffer.from([0]));
    fs.appendFileSync(path.join(tmp, 'assets/mockups/suji-manabou.png'), Buffer.from([0])); gen(tmp);
    check('S13 詳細ページの画像(icon・mockup)を変えても、ビルドIDは変わらない(必須に入っていない)', readSw(tmp).buildId === id0);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }

  // ================= B. ブラウザ =================
  const cur = await serve(ROOT); const base = BASE ? await serve(BASE) : null; const browser = await chromium.launch();
  try {
    const w = await offlineWalk(browser, cur.origin, APPS, ROOT);
    check('B1 install後の事前キャッシュに、7教材・7詳細・process-record-viewer.js が入っている', required(sw).every(u => w.shell.includes(u)), required(sw).filter(u => !w.shell.includes(u)));
    check('B2 事前キャッシュに、詳細ページの画像(png)は入っていない', w.shell.every(u => !/^\/assets\/(icons|mockups)\//.test(u)), w.shell.filter(u => /^\/assets\/(icons|mockups)\//.test(u)));
    check('B3 訪問時キャッシュが空のオフラインでも、トップが開く', w.top === 200, w.top);
    for (const a of APPS) {
      const x = w.apps[a];
      check('B4 ' + a + ': オフラインで 詳細ページ→教材 が開く。詳細ページに教材へのリンクがある', x.detail === 200 && x.app === 200 && x.linkToApp === true, x);
      check('B5 ' + a + ': 教材が読む同一サイトのスクリプトが1本も欠けない・同一サイトの読み込み失敗がない', x.missingJs.length === 0 && x.bad.length === 0, { missing: x.missingJs, bad: x.bad });
    }
    // 詳細ページの画像: オンラインで開くと保存され、オフラインで出る。開いていない詳細ページの画像は出ない
    const { ctx, page } = await ctxOpen(browser, cur.origin);
    await page.goto(cur.origin + '/', { waitUntil: 'load' }); await swReady(page); await sleep(1200);
    const visited = ['katachi-awase-app', 'sawatte-hirogaru-app', 'janken-app', 'tokei-app'];
    for (const a of visited) {
      const u = cur.origin + '/app-details/' + a + '-detail.html';
      await tryGo(page, u); await page.reload({ waitUntil: 'load' }); await sleep(900);
    }
    const run = await cacheUrls(page, 'donomana-runtime-');
    for (const a of visited) {
      const im = detailImages(ROOT, a);
      check('B6 ' + a + ': オンラインで詳細ページを開くと、その画像(' + im.length + '件)が訪問時キャッシュに入る', im.length > 0 && im.every(u => run.includes(u)), { im, run: run.filter(u => u.startsWith('/assets')) });
    }
    const kim = detailImages(ROOT, 'kurabeyou-app');
    check('B7 開いていない詳細ページ(kurabeyou-app)の画像は、訪問時キャッシュにも事前キャッシュにも入っていない', kim.length > 0 && kim.every(u => !run.includes(u)), kim);
    await ctx.setOffline(true);
    const seen = {};
    for (const a of ['katachi-awase-app', 'sawatte-hirogaru-app', 'janken-app', 'tokei-app']) {
      const st = await tryGo(page, cur.origin + '/app-details/' + a + '-detail.html'); await sleep(500);
      const im = detailImages(ROOT, a)[0]; seen[a] = { st, shown: await imgLoaded(page, path.basename(im)) };
    }
    check('B8 オフラインで、オンラインで開いた詳細ページ(かたち・さわって・じゃんけん・とけい)の画像が表示される', Object.values(seen).every(v => v.st === 200 && v.shown === true), seen);
    const st = await tryGo(page, cur.origin + '/app-details/kurabeyou-app-detail.html'); await sleep(500);
    const shown = await imgLoaded(page, path.basename(kim[0]));
    check('B9 オフラインで、一度も開いていない詳細ページは開くが、画像は出ない(案内文のとおり。事前キャッシュに入れていない)', st === 200 && shown !== true, { st, shown });
    // マッチングの IndexedDB
    await tryGo(page, cur.origin + '/matching-app.html'); await sleep(800);
    const idb = await page.evaluate(() => new Promise(res => { const r = indexedDB.open('matching3', 1); r.onsuccess = () => { const ok = r.result.objectStoreNames.contains('sets'); r.result.close(); res(ok); }; r.onerror = () => res(false); setTimeout(() => res('timeout'), 4000); }));
    check('B10 オフラインでも、マッチングの IndexedDB(matching3 / sets)が開ける', idb === true, idb);
    await ctx.close();

    // ---- 変更前で再現する(検出力) ----
    if (base) {
      const bsw = readSw(BASE);
      check('[変更前] 7教材が、対象ページに入っていない', APPS.every(a => !bsw.pilot.includes('/' + a + '.html')) && APPS.every(a => !bsw.detail.includes('/app-details/' + a + '-detail.html')));
      check('[変更前] process-record-viewer.js が、事前キャッシュの一覧に入っていない', !bsw.gen.includes('/assets/js/process-record-viewer.js'));
      const bw = await offlineWalk(browser, base.origin, ['katachi-awase-app', 'cup_game'], BASE);
      check('[変更前] 新しい端末のオフラインで、対象外の教材(かたちをあわせよう・カップゲーム)は開かない', ['katachi-awase-app', 'cup_game'].every(a => bw.apps[a].app !== 200), bw.apps);
      const b2 = await ctxOpen(browser, base.origin);
      await b2.page.goto(base.origin + '/', { waitUntil: 'load' }); await swReady(b2.page); await sleep(1200);
      await tryGo(b2.page, base.origin + '/app-details/janken-app-detail.html'); await b2.page.reload({ waitUntil: 'load' }); await sleep(900);
      const brun = await cacheUrls(b2.page, 'donomana-runtime-');
      check('[変更前] 詳細ページ(じゃんけん)を開いても、その画像は訪問時キャッシュに入らない', detailImages(BASE, 'janken-app').every(u => !brun.includes(u)), brun.filter(u => u.startsWith('/assets')));
      await b2.ctx.close();
    }
  } finally { await browser.close(); cur.s.close(); if (base) base.s.close(); }
  const nNow = required(sw).length, szNow = sizeOf(ROOT, required(sw));
  if (BASE) { const b = readSw(BASE); console.log(`事前キャッシュ(必須): 変更前 ${required(b).length}件 ${sizeOf(BASE, required(b))}B → 変更後 ${nNow}件 ${szNow}B`); }
  console.log('合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERROR ' + (e && e.stack || e)); process.exit(2); });
function readLocalScripts(root, file) {
  const t = fs.readFileSync(path.join(root, file), 'utf8');
  return [...t.matchAll(/<script\b[^>]*?\bsrc="([^"]+)"/g)].map(m => m[1]).filter(s => !/^(https?:)?\/\//.test(s)).map(s => '/' + s.replace(/^\//, '').split('?')[0]);
}
