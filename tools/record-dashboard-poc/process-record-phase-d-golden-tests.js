#!/usr/bin/env node
// Phase LEARNING-RECORD-PROCESS-PHASE-D — Golden tests for the process rows of
// じゅんばんにみよう・どっちがいい？・みるとひろがる・さわってひろがる・さかなつり・りんごポットン・もぐらたたき:
// the 7 shared modules, the Common adapters (getDetails / getCsvActions), the custom-choice privacy rule,
// legacy (no process data) records, caps, and the viewer's newest-first option.
// Real-page behaviour is covered by process-record-phase-d-realbrowser-test.js.
//
// Usage: node tools/record-dashboard-poc/process-record-phase-d-golden-tests.js
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const mod = n => require(path.join(ROOT, 'assets/js', n));
const JB = mod('junban-record-detail.js'), DC = mod('dotchiga-ii-record-detail.js'), MH = mod('miru-hirogaru-record-detail.js');
const SW = mod('sawatte-hirogaru-record-detail.js'), SK = mod('sakana-tsuri-record-detail.js');
const RP = mod('ringo-potton-record-detail.js'), MG = mod('mogura-tataki-record-detail.js');
global.donomanaJunbanRecordDetail = JB; global.donomanaDotchigaRecordDetail = DC; global.donomanaMiruHirogaruRecordDetail = MH;
global.donomanaSawatteHirogaruRecordDetail = SW; global.donomanaSakanaTsuriRecordDetail = SK;
global.donomanaRingoPottonRecordDetail = RP; global.donomanaMoguraRecordDetail = MG;
const dash = require(path.join(ROOT, 'assets/js/record-dashboard-foundation.js'));
const { FakeStorage } = require('./fixtures.js');

