// オフライン束A(共通基盤)の確認。Chromium で service worker を実際に登録して確かめる。
//  S  生成元(generate.js)と service-worker.js の静的な確認: キャッシュ名が生成元から決まる・内容が同じなら同じ名前・
//     対象外を変えても変わらない・対象の中身を変えると変わる・再生成で差分が出ない
//  B  ブラウザ: install で事前キャッシュに記録用JSまで入る・古い名前のキャッシュが消える・他のキャッシュと訪問時キャッシュは残る・
//     訪問していない新しい端末のオフラインでも、学習のきろくの記録用JSが揃う
//  U  更新: 対象の中身が変わると新しい名前でinstallされ、「更新する」(SKIP_WAITING)までは古い版のまま、その後に古い版が消える
// 使い方: BASELINE_DIR=<変更前> node tools/offline-bundle-a/offline-bundle-a-test.js [配信するルート]
//   BASELINE_DIR を渡すと、同じ手順を変更前に走らせ、直す前は再現する(=検出力がある)ことを別枠で確認する。
// 自動の headless Chromium のみ(iPad Safari・ホーム画面アプリ・機内モード・実機のキャッシュ削除の確認ではない)。失敗があれば exit 1。
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const BASE = process.env.BASELINE_DIR ? path.resolve(process.env.BASELINE_DIR) : null;
const MIME = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.xml': 'application/xml', '.ico': 'image/x-icon' };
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

// ---- service-worker.js の読み取り ----
function readSw(root) {
  const t = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
  const arr = n => { const m = t.match(new RegExp('var ' + n + " = \\[([^\\]]*)\\]")); return m ? [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]) : null; };
  return { text: t, buildId: (t.match(/var PRECACHE_BUILD_ID = '([0-9a-f]+)'/) || [])[1], gen: arr('GENERATED_PRECACHE_SCRIPTS'), pilot: arr('PILOT_PATHS'), detail: arr('PILOT_DETAIL_PATHS'), optional: arr('OPTIONAL_PRECACHE_URLS') };
}
// 独立した再計算(generate.js の式と同じ定義を、テスト側で別に書いたもの)
function expectedBuildId(root) {
  const sw = readSw(root);
  const toFile = u => (u === '/' ? 'index.html' : u.replace(/^\//, ''));
  // トップ(index.html。一覧では '/')の内容は入力から除く: 更新履歴・お知らせだけの変更で「新しいバージョンがあります」を出さないため
  const urls = [...new Set(sw.pilot.concat(sw.detail, sw.gen, sw.optional))].sort().filter(u => toFile(u) !== 'index.html');
  const lines = urls.map(u => u + '\0' + sha(fs.readFileSync(path.join(root, toFile(u)))));
  return sha(lines.join('\n')).slice(0, 12);
}
function localScripts(root, file) {
  const t = fs.readFileSync(path.join(root, file), 'utf8');
  return [...t.matchAll(/<script\b[^>]*?\bsrc="([^"]+)"/g)].map(m => m[1]).filter(s => !/^(https?:)?\/\//.test(s)).map(s => '/' + s.replace(/^\//, '').split('?')[0]);
}
function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules') continue;
    const a = path.join(src, e.name), b = path.join(dst, e.name);
    if (e.isDirectory()) copyTree(a, b); else fs.copyFileSync(a, b);
  }
}
const gen = dir => execFileSync('node', ['generate.js'], { cwd: dir, stdio: 'pipe', maxBuffer: 1 << 26 });

// ---- ブラウザ共通 ----
async function ctxOpen(browser, origin) {
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const page = await ctx.newPage();
  await page.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
  return { ctx, page };
}
const swReady = page => page.evaluate(async () => { const reg = await navigator.serviceWorker.ready; return !!reg.active; });
const cacheKeys = page => page.evaluate(() => caches.keys());
const cacheUrls = (page, name) => page.evaluate(async n => { const c = await caches.open(n); return (await c.keys()).map(r => new URL(r.url).pathname); }, name);
async function waitFor(fn, ms = 15000) { const t0 = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; /* 「更新する」のあと、ページが読み直される */ } if (v) return v; if (Date.now() - t0 > ms) return v; await sleep(150); } }

