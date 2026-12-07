// 着地先「絞り込み結果(#resultsSection)」と「お問い合わせ(#contactSection)」の見出しが、固定ヘッダー・固定の検索帯に隠れず見えることを確認する(Chromium)。
// 判定は anchor-landing-browser-test.js と同じ(見出しの中心点を最前面で受ける要素が見出し自身であること)。幅×モードも同じ。
// 着地の条件:
//   results-top    : ページ先頭で目的ボタン「時間」を押す(scrollIntoView。押した時点では検索帯はまだ貼り付いていない)
//   results-stuck  : 目的ボタンの位置までスクロールし、検索帯が貼り付いた状態で目的ボタン「時間」を押す
//   contact        : 他ページからの深リンクと同じく、index.html#contactSection を開く
// 使い方: node tools/all-materials-list/anchor-landing-targets-browser-test.js [ルート(省略時=リポジトリ)]   失敗があれば exit 1。
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const WIDTHS = [320, 360, 390, 430, 480, 600, 768, 820, 1024, 1280, 1920];
const MODES = ['normal', 'font-large', 'font-xlarge', 'hc-mode'];
const CASES = [
  { name: 'results-top', heading: '#heading-results', url: '/index.html', act: async p => { await p.click('.pe-btn--blue'); } },
  { name: 'results-stuck', heading: '#heading-results', url: '/index.html', act: async p => {
      await p.evaluate(() => document.getElementById('purposeEntry').scrollIntoView({ block: 'start' })); await p.waitForTimeout(300);
      await p.click('.pe-btn--blue'); } },
  { name: 'contact', heading: '#contactSection h2', url: '/index.html#contactSection', act: async p => { await p.evaluate(() => { location.hash = ''; location.hash = '#contactSection'; }); } }, // 文字サイズ等のモードを付けた後の寸法で着地させ直す
];
let pass = 0, fail = 0;
(async () => {
  const b = await chromium.launch();
  for (const c of CASES) for (const mode of MODES) {
    const slack = [];
    for (const w of WIDTHS) {
      const p = await b.newPage({ viewport: { width: w, height: 900 } });
      await p.goto('file://' + ROOT + c.url); await p.waitForTimeout(450);
      if (mode !== 'normal') await p.evaluate(m => document.body.classList.add(m), mode);
      await c.act(p); await p.waitForTimeout(1600); // scrollIntoView は smooth のため待つ
      const r = await p.evaluate(sel => {
        const h = document.querySelector(sel); const rc = h.getBoundingClientRect();
        const hit = document.elementFromPoint(rc.left + rc.width / 2, rc.top + rc.height / 2);
        const occ = Math.max(document.querySelector('header.site-header').getBoundingClientRect().bottom, document.querySelector('#search-area').getBoundingClientRect().bottom);
        return { visible: !!hit && h.contains(hit), gap: Math.round(rc.top - occ), top: Math.round(rc.top) };
      }, c.heading);
      if (r.visible) pass++; else { fail++; console.log(`  [FAIL] ${c.name} ${mode} ${w}px: 見出しが隠れている (上端=${r.top}, 隠れ域との差=${r.gap})`); }
      slack.push(`${w}:${r.gap}`);
      await p.close();
    }
    console.log(`  ${c.name} ${mode} 見出し上端と隠れ域の下端の差(px): ` + slack.join(' '));
  }
  await b.close();
  console.log(`anchor-landing-targets browser: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
