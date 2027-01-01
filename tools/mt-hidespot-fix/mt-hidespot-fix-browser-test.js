// みーつけた: 隠れ場所ボタンが、設定画面・記録画面の操作を覆わない(Chromium、HTTPで配信して実行)。
//   乱数 0..0.99 を振って、Level1(7か所)・Level2・Level3 のすべての配置で、
//   設定ビュー(入口・先頭の設定)・記録ビュー(「せっていにもどる」など)の各操作の中心と四隅が、隠れ場所に覆われないことを確かめる。
//   遊び画面(設定を閉じているとき)では隠れ場所が見えて押せる(押すと発見になる)。
//   通常(1280x800) / 375px / 200%拡大(188px) の3条件。
// 使い方: BASELINE_DIR=<変更前> node tools/mt-hidespot-fix/mt-hidespot-fix-browser-test.js [配信するルート]
//   BASELINE_DIR を渡すと、同じ手順を変更前に走らせ、覆われる不具合が再現する(=検出力がある)ことを別枠で確認する。
// 自動の headless Chromium のみ(iPad Safari・実タッチの確認ではない)。失敗があれば exit 1。
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const BASE = process.env.BASELINE_DIR ? path.resolve(process.env.BASELINE_DIR) : null;
const MIME = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
function serve(root) {
  return new Promise(res => {
    const s = http.createServer((req, rs) => {
      const p = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
      if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { rs.writeHead(404); return rs.end(); }
      rs.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(rs);
    });
    s.listen(0, () => res({ s, origin: 'http://127.0.0.1:' + s.address().port }));
  });
}
let pass = 0, fail = 0;
const check = (l, ok, d) => { if (ok) pass++; else { fail++; console.log('  [FAIL] ' + l + (d !== undefined ? ' — ' + (typeof d === 'string' ? d : JSON.stringify(d)) : '')); } };
const VPS = [[1280, 800, '通常'], [375, 667, '375px'], [188, 420, '200%拡大(188px)']];
const RNDS = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.8, 0.9, 0.99];
// 各操作の中心と四隅(内側3px)のうち、隠れ場所が手前にある点の数を返す
const COVER = `(sel) => {
  const out = [];
  document.querySelectorAll(sel).forEach(e => {
    e.scrollIntoView({ block: 'center' });
    const q = e.getBoundingClientRect(); if (q.width === 0) return;
    const pts = [[q.x + q.width / 2, q.y + q.height / 2], [q.x + 3, q.y + 3], [q.right - 3, q.y + 3], [q.x + 3, q.bottom - 3], [q.right - 3, q.bottom - 3]];
    let n = 0; pts.forEach(([x, y]) => { if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return; const t = document.elementFromPoint(x, y); if (t && t.closest('.mt-hidespot')) n++; });
    if (n) out.push((e.id || e.className || e.tagName) + ':' + n);
  });
  return out;
}`;
async function sweep(browser, origin, w, h) {
  const res = { covered: [], combos: 0, recCovered: 0, setCovered: 0, minBackH: 1e9 };
  for (const lv of [1, 2, 3]) for (const rnd of RNDS) {
    const c = await browser.newContext({ viewport: { width: w, height: h } });
    const p = await c.newPage(); await p.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
    await p.addInitScript(v => { Math.random = () => v; }, rnd);
    await p.goto(origin + '/mitsukete-touch-app.html', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(350);
    await p.evaluate(l => { document.querySelector('.level-btn[data-level="' + l + '"]').click(); }, lv); await p.waitForTimeout(200);
    await p.evaluate(() => openSettings()); await p.waitForTimeout(200);
    const s = await p.evaluate(`(${COVER})('#settingsView button, #settingsView label.toggle, #recordViewBtn')`);
    await p.evaluate(() => document.getElementById('recordViewBtn').click()); await p.waitForTimeout(250);
    const r = await p.evaluate(`(${COVER})('#recordsView button')`);
    res.combos++; if (s.length) { res.setCovered++; res.covered.push({ lv, rnd, view: 'settings', s }); }
    if (r.length) { res.recCovered++; res.covered.push({ lv, rnd, view: 'records', r }); }
    const bh = await p.evaluate(() => document.getElementById('recordBackToSettingsBtn').getBoundingClientRect().height); res.minBackH = Math.min(res.minBackH, bh);
    await c.close();
  }
  return res;
}
async function play(browser, origin, w, h) {
  const out = [];
  for (const lv of [1, 2, 3]) {
    const c = await browser.newContext({ viewport: { width: w, height: h } });
    const p = await c.newPage(); await p.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
    await p.addInitScript(() => { Math.random = () => 0.8; });
    await p.goto(origin + '/mitsukete-touch-app.html', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(350);
    await p.evaluate(l => { document.querySelector('.level-btn[data-level="' + l + '"]').click(); }, lv); await p.waitForTimeout(200);
    const info = await p.evaluate(() => {
      const hs = [...document.querySelectorAll('#playArea .mt-hidespot')];
      return hs.map(e => { e.scrollIntoView({ block: 'center' }); const q = e.getBoundingClientRect(); const t = document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2); const cs = getComputedStyle(e);
        return { w: Math.round(q.width), h: Math.round(q.height), vis: cs.visibility === 'visible' && cs.display !== 'none' && +cs.opacity > 0, top: !!(t && t.closest('.mt-hidespot')), pos: e.className.match(/mt-pos-[a-z-]+/)[0] }; });
    });
    const sz = await p.evaluate(() => { const e = document.querySelector('#playArea .mt-hidespot'); const q = e.getBoundingClientRect(); const a = document.getElementById('playArea').getBoundingClientRect(); return { x: Math.round(q.x), y: Math.round(q.y - a.y), w: Math.round(q.width), h: Math.round(q.height) }; });
    out.push({ lv, info, sz });
    await c.close();
  }
  return out;
}
(async () => {
  const cur = await serve(ROOT); const base = BASE ? await serve(BASE) : null;
  const browser = await chromium.launch();
  const baseRes = {};
  for (const [w, h, tag] of VPS) {
    const T = '[' + tag + ']';
    const r = await sweep(browser, cur.origin, w, h);
    check(T + ' 設定・記録の操作が、どの乱数(Level1〜3の全配置)でも隠れ場所に覆われない(' + r.combos + '通り)', r.covered.length === 0, r.covered.slice(0, 4));
    check(T + ' 「せっていにもどる」の高さは44px以上のまま', r.minBackH >= 44, r.minBackH);
    const pl = await play(browser, cur.origin, w, h);
    pl.forEach(o => {
      check(T + ' 遊び画面 Level' + o.lv + ': 隠れ場所が見えて、中心が隠れ場所自身(押せる)', o.info.length > 0 && o.info.every(i => i.vis && i.top), o.info);
    });
    if (base) {
      const bp = await play(browser, base.origin, w, h);
      check(T + ' 遊び画面: 隠れ場所の大きさ・位置は変更前と同じ', JSON.stringify(pl.map(o => o.sz)) === JSON.stringify(bp.map(o => o.sz)), { now: pl.map(o => o.sz), base: bp.map(o => o.sz) });
      const b = await sweep(browser, base.origin, w, h); baseRes[tag] = b;
    }
  }
  if (base) {
    const n = (t) => baseRes[t].setCovered + baseRes[t].recCovered;
    check('[変更前] 通常幅: 隠れ場所が設定・記録の操作を覆う(再現=検出力がある)', n('通常') > 0, baseRes['通常'].covered.slice(0, 3));
    check('[変更前] 375px: 隠れ場所が設定・記録の操作を覆う(再現)', n('375px') > 0, baseRes['375px'].covered.slice(0, 3));
    check('[変更前] 200%拡大(188px): 覆われる(再現)', n('200%拡大(188px)') > 0, baseRes['200%拡大(188px)'].covered.slice(0, 3));
    console.log('  変更前の覆われた組み合わせ数(設定/記録): ' + Object.entries(baseRes).map(([k, v]) => k + '=' + v.setCovered + '/' + v.recCovered + ' of ' + v.combos).join(', '));
    // 乱数 0.8 固定で、記録画面の「せっていにもどる」中心が覆われる(元の問題の再現)
    const c = await browser.newContext({ viewport: { width: 1280, height: 800 } }); const p = await c.newPage();
    await p.route('**/*', r => r.request().url().startsWith(base.origin) ? r.continue() : r.abort());
    await p.addInitScript(() => { Math.random = () => 0.8; });
    await p.goto(base.origin + '/mitsukete-touch-app.html', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(350);
    await p.evaluate(() => { openSettings(); document.getElementById('recordViewBtn').click(); }); await p.waitForTimeout(250);
    const top = await p.evaluate(() => { const e = document.getElementById('recordBackToSettingsBtn'); e.scrollIntoView({ block: 'center' }); const q = e.getBoundingClientRect(); const t = document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2); return t.closest('.mt-hidespot') ? 'HIDESPOT' : t.id; });
    check('[変更前] 乱数0.8固定(Level1): 「せっていにもどる」の中心を隠れ場所が覆う(元の問題の再現)', top === 'HIDESPOT', top);
    await c.close();
  }
  // 現行: 乱数0.8固定で「せっていにもどる」を実際に押せて、設定へ戻る
  const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 } }); const p2 = await c2.newPage();
  await p2.route('**/*', r => r.request().url().startsWith(cur.origin) ? r.continue() : r.abort());
  await p2.addInitScript(() => { Math.random = () => 0.8; });
  await p2.goto(cur.origin + '/mitsukete-touch-app.html', { waitUntil: 'domcontentloaded' }); await p2.waitForTimeout(350);
  await p2.evaluate(() => { openSettings(); document.getElementById('recordViewBtn').click(); }); await p2.waitForTimeout(250);
  await p2.evaluate(() => document.getElementById('recordBackToSettingsBtn').scrollIntoView({ block: 'center' }));
  await p2.click('#recordBackToSettingsBtn', { timeout: 5000 }); await p2.waitForTimeout(250);
  check('乱数0.8固定(Level1): 「せっていにもどる」を実際にクリックでき、設定ビューへ戻る', await p2.evaluate(() => !document.getElementById('settingsView').hidden && document.getElementById('recordsView').hidden));
  await c2.close();
  await browser.close(); cur.s.close(); if (base) base.s.close();
  console.log('合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})();
