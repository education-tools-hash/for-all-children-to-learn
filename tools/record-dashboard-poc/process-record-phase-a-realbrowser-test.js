#!/usr/bin/env node
// Phase LEARNING-RECORD-PROCESS-PHASE-A — Real-browser verification of the process
// record for suji-manabou.html, matching-app.html and register-app.html.
//
// Drives the ACTUAL app pages and learning-records.html (file://, headless Chromium via
// Playwright for Node) with synthetic data only. Verifies that what is saved matches what
// was actually clicked, and that the App-local 「きろく」, the Common 「学習のきろく」 detail
// and both CSVs show the same wording/values. Automated headless Chromium — NOT an iPad
// Safari / real-device pass.
//
// Test-only: matching's soundOn is switched off (so "ちがいます" unlocks without waiting for
// speech synthesis) and custom card sets are injected into the in-memory allSets. Neither
// changes behaviour under test.
//
// Usage: node tools/record-dashboard-poc/process-record-phase-a-realbrowser-test.js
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
const SU = require(path.join(ROOT, 'assets/js/suji-record-detail.js'));
const MA = require(path.join(ROOT, 'assets/js/matching-record-detail.js'));
const RE = require(path.join(ROOT, 'assets/js/register-record-detail.js'));

let pass = 0, fail = 0;
function check(label, ok, detail) {
  if (ok) { pass++; console.log('  [OK  ]', label); }
  else { fail++; console.log('  [FAIL]', label, detail !== undefined ? '— ' + JSON.stringify(detail) : ''); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clean = s => !/undefined|NaN|\[object|null/.test(s);

function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c === '\r') { /* CRLF */ }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
async function readDownload(page, clickFn) {
  const [dl] = await Promise.all([page.waitForEvent('download'), clickFn()]);
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'procA-')), 'out.csv');
  await dl.saveAs(p);
  return fs.readFileSync(p, 'utf8');
}

