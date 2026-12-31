// 周辺ボタン共通化 束5(設定UI「がめんの ボタン」・Esc 2秒長押し・すべてリセット)のブラウザ確認(Chromium)。HTTPで配信して実行する。
// 39教材すべてで:
//   1. 既定(ふつう)の見え方・走査候補が変更前と同一(BASELINE_DIR 指定時)
//   2. 設定パネルに「がめんの ボタン」があり、ふつう/うすく/かくす の3つが選べる(44px以上)。選ぶと保存される
//   3. うすく: 周辺ボタンが薄くなり(不透明度 0.45)、大きさ・位置は変わらない
//   4. かくす: 周辺ボタンが表示・Tab・走査候補から外れ、復元の印(26px)だけが残る。印は候補・Tabに入らない
//   5. 復元の印の2秒長押し・Escの2秒長押しで ふつう に戻る(1秒で離したら戻らない・Esc短押しでも戻らない)
//   6. すべてリセットで ふつう に戻り、保存も消える
//   7. 開き直し・別の教材でも同じ設定が保たれる
//   8. ロック信号(data-donomana-lock)があると、かくすの印に 🔒 が出る
//   9. 375px と 200%拡大(188px)で、設定パネルが画面からはみ出さない
// 使い方: node tools/chrome-ui/chrome-ui-browser-test.js [配信するルート(省略時=リポジトリ)]
//   BASELINE_DIR=<変更前(main)のチェックアウト>  ONLY_APPS=a,b で教材を絞る。
// 自動の headless Chromium のみ(iPad Safari・Blue2・長押しの感触の実機確認ではない)。失敗があれば exit 1。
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
const check = (l, ok, d) => { if (ok === true) pass++; else if (ok && typeof ok === 'object') { fail++; console.log('  [FAIL] ' + l + ' — ' + JSON.stringify(ok)); } else if (ok) pass++; else { fail++; console.log('  [FAIL] ' + l + (d !== undefined ? ' — ' + (typeof d === 'string' ? d : JSON.stringify(d)) : '')); } };
const KEY = 'donomana-a11y-chrome';
async function open(browser, origin, app, o) {
  o = o || {};
  const ctx = o.ctx || await browser.newContext({ viewport: { width: o.w || 1280, height: o.h || 800 } });
  const page = await ctx.newPage();
  await page.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
  if (o.mode) await page.addInitScript(([k, m]) => { try { if (!sessionStorage.getItem('__seeded')) { localStorage.setItem(k, m); sessionStorage.setItem('__seeded', '1'); } } catch (e) {} }, [KEY, o.mode]);
  await page.goto(origin + '/' + app + '.html', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForTimeout(500);
  return { ctx, page };
}
const chromeInfo = page => page.evaluate(() => [...document.querySelectorAll('[data-donomana-chrome]')].map(e => {
  const cs = getComputedStyle(e), r = e.getBoundingClientRect();
  return { id: e.id || e.tagName, display: cs.display, opacity: cs.opacity, w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top), inert: e.hasAttribute('inert'), sc: e.classList.contains('scannable') };
}));
const cands = page => page.evaluate(() => {
  let fn = null;
  if (typeof buildScanItems === 'function' && /directions-app/.test(location.pathname)) fn = () => { const s = document.querySelector('.screen.active'); return s ? buildScanItems(s) : []; };
  else if (typeof buildScanItems === 'function' && /gaze-keyboard/.test(location.pathname)) fn = () => { buildScanItems(); return scanItems; };
  else if (typeof buildScanItems === 'function') fn = () => buildScanItems();
  else if (typeof scan !== 'undefined' && scan && typeof scan.buildScanItems === 'function') fn = () => scan.buildScanItems();
  const sig = e => (e.id || e.tagName) + (e.closest && e.closest('[data-donomana-chrome]') ? '*' : '');
  let items = null;
  if (fn) { try { items = Array.from(fn()).map(sig).sort(); } catch (e) { items = 'err'; } }
  return { items, dom: [...document.querySelectorAll('[data-donomana-chrome]')].filter(e => e.classList.contains('scannable') || e.hasAttribute('data-scan')).map(e => e.id || e.tagName).sort() };
});
const mode = page => page.evaluate(() => document.documentElement.getAttribute('data-donomana-chrome-mode'));
const stored = page => page.evaluate(k => localStorage.getItem(k), KEY);
const openPanel = async page => { await page.click('#donomanaA11yBtn', { timeout: 5000 }); await page.waitForTimeout(150); };
const pick = async (page, m) => { await page.click('[data-a11y-chrome="' + m + '"]', { timeout: 5000 }); await page.waitForTimeout(200); };
async function markCenter(page) { return page.evaluate(() => { const r = document.getElementById('donomanaChromeMark').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); }
async function holdMark(page, ms) { const c = await markCenter(page); await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.waitForTimeout(ms); await page.mouse.up(); await page.waitForTimeout(250); }
// 位置(x,y)は、Tab の焦点移動で内側のスクロールがずれるため比較しない(大きさ・表示・濃さ・inert・候補で比べる)。設定パネルが開いていれば閉じてから測る
const hitPanel = page => page.evaluate(() => {
  // パネルの押せるボタンが、ほかの固定ボタン(右上の錠・全画面など)に隠されず、押せること(中でスクロールして届けば可)
  const p = document.getElementById('donomanaA11yPanel'), bad = [];
  [...p.querySelectorAll('button')].forEach(b => { b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!(t && (t === b || b.contains(t)))) bad.push((b.id || b.dataset.a11yContrast || b.dataset.a11yFont || b.dataset.a11yChrome || b.textContent.trim().slice(0, 8)) + ' <- ' + (t ? (t.id || t.tagName) : 'null')); });
  return bad;
});
async function sameAsDefault(page, N) { if (await page.evaluate(() => document.getElementById('donomanaA11yPanel').style.display === 'block')) { await page.keyboard.press('Escape'); await page.waitForTimeout(200); } const strip = a => a.map(x => Object.assign({}, x, { x: 0, y: 0 })); const i = strip(await chromeInfo(page)), c = await cands(page); const ok = same(i, strip(N.info)) && same(c, N.c); return ok ? true : { infoDiff: i.map((x, k) => same(x, strip(N.info)[k]) ? null : [x, strip(N.info)[k]]).filter(Boolean).slice(0, 2), cands: same(c, N.c) ? 'same' : [c, N.c] }; }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
async function tabReach(page, n) {
  await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); window.scrollTo(0, 0); });
  const hit = [];
  for (let i = 0; i < n; i++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate(() => { const a = document.activeElement; return a ? { id: a.id || '', chrome: !!(a.closest && a.closest('[data-donomana-chrome]')) } : null; });
    if (r && (r.chrome || r.id === 'donomanaChromeMark')) hit.push(r.id);
  }
  return hit;
}
async function runApp(browser, origin, borigin, app) {
  // ---- 1. 既定 ----
  let { ctx, page } = await open(browser, origin, app);
  const N = { info: await chromeInfo(page), c: await cands(page) };
  if (BASE) {
    const b = await open(browser, borigin, app); const B = { info: await chromeInfo(b.page), c: await cands(b.page) }; await b.ctx.close();
    check(app + ': 既定(ふつう)の周辺ボタンの見え方・大きさ・位置が変更前と同一', same(N.info, B.info), { now: N.info.slice(0, 3), base: B.info.slice(0, 3) });
    check(app + ': 既定(ふつう)の走査候補が変更前と同一', same(N.c, B.c), { now: N.c, base: B.c });
  }
  check(app + ': 既定は ふつう で、保存値は無い', (await mode(page)) === 'normal' && (await stored(page)) === null);
  // ---- 2. パネルの項目 ----
  await openPanel(page);
  const row = await page.evaluate(() => {
    const row = document.getElementById('donomanaChromeRow'), p = document.getElementById('donomanaA11yPanel');
    const bs = [...document.querySelectorAll('[data-a11y-chrome]')];
    return { has: !!row && row.textContent.includes('がめんの ボタン'), label: bs.map(b => b.dataset.a11yChrome + ':' + b.textContent.trim()), minH: Math.min(...bs.map(b => b.getBoundingClientRect().height)), inPanel: bs.every(b => p.contains(b)), sel: bs.filter(b => b.style.background.replace(/\s/g, '') === 'rgb(0,169,157)').map(b => b.dataset.a11yChrome) };
  });
  check(app + ': 設定パネルに「がめんの ボタン」の項目がある', row.has && row.inPanel, row);
  check(app + ': 3つの選択肢(ふつう/うすく/かくす)', same(row.label, ['normal:ふつう', 'thin:うすく', 'hidden:かくす']), row.label);
  check(app + ': パネルのボタンがほかの固定ボタンに隠されず押せる(1280x800)', (await hitPanel(page)).length === 0, await hitPanel(page));
  check(app + ': 選択肢が44px以上・初期の選択は ふつう', row.minH >= 44 && same(row.sel, ['normal']), { minH: row.minH, sel: row.sel });
  // ---- 3. うすく ----
  await pick(page, 'thin');
  // 歯車は、パネルが開いている間・ホバー・フォーカス中は濃さが戻る(束1の仕様)。閉じて、ポインタとフォーカスを外してから測る
  await page.keyboard.press('Escape'); await page.mouse.move(2, 2); await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur()); await page.waitForTimeout(350);
  const T = await chromeInfo(page);
  check(app + ': うすく — モードと保存', (await mode(page)) === 'thin' && (await stored(page)) === 'thin');
  check(app + ': うすく — 周辺ボタンの不透明度 0.45・表示は ふつう のまま', T.length === N.info.length && T.every((i, k) => Math.abs(parseFloat(i.opacity) - 0.45) < 0.02 && i.display === N.info[k].display), T.filter((i, k) => !(Math.abs(parseFloat(i.opacity) - 0.45) < 0.02 && i.display === N.info[k].display)).slice(0, 3));
  check(app + ': うすく — 大きさ・位置が ふつう と同一', same(T.map(i => [i.id, i.w, i.h, i.x, i.y]), N.info.map(i => [i.id, i.w, i.h, i.x, i.y])));
  check(app + ': うすく — 走査候補は ふつう と同一', same(await cands(page), N.c));
  // 歯車の選択状態の見せ方
  const selThin = await page.evaluate(() => [...document.querySelectorAll('[data-a11y-chrome]')].filter(b => b.style.background.replace(/\s/g, '') === 'rgb(0,169,157)').map(b => b.dataset.a11yChrome));
  check(app + ': うすく — 選択中の見せ方が うすく', same(selThin, ['thin']), selThin);
  // ---- 7a. すべてリセット(うすく→ふつう) ----
  await openPanel(page).catch(() => {});
  const panelOpen = await page.evaluate(() => document.getElementById('donomanaA11yPanel').style.display === 'block');
  if (!panelOpen) await openPanel(page);
  await page.click('#donomanaA11yReset'); await page.waitForTimeout(250);
  check(app + ': すべてリセット — ふつう に戻り、保存も消える', (await mode(page)) === 'normal' && (await stored(page)) === null, { m: await mode(page), s: await stored(page) });
  check(app + ': すべてリセット後の見え方・走査候補が 既定と同一', await sameAsDefault(page, N));
  // ---- 4. かくす ----
  if (!(await page.evaluate(() => document.getElementById('donomanaA11yPanel').style.display === 'block'))) await openPanel(page);
  await pick(page, 'hidden');
  check(app + ': かくす — モードと保存', (await mode(page)) === 'hidden' && (await stored(page)) === 'hidden');
  const H = await chromeInfo(page);
  check(app + ': かくす — 周辺ボタンがすべて表示されない', H.length === N.info.length && H.every(i => i.display === 'none'), H.filter(i => i.display !== 'none').map(i => i.id));
  const Hc = await cands(page);
  check(app + ': かくす — 走査候補に周辺ボタンが残らない', !(Array.isArray(Hc.items) && Hc.items.some(s => /\*$/.test(s))) && Hc.dom.length === 0, Hc);
  const mk = await page.evaluate(() => { const m = document.getElementById('donomanaChromeMark'); if (!m) return null; const r = m.getBoundingClientRect(), cs = getComputedStyle(m); return { w: Math.round(r.width), h: Math.round(r.height), op: parseFloat(cs.opacity), disp: cs.display, tag: m.tagName, sc: m.classList.contains('scannable') || m.hasAttribute('data-scan'), tab: m.tabIndex, inVp: r.right <= innerWidth && r.bottom <= innerHeight && r.left >= 0 && r.top >= 0 }; });
  check(app + ': かくす — 復元の印だけが残る(26px・薄い・候補でもTab対象でもない)', !!mk && mk.w === 26 && mk.h === 26 && mk.disp !== 'none' && mk.op <= 0.6 && !mk.sc && mk.tab === -1 && mk.inVp && mk.tag === 'DIV', mk);
  const panelHidden = await page.evaluate(() => getComputedStyle(document.getElementById('donomanaA11yPanel')).display === 'none');
  check(app + ': かくす — 設定パネルは閉じる(印の長押しで戻れる)', panelHidden);
  const reach = await tabReach(page, 60);
  check(app + ': かくす — Tabで周辺ボタン・印に届かない', reach.length === 0, reach);
  // ---- 8. ロック信号 ----
  await page.evaluate(() => document.documentElement.setAttribute('data-donomana-lock', 'on'));
  const lockc = await page.evaluate(() => getComputedStyle(document.getElementById('donomanaChromeMark'), '::after').content);
  check(app + ': ロック中は印に 🔒 が出る', /\uD83D\uDD12/.test(lockc), lockc);
  await page.evaluate(() => document.documentElement.removeAttribute('data-donomana-lock'));
  const lockc2 = await page.evaluate(() => getComputedStyle(document.getElementById('donomanaChromeMark'), '::after').content);
  check(app + ': ロックが外れると 🔒 は出ない', !/\uD83D\uDD12/.test(lockc2), lockc2);
  // ---- 7b. 開き直し・別の教材 ----
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(500);
  check(app + ': 開き直しても かくす が保たれる', (await mode(page)) === 'hidden' && same((await chromeInfo(page)).map(i => i.display), H.map(i => i.display)));
  const other = ALL.find(a => a !== app && a !== 'tyushi') || ALL[0];
  const o2 = await open(browser, origin, other, { ctx });
  check(app + ': 別の教材(' + other + ')でも かくす が同じ', (await mode(o2.page)) === 'hidden', await mode(o2.page));
  await o2.page.close();
  // ---- 5a. 印の短い長押し(1秒)では戻らない ----
  await holdMark(page, 1000);
  check(app + ': 印を1秒で離しても戻らない', (await mode(page)) === 'hidden');
  // ---- 5b. Esc 短押し・1秒 ----
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  check(app + ': Esc の短押しでは戻らない', (await mode(page)) === 'hidden');
  await page.keyboard.down('Escape'); await page.waitForTimeout(1000); await page.keyboard.up('Escape'); await page.waitForTimeout(250);
  check(app + ': Esc を1秒で離しても戻らない', (await mode(page)) === 'hidden');
  // ---- 5c. Esc 2秒長押し ----
  await page.keyboard.down('Escape'); await page.waitForTimeout(2300); await page.keyboard.up('Escape'); await page.waitForTimeout(300);
  check(app + ': Esc の2秒長押しで ふつう に戻る', (await mode(page)) === 'normal' && (await stored(page)) === 'normal', { m: await mode(page), s: await stored(page) });
  check(app + ': Esc で戻した後の見え方・走査候補が 既定と同一', await sameAsDefault(page, N));
  // ---- 5d. 印の2秒長押し ----
  await page.evaluate(k => window.donomanaChrome.setMode('hidden'), KEY); await page.waitForTimeout(200);
  await holdMark(page, 2300);
  check(app + ': 印の2秒長押しで ふつう に戻る', (await mode(page)) === 'normal' && (await stored(page)) === 'normal', await mode(page));
  check(app + ': 印で戻した後の見え方・走査候補が 既定と同一', await sameAsDefault(page, N));
  await ctx.close();
  // ---- 9. 狭い画面・200%拡大でパネルがはみ出さない ----
  for (const [w, h, tag] of [[375, 667, '375px'], [188, 420, '200%拡大(188px)']]) {
    const o = await open(browser, origin, app, { w, h });
    try {
      await openPanel(o.page);
      const g = await o.page.evaluate(() => { const p = document.getElementById('donomanaA11yPanel'), r = p.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), vw: innerWidth, vh: innerHeight, sw: p.scrollWidth, cw: p.clientWidth, rowIn: (() => { const q = document.getElementById('donomanaChromeRow').getBoundingClientRect(); return q.left >= r.left - 1 && q.right <= r.right + 1; })() }; });
      check(app + ' [' + tag + ']: パネルのボタンがほかの固定ボタンに隠されず押せる', (await hitPanel(o.page)).length === 0, await hitPanel(o.page));
      check(app + ' [' + tag + ']: 設定パネルが画面内に収まり、横にはみ出さない', g.l >= 0 && g.r <= g.vw && g.t >= 0 && g.b <= g.vh && g.sw <= g.cw + 1 && g.rowIn, g);
      if (w === 375) { // 文字を特大(画面ごと150%拡大)にしても、パネルが画面内で、押せる
        const reopen = async () => { if (!(await o.page.evaluate(() => document.getElementById('donomanaA11yPanel').style.display === 'block'))) { await o.page.click('#donomanaA11yBtn'); await o.page.waitForTimeout(200); } }; // 教材によっては、文字の大きさを変えるとパネルが閉じる(変更前から)。開き直して測る
        await o.page.click('[data-a11y-font="xlarge"]'); await o.page.waitForTimeout(200); await reopen();
        const gz = await o.page.evaluate(() => { const r = document.getElementById('donomanaA11yPanel').getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), vw: innerWidth, vh: innerHeight }; });
        check(app + ' [' + tag + ' 特大の文字]: 設定パネルが画面内に収まる', gz.l >= 0 && gz.r <= gz.vw && gz.t >= 0 && gz.b <= gz.vh, gz);
        check(app + ' [' + tag + ' 特大の文字]: パネルのボタンがほかの固定ボタンに隠されず押せる', (await hitPanel(o.page)).length === 0, await hitPanel(o.page));
        await reopen(); await o.page.click('[data-a11y-font="normal"]'); await o.page.waitForTimeout(150); await reopen();
      }
      await pick(o.page, 'hidden');
      const mg = await o.page.evaluate(() => { const r = document.getElementById('donomanaChromeMark').getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, vw: innerWidth, vh: innerHeight }; });
      check(app + ' [' + tag + ']: 復元の印が画面内にある', mg.l >= 0 && mg.r <= mg.vw && mg.t >= 0 && mg.b <= mg.vh, mg);
    } catch (e) { check(app + ' [' + tag + ']: パネル確認でエラー', false, String(e.message).slice(0, 120)); }
    await o.ctx.close();
  }
}
(async () => {
  const srv = serve(ROOT), bsrv = BASE ? serve(BASE) : null;
  await new Promise(r => srv.listen(0, r)); if (bsrv) await new Promise(r => bsrv.listen(0, r));
  const origin = 'http://127.0.0.1:' + srv.address().port, borigin = bsrv ? 'http://127.0.0.1:' + bsrv.address().port : null;
  const browser = await chromium.launch();
  const queue = APPS.slice();
  const worker = async () => { while (queue.length) { const app = queue.shift(); try { await runApp(browser, origin, borigin, app); } catch (e) { check(app + ': 実行エラー', false, String(e.message).slice(0, 200)); } } };
  await Promise.all([worker(), worker(), worker(), worker()]);
  await browser.close(); srv.close(); if (bsrv) bsrv.close();
  console.log('教材 ' + APPS.length + ' 本 / 合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})();
