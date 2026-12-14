#!/usr/bin/env node
// すごろくの「きろく」ボタンの配置直し・ゲーム画面下部の重なり直し・最終順位の記録 — 実ブラウザ検証。
//
// 実際の sugoroku-app.html と learning-records.html を file:// で開き(headless Chromium / Playwright for Node)、
// 合成データだけで次を確認する。iPad Safari などの実機確認ではない(自動の確認のみ)。
//  A. 画面ごとの「📋 きろく」ボタン(開始画面=出る・ゲーム画面=出ない・結果画面=出る)と、
//     iPad横/縦・iPhone横/縦 × マス数20/32/48 での重なり(交差面積)の数値確認
//  B. 実際に遊んで(クリック)保存される順位(ゴール順・同マス同順位・CPUの呼び方・途中の記録)と、
//     教材内の表示・CSV・共通の学習のきろくの同じ文言、旧記録・自由入力(プレイヤー名)の扱い
// テスト用に行うのは、ゴール順や同順位を確実に作るためのプレイヤー位置の設定(players[].pos)と、
// イベントの無いマスにする設定(board[i].ev=null)だけ。さいころ・ゴール・保存は実際の操作。
// Usage: node tools/record-dashboard-poc/process-record-sugoroku-rank-realbrowser-test.js
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..', '..');
const url = f => 'file://' + path.join(ROOT, f);
const SG = require(path.join(ROOT, 'assets/js/sugoroku-record-detail.js'));

