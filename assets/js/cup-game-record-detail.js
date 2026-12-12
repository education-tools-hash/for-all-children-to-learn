/*
 * どのまな どこかな？カップゲーム — Record Process Detail / CSV Shared Logic
 * (Phase LEARNING-RECORD-PROCESS-PHASE-C)
 *
 * cup_game.html（教材内「きろく」・CSV）と learning-records.html（共通「学習のきろく」）が
 * 過程行・CSV行の組み立てを**同一関数**として共有する（Phase A/B と同じ方式）。
 *
 * 保存形式（cup_game_log の payload。1セッション=1レコード、試行ごとに追記して更新）:
 *   cups(カップの数), total(試行数), correct(せいかい数)
 *   trials[{target, selected, isCorrect, responseTimeMs}]（target=おにんぎょうが入っていたカップの番号、selected=えらんだカップの番号）
 *   trialsOmitted(上限超過ぶんの件数)
 * 1試行で選べるのは1回だけ（カップを選ぶと結果が出る）。自由入力はない。
 *
 * Runtime: ブラウザ(window.donomanaCupGameRecordDetail)とNode.js(require)の両方で動作。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.donomanaCupGameRecordDetail = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.0.0';
  var CSV_PROCESS_JOINER = ' / ';
  function str(v) { return (typeof v === 'string') ? v : ''; }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function payloadOf(entry) { return (entry && typeof entry === 'object' && entry.payload && typeof entry.payload === 'object') ? entry.payload : {}; }
  function formatCsvDateTime(timeValue) {
    try {
      if (timeValue === null || timeValue === undefined || timeValue === '') return { date: '', time: '' };
      var d = (timeValue instanceof Date) ? timeValue : new Date(timeValue);
      if (isNaN(d.getTime())) return { date: String(timeValue), time: '' };
      var q = function (n) { return n < 10 ? '0' + n : String(n); };
      return { date: d.getFullYear() + '.' + q(d.getMonth() + 1) + '.' + q(d.getDate()), time: q(d.getHours()) + ':' + q(d.getMinutes()) + ':' + q(d.getSeconds()) };
    } catch (e) { return { date: (timeValue === null || timeValue === undefined) ? '' : String(timeValue), time: '' }; }
  }
  function processCsvText(entry) {
    return getProcessRows(entry).map(function (r) { return r.label + ' ' + r.value; }).join(CSV_PROCESS_JOINER);
  }
  function buildDetailCsvRows(log) {
    var rows = [CSV_HEADER.slice()];
    (Array.isArray(log) ? log : []).forEach(function (entry) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
      var dt = formatCsvDateTime(entry.timestamp);
      rows.push(csvRow(entry, dt));
    });
    return rows;
  }

  var SECTION_TITLE = 'しこうごとの かてい';
  var CSV_HEADER = ['日付', '時刻', 'カップのかず', 'しこうすう', 'せいかい', 'しこうごとのかてい'];

  function getProcessRows(entry) {
    var p = payloadOf(entry);
    if (!Array.isArray(p.trials)) return [];
    var rows = [];
    p.trials.forEach(function (t) {
      if (!t || typeof t !== 'object' || !isNum(t.target) || !isNum(t.selected)) return;
      var n = rows.length + 1;
      var sec = isNum(t.responseTimeMs) ? '（' + (Math.round(t.responseTimeMs / 100) / 10).toFixed(1) + 'びょう）' : '';
      var v = t.isCorrect === true
        ? t.target + 'ばんめ：' + t.selected + 'ばんめ を選んで せいかい' + sec
        : t.target + 'ばんめ：' + t.selected + 'ばんめ を選んだ（せいかいは ' + t.target + 'ばんめ）' + sec;
      rows.push({ label: 'しこう' + n + 'は', value: v });
    });
    if (isNum(p.trialsOmitted) && p.trialsOmitted > 0) rows.push({ label: 'ほか', value: Math.floor(p.trialsOmitted) + 'かいぶんは きろくしていません' });
    return rows;
  }
  function summaryText(entry) {
    var p = payloadOf(entry);
    var t = 'カップゲーム';
    if (isNum(p.cups)) t += ' カップ' + Math.floor(p.cups) + 'こ';
    if (isNum(p.total) && isNum(p.correct)) t += '　' + Math.floor(p.correct) + ' / ' + Math.floor(p.total) + ' かい せいかい';
    return t;
  }
  function csvRow(entry, dt) {
    var p = payloadOf(entry);
    return [dt.date, dt.time, isNum(p.cups) ? p.cups : '', isNum(p.total) ? p.total : '', isNum(p.correct) ? p.correct : '', processCsvText(entry)];
  }

  return {
    VERSION: VERSION,
    SECTION_TITLE: SECTION_TITLE,
    CSV_PROCESS_HEADER: CSV_HEADER[CSV_HEADER.length - 1],
    CSV_PROCESS_JOINER: CSV_PROCESS_JOINER,
    getProcessRows: getProcessRows,
    getDetailRows: getProcessRows,
    processCsvText: processCsvText,
    summaryText: summaryText,
    CSV_HEADER: CSV_HEADER,
    formatCsvDateTime: formatCsvDateTime,
    buildDetailCsvRows: buildDetailCsvRows
  };
});
