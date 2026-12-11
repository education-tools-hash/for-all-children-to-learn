/*
 * どのまな すうじ まなぼう！ — Record Process Detail / CSV Shared Logic
 * (Phase LEARNING-RECORD-PROCESS-PHASE-A)
 *
 * suji-manabou.html（教材内の「きろく」表示・CSV）と learning-records.html（共通
 * 「学習のきろく」）の両方から読み込み、過程行・CSV行の組み立てを**同一関数**として
 * 共有する（tokei-record-detail.js と同じ「App固有shared module」パターン）。
 *
 * 保存形式（suji_log は {time, type, data, schemaVersion} 形式、既存のまま）:
 *   type:'trace' → data:{num}                      （過程の追加なし）
 *   type:'match' → data:{difficulty, pairs?:[{num, attempts, wrongWith[]}]}
 * pairs は本Phaseで追加。旧記録には無く、その場合は過程行を一切出さない。
 * wrongWith は、その数字と間違えて組み合わせた「個数」側の key（最大5件）。
 * attempts は全試行回数（wrongWith の件数を超えても正しく残る）。
 *
 * 観察可能な事実のみを記述し、能力・理解度の解釈文は含めない。
 *
 * Runtime: ブラウザ(window.donomanaSujiRecordDetail)とNode.js(require)の両方で動作。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.donomanaSujiRecordDetail = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.0.0';
  var PROCESS_MAX_WRONG = 5;
  var CSV_PROCESS_HEADER = 'もんだいごとのかてい';
  var CSV_PROCESS_JOINER = ' / ';

  function validPairs(entry) {
    if (!entry || typeof entry !== 'object') return [];
    if (entry.type !== 'match') return [];
    var d = (entry.data && typeof entry.data === 'object') ? entry.data : null;
    if (!d || !Array.isArray(d.pairs)) return [];
    return d.pairs.filter(function (p) {
      return p && typeof p === 'object' && typeof p.num === 'number' && isFinite(p.num);
    });
  }

  function processLine(p) {
    var wrong = Array.isArray(p.wrongWith)
      ? p.wrongWith.filter(function (v) { return (typeof v === 'string' && v !== '') || (typeof v === 'number' && isFinite(v)); })
      : [];
    var attempts = (typeof p.attempts === 'number' && p.attempts >= 1) ? Math.floor(p.attempts) : (wrong.length + 1);
    if (attempts === 1) return p.num + '：1かいめで せいかい';
    var shown = wrong.slice(0, PROCESS_MAX_WRONG);
    var line;
    if (shown.length === 0) {
      line = p.num + '：やりなおして せいかい（' + attempts + '回目）';
    } else {
      line = p.num + '：' + shown.map(function (w) { return w + 'こ'; }).join('、') + ' を選んで、やりなおして せいかい（' + attempts + '回目）';
      if (attempts - 1 > shown.length) line += '（選んだ相手の記録は最初の' + PROCESS_MAX_WRONG + '回まで）';
    }
    return line;
  }

  // 教材内・共通詳細・CSVの3経路が共有する唯一の組み立て関数。
  function getProcessRows(entry) {
    return validPairs(entry).map(function (p, i) {
      return { label: 'もんだい' + (i + 1), value: processLine(p) };
    });
  }

  function processCsvText(entry) {
    return getProcessRows(entry).map(function (r) { return r.label + ' ' + r.value; }).join(CSV_PROCESS_JOINER);
  }

  function getDetailRows(entry) {
    return getProcessRows(entry);
  }

  // suji-manabou.html downloadCSV() と同一の5列＋末尾に過程列を1列追加（計6列）。
  var CSV_HEADER = ['日付', '時刻', '種類', 'すうじ', 'くわしく', CSV_PROCESS_HEADER];

  function formatCsvDateTime(timeValue) {
    try {
      if (timeValue === null || timeValue === undefined || timeValue === '') return { date: '', time: '' };
      var d = (timeValue instanceof Date) ? timeValue : new Date(timeValue);
      if (isNaN(d.getTime())) return { date: String(timeValue), time: '' };
      var p = function (n) { return n < 10 ? '0' + n : String(n); };
      return {
        date: d.getFullYear() + '.' + p(d.getMonth() + 1) + '.' + p(d.getDate()),
        time: p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds())
      };
    } catch (e) {
      return { date: (timeValue === null || timeValue === undefined) ? '' : String(timeValue), time: '' };
    }
  }

  function difficultyCsvLabel(d) {
    return d === 1 ? '1-5' : (d === 2 ? '1-10' : '11-20');
  }

  function buildDetailCsvRows(log) {
    var rows = [CSV_HEADER.slice()];
    (log || []).forEach(function (entry) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
      var data = (entry.data && typeof entry.data === 'object') ? entry.data : {};
      var dt = formatCsvDateTime(entry.time);
      if (entry.type === 'trace') {
        rows.push([dt.date, dt.time, 'なぞり', data.num, '○', '']);
      } else if (entry.type === 'match') {
        rows.push([dt.date, dt.time, 'マッチング', '', difficultyCsvLabel(data.difficulty) + ' クリア', processCsvText(entry)]);
      }
    });
    return rows;
  }

  return {
    VERSION: VERSION,
    PROCESS_MAX_WRONG: PROCESS_MAX_WRONG,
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
