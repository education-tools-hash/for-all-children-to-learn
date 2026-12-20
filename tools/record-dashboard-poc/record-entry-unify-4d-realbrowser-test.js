#!/usr/bin/env node
// Phase RECORD-ENTRY-UNIFY-4D — real-browser verification (headless Chromium, file://, synthetic data only).
//   ほうこうとばしょ: 記録の入口をホームの「📊 せんせい モード」カードから「設定の中の📋 この教材の きろく」へ移し、
//   押した直後にパスワードの画面を出す。記録画面から設定へ戻ると再ロック。
//   パスワードの変更は設定の「🔐 パスワードを かえる」(いまのパスワード + 新しい2回)だけ。初回設定も2回入力。リセット(忘れた場合の救済)は無い。
//   記録の一覧文・サマリー・CSVは変更前(BASELINE_DIR 指定時のみ比較)と同じ。
// Automated headless Chromium — NOT an iPad Safari / VoiceOver / switch real-device pass.
// Usage: [BASELINE_DIR=/path/to/old/checkout] node tools/record-dashboard-poc/record-entry-unify-4d-realbrowser-test.js
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..', '..');
const BASE = process.env.BASELINE_DIR || '';
let pass = 0, fail = 0;
function check(l, ok, d) { if (ok) { pass++; console.log('  [OK  ]', l); } else { fail++; console.log('  [FAIL]', l, d !== undefined ? '— ' + JSON.stringify(d).slice(0, 300) : ''); } }
function retired(l) { console.log('  [RETIRED]', l, '(旧パスワードUIの検証。record-lock-1 テストに置き換え。件数に含めない)'); }
function section(t) { console.log('\n=== ' + t + ' ==='); }

// 合成データ(学習者名・学校名・実データは使わない)。パスワードも合成。
const OLDPW = 'oldpw-4821';
const NEWPW = 'newpw-9037';
const WRONG = 'wrong-0000';
const CATS = ['quiz', 'dir', 'compass', 'practice'];
const SEED = Array.from({ length: 24 }, (_, i) => ({
  ts: new Date(Date.UTC(2026, 11, 10, 3, i, 0)).toISOString(),
  tsLocal: '2026/12/10 12:' + String(i).padStart(2, '0') + ':00',
  category: CATS[i % 4], question: 'もんだい' + (i + 1), userAnswer: i % 3 ? 'みぎ' : 'ひだり', correctAnswer: 'みぎ',
  result: i % 3 ? 'correct' : 'wrong', schemaVersion: 1
}));

