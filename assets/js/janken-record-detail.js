/*
 * どのまな じゃんけん まなぼう！ — Record Process Detail / CSV Shared Logic
 * (Phase LEARNING-RECORD-PROCESS-PHASE-B)
 *
 * janken-app.html（教材内「きろく」・CSV）と learning-records.html（共通「学習のきろく」）が
 * 過程行・CSV行の組み立てを**同一関数**として共有する（Phase A と同じ方式）。
 *
 * 保存形式（janken_log の payload。既存フィールドは無変更）:
 *   mode, total, correct, mistakes[{question, selected, correct}] ... 既存
 *   questions[{question, selected, correct, isCorrect}] ... 追加（全問、出題順）
 * 旧記録には questions が無く、その場合は mistakes から不正解の行だけを作り、
 * 正解の問題は「せいかい ○もん」とまとめる。
 *
 * question/selected/correct は教材内の固定の文言のみで、自由入力を含まない。
 * Runtime: ブラウザ(window.donomanaJankenRecordDetail)とNode.js(require)の両方で動作。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.donomanaJankenRecordDetail = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.0.0';
  var CSV_PROCESS_HEADER = 'もんだいごとのかてい';
  var CSV_PROCESS_JOINER = ' / ';
  var MODE_NAMES = { win: 'かちのは どれ？', lose: 'まけるのは どれ？', both: 'どちらもまぜる' };

  function str(v) { return (typeof v === 'string') ? v : ''; }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  function wrongLine(q, sel, cor) {
    return q + '：' + sel + ' を選んだ（せいかいは ' + cor + '）';
  }

  function getProcessRows(entry) {
    if (!entry || typeof entry !== 'object') return [];
    var p = (entry.payload && typeof entry.payload === 'object') ? entry.payload : {};
    var rows = [];
    if (Array.isArray(p.questions)) {
      p.questions.forEach(function (x) {
        if (!x || typeof x !== 'object' || typeof x.question !== 'string' || x.question === '') return;
        var n = rows.length + 1;
        if (x.isCorrect === true) rows.push({ label: 'もんだい' + n, value: x.question + '：' + str(x.selected) + ' を選んで せいかい' });
        else rows.push({ label: 'もんだい' + n, value: wrongLine(x.question, str(x.selected), str(x.correct)) });
      });
      if (rows.length > 0) return rows;
    }
    // 旧記録: mistakes から不正解の行だけ。正解の問題は件数でまとめる。
    if (Array.isArray(p.mistakes)) {
      p.mistakes.forEach(function (m) {
        if (!m || typeof m !== 'object' || typeof m.question !== 'string' || m.question === '') return;
        rows.push({ label: 'まちがい' + (rows.length + 1), value: wrongLine(m.question, str(m.selected), str(m.correct)) });
      });
    }
    if (isNum(p.correct) && p.correct > 0) rows.push({ label: 'せいかい', value: Math.floor(p.correct) + 'もん' });
    return rows;
  }

  function processCsvText(entry) {
    return getProcessRows(entry).map(function (r) { return r.label + ' ' + r.value; }).join(CSV_PROCESS_JOINER);
  }

  function getDetailRows(entry) { return getProcessRows(entry); }

  // janken-app.html formatJankenMistakes() と同一。
  function formatMistakes(mistakes) {
    if (!Array.isArray(mistakes) || mistakes.length === 0) return 'なし';
    return mistakes.map(function (m) {
      var q = (m && m.question) || '';
      var sel = (m && m.selected) || '';
      var cor = (m && m.correct) || '';
      return q + ' → 回答：' + sel + '／正解：' + cor;
    }).join('｜');
  }

  // janken-app.html exportJankenRecordsCSV() と同一の6列＋末尾に過程列を1列追加（計7列）。
  var CSV_HEADER = ['日付', '時刻', 'モード', 'せいかい', 'もんだいすう', 'まちがえた内容', CSV_PROCESS_HEADER];

  function formatCsvDateTime(timeValue) {
    try {
      if (timeValue === null || timeValue === undefined || timeValue === '') return { date: '', time: '' };
      var d = (timeValue instanceof Date) ? timeValue : new Date(timeValue);
      if (isNaN(d.getTime())) return { date: String(timeValue), time: '' };
      var q = function (n) { return n < 10 ? '0' + n : String(n); };
      return { date: d.getFullYear() + '.' + q(d.getMonth() + 1) + '.' + q(d.getDate()), time: q(d.getHours()) + ':' + q(d.getMinutes()) + ':' + q(d.getSeconds()) };
    } catch (e) { return { date: (timeValue === null || timeValue === undefined) ? '' : String(timeValue), time: '' }; }
  }

  function buildDetailCsvRows(log) {
    var rows = [CSV_HEADER.slice()];
    (log || []).forEach(function (entry) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
      var p = (entry.payload && typeof entry.payload === 'object') ? entry.payload : {};
      var dt = formatCsvDateTime(entry.timestamp);
      rows.push([
        dt.date, dt.time,
        MODE_NAMES[p.mode] || '',
        isNum(p.correct) ? p.correct : '',
        isNum(p.total) ? p.total : '',
        formatMistakes(p.mistakes),
        processCsvText(entry)
      ]);
    });
    return rows;
  }

  return {
    VERSION: VERSION,
    CSV_PROCESS_HEADER: CSV_PROCESS_HEADER,
    CSV_PROCESS_JOINER: CSV_PROCESS_JOINER,
    getProcessRows: getProcessRows,
    processCsvText: processCsvText,
    getDetailRows: getDetailRows,
    CSV_HEADER: CSV_HEADER,
    formatCsvDateTime: formatCsvDateTime,
    buildDetailCsvRows: buildDetailCsvRows
  };
});
