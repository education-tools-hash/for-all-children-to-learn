#!/usr/bin/env node
// Phase RECORD-ENTRY-UNIFY-2B — real-browser verification (headless Chromium, file://, synthetic data only).
// 自前の記録モーダル型5教材: shiritori2 / janken-app / register-app / okane-app / matching-app
//   * 開始画面・ヘッダー・お会計パネルの旧い記録入口が出ない / 左下「学習のきろく」は残る
//   * 設定の中に「📋 この教材の きろく」(44px以上・最後の項目。レジは「全データをリセット」の前に別見出し)があり、押すと今までの記録モーダルが設定の上に開く
//   * Escape で記録だけが閉じ(設定は開いたまま)、閉じるとフォーカスが入口へ戻る。Tab は記録モーダルの中だけを回る
//   * 記録の中身(一覧の文)と CSV が従来(BASELINE_DIR 指定時のみ比較)と同じ
// Automated headless Chromium — NOT an iPad Safari / VoiceOver / switch real-device pass.
// Usage: [BASELINE_DIR=/path/to/old/checkout] node tools/record-dashboard-poc/record-entry-unify-2b-realbrowser-test.js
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
const mk = (id, act, payload, t) => ({ timestamp: iso(t || 0), appId: id, activity: act, inputMethod: null, schemaVersion: 1, payload });

const APPS = [
  { name: 'しりとりあそび', f: 'shiritori2.html', key: 'shiritori2_log', oldBtn: '#record-open-btn',
    seed: [mk('shiritori2', 'quiz', { mode: 10, total: 2, correct: 1, score: 100, maxStreak: 1, chainLength: 3, outcome: 'finish', durationSec: 30, rounds: [] }, 0),
      mk('shiritori2', 'quiz', { mode: 10, total: 3, correct: 3, score: 300, maxStreak: 3, chainLength: 4, outcome: 'finish', durationSec: 40, rounds: [] }, 60000)],
    settingsOpen: '#settingsPanel[data-state="open"]', modal: '#record-modal-backdrop.open', close: '#record-modal-close-btn', csv: '#record-csv-btn', list: '#record-history', lastBefore: 'settingsCloseBtn' },
  { name: 'じゃんけん', f: 'janken-app.html', key: 'janken_log', oldBtn: '#record-open-btn',
    seed: [mk('janken-app', 'quiz', { mode: 'win', total: 2, correct: 1, mistakes: [], questions: [] }, 0), mk('janken-app', 'quiz', { mode: 'lose', total: 2, correct: 2, mistakes: [], questions: [] }, 60000)],
    settingsOpen: '#screen-settings.active', modal: '#record-modal-backdrop.open', close: '#record-modal-close-btn', csv: '#record-csv-btn', list: '#record-history', lastBefore: null },
  { name: 'はんばいかい レジ', f: 'register-app.html', key: 'register_log', oldBtn: '#record-open-btn',
    seed: [mk('register-app', 'checkout', { itemCount: 2, totalAmount: 300, paymentReceived: 500, change: 200, items: [{ name: 'テスト品', quantity: 2, price: 150 }] }, 0),
      mk('register-app', 'checkout', { itemCount: 1, totalAmount: 100, paymentReceived: 100, change: 0, items: [{ name: 'テスト品', quantity: 1, price: 100 }] }, 60000)],
    settingsOpen: '#settings-modal.active', modal: '#record-modal.active', close: '#record-modal-close-btn', csv: '#record-csv-btn', list: '#record-history', register: true },
  { name: 'おかねのおべんきょう', f: 'okane-app.html', key: 'okane_activity_log', oldBtn: '#records-open-btn', seedRaw: true,
    seed: [{ ts: iso(0), type: 'match', detail: 'テストのきろく1', schemaVersion: 1 }, { ts: iso(60000), type: 'match', detail: 'テストのきろく2', schemaVersion: 1 }],
    settingsOpen: '#settingsModalOverlay.active', modal: '#recordsModalOverlay.active', close: '#recordsModalOverlay .app-modal-close', csv: '#recordsModalOverlay .csv-export-btn', list: '#recordsModalOverlay .app-modal', lastBefore: null },
  { name: 'マッチング', f: 'matching-app.html', key: 'matching_log', oldBtn: '#record-open-btn',
    seed: [mk('matching-app', 'match-solo', { mode: 'solo', level: 'easy', pairs: 3, displayMode: 'img-text', usedCustomSet: false, moves: 7, durationSec: 20, movesDetail: [] }, 0),
      mk('matching-app', 'match-solo', { mode: 'solo', level: 'normal', pairs: 6, displayMode: 'img-text', usedCustomSet: false, moves: 14, durationSec: 50, movesDetail: [] }, 60000)],
    settingsOpen: '#settings-ov.show', modal: '#record-ov.show', close: '#btn-close-record', csv: '#record-csv-btn', list: '#record-history', lastBefore: 'btn-close-settings' }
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
  const p = path.join(os.tmpdir(), 'r2b-' + Date.now() + Math.random().toString(16).slice(2) + '.csv');
  await d.saveAs(p); const t = fs.readFileSync(p, 'utf8'); fs.unlinkSync(p); return t;
}
// 画面上で実際に押せる位置にあるか(設定が閉じていれば、画面の外・非表示・ほかの要素の下になり false)
const isOn = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); if (!e || e.getClientRects().length === 0) return false; const r = e.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false; const t = document.elementFromPoint(x, y); return t === e || e.contains(t); }, sel);
// 出力日時などの毎回変わる行は比較から除く(おかねのCSVの「しゅつりょくにちじ」)
const norm = t => t.split('\n').filter(l => !l.startsWith('しゅつりょくにちじ')).join('\n');

