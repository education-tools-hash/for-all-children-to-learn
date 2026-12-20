// bosai-app.html Phase B-1 自動テスト（Node + Playwright / Chromium、file:// で読み込む）
// 実行: node tools/bosai-poc/bosai-b1-tests.js
// 変更前(main)との比較をするときは BOSAI_BASE_FILE に変更前の bosai-app.html の絶対パスを渡す。
// 件数・期待値は画面のデータ（simData / SCENE_PLACE / quizData）から導く。実機確認の代わりにはならない。
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const FILE = process.env.BOSAI_FILE || path.resolve(__dirname, '../../bosai-app.html');
const BASE = process.env.BOSAI_BASE_FILE || '';
const DETAIL = path.resolve(__dirname, '../../app-details/bosai-app-detail.html');
let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); }
}
const PCT = /[%％]/;

async function sceneModel(page) {
  return page.evaluate(() => {
    const all = Object.assign({}, simData, simDataExtra);
    const scenes = [];
    Object.keys(all).forEach(type => all[type].scenes.forEach((s, i) => scenes.push({
      type, i, sit: s.situation,
      flags: s.choices.map(c => c.correct ? 1 : 0),
      choices: s.choices.map(c => JSON.stringify([c.text, !!c.correct, c.feedback || null, c.reason || null, c.consequence || null, c.howTo || null])),
      trivia: s.trivia || null, myAction: s.myAction || null,
      place: (SCENE_PLACE[type] || [])[i],
    })));
    const quiz = quizData.map(q => ({ q: q.q, exp: q.exp, correctText: q.choices[q.ans], texts: q.choices.slice(), ans: q.ans }));
    return { scenes, quiz, perDisaster: Object.keys(all).map(t => [t, all[t].scenes.length]), places: Object.keys(PLACE_META) };
  });
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', d => d.accept());
  await page.goto('file://' + FILE);
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload();

  const M = await sceneModel(page);

  // ---- 1. 正解位置の分散 ----
  const n = M.scenes.length;
  ok(n === 26, '場面は26', String(n));
  const primary = [0, 0, 0, 0], allPos = [0, 0, 0, 0];
  M.scenes.forEach(s => { primary[s.flags.indexOf(1)]++; s.flags.forEach((f, i) => { if (f) allPos[i]++; }); });
  ok(primary.every(c => c >= 5 && c <= 8), '場面: 先頭の正解が各位置に5〜8場面(均等に近い)', JSON.stringify(primary));
  const totalCorrect = allPos.reduce((a, b) => a + b, 0);
  ok(allPos.every(c => c / totalCorrect >= 0.15 && c / totalCorrect <= 0.32), '場面: 正解すべての位置が偏らない(各15〜32%)', JSON.stringify(allPos));
  const qpos = [0, 0, 0];
  M.quiz.forEach(q => qpos[q.ans]++);
  ok(M.quiz.length === 16, 'クイズは16問');
  ok(Math.max(...qpos) - Math.min(...qpos) <= 1, 'クイズ: 正解の位置が均等(差1以内)', JSON.stringify(qpos));
  ok(M.scenes.every(s => s.flags.length === 4 && s.flags.some(f => f)), '場面: 4択で正解が1つ以上');

  // ---- 2. 並べ替えだけで、中身は変わっていない（変更前との照合）----
  if (BASE) {
    const p2 = await ctx.newPage();
    await p2.goto('file://' + BASE);
    const B = await p2.evaluate(() => {
      const all = Object.assign({}, simData, simDataExtra);
      const scenes = [];
      Object.keys(all).forEach(type => all[type].scenes.forEach((s, i) => scenes.push({
        type, i, sit: s.situation,
        choices: s.choices.map(c => JSON.stringify([c.text, !!c.correct, c.feedback || null, c.reason || null, c.consequence || null, c.howTo || null])),
        trivia: s.trivia || null, myAction: s.myAction || null })));
      const quiz = quizData.map(q => ({ q: q.q, exp: q.exp, correctText: q.choices[q.ans], texts: q.choices.slice() }));
      return { scenes, quiz };
    });
    await p2.close();
    let sceneSame = B.scenes.length === M.scenes.length;
    B.scenes.forEach((b, k) => {
      const m = M.scenes[k];
      const same = m && b.type === m.type && b.i === m.i && b.sit === m.sit && b.trivia === m.trivia && b.myAction === m.myAction &&
        JSON.stringify(b.choices.slice().sort()) === JSON.stringify(m.choices.slice().sort());
      if (!same) sceneSame = false;
    });
    ok(sceneSame, '場面26: 状況・選択肢・理由・解説の中身は変更前と同じ（並びだけ違う）');
    let quizSame = B.quiz.length === M.quiz.length;
    B.quiz.forEach((b, k) => {
      const m = M.quiz[k];
      if (!(m && b.q === m.q && b.exp === m.exp && b.correctText === m.correctText &&
        JSON.stringify(b.texts.slice().sort()) === JSON.stringify(m.texts.slice().sort()))) quizSame = false;
    });
    ok(quizSame, 'クイズ16: 問い・選択肢・解説・正解の文は変更前と同じ（並びだけ違う）');
    let moved = 0;
    B.scenes.forEach((b, k) => { if (JSON.stringify(b.choices) !== JSON.stringify(M.scenes[k].choices)) moved++; });
    ok(moved > 0, '並びは実際に変わっている', String(moved));
  }

  // ---- 3. 理由文などが選択肢の位置に依存していない ----
  // 「上の階」「以上の水」のような普通の言い方は対象外。選択肢の並びをさす言い方だけを探す
  const posWords = /((上|下|うえ|した)の(選択肢|せんたくし|ボタン|こたえ|答え|えらび)|ひだりの|みぎの|左の|右の|[1-4１-４]つめ|[1-4１-４]番目|[①②③④]の(こたえ|答え|選択肢))/;
  const texts = await page.evaluate(() => {
    const all = Object.assign({}, simData, simDataExtra); const out = [];
    Object.keys(all).forEach(t => all[t].scenes.forEach(s => { out.push(s.trivia || '', s.myAction || ''); s.choices.forEach(c => out.push(c.feedback || '', c.reason || '', c.consequence || '', c.howTo || '')); }));
    quizData.forEach(q => out.push(q.exp));
    return out;
  });
  ok(!texts.some(t => posWords.test(t)), '解説・理由に位置をさす言い方がない');

  // ---- 4. 場所の分類と絞り込み ----
  const expectCount = {};
  M.scenes.forEach(s => { expectCount[s.place] = (expectCount[s.place] || 0) + 1; });
  ok(M.scenes.every(s => M.places.includes(s.place)), '全場面に場所(がっこう/いえ/そと)がある');
  ok(M.perDisaster.every(([t, c]) => c === M.scenes.filter(s => s.type === t).length), '場所の表は災害ごとの場面数と一致');
  ok(Object.values(expectCount).reduce((a, b) => a + b, 0) === n, '場所の分布の合計は場面数');
  console.log('INFO 場所の分布 ' + JSON.stringify(expectCount));

  const placeLabel = { school: 'がっこう', home: 'いえ', out: 'そと' };
  for (const place of Object.keys(placeLabel)) {
    await page.evaluate(() => switchTab('learn'));
    await page.click('.place-btn:has-text("' + placeLabel[place] + '")');
    const st = await page.evaluate(() => ({
      tab: document.querySelector('.tab-btn.active').id,
      cards: document.querySelectorAll('#scene-card-grid > [role="button"]').length,
      bar: getComputedStyle(document.getElementById('place-filter-bar')).display,
      barText: document.getElementById('place-filter-text').textContent,
      menu: document.getElementById('sim-menu').style.display,
    }));
    ok(st.tab === 'tab-simulate', placeLabel[place] + ': たいけんタブへ移る');
    ok(st.cards === expectCount[place], placeLabel[place] + ': 場面数がタグの分布と一致', st.cards + ' vs ' + expectCount[place]);
    ok(st.bar !== 'none' && st.barText.includes(placeLabel[place]), placeLabel[place] + ': 絞り込み中と分かる表示', st.barText);
    ok(st.menu === 'none', placeLabel[place] + ': 災害メニューは隠れている');
  }
  // 解除
  await page.click('.filter-clear-btn');
  const all1 = await page.evaluate(() => ({ cards: document.querySelectorAll('#scene-card-grid > [role="button"]').length, bar: getComputedStyle(document.getElementById('place-filter-bar')).display }));
  ok(all1.cards === n && all1.bar === 'none', '「ぜんぶ みる」で全場面に戻る・絞り込み表示が消える', JSON.stringify(all1));

  // 場所の場面から実際に始められ、終わったあと一覧は同じ絞り込みに戻る
  await page.evaluate(() => switchTab('learn'));
  await page.click('.place-btn:has-text("がっこう")');
  await page.click('#scene-card-grid > [role="button"]');
  const choiceCount = await page.evaluate(() => document.querySelectorAll('#choice-btns .choice-btn').length);
  ok(choiceCount === 4, '場所の場面から選択肢4つの画面へ進める');
  const hud0 = await page.evaluate(() => document.getElementById('hud-text').textContent);
  ok(hud0 === '1こ中 0こ', '進み(できた ばめん)は数で出る', hud0);
  const correctIdx = await page.evaluate(() => { const s = (getSimData(currentSim).scenes)[currentSceneIdx]; return s.choices.findIndex(c => c.correct); });
  await page.click('#choice-btns .choice-btn >> nth=' + correctIdx);
  await page.waitForSelector('#sim-result.show');
  const hud1 = await page.evaluate(() => document.getElementById('hud-text').textContent);
  ok(hud1 === '1こ中 1こ', '正解すると「1こ中 1こ」', hud1);
  const rec = await page.evaluate(() => JSON.parse(localStorage.getItem('bosai_log')));
  ok(rec.length === 1 && Object.keys(rec[0]).sort().join() === ['correct', 'dateStr', 'id', 'kind', 'log', 'name', 'score', 'simType', 'timestamp', 'total'].sort().join(), '学習記録の保存形式は変わらない(キー)', Object.keys(rec[0]).join());
  ok(rec[0].score === 100 && rec[0].kind === 'taiken', '保存する値(score)は従来どおり0-100の数', String(rec[0].score));
  // 結果カードに％が無い
  const resultText = await page.evaluate(() => document.getElementById('sim-result').innerText);
  ok(!PCT.test(resultText), '結果カードに％が無い');
  ok(/つぎは クイズ/.test(resultText), '結果に「つぎは クイズ」がある');
  // もういちど → 同じ絞り込みの一覧に戻る
  await page.click('#sim-result button:has-text("といえらび")');
  const back = await page.evaluate(() => ({ cards: document.querySelectorAll('#scene-card-grid > [role="button"]').length, bar: getComputedStyle(document.getElementById('place-filter-bar')).display }));
  ok(back.cards === expectCount.school && back.bar !== 'none', '「といえらび」で、同じ場所の一覧に戻る', JSON.stringify(back));
  // つぎは クイズ（絞り込みは残る）
  await page.click('#scene-card-grid > [role="button"]');
  await page.evaluate(() => { const s = getSimData(currentSim).scenes[currentSceneIdx]; document.querySelectorAll('#choice-btns .choice-btn')[s.choices.findIndex(c => c.correct)].click(); });
  await page.waitForSelector('#sim-result.show');
  await page.click('#sim-result .next-guide-btn');
  const q1 = await page.evaluate(() => ({ tab: document.querySelector('.tab-btn.active').id, vp: document.getElementById('sim-viewport').classList.contains('active') }));
  ok(q1.tab === 'tab-quiz' && !q1.vp, '「つぎは クイズ」でクイズタブへ移る');
  await page.click('#tab-simulate');
  const q2 = await page.evaluate(() => ({ cards: document.querySelectorAll('#scene-card-grid > [role="button"]').length, bar: getComputedStyle(document.getElementById('place-filter-bar')).display }));
  ok(q2.cards === expectCount.school && q2.bar !== 'none', 'クイズから戻っても場所の絞り込みが残る', JSON.stringify(q2));
  // 押さなければその場に留まれる（強制しない）
  await page.evaluate(() => switchTab('learn'));
  await page.evaluate(() => selectDisaster('quake'));
  const stay = await page.evaluate(() => document.querySelector('.tab-btn.active').id);
  ok(stay === 'tab-learn', 'まなぶを読み終えても自動では移らない');
  // つぎは たいけん
  await page.click('#mechanism-box .next-guide-btn');
  const nx = await page.evaluate(() => ({ tab: document.querySelector('.tab-btn.active').id, title: document.getElementById('scene-select-title').textContent, cards: document.querySelectorAll('#scene-card-grid > [role="button"]').length, bar: getComputedStyle(document.getElementById('place-filter-bar')).display }));
  const quakeN = M.perDisaster.find(x => x[0] === 'quake')[1];
  ok(nx.tab === 'tab-simulate' && nx.cards === quakeN && nx.bar === 'none' && /じしん/.test(nx.title), '「つぎは たいけん」で、その災害の場面一覧へ', JSON.stringify(nx));

  // ---- 5. ％表示が残っていない ----
  const tabs = ['learn', 'simulate', 'quiz', 'checklist', 'bag']; // 束4b: 先生用タブは廃止。記録の画面の％チェックは下の「きろくの画面に％が無い」で行う;
  for (const t of tabs) {
    await page.evaluate(x => switchTab(x), t);
    if (t === 'simulate') await page.evaluate(() => { backToMenu(); renderBadgeGrid(); });
    const txt = await page.evaluate(() => document.querySelector('.panel.active').innerText);
    ok(!PCT.test(txt), t + 'タブの画面に％が無い');
  }
  const hudShown = await page.evaluate(() => { document.getElementById('sim-viewport').classList.add('active'); return document.querySelector('.sim-hud').innerText; });
  ok(!PCT.test(hudShown), 'たいけん中の表示に％が無い', hudShown);
  await page.evaluate(() => document.getElementById('sim-viewport').classList.remove('active'));
  const badge = await page.evaluate(() => document.getElementById('master-pct-label').textContent);
  const nb = await page.evaluate(() => BADGES.length);
  ok(new RegExp('^バッジ：' + nb + 'こ中 \\d+こ$').test(badge), 'バッジは「バッジ：○こ中 ○こ」', badge);
  ok(/バッジは、たいけんやクイズ、チェックを すすめると もらえるよ/.test(await page.evaluate(() => document.getElementById('panel-simulate').innerText)), 'バッジの定義の一文がある(たいけん・クイズ・チェック)');
  // 記録の表示(きろく・印刷)にも％が無い。古い形の記録も読める
  await page.evaluate(() => {
    const old = [{ id: 1, kind: 'taiken', name: 'テスト', simType: 'quake', correct: 3, total: 5, score: 60, dateStr: '2026/01/01 10:00', timestamp: '2026-01-01T01:00:00.000Z',
      log: [1,2,3,4,5].map(i => ({ situation: 'Q' + i, chosen: 'x', correct: i <= 3, correctAnswers: ['y'] })) },
      { id: 2, kind: 'quiz', name: 'テスト', simType: 'quiz', correct: 2, total: 4, score: 50, dateStr: '2026/01/02 10:00', timestamp: '2026-01-02T01:00:00.000Z',
      log: [1,2,3,4].map(i => ({ situation: 'q' + i, chosen: 'x', correct: i <= 2, correctAnswers: ['y'] })) }];
    localStorage.setItem('bosai_log', JSON.stringify(old));
  });
  await page.reload();
  // 束4b: 記録の入口は設定の中(openSettings → openRecords)。PINの画面を経て開く
  await page.evaluate(() => { openSettings(); openRecords(); donomanaRecordLock.close(); /* 記録の鍵(RECORD-LOCK-1): 鍵なしの端末は直接開く。初回の案内だけ閉じる */ });
  const recText = await page.evaluate(() => document.getElementById('records-modal').innerText);
  ok(/5こ中 3こ/.test(recText) && /4こ中 2こ/.test(recText), '古い形の記録を読めて、数(○こ中 ○こ)で表示される');
  ok(!PCT.test(recText), 'きろくの画面に％が無い');
  await page.evaluate(() => printReport());
  const printTxt = await page.evaluate(() => { const el = document.getElementById('print-overlay'); const t = el ? el.innerText : ''; if (el) el.remove(); return t; });
  ok(printTxt.length > 0 && !PCT.test(printTxt), '印刷用の表に％が無い', printTxt.length ? '' : '(overlay not found)');
  await page.evaluate(() => closeSettings()); // 束4b: 記録の画面は設定の中から開くので、次の手順の前に閉じる(先生用タブでは、タブの切り替えで離れていた)
  // 詳細ページ
  const detail = fs.readFileSync(DETAIL, 'utf8').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');
  ok(!PCT.test(detail), '詳細ページ(生成物)に％が無い');
  ok(/全26場面/.test(detail) && /16問/.test(detail) && /16項目/.test(detail), '詳細ページの件数は実数と一致(26場面・16問・16項目)');
  ok(/バッジは、たいけんやクイズ、チェックを すすめると もらえる/.test(detail), '詳細ページのバッジの説明は画面の定義文と同じ');
  const clItems = await page.evaluate(() => clData.reduce((s, c) => s + c.items.length, 0));
  ok(clItems === 16, 'チェック項目の実数は16', String(clItems));
  ok(new RegExp('がっこう' + expectCount.school + '・いえ' + expectCount.home + '・そと' + expectCount.out).test(detail), '詳細ページの場所別の件数は分布と一致');

  // ---- 6. 相手の分離 ----
  await page.evaluate(() => switchTab('learn'));
  const sep = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('.tab-nav [role=tab]')].map(b => b.id);
    const adult = document.querySelector('#panel-learn .adult-box');
    return { ids, adultText: adult ? adult.innerText : '', hazardInAdult: !!(adult && adult.querySelector('a[href*="disaportal"]')),
      checklistBand: !!document.querySelector('#panel-checklist .adult-band'), teacherBand: !!document.querySelector('#records-modal .adult-band') };
  });
  ok(sep.ids.join() === 'tab-learn,tab-simulate,tab-quiz,tab-bag,tab-checklist', 'タブのid・子ども用タブの順番は同じ(まなぶ→たいけん→クイズ→にもつ)', sep.ids.join());
  ok(/おうちのひと・せんせいへ/.test(sep.adultText) && sep.hazardInAdult, 'ハザードマップの案内は「おうちのひと・せんせいへ」のまとまりにある');
  ok(sep.checklistBand && sep.teacherBand, 'チェック・きろくに「おうちのひと・せんせいへ」の表示がある');
  const learnFirst = await page.evaluate(() => { const k = document.querySelector('#panel-learn').children; return [k[0].className, k[1].className]; });
  ok(/place-intro/.test(learnFirst[0]), '入口ブロックは災害カードより前(まなぶタブの先頭)', learnFirst.join());

  // ---- 7. スイッチスキャン ----
  await page.evaluate(() => switchTab('learn'));
  const scanLearn = await page.evaluate(() => scan.buildScanItems().filter(e => e.classList.contains('place-btn')).length);
  ok(scanLearn === 3, 'スキャン対象に入口の3ボタンがある', String(scanLearn));
  await page.click('.place-btn:has-text("そと")');
  const scanSim = await page.evaluate(() => { const it = scan.buildScanItems(); return { clear: it.some(e => e.classList.contains('filter-clear-btn')), cards: it.filter(e => e.getAttribute('role') === 'button').length }; });
  ok(scanSim.clear && scanSim.cards === expectCount.out, 'スキャン対象に「ぜんぶ みる」と場面カードがある', JSON.stringify(scanSim));
  await page.evaluate(() => switchTab('learn'));
  await page.evaluate(() => selectDisaster('flood'));
  const scanNext = await page.evaluate(() => scan.buildScanItems().some(e => e.classList.contains('next-guide-btn')));
  ok(scanNext, 'スキャン対象に「つぎは たいけん」がある');
  // 読み上げ（対象になること。実際の声は実機）
  const names = await page.evaluate(() => [...document.querySelectorAll('.place-btn, .next-guide-btn, .filter-clear-btn')].map(b => (b.getAttribute('aria-label') || b.textContent).trim()));
  ok(names.every(x => x.length > 0), '新しいボタンは読み上げ用の名前を持つ', names.join(' / '));

  // ---- 8. ページエラー ----
  ok(errors.length === 0, 'ページエラーなし', errors.join('|'));

  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
