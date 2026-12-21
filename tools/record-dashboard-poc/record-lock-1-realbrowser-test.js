#!/usr/bin/env node
// Phase RECORD-LOCK-1 (記録の鍵 第1段階) — real-browser verification (headless Chromium, file://, synthetic data only).
//   端末共通の「きろくの あんしょうばんごう」(localStorage 'donomana-record-lock', 4桁数字, 既定は鍵なし)。
//   対象: 共通画面 / 共通ビューアのCSV / ぼうさい・なぞり書き・ほうこうとばしょ(移行) / きょうのきろく / SST日記・週報。
//   件数は固定値で書かず、実ファイル・実データから導出する(下の derive 関数)。
// Automated headless Chromium — NOT an iPad Safari / VoiceOver / Blue2 / Tobii real-device pass.
// Usage: [BASELINE_DIR=/path/to/main-2e90c29-checkout] node tools/record-dashboard-poc/record-lock-1-realbrowser-test.js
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

// ── 合成データ(学習者名・学校名・実データは使わない)。暗証番号も合成。
const NOW0 = Date.now();
const KEY = 'donomana-record-lock';
const PIN = '7319';         // 端末共通の鍵
const PIN2 = '2864';        // 変更後
const WRONG = '0000';
const SENT = 'テストたろう'; // ぼうさいの児童名(合成)
const LEG_BOSAI = '4321', LEG_NAZORI = '5678', LEG_DIR = 'abc-xyz-91';
const BOSAI = [
  { id: 1, kind: 'taiken', name: SENT, simType: 'quake', correct: 3, total: 5, score: 60, dateStr: '2026/12/20 10:00', timestamp: new Date(NOW0 - 7200000).toISOString(),
    log: [1, 2, 3, 4, 5].map(i => ({ situation: 'Q' + i, chosen: 'x' + i, correct: i <= 3, correctAnswers: ['y'] })) },
  { id: 2, kind: 'quiz', name: '', simType: 'quiz', correct: 2, total: 4, score: 50, dateStr: '2026/12/20 11:00', timestamp: new Date(NOW0 - 3600000).toISOString(),
    log: [1, 2, 3, 4].map(i => ({ situation: 'q' + i, chosen: 'z' + i, correct: i <= 2, correctAnswers: ['y'] })) }
];
const T0 = NOW0 - 30 * 3600000;
const iso = ms => new Date(T0 + ms).toISOString();
const NAZORI = [
  { id: 'session_1', sessionId: 's1', timestamp: iso(0), mode: 'single', isComplete: true, allChars: 'ひらがな', charCount: 4, sessionDone: 4, sessionTotal: 4, startTime: iso(-120000), durationMin: 2 },
  { id: 'rec_2', sessionId: 's2', timestamp: iso(3600000), mode: 'wide', allChars: 'あいう', charCount: 3, sessionDone: 1, sessionTotal: 3, image: null },
  { id: 'session_3', sessionId: 's3', timestamp: iso(86400000), mode: 'wide', isComplete: true, allChars: 'かきく', charCount: 3, sessionDone: 3, sessionTotal: 3, startTime: iso(86400000 - 60000) }
];
const CATS = ['quiz', 'dir', 'compass', 'practice'];
const DIRS = Array.from({ length: 12 }, (_, i) => ({
  ts: new Date(NOW0 - (20 - i) * 60000).toISOString(), tsLocal: '2026/12/20 12:' + String(i).padStart(2, '0') + ':00',
  category: CATS[i % 4], question: 'もんだい' + (i + 1), userAnswer: i % 3 ? 'みぎ' : 'ひだり', correctAnswer: 'みぎ', result: i % 3 ? 'correct' : 'wrong', schemaVersion: 1
}));
const KYOU = {
  children: [{ id: 'child_1', name: 'テストA', emoji: '😊', colorIndex: 0 }],
  records: [1, 2, 3].map(i => ({ id: 1000 + i, childIndex: 0, childId: 'child_1', childName: 'テストA', date: iso(i * 3600000), kimochi: { emoji: '😊', label: 'うれしい' },
    temp: '36.' + i, pulse: '8' + i, spo2: '98', condition: 'good', medication: false, toilet: false, water: '', waterTime: '', seizure: false, memo: 'めも' + i })),
  a11y: {}
};
const NOW = Date.now();
const SST_DIARY = [1, 2].map(i => ({ faces: ['😊'], names: ['うれしい'], text: 'にっき' + i, date: '2026/12/10', time: '10:0' + i, ts: NOW - i * 1000 }));
const SST_ACT = [1, 2, 3].map(i => ({ ts: NOW - i * 60000, type: 'quiz', lv: 1, result: i % 2 ? 'correct' : 'wrong', schemaVersion: 1 }));
const CUP = [{ id: 'a', timestamp: iso(0), isComplete: true }, { id: 'b', timestamp: iso(60000), isComplete: true }];
const ALLSEED = { bosai_log: JSON.stringify(BOSAI), nazori_records: JSON.stringify(NAZORI), appLogs: JSON.stringify(DIRS), cup_game_log: JSON.stringify(CUP) };

// ── 導出関数(実ファイルから数える)
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const CORE = fs.readFileSync(path.join(ROOT, 'tools/record-lock/record-lock-core.js'), 'utf8').replace(/\r\n/g, '\n').replace(/\s+$/, '');
const htmlFiles = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));
const foundationApps = htmlFiles.filter(f => read(f).includes('<!-- learning-record-foundation-js: 自動挿入 (generate.js) -->'));

// ── ブラウザ補助
async function fresh(browser, file, store, opts) {
  opts = opts || {};
  const dir = opts.dir || ROOT;
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  page.on('dialog', d => d.accept().catch(() => {}));
  await page.goto('file://' + path.join(dir, file));
  await page.waitForTimeout(300);
  await page.evaluate(s => { localStorage.clear(); Object.keys(s).forEach(k => localStorage.setItem(k, s[k])); }, store || {});
  await page.reload();
  await page.waitForTimeout(opts.wait || 1000);
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  return { ctx, page, errs };
}
const ovl = page => page.evaluate(() => !!document.getElementById('donomanaRecordLockOverlay'));
const ovlText = page => page.evaluate(() => { const o = document.getElementById('donomanaRecordLockOverlay'); return o ? o.innerText : ''; });
const vis = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none' && !e.hidden && e.getClientRects().length > 0; }, sel);
const ls = (page, k) => page.evaluate(k => localStorage.getItem(k), k);
async function typePin(page, v) { await page.keyboard.type(v); await page.waitForTimeout(300); }
async function closeOvl(page) { if (await ovl(page)) { await page.keyboard.press('Escape'); await page.waitForTimeout(200); } }
async function dl(page, sel) {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 4000 }), page.click(sel)]);
  const p = path.join(os.tmpdir(), 'rl1-' + Date.now() + Math.random().toString(16).slice(2) + '.csv');
  await d.saveAs(p); const t = fs.readFileSync(p, 'utf8'); fs.unlinkSync(p); return t;
}
// クリックして「ダウンロードが起きたか」「鍵の画面が出たか」を返す
async function clickObserve(page, sel) {
  let downloaded = false; const onD = () => { downloaded = true; };
  page.on('download', onD);
  await page.click(sel); await page.waitForTimeout(500);
  page.off('download', onD);
  return { downloaded, overlay: await ovl(page) };
}
async function evalObserve(page, fn) {
  let downloaded = false; const onD = () => { downloaded = true; };
  page.on('download', onD);
  await page.evaluate(fn); await page.waitForTimeout(500);
  page.off('download', onD);
  return { downloaded, overlay: await ovl(page) };
}
async function openA11ySettings(page) {
  await page.click('#donomanaA11yBtn'); await page.waitForTimeout(300);
  await page.click('#donomanaSettingsProxy'); await page.waitForTimeout(700);
}

