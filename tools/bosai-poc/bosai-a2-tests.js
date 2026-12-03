// bosai-app.html Phase A-2 自動テスト（Node + Playwright / Chromium、file:// で読み込む）
// 実行: node tools/bosai-poc/bosai-a2-tests.js
// 件数・期待値は画面のデータ（quizData / BAG_ITEMS / simData）から導く。実機確認の代わりにはならない。
const path = require('path');
const { chromium } = require('playwright');

const URL = 'file://' + (process.env.BOSAI_FILE || path.resolve(__dirname, '../../bosai-app.html'));
let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); }
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(URL);
  await page.evaluate(() => { localStorage.removeItem('bosai_log'); });
  await page.reload();

  const quizLogCount = () => page.evaluate(() => {
    const raw = localStorage.getItem('bosai_log');
    return raw ? JSON.parse(raw).filter(r => r.kind === 'quiz').length : 0;
  });

  // ---- 1. クイズ記録は1回だけ ----
  const n = await page.evaluate(() => quizData.length);
  await page.evaluate(() => { switchTab('quiz'); });
  ok(await quizLogCount() === 0, 'クイズ: 開いただけでは記録されない');
  await page.evaluate(() => { quizData.forEach((q, i) => answerQuiz(i, q.ans)); });
  ok(await quizLogCount() === 1, 'クイズ: 全問回答で記録は1件 (' + n + '問)');
  await page.evaluate(() => { switchTab('quiz'); switchTab('quiz'); renderQuiz(); renderQuiz(); });
  ok(await quizLogCount() === 1, 'クイズ: タブ再表示・再描画しても1件のまま');
  await page.evaluate(() => { initQuiz(); quizData.forEach((q, i) => answerQuiz(i, q.ans)); });
  ok(await quizLogCount() === 2, 'クイズ: もういちど挑戦すると新しい1件だけ増える');

  // ---- 2. にもつゲームの容量内判定 ----
  const bag = await page.evaluate(() => ({
    essentials: BAG_ITEMS.filter(i => i.essential).map(i => i.id),
    optional: BAG_ITEMS.filter(i => !i.essential).map(i => i.id),
  }));
  ok(bag.essentials.includes('medicine'), 'にもつ: くすりが必須');
  for (const cap of [5, 4, 3]) {
    const ev = await page.evaluate(([ids, c]) => evaluateBag(ids, c), [bag.essentials.slice(0, cap), cap]);
    ok(ev.perfect && ev.score === ev.total && ev.total === Math.min(bag.essentials.length, cap),
       `にもつ 容量${cap}: 必須だけで満点`);
    ok(ev.missed.length === 0, `にもつ 容量${cap}: 満点のとき「いれるとよかったもの」は空`);
    ok(ev.overflow.length === bag.essentials.length - cap, `にもつ 容量${cap}: 入りきらない必須は別枠 (${ev.overflow.length}件)`);
    const evBad = await page.evaluate(([ids, c]) => evaluateBag(ids, c), [[...bag.essentials.slice(0, cap - 1), bag.optional[0]], cap]);
    ok(!evBad.perfect && evBad.missed.length > 0 && evBad.overflow.length === 0, `にもつ 容量${cap}: 必須を1つ外すと満点にならず不足が出る`);
  }
  // 画面の文言（容量5・必須だけ／1つ外した場合）
  await page.evaluate(() => { switchTab('bag'); setBagDiff(5); });
  await page.evaluate(ids => { ids.forEach(id => document.getElementById('bag-item-' + id).click()); checkBag(); }, bag.essentials.slice(0, 5));
  let txt = await page.evaluate(() => document.getElementById('bag-result-msg').textContent);
  ok(!txt.includes('いれるとよかったもの'), '画面: 満点では「いれるとよかったもの」が出ない');
  ok(txt.includes('はいりきらなかった'), '画面: 入りきらなかった必須は別の見出しで出る');
  await page.evaluate(() => resetBag());
  await page.evaluate(ids => { ids.forEach(id => document.getElementById('bag-item-' + id).click()); checkBag(); },
    [...bag.essentials.slice(0, 4), bag.optional[0]]);
  txt = await page.evaluate(() => document.getElementById('bag-result-msg').textContent);
  ok(txt.includes('いれるとよかったもの'), '画面: 必須を外したときは「いれるとよかったもの」が出る');

  // ---- 3. 差し替えた場面・Q5 の正解は1つ ----
  const ty = await page.evaluate(() => simData.typhoon.scenes.map(s => ({ sit: s.situation, c: s.choices.map(x => x.correct), t: s.choices.map(x => x.text) })));
  const sc = ty.find(s => s.sit.includes('まだ かぜは そんなに つよくない'));
  ok(!!sc, '台風#2: 差し替えた場面がある');
  ok(sc && sc.c.filter(Boolean).length === 1, '台風#2: 正解は1つだけ');
  ok(sc && sc.c[sc.t.findIndex(t => t.includes('たいふうの め'))] === false, '台風#2: 「目を待って避難」は不正解');
  ok(!ty.some(s => s.sit.includes('いえにひびがはいった')), '台風#2: 旧場面が残っていない');
  const q5 = await page.evaluate(() => quizData.find(q => q.q.includes('たいふうが ちかづいて')));
  ok(!!q5 && Number.isInteger(q5.ans) && q5.ans >= 0 && q5.ans < q5.choices.length, 'Q5: 正解の番号が選択肢の範囲内で1つ');
  ok(!!q5 && q5.choices.filter((c, i) => i === q5.ans).length === 1 && !q5.choices[q5.ans].includes('めが きたら'), 'Q5: 正解は「そとに でない」側');
  ok(!(await page.evaluate(() => quizData.some(q => q.q.includes('台風の時、外に出てはいけない')))), 'Q5: 旧問が残っていない');

  // ---- 4. 差し替え・削除した文が残っていない ----
  const html = await page.evaluate(() => document.documentElement.outerHTML);
  ok(!/[가-힯]/.test(html), 'ハングル文字が無い');
  ok(!html.includes('シーツを使って降りる'), '火災: シーツの文が無い');
  ok(!html.includes('すぐくるまでにげる') || html.includes("text: '🚗 すぐにくるまでにげる'"), '火山: 学ぶ側の「すぐくるまでにげる」が無い');
  ok(!html.includes('火山灰が積もると屋根が崩壊'), '火山: 未確認の屋根崩壊の文が無い');
  ok(!html.includes('ひざ以上の水は歩いて渡れない'), '洪水: 未確認のひざの文が無い');
  ok(html.includes('にげられない ときは、まどから こえを だして、たすけを まとう。'), '火災: 承認済み howTo がある');
  ok(errors.length === 0, 'ページエラーなし', errors.join(' | '));

  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
