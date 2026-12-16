#!/usr/bin/env node
// 過程記録 Phase E: おかねのおべんきょう・キャッシュレス(新設の「この教材の きろく」)・なぞり書き(変更なしの確認)の
// 実ブラウザ検証。実際の教材ページと learning-records.html を file:// で開く(headless Chromium / Playwright for Node)。
// 合成データだけを使う。自動の headless Chromium であり、iPad Safari などの実機確認ではない。
// Usage: node tools/record-dashboard-poc/process-record-phase-e-realbrowser-test.js
'use strict';

// RECORD-ENTRY-UNIFY-2B: 開始画面・ヘッダー・お会計パネルの記録入口は廃止。記録は 歯車 → せってい →「📋 この教材の きろく」から開く(入口変更に伴う手順の更新)。
async function openRecordViaSettings(page) {
  await page.locator('#donomanaA11yBtn').click(); await page.waitForTimeout(300);
  await page.locator('#donomanaSettingsProxy').click(); await page.waitForTimeout(500);
  await page.locator('#recordViewBtn').scrollIntoViewIfNeeded().catch(() => {});
  await page.locator('#recordViewBtn').click(); await page.waitForTimeout(300);
}
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..', '..');
const url = f => 'file://' + path.join(ROOT, f);
const OK = require(path.join(ROOT, 'assets/js/okane-record-detail.js'));
const CL = require(path.join(ROOT, 'assets/js/cashless-record-detail.js'));
const NZ = require(path.join(ROOT, 'assets/js/nazori-record-detail.js'));
let pass = 0, fail = 0;
function check(label, ok, detail) { if (ok) { pass++; console.log('  [OK  ]', label); } else { fail++; console.log('  [FAIL]', label, detail !== undefined ? '— ' + JSON.stringify(detail) : ''); } }
function section(t) { console.log('\n=== ' + t + ' ==='); }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function parseCsv(text) {
  text = text.replace(/^﻿/, ''); const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (c === '\r') { } else cell += c; }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
