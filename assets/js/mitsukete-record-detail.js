/*
 * どのまな どこかな？みーつけた！ — Record Process Detail / CSV Shared Logic
 * (Phase LEARNING-RECORD-PROCESS-PHASE-B)
 *
 * mitsukete-touch-app.html（教材内「きろく」・CSV）と learning-records.html（共通「学習のきろく」）が
 * 試行ごとの過程行の組み立てを**同一関数**として共有する（Phase A と同じ方式）。
 *
 * 保存形式は変えない。mitsukete_touch_log は「選択1回=1レコード」
 *   {time, level, selectedPosition, itemRole:'target'|'other', inputMethod, responseTime,
 *    dwellDuration, targetPosition, trialIndex, schemaVersion}
 * で、試行（かくれている場所を探す1回）への束ね方は表示側で行う。
 *
 * ■ 試行のまとめ方: 並びの順に、同じ level・同じ trialIndex・同じ targetPosition・直前の記録から
 *   5分以内の連続した記録を1つの試行にする。itemRole==='target'（みつけた）の記録で、その試行を
 *   閉じる（trialIndex はページを開き直すと1から数え直すため、みつけた後に同じ trialIndex が
 *   続いても別の試行になる）。
 * ■ 過程行は、その試行を閉じる記録（みつけた記録、または見つけないまま終わった最後の選択）
 *   にだけ付く。教材内・共通詳細・CSVとも同じ。
 * ■ 時間は、みつけた記録の responseTime（試行を始めてからの時間、ms）を秒にしたもの。
 *
 * Runtime: ブラウザ(window.donomanaMitsuketeRecordDetail)とNode.js(require)の両方で動作。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.donomanaMitsuketeRecordDetail = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.0.0';
  var GAP_MS = 5 * 60 * 1000;
  var CSV_PROCESS_HEADER = 'しこうごとのかてい';
  var CSV_PROCESS_JOINER = ' / ';
  var LEVEL_NAME = { 1: 'どこかな？', 2: 'みつけた！', 3: 'いっぱいかくれんぼ' };
  var ROLE_LABEL = { target: 'みつけた', other: 'ほかのばしょ' };
  var INPUT_LABEL = { touch: 'タッチ', click: 'タッチ', gaze: 'しせん', switch: 'スイッチ', keyboard: 'キーボード' };

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function validEntry(e) {
    return e && typeof e === 'object' && !Array.isArray(e) && typeof e.selectedPosition === 'string' && e.selectedPosition !== '';
  }
  function tms(e) { var t = new Date(e && e.time).getTime(); return isNaN(t) ? null : t; }

  // log の各要素を試行へ束ねる。戻り値: [{ startIdx, endIdx, entries:[…] }]（idx は log 上の位置）
  function groupTrials(log) {
    var trials = [];
    var cur = null, last = null, lastT = null;
    (Array.isArray(log) ? log : []).forEach(function (e, idx) {
      if (!validEntry(e)) return;
      var t = tms(e);
      var startsNew = !cur || cur.closed || last.level !== e.level || last.trialIndex !== e.trialIndex ||
        last.targetPosition !== e.targetPosition || (t !== null && lastT !== null && (t - lastT) > GAP_MS);
      if (startsNew) { cur = { startIdx: idx, endIdx: idx, entries: [], closed: false }; trials.push(cur); }
      cur.entries.push(e); cur.endIdx = idx;
      if (e.itemRole === 'target') cur.closed = true;
      last = e; lastT = t;
    });
    return trials;
  }

  function secText(ms) { return (Math.round(ms / 100) / 10).toFixed(1); }

  function trialRow(trial) {
    var es = trial.entries;
    var lastE = es[es.length - 1];
    var picks = es.map(function (e) { return e.selectedPosition; });
    var found = lastE.itemRole === 'target';
    var n = isNum(es[0].trialIndex) ? es[0].trialIndex : null;
    var label = 'しこう' + (n === null ? '' : n) + 'は';
    var where = (typeof lastE.targetPosition === 'string' && lastE.targetPosition !== '') ? lastE.targetPosition : '—';
    var line;
    if (found) {
      line = where + '：' + picks.join('、') + ' を選んで' + (picks.length > 1 ? '、やりなおして' : '') + ' みつけた';
      if (isNum(lastE.responseTime)) line += '（' + secText(lastE.responseTime) + 'びょう）';
    } else {
      line = where + '：' + picks.join('、') + ' を選んだ（みつける前に おわった）';
    }
    return { label: label, value: line };
  }

  // 試行ごとの過程行（教材内の「きろく」セッション表示用）。entries は並びの順の記録。
  function getTrialRows(entries) {
    return groupTrials(entries).map(trialRow);
  }

  function sameEntry(a, b) {
    return a && b && a.time === b.time && a.trialIndex === b.trialIndex && a.selectedPosition === b.selectedPosition &&
      a.responseTime === b.responseTime && a.level === b.level && a.itemRole === b.itemRole;
  }

  // 共通詳細(1記録ぶんの表示)用。allRecords は同じ教材の全記録（保存順）。
  // その記録が試行を閉じる記録のときだけ、その試行の過程行を返す。
  function getProcessRows(entry, allRecords) {
    if (!validEntry(entry) || !Array.isArray(allRecords)) return [];
    var trials = groupTrials(allRecords);
    for (var i = 0; i < trials.length; i++) {
      var tr = trials[i];
      var closing = tr.entries[tr.entries.length - 1];
      if (sameEntry(closing, entry)) return [trialRow(tr)];
    }
    return [];
  }

  function processCsvText(row) {
    return row ? (row.label + ' ' + row.value) : '';
  }

  // mitsukete-touch-app.html の CSV と同一の10列＋末尾に過程列を1列追加（計11列）。
  var CSV_HEADER = ['日付', '時刻', 'レベル', '選んだ場所', '種類', '入力方法', '反応時間ms', '注視時間ms', 'かくれていた場所', 'trial', CSV_PROCESS_HEADER];

  function formatCsvDateTime(timeValue) {
    try {
      if (timeValue === null || timeValue === undefined || timeValue === '') return { date: '', time: '' };
      var d = (timeValue instanceof Date) ? timeValue : new Date(timeValue);
      if (isNaN(d.getTime())) return { date: String(timeValue), time: '' };
      var q = function (n) { return n < 10 ? '0' + n : String(n); };
      return { date: d.getFullYear() + '.' + q(d.getMonth() + 1) + '.' + q(d.getDate()), time: q(d.getHours()) + ':' + q(d.getMinutes()) + ':' + q(d.getSeconds()) };
    } catch (e) { return { date: (timeValue === null || timeValue === undefined) ? '' : String(timeValue), time: '' }; }
  }

  // 各レコードに対応する過程セル（試行を閉じる行にだけ入り、他は空）を log と同じ長さで返す。
  function processCsvCells(log) {
    var cells = new Array(Array.isArray(log) ? log.length : 0);
    for (var i = 0; i < cells.length; i++) cells[i] = '';
    groupTrials(log).forEach(function (tr) { cells[tr.endIdx] = processCsvText(trialRow(tr)); });
    return cells;
  }

  function buildDetailCsvRows(log) {
    var rows = [CSV_HEADER.slice()];
    var list = Array.isArray(log) ? log : [];
    var cells = processCsvCells(list);
    list.forEach(function (e, i) {
      if (!e || typeof e !== 'object' || Array.isArray(e)) return;
      var dt = formatCsvDateTime(e.time);
      rows.push([
        dt.date, dt.time,
        LEVEL_NAME[e.level] || ('レベル' + e.level),
        e.selectedPosition,
        ROLE_LABEL[e.itemRole] || e.itemRole,
        INPUT_LABEL[e.inputMethod] || e.inputMethod,
        e.responseTime,
        (e.dwellDuration === null || e.dwellDuration === undefined) ? '' : e.dwellDuration,
        e.targetPosition,
        e.trialIndex,
        cells[i]
      ]);
    });
    return rows;
  }

  return {
    VERSION: VERSION,
    CSV_PROCESS_HEADER: CSV_PROCESS_HEADER,
    CSV_PROCESS_JOINER: CSV_PROCESS_JOINER,
    groupTrials: groupTrials,
    getTrialRows: getTrialRows,
    getProcessRows: getProcessRows,
    getDetailRows: getProcessRows,
    processCsvText: processCsvText,
    processCsvCells: processCsvCells,
    CSV_HEADER: CSV_HEADER,
    formatCsvDateTime: formatCsvDateTime,
    buildDetailCsvRows: buildDetailCsvRows
  };
});
