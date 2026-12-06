// 「すべての教材」一覧のブラウザ確認(Chromium)。HTTPで配信して実行する(wizard.html が apps-data.json を fetch するため)。
// 使い方: node tools/all-materials-list/all-materials-list-browser-test.js [配信するルート(省略時=リポジトリ)]
// 出力: 各幅での一覧の表示確認・絞り込みとの非連動・おえかきの検索/質問3・ページ高さ。失敗があれば exit 1。
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const apps = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps-data.json'), 'utf-8'));
const MIME = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});
let pass = 0, fail = 0;
const check = (l, ok, d) => { if (ok) pass++; else { fail++; console.log('  [FAIL] ' + l + (d ? ' — ' + d : '')); } };
const VIEWS = [['PC', 1280, 800], ['タブレット', 768, 1024], ['スマホ', 390, 780]];
const hasList = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf-8').includes('id="allMaterials"');
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  for (const [name, w, h] of VIEWS) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = []; page.on('pageerror', e => errors.push(String(e)));
    await page.goto(base + 'index.html', { waitUntil: 'load' });
    await page.waitForTimeout(800);
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    console.log(`  ページ高さ(初期表示) ${name}(${w}px): ${height}px`);
    check(`${name}: JSエラーなし`, errors.length === 0, errors.join('|'));
    if (!hasList) { await page.close(); continue; }
    const info = await page.evaluate(() => {
      const sec = document.getElementById('allMaterials');
      const heads = [...sec.querySelectorAll('h3')].map(h => h.textContent);
      const items = [...sec.querySelectorAll('a.all-materials-item')];
      const small = items.filter(a => { const r = a.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).length;
      const cols = new Set(items.map(a => Math.round(a.getBoundingClientRect().left))).size;
      return { visible: sec.getBoundingClientRect().height > 0, heads, items: items.length, small, cols, overflowX: document.documentElement.scrollWidth > innerWidth };
    });
    check(`${name}: 一覧が表示され見出し8つ・項目${apps.length}`, info.visible && info.heads.length === 8 && info.items === apps.length, JSON.stringify(info.heads.length) + '/' + info.items);
    check(`${name}: 項目のタップ領域が44px以上`, info.small === 0, info.small + '件');
    check(`${name}: 横スクロールなし`, !info.overflowX);
    console.log(`    列数=${info.cols} 見出し: ` + info.heads.join(' / '));
    if (name === 'PC') await page.screenshot({ path: process.env.SHOT_DIR ? path.join(process.env.SHOT_DIR, 'list-pc.png') : '/dev/null', clip: undefined }).catch(() => {});
    // 非連動: 検索・分類タブ・目的ボタン
    const listCount = () => page.evaluate(() => { const s = document.getElementById('allMaterials'); return s.classList.contains('hidden') || getComputedStyle(s).display === 'none' ? 0 : s.querySelectorAll('a.all-materials-item').length; });
    await page.fill('#searchInput', 'おえかき'); await page.waitForTimeout(500);
    const cardsAfterSearch = await page.evaluate(() => [...document.querySelectorAll('#appGrid-results .app-card:not(.card-hidden), .app-card:not(.card-hidden)')].map(c => c.getAttribute('href')));
    check(`${name}: 検索「おえかき」でカードが絞り込まれる`, cardsAfterSearch.length >= 1 && cardsAfterSearch.length < apps.length && cardsAfterSearch.some(h => /drawing-app/.test(h)), cardsAfterSearch.join(','));
    check(`${name}: 検索中も一覧は${apps.length}件のまま`, (await listCount()) === apps.length);
    await page.fill('#searchInput', '表現'); await page.waitForTimeout(500);
    const hy = await page.evaluate(() => [...document.querySelectorAll('.app-card:not(.card-hidden)')].map(c => c.getAttribute('href')));
    check(`${name}: 検索「表現」でおえかきひろばが当たる`, hy.some(h => /drawing-app/.test(h)), hy.join(','));
    await page.fill('#searchInput', ''); await page.waitForTimeout(400);
    await page.click('.filter-tab[data-cat="sousaku"]'); await page.waitForTimeout(400);
    const tabCards = await page.evaluate(() => document.querySelectorAll('.app-card:not(.card-hidden)').length);
    check(`${name}: 分類タブ「創作」で絞り込まれる`, tabCards >= 1 && tabCards < apps.length, String(tabCards));
    check(`${name}: タブ操作後も一覧は${apps.length}件のまま`, (await listCount()) === apps.length);
    await page.click('.pe-btn--blue'); await page.waitForTimeout(600);
    const peCards = await page.evaluate(() => document.querySelectorAll('.app-card:not(.card-hidden)').length);
    check(`${name}: 目的ボタン「時間」で絞り込まれる`, peCards >= 1 && peCards < apps.length, String(peCards));
    check(`${name}: 目的ボタン後も一覧は${apps.length}件のまま`, (await listCount()) === apps.length);
    // 「教材の一覧を飛ばす」: フォーカス可能・押すと入力方法セクションへ
    if (hasList) {
      const skip = page.locator('a.all-materials-skip');
      await skip.focus();
      check(`${name}: 飛ばすリンクにフォーカスできる`, await page.evaluate(() => document.activeElement.classList.contains('all-materials-skip')));
      await page.keyboard.press('Enter'); await page.waitForTimeout(400);
      const top = await page.evaluate(() => document.getElementById('inputMethodSection').getBoundingClientRect().top);
      check(`${name}: 飛ばすリンクで「入力方法から探す」へ移動`, top >= -2 && top < h, String(top));
    }
    await page.close();
  }
  // 「3つの質問」質問3: つくる・表現する → おえかきひろばが出る
  const page = await browser.newPage({ viewport: { width: 390, height: 780 } });
  await page.goto(base + 'wizard.html', { waitUntil: 'load' }); await page.waitForTimeout(600);
  await page.click("button[onclick*=\"answer(this, 1, 'any')\"]"); await page.waitForTimeout(300);
  await page.click("button[onclick*=\"answer(this, 2, '創作表現')\"]"); await page.waitForTimeout(300);
  await page.click("button[onclick*=\"answer(this, 3, 'create')\"]"); await page.waitForTimeout(800);
  const rec = await page.evaluate(() => { const b = document.getElementById('resultBody'); const g = b.querySelector('.result-group-title'); return { text: b.textContent, tags: document.getElementById('resultTags').textContent, rec: [...b.querySelectorAll('a')].map(a => a.textContent.trim().slice(0, 20)) }; });
  check('質問3「つくる・表現する」でおえかきひろばが出る', /おえかきひろば/.test(rec.text), rec.text.slice(0, 120));
  check('質問3の選択ラベルが「つくる・表現する（図工・音楽）」', /つくる・表現する（図工・音楽）/.test(rec.tags), rec.tags);
  await page.close();
  await browser.close(); server.close();
  console.log(`all-materials-list browser: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
