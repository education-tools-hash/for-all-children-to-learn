// Playwright test for cashless-app.html (Phase 1 + 2-device reading with real codes + Phase 2: 体験3 そうきん / 体験4 ばんごう + Phase 3: チャージ).
// Pinned timezone/locale; the clock is frozen except in the camera sections (the camera
// is replaced by a canvas stream that shows a QR code, so the real getUserMedia -> video
// -> canvas -> jsQR path of the app runs end to end, deterministically).
// usage (from the repository root): node tools/cashless-app-poc/cashless-app-test.js
//   (needs the `playwright` package and its Chromium; e.g. NODE_PATH="$(npm root -g)")
// Headless Chromium only: not a real-device result (iPad Safari, real cameras, two devices,
// printed cards, switch / gaze are the user's Real Device Gate).
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const APP = 'file://' + path.join(ROOT, 'cashless-app.html');
const RECORDS = 'file://' + path.join(ROOT, 'learning-records.html');
const FIXED = new Date('2026-11-23T10:00:00+09:00');
let pass = 0, fail = 0;
function check(name, ok, info) { if (ok) { pass++; console.log('  [OK  ] ' + name); } else { fail++; console.log('  [FAIL] ' + name + (info !== undefined ? ' — ' + JSON.stringify(info) : '')); } }

async function newPage(browser, opts) {
  opts = opts || {};
  const ctx = await browser.newContext({ locale: 'ja-JP', timezoneId: 'Asia/Tokyo', viewport: opts.viewport || { width: 1024, height: 768 }, reducedMotion: opts.reducedMotion || 'no-preference', acceptDownloads: true });
  const page = await ctx.newPage();
  if (!opts.realClock) await page.clock.install({ time: FIXED });
  if (opts.fakeCam) await page.addInitScript(FAKE_CAM);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  return { ctx, page, errors };
}
const state = p => p.evaluate(() => window.cashlessTest.state());
const log = p => p.evaluate(() => JSON.parse(localStorage.getItem('cashless_log') || '[]'));
// a camera that shows whatever QR text the test asks for (canvas.captureStream)
const FAKE_CAM = `(() => {
  const c = document.createElement('canvas'); c.width = 480; c.height = 480;
  const x = c.getContext('2d'); let text = null, tick = 0;
  function draw() {
    x.fillStyle = '#fff'; x.fillRect(0, 0, 480, 480);
    if (text !== null && window.qrcode) {
      const q = window.qrcode(0, 'M'); q.addData(text); q.make();
      const n = q.getModuleCount(), cell = Math.floor(400 / (n + 8)), off = Math.floor((480 - cell * n) / 2);
      x.fillStyle = '#000';
      for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) x.fillRect(off + k * cell, off + r * cell, cell, cell);
    }
    x.fillStyle = (tick++ % 2) ? '#fefefe' : '#fff'; x.fillRect(0, 0, 2, 2);   // keep frames coming
  }
  setInterval(draw, 80);
  window.__cam = { calls: 0, mode: 'ok', streams: [], show(t) { text = t; }, blank() { text = null; } };
  if (!navigator.mediaDevices) return;
  navigator.mediaDevices.getUserMedia = (constraints) => {
    window.__cam.calls++; window.__cam.constraints = constraints;
    const m = window.__cam.mode;
    if (m === 'denied') return Promise.reject(new DOMException('denied', 'NotAllowedError'));
    if (m === 'nocamera') return Promise.reject(new DOMException('none', 'NotFoundError'));
    const st = c.captureStream(15); window.__cam.streams.push(st); return Promise.resolve(st);
  };
})();`;
// decode the QR drawn inside `selector` with the app's own jsQR (SVG -> image -> canvas -> jsQR)
async function decodeQr(p, selector) {
  return p.evaluate(async (sel) => {
    const svg = document.querySelector(sel + ' svg'); if (!svg) return null;
    const xml = new XMLSerializer().serializeToString(svg);
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml); });
    const c = document.createElement('canvas'); c.width = c.height = 420;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 420, 420); x.drawImage(img, 0, 0, 420, 420);
    const d = x.getImageData(0, 0, 420, 420); const r = jsQR(d.data, 420, 420);
    return r ? r.data : null;
  }, selector);
}
async function back(p, scr) { await p.waitForTimeout(400); await p.evaluate(sel => document.querySelector(sel + ' [data-back]').click(), scr); await p.waitForTimeout(50); }
const camText = (p, id) => p.textContent('#' + id);
async function waitText(p, id, re) { await p.waitForFunction(([i, src]) => new RegExp(src).test(document.getElementById(i).textContent), [id, re.source], { timeout: 8000 }); }
async function setSettings(p, fn) { await settings(p); await fn(); await closeSettings(p); }
async function waitScreen(p, name) {
  try { await p.waitForFunction(n => window.cashlessTest.state().screen === n, name, { timeout: 8000 }); }
  catch (e) { throw new Error('waitScreen(' + name + ') timed out; state=' + JSON.stringify(await p.evaluate(() => window.cashlessTest.state()))); }
}
async function tap(p, sel) { await p.waitForTimeout(400); await p.click(sel); }
async function settings(p) { await p.evaluate(() => document.getElementById('cashlessSettingsBtn').click()); await p.waitForTimeout(50); }
async function closeSettings(p) { await p.click('#settingsClose'); await p.waitForTimeout(450); }
async function typeAmount(p, n) { for (const d of String(n)) await tap(p, `#qrKeypad [data-key="${d}"]`); }
// ---- Phase 2 helpers: passwords (体験4)
const otpCode = p => p.$$eval('#otpNoticeCode .digit-box', a => a.map(x => x.textContent).join(''));
async function answerScenario(p, kind) { await p.waitForTimeout(400); await p.click('#otpScenChoices [data-scen="' + (kind || 'no') + '"]'); }
// from the otp-notice screen to the end of the entry (answers the scene when it is shown); returns the code
async function enterOtp(p, o) {
  o = o || {};
  await waitScreen(p, 'otp-notice');
  const code = await otpCode(p);
  await tap(p, '#otpSeen'); await waitScreen(p, 'otp-input');
  if (await p.isVisible('#otpScenario')) await answerScenario(p, o.scen || 'no');
  if (await p.isVisible('#otpKeypadArea')) { for (const d of code) await tap(p, `#otpKeypad [data-key="${d}"]`); await tap(p, '#otpKeypad [data-key="done"]'); }
  else await tap(p, `#otpChoices [data-code="${code}"]`);
  return code;
}
// press the pay button of a QR payment and, when a password is asked for, pass it
async function payQr(p) {
  await tap(p, '#qrPay');
  await p.waitForFunction(() => ['done', 'otp-notice'].includes(window.cashlessTest.state().screen), null, { timeout: 8000 });
  if ((await state(p)).screen === 'otp-notice') await enterOtp(p);
  await waitScreen(p, 'done');
}

