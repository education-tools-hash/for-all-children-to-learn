#!/usr/bin/env node
// Phase RECORD-ENTRY-UNIFY-4A — real-browser verification (headless Chromium, file://, synthetic data only).
//   * とけい: 共通A11yパネル →「せってい」(新設) →「📋 この教材の きろく」→ 既存の記録モーダル。クイズ画面の旧い入口は無い
//   * 「▼」: くらべよう/かたちをあわせよう(「▼ くわしく見る」⇄「▲ とじる」)、しりとり/とけい(details の ▼ ⇄ ▲、標準の三角なし)
//   * 「とじる」: 束3の5教材の設定下部と、共通部品(process-record-viewer.js)の「とじる」が 全幅・ピル型・淡い背景・中央文字・44px以上でそろう
//   * 記録の一覧文とCSVは変更前(BASELINE_DIR 指定時のみ比較)と同じ(「▼/▲」の矢印だけを除いて比較)
// Automated headless Chromium — NOT an iPad Safari / VoiceOver / switch real-device pass.
// Usage: [BASELINE_DIR=/path/to/old/checkout] node tools/record-dashboard-poc/record-entry-unify-4a-realbrowser-test.js
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..', '..');
const BASE = process.env.BASELINE_DIR || '';
let pass = 0, fail = 0;
function check(l, ok, d) { if (ok) { pass++; console.log('  [OK  ]', l); } else { fail++; console.log('  [FAIL]', l, d !== undefined ? '— ' + JSON.stringify(d).slice(0, 300) : ''); } }
function section(t) { console.log('\n=== ' + t + ' ==='); }
const T0 = Date.UTC(2026, 11, 10, 0, 0, 0);
const iso = ms => new Date(T0 + ms).toISOString();
const H = 3600000;
const stripArrow = t => t.replace(/[▼▲]\s*/g, '');

async function load(browser, dir, file, key, seed) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  if (key) await page.addInitScript(([k, s]) => { try { if (!sessionStorage.getItem('__seeded')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('__seeded', '1'); } } catch (e) {} }, [key, seed]);
  await page.goto('file://' + path.join(dir, file));
  await page.waitForTimeout(1500);
  return { ctx, page, errs };
}
async function openSettings(page) {
  await page.click('#donomanaA11yBtn'); await page.waitForTimeout(300);
  await page.click('#donomanaSettingsProxy'); await page.waitForTimeout(600);
}
async function dl(page, sel) {
  const [d] = await Promise.all([page.waitForEvent('download'), page.click(sel)]);
  const p = path.join(os.tmpdir(), 'r4a-' + Date.now() + Math.random().toString(16).slice(2) + '.csv');
  await d.saveAs(p); const t = fs.readFileSync(p, 'utf8'); fs.unlinkSync(p); return t;
}
const vis = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return !!e && e.checkVisibility({ checkVisibilityCSS: true, checkOpacity: false }) && e.getClientRects().length > 0; }, sel);
const active = page => page.evaluate(() => document.activeElement && document.activeElement.id);
const norm = t => t.replace(/\s+/g, ' ').trim();
const mk = (id, act, payload, t) => ({ timestamp: iso(t || 0), appId: id, activity: act, inputMethod: null, schemaVersion: 1, payload });

// ── 展開できる行の矢印(::before)を読む ──
const summaryArrow = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); const c = getComputedStyle(e, '::before').content; return { content: c, marker: getComputedStyle(e).listStyleType, disp: getComputedStyle(e).display }; }, sel);

