#!/usr/bin/env node
// 過程記録 Phase E(おかねのおべんきょう・キャッシュレス)の golden テスト。
// 共有モジュール(assets/js/okane-record-detail.js / cashless-record-detail.js)の過程の行・CSV・旧記録・壊れた入力・自由入力の非出力を確認する。
// Usage: node tools/record-dashboard-poc/process-record-phase-e-golden-tests.js
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const OK = require(path.join(ROOT, 'assets/js/okane-record-detail.js'));
const CL = require(path.join(ROOT, 'assets/js/cashless-record-detail.js'));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const dash = require(path.join(ROOT, 'assets/js/record-dashboard-foundation.js'));
const { FakeStorage } = require('./fixtures.js');
let pass = 0, fail = 0;
function check(label, ok, detail) { if (ok) { pass++; console.log('  [OK  ]', label); } else { fail++; console.log('  [FAIL]', label, detail !== undefined ? '— ' + JSON.stringify(detail) : ''); } }
function section(t) { console.log('\n=== ' + t + ' ==='); }
const ts = '2026-12-14T03:00:00.000Z';
const MARK = 'ひみつSENTINEL';

section('1. おかね: 構造化項目のある記録は問題ごとの過程の行を出す');
const mw = { ts, type: 'mistake', detail: 'もんだい「🍎 りんごは 120えんです」で ¥100 と こたえたが、せいかいは ¥80', schemaVersion: 1, data: { k: 'mondai_wrong', qt: 'change', items: [{ name: 'りんご', price: 120 }], paid: 200, chosen: 100, answer: 80 } };
const ms = { ts, type: 'mistake', detail: 'x', schemaVersion: 1, data: { k: 'mondai_wrong', qt: 'sum', items: [{ name: 'りんご', price: 120 }, { name: 'バナナ', price: 80 }], paid: null, chosen: 150, answer: 200 } };
const mt = { ts, type: 'mistake', detail: 'x', schemaVersion: 1, data: { k: 'match_wrong', target: '100えん', chosen: 50, answer: 100 } };
const sh = { ts, type: 'mistake', detail: 'x', schemaVersion: 1, data: { k: 'shop_short', total: 650, paid: 500 } };
const sd = { ts, type: 'shop', detail: 'x', schemaVersion: 1, data: { k: 'shop_done', total: 650, paid: 1000, change: 350 } };
const md = { ts, type: 'mondai', detail: 'x', schemaVersion: 1, data: { k: 'mondai_done', correct: 4, total: 5 } };
const td = { ts, type: 'match', detail: 'x', schemaVersion: 1, data: { k: 'match_done', pairs: 5 } };
const one = e => OK.getDetailRows(e)[0];
check('おつりのもんだいの間違い: 品物・金額・はらう金額・選んだ金額・正解', one(mw).label === 'もんだい' && one(mw).value === 'りんご 120円・200円 はらう：100円を えらんだ（せいかいは 80円）', one(mw));
check('あわせていくらのもんだいの間違い: ふたつの品物', one(ms).value === 'りんご 120円 と バナナ 80円：150円を えらんだ（せいかいは 200円）', one(ms));
check('マッチングの間違い', one(mt).label === 'マッチング' && one(mt).value === '100えんの え：50円を えらんだ（せいかいは 100円）', one(mt));
check('おかいもの(たりなかった / できた)', one(sh).value === 'ごうけい 650円：500円では たりなかった（あと 150円）' && one(sd).value === 'ごうけい 650円：1000円を はらった（おつり 350円）', [one(sh), one(sd)]);
check('もんだい・マッチングの完了', one(md).value === '4/5もん せいかい' && one(td).value === 'ぜんぶ せいかい（5もん）', [one(md), one(td)]);

section('2. おかね: 旧記録(文章のみ)・壊れた入力');
const legacy = { ts, type: 'mistake', detail: '「100えん」の えを ¥50 と まちがえた（せいかいは ¥100）', schemaVersion: 1 };
check('旧記録は過程の行を出さない(文章からの逆算はしない)・壊れない', OK.getDetailRows(legacy).length === 0 && OK.processCsvText(legacy) === '');
const broken = [null, 1, 'x', [], {}, { data: 5 }, { data: { k: 'mondai_wrong' } }, { data: { k: 'mondai_wrong', items: 'x', chosen: 1, answer: 2 } }, { data: { k: 'match_wrong', target: '', chosen: 1, answer: 2 } }, { data: { k: 'unknown' } }, { data: { k: 'shop_done', total: NaN, change: 1 } }];
check('壊れた・想定外の入力で例外を投げず、行を出さない', broken.every(b => { try { return OK.getDetailRows(b).length === 0; } catch (e) { return false; } }));

section('3. おかね: CSV(既存4列は不変・末尾に「かてい」)');
const csv = OK.buildDetailCsvRows([legacy, mw]);
check('見出しは既存4列 + かてい', csv[0].join(',') === '日付,時刻,しゅるい,ないよう,かてい', csv[0]);
check('既存の4列は従来どおり(旧記録は かてい が空・新しい記録は共通と同じ文言)', csv[1].length === 5 && csv[1][3] === legacy.detail && csv[1][4] === '' && csv[2][3] === mw.detail && csv[2][4] === 'もんだい ' + one(mw).value, csv);

