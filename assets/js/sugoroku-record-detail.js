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
 *   ranks[{who, rank, done, pos}]（最終順位。ゴールした順に1位から、未ゴールは進んだマスの多い順に続け、同じマスは同順位。
 *     途中の記録(finished が true でない)では「いまの順位」。人数が2人以上のときだけ表示。who は固定表記のみ）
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

  // 表示の見出し(教材内・共通画面)は、ひらがなを読み取りやすいよう単語ごとに空白を入れる。CSV の列名は空白なし(表計算で扱いやすい)で、表示とは別の定数にする。
  var SECTION_TITLE = 'さいころを ふった じゅんばん';
  var CSV_PROCESS_TITLE = 'さいころをふったじゅんばん';
  var RANK_TITLE_FINAL = 'さいしゅうじゅんい';
  var RANK_TITLE_NOW = 'いまの じゅんい（とちゅうまで）';
  var CSV_RANK_HEADER = 'さいしゅうじゅんい';
  var CSV_HEADER = ['日付', '時刻', 'マスのかず', 'にんずう', 'てばん', 'ゴール', CSV_RANK_HEADER, CSV_PROCESS_TITLE];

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

  // 固定の呼び方(プレイヤーN / CPUN)だけを順位表示に使う。それ以外(自由入力が紛れた場合)は出さない。
  var WHO_RE = /^(プレイヤー[0-9]{1,2}|CPU[0-9]{1,2})$/;
  function getRanks(entry) {
    var p = payloadOf(entry);
    if (!Array.isArray(p.ranks)) return [];
    var out = [];
    p.ranks.forEach(function (r, i) {
      if (!r || typeof r !== 'object' || typeof r.who !== 'string' || !WHO_RE.test(r.who) || !isNum(r.rank) || r.rank < 1) return;
      out.push({ who: r.who, rank: Math.floor(r.rank), i: i });
    });
    out.sort(function (a, b) { return (a.rank - b.rank) || (a.i - b.i); });
    return out;
  }
  function rankValue(entry) {
    var rs = getRanks(entry);
    if (rs.length < 2) return '';   // 1人用など、順位を付ける意味のない記録は出さない
    return rs.map(function (r) { return r.rank + 'い ' + r.who; }).join('・');
  }
  // 結果の行(最終順位。途中の記録は「いまの じゅんい（とちゅうまで）」)。順位のない記録は [] 。
  function getResultRows(entry) {
    var v = rankValue(entry);
    if (!v) return [];
    return [{ label: payloadOf(entry).finished === true ? RANK_TITLE_FINAL : RANK_TITLE_NOW, value: v }];
  }
  // 共通の学習のきろくの詳細: 順位の行 + てばんごとの過程
  // kind は共通画面(learning-records.html)の見分け用(任意の付加情報): 'result'=順位の行(帯・太字)、
  // 'section'=過程の見出し(行ではなく見出しとして描く)、'process'=過程の行(行間を広げる)。kind を知らない画面でも label/value だけで読める。
  function getDetailRows(entry) {
    var out = getResultRows(entry).map(function (r) { return { label: r.label, value: r.value, kind: 'result' }; });
    var proc = getProcessRows(entry);
    if (proc.length) {
      out.push({ label: SECTION_TITLE, value: '', kind: 'section' });
      proc.forEach(function (r) { out.push({ label: r.label, value: r.value, kind: 'process' }); });
    }
    return out;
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
    return [dt.date, dt.time, isNum(p.cells) ? p.cells : '', isNum(p.players) ? p.players : '', isNum(p.turnCount) ? p.turnCount : '', p.finished === true ? 'ゴール' : 'とちゅうまで', rankValue(entry), processCsvText(entry)];
  }

  return {
    VERSION: VERSION,
    SECTION_TITLE: SECTION_TITLE,
    CSV_PROCESS_HEADER: CSV_HEADER[CSV_HEADER.length - 1],
    CSV_PROCESS_JOINER: CSV_PROCESS_JOINER,
    getProcessRows: getProcessRows,
    getResultRows: getResultRows,
    getDetailRows: getDetailRows,
    RANK_TITLE_FINAL: RANK_TITLE_FINAL,
    RANK_TITLE_NOW: RANK_TITLE_NOW,
    CSV_RANK_HEADER: CSV_RANK_HEADER,
    processCsvText: processCsvText,
    summaryText: summaryText,
    CSV_HEADER: CSV_HEADER,
    formatCsvDateTime: formatCsvDateTime,
    buildDetailCsvRows: buildDetailCsvRows
  };
});