async function load(browser, dir, opts) {
  opts = opts || {};
  const ctx = await browser.newContext({ viewport: { width: 900, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  page.on('dialog', d => d.dismiss().catch(() => {}));
  // 初期データは「開く → localStorage へ書く → 再読み込み」で入れる。addInitScript で毎回入れると、
  // 負荷のかかった実行で再読み込みのたびに再投入され、変更後の値を古い値で上書きしてしまうことがあった(テスト側の都合)。
  await page.goto('file://' + path.join(dir, 'directions-app.html'));
  await page.waitForTimeout(400);
  await page.evaluate(([seed, pw]) => {
    localStorage.setItem('appLogs', JSON.stringify(seed));
    if (pw !== null) localStorage.setItem('teacherPwd', pw);
  }, [SEED, opts.pw === undefined ? null : opts.pw]);
  await page.reload();
  await page.waitForTimeout(800);
  return { ctx, page, errs };
}
const scr = page => page.evaluate(() => state.screen);
const activeId = page => page.evaluate(() => document.activeElement && document.activeElement.id);
const lsPwd = page => page.evaluate(() => localStorage.getItem('teacherPwd'));
const vis = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none' && !e.hidden && e.getClientRects().length > 0; }, sel);
const msgOf = (page, id) => page.evaluate(i => document.getElementById(i).textContent, id);
async function toSettings(page) { await page.evaluate(() => nav('settings')); await page.waitForTimeout(150); }
// 記録の鍵(RECORD-LOCK-1): 旧パスワード画面は廃止。既存のパスワード(teacherPwd)は共通の鍵画面の文字入力で照合し、
// そのあと出る「鍵の仕組みが かわりました」の案内は Escape(=あとで)で閉じる。
async function enterPw(page, v) {
  await page.waitForSelector('#donomanaRecordLockOverlay input.dml-text', { timeout: 5000 });
  await page.fill('#donomanaRecordLockOverlay input.dml-text', v); await page.keyboard.press('Enter'); await page.waitForTimeout(350);
  if (await page.$('#donomanaRecordLockOverlay')) { await page.keyboard.press('Escape'); await page.waitForTimeout(250); }
}
async function openAndLogin(page, v) { await toSettings(page); await page.click('#recordViewBtn'); await page.waitForTimeout(250); await enterPw(page, v); }
async function dl(page, sel) {
  const [d] = await Promise.all([page.waitForEvent('download'), page.click(sel)]);
  const p = path.join(os.tmpdir(), 'r4d-' + Date.now() + Math.random().toString(16).slice(2) + '.csv');
  await d.saveAs(p); const t = fs.readFileSync(p, 'utf8'); fs.unlinkSync(p); return t;
}
async function snapshot(browser, dir) {
  const { ctx, page } = await load(browser, dir, { pw: OLDPW });
  if (dir !== ROOT || true) {
    // 変更前は ホームの「せんせい モード」カード、変更後は設定の入口から入る。どちらも openTeacherMode() が入口。
    await page.evaluate(() => openTeacherMode()); await page.waitForTimeout(300);
    if (dir === ROOT) { await enterPw(page, OLDPW); }
    else { await page.fill('#teacher-password', OLDPW); await page.click('button[onclick="checkTeacherPassword()"]'); await page.waitForTimeout(300); }
  }
  const s = await page.evaluate(() => ({
    total: document.getElementById('stat-total').textContent, correct: document.getElementById('stat-correct').textContent,
    wrong: document.getElementById('stat-wrong').textContent, rate: document.getElementById('stat-rate').textContent,
    cat: document.getElementById('category-summary').innerText, rows: document.getElementById('log-tbody').innerText,
    rowCount: document.querySelectorAll('#log-tbody tr').length
  }));
  s.csv = await dl(page, 'button[onclick="exportLogCSV()"]');
  await page.click('button[data-filter="wrong"]'); await page.waitForTimeout(150);
  s.wrongRows = await page.evaluate(() => document.getElementById('log-tbody').innerText);
  await ctx.close();
  return s;
}

(async () => {
  const browser = await chromium.launch();

  // ════════ 1. 入口と構造 ════════
  section('1. 入口: ホームの「せんせい モード」カードを外し、設定の最後の操作「📋 この教材の きろく」へ');
  {
    const { ctx, page, errs } = await load(browser, ROOT, { pw: OLDPW });
    const home = await page.evaluate(() => {
      const h = document.getElementById('screen-home');
      return { cardBtn: !!h.querySelector('button[onclick="openTeacherMode()"]'), txt: h.innerText, btns: h.querySelectorAll('button').length };
    });
    check('ホームに「せんせい モード」のカード(openTeacherMode のボタン)が無い', !home.cardBtn, home);
    check('ホームに「せんせい モード」「がくしゅうログ・CSV しゅつりょく」の文字が出ていない', !home.txt.includes('せんせい モード') && !home.txt.includes('CSV しゅつりょく'), home.txt);
    await toSettings(page);
    const info = await page.evaluate(() => {
      const s = document.getElementById('screen-settings');
      const items = buildScanItems(s).filter(e => s.contains(e));
      const last = items[items.length - 1];
      const rec = document.getElementById('recordViewBtn'), pc = document.getElementById('recordLockBtn');
      return { last: last && last.id, recText: rec.textContent.trim(), recH: rec.getBoundingClientRect().height, pcText: pc.textContent.trim(), pcH: pc.getBoundingClientRect().height,
        pcBefore: !!(pc.compareDocumentPosition(rec) & Node.DOCUMENT_POSITION_FOLLOWING), recScan: rec.hasAttribute('data-scan'), pcScan: pc.hasAttribute('data-scan'),
        ids: items.map(e => e.id).filter(Boolean), existing: ['toggle-hc', 'toggle-tts', 'toggle-scan'].every(i => !!document.getElementById(i)),
        sizeBtns: s.querySelectorAll('.size-btn').length, inputsInScan: items.some(e => e.tagName === 'INPUT') };
    });
    check('設定の最後の操作が「📋 この教材の きろく」', info.last === 'recordViewBtn' && info.recText === '📋 この教材の きろく', info);
    check('その前に「🔐 きろくの あんしょうばんごう」がある', info.pcText === '🔐 きろくの あんしょうばんごう' && info.pcBefore, info);
    check('入口と鍵の設定はどちらも高さ44px以上で走査の印(data-scan)がある', info.recH >= 44 && info.pcH >= 44 && info.recScan && info.pcScan, info);
    check('既存の設定5項目(ハイコントラスト・もじの おおきさ・よみあげ・スイッチスキャン・はやさ)が残っている', info.existing && info.sizeBtns === 7 && !info.inputsInScan, info);
    // スキャンの はやさ の「いま選んでいる」表示が、行を足したあとも動く
    await page.click('#scan-speed-row .size-btn:nth-child(1)');
    check('スキャンの はやさ を押すと、その行の選択表示が切り替わる(行を足しても壊れていない)', await page.evaluate(() => { const b = [...document.querySelectorAll('#scan-speed-row .size-btn')]; return b[0].classList.contains('active') && !b[1].classList.contains('active'); }));
    await page.click('#scan-speed-row .size-btn:nth-child(2)');
    retired('パスワード画面の作り(入口直後の画面・見出し・説明文・リセット無し・走査対象外)');
    check('旧パスワード画面(screen-teacher-auth)と旧関数は無くなった', await page.evaluate(() => !document.getElementById('screen-teacher-auth') && typeof checkTeacherPassword === 'undefined' && typeof submitPwChange === 'undefined'));
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();
  }

  // ════════ 2〜5. (廃止) 旧パスワードの照合・初回設定・変更・既存端末 ════════
  // 旧「teacher-auth」画面・初回設定・変更フォームは記録の鍵(RECORD-LOCK-1)で端末共通の鍵に置き換わった。
  // 置き換え後の検証は record-lock-1-realbrowser-test.js の第2〜4・9節。ここでは廃止として数えない。
  section('2〜5. (廃止)旧パスワードの照合・初回設定・変更');
  retired('2. 照合と再ロック(旧パスワード画面)');
  retired('3. 初回設定(あたらしい パスワード/もういちど)');
  retired('4. パスワードの変更(いまのパスワードを入れてから)');
  retired('5. 既存端末(teacherPwd)がそのまま使える → 新方式では「共通の鍵の設定まで、既存のパスワードで開ける」に変わった');
  {
    const { ctx, page } = await load(browser, ROOT, { pw: OLDPW });
    await toSettings(page); await page.click('#recordViewBtn'); await page.waitForTimeout(250);
    check('既存のパスワード(teacherPwd)がある端末では、記録の前に文字入力の鍵画面が出る', await vis(page, '#donomanaRecordLockOverlay input.dml-text') && !(await vis(page, '#screen-teacher.active')));
    await enterPw(page, OLDPW);
    check('既存のパスワードで記録が開く', (await scr(page)) === 'teacher');
    await ctx.close();
  }

  // ════════ 6. パスワードの値が出ない ════════
  section('6. パスワードの値は、記録・CSV・画面に出ない');
  {
    const { ctx, page } = await load(browser, ROOT, { pw: OLDPW });
    await openAndLogin(page, OLDPW);
    const csv = await dl(page, 'button[onclick="exportLogCSV()"]');
    const logsRaw = await page.evaluate(() => localStorage.getItem('appLogs'));
    const bodyText = await page.evaluate(() => document.body.innerText);
    const html = await page.evaluate(() => document.documentElement.outerHTML);
    check('CSVにパスワードが含まれない', !csv.includes(OLDPW) && !csv.includes(NEWPW));
    check('記録(appLogs)にパスワードが含まれない', !logsRaw.includes(OLDPW) && !logsRaw.includes(NEWPW));
    check('画面の文字・DOMにパスワードが出ていない', !bodyText.includes(OLDPW) && !bodyText.includes(NEWPW) && !html.includes(OLDPW) && !html.includes(NEWPW));
    check('鍵画面の文字入力は type=password', await (async () => { await toSettings(page); await page.evaluate(() => { document.querySelector('#donomanaRecordLockOverlay') && donomanaRecordLock.close(); }); await page.click('#recordViewBtn'); await page.waitForTimeout(250); const t = await page.evaluate(() => { const i = document.querySelector('#donomanaRecordLockOverlay input.dml-text'); return !!i && i.type === 'password'; }); await page.evaluate(() => donomanaRecordLock.close()); return t; })());
    await ctx.close();
  }

  // ════════ 7. 走査候補 ════════
  section('7. スイッチ走査: 候補は表示中の画面の中だけ。入力欄は入らない');
  {
    const { ctx, page } = await load(browser, ROOT, { pw: OLDPW });
    const cand = (sel) => page.evaluate(s => { const sc = document.querySelector(s); return buildScanItems(sc).map(e => e.id || e.getAttribute('aria-label') || e.textContent.trim().slice(0, 12)); }, sel);
    await toSettings(page);
    const st = await page.evaluate(() => { const sc = document.getElementById('screen-settings'); const it = buildScanItems(sc); return { ids: it.map(e => e.id).filter(Boolean), outside: it.filter(e => !sc.contains(e) && !e.classList.contains('scannable')).length, inputs: it.filter(e => e.tagName === 'INPUT').length }; });
    check('設定画面の候補に、入口と「きろくの あんしょうばんごう」が入り、他の画面の要素は入らない', st.ids.includes('recordViewBtn') && st.ids.includes('recordLockBtn') && st.outside === 0 && st.inputs === 0, st);
    await page.click('#recordViewBtn'); await page.waitForTimeout(250);
    retired('パスワード画面の候補(旧 authBackBtn/teacherLoginBtn)');
    await enterPw(page, OLDPW);
    const rc = await page.evaluate(() => { const sc = document.getElementById('screen-teacher'); const it = buildScanItems(sc); return { ids: it.map(e => e.id).filter(Boolean), inSettings: it.filter(e => document.getElementById('screen-settings').contains(e)).length, n: it.length }; });
    check('記録画面の候補は、この画面の操作だけ(「←」を含み、設定・パスワード画面の項目は入らない)', rc.ids.includes('teacherBackBtn') && rc.inSettings === 0 && rc.n >= 8, rc);
    await ctx.close();
  }

  // ════════ 8. 変更前との比較 ════════
  section('8. 記録の一覧文・サマリー・CSV・絞り込みは、変更前と同じ');
  if (BASE) {
    const before = await snapshot(browser, BASE);
    const after = await snapshot(browser, ROOT);
    console.log('  rows (before/after):', before.rowCount, after.rowCount, ' csv lines:', before.csv.split('\r\n').length, after.csv.split('\r\n').length);
    check('記録の件数(行数)が24件で、変更前と同じ', before.rowCount === 24 && after.rowCount === 24, [before.rowCount, after.rowCount]);
    check('サマリー(総問題数・正解・不正解・正答率)が変更前と同じ', JSON.stringify([before.total, before.correct, before.wrong, before.rate]) === JSON.stringify([after.total, after.correct, after.wrong, after.rate]), [before, after].map(s => [s.total, s.correct, s.wrong, s.rate]));
    check('カテゴリ別 正答率が変更前と同じ', before.cat === after.cat && before.cat.length > 0);
    check('記録の一覧文が変更前と同じ', before.rows === after.rows && before.rows.length > 0);
    check('「不正解のみ」の絞り込みの結果が変更前と同じ', before.wrongRows === after.wrongRows);
    check('CSVが変更前と同じ', before.csv === after.csv && before.csv.length > 0);
  } else {
    console.log('  (BASELINE_DIR 未指定のため、変更前との比較は行わない)');
  }
  {
    const s = await snapshot(browser, ROOT);
    const lines = s.csv.replace(/^\uFEFF/, '').split('\r\n').filter(Boolean);
    check('CSVの見出しは7列「日付,時刻,カテゴリ,問題,回答,正解,結果」', lines[0] === '日付,時刻,カテゴリ,問題,回答,正解,結果', lines[0]);
    check('CSVは見出し+24行(件数は実行結果)', lines.length === 25, lines.length);
    check('サマリーが「24 / 16 / 8 / 67%」(合成データから導いた値)', JSON.stringify([s.total, s.correct, s.wrong, s.rate]) === JSON.stringify(['24', '16', '8', '67%']), [s.total, s.correct, s.wrong, s.rate]);
  }

  await browser.close();
  console.log('\n' + (pass + fail) + ' checks run, ' + pass + ' passed, ' + fail + ' failed.');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
