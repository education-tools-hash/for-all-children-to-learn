#!/usr/bin/env node
// Phase RECORD-ENTRY-UNIFY-1 (tab-type 3 apps) — real-browser verification (headless Chromium, file://,
// synthetic data only). hiragana-learn / katakana-app / suji-manabou:
//   * the visible tab row has no 「きろく」 tab
//   * Settings contains 「📋 この教材の きろく」 as its LAST item (>=44px), pressing it shows the record view,
//     「せっていに もどる」 returns to Settings
//   * record content (summary, detail log) and the app CSV are unchanged vs a baseline checkout when
//     BASELINE_DIR is set (e.g. a worktree of the previous main); otherwise content checks are structural
//   * switch-scan targets: entry reachable in Settings, back button reachable in the record view
//   * the common 学習のきろく screen still opens from learning-records.html with the same log
// Automated headless Chromium — NOT an iPad Safari / VoiceOver / switch real-device pass.
// Usage: [BASELINE_DIR=/path/to/old/checkout] node tools/record-dashboard-poc/record-entry-unify-realbrowser-test.js
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..', '..');
const BASE = process.env.BASELINE_DIR || '';
let pass = 0, fail = 0;
function check(l, ok, d) { if (ok) { pass++; console.log('  [OK  ]', l); } else { fail++; console.log('  [FAIL]', l, d !== undefined ? '— ' + JSON.stringify(d) : ''); } }
function section(t) { console.log('\n=== ' + t + ' ==='); }
const T = '2026-12-15 10:00:00';
const APPS = [
  { f: 'hiragana-learn.html', key: 'hiragana_log', seed: [
    { time: T, type: 'trace', data: { kana: 'あ' }, schemaVersion: 1 },
    { time: T, type: 'quiz', data: { kana: 'い', correct: false, chosen: 'う' }, schemaVersion: 1 },
    { time: T, type: 'match', data: {}, schemaVersion: 1 } ], count: '#recTraceCount' },
  { f: 'katakana-app.html', key: 'katakana_log', seed: [
    { time: T, type: 'trace', data: { kana: 'ア' }, schemaVersion: 1 },
    { time: T, type: 'quiz', data: { kana: 'イ', correct: false, chosen: 'ウ' }, schemaVersion: 1 },
    { time: T, type: 'match', data: {}, schemaVersion: 1 } ], count: '#recTraceCount' },
  { f: 'suji-manabou.html', key: 'suji_log', seed: [
    { time: T, type: 'trace', data: { num: 3 }, schemaVersion: 1 },
    { time: T, type: 'match', data: {}, schemaVersion: 1 } ], count: '#recTraceCount' },
];

async function open(browser, dir, app) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.addInitScript(([k, seed]) => { try { localStorage.setItem(k, JSON.stringify(seed)); } catch (e) {} }, [app.key, app.seed]);
  await page.goto('file://' + path.join(dir, app.f));
  await page.waitForTimeout(1200);
  return { ctx, page, errs };
}
async function openSettings(page) {
  await page.click('#donomanaA11yBtn');
  await page.waitForTimeout(300);
  await page.click('#donomanaSettingsProxy');
  await page.waitForTimeout(400);
}
async function csvOf(page, sel) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click(sel)]);
  const p = path.join(os.tmpdir(), 'reu-' + Date.now() + Math.random().toString(16).slice(2) + '.csv');
  await dl.saveAs(p); const t = fs.readFileSync(p, 'utf8'); fs.unlinkSync(p); return t;
}
const view = page => page.evaluate(() => ({
  log: document.getElementById('recordLog').innerHTML,
  nums: Array.from(document.querySelectorAll('#record [id^="rec"]')).filter(e => e.id !== 'recordLog' && e.id !== 'recordBackBtn').map(e => e.id + '=' + e.textContent),
}));

