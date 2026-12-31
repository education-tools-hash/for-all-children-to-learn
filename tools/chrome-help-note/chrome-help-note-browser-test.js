// 周辺ボタン共通化 束5(つかいかたへの追記と、説明を開いたときの周辺ボタンの重なり)の確認(Chromium)。HTTPで配信して実行する。
//   1. つかいかたのある18教材で、追記文が1回だけ・見出し「🔘 がめんの ボタン」と囲みが1つ。ほかの教材には入っていない
//   2. 追記のブロックを除くと、変更前(BASELINE_DIR)のファイルと完全に同一(既存の説明は変えていない)
//   3. つかいかたを開くと、見出しと囲み(背景つき)と追記文が見え、説明の内側にある。説明の最後までスクロールして届く
//   4. 説明を開いている間、周辺ボタンが説明の文字の上に重ならない
//      (歯車と設定パネルも隠す。説明を開いている間は設定を開けず、閉じれば歯車が戻って設定を開ける。重なりの判定: 見えている周辺ボタンの矩形と、説明の中の文字の矩形が交わり、かつ交点の最前面がそのボタンであるもの)
//   5. とじる操作に届き、閉じると周辺ボタンがこれまでどおり見えて押せる(aria-expanded も戻る)。Esc で閉じても同じ
//   6. 設定パネルの項目名が「🔘 がめんの ボタン」
//   7. 通常の幅・iPadの幅・375px・200%拡大(188px)で確認する
// 使い方: node tools/chrome-help-note/chrome-help-note-browser-test.js [配信するルート]   BASELINE_DIR=<変更前のチェックアウト>
// 自動の headless Chromium のみ(iPad Safari・VoiceOver の実機確認ではない)。失敗があれば exit 1。
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const BASE = process.env.BASELINE_DIR ? path.resolve(process.env.BASELINE_DIR) : null;
const NOTE = 'がめんの ボタンは、せっていの はぐるまから「うすく」「かくす」にできます。かくしたときは、右下の しるしを 2びょう おしつづけると もどります。';
const HEAD = '🔘 がめんの ボタン';
const CTRL = { 'bosai-app': 'help-modal', 'cashless-app': 'helpSheet', 'cup_game': 'helpOverlay', 'dotchiga-ii-app': 'helpPanel', 'hiragana-learn': 'help', 'janken-app': 'howto-overlay', 'junban-miyou-app': 'helpPanel', 'katachi-awase-app': 'helpPanel', 'katakana-app': 'help', 'kurabeyou-app': 'helpPanel', 'matching-app': 'how-ov', 'miru-hirogaru-app': 'helpPanel', 'mitsukete-touch-app': 'helpPanel', 'ongaku-app': 'modal-help', 'ringo-potton-app': 'helpSheet', 'sakana-tsuri': 'helpPanel', 'sawatte-hirogaru-app': 'helpOverlay', 'tokei-app': 'helpModal' };
const CLOSE = { 'bosai-app': '#help-close-btn', 'cashless-app': '#helpClose', 'cup_game': '#helpCloseBtn', 'dotchiga-ii-app': '#helpCloseBtn', 'hiragana-learn': '#helpCloseBtn', 'janken-app': '.howto-close', 'junban-miyou-app': '#helpCloseBtn', 'katachi-awase-app': '#helpCloseBtn', 'katakana-app': '#helpCloseBtn', 'kurabeyou-app': '#helpCloseBtn', 'matching-app': '#btn-close-how', 'miru-hirogaru-app': '#helpCloseBtn', 'mitsukete-touch-app': '#helpCloseBtn', 'ongaku-app': '#help-close-btn', 'ringo-potton-app': '#helpClose', 'sakana-tsuri': '#helpCloseBtn', 'sawatte-hirogaru-app': '#helpCloseBtn', 'tokei-app': '#helpCloseBtn' };
const HELP_APPS = Object.keys(CTRL);
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps-data.json'), 'utf-8'));
const ALL = (Array.isArray(data) ? data : data.apps).map(a => a.filename).filter(f => fs.existsSync(path.join(ROOT, f + '.html')));
const MIME = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});
let pass = 0, fail = 0;
const check = (l, ok, d) => { if (ok) pass++; else { fail++; console.log('  [FAIL] ' + l + (d !== undefined ? ' — ' + (typeof d === 'string' ? d : JSON.stringify(d)) : '')); } };
const count = (s, sub) => s.split(sub).length - 1;
const NOTE_BLOCK = /[ \t]*<!-- help-chrome-note: 自動挿入 \(generate\.js\) -->[\s\S]*?<!-- \/help-chrome-note -->\n/;
// 見えている周辺ボタンのうち、説明の中の文字に重なって最前面にあるものを返す
const overlaps = (page, id) => page.evaluate(id => {
  const box = document.getElementById(id), hit = [];
  const btns = [...document.querySelectorAll('[data-donomana-chrome]')].filter(e => { const x = getComputedStyle(e), q = e.getBoundingClientRect(); return x.display !== 'none' && x.visibility !== 'hidden' && q.width > 0 && q.height > 0; });
  const rects = []; const wk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT); let n;
  while ((n = wk.nextNode())) { if (!n.textContent.trim()) continue; const rg = document.createRange(); rg.selectNodeContents(n); for (const q of rg.getClientRects()) { if (q.width < 2 || q.height < 2 || q.bottom < 0 || q.top > innerHeight || q.right < 0 || q.left > innerWidth) continue; rects.push(q); } }
  for (const e of btns) { const q = e.getBoundingClientRect(); for (const t of rects) { const ix = Math.min(q.right, t.right) - Math.max(q.left, t.left), iy = Math.min(q.bottom, t.bottom) - Math.max(q.top, t.top); if (ix > 2 && iy > 2) { const top = document.elementFromPoint(Math.max(q.left, t.left) + ix / 2, Math.max(q.top, t.top) + iy / 2); if (top && (top === e || e.contains(top))) { hit.push(e.id || e.className); break; } } } }
  return { visible: btns.length, hit };
}, id);
const chromeState = page => page.evaluate(() => [...document.querySelectorAll('[data-donomana-chrome]')].map(e => { const x = getComputedStyle(e); return { id: e.id || e.className, display: x.display, vis: x.visibility }; }));
(async () => {
  check('つかいかたのある教材は18', HELP_APPS.length === 18);
  for (const app of ALL) {
    const t = fs.readFileSync(path.join(ROOT, app + '.html'), 'utf-8');
    const n = count(t, NOTE);
    if (HELP_APPS.includes(app)) {
      check(app + ': ソースに追記文・見出し・囲みが1つずつ', n === 1 && count(t, '<!-- help-chrome-note: 自動挿入 (generate.js) -->') === 1 && count(t, '<!-- /help-chrome-note -->') === 1 && count(t, 'data-donomana-help-note="chrome"') === 1 && count(t, '>' + HEAD + '</h4>') === 1, n);
      if (BASE) {
        const b = fs.readFileSync(path.join(BASE, app + '.html'), 'utf-8');
        const strip = s => s.replace(NOTE_BLOCK, '').replace(/<!-- a11y-panel: 自動挿入 \(generate\.js\) -->[\s\S]*?<!-- \/a11y-panel -->/, '');
        // 追記のブロックと、共通パネルのブロック(設定パネルの項目名・重なりの規則。別のハッシュテストで確認)を除くと、変更前と同一
        check(app + ': 追記と共通パネルのブロックを除くと変更前と同一(既存の部分は変えていない)', strip(t) === strip(b), { lenNow: t.length, lenBase: b.length });
      }
    } else check(app + ': つかいかたの無い教材には追記が入っていない', n === 0 && !t.includes('help-chrome-note') && !t.includes('data-donomana-help-note'), n);
    check(app + ': 設定パネルの項目名が「' + HEAD + '」で、🧩 は残っていない', t.includes('">' + HEAD + '</div>') && !t.includes('🧩 がめんの ボタン'));
  }
  await new Promise(r => srv.listen(0, r));
  const origin = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  for (const app of HELP_APPS) {
    for (const [w, h, tag] of [[1280, 800, '通常'], [1024, 768, 'iPad横'], [834, 1194, 'iPad縦'], [375, 667, '375px'], [188, 420, '200%拡大(188px)']]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h } });
      const page = await ctx.newPage();
      await page.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
      await page.goto(origin + '/' + app + '.html', { waitUntil: 'domcontentloaded', timeout: 20000 });
      await page.waitForTimeout(500);
      const T = app + ' [' + tag + ']';
      try {
        const before = await chromeState(page);
        const shown = before.filter(s => s.display !== 'none').map(s => s.id);
        for (const how of ['btn', 'esc']) {
          await page.evaluate(() => document.getElementById('donomanaHelpBtn').click());
          await page.waitForTimeout(450);
          const g = await page.evaluate(([NOTE, HEAD]) => {
            const box = document.querySelector('[data-donomana-help-note="chrome"]');
            if (!box) return { n: 0 };
            box.scrollIntoView({ block: 'center' });
            const r = box.getBoundingClientRect(), cs = getComputedStyle(box), h = box.querySelector('h4'), p = box.querySelector('p');
            let a = box, dlg = null; while (a) { if (a.getAttribute && (a.getAttribute('role') === 'dialog' || /help|howto|how-ov|sheet|modal/i.test(a.id + ' ' + a.className))) { dlg = a; break; } a = a.parentElement; }
            return { n: document.querySelectorAll('[data-donomana-help-note="chrome"]').length, vis: r.width > 0 && r.height > 0 && cs.visibility !== 'hidden', l: Math.round(r.left), r: Math.round(r.right), vw: innerWidth, bg: cs.backgroundColor !== 'rgba(0, 0, 0, 0)', head: h && h.textContent, text: p && p.textContent, inDlg: !!dlg && dlg.getBoundingClientRect().width > 0, ae: document.getElementById('donomanaHelpBtn').getAttribute('aria-expanded') };
          }, [NOTE, HEAD]);
          if (how === 'btn') {
            check(T + ': 見出しと囲み(背景つき)と追記文が1つ見え、説明の内側にある', g.n === 1 && g.vis && g.bg && g.head === HEAD && g.text === NOTE && g.inDlg && g.ae === 'true', g);
            check(T + ': 追記が画面の横にはみ出さない', g.l >= 0 && g.r <= g.vw, g);
            const o = await overlaps(page, CTRL[app]);
            check(T + ': 説明を開いている間、周辺ボタンが説明の文字に重ならない', o.hit.length === 0, o);
            const st = await chromeState(page);
            check(T + ': 説明を開いている間、歯車を含む周辺ボタンと設定パネルがすべて隠れている', st.filter(s => shown.includes(s.id)).every(s => s.vis === 'hidden') && await page.evaluate(() => getComputedStyle(document.getElementById('donomanaA11yPanel')).visibility === 'hidden'), st.filter(s => shown.includes(s.id) && s.vis !== 'hidden'));
            // とじる操作に届く
            const reach = await page.evaluate(sel => { const b = document.querySelector(sel); if (!b) return { err: 'no close' }; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { ok: !!t && (t === b || b.contains(t)), w: Math.round(r.width), h: Math.round(r.height) }; }, CLOSE[app]);
            check(T + ': とじる操作に届く(最前面にある)', reach.ok, reach);
            await page.evaluate(sel => document.querySelector(sel).click(), CLOSE[app]);
          } else await page.keyboard.press('Escape');
          await page.waitForTimeout(450);
          const after = await chromeState(page);
          const back = await page.evaluate(() => document.getElementById('donomanaHelpBtn').getAttribute('aria-expanded'));
          check(T + ': ' + (how === 'btn' ? 'とじるで' : 'Escで') + '閉じると、周辺ボタンが元どおり(表示・見える)に戻り、aria-expanded も戻る', back === 'false' && after.every((s, i) => s.display === before[i].display && s.vis === before[i].vis), { back, diff: after.filter((s, i) => s.display !== before[i].display || s.vis !== before[i].vis) });
          const press = await page.evaluate(() => { const b = document.getElementById('donomanaHelpBtn'); const r = b.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.width > 0 && !!t && (t === b || b.contains(t)); });
          check(T + ': 閉じた後、つかいかたボタンが押せる位置・最前面にある(' + (how === 'btn' ? 'とじる' : 'Esc') + ')', press);
          if (shown.includes('donomanaA11yBtn')) {
            await page.click('#donomanaA11yBtn', { timeout: 3000 }).catch(() => {});
            await page.waitForTimeout(250);
            const op = await page.evaluate(() => { const p = document.getElementById('donomanaA11yPanel'); return p.style.display === 'block' && getComputedStyle(p).visibility === 'visible'; });
            check(T + ': 閉じた後、歯車で設定パネルが開ける(' + (how === 'btn' ? 'とじる' : 'Esc') + ')', op);
            if (op) { await page.click('#donomanaA11yBtn').catch(() => {}); await page.waitForTimeout(200); }
          }
        }
        // 設定パネルの項目名
        await page.click('#donomanaA11yBtn'); await page.waitForTimeout(200);
        const lab = await page.evaluate(() => document.getElementById('donomanaChromeRow').firstElementChild.textContent.trim());
        check(T + ': 設定パネルの項目名が「' + HEAD + '」', lab === HEAD, lab);
      } catch (e) { check(T + ': 確認でエラー', false, String(e.message).slice(0, 160)); }
      await ctx.close();
    }
  }
  await browser.close(); srv.close();
  console.log('合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})();
