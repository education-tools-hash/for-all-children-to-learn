// apple-design 監査の残り候補(なぞり書き・かたちをあわせよう)の直し。Chromium、HTTPで配信して実行。
//  なぞり書き  A. マウスで枠の外へ出ても線が切れない(押したまま戻ると続きを描く。枠の外で離したら終える)
//              B. タッチの取り消し(touchcancel)で線が止まったままにならない。あとから触れた指が、線を途切れさせない
//              C. 的は44px以上(ページ送り・見本の文字・色)。375px/200%拡大(188px)で横にはみ出さない・的どうしが重ならない
//              D. 「うごきを すくなく」の設定(既定はオフ=これまでどおり)
//  かたち      E. 正解・不正解の待ち時間の途中でも、文字を最低限見せ、読み上げが終わっていれば、次の操作(タップ・つかむ)を受け付ける。
//                 読み上げ中・最後の1つのあとの待ちは、これまでどおり待つ。操作がなければ待ち時間は変わらない(ゆっくりは1.4倍のまま)
//              F. 選んだあとに画面を作り直しても、フォーカスが同じ形・的に残る
// 使い方: BASELINE_DIR=<変更前> node tools/apple-design-fix-2/apple-design-fix-2-browser-test.js [配信するルート]
//   BASELINE_DIR を渡すと、同じ手順を変更前に走らせ、各候補が変更前で再現する(=検出力がある)ことを別枠で確認する。
// 自動の headless Chromium のみ(iPad Safari・実タッチ・VoiceOver・スイッチ・視線入力の確認ではない)。失敗があれば exit 1。
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const BASE = process.env.BASELINE_DIR ? path.resolve(process.env.BASELINE_DIR) : null;
const MIME = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
function serve(root) {
  return new Promise(res => {
    const s = http.createServer((req, rs) => {
      const p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
      if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { rs.writeHead(404); return rs.end(); }
      rs.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(rs);
    });
    s.listen(0, () => res({ s, origin: 'http://127.0.0.1:' + s.address().port }));
  });
}
let pass = 0, fail = 0;
const check = (l, ok, d) => { if (ok) pass++; else { fail++; console.log('  [FAIL] ' + l + (d !== undefined ? ' — ' + (typeof d === 'string' ? d : JSON.stringify(d)) : '')); } };
async function open(browser, origin, file, w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true });
  const page = await ctx.newPage();
  await page.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
  await page.goto(origin + '/' + file, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForTimeout(500);
  return { ctx, page };
}
// ---------- なぞり書き ----------
const PIX = (x0, y0, x1, y1) => `(() => { const c = document.getElementById('drawCanvas'); const d = c.getContext('2d').getImageData(${x0}, ${y0}, ${x1 - x0}, ${y1 - y0}).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; })()`;
async function nazoriDraw(browser, origin) {
  const { ctx, page } = await open(browser, origin, 'nazori-app.html', 1024, 768);
  await page.evaluate(() => { document.querySelector('.tab[data-tab="practice"]').click(); });
  await page.waitForTimeout(200);
  await page.evaluate(() => { document.getElementById('startPracticeBtn').click(); });
  await page.waitForTimeout(500);
  await page.evaluate(() => document.getElementById('drawCanvas').scrollIntoView({ block: 'center' }));
  const box = await page.evaluate(() => { const q = document.getElementById('drawCanvas').getBoundingClientRect(); const c = document.getElementById('drawCanvas'); return { x: q.x, y: q.y, w: q.width, h: q.height, cw: c.width, ch: c.height }; });
  const r = { box };
  const P = (fx, fy) => [box.x + box.w * fx, box.y + box.h * fy];
  const clear = () => page.evaluate(() => { const c = document.getElementById('drawCanvas'); c.getContext('2d').clearRect(0, 0, c.width, c.height); S.isDrawing = false; S.activeCanvas = null; });
  const region = (fx0, fy0, fx1, fy1) => page.evaluate(PIX(Math.round(box.cw * fx0), Math.round(box.ch * fy0), Math.round(box.cw * fx1), Math.round(box.ch * fy1)));
  // A1. 押したまま枠の外へ出て、戻ってくる
  await clear();
  await page.mouse.move(...P(0.2, 0.3)); await page.mouse.down();
  await page.mouse.move(...P(0.35, 0.3), { steps: 4 });
  await page.mouse.move(box.x + box.w + 70, box.y + box.h * 0.5, { steps: 6 });
  r.outDrawing = await page.evaluate(() => S.isDrawing);
  await page.mouse.move(...P(0.65, 0.72), { steps: 5 });
  await page.mouse.move(...P(0.85, 0.72), { steps: 5 });
  r.reentryPixels = await region(0.6, 0.6, 0.9, 0.85);
  await page.mouse.up();
  r.afterUp = await page.evaluate(() => S.isDrawing);
  // A2. 枠の外で離す → 終わる。戻ってきても描かない
  await clear();
  await page.mouse.move(...P(0.2, 0.3)); await page.mouse.down();
  await page.mouse.move(...P(0.3, 0.3), { steps: 3 });
  await page.mouse.move(box.x + box.w + 70, box.y + box.h * 0.5, { steps: 5 });
  await page.mouse.up();
  r.afterOutsideUp = await page.evaluate(() => S.isDrawing);
  await page.mouse.move(...P(0.65, 0.72), { steps: 4 }); await page.mouse.move(...P(0.85, 0.72), { steps: 4 });
  r.drawnAfterOutsideUp = await region(0.6, 0.6, 0.9, 0.85);
  r.afterReenter = await page.evaluate(() => S.isDrawing);
  // A3. ふつうの1本(枠の中だけ)は、これまでどおり描けて、離すと終わる
  await clear();
  await page.mouse.move(...P(0.3, 0.4)); await page.mouse.down(); await page.mouse.move(...P(0.6, 0.4), { steps: 6 }); await page.mouse.up();
  r.plain = await region(0.3, 0.35, 0.6, 0.45); r.plainEnd = await page.evaluate(() => S.isDrawing);
  // B1. touchcancel
  const cdp = await ctx.newCDPSession(page);
  const tp = (id, fx, fy) => { const [x, y] = P(fx, fy); return { x, y, id }; };
  await clear();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [tp(1, 0.2, 0.3)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [tp(1, 0.4, 0.3)] });
  r.touchDrawing = await page.evaluate(() => S.isDrawing);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await page.waitForTimeout(50);
  r.afterCancel = await page.evaluate(() => S.isDrawing);
  // B2. 2本目の指: 1本目で描いている間に触れて離しても、線は途切れない。2本目では描かない(合成タッチイベントで、指ごとの開始・移動・終了を正確に送る)
  await clear();
  const send = (type, pts, changed) => page.evaluate(([type, pts, changed]) => {
    const c = document.getElementById('drawCanvas'), q = c.getBoundingClientRect();
    const mk = p => new Touch({ identifier: p.id, target: c, clientX: q.x + q.width * p.fx, clientY: q.y + q.height * p.fy });
    c.dispatchEvent(new TouchEvent(type, { touches: pts.map(mk), changedTouches: changed.map(mk), targetTouches: pts.map(mk), bubbles: true, cancelable: true }));
  }, [type, pts, changed]);
  const f1 = (fx, fy) => ({ id: 1, fx, fy }), f2 = (fx, fy) => ({ id: 2, fx, fy });
  await send('touchstart', [f1(0.2, 0.3)], [f1(0.2, 0.3)]);
  await send('touchmove', [f1(0.3, 0.3)], [f1(0.3, 0.3)]);
  await send('touchstart', [f1(0.3, 0.3), f2(0.7, 0.8)], [f2(0.7, 0.8)]);
  await send('touchmove', [f1(0.35, 0.3), f2(0.75, 0.8)], [f1(0.35, 0.3), f2(0.75, 0.8)]);
  await send('touchend', [f1(0.35, 0.3)], [f2(0.75, 0.8)]);      // 2本目だけ離れる
  r.afterSecondUp = await page.evaluate(() => S.isDrawing);
  await send('touchmove', [f1(0.5, 0.3)], [f1(0.5, 0.3)]);
  await send('touchmove', [f1(0.6, 0.3)], [f1(0.6, 0.3)]);
  r.firstAfterSecond = await region(0.4, 0.25, 0.62, 0.35);
  r.secondFinger = await region(0.66, 0.74, 0.84, 0.86);
  await send('touchend', [], [f1(0.6, 0.3)]);
  r.afterFirstUp = await page.evaluate(() => S.isDrawing);
  await ctx.close();
  return r;
}
const RECT = `(sel) => [...document.querySelectorAll(sel)].filter(e => { const q = e.getBoundingClientRect(); return q.width > 0 && q.height > 0; }).map(e => { const q = e.getBoundingClientRect(); return [Math.round(q.x * 10) / 10, Math.round(q.y * 10) / 10, Math.round(q.width * 10) / 10, Math.round(q.height * 10) / 10]; })`;
async function nazoriSizes(browser, origin, w, h) {
  const { ctx, page } = await open(browser, origin, 'nazori-app.html', w, h);
  const r = {};
  const measure = async () => ({ preset: await page.evaluate(`(${RECT})('.preset-btn')`), swatch: await page.evaluate(`(${RECT})('.color-swatch')`), page: await page.evaluate(`(${RECT})('.page-btn')`), docW: await page.evaluate(() => document.documentElement.scrollWidth) });
  r.teacher = await measure();
  await page.evaluate(() => { document.querySelector('.tab[data-tab="practice"]').click(); });
  await page.waitForTimeout(250);
  await page.evaluate(() => { document.getElementById('startPracticeBtn').click(); });
  await page.waitForTimeout(400);
  r.practice = await measure();
  r.vw = w;
  await ctx.close(); return r;
}
const overlaps = rs => { let n = 0; for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) { const a = rs[i], b = rs[j]; if (Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]) > 1 && Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]) > 1) n++; } return n; };
async function nazoriMotion(browser, origin) {
  const { ctx, page } = await open(browser, origin, 'nazori-app.html', 1024, 768);
  const r = {};
  r.exists = await page.evaluate(() => !!document.getElementById('stgReduceMotion'));
  r.defOff = await page.evaluate(() => { const c = document.getElementById('stgReduceMotion'); return c ? !c.checked && !document.body.classList.contains('reduce-motion') : null; });
  r.defTransition = await page.evaluate(() => getComputedStyle(document.querySelector('.color-swatch')).transitionDuration.split(',')[0].trim());
  if (r.exists) {
    await page.evaluate(() => openSettings()); await page.waitForTimeout(400);
    await page.evaluate(() => document.getElementById('stgReduceMotion').scrollIntoView({ block: 'center' }));
    await page.click('label.stg-toggle:has(#stgReduceMotion)'); await page.waitForTimeout(150);
    r.on = await page.evaluate(() => ({ checked: document.getElementById('stgReduceMotion').checked, cls: document.body.classList.contains('reduce-motion'), tr: getComputedStyle(document.querySelector('.color-swatch')).transitionDuration.split(',')[0].trim(), setting: settings.reduceMotion }));
    await page.click('label.stg-toggle:has(#stgReduceMotion)'); await page.waitForTimeout(150);
    r.off = await page.evaluate(() => ({ checked: document.getElementById('stgReduceMotion').checked, cls: document.body.classList.contains('reduce-motion'), tr: getComputedStyle(document.querySelector('.color-swatch')).transitionDuration.split(',')[0].trim() }));
  }
  await ctx.close(); return r;
}
// ---------- かたちをあわせよう ----------
async function katachi(browser, origin) {
  const r = {};
  const fresh = async () => {
    const o = await open(browser, origin, 'katachi-awase-app.html', 1024, 900);
    await o.page.evaluate(() => { startLevel(2); }); await o.page.waitForTimeout(400); return o;
  };
  const ids = page => page.evaluate(() => { const s = [...document.querySelectorAll('#shapesTray .shape-btn:not(.shape-placed)')].map(b => b.dataset.shapeId); const t = [...document.querySelectorAll('#targetsTray .target-btn')].map(b => b.dataset.targetId); return { s, t }; });
  const click = (page, sel) => page.evaluate(sel => document.querySelector(sel).click(), sel);
  const wrongThenCorrect = async (page, shapeId) => {
    const { t } = await ids(page);
    const wrong = t.find(x => x !== shapeId);
    await click(page, '#shapesTray .shape-btn[data-shape-id="' + shapeId + '"]'); await page.waitForTimeout(120);
    await click(page, '#targetsTray .target-btn[data-target-id="' + wrong + '"]');
  };
  const st = page => page.evaluate(() => ({ phase, text: feedbackText.textContent, sel: task && task.selectedShapeId, placed: task ? task.shapes.filter(s => s.placed).length : -1 }));
  // E1. 不正解のあと: 100ms(最低限の表示前)は受け付けない / 450msで受け付ける
  { const { ctx, page } = await fresh(); const { s } = await ids(page); const sid = s[0];
    await wrongThenCorrect(page, sid);
    r.wrongPhase = await st(page);
    await page.waitForTimeout(100); await click(page, '#targetsTray .target-btn[data-target-id="' + sid + '"]');
    r.at100 = await st(page);
    await page.waitForTimeout(350); await click(page, '#targetsTray .target-btn[data-target-id="' + sid + '"]');
    r.at450 = await st(page);
    await ctx.close(); }
  // E2. 読み上げ中は受け付けない(speaking を真に) → 終わったら受け付ける
  { const { ctx, page } = await fresh(); const { s } = await ids(page); const sid = s[0];
    await page.evaluate(() => { window.__speaking = true; Object.defineProperty(speechSynthesis, 'speaking', { configurable: true, get() { return window.__speaking; } }); });
    await wrongThenCorrect(page, sid);
    await page.waitForTimeout(450); await click(page, '#targetsTray .target-btn[data-target-id="' + sid + '"]');
    r.speakingBlocked = await st(page);
    await page.evaluate(() => { window.__speaking = false; });
    await click(page, '#targetsTray .target-btn[data-target-id="' + sid + '"]');
    r.speakingDone = await st(page);
    await ctx.close(); }
  // E3. 正解のあと(まだ残りがある): 450msで、次の形を受け付ける
  { const { ctx, page } = await fresh(); const { s } = await ids(page); const a = s[0], b = s[1];
    await click(page, '#shapesTray .shape-btn[data-shape-id="' + a + '"]'); await page.waitForTimeout(120);
    await click(page, '#targetsTray .target-btn[data-target-id="' + a + '"]');
    r.rightPhase = await st(page);
    await page.waitForTimeout(450); await click(page, '#shapesTray .shape-btn[data-shape-id="' + b + '"]');
    r.rightNext = await st(page);
    await ctx.close(); }
  // E4. 最後の1つのあとは、飛ばさない(450msで操作しても、フィードバックのまま)
  { const { ctx, page } = await fresh(); const { s } = await ids(page);
    for (const id of s) { await click(page, '#shapesTray .shape-btn[data-shape-id="' + id + '"]'); await page.waitForTimeout(120); await click(page, '#targetsTray .target-btn[data-target-id="' + id + '"]'); if (id !== s[s.length - 1]) await page.waitForTimeout(1100); }
    r.lastPhase = await st(page);
    await page.waitForTimeout(450);
    await page.evaluate(() => { const b = document.querySelector('#shapesTray .shape-btn'); if (b) b.click(); });
    r.lastAfter = await st(page);
    await ctx.close(); }
  // E5. 操作がなければ、待ち時間は変わらない(ふつう: 1000ms、ゆっくり: 1400ms)
  for (const mode of ['normal', 'slow']) {
    const { ctx, page } = await fresh(); const { s } = await ids(page);
    if (mode === 'slow') await page.evaluate(() => { applyMotionSpeed('slow'); });
    await wrongThenCorrect(page, s[0]);
    const t0 = Date.now(); let gone = null;
    while (Date.now() - t0 < 2500) { const t = await st(page); if (t.phase !== 'feedback') { gone = Date.now() - t0; break; } await page.waitForTimeout(25); }
    r['wait_' + mode] = gone; await ctx.close();
  }
  // E6. つかむ(ポインタ)も、待ち時間の途中(450ms)から始められる。離すと置ける
  { const { ctx, page } = await fresh(); const { s } = await ids(page); const sid = s[0];
    await wrongThenCorrect(page, sid);
    await page.waitForTimeout(450);
    const b = await page.evaluate(id => { const e = document.querySelector('#shapesTray .shape-btn[data-shape-id="' + id + '"]'); e.scrollIntoView({ block: 'center' }); const q = e.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; }, sid);
    await page.mouse.move(b.x, b.y); await page.mouse.down(); await page.mouse.move(b.x + 20, b.y + 20, { steps: 3 });
    r.dragProxy = await page.evaluate(() => !!document.querySelector('.drag-proxy'));
    const tr = await page.evaluate(id => { const e = document.querySelector('#targetsTray .target-btn[data-target-id="' + id + '"]'); e.scrollIntoView({ block: 'center' }); const q = e.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; }, sid);
    await page.mouse.move(tr.x, tr.y, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(250);
    r.dragPlaced = (await st(page)).placed;
    r.dragClean = await page.evaluate(() => !document.querySelector('.drag-proxy') && !document.querySelector('.shape-btn.dragging') && !document.querySelector('.shape-btn.pressing'));
    await ctx.close(); }
  // F. フォーカス: 形を選んだあと、同じ形へ残る。的で不正解のあと、同じ的へ残る
  { const { ctx, page } = await fresh(); const { s, t } = await ids(page); const sid = s[0];
    await page.evaluate(id => document.querySelector('#shapesTray .shape-btn[data-shape-id="' + id + '"]').focus(), sid);
    await page.keyboard.press('Enter'); await page.waitForTimeout(150);
    r.focusShape = await page.evaluate(() => { const a = document.activeElement; return { id: a && a.dataset && a.dataset.shapeId, tag: a && a.tagName, pressed: a && a.getAttribute && a.getAttribute('aria-pressed') }; });
    const wrong = t.find(x => x !== sid);
    await page.evaluate(id => document.querySelector('#targetsTray .target-btn[data-target-id="' + id + '"]').focus(), wrong);
    await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
    r.focusTarget = await page.evaluate(() => { const a = document.activeElement; return { id: a && a.dataset && a.dataset.targetId, tag: a && a.tagName }; });
    r.sid = sid; r.wrong = wrong;
    await ctx.close(); }
  return r;
}
(async () => {
  const cur = await serve(ROOT); const base = BASE ? await serve(BASE) : null;
  const browser = await chromium.launch();
  const one = async (origin, isBase) => {
    const out = { draw: await nazoriDraw(browser, origin), motion: await nazoriMotion(browser, origin), k: await katachi(browser, origin), sizes: {} };
    for (const [w, h] of [[1024, 768], [375, 667], [188, 420]]) out.sizes[w] = await nazoriSizes(browser, origin, w, h);
    return out;
  };
  const N = await one(cur.origin, false);
  const B = base ? await one(base.origin, true) : null;
  const d = N.draw, k = N.k;
  // ---- 現行の確認 ----
  check('A1 マウス: 押したまま枠の外へ出ても、線を終えない', d.outDrawing === true, d.outDrawing);
  check('A1 マウス: 押したまま戻ると、戻った先から続きを描く', d.reentryPixels > 20, d.reentryPixels);
  check('A1 マウス: 離すと終わる', d.afterUp === false, d.afterUp);
  check('A2 マウス: 枠の外で離すと、線が終わる', d.afterOutsideUp === false, d.afterOutsideUp);
  check('A2 マウス: 離したあと戻ってきても、描かない', d.drawnAfterOutsideUp === 0 && d.afterReenter === false, { px: d.drawnAfterOutsideUp, drawing: d.afterReenter });
  check('A3 マウス: 枠の中だけのふつうの1本は、これまでどおり描けて、離すと終わる', d.plain > 20 && d.plainEnd === false, { plain: d.plain, end: d.plainEnd });
  check('B1 タッチ: 取り消し(touchcancel)で、線が止まったままにならない', d.touchDrawing === true && d.afterCancel === false, { during: d.touchDrawing, after: d.afterCancel });
  check('B2 タッチ: 2本目の指が離れても、1本目の線は途切れない', d.afterSecondUp === true && d.firstAfterSecond > 20, { drawing: d.afterSecondUp, px: d.firstAfterSecond });
  check('B2 タッチ: 2本目の指では描かない', d.secondFinger === 0, d.secondFinger);
  check('B2 タッチ: 1本目が離れると終わる', d.afterFirstUp === false, d.afterFirstUp);
  for (const w of [1024, 375, 188]) {
    const z = N.sizes[w];
    for (const view of ['teacher', 'practice']) {
      const m = z[view]; const T = '[' + w + 'px ' + (view === 'teacher' ? '先生' : '練習') + ']';
      const all = [...m.preset, ...m.swatch, ...m.page];
      check('C ' + T + ' 的(ページ送り・色)が見つかる', view === 'teacher' ? m.swatch.length > 0 : m.page.length === 2 && m.swatch.length > 0, { swatch: m.swatch.length, page: m.page.length });
      check('C ' + T + ' どの的も幅・高さとも44px以上', all.every(q => q[2] >= 44 && q[3] >= 44), all.filter(q => q[2] < 44 || q[3] < 44).slice(0, 3));
      // 横幅は、もともと188px(200%拡大)で設定パネルなどが外へ出ている。変更前より広がらないことを確かめる(変更前がなければ、375pxまでは画面幅に収まること)
      const bw = B ? B.sizes[w][view].docW : (w >= 375 ? z.vw : m.docW);
      check('C ' + T + ' 的どうしが重ならない・横幅が変更前より広がらない', overlaps(all) === 0 && m.docW <= Math.max(bw, z.vw), { overlap: overlaps(all), docW: m.docW, before: bw, vw: z.vw });
    }
  }
  const m = N.motion;
  check('D 「うごきを すくなく」の設定がある', m.exists === true, m);
  check('D 既定はオフ(これまでどおり。動きは0.15秒のまま)', m.defOff === true && m.defTransition === '0.15s', { off: m.defOff, tr: m.defTransition });
  check('D オンにすると、動きが実質なくなる', m.on && m.on.checked && m.on.cls && m.on.setting === true && parseFloat(m.on.tr) < 0.001 /* 0.01ms = 0.00001s */, m.on);
  check('D オフに戻すと、元に戻る', m.off && !m.off.checked && !m.off.cls && m.off.tr === '0.15s', m.off);
  check('E 不正解の直後は、待ち時間に入る(「もういちど」)', k.wrongPhase.phase === 'feedback' && k.wrongPhase.text === 'もういちど', k.wrongPhase);
  check('E 不正解から0.1秒後は、まだ受け付けない(文字を最低限見せる)', k.at100.phase === 'feedback' && k.at100.placed === 0, k.at100);
  check('E 不正解から0.45秒後、読み上げが済んでいれば、的のタップを受け付ける', k.at450.placed === 1, k.at450);
  check('E 読み上げ中は、受け付けない', k.speakingBlocked.placed === 0 && k.speakingBlocked.phase === 'feedback', k.speakingBlocked);
  check('E 読み上げが終われば、受け付ける', k.speakingDone.placed === 1, k.speakingDone);
  check('E 正解のあと(残りあり)0.45秒後、次の形のタップを受け付ける', k.rightPhase.phase === 'feedback' && k.rightNext.phase === 'waitingTarget' && k.rightNext.sel !== null, { a: k.rightPhase, b: k.rightNext });
  check('E 最後の1つのあとは、飛ばさずに待つ', k.lastPhase.phase === 'feedback' && k.lastAfter.phase === 'feedback', { a: k.lastPhase, b: k.lastAfter });
  check('E 操作がなければ、待ち時間は変わらない(ふつう 約1000ms)', k.wait_normal >= 900 && k.wait_normal <= 1300, k.wait_normal);
  check('E 操作がなければ、ゆっくりは1.4倍のまま(約1400ms)', k.wait_slow >= 1300 && k.wait_slow <= 1750, k.wait_slow);
  check('E つかむ操作も、待ち時間の途中(0.45秒)から始められる', k.dragProxy === true && k.dragPlaced === 1 && k.dragClean === true, { proxy: k.dragProxy, placed: k.dragPlaced, clean: k.dragClean });
  check('F 形を選んでも(画面を作り直しても)、フォーカスが同じ形に残る', k.focusShape.id === k.sid && k.focusShape.tag === 'BUTTON' && k.focusShape.pressed === 'true', k.focusShape);
  check('F 不正解で画面を作り直しても、フォーカスが同じ的に残る', k.focusTarget.id === k.wrong && k.focusTarget.tag === 'BUTTON', k.focusTarget);
  // ---- 変更前で再現する(検出力) ----
  if (B) {
    const bd = B.draw, bk = B.k, bm = B.motion;
    check('[変更前] A1 マウスで枠の外へ出ると、線が切れる(戻っても描かない)', bd.outDrawing === false && bd.reentryPixels === 0, { out: bd.outDrawing, px: bd.reentryPixels });
    check('[変更前] B1 touchcancel で線が止まったままになる', bd.touchDrawing === true && bd.afterCancel === true, { after: bd.afterCancel });
    check('[変更前] B2 2本目の指が離れると、1本目の線も途切れる', bd.afterSecondUp === false && bd.firstAfterSecond === 0, { drawing: bd.afterSecondUp, px: bd.firstAfterSecond });
    const small = v => Object.values(B.sizes).some(z => ['teacher', 'practice'].some(view => z[view][v].some(q => q[2] < 44 || q[3] < 44)));
    check('[変更前] C ページ送りが44px未満(40px)', small('page'), B.sizes[1024].practice.page);
    check('[変更前] C 見本の文字ボタン(.preset-btn)は、どの画面にも出ない(直す対象がない)', Object.values(B.sizes).every(z => z.teacher.preset.length === 0 && z.practice.preset.length === 0), B.sizes[1024].teacher.preset.length);
    check('[変更前] C 色が44px未満(34px)', small('swatch'), B.sizes[1024].teacher.swatch.slice(0, 1));
    check('[変更前] D 「うごきを すくなく」の設定がない', bm.exists === false, bm.exists);
    check('[変更前] E 不正解から0.45秒後も、的のタップを受け付けない', bk.at450.placed === 0 && bk.at450.phase === 'feedback', bk.at450);
    check('[変更前] E 正解のあと0.45秒後も、次の形のタップを受け付けない', bk.rightNext.phase === 'feedback', bk.rightNext);
    check('[変更前] E つかむ操作も、待ち時間の間は始められない', bk.dragProxy === false, bk.dragProxy);
    check('[変更前] E 待ち時間は 約1000ms / 約1400ms(同じ)', bk.wait_normal >= 900 && bk.wait_normal <= 1300 && bk.wait_slow >= 1300 && bk.wait_slow <= 1750, { n: bk.wait_normal, s: bk.wait_slow });
    check('[変更前] F 形を選ぶと、フォーカスが外れる(body へ)', bk.focusShape.id !== bk.sid, bk.focusShape);
    check('[変更前] F 不正解で、フォーカスが外れる', bk.focusTarget.id !== bk.wrong, bk.focusTarget);
  }
  await browser.close(); cur.s.close(); if (base) base.s.close();
  console.log('合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})();
