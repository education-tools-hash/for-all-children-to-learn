/*
 * どのまな みるとひろがる — Record Process Detail / CSV Shared Logic
 * (Phase LEARNING-RECORD-PROCESS-PHASE-D)
 *
 * miru-hirogaru-app.html（教材内「きろく」・CSV）と learning-records.html（共通「学習のきろく」）が
 * 過程行の組み立てを**同一関数**として共有する。保存形式は変えない。miru_hirogaru_log は
 * 「1反応=1レコード」{time, level, target, inputMethod, responseTime, dwellDuration, activationCount}。
 *
 * ■ 活動のまとめ方: 並びの順に、同じ level・直前の記録から5分以内の連続した記録を1つの活動にする
 *   （教材内「きろく」のセッションと同じ条件）。過程行は、その活動の最後の記録にだけ付く。
 * ■ 過程行は対象（おもちゃ）ごと: 何回反応したか、さいしょの反応が何秒だったか。間違いの概念はない。
 * ■ target は固定の6つ以外は「ほかの おもちゃ」とまとめる（自由入力は出さない）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.donomanaMiruHirogaruRecordDetail = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var VERSION = '1.0.0';
  var GAP_MS = 5 * 60 * 1000;
  var ROW_CAP = 60;
  var SECTION_TITLE = 'はんのうの かてい';
  var CSV_PROCESS_HEADER = 'はんのうのかてい';
  var CSV_PROCESS_JOINER = ' / ';
  var TOYS = { 'たいこ': 1, 'ピアノ': 1, 'ベル': 1, 'びっくりばこ': 1, 'くまさん': 1, 'きしゃ': 1 };
  var OTHER = 'ほかの おもちゃ';
  var INPUT_LABEL = { touch: 'タッチ', click: 'タッチ', gaze: 'しせん', switch: 'スイッチ', keyboard: 'キーボード' };

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function validEntry(e) { return !!e && typeof e === 'object' && !Array.isArray(e) && typeof e.target === 'string'; }
  function tms(e) { var t = new Date(e && e.time).getTime(); return isNaN(t) ? null : t; }
  function secText(ms) { return (Math.round(ms / 100) / 10).toFixed(1); }

  function groupSessions(log) {
    var out = [], cur = null, lastLevel = null, lastT = null;
    (Array.isArray(log) ? log : []).forEach(function (e, idx) {
      if (!validEntry(e)) return;
      var t = tms(e);
      var startsNew = !cur || lastLevel !== e.level || (t !== null && lastT !== null && (t - lastT) > GAP_MS);
      if (startsNew) { cur = { startIdx: idx, endIdx: idx, entries: [] }; out.push(cur); }
      cur.entries.push(e); cur.endIdx = idx;
      lastLevel = e.level; lastT = t;
    });
    return out;
  }
  function sessionRows(sess) {
    var order = [], by = {};
    sess.entries.forEach(function (e) {
      var name = TOYS[e.target] ? e.target : OTHER;
      if (!by[name]) { by[name] = { name: name, n: 0, first: null }; order.push(name); }
      by[name].n++;
      if (by[name].first === null && isNum(e.responseTime)) by[name].first = e.responseTime;
    });
    var rows = order.slice(0, ROW_CAP).map(function (name) {
      var b = by[name];
      var v = b.name + ' に ' + b.n + 'かい はんのうした';
      if (b.first !== null) v += '（さいしょは ' + secText(b.first) + 'びょう）';
      return { label: 'はんのう', value: v };
    });
    return rows;
  }
  function getSessionRows(entries) {
    var rows = [];
    groupSessions(entries).forEach(function (s) { rows = rows.concat(sessionRows(s)); });
    return rows;
  }
  function sameEntry(a, b) { return !!a && !!b && JSON.stringify(a) === JSON.stringify(b); }
  function getProcessRows(entry, allRecords) {
    if (!validEntry(entry) || !Array.isArray(allRecords)) return [];
    var g = groupSessions(allRecords);
    for (var i = 0; i < g.length; i++) {
      if (sameEntry(allRecords[g[i].endIdx], entry)) return sessionRows(g[i]);
    }
    return [];
  }
  function processCsvText(rows) { return (rows || []).map(function (r) { return r.label + ' ' + r.value; }).join(CSV_PROCESS_JOINER); }
  function processCsvCells(log) {
    var cells = new Array(Array.isArray(log) ? log.length : 0);
    for (var i = 0; i < cells.length; i++) cells[i] = '';
    groupSessions(log).forEach(function (s) { cells[s.endIdx] = processCsvText(sessionRows(s)); });
    return cells;
  }

  // miru-hirogaru-app.html の CSV と同一の8列＋末尾に過程列を1列追加（計9列）。
  var CSV_HEADER = ['日付', '時刻', 'レベル', '対象', '入力方法', '反応時間ms', '注視時間ms', '反応回数', CSV_PROCESS_HEADER];
  function formatCsvDateTime(v) {
    try {
      if (v === null || v === undefined || v === '') return { date: '', time: '' };
      var d = (v instanceof Date) ? v : new Date(v);
      if (isNaN(d.getTime())) return { date: String(v), time: '' };
      var q = function (n) { return n < 10 ? '0' + n : String(n); };
      return { date: d.getFullYear() + '.' + q(d.getMonth() + 1) + '.' + q(d.getDate()), time: q(d.getHours()) + ':' + q(d.getMinutes()) + ':' + q(d.getSeconds()) };
    } catch (e) { return { date: '', time: '' }; }
  }
  function buildDetailCsvRows(log) {
    var rows = [CSV_HEADER.slice()];
    var list = Array.isArray(log) ? log : [];
    var cells = processCsvCells(list);
    list.forEach(function (e, i) {
      if (!e || typeof e !== 'object' || Array.isArray(e)) return;
      var dt = formatCsvDateTime(e.time);
      rows.push([dt.date, dt.time, 'レベル' + e.level, e.target, INPUT_LABEL[e.inputMethod] || e.inputMethod, e.responseTime,
        (e.dwellDuration === null || e.dwellDuration === undefined) ? '' : e.dwellDuration, e.activationCount, cells[i]]);
    });
    return rows;
  }
  return {
    VERSION: VERSION, SECTION_TITLE: SECTION_TITLE, CSV_PROCESS_HEADER: CSV_PROCESS_HEADER, CSV_PROCESS_JOINER: CSV_PROCESS_JOINER,
    ROW_CAP: ROW_CAP, groupSessions: groupSessions, getSessionRows: getSessionRows,
    getProcessRows: getProcessRows, getDetailRows: getProcessRows, processCsvText: processCsvText,
    processCsvCells: processCsvCells, CSV_HEADER: CSV_HEADER, formatCsvDateTime: formatCsvDateTime,
    buildDetailCsvRows: buildDetailCsvRows
  };
});
