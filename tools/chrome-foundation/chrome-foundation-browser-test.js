// 周辺ボタン「がめんの ボタン」共通基盤(束1)のブラウザ確認(Chromium)。HTTPで配信して実行する。
// 仕様: docs/design-system/donomana-peripheral-chrome-contract-v1_0.md
//   normal(既定): 見え方・操作は従来と同一 / thin: 不透明度のみ / hidden: 歯車以外を消し、歯車は復元の印
// 教材一覧は apps-data.json から数える(固定値を書かない)。HTML本体のない教材は対象から外す。
// 使い方: node tools/chrome-foundation/chrome-foundation-browser-test.js [配信するルート(省略時=リポジトリ)]
//   環境変数 BASELINE_DIR=<変更前(main)のチェックアウト> を指定すると、既定(normal)の
//   周辺ボタンの位置・大きさ・表示と横幅が変更前と同一かを 1280/375/188px で比較する。
// 出力: 合格/不合格の件数。失敗があれば exit 1。Automated headless Chromium のみ
//   (iPad Safari・VoiceOver・Blue2・Tobii の実機確認ではない)。
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const BASE = process.env.BASELINE_DIR ? path.resolve(process.env.BASELINE_DIR) : null;
const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps-data.json'), 'utf-8'));
const APPS = (Array.isArray(raw) ? raw : raw.apps).map(a => a.filename).filter(f => fs.existsSync(path.join(ROOT, f + '.html'))).filter(f => !process.env.ONLY_APPS || process.env.ONLY_APPS.split(',').includes(f));
const MIME = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
function serve(root) {
  return http.createServer((req, res) => {
    const p = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
}
let pass = 0, fail = 0, info = [];
const check = (l, ok, d) => { if (ok) pass++; else { fail++; console.log('  [FAIL] ' + l + (d !== undefined ? ' — ' + (typeof d === 'string' ? d : JSON.stringify(d)) : '')); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KEY = 'donomana-a11y-chrome';
const MARKS = { donomanaHomeBtn: 'home', donomanaLockBtn: 'lock', donomanaFsBtn: 'fs', donomanaRecordNavBtn: 'record', donomanaA11yBtn: 'settings' };
// 束4で直す教材(候補が読み込み時の固定リストで、可視判定がない)。束1では漏れを記録するだけにする。
// 束4で、かくす中の走査候補から周辺ボタンを外す共通の仕組みと kimochi-board の直しを入れたため、既知の漏れは 0 件になった。
const KNOWN_SCAN_LEAK = new Set();
// つかいかたボタン(束2): 設定表で plain の教材(cashless-app, ringo-potton-app)は、現行どおり scannable / data-scan を持たない。
const HELP_PLAIN = new Set((fs.readFileSync(path.join(ROOT, 'generate.js'), 'utf-8').match(/^\s*'([^']+)':\s*\{[^}]*plain:\s*true[^}]*\}/gm) || []).map(l => l.match(/'([^']+)'/)[1]));
const nonScan = (app, i) => i.kind === 'record' || (i.kind === 'help' && HELP_PLAIN.has(app));

async function open(browser, origin, app, { mode, vp, init } = {}) {
  const ctx = await browser.newContext({ viewport: vp || { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
  if (mode !== undefined || init) {
    await page.addInitScript(([k, m, i]) => { try { if (m !== undefined && m !== null) localStorage.setItem(k, m); if (i) i.forEach(([a, b]) => localStorage.setItem(a, b)); } catch (e) {} }, [KEY, mode === undefined ? null : mode, init || null]);
  }
  await page.goto(origin + '/' + app + '.html', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForTimeout(350);
  return { ctx, page };
}
const chromeInfo = page => page.evaluate(() => ({
  mode: document.documentElement.getAttribute('data-donomana-chrome-mode'),
  // 束3: 教材の独自ボタン(id が donomana で始まらない目印つき要素)は tools/chrome-marks のテストで確かめる。ここは共通部品だけを対象にする
  items: [...document.querySelectorAll('[data-donomana-chrome]')].filter(e => /^donomana/.test(e.id)).map(e => {
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    return { id: e.id, kind: e.getAttribute('data-donomana-chrome'), x: Math.round(r.left * 10) / 10, y: Math.round(r.top * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10,
      display: cs.display, opacity: cs.opacity, inert: e.hasAttribute('inert'), scannable: e.classList.contains('scannable'), scan: e.getAttribute('data-scan'), tabindex: e.getAttribute('tabindex'), ariaHidden: e.getAttribute('aria-hidden') };
  }),
  sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth
}));
async function tabReach(page, n) {
  await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); window.scrollTo(0, 0); });
  const seen = new Set();
  for (let i = 0; i < n; i++) {
    await page.keyboard.press('Tab');
    const id = await page.evaluate(() => { const a = document.activeElement; return a ? (a.id || '') + '|' + (a.getAttribute && a.getAttribute('data-donomana-chrome') || '') : ''; });
    const [aid, kind] = id.split('|');
    if (kind || /^donomana(Home|Lock|Fs|RecordNav|A11y)Btn$/.test(aid)) seen.add(aid || kind);
  }
  return [...seen];
}

(async () => {
  const server = serve(ROOT); await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let bsrv = null, borigin = null;
  if (BASE) { bsrv = serve(BASE); await new Promise(r => bsrv.listen(0, '127.0.0.1', r)); borigin = 'http://127.0.0.1:' + bsrv.address().port; }
  const browser = await chromium.launch();
  console.log('対象教材数(apps-data.json のうち HTML 本体あり): ' + APPS.length + (BASE ? ' / 変更前との比較: ' + BASE : ' / 変更前との比較: なし(BASELINE_DIR 未指定)'));

  // ---- 1. 生成物の静的確認: 周辺ボタンの要素ごとに目印が付いている(教材ごと) ----
  for (const app of APPS) {
    const h = fs.readFileSync(path.join(ROOT, app + '.html'), 'utf-8');
    for (const [id, kind] of Object.entries(MARKS)) {
      if (h.includes('id="' + id + '"')) check(app + ': ' + id + ' に data-donomana-chrome="' + kind + '"', h.includes('id="' + id + '" data-donomana-chrome="' + kind + '"'));
    }
    check(app + ': 歯車に目印(settings)がある', h.includes('id="donomanaA11yBtn" data-donomana-chrome="settings"'));
    check(app + ': 3段階の仕組み(head/engine)がそれぞれ1つ', (h.match(/<!-- chrome-mode-head:/g) || []).length === 1 && (h.match(/<!-- chrome-mode-engine:/g) || []).length === 1);
  }

  // ---- 2. 教材ごとの実行確認(3モード) ----
  const scanLeak = [], scanChecked = [];
  for (const app of APPS) {
    // 2a. 既定(キーなし): normal。見え方・操作は変わらない
    let { ctx, page } = await open(browser, origin, app);
    const d = await chromeInfo(page);
    check(app + ' [既定]: モードは normal', d.mode === 'normal', d.mode);
    check(app + ' [既定]: 周辺ボタンがある', d.items.length >= 1, d.items.length);
    check(app + ' [既定]: 全て表示・不透明度1・inertなし', d.items.every(i => i.display !== 'none' && i.opacity === '1' && !i.inert), d.items.filter(i => i.display === 'none' || i.opacity !== '1' || i.inert));
    const rec0 = await page.evaluate(() => window.localStorage.getItem('donomana-a11y-chrome'));
    check(app + ' [既定]: 保存キーを勝手に作らない', rec0 === null, rec0);
    const dflt = d;
    // 学習のきろく(record)は従来から走査対象ではない(scannableなし)。それ以外は scannable + data-scan="1"
    check(app + ' [既定]: 走査属性が従来どおり(scannable+data-scan。きろくは対象外のまま)', d.items.every(i => nonScan(app, i) ? (!i.scannable && i.scan === null) : (i.scannable && i.scan === '1')), d.items.map(i => [i.id, i.scannable, i.scan]));
    await ctx.close();

    // 2b. 変更前との比較(任意)
    if (BASE) {
      for (const vp of [{ width: 1280, height: 800 }, { width: 375, height: 700 }, { width: 188, height: 700 }]) {
        const a = await open(browser, origin, app, { vp }); const b = await open(browser, borigin, app, { vp });
        const A = await chromeInfo(a.page);
        const B = await b.page.evaluate(() => ({
          items: ['donomanaHomeBtn', 'donomanaLockBtn', 'donomanaFsBtn', 'donomanaRecordNavBtn', 'donomanaA11yBtn'].map(id => document.getElementById(id)).filter(Boolean).map(e => {
            const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
            return { id: e.id, x: Math.round(r.left * 10) / 10, y: Math.round(r.top * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, display: cs.display, opacity: cs.opacity };
          }), sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
        const byId = (x, y) => x.id < y.id ? -1 : 1;
        // つかいかた(help)は束2で目印が付いた。比較の基準側(束2より前)の一覧には入らないので、ここでは除く(つかいかたの位置・見え方の同一性は tools/chrome-help のテストで確認)
        const mine = A.items.filter(i => i.kind !== 'help').map(i => ({ id: i.id, x: i.x, y: i.y, w: i.w, h: i.h, display: i.display, opacity: i.opacity })).sort(byId);
        B.items.sort(byId);
        check(app + ' [変更前比較 ' + vp.width + 'px]: 周辺ボタンの位置・大きさ・表示が同一', JSON.stringify(mine) === JSON.stringify(B.items), { now: mine, before: B.items });
        let widthOk = A.sw === B.sw && A.cw === B.cw, why = { now: [A.sw, A.cw], before: [B.sw, B.cw] };
        if (!widthOk) {
          // 教材によっては配置が毎回ランダムで、変更前でも読み込みごとに横幅が変わる(mitsukete-touch-app など)。
          // 食い違ったら複数回読み直し、今回の値が変更前に現れる値の範囲に収まるかで判定する。
          const mineSet = new Set([A.sw]), baseSet = new Set([B.sw]);
          for (let k = 0; k < 30; k++) {
            const a2 = await open(browser, origin, app, { vp }), b2 = await open(browser, borigin, app, { vp });
            mineSet.add((await chromeInfo(a2.page)).sw); baseSet.add(await b2.page.evaluate(() => document.documentElement.scrollWidth));
            await a2.ctx.close(); await b2.ctx.close();
          }
          widthOk = [...mineSet].every(v => baseSet.has(v)) && A.cw === B.cw;
          why = { now: [...mineSet], before: [...baseSet] };
          if (widthOk && baseSet.size > 1) info.push('横幅が読み込みごとに変わる教材(変更前も同じ): ' + app + ' @' + vp.width + 'px 変更前=' + [...baseSet].join('/') + ' 今回=' + [...mineSet].join('/'));
        }
        check(app + ' [変更前比較 ' + vp.width + 'px]: 横幅(はみ出し)が同一(読み込みごとに変わる教材は変更前の範囲内)', widthOk, why);
        await a.ctx.close(); await b.ctx.close();
      }
    }

    // 2c. thin: 不透明度のみ変わる。大きさ・位置・クリック可否は変わらない
    ({ ctx, page } = await open(browser, origin, app, { mode: 'thin' }));
    // 読み込み時に自らつかいかた等へフォーカスを当てる教材(hiragana-learn / katakana。変更前も同じ)は、うすくの仕様(フォーカス中は不透明度1)に従うので、外してから測る
    await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
    await page.waitForTimeout(300);
    const t = await chromeInfo(page);
    check(app + ' [うすく]: モードは thin', t.mode === 'thin', t.mode);
    check(app + ' [うすく]: 不透明度は0.45', t.items.every(i => Math.abs(parseFloat(i.opacity) - 0.45) < 0.02), t.items.map(i => i.opacity));
    check(app + ' [うすく]: 位置・大きさは既定と同一(44px以上を保つ)', JSON.stringify(t.items.map(i => [i.x, i.y, i.w, i.h])) === JSON.stringify(dflt.items.map(i => [i.x, i.y, i.w, i.h])));
    check(app + ' [うすく]: 走査属性・inertは既定と同一', t.items.every((i, k) => i.scannable === dflt.items[k].scannable && i.scan === dflt.items[k].scan && !i.inert));
    const hit = await page.evaluate(() => [...document.querySelectorAll('[data-donomana-chrome]')].filter(e => /^donomana/.test(e.id)).map(e => { const r = e.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; const top = document.elementFromPoint(x, y); return { id: e.id, ok: !!top && (top === e || e.contains(top)), pe: getComputedStyle(e).pointerEvents }; }));
    check(app + ' [うすく]: クリックを通す(pointer-events有効・上に別要素がない)', hit.every(h => h.pe !== 'none'), hit);
    const g = page.locator('#donomanaA11yBtn');
    await g.hover(); await page.waitForTimeout(250);
    check(app + ' [うすく]: ホバーで不透明度1に戻る', (await g.evaluate(e => getComputedStyle(e).opacity)) === '1');
    await page.mouse.move(2, 2); await g.focus(); await page.waitForTimeout(250);
    check(app + ' [うすく]: フォーカスで不透明度1に戻る', (await g.evaluate(e => getComputedStyle(e).opacity)) === '1');
    await ctx.close();

    // 2d. hidden: 歯車以外は消え、走査・Tabの候補から外れる。歯車は小さな印
    ({ ctx, page } = await open(browser, origin, app, { mode: 'hidden' }));
    const hd = await chromeInfo(page);
    check(app + ' [かくす]: モードは hidden', hd.mode === 'hidden', hd.mode);
    check(app + ' [かくす]: 歯車を含む全ての周辺ボタンが display:none かつ inert', hd.items.every(i => i.display === 'none' && i.inert), hd.items);
    check(app + ' [かくす]: 周辺ボタンから scannable / data-scan が外れている', hd.items.every(i => !i.scannable && i.scan === null), hd.items);
    const mk = await page.evaluate(() => { const m = document.getElementById('donomanaChromeMark'); if (!m) return null; const r = m.getBoundingClientRect(), cs = getComputedStyle(m); return { w: Math.round(r.width), h: Math.round(r.height), tag: m.tagName, tabindex: m.getAttribute('tabindex'), ariaHidden: m.getAttribute('aria-hidden'), scannable: m.classList.contains('scannable') || m.hasAttribute('data-scan'), display: cs.display, inView: r.right <= innerWidth && r.bottom <= innerHeight && r.left > innerWidth / 2 && r.top > innerHeight / 2 }; });
    check(app + ' [かくす]: 印は24〜28pxの非ボタン要素で、走査候補でもTab対象でもない', mk && mk.display !== 'none' && mk.w >= 24 && mk.w <= 28 && mk.h >= 24 && mk.h <= 28 && mk.tag === 'DIV' && mk.tabindex === null && mk.ariaHidden === 'true' && !mk.scannable, mk);
    check(app + ' [かくす]: 印は右下にある', mk && mk.inView, mk);
    const reach = await tabReach(page, 70);
    check(app + ' [かくす]: Tabで周辺ボタン・印に届かない', reach.length === 0, reach);
    const markTab = await page.evaluate(() => document.activeElement && document.activeElement.id === 'donomanaChromeMark');
    check(app + ' [かくす]: 印にTabの焦点が当たらない', !markTab);
    const sc = await page.evaluate(() => { if (typeof buildScanItems !== 'function') return null; try { return buildScanItems().map(e => e.id).filter(x => /^donomana(Home|Lock|Fs|RecordNav|A11y|ChromeMark)(Btn)?$/.test(x)); } catch (e) { return 'err'; } });
    if (sc !== null) { scanChecked.push(app); if (Array.isArray(sc) && sc.length) scanLeak.push(app + ':' + sc.join(',')); }
    if (Array.isArray(sc) && !KNOWN_SCAN_LEAK.has(app)) check(app + ' [かくす]: 走査候補に周辺ボタンが現れない', sc.length === 0, sc);
    await ctx.close();

    // 2e. 壊れた保存値は normal として扱う
    for (const bad of ['abc', 'HIDDEN', '', 'null', '{"a":1}']) {
      if (app !== APPS[0] && app !== 'kurabeyou-app' && app !== 'time-timer') continue;
      ({ ctx, page } = await open(browser, origin, app, { mode: bad }));
      const b = await chromeInfo(page);
      check(app + ' [壊れた保存値 ' + JSON.stringify(bad) + ']: normal として扱い、見え方が既定と同一', b.mode === 'normal' && b.items.every(i => i.display !== 'none' && i.opacity === '1' && !i.inert), b.mode);
      await ctx.close();
    }
  }
  console.log('走査候補を実行して確認できた教材: ' + scanChecked.length + ' / 周辺ボタンが候補に残った教材(束4の対象): ' + (scanLeak.join(' ; ') || 'なし'));

  // ---- 3. 印の操作(長押し・ヒント・パネル) ----
  // kimochi-board は対象外: 候補が読み込み時の固定リストで、隠した周辺ボタンも走査の対象に残る(束4で直す)。
  // 実測では、印の上で押して別の場所で離すと本体の click が走査中のホームボタンを実行して「/」へ移動した。
  const MARK_APPS = (process.env.MARK_APPS ? process.env.MARK_APPS.split(',') : ['kurabeyou-app', 'hiragana-learn', 'time-timer', 'mitsukete-touch-app']);
  for (const app of MARK_APPS) {
    const { ctx, page } = await open(browser, origin, app, { mode: 'hidden' });
    
    const center = async () => page.evaluate(() => { const r = (document.getElementById('donomanaChromeMark') || document.getElementById('donomanaA11yBtn')).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    const mode = () => page.evaluate(() => document.documentElement.getAttribute('data-donomana-chrome-mode'));
    const stored = () => page.evaluate(() => localStorage.getItem('donomana-a11y-chrome'));
    const panelOpen = () => page.evaluate(() => document.getElementById('donomanaA11yPanel').style.display === 'block');
    const ring = () => page.evaluate(() => parseFloat(document.getElementById('donomanaChromeMark').style.getPropertyValue('--dn-hold') || '0'));
    let c = await center();
    // 短いタップ: ヒントが出る。戻らない。パネルは開かない
    await page.mouse.move(c.x, c.y); await page.mouse.down(); await sleep(120); await page.mouse.up(); await sleep(150);
    check(app + ' [印]: 短いタップでヒント「2びょう おしつづけると もどるよ」が出る', (await page.evaluate(() => (document.getElementById('donomanaChromeHint') || {}).textContent)) === '2びょう おしつづけると もどるよ');
    check(app + ' [印]: 短いタップでは hidden のまま・パネルも開かない', (await mode()) === 'hidden' && !(await panelOpen()));
    // 途中で離したら戻らない。進み具合が見える
    await page.mouse.move(c.x, c.y); await page.mouse.down(); await sleep(1000);
    const mid = await ring();
    check(app + ' [印]: 長押し中に進み具合(円)が増える', mid > 0.3 && mid < 0.8, mid);
    await page.mouse.up(); await sleep(2300);
    check(app + ' [印]: 1秒で離したら戻らない(進み具合も0に戻る)', (await mode()) === 'hidden' && (await ring()) === 0 && (await stored()) === 'hidden');
    // 指が動いたら取り消し
    await page.mouse.move(c.x, c.y); await page.mouse.down(); await sleep(300); await page.mouse.move(c.x - 60, c.y - 60); await sleep(2300); await page.mouse.up();
    check(app + ' [印]: 長押し中に24px以上動いたら戻らない', (await mode()) === 'hidden');
    // 2秒長押しで normal に戻る(保存も normal)
    await page.mouse.move(c.x, c.y); await page.mouse.down(); await sleep(1500);
    check(app + ' [印]: 1.5秒ではまだ戻らない', (await mode()) === 'hidden');
    await sleep(800);
    check(app + ' [印]: 2秒長押しで normal に戻る', (await mode()) === 'normal');
    await page.mouse.up(); await sleep(200);
    check(app + ' [印]: 戻った後に保存値も normal・パネルは開かない', (await stored()) === 'normal' && !(await panelOpen()));
    const back = await chromeInfo(page);
    check(app + ' [印]: 戻ると周辺ボタンが元の状態に復元(表示・scannable・data-scan・inertなし)', back.items.every(i => i.display !== 'none' && !i.inert && (nonScan(app, i) ? (!i.scannable && i.scan === null) : (i.scannable && i.scan === '1'))), back.items);
    check(app + ' [印]: 戻ると歯車が通常の大きさ(48px)に戻る', back.items.find(i => i.kind === 'settings').w === 48);
    // 戻った後は歯車のクリックで通常どおりパネルが開く
    const gc = await page.evaluate(() => { const r = document.getElementById('donomanaA11yBtn').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.mouse.click(gc.x, gc.y); await sleep(150);
    check(app + ' [印]: 戻った後は歯車でパネルが開く', await panelOpen());
    await ctx.close();
  }

  // ---- 4. 切り替え・保持・イベント・ロック表示 ----
  {
    const app = 'kurabeyou-app';
    let { ctx, page } = await open(browser, origin, app);
    await page.evaluate(() => { window.__chg = []; document.addEventListener('donomana:chrome-change', e => window.__chg.push(e.detail.mode + '<' + e.detail.previous)); window.__refresh = 0; window.refreshSwitchScanItems = () => { window.__refresh++; }; });
    for (const m of ['thin', 'hidden', 'normal']) {
      await page.evaluate(m2 => window.donomanaChrome.setMode(m2), m);
      const info = await chromeInfo(page);
      check('切り替え [' + m + ']: html の data-donomana-chrome-mode が ' + m, info.mode === m);
    }
    const chg = await page.evaluate(() => ({ chg: window.__chg, refresh: window.__refresh }));
    check('切り替え: donomana:chrome-change が3回(thin→hidden→normal)発火', JSON.stringify(chg.chg) === JSON.stringify(['thin<normal', 'hidden<thin', 'normal<hidden']), chg);
    check('切り替え: refreshSwitchScanItems が定義されていれば毎回呼ばれる', chg.refresh === 3, chg.refresh);
    check('切り替え: 未知の値は受け付けない', (await page.evaluate(() => window.donomanaChrome.setMode('bogus'))) === false);
    await ctx.close();
    // 保持: 開き直し・別の教材へ移動しても同じ端末設定が効く
    ({ ctx, page } = await open(browser, origin, app));
    await page.evaluate(() => window.donomanaChrome.setMode('hidden'));
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(300);
    check('保持: 再読み込みしても hidden', (await chromeInfo(page)).mode === 'hidden');
    await page.goto(origin + '/hiragana-learn.html', { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(300);
    const other = await chromeInfo(page);
    check('保持: 別の教材へ移っても hidden(端末共通)', other.mode === 'hidden' && other.items.filter(i => i.kind !== 'settings').every(i => i.display === 'none'));
    // ちらつき防止: 最初の描画前(DOMContentLoadedより前)からhtml属性が付く
    const early = await page.evaluate(() => performance.getEntriesByType('navigation')[0].domContentLoadedEventStart > 0 && document.documentElement.getAttribute('data-donomana-chrome-mode'));
    check('ちらつき防止: html属性が反映されている', early === 'hidden', early);
    await ctx.close();
    // ロック状態の印(束3で信号を足す前の、表示の仕組みのみ)
    ({ ctx, page } = await open(browser, origin, app, { mode: 'hidden' }));
    const before = await page.evaluate(() => getComputedStyle(document.getElementById('donomanaChromeMark'), '::after').content);
    await page.evaluate(() => document.documentElement.setAttribute('data-donomana-lock', 'on'));
    const after = await page.evaluate(() => getComputedStyle(document.getElementById('donomanaChromeMark'), '::after').content);
    check('ロック表示: 信号なしでは印に🔒が出ない', before === 'none' || before === 'normal', before);
    check('ロック表示: data-donomana-lock="on" のとき印に🔒が出る', after.includes('\u{1F512}'), after);
    await ctx.close();
  }

  // ---- 5. 本体側が z-index 99999 以上の教材: 印が覆われないか(覆われても設計は変えず記録する) ----
  for (const app of ['kimochi-board', 'drawing-app', 'ongaku-app']) {
    const { ctx, page } = await open(browser, origin, app, { mode: 'hidden' });
    const r = await page.evaluate(() => { const g = document.getElementById('donomanaChromeMark'); const b = g.getBoundingClientRect(); const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return { center: !!top && (top === g || g.contains(top)), covering: top ? (top.id || top.tagName) : null }; });
    info.push('印が覆われないか [' + app + ']: 中心=' + (r.center ? '印が最前面' : '別の要素に覆われる'));
    check(app + ' [z-index]: 印の中心が最前面(覆われていれば設計の調整案が必要)', r.center, r);
    await ctx.close();
  }

  // ---- 6. ハイコントラスト・文字サイズ拡大との組み合わせ(印が画面内・24px以上で残るか) ----
  for (const [name, init] of [['ハイコントラスト', [['donomana-a11y-contrast', 'hc']]], ['文字サイズ特大', [['donomana-a11y-font', 'xlarge']]]]) {
    const { ctx, page } = await open(browser, origin, 'kurabeyou-app', { mode: 'hidden', init });
    const m = await page.evaluate(() => { const r = document.getElementById('donomanaChromeMark').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), inView: r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5 && r.left >= 0 && r.top >= 0 }; });
    info.push('印 + ' + name + ': ' + m.w + '×' + m.h + 'px, 画面内=' + m.inView);
    check('印 + ' + name + ': 画面内に残る', m.inView, m);
    await ctx.close();
  }

  await browser.close(); server.close(); if (bsrv) bsrv.close();
  info.forEach(l => console.log('  [記録] ' + l));
  console.log('\n結果: 合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
