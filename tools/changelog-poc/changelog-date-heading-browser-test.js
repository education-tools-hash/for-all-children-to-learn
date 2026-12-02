// Real-browser (Playwright / Chromium) test for the top-page changelog "date heading once / badge once" display
// (Phase CHANGELOG-DATE-HEADING-1). Companion to changelog-group-browser-test.js.
//
// Usage (repository root, Node 20 + a globally available `playwright`):
//   node tools/changelog-poc/changelog-date-heading-browser-test.js
// It serves the repository on an ephemeral local port and exits non-zero on any failure.
//
// Every expected value is derived from MANUAL_CHANGELOG / generateChangelog (the real code, evaluated by
// changelog-test-helpers.js); nothing is a hard-coded count or date. The committed index.html (real data) and, for every
// data variation in helpers.VARIANTS, an in-memory index.html written by generate.js's own updateChangelog are checked.
//
// Rules under test (display only; generate.js and the CHANGELOG data are untouched):
//   - 「最新のお知らせ」 = the first 3 items as before, with one date heading (role=heading, aria-level 4) per run of the
//     same date; 「これまでの更新履歴」 = one date heading per date (never twice in a month);
//   - a date with 2+ items of one type: ONE badge on the date heading, none on the items;
//   - a date with mixed types, or a single item: no heading badge, every item keeps its own badge (as before);
//   - every detail toggle's arrow is aria-hidden; toggles open with Enter and close with Space; ids are unique;
//   - no horizontal overflow at 375 / 1280 px, also in high-contrast mode; no page errors.
// It also prints INFO lines (date headings, badges, heights) for before/after comparison; they are not assertions.
// SCOPE / HONESTY: Chromium on Linux. It is NOT an iPad Safari or VoiceOver result and must never be reported as one.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const H = require('./changelog-test-helpers');
const { ROOT, APPS } = H;

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.css': 'text/css' };
const LABEL = { new: '新規', update: '更新', fix: '修正', design: 'デザイン' };   // index.html labelForType

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('PASS - ' + name); }
  else { fail++; console.log('FAIL - ' + name + (detail !== undefined ? ' :: ' + detail : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = (x) => JSON.stringify(x);

let overrideIndex = null;
function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      if (p === '/index.html' && overrideIndex !== null) { res.writeHead(200, { 'content-type': TYPES['.html'] }); res.end(overrideIndex); return; }
      const f = path.join(ROOT, p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

// What the page shows for every date group under `rootSel`: heading date / badge, and each item's own badge.
const readGroups = (rootSel) => Array.from(document.querySelectorAll(rootSel + ' .changelog-date-group')).map((g) => {
  const hd = g.querySelector('.changelog-date-heading');
  const items = Array.from(g.querySelectorAll(':scope > .changelog-date-items > li'));
  return {
    date: hd.querySelector('.changelog-date').textContent,
    role: hd.getAttribute('role'), level: hd.getAttribute('aria-level'),
    headBadges: Array.from(hd.querySelectorAll('.changelog-badge')).map((b) => b.textContent),
    itemBadges: items.map((li) => { const b = li.querySelector(':scope > .changelog-badge'); return b ? b.textContent : null; }),
    itemDates: items.filter((li) => li.querySelector(':scope > .changelog-date')).length,
    h: Math.round(g.getBoundingClientRect().height)
  };
});

async function runVariant(browser, URL, variant) {
  const P = '[' + variant.name + '] ';
  const M = H.loadVariant(variant);
  const out = M.generateChangelog(APPS);
  overrideIndex = variant.delta === 0 ? null : M.buildIndexHtml(APPS);
  const fmt = (i) => M.formatDateJP(i.date);

  // expectations, all from the data
  const expFor = (items) => {
    const byDate = new Map();
    items.forEach((i) => { if (!byDate.has(i.date)) byDate.set(i.date, []); byDate.get(i.date).push(i); });
    return [...byDate.values()].map((a) => {
      const shared = a.length >= 2 && a.every((i) => i.type === a[0].type) ? a[0].type : null;
      return { date: fmt(a[0]), shared, items: a.length, headBadges: shared ? [LABEL[shared]] : [], itemBadges: a.map((i) => (shared ? null : LABEL[i.type])) };
    });
  };
  const latestExp = expFor(out.slice(0, 3));
  const histExp = expFor(out);
  ok(P + 'P1 the data has a date with 2+ items of one type, and a single-item date (so both rules are exercised)',
    histExp.some((g) => g.shared) && histExp.some((g) => g.items === 1), J({ shared: histExp.filter((g) => g.shared).length, single: histExp.filter((g) => g.items === 1).length }));

  for (const [w, h] of [[375, 812], [1280, 900]]) {
    const tag = P + w + 'px';
    const context = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|fonts\.g|googletagmanager|gtag/.test(m.text())) errors.push('console: ' + m.text()); });
    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await sleep(400);

    // ---- latest ----
    const latest = await page.evaluate(readGroups, '#changelogLatest');
    const latestItems = await page.evaluate(() => document.querySelectorAll('#changelogLatest .changelog-item').length);
    ok(tag + ' D1 最新のお知らせ still shows exactly the first 3 items', latestItems === Math.min(3, out.length), String(latestItems));
    ok(tag + ' D2 最新のお知らせ: one date heading per run of the same date, in data order: ' + latestExp.map((g) => g.date.replace(/^\d+年/, '')).join(', '),
      J(latest.map((g) => g.date)) === J(latestExp.map((g) => g.date)), J(latest.map((g) => g.date)));
    ok(tag + ' D3 the date headings are headings of level 4, and no item repeats a date', latest.every((g) => g.role === 'heading' && g.level === '4' && g.itemDates === 0), J(latest));
    ok(tag + ' D4 最新のお知らせ badges follow the rule (heading badge once for 2+ same-type items, else on each item)',
      J(latest.map((g) => [g.headBadges, g.itemBadges])) === J(latestExp.map((g) => [g.headBadges, g.itemBadges])), J(latest.map((g) => [g.headBadges, g.itemBadges])) + ' vs ' + J(latestExp.map((g) => [g.headBadges, g.itemBadges])));

    // ---- history ----
    await page.click('#changelogBtn'); await sleep(150);
    // open every month so every date group is laid out
    await page.evaluate(() => document.querySelectorAll('.changelog-month-body').forEach((b) => b.classList.add('open')));
    const hist = await page.evaluate(readGroups, '#changelogList');
    ok(tag + ' D5 これまでの更新履歴: one date heading per date, in data order (' + histExp.length + ' dates)', J(hist.map((g) => g.date)) === J(histExp.map((g) => g.date)), hist.length + ' vs ' + histExp.length);
    const dupDates = await page.evaluate(() => {
      let d = 0;
      document.querySelectorAll('#changelogList .changelog-month-body').forEach((m) => { const seen = {}; m.querySelectorAll('.changelog-date-heading .changelog-date').forEach((e) => { if (seen[e.textContent]) d++; seen[e.textContent] = 1; }); });
      return d;
    });
    ok(tag + ' D6 no date heading appears twice in the same month', dupDates === 0, String(dupDates));
    ok(tag + ' D7 history headings are level-4 headings and no item repeats a date', hist.every((g) => g.role === 'heading' && g.level === '4' && g.itemDates === 0));
    ok(tag + ' D8 history badges follow the rule: same-type 2+ -> one heading badge, no item badges; mixed or single -> item badges as before',
      J(hist.map((g) => [g.headBadges, g.itemBadges])) === J(histExp.map((g) => [g.headBadges, g.itemBadges])), 'mismatch');
    const sharedN = histExp.filter((g) => g.shared).length;
    ok(tag + ' D9 ' + sharedN + ' date(s) carry a heading badge; every mixed-type date and single-item date has none',
      hist.filter((g) => g.headBadges.length === 1).length === sharedN && hist.every((g, k) => histExp[k].shared || g.headBadges.length === 0));

    // ---- toggles / ids / overflow ----
    const t = await page.evaluate(() => {
      const arrows = Array.from(document.querySelectorAll('.changelog-detail-arrow'));
      const seen = {}; let dup = 0; document.querySelectorAll('[id]').forEach((e) => { if (seen[e.id]) dup++; seen[e.id] = 1; });
      return { arrows: arrows.length, hidden: arrows.filter((a) => a.getAttribute('aria-hidden') === 'true').length, dup, doc: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    ok(tag + ' D10 all ' + t.arrows + ' toggle arrows are aria-hidden', t.arrows > 0 && t.hidden === t.arrows, J(t));
    ok(tag + ' D11 ids are unique, and there is no horizontal overflow', t.dup === 0 && t.doc <= 0, J(t));
    // Enter opens / Space closes a plain detail toggle (the first one in 最新のお知らせ that is not a group)
    const handle = await page.evaluateHandle(() => document.querySelector('#changelogLatest .changelog-item.has-details:not(.is-group) .changelog-detail-toggle'));
    if (await page.evaluate((b) => !!b, handle)) {
      await handle.asElement().focus();
      await page.keyboard.press('Enter'); await sleep(80);
      const open = await page.evaluate((b) => ({ e: b.getAttribute('aria-expanded'), v: b.nextElementSibling.classList.contains('open') }), handle);
      await page.keyboard.press('Space'); await sleep(80);
      const shut = await page.evaluate((b) => ({ e: b.getAttribute('aria-expanded'), v: b.nextElementSibling.classList.contains('open') }), handle);
      ok(tag + ' D12 Enter opens and Space closes a detail toggle', open.e === 'true' && open.v && shut.e === 'false' && !shut.v, J({ open, shut }));
    } else console.log('INFO - ' + tag + ' no plain detail toggle among 最新のお知らせ for this data: D12 not run');
    await page.evaluate(() => document.body.classList.add('hc-mode')); await sleep(100);
    const hc = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
    ok(tag + ' D13 high contrast: no horizontal overflow', hc.doc <= 0, J(hc));
    ok(tag + ' D14 no page / console errors', errors.length === 0, errors.join('|'));

    if (variant.delta === 0) {
      const lat = await page.evaluate(() => Math.round(document.getElementById('changelogLatest').getBoundingClientRect().height));
      const heads = latest.length + hist.length;
      const badges = latest.reduce((s, g) => s + g.headBadges.length + g.itemBadges.filter(Boolean).length, 0);
      const histBadges = hist.reduce((s, g) => s + g.headBadges.length + g.itemBadges.filter(Boolean).length, 0);
      const first = hist[0];
      console.log('INFO - ' + tag + ' latest: height ' + lat + 'px, ' + latest.length + ' date heading(s), ' + latest.reduce((s, g) => s + g.headBadges.length + g.itemBadges.filter(Boolean).length, 0) + ' badge(s); history: ' + hist.length + ' date headings, ' + histBadges + ' badges; newest date group ' + first.date + ' = ' + first.h + 'px (' + heads + ' headings, ' + badges + ' latest badges)');
    }
    await context.close();
  }
}

(async () => {
  const srv = await startServer();
  const URL = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  for (const v of H.VARIANTS) await runVariant(browser, URL, v);
  await browser.close(); srv.close();
  console.log('\nvariants: ' + H.VARIANTS.map((v) => v.name).join(' / '));
  console.log('result: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('TEST HARNESS ERROR', e); process.exit(2); });
