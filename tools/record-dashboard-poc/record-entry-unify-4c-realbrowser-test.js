#!/usr/bin/env node
// Phase RECORD-ENTRY-UNIFY-4C — real-browser verification (headless Chromium, file://, synthetic data only).
//   なぞり書き: 記録の入口を「📋 活動記録」タブから「設定の中の📋 この教材の きろく」へ移し、押した直後にパスコードの画面を出す。
//   パスコード(初期値1234)を設定で変更できる。変更後は新しい番号で記録が開き、古い番号では開かない。
//   記録の一覧文(先生が設定した文字 allChars を含む)・CSVは変更前(BASELINE_DIR 指定時のみ比較)と同じ。
// Automated headless Chromium — NOT an iPad Safari / VoiceOver / switch real-device pass.
// Usage: [BASELINE_DIR=/path/to/old/checkout] node tools/record-dashboard-poc/record-entry-unify-4c-realbrowser-test.js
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

const NEWPASS = '7391';
const T0 = Date.UTC(2026, 11, 10, 3, 0, 0);
const iso = ms => new Date(T0 + ms).toISOString();
// 記録は既存の形(まとめ=isComplete と、続けて書く=wide の両方)。文字は合成データ。
const SEED = [
  { id: 'session_1', sessionId: 's1', timestamp: iso(0), mode: 'single', isComplete: true, allChars: 'ひらがな', charCount: 4, sessionDone: 4, sessionTotal: 4, startTime: iso(-120000), durationMin: 2, charImages: [{ char: 'ひ', image: null }] },
  { id: 'rec_2', sessionId: 's2', timestamp: iso(3600000), mode: 'wide', allChars: 'あいう', charCount: 3, sessionDone: 1, sessionTotal: 3, image: null },
  { id: 'session_3', sessionId: 's3', timestamp: iso(86400000), mode: 'wide', isComplete: true, allChars: 'かきく', charCount: 3, sessionDone: 3, sessionTotal: 3, startTime: iso(86400000 - 60000), durationMin: 1, charImages: [] }
];

async function load(browser, dir, opts) {
  opts = opts || {};
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  page.on('dialog', d => d.dismiss().catch(() => {}));
  await page.addInitScript(([seed, extra]) => {
    try {
      if (!sessionStorage.getItem('__seeded')) {
        localStorage.setItem('nazori_records', JSON.stringify(seed));
        if (extra) Object.keys(extra).forEach(k => localStorage.setItem(k, extra[k]));
        sessionStorage.setItem('__seeded', '1');
      }
    } catch (e) {}
  }, [SEED, opts.storage || null]);
  await page.goto('file://' + path.join(dir, 'nazori-app.html'));
  await page.waitForTimeout(1500);
  return { ctx, page, errs };
}
async function openSettings(page) {
  await page.click('#donomanaA11yBtn'); await page.waitForTimeout(300);
  await page.click('#donomanaSettingsProxy'); await page.waitForTimeout(700);
}
async function dl(page, sel) {
  const [d] = await Promise.all([page.waitForEvent('download'), page.click(sel)]);
  const p = path.join(os.tmpdir(), 'r4c-' + Date.now() + Math.random().toString(16).slice(2) + '.csv');
  await d.saveAs(p); const t = fs.readFileSync(p, 'utf8'); fs.unlinkSync(p); return t;
}
const vis = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none' && !e.hidden && e.getClientRects().length > 0; }, sel);
const active = page => page.evaluate(() => document.activeElement && document.activeElement.id);
const lsPass = page => page.evaluate(() => localStorage.getItem('nazori_record_passcode'));
const locked = page => page.evaluate(() => recordUnlocked === false && getComputedStyle(document.getElementById('recordContent')).display === 'none' && getComputedStyle(document.getElementById('recordsModal')).display === 'none');
async function keypad(page, code) { for (const k of code) await page.click(`button[onclick="pcKey('${k}')"]`); await page.waitForTimeout(350); }
async function openRecordsFromSettings(page) { await page.click('#recordViewBtn'); await page.waitForTimeout(300); }
const normPrint = t => t;

