// Real-browser (Playwright / Chromium) test for 「じこくひょう」(timetable-app.html) Phase 1-A:
// the destination-first entry, the level-button words, the 「わたしの おでかけ」 frame and the Switch Scan targets.
//
// Usage (repository root, Node 20 + a globally available `playwright`):
//   node tools/timetable-entry-test/timetable-entry-test.js
// Loads the committed timetable-app.html over file:// and exits non-zero on any failure.
//
// Counts are never hard-coded: the number of destination cards, tabs, level buttons, time chips and scan targets
// is derived from the page's own data (SCENARIOS_EX, TIMETABLE) and DOM. The only fixed values are
//   - the approved wording (level-button words, 「どこへ いく？」, the frame's words), and
//   - BASELINE_TAPS_TO_FIRST_QUESTION: the tap count measured before this Phase (tab -> start -> start = 3),
//     which the new entry must not exceed.
//
// SCOPE / HONESTY: headless Chromium on Linux. It is NOT an iPad Safari, VoiceOver, speech-voice or
// real-switch result and must never be reported as one.
'use strict';
const path = require('path');
const { chromium } = require('playwright');

const APP_URL = 'file://' + path.join(__dirname, '..', '..', 'timetable-app.html');
const BASELINE_TAPS_TO_FIRST_QUESTION = 3;
const LEVEL_WORDS = {
  1: 'じこくを さがす',
  2: 'つぎに くる のりものを さがす',
  3: 'あるく じかんを たして かんがえる',
  4: 'うんきゅう・おくれの とき',
};
// What each level's question generator (genMission, unchanged by this Phase) actually asks.
const LEVEL_QUESTION = {
  1: /を さがして タップしよう/,
  2: /つぎに くる (バス|でんしゃ)を タップしよう/,
  3: /あるいて .*のれる いちばん はやい (バス|でんしゃ)を タップしよう/,
  4: /うんきゅう|おくれています/,
};
const PLACEHOLDER = 'レベルを えらぶと もんだいが でるよ！';
const VIEWPORTS = [{ width: 1024, height: 768 }, { width: 768, height: 1024 }];
// 1x1 PNG (synthetic test image; no real photo)
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('PASS - ' + name); }
  else { fail++; console.log('FAIL - ' + name + (detail !== undefined ? '\n       ' + JSON.stringify(detail) : '')); }
}

async function open(browser, viewport) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message)));
  await page.goto(APP_URL);
  await page.waitForFunction(() => typeof buildScanItems === 'function' && document.getElementById('my-odekake-card'));
  return { page, errors };
}

