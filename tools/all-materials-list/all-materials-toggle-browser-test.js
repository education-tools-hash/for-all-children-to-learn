// トップページ「すべて」の重複解消 のブラウザ確認(Chromium)。HTTPで配信して実行する。
// 仕様(2026-12-28 承認): 下の一覧(#allMaterials「すべての教材」)を隠すのは、上のグリッドに全教材が並ぶ場面だけ。
//   隠す  : 分類「すべて」 / purposeEntryShowAll()(目的入口の「すべて表示」)
//   見える: 初期表示 / 目的ボタンで絞り込み / 検索語あり / 他の分類タブ
// 教材総数は apps-data.json から数える(固定値を書かない)。一覧のHTMLはDOMに残る(hidden で隠すだけ)。
// 使い方: node tools/all-materials-list/all-materials-toggle-browser-test.js [配信するルート(省略時=リポジトリ)]
// 出力: 合格/不合格の件数。失敗があれば exit 1。Automated headless Chromium のみ(iPad Safari・VoiceOver・スイッチ走査の実機確認ではない)。
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps-data.json'), 'utf-8'));
const TOTAL = (Array.isArray(raw) ? raw : raw.apps).length;
const MIME = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});
let pass = 0, fail = 0;
const check = (l, ok, d) => { if (ok) pass++; else { fail++; console.log('  [FAIL] ' + l + (d !== undefined ? ' — ' + d : '')); } };

