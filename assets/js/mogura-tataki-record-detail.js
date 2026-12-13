/*
 * どのまな もぐらたたき — Record Process Detail / CSV Shared Logic
 * (Phase LEARNING-RECORD-PROCESS-PHASE-D)
 *
 * 教材内「きろく」(process-record-viewer.js)・CSV と learning-records.html（共通「学習のきろく」）が
 * 過程行の組み立てを**同一関数**として共有する。mogura_v3 は「1ゲーム=1レコード」（新しい順、上限60件）で、
 * 集計（score, hits, misses, fumbles, rate, combo, diff, mode …）だけだった。Phase D で
 * 「1回ごとの結果の順序」ev（固定の1文字コードの文字列）と evOmitted（上限を超えて記録しなかった数）を足す。
 *   コード: h=あたり（ふつうのもぐらをたたけた） e=にげられた f=からうち（なにもいない あなをたたいた）
 *           b=きんのもぐらを たたいた p=わるもぐらを たたいた
 * 既存の集計の意味・保存先・上限は変えない。ev の無い古い記録は過程行が出ないだけ。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.donomanaMoguraRecordDetail = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var VERSION = '1.0.0';
  var EVENT_CAP = 60;
  var SECTION_TITLE = '1かいごとの かてい';
  var CSV_PROCESS_HEADER = '1かいごとのかてい';
  var EVENT_TEXT = { h: 'あたり', e: 'にげられた', f: 'からうち', b: 'きんのもぐらを たたいた', p: 'わるもぐらを たたいた' };
  var DIFF_LABEL = { easy: 'かんたん', normal: 'ふつう', hard: 'むずかしい' };
  var MODE_LABEL = { time: 'じかんせい', count: 'かずせい' };
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function validEntry(e) { return !!e && typeof e === 'object' && !Array.isArray(e); }

  function getProcessRows(entry) {
    if (!validEntry(entry) || typeof entry.ev !== 'string' || entry.ev.length === 0) return [];
    var rows = [];
    var s = entry.ev.slice(0, EVENT_CAP);
    for (var i = 0; i < s.length; i++) if (EVENT_TEXT[s.charAt(i)]) rows.push({ label: (rows.length + 1) + 'かいめ', value: EVENT_TEXT[s.charAt(i)] });
    if (isNum(entry.evOmitted) && entry.evOmitted > 0) rows.push({ label: 'ほか', value: entry.evOmitted + ' かいは きろくしていません' });
    return rows;
  }
  function processCsvText(rows) { return (rows || []).map(function (r) { return r.label + ' ' + r.value; }).join(' / '); }
  function summaryText(e) {
    if (!validEntry(e) || !isNum(e.score)) return 'もぐらたたきに とりくみました';
    return 'スコア ' + e.score + 'てん（' + (DIFF_LABEL[e.diff] || '') + (MODE_LABEL[e.mode] ? '・' + MODE_LABEL[e.mode] : '') + '）';
  }
  var CSV_HEADER = ['きろくした日時', 'むずかしさ', 'モード', 'スコア', 'たたけた数', 'にげられた数', 'からうちの数', 'せいかくりつ(%)', 'さいだいコンボ', CSV_PROCESS_HEADER];
  function buildDetailCsvRows(log) {
    var rows = [CSV_HEADER.slice()];
    (Array.isArray(log) ? log : []).forEach(function (e) {
      if (!validEntry(e)) return;
      rows.push([typeof e.date === 'string' ? e.date : '', DIFF_LABEL[e.diff] || '', MODE_LABEL[e.mode] || '',
        isNum(e.score) ? e.score : '', isNum(e.hits) ? e.hits : '', isNum(e.misses) ? e.misses : '', isNum(e.fumbles) ? e.fumbles : '',
        isNum(e.rate) ? e.rate : '', isNum(e.combo) ? e.combo : '', processCsvText(getProcessRows(e))]);
    });
    return rows;
  }
  return {
    VERSION: VERSION, SECTION_TITLE: SECTION_TITLE, CSV_PROCESS_HEADER: CSV_PROCESS_HEADER, EVENT_CAP: EVENT_CAP, EVENT_TEXT: EVENT_TEXT,
    getProcessRows: getProcessRows, getDetailRows: getProcessRows, summaryText: summaryText, processCsvText: processCsvText,
    CSV_HEADER: CSV_HEADER, buildDetailCsvRows: buildDetailCsvRows
  };
});
