/*
 * どのまな おかねのおべんきょう — Record Detail / CSV Shared Logic
 * (Phase LEARNING-RECORD-DETAIL-PARITY-SIMPLE-BATCH-1)
 *
 * okane-app.html（App-local「きろく」モーダルの「かつどうログ」表示・
 * exportRecordsCSV()の「# かつどうログ」section）とlearning-records.html
 * （共通「学習の記録」）の両方から読み込み、CSV行の組み立てを**同一関数**
 * として共有する（directions-record-detail.jsと同じ「App固有shared
 * module」パターン）。
 *
 * Root Investigation実測（okane-app.html:1796-1799実測）: 1 log entry =
 * {ts(ISO), type('match'|'shop'|'mondai'|'mistake'), detail(既にApp自身が
 * 生成した教師向け自然文), schemaVersion}。detail以外に金額・回答・正解を
 * 個別に保持するfieldは一切存在しない（App-local自身の「かつどうログ」
 * CSV(1987-1992行目)も日付/時刻/しゅるい/ないようの4列のみで、それ以上の
 * 構造化fieldを出力していない）。
 *
 * したがって旧記録(data なし)では、getDetailRows()は空配列を返す——detail文字列から
 * 金額や正誤を推測・逆算しない（Phase §5.4 No Invented Semantics）。
 * 【Phase E 過程記録】新しい記録は entry.data(okane-app.html の logActivity 第3引数: 数値と
 * 固定の言葉だけ)を持ち、その記録だけ問題ごとの過程の行を返す。教材内・共通画面・CSV(末尾の「かてい」列)
 * が同じ関数を使う。
 * summary（=detail）とactivity（=type、既存ACTIVITY_LABELSで学習アプリ側と
 * 共有のshop/mondai/mistake/matchラベルが定義済み）は既にLevel 1として
 * Common側へ表示済みのため、Level 2として追加できる保存済みfieldが
 * そもそも存在しない。今回の実質的な追加はCSV parityのみ。
 *
 * 「# サマリー」section（learningRecords、matchPlayed等の生涯累積統計）は
 * 別のnon-Foundation storageのため対象外（既存adapterコメントと同じ判断）。
 *
 * Runtime: ブラウザ(window.donomanaOkaneRecordDetail)とNode.js(require)の
 * 両方で動作するUMD風の最小ラッパー。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.donomanaOkaneRecordDetail = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.0.0';

  // okane-app.html:1989のtypeLabel分岐と完全に同一(Source of Truth)。
  var TYPE_LABELS = { match: 'マッチング', shop: 'おかいもの', mondai: 'もんだい', mistake: 'まちがい' };
  function typeLabel(type) {
    return TYPE_LABELS[type] || 'その他';
  }

  // Level 2 Detail rows(Phase E 過程記録): 新しい記録は構造化項目 entry.data(okane-app.html の logActivity 第3引数)を持つ。
  // data がある記録だけ、問題ごとの過程の行を1行返す。旧記録(文章 detail だけ)は常に空配列(文章からの逆算はしない)。
  // data には数値と固定の言葉(組み込みの商品名・コインとおさつの名前)だけが入る。じぶんでつくった商品の名前は保存されない。
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function yen(v) { return Math.floor(v) + '円'; }
  function safeName(v) {
    if (typeof v !== 'string') return '';
    var t = v.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    return (t.length >= 1 && t.length <= 20) ? t : '';
  }
  var PROCESS_LABELS = { match_wrong: 'マッチング', match_done: 'マッチング', mondai_wrong: 'もんだい', mondai_done: 'もんだい', shop_short: 'おかいもの', shop_done: 'おかいもの' };
  function processRow(entry) {
    var d = (entry && typeof entry === 'object' && entry.data && typeof entry.data === 'object') ? entry.data : null;
    if (!d || typeof d.k !== 'string') return null;
    var v = '';
    if (d.k === 'match_wrong') {
      var tn = safeName(d.target);
      if (!tn || !isNum(d.chosen) || !isNum(d.answer)) return null;
      v = tn + 'の え：' + yen(d.chosen) + 'を えらんだ（せいかいは ' + yen(d.answer) + '）';
    } else if (d.k === 'match_done') {
      if (!isNum(d.pairs)) return null;
      v = 'ぜんぶ せいかい（' + Math.floor(d.pairs) + 'もん）';
    } else if (d.k === 'mondai_wrong') {
      if (!Array.isArray(d.items) || !d.items.length || d.items.length > 2 || !isNum(d.chosen) || !isNum(d.answer)) return null;
      var parts = [];
      for (var i = 0; i < d.items.length; i++) {
        var it = d.items[i], nm = it && safeName(it.name);
        if (!nm || !isNum(it.price)) return null;
        parts.push(nm + ' ' + yen(it.price));
      }
      var head = parts.join(' と ');
      if (d.qt === 'change' && isNum(d.paid)) head += '・' + yen(d.paid) + ' はらう';
      v = head + '：' + yen(d.chosen) + 'を えらんだ（せいかいは ' + yen(d.answer) + '）';
    } else if (d.k === 'mondai_done') {
      if (!isNum(d.correct) || !isNum(d.total)) return null;
      v = Math.floor(d.correct) + '/' + Math.floor(d.total) + 'もん せいかい';
    } else if (d.k === 'shop_short') {
      if (!isNum(d.total) || !isNum(d.paid)) return null;
      v = 'ごうけい ' + yen(d.total) + '：' + yen(d.paid) + 'では たりなかった（あと ' + yen(d.total - d.paid) + '）';
    } else if (d.k === 'shop_done') {
      if (!isNum(d.total) || !isNum(d.change)) return null;
      v = 'ごうけい ' + yen(d.total) + (isNum(d.paid) ? '：' + yen(d.paid) + 'を はらった' : '') + '（おつり ' + yen(d.change) + '）';
    } else return null;
    return { label: PROCESS_LABELS[d.k], value: v };
  }
  function getDetailRows(entry) {
    var r = processRow(entry);
    return r ? [r] : [];
  }
  function processCsvText(entry) {
    var r = processRow(entry);
    return r ? (r.label + ' ' + r.value) : '';
  }

  // ────────────────────────────────────────────────────────────
  //  CSV（okane-app.html:1986-1992「# かつどうログ」sectionと同一の4列・
  //  行内容。「# サマリー」sectionは非Foundation storageのため対象外）。
  // ────────────────────────────────────────────────────────────

  // 既存の4列の後ろに、過程の列を足す(旧記録は空)。
  var CSV_PROCESS_HEADER = 'かてい';
  var CSV_HEADER = ['日付', '時刻', 'しゅるい', 'ないよう', CSV_PROCESS_HEADER];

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
      var dt = formatCsvDateTime(entry.ts);
      rows.push([
        dt.date,
        dt.time,
        typeLabel(entry.type),
        (typeof entry.detail === 'string') ? entry.detail : '',
        processCsvText(entry)
      ]);
    });
    return rows;
  }

  return {
    VERSION: VERSION,
    TYPE_LABELS: TYPE_LABELS,
    typeLabel: typeLabel,
    getDetailRows: getDetailRows,
    processCsvText: processCsvText,
    CSV_PROCESS_HEADER: CSV_PROCESS_HEADER,
    CSV_HEADER: CSV_HEADER,
    formatCsvDateTime: formatCsvDateTime,
    buildDetailCsvRows: buildDetailCsvRows
  };
});
