#!/usr/bin/env node
// Phase RECORD-ENTRY-UNIFY-3 — real-browser verification (headless Chromium, file://, synthetic data only).
// 設定の中に記録一覧が並んでいた5教材 + さわってひろがる:
//   くらべよう / かたちをあわせよう / みるとひろがる / みーつけた / じゅんばんにみよう / さわってひろがる
//   * 設定を開くと「設定ビュー」だけが見え、記録一覧は見えない。入口「📋 この教材の きろく」が設定ビューの最後・44px以上
//   * 入口 → 記録ビュー(記録・過程の行は従来どおり)。「せっていに もどる」→ 設定ビュー + フォーカスが入口へ
//   * 設定を閉じて開き直すと設定ビューから。閉じる/Escape は記録ビュー表示中でも設定全体を閉じる
//   * 記録の一覧文・CSV は従来(BASELINE_DIR 指定時のみ比較)と同じ。削除は確認(キャンセル/確定)の流れ
//   * スイッチ走査の候補: 設定ビューに記録ビューの操作が入らず、記録ビューに設定の操作が入らない
//   * さわってひろがる: 入口・説明・つかいかた・記録画面の見出しが新しい文言。利用者に見える「きろくをみる」が残らない
// Automated headless Chromium — NOT an iPad Safari / VoiceOver / switch real-device pass.
// Usage: [BASELINE_DIR=/path/to/old/checkout] node tools/record-dashboard-poc/record-entry-unify-3-realbrowser-test.js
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
const sa4 = t => typeof t === 'string' ? t.replace(/[▼▲]\s*/g, '') : t; // 束4a: 「くわしく見る」の前の矢印の記号だけ

// 12 まとまり × 2 件(まとまりの間は3時間あけ、くらべよう/かたちは level も入れ替えて別の活動にする)。教材の「もっと見る」(5件/8件)も出る件数にする。
function seed(make, groups) { const out = []; for (let g = 0; g < groups; g++) { out.push(make(g, 0, g * 3 * H)); out.push(make(g, 1, g * 3 * H + 4000)); } return out; }
const APPS = [
  { name: 'くらべよう', f: 'kurabeyou-app.html', key: 'kurabeyou_log',
    seed: seed((g, i, t) => ({ time: iso(t), concept: 'size', level: 1 + (g % 2), prompt: 'more', firstSelected: 'a', selected: i ? 'b' : 'a', correct: !i, mistakeSelections: i ? ['a'] : [], responseTimeMs: 1500 + g, inputMethod: null }), 12), showMore: true },
  { name: 'かたちをあわせよう', f: 'katachi-awase-app.html', key: 'katachi_log',
    seed: seed((g, i, t) => ({ time: iso(t), concept: 'shape', level: 1 + (g % 2), questionIndex: i + 1, questionTotal: 2, shape: 'circle', expected: 'circle', selected: i ? 'square' : 'circle', correct: !i, mistakes: i, inputMethod: 'unknown' }), 12), showMore: true },
  { name: 'みるとひろがる', f: 'miru-hirogaru-app.html', key: 'miru_hirogaru_log',
    seed: seed((g, i, t) => ({ time: iso(t), level: 1, target: i ? 'ベル' : 'たいこ', inputMethod: 'touch', responseTime: 900 + g, dwellDuration: null, activationCount: i + 1 }), 12), showMore: true },
  { name: 'みーつけた', f: 'mitsukete-touch-app.html', key: 'mitsukete_touch_log',
    seed: seed((g, i, t) => ({ time: iso(t), level: 1, selectedPosition: i ? 'ひだり' : 'みぎ', itemRole: i ? 'other' : 'target', inputMethod: 'touch', responseTime: 1200 + g, dwellDuration: null, targetPosition: 'みぎ', trialIndex: g + 1, schemaVersion: 1 }), 12), showMore: true },
  { name: 'じゅんばんにみよう', f: 'junban-miyou-app.html', key: 'junban_miyou_log',
    seed: seed((g, i, t) => ({ time: iso(t), level: 2, passenger: i ? 'ねこ' : 'うさぎ', sequenceIndex: i + 1, sequenceLength: 2, inputMethod: 'touch', responseTime: 1000 + g, dwellDuration: null, trialIndex: g + 1 }), 12), showMore: true }
];
const SAWATTE = { name: 'さわってひろがる', f: 'sawatte-hirogaru-app.html', key: 'sawatte_hirogaru_log',
  seed: [0, 1].map(i => ({ timestamp: iso(i * H), appId: 'sawatte-hirogaru-app', activity: 'light_sound', inputMethod: null, schemaVersion: 1, payload: { mode: 'light_sound', durationMs: 5000, totalInteractions: 3, tapCount: 2, swipeCount: 1, inputMethods: ['touch'], soundEnabled: true, intensity: 'standard', effectWidth: 'normal', effectSound: 'soft' } })) };

