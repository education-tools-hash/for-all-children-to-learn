#!/usr/bin/env node
// Phase RECORD-ENTRY-UNIFY-4B — real-browser verification (headless Chromium, file://, synthetic data only).
//   ぼうさいたいけん: 記録の入口を「先生用タブ」から「設定の中の📋 この教材の きろく」へ移し、押した直後にPIN(暗証番号)の画面を出す。
//   暗証番号(初期値1234)を設定で変更できる。変更後は新しい番号で記録が開き、古い番号では開かない。
//   記録の一覧文・CSV・印刷用の表は変更前(BASELINE_DIR 指定時のみ比較)と同じ。
// Automated headless Chromium — NOT an iPad Safari / VoiceOver / switch real-device pass.
// Usage: [BASELINE_DIR=/path/to/old/checkout] node tools/record-dashboard-poc/record-entry-unify-4b-realbrowser-test.js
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

const SENTINEL = 'テストたろう';
const NEWPIN = '7391';
// 記録は既存の形(旧い形も含む)。名前は合成データ。
const SEED = [
  { id: 1, kind: 'taiken', name: SENTINEL, simType: 'quake', correct: 3, total: 5, score: 60, dateStr: '2026/01/01 10:00', timestamp: '2026-01-01T01:00:00.000Z',
    log: [1, 2, 3, 4, 5].map(i => ({ situation: 'Q' + i, chosen: 'x' + i, correct: i <= 3, correctAnswers: ['y'] })) },
  { id: 2, kind: 'quiz', name: '', simType: 'quiz', correct: 2, total: 4, score: 50, dateStr: '2026/01/02 10:00', timestamp: '2026-01-02T01:00:00.000Z',
    log: [1, 2, 3, 4].map(i => ({ situation: 'q' + i, chosen: 'z' + i, correct: i <= 2, correctAnswers: ['y'] })) }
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
        localStorage.setItem('bosai_log', JSON.stringify(seed));
        if (extra) Object.keys(extra).forEach(k => localStorage.setItem(k, extra[k]));
        sessionStorage.setItem('__seeded', '1');
      }
    } catch (e) {}
  }, [SEED, opts.storage || null]);
  await page.goto('file://' + path.join(dir, 'bosai-app.html'));
  await page.waitForTimeout(1500);
  return { ctx, page, errs };
}
async function openSettings(page) {
  await page.click('#donomanaA11yBtn'); await page.waitForTimeout(300);
  await page.click('#donomanaSettingsProxy'); await page.waitForTimeout(600);
}
async function dl(page, sel) {
  const [d] = await Promise.all([page.waitForEvent('download'), page.click(sel)]);
  const p = path.join(os.tmpdir(), 'r4b-' + Date.now() + Math.random().toString(16).slice(2) + '.csv');
  await d.saveAs(p); const t = fs.readFileSync(p, 'utf8'); fs.unlinkSync(p); return t;
}
const vis = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none' && !e.hidden && e.getClientRects().length > 0; }, sel);
const noPrintDate = t => t.replace(/印刷日: [^|]*\|/, '印刷日: (時刻) |'); // 印刷日は実行時刻のため比較から除く
const active = page => page.evaluate(() => document.activeElement && document.activeElement.id);
const lsPin = page => page.evaluate(() => localStorage.getItem('bosai_teacher_pin'));
const locked = page => page.evaluate(() => teacherUnlocked === false && getComputedStyle(document.getElementById('teacher-dash')).display === 'none' && getComputedStyle(document.getElementById('teacher-lock')).display !== 'none');
async function unlock(page, pin) { await page.fill('#pin-input', pin); await page.waitForTimeout(250); }
async function openRecordsFromSettings(page) { await page.click('#recordViewBtn'); await page.waitForTimeout(300); }