(async () => {
  const browser = await chromium.launch();

  // ════════ とけい ════════
  {
    section('とけい（tokei-app.html）: せってい新設 → この教材の きろく');
    const seed = [
      mk('tokei-app', 'quiz', { difficulty: 'easy', mode: 'read', total: 2, correct: 2, retried: 0, avgTimeSec: 3.2, durationSec: 20, questions: [{ h: 3, m: 0, type: 'read', answer: '3:00', picks: [], attempts: 1, firstTry: true, timeSec: 3 }, { h: 5, m: 0, type: 'read', answer: '5:00', picks: ['4:00'], attempts: 2, firstTry: false, timeSec: 6 }] }, 0),
      mk('tokei-app', 'quiz', { difficulty: 'easy', mode: 'read', total: 8, correct: 6, retried: 2, avgTimeSec: 4.1, durationSec: 70.2 }, 2 * H)
    ];
    const { ctx, page, errs } = await load(browser, ROOT, 'tokei-app.html', 'tokei_log', seed);
    check('クイズ画面に旧い入口(#openRecordHistoryBtn)がない', !(await page.$('#openRecordHistoryBtn')));
    await page.evaluate(() => showSection(3)); await page.waitForTimeout(300);
    check('「もんだいにちょうせん」の最初の画面にも「これまでの きろくを みる」が出ない', await page.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll('script,style').forEach(e => e.remove()); const t = c.textContent; return !t.includes('これまでの きろくを みる'); }));
    check('左下の「学習のきろく」(#donomanaRecordNavBtn)は残っている', !!(await page.$('#donomanaRecordNavBtn')));
    check('「せんせい むけ きろく ▼」(今回の成績パネル)は残っている', !!(await page.$('#teacherToggle')));
    check('設定を開く前は入口が見えない', await page.evaluate(() => { const m = document.getElementById('settingsModal'); return !m.classList.contains('open') && getComputedStyle(m).opacity === '0' && m.hasAttribute('inert'); }));
    check('#tokeiSettingsBtn は常に非表示(tabindex=-1・aria-hidden)で走査・Tabに入らない', await page.evaluate(() => { const b = document.getElementById('tokeiSettingsBtn'); return b.tabIndex === -1 && b.getAttribute('aria-hidden') === 'true'; }));
    await openSettings(page);
    check('共通A11yパネルの「このアプリの詳細設定を開く」から「せってい」が開く', await page.evaluate(() => document.getElementById('settingsModal').classList.contains('open')));
    check('フォーカスは「せってい」の見出しへ', (await active(page)) === 'settingsModalTitle', await active(page));
    const info = await page.evaluate(() => { const b = document.getElementById('recordViewBtn'); const r = b.getBoundingClientRect(); return { h: r.height, t: b.textContent.trim(), inside: document.getElementById('settingsModal').contains(b) }; });
    check('入口「📋 この教材の きろく」が せってい の中にあり、高さ44px以上', info.inside && info.t === '📋 この教材の きろく' && info.h >= 44, info);
    check('記録のモーダルは、まだ開いていない', !(await page.evaluate(() => document.getElementById('recordModal').classList.contains('open'))));
    await page.click('#recordViewBtn'); await page.waitForTimeout(500);
    check('入口を押すと既存の記録モーダルが開く', await page.evaluate(() => document.getElementById('recordModal').classList.contains('open')));
    check('フォーカスは記録の見出しへ・入口の aria-expanded=true・下の「せってい」は inert', await page.evaluate(() => document.activeElement.id === 'recordModalTitle' && document.getElementById('recordViewBtn').getAttribute('aria-expanded') === 'true' && document.getElementById('settingsModal').hasAttribute('inert')));
    const rows = await page.evaluate(() => [...document.querySelectorAll('#recordHistory .record-history-row')].map(n => n.innerText));
    check('記録の行が出る(行数は実行結果)', rows.length > 0, rows.length);
    console.log('  record rows:', rows.length);
    const s0 = await summaryArrow(page, '#recordHistory .record-process summary');
    check('展開できる行(もんだいごとの かてい)に「▼」があり、標準の三角は無い', s0.content.includes('▼') && s0.marker === 'none', s0);
    await page.click('#recordHistory .record-process summary'); await page.waitForTimeout(200);
    const s1 = await summaryArrow(page, '#recordHistory .record-process summary');
    check('開くと「▲」になる', s1.content.includes('▲') && await page.evaluate(() => document.querySelector('#recordHistory .record-process').open), s1);
    await page.click('#recordHistory .record-process summary'); await page.waitForTimeout(200);
    check('もう一度押すと「▼」へ戻る', (await summaryArrow(page, '#recordHistory .record-process summary')).content.includes('▼'));
    const csv = await dl(page, '#recordHistoryCsvBtn');
    const csvRows = csv.split('\n').filter(Boolean);
    console.log('  csv rows (header+data):', csvRows.length);
    // 「とじる」の見た目
    const cb = await page.evaluate(() => { const b = document.getElementById('recordCloseBtn'); const cs = getComputedStyle(b); const r = b.getBoundingClientRect(); return { h: r.height, w: r.width, pw: b.parentElement.getBoundingClientRect().width, bg: cs.backgroundColor, t: b.textContent.trim() }; });
    console.log('  tokei recordCloseBtn(現状・参考):', JSON.stringify(cb));
    // Escape: 記録だけが閉じ、設定は開いたまま。フォーカスは入口へ
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    check('Escape で記録だけが閉じ、せってい は開いたまま', await page.evaluate(() => !document.getElementById('recordModal').classList.contains('open') && document.getElementById('settingsModal').classList.contains('open') && !document.getElementById('settingsModal').hasAttribute('inert')));
    check('閉じるとフォーカスが入口(この教材の きろく)へ戻る', (await active(page)) === 'recordViewBtn', await active(page));
    // 記録を開き直して「とじる」でも同じ
    await page.click('#recordViewBtn'); await page.waitForTimeout(300);
    await page.click('#recordCloseBtn'); await page.waitForTimeout(300);
    check('「とじる」でも フォーカスが入口へ戻る', (await active(page)) === 'recordViewBtn', await active(page));
    // Tab は せってい の中だけを回る
    let inside = true;
    for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); inside = inside && await page.evaluate(() => document.getElementById('settingsModal').contains(document.activeElement)); }
    check('Tab は せってい の中だけを回る', inside);
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    check('せってい の Escape で閉じ、フォーカスは共通A11yボタンへ戻る', !(await page.evaluate(() => document.getElementById('settingsModal').classList.contains('open'))) && (await active(page)) === 'donomanaA11yBtn', await active(page));
    // 設定の「とじる」
    await openSettings(page);
    await page.click('#settingsCloseBtn'); await page.waitForTimeout(300);
    check('せってい の「とじる」で閉じる', !(await page.evaluate(() => document.getElementById('settingsModal').classList.contains('open'))));
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();
    if (BASE) {
      const b = await load(browser, BASE, 'tokei-app.html', 'tokei_log', seed);
      await b.page.evaluate(() => openRecordHistory()); await b.page.waitForTimeout(400);
      const brows = await b.page.evaluate(() => [...document.querySelectorAll('#recordHistory .record-history-row')].map(n => n.innerText));
      check('記録の行の文が変更前と同じ(' + brows.length + '行)', JSON.stringify(brows.map(norm)) === JSON.stringify(rows.map(norm)), { base: brows.length, now: rows.length });
      const bcsv = await dl(b.page, '#recordHistoryCsvBtn');
      check('CSVが変更前と同じ(' + csvRows.length + '行)', bcsv === csv);
      await b.ctx.close();
    }
  }

  // ════════ しりとり(details の ▼) ════════
  {
    section('しりとりあそび（shiritori2.html）: もんだいごとの かてい の ▼');
    const seed = [mk('shiritori2', 'quiz', { mode: 10, total: 2, correct: 1, score: 100, maxStreak: 1, chainLength: 3, outcome: 'finish', durationSec: 30,
      rounds: [{ from: 'りんご', picked: 'ごりら', correct: 'ごりら', isCorrect: true, trap: false }, { from: 'ごりら', picked: 'らっぱ', correct: 'らくだ', isCorrect: false, trap: false }] }, 0)];
    const { ctx, page, errs } = await load(browser, ROOT, 'shiritori2.html', 'shiritori2_log', seed);
    await openSettings(page);
    await page.evaluate(() => document.getElementById('recordViewBtn').scrollIntoView({ block: 'center' }));
    await page.click('#recordViewBtn'); await page.waitForTimeout(500);
    const s0 = await summaryArrow(page, '#record-history .record-process summary');
    check('展開できる行に「▼」があり、標準の三角は無い', s0.content.includes('▼') && s0.marker === 'none', s0);
    const h = await page.evaluate(() => document.querySelector('#record-history .record-process summary').getBoundingClientRect().height);
    check('展開の行の高さは44px以上', h >= 44, h);
    const txt0 = await page.evaluate(() => document.querySelector('#record-history .record-process summary').textContent.trim());
    check('見出しの文字列は従来のまま(矢印は文字列に入れない)', /^もんだいごとの かてい（\d+もん）$/.test(txt0), txt0);
    await page.click('#record-history .record-process summary'); await page.waitForTimeout(200);
    check('開くと「▲」になる', (await summaryArrow(page, '#record-history .record-process summary')).content.includes('▲'));
    await page.click('#record-history .record-process summary'); await page.waitForTimeout(200);
    check('もう一度押すと「▼」へ戻る', (await summaryArrow(page, '#record-history .record-process summary')).content.includes('▼'));
    const rows = await page.evaluate(() => [...document.querySelectorAll('#record-history .record-history-row')].map(n => n.innerText));
    const csv = await dl(page, '#record-csv-btn');
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();
    if (BASE) {
      const b = await load(browser, BASE, 'shiritori2.html', 'shiritori2_log', seed);
      await openSettings(b.page); await b.page.evaluate(() => document.getElementById('recordViewBtn').scrollIntoView({ block: 'center' })); await b.page.click('#recordViewBtn'); await b.page.waitForTimeout(500);
      const brows = await b.page.evaluate(() => [...document.querySelectorAll('#record-history .record-history-row')].map(n => n.innerText));
      check('記録の行の文が変更前と同じ(' + brows.length + '行)', JSON.stringify(brows.map(norm)) === JSON.stringify(rows.map(norm)), { base: brows.length, now: rows.length });
      check('CSVが変更前と同じ', (await dl(b.page, '#record-csv-btn')) === csv);
      await b.ctx.close();
    }
  }

  // ════════ くらべよう / かたちをあわせよう(くわしく見る ▼) ════════
  const EXP = [
    { name: 'くらべよう', f: 'kurabeyou-app.html', key: 'kurabeyou_log',
      seed: [0, 1, 2].map(i => ({ time: iso(i * 4000), concept: 'size', level: 3, questionIndex: i + 1, prompt: 'more', firstSelected: i ? 'b' : 'a', selected: 'a', correct: true, mistakeSelections: i ? ['b'] : [], responseTimeMs: 1500 + i, inputMethod: null })) },
    { name: 'かたちをあわせよう', f: 'katachi-awase-app.html', key: 'katachi_log',
      seed: [0, 1, 2].map(i => ({ time: iso(i * 4000), concept: 'shape', level: 1, questionIndex: i + 1, questionTotal: 3, shape: 'circle', expected: 'circle', selected: i === 1 ? 'square' : 'circle', correct: i !== 1, mistakes: i === 1 ? 1 : 0, inputMethod: 'unknown' })) }
  ];
  for (const app of EXP) {
    section(app.name + '（' + app.f + '）: くわしく見る の ▼');
    const { ctx, page, errs } = await load(browser, ROOT, app.f, app.key, app.seed);
    await openSettings(page);
    await page.evaluate(() => document.getElementById('recordViewBtn').scrollIntoView({ block: 'center' }));
    await page.click('#recordViewBtn'); await page.waitForTimeout(400);
    const n = await page.evaluate(() => document.querySelectorAll('.record-expand-btn').length);
    check('展開ボタンが出る(個数は実行結果)', n > 0, n);
    console.log('  expand buttons:', n);
    const t0 = await page.evaluate(() => { const b = document.querySelector('.record-expand-btn'); return { t: b.textContent.replace(/\s+/g, ' ').trim(), exp: b.getAttribute('aria-expanded'), h: b.getBoundingClientRect().height, arrowHidden: b.firstElementChild && b.firstElementChild.getAttribute('aria-hidden') }; });
    check('閉じているときは「▼ くわしく見る」・aria-expanded=false・44px以上・矢印は読み上げ対象外', t0.t === '▼ くわしく見る' && t0.exp === 'false' && t0.h >= 44 && t0.arrowHidden === 'true', t0);
    const inScan0 = await page.evaluate(() => buildScanItems().some(e => e.classList.contains('record-expand-btn')));
    check('記録ビューの走査候補に展開ボタンが入る', inScan0);
    await page.evaluate(() => { const t = document.getElementById('toggleScan'); if (!t.checked) t.click(); }); await page.waitForTimeout(300);
    await page.evaluate(() => document.querySelector('.record-expand-btn').click()); await page.waitForTimeout(300);
    const t1 = await page.evaluate(() => { const b = document.querySelector('.record-expand-btn'); return { t: b.textContent.replace(/\s+/g, ' ').trim(), exp: b.getAttribute('aria-expanded'), open: !document.getElementById(b.getAttribute('aria-controls')).hidden }; });
    check('開くと「▲ とじる」・aria-expanded=true・詳細が出る', t1.t === '▲ とじる' && t1.exp === 'true' && t1.open, t1);
    const afterScan = await page.evaluate(() => ({ idx: scanFocusIndex, cands: scanTargets.length, hasBtn: scanTargets.some(e => e.classList.contains('record-expand-btn')) }));
    check('走査中: 開閉のあとも走査候補が更新され、展開ボタンが候補に残る', afterScan.hasBtn && afterScan.cands > 0, afterScan);
    await page.evaluate(() => document.querySelector('.record-expand-btn').click()); await page.waitForTimeout(300);
    check('もう一度押すと「▼ くわしく見る」へ戻る', await page.evaluate(() => document.querySelector('.record-expand-btn').textContent.replace(/\s+/g, ' ').trim() === '▼ くわしく見る'));
    const items = await page.evaluate(() => [...document.querySelectorAll('#recordsList .record-item')].map(n => n.innerText));
    const csv = await dl(page, '#recordsCsvBtn');
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();
    if (BASE) {
      const b = await load(browser, BASE, app.f, app.key, app.seed);
      await openSettings(b.page);
      await b.page.evaluate(() => document.getElementById('recordViewBtn').scrollIntoView({ block: 'center' }));
      await b.page.click('#recordViewBtn'); await b.page.waitForTimeout(400);
      const bitems = await b.page.evaluate(() => [...document.querySelectorAll('#recordsList .record-item')].map(n => n.innerText));
      check('一覧の文が変更前と同じ(矢印の記号だけを除く、' + bitems.length + '件)', JSON.stringify(bitems.map(t => norm(stripArrow(t)))) === JSON.stringify(items.map(t => norm(stripArrow(t)))), { base: bitems.length, now: items.length });
      check('CSVが変更前と同じ(' + csv.split('\n').filter(Boolean).length + '行)', (await dl(b.page, '#recordsCsvBtn')) === csv);
      await b.ctx.close();
    }
  }

  // ════════ 「とじる」の見た目 ════════
  section('「とじる」の見た目: 束3の5教材 + 共通部品');
  const FIVE = [['くらべよう', 'kurabeyou-app.html'], ['かたちをあわせよう', 'katachi-awase-app.html'], ['みるとひろがる', 'miru-hirogaru-app.html'], ['みーつけた', 'mitsukete-touch-app.html'], ['じゅんばんにみよう', 'junban-miyou-app.html']];
  const styleOf = (page, sel) => page.evaluate(s => { const b = document.querySelector(s); const cs = getComputedStyle(b); const r = b.getBoundingClientRect(); const pr = b.parentElement.getBoundingClientRect(); const pcs = getComputedStyle(b.parentElement); const inner = pr.width - parseFloat(pcs.paddingLeft) - parseFloat(pcs.paddingRight) - parseFloat(pcs.borderLeftWidth) - parseFloat(pcs.borderRightWidth); return { t: b.textContent.trim(), h: r.height, full: Math.abs(r.width - inner) <= 2, bg: cs.backgroundColor, color: cs.color, fw: cs.fontWeight, ta: cs.textAlign, pill: parseFloat(cs.borderTopLeftRadius) >= r.height / 2 - 1, border: cs.borderTopWidth }; }, sel);
  const styles = [];
  for (const [name, f] of FIVE) {
    const { ctx, page } = await load(browser, ROOT, f);
    await openSettings(page);
    await page.evaluate(() => document.getElementById('settingsCloseBtn').scrollIntoView({ block: 'center' }));
    const st = await styleOf(page, '#settingsCloseBtn');
    styles.push(st);
    check(name + ': 「とじる」は全幅・ピル型・淡い背景・中央文字・44px以上', st.t === 'とじる' && st.full && st.pill && st.h >= 44 && st.bg === 'rgb(246, 249, 250)' && st.color === 'rgb(59, 74, 84)' && st.ta === 'center' && st.border === '0px', st);
    await ctx.close();
  }
  check('5教材の「とじる」の背景・文字色・太さ・文言が全部同じ', styles.every(s => s.bg === styles[0].bg && s.color === styles[0].color && s.fw === styles[0].fw && s.t === styles[0].t), styles.map(s => [s.bg, s.color, s.fw, s.t]));
  for (const [name, f] of [['りんごポットン', 'ringo-potton-app.html'], ['どっちがいい？', 'dotchiga-ii-app.html']]) {
    const { ctx, page } = await load(browser, ROOT, f);
    await openSettings(page);
    await page.evaluate(() => document.getElementById('recordViewBtn').scrollIntoView({ block: 'center' }));
    await page.click('#recordViewBtn'); await page.waitForTimeout(500);
    const st = await page.evaluate(() => { const b = document.getElementById('donomanaProcessRecordClose'); const cs = getComputedStyle(b); const r = b.getBoundingClientRect(); const box = b.parentElement.getBoundingClientRect(); const list = document.getElementById('donomanaProcessRecordList').getBoundingClientRect(); return { t: b.textContent.trim(), h: r.height, below: r.top >= list.bottom - 1, wide: r.width >= box.width - 40, bg: cs.backgroundColor, color: cs.color, fw: cs.fontWeight, ta: cs.textAlign, pill: parseFloat(cs.borderTopLeftRadius) >= r.height / 2 - 1, inBox: r.right <= box.right + 1 && r.left >= box.left - 1 }; });
    check(name + ': 共通部品の「とじる」は下部・全幅・ピル型・淡い背景・中央文字・44px以上・文言「とじる」', st.t === 'とじる' && st.below && st.wide && st.pill && st.h >= 44 && st.bg === styles[0].bg && st.color === styles[0].color && st.fw === styles[0].fw && st.ta === 'center' && st.inBox, st);
    const csvOk = await vis(page, '#donomanaProcessRecordCsv');
    check(name + ': 「CSVで保存」は従来の位置(ヘッダー)に残る', csvOk);
    await page.click('#donomanaProcessRecordClose'); await page.waitForTimeout(300);
    check(name + ': 「とじる」で閉じ、フォーカスは入口(この教材の きろく)へ戻る', !(await vis(page, '#donomanaProcessRecordModal')) && (await active(page)) === 'recordViewBtn', await active(page));
    await page.click('#recordViewBtn'); await page.waitForTimeout(300);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    check(name + ': Escape でも閉じ、フォーカスは入口へ戻る', !(await vis(page, '#donomanaProcessRecordModal')) && (await active(page)) === 'recordViewBtn', await active(page));
    await ctx.close();
  }

  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed' + (BASE ? '' : '  (BASELINE_DIR 未指定: 変更前との比較は省略)'));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
