#!/usr/bin/env node
// Phase LEARNING-RECORD-PROCESS-PHASE-D — Real-browser verification of the process record for
// じゅんばんにみよう・どっちがいい？・みるとひろがる・さわってひろがる・さかなつり・りんごポットン・もぐらたたき.
//
// Drives the ACTUAL app pages and learning-records.html (file://, headless Chromium via Playwright for Node)
// with synthetic data only. りんごポットン and もぐらたたき are played for real (their record gains the new
// event order); the other five already saved one record per step/trial/session, so their (existing-format)
// records are seeded into localStorage and the in-app view, the Common detail and both CSVs are checked.
// Sentinel strings stand in for free input (a custom choice label, an unknown passenger/toy) and must never
// appear in any process row, list or CSV. Automated headless Chromium — NOT an iPad Safari / real-device pass.
//
// Usage: node tools/record-dashboard-poc/process-record-phase-d-realbrowser-test.js
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..');
const url = f => 'file://' + path.join(ROOT, f);
const mod = n => require(path.join(ROOT, 'assets/js', n));
const JB = mod('junban-record-detail.js'), DC = mod('dotchiga-ii-record-detail.js'), MH = mod('miru-hirogaru-record-detail.js');
const SW = mod('sawatte-hirogaru-record-detail.js'), SK = mod('sakana-tsuri-record-detail.js');
const RP = mod('ringo-potton-record-detail.js'), MG = mod('mogura-tataki-record-detail.js');

