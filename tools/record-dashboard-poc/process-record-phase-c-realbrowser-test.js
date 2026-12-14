#!/usr/bin/env node
// Phase LEARNING-RECORD-PROCESS-PHASE-C — Real-browser verification of the process
// record for timetable-app.html, sugoroku-app.html and cup_game.html.
//
// Drives the ACTUAL app pages and learning-records.html (file://, headless Chromium via
// Playwright for Node) with synthetic data only. Verifies that what is saved matches what
// was actually clicked, and that the App-local 「きろく」, the Common 「学習のきろく」 detail
// and both CSVs show the same wording/values. Automated headless Chromium — NOT an iPad
// Safari / real-device pass.
//
// Test-only: sugoroku's board cells 2/4/6 are given a fixed gift event after the board is built so an event
// turn is guaranteed; a custom cell with a sentinel text and a sentinel player name are set up to prove they
// never reach the record. Nothing else in the pages is modified; the clicks are real.
//
// Usage: node tools/record-dashboard-poc/process-record-phase-c-realbrowser-test.js
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..');
const url = f => 'file://' + path.join(ROOT, f);
const TT = require(path.join(ROOT, 'assets/js/timetable-record-detail.js'));
const SG = require(path.join(ROOT, 'assets/js/sugoroku-record-detail.js'));
const CG = require(path.join(ROOT, 'assets/js/cup-game-record-detail.js'));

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
// RECORD-ENTRY-UNIFY-2A: 左下の「📋 きろく」は廃止。記録は 歯車 → せってい →「📋 この教材の きろく」から開く(入口変更に伴う手順の更新)。
async function openRecordViaSettings(page) {
  await page.locator('#donomanaA11yBtn').click(); await page.waitForTimeout(300);
  await page.locator('#donomanaSettingsProxy').click(); await page.waitForTimeout(500);
  await page.locator('#recordViewBtn').scrollIntoViewIfNeeded().catch(() => {});
  await page.locator('#recordViewBtn').click();
  await page.waitForSelector('#donomanaProcessRecordList', { state: 'visible' });
}
async function readDownload(page, clickFn) {
  const [dl] = await Promise.all([page.waitForEvent('download'), clickFn()]);
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'procC-')), 'out.csv');
  await dl.saveAs(p);
  return fs.readFileSync(p, 'utf8');
}

