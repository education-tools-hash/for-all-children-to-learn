#!/usr/bin/env node
// Phase LEARNING-RECORD-PROCESS-PHASE-B — Real-browser verification of the process
// record for janken-app.html, bosai-app.html and mitsukete-touch-app.html.
//
// Drives the ACTUAL app pages and learning-records.html (file://, headless Chromium via
// Playwright for Node) with synthetic data only. Verifies that what is saved matches what
// was actually clicked, and that the App-local 「きろく」, the Common 「学習のきろく」 detail
// and both CSVs show the same wording/values. Automated headless Chromium — NOT an iPad
// Safari / real-device pass.
//
// Test-only: nothing in the pages is modified; the clicks are real. A synthetic sentinel is
// typed into the bosai free-input name field to prove it never reaches a process row / CSV
// process column.
//
// Usage: node tools/record-dashboard-poc/process-record-phase-b-realbrowser-test.js
'use strict';

// RECORD-ENTRY-UNIFY-2B: 開始画面・ヘッダー・お会計パネルの記録入口は廃止。記録は 歯車 → せってい →「📋 この教材の きろく」から開く(入口変更に伴う手順の更新)。
async function openRecordViaSettings(page) {
  await page.locator('#donomanaA11yBtn').click(); await page.waitForTimeout(300);
  await page.locator('#donomanaSettingsProxy').click(); await page.waitForTimeout(500);
  await page.locator('#recordViewBtn').scrollIntoViewIfNeeded().catch(() => {});
  await page.locator('#recordViewBtn').click(); await page.waitForTimeout(300);
}
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..');
const url = f => 'file://' + path.join(ROOT, f);
const JA = require(path.join(ROOT, 'assets/js/janken-record-detail.js'));
const BO = require(path.join(ROOT, 'assets/js/bosai-record-detail.js'));
const MI = require(path.join(ROOT, 'assets/js/mitsukete-record-detail.js'));

let pass = 0, fail = 0;
function check(label, ok, detail) {
  if (ok) { pass++; console.log('  [OK  ]', label); }
  else { fail++; console.log('  [FAIL]', label, detail !== undefined ? '— ' + JSON.stringify(detail) : ''); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clean = s => !/undefined|NaN|\[object|null/.test(s);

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
async function readDownload(page, clickFn) {
  const [dl] = await Promise.all([page.waitForEvent('download'), clickFn()]);
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'procB-')), 'out.csv');
  await dl.saveAs(p);
  return fs.readFileSync(p, 'utf8');
}

