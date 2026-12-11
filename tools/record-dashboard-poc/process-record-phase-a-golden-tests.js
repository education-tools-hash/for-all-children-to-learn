#!/usr/bin/env node
// Phase LEARNING-RECORD-PROCESS-PHASE-A — Golden tests for the process record of
// すうじ (data.pairs[]), マッチング (payload.movesDetail[]) and レジ (payload.process).
// Covers the three shared modules and the Common adapters (getDetails / CSV).
// Real-page behaviour is covered by process-record-phase-a-realbrowser-test.js.
//
// Usage: node tools/record-dashboard-poc/process-record-phase-a-golden-tests.js
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const SU = require(path.join(ROOT, 'assets/js/suji-record-detail.js'));
const MA = require(path.join(ROOT, 'assets/js/matching-record-detail.js'));
const RE = require(path.join(ROOT, 'assets/js/register-record-detail.js'));
global.donomanaSujiRecordDetail = SU;
global.donomanaMatchingRecordDetail = MA;
global.donomanaRegisterRecordDetail = RE;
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

// ───────── すうじ ─────────
const sujiMatch = (pairs, extra) => ({ time: '2026/12/11 10:05', type: 'match', data: Object.assign({ difficulty: 1 }, pairs === undefined ? {} : { pairs: pairs }, extra || {}), schemaVersion: 1 });
const sujiTrace = { time: '2026/12/11 10:00', type: 'trace', data: { num: 3 }, schemaVersion: 1 };

section('1. すうじ: 過程行の文言');
const sp = SU.getProcessRows(sujiMatch([
  { num: 3, attempts: 2, wrongWith: ['5'] },
  { num: 1, attempts: 1, wrongWith: [] },
  { num: 4, attempts: 4, wrongWith: ['1', '2', '5'] },
  { num: 2, attempts: 9, wrongWith: ['1', '3', '4', '5', '1'] }
]));
check('4行・ラベルは もんだい+番号', sp.length === 4 && sp[0].label === 'もんだい1' && sp[3].label === 'もんだい4', sp);
check('間違えたペア: 「3：5こ を選んで、やりなおして せいかい（2回目）」', sp[0].value === '3：5こ を選んで、やりなおして せいかい（2回目）', sp[0]);
check('一回で合ったペア: 「1：1かいめで せいかい」', sp[1].value === '1：1かいめで せいかい', sp[1]);
check('複数回: 選んだ相手が順に並ぶ', sp[2].value === '4：1こ、2こ、5こ を選んで、やりなおして せいかい（4回目）', sp[2]);
check('5件超: 総試行回数は残り、記録が5回までである旨', sp[3].value.includes('（9回目）') && sp[3].value.includes('最初の5回まで'), sp[3]);
check('解釈文・undefined/NaNを含まない', sp.every(r => !NO_INTERP.test(r.label + r.value) && noBad(r.label + r.value)));
section('2. すうじ: 旧記録・壊れたデータ');
check('pairs無し(旧記録) → 過程行なし', SU.getProcessRows(sujiMatch(undefined)).length === 0);
check('trace記録 → 過程行なし(なぞりの正誤は作らない)', SU.getProcessRows(sujiTrace).length === 0);
check('pairs が配列でない → 空', SU.getProcessRows(sujiMatch('x')).length === 0 && SU.getProcessRows(sujiMatch({})).length === 0);
check('壊れた要素は読み飛ばし', SU.getProcessRows(sujiMatch([null, 5, 'x', { num: 'a' }, { attempts: 2 }, { num: 2, attempts: 1 }])).length === 1);
check('entry/data が壊れていても空配列(例外なし)', SU.getProcessRows(null).length === 0 && SU.getProcessRows({}).length === 0 && SU.getProcessRows({ type: 'match', data: 'x' }).length === 0);
check('attemptsだけ欠落でもwrongWithから推定', SU.getProcessRows(sujiMatch([{ num: 2, wrongWith: ['1'] }]))[0].value === '2：1こ を選んで、やりなおして せいかい（2回目）');
section('3. すうじ: CSV');
const scsv = SU.buildDetailCsvRows([sujiTrace, sujiMatch(undefined), sujiMatch([{ num: 3, attempts: 2, wrongWith: ['5'] }, { num: 1, attempts: 1, wrongWith: [] }], { difficulty: 3 })]);
check('ヘッダー: 既存5列＋末尾に「もんだいごとのかてい」', scsv[0].length === 6 && scsv[0][5] === 'もんだいごとのかてい' && scsv[0].slice(0, 5).join('|') === '日付|時刻|種類|すうじ|くわしく', scsv[0]);
check('全行6列', scsv.every(r => r.length === 6));
check('なぞり行: 既存値(なぞり/3/○)・過程セル空', scsv[1][2] === 'なぞり' && scsv[1][3] === 3 && scsv[1][4] === '○' && scsv[1][5] === '');
check('旧マッチング行: 過程セル空・既存値(1-5 クリア)', scsv[2][2] === 'マッチング' && scsv[2][4] === '1-5 クリア' && scsv[2][5] === '');
check('新マッチング行: 「 / 」区切りで画面と同じ文言', scsv[3][4] === '11-20 クリア' && scsv[3][5] === 'もんだい1 3：5こ を選んで、やりなおして せいかい（2回目） / もんだい2 1：1かいめで せいかい', scsv[3][5]);
check('CSV過程セル = 行(label+value)を「 / 」でつないだもの(同一関数)', scsv[3][5] === SU.getProcessRows(sujiMatch([{ num: 3, attempts: 2, wrongWith: ['5'] }, { num: 1, attempts: 1, wrongWith: [] }])).map(r => r.label + ' ' + r.value).join(' / '));