async function readDownload(page, clickFn) {
  const [dl] = await Promise.all([page.waitForEvent('download'), clickFn()]);
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'procE-')), 'out.csv'); await dl.saveAs(p); return fs.readFileSync(p, 'utf8');
}
const MARK_ITEM = 'ひみつSENTINEL商品', MARK_FRIEND = 'ひみつ99', MARK_CHARS = 'ひみつ文字';

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 1000 }, locale: 'ja-JP', acceptDownloads: true });
  const errors = [];
  const watch = pg => { pg.on('pageerror', e => errors.push(String(e))); };
  const cp = await ctx.newPage(); watch(cp);
  const modalRows = () => cp.evaluate(() => [...document.querySelectorAll('#detail-modal-body > *')].map(n => n.textContent));
  async function openCommon() { await cp.goto(url('learning-records.html')); await cp.selectOption('#filter-period', 'all'); await cp.waitForSelector('.record-card'); }
  const cardsOf = appName => cp.locator('.record-card', { has: cp.locator('.record-app', { hasText: new RegExp('^' + appName + '$') }) });

  // ════════════════ A. おかねのおべんきょう ════════════════
  section('A. おかね: 実操作(もんだい・マッチング・おかいもの) → 保存記録');
  const op = await ctx.newPage(); watch(op);
  const LEGACY = { ts: new Date(Date.now() - 2 * 86400000).toISOString(), type: 'mistake', detail: '「100えん」の えを ¥50 と まちがえた（せいかいは ¥100）', schemaVersion: 1 };
  await op.goto(url('okane-app.html'));
  await op.evaluate(([leg, mk]) => { localStorage.clear(); localStorage.setItem('okane_activity_log', JSON.stringify([leg])); localStorage.setItem('okane_custom_items', JSON.stringify([{ id: 'custom_1', name: mk, price: 300, img: null, emoji: '🛍' }])); }, [LEGACY, MARK_ITEM]);
  await op.reload();
  // もんだい: ちがう こたえを えらぶ
  await op.evaluate(() => { showSection('mondai'); initMondai(); });
  const q = await op.evaluate(() => ({ answer: mondaiQueue[mondaiIndex].answer, rec: mondaiQueue[mondaiIndex].rec }));
  const wrongBtn = await op.evaluate(ans => { const b = [...document.querySelectorAll('#mondaiChoices .mondai-choice-btn')].find(x => parseInt(x.textContent.replace(/[¥,]/g, '')) !== ans); return b ? parseInt(b.textContent.replace(/[¥,]/g, '')) : null; }, q.answer);
  await op.locator('#mondaiChoices .mondai-choice-btn', { hasText: new RegExp('¥' + wrongBtn.toLocaleString() + '$') }).first().click();
  // マッチング: ちがう ペアを えらぶ
  await op.evaluate(() => { showSection('match'); initMatching(); });
  const mp = await op.evaluate(() => ({ l: matchPairs[0].id, r: matchPairs[1].id, lv: matchPairs[0].value, rv: matchPairs[1].value, ln: moneyDisplayName(matchPairs[0].id, matchPairs[0].type) }));
  await op.locator('#ml_' + mp.l).click(); await op.locator('#mr_' + mp.r).click();
  // おかいもの(オリジナル商品): たりない → はらえた
  await op.evaluate(() => { showSection('shop'); setDifficulty('orig', document.querySelector('.diff-btn.orig')); addToCartById('custom_1'); addPayment(100); confirmPayment(); addPayment(500); confirmPayment(); });
  await op.waitForTimeout(300);
  const log = await op.evaluate(() => JSON.parse(localStorage.getItem('okane_activity_log')));
  const dk = log.map(e => e.data && e.data.k);
  check('保存: 旧記録 + もんだいの間違い + マッチングの間違い + おかいもの(たりない・できた)', log.length === 5 && eq(dk, [undefined, 'mondai_wrong', 'match_wrong', 'shop_short', 'shop_done']), dk);
  check('既存の type / detail / schemaVersion は従来どおり', log.slice(1).every(e => typeof e.type === 'string' && typeof e.detail === 'string' && e.schemaVersion === 1) && log[1].type === 'mistake' && log[1].detail.startsWith('もんだい「'), log.map(e => [e.type, e.detail.slice(0, 12)]));
  check('もんだいの構造化項目: 品物・金額・選んだ金額・正解は、実際の操作と一致', log[1].data.chosen === wrongBtn && log[1].data.answer === q.answer && eq(log[1].data.items, q.rec.items) && log[1].data.qt === q.rec.qt, [log[1].data, q]);
  check('マッチングの構造化項目', log[2].data.target === mp.ln && log[2].data.chosen === mp.rv && log[2].data.answer === mp.lv, [log[2].data, mp]);
  check('おかいもの: たりない(ごうけい300・はらった100)・できた(はらった600・おつり300)', eq(log[3].data, { k: 'shop_short', total: 300, paid: 100 }) && log[4].data.total === 300 && log[4].data.paid === 600 && log[4].data.change === 300, [log[3].data, log[4].data]);
  check('★オリジナル商品の名前は保存(ログ全体)に出ない', !JSON.stringify(log).includes('SENTINEL') && !JSON.stringify(log).includes('ひみつ'));
  const expRows = log.map(e => OK.getDetailRows(e));
  // 教材内
  await openRecordViaSettings(op);
  const inApp = await op.evaluate(() => [...document.querySelectorAll('#activityLogBox .activity-log-row')].map(r => r.textContent.replace(/\s+/g, ' ').trim()));
  check('教材内: 新しい記録に過程の行(共通と同じ文言)・旧記録は文章のみ(過程の行なし)', inApp.length === 5 && expRows.slice(1).every((rows, i) => inApp[3 - i].includes(rows[0].label + '：' + rows[0].value)) && !/もんだい：|マッチング：|おかいもの：/.test(inApp[4]), inApp);
  check('教材内: 文章(detail)の表示は従来どおり', inApp[4].includes('「100えん」の えを ¥50 と まちがえた'), inApp[4]);
  check('★教材内にオリジナル商品の名前は出ない', !inApp.join('\n').includes('SENTINEL'));
  const csvIn = await readDownload(op, () => op.evaluate(() => exportRecordsCSV()));
  const lines = parseCsv(csvIn);
  const hi = lines.findIndex(r => r[0] === '日付' && r[3] === 'ないよう');
  check('CSV: 「# かつどうログ」の見出しは既存4列 + かてい', hi > 0 && eq(lines[hi], ['日付', '時刻', 'しゅるい', 'ないよう', 'かてい']), lines[hi]);
  const body = lines.slice(hi + 1).filter(r => r.length >= 5);
  check('CSV: 新しい記録は かてい 列が共通と同じ文言・旧記録は空・既存の列は不変', body.length === 5 && body[0][4] === '' && body[0][3] === LEGACY.detail && body[1][4] === 'もんだい ' + expRows[1][0].value && body[2][4] === 'マッチング ' + expRows[2][0].value, body);
  check('★CSVにオリジナル商品の名前は出ない', !csvIn.includes('SENTINEL'));
  await op.keyboard.press('Escape');
  // 共通画面
  await openCommon();
  const okCards = cardsOf('おかねのおべんきょう'); const nOk = await okCards.count();
  const commonOk = []; let leakedOk = false;
  for (let i = 0; i < nOk; i++) { await okCards.nth(i).click(); const rows = await modalRows(); commonOk.push(rows); if (rows.join('\n').includes('SENTINEL')) leakedOk = true; await cp.keyboard.press('Escape'); }
  const flatOk = commonOk.map(r => r.join('\n'));
  check('共通画面: 5件が読める・新しい記録4件に過程の行(教材内と同じ文言)・旧記録には出ない', nOk === 5 && [1, 2, 3, 4].every(i => flatOk.some(t => t.includes(expRows[i][0].label + expRows[i][0].value))) && flatOk.filter(t => /ごうけい|えらんだ|ぜんぶ せいかい/.test(t.replace(/まちがえた[^\n]*/, ''))).length >= 4, flatOk.map(t => t.slice(-90)));
  check('共通画面: 旧記録は従来どおり要約文(文章)だけで、過程の行は出ない', flatOk.some(t => t.includes('「100えん」の えを ¥50 と まちがえた') && !t.includes('えらんだ')));
  check('★共通画面にオリジナル商品の名前は出ない', leakedOk === false);
  const commonCsv = await (async () => { await okCards.first().click(); const t = await readDownload(cp, () => cp.locator('.detail-csv-actions button').first().click()); await cp.keyboard.press('Escape'); return t; })();
  const cr = parseCsv(commonCsv).filter(r => r.length > 1);
  check('共通のCSV == 教材内の「かつどうログ」CSV(かてい列まで同じ)', eq(cr, body.length ? [lines[hi]].concat(body) : []), cr.slice(0, 2));
  check('★共通のCSVにオリジナル商品の名前は出ない', !commonCsv.includes('SENTINEL'));

  // ════════════════ B. キャッシュレス ════════════════
  section('B. キャッシュレス: 実際の「そうきん」→ 保存 → 設定の中の「この教材の きろく」・CSV・共通画面');
  const kp = await ctx.newPage(); watch(kp);
  await kp.goto(url('cashless-app.html'));
  const LEG_QR = { timestamp: new Date(Date.now() - 2 * 86400000).toISOString(), appId: 'cashless-app', activity: 'cashless-qr', inputMethod: null, schemaVersion: 1, payload: { result: 'completed', level: 'normal', shop: 'パンや', amount: 300, balanceBefore: 1000, balanceAfter: 700, shortfallRetries: 1, amountRetries: 2, wrongShopShown: true, wrongShopPayAttempts: 1, checkPractice: true } };
  await kp.evaluate(([leg, fr]) => { localStorage.clear(); localStorage.setItem('cashless_log', JSON.stringify([leg])); localStorage.setItem('donomana-cashless-settings-v1', JSON.stringify({ level: 'easy', voice: false, sound: false, friendNames: [fr, 'ともだち2', 'ともだち3', 'ともだち4'] })); }, [LEG_QR, MARK_FRIEND]);
  await kp.reload(); await kp.waitForSelector('#goTransfer');
  const visible = sel => kp.evaluate(s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return !e.closest('[hidden]') && cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; }, sel);
  check('体験中の画面(ホーム)には記録の入口(この教材の きろく)が出ない', (await visible('#recordViewBtn')) === false && (await visible('#recordSheet')) === false);
  // そうきん: ともだち1(名前=目印) → かんたんな金額 → そうきん(教材の「ふれる まで まつ」時間のあとで押す)
  await kp.waitForTimeout(1500);
  await kp.locator('#goTransfer').click(); await kp.waitForTimeout(1200);
  check('体験中の画面(そうきん)にも記録の入口が出ない', (await visible('#recordViewBtn')) === false);
  await kp.locator('.friend-btn[data-friend="1"]').click(); await kp.waitForTimeout(1200);
  await kp.locator('.amount-choice').first().click(); await kp.waitForTimeout(1200);
  await kp.locator('#tfSend').click(); await kp.waitForTimeout(1500);
  // そうきんには「ばんごう」の確認がつく: 1回だけ わざと ちがう ばんごうを えらび、そのあと ただしい ばんごうを えらぶ
  let wrongDone = false, seenCodes = [], wrongPicked = [];
  for (let step = 0; step < 14; step++) {
    const scr = (await kp.evaluate(() => cashlessTest.state())).screen;
    if (scr === 'otp-notice') { const c = await kp.evaluate(() => document.getElementById('otpNoticeCode').textContent.replace(/\s/g, '')); seenCodes.push(c); await kp.locator('#otpSeen').click(); }
    else if (scr === 'otp-input') {
      const code = seenCodes[seenCodes.length - 1];
      const texts = await kp.locator('.otp-choice').allTextContents();
      const want = !wrongDone ? texts.findIndex(t => t.replace(/\s/g, '') !== code) : texts.findIndex(t => t.replace(/\s/g, '') === code);
      if (!wrongDone) { wrongDone = true; wrongPicked.push(texts[want].replace(/\s/g, '')); }
      await kp.locator('.otp-choice').nth(want).click();
    }
    else if (/^tf-conf/.test(scr) || scr === 'tf-confirm') await kp.locator('#tfSend').click();
    else if (scr === 'done' || /done/.test(scr)) break;
    else if (scr === 'tf-amount' ) break;
    await kp.waitForTimeout(1300);
  }
  let sent = (await kp.evaluate(() => cashlessTest.state())).screen;
  const klog = await kp.evaluate(() => JSON.parse(localStorage.getItem('cashless_log') || '[]'));
  check('実操作: ばんごう(1回まちがい)とそうきんが保存された(旧記録 + 2件)', klog.length === 3 && klog.some(e => e.activity === 'cashless-otp' && e.payload.wrongAttempts === 1) && klog.some(e => e.activity === 'cashless-transfer'), [sent, klog.map(e => e.activity)]);
  check('★送金相手の名前(目印)と、えらんだ・みた ばんごうは保存(ログ全体)に出ない・番号だけ', !JSON.stringify(klog).includes('ひみつ') && seenCodes.concat(wrongPicked).every(c => !JSON.stringify(klog).includes(c)) && typeof klog.find(e => e.activity === 'cashless-transfer').payload.recipientNo === 'number', [seenCodes, wrongPicked]);
  const kexp = klog.map(e => CL.getProcessRows(e).map(r => r.label + ' ' + r.value));
  // 設定 → この教材の きろく
  await kp.evaluate(() => { try { document.getElementById('donomanaHomeBtn') && 0; } catch (e) { } });
  await kp.locator('#donomanaA11yBtn').click(); await kp.waitForTimeout(300);   // 画面の隅の「⚙」から せってい を ひらく
  await kp.locator('#donomanaSettingsProxy').click(); await kp.waitForTimeout(500);
  check('設定の中に「この教材の きろく」の入口がある(既存の件数表示・全削除も残る)', (await visible('#recordViewBtn')) === true && (await visible('#recordClearBtn')) === true && (await kp.locator('#recordViewBtn').textContent()).includes('この教材の きろく') && (await kp.locator('#recordCount').textContent()).includes('3けん'));
  await kp.locator('#recordViewBtn').click(); await kp.waitForTimeout(300);
  check('「この教材の きろく」の画面が開く(設定は閉じる)', (await visible('#recordSheet')) === true && (await visible('#settingsSheet')) === false);
  const cards = await kp.evaluate(() => [...document.querySelectorAll('#recordList .rec-card')].map(c => [...c.children].map(x => x.textContent)));
  check('一覧: 3件・新しい記録が上・過程の行は共有モジュールと同じ文言', cards.length === 3 && [0, 1, 2].every(i => eq(cards[i].slice(2), kexp[2 - i])) && cards[0][1] === CL.SECTION_TITLE, cards);
  check('一覧: 旧記録(QR)に 金額・店・いれなおし(回数)が出る・順序の表現(N回目)はない', cards[2].join('\n').includes('いれなおし 金額 2回・おかねが たりなくて 1回') && !/回目|かいめ/.test(cards.flat().join('\n')), cards[1]);
  check('★一覧に送金相手の名前(目印)・番号は出ない', !cards.flat().join('\n').includes('ひみつ') && !cards.flat().join('\n').includes('あいて') && seenCodes.concat(wrongPicked).every(c => !cards.flat().join('\n').replace(/\s/g, '').includes(c)));
  const csvK = await readDownload(kp, () => kp.locator('#recordCsvBtn').click());
  const kr = parseCsv(csvK).filter(r => r.length > 1);
  check('CSV: 見出し(日付,時刻,たいけん,レベル,きんがく,かてい)・2件・過程の列は共有モジュールと同じ', eq(kr[0], CL.CSV_HEADER) && kr.length === 4 && [1, 2, 3].every(i => kr[i][5] === CL.processCsvText(klog[i - 1])), kr);
  check('★CSVに送金相手の名前(目印)・ばんごうは出ない', !csvK.includes('ひみつ') && seenCodes.concat(wrongPicked).every(c => !csvK.replace(/\s/g, '').includes(c)));
  await kp.locator('#recordClose').click(); await kp.waitForTimeout(300);
  check('「せっていに もどる」で設定へ戻る(きろくの画面は閉じる)', (await visible('#settingsSheet')) === true && (await visible('#recordSheet')) === false);
  // 共通画面
  await openCommon();
  const kc = cardsOf('キャッシュレス'); const nk = await kc.count();
  const commonK = []; for (let i = 0; i < nk; i++) { await kc.nth(i).click(); commonK.push((await modalRows()).join('\n')); await cp.keyboard.press('Escape'); }
  check('共通画面: 3件が読める・既存の要約文(そうきん / ばんごう / QR)は不変', nk === 3 && commonK.some(t => t.includes('ばんごうを いれました')) && commonK.some(t => t.includes('そうきんで') && t.includes('円 おくりました')) && commonK.some(t => t.includes('QRコードで 300円 はらいました')), commonK.map(t => t.slice(0, 60)));
  check('共通画面: 過程の行が教材内と同じ文言(QR: いれなおし・ちがう おみせ・かくにん)', commonK.some(t => t.includes('いれなおし') && t.includes('金額 2回・おかねが たりなくて 1回') && t.includes('ちがう おみせの QR') && t.includes('かくにん')), commonK);
  check('★共通画面に送金相手の名前(目印)は出ない', !commonK.join('\n').includes('ひみつ'));
  const commonKCsv = await (async () => { await kc.first().click(); const t = await readDownload(cp, () => cp.locator('.detail-csv-actions button').first().click()); await cp.keyboard.press('Escape'); return t; })();
  check('共通のCSV == 教材内のCSV(過程の列まで同じ)', eq(parseCsv(commonKCsv).filter(r => r.length > 1), kr));

  // ════════════════ C. なぞり書き(変更なしの確認) ════════════════
  section('C. なぞり書き: 共通画面の詳細に自由文字(allChars)が出ない・教材内/CSVは既存仕様のまま');
  const np = await ctx.newPage(); watch(np);
  await np.goto(url('nazori-app.html'));
  const NREC = { id: 'session_1', sessionId: 's1', timestamp: new Date(Date.now() - 3600000).toISOString(), mode: 'single', isComplete: true, allChars: MARK_CHARS, charCount: 5, sessionDone: 5, sessionTotal: 5, startTime: new Date(Date.now() - 7200000).toISOString(), durationMin: 2, charImages: [{ char: 'ひ', image: null }] };
  await np.evaluate(r => { localStorage.clear(); localStorage.setItem('nazori_records', JSON.stringify([r])); }, NREC);
  await np.reload();
  const nHtml = await np.evaluate(() => (document.body.innerText || ''));
  // 束4c: 記録の入口は、「活動記録」タブから「設定の中の📋 この教材の きろく」(→パスコードの画面)へ移った
  await np.locator('#donomanaA11yBtn').click();
  await np.locator('#donomanaSettingsProxy').click(); await np.waitForTimeout(500);
  await np.locator('#recordViewBtn').click(); await np.waitForTimeout(300);
  for (const k of ['1', '2', '3', '4']) await np.locator(`button[onclick="pcKey('${k}')"]`).click();   // 活動記録は初期の暗証番号(1234)で開く
  await np.waitForTimeout(500);
  const nTxt = await np.evaluate(() => document.getElementById('recordsModal').innerText);
  check('教材内の活動記録は既存仕様のまま(練習した文字が表示される)', nTxt.includes(MARK_CHARS), nTxt.slice(0, 80));
  const nCsv = await readDownload(np, () => np.locator('#exportRecordsBtn').click());
  check('教材内CSVは既存仕様のまま(allChars の列を含む)', nCsv.includes(MARK_CHARS));
  await openCommon();
  const nc = cardsOf('なぞり書き練習ツール'); const nn = await nc.count();
  let commonN = ''; for (let i = 0; i < nn; i++) { await nc.nth(i).click(); commonN += (await modalRows()).join('\n') + '\n'; await cp.keyboard.press('Escape'); }
  const nCommonCard = await nc.evaluateAll(els => els.map(e => e.innerText).join('\n'));
  check('★共通画面の詳細・一覧に自由文字(allChars)が出ない', nn >= 1 && !commonN.includes(MARK_CHARS) && !nCommonCard.includes(MARK_CHARS) && !commonN.includes('ひみつ'), [nn, commonN.slice(0, 120)]);
  check('共通画面の詳細は既存どおり(画像の有無など)・共有モジュールの行と一致', NZ.getDetailRows(NREC).every(r => commonN.includes(r.label)), NZ.getDetailRows(NREC));

  check('ページエラーなし', errors.length === 0, errors);
  await browser.close();
  console.log(`\n${pass + fail} checks run, ${pass} passed, ${fail} failed.`);
  console.log(fail === 0 ? 'ALL PASS.' : 'FAILURES PRESENT.');
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.log('HARNESS ERROR', e.message); process.exit(2); });
