// Real-browser (Playwright / Chromium) regression test for katachi-awase-app.html「かたちでつくろう」の
// ドラッグ判定(重ね判定 + 下絵と同じ大きさ + 吸い付き表示)。
//
// 実行(リポジトリのルートから。package.json は無い。Node 20 とグローバルの playwright が前提):
//   node tools/katachi-puzzle-drag-poc/katachi-puzzle-drag-test.js
// file:// で開く。失敗が1つでもあれば 1 で終了する。件数は実行結果の最後に出す(固定値はどこにも書かない)。
//
// 範囲と正直な但し書き: Linux の Chromium + マウスイベントで確かめるもの。iPad Safari・実際の指・VoiceOver・
// Blue2・Tobii などの実機の結果ではない。
//
// 使う座標の約束: 「図形」= ドラッグ中の図形(指の位置を中心にした、下絵の shape-visual と同じ大きさの矩形)。
// 同じ大きさの下絵から横に d(図形の幅に対する割合)ずれて置くと、重なりの割合は 1 - d になる
// (d=0.6 → 40% 重なる / d=0.7 → 30% / d=0.85 → 15%)。
const path = require('path');
const { chromium } = require('playwright');

const APP = 'file://' + path.resolve(__dirname, '..', '..', 'katachi-awase-app.html');
let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('PASS - ' + name); }
  else { fail++; console.log('FAIL - ' + name + (detail !== undefined ? ' :: ' + detail : '')); }
}
const near = (a, b, tol) => Math.abs(a - b) <= (tol === undefined ? 0.6 : tol);

