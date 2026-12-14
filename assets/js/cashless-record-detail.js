/*
 * どのまな キャッシュレス — Record Process Detail / CSV Shared Logic
 * (Phase LEARNING-RECORD-PROCESS-PHASE-E)
 *
 * cashless-app.html（設定の中の「この教材の きろく」）と learning-records.html（共通「学習のきろく」）が、
 * 過程の行とCSV行の組み立てを**同一関数**として共有する（他の過程記録モジュールと同じ方式）。
 *
 * 保存形式（cashless-app.html の saveActivityRecord / saveOtpRecord。1回の体験の完了 = 1レコード）:
 *   activity: 'cashless-barcode' | 'cashless-qr' | 'cashless-transfer' | 'cashless-otp' | 'cashless-charge'
 *   payload: level, shop(練習用の固定の店名), item(固定の品名・バーコードのみ), amount, balanceBefore, balanceAfter,
 *     shortfallRetries(残高が足りず選びなおした回数), amountRetries(金額を入れなおした回数), capRetries(上限を超えて選びなおした回数),
 *     wrongShopShown / wrongShopPayAttempts(QR), digits / inputMode / wrongAttempts / otpReissues / scenarioShown / didShareCode / shareAttempts / expiredShown(ばんごう)
 * 順序は保存されていないため、「N回目にできた」とは表さず、「回数」だけを表す（例: 「いれなおし 金額 1回」）。
 * 入力した番号そのもの・送金相手の名前(番号 recipientNo も)は、過程の行・CSVに出さない。ここで読むのは上の固定項目だけ。
 *
 * Runtime: ブラウザ(window.donomanaCashlessRecordDetail)とNode.js(require)の両方で動作。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.donomanaCashlessRecordDetail = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.0.0';
  var SECTION_TITLE = 'たいけんの かてい';
  var CSV_PROCESS_JOINER = ' / ';
  var CSV_PROCESS_HEADER = 'かてい';
  var CSV_HEADER = ['日付', '時刻', 'たいけん', 'レベル', 'きんがく', CSV_PROCESS_HEADER];

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function payloadOf(entry) { return (entry && typeof entry === 'object' && entry.payload && typeof entry.payload === 'object') ? entry.payload : {}; }
  function yen(v) { return Math.floor(v) + '円'; }
  function times(v) { return Math.floor(v) + '回'; }
  // 固定の練習用の言葉(店名・品名)だけを通す。長すぎる・制御文字を含むものは出さない。
  function safeWord(v) {
    if (typeof v !== 'string') return '';
    var t = v.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    return (t.length >= 1 && t.length <= 20) ? t : '';
  }

  var HOW = {
    'cashless-barcode': 'バーコードで はらう',
    'cashless-qr': 'QRコードで はらう',
    'cashless-transfer': 'そうきん',
    'cashless-otp': 'ばんごうを いれる',
    'cashless-charge': 'チャージ'
  };
  var LEVEL = { easy: 'かんたん', normal: 'ふつう', hard: 'むずかしい' };
  function howOf(entry) {
    var a = (entry && typeof entry.activity === 'string') ? entry.activity : '';
    return HOW[a] || 'キャッシュレス';
  }

  // 体験のあらまし(たいけん・レベル・きんがく)。CSVでは専用の列に出す。
  function getFactRows(entry) {
    var p = payloadOf(entry), rows = [];
    rows.push({ label: 'たいけん', value: howOf(entry) });
    if (typeof p.level === 'string' && LEVEL[p.level]) rows.push({ label: 'レベル', value: LEVEL[p.level] });
    if (isNum(p.amount)) rows.push({ label: 'きんがく', value: yen(p.amount) });
    return rows;
  }

  // 過程の行(店・品・残り・いれなおし・ばんごうの場面など)。回数の表現だけを使う。
  function getStepRows(entry) {
    var p = payloadOf(entry), a = (entry && typeof entry.activity === 'string') ? entry.activity : '', rows = [];
    var shop = safeWord(p.shop), item = safeWord(p.item);
    if (a === 'cashless-barcode' || a === 'cashless-qr') {
      if (shop) rows.push({ label: 'おみせ', value: shop });
      if (item) rows.push({ label: 'しなもの', value: item });
    }
    if (a === 'cashless-otp') {
      if (p.context === 'transfer') rows.push({ label: 'どこで', value: 'そうきんの とき' });
      else if (p.context === 'qr') rows.push({ label: 'どこで', value: 'QRの とき' });
      if (isNum(p.digits)) rows.push({ label: 'けたすう', value: Math.floor(p.digits) + 'けた' });
      if (p.inputMode === 'keypad') rows.push({ label: 'いれかた', value: 'かずの ボタンで いれた' });
      else if (p.inputMode === 'choose') rows.push({ label: 'いれかた', value: 'えらんで いれた' });
      rows.push({ label: 'まちがい', value: isNum(p.wrongAttempts) && p.wrongAttempts > 0 ? times(p.wrongAttempts) : 'なし' });
      if (isNum(p.otpReissues) && p.otpReissues > 0) rows.push({ label: 'あたらしい ばんごう', value: times(p.otpReissues) });
      if (p.scenarioShown === true) {
        var v = (p.didShareCode === true) ? '「おしえる」を えらんだ（えらびなおし）' : '「おしえない」を えらんだ';
        if (p.didShareCode === true && isNum(p.shareAttempts) && p.shareAttempts > 0) v = '「おしえる」を ' + times(p.shareAttempts) + ' えらんだ（えらびなおし）';
        rows.push({ label: 'しらない ひとの ばめん', value: v });
      }
      if (p.expiredShown === true) rows.push({ label: 'じかんぎれ', value: 'でた' });
      return rows;
    }
    if (isNum(p.balanceBefore) && isNum(p.balanceAfter)) rows.push({ label: 'のこりの おかね', value: yen(p.balanceBefore) + ' → ' + yen(p.balanceAfter) });
    var re = [];
    if (isNum(p.amountRetries) && p.amountRetries > 0) re.push('金額 ' + times(p.amountRetries));
    if (isNum(p.shortfallRetries) && p.shortfallRetries > 0) re.push('おかねが たりなくて ' + times(p.shortfallRetries));
    if (isNum(p.capRetries) && p.capRetries > 0) re.push('うえを こえて ' + times(p.capRetries));
    rows.push({ label: 'いれなおし', value: re.length ? re.join('・') : 'なし' });
    if (a === 'cashless-qr') {
      if (p.wrongShopShown === true) {
        rows.push({ label: 'ちがう おみせの QR', value: (isNum(p.wrongShopPayAttempts) && p.wrongShopPayAttempts > 0) ? 'でた（まちがえて はらおうとした ' + times(p.wrongShopPayAttempts) + '）' : 'でた（はらわなかった）' });
      }
      if (p.checkPractice === true) rows.push({ label: 'かくにん', value: 'おみせの なまえを たしかめる れんしゅう' });
    }
    return rows;
  }

  // 教材内の記録・共通画面が出す、体験1回ぶんの過程の行(あらまし + 過程)。
  function getProcessRows(entry) { return getFactRows(entry).concat(getStepRows(entry)); }
  function getDetailRows(entry) { return getProcessRows(entry); }
  function processCsvText(entry) {
    return getStepRows(entry).map(function (r) { return r.label + ' ' + r.value; }).join(CSV_PROCESS_JOINER);
  }
  function summaryText(entry) {
    var p = payloadOf(entry), a = (entry && typeof entry.activity === 'string') ? entry.activity : '';
    var t = howOf(entry);
    if (isNum(p.amount)) t += '　' + yen(p.amount);
    return t;
  }
  function formatCsvDateTime(timeValue) {
    try {
      if (timeValue === null || timeValue === undefined || timeValue === '') return { date: '', time: '' };
      var d = (timeValue instanceof Date) ? timeValue : new Date(timeValue);
      if (isNaN(d.getTime())) return { date: String(timeValue), time: '' };
      var q = function (n) { return n < 10 ? '0' + n : String(n); };
      return { date: d.getFullYear() + '.' + q(d.getMonth() + 1) + '.' + q(d.getDate()), time: q(d.getHours()) + ':' + q(d.getMinutes()) + ':' + q(d.getSeconds()) };
    } catch (e) { return { date: '', time: '' }; }
  }
  function buildDetailCsvRows(log) {
    var rows = [CSV_HEADER.slice()];
    (Array.isArray(log) ? log : []).forEach(function (entry) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
      var dt = formatCsvDateTime(entry.timestamp), p = payloadOf(entry);
      rows.push([dt.date, dt.time, howOf(entry), (typeof p.level === 'string' && LEVEL[p.level]) ? LEVEL[p.level] : '', isNum(p.amount) ? p.amount : '', processCsvText(entry)]);
    });
    return rows;
  }

  return {
    VERSION: VERSION,
    SECTION_TITLE: SECTION_TITLE,
    CSV_HEADER: CSV_HEADER,
    CSV_PROCESS_HEADER: CSV_PROCESS_HEADER,
    CSV_PROCESS_JOINER: CSV_PROCESS_JOINER,
    getFactRows: getFactRows,
    getStepRows: getStepRows,
    getProcessRows: getProcessRows,
    getDetailRows: getDetailRows,
    processCsvText: processCsvText,
    summaryText: summaryText,
    formatCsvDateTime: formatCsvDateTime,
    buildDetailCsvRows: buildDetailCsvRows
  };
});