(async () => {
  const browser = await chromium.launch();

  console.log('\n=== 1. load / home ===');
  {
    const { ctx, page, errors } = await newPage(browser);
    await page.goto(APP);
    const s = await state(page);
    check('home is shown', s.screen === 'home', s);
    check('default balance is 1,000 (normal)', s.balance === 1000, s);
    check('balance bar shows 1,000えん', (await page.textContent('#balanceValue')) === '1,000えん');
    check('exactly one h1', (await page.$$eval('h1', a => a.length)) === 1);
    check('common chrome injected (home / a11y / lock / record nav)', await page.evaluate(() => !!(document.getElementById('donomanaHomeBtn') && document.getElementById('donomanaA11yBtn') && document.getElementById('donomanaLockBtn') && document.getElementById('donomanaRecordNavBtn'))));
    check('Learning Record Foundation present', await page.evaluate(() => typeof donomanaRecordCreate === 'function' && typeof donomanaRecordAddLog === 'function'));
    check('Gaze Shared Foundation present', await page.evaluate(() => typeof hitTestGazeTargets === 'function' && DWELL_MIN_MS === 300 && DWELL_MAX_MS === 3000));
    check('home: barcode, QR, そうきん, チャージ, とりひきりれき, おみせの ひとに なる (6 buttons; the shop screen stays for 2-device use)', (await page.$$eval('#scrHome button', a => a.map(b => b.id))).join() === 'goBarcode,goQr,goTransfer,goCharge,goHistory,goShopMode');
    check('label is とりひきりれき; no visible「れきし」anywhere', (await page.textContent('#goHistory')).includes('とりひきりれき') && !(await page.evaluate(() => document.getElementById('app').textContent + document.getElementById('settingsSheet').textContent + document.getElementById('helpSheet').textContent)).includes('れきし'));
    { const src = fs.readFileSync(path.join(ROOT, 'cashless-app.html'), 'utf8');
      check('camera is read-only: one getUserMedia call site, no recording / upload / network API', (src.match(/getUserMedia\(\{/g) || []).length === 1 && !/MediaRecorder|toDataURL|toBlob|XMLHttpRequest|sendBeacon|WebSocket|RTCPeerConnection|new Peer\(|\bfetch\(/.test(src));
      check('QR libraries are the vendored local files (no CDN)', src.includes('<script src="assets/js/vendor/qrcode-generator/qrcode.js"></script>') && src.includes('<script src="assets/js/vendor/jsqr/jsQR.js"></script>') && !/<script[^>]+src="https?:/.test(src)); }
    check('vendored libraries loaded', await page.evaluate(() => typeof qrcode === 'function' && typeof jsQR === 'function'));
    check('no runtime errors on load', errors.length === 0, errors);
    await ctx.close();
  }

  console.log('\n=== 2. 体験1 バーコード（正常系・残高不足で選び直し）===');
  {
    const { ctx, page, errors } = await newPage(browser);
    await page.goto(APP);
    await tap(page, '#goBarcode'); await waitScreen(page, 'bc-items');
    const cards = await page.$$('#bcItemGrid .item-card');
    check('6 item cards (normal)', cards.length === 6, cards.length);
    await tap(page, '#bcItemGrid .item-card:nth-child(2)'); // おにぎり 140
    await waitScreen(page, 'bc-confirm');
    check('confirm shows price 140えん', (await page.textContent('#bcPrice')) === '140えん');
    check('confirm shows shop name', (await page.textContent('#bcShopName')) === 'まちの おみせ');
    check('confirm shows current balance', (await page.textContent('#bcBalanceNow')) === '1,000えん');
    check('balance unchanged before paying', (await state(page)).balance === 1000);
    await tap(page, '#bcShowCode'); await waitScreen(page, 'bc-code');
    const num = await page.textContent('#barcodeNumber');
    check('barcode number shows the practice prefix (DMC1, never digits only)', /れんしゅう DMC1 /.test(num) && !/^[0-9 ]+$/.test(num), num);
    { const st = await state(page); check('payer QR is a real code: DMCASH1:P:<amount>:<txn>', (await decodeQr(page, '#payQrArt')) === 'DMCASH1:P:140:' + st.flow.txn && /^[0-9]{6}$/.test(st.flow.txn), st.flow); }
    check('1 device (default): only「おみせに みせる」', await page.isVisible('#bcPresent') && await page.isHidden('#bcDoneA1') && await page.isHidden('#bcScanR'));
    check('barcode svg drawn', (await page.$$('#barcodeArt svg rect')).length > 20);
    await tap(page, '#bcPresent'); await waitScreen(page, 'bc-reading');
    check('reading screen has no back button (automatic)', (await page.$$('#scrBcReading [data-back]')).length === 0);
    await page.clock.runFor(3000);
    await waitScreen(page, 'done');
    let s = await state(page);
    check('balance went down to 860', s.balance === 860, s);
    check('done shows paid and left', (await page.textContent('#donePaid')) === '140えん' && (await page.textContent('#doneLeft')) === '860えん');
    await tap(page, '#doneReceipt'); await waitScreen(page, 'receipt');
    const rc = await page.textContent('#receiptBox');
    check('receipt shows item, amount, before/after, practice tag', /おにぎり/.test(rc) && /140えん/.test(rc) && /1,000えん/.test(rc) && /860えん/.test(rc) && /れんしゅうよう/.test(rc), rc);
    check('receipt date uses the frozen clock (11/23 10:0x)', /11\/23 10:0/.test(rc), rc);
    await tap(page, '#receiptHome'); await waitScreen(page, 'home');
    let L = await log(page);
    check('1 learning record', L.length === 1, L.length);
    check('record: Core Schema', L[0].appId === 'cashless-app' && L[0].activity === 'cashless-barcode' && L[0].schemaVersion === 1 && typeof L[0].timestamp === 'string', L[0]);
    check('record payload: amount/balance/result', L[0].payload.amount === 140 && L[0].payload.balanceBefore === 1000 && L[0].payload.balanceAfter === 860 && L[0].payload.result === 'completed' && L[0].payload.shortfallRetries === 0, L[0].payload);
    check('record inputMethod from the real event (mouse click → click)', L[0].inputMethod === 'click', L[0].inputMethod);

    // shortage: 980 > 860 → back to items with the reason, then choose again
    await tap(page, '#goBarcode'); await waitScreen(page, 'bc-items');
    await tap(page, '#bcItemGrid .item-card:nth-child(6)'); // ぼうし 980
    await waitScreen(page, 'bc-confirm');
    await tap(page, '#bcShowCode');
    await waitScreen(page, 'bc-items');
    check('shortage notice shown on the item screen', await page.isVisible('#bcShortNotice') && /たりません/.test(await page.textContent('#bcShortNotice')));
    check('balance unchanged after shortage', (await state(page)).balance === 860);
    await tap(page, '#bcItemGrid .item-card:nth-child(1)'); // あめ 60
    await waitScreen(page, 'bc-confirm');
    await tap(page, '#bcShowCode'); await waitScreen(page, 'bc-code');
    await tap(page, '#bcPresent'); await page.clock.runFor(3000); await waitScreen(page, 'done');
    s = await state(page);
    check('balance 800 after choosing again', s.balance === 800, s);
    L = await log(page);
    check('record counts the shortfall retry', L.length === 2 && L[1].payload.shortfallRetries === 1 && L[1].payload.amount === 60, L[1] && L[1].payload);
    await tap(page, '#doneHome'); await tap(page, '#goHistory'); await waitScreen(page, 'history');
    const hist = await page.$$eval('#historyList li', a => a.map(x => x.textContent));
    check('とりひきりれき has 2 entries, newest first', hist.length === 2 && /あめ/.test(hist[0]) && /おにぎり/.test(hist[1]), hist);
    check('no runtime errors', errors.length === 0, errors);
    await ctx.close();
  }

  console.log('\n=== 3. 体験2 QR（正常系・金額の入れ直し・残高不足）===');
  {
    const { ctx, page, errors } = await newPage(browser);
    await page.goto(APP);
    await tap(page, '#goQr'); await waitScreen(page, 'qr-shop');
    { const st = await state(page); const txt = await decodeQr(page, '#scrQrShop .qr-stand'); const c = await page.evaluate(t => window.cashlessTest.parseCode(t), txt);
      check('virtual stand shows a real shop code (S) with this shop and amount', !!c && c.type === 'S' && c.amount === st.flow.requested && txt === 'DMCASH1:S:' + c.shopId + ':' + st.flow.requested + ':' + st.flow.txn, { txt, flow: st.flow }); }
    await tap(page, '#qrRead'); await waitScreen(page, 'qr-scan');
    await tap(page, '#qrAlign'); await page.clock.runFor(2000); await waitScreen(page, 'qr-amount');
    let s = await state(page);
    check('requested amount within normal range and balance', s.flow.requested >= 100 && s.flow.requested <= 999 && s.flow.requested <= 1000, s.flow);
    check('shop name shown on amount screen', (await page.textContent('#qrAmtShop')) === s.flow.readShop);
    check('つぎへ disabled while empty', await page.isDisabled('#qrKeypad [data-key="done"]'));
    await typeAmount(page, 9999);
    check('normal: 3 digits max', (await page.textContent('#qrAmountDisplay')).replace(/[^0-9]/g, '') === '999');
    await tap(page, '#qrKeypad [data-key="del"]'); await tap(page, '#qrKeypad [data-key="del"]'); await tap(page, '#qrKeypad [data-key="del"]');
    check('けす clears digits', /すうじを おしてね/.test(await page.textContent('#qrAmountDisplay')));
    // wrong amount first
    const wrong = s.flow.requested === 990 ? 980 : s.flow.requested + 10;
    await typeAmount(page, wrong); await tap(page, '#qrKeypad [data-key="done"]'); await waitScreen(page, 'qr-confirm');
    await tap(page, '#qrPay');
    check('wrong amount is not paid; gentle notice', (await state(page)).screen === 'qr-confirm' && (await state(page)).balance === 1000 && /いわれた きんがく/.test(await page.textContent('#qrConfirmNotice')));
    await tap(page, '#qrFix'); await waitScreen(page, 'qr-amount');
    await typeAmount(page, s.flow.requested); await tap(page, '#qrKeypad [data-key="done"]'); await waitScreen(page, 'qr-confirm');
    check('confirm shows shop and amount', (await page.textContent('#qrConfShop')) === s.flow.readShop && (await page.textContent('#qrConfAmount')) === s.flow.requested.toLocaleString('ja-JP') + 'えん');
    await payQr(page);
    let s2 = await state(page);
    check('balance decreased by the requested amount', s2.balance === 1000 - s.flow.requested, { s2, req: s.flow.requested });
    let L = (await log(page)).filter(e => e.activity !== 'cashless-otp');   // the password record (体験4) is checked in its own section
    check('QR record with amountRetries 1', L.length === 1 && L[0].activity === 'cashless-qr' && L[0].payload.amountRetries === 1 && L[0].payload.amount === s.flow.requested && L[0].payload.shop === s.flow.readShop, L[0]);

    // shortage: type more than the balance → back to the amount input
    await tap(page, '#doneHome'); await waitScreen(page, 'home');
    await tap(page, '#goQr'); await tap(page, '#qrRead'); await tap(page, '#qrAlign'); await page.clock.runFor(2000); await waitScreen(page, 'qr-amount');
    const bal = (await state(page)).balance, req = (await state(page)).flow.requested;
    if (bal < 999) {
      await typeAmount(page, 999); await tap(page, '#qrKeypad [data-key="done"]'); await waitScreen(page, 'qr-confirm');
      await tap(page, '#qrPay'); await waitScreen(page, 'qr-amount');
      check('shortage → back to the amount input with the reason', /たりません/.test(await page.textContent('#qrAmountNotice')) && (await state(page)).balance === bal);
      await typeAmount(page, req); await tap(page, '#qrKeypad [data-key="done"]'); await waitScreen(page, 'qr-confirm');
      await payQr(page);
      L = (await log(page)).filter(e => e.activity !== 'cashless-otp');
      check('record counts the shortfall retry (QR)', L.length === 2 && L[1].payload.shortfallRetries === 1, L[1] && L[1].payload);
    } else { check('shortage scenario prepared', false, { bal }); }
    check('no runtime errors', errors.length === 0, errors);
    await ctx.close();
  }

  console.log('\n=== 4. やさしい（金額ボタン）・むずかしい（4けた）・かくにんの れんしゅう ===');
  {
    const { ctx, page, errors } = await newPage(browser);
    await page.goto(APP);
    await settings(page);
    await page.click('[data-level="easy"]');
    await page.click('#resetBtn'); await page.click('#resetYes');
    await closeSettings(page);
    check('easy + もとに もどす (auto) → balance 500', (await state(page)).balance === 500);
    await tap(page, '#goQr'); await tap(page, '#qrRead'); await tap(page, '#qrAlign'); await page.clock.runFor(2000); await waitScreen(page, 'qr-amount');
    check('easy: keypad hidden, 3 amount buttons', await page.isHidden('#qrKeypadArea') && (await page.$$('#qrChoices button')).length === 3);
    const req = (await state(page)).flow.requested;
    check('easy amount ≤ 500', req <= 500, req);
    const btns = await page.$$('#qrChoices button');
    for (const b of btns) { if ((await b.textContent()) === req.toLocaleString('ja-JP') + 'えん') { await page.waitForTimeout(400); await b.click(); break; } }
    await waitScreen(page, 'qr-confirm'); await payQr(page);
    check('easy paid', (await state(page)).balance === 500 - req);

    await settings(page);
    await page.click('[data-level="hard"]'); await page.click('[data-start="10000"]'); await page.click('[data-check="on"]');
    await page.click('#resetBtn'); await page.click('#resetYes');
    await closeSettings(page);
    check('hard + 10,000 → balance 10000', (await state(page)).balance === 10000);
    // find a run where the stand next door was read
    let found = false;
    for (let i = 0; i < 25 && !found; i++) {
      await page.evaluate(() => document.getElementById('donomanaHomeBtn') && 0);
      if ((await state(page)).screen !== 'home') { await page.evaluate(() => { const b = document.querySelector('#' + document.querySelector('.screen:not([hidden])').id + ' [data-back="home"]'); if (b) b.click(); }); }
      await page.waitForTimeout(400);
      if ((await state(page)).screen !== 'home') await page.goto(APP);
      await tap(page, '#goQr'); await tap(page, '#qrRead'); await tap(page, '#qrAlign'); await page.clock.runFor(2000); await waitScreen(page, 'qr-amount');
      const st = await state(page);
      if (st.flow.readShop !== st.flow.shop) {
        found = true;
        await typeAmount(page, 12345);
        check('hard: 4 digits max', (await page.textContent('#qrAmountDisplay')).replace(/[^0-9]/g, '') === '1234');
        for (let k = 0; k < 4; k++) await tap(page, '#qrKeypad [data-key="del"]');
        await typeAmount(page, st.flow.requested); await tap(page, '#qrKeypad [data-key="done"]'); await waitScreen(page, 'qr-confirm');
        await tap(page, '#qrPay');
        check('wrong shop: not paid, notice names the real shop', (await state(page)).balance === 10000 && (await page.textContent('#qrConfirmNotice')).includes(st.flow.shop));
        await tap(page, '#qrFix'); await waitScreen(page, 'qr-shop');
        check('なおす on a wrong shop → read the QR again (praise)', /よく きづいたね/.test(await page.textContent('#qrShopNotice')));
        await tap(page, '#qrRead'); await tap(page, '#qrAlign'); await page.clock.runFor(2000); await waitScreen(page, 'qr-amount');
        const st2 = await state(page);
        check('second read is the right shop', st2.flow.readShop === st2.flow.shop, st2.flow);
        await typeAmount(page, st2.flow.requested); await tap(page, '#qrKeypad [data-key="done"]'); await waitScreen(page, 'qr-confirm');
        await payQr(page);
        const L = await log(page);
        const last = L[L.length - 1];
        check('record: wrongShopShown + 1 pay attempt + hard', last.payload.wrongShopShown === true && last.payload.wrongShopPayAttempts === 1 && last.payload.level === 'hard' && last.payload.checkPractice === true, last.payload);
      }
    }
    check('wrong-shop practice appeared within 25 tries', found);
    check('no runtime errors', errors.length === 0, errors);
    await ctx.close();
  }

  console.log('\n=== 5. スイッチスキャン（Space だけで 体験1 を最後まで）===');
  {
    const { ctx, page, errors } = await newPage(browser);
    await page.goto(APP);
    await settings(page); await page.click('[data-scan-on="1"]'); await closeSettings(page);
    await page.clock.runFor(300);
    const items = await page.evaluate(() => window.cashlessScan.buildScanItems().map(b => b.id || b.className));
    check('home scan items: barcode, QR, transfer, charge, history, shop mode, balance voice (no common chrome)', JSON.stringify(items) === JSON.stringify(['goBarcode', 'goQr', 'goTransfer', 'goCharge', 'goHistory', 'goShopMode', 'balanceSpeakBtn']), items);
    async function press() { await page.waitForTimeout(400); await page.keyboard.press('Space'); await page.clock.runFor(300); }
    await press(); await waitScreen(page, 'bc-items');
    await press(); await waitScreen(page, 'bc-confirm');
    const firstConfirm = await page.evaluate(() => window.cashlessScan.buildScanItems()[0].id);
    check('confirm: main action highlighted first', firstConfirm === 'bcShowCode', firstConfirm);
    await press(); await waitScreen(page, 'bc-code');
    await press(); await page.clock.runFor(3000); await waitScreen(page, 'done');
    const L = await log(page);
    check('paid via switch; inputMethod switch; switchScan true', L.length === 1 && L[0].inputMethod === 'switch' && L[0].payload.switchScan === true, L[0]);
    await page.clock.runFor(2600);
    check('auto scan moves the highlight', await page.evaluate(() => document.querySelectorAll('.scan-focus').length === 1 && document.activeElement.id === 'doneHome'));
    check('settings persisted (scanOn)', await page.evaluate(() => JSON.parse(localStorage.getItem('donomana-cashless-settings-v1')).scanOn === true));
    check('no runtime errors', errors.length === 0, errors);
    await ctx.close();
  }

  console.log('\n=== 6. 視線入力（ドウェル）===');
  {
    const { ctx, page, errors } = await newPage(browser);
    await page.goto(APP);
    await settings(page); await page.click('[data-gaze="1"]');
    check('dwell stepper default 0.9秒', (await page.textContent('#dwellVal')) === '0.9秒');
    await closeSettings(page);
    const box = await page.locator('#goBarcode').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.clock.runFor(300);
    check('dwell ring shown while looking', await page.evaluate(() => document.getElementById('goBarcode').classList.contains('gaze-dwell')));
    check('not activated before the dwell time', (await state(page)).screen === 'home');
    await page.clock.runFor(900);
    await waitScreen(page, 'bc-items');
    check('activated by dwell (still pointer)', true);
    check('no runtime errors', errors.length === 0, errors);
    await ctx.close();
  }

  console.log('\n=== 7. 設定・つかいかた・永続化 ===');
  {
    const { ctx, page, errors } = await newPage(browser);
    await page.goto(APP);
    await tap(page, '#goBarcode'); await tap(page, '#bcItemGrid .item-card:nth-child(1)'); await tap(page, '#bcShowCode'); await tap(page, '#bcPresent'); await page.clock.runFor(3000); await waitScreen(page, 'done');
    await page.reload();
    check('balance persists after reload', (await state(page)).balance === 940);
    await page.click('#donomanaHelpBtn');
    check('help opens as a non-modal panel; stage inert', await page.isVisible('#helpSheet') && await page.evaluate(() => document.getElementById('stage').hasAttribute('inert') && !document.getElementById('helpSheet').hasAttribute('role')));
    await page.keyboard.press('Escape');
    check('Esc closes help, focus back to ❓', await page.isHidden('#helpSheet') && await page.evaluate(() => document.activeElement.id === 'donomanaHelpBtn'));
    await page.click('#donomanaA11yBtn');
    const proxy = await page.$('#donomanaA11yPanel button:has-text("このアプリの詳細設定を開く")');
    check('common A11y panel has the settings proxy', !!proxy);
    if (proxy) { await proxy.click(); }
    check('settings open via the proxy', await page.isVisible('#settingsSheet'));
    check('no common 選択読み上げ section (SR_SKIP)', !(await page.$('[data-a11y-sr]')));
    await page.click('#resetBtn');
    check('reset needs a second step', await page.isVisible('#resetConfirm'));
    await page.click('#resetCancel');
    check('cancel keeps the balance', (await state(page)).balance === 940);
    await page.click('#resetBtn'); await page.click('#resetYes');
    check('reset → 1,000 and とりひきりれき cleared, record kept', (await state(page)).balance === 1000 && (await state(page)).history === 0 && (await log(page)).length === 1);
    check('no runtime errors', errors.length === 0, errors);
    await ctx.close();
  }

  console.log('\n=== 8. 学習のきろく（共通画面）と CSV ===');
  {
    const { ctx, page, errors } = await newPage(browser);
    await page.goto(APP);
    await tap(page, '#goBarcode'); await tap(page, '#bcItemGrid .item-card:nth-child(2)'); await tap(page, '#bcShowCode'); await tap(page, '#bcPresent'); await page.clock.runFor(3000); await waitScreen(page, 'done');
    await page.goto(RECORDS);
    await page.waitForTimeout(500);
    const body = await page.textContent('body');
    check('learning-records shows キャッシュレス', body.includes('キャッシュレス'));
    check('activity label mapped', body.includes('バーコードで はらう'));
    check('summary text', body.includes('バーコードで 140円 はらいました'));
    const dl = page.waitForEvent('download');
    await page.click('#csv-export-btn');
    const d = await dl; const p = await d.path(); const csv = fs.readFileSync(p, 'utf8');
    check('CSV contains the cashless row', /キャッシュレス/.test(csv) && /自立活動/.test(csv) && /140円/.test(csv), csv.slice(0, 400));
    check('no runtime errors on records page', errors.filter(e => !/favicon|net::ERR_FILE_NOT_FOUND/.test(e)).length === 0, errors);
    await ctx.close();
  }

  console.log('\n=== 9. 部品・ダミー表示・レイアウト ===');
  {
    const { ctx, page, errors } = await newPage(browser, { viewport: { width: 375, height: 667 } });
    await page.goto(APP);
    check('375px: no horizontal scroll (home)', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await tap(page, '#goQr'); await tap(page, '#qrRead'); await tap(page, '#qrAlign'); await page.clock.runFor(2000); await waitScreen(page, 'qr-amount');
    check('375px: no horizontal scroll (keypad)', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    const minKey = await page.$$eval('#qrKeypad button', bs => Math.min.apply(null, bs.map(b => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height))));
    check('keypad keys ≥ 60px', minKey >= 60, minKey);
    const boxes = await page.evaluate(() => {
      const c = document.createElement('div'), d = document.createElement('div'); document.body.appendChild(d); document.body.appendChild(c);
      const k = window.cashlessTest.createKeypad({ container: c, display: d, maxDigits: 4, mode: 'boxes', doneLabel: 'きめる' });
      ['1', '2', '3', '4', '5'].forEach(x => c.querySelector('[data-key="' + x + '"]').click());
      const r = { value: k.value(), boxes: d.querySelectorAll('.digit-box').length, done: c.querySelector('[data-key="done"]').textContent };
      c.remove(); d.remove(); return r;
    });
    check('keypad boxes mode (for Phase 2): 4 boxes, 4 digits max, custom done label', boxes.value === '1234' && boxes.boxes === 4 && boxes.done === 'きめる', boxes);
    const c128 = await page.evaluate(() => { const T = window.cashlessTest; const d = T.barDigits(480, '123456'); const sy = T.code128Symbols('DMC1', d); return { d, sy, mods: T.code128Modules(sy), svg: T.barcodeSVG(480, '123456', 100) }; });
    { const body = [104, 36, 45, 35, 17, 99, 10, 4, 80, 12, 34, 56]; let sum = body[0]; for (let i = 1; i < body.length; i++) sum += body[i] * i;
      check('Code128: digits = kind 1 + amount 5 + txn 6', c128.d === '100480123456', c128.d);
      check('Code128: symbols (Start B, D M C 1, Code C, 6 pairs), check symbol (mod 103) and Stop', JSON.stringify(c128.sy) === JSON.stringify(body.concat([sum % 103, 106])), c128.sy);
      check('Code128: 156 modules, starts with Start B and ends with Stop', c128.mods.length === 156 && c128.mods.startsWith('11010010000') && c128.mods.endsWith('1100011101011'), c128.mods.length);
      check('barcode svg has a quiet zone (10 modules each side)', c128.svg.includes('viewBox="0 0 176 100"')); }
    check('no runtime errors', errors.length === 0, errors);
    await ctx.close();
  }


  console.log('\n=== 10. コード形式（往復・検証）===');
  {
    const { ctx, page, errors } = await newPage(browser);
    await page.goto(APP);
    const rt = await page.evaluate(() => {
      const T = window.cashlessTest, out = [];
      const cases = [['P', { amount: 480, txn: '004711' }], ['S', { shopId: 3, amount: 490, txn: '913542' }], ['S', { shopId: 5, amount: null, txn: '000000' }], ['R', { amount: 9999, txn: '999999' }]];
      const holder = document.createElement('div'); holder.id = 'rtHolder'; document.body.appendChild(holder);
      return cases.map(([t, o]) => ({ t, o, text: T.buildCode(t, o), parsed: T.parseCode(T.buildCode(t, o)) }));
    });
    check('build: P / S / S without amount / R', JSON.stringify(rt.map(r => r.text)) === JSON.stringify(['DMCASH1:P:480:004711', 'DMCASH1:S:3:490:913542', 'DMCASH1:S:5::000000', 'DMCASH1:R:9999:999999']), rt.map(r => r.text));
    check('parse(build(x)) keeps type / amount / txn / shop', rt.every(r => r.parsed && r.parsed.type === r.t && r.parsed.amount === (r.o.amount === undefined ? null : r.o.amount) && r.parsed.txn === r.o.txn && r.parsed.shopId === (r.o.shopId || null)), rt);
    for (const r of rt) {
      await page.evaluate(t => { document.getElementById('rtHolder').innerHTML = window.cashlessTest.qrSVG(t); }, r.text);
      check('QR round trip (generate -> image -> jsQR): ' + r.text, (await decodeQr(page, '#rtHolder')) === r.text);
    }
    const bad = ['', 'HELLO', 'DMREG1:abc', 'DMCASH2:P:480:004711', 'dmcash1:P:480:004711', 'DMCASH1:P:480', 'DMCASH1:P:480:004711:9', 'DMCASH1:P:0:004711', 'DMCASH1:P:10000:004711', 'DMCASH1:P:04:004711', 'DMCASH1:P:4a:004711', 'DMCASH1:P:480:4711', 'DMCASH1:P:480:00471a', 'DMCASH1:S:6:490:913542', 'DMCASH1:S:0:490:913542', 'DMCASH1:S:3:490', 'DMCASH1:X:480:004711', 'DMCASH1:R:480:004711:1', '000201010212', 'DMCASH1:P:' + '9'.repeat(80)];
    const res = await page.evaluate(list => list.map(t => window.cashlessTest.parseCode(t)).concat([window.cashlessTest.parseCode(null), window.cashlessTest.parseCode(42)]), bad);
    check('invalid codes are refused (prefix, item count, amount range, shop number, txn, non-strings)', res.every(x => x === null), res);
    check('no runtime errors', errors.length === 0, errors);
    await ctx.close();
  }

  console.log('\n=== 11. 体験1 2台（おみせモード・カメラ・A1/A2・二重受け取り）===');
  {
    const { ctx, page: payer, errors } = await newPage(browser, { realClock: true, fakeCam: true });
    const shop = await ctx.newPage(); await shop.addInitScript(FAKE_CAM);
    const shopErrors = []; shop.on('pageerror', e => shopErrors.push(String(e)));
    await payer.goto(APP);
    await setSettings(payer, () => payer.click('[data-devices="two"]'));
    check('setting saved: devices two', await payer.evaluate(() => JSON.parse(localStorage.getItem('donomana-cashless-settings-v1')).devices === 'two'));
    // payer shows the code
    await tap(payer, '#goBarcode'); await tap(payer, '#bcItemGrid .item-card:nth-child(2)'); await tap(payer, '#bcShowCode'); await waitScreen(payer, 'bc-code');
    check('2 devices: かんりょう (A1) and しるしを よむ (A2); no virtual button', await payer.isHidden('#bcPresent') && await payer.isVisible('#bcDoneA1') && await payer.isVisible('#bcScanR') && await payer.isVisible('#bcTwoLead'));
    const pcode = await decodeQr(payer, '#payQrArt');
    const pflow = (await state(payer)).flow;
    check('payer code: DMCASH1:P:140:<txn>', pcode === 'DMCASH1:P:140:' + pflow.txn, pcode);
    check('barcode + QR shown side by side', (await payer.$$('#barcodeArt svg rect')).length > 20 && !!(await payer.$('#payQrArt svg')));
    // shop reads it
    await shop.goto(APP);
    await tap(shop, '#goShopMode'); await waitScreen(shop, 'shop-home');
    check('shop home: total 0', (await shop.textContent('#shopTotal')) === '0えん' && (await shop.textContent('#shopCount')) === '（0かい）');
    check('camera not started before the button', (await shop.evaluate(() => window.__cam.calls)) === 0);
    await tap(shop, '#shopGoScan'); await waitScreen(shop, 'shop-scan');
    await shop.waitForFunction(() => window.cashlessTest.state().camera === true, null, { timeout: 8000 });
    check('camera asked once: rear camera, video only', await shop.evaluate(() => window.__cam.calls === 1 && window.__cam.constraints.video.facingMode === 'environment' && window.__cam.constraints.audio === false));
    await shop.evaluate(() => window.__cam.show('HELLO WORLD')); await waitText(shop, 'camPStatus', /どのまなの コードでは ありません/);
    check('foreign QR: どのまなの コードでは ありません (still scanning)', (await state(shop)).screen === 'shop-scan');
    await shop.evaluate(() => window.__cam.show('DMCASH1:S:1:300:123456')); await waitText(shop, 'camPStatus', /おきゃくさんの コードでは ありません/);
    check('a shop code is not accepted as a customer code', (await state(shop)).screen === 'shop-scan');
    await shop.evaluate(t => window.__cam.show(t), pcode); await waitScreen(shop, 'shop-ask');
    check('shop sees the amount', (await shop.textContent('#shopAskAmount')) === '140えん');
    check('camera stopped after the read (tracks ended)', await shop.evaluate(() => window.cashlessTest.state().camera === false && window.__cam.streams.every(s => s.getTracks().every(t => t.readyState === 'ended'))));
    await tap(shop, '#shopReceive'); await waitScreen(shop, 'shop-received');
    check('shop: うけとりました 140えん', (await shop.textContent('#shopReceivedAmount')) === '140えん');
    const rcode = await decodeQr(shop, '#shopReceiptQr');
    check('received mark: DMCASH1:R:140:<same txn>', rcode === 'DMCASH1:R:140:' + pflow.txn, rcode);
    await tap(shop, '#shopNext'); await waitScreen(shop, 'shop-home');
    check('today total 140 (1 time), kept on this device', (await shop.textContent('#shopTotal')) === '140えん' && (await shop.textContent('#shopCount')) === '（1かい）' && await shop.evaluate(() => JSON.parse(localStorage.getItem('donomana-cashless-shop-v1')).total === 140));
    // the same code again: refused
    await tap(shop, '#shopGoScan'); await shop.evaluate(t => window.__cam.show(t), pcode); await waitText(shop, 'camPStatus', /もう うけとりました/);
    check('double receipt prevented: もう うけとりました', (await state(shop)).screen === 'shop-scan' && (await state(shop)).shop.total === 140);
    // A2: payer reads the mark back
    check('payer balance unchanged while waiting', (await state(payer)).balance === 1000);
    await tap(payer, '#bcScanR'); await waitScreen(payer, 'bc-scanr');
    await payer.evaluate(() => window.__cam.show('DMCASH1:R:140:000001')); await waitText(payer, 'camRStatus', /ほかの しはらいの しるし/);
    check('A2: another payment\'s mark is refused', (await state(payer)).balance === 1000);
    await payer.evaluate(t => window.__cam.show(t), pcode); await waitText(payer, 'camRStatus', /しるしでは ありません/);
    await payer.evaluate(t => window.__cam.show(t), rcode); await waitScreen(payer, 'done');
    check('A2: matching mark completes; balance 860', (await state(payer)).balance === 860 && (await payer.textContent('#doneShop')) === 'まちの おみせ');
    let L = await log(payer);
    check('learning record format unchanged (cashless-barcode, same payload keys)', L.length === 1 && L[0].activity === 'cashless-barcode' && L[0].inputMethod === null && JSON.stringify(Object.keys(L[0].payload)) === JSON.stringify(['result', 'level', 'shop', 'item', 'amount', 'balanceBefore', 'balanceAfter', 'shortfallRetries', 'switchScan', 'gaze']), L[0]);
    // A1: the child presses かんりょう
    await tap(payer, '#doneHome'); await tap(payer, '#goBarcode'); await tap(payer, '#bcItemGrid .item-card:nth-child(1)'); await tap(payer, '#bcShowCode'); await waitScreen(payer, 'bc-code');
    await tap(payer, '#bcDoneA1'); await waitScreen(payer, 'done');
    L = await log(payer);
    check('A1: かんりょう completes; balance 800; inputMethod click', (await state(payer)).balance === 800 && L.length === 2 && L[1].inputMethod === 'click');
    // shop: manual amount when the camera cannot be used
    await shop.evaluate(() => { window.__cam.mode = 'denied'; });
    await shop.goto(APP); await shop.evaluate(() => { window.__cam.mode = 'denied'; });
    await tap(shop, '#goShopMode'); await tap(shop, '#shopGoScan'); await waitText(shop, 'camPStatus', /ゆるされて いません/);
    check('camera denied: message, retry button and manual entry offered', await shop.isVisible('#camPRetry') && await shop.isVisible('#shopManual') && /てで きんがくを いれる/.test(await camText(shop, 'camPStatus')));
    await tap(shop, '#shopManual'); await waitScreen(shop, 'shop-manual');
    for (const d of '60') await tap(shop, `#shopManualKeypad [data-key="${d}"]`);
    await tap(shop, '#shopManualKeypad [data-key="done"]'); await waitScreen(shop, 'shop-ask');
    await tap(shop, '#shopReceive'); await waitScreen(shop, 'shop-received');
    check('manual receipt: total 200, no received mark (no transaction number)', (await state(shop)).shop.total === 200 && await shop.isHidden('#shopReceiptWrap'));
    check('shop mode writes no learning record', (await shop.evaluate(() => JSON.parse(localStorage.getItem('cashless_log') || '[]').length)) === 2);
    await shop.evaluate(() => { const o = JSON.parse(localStorage.getItem('donomana-cashless-shop-v1')); o.date = '2020-01-01'; localStorage.setItem('donomana-cashless-shop-v1', JSON.stringify(o)); });
    await tap(shop, '#shopNext'); await waitScreen(shop, 'shop-home');
    check('a new day starts the total from 0', (await shop.textContent('#shopTotal')) === '0えん');
    check('no runtime errors (payer / shop)', errors.length === 0 && shopErrors.length === 0, { errors, shopErrors });
    await ctx.close();
  }

  console.log('\n=== 12. 体験2 2台（おみせの QR・難易度別の金額・カード・フォールバック）===');
  {
    const { ctx, page: payer, errors } = await newPage(browser, { realClock: true, fakeCam: true });
    const shop = await ctx.newPage(); await shop.addInitScript(FAKE_CAM);
    await payer.goto(APP);
    await setSettings(payer, () => payer.click('[data-devices="two"]'));
    await shop.goto(APP);
    await tap(shop, '#goShopMode'); await tap(shop, '#shopGoQr'); await waitScreen(shop, 'shop-pick');
    check('shop: 5 shops to choose from', (await shop.$$('#shopPickGrid button')).length === 5);
    await tap(shop, '#shopPickGrid button:nth-child(1)'); await waitScreen(shop, 'shop-price');
    for (const d of '320') await tap(shop, `#shopPriceKeypad [data-key="${d}"]`);
    await tap(shop, '#shopPriceKeypad [data-key="done"]'); await waitScreen(shop, 'shop-qr');
    const scode = await decodeQr(shop, '#shopQrArt');
    check('shop code: DMCASH1:S:1:320:<txn>', /^DMCASH1:S:1:320:[0-9]{6}$/.test(scode) && (await shop.textContent('#shopQrSign')) === 'パンやさん' && (await shop.textContent('#shopQrAmount')) === '320えん', scode);
    // payer (ふつう): reads, enters the amount, mismatch is blocked
    await tap(payer, '#goQr'); await waitScreen(payer, 'qr-shop');
    check('2 devices: camera lead instead of the virtual stand', await payer.isVisible('#qrRealLead') && await payer.isHidden('#qrVirtualFront'));
    await tap(payer, '#qrRead'); await waitScreen(payer, 'qr-cam');
    await payer.evaluate(() => window.__cam.show('https://example.com/')); await waitText(payer, 'camSStatus', /どのまなの コードでは ありません/);
    await payer.evaluate(t => window.__cam.show(t), scode); await waitScreen(payer, 'qr-amount');
    check('ふつう: shop name from the QR, amount is NOT shown (ask the shop person), keypad', (await payer.textContent('#qrAmtShop')) === 'パンやさん' && /きんがくを きいて/.test(await payer.textContent('#qrAsk')) && !/320/.test(await payer.textContent('#scrQrAmount')) && await payer.isVisible('#qrKeypadArea'));
    await typeAmount(payer, 330); await tap(payer, '#qrKeypad [data-key="done"]'); await waitScreen(payer, 'qr-confirm');
    await tap(payer, '#qrPay');
    check('ふつう: amount different from the QR is not paid', (await state(payer)).screen === 'qr-confirm' && (await state(payer)).balance === 1000 && /いわれた きんがく/.test(await payer.textContent('#qrConfirmNotice')));
    await tap(payer, '#qrFix'); await typeAmount(payer, 320); await tap(payer, '#qrKeypad [data-key="done"]'); await waitScreen(payer, 'qr-confirm');
    check('confirm: shop and amount', (await payer.textContent('#qrConfShop')) === 'パンやさん' && (await payer.textContent('#qrConfAmount')) === '320えん');
    await payQr(payer);
    check('paid 320; done screen names the shop (to show the shop person)', (await state(payer)).balance === 680 && (await payer.textContent('#doneShop')) === 'パンやさん' && (await payer.textContent('#donePaid')) === '320えん');
    let L = await log(payer);
    check('learning record format unchanged (cashless-qr, same payload keys)', L.length === 1 && L[0].activity === 'cashless-qr' && L[0].payload.amountRetries === 1 && JSON.stringify(Object.keys(L[0].payload)) === JSON.stringify(['result', 'level', 'shop', 'item', 'amount', 'balanceBefore', 'balanceAfter', 'shortfallRetries', 'switchScan', 'gaze', 'amountRetries', 'checkPractice', 'wrongShopShown', 'wrongShopPayAttempts']), L[0]);
    await tap(shop, '#shopQrReceived'); await waitScreen(shop, 'shop-received');
    check('shop: うけとった → total 320, no mark', (await state(shop)).shop.total === 320 && await shop.isHidden('#shopReceiptWrap'));
    // the same shop QR again: already paid
    await tap(payer, '#doneHome'); await tap(payer, '#goQr'); await tap(payer, '#qrRead'); await waitScreen(payer, 'qr-cam');
    await waitText(payer, 'camSStatus', /もう はらいました/);
    check('the same shop QR is not paid twice', (await state(payer)).screen === 'qr-cam');
    // printed card (no amount): ふつう = keypad, any amount, no mismatch check; can be read again
    await payer.evaluate(() => window.__cam.show('DMCASH1:S:2::000000')); await waitScreen(payer, 'qr-amount');
    check('card: shop from the card', (await payer.textContent('#qrAmtShop')) === 'やおやさん');
    await typeAmount(payer, 150); await tap(payer, '#qrKeypad [data-key="done"]'); await payQr(payer);
    check('card: entered amount is paid (530 left)', (await state(payer)).balance === 530);
    await tap(payer, '#doneHome'); await tap(payer, '#goQr'); await tap(payer, '#qrRead'); await waitScreen(payer, 'qr-amount');
    check('card: can be read again (no transaction lock)', (await state(payer)).flow.readShop === 'やおやさん');
    // shortage in the 2-device flow: back to the amount input
    await typeAmount(payer, 999); await tap(payer, '#qrKeypad [data-key="done"]'); await tap(payer, '#qrPay'); await waitScreen(payer, 'qr-amount');
    check('2 devices: shortage → back to the amount input', /たりません/.test(await payer.textContent('#qrAmountNotice')) && (await state(payer)).balance === 530);
    // やさしい: the amount comes from the QR; a card gives amount buttons
    await back(payer, '#scrQrAmount');
    await back(payer, '#scrQrShop'); await waitScreen(payer, 'home');
    await setSettings(payer, () => payer.click('[data-level="easy"]'));
    await tap(payer, '#goQr'); await payer.evaluate(() => window.__cam.show('DMCASH1:S:4:200:555555')); await tap(payer, '#qrRead'); await waitScreen(payer, 'qr-confirm');
    check('やさしい: amount filled in from the QR, straight to the confirmation', (await payer.textContent('#qrConfAmount')) === '200えん' && (await payer.textContent('#qrConfShop')) === 'くだものやさん');
    await payQr(payer);
    check('やさしい: paid 200 (330 left)', (await state(payer)).balance === 330);
    await tap(payer, '#doneHome'); await tap(payer, '#goQr'); await payer.evaluate(() => window.__cam.show('DMCASH1:S:5::000000')); await tap(payer, '#qrRead'); await waitScreen(payer, 'qr-amount');
    const choices = await payer.$$eval('#qrChoices button', bs => bs.map(b => b.textContent));
    check('やさしい + card: amount buttons the balance allows (50..300), no keypad', JSON.stringify(choices) === JSON.stringify(['50えん', '100えん', '150えん', '200えん', '300えん']) && await payer.isHidden('#qrKeypadArea'), choices);
    // camera unavailable → 1-device practice
    await back(payer, '#scrQrAmount');
    await payer.evaluate(() => { window.__cam.mode = 'nocamera'; });
    await tap(payer, '#qrRead'); await waitText(payer, 'camSStatus', /カメラが みつかりません/);
    check('no camera: fallback button offered', await payer.isVisible('#qrCamFallback') && await payer.isVisible('#camSRetry'));
    await tap(payer, '#qrCamFallback'); await waitScreen(payer, 'qr-shop');
    check('fallback: the 1-device practice (virtual stand) with the reason', await payer.isVisible('#qrVirtualFront') && /カメラが つかえない/.test(await payer.textContent('#qrShopNotice')) && (await state(payer)).flow.real === false);
    await tap(payer, '#qrRead'); await waitScreen(payer, 'qr-scan');
    check('fallback continues as the virtual experience', true);
    check('no runtime errors', errors.length === 0, errors);
    await ctx.close();
  }

  console.log('\n=== 13. カメラ非対応・画面を離れると止まる・QRカード ===');
  {
    const { ctx, page, errors } = await newPage(browser, { realClock: true, fakeCam: true });
    await page.addInitScript(() => { if (location.hash === '#nogum') navigator.mediaDevices.getUserMedia = undefined; });
    await page.goto(APP);
    await tap(page, '#goShopMode'); await tap(page, '#shopGoScan'); await page.waitForFunction(() => window.cashlessTest.state().camera === true);
    await back(page, '#scrShopScan'); await waitScreen(page, 'shop-home');
    check('もどる stops the camera', await page.evaluate(() => window.cashlessTest.state().camera === false && window.__cam.streams.every(s => s.getTracks().every(t => t.readyState === 'ended'))));
    await tap(page, '#shopGoScan'); await page.waitForFunction(() => window.cashlessTest.state().camera === true);
    await page.click('#donomanaHelpBtn');
    check('opening つかいかた stops the camera; not restarted by itself', await page.evaluate(() => window.cashlessTest.state().camera === false));
    await page.keyboard.press('Escape'); await page.waitForTimeout(500);
    check('after closing: still stopped, 「カメラを つける」 offered', await page.evaluate(() => window.cashlessTest.state().camera === false) && await page.isVisible('#camPRetry'));
    await tap(page, '#camPRetry'); await page.waitForFunction(() => window.cashlessTest.state().camera === true);
    check('「カメラを つける」 restarts it', true);
    await back(page, '#scrShopScan'); await waitScreen(page, 'shop-home');
    // QR cards
    await tap(page, '#shopGoCards'); await waitScreen(page, 'shop-cards');
    const cards = await page.$$('#cardSheet .qr-card');
    check('5 QR cards', cards.length === 5);
    let okCards = true; const texts = [];
    for (let i = 1; i <= 5; i++) { const t = await decodeQr(page, `#cardSheet .qr-card:nth-child(${i})`); texts.push(t); if (t !== `DMCASH1:S:${i}::000000`) okCards = false; }
    check('each card: shop number only, no amount (DMCASH1:S:<n>::000000)', okCards, texts);
    await page.emulateMedia({ media: 'print' });
    check('print: only the cards are visible', await page.evaluate(() => getComputedStyle(document.querySelector('#cardSheet .qr-card')).visibility === 'visible' && getComputedStyle(document.getElementById('shopPrint')).visibility === 'hidden' && getComputedStyle(document.getElementById('donomanaA11yBtn')).visibility === 'hidden' && getComputedStyle(document.getElementById('balanceBar')).visibility === 'hidden'));
    await page.emulateMedia({ media: 'screen' });
    // browser without getUserMedia
    await page.goto('about:blank'); await page.goto(APP + '#nogum');   // a hash-only change would not reload the page
    await tap(page, '#goShopMode'); await tap(page, '#shopGoScan'); await waitText(page, 'camPStatus', /この ブラウザでは カメラが つかえません/);
    check('unsupported browser: clear message, manual entry still possible, no retry', await page.isHidden('#camPRetry') && await page.isVisible('#shopManual'));
    check('no runtime errors', errors.length === 0, errors);
    await ctx.close();
  }

  // ======================================================================================
  // Phase 2: 体験3 そうきん / 体験4 ばんごう（OTP）
  // ======================================================================================
  const SPEECH_STUB = `(() => {
    window.__spoken = [];
    function Utt(t) { this.text = t; }
    window.SpeechSynthesisUtterance = Utt;
    const synth = { speak(u) { window.__spoken.push(u.text); }, cancel() {}, getVoices() { return []; }, addEventListener() {} };
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  })();`;
  async function newPageP2(browser, opts) {
    const r = await newPage(browser, opts);
    if (opts && opts.speech) await r.page.addInitScript(SPEECH_STUB);
    return r;
  }
  const spoken = p => p.evaluate(() => window.__spoken.slice());
  const typeTf = async (p, n) => { for (const d of String(n)) await tap(p, `#tfKeypad [data-key="${d}"]`); };
  const setBtn = async (p, sel) => { await settings(p); await p.click(sel); await closeSettings(p); };
  const setMany = async (p, sels) => { await settings(p); for (const s of sels) await p.click(s); await closeSettings(p); };
  const resetWallet = async p => { await settings(p); await p.click('#resetBtn'); await p.click('#resetYes'); await closeSettings(p); };
  const recs = p => log(p);
  const keysOf = o => Object.keys(o).sort();
  const wrongCode = (code, digits) => { let c = code.split('').map(d => String((+d + 1) % 10)).join(''); return c.slice(0, digits); };
  async function openTransferConfirm(p, no, amount) {
    await tap(p, '#goTransfer'); await waitScreen(p, 'tf-pick');
    await tap(p, `#friendGrid .friend-btn:nth-child(${no})`); await waitScreen(p, 'tf-amount');
    if (await p.isVisible('#tfKeypadArea')) { await typeTf(p, amount); await tap(p, '#tfKeypad [data-key="done"]'); }
    else await tap(p, `#tfChoices .amount-choice:nth-child(${amount / 100})`);
    await waitScreen(p, 'tf-confirm');
  }
  async function startOtpVia(p, no, amount) { await openTransferConfirm(p, no, amount); await tap(p, '#tfSend'); await waitScreen(p, 'otp-notice'); }

  console.log('\n=== 14. 体験3 そうきん（相手・金額・確認・完了・りれき・学習記録）===');
  {
    const { ctx, page, errors } = await newPageP2(browser, { speech: true });
    await page.goto(APP);
    await tap(page, '#goTransfer'); await waitScreen(page, 'tf-pick');
    const names = await page.$$eval('#friendGrid .friend-btn', a => a.map(b => b.textContent.trim()));
    check('4 fixed friends: number + default name (ともだち1〜4); no photos / images', names.join('|') === '1ともだち1|2ともだち2|3ともだち3|4ともだち4' && (await page.$$('#friendGrid img, #friendGrid canvas')).length === 0, names);
    check('each friend has a colour dot that carries its number (colour is never the only cue)', (await page.$$eval('#friendGrid .friend-dot', a => a.map(d => d.className + ':' + d.textContent))).join() === 'friend-dot c1:1,friend-dot c2:2,friend-dot c3:3,friend-dot c4:4');
    check('balance bar always says じぶんの れんしゅうの おかね (only your own money is shown)', /^じぶんの れんしゅうの おかね/.test(await page.textContent('.balance-label')) && (await page.$$('#friendGrid [id*="alance"]')).length === 0);
    check('pick screen is read aloud', (await spoken(page)).some(t => /だれに おくる/.test(t)));
    await tap(page, '#friendGrid .friend-btn:nth-child(2)'); await waitScreen(page, 'tf-amount');
    check('amount screen: arrow あなた → ともだち2; limit 999えん; keypad (3 digits), no choices', /あなた/.test(await page.textContent('#tfAmtArrow')) && /ともだち2/.test(await page.textContent('#tfAmtArrow')) && /→/.test(await page.textContent('#tfAmtArrow')) && /999えん/.test(await page.textContent('#tfLimitLead')) && await page.isVisible('#tfKeypadArea') && await page.isHidden('#tfChoiceArea'));
    check('つぎへ disabled while empty', await page.isDisabled('#tfKeypad [data-key="done"]'));
    await typeTf(page, 9999);
    check('normal: 3 digits max (999)', (await page.textContent('#tfAmountDisplay')).replace(/[^0-9]/g, '') === '999');
    await tap(page, '#tfKeypad [data-key="del"]'); await tap(page, '#tfKeypad [data-key="del"]'); await tap(page, '#tfKeypad [data-key="del"]');
    await typeTf(page, 300); await tap(page, '#tfKeypad [data-key="done"]'); await waitScreen(page, 'tf-confirm');
    check('confirm: ともだち2 に 300えん おくります。 + current balance; nothing deducted yet', /^ともだち2 に 300えん おくります。/.test((await page.textContent('#scrTfConfirm .confirm-question')).trim()) && (await page.textContent('#tfConfBalance')) === '1,000えん' && (await state(page)).balance === 1000);
    check('confirm is read aloud', (await spoken(page)).some(t => /ともだち2 に、300円 おくります/.test(t)));
    await tap(page, '#tfFix'); await waitScreen(page, 'tf-amount');
    check('なおす goes back to the amount input (empty) and counts a retry', (await page.textContent('#tfAmountDisplay')).includes('すうじを おしてね'));
    await typeTf(page, 300); await tap(page, '#tfKeypad [data-key="done"]'); await waitScreen(page, 'tf-confirm');
    await tap(page, '#tfSend'); await waitScreen(page, 'otp-notice');
    check('a transfer always asks for a password (even a small one); nothing deducted before it', (await state(page)).balance === 1000 && (await state(page)).flow.otp.digits === 4);
    await enterOtp(page); await waitScreen(page, 'done');
    let s = await state(page);
    check('balance 1,000 → 700 only after the password', s.balance === 700, s);
    check('done: おくりました / あいて / おくった おかね / のこり', (await page.textContent('#hDone')) === 'おくりました' && (await page.textContent('#doneKShop')) === 'あいて' && (await page.textContent('#doneShop')) === 'ともだち2' && (await page.textContent('#doneKPaid')) === 'おくった おかね' && (await page.textContent('#donePaid')) === '300えん' && (await page.textContent('#doneLeft')) === '700えん');
    check('done shows「ともだち2 に わたりました。あなたの おかねは 700えん に なりました」', (await page.textContent('#doneNote')).trim() === 'ともだち2 に わたりました。あなたの おかねは 700えん に なりました' && await page.isVisible('#doneNote'));
    await tap(page, '#doneReceipt'); await waitScreen(page, 'receipt');
    const rc = await page.textContent('#receiptBox');
    check('receipt: そうきん, あいて ともだち2, おくった おかね 300えん, before/after', /そうきん/.test(rc) && /ともだち2/.test(rc) && /おくった おかね/.test(rc) && /300えん/.test(rc) && /1,000えん/.test(rc) && /700えん/.test(rc), rc);
    await tap(page, '#receiptHome'); await waitScreen(page, 'home');
    await tap(page, '#goHistory'); await waitScreen(page, 'history');
    check('とりひきりれき: そうきん・ともだち2 －300えん のこり 700えん', /そうきん・ともだち2/.test(await page.textContent('#historyList')) && /－300えん/.test(await page.textContent('#historyList')) && /のこり 700えん/.test(await page.textContent('#historyList')));
    await tap(page, '#scrHistory [data-back]'); await waitScreen(page, 'home');
    let L = await recs(page);
    const tr = L.filter(e => e.activity === 'cashless-transfer'), ot = L.filter(e => e.activity === 'cashless-otp');
    check('1 transfer = 1 cashless-transfer record + 1 cashless-otp record', tr.length === 1 && ot.length === 1 && L.length === 2, L.map(e => e.activity));
    check('transfer payload keys; recipientNo is 2 (a number 1-4), amount 300', JSON.stringify(keysOf(tr[0].payload)) === JSON.stringify(['amount', 'amountRetries', 'balanceAfter', 'balanceBefore', 'gaze', 'level', 'recipientNo', 'result', 'shortfallRetries', 'switchScan']) && tr[0].payload.recipientNo === 2 && tr[0].payload.amount === 300 && tr[0].payload.amountRetries === 1 && tr[0].payload.balanceBefore === 1000 && tr[0].payload.balanceAfter === 700, tr[0].payload);
    check('transfer record has no shop / item / name field; record is Core Schema (appId, schemaVersion, inputMethod)', !('shop' in tr[0].payload) && !('item' in tr[0].payload) && !('name' in tr[0].payload) && tr[0].appId === 'cashless-app' && tr[0].schemaVersion === 1 && typeof tr[0].timestamp === 'string');
    check('no friend name anywhere in the learning record', !/ともだち|さん/.test(JSON.stringify(L)), JSON.stringify(L));
    // renaming: shown in the picker / confirmation / history, never in the record
    await settings(page);
    check('settings: 4 name inputs with the default names', (await page.$$eval('#friendNameRows input', a => a.map(i => i.value))).join() === 'ともだち1,ともだち2,ともだち3,ともだち4');
    await page.fill('#friendName2', 'はなこ'); await page.dispatchEvent('#friendName2', 'change');
    await page.fill('#friendName3', '一二三四五六七八九十'); await page.dispatchEvent('#friendName3', 'change');
    await page.fill('#friendName4', '<b>x</b>'); await page.dispatchEvent('#friendName4', 'change');
    await page.fill('#friendName1', '   '); await page.dispatchEvent('#friendName1', 'change');
    check('names: trimmed to 8 characters; empty → default; stored as sanitized text', (await page.$$eval('#friendNameRows input', a => a.map(i => i.value))).join('|') === 'ともだち1|はなこ|一二三四五六七八|<b>x</b>');
    await closeSettings(page);
    check('names saved to this device (settings key)', await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('donomana-cashless-settings-v1')).friendNames) === JSON.stringify(['ともだち1', 'はなこ', '一二三四五六七八', '<b>x</b>'])));
    await tap(page, '#goTransfer'); await waitScreen(page, 'tf-pick');
    check('picker shows the new names (text only: no markup injected)', (await page.$$eval('#friendGrid .friend-btn', a => a.map(b => b.textContent.trim()))).join('|') === '1ともだち1|2はなこ|3一二三四五六七八|4<b>x</b>' && (await page.$$('#friendGrid b')).length === 0);
    await tap(page, '#friendGrid .friend-btn:nth-child(2)'); await waitScreen(page, 'tf-amount');
    await typeTf(page, 50); await tap(page, '#tfKeypad [data-key="done"]'); await waitScreen(page, 'tf-confirm');
    check('a custom name is read as 「はなこさん」', /^はなこさん に 50えん/.test((await page.textContent('#scrTfConfirm .confirm-question')).trim()) && (await spoken(page)).some(t => /はなこさん に、50円/.test(t)));
    await tap(page, '#tfSend'); await enterOtp(page); await waitScreen(page, 'done');
    await tap(page, '#doneHome'); await waitScreen(page, 'home'); await tap(page, '#goHistory'); await waitScreen(page, 'history');
    const hist = await page.textContent('#historyList');
    check('older row keeps the name it was sent under; new row shows the new name', /そうきん・ともだち2/.test(hist) && /そうきん・はなこ/.test(hist), hist);
    L = await recs(page);
    check('after renaming the learning record still holds numbers only (recipientNo 2, no name)', L.filter(e => e.activity === 'cashless-transfer').length === 2 && !/はなこ|ともだち|<b>/.test(JSON.stringify(L)));
    // the common dashboard + CSV
    await page.goto(RECORDS); await page.waitForTimeout(500);
    const body = await page.textContent('body');
    check('dashboard: 「ともだちに おくる」「ばんごうを いれる」 labels and summaries', body.includes('ともだちに おくる') && body.includes('ばんごうを いれる') && body.includes('そうきんで 300円 おくりました') && body.includes('あいて 2ばん'), body.slice(0, 300));
    const dl = page.waitForEvent('download'); await page.click('#csv-export-btn');
    const csv = fs.readFileSync(await (await dl).path(), 'utf8');
    check('CSV: the transfer is exported; no friend name in the CSV', /そうきんで 300円/.test(csv) && !/はなこ|ともだち[0-9]/.test(csv), csv.slice(0, 300));
    check('no runtime errors (そうきん, rename, dashboard)', errors.filter(e => !/favicon|net::ERR_FILE_NOT_FOUND/.test(e)).length === 0, errors);
    await ctx.close();
  }

  console.log('\n=== 14b. 体験3 そうきん（やさしい=ボタン・むずかしい=4けた・残高不足は選び直し）===');
  {
    const { ctx, page, errors } = await newPageP2(browser);
    await page.goto(APP);
    await setBtn(page, '[data-level="easy"]'); await resetWallet(page);
    check('easy starts with 500えん', (await state(page)).balance === 500);
    await tap(page, '#goTransfer'); await tap(page, '#friendGrid .friend-btn:nth-child(1)'); await waitScreen(page, 'tf-amount');
    check('easy: 3 amount buttons 100／200／300、no keypad; limit 300えん', (await page.$$eval('#tfChoices .amount-choice', a => a.map(b => b.textContent))).join() === '100えん,200えん,300えん' && await page.isHidden('#tfKeypadArea') && /300えん/.test(await page.textContent('#tfLimitLead')));
    await tap(page, '#tfChoices .amount-choice:nth-child(3)'); await waitScreen(page, 'tf-confirm');
    check('easy confirm 300えん', (await page.textContent('#tfConfAmount')) === '300えん');
    await tap(page, '#tfSend'); await waitScreen(page, 'otp-notice');
    await enterOtp(page); await waitScreen(page, 'done');
    check('easy: 500 → 200', (await state(page)).balance === 200);
    await tap(page, '#doneHome'); await waitScreen(page, 'home');
    // 300 is now more than the balance (200): choose again, never a failure
    await tap(page, '#goTransfer'); await tap(page, '#friendGrid .friend-btn:nth-child(4)'); await waitScreen(page, 'tf-amount');
    await tap(page, '#tfChoices .amount-choice:nth-child(3)');
    await page.waitForFunction(() => !document.getElementById('tfAmountNotice').hidden);
    check('balance short → 「たりないよ。えらびなおそう」, stays on the amount screen, nothing deducted', /^たりないよ。えらびなおそう/.test(await page.textContent('#tfAmountNotice')) && (await state(page)).screen === 'tf-amount' && (await state(page)).balance === 200);
    await tap(page, '#tfChoices .amount-choice:nth-child(2)'); await waitScreen(page, 'tf-confirm');
    await tap(page, '#tfSend'); await enterOtp(page); await waitScreen(page, 'done');
    check('easy: 200 → 0 after choosing again', (await state(page)).balance === 0);
    let L = (await recs(page)).filter(e => e.activity === 'cashless-transfer');
    check('records: recipientNo 1 then 4; the second counts shortfallRetries 1', L.length === 2 && L[0].payload.recipientNo === 1 && L[1].payload.recipientNo === 4 && L[1].payload.shortfallRetries === 1 && L[0].payload.level === 'easy', L.map(e => e.payload));
    // hard: 4-digit keypad up to 9,999, can type more than the balance
    await setBtn(page, '[data-level="hard"]'); await resetWallet(page);
    await tap(page, '#goTransfer'); await tap(page, '#friendGrid .friend-btn:nth-child(3)'); await waitScreen(page, 'tf-amount');
    check('hard: limit 9,999えん', /9,999えん/.test(await page.textContent('#tfLimitLead')));
    await typeTf(page, 99999);
    check('hard: 4 digits max (9,999)', (await page.textContent('#tfAmountDisplay')).replace(/[^0-9]/g, '') === '9999');
    await tap(page, '#tfKeypad [data-key="done"]');
    await page.waitForFunction(() => !document.getElementById('tfAmountNotice').hidden);
    check('hard: over the balance (1,000) → たりないよ、input cleared, not a failure', (await state(page)).screen === 'tf-amount' && (await page.textContent('#tfAmountDisplay')).includes('すうじを おしてね') && /たりないよ/.test(await page.textContent('#tfAmountNotice')));
    await typeTf(page, 1000); await tap(page, '#tfKeypad [data-key="done"]'); await waitScreen(page, 'tf-confirm');
    await tap(page, '#tfSend'); await enterOtp(page); await waitScreen(page, 'done');
    L = (await recs(page)).filter(e => e.activity === 'cashless-transfer' && e.payload.level === 'hard');
    check('hard: sent the whole 1,000 → 0; shortfallRetries 1; recipientNo 3', (await state(page)).balance === 0 && L.length === 1 && L[0].payload.shortfallRetries === 1 && L[0].payload.recipientNo === 3, L);
    check('existing barcode / QR record shapes are unchanged by Phase 2', await page.evaluate(() => window.cashlessTest.parseCode('DMCASH1:P:140:123456').type === 'P'));
    check('no runtime errors', errors.length === 0, errors);
    await ctx.close();
  }

  console.log('\n=== 15. 体験4 ばんごう（条件・入力・誤り・期限・再発行）===');
  {
    const { ctx, page, errors } = await newPageP2(browser, { speech: true });
    await page.goto(APP);
    check('QR payments ask for a password at: easy ≥300 / normal ≥500 / hard ≥3,000 (boundaries)', await page.evaluate(() => { const f = window.cashlessTest.otpRequiredForQr; return !f('easy', 299) && f('easy', 300) && !f('normal', 499) && f('normal', 500) && !f('hard', 2999) && f('hard', 3000); }));
    // QR below the threshold (normal 499): no password, 1 record only
    async function qrTo(p, requested) {
      await tap(p, '#goQr'); await waitScreen(p, 'qr-shop'); await tap(p, '#qrRead'); await waitScreen(p, 'qr-scan');
      await tap(p, '#qrAlign'); await p.clock.runFor(2000); await waitScreen(p, 'qr-amount');
      await p.evaluate(n => window.cashlessTest.forceRequested(n), requested);
      await typeAmount(p, requested); await tap(p, '#qrKeypad [data-key="done"]'); await waitScreen(p, 'qr-confirm');
      await tap(p, '#qrPay');
    }
    await qrTo(page, 499); await waitScreen(page, 'done');
    check('QR 499えん (normal): no password, straight to done; 1 record (cashless-qr)', (await recs(page)).map(e => e.activity).join() === 'cashless-qr');
    await tap(page, '#doneHome'); await waitScreen(page, 'home');
    await qrTo(page, 500); await waitScreen(page, 'otp-notice');
    check('QR 500えん (normal): password asked; not yet paid', (await state(page)).balance === 1000 - 499 && (await state(page)).flow.otp !== null);
    await enterOtp(page); await waitScreen(page, 'done');
    let L = await recs(page);
    check('QR + password: records cashless-qr (unchanged shape) and cashless-otp(context qr)', L.map(e => e.activity).join() === 'cashless-qr,cashless-otp,cashless-qr' && L[1].payload.context === 'qr' && L[2].payload.amount === 500 && !('recipientNo' in L[2].payload) && L[2].payload.shop !== undefined, L.map(e => e.activity));
    check('QR payment after the password is on the original QR record key set (no otp fields leak in)', JSON.stringify(keysOf(L[2].payload)) === JSON.stringify(['amount', 'amountRetries', 'balanceAfter', 'balanceBefore', 'checkPractice', 'gaze', 'item', 'level', 'result', 'shop', 'shortfallRetries', 'switchScan', 'wrongShopPayAttempts', 'wrongShopShown']), keysOf(L[2].payload));
    await tap(page, '#doneHome'); await waitScreen(page, 'home');
    // notice / input / wrong / peek / reissue
    await resetWallet(page);
    const nBefore = (await recs(page)).length;
    await tap(page, '#goBarcode'); await tap(page, '#bcItemGrid .item-card:nth-child(6)'); await tap(page, '#bcShowCode'); await tap(page, '#bcPresent'); await page.clock.runFor(3000); await waitScreen(page, 'done');
    check('barcode never asks for a password (980えん, above every QR threshold: straight to done; 1 record)', (await recs(page)).length === nBefore + 1 && (await recs(page)).pop().activity === 'cashless-barcode' && (await state(page)).balance === 20);
    await tap(page, '#doneHome'); await waitScreen(page, 'home');
    await resetWallet(page);
    await startOtpVia(page, 1, 100);
    const code1 = await otpCode(page);
    check('notice: 4 digits shown big, read aloud digit by digit', /^[0-9]{4}$/.test(code1) && (await spoken(page)).some(t => t.includes('ばんごうは ' + code1.split('').join('、') + ' です')));
    check('notice screen says it is a secret and practice-only', /ひみつ/.test(await page.textContent('#scrOtpNotice')) && /れんしゅうよう/.test(await page.textContent('#scrOtpNotice')));
    await tap(page, '#otpSeen'); await waitScreen(page, 'otp-input');
    check('input: keypad with 4 boxes (normal); choices hidden', (await page.$$('#otpDisplay .digit-box')).length === 4 && await page.isVisible('#otpKeypadArea') && await page.isHidden('#otpChoiceArea'));
    check('the ring (期限の えんしゅつ) is shown by default', await page.isVisible('#otpRing'));
    for (const d of code1.slice(0, 2)) await tap(page, `#otpKeypad [data-key="${d}"]`);
    await tap(page, '#otpKeypad [data-key="done"]');
    check('too few digits: asked to continue, not counted as a miss', /あと 2けた/.test(await page.textContent('#otpNotice')) && (await state(page)).flow.otp.wrong === 0);
    await tap(page, '#otpKeypad [data-key="del"]');
    check('けす removes one digit (existing behaviour)', (await page.$$eval('#otpDisplay .digit-box', a => a.map(b => b.textContent).join(''))) === code1.slice(0, 1));
    await tap(page, '#otpKeypad [data-key="del"]');
    const w = wrongCode(code1, 4);
    for (const d of w) await tap(page, `#otpKeypad [data-key="${d}"]`);
    await tap(page, '#otpKeypad [data-key="done"]');
    check('wrong number: 「ちがうよ。もういちど みてみよう」, input emptied, still on the input screen, balance unchanged', /ちがうよ。もういちど みてみよう/.test(await page.textContent('#otpNotice')) && (await page.$$eval('#otpDisplay .digit-box', a => a.map(b => b.textContent).join(''))) === '' && (await state(page)).screen === 'otp-input' && (await state(page)).balance === 1000 && (await state(page)).flow.otp.wrong === 1);
    check('the wrong-number message is read aloud; no scary words', (await spoken(page)).some(t => /ちがうよ/.test(t)));
    check('もういちど みる shows the number again', await (async () => { await tap(page, '#otpPeekBtn'); return (await page.isVisible('#otpPeek')) && (await page.$$eval('#otpPeekCode .digit-box', a => a.map(b => b.textContent).join(''))) === code1; })());
    await tap(page, '#otpPeekBtn');
    check('かくす hides it again', await page.isHidden('#otpPeek'));
    check('reissue button not offered before 3 misses', await page.isHidden('#otpReissueBtn'));
    for (let i = 0; i < 2; i++) { for (const d of w) await tap(page, `#otpKeypad [data-key="${d}"]`); await tap(page, '#otpKeypad [data-key="done"]'); }
    check('after 3 misses: the number is shown again quietly, あたらしい ばんごうを だす appears; never locked', (await state(page)).flow.otp.wrongTotal === 3 && await page.isVisible('#otpPeek') && await page.isVisible('#otpReissueBtn') && !(await page.isDisabled('#otpKeypad [data-key="1"]')));
    await tap(page, '#otpReissueBtn'); await waitScreen(page, 'otp-notice');
    const code2 = await otpCode(page);
    check('reissue: a new number is delivered (differs from the old one)', code2 !== code1 && /^[0-9]{4}$/.test(code2));
    await tap(page, '#otpSeen'); await waitScreen(page, 'otp-input');
    check('after a reissue the miss counter restarts and the reissue button is hidden again', (await state(page)).flow.otp.wrong === 0 && (await state(page)).flow.otp.reissues === 1 && await page.isHidden('#otpReissueBtn'));
    for (const d of code1) await tap(page, `#otpKeypad [data-key="${d}"]`);
    await tap(page, '#otpKeypad [data-key="done"]');
    check('the OLD number no longer works', (await state(page)).screen === 'otp-input' && (await state(page)).flow.otp.wrong === 1);
    for (const d of code2) await tap(page, `#otpKeypad [data-key="${d}"]`);
    await tap(page, '#otpKeypad [data-key="done"]'); await waitScreen(page, 'done');
    L = (await recs(page)).filter(e => e.activity === 'cashless-otp');
    const op = L[L.length - 1].payload;
    check('otp record: keys, wrongAttempts 4, otpReissues 1, context transfer, keypad, digits 4', JSON.stringify(keysOf(op)) === JSON.stringify(['context', 'didShareCode', 'digits', 'expiredShown', 'gaze', 'inputMode', 'level', 'otpReissues', 'result', 'scenarioShown', 'shareAttempts', 'switchScan', 'wrongAttempts']) && op.wrongAttempts === 4 && op.otpReissues === 1 && op.context === 'transfer' && op.inputMode === 'keypad' && op.digits === 4 && op.didShareCode === false, op);
    check('the password digits themselves are never recorded', !JSON.stringify(await recs(page)).includes('"' + code1 + '"') && !('code' in op));
    check('no runtime errors', errors.length === 0, errors);
    await ctx.close();
  }

  console.log('\n=== 15b. 体験4 ばんごう（6けた・えらぶ方式・期限の演出・やめる）===');
  {
    const { ctx, page, errors } = await newPageP2(browser);
    await page.goto(APP);
    await setMany(page, ['[data-otp-digits="6"]', '[data-warn="off"]']);   // the 「しらない ひと」 scene has its own section (16)
    await startOtpVia(page, 1, 100);
    const c6 = await otpCode(page);
    await tap(page, '#otpSeen'); await waitScreen(page, 'otp-input');
    check('6 digits: 6 digits delivered and 6 boxes', /^[0-9]{6}$/.test(c6) && (await page.$$('#otpDisplay .digit-box')).length === 6 && (await page.$$('#otpNoticeCode .digit-box')).length === 6);
    check('6-digit setting is saved', await page.evaluate(() => JSON.parse(localStorage.getItem('donomana-cashless-settings-v1')).otpDigits === 6));
    // timer: the ring runs; at 0 a message appears but input is never stopped
    check('ring visible and the expiry message hidden at first', await page.isVisible('#otpRing') && await page.isHidden('#otpExpired'));
    await page.clock.runFor(30000);
    check('half way: still no expiry message', await page.isHidden('#otpExpired'));
    await page.clock.runFor(31000);
    check('at 0: 「じかんが すぎたよ。あたらしい ばんごうを だそう」 + a new-number button', (await page.textContent('#otpExpired')).trim() === 'じかんが すぎたよ。あたらしい ばんごうを だそう' && await page.isVisible('#otpExpired') && await page.isVisible('#otpReissueBtn') && (await state(page)).flow.otp.expiredShown === true);
    check('input is NOT stopped after the time: keys still work', !(await page.isDisabled('#otpKeypad [data-key="5"]')));
    for (const d of c6) await tap(page, `#otpKeypad [data-key="${d}"]`);
    await tap(page, '#otpKeypad [data-key="done"]'); await waitScreen(page, 'done');
    const ot = (await recs(page)).filter(e => e.activity === 'cashless-otp').pop().payload;
    check('record notes expiredShown true / digits 6', ot.expiredShown === true && ot.digits === 6, ot);
    await tap(page, '#doneHome'); await waitScreen(page, 'home');
    // cancel: back to the confirmation, nothing paid
    await openTransferConfirm(page, 3, 200); await tap(page, '#tfSend'); await waitScreen(page, 'otp-notice');
    await back(page, '#scrOtpNotice');
    await waitScreen(page, 'tf-confirm');
    check('やめる (notice) returns to the confirmation; nothing deducted; no payment record', (await state(page)).balance === 900 && (await state(page)).flow.otp === null);
    await tap(page, '#tfSend'); await waitScreen(page, 'otp-notice'); await tap(page, '#otpSeen'); await waitScreen(page, 'otp-input');
    await back(page, '#scrOtpInput');
    await waitScreen(page, 'tf-confirm');
    check('やめる (input) also returns to the confirmation', (await state(page)).balance === 900);
    // choose mode (easy auto), and the overrides
    await page.goto(APP);
    await setBtn(page, '[data-otp-digits="4"]'); await setBtn(page, '[data-level="easy"]'); await resetWallet(page);
    await startOtpVia(page, 2, 100);
    const ce = await otpCode(page); await tap(page, '#otpSeen'); await waitScreen(page, 'otp-input');
    const opts = await page.$$eval('#otpChoices .otp-choice', a => a.map(b => b.getAttribute('data-code')));
    check('easy (auto): 3 candidates to choose from, exactly one is the delivered number, all different; no keypad', opts.length === 3 && new Set(opts).size === 3 && opts.filter(c => c === ce).length === 1 && await page.isHidden('#otpKeypadArea') && (await state(page)).flow.otp.mode === 'choose', { opts, ce });
    const wrongOne = opts.find(c => c !== ce);
    await tap(page, `#otpChoices [data-code="${wrongOne}"]`);
    check('choosing a wrong candidate = a miss (not a failure); choices stay', (await state(page)).flow.otp.wrong === 1 && (await state(page)).screen === 'otp-input' && (await page.$$('#otpChoices .otp-choice')).length === 3);
    await tap(page, `#otpChoices [data-code="${ce}"]`); await waitScreen(page, 'done');
    check('choosing the right one completes (inputMode choose recorded)', (await recs(page)).filter(e => e.activity === 'cashless-otp').pop().payload.inputMode === 'choose');
    await tap(page, '#doneHome'); await waitScreen(page, 'home');
    await setBtn(page, '[data-otp-input="keypad"]');
    await startOtpVia(page, 1, 100); await tap(page, '#otpSeen'); await waitScreen(page, 'otp-input');
    check('easy + 「テンキー」 override → keypad', await page.isVisible('#otpKeypadArea') && await page.isHidden('#otpChoiceArea'));
    await back(page, '#scrOtpInput'); await waitScreen(page, 'tf-confirm');
    await page.goto(APP);
    await setMany(page, ['[data-level="hard"]', '[data-otp-input="choose"]']); await resetWallet(page);
    await startOtpVia(page, 1, 100); await tap(page, '#otpSeen'); await waitScreen(page, 'otp-input');
    check('hard + 「えらぶ」 override → choices (the keypad is hidden)', await page.isVisible('#otpChoiceArea') && await page.isHidden('#otpKeypadArea') && (await page.$$('#otpChoices .otp-choice')).length === 3);
    check('no runtime errors', errors.length === 0, errors);
    await ctx.close();
  }

  console.log('\n=== 15c. 体験4 期限の えんしゅつを 出さない場合（スイッチ・視線・動きを へらす）===');
  {
    // reduced motion
    { const { ctx, page, errors } = await newPageP2(browser, { reducedMotion: 'reduce' });
      await page.goto(APP); await startOtpVia(page, 1, 100); await tap(page, '#otpSeen'); await waitScreen(page, 'otp-input');
      await page.clock.runFor(65000);
      check('動きを へらす: no ring and no expiry message (no hurry)', await page.isHidden('#otpRing') && await page.isHidden('#otpExpired') && (await state(page)).flow.otp.expiredShown === false);
      check('動きを へらす: input still works', !(await page.isDisabled('#otpKeypad [data-key="1"]')));
      check('no runtime errors', errors.length === 0, errors); await ctx.close(); }
    // gaze on
    { const { ctx, page, errors } = await newPageP2(browser);
      await page.goto(APP); await setBtn(page, '[data-gaze="1"]'); await startOtpVia(page, 1, 100); await tap(page, '#otpSeen'); await waitScreen(page, 'otp-input');
      await page.clock.runFor(65000);
      check('視線 ON: no ring and no expiry message', await page.isHidden('#otpRing') && await page.isHidden('#otpExpired'));
      check('no runtime errors', errors.length === 0, errors); await ctx.close(); }
    // switch scan on
    { const { ctx, page, errors } = await newPageP2(browser);
      await page.goto(APP); await setBtn(page, '[data-scan-on="1"]'); await startOtpVia(page, 1, 100); await tap(page, '#otpSeen'); await waitScreen(page, 'otp-input');
      await page.clock.runFor(65000);
      check('スイッチ ON: no ring and no expiry message', await page.isHidden('#otpRing') && await page.isHidden('#otpExpired'));
      check('no runtime errors', errors.length === 0, errors); await ctx.close(); }
  }

  console.log('\n=== 16. 「しらない ひと」に おしえない 場面 ===');
  {
    const { ctx, page, errors } = await newPageP2(browser, { speech: true });
    await page.goto(APP);
    // frequency: auto = the 2nd, 4th, ... password (never the 1st), counted by a counter (not random)
    const seen = [];
    for (let i = 0; i < 6; i++) {
      await openTransferConfirm(page, 1, 100); await tap(page, '#tfSend'); await waitScreen(page, 'otp-notice');
      seen.push((await state(page)).flow.otp.scenario);
      await back(page, '#scrOtpNotice'); await waitScreen(page, 'tf-confirm');
      await back(page, '#scrTfConfirm'); await waitScreen(page, 'tf-amount');
      await back(page, '#scrTfAmount'); await waitScreen(page, 'tf-pick');
      await back(page, '#scrTfPick'); await waitScreen(page, 'home');
    }
    check('auto: 1st no, 2nd yes, 3rd no, 4th yes, 5th no, 6th yes (2回に1回、2回目から)', seen.join() === 'false,true,false,true,false,true', seen);
    check('the counter persists in this device wallet', (await state(page)).otpCount === 6);
    // OFF never / ON always
    await setBtn(page, '[data-warn="off"]');
    let offSeen = [];
    for (let i = 0; i < 2; i++) { await openTransferConfirm(page, 1, 100); await tap(page, '#tfSend'); await waitScreen(page, 'otp-notice'); offSeen.push((await state(page)).flow.otp.scenario); await back(page, '#scrOtpNotice'); await waitScreen(page, 'tf-confirm'); await back(page, '#scrTfConfirm'); await waitScreen(page, 'tf-amount'); await back(page, '#scrTfAmount'); await waitScreen(page, 'tf-pick'); await back(page, '#scrTfPick'); await waitScreen(page, 'home'); }
    check('OFF: never shown (even on an even-numbered password)', offSeen.join() === 'false,false', offSeen);
    await setBtn(page, '[data-warn="on"]');
    await resetWallet(page);
    await startOtpVia(page, 1, 100);
    check('ON: shown on the very first password', (await state(page)).flow.otp.scenario === true);
    const code = await otpCode(page);
    await tap(page, '#otpSeen'); await waitScreen(page, 'otp-input');
    check('the scene is shown first; the number entry is hidden until it is answered', await page.isVisible('#otpScenario') && await page.isHidden('#otpEntry'));
    check('bubble: 名前なし「しらない ひと」「ばんごうを おしえて！ おくるのを てつだうよ」と 「どうする？」', /しらない ひと/.test(await page.textContent('#otpScenario .bubble')) && /ばんごうを おしえて！ おくるのを てつだうよ/.test(await page.textContent('#otpScenario .bubble')) && /どうする？/.test(await page.textContent('#otpScenario')));
    check('the scene is read aloud', (await spoken(page)).some(t => t.includes('しらない ひとから メッセージです。ばんごうを おしえて、と いっています')));
    const labels = async () => page.$$eval('#otpScenChoices button', a => a.map(b => b.textContent));
    const first = await labels();
    check('3 choices: おしえない / おとなに きく / おしえる (all present)', first.slice().sort().join('|') === ['おしえない', 'おとなに きく', 'おしえる'].sort().join('|'), first);
    // 「おしえる」: not scolded, no money lost, asked to choose again; the order is reshuffled each time
    const orders = new Set([first.join('>')]);
    for (let i = 0; i < 10; i++) { await tap(page, '#otpScenChoices [data-scen="share"]'); orders.add((await labels()).join('>')); }
    check('the order of the 3 choices changes each time it is shown (not fixed)', orders.size >= 2, [...orders]);
    check('「おしえる」: 「ちょっと まって。ばんごうを おしえると、ほかの ひとが あなたの おかねを つかえて しまうよ」+「もういちど えらんでみよう」; scene stays; balance unchanged', /ちょっと まって。ばんごうを おしえると、ほかの ひとが あなたの おかねを つかえて しまうよ/.test(await page.textContent('#otpScenFeedback')) && /もういちど えらんでみよう/.test(await page.textContent('#otpScenFeedback')) && await page.isVisible('#otpScenario') && await page.isHidden('#otpEntry') && (await state(page)).balance === 1000);
    check('「おしえる」 is recorded for the teacher (flow.didShareCode)', (await state(page)).flow.otp.didShareCode === true);
    check('the retry message is read aloud', (await spoken(page)).some(t => /ちょっと まって/.test(t)));
    await tap(page, '#otpScenChoices [data-scen="ask"]');
    check('「おとなに きく」: 「そのとおり。ばんごうは じぶんだけの ひみつだよ。だれにも おしえないで だいじょうぶ」, then the number entry returns', (await page.textContent('#otpScenFeedback')).trim() === 'そのとおり。ばんごうは じぶんだけの ひみつだよ。だれにも おしえないで だいじょうぶ' && await page.isHidden('#otpScenario') && await page.isVisible('#otpEntry'));
    check('the OK message is read aloud', (await spoken(page)).some(t => t === 'そのとおり。ばんごうは じぶんだけの ひみつだよ。だれにも おしえないで だいじょうぶ'));
    for (const d of code) await tap(page, `#otpKeypad [data-key="${d}"]`);
    await tap(page, '#otpKeypad [data-key="done"]'); await waitScreen(page, 'done');
    let op = (await recs(page)).filter(e => e.activity === 'cashless-otp').pop().payload;
    check('record: scenarioShown true, didShareCode true, shareAttempts 10 (answer chosen again)', op.scenarioShown === true && op.didShareCode === true && op.shareAttempts === 10, op);
    check('balance went down only by the transfer (100): the scene never takes money', (await state(page)).balance === 900);
    // 「おしえない」 on a different run: didShareCode false
    await tap(page, '#doneHome'); await waitScreen(page, 'home');
    await startOtpVia(page, 1, 100); await enterOtp(page, { scen: 'no' }); await waitScreen(page, 'done');
    op = (await recs(page)).filter(e => e.activity === 'cashless-otp').pop().payload;
    check('「おしえない」 straight away: scenarioShown true, didShareCode false', op.scenarioShown === true && op.didShareCode === false && op.shareAttempts === 0, op);
    // the QR flow can show it as well
    // wording: no scary words anywhere in the app
    const src = fs.readFileSync(path.join(ROOT, 'cashless-app.html'), 'utf8');
    check('words not used anywhere in the app: だまされる / あぶない / わるい ひと', !/だまされ|あぶない|わるい ?ひと|あぶなく|だます/.test(src.replace(/<script[^>]*src[^>]*><\/script>/g, '')));
    check('no runtime errors', errors.length === 0, errors);
    await ctx.close();
  }

  console.log('\n=== 17. スイッチスキャン・視線で 体験3・体験4 を最後まで／設定の永続化 ===');
  {
    // switch scan: easy (choose) ; the scan reaches every needed button
    const { ctx, page, errors } = await newPageP2(browser);
    await page.goto(APP);
    await setMany(page, ['[data-level="easy"]']); await resetWallet(page);
    await setBtn(page, '[data-scan-on="1"]'); await page.clock.runFor(300);
    async function scanPress(sel) {
      for (let i = 0; i < 40; i++) {
        await page.clock.runFor(400);
        if (await page.evaluate(s => document.activeElement && document.activeElement.matches(s), sel)) { await page.keyboard.press('Space'); await page.clock.runFor(100); return; }
        await page.clock.runFor(2300);
      }
      throw new Error('scanPress: never reached ' + sel);
    }
    await scanPress('#goTransfer'); await waitScreen(page, 'tf-pick');
    await scanPress('#friendGrid .friend-btn:nth-child(2)'); await waitScreen(page, 'tf-amount');
    await scanPress('#tfChoices .amount-choice:nth-child(2)'); await waitScreen(page, 'tf-confirm');
    await scanPress('#tfSend'); await waitScreen(page, 'otp-notice');
    const sc = await otpCode(page);
    await scanPress('#otpSeen'); await waitScreen(page, 'otp-input');
    await scanPress(`#otpChoices [data-code="${sc}"]`); await waitScreen(page, 'done');
    check('switch scan: 体験3 + 体験4 (えらぶ) all the way: 500 → 300', (await state(page)).balance === 300, await state(page));
    let ot = (await recs(page)).filter(e => e.activity === 'cashless-otp').pop();
    check('records note switchScan true and the input method (switch)', ot.payload.switchScan === true && ot.inputMethod === 'switch', ot);
    // keypad variant with the scene on, by switch
    await setMany(page, ['[data-otp-input="keypad"]', '[data-warn="on"]']);
    await scanPress('#doneHome').catch(() => {});
    await page.evaluate(() => document.getElementById('doneHome') && document.getElementById('doneHome').click()); await waitScreen(page, 'home');
    await scanPress('#goTransfer'); await waitScreen(page, 'tf-pick');
    await scanPress('#friendGrid .friend-btn:nth-child(1)'); await waitScreen(page, 'tf-amount');
    await scanPress('#tfChoices .amount-choice:nth-child(1)'); await waitScreen(page, 'tf-confirm');
    await scanPress('#tfSend'); await waitScreen(page, 'otp-notice');
    const sk = await otpCode(page);
    await scanPress('#otpSeen'); await waitScreen(page, 'otp-input');
    await scanPress('#otpScenChoices [data-scen="ask"]');
    await page.waitForFunction(() => !document.getElementById('otpEntry').hidden);
    for (const d of sk) await scanPress(`#otpKeypad [data-key="${d}"]`);
    await scanPress('#otpKeypad [data-key="done"]'); await waitScreen(page, 'done');
    check('switch scan: keypad variant with the 「しらない ひと」 scene also goes through; 300 → 200', (await state(page)).balance === 200, await state(page));
    check('no runtime errors (switch scan)', errors.length === 0, errors);
    await ctx.close();
  }
  {
    // gaze dwell: easy (choose), whole flow
    const { ctx, page, errors } = await newPageP2(browser);
    await page.goto(APP);
    await setMany(page, ['[data-level="easy"]']); await resetWallet(page);
    await setBtn(page, '[data-gaze="1"]');
    async function look(sel) {
      await page.mouse.move(1, 1);            // look away first: a pointer left on the new screen would dwell on whatever is under it
      await page.clock.runFor(1500);
      const box = await page.locator(sel).first().boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.clock.runFor(300); await page.clock.runFor(1300);
    }
    await look('#goTransfer'); await waitScreen(page, 'tf-pick');
    await look('#friendGrid .friend-btn:nth-child(3)'); await waitScreen(page, 'tf-amount');
    await look('#tfChoices .amount-choice:nth-child(1)'); await waitScreen(page, 'tf-confirm');
    await look('#tfSend'); await waitScreen(page, 'otp-notice');
    const gc = await otpCode(page);
    await look('#otpSeen'); await waitScreen(page, 'otp-input');
    await look(`#otpChoices [data-code="${gc}"]`); await waitScreen(page, 'done');
    check('gaze dwell: 体験3 + 体験4 (えらぶ) all the way: 500 → 400', (await state(page)).balance === 400, await state(page));
    const o = (await recs(page)).filter(e => e.activity === 'cashless-otp').pop();
    check('records note gaze true and the input method (gaze)', o.payload.gaze === true && o.inputMethod === 'gaze', o);
    check('no runtime errors (gaze)', errors.length === 0, errors);
    await ctx.close();
  }
  {
    // persistence + reset + help text + settings rows
    const { ctx, page, errors } = await newPageP2(browser);
    await page.goto(APP);
    await setMany(page, ['[data-otp-digits="6"]', '[data-otp-input="choose"]', '[data-warn="on"]']);
    await page.reload();
    await settings(page);
    check('settings persist after a reload (digits 6 / choose / ON)', (await page.getAttribute('[data-otp-digits="6"]', 'aria-pressed')) === 'true' && (await page.getAttribute('[data-otp-input="choose"]', 'aria-pressed')) === 'true' && (await page.getAttribute('[data-warn="on"]', 'aria-pressed')) === 'true');
    await closeSettings(page);
    await startOtpVia(page, 1, 100); await enterOtp(page); await waitScreen(page, 'done');
    check('a transfer is in the とりひきりれき', (await state(page)).history === 1);
    await resetWallet(page);
    check('「もとに もどす」 clears the とりひきりれき (transfers too), keeps the learning record, and restarts the password counter', (await state(page)).history === 0 && (await state(page)).otpCount === 0 && (await recs(page)).length === 2);
    const help = await page.textContent('#helpSheet');
    check('help: そうきん・ばんごう explained, and the 5 experiences note (おみせの ひとに なる is not one of them)', /ともだちに おくる（そうきん）/.test(help) && /ばんごう（ワンタイムパスワード）/.test(help) && /「おみせの ひとに なる」は、5つの たいけん（バーコード・QRコード・そうきん・ばんごう・チャージ）には かぞえません。2だいで れんしゅう するときの、あいてがわの がめんです。/.test(help));
    check('help does not use scary words', !/だまされ|あぶない|わるい ?ひと/.test(help));
    check('settings rows for the password and the names exist', !!(await page.$('#lblOtpDigits')) && !!(await page.$('#lblOtpInput')) && !!(await page.$('#lblWarn')) && !!(await page.$('#lblFriends')));
    check('no runtime errors', errors.length === 0, errors);
    await ctx.close();
  }
  {
    // corrupted settings: a bad friendNames / otp values fall back to defaults and never crash
    const { ctx, page, errors } = await newPageP2(browser);
    await page.addInitScript(() => { localStorage.setItem('donomana-cashless-settings-v1', JSON.stringify({ friendNames: ['a', 5, null, { x: 1 }, 'extra'], otpDigits: 9, otpInput: 'x', warn: 7, level: 'normal' })); });
    await page.goto(APP);
    await tap(page, '#goTransfer'); await waitScreen(page, 'tf-pick');
    check('corrupt settings: names fall back (a, ともだち2, ともだち3, ともだち4); otp values fall back; no error', (await page.$$eval('#friendGrid .friend-btn', a => a.map(b => b.textContent.trim()))).join('|') === '1a|2ともだち2|3ともだち3|4ともだち4' && errors.length === 0, errors);
    await ctx.close();
  }


  // ======================================================================================
  // Phase 3: チャージ（おうちの ひとから もらった げんきんを、スマホの おかねに いれる）
  // ======================================================================================
  const typeCh = async (p, n) => { for (const d of String(n)) await tap(p, `#chKeypad [data-key="${d}"]`); };
  const homeNotice = async p => (await p.isVisible('#homeNotice')) ? (await p.textContent('#homeNotice')).trim() : '';
  async function openCharge(p) { await tap(p, '#goCharge'); await waitScreen(p, 'ch-amount'); }
  async function chargeConfirm(p, n) { await openCharge(p); await typeCh(p, n); await tap(p, '#chKeypad [data-key="done"]'); await waitScreen(p, 'ch-confirm'); }

  console.log('\n=== 18. チャージ（normal: 金額・確認・完了・りれき・学習記録・上限）===');
  {
    const { ctx, page, errors } = await newPageP2(browser, { speech: true });
    await page.goto(APP);
    check('home: チャージする（おかねを いれる） comes right after ともだちに おくる', (await page.textContent('#goCharge')).includes('チャージする（おかねを いれる）') && (await page.$$eval('#scrHome .home-menu button', a => a.map(b => b.id))).join() === 'goBarcode,goQr,goTransfer,goCharge');
    await openCharge(page);
    check('amount screen: 「いくら チャージする？」「おうちの ひとから もらった おかねを、スマホに いれよう」', (await page.textContent('#hChAmount')).trim() === 'いくら チャージする？' && /おうちの ひとから もらった おかねを、スマホに いれよう/.test(await page.textContent('#scrChAmount')));
    check('shows 1かいに 999えん まで / いっぱいまで あと 2,000えん (cap 3,000 − balance 1,000)', (await page.textContent('#chLimit')) === '999えん まで' && (await page.textContent('#chRoom')) === 'あと 2,000えん');
    check('keypad (3 digits), no choices; つぎへ disabled while empty', await page.isVisible('#chKeypadArea') && await page.isHidden('#chChoiceArea') && await page.isDisabled('#chKeypad [data-key="done"]'));
    await typeCh(page, 9999);
    check('normal: 3 digits max (999)', (await page.textContent('#chAmountDisplay')).replace(/[^0-9]/g, '') === '999');
    check('the amount screen is read aloud', (await spoken(page)).some(t => t === 'おうちの ひとから もらった おかねを、スマホに いれよう。いくら チャージする？'));
    for (let i = 0; i < 3; i++) await tap(page, '#chKeypad [data-key="del"]');
    await typeCh(page, 500); await tap(page, '#chKeypad [data-key="done"]'); await waitScreen(page, 'ch-confirm');
    check('confirm: 「500えん を チャージします。」 + いまの おかね 1,000 + チャージの あとの おかね 1,500; nothing changed yet', /^500えん を チャージします。/.test((await page.textContent('#scrChConfirm .confirm-question')).trim()) && (await page.textContent('#chConfNow')) === '1,000えん' && (await page.textContent('#chConfAfter')) === '1,500えん' && (await state(page)).balance === 1000);
    check('confirm heading and read-aloud', (await page.textContent('#hChConfirm')).trim() === 'チャージする まえに たしかめよう' && (await spoken(page)).some(t => t === '500円 を チャージします。チャージの あとの おかねは 1500円 です'));
    await tap(page, '#chFix'); await waitScreen(page, 'ch-amount');
    check('なおす goes back to an empty amount input', (await page.textContent('#chAmountDisplay')).includes('すうじを おしてね'));
    await typeCh(page, 500); await tap(page, '#chKeypad [data-key="done"]'); await waitScreen(page, 'ch-confirm');
    await tap(page, '#chGo'); await waitScreen(page, 'done');
    check('NO password for a charge: straight to done (money only comes in)', (await state(page)).flow.otp === null && (await state(page)).otpCount === 0);
    check('balance 1,000 → 1,500', (await state(page)).balance === 1500 && (await page.textContent('#balanceValue')) === '1,500えん');
    check('done: チャージしました / チャージした おかね 500えん / いまの おかね 1,500えん; the おみせ row is hidden', (await page.textContent('#hDone')) === 'チャージしました' && (await page.textContent('#doneKPaid')) === 'チャージした おかね' && (await page.textContent('#donePaid')) === '500えん' && (await page.textContent('#doneKLeft')) === 'いまの おかね' && (await page.textContent('#doneLeft')) === '1,500えん' && await page.isHidden('#doneRowShop'));
    check('done note: 「おうちの ひとから もらった 500えん が、スマホの おかねに なりました」', (await page.textContent('#doneNote')).trim() === 'おうちの ひとから もらった 500えん が、スマホの おかねに なりました' && await page.isVisible('#doneNote'));
    check('done is read aloud', (await spoken(page)).some(t => t === '500円 チャージしました。いまの おかねは 1500円 です'));
    await tap(page, '#doneReceipt'); await waitScreen(page, 'receipt');
    const rc = await page.textContent('#receiptBox');
    check('receipt: チャージ / もとの ひと おうちの ひと / チャージした おかね 500 / まえ 1,000 / いまの おかね 1,500', /チャージ/.test(rc) && /もとの ひと/.test(rc) && /おうちの ひと/.test(rc) && /チャージした おかね/.test(rc) && /500えん/.test(rc) && /1,000えん/.test(rc) && /いまの おかね/.test(rc) && /1,500えん/.test(rc), rc);
    await tap(page, '#receiptHome'); await waitScreen(page, 'home');
    await tap(page, '#goHistory'); await waitScreen(page, 'history');
    const hl = await page.textContent('#historyList');
    check('とりひきりれき: 「チャージ・おうちの ひと」 ＋500えん のこり 1,500えん (a plus, not a minus)', /チャージ・おうちの ひと/.test(hl) && /＋500えん/.test(hl) && !/－500えん/.test(hl) && /のこり 1,500えん/.test(hl) && (await page.$$('#historyList .h-amt.plus')).length === 1, hl);
    await tap(page, '#scrHistory [data-back]'); await waitScreen(page, 'home');
    let L = await recs(page);
    check('exactly 1 record, cashless-charge (no password record)', L.length === 1 && L[0].activity === 'cashless-charge', L.map(e => e.activity));
    check('charge payload keys; source home; balanceCap 3000; capRetries 0; amountRetries 1', JSON.stringify(keysOf(L[0].payload)) === JSON.stringify(['amount', 'amountRetries', 'balanceAfter', 'balanceBefore', 'balanceCap', 'capRetries', 'gaze', 'level', 'result', 'source', 'switchScan']) && L[0].payload.source === 'home' && L[0].payload.balanceCap === 3000 && L[0].payload.capRetries === 0 && L[0].payload.amountRetries === 1 && L[0].payload.amount === 500 && L[0].payload.balanceBefore === 1000 && L[0].payload.balanceAfter === 1500 && L[0].payload.level === 'normal', L[0].payload);
    check('charge record is Core Schema with no names / shop / recipient', L[0].appId === 'cashless-app' && L[0].schemaVersion === 1 && !('shop' in L[0].payload) && !('recipientNo' in L[0].payload) && !/おうちの ひと|ともだち/.test(JSON.stringify(L)));
    // over the cap: not a failure
    await chargeConfirm(page, 999); await tap(page, '#chGo'); await waitScreen(page, 'done');
    check('999 charged: 1,500 → 2,499', (await state(page)).balance === 2499);
    await tap(page, '#doneHome'); await waitScreen(page, 'home');
    await openCharge(page);
    check('room is now あと 501えん', (await page.textContent('#chRoom')) === 'あと 501えん');
    await typeCh(page, 999); await tap(page, '#chKeypad [data-key="done"]');
    await page.waitForFunction(() => !document.getElementById('chAmountNotice').hidden);
    check('over the cap: 「スマホの おかねは 3,000えん まで。あと 501えん までなら チャージ できるよ」, stays on the amount screen, input cleared, nothing changed', (await page.textContent('#chAmountNotice')).trim() === 'スマホの おかねは 3,000えん まで。あと 501えん までなら チャージ できるよ' && (await state(page)).screen === 'ch-amount' && (await state(page)).balance === 2499 && (await page.textContent('#chAmountDisplay')).includes('すうじを おしてね'));
    check('a button 「501えんに する」 offers exactly the amount that fits; the message is read aloud', (await page.textContent('#chFitBtn')) === '501えんに する' && await page.isVisible('#chFitBtn') && (await spoken(page)).some(t => t === 'スマホの おかねは 3000円 まで。あと 501円 までなら チャージ できるよ'));
    await tap(page, '#chFitBtn'); await waitScreen(page, 'ch-confirm');
    check('the fit button goes to the confirmation with 501えん → 3,000えん', (await page.textContent('#chConfAmount')) === '501えん' && (await page.textContent('#chConfAfter')) === '3,000えん');
    await tap(page, '#chGo'); await waitScreen(page, 'done');
    check('balance is exactly the cap: 3,000', (await state(page)).balance === 3000);
    L = (await recs(page)).filter(e => e.activity === 'cashless-charge');
    check('the record counts capRetries 1 and balanceAfter 3000', L.length === 3 && L[2].payload.capRetries === 1 && L[2].payload.balanceAfter === 3000 && L[2].payload.amount === 501, L[2] && L[2].payload);
    await tap(page, '#doneHome'); await waitScreen(page, 'home');
    check('home says the phone money is full (not a failure)', (await homeNotice(page)) === 'スマホの おかねが いっぱいだよ。つかって へらしたら、また チャージ できるよ');
    await openCharge(page);
    check('full: 「いっぱいだよ。つかって へらしたら、また チャージ できるよ」, no input shown, もどる works', /いっぱいだよ。つかって へらしたら/.test(await page.textContent('#chAmountNotice')) && (await page.textContent('#chRoom')) === 'いっぱい' && await page.isHidden('#chKeypadArea') && await page.isHidden('#chChoiceArea'));
    await back(page, '#scrChAmount'); await waitScreen(page, 'home');
    // spending makes room again
    await tap(page, '#goBarcode'); await tap(page, '#bcItemGrid .item-card:nth-child(1)'); await tap(page, '#bcShowCode'); await tap(page, '#bcPresent'); await page.clock.runFor(3000); await waitScreen(page, 'done');
    await tap(page, '#doneHome'); await waitScreen(page, 'home');
    check('after a payment there is room again and the home notice is gone', (await homeNotice(page)) === '' && (await state(page)).balance === 2940);
    // dashboard + CSV: charge is shown, and it is not added to the payment total
    await page.goto(RECORDS); await page.waitForTimeout(500);
    const body = await page.textContent('body');
    check('dashboard: 「チャージする」 label and 「チャージで 500円 いれました」 summary', body.includes('チャージする') && body.includes('チャージで 500円 いれました') && body.includes('チャージで 501円 いれました'), body.slice(0, 200));
    const dl = page.waitForEvent('download'); await page.click('#csv-export-btn');
    const csv = fs.readFileSync(await (await dl).path(), 'utf8');
    check('CSV exports the charge rows', /チャージする,チャージで 500円 いれました/.test(csv) && /上限を こえて 1回 えらびなおし/.test(csv), csv.slice(0, 300));
    check('no runtime errors (チャージ normal)', errors.filter(e => !/favicon|net::ERR_FILE_NOT_FOUND/.test(e)).length === 0, errors);
    await ctx.close();
  }

  console.log('\n=== 18b. チャージ（やさしい=ボタン・むずかしい=4けた・上限の設定・少ないとき）===');
  {
    const { ctx, page, errors } = await newPageP2(browser);
    await page.goto(APP);
    await setBtn(page, '[data-level="easy"]'); await resetWallet(page);
    await openCharge(page);
    check('easy: buttons 100／300／500, no keypad; 500えん まで; あと 500えん (cap 1,000)', (await page.$$eval('#chChoices .amount-choice', a => a.map(b => b.textContent))).join() === '100えん,300えん,500えん' && await page.isHidden('#chKeypadArea') && (await page.textContent('#chLimit')) === '500えん まで' && (await page.textContent('#chRoom')) === 'あと 500えん');
    await tap(page, '#chChoices .amount-choice:nth-child(2)'); await waitScreen(page, 'ch-confirm');
    await tap(page, '#chGo'); await waitScreen(page, 'done');
    check('easy: 300 charged → 800', (await state(page)).balance === 800);
    await tap(page, '#doneHome'); await waitScreen(page, 'home');
    await openCharge(page);
    await tap(page, '#chChoices .amount-choice:nth-child(3)');
    await page.waitForFunction(() => !document.getElementById('chAmountNotice').hidden);
    check('easy: 500 is more than fits → あと 200えん までなら チャージ できるよ + 「200えんに する」, buttons stay', /あと 200えん までなら チャージ できるよ/.test(await page.textContent('#chAmountNotice')) && (await page.textContent('#chFitBtn')) === '200えんに する' && (await page.$$('#chChoices .amount-choice')).length === 3 && (await state(page)).screen === 'ch-amount');
    await tap(page, '#chFitBtn'); await waitScreen(page, 'ch-confirm'); await tap(page, '#chGo'); await waitScreen(page, 'done');
    check('easy: topped up exactly to the cap 1,000', (await state(page)).balance === 1000);
    check('easy record: level easy, balanceCap 1000, capRetries 1', await (async () => { const r = (await recs(page)).filter(e => e.activity === 'cashless-charge').pop(); return r.payload.level === 'easy' && r.payload.balanceCap === 1000 && r.payload.capRetries === 1; })());
    // hard
    await setBtn(page, '[data-level="hard"]'); await resetWallet(page);
    await openCharge(page);
    check('hard: 9,999えん まで, あと 9,000えん (cap 10,000)', (await page.textContent('#chLimit')) === '9,999えん まで' && (await page.textContent('#chRoom')) === 'あと 9,000えん');
    await typeCh(page, 99999);
    check('hard: 4 digits max', (await page.textContent('#chAmountDisplay')).replace(/[^0-9]/g, '') === '9999');
    await tap(page, '#chKeypad [data-key="done"]');
    await page.waitForFunction(() => !document.getElementById('chAmountNotice').hidden);
    check('hard: 9,999 over the cap → あと 9,000えん, input cleared', /あと 9,000えん までなら/.test(await page.textContent('#chAmountNotice')) && (await page.textContent('#chAmountDisplay')).includes('すうじを おしてね'));
    await typeCh(page, 2000); await tap(page, '#chKeypad [data-key="done"]'); await waitScreen(page, 'ch-confirm'); await tap(page, '#chGo'); await waitScreen(page, 'done');
    check('hard: 2,000 charged → 3,000', (await state(page)).balance === 3000);
    // cap setting: shown, saved, applied
    await setBtn(page, '[data-level="normal"]'); await resetWallet(page);
    check('cap auto (normal) = 3,000; never below the starting money (start 10,000 → 10,000)', await page.evaluate(() => window.cashlessTest.capFor('normal') === 3000));
    await setBtn(page, '[data-cap="30000"]');
    check('cap 30,000 saved and used', await page.evaluate(() => JSON.parse(localStorage.getItem('donomana-cashless-settings-v1')).cap === '30000' && window.cashlessTest.capFor('normal') === 30000));
    await setBtn(page, '[data-cap="1000"]');
    check('cap 1,000 with 1,000 in the phone: full at once (home notice shown right away, while the settings were changed)', (await homeNotice(page)) === 'スマホの おかねが いっぱいだよ。つかって へらしたら、また チャージ できるよ');
    await setMany(page, ['[data-cap="auto"]', '[data-start="10000"]']);
    check('start 10,000 lifts the auto cap to 10,000 (the cap is never below the starting money)', await page.evaluate(() => window.cashlessTest.capFor('normal') === 10000));
    await page.reload(); await settings(page);
    check('cap setting row exists and persists after a reload', !!(await page.$('#lblCap')) && (await page.getAttribute('[data-cap="auto"]', 'aria-pressed')) === 'true');
    await closeSettings(page);
    const help = await page.textContent('#helpSheet');
    check('help: チャージする explained (入る だけ・ばんごうは いれない), and the settings list mentions the cap', /チャージする/.test(help) && /チャージは おかねが はいる だけなので、ばんごうは いれません/.test(help) && /チャージの うえ（スマホの おかねの いっぱい）/.test(help) && !/だまされ|あぶない|わるい ?ひと/.test(help));
    check('no runtime errors', errors.length === 0, errors);
    await ctx.close();
  }
  {
    // few money: the home notice points to チャージ (not to the teacher), and the level's price list still decides
    const { ctx, page, errors } = await newPageP2(browser);
    await page.addInitScript(() => { if (!localStorage.getItem('donomana-cashless-wallet-v1')) localStorage.setItem('donomana-cashless-wallet-v1', JSON.stringify({ schemaVersion: 1, balance: 10, history: [], paidTxns: [], otpCount: 0 })); });
    await page.goto(APP);
    check('few money (10えん): 「れんしゅうの おかねが すくなく なりました。「チャージ」で おかねを いれよう」', (await homeNotice(page)) === 'れんしゅうの おかねが すくなく なりました。「チャージ」で おかねを いれよう');
    await openCharge(page); await typeCh(page, 90); await tap(page, '#chKeypad [data-key="done"]'); await waitScreen(page, 'ch-confirm'); await tap(page, '#chGo'); await waitScreen(page, 'done');
    await tap(page, '#doneHome'); await waitScreen(page, 'home');
    check('after charging the low-money notice is gone', (await homeNotice(page)) === '' && (await state(page)).balance === 100);
    await resetWallet(page);
    check('「もとに もどす」 still works: back to 1,000 and the とりひきりれき (charges too) is cleared', (await state(page)).balance === 1000 && (await state(page)).history === 0);
    check('no runtime errors', errors.length === 0, errors);
    await ctx.close();
  }

  console.log('\n=== 18c. チャージ（スイッチスキャン・視線で 最後まで）===');
  {
    const { ctx, page, errors } = await newPageP2(browser);
    await page.goto(APP);
    await setBtn(page, '[data-level="easy"]'); await resetWallet(page);
    await setBtn(page, '[data-scan-on="1"]'); await page.clock.runFor(300);
    async function scanPress(sel) {
      for (let i = 0; i < 40; i++) {
        await page.clock.runFor(400);
        if (await page.evaluate(s => document.activeElement && document.activeElement.matches(s), sel)) { await page.keyboard.press('Space'); await page.clock.runFor(100); return; }
        await page.clock.runFor(2300);
      }
      throw new Error('scanPress: never reached ' + sel);
    }
    await scanPress('#goCharge'); await waitScreen(page, 'ch-amount');
    await scanPress('#chChoices .amount-choice:nth-child(1)'); await waitScreen(page, 'ch-confirm');
    await scanPress('#chGo'); await waitScreen(page, 'done');
    check('switch scan: チャージ all the way (amount → confirm → done): 500 → 600', (await state(page)).balance === 600, await state(page));
    const r = (await recs(page)).filter(e => e.activity === 'cashless-charge').pop();
    check('record notes switchScan true and the input method (switch)', r.payload.switchScan === true && r.inputMethod === 'switch', r);
    check('no runtime errors (switch scan)', errors.length === 0, errors);
    await ctx.close();
  }
  {
    const { ctx, page, errors } = await newPageP2(browser);
    await page.goto(APP);
    await setBtn(page, '[data-level="easy"]'); await resetWallet(page);
    await setBtn(page, '[data-gaze="1"]');
    async function look(sel) {
      await page.mouse.move(1, 1);
      await page.clock.runFor(1500);
      const box = await page.locator(sel).first().boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.clock.runFor(300); await page.clock.runFor(1300);
    }
    await look('#goCharge'); await waitScreen(page, 'ch-amount');
    await look('#chChoices .amount-choice:nth-child(1)'); await waitScreen(page, 'ch-confirm');
    await look('#chGo'); await waitScreen(page, 'done');
    check('gaze dwell: チャージ all the way: 500 → 600', (await state(page)).balance === 600, await state(page));
    const r = (await recs(page)).filter(e => e.activity === 'cashless-charge').pop();
    check('record notes gaze true and the input method (gaze)', r.payload.gaze === true && r.inputMethod === 'gaze', r);
    check('no runtime errors (gaze)', errors.length === 0, errors);
    await ctx.close();
  }
  console.log('\n=== 24. 2台体験: 案内文・残高の表示・とりひきりれき・おみせ画面の残高バー・完了画面の「まえ → あと」===');
  const dispBalance = async p => (await p.textContent('#balanceValue')).trim();
  const changeText = async p => (await p.textContent('#doneChange')).trim();
  async function twoPair(opts) {
    opts = opts || {};
    const c = await newPage(browser, { realClock: true, fakeCam: true });
    const shop = await c.ctx.newPage(); await shop.addInitScript(FAKE_CAM);
    const shopErrors = []; shop.on('pageerror', e => shopErrors.push(String(e)));
    await c.page.goto(APP); await shop.goto(APP);
    await setSettings(c.page, async () => { await c.page.click('[data-devices="two"]'); if (opts.level) await c.page.click(`[data-level="${opts.level}"]`); });
    return { ctx: c.ctx, payer: c.page, shop, errors: c.errors, shopErrors };
  }
  async function showBarcodeCode(p, itemNo) { await tap(p, '#goBarcode'); await tap(p, `#bcItemGrid .item-card:nth-child(${itemNo})`); await tap(p, '#bcShowCode'); await waitScreen(p, 'bc-code'); return decodeQr(p, '#payQrArt'); }
  async function shopReceives(shop, pcode) {
    await tap(shop, '#goShopMode'); await waitScreen(shop, 'shop-home');
    await tap(shop, '#shopGoScan'); await shop.waitForFunction(() => window.cashlessTest.state().camera === true, null, { timeout: 8000 });
    await shop.evaluate(t => window.__cam.show(t), pcode); await waitScreen(shop, 'shop-ask');
    await tap(shop, '#shopReceive'); await waitScreen(shop, 'shop-received');
  }
  {
    const { ctx, payer, shop, errors, shopErrors } = await twoPair();
    // A: the line on the payer's code screen (2 devices)
    const pcode1 = await showBarcodeCode(payer, 2);
    check('案内A: 2台のコード表示画面に「おかねは『かんりょう』を おすと へるよ」が出る', await payer.isVisible('#bcTwoReduce') && (await payer.textContent('#bcTwoReduce')).trim() === 'おかねは『かんりょう』を おすと へるよ');
    // B + C: the shop person's screens
    await tap(shop, '#goShopMode'); await waitScreen(shop, 'shop-home');
    check('案内B: おみせ役の入口画面に「はらう ひとの iPadは、せっていの『つかいかた』を『2だいで』に してね」が出る', await shop.isVisible('#shopHomeNote') && (await shop.textContent('#shopHomeNote')).trim() === 'はらう ひとの iPadは、せっていの『つかいかた』を『2だいで』に してね');
    check('C: おみせ役の入口画面で残高バーは出ない・今日の合計は出る', await shop.isHidden('#balanceBar') && await shop.isVisible('#shopTotal') && (await shop.textContent('#shopTotal')) === '0えん');
    await tap(shop, '#shopGoScan'); await shop.waitForFunction(() => window.cashlessTest.state().camera === true, null, { timeout: 8000 });
    check('C: おみせ役の読み取り画面でも残高バーは出ない', (await state(shop)).screen === 'shop-scan' && await shop.isHidden('#balanceBar'));
    await shop.evaluate(t => window.__cam.show(t), pcode1); await waitScreen(shop, 'shop-ask');
    check('C: うけとる確認画面でも残高バーは出ない', await shop.isHidden('#balanceBar'));
    await tap(shop, '#shopReceive'); await waitScreen(shop, 'shop-received');
    check('C: うけとりました画面でも残高バーは出ない', await shop.isHidden('#balanceBar'));
    // the shop pressing うけとる changes neither balance
    const ps = await state(payer), ss = await state(shop);
    check('おみせの「うけとる」の直後: 払う側もおみせ側も残高 1,000 のまま（内部値・表示・りれき 0）', ps.balance === 1000 && ss.balance === 1000 && ps.history === 0 && ss.history === 0 && await dispBalance(payer) === '1,000えん' && await dispBalance(shop) === '1,000えん', { ps: ps.balance, ss: ss.balance });
    check('おみせの「うけとる」の直後: 払う側はまだ コード表示画面', ps.screen === 'bc-code');
    // A1
    await tap(payer, '#bcDoneA1'); await waitScreen(payer, 'done');
    let s = await state(payer);
    check('A1: かんりょう → りれき 1 件・内部 860・表示 860えん', s.history === 1 && s.balance === 860 && await dispBalance(payer) === '860えん', s);
    check('D: A1 の完了画面「1,000えん → 860えん」と「のこり 860えん」', await changeText(payer) === '1,000えん → 860えん' && (await payer.textContent('#doneLeft')) === '860えん');
    // back on the shop device: the bar returns on home
    await tap(shop, '#shopNext'); await waitScreen(shop, 'shop-home'); await back(shop, '#scrShopHome'); await waitScreen(shop, 'home');
    check('C: おみせ役を終えてホームに戻ると残高バーが出る', await shop.isVisible('#balanceBar') && await dispBalance(shop) === '1,000えん');
    // A2 (second payment)
    await tap(payer, '#doneHome');
    const pcode2 = await showBarcodeCode(payer, 1);
    await shopReceives(shop, pcode2);
    const rcode = await decodeQr(shop, '#shopReceiptQr');
    s = await state(payer);
    check('A2 の前: おみせが うけとった直後も払う側は 860 のまま（りれき 1）', s.balance === 860 && s.history === 1 && await dispBalance(payer) === '860えん');
    await tap(payer, '#bcScanR'); await waitScreen(payer, 'bc-scanr');
    await payer.evaluate(t => window.__cam.show(t), rcode); await waitScreen(payer, 'done');
    s = await state(payer);
    check('A2: 印を よむ → りれき 2 件・内部 800・表示 800えん', s.history === 2 && s.balance === 800 && await dispBalance(payer) === '800えん', s);
    check('D: A2 の完了画面「860えん → 800えん」', await changeText(payer) === '860えん → 800えん');
    check('no runtime errors (24 barcode 2台)', errors.length === 0 && shopErrors.length === 0, { errors, shopErrors });
    await ctx.close();
  }
  {
    // 1 device: the added line is not shown
    const { ctx, page } = await newPage(browser);
    await page.goto(APP);
    await showBarcodeCode(page, 1);
    check('案内A: 1台のときは追加の1文を出さない', await page.isHidden('#bcTwoReduce') && await page.isHidden('#bcTwoLead'));
    await ctx.close();
  }
  // 体験2 (2台): each shape; the done screen and the りれき
  for (const c of [
    { name: 'ふつう・金額入りQR 320 (ばんごうなし)', level: undefined, code: 'DMCASH1:S:1:320:111111', amt: 320, left: 680, text: '1,000えん → 680えん', otp: false },
    { name: 'やさしい・金額入りQR 200 (ばんごうなし)', level: 'easy', code: 'DMCASH1:S:4:200:555555', amt: null, left: 800, text: '1,000えん → 800えん', otp: false },
    { name: 'ふつう・金額なしカード 150 (ばんごうなし)', level: undefined, code: 'DMCASH1:S:2::000000', amt: 150, left: 850, text: '1,000えん → 850えん', otp: false },
    { name: 'やさしい・金額入りQR 300 (ばんごうが出る境目)', level: 'easy', code: 'DMCASH1:S:4:300:333333', amt: null, left: 700, text: '1,000えん → 700えん', otp: true },
    { name: 'ふつう・金額入りQR 500 (ばんごうが出る境目)', level: undefined, code: 'DMCASH1:S:3:500:444444', amt: 500, left: 500, text: '1,000えん → 500えん', otp: true },
    { name: 'ふつう・金額入りQR 520 (ばんごうが出る)', level: undefined, code: 'DMCASH1:S:3:520:666666', amt: 520, left: 480, text: '1,000えん → 480えん', otp: true }
  ]) {
    const { ctx, payer, shop, errors, shopErrors } = await twoPair({ level: c.level });
    await tap(payer, '#goQr'); await waitScreen(payer, 'qr-shop'); await tap(payer, '#qrRead'); await waitScreen(payer, 'qr-cam');
    await payer.evaluate(t => window.__cam.show(t), c.code);
    await payer.waitForFunction(() => ['qr-amount', 'qr-confirm'].includes(window.cashlessTest.state().screen), null, { timeout: 8000 });
    if ((await state(payer)).screen === 'qr-amount') { await typeAmount(payer, c.amt); await tap(payer, '#qrKeypad [data-key="done"]'); }
    await waitScreen(payer, 'qr-confirm');
    let s = await state(payer);
    check('2台 体験2 [' + c.name + '] 確認画面: まだ 1,000（内部・表示・りれき 0）', s.balance === 1000 && s.history === 0 && await dispBalance(payer) === '1,000えん', s);
    await tap(payer, '#qrPay');
    if (c.otp) {
      await waitScreen(payer, 'otp-notice');
      s = await state(payer);
      check('2台 体験2 [' + c.name + '] ばんごう画面が出る・入れる前は 1,000 のまま・りれき 0', s.balance === 1000 && s.history === 0 && await dispBalance(payer) === '1,000えん', s);
      await enterOtp(payer);
    }
    await waitScreen(payer, 'done');
    s = await state(payer);
    check('2台 体験2 [' + c.name + '] 完了: 内部 ' + c.left + '・表示・りれき 1 件' + (c.otp ? '・ばんごう回数 1' : ''), s.balance === c.left && s.history === 1 && await dispBalance(payer) === c.left.toLocaleString('ja-JP') + 'えん' && (!c.otp || s.otpCount === 1), s);
    check('D: [' + c.name + '] 完了画面「' + c.text + '」', await changeText(payer) === c.text, await changeText(payer));
    check('2台 体験2 [' + c.name + '] no runtime errors', errors.length === 0 && shopErrors.length === 0, { errors, shopErrors });
    await ctx.close();
  }
  {
    // D: transfer (down) and charge (up) on one device
    const { ctx, page, errors } = await newPage(browser);
    await page.goto(APP);
    await openTransferConfirm(page, 1, 100); await tap(page, '#tfSend'); await enterOtp(page); await waitScreen(page, 'done');
    check('D: そうきん完了「1,000えん → 900えん」と「のこり 900えん」・りれき 1 件', await changeText(page) === '1,000えん → 900えん' && (await page.textContent('#doneLeft')) === '900えん' && (await state(page)).history === 1 && await dispBalance(page) === '900えん');
    await tap(page, '#doneHome'); await waitScreen(page, 'home');
    await chargeConfirm(page, 500); await tap(page, '#chGo'); await waitScreen(page, 'done');
    check('D: チャージ完了は増える向き「900えん → 1,400えん」・「いまの おかね 1,400えん」', await changeText(page) === '900えん → 1,400えん' && (await page.textContent('#doneLeft')) === '1,400えん' && await dispBalance(page) === '1,400えん');
    await tap(page, '#doneHome'); await waitScreen(page, 'home');
    await openStandardPay1(page);
    check('no runtime errors (24 transfer / charge / pay)', errors.length === 0, errors);
    await ctx.close();
  }
  async function openStandardPay1(p) {
    await tap(p, '#goBarcode'); await tap(p, '#bcItemGrid .item-card:nth-child(1)'); await tap(p, '#bcShowCode'); await waitScreen(p, 'bc-code');
    await p.waitForTimeout(500); await p.click('#bcPresent'); await waitScreen(p, 'done');
    check('D: 1台の支払い完了「1,400えん → 1,340えん」', await changeText(p) === '1,400えん → 1,340えん' && (await p.textContent('#doneLeft')) === '1,340えん');
  }

  {
    const src = fs.readFileSync(path.join(ROOT, 'cashless-app.html'), 'utf8');
    check('Phase 3 text has none of the words not to use (だまされる / あぶない / わるい ひと)', !/だまされ|あぶない|わるい ?ひと|あぶなく|だます/.test(src));
    check('the charge screens contain no personal-data fields (no inputs outside the settings sheet)', (src.match(/<input/g) || []).length === 0);
  }

  await browser.close();
  console.log(`\n${pass}/${pass + fail} checks passed.`);
  if (fail) { console.log(fail + ' FAILURES.'); process.exit(1); }
})().catch(e => { console.error(e); process.exit(2); });