async function load(browser, dir, app) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.addInitScript(([k, s]) => { try { if (!sessionStorage.getItem('__seeded')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('__seeded', '1'); } } catch (e) {} }, [app.key, app.seed]);
  await page.goto('file://' + path.join(dir, app.f));
  await page.waitForTimeout(1500);
  return { ctx, page, errs };
}
async function openSettings(page) {
  await page.click('#donomanaA11yBtn'); await page.waitForTimeout(300);
  await page.click('#donomanaSettingsProxy'); await page.waitForTimeout(600);
}
async function dl(page, sel) {
  const [d] = await Promise.all([page.waitForEvent('download'), page.click(sel)]);
  const p = path.join(os.tmpdir(), 'r3-' + Date.now() + Math.random().toString(16).slice(2) + '.csv');
  await d.saveAs(p); const t = fs.readFileSync(p, 'utf8'); fs.unlinkSync(p); return t;
}
// 画面に実際に見えているか(hidden の祖先・display:none があれば false)
const vis = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return !!e && e.checkVisibility({ checkVisibilityCSS: true, checkOpacity: false }) && e.getClientRects().length > 0; }, sel);
const items = page => page.evaluate(() => [...document.querySelectorAll('#recordsList .record-item')].map(n => n.innerText));
const active = page => page.evaluate(() => document.activeElement && document.activeElement.id);
const scanIds = page => page.evaluate(() => buildScanItems().map(e => e.id).filter(Boolean));

