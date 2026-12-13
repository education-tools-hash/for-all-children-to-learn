/*
 * どのまな じゅんばんにみよう — Record Process Detail / CSV Shared Logic
 * (Phase LEARNING-RECORD-PROCESS-PHASE-D)
 *
 * junban-miyou-app.html（教材内「きろく」・CSV）と learning-records.html（共通「学習のきろく」）が
 * 過程行の組み立てを**同一関数**として共有する。保存形式は変えない。junban_miyou_log は
 * 「1ステップ(のせた1回)=1レコード」{time, level, passenger, sequenceIndex, sequenceLength,
 *  inputMethod, responseTime, dwellDuration, trialIndex} で、活動への束ね方は表示側で行う。
 *
 * ■ 活動のまとめ方: 並びの順に、同じ level・直前の記録から5分以内の連続した記録を1つの活動にする
 *   （教材内「きろく」のセッションと同じ条件）。過程行は、その活動の最後の記録にだけ付く。
 * ■ 間違いの概念がない教材なので、正解・不正解の語は作らない。順序の進みと反応時間だけを言葉にする。
 * ■ なかまの名前は固定の5つ以外は「なかま」とする（自由入力は出さない）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.donomanaJunbanRecordDetail = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var VERSION = '1.0.0';
  var GAP_MS = 5 * 60 * 1000;
  var ROW_CAP = 60;
  var SECTION_TITLE = 'じゅんばんの かてい';
  var CSV_PROCESS_HEADER = 'じゅんばんのかてい';
  var CSV_PROCESS_JOINER = ' / ';
  var PASSENGERS = { 'うさぎ': 1, 'ねこ': 1, 'いぬ': 1, 'くま': 1, 'ひよこ': 1 };
  var INPUT_LABEL = { touch: 'タッチ', click: 'タッチ', gaze: 'しせん', switch: 'スイッチ', keyboard: 'キーボード' };

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function validEntry(e) { return !!e && typeof e === 'object' && !Array.isArray(e) && isNum(e.sequenceIndex) && isNum(e.sequenceLength); }
  function tms(e) { var t = new Date(e && e.time).getTime(); return isNaN(t) ? null : t; }
  function secText(ms) { return (Math.round(ms / 100) / 10).toFixed(1); }

  // log の各要素を活動へ束ねる。戻り値: [{ startIdx, endIdx, entries }]（idx は log 上の位置）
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

  function stepRow(e) {
    var who = PASSENGERS[e.passenger] ? e.passenger : 'なかま';
    var value = who + '：' + e.sequenceIndex + '/' + e.sequenceLength + ' まで すすんだ';
    if (isNum(e.responseTime)) value += '（はんのう ' + secText(e.responseTime) + 'びょう）';
    return { label: (isNum(e.trialIndex) ? e.trialIndex : '') + 'かいめ', value: value };
  }
  function sessionRows(sess) {
    var rows = sess.entries.slice(0, ROW_CAP).map(stepRow);
    if (sess.entries.length > ROW_CAP) rows.push({ label: 'ほか', value: (sess.entries.length - ROW_CAP) + ' かいは きろくしていません' });
    return rows;
  }
  // 教材内「きろく」の1セッション分（entries は並びの順の記録）
  function getSessionRows(entries) {
    var g = groupSessions(entries);
    var rows = [];
    g.forEach(function (s) { rows = rows.concat(sessionRows(s)); });
    return rows;
  }
  function sameEntry(a, b) { return !!a && !!b && JSON.stringify(a) === JSON.stringify(b); }
  // 共通詳細(1記録ぶん)用。allRecords は同じ教材の全記録（保存順）。活動の最後の記録のときだけ過程行を返す。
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

  // junban-miyou-app.html の CSV と同一の10列＋末尾に過程列を1列追加（計11列）。
  var CSV_HEADER = ['日付', '時刻', 'レベル', 'なかま', 'じゅんばん', 'ぜんたい数', '入力方法', '反応時間ms', '注視時間ms', 'trial', CSV_PROCESS_HEADER];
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
      rows.push([dt.date, dt.time, e.level, e.passenger, e.sequenceIndex, e.sequenceLength,
        INPUT_LABEL[e.inputMethod] || e.inputMethod, e.responseTime,
        (e.dwellDuration === null || e.dwellDuration === undefined) ? '' : e.dwellDuration, e.trialIndex, cells[i]]);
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
