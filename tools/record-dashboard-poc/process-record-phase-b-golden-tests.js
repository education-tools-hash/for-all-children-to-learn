#!/usr/bin/env node
// Phase LEARNING-RECORD-PROCESS-PHASE-B — Golden tests for the process record of
// じゃんけん (payload.questions[]), ぼうさい (log[]) and みーつけた (per-selection entries grouped
// into trials at display time). Covers the three shared modules and the Common adapters.
// Real-page behaviour is covered by process-record-phase-b-realbrowser-test.js.
//
// Usage: node tools/record-dashboard-poc/process-record-phase-b-golden-tests.js
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const JA = require(path.join(ROOT, 'assets/js/janken-record-detail.js'));
const BO = require(path.join(ROOT, 'assets/js/bosai-record-detail.js'));
const MI = require(path.join(ROOT, 'assets/js/mitsukete-record-detail.js'));
global.donomanaJankenRecordDetail = JA;
global.donomanaBosaiRecordDetail = BO;
global.donomanaMitsuketeRecordDetail = MI;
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

// ───────── じゃんけん ─────────
const jaRec = (payload) => ({ timestamp: '2026-12-11T03:00:00.000Z', appId: 'janken-app', activity: 'quiz', inputMethod: null, schemaVersion: 1, payload: Object.assign({ mode: 'win', total: 3, correct: 2, mistakes: [{ question: 'チョキに かつのは？', selected: 'グー', correct: 'グー' }] }, payload || {}) });
const jq = [
  { question: 'パーに かつのは？', selected: 'チョキ', correct: 'チョキ', isCorrect: true },
  { question: 'チョキに かつのは？', selected: 'パー', correct: 'グー', isCorrect: false },
  { question: 'グーに かつのは？', selected: 'パー', correct: 'パー', isCorrect: true }
];
section('1. じゃんけん: 過程行の文言');
const jr = JA.getProcessRows(jaRec({ questions: jq }));
check('全問ぶん(出題順)・ラベルは もんだい+番号', jr.length === 3 && jr.map(r => r.label).join() === 'もんだい1,もんだい2,もんだい3', jr);
check('正解行: ○○：○○ を選んで せいかい', jr[0].value === 'パーに かつのは？：チョキ を選んで せいかい', jr[0].value);
check('不正解行: ○○：○○ を選んだ（せいかいは ○○）', jr[1].value === 'チョキに かつのは？：パー を選んだ（せいかいは グー）', jr[1].value);
check('undefined/NaNなし・解釈語なし', jr.every(r => noBad(r.value) && !NO_INTERP.test(r.value)));
section('2. じゃんけん: 旧記録(questionsなし)');
const jOld = JA.getProcessRows(jaRec());
check('不正解の行だけ＋「せいかい N もん」にまとめる', jOld.length === 2 && jOld[0].value === 'チョキに かつのは？：グー を選んだ（せいかいは グー）' && jOld[1].label === 'せいかい' && jOld[1].value === '2もん', jOld);
check('mistakes・correctも無い旧記録は空・例外なし', JA.getProcessRows({ payload: {} }).length === 0 && JA.getProcessRows(null).length === 0 && JA.getProcessRows({ payload: 'x' }).length === 0 && JA.getProcessRows(jaRec({ questions: 'x', mistakes: 'x', correct: 0 })).length === 0);
check('壊れた要素は読み飛ばし', JA.getProcessRows(jaRec({ questions: [null, 5, { question: '' }, jq[0]] })).length === 1);
section('3. じゃんけん: CSV');
const jc = JA.buildDetailCsvRows([jaRec(), jaRec({ questions: jq })]);
check('既存6列＋末尾に「もんだいごとのかてい」(7列)', jc[0].length === 7 && jc[0][5] === 'まちがえた内容' && jc[0][6] === 'もんだいごとのかてい', jc[0]);
check('全行7列・既存列(まちがえた内容)は不変', jc.every(r => r.length === 7) && jc[2][5] === 'チョキに かつのは？ → 回答：グー／正解：グー' && jc[2][2] === 'かちのは どれ？', jc[2]);
check('新記録: 画面と同じ文言を「 / 」でつなぐ', jc[2][6] === jr.map(r => r.label + ' ' + r.value).join(' / '), jc[2][6]);
check('mistakesが無い=「なし」', JA.buildDetailCsvRows([jaRec({ mistakes: [] })])[1][5] === 'なし');