(async () => {
  const browser = await chromium.launch();

  // ════════ 1. 入口と構造 ════════
  section('1. 入口: 先生用タブを外し、設定の中の「📋 この教材の きろく」へ');
  {
    const { ctx, page, errs } = await load(browser, ROOT);
    check('先生用タブ(#tab-teacher)と先生用パネル(#panel-teacher)が無い', !(await page.$('#tab-teacher')) && !(await page.$('#panel-teacher')));
    check('子ども用タブ・チェックタブは従来どおり', await page.evaluate(() => [...document.querySelectorAll('.tab-nav [role=tab]')].map(b => b.id).join() === 'tab-learn,tab-simulate,tab-quiz,tab-bag,tab-checklist'));
    check('画面に「きろく」タブの文字が出ていない', await page.evaluate(() => ![...document.querySelectorAll('.tab-btn')].some(b => b.textContent.includes('きろく'))));
    check('左下の「学習のきろく」(#donomanaRecordNavBtn)は残っている', !!(await page.$('#donomanaRecordNavBtn')));
    check('設定を開く前は入口も記録の画面も見えない', !(await vis(page, '#recordViewBtn')) && !(await vis(page, '#records-modal')));
    await openSettings(page);
    check('共通A11yパネルの「詳細設定を開く」から設定が開く', await vis(page, '#settings-modal'));
    const info = await page.evaluate(() => {
      const m = document.getElementById('settings-modal'); const b = document.getElementById('recordViewBtn');
      const all = [...m.querySelectorAll('button')].filter(x => x.getClientRects().length > 0);
      return { inside: m.contains(b), t: b.textContent.trim(), h: b.getBoundingClientRect().height, lastBtn: all[all.length - 1].id,
        pinBefore: !!(document.getElementById('pin-change-toggle').compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) };
    });
    check('入口「📋 この教材の きろく」が設定の中にあり、文言が正しく、高さ44px以上', info.inside && info.t === '📋 この教材の きろく' && info.h >= 44, info);
    check('入口は設定の最後の操作で、暗証番号をかえる より後ろにある', info.lastBtn === 'recordViewBtn' && info.pinBefore, info);
    check('記録の画面は、まだ開いていない', !(await vis(page, '#records-modal')));
    check('スイッチ走査の候補に 記録・設定の中の要素と先生用タブが入らない', await page.evaluate(() => scan.buildScanItems().every(e => !e.closest('#records-modal') && !e.closest('#settings-modal') && e.id !== 'tab-teacher')));
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();
  }

  // ════════ 2. PINの画面と記録 ════════
  section('2. 入口 → PINの画面 → 記録(正しい/間違い/閉じる/再ロック)');
  const dashNow = {};
  {
    const { ctx, page, errs } = await load(browser, ROOT);
    await openSettings(page);
    await openRecordsFromSettings(page);
    check('入口を押すと、記録の画面がPINの画面で開く(記録の中身は出ない)', (await vis(page, '#records-modal')) && (await vis(page, '#teacher-lock')) && !(await vis(page, '#teacher-dash')));
    check('入口の aria-expanded=true・フォーカスはPIN入力へ', await page.evaluate(() => document.getElementById('recordViewBtn').getAttribute('aria-expanded') === 'true') && (await active(page)) === 'pin-input', await active(page));
    check('記録の画面は role=dialog・aria-modal・見出し「📋 この教材の きろく」', await page.evaluate(() => { const m = document.getElementById('records-modal'); return m.getAttribute('role') === 'dialog' && m.getAttribute('aria-modal') === 'true' && document.getElementById(m.getAttribute('aria-labelledby')).textContent.trim() === '📋 この教材の きろく'; }));
    check('PINの画面に初期PIN(1234)の案内が出る(まだ変更していない)', await vis(page, '#pin-hint'));
    await unlock(page, '0000');
    check('間違ったPIN(0000)では記録が開かず、エラーが出て、入力が消える', (await locked(page)) && (await vis(page, '#pin-error')) && (await page.inputValue('#pin-input')) === '');
    await page.waitForTimeout(2200);
    await unlock(page, '999');
    check('3けただけでは何も起きない(記録は開かない)', await locked(page));
    await page.fill('#pin-input', '');
    await unlock(page, '1234');
    check('正しいPIN(1234)で記録(記録の件数・表・CSV・印刷・削除)が開く', (await vis(page, '#teacher-dash')) && (await vis(page, 'button[onclick="exportCSV()"]')) && (await vis(page, 'button[onclick="printReport()"]')) && (await vis(page, 'button[onclick="clearAllRecords()"]')));
    check('記録の件数の表示は実際の件数(2件)', await page.evaluate(() => /2/.test(document.getElementById('record-count-label').textContent)) && (await page.locator('#records-container table tbody tr').count()) >= 2, await page.locator('#records-container table tbody tr').count());
    check('児童の名前の入力欄は記録の画面の中にある(到達経路を保つ)', await page.evaluate(() => document.getElementById('records-modal').contains(document.getElementById('student-name-input'))));
    dashNow.text = await page.evaluate(() => document.getElementById('teacher-dash').innerText);
    dashNow.csv = await dl(page, 'button[onclick="exportCSV()"]');
    await page.evaluate(() => printReport());
    dashNow.print = await page.evaluate(() => { const el = document.getElementById('print-overlay'); const t = el ? el.innerText : ''; if (el) el.remove(); return t; });
    console.log('  dash text length:', dashNow.text.length, ' csv rows:', dashNow.csv.split('\n').filter(Boolean).length, ' print length:', dashNow.print.length);
    // 「とじる」: 閉じてロックし直す
    check('「とじる」の見た目: 全幅・ピル型・淡い背景・44px以上', await page.evaluate(() => { const b = document.getElementById('records-close-btn'); const cs = getComputedStyle(b); const r = b.getBoundingClientRect(); const pr = b.parentElement.getBoundingClientRect(); return b.textContent.trim() === 'とじる' && r.height >= 44 && Math.abs(r.width - (pr.width - 40)) <= 2 && parseFloat(cs.borderTopLeftRadius) >= r.height / 2 - 1 && cs.backgroundColor === 'rgb(246, 249, 250)'; }));
    await page.click('#records-close-btn'); await page.waitForTimeout(300);
    check('「とじる」で記録の画面が閉じ、設定は開いたまま、入口へフォーカスが戻る', !(await vis(page, '#records-modal')) && (await vis(page, '#settings-modal')) && (await active(page)) === 'recordViewBtn', await active(page));
    check('閉じるとロックし直される(記録の中身は見えない)', await locked(page));
    await openRecordsFromSettings(page);
    check('開き直すと、またPINが必要', (await vis(page, '#teacher-lock')) && !(await vis(page, '#teacher-dash')));
    await unlock(page, '1234');
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    check('Escapeで閉じてロックし直し、入口へフォーカスが戻る', !(await vis(page, '#records-modal')) && (await locked(page)) && (await active(page)) === 'recordViewBtn', await active(page));
    await openRecordsFromSettings(page); await unlock(page, '1234');
    await page.click('button[onclick="lockTeacher()"]'); await page.waitForTimeout(300);
    check('既存の「ロック」ボタンでも、閉じてロックし直す', !(await vis(page, '#records-modal')) && (await locked(page)));
    // Tabはこの画面の中だけを回る
    await openRecordsFromSettings(page);
    let inside = true;
    for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); inside = inside && await page.evaluate(() => document.getElementById('records-modal').contains(document.activeElement)); }
    check('Tabは記録の画面の中だけを回る', inside);
    // 設定を閉じたら記録も閉じる
    await unlock(page, '1234');
    await page.evaluate(() => closeSettings()); await page.waitForTimeout(300);
    check('設定を閉じると、記録の画面も閉じてロックし直される', !(await vis(page, '#records-modal')) && !(await vis(page, '#settings-modal')) && (await locked(page)));
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();
  }

  // ════════ 3. 暗証番号の変更 ════════
  section('3. 暗証番号をかえる');
  {
    const { ctx, page, errs } = await load(browser, ROOT);
    check('変更前は端末に暗証番号の保存がない(初期値1234を使う)', (await lsPin(page)) === null);
    await openSettings(page);
    check('「🔐 暗証番号をかえる」は設定の中にあり、最初は入力欄が閉じている', (await vis(page, '#pin-change-toggle')) && !(await vis(page, '#pin-change-form')));
    await page.click('#pin-change-toggle'); await page.waitForTimeout(200);
    check('押すと入力欄が開き、aria-expanded=true・フォーカスは「いまの暗証番号」へ', (await vis(page, '#pin-change-form')) && (await active(page)) === 'pin-change-current' && await page.evaluate(() => document.getElementById('pin-change-toggle').getAttribute('aria-expanded') === 'true'));
    const fill = async (c, n, n2) => { await page.fill('#pin-change-current', c); await page.fill('#pin-change-new', n); await page.fill('#pin-change-new2', n2); await page.click('#pin-change-submit'); await page.waitForTimeout(200); };
    const msg = () => page.evaluate(() => document.getElementById('pin-change-msg').textContent);
    await fill('9999', NEWPIN, NEWPIN);
    check('いまの暗証番号が違うと変更されない(メッセージが出る)', (await lsPin(page)) === null && /いまの暗証番号がちがいます/.test(await msg()), await msg());
    await fill('1234', '12', '12');
    check('新しい暗証番号が4けたの数字でないと変更されない', (await lsPin(page)) === null && /数字4けた/.test(await msg()), await msg());
    await fill('1234', 'abcd', 'abcd');
    check('数字以外(abcd)では変更されない', (await lsPin(page)) === null && /数字4けた/.test(await msg()), await msg());
    await fill('1234', NEWPIN, '0000');
    check('2回の入力が違うと変更されない', (await lsPin(page)) === null && /2かいで/.test(await msg()), await msg());
    check('ここまで失敗しても、いまの暗証番号(1234)で記録が開く', await (async () => { await openRecordsFromSettings(page); await unlock(page, '1234'); const ok = await vis(page, '#teacher-dash'); await page.click('#records-close-btn'); await page.waitForTimeout(250); return ok; })());
    // 途中で閉じても壊れない
    await page.fill('#pin-change-current', '1234'); await page.fill('#pin-change-new', NEWPIN);
    await page.evaluate(() => closeSettings()); await page.waitForTimeout(200);
    check('変更の途中で設定を閉じても、保存はされず(確定時のみ保存)、入力は捨てられる', (await lsPin(page)) === null && await page.evaluate(() => document.getElementById('pin-change-current').value === '' && document.getElementById('pin-change-new').value === '' && document.getElementById('pin-change-form').hidden === true));
    await openSettings(page);
    await page.click('#pin-change-toggle'); await page.waitForTimeout(200);
    check('開き直すと入力欄は空', await page.evaluate(() => ['pin-change-current', 'pin-change-new', 'pin-change-new2'].every(i => document.getElementById(i).value === '')));
    await fill('1234', NEWPIN, NEWPIN);
    check('正しい入力で変更でき、端末(localStorage)に保存される', (await lsPin(page)) === NEWPIN && /暗証番号をかえました/.test(await msg()), await msg());
    check('メッセージに暗証番号の値が出ない・入力欄は空に戻る', !(await msg()).includes(NEWPIN) && await page.evaluate(() => ['pin-change-current', 'pin-change-new', 'pin-change-new2'].every(i => document.getElementById(i).value === '')));
    await openRecordsFromSettings(page);
    check('変更後はPINの画面に初期PIN(1234)の案内が出ない', !(await vis(page, '#pin-hint')));
    await unlock(page, '1234');
    check('古い暗証番号(1234)では記録が開かない', await locked(page));
    await page.waitForTimeout(2200);
    await unlock(page, NEWPIN);
    check('新しい暗証番号で記録が開く', await vis(page, '#teacher-dash'));
    const after = await page.evaluate(() => ({ dash: document.getElementById('records-modal').innerText, whole: document.body.innerText, log: localStorage.getItem('bosai_log') }));
    const csv = await dl(page, 'button[onclick="exportCSV()"]');
    await page.evaluate(() => printReport());
    const prn = await page.evaluate(() => { const el = document.getElementById('print-overlay'); const t = el ? el.innerText : ''; if (el) el.remove(); return t; });
    check('★新しい暗証番号の値が、記録の画面・CSV・印刷・記録データに出ていない', !after.dash.includes(NEWPIN) && !csv.includes(NEWPIN) && !prn.includes(NEWPIN) && !after.log.includes(NEWPIN));
    check('記録データ(bosai_log)は暗証番号の変更で変わっていない', after.log === JSON.stringify(SEED));
    await page.evaluate(() => closeSettings());
    // 再読み込み(同じ端末)でも保持
    await page.reload(); await page.waitForTimeout(1500);
    await openSettings(page); await openRecordsFromSettings(page);
    await unlock(page, NEWPIN);
    check('再読み込みのあとも新しい暗証番号で開く(端末に保存されている)', await vis(page, '#teacher-dash'));
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();
  }
  {
    // 保存値が壊れていたら初期値に戻る
    const { ctx, page } = await load(browser, ROOT, { storage: { bosai_teacher_pin: 'abc' } });
    await openSettings(page); await openRecordsFromSettings(page); await unlock(page, '1234');
    check('保存された値が壊れていた場合は、初期値(1234)で開く', await vis(page, '#teacher-dash'));
    await ctx.close();
  }
  {
    // 未変更の端末では従来どおり1234
    const { ctx, page } = await load(browser, ROOT);
    await openSettings(page); await openRecordsFromSettings(page); await unlock(page, '1234');
    check('未変更の端末では、従来どおり初期値(1234)で開く', await vis(page, '#teacher-dash'));
    await ctx.close();
  }

  // ════════ 4. つかいかたの案内 ════════
  section('4. つかいかたの案内');
  {
    const { ctx, page } = await load(browser, ROOT);
    const txt = await page.evaluate(() => document.getElementById('help-modal').textContent);
    check('記録の案内が新しい入口(設定の「📋 この教材の きろく」)と暗証番号の変更を指す', txt.includes('設定の中の「📋 この教材の きろく」') && txt.includes('暗証番号をかえる'), txt.slice(txt.indexOf('記録は教師専用'), txt.indexOf('記録は教師専用') + 80));
    check('古い「「きろく」タブは教師専用」の文が残っていない', !txt.includes('「きろく」タブ'));
    await ctx.close();
  }

  // ════════ 5. 変更前との比較 ════════
  if (BASE) {
    section('5. 変更前(基準チェックアウト)との比較');
    const { ctx, page, errs } = await load(browser, BASE);
    await page.evaluate(() => switchTab('teacher'));
    await page.fill('#pin-input', '1234'); await page.waitForTimeout(300);
    const text = await page.evaluate(() => document.getElementById('teacher-dash').innerText);
    check('記録の画面の文(件数・集計・表)が変更前と同じ', text === dashNow.text, { base: text.length, now: dashNow.text.length });
    const csv = await dl(page, 'button[onclick="exportCSV()"]');
    check('CSVが変更前と同じ(' + dashNow.csv.split('\n').filter(Boolean).length + '行・見出し含む・「なまえ」列も同じ)', csv === dashNow.csv);
    await page.evaluate(() => printReport());
    const prn = await page.evaluate(() => { const el = document.getElementById('print-overlay'); const t = el ? el.innerText : ''; if (el) el.remove(); return t; });
    check('印刷用の表が変更前と同じ(印刷日の時刻だけを除く)', noPrintDate(prn) === noPrintDate(dashNow.print), { base: prn.length, now: dashNow.print.length });
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();
  }

  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed' + (BASE ? '' : '  (BASELINE_DIR 未指定: 変更前との比較は省略)'));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
