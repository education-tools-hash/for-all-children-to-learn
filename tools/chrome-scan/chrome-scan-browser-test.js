// 周辺ボタン共通化 束4(走査候補の統一)のブラウザ確認(Chromium)。HTTPで配信して実行する。
// 39教材すべてで、走査候補(各教材の候補関数 buildScanItems の結果。関数のない教材は scannable / data-scan の付いた目印つき要素)について:
//   1. normal・thin の候補が変更前と同一(BASELINE_DIR 指定時)
//   2. hidden: 目印つき(data-donomana-chrome)の周辺ボタンが候補に1件も残らない。教材本体の候補は、normal の候補から周辺ボタンを除いたものと同一
//   3. 読み込み後に hidden へ切り替えても、起動時から hidden でも、同じ結果になる
//   4. hidden → normal に戻すと、候補が変更前の normal と同一に戻る(thin へ戻しても同一)
//   5. 走査の強調(scan-focus / scanning / scan-highlight)が、隠したボタンに残らず、戻した後にも残らない
//   6. kimochi-board: 静的な一覧 cards も同様に外れて、元の順に戻る
// 使い方: node tools/chrome-scan/chrome-scan-browser-test.js [配信するルート(省略時=リポジトリ)]
//   BASELINE_DIR=<変更前(main)のチェックアウト>  ONLY_APPS=a,b で教材を絞る。
// 自動の headless Chromium のみ(iPad Safari・Blue2 でのスイッチ走査の実機確認ではない)。失敗があれば exit 1。
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const BASE = process.env.BASELINE_DIR ? path.resolve(process.env.BASELINE_DIR) : null;
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps-data.json'), 'utf-8'));
const ALL = (Array.isArray(data) ? data : data.apps).map(a => a.filename).filter(f => fs.existsSync(path.join(ROOT, f + '.html')));
const APPS = ALL.filter(a => !process.env.ONLY_APPS || process.env.ONLY_APPS.split(',').includes(a));
const MIME = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
function serve(root) {
  return http.createServer((req, res) => {
    const p = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
}
let pass = 0, fail = 0;
const check = (l, ok, d) => { if (ok) pass++; else { fail++; console.log('  [FAIL] ' + l + (d !== undefined ? ' — ' + (typeof d === 'string' ? d : JSON.stringify(d)) : '')); } };
const KEY = 'donomana-a11y-chrome';
async function open(browser, origin, app, mode) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
  if (mode) await page.addInitScript(([k, m]) => { try { localStorage.setItem(k, m); } catch (e) {} }, [KEY, mode]);
  await page.goto(origin + '/' + app + '.html', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForTimeout(500);
  return { ctx, page };
}
// 走査候補: 候補関数(window.buildScanItems、または bosai-app の scan.buildScanItems)の結果。関数のない教材は null(DOMの属性で見る)
const cands = page => page.evaluate(() => {
  let fn = null;
  // 候補関数が引数を要る・値を返さない教材は、その教材の呼び方に合わせる
  if (typeof buildScanItems === 'function' && /directions-app/.test(location.pathname)) fn = () => { const s = document.querySelector('.screen.active'); return s ? buildScanItems(s) : []; };
  else if (typeof buildScanItems === 'function' && /gaze-keyboard/.test(location.pathname)) fn = () => { buildScanItems(); return scanItems; };
  else if (typeof buildScanItems === 'function') fn = () => buildScanItems();
  else if (typeof scan !== 'undefined' && scan && typeof scan.buildScanItems === 'function') fn = () => scan.buildScanItems();
  const sig = e => (e.id || e.tagName) + (e.closest && e.closest('[data-donomana-chrome]') ? '*' : '');
  const dom = [...document.querySelectorAll('[data-donomana-chrome]')].filter(e => e.classList.contains('scannable') || e.hasAttribute('data-scan')).map(e => e.id || e.tagName).sort();
  let items = null;
  if (fn) { try { items = Array.from(fn()).map(sig).sort(); } catch (e) { items = 'err'; } }
  return { items, dom };
});
const setMode = (page, m) => page.evaluate(x => window.donomanaChrome.setMode(x), m);
const unmark = a => Array.isArray(a) ? a.filter(s => !/\*$/.test(s)) : a;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
(async () => {
  const srv = serve(ROOT), bsrv = BASE ? serve(BASE) : null;
  await new Promise(r => srv.listen(0, r)); if (bsrv) await new Promise(r => bsrv.listen(0, r));
  const origin = 'http://127.0.0.1:' + srv.address().port, borigin = bsrv ? 'http://127.0.0.1:' + bsrv.address().port : null;
  const browser = await chromium.launch();
  let withFn = 0, noFn = 0, removedTotal = 0; const table = [];
  for (const app of APPS) {
    // 変更前の normal / thin
    let bN = null, bT = null;
    if (BASE) {
      let b = await open(browser, borigin, app); bN = await cands(b.page); await b.ctx.close();
      b = await open(browser, borigin, app, 'thin'); bT = await cands(b.page); await b.ctx.close();
    }
    // いまの normal(切り替えの基準)
    const { ctx, page } = await open(browser, origin, app);
    const N = await cands(page);
    const hasFn = N.items !== null;
    if (hasFn) withFn++; else noFn++;
    if (BASE) check(app + ': normal の走査候補が変更前と同じ', same(N.items, bN.items) && same(N.dom, bN.dom), { now: N, base: bN });
    check(app + ': normal の候補関数が動く', !hasFn || Array.isArray(N.items));
    // 強調クラスを周辺ボタンへ付けてから、読み込み後に hidden へ切り替え
    await page.evaluate(() => document.querySelectorAll('[data-donomana-chrome]').forEach(e => e.classList.add('scan-focus', 'scanning', 'scan-highlight')));
    await setMode(page, 'hidden'); await page.waitForTimeout(150);
    const H = await cands(page);
    const markedLeft = Array.isArray(H.items) ? H.items.filter(s => /\*$/.test(s)) : [];
    check(app + ': hidden(切り替え) — 目印つきの周辺ボタンが候補に残らない', markedLeft.length === 0 && H.dom.length === 0, { items: markedLeft, dom: H.dom });
    if (hasFn) check(app + ': hidden(切り替え) — 教材本体の候補は normal から周辺ボタンを除いたものと同一', same(H.items, unmark(N.items)), { hidden: H.items, expect: unmark(N.items) });
    const removed = hasFn ? N.items.length - H.items.length : 0; removedTotal += removed;
    const stale = await page.evaluate(() => [...document.querySelectorAll('[data-donomana-chrome]')].filter(e => e.classList.contains('scan-focus') || e.classList.contains('scanning') || e.classList.contains('scan-highlight')).map(e => e.id || e.tagName));
    check(app + ': hidden — 走査の強調が隠したボタンに残らない', stale.length === 0, stale);
    // thin へ戻す / normal へ戻す
    await setMode(page, 'thin'); await page.waitForTimeout(150);
    const T = await cands(page);
    check(app + ': hidden→thin で候補が戻る(thin の変更前と同一)', !BASE || (same(T.items, bT.items) && same(T.dom, bT.dom)), { now: T, base: bT });
    await setMode(page, 'hidden'); await page.waitForTimeout(100);
    await setMode(page, 'normal'); await page.waitForTimeout(150);
    const R = await cands(page);
    check(app + ': hidden→normal で候補が変更前の normal と同一に戻る', same(R.items, N.items) && same(R.dom, N.dom) && (!BASE || (same(R.items, bN.items) && same(R.dom, bN.dom))), { back: R, normal: N });
    const stale2 = await page.evaluate(() => [...document.querySelectorAll('[data-donomana-chrome]')].filter(e => e.classList.contains('scan-focus') || e.classList.contains('scanning') || e.classList.contains('scan-highlight')).map(e => e.id || e.tagName));
    check(app + ': 戻した後にも走査の強調が残っていない', stale2.length === 0, stale2);
    await ctx.close();
    // 起動時から hidden
    const h2 = await open(browser, origin, app, 'hidden');
    const H2 = await cands(h2.page);
    check(app + ': hidden(起動時から) — 周辺ボタンが候補に残らない・本体の候補は同一', (!Array.isArray(H2.items) || !H2.items.some(s => /\*$/.test(s))) && H2.dom.length === 0 && (!hasFn || same(H2.items, unmark(N.items))), { items: H2.items, expect: unmark(N.items), dom: H2.dom });
    if (app === 'kimochi-board') {
      const kc = await h2.page.evaluate(() => cards.map(c => c.id || c.className));
      check('kimochi-board: hidden — 静的な一覧 cards に周辺ボタンが残らない', !(await h2.page.evaluate(() => cards.some(c => c.closest('[data-donomana-chrome]')))), kc);
      await setMode(h2.page, 'normal'); await h2.page.waitForTimeout(150);
      const back = await h2.page.evaluate(() => cards.map(c => c.id || c.className));
      const nb = await (async () => { const n = await open(browser, origin, app); const r = await n.page.evaluate(() => cards.map(c => c.id || c.className)); await n.ctx.close(); return r; })();
      check('kimochi-board: normal に戻すと cards が元の順・元の中身に戻る', same(back, nb), { back, nb });
    }
    await h2.ctx.close();
    table.push([app, hasFn ? N.items.length : '-', removed]);
  }
  console.log('候補関数のある教材: ' + withFn + ' / 関数のない教材(DOM属性で確認): ' + noFn + ' / hidden で候補から外れた周辺ボタンの合計: ' + removedTotal);
  console.log('教材ごと(normal の候補数 / hidden で外れた数): ' + table.filter(r => r[2] > 0).map(r => r[0] + ' ' + r[1] + '/' + r[2]).join(', '));
  await browser.close(); srv.close(); if (bsrv) bsrv.close();
  console.log('合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})();