(async () => {
  const browser = await chromium.launch();

  // ════════ 1. 入口と構造 ════════
  section('1. 入口: 「活動記録」タブを外し、設定の中の「📋 この教材の きろく」へ');
  {
    const { ctx, page, errs } = await load(browser, ROOT);
    check('「📋 活動記録」タブ(data-tab=record)と記録のパネル(#tab-record)が無い', !(await page.$('.tab[data-tab="record"]')) && !(await page.$('#tab-record')));
    check('タブは「先生モード」「練習モード」のまま', await page.evaluate(() => [...document.querySelectorAll('.tab')].map(t => t.dataset.tab).join() === 'teacher,practice'));
    check('画面に「活動記録」タブの文字が出ていない', await page.evaluate(() => ![...document.querySelectorAll('.tab')].some(b => b.textContent.includes('活動記録'))));
    check('左下の「学習のきろく」(#donomanaRecordNavBtn)は残っている', !!(await page.$('#donomanaRecordNavBtn')));
    check('設定を開く前は入口も記録の画面も見えない(設定パネルは画面の外)', (await page.evaluate(() => document.getElementById('recordViewBtn').getBoundingClientRect().left >= innerWidth)) && !(await vis(page, '#recordsModal')) && !(await vis(page, '#passcodeModal')));
    await openSettings(page);
    check('共通A11yパネルの「詳細設定を開く」から設定が開く', await vis(page, '#settingsPanel') && await page.evaluate(() => document.getElementById('settingsPanel').style.transform === 'translateX(0px)' || document.getElementById('settingsPanel').style.transform === 'translateX(0)'));
    const info = await page.evaluate(() => {
      const p = document.getElementById('settingsPanel'); const b = document.getElementById('recordViewBtn');
      const all = [...p.querySelectorAll('button')].filter(x => x.getClientRects().length > 0 && x.closest('[hidden]') === null);
      return { inside: p.contains(b), t: b.textContent.trim(), h: b.getBoundingClientRect().height, lastBtn: all[all.length - 1].id,
        passBefore: !!(document.getElementById('pcChangeToggle').compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) };
    });
    check('入口「📋 この教材の きろく」が設定の中にあり、文言が正しく、高さ44px以上', info.inside && info.t === '📋 この教材の きろく' && info.h >= 44, info);
    check('入口は設定の最後の操作で、パスコードをかえる より後ろにある', info.lastBtn === 'recordViewBtn' && info.passBefore, info);
    check('記録の画面は、まだ開いていない', !(await vis(page, '#recordsModal')));
    check('設定の説明文が新しい入口を指す(「活動記録タブ」の文が残っていない)', await page.evaluate(() => { const t = document.getElementById('settingsPanel').innerText; return t.includes('設定の中の「📋 この教材の きろく」') && !t.includes('活動記録タブ'); }));
    check('スイッチ走査の候補に 記録・設定の中の要素と記録のタブが入らない', await page.evaluate(() => buildScanItems().every(e => !e.closest('#recordsModal') && !e.closest('#settingsPanel') && !e.closest('#passcodeModal') && e.dataset.tab !== 'record')));
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();
  }

  // ════════ 2. パスコードの画面と記録 ════════
  section('2. 入口 → パスコードの画面 → 記録(正しい/間違い/閉じる/再ロック)');
  const nowData = {};
  {
    const { ctx, page, errs } = await load(browser, ROOT);
    await openSettings(page);
    await openRecordsFromSettings(page);
    check('入口を押すと、パスコードの画面が開く(記録の中身は出ない)', (await vis(page, '#passcodeModal')) && !(await vis(page, '#recordContent')) && !(await vis(page, '#recordsModal')));
    check('入口の aria-expanded=true・フォーカスはパスコードの画面の見出しへ', await page.evaluate(() => document.getElementById('recordViewBtn').getAttribute('aria-expanded') === 'true') && (await active(page)) === 'pcTitle', await active(page));
    check('パスコードの画面は role=dialog・aria-modal・見出し「📋 この教材の きろく」', await page.evaluate(() => { const m = document.getElementById('passcodeModal'); return m.getAttribute('role') === 'dialog' && m.getAttribute('aria-modal') === 'true' && document.getElementById(m.getAttribute('aria-labelledby')).textContent.trim() === '📋 この教材の きろく'; }));
    check('初期のパスコード(1234)の案内が出る(まだ変更していない)', await vis(page, '#pcHint'));
    await keypad(page, '0000');
    check('間違ったパスコード(0000)では記録が開かず、エラーが出て、入力が消える', (await page.evaluate(() => document.getElementById('passcodeError').textContent)).includes('違います') && (await locked(page)) && (await vis(page, '#passcodeModal')));
    await page.waitForTimeout(1700);
    await keypad(page, '12');
    check('2けただけでは何も起きない(記録は開かない)', await locked(page));
    await page.click('button[onclick="pcKey(\'del\')"]'); await page.click('button[onclick="pcKey(\'del\')"]');
    await keypad(page, '1234');
    check('正しいパスコード(1234)で記録(一覧・絞り込み・CSV・削除)が開く', (await vis(page, '#recordsModal')) && (await vis(page, '#recordContent')) && (await vis(page, '#exportRecordsBtn')) && (await vis(page, '#clearAllRecordsBtn')) && (await vis(page, '#filterName')) && !(await vis(page, '#passcodeModal')));
    check('記録の見出しは「📋 この教材の きろく」・フォーカスは見出しへ', await page.evaluate(() => document.getElementById('recordsModalTitle').textContent.trim() === '📋 この教材の きろく' && document.activeElement.id === 'recordsModalTitle'));
    check('記録は件数どおり(3件)', await page.evaluate(() => document.getElementById('recordCount').textContent.trim()) === '3 件', await page.evaluate(() => document.getElementById('recordCount').textContent));
    nowData.list = await page.evaluate(() => document.getElementById('recordsList').innerText);
    nowData.count = await page.evaluate(() => document.getElementById('recordCount').innerText);
    nowData.csv = await dl(page, '#exportRecordsBtn');
    console.log('  list text length:', nowData.list.length, ' csv rows (header+data):', nowData.csv.split('\n').filter(Boolean).length);
    // 絞り込みも動く
    await page.fill('#filterName', 'あい'); await page.waitForTimeout(200);
    check('名前(文字)での絞り込みが動く(従来どおり)', await page.evaluate(() => document.getElementById('recordCount').textContent.trim()) === '1 件');
    await page.click('#filterClearBtn'); await page.waitForTimeout(200);
    check('「とじる」の見た目: 全幅・ピル型・淡い背景・44px以上', await page.evaluate(() => { const b = document.getElementById('recordsCloseBtn'); const cs = getComputedStyle(b); const r = b.getBoundingClientRect(); const pr = b.parentElement.getBoundingClientRect(); return b.textContent.trim() === 'とじる' && r.height >= 44 && Math.abs(r.width - (pr.width - 40)) <= 2 && parseFloat(cs.borderTopLeftRadius) >= r.height / 2 - 1 && cs.backgroundColor === 'rgb(246, 249, 250)'; }));
    await page.click('#recordsCloseBtn'); await page.waitForTimeout(300);
    check('「とじる」で記録の画面が閉じ、設定は開いたまま、入口へフォーカスが戻る', !(await vis(page, '#recordsModal')) && (await vis(page, '#settingsPanel')) && (await active(page)) === 'recordViewBtn', await active(page));
    check('閉じるとロックし直される(記録の中身は見えない)', await locked(page));
    await openRecordsFromSettings(page);
    check('開き直すと、またパスコードが必要', (await vis(page, '#passcodeModal')) && !(await vis(page, '#recordContent')));
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    check('パスコードの画面で Escape → キャンセル(設定へ戻り、入口へフォーカス)', !(await vis(page, '#passcodeModal')) && (await locked(page)) && (await active(page)) === 'recordViewBtn', await active(page));
    await openRecordsFromSettings(page);
    await page.click('button[onclick="pcCancel()"]'); await page.waitForTimeout(250);
    check('「キャンセル」でもパスコードの画面が閉じ、入口へフォーカスが戻る', !(await vis(page, '#passcodeModal')) && (await active(page)) === 'recordViewBtn', await active(page));
    await openRecordsFromSettings(page); await keypad(page, '1234');
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    check('記録の画面で Escape → 閉じてロックし直し、入口へフォーカスが戻る', !(await vis(page, '#recordsModal')) && (await locked(page)) && (await active(page)) === 'recordViewBtn', await active(page));
    // Tabはこの画面の中だけ
    await openRecordsFromSettings(page);
    let inside = true;
    for (let i = 0; i < 16; i++) { await page.keyboard.press('Tab'); inside = inside && await page.evaluate(() => document.getElementById('passcodeModal').contains(document.activeElement)); }
    check('Tabはパスコードの画面の中だけを回る', inside);
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    await openRecordsFromSettings(page); await keypad(page, '1234');
    inside = true;
    for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab'); inside = inside && await page.evaluate(() => document.getElementById('recordsModal').contains(document.activeElement)); }
    check('Tabは記録の画面の中だけを回る', inside);
    // 設定を閉じたら記録も閉じる
    await page.evaluate(() => closeSettings()); await page.waitForTimeout(400);
    check('設定を閉じると、記録の画面も閉じてロックし直される', !(await vis(page, '#recordsModal')) && !(await vis(page, '#passcodeModal')) && (await locked(page)) && await page.evaluate(() => document.getElementById('settingsOverlay').style.display === 'none'));
    await openSettings(page); await openRecordsFromSettings(page);
    await page.evaluate(() => closeSettings()); await page.waitForTimeout(300);
    check('パスコードの画面のまま設定を閉じても、パスコードの画面が閉じる', !(await vis(page, '#passcodeModal')) && (await locked(page)));
    // 練習モード→先生モードの切替で記録が開かない(旧仕組みの残りがない)
    await page.evaluate(() => switchTab('practice')); await page.evaluate(() => switchTab('teacher'));
    check('タブを切り替えても、記録・パスコードの画面は出ない', (await locked(page)) && !(await vis(page, '#passcodeModal')));
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();
  }

  // ════════ 3. パスコードの変更 ════════
  section('3. パスコードをかえる');
  {
    const { ctx, page, errs } = await load(browser, ROOT);
    check('変更前は端末にパスコードの保存がない(初期値1234を使う)', (await lsPass(page)) === null);
    await openSettings(page);
    check('「🔐 パスコードをかえる」は設定の中にあり、最初は入力欄が閉じている', (await vis(page, '#pcChangeToggle')) && !(await vis(page, '#pcChangeForm')));
    await page.click('#pcChangeToggle'); await page.waitForTimeout(200);
    check('押すと入力欄が開き、aria-expanded=true・フォーカスは「いまのパスコード」へ', (await vis(page, '#pcChangeForm')) && (await active(page)) === 'pcChangeCurrent' && await page.evaluate(() => document.getElementById('pcChangeToggle').getAttribute('aria-expanded') === 'true'));
    const fill = async (c, n, n2) => { await page.fill('#pcChangeCurrent', c); await page.fill('#pcChangeNew', n); await page.fill('#pcChangeNew2', n2); await page.click('#pcChangeSubmit'); await page.waitForTimeout(200); };
    const msg = () => page.evaluate(() => document.getElementById('pcChangeMsg').textContent);
    await fill('9999', NEWPASS, NEWPASS);
    check('いまのパスコードが違うと変更されない(メッセージが出る)', (await lsPass(page)) === null && /いまのパスコードがちがいます/.test(await msg()), await msg());
    await fill('1234', '12', '12');
    check('新しいパスコードが4けたの数字でないと変更されない', (await lsPass(page)) === null && /数字4けた/.test(await msg()), await msg());
    await fill('1234', 'abcd', 'abcd');
    check('数字以外(abcd)では変更されない', (await lsPass(page)) === null && /数字4けた/.test(await msg()), await msg());
    await fill('1234', NEWPASS, '0000');
    check('2回の入力が違うと変更されない', (await lsPass(page)) === null && /2かいで/.test(await msg()), await msg());
    check('ここまで失敗しても、いまのパスコード(1234)で記録が開く', await (async () => { await openRecordsFromSettings(page); await keypad(page, '1234'); const ok = await vis(page, '#recordContent'); await page.click('#recordsCloseBtn'); await page.waitForTimeout(250); return ok; })());
    await page.fill('#pcChangeCurrent', '1234'); await page.fill('#pcChangeNew', NEWPASS);
    await page.evaluate(() => closeSettings()); await page.waitForTimeout(300);
    check('変更の途中で設定を閉じても、保存はされず(確定時のみ保存)、入力は捨てられる', (await lsPass(page)) === null && await page.evaluate(() => document.getElementById('pcChangeCurrent').value === '' && document.getElementById('pcChangeNew').value === '' && document.getElementById('pcChangeForm').hidden === true));
    await openSettings(page);
    await page.click('#pcChangeToggle'); await page.waitForTimeout(200);
    check('開き直すと入力欄は空', await page.evaluate(() => ['pcChangeCurrent', 'pcChangeNew', 'pcChangeNew2'].every(i => document.getElementById(i).value === '')));
    await fill('1234', NEWPASS, NEWPASS);
    check('正しい入力で変更でき、端末(localStorage)に保存される', (await lsPass(page)) === NEWPASS && /パスコードをかえました/.test(await msg()), await msg());
    check('メッセージにパスコードの値が出ない・入力欄は空に戻る', !(await msg()).includes(NEWPASS) && await page.evaluate(() => ['pcChangeCurrent', 'pcChangeNew', 'pcChangeNew2'].every(i => document.getElementById(i).value === '')));
    await openRecordsFromSettings(page);
    check('変更後はパスコードの画面に初期パスコード(1234)の案内が出ない', !(await vis(page, '#pcHint')));
    await keypad(page, '1234');
    check('古いパスコード(1234)では記録が開かない', await locked(page));
    await page.waitForTimeout(1700);
    await keypad(page, NEWPASS);
    check('新しいパスコードで記録が開く', await vis(page, '#recordContent'));
    const after = await page.evaluate(() => ({ modal: document.getElementById('recordsModal').innerText, log: localStorage.getItem('nazori_records') }));
    const csv = await dl(page, '#exportRecordsBtn');
    check('★新しいパスコードの値が、記録の画面・CSV・記録データに出ていない', !after.modal.includes(NEWPASS) && !csv.includes(NEWPASS) && !after.log.includes(NEWPASS));
    check('記録データ(nazori_records)はパスコードの変更で変わっていない', after.log === JSON.stringify(SEED));
    await page.evaluate(() => closeSettings());
    await page.reload(); await page.waitForTimeout(1500);
    await openSettings(page); await openRecordsFromSettings(page);
    await keypad(page, NEWPASS);
    check('再読み込みのあとも新しいパスコードで開く(端末に保存されている)', await vis(page, '#recordContent'));
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();
  }
  {
    const { ctx, page } = await load(browser, ROOT, { storage: { nazori_record_passcode: 'abc' } });
    await openSettings(page); await openRecordsFromSettings(page); await keypad(page, '1234');
    check('保存された値が壊れていた場合は、初期値(1234)で開く', await vis(page, '#recordContent'));
    await ctx.close();
  }
  {
    const { ctx, page } = await load(browser, ROOT);
    await openSettings(page); await openRecordsFromSettings(page); await keypad(page, '1234');
    check('未変更の端末では、従来どおり初期値(1234)で開く', await vis(page, '#recordContent'));
    await ctx.close();
  }

  // ════════ 4. 案内文 ════════
  section('4. 案内文(先生モードの「活動記録の見方」)');
  {
    const { ctx, page } = await load(browser, ROOT);
    const txt = await page.evaluate(() => document.body.textContent);
    check('先生モードの案内が新しい入口とパスコードの変更を指す', txt.includes('設定の中の「📋 この教材の きろく」から開きます') && txt.includes('パスコードをかえる'));
    check('古い「活動記録タブはパスコード…で保護」の文が残っていない', !txt.includes('活動記録タブ'));
    await ctx.close();
  }

  // ════════ 5. 変更前との比較 ════════
  if (BASE) {
    section('5. 変更前(基準チェックアウト)との比較');
    const { ctx, page, errs } = await load(browser, BASE);
    await page.locator('.tab[data-tab="record"]').click(); await page.waitForTimeout(300);
    for (const k of '1234') await page.locator(`button[onclick="pcKey('${k}')"]`).click();
    await page.waitForTimeout(500);
    const list = await page.evaluate(() => document.getElementById('recordsList').innerText);
    const count = await page.evaluate(() => document.getElementById('recordCount').innerText);
    check('記録の一覧の文(先生が設定した文字 allChars を含む)が変更前と同じ', list === nowData.list, { base: list.length, now: nowData.list.length });
    check('記録の件数の表示が変更前と同じ', count === nowData.count, { base: count, now: nowData.count });
    const csv = await dl(page, '#exportRecordsBtn');
    check('CSVが変更前と同じ(' + nowData.csv.split('\n').filter(Boolean).length + '行・見出し含む・allChars の列も同じ)', csv === nowData.csv);
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();
  }

  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed' + (BASE ? '' : '  (BASELINE_DIR 未指定: 変更前との比較は省略)'));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
