// Real-browser (Playwright / Chromium) regression test for katachi-awase-app.html「かたちでつくろう」の
// 1画面レイアウト(おてほん・下絵の盤面・ピース置き場をスクロールなしで見渡せる)。
//
// 実行(リポジトリのルートから。package.json は無い。Node 20 とグローバルの playwright が前提):
//   node tools/katachi-puzzle-layout-poc/katachi-puzzle-layout-test.js
// file:// で開く。失敗が1つでもあれば 1 で終了する。件数は実行結果の最後に出す(固定値はどこにも書かない)。
// 変更前との比較(スイッチスキャンの順序・「かたち」「おおきさ」のレイアウト・DOM の並び)は、
// 変更前の commit(BASE_SHA)を git show で取り出して比べる。git の履歴(全履歴でなくてよいが BASE_SHA を含むこと)が要る。
//
// 範囲と正直な但し書き: Linux の Chromium(日本語フォントの代替表示)の結果であり、iPad Safari・実際の指・
// VoiceOver・Blue2・Tobii の実機の結果ではない。スクロールなしで収まるかは、ブラウザのバー(アドレスバー等)が
// 引く高さを含まない「ウィンドウ全体の高さ」での判定。
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const APP = 'file://' + path.join(ROOT, 'katachi-awase-app.html');
const BASE_SHA = '2c52a5097f23445537410c885ef6ce521f764e36'; // このレイアウト変更の前(重ね判定修正の公開後の main)
const VIEWPORTS = [
  { name: 'iPhone 390x844', width: 390, height: 844, mustFit: false },
  { name: 'iPhone SE 375x667', width: 375, height: 667, mustFit: false },
  { name: 'iPad縦 820x1180', width: 820, height: 1180, mustFit: true },
  { name: 'iPad横 1180x820', width: 1180, height: 820, mustFit: true }
];
const BOARD_FLOOR = 300;

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('PASS - ' + name); }
  else { fail++; console.log('FAIL - ' + name + (detail !== undefined ? ' :: ' + detail : '')); }
}
function note(msg) { console.log('NOTE - ' + msg); }

