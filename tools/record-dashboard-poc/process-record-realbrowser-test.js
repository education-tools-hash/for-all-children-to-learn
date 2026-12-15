#!/usr/bin/env node
// Phase LEARNING-RECORD-PROCESS-PILOT-1 — Real-browser verification of the
// per-question process record for tokei-app.html and shiritori2.html.
//
// Drives the ACTUAL app pages and learning-records.html (file://, headless
// Chromium via Playwright for Node) with synthetic data only. Verifies that
// what is saved matches what was actually clicked, and that the App-local
// 「きろく」 modal, the Common 「学習のきろく」 detail modal and both CSVs show
// the same wording/values. This is automated headless Chromium — NOT an
// iPad Safari / real-device pass.
//
// Test-only instrumentation: tokei's renderChoiceButtons is wrapped (pass
// through) purely to learn which button shows which time, because the app
// keeps that mapping in closures. The wrapper does not change behaviour.
//
// Usage: node tools/record-dashboard-poc/process-record-realbrowser-test.js
'use strict';

// RECORD-ENTRY-UNIFY-2B: 開始画面・ヘッダー・お会計パネルの記録入口は廃止。記録は 歯車 → せってい →「📋 この教材の きろく」から開く(入口変更に伴う手順の更新)。
async function openRecordViaSettings(page) {
  await page.locator('#donomanaA11yBtn').click(); await page.waitForTimeout(300);
  await page.locator('#donomanaSettingsProxy').click(); await page.waitForTimeout(500);
  await page.locator('#recordViewBtn').scrollIntoViewIfNeeded().catch(() => {});
  await page.locator('#recordViewBtn').click(); await page.waitForTimeout(300);
}
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..');
const url = f => 'file://' + path.join(ROOT, f);
const TokeiDetail = require(path.join(ROOT, 'assets/js/tokei-record-detail.js'));
const ShiritoriDetail = require(path.join(ROOT, 'assets/js/shiritori2-record-detail.js'));

let pass = 0, fail = 0;
function check(label, ok, detail) {
  if (ok) { pass++; console.log('  [OK  ]', label); }
  else { fail++; console.log('  [FAIL]', label, detail !== undefined ? '— ' + JSON.stringify(detail) : ''); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Minimal CSV parser (quotes, commas, newlines; strips BOM).
function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

async function readDownload(page, clickFn) {
  const [dl] = await Promise.all([page.waitForEvent('download'), clickFn()]);
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'procrec-')), 'out.csv');
  await dl.saveAs(p);
  return fs.readFileSync(p, 'utf8');
}

