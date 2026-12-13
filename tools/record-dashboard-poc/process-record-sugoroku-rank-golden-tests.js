#!/usr/bin/env node
// すごろくの最終順位の記録(保存内容 payload.ranks)の表示・CSVの golden テスト。
// 順位の「計算」は sugoroku-app.html の中にある(実ブラウザテストで実際に遊んで確認する)。ここでは共有モジュール
// assets/js/sugoroku-record-detail.js の表示・CSV・古い記録・壊れた入力の扱いを確認する。
// Usage: node tools/record-dashboard-poc/process-record-sugoroku-rank-golden-tests.js
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const SG = require(path.join(ROOT, 'assets/js/sugoroku-record-detail.js'));
const dash = require(path.join(ROOT, 'assets/js/record-dashboard-foundation.js'));
const { FakeStorage } = require('./fixtures.js');
let pass = 0, fail = 0;
function check(label, ok, detail) { if (ok) { pass++; console.log('  [OK  ]', label); } else { fail++; console.log('  [FAIL]', label, detail !== undefined ? '— ' + JSON.stringify(detail) : ''); } }
function section(t) { console.log('\n=== ' + t + ' ==='); }
const iso = '2026-12-13T03:00:00.000Z';
const rec = p => ({ timestamp: iso, appId: 'sugoroku-app', activity: 'game', inputMethod: null, schemaVersion: 1, payload: p });
const turns = [{ n: 1, who: 'プレイヤー1', dice: 3, from: 0, to: 3, event: '' }];
const R = (who, rank, done, pos) => ({ who, rank, done, pos });

section('1. 最終順位の行(ゴール済み)');
const fin = rec({ cells: 20, players: 3, turnCount: 1, finished: true, durationSec: 60, turns, ranks: [R('プレイヤー1', 2, true, 19), R('CPU1', 3, true, 19), R('プレイヤー2', 1, true, 19)] });
const rows = SG.getResultRows(fin);
check('行は1つ・見出し「さいしゅうじゅんい」', rows.length === 1 && rows[0].label === 'さいしゅうじゅんい', rows);
check('順位の順に並ぶ「1い プレイヤー2・2い プレイヤー1・3い CPU1」', rows[0].value === '1い プレイヤー2・2い プレイヤー1・3い CPU1', rows[0].value);
check('共通の詳細(getDetailRows)は 順位の行 + てばんの過程', SG.getDetailRows(fin).length === 3 && SG.getDetailRows(fin)[0].label === 'さいしゅうじゅんい' && SG.getDetailRows(fin)[1].label === 'さいころを ふった じゅんばん' && SG.getDetailRows(fin)[2].label === '1かいめ');
check('過程の行(getProcessRows)は従来どおり順位を含まない', SG.getProcessRows(fin).length === 1 && SG.getProcessRows(fin)[0].label === '1かいめ');
check('要約文は従来どおり', SG.summaryText(fin) === 'すごろく 20マス 3にん　1かい さいころをふった（ゴール）', SG.summaryText(fin));

section('2. 途中の記録(いまの じゅんい)・同順位');
const part = rec({ cells: 48, players: 3, turnCount: 4, finished: false, durationSec: 30, turns, ranks: [R('プレイヤー1', 2, false, 5), R('プレイヤー2', 2, false, 5), R('CPU1', 1, false, 9)] });
const pr = SG.getResultRows(part);
check('途中は「いまの じゅんい（とちゅうまで）」', pr.length === 1 && pr[0].label === 'いまの じゅんい（とちゅうまで）', pr);
check('同じマスは同順位(1い CPU1・2い プレイヤー1・2い プレイヤー2)', pr[0].value === '1い CPU1・2い プレイヤー1・2い プレイヤー2', pr[0].value);

section('3. 順位のない/壊れた記録');
const legacy = rec({ cells: 20, players: 2, turnCount: 1, finished: true, durationSec: 5, turns });
check('旧記録(ranks なし)は順位の行を出さない・壊れない', SG.getResultRows(legacy).length === 0 && SG.getDetailRows(legacy).length === 2 && SG.getProcessRows(legacy).length === 1);
check('ひとり用(順位が1人分)は出さない', SG.getResultRows(rec({ cells: 20, players: 1, finished: true, turns, ranks: [R('プレイヤー1', 1, true, 19)] })).length === 0);
check('壊れた入力でも例外なし(null/文字列/配列でない/rank が数でない)', (() => { try { return [null, 'x', {}, rec({ ranks: 'x' }), rec({ ranks: [null, 1, { who: 'プレイヤー1' }] }), rec({ ranks: [{ who: 'プレイヤー1', rank: 'a' }] })].every(e => Array.isArray(SG.getResultRows(e)) && SG.getResultRows(e).length === 0); } catch (e) { return false; } })());
const SENT = 'ひみつSENTINEL名前';
const sneaky = rec({ cells: 20, players: 2, turnCount: 1, finished: true, turns, ranks: [R('プレイヤー1', 1, true, 19), R(SENT, 2, true, 19), R('プレイヤー2', 3, true, 19)] });
check('★固定の呼び方でない名前(自由入力)は順位の行に出ない', !JSON.stringify([SG.getResultRows(sneaky), SG.buildDetailCsvRows([sneaky])]).includes(SENT) && SG.getResultRows(sneaky)[0].value === '1い プレイヤー1・3い プレイヤー2', SG.getResultRows(sneaky));