(async () => {
  const browser = await chromium.launch();
  for (const app of APPS) {
    section(app.name + '（' + app.f + '）');
    const { ctx, page, errs } = await load(browser, ROOT, app);
    check('左下の「学習のきろく」(#donomanaRecordNavBtn)は残っている', !!(await page.$('#donomanaRecordNavBtn')));
    check('設定を開く前は入口が見えない', !(await vis(page, '#recordViewBtn')));
    await openSettings(page);
    check('設定を開くと設定ビューが見え、記録ビューは見えない', (await vis(page, '#settingsView')) && !(await vis(page, '#recordsView')));
    check('設定を開いたとき、記録一覧・CSV・削除は見えない', !(await vis(page, '#recordsList')) && !(await vis(page, '#recordsCsvBtn')) && !(await vis(page, '#recordsDeleteBtn')));
    const info = await page.evaluate(() => {
      const b = document.getElementById('recordViewBtn'); const r = b.getBoundingClientRect();
      const ctrls = [...document.querySelectorAll('#settingsView button, #settingsView input, #settingsView [tabindex="0"]')].filter(e => e.checkVisibility());
      const view = document.getElementById('settingsView');
      return { h: r.height, text: b.textContent.trim(), last: ctrls.length ? ctrls[ctrls.length - 1].id : null, inside: view.contains(b), nStyle: [...document.querySelectorAll('[id]')].map(e => e.id).filter((id, i, a) => a.indexOf(id) !== i) };
    });
    check('入口「📋 この教材の きろく」が設定ビューの中にあり、文言が正しい', info.inside && info.text === '📋 この教材の きろく', info);
    check('入口は設定ビューの最後の操作で、高さ44px以上', info.last === 'recordViewBtn' && info.h >= 44, info);
    check('id の重複がない', info.nStyle.length === 0, info.nStyle);
    check('設定ビューの走査候補に入口が入り、記録ビューの操作は入らない', await (async () => {
      const ids = await scanIds(page);
      return ids.includes('recordViewBtn') && !['recordBackToSettingsBtn', 'recordsCsvBtn', 'recordsDeleteBtn', 'recordsShowMoreBtn', 'recordsConfirmDelete'].some(i => ids.includes(i));
    })(), await scanIds(page));
    await page.evaluate(() => document.getElementById('recordViewBtn').scrollIntoView({ block: 'center' }));
    await page.click('#recordViewBtn'); await page.waitForTimeout(400);
    check('入口を押すと記録ビューに切り替わる', (await vis(page, '#recordsView')) && !(await vis(page, '#settingsView')));
    check('記録ビューの見出しは「📋 この教材の きろく」', await page.evaluate(() => document.getElementById('recordsViewTitle').textContent.trim()) === '📋 この教材の きろく');
    check('フォーカスは「せっていに もどる」へ移る', (await active(page)) === 'recordBackToSettingsBtn', await active(page));
    const lst = await items(page);
    check('記録が表示される(件数は実行結果)', lst.length > 0, lst.length);
    console.log('  record-items in list:', lst.length);
    const ids2 = await scanIds(page);
    check('記録ビューの走査候補に「せっていに もどる」が入り、設定の操作は入らない', ids2.includes('recordBackToSettingsBtn') && !ids2.includes('recordViewBtn') && !ids2.includes('toggleScan') && !ids2.includes('toggleSound') && !ids2.includes('toggleTts'), ids2);
    const smVisible = await vis(page, '#recordsShowMoreBtn');
    check('「もっと見る」が出て、候補に入る', smVisible && ids2.includes('recordsShowMoreBtn'), ids2);
    await page.click('#recordsShowMoreBtn'); await page.waitForTimeout(300);
    const lstAll = await items(page);
    check('「もっと見る」で件数が増える', lstAll.length > lst.length, [lst.length, lstAll.length]);
    check('CSV・削除が記録ビューにある', (await vis(page, '#recordsCsvBtn')) && (await vis(page, '#recordsDeleteBtn')));
    const csv = await dl(page, '#recordsCsvBtn');
    const csvRows = csv.split('\n').filter(l => l.length > 0);
    console.log('  csv rows (header+data):', csvRows.length, ' items shown after 「もっと見る」:', lstAll.length);
    // 戻る
    await page.click('#recordBackToSettingsBtn'); await page.waitForTimeout(300);
    check('「せっていに もどる」で設定ビューへ戻る', (await vis(page, '#settingsView')) && !(await vis(page, '#recordsView')));
    check('戻ったあと、フォーカスは入口へ戻る', (await active(page)) === 'recordViewBtn', await active(page));
    // 再び入口 → 一覧は「もっと見る」前の状態(開き直しのリセット)
    await page.click('#recordViewBtn'); await page.waitForTimeout(300);
    check('入口を押し直すと一覧は最初の件数に戻る(最新の記録を描き直す)', (await items(page)).length === lst.length, (await items(page)).length);
    // 閉じる(とじる)で設定全体を閉じる → 開き直すと設定ビュー
    // つかいかた(ヘルプ)の記録の案内が新しい入口を指す
    await page.click('#settingsCloseBtn'); await page.waitForTimeout(400);
    await page.click('#donomanaHelpBtn'); await page.waitForTimeout(500);
    const helpTxt = await page.evaluate(() => document.getElementById('helpPanel').innerText);
    check('つかいかたの記録の案内が「📋 この教材の きろく」を指す', helpTxt.includes('詳しい設定の中の「📋 この教材の きろく」から') && !helpTxt.includes('きろくをみる'), helpTxt.slice(0, 60));
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await openSettings(page);
    await page.evaluate(() => document.getElementById('recordViewBtn').scrollIntoView({ block: 'center' }));
    await page.click('#recordViewBtn'); await page.waitForTimeout(300);
    await page.click('#settingsCloseBtn'); await page.waitForTimeout(400);
    check('記録ビュー表示中に「とじる」を押すと設定全体が閉じる', !(await vis(page, '#settingsPanel')) && !(await vis(page, '#recordsView')));
    await openSettings(page);
    check('開き直すと設定ビューから始まる', (await vis(page, '#settingsView')) && !(await vis(page, '#recordsView')));
    await page.evaluate(() => document.getElementById('recordViewBtn').scrollIntoView({ block: 'center' }));
    await page.click('#recordViewBtn'); await page.waitForTimeout(300);
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    check('記録ビュー表示中の Escape も設定全体を閉じる', !(await vis(page, '#settingsPanel')));
    await openSettings(page);
    check('Escape で閉じたあとも設定ビューから始まる', (await vis(page, '#settingsView')) && !(await vis(page, '#recordsView')));
    // 削除の確認
    await page.evaluate(() => document.getElementById('recordViewBtn').scrollIntoView({ block: 'center' }));
    await page.click('#recordViewBtn'); await page.waitForTimeout(300);
    const before = (await page.evaluate(k => JSON.parse(localStorage.getItem(k)).length, app.key));
    await page.click('#recordsDeleteBtn'); await page.waitForTimeout(200);
    check('削除を押すと確認が出る', await vis(page, '#recordsConfirm'));
    await page.click('#recordsConfirmCancel'); await page.waitForTimeout(200);
    check('確認でキャンセルすると記録が残る', (await page.evaluate(k => JSON.parse(localStorage.getItem(k)).length, app.key)) === before && !(await vis(page, '#recordsConfirm')) && (await items(page)).length > 0, before);
    await page.click('#recordsDeleteBtn'); await page.waitForTimeout(200);
    // 確認が出ている状態で戻って入り直すと確認は閉じている
    await page.click('#recordBackToSettingsBtn'); await page.waitForTimeout(200);
    await page.click('#recordViewBtn'); await page.waitForTimeout(300);
    check('確認を開いたまま戻って入り直すと、確認は閉じている', !(await vis(page, '#recordsConfirm')));
    await page.click('#recordsDeleteBtn'); await page.waitForTimeout(200);
    await page.click('#recordsConfirmDelete'); await page.waitForTimeout(400);
    const afterLen = await page.evaluate(k => { const v = localStorage.getItem(k); try { return JSON.parse(v || '[]').length; } catch (e) { return -1; } }, app.key);
    check('確定すると記録が消える', afterLen === 0 && (await items(page)).length === 0, afterLen);
    check('消したあとは記録ビューに空の案内が出る', await vis(page, '#recordsEmpty'));
    check('ページエラーなし', errs.length === 0, errs);
    // 実スイッチ走査: 候補とフォーカスの追従
    await page.click('#recordBackToSettingsBtn'); await page.waitForTimeout(200);
    await page.evaluate(() => { const t = document.getElementById('toggleScan'); if (!t.checked) t.click(); });
    await page.waitForTimeout(300);
    await page.click('#recordViewBtn'); await page.waitForTimeout(400);
    const sc1 = await page.evaluate(() => ({ idx: scanFocusIndex, id: scanTargets[scanFocusIndex] && scanTargets[scanFocusIndex].id, act: document.activeElement.id, hasEntry: scanTargets.some(e => e.id === 'recordViewBtn') }));
    check('走査中: 入口を押すと候補が記録ビューに切り替わり、先頭は「せっていに もどる」', sc1.id === 'recordBackToSettingsBtn' && sc1.act === 'recordBackToSettingsBtn' && !sc1.hasEntry, sc1);
    await page.evaluate(() => document.getElementById('recordBackToSettingsBtn').click()); await page.waitForTimeout(400);
    const sc2 = await page.evaluate(() => ({ id: scanTargets[scanFocusIndex] && scanTargets[scanFocusIndex].id, act: document.activeElement.id, hasBack: scanTargets.some(e => e.id === 'recordBackToSettingsBtn'), hasEntry: scanTargets.some(e => e.id === 'recordViewBtn') }));
    check('走査中: 「せっていに もどる」で候補が設定ビューに戻り、走査の位置・フォーカスは入口', sc2.id === 'recordViewBtn' && sc2.act === 'recordViewBtn' && sc2.hasEntry && !sc2.hasBack, sc2);
    await ctx.close();

    // ── 変更前(BASELINE_DIR)との比較: 一覧の文・CSV が同じ ──
    if (BASE) {
      const b = await load(browser, BASE, app);
      await openSettings(b.page);
      await b.page.evaluate(() => document.getElementById('recordsList').scrollIntoView({ block: 'center' }));
      const bl = await items(b.page);
      check('一覧の文が変更前と同じ(最初の件数。束4aの「▼/▲」の記号だけを除く)', JSON.stringify(bl.map(sa4)) === JSON.stringify(lst.map(sa4)), { base: bl.length, now: lst.length });
      await b.page.click('#recordsShowMoreBtn'); await b.page.waitForTimeout(300);
      const bla = await items(b.page);
      check('一覧の文が変更前と同じ(もっと見る後。束4aの「▼/▲」の記号だけを除く)', JSON.stringify(bla.map(sa4)) === JSON.stringify(lstAll.map(sa4)), { base: bla.length, now: lstAll.length });
      const bcsv = await dl(b.page, '#recordsCsvBtn');
      check('CSVが変更前と同じ(見出し行とデータ行、' + csvRows.length + '行)', bcsv === csv, { base: bcsv.split('\n').length, now: csv.split('\n').length });
      await b.ctx.close();
    }
  }

  // ── さわってひろがる ──
  {
    section(SAWATTE.name + '（' + SAWATTE.f + '）');
    const { ctx, page, errs } = await load(browser, ROOT, SAWATTE);
    await openSettings(page);
    const info = await page.evaluate(() => {
      const b = document.getElementById('openRecordViewerBtn'); const r = b.getBoundingClientRect();
      const modal = document.getElementById('teacherSettingsModal') || b.closest('.overlay-panel');
      const ctrls = [...modal.querySelectorAll('button, input, select, [tabindex="0"]')].filter(e => e.checkVisibility());
      const ids = ctrls.map(e => e.id);
      return { h: r.height, text: b.textContent.trim(), ids: ids.slice(-3), hint: (document.querySelector('#traceToggle').closest('.setting-group') || document.body).parentElement.textContent };
    });
    check('入口の文言は「📋 この教材の きろく」・高さ44px以上', info.text === '📋 この教材の きろく' && info.h >= 44, info);
    check('入口は設定の最後の項目(閉じるボタンの直前)', info.ids[info.ids.length - 1] === 'closeTeacherSettingsBtn' && info.ids[info.ids.length - 2] === 'openRecordViewerBtn', info.ids);
    const hint = await page.evaluate(() => [...document.querySelectorAll('p.hint')].map(p => p.textContent).find(t => t.includes('あとから')) || '');
    check('操作の軌跡の説明文が「この教材の きろく」を案内', hint.includes('「この教材の きろく」で見返せる') && !hint.includes('きろくをみる'), hint.slice(0, 80));
    await page.click('#openRecordViewerBtn'); await page.waitForTimeout(500);
    check('記録モーダルが開き、見出しは「この教材の きろく」', (await vis(page, '#recordViewerModal')) && (await page.evaluate(() => document.getElementById('recordViewerTitle').textContent.trim())) === 'この教材の きろく');
    check('記録モーダルを開くとフォーカスは見出しへ', (await active(page)) === 'recordViewerTitle', await active(page));
    check('記録の一覧が出る(件数は実行結果)', (await page.evaluate(() => document.querySelectorAll('#recordViewerList li').length)) > 0, await page.evaluate(() => document.querySelectorAll('#recordViewerList li').length));
    console.log('  sawatte record items:', await page.evaluate(() => document.querySelectorAll('#recordViewerList li').length));
    await page.click('#closeRecordViewerBtn'); await page.waitForTimeout(400);
    check('「◀️ もどる」で閉じ、フォーカスは従来どおり a11y ボタンへ戻る', !(await vis(page, '#recordViewerModal')) && (await active(page)) === 'donomanaA11yBtn', await active(page));
    // つかいかた(ヘルプ)
    await page.click('#donomanaHelpBtn'); await page.waitForTimeout(500);
    const help = await page.evaluate(() => { const o = document.getElementById('helpOverlay'); return o ? o.innerText : ''; });
    check('つかいかたの案内が「📋 この教材の きろく」', help.includes('「📋 この教材の きろく」から、過去の記録の一覧'), help.slice(0, 80));
    check('つかいかたに旧い入口文言が残らない', !help.includes('きろくをみる'));
    // 画面全体: script/style を除いた文に利用者向けの「きろくをみる」がない
    const left = await page.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll('script,style').forEach(e => e.remove()); const t = c.textContent; const attrs = [...document.querySelectorAll('[aria-label],[title],[placeholder]')].map(e => (e.getAttribute('aria-label') || '') + (e.getAttribute('title') || '') + (e.getAttribute('placeholder') || '')).join(''); return (t + attrs).split('きろくをみる').length - 1; });
    check('画面の文・aria-label に旧い「きろくをみる」が残っていない(出現数は実行結果)', left === 0, left);
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();
    if (BASE) {
      const b = await load(browser, BASE, SAWATTE);
      await openSettings(b.page);
      await b.page.click('#openRecordViewerBtn'); await b.page.waitForTimeout(400);
      const bli = await b.page.evaluate(() => [...document.querySelectorAll('#recordViewerList li')].map(n => n.innerText));
      const n = await (async () => { const c2 = await load(browser, ROOT, SAWATTE); await openSettings(c2.page); await c2.page.click('#openRecordViewerBtn'); await c2.page.waitForTimeout(400); const r = await c2.page.evaluate(() => [...document.querySelectorAll('#recordViewerList li')].map(n => n.innerText)); const csv = await dl(c2.page, '#downloadSummaryCsvBtn'); await c2.ctx.close(); return { r, csv }; })();
      const bcsv = await dl(b.page, '#downloadSummaryCsvBtn');
      check('さわって: 記録の一覧が変更前と同じ(' + bli.length + '件)', JSON.stringify(bli) === JSON.stringify(n.r));
      check('さわって: CSVが変更前と同じ(' + bcsv.split('\n').filter(Boolean).length + '行)', bcsv === n.csv);
      await b.ctx.close();
    }
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed' + (BASE ? '' : '  (BASELINE_DIR 未指定: 変更前との比較は省略)'));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