// ───────── マッチング ─────────
const maRec = (movesDetail, extra) => ({ timestamp: '2026-12-11T01:00:00.000Z', appId: 'matching-app', activity: 'match-solo', inputMethod: null, schemaVersion: 1, payload: Object.assign({ mode: 'solo', level: 'easy', pairs: 3, displayMode: 'img-text', usedCustomSet: false, moves: 5, durationSec: 40 }, movesDetail === undefined ? {} : { movesDetail: movesDetail }, extra || {}) });
const std = [
  { pair: 0, result: 'miss', cards: ['ねこ', 'いぬ'], pair2: 1 },
  { pair: 0, result: 'match', cards: ['ねこ', 'ねこ'] },
  { pair: 2, result: 'match', cards: ['ぱんだ', 'ぱんだ'] },
  { pair: 1, result: 'miss', cards: ['いぬ', 'ぱんだ'], pair2: 2 },
  { pair: 1, result: 'match', cards: ['いぬ', 'いぬ'] }
];
section('4. マッチング: 過程行の文言');
const mp = MA.getProcessRows(maRec(std));
check('マッチした順に3行', mp.length === 3 && mp[0].label === 'もんだい1' && mp[2].label === 'もんだい3', mp);
check('間違えてからマッチ: 「ねこ：2かいめで マッチ（ねこといぬを選んだ）」', mp[0].value === 'ねこ：2かいめで マッチ（ねこといぬを選んだ）', mp[0]);
check('一回で合ったペア: 「ぱんだ：1かいめで マッチ」', mp[1].value === 'ぱんだ：1かいめで マッチ', mp[1]);
check('他のペアとの取り違えも、そのペアの試行に数える', mp[2].value === 'いぬ：3かいめで マッチ（ねこといぬ、いぬとぱんだを選んだ）', mp[2]);
check('解釈文・undefined/NaNを含まない', mp.every(r => !NO_INTERP.test(r.label + r.value) && noBad(r.label + r.value)));
const customMoves = [
  { pair: 0, result: 'miss', cards: [0, 1], pair2: 1 },
  { pair: 0, result: 'match', cards: [0, 0] },
  { pair: 1, result: 'match', cards: [1, 1] }
];
const mc = MA.getProcessRows(maRec(customMoves, { usedCustomSet: true }));
check('カスタムセット: 「ペア1：2かいめで マッチ」(カード名なし・括弧なし)', mc.length === 2 && mc[0].value === 'ペア1：2かいめで マッチ' && mc[1].value === 'ペア2：2かいめで マッチ', mc);
check('カスタムセットの行にカード名らしき文字列が混ざらない', mc.every(r => !/ねこ|いぬ/.test(r.value)));
check('カスタムセットでも、万一カード名(文字列)が入っていても行には出さない', MA.getProcessRows(maRec([{ pair: 0, result: 'miss', cards: ['SECRET', 'X'], pair2: 1 }, { pair: 0, result: 'match', cards: ['SECRET', 'SECRET'] }], { usedCustomSet: true })).every(r => !/SECRET/.test(r.value)));
const vs = MA.getProcessRows(maRec([{ pair: 0, result: 'match', cards: ['ねこ', 'ねこ'], player: 2 }], { mode: 'vs', playerCount: 2 }));
check('対戦: playerは行に出ず1行のまま・文言は同じ', vs.length === 1 && vs[0].value === 'ねこ：1かいめで マッチ', vs);
const omitted = MA.getProcessRows(maRec(std, { movesDetailOmitted: 7 }));
check('上限超過: 件数だけ残し、メモ行を末尾に出す', omitted.length === 4 && omitted[3].label === 'メモ' && omitted[3].value.includes('のこり7手') && omitted[3].value.includes('最初の5手'), omitted[3]);
section('5. マッチング: 旧記録・壊れたデータ・CSV');
check('movesDetail無し(旧記録) → 過程行なし', MA.getProcessRows(maRec(undefined)).length === 0);
check('配列でない/壊れた要素/null → 例外なし・読み飛ばし', MA.getProcessRows(maRec('x')).length === 0 && MA.getProcessRows(maRec([null, 3, 'x', { pair: 'a' }, { pair: 0, result: 'zz', cards: [] }, std[1]])).length === 1 && MA.getProcessRows(null).length === 0 && MA.getProcessRows({ payload: 'x' }).length === 0);
const mcsv = MA.buildDetailCsvRows([maRec(undefined), maRec(std), maRec(customMoves, { usedCustomSet: true, mode: 'vs', playerCount: 3 })]);
check('ヘッダー: 既存9列＋末尾に「もんだいごとのかてい」', mcsv[0].length === 10 && mcsv[0][9] === 'もんだいごとのかてい' && mcsv[0][8] === 'オリジナルセット', mcsv[0]);
check('全行10列・旧記録の過程セルは空・既存列は不変', mcsv.every(r => r.length === 10) && mcsv[1][9] === '' && mcsv[1].slice(2, 9).join('|') === 'ひとりで|かんたん|3|5||40|いいえ', mcsv[1].slice(2, 9));
check('新記録: 画面と同じ文言を「 / 」でつなぐ', mcsv[2][9] === 'もんだい1 ねこ：2かいめで マッチ（ねこといぬを選んだ） / もんだい2 ぱんだ：1かいめで マッチ / もんだい3 いぬ：3かいめで マッチ（ねこといぬ、いぬとぱんだを選んだ）', mcsv[2][9]);
check('カスタムセットCSV: カード名なし', mcsv[3][9] === 'もんだい1 ペア1：2かいめで マッチ / もんだい2 ペア2：2かいめで マッチ' && mcsv[3][8] === 'はい', mcsv[3]);

