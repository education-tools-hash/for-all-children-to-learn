/*
 * どのまな はんばいかい レジ — Record Process Detail / CSV Shared Logic
 * (Phase LEARNING-RECORD-PROCESS-PHASE-A)
 *
 * register-app.html（教材内「きろく」）と learning-records.html（共通「学習のきろく」）
 * が同一の過程行・CSV行の組み立て関数を共有する。
 *
 * 保存形式（register_log の payload。既存フィールドは無変更）:
 *   itemCount, totalAmount, paymentReceived, change, items[] ... 既存
 *   process:{events:[{k, n?}], eventsOmitted?, corrections, durationSec} ... 追加
 *     events : カート操作の順序。k = 'add'(入れた) | 'inc'(1こ ふやした) |
 *              'dec'(1こ へらした) | 'del'(消した) | 'reset'(カートをリセット)。
 *              n は商品名（既存 items[].name と同じ範囲の情報）。
 *     eventsOmitted : 上限を超えて記録しなかった操作の件数（超えた分は件数のみ）
 *     corrections   : 支払い入力で ⌫(del) により実際に1桁消した回数
 *     durationSec   : 最初の商品追加から会計完了までの秒数
 * 旧記録には process が無く、その場合は過程行を一切出さない。
 *
 * Runtime: ブラウザ(window.donomanaRegisterRecordDetail)とNode.js(require)の両方で動作。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.donomanaRegisterRecordDetail = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.0.0';
  var EVENTS_MAX = 40;
  var CSV_PROCESS_HEADER = 'かいけいのかてい';
  var CSV_PROCESS_JOINER = ' / ';
  var KINDS = { add: 1, inc: 1, dec: 1, del: 1, reset: 1 };

  function validProcess(p) {
    if (!p || typeof p !== 'object') return null;
    var pr = p.process;
    if (!pr || typeof pr !== 'object' || Array.isArray(pr) || !Array.isArray(pr.events)) return null;
    return pr;
  }

  function nameOf(e) {
    return (typeof e.n === 'string' && e.n !== '') ? e.n : '（しょうひん）';
  }

  // 連続して同じ商品を「入れた」ものは「○○×2 を入れた」へまとめる。
  function eventParts(events) {
    var parts = [];
    var i = 0;
    var list = events.filter(function (e) { return e && typeof e === 'object' && KINDS[e.k] === 1; });
    while (i < list.length) {
      var e = list[i];
      if (e.k === 'add') {
        var n = 1;
        while (i + n < list.length && list[i + n].k === 'add' && nameOf(list[i + n]) === nameOf(e)) n++;
        parts.push(nameOf(e) + (n > 1 ? '×' + n : '') + ' を入れた');
        i += n;
        continue;
      }
      if (e.k === 'inc') parts.push(nameOf(e) + ' を1こ ふやした');
      else if (e.k === 'dec') parts.push(nameOf(e) + ' を1こ へらした');
      else if (e.k === 'del') parts.push(nameOf(e) + ' を消した');
      else if (e.k === 'reset') parts.push('ぜんぶ 消した');
      i++;
    }
    return parts;
  }

  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  // 教材内・共通詳細・CSVの3経路が共有する唯一の組み立て関数（1会計=1行）。
  function getProcessRows(entry) {
    if (!entry || typeof entry !== 'object') return [];
    var p = (entry.payload && typeof entry.payload === 'object') ? entry.payload : {};
    var pr = validProcess(p);
    if (!pr) return [];
    var parts = eventParts(pr.events);
    if (isNum(pr.eventsOmitted) && pr.eventsOmitted > 0) {
      parts.push('（このほか ' + Math.floor(pr.eventsOmitted) + '回の操作は きろくしていません）');
    }
    if (isNum(p.paymentReceived)) {
      var pay = 'おあずかり ' + p.paymentReceived + '円';
      if (isNum(pr.corrections) && pr.corrections > 0) pay += '（なおし ' + Math.floor(pr.corrections) + '回）';
      parts.push(pay);
    }
    if (isNum(p.change)) parts.push('おつり ' + p.change + '円');
    if (parts.length === 0) return [];
    return [{ label: 'かいけいの かてい', value: parts.join(' → ') }];
  }

  // CSV Formula Injection対策（商品名は教師の自由入力、register-app.html registerCsvSafeCell と同方式）。
  function csvSafeCell(value) {
    var s = (value === undefined || value === null) ? '' : String(value);
    return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  }

  function processCsvText(entry) {
    return csvSafeCell(getProcessRows(entry).map(function (r) { return r.value; }).join(CSV_PROCESS_JOINER));
  }

  function getDetailRows(entry) {
    return getProcessRows(entry);
  }

  function formatItems(items, nameSafeFn) {
    if (!Array.isArray(items) || items.length === 0) return 'なし';
    var safe = typeof nameSafeFn === 'function' ? nameSafeFn : function (v) { return v; };
    return items.map(function (it) {
      var name = safe((it && it.name) || '');
      var qty = (it && typeof it.quantity === 'number') ? it.quantity : '';
      var subtotal = (it && typeof it.subtotal === 'number') ? it.subtotal.toLocaleString() : '';
      return name + '×' + qty + '（' + subtotal + '円）';
    }).join('／');
  }

  // register-app.html exportRegisterRecordsCSV() と同一の7列＋末尾に過程列を1列追加（計8列）。
  var CSV_HEADER = ['日付', '時刻', '購入内容', '商品点数', '合計金額', 'おあずかり', 'おつり', CSV_PROCESS_HEADER];

  function formatCsvDateTime(timeValue) {
    try {
      if (timeValue === null || timeValue === undefined || timeValue === '') return { date: '', time: '' };
      var d = (timeValue instanceof Date) ? timeValue : new Date(timeValue);
      if (isNaN(d.getTime())) return { date: String(timeValue), time: '' };
      var q = function (n) { return n < 10 ? '0' + n : String(n); };
      return {
        date: d.getFullYear() + '.' + q(d.getMonth() + 1) + '.' + q(d.getDate()),
        time: q(d.getHours()) + ':' + q(d.getMinutes()) + ':' + q(d.getSeconds())
      };
    } catch (e) {
      return { date: (timeValue === null || timeValue === undefined) ? '' : String(timeValue), time: '' };
    }
  }

  function buildDetailCsvRows(log) {
    var rows = [CSV_HEADER.slice()];
    (log || []).forEach(function (entry) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
      var p = (entry.payload && typeof entry.payload === 'object') ? entry.payload : {};
      var dt = formatCsvDateTime(entry.timestamp);
      rows.push([
        dt.date, dt.time,
        formatItems(p.items, csvSafeCell),
        (typeof p.itemCount === 'number') ? p.itemCount : '',
        (typeof p.totalAmount === 'number') ? p.totalAmount : '',
        (typeof p.paymentReceived === 'number') ? p.paymentReceived : '',
        (typeof p.change === 'number') ? p.change : '',
        processCsvText(entry)
      ]);
    });
    return rows;
  }

  return {
    VERSION: VERSION,
    EVENTS_MAX: EVENTS_MAX,
    CSV_PROCESS_HEADER: CSV_PROCESS_HEADER,
    CSV_PROCESS_JOINER: CSV_PROCESS_JOINER,
    getProcessRows: getProcessRows,
    processCsvText: processCsvText,
    csvSafeCell: csvSafeCell,
    getDetailRows: getDetailRows,
    CSV_HEADER: CSV_HEADER,
    formatCsvDateTime: formatCsvDateTime,
    buildDetailCsvRows: buildDetailCsvRows
  };
});