// ───────── ぼうさい ─────────
const NAME = 'テストなまえ#名前センチネル';
const boRec = (log, extra) => Object.assign({ id: 'b1', kind: 'taiken', name: NAME, simType: 'quake', correct: 1, total: 2, score: 50, dateStr: '2026/12/11', timestamp: '2026-12-11T03:00:00.000Z', log: log }, extra || {});
const bl = [
  { situation: 'いえに いるときに じしんが きた', chosen: 'あたまを まもる', correct: true, correctAnswers: ['あたまを まもる'] },
  { situation: 'とても ながい ばめんの せつめいぶんが ここに はいります そのあとも ずっと つづきます', chosen: 'はしって にげる', correct: false, correctAnswers: ['つくえの した', 'かいだんから はなれる'] }
];
section('4. ぼうさい: 過程行の文言');
const br = BO.getProcessRows(boRec(bl));
check('log のぶんだけ・ラベルは ばめん+番号', br.length === 2 && br[0].label === 'ばめん1' && br[1].label === 'ばめん2', br);
check('正解行', br[0].value === 'いえに いるときに じしんが きた：あたまを まもる を選んで せいかい', br[0].value);
check('不正解行(長い場面名は切って「…」)', br[1].value === 'とても ながい ばめんの せつめいぶんが…：はしって にげる を選んだ（せいかいは つくえの した、かいだんから はなれる）', br[1].value);
check('★生徒名は過程行にも CSV過程列にも出ない', br.every(r => !(r.label + r.value).includes('センチネル')) && !BO.processCsvText(boRec(bl)).includes('センチネル'));
check('壊れた log でも空・例外なし', BO.getProcessRows(boRec(undefined)).length === 0 && BO.getProcessRows(null).length === 0 && BO.getProcessRows(boRec([null, 3, { situation: '' }])).length === 0);
check('undefined/NaNなし', br.every(r => noBad(r.value)));
section('5. ぼうさい: CSV過程列の文字列');
check('processCsvText = 行を「 / 」でつなぐ', BO.processCsvText(boRec(bl)) === br.map(r => r.label + ' ' + r.value).join(' / '));

// ───────── みーつけた ─────────
const T0 = Date.parse('2026-12-11T03:00:00.000Z');
const miE = (sec, pos, role, trial, target, extra) => Object.assign({ time: new Date(T0 + sec * 1000).toISOString(), level: 2, selectedPosition: pos, itemRole: role, inputMethod: 'touch', responseTime: sec * 1000, dwellDuration: null, targetPosition: target, trialIndex: trial, schemaVersion: 1 }, extra || {});
const log = [
  miE(3, 'ひだり', 'other', 1, 'みぎ', { responseTime: 3000 }),
  miE(7, 'うえ', 'other', 1, 'みぎ', { responseTime: 7000 }),
  miE(12, 'みぎ', 'target', 1, 'みぎ', { responseTime: 12400 }),
  miE(20, 'みぎ', 'target', 2, 'みぎ', { responseTime: 2100 }),
  miE(30, 'した', 'other', 3, 'うえ', { responseTime: 2000 })
];
section('6. みーつけた: 試行への束ね方');
const tr = MI.groupTrials(log);
check('3試行: [miss,miss,found] [found] [miss(未完)]', tr.length === 3 && tr[0].entries.length === 3 && tr[1].entries.length === 1 && tr[2].entries.length === 1, tr.map(t => t.entries.length));
check('みつけた後に同じtrialIndexが続いても別試行', MI.groupTrials([miE(1, 'みぎ', 'target', 1, 'みぎ'), miE(5, 'みぎ', 'target', 1, 'みぎ')]).length === 2);
check('5分あいたら別試行', MI.groupTrials([miE(1, 'ひだり', 'other', 1, 'みぎ'), miE(400, 'みぎ', 'target', 1, 'みぎ')]).length === 2);
check('levelが変わったら別試行', MI.groupTrials([miE(1, 'ひだり', 'other', 1, 'みぎ'), miE(2, 'みぎ', 'target', 1, 'みぎ', { level: 3 })]).length === 2);
section('7. みーつけた: 過程行の文言');
const mr = MI.getTrialRows(log);
check('試行ごとに1行', mr.length === 3, mr);
check('やりなおして みつけた', mr[0].label === 'しこう1は' && mr[0].value === 'みぎ：ひだり、うえ、みぎ を選んで、やりなおして みつけた（12.4びょう）', mr[0]);
check('ひとりで みつけた', mr[1].value === 'みぎ：みぎ を選んで みつけた（2.1びょう）', mr[1]);
check('みつける前に おわった(追加文言)', mr[2].value === 'うえ：した を選んだ（みつける前に おわった）', mr[2]);
check('undefined/NaN・解釈語なし', mr.every(r => noBad(r.label + r.value) && !NO_INTERP.test(r.value)));
check('responseTimeが無い記録でも崩れない', noBad(MI.getTrialRows([miE(1, 'みぎ', 'target', 1, 'みぎ', { responseTime: undefined })])[0].value));
section('8. みーつけた: 共通詳細(1記録)とCSV');
check('試行を閉じる記録にだけ過程行', MI.getProcessRows(log[2], log).length === 1 && MI.getProcessRows(log[0], log).length === 0 && MI.getProcessRows(log[1], log).length === 0 && MI.getProcessRows(log[3], log).length === 1 && MI.getProcessRows(log[4], log).length === 1);
check('共通詳細の行 == 教材内の行', JSON.stringify(MI.getProcessRows(log[2], log)) === JSON.stringify([mr[0]]));
const mc = MI.buildDetailCsvRows(log);
check('既存10列＋末尾に「しこうごとのかてい」(11列)', mc[0].length === 11 && mc[0][9] === 'trial' && mc[0][10] === 'しこうごとのかてい', mc[0]);
check('全行11列・過程セルは試行を閉じる行だけ', mc.every(r => r.length === 11) && mc[1][10] === '' && mc[2][10] === '' && mc[3][10] === 'しこう1は ' + mr[0].value && mc[4][10] === 'しこう2は ' + mr[1].value && mc[5][10] === 'しこう3は ' + mr[2].value, mc.map(r => r[10]));
check('既存列は不変(場所・種類・入力方法・trial)', mc[1][3] === 'ひだり' && mc[1][4] === 'ほかのばしょ' && mc[3][4] === 'みつけた' && mc[1][5] === 'タッチ' && mc[1][8] === 'みぎ' && mc[1][9] === 1);
check('旧記録(trialIndexなし)も例外なし', noBad(MI.getTrialRows([{ time: log[0].time, level: 1, selectedPosition: 'みぎ', itemRole: 'target', inputMethod: 'touch', responseTime: 1500 }])[0].label.replace('しこうは', '')) );
check('壊れた要素は読み飛ばし', MI.getTrialRows([null, 3, {}, { selectedPosition: '' }]).length === 0 && MI.processCsvCells(null).length === 0);

