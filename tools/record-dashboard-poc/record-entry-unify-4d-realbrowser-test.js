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
async function enterPw(page, v) { await page.fill('#teacher-password', v); await page.click('#teacherLoginBtn'); await page.waitForTimeout(250); }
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
    await page.fill('#teacher-password', OLDPW); await page.click('button[onclick="checkTeacherPassword()"]'); await page.waitForTimeout(300);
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
      const rec = document.getElementById('recordViewBtn'), pc = document.getElementById('pwChangeToggle');
      return { last: last && last.id, recText: rec.textContent.trim(), recH: rec.getBoundingClientRect().height, pcText: pc.textContent.trim(), pcH: pc.getBoundingClientRect().height,
        pcBefore: !!(pc.compareDocumentPosition(rec) & Node.DOCUMENT_POSITION_FOLLOWING), recScan: rec.hasAttribute('data-scan'), pcScan: pc.hasAttribute('data-scan'),
        ids: items.map(e => e.id).filter(Boolean), existing: ['toggle-hc', 'toggle-tts', 'toggle-scan'].every(i => !!document.getElementById(i)),
        sizeBtns: s.querySelectorAll('.size-btn').length, inputsInScan: items.some(e => e.tagName === 'INPUT') };
    });
    check('設定の最後の操作が「📋 この教材の きろく」', info.last === 'recordViewBtn' && info.recText === '📋 この教材の きろく', info);
    check('その前に「🔐 パスワードを かえる」がある', info.pcText === '🔐 パスワードを かえる' && info.pcBefore, info);
    check('入口とパスワード変更はどちらも高さ44px以上で走査の印(data-scan)がある', info.recH >= 44 && info.pcH >= 44 && info.recScan && info.pcScan, info);
    check('既存の設定5項目(ハイコントラスト・もじの おおきさ・よみあげ・スイッチスキャン・はやさ)が残っている', info.existing && info.sizeBtns === 7 && !info.inputsInScan, info);
    check('「パスワードを かえる」の入力欄は、閉じているときは見えない', !(await vis(page, '#pwChangeForm')));
    // スキャンの はやさ の「いま選んでいる」表示が、行を足したあとも動く
    await page.click('#scan-speed-row .size-btn:nth-child(1)');
    check('スキャンの はやさ を押すと、その行の選択表示が切り替わる(行を足しても壊れていない)', await page.evaluate(() => { const b = [...document.querySelectorAll('#scan-speed-row .size-btn')]; return b[0].classList.contains('active') && !b[1].classList.contains('active'); }));
    await page.click('#scan-speed-row .size-btn:nth-child(2)');
    // パスワード画面の作り
    await page.click('#recordViewBtn'); await page.waitForTimeout(250);
    const au = await page.evaluate(() => {
      const a = document.getElementById('screen-teacher-auth');
      return { screen: state.screen, title: document.getElementById('authTitle').textContent, text: a.innerText, hasReset: !!a.querySelector('button[onclick*="reset"]'),
        btns: [...a.querySelectorAll('button')].map(b => b.textContent.trim()), inputsScan: [...a.querySelectorAll('input')].some(i => i.hasAttribute('data-scan')) };
    });
    check('入口を押すと、直後にパスワードの画面が出る', au.screen === 'teacher-auth', au);
    check('見出しは「この教材の きろく」', au.title === 'この教材の きろく', au.title);
    check('「🔒 パスワードを 入力してください」と説明文が残っている', au.text.includes('🔒 パスワードを 入力してください') && au.text.includes('学習ログの閲覧・CSV出力は、先生・保護者向けの機能です。'));
    check('パスワード画面に「パスワードを 変更」ボタン(リセット)が無い', !au.hasReset && !au.btns.some(t => t.includes('パスワードを 変更')), au.btns);
    check('注意書きは「忘れた場合は…再設定できます」をやめ、設定の「パスワードを かえる」へ案内する', !au.text.includes('再設定できます') && au.text.includes('このブラウザにのみ 保存されます') && au.text.includes('「パスワードを かえる」') && au.text.includes('簡易ロック'), au.text);
    check('パスワードの入力欄は走査対象にしない(data-scan が無い)', !au.inputsScan);
    check('リセット用の関数も残っていない', await page.evaluate(() => typeof resetTeacherPassword === 'undefined' && typeof window.resetTeacherPassword === 'undefined'));
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();
  }

  // ════════ 2. 照合・再ロック ════════
  section('2. 照合と再ロック: 間違いでは開かず、正しいと開き、設定へ戻ると再びパスワードが要る');
  {
    const { ctx, page, errs } = await load(browser, ROOT, { pw: OLDPW });
    await toSettings(page); await page.click('#recordViewBtn'); await page.waitForTimeout(250);
    await enterPw(page, WRONG);
    check('間違ったパスワードでは「パスワードが ちがいます」と出て、記録は開かない', (await msgOf(page, 'teacher-auth-msg')) === 'パスワードが ちがいます' && (await scr(page)) === 'teacher-auth' && !(await vis(page, '#screen-teacher')));
    await enterPw(page, '');
    check('空の入力では開かず、入力をうながす', (await msgOf(page, 'teacher-auth-msg')) === 'パスワードを 入力してください' && (await scr(page)) === 'teacher-auth');
    await enterPw(page, OLDPW);
    check('正しいパスワードで「学習ログ」が開く', (await scr(page)) === 'teacher' && (await vis(page, '#screen-teacher')) && (await page.evaluate(() => document.querySelector('#screen-teacher h2').textContent)) === '学習ログ');
    check('開いたあと、入力欄は空になる(パスワードを画面に残さない)', (await page.evaluate(() => document.getElementById('teacher-password').value)) === '');
    await page.click('#teacherBackBtn'); await page.waitForTimeout(250);
    check('記録画面の←で、設定画面へ戻り、フォーカスは入口へ戻る', (await scr(page)) === 'settings' && (await activeId(page)) === 'recordViewBtn', [await scr(page), await activeId(page)]);
    await page.click('#recordViewBtn'); await page.waitForTimeout(250);
    check('再び入口を押すと、パスワードの画面が出る(再ロック)', (await scr(page)) === 'teacher-auth' && !(await vis(page, '#screen-teacher')));
    await page.click('#authBackBtn'); await page.waitForTimeout(250);
    check('パスワード画面の←で、設定画面へ戻り、フォーカスは入口へ戻る', (await scr(page)) === 'settings' && (await activeId(page)) === 'recordViewBtn', [await scr(page), await activeId(page)]);
    // 経路: パスワード以外の入口が無い
    await page.evaluate(() => nav('teacher')); await page.waitForTimeout(150);
    check('パスワードを通らずに記録画面へ進もうとしても開かない(nav(\'teacher\'))', (await scr(page)) !== 'teacher' && !(await vis(page, '#screen-teacher')), await scr(page));
    await page.evaluate(() => { nav('teacher-auth'); }); await page.waitForTimeout(100);
    await page.evaluate(() => nav('teacher')); await page.waitForTimeout(150);
    check('パスワード画面から直接 nav(\'teacher\') しても開かない', (await scr(page)) !== 'teacher');
    check('記録画面へ進むコードは、照合が合ったときと初回設定が完了したときだけ', await page.evaluate(() => {
      const src = [checkTeacherPassword, setupTeacherPasswordUI].map(f => f.toString()).join('\n');
      return /teacherUnlocked = true/.test(src) && !/teacherUnlocked = true/.test(openTeacherMode.toString() + backToSettings.toString() + nav.toString());
    }));
    // 記録画面へ進んだあと、ホーム等へ離れて戻っても再ロック
    await openAndLogin(page, OLDPW);
    await page.evaluate(() => nav('home')); await page.waitForTimeout(150);
    await page.evaluate(() => nav('teacher')); await page.waitForTimeout(150);
    check('いったん記録を開いたあと、他の画面へ離れてから記録画面へ直接戻ることもできない', (await scr(page)) !== 'teacher');
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();
  }

  // ════════ 3. 初回設定(2回入力) ════════
  section('3. 初回設定: 保存値が無いと「あたらしい パスワード」「もういちど」の2入力で、一致したときだけ保存して開く');
  {
    const { ctx, page, errs } = await load(browser, ROOT);
    await toSettings(page); await page.click('#recordViewBtn'); await page.waitForTimeout(250);
    check('初回は2つの入力欄と「パスワードを 設定する」が出て、ログインの欄は出ない', (await vis(page, '#teacher-setup-area')) && !(await vis(page, '#teacher-login-area')) && (await page.evaluate(() => document.getElementById('teacherSetupBtn').textContent.trim())) === 'パスワードを 設定する');
    await page.click('#teacherSetupBtn'); await page.waitForTimeout(200);
    check('空の入力では設定されない', (await lsPwd(page)) === null && (await scr(page)) === 'teacher-auth' && (await msgOf(page, 'teacher-auth-msg')) === 'パスワードを 入力してください');
    await page.fill('#teacher-setup-new', NEWPW); await page.click('#teacherSetupBtn'); await page.waitForTimeout(200);
    check('2回目が空のときも設定されない', (await lsPwd(page)) === null && (await scr(page)) === 'teacher-auth');
    await page.fill('#teacher-setup-new2', WRONG); await page.click('#teacherSetupBtn'); await page.waitForTimeout(200);
    check('2回が一致しないと設定されず、「あたらしい パスワードが ちがいます。もういちど 入力してください」と出る', (await lsPwd(page)) === null && (await scr(page)) === 'teacher-auth' && (await msgOf(page, 'teacher-auth-msg')) === 'あたらしい パスワードが ちがいます。もういちど 入力してください');
    await page.fill('#teacher-setup-new2', NEWPW); await page.click('#teacherSetupBtn'); await page.waitForTimeout(250);
    check('一致すると「パスワードを 設定しました」と出て保存される', (await msgOf(page, 'teacher-auth-msg')) === 'パスワードを 設定しました' && (await lsPwd(page)) === NEWPW);
    await page.waitForTimeout(900);
    check('設定できたあと、記録画面が開く', (await scr(page)) === 'teacher' && (await vis(page, '#screen-teacher')));
    await page.click('#teacherBackBtn'); await page.waitForTimeout(250);
    await page.click('#recordViewBtn'); await page.waitForTimeout(250);
    check('設定のあとの2回目からは、ログインの欄が出て、設定の欄は出ない', (await vis(page, '#teacher-login-area')) && !(await vis(page, '#teacher-setup-area')));
    // 途中で離れると、入力は捨てて保存しない
    await ctx.close();
    const c2 = await load(browser, ROOT);
    await toSettings(c2.page); await c2.page.click('#recordViewBtn'); await c2.page.waitForTimeout(250);
    await c2.page.fill('#teacher-setup-new', NEWPW); await c2.page.fill('#teacher-setup-new2', NEWPW);
    await c2.page.click('#authBackBtn'); await c2.page.waitForTimeout(250);
    check('設定する前に←で離れると、保存されず、入力欄も空になる', (await lsPwd(c2.page)) === null && (await c2.page.evaluate(() => document.getElementById('teacher-setup-new').value + document.getElementById('teacher-setup-new2').value)) === '');
    check('ページエラーなし', errs.length === 0 && c2.errs.length === 0, [errs, c2.errs]);
    await c2.ctx.close();
  }

  // ════════ 4. パスワードの変更 ════════
  section('4. パスワードの変更: いまのパスワードを入れてから。設定の中だけ。確定のときだけ保存');
  {
    const { ctx, page, errs } = await load(browser, ROOT, { pw: OLDPW });
    await toSettings(page);
    await page.click('#pwChangeToggle'); await page.waitForTimeout(150);
    check('「🔐 パスワードを かえる」を押すと、3つの入力欄と「かえる」「やめる」が出る', (await vis(page, '#pwChangeCurrent')) && (await vis(page, '#pwChangeNew')) && (await vis(page, '#pwChangeNew2')) && (await page.evaluate(() => [document.getElementById('pwChangeSubmit').textContent.trim(), document.getElementById('pwChangeCancel').textContent.trim()].join('/'))) === 'かえる/やめる');
    check('3つの入力欄の案内が「いまの パスワード」「あたらしい パスワード」「もういちど あたらしい パスワード」', await page.evaluate(() => ['pwChangeCurrent', 'pwChangeNew', 'pwChangeNew2'].map(i => document.getElementById(i).placeholder).join('|')) === 'いまの パスワード|あたらしい パスワード|もういちど あたらしい パスワード');
    check('「かえる」「やめる」は高さ44px以上で走査の印があり、入力欄には走査の印が無い', await page.evaluate(() => ['pwChangeSubmit', 'pwChangeCancel'].every(i => { const b = document.getElementById(i); return b.getBoundingClientRect().height >= 44 && b.hasAttribute('data-scan'); }) && ['pwChangeCurrent', 'pwChangeNew', 'pwChangeNew2'].every(i => !document.getElementById(i).hasAttribute('data-scan'))));
    const set = async (c, a, b) => { await page.fill('#pwChangeCurrent', c); await page.fill('#pwChangeNew', a); await page.fill('#pwChangeNew2', b); };
    await set(WRONG, NEWPW, NEWPW); await page.click('#pwChangeSubmit'); await page.waitForTimeout(150);
    check('いまのパスワードが違うと変わらず、「パスワードが ちがいます」と出る', (await lsPwd(page)) === OLDPW && (await msgOf(page, 'pwChangeMsg')) === 'パスワードが ちがいます');
    await set(OLDPW, NEWPW, WRONG); await page.click('#pwChangeSubmit'); await page.waitForTimeout(150);
    check('新しい2回が一致しないと変わらず、「あたらしい パスワードが ちがいます。もういちど 入力してください」と出る', (await lsPwd(page)) === OLDPW && (await msgOf(page, 'pwChangeMsg')) === 'あたらしい パスワードが ちがいます。もういちど 入力してください');
    await set(OLDPW, '', ''); await page.click('#pwChangeSubmit'); await page.waitForTimeout(150);
    check('新しいパスワードが空のときも変わらない', (await lsPwd(page)) === OLDPW);
    await set(OLDPW, NEWPW, NEWPW); await page.click('#pwChangeCancel'); await page.waitForTimeout(150);
    check('「やめる」を押すと、入力を捨てて閉じ、保存しない', (await lsPwd(page)) === OLDPW && !(await vis(page, '#pwChangeForm')) && (await page.evaluate(() => ['pwChangeCurrent', 'pwChangeNew', 'pwChangeNew2'].every(i => document.getElementById(i).value === ''))));
    await page.click('#pwChangeToggle'); await set(OLDPW, NEWPW, NEWPW);
    await page.evaluate(() => nav('home')); await page.waitForTimeout(150); await toSettings(page);
    check('入力の途中で画面を離れると、入力を捨て、保存しない(戻ると閉じている)', (await lsPwd(page)) === OLDPW && !(await vis(page, '#pwChangeForm')) && (await page.evaluate(() => ['pwChangeCurrent', 'pwChangeNew', 'pwChangeNew2'].every(i => document.getElementById(i).value === ''))));
    // 記録画面・パスワード画面からは変更できない
    await page.click('#recordViewBtn'); await page.waitForTimeout(250);
    check('パスワード画面からは変更できない(変更の入力欄・ボタンが無い)', await page.evaluate(() => { const a = document.getElementById('screen-teacher-auth'); return !a.querySelector('#pwChangeToggle, #pwChangeSubmit, #pwChangeCurrent'); }));
    await page.click('#authBackBtn'); await page.waitForTimeout(200);
    await page.click('#pwChangeToggle'); await set(OLDPW, NEWPW, NEWPW); await page.click('#pwChangeSubmit'); await page.waitForTimeout(200);
    check('正しく変えると「パスワードを かえました」と出て、保存される', (await msgOf(page, 'pwChangeMsg')) === 'パスワードを かえました' && (await lsPwd(page)) === NEWPW);
    check('変えたあと、入力欄は空で閉じている(新しいパスワードを画面に残さない)', !(await vis(page, '#pwChangeForm')) && (await page.evaluate(() => ['pwChangeCurrent', 'pwChangeNew', 'pwChangeNew2'].every(i => document.getElementById(i).value === ''))));
    await page.click('#recordViewBtn'); await page.waitForTimeout(250); await enterPw(page, OLDPW);
    check('変えたあと、古いパスワードでは記録が開かない', (await scr(page)) === 'teacher-auth' && (await msgOf(page, 'teacher-auth-msg')) === 'パスワードが ちがいます');
    await enterPw(page, NEWPW);
    check('変えたあと、新しいパスワードで記録が開く', (await scr(page)) === 'teacher');
    await page.reload(); await page.waitForTimeout(800);
    { const kept = await lsPwd(page); check('再読み込みのあとも、新しいパスワードが保持されている', kept === NEWPW, { kept: kept === null ? null : (kept === OLDPW ? 'OLD' : 'other') }); }
    await openAndLogin(page, OLDPW);
    check('再読み込みのあとも、古いパスワードでは開かない', (await scr(page)) === 'teacher-auth');
    await enterPw(page, NEWPW);
    check('再読み込みのあとも、新しいパスワードで開く', (await scr(page)) === 'teacher');
    check('ページエラーなし', errs.length === 0, errs);
    await ctx.close();

    // 保存がまだ無い端末では変更できない(初回設定へ案内)
    const c2 = await load(browser, ROOT);
    await toSettings(c2.page); await c2.page.click('#pwChangeToggle');
    await c2.page.fill('#pwChangeCurrent', 'x'); await c2.page.fill('#pwChangeNew', NEWPW); await c2.page.fill('#pwChangeNew2', NEWPW);
    await c2.page.click('#pwChangeSubmit'); await c2.page.waitForTimeout(150);
    check('パスワードが未設定の端末では、変更では保存されず、初回設定へ案内する', (await lsPwd(c2.page)) === null && (await msgOf(c2.page, 'pwChangeMsg')).includes('さいしょに 設定'), await msgOf(c2.page, 'pwChangeMsg'));
    await c2.ctx.close();
  }

  // ════════ 5. 既存端末 ════════
  section('5. 既存端末: すでに保存されているパスワード(teacherPwd)がそのまま使える。空は未設定');
  {
    const a = await load(browser, ROOT, { pw: OLDPW });
    await openAndLogin(a.page, OLDPW);
    check('あらかじめ保存したパスワードで、記録が開く', (await scr(a.page)) === 'teacher');
    check('保存値は変更されていない', (await lsPwd(a.page)) === OLDPW);
    await a.ctx.close();
    const b = await load(browser, ROOT, { pw: '' });
    await toSettings(b.page); await b.page.click('#recordViewBtn'); await b.page.waitForTimeout(250);
    check('保存値が空のときは未設定として、初回設定(2入力)から始まる', (await vis(b.page, '#teacher-setup-area')) && !(await vis(b.page, '#teacher-login-area')));
    await b.ctx.close();
  }

  // ════════ 6. パスワードの値が出ない ════════
  section('6. パスワードの値は、記録・CSV・画面に出ない');
  {
    const { ctx, page } = await load(browser, ROOT, { pw: OLDPW });
    await toSettings(page); await page.click('#pwChangeToggle');
    await page.fill('#pwChangeCurrent', OLDPW); await page.fill('#pwChangeNew', NEWPW); await page.fill('#pwChangeNew2', NEWPW);
    await page.click('#pwChangeSubmit'); await page.waitForTimeout(200);
    await openAndLogin(page, NEWPW);
    const csv = await dl(page, 'button[onclick="exportLogCSV()"]');
    const logsRaw = await page.evaluate(() => localStorage.getItem('appLogs'));
    const bodyText = await page.evaluate(() => document.body.innerText);
    const html = await page.evaluate(() => document.documentElement.outerHTML);
    check('CSVにパスワードが含まれない', !csv.includes(OLDPW) && !csv.includes(NEWPW));
    check('記録(appLogs)にパスワードが含まれない', !logsRaw.includes(OLDPW) && !logsRaw.includes(NEWPW));
    check('画面の文字・DOMにパスワードが出ていない', !bodyText.includes(OLDPW) && !bodyText.includes(NEWPW) && !html.includes(OLDPW) && !html.includes(NEWPW));
    check('パスワードの入力欄は type=password', await page.evaluate(() => ['teacher-password', 'teacher-setup-new', 'teacher-setup-new2', 'pwChangeCurrent', 'pwChangeNew', 'pwChangeNew2'].every(i => document.getElementById(i).type === 'password')));
    check('パスワードを外部へ送る通信が無い', await page.evaluate(() => !/fetch\(|XMLHttpRequest|sendBeacon/.test([checkTeacherPassword, setupTeacherPasswordUI, submitPwChange, setTeacherPassword].map(f => f.toString()).join(''))));
    await ctx.close();
  }

  // ════════ 7. 走査候補 ════════
  section('7. スイッチ走査: 候補は表示中の画面の中だけ。入力欄は入らない');
  {
    const { ctx, page } = await load(browser, ROOT, { pw: OLDPW });
    const cand = (sel) => page.evaluate(s => { const sc = document.querySelector(s); return buildScanItems(sc).map(e => e.id || e.getAttribute('aria-label') || e.textContent.trim().slice(0, 12)); }, sel);
    await toSettings(page);
    const st = await page.evaluate(() => { const sc = document.getElementById('screen-settings'); const it = buildScanItems(sc); return { ids: it.map(e => e.id).filter(Boolean), outside: it.filter(e => !sc.contains(e) && !e.classList.contains('scannable')).length, inputs: it.filter(e => e.tagName === 'INPUT').length }; });
    check('設定画面の候補に、入口と「パスワードを かえる」が入り、他の画面の要素は入らない', st.ids.includes('recordViewBtn') && st.ids.includes('pwChangeToggle') && st.outside === 0 && st.inputs === 0, st);
    check('「パスワードを かえる」を開く前は、「かえる」「やめる」は候補に入らない', !st.ids.includes('pwChangeSubmit') && !st.ids.includes('pwChangeCancel'));
    await page.click('#pwChangeToggle'); await page.waitForTimeout(100);
    const st2 = await page.evaluate(() => { const sc = document.getElementById('screen-settings'); const it = buildScanItems(sc); return { ids: it.map(e => e.id).filter(Boolean), inputs: it.filter(e => e.tagName === 'INPUT').length }; });
    check('開くと、候補に「かえる」「やめる」が入り、入力欄は入らない', st2.ids.includes('pwChangeSubmit') && st2.ids.includes('pwChangeCancel') && st2.inputs === 0, st2);
    await page.click('#pwChangeCancel');
    await page.click('#recordViewBtn'); await page.waitForTimeout(250);
    const au = await page.evaluate(() => { const sc = document.getElementById('screen-teacher-auth'); const it = buildScanItems(sc); return { ids: it.map(e => e.id).filter(Boolean), inSettings: it.filter(e => document.getElementById('screen-settings').contains(e)).length, inputs: it.filter(e => e.tagName === 'INPUT').length }; });
    check('パスワード画面の候補は、この画面の「←」「ログイン」だけ(設定の項目は入らず、入力欄も入らない)', au.ids.includes('authBackBtn') && au.ids.includes('teacherLoginBtn') && au.inSettings === 0 && au.inputs === 0, au);
    await enterPw(page, OLDPW);
    const rc = await page.evaluate(() => { const sc = document.getElementById('screen-teacher'); const it = buildScanItems(sc); return { ids: it.map(e => e.id).filter(Boolean), inSettings: it.filter(e => document.getElementById('screen-settings').contains(e) || document.getElementById('screen-teacher-auth').contains(e)).length, n: it.length }; });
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
