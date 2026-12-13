/*
 * どのまな りんごポットン — Record Process Detail / CSV Shared Logic
 * (Phase LEARNING-RECORD-PROCESS-PHASE-D)
 *
 * 教材内「きろく」(process-record-viewer.js)・CSV と learning-records.html（共通「学習のきろく」）が
 * 過程行の組み立てを**同一関数**として共有する。ringo_potton_log は Core Schema の
 * 「1活動(とどけ完了)=1レコード」で、payload は集計のみだった。Phase D で payload に
 * 「出来事の順序」events（固定コードの配列）と eventsOmitted（上限を超えて記録しなかった件数）を足す。
 *   コード: ta=りんごをとった tb=バナナをとった tm=みかんをとった d=ほかのくだものをとった
 *           u=じぶんでもどした f=ほしがられなくて ぜんぶ かえされた
 * 既存の集計フィールド・保存先・上限(200件)の意味は変えない。events の無い古い記録は過程行が出ないだけ。
 * 正解・不正解・得点の語は作らない（参加の事実だけ）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.donomanaRingoPottonRecordDetail = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var VERSION = '1.0.0';
  var EVENT_CAP = 60;
  var SECTION_TITLE = 'できごとの じゅんばん';
  var CSV_PROCESS_HEADER = 'できごとのじゅんばん';
  var EVENT_TEXT = {
    ta: 'りんごを とった', tb: 'バナナを とった', tm: 'みかんを とった', d: 'ほかの くだものを とった',
    u: 'じぶんで もどした', f: 'かえされた'
  };
  var INPUT_LABEL = { touch: 'タッチ', click: 'タッチ', gaze: 'しせん', switch: 'スイッチ', keyboard: 'キーボード' };
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function payloadOf(entry) { return (entry && typeof entry === 'object' && entry.payload && typeof entry.payload === 'object') ? entry.payload : {}; }

  function getProcessRows(entry) {
    var p = payloadOf(entry);
    if (!Array.isArray(p.events) || p.events.length === 0) return [];
    var texts = p.events.filter(function (c) { return typeof c === 'string' && EVENT_TEXT[c]; }).slice(0, EVENT_CAP).map(function (c) { return EVENT_TEXT[c]; });
    if (texts.length === 0) return [];
    var rows = [{ label: 'ながれ', value: texts.join(' → ') }];
    if (isNum(p.eventsOmitted) && p.eventsOmitted > 0) rows.push({ label: 'ほか', value: p.eventsOmitted + ' こは きろくしていません' });
    return rows;
  }
  function processCsvText(rows) { return (rows || []).map(function (r) { return r.label + ' ' + r.value; }).join(' / '); }
  function summaryText(entry) {
    var p = payloadOf(entry);
    if (isNum(p.harvested)) return 'りんごを ' + p.harvested + 'こ とって とどけました';
    return 'りんごポットンに とりくみました';
  }
  var CSV_HEADER = ['日付', '時刻', 'たのまれた数', 'とった数', 'かえされた回数', '活動時間（秒）', CSV_PROCESS_HEADER];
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
    (Array.isArray(log) ? log : []).forEach(function (e) {
      if (!e || typeof e !== 'object' || Array.isArray(e)) return;
      var p = payloadOf(e), dt = formatCsvDateTime(e.timestamp);
      rows.push([dt.date, dt.time, isNum(p.goal) ? p.goal : '', isNum(p.harvested) ? p.harvested : '', isNum(p.refusals) ? p.refusals : '',
        isNum(p.durationSec) ? p.durationSec : '', processCsvText(getProcessRows(e))]);
    });
    return rows;
  }
  return {
    VERSION: VERSION, SECTION_TITLE: SECTION_TITLE, CSV_PROCESS_HEADER: CSV_PROCESS_HEADER, EVENT_CAP: EVENT_CAP, EVENT_TEXT: EVENT_TEXT,
    getProcessRows: getProcessRows, getDetailRows: getProcessRows, summaryText: summaryText, processCsvText: processCsvText,
    CSV_HEADER: CSV_HEADER, formatCsvDateTime: formatCsvDateTime, buildDetailCsvRows: buildDetailCsvRows
  };
});