// 共通画面の既定の期間フィルタに入るよう、旧記録の日時は実行時の2日前にする(旧形式=過程フィールド無しは変わらない)。
const TWO_DAYS_AGO = new Date(Date.now() - 2 * 86400000).toISOString();
const LEGACY_TOKEI = { timestamp: TWO_DAYS_AGO, appId: 'tokei-app', activity: 'quiz', inputMethod: null, schemaVersion: 1, payload: { difficulty: 'easy', mode: 'read', total: 8, correct: 6, retried: 2, avgTimeSec: 4.1, durationSec: 70.2 } };
const LEGACY_SHIRI = { timestamp: TWO_DAYS_AGO, appId: 'shiritori2', activity: 'quiz', inputMethod: null, schemaVersion: 1, payload: { mode: 10, total: 10, correct: 9, score: 90, maxStreak: 7, chainLength: 10, outcome: 'completed', durationSec: 45 } };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 1000 }, locale: 'ja-JP', acceptDownloads: true });
  const errors = [];
  const watch = pg => { pg.on('pageerror', e => errors.push(String(e))); };

  // ────────────────────────────────────────────────────────────
  section('A. とけい: 実操作 → 保存記録');
  // ────────────────────────────────────────────────────────────
  const tp = await ctx.newPage(); watch(tp);
  await tp.goto(url('tokei-app.html'));
  await tp.evaluate(leg => { localStorage.clear(); localStorage.setItem('tokei_log', JSON.stringify([leg])); localStorage.setItem('shiritori2_log', JSON.stringify([])); }, LEGACY_TOKEI);
  await tp.reload();
  // test-only pass-through spy on choice rendering
  await tp.evaluate(() => {
    window.__cap = [];
    const orig = window.renderChoiceButtons;
    window.renderChoiceButtons = function (choices, correct, mode) {
      const labels = choices.map(c => mode === 'clock' ? fmtTime(c.h, c.m) : c);
      const correctLabel = mode === 'clock' ? (() => { const [h, m] = correct.split(':').map(Number); return fmtTime(h, m); })() : correct;
      window.__cap.push({ labels, correctLabel, mode });
      return orig.apply(this, arguments);
    };
  });
  await tp.evaluate(() => { showSection(3); selectQuizMode('both'); initQuiz(); });

  const WRONGS = [0, 1, 2, 0, 7, 1, 0, 1]; // 7 wrong tries on Q5 exercises the 5-pick cap
  const ROUTES = ['click', 'enter', 'space', 'click', 'enter', 'space', 'click', 'enter'];
  const expected = [];
  async function pressChoice(idx, route) {
    const btn = tp.locator('#quizChoices .choice-btn').nth(idx);
    if (route === 'click') await btn.click();
    else { await btn.focus(); await tp.keyboard.press(route === 'enter' ? 'Enter' : 'Space'); }
  }
  for (let qi = 0; qi < 8; qi++) {
    const exp = { picks: [], attempts: 0 };
    for (let w = 0; w < WRONGS[qi]; w++) {
      const cap = await tp.evaluate(() => window.__cap[window.__cap.length - 1]);
      const wrongIdx = cap.labels.map((l, i) => i).filter(i => cap.labels[i] !== cap.correctLabel)[w % 3];
      exp.picks.push(cap.labels[wrongIdx]); exp.attempts++;
      await pressChoice(wrongIdx, ROUTES[qi]);
      check(`Q${qi + 1} wrong#${w + 1} shows wrong feedback`, await tp.locator('#quizChoices .choice-btn.wrong').count() === 1);
      await tp.locator('#retryBtn').click();
    }
    const cap = await tp.evaluate(() => window.__cap[window.__cap.length - 1]);
    exp.picks.push(cap.correctLabel); exp.attempts++;
    exp.answer = cap.correctLabel; exp.type = cap.mode === 'clock' ? 'set' : 'read';
    await pressChoice(cap.labels.indexOf(cap.correctLabel), ROUTES[qi]);
    expected.push(exp);
    if (qi < 7) await tp.locator('#nextBtn').click();
  }
  await tp.waitForSelector('#quizFinal', { state: 'visible', timeout: 5000 });
  const tlog = await tp.evaluate(() => JSON.parse(localStorage.getItem('tokei_log')));
  check('exactly 1 new record saved (legacy + 1)', tlog.length === 2, tlog.length);
  const rec = tlog[1], P = rec.payload;
  check('aggregate fields still saved (total/correct/retried/avgTimeSec/durationSec)',
    P.total === 8 && typeof P.correct === 'number' && typeof P.retried === 'number' && typeof P.durationSec === 'number' && P.difficulty && P.mode === 'both');
  check('questions[] has 8 entries', Array.isArray(P.questions) && P.questions.length === 8, P.questions && P.questions.length);
  let allMatch = true; const diffs = [];
  P.questions.forEach((q, i) => {
    const e = expected[i];
    const ok = eq(q.picks, e.picks.slice(0, 5)) && q.attempts === e.attempts && q.firstTry === (e.attempts === 1) && q.answer === e.answer && q.type === e.type;
    if (!ok) { allMatch = false; diffs.push({ i, q, e }); }
  });
  check('every question: picks/attempts/firstTry/answer/type equal what was clicked (click + Enter + Space)', allMatch, diffs);
  check('both よむ and みつける questions recorded', P.questions.some(q => q.type === 'read') && P.questions.some(q => q.type === 'set'));
  check('5-pick cap: Q5 (8 attempts) keeps 5 picks, attempts=8', P.questions[4].picks.length === 5 && P.questions[4].attempts === 8, P.questions[4]);
  check('no retry double count: attempts sum == clicks made', P.questions.reduce((a, q) => a + q.attempts, 0) === WRONGS.reduce((a, b) => a + b + 1, 0));
  check('aggregates consistent with questions[]', P.correct === P.questions.filter(q => q.firstTry).length && P.retried === P.questions.filter(q => q.attempts > 1).length, { c: P.correct, r: P.retried });
  check('time kept as before (timeSec numeric when recorded)', P.questions.every(q => q.timeSec === null || typeof q.timeSec === 'number'));
  check('legacy record untouched', eq(tlog[0], LEGACY_TOKEI));
  console.log('  sample questions[0..1]:', JSON.stringify(P.questions.slice(0, 2)));

  section('A2. とけい: 結果画面の単発セッションCSV「えらんだこたえ」列');
  await tp.locator('#teacherToggle').click();
  const resultCsv = await readDownload(tp, () => tp.locator('.export-btn', { hasText: 'CSV書出' }).click());
  const rc = parseCsv(resultCsv).filter(r => r.length > 0);
  const hIdx = rc.findIndex(r => r[0] === 'No.');
  check('単発CSV: 見出しは既存5列の末尾に「えらんだこたえ」', hIdx >= 0 && rc[hIdx].length === 6 && rc[hIdx][5] === 'えらんだこたえ' && rc[hIdx][4] === '回答秒数' && rc[hIdx][3] === '試行回数', rc[hIdx]);
  const dataRows = rc.slice(hIdx + 1);
  check('単発CSV: 8問ぶんの行', dataRows.length === 8, dataRows.length);
  let csvOk = true; const csvDiffs = [];
  dataRows.forEach((r, i) => {
    const e = expected[i];
    const want = e.picks.slice(0, 5).join('→') + (e.attempts > 5 ? '（ほか）' : '');
    const ok = r.length === 6 && r[0] === String(i + 1) && r[3] === String(e.attempts) && r[5] === want;
    if (!ok) { csvOk = false; csvDiffs.push({ i, r, want }); }
  });
  check('単発CSV: 全問で「えらんだこたえ」が画面で選んだ順序と一致(1回正解/やりなおし/6回以上の省略)', csvOk, csvDiffs);
  check('単発CSV: 1回で正解した問題は選んだ答え1つだけ', dataRows[0][5] === expected[0].answer && !dataRows[0][5].includes('→'), dataRows[0]);
  check('単発CSV: 試行8回のQ5は5つ＋「（ほか）」', dataRows[4][5].split('→').length === 5 && dataRows[4][5].endsWith('（ほか）'), dataRows[4]);
  check('単発CSV: 保存記録のpicksと同じ値', P.questions.every((q, i) => dataRows[i][5].replace('（ほか）', '') === q.picks.join('→')));
  check('単発CSV: 既存5列の値と順序は不変(No./出題時刻/結果記号/試行回数/回答秒数)', dataRows.every((r, i) => /^\d+:\d{2}$/.test(r[1]) && ['◯', '△', '×'].includes(r[2]) && (r[4] === '' || !isNaN(Number(r[4])))), dataRows[0]);
  console.log('  sample 単発CSV rows:', JSON.stringify([rc[hIdx], dataRows[0], dataRows[1], dataRows[4]]));
  await tp.locator('#teacherToggle').click();

  section('A3. とけい: 結果画面「問題別の詳細記録」表の「しゅるい」列(よむ/みつける/まぜまぜ)');
  async function typeColumn() {
    return tp.evaluate(() => [...document.querySelectorAll('#teacherDetail tbody tr')].map(tr => tr.children[2].textContent));
  }
  // まぜまぜ: 直前に完了したセット(section A)の表。画面の進行(types)と突き合わせる。
  await tp.locator('#teacherToggle').click();
  const mixedCol = await typeColumn();
  const mixedExp = P.questions.map(q => q.type === 'set' ? 'みつける' : 'よむ');
  check('まぜまぜ: しゅるい列が全8行 undefined でなく、よむ/みつける混在で各行が種類と一致', mixedCol.length === 8 && eq(mixedCol, mixedExp) && mixedCol.includes('よむ') && mixedCol.includes('みつける'), mixedCol);
  check('まぜまぜ: 表の上の「モード：」表示は従来どおり', (await tp.evaluate(() => document.getElementById('teacherDetail').firstElementChild.textContent)).includes('モード：まぜまぜ'));
  console.log('  sample 表(まぜまぜ) しゅるい列:', JSON.stringify(mixedCol));
  await tp.locator('#teacherToggle').click();

  section('B. とけい: 教材内きろく表示 / CSV');
  await tp.evaluate(() => openRecordHistory());
  const rowsTxt = await tp.evaluate(() => [...document.querySelectorAll('#recordHistory .record-history-row')].map(r => ({ proc: !!r.querySelector('.record-process'), items: [...r.querySelectorAll('.record-process li')].map(li => li.textContent) })));
  const modRows = TokeiDetail.getProcessRows(rec).map(r => r.label + '：' + r.value);
  check('newest row shows 8 process lines identical to shared module', rowsTxt[0].proc && eq(rowsTxt[0].items, modRows), rowsTxt[0]);
  check('legacy row shows NO process block (display unchanged)', rowsTxt[1].proc === false);
  check('wording: 1-try line / retry line', modRows.some(l => /1回目で せいかい$/.test(l)) && modRows.some(l => /を選んで、やりなおして せいかい（\d+回目）/.test(l)), modRows);
  const localCsv = await readDownload(tp, () => tp.locator('#recordHistoryCsvBtn').click());
  const lc = parseCsv(localCsv);
  check('App-local CSV: header = 9 existing + 1 trailing process column', lc[0].length === 10 && lc[0][9] === 'もんだいごとのかてい', lc[0]);
  check('App-local CSV: every row has 10 columns (mixed legacy/new, no column shift)', lc.filter(r => r.length > 1).every(r => r.length === 10));
  check('App-local CSV: legacy row process cell empty, existing cells intact', lc[1][9] === '' && lc[1][2] === 'やさしい' && lc[1][4] === '6');
  check('App-local CSV: new row process cell == shared module text', lc[2][9] === TokeiDetail.buildDetailCsvRows([rec])[1][9] && lc[2][9].includes('もんだい1（'));

  section('C. 共通「学習のきろく」 とけい詳細');
  const cp = await ctx.newPage(); watch(cp);
  await cp.goto(url('learning-records.html'));
  await cp.waitForSelector('.record-card');
  const tokeiCards = cp.locator('.record-card', { hasText: 'とけい' });
  check('common list shows 2 とけい cards (legacy + new)', await tokeiCards.count() === 2, await tokeiCards.count());
  async function modalRows() {
    return cp.evaluate(() => [...document.querySelectorAll('#detail-modal-body > *')].map(n => n.textContent));
  }
  await tokeiCards.first().click();
  let body = await modalRows();
  const commonProc = body.filter(t => /^もんだい\d/.test(t));
  const expectedCommon = TokeiDetail.getProcessRows(rec).map(r => r.label + r.value);
  check('common detail: 8 process rows, same wording/values as App-local', eq(commonProc, expectedCommon), commonProc);
  check('common detail: existing rows not duplicated (むずかしさ / もんだいのしゅるい once each)', body.filter(t => t.startsWith('むずかしさ')).length === 1 && body.filter(t => t.startsWith('もんだいのしゅるい')).length === 1);
  check('common detail: activity label stays namespaced label (まぜまぜ…not その他)', body.some(t => t.startsWith('活動')) && !body.some(t => t.includes('その他の活動')), body.filter(t => t.startsWith('活動')));
  const commonCsv = await readDownload(cp, () => cp.locator('.detail-csv-actions button').first().click());
  // 既存仕様: 共通側の書き出しはCRLF、教材内はLF(本Phase以前から。列・値は同一)。
  check('common CSV cells == App-local CSV cells (line terminator CRLF vs LF is pre-existing)', eq(parseCsv(commonCsv.replace(/\r\n/g, '\n')), parseCsv(localCsv)));
  await cp.keyboard.press('Escape');
  const legacyCard = tokeiCards.nth(1);
  await legacyCard.click();
  body = await modalRows();
  check('common detail of legacy record: no process rows, no crash', !body.some(t => /^もんだい\d/.test(t)) && body.some(t => t.startsWith('むずかしさ')));
  await cp.keyboard.press('Escape');

  section('D. とけい: 保存失敗でも進行が止まらない');
  await tp.evaluate(() => { const real = Storage.prototype.setItem; window.__realSet = real; Storage.prototype.setItem = function () { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; }; });
  await tp.evaluate(() => { closeRecordHistory(); showSection(3); selectQuizMode('read'); initQuiz(); });
  for (let qi = 0; qi < 8; qi++) {
    const cap = await tp.evaluate(() => window.__cap[window.__cap.length - 1]);
    await tp.locator('#quizChoices .choice-btn').nth(cap.labels.indexOf(cap.correctLabel)).click();
    if (qi < 7) await tp.locator('#nextBtn').click();
  }
  await tp.waitForSelector('#quizFinal', { state: 'visible', timeout: 5000 });
  check('quiz reaches the final screen although localStorage.setItem throws', await tp.locator('#quizFinal').isVisible());
  await tp.evaluate(() => { Storage.prototype.setItem = window.__realSet; });
  check('stored log unchanged by the failed save (still 2)', (await tp.evaluate(() => JSON.parse(localStorage.getItem('tokei_log')).length)) === 2);

  section('A4. とけい: 単独モード(よむ/みつける)の結果画面表 / 未知の種類値');
  async function typeColumn() {
    return tp.evaluate(() => [...document.querySelectorAll('#teacherDetail tbody tr')].map(tr => tr.children[2].textContent));
  }
  // よむ / みつける 単独モード: 全問を1回で正解して結果画面へ(保存はテスト用に塞がない=通常保存される)
  async function playAllCorrect(mode) {
    await tp.evaluate(m => { closeRecordHistory && 0; showSection(3); selectQuizMode(m); initQuiz(); }, mode);
    for (let qi = 0; qi < 8; qi++) {
      const cap = await tp.evaluate(() => window.__cap[window.__cap.length - 1]);
      await tp.locator('#quizChoices .choice-btn').nth(cap.labels.indexOf(cap.correctLabel)).click();
      if (qi < 7) await tp.locator('#nextBtn').click();
    }
    await tp.waitForSelector('#quizFinal', { state: 'visible', timeout: 5000 });
    await tp.locator('#teacherToggle').click();
    const col = await typeColumn();
    const modeText = await tp.evaluate(() => document.getElementById('teacherDetail').firstElementChild.textContent);
    await tp.locator('#teacherToggle').click();
    return { col, modeText };
  }
  const readRes = await playAllCorrect('read');
  check('よむモード: しゅるい列が全8行「よむ」(undefinedなし)', readRes.col.length === 8 && readRes.col.every(v => v === 'よむ'), readRes.col);
  check('よむモード: 「モード：よむもんだい」は従来どおり', readRes.modeText.includes('モード：よむもんだい'));
  const setRes = await playAllCorrect('set');
  check('みつけるモード: しゅるい列が全8行「みつける」(undefinedなし)', setRes.col.length === 8 && setRes.col.every(v => v === 'みつける'), setRes.col);
  check('みつけるモード: 「モード：みつけるもんだい」は従来どおり', setRes.modeText.includes('モード：みつけるもんだい'));
  check('表のHTML全体に「undefined」が出ない', !(await tp.evaluate(() => document.getElementById('teacherDetail').innerHTML.includes('undefined'))));
  // 未知の種類は undefined を出さず「—」
  const unk = await tp.evaluate(() => { const t = quizState.types[0]; quizState.types[0] = 'bogus'; buildTeacherPanel(quizState.results.filter((r, i) => r === true && quizState.attempts[i] === 1).length); const v = document.querySelector('#teacherDetail tbody tr').children[2].textContent; quizState.types[0] = t; return v; });
  check('未知の種類値は「—」(undefinedを出さない)', unk === '—', unk);
  console.log('  sample 表(よむ/みつける) しゅるい列:', JSON.stringify([readRes.col.slice(0, 3), setRes.col.slice(0, 3)]));

  // ────────────────────────────────────────────────────────────
  section('E. しりとり: 正解 / はずれ / 罠で終了');
  // ────────────────────────────────────────────────────────────
  const sp = await ctx.newPage(); watch(sp);
  await sp.goto(url('shiritori2.html'));
  await sp.evaluate(leg => { localStorage.setItem('shiritori2_log', JSON.stringify([leg])); }, LEGACY_SHIRI);
  await sp.reload();
  await sp.evaluate(() => { speechSynthesis.cancel(); window.speak = function () {}; });
  async function state() {
    return sp.evaluate(() => ({ from: currentChar, n0: document.getElementById('name0').textContent, n1: document.getElementById('name1').textContent, ci: correctIdx, trap: isTrapQuestion }));
  }
  const exR = [];
  async function answer(pickCorrect, allowTrapEnd) {
    let s = await state();
    // 罠問題で「はずれ」を選ぶとゲームが終了する。罠終了を意図しない場面では、ランダムに
    // 出た罠問題を非罠の問題へ出し直す(テストの安定化。アプリの挙動は変えない)。
    if (!pickCorrect && !allowTrapEnd && s.trap) {
      await sp.evaluate(() => { const r = Math.random; Math.random = () => 0.9; loadQuestion(); Math.random = r; });
      s = await state();
    }
    const idx = pickCorrect ? s.ci : 1 - s.ci;
    const names = [s.n0, s.n1];
    exR.push({ from: s.from, picked: names[idx], correct: names[s.ci], isCorrect: !!pickCorrect, trap: s.trap });
    await sp.evaluate(i => document.getElementById('card' + i).click(), idx);
  }
  async function forceTrapQuestion(ch) {
    await sp.evaluate(c => { const r = Math.random; Math.random = () => 0.1; currentChar = c; loadQuestion(); Math.random = r; }, ch);
  }
  await sp.locator('#startScreen .q-btn', { hasText: '10もん' }).click();
  await answer(true);  await sp.locator('#nextBtn').click();      // Q1 correct
  await answer(false); await sp.locator('#nextBtn').click();      // Q2 wrong (non-trap)
  await forceTrapQuestion('ら');
  check('forced Q3 is a trap-question', (await state()).trap === true);
  await answer(true);  await sp.locator('#nextBtn').click();      // Q3 trap-question, correct pick
  await forceTrapQuestion('ら');
  await answer(false, true);                                       // Q4 picks the ん-word -> game ends
  await sp.waitForSelector('#gameover.show', { timeout: 6000 });
  await sp.waitForTimeout(300);
  let slog = await sp.evaluate(() => JSON.parse(localStorage.getItem('shiritori2_log')));
  check('trap end: exactly 1 new record (legacy + 1), not duplicated', slog.length === 2, slog.length);
  const r1 = slog[1].payload;
  check('trap end: outcome=trap, aggregates still saved', r1.outcome === 'trap' && r1.mode === 10 && typeof r1.score === 'number' && typeof r1.chainLength === 'number');
  check('trap end: rounds[] == clicked path incl. final trap question (4 rounds)', eq(r1.rounds, exR) && r1.rounds.length === 4, r1.rounds);
  check('trap end: 3 paths present (correct / wrong / trap-ended)', r1.rounds[0].isCorrect && !r1.rounds[1].isCorrect && !r1.rounds[1].trap && r1.rounds[3].trap && !r1.rounds[3].isCorrect && r1.rounds[2].trap && r1.rounds[2].isCorrect);
  check('trap end: 「ん」でおわる word actually picked on last round', /ん$/.test(r1.rounds[3].picked), r1.rounds[3]);
  console.log('  sample rounds[1], rounds[3]:', JSON.stringify([r1.rounds[1], r1.rounds[3]]));
  check('legacy record untouched', eq(slog[0], LEGACY_SHIRI));

  // completed game (10 questions, mixed right/wrong)
  exR.length = 0;
  await sp.evaluate(() => restartGame(10));
  for (let i = 0; i < 10; i++) {
    await answer(i % 3 !== 1);
    await sp.locator('#nextBtn').click();
  }
  await sp.waitForSelector('#gameover.show', { timeout: 6000 });
  slog = await sp.evaluate(() => JSON.parse(localStorage.getItem('shiritori2_log')));
  check('completed game: exactly 1 more record', slog.length === 3, slog.length);
  const r2 = slog[2].payload;
  check('completed game: outcome=completed, rounds[10] == clicked path', r2.outcome === 'completed' && r2.rounds.length === 10 && eq(r2.rounds, exR), r2.rounds);
  check('rounds count equals total answered', r2.rounds.length === r2.total);

  section('F. しりとり: 教材内表示 / CSV / 共通詳細');
  await sp.evaluate(() => { document.getElementById('gameover').classList.remove('show'); });
  await sp.evaluate(() => { goHome(); });
  await openRecordViaSettings(sp);
  const sRows = await sp.evaluate(() => [...document.querySelectorAll('#record-history .record-history-row')].map(r => ({ proc: !!r.querySelector('.record-process'), items: [...r.querySelectorAll('.record-process li')].map(li => li.textContent) })));
  check('3 rows; newest two show process, legacy shows none', sRows.length === 3 && sRows[0].proc && sRows[1].proc && !sRows[2].proc);
  check('App-local lines == shared module (completed)', eq(sRows[0].items, ShiritoriDetail.getProcessRows(slog[2]).map(r => r.label + '：' + r.value)));
  check('App-local lines == shared module (trap)', eq(sRows[1].items, ShiritoriDetail.getProcessRows(slog[1]).map(r => r.label + '：' + r.value)));
  console.log('  sample lines (trap game):', JSON.stringify(sRows[1].items));
  const sCsvLocal = await readDownload(sp, () => sp.locator('#record-csv-btn').click());
  const sc = parseCsv(sCsvLocal);
  check('App-local CSV: 10 columns every row, process col last', sc[0].length === 10 && sc[0][9] === 'もんだいごとのかてい' && sc.filter(r => r.length > 1).every(r => r.length === 10));
  check('App-local CSV: legacy row cell empty + existing cells intact', sc[1][9] === '' && sc[1][7] === 'クリア' && sc[1][8] === '45');
  check('App-local CSV: trap row けっか still んでおわった', sc[2][7] === 'んでおわった');

  await cp.goto(url('learning-records.html'));
  await cp.waitForSelector('.record-card');
  const sCards = cp.locator('.record-card', { hasText: 'しりとり' });
  check('common list shows 3 しりとり cards', await sCards.count() === 3, await sCards.count());
  // order is newest first in the list; find the trap game card by content
  let sCommonCsv = null, trapSeen = false, legacySeen = false, completedSeen = false;
  for (let i = 0; i < 3; i++) {
    await sCards.nth(i).click();
    const b = await modalRows();
    const proc = b.filter(t => /^もんだい\d/.test(t));
    const isTrap = b.some(t => t.includes('ん でおわった'));
    if (proc.length === 0) { legacySeen = true; check('common legacy detail: no process rows, existing rows present', b.some(t => t.startsWith('もんすうモード')) && b.some(t => t.startsWith('けっか'))); }
    else if (isTrap) { trapSeen = true; check('common trap detail == App-local wording/values', eq(proc, ShiritoriDetail.getProcessRows(slog[1]).map(r => r.label + r.value)), proc); }
    else { completedSeen = true; check('common completed detail == App-local wording/values', eq(proc, ShiritoriDetail.getProcessRows(slog[2]).map(r => r.label + r.value)), proc); }
    if (i === 0) sCommonCsv = await readDownload(cp, () => cp.locator('.detail-csv-actions button').first().click());
    await cp.keyboard.press('Escape');
  }
  check('all three common details exercised (legacy/trap/completed)', trapSeen && legacySeen && completedSeen);
  check('common CSV cells == App-local CSV cells', eq(parseCsv(sCommonCsv.replace(/\r\n/g, '\n')), parseCsv(sCsvLocal)));

  section('G. 全体');
  check('no uncaught page errors in any page', errors.length === 0, errors);
  await browser.close();
  console.log(`\n${pass + fail} checks run, ${pass} passed, ${fail} failed.`);
  console.log(fail === 0 ? 'ALL PASS.' : 'FAILURES PRESENT.');
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('TEST HARNESS ERROR', e); process.exit(2); });