section('4. おかね: 自由入力(オリジナル商品名など)は3経路のどこにも出ない');
const withMarker = Object.assign({}, mw, { data: Object.assign({}, mw.data, { customName: MARK, name: MARK }) });
const withMarker2 = { ts, type: 'shop', detail: '¥650のおかいもの（おつり ¥350）', schemaVersion: 1, data: { k: 'shop_done', total: 650, paid: 1000, change: 350, items: [{ name: MARK }], cart: MARK } };
const outs = JSON.stringify([OK.getDetailRows(withMarker), OK.getDetailRows(withMarker2), OK.buildDetailCsvRows([withMarker, withMarker2])]);
check('マーカーが過程の行・CSVに出ない(想定外の項目は読まない)', !outs.includes(MARK), outs.slice(0, 300));
check('品物名が長すぎる・制御文字だけの場合は出さない', OK.getDetailRows({ data: { k: 'mondai_wrong', qt: 'change', items: [{ name: 'あ'.repeat(40), price: 10 }], paid: 100, chosen: 1, answer: 2 } }).length === 0);

section('5. おかね: 共通画面(アダプタ)で新旧が読める・要約文は不変');
const st = new FakeStorage(); st.setItem('okane_activity_log', JSON.stringify([legacy, mw]));
global.donomanaOkaneRecordDetail = OK;
const col = dash.collectRecords({ storage: st, appIds: ['okane-app'], maxPerApp: 10 });
check('2件とも読める・エラーなし・要約文は detail のまま', col.errors.length === 0 && col.records.length === 2 && col.records.every((r, i) => r.summary === [legacy, mw][i].detail), col.errors);
check('共通の詳細: 新しい記録だけ過程の行・旧記録は空', dash.getRecordDetails('okane-app', mw).length === 1 && dash.getRecordDetails('okane-app', legacy).length === 0);

section('6. キャッシュレス: 体験ごとの過程(回数の表現)');
const qr = { timestamp: ts, appId: 'cashless-app', activity: 'cashless-qr', inputMethod: null, schemaVersion: 1, payload: { result: 'completed', level: 'normal', shop: 'パンや', amount: 300, balanceBefore: 1000, balanceAfter: 700, shortfallRetries: 1, amountRetries: 2, wrongShopShown: true, wrongShopPayAttempts: 1, checkPractice: true, switchScan: false, gaze: false } };
const bc = { timestamp: ts, appId: 'cashless-app', activity: 'cashless-barcode', inputMethod: null, schemaVersion: 1, payload: { result: 'completed', level: 'easy', shop: 'パンや', item: 'パン', amount: 120, balanceBefore: 500, balanceAfter: 380, shortfallRetries: 0, switchScan: false, gaze: false } };
const tf = { timestamp: ts, appId: 'cashless-app', activity: 'cashless-transfer', inputMethod: null, schemaVersion: 1, payload: { result: 'completed', level: 'normal', recipientNo: 3, amount: 200, balanceBefore: 900, balanceAfter: 700, shortfallRetries: 0, amountRetries: 1 } };
const ch = { timestamp: ts, appId: 'cashless-app', activity: 'cashless-charge', inputMethod: null, schemaVersion: 1, payload: { result: 'completed', level: 'hard', amount: 500, balanceBefore: 100, balanceAfter: 600, balanceCap: 1000, capRetries: 2, amountRetries: 0, source: 'home' } };
const otp = { timestamp: ts, appId: 'cashless-app', activity: 'cashless-otp', inputMethod: null, schemaVersion: 1, payload: { result: 'completed', level: 'normal', context: 'transfer', digits: 4, inputMode: 'keypad', wrongAttempts: 2, otpReissues: 1, scenarioShown: true, didShareCode: true, shareAttempts: 2, expiredShown: false } };
const txt = e => CL.getProcessRows(e).map(r => r.label + ' ' + r.value);
check('QR: あらまし + おみせ + のこり + いれなおし(回数) + ちがうおみせ + かくにん', eq(txt(qr), ['たいけん QRコードで はらう', 'レベル ふつう', 'きんがく 300円', 'おみせ パンや', 'のこりの おかね 1000円 → 700円', 'いれなおし 金額 2回・おかねが たりなくて 1回', 'ちがう おみせの QR でた（まちがえて はらおうとした 1回）', 'かくにん おみせの なまえを たしかめる れんしゅう']), txt(qr));
check('バーコード: しなもの・いれなおし なし', txt(bc).includes('しなもの パン') && txt(bc).includes('いれなおし なし'), txt(bc));
check('チャージ: うえを こえて 2回', txt(ch).includes('いれなおし うえを こえて 2回'), txt(ch));
check('ばんごう: けたすう・いれかた・まちがい・あたらしい ばんごう・しらないひとの場面', eq(txt(otp), ['たいけん ばんごうを いれる', 'レベル ふつう', 'どこで そうきんの とき', 'けたすう 4けた', 'いれかた かずの ボタンで いれた', 'まちがい 2回', 'あたらしい ばんごう 1回', 'しらない ひとの ばめん 「おしえる」を 2回 えらんだ（えらびなおし）']), txt(otp));
check('「N回目にできた」のような順序の表現は使わない', [qr, bc, tf, ch, otp].every(e => !/かいめ|回目/.test(txt(e).join('\n'))));
const csvc = CL.buildDetailCsvRows([qr, tf]);
check('CSV: 日付,時刻,たいけん,レベル,きんがく,かてい(過程の列が末尾)', csvc[0].join(',') === '日付,時刻,たいけん,レベル,きんがく,かてい' && csvc[1].length === 6 && csvc[1][5] === CL.processCsvText(qr) && csvc[1][5].includes('いれなおし 金額 2回'), csvc);