let pass = 0, fail = 0;
function check(label, ok, detail) {
  if (ok) { pass++; console.log('  [OK  ]', label); }
  else { fail++; console.log('  [FAIL]', label, detail !== undefined ? '— ' + JSON.stringify(detail) : ''); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clean = s => !/undefined|NaN|\[object|null|不正解|まちがい|間違い/.test(s);
const SENT = 'ひみつSENTINEL';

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
// RECORD-ENTRY-UNIFY-3: 設定内一覧型の教材(じゅんばん/みる)は 歯車 → せってい →「📋 この教材の きろく」で記録ビューを開く(入口変更に伴う手順の更新)。
async function openAppRecordViaSettings(page) {
  await page.locator('#donomanaA11yBtn').click(); await page.waitForTimeout(300);
  await page.locator('#donomanaSettingsProxy').click(); await page.waitForTimeout(500);
  await page.locator('#recordViewBtn').scrollIntoViewIfNeeded().catch(() => {});
  await page.locator('#recordViewBtn').click();
  await page.waitForSelector('#recordsView', { state: 'visible' });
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
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'procD-')), 'out.csv');
  await dl.saveAs(p);
  return fs.readFileSync(p, 'utf8');
}
const T0 = Date.parse('2026-12-12T03:00:00.000Z');
const iso = ms => new Date(T0 + ms).toISOString();
const rowText = r => r.label + ' ' + r.value;
const commonText = r => r.label + r.value;   // 共通詳細の行は ラベル+値 を連結して表示する
const procOnly = body => body.filter(x => /かいめ|ながれ|じゅんばん|はんのう |ほか/.test(x));   // 過程行(既存の要約・項目行は除く)

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 1000 }, locale: 'ja-JP', acceptDownloads: true });
  const errors = [];
  const watch = pg => { pg.on('pageerror', e => errors.push(String(e))); };
  const cp = await ctx.newPage(); watch(cp);
  const lsGet = (pg, key) => pg.evaluate(k => JSON.parse(localStorage.getItem(k) || '[]'), key);
  const lsSet = (pg, key, v) => pg.evaluate(([k, x]) => localStorage.setItem(k, JSON.stringify(x)), [key, v]);
  async function commonModalRows() { return cp.evaluate(() => [...document.querySelectorAll('#detail-modal-body > *')].map(n => n.textContent)); }
  const cardsOf = appName => cp.locator('.record-card', { has: cp.locator('.record-app', { hasText: new RegExp('^' + appName + '$') }) });
  // 共通詳細: 全カードを開き、(モーダル本文, 共通CSV)を集める
  async function commonScan(appName) {
    const cards = cardsOf(appName); const n = await cards.count();
    const modals = []; let csv = null;
    for (let i = 0; i < n; i++) {
      await cards.nth(i).click();
      const body = await commonModalRows();
      modals.push(body);
      if (!csv && await cp.locator('.detail-csv-actions button').count() > 0) csv = await readDownload(cp, () => cp.locator('.detail-csv-actions button').first().click());
      await cp.keyboard.press('Escape');
    }
    return { n, modals, csv };
  }

  // ════════════════ A. りんごポットン(実際に遊ぶ) ════════════════
  section('A. りんごポットン: 実操作 → 出来事の順序');
  const rg = await ctx.newPage(); watch(rg);
  await rg.goto(url('ringo-potton-app.html'));
  await rg.evaluate(() => localStorage.clear());
  await rg.reload();
  await rg.click('#startBtn'); await rg.waitForTimeout(1200);
  for (let i = 0; i < 3; i++) { await rg.locator('.apple[data-status="ripe"]').first().click({ timeout: 5000 }); await rg.waitForTimeout(1700); }
  await rg.waitForFunction(() => !document.getElementById('deliverBtn').hidden, null, { timeout: 8000 });
  await rg.click('#deliverBtn');
  await rg.waitForFunction(() => JSON.parse(localStorage.getItem('ringo_potton_log') || '[]').length === 1, null, { timeout: 15000 });
  let rlog = await lsGet(rg, 'ringo_potton_log');
  check('1活動=1レコード・既存の集計(goal/harvested/refusals)は従来どおり', rlog.length === 1 && rlog[0].payload.goal === 3 && rlog[0].payload.harvested === 3 && rlog[0].payload.refusals === 0 && rlog[0].activity === 'ringo-delivery', rlog[0] && rlog[0].payload);
  check('payload.events == 実際にとった順(ta,ta,ta)', eq(rlog[0].payload.events, ['ta', 'ta', 'ta']) && rlog[0].payload.eventsOmitted === undefined, rlog[0].payload.events);
  await rg.waitForTimeout(3000);
  await rg.locator('#againBtn').click({ timeout: 15000 }).catch(() => {});
  // 古い形式(eventsなし)の記録・かえされた/もどした を含む記録も用意(共通画面・CSVで一緒に確認)
  const ringoSeed = rlog.concat([
    { timestamp: iso(1000), appId: 'ringo-potton-app', activity: 'ringo-delivery', inputMethod: null, schemaVersion: 1, payload: { goal: 3, harvested: 3, refusals: 1, durationSec: 30.1, level: 'normal', events: ['ta', 'ta', 'd', 'f', 'ta', 'u', 'ta', 'ta'] } },
    { timestamp: iso(2000), appId: 'ringo-potton-app', activity: 'ringo-delivery', inputMethod: null, schemaVersion: 1, payload: { goal: 2, harvested: 2, refusals: 0, durationSec: 9.0 } }
  ]);
  await lsSet(rg, 'ringo_potton_log', ringoSeed);
  await rg.reload();
  await openRecordViaSettings(rg);
  const rtxt = await rg.locator('#donomanaProcessRecordList').innerText();
  check('教材内「きろく」: 過程の見出しと「ながれ」が出る', rtxt.includes('できごとの じゅんばん') && rtxt.includes('ながれ りんごを とった → りんごを とった → りんごを とった'), rtxt.slice(0, 300));
  check('教材内: かえされた/もどした を含む流れ', rtxt.includes('りんごを とった → りんごを とった → ほかの くだものを とった → かえされた → りんごを とった → じぶんで もどした → りんごを とった → りんごを とった'), rtxt);
  check('教材内: 古い記録(events なし)でも壊れない・間違い語なし', clean(rtxt) && rtxt.includes('りんごを 2こ とって とどけました'), rtxt);
  const rcsvIn = await readDownload(rg, () => rg.click('#donomanaProcessRecordCsv'));
  const rcsvRows = parseCsv(rcsvIn).filter(r => r.length > 1);
  check('教材内CSV: 末尾に過程列・古い記録は空', rcsvRows[0][rcsvRows[0].length - 1] === 'できごとのじゅんばん' && rcsvRows.slice(1).some(r => r[r.length - 1].startsWith('ながれ りんごを とった → りんごを とった → りんごを とった')) && rcsvRows.slice(1).some(r => r[r.length - 1] === ''), rcsvRows);
  await rg.keyboard.press('Escape');

  // ════════════════ B. もぐらたたき(実際に遊ぶ) ════════════════
  section('B. もぐらたたき: 実操作 → 1回ごとの結果の順序');
  const mg = await ctx.newPage(); watch(mg);
  await mg.goto(url('mogura-tataki.html'));
  await mg.evaluate(() => localStorage.clear());
  await mg.reload();
  await mg.locator('[data-mode="count"]').click();
  await mg.locator('.chip[data-count="5"]').click();
  await mg.locator('#btnStart').click();
  await mg.waitForFunction(() => G.phase === 'playing', null, { timeout: 20000 });
  // からうち: もぐらのいない穴を1回たたく
  await mg.waitForFunction(() => { for (let i = 0; i < G.holes; i++) if (!G.moles.has(i)) return true; return false; });
  const emptyIdx = await mg.evaluate(() => { for (let i = 0; i < G.holes; i++) if (!G.moles.has(i)) return i; return -1; });
  await mg.locator('.hole[data-idx="' + emptyIdx + '"]').click();
  // にげられた: ふつうのもぐらが逃げるのを待つ
  await mg.waitForFunction(() => G.misses >= 1, null, { timeout: 40000 });
  // あたり: ふつうのもぐらを5回たたく
  let guard = 0;
  while ((await mg.evaluate(() => G.phase)) === 'playing' && guard++ < 400) {
    const idx = await mg.evaluate(() => { for (const [i, en] of G.moles) if (en.kind === 'normal') return i; return -1; });
    if (idx >= 0) await mg.locator('.hole[data-idx="' + idx + '"]').click({ timeout: 2000, force: true }).catch(() => {});
    await mg.waitForTimeout(120);
  }
  await mg.waitForFunction(() => JSON.parse(localStorage.getItem('mogura_v3') || '[]').length === 1, null, { timeout: 15000 });
  const mlog = await lsGet(mg, 'mogura_v3');
  const m0 = mlog[0];
  const cnt = c => (m0.ev.match(new RegExp(c, 'g')) || []).length;
  check('1ゲーム=1レコード・既存の集計(score/hits/misses/fumbles/rate)は従来どおり', mlog.length === 1 && typeof m0.score === 'number' && m0.hits === 5 && m0.misses >= 1 && m0.fumbles >= 1 && typeof m0.rate === 'number', m0);
  check('ev の文字数が実際の件数と一致(h+b=たたけた、e=にげられた、f=からうち)', typeof m0.ev === 'string' && cnt('[hb]') === m0.hits && cnt('e') === m0.misses && cnt('f') === m0.fumbles, { ev: m0.ev, hits: m0.hits, misses: m0.misses, fumbles: m0.fumbles });
  check('ev は固定コードだけ・からうちが先頭付近にある', /^[hefbp]+$/.test(m0.ev) && m0.ev.indexOf('f') >= 0 && m0.ev.indexOf('f') < m0.ev.indexOf('e'), m0.ev);
  console.log('  sample ev:', m0.ev);
  const mgSeed = mlog.concat([{ date: '12/10 09:00', score: 10, hits: 1, misses: 0, fumbles: 0, rate: 100, combo: 1, diff: 'easy', mode: 'time', time: 30, goal: null, holes: 9, schemaVersion: 1 }]);
  await lsSet(mg, 'mogura_v3', mgSeed);
  await mg.reload();
  await openRecordViaSettings(mg);
  const mtxt = await mg.locator('#donomanaProcessRecordList').innerText();
  const wantMg = MG.getProcessRows(m0).map(rowText), wantMgC = MG.getProcessRows(m0).map(commonText);
  check('教材内「きろく」: 1かいごとの かてい が実際の順序どおり', mtxt.includes('1かいごとの かてい') && wantMg.length > 0 && wantMg.every(t => mtxt.includes(t)), mtxt.slice(0, 300));
  check('教材内: 古い記録(ev なし)でも壊れない・間違い語なし', clean(mtxt) && mtxt.includes('スコア 10てん（かんたん・じかんせい）'), mtxt);
  const mcsvIn = parseCsv(await readDownload(mg, () => mg.click('#donomanaProcessRecordCsv'))).filter(r => r.length > 1);
  check('教材内CSV: 末尾に過程列・古い記録は空', mcsvIn[0][9] === '1かいごとのかてい' && mcsvIn[1][9].startsWith('1かいめ ') && mcsvIn[2][9] === '', mcsvIn);
  await mg.keyboard.press('Escape');

  // ════════════════ C. じゅんばん・どっちがいい？・みるとひろがる・さわって・さかなつり(既存形式の記録を用意) ════════════════
  section('C. 5教材: 既存形式の記録 → 教材内・共通・CSV');
  const jb = (i, len, who, rt, tr, lv, t) => ({ time: iso(t), level: lv, passenger: who, sequenceIndex: i, sequenceLength: len, inputMethod: 'touch', responseTime: rt, dwellDuration: null, trialIndex: tr });
  const jlog = [jb(1, 5, 'うさぎ', 2100, 1, 2, 0), jb(2, 5, 'ねこ', 1800, 1, 2, 5000), jb(3, 5, 'いぬ', 1500, 1, 2, 9000), jb(1, 1, SENT + 'のなかま', 900, 1, 1, 40 * 60000)];
  const dc = (act, pair, ch, label, i, tot, t, dw) => ({ time: iso(t), activity: act, category: 'x', pair, selectedChoice: ch, selectedLabel: label, inputMethod: dw ? 'gaze' : 'touch', trialIndex: i, trialTotal: tot, dwellDuration: dw || null });
  const dlog = [dc('level1', 'apple_banana', 'banana', 'バナナ', 1, 3, 0), dc('level1', 'cat_dog', 'cat', 'ねこ', 2, 3, 4000), dc('level1', 'apple_banana', 'apple', 'りんご', 3, 3, 8000, 1200),
    dc('level3', 'customLeft_customRight', 'customLeft', SENT + '左', 1, 2, 60 * 60000), dc('level3', 'customLeft_customRight', 'customRight', SENT + '右', 2, 2, 60 * 60000 + 3000, 800)];
  const mh = (target, rt, n, t) => ({ time: iso(t), level: 1, target, inputMethod: 'touch', responseTime: rt, dwellDuration: null, activationCount: n });
  const mhlog = [mh('たいこ', 1800, 1, 0), mh('ベル', 2500, 1, 3000), mh('たいこ', 900, 2, 6000), mh(SENT + 'おもちゃ', 700, 1, 9000)];
  const trace = { traceSchemaVersion: 1, pointLimit: 500, trimmed: false, taps: [100, 200, 500, 300, 400, 2500], swipes: [[10, 20, 1200, 15, 25, 1400, 20, 30, 1600]] };
  const swlog = [
    { timestamp: iso(0), appId: 'sawatte-hirogaru-app', activity: 'light_sound', inputMethod: null, schemaVersion: 1, payload: { mode: 'light_sound', durationMs: 5000, totalInteractions: 3, tapCount: 2, swipeCount: 1, inputMethods: ['touch'], soundEnabled: true, intensity: 'standard', effectWidth: 'normal', effectSound: 'soft', trace } },
    { timestamp: iso(60000), appId: 'sawatte-hirogaru-app', activity: 'light_sound', inputMethod: null, schemaVersion: 1, payload: { mode: 'light_sound', durationMs: 3000, totalInteractions: 4, tapCount: 4, swipeCount: 0, inputMethods: ['touch'], soundEnabled: true } }
  ];
  const sk = (sid, n, color, size, ms, t) => ({ timestamp: iso(t), appId: 'sakana-tsuri', activity: 'fishing_trial', inputMethod: 'touch', schemaVersion: 1, payload: { sessionId: sid, trialNumber: n, mode: 'free', reelMethod: 'arc', reelGainPreset: 'medium', reelSpeedPreset: 'standard', timingSpeed: 'normal', caughtColor: color, caughtSize: size, durationMs: ms } });
  const sklog = [sk('S1', 1, 'orange', 'small', 8000, 0), sk('S1', 2, 'spotted', 'large', 12000, 20000), sk('S2', 1, 'red-white', 'medium', 5000, 90000),
    { timestamp: iso(500000), appId: 'sakana-tsuri', activity: 'fishing_trial', inputMethod: 'touch', schemaVersion: 1, payload: { caughtColor: 'orange', caughtSize: 'small', durationMs: 4000 } }];
  await cp.goto(url('learning-records.html'));
  await lsSet(cp, 'junban_miyou_log', jlog); await lsSet(cp, 'dotchiga_ii_log', dlog); await lsSet(cp, 'miru_hirogaru_log', mhlog);
  await lsSet(cp, 'sawatte_hirogaru_log', swlog); await lsSet(cp, 'sakana-tsuri_records', sklog);

  // --- じゅんばん(教材内に既存の「きろく」とCSV) ---
  const jp = await ctx.newPage(); watch(jp);
  await jp.goto(url('junban-miyou-app.html'));
  await openAppRecordViaSettings(jp);
  const jitems = await jp.evaluate(() => [...document.querySelectorAll('#recordsList .record-item')].map(n => n.innerText));
  const jwant = JB.getSessionRows(jlog.slice(0, 3)).map(rowText), jwantC = JB.getSessionRows(jlog.slice(0, 3)).map(commonText);
  check('じゅんばん教材内: 活動ごとに「じゅんばんの かてい」と順序の行が出る', jitems.length === 2 && jitems.some(t => t.includes('じゅんばんの かてい') && jwant.every(w => t.includes(w))), jitems);
  check('じゅんばん教材内: 既存の要約行(活動時間・回数)は従来どおり・間違い語なし', jitems.every(t => t.includes('活動時間：約') && clean(t)), jitems);
  const jcsv = parseCsv(await readDownload(jp, () => jp.evaluate(() => downloadRecordsCsv()))).filter(r => r.length > 1);
  check('じゅんばん教材内CSV: 既存10列+過程列、過程は活動の最後の行だけ', jcsv[0].length === 11 && jcsv[0][10] === 'じゅんばんのかてい' && jcsv[1][10] === '' && jcsv[3][10] === jwant.join(' / ') && !jcsv.map(r => r[10]).join('').includes(SENT), jcsv.map(r => r[10]));
  const jcm = await commonScanFrom('じゅんばんにみよう');
  check('じゅんばん共通詳細: 活動の最後の記録に同じ過程行・他の記録には出ない', jcm.n === 4 && jcm.modals.filter(b => jwantC.every(w => b.some(x => x.includes(w)))).length === 1 && jcm.modals.every(b => b.every(clean)), jcm.modals.map(b => b.length));
  check('じゅんばん共通CSV == 教材内CSV の中身(過程列まで同じ)', jcm.csv && eq(parseCsv(jcm.csv).filter(r => r.length > 1), jcsv), jcm.csv && parseCsv(jcm.csv).slice(0, 2));
  check('★じゅんばん: 固定外のなかま(自由入力相当)は教材内・共通・CSVのどこにも出ない', !procOnly(jcm.modals.flat()).join('').includes(SENT) && !jitems.join('').includes(SENT) && !jcsv.map(r => r[10]).join('').includes(SENT) && !parseCsv(jcm.csv || '').map(r => r[10]).join('').includes(SENT));

  // --- どっちがいい？(教材内きろくなし → 新設) ---
  const dp = await ctx.newPage(); watch(dp);
  await dp.goto(url('dotchiga-ii-app.html'));
  await openRecordViaSettings(dp);
  const dtxt = await dp.locator('#donomanaProcessRecordList').innerText();
  const dwant = DC.getProcessRows(dlog[2], dlog).map(rowText), dcust = DC.getProcessRows(dlog[4], dlog).map(rowText);
  const dwantC = DC.getProcessRows(dlog[2], dlog).map(commonText), dcustC = DC.getProcessRows(dlog[4], dlog).map(commonText);
  check('どっちがいい？ 教材内: 固定ペアの選択を言葉で見られる(見出しつき)', dtxt.includes('えらんだ かてい') && dwant.every(w => dtxt.includes(w)) && dtxt.includes('1かいめ りんご と バナナ：バナナ を選んだ'), dtxt.slice(0, 400));
  check('どっちがいい？ 教材内: カスタムは回数・時間だけ', dcust.length === 2 && dcust.every(w => dtxt.includes(w)) && dtxt.includes('2かいめ カスタムの せんたくを した（みつめた 0.8びょう）'), dcust);
  check('★どっちがいい？ 教材内: カスタムの自由入力ラベルが出ない', !dtxt.includes(SENT) && !dtxt.includes('custom'), dtxt);
  const dcsvIn = await readDownload(dp, () => dp.click('#donomanaProcessRecordCsv'));
  const dcsvRows = parseCsv(dcsvIn).filter(r => r.length > 1);
  check('どっちがいい？ 教材内CSV: 過程列が末尾・カスタム行は「カスタム」とだけ', dcsvRows[0][dcsvRows[0].length - 1] === 'えらんだかてい' && dcsvRows.length === 6 && dcsvRows[4][5] === 'カスタム' && !dcsvIn.includes(SENT), dcsvRows[4]);
  await dp.keyboard.press('Escape');
  const dcm = await commonScanFrom('どっちがいい？');
  check('どっちがいい？ 共通詳細: 活動の最後の記録に同じ過程行', dcm.n === 5 && dcm.modals.filter(b => dwantC.every(w => b.some(x => x.includes(w)))).length === 1 && dcm.modals.filter(b => dcustC.every(w => b.some(x => x.includes(w)))).length === 1, dcm.n);
  check('どっちがいい？ 共通CSV == 教材内CSV', dcm.csv && eq(parseCsv(dcm.csv).filter(r => r.length > 1), dcsvRows));
  check('★どっちがいい？ 共通画面・共通CSVにカスタムの自由入力が出ない', !procOnly(dcm.modals.flat()).join('').includes(SENT) && !(dcm.csv || '').includes(SENT));
  // ── Phase D 直し: 要約文・一覧・CSV のどこにもカスタムの自由入力(SENT)を出さない ──
  const dcards = cardsOf('どっちがいい？'); const dcn = await dcards.count();
  const dcardTexts = []; for (let k = 0; k < dcn; k++) dcardTexts.push(await dcards.nth(k).innerText());
  const dcardJoined = dcardTexts.join('\n');
  check('★どっちがいい？ 共通の要約文: 固定は従来どおり・カスタムは「カスタムの せんたくを しました」・自由入力は出ない', dcn === 5 && dcardJoined.includes('「バナナ」を選びました') && dcardJoined.includes('「りんご」を選びました') && (dcardJoined.match(/カスタムの せんたくを しました/g) || []).length === 2 && !dcardJoined.includes(SENT), dcardJoined);
  check('★どっちがいい？ 共通の詳細画面(全体)にも自由入力が出ない', !dcm.modals.flat().join('').includes(SENT));
  const dtimeline = await readDownload(cp, () => cp.click('#csv-export-btn'));
  const dtl = parseCsv(dtimeline).filter(r => r.length > 1);
  check('★どっちがいい？ 共通CSV(7列)の要約にも自由入力が出ない・列構成は7列のまま', dtl[0].length === 7 && dtl.filter(r => r[2] === 'どっちがいい？').length >= 1 && !dtl.filter(r => r[2] === 'どっちがいい？').join('\n').includes(SENT) && dtl.filter(r => r[2] === 'どっちがいい？' && r[5] === 'カスタムの せんたくを しました').length === 2, dtl.map(r=>r.join('|')));
  // RECORD-ENTRY-UNIFY-2A: 設定内の自前の一覧と英語見出しCSVは廃止(行き先は共有ビューアに一本化)。廃止されたこと・CSVが共有ビューアの形であることを確認する。
  await dp.reload();
  await dp.evaluate(() => document.getElementById('settingsBtn').click());
  await dp.waitForTimeout(400);
  check('どっちがいい？ 設定内の自前の一覧・CSVボタンは廃止され、入口は「この教材の きろく」', !(await dp.$('#recordList')) && !(await dp.$('#recordCsvBtn')) && (await dp.locator('#recordViewBtn').innerText()).includes('この教材の きろく'));
  const dcsvNew = await (async () => { await dp.locator('#recordViewBtn').click(); return readDownload(dp, () => dp.click('#donomanaProcessRecordCsv')); })();
  const dnew = parseCsv(dcsvNew).filter(r => r.length > 1);
  check('★どっちがいい？ 教材別CSVは共有ビューアの形(日本語見出し)・カスタムの自由入力が出ない', dnew[0][0] === '日付' && dnew[0][dnew[0].length - 1] === 'えらんだかてい' && !dcsvNew.includes(SENT) && dnew.slice(1).filter(r => r[5] === 'カスタム').length === 2);
  await dp.keyboard.press('Escape');

  // --- みるとひろがる ---
  const hp = await ctx.newPage(); watch(hp);
  await hp.goto(url('miru-hirogaru-app.html'));
  await openAppRecordViaSettings(hp);
  const hitems = await hp.evaluate(() => [...document.querySelectorAll('#recordsList .record-item')].map(n => n.innerText));
  const hwant = MH.getSessionRows(mhlog).map(rowText), hwantC = MH.getSessionRows(mhlog).map(commonText);
  check('みるとひろがる 教材内: 対象ごとの反応(回数・さいしょの反応)が出る', hitems.length === 1 && hitems[0].includes('はんのうの かてい') && hwant.every(w => hitems[0].includes(w)) && hitems[0].includes('たいこ に 2かい はんのうした（さいしょは 1.8びょう）'), hitems);
  check('★みるとひろがる: 固定外の対象は「ほかの おもちゃ」・自由入力相当は出ない', hitems[0].includes('ほかの おもちゃ に 1かい') && !hitems[0].includes(SENT));
  const hcsv = parseCsv(await readDownload(hp, () => hp.evaluate(() => downloadRecordsCsv()))).filter(r => r.length > 1);
  check('みるとひろがる 教材内CSV: 既存8列+過程列(最後の行だけ)', hcsv[0].length === 9 && hcsv[0][8] === 'はんのうのかてい' && hcsv[3][8] === '' && hcsv[4][8] === hwant.join(' / ') && !hcsv.map(r => r[8]).join('').includes(SENT), hcsv.map(r => r[8]));
  const hcm = await commonScanFrom('みるとひろがる');
  check('みるとひろがる 共通詳細: 最後の記録にだけ同じ過程行', hcm.n === 4 && hcm.modals.filter(b => hwantC.every(w => b.some(x => x.includes(w)))).length === 1 && !procOnly(hcm.modals.flat()).join('').includes(SENT), hcm.n);
  check('みるとひろがる 共通CSV == 教材内CSV', hcm.csv && eq(parseCsv(hcm.csv).filter(r => r.length > 1), hcsv));

  // --- さわってひろがる(教材内ビューアと既存CSV) ---
  const wp = await ctx.newPage(); watch(wp);
  await wp.goto(url('sawatte-hirogaru-app.html'));
  await wp.evaluate(() => document.getElementById('openRecordViewerBtn').click());
  const witems = await wp.evaluate(() => [...document.querySelectorAll('#recordViewerList li')].map(n => n.innerText));
  const wwant = SW.getProcessRows(swlog[0]).map(rowText), wwantC = SW.getProcessRows(swlog[0]).map(commonText);
  check('さわってひろがる 教材内: 「そうさの ながれ」(回数と時刻順)が出る・座標は出ない', witems.length === 2 && witems.some(t => t.includes('そうさの ながれ') && wwant.every(w => t.includes(w))) && wwant[1] === 'じゅんばん タップ(0.5びょう) → スワイプ(1.2びょう) → タップ(2.5びょう)', witems);
  check('さわってひろがる 教材内: trace なし(既定OFF)の記録は「ながれ」だけで壊れない', witems.some(t => t.includes('ながれ タップ 4かい・スワイプ 0かい') && !t.includes('じゅんばん タップ')) && witems.every(clean), witems);
  check('さわってひろがる: 既存の表示(タップ/スワイプ回数・軌跡記録)は従来どおり', witems.every(t => /タップ\d+回／?/.test(t) || t.includes('タップ')) && witems.some(t => t.includes('軌跡記録: あり')));
  const wcsv = parseCsv(await readDownload(wp, () => wp.evaluate(() => document.getElementById('downloadSummaryCsvBtn').click()))).filter(r => r.length > 1);
  check('さわってひろがる 教材内CSV: 既存14列+過程列', wcsv[0].length === 15 && wcsv[0][14] === 'そうさのながれ' && wcsv.some(r => r[14].startsWith('ながれ タップ 2かい・スワイプ 1かい / じゅんばん')), wcsv.map(r => r[14]));
  const wcm = await commonScanFrom('さわってひろがる');
  check('さわってひろがる 共通詳細: 同じ過程行(既存の行の後ろ)', wcm.n === 2 && wcm.modals.some(b => wwantC.every(w => b.some(x => x.includes(w)))) && wcm.modals.every(b => b.every(clean)), wcm.n);
  check('さわってひろがる 共通CSV == 教材内CSV(過程列まで同じ)', wcm.csv && eq(parseCsv(wcm.csv).filter(r => r.length > 1), wcsv));

  // --- さかなつり(教材内なし → 新設) ---
  const kp = await ctx.newPage(); watch(kp);
  await kp.goto(url('sakana-tsuri.html'));
  await openRecordViaSettings(kp);
  const ktxt = await kp.locator('#donomanaProcessRecordList').innerText();
  const kwant = SK.getProcessRows(sklog[1], sklog).map(rowText), kwantC = SK.getProcessRows(sklog[1], sklog).map(commonText);
  check('さかなつり 教材内: 活動ごとの試行(結果と時間)が出る', ktxt.includes('つりの かてい') && kwant.length === 2 && kwant.every(w => ktxt.includes(w)) && ktxt.includes('1かいめ ちいさい オレンジの魚を つった（8びょう）'), ktxt.slice(0, 400));
  check('さかなつり 教材内: sessionId の無い古い記録も壊れない', clean(ktxt) && ktxt.split('つりの かてい').length - 1 === 2, ktxt);
  const kcsvIn = await readDownload(kp, () => kp.click('#donomanaProcessRecordCsv'));
  const kcsv = parseCsv(kcsvIn).filter(r => r.length > 1);
  check('さかなつり 教材内CSV: 既存9列+過程列(最後の試行の行)', kcsv[0].length === 10 && kcsv[0][9] === 'つりのかてい' && kcsv[1][9] === '' && kcsv[2][9] === kwant.join(' / ') && kcsv[4][9] === '', kcsv.map(r => r[9]));
  await kp.keyboard.press('Escape');
  const kcm = await commonScanFrom('さかなつり');
  check('さかなつり 共通詳細: 最後の試行の記録に同じ過程行・既存の行も残る', kcm.n === 4 && kcm.modals.filter(b => kwantC.every(w => b.some(x => x.includes(w)))).length === 1 && kcm.modals.some(b => b.some(x => x.includes('釣れた魚'))), kcm.n);
  check('さかなつり 共通CSV == 教材内CSV', kcm.csv && eq(parseCsv(kcm.csv).filter(r => r.length > 1), kcsv));

  // もぐらたたきの date は年のない文字列のため、共通画面の既定の期間(7日)には入らない(既存の仕様)。期間を「すべて」にして確認する
  async function commonScanFrom(appName) { await cp.goto(url('learning-records.html')); await cp.selectOption('#filter-period', 'all'); await cp.waitForSelector('.record-card'); return commonScan(appName); }

  // ════════════════ D. りんごポットン・もぐらたたき 共通画面 ════════════════
  section('D. 実際に遊んだ2教材: 共通画面・共通CSV');
  // 共通の一覧は表示する件数を絞るため、他教材の記録をいったん外してから(この2教材だけで)確認する
  await cp.goto(url('learning-records.html'));
  await cp.evaluate(() => ['junban_miyou_log', 'dotchiga_ii_log', 'miru_hirogaru_log', 'sawatte_hirogaru_log', 'sakana-tsuri_records', 'mogura_v3'].forEach(k => localStorage.removeItem(k)));
  await lsSet(cp, 'ringo_potton_log', ringoSeed);   // もぐらたたきの節が localStorage を消すため、りんごポットンの記録(実際に遊んだもの+用意した2件)を戻す
  await cp.goto(url('learning-records.html')); await cp.waitForTimeout(1500);
  const rcm = await commonScanFrom('りんごポットン');
  const rwantC = RP.getProcessRows(ringoSeed[1]).map(commonText);
  check('りんごポットン 共通詳細: 流れの行が教材内と同じ文言', rcm.n === 3 && rcm.modals.some(b => rwantC.every(w => b.some(x => x.includes(w)))) && rcm.modals.every(b => b.every(clean)), rcm.n);
  check('りんごポットン 共通CSV == 教材内CSV', rcm.csv && eq(parseCsv(rcm.csv).filter(r => r.length > 1), rcsvRows));
  await cp.evaluate(([k, v]) => { localStorage.removeItem('ringo_potton_log'); localStorage.setItem(k, JSON.stringify(v)); }, ['mogura_v3', mgSeed]);
  const gcm = await commonScanFrom('もぐらたたき');
  check('もぐらたたき 共通詳細: 1かいごとの結果が教材内と同じ文言', gcm.n === 2 && gcm.modals.some(b => wantMgC.every(w => b.some(x => x.includes(w)))) && gcm.modals.every(b => b.every(clean)), gcm.n);
  check('もぐらたたき 共通CSV == 教材内CSV', gcm.csv && eq(parseCsv(gcm.csv).filter(r => r.length > 1), mcsvIn));
  await lsSet(cp, 'ringo_potton_log', ringoSeed); await cp.goto(url('learning-records.html')); await cp.selectOption('#filter-period', 'all'); await cp.waitForSelector('.record-card');
  check('既存の共通カード: 要約文は従来どおり(もぐらたたき/りんごポットン)', (await cardsOf('もぐらたたき').first().innerText()).includes('スコア') && (await cardsOf('りんごポットン').first().innerText()).includes('りんごを'));

  // ════════════════ E. 「📋 きろく」ボタンが子どもの主操作と重ならない ════════════════
  section('E. 左下の「📋 きろく」ボタンが遊び画面に出ない(入口は設定の中。主操作との重なりは起きない)');
  for (const [f, name] of [['dotchiga-ii-app.html', 'どっちがいい？'], ['sakana-tsuri.html', 'さかなつり'], ['ringo-potton-app.html', 'りんごポットン'], ['mogura-tataki.html', 'もぐらたたき']]) {
    for (const vp of [{ width: 1100, height: 1000 }, { width: 390, height: 780 }, { width: 820, height: 1180 }]) {
      const pg = await ctx.newPage(); watch(pg); await pg.setViewportSize(vp);
      await pg.goto(url(f)); await pg.waitForTimeout(600);
      const r = await pg.evaluate(() => {
        const b = document.getElementById('donomanaProcessRecordBtn'); if (!b) return { missing: true };
        const R = b.getBoundingClientRect();
        const hits = [...document.querySelectorAll('button, a[href], input, select, [role="button"]')].filter(el => el !== b && !el.closest('[data-supporter-only]') && el.id !== 'donomanaRecordNavBtn' && !el.closest('#donomanaProcessRecordModal')).filter(el => {
          const s = getComputedStyle(el); if (s.visibility === 'hidden' || s.display === 'none' || el.offsetParent === null && s.position !== 'fixed') return false;
          const q = el.getBoundingClientRect(); if (q.width < 2 || q.height < 2) return false;
          return !(q.right <= R.left || q.left >= R.right || q.bottom <= R.top || q.top >= R.bottom);
        }).map(el => (el.id || el.className || el.tagName) + '');
        return { w: R.width, h: R.height, hits };
      });
      check(name + ' ' + vp.width + 'x' + vp.height + ': 左下の「📋 きろく」ボタンが出ない', r.missing === true, r);
      await pg.close();
    }
  }

  // ════════════════ F. 既存教材の共通表示が壊れていない ════════════════
  section('F. 既存の記録・全体');
  await cp.goto(url('learning-records.html'));
  await lsSet(cp, 'junban_miyou_log', jlog); await lsSet(cp, 'dotchiga_ii_log', dlog); await lsSet(cp, 'miru_hirogaru_log', mhlog);
  await lsSet(cp, 'sawatte_hirogaru_log', swlog); await lsSet(cp, 'sakana-tsuri_records', sklog); await lsSet(cp, 'ringo_potton_log', ringoSeed);
  await lsSet(cp, 'janken_log', [{ timestamp: new Date().toISOString(), appId: 'janken-app', activity: 'quiz', inputMethod: null, schemaVersion: 1, payload: { mode: 'win', total: 3, correct: 2, mistakes: [{ question: 'もんだい', selected: 'グー', correct: 'パー' }], questions: [{ question: 'もんだい', selected: 'グー', correct: 'パー', isCorrect: false }] } }]);
  await cp.reload(); await cp.waitForSelector('.record-card');
  const jc = cardsOf('じゃんけん まなぼう！');
  check('既存教材(じゃんけん)の共通カードは従来どおり', await jc.count() === 1);
  await jc.first().click();
  const jrows = await commonModalRows();
  check('既存教材(じゃんけん)の過程行も従来どおり', jrows.some(t => t.startsWith('もんだい1')) && jrows.filter(t => t.startsWith('もんだい1')).every(clean), jrows);
  await cp.keyboard.press('Escape');
  const readApps = await cp.evaluate(() => { const r = window.donomanaRecordDashboard.collectRecords({ maxPerApp: 100 }); return { ids: [...new Set(r.records.map(x => x.appId))], errors: r.errors.length }; });
  check('7教材+既存が混在しても基盤の読み取りは壊れない(エラー0)', ['junban-miyou-app', 'dotchiga-ii-app', 'miru-hirogaru-app', 'sawatte-hirogaru-app', 'sakana-tsuri', 'ringo-potton-app', 'mogura-tataki', 'janken-app'].every(n => readApps.ids.includes(n)) && readApps.errors === 0, readApps);
  check('no uncaught page errors in any page', errors.length === 0, errors);
  await browser.close();
  console.log(`\n${pass + fail} checks run, ${pass} passed, ${fail} failed.`);
  console.log(fail === 0 ? 'ALL PASS.' : 'FAILURES PRESENT.');
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('HARNESS ERROR', e); process.exit(2); });
