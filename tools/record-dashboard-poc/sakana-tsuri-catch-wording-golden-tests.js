#!/usr/bin/env node
// さかなつりの記録の文言直し(「魚の さかなが」の重複をなくす)の Golden Test。
// Usage: node tools/record-dashboard-poc/sakana-tsuri-catch-wording-golden-tests.js
// 3経路(教材内ビューアの要約=summaryText / 共通「学習のきろく」の normalize.summary と詳細行 /
// CSV の過程列)が同じ文を出すこと、魚の名前の種類ごとに重複・不自然な言い方が出ないこと、
// 保存済みの記録(キーだけを保存)を書き換えずに新しい文で読めることを確認する。合成データのみ。
'use strict';
const path = require('path');
const REPO = path.join(__dirname, '..', '..');
const dash = require(path.join(REPO, 'assets', 'js', 'record-dashboard-foundation.js'));
const D = require(path.join(REPO, 'assets', 'js', 'sakana-tsuri-record-detail.js'));
const { FakeStorage } = require('./fixtures.js');
global.donomanaSakanaTsuriRecordDetail = D;

let pass = 0, fail = 0;
function check(label, ok, detail) {
  if (ok) { pass++; console.log('  [OK  ]', label); }
  else { fail++; console.log('  [FAIL]', label, detail !== undefined ? ('— ' + JSON.stringify(detail)) : ''); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }
const DUP = /魚の さかな|魚のさかな|さかなの さかな|さかなのさかな|魚の魚|さかな さかな/;
const rec = (payload, ts) => ({ timestamp: ts || '2026-12-01T01:00:00.000Z', appId: 'sakana-tsuri', activity: 'hold', inputMethod: 'tap', schemaVersion: 1, payload: Object.assign({ reelMethod: 'hold', durationMs: 8000, sessionId: 'S1' }, payload) });

section('1. いまの3種類の魚 × 3つの大きさ: 要約の文');
const sizes = { small: 'ちいさい', medium: 'ふつう', large: 'おおきい' };
const types = { orange: 'オレンジの魚', 'red-white': '赤白の魚', spotted: 'まだら模様の魚' };
for (const sk of Object.keys(sizes)) for (const tk of Object.keys(types)) {
  const s = D.summaryText({ caughtSize: sk, caughtColor: tk });
  check(sizes[sk] + ' ' + types[tk] + ' → 「' + s + '」', s === sizes[sk] + ' ' + types[tk] + 'が つれました' && !DUP.test(s), s);
}
check('例: ちいさい オレンジの魚が つれました', D.summaryText({ caughtSize: 'small', caughtColor: 'orange' }) === 'ちいさい オレンジの魚が つれました');

section('2. 名前が欠けた・知らない値の文(推測しない・不自然にならない)');
const odd = [
  [{ caughtColor: 'spotted' }, 'まだら模様の魚が つれました', 'まだら模様の魚を つった'],
  [{ caughtSize: 'small' }, 'ちいさい さかなが つれました', 'ちいさい さかなを つった'],
  [{}, 'さかなが つれました', 'さかなを つった'],
  [{ caughtSize: 'x', caughtColor: 'y' }, 'さかなが つれました', 'さかなを つった']
];
for (const [p, ws, wp] of odd) {
  const s = D.summaryText(p);
  const e = rec(p), pr = D.getProcessRows(e, [e])[0].value.replace(/（\d+びょう）$/, '');
  check(JSON.stringify(p) + ' 要約=「' + s + '」', s === ws && !DUP.test(s), s);
  check(JSON.stringify(p) + ' 過程の行=「' + pr + '」', pr === wp && !DUP.test(pr) && !/^ちいさい を|^を /.test(pr), pr);
}
check('入力が object でないときの既存の文は変わらない', D.summaryText(null) === 'さかなつりに取り組みました' && D.summaryText('x') === 'さかなつりに取り組みました');

section('3. 名前の種類ごと(「魚」で終わる・「さかな」で終わる・種類名)でも重複しない');
const saved = Object.assign({}, D.FISH_TYPE_LABELS);
D.FISH_TYPE_LABELS.t_gyo = 'とくべつな魚'; D.FISH_TYPE_LABELS.t_saka = 'きんの さかな'; D.FISH_TYPE_LABELS.t_aji = 'あじ'; D.FISH_TYPE_LABELS.t_tai = 'たい';
for (const k of ['t_gyo', 't_saka', 't_aji', 't_tai']) {
  const nm = D.FISH_TYPE_LABELS[k];
  const s = D.summaryText({ caughtSize: 'medium', caughtColor: k });
  const e = rec({ caughtSize: 'medium', caughtColor: k });
  const pr = D.getProcessRows(e, [e])[0].value;
  check('名前「' + nm + '」: 要約=「' + s + '」', s === 'ふつう ' + nm + 'が つれました' && !DUP.test(s), s);
  check('名前「' + nm + '」: 過程=「' + pr + '」', pr === 'ふつう ' + nm + 'を つった（8びょう）' && !DUP.test(pr), pr);
}
for (const k of ['t_gyo', 't_saka', 't_aji', 't_tai']) delete D.FISH_TYPE_LABELS[k];
check('テスト用に足した名前を戻した(定義は3種類のまま)', JSON.stringify(D.FISH_TYPE_LABELS) === JSON.stringify(saved) && Object.keys(saved).length === 3);

section('4. 3経路(教材内ビューア・共通画面・CSV)で同じ名詞句が出る');
{
  const log = [rec({ caughtSize: 'small', caughtColor: 'orange', trialNumber: 1 }, '2026-12-01T01:00:00.000Z'), rec({ caughtSize: 'large', caughtColor: 'red-white', trialNumber: 2 }, '2026-12-01T01:01:00.000Z')];
  const st = new FakeStorage(); st.setItem('sakana-tsuri_records', JSON.stringify(log));
  const col = dash.collectRecords({ storage: st, appIds: ['sakana-tsuri'], maxPerApp: 50 });
  check('共通画面の要約(normalize.summary)が教材内ビューアの要約と同一', log.every(e => col.records.some(r => r.timestamp === e.timestamp && r.summary === D.summaryText(e.payload))), col.records.map(r => r.summary));
  check('共通画面の要約に重複が出ない', col.records.every(r => !DUP.test(r.summary)) && col.records.some(r => r.summary === 'ちいさい オレンジの魚が つれました'));
  const last = log[1];
  const rows = D.getProcessRows(last, log);
  check('過程の行(教材内・共通画面の詳細が共有)に重複がない', rows.length === 2 && rows[0].value === 'ちいさい オレンジの魚を つった（8びょう）' && rows[1].value === 'おおきい 赤白の魚を つった（8びょう）' && rows.every(r => !DUP.test(r.value)), rows);
  const csv = D.buildDetailCsvRows(log);
  const cell = csv[2][csv[0].indexOf(D.CSV_PROCESS_HEADER)];
  check('CSVの過程列は同じ行を連ねた文', cell === '1かいめ ちいさい オレンジの魚を つった（8びょう） / 2かいめ おおきい 赤白の魚を つった（8びょう）' && !DUP.test(cell), cell);
  check('CSVの「釣れた魚」「大きさ」の列は従来どおり(名前・大きさのみ)', csv[1][2] === 'オレンジの魚' && csv[1][3] === 'ちいさい' && csv[2][2] === '赤白の魚' && csv[2][3] === 'おおきい', csv[1].slice(2, 4));
}

section('5. 保存済みの記録: 保存形式を変えず、読むときの文だけが新しくなる');
{
  const stored = rec({ caughtSize: 'small', caughtColor: 'orange' });
  const before = JSON.stringify(stored);
  D.summaryText(stored.payload); D.getDetailRows(stored); D.getProcessRows(stored, [stored]); D.buildDetailCsvRows([stored]);
  check('読んでも保存された記録そのものは変わらない(キーだけで、文は保存していない)', JSON.stringify(stored) === before && !/つれました|つった/.test(before));
  check('詳細行(釣れた魚・大きさ)は従来どおり', JSON.stringify(D.getDetailRows(stored).slice(0, 2)) === JSON.stringify([{ label: '釣れた魚', value: 'オレンジの魚' }, { label: '大きさ', value: 'ちいさい' }]));
  const legacy = { timestamp: '2026-09-01T00:00:00.000Z', appId: 'sakana-tsuri', activity: 'arc', inputMethod: 'tap', schemaVersion: 1, payload: { caughtColor: 'orange', caughtSize: 'large', reelMethod: 'arc' } };
  check('sessionId の無い古い記録も壊れず、新しい要約で読める', D.summaryText(legacy.payload) === 'おおきい オレンジの魚が つれました' && D.getProcessRows(legacy, [legacy]).length === 0);
}

console.log('\n' + (pass + fail) + ' checks run, ' + pass + ' passed, ' + fail + ' failed.');
process.exit(fail ? 1 : 0);