section('7. キャッシュレス: 入力番号・送金相手の名前は3経路に出ない(送金相手の番号も過程に出さない)');
const leaky = JSON.parse(JSON.stringify(tf)); Object.assign(leaky.payload, { recipientName: MARK, name: MARK, enteredCode: '1234MARK', otpValue: '9876MARK', note: MARK });
const leakyOtp = JSON.parse(JSON.stringify(otp)); Object.assign(leakyOtp.payload, { code: '5555MARK', entered: '4321MARK', recipientName: MARK });
const o7 = JSON.stringify([CL.getProcessRows(leaky), CL.getDetailRows(leakyOtp), CL.buildDetailCsvRows([leaky, leakyOtp])]);
check('マーカー・入力番号が過程の行・CSVに出ない', !/MARK|ひみつ/.test(o7), o7.slice(0, 300));
check('送金相手の番号(recipientNo)も過程の行・CSVに出ない', !CL.getProcessRows(tf).some(r => /あいて|ばん$/.test(r.label)) && !CL.processCsvText(tf).includes('あいて'), txt(tf));
check('店名・品名が長すぎる・制御文字の場合は出さない', !CL.getStepRows({ activity: 'cashless-barcode', payload: { shop: 'あ'.repeat(40), item: '\u0001' } }).some(r => r.label === 'おみせ' || r.label === 'しなもの'));
check('壊れた入力で例外を投げない', [null, 1, 'x', [], {}, { payload: 5 }, { activity: 'zzz', payload: {} }].every(b => { try { CL.getProcessRows(b); CL.processCsvText(b); CL.summaryText(b); return true; } catch (e) { return false; } }));

section('8. キャッシュレス: 共通画面(アダプタ)・既存の要約文は不変');
const st2 = new FakeStorage(); st2.setItem('cashless_log', JSON.stringify([qr, tf, otp]));
global.donomanaCashlessRecordDetail = CL;
const col2 = dash.collectRecords({ storage: st2, appIds: ['cashless-app'], maxPerApp: 10 });
check('3件とも読める・エラーなし', col2.errors.length === 0 && col2.records.length === 3, col2.errors);
check('既存の要約文は変わらない(QR / そうきん / ばんごう)', col2.records[0].summary.startsWith('QRコードで 300円 はらいました') && col2.records[1].summary.startsWith('そうきんで 200円 おくりました') && col2.records[2].summary.startsWith('ばんごうを いれました'), col2.records.map(r => r.summary));
check('共通の詳細 == 共有モジュールの行・CSVアクションがある', eq(dash.getRecordDetails('cashless-app', qr), CL.getDetailRows(qr)) && dash.getCsvActions('cashless-app').length === 1 && eq(dash.getCsvActions('cashless-app')[0].buildRows([qr]), CL.buildDetailCsvRows([qr])));

section('9. 他の教材は変わらない(kind を持たない教材は従来どおり)');
const SG = require(path.join(ROOT, 'assets/js/sugoroku-record-detail.js'));
const TT = require(path.join(ROOT, 'assets/js/timetable-record-detail.js'));
check('すごろくの kind(順位の帯・見出し・過程)と見出し文言は変わらない', SG.SECTION_TITLE === 'さいころを ふった じゅんばん' && SG.getDetailRows({ payload: { cells: 20, players: 2, finished: true, turns: [{ n: 1, who: 'プレイヤー1', dice: 3, from: 0, to: 3, event: '' }], ranks: [{ who: 'プレイヤー1', rank: 1, done: true, pos: 20 }, { who: 'プレイヤー2', rank: 2, done: false, pos: 3 }] } }).map(r => r.kind).join(',') === 'result,section,process');
check('おかね・キャッシュレスの行に kind は付かない(従来どおりの1行表示)', !JSON.stringify([OK.getDetailRows(mw), CL.getDetailRows(qr)]).includes('"kind"'));

console.log(`\n${pass + fail} checks run, ${pass} passed, ${fail} failed.`);
console.log(fail === 0 ? 'ALL PASS.' : 'FAILURES PRESENT.');
process.exit(fail === 0 ? 0 : 1);