(async () => {
  const browser = await chromium.launch();
  for (const app of APPS) {
    section(app.name + '（' + app.f + '）');
    const { ctx, page, errs } = await load(browser, ROOT, app);
    check('旧い記録入口(' + app.oldBtn + ')が無く、「きろくをみる」の入口が画面に出ない', !(await page.$(app.oldBtn)) && await page.evaluate(() => ![...document.querySelectorAll('button')].some(b => /きろくをみる|これまでの きろく/.test(b.textContent) && b.getClientRects().length > 0)));
    check('左下の「学習のきろく」(#donomanaRecordNavBtn)は残っている', !!(await page.$('#donomanaRecordNavBtn')));
    check('設定を開く前は「この教材の きろく」が見えない', !(await isOn(page, '#recordViewBtn')));
    await openSettings(page);
    check('設定が開く', (await page.$(app.settingsOpen)) !== null, app.settingsOpen);
    const info = await page.evaluate(([reg, lastBefore]) => {
      const b = document.getElementById('recordViewBtn'); const r = b.getBoundingClientRect();
      const row = b.closest('#recordEntryRow, #recordEntrySection');
      let place = true;
      if (reg) { const sec = document.getElementById('recordEntrySection'); const reset = document.getElementById('reset-data-btn'); const resetSec = reset.closest('.settings-section'); place = !!sec && sec.nextElementSibling === resetSec && resetSec.nextElementSibling.classList.contains('modal-actions'); }
      else if (lastBefore) { const el = row || b; place = !!el.nextElementSibling && el.nextElementSibling.id === lastBefore; }
      return { text: b.textContent.trim(), h: r.height, w: r.width, tab: b.getAttribute('tabindex'), place, hasRow: !!row };
    }, [!!app.register, app.lastBefore]);
    check('入口の文言は「📋 この教材の きろく」', info.text === '📋 この教材の きろく', info.text);
    check('高さ44px以上・tabindex 0', info.h >= 44 && info.tab === '0', info);
    check(app.register ? '設定の並び: 「📋 きろく」見出し → 「全データをリセット」が最後(リセットは最後のまま)' : '設定の並びの最後(閉じるボタンの前)に置かれている', info.place, info);
    if (app.register) check('レジ: 入口の見出しは「📋 きろく」で、リセットとは別の見出し', await page.evaluate(() => document.querySelector('#recordEntrySection .settings-section-title').textContent.trim() === '📋 きろく' && !document.getElementById('recordEntrySection').contains(document.getElementById('reset-data-btn'))));

    // 押すと記録モーダルが設定の上に開く
    await page.evaluate(() => document.getElementById('recordViewBtn').scrollIntoView({ block: 'center' }));
    await page.click('#recordViewBtn'); await page.waitForTimeout(500);
    check('押すと記録モーダルが開く', (await page.$(app.modal)) !== null && (await page.$(app.settingsOpen)) !== null);
    const onTop = await page.evaluate(([modalSel]) => { const m = document.querySelector(modalSel); const box = (m.querySelector('.modal,.app-modal,.sheet,.help-modal,.record-modal') || m).getBoundingClientRect(); const el = document.elementFromPoint(box.left + box.width / 2, box.top + 24); return !!el && m.contains(el); }, [app.modal]);
    check('記録モーダルが設定より手前に出ている(重なり)', onTop);
    const listTxt = await page.locator(app.list).first().innerText();
    check('記録の一覧が出る(合成データ)', listTxt.length > 10 && !/まだきろくがありません/.test(listTxt), listTxt.slice(0, 80));
    // Tab は記録モーダルの中だけを回る
    let escaped = 0;
    for (let i = 0; i < 12; i++) { await page.keyboard.press('Tab'); await page.waitForTimeout(40); if (!(await page.evaluate(([sel]) => { const m = document.querySelector(sel); return !!m && m.contains(document.activeElement); }, [app.modal.split('.')[0]]))) escaped++; }
    check('Tab 12回で、フォーカスが記録モーダルの外へ出ない', escaped === 0, escaped);
    const csvNew = await dl(page, app.csv);
    check('CSV が書き出せる(BOM付き・空でない)', csvNew.length > 20 && csvNew.charCodeAt(0) === 0xFEFF, csvNew.slice(0, 40));
    const txt = await page.locator(app.list).first().innerText();
    // Escape: 記録だけが閉じ、設定は開いたまま・フォーカスは入口へ
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    check('Escape で記録だけが閉じ、設定は開いたまま', (await page.$(app.modal)) === null && (await page.$(app.settingsOpen)) !== null);
    check('Escape 後、フォーカスが入口(この教材の きろく)へ戻る', await page.evaluate(() => document.activeElement && document.activeElement.id === 'recordViewBtn'), await page.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.tagName)));
    // 閉じるボタン
    await page.click('#recordViewBtn'); await page.waitForTimeout(400);
    await page.click(app.close); await page.waitForTimeout(400);
    check('「とじる」で記録が閉じ、設定は開いたまま', (await page.$(app.modal)) === null && (await page.$(app.settingsOpen)) !== null);
    check('「とじる」後、フォーカスが入口へ戻る', await page.evaluate(() => document.activeElement && document.activeElement.id === 'recordViewBtn'));
    // スイッチ走査(設定の中の入口が走査で届く): 各教材の走査対象に入っているかを関数で確認
    const scanHas = await page.evaluate(() => {
      try {
        if (typeof buildScanItems === 'function') { const a = buildScanItems(); return a.some(e => e.id === 'recordViewBtn'); }
      } catch (e) { return 'err:' + e.message; }
      return null;
    });
    check('スイッチ走査の候補に「この教材の きろく」が入っている(buildScanItems)', scanHas === true || scanHas === null, scanHas);
    // つかいかた(ヘルプ)の案内文: 旧い入口の名前・置き場所が残っていない(非表示のヘルプ・モーダルの文も含めて検索する)
    const help = await page.evaluate(() => document.body.textContent.replace(/\s+/g, ' '));
    check('つかいかたの文に旧い入口名(「きろくをみる」「みぎうえの 📊きろく ボタン」「ホーム画面の…きろく」)が残っていない', !/きろくをみる|みぎうえの 📊きろく|ホーム画面の「[^」]*き?ろく/.test(help), (help.match(/.{0,20}(きろくをみる|みぎうえの 📊きろく).{0,20}/) || [])[0]);
    if (app.f !== 'shiritori2.html') check('つかいかたの文が、新しい入口(設定の中の「この教材の きろく」)を案内している', /(設定の中の「📋 この教材の きろく」|せっていの なかの 📋この教材の きろく)/.test(help));
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();

    if (BASE) {
      const b = await load(browser, BASE, app);
      await b.page.click(app.oldBtn); await b.page.waitForTimeout(500);
      const bt = await b.page.locator(app.list).first().innerText();
      const bcsv = await dl(b.page, app.csv);
      check('記録一覧の中身が従来(BASELINE)と同一', bt === txt, [bt.slice(0, 60), txt.slice(0, 60)]);
      check('CSV が従来(BASELINE)とバイト同一(出力日時の行を除く)', norm(bcsv) === norm(csvNew));
      await b.ctx.close();
    } else console.log('  [SKIP] BASELINE_DIR 未指定: 従来との同一性比較は行わない');
  }
  await browser.close();
  console.log('\nRESULT: pass=' + pass + ' fail=' + fail);
  process.exit(fail ? 1 : 0);
})();
