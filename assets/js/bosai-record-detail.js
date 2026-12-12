/*
 * どのまな ぼうさいたんけんたい — Record Process Detail Shared Logic
 * (Phase LEARNING-RECORD-PROCESS-PHASE-B)
 *
 * bosai-app.html（教材内「きろく」・CSV）と learning-records.html（共通「学習のきろく」）が
 * 過程行の組み立てを**同一関数**として共有する（Phase A と同じ方式）。
 *
 * 入力は既存の bosai_log のレコード {kind, simType, correct, total, log:[{situation, chosen,
 * correct, correctAnswers[], explain?}], ...} の log だけ。保存形式は変えない。
 *
 * ■ 生徒名（レコードの name、自由入力）は一切読まない・出力しない。過程行・CSVの過程列に
 *   名前は含まれない（名前を読むコードがこのファイルに無い）。
 * ■ チェックリスト（clData）は画面上のメモリだけで、bosai_log へは保存されていないため、
 *   過程行の対象外（保存の仕様は変えない）。
 *
 * Runtime: ブラウザ(window.donomanaBosaiRecordDetail)とNode.js(require)の両方で動作。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.donomanaBosaiRecordDetail = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.0.0';
  var SCENE_NAME_MAX = 20;
  var CSV_PROCESS_HEADER = 'ばめんごとのかてい';
  var CSV_PROCESS_JOINER = ' / ';

  function str(v) { return (typeof v === 'string') ? v : ''; }

  // 場面名: 長い situation は先頭を切って「…」を付ける（全文は教材内の既存表示に任せる）。
  function sceneName(s) {
    var t = str(s).replace(/\s+/g, ' ').trim();
    var chars = Array.from(t);
    return chars.length > SCENE_NAME_MAX ? chars.slice(0, SCENE_NAME_MAX).join('') + '…' : t;
  }

  function getProcessRows(entry) {
    if (!entry || typeof entry !== 'object' || !Array.isArray(entry.log)) return [];
    var rows = [];
    entry.log.forEach(function (l) {
      if (!l || typeof l !== 'object' || typeof l.situation !== 'string' || l.situation === '') return;
      var scene = sceneName(l.situation);
      var chosen = str(l.chosen);
      var value;
      if (l.correct === true) {
        value = scene + '：' + chosen + ' を選んで せいかい';
      } else {
        var answers = Array.isArray(l.correctAnswers) ? l.correctAnswers.filter(function (a) { return typeof a === 'string' && a !== ''; }) : [];
        value = scene + '：' + chosen + ' を選んだ（せいかいは ' + answers.join('、') + '）';
      }
      rows.push({ label: 'ばめん' + (rows.length + 1), value: value });
    });
    return rows;
  }

  function processCsvText(entry) {
    return getProcessRows(entry).map(function (r) { return r.label + ' ' + r.value; }).join(CSV_PROCESS_JOINER);
  }

  function getDetailRows(entry) { return getProcessRows(entry); }

  return {
    VERSION: VERSION,
    SCENE_NAME_MAX: SCENE_NAME_MAX,
    CSV_PROCESS_HEADER: CSV_PROCESS_HEADER,
    CSV_PROCESS_JOINER: CSV_PROCESS_JOINER,
    getProcessRows: getProcessRows,
    processCsvText: processCsvText,
    getDetailRows: getDetailRows
  };
});
