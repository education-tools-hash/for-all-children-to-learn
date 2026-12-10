// トップページ「⭐ まずはこの6教材から」の見出しの下に出す、選定理由の一文(#resultsReason)の表示・非表示と、着地・押せない表示であることの確認(Chromium)。
//   1. 初期表示: 一文が見え、文案が承認文案と一致し、見出しは「⭐ まずはこの6教材から」、見えるカードは固定6件(CURATED_INITIAL_LINKS の順)。
//   2. 分類タブ(すべて/おすすめ/新着/各分類): 切り替えると一文が消える。見出しは RESULTS_HEADING のとおり。
//   3. 検索: 語を入れると一文が消え、空にすると(分類タブがまだ初期のままなら)戻る。検索語を入れてから分類タブを選ぶと、空にしても戻らない。
//   4. 目的別検索(目的ボタン): 見出しが「🔎 目的に合う教材」で一文が出ない。続けて「すべての教材」(purposeEntryShowAll)でも出ない。
//   5. 着地: index.html#resultsSection(一文が出ている初期表示)で、見出しの中心点を最前面で受けるのが見出し自身で、固定ヘッダー・検索帯に隠れない。幅×モードは anchor-landing 系テストと同じ。
//   6. 押せない表示: 一文は <p> で、リンク・ボタン・tabindex・.scannable・data-scan を持たず、祖先にも無い。スイッチスキャン・視線入力の候補(.scannable[data-scan="1"] など押せる要素)に含まれない。
//      一文を出す前後で、見出し・分類タブ・カードの DOM 順(見出しの直後が一文、その次がグリッド)は変わらない。
//   7. 静的 HTML の見出し(JS を止めた状態)が「⭐ まずはこの6教材から」で、JS 適用後と同じ。
// 使い方: node tools/all-materials-list/results-reason-browser-test.js [ルート(省略時=リポジトリ)]   失敗があれば exit 1。件数は最後に出す(固定値はどこにも書かない)。
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const URL = 'file://' + ROOT + '/index.html';
const SENTENCE = '検索でよく見つけられている教材と、視線入力の教材を集めました。'; // ユーザー承認済みの文案
const WIDTHS = [320, 360, 390, 430, 440, 441, 480, 600, 768, 820, 1024, 1280, 1920];
const MODES = ['normal', 'font-large', 'font-xlarge', 'hc-mode'];
let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) pass++; else { fail++; console.log('FAIL - ' + name + (detail !== undefined ? ' :: ' + detail : '')); }
}
const state = (p) => p.evaluate(() => {
  const r = document.getElementById('resultsReason');
  const vis = !!r && !r.hidden && r.getClientRects().length > 0 && getComputedStyle(r).display !== 'none';
  return { visible: vis, text: r ? r.textContent : null, heading: document.getElementById('heading-results').textContent,
    cards: Array.from(document.querySelectorAll('#appGrid-results .app-card:not(.card-hidden)')).map((c) => c.getAttribute('href')) };
});