// ───────── レジ ─────────
const reRec = (process, extra) => ({ timestamp: '2026-12-11T03:00:00.000Z', appId: 'register-app', activity: 'checkout', inputMethod: null, schemaVersion: 1, payload: Object.assign({ itemCount: 3, totalAmount: 380, paymentReceived: 500, change: 120, items: [{ name: 'りんご', quantity: 2, unitPrice: 100, subtotal: 200 }, { name: 'みかん', quantity: 1, unitPrice: 180, subtotal: 180 }] }, process === undefined ? {} : { process: process }, extra || {}) });
section('6. レジ: 過程行の文言');
const rp = RE.getProcessRows(reRec({ events: [{ k: 'add', n: 'りんご' }, { k: 'add', n: 'りんご' }, { k: 'add', n: 'ばなな' }, { k: 'del', n: 'ばなな' }, { k: 'add', n: 'みかん' }], corrections: 1, durationSec: 30 }));
check('1会計=1行', rp.length === 1 && rp[0].label === 'かいけいの かてい', rp);
check('操作の流れを1行に(連続追加は×2・消した・おあずかり(なおし)・おつり)', rp[0].value === 'りんご×2 を入れた → ばなな を入れた → ばなな を消した → みかん を入れた → おあずかり 500円（なおし 1回） → おつり 120円', rp[0].value);
const rp0 = RE.getProcessRows(reRec({ events: [{ k: 'add', n: 'りんご' }, { k: 'inc', n: 'りんご' }, { k: 'dec', n: 'りんご' }, { k: 'reset' }, { k: 'add', n: 'みかん' }], corrections: 0, durationSec: 5 }));
check('なおし0回: 括弧を出さない / 数量変更・リセットの文言', rp0[0].value === 'りんご を入れた → りんご を1こ ふやした → りんご を1こ へらした → ぜんぶ 消した → みかん を入れた → おあずかり 500円 → おつり 120円', rp0[0].value);
const rpo = RE.getProcessRows(reRec({ events: [{ k: 'add', n: 'りんご' }], eventsOmitted: 12, corrections: 2, durationSec: 5 }));
check('操作が上限超過: 件数だけ残す旨を出す', rpo[0].value.includes('このほか 12回の操作は きろくしていません') && rpo[0].value.includes('（なおし 2回）'), rpo[0].value);
check('解釈文・undefined/NaNを含まない', [rp, rp0, rpo].every(a => noBad(a[0].value) && !NO_INTERP.test(a[0].value)));
section('7. レジ: 旧記録・壊れたデータ・CSV');
check('process無し(旧記録) → 過程行なし', RE.getProcessRows(reRec(undefined)).length === 0);
check('processが壊れていても空(例外なし)', RE.getProcessRows(reRec('x')).length === 0 && RE.getProcessRows(reRec({})).length === 0 && RE.getProcessRows(reRec({ events: 'x' })).length === 0 && RE.getProcessRows(null).length === 0 && RE.getProcessRows({ payload: 'x' }).length === 0);
check('壊れた要素は読み飛ばし・商品名欠落は代替語', RE.getProcessRows(reRec({ events: [null, 5, { k: 'zz' }, { k: 'add' }], corrections: 'a' }))[0].value.startsWith('（しょうひん） を入れた') && noBad(RE.getProcessRows(reRec({ events: [null, { k: 'add' }], corrections: 'a' }))[0].value));
const rcsv = RE.buildDetailCsvRows([reRec(undefined), reRec({ events: [{ k: 'add', n: 'りんご' }], corrections: 1, durationSec: 4 }), reRec({ events: [{ k: 'add', n: '=SUM(A1)' }], corrections: 0, durationSec: 4 })]);
check('ヘッダー: 既存7列＋末尾に「かいけいのかてい」', rcsv[0].length === 8 && rcsv[0][7] === 'かいけいのかてい' && rcsv[0][6] === 'おつり', rcsv[0]);
check('全行8列・旧記録は過程セル空・既存列は不変', rcsv.every(r => r.length === 8) && rcsv[1][7] === '' && rcsv[1].slice(3, 7).join('|') === '3|380|500|120' && rcsv[1][2] === 'りんご×2（200円）／みかん×1（180円）', rcsv[1]);
check('新記録: 画面と同じ文言', rcsv[2][7] === 'りんご を入れた → おあずかり 500円（なおし 1回） → おつり 120円', rcsv[2][7]);
check('Formula Injection対策: 商品名が=で始まる場合は先頭にシングルクォート', rcsv[3][7].startsWith("'=SUM(A1)"), rcsv[3][7]);