async function openPuzzle(browser, patternId, viewport) {
  const ctx = await browser.newContext({ viewport: viewport || { width: 800, height: 1500 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(APP);
  await page.click('.concept-btn[data-concept="puzzle"]');
  await page.evaluate((id) => choosePuzzlePattern(id), patternId);
  page.__errors = errors;
  page.__ctx = ctx;
  return page;
}
// 下絵の shape-visual の外接矩形(画面座標)
const targetRect = (page, id) => page.evaluate((id) => {
  const r = document.querySelector('.target-btn[data-target-id="' + id + '"] .shape-visual').getBoundingClientRect();
  return { l: r.left, t: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
}, id);
const trayCenter = (page, id) => page.evaluate((id) => {
  const r = document.querySelector('.shape-btn[data-shape-id="' + id + '"]').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
}, id);
const boardRect = (page) => page.evaluate(() => {
  const r = document.getElementById('targetsTray').getBoundingClientRect();
  return { l: r.left, t: r.top, w: r.width, h: r.height };
});
const snapshot = (page) => page.evaluate(() => ({
  placed: task.placedShapeIds.slice(),
  filled: task.targets.filter((t) => t.filled).map((t) => t.id),
  mistakes: task.mistakes.map((m) => ({ shapeId: m.shapeId, type: m.selectedTargetType })),
  attempts: JSON.parse(JSON.stringify(task.attemptsByShape)),
  phase, selected: task.selectedShapeId
}));
// つかんで、しきい値を超えるまで少し動かす(proxy ができる)
async function pick(page, id) {
  const c = await trayCenter(page, id);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + 14, c.y + 14, { steps: 2 });
  return c;
}
const moveTo = (page, x, y) => page.mouse.move(x, y, { steps: 4 });
const proxyInfo = (page) => page.evaluate(() => {
  const p = document.querySelector('.drag-proxy');
  if (!p) return null;
  const v = p.querySelector('.shape-visual').getBoundingClientRect();
  const b = p.getBoundingClientRect();
  return { vw: v.width, vh: v.height, vcx: v.left + v.width / 2, vcy: v.top + v.height / 2, bw: b.width, bh: b.height,
           hidden: p.getAttribute('aria-hidden'), cls: p.className, transform: p.querySelector('.shape-visual').style.transform };
});
const snapIds = (page) => page.evaluate(() => Array.from(document.querySelectorAll('.target-snap')).map((e) => e.dataset.targetId));
const hoverCount = (page) => page.evaluate(() => document.querySelectorAll('.target-btn.drag-hover').length);
async function dropAt(page, x, y) { await moveTo(page, x, y); await page.mouse.up(); }

(async () => {
  const browser = await chromium.launch();

  // ===== 1. ひこうきの胴体 p1 を「右の縁合わせ」(指が盤面の約 52.6%, 50%)で落とすと p6 ではなく p1 にはまる =====
  for (const vp of [{ width: 800, height: 1500 }, { width: 390, height: 1500 }]) {
    const tag = ' [' + vp.width + 'px]';
    const page = await openPuzzle(browser, 'airplane', vp);
    const board = await boardRect(page);
    const fx = board.l + board.w * 0.526, fy = board.t + board.h * 0.5;
    // 前提の確認: 従来の指の位置の判定(elementFromPoint)では、この点は p6 の箱に入る
    const legacy = await page.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); const b = el && el.closest('.target-btn'); return b && b.dataset.targetId; }, [fx, fy]);
    ok('1. 前提: 従来の指位置判定ではこの点は p6 になる' + tag, legacy === 'p6', String(legacy));
    await pick(page, 'p1');
    await dropAt(page, fx, fy);
    const s = await snapshot(page);
    ok('1. 胴体 p1 を右の縁合わせの位置で落とすと p1 にはまる(間違いなし)' + tag,
      s.placed.join() === 'p1' && s.filled.join() === 'p1' && s.mistakes.length === 0, JSON.stringify(s));
    ok('1. ページエラーなし' + tag, page.__errors.length === 0, page.__errors.join('|'));
    await page.__ctx.close();
  }

  // ===== 2. 重なりが最大の下絵が選ばれる / 同じ matchKey の部品は互換(ちょうちょの左右の羽) =====
  {
    const page = await openPuzzle(browser, 'butterfly');
    await pick(page, 'p2'); // 左の羽。自分の下絵は p2、右の羽 p3 と同じ形・色・大きさ
    const t2 = await targetRect(page, 'p2'), t3 = await targetRect(page, 'p3');
    // 図形を右の羽 p3 に 70% 重ね、左の羽 p2 には中心も入らない位置にする(重なりの大きい右が選ばれる)
    await dropAt(page, t3.cx - t3.w * 0.2, t3.cy);
    const s = await snapshot(page);
    ok('2. 重なりが大きい方(右の羽 p3)が選ばれ、同じ matchKey なので左の羽の部品でも正解になる',
      s.placed.join() === 'p2' && s.filled.join() === 'p3' && s.mistakes.length === 0, JSON.stringify(s));
    ok('2. 左右の羽の matchKey は同じ(互換のまま)', await page.evaluate(() => {
      const a = task.targets.find((t) => t.id === 'p2').matchKey, b = task.targets.find((t) => t.id === 'p3').matchKey; return a === b; }));
    await page.__ctx.close();
  }
  {
    // 重なる2つの下絵のうち大きい方: ひこうきの翼 p3 の図形を、胴体 p1 側に寄せると p1(違う図形)が選ばれる
    const page = await openPuzzle(browser, 'airplane');
    await pick(page, 'p3');
    const t3 = await targetRect(page, 'p3');
    await dropAt(page, t3.cx, t3.cy + t3.h * 0.65); // 翼の下絵と 35% 前後、胴体 p1 とは大きく重なる位置
    const s = await snapshot(page);
    ok('2. 重なりが最大の下絵が選ばれる: 翼 p3 を胴体 p1 に大きく重ねると p1 が選ばれ「もういちど」(翼の下絵ではない)',
      s.placed.length === 0 && s.mistakes.length === 1 && s.mistakes[0].type === 'circle', JSON.stringify(s));
    await page.__ctx.close();
  }

  // ===== 3. どの下絵とも 35% 未満・中心も入らない → キャンセル(間違いにしない) =====
  {
    const page = await openPuzzle(browser, 'airplane');
    await pick(page, 'p5'); // 尾翼(左端)
    const t5 = await targetRect(page, 'p5');
    await dropAt(page, t5.cx - t5.w * 0.7, t5.cy); // 自分の下絵と 30% の重なり、ほかとは 35% 未満、中心はどこにも入らない
    let s = await snapshot(page);
    ok('3. 重なり 30% では落としてもキャンセル(はまらない・間違いにも記録しない)',
      s.placed.length === 0 && s.mistakes.length === 0 && Object.keys(s.attempts).length === 0, JSON.stringify(s));
    ok('3. キャンセル後、ドラッグ表示と吸い付きが残っていない',
      (await proxyInfo(page)) === null && (await snapIds(page)).length === 0 && (await page.evaluate(() => dragState)) === null);
    await pick(page, 'p5');
    const b = await boardRect(page);
    await dropAt(page, b.l + 3, b.t + b.h - 3); // 盤面の外れ(従来どおりのキャンセル)
    s = await snapshot(page);
    ok('3. 盤面の隅(どれとも重ならない)で落としてもキャンセル', s.placed.length === 0 && s.mistakes.length === 0, JSON.stringify(s));
    await page.__ctx.close();
  }

  // ===== 4. 違う図形の場所に 35% 以上重ねて落とす → 「もういちど」(間違いとして記録) =====
  {
    const page = await openPuzzle(browser, 'airplane');
    await pick(page, 'p7'); // 機首の四角
    const t2 = await targetRect(page, 'p2'); // 機首の丸(違う形)
    await dropAt(page, t2.cx, t2.cy);
    const s = await snapshot(page);
    ok('4. 違う図形(p2)に重ねて落とすと「もういちど」: 間違いが1件記録され、はまらない',
      s.placed.length === 0 && s.mistakes.length === 1 && s.mistakes[0].shapeId === 'p7' && s.phase === 'feedback', JSON.stringify(s));
    ok('4. attemptsByShape に記録される(形式は従来どおり {shapeType,size})', await page.evaluate(() => {
      const a = task.attemptsByShape['p7']; return a && a.length === 1 && a[0].shapeType === 'circle' && a[0].size === null; }));
    // feedback 中は新しいドラッグを始められない(既存のガード)
    const c = await trayCenter(page, 'p5');
    await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x + 20, c.y + 20, { steps: 2 });
    ok('4. feedback 中のドラッグ開始は従来どおり無視される', (await page.evaluate(() => dragState)) === null && (await proxyInfo(page)) === null);
    await page.mouse.up();
    await page.__ctx.close();
  }

  // ===== 5. ドラッグ表示の図形の大きさ = 下絵の shape-visual の実寸(大きな部品 / 44px 最小サイズの部品 / 回転あり) =====
  for (const vp of [{ width: 800, height: 1500 }, { width: 390, height: 1500 }]) {
    const tag = ' [' + vp.width + 'px]';
    const page = await openPuzzle(browser, 'airplane', vp);
    const cases = [['p1', '大きな部品(トレイでは 132px で頭打ち)'], ['p6', '44px 最小サイズの部品(黒い丸)'], ['p7', '44px 最小サイズの部品(細い四角)']];
    for (const [id, label] of cases) {
      const before = await trayCenter(page, id);
      await pick(page, id);
      const pr = await proxyInfo(page);
      const tr = await targetRect(page, id);
      ok('5. ' + label + ': ドラッグ表示の図形の幅・高さが下絵と一致する' + tag, pr && near(pr.vw, tr.w) && near(pr.vh, tr.h), JSON.stringify({ pr, tr }));
      ok('5. ' + label + ': ドラッグ表示は aria-hidden' + tag, pr && pr.hidden === 'true');
      // ドラッグ中は大きさを変えない
      await moveTo(page, tr.cx + 40, tr.cy + 60);
      const pr2 = await proxyInfo(page);
      ok('5. ' + label + ': ドラッグ中に大きさが変わらない' + tag, near(pr2.vw, pr.vw, 0.01) && near(pr2.vh, pr.vh, 0.01), JSON.stringify([pr, pr2]));
      await moveTo(page, 3, 3); // 盤面の外(左上の隅)で離す = キャンセル。トレイ側の図形の大きさを確認
      await page.mouse.up();
      const after = await trayCenter(page, id);
      ok('5. ' + label + ': トレイの図形の大きさは変わらない' + tag, near(after.w, before.w, 0.01) && near(after.h, before.h, 0.01));
    }
    ok('5. ページエラーなし' + tag, page.__errors.length === 0, page.__errors.join('|'));
    await page.__ctx.close();
  }
  {
    // 回転のある部品(ことり p3: rotate 90)。大きさ=下絵の layout の大きさ、向きも同じ、外接矩形の中心も一致する
    const page = await openPuzzle(browser, 'bird');
    await pick(page, 'p3');
    const pr = await proxyInfo(page);
    const tr = await targetRect(page, 'p3');
    ok('5. 回転のある部品: ドラッグ表示の図形の外接矩形が下絵と一致する(向きも同じ)',
      pr && near(pr.vw, tr.w) && near(pr.vh, tr.h) && /rotate\(90deg\)/.test(pr.transform), JSON.stringify({ pr, tr }));
    await page.mouse.up(); await page.evaluate(() => cancelActiveDrag());
    await page.__ctx.close();
  }

  // ===== 6. 吸い付き: 候補条件で吸い付き / 20% 未満で外れる / 境界付近でちらつかない =====
  {
    const page = await openPuzzle(browser, 'airplane');
    await pick(page, 'p5');
    const t5 = await targetRect(page, 'p5');
    const at = async (d) => { await moveTo(page, t5.cx - t5.w * d, t5.cy); return { snap: await snapIds(page), pr: await proxyInfo(page) }; };
    let r = await at(1.5);
    ok('6. 離れている間は吸い付かない(図形は指に追従)', r.snap.length === 0 && near(r.pr.vcx, t5.cx - t5.w * 1.5, 1));
    r = await at(0.7); // 30% 重なり: まだ候補ではない
    ok('6. 重なり 30% では(はじめは)吸い付かない', r.snap.length === 0);
    r = await at(0.6); // 40%
    ok('6. 重なり 40% で吸い付く: 下絵に太い輪郭の印が付き、図形は下絵の中心にぴったり重なる',
      r.snap.join() === 'p5' && near(r.pr.vcx, t5.cx, 0.6) && near(r.pr.vcy, t5.cy, 0.6), JSON.stringify(r));
    ok('6. 吸い付きの合図は緑の破線(drag-hover)ではない', (await hoverCount(page)) === 0);
    ok('6. 吸い付きの輪郭は太く・色が変わる(フィルタの影と枠線色)', await page.evaluate(() => {
      const b = document.querySelector('.target-btn.target-snap');
      const f = getComputedStyle(b).filter, bg = getComputedStyle(b.querySelector('.shape-visual')).backgroundColor;
      return /drop-shadow/.test(f) && bg !== getComputedStyle(document.querySelector('.target-btn:not(.target-snap) .shape-visual')).backgroundColor; }));
    ok('6. 吸い付き中もスイッチスキャン/視線の候補(target-btn)の数は変わらない', await page.evaluate(() =>
      document.querySelectorAll('#targetsTray .target-btn:not(.target-filled)').length === task.targets.length && !document.querySelector('#targetsTray .drag-proxy')));
    // 吸い付き中: 指が下絵から外れ気味(重なり 30%)でも保持(ちらつかない)
    r = await at(0.7);
    ok('6. 吸い付き中は重なりが 30% に減っても保持される(境界でちらつかない)', r.snap.join() === 'p5' && near(r.pr.vcx, t5.cx, 0.6), JSON.stringify(r));
    r = await at(0.78);
    ok('6. 重なり 22% でもまだ保持される(20% 未満までは外れない)', r.snap.join() === 'p5');
    r = await at(0.85); // 15%
    ok('6. 重なり 15%(20% 未満)で外れ、図形は指の追従表示に戻る', r.snap.length === 0 && near(r.pr.vcx, t5.cx - t5.w * 0.85, 1), JSON.stringify(r));
    r = await at(0.7); // 外れた後は 35% 未満では再び吸い付かない
    ok('6. いったん外れた後は、30% では再び吸い付かない(35% で入り直す)', r.snap.length === 0);
    r = await at(0.6);
    ok('6. 40% でまた吸い付く', r.snap.join() === 'p5');
    await page.mouse.up(); // 吸い付いたまま離す = 見えていた状態のとおりはまる
    const s = await snapshot(page);
    ok('6. 吸い付いた状態で離すと、見えていた下絵(p5)にはまる', s.placed.join() === 'p5' && s.mistakes.length === 0 && (await snapIds(page)).length === 0, JSON.stringify(s));
    ok('6. はまった後、ドラッグ表示は消える', (await proxyInfo(page)) === null);
    await page.__ctx.close();
  }
  {
    // 吸い付き先の切り替え: 重なり最大の下絵が変わると、表示を新しい下絵へ移す(ちょうちょの左右の羽の間)
    const page = await openPuzzle(browser, 'butterfly');
    await pick(page, 'p2');
    const t2 = await targetRect(page, 'p2'), t3 = await targetRect(page, 'p3');
    await moveTo(page, t2.cx, t2.cy);
    let sn = await snapIds(page);
    ok('6. 切り替え: 左の羽の上では左の下絵に吸い付く', sn.join() === 'p2');
    await moveTo(page, t3.cx, t3.cy);
    sn = await snapIds(page);
    const pr = await proxyInfo(page);
    ok('6. 切り替え: 右の羽の上へ動かすと吸い付き先が右の下絵へ移り、表示も移る',
      sn.join() === 'p3' && near(pr.vcx, t3.cx, 0.6) && near(pr.vcy, t3.cy, 0.6), JSON.stringify({ sn, pr }));
    await page.mouse.up(); await page.evaluate(() => cancelActiveDrag());
    await page.__ctx.close();
  }

  // ===== 7. 重なり合う下絵が多い絵で、正しい位置に置けば正しくはまる(誤判定が増えない) =====
  for (const pid of ['airplane', 'castle', 'owl', 'cat', 'dog', 'robot']) {
    const page = await openPuzzle(browser, pid);
    const ids = await page.evaluate(() => task.targets.map((t) => t.id));
    let allOk = true, detail = '';
    for (const id of ids) {
      const tr = await targetRect(page, id);
      await pick(page, id);
      // 下絵の中心から、図形の大きさの 10% ずらした位置(実際の指の誤差)で落とす
      await dropAt(page, tr.cx + tr.w * 0.1, tr.cy + tr.h * 0.05);
      const s = await snapshot(page);
      const filledNow = s.filled.length;
      if (s.mistakes.length !== 0 || !s.placed.includes(id)) { allOk = false; detail += ' ' + id + JSON.stringify(s); }
      // 同じ matchKey の別の下絵に入ることはあり得る。置いた数が増えたかで見る
      if (filledNow !== s.placed.length) { allOk = false; detail += ' count-mismatch'; }
      // フィードバックの待ちを即時に解いて次へ(アプリの持つタイマーを待つ代わりに状態を進める)
      await page.waitForFunction(() => phase === 'waitingShape' || phase === 'puzzleComplete' || phase === 'complete' || !document.querySelector('.shape-btn:not(.shape-placed)'), null, { timeout: 5000 }).catch(() => {});
      if (!(await page.evaluate(() => !!document.querySelector('.shape-btn:not(.shape-placed)')))) break;
    }
    ok('7. ' + pid + ': 全部品を下絵の中心付近(10% ずれ)に落とすと、すべて間違いなくはまる', allOk, detail);
    await page.__ctx.close();
  }

  // ===== 8. 「かたち」の判定と表示は従来どおり(指の位置で決まり、緑の破線が出る) =====
  {
    const page = await browser.newPage({ viewport: { width: 800, height: 1500 } });
    const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(APP);
    const sid = await page.evaluate(() => task.shapes[0].id);
    const tray = await trayCenter(page, sid);
    const tg = await page.evaluate(() => { const r = document.querySelector('.target-btn').getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; });
    await page.mouse.move(tray.x, tray.y); await page.mouse.down();
    await page.mouse.move(tray.x + 14, tray.y + 14, { steps: 2 });
    const pr = await page.evaluate(() => { const p = document.querySelector('.drag-proxy'); const b = p.getBoundingClientRect(); return { w: p.offsetWidth, h: p.offsetHeight, cls: p.className }; });
    ok('8. かたち: ドラッグ表示の大きさ・クラスは従来どおり(トレイの図形と同じ箱、puzzle なし)',
      pr.w === Math.round(tray.w) && pr.h === Math.round(tray.h) && pr.cls === 'shape-btn drag-proxy', JSON.stringify([pr, tray]));
    // 図形が下絵に大きく重なっていても、指が下絵の外なら hover しない(指の位置で決まる)
    await moveTo(page, tg.l - 6, tg.cy);
    ok('8. かたち: 指が下絵の外なら緑の破線は出ない(重なっていても)', (await hoverCount(page)) === 0);
    await moveTo(page, tg.cx, tg.cy);
    ok('8. かたち: 指が下絵の上なら緑の破線(drag-hover)が出る', (await hoverCount(page)) === 1);
    ok('8. かたち: 吸い付き(target-snap)は使わない', (await snapIds(page)).length === 0);
    await page.mouse.up();
    const s = await page.evaluate(() => ({ placed: task.placedShapeIds.length, mistakes: task.mistakes.length }));
    ok('8. かたち: 指が下絵の上で離すと従来どおりはまる', s.placed === 1 && s.mistakes === 0, JSON.stringify(s));
    // 指が外 = キャンセル
    await page.evaluate(() => { startProblem(); });
    const sid2 = await page.evaluate(() => task.shapes[0].id);
    const tray2 = await trayCenter(page, sid2);
    await page.mouse.move(tray2.x, tray2.y); await page.mouse.down();
    const tg2 = await page.evaluate(() => { const r = document.querySelector('.target-btn').getBoundingClientRect(); return { l: r.left, cy: r.top + r.height / 2 }; });
    await page.mouse.move(tray2.x + 14, tray2.y + 14, { steps: 2 });
    await dropAt(page, tg2.l - 6, tg2.cy);
    const s2 = await page.evaluate(() => ({ placed: task.placedShapeIds.length, mistakes: task.mistakes.length }));
    ok('8. かたち: 指が下絵の外で離すとキャンセル(間違いにしない)', s2.placed === 0 && s2.mistakes === 0, JSON.stringify(s2));
    ok('8. ページエラーなし', errors.length === 0, errors.join('|'));
    await page.close();
  }
  {
    // おおきさ: 同じく従来どおり(指の位置・緑の破線)
    const page = await browser.newPage({ viewport: { width: 800, height: 1500 } });
    await page.goto(APP);
    await page.click('.concept-btn[data-concept="size"]');
    const sid = await page.evaluate(() => task.shapes[0].id);
    const tray = await trayCenter(page, sid);
    await page.mouse.move(tray.x, tray.y); await page.mouse.down();
    await page.mouse.move(tray.x + 14, tray.y + 14, { steps: 2 });
    const cx = await page.evaluate(() => { const r = document.querySelector('.target-btn').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await moveTo(page, cx[0], cx[1]);
    ok('8. おおきさ: 指が下絵の上なら緑の破線が出る・吸い付きは使わない', (await hoverCount(page)) === 1 && (await snapIds(page)).length === 0);
    await page.mouse.up();
    await page.close();
  }

  await browser.close();
  console.log('\n結果: PASS ' + pass + ' / FAIL ' + fail + ' (合計 ' + (pass + fail) + ')');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