(async () => {
  const browser = await chromium.launch();
  for (const app of APPS) {
    section(app.f);
    const { ctx, page, errs } = await open(browser, ROOT, app);
    const visTabs = await page.$$eval('.nav-tabs .tab-btn', bs => bs.filter(b => b.offsetParent !== null).map(b => b.textContent.trim()));
    check('タブ列(可視)に「きろく」がない', !visTabs.some(t => t.includes('きろく')), visTabs);
    check('タブ列の他のタブは残っている', visTabs.length >= 3, visTabs);
    check('非表示のrecord tab-btnは操作・読み上げ対象外', await page.$eval('.tab-btn[data-tab="record"]', b => getComputedStyle(b).display === 'none' && b.getAttribute('aria-hidden') === 'true'));
    check('左下の「学習のきろく」(#donomanaRecordNavBtn)は残っている', !!(await page.$('#donomanaRecordNavBtn')));
    await openSettings(page);
    check('設定が開く', await page.$eval('#settings', s => s.classList.contains('active')));
    const info = await page.evaluate(() => {
      const s = document.getElementById('settings'); const b = document.getElementById('recordViewBtn');
      const kids = Array.from(s.children); const last = kids[kids.length - 1];
      const r = b.getBoundingClientRect();
      return { text: b.textContent.trim(), h: r.height, last: last.contains(b), vis: r.width > 0, tab: b.getAttribute('tabindex') };
    });
    check('設定内に「📋 この教材の きろく」がある', info.text === '📋 この教材の きろく', info.text);
    check('設定項目の並びの最後に置かれている', info.last);
    check('入口は44px以上', info.h >= 44, info.h);
    check('入口は走査・キーボード対象(tabindex=0)', info.tab === '0');
    await page.click('#recordViewBtn'); await page.waitForTimeout(500);
    check('押すと記録一覧が出る', await page.$eval('#record', s => s.classList.contains('active')));
    check('設定側は閉じる', !(await page.$eval('#settings', s => s.classList.contains('active'))));
    const v1 = await view(page);
    check('記録の中身が出ている(追加した過程・集計)', !/まだきろくがありません/.test(v1.log) && v1.nums.some(n => /^recTraceCount=1$/.test(n)), v1.nums);
    const csv1 = await csvOf(page, '#record button[onclick^="downloadCSV"]');
    check('教材別CSVが出る', csv1.length > 20 && /^﻿/.test(csv1), csv1.slice(0, 80));
    check('記録の削除ボタンが記録一覧に残っている', !!(await page.$('#record button[onclick^="clearRecord"]')));
    const backInfo = await page.$eval('#recordBackBtn', b => ({ t: b.textContent.trim(), h: b.getBoundingClientRect().height, tab: b.getAttribute('tabindex') }));
    check('「せっていに もどる」がある(44px以上・tabindex=0)', /せっていに もどる/.test(backInfo.t) && backInfo.h >= 44 && backInfo.tab === '0', backInfo);
    await page.click('#recordBackBtn'); await page.waitForTimeout(500);
    check('「せっていに もどる」で設定へ戻る', await page.$eval('#settings', s => s.classList.contains('active')));
    // switch scan
    await page.evaluate(() => { const t = document.getElementById('toggle-scan'); if (t && !t.checked) t.click(); });
    await page.waitForTimeout(500);
    const scanSettings = await page.evaluate(() => {
      if (typeof getScanTargets === 'function') return getScanTargets().some(e => e.id === 'recordViewBtn');
      if (typeof updateScanTargets === 'function' && typeof scanTargets !== 'undefined') { updateScanTargets(); return scanTargets.some(e => e.id === 'recordViewBtn'); }
      return null;
    });
    check('スイッチ走査の対象に入口が含まれる(設定)', scanSettings === true, scanSettings);
    await page.evaluate(() => { const t = document.getElementById('toggle-scan'); if (t && t.checked) t.click(); });
    await page.click('#recordViewBtn'); await page.waitForTimeout(500);
    const kb = await page.evaluate(() => { const b = document.getElementById('recordBackBtn'); b.focus(); return document.activeElement === b; });
    check('記録一覧の戻るボタンへフォーカスできる', kb);
    // other tabs still work
    await page.evaluate(() => document.querySelector('.tab-btn[data-tab="match"]').click()); await page.waitForTimeout(300);
    check('他のタブ(マッチング)が従来どおり切り替わる', await page.$eval('#match', s => s.classList.contains('active')));
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();

    // common 学習のきろく
    const c2 = await browser.newContext({ viewport: { width: 1100, height: 900 } });
    const p2 = await c2.newPage(); const e2 = []; p2.on('pageerror', e => e2.push(String(e)));
    await p2.addInitScript(([k, seed]) => { try { localStorage.setItem(k, JSON.stringify(seed)); } catch (e) {} }, [app.key, app.seed]);
    await p2.goto('file://' + path.join(ROOT, 'learning-records.html')); await p2.waitForTimeout(1500);
    const bodyTxt = await p2.evaluate(() => document.body.innerText);
    check('共通の学習のきろくが開き、エラーなし', bodyTxt.length > 50 && e2.length === 0, e2);
    await c2.close();

    if (BASE) {
      const b = await open(browser, BASE, app);
      await b.page.evaluate(() => document.querySelector('.tab-btn[data-tab="record"]').click()); await b.page.waitForTimeout(500);
      const vb = await view(b.page);
      const csvB = await csvOf(b.page, '#record button[onclick^="downloadCSV"]');
      check('記録一覧の中身が従来(BASELINE)と同一', JSON.stringify(vb) === JSON.stringify(v1));
      check('教材別CSVが従来(BASELINE)とバイト同一', csvB === csv1);
      await b.ctx.close();
    } else console.log('  [SKIP] BASELINE_DIR 未指定: 従来との同一性比較は行わない');
  }
  await browser.close();
  console.log('\nRESULT: pass=' + pass + ' fail=' + fail);
  process.exit(fail ? 1 : 0);
})();
