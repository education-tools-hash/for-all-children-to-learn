/*
 * どのまな マッチング — Record Process Detail / CSV Shared Logic
 * (Phase LEARNING-RECORD-PROCESS-PHASE-A)
 *
 * matching-app.html（教材内「きろく」）と learning-records.html（共通「学習のきろく」）
 * が同一の過程行・CSV行の組み立て関数を共有する。
 *
 * 保存形式（matching_log の payload。既存の集計フィールドは無変更）:
 *   moves, durationSec, usedCustomSet, pairs(=ペア数) ... 既存
 *   movesDetail:[{pair, result:'match'|'miss', cards:[a,b], pair2?, player?}]  ... 追加
 *     pair   : 最初にめくったカードのペア番号(_pid, 0始まり)
 *     pair2  : miss のときだけ、2枚目のカードのペア番号
 *     cards  : めくった2枚。標準セットはカード名、カスタムセット(usedCustomSet)は
 *              自由入力のため名前は保存せずペア番号(_pid)のみ
 *     player : 対戦モードのみ、プレイヤー番号(1始まり)。名前は保存しない
 *   movesDetailOmitted:number ... 上限を超えて記録しなかった手数（超えた分は件数のみ）
 * 旧記録には movesDetail が無く、その場合は過程行を一切出さない。
 *
 * Runtime: ブラウザ(window.donomanaMatchingRecordDetail)とNode.js(require)の両方で動作。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.donomanaMatchingRecordDetail = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.0.0';
  var MOVES_DETAIL_MAX = 60;
  var CSV_PROCESS_HEADER = 'もんだいごとのかてい';
  var CSV_PROCESS_JOINER = ' / ';
  var LEVEL_NAMES = { easy: 'かんたん', normal: 'ふつう', hard: 'むずかしい' };
  var MODE_NAMES = { solo: 'ひとりで', vs: 'たいせん' };

  function isInt(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && Math.floor(v) === v; }

  function validMoves(p) {
    if (!p || !Array.isArray(p.movesDetail)) return [];
    return p.movesDetail.filter(function (m) {
      return m && typeof m === 'object' && isInt(m.pair) && (m.result === 'match' || m.result === 'miss') && Array.isArray(m.cards);
    });
  }

  function cardText(v) {
    return (typeof v === 'string' && v !== '') ? v : null;
  }

  function missText(m, custom) {
    if (custom) return null;
    var a = cardText(m.cards[0]), b = cardText(m.cards[1]);
    return (a && b) ? (a + 'と' + b) : null;
  }

  function omittedCount(p) {
    return (p && isInt(p.movesDetailOmitted) && p.movesDetailOmitted > 0) ? p.movesDetailOmitted : 0;
  }

  // 教材内・共通詳細・CSVの3経路が共有する唯一の組み立て関数。
  function getProcessRows(entry) {
    if (!entry || typeof entry !== 'object') return [];
    var p = (entry.payload && typeof entry.payload === 'object') ? entry.payload : {};
    var moves = validMoves(p);
    if (moves.length === 0) return [];
    var custom = p.usedCustomSet === true;
    var rows = [];
    moves.forEach(function (m, idx) {
      if (m.result !== 'match') return;
      var pid = m.pair;
      var misses = moves.slice(0, idx).filter(function (x) {
        return x.result === 'miss' && (x.pair === pid || x.pair2 === pid);
      });
      var attempts = misses.length + 1;
      var name = custom ? ('ペア' + (pid + 1)) : (cardText(m.cards[0]) || ('ペア' + (pid + 1)));
      var line;
      if (attempts === 1) {
        line = name + '：1かいめで マッチ';
      } else {
        line = name + '：' + attempts + 'かいめで マッチ';
        var shown = misses.map(function (x) { return missText(x, custom); }).filter(Boolean);
        if (shown.length > 0) line += '（' + shown.join('、') + 'を選んだ）';
      }
      rows.push({ label: 'もんだい' + (rows.length + 1), value: line });
    });
    var omitted = omittedCount(p);
    if (omitted > 0) {
      rows.push({ label: 'メモ', value: '手ごとの きろくは 最初の' + moves.length + '手までです（のこり' + omitted + '手）' });
    }
    return rows;
  }

  function processCsvText(entry) {
    return getProcessRows(entry).map(function (r) { return r.label + ' ' + r.value; }).join(CSV_PROCESS_JOINER);
  }

  function getDetailRows(entry) {
    return getProcessRows(entry);
  }

  // matching-app.html exportMatchRecordsCSV() と同一の9列＋末尾に過程列を1列追加（計10列）。
  var CSV_HEADER = ['日付', '時刻', 'モード', 'むずかしさ', 'ペア数', 'かいすう', 'にんずう', 'かかった時間(びょう)', 'オリジナルセット', CSV_PROCESS_HEADER];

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

  function buildDetailCsvRows(log) {
    var rows = [CSV_HEADER.slice()];
    (log || []).forEach(function (entry) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
      var p = (entry.payload && typeof entry.payload === 'object') ? entry.payload : {};
      var dt = formatCsvDateTime(entry.timestamp);
      rows.push([
        dt.date, dt.time,
        MODE_NAMES[p.mode] || '',
        LEVEL_NAMES[p.level] || '',
        (typeof p.pairs === 'number') ? p.pairs : '',
        (typeof p.moves === 'number') ? p.moves : '',
        (typeof p.playerCount === 'number') ? p.playerCount : '',
        (typeof p.durationSec === 'number') ? p.durationSec : '',
        p.usedCustomSet ? 'はい' : 'いいえ',
        processCsvText(entry)
      ]);
    });
    return rows;
  }

  return {
    VERSION: VERSION,
    MOVES_DETAIL_MAX: MOVES_DETAIL_MAX,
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
