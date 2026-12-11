#!/usr/bin/env node
// Phase LEARNING-RECORD-PROCESS-PILOT-1 — Golden tests for the per-question
// process record (tokei payload.questions[] / shiritori2 payload.rounds[]).
// Covers the shared modules and the Common adapters (getDetails / CSV).
// Real-page behaviour is covered by process-record-realbrowser-test.js.
//
// Usage: node tools/record-dashboard-poc/process-record-golden-tests.js
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const T = require(path.join(ROOT, 'assets/js/tokei-record-detail.js'));
const S = require(path.join(ROOT, 'assets/js/shiritori2-record-detail.js'));
global.donomanaTokeiRecordDetail = T;
global.donomanaShiritori2RecordDetail = S;
const dash = require(path.join(ROOT, 'assets/js/record-dashboard-foundation.js'));
const { FakeStorage } = require('./fixtures.js');

let pass = 0, fail = 0;
function check(label, ok, detail) {
  if (ok) { pass++; console.log('  [OK  ]', label); }
  else { fail++; console.log('  [FAIL]', label, detail !== undefined ? '— ' + JSON.stringify(detail) : ''); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }

const q = (o) => Object.assign({ h: 3, m: 30, type: 'read', answer: '3じ30ふん', picks: ['3じ30ふん'], attempts: 1, firstTry: true, timeSec: 2.5 }, o);
const tokeiRec = (questions, extra) => ({ timestamp: '2026-12-11T01:00:00.000Z', appId: 'tokei-app', activity: 'quiz', inputMethod: null, schemaVersion: 1, payload: Object.assign({ difficulty: 'normal', mode: 'both', total: 3, correct: 1, retried: 2, avgTimeSec: 2.5, durationSec: 30 }, questions === undefined ? {} : { questions: questions }, extra || {}) });
const shiRec = (rounds, outcome) => ({ timestamp: '2026-12-11T02:00:00.000Z', appId: 'shiritori2', activity: 'quiz', inputMethod: null, schemaVersion: 1, payload: Object.assign({ mode: 10, total: 3, correct: 2, score: 20, maxStreak: 2, chainLength: 3, outcome: outcome || 'completed', durationSec: 30 }, rounds === undefined ? {} : { rounds: rounds }) });

section('1. とけい: 過程行の文言');
const r1 = T.getProcessRows(tokeiRec([
  q({}),
  q({ type: 'set', answer: '3じ30ふん', picks: ['3じちょうど', '3じ30ふん'], attempts: 2, firstTry: false }),
  q({ picks: ['1じちょうど', '2じちょうど', '3じちょうど', '4じちょうど', '5じちょうど'], attempts: 8, firstTry: false })
]));
check('3 rows, labels carry 番号 and 種類', r1.length === 3 && r1[0].label === 'もんだい1（よむ）' && r1[1].label === 'もんだい2（みつける）', r1);
check('1回目で正解の行', r1[0].value === '3じ30ふん：1回目で せいかい', r1[0]);
check('やりなおして正解の行（選んだ順序が分かる）', r1[1].value === '3じ30ふん：3じちょうど を選んで、やりなおして せいかい（2回目）', r1[1]);
check('5回超: 記録は最初の5回まで・総試行回数は別に表示', r1[2].value.includes('1じちょうど、2じちょうど、3じちょうど、4じちょうど、5じちょうど を選んで') && r1[2].value.includes('（8回目）') && r1[2].value.includes('最初の5回まで'), r1[2]);
check('解釈文（できた/苦手/理解 等）を含まない', r1.every(r => !/苦手|理解|能力|集中|弱い|得意/.test(r.label + r.value)));

section('2. とけい: 旧記録・壊れたデータ');
check('questions無し(旧記録) → 過程行なし', T.getProcessRows(tokeiRec(undefined)).length === 0);
check('getDetailRows(旧記録) は従来の2行のみ', T.getDetailRows(tokeiRec(undefined)).length === 2);
check('getDetailRows(新記録) = 既存2行 + 過程行', T.getDetailRows(tokeiRec([q({})])).length === 3);
check('questions が配列でない → 空', T.getProcessRows(tokeiRec('x')).length === 0 && T.getProcessRows(tokeiRec({})).length === 0);
check('要素が壊れている → 読み飛ばし(例外なし)', T.getProcessRows(tokeiRec([null, 5, 'x', { answer: 3 }, { answer: 'a' }, q({})])).length === 1);
check('entry/payload が壊れていても空配列', T.getProcessRows(null).length === 0 && T.getProcessRows({}).length === 0 && T.getProcessRows({ payload: 'x' }).length === 0);
check('attempts欠落でもpicksから推定', T.getProcessRows(tokeiRec([q({ attempts: undefined, picks: ['a', 'b'] })]))[0].value.includes('a を選んで'));

section('3. とけい: CSV');
const csv = T.buildDetailCsvRows([tokeiRec(undefined), tokeiRec([q({}), q({ type: 'set', picks: ['x', '3じ30ふん'], attempts: 2, firstTry: false })])]);
check('ヘッダー: 既存9列＋末尾に1列', csv[0].length === 10 && csv[0][9] === 'もんだいごとのかてい' && csv[0][8] === 'かかった時間(びょう)', csv[0]);
check('旧記録行: 過程セルは空・列数同じ', csv[1].length === 10 && csv[1][9] === '');
check('新記録行: 過程セル = 行テキストの連結（モジュールと同一）', csv[2][9] === T.getProcessRows(tokeiRec([q({}), q({ type: 'set', picks: ['x', '3じ30ふん'], attempts: 2, firstTry: false })])).map(r => r.label + ' ' + r.value).join(' ／ '));
check('既存列は不変', csv[1].slice(2, 9).join('|') === 'ふつう|まぜまぜ|1|3|2|2.5|30');

section('4. しりとり: 過程行の文言');
const rounds = [
  { from: 'り', picked: 'りす', correct: 'りす', isCorrect: true, trap: false },
  { from: 'す', picked: 'ぼうし', correct: 'すいか', isCorrect: false, trap: false },
  { from: 'ら', picked: 'らっこ', correct: 'らっこ', isCorrect: true, trap: true },
  { from: 'ら', picked: 'らーめん', correct: 'らっぱ', isCorrect: false, trap: true }
];
const s1 = S.getProcessRows(shiRec(rounds, 'trap'));
check('4 rows', s1.length === 4 && s1[0].label === 'もんだい1', s1);
check('正解行', s1[0].value === 'り → りす（せいかい）', s1[0]);
check('はずれ行（選んだ単語と正しい単語）', s1[1].value === 'す → ぼうし を選んだ（せいかいは すいか）', s1[1]);
check('罠問題で正解した行（罠の問題である旨）', s1[2].value.includes('らっこ（せいかい') && s1[2].value.includes('「ん」でおわることば'), s1[2]);
check('罠で終了した行（その旨）', s1[3].value.includes('らーめん を選んだ') && s1[3].value.includes('しゅうりょう'), s1[3]);
check('解釈文を含まない', s1.every(r => !/苦手|理解|能力|集中|弱い|得意/.test(r.label + r.value)));

section('5. しりとり: 旧記録・壊れたデータ・CSV');
check('rounds無し(旧記録) → 過程行なし / 詳細行は従来の2行', S.getProcessRows(shiRec(undefined)).length === 0 && S.getDetailRows(shiRec(undefined)).length === 2);
check('壊れた要素は読み飛ばし', S.getProcessRows(shiRec([null, 1, { from: 'あ' }, rounds[0]])).length === 1);
const sc = S.buildDetailCsvRows([shiRec(undefined), shiRec(rounds, 'trap')]);
check('CSV: 既存9列＋末尾1列、旧記録は空セル', sc[0].length === 10 && sc[0][9] === 'もんだいごとのかてい' && sc[1].length === 10 && sc[1][9] === '' && sc[2].length === 10 && sc[2][9].startsWith('もんだい1 り → りす（せいかい）'));
check('CSV: 既存列は不変（けっか=んでおわった）', sc[2][7] === 'んでおわった' && sc[2][2] === 10);

section('6. Common adapter 経由（getRecordDetails / getCsvActions）');
const tAct = dash.getCsvActions('tokei-app'), sAct = dash.getCsvActions('shiritori2');
check('CSV actions 1件ずつ（新しい並行機構なし）', tAct.length === 1 && sAct.length === 1);
check('tokei: getRecordDetails が過程行を返し、既存行は重複しない', (function () { const d = dash.getRecordDetails('tokei-app', tokeiRec([q({})])); return d.length === 3 && d.filter(x => x.label === 'むずかしさ').length === 1; })());
check('shiritori2: getRecordDetails が過程行を返す', dash.getRecordDetails('shiritori2', shiRec(rounds, 'trap')).length === 2 + 4);
check('tokei CSV buildRows == 共有モジュール', JSON.stringify(tAct[0].buildRows([tokeiRec([q({})])])) === JSON.stringify(T.buildDetailCsvRows([tokeiRec([q({})])])));
const st = new FakeStorage();
st.setItem('tokei_log', JSON.stringify([tokeiRec(undefined), tokeiRec([q({})])]));
st.setItem('shiritori2_log', JSON.stringify([shiRec(undefined), shiRec(rounds, 'trap')]));
const col = dash.collectRecords({ storage: st, appIds: ['tokei-app', 'shiritori2'], maxPerApp: 50 });
check('新旧混在でもnormalize成功・エラー0・活動名の名前空間は不変', col.records.length === 4 && col.errors.length === 0 && col.records.some(r => r.activity === 'tokei-both') && col.records.some(r => r.activity === 'shiritori2-10mon'), col.errors);
check('summary/metricsは過程の有無に依存しない', col.records.filter(r => r.appId === 'tokei-app').every(r => r.summary === '3問中1問正解'));

console.log(`\n${pass + fail} checks run, ${pass} passed, ${fail} failed.`);
console.log(fail === 0 ? 'ALL PASS.' : 'FAILURES PRESENT.');
process.exit(fail === 0 ? 0 : 1);
