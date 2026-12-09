// DAQS Phase 1: 1分で読める要約(Job Summary の先頭に出す)を作る。
//
// - 入力は、diff-check.js の --json-out の結果(a11y-audit)と、quality-audit の各テストの結果一覧(quality)。
// - 教材名は apps-data.json の title(画面で見る名前)から導く。ファイル名のまま出さない。
// - 件数は元データ(apps-data.json、baseline.json、実行結果)から数える。固定の数字は書かない。
// - 何も書き出さない(標準出力へ Markdown を出すだけ)。作業ツリーを汚さない。
//
// 使い方:
//   node tools/daqs/daqs-summary.js a11y    --report <daqs-report.json> --mode <push|schedule|workflow_dispatch>
//   node tools/daqs/daqs-summary.js quality --results <results.json>    --mode <...>
//   (どちらも --repo-root <dir> で apps-data.json / baseline.json の場所を変えられる)
'use strict';

const fs = require('fs');
const path = require('path');

// quality-audit の対象ファイル名(拡張子なし) -> 画面で見る名前を導く教材(apps-data.json の filename)。
// 教材に結び付かないものは GENERAL_LABELS に、ラベルを書く。どちらにも無いものは、ファイル名のまま出す。
const TEST_TO_APPS = {
  'directions-common-detail-golden-tests': ['directions-app'],
  'hiragana-katakana-common-detail-golden-tests': ['hiragana-learn', 'katakana-app'],
  'katachi-awase-common-detail-golden-tests': ['katachi-awase-app'],
  'kurabeyou-common-detail-golden-tests': ['kurabeyou-app'],
  'nazori-common-detail-golden-tests': ['nazori-app'],
  'okane-common-detail-golden-tests': ['okane-app'],
  'sakana-tsuri-common-detail-golden-tests': ['sakana-tsuri'],
  'sawatte-common-detail-golden-tests': ['sawatte-hirogaru-app'],
  'shiritori2-common-detail-golden-tests': ['shiritori2'],
  'sst-common-detail-golden-tests': ['sst-app'],
  'tokei-common-detail-golden-tests': ['tokei-app'],
};
const GENERAL_LABELS = {
  'golden-tests': '学習きろく(共通の土台)',
  'ui-golden-tests': '学習きろく(画面)',
  'backup-hardening-golden-tests': '学習きろく(バックアップ)',
};

const MODE_LABEL = {
  push: '警告のみ(push 起動。新規があっても失敗にしない)',
  schedule: '判定あり(定時実行。新規があれば失敗にする)',
  workflow_dispatch: '判定あり(手動実行。定時実行と同じ)',
};

function titleMap(apps) {
  const m = new Map();
  for (const a of apps) m.set(a.filename, a.title || a.filename);
  return m;
}
function nameOf(titles, filename) {
  return titles.has(filename) ? titles.get(filename) : filename;
}
function modeLabel(mode) {
  return MODE_LABEL[mode] || `${mode}(判定は定時実行と同じ)`;
}

// 識別子(例: duplicate-id:bosai-app:bag-max)を、画面で見る名前の短い文に直す。
const CATEGORY_LABEL = {
  'duplicate-id': 'id の重複',
  'main-missing': '<main> が無い',
  'h1-missing': 'h1 が無い',
  'h1-excess': 'h1 が複数',
  'switch-scan-leak': 'スイッチスキャンが背景へ漏れる可能性',
};
function describeFinding(titles, f) {
  const label = CATEGORY_LABEL[f.category] || f.category;
  const detail = f.detail !== null && f.detail !== undefined && f.detail !== '' ? `(${f.detail})` : '';
  return `「${nameOf(titles, f.app)}」${label}${detail}`;
}

