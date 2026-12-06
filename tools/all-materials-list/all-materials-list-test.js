// 「すべての教材」一覧(index.html)の静的テスト。期待値は apps-data.json から導出する。
// 使い方: node tools/all-materials-list/all-materials-list-test.js   (失敗があれば exit 1)
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const apps = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps-data.json'), 'utf-8'));
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf-8');

let pass = 0, fail = 0;
function check(label, ok, detail) {
  if (ok) { pass++; } else { fail++; console.log('  [FAIL] ' + label + (detail ? ' — ' + detail : '')); }
}

const S = '<!-- all-materials-list: 自動挿入 (generate.js) -->', E = '<!-- /all-materials-list -->';
check('マーカーが1組だけある', html.split(S).length === 2 && html.split(E).length === 2);
const block = html.slice(html.indexOf(S), html.indexOf(E));

// 見出しごとのグループを取り出す
const groups = [...block.matchAll(/<h3 class="all-materials-heading">(.*?)<span class="all-materials-count">(\d+)本<\/span><\/h3>\s*<ul class="all-materials-list">([\s\S]*?)<\/ul>/g)]
  .map(m => ({ label: m[1], count: +m[2], links: [...m[3].matchAll(/href="([^"]+)"/g)].map(x => x[1]), body: m[3] }));

const EXPECT = [
  ['ことば・読み書き（国語）', ['literacy']],
  ['かず・かたち（算数）', ['numbers']],
  ['つくる・表現する（図工・音楽）', ['create']],
  ['見る・気づく（環境の把握）', ['notice']],
  ['気持ちを伝える・えらぶ（コミュニケーション）', ['communicate', 'choose']],
  ['友達との関わり（人間関係の形成）', ['social']],
  ['生活', ['life']],
  ['時間', ['time']],
];
check('見出しは8つ', groups.length === 8, 'actual=' + groups.length);
EXPECT.forEach(([label, needs], i) => {
  const g = groups[i] || {};
  const want = apps.filter(a => needs.includes(a.need[0]));
  check(`見出し${i + 1}のラベル「${label}」`, g.label === label, 'actual=' + g.label);
  check(`見出し${i + 1}の件数表示がデータの主なねらい別件数(${want.length})と一致`, g.count === want.length, 'actual=' + g.count);
  check(`見出し${i + 1}の項目数が件数表示と一致`, g.links && g.links.length === g.count);
  const wantLinks = new Set(want.map(a => `app-details/${a.filename}-detail.html`));
  check(`見出し${i + 1}の項目がデータの主なねらいと一致`, g.links && g.links.length === wantLinks.size && g.links.every(l => wantLinks.has(l)));
});

const all = groups.flatMap(g => g.links);
check(`項目の総数が教材の総数(${apps.length})と一致`, all.length === apps.length, 'actual=' + all.length);
check('各教材がちょうど1回だけ出る', apps.every(a => all.filter(l => l === `app-details/${a.filename}-detail.html`).length === 1));
check('リンク先の詳細ページが実在する', all.every(l => fs.existsSync(path.join(ROOT, l))), all.filter(l => !fs.existsSync(path.join(ROOT, l))).join(','));
check('アイコンは装飾(alt="")で、alt付きのimgがない', !/<img[^>]*alt="[^"]+"/.test(block) && !/<img(?![^>]*alt="")/.test(block));
check('導入文の件数が教材の総数と一致', block.includes(`全${apps.length}本の教材を、ねらいごとに並べています。教科や自立活動の区分の言葉もあわせて書いています。`));

// 飛ばすリンク
const skip = block.match(/<a class="all-materials-skip" href="#([^"]+)">教材の一覧を飛ばす<\/a>/);
check('「教材の一覧を飛ばす」リンクがある', !!skip);
check('飛び先が実在し「入力方法から探す」セクションである', !!skip && new RegExp(`<section[^>]*id="${skip[1]}"[^>]*aria-labelledby="heading-input-method"`).test(html));
check('飛び先idがページ内で一意', !!skip && html.split(`id="${skip[1]}"`).length === 2);

// 構造
check('セクション(ランドマーク)＋h2「すべての教材」', /<section class="all-materials" id="allMaterials" aria-labelledby="heading-all-materials">\s*<h2 class="section-label" id="heading-all-materials">すべての教材<\/h2>/.test(html));
const sectionHtml = html.slice(html.indexOf('id="allMaterials"'), html.indexOf(E));
const usedClasses = [...sectionHtml.matchAll(/class="([^"]*)"/g)].flatMap(m => m[1].split(/\s+/));
check('絞り込み対象のクラス(.section/.app-card)を使っていない', !usedClasses.includes('section') && !usedClasses.includes('app-card'));
check('一覧が resultsSection の後、入力方法から探す の前にある', html.indexOf('id="resultsSection"') < html.indexOf('id="allMaterials"') && html.indexOf('id="allMaterials"') < html.indexOf('id="inputMethodSection"'));

console.log(`all-materials-list static: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