async function run(browser, viewport) {
  const tag = `[${viewport.width}x${viewport.height}] `;

  // ---------- 1. first screen ----------
  {
    const { page, errors } = await open(browser, viewport);
    const r = await page.evaluate(() => {
      const vis = el => !!el && el.offsetParent !== null;
      const inView = el => { const b = el.getBoundingClientRect(); return b.top >= 0 && b.top < innerHeight; };
      const active = document.querySelector('.section.active');
      const visibleTabs = [...document.querySelectorAll('.tab-btn')].filter(vis);
      const destCards = [...document.querySelectorAll('#scenario-select .scenario-card')];
      const frame = document.getElementById('my-odekake-card');
      const entry = document.getElementById('tt-entry-btn');
      return {
        activeId: active && active.id,
        firstTab: visibleTabs[0].textContent.trim(), firstTabActive: visibleTabs[0].classList.contains('active'),
        tabNames: visibleTabs.map(t => t.textContent.replace(/\s+/g, ' ').trim()),
        heading: active.querySelector('.card-title').textContent, headingInView: inView(active.querySelector('.card-title')),
        expectedDest: SCENARIOS_EX.filter(s => !s.isCustom).map(s => s.title.replace(/^\S+\s/, '')),
        destTexts: destCards.map(c => c.textContent.replace(/\s+/g, ' ').trim()),
        destVisible: destCards.every(vis), destInView: destCards.every(inView),
        frameVisible: vis(frame), frameText: frame.textContent, frameState: frame.dataset.state,
        frameAfterDest: destCards.every(c => c.compareDocumentPosition(frame) & Node.DOCUMENT_POSITION_FOLLOWING),
        frameInGrid: !!frame.closest('#scenario-select'),
        editBtnHidden: !vis(document.getElementById('my-odekake-edit-btn')),
        entryVisible: vis(entry), entryText: entry.textContent.trim(),
        entryAfterFrame: !!(frame.compareDocumentPosition(entry) & Node.DOCUMENT_POSITION_FOLLOWING),
        quizReady: document.getElementById('quiz-q').textContent.indexOf('ローディング') === -1,
        chipsBuilt: document.querySelectorAll('#timetable-body .time-chip').length > 0,
      };
    });
    ok(tag + '最初の画面はバーチャルたいけん(行き先えらび)', r.activeId === 'sec-virtual', r.activeId);
    ok(tag + 'タブの先頭が「バーチャル たいけん」で選択中', /バーチャル たいけん/.test(r.firstTab) && r.firstTabActive, r.firstTab);
    ok(tag + 'タブ名は変更なし', ['バーチャル たいけん', 'じこくひょうを よもう', 'じかんの かんかく', 'つかいかた']
      .every(n => r.tabNames.some(t => t.indexOf(n) !== -1)), r.tabNames);
    ok(tag + '見出し「どこへ いく？」が最初の画面に出ている', r.heading.indexOf('どこへ いく？') !== -1 && r.headingInView, r.heading);
    ok(tag + '行き先カードが固定シナリオと同じ数・同じ行き先で出ている',
      r.destTexts.length === r.expectedDest.length && r.expectedDest.every((d, i) => r.destTexts[i].indexOf(d) !== -1) && r.destVisible,
      { expected: r.expectedDest, got: r.destTexts });
    ok(tag + '行き先カードがスクロールなしで見える', r.destInView);
    ok(tag + '「わたしの おでかけ」の枠が行き先カードの下に独立して出ている',
      r.frameVisible && r.frameAfterDest && !r.frameInGrid && r.frameText.indexOf('わたしの おでかけ') !== -1, r.frameText);
    ok(tag + '未設定の枠に「せんせいや おうちの ひとと つくる」と保存されない旨が出ている',
      r.frameState === 'unset' && r.frameText.indexOf('せんせいや おうちの ひとと つくる') !== -1
        && r.frameText.indexOf('とじると きえます') !== -1 && r.editBtnHidden, r.frameText);
    ok(tag + '「じこくひょうを よむ れんしゅう」への入口が枠の下にある',
      r.entryVisible && r.entryAfterFrame && r.entryText.indexOf('じこくひょうを よむ れんしゅう') !== -1, r.entryText);
    ok(tag + '初期化が壊れていない(クイズ・時刻表が用意済み)', r.quizReady && r.chipsBuilt);

    // ---------- 2. taps to the first question ----------
    let taps = 0;
    const dest = page.locator('#scenario-select .scenario-card').nth(1);
    await dest.click(); taps++;
    await page.locator('#virt-step-a .sim-btn.primary').click(); taps++;
    while (!(await page.locator('#step-input-panel').isVisible()) && taps < 10) {
      await page.locator('#btn-next-step').click(); taps++;
    }
    const q = await page.locator('#step-question').textContent();
    ok(tag + `行き先を押してから最初の質問までのタップ数 ${taps} <= 調査時の ${BASELINE_TAPS_TO_FIRST_QUESTION}`,
      taps <= BASELINE_TAPS_TO_FIRST_QUESTION && /なんじ/.test(q), { taps, q });
    ok(tag + 'ページエラーなし(最初の画面〜最初の質問)', errors.length === 0, errors);
    await page.close();
  }

  // ---------- 3. 「じこくひょうを よもう」 shows the level-1 question from the start ----------
  for (const via of ['tab', 'entry']) {
    const { page, errors } = await open(browser, viewport);
    if (via === 'tab') await page.locator('.tab-btn', { hasText: 'じこくひょうを よもう' }).click();
    else await page.locator('#tt-entry-btn').click();
    const r = await page.evaluate(() => ({
      activeId: document.querySelector('.section.active').id,
      activeTab: document.querySelector('.tab-btn.active').textContent.trim(),
      text: document.getElementById('mission-text').textContent,
      active: missionState.active, total: missionState.total,
      level: document.querySelector('[data-level].active').dataset.level,
    }));
    ok(tag + `(${via}) 開いた時点でレベル1の問題が出ている`,
      r.activeId === 'sec-timetable' && /じこくひょうを よもう/.test(r.activeTab) && r.active && r.level === '1'
        && r.text !== PLACEHOLDER && LEVEL_QUESTION[1].test(r.text) && r.total === 0, r);
    // going away and back must not replace the question
    await page.locator('.tab-btn', { hasText: 'じかんの かんかく' }).click();
    await page.locator('.tab-btn', { hasText: 'じこくひょうを よもう' }).click();
    const again = await page.locator('#mission-text').textContent();
    ok(tag + `(${via}) タブを行き来しても問題が出し直されない`, again === r.text, { before: r.text, after: again });
    // free mode stays free
    await page.locator('[data-level="free"]').click();
    await page.locator('.tab-btn', { hasText: 'じかんの かんかく' }).click();
    await page.locator('.tab-btn', { hasText: 'じこくひょうを よもう' }).click();
    const free = await page.evaluate(() => missionState.active);
    ok(tag + `(${via}) 「じゆうに みる」のときは問題を出さない`, free === false);
    ok(tag + `(${via}) ページエラーなし`, errors.length === 0, errors);
    await page.close();
  }

  // ---------- 4. level-button words match the questions ----------
  {
    const { page, errors } = await open(browser, viewport);
    await page.locator('.tab-btn', { hasText: 'じこくひょうを よもう' }).click();
    const btns = await page.evaluate(() => [...document.querySelectorAll('#sec-timetable [data-level]')]
      .filter(b => b.dataset.level !== 'free')
      .map(b => ({ level: b.dataset.level, words: b.querySelector('.lv-name').textContent.trim(),
        stars: b.querySelector('.lv-num').textContent.trim(),
        wordsPx: parseFloat(getComputedStyle(b.querySelector('.lv-name')).fontSize),
        starsPx: parseFloat(getComputedStyle(b.querySelector('.lv-num')).fontSize) })));
    ok(tag + 'レベルボタンは確定文案の数だけある', btns.length === Object.keys(LEVEL_WORDS).length, btns);
    for (const b of btns) {
      ok(tag + `レベル${b.level}の言葉が確定文案どおり`, b.words === LEVEL_WORDS[b.level], b);
      ok(tag + `レベル${b.level}の星は残り、言葉より小さい`,
        [...b.stars].filter(ch => ch === '⭐').length === Number(b.level) && b.starsPx < b.wordsPx, b);
      for (const route of ['bus', 'train']) {
        await page.locator('#btn-' + route).click();
        const texts = [];
        for (let i = 0; i < 6; i++) {           // several draws (level 4 has two question patterns)
          await page.locator(`#sec-timetable [data-level="${b.level}"]`).click();
          texts.push(await page.locator('#mission-text').textContent());
        }
        ok(tag + `レベル${b.level}(${route})で出る問題がボタンの言葉と対応`,
          texts.every(t => LEVEL_QUESTION[b.level].test(t)), texts.filter(t => !LEVEL_QUESTION[b.level].test(t)));
      }
    }
    const guide = await page.locator('#sec-timetable .step-guide').textContent();
    ok(tag + '手順表示が「1 することを えらぶ」', /1\s*することを えらぶ/.test(guide) && guide.indexOf('レベルを えらぶ') === -1, guide);
    const quizLevels = await page.evaluate(() => [...document.querySelectorAll('[data-quiz-level] .lv-name')].map(e => e.textContent));
    ok(tag + '「じかんの かんかく」側のレベルボタンは変更なし(「レベル」表記のまま)',
      quizLevels.filter(t => t.indexOf('レベル') === 0).length === quizLevels.length - 1, quizLevels);
    ok(tag + 'ページエラーなし(レベル)', errors.length === 0, errors);
    await page.close();
  }

  // ---------- 5. Switch Scan targets ----------
  {
    const { page, errors } = await open(browser, viewport);
    const scan = await page.evaluate(() => {
      const vis = el => el.offsetParent !== null;
      const tabOf = name => [...document.querySelectorAll('.tab-btn')].find(t => t.getAttribute('onclick').indexOf("'" + name + "'") !== -1);
      // the selection used before this Phase (every .tab-btn + buttons/chips/quiz options/selects of the open section)
      const legacy = () => {
        const sec = document.querySelector('.section.active');
        return [...document.querySelectorAll('.tab-btn'),
          ...[...sec.querySelectorAll('button, .time-chip, .quiz-opt, select')].filter(el => !el.disabled && vis(el))];
      };
      const inDomOrder = list => list.every((el, i) => i === 0 || (list[i - 1].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
      const out = {};
      const check = key => {
        const items = buildScanItems(), old = legacy();
        const tabs = items.filter(e => e.classList.contains('tab-btn'));
        const rest = items.filter(e => !e.classList.contains('tab-btn'));
        const sec = document.querySelector('.section.active');
        out[key] = {
          total: items.length, legacyTotal: old.length,
          allVisible: items.every(vis),
          hiddenTabsInDom: [...document.querySelectorAll('.tab-btn')].filter(t => !vis(t)).length,
          visibleTabsAllIn: [...document.querySelectorAll('.tab-btn')].filter(vis).every(t => items.includes(t)),
          tabsFirst: items.slice(0, tabs.length).every(e => e.classList.contains('tab-btn')),
          restInDomOrder: inDomOrder(rest),
          legacyVisibleKept: old.filter(vis).every(e => items.includes(e)),
          addedAreScenarioCards: items.filter(e => !old.includes(e)).every(e => e.classList.contains('scenario-card')),
          added: items.filter(e => !old.includes(e)).length,
          cardsAllIn: [...sec.querySelectorAll('.scenario-card')].filter(vis).every(c => items.includes(c)),
          cards: [...sec.querySelectorAll('.scenario-card')].filter(vis).length,
          frameIn: items.includes(document.getElementById('my-odekake-card')),
          levelsAllIn: [...sec.querySelectorAll('[data-level]')].every(e => items.includes(e)),
          levels: sec.querySelectorAll('[data-level]').length,
          routesAllIn: [...sec.querySelectorAll('.route-btn')].every(e => items.includes(e)),
          chipsAllIn: [...sec.querySelectorAll('.time-chip')].filter(vis).every(e => items.includes(e)),
          chips: items.filter(e => e.classList.contains('time-chip')).length,
        };
      };
      check('virtual');
      switchTab('timetable', tabOf('timetable')); showRoute('bus'); check('bus');
      out.bus.expectedChips = TIMETABLE.bus.data.reduce((n, r) => n + r.mins.length, 0);
      showRoute('train'); check('train');
      out.train.expectedChips = TIMETABLE.train.data.reduce((n, r) => n + r.mins.length, 0);
      switchTab('concept', tabOf('concept')); check('concept');
      switchTab('help', tabOf('help')); check('help');
      return out;
    });
    const v = scan.virtual;
    ok(tag + '行き先カードと「わたしの おでかけ」の枠がスキャン対象に入っている',
      v.cards > 0 && v.cardsAllIn && v.frameIn && v.added === v.cards && v.addedAreScenarioCards, v);
    for (const key of Object.keys(scan)) {
      const s = scan[key];
      ok(tag + `(${key}) 表示されていない要素がスキャン対象に入っていない`, s.allVisible && s.visibleTabsAllIn, s);
      ok(tag + `(${key}) 既存の対象は落ちていない(増減は「見えないタブの除外」と「行き先カードの追加」だけ)`,
        s.legacyVisibleKept && s.addedAreScenarioCards && s.total === s.legacyTotal - s.hiddenTabsInDom + s.added, s);
      ok(tag + `(${key}) 順序はタブが先、あとは画面の並び順`, s.tabsFirst && s.restInDomOrder, s);
    }
    for (const key of ['bus', 'train']) {
      const s = scan[key];
      ok(tag + `(${key}) レベル・のりもの・時刻が全部スキャン対象に残っている`,
        s.levels > 0 && s.levelsAllIn && s.routesAllIn && s.chipsAllIn && s.chips === s.expectedChips, s);
    }
    console.log(`INFO - ${tag}スキャン対象数: ` + Object.keys(scan).map(k => `${k} ${scan[k].legacyTotal}->${scan[k].total}`).join(' / '));

    // operate the scan with the real key handler: choose a destination with Space
    await page.reload();
    await page.waitForFunction(() => typeof buildScanItems === 'function');
    const picked = await page.evaluate(() => {
      applySwitchScan(true);
      const items = buildScanItems();
      const target = [...document.querySelectorAll('#scenario-select .scenario-card')].pop();
      scanIdx = items.indexOf(target); scanElements = items; highlightScan();
      return { idx: scanIdx, focused: target.classList.contains('scan-focus') };
    });
    await page.keyboard.press('Space');
    const sel = await page.evaluate(() => {
      const target = [...document.querySelectorAll('#scenario-select .scenario-card')].pop();
      const r = { selected: target.classList.contains('selected'), idx: simState.scenarioIdx, want: Number(target.dataset.idx),
        interval: scanInterval };
      applySwitchScan(false);
      return r;
    });
    ok(tag + 'スキャンで行き先カードに枠が当たり、スペースキーで選べる',
      picked.idx >= 0 && picked.focused && sel.selected && sel.idx === sel.want, { picked, sel });
    ok(tag + 'ページエラーなし(スキャン)', errors.length === 0, errors);
    await page.close();
  }

  // ---------- 6. 「わたしの おでかけ」: unset -> set, direct start, nothing saved ----------
  {
    const { page, errors } = await open(browser, viewport);
    const DEST = 'テストの <b>ばしょ</b>';     // synthetic, also checks that typed text is shown as text
    await page.locator('#my-odekake-card').click();
    ok(tag + '未設定の枠を押すと今のカスタム設定の画面が開く',
      await page.locator('#custom-scenario-panel #cf-dest').isVisible()
        && await page.evaluate(() => document.getElementById('virt-step-a').style.display !== 'none'));
    await page.locator('#cf-dest').fill(DEST);
    await page.locator('#cf-img-input').setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: TINY_PNG });
    await page.waitForFunction(() => document.getElementById('cf-img-url').value.indexOf('data:image') === 0);
    await page.locator('#custom-scenario-panel button[onclick="applyCustomScenario()"]').click();
    const set = await page.evaluate(() => {
      const f = document.getElementById('my-odekake-card');
      return { state: f.dataset.state, text: f.textContent, hasPhoto: !!f.querySelector('img.mo-photo[src^="data:image"]'),
        injected: !!f.querySelector('b'), editVisible: document.getElementById('my-odekake-edit-btn').offsetParent !== null,
        scanHasEdit: buildScanItems().includes(document.getElementById('my-odekake-edit-btn')),
        scanHasFrame: buildScanItems().includes(f) };
    });
    ok(tag + '設定済みの枠に行き先の名前と写真が出る(入力した文字はそのまま文字として表示)',
      set.state === 'set' && set.text.indexOf(DEST) !== -1 && set.hasPhoto && !set.injected
        && set.text.indexOf('とじると きえます') !== -1 && set.text.indexOf('せんせいや おうちの ひとと つくる') === -1, set);
    ok(tag + '設定済みでは「つくりなおす」が出て、スキャン対象にも入る', set.editVisible && set.scanHasEdit && set.scanHasFrame, set);
    // press another destination, then the frame: starts directly
    await page.locator('#scenario-select .scenario-card').first().click();
    await page.locator('#my-odekake-card').click();
    const started = await page.evaluate(() => ({
      stepC: document.getElementById('virt-step-c').style.display !== 'none',
      stepA: document.getElementById('virt-step-a').style.display !== 'none',
      idx: simState.scenarioIdx, cond: document.getElementById('prob-card-c').textContent }));
    ok(tag + '設定済みの枠を押すとそのまま始まる', started.stepC && !started.stepA && started.idx === 4, started);
    await page.locator('#btn-next-step').click();
    ok(tag + '始まった たいけん で最初の質問が出る', await page.locator('#step-input-panel').isVisible());
    // back to the destination screen, 「つくりなおす」 reopens the form with the saved values
    await page.locator('#virt-step-c .sim-btn.warning').click();
    await page.locator('#my-odekake-edit-btn').click();
    ok(tag + '「つくりなおす」で設定の画面が開き、入力が残っている',
      await page.locator('#cf-dest').isVisible() && (await page.locator('#cf-dest').inputValue()) === DEST);
    // nothing is saved
    const keys = await page.evaluate(() => Object.keys(localStorage).concat(Object.keys(sessionStorage)));
    ok(tag + 'アプリ独自の保存は作っていない(共通設定のキー以外なし)', keys.every(k => k.indexOf('donomana-a11y-') === 0), keys);
    await page.reload();
    await page.waitForFunction(() => document.getElementById('my-odekake-card'));
    const after = await page.evaluate(() => document.getElementById('my-odekake-card').dataset.state);
    ok(tag + '開き直すと未設定に戻る(保存なし)', after === 'unset', after);
    ok(tag + 'ページエラーなし(わたしの おでかけ)', errors.length === 0, errors);
    await page.close();
  }

  // ---------- 7. layout ----------
  {
    const { page } = await open(browser, viewport);
    const lay = await page.evaluate(() => {
      const tabOf = name => [...document.querySelectorAll('.tab-btn')].find(t => t.getAttribute('onclick').indexOf("'" + name + "'") !== -1);
      const overflow = () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
      const r = { virtualOverflow: overflow(), virtualHeight: document.documentElement.scrollHeight };
      switchTab('timetable', tabOf('timetable'));
      r.timetableOverflow = overflow();
      r.levelClipped = [...document.querySelectorAll('#sec-timetable [data-level]')].filter(b => b.scrollWidth > b.clientWidth + 1).length;
      document.body.classList.add('high-contrast'); switchTab('virtual', tabOf('virtual'));
      r.hcOverflow = overflow();
      return r;
    });
    ok(tag + '横スクロールが出ない(行き先画面・じこくひょう・ハイコントラスト)',
      !lay.virtualOverflow && !lay.timetableOverflow && !lay.hcOverflow, lay);
    ok(tag + 'レベルボタンの言葉がはみ出していない', lay.levelClipped === 0, lay);
    console.log(`INFO - ${tag}行き先画面の高さ: ${lay.virtualHeight}px`);
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const vp of VIEWPORTS) await run(browser, vp);
  } finally {
    await browser.close();
  }
  console.log(`\nresult: ${pass} passed, ${fail} failed`);
  console.log('NOTE: headless Chromium only. Not an iPad Safari / speech / real-switch result.');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
