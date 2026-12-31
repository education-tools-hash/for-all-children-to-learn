// apple-design 改善 上位3点(なぞり書き・かたちをあわせよう)の確認(Chromium、HTTPで配信して実行)。
//   1. なぞり書き「できた！」を素早く2回押しても、1ページだけ進み、完了カウントが1回分だけ。星のスタンプと読み上げは出る。
//      最後の文字の最後のページでも、記録(logSessionComplete)は1回だけ。送りのあとはまた押せる。
//   2. かたちをあわせよう: 形の端をつかんでドラッグを始めても、つかんだ位置と形の位置の関係が保たれる(飛ばない)。
//      離した場所で結果が決まる(かたち)。パズルは、図形の位置と吸い付きの判定が食い違わない。
//   3. かたちをあわせよう: 押した瞬間(pointerdown)に枠が変わり(大きさ・位置は不変)、指を離すと選択が確定。
//      ドラッグに移ると押下の合図は外れ、離す/キャンセルでも残らない。
//   4. 通常の幅 / 375px / 200%拡大(188px)で、的の大きさ・重なりが増えていない(変更前との比較、押下で大きさが変わらない)。
// 使い方: BASELINE_DIR=<変更前のチェックアウト> node tools/apple-design-fix/apple-design-fix-browser-test.js [配信するルート]
//   BASELINE_DIR を渡すと、同じ手順を変更前に走らせ、「変更前では再現する(=検出力がある)」ことを別枠で確認する。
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
async function open(browser, origin, file, w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: false });
  const page = await ctx.newPage();
  await page.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
  await page.goto(origin + '/' + file, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForTimeout(500);
  return { ctx, page };
}
// ---- 1. なぞり書き ----
async function nazori(browser, origin) {
  const { ctx, page } = await open(browser, origin, 'nazori-app.html', 1024, 768);
  await page.evaluate(() => { document.getElementById('startPracticeBtn').click(); });
  await page.waitForTimeout(500);
  const r = {};
  await page.evaluate(() => { window.__sp = 0; settings.speech = true; speechSynthesis.speak = () => { window.__sp++; }; window.__lsc = 0; const o = window.logSessionComplete; window.logSessionComplete = function () { window.__lsc++; return o.apply(this, arguments); }; });
  // 途中の文字: 2回押し
  r.start = await page.evaluate(() => ({ idx: S.currentCharIdx, page: S.currentPage, rep: S.repeatCount, n: S.chars.length }));
  await page.evaluate(() => { const d = document.getElementById('doneBtn'); d.click(); d.click(); });
  await page.waitForTimeout(150);
  r.stampShown = await page.evaluate(() => document.getElementById('stamp').classList.contains('show'));
  r.spAtClick = await page.evaluate(() => window.__sp); // 800ms後の送りで次の文字を読み上げる前の数(押した分だけ)
  await page.waitForTimeout(1300);
  r.afterDouble = await page.evaluate(() => ({ idx: S.currentCharIdx, page: S.currentPage, count: sessionDoneCount, sp: window.__sp, imgs: sessionCharImages.length }));
  // 送りのあと、また押せる(1回押し=1ページ)
  await page.evaluate(() => { document.getElementById('doneBtn').click(); });
  await page.waitForTimeout(1300);
  r.afterNext = await page.evaluate(() => ({ idx: S.currentCharIdx, page: S.currentPage, count: sessionDoneCount }));
  // 最後の文字の最後のページ: 2回押し
  await page.evaluate(() => { S.currentCharIdx = S.chars.length - 1; S.currentPage = S.repeatCount - 1; updateSingleView(); window.__lsc = 0; });
  await page.evaluate(() => { const d = document.getElementById('doneBtn'); d.click(); d.click(); });
  await page.waitForTimeout(1500);
  r.last = await page.evaluate(() => ({ lsc: window.__lsc, modal: document.getElementById('completeModal').classList.contains('open') }));
  await ctx.close();
  return r;
}
// ---- 2,3,4. かたちをあわせよう ----
const rectOf = (page, sel) => page.evaluate(sel => { const e = document.querySelector(sel); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, sel);
async function katachi(browser, origin, w, h) {
  const { ctx, page } = await open(browser, origin, 'katachi-awase-app.html', w, h);
  const r = {};
  await page.evaluate(() => { startLevel(2); });
  await page.waitForTimeout(400);
  const allRects = () => page.evaluate(() => [...document.querySelectorAll('#shapesTray .shape-btn, #targetsTray .target-btn')].map(e => { const q = e.getBoundingClientRect(); return [Math.round(q.x), Math.round(q.y), Math.round(q.width), Math.round(q.height)]; }));
  const overlapCount = rs => { let n = 0; for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) { const a = rs[i], b = rs[j]; if (Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]) > 1 && Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]) > 1) n++; } return n; };
  const rects00 = await allRects(); r.overlap = overlapCount(rects00); r.minSide = Math.min(...rects00.map(q => Math.min(q[2], q[3])));
  const sid = await page.evaluate(() => { const b = document.querySelector('#shapesTray .shape-btn'); b.scrollIntoView({ block: 'center' }); return b.dataset.shapeId; });
  await page.waitForTimeout(150);
  r.rects0 = await allRects(); // 同じスクロール位置で、押す前と押している間を比べる
  const sSel = '#shapesTray .shape-btn[data-shape-id="' + sid + '"]';
  const tSel = '#targetsTray .target-btn[data-target-id="' + sid + '"]';
  // --- タップ: 押した瞬間の合図 → 離すと選択が確定
  let b0 = await rectOf(page, sSel);
  await page.mouse.move(b0.x + b0.w / 2, b0.y + b0.h / 2);
  await page.mouse.down();
  r.tapDown = await page.evaluate(sel => { const e = document.querySelector(sel); const q = e.getBoundingClientRect(); const cs = getComputedStyle(e); return { pressing: e.classList.contains('pressing'), sel: task.selectedShapeId, ap: e.getAttribute('aria-pressed'), shadow: cs.boxShadow, rect: [q.x, q.y, q.width, q.height] }; }, sSel);
  r.rectsDown = await allRects();
  await page.mouse.up();
  await page.waitForTimeout(250);
  r.tapUp = await page.evaluate(sid => ({ pressing: !!document.querySelector('.shape-btn.pressing'), sel: task.selectedShapeId === sid, ap: document.querySelector('#shapesTray .shape-btn[data-shape-id="' + sid + '"]').getAttribute('aria-pressed') }), sid);
  // 選択を戻す(もう一度タップ)
  b0 = await rectOf(page, sSel); await page.mouse.click(b0.x + b0.w / 2, b0.y + b0.h / 2); await page.waitForTimeout(250);
  // --- ドラッグ: 端(左上寄り)をつかむ
  b0 = await rectOf(page, sSel);
  const gx = 10, gy = 10; // つかんだ点(形の左上から)
  await page.mouse.move(b0.x + gx, b0.y + gy); await page.mouse.down();
  await page.mouse.move(b0.x + gx + 14, b0.y + gy + 14, { steps: 3 });
  r.drag1 = await page.evaluate(() => { const p = document.querySelector('.drag-proxy'); const q = p && p.getBoundingClientRect(); const o = document.querySelector('.shape-btn.dragging'); return { proxy: !!p, pw: q && q.width, left: q && q.left, top: q && q.top, pressingLeft: !!document.querySelector('.shape-btn.pressing'), orig: !!o }; });
  r.drag1.dx = r.drag1.left === undefined ? null : (b0.x + gx + 14) - r.drag1.left; r.drag1.dy = r.drag1.top === undefined ? null : (b0.y + gy + 14) - r.drag1.top;
  r.drag1.scale = r.drag1.pw / b0.w;
  // 離した場所で決まる: 対応する的の中心へ(つかんだ位置のずれがあっても、ポインタが的の上)
  const tR = await rectOf(page, tSel);
  await page.evaluate(sel => document.querySelector(sel).scrollIntoView({ block: 'center' }), tSel);
  const tR2 = await rectOf(page, tSel);
  await page.mouse.move(tR2.x + tR2.w / 2, tR2.y + tR2.h / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  r.dropped = await page.evaluate(sid => ({ placed: task.shapes.find(s => s.id === sid).placed, left: !!document.querySelector('.drag-proxy'), pressing: !!document.querySelector('.shape-btn.pressing'), dragging: !!document.querySelector('.shape-btn.dragging') }), sid);
  await page.waitForTimeout(1200);
  // --- ドラッグ中にキャンセル相当(的の外で離す)でも合図が残らない
  const sid2 = await page.evaluate(() => { const b = document.querySelector('#shapesTray .shape-btn:not(.shape-placed)'); if (!b) return null; b.scrollIntoView({ block: 'center' }); return b.dataset.shapeId; });
  if (sid2) {
    const s2 = '#shapesTray .shape-btn[data-shape-id="' + sid2 + '"]'; const q = await rectOf(page, s2);
    await page.mouse.move(q.x + 6, q.y + q.h - 6); await page.mouse.down(); await page.mouse.move(q.x + 40, q.y + q.h + 30, { steps: 4 });
    await page.mouse.up(); await page.waitForTimeout(250);
    r.cancel = await page.evaluate(() => ({ pressing: !!document.querySelector('.shape-btn.pressing'), dragging: !!document.querySelector('.shape-btn.dragging'), proxy: !!document.querySelector('.drag-proxy') }));
  }
  // --- パズル: 端をつかんだ図形の位置と、吸い付きの判定が食い違わない
  await page.evaluate(() => { setConcept('puzzle'); choosePuzzlePattern('house'); });
  await page.waitForTimeout(500);
  r.puz = {};
  const pid = await page.evaluate(() => { const b = document.querySelector('#shapesTray .shape-btn:not(.shape-placed)'); b.scrollIntoView({ block: 'center' }); return b.dataset.shapeId; });
  const pS = '#shapesTray .shape-btn[data-shape-id="' + pid + '"]';
  const pq = await rectOf(page, pS);
  await page.mouse.move(pq.x + 8, pq.y + 8); await page.mouse.down();
  await page.mouse.move(pq.x + 24, pq.y + 24, { steps: 3 });
  // 図形(複製)の中心が、対応する下絵の中心に重なる位置へ動かす: 複製の中心 = ポインタ - つかんだ点のずれ
  const info = await page.evaluate(pid => { const p = document.querySelector('.drag-proxy'); if (!p) return null; const pr = p.getBoundingClientRect(); const t = document.querySelector('#targetsTray .target-btn[data-target-id="' + pid + '"] .shape-visual'); const tr = t.getBoundingClientRect(); return { pcx: pr.left + pr.width / 2, pcy: pr.top + pr.height / 2, tcx: tr.left + tr.width / 2, tcy: tr.top + tr.height / 2, w: pr.width }; }, pid);
  r.puz.hasProxy = !!info;
  if (info) {
    // ポインタが複製の中心からどれだけずれているか(今の位置)を使って、複製の中心を下絵の中心へ
    const cur = { x: pq.x + 24, y: pq.y + 24 };
    const ptrOffX = cur.x - info.pcx, ptrOffY = cur.y - info.pcy;
    await page.evaluate(pid => document.querySelector('#targetsTray .target-btn[data-target-id="' + pid + '"]').scrollIntoView({ block: 'center' }), pid);
    const t2 = await page.evaluate(pid => { const t = document.querySelector('#targetsTray .target-btn[data-target-id="' + pid + '"] .shape-visual'); const tr = t.getBoundingClientRect(); return { tcx: tr.left + tr.width / 2, tcy: tr.top + tr.height / 2 }; }, pid);
    await page.mouse.move(t2.tcx + ptrOffX, t2.tcy + ptrOffY, { steps: 10 });
    r.puz.offsetKept = { ptrOffX: Math.round(ptrOffX), ptrOffY: Math.round(ptrOffY) };
    r.puz.snap = await page.evaluate(pid => { const s = document.querySelector('.target-btn.target-snap'); return s ? s.dataset.targetId === pid : false; }, pid);
    await page.mouse.up(); await page.waitForTimeout(300);
    r.puz.placed = await page.evaluate(pid => { const s = task.shapes.find(x => x.id === pid); return !!(s && s.placed); }, pid);
  }
  await ctx.close();
  return { r, overlapCount };
}
function judge(tag, nz, kt, isBase) {
  const c = isBase ? (l, ok, d) => { /* 変更前は記録のみ */ } : check;
  const out = {};
  // 1
  out.n1 = nz.afterDouble.page - nz.start.page; out.n1count = nz.afterDouble.count;
  c(tag + ' なぞり書き: 素早く2回押しても1ページだけ進む', nz.afterDouble.page === nz.start.page + 1 && nz.afterDouble.idx === nz.start.idx, nz);
  c(tag + ' なぞり書き: 完了カウントが1回分だけ増える', nz.afterDouble.count === 1 && nz.afterDouble.imgs === 1, nz.afterDouble);
  c(tag + ' なぞり書き: 星のスタンプが出て、読み上げは1回', nz.stampShown && nz.spAtClick === 1, { stamp: nz.stampShown, sp: nz.spAtClick });
  c(tag + ' なぞり書き: 送りのあとはまた押せる(1回押し=1ページ)', nz.afterNext.page === nz.start.page + 2 && nz.afterNext.count === 2, nz.afterNext);
  c(tag + ' なぞり書き: 最後の文字の最後のページでも、記録は1回だけで完了画面が出る', nz.last.lsc === 1 && nz.last.modal, nz.last);
  return out;
}
(async () => {
  const cur = await serve(ROOT); const base = BASE ? await serve(BASE) : null;
  const browser = await chromium.launch();
  const nzNow = await nazori(browser, cur.origin);
  judge('[現行]', nzNow, null, false);
  let nzBase = null;
  if (base) {
    nzBase = await nazori(browser, base.origin);
    check('[変更前] なぞり書き: 2回押しで2ページ進む(不具合が再現=検出力がある)', nzBase.afterDouble.page === nzBase.start.page + 2, nzBase.afterDouble);
    check('[変更前] なぞり書き: 完了カウントが2回分増える(再現)', nzBase.afterDouble.count === 2, nzBase.afterDouble);
  }
  for (const [w, h, tag] of VPS) {
    const T = '[' + tag + ']';
    const { r, overlapCount } = await katachi(browser, cur.origin, w, h);
    check(T + ' タップ: 押した瞬間に枠が変わる(.pressing + 枠の濃さ)', r.tapDown.pressing && /inset/.test(r.tapDown.shadow), r.tapDown);
    check(T + ' タップ: 押した瞬間はまだ選択されていない(離して確定)', r.tapDown.sel === null && r.tapDown.ap === 'false', r.tapDown);
    check(T + ' タップ: 押している間、どの的・形の大きさと位置も変わらない', JSON.stringify(r.rectsDown) === JSON.stringify(r.rects0), { before: r.rects0, down: r.rectsDown });
    check(T + ' タップ: 離すと選択が確定し、合図は外れる', r.tapUp.sel && r.tapUp.ap === 'true' && !r.tapUp.pressing, r.tapUp);
    check(T + ' ドラッグ: 始まると複製が出て、押下の合図は外れる(元の形は半透明)', r.drag1.proxy && !r.drag1.pressingLeft && r.drag1.orig, r.drag1);
    const grow = (r.drag1.pw - r.drag1.pw / r.drag1.scale) / 2; // かたち/おおきさの複製は見かけ1.08倍(中心基準)なので、その分だけ外へ広がる
    check(T + ' ドラッグ: 端(左上寄り)をつかんでも飛ばない(つかんだ点と複製の位置のずれが保たれる)', r.drag1.dx !== null && Math.abs(r.drag1.dx - (10 + grow)) <= 2 && Math.abs(r.drag1.dy - (10 + grow)) <= 2, { r: r.drag1, grow });
    check(T + ' ドラッグ: 複製の大きさは変わらない(かたち/おおきさは従来どおり1.08倍まで)', r.drag1.scale >= 0.99 && r.drag1.scale <= 1.1, r.drag1);
    check(T + ' ドラッグ: 離した場所(ポインタが的の上)で、正しい的に置ける', r.dropped.placed && !r.dropped.left && !r.dropped.pressing && !r.dropped.dragging, r.dropped);
    if (r.cancel) check(T + ' ドラッグ: 的の外で離しても、合図・半透明・複製が残らない', !r.cancel.pressing && !r.cancel.dragging && !r.cancel.proxy, r.cancel);
    check(T + ' パズル: 端をつかんで複製を出せる', r.puz.hasProxy, r.puz);
    check(T + ' パズル: 図形の中心を下絵の中心に重ねると、正しい下絵が吸い付く(表示と判定が一致)', r.puz.snap === true, r.puz);
    check(T + ' パズル: そこで離すと正しく置ける', r.puz.placed === true, r.puz);
    if (base) {
      const b = await katachi(browser, base.origin, w, h);
      check(T + ' 的の重なり: 現行(' + r.overlap + ')は変更前(' + b.r.overlap + ')より増えない', r.overlap <= b.r.overlap, { now: r.overlap, base: b.r.overlap });
      check(T + ' 的の大きさ: 現行の一番小さい辺は変更前と同じ', r.minSide === b.r.minSide, { now: r.minSide, base: b.r.minSide });
      check('[変更前] ' + T + ' ドラッグ: 端をつかむと複製が飛ぶ(再現=検出力がある)', b.r.drag1.dx !== null && Math.abs(b.r.drag1.dx - 10) > 20 /* 変更前は中心基準で、数十px飛ぶ */, b.r.drag1);
      check('[変更前] ' + T + ' タップ: 押した瞬間に枠は変わらない(再現)', b.r.tapDown.pressing === false, b.r.tapDown);
    }
  }
  await browser.close(); cur.s.close(); if (base) base.s.close();
  console.log('合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})();