// 新しい端末の初回: 登録だけして、ほかのページは訪問しない。そのあと、訪問時キャッシュが空のまま、機内モード相当で学習のきろくを開く
async function freshDeviceScenario(browser, origin) {
  const { ctx, page } = await ctxOpen(browser, origin);
  const r = {};
  await page.goto(origin + '/', { waitUntil: 'load' });
  await swReady(page);
  await sleep(1200);
  r.keys = await cacheKeys(page);
  const shellName = (r.keys.find(k => k.startsWith('donomana-shell-')) || '');
  r.shellUrls = shellName ? await cacheUrls(page, shellName) : [];
  r.offlineReady = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready; const ch = new MessageChannel();
    const p = new Promise(res => { ch.port1.onmessage = e => res(e.data); setTimeout(() => res(null), 4000); });
    reg.active.postMessage({ type: 'CHECK_OFFLINE_READY' }, [ch.port2]); return p;
  });
  // 訪問時キャッシュを空にして、オフラインで学習のきろくを開く(訪問済みの分に頼らない、新しい端末と同じ状態)
  await page.evaluate(async () => { for (const k of await caches.keys()) if (k.startsWith('donomana-runtime-')) await caches.delete(k); });
  await ctx.setOffline(true);
  const bad = [], okJs = new Set();
  page.on('requestfailed', q => { if (q.url().startsWith(origin)) bad.push(new URL(q.url()).pathname); });
  page.on('response', s => { if (s.url().startsWith(origin) && s.url().endsWith('.js') && s.ok()) okJs.add(new URL(s.url()).pathname); });
  let nav = null;
  try { const resp = await page.goto(origin + '/learning-records.html', { waitUntil: 'load', timeout: 15000 }); nav = resp ? resp.status() : null; } catch (e) { nav = 'ERR ' + e.message.slice(0, 60); }
  await sleep(500);
  r.nav = nav; r.bad = bad; r.okJsCount = okJs.size;
  r.title = await page.title().catch(() => null);
  const need = localScripts(ROOT, 'learning-records.html'); r.need = need.length;
  r.missingJs = need.filter(u => !okJs.has(u));
  await ctx.close();
  return r;
}
// 古い名前のキャッシュの掃除: 先に古いキャッシュを作ってからSWを入れる(初回installは、そのままactivateまで進む)
async function cleanupScenario(browser, origin) {
  const { ctx, page } = await ctxOpen(browser, origin);
  await page.goto(origin + '/site.webmanifest');
  await page.evaluate(async () => {
    for (const n of ['donomana-shell-v1', 'donomana-shell-deadbeef0000', 'donomana-runtime-v1', 'other-app-cache']) { const c = await caches.open(n); await c.put('/marker-' + n, new Response('keep-' + n)); }
  });
  await page.goto(origin + '/', { waitUntil: 'load' });
  await swReady(page);
  const keys = await waitFor(async () => { const k = await cacheKeys(page); return k.includes('donomana-shell-v1') ? null : k; });
  const runtimeMarker = await page.evaluate(async () => { const c = await caches.open('donomana-runtime-v1'); const m = await c.match('/marker-donomana-runtime-v1'); return m ? await m.text() : null; });
  const otherMarker = await page.evaluate(async () => { const c = await caches.open('other-app-cache'); const m = await c.match('/marker-other-app-cache'); return m ? await m.text() : null; });
  await ctx.close();
  return { keys: keys || (await Promise.resolve([])), runtimeMarker, otherMarker };
}

