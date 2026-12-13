#!/usr/bin/env node
// Phase LEARNING-RECORD-PROCESS-PHASE-C — Golden tests for the process record of
// じこくひょう (payload.questions[]), すごろく (payload.turns[]) and カップゲーム (payload.trials[]),
// the three shared modules, the Common adapters, and the session saver of process-record-viewer.js.
// Real-page behaviour is covered by process-record-phase-c-realbrowser-test.js.
//
// Usage: node tools/record-dashboard-poc/process-record-phase-c-golden-tests.js
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const TT = require(path.join(ROOT, 'assets/js/timetable-record-detail.js'));
const SG = require(path.join(ROOT, 'assets/js/sugoroku-record-detail.js'));
const CG = require(path.join(ROOT, 'assets/js/cup-game-record-detail.js'));
global.donomanaTimetableRecordDetail = TT;
global.donomanaSugorokuRecordDetail = SG;
global.donomanaCupGameRecordDetail = CG;
const dash = require(path.join(ROOT, 'assets/js/record-dashboard-foundation.js'));
const { FakeStorage } = require('./fixtures.js');

let pass = 0, fail = 0;
function check(label, ok, detail) {
  if (ok) { pass++; console.log('  [OK  ]', label); }
  else { fail++; console.log('  [FAIL]', label, detail !== undefined ? '— ' + JSON.stringify(detail) : ''); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }
const NO_INTERP = /苦手|理解|能力|集中|弱い|得意|できない|わからない/;
const noBad = s => !/undefined|NaN|null|\[object/.test(s);
const rec = (appId, payload) => ({ timestamp: '2026-12-12T03:00:00.000Z', appId: appId, activity: 'x', inputMethod: null, schemaVersion: 1, payload: payload });

// ───────── じこくひょう ─────────
const ttq = [
  { question: '8じ05ふん の バスを さがして タップしよう！', selected: '8じ05ふん', correct: '8じ05ふん', isCorrect: true, wrongCount: 0, hintStage: 0 },
  { question: '9じ10ぷん の バスを さがして タップしよう！', selected: '9じ10ぷん', correct: '9じ10ぷん', isCorrect: true, wrongCount: 2, hintStage: 2 },
  { question: 'いまは 10じ03ぷん。つぎに くる バスを タップしよう！', selected: '10じ00ぷん', correct: '10じ15ふん', isCorrect: false, wrongCount: 3, hintStage: 3 }
];
const ttRec = rec('timetable-app', { mode: 'mission', level: 2, route: 'bus', total: 3, correct: 2, questions: ttq });
section('1. じこくひょう: 過程行の文言');
const tr = TT.getProcessRows(ttRec);
check('問題ごと1行・ラベルは もんだい+番号', tr.length === 3 && tr.map(r => r.label).join() === 'もんだい1,もんだい2,もんだい3', tr);
check('正解行(間違いなし): ○○：○○ を選んで せいかい', tr[0].value === '8じ05ふん の バスを さがして タップしよう！：8じ05ふん を選んで せいかい', tr[0].value);
check('間違えてから正解: 末尾に（まちがい N かい・ヒント N だん）', tr[1].value === '9じ10ぷん の バスを さがして タップしよう！：9じ10ぷん を選んで せいかい（まちがい2かい・ヒント2だん）', tr[1].value);
check('せいかいにならなかった問題: （せいかいは ○○）＋ヒント', tr[2].value === 'いまは 10じ03ぷん。つぎに くる バスを タップしよう！：10じ00ぷん を選んだ（せいかいは 10じ15ふん）（まちがい3かい・ヒント3だん）', tr[2].value);
check('undefined/NaNなし・解釈語なし', tr.every(r => noBad(r.value) && !NO_INTERP.test(r.value)));
check('上限を超えた分は「ほか N もん」の行で残す', TT.getProcessRows(rec('timetable-app', { questions: ttq, questionsOmitted: 7 })).slice(-1)[0].value === '7もんは きろくしていません');
check('カスタム(自由入力)のレコードは過程行なし(questionsを持たない)', TT.getProcessRows(rec('timetable-app', { mode: 'journey', custom: true, total: 3, correct: 3 })).length === 0);
check('壊れたデータでも空・例外なし', TT.getProcessRows(null).length === 0 && TT.getProcessRows({ payload: 'x' }).length === 0 && TT.getProcessRows(rec('t', { questions: 'x' })).length === 0 && TT.getProcessRows(rec('t', { questions: [null, 3, { question: '' }] })).length === 0);
check('summaryText: モード・レベル・件数', TT.summaryText(ttRec) === 'よみとりれんしゅう レベル2（バス）　2 / 3 もん せいかい', TT.summaryText(ttRec));
section('2. じこくひょう: CSV');
const tc = TT.buildDetailCsvRows([ttRec, rec('timetable-app', { mode: 'journey', custom: true, total: 2, correct: 2 })]);
check('ヘッダー7列・末尾が「もんだいごとのかてい」', tc[0].length === 7 && tc[0][6] === 'もんだいごとのかてい', tc[0]);
check('全行7列・過程列は画面と同じ文言を「 / 」でつなぐ', tc.every(r => r.length === 7) && tc[1][6] === tr.map(r => r.label + ' ' + r.value).join(' / '), tc[1]);
check('カスタム行は過程セル空・モード名とカウントだけ', tc[2][6] === '' && tc[2][2] === 'バーチャルのりもの' && tc[2][4] === 2 && tc[2][5] === 2, tc[2]);

// ───────── すごろく ─────────
const sgTurns = [
  { n: 1, who: 'プレイヤー1', dice: 3, from: 0, to: 3, event: '' },
  { n: 2, who: 'CPU1', dice: 5, from: 3, to: 8, event: 'プレゼント！' },
  { n: 3, who: 'プレイヤー1', dice: 6, from: 3, to: 12, event: '' }
];
const sgRec = rec('sugoroku-app', { cells: 20, players: 2, turnCount: 3, finished: false, durationSec: 40, turns: sgTurns });
section('3. すごろく: 過程行の文言');
const sr = SG.getProcessRows(sgRec);
check('手番ごと1行・ラベルは N かいめ', sr.length === 3 && sr.map(r => r.label).join() === '1かいめ,2かいめ,3かいめ', sr);
check('進んだだけ: さいころ3：3マス すすんだ(複数人は先頭に who)', sr[0].value === 'プレイヤー1 さいころ3：3マス すすんだ', sr[0].value);
check('イベントあり: ○マス目（イベント名）', sr[1].value === 'CPU1 さいころ5：8マス目（プレゼント！）', sr[1].value);
check('目の数と進んだ数が違う(イベント名なしの戻り等): ○マス目', sr[2].value === 'プレイヤー1 さいころ6：12マス目', sr[2].value);
const sr1 = SG.getProcessRows(rec('sugoroku-app', { cells: 20, players: 1, turnCount: 1, turns: [sgTurns[0]] }));
check('ひとりプレイは who を出さない', sr1[0].value === 'さいころ3：3マス すすんだ', sr1);
check('正解・まちがいの語を作らない・undefined/NaNなし', sr.every(r => noBad(r.value) && !/せいかい|まちがい|ざんねん/.test(r.value)) && !NO_INTERP.test(sr.map(r => r.value).join()));
check('turnsOmitted: 「ほか N かいぶん」の行', SG.getProcessRows(rec('s', { players: 1, turns: [sgTurns[0]], turnsOmitted: 12 })).slice(-1)[0].value === '12かいぶんは きろくしていません');
check('壊れたデータでも空・例外なし', SG.getProcessRows(null).length === 0 && SG.getProcessRows(rec('s', { turns: 'x' })).length === 0 && SG.getProcessRows(rec('s', { turns: [null, {}, { dice: 'a' }] })).length === 0);
check('summaryText: ゴール/とちゅうまで', SG.summaryText(sgRec) === 'すごろく 20マス 2にん　3かい さいころをふった（とちゅうまで）' && SG.summaryText(rec('s', { cells: 10, players: 1, turnCount: 4, finished: true })).endsWith('（ゴール）'), SG.summaryText(sgRec));
const sc = SG.buildDetailCsvRows([sgRec]);
check('CSV 8列(Phase D後: 順位列が過程列の直前)・末尾が「さいころをふったじゅんばん」・ゴール列・順位のない記録は順位欄が空', sc[0].length === 8 && sc[0][6] === 'さいしゅうじゅんい' && sc[0][7] === 'さいころをふったじゅんばん' && sc[1][5] === 'とちゅうまで' && sc[1][6] === '' && sc[1][7] === sr.map(r => r.label + ' ' + r.value).join(' / '), sc[1]);

// ───────── カップゲーム ─────────
const cgTrials = [
  { target: 2, selected: 2, isCorrect: true, responseTimeMs: 3400 },
  { target: 1, selected: 3, isCorrect: false, responseTimeMs: 5200 }
];
const cgRec = rec('cup_game', { cups: 3, total: 2, correct: 1, trials: cgTrials });
section('4. カップゲーム: 過程行の文言');
const cr = CG.getProcessRows(cgRec);
check('試行ごと1行・ラベルは しこう N は', cr.length === 2 && cr[0].label === 'しこう1は' && cr[1].label === 'しこう2は', cr);
check('正解: ○ばんめ：○ばんめ を選んで せいかい（○びょう）', cr[0].value === '2ばんめ：2ばんめ を選んで せいかい（3.4びょう）', cr[0].value);
check('不正解: を選んだ（せいかいは ○ばんめ）（○びょう）', cr[1].value === '1ばんめ：3ばんめ を選んだ（せいかいは 1ばんめ）（5.2びょう）', cr[1].value);
check('反応時間が無い試行でも崩れない', noBad(CG.getProcessRows(rec('c', { trials: [{ target: 1, selected: 1, isCorrect: true, responseTimeMs: null }] }))[0].value) && CG.getProcessRows(rec('c', { trials: [{ target: 1, selected: 1, isCorrect: true }] }))[0].value === '1ばんめ：1ばんめ を選んで せいかい');
check('trialsOmitted の行・壊れたデータは空', CG.getProcessRows(rec('c', { trials: [cgTrials[0]], trialsOmitted: 5 })).slice(-1)[0].value === '5かいぶんは きろくしていません' && CG.getProcessRows(null).length === 0 && CG.getProcessRows(rec('c', { trials: [null, {}] })).length === 0);
const cc = CG.buildDetailCsvRows([cgRec]);
check('CSV 6列・末尾が「しこうごとのかてい」', cc[0].length === 6 && cc[0][5] === 'しこうごとのかてい' && cc[1][5] === cr.map(r => r.label + ' ' + r.value).join(' / ') && cc[1][2] === 3 && cc[1][3] === 2 && cc[1][4] === 1, cc[1]);
check('summaryText', CG.summaryText(cgRec) === 'カップゲーム カップ3こ　1 / 2 かい せいかい', CG.summaryText(cgRec));

// ───────── Common adapter ─────────
section('5. Common adapter 経由');
const aT = dash.getCsvActions('timetable-app'), aS = dash.getCsvActions('sugoroku-app'), aC = dash.getCsvActions('cup_game');
check('3教材とも CSV actions 1件ずつ', aT.length === 1 && aS.length === 1 && aC.length === 1);
check('getRecordDetails が過程行を返す', dash.getRecordDetails('timetable-app', ttRec).length === 3 && dash.getRecordDetails('sugoroku-app', sgRec).length === 4 && dash.getRecordDetails('sugoroku-app', sgRec).filter(d => d.kind === 'section').length === 1 && dash.getRecordDetails('cup_game', cgRec).length === 2);
check('CSV buildRows == 共有モジュール', JSON.stringify(aT[0].buildRows([ttRec])) === JSON.stringify(TT.buildDetailCsvRows([ttRec])) && JSON.stringify(aS[0].buildRows([sgRec])) === JSON.stringify(SG.buildDetailCsvRows([sgRec])) && JSON.stringify(aC[0].buildRows([cgRec])) === JSON.stringify(CG.buildDetailCsvRows([cgRec])));
const st = new FakeStorage();
st.setItem('timetable_log', JSON.stringify([ttRec, rec('timetable-app', { mode: 'journey', custom: true, total: 1, correct: 1 })]));
st.setItem('sugoroku_log', JSON.stringify([sgRec]));
st.setItem('cup_game_log', JSON.stringify([cgRec]));
const col = dash.collectRecords({ storage: st, appIds: ['timetable-app', 'sugoroku-app', 'cup_game'], maxPerApp: 50 });
check('normalize成功・エラー0・件数どおり', col.records.length === 4 && col.errors.length === 0, col.errors);
check('summary/activity/metrics', col.records.some(r => r.appId === 'timetable-app' && r.summary === '3問中2問正解' && r.activity === 'timetable-mission' && r.metrics.correct === 2) && col.records.some(r => r.appId === 'sugoroku-app' && r.summary === 'すごろくを3回さいころを振って遊びました' && r.activity === 'sugoroku-game') && col.records.some(r => r.appId === 'cup_game' && r.summary === '2回中1回正解'), col.records.map(r => r.summary));
check('privacyLevel は low(自由入力を持たない)', col.records.every(r => r.privacyLevel === 'low'));

// ───────── session saver ─────────
section('6. 保存側(createSessionSaver): 1セッション=1レコード・追記更新');
const store = {};
global.window = global; global.document = undefined;
global.donomanaRecordReadLog = k => JSON.parse(store[k] || '[]');
global.donomanaRecordWriteLog = (k, l) => { store[k] = JSON.stringify(l); };
global.donomanaRecordCreate = (a, act, inp, p) => ({ timestamp: new Date().toISOString() + Math.random(), appId: a, activity: act, inputMethod: inp, schemaVersion: 1, payload: p });
delete require.cache[require.resolve(path.join(ROOT, 'assets/js/process-record-viewer.js'))];
require(path.join(ROOT, 'assets/js/process-record-viewer.js'));
const V = global.donomanaProcessRecordViewer;
check('createSessionSaver が公開されている', V && typeof V.createSessionSaver === 'function');
const sv = V.createSessionSaver({ key: 'k', appId: 'a', activity: 'x', max: 3 });
sv.save({ total: 1 }); sv.save({ total: 2 }); sv.save({ total: 3 });
check('同じセッションは1件を更新(追加しない)', JSON.parse(store.k).length === 1 && JSON.parse(store.k)[0].payload.total === 3);
sv.reset(); sv.save({ total: 1 });
check('reset後は新しいレコード', JSON.parse(store.k).length === 2);
sv.reset(); sv.save({ a: 1 }); sv.reset(); sv.save({ a: 2 });
check('保存上限(max)を超えたら古い記録から落とす', JSON.parse(store.k).length === 3 && JSON.parse(store.k)[2].payload.a === 2);
global.donomanaRecordWriteLog = () => { throw new Error('boom'); };
let threw = false; try { sv.save({ z: 1 }); } catch (e) { threw = true; }
check('保存が失敗しても例外を投げない(遊びを止めない)', threw === false);

console.log(`\n${pass + fail} checks run, ${pass} passed, ${fail} failed.`);
console.log(fail === 0 ? 'ALL PASS.' : 'FAILURES PRESENT.');
process.exit(fail === 0 ? 0 : 1);
