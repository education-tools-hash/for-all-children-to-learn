/*
 * どのまな Supporter Record Dashboard — Adapter Foundation (Phase T8-B1)
 *
 * 「21種類のRecordを、安全な共通Recordへ変換できる層」を提供する。
 * Dashboard UI・Timeline UI・横断CSV UIはこのモジュールに含まない(T8-B2以降)。
 *
 * 設計根拠: docs/design-system/donomana-supporter-record-dashboard-design-v1_0.md
 *   - Foundation Persistent = 21 apps。うちStandard Core Schema実利用は5本のみ、
 *     残り16本は独自entry shape(§2)。→ Adapter Registry方式を採用(§9.4)。
 *   - Existing storage keysをread-only aggregation(Global Indexは不採用、§9.2)。
 *   - Device-level first。kyou-no-kirokuはchildName等を含む別domainのため
 *     既定Timelineから除外(includeInDefaultTimeline:false、§7/§20)。
 *   - gaze-keyboardはCommunication History Standardの別系統のため、このAdapter
 *     Registry(21本)には含めない(§21、既存donomana-communication-history-
 *     standard-v1_0.md §3の決定を踏襲)。
 *   - sst-appはFoundation正式storage(sst_activity_log_v1)のみ読む。日記storage
 *     (sst_diary_entries_v1)は絶対に参照しない(§22)。
 *   - nazori-appの画像(canvas dataURL)はnormalized objectへコピーしない。
 *     hasMedia:trueのみを返す(§23)。
 *   - Timeline summaryでは個人名・自由入力を既定では表示しない(§16/§43)。
 *     bosai-appの氏名、nazori-appのallChars(名前受容と明記済み)、register-app
 *     の商品名はいずれもsummaryへ含めず、件数・金額等の非個人情報のみで組み立てる。
 *
 * Runtime: ブラウザ(window.donomanaRecordDashboard)とNode.js(require)の両方で
 * 動作するUMD風の最小ラッパー。新規external dependencyなし(§50)。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.donomanaRecordDashboard = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.0.0';

  // ────────────────────────────────────────────────────────────
  //  Internal helpers (not part of the public API)
  // ────────────────────────────────────────────────────────────

  function getDefaultStorage() {
    try {
      return (typeof localStorage !== 'undefined') ? localStorage : null;
    } catch (e) {
      // 一部環境(プライベートモード等)ではlocalStorageアクセス自体がthrowしうる。
      return null;
    }
  }

  // 各appのtimestamp/date/time相当のfieldを受け取り、ISO 8601文字列へ正規化する。
  // Date/ISO文字列/epoch ms/ja-JPロケール文字列を受け付け、解析できない場合は
  // nullを返す(Dashboard全体をInvalid Dateでthrowさせない、§11/§29)。
  function toIsoTimestamp(value) {
    if (value === null || value === undefined || value === '') return null;
    var d;
    if (value instanceof Date) {
      d = value;
    } else if (typeof value === 'number') {
      d = new Date(value);
    } else if (typeof value === 'string') {
      d = new Date(value);
    } else {
      return null;
    }
    return isNaN(d.getTime()) ? null : d.toISOString();
  }

  // Foundation I/Oプリミティブ(donomanaRecordReadLog)と同じcontractのsafe reader。
  // missing key/empty/malformed JSON/valid non-arrayは全て安全にitems:[]。
  // 1app分の破損が他appの収集を妨げない(§24)。書き込みは一切行わない(§25)。
  // anomalyは診断用(§55): キー未設定/空("そのアプリを一度も使っていない"という
  // 正常な状態)はnull、実際の破損(malformed JSON/valid non-array等)のみ理由文字列
  // を返す。呼び出し側はitems([]を含む)をそのまま処理継続してよい。
  function safeReadArray(storage, key) {
    if (!storage || typeof key !== 'string') return { items: [], anomaly: null };
    var raw;
    try {
      raw = storage.getItem(key);
    } catch (e) {
      return { items: [], anomaly: 'read-exception' };
    }
    if (!raw) return { items: [], anomaly: null };
    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return { items: [], anomaly: 'malformed-json' };
    }
    if (Array.isArray(parsed)) return { items: parsed, anomaly: null };
    return { items: [], anomaly: 'non-array' };
  }

  // kyou-no-kiroku等、storageKeyの値がrecord配列そのものではなく複合object
  // ({children:[...], records:[...]}等)の場合のsafe reader(donomanaRecord
  // ReadNestedCollectionと同じcontract)。anomalyの考え方はsafeReadArrayと同じ。
  function safeReadNested(storage, key, field) {
    if (!storage || typeof key !== 'string') return { items: [], anomaly: null };
    var raw;
    try {
      raw = storage.getItem(key);
    } catch (e) {
      return { items: [], anomaly: 'read-exception' };
    }
    if (!raw) return { items: [], anomaly: null };
    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return { items: [], anomaly: 'malformed-json' };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { items: [], anomaly: 'non-object' };
    var arr = parsed[field];
    return Array.isArray(arr) ? { items: arr, anomaly: null } : { items: [], anomaly: 'non-array-field' };
  }

  // ────────────────────────────────────────────────────────────
  //  Normalized Record Contract
  //
  //  {
  //    timestamp:    ISO 8601 string または null(解析不能/欠落時)
  //    appId:        string  — 常にAdapter Registry側のcanonical値(raw recordの
  //                  自称appIdは信用しない。§12: 別appへの偽装を防ぐ)
  //    appName:      string  — Adapter Registryから(§9決定A、apps-data.json複製せず)
  //    category:     string  — 同上
  //    activity:     string  — 判別できない場合は 'unknown'(§13)
  //    summary:      string  — plain text のみ。HTML fragment禁止(§14)。教師が読む
  //                  短い日本語1〜2文。score等の生値だけの機械的な文字列にしない。
  //                  自動評価語(苦手/成長した/できるようになった等)を含めない(§15)。
  //    metrics:      object  — 存在するfieldだけを持つ。存在しないmetricを0として
  //                  捏造しない(§17)。
  //    inputMethod:  string または null — 実値がある場合のみ(推測禁止、§18)。
  //    privacyLevel: 'low' | 'medium' | 'high'(§19、表示上の警告ではなく内部制御用)
  //    hasMedia:     boolean — 画像等バイナリ的データを元recordが持つ場合true。
  //                  実体(base64等)はここに複製しない(§23/§34)。
  //  }
  // ────────────────────────────────────────────────────────────

  function buildNormalized(adapter, partial) {
    return {
      timestamp: (typeof partial.timestamp === 'string') ? partial.timestamp : null,
      appId: adapter.appId,
      appName: adapter.appName,
      category: adapter.category,
      activity: (typeof partial.activity === 'string' && partial.activity) ? partial.activity : 'unknown',
      summary: (typeof partial.summary === 'string' && partial.summary) ? partial.summary : '（この記録の概要を生成できませんでした）',
      metrics: (partial.metrics && typeof partial.metrics === 'object' && !Array.isArray(partial.metrics)) ? partial.metrics : {},
      inputMethod: (typeof partial.inputMethod === 'string' && partial.inputMethod) ? partial.inputMethod : null,
      privacyLevel: adapter.privacyLevel,
      hasMedia: partial.hasMedia === true
    };
  }

  // adapter.normalize()を1件ずつtry/catchで隔離する。adapterがthrowしても
  // collectRecords()全体をthrowさせない(§26)。storage全体はvalid arrayでも
  // 個々のentryがnull/文字列/配列等の場合は安全にskipする(§30)。
  function normalizeOneEntry(adapter, rawRecord) {
    if (!rawRecord || typeof rawRecord !== 'object' || Array.isArray(rawRecord)) return null;
    var partial;
    try {
      partial = adapter.normalize(rawRecord);
    } catch (e) {
      return null;
    }
    if (!partial || typeof partial !== 'object') return null;
    return buildNormalized(adapter, partial);
  }

  // ────────────────────────────────────────────────────────────
  //  Adapter Registry(21 Foundation apps)
  //
  //  各adapterの normalize(raw) は raw storage 1entryを受け取り、
  //  { timestamp, activity, summary, metrics, inputMethod, hasMedia } の
  //  部分objectを返す(appId/appName/category/privacyLevelはbuildNormalized側で
  //  adapter定義から補完するためadapter.normalize()は返さない)。
  //
  //  フィールド名は実コード(各app html)から確認したものを使用。架空schemaを
  //  想定しない(§35)。未確認・不確実な部分は安全側(null/'unknown'/フィールド
  //  省略)へフォールバックする。
  // ────────────────────────────────────────────────────────────

  var RECORD_ADAPTERS = {};

  function registerAdapter(def) {
    RECORD_ADAPTERS[def.appId] = def;
  }

  // ---- Standard Core Schema実利用 5本 ----
  // donomanaRecordCreate()の { timestamp, appId, activity, inputMethod,
  // schemaVersion, payload } を実際に使うアプリ。ただし共通schemaでも
  // payload構造はアプリごとに異なるため、共通adapterで雑にsummaryまで
  // 処理しない(§37)。

  registerAdapter({
    appId: 'janken-app',
    appName: 'じゃんけん まなぼう！',
    category: '認知支援',
    storageKey: 'janken_log',
    structure: 'flat',
    privacyLevel: 'low',
    includeInDefaultTimeline: true,
    // 過程記録(Phase LEARNING-RECORD-PROCESS-PHASE-B): 実体はassets/js/janken-record-detail.js
    // (App-localの「きろく」と共有、文言の二重実装禁止)。
    getDetails: function (e) {
      return (typeof donomanaJankenRecordDetail !== 'undefined') ? donomanaJankenRecordDetail.getDetailRows(e) : [];
    },
    getCsvActions: function () {
      if (typeof donomanaJankenRecordDetail === 'undefined') return [];
      var D = donomanaJankenRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 じゃんけんのきろくをCSVで保存',
          filenamePrefix: 'janken-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    },
    normalize: function (r) {
      var p = r.payload || {};
      var total = (typeof p.total === 'number') ? p.total : null;
      var correct = (typeof p.correct === 'number') ? p.correct : null;
      var mistakes = Array.isArray(p.mistakes) ? p.mistakes : [];
      var summary;
      if (total !== null && correct !== null) {
        summary = total + '問中' + correct + '問正解';
        if (mistakes.length > 0) summary += '。' + mistakes.length + '問で間違いがありました';
      } else {
        summary = 'じゃんけんクイズに取り組みました';
      }
      var metrics = {};
      if (total !== null) metrics.total = total;
      if (correct !== null) metrics.correct = correct;
      metrics.mistakeCount = mistakes.length;
      return {
        timestamp: toIsoTimestamp(r.timestamp),
        activity: (typeof p.mode === 'string') ? p.mode : 'unknown',
        summary: summary,
        metrics: metrics,
        inputMethod: (typeof r.inputMethod === 'string') ? r.inputMethod : null,
        hasMedia: false
      };
    }
  });

  // 過程記録(Phase LEARNING-RECORD-PROCESS-PHASE-C): 記録を新設した教材。実体はassets/js/timetable-record-detail.js
  // (App-localの「きろく」と共有、文言の二重実装禁止)。自由入力(カスタム予定・カスタムマス・プレイヤー名)は保存しない。
  registerAdapter({
    appId: 'timetable-app',
    appName: 'じこくひょう',
    category: '学習アプリ',
    storageKey: 'timetable_log',
    structure: 'flat',
    privacyLevel: 'low',
    includeInDefaultTimeline: true,
    getDetails: function (e) {
      return (typeof donomanaTimetableRecordDetail !== 'undefined') ? donomanaTimetableRecordDetail.getDetailRows(e) : [];
    },
    getCsvActions: function () {
      if (typeof donomanaTimetableRecordDetail === 'undefined') return [];
      var D = donomanaTimetableRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 じこくひょうのきろくをCSVで保存',
          filenamePrefix: 'timetable-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    },
    normalize: function (r) {
      var p = r.payload || {};
      var total = (typeof p.total === 'number') ? p.total : null;
      var correct = (typeof p.correct === 'number') ? p.correct : null;
      var metrics = {};
      if (total !== null) metrics.total = total;
      if (correct !== null) metrics.correct = correct;
      var modeKey = (typeof p.mode === 'string') ? p.mode : 'unknown';
      return {
        timestamp: toIsoTimestamp(r.timestamp),
        activity: 'timetable-' + modeKey,
        summary: (total !== null && correct !== null) ? (total + '問中' + correct + '問正解') : 'じこくひょうに取り組みました',
        metrics: metrics,
        inputMethod: (typeof r.inputMethod === 'string') ? r.inputMethod : null,
        hasMedia: false
      };
    }
  });

  // 過程記録(Phase LEARNING-RECORD-PROCESS-PHASE-C): 記録を新設した教材。実体はassets/js/sugoroku-record-detail.js
  // (App-localの「きろく」と共有、文言の二重実装禁止)。自由入力(カスタム予定・カスタムマス・プレイヤー名)は保存しない。
  registerAdapter({
    appId: 'sugoroku-app',
    appName: 'すごろく',
    category: '認知支援',
    storageKey: 'sugoroku_log',
    structure: 'flat',
    privacyLevel: 'low',
    includeInDefaultTimeline: true,
    getDetails: function (e) {
      return (typeof donomanaSugorokuRecordDetail !== 'undefined') ? donomanaSugorokuRecordDetail.getDetailRows(e) : [];
    },
    getCsvActions: function () {
      if (typeof donomanaSugorokuRecordDetail === 'undefined') return [];
      var D = donomanaSugorokuRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 すごろくのきろくをCSVで保存',
          filenamePrefix: 'sugoroku-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    },
    normalize: function (r) {
      var p = r.payload || {};
      var turns = (typeof p.turnCount === 'number') ? p.turnCount : null;
      var metrics = {};
      if (turns !== null) metrics.turns = turns;
      if (typeof p.cells === 'number') metrics.cells = p.cells;
      if (typeof p.durationSec === 'number') metrics.durationSec = p.durationSec;
      return {
        timestamp: toIsoTimestamp(r.timestamp),
        activity: 'sugoroku-game',
        summary: (turns !== null) ? ('すごろくを' + turns + '回さいころを振って' + (p.finished === true ? 'ゴールしました' : '遊びました')) : 'すごろくで遊びました',
        metrics: metrics,
        inputMethod: (typeof r.inputMethod === 'string') ? r.inputMethod : null,
        hasMedia: false
      };
    }
  });

  // 過程記録(Phase LEARNING-RECORD-PROCESS-PHASE-C): 記録を新設した教材。実体はassets/js/cup-game-record-detail.js
  // (App-localの「きろく」と共有、文言の二重実装禁止)。自由入力(カスタム予定・カスタムマス・プレイヤー名)は保存しない。
  registerAdapter({
    appId: 'cup_game',
    appName: 'どこかな？カップゲーム',
    category: '認知支援',
    storageKey: 'cup_game_log',
    structure: 'flat',
    privacyLevel: 'low',
    includeInDefaultTimeline: true,
    getDetails: function (e) {
      return (typeof donomanaCupGameRecordDetail !== 'undefined') ? donomanaCupGameRecordDetail.getDetailRows(e) : [];
    },
    getCsvActions: function () {
      if (typeof donomanaCupGameRecordDetail === 'undefined') return [];
      var D = donomanaCupGameRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 カップゲームのきろくをCSVで保存',
          filenamePrefix: 'cup-game-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    },
    normalize: function (r) {
      var p = r.payload || {};
      var total = (typeof p.total === 'number') ? p.total : null;
      var correct = (typeof p.correct === 'number') ? p.correct : null;
      var metrics = {};
      if (total !== null) metrics.total = total;
      if (correct !== null) metrics.correct = correct;
      if (typeof p.cups === 'number') metrics.cups = p.cups;
      return {
        timestamp: toIsoTimestamp(r.timestamp),
        activity: 'cup-game',
        summary: (total !== null && correct !== null) ? (total + '回中' + correct + '回正解') : 'カップゲームで遊びました',
        metrics: metrics,
        inputMethod: (typeof r.inputMethod === 'string') ? r.inputMethod : null,
        hasMedia: false
      };
    }
  });

  registerAdapter({
    appId: 'register-app',
    appName: 'はんばいかい レジ',
    category: '学習アプリ',
    storageKey: 'register_log',
    structure: 'flat',
    // items[].name は教師の自由入力(T7-J)。Timeline既定summaryには含めない(§43)。
    privacyLevel: 'medium',
    includeInDefaultTimeline: true,
    normalize: function (r) {
      var p = r.payload || {};
      var itemCount = (typeof p.itemCount === 'number') ? p.itemCount : null;
      var totalAmount = (typeof p.totalAmount === 'number') ? p.totalAmount : null;
      var summary;
      if (itemCount !== null && totalAmount !== null) {
        summary = itemCount + '点購入。合計' + totalAmount + '円';
      } else {
        summary = 'お買い物ごっこに取り組みました';
      }
      var metrics = {};
      if (itemCount !== null) metrics.itemCount = itemCount;
      if (totalAmount !== null) metrics.totalAmount = totalAmount;
      if (typeof p.paymentReceived === 'number') metrics.paymentReceived = p.paymentReceived;
      if (typeof p.change === 'number') metrics.change = p.change;
      return {
        timestamp: toIsoTimestamp(r.timestamp),
        activity: 'checkout',
        summary: summary,
        metrics: metrics,
        inputMethod: (typeof r.inputMethod === 'string') ? r.inputMethod : null,
        hasMedia: false
      };
    },
    // 過程記録(Phase LEARNING-RECORD-PROCESS-PHASE-A): 実体はassets/js/register-record-detail.js
    // (App-localの「きろく」と共有、文言の二重実装禁止)。既存metricsと重複する行は追加しない。
    getDetails: function (e) {
      return (typeof donomanaRegisterRecordDetail !== 'undefined') ? donomanaRegisterRecordDetail.getDetailRows(e) : [];
    },
    // CSV Parity。App-localの「CSVで書き出す」と同じ7列＋末尾に過程列(計8列)。
    getCsvActions: function () {
      if (typeof donomanaRegisterRecordDetail === 'undefined') return [];
      var D = donomanaRegisterRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 レジのきろくをCSVで保存',
          filenamePrefix: 'register-app-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    }
  });

  registerAdapter({
    appId: 'tokei-app',
    appName: 'とけい',
    category: '学習アプリ',
    storageKey: 'tokei_log',
    structure: 'flat',
    privacyLevel: 'low',
    includeInDefaultTimeline: true,
    normalize: function (r) {
      var p = r.payload || {};
      var total = (typeof p.total === 'number') ? p.total : null;
      var correct = (typeof p.correct === 'number') ? p.correct : null;
      var summary = (total !== null && correct !== null) ? (total + '問中' + correct + '問正解') : 'とけいクイズに取り組みました';
      var metrics = {};
      if (total !== null) metrics.total = total;
      if (correct !== null) metrics.correct = correct;
      if (typeof p.retried === 'number') metrics.retried = p.retried;
      if (typeof p.avgTimeSec === 'number') metrics.avgTimeSec = p.avgTimeSec;
      if (typeof p.durationSec === 'number') metrics.durationSec = p.durationSec;
      return {
        timestamp: toIsoTimestamp(r.timestamp),
        // Semantic Summary Gate修正(Phase LEARNING-RECORD-DETAIL-PARITY-
        // SIMPLE-BATCH-1): 旧実装は`p.mode`の生値をそのままactivityへ渡して
        // いた。record-dashboard-ui.jsのACTIVITY_LABELSは全App共有のflatな
        // key空間のため、mode:'both'がjanken-appの'both'('どちらもまぜる')
        // と衝突し、一覧badge/Detail/CSVの「活動」列に誤ったlabelが実表示
        // されていた(実機で再現確認済み)。'read'/'set'は未定義のため
        // UNMAPPED_FALLBACK('その他の活動')となり、意味を伝えられていな
        // かった。App IDで一意な名前空間(`tokei-`prefix)を付与し、
        // ACTIVITY_LABELSへ対応entryを追加(既存key上書きなし、janken等の
        // 既存表示は無影響)。未知のmode文字列は従来どおり生値のまま渡し、
        // UNMAPPED_FALLBACKによる安全側表示を維持する。
        activity: (function () {
          var m = p.mode;
          if (typeof m === 'string' && m) {
            return (m === 'read' || m === 'set' || m === 'both') ? ('tokei-' + m) : m;
          }
          return (typeof p.difficulty === 'string') ? p.difficulty : 'unknown';
        })(),
        summary: summary,
        metrics: metrics,
        inputMethod: (typeof r.inputMethod === 'string') ? r.inputMethod : null,
        hasMedia: false
      };
    },
    // Level 2: Detail Parity(Phase LEARNING-RECORD-DETAIL-PARITY-SIMPLE-
    // BATCH-1)。total/correct/retried/avgTimeSec/durationSecは既に上記
    // metrics経由でCommonへ表示済みのため、ここではその経路でカバーされ
    // ない「むずかしさ」「もんだいのしゅるい」のみを追加する(重複行を
    // 増やさない、nazori-app等と同じ最小差分方針)。実体は
    // assets/js/tokei-record-detail.js(App-localの「きろく」表示と共有、
    // 重複実装禁止)。
    getDetails: function (e) {
      return (typeof donomanaTokeiRecordDetail !== 'undefined') ? donomanaTokeiRecordDetail.getDetailRows(e) : [];
    },
    // CSV Parity。App-localの「CSVでダウンロード」と同じ9列・同じrow
    // builderで生成する(実測byte-identical)。
    getCsvActions: function () {
      if (typeof donomanaTokeiRecordDetail === 'undefined') return [];
      var D = donomanaTokeiRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 とけいのきろくをCSVで保存',
          filenamePrefix: 'tokei-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    }
  });

  registerAdapter({
    appId: 'matching-app',
    appName: 'マッチング',
    category: '認知支援',
    storageKey: 'matching_log',
    structure: 'flat',
    privacyLevel: 'low', // たいせんモードはplayerCountのみ、氏名は設計上保存しない(確認済み)
    includeInDefaultTimeline: true,
    normalize: function (r) {
      var p = r.payload || {};
      var pairs = (typeof p.pairs === 'number') ? p.pairs : null;
      var moves = (typeof p.moves === 'number') ? p.moves : null;
      var summary;
      if (pairs !== null && moves !== null) {
        summary = pairs + 'ペアを' + moves + '手で完成';
      } else {
        summary = 'マッチングに取り組みました';
      }
      if (p.mode === 'match-vs' && typeof p.playerCount === 'number') {
        summary += '（' + p.playerCount + '人でたいせん）';
      }
      var metrics = {};
      if (pairs !== null) metrics.pairs = pairs;
      if (moves !== null) metrics.moves = moves;
      if (typeof p.durationSec === 'number') metrics.durationSec = p.durationSec;
      return {
        timestamp: toIsoTimestamp(r.timestamp),
        activity: (typeof p.mode === 'string') ? p.mode : 'unknown',
        summary: summary,
        metrics: metrics,
        inputMethod: (typeof r.inputMethod === 'string') ? r.inputMethod : null,
        hasMedia: false
      };
    },
    // 過程記録(Phase LEARNING-RECORD-PROCESS-PHASE-A): 実体はassets/js/matching-record-detail.js
    // (App-localの「きろく」と共有、文言の二重実装禁止)。カスタムセットのカード名・プレイヤー名は保存されない。
    getDetails: function (e) {
      return (typeof donomanaMatchingRecordDetail !== 'undefined') ? donomanaMatchingRecordDetail.getDetailRows(e) : [];
    },
    // CSV Parity。App-localの「CSVで書き出す」と同じ9列＋末尾に過程列(計10列)。
    getCsvActions: function () {
      if (typeof donomanaMatchingRecordDetail === 'undefined') return [];
      var D = donomanaMatchingRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 マッチングのきろくをCSVで保存',
          filenamePrefix: 'matching-app-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    }
  });

  registerAdapter({
    appId: 'shiritori2',
    appName: 'しりとりあそび',
    category: '学習アプリ',
    storageKey: 'shiritori2_log',
    structure: 'flat',
    privacyLevel: 'low',
    includeInDefaultTimeline: true,
    normalize: function (r) {
      var p = r.payload || {};
      var total = (typeof p.total === 'number') ? p.total : null;
      var correct = (typeof p.correct === 'number') ? p.correct : null;
      var summary = (total !== null && correct !== null) ? (total + '問中' + correct + '問正解') : 'しりとりあそびに取り組みました';
      if (typeof p.chainLength === 'number') summary += '。' + p.chainLength + '語つながりました';
      var metrics = {};
      if (total !== null) metrics.total = total;
      if (correct !== null) metrics.correct = correct;
      if (typeof p.score === 'number') metrics.score = p.score;
      if (typeof p.maxStreak === 'number') metrics.maxStreak = p.maxStreak;
      if (typeof p.chainLength === 'number') metrics.chainLength = p.chainLength;
      if (typeof p.durationSec === 'number') metrics.durationSec = p.durationSec;
      return {
        timestamp: toIsoTimestamp(r.timestamp),
        // Semantic Summary Gate修正(Phase LEARNING-RECORD-DETAIL-PARITY-
        // SIMPLE-BATCH-1): 旧実装は`typeof p.mode==='string'`を前提として
        // いたが、shiritori2.htmlの実際のpayload.modeは常にnumber
        // (もんすう設定値、shiritori2.html:1981実測)のため、この条件は
        // 常にfalseとなり、activityは常に'unknown'固定だった。
        // ACTIVITY_LABELS.unknown='活動'(汎用語)が表示され、実際に何問
        // モードで取り組んだかが一覧badge/Detail/CSVのどこにも一切
        // 反映されていなかった(実機で再現確認済み)。App IDで一意な名前
        // 空間(`shiritori2-Nmon`)を付与し、activityLabel()側に既存の
        // 'level-N'パターンと同型の正規表現fallbackを追加した(Nは任意の
        // 問題数に対応、10/20/30固定ではなく将来のUI変更にも耐える)。
        activity: (typeof p.mode === 'number' && isFinite(p.mode) && p.mode > 0) ? ('shiritori2-' + p.mode + 'mon') : ((typeof p.mode === 'string' && p.mode) ? p.mode : 'unknown'),
        summary: summary,
        metrics: metrics,
        inputMethod: (typeof r.inputMethod === 'string') ? r.inputMethod : null,
        hasMedia: false
      };
    },
    // Level 2: Detail Parity(Phase LEARNING-RECORD-DETAIL-PARITY-SIMPLE-
    // BATCH-1)。total/correct/score/maxStreak/chainLength/durationSecは
    // 既に上記metrics経由でCommonへ表示済みのため、ここではその経路で
    // カバーされない「もんすうモード」「けっか」のみを追加する(重複行を
    // 増やさない)。実体はassets/js/shiritori2-record-detail.js
    // (App-localの「きろく」表示と共有、重複実装禁止)。
    getDetails: function (e) {
      return (typeof donomanaShiritori2RecordDetail !== 'undefined') ? donomanaShiritori2RecordDetail.getDetailRows(e) : [];
    },
    // CSV Parity。App-localの「CSVでダウンロード」と同じ9列・同じrow
    // builderで生成する(実測byte-identical)。
    getCsvActions: function () {
      if (typeof donomanaShiritori2RecordDetail === 'undefined') return [];
      var D = donomanaShiritori2RecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 しりとりのきろくをCSVで保存',
          filenamePrefix: 'shiritori2-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    }
  });

  // ---- 独自entry shape 16本 ----

  registerAdapter({
    appId: 'directions-app',
    appName: 'ほうこうとばしょをまなぼう',
    category: '学習アプリ',
    storageKey: 'appLogs',
    structure: 'flat',
    privacyLevel: 'low',
    includeInDefaultTimeline: true,
    // 1entry = 1問(セッション単位ではない)。{ts, tsLocal, category, question,
    // userAnswer, correctAnswer, result, schemaVersion}
    normalize: function (e) {
      var isCorrect = e.result === 'correct';
      var summary = (typeof e.question === 'string' && e.question)
        ? ('「' + e.question + '」に' + (isCorrect ? '正解' : '不正解'))
        : (isCorrect ? '問題に正解しました' : '問題に不正解でした');
      return {
        timestamp: toIsoTimestamp(e.ts),
        activity: (typeof e.category === 'string') ? e.category : 'unknown',
        summary: summary,
        metrics: { correct: isCorrect },
        inputMethod: null,
        hasMedia: false
      };
    },
    // Level 2: Detail Parity(LEARNING-RECORD-DETAIL-PARITY-DIRECTIONS-1、
    // Cross-App Detail Contract §8.1)。実体はassets/js/directions-record-
    // detail.js(App-localの「学習ログ」テーブル・CSVと共有、重複実装禁止)。
    getDetails: function (e) {
      return (typeof donomanaDirectionsRecordDetail !== 'undefined') ? donomanaDirectionsRecordDetail.getDetailRows(e) : [];
    },
    // richVisualizationは実装しない(Audit全体Matrix、NOT APPLICABLE——
    // directions-appは画像・軌跡等の可視化データを一切保存しない)。
    //
    // CSV Parity。App-localの「CSVでダウンロード」(exportLogCSV、全期間)と
    // 同じ7列・同じrow builderで生成する。
    getCsvActions: function () {
      if (typeof donomanaDirectionsRecordDetail === 'undefined') return [];
      var D = donomanaDirectionsRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 学習ログをCSVで保存',
          filenamePrefix: 'directions-gakushu-log',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    }
  });

  // hiragana-learn / katakana-app / suji-manabou は同じ {time,type,data} 形式。
  function makeTraceQuizAdapter(appId, appName, storageKey, label, extra) {
    var adapter = {
      appId: appId,
      appName: appName,
      category: '学習アプリ',
      storageKey: storageKey,
      structure: 'flat',
      privacyLevel: 'low',
      includeInDefaultTimeline: true,
      normalize: function (e) {
        var type = e.type;
        var data = e.data || {};
        var summary, metrics = {}, hasMedia = false;
        if (type === 'trace') {
          var target = data.kana || data.num || '';
          summary = target ? ('「' + target + '」をなぞる練習をしました') : (label + 'のなぞり練習をしました');
          hasMedia = !!data.traceSample;
        } else if (type === 'quiz') {
          var isCorrect = data.correct === true;
          summary = data.kana ? ('「' + data.kana + '」の問題に' + (isCorrect ? '正解' : '不正解')) : ((isCorrect ? '問題に正解しました' : '問題に不正解でした'));
          metrics.correct = isCorrect;
        } else if (type === 'match') {
          summary = label + 'のマッチング練習をしました';
          if (typeof data.difficulty === 'string') summary += '（' + data.difficulty + '）';
        } else {
          summary = label + 'の学習に取り組みました';
        }
        return {
          timestamp: toIsoTimestamp(e.time),
          activity: (typeof type === 'string') ? type : 'unknown',
          summary: summary,
          metrics: metrics,
          inputMethod: null,
          hasMedia: hasMedia
        };
      }
    };
    // Phase LEARNING-RECORD-PROCESS-PHASE-A: 過程記録(getDetails/getCsvActions)を持つ教材だけが追加で渡す。
    // 未指定の教材は従来どおりで挙動は変わらない。
    if (extra) { Object.keys(extra).forEach(function (k) { adapter[k] = extra[k]; }); }
    return adapter;
  }
  // hiragana-learn / katakana-appはLevel 2 Detail + Level 3 Canvas Trace
  // Visualization(Phase LEARNING-RECORD-TRACE-VISUALIZATION-PARITY-
  // HIRAGANA-KATAKANA-1)実装のため、makeTraceQuizAdapter()の呼び出しから
  // 独立したregisterAdapter()へ切り出す(normalize()のロジックは無変更の
  // pure extraction)。suji-manabouはtraceSampleを保存しない
  // (NOT_APPLICABLE、Matrix既存判定どおり)ため、makeTraceQuizAdapter()の
  // 呼び出しのまま一切変更しない(スコープ外App、§5)。
  function makeKanaAdapter(appId, appName, storageKey, label) {
    return {
      appId: appId,
      appName: appName,
      category: '学習アプリ',
      storageKey: storageKey,
      structure: 'flat',
      // Phase LEARNING-RECORD-STORAGE-BACKUP-HARDENING-1: 既存CSV
      // (getCsvActions参照)はtraceSample(なぞった線のstroke座標)を含まない。
      // Full Backupはrecordをそのまま保持するためstroke pointsも失わない。
      supportsFullBackup: true,
      privacyLevel: 'low',
      includeInDefaultTimeline: true,
      normalize: function (e) {
        var type = e.type;
        var data = e.data || {};
        var summary, metrics = {};
        if (type === 'trace') {
          var target = data.kana || data.num || '';
          summary = target ? ('「' + target + '」をなぞる練習をしました') : (label + 'のなぞり練習をしました');
        } else if (type === 'quiz') {
          var isCorrect = data.correct === true;
          summary = data.kana ? ('「' + data.kana + '」の問題に' + (isCorrect ? '正解' : '不正解')) : ((isCorrect ? '問題に正解しました' : '問題に不正解でした'));
          metrics.correct = isCorrect;
        } else if (type === 'match') {
          summary = label + 'のマッチング練習をしました';
          if (typeof data.difficulty === 'string') summary += '（' + data.difficulty + '）';
        } else {
          summary = label + 'の学習に取り組みました';
        }
        // hasMedia修正(Phase LEARNING-RECORD-TRACE-VISUALIZATION-PARITY-
        // HIRAGANA-KATAKANA-1で発見): 旧実装は`!!data.traceSample`のみを見て
        // おり、壊れた/legacyなtraceSampleでもhasMedia:trueと誤判定していた
        // (nazori-appのhasMediaバグと同種)。donomanaKanaRecordDetail.
        // hasAnyValidTrace()は実在性+妥当性チェックを行う。
        var D = (typeof donomanaKanaRecordDetail !== 'undefined') ? donomanaKanaRecordDetail : null;
        return {
          timestamp: toIsoTimestamp(e.time),
          activity: (typeof type === 'string') ? type : 'unknown',
          summary: summary,
          metrics: metrics,
          inputMethod: null,
          hasMedia: !!(D && D.hasAnyValidTrace(e))
        };
      },
      // Level 2: Detail Parity。実体はassets/js/kana-record-detail.js
      // (App-localの「くわしいきろく」と共有、重複実装禁止)。
      getDetails: function (e) {
        return (typeof donomanaKanaRecordDetail !== 'undefined') ? donomanaKanaRecordDetail.getDetailRows(e) : [];
      },
      // Level 3: Rich Visualization Parity。hiragana-learn/katakana-appは
      // untimed handwriting stroke trace(0..1000正規化・24点/stroke)を保存
      // しており、さわってひろがるのtimed tap/swipe trace(record-trace-
      // renderer.js)とはschemaも意味も異なるため転用しない。専用の
      // assets/js/kana-record-trace-renderer.jsで描画する(Canvas Trace
      // Level 3 Reference候補)。お手本ガイド線はKanjiVG stroke path master
      // data + TracingEngine依存のためCommon側では描画しない(Root
      // Investigationで確認・報告済みの技術判断、保存済みstrokeの形状・
      // 本数・相対位置は保持される)。
      richVisualization: {
        supports: function (e) {
          return (typeof donomanaKanaRecordDetail !== 'undefined') && donomanaKanaRecordDetail.supportsRichVisualization(e);
        },
        render: function (target, e) {
          if (typeof donomanaKanaRecordTraceRenderer === 'undefined' || typeof donomanaKanaRecordDetail === 'undefined') return;
          if (!donomanaKanaRecordDetail.hasAnyValidTrace(e)) return;
          var sample = e.data.traceSample;
          var counts = donomanaKanaRecordTraceRenderer.describeCounts(sample);
          var canvas = document.createElement('canvas');
          canvas.width = 320;
          canvas.height = 320;
          canvas.style.width = '100%';
          canvas.style.height = 'auto';
          canvas.style.aspectRatio = '1';
          canvas.style.display = 'block';
          canvas.style.borderRadius = '12px';
          canvas.style.background = '#FAFAFA';
          canvas.setAttribute('role', 'img');
          canvas.setAttribute('aria-label', (e.data.kana ? '「' + e.data.kana + '」の' : '') + 'なぞった線。' + counts.strokeCount + '画分の記録');
          target.appendChild(canvas);
          donomanaKanaRecordTraceRenderer.render(canvas, sample, { strokeColor: appId === 'katakana-app' ? '#7b68d4' : '#4A6FA5' });

          var countText = document.createElement('p');
          countText.className = 'rich-viz-hint';
          countText.textContent = counts.strokeCount + '画のなぞり記録';
          target.appendChild(countText);
        }
      },
      // CSV Parity。App-localの「CSVでダウンロード」と同じ7列・同じrow
      // builderで生成する(実測byte-identical)。traceデータはCSVに含めない
      // (App-local既存CSVも含まない)。
      getCsvActions: function () {
        if (typeof donomanaKanaRecordDetail === 'undefined') return [];
        var D = donomanaKanaRecordDetail;
        return [
          {
            id: 'detail',
            label: '📄 ' + label + 'のきろくをCSVで保存',
            filenamePrefix: appId + '-gakushu-kiroku',
            buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
          }
        ];
      }
    };
  }
  registerAdapter(makeKanaAdapter('hiragana-learn', 'ひらがな まなぼう！', 'hiragana_log', 'ひらがな'));
  registerAdapter(makeKanaAdapter('katakana-app', 'カタカナ まなぼう！', 'katakana_log', 'カタカナ'));
  // 過程記録(Phase LEARNING-RECORD-PROCESS-PHASE-A): 実体はassets/js/suji-record-detail.js
  // (App-localの「きろく」と共有、文言の二重実装禁止)。traceSample/richVisualizationは無し(従来どおり)。
  registerAdapter(makeTraceQuizAdapter('suji-manabou', 'すうじ まなぼう！', 'suji_log', 'すうじ', {
    getDetails: function (e) {
      return (typeof donomanaSujiRecordDetail !== 'undefined') ? donomanaSujiRecordDetail.getDetailRows(e) : [];
    },
    getCsvActions: function () {
      if (typeof donomanaSujiRecordDetail === 'undefined') return [];
      var D = donomanaSujiRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 すうじのきろくをCSVで保存',
          filenamePrefix: 'suji-manabou-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    }
  }));

  registerAdapter({
    appId: 'mitsukete-touch-app',
    appName: 'どこかな？みーつけた！',
    category: '認知支援',
    storageKey: 'mitsukete_touch_log',
    structure: 'flat',
    privacyLevel: 'low',
    includeInDefaultTimeline: true,
    // 過程記録(Phase LEARNING-RECORD-PROCESS-PHASE-B): 実体はassets/js/mitsukete-record-detail.js
    // (App-localの「きろく」と共有)。記録は1回の選択=1件なので、試行への束ねには同じ教材の
    // 全記録が要る(detailsNeedAllRecords: getRecordDetailsが第2引数に渡す)。
    detailsNeedAllRecords: true,
    getDetails: function (e, allRecords) {
      return (typeof donomanaMitsuketeRecordDetail !== 'undefined') ? donomanaMitsuketeRecordDetail.getProcessRows(e, allRecords) : [];
    },
    getCsvActions: function () {
      if (typeof donomanaMitsuketeRecordDetail === 'undefined') return [];
      var D = donomanaMitsuketeRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 みーつけたのきろくをCSVで保存',
          filenamePrefix: 'mitsukete-touch-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    },
    // {time, level, selectedPosition, itemRole('target'|'other'), inputMethod,
    //  responseTime, dwellDuration, ...}
    normalize: function (e) {
      var summary = (e.itemRole === 'target') ? 'めあての場所をみつけました' : 'べつの場所をタッチしました';
      var metrics = {};
      if (typeof e.responseTime === 'number') metrics.responseTime = e.responseTime;
      if (typeof e.dwellDuration === 'number') metrics.dwellDuration = e.dwellDuration;
      return {
        timestamp: toIsoTimestamp(e.time),
        activity: (typeof e.level !== 'undefined') ? ('level-' + e.level) : 'unknown',
        summary: summary,
        metrics: metrics,
        inputMethod: (typeof e.inputMethod === 'string') ? e.inputMethod : null,
        hasMedia: false
      };
    }
  });

  registerAdapter({
    appId: 'junban-miyou-app',
    appName: 'じゅんばんにみよう',
    category: '認知支援',
    storageKey: 'junban_miyou_log',
    structure: 'flat',
    privacyLevel: 'low',
    includeInDefaultTimeline: true,
    // 過程記録(Phase LEARNING-RECORD-PROCESS-PHASE-D): 実体はassets/js/junban-record-detail.js(App-localの「きろく」と共有)。記録は1ステップ=1件なので、活動への束ねには同じ教材の全記録が要る。
    detailsNeedAllRecords: true,
    getDetails: function (e, allRecords) {
      return (typeof donomanaJunbanRecordDetail !== 'undefined') ? donomanaJunbanRecordDetail.getProcessRows(e, allRecords) : [];
    },
    getCsvActions: function () {
      if (typeof donomanaJunbanRecordDetail === 'undefined') return [];
      var D = donomanaJunbanRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 じゅんばんにみようのきろくをCSVで保存',
          filenamePrefix: 'junban-miyou-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    },
    // {time, level, passenger, sequenceIndex, sequenceLength, inputMethod,
    //  responseTime, dwellDuration, trialIndex}
    normalize: function (e) {
      var summary = (typeof e.sequenceIndex === 'number' && typeof e.sequenceLength === 'number')
        ? ('じゅんばんの活動に取り組みました（' + e.sequenceIndex + '/' + e.sequenceLength + '）')
        : 'じゅんばんの活動に取り組みました';
      var metrics = {};
      if (typeof e.sequenceIndex === 'number') metrics.sequenceIndex = e.sequenceIndex;
      if (typeof e.sequenceLength === 'number') metrics.sequenceLength = e.sequenceLength;
      if (typeof e.responseTime === 'number') metrics.responseTime = e.responseTime;
      if (typeof e.dwellDuration === 'number') metrics.dwellDuration = e.dwellDuration;
      return {
        timestamp: toIsoTimestamp(e.time),
        activity: (typeof e.level !== 'undefined') ? ('level-' + e.level) : 'unknown',
        summary: summary,
        metrics: metrics,
        inputMethod: (typeof e.inputMethod === 'string') ? e.inputMethod : null,
        hasMedia: false
      };
    }
  });

  registerAdapter({
    appId: 'kurabeyou-app',
    appName: 'おおきい？ちいさい？くらべよう',
    category: '学習アプリ',
    storageKey: 'kurabeyou_log',
    structure: 'flat',
    privacyLevel: 'low', // 「間違えた内容」は固定問題文由来、自由入力なし
    includeInDefaultTimeline: true,
    // level 2/3/4で持つfieldが異なる(shape詳細はT8-B2で精緻化候補)。
    // {time, concept, level, correct?, mistakes?, mistakeSelections?,
    //  mistakeDetails?, responseTimeMs?, inputMethod?}
    normalize: function (e) {
      var parts = [];
      if (typeof e.correct === 'boolean') parts.push(e.correct ? '正解' : '不正解');
      if (e.level === 4 && typeof e.mistakes === 'number' && e.mistakes > 0) parts.push(e.mistakes + '回まちがえました');
      var summary = parts.length ? parts.join('。') : '「くらべよう」に取り組みました';
      var metrics = {};
      if (typeof e.mistakes === 'number') metrics.mistakes = e.mistakes;
      if (typeof e.correct === 'boolean') metrics.correct = e.correct;
      if (typeof e.responseTimeMs === 'number') metrics.responseTimeMs = e.responseTimeMs;
      var im = (typeof e.inputMethod === 'string' && e.inputMethod) ? e.inputMethod : null;
      return {
        timestamp: toIsoTimestamp(e.time),
        activity: (typeof e.concept === 'string') ? e.concept : 'unknown',
        summary: summary,
        metrics: metrics,
        inputMethod: im,
        hasMedia: false
      };
    },
    // Level 2: Detail Parity(LEARNING-RECORD-DETAIL-PARITY-KURABEYOU-KATACHI-1、
    // Cross-App Detail Contract §8.1)。実体はassets/js/kurabeyou-record-detail.js
    // (App-localの「きろく」詳細展開・CSVと共有、重複実装禁止)。
    getDetails: function (e) {
      return (typeof donomanaKurabeyouRecordDetail !== 'undefined') ? donomanaKurabeyouRecordDetail.getDetailRows(e) : [];
    },
    // richVisualizationは実装しない(Matrix、NOT APPLICABLE——kurabeyou-appは
    // 画像・軌跡等の可視化データを一切保存しない)。
    getCsvActions: function () {
      if (typeof donomanaKurabeyouRecordDetail === 'undefined') return [];
      var D = donomanaKurabeyouRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 きろくをCSVで保存',
          filenamePrefix: 'kurabeyou-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    }
  });

  registerAdapter({
    appId: 'katachi-awase-app',
    appName: 'かたちをあわせよう',
    category: '学習アプリ',
    storageKey: 'katachi_log',
    structure: 'flat',
    privacyLevel: 'low', // パズル名は固定カタログ(20種)由来、自由入力ではない
    includeInDefaultTimeline: true,
    // concept==='puzzle': {time, concept, level, correct, patternName/patternId, durationMs}
    // それ以外(shape系): {time, concept, level, correct, mistakes, inputMethod('unknown'あり)}
    normalize: function (e) {
      var concept = e.concept || 'shape';
      if (concept === 'puzzle') {
        var name = e.patternName || e.patternId || '';
        var summary = name
          ? ('「' + name + '」のパズルを' + (e.correct ? '完成しました' : '試みました'))
          : (e.correct ? 'パズルを完成しました' : 'パズルに取り組みました');
        var metrics = {};
        if (typeof e.durationMs === 'number') metrics.durationSec = Math.round(e.durationMs / 1000);
        return {
          timestamp: toIsoTimestamp(e.time),
          activity: 'puzzle',
          summary: summary,
          metrics: metrics,
          inputMethod: null,
          hasMedia: false
        };
      }
      var parts = [];
      if (typeof e.correct === 'boolean') parts.push(e.correct ? '正解' : '不正解');
      if (typeof e.mistakes === 'number' && e.mistakes > 0) parts.push(e.mistakes + '回まちがえました');
      var summary2 = parts.length ? parts.join('。') : 'かたちあわせに取り組みました';
      var metrics2 = {};
      if (typeof e.mistakes === 'number') metrics2.mistakes = e.mistakes;
      if (typeof e.correct === 'boolean') metrics2.correct = e.correct;
      // このappはinputMethod不明時に文字列'unknown'を使う独自慣習があるため、
      // 実値(touch/gaze/switch等)のみ採用しnullへ正規化する(推測禁止、§18)。
      var im = (typeof e.inputMethod === 'string' && e.inputMethod && e.inputMethod !== 'unknown') ? e.inputMethod : null;
      return {
        timestamp: toIsoTimestamp(e.time),
        activity: concept,
        summary: summary2,
        metrics: metrics2,
        inputMethod: im,
        hasMedia: false
      };
    },
    // Level 2: Detail Parity(LEARNING-RECORD-DETAIL-PARITY-KURABEYOU-KATACHI-1、
    // Cross-App Detail Contract §8.1)。実体はassets/js/katachi-awase-record-
    // detail.js(App-localの「きろく」詳細展開・CSVと共有、重複実装禁止)。
    getDetails: function (e) {
      return (typeof donomanaKatachiAwaseRecordDetail !== 'undefined') ? donomanaKatachiAwaseRecordDetail.getDetailRows(e) : [];
    },
    // richVisualizationは実装しない(Matrix、NOT APPLICABLE——katachi-awase-app
    // は画像・軌跡等の可視化データを一切保存しない)。
    getCsvActions: function () {
      if (typeof donomanaKatachiAwaseRecordDetail === 'undefined') return [];
      var D = donomanaKatachiAwaseRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 きろくをCSVで保存',
          filenamePrefix: 'katachi-awase-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    }
  });

  registerAdapter({
    appId: 'dotchiga-ii-app',
    appName: 'どっちがいい？',
    category: '認知支援',
    storageKey: 'dotchiga_ii_log',
    structure: 'flat',
    privacyLevel: 'low',
    includeInDefaultTimeline: true,
    // 過程記録(Phase LEARNING-RECORD-PROCESS-PHASE-D): 実体はassets/js/dotchiga-ii-record-detail.js(教材内「きろく」と共有)。自由入力(カスタム)のラベルは過程行・CSVに出さない。
    detailsNeedAllRecords: true,
    getDetails: function (e, allRecords) {
      return (typeof donomanaDotchigaRecordDetail !== 'undefined') ? donomanaDotchigaRecordDetail.getProcessRows(e, allRecords) : [];
    },
    getCsvActions: function () {
      if (typeof donomanaDotchigaRecordDetail === 'undefined') return [];
      var D = donomanaDotchigaRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 どっちがいい？のきろくをCSVで保存',
          filenamePrefix: 'dotchiga-ii-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    },
    // {date, time, activity, category, pair, selectedChoice, selectedLabel,
    //  inputMethod, trialIndex, trialTotal, dwellDuration}
    normalize: function (e) {
      // 自由入力(カスタム選択肢のラベル)は要約に出さない。固定の許可リストは assets/js/dotchiga-ii-record-detail.js の1か所で持つ。
      var summary = (typeof donomanaDotchigaRecordDetail !== 'undefined' && donomanaDotchigaRecordDetail.choiceSummary)
        ? donomanaDotchigaRecordDetail.choiceSummary(e)
        : '「どっちがいい？」に取り組みました';
      var metrics = {};
      if (typeof e.trialIndex === 'number') metrics.trialIndex = e.trialIndex;
      if (typeof e.trialTotal === 'number') metrics.trialTotal = e.trialTotal;
      if (typeof e.dwellDuration === 'number') metrics.dwellDuration = e.dwellDuration;
      return {
        timestamp: toIsoTimestamp(e.time),
        activity: (typeof e.activity === 'string' && e.activity) ? e.activity : ((typeof e.category === 'string') ? e.category : 'unknown'),
        summary: summary,
        metrics: metrics,
        inputMethod: (typeof e.inputMethod === 'string') ? e.inputMethod : null,
        hasMedia: false
      };
    }
  });

  registerAdapter({
    appId: 'miru-hirogaru-app',
    appName: 'みるとひろがる',
    category: '認知支援',
    storageKey: 'miru_hirogaru_log',
    structure: 'flat',
    privacyLevel: 'low', // targetはapp-authoredの固定semantic label(実装コメントで確認済み)
    includeInDefaultTimeline: true,
    // 過程記録(Phase LEARNING-RECORD-PROCESS-PHASE-D): 実体はassets/js/miru-hirogaru-record-detail.js(App-localの「きろく」と共有)。
    detailsNeedAllRecords: true,
    getDetails: function (e, allRecords) {
      return (typeof donomanaMiruHirogaruRecordDetail !== 'undefined') ? donomanaMiruHirogaruRecordDetail.getProcessRows(e, allRecords) : [];
    },
    getCsvActions: function () {
      if (typeof donomanaMiruHirogaruRecordDetail === 'undefined') return [];
      var D = donomanaMiruHirogaruRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 みるとひろがるのきろくをCSVで保存',
          filenamePrefix: 'miru-hirogaru-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    },
    // {time, level, target, inputMethod, responseTime, dwellDuration, activationCount}
    normalize: function (e) {
      var summary = (typeof e.target === 'string' && e.target) ? ('「' + e.target + '」に取り組みました') : 'あそびに取り組みました';
      var metrics = {};
      if (typeof e.responseTime === 'number') metrics.responseTime = e.responseTime;
      if (typeof e.dwellDuration === 'number') metrics.dwellDuration = e.dwellDuration;
      if (typeof e.activationCount === 'number') metrics.activationCount = e.activationCount;
      return {
        timestamp: toIsoTimestamp(e.time),
        activity: (typeof e.level !== 'undefined') ? ('level-' + e.level) : 'unknown',
        summary: summary,
        metrics: metrics,
        inputMethod: (typeof e.inputMethod === 'string') ? e.inputMethod : null,
        hasMedia: false
      };
    }
  });

  registerAdapter({
    appId: 'okane-app',
    appName: 'おかねのおべんきょう',
    category: '学習アプリ',
    storageKey: 'okane_activity_log',
    structure: 'flat',
    privacyLevel: 'low',
    includeInDefaultTimeline: true,
    // {ts(ISO), type('match'|'shop'|'mondai'|'mistake'), detail(既にアプリ側が
    //  生成した教師向け自然文), schemaVersion}。okane_records(非Foundation集計)
    //  は対象外。
    normalize: function (e) {
      var summary = (typeof e.detail === 'string' && e.detail) ? e.detail : 'おかねの活動に取り組みました';
      return {
        timestamp: toIsoTimestamp(e.ts),
        activity: (typeof e.type === 'string') ? e.type : 'unknown',
        summary: summary,
        metrics: {},
        inputMethod: null,
        hasMedia: false
      };
    },
    // Level 2: 旧記録(文章 detail のみ)は、detail文字列から推測・逆算しない(§5.4 No Invented
    // Semantics)ため空配列。Phase E 以降の新しい記録だけ、構造化項目 entry.data から問題ごとの
    // 過程の行を返す。実体は assets/js/okane-record-detail.js。
    getDetails: function (e) {
      return (typeof donomanaOkaneRecordDetail !== 'undefined') ? donomanaOkaneRecordDetail.getDetailRows(e) : [];
    },
    // CSV Parity。App-localの「かつどうログ」exportと同じ4列・同じrow
    // builderで生成する(実測byte-identical)。「# サマリー」sectionは
    // 非Foundation storageのため対象外(既存コメントと同じ判断)。
    getCsvActions: function () {
      if (typeof donomanaOkaneRecordDetail === 'undefined') return [];
      var D = donomanaOkaneRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 おかねのきろくをCSVで保存',
          filenamePrefix: 'okane-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    }
  });

  // SST_ACT_NAME: CSV「教材」列・summary補完用の教材名のみの複製
  // (SST-COMMON-RECORD-DETAIL-INTEGRATION-1)。sst-app.html自身のACT_LABEL
  // (アイコン付き)とは独立に、Common側はnameのみを持つ(Contract §9 Shared
  // Formatter方針、各fileが自分の分を持つ既存慣習)。
  var SST_ACT_LABEL = {
    rp: { name: 'ロールプレイ' }, wq: { name: 'ことばクイズ' }, story: { name: 'ソーシャルストーリー' },
    branch: { name: '分岐ストーリー' }, diary: { name: 'きもち日記' }, quiz: { name: 'SSTクイズ' },
    thermo: { name: 'きもち温度計' }, breath: { name: 'きもちを落ち着ける' }, photo: { name: '写真SST' },
    emotion: { name: 'きもちカード' }, phrase: { name: 'フレーズ集' }
  };

  registerAdapter({
    appId: 'sst-app',
    appName: 'SST ソーシャルスキルトレーニング',
    category: '自立活動',
    storageKey: 'sst_activity_log_v1', // sst_diary_entries_v1は絶対に参照しない(§22)
    structure: 'flat',
    privacyLevel: 'low',
    includeInDefaultTimeline: true,
    // {ts(epoch ms), type, lv, result, schemaVersion, detail?}。detailは
    // 8種類のdetail.typeを持つ任意field(SST-COMMON-RECORD-DETAIL-
    // PARITY-AUDIT-1で実測確認済み)。resultの内容種別が未確認のため、
    // 既定summaryには含めない(user-entered strings safe、§16/§43)。
    normalize: function (e) {
      var summary = 'SSTの活動に取り組みました';
      if (typeof e.type === 'string' && e.type) summary += '（' + e.type + '）';
      var metrics = {};
      if (typeof e.lv === 'number') metrics.level = e.lv;
      return {
        timestamp: toIsoTimestamp(e.ts),
        activity: (typeof e.type === 'string') ? e.type : 'unknown',
        summary: summary,
        metrics: metrics,
        inputMethod: null,
        hasMedia: false
      };
    },
    // Level 2: Detail Parity(SST-COMMON-RECORD-DETAIL-INTEGRATION-1、
    // Cross-App Detail Contract §8.1)。実体はassets/js/sst-record-detail.js
    // (App-localの「くわしいきろく」と共有、重複実装禁止)。
    getDetails: function (e) {
      return (typeof donomanaSstRecordDetail !== 'undefined') ? donomanaSstRecordDetail.getDetailRows(e) : [];
    },
    // richVisualizationは実装しない(Audit §15、NOT APPLICABLE——SSTは画像・
    // 軌跡等の可視化データを一切保存しない)。
    //
    // CSV Parity(Audit §12/§31-35)。App-localの「今週のきろくをCSVで書き出す」
    // (週スコープ)と同じ8列・同じrow builderで、Common側は全期間(storage
    // retentionの範囲内)を対象にする(Sawatteと同じscopeの非対称性、
    // Audit §7と同型の理由——Foundation recordへのより忠実なアクセス)。
    getCsvActions: function () {
      if (typeof donomanaSstRecordDetail === 'undefined') return [];
      var D = donomanaSstRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 くわしいきろくをCSVで保存',
          filenamePrefix: 'sst-kiroku-kuwashii',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords, SST_ACT_LABEL); },
          disabled: function (rawRecords) {
            return !(rawRecords || []).some(function (r) { return D.isValidDetail(r && r.detail); });
          }
        }
      ];
    }
  });

  registerAdapter({
    appId: 'mogura-tataki',
    appName: 'もぐらたたき',
    category: '自立活動',
    storageKey: 'mogura_v3',
    structure: 'flat',
    privacyLevel: 'low',
    includeInDefaultTimeline: true,
    // 過程記録(Phase LEARNING-RECORD-PROCESS-PHASE-D): 実体はassets/js/mogura-tataki-record-detail.js(教材内「きろく」と共有)。ev(1回ごとの結果の順序)の言葉。
    getDetails: function (e) {
      return (typeof donomanaMoguraRecordDetail !== 'undefined') ? donomanaMoguraRecordDetail.getProcessRows(e) : [];
    },
    getCsvActions: function () {
      if (typeof donomanaMoguraRecordDetail === 'undefined') return [];
      var D = donomanaMoguraRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 もぐらたたきのきろくをCSVで保存',
          filenamePrefix: 'mogura-tataki-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    },
    // {date(ja-JPロケール文字列), score, hits, misses, rate, combo, diff, mode, ...}
    normalize: function (e) {
      var summary;
      if (typeof e.score === 'number') {
        summary = 'スコア' + e.score + '点';
        if (typeof e.rate === 'number') summary += '（正解率' + e.rate + '%）';
      } else {
        summary = 'もぐらたたきに取り組みました';
      }
      var metrics = {};
      if (typeof e.score === 'number') metrics.score = e.score;
      if (typeof e.hits === 'number') metrics.hits = e.hits;
      if (typeof e.misses === 'number') metrics.misses = e.misses;
      if (typeof e.rate === 'number') metrics.rate = e.rate;
      return {
        timestamp: toIsoTimestamp(e.date),
        activity: (typeof e.mode === 'string') ? e.mode : ((typeof e.diff === 'string') ? e.diff : 'unknown'),
        summary: summary,
        metrics: metrics,
        inputMethod: null,
        hasMedia: false
      };
    }
  });

  registerAdapter({
    appId: 'nazori-app',
    appName: 'なぞり書き練習ツール',
    category: '学習アプリ',
    storageKey: 'nazori_records',
    structure: 'flat',
    // Phase LEARNING-RECORD-STORAGE-BACKUP-HARDENING-1: CSVは画像を含まない
    // (getCsvActions参照)。PNG画像がrecord中で最もサイズが大きく失われやすい
    // dataのため、Full Backup対象の第一優先(監査 §2)。
    supportsFullBackup: true,
    // charInput(→allChars)は「自由入力・名前/漢字OK」と実装コメントで明記されて
    // いるため、既定summaryには練習文字そのものを含めない(§16/§43)。
    privacyLevel: 'medium',
    includeInDefaultTimeline: true,
    // legacy shape: {id, timestamp(ISO), allChars, mode, sessionDone,
    //  sessionTotal, durationMin, isComplete, image(canvas dataURL|null),
    //  charImages([{char,image}]|undefined)}
    normalize: function (e) {
      var summary;
      if (typeof e.sessionDone === 'number' && typeof e.sessionTotal === 'number') {
        summary = 'なぞり書きに取り組みました（' + e.sessionDone + '/' + e.sessionTotal + '文字）';
      } else {
        summary = 'なぞり書きに取り組みました';
      }
      var metrics = {};
      if (typeof e.sessionDone === 'number') metrics.sessionDone = e.sessionDone;
      if (typeof e.sessionTotal === 'number') metrics.sessionTotal = e.sessionTotal;
      if (typeof e.durationMin === 'number') metrics.durationMin = e.durationMin;
      // hasMedia修正(Phase LEARNING-RECORD-TRACE-VISUALIZATION-PARITY-
      // NAZORI-1で発見): 旧実装は`!!e.image`のみを見ており、'single'モードの
      // セッション完了entry(画像はcharImages[]のみに入り、トップレベル
      // `image`を持たない)を常にhasMedia:falseと誤判定していた。
      // donomanaNazoriRecordDetail.hasAnyValidImage()は両shapeを検証込みで
      // 判定する(SawatteのD.isValidTrace()と同型の「実在性+妥当性」チェック)。
      var D = (typeof donomanaNazoriRecordDetail !== 'undefined') ? donomanaNazoriRecordDetail : null;
      return {
        timestamp: toIsoTimestamp(e.timestamp),
        activity: (typeof e.mode === 'string' && e.mode) ? e.mode : 'trace',
        summary: summary,
        metrics: metrics,
        inputMethod: null,
        hasMedia: !!(D && D.hasAnyValidImage(e))
      };
    },
    // Level 2: Detail Parity。'mode'/'sessionDone'/'sessionTotal'/
    // 'durationMin'は既にactivity/metrics経由でCommon Detailへ表示済みのため
    // (record-dashboard-ui.jsのACTIVITY_LABELS/METRIC_LABELS)、ここでは
    // 既存経路でカバーされない「画像記録の有無・枚数」のみを追加する
    // (Matrix Gap定義の最小差分方針、重複行を増やさない)。
    getDetails: function (e) {
      return (typeof donomanaNazoriRecordDetail !== 'undefined') ? donomanaNazoriRecordDetail.getDetailRows(e) : [];
    },
    // Level 3: Rich Visualization Parity。nazori-appはraster image(PNG
    // dataURL)保存のみで、座標/軌跡データを持たない。したがってSawatteの
    // record-trace-renderer.js(座標→canvas描画)は転用せず、保存済み画像を
    // そのまま<img>表示する「Raster Image Reference」実装とする(Sawatte=
    // Interactive Trace Referenceとは別系統、将来のhiragana/katakana
    // Polyline Canvas Referenceとも別系統——3系統は意図的に統合しない)。
    richVisualization: {
      supports: function (e) {
        return (typeof donomanaNazoriRecordDetail !== 'undefined') && donomanaNazoriRecordDetail.supportsRichVisualization(e);
      },
      render: function (target, e) {
        if (typeof donomanaNazoriRecordDetail === 'undefined') return;
        donomanaNazoriRecordDetail.renderRichVisualization(target, e);
      }
    },
    // CSV Parity。App-localの「CSVでダウンロード」(exportRecordsBtn)と同じ
    // 7列・同じrow builderで生成する。画像データはCSVに含めない(App-local
    // 既存CSVも画像を含まない——画像の閲覧はRich Visualization actionの
    // 責務として分離済み)。
    getCsvActions: function () {
      if (typeof donomanaNazoriRecordDetail === 'undefined') return [];
      var D = donomanaNazoriRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 なぞり書き記録をCSVで保存',
          filenamePrefix: 'nazori-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    }
  });

  registerAdapter({
    appId: 'bosai-app',
    appName: 'ぼうさいたんけんたい',
    category: '学習アプリ',
    storageKey: 'bosai_log',
    structure: 'flat',
    // nameは児童名の専用自由入力フィールドで毎レコードに保存される(T8-A時点の
    // Medium判定から、専用フィールドである実態を踏まえてhighへ確定、§13/Final Report)。
    privacyLevel: 'high',
    includeInDefaultTimeline: true,
    // 過程記録(Phase LEARNING-RECORD-PROCESS-PHASE-B): 実体はassets/js/bosai-record-detail.js
    // (App-localの「くわしく」と共有)。モジュールは log だけを読み、name(自由入力)は読まない。
    // 共通CSVは名前の自由入力を含めない既存方針を保つため、getCsvActionsは追加しない。
    getDetails: function (e) {
      return (typeof donomanaBosaiRecordDetail !== 'undefined') ? donomanaBosaiRecordDetail.getDetailRows(e) : [];
    },
    // {id, kind('taiken'|'quiz'), name, simType, correct, total, score,
    //  dateStr, timestamp(ISO), log:[...]}。nameは既定summaryに含めない。
    normalize: function (e) {
      var summary;
      if (e.kind === 'quiz' && typeof e.correct === 'number' && typeof e.total === 'number') {
        summary = 'ぼうさいクイズに取り組みました（' + e.correct + '/' + e.total + '問正解）';
      } else if (e.kind === 'taiken') {
        summary = 'ぼうさい体験活動に取り組みました';
      } else {
        summary = 'ぼうさいたんけんたいの活動に取り組みました';
      }
      var metrics = {};
      if (typeof e.correct === 'number') metrics.correct = e.correct;
      if (typeof e.total === 'number') metrics.total = e.total;
      if (typeof e.score === 'number') metrics.score = e.score;
      return {
        // dateStrは表示用の整形済み文字列で解析が不安定なため、ISOのtimestamp
        // fieldを優先する。
        timestamp: toIsoTimestamp(e.timestamp) || toIsoTimestamp(e.dateStr),
        activity: (typeof e.kind === 'string') ? e.kind : 'unknown',
        summary: summary,
        metrics: metrics,
        inputMethod: null,
        hasMedia: false
      };
    }
  });

  // SAWATTE-HIROGARU-COMMON-RECORD-DETAIL-INTEGRATION-1(Cross-App Detail
  // Contract Reference Implementation): さわってひろがるは
  // donomanaRecordCreate()の正規Core Schema({timestamp, appId, activity,
  // inputMethod, schemaVersion, payload})をそのまま使う唯一のadapter
  // (finalizeSession()実コード確認済み。他20 adapterは歴史的経緯で ts/type
  // 等の短縮key形式を個別に読む、§35既存コメント参照)。normalize()はこの
  // 正規shapeに沿ってe.timestamp/e.payloadを直接読む。
  //
  // getDetails/richVisualization/getCsvActionsはCross-App Detail Contract
  // §8.1で確定したAdapter拡張(既存normalize()は無変更、任意fieldとして追加)。
  // ラベル変換・CSV行生成の実体はassets/js/sawatte-hirogaru-record-detail.js
  // (App-localと共有、重複実装禁止・Contract §9/§34)、trace検証・canvas
  // 描画の実体はassets/js/record-trace-renderer.js(同じくApp-localと共有、
  // Contract §10)。このFoundation moduleは元々DOM操作を持たない設計
  // (ファイル冒頭コメント)だが、richVisualization.renderのみ、Contract §8.1
  // で確定した「App-local Viewerと共有するDOM描画関数」という例外的責務を
  // 持つ(Common Detail側のUI骨格はlearning-records.html側が組み立て、この
  // 関数はその中の1要素としてcanvasを追加するだけに留める)。
  registerAdapter({
    appId: 'sawatte-hirogaru-app',
    appName: 'さわってひろがる',
    category: '認知支援',
    storageKey: 'sawatte_hirogaru_log',
    structure: 'flat',
    // Phase LEARNING-RECORD-STORAGE-BACKUP-HARDENING-1: 既存の軌跡CSV
    // (getCsvActions参照)はtap/swipeの全座標点を含むほぼ完全な情報だが、
    // trimmed/pointLimit/traceSchemaVersionの3 fieldはCSV化されず失われる
    // (監査 §14)。Full Backupはrecordをそのまま保持するためこれらも失わない。
    supportsFullBackup: true,
    privacyLevel: 'low',
    includeInDefaultTimeline: true,
    normalize: function (e) {
      var payload = (e && e.payload && typeof e.payload === 'object') ? e.payload : {};
      var D = (typeof donomanaSawatteHirogaruRecordDetail !== 'undefined') ? donomanaSawatteHirogaruRecordDetail : null;
      return {
        timestamp: toIsoTimestamp(e && e.timestamp),
        activity: (typeof payload.mode === 'string' && payload.mode) ? payload.mode : 'unknown',
        summary: D ? D.summaryText(payload) : 'さわってひろがるに取り組みました',
        metrics: {},
        inputMethod: null,
        hasMedia: !!(D && D.isValidTrace(payload.trace))
      };
    },
    // Level 2: Detail Parity(Cross-App Detail Contract §19の必須field)。
    getDetails: function (e) {
      var payload = (e && e.payload && typeof e.payload === 'object') ? e.payload : {};
      if (typeof donomanaSawatteHirogaruRecordDetail === 'undefined') return [];
      // 過程記録(Phase LEARNING-RECORD-PROCESS-PHASE-D): 既存の行の後ろに「そうさの ながれ」を足す(座標は言葉にしない)。
      var rows = donomanaSawatteHirogaruRecordDetail.getDetailRows(payload);
      return rows.concat(donomanaSawatteHirogaruRecordDetail.getProcessRows(e));
    },
    // Level 3: Rich Visualization Parity(Contract §5/§10/§20-30)。
    richVisualization: {
      supports: function (e) {
        var payload = (e && e.payload && typeof e.payload === 'object') ? e.payload : {};
        return (typeof donomanaSawatteHirogaruRecordDetail !== 'undefined') && donomanaSawatteHirogaruRecordDetail.isValidTrace(payload.trace);
      },
      // target: 呼び出し側(learning-records.html)が用意したcontainer要素。
      // canvasを1つ追加し、App-localと同じdonomanaRecordTraceRenderer.render()
      // で描画する(Contract §10: 別描画ロジックを作らない)。凡例・カウント
      // text・trimmed注記はtext fallbackとして必ず併設する(Contract §12/§29、
      // canvas-only表示の禁止)。
      render: function (target, e) {
        if (!target || typeof document === 'undefined') return;
        var payload = (e && e.payload && typeof e.payload === 'object') ? e.payload : {};
        var trace = payload.trace;
        var D = donomanaSawatteHirogaruRecordDetail;
        var R = donomanaRecordTraceRenderer;
        if (!R || !R.isValidTrace(trace)) return;
        var counts = R.describeCounts(trace);

        var canvas = document.createElement('canvas');
        canvas.style.width = '100%';
        canvas.style.height = '220px';
        canvas.style.display = 'block';
        canvas.style.borderRadius = '12px';
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', '操作の軌跡。タップ' + counts.tapCount + '回、スワイプ' + counts.swipeCount + '回の位置を示す図');
        target.appendChild(canvas);

        // rich-viz-hint: Common Detail側(learning-records.html)で定義するCSS
        // class名。App-localの`.hint`クラスとは独立(このrender()自体はまだ
        // App-local Trace Viewerからは呼ばれていない。App-local側は既存の
        // 静的markup(#traceViewerCounts等)を使い続ける、§26 Safety rule)。
        var legend = document.createElement('p');
        legend.className = 'rich-viz-hint';
        legend.textContent = '● タップ　― スワイプ';
        target.appendChild(legend);

        var countsText = document.createElement('p');
        countsText.className = 'rich-viz-hint';
        countsText.textContent = 'タップ ' + counts.tapCount + '回／スワイプ ' + counts.swipeCount + '回／操作 ' + (payload.totalInteractions || 0) + '回／活動時間 ' + (D ? D.formatDuration(payload.durationMs || 0) : '');
        target.appendChild(countsText);

        if (counts.trimmed) {
          var trimmedNote = document.createElement('p');
          trimmedNote.className = 'rich-viz-hint';
          trimmedNote.textContent = '操作が多かったため、軌跡は一部を間引いて表示しています。';
          target.appendChild(trimmedNote);
        }

        // canvas.clientWidth/Heightが確定するのはlayout後のため、App-local
        // Trace Viewerと同じくrequestAnimationFrameで描画を1フレーム遅らせる。
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(function () { R.render(canvas, trace); });
        } else {
          R.render(canvas, trace);
        }
      }
    },
    // CSV Parity(Contract §11/§31-35)。Common Detailから、App-localの
    // 「📄 きろくをCSVで保存」「🖊 軌跡CSVを保存」と同じ意味・同じ列構成の
    // CSVを、同じrow builder関数で生成する(重複実装禁止)。rawRecordsは
    // 呼び出し側がreadAppRecords('sawatte-hirogaru-app')で渡す(このapp全体の
    // ログ。App-local側もセッション単体ではなくログ全体をCSV化するのと同じ
    // scope、§12 semantics一致)。
    getCsvActions: function () {
      var D = donomanaSawatteHirogaruRecordDetail;
      if (!D) return [];
      return [
        {
          id: 'summary',
          label: '📄 きろくをCSVで保存',
          filenamePrefix: 'sawatte-hirogaru-kiroku',
          buildRows: function (rawRecords) { return D.buildSummaryCsvRows(rawRecords); }
        },
        {
          id: 'trace',
          label: '🖊 軌跡CSVを保存',
          filenamePrefix: 'sawatte-hirogaru-kiseki',
          buildRows: function (rawRecords) { return D.buildTraceCsvRows(rawRecords); },
          disabled: function (rawRecords) {
            return !(rawRecords || []).some(function (r) { return D.isValidTrace(r && r.payload && r.payload.trace); });
          }
        }
      ];
    }
  });

  // FISHING-APP-TIMING-SPEED-AND-LEARNING-RECORD-1: さかなつりは、さわってひろがる
  // と同じくdonomanaRecordCreate()の正規Core Schema（{timestamp, appId, activity,
  // inputMethod, schemaVersion, payload}）をそのまま使うadapter（実コード
  // saveTrialRecord()確認済み）。normalize()はこの正規shapeに沿ってe.timestamp/
  // e.payloadを直接読む。activityはentry.activity自体が常に固定値'fishing_trial'
  // のため、一覧での見分けやすさのためpayload.reelMethod（円弧/長押し/タイミング、
  // どの操作方法で取り組んだか）をactivityとして採用する。
  //
  // getDetails/getCsvActionsの実体はassets/js/sakana-tsuri-record-detail.js
  // （将来App-local側に記録ビューアを追加する場合も共有、重複実装禁止）。
  // richVisualizationは実装しない（画像・軌跡等の可視化データを保存しないため）。
  registerAdapter({
    appId: 'sakana-tsuri',
    appName: 'さかなつり',
    category: '自立活動',
    storageKey: 'sakana-tsuri_records',
    structure: 'flat',
    privacyLevel: 'low',
    includeInDefaultTimeline: true,
    normalize: function (e) {
      var payload = (e && e.payload && typeof e.payload === 'object') ? e.payload : {};
      var D = (typeof donomanaSakanaTsuriRecordDetail !== 'undefined') ? donomanaSakanaTsuriRecordDetail : null;
      return {
        timestamp: toIsoTimestamp(e && e.timestamp),
        activity: (typeof payload.reelMethod === 'string' && payload.reelMethod) ? payload.reelMethod : 'unknown',
        summary: D ? D.summaryText(payload) : 'さかなつりに取り組みました',
        metrics: {},
        inputMethod: (e && typeof e.inputMethod === 'string') ? e.inputMethod : null,
        hasMedia: false
      };
    },
    // e: raw Foundation record ({timestamp, appId, activity, inputMethod,
    // schemaVersion, payload}) — passed straight through, matching
    // getDetailRows(entry)'s own entry.payload-reading contract (see
    // sakana-tsuri-record-detail.js), same convention as directions-app's adapter.
    // 過程記録(Phase LEARNING-RECORD-PROCESS-PHASE-D): 試行は1件ずつ保存されるため、同じ活動(sessionId)への
    // 束ねには同じ教材の全記録が要る。活動の最後の試行の記録にだけ「つりの かてい」が付く。
    detailsNeedAllRecords: true,
    getDetails: function (e, allRecords) {
      if (typeof donomanaSakanaTsuriRecordDetail === 'undefined') return [];
      return donomanaSakanaTsuriRecordDetail.getDetailRows(e).concat(donomanaSakanaTsuriRecordDetail.getProcessRows(e, allRecords));
    },
    getCsvActions: function () {
      if (typeof donomanaSakanaTsuriRecordDetail === 'undefined') return [];
      var D = donomanaSakanaTsuriRecordDetail;
      return [
        {
          id: 'summary',
          label: '📄 きろくをCSVで保存',
          filenamePrefix: 'sakana-tsuri-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    }
  });

  // Phase RINGO-POTTON-LEARNING-RECORD-1: りんごポットン。Core Schema(donomanaRecordCreate)、
  // 1活動(配達完了)=1 record。payload: {goal, goalMode, operation, showNumber, switchScan,
  // harvested, durationSec}(ringo-potton-app.html の saveActivityRecord() で確認)。教材に
  // 正誤・得点の概念がないため summary は事実のみ(「りんごを 3こ とって とどけました」)。
  // durationSec は metrics にだけ載せ、概要文には出さない(速さで評価しない)。
  // 将来の任意項目(swipe / decoys / refusals 等)は存在するときだけ metrics へ載せる方針で
  // 拡張する(ここでは未実装)。richVisualization / getDetails は実装しない(画像・軌跡なし)。
  registerAdapter({
    appId: 'ringo-potton-app',
    appName: 'りんごポットン',
    category: '学習アプリ',
    storageKey: 'ringo_potton_log',
    structure: 'flat',
    privacyLevel: 'low',
    includeInDefaultTimeline: true,
    // 過程記録(Phase LEARNING-RECORD-PROCESS-PHASE-D): 実体はassets/js/ringo-potton-record-detail.js(教材内「きろく」と共有)。payload.events(出来事の順序)の言葉。
    getDetails: function (e) {
      return (typeof donomanaRingoPottonRecordDetail !== 'undefined') ? donomanaRingoPottonRecordDetail.getProcessRows(e) : [];
    },
    getCsvActions: function () {
      if (typeof donomanaRingoPottonRecordDetail === 'undefined') return [];
      var D = donomanaRingoPottonRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 りんごポットンのきろくをCSVで保存',
          filenamePrefix: 'ringo-potton-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    },
    normalize: function (e) {
      var p = (e && e.payload && typeof e.payload === 'object') ? e.payload : {};
      var goal = (typeof p.goal === 'number') ? p.goal : null;
      var harvested = (typeof p.harvested === 'number') ? p.harvested : null;
      var summary = (goal !== null) ? ('りんごを ' + goal + 'こ とって とどけました') : 'りんごの おつかいに 取り組みました';
      // レベルアップ「くだものを 2 しゅるい」(payload.level === 'kinds2')と「2しゅるい ぴったり」
      // (payload.level === 'kinds2extra'。文に「ぴったり」は書かない): 種類ごとの数
      // (kindBanana / kindMikan / kindApple、たのまれなかった種類は 0)を、依頼と同じ順
      // (バナナ → みかん → りんご)で並べる(「バナナを 2こ、りんごを 3こ とって とどけました」)。
      // 2種類そろっているときだけ。それ以外(ふつう・おおめから ぴったり・合計1こ・項目が無い
      // 古い記録)は上の文のまま。
      if (p.level === 'kinds2' || p.level === 'kinds2extra') {
        var kindParts = [];
        [['バナナ', p.kindBanana], ['みかん', p.kindMikan], ['りんご', p.kindApple]].forEach(function (k) {
          if (typeof k[1] === 'number' && isFinite(k[1]) && k[1] > 0) kindParts.push(k[0] + 'を ' + k[1] + 'こ');
        });
        if (kindParts.length >= 2) summary = kindParts.join('、') + ' とって とどけました';
      }
      if (p.goalMode === 'random') summary += '（ランダム）';
      var metrics = {};
      if (goal !== null) metrics.goal = goal;
      if (harvested !== null) metrics.harvested = harvested;
      if (typeof p.durationSec === 'number') metrics.durationSec = p.durationSec;
      return {
        timestamp: toIsoTimestamp(e && e.timestamp),
        activity: (e && typeof e.activity === 'string' && e.activity) ? e.activity : 'unknown',
        summary: summary,
        metrics: metrics,
        inputMethod: (e && typeof e.inputMethod === 'string') ? e.inputMethod : null,
        hasMedia: false
      };
    }
  });

  // Phase CASHLESS-1: キャッシュレス。Core Schema(donomanaRecordCreate)、1支払い完了=1 record。
  // activity: 'cashless-barcode' | 'cashless-qr' | 'cashless-transfer'(Phase 2: recipientNo 1-4、名前なし) | 'cashless-otp'(Phase 2) | 'cashless-charge'(Phase 3: balanceCap, capRetries, source)。payload: {result, level, shop, item, amount,
  // balanceBefore, balanceAfter, shortfallRetries, switchScan, gaze} + QRのみ {amountRetries,
  // checkPractice, wrongShopShown, wrongShopPayAttempts}(cashless-app.html の saveActivityRecord() で確認)。
  // 金額は練習用のお金。送金相手などの個人名は記録しない(お店の名前は固定の練習用語彙のみ)。
  registerAdapter({
    appId: 'cashless-app',
    appName: 'キャッシュレス',
    category: '自立活動',
    storageKey: 'cashless_log',
    structure: 'flat',
    privacyLevel: 'low',
    includeInDefaultTimeline: true,
    // Phase E 過程記録: 実体は assets/js/cashless-record-detail.js(教材内の「この教材の きろく」と同一関数)。
    // 保存済みの固定項目と回数だけから過程の行を作る(入力した番号・送金相手の名前は記録にないので出ない)。
    getDetails: function (e) {
      return (typeof donomanaCashlessRecordDetail !== 'undefined') ? donomanaCashlessRecordDetail.getDetailRows(e) : [];
    },
    getCsvActions: function () {
      if (typeof donomanaCashlessRecordDetail === 'undefined') return [];
      var D = donomanaCashlessRecordDetail;
      return [
        {
          id: 'detail',
          label: '📄 キャッシュレスのきろくをCSVで保存',
          filenamePrefix: 'cashless-gakushu-kiroku',
          buildRows: function (rawRecords) { return D.buildDetailCsvRows(rawRecords); }
        }
      ];
    },
    normalize: function (e) {
      var p = (e && e.payload && typeof e.payload === 'object') ? e.payload : {};
      var activity = (e && typeof e.activity === 'string' && e.activity) ? e.activity : 'unknown';
      var how = activity === 'cashless-qr' ? 'QRコード' : (activity === 'cashless-barcode' ? 'バーコード' : 'キャッシュレス');
      var amount = (typeof p.amount === 'number') ? p.amount : null;
      var summary = (amount !== null) ? (how + 'で ' + amount + '円 はらいました') : (how + 'の 支払いに 取り組みました');
      var notes = [];
      // Phase CASHLESS-2: 送金(相手は番号 recipientNo=1〜4 のみ。名前は記録に無い)と、ばんごう(OTP)。ばんごうの数字そのものは記録しない。
      if (activity === 'cashless-transfer') {
        summary = (amount !== null) ? ('そうきんで ' + amount + '円 おくりました') : 'そうきんの れんしゅうに 取り組みました';
        if (typeof p.recipientNo === 'number') notes.push('あいて ' + p.recipientNo + 'ばん');
      } else if (activity === 'cashless-charge') {
        // Phase CASHLESS-3: お金が入る体験。支払いの合計(totalAmount)には混ぜず、chargedAmount として別に持つ
        summary = (amount !== null) ? ('チャージで ' + amount + '円 いれました') : 'チャージの れんしゅうに 取り組みました';
        if (typeof p.capRetries === 'number' && p.capRetries > 0) notes.push('上限を こえて ' + p.capRetries + '回 えらびなおし');
      } else if (activity === 'cashless-otp') {
        summary = 'ばんごうを いれました';
        if (typeof p.wrongAttempts === 'number' && p.wrongAttempts > 0) notes.push('まちがえ ' + p.wrongAttempts + '回');
        if (typeof p.otpReissues === 'number' && p.otpReissues > 0) notes.push('あたらしい ばんごう ' + p.otpReissues + '回');
        if (p.scenarioShown === true) notes.push(p.didShareCode === true ? '「しらない ひと」に おしえる を えらんだ（えらびなおし）' : '「しらない ひと」に おしえなかった');
      }
      if (typeof p.shortfallRetries === 'number' && p.shortfallRetries > 0) notes.push('残高が たりず ' + p.shortfallRetries + '回 えらびなおし');
      if (typeof p.amountRetries === 'number' && p.amountRetries > 0) notes.push('金額を ' + p.amountRetries + '回 いれなおし');
      if (notes.length) summary += '（' + notes.join('・') + '）';
      var metrics = {};
      if (amount !== null) { if (activity === 'cashless-charge') metrics.chargedAmount = amount; else metrics.totalAmount = amount; }
      if (typeof p.amountRetries === 'number') metrics.retried = p.amountRetries;
      return {
        timestamp: toIsoTimestamp(e && e.timestamp),
        activity: activity,
        summary: summary,
        metrics: metrics,
        inputMethod: (e && typeof e.inputMethod === 'string') ? e.inputMethod : null,
        hasMedia: false
      };
    }
  });

  registerAdapter({
    appId: 'kyou-no-kiroku',
    appName: 'きょうのきろく',
    category: '自立活動',
    storageKey: 'kyounokiroku',
    structure: 'nested',
    nestedField: 'records',
    // childName・医療情報・自由記述memo/seizureNoteを含むケア記録。学習活動
    // metricのどのカテゴリにも当てはまらない独立domain(design doc §5)。
    privacyLevel: 'high',
    // 既定Timelineには含めない(design doc §7 Decision A、§20)。将来T8-B2で
    // 「別の記録」導線を検討する。
    includeInDefaultTimeline: false,
    normalize: function (e) {
      // 児童名・体温・脈拍・発作メモ等は一切summary/metricsへ含めない。
      return {
        timestamp: toIsoTimestamp(e.date),
        activity: 'care-log',
        summary: 'きょうのきろくが記録されました',
        metrics: {},
        inputMethod: null,
        hasMedia: false
      };
    }
  });

  // ────────────────────────────────────────────────────────────
  //  Public API(最小限、§7)
  // ────────────────────────────────────────────────────────────

  // 21 Foundation appsのAdapter一覧を返す(読み取り専用の浅いコピー、内部の
  // normalize関数実体は含めない安全な公開metadataのみ)。
  function getAdapters() {
    return Object.keys(RECORD_ADAPTERS).map(function (appId) {
      var a = RECORD_ADAPTERS[appId];
      return {
        appId: a.appId,
        appName: a.appName,
        category: a.category,
        storageKey: a.storageKey,
        privacyLevel: a.privacyLevel,
        includeInDefaultTimeline: a.includeInDefaultTimeline !== false
      };
    });
  }

  // 1アプリ分のstorageを安全に読む(未normalize、生のentry配列)。
  // 戻り値は必ずok/rawRecordsを持ち、失敗時もthrowしない。errorTypeは
  // ok:trueのままでも入りうる(malformed-json等、致命的ではないが診断すべき
  // 異常。§55)。未使用アプリ(key未設定)はerrorType:nullの正常系として扱う。
  function readAppRecords(appId, options) {
    options = options || {};
    var storage = options.storage || getDefaultStorage();
    var adapter = RECORD_ADAPTERS[appId];
    if (!adapter) return { appId: appId, ok: false, errorType: 'unknown-app', rawRecords: [] };
    try {
      var result = (adapter.structure === 'nested')
        ? safeReadNested(storage, adapter.storageKey, adapter.nestedField || 'records')
        : safeReadArray(storage, adapter.storageKey);
      return { appId: appId, ok: true, errorType: result.anomaly, rawRecords: result.items };
    } catch (e) {
      return { appId: appId, ok: false, errorType: 'read-exception', rawRecords: [] };
    }
  }

  // 1件のrawRecordをNormalized Record Contractへ変換する。appIdはAdapter
  // Registry側のcanonical値のみ使用し、raw record自身が自称するappIdは信用
  // しない(なりすまし対策、§12)。失敗時はnullを返す(throwしない)。
  function normalizeRecord(appId, record) {
    var adapter = RECORD_ADAPTERS[appId];
    if (!adapter) return null;
    return normalizeOneEntry(adapter, record);
  }

  // 複数appのRecordを収集・正規化・ソートして返す。
  // options:
  //   storage               読み込み元(既定: 実localStorage。テスト用に注入可)
  //   appIds                対象appId配列(既定: 全21)
  //   includeSeparateDomains kyou-no-kiroku等 includeInDefaultTimeline=false の
  //                          adapterも含めるか(既定false)
  //   maxPerApp              app毎に直近何件まで読むか(既定50、§32)
  //   limit                  全体の最終件数上限(既定なし、§33はUI側で決定)
  function collectRecords(options) {
    options = options || {};
    var storage = options.storage || getDefaultStorage();
    var maxPerApp = (typeof options.maxPerApp === 'number' && options.maxPerApp >= 0) ? options.maxPerApp : 50;
    var includeSeparateDomains = options.includeSeparateDomains === true;
    var appIds = Array.isArray(options.appIds) ? options.appIds : Object.keys(RECORD_ADAPTERS);

    var records = [];
    var errors = [];

    appIds.forEach(function (appId) {
      var adapter = RECORD_ADAPTERS[appId];
      if (!adapter) {
        errors.push({ appId: appId, errorType: 'unknown-app' });
        return;
      }
      if (!includeSeparateDomains && adapter.includeInDefaultTimeline === false) return;

      var readResult;
      try {
        readResult = readAppRecords(appId, { storage: storage });
      } catch (e) {
        errors.push({ appId: appId, errorType: 'read-exception' });
        return;
      }
      if (!readResult.ok) {
        errors.push({ appId: appId, errorType: readResult.errorType });
        return;
      }
      // ok:trueでもmalformed-json等の非致命的異常は診断用に記録する(§55)。
      // rawRecordsは既に安全な[]なので処理は継続する。
      if (readResult.errorType) {
        errors.push({ appId: appId, errorType: readResult.errorType });
      }

      // storageは古い順にpushされている前提(全21appでlog.push(entry)方式を確認済み)。
      // 末尾N件が直近N件になる。
      var raw = (maxPerApp > 0) ? readResult.rawRecords.slice(-maxPerApp) : readResult.rawRecords;
      // rawIndex修正(Phase LEARNING-RECORD-TRACE-VISUALIZATION-PARITY-
      // HIRAGANA-KATAKANA-1で発見): learning-records.htmlのfindRawRecord()は
      // 「同じtimestamp文字列を持つ最初のraw recordを返す」実装だった。
      // hiragana-learn/katakana-appのentry.timeは秒を持たない分単位の文字列
      // (`toLocaleDateString + HH:MM`)のため、同じ分内に複数練習すると
      // timestampが衝突し、Common DetailとRich Visualizationが誤った
      // recordのデータを表示してしまう(実機E2Eで再現確認)。normalizedへ
      // readResult.rawRecords(sliceする前の全件配列)内でのabsolute index
      // を持たせることで、findRawRecord()がtimestamp一致ではなくO(1)の
      // index参照で正しいraw recordを一意に特定できるようにする(既存の
      // normalize()契約({timestamp,activity,summary,metrics,inputMethod,
      // hasMedia})は無変更、追加fieldのみでbackward compatible)。
      var rawIndexOffset = readResult.rawRecords.length - raw.length;
      raw.forEach(function (rawRecord, rawIdx) {
        var normalized = normalizeOneEntry(adapter, rawRecord);
        if (normalized) {
          normalized.rawIndex = rawIndexOffset + rawIdx;
          records.push(normalized);
        } else {
          errors.push({ appId: appId, errorType: 'invalid-entry' });
        }
      });
    });

    records.sort(function (a, b) {
      var ta = a.timestamp ? Date.parse(a.timestamp) : -Infinity;
      var tb = b.timestamp ? Date.parse(b.timestamp) : -Infinity;
      return tb - ta; // 降順(新しい順)。invalid timestampは末尾へ。
    });

    var totalBeforeLimit = records.length;
    var limited = (typeof options.limit === 'number' && options.limit >= 0) ? records.slice(0, options.limit) : records;

    return {
      records: limited,
      errors: errors,
      meta: {
        totalBeforeLimit: totalBeforeLimit,
        appCount: appIds.length
      }
    };
  }

  // ────────────────────────────────────────────────────────────
  //  Level 2/3 passthrough(SAWATTE-HIROGARU-COMMON-RECORD-DETAIL-INTEGRATION-1、
  //  Cross-App Detail Contract §8.1)。上記4関数はdataのみを返す設計を維持する
  //  (ファイル冒頭方針)が、以下の3関数のみ、adapter定義に含まれる任意の
  //  getDetails/richVisualization/getCsvActionsをそのまま呼び出す薄い
  //  passthroughとして例外的に追加する。adapter未定義・未対応の場合は常に
  //  安全な既定値(空配列/false/no-op)を返し、呼び出し側(learning-records.html)
  //  はfeature-detectする必要がない。renderRichVisualizationのみDOMへ書き込む
  //  (Contract §8.1で確定したApp-local Viewerとの共有描画関数のための、この
  //  module唯一のDOM例外)。個々のadapter実装がthrowしてもcollectRecords()と
  //  同様に隔離し、呼び出し元全体を落とさない。
  // ────────────────────────────────────────────────────────────

  function getRecordDetails(appId, rawRecord) {
    var adapter = RECORD_ADAPTERS[appId];
    if (!adapter || typeof adapter.getDetails !== 'function') return [];
    try {
      var ctx;
      if (adapter.detailsNeedAllRecords) {
        var read = readAppRecords(appId);
        ctx = (read && Array.isArray(read.rawRecords)) ? read.rawRecords : [];
      }
      var rows = adapter.getDetails(rawRecord, ctx);
      return Array.isArray(rows) ? rows : [];
    } catch (e) { return []; }
  }

  function supportsRichVisualization(appId, rawRecord) {
    var adapter = RECORD_ADAPTERS[appId];
    if (!adapter || !adapter.richVisualization || typeof adapter.richVisualization.supports !== 'function') return false;
    try { return adapter.richVisualization.supports(rawRecord) === true; } catch (e) { return false; }
  }

  function renderRichVisualization(appId, target, rawRecord) {
    var adapter = RECORD_ADAPTERS[appId];
    if (!adapter || !adapter.richVisualization || typeof adapter.richVisualization.render !== 'function') return;
    try { adapter.richVisualization.render(target, rawRecord); } catch (e) {}
  }

  function getCsvActions(appId) {
    var adapter = RECORD_ADAPTERS[appId];
    if (!adapter || typeof adapter.getCsvActions !== 'function') return [];
    try {
      var actions = adapter.getCsvActions();
      return Array.isArray(actions) ? actions : [];
    } catch (e) { return []; }
  }

  // Phase LEARNING-RECORD-STORAGE-BACKUP-HARDENING-1: CSV export (above) is
  // deliberately a human-readable Summary/Detail/Trace view and, for Nazori
  // (raster image)/Hiragana-Katakana (canvas stroke trace)/Sawatte (timed
  // interaction trace), never included the media/trace data itself — this is
  // a genuine, audited gap (docs/records/learning-record-storage-backup-
  // hardening-v1_0.md), not a bug in the CSV builders, which intentionally
  // stay human-readable. "Full Backup" is a *separate, additive* export kind:
  // the exact raw record array as persisted (already 100% lossless by
  // construction, since it is not re-derived/re-formatted at all), wrapped in
  // a small versioned envelope so a future restore path has a stable,
  // parseable format to target. Opt-in per adapter via `supportsFullBackup:
  // true` (only the 4 apps this phase's audit covers) rather than silently
  // enabled for all 22 — read-only operation (§27 of the phase spec): this
  // never writes, deletes, or mutates storage.
  var BACKUP_FORMAT_VERSION = 1;

  function getBackupAction(appId) {
    var adapter = RECORD_ADAPTERS[appId];
    if (!adapter || adapter.supportsFullBackup !== true) return null;
    return {
      id: 'full-backup',
      label: '💾 完全バックアップを書き出す（画像・軌跡を含む）',
      filenamePrefix: appId + '-full-backup',
      buildBackup: function (rawRecords) {
        var records = Array.isArray(rawRecords) ? rawRecords : [];
        return {
          backupFormatVersion: BACKUP_FORMAT_VERSION,
          exportedAt: new Date().toISOString(),
          appId: adapter.appId,
          appName: adapter.appName,
          storageKey: adapter.storageKey,
          recordCount: records.length,
          records: records
        };
      }
    };
  }

  return {
    VERSION: VERSION,
    getAdapters: getAdapters,
    readAppRecords: readAppRecords,
    collectRecords: collectRecords,
    normalizeRecord: normalizeRecord,
    getRecordDetails: getRecordDetails,
    supportsRichVisualization: supportsRichVisualization,
    renderRichVisualization: renderRichVisualization,
    getCsvActions: getCsvActions,
    getBackupAction: getBackupAction
  };
});