const TWO_DAYS_AGO = new Date(Date.now() - 2 * 86400000);
const TWO_DAYS_AGO_ISO = TWO_DAYS_AGO.toISOString();
const sujiTime = d => d.toLocaleDateString('ja-JP') + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
const LEGACY_SUJI = [
  { time: sujiTime(TWO_DAYS_AGO), type: 'trace', data: { num: 4 }, schemaVersion: 1 },
  { time: sujiTime(TWO_DAYS_AGO), type: 'match', data: { difficulty: 2 }, schemaVersion: 1 }
];
const LEGACY_MATCH = { timestamp: TWO_DAYS_AGO_ISO, appId: 'matching-app', activity: 'match-solo', inputMethod: null, schemaVersion: 1, payload: { mode: 'solo', level: 'easy', pairs: 2, displayMode: 'img-text', usedCustomSet: false, moves: 4, durationSec: 20 } };
const LEGACY_REG = { timestamp: TWO_DAYS_AGO_ISO, appId: 'register-app', activity: 'checkout', inputMethod: null, schemaVersion: 1, payload: { itemCount: 2, totalAmount: 300, paymentReceived: 500, change: 200, items: [{ name: 'ふるい商品', quantity: 2, unitPrice: 150, subtotal: 300 }] } };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 1000 }, locale: 'ja-JP', acceptDownloads: true });
  const errors = [];
  const watch = pg => { pg.on('pageerror', e => errors.push(String(e))); };
  const cp = await ctx.newPage(); watch(cp);
  async function commonModalRows() { return cp.evaluate(() => [...document.querySelectorAll('#detail-modal-body > *')].map(n => n.textContent)); }
  async function openCommon() { await cp.goto(url('learning-records.html')); await cp.waitForSelector('.record-card'); }
  const cardsOf = appName => cp.locator('.record-card', { has: cp.locator('.record-app', { hasText: new RegExp('^' + appName + '$') }) });

  // ════════════════ A. すうじ ════════════════
  section('A. すうじ: 実操作 → 保存記録');
  const sp = await ctx.newPage(); watch(sp);
  await sp.goto(url('suji-manabou.html'));
  await sp.evaluate(leg => { localStorage.clear(); localStorage.setItem('suji_log', JSON.stringify(leg)); }, LEGACY_SUJI);
  await sp.reload();
  await sp.locator('.tab-btn[data-tab="match"]').click();
  await sp.locator('.match-diff-btn').nth(0).click(); // 1〜5
  await sp.waitForSelector('#matchArea .match-item');
  const numKeys = await sp.evaluate(() => [...document.querySelectorAll('#matchArea .match-item[data-type="number"]')].map(e => e.dataset.key));
  check('5 number cards on 1〜5', numKeys.length === 5, numKeys);
  const num = k => sp.locator(`#matchArea .match-item[data-type="number"][data-key="${k}"]`);
  const vis = k => sp.locator(`#matchArea .match-item[data-type="visual"][data-key="${k}"]`);
  // 間違いの相手には「まだ解いていない数」を選ぶ(解いた後のカードは反応しないため)。
  const solved = new Set();
  const other = (k, n) => numKeys.filter(x => x !== k && !solved.has(x))[n];
  const expPairs = [];
  // pair E first: 6 misses -> wrongWith capped at 5, attempts keeps the total (7)
  { const k = numKeys[4]; const ws = [other(k, 0), other(k, 1), other(k, 2), other(k, 3), other(k, 0), other(k, 1)];
    for (const w of ws) { await num(k).click(); await vis(w).click(); }
    await num(k).click(); await vis(k).click(); solved.add(k);
    expPairs.push({ num: Number(k), attempts: 7, wrongWith: ws.slice(0, 5) }); }
  // pair B: 2 misses (visual first, then keyboard Enter for the correct visual)
  { const k = numKeys[1]; const w1 = other(k, 0), w2 = other(k, 1);
    await vis(w1).click(); await num(k).click();           // wrong: visual first, then number
    await num(k).click(); await vis(w2).click();           // wrong again
    await num(k).click();
    await vis(k).focus(); await sp.keyboard.press('Enter'); solved.add(k);
    expPairs.push({ num: Number(k), attempts: 3, wrongWith: [w1, w2] }); }
  // pair A: 1 miss (number first), then correct
  { const k = numKeys[0]; const w = other(k, 0);
    await num(k).click(); await vis(w).click();
    await num(k).click(); await vis(k).click(); solved.add(k);
    expPairs.push({ num: Number(k), attempts: 2, wrongWith: [w] }); }
  // pair C / D: first try (number first / visual first)
  { const k = numKeys[2]; await num(k).click(); await vis(k).click(); solved.add(k); expPairs.push({ num: Number(k), attempts: 1, wrongWith: [] }); }
  { const k = numKeys[3]; await vis(k).click(); await num(k).click(); solved.add(k); expPairs.push({ num: Number(k), attempts: 1, wrongWith: [] }); }
  await sp.waitForSelector('#matchComplete.show');
  let slog = await sp.evaluate(() => JSON.parse(localStorage.getItem('suji_log')));
  check('exactly 1 new record (legacy 2 + 1)', slog.length === 3, slog.length);
  const srec = slog[2];
  check('type/difficulty unchanged: match / 1', srec.type === 'match' && srec.data.difficulty === 1 && srec.schemaVersion === 1, srec);
  check('data.pairs == the path actually clicked (wrong picks, attempts, order solved)', eq(srec.data.pairs, expPairs), srec.data.pairs);
  check('wrongWith capped at 5 but attempts keeps the real total (7)', srec.data.pairs[0].wrongWith.length === 5 && srec.data.pairs[0].attempts === 7);
  check('legacy records untouched', eq(slog.slice(0, 2), LEGACY_SUJI));
  console.log('  sample pairs:', JSON.stringify(srec.data.pairs.slice(0, 3)));
  // the trace path is untouched: no pairs, no correctness invented
  const traceBefore = slog[0];
  check('trace record has no process fields (num only)', eq(Object.keys(traceBefore.data), ['num']));
  // second match run after a fresh board must not carry old state over
  await sp.locator('.match-reset-btn').click();
  await sp.waitForSelector('#matchArea .match-item');
  const nk2 = await sp.evaluate(() => [...document.querySelectorAll('#matchArea .match-item[data-type="number"]')].map(e => e.dataset.key));
  for (const k of nk2) {
    await sp.locator(`#matchArea .match-item[data-type="number"][data-key="${k}"]`).click();
    await sp.locator(`#matchArea .match-item[data-type="visual"][data-key="${k}"]`).click();
  }
  await sp.waitForSelector('#matchComplete.show');
  slog = await sp.evaluate(() => JSON.parse(localStorage.getItem('suji_log')));
  check('next board starts clean: 5 pairs, all first-try, no leftover wrongWith', slog.length === 4 && slog[3].data.pairs.length === 5 && slog[3].data.pairs.every(p => p.attempts === 1 && p.wrongWith.length === 0), slog[3] && slog[3].data.pairs);

  section('A2. すうじ: 教材内きろく表示 / CSV');
  // RECORD-ENTRY-UNIFY-1: 「きろく」タブは廃止。入口は せってい →「この教材の きろく」。
  await sp.locator('#donomanaA11yBtn').click(); await sp.waitForTimeout(300);
  await sp.locator('#donomanaSettingsProxy').click(); await sp.waitForTimeout(400);
  await sp.locator('#recordViewBtn').click();
  await sp.waitForTimeout(250);
  const sRows = await sp.evaluate(() => [...document.querySelectorAll('#recordLog > div')].map(r => ({ proc: !!r.querySelector('.proc-rows'), title: r.querySelector('.proc-rows') ? r.querySelector('.proc-rows').firstElementChild.textContent : '', items: [...r.querySelectorAll('.proc-row')].map(x => x.textContent), html: r.innerHTML })));
  check('4 log rows shown newest first', sRows.length === 4, sRows.length);
  check('newest row: 見出し「もんだいごとの かてい」+ 5行 == shared module', sRows[0].proc && sRows[0].title === 'もんだいごとの かてい' && eq(sRows[0].items, SU.getProcessRows(slog[3]).map(r => r.label + ' ' + r.value)), sRows[0]);
  check('2nd row (the played board) == shared module', eq(sRows[1].items, SU.getProcessRows(srec).map(r => r.label + ' ' + r.value)));
  check('wording: 間違えたペア / 一回で合ったペア', sRows[1].items.some(t => /^もんだい\d \d+：\d+こ を選んで、やりなおして せいかい（2回目）$/.test(t)) && sRows[1].items.some(t => /^もんだい\d \d+：1かいめで せいかい$/.test(t)), sRows[1].items);
  check('legacy rows (trace + old match): no process block, no undefined/NaN', !sRows[2].proc && !sRows[3].proc && sRows.every(r => clean(r.html)));
  const sLocalCsv = await readDownload(sp, () => sp.locator('button', { hasText: 'CSVダウンロード' }).click());
  const slc = parseCsv(sLocalCsv).filter(r => r.length > 1);
  check('App-local CSV: header 5 existing + 1 trailing process column', slc[0].length === 6 && slc[0][5] === 'もんだいごとのかてい' && slc[0].slice(0, 5).join('|') === '日付|時刻|種類|すうじ|くわしく', slc[0]);
  check('App-local CSV: every row has 6 columns (no shift)', slc.every(r => r.length === 6));
  check('App-local CSV: legacy trace/match rows keep their cells, process empty', slc[1][2] === 'なぞり' && slc[1][3] === '4' && slc[1][4] === '○' && slc[1][5] === '' && slc[2][2] === 'マッチング' && slc[2][4] === '1-10 クリア' && slc[2][5] === '');
  check('App-local CSV: new rows == shared module text (joined by " / ")', slc[3][5] === SU.processCsvText(srec) && slc[3][5].includes(' / ') && slc[4][5] === SU.processCsvText(slog[3]), slc[3][5]);
  console.log('  sample CSV process cell:', slc[3][5]);

  section('A3. すうじ: 共通「学習のきろく」詳細 / 共通CSV');
  await openCommon();
  const sCards = cardsOf('すうじ まなぼう！');
  const sCount = await sCards.count();
  check('common list shows 4 すうじ cards', sCount === 4, sCount);
  let sawNew = 0, sawLegacy = 0, commonCsvText = null;
  for (let i = 0; i < sCount; i++) {
    await sCards.nth(i).click();
    const body = await commonModalRows();
    const proc = body.filter(t => /^もんだい\d/.test(t));
    if (proc.length === 5) {
      sawNew++;
      const expectA = SU.getProcessRows(srec).map(r => r.label + r.value), expectB = SU.getProcessRows(slog[3]).map(r => r.label + r.value);
      check('common detail: 5 process rows, same wording as App-local', eq(proc, expectA) || eq(proc, expectB), proc);
      if (!commonCsvText) commonCsvText = await readDownload(cp, () => cp.locator('.detail-csv-actions button').first().click());
    } else {
      sawLegacy++;
      check('common detail of legacy record: no process rows, no undefined/NaN', proc.length === 0 && body.every(clean), body);
    }
    await cp.keyboard.press('Escape');
  }
  check('both new (2) and legacy (2) details exercised', sawNew === 2 && sawLegacy === 2, { sawNew, sawLegacy });
  check('common CSV cells == App-local CSV cells', eq(parseCsv(commonCsvText).filter(r => r.length > 1), slc), parseCsv(commonCsvText));

  // ════════════════ B. マッチング ════════════════
  section('B. マッチング: 実操作 → 保存記録');
  const mp = await ctx.newPage(); watch(mp);
  async function openMatching(extraSeed) {
    await mp.goto(url('matching-app.html'));
    await mp.evaluate(a => { const [leg, seedOn] = a; if (seedOn) { localStorage.clear(); localStorage.setItem('matching_log', JSON.stringify([leg])); } }, [LEGACY_MATCH, extraSeed === true]);
    await mp.reload();
    await mp.waitForFunction(() => typeof allSets !== 'undefined' && allSets.length > 0);
    await mp.waitForTimeout(400);
    await mp.evaluate(() => { soundOn = false; });
  }
  async function startMatching(level, opts) {
    opts = opts || {};
    if (opts.custom) {
      await mp.evaluate(() => {
        const cards = []; for (let i = 0; i < 8; i++) cards.push({ label: 'SECRETCARD' + i, emoji: '🍎' });
        allSets.push({ id: 'custom_x', name: 'SECRETSETNAME', displayMode: 'text-only', cards });
        selSetId = 'custom_x';
      });
    }
    if (opts.vs) { await mp.locator('#gm-vs').click(); await mp.locator('.pc-btn[data-pc="2"]').click(); }
    await mp.locator(`.lvl-btn[data-lv="${level}"]`).click();
    await mp.waitForFunction(() => !document.getElementById('start-btn').disabled);
    await mp.locator('#start-btn').click();
    await mp.waitForSelector('#card-grid .card');
  }
  // script entries: [pidA, pidB]  (A===B => a matching pair; otherwise a miss)
  async function playScript(script, opts) {
    opts = opts || {};
    const info = await mp.evaluate(() => gameCards.map((c, i) => ({ i, pid: c._pid, label: c.label || c.emoji || '' })));
    const matchedIdx = new Set(); const exp = []; let player = 1;
    for (const [A, B] of script) {
      const a = info.find(c => c.pid === A && !matchedIdx.has(c.i));
      const b = info.find(c => c.pid === B && !matchedIdx.has(c.i) && c.i !== a.i);
      await mp.locator('#card-grid .card').nth(a.i).click();
      await mp.locator('#card-grid .card').nth(b.i).click();
      const isMatch = A === B;
      const m = { pair: A, result: isMatch ? 'match' : 'miss', cards: opts.custom ? [A, B] : [a.label, b.label] };
      if (!isMatch) m.pair2 = B;
      if (opts.vs) m.player = player;
      exp.push(m);
      if (isMatch) { matchedIdx.add(a.i); matchedIdx.add(b.i); }
      else { if (opts.vs) player = player === 1 ? 2 : 1; await mp.waitForFunction(() => !locked && flipped.length === 0); }
    }
    return exp;
  }
  await openMatching(true);
  await startMatching('normal'); // 6 pairs
  const S1 = [[0, 1], [0, 0], [2, 2], [1, 3], [1, 4], [1, 1], [3, 3], [4, 5], [4, 4], [5, 5]];
  const expMoves = await playScript(S1);
  await mp.waitForSelector('#clear-ov.show');
  let mlog = await mp.evaluate(() => JSON.parse(localStorage.getItem('matching_log')));
  check('exactly 1 new record (legacy + 1)', mlog.length === 2, mlog.length);
  const mrec = mlog[1], MP = mrec.payload;
  check('existing aggregate fields unchanged in meaning (mode/level/pairs/moves/durationSec/usedCustomSet)', MP.mode === 'solo' && MP.level === 'normal' && MP.pairs === 6 && MP.moves === 10 && typeof MP.durationSec === 'number' && MP.usedCustomSet === false && MP.displayMode === 'img-text', MP);
  check('movesDetail == the 10 moves actually played (pair, result, cards, pair2)', eq(MP.movesDetail, expMoves), MP.movesDetail);
  check('moves count == movesDetail length', MP.moves === MP.movesDetail.length);
  check('default set: card labels are saved (standard animals only)', MP.movesDetail.every(m => m.cards.every(c => typeof c === 'string' && c !== '')));
  check('legacy record untouched', eq(mlog[0], LEGACY_MATCH));
  console.log('  sample movesDetail[0..1]:', JSON.stringify(MP.movesDetail.slice(0, 2)));

  section('B2. マッチング: 教材内きろく表示 / CSV');
  await mp.evaluate(() => { document.getElementById('clear-ov').classList.remove('show'); setModalBackgroundInert(false); resetModalScan(); backToSel(); });
  await openRecordViaSettings(mp);
  const mRows = await mp.evaluate(() => [...document.querySelectorAll('#record-history .record-history-row')].map(r => ({ proc: !!r.querySelector('.record-process'), title: r.querySelector('.record-process-title') ? r.querySelector('.record-process-title').textContent : '', items: [...r.querySelectorAll('.record-process-row')].map(x => x.textContent), html: r.innerHTML })));
  check('2 rows: newest shows process, legacy shows none', mRows.length === 2 && mRows[0].proc && !mRows[1].proc, mRows.map(r => r.proc));
  check('見出し「もんだいごとの かてい」+ 行 == shared module', mRows[0].title === 'もんだいごとの かてい' && eq(mRows[0].items, MA.getProcessRows(mrec).map(r => r.label + ' ' + r.value)), mRows[0]);
  check('wording: 「○○：2かいめで マッチ（○○と○○を選んだ）」と「○○：1かいめで マッチ」', mRows[0].items.some(t => /^もんだい\d .+：\d+かいめで マッチ（.+と.+を選んだ）$/.test(t)) && mRows[0].items.some(t => /^もんだい\d .+：1かいめで マッチ$/.test(t)), mRows[0].items);
  check('legacy row: no undefined/NaN', mRows.every(r => clean(r.html)));
  const mLocalCsv = await readDownload(mp, () => mp.locator('#record-csv-btn').click());
  const mlc = parseCsv(mLocalCsv).filter(r => r.length > 1);
  check('App-local CSV: 9 existing + 1 trailing, every row 10 columns', mlc[0].length === 10 && mlc[0][9] === 'もんだいごとのかてい' && mlc[0][8] === 'オリジナルセット' && mlc.every(r => r.length === 10), mlc[0]);
  check('App-local CSV: legacy row empty process + intact cells; new row == shared module', mlc[1][9] === '' && mlc[1][2] === 'ひとりで' && mlc[1][5] === '4' && mlc[2][9] === MA.processCsvText(mrec) && mlc[2][9].includes(' / '), mlc[2]);
  console.log('  sample CSV process cell:', mlc[2][9]);

  section('B3. マッチング: 共通「学習のきろく」詳細 / 共通CSV');
  await openCommon();
  const mCards = cardsOf('マッチング');
  check('common list shows 2 マッチング cards', await mCards.count() === 2, await mCards.count());
  let mCommonCsv = null;
  for (let i = 0; i < 2; i++) {
    await mCards.nth(i).click();
    const body = await commonModalRows();
    const proc = body.filter(t => /^もんだい\d/.test(t));
    if (proc.length > 0) {
      check('common detail: process rows == App-local wording/values', eq(proc, MA.getProcessRows(mrec).map(r => r.label + r.value)), proc);
      mCommonCsv = await readDownload(cp, () => cp.locator('.detail-csv-actions button').first().click());
    } else {
      check('common detail of legacy record: no process rows, no undefined/NaN', body.every(clean) && body.some(t => t.includes('ペア')), body);
    }
    await cp.keyboard.press('Escape');
  }
  check('common CSV cells == App-local CSV cells', eq(parseCsv(mCommonCsv).filter(r => r.length > 1), mlc));

  section('B4. マッチング: カスタムセット+対戦で自由入力が漏れない / 手数の上限');
  await openMatching(false);
  await startMatching('normal', { custom: true, vs: true });
  const S2 = [[0, 1], [2, 3], [0, 0], [1, 1], [2, 2], [3, 3], [4, 5], [4, 4], [5, 5]];
  const expC = await playScript(S2, { custom: true, vs: true });
  await mp.waitForSelector('#vs-result-ov.show');
  const rawLog = await mp.evaluate(() => localStorage.getItem('matching_log'));
  const clog = JSON.parse(rawLog);
  const crec = clog[clog.length - 1], CP = crec.payload;
  check('custom+vs: usedCustomSet true, playerCount 2, aggregates intact', CP.usedCustomSet === true && CP.mode === 'vs' && CP.playerCount === 2 && typeof CP.moves === 'number', CP);
  check('custom set: cards are pair numbers only, equal to the moves played', eq(CP.movesDetail, expC), CP.movesDetail);
  check('vs: player is a number (1/2) on every move and changes after a miss', CP.movesDetail.every(m => m.player === 1 || m.player === 2) && CP.movesDetail[0].player === 1 && CP.movesDetail[1].player === 2, CP.movesDetail.map(m => m.player));
  check('LEAK: stored log contains no custom card label, set name or player name', !/SECRET/.test(rawLog) && !rawLog.includes('プレイヤー') && !rawLog.includes('SECRETSETNAME'));
  const cLines = MA.getProcessRows(crec);
  check('custom set lines use 「ペアN」 only (no card labels)', cLines.length === 6 && cLines.every(r => /^ペア\d：\d+かいめで マッチ$/.test(r.value)), cLines);
  await openCommon();
  const mCards2 = cardsOf('マッチング');
  await mCards2.first().click();
  const cBody = await commonModalRows();
  check('common detail for custom/vs game: lines present, no leak, no undefined', cBody.filter(t => /^もんだい\d/.test(t)).length === 6 && cBody.every(t => clean(t) && !/SECRET/.test(t)), cBody);
  await cp.keyboard.press('Escape');

  // 手数の上限: recordMove を70回呼んでから通常どおりクリアする(50〜70手)
  await openMatching(false);
  await startMatching('easy');
  await mp.evaluate(() => { const a = gameCards[0], b = gameCards.find(c => c._pid !== a._pid); for (let i = 0; i < 70; i++) recordMove(a, b, false); });
  await playScript([[0, 0], [1, 1]]);
  await mp.waitForSelector('#clear-ov.show');
  const capLog = await mp.evaluate(() => JSON.parse(localStorage.getItem('matching_log')));
  const capP = capLog[capLog.length - 1].payload;
  check('cap: movesDetail limited to 60, omitted count kept (12 = 70+2-60)', capP.movesDetail.length === 60 && capP.movesDetailOmitted === 12, { len: capP.movesDetail.length, om: capP.movesDetailOmitted });
  check('cap: the moves count stays the real play (2 real flips pairs; moves untouched by the cap)', capP.moves === 2, capP.moves);
  check('cap: shared module adds the メモ row naming the omitted count', MA.getProcessRows(capLog[capLog.length - 1]).slice(-1)[0].value.includes('のこり12手'));
  const capSize = JSON.stringify(capLog[capLog.length - 1]).length;
  check('cap: one record stays small (< 8KB)', capSize < 8192, capSize);

  // ════════════════ C. レジ ════════════════
  section('C. レジ: 実操作 → 保存記録');
  const rp = await ctx.newPage(); watch(rp);
  await rp.goto(url('register-app.html'));
  await rp.evaluate(leg => { localStorage.clear(); localStorage.setItem('register_log', JSON.stringify([leg])); }, LEGACY_REG);
  await rp.reload();
  await rp.waitForSelector('.product-card');
  const prods = await rp.evaluate(() => products.map(p => ({ id: p.id, name: p.name, price: p.price })));
  check('at least 3 products available for the scenario', prods.length >= 3, prods.length);
  const [PA, PB, PC] = prods;
  const addBtn = p => rp.locator(`.product-card[data-id="${p.id}"]`).click();
  const qty = (p, act) => rp.locator(`.qty-btn[data-action="${act}"][data-id="${p.id}"]`).click();
  const num$ = d => rp.locator(`.num-btn[data-num="${d}"]`).click();
  async function pay(total, opts) {
    await rp.locator('#payment-btn').click();
    const R = String(Math.ceil(total / 100) * 100 + (opts.extra || 0));
    let corrections = 0;
    if (opts.fix) {
      await num$('del');                       // empty: not a correction
      await num$('9'); await num$('del'); corrections++;
      for (const d of R) await num$(d);
      await num$('del'); corrections++;        // remove the last digit
      await num$(R[R.length - 1]);
    } else { for (const d of R) await num$(d); }
    await rp.locator('#payment-confirm').click();
    return { received: Number(R), corrections };
  }
  // checkout 1
  await addBtn(PA); await addBtn(PA); await addBtn(PB);
  await qty(PA, 'inc'); await qty(PA, 'dec');
  await rp.locator(`.delete-item-btn[data-id="${PB.id}"]`).click();
  await addBtn(PC);
  const total1 = 2 * PA.price + PC.price;
  const p1 = await pay(total1, { fix: true });
  await rp.waitForFunction(() => cart.length === 0);
  let rlog = await rp.evaluate(() => JSON.parse(localStorage.getItem('register_log')));
  check('exactly 1 new record (legacy + 1)', rlog.length === 2, rlog.length);
  const r1 = rlog[1], R1 = r1.payload;
  check('existing fields unchanged: itemCount/totalAmount/paymentReceived/change/items', R1.itemCount === 3 && R1.totalAmount === total1 && R1.paymentReceived === p1.received && R1.change === p1.received - total1 && R1.items.length === 2 && R1.items[0].name === PA.name && R1.items[0].quantity === 2 && R1.items[1].name === PC.name, R1);
  const expEv1 = [{ k: 'add', n: PA.name }, { k: 'add', n: PA.name }, { k: 'add', n: PB.name }, { k: 'inc', n: PA.name }, { k: 'dec', n: PA.name }, { k: 'del', n: PB.name }, { k: 'add', n: PC.name }];
  check('process.events == the cart operations actually performed (add/add/add/inc/dec/del/add)', eq(R1.process.events, expEv1), R1.process.events);
  check('process.corrections == ⌫ presses that removed a digit (2); ⌫ on empty not counted', R1.process.corrections === 2 && p1.corrections === 2, R1.process);
  check('process.durationSec is a number >= 0', typeof R1.process.durationSec === 'number' && R1.process.durationSec >= 0 && R1.process.durationSec < 120, R1.process.durationSec);
  check('no eventsOmitted when under the cap', R1.process.eventsOmitted === undefined);
  check('legacy record untouched', eq(rlog[0], LEGACY_REG));
  console.log('  sample process:', JSON.stringify(R1.process));
  // checkout 2: dec to zero counts as del, reset is an event, and checkout 1 left nothing behind
  await addBtn(PA); await addBtn(PB); await qty(PB, 'dec');
  await rp.locator('#clear-cart-btn').click();
  await addBtn(PC);
  const total2 = PC.price;
  const p2 = await pay(total2, { fix: false });
  await rp.waitForFunction(() => cart.length === 0);
  rlog = await rp.evaluate(() => JSON.parse(localStorage.getItem('register_log')));
  const r2 = rlog[2], R2 = r2.payload;
  const expEv2 = [{ k: 'add', n: PA.name }, { k: 'add', n: PB.name }, { k: 'del', n: PB.name }, { k: 'reset' }, { k: 'add', n: PC.name }];
  check('checkout 2: events == add/add/del(dec to 0)/reset/add; nothing carried over from checkout 1', eq(R2.process.events, expEv2) && R2.process.corrections === 0, R2.process);
  check('checkout 2: totals unchanged semantics', R2.totalAmount === total2 && R2.paymentReceived === p2.received && R2.itemCount === 1);
  // cap: 50 adds -> 40 events + eventsOmitted 10
  await rp.evaluate(id => { for (let i = 0; i < 50; i++) addToCart(id); }, PA.id);
  const total3 = 50 * PA.price;
  await pay(total3, { fix: false });
  await rp.waitForFunction(() => cart.length === 0);
  rlog = await rp.evaluate(() => JSON.parse(localStorage.getItem('register_log')));
  const R3 = rlog[3].payload;
  check('cap: 40 events kept, eventsOmitted = 10, itemCount still the real 50', R3.process.events.length === 40 && R3.process.eventsOmitted === 10 && R3.itemCount === 50, { n: R3.process.events.length, o: R3.process.eventsOmitted });
  check('cap: one record stays small (< 8KB)', JSON.stringify(rlog[3]).length < 8192, JSON.stringify(rlog[3]).length);

  section('C2. レジ: 教材内きろく表示 / CSV');
  await openRecordViaSettings(rp);
  const rRows = await rp.evaluate(() => [...document.querySelectorAll('#record-history .record-history-row')].map(r => ({ proc: !!r.querySelector('.record-process'), title: r.querySelector('.record-process-title') ? r.querySelector('.record-process-title').textContent : '', items: [...r.querySelectorAll('.record-process-row')].map(x => x.textContent), html: r.innerHTML })));
  check('4 rows; 3 new rows show process, legacy shows none', rRows.length === 4 && rRows.slice(0, 3).every(r => r.proc) && !rRows[3].proc, rRows.map(r => r.proc));
  check('見出し「かいけいの かてい」+ 1行 == shared module (checkout 1)', rRows[2].title === 'かいけいの かてい' && eq(rRows[2].items, RE.getProcessRows(r1).map(r => r.value)), rRows[2]);
  check('wording: ○○×2 を入れた … → おあずかり N円（なおし 2回）→ おつり N円', rRows[2].items[0].startsWith(PA.name + '×2 を入れた → ' + PB.name + ' を入れた') && rRows[2].items[0].includes(PB.name + ' を消した') && rRows[2].items[0].includes('（なおし 2回） → おつり ') && rRows[2].items[0].endsWith(R1.change + '円'), rRows[2].items);
  check('checkout 2 line: ぜんぶ 消した, no なおし', rRows[1].items[0].includes('ぜんぶ 消した') && !rRows[1].items[0].includes('なおし'), rRows[1].items);
  check('legacy row: no undefined/NaN', rRows.every(r => clean(r.html)));
  const rLocalCsv = await readDownload(rp, () => rp.locator('#record-csv-btn').click());
  const rlc = parseCsv(rLocalCsv).filter(r => r.length > 1);
  check('App-local CSV: 7 existing + 1 trailing 「かいけいのかてい」, every row 8 columns', rlc[0].length === 8 && rlc[0][7] === 'かいけいのかてい' && rlc[0][6] === 'おつり' && rlc.every(r => r.length === 8), rlc[0]);
  check('App-local CSV: legacy row empty process + intact cells; new row == shared module', rlc[1][7] === '' && rlc[1][2] === 'ふるい商品×2（300円）' && rlc[2][7] === RE.processCsvText(r1) && rlc[2][7].includes('なおし 2回'), rlc[2]);
  console.log('  sample CSV process cell:', rlc[2][7]);

  section('C3. レジ: 共通「学習のきろく」詳細 / 共通CSV');
  await openCommon();
  const rCards = cardsOf('はんばいかい レジ');
  const rCount = await rCards.count();
  check('common list shows 4 レジ cards', rCount === 4, rCount);
  let rCommonCsv = null, rNew = 0, rOld = 0;
  const wants = [r1, r2, rlog[3]].map(x => RE.getProcessRows(x)[0].label + RE.getProcessRows(x)[0].value);
  for (let i = 0; i < rCount; i++) {
    await rCards.nth(i).click();
    const body = await commonModalRows();
    const proc = body.filter(t => t.startsWith('かいけいの かてい'));
    if (proc.length === 1) {
      rNew++;
      check('common detail: 1 process row, same wording as App-local', wants.includes(proc[0]), proc);
      if (!rCommonCsv) rCommonCsv = await readDownload(cp, () => cp.locator('.detail-csv-actions button').first().click());
    } else {
      rOld++;
      check('common detail of legacy record: no process row, no undefined/NaN', proc.length === 0 && body.every(clean), body);
    }
    await cp.keyboard.press('Escape');
  }
  check('3 new + 1 legacy details exercised', rNew === 3 && rOld === 1, { rNew, rOld });
  check('common CSV cells == App-local CSV cells', eq(parseCsv(rCommonCsv).filter(r => r.length > 1), rlc));

  section('D. 全体');
  check('no uncaught page errors in any page', errors.length === 0, errors);
  await browser.close();
  console.log(`\n${pass + fail} checks run, ${pass} passed, ${fail} failed.`);
  console.log(fail === 0 ? 'ALL PASS.' : 'FAILURES PRESENT.');
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('TEST HARNESS ERROR', e); process.exit(2); });