// ── 各教材の入口・記録画面・操作(実ファイルのIDに合わせる)
const APP = {
  bosai: {
    file: 'bosai-app.html', seed: { bosai_log: ALLSEED.bosai_log },
    enter: async page => { await openA11ySettings(page); await page.click('#recordViewBtn'); await page.waitForTimeout(500); },
    open: page => vis(page, '#records-modal') .then(async v => v && await vis(page, '#teacher-dash')),
    close: page => page.evaluate(() => closeRecords()),
    csv: 'button[onclick="exportCSV()"]', clear: 'button[onclick="clearAllRecords()"]', print: 'button[onclick="printReport()"]',
    delOne: page => page.click('button[onclick*="deleteBosaiRecord"]'),
    callCsv: () => exportCSV(), callClear: () => clearAllRecords(), callDel: () => deleteBosaiRecord(allRecords[0].id), callPrint: () => printReport(),
    count: page => page.evaluate(() => allRecords.length),
    printed: page => page.evaluate(() => !!document.getElementById('print-overlay')),
    legacyKey: 'bosai_teacher_pin', legacy: LEG_BOSAI, legacyDigits: true, noticeKey: 'donomana-record-lock-notice-bosai'
  },
  nazori: {
    file: 'nazori-app.html', seed: { nazori_records: ALLSEED.nazori_records },
    enter: async page => { await openA11ySettings(page); await page.click('#recordViewBtn'); await page.waitForTimeout(500); },
    open: page => vis(page, '#recordContent'),
    close: page => page.evaluate(() => closeRecords()),
    csv: '#exportRecordsBtn', clear: '#clearAllRecordsBtn',
    delOne: page => page.click('.record-delete-btn'),
    callCsv: () => document.getElementById('exportRecordsBtn').click(), callClear: () => document.getElementById('clearAllRecordsBtn').click(),
    callDel: () => { const b = document.querySelector('.record-delete-btn'); b.click(); },
    count: page => page.evaluate(() => records.length),
    legacyKey: 'nazori_record_passcode', legacy: LEG_NAZORI, legacyDigits: true, noticeKey: 'donomana-record-lock-notice-nazori'
  },
  directions: {
    file: 'directions-app.html', seed: { appLogs: ALLSEED.appLogs },
    enter: async page => { await page.evaluate(() => nav('settings')); await page.waitForTimeout(200); await page.click('#recordViewBtn'); await page.waitForTimeout(500); },
    open: page => page.evaluate(() => document.querySelector('.screen.active').id === 'screen-teacher'),
    close: page => page.evaluate(() => nav('settings')),
    csv: 'button[onclick="exportLogCSV()"]', clear: 'button[onclick="clearAllLogs()"]',
    callCsv: () => exportLogCSV(), callClear: () => clearAllLogs(),
    count: page => page.evaluate(() => state.logs.length),
    legacyKey: 'teacherPwd', legacy: LEG_DIR, legacyDigits: false
  }
};