const TWO_DAYS_AGO_ISO = new Date(Date.now() - 2 * 86400000).toISOString();
const SENTINEL = 'ひみつSENTINEL名前';
const LEGACY_JANKEN = { timestamp: TWO_DAYS_AGO_ISO, appId: 'janken-app', activity: 'quiz', inputMethod: null, schemaVersion: 1, payload: { mode: 'both', total: 6, correct: 4, mistakes: [{ question: 'ふるい もんだい1', selected: 'グー', correct: 'パー' }, { question: 'ふるい もんだい2', selected: 'チョキ', correct: 'グー' }] } };
const LEGACY_BOSAI = { id: 9001, kind: 'taiken', name: SENTINEL + 'ふるい', simType: 'quake', correct: 1, total: 1, score: 100, dateStr: '2026/12/10 10:00', timestamp: TWO_DAYS_AGO_ISO, log: [{ situation: 'ふるい ばめん', chosen: 'あたまを まもる', correct: true, correctAnswers: ['あたまを まもる'] }] };
const LEGACY_MITSU = { time: TWO_DAYS_AGO_ISO, level: 1, selectedPosition: 'みぎ', itemRole: 'target', inputMethod: 'touch', responseTime: 1500, dwellDuration: null, targetPosition: 'みぎ', trialIndex: 1, schemaVersion: 1 };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 1000 }, locale: 'ja-JP', acceptDownloads: true });
  const errors = [];
  const watch = pg => { pg.on('pageerror', e => errors.push(String(e))); };
  const cp = await ctx.newPage(); watch(cp);
  async function commonModalRows() { return cp.evaluate(() => [...document.querySelectorAll('#detail-modal-body > *')].map(n => n.textContent)); }
  async function openCommon() { await cp.goto(url('learning-records.html')); await cp.waitForSelector('.record-card'); }
  const cardsOf = appName => cp.locator('.record-card', { has: cp.locator('.record-app', { hasText: new RegExp('^' + appName + '$') }) });

  // ════════════════ A. じゃんけん ════════════════
  section('A. じゃんけん: 実操作 → 保存記録');
  const jp = await ctx.newPage(); watch(jp);
  await jp.goto(url('janken-app.html'));
  await jp.evaluate(leg => { localStorage.clear(); localStorage.setItem('janken_log', JSON.stringify([leg])); }, LEGACY_JANKEN);
  await jp.reload();
  // plan: true = 正解を選ぶ / false = 不正解を選ぶ
  async function playJanken(modeBtn, plan) {
    await jp.locator("button[onclick=\"showScreen('quiz-mode')\"]").first().click();
    await jp.locator(`button[onclick="startQuiz('${modeBtn}')"]`).click();
    await jp.waitForFunction(() => document.querySelectorAll('#quiz-choices .btn-choice').length === 3);
    const exp = [];
    for (let i = 0; i < plan.length; i++) {
      const info = await jp.evaluate(() => { const q = quizList[quizIdx]; return { idx: quizIdx, q: q.q_text, answer: q.answer, hands: HANDS.map(h => ({ id: h.id, name: h.name })) }; });
      const ansName = info.hands.find(h => h.id === info.answer).name;
      const pick = plan[i] ? info.hands.find(h => h.id === info.answer) : info.hands.find(h => h.id !== info.answer);
      await jp.locator('#quiz-choices .btn-choice', { hasText: pick.name }).click();
      exp.push({ question: info.q, selected: pick.name, correct: ansName, isCorrect: plan[i] });
      if (i < plan.length - 1) await jp.waitForFunction(n => quizIdx === n && document.querySelectorAll('#quiz-choices .btn-choice:not([disabled])').length === 3, i + 1);
    }
    await jp.waitForFunction(() => quizRecordSaved === true);
    return exp;
  }
  const expJ1 = await playJanken('win', [false, true, false]);   // まちがえて → せいかい → まちがえ
  let jlog = await jp.evaluate(() => JSON.parse(localStorage.getItem('janken_log')));
  check('1回目: 新しい記録は1件(旧1+新1)', jlog.length === 2, jlog.length);
  const j1 = jlog[1];
  check('payload.questions == 実際に選んだ内容(全問・出題順・正誤つき)', eq(j1.payload.questions, expJ1), j1.payload.questions);
  check('既存フィールドは意味不変: total/correct/mistakes(不正解の問題だけ)', j1.payload.total === 3 && j1.payload.correct === 1 && j1.payload.mistakes.length === 2 && eq(j1.payload.mistakes.map(m => m.question), [expJ1[0].question, expJ1[2].question]) && j1.payload.mode === 'win', j1.payload);
  check('旧記録は無変更', eq(jlog[0], LEGACY_JANKEN));
  console.log('  sample questions:', JSON.stringify(j1.payload.questions));
  await jp.waitForFunction(() => document.querySelector('#quiz-choices .orange') !== null);
  await jp.locator('#quiz-choices .orange').click(); // もういちど
  await jp.waitForFunction(() => document.querySelectorAll('#quiz-choices .btn-choice').length === 3);
  const expJ2 = []; { // 2回目: 全問せいかい(前回の過程が残らないこと)
    for (let i = 0; i < 3; i++) {
      const info = await jp.evaluate(() => { const q = quizList[quizIdx]; return { q: q.q_text, answer: q.answer, hands: HANDS.map(h => ({ id: h.id, name: h.name })) }; });
      const ans = info.hands.find(h => h.id === info.answer);
      await jp.locator('#quiz-choices .btn-choice', { hasText: ans.name }).click();
      expJ2.push({ question: info.q, selected: ans.name, correct: ans.name, isCorrect: true });
      if (i < 2) await jp.waitForFunction(n => quizIdx === n && document.querySelectorAll('#quiz-choices .btn-choice:not([disabled])').length === 3, i + 1);
    }
    await jp.waitForFunction(() => JSON.parse(localStorage.getItem('janken_log')).length === 3);
  }
  jlog = await jp.evaluate(() => JSON.parse(localStorage.getItem('janken_log')));
  check('2回目(全問せいかい): questions は今回の3問だけ・mistakes は空', eq(jlog[2].payload.questions, expJ2) && jlog[2].payload.mistakes.length === 0 && jlog[2].payload.correct === 3, jlog[2].payload);

  section('A2. じゃんけん: 教材内きろく表示 / CSV');
  await jp.reload();
  await openRecordViaSettings(jp);
  await jp.waitForSelector('#record-history .record-history-row');
  const jRows = await jp.evaluate(() => [...document.querySelectorAll('#record-history .record-history-row')].map(r => ({ proc: !!r.querySelector('.janken-process'), title: r.querySelector('.janken-process-title') ? r.querySelector('.janken-process-title').textContent : '', items: [...r.querySelectorAll('.janken-process-row')].map(x => x.textContent), html: r.innerHTML })));
  check('3行(新しい順)', jRows.length === 3, jRows.length);
  check('最新行(全問せいかい): 見出し「もんだいごとの かてい」+ 3行 == 共有モジュール', jRows[0].proc && jRows[0].title === 'もんだいごとの かてい' && eq(jRows[0].items, JA.getProcessRows(jlog[2]).map(r => r.label + ' ' + r.value)) && jRows[0].items.every(t => /^もんだい\d .+：.+ を選んで せいかい$/.test(t)), jRows[0]);
  check('2行目(まちがえ→せいかい→まちがえ): 文言', jRows[1].items.length === 3 && /^もんだい1 .+：.+ を選んだ（せいかいは .+）$/.test(jRows[1].items[0]) && /^もんだい2 .+：.+ を選んで せいかい$/.test(jRows[1].items[1]) && /^もんだい3 .+を選んだ（せいかいは/.test(jRows[1].items[2]) && eq(jRows[1].items, JA.getProcessRows(j1).map(r => r.label + ' ' + r.value)), jRows[1].items);
  check('旧記録の行: まちがい2行 +「せいかい 4もん」・undefined/NaNなし', eq(jRows[2].items, ['まちがい1 ふるい もんだい1：グー を選んだ（せいかいは パー）', 'まちがい2 ふるい もんだい2：チョキ を選んだ（せいかいは グー）', 'せいかい 4もん']) && jRows.every(r => clean(r.html)), jRows[2].items);
  const jLocalCsv = await readDownload(jp, () => jp.locator('#record-csv-btn').click());
  const jlc = parseCsv(jLocalCsv).filter(r => r.length > 1);
  check('App-local CSV: 既存6列＋末尾に過程列(7列)', jlc[0].length === 7 && jlc[0][5] === 'まちがえた内容' && jlc[0][6] === 'もんだいごとのかてい', jlc[0]);
  check('App-local CSV: 全行7列・旧記録の「まちがえた内容」は従来どおり', jlc.every(r => r.length === 7) && jlc[1][5] === 'ふるい もんだい1 → 回答：グー／正解：パー｜ふるい もんだい2 → 回答：チョキ／正解：グー' && jlc[1][3] === '4' && jlc[1][4] === '6', jlc[1]);
  check('App-local CSV: 新記録の過程列 == 共有モジュール(「 / 」区切り)', jlc[2][6] === JA.processCsvText(j1) && jlc[2][6].includes(' / ') && jlc[3][6] === JA.processCsvText(jlog[2]), jlc[2][6]);
  console.log('  sample CSV process cell:', jlc[2][6]);

  section('A3. じゃんけん: 共通「学習のきろく」詳細 / 共通CSV');
  await openCommon();
  const jCards = cardsOf('じゃんけん まなぼう！');
  const jCount = await jCards.count();
  check('共通一覧に じゃんけん 3件', jCount === 3, jCount);
  let jNew = 0, jOld = 0, jCommonCsv = null;
  const jWant = [j1, jlog[2]].map(x => JA.getProcessRows(x).map(r => r.label + r.value));
  for (let i = 0; i < jCount; i++) {
    await jCards.nth(i).click();
    const body = await commonModalRows();
    const proc = body.filter(t => /^(もんだい\d|まちがい\d|せいかい)/.test(t));
    if (proc.length === 3 && proc[0].startsWith('もんだい')) {
      jNew++;
      check('共通詳細: 3行・教材内と同じ文言', jWant.some(w => eq(w, proc)), proc);
      if (!jCommonCsv) jCommonCsv = await readDownload(cp, () => cp.locator('.detail-csv-actions button').first().click());
    } else {
      jOld++;
      check('共通詳細(旧記録): まちがい2行+せいかい・undefined/NaNなし', eq(proc, ['まちがい1ふるい もんだい1：グー を選んだ（せいかいは パー）', 'まちがい2ふるい もんだい2：チョキ を選んだ（せいかいは グー）', 'せいかい4もん']) && body.every(clean), body);
    }
    await cp.keyboard.press('Escape');
  }
  check('新2件・旧1件を確認', jNew === 2 && jOld === 1, { jNew, jOld });
  check('共通CSV == App-local CSV の中身', eq(parseCsv(jCommonCsv).filter(r => r.length > 1), jlc));

  // ════════════════ B. ぼうさい ════════════════
  section('B. ぼうさい: 実操作 → 保存記録');
  const bp = await ctx.newPage(); watch(bp);
  await bp.goto(url('bosai-app.html'));
  await bp.evaluate(leg => { localStorage.clear(); localStorage.setItem('bosai_log', JSON.stringify([leg])); }, LEGACY_BOSAI);
  await bp.reload();
  await bp.locator('#tab-quiz').click();
  await bp.waitForSelector('#quiz-container .quiz-card');
  await bp.evaluate(n => { document.getElementById('student-name-input').value = n; }, SENTINEL);
  const nQ = await bp.evaluate(() => quizData.length);
  const bPlan = Array.from({ length: nQ }, (_, i) => i !== 1);  // Q2だけ まちがえる
  const bExp = [];
  for (let i = 0; i < nQ; i++) {
    const info = await bp.evaluate(qi => ({ q: quizData[qi].q, ans: quizData[qi].ans, choices: quizData[qi].choices }), i);
    const ci = bPlan[i] ? info.ans : (info.ans + 1) % info.choices.length;
    await bp.locator('#quiz-container .quiz-card').nth(i).locator('.quiz-btn').nth(ci).click();
    bExp.push({ situation: info.q, chosen: info.choices[ci], correct: bPlan[i], correctAnswers: [info.choices[info.ans]] });
  }
  await bp.waitForFunction(() => JSON.parse(localStorage.getItem('bosai_log')).length === 2);
  const blog = await bp.evaluate(() => JSON.parse(localStorage.getItem('bosai_log')));
  const b1 = blog[1];
  check('記録された log == 実際に選んだ内容(既存の形のまま)', eq(b1.log.map(l => ({ situation: l.situation, chosen: l.chosen, correct: l.correct, correctAnswers: l.correctAnswers })), bExp));
  check('既存フィールド不変: kind/correct/total/name', b1.kind === 'quiz' && b1.correct === nQ - 1 && b1.total === nQ && b1.name === SENTINEL, b1);
  check('旧記録は無変更', eq(blog[0], LEGACY_BOSAI));
  const bExpRows = BO.getProcessRows(b1);
  check('モジュールの過程行が全問ぶん・名前なし', bExpRows.length === nQ && bExpRows.every(r => !(r.label + r.value).includes('SENTINEL')));
  console.log('  sample row (wrong):', bExpRows[1].label, bExpRows[1].value);

  section('B2. ぼうさい: 教材内「くわしく」/ CSV');
  // 束4b: 記録の入口は、先生用タブから「設定の中の📋 この教材の きろく」(→PINの画面)へ移った
  await bp.locator('#donomanaA11yBtn').click();
  await bp.locator('#donomanaSettingsProxy').click();
  await bp.locator('#recordViewBtn').click();
  await bp.waitForTimeout(300); await bp.keyboard.press('Escape'); // 記録の鍵(RECORD-LOCK-1): 鍵なしの端末は直接開く。初回の案内だけ閉じる
  await bp.waitForSelector('#teacher-dash', { state: 'visible' });
  await bp.waitForFunction(() => document.querySelectorAll('button[onclick^="toggleDetail"]').length >= 2);
  const bDetail = await bp.evaluate(() => [...document.querySelectorAll('tr[id^="detail-"]')].map(tr => ({ id: tr.id, text: tr.textContent, html: tr.innerHTML })));
  const detNew = bDetail.find(d => d.id === 'detail-' + b1.id), detOld = bDetail.find(d => d.id === 'detail-9001');
  check('新記録の くわしく に 見出し「ばめんごとの かてい」と全問ぶんの行', !!detNew && detNew.text.includes('ばめんごとの かてい') && bExpRows.every(r => detNew.text.includes(r.label + ' ' + r.value)), detNew && detNew.text.slice(-300));
  check('旧記録の くわしく も崩れない(過程行1つ・undefined/NaNなし)', !!detOld && detOld.text.includes('ふるい ばめん：あたまを まもる を選んで せいかい') && clean(detOld.html), detOld && detOld.text);
  check('★過程の行の中に生徒名なし', (() => { const t = detNew.text; const i = t.indexOf('ばめんごとの かてい'); return i >= 0 && !t.slice(i).includes('SENTINEL'); })());
  const bCsvText = await readDownload(bp, () => bp.locator('button[onclick="exportCSV()"]').click());
  const bc = parseCsv(bCsvText).filter(r => r.length > 1);
  const procIdx = bc[0].indexOf('ばめんごとのかてい');
  check('App-local CSV: 過程列は末尾(Q列の後ろ)', procIdx === bc[0].length - 1 && bc[0].slice(0, 8).join('|') === '日付|時刻|なまえ|種別|てんさい・もくひょう|せいかい|もんだいすう|スコア', bc[0]);
  check('App-local CSV: 全行同じ列数', bc.every(r => r.length === bc[0].length));
  const bRowNew = bc.find(r => r[7] !== undefined && r[3] === 'クイズ'), bRowOld = bc.find(r => r[3] === 'たいけん');
  check('App-local CSV: 新記録の過程列 == 共有モジュール', bRowNew[procIdx] === BO.processCsvText(b1) && bRowNew[procIdx].includes(' / '));
  check('App-local CSV: 旧記録の過程列も出る', bRowOld[procIdx] === 'ばめん1 ふるい ばめん：あたまを まもる を選んで せいかい', bRowOld[procIdx]);
  check('★CSVの過程列に生徒名なし(既存のなまえ列は従来どおり)', bc.slice(1).every(r => !r[procIdx].includes('SENTINEL')) && bc.slice(1).some(r => r[2].includes('SENTINEL')));
  check('Q列(既存)は不変', bRowNew[8] === b1.log[0].situation && bRowNew[9] === b1.log[0].chosen && bRowNew[10] === '○' && bRowNew[13] === '×');

  section('B3. ぼうさい: 共通「学習のきろく」詳細');
  await openCommon();
  const bCards = cardsOf('ぼうさいたんけんたい');
  const bCount = await bCards.count();
  check('共通一覧に ぼうさい 2件', bCount === 2, bCount);
  let bN = 0, bO = 0, anyName = false, anyCsvBtn = false;
  for (let i = 0; i < bCount; i++) {
    await bCards.nth(i).click();
    const body = await commonModalRows();
    if (body.join('').includes('SENTINEL')) anyName = true;
    if (await cp.locator('.detail-csv-actions button').count() > 0) anyCsvBtn = true;
    const proc = body.filter(t => /^ばめん\d/.test(t));
    if (proc.length === nQ) { bN++; check('共通詳細: 全問ぶん・教材内と同じ文言', eq(proc, bExpRows.map(r => r.label + r.value)), proc); }
    else { bO++; check('共通詳細(旧記録): 1行', eq(proc, ['ばめん1ふるい ばめん：あたまを まもる を選んで せいかい']) && body.every(clean), body); }
    await cp.keyboard.press('Escape');
  }
  check('新1件・旧1件を確認', bN === 1 && bO === 1, { bN, bO });
  check('★共通詳細のどこにも生徒名が出ない(表示範囲を広げていない)', anyName === false);
  check('共通CSVボタンは追加していない(名前を共通経路へ広げない)', anyCsvBtn === false);

  // ════════════════ C. みーつけた ════════════════
  section('C. みーつけた: 実操作 → 保存記録');
  const mp = await ctx.newPage(); watch(mp);
  await mp.goto(url('mitsukete-touch-app.html'));
  await mp.evaluate(leg => { localStorage.clear(); localStorage.setItem('mitsukete_touch_log', JSON.stringify([leg])); }, LEGACY_MITSU);
  await mp.reload();
  await mp.locator('.level-btn[data-level="3"]').click();
  const ready = () => mp.waitForFunction(() => canonical.phase === 'ready');
  async function clickSpot(wantTarget, skip) {
    await ready();
    await mp.waitForTimeout(450); // 連打ロック(ACTIVATION_LOCK_MS)を越える
    const id = await mp.evaluate(a => { const [t, s] = a; const its = currentItems.filter(i => (i.role === 'target') === t && !(s || []).includes(i.id)); return its[0].id; }, [wantTarget, skip || []]);
    await mp.locator(`.mt-hidespot[data-item-id="${id}"]`).click();
    return id;
  }
  // 試行A: 2回まちがえて → みつけた
  let triedA = [];
  triedA.push(await clickSpot(false, triedA)); triedA.push(await clickSpot(false, triedA)); await clickSpot(true);
  await mp.waitForFunction(() => canonical.phase === 'ready' && currentItems.every(i => !i.active));
  // 試行B: 1回でみつけた
  await clickSpot(true);
  await mp.waitForFunction(() => canonical.phase === 'ready' && currentItems.every(i => !i.active));
  // 試行C: 1回まちがえて、みつけないまま終える
  await clickSpot(false);
  await ready();
  const mlog = await mp.evaluate(() => JSON.parse(localStorage.getItem('mitsukete_touch_log')));
  check('記録は 旧1 + 新5(選択ごと1件・形式は従来どおり)', mlog.length === 6 && mlog.slice(1).every(e => e.schemaVersion === 1 && 'responseTime' in e && 'trialIndex' in e && 'targetPosition' in e), mlog.length);
  check('旧記録は無変更', eq(mlog[0], LEGACY_MITSU));
  const nl = mlog.slice(1);
  check('選択の並び: other,other,target | target | other', nl.map(e => e.itemRole).join() === 'other,other,target,target,other', nl.map(e => e.itemRole));
  // 期待値は保存された記録から、モジュールを使わずに組み立てる
  const sec = ms => (Math.round(ms / 100) / 10).toFixed(1);
  const expTrials = [
    { label: 'しこう' + nl[0].trialIndex + 'は', value: `${nl[2].targetPosition}：${nl[0].selectedPosition}、${nl[1].selectedPosition}、${nl[2].selectedPosition} を選んで、やりなおして みつけた（${sec(nl[2].responseTime)}びょう）` },
    { label: 'しこう' + nl[3].trialIndex + 'は', value: `${nl[3].targetPosition}：${nl[3].selectedPosition} を選んで みつけた（${sec(nl[3].responseTime)}びょう）` },
    { label: 'しこう' + nl[4].trialIndex + 'は', value: `${nl[4].targetPosition}：${nl[4].selectedPosition} を選んだ（みつける前に おわった）` }
  ];
  check('試行の束ね方(3試行)・文言が保存記録どおり', eq(MI.getTrialRows(nl), expTrials), MI.getTrialRows(nl));
  check('旧記録(1件だけ)もしこう行になる', MI.getTrialRows([LEGACY_MITSU]).length === 1);
  console.log('  sample trials:', JSON.stringify(expTrials));

  section('C2. みーつけた: 教材内きろく表示 / CSV');
  await mp.reload();
  await openRecordViaSettings(mp); // RECORD-ENTRY-UNIFY-3: 入口変更に伴う手順の更新(設定 →「この教材の きろく」)
  await mp.waitForSelector('#recordsView', { state: 'visible' });
  const mItems = await mp.evaluate(() => [...document.querySelectorAll('#recordsList .record-item')].map(it => ({ lines: [...it.children].map(c => c.textContent), html: it.innerHTML })));
  check('セッション2件(新しい順: 今回 → 旧記録)', mItems.length === 2, mItems.length);
  const newItem = mItems[0];
  const hIdx = newItem.lines.indexOf('しこうごとの かてい');
  check('今回のセッション: 見出し「しこうごとの かてい」+ 3行が教材内に出る', hIdx > 0 && eq(newItem.lines.slice(hIdx + 1), expTrials.map(r => r.label + ' ' + r.value)), newItem.lines);
  check('旧記録のセッションも崩れない(1行)・undefined/NaNなし', mItems[1].lines.includes('しこうごとの かてい') && mItems.every(i => clean(i.html)), mItems[1].lines);
  check('既存の要約行は不変(活動時間・みつけた回数・働きかけ回数)', /^活動時間：約\d+秒 ／ みつけた回数：2回 ／ 働きかけ回数：5回 ／ 主な入力：/.test(newItem.lines[1]), newItem.lines[1]);
  const mLocalCsv = await readDownload(mp, () => mp.evaluate(() => document.getElementById('recordsCsvBtn').click()));
  const mlc = parseCsv(mLocalCsv).filter(r => r.length > 1);
  check('App-local CSV: 既存10列＋末尾に過程列(11列)', mlc[0].length === 11 && mlc[0][9] === 'trial' && mlc[0][10] === 'しこうごとのかてい', mlc[0]);
  check('App-local CSV: 全行11列・既存列は従来どおり', mlc.every(r => r.length === 11) && mlc[2][3] === nl[0].selectedPosition && mlc[2][4] === 'ほかのばしょ' && mlc[4][4] === 'みつけた' && mlc[2][6] === String(nl[0].responseTime) && mlc[2][8] === nl[0].targetPosition, mlc[2]);
  check('App-local CSV: 過程セルは試行を閉じる行だけ(旧記録の行は自分の1試行)', mlc[1][10] !== '' && mlc[2][10] === '' && mlc[3][10] === '' && mlc[4][10] === expTrials[0].label + ' ' + expTrials[0].value && mlc[5][10] === expTrials[1].label + ' ' + expTrials[1].value && mlc[6][10] === expTrials[2].label + ' ' + expTrials[2].value, mlc.map(r => r[10]));
  check('App-local CSV: 過程セル == 共有モジュール', eq(mlc.slice(1).map(r => r[10]), MI.processCsvCells(mlog)));

  section('C3. みーつけた: 共通「学習のきろく」詳細 / 共通CSV');
  await openCommon();
  const mCards = cardsOf('どこかな？みーつけた！');
  const mCount = await mCards.count();
  check('共通一覧に みーつけた 6件(選択ごと1件・従来どおり)', mCount === 6, mCount);
  const seen = []; let mCommonCsv = null;
  for (let i = 0; i < mCount; i++) {
    await mCards.nth(i).click();
    const body = await commonModalRows();
    check('共通詳細: undefined/NaNなし', body.every(clean), body);
    seen.push(body.filter(t => /^しこう\d*は/.test(t)));
    if (!mCommonCsv) mCommonCsv = await readDownload(cp, () => cp.locator('.detail-csv-actions button').first().click());
    await cp.keyboard.press('Escape');
  }
  const flat = seen.flat().sort();
  const wantFlat = [...expTrials.map(r => r.label + r.value), 'しこう1は' + MI.getTrialRows([LEGACY_MITSU])[0].value].sort();
  check('試行を閉じる記録(新3＋旧1)にだけ過程行が出て、他(途中のまちがい2件)は出ない', flat.length === 4 && eq(flat, wantFlat) && seen.filter(a => a.length === 0).length === 2, { seen });
  check('共通CSV == App-local CSV の中身', eq(parseCsv(mCommonCsv).filter(r => r.length > 1), mlc));

  section('D. 全体');
  check('no uncaught page errors in any page', errors.length === 0, errors);
  await browser.close();
  console.log(`\n${pass + fail} checks run, ${pass} passed, ${fail} failed.`);
  console.log(fail === 0 ? 'ALL PASS.' : 'FAILURES PRESENT.');
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('TEST HARNESS ERROR', e); process.exit(2); });
