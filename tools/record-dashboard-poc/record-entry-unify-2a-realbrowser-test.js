#!/usr/bin/env node
// Phase RECORD-ENTRY-UNIFY-2A — real-browser verification (headless Chromium, file://, synthetic data only).
// 共有ビューア型7教材: timetable-app / cup_game / sakana-tsuri / ringo-potton-app / mogura-tataki / dotchiga-ii-app / sugoroku-app
//   * 遊び画面に左下の「📋 きろく」(#donomanaProcessRecordBtn)が出ない / 左下「学習のきろく」は残る
//   * 設定の中の最後に「📋 この教材の きろく」(44px以上)があり、押すと共有ビューアが設定の上に開く
//   * 閉じる/Escapeで設定へ戻り、フォーカスが入口へ戻る。Tabはビューアの中だけを回る
//   * 記録の中身とCSVが従来(BASELINE_DIR 指定時のみ比較)と同じ
//   * もぐらたたき: 統計3枚が記録画面の上部に出る / 設定内で削除できる
//   * どっちがいい？: CSVが共有ビューアの形(日本語見出し)・自前の一覧と英語見出しCSVはない・自由入力が出ない・設定内で削除できる
// Automated headless Chromium — NOT an iPad Safari / VoiceOver / switch real-device pass.
// Usage: [BASELINE_DIR=/path/to/old/checkout] node tools/record-dashboard-poc/record-entry-unify-2a-realbrowser-test.js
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
const SENT = 'ひみつSENTINEL';
const mk = (id, act, payload, t) => ({ timestamp: iso(t || 0), appId: id, activity: act, inputMethod: null, schemaVersion: 1, payload });
const dc = (act, pair, ch, label, i, tot, t, dw) => ({ time: iso(t), activity: act, category: 'x', pair, selectedChoice: ch, selectedLabel: label, inputMethod: dw ? 'gaze' : 'touch', trialIndex: i, trialTotal: tot, dwellDuration: dw || null });
const sk = (sid, n, color, size, ms, t) => mk('sakana-tsuri', 'fishing_trial', { sessionId: sid, trialNumber: n, mode: 'free', reelMethod: 'arc', reelGainPreset: 'medium', reelSpeedPreset: 'standard', timingSpeed: 'normal', caughtColor: color, caughtSize: size, durationMs: ms }, t);
const mg = (d, score, rate, ev) => ({ date: d, score, hits: 3, misses: 1, fumbles: 1, rate, combo: 2, diff: 'easy', mode: 'time', time: 30, goal: null, holes: 9, ev, schemaVersion: 1 });
const APPS = [
  { name: 'じこくひょう', f: 'timetable-app.html', key: 'timetable_log', open: '#sec-settings.active', box: '#sec-settings',
    seed: [mk('timetable-app', 'timetable-quiz', { mode: 'quiz', total: 2, correct: 1, questions: [{ question: 'Q1', selected: 'A', correct: 'A', isCorrect: true, wrongCount: 0, hintStage: 0 }, { question: 'Q2', selected: 'B', correct: 'C', isCorrect: false, wrongCount: 1, hintStage: 1 }] })] },
  { name: 'カップゲーム', f: 'cup_game.html', key: 'cup_game_log', open: '#settingsOverlay.show', box: '#settingsOverlay',
    seed: [mk('cup_game', 'cup-game', { cups: 3, total: 2, correct: 1, trials: [{ target: 1, selected: 1, isCorrect: true, responseTimeMs: 1200 }, { target: 2, selected: 3, isCorrect: false, responseTimeMs: 2200 }] })] },
  { name: 'さかなつり', f: 'sakana-tsuri.html', key: 'sakana-tsuri_records', open: '#settingsPanel:not([hidden])', box: '#settingsPanel',
    seed: [sk('S1', 1, 'orange', 'small', 8000, 0), sk('S1', 2, 'spotted', 'large', 12000, 20000), sk('S2', 1, 'red-white', 'medium', 5000, 90000)] },
  { name: 'りんごポットン', f: 'ringo-potton-app.html', key: 'ringo_potton_log', open: '#settingsSheet:not([hidden])', box: '#settingsSheet',
    seed: [mk('ringo-potton-app', 'ringo-delivery', { goal: 3, harvested: 3, refusals: 1, durationSec: 30.1, level: 'normal', events: ['ta', 'ta', 'd', 'f', 'ta', 'u', 'ta', 'ta'] }, 1000), mk('ringo-potton-app', 'ringo-delivery', { goal: 2, harvested: 2, refusals: 0, durationSec: 9.0 }, 2000)] },
  { name: 'もぐらたたき', f: 'mogura-tataki.html', key: 'mogura_v3', open: '#panSet.on', box: '#panSet',
    seed: [mg('12/10 09:00', 10, 100, 'hehbf'), mg('12/11 09:00', 30, 50, 'hhef')] },
  { name: 'どっちがいい？', f: 'dotchiga-ii-app.html', key: 'dotchiga_ii_log', open: '#settingsPanel:not([hidden])', box: '#settingsPanel',
    seed: [dc('level1', 'apple_banana', 'banana', 'バナナ', 1, 3, 0), dc('level1', 'cat_dog', 'cat', 'ねこ', 2, 3, 4000), dc('level1', 'apple_banana', 'apple', 'りんご', 3, 3, 8000, 1200),
      dc('level3', 'customLeft_customRight', 'customLeft', SENT + '左', 1, 2, 3600000), dc('level3', 'customLeft_customRight', 'customRight', SENT + '右', 2, 2, 3603000, 800)] },
  { name: 'すごろく', f: 'sugoroku-app.html', key: 'sugoroku_log', open: '#setpanel.on', box: '#setpanel',
    seed: [mk('sugoroku-app', 'sugoroku-game', { cells: 20, players: 1, turnCount: 1, finished: false, durationSec: 5, turns: [{ n: 1, who: 1, dice: 3, from: 0, to: 3, event: null }] })] },
];