const SENT_NAME = 'ひみつSENTINEL名前', SENT_CELL = 'ひみつSENTINELマス', SENT_DEST = 'ひみつSENTINEL行き先', SENT_MEMO = 'ひみつSENTINELメモ';

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 1000 }, locale: 'ja-JP', acceptDownloads: true });
  const errors = [];
  const watch = pg => { pg.on('pageerror', e => errors.push(String(e))); };
  const cp = await ctx.newPage(); watch(cp);
  async function commonModalRows() { return cp.evaluate(() => [...document.querySelectorAll('#detail-modal-body > *')].map(n => n.textContent)); }
  async function openCommon() { await cp.goto(url('learning-records.html')); await cp.waitForSelector('.record-card'); }
  const cardsOf = appName => cp.locator('.record-card', { has: cp.locator('.record-app', { hasText: new RegExp('^' + appName + '$') }) });
  const lsGet = (pg, key) => pg.evaluate(k => JSON.parse(localStorage.getItem(k) || '[]'), key);
  const rowText = r => r.label + ' ' + r.value;
  // 共通詳細: 過程行 = モジュール出力と同じ(ラベルと値を連結した文字列で比較)
  async function commonCheck(appName, logKey, mod, rowRe, expectAll, extraBodyCheck) {
    await openCommon();
    const cards = cardsOf(appName);
    const n = await cards.count();
    const seenSets = []; let commonCsv = null; let leaked = false;
    for (let i = 0; i < n; i++) {
      await cards.nth(i).click();
      const body = await commonModalRows();
      if (extraBodyCheck && extraBodyCheck(body.join('\n'))) leaked = true;
      check(appName + ' 共通詳細: undefined/NaNなし', body.every(clean), body);
      seenSets.push(body.filter(t => rowRe.test(t)));
      if (!commonCsv && await cp.locator('.detail-csv-actions button').count() > 0) commonCsv = await readDownload(cp, () => cp.locator('.detail-csv-actions button').first().click());
      await cp.keyboard.press('Escape');
    }
    return { n, seenSets, commonCsv, leaked };
  }

  // ════════════════ A. カップゲーム ════════════════
  section('A. カップゲーム: 実操作 → 保存記録');
  const cg = await ctx.newPage(); watch(cg);
  await cg.goto(url('cup_game.html'));
  await cg.evaluate(() => localStorage.clear());
  await cg.reload();
  await cg.waitForSelector('#startBtn');
  async function cupTrial(wantCorrect) {
    await cg.locator('#startBtn').click();
    await cg.waitForFunction(() => phase === 'guess', null, { timeout: 60000 });
    const info = await cg.evaluate(w => { const target = dollIndex; const pick = w ? target : (target + 1) % cupCount; return { target, pick }; }, wantCorrect);
    await cg.waitForTimeout(300);
    await cg.locator('#cupArea .cup-wrapper, .cup-wrapper').nth(info.pick).click();
    await cg.waitForFunction(() => document.getElementById('resultOverlay').classList.contains('show'), null, { timeout: 20000 });
    await cg.locator('#resultOverlay button').first().click();
    await cg.waitForFunction(() => phase === 'idle');
    return { target: info.target + 1, selected: info.pick + 1, isCorrect: wantCorrect };
  }
  const cupExp = [await cupTrial(false), await cupTrial(true)];
  let clog = await lsGet(cg, 'cup_game_log');
  check('1セッション=1レコード(2試行でも1件)', clog.length === 1, clog.length);
  const c1 = clog[0];
  check('payload: cups/total/correct と trials == 実際にえらんだ内容(順序つき)', c1.payload.cups === 2 && c1.payload.total === 2 && c1.payload.correct === 1 && eq(c1.payload.trials.map(t => ({ target: t.target, selected: t.selected, isCorrect: t.isCorrect })), cupExp), c1.payload);
  check('反応時間は数値(ms)で残る', c1.payload.trials.every(t => typeof t.responseTimeMs === 'number' && t.responseTimeMs > 0 && t.responseTimeMs < 120000), c1.payload.trials);
  check('Core Schema: appId=cup_game / schemaVersion=1', c1.appId === 'cup_game' && c1.schemaVersion === 1 && typeof c1.timestamp === 'string');
  console.log('  sample trials:', JSON.stringify(c1.payload.trials));
  // カップの数を変える → 新しいセッション(別レコード)
  await cg.locator('.cup-count-btn[data-count="3"]').click();
  const cup3 = await cupTrial(true);
  clog = await lsGet(cg, 'cup_game_log');
  check('カップの数を変えると新しいレコード(2件目・cups=3)', clog.length === 2 && clog[1].payload.cups === 3 && clog[1].payload.total === 1 && eq({ t: clog[1].payload.trials[0].target, s: clog[1].payload.trials[0].selected }, { t: cup3.target, s: cup3.selected }) && eq(clog[0], c1), clog.map(x => x.payload.cups));
  // 途中で離れる: 試行を始めて回答前にリロード → 未回答の試行は記録されない
  await cg.locator('#startBtn').click();
  await cg.waitForFunction(() => phase === 'peek' || phase === 'shuffle' || phase === 'guess');
  await cg.reload();
  clog = await lsGet(cg, 'cup_game_log');
  check('回答前に離れた試行は記録されない(件数・内容とも変化なし)', clog.length === 2 && clog[1].payload.total === 1);

  section('A2. カップゲーム: 教材内きろく / CSV');
  await openRecordViaSettings(cg);
  const cgView = await cg.evaluate(() => [...document.querySelectorAll('#donomanaProcessRecordList > div')].map(d => ({ lines: [...d.children].map(c => c.textContent) })));
  // 読みやすさ直し(すごろくだけ): 他の教材のきろくビューアは行間・帯のスタイルが付かず従来どおり
  check('他の教材(cgView)のビューアは従来どおり(過程の行に追加スタイルなし・帯なし)', await cg.evaluate(() => { const rows = [...document.querySelectorAll('#donomanaProcessRecordList .process-row')]; return rows.length > 0 && rows.every(r => !r.getAttribute('style')) && document.querySelectorAll('#donomanaProcessRecordList .result-row').length === 0; }));
  check('新しい順に2件・最新は 3こ・1/1', cgView.length === 2 && cgView[0].lines[0].includes('カップ3こ') && cgView[1].lines[0].includes('カップ2こ'), cgView);
  check('見出し「しこうごとの かてい」と過程行 == 共有モジュール', cgView[1].lines[1] === 'しこうごとの かてい' && eq(cgView[1].lines.slice(2), CG.getProcessRows(c1).map(rowText)) && cgView[1].lines.slice(2).length === 2, cgView[1].lines);
  check('不正解行/正解行の文言', /^しこう1は \d+ばんめ：\d+ばんめ を選んだ（せいかいは \d+ばんめ）（\d+\.\d+びょう）$/.test(cgView[1].lines[2]) && /^しこう2は \d+ばんめ：\d+ばんめ を選んで せいかい（\d+\.\d+びょう）$/.test(cgView[1].lines[3]), cgView[1].lines);
  const cgLocalCsv = await readDownload(cg, () => cg.locator('#donomanaProcessRecordCsv').click());
  const cgl = parseCsv(cgLocalCsv).filter(r => r.length > 1);
  check('CSV: 6列・末尾が「しこうごとのかてい」・全行同じ列数', cgl[0].length === 6 && cgl[0][5] === 'しこうごとのかてい' && cgl.every(r => r.length === 6), cgl[0]);
  check('CSV: 過程列 == 共有モジュール(「 / 」区切り)', cgl[1][5] === CG.processCsvText(c1) && cgl[1][5].includes(' / ') && cgl[2][5] === CG.processCsvText(clog[1]), cgl[1]);
  console.log('  sample CSV process cell:', cgl[1][5]);

  section('A3. カップゲーム: 共通「学習のきろく」');
  const cgc = await commonCheck('どこかな？カップゲーム', 'cup_game_log', CG, /^しこう\d+は/, null);
  check('共通一覧に 2件', cgc.n === 2, cgc.n);
  check('共通詳細の過程行 == 教材内と同じ文言', eq(cgc.seenSets.map(a => a.join('|')).sort(), [CG.getProcessRows(c1).map(r => r.label + r.value).join('|'), CG.getProcessRows(clog[1]).map(r => r.label + r.value).join('|')].sort()), cgc.seenSets);
  check('共通CSV == 教材内CSV の中身', eq(parseCsv(cgc.commonCsv).filter(r => r.length > 1), cgl));

  // ════════════════ B. すごろく ════════════════
  section('B. すごろく: 実操作 → 保存記録');
  const sp = await ctx.newPage(); watch(sp);
  await sp.goto(url('sugoroku-app.html'));
  await sp.evaluate(() => localStorage.clear());
  await sp.reload();
  await sp.waitForSelector('#gobtn');
  await sp.evaluate(a => { customCells[2] = { text: a, type: 'c-custom', icon: '⭐', photoDataUrl: null, event: null }; }, SENT_CELL);
  await sp.locator('#pc-grid > *').nth(1).click();              // 2にん
  await sp.locator('#name-input-0').fill(SENT_NAME);
  await sp.locator('#gobtn').click();
  await sp.waitForFunction(() => gActive === true && document.getElementById('rollbtn') && !document.getElementById('rollbtn').disabled, null, { timeout: 15000 });
  // 2,4,6マスにだけプレゼント(3マスすすむ)を置く: 目が偶数ならイベントあり、奇数ならイベントなしになる
  await sp.evaluate(() => { for (let i = 1; i < nC - 1; i++) board[i].ev = (i % 2 === 0 && i <= 6) ? EVL[0] : null; });
  const sgExp = [];
  let guard = 0;
  while (guard++ < 40) {
    if (await sp.evaluate(() => document.getElementById('goalmod').classList.contains('on'))) break;
    await sp.waitForFunction(() => !rolling && !document.getElementById('rollbtn').disabled || document.getElementById('goalmod').classList.contains('on'), null, { timeout: 30000 });
    if (await sp.evaluate(() => document.getElementById('goalmod').classList.contains('on'))) break;
    const before = await sp.evaluate(() => ({ pi: ci, from: players[ci].pos, name: players[ci].name }));
    await sp.locator('#rollbtn').click();
    // さいころの目は結果表示のあとに読む
    await sp.waitForFunction(() => document.getElementById('evmod').classList.contains('on') || (!rolling && !document.getElementById('rollbtn').disabled) || document.getElementById('goalmod').classList.contains('on') || (rolling === false && ci !== undefined && false), null, { timeout: 30000 });
    const dice = await sp.evaluate(() => Number(document.getElementById('dnum').textContent));
    let event = '';
    if (await sp.evaluate(() => document.getElementById('evmod').classList.contains('on'))) {
      event = await sp.evaluate(() => document.getElementById('evtt').textContent);
      await sp.locator('#evok').click();
      await sp.waitForFunction(() => !rolling || document.getElementById('goalmod').classList.contains('on'), null, { timeout: 30000 });
    }
    await sp.waitForTimeout(300);
    const to = await sp.evaluate(i => players[i].pos, before.pi);
    sgExp.push({ who: 'プレイヤー' + (before.pi + 1), dice, from: before.from, to, event });
  }
  await sp.waitForFunction(() => document.getElementById('goalmod').classList.contains('on'), null, { timeout: 60000 });
  await sp.waitForTimeout(400);
  const slog = await lsGet(sp, 'sugoroku_log');
  check('1ゲーム=1レコード', slog.length === 1, slog.length);
  const s1 = slog[0];
  check('payload: cells/players/turnCount/finished', s1.payload.cells === 20 && s1.payload.players === 2 && s1.payload.finished === true && s1.payload.turnCount === sgExp.length && typeof s1.payload.durationSec === 'number', s1.payload);
  // 最後の手番のtoは、ゴール処理のあとで読むため比較から外れうる(ゴール=マスの数-1)ので、最後だけ別に確認する
  const got = s1.payload.turns.map(t => ({ who: t.who, dice: t.dice, from: t.from, to: t.to, event: t.event }));
  check('turns == 実際の さいころの目・進み方・イベント(最後の手番以外は完全一致)', eq(got.slice(0, -1), sgExp.slice(0, -1)), { got, sgExp });
  check('最後の手番はゴール(to=マスの数-1)', got[got.length - 1].to === 19 && got[got.length - 1].dice === sgExp[sgExp.length - 1].dice, got[got.length - 1]);
  check('イベントありの手番と、なしの手番の両方を含む', got.some(t => t.event === 'プレゼント！') && got.some(t => t.event === ''), got.map(t => t.event));
  const rawS = JSON.stringify(slog);
  check('★カスタムマスの文字・プレイヤー名は記録に出ない', !rawS.includes('SENTINEL') && !rawS.includes('ひみつ'), rawS.slice(0, 300));
  console.log('  sample turns:', JSON.stringify(s1.payload.turns.slice(0, 3)));
  // 途中で離れる: 新しいゲームを2手で離れる
  await sp.reload();
  await sp.waitForSelector('#gobtn');
  await sp.locator('#gobtn').click();
  await sp.waitForFunction(() => gActive === true && !document.getElementById('rollbtn').disabled, null, { timeout: 15000 });
  for (let k = 0; k < 2; k++) {
    await sp.waitForFunction(() => !rolling && !document.getElementById('rollbtn').disabled && !document.getElementById('evmod').classList.contains('on'), null, { timeout: 30000 });
    await sp.locator('#rollbtn').click();
    await sp.waitForFunction(() => document.getElementById('evmod').classList.contains('on') || (!rolling && !document.getElementById('rollbtn').disabled), null, { timeout: 30000 });
    if (await sp.evaluate(() => document.getElementById('evmod').classList.contains('on'))) { await sp.locator('#evok').click(); await sp.waitForFunction(() => !rolling, null, { timeout: 30000 }); }
  }
  await sp.reload();
  const slog2 = await lsGet(sp, 'sugoroku_log');
  check('途中で離れたゲームも1件残る(finished=false・手番2・最初のゲームは不変)', slog2.length === 2 && slog2[1].payload.finished === false && slog2[1].payload.turnCount === 2 && slog2[1].payload.players === 1 && eq(slog2[0], s1), slog2.map(x => x.payload.finished));

  section('B2. すごろく: 教材内きろく / CSV');
  await openRecordViaSettings(sp);
  const sgView = await sp.evaluate(() => [...document.querySelectorAll('#donomanaProcessRecordList > div')].map(d => ({ lines: [...d.children].map(c => c.textContent) })));
  check('新しい順に2件', sgView.length === 2 && sgView[0].lines[0].includes('とちゅうまで') && sgView[1].lines[0].includes('ゴール'), sgView.map(v => v.lines[0]));
  // Phase D後: 2人以上のゴール済みの記録は、見出しの前に「さいしゅうじゅんい」の行が付く(1人用には付かない)
  const sgHead = lines => lines.indexOf('さいころを ふった じゅんばん');
  check('見出し「さいころを ふった じゅんばん」と過程行 == 共有モジュール', sgHead(sgView[1].lines) >= 1 && eq(sgView[1].lines.slice(sgHead(sgView[1].lines) + 1), SG.getProcessRows(s1).map(rowText)) && sgHead(sgView[0].lines) === 1 && eq(sgView[0].lines.slice(2), SG.getProcessRows(slog2[1]).map(rowText)), sgView[1].lines);
  check('文言: ひとりプレイは who なし/ふたりは who つき・「N かいめ」', /^1かいめ さいころ\d：/.test(sgView[0].lines[2]) && !/プレイヤー/.test(sgView[0].lines[2]) && /^1かいめ プレイヤー1 さいころ\d：/.test(sgView[1].lines[sgHead(sgView[1].lines) + 1]), [sgView[0].lines[2], sgView[1].lines[sgHead(sgView[1].lines) + 1]]);
  check('正誤の語は出ない', sgView.every(v => v.lines.slice(1).every(t => !/せいかい|まちがい|ざんねん/.test(t))));
  const sgLocalCsv = await readDownload(sp, () => sp.locator('#donomanaProcessRecordCsv').click());
  const sgl = parseCsv(sgLocalCsv).filter(r => r.length > 1);
  check('CSV: 8列(Phase D後: 順位列が過程列の直前)・末尾が「さいころをふったじゅんばん」・過程列 == 共有モジュール', sgl[0].length === 8 && sgl[0][6] === 'さいしゅうじゅんい' && sgl[0][7] === 'さいころをふったじゅんばん' && sgl.every(r => r.length === 8) && sgl[1][7] === SG.processCsvText(s1) && sgl[2][7] === SG.processCsvText(slog2[1]), sgl[0]);
  check('★CSVにもカスタム文字・名前は出ない', !sgLocalCsv.includes('SENTINEL'));

  section('B3. すごろく: 共通「学習のきろく」');
  const sgc = await commonCheck('すごろく', 'sugoroku_log', SG, /^\d+かいめ/, null, b => b.includes('SENTINEL'));
  check('共通一覧に 2件', sgc.n === 2, sgc.n);
  check('共通詳細の過程行 == 教材内と同じ文言', eq(sgc.seenSets.map(a => a.join('|')).sort(), [SG.getProcessRows(s1).map(r => r.label + r.value).join('|'), SG.getProcessRows(slog2[1]).map(r => r.label + r.value).join('|')].sort()), sgc.seenSets.map(a => a.length));
  check('共通CSV == 教材内CSV の中身', eq(parseCsv(sgc.commonCsv).filter(r => r.length > 1), sgl));
  check('★共通画面にもカスタム文字・名前は出ない', sgc.leaked === false);

  // ════════════════ C. じこくひょう ════════════════
  section('C. じこくひょう: 実操作 → 保存記録');
  const tp = await ctx.newPage(); watch(tp);
  await tp.goto(url('timetable-app.html'));
  await tp.evaluate(() => localStorage.clear());
  await tp.reload();
  await tp.waitForFunction(() => typeof missionState !== 'undefined');
  await tp.locator('.tab-btn', { hasText: /じこくひょう/ }).first().click().catch(async () => { await tp.evaluate(() => switchTab('timetable', document.querySelectorAll('.tab-btn')[1])); });
  await tp.waitForFunction(() => document.getElementById('sec-timetable').classList.contains('active'));
  await tp.locator('[data-level="1"]').first().click();
  await tp.waitForFunction(() => missionState.active === true && missionState.answer);
  async function chipClick(h, m) {
    const idx = await tp.evaluate(a => { const [hh, mm] = a; return [...document.querySelectorAll('#timetable-body .time-chip')].findIndex(c => (c.getAttribute('onclick') || '').startsWith('selectTime(' + hh + ',' + mm + ',')); }, [h, m]);
    if (idx < 0) throw new Error('chip not found ' + h + ':' + m);
    await tp.locator('#timetable-body .time-chip').nth(idx).click();
  }
  async function ans() { return tp.evaluate(() => ({ h: missionState.answer.h, m: missionState.answer.m, text: missionState.qText })); }
  async function otherChip() { return tp.evaluate(() => { const a = missionState.answer; const c = [...document.querySelectorAll('#timetable-body .time-chip')].map(e => (e.getAttribute('onclick') || '').match(/selectTime\((\d+),(\d+),/)).filter(Boolean).map(x => ({ h: +x[1], m: +x[2] })).filter(x => !(x.h === a.h && x.m === a.m)); return c[c.length - 1]; }); }
  const fmt = (h, m) => h + 'じ' + (m < 10 ? '0' + m : m) + (m === 0 ? 'ぷん' : (m % 5 === 0 && m % 10 !== 0 ? 'ふん' : ([1,3,6,8].includes(m % 10) ? 'ぷん' : 'ふん')));
  const fmtApp = (h, m) => tp.evaluate(a => fmtTime(a[0], a[1]), [h, m]);
  // Q1: 2回まちがえて → せいかい
  const a1 = await ans(); const w1 = await otherChip();
  await chipClick(w1.h, w1.m); await tp.waitForTimeout(100); await chipClick(w1.h, w1.m); await tp.waitForTimeout(100); await chipClick(a1.h, a1.m);
  const exp1 = { question: a1.text, selected: await fmtApp(a1.h, a1.m), correct: await fmtApp(a1.h, a1.m), isCorrect: true, wrongCount: 2, hintStage: 2 };
  // Q2: ひとりで せいかい
  await tp.locator('#mission-next-btn').click();
  await tp.waitForFunction(() => missionState.answered === false && missionState.wrongCount === 0);
  const a2 = await ans(); await chipClick(a2.h, a2.m);
  const exp2 = { question: a2.text, selected: await fmtApp(a2.h, a2.m), correct: await fmtApp(a2.h, a2.m), isCorrect: true, wrongCount: 0, hintStage: 0 };
  // Q3: 3回まちがえて、とかないまま レベル2へ
  await tp.locator('#mission-next-btn').click();
  await tp.waitForFunction(() => missionState.answered === false && missionState.wrongCount === 0);
  const a3 = await ans(); const w3 = await otherChip();
  for (let k = 0; k < 3; k++) { await chipClick(w3.h, w3.m); await tp.waitForTimeout(100); }
  const exp3 = { question: a3.text, selected: await fmtApp(w3.h, w3.m), correct: await fmtApp(a3.h, a3.m), isCorrect: false, wrongCount: 3, hintStage: 3 };
  await tp.locator('[data-level="2"]').first().click();
  await tp.waitForFunction(() => currentTTLevel === 2 && missionState.active === true);
  const a4 = await ans(); await chipClick(a4.h, a4.m);
  const exp4 = { question: a4.text, selected: await fmtApp(a4.h, a4.m), correct: await fmtApp(a4.h, a4.m), isCorrect: true, wrongCount: 0, hintStage: 0 };
  let tlog = await lsGet(tp, 'timetable_log');
  check('レベルが変わると別レコード(2件)', tlog.length === 2, tlog.length);
  const t1 = tlog[0], t2 = tlog[1];
  check('レベル1: mode/level/route/total/correct', t1.payload.mode === 'mission' && t1.payload.level === 1 && t1.payload.route === 'bus' && t1.payload.total === 3 && t1.payload.correct === 2, t1.payload);
  check('レベル1: questions == 実際の操作(間違えてから正解／ひとりで正解／解かずに離れた問題)', eq(t1.payload.questions, [exp1, exp2, exp3]), t1.payload.questions);
  check('レベル2: 1問・せいかい', t2.payload.level === 2 && t2.payload.total === 1 && eq(t2.payload.questions, [exp4]), t2.payload);
  console.log('  sample question:', JSON.stringify(t1.payload.questions[0]));

  // チャレンジクイズ
  await tp.locator('.tab-btn', { hasText: /ぎゃくさん|もんだい|チャレンジ|クイズ|けいさん/ }).first().click().catch(async () => { await tp.evaluate(() => switchTab('concept', document.querySelectorAll('.tab-btn')[2])); });
  await tp.waitForFunction(() => document.getElementById('sec-concept').classList.contains('active'));
  await tp.locator('[data-quiz-level="1"]').click();
  await tp.waitForFunction(() => quizState.q);
  const q1 = await tp.evaluate(() => { const q = quizState.q; const ans = Array.isArray(q.ans) ? q.ans : [q.ans]; const wrong = q.opts.findIndex((_, i) => !ans.includes(i)); return { q: q.q, ans, wrong, opts: q.opts }; });
  await tp.locator('#quiz-opts .quiz-opt').nth(q1.wrong).click();
  await tp.locator('#quiz-next-btn').click();
  await tp.waitForFunction(() => document.querySelectorAll('#quiz-opts .quiz-opt:not([disabled])').length > 0);
  const q2 = await tp.evaluate(() => { const q = quizState.q; const ans = Array.isArray(q.ans) ? q.ans : [q.ans]; return { q: q.q, ans, opts: q.opts }; });
  await tp.locator('#quiz-opts .quiz-opt').nth(q2.ans[0]).click();
  tlog = await lsGet(tp, 'timetable_log');
  const tq = tlog[2];
  check('クイズ: 別レコード・mode=quiz・level=1・2問・1正解', tlog.length === 3 && tq.payload.mode === 'quiz' && tq.payload.level === 1 && tq.payload.total === 2 && tq.payload.correct === 1, tq && tq.payload);
  check('クイズ: 間違えた問題(選んだ答え・正解)とせいかい', eq(tq.payload.questions, [
    { question: q1.q, selected: q1.opts[q1.wrong], correct: q1.ans.map(i => q1.opts[i]).join('／'), isCorrect: false, wrongCount: 1, hintStage: 0 },
    { question: q2.q, selected: q2.opts[q2.ans[0]], correct: q2.ans.map(i => q2.opts[i]).join('／'), isCorrect: true, wrongCount: 0, hintStage: 0 }]), tq.payload.questions);

  // バーチャル: built-in 場面(行き先カード0)
  await tp.evaluate(() => switchTab('virtual', document.querySelectorAll('.tab-btn')[0]));
  await tp.locator('.scenario-card[data-idx="0"]').click();
  await tp.locator('button[onclick="goToStepC()"]').click();
  async function runJourney(firstWrong) {
    const log = [];
    for (let guard = 0; guard < 40; guard++) {
      const panelOn = await tp.evaluate(() => document.getElementById('step-input-panel').style.display === 'block');
      if (panelOn) {
        const ask = await tp.evaluate(() => { const st = SCENARIOS_EX[simState.scenarioIdx].steps[parseInt(document.getElementById('step-input-panel').dataset.stepIdx)]; return { q: st.ask.question, h: st.ask.correctH, m: st.ask.correctM }; });
        const setTime = (h, m) => tp.evaluate(a => { const [hh, mm] = a; ensureTempOption(document.getElementById('step-hour-input'), hh, hh + 'じ'); ensureTempOption(document.getElementById('step-min-input'), mm, String(mm)); document.getElementById('step-hour-input').value = String(hh); document.getElementById('step-min-input').value = String(mm); }, [h, m]);
        if (firstWrong && log.length === 0) { const wh = ask.h + 1 > 23 ? ask.h - 1 : ask.h + 1; await setTime(wh, ask.m); await tp.locator('button[onclick="submitStepTime()"]').click(); log.push({ q: ask.q, wrong: await tp.evaluate(a => fmtTime(a[0], a[1]), [wh, ask.m]), correct: await tp.evaluate(a => fmtTime(a[0], a[1]), [ask.h, ask.m]) }); }
        await setTime(ask.h, ask.m);
        await tp.locator('button[onclick="submitStepTime()"]').click();
        if (!(firstWrong && log.length === 1 && !log[0].done)) log.push({ q: ask.q, ok: true }); else log[0].done = true;
      } else if (await tp.evaluate(() => !document.getElementById('btn-next-step').disabled)) {
        await tp.locator('#btn-next-step').click();
      } else break;
    }
    return log;
  }
  const jlogRun = await runJourney(true);
  tlog = await lsGet(tp, 'timetable_log');
  const tj = tlog[3];
  check('バーチャル: 別レコード・mode=journey・全ての質問が記録される', tlog.length === 4 && tj.payload.mode === 'journey' && tj.payload.questions.length >= 1 && tj.payload.total === tj.payload.questions.length && tj.payload.correct === tj.payload.questions.length, tj && tj.payload);
  const jq0 = tj.payload.questions[0];
  check('バーチャル: 最初の質問は「まちがえてから せいかい」(まちがい1・ヒント1)で、固定の質問文', jq0.isCorrect === true && jq0.wrongCount === 1 && jq0.hintStage === 1 && jq0.question === jlogRun[0].q && /なんじ/.test(jq0.question), jq0);

  // バーチャル: わたしのおでかけ(自由入力)
  await tp.evaluate(() => { goToStepA(); });
  await tp.evaluate(() => selectScenario(4, null));
  await tp.waitForSelector('#cf-dest');
  await tp.evaluate(a => { document.getElementById('cf-dest').value = a[0]; document.getElementById('cf-memo').value = a[1]; }, [SENT_DEST, SENT_MEMO]);
  await tp.locator('button[onclick="applyCustomScenario()"]').click();
  await tp.waitForFunction(() => customScenarioData !== null, null, { timeout: 5000 });
  await tp.locator('button[onclick="goToStepC()"]').click();
  await runJourney(false);
  tlog = await lsGet(tp, 'timetable_log');
  const tcus = tlog[4];
  check('わたしのおでかけ: 別レコード・custom=true・回数だけ(questionsなし)', tlog.length === 5 && tcus.payload.custom === true && tcus.payload.total >= 1 && tcus.payload.correct === tcus.payload.total && !('questions' in tcus.payload), tcus && tcus.payload);
  check('★自由入力(行き先・メモ・問題文)は記録のどこにも出ない', !JSON.stringify(tlog).includes('SENTINEL') && !JSON.stringify(tlog).includes('ひみつ'), JSON.stringify(tcus));

  section('C2. じこくひょう: 教材内きろく / CSV');
  await tp.reload();
  await openRecordViaSettings(tp);
  const ttView = await tp.evaluate(() => [...document.querySelectorAll('#donomanaProcessRecordList > div')].map(d => ({ lines: [...d.children].map(c => c.textContent) })));
  // 読みやすさ直し(すごろくだけ): 他の教材のきろくビューアは行間・帯のスタイルが付かず従来どおり
  check('他の教材(ttView)のビューアは従来どおり(過程の行に追加スタイルなし・帯なし)', await tp.evaluate(() => { const rows = [...document.querySelectorAll('#donomanaProcessRecordList .process-row')]; return rows.length > 0 && rows.every(r => !r.getAttribute('style')) && document.querySelectorAll('#donomanaProcessRecordList .result-row').length === 0; }));
  check('新しい順に5件', ttView.length === 5, ttView.length);
  // 同じ見出し(バーチャルのりもの 2/2)が2件ありうるので、見出し＋過程行の中身が一致するカードを探す
  const viewOf = e => ttView.find(v => v.lines[0].includes(TT.summaryText(e)) && eq(v.lines.slice(v.lines.length > 1 ? 2 : 1), TT.getProcessRows(e).map(rowText)));
  check('各レコードの見出し「もんだいごとの かてい」+ 過程行 == 共有モジュール(レベル1/2/クイズ/バーチャル)', [t1, t2, tq, tj].every(e => { const v = viewOf(e); return v && v.lines[1] === 'もんだいごとの かてい' && eq(v.lines.slice(2), TT.getProcessRows(e).map(rowText)); }), ttView.map(v => v.lines[0]));
  check('文言: 間違えてから正解 / 解かずに離れた問題', ttView.some(v => v.lines.some(t => /を選んで せいかい（まちがい2かい・ヒント2だん）$/.test(t))) && ttView.some(v => v.lines.some(t => /を選んだ（せいかいは [^）]+）（まちがい3かい・ヒント3だん）$/.test(t))), ttView.map(v => v.lines));
  check('カスタム(自由入力)のレコードは見出し行だけ・過程行なし', (() => { const v = viewOf(tcus); return v && v.lines.length === 1; })(), viewOf(tcus));
  const ttLocalCsv = await readDownload(tp, () => tp.locator('#donomanaProcessRecordCsv').click());
  const ttl = parseCsv(ttLocalCsv).filter(r => r.length > 1);
  check('CSV: 7列・末尾が「もんだいごとのかてい」・全行同じ列数', ttl[0].length === 7 && ttl[0][6] === 'もんだいごとのかてい' && ttl.every(r => r.length === 7), ttl[0]);
  check('CSV: 過程列 == 共有モジュール、カスタム行は空', eq(ttl.slice(1).map(r => r[6]), tlog.map(e => TT.processCsvText(e))) && ttl[5][6] === '', ttl.map(r => r[6]));
  check('★CSVにも自由入力は出ない', !ttLocalCsv.includes('SENTINEL'));

  section('C3. じこくひょう: 共通「学習のきろく」');
  const ttc = await commonCheck('じこくひょう', 'timetable_log', TT, /^もんだい\d+/, null, b => b.includes('SENTINEL'));
  check('共通一覧に 5件', ttc.n === 5, ttc.n);
  const wantSets = tlog.map(e => TT.getProcessRows(e).map(r => r.label + r.value).join('|')).sort();
  check('共通詳細の過程行 == 教材内と同じ文言(カスタムは過程行なし)', eq(ttc.seenSets.map(a => a.join('|')).sort(), wantSets), ttc.seenSets.map(a => a.length));
  check('共通CSV == 教材内CSV の中身', eq(parseCsv(ttc.commonCsv).filter(r => r.length > 1), ttl));
  check('★共通画面にも自由入力は出ない', ttc.leaked === false);

  // ════════════════ D. 既存教材の共通表示が壊れていない ════════════════
  section('D. 既存の記録・全体');
  await cp.goto(url('learning-records.html'));
  await cp.evaluate(() => { localStorage.setItem('janken_log', JSON.stringify([{ timestamp: new Date().toISOString(), appId: 'janken-app', activity: 'quiz', inputMethod: null, schemaVersion: 1, payload: { mode: 'win', total: 3, correct: 2, mistakes: [{ question: 'もんだい', selected: 'グー', correct: 'パー' }], questions: [{ question: 'もんだい', selected: 'グー', correct: 'パー', isCorrect: false }] } }])); });
  await cp.reload(); await cp.waitForSelector('.record-card');
  const jc = cardsOf('じゃんけん まなぼう！');
  check('既存教材(じゃんけん)の共通カードは従来どおり表示される', await jc.count() === 1);
  await jc.first().click();
  const jrows = await commonModalRows();
  check('既存教材(じゃんけん)の過程行も従来どおり', jrows.some(t => t.startsWith('もんだい1')) && jrows.every(clean), jrows);
  await cp.keyboard.press('Escape');
  // 一覧は件数を絞って表示するため、記録基盤が読み取れる教材で確認する(新3教材+既存が混在しても読み取りが壊れない)
  // 前の節(じこくひょう)が localStorage を消すため、新3教材ぶんは共通ページ上で記録を1件ずつ用意してから読む
  await cp.evaluate(() => {
    const mk = (id, act, payload) => [{ timestamp: new Date().toISOString(), appId: id, activity: act, inputMethod: null, schemaVersion: 1, payload }];
    localStorage.setItem('sugoroku_log', JSON.stringify(mk('sugoroku-app', 'sugoroku-game', { cells: 20, players: 1, turnCount: 1, finished: false, durationSec: 5, turns: [{ n: 1, who: 1, dice: 3, from: 0, to: 3, event: null }] })));
    localStorage.setItem('cup_game_log', JSON.stringify(mk('cup_game', 'cup-game', { cups: 3, total: 1, correct: 1, trials: [{ target: 1, selected: 1, isCorrect: true, responseTimeMs: 1200 }] })));
    localStorage.setItem('timetable_log', JSON.stringify(mk('timetable-app', 'timetable-quiz', { mode: 'quiz', total: 1, correct: 1, questions: [{ question: 'Q', selected: 'A', correct: 'A', isCorrect: true, wrongCount: 0, hintStage: 0 }] })));
  });
  const readApps = await cp.evaluate(() => { const r = window.donomanaRecordDashboard.collectRecords({ maxPerApp: 100 }); return { ids: [...new Set(r.records.map(x => x.appId))], errors: r.errors.length }; });
  check('新3教材+既存が混在しても基盤の読み取りは壊れない(エラー0・4教材とも読める)', ['timetable-app', 'sugoroku-app', 'cup_game', 'janken-app'].every(n => readApps.ids.includes(n)) && readApps.errors === 0, readApps);
  check('no uncaught page errors in any page', errors.length === 0, errors);
  await browser.close();
  console.log(`\n${pass + fail} checks run, ${pass} passed, ${fail} failed.`);
  console.log(fail === 0 ? 'ALL PASS.' : 'FAILURES PRESENT.');
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('TEST HARNESS ERROR', e); process.exit(2); });
