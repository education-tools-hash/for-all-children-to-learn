// 着地先「検索入力欄(#search-area、ヒーローの「教材をさがす」)」と「プライバシーポリシー(#privacySection、フッターとお問い合わせ欄の2か所のリンク)」が、
// 固定ヘッダーに隠れず見えることを確認する(Chromium)。判定は anchor-landing-browser-test.js と同じ(中心点を最前面で受ける要素が対象自身であること)。
//   search       : 虫眼鏡・入力欄(「さがす…」の文字の置き場)の中心を最前面で受けるのが検索ボックスの内側で、検索ボックスの上端がヘッダーの下端以下、下端が画面内
//   privacy-foot / privacy-info : 開閉ボタン(見出し「🔒 プライバシーポリシー」)と最初の h4(「1. 運営者について」)の中心が最前面で、画面内
// 使い方: node tools/all-materials-list/anchor-landing-search-privacy-browser-test.js [ルート(省略時=リポジトリ)]   失敗があれば exit 1。
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const WIDTHS = [320, 360, 390, 430, 480, 600, 768, 820, 1024, 1180, 1280, 1440, 1920];
const MODES = ['normal', 'font-large', 'font-xlarge', 'hc-mode'];
const H = 900;
const CASES = [
  { name: 'search', act: async p => { await p.click('a.btn.btn-primary[href="#search-area"]'); },
    check: () => {
      const hb = document.querySelector('header.site-header').getBoundingClientRect().bottom;
      const box = document.querySelector('.search-box').getBoundingClientRect();
      // 虫眼鏡は入力欄に重ねて置かれているため、虫眼鏡・入力欄の中心を最前面で受けるのが「検索ボックスの内側」(=ヘッダー等に覆われていない)であることを見る
      const inBox = el => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && document.querySelector('.search-box').contains(hit); };
      const ok = inBox(document.querySelector('.search-icon')) && inBox(document.getElementById('searchInput')) && box.top >= hb - 0.5 && box.bottom <= innerHeight;
      return { ok, gap: Math.round(box.top - hb) };
    } },
  ...[['privacy-foot', 'footer a[href="#privacySection"]'], ['privacy-info', 'p.info-note a[href="#privacySection"]']].map(([name, sel]) => ({
    name, act: async p => { await p.evaluate(() => { document.getElementById('privacyBody').classList.remove('open'); }); const l = p.locator(sel).first(); await l.scrollIntoViewIfNeeded(); await p.waitForTimeout(500); await l.click(); },
    check: () => {
      const hb = document.querySelector('header.site-header').getBoundingClientRect().bottom;
      const sb = document.querySelector('#search-area').getBoundingClientRect().bottom;
      const occ = Math.max(hb, sb);
      const vis = el => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && el.contains(hit) && r.top >= occ - 0.5 && r.bottom <= innerHeight; };
      const t = document.querySelector('.privacy-toggle'), h4 = document.querySelector('#privacyBody h4');
      return { ok: vis(t) && vis(h4), gap: Math.round(t.getBoundingClientRect().top - occ) };
    } })),
];
let pass = 0, fail = 0;
(async () => {
  const b = await chromium.launch();
  for (const c of CASES) for (const mode of MODES) {
    const slack = [];
    for (const w of WIDTHS) {
      const p = await b.newPage({ viewport: { width: w, height: H } });
      await p.goto('file://' + ROOT + '/index.html'); await p.waitForTimeout(450);
      if (mode !== 'normal') await p.evaluate(m => document.body.classList.add(m), mode);
      await c.act(p);
      let y = -1; for (let i = 0; i < 40; i++) { await p.waitForTimeout(100); const n = await p.evaluate(() => scrollY); if (n === y) break; y = n; } // smooth スクロールの停止を待つ
      const r = await p.evaluate(c.check);
      if (r.ok) pass++; else { fail++; console.log(`  [FAIL] ${c.name} ${mode} ${w}px: 隠れている (隠れ域との差=${r.gap})`); }
      slack.push(`${w}:${r.gap}`);
      await p.close();
    }
    console.log(`  ${c.name} ${mode} 上端と隠れ域の下端の差(px): ` + slack.join(' '));
  }
  await b.close();
  console.log(`anchor-landing-search-privacy browser: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