// 一覧の状態: 実際に見えているか(描画の高さ・display)、hidden 属性、DOM内の項目数。グリッドの表示件数。
const state = page => page.evaluate(() => {
  const s = document.getElementById('allMaterials');
  const r = s.getBoundingClientRect();
  const cards = [...document.querySelectorAll('#appGrid-results .app-card:not(.card-hidden)')];
  return {
    shown: r.height > 0 && getComputedStyle(s).display !== 'none',
    hiddenAttr: s.hasAttribute('hidden'),
    items: s.querySelectorAll('a.all-materials-item').length,
    grid: cards.length,
    gridHrefs: new Set(cards.map(c => c.getAttribute('href'))).size,
  };
});
const settle = page => page.waitForTimeout(450);

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  const fresh = async () => { await page.goto(base + 'index.html', { waitUntil: 'load' }); await page.waitForTimeout(700); };
  const expectShown = async (label) => { const s = await state(page); check(`${label}: 一覧が見える`, s.shown && !s.hiddenAttr, JSON.stringify(s)); check(`${label}: 一覧の項目はDOMに${TOTAL}件ある`, s.items === TOTAL, String(s.items)); return s; };
  const expectHidden = async (label) => { const s = await state(page); check(`${label}: 一覧が実際に見えない(hidden属性+表示なし)`, !s.shown && s.hiddenAttr, JSON.stringify(s)); check(`${label}: 一覧のHTMLはDOMに${TOTAL}件残る`, s.items === TOTAL, String(s.items)); return s; };

  // 0. JSなし相当: サーバーが返すHTMLの一覧に hidden は付いていない(検索エンジン・JS無効の環境では今までどおり見える)
  const rawHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf-8');
  const secTag = rawHtml.match(/<section[^>]*id="allMaterials"[^>]*>/);
  check('配信HTMLの #allMaterials に hidden 属性は付いていない', !!secTag && !/\bhidden\b/.test(secTag[0]), secTag && secTag[0]);
  check('配信HTMLに一覧の項目が教材総数ぶんある', (rawHtml.slice(rawHtml.indexOf('id="allMaterials"')).match(/class="all-materials-item"/g) || []).length === TOTAL);

  // 1. 初期表示
  await fresh();
  let s = await expectShown('初期表示');
  check('初期表示: グリッドは総数より少ない(まずはこの数教材)', s.grid > 0 && s.grid < TOTAL, String(s.grid));

  // 2. 分類「すべて」
  await page.click('.filter-tab[data-cat="all"]'); await settle(page);
  s = await expectHidden('分類「すべて」');
  check(`分類「すべて」: グリッドの表示件数が総数(${TOTAL})と一致`, s.grid === TOTAL, String(s.grid));
  check('分類「すべて」: グリッド側に全教材への入口(重複なしのリンク)が残る', s.gridHrefs === TOTAL, String(s.gridHrefs));

  // 3. 他の分類タブ → 戻る → 「すべて」
  await page.click('.filter-tab[data-cat="sousaku"]'); await settle(page);
  s = await expectShown('他の分類タブ(創作)');
  check('他の分類タブ: グリッドは絞り込まれている', s.grid >= 1 && s.grid < TOTAL, String(s.grid));
  await page.click('.filter-tab[data-cat="all"]'); await settle(page);
  await expectHidden('他の分類タブ→「すべて」');

  // 4. 目的入口の「すべて表示」(purposeEntryShowAll)。他のタブから呼ぶ
  await page.click('.filter-tab[data-cat="gakushu"]'); await settle(page);
  await expectShown('学習タブ(すべて表示の前)');
  await page.evaluate(() => purposeEntryShowAll()); await settle(page);
  s = await expectHidden('目的入口の「すべて表示」');
  check('目的入口の「すべて表示」: グリッドの表示件数が総数と一致', s.grid === TOTAL, String(s.grid));

  // 5. 目的ボタンで絞り込み(内部的には「すべて」扱いだが一覧は見える)
  await page.click('.pe-btn--blue'); await settle(page);
  s = await expectShown('目的ボタンで絞り込み');
  check('目的ボタンで絞り込み: グリッドは絞り込まれている', s.grid >= 1 && s.grid < TOTAL, String(s.grid));

  // 6. 往復: 「すべて」→目的絞り込み→「すべて」
  await page.click('.filter-tab[data-cat="all"]'); await settle(page);
  await expectHidden('往復1: 目的絞り込み→「すべて」');
  await page.click('.pe-btn--blue'); await settle(page);
  await expectShown('往復1: 「すべて」→目的絞り込み');
  await page.evaluate(() => purposeEntryShowAll()); await settle(page);
  await expectHidden('往復1: 目的絞り込み→「すべて表示」');

  // 7. 検索語あり(「すべて」からの検索 → 検索語を消す往復)
  await page.click('.filter-tab[data-cat="all"]'); await settle(page);
  await expectHidden('往復2: 「すべて」');
  await page.fill('#searchInput', 'おえかき'); await settle(page);
  s = await expectShown('検索語あり(分類は「すべて」のまま)');
  check('検索語あり: グリッドは検索で絞り込まれている', s.grid >= 1 && s.grid < TOTAL, String(s.grid));
  await page.fill('#searchInput', ''); await settle(page);
  s = await expectHidden('往復2: 検索語を消す');
  check('往復2: 検索語を消すとグリッドは総数に戻る', s.grid === TOTAL, String(s.grid));
  // 検索で「全件に合っても」一覧は見える(件数の一致だけで判定しない): 全教材に共通しそうな語は使わず、検索語が空でないこと自体を検証
  await page.fill('#searchInput', 'おえかき'); await settle(page);
  await page.click('#clearBtn'); await settle(page);
  await expectHidden('検索を ✕ で消す(分類は「すべて」)');

  // 8. 初期表示からの検索 → 消す(分類は初期のまま)で一覧は見える
  await fresh();
  await page.fill('#searchInput', 'おえかき'); await settle(page);
  await expectShown('初期表示からの検索');
  await page.fill('#searchInput', ''); await settle(page);
  await expectShown('初期表示からの検索を消す');

  // 9. 検索 → 「すべて」タブ(検索語が残る場合は見える)
  await page.fill('#searchInput', 'おえかき'); await settle(page);
  await page.click('.filter-tab[data-cat="all"]'); await settle(page);
  s = await state(page);
  check('検索語が残ったまま「すべて」: 一覧は見える', s.shown && !s.hiddenAttr && s.grid < TOTAL, JSON.stringify(s));

  // 10. 目的絞り込み → 検索入力 → 検索を消す(その時点でグリッドが総数なら隠れる。表示とグリッドがずれない)
  await fresh();
  await page.click('.pe-btn--blue'); await settle(page);
  await page.fill('#searchInput', 'おえかき'); await settle(page);
  await expectShown('目的絞り込み→検索');
  await page.fill('#searchInput', ''); await settle(page);
  s = await state(page);
  check('目的絞り込み→検索→消す: 一覧の表示とグリッド件数がずれない(総数なら隠れ、絞り込みなら見える)', (s.grid === TOTAL) === (!s.shown), JSON.stringify(s));

  // 11. 横はみ出し: 375px と 200%拡大(初期表示・「すべて」)
  const overflow = async (label, zoom) => {
    const p = await browser.newPage({ viewport: { width: 375, height: 667 } });
    await p.goto(base + 'index.html', { waitUntil: 'load' }); await p.waitForTimeout(700);
    if (label === 'すべて') { await p.click('.filter-tab[data-cat="all"]'); await p.waitForTimeout(450); }
    if (zoom !== 1) { await p.evaluate(z => { document.documentElement.style.zoom = z; }, zoom); await p.waitForTimeout(250); }
    const m = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    await p.close();
    console.log(`  scrollWidth 375px ${label} 拡大${zoom * 100}%: ${m.sw} (clientWidth ${m.cw})`);
    return m;
  };
  // 100%は viewport 以内。200%拡大は既存のはみ出しがあり得る(変更前 main でも同じ値)ため、「初期表示より増えない」を判定し、実測値は出力に残す。
  const ov = {};
  for (const label of ['初期', 'すべて']) for (const z of [1, 2]) ov[label + z] = await overflow(label, z);
  for (const label of ['初期', 'すべて']) check(`375px ${label} 拡大100%: 横はみ出しなし`, ov[label + 1].sw <= ov[label + 1].cw, `${ov[label + 1].sw}/${ov[label + 1].cw}`);
  check('375px 「すべて」 拡大200%: 初期表示より横幅が増えていない(既存のはみ出しは別途切り分け)', ov['すべて2'].sw <= ov['初期2'].sw, `${ov['すべて2'].sw} > ${ov['初期2'].sw}`);

  check('JSエラーなし', errors.length === 0, errors.join('|'));
  await page.close(); await browser.close(); server.close();
  console.log(`all-materials-toggle browser: ${pass} passed, ${fail} failed (教材総数=${TOTAL}, apps-data.jsonから算出)`);
  process.exit(fail ? 1 : 0);
})();