async function load(browser, dir, app) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.addInitScript(([k, seed]) => { try { if (!sessionStorage.getItem('__seeded')) { localStorage.setItem(k, JSON.stringify(seed)); sessionStorage.setItem('__seeded', '1'); } } catch (e) {} }, [app.key, app.seed]);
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
  const p = path.join(os.tmpdir(), 'r2a-' + Date.now() + Math.random().toString(16).slice(2) + '.csv');
  await d.saveAs(p); const t = fs.readFileSync(p, 'utf8'); fs.unlinkSync(p); return t;
}
const modalVisible = page => page.evaluate(() => { const m = document.getElementById('donomanaProcessRecordModal'); return !!m && !m.hidden && getComputedStyle(m).display !== 'none'; });
const listText = page => page.locator('#donomanaProcessRecordList').innerText();

(async () => {
  const browser = await chromium.launch();
  for (const app of APPS) {
    section(app.name + '（' + app.f + '）');
    const { ctx, page, errs } = await load(browser, ROOT, app);
    check('遊び画面に左下の「📋 きろく」(#donomanaProcessRecordBtn)が出ない', await page.evaluate(() => { const b = document.getElementById('donomanaProcessRecordBtn'); return !b || b.getClientRects().length === 0 || getComputedStyle(b).display === 'none'; }));
    check('左下の「学習のきろく」(#donomanaRecordNavBtn)は残っている', !!(await page.$('#donomanaRecordNavBtn')));
    if (app.f === 'mogura-tataki.html') check('もぐらたたき: 自前の「📊 きろく」入口(ホーム・ヘッダー)と自前パネルがない', !(await page.$('#homeRecBtn')) && !(await page.$('#btnRec')) && !(await page.$('#panRec')));
    await openSettings(page);
    check('設定が開く', (await page.$(app.open)) !== null, app.open);
    const info = await page.evaluate(([boxSel]) => {
      const box = document.querySelector(boxSel); const b = document.getElementById('recordViewBtn');
      const r = b.getBoundingClientRect();
      const ctl = Array.from(box.querySelectorAll('button,input,select,a[href],[tabindex="0"]')).filter(e => e.getClientRects().length > 0 || e === b);
      const i = ctl.indexOf(b);
      const after = ctl.slice(i + 1).map(e => (e.textContent || '').trim());
      return { text: b.textContent.trim(), h: r.height, inBox: box.contains(b), tab: b.getAttribute('tabindex'), after, vis: r.width > 0 };
    }, [app.box]);
    check('設定内に「📋 この教材の きろく」がある', info.inBox && info.text === '📋 この教材の きろく', info);
    check('設定項目の並びの最後(後ろは「とじる」だけ)', info.after.every(t => /とじる|閉じる/.test(t)), info.after);
    check('入口は44px以上・キーボード対象(tabindex=0)', info.h >= 44 && info.tab === '0', info);
    await page.evaluate(() => document.getElementById('recordViewBtn').scrollIntoView({ block: 'center' }));
    await page.click('#recordViewBtn'); await page.waitForTimeout(500);
    check('押すと共有ビューアが開く', await modalVisible(page));
    check('設定は開いたまま(ビューアは設定の上に重なる)', (await page.$(app.open)) !== null);
    const topIsViewer = await page.evaluate(() => { const m = document.getElementById('donomanaProcessRecordModal'); const r = document.querySelector('#donomanaProcessRecordList').getBoundingClientRect(); const el = document.elementFromPoint(r.left + 20, r.top + 20); return !!el && m.contains(el); });
    check('ビューアが設定より前面にある(重なり順)', topIsViewer);
    const txt = await listText(page);
    check('記録の中身(過程の行)が出ている', txt.length > 20 && !/まだきろくがありません/.test(txt) && !/undefined|NaN|\[object/.test(txt), txt.slice(0, 120));
    // Tab はビューアの中だけを回る
    let escaped = 0;
    for (let i = 0; i < 12; i++) { await page.keyboard.press('Tab'); const inside = await page.evaluate(() => document.getElementById('donomanaProcessRecordModal').contains(document.activeElement)); if (!inside) escaped++; }
    check('Tabがビューアの外(下の設定)へ出ない', escaped === 0, escaped);
    const csvNew = await dl(page, '#donomanaProcessRecordCsv');
    check('CSVが出る(BOMあり・複数行)', /^﻿/.test(csvNew) && csvNew.split(/\r?\n/).length >= 2, csvNew.slice(0, 60));
    // 閉じる → 設定へ戻る・フォーカスは入口
    await page.click('#donomanaProcessRecordClose'); await page.waitForTimeout(300);
    check('「とじる」でビューアが閉じ、設定が残る', !(await modalVisible(page)) && (await page.$(app.open)) !== null);
    check('閉じるとフォーカスが入口(この教材の きろく)へ戻る', await page.evaluate(() => document.activeElement && document.activeElement.id === 'recordViewBtn'));
    await page.click('#recordViewBtn'); await page.waitForTimeout(300);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    check('Escapeでビューアだけが閉じ、設定は開いたまま', !(await modalVisible(page)) && (await page.$(app.open)) !== null);
    check('Escape後もフォーカスが入口へ戻る', await page.evaluate(() => document.activeElement && document.activeElement.id === 'recordViewBtn'));

    if (app.f === 'mogura-tataki.html') {
      await page.click('#recordViewBtn'); await page.waitForTimeout(300);
      const st = await page.$$eval('#donomanaProcessRecordList > .rstats .rsc', cs => cs.map(c => c.textContent.trim().replace(/\s+/g, '')));
      const firstIsStats = await page.evaluate(() => document.getElementById('donomanaProcessRecordList').firstElementChild.className === 'rstats');
      check('もぐらたたき: 統計3枚(プレイ回数2・最高スコア30・平均正確率75%)が記録画面の上部', firstIsStats && st.length === 3 && st[0] === 'プレイ回数2' && st[1] === '最高スコア30' && st[2] === '平均正確率75%', st);
      await page.click('#donomanaProcessRecordClose'); await page.waitForTimeout(200);
      check('もぐらたたき: 設定内に件数', /この端末に 2けん/.test(await page.locator('#recordCount').innerText()));
      await page.click('#clrRec'); await page.waitForTimeout(200);
      check('もぐらたたき: 削除は確認つき(まず確認が出る・まだ消えない)', await page.evaluate(() => !document.getElementById('recordClearConfirm').hidden && JSON.parse(localStorage.getItem('mogura_v3')).length === 2));
      await page.click('#recordClearCancel'); await page.waitForTimeout(150);
      check('もぐらたたき: やめるで消えない', await page.evaluate(() => JSON.parse(localStorage.getItem('mogura_v3')).length === 2 && document.getElementById('recordClearConfirm').hidden));
      await page.click('#clrRec'); await page.click('#recordClearYes'); await page.waitForTimeout(300);
      check('もぐらたたき: 設定内で削除できる(件数0・保存も空)', await page.evaluate(() => (JSON.parse(localStorage.getItem('mogura_v3') || '[]')).length === 0) && /この端末に 0けん/.test(await page.locator('#recordCount').innerText()));
      await page.click('#recordViewBtn'); await page.waitForTimeout(300);
      const t2 = await listText(page);
      check('もぐらたたき: 削除後は「まだきろくがありません」＋統計0', /まだきろくがありません/.test(t2) && /プレイ回数\s*0/.test(t2.replace(/\n/g, '')));
      await page.keyboard.press('Escape');
    }
    if (app.f === 'dotchiga-ii-app.html') {
      check('どっちがいい？: 設定内の自前の一覧・CSVボタンがない', !(await page.$('#recordList')) && !(await page.$('#recordCsvBtn')) && !(await page.$('#recordMoreBtn')));
      const rows = csvNew.replace(/^﻿/, '').split(/\r?\n/);
      check('どっちがいい？: CSVは共有ビューアの形(日本語見出し・過程列つき)', rows[0].startsWith('日付,時刻,かつどう') && /えらんだかてい/.test(rows[0]) && !/^date,time/.test(rows[0]), rows[0]);
      check('★どっちがいい？: カスタムの自由入力が記録・CSVに出ない', !csvNew.includes(SENT) && !txt.includes(SENT));
      await page.evaluate(() => { document.getElementById('recordDeleteBtn').scrollIntoView({ block: 'center' }); });
      await page.click('#recordDeleteBtn'); await page.waitForTimeout(200);
      check('どっちがいい？: 削除は確認つき(確認が出る・まだ消えない)', await page.evaluate(() => !document.getElementById('recordConfirm').hidden && JSON.parse(localStorage.getItem('dotchiga_ii_log')).length === 5));
      await page.click('#recordConfirmBtn'); await page.waitForTimeout(300);
      check('どっちがいい？: 設定内で削除できる', await page.evaluate(() => JSON.parse(localStorage.getItem('dotchiga_ii_log') || '[]').length === 0));
    }
    if (app.f === 'ringo-potton-app.html') {
      check('りんごポットン: 設定内の「がくしゅうの きろく」行(件数と削除)が残っている', /この端末に \d+けん/.test(await page.locator('#recordCount').innerText()) && !!(await page.$('#recordClearBtn')));
    }
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();

    if (BASE) {
      const b = await load(browser, BASE, app);
      await b.page.waitForSelector('#donomanaProcessRecordBtn', { state: 'attached' });
      await b.page.evaluate(() => document.getElementById('donomanaProcessRecordBtn').click()); await b.page.waitForTimeout(400);
      const bt = await listText(b.page);
      const bcsv = await dl(b.page, '#donomanaProcessRecordCsv');
      if (app.f === 'mogura-tataki.html') check('従来(BASELINE)の記録一覧が、新しい一覧(統計の下)に同じ並びで含まれる', txt.includes(bt.trim()) || txt.replace(/\s+/g, '').includes(bt.replace(/\s+/g, '')));
      // さかなつり: 要約の文だけ「〜の さかなが つれました」→「〜が つれました」に直した(文言直し)。それ以外は従来と同一。
      else if (app.f === 'sakana-tsuri.html') check('記録一覧の中身が従来(BASELINE)と同一(要約の「の さかなが」の重複直しだけ除く)', bt.split('の さかなが つれました').join('が つれました') === txt);
      else check('記録一覧の中身が従来(BASELINE)と同一', bt === txt);
      if (app.f === 'dotchiga-ii-app.html') check('どっちがいい？: 共有ビューアのCSVは従来のまま(BASELINEと同一)', bcsv === csvNew);
      else check('教材別CSVが従来(BASELINE)とバイト同一', bcsv === csvNew);
      await b.ctx.close();
    } else console.log('  [SKIP] BASELINE_DIR 未指定: 従来との同一性比較は行わない');
  }
  await browser.close();
  console.log('\nRESULT: pass=' + pass + ' fail=' + fail);
  process.exit(fail ? 1 : 0);
})();