section('4. CSV');
const csv = SG.buildDetailCsvRows([fin, part, legacy]);
check('見出し: 既存の6列 + 「さいしゅうじゅんい」 + 末尾「さいころをふったじゅんばん」(8列)', csv[0].length === 8 && csv[0].slice(0, 6).join(',') === '日付,時刻,マスのかず,にんずう,てばん,ゴール' && csv[0][6] === 'さいしゅうじゅんい' && csv[0][7] === 'さいころをふったじゅんばん', csv[0]);
check('ゴール済み: 順位の列に内容・過程列は従来どおり', csv[1][6] === '1い プレイヤー2・2い プレイヤー1・3い CPU1' && csv[1][7] === '1かいめ プレイヤー1 さいころ3：3マス すすんだ' && csv[1][5] === 'ゴール', csv[1]);
check('途中の記録: 「いまの じゅんい」の内容が入る(ゴール列は とちゅうまで)', csv[2][6] === '1い CPU1・2い プレイヤー1・2い プレイヤー2' && csv[2][5] === 'とちゅうまで', csv[2]);
check('旧記録: 順位の欄は空・全行8列', csv[3][6] === '' && csv.every(r => r.length === 8), csv[3]);
check('過程の文字列(processCsvText)に順位は混ざらない', SG.processCsvText(fin) === '1かいめ プレイヤー1 さいころ3：3マス すすんだ');

section('5. 共通の学習のきろく(基盤のアダプタ)');
global.donomanaSugorokuRecordDetail = SG;   // ブラウザでは learning-records.html が読み込む
const st = new FakeStorage(); st.setItem('sugoroku_log', JSON.stringify([fin, part, legacy]));
const col = dash.collectRecords({ storage: st, appIds: ['sugoroku-app'], maxPerApp: 10 });
check('3件とも読める・エラーなし', col.errors.length === 0 && col.records.length === 3, col.errors);
const detAll = [fin, part, legacy].map(raw => dash.getRecordDetails('sugoroku-app', raw) || []);
const flat = detAll.map(d => (d || []).map(x => x.label + x.value));
check('共通の詳細: ゴール済みに「さいしゅうじゅんい」の行・旧記録には出ない', flat.some(a => a.includes('さいしゅうじゅんい1い プレイヤー2・2い プレイヤー1・3い CPU1')) && flat.some(a => a.some(x => x.startsWith('いまの じゅんい（とちゅうまで）'))) && flat.filter(a => a.some(x => x.startsWith('さいしゅうじゅんい') || x.startsWith('いまの じゅんい'))).length === 2, flat);
check('共通の要約文(既存)は変わらない', col.records.every(r => /^すごろくを\d+回さいころを振って(ゴールしました|遊びました)$/.test(r.summary)), col.records.map(r => r.summary));

section('R. 読みやすさ直し: 過程の見出し・順位の行の見分け(kind)・CSV列名');
check('表示の見出しは「さいころを ふった じゅんばん」(空白入り)・CSV列名は空白なしの「さいころをふったじゅんばん」(別の定数)', SG.SECTION_TITLE === 'さいころを ふった じゅんばん' && SG.CSV_PROCESS_HEADER === 'さいころをふったじゅんばん' && SG.CSV_HEADER[7] === 'さいころをふったじゅんばん' && SG.CSV_HEADER[7] !== SG.SECTION_TITLE);
const dr = SG.getDetailRows(fin);
check('共通の詳細の kind: 順位=result / 見出し=section / 過程=process', dr[0].kind === 'result' && dr[1].kind === 'section' && dr[1].label === SG.SECTION_TITLE && dr[1].value === '' && dr.slice(2).every(r => r.kind === 'process'), dr.map(r => r.kind));
check('過程の行の文言・保存内容は変わらない(label/value は getProcessRows と同じ)', dr.slice(2).every((r, i) => r.label === SG.getProcessRows(fin)[i].label && r.value === SG.getProcessRows(fin)[i].value));
check('順位のない旧記録・ひとり用は順位の行(result)を出さない', SG.getDetailRows(legacy).every(r => r.kind !== 'result') && SG.getDetailRows(rec({ cells: 20, players: 1, turnCount: 1, finished: true, turns: turns, ranks: [R('プレイヤー1', 1, true, 20)] })).every(r => r.kind !== 'result'));
check('過程のない記録には見出しの行も出ない', SG.getDetailRows(rec({ cells: 20, players: 2, finished: true, ranks: [R('プレイヤー1', 1, true, 20), R('プレイヤー2', 2, false, 3)] })).every(r => r.kind !== 'section'));
const others = ['timetable-record-detail', 'cup-game-record-detail', 'junban-record-detail', 'sakana-tsuri-record-detail', 'ringo-potton-record-detail', 'sawatte-hirogaru-record-detail'].map(n => require(path.join(ROOT, 'assets/js/' + n + '.js')));
check('他の教材の見出しは変わらない', eq3(others.map(o => o.SECTION_TITLE), ['もんだいごとの かてい', 'しこうごとの かてい', 'じゅんばんの かてい', 'つりの かてい', 'できごとの じゅんばん', 'そうさの ながれ']), others.map(o => o.SECTION_TITLE));
check('他の教材の getDetailRows に kind は付かない(従来どおり)', !JSON.stringify(require(path.join(ROOT, 'assets/js/timetable-record-detail.js')).getDetailRows({ payload: { problems: [] } })).includes('kind'));
function eq3(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

console.log(`\n${pass + fail} checks run, ${pass} passed, ${fail} failed.`);
console.log(fail === 0 ? 'ALL PASS.' : 'FAILURES PRESENT.');
process.exit(fail === 0 ? 0 : 1);
