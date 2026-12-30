// 周辺ボタン共通化 束2(つかいかたボタンの共通化)のブラウザ確認(Chromium)。HTTPで配信して実行する。
// 対象: generate.js の HELP_BTN_APPS(設定表)に載っている教材。件数はその設定表から数える(固定値を書かない)。
// 確認する内容:
//   1. 生成物: ボタンが1つだけ・目印 data-donomana-chrome="help"・マーカー1組・手書きのずらしCSS/囲みdivが残っていない
//   2. 既定(normal): 押すと説明が開き(aria-expanded=true・開く先が見える)、Escで閉じる。aria-expanded が戻る
//   3. 変更前との同一性(BASELINE_DIR 指定時): ボタン・ロック・全画面・ホーム・歯車・きろくの位置/大きさ/表示、
//      Tab順、走査候補(候補関数を実行できる教材)、1280/375/188px の横幅
//   4. うすく: 不透明度 0.45・位置同一・押して開ける
//   5. かくす: display:none・inert・scannable/data-scan なし・Tabに届かない・走査候補に出ない(候補関数を実行できる教材)
//   6. 印の2秒長押し: normal に戻り、位置が既定と同一で、押して開ける
// 使い方: node tools/chrome-help/chrome-help-browser-test.js [配信するルート(省略時=リポジトリ)]
//   環境変数 BASELINE_DIR=<変更前(main)のチェックアウト> で、変更前との比較(3)を有効にする。
//   ONLY_APPS=a,b で教材を絞る。
// 出力: 合格/不合格の件数。失敗があれば exit 1。自動の headless Chromium のみ
//   (iPad Safari・VoiceOver・Blue2・Tobii の実機確認ではない)。
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const BASE = process.env.BASELINE_DIR ? path.resolve(process.env.BASELINE_DIR) : null;
const gen = fs.readFileSync(path.join(ROOT, 'generate.js'), 'utf-8');
const tbl = gen.match(/const HELP_BTN_APPS = \{([\s\S]*?)\n\};/);
if (!tbl) { console.log('generate.js に HELP_BTN_APPS が見つかりません'); process.exit(1); }
const ALL = (tbl[1].match(/^\s*'([^']+)':/gm) || []).map(s => s.match(/'([^']+)'/)[1]);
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
let pass = 0, fail = 0; const info = [];
const check = (l, ok, d) => { if (ok) pass++; else { fail++; console.log('  [FAIL] ' + l + (d !== undefined ? ' — ' + (typeof d === 'string' ? d : JSON.stringify(d)) : '')); } };
const KEY = 'donomana-a11y-chrome';
// つかいかたボタンを、教材側の候補生成が ID で直接足している教材(周辺ボタンの走査候補の統一は束4)。
// かくす中も候補に残る既知の漏れ。実測と一致することを確認する(増減したら失敗にする)。
const EXPECTED_HELP_SCAN_LEAK = new Set(['katakana-app', 'janken-app']);