// ───────── Common adapter ─────────
section('8. Common adapter 経由(getRecordDetails / getCsvActions)');
const aS = dash.getCsvActions('suji-manabou'), aM = dash.getCsvActions('matching-app'), aR = dash.getCsvActions('register-app');
check('CSV actions 1件ずつ(新しい並行機構なし)', aS.length === 1 && aM.length === 1 && aR.length === 1);
const sRec = sujiMatch([{ num: 3, attempts: 2, wrongWith: ['5'] }]);
check('suji: getRecordDetails が過程行を返す(旧記録は空)', dash.getRecordDetails('suji-manabou', sRec).length === 1 && dash.getRecordDetails('suji-manabou', sujiMatch(undefined)).length === 0 && dash.getRecordDetails('suji-manabou', sujiTrace).length === 0);
check('matching: getRecordDetails が過程行を返す', dash.getRecordDetails('matching-app', maRec(std)).length === 3 && dash.getRecordDetails('matching-app', maRec(undefined)).length === 0);
check('register: getRecordDetails が過程行を返す', dash.getRecordDetails('register-app', reRec({ events: [{ k: 'add', n: 'a' }], corrections: 0, durationSec: 1 })).length === 1 && dash.getRecordDetails('register-app', reRec(undefined)).length === 0);
check('CSV buildRows == 共有モジュール', JSON.stringify(aS[0].buildRows([sRec])) === JSON.stringify(SU.buildDetailCsvRows([sRec])) && JSON.stringify(aM[0].buildRows([maRec(std)])) === JSON.stringify(MA.buildDetailCsvRows([maRec(std)])) && JSON.stringify(aR[0].buildRows([reRec(undefined)])) === JSON.stringify(RE.buildDetailCsvRows([reRec(undefined)])));
const st = new FakeStorage();
st.setItem('suji_log', JSON.stringify([sujiTrace, sujiMatch(undefined), sRec]));
st.setItem('matching_log', JSON.stringify([maRec(undefined), maRec(std)]));
st.setItem('register_log', JSON.stringify([reRec(undefined), reRec({ events: [{ k: 'add', n: 'りんご' }], corrections: 0, durationSec: 3 })]));
const col = dash.collectRecords({ storage: st, appIds: ['suji-manabou', 'matching-app', 'register-app'], maxPerApp: 50 });
check('新旧混在でもnormalize成功・エラー0・件数どおり', col.records.length === 7 && col.errors.length === 0, col.errors);
check('summary/metricsは過程の有無に依存しない(旧記録と同じ形)', col.records.filter(r => r.appId === 'matching-app').every(r => r.summary === '3ペアを5手で完成' && r.metrics.moves === 5) && col.records.filter(r => r.appId === 'register-app').every(r => r.summary === '3点購入。合計380円'));
check('suji: 既存のsummary/activityは不変', col.records.filter(r => r.appId === 'suji-manabou').map(r => r.activity).sort().join(',') === 'match,match,trace' && col.records.find(r => r.activity === 'match').summary === 'すうじのマッチング練習をしました');
check('register: 既存のprivacyLevelは不変(medium)', col.records.filter(r => r.appId === 'register-app').every(r => r.privacyLevel === 'medium'));

console.log(`\n${pass + fail} checks run, ${pass} passed, ${fail} failed.`);
console.log(fail === 0 ? 'ALL PASS.' : 'FAILURES PRESENT.');
process.exit(fail === 0 ? 0 : 1);