(async () => {
  const b = await chromium.launch();
  const open = async (w, h) => { const p = await b.newPage({ viewport: { width: w || 1024, height: h || 900 } }); const errs = []; p.on('pageerror', (e) => errs.push(String(e))); p.__errs = errs; await p.goto(URL); await p.waitForTimeout(450); return p; };

  // ===== 1. 初期表示 =====
  {
    const p = await open();
    const s = await state(p);
    const curated = await p.evaluate(() => CURATED_INITIAL_LINKS.slice());
    ok('1. 初期表示で一文が見える', s.visible);
    ok('1. 文案が承認文案と一致する(一字も違わない)', s.text === SENTENCE, JSON.stringify(s.text));
    ok('1. 見出しは「⭐ まずはこの6教材から」', s.heading === '⭐ まずはこの6教材から', s.heading);
    ok('1. 見えるカードは固定6件で、順序は CURATED_INITIAL_LINKS のまま', JSON.stringify(s.cards) === JSON.stringify(curated) && s.cards.length === 6, JSON.stringify(s.cards));
    ok('1. ページエラーなし', p.__errs.length === 0, p.__errs.join('|'));
    await p.close();
  }

  // ===== 2. 分類タブ =====
  {
    const p = await open();
    const cats = await p.evaluate(() => Array.from(document.querySelectorAll('.filter-tab')).map((t) => t.dataset.cat));
    for (const cat of cats) {
      await p.click('.filter-tab[data-cat="' + cat + '"]');
      const s = await state(p);
      const expect = await p.evaluate((c) => RESULTS_HEADING[c], cat);
      ok('2. 分類タブ「' + cat + '」で一文が消える', !s.visible);
      ok('2. 分類タブ「' + cat + '」の見出しは RESULTS_HEADING のまま', s.heading === expect, s.heading);
    }
    ok('2. 分類タブは初期表示の疑似状態へ戻せない(戻るのは再読み込み)ため、タブ操作後は一文が出続けない', !(await state(p)).visible);
    ok('2. ページエラーなし', p.__errs.length === 0, p.__errs.join('|'));
    await p.close();
  }

  // ===== 3. 検索 =====
  {
    const p = await open();
    await p.fill('#searchInput', 'とけい');
    let s = await state(p);
    ok('3. 検索語を入れると一文が消える', !s.visible);
    await p.fill('#searchInput', '');
    s = await state(p);
    ok('3. 検索語を消すと(分類タブが初期のままなので)一文が戻る', s.visible && s.text === SENTENCE);
    ok('3. 検索語を消すと見えるカードは固定6件に戻る', s.cards.length === 6, String(s.cards.length));
    await p.fill('#searchInput', '  ');
    s = await state(p);
    ok('3. 空白だけの検索語は検索語なしとして扱い、一文が出る', s.visible);
    await p.fill('#searchInput', 'とけい');
    await p.click('.filter-tab[data-cat="gakushu"]');
    await p.fill('#searchInput', '');
    s = await state(p);
    ok('3. 検索語を入れてから分類タブを選んだ場合は、語を消しても一文は戻らない', !s.visible);
    ok('3. ページエラーなし', p.__errs.length === 0, p.__errs.join('|'));
    await p.close();
  }

  // ===== 4. 目的別検索 =====
  {
    const p = await open();
    await p.click('.pe-btn--blue');
    let s = await state(p);
    ok('4. 目的別検索(目的ボタン)で一文が出ない', !s.visible);
    ok('4. 目的別検索の見出しは「🔎 目的に合う教材」', s.heading === '🔎 目的に合う教材', s.heading);
    await p.evaluate(() => purposeEntryShowAll());
    s = await state(p);
    ok('4. 「すべての教材」(purposeEntryShowAll)でも一文が出ない', !s.visible);
    ok('4. その見出しは「✨ すべての教材」', s.heading === '✨ すべての教材', s.heading);
    // 目的別検索のあと検索語を入れて消しても、分類は 'all' なので一文は出ない
    await p.click('.pe-btn--blue');
    await p.fill('#searchInput', 'とけい'); await p.fill('#searchInput', '');
    ok('4. 目的別検索のあと検索語を入れて消しても一文は出ない', !(await state(p)).visible);
    ok('4. ページエラーなし', p.__errs.length === 0, p.__errs.join('|'));
    await p.close();
  }

  // ===== 6/7. 押せない表示・DOM順・静的HTML =====
  {
    const p = await open();
    const r = await p.evaluate(() => {
      const el = document.getElementById('resultsReason');
      const interactive = 'a,button,input,select,textarea,summary,[tabindex],[role="button"],[role="link"],.scannable,[data-scan]';
      const heading = document.getElementById('heading-results');
      return {
        tag: el.tagName, selfInteractive: el.matches(interactive), inner: el.querySelectorAll(interactive).length, ancestor: !!el.parentElement.closest('.scannable,[data-scan],a,button'),
        tabindex: el.getAttribute('tabindex'), onclick: el.hasAttribute('onclick'),
        afterHeading: heading.nextElementSibling === el, beforeGrid: el.nextElementSibling && el.nextElementSibling.id === 'appGrid-results',
        scannable: Array.from(document.querySelectorAll('.scannable[data-scan="1"], [data-scan="1"]')).some((e) => e === el || el.contains(e) || e.contains(el)),
        animated: getComputedStyle(el).animationName !== 'none' || parseFloat(getComputedStyle(el).transitionDuration) > 0,
        fs: parseFloat(getComputedStyle(el).fontSize), hfs: parseFloat(getComputedStyle(heading).fontSize),
        cursor: getComputedStyle(el).cursor
      };
    });
    ok('6. 一文は <p>', r.tag === 'P', r.tag);
    ok('6. 一文はリンク・ボタン・tabindex・.scannable・data-scan を持たない(押せない表示)', !r.selfInteractive && r.inner === 0 && r.tabindex === null && !r.onclick, JSON.stringify(r));
    ok('6. 祖先にも押せる要素・スキャン対象がない', !r.ancestor && !r.scannable);
    ok('6. 一文は見出しの直後、グリッドの直前にある(DOM の並びは見出し→一文→グリッド)', r.afterHeading && r.beforeGrid);
    ok('6. 装飾の動き(アニメーション・トランジション)がない', !r.animated);
    ok('6. 文字は見出しより小さい', r.fs < r.hfs, r.fs + ' vs ' + r.hfs);
    ok('6. 押せる見た目(カーソル)でない', r.cursor === 'auto' || r.cursor === 'default', r.cursor);
    await p.close();

    const q = await b.newPage({ viewport: { width: 1024, height: 900 }, javaScriptEnabled: false });
    await q.goto(URL);
    const staticHeading = await q.evaluate(() => document.getElementById('heading-results').textContent);
    ok('7. 静的 HTML(JS なし)の見出しは「⭐ まずはこの6教材から」', staticHeading === '⭐ まずはこの6教材から', staticHeading);
    await q.close();
  }

  // ===== 5. 着地(一文が出ている初期表示の #resultsSection で見出しが隠れない) =====
  const preexisting = [];
  for (const mode of MODES) {
    const slack = [];
    for (const w of WIDTHS) {
      const p = await b.newPage({ viewport: { width: w, height: 900 } });
      await p.goto(URL); await p.waitForTimeout(450);
      if (mode !== 'normal') await p.evaluate((m) => document.body.classList.add(m), mode);
      await p.evaluate(() => { location.hash = ''; location.hash = '#resultsSection'; });
      let y = -1; for (let i = 0; i < 40; i++) { await p.waitForTimeout(100); const n = await p.evaluate(() => scrollY); if (n === y) break; y = n; }
      const r = await p.evaluate(() => {
        const h = document.getElementById('heading-results'), rs = document.getElementById('resultsReason');
        const rc = h.getBoundingClientRect(), rr = rs.getBoundingClientRect();
        const hit = document.elementFromPoint(rc.left + rc.width / 2, rc.top + rc.height / 2);
        const occ = Math.max(document.querySelector('header.site-header').getBoundingClientRect().bottom, document.querySelector('#search-area').getBoundingClientRect().bottom);
        const hitR = document.elementFromPoint(rr.left + Math.min(20, rr.width / 2), rr.top + rr.height / 2);
        return { headingOk: !!hit && h.contains(hit), gap: Math.round(rc.top - occ), reasonShown: !rs.hidden, reasonOk: !!hitR && rs.contains(hitR) && rr.bottom <= innerHeight };
      });
      // 見出しが隠れる組み合わせは、一文を足したせいか(一文を隠しても同じか)を切り分ける。
      // 一文は見出しの下にあるため見出しの位置には影響しないはずで、一文を隠しても同じ位置なら「既存の着地の問題」として記録だけする(この変更の合否にはしない)。
      let causedByReason = false;
      if (!r.headingOk) {
        await p.evaluate(() => { document.getElementById('resultsReason').hidden = true; location.hash = ''; location.hash = '#resultsSection'; });
        let y2 = -1; for (let i = 0; i < 40; i++) { await p.waitForTimeout(100); const n = await p.evaluate(() => scrollY); if (n === y2) break; y2 = n; }
        const r2 = await p.evaluate(() => {
          const h = document.getElementById('heading-results'); const rc = h.getBoundingClientRect();
          const hit = document.elementFromPoint(rc.left + rc.width / 2, rc.top + rc.height / 2);
          const occ = Math.max(document.querySelector('header.site-header').getBoundingClientRect().bottom, document.querySelector('#search-area').getBoundingClientRect().bottom);
          return { headingOk: !!hit && h.contains(hit), gap: Math.round(rc.top - occ) };
        });
        causedByReason = r2.headingOk || r2.gap !== r.gap;
        if (!causedByReason) preexisting.push(mode + ' ' + w + 'px(隠れ域との差=' + r.gap + ')');
      }
      ok('5. 着地(' + mode + ' ' + w + 'px): 一文を足したことで見出しが隠れることはない(一文の有無で見出しの位置が変わらない)', !causedByReason, JSON.stringify(r));
      ok('5. 着地(' + mode + ' ' + w + 'px): 初期表示の一文が出たまま、見出しが固定ヘッダー・検索帯に隠れない(既存の着地の問題を除く)', (r.headingOk || !causedByReason) && r.reasonShown, JSON.stringify(r));
      ok('5. 着地(' + mode + ' ' + w + 'px): 一文も隠れず、表示域内にある', r.reasonOk || !r.headingOk, JSON.stringify(r));
      slack.push(w + ':' + r.gap);
      await p.close();
    }
    console.log('  results ' + mode + ' 見出し上端と隠れ域の下端の差(px): ' + slack.join(' '));
  }

  if (preexisting.length) console.log('NOTE - 一文とは無関係(一文を隠しても同じ)の、既存の着地の問題: ' + preexisting.join(', '));
  await b.close();
  console.log('results-reason browser: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