let pass = 0, fail = 0;
function check(label, ok, detail) { if (ok) { pass++; console.log('  [OK  ]', label); } else { fail++; console.log('  [FAIL]', label, detail !== undefined ? '— ' + JSON.stringify(detail) : ''); } }
function section(t) { console.log('\n=== ' + t + ' ==='); }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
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
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sgrank-')), 'out.csv');
  await dl.saveAs(p);
  return fs.readFileSync(p, 'utf8');
}
const SENT_NAME = 'ひみつSENTINEL名前';
const area = (a, b) => { const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); return (w > 0 && h > 0) ? Math.round(w * h) : 0; };

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const watch = pg => { pg.on('pageerror', e => errors.push(String(e))); };

  // ════════════════ A. 重なりの数値確認 ════════════════
  section('A. 画面ごとのボタンの出し分けと、重なり(交差面積 px²)');
  const VPS = [['iPad横', 1180, 820], ['iPad縦', 820, 1180], ['iPhone横', 844, 390], ['iPhone縦', 390, 844]];
  const snap = pg => pg.evaluate(() => {
    const R = sel => { const e = document.querySelector(sel); if (!e) return null; const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden') return null; const r = e.getBoundingClientRect(); return (r.width > 0 && r.height > 0) ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null; };
    const bw = document.getElementById('bwrap').getBoundingClientRect();
    // 盤面のマスのうち、盤面の枠(スクロールの窓)から実際に見えている部分だけを数える
    const cells = [...document.querySelectorAll('#clayer > *')].map(e => { const r = e.getBoundingClientRect(); const o = { left: Math.max(r.left, bw.left), top: Math.max(r.top, bw.top), right: Math.min(r.right, bw.right), bottom: Math.min(r.bottom, bw.bottom) }; return (bw.width > 0 && o.right > o.left && o.bottom > o.top) ? o : null; }).filter(Boolean);
    return { nav: R('#donomanaRecordNavBtn'), gear: R('#donomanaA11yBtn'), rec: R('#donomanaProcessRecordBtn'), roll: R('#rollbtn'), go: R('#gobtn'), banner: R('.gbanner'), rbtn: R('#rbtn'), cells };
  });
  const table = [];
  for (const [vn, w, h] of VPS) for (const cells of [20, 32, 48]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'ja-JP' });
    const pg = await ctx.newPage(); watch(pg);
    await pg.goto(url('sugoroku-app.html')); await pg.waitForSelector('#gobtn');
    // 開始画面: いちばん下までスクロールして、最後の操作ボタン(かわりばんこであそぶ)が固定ボタンの下に隠れないか
    const s0 = await snap(pg);
    await pg.evaluate(() => { const s = document.getElementById('setup'); s.scrollTop = s.scrollHeight; });
    await pg.waitForTimeout(150);
    const s1 = await snap(pg);
    const setupOverlap = ['nav', 'gear', 'rec'].reduce((m, k) => m + (s1[k] && s1.go ? area(s1[k], s1.go) : 0), 0) + (s0.nav && s0.gear ? area(s0.nav, s0.gear) : 0) + (s0.rec && s0.gear ? area(s0.rec, s0.gear) : 0) + (s0.rec && s0.nav ? area(s0.rec, s0.nav) : 0);
    const recSetup = s0.rec ? { w: Math.round(s0.rec.right - s0.rec.left), h: Math.round(s0.rec.bottom - s0.rec.top) } : null;
    // ゲーム画面
    await pg.click('#tc-grid .t-opt[data-c="' + cells + '"]');
    await pg.evaluate(() => document.getElementById('gobtn').click()); await pg.waitForTimeout(2400);
    const g = await snap(pg);
    const names = ['nav', 'gear', 'roll'];
    const pair = (a, b) => (g[a] && g[b]) ? area(g[a], g[b]) : 0;
    const cellsHit = n => g[n] ? g.cells.reduce((m, c) => m + area(g[n], c), 0) : 0;
    const gameRow = { navGear: pair('nav', 'gear'), gearRoll: pair('gear', 'roll'), navRoll: pair('nav', 'roll'), cellNav: cellsHit('nav'), cellGear: cellsHit('gear'), cellRoll: cellsHit('roll'), cellN: await pg.evaluate(() => nC), recShown: !!g.rec };
    // 結果画面(全員ゴール済みにして showGoal を呼ぶ。表示の確認用)
    await pg.evaluate(() => { players.forEach((q, i) => { q.done = true; finOrd.push(i); }); showGoal(); }); await pg.waitForTimeout(500);
    const r = await snap(pg);
    const goalOverlap = ['nav', 'gear', 'rec'].reduce((m, k) => m + (r[k] ? area(r[k], r.banner || { left: 0, top: 0, right: 0, bottom: 0 }) + (r.rbtn ? area(r[k], r.rbtn) : 0) : 0), 0) + (r.nav && r.gear ? area(r.nav, r.gear) : 0) + (r.rec && r.gear ? area(r.rec, r.gear) : 0) + (r.rec && r.nav ? area(r.rec, r.nav) : 0);
    const recGoal = r.rec ? { w: Math.round(r.rec.right - r.rec.left), h: Math.round(r.rec.bottom - r.rec.top) } : null;
    const row = { vp: vn + ' ' + w + 'x' + h, cells, cellN: gameRow.cellN, setup: setupOverlap, game: gameRow.navGear + gameRow.gearRoll + gameRow.navRoll + gameRow.cellNav + gameRow.cellGear + gameRow.cellRoll, goal: goalOverlap };
    table.push(row);
    check(vn + ' ' + cells + 'マス(' + gameRow.cellN + '): 開始画面=左下の「きろく」なし・重なり0 / ゲーム画面=「きろく」なし・マスと下部要素・歯車とリンク・歯車と「さいころ！」の重なり0 / 結果画面=左下の「きろく」なし・重なり0',
      recSetup === null && setupOverlap === 0 && gameRow.recShown === false && row.game === 0 && recGoal === null && goalOverlap === 0, { row, gameRow, recSetup, recGoal });
    await ctx.close();
  }
  console.log('\n  重なりの数値(交差面積 px²。すべて 0 であること)');
  console.log('  ' + ['画面サイズ', 'マス', '開始画面', 'ゲーム画面', '結果画面'].join(' | '));
  table.forEach(t => console.log('  ' + [t.vp, t.cellN, t.setup, t.game, t.goal].join(' | ')));

  // ════════════════ B. 実際に遊んで順位を確認 ════════════════
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 1000 }, locale: 'ja-JP', acceptDownloads: true });
  const sp = await ctx.newPage(); watch(sp);
  const lsGet = (pg, key) => pg.evaluate(k => JSON.parse(localStorage.getItem(k) || '[]'), key);
  const goalOn = () => sp.evaluate(() => document.getElementById('goalmod').classList.contains('on'));
  async function openGame(players, cpus) {
    await sp.goto(url('sugoroku-app.html')); await sp.waitForSelector('#gobtn');
    if (players > 1) await sp.locator('#pc-grid > *').nth(players - 1).click();
    if (cpus > 0) await sp.locator('#cpu-grid > *').nth(cpus).click();
    if (players > 1) await sp.locator('#name-input-0').fill(SENT_NAME);
    await sp.locator('#gobtn').click();
    await sp.waitForFunction(() => gActive === true && document.getElementById('rollbtn') && !document.getElementById('rollbtn').disabled, null, { timeout: 15000 });
    await sp.evaluate(() => { for (let i = 1; i < nC - 1; i++) board[i].ev = null; });   // イベントのないマスにする(順位の確認を安定させるためのテスト用の設定)
  }
  async function rollOnce() {
    await sp.waitForFunction(() => (!rolling && !document.getElementById('rollbtn').disabled) || document.getElementById('goalmod').classList.contains('on'), null, { timeout: 30000 });
    if (await goalOn()) return;
    await sp.locator('#rollbtn').click();
    await sp.waitForFunction(() => document.getElementById('goalmod').classList.contains('on') || (!rolling && !document.getElementById('rollbtn').disabled) || document.getElementById('evmod').classList.contains('on'), null, { timeout: 30000 });
    if (await sp.evaluate(() => document.getElementById('evmod').classList.contains('on'))) { await sp.locator('#evok').click(); await sp.waitForFunction(() => !rolling || document.getElementById('goalmod').classList.contains('on'), null, { timeout: 30000 }); }
    await sp.waitForTimeout(250);
  }
  const recBtnShown = () => sp.evaluate(() => { const b = document.getElementById('donomanaProcessRecordBtn'); return !!b && getComputedStyle(b).display !== 'none'; });
  // RECORD-ENTRY-UNIFY-2A: 左下の「📋 きろく」は廃止。記録は 歯車 → せってい → 「📋 この教材の きろく」から開く(入口変更に伴う手順の更新)。
  const openRecordFromSettings = async () => { await sp.locator('#donomanaA11yBtn').click(); await sp.waitForTimeout(300); await sp.locator('#donomanaSettingsProxy').click(); await sp.waitForTimeout(500); await sp.locator('#recordViewBtn').click(); await sp.waitForSelector('#donomanaProcessRecordList', { state: 'visible' }); };
  const leaveRecordSettings = async () => { await sp.keyboard.press('Escape'); await sp.waitForTimeout(200); await sp.locator('#setcl').click(); await sp.waitForTimeout(300); };

  section('B1. ふたりで遊ぶ: プレイヤー2が先にゴール → プレイヤー1がゴール(ゴール順の順位)');
  await sp.goto(url('sugoroku-app.html')); await sp.evaluate(() => localStorage.clear());
  await openGame(2, 0);
  check('ゲーム画面では「📋 きろく」が出ない', (await recBtnShown()) === false);
  await sp.evaluate(() => { players[0].pos = 0; players[1].pos = nC - 2; });
  let guard = 0; while (!(await sp.evaluate(() => finOrd.length >= 1)) && guard++ < 12) await rollOnce();
  check('プレイヤー2が先にゴールした(finOrd=[1])', await sp.evaluate(() => finOrd.length === 1 && finOrd[0] === 1));
  await rollOnce();   // プレイヤー1の手番(ここで途中の記録が保存される)
  const mid = (await lsGet(sp, 'sugoroku_log'))[0].payload;
  check('途中の保存: finished=false・順位は プレイヤー2=1位(ゴール済み)・プレイヤー1=2位(未ゴール・位置つき)', mid.finished === false && eq(mid.ranks.map(r => [r.who, r.rank, r.done]), [['プレイヤー2', 1, true], ['プレイヤー1', 2, false]]) && typeof mid.ranks[1].pos === 'number', mid.ranks);
  check('★ゲーム中も「📋 きろく」は出ない', (await recBtnShown()) === false);
  await sp.evaluate(() => { players[0].pos = nC - 2; });
  guard = 0; while (!(await goalOn()) && guard++ < 12) await rollOnce();
  await sp.waitForFunction(() => document.getElementById('goalmod').classList.contains('on'), null, { timeout: 30000 }); await sp.waitForTimeout(500);
  check('結果画面にも左下の「📋 きろく」は出ない(入口は設定の中)', (await recBtnShown()) === false);
  const log1 = await lsGet(sp, 'sugoroku_log');
  const g1 = log1[0].payload;
  check('ゴール済みの保存: finished=true・1位=ゴールした人(プレイヤー2)・2位=プレイヤー1・両方 done', g1.finished === true && eq(g1.ranks.map(r => [r.who, r.rank, r.done]), [['プレイヤー2', 1, true], ['プレイヤー1', 2, true]]), g1.ranks);
  check('既存の保存(cells/players/turnCount/turns)は従来どおり・ranks だけが増えた', g1.cells === 20 && g1.players === 2 && typeof g1.turnCount === 'number' && Array.isArray(g1.turns) && g1.turns.length === g1.turnCount, Object.keys(g1));
  check('★プレイヤー名(自由入力)は記録に出ない', !JSON.stringify(log1).includes('SENTINEL') && !JSON.stringify(log1).includes('ひみつ'));
  // 入口変更に伴う手順の更新: 結果画面は全画面の幕が歯車を覆うため、「もういちど」で開始画面へ戻ってから、設定の「この教材の きろく」を開く
  await sp.locator('#rbtn').click();
  await openRecordFromSettings();
  const view1 = await sp.evaluate(() => [...document.querySelectorAll('#donomanaProcessRecordList > div')].map(d => [...d.children].map(c => c.textContent)));
  check('結果画面の「きろく」: さいしゅうじゅんい 1い プレイヤー2・2い プレイヤー1 が先頭に出る(要約文は従来どおり)', view1.length === 1 && view1[0][0].includes('すごろく 20マス 2にん') && view1[0][0].includes('（ゴール）') && view1[0][1] === 'さいしゅうじゅんい 1い プレイヤー2・2い プレイヤー1' && view1[0][2] === 'さいころを ふった じゅんばん', view1);
  await leaveRecordSettings();
  check('開始画面に戻っても左下の「📋 きろく」は出ない', (await recBtnShown()) === false);

  section('B2. ふたりで遊ぶ: 途中で離れる(同じマスは同順位・いまの じゅんい)');
  await openGame(2, 0);
  // 同じマスの同順位を確実に作るため、ふたりを同じマスに置き、教材の保存処理(sgRecSave)でそのときの順位を保存させる(さいころで動くと位置が変わるため)
  await sp.evaluate(() => { players[0].pos = 5; players[1].pos = 5; sgRecSave(); });
  await sp.reload(); await sp.waitForSelector('#gobtn');
  const log2 = await lsGet(sp, 'sugoroku_log');
  const g2 = log2[1].payload;
  check('途中の記録が1件残る(finished=false)・同じマスは同順位(両方1位)・未ゴール', log2.length === 2 && g2.finished === false && eq(g2.ranks.map(r => [r.who, r.rank, r.done]), [['プレイヤー1', 1, false], ['プレイヤー2', 1, false]]), g2.ranks);

  section('B3. 1人 + CPU1: CPUの呼び方(CPU1)・ゴール順');
  await openGame(1, 1);
  await sp.evaluate(() => { players[0].pos = nC - 2; players[1].pos = nC - 3; });
  guard = 0; while (!(await goalOn()) && guard++ < 20) { await sp.waitForTimeout(300); await rollOnce(); }
  await sp.waitForFunction(() => document.getElementById('goalmod').classList.contains('on'), null, { timeout: 90000 }); await sp.waitForTimeout(500);
  const log3 = await lsGet(sp, 'sugoroku_log');
  const g3 = log3[2].payload;
  check('1位=プレイヤー1(先にゴール)・2位=CPU1・固定の呼び方', g3.finished === true && eq(g3.ranks.map(r => [r.who, r.rank, r.done]), [['プレイヤー1', 1, true], ['CPU1', 2, true]]), g3.ranks);

  section('B4. 旧記録(順位なし)を足して、教材内・CSV・共通画面');
  const legacy = { timestamp: '2026-12-12T03:00:00.000Z', appId: 'sugoroku-app', activity: 'game', inputMethod: null, schemaVersion: 1, payload: { cells: 20, players: 2, turnCount: 1, finished: true, durationSec: 5, turns: [{ n: 1, who: 'プレイヤー1', dice: 3, from: 0, to: 3, event: '' }] } };
  await sp.evaluate(l => { const a = JSON.parse(localStorage.getItem('sugoroku_log')); a.unshift(l); localStorage.setItem('sugoroku_log', JSON.stringify(a)); }, legacy);
  await sp.reload(); await sp.waitForSelector('#gobtn');
  const all = await lsGet(sp, 'sugoroku_log');
  await openRecordFromSettings();
  const view = await sp.evaluate(() => [...document.querySelectorAll('#donomanaProcessRecordList > div')].map(d => [...d.children].map(c => c.textContent)));
  check('4件・新しい順(旧記録は最後)', view.length === 4 && view[3][0].includes('12/12 03:00'), view.map(v => v[0]));
  const rankLineOf = lines => lines.find(t => t.startsWith('さいしゅうじゅんい') || t.startsWith('いまの じゅんい'));
  check('教材内: ゴール(1位プレイヤー1・2位CPU1)・途中(同順位)・ふたりゴール・旧記録(順位の行なし)', rankLineOf(view[0]) === 'さいしゅうじゅんい 1い プレイヤー1・2い CPU1' && rankLineOf(view[1]) === 'いまの じゅんい（とちゅうまで） 1い プレイヤー1・1い プレイヤー2' && rankLineOf(view[2]) === 'さいしゅうじゅんい 1い プレイヤー2・2い プレイヤー1' && rankLineOf(view[3]) === undefined, view.map(rankLineOf));
  check('旧記録は過程の行も従来どおり出る(壊れない)', view[3].includes('さいころを ふった じゅんばん') && view[3].some(t => t.startsWith('1かいめ')));
  // 読みやすさ直し: 順位の行(帯・太字・ティールの見出し)と過程の行(行間広め)の見分け(教材内)
  const lum = c => { const m = c.match(/\d+/g).map(Number); const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const inSt = await sp.evaluate(() => {
    const cs = e => getComputedStyle(e);
    const bands = [...document.querySelectorAll('#donomanaProcessRecordList .result-row')];
    const procs = [...document.querySelectorAll('#donomanaProcessRecordList .process-row')];
    const heads = [...document.querySelectorAll('#donomanaProcessRecordList > div > div')].filter(d => d.textContent === 'さいころを ふった じゅんばん');
    const b = bands[0];
    return { nBands: bands.length, band: b && { bg: cs(b).backgroundColor, w: cs(b.children[0]).fontWeight, vw: cs(b.children[1]).fontWeight, lc: cs(b.children[0]).color, vc: cs(b.children[1]).color, mb: parseFloat(cs(b).marginBottom), bl: cs(b).borderLeftWidth },
      proc: procs[0] && { lh: parseFloat(cs(procs[0]).lineHeight), fs: parseFloat(cs(procs[0]).fontSize), pt: parseFloat(cs(procs[0]).paddingTop), fw: cs(procs[0]).fontWeight, bg: cs(procs[0]).backgroundColor }, nHeads: heads.length, headColor: heads[0] && cs(heads[0]).color, headWeight: heads[0] && cs(heads[0]).fontWeight };
  });
  check('教材内: 順位の行に帯(背景色)・太字・ティールの見出し・下の余白がある', inSt.band && inSt.band.bg !== 'rgba(0, 0, 0, 0)' && Number(inSt.band.w) >= 700 && Number(inSt.band.vw) >= 700 && inSt.band.lc !== inSt.band.vc && inSt.band.mb >= 12 && parseFloat(inSt.band.bl) >= 4, inSt.band);
  check('教材内: 順位の帯の上の文字のコントラスト 4.5 以上(見出し・値とも)', inSt.band && contrast(inSt.band.lc, inSt.band.bg) >= 4.5 && contrast(inSt.band.vc, inSt.band.bg) >= 4.5, inSt.band);
  check('教材内: 順位の行は 順位のある記録の数(3件)だけ・旧記録と1人用には出ない', inSt.nBands === 3, inSt.nBands);
  check('教材内: 過程の行は帯なし・太字でない・行間が広い(1.7倍以上)・見出しはティールで太字', inSt.proc && inSt.proc.bg === 'rgba(0, 0, 0, 0)' && Number(inSt.proc.fw) < 700 && inSt.proc.lh / inSt.proc.fs >= 1.7 && inSt.nHeads === 3 && Number(inSt.headWeight) >= 700, inSt);
  const csvIn = await readDownload(sp, () => sp.locator('#donomanaProcessRecordCsv').click());
  const rows = parseCsv(csvIn).filter(r => r.length > 1);
  check('CSV: 8列・見出し「さいしゅうじゅんい」が過程列の直前・既存の列は変わらない', rows[0].length === 8 && rows.every(r => r.length === 8) && rows[0].slice(0, 6).join(',') === '日付,時刻,マスのかず,にんずう,てばん,ゴール' && rows[0][6] === 'さいしゅうじゅんい' && rows[0][7] === 'さいころをふったじゅんばん', rows[0]);
  const rk = all.map((e, i) => rows[1 + i][6]);
  check('CSVの順位の欄(保存順): 旧記録=空・ゴール=内容・途中=いまの内容', eq(rk, ['', '1い プレイヤー2・2い プレイヤー1', '1い プレイヤー1・1い プレイヤー2', '1い プレイヤー1・2い CPU1']), rk);
  check('CSVの過程列は従来どおり(順位を含まない)', rows.slice(1).every((r, i) => r[7] === SG.processCsvText(all[i]) && !r[7].includes('じゅんい')));
  check('★CSVにプレイヤー名(自由入力)は出ない', !csvIn.includes('SENTINEL'));
  await sp.keyboard.press('Escape');

  // 共通の学習のきろく
  const cp = await ctx.newPage(); watch(cp);
  await cp.goto(url('learning-records.html')); await cp.selectOption('#filter-period', 'all'); await cp.waitForSelector('.record-card');
  const cards = cp.locator('.record-card', { has: cp.locator('.record-app', { hasText: /^すごろく$/ }) });
  const n = await cards.count();
  const cStyles = []; const seen = []; let commonCsv = null; let leaked = false;
  for (let i = 0; i < n; i++) {
    await cards.nth(i).click();
    const body = await cp.evaluate(() => [...document.querySelectorAll('#detail-modal-body > *')].map(x => x.textContent));
    if (body.join('\n').includes('SENTINEL')) leaked = true;
    cStyles.push(await cp.evaluate(() => { const cs = e => getComputedStyle(e); const r = document.querySelector('#detail-modal-body .detail-row--result'); const sec = document.querySelector('#detail-modal-body .detail-section'); const p = document.querySelector('#detail-modal-body .detail-row--process'); const pl = p && p.querySelector('.dl');
      return { result: r && { bg: cs(r).backgroundColor, lw: cs(r.querySelector('.dl')).fontWeight, vw: cs(r.querySelector('.dv')).fontWeight, lc: cs(r.querySelector('.dl')).color, vc: cs(r.querySelector('.dv')).color, mb: parseFloat(cs(r).marginBottom) }, section: sec && { text: sec.textContent, w: cs(sec).fontWeight, c: cs(sec).color }, proc: p && { lh: parseFloat(cs(p).lineHeight), fs: parseFloat(cs(pl).fontSize), pt: parseFloat(cs(p).paddingTop), bg: cs(p).backgroundColor } }; }));
    seen.push(body.find(t => t.startsWith('さいしゅうじゅんい') || t.startsWith('いまの じゅんい')) || null);
    if (!commonCsv && await cp.locator('.detail-csv-actions button').count() > 0) commonCsv = await readDownload(cp, () => cp.locator('.detail-csv-actions button').first().click());
    await cp.keyboard.press('Escape');
  }
  check('共通の学習のきろく: 4件・順位の行は教材内と同じ文(連結)・旧記録には出ない', n === 4 && eq(seen.filter(Boolean).sort(), ['いまの じゅんい（とちゅうまで）1い プレイヤー1・1い プレイヤー2', 'さいしゅうじゅんい1い プレイヤー1・2い CPU1', 'さいしゅうじゅんい1い プレイヤー2・2い プレイヤー1'].sort()) && seen.filter(x => x === null).length === 1, seen);
  const withRank = cStyles.filter(x => x.result);
  check('共通画面: 順位のある記録(3件)だけ順位の行に帯・太字・ティールの見出し・下の余白がある。旧記録には出ない', withRank.length === 3 && withRank.every(x => x.result.bg !== 'rgba(0, 0, 0, 0)' && Number(x.result.lw) >= 700 && Number(x.result.vw) >= 700 && x.result.lc !== x.result.vc && x.result.mb >= 12), cStyles.map(x => x.result));
  check('共通画面: 順位の帯の上の文字のコントラスト 4.5 以上', withRank.every(x => contrast(x.result.lc, x.result.bg) >= 4.5 && contrast(x.result.vc, x.result.bg) >= 4.5), withRank.map(x => x.result));
  check('共通画面: 見出し「さいころを ふった じゅんばん」(太字・ティール)が過程の前に1つ出る', cStyles.length === 4 && cStyles.filter(x => x.section).length === 3 && cStyles.filter(x => x.section).every(x => x.section.text === 'さいころを ふった じゅんばん' && Number(x.section.w) >= 700 && x.section.c !== 'rgba(0, 0, 0, 0)'), cStyles.map(x => x.section));
  check('共通画面: 過程の行は帯なし・行間が広い(1.7倍以上)', cStyles.filter(x => x.proc).length === 3 && cStyles.filter(x => x.proc).every(x => x.proc && x.proc.bg === 'rgba(0, 0, 0, 0)' && x.proc.lh / x.proc.fs >= 1.7 && x.proc.pt >= 12), cStyles.map(x => x.proc));
  check('共通のCSV == 教材内CSV(順位の列まで同じ)', commonCsv && eq(parseCsv(commonCsv).filter(r => r.length > 1), rows));
  check('★共通画面にもプレイヤー名(自由入力)は出ない', leaked === false);
  const summaries = await cards.evaluateAll(els => els.map(e => e.innerText));
  check('共通の要約文(既存)は変わらない', summaries.every(t => /すごろくを\d+回さいころを振って(ゴールしました|遊びました)/.test(t)), summaries.map(t => t.slice(0, 80)));

  check('ページエラーなし', errors.length === 0, errors);
  await browser.close();
  console.log(`\n${pass + fail} checks run, ${pass} passed, ${fail} failed.`);
  console.log(fail === 0 ? 'ALL PASS.' : 'FAILURES PRESENT.');
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.log('HARNESS ERROR', e.message); process.exit(2); });