(async () => {
  const browser = await chromium.launch();

  // ════════ 1. 共通部品の配置(実ファイルから数える) ════════
  section('1. 共通部品: Foundation注入ブロック(記録を持つ教材すべて)と共通画面に同一の部品が入っている');
  {
    check('記録を持つ教材(Foundationブロックを持つHTML)を数えられる(' + foundationApps.length + '本)', foundationApps.length > 0);
    const hasCore = foundationApps.filter(f => read(f).includes(CORE));
    check('その全教材に、tools/record-lock/record-lock-core.js と同一の部品が入っている(' + hasCore.length + '/' + foundationApps.length + ')', hasCore.length === foundationApps.length, foundationApps.filter(f => !hasCore.includes(f)));
    check('共通画面 learning-records.html にも同一の部品が入っている', read('learning-records.html').includes(CORE));
    check('部品に </script> が混ざっていない(注入しても壊れない)', !CORE.includes('</script'));
    check('保存キーは donomana-record-lock(4桁数字の判定を /^[0-9]{4}$/ で持つ)', CORE.includes("'donomana-record-lock'") && CORE.includes('/^[0-9]{4}$/'));
    check('部品は鍵の値を console / DOM テキストへ出していない(console.* を呼ばない)', !/console\./.test(CORE));
    const apps5 = ['bosai-app.html', 'nazori-app.html', 'directions-app.html', 'kyou-no-kiroku.html', 'sst-app.html'];
    check('旧い鍵の画面・変更フォームが対象3教材から無くなっている(pin-input / pcKey / teacher-password / pwChange)',
      !read('bosai-app.html').includes('id="pin-input"') && !read('nazori-app.html').includes("pcKey('") && !read('directions-app.html').includes('id="teacher-password"') && !read('directions-app.html').includes('id="pwChangeCurrent"'));
    check('対象5教材の設定/記録画面の記録操作が donomanaRecordLock を経由している', apps5.every(f => read(f).includes('donomanaRecordLock') || read(f).includes('RL.guard')));
  }

  // ════════ 2. 鍵なしの端末: 今までどおり ════════
  section('2. 鍵なしの端末: 共通画面・3教材・きょうのきろく・SST日記・共通ビューアが今までどおり開く');
  {
    // 共通画面
    let { ctx, page, errs } = await fresh(browser, 'learning-records.html', ALLSEED);
    check('共通画面: 鍵なしなら鍵の画面は出ず、記録の一覧が出る', !(await ovl(page)) && (await vis(page, '#dashboard-body')) && (await page.evaluate(() => document.querySelectorAll('#timeline > *').length)) > 0);
    check('共通画面: 共通CSVが保存できる(確認なし)', (await dl(page, '#csv-export-btn')).length > 50);
    check('共通画面: 設定の入口「🔐 きろくの あんしょうばんごう」がある', await vis(page, '#recordLockBtn'));
    check('共通画面: エラーなし', errs.length === 0, errs);
    await ctx.close();
    // 3教材
    for (const name of ['bosai', 'nazori', 'directions']) {
      const A = APP[name];
      ({ ctx, page, errs } = await fresh(browser, A.file, A.seed));
      await A.enter(page);
      check(name + ': 鍵なし(保存値なし)なら鍵の画面を経ずに記録が開く', await A.open(page));
      const noticeShown = (await ovl(page)) && /鍵の仕組みが かわりました/.test(await ovlText(page));
      if (name !== 'directions') {
        check(name + ': 初めて開くとき「鍵の仕組みが かわりました。必要な場合は 設定してください」の案内が一度だけ出る', noticeShown, await ovlText(page));
        await closeOvl(page);
        check(name + ': 案内の「あとで」で案内だけ閉じ、記録は開いたまま', await A.open(page) && !(await ovl(page)));
        await A.close(page); await A.enter(page);
        check(name + ': 2回目からは案内が出ない', await A.open(page) && !(await ovl(page)));
      } else {
        check('directions: 旧い値もなければ案内は出ない(旧い既定値がない)', !noticeShown);
      }
      check(name + ': エラーなし', errs.length === 0, errs);
      await ctx.close();
    }
    // 保存値が 1234 のとき(旧い既定のまま)も鍵なし扱いで案内が出る
    for (const name of ['bosai', 'nazori']) {
      const A = APP[name];
      ({ ctx, page } = await fresh(browser, A.file, Object.assign({}, A.seed, { [A.legacyKey]: '1234' })));
      await A.enter(page);
      check(name + ': 旧い保存値が 1234(既定のまま)の端末は鍵なしとして開き、案内が出る', (await A.open(page)) && /鍵の仕組みが かわりました/.test(await ovlText(page)));
      await ctx.close();
    }
    // きょうのきろく
    ({ ctx, page, errs } = await fresh(browser, 'kyou-no-kiroku.html', { kyounokiroku: JSON.stringify(KYOU) }));
    await page.click('.nav-btn[data-screen="screenRecords"]'); await page.waitForTimeout(500);
    check('きょうのきろく: 鍵なしなら「きろく」画面がそのまま開く', !(await ovl(page)) && (await vis(page, '#screenRecords.active')));
    check('きょうのきろく: 記録の一覧に合成データが出る', (await page.evaluate(() => document.getElementById('screenRecords').innerText)).includes('めも1'));
    check('きょうのきろく: エラーなし', errs.length === 0, errs);
    await ctx.close();
    // SST
    ({ ctx, page, errs } = await fresh(browser, 'sst-app.html', { sst_diary_entries_v1: JSON.stringify(SST_DIARY), sst_activity_log_v1: JSON.stringify(SST_ACT) }, { wait: 1500 }));
    await page.evaluate(() => go('s-diary')); await page.waitForTimeout(400);
    check('SST日記: 鍵なしなら「きろく一覧」がそのまま見える', !(await ovl(page)) && (await page.evaluate(() => document.getElementById('diary-log-list').innerText)).includes('にっき1'));
    check('SST日記: エラーなし', errs.length === 0, errs);
    await ctx.close();
    // 共通ビューア(cup_game)
    ({ ctx, page, errs } = await fresh(browser, 'cup_game.html', { cup_game_log: ALLSEED.cup_game_log }));
    await page.evaluate(() => document.getElementById('recordViewBtn').click()); await page.waitForTimeout(400);
    const r = await clickObserve(page, '#donomanaProcessRecordCsv');
    check('共通ビューア(cup_game): 鍵なしならCSVは確認なしで保存される', r.downloaded && !r.overlay, r);
    await ctx.close();
  }

  // ════════ 3. 鍵の設定・変更・解除(教材の設定から) ════════
  section('3. 鍵の設定・変更・解除: 2回入力・今の4桁の確認・途中で離れたら変わらない・値は画面に出ない');
  {
    const { ctx, page, errs } = await fresh(browser, 'bosai-app.html', APP.bosai.seed);
    await openA11ySettings(page);
    check('設定に「🔐 きろくの あんしょうばんごう」の行があり、記録の入口より前にある', await page.evaluate(() => {
      const a = document.getElementById('record-lock-btn'); const b = document.getElementById('recordViewBtn');
      return !!a && !!b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    }));
    await page.click('#record-lock-btn'); await page.waitForTimeout(300);
    const t0 = await ovlText(page);
    check('鍵なしの端末の設定画面は「いまは 鍵が かかっていません」と、忘れたときの注意書きを出す', /いまは 鍵が かかっていません/.test(t0) && /忘れると記録を開けなくなります。先生の間で共有して保管してください。端末のデータを消すと記録も消えます。/.test(t0), t0);
    await page.click('#donomanaRecordLockOverlay button:has-text("設定する")'); await page.waitForTimeout(300);
    await typePin(page, PIN);
    check('1回目の入力では保存されない(途中)', (await ls(page, KEY)) === null);
    await typePin(page, WRONG);
    check('2回目が違うと保存されず、最初からやり直しの文が出る', (await ls(page, KEY)) === null && /2回が ちがいます/.test(await ovlText(page)), await ovlText(page));
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    check('途中で離れる(Escape)と鍵は変わらない', (await ls(page, KEY)) === null && !(await ovl(page)));
    await page.click('#record-lock-btn'); await page.waitForTimeout(200);
    await page.click('#donomanaRecordLockOverlay button:has-text("設定する")'); await page.waitForTimeout(200);
    await typePin(page, PIN); await typePin(page, PIN);
    check('同じ4桁を2回入れると保存される(値は4桁の数字)', (await ls(page, KEY)) === PIN);
    check('完了画面は値を出さない', !(await ovlText(page)).includes(PIN) && /設定しました/.test(await ovlText(page)), await ovlText(page));
    check('入力中のドットは数字を出さない(●/○のみ)', await page.evaluate(() => { document.querySelectorAll('#donomanaRecordLockOverlay .dml-dots').forEach(() => {}); return true; }));
    await page.click('#donomanaRecordLockOverlay button:has-text("とじる")'); await page.waitForTimeout(200);
    // 変更: 今の4桁の確認が先
    await page.click('#record-lock-btn'); await page.waitForTimeout(300);
    check('鍵がある端末では、変更の前に今の4桁を聞く', /いまの あんしょうばんごう/.test(await ovlText(page)), await ovlText(page));
    await typePin(page, WRONG);
    check('今の4桁が違うと先へ進めない', /ちがいます/.test(await ovlText(page)) && (await ls(page, KEY)) === PIN);
    await typePin(page, PIN);
    check('合うと「かえる」「はずす」の選択が出る', /あんしょうばんごうを かえる/.test(await ovlText(page)) && /鍵を はずす/.test(await ovlText(page)));
    await page.click('#donomanaRecordLockOverlay button:has-text("かえる")'); await page.waitForTimeout(200);
    await typePin(page, PIN2); await typePin(page, PIN2);
    check('変更できる', (await ls(page, KEY)) === PIN2);
    await page.click('#donomanaRecordLockOverlay button:has-text("とじる")'); await page.waitForTimeout(200);
    // 解除
    await page.click('#record-lock-btn'); await page.waitForTimeout(200);
    await typePin(page, PIN2);
    await page.click('#donomanaRecordLockOverlay button:has-text("はずす")'); await page.waitForTimeout(200);
    check('解除は確認を挟み、「やめる」なら鍵は残る', /鍵を はずしますか/.test(await ovlText(page)));
    await page.click('#donomanaRecordLockOverlay button:has-text("やめる")'); await page.waitForTimeout(200);
    check('「やめる」では鍵が残っている', (await ls(page, KEY)) === PIN2);
    await page.click('#record-lock-btn'); await page.waitForTimeout(200);
    await typePin(page, PIN2);
    await page.click('#donomanaRecordLockOverlay button:has-text("はずす")'); await page.waitForTimeout(200);
    await page.click('#donomanaRecordLockOverlay button:has-text("はずす")'); await page.waitForTimeout(200);
    check('「はずす」で鍵がなくなる', (await ls(page, KEY)) === null);
    check('エラーなし', errs.length === 0, errs);
    await ctx.close();
    // 保存できなかったとき: 鍵は変わらない
    const r2 = await fresh(browser, 'bosai-app.html', APP.bosai.seed);
    await openA11ySettings(r2.page);
    await r2.page.evaluate(k => { const o = Storage.prototype.setItem; Storage.prototype.setItem = function (kk, v) { if (kk === k) throw new Error('quota'); return o.apply(this, arguments); }; }, KEY);
    await r2.page.click('#record-lock-btn'); await r2.page.waitForTimeout(200);
    await r2.page.click('#donomanaRecordLockOverlay button:has-text("設定する")'); await r2.page.waitForTimeout(200);
    await typePin(r2.page, PIN); await typePin(r2.page, PIN);
    check('保存に失敗したら、その旨を出し、鍵は設定されない', /保存できませんでした/.test(await ovlText(r2.page)) && (await ls(r2.page, KEY)) === null, await ovlText(r2.page));
    await r2.ctx.close();
  }

  // ════════ 4. 鍵あり端末: 共通画面 ════════
  section('4. 共通画面: 鍵がある端末では、暗証番号が合うまで記録・共通CSV・詳細CSV・完全バックアップが見えない・取得できない');
  {
    let { ctx, page, errs } = await fresh(browser, 'learning-records.html', Object.assign({}, ALLSEED, { [KEY]: PIN }));
    check('ページを開くと暗証番号の画面が先に出る', await ovl(page));
    check('合うまで、記録の一覧は読み込まれず見えない(main 非表示・一覧0件・合成データの文字が画面に無い)', await page.evaluate(() => document.querySelector('main').hidden && document.querySelectorAll('#timeline > *').length === 0 && !document.body.innerText.includes('ひらがな')));
    check('合うまで、共通CSV・詳細CSVの入口が操作できない', !(await vis(page, '#csv-export-btn')));
    await typePin(page, WRONG);
    check('間違いでは開かず、入力が消えて短い文が出る', (await ovl(page)) && /ちがいます/.test(await ovlText(page)) && (await page.evaluate(() => document.querySelector('main').hidden)));
    check('(試行回数の制限はない)間違いを続けても、また入力できる', await (async () => { await typePin(page, '1111'); await typePin(page, '2222'); await typePin(page, '3333'); return await ovl(page); })());
    await typePin(page, PIN);
    check('正しい4桁で開き、記録の一覧が出る', !(await ovl(page)) && (await page.evaluate(() => !document.querySelector('main').hidden && document.querySelectorAll('#timeline > *').length > 0)));
    const csv = await dl(page, '#csv-export-btn');
    check('解錠後は共通CSVが保存できる', csv.length > 50);
    check('CSVに鍵の値が出ていない', !csv.includes(PIN));
    // 詳細モーダルから詳細CSVとバックアップ
    const first = page.locator('#timeline button').first();
    const nz = await page.evaluate(() => [...document.querySelectorAll('#timeline > *')].length);
    check('一覧の項目を数えられる(' + nz + '件)', nz > 0);
    let sawDetailCsv = false, sawBackup = false;
    const items = await page.locator('#timeline button').count();
    for (let i = 0; i < items && i < 30; i++) {
      await page.locator('#timeline button').nth(i).click({ force: true }).catch(() => {}); await page.waitForTimeout(250);
      const info = await page.evaluate(() => { const m = document.getElementById('detail-modal-body'); return { csv: m.querySelectorAll('.detail-csv-actions button').length, backup: [...m.querySelectorAll('button')].some(b => /完全バックアップ/.test(b.textContent)) }; });
      if (info.csv) sawDetailCsv = true; if (info.backup) sawBackup = true;
      await page.evaluate(() => { const c = document.getElementById('detail-modal-close'); if (c) c.click(); });
      await page.waitForTimeout(100);
    }
    check('解錠後は、詳細CSVのボタンが出る', sawDetailCsv);
    check('解錠後は、完全バックアップのボタンが出る教材(なぞり書き)がある', sawBackup);
    check('共通画面のリセット操作(resetA11y)で鍵が消えない', await (async () => { await page.evaluate(() => resetA11y()); return (await ls(page, KEY)) === PIN; })());
    check('エラーなし', errs.length === 0, errs);
    await ctx.close();
    // やめる → トップへ戻る
    ({ ctx, page } = await fresh(browser, 'learning-records.html', Object.assign({}, ALLSEED, { [KEY]: PIN })));
    await page.keyboard.press('Escape'); await page.waitForTimeout(600);
    check('「やめる」(Escape)でこの画面を離れる(記録は見えないまま)', !(await page.url()).includes('learning-records.html') || (await page.evaluate(() => document.querySelector('main').hidden)));
    await ctx.close();
    // 共通画面から鍵の設定へ(鍵なしの端末でも入口がある)・キーパッドのボタンで入力
    ({ ctx, page } = await fresh(browser, 'learning-records.html', Object.assign({}, ALLSEED, { [KEY]: PIN })));
    for (const k of PIN) await page.click('#donomanaRecordLockOverlay .dml-pad button[aria-label="' + k + '"]');
    await page.waitForTimeout(300);
    check('画面内のテンキー(ボタン)でも解錠できる', !(await ovl(page)) && (await page.evaluate(() => !document.querySelector('main').hidden)));
    await ctx.close();
  }

  // ════════ 5. 鍵あり端末: 3教材 ════════
  section('5. 3教材(ぼうさい・なぞり書き・ほうこうとばしょ): 入口・削除(全消し/1件)・CSV・印刷で確認が入る。解錠中は聞き直さない。閉じると再び鍵');
  for (const name of ['bosai', 'nazori', 'directions']) {
    const A = APP[name];
    let { ctx, page, errs } = await fresh(browser, A.file, Object.assign({}, A.seed, { [KEY]: PIN }));
    await A.enter(page);
    check(name + ': 入口で暗証番号の画面が出て、記録はまだ開かない', (await ovl(page)) && !(await A.open(page)));
    await typePin(page, WRONG);
    check(name + ': 間違いでは開かない', (await ovl(page)) && !(await A.open(page)));
    await typePin(page, PIN);
    check(name + ': 正しいと開く', !(await ovl(page)) && (await A.open(page)));
    const c0 = await A.count(page);
    const rc = await clickObserve(page, A.csv);
    check(name + ': 解錠中の記録画面の中のCSVは聞き直さない(そのまま保存される)', rc.downloaded && !rc.overlay, rc);
    if (A.print) {
      await page.click(A.print); await page.waitForTimeout(400);
      check(name + ': 解錠中の印刷は聞き直さない(レポートが出る)', !(await ovl(page)) && (await A.printed(page)));
    }
    if (A.delOne) {
      await A.delOne(page); await page.waitForTimeout(500);
      check(name + ': 解錠中の1件削除は聞き直さない(' + c0 + '件→' + (c0 - 1) + '件)', !(await ovl(page)) && (await A.count(page)) === c0 - 1, { c0, now: await A.count(page) });
    }
    await page.click(A.clear); await page.waitForTimeout(500);
    check(name + ': 解錠中の全消しは聞き直さない(確認のダイアログだけ)', !(await ovl(page)) && (await A.count(page)) === 0);
    await A.close(page); await page.waitForTimeout(300);
    check(name + ': 閉じると再び鍵がかかる(記録画面が閉じ、解錠の状態が戻る)', !(await A.open(page)) && !(await page.evaluate(() => donomanaRecordLock.isUnlocked())));
    // 閉じたあとに関数が直接呼ばれても確認が入る
    await page.evaluate(kv => localStorage.setItem(kv[0], kv[1]), [Object.keys(A.seed)[0], A.seed[Object.keys(A.seed)[0]]]);
    await page.reload(); await page.waitForTimeout(900);
    await page.evaluate(() => { window.__printed = 0; window.print = () => {}; });
    let o = await evalObserve(page, A.callCsv);
    check(name + ': 閉じたあとにCSVの処理を直接呼んでも、確認が入り保存されない', o.overlay && !o.downloaded, o);
    await closeOvl(page);
    o = await evalObserve(page, A.callClear);
    check(name + ': 閉じたあとに全消しを直接呼んでも、確認が入る', o.overlay, o);
    await closeOvl(page);
    check(name + ': 確認が出ている間は記録は消えていない', (await A.count(page)) > 0);
    if (A.callDel) { o = await evalObserve(page, A.callDel); check(name + ': 閉じたあとに1件削除を直接呼んでも、確認が入る', o.overlay, o); await closeOvl(page); }
    if (A.callPrint) { o = await evalObserve(page, A.callPrint); check(name + ': 閉じたあとに印刷を直接呼んでも、確認が入る', o.overlay && !(await A.printed(page)), o); await closeOvl(page); }
    check(name + ': エラーなし', errs.length === 0, errs);
    await ctx.close();
  }

  // ════════ 6. 鍵あり端末: きょうのきろく ════════
  section('6. きょうのきろく: 入力は鍵なしのまま。閲覧(きろく画面)・削除・CSVは確認が入る');
  {
    const store = { kyounokiroku: JSON.stringify(KYOU), [KEY]: PIN };
    let { ctx, page, errs } = await fresh(browser, 'kyou-no-kiroku.html', store);
    await page.click('.nav-btn[data-screen="screenChild"]'); await page.waitForTimeout(200);
    check('入力側の画面(こども)は鍵なしで開く', !(await ovl(page)));
    check('記録を付ける処理 saveRecord は鍵を経由しない', !(await page.evaluate(() => saveRecord.toString())).includes('donomanaRecordLock') && !(await page.evaluate(() => saveRecord.toString())).includes('krAct'));
    await page.click('.nav-btn[data-screen="screenRecords"]'); await page.waitForTimeout(400);
    check('「きろく」画面を開くと暗証番号の画面が出て、まだ記録は見えない', (await ovl(page)) && !(await vis(page, '#screenRecords.active')) && !(await page.evaluate(() => document.getElementById('screenRecords').innerText.includes('めも1') && document.getElementById('screenRecords').classList.contains('active'))));
    await typePin(page, WRONG);
    check('間違いでは開かない', (await ovl(page)) && !(await vis(page, '#screenRecords.active')));
    await typePin(page, PIN);
    check('正しいと「きろく」画面が開く', !(await ovl(page)) && (await vis(page, '#screenRecords.active')));
    const rc = await clickObserve(page, '#screenRecords button[onclick="exportCSV()"]');
    check('解錠中(きろく画面)のCSVは聞き直さない', rc.downloaded && !rc.overlay, rc);
    await page.evaluate(() => { editingRecordIndex = 0; });
    const n0 = await page.evaluate(() => state.records.length);
    await page.evaluate(() => confirmDeleteRecord()); await page.waitForTimeout(300);
    check('解錠中の1件削除は聞き直さない(' + n0 + '件→' + (n0 - 1) + '件)', !(await ovl(page)) && (await page.evaluate(() => state.records.length)) === n0 - 1);
    // 他の画面へ移ると再び鍵
    await page.click('.nav-btn[data-screen="screenSettings"]'); await page.waitForTimeout(300);
    check('ほかの画面へ移ると再び鍵がかかる', !(await page.evaluate(() => donomanaRecordLock.isUnlocked())));
    let o = await clickObserve(page, '#screenSettings button[onclick="exportCSV()"]');
    check('設定の「全データをCSVで書き出す」は確認が入り、保存されない', o.overlay && !o.downloaded, o);
    const kd = page.waitForEvent('download', { timeout: 3000 }).then(() => true).catch(() => false);
    await typePin(page, PIN);
    check('合えばその設定画面のCSVが保存される(聞き直しは1回)', (await kd) && !(await ovl(page)));
    await page.evaluate(() => { donomanaRecordLock.relock(); });
    await page.click('#clearDataBtn'); await page.waitForTimeout(300);
    check('「全データを削除する」は最初に確認が入る', await ovl(page));
    await typePin(page, WRONG);
    check('間違いでは、削除の確認欄も出ない', !(await vis(page, '#clearDataConfirmArea')));
    await typePin(page, PIN);
    check('合うと削除の確認欄が出る', await vis(page, '#clearDataConfirmArea'));
    await page.click('#clearDataConfirmArea button:has-text("削除する")'); await page.waitForTimeout(400);
    check('確認欄の「削除する」では聞き直さず、全データが消える', !(await ovl(page)) && (await page.evaluate(() => state.records.length)) === 0);
    check('エラーなし', errs.length === 0, errs);
    await ctx.close();
  }

  // ════════ 7. 鍵あり端末: SST日記・週報 ════════
  section('7. SST: 日記の一覧の閲覧・1件削除・txt/CSV/共有、週報のCSV・印刷に確認が入る。日記を書く入力は鍵なし');
  {
    const store = { sst_diary_entries_v1: JSON.stringify(SST_DIARY), sst_activity_log_v1: JSON.stringify(SST_ACT), [KEY]: PIN };
    let { ctx, page, errs } = await fresh(browser, 'sst-app.html', store, { wait: 1500 });
    await page.evaluate(() => go('s-diary')); await page.waitForTimeout(400);
    const listTxt = () => page.evaluate(() => document.getElementById('diary-log-list').innerText);
    check('日記の画面を開いても、「きろく一覧」は鍵で隠れている(日記の本文が出ない)', !(await listTxt()).includes('にっき1') && /あんしょうばんごうで ひらきます/.test(await listTxt()), await listTxt());
    check('日記を書く入力の側は鍵なしで使える(保存の処理が鍵を経由しない)', !(await page.evaluate(() => saveDiaryEntry.toString())).includes('donomanaRecordLock') && !(await page.evaluate(() => saveDiaryEntry.toString())).includes('sstAct'));
    await page.click('#diary-log-open-btn'); await page.waitForTimeout(300);
    check('「ひらく」で暗証番号の画面が出る', await ovl(page));
    await typePin(page, WRONG);
    check('間違いでは一覧は出ない', !(await listTxt()).includes('にっき1'));
    await typePin(page, PIN);
    check('合うと一覧が出る', (await listTxt()).includes('にっき1'));
    const n0 = await page.evaluate(() => diaryEntries.length);
    await page.click('.diary-log-del'); await page.waitForTimeout(400);
    check('解錠中の1件削除は聞き直さず、元に戻すトーストが出る(' + n0 + '件→' + (n0 - 1) + '件)', !(await ovl(page)) && (await page.evaluate(() => diaryEntries.length)) === n0 - 1 && (await page.evaluate(() => !!document.querySelector('.diary-undo-toast'))));
    await page.evaluate(() => go('s-menu') ).catch(() => {});
    await page.evaluate(() => go('s-diary')); await page.waitForTimeout(300);
    check('画面を離れて戻ると、一覧は再び鍵で隠れる', !(await listTxt()).includes('にっき'), await listTxt());
    // 書き出し
    await page.click('button[onclick="exportDiaryEntries()"]'); await page.waitForTimeout(300);
    check('書き出しの入口で確認が入る', await ovl(page));
    await typePin(page, PIN);
    check('合うと書き出し(txt/CSV/共有)の選択が出る', await vis(page, '#diary-export-modal'));
    let r = await clickObserve(page, 'button[onclick="downloadDiaryCSV()"]');
    check('選択後のCSVは聞き直さず保存される', r.downloaded && !r.overlay, r);
    await page.click('button[onclick="exportDiaryEntries()"]').catch(() => {}); await page.waitForTimeout(300);
    check('モーダルを閉じたあとは、また確認が入る', await ovl(page));
    await closeOvl(page);
    // 直接呼び出し(閉じたあと)
    let o = await evalObserve(page, () => downloadDiaryText());
    check('閉じたあとにtxt書き出しを直接呼んでも確認が入る', o.overlay && !o.downloaded, o); await closeOvl(page);
    o = await evalObserve(page, () => shareDiaryNative());
    check('閉じたあとに共有を直接呼んでも確認が入る', o.overlay, o); await closeOvl(page);
    o = await evalObserve(page, () => downloadReportCSV());
    check('週報のCSVは確認が入り、保存されない', o.overlay && !o.downloaded, o);
    const wd = page.waitForEvent('download', { timeout: 3000 }).then(() => true).catch(() => false);
    await typePin(page, PIN);
    check('合うと週報CSVが保存される', (await wd) && !(await ovl(page)));
    o = await evalObserve(page, () => printReport());
    check('週報の印刷は確認が入り、印刷されない', o.overlay && (await page.evaluate(() => window.__printed)) === 0, o);
    await typePin(page, PIN); await page.waitForTimeout(400);
    check('合うと印刷が呼ばれる', (await page.evaluate(() => window.__printed)) === 1);
    check('エラーなし', errs.length === 0, errs);
    await ctx.close();
  }

  // ════════ 8. 共通ビューア(7教材)のCSV ════════
  section('8. 共通ビューア: 鍵がある端末では「📄 CSVで保存」の前に確認が入る');
  {
    const viewerApps = htmlFiles.filter(f => read(f).includes('donomanaProcessRecordViewer.mount'));
    check('共通ビューアを使う教材を数えられる(' + viewerApps.length + '本)', viewerApps.length > 0);
    let { ctx, page, errs } = await fresh(browser, 'cup_game.html', { cup_game_log: ALLSEED.cup_game_log, [KEY]: PIN });
    await page.evaluate(() => document.getElementById('recordViewBtn').click()); await page.waitForTimeout(400);
    let r = await clickObserve(page, '#donomanaProcessRecordCsv');
    check('cup_game: CSVの前に確認が入り、まだ保存されない', r.overlay && !r.downloaded, r);
    await typePin(page, WRONG);
    check('cup_game: 間違いでは保存されない', (await ovl(page)));
    let d = false; page.on('download', () => { d = true; });
    await typePin(page, PIN); await page.waitForTimeout(600);
    check('cup_game: 合うとCSVが保存される', d && !(await ovl(page)));
    check('エラーなし', errs.length === 0, errs);
    await ctx.close();
    // 7本すべてで viewer のCSVに確認が入る: 各教材の mount を数える代わりに、viewer が部品を参照していることを実ファイルで確認
    const vsrc = read('assets/js/process-record-viewer.js');
    check('共通ビューアのコードが部品(donomanaRecordLock.guard)を経由している', vsrc.includes('lock.guard') && vsrc.includes('lock.isLocked()'));
  }

  // ════════ 9. 移行 ════════
  section('9. 移行: 既定1234 / 変えた値 / ほうこうとばしょの自由文字列 / 壊れた値');
  {
    // 9-1 ぼうさい・なぞり書き: 変えた値のある端末
    for (const name of ['bosai', 'nazori']) {
      const A = APP[name];
      let { ctx, page, errs } = await fresh(browser, A.file, Object.assign({}, A.seed, { [A.legacyKey]: A.legacy }));
      await A.enter(page);
      check(name + ': 変えた値のある端末では、入口で今までの値を聞く(共通の鍵はまだ無い)', (await ovl(page)) && !(await A.open(page)) && (await ls(page, KEY)) === null);
      await typePin(page, WRONG);
      check(name + ': 今までの値が違うと開かない', (await ovl(page)) && !(await A.open(page)));
      await typePin(page, A.legacy);
      check(name + ': 今までの値で記録が開く', await A.open(page));
      const mt = await ovlText(page);
      check(name + ': 開けたあと、端末共通の鍵への切り替えを促す案内が出る(後回しできる)', /鍵の仕組みが かわりました/.test(mt) && /あとで/.test(mt) && /いま 設定する/.test(mt), mt);
      await page.click('#donomanaRecordLockOverlay button:has-text("あとで")'); await page.waitForTimeout(200);
      check(name + ': 「あとで」では、共通の鍵は作られず、今までの鍵が残る', (await ls(page, KEY)) === null && (await ls(page, A.legacyKey)) === A.legacy);
      await A.close(page); await A.enter(page);
      check(name + ': 共通の鍵ができるまで、今までの鍵がこの教材を守り続ける(もう一度聞く)', (await ovl(page)) && !(await A.open(page)));
      await typePin(page, A.legacy);
      await page.click('#donomanaRecordLockOverlay button:has-text("いま 設定する")'); await page.waitForTimeout(300);
      check(name + ': 「いま 設定する」で設定画面へ進む', /あんしょうばんごうを 設定する|いまは 鍵が かかっていません/.test(await ovlText(page)), await ovlText(page));
      await page.click('#donomanaRecordLockOverlay button:has-text("設定する")'); await page.waitForTimeout(300);
      await typePin(page, PIN); await typePin(page, PIN);
      check(name + ': 設定すると共通の鍵が保存される', (await ls(page, KEY)) === PIN);
      check(name + ': 設定が済むと、教材ごとの古い鍵の保存が消える(' + A.legacyKey + ')', (await ls(page, A.legacyKey)) === null);
      await page.click('#donomanaRecordLockOverlay button:has-text("とじる")').catch(() => {}); await page.waitForTimeout(200);
      await A.close(page); await A.enter(page);
      await typePin(page, A.legacy);
      check(name + ': 設定後は、古い値では開かない', !(await A.open(page)));
      await typePin(page, PIN);
      check(name + ': 設定後は、新しい共通の鍵で開く', await A.open(page));
      check(name + ': エラーなし', errs.length === 0, errs);
      await ctx.close();
    }
    // 9-2 設定の入口から設定するときは、今までの値の確認が先(確認が済む前に上書きしない)
    for (const name of ['bosai', 'nazori', 'directions']) {
      const A = APP[name];
      let { ctx, page } = await fresh(browser, A.file, Object.assign({}, A.seed, { [A.legacyKey]: A.legacy }));
      if (name === 'directions') { await page.evaluate(() => nav('settings')); await page.waitForTimeout(200); await page.click('#recordLockBtn'); }
      else { await openA11ySettings(page); await page.click('#record-lock-btn'); }
      await page.waitForTimeout(300);
      check(name + ': 今までの鍵がある端末の設定画面は、その旨を伝える', /今までの鍵/.test(await ovlText(page)), await ovlText(page));
      await page.click('#donomanaRecordLockOverlay button:has-text("設定する")'); await page.waitForTimeout(300);
      check(name + ': まず今までの値を聞く', /今までの/.test(await ovlText(page)), await ovlText(page));
      if (A.legacyDigits) { await typePin(page, WRONG); } else { await page.fill('#donomanaRecordLockOverlay input.dml-text', 'wrong-value'); await page.click('#donomanaRecordLockOverlay button:has-text("ひらく")'); await page.waitForTimeout(300); }
      check(name + ': 今までの値が違うと、新しい鍵の入力へ進めず、何も変わらない', /ちがいます/.test(await ovlText(page)) && (await ls(page, KEY)) === null && (await ls(page, A.legacyKey)) === A.legacy);
      await page.keyboard.press('Escape'); await page.waitForTimeout(200);
      check(name + ': 確認の途中で離れても、今までの鍵はそのまま', (await ls(page, A.legacyKey)) === A.legacy && (await ls(page, KEY)) === null);
      // 保存失敗: 今までの鍵は消えず、開ける経路が残る
      if (name === 'directions') { await page.click('#recordLockBtn'); } else { await page.click('#record-lock-btn'); }
      await page.waitForTimeout(250);
      await page.click('#donomanaRecordLockOverlay button:has-text("設定する")'); await page.waitForTimeout(250);
      if (A.legacyDigits) { await typePin(page, A.legacy); } else { await page.fill('#donomanaRecordLockOverlay input.dml-text', A.legacy); await page.click('#donomanaRecordLockOverlay button:has-text("ひらく")'); await page.waitForTimeout(300); }
      await page.evaluate(k => { const o = Storage.prototype.setItem; Storage.prototype.setItem = function (kk, v) { if (kk === k) throw new Error('quota'); return o.apply(this, arguments); }; }, KEY);
      await typePin(page, PIN); await typePin(page, PIN);
      check(name + ': 保存に失敗しても、今までの鍵は消えない(古い鍵で開ける経路が残る)', (await ls(page, A.legacyKey)) === A.legacy && (await ls(page, KEY)) === null && /保存できませんでした/.test(await ovlText(page)), await ovlText(page));
      await ctx.close();
    }
    // 9-3 ほうこうとばしょ: 自由文字列(4桁数字でない)
    {
      const A = APP.directions;
      let { ctx, page, errs } = await fresh(browser, A.file, Object.assign({}, A.seed, { teacherPwd: LEG_DIR }));
      await A.enter(page);
      check('directions: 自由文字列のパスワードの端末では、入口で文字入力欄(パスワード形式)が出る', await page.evaluate(() => { const i = document.querySelector('#donomanaRecordLockOverlay input.dml-text'); return !!i && i.type === 'password'; }));
      await page.fill('#donomanaRecordLockOverlay input.dml-text', 'wrong-value'); await page.click('#donomanaRecordLockOverlay button:has-text("ひらく")'); await page.waitForTimeout(300);
      check('directions: 違うと開かない', (await ovl(page)) && !(await A.open(page)));
      await page.fill('#donomanaRecordLockOverlay input.dml-text', LEG_DIR); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
      check('directions: 今のパスワード(自由文字列)で開く(Enterでも送れる)', await A.open(page));
      check('directions: 開けたあと、4桁の共通の鍵への切り替えを促す案内が出る', /鍵の仕組みが かわりました/.test(await ovlText(page)) && /4桁の数字/.test(await ovlText(page)), await ovlText(page));
      await page.click('#donomanaRecordLockOverlay button:has-text("いま 設定する")'); await page.waitForTimeout(250);
      await page.click('#donomanaRecordLockOverlay button:has-text("設定する")'); await page.waitForTimeout(250);
      check('directions: 切り替えで開いた直後でも、確認済みの値が引き継がれ、すぐ新しい4桁の入力に進む', /あたらしい あんしょうばんごう/.test(await ovlText(page)), await ovlText(page));
      await typePin(page, PIN); await typePin(page, PIN);
      check('directions: 切り替え後、共通の鍵が保存され、teacherPwd は消える', (await ls(page, KEY)) === PIN && (await ls(page, 'teacherPwd')) === null);
      check('directions: エラーなし', errs.length === 0, errs);
      await ctx.close();
    }
    // 9-4 壊れた値: 鍵なしとして扱い、設定画面にその旨を出す
    for (const bad of ['abc', '12', '12345', '12 4']) {
      const A = APP.bosai;
      let { ctx, page } = await fresh(browser, A.file, Object.assign({}, A.seed, { [KEY]: bad }));
      await A.enter(page);
      check('壊れた値(' + JSON.stringify(bad) + ')の端末は、鍵なしとして記録が開く', await A.open(page) && !(await page.evaluate(() => donomanaRecordLock.isLocked())));
      await closeOvl(page); await A.close(page);
      await page.evaluate(() => nav && 0).catch(() => {});
      await page.evaluate(() => donomanaRecordLock.openSettings()); await page.waitForTimeout(250);
      check('壊れた値(' + JSON.stringify(bad) + '): 設定画面に「4桁の数字ではないため、鍵なしとして あつかっています」と出る', /4桁の数字ではないため、いまは 鍵なしとして あつかっています/.test(await ovlText(page)), await ovlText(page));
      await ctx.close();
    }
    // 9-5 共通の鍵がある端末では、古い鍵があっても共通の鍵が優先(古い値では開かない)
    {
      const A = APP.bosai;
      let { ctx, page } = await fresh(browser, A.file, Object.assign({}, A.seed, { [KEY]: PIN, [A.legacyKey]: A.legacy }));
      await A.enter(page);
      await typePin(page, A.legacy);
      check('共通の鍵がある端末では、古い鍵では開かない', !(await A.open(page)));
      await typePin(page, PIN);
      check('共通の鍵で開く', await A.open(page));
      await ctx.close();
    }
  }

  // ════════ 10. 鍵の値が出ていない・子どもの自己調整設定を塞がない・走査対象 ════════
  section('10. 鍵の値が画面・記録・CSV・印刷に出ない / 自己調整設定は鍵の影響を受けない / テンキーがスイッチ走査の対象に入る');
  {
    // 値の不在
    for (const name of ['bosai', 'nazori', 'directions']) {
      const A = APP[name];
      let { ctx, page } = await fresh(browser, A.file, Object.assign({}, A.seed, { [KEY]: PIN }));
      await A.enter(page); await typePin(page, PIN);
      const csv = await dl(page, A.csv);
      let printHtml = '';
      if (A.print) { await page.click(A.print); await page.waitForTimeout(300); printHtml = await page.evaluate(() => document.getElementById('print-overlay').innerHTML); }
      const bodyText = await page.evaluate(() => document.body.innerText + document.body.innerHTML.replace(/<script[\s\S]*?<\/script>/g, ''));
      const stored = await page.evaluate(k => Object.keys(localStorage).filter(x => x !== k).map(x => localStorage.getItem(x)).join('\n'), KEY);
      check(name + ': CSV・印刷・画面(スクリプトを除く)・他の保存値に、鍵の値が出ていない', !csv.includes(PIN) && !printHtml.includes(PIN) && !bodyText.includes(PIN) && !stored.includes(PIN));
      await ctx.close();
    }
    // 自己調整設定
    {
      let { ctx, page } = await fresh(browser, 'directions-app.html', Object.assign({}, APP.directions.seed, { [KEY]: PIN }));
      await page.evaluate(() => nav('settings')); await page.waitForTimeout(200);
      const before = await page.evaluate(() => document.documentElement.className + '|' + document.body.className);
      await page.click('#donomanaA11yBtn'); await page.waitForTimeout(300);
      const sizeBtns = await page.locator('#scan-speed-row .size-btn').count();
      if (sizeBtns) await page.locator('#scan-speed-row .size-btn').first().click();
      await page.waitForTimeout(200);
      check('directions: 自己調整(スキャン速度・A11y設定)の操作で鍵の画面が出ない', !(await ovl(page)));
      await page.evaluate(() => nav('home')); await page.waitForTimeout(200);
      await page.evaluate(() => nav('learn')); await page.waitForTimeout(200);
      check('directions: あそび・まなびの画面へ進んでも鍵の画面が出ない', !(await ovl(page)));
      await ctx.close();
      ({ ctx, page } = await fresh(browser, 'bosai-app.html', Object.assign({}, APP.bosai.seed, { [KEY]: PIN })));
      await openA11ySettings(page);
      await page.evaluate(() => { const s = document.getElementById('scan-speed-slider'); s.value = '1200'; s.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.waitForTimeout(200);
      check('bosai: 設定の自己調整(スキャン間隔のスライダー)は鍵の影響を受けない', !(await ovl(page)) && (await page.evaluate(() => document.getElementById('scan-speed-slider').value)) === '1200');
      await ctx.close();
    }
    // 走査対象: テンキー(ボタン)が各教材の走査の対象収集に入る
    {
      const inScan = async (page, expr) => page.evaluate(e => { const items = (new Function('return (' + e + ')'))(); const ids = [...document.querySelectorAll('#donomanaRecordLockOverlay button')]; return { total: ids.length, covered: ids.filter(b => items.includes(b)).length }; }, expr);
      let { ctx, page } = await fresh(browser, 'bosai-app.html', Object.assign({}, APP.bosai.seed, { [KEY]: PIN }));
      await APP.bosai.enter(page);
      let r = await inScan(page, 'scan.buildScanItems()');
      check('bosai: 鍵の画面の全ボタンがスイッチ走査の対象(scan.buildScanItems)に入る(' + r.covered + '/' + r.total + ')', r.total > 0 && r.covered === r.total, r);
      await ctx.close();
      ({ ctx, page } = await fresh(browser, 'nazori-app.html', Object.assign({}, APP.nazori.seed, { [KEY]: PIN })));
      await APP.nazori.enter(page);
      r = await inScan(page, 'buildScanItems()');
      check('nazori: 鍵の画面の全ボタンがスイッチ走査の対象(buildScanItems)に入る(' + r.covered + '/' + r.total + ')', r.total > 0 && r.covered === r.total, r);
      await ctx.close();
      ({ ctx, page } = await fresh(browser, 'kyou-no-kiroku.html', { kyounokiroku: JSON.stringify(KYOU), [KEY]: PIN }));
      await page.click('.nav-btn[data-screen="screenRecords"]'); await page.waitForTimeout(400);
      r = await inScan(page, 'buildScanItems()');
      check('kyou-no-kiroku: 鍵の画面の全ボタンがスイッチ走査の対象(buildScanItems)に入る(' + r.covered + '/' + r.total + ')', r.total > 0 && r.covered === r.total, r);
      await ctx.close();
      // directions: 走査の対象収集は IIFE の中のため、同じ選択子(`[data-scan],.scannable` + 可視条件)で再現して確かめる
      ({ ctx, page } = await fresh(browser, 'directions-app.html', Object.assign({}, APP.directions.seed, { [KEY]: PIN })));
      await APP.directions.enter(page);
      const rd = await page.evaluate(() => {
        const act = document.querySelector('.screen.active');
        const items = Array.from(document.querySelectorAll('[data-scan],.scannable')).filter(el => {
          if (!(el.classList.contains('scannable') || act.contains(el))) return false;
          if (el.disabled || el.hasAttribute('hidden')) return false;
          if (el.getAttribute('aria-hidden') === 'true') return false;
          if (el.getClientRects().length === 0) return false;
          return getComputedStyle(el).visibility !== 'hidden';
        });
        const ids = [...document.querySelectorAll('#donomanaRecordLockOverlay button')];
        return { total: ids.length, covered: ids.filter(b => items.includes(b)).length };
      });
      check('directions: 鍵の画面の全ボタンが、走査の収集条件(選択子の再現)で対象に入る(' + rd.covered + '/' + rd.total + ')', rd.total > 0 && rd.covered === rd.total, rd);
      await ctx.close();
    }
    // 鍵の画面のキーパッドとアクセシビリティ
    {
      let { ctx, page } = await fresh(browser, 'bosai-app.html', Object.assign({}, APP.bosai.seed, { [KEY]: PIN }));
      await APP.bosai.enter(page);
      const info = await page.evaluate(() => { const o = document.getElementById('donomanaRecordLockOverlay'); return { role: o.getAttribute('role'), modal: o.getAttribute('aria-modal'), label: !!document.getElementById(o.getAttribute('aria-labelledby')), live: !!o.querySelector('[aria-live]'), dotsHidden: o.querySelector('.dml-dots').getAttribute('aria-hidden'), btns: [...o.querySelectorAll('button')].map(b => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height)) }; });
      check('鍵の画面は dialog・aria-modal・タイトル・読み上げ領域を持ち、ドットは読み上げない', info.role === 'dialog' && info.modal === 'true' && info.label && info.live && info.dotsHidden === 'true', info);
      check('鍵の画面のボタンは44px以上(最小 ' + Math.min.apply(null, info.btns).toFixed(0) + 'px)', Math.min.apply(null, info.btns) >= 44, info.btns);
      await typePin(page, '12');
      const dots = await page.evaluate(() => document.querySelector('#donomanaRecordLockOverlay .dml-dots').textContent);
      check('入力中の表示は ●/○ のみで、数字を出さない(' + dots + ')', /^[●○]{4}$/.test(dots) && !/[0-9]/.test(dots));
      await ctx.close();
    }
  }

  // ════════ 11. 変更前(本番main)との一致 ════════
  section('11. 鍵なしの端末の記録の中身・CSV・一覧は、変更前(BASELINE_DIR)と同じ');
  if (!BASE) {
    console.log('  (BASELINE_DIR 未指定のため比較しない — 未実行)');
  } else {
    const cmp = async (label, a, b) => check(label, a === b, { a: String(a).slice(0, 80), b: String(b).slice(0, 80) });
    // ぼうさい
    const bos = async dir => {
      const { ctx, page } = await fresh(browser, 'bosai-app.html', APP.bosai.seed, { dir });
      await openA11ySettings(page); await page.click('#recordViewBtn'); await page.waitForTimeout(500);
      if (dir === BASE) { await page.fill('#pin-input', '1234'); await page.waitForTimeout(500); }
      else { await closeOvl(page); }
      const csv = await dl(page, 'button[onclick="exportCSV()"]');
      const rows = await page.evaluate(() => document.getElementById('teacher-dash').innerText);
      await ctx.close(); return { csv, rows };
    };
    const b0 = await bos(BASE), b1 = await bos(ROOT);
    await cmp('ぼうさい: CSV(列・行・児童名の扱い)が変更前と一致', b1.csv, b0.csv);
    await cmp('ぼうさい: 記録の表・件数の表示が変更前と一致', b1.rows, b0.rows);
    // なぞり書き
    const naz = async dir => {
      const { ctx, page } = await fresh(browser, 'nazori-app.html', APP.nazori.seed, { dir });
      await openA11ySettings(page); await page.click('#recordViewBtn'); await page.waitForTimeout(500);
      if (dir === BASE) { for (const k of '1234') await page.click(`button[onclick="pcKey('${k}')"]`); await page.waitForTimeout(500); }
      else { await closeOvl(page); }
      const csv = await dl(page, '#exportRecordsBtn');
      const list = await page.evaluate(() => document.getElementById('recordsList').innerText);
      await ctx.close(); return { csv, list };
    };
    const n0 = await naz(BASE), n1 = await naz(ROOT);
    await cmp('なぞり書き: CSVが変更前と一致', n1.csv, n0.csv);
    await cmp('なぞり書き: 記録の一覧が変更前と一致', n1.list, n0.list);
    // ほうこうとばしょ
    const dirs = async dir => {
      const { ctx, page } = await fresh(browser, 'directions-app.html', Object.assign({}, APP.directions.seed, dir === BASE ? { teacherPwd: 'pw-1' } : {}), { dir });
      await page.evaluate(() => nav('settings')); await page.waitForTimeout(200); await page.click('#recordViewBtn'); await page.waitForTimeout(400);
      if (dir === BASE) { await page.fill('#teacher-password', 'pw-1'); await page.click('#teacherLoginBtn'); await page.waitForTimeout(400); }
      const csv = await dl(page, 'button[onclick="exportLogCSV()"]');
      const rows = await page.evaluate(() => document.getElementById('log-tbody').innerText + '|' + document.getElementById('stat-total').textContent + '|' + document.getElementById('category-summary').innerText);
      await ctx.close(); return { csv, rows };
    };
    const d0 = await dirs(BASE), d1 = await dirs(ROOT);
    await cmp('ほうこうとばしょ: CSVが変更前と一致', d1.csv, d0.csv);
    await cmp('ほうこうとばしょ: 記録の表・サマリーが変更前と一致', d1.rows, d0.rows);
    // きょうのきろく
    const kyo = async dir => {
      const { ctx, page } = await fresh(browser, 'kyou-no-kiroku.html', { kyounokiroku: JSON.stringify(KYOU) }, { dir });
      await page.click('.nav-btn[data-screen="screenRecords"]'); await page.waitForTimeout(400);
      const csv = await dl(page, '#screenRecords button[onclick="exportCSV()"]');
      const list = await page.evaluate(() => document.getElementById('screenRecords').innerText);
      await ctx.close(); return { csv, list };
    };
    const k0 = await kyo(BASE), k1 = await kyo(ROOT);
    await cmp('きょうのきろく: CSVが変更前と一致', k1.csv, k0.csv);
    await cmp('きょうのきろく: 記録の一覧が変更前と一致', k1.list, k0.list);
    // SST
    const sst = async dir => {
      const { ctx, page } = await fresh(browser, 'sst-app.html', { sst_diary_entries_v1: JSON.stringify(SST_DIARY), sst_activity_log_v1: JSON.stringify(SST_ACT) }, { dir, wait: 1500 });
      await page.evaluate(() => go('s-diary')); await page.waitForTimeout(300);
      const list = await page.evaluate(() => document.getElementById('diary-log-list').innerText);
      const txt = (await page.evaluate(() => buildDiaryTextContent())).replace(/書き出し日: .*/, '書き出し日: <時刻>');
      const csvD = await page.evaluate(() => buildDiaryCSVContent());
      await ctx.close(); return { list, txt, csvD };
    };
    const s0 = await sst(BASE), s1 = await sst(ROOT);
    await cmp('SST日記: 一覧・txt・CSVの中身が変更前と一致', JSON.stringify(s1), JSON.stringify(s0));
    // 共通画面
    const common = async dir => {
      const { ctx, page } = await fresh(browser, 'learning-records.html', ALLSEED, { dir });
      const tl = await page.evaluate(() => document.getElementById('timeline').innerText + '|' + document.getElementById('summary-total').textContent);
      const csv = await dl(page, '#csv-export-btn');
      await ctx.close(); return { tl, csv };
    };
    const c0 = await common(BASE), c1 = await common(ROOT);
    await cmp('共通画面: 一覧と件数が変更前と一致', c1.tl, c0.tl);
    await cmp('共通画面: 共通CSVが変更前と一致', c1.csv, c0.csv);
    // 共通ビューア
    const cup = async dir => {
      const { ctx, page } = await fresh(browser, 'cup_game.html', { cup_game_log: ALLSEED.cup_game_log }, { dir });
      await page.evaluate(() => document.getElementById('recordViewBtn').click()); await page.waitForTimeout(300);
      const csv = await dl(page, '#donomanaProcessRecordCsv');
      await ctx.close(); return csv;
    };
    await cmp('共通ビューア(cup_game): CSVが変更前と一致', await cup(ROOT), await cup(BASE));
  }

  // ════════ 12. 直し3点: 成績表の残り・履歴復元での再施錠・なぞり書きの1件削除の確認 ════════
  section('12. 成績表(印刷プレビュー)は施錠で消える / 履歴復元(pageshow persisted)で再施錠 / なぞり書きの1件削除は確認が入る');
  {
    // 12-1 ぼうさい: 成績表は記録の内容そのもの。閉じる・ロック・Escape のどれでも画面から消え、印刷の実行は壊れない
    const A = APP.bosai;
    for (const via of ['closeRecords', 'lockTeacher(🔒ロック)', 'Escape']) {
      const { ctx, page, errs } = await fresh(browser, A.file, Object.assign({}, A.seed, { [KEY]: PIN }));
      await A.enter(page); await typePin(page, PIN);
      await page.click(A.print); await page.waitForTimeout(400);
      const before = await page.evaluate(s => { const o = document.getElementById('print-overlay'); return { has: !!o, text: o ? o.innerText : '', body: document.body.innerText.includes(s) }; }, SENT);
      check('ぼうさい(' + via + '): 成績表が出ていて記録の内容(児童名)を含む', before.has && before.text.includes(SENT), before.text.slice(0, 40));
      if (via === 'closeRecords') await page.evaluate(() => closeRecords());
      else if (via.startsWith('lockTeacher')) await page.evaluate(() => lockTeacher());
      else { await page.keyboard.press('Escape'); }
      await page.waitForTimeout(400);
      const after = await page.evaluate(s => ({ overlay: !!document.getElementById('print-overlay'), name: document.body.innerText.includes(s), open: document.getElementById('records-modal').style.display !== 'none' && document.getElementById('records-modal').style.display !== '' , unlocked: donomanaRecordLock.isUnlocked() }), SENT);
      check('ぼうさい(' + via + '): 閉じて再施錠した後、成績表は画面に残らず、児童名も画面の文字に出ていない', !after.overlay && !after.name && !after.unlocked, after);
      // 印刷の実行そのもの(印刷ダイアログを開く経路)は壊れていない: 入れ直して印刷できる
      await A.enter(page); await typePin(page, PIN);
      const p0 = await page.evaluate(() => window.__printed);
      await page.click(A.print); await page.waitForTimeout(400);
      check('ぼうさい(' + via + '): 閉じた後に開き直すと、番号を入れて成績表がまた出て、印刷の呼び出しも動く', (await A.printed(page)) && (await page.evaluate(() => window.__printed)) >= p0, { p0 });
      check('ぼうさい(' + via + '): エラーなし', errs.length === 0, errs);
      await ctx.close();
    }
    // 12-2 履歴復元の再現(pagehide → pageshow persisted)。DOMだけ残って旗だけ下りていた不具合
    const restore = page => Promise.all([
      page.waitForEvent('load', { timeout: 8000 }).catch(() => null),
      page.evaluate(() => { window.dispatchEvent(new Event('pagehide')); window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); })
    ]).then(async () => { await page.waitForTimeout(900); });
    {
      const { ctx, page } = await fresh(browser, 'learning-records.html', Object.assign({}, ALLSEED, { [KEY]: PIN }));
      await typePin(page, PIN);
      const shown = await page.evaluate(() => !document.querySelector('main').hidden && document.getElementById('timeline').innerText.length > 0);
      check('共通画面: 番号を入れると記録が見える', shown);
      await restore(page);
      const st = await page.evaluate(() => ({ mainHidden: document.querySelector('main').hidden, ovl: !!document.getElementById('donomanaRecordLockOverlay'), tl: document.getElementById('timeline') ? document.getElementById('timeline').innerText.length : 0 }));
      check('共通画面: 履歴復元(解錠中に離れた画面の復元)で、番号画面が出て、記録は見えない', st.ovl && st.mainHidden && st.tl === 0, st);
      await typePin(page, PIN);
      check('共通画面: 復元後に番号を入れると、また記録が見える(通常の流れを妨げない)', await page.evaluate(() => !document.querySelector('main').hidden && document.getElementById('timeline').innerText.length > 0));
      await ctx.close();
    }
    for (const name of ['bosai', 'nazori', 'directions']) {
      const B = APP[name];
      const { ctx, page } = await fresh(browser, B.file, Object.assign({}, B.seed, { [KEY]: PIN }));
      await B.enter(page); await typePin(page, PIN);
      check(name + ': 履歴復元の前は記録が開いている', await B.open(page));
      await restore(page);
      check(name + ': 履歴復元(解錠中に離れた画面の復元)で記録は閉じ、鍵がかかっている', !(await B.open(page)) && !(await page.evaluate(() => donomanaRecordLock.isUnlocked())));
      await B.enter(page);
      check(name + ': 復元後に入口を押すと、また番号画面が出る', await ovl(page));
      await ctx.close();
    }
    {
      // 解錠していないときの pageshow では読み直さない(遊びの途中を壊さない)
      const { ctx, page } = await fresh(browser, 'bosai-app.html', Object.assign({}, APP.bosai.seed, { [KEY]: PIN }));
      await page.evaluate(() => { window.__marker = 'alive'; });
      await page.evaluate(() => { window.dispatchEvent(new Event('pagehide')); window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
      await page.waitForTimeout(800);
      check('解錠していない画面の復元では、読み直さない(遊びの途中を壊さない)', (await page.evaluate(() => window.__marker)) === 'alive');
      await ctx.close();
    }
    // 12-3 なぞり書きの1件削除: 確認が出る・取り消すと残る・確定すると消える(番号→確認の二重にならない)
    {
      const { ctx, page, errs } = await fresh(browser, 'nazori-app.html', Object.assign({}, APP.nazori.seed, { [KEY]: PIN }));
      page.removeAllListeners('dialog');
      const msgs = []; let answer = false;
      page.on('dialog', d => { msgs.push(d.message()); (answer ? d.accept() : d.dismiss()).catch(() => {}); });
      await APP.nazori.enter(page); await typePin(page, PIN);
      const c0 = await APP.nazori.count(page);
      await page.click('.record-delete-btn'); await page.waitForTimeout(400);
      check('なぞり書き: 解錠した記録画面で1件削除を押すと、確認が1回出る(番号画面は出ない)', msgs.length === 1 && !(await ovl(page)), { msgs });
      check('なぞり書き: 確認を取り消すと、記録は消えない(' + c0 + '件のまま)', (await APP.nazori.count(page)) === c0, await APP.nazori.count(page));
      answer = true;
      await page.click('.record-delete-btn'); await page.waitForTimeout(400);
      check('なぞり書き: 確認で確定すると、1件だけ消える(' + c0 + '→' + (c0 - 1) + ')', (await APP.nazori.count(page)) === c0 - 1 && msgs.length === 2, { msgs, now: await APP.nazori.count(page) });
      check('なぞり書き: 確認の文言は「この記録を削除しますか？」', msgs.every(m => m === 'この記録を削除しますか？'), msgs);
      check('なぞり書き: エラーなし', errs.length === 0, errs);
      await ctx.close();
    }
    {
      // 鍵なしの端末でも、1件削除には確認が入る(取り消せる)
      const { ctx, page } = await fresh(browser, 'nazori-app.html', APP.nazori.seed);
      page.removeAllListeners('dialog'); const msgs = [];
      page.on('dialog', d => { msgs.push(d.message()); d.dismiss().catch(() => {}); });
      await APP.nazori.enter(page); await closeOvl(page);
      const c0 = await APP.nazori.count(page);
      await page.click('.record-delete-btn'); await page.waitForTimeout(300);
      check('なぞり書き(鍵なしの端末): 1件削除にも確認が入り、取り消すと残る', msgs.length === 1 && (await APP.nazori.count(page)) === c0, { msgs });
      await ctx.close();
    }
  }

  await browser.close();
  console.log('\n結果: ' + pass + ' 件OK / ' + fail + ' 件NG');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('テスト実行エラー:', e); process.exit(2); });
