/*
 * どのまな どっちがいい？ — Record Process Detail / CSV Shared Logic
 * (Phase LEARNING-RECORD-PROCESS-PHASE-D)
 *
 * 教材内「きろく」(process-record-viewer.js)・CSV と learning-records.html（共通「学習のきろく」）が
 * 過程行の組み立てを**同一関数**として共有する。保存形式は変えない。dotchiga_ii_log は
 * 「1回の選択=1レコード」{time, activity, category, pair, selectedChoice, selectedLabel, inputMethod,
 *  trialIndex, trialTotal, dwellDuration}。
 *
 * ■ 活動のまとめ方: 並びの順に、同じ activity・同じ trialTotal で trialIndex が増えていく、
 *   直前から5分以内の連続した記録を1つの活動にする（trialIndex が戻る・変わる・5分空くと別の活動）。
 *   過程行は、その活動の最後の記録にだけ付く。
 * ■ 自由入力の扱い（重要）: 「どっちにする？」のカスタム選択肢は自由入力のラベル・写真。
 *   組み込みの固定ペア（りんご・バナナ・いぬ・ねこ）の選択だけを言葉にし、それ以外（カスタム）は
 *   selectedLabel / pair を一切使わず「カスタムの せんたくを した」と回数・時間だけを出す。
 *   組み込みかどうかは activity ではなく、pair / selectedChoice の ID が固定4つに収まるかで判定する。
 * ■ 間違いの概念はない。「えらんだ」の事実だけを記録する。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.donomanaDotchigaRecordDetail = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var VERSION = '1.0.0';
  var GAP_MS = 5 * 60 * 1000;
  var ROW_CAP = 60;
  var SECTION_TITLE = 'えらんだ かてい';
  var CSV_PROCESS_HEADER = 'えらんだかてい';
  var CSV_PROCESS_JOINER = ' / ';
  var FIXED = { apple: 'りんご', banana: 'バナナ', dog: 'いぬ', cat: 'ねこ' };
  var ACTIVITY_LABEL = { level1: 'どっち？', level2: 'すきなのはどっち？', level3: 'どっちにする？' };
  var INPUT_LABEL = { touch: 'タッチ', click: 'タッチ', gaze: 'しせん', switch: 'スイッチ', keyboard: 'キーボード' };
  var CUSTOM_TEXT = 'カスタムの せんたくを した';

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function validEntry(e) { return !!e && typeof e === 'object' && !Array.isArray(e) && isNum(e.trialIndex); }
  function tms(e) { var t = new Date(e && e.time).getTime(); return isNaN(t) ? null : t; }
  function secText(ms) { return (Math.round(ms / 100) / 10).toFixed(1); }

  // 組み込みの固定ペアの選択なら { left, right, chosen }（表示用の固定の言葉）、それ以外は null（カスタム扱い）。
  function hasOwn(k) { return Object.prototype.hasOwnProperty.call(FIXED, k); }
  function fixedChoice(e) {
    if (!e || typeof e.pair !== 'string' || typeof e.selectedChoice !== 'string') return null;
    var ids = e.pair.split('_');
    if (ids.length !== 2 || !hasOwn(ids[0]) || !hasOwn(ids[1]) || ids[0] === ids[1]) return null;
    if (ids.indexOf(e.selectedChoice) < 0) return null;
    return { left: FIXED[ids[0]], right: FIXED[ids[1]], chosen: FIXED[e.selectedChoice] };
  }
  function isCustom(e) { return fixedChoice(e) === null; }

  // 要約文・一覧・CSV 用: 選んだものの固定の言葉(許可リスト FIXED の値)だけを返す。自由入力は返さない。
  // 組み込みの ID(selectedChoice)で決める。ID が無い古い記録だけ、ラベルが許可リストの値と完全一致するときに限り使う。
  function fixedLabel(e) {
    if (!e || typeof e !== 'object') return null;
    var id = e.selectedChoice;
    if (typeof id === 'string' && id) return Object.prototype.hasOwnProperty.call(FIXED, id) ? FIXED[id] : null;
    var l = e.selectedLabel;
    if (typeof l === 'string') { for (var k in FIXED) { if (Object.prototype.hasOwnProperty.call(FIXED, k) && FIXED[k] === l) return l; } }
    return null;
  }
  function hasAnyChoice(e) { return !!e && typeof e === 'object' && ((typeof e.selectedLabel === 'string' && e.selectedLabel !== '') || (typeof e.selectedChoice === 'string' && e.selectedChoice !== '')); }
  // 共通の学習のきろくの要約文
  function choiceSummary(e) {
    var f = fixedLabel(e);
    if (f) return '「' + f + '」を選びました';
    return hasAnyChoice(e) ? 'カスタムの せんたくを しました' : '「どっちがいい？」に取り組みました';
  }
  // 教材内の一覧・教材内CSVの「えらんだもの」(カスタムは言葉を出さない)
  function choiceText(e) { var f = fixedLabel(e); return f ? f : (hasAnyChoice(e) ? 'カスタム' : ''); }

  function groupSessions(log) {
    var out = [], cur = null, last = null, lastT = null;
    (Array.isArray(log) ? log : []).forEach(function (e, idx) {
      if (!validEntry(e)) return;
      var t = tms(e);
      var startsNew = !cur || last.activity !== e.activity || last.trialTotal !== e.trialTotal || !(e.trialIndex > last.trialIndex) ||
        (t !== null && lastT !== null && (t - lastT) > GAP_MS);
      if (startsNew) { cur = { startIdx: idx, endIdx: idx, entries: [] }; out.push(cur); }
      cur.entries.push(e); cur.endIdx = idx;
      last = e; lastT = t;
    });
    return out;
  }
  function trialRow(e) {
    var f = fixedChoice(e);
    var v = f ? (f.left + ' と ' + f.right + '：' + f.chosen + ' を選んだ') : CUSTOM_TEXT;
    if (isNum(e.dwellDuration)) v += '（みつめた ' + secText(e.dwellDuration) + 'びょう）';
    return { label: e.trialIndex + 'かいめ', value: v };
  }
  function sessionRows(sess) {
    var rows = sess.entries.slice(0, ROW_CAP).map(trialRow);
    if (sess.entries.length > ROW_CAP) rows.push({ label: 'ほか', value: (sess.entries.length - ROW_CAP) + ' かいは きろくしていません' });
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
  // 教材内ビューア用の1行要約（自由入力は出さない）
  function summaryText(e) {
    if (!validEntry(e)) return 'どっちがいい？に取り組みました';
    var name = ACTIVITY_LABEL[e.activity] || 'どっちがいい？';
    return name + '　' + (isNum(e.trialTotal) ? (e.trialIndex + '/' + e.trialTotal + ' かいめ') : (e.trialIndex + 'かいめ'));
  }
  function processCsvText(rows) { return (rows || []).map(function (r) { return r.label + ' ' + r.value; }).join(CSV_PROCESS_JOINER); }
  function processCsvCells(log) {
    var cells = new Array(Array.isArray(log) ? log.length : 0);
    for (var i = 0; i < cells.length; i++) cells[i] = '';
    groupSessions(log).forEach(function (s) { cells[s.endIdx] = processCsvText(sessionRows(s)); });
    return cells;
  }

  // 新設のCSV。ペア・選んだもの の列は組み込みの固定の言葉だけ（カスタムは「カスタム」とだけ）。
  var CSV_HEADER = ['日付', '時刻', 'かつどう', 'なんかいめ', 'ぜんぶの回数', 'ペア', 'えらんだもの', '入力方法', '注視時間ms', CSV_PROCESS_HEADER];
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
      var f = fixedChoice(e);
      rows.push([dt.date, dt.time, ACTIVITY_LABEL[e.activity] || '', e.trialIndex, e.trialTotal,
        f ? (f.left + ' と ' + f.right) : 'カスタム', f ? f.chosen : 'カスタム',
        INPUT_LABEL[e.inputMethod] || e.inputMethod || '', isNum(e.dwellDuration) ? e.dwellDuration : '', cells[i]]);
    });
    return rows;
  }
  return {
    VERSION: VERSION, SECTION_TITLE: SECTION_TITLE, CSV_PROCESS_HEADER: CSV_PROCESS_HEADER, CSV_PROCESS_JOINER: CSV_PROCESS_JOINER,
    ROW_CAP: ROW_CAP, CUSTOM_TEXT: CUSTOM_TEXT, groupSessions: groupSessions, fixedChoice: fixedChoice, isCustom: isCustom, fixedLabel: fixedLabel, choiceSummary: choiceSummary, choiceText: choiceText, FIXED_LABELS: FIXED,
    getSessionRows: getSessionRows, getProcessRows: getProcessRows, getDetailRows: getProcessRows, summaryText: summaryText,
    processCsvText: processCsvText, processCsvCells: processCsvCells, CSV_HEADER: CSV_HEADER,
    formatCsvDateTime: formatCsvDateTime, buildDetailCsvRows: buildDetailCsvRows
  };
});
