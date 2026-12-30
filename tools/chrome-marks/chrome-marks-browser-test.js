// 周辺ボタン共通化 束3(独自ボタンへの目印とロック信号)のブラウザ確認(Chromium)。HTTPで配信して実行する。
// 確認する内容:
//   1. 目印の網羅: 39教材すべてで、周辺ボタン(全画面・ロック・ホーム・つかいかた)に data-donomana-chrome が付いている。
//      教材ごとの独自ボタン件数(EXPECT 表)と一致すること、機械判定で「目印の付いていない周辺ボタン」が 0 であること。
//   2. 既定(normal)の同一性(BASELINE_DIR 指定時): 目印つき要素の位置・大きさ・表示・不透明度、Tab順、走査候補が変更前と同じ
//   3. うすく: 独自ボタンの不透明度 0.45(焦点を外した状態)・位置は既定と同一
//   4. かくす: 独自ボタンは display:none・inert・scannable/data-scan なし・Tabに届かない。印の2秒長押しで normal に戻り既定と同一
//   5. ロック信号: <html data-donomana-lock="on"> が、ロック中だけ付く(共通ロック・独自ロック4教材・time-timer の設定ロック)。
//      入り・切り・再読み込みで状態と一致する。
// 使い方: node tools/chrome-marks/chrome-marks-browser-test.js [配信するルート(省略時=リポジトリ)]
//   BASELINE_DIR=<変更前(main)のチェックアウト> で 2 を有効にする。ONLY_APPS=a,b で教材を絞る。
// 自動の headless Chromium のみ(iPad Safari・VoiceOver・Blue2・Tobii の実機確認ではない)。失敗があれば exit 1。
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const BASE = process.env.BASELINE_DIR ? path.resolve(process.env.BASELINE_DIR) : null;
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps-data.json'), 'utf-8'));
const list = Array.isArray(data) ? data : data.apps;
const ALL = list.map(a => a.filename).filter(f => fs.existsSync(path.join(ROOT, f + '.html')));
const APPS = ALL.filter(a => !process.env.ONLY_APPS || process.env.ONLY_APPS.split(',').includes(a));
// 教材ごとの「独自ボタン」の目印の件数(共通部品 #donomana* は含めない)。実装の対象一覧。
const EXPECT = {
  'hiragana-learn': { fs: 1, help: 1 }, 'katakana-app': { fs: 1, help: 1 }, 'timetable-app': { fs: 1, help: 1 }, 'matching-app': { fs: 1 }, 'suji-manabou': { fs: 1 },
  'shiritori2': { fs: 1 }, 'register-app': { fs: 1, help: 1 }, 'schedule-app': { fs: 2, help: 1 },
  'sugoroku-app': { fs: 2, lock: 1, help: 2 }, 'tyushi': { fs: 1, lock: 1, help: 1 }, 'cup_game': { fs: 1 },
  'sst-app': { fs: 1, lock: 1, help: 1 }, 'drawing-app': { fs: 3, help: 1 }, 'directions-app': { fs: 16, help: 1 },
  'gaze-keyboard': { fs: 1, help: 1 }, 'mogura-tataki': { fs: 1, help: 2 }, 'ongaku-app': { fs: 1 },
  'scratch-app': { fs: 1, lock: 1, home: 1, help: 1 }, 'time-timer': { lock: 1, help: 1 },
  'nazori-app': { help: 1 }, 'nazorin-print': { help: 1 }, 'okane-app': { help: 1 }, 'yomikaki-app': { help: 1 },
  'kimochi-board': { help: 1 }, 'slideshow-sakusei': { help: 1 }, 'kyou-no-kiroku': { help: 1 }
};
// 独自ロック(ロック信号を確かめる)
const OWN_LOCK = { 'sugoroku-app': '#lockbtn', 'tyushi': '#lock-btn', 'sst-app': '#hdr-lock-btn', 'scratch-app': '#lockBtn' };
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
async function open(browser, origin, app, { mode, vp, init } = {}) {
  const ctx = await browser.newContext({ viewport: vp || { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => {}));
  await page.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
  await page.addInitScript(([k, m, i]) => { try { if (m) localStorage.setItem(k, m); if (i) for (const [a, b] of Object.entries(i)) localStorage.setItem(a, b); } catch (e) {} }, [KEY, mode || null, init || null]);
  await page.goto(origin + '/' + app + '.html', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForTimeout(450);
  return { ctx, page };
}
// 目印つきの独自ボタン(#donomana* ではないもの)。DOM上の位置(nth-child の道筋)で変更前と対応づける。
const indep = page => page.evaluate(() => {
  const path = e => { const a = []; while (e && e !== document.documentElement) { const p = e.parentElement; a.unshift(e.tagName + ':' + (p ? [...p.children].indexOf(e) : 0)); e = p; } return a.join('>'); };
  return [...document.querySelectorAll('[data-donomana-chrome]')].filter(e => !/^donomana/.test(e.id)).map(e => ({ path: path(e), id: e.id, kind: e.getAttribute('data-donomana-chrome') }));
});
const probe = (page, paths) => page.evaluate(ps => ps.map(p => {
  let e = document.documentElement;
  for (const seg of p.split('>')) { const [t, i] = seg.split(':'); e = e && e.children[+i]; if (!e || e.tagName !== t) { e = null; break; } }
  if (!e) return null;
  const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
  return { x: Math.round(r.left * 10) / 10, y: Math.round(r.top * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, display: cs.display, opacity: cs.opacity, inert: e.hasAttribute('inert'), scannable: e.classList.contains('scannable'), scan: e.getAttribute('data-scan'), focused: document.activeElement === e };
}), paths);
async function tabSeq(page, n) {
  await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); window.scrollTo(0, 0); });
  const seq = [];
  for (let i = 0; i < n; i++) { await page.keyboard.press('Tab'); seq.push(await page.evaluate(() => { const a = document.activeElement; if (!a || a === document.body) return 'body'; return (a.hasAttribute('data-donomana-chrome') ? '*' : '') + (a.id || a.tagName); })); }
  return seq;
}
const scanIds = page => page.evaluate(() => { if (typeof buildScanItems !== 'function') return null; try { return buildScanItems().map(e => (e.id || e.tagName) + (e.hasAttribute('data-donomana-chrome') ? '*' : '')).sort(); } catch (e) { return 'err'; } });
const lockSig = page => page.evaluate(() => document.documentElement.getAttribute('data-donomana-lock'));
// 機械判定: 周辺ボタンらしい要素(全画面・ロック・ホーム・つかいかた)で目印がないもの
const unmarked = page => page.evaluate(() => {
  const out = [];
  const els = [...document.querySelectorAll('button, a[href], [role=button]')];
  for (const e of els) {
    if (e.hasAttribute('data-donomana-chrome')) continue;
    if (e.closest('[data-donomana-chrome]')) continue;
    if (e.closest('[role=dialog],[aria-modal="true"],.modal,.modal-overlay,.modal-backdrop,.overlay,footer')) continue; // 開いた先の中身・フッターの出典リンクは周辺ボタンではない
    const id = e.id || '', oc = e.getAttribute('onclick') || '', al = e.getAttribute('aria-label') || '', ti = e.getAttribute('title') || '';
    const tx = (e.textContent || '').replace(/\s+/g, '').slice(0, 20), href = e.getAttribute('href') || '';
    const all = id + ' ' + oc + ' ' + al + ' ' + ti;
    let kind = null;
    if (/fullscreen|toggleFS|toggleFullscreen|fs-btn|fs-exit|btnFS|fsBtn|全画面|ぜんがめん|ぜんぶにひろげる/i.test(all) || /^[⛶⊡]/.test(tx)) kind = 'fs';
    else if (/^(lockbtn|lock-btn|lockBtn|hdr-lock-btn|lockToggleBtn|donomanaLockBtn)$/.test(id)) kind = 'lock';
    else if (e.tagName === 'A' && /^(https:\/\/donomana\.jp\/?|\/|index\.html|\.\.\/?|\.\/)$/.test(href)) kind = 'home';
    else if (/つかいかた|使い方|使いかた/.test(al + ti + tx) && !/とじる|閉じる|はじめる|SSTクイズ/.test(tx)) kind = 'help';
    if (kind) out.push(kind + ':' + (id || tx || oc.slice(0, 20)));
  }
  return out;
});
(async () => {
  const srv = serve(ROOT), bsrv = BASE ? serve(BASE) : null;
  await new Promise(r => srv.listen(0, r)); if (bsrv) await new Promise(r => bsrv.listen(0, r));
  const origin = 'http://127.0.0.1:' + srv.address().port, borigin = bsrv ? 'http://127.0.0.1:' + bsrv.address().port : null;
  const browser = await chromium.launch();
  const tot = { fs: 0, lock: 0, home: 0, help: 0 }; let apps_with = 0;
  for (const app of APPS) {
    const exp = EXPECT[app] || {};
    const { ctx, page } = await open(browser, origin, app);
    const ind = await indep(page);
    const cnt = { fs: 0, lock: 0, home: 0, help: 0 }; ind.forEach(i => { if (cnt[i.kind] !== undefined) cnt[i.kind]++; else cnt[i.kind] = 1; });
    for (const k of ['fs', 'lock', 'home', 'help']) check(app + ': 独自ボタンの目印 ' + k + ' 件数', cnt[k] === (exp[k] || 0), { now: cnt[k], expect: exp[k] || 0 });
    for (const k of Object.keys(cnt)) if (tot[k] !== undefined) tot[k] += cnt[k];
    if (ind.length) apps_with++;
    const um = await unmarked(page);
    check(app + ': 目印のない周辺ボタンが残っていない', um.length === 0, um);
    // 変更前との既定の同一性
    const paths = ind.map(i => i.path);
    const nowP = paths.length ? await probe(page, paths) : [];
    let baseTab = null, baseScan = null, baseP = null, bctx = null;
    const nowTab = await tabSeq(page, 24); const nowScan = await scanIds(page);
    await ctx.close();
    if (BASE) {
      const b = await open(browser, borigin, app); bctx = b.ctx;
      baseP = paths.length ? await probe(b.page, paths) : [];
      baseTab = await tabSeq(b.page, 24); baseScan = await scanIds(b.page);
      await bctx.close();
      const strip = a => a && Array.isArray(a) ? a.map(s => String(s).replace(/^\*/, '').replace(/\*$/, '')) : a;
      // 見え方(位置・大きさ・表示・不透明度)は同じ。ただし起動時に焦点が当たる要素は、変更前後とも同条件。
      check(app + ': 既定の位置・大きさ・表示が変更前と同じ', JSON.stringify(nowP.map(p => p && ({ ...p, focused: 0 }))) === JSON.stringify(baseP.map(p => p && ({ ...p, focused: 0 }))), { now: nowP.filter((p, i) => JSON.stringify(p) !== JSON.stringify(baseP[i])).slice(0, 2), base: baseP.filter((p, i) => JSON.stringify(p) !== JSON.stringify(nowP[i])).slice(0, 2) });
      const randomTabs = new Set(['miru-hirogaru', 'mitsukete-touch-app']);
      if (!randomTabs.has(app)) check(app + ': 既定のTab順が変更前と同じ', JSON.stringify(strip(nowTab)) === JSON.stringify(strip(baseTab)), { now: nowTab, base: baseTab });
      check(app + ': 既定の走査候補が変更前と同じ', JSON.stringify(strip(nowScan)) === JSON.stringify(strip(baseScan)), { now: nowScan, base: baseScan });
    }
    if (!paths.length) continue;
    // うすく
    { const t = await open(browser, origin, app, { mode: 'thin' });
      await t.page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
      const p = await probe(t.page, paths);
      const vis = p.map((q, i) => ({ q, i })).filter(o => o.q && nowP[o.i] && nowP[o.i].display !== 'none' && nowP[o.i].w > 0);
      check(app + ': うすく — 独自ボタンの不透明度 0.45', vis.every(o => Math.abs(parseFloat(o.q.opacity) - 0.45) < 0.01), vis.map(o => o.q.opacity));
      check(app + ': うすく — 位置・大きさは既定と同じ', vis.every(o => o.q.x === nowP[o.i].x && o.q.y === nowP[o.i].y && o.q.w === nowP[o.i].w && o.q.h === nowP[o.i].h), vis.filter(o => o.q.x !== nowP[o.i].x || o.q.y !== nowP[o.i].y || o.q.w !== nowP[o.i].w).slice(0, 2));
      await t.ctx.close(); }
    // かくす → 長押しで戻す
    { let h = await open(browser, origin, app, { mode: 'hidden' });
      const p = await probe(h.page, paths);
      check(app + ': かくす — 独自ボタンは display:none・inert・scannable/data-scan なし', p.every(q => q && q.display === 'none' && q.inert && !q.scannable && q.scan === null), p.filter(q => !(q && q.display === 'none' && q.inert && !q.scannable && q.scan === null)).slice(0, 3));
      const seq = await tabSeq(h.page, 40);
      check(app + ': かくす — Tabで目印つきボタンに届かない', !seq.some(s => s[0] === '*'), seq.filter(s => s[0] === '*'));
      const sc = await scanIds(h.page);
      if (Array.isArray(sc) && sc.some(s => /\*$/.test(s))) console.log('  [info] ' + app + ': かくす中も走査候補に残る(束4で統一): ' + sc.filter(s => /\*$/.test(s)).join(','));
      await h.ctx.close();
      h = await open(browser, origin, app, { mode: 'hidden' }); // Tab操作で内側のスクロールが動くので、長押し確認は開き直した画面で行う
      const m = await h.page.$('#donomanaChromeMark');
      check(app + ': かくす — 復元の印がある', !!m);
      if (m) {
        const bb = await m.boundingBox();
        await h.page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await h.page.mouse.down(); await h.page.waitForTimeout(2300); await h.page.mouse.up();
        await h.page.waitForTimeout(250);
        const mode = await h.page.evaluate(() => document.documentElement.getAttribute('data-donomana-chrome-mode'));
        check(app + ': 印の2秒長押しで normal に戻る', mode === 'normal', mode);
        await h.page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); window.scrollTo(0, 0); }); // Tab操作でずれた表示位置(スクロール)を戻してから測る
        const q = await probe(h.page, paths);
        check(app + ': 戻した後の位置・表示が既定と同じ', q.every((z, i) => z && nowP[i] && z.x === nowP[i].x && z.y === nowP[i].y && z.w === nowP[i].w && z.display === nowP[i].display && z.inert === nowP[i].inert), q.map((z, i) => ({ now: nowP[i], restored: z })).filter(o => !(o.restored && o.now && o.restored.x === o.now.x && o.restored.y === o.now.y && o.restored.w === o.now.w && o.restored.display === o.now.display && o.restored.inert === o.now.inert)).slice(0, 2));
      }
      await h.ctx.close(); }
  }
  console.log('目印の件数(独自ボタン): ' + JSON.stringify(tot) + ' / 独自ボタンのある教材: ' + apps_with + ' / 対象 ' + APPS.length + ' 教材');

  // ロック信号
  const clickSel = (page, s) => page.evaluate(sel => document.querySelector(sel).click(), s);
  for (const app of APPS) {
    const { ctx, page } = await open(browser, origin, app);
    check(app + ': ロック信号 — 読み込み直後はなし', (await lockSig(page)) === null);
    if (await page.$('#donomanaLockBtn')) {
      await clickSel(page, '#donomanaLockBtn');
      check(app + ': ロック信号 — 共通ロックで on', (await lockSig(page)) === 'on');
      const lbl = await page.evaluate(() => document.getElementById('donomanaLockBtn').textContent);
      check(app + ': ロック信号 — ボタンの表示(🔒)と一致', lbl === '🔒', lbl);
      await clickSel(page, '#donomanaLockBtn');
      check(app + ': ロック信号 — 共通ロック解除でなし', (await lockSig(page)) === null);
      await clickSel(page, '#donomanaLockBtn');
      await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(400);
      check(app + ': ロック信号 — ロック中に再読み込み後は(ロックも解けるので)なし', (await lockSig(page)) === null);
    }
    if (OWN_LOCK[app]) {
      const s = OWN_LOCK[app];
      await clickSel(page, s);
      check(app + ': ロック信号 — 独自ロックで on', (await lockSig(page)) === 'on');
      await clickSel(page, s);
      check(app + ': ロック信号 — 独自ロック解除でなし', (await lockSig(page)) === null);
      await clickSel(page, s);
      check(app + ': ロック信号 — 再ロックで on', (await lockSig(page)) === 'on');
      await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(400);
      check(app + ': ロック信号 — 独自ロック中に再読み込み後はなし', (await lockSig(page)) === null);
    }
    await ctx.close();
  }
  if (!process.env.ONLY_APPS || process.env.ONLY_APPS.split(',').includes('time-timer')) {
    const { ctx, page } = await open(browser, origin, 'time-timer', { init: { tt_pin: '1234' } });
    check('time-timer: ロック信号 — 読み込み直後はなし', (await lockSig(page)) === null);
    await clickSel(page, '#lockToggleBtn'); await page.waitForTimeout(300);
    await page.evaluate(() => [...document.querySelectorAll('#lockActionModal button')].find(b => /ロックする/.test(b.textContent) && b.classList.contains('primary')).click());
    await page.waitForTimeout(300);
    check('time-timer: ロック信号 — 設定ロックで on', (await lockSig(page)) === 'on');
    check('time-timer: 設定ロック — body.locked と一致', await page.evaluate(() => document.body.classList.contains('locked')));
    await clickSel(page, '#lockToggleBtn'); await page.waitForTimeout(300);
    for (const d of '1234') await page.evaluate(c => [...document.querySelectorAll('#unlockKeypad button')].find(b => b.textContent.trim() === c).click(), d);
    await page.waitForTimeout(400);
    check('time-timer: ロック信号 — PIN解除でなし', (await lockSig(page)) === null);
    check('time-timer: 設定ロック — body.locked が外れている', await page.evaluate(() => !document.body.classList.contains('locked')));
    await ctx.close();
  }
  await browser.close(); srv.close(); if (bsrv) bsrv.close();
  console.log('合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})();
