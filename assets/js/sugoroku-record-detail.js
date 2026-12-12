/*
 * どのまな すごろく — Record Process Detail / CSV Shared Logic
 * (Phase LEARNING-RECORD-PROCESS-PHASE-C)
 *
 * sugoroku-app.html（教材内「きろく」・CSV）と learning-records.html（共通「学習のきろく」）が
 * 過程行・CSV行の組み立てを**同一関数**として共有する（Phase A/B と同じ方式）。
 *
 * 保存形式（sugoroku_log の payload。1ゲーム=1レコード、手番ごとに追記して更新）:
 *   cells(マスの数), players(人数), turnCount(手番の数), finished(ゴールまで行ったか), durationSec(所要秒)
 *   turns[{n, who, dice, from, to, event}]（上限あり。超えたぶんは turnsOmitted）
 * who は「プレイヤー3」「CPU1」のような番号つき固定表記（変更可能なプレイヤー名は保存しない）。
 * event は教材が固定で持つイベント名のみ。カスタムマスの文字・写真は保存しない。正誤は作らない。
 *
 * Runtime: ブラウザ(window.donomanaSugorokuRecordDetail)とNode.js(require)の両方で動作。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.donomanaSugorokuRecordDetail = factory();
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

  var SECTION_TITLE = 'てばんごとの かてい';
  var CSV_HEADER = ['日付', '時刻', 'マスのかず', 'にんずう', 'てばん', 'ゴール', 'てばんごとのかてい'];

  function getProcessRows(entry) {
    var p = payloadOf(entry);
    if (!Array.isArray(p.turns)) return [];
    var multi = isNum(p.players) && p.players > 1;
    var rows = [];
    p.turns.forEach(function (t) {
      if (!t || typeof t !== 'object' || !isNum(t.dice) || !isNum(t.to)) return;
      var n = rows.length + 1;
      var who = (multi && typeof t.who === 'string' && t.who !== '') ? t.who + ' ' : '';
      var moved = isNum(t.from) && (t.to - t.from === t.dice);
      var ev = (typeof t.event === 'string' && t.event !== '') ? t.event : '';
      var v;
      if (ev) v = who + 'さいころ' + t.dice + '：' + t.to + 'マス目（' + ev + '）';
      else if (moved) v = who + 'さいころ' + t.dice + '：' + t.dice + 'マス すすんだ';
      else v = who + 'さいころ' + t.dice + '：' + t.to + 'マス目';
      rows.push({ label: n + 'かいめ', value: v });
    });
    if (isNum(p.turnsOmitted) && p.turnsOmitted > 0) rows.push({ label: 'ほか', value: Math.floor(p.turnsOmitted) + 'かいぶんは きろくしていません' });
    return rows;
  }
  function summaryText(entry) {
    var p = payloadOf(entry);
    var t = 'すごろく';
    if (isNum(p.cells)) t += ' ' + Math.floor(p.cells) + 'マス';
    if (isNum(p.players)) t += ' ' + Math.floor(p.players) + 'にん';
    if (isNum(p.turnCount)) t += '　' + Math.floor(p.turnCount) + 'かい さいころをふった';
    t += p.finished === true ? '（ゴール）' : '（とちゅうまで）';
    return t;
  }
  function csvRow(entry, dt) {
    var p = payloadOf(entry);
    return [dt.date, dt.time, isNum(p.cells) ? p.cells : '', isNum(p.players) ? p.players : '', isNum(p.turnCount) ? p.turnCount : '', p.finished === true ? 'ゴール' : 'とちゅうまで', processCsvText(entry)];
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