(async () => {
  const sw = readSw(ROOT);
  const toFile = u => (u === '/' ? 'index.html' : u.replace(/^\//, ''));
  // ================= S. 静的 =================
  check('S1 service-worker.js に生成ブロックがあり、ビルドIDは12桁の16進', /\/\* precache-build: 自動挿入 \(generate\.js\) \*\/[\s\S]*\/\* \/precache-build \*\//.test(sw.text) && /^[0-9a-f]{12}$/.test(sw.buildId || ''), sw.buildId);
  check('S2 ビルドIDは、対象ファイルの内容から(テスト側の独立した式で)再計算した値と一致する', sw.buildId === expectedBuildId(ROOT), { sw: sw.buildId, expected: expectedBuildId(ROOT) });
  check('S3 事前キャッシュの名前は、ビルドIDから決まる(手書きの版番号を使わない)', /var SHELL_CACHE = 'donomana-shell-' \+ PRECACHE_BUILD_ID;/.test(sw.text) && !/var VERSION\b/.test(sw.text));
  check('S4 訪問時キャッシュの名前は固定(更新をまたいで残す)', /var RUNTIME_CACHE = 'donomana-runtime-v1';/.test(sw.text));
  const lr = localScripts(ROOT, 'learning-records.html');
  check('S5 学習のきろくが読み込む同一サイトのスクリプトが、すべて事前キャッシュ一覧に入っている', lr.length >= 31 && lr.every(u => sw.gen.includes(u)), { total: lr.length, missing: lr.filter(u => !sw.gen.includes(u)) });
  const core = ['/assets/js/pwa-register.js', '/assets/js/record-dashboard-foundation.js', '/assets/js/record-dashboard-ui.js'];
  const extra = lr.filter(u => !core.includes(u));
  check('S6 これまで事前キャッシュに無かった28本(記録用JS 26本+描画JS 2本)が、一覧に入っている', extra.length === 28 && extra.filter(u => /record-detail\.js$/.test(u)).length === 26 && extra.every(u => sw.gen.includes(u)), extra.length);
  const janken = localScripts(ROOT, 'janken-app.html').concat(localScripts(ROOT, 'tokei-app.html'), localScripts(ROOT, 'index.html'));
  check('S7 ほかの対象ページ(トップ・じゃんけん・とけい)が読み込むスクリプトも、一覧に入っている', janken.every(u => sw.gen.includes(u)), janken.filter(u => !sw.gen.includes(u)));
  check('S8 一覧のファイルは、すべて実在する', sw.gen.every(u => fs.existsSync(path.join(ROOT, toFile(u)))), sw.gen.filter(u => !fs.existsSync(path.join(ROOT, toFile(u)))));
  check('S9 一覧は重複がなく、並びが決まっている(生成のたびに差分が出ない)', new Set(sw.gen).size === sw.gen.length && JSON.stringify(sw.gen) === JSON.stringify([...sw.gen].sort()));
  check('S10 事前キャッシュの取得は、HTTPキャッシュを経由しない(cache:reload)', /new Request\(url, \{ cache: 'reload' \}\)/.test(sw.text) && (sw.text.match(/cache\.add\(freshRequest\(url\)\)/g) || []).length === 2);
  check('S11 必須の一覧(REQUIRED_PRECACHE_URLS)は、対象ページ+生成したスクリプトだけ', /var REQUIRED_PRECACHE_URLS = PILOT_NAVIGABLE_PATHS\.concat\(GENERATED_PRECACHE_SCRIPTS\);/.test(sw.text));
  check('S11b 事前キャッシュの一覧には、トップ(/)が残っている。トップが読むスクリプトも一覧に残っている', sw.pilot.includes('/') && localScripts(ROOT, 'index.html').every(u => sw.gen.includes(u)) && localScripts(ROOT, 'index.html').length >= 1, { pilot: sw.pilot, top: localScripts(ROOT, 'index.html') });
  check('S12 束Aの対象(トップ・学習のきろく・じゃんけん・とけい、詳細2件)が、束Bで教材7本を加えた後も、一覧の先頭にそのまま残っている', JSON.stringify(sw.pilot.slice(0, 4)) === JSON.stringify(['/', '/learning-records.html', '/janken-app.html', '/tokei-app.html']) && sw.detail.slice(0, 2).join() === '/app-details/janken-app-detail.html,/app-details/tokei-app-detail.html', { pilot: sw.pilot, detail: sw.detail });
  check('S13 記録・設定の保存には触れない(localStorage/indexedDB を service-worker.js が呼ばない)', !/localStorage|indexedDB|sessionStorage/.test(sw.text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')));
  // 再生成の確認(コピーの上で実行。本体は触らない)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'obA-'));
  try {
    copyTree(ROOT, tmp);
    gen(tmp); const a1 = fs.readFileSync(path.join(tmp, 'service-worker.js'), 'utf8'); gen(tmp); const a2 = fs.readFileSync(path.join(tmp, 'service-worker.js'), 'utf8');
    const id0 = readSw(tmp).buildId;
    check('S14 再生成しても service-worker.js が変わらない(冪等)・本体の値と同じ', a1 === a2 && a1 === sw.text && id0 === sw.buildId, { id0, id: sw.buildId });
    // 対象外を変えても、名前は変わらない(毎回作り直さない)
    fs.appendFileSync(path.join(tmp, 'nazori-app.html'), '\n<!-- x -->\n'); gen(tmp);
    check('S15 対象外のファイル(nazori-app.html)を変えても、名前は変わらない', readSw(tmp).buildId === sw.buildId, readSw(tmp).buildId);
    // トップ(index.html)だけを変えても、名前も service-worker.js も変わらない(更新履歴・お知らせだけの変更で更新表示を出さないため)
    const idxPath = path.join(tmp, 'index.html'); const idxOrig = fs.readFileSync(idxPath);
    fs.appendFileSync(idxPath, '\n<!-- changelog-only change -->\n'); gen(tmp);
    check('S15b トップ(index.html)だけを変えても、ビルドIDも service-worker.js の中身も変わらない(更新履歴・お知らせだけの変更で更新表示を出さない)', readSw(tmp).buildId === sw.buildId && readSw(tmp).text === sw.text, readSw(tmp).buildId);
    fs.writeFileSync(idxPath, idxOrig); gen(tmp);
    // トップを除くのは index.html だけ: ほかの対象の内容を変えれば、名前が変わる(更新表示が出る)
    for (const f of ['offline.html', 'site.webmanifest', 'janken-app.html', 'tokei-app.html', 'assets/js/pwa-register.js', 'assets/js/record-dashboard-ui.js']) {
      const fp = path.join(tmp, f); const fo = fs.readFileSync(fp);
      fs.appendFileSync(fp, f.endsWith('.webmanifest') ? '\n' : '\n<!-- x -->\n'); gen(tmp);
      check('S15c ' + f + ' を変えると、ビルドIDが変わる(トップ以外は入力に残っている)', readSw(tmp).buildId !== sw.buildId, readSw(tmp).buildId);
      fs.writeFileSync(fp, fo); gen(tmp);
    }
    // 詳細ページは generate.js が apps-data.json から作るため、元データ(じゃんけんの説明)を変えて、詳細ページが変わったときにビルドIDが変わることを確かめる
    { const ap = path.join(tmp, 'apps-data.json'); const ao = fs.readFileSync(ap, 'utf8'); const j = JSON.parse(ao);
      const jk = (Array.isArray(j) ? j : j.apps).find(a => a.id === 'janken-app'); jk.summary = jk.summary + '（変更）';
      fs.writeFileSync(ap, JSON.stringify(j, null, 2)); gen(tmp);
      check('S15c app-details/janken-app-detail.html(詳細ページ)が変わると、ビルドIDが変わる', readSw(tmp).buildId !== sw.buildId, readSw(tmp).buildId);
      fs.writeFileSync(ap, ao); gen(tmp); }
    check('S15d 元に戻すと、ビルドIDも service-worker.js も元に戻る', readSw(tmp).buildId === sw.buildId && readSw(tmp).text === sw.text);
    // 対象の中身を変えると、名前が変わる
    const target = path.join(tmp, 'assets/js/janken-record-detail.js'); const orig = fs.readFileSync(target);
    fs.appendFileSync(target, '\n/* changed */\n'); gen(tmp); const id1 = readSw(tmp).buildId;
    check('S16 対象のファイル(記録用JS)を変えると、名前が変わる', id1 !== sw.buildId && id1 === expectedBuildId(tmp), { id1, before: sw.buildId });
    // 戻すと元に戻る(内容で決まる)
    fs.writeFileSync(target, orig); gen(tmp);
    check('S17 内容を元に戻すと、名前も元に戻る(内容だけで決まる)', readSw(tmp).buildId === sw.buildId);
    // 対象のページを変えても変わる
    fs.appendFileSync(path.join(tmp, 'learning-records.html'), '\n<!-- y -->\n'); gen(tmp);
    check('S18 対象のページ(learning-records.html)を変えると、名前が変わる', readSw(tmp).buildId !== sw.buildId);
    fs.writeFileSync(path.join(tmp, 'learning-records.html'), fs.readFileSync(path.join(ROOT, 'learning-records.html'))); gen(tmp);
    // 存在しないスクリプトを読むページを作ると、生成が失敗する(installを失敗させない)
    const lrp = path.join(tmp, 'learning-records.html'); const lrt = fs.readFileSync(lrp, 'utf8');
    fs.writeFileSync(lrp, lrt.replace('</body>', '<script src="assets/js/no-such-file.js"></script></body>'));
    let failed = false; try { gen(tmp); } catch (e) { failed = /事前キャッシュ対象のファイルがありません/.test(String(e.stderr || e.stdout || e.message)); }
    check('S19 存在しないスクリプトを読むと、生成の時点で失敗する(installで失敗しない)', failed);
    fs.writeFileSync(lrp, lrt); gen(tmp);
    // ================= U. 更新(コピーを配信して、中身を変えて再生成) =================
    const srv = await serve(tmp); const browser = await chromium.launch();
    try {
      const { ctx, page } = await ctxOpen(browser, srv.origin);
      await page.goto(srv.origin + '/', { waitUntil: 'load' }); await swReady(page); await sleep(1200);
      await page.reload({ waitUntil: 'load' }); // 初回のページは service worker の管理下に入らないので、読み直して「管理されているページ」にする
      check('U0 読み直したページは、service worker の管理下にある', await page.evaluate(() => !!navigator.serviceWorker.controller));
      const idA = readSw(tmp).buildId;
      const k1 = await cacheKeys(page);
      check('U1 最初の版: 事前キャッシュの名前は donomana-shell-<ビルドID>', k1.includes('donomana-shell-' + idA), k1);
      // 中身を変えて再生成 → 更新を確認
      fs.appendFileSync(path.join(tmp, 'assets/js/janken-record-detail.js'), '\n/* v2-marker */\n'); gen(tmp);
      const idB = readSw(tmp).buildId;
      check('U2 中身を変えると、次の版のビルドIDが変わる', idB !== idA, { idA, idB });
      await page.evaluate(async () => { const reg = await navigator.serviceWorker.ready; await reg.update(); });
      const waiting = await waitFor(() => page.evaluate(async () => { const reg = await navigator.serviceWorker.getRegistration(); return !!(reg && reg.waiting); }));
      check('U3 新しい版は待機状態で止まる(自動では切り替わらない)', waiting === true, waiting);
      const kMid = await cacheKeys(page);
      check('U4 切り替え前は、古い版の事前キャッシュが残っていて、新しい版も用意されている', kMid.includes('donomana-shell-' + idA) && kMid.includes('donomana-shell-' + idB), kMid);
      const newBody = await page.evaluate(async n => { const c = await caches.open(n); const m = await c.match('/assets/js/janken-record-detail.js'); return m ? await m.text() : null; }, 'donomana-shell-' + idB);
      check('U5 新しい事前キャッシュには、変更後の中身が入っている(HTTPキャッシュの古い内容ではない)', !!newBody && newBody.includes('v2-marker'), newBody ? newBody.slice(-40) : null);
      const oldBody = await page.evaluate(async n => { const c = await caches.open(n); const m = await c.match('/assets/js/janken-record-detail.js'); return m ? await m.text() : null; }, 'donomana-shell-' + idA);
      check('U6 古い事前キャッシュは、切り替えまで変わらない', !!oldBody && !oldBody.includes('v2-marker'));
      await page.evaluate(async () => { const reg = await navigator.serviceWorker.getRegistration(); reg.waiting.postMessage({ type: 'SKIP_WAITING' }); });
      const kAfter = await waitFor(async () => { const k = await cacheKeys(page); return k.includes('donomana-shell-' + idA) ? null : k; });
      check('U7 「更新する」のあと、古い版の事前キャッシュだけが消える', !!kAfter && kAfter.includes('donomana-shell-' + idB) && !kAfter.includes('donomana-shell-' + idA), kAfter);
      await ctx.close();
    } finally { await browser.close(); srv.s.close(); }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }

  // ================= B. ブラウザ(本体) =================
  const cur = await serve(ROOT); const base = BASE ? await serve(BASE) : null; const browser = await chromium.launch();
  try {
    const fd = await freshDeviceScenario(browser, cur.origin);
    const expectNames = ['donomana-shell-' + sw.buildId];
    check('B1 install後の事前キャッシュの名前は donomana-shell-<ビルドID>', fd.keys.includes(expectNames[0]) && !fd.keys.includes('donomana-shell-v1'), fd.keys);
    const required = sw.pilot.concat(sw.detail, sw.gen);
    check('B2 事前キャッシュに、対象ページ・詳細ページ・全スクリプト(これまで無かった28本を含む)が入っている', required.every(u => fd.shellUrls.includes(u)), required.filter(u => !fd.shellUrls.includes(u)));
    check('B3 「準備完了」の確認(CHECK_OFFLINE_READY)が true', fd.offlineReady && fd.offlineReady.offlineReady === true, fd.offlineReady);
    check('B4 訪問時キャッシュが空の新しい端末でも、オフラインで学習のきろくが開く', fd.nav === 200, fd.nav);
    check('B5 そのとき、同一サイトのスクリプトが1本も欠けない(これまで無かった28本を含む)', fd.missingJs.length === 0 && fd.bad.length === 0, { missing: fd.missingJs.slice(0, 5), failed: fd.bad.slice(0, 5) });
    const cl = await cleanupScenario(browser, cur.origin);
    check('B6 古い名前の事前キャッシュ(donomana-shell-v1 とほかのビルドID)が消える', cl.keys.length > 0 && !cl.keys.includes('donomana-shell-v1') && !cl.keys.includes('donomana-shell-deadbeef0000'), cl.keys);
    check('B7 現在の事前キャッシュは残る', cl.keys.includes('donomana-shell-' + sw.buildId), cl.keys);
    check('B8 訪問時キャッシュ(donomana-runtime-v1)の中身と、ほかのキャッシュ(other-app-cache)は消えない', cl.runtimeMarker === 'keep-donomana-runtime-v1' && cl.otherMarker === 'keep-other-app-cache', { runtime: cl.runtimeMarker, other: cl.otherMarker });
    // ---- 変更前で再現する(検出力) ----
    if (base) {
      const bsw = readSw(BASE);
      if (bsw.buildId) {
        // 変更前がビルドID方式(束Aの追加コミット前)の場合: index.html だけの変更でビルドIDが変わることを再現する
        const btmp = fs.mkdtempSync(path.join(os.tmpdir(), 'obAb-'));
        try {
          copyTree(BASE, btmp); gen(btmp); const bid0 = readSw(btmp).buildId;
          fs.appendFileSync(path.join(btmp, 'index.html'), '\n<!-- changelog-only change -->\n'); gen(btmp);
          check('[変更前] index.html だけを変えても、ビルドIDが変わる(更新表示が出てしまう)', readSw(btmp).buildId !== bid0, { bid0, after: readSw(btmp).buildId });
        } finally { fs.rmSync(btmp, { recursive: true, force: true }); }
      } else {
      const bf = await freshDeviceScenario(browser, base.origin);
      check('[変更前] 事前キャッシュの名前は donomana-shell-v1 の固定値', bf.keys.includes('donomana-shell-v1') && !bsw.buildId, bf.keys);
      check('[変更前] 事前キャッシュに、この28本が入っていない', !!bf.shellUrls.length && extra.every(u => !bf.shellUrls.includes(u)), bf.shellUrls.length);
      check('[変更前] 「準備完了」は true なのに、新しい端末のオフラインではスクリプトが28本欠ける', bf.offlineReady && bf.offlineReady.offlineReady === true && bf.missingJs.length === 28, { ready: bf.offlineReady, missing: bf.missingJs.length });
      }
    }
  } finally { await browser.close(); cur.s.close(); if (base) base.s.close(); }
  console.log('合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERROR ' + (e && e.stack || e)); process.exit(2); });
