// はんばいかい レジ: 画面に固定で重なる共通ボタン(🏠・学習のきろく・歯車・ロック/全画面)が、レジ自身の見出し・ボタン・カートを覆わない。
// Chromium、HTTPで配信して実行。幅は 1280/900/768/480/390/375/188(200%拡大)。
//   1) 常に見えているもの(固定の見出しの店名・ボタン)は、どの共通ボタンとも重ならない。
//   2) 読み込み直後(スクロール0)の見出し・編集モード・カートの見出しの文字が、上側の共通ボタン(🏠・ロック/全画面)と重ならない。
//   3) いちばん下までスクロールしたとき、最後の操作(カートをリセット等)が、左下・右下の共通ボタンと重ならない。
//   4) 商品・カートの各部品は、どこかのスクロール位置で、どの共通ボタンとも重ならない(ずっと隠れたままにならない)。
//   5) 横にはみ出さない。見出しのボタンは44px以上。共通ボタンの位置・大きさ、見出しのボタンの順序・個数は変更前と同じ。
// 使い方: BASELINE_DIR=<変更前> node tools/register-overlap-fix/register-overlap-fix-browser-test.js [配信するルート]
//   BASELINE_DIR を渡すと、同じ確認を変更前に走らせ、重なりが再現する(=検出力がある)ことを別枠で確認する。
// 自動の headless Chromium のみ(iPad Safari・実タッチの確認ではない)。失敗があれば exit 1。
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
const VPS = [[1280, 800], [900, 700], [768, 1024], [480, 800], [390, 780], [375, 667], [188, 420]];
const MEASURE = `() => {
  const vis = e => { const q = e.getBoundingClientRect(); const c = getComputedStyle(e); return q.width > 0 && q.height > 0 && c.visibility !== 'hidden' && c.display !== 'none'; };
  const R = q => ({ l: q.left, t: q.top, r: q.right, b: q.bottom });
  const textRects = e => { const r = document.createRange(); r.selectNodeContents(e); return [...r.getClientRects()].filter(q => q.width > 0 && q.height > 0).map(R); };
  const inter = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1;
  // 画面に固定で出ている共通ボタン(閉じているモーダル・画面外のスキップリンク等は除く)
  const chromeEls = () => {
    const out = [];
    const add = (id, e) => { if (e && vis(e)) out.push({ id, q: R(e.getBoundingClientRect()) }); };
    add('home', document.getElementById('donomanaHomeBtn'));
    add('record', document.getElementById('donomanaRecordNavBtn'));
    add('gear', document.getElementById('donomanaA11yBtn'));
    const lock = document.getElementById('donomanaLockBtn'); add('lockfs', lock && lock.parentElement);
    return out;
  };
  const items = () => {
    const mk = (id, els, sticky) => ({ id, rects: els.flatMap(e => e.matches('button') || e.classList.contains('product-card') ? [R(e.getBoundingClientRect())] : textRects(e)), sticky });
    const L = [];
    const t = document.querySelector('.header-title'); if (t) L.push(mk('店名', [t], true));
    document.querySelectorAll('header .icon-btn').forEach(b => L.push(mk('見出しの' + (b.id || b.title), [b], true)));
    const sh = document.querySelector('.section-title'); if (sh) L.push(mk('商品リスト見出し', [sh], false));
    const em = document.getElementById('edit-mode-btn'); if (em) L.push(mk('編集モード', [em], false));
    document.querySelectorAll('.product-card').forEach((c, i) => L.push(mk('商品' + (i + 1), [c], false)));
    document.querySelectorAll('.cart-header > span').forEach((c, i) => L.push(mk('カート見出し' + (i + 1), [c], false)));
    ['payment-btn', 'clear-cart-btn'].forEach(id => { const e = document.getElementById(id); if (e && vis(e)) L.push(mk(id, [e], false)); });
    return L;
  };
  const res = { docW: document.documentElement.scrollWidth, vw: innerWidth, hdr: [], chrome: {}, persistent: [], initial: [], bottom: [], hidden: [], order: [] };
  const hb = [...document.querySelectorAll('header .icon-btn')]; res.hdr = hb.map(b => { const q = b.getBoundingClientRect(); return [Math.round(q.width), Math.round(q.height)]; });
  res.order = hb.map(b => b.id);
  chromeEls().forEach(c => { res.chrome[c.id] = [Math.round(c.q.l), Math.round(c.q.t - 0), Math.round(c.q.r - c.q.l), Math.round(c.q.b - c.q.t)]; });
  const maxY = document.documentElement.scrollHeight - innerHeight;
  const ys = [0, maxY]; const all = items();
  const at = (y, ids, fn) => { window.scrollTo(0, y); const ch = chromeEls(); all.forEach(() => 0); };
  const pos = {};
  // スクロール位置ごとに、各部品の現在位置を測り直す
  const measure = y => { window.scrollTo(0, y); const ch = chromeEls(); const cur = items(); return { ch, cur }; };
  const cand = [0]; const els = [...document.querySelectorAll('.product-card, .cart-header, #payment-btn, #clear-cart-btn, #edit-mode-btn, .section-title')];
  const Y = new Set([0, Math.max(0, Math.round(maxY))]);
  els.forEach(e => { const q = e.getBoundingClientRect(); const top = q.top + scrollY; Y.add(Math.max(0, Math.min(maxY, Math.round(top - innerHeight / 2 + q.height / 2)))); });
  const table = {}; [...Y].forEach(y => { table[y] = measure(y); });
  const T0 = table[0], TM = table[Math.max(0, Math.round(maxY))];
  const bad = (cur, ch, pred) => cur.filter(it => pred(it)).map(it => { const hit = ch.find(c => it.rects.some(r => inter(r, c.q))); return hit ? it.id + '×' + hit.id : null; }).filter(Boolean);
  res.persistent = []; [...Y].forEach(y => { bad(table[y].cur, table[y].ch, it => it.sticky).forEach(x => res.persistent.push(x)); }); res.persistent = [...new Set(res.persistent)];
  res.initial = bad(T0.cur, T0.ch.filter(c => c.id === 'home' || c.id === 'lockfs'), it => ['店名', '商品リスト見出し', '編集モード', 'カート見出し1', 'カート見出し2'].includes(it.id) || it.id.startsWith('見出しの'));
  res.bottom = bad(TM.cur, TM.ch, it => it.id === 'clear-cart-btn' || it.id === 'payment-btn' || it.id.startsWith('カート見出し'));
  // ずっと隠れたままの部品(どのスクロール位置でも共通ボタンと重なる)。固定の見出しの部品は別枠(persistent)
  res.hidden = all.filter(it => !it.sticky).filter(it => [...Y].every(y => { const c = table[y].cur.find(x => x.id === it.id); return c && table[y].ch.some(h => c.rects.some(r => inter(r, h.q))); })).map(it => it.id);
  window.scrollTo(0, 0);
  return res;
}`;
async function run(browser, origin, w, h) {
  const c = await browser.newContext({ viewport: { width: w, height: h } });
  const p = await c.newPage(); await p.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
  await p.goto(origin + '/register-app.html', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
  const r = await p.evaluate(`(${MEASURE})()`);
  await c.close(); return r;
}
(async () => {
  const cur = await serve(ROOT); const base = BASE ? await serve(BASE) : null;
  const browser = await chromium.launch(); const baseRes = {};
  for (const [w, h] of VPS) {
    const T = '[' + w + 'x' + h + ']';
    const r = await run(browser, cur.origin, w, h);
    check(T + ' 固定の見出し(店名・ボタン)が、共通ボタンと重ならない', r.persistent.length === 0, r.persistent);
    check(T + ' 読み込み直後: 見出し・編集モード・カート見出しが、🏠・ロック/全画面と重ならない', r.initial.length === 0, r.initial);
    check(T + ' いちばん下: カートの操作が、左下・右下の共通ボタンと重ならない', r.bottom.length === 0, r.bottom);
    check(T + ' ずっと隠れたままの部品がない', r.hidden.length === 0, r.hidden);
    check(T + ' 横にはみ出さない', r.docW <= r.vw, { docW: r.docW, vw: r.vw });
    check(T + ' 見出しのボタンは幅・高さとも44px以上', r.hdr.length === 6 && r.hdr.every(([a, b]) => a >= 44 && b >= 44), r.hdr);
    if (base) {
      const b = await run(browser, base.origin, w, h); baseRes[w + 'x' + h] = b;
      check(T + ' 共通ボタン(🏠・学習のきろく・歯車・ロック/全画面)の位置と大きさは変更前と同じ', JSON.stringify(r.chrome) === JSON.stringify(b.chrome), { now: r.chrome, base: b.chrome });
      check(T + ' 見出しのボタンの順序と個数は変更前と同じ', JSON.stringify(r.order) === JSON.stringify(b.order), { now: r.order, base: b.order });
    }
  }
  if (base) {
    const cnt = k => Object.values(baseRes).filter(b => b[k].length > 0).length;
    const all = Object.entries(baseRes).map(([k, b]) => k + ':' + ['persistent', 'initial', 'bottom', 'hidden'].map(x => b[x].length).join('/')).join('  ');
    console.log('  変更前の重なり件数(固定見出し/読み込み直後/いちばん下/隠れたまま): ' + all);
    check('[変更前] 固定の見出しが共通ボタンと重なる(🏠と店名など)ことが再現する(検出力)', cnt('persistent') >= 5, cnt('persistent'));
    check('[変更前] 390・375・188px で、固定の見出しの重なりが再現する', ['390x780', '375x667', '188x420'].every(k => baseRes[k].persistent.length > 0), ['390x780', '375x667', '188x420'].map(k => baseRes[k].persistent));
    check('[変更前] いちばん下で、カートの操作が共通ボタンと重なる(再現)', cnt('bottom') >= 3, cnt('bottom'));
    check('[変更前] 読み込み直後の重なり(768・900で編集モードなど)が再現する', cnt('initial') >= 2, cnt('initial'));
  }
  await browser.close(); cur.s.close(); if (base) base.s.close();
  console.log('合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})();