let baseFile = null;
function baselineUrl() {
  if (baseFile) return baseFile;
  const html = execFileSync('git', ['show', BASE_SHA + ':katachi-awase-app.html'], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katachi-base-'));
  const f = path.join(dir, 'katachi-awase-app.html');
  fs.writeFileSync(f, html);
  baseFile = 'file://' + f;
  return baseFile;
}

async function open(browser, url, vp, concept, patternId, level) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  // ピースの並び・問題の出方は Math.random で決まるため、変更前と比べるテストでは同じ乱数列に固定する
  await ctx.addInitScript(() => { let a = 12345; Math.random = function() { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url);
  if (concept) await page.click('.concept-btn[data-concept="' + concept + '"]');
  if (level) await page.click('.level-btn[data-level="' + level + '"]');
  if (patternId) await page.evaluate((id) => choosePuzzlePattern(id), patternId);
  page.__errors = errors; page.__ctx = ctx;
  return page;
}

// 画面上の要素の寸法を一度に集める(ブラウザ内で実行)
function collect() {
  const R = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  const pieces = Array.from(document.querySelectorAll('#shapesTray .shape-btn')).map((e) => Object.assign({ id: e.dataset.shapeId }, R(e)));
  const targets = Array.from(document.querySelectorAll('#targetsTray .target-btn')).map((e) => Object.assign({ id: e.dataset.targetId }, R(e)));
  const q = (s) => document.querySelector(s);
  const fixedIds = ['donomanaRecordNavBtn', 'donomanaA11yBtn', 'donomanaHomeBtn', 'donomanaLockBtn', 'donomanaFsBtn', 'donomanaHelpBtn'];
  const fixed = fixedIds.map((id) => { const e = document.getElementById(id); return e && e.getClientRects().length ? Object.assign({ id }, R(e)) : null; }).filter(Boolean);
  const btns = ['#puzzleBackBtn', '.concept-btn', '.level-btn', '#settingsBtn'].map((s) => Array.from(document.querySelectorAll(s)).filter((e) => e.getClientRects().length).map((e) => Object.assign({ sel: s }, R(e)))).reduce((a, b) => a.concat(b), []);
  const sample = q('#puzzleSampleArea .pattern-card-preview');
  return {
    vw: innerWidth, vh: innerHeight, docH: document.documentElement.scrollHeight, docW: document.documentElement.scrollWidth,
    board: R(q('#targetsTray')), tray: R(q('#shapesTray')), sample: sample ? R(sample) : null, back: R(q('#puzzleBackBtn')),
    pieces, targets, fixed, btns, rowsOfPieces: new Set(pieces.map((p) => Math.round(p.t))).size,
    cls: q('#playArea').className
  };
}
const inView = (r, vw, vh) => r.l >= -0.5 && r.t >= -0.5 && r.r <= vw + 0.5 && r.b <= vh + 0.5;
const overlap = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
const patternIds = (page) => page.evaluate(() => PUZZLE_PATTERNS.map((p) => p.id));

(async () => {
  const browser = await chromium.launch();
  const probe = await open(browser, APP, VIEWPORTS[2], 'puzzle');
  const ids = await patternIds(probe);
  await probe.__ctx.close();
  note('パターン数(ソースから導出) = ' + ids.length);

  // ===== 1〜3. 4画面 × 全パターン: 収まり・44px・盤面300px以上 =====
  for (const vp of VIEWPORTS) {
    const page = await open(browser, APP, vp, 'puzzle');
    const notFit = [];
    let minBoard = Infinity, minPiece = Infinity, minTarget = Infinity, minBtn = Infinity, maxRows = 0, hOverflow = 0;
    const fixedHit = [], sampleSizes = new Set(), floorBreak = [], rowBreak = [];
    for (const id of ids) {
      await page.evaluate((id) => choosePuzzlePattern(id), id);
      const d = await page.evaluate(collect);
      const all = [d.board, d.sample, d.back].filter(Boolean).concat(d.pieces);
      const fits = all.every((r) => inView(r, d.vw, d.vh)) && d.docH <= d.vh + 1;
      minBoard = Math.min(minBoard, d.board.w);
      d.pieces.forEach((p) => { minPiece = Math.min(minPiece, p.w, p.h); });
      d.targets.forEach((t) => { minTarget = Math.min(minTarget, t.w, t.h); });
      d.btns.forEach((b) => { minBtn = Math.min(minBtn, b.h); });
      maxRows = Math.max(maxRows, d.rowsOfPieces);
      if (d.rowsOfPieces > 2) rowBreak.push(id + '=' + d.rowsOfPieces + '段');
      if (d.sample) sampleSizes.add(Math.round(d.sample.w));
      if (d.docW > d.vw + 1) hOverflow++;
      if (d.board.w < BOARD_FLOOR - 0.5) floorBreak.push(id + ':' + Math.round(d.board.w));
      if (!fits) notFit.push(id + '(+' + Math.round(Math.max(0, d.docH - d.vh, ...d.pieces.map((p) => p.b - d.vh))) + 'px)');
      // 固定ボタン(ホーム・鍵・全画面・ヘルプ・学習のきろく・設定)と、スクロールなしで見えるピースの重なり
      if (fits) {
        d.pieces.forEach((p) => d.fixed.forEach((f) => { if (overlap(p, f)) fixedHit.push(id + ':' + p.id + '×' + f.id); }));
        d.targets.forEach((p) => d.fixed.forEach((f) => { if (overlap(p, f)) fixedHit.push(id + ':' + p.id + '×' + f.id); }));
      }
    }
    const tag = ' [' + vp.name + ']';
    ok('1. ピース・下絵・ボタンの押せる大きさがすべて44px以上' + tag, minPiece >= 43.5 && minTarget >= 43.5 && minBtn >= 43.5,
      'piece ' + minPiece + ' target ' + minTarget + ' btn ' + minBtn);
    ok('2. 盤面が' + BOARD_FLOOR + 'px以上(全パターン)' + tag, floorBreak.length === 0, floorBreak.join(','));
    ok('3. ピース置き場は最大2段(全パターン)' + tag, rowBreak.length === 0, rowBreak.join(','));
    ok('4. 横にはみ出さない(横スクロールなし)' + tag, hOverflow === 0, String(hOverflow));
    const expectSample = vp.width <= 480 ? 128 : (vp.width >= 1024 ? 176 : 160);
    ok('5. おてほんの大きさの段階は従来どおり(' + expectSample + 'px)' + tag, sampleSizes.size === 1 && sampleSizes.has(expectSample), Array.from(sampleSizes).join(','));
    if (vp.mustFit) {
      ok('6. おてほん・盤面・全ピースがスクロールなしで表示域内に収まる(全パターン)' + tag, notFit.length === 0, notFit.join(','));
      ok('7. 固定ボタンと盤面・ピースが重ならない(全パターン)' + tag, fixedHit.length === 0, fixedHit.join(','));
    } else {
      // 盤面300px下限と44px優先のため収まらない画面。収まらない組み合わせを明示し、原因が「盤面が下限まで縮んだ」ことであることだけを確かめる
      note('スクロールが残る組み合わせ' + tag + ': ' + (notFit.length ? notFit.join(' ') : 'なし') + ' / パターン ' + ids.length + ' 中 ' + notFit.length);
      ok('6. 収まらない場合は、盤面が下限(' + BOARD_FLOOR + 'px)まで縮んだうえでのこと' + tag, notFit.length === 0 || minBoard <= BOARD_FLOOR + 0.5, 'minBoard ' + minBoard);
    }
    ok('8. ページエラーなし' + tag, page.__errors.length === 0, page.__errors.join('|'));
    await page.__ctx.close();
  }

  // ===== 9. スイッチスキャンの候補順(・視線の候補)が変更前と同じ =====
  const scanDesc = (page) => page.evaluate(() => {
    const d = (el) => (el.id || '') + '|' + el.className.replace(/\s*scan-focus\s*/, '').trim() + '|' + (el.dataset.shapeId || el.dataset.targetId || '') + '|' + (el.getAttribute('aria-label') || el.textContent.trim().slice(0, 12));
    return { scan: buildScanItems().map(d), gaze: getGazeTargets().map(d), phase };
  });
  const sameScanTotal = { n: 0, bad: [] };
  for (const vp of [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[3]]) {
    const pa = await open(browser, APP, vp, 'puzzle');
    const pb = await open(browser, baselineUrl(), vp, 'puzzle');
    for (const id of ids) {
      for (const step of ['waitingShape', 'waitingTarget']) {
        for (const pg of [pa, pb]) {
          await pg.evaluate(([id, step]) => {
            choosePuzzlePattern(id);
            if (step === 'waitingTarget') { onShapeActivate(task.shapes[0].id, 'click'); }
          }, [id, step]);
        }
        const a = await scanDesc(pa), b = await scanDesc(pb);
        sameScanTotal.n++;
        if (JSON.stringify(a) !== JSON.stringify(b)) sameScanTotal.bad.push(vp.width + ':' + id + ':' + step);
      }
    }
    await pa.__ctx.close(); await pb.__ctx.close();
  }
  ok('9. スイッチスキャン・視線の候補順が変更前と同じ(' + sameScanTotal.n + ' 組み合わせ)', sameScanTotal.bad.length === 0, sameScanTotal.bad.slice(0, 5).join(','));

  // ===== 10. DOM の並び順(#playArea 内のタグ・id・class の並び)が変更前と同じ =====
  {
    const skel = (page) => page.evaluate(() => Array.from(document.getElementById('playArea').querySelectorAll('*')).map((e) => e.tagName + '#' + e.id + '.' + (e.getAttribute('class') || '').replace(/\s+/g, '.')).join('\n'));
    const pa = await open(browser, APP, VIEWPORTS[2], 'puzzle');
    const pb = await open(browser, baselineUrl(), VIEWPORTS[2], 'puzzle');
    const bad = [];
    for (const id of ids) {
      await pa.evaluate((id) => choosePuzzlePattern(id), id); await pb.evaluate((id) => choosePuzzlePattern(id), id);
      if (await skel(pa) !== await skel(pb)) bad.push(id);
    }
    ok('10. #playArea 内の DOM の並びは変更前と同じ(全パターン)', bad.length === 0, bad.join(','));
    await pa.__ctx.close(); await pb.__ctx.close();
  }

  // ===== 11. 「かたち」「おおきさ」のレイアウトが従来どおり(箱の位置・大きさが変更前と同じ) =====
  {
    const boxes = (page) => page.evaluate(() => {
      const R = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [s, Math.round(r.left * 10) / 10, Math.round(r.top * 10) / 10, Math.round(r.width * 10) / 10, Math.round(r.height * 10) / 10].join(','); };
      return ['#playArea', '#targetsTray', '#shapesTray', '#feedbackText', '#targetsTrayLabel', '#targetsTray .target-btn', '#shapesTray .shape-btn', '.level-row', '#conceptRow', '#settingsBtn'].map(R).join(' / ') + ' | ' + document.getElementById('playArea').className + ' | ' + document.getElementById('targetsTray').className + ' | ' + document.documentElement.scrollHeight;
    });
    const bad = []; let n = 0;
    for (const vp of VIEWPORTS) for (const concept of ['shape', 'size']) for (const level of [1, 2, 3]) {
      const pa = await open(browser, APP, vp, concept, null, level);
      const pb = await open(browser, baselineUrl(), vp, concept, null, level);
      n++;
      const a = await boxes(pa), b = await boxes(pb);
      if (a !== b || /puzzle/.test(a)) bad.push(vp.width + ':' + concept + ':L' + level);
      await pa.__ctx.close(); await pb.__ctx.close();
    }
    ok('11. 「かたち」「おおきさ」のレイアウトは変更前と同じ(' + n + ' 組み合わせ)', bad.length === 0, bad.join(','));
  }

  // ===== 12. 盤面が下限まで縮んだ小さい盤面でも、重ね判定が通る(ひこうき胴体の右端合わせ) =====
  {
    const vp = { width: 1180, height: 640 }; // 盤面が下限の 300px になる低い画面
    const page = await open(browser, APP, vp, 'puzzle', 'airplane');
    const board = await page.evaluate(() => { const r = document.getElementById('targetsTray').getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; });
    ok('12. 前提: 盤面が下限(300px)の小さい盤面になっている', Math.abs(board.w - BOARD_FLOOR) < 1, String(board.w));
    // 盤面が表示域より下にはみ出す場合はスクロールして、画面座標を取り直す
    await page.evaluate(() => document.getElementById('targetsTray').scrollIntoView({ block: 'center' }));
    const b2 = await page.evaluate(() => { const r = document.getElementById('targetsTray').getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; });
    const fx = b2.l + b2.w * 0.526, fy = b2.t + b2.h * 0.5;
    const c = await page.evaluate(() => { const r = document.querySelector('.shape-btn[data-shape-id="p1"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    const inside = c.y >= 0 && c.y <= 640;
    if (inside) {
      await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x + 14, c.y + 14, { steps: 2 });
      await page.mouse.move(fx, fy, { steps: 6 }); await page.mouse.up();
      const s = await page.evaluate(() => ({ placed: task.placedShapeIds.slice(), filled: task.targets.filter((t) => t.filled).map((t) => t.id), mistakes: task.mistakes.length }));
      ok('12. 小さい盤面でも、胴体 p1 を右の縁合わせの位置で落とすと p1 にはまる(間違いなし)', s.placed.join() === 'p1' && s.filled.join() === 'p1' && s.mistakes === 0, JSON.stringify(s));
    } else {
      note('12. ピース置き場が表示域の外のため、盤面を見える位置にしてから落とす手順にできない。代わりに、盤面中央までスクロールした状態でピースを直接つかめるか確認する');
      await page.evaluate(() => document.getElementById('shapesTray').scrollIntoView({ block: 'end' }));
      const c2 = await page.evaluate(() => { const r = document.querySelector('.shape-btn[data-shape-id="p1"]').getBoundingClientRect(); const b = document.getElementById('targetsTray').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, bl: b.left, bt: b.top, bw: b.width, bh: b.height }; });
      ok('12. 前提(別手順): ピースと盤面の両方が同じ表示域に入る位置が存在する', c2.y > 0 && c2.y < 640 && c2.bt + c2.bh * 0.5 > 0 && c2.bt + c2.bh * 0.5 < 640, JSON.stringify(c2));
      if (c2.y > 0 && c2.y < 640) {
        const fx2 = c2.bl + c2.bw * 0.526, fy2 = c2.bt + c2.bh * 0.5;
        await page.mouse.move(c2.x, c2.y); await page.mouse.down(); await page.mouse.move(c2.x + 14, c2.y + 14, { steps: 2 });
        await page.mouse.move(fx2, fy2, { steps: 6 }); await page.mouse.up();
        const s = await page.evaluate(() => ({ placed: task.placedShapeIds.slice(), filled: task.targets.filter((t) => t.filled).map((t) => t.id), mistakes: task.mistakes.length }));
        ok('12. 小さい盤面でも、胴体 p1 を右の縁合わせの位置で落とすと p1 にはまる(間違いなし)', s.placed.join() === 'p1' && s.filled.join() === 'p1' && s.mistakes === 0, JSON.stringify(s));
      }
    }
    ok('12. ページエラーなし', page.__errors.length === 0, page.__errors.join('|'));
    await page.__ctx.close();
  }

  // ===== 13. タップ→タップ: 盤面が小さいと、44px最小の下絵の箱どうしの重なりが増える =====
  // 13a(合否): どの下絵も、箱の中のどこかを押せば必ずその下絵に当たる(他の箱に完全には隠れない)。
  // 13b(記録のみ・合否にしない): 下絵の箱の「ちょうど中心」を押したとき別の下絵に当たる箇所の数を、
  //   盤面420px と盤面300px で比べて書き出す。増えた箇所は、指示書 §4 の「小さな部品の下絵の押す範囲の重なり」の実測。
  {
    const probe = async (vp) => {
      const page = await open(browser, APP, vp, 'puzzle');
      const center = [], unreachable = [];
      for (const id of ids) {
        await page.evaluate((id) => choosePuzzlePattern(id), id);
        await page.evaluate(() => window.scrollTo(0, 0));
        const r = await page.evaluate(() => Array.from(document.querySelectorAll('#targetsTray .target-btn')).map((e) => {
          const b = e.getBoundingClientRect();
          const at = (x, y) => { const h = document.elementFromPoint(x, y); const hb = h && h.closest('.target-btn'); return hb === e; };
          let any = false;
          for (let i = 1; i < 8 && !any; i++) for (let j = 1; j < 8 && !any; j++) any = at(b.left + b.width * i / 8, b.top + b.height * j / 8);
          return { id: e.dataset.targetId, center: at(b.left + b.width / 2, b.top + b.height / 2), any: any };
        }));
        r.forEach((x) => { if (!x.center) center.push(id + ':' + x.id); if (!x.any) unreachable.push(id + ':' + x.id); });
      }
      await page.__ctx.close();
      return { center, unreachable };
    };
    const big = await probe({ width: 820, height: 1180 });   // 盤面 420px
    const small = await probe({ width: 1180, height: 640 });  // 盤面 300px(下限)
    ok('13a. 盤面300pxでも、どの下絵も箱の中のどこかを押せば当たる(完全に隠れる下絵がない)', small.unreachable.length === 0, small.unreachable.join(','));
    ok('13a. 前提: 盤面420pxでも同じ', big.unreachable.length === 0, big.unreachable.join(','));
    const added = small.center.filter((x) => big.center.indexOf(x) === -1);
    note('13b. 下絵の箱の中心を押すと別の下絵に当たる箇所: 盤面420px で ' + big.center.length + ' 件(' + big.center.join(' ') + ')、盤面300px で ' + small.center.length + ' 件(' + small.center.join(' ') + ')');
    note('13b. 盤面300pxで新たに増えた箇所: ' + (added.length ? added.join(' ') : 'なし') + ' ← 合否にはしない実測。判断はユーザーに委ねる');
  }

  // ===== 14. 画面の大きさが変わったとき(回転など): ドラッグ中なら取り消し、ピース置き場を合わせ直す =====
  {
    const page = await open(browser, APP, VIEWPORTS[2], 'puzzle', 'house');
    const c = await page.evaluate(() => { const r = document.querySelector('.shape-btn[data-shape-id="p1"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x + 14, c.y + 14, { steps: 2 });
    const during = await page.evaluate(() => !!document.querySelector('.drag-proxy'));
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.waitForTimeout(200);
    const after = await page.evaluate(() => ({ proxy: !!document.querySelector('.drag-proxy'), ds: dragState, placed: task.placedShapeIds.length, mistakes: task.mistakes.length, selected: task.selectedShapeId }));
    await page.mouse.up();
    ok('14. 前提: ドラッグ中は図形(proxy)がある', during);
    ok('14. 画面の大きさが変わるとドラッグは取り消され、何も置かれず・間違いにもならない', !after.proxy && after.ds === null && after.placed === 0 && after.mistakes === 0, JSON.stringify(after));
    const d = await page.evaluate(collect);
    ok('14. 変更後の画面でも盤面は表示域内に収まり、ピース置き場は2段以内', inView(d.board, d.vw, d.vh) && d.rowsOfPieces <= 2 && d.docH <= d.vh + 1, JSON.stringify({ rows: d.rowsOfPieces, doc: d.docH, vh: d.vh }));
    ok('14. ページエラーなし', page.__errors.length === 0, page.__errors.join('|'));
    await page.__ctx.close();
  }

  await browser.close();
  try { if (baseFile) fs.rmSync(path.dirname(baseFile.replace('file://', '')), { recursive: true, force: true }); } catch (e) {}
  console.log('\n結果: PASS ' + pass + ' / FAIL ' + fail + ' (合計 ' + (pass + fail) + ')');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