// ───────── Common adapter ─────────
section('9. Common adapter 経由');
const aJ = dash.getCsvActions('janken-app'), aM = dash.getCsvActions('mitsukete-touch-app'), aB = dash.getCsvActions('bosai-app');
check('janken/mitsukete: CSV actions 1件ずつ', aJ.length === 1 && aM.length === 1);
check('bosai: 共通CSVは追加しない(名前を共通経路へ広げない)', aB.length === 0);
check('janken: getRecordDetails が過程行を返す(旧記録は まちがい+せいかい)', dash.getRecordDetails('janken-app', jaRec({ questions: jq })).length === 3 && dash.getRecordDetails('janken-app', jaRec()).length === 2);
check('bosai: getRecordDetails が過程行を返し、名前は含まない', dash.getRecordDetails('bosai-app', boRec(bl)).length === 2 && !JSON.stringify(dash.getRecordDetails('bosai-app', boRec(bl))).includes('センチネル'));
check('CSV buildRows == 共有モジュール', JSON.stringify(aJ[0].buildRows([jaRec()])) === JSON.stringify(JA.buildDetailCsvRows([jaRec()])) && JSON.stringify(aM[0].buildRows(log)) === JSON.stringify(MI.buildDetailCsvRows(log)));
const st = new FakeStorage();
st.setItem('janken_log', JSON.stringify([jaRec(), jaRec({ questions: jq })]));
st.setItem('bosai_log', JSON.stringify([boRec(bl), boRec([])]));
st.setItem('mitsukete_touch_log', JSON.stringify(log));
const col = dash.collectRecords({ storage: st, appIds: ['janken-app', 'bosai-app', 'mitsukete-touch-app'], maxPerApp: 50 });
check('新旧混在でもnormalize成功・エラー0・件数どおり', col.records.length === 9 && col.errors.length === 0, col.errors);
check('bosai: 既存のprivacyLevel(high)・summaryは名前を含まない', col.records.filter(r => r.appId === 'bosai-app').every(r => r.privacyLevel === 'high' && !JSON.stringify(r).includes('センチネル')));
check('janken: 既存summary/metricsは過程の有無に依存しない', col.records.filter(r => r.appId === 'janken-app').every(r => r.summary === '3問中2問正解。1問で間違いがありました' && r.metrics.correct === 2));
check('mitsukete: 既存summaryは不変', col.records.filter(r => r.appId === 'mitsukete-touch-app').map(r => r.summary).sort().join() === ['べつの場所をタッチしました', 'べつの場所をタッチしました', 'べつの場所をタッチしました', 'めあての場所をみつけました', 'めあての場所をみつけました'].sort().join());
const rawMi = dash.readAppRecords('mitsukete-touch-app', { storage: st });
check('mitsukete: getRecordDetails は全記録を文脈として読む(閉じる記録だけ1行)', (function () {
  global.localStorage = st; // readAppRecords の既定ストレージ
  try { return dash.getRecordDetails('mitsukete-touch-app', log[2]).length === 1 && dash.getRecordDetails('mitsukete-touch-app', log[0]).length === 0; } finally { delete global.localStorage; }
})(), rawMi && rawMi.errorType);

console.log(`\n${pass + fail} checks run, ${pass} passed, ${fail} failed.`);
console.log(fail === 0 ? 'ALL PASS.' : 'FAILURES PRESENT.');
process.exit(fail === 0 ? 0 : 1);