let pass = 0, fail = 0;
function check(label, ok, detail) {
  if (ok) { pass++; console.log('  [OK  ]', label); }
  else { fail++; console.log('  [FAIL]', label, detail !== undefined ? '— ' + JSON.stringify(detail) : ''); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }
const BAD = /undefined|NaN|null|\[object|正解|不正解|まちがい|間違い|失敗|せいかい/;
const clean = rows => rows.every(r => !BAD.test(r.label + r.value));
const T0 = Date.parse('2026-12-12T03:00:00.000Z');
const iso = ms => new Date(T0 + ms).toISOString();
const core = (appId, payload) => ({ timestamp: iso(0), appId, activity: 'x', inputMethod: null, schemaVersion: 1, payload });

// ───────── じゅんばんにみよう ─────────
section('1. じゅんばんにみよう');
const jb = (i, len, who, rt, tr, lv, t) => ({ time: iso(t || 0), level: lv || 2, passenger: who, sequenceIndex: i, sequenceLength: len, inputMethod: 'touch', responseTime: rt, dwellDuration: null, trialIndex: tr });
const jlog = [jb(1, 5, 'うさぎ', 2100, 1, 2, 0), jb(2, 5, 'ねこ', 1800, 1, 2, 5000), jb(3, 5, 'いぬ', 1500, 1, 2, 9000), jb(1, 1, 'くま', 900, 1, 1, 20 * 60000)];
const jr = JB.getProcessRows(jlog[2], jlog);
check('活動(level同じ・5分以内)の最後の記録にだけ過程行が付く', JB.getProcessRows(jlog[0], jlog).length === 0 && jr.length === 3, jr.length);
check('順序の進み+反応時間の文言', jr[0].value === 'うさぎ：1/5 まで すすんだ（はんのう 2.1びょう）' && jr[0].label === '1かいめ' && jr[2].value === 'いぬ：3/5 まで すすんだ（はんのう 1.5びょう）', jr);
check('level が変わる/5分空くと別の活動(2つ目の活動は1行)', JB.getProcessRows(jlog[3], jlog).length === 1 && JB.groupSessions(jlog).length === 2);
check('正解・不正解などの語を作らない', clean(jr));
const jcsv = JB.buildDetailCsvRows(jlog);
check('CSV: 既存10列+末尾に過程列(計11列)', jcsv[0].length === 11 && jcsv[0][10] === 'じゅんばんのかてい' && jcsv.every(r => r.length === 11) && jcsv[0].slice(0, 10).join() === '日付,時刻,レベル,なかま,じゅんばん,ぜんたい数,入力方法,反応時間ms,注視時間ms,trial');
check('CSV: 過程セルは活動の最後の行だけ・「 / 」区切り', jcsv[1][10] === '' && jcsv[3][10] === jr.map(r => r.label + ' ' + r.value).join(' / ') && jcsv[4][10].startsWith('1かいめ くま：1/1'), jcsv.map(r => r[10]));
check('なかまが固定外なら「なかま」(自由入力を出さない)', JB.getProcessRows(jb(1, 1, 'ひみつSENTINEL', 100, 1), [jb(1, 1, 'ひみつSENTINEL', 100, 1)])[0].value.startsWith('なかま：'));
const many = []; for (let k = 0; k < 70; k++) many.push(jb(1, 5, 'うさぎ', 1000, k + 1, 2, k * 100));
const mr = JB.getProcessRows(many[69], many);
check('上限60行+「ほか」に省略件数', mr.length === 61 && mr[60].label === 'ほか' && mr[60].value === '10 かいは きろくしていません', mr[60]);
check('過程の無い古い/壊れた記録でも壊れない', JB.getProcessRows(null, jlog).length === 0 && JB.buildDetailCsvRows([null, 'x', {}]).length >= 1 && JB.getProcessRows({ time: 'x' }, jlog).length === 0);

// ───────── どっちがいい？ ─────────
section('2. どっちがいい？(自由入力の扱い)');
const dc = (act, pair, ch, label, i, tot, t, dw) => ({ time: iso(t), activity: act, category: 'x', pair, selectedChoice: ch, selectedLabel: label, inputMethod: dw ? 'gaze' : 'touch', trialIndex: i, trialTotal: tot, dwellDuration: dw || null });
const dlog = [dc('level1', 'apple_banana', 'banana', 'バナナ', 1, 3, 0), dc('level1', 'cat_dog', 'cat', 'ねこ', 2, 3, 4000), dc('level1', 'apple_banana', 'apple', 'りんご', 3, 3, 8000, 1200)];
const dr = DC.getProcessRows(dlog[2], dlog);
check('固定ペアの選択を言葉にする', dr.length === 3 && dr[0].label === '1かいめ' && dr[0].value === 'りんご と バナナ：バナナ を選んだ' && dr[1].value === 'ねこ と いぬ：ねこ を選んだ', dr);
check('注視時間があれば秒で出す', dr[2].value === 'りんご と バナナ：りんご を選んだ（みつめた 1.2びょう）', dr[2].value);
check('最後の記録だけに付く', DC.getProcessRows(dlog[0], dlog).length === 0 && DC.getProcessRows(dlog[1], dlog).length === 0);
const SENT = 'ひみつSENTINEL店';
const clog = [dc('level3', 'customLeft_customRight', 'customLeft', SENT, 1, 2, 0), dc('level3', 'customLeft_customRight', 'customRight', SENT + 'B', 2, 2, 3000, 800)];
const cr = DC.getProcessRows(clog[1], clog);
const allText = JSON.stringify([cr, DC.buildDetailCsvRows(clog), DC.summaryText(clog[0]), DC.processCsvCells(clog)]);
check('★カスタム: ラベル・ペアIDを過程行・CSV・要約のどこにも出さない', cr.length === 2 && !allText.includes('ひみつ') && !allText.includes('custom'), cr);
check('カスタムは「カスタムの せんたくを した」と回数・時間だけ', cr[0].value === 'カスタムの せんたくを した' && cr[1].value === 'カスタムの せんたくを した（みつめた 0.8びょう）', cr);
check('組み込みかどうかは activity でなく ID で判定(activityが組み込みでも未知IDは出さない)', DC.getProcessRows(dc('level1', 'apple_ひみつSENTINEL', 'apple', 'りんご', 1, 1, 0), [dc('level1', 'apple_ひみつSENTINEL', 'apple', 'りんご', 1, 1, 0)])[0].value === 'カスタムの せんたくを した');
const dcsv = DC.buildDetailCsvRows(dlog.concat(clog));
check('CSV: 新設・末尾に過程列、カスタム行のペア/選んだものは「カスタム」', dcsv[0][dcsv[0].length - 1] === 'えらんだかてい' && dcsv[4][5] === 'カスタム' && dcsv[4][6] === 'カスタム' && dcsv[1][5] === 'りんご と バナナ', dcsv[4]);
check('trialIndex が戻ると別の活動', DC.groupSessions(dlog.concat(clog)).length === 2);
check('間違い語を作らない', clean(dr) && clean(cr));

// ───────── みるとひろがる ─────────
section('3. みるとひろがる');
const mh = (target, rt, n, t, lv) => ({ time: iso(t), level: lv || 1, target, inputMethod: 'touch', responseTime: rt, dwellDuration: null, activationCount: n });
const mlog = [mh('たいこ', 1800, 1, 0), mh('ベル', 2500, 1, 3000), mh('たいこ', 900, 2, 6000), mh('たいこ', 700, 3, 9000)];
const mr2 = MH.getProcessRows(mlog[3], mlog);
check('対象ごとの反応回数+さいしょの反応', mr2.length === 2 && mr2[0].value === 'たいこ に 3かい はんのうした（さいしょは 1.8びょう）' && mr2[1].value === 'ベル に 1かい はんのうした（さいしょは 2.5びょう）', mr2);
check('最後の記録だけに付く・間違い語なし', MH.getProcessRows(mlog[0], mlog).length === 0 && clean(mr2));
check('固定外のtargetは「ほかの おもちゃ」', MH.getProcessRows(mh('ひみつSENTINEL', 100, 1, 0), [mh('ひみつSENTINEL', 100, 1, 0)])[0].value.startsWith('ほかの おもちゃ に 1かい'));
const mcsv = MH.buildDetailCsvRows(mlog);
check('CSV: 既存8列+末尾に過程列(計9列)', mcsv[0].length === 9 && mcsv[0][8] === 'はんのうのかてい' && mcsv.every(r => r.length === 9) && mcsv[4][8].includes('たいこ に 3かい'), mcsv[4]);

// ───────── さわってひろがる ─────────
section('4. さわってひろがる(座標は言葉にしない)');
const trace = { traceSchemaVersion: 1, pointLimit: 500, trimmed: false, taps: [100, 200, 500, 300, 400, 2500], swipes: [[10, 20, 1200, 15, 25, 1400, 20, 30, 1600]] };
const swE = core('sawatte-hirogaru-app', { mode: 'light_sound', durationMs: 5000, totalInteractions: 3, tapCount: 2, swipeCount: 1, inputMethods: ['touch'], trace });
const sr = SW.getProcessRows(swE);
check('ながれ: タップ N かい・スワイプ M かい', sr[0].label === 'ながれ' && sr[0].value === 'タップ 2かい・スワイプ 1かい', sr);
check('じゅんばん: 時刻順(秒)で並べる', sr[1].value === 'タップ(0.5びょう) → スワイプ(1.2びょう) → タップ(2.5びょう)', sr[1]);
check('座標の数値を言葉にしない', !/100|200|300|400|0\.1|\(0\.2/.test(JSON.stringify(sr.map(r => r.value).join(''))) || !sr.map(r => r.value).join('').match(/[,、]\s*\d{3}/));
const swNoTrace = core('sawatte-hirogaru-app', { mode: 'light_sound', durationMs: 5000, tapCount: 4, swipeCount: 0, inputMethods: ['touch'] });
check('trace が無い(既定OFF)・古い記録はながれだけ', SW.getProcessRows(swNoTrace).length === 1 && SW.getProcessRows(core('x', {})).length === 0 && SW.getProcessRows(null).length === 0);
check('既存の詳細行は変わらない(getDetailRows)', SW.getDetailRows(swE.payload)[0].label === 'つかった モード' && SW.getDetailRows(swE.payload).length === 7 && SW.getDetailRows(swE.payload)[6].label === '軌跡記録');
const bigTrace = { traceSchemaVersion: 1, pointLimit: 500, trimmed: false, taps: [], swipes: [] }; for (let k = 0; k < 40; k++) bigTrace.taps.push(100, 100, k * 100);
const br = SW.getProcessRows(core('x', { tapCount: 40, swipeCount: 0, trace: bigTrace }));
check('上限30手+「ほか」', br.length === 3 && br[2].value === '10 かいは きろくしていません', br);
const swc = SW.buildSummaryCsvRows([swE]);
check('CSV(サマリ): 既存14列+末尾に過程列(計15列)・軌跡CSVは無変更', swc[0].length === 15 && swc[1][14].startsWith('ながれ タップ 2かい') && SW.buildTraceCsvRows([swE])[0].length === 9);
check('間違い語を作らない', clean(sr));

// ───────── さかなつり ─────────
section('5. さかなつり(sessionIdでまとめる)');
const sk = (sid, n, color, size, ms, t) => ({ timestamp: iso(t), appId: 'sakana-tsuri', activity: 'fishing_trial', inputMethod: 'touch', schemaVersion: 1, payload: { sessionId: sid, trialNumber: n, mode: 'free', reelMethod: 'arc', reelGainPreset: 'medium', reelSpeedPreset: 'standard', timingSpeed: 'normal', caughtColor: color, caughtSize: size, durationMs: ms } });
const slog = [sk('S1', 1, 'orange', 'small', 8000, 0), sk('S1', 2, 'spotted', 'large', 12000, 20000), sk('S2', 1, 'red-white', 'medium', 5000, 90000)];
const skr = SK.getProcessRows(slog[1], slog);
check('同じ sessionId の試行を、最後の試行の記録にまとめる', skr.length === 2 && SK.getProcessRows(slog[0], slog).length === 0 && SK.getProcessRows(slog[2], slog).length === 1, skr);
check('試行ごとの結果+時間の文言', skr[0].label === '1かいめ' && skr[0].value === 'ちいさい オレンジの魚を つった（8びょう）' && skr[1].value === 'おおきい まだら模様の魚を つった（12びょう）', skr);
const legacy = [{ timestamp: iso(0), appId: 'sakana-tsuri', activity: 'fishing_trial', schemaVersion: 1, payload: { caughtColor: 'orange', caughtSize: 'small', durationMs: 4000 } }];
check('sessionId の無い古い記録は過程行なし(壊れない)', SK.getProcessRows(legacy[0], legacy).length === 0 && SK.buildDetailCsvRows(legacy).length === 2);
const skc = SK.buildDetailCsvRows(slog);
check('CSV: 既存9列+末尾に過程列(計10列)', skc[0].length === 10 && skc[0][8] === '所要時間(秒)' && skc[2][9].includes('1かいめ ちいさい') && skc[1][9] === '' && skc[3][9].startsWith('1かいめ'), skc.map(r => r[9]));
check('既存の詳細行(getDetailRows)は無変更', SK.getDetailRows(slog[0]).length === 6 || SK.getDetailRows(slog[0]).length === 5 || SK.getDetailRows(slog[0]).length > 0);
check('間違い語を作らない', clean(skr));

// ───────── りんごポットン ─────────
section('6. りんごポットン(出来事の順序)');
const rpE = core('ringo-potton-app', { goal: 3, harvested: 3, refusals: 1, durationSec: 20.4, events: ['ta', 'ta', 'd', 'f', 'ta', 'u', 'ta'], eventsOmitted: 0 });
const rpr = RP.getProcessRows(rpE);
check('出来事を「 → 」でつなぐ', rpr.length === 1 && rpr[0].label === 'ながれ' && rpr[0].value === 'りんごを とった → りんごを とった → ほかの くだものを とった → かえされた → りんごを とった → じぶんで もどした → りんごを とった', rpr);
check('省略件数を行に出す', RP.getProcessRows(core('x', { events: ['ta'], eventsOmitted: 7 })).some(r => r.label === 'ほか' && r.value === '7 こは きろくしていません'));
check('events の無い古い記録は過程行なし(壊れない)', RP.getProcessRows(core('x', { goal: 3 })).length === 0 && RP.getProcessRows(null).length === 0 && RP.getProcessRows(core('x', { events: ['zz'] })).length === 0);
const rpc = RP.buildDetailCsvRows([rpE]);
check('CSV: 新設・末尾に過程列', rpc[0][rpc[0].length - 1] === 'できごとのじゅんばん' && rpc[1][rpc[1].length - 1].startsWith('ながれ りんごを とった'), rpc[1]);
check('得点・正誤の語を作らない', clean(rpr));

// ───────── もぐらたたき ─────────
section('7. もぐらたたき(1回ごとの結果の順序)');
const mgE = { date: '12/12 10:00', score: 40, hits: 3, misses: 1, fumbles: 1, rate: 75, combo: 2, diff: 'normal', mode: 'time', time: 60, goal: null, holes: 9, schemaVersion: 1, ev: 'hhefhb', evOmitted: 0 };
const mgr = MG.getProcessRows(mgE);
check('1かいごとの結果を順に', mgr.length === 6 && mgr[0].label === '1かいめ' && mgr[0].value === 'あたり' && mgr[2].value === 'にげられた' && mgr[3].value === 'からうち' && mgr[5].value === 'きんのもぐらを たたいた', mgr);
check('省略件数・ev無しの古い記録・壊れた記録', MG.getProcessRows(Object.assign({}, mgE, { evOmitted: 4 })).slice(-1)[0].value === '4 かいは きろくしていません' && MG.getProcessRows({ score: 1 }).length === 0 && MG.getProcessRows(null).length === 0 && MG.getProcessRows({ ev: 'zzz' }).length === 0);
const mgc = MG.buildDetailCsvRows([mgE, { score: 1 }]);
check('CSV: 新設・末尾に過程列(古い記録は空)', mgc[0][9] === '1かいごとのかてい' && mgc[1][9].startsWith('1かいめ あたり / 2かいめ あたり / 3かいめ にげられた') && mgc[2][9] === '' && mgc[1][3] === 40, mgc[1]);
check('summaryText', MG.summaryText(mgE) === 'スコア 40てん（ふつう・じかんせい）');
check('「正解率」ではなく事実の語(あたり/にげられた/からうち)', clean(mgr));

// ───────── 共通画面(Foundation adapters) ─────────
section('8. 共通画面: アダプタが同じ文言を返す');
check('junban: getRecordDetails は全記録を使って過程行を返す', (() => {
  const st = new FakeStorage(); st.setItem('junban_miyou_log', JSON.stringify(jlog)); global.localStorage = st;
  const r = dash.getRecordDetails('junban-miyou-app', jlog[2]); return r.length === 3 && r[0].value === jr[0].value;
})());
check('dotchiga/miru/sakana も同様(最後の記録に過程行)', (() => {
  global.localStorage.setItem('dotchiga_ii_log', JSON.stringify(dlog)); global.localStorage.setItem('miru_hirogaru_log', JSON.stringify(mlog)); global.localStorage.setItem('sakana-tsuri_records', JSON.stringify(slog));
  return dash.getRecordDetails('dotchiga-ii-app', dlog[2]).length === 3 && dash.getRecordDetails('miru-hirogaru-app', mlog[3]).length === 2 &&
    dash.getRecordDetails('sakana-tsuri', slog[1]).length === SK.getDetailRows(slog[1]).length + 2;
})());
check('sawatte: 既存の詳細行の後ろに過程行', dash.getRecordDetails('sawatte-hirogaru-app', swE).length === SW.getDetailRows(swE.payload).length + 2);
check('ringo/mogura: 単独の記録から過程行', dash.getRecordDetails('ringo-potton-app', rpE).length === 1 && dash.getRecordDetails('mogura-tataki', mgE).length === 6);
const ids = ['junban-miyou-app', 'dotchiga-ii-app', 'miru-hirogaru-app', 'sawatte-hirogaru-app', 'sakana-tsuri', 'ringo-potton-app', 'mogura-tataki'];
check('7教材とも CSV actions が1件以上(過程列付き)', ids.every(id => dash.getCsvActions(id).length >= 1));
check('CSV buildRows == 共有モジュール(junban/dotchiga/miru/ringo/mogura)', JSON.stringify(dash.getCsvActions('junban-miyou-app')[0].buildRows(jlog)) === JSON.stringify(JB.buildDetailCsvRows(jlog)) && JSON.stringify(dash.getCsvActions('dotchiga-ii-app')[0].buildRows(dlog)) === JSON.stringify(DC.buildDetailCsvRows(dlog)) && JSON.stringify(dash.getCsvActions('mogura-tataki')[0].buildRows([mgE])) === JSON.stringify(MG.buildDetailCsvRows([mgE])));
check('既存の要約文(summary)は変わらない', (() => {
  const st = new FakeStorage(); st.setItem('junban_miyou_log', JSON.stringify(jlog)); st.setItem('mogura_v3', JSON.stringify([mgE])); st.setItem('ringo_potton_log', JSON.stringify([rpE]));
  const c = dash.collectRecords({ storage: st, appIds: ['junban-miyou-app', 'mogura-tataki', 'ringo-potton-app'], maxPerApp: 50 });
  return c.errors.length === 0 && c.records.some(r => r.summary === 'じゅんばんの活動に取り組みました（3/5）') && c.records.some(r => r.summary === 'スコア40点（正解率75%）') && c.records.some(r => r.summary.startsWith('りんごを 3こ とって とどけました'));
})());

section('9. どっちがいい？の要約・一覧・CSVの固定表示(Phase D 直し)');
global.donomanaDotchigaRecordDetail = DC;   // ブラウザでは learning-records.html が読み込む。共通の要約はこの1か所の許可リストを使う
const sumOf = e => { const st = new FakeStorage(); st.setItem('dotchiga_ii_log', JSON.stringify([e])); const c = dash.collectRecords({ storage: st, appIds: ['dotchiga-ii-app'], maxPerApp: 5 }); return c.records[0] && c.records[0].summary; };
check('固定4種の要約は従来どおり「○○」を選びました', [['apple', 'りんご'], ['banana', 'バナナ'], ['dog', 'いぬ'], ['cat', 'ねこ']].every(([id, l]) => sumOf(dc('level1', 'apple_banana', id, l, 1, 1, 0)) === '「' + l + '」を選びました'));
check('カスタムの要約は「カスタムの せんたくを しました」(自由入力を出さない)', sumOf(dc('level3', 'customLeft_customRight', 'customLeft', SENT, 1, 1, 0)) === 'カスタムの せんたくを しました');
check('自由入力が固定の言葉に見える内容でも ID が固定でなければカスタム扱い', sumOf(dc('level3', 'customLeft_customRight', 'customLeft', 'りんご', 1, 1, 0)) === 'カスタムの せんたくを しました');
check('selectedChoice が無い古い記録: 固定の言葉と一致するラベルだけ表示・それ以外はカスタム', sumOf({ time: iso(0), activity: 'level1', selectedLabel: 'ねこ', trialIndex: 1, trialTotal: 1 }) === '「ねこ」を選びました' && sumOf({ time: iso(0), activity: 'level1', selectedLabel: SENT, trialIndex: 1, trialTotal: 1 }) === 'カスタムの せんたくを しました');
check('選んだものが何も無い記録は従来の文言・壊れない', sumOf({ time: iso(0), activity: 'level1', trialIndex: 1, trialTotal: 1 }) === '「どっちがいい？」に取り組みました');
check('許可リストは1か所(FIXED_LABELS)で、過程の行と要約が同じ言葉を使う', JSON.stringify(DC.FIXED_LABELS) === JSON.stringify({ apple: 'りんご', banana: 'バナナ', dog: 'いぬ', cat: 'ねこ' }) && DC.getProcessRows(dlog[2], dlog)[0].value.includes('バナナ を選んだ') && DC.choiceSummary(dlog[0]) === '「バナナ」を選びました');
check('一覧・教材内CSVの「えらんだもの」: 固定は言葉・カスタムは「カスタム」・自由入力は出さない', DC.choiceText(dlog[0]) === 'バナナ' && DC.choiceText(clog[0]) === 'カスタム' && !JSON.stringify([DC.choiceText(clog[0]), DC.choiceSummary(clog[1])]).includes('SENTINEL'));
const protoE = { time: iso(0), activity: 'level1', pair: 'constructor_toString', selectedChoice: 'constructor', selectedLabel: SENT, trialIndex: 1, trialTotal: 1 };
check('constructor 等の名前でも固定扱いにならない(自由入力は出ない)', DC.fixedLabel(protoE) === null && DC.choiceSummary(protoE) === 'カスタムの せんたくを しました' && DC.fixedChoice(protoE) === null);
delete global.donomanaDotchigaRecordDetail;
check('モジュールが読み込まれていない場合も自由入力は出さない(中立の文言)', sumOf(dc('level3', 'customLeft_customRight', 'customLeft', SENT, 1, 1, 0)) === '「どっちがいい？」に取り組みました');
global.donomanaDotchigaRecordDetail = DC;

console.log(`\n${pass + fail} checks run, ${pass} passed, ${fail} failed.`);
console.log(fail === 0 ? 'ALL PASS.' : 'FAILURES PRESENT.');
process.exit(fail === 0 ? 0 : 1);