async function open(browser, origin, app, { mode, vp } = {}) {
  const ctx = await browser.newContext({ viewport: vp || { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
  if (mode !== undefined) await page.addInitScript(([k, m]) => { try { localStorage.setItem(k, m); } catch (e) {} }, [KEY, mode]);
  await page.goto(origin + '/' + app + '.html', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForTimeout(450);
  return { ctx, page };
}
// 周辺ボタン(目印つき)の見え方。idで並べる。
const chromeInfo = page => page.evaluate(() => ({
  mode: document.documentElement.getAttribute('data-donomana-chrome-mode'),
  // 束3: 教材の独自ボタン(id が donomana で始まらない目印つき要素)は tools/chrome-marks のテストで確かめる。ここは共通部品だけを対象にする
  items: [...document.querySelectorAll('[data-donomana-chrome]')].filter(e => /^donomana/.test(e.id)).map(e => {
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    return { id: e.id, kind: e.getAttribute('data-donomana-chrome'), x: Math.round(r.left * 10) / 10, y: Math.round(r.top * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10,
      display: cs.display, opacity: cs.opacity, inert: e.hasAttribute('inert'), scannable: e.classList.contains('scannable'), scan: e.getAttribute('data-scan'), tabindex: e.getAttribute('tabindex') };
  }).sort((a, b) => a.id < b.id ? -1 : 1),
  helpCount: document.querySelectorAll('#donomanaHelpBtn').length,
  sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth
}));
const helpState = page => page.evaluate(() => {
  const b = document.getElementById('donomanaHelpBtn'); if (!b) return null;
  const t = document.getElementById(b.getAttribute('aria-controls'));
  let vis = false;
  if (t) { const cs = getComputedStyle(t), r = t.getBoundingClientRect(); vis = !t.hidden && cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 && cs.opacity !== '0'; }
  return { exp: b.getAttribute('aria-expanded'), target: !!t, vis };
});
// 現行と同じ入り方の確認用: Tabを順に押して、焦点が当たった要素の識別子を並べる
async function tabSequence(page, n) {
  await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); window.scrollTo(0, 0); });
  const seq = [];
  for (let i = 0; i < n; i++) {
    await page.keyboard.press('Tab');
    seq.push(await page.evaluate(() => { const a = document.activeElement; if (!a || a === document.body) return 'body'; return a.id || a.tagName; }));
  }
  return seq;
}
const scanIds = page => page.evaluate(() => {
  if (typeof buildScanItems !== 'function') return null;
  try { return buildScanItems().map(e => (e.id || e.tagName)).sort(); } catch (e) { return 'err'; }
});
const helpInScan = ids => Array.isArray(ids) && ids.includes('donomanaHelpBtn');
// 押して開く→Escで閉じる(教材ごとに開き方は違うが、共通の「押す→開く→Escで閉じる」で確認する)
async function openClose(page) {
  const s0 = await helpState(page);
  await page.click('#donomanaHelpBtn', { timeout: 5000 });
  await page.waitForTimeout(450);
  const s1 = await helpState(page);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(450);
  const s2 = await helpState(page);
  return { s0, s1, s2 };
}

(async () => {
  const server = serve(ROOT); await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let bsrv = null, borigin = null;
  if (BASE) { bsrv = serve(BASE); await new Promise(r => bsrv.listen(0, '127.0.0.1', r)); borigin = 'http://127.0.0.1:' + bsrv.address().port; }
  const browser = await chromium.launch();
  console.log('対象教材数(generate.js の HELP_BTN_APPS): ' + APPS.length + (BASE ? ' / 変更前との比較: ' + BASE : ' / 変更前との比較: なし(BASELINE_DIR 未指定)'));

  // ---- 0. 設定表と実際のHTMLの一致: つかいかたボタンを持つ教材=設定表の教材 ----
  const withBtn = fs.readdirSync(ROOT).filter(f => f.endsWith('.html')).filter(f => fs.readFileSync(path.join(ROOT, f), 'utf-8').includes('id="donomanaHelpBtn"')).map(f => f.replace(/\.html$/, '')).sort();
  if (!process.env.ONLY_APPS) check('設定表の教材とつかいかたボタンを持つHTMLが一致', JSON.stringify(withBtn) === JSON.stringify([...ALL].sort()), { withBtn, ALL });

  const leak = [];
  for (const app of APPS) {
    // ---- 1. 生成物の静的確認 ----
    const h = fs.readFileSync(path.join(ROOT, app + '.html'), 'utf-8');
    check(app + ': つかいかたボタンのIDが1つだけ', (h.match(/id="donomanaHelpBtn"/g) || []).length === 1);
    check(app + ': 目印 data-donomana-chrome="help" が付いている', /<button id="donomanaHelpBtn" data-donomana-chrome="help"/.test(h));
    check(app + ': マーカー(自動挿入)が1組', (h.match(/<!-- help-btn: 自動挿入 \(generate\.js\) -->/g) || []).length === 1 && (h.match(/<!-- \/help-btn -->/g) || []).length === 1);
    const blk = h.slice(h.indexOf('<!-- help-btn: 自動挿入 (generate.js) -->'), h.indexOf('<!-- /help-btn -->'));
    check(app + ': ボタンは自動挿入ブロックの中にある', blk.includes('id="donomanaHelpBtn"'));
    check(app + ': ずらしCSSは自動挿入ブロックの1か所だけ(手書きが残っていない)', (h.match(/div:has\(> #donomanaLockBtn\)\s*\{\s*right:\s*64px\s*!important;\s*\}/g) || []).length === 1);
    check(app + ': 囲みdiv(右上 top:64px;right:12px)は1つだけ', (h.match(/<div style="position:fixed;top:64px;right:12px;z-index:99999;">/g) || []).length === 1);

    // ---- 2. 既定(normal): 押すと開き、Escで閉じる ----
    let { ctx, page } = await open(browser, origin, app);
    const d = await chromeInfo(page);
    check(app + ' [既定]: モードは normal・つかいかたボタンは1つ', d.mode === 'normal' && d.helpCount === 1, { mode: d.mode, n: d.helpCount });
    const hb = d.items.find(i => i.id === 'donomanaHelpBtn');
    check(app + ' [既定]: ボタンは表示・44px以上・目印help・不透明度1・inertなし', !!hb && hb.kind === 'help' && hb.display !== 'none' && hb.w >= 44 && hb.h >= 44 && hb.opacity === '1' && !hb.inert, hb);
    const dTab = await tabSequence(page, 40);   // 開閉の前に測る(押した位置が Tab の起点になるため)
    const dScan = await scanIds(page);
    await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
    const oc = await openClose(page);
    check(app + ' [既定]: 押す前は閉じている(aria-expanded=false・開く先が見えない)', oc.s0 && oc.s0.exp === 'false' && oc.s0.target && !oc.s0.vis, oc.s0);
    check(app + ' [既定]: 押すと説明が開く(aria-expanded=true・開く先が見える)', oc.s1 && oc.s1.exp === 'true' && oc.s1.vis, oc.s1);
    check(app + ' [既定]: Escで閉じる(aria-expanded=false・開く先が見えない)', oc.s2 && oc.s2.exp === 'false' && !oc.s2.vis, oc.s2);
    const rec0 = await page.evaluate(k => localStorage.getItem(k), KEY);
    check(app + ' [既定]: 保存キーを勝手に作らない', rec0 === null, rec0);
    await ctx.close();

    // ---- 3. 変更前との同一性(既定) ----
    if (BASE) {
      const b = await open(browser, borigin, app);
      const B = await chromeInfo(b.page);
      const bTab = await tabSequence(b.page, 40);
      const bScan = await scanIds(b.page);
      const strip = i => ({ id: i.id, kind: i.kind, x: i.x, y: i.y, w: i.w, h: i.h, display: i.display, opacity: i.opacity, inert: i.inert, scannable: i.scannable, scan: i.scan, tabindex: i.tabindex });
      // 変更前は つかいかた に目印(kind)がなかったので、kind は比較から外し、id・位置・大きさ・表示・走査の属性で比べる
      const noKind = i => { const o = strip(i); delete o.kind; return o; };
      // 変更前は目印のない つかいかた は [data-donomana-chrome] の一覧に入らない。位置は別に取り直して比べる
      const rect = pg => pg.evaluate(() => { const e = document.getElementById('donomanaHelpBtn'); if (!e) return null; const r = e.getBoundingClientRect(), cs = getComputedStyle(e), p = e.parentElement.getBoundingClientRect(); return { x: Math.round(r.left * 10) / 10, y: Math.round(r.top * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, display: cs.display, opacity: cs.opacity, scannable: e.classList.contains('scannable'), scan: e.getAttribute('data-scan'), tabindex: e.getAttribute('tabindex'), type: e.getAttribute('type'), px: Math.round(p.left * 10) / 10, py: Math.round(p.top * 10) / 10 }; });
      const bh = await rect(b.page);
      const nb = await open(browser, origin, app); const nh = await rect(nb.page); await nb.ctx.close();
      check(app + ' [変更前比較]: つかいかたボタンの位置・大きさ・表示・走査属性・type・tabindex・囲みの位置が同一', JSON.stringify(nh) === JSON.stringify(bh), { now: nh, before: bh });
      const nowOthers = d.items.filter(i => i.id !== 'donomanaHelpBtn').map(noKind), befOthers = B.items.map(noKind);
      check(app + ' [変更前比較]: 他の周辺ボタン(ロック・全画面・ホーム・歯車・きろく)の位置・大きさ・表示・走査属性が同一(クラスターの並び)', JSON.stringify(nowOthers) === JSON.stringify(befOthers), { now: nowOthers, before: befOthers });
      check(app + ' [変更前比較]: Tab順(先頭40)が同一', JSON.stringify(dTab) === JSON.stringify(bTab), { now: dTab, before: bTab });
      if (dScan !== null && bScan !== null) check(app + ' [変更前比較]: 走査候補(候補関数の結果)が同一', JSON.stringify(dScan) === JSON.stringify(bScan), { now: dScan, before: bScan });
      await b.ctx.close();
      for (const vp of [{ width: 1280, height: 800 }, { width: 375, height: 700 }, { width: 188, height: 700 }]) {
        const a = await open(browser, origin, app, { vp }), c = await open(browser, borigin, app, { vp });
        const A = await chromeInfo(a.page), C = await c.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
        let ok = A.sw === C.sw && A.cw === C.cw, why = { now: [A.sw, A.cw], before: [C.sw, C.cw] };
        if (!ok) { // 教材によっては配置が毎回ランダムで、変更前でも読み込みごとに横幅が変わる(mitsukete-touch-app など)。範囲内かで判定する。
          const mine = new Set([A.sw]), base = new Set([C.sw]);
          for (let k = 0; k < 30; k++) { const a2 = await open(browser, origin, app, { vp }), c2 = await open(browser, borigin, app, { vp });
            mine.add((await chromeInfo(a2.page)).sw); base.add(await c2.page.evaluate(() => document.documentElement.scrollWidth)); await a2.ctx.close(); await c2.ctx.close(); }
          ok = [...mine].every(v => base.has(v)); why = { now: [...mine], before: [...base] };
          if (ok) info.push('横幅が読み込みごとに変わる教材(変更前も同じ): ' + app + ' @' + vp.width + 'px');
        }
        check(app + ' [変更前比較 ' + vp.width + 'px]: 横幅(はみ出し)が同一(読み込みごとに変わる教材は変更前の範囲内)', ok, why);
        await a.ctx.close(); await c.ctx.close();
      }
    }

    // ---- 4. うすく ----
    ({ ctx, page } = await open(browser, origin, app, { mode: 'thin' }));
    await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });   // 教材が読み込み時に自らフォーカスを当てる場合は、うすくの仕様(フォーカス中は不透明度1)に従うので、外してから測る
    await page.waitForTimeout(300);
    const t = await chromeInfo(page); const th = t.items.find(i => i.id === 'donomanaHelpBtn');
    check(app + ' [うすく]: つかいかたボタンの不透明度が0.45・大きさ44px以上・位置は既定と同一', !!th && th.opacity === '0.45' && th.w >= 44 && th.x === hb.x && th.y === hb.y && th.w === hb.w, { th, hb });
    const toc = await openClose(page);
    check(app + ' [うすく]: 押して開き、Escで閉じられる', toc.s1 && toc.s1.exp === 'true' && toc.s1.vis && toc.s2 && toc.s2.exp === 'false' && !toc.s2.vis, toc);
    await ctx.close();

    // ---- 5. かくす ----
    ({ ctx, page } = await open(browser, origin, app, { mode: 'hidden' }));
    const hd = await chromeInfo(page); const hh = hd.items.find(i => i.id === 'donomanaHelpBtn');
    check(app + ' [かくす]: つかいかたボタンは display:none かつ inert', !!hh && hh.display === 'none' && hh.inert, hh);
    check(app + ' [かくす]: scannable / data-scan が外れている', !!hh && !hh.scannable && hh.scan === null, hh);
    const seq = await tabSequence(page, 70);
    check(app + ' [かくす]: Tabでつかいかたボタンに届かない', !seq.includes('donomanaHelpBtn'), seq.filter(x => x === 'donomanaHelpBtn').length);
    const hs = await scanIds(page);
    if (hs !== null) {
      const inScan = helpInScan(hs);
      if (inScan) leak.push(app);
      check(app + ' [かくす]: 走査候補につかいかたが出ない(既知の漏れ ' + [...EXPECTED_HELP_SCAN_LEAK].join(',') + ' は束4で直す。実測が既知と一致すること)', inScan === EXPECTED_HELP_SCAN_LEAK.has(app), { inScan, known: EXPECTED_HELP_SCAN_LEAK.has(app) });
    }
    // ---- 6. 印の2秒長押しで normal に戻る ----
    const c = await page.evaluate(() => { const r = document.getElementById('donomanaChromeMark').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.waitForTimeout(1000); await page.mouse.up(); await page.waitForTimeout(250);
    check(app + ' [長押し]: 1秒で離したら戻らない', (await chromeInfo(page)).mode === 'hidden');
    await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.waitForTimeout(2350); await page.mouse.up(); await page.waitForTimeout(450);
    const rs = await chromeInfo(page); const rh = rs.items.find(i => i.id === 'donomanaHelpBtn');
    check(app + ' [長押し]: 2秒で normal に戻る(保存値も normal)', rs.mode === 'normal' && (await page.evaluate(k => localStorage.getItem(k), KEY)) === 'normal', rs.mode);
    check(app + ' [長押し]: 戻ったつかいかたボタンは表示・scannable復元・inertなし・位置は既定と同一', !!rh && rh.display !== 'none' && !rh.inert && rh.scannable === hb.scannable && rh.scan === hb.scan && rh.x === hb.x && rh.y === hb.y, { rh, hb });
    const roc = await openClose(page);
    check(app + ' [長押し]: 戻ったあと、押して開き、Escで閉じられる', roc.s1 && roc.s1.exp === 'true' && roc.s1.vis && roc.s2 && roc.s2.exp === 'false' && !roc.s2.vis, roc);
    await ctx.close();
  }
  console.log('かくす中も走査候補につかいかたが残った教材(束4の対象): ' + (leak.join(', ') || 'なし'));
  info.forEach(l => console.log('  [記録] ' + l));
  console.log('結果: 合格 ' + pass + ' / 不合格 ' + fail);
  await browser.close(); server.close(); if (bsrv) bsrv.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
