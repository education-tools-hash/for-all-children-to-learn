// 「教材の一覧を飛ばす」を押した直後に、着地先「入力方法から探す」の見出しが固定ヘッダー・固定の検索帯に隠れず見えることを確認する(Chromium)。
// 判定は、見出しの中心点を最前面で受ける要素が見出し自身(の内側)であること(elementFromPoint)。余白(見出しの上端と隠れ域の下端の差)も出力する。
// 使い方: node tools/all-materials-list/anchor-landing-browser-test.js [ルート(省略時=リポジトリ)]   失敗があれば exit 1。
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const WIDTHS = [320, 360, 390, 430, 480, 600, 768, 820, 1024, 1280, 1920];
const MODES = ['normal', 'font-large', 'font-xlarge', 'hc-mode'];
let pass = 0, fail = 0;
(async () => {
  const b = await chromium.launch();
  for (const mode of MODES) {
    const slack = [];
    for (const w of WIDTHS) {
      const p = await b.newPage({ viewport: { width: w, height: 900 } });
      await p.goto('file://' + ROOT + '/index.html'); await p.waitForTimeout(350);
      if (mode !== 'normal') await p.evaluate(m => document.body.classList.add(m), mode);
      await p.click('a.all-materials-skip'); await p.waitForTimeout(600);
      const r = await p.evaluate(() => {
        const h = document.getElementById('heading-input-method'); const rc = h.getBoundingClientRect();
        const hit = document.elementFromPoint(rc.left + rc.width / 2, rc.top + rc.height / 2);
        const occ = Math.max(document.querySelector('header.site-header').getBoundingClientRect().bottom, document.querySelector('#search-area').getBoundingClientRect().bottom);
        return { visible: !!hit && h.contains(hit), gap: Math.round(rc.top - occ), top: Math.round(rc.top), hash: location.hash };
      });
      const ok = r.visible && r.hash === '#inputMethodSection';
      if (ok) pass++; else { fail++; console.log(`  [FAIL] ${mode} ${w}px: 見出しが隠れている/移動していない (上端=${r.top}, 隠れ域との差=${r.gap}, hash=${r.hash})`); }
      slack.push(`${w}:${r.gap}`);
      await p.close();
    }
    console.log(`  ${mode} 見出し上端と隠れ域の下端の差(px): ` + slack.join(' '));
  }
  await b.close();
  console.log(`anchor-landing browser: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