// ---------------------------------------------------------------------------
// a11y-audit
// ---------------------------------------------------------------------------
function renderA11y({ report, apps, baseline, mode }) {
  const titles = titleMap(apps);
  const lines = [];
  lines.push('## 1分レポート — 静的アクセシビリティ監査（DAQS）');
  lines.push('');
  if (!report || report.fatal) {
    lines.push(`- ❌ **検査を完了できませんでした**${report && report.fatal ? `（${report.fatal.errorType}）` : '（結果ファイルがありません）'}`);
    lines.push('- 次の一手: 詳細（下）と Actions のログを確認し、検査の実行側の不具合かどうかを Jerry が切り分けます。');
    return lines.join('\n');
  }
  const f = report.findings || { NEW: [], KNOWN: [], RESOLVED: [], current: [] };
  const c = report.classification || {};
  const baselineById = new Map(((baseline && baseline.knownFindings) || []).map((k) => [k.id, k]));
  const errors = report.scriptErrors || [];

  let headline;
  if (c.hasError || errors.length) headline = '❌ **検査の実行にエラーがあります**';
  else if (f.NEW.length > 0) headline = `🆕 **新規の指摘が ${f.NEW.length} 件あります**`;
  else headline = '✅ **新規の指摘はありません**';
  lines.push(`${headline}　／　モード: ${modeLabel(mode)}`);
  lines.push('');
  lines.push(`- 🆕 新規: **${f.NEW.length}** 件`);
  for (const x of f.NEW) lines.push(`  - ${describeFinding(titles, x)}`);
  const confirmed = f.KNOWN.filter((x) => !x.unconfirmed);
  const unconfirmed = f.KNOWN.filter((x) => x.unconfirmed);
  lines.push(`- 📋 既知（台帳に登録済み）: **${f.KNOWN.length}** 件`);
  for (const x of f.KNOWN) {
    const b = baselineById.get(x.id) || x;
    const note = x.unconfirmed ? '（この検査では確かめられない項目。台帳のまま）' : '';
    lines.push(`  - ${describeFinding(titles, x)}${note}`);
    if (b.reviewBy) lines.push(`    - 見直し時期: ${b.reviewBy}`);
    if (b.childParticipationImpact) lines.push(`    - 子どもの参加への影響: ${b.childParticipationImpact}`);
  }
  lines.push(`- ✅ 解消（台帳から外せる）: **${f.RESOLVED.length}** 件`);
  for (const x of f.RESOLVED) lines.push(`  - ${describeFinding(titles, x)}`);

  // 対象の件数: 元データ / 導いた件数 / 実際の結果
  const cov = report.currentCoverage || {};
  const fromData = apps.length;
  const external = apps.filter((a) => a.externalUrl).length;
  const derived = fromData - external;
  const tierUnion = new Set([...(cov.tier1 || []), ...(cov.tier2 || []), ...(cov.tier3 || [])]);
  lines.push('');
  lines.push(`- 対象の教材: apps-data.json **${fromData}** 件 → 外部公開 ${external} 件を除いた **${derived}** 件が静的監査の対象（導いた件数）／ 実際に tier 監査が見た教材 **${tierUnion.size}** 件`);
  const notCovered = (cov.notCoveredByAnyTier || []).filter((a) => !apps.some((x) => x.filename === a && x.externalUrl));
  if (notCovered.length) lines.push(`  - ⚠️ tier 監査の対象外になっている教材: ${notCovered.map((a) => `「${nameOf(titles, a)}」`).join('、')}`);
  const diff = report.coverageDiff || {};
  const shrink = [].concat(diff.appsRemoved || [], diff.tier1Removed || [], diff.tier2Removed || [], diff.tier3Removed || []);
  if (shrink.length) lines.push(`  - ⚠️ 検査の対象が減っています: ${shrink.map((a) => `「${nameOf(titles, a)}」`).join('、')}`);
  const added = diff.appsAdded || [];
  if (added.length) lines.push(`  - ⚠️ 台帳より後に増えた教材: ${added.map((a) => `「${nameOf(titles, a)}」`).join('、')}`);

  lines.push('');
  let next;
  if (c.hasError || errors.length) next = '検査の実行側のエラーです。Jerry が詳細を見て、不具合かどうかを切り分けます。';
  else if (f.NEW.length > 0) next = '新規の指摘です。Jerry が、本当の指摘か誤検出かを仕分け、直しの指示書か台帳の候補にします。台帳に載せるかどうかは Nishio さんの判断です。';
  else if (f.RESOLVED.length > 0) next = '解消したものがあります。台帳から外してよいか、Jerry が確かめます。';
  else next = '対応は要りません。';
  lines.push(`**次の一手**: ${next}`);
  lines.push('');
  lines.push('> 自動検査の通過は、iPad Safari・VoiceOver・スイッチ・視線入力・ホーム画面アプリの実機確認の代わりにはなりません。');
  void confirmed; void unconfirmed;
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// quality-audit
// ---------------------------------------------------------------------------
// results: [{ file, status: 'PASS'|'FAIL'|'MISSING', checks: number|null }]
function renderQuality({ results, apps, mode, globCount, expectedCount }) {
  const titles = titleMap(apps);
  const lines = [];
  lines.push('## 1分レポート — 学習きろくの Golden Tests（DAQS）');
  lines.push('');
  const failed = results.filter((r) => r.status !== 'PASS');
  const sumChecks = results.reduce((s, r) => s + (typeof r.checks === 'number' ? r.checks : 0), 0);
  const headline = failed.length === 0 ? '✅ **失敗はありません**' : `🆕 **失敗が ${failed.length} ファイルあります**`;
  lines.push(`${headline}　／　モード: ${modeLabel(mode)}`);
  lines.push('');
  lines.push(`- 🆕 新規（失敗）: **${failed.length}** ファイル`);
  for (const r of failed) lines.push(`  - ${labelOfTest(titles, r.file)}（${r.status === 'MISSING' ? 'ファイルが見つかりません' : 'テストが失敗しました'}）`);
  lines.push('- 📋 既知（台帳に登録済み）: **0** 件（学習きろくの Golden Tests には、既知の失敗の台帳はありません）');
  lines.push('- ✅ 解消: **0** 件（前回との比較はしません）');
  lines.push('');
  lines.push(`- 実行したテストファイル: 期待の一覧 **${expectedCount}** ファイル ／ 実ファイル（\`*golden-tests.js\`）**${globCount}** ファイル ／ 実行結果 **${results.length}** ファイル（通過 ${results.length - failed.length}）`);
  lines.push(`- チェックの合計: **${sumChecks}**（各テストの自己報告値の合計）`);
  if (globCount !== expectedCount) lines.push('  - ⚠️ 実ファイルの数と期待の一覧が違います。新しいテストが一覧に入っていない可能性があります。');
  lines.push('');
  lines.push(`**次の一手**: ${failed.length ? '失敗です。Jerry が、直前の変更によるものか、環境の問題かを切り分けます。' : '対応は要りません。'}`);
  lines.push('');
  lines.push('> 自動検査の通過は、iPad Safari・VoiceOver・スイッチ・視線入力・ホーム画面アプリの実機確認の代わりにはなりません。');
  return lines.join('\n');
}
function labelOfTest(titles, file) {
  const stem = path.basename(file, '.js');
  if (TEST_TO_APPS[stem]) return TEST_TO_APPS[stem].map((a) => `「${nameOf(titles, a)}」`).join('・') + 'の学習きろく';
  if (GENERAL_LABELS[stem]) return GENERAL_LABELS[stem];
  return stem;
}

// ---------------------------------------------------------------------------
function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf-8'));
}
function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
function main() {
  const kind = process.argv[2];
  const root = arg('--repo-root') || path.resolve(__dirname, '..', '..');
  const mode = arg('--mode') || 'workflow_dispatch';
  const appsRaw = readJson(path.join(root, 'apps-data.json'));
  const apps = Array.isArray(appsRaw) ? appsRaw : appsRaw.apps;
  if (kind === 'a11y') {
    let report = null;
    try { report = readJson(arg('--report')); } catch (e) { report = null; }
    let baseline = null;
    try { baseline = readJson(path.join(root, 'tools', 'daqs', 'baseline.json')); } catch (e) { baseline = null; }
    console.log(renderA11y({ report, apps, baseline, mode }));
  } else if (kind === 'quality') {
    const data = readJson(arg('--results'));
    console.log(renderQuality({ results: data.results, apps, mode, globCount: data.globCount, expectedCount: data.expectedCount }));
  } else {
    console.error('usage: daqs-summary.js a11y|quality ...');
    process.exit(2);
  }
}

if (require.main === module) main();

module.exports = { renderA11y, renderQuality, describeFinding, labelOfTest, TEST_TO_APPS, GENERAL_LABELS };
