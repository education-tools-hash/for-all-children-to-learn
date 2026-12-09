// DAQS Phase 1: daqs-summary.js のテスト。教材名は apps-data.json から導き、固定の教材名・件数を書かない。
// 実行: node tools/daqs/daqs-summary-test.js   (失敗があれば exit 1)
'use strict';
const fs = require('fs');
const path = require('path');
const { renderA11y, renderQuality, TEST_TO_APPS, GENERAL_LABELS } = require('./daqs-summary.js');

const ROOT = path.resolve(__dirname, '..', '..');
const apps = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps-data.json'), 'utf-8'));
const baseline = JSON.parse(fs.readFileSync(path.join(__dirname, 'baseline.json'), 'utf-8'));
let pass = 0, fail = 0;
function check(label, cond, detail) {
  if (cond) pass++; else { fail++; console.log(`  [FAIL] ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); }
}
const byFile = new Map(apps.map((a) => [a.filename, a]));
const pick = (pred) => apps.find(pred);
const a1 = pick((a) => !a.externalUrl && a.title !== a.filename);
const a2 = apps.filter((a) => !a.externalUrl && a !== a1)[0];
const ext = apps.find((a) => a.externalUrl);

// 1. 台帳の形: 全教材の一覧、tier の合計、台帳の既知
const tiers = baseline.tierCoverageAtBaseline;
const union = new Set([].concat(tiers.tier1, tiers.tier2, tiers.tier3));
const excluded = new Set((baseline.excludedFromTierCoverage || []).map((e) => e.app));
check('baseline: appsAtBaseline == apps-data.json の filename 全件', JSON.stringify(baseline.appsAtBaseline.slice().sort()) === JSON.stringify(apps.map((a) => a.filename).sort()));
check('baseline: tier の和集合 + 対象外 == apps-data.json 全件', apps.every((a) => union.has(a.filename) || excluded.has(a.filename)) && [...union].every((a) => byFile.has(a)));
check('baseline: 対象外は externalUrl の教材だけ', [...excluded].every((a) => byFile.get(a) && byFile.get(a).externalUrl));
check('baseline: tier 間で教材が重複しない', union.size === tiers.tier1.length + tiers.tier2.length + tiers.tier3.length);
for (const k of baseline.knownFindings) {
  check(`baseline: 既知「${k.id}」に理由・見直し時期・子どもの参加への影響がある`, !!(k.reason && k.reviewBy && k.childParticipationImpact && k.firstSeen && k.appTitle));
  check(`baseline: 既知「${k.id}」の教材名が apps-data.json の title と一致`, byFile.get(k.app) && byFile.get(k.app).title === k.appTitle);
}

// 2. quality-audit の対象ファイルは、すべて表示名を持つ(教材名 or 共通のラベル)
const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'quality-audit.yml'), 'utf-8');
const files = [...yml.matchAll(/"tools\/record-dashboard-poc\/([^"]+-golden-tests)\.js"/g)].map((m) => m[1]);
check('quality-audit.yml から対象ファイルを読めた', files.length > 0);
for (const f of files) check(`表示名がある: ${f}`, !!(TEST_TO_APPS[f] || GENERAL_LABELS[f]));
for (const [f, list] of Object.entries(TEST_TO_APPS)) for (const a of list) check(`${f} の教材 ${a} が apps-data.json にある`, byFile.has(a));

// 3. a11y の要約: 教材名で出る(ファイル名では出ない)、新規／既知／解消の3区分、件数は入力から導く
const report = {
  mode: 'standalone',
  classification: { hasError: false, hasNew: true, hasCoverageShrink: false, exitCode: 1 },
  scriptErrors: [],
  coverageDiff: { appsAdded: [], appsRemoved: [], tier1Removed: [], tier2Removed: [], tier3Removed: [], notCoveredByAnyTier: ext ? [ext.filename] : [] },
  currentCoverage: { tier1: [a1.filename], tier2: [a2.filename], tier3: [], notCoveredByAnyTier: ext ? [ext.filename] : [] },
  findings: {
    current: [],
    NEW: [{ id: `duplicate-id:${a1.filename}:x`, category: 'duplicate-id', app: a1.filename, detail: 'x', detectedBy: ['audit35-1'] }],
    KNOWN: [Object.assign({ unconfirmed: true }, baseline.knownFindings[0])],
    RESOLVED: [{ id: `main-missing:${a2.filename}`, category: 'main-missing', app: a2.filename, detail: null, detectedBy: ['main-heading-audit'] }],
  },
};
const md = renderA11y({ report, apps, baseline, mode: 'push' });
check('a11y: 新規 1 件', /新規: \*\*1\*\* 件/.test(md));
check('a11y: 既知 1 件', /既知（台帳に登録済み）: \*\*1\*\* 件/.test(md));
check('a11y: 解消 1 件', /解消（台帳から外せる）: \*\*1\*\* 件/.test(md));
check('a11y: 教材名(title)で出る', md.includes(`「${a1.title}」`) && md.includes(`「${a2.title}」`));
check('a11y: ファイル名のままの教材名が出ない', !md.includes(`「${a1.filename}」`) && !new RegExp(`「${a2.filename}」`).test(md));
check('a11y: 台帳の見直し時期と子どもの参加への影響が出る', md.includes(baseline.knownFindings[0].reviewBy) && md.includes('子どもの参加への影響'));
check('a11y: 元データの件数が出る', md.includes(`apps-data.json **${apps.length}** 件`));
check('a11y: モードが出る(push は警告のみ)', md.includes('警告のみ'));
check('a11y: 実機確認の代わりにならない旨', md.includes('実機確認の代わりにはなりません'));
const clean = renderA11y({ report: Object.assign({}, report, { classification: { hasError: false, hasNew: false, hasCoverageShrink: false, exitCode: 0 }, findings: { current: [], NEW: [], KNOWN: [], RESOLVED: [] } }), apps, baseline, mode: 'schedule' });
check('a11y: 新規なしの見出し', clean.includes('新規の指摘はありません') && clean.includes('対応は要りません'));
check('a11y: 結果が無いときは失敗を明示', renderA11y({ report: null, apps, baseline, mode: 'push' }).includes('検査を完了できませんでした'));

// 4. quality の要約
const q = renderQuality({ results: [{ file: 'tools/record-dashboard-poc/okane-common-detail-golden-tests.js', status: 'FAIL', checks: 3 }, { file: 'tools/record-dashboard-poc/golden-tests.js', status: 'PASS', checks: 7 }], apps, mode: 'schedule', globCount: 2, expectedCount: 2 });
const okane = byFile.get('okane-app');
check('quality: 失敗の教材名が出る', okane && q.includes(`「${okane.title}」`));
check('quality: チェックの合計は入力から導く(10)', q.includes('**10**'));
check('quality: 失敗 1 / 通過 1', q.includes('新規（失敗）: **1**') && q.includes('通過 1'));

console.log(`${pass}/${pass + fail} checks passed.`);
if (fail) { console.log('FAILED'); process.exit(1); }
console.log('ALL PASS.');
