/*
 * どのまな じこくひょう — Record Process Detail / CSV Shared Logic
 * (Phase LEARNING-RECORD-PROCESS-PHASE-C)
 *
 * timetable-app.html（教材内「きろく」・CSV）と learning-records.html（共通「学習のきろく」）が
 * 過程行・CSV行の組み立てを**同一関数**として共有する（Phase A/B と同じ方式）。
 *
 * 保存形式（timetable_log の payload。1セッション=1レコード、最後の回答まで追記して更新）:
 *   mode: 'mission'(よみとりれんしゅう) | 'quiz'(チャレンジクイズ) | 'journey'(バーチャルのりもの)
 *   level: mission 1-4 / quiz 1-4 or 'all'、route: 'bus'|'train'(mission のみ)
 *   total, correct, custom(true=わたしのおでかけ。自由入力を含むため questions は保存しない)
 *   questions[{question, selected, correct, isCorrect, wrongCount, hintStage}]、questionsOmitted(上限超過ぶんの件数)
 * question/selected/correct は教材が固定で持つ文言・時刻のみ（カスタム予定の自由入力は含めない）。
 *
 * Runtime: ブラウザ(window.donomanaTimetableRecordDetail)とNode.js(require)の両方で動作。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.donomanaTimetableRecordDetail = factory();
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

  var SECTION_TITLE = 'もんだいごとの かてい';
  var MODE_NAMES = { mission: 'よみとりれんしゅう', quiz: 'チャレンジクイズ', journey: 'バーチャルのりもの' };
  var CSV_HEADER = ['日付', '時刻', 'モード', 'レベル', 'もんだいすう', 'せいかい', 'もんだいごとのかてい'];

  function levelText(p) {
    if (p.mode === 'mission' && isNum(p.level)) return 'レベル' + p.level + (p.route === 'train' ? '（でんしゃ）' : p.route === 'bus' ? '（バス）' : '');
    if (p.mode === 'quiz') return p.level === 'all' ? 'ランダム' : (isNum(p.level) ? 'レベル' + p.level : '');
    return '';
  }
  function suffix(q) {
    var parts = [];
    if (isNum(q.wrongCount) && q.wrongCount > 0) parts.push('まちがい' + Math.floor(q.wrongCount) + 'かい');
    if (isNum(q.hintStage) && q.hintStage > 0) parts.push('ヒント' + Math.floor(q.hintStage) + 'だん');
    return parts.length ? '（' + parts.join('・') + '）' : '';
  }
  function getProcessRows(entry) {
    var p = payloadOf(entry);
    if (!Array.isArray(p.questions)) return [];
    var rows = [];
    p.questions.forEach(function (q) {
      if (!q || typeof q !== 'object' || typeof q.question !== 'string' || q.question === '') return;
      var n = rows.length + 1;
      var sel = str(q.selected), cor = str(q.correct);
      var v = q.isCorrect === true
        ? q.question + '：' + sel + ' を選んで せいかい' + suffix(q)
        : q.question + '：' + sel + ' を選んだ（せいかいは ' + cor + '）' + suffix(q);
      rows.push({ label: 'もんだい' + n, value: v });
    });
    if (isNum(p.questionsOmitted) && p.questionsOmitted > 0) rows.push({ label: 'ほか', value: Math.floor(p.questionsOmitted) + 'もんは きろくしていません' });
    return rows;
  }
  function summaryText(entry) {
    var p = payloadOf(entry);
    var t = MODE_NAMES[p.mode] || 'じこくひょう';
    var lv = levelText(p);
    if (lv) t += ' ' + lv;
    if (isNum(p.total) && isNum(p.correct)) t += '　' + Math.floor(p.correct) + ' / ' + Math.floor(p.total) + ' もん せいかい';
    return t;
  }
  function csvRow(entry, dt) {
    var p = payloadOf(entry);
    return [dt.date, dt.time, MODE_NAMES[p.mode] || '', levelText(p), isNum(p.total) ? p.total : '', isNum(p.correct) ? p.correct : '', processCsvText(entry)];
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
