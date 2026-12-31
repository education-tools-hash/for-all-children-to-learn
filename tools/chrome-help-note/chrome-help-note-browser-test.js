// 周辺ボタン共通化 束5(つかいかたへの追記)の確認(Chromium)。HTTPで配信して実行する。
//   1. つかいかたのある18教材すべてで、追記文が説明の中に1回だけ入っている(ソースにも画面にも)。ほかの教材には入っていない
//   2. 追記を除くと、変更前(BASELINE_DIR)のファイルと完全に同一(既存の説明の既存の部分は変えていない)
//   3. つかいかたを開くと追記文が見え、説明の中(開いた説明の内側)にある
//   4. 375px と 200%拡大(188px)で、追記文が画面の横にはみ出さず、折り返して読める
// 使い方: node tools/chrome-help-note/chrome-help-note-browser-test.js [配信するルート]   BASELINE_DIR=<変更前のチェックアウト>
// 自動の headless Chromium のみ(iPad Safari・VoiceOver の実機確認ではない)。失敗があれば exit 1。
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const BASE = process.env.BASELINE_DIR ? path.resolve(process.env.BASELINE_DIR) : null;
const NOTE = 'がめんの ボタンは、せっていの はぐるまから「うすく」「かくす」にできます。かくしたときは、右下の しるしを 2びょう おしつづけると もどります。';
const HELP_APPS = ['bosai-app', 'cashless-app', 'cup_game', 'dotchiga-ii-app', 'hiragana-learn', 'janken-app', 'junban-miyou-app', 'katachi-awase-app', 'katakana-app', 'kurabeyou-app', 'matching-app', 'miru-hirogaru-app', 'mitsukete-touch-app', 'ongaku-app', 'ringo-potton-app', 'sakana-tsuri', 'sawatte-hirogaru-app', 'tokei-app'];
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
(async () => {
  // 1・2: ソースの確認
  check('つかいかたのある教材は18', HELP_APPS.length === 18);
  for (const app of ALL) {
    const t = fs.readFileSync(path.join(ROOT, app + '.html'), 'utf-8');
    const n = count(t, NOTE);
    if (HELP_APPS.includes(app)) {
      check(app + ': ソースに追記文が1回だけ', n === 1 && count(t, '<!-- help-chrome-note: 自動挿入 (generate.js) -->') === 1 && count(t, '<!-- /help-chrome-note -->') === 1, n);
      if (BASE) {
        const stripped = t.replace(/[ \t]*<!-- help-chrome-note: 自動挿入 \(generate\.js\) -->[\s\S]*?<!-- \/help-chrome-note -->\n/, '');
        const b = fs.readFileSync(path.join(BASE, app + '.html'), 'utf-8');
        check(app + ': 追記を除くと変更前と完全に同一(既存の部分は変えていない)', stripped === b, { lenNow: stripped.length, lenBase: b.length });
      }
    } else check(app + ': つかいかたの無い教材には追記が入っていない', n === 0 && !t.includes('help-chrome-note'), n);
  }
  await new Promise(r => srv.listen(0, r));
  const origin = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  for (const app of HELP_APPS) {
    for (const [w, h, tag] of [[1280, 800, '通常'], [375, 667, '375px'], [188, 420, '200%拡大(188px)']]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h } });
      const page = await ctx.newPage();
      await page.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
      await page.goto(origin + '/' + app + '.html', { waitUntil: 'domcontentloaded', timeout: 20000 });
      await page.waitForTimeout(500);
      try {
        await page.evaluate(() => document.getElementById('donomanaHelpBtn').click());
        await page.waitForTimeout(500);
        const g = await page.evaluate(NOTE => {
          const cand = [...document.querySelectorAll('p,div')].filter(e => e.children.length === 0 || e.tagName === 'P').filter(e => e.textContent.trim() === NOTE);
          if (cand.length !== 1) return { n: cand.length };
          const el = cand[0]; el.scrollIntoView({ block: 'center' });
          const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
          // 開いた説明の内側か: 祖先に、表示されていて role=dialog / 説明の入れ物がある
          let a = el, dlg = null; while (a) { if (a.getAttribute && (a.getAttribute('role') === 'dialog' || /help|howto|how-ov|sheet|modal/i.test(a.id + ' ' + a.className))) { dlg = a; break; } a = a.parentElement; }
          return { n: 1, l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vis: r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none', inDlg: !!dlg && dlg.getBoundingClientRect().width > 0, docOverflow: document.documentElement.scrollWidth > innerWidth + 1, fs: cs.fontSize };
        }, NOTE);
        check(app + ' [' + tag + ']: つかいかたを開くと追記文が1つ見える・説明の内側にある', g.n === 1 && g.vis && g.inDlg, g);
        check(app + ' [' + tag + ']: 追記文が画面の横にはみ出さない・折り返して読める', g.n === 1 && g.l >= 0 && g.r <= g.vw && g.h > 0, g);
      } catch (e) { check(app + ' [' + tag + ']: 確認でエラー', false, String(e.message).slice(0, 150)); }
      await ctx.close();
    }
  }
  await browser.close(); srv.close();
  console.log('合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})();
