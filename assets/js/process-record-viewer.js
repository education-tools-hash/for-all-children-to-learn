/*
 * どのまな — 教材内「きろく」ビューア（Phase LEARNING-RECORD-PROCESS-PHASE-C）
 *
 * 記録の入口を持たない教材（じこくひょう・すごろく・カップゲーム）に、先生・支援者向けの
 * 「📋 きろく」ボタンと、記録一覧＋過程行＋CSV保存のモーダルを足す共有部品。
 * 過程行・CSVは各教材の *-record-detail.js（共通「学習のきろく」と同一モジュール）をそのまま使う。
 * 子ども向けの遊び画面は変えない（ボタンは data-supporter-only、画面の隅の小さなボタン）。
 *
 * 使い方: donomanaProcessRecordViewer.mount({ key, mod, csvPrefix, offsetLeft })
 *   key = 保存先localStorageキー、mod = *-record-detail.js のモジュール、csvPrefix = CSVのファイル名の頭。
 * 前提: Learning Record Foundation(donomanaRecordReadLog / donomanaRecordBuildCsv)が先に読み込まれていること。
 *
 * 任意の指定(既存の教材には影響しない):
 *   noFloatingButton: true … 左下の「📋 きろく」ボタンを画面に出さない。入口は教材の設定の中に置き、mount()の戻り値の open(opener) で開く。
 *   headerOf(container): 記録画面の先頭に任意の内容を差し込む(例: もぐらたたきの統計)。
 *   zIndex: 記録画面の重なり順(設定がより上に重なる教材用)。
 */
(function (root) {
  'use strict';
  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text !== undefined) e.textContent = text;
    return e;
  }
  var lastMounted = null; // 直近にmountしたもの。設定の中の入口(noFloatingButton)から openMounted(入口の要素) で開く
  function mount(opts) {
    if (!opts || !opts.key || !opts.mod || typeof document === 'undefined') return null;
    var mod = opts.mod;
    var btn = el('button', { type: 'button', id: 'donomanaProcessRecordBtn', 'data-supporter-only': 'true', 'aria-haspopup': 'dialog', 'aria-label': 'きろくを見る（先生・支援者向け）' }, '📋 きろく');
    btn.style.cssText = 'position:fixed;bottom:16px;left:' + (opts.offsetLeft || 168) + 'px;z-index:99997;display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:8px 16px;border:none;border-radius:999px;background:rgba(255,255,255,0.92);color:#00857B;font-family:inherit;font-size:13px;font-weight:800;box-shadow:0 2px 8px rgba(0,0,0,0.2);cursor:pointer;';
    // 画面の下いっぱいに選択肢が並ぶ教材では、下の段に置くと主操作と重なる。左の余白に丸ボタンとして置く(opts.sideDock)。
    if (opts.sideDock) { btn.textContent = '📋'; btn.style.cssText = 'position:fixed;top:50%;left:6px;transform:translateY(-50%);z-index:99997;display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;min-height:44px;padding:0;border:none;border-radius:50%;background:rgba(255,255,255,0.92);color:#00857B;font-family:inherit;font-size:20px;box-shadow:0 2px 8px rgba(0,0,0,0.2);cursor:pointer;'; }
    var back = el('div', { id: 'donomanaProcessRecordModal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'donomanaProcessRecordTitle' });
    back.hidden = true;
    // display:flex が hidden 属性に勝って、見えない幕が画面全体のクリックをふさがないよう、表示は display で切り替える
    back.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,0.5);display:none;align-items:center;justify-content:center;padding:12px;';
    var box = el('div');
    box.style.cssText = 'background:#fff;color:#222;border-radius:16px;max-width:640px;width:100%;max-height:88vh;display:flex;flex-direction:column;font-family:inherit;';
    var head = el('div');
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:14px 16px;border-bottom:1px solid #ddd;';
    var title = el('div', { id: 'donomanaProcessRecordTitle' }, opts.title || 'きろく');
    title.style.cssText = 'font-weight:800;font-size:18px;';
    var csv = el('button', { type: 'button', id: 'donomanaProcessRecordCsv' }, '📄 CSVで保存');
    var close = el('button', { type: 'button', id: 'donomanaProcessRecordClose', 'aria-label': 'とじる' }, 'とじる');
    [csv].forEach(function (b) { b.style.cssText = 'min-height:44px;padding:8px 14px;border:1px solid #00857B;border-radius:10px;background:#fff;color:#00857B;font-family:inherit;font-weight:700;cursor:pointer;'; });
    var right = el('div'); right.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';
    right.appendChild(csv);
    // RECORD-ENTRY-UNIFY-4A: 「とじる」は画面下部の全幅ボタンに(束3の5教材と同じ: 全幅・ピル型・淡い背景・中央文字)。id・押したあとの戻り先とフォーカスは従来のまま。
    close.style.cssText = 'display:block;width:calc(100% - 32px);box-sizing:border-box;min-height:44px;margin:0 16px 16px;padding:8px 16px;border:none;border-radius:999px;background:#F6F9FA;color:#3B4A54;font-family:inherit;font-size:1.0625rem;font-weight:900;text-align:center;cursor:pointer;flex-shrink:0;';
    head.appendChild(title); head.appendChild(right);
    var list = el('div', { id: 'donomanaProcessRecordList' });
    list.style.cssText = 'overflow:auto;padding:8px 16px 16px;font-size:14px;line-height:1.6;';
    box.appendChild(head); box.appendChild(list); box.appendChild(close); back.appendChild(box);
    if (!opts.noFloatingButton) document.body.appendChild(btn);
    document.body.appendChild(back);
    if (opts.zIndex) back.style.zIndex = String(opts.zIndex);

    function readLog() { try { var l = root.donomanaRecordReadLog(opts.key); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
    function render() {
      list.innerHTML = '';
      if (typeof opts.headerOf === 'function') { try { opts.headerOf(list); } catch (hx) { /* 差し込みの失敗は記録の表示に影響させない */ } }
      var log = readLog();
      if (!log.length) { list.appendChild(el('div', null, 'まだきろくがありません')); csv.disabled = true; return; }
      csv.disabled = false;
      // opts.newestFirst: 保存順が「新しい順」の教材(もぐらたたき)は先頭から、それ以外は末尾から(新しい記録が上)に並べる。
      var order = [];
      for (var oi = 0; oi < log.length; oi++) order.push(opts.newestFirst ? oi : log.length - 1 - oi);
      for (var oj = 0; oj < order.length; oj++) {
        var e = log[order[oj]];
        if (!e || typeof e !== 'object') continue;
        var card = el('div'); card.style.cssText = 'border-bottom:1px solid #eee;padding:10px 0;';
        var when = '';
        try {
          if (typeof opts.whenOf === 'function') when = opts.whenOf(e);
          else when = root.donomanaRecordFormatDateTime ? root.donomanaRecordFormatDateTime(e.timestamp || e.time) : String(e.timestamp || e.time || '');
        } catch (x) { when = ''; }
        var line = el('div', null, (when ? when + '　' : '') + (typeof opts.summaryOf === 'function' ? opts.summaryOf(e) : mod.summaryText(e))); line.style.fontWeight = '700';
        card.appendChild(line);
        // 第2引数 log は、活動への束ねに同じ教材の全記録が要る教材(1件ずつ保存される教材)用。単独で足りるモジュールは無視する。
        // 任意: 過程の前に出す「結果の行」(例: すごろくの最終順位)。この関数を持たない教材には何も出ない(後方互換)。
        if (typeof mod.getResultRows === 'function') {
          // 結果の行(順位)は、過程の行と見分けられるよう、薄い帯・太字・ティールの見出しで出す(色だけに頼らない)。
          mod.getResultRows(e, log).forEach(function (r) {
            var band = el('div', { 'class': 'result-row' });
            band.style.cssText = 'background:#E6F4F2;border-left:6px solid #00857B;border-radius:8px;padding:10px 12px;margin:8px 0 16px;';
            // 見出しと値は縦に並べるが、間に空白の文字を置き、文字列としては従来どおり「見出し 値」と読める(読み上げ・テキスト取得)。
            var bl = el('span', null, r.label); bl.style.cssText = 'display:block;font-weight:900;color:#00574F;';
            var bv = el('span', null, r.value); bv.style.cssText = 'display:block;font-weight:900;color:#111;line-height:1.7;';
            band.appendChild(bl); band.appendChild(document.createTextNode(' ')); band.appendChild(bv); card.appendChild(band);
          });
        }
        var rows = mod.getProcessRows(e, log);
        if (rows.length) {
          var h = el('div', null, mod.SECTION_TITLE); h.style.cssText = 'font-weight:700;margin-top:4px;color:#00857B;';
          card.appendChild(h);
          rows.forEach(function (r) {
            var pr = el('div', { 'class': 'process-row' }, r.label + ' ' + r.value);
            // opts.roomyRows: 過程の行を1行ずつ追いやすくする(すごろくだけが指定。他の教材の表示は変えない)
            if (opts.roomyRows) pr.style.cssText = 'line-height:1.8;padding:5px 0;';
            card.appendChild(pr);
          });
        }
        list.appendChild(card);
      }
    }
    var lastFocus = null;
    function open(opener) { lastFocus = (opener && opener.focus) ? opener : document.activeElement; render(); back.hidden = false; back.style.display = 'flex'; close.focus(); }
    function shut() { back.hidden = true; back.style.display = 'none'; if (lastFocus && lastFocus.focus) lastFocus.focus(); }
    btn.addEventListener('click', open);
    close.addEventListener('click', shut);
    back.addEventListener('click', function (ev) { if (ev.target === back) shut(); });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && !back.hidden) { ev.stopPropagation(); shut(); } }, true);
    // 設定の上に重ねて開く教材(自前のフォーカス閉じ込めを持つ設定)でも、Tabがこの画面の中だけを回るようにする。
    // 開いている間だけ働き、下の設定の閉じ込めへはTabを渡さない。
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Tab' || back.hidden) return;
      var f = Array.prototype.filter.call(box.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])'), function (n) { return !n.disabled && n.getClientRects().length > 0; });
      ev.stopPropagation();
      if (!f.length) { ev.preventDefault(); return; }
      var first = f[0], last = f[f.length - 1], act = document.activeElement;
      if (!box.contains(act)) { ev.preventDefault(); first.focus(); }
      else if (ev.shiftKey && act === first) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && act === last) { ev.preventDefault(); first.focus(); }
    }, true);
    // 記録の鍵(第1段階): 鍵がある端末では、CSV保存の前に「きろくの あんしょうばんごう」を聞く。
    // 鍵がない端末・解錠中の記録画面では、今までどおりそのまま保存する。
    csv.addEventListener('click', function () {
      var lock = root.donomanaRecordLock;
      if (lock && lock.isLocked()) { lock.guard({ keep: false }, saveCsv); return; }
      saveCsv();
    });
    function saveCsv() {
      var text = root.donomanaRecordBuildCsv(mod.buildDetailCsvRows(readLog()));
      var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      var now = new Date(), p = function (n) { return String(n).padStart(2, '0'); };
      a.href = url; a.download = (opts.csvPrefix || 'kiroku') + '-' + now.getFullYear() + p(now.getMonth() + 1) + p(now.getDate()) + '_' + p(now.getHours()) + p(now.getMinutes()) + '.csv';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
    var inst = { open: open, close: shut, render: render };
    lastMounted = inst;
    return inst;
  }
  // 記録の保存側: 「1セッション=1レコード」を、最後の回答まで同じレコードに追記して更新する。
  // 画面を離れた・閉じた場合でも、そこまでの過程が残る(unloadイベントに頼らない)。保存に失敗しても遊びは止めない。
  function createSessionSaver(o) {
    var ts = null;
    return {
      save: function (payload) {
        try {
          var log = root.donomanaRecordReadLog(o.key);
          if (!Array.isArray(log)) log = [];
          var idx = -1;
          if (ts) { for (var i = log.length - 1; i >= 0 && i >= log.length - 20; i--) { if (log[i] && log[i].timestamp === ts) { idx = i; break; } } }
          if (idx >= 0) { log[idx].payload = payload; }
          else {
            var e = root.donomanaRecordCreate(o.appId, o.activity, null, payload);
            ts = e.timestamp; log.push(e);
            var max = o.max || 200;
            if (log.length > max) log = log.slice(log.length - max);
          }
          root.donomanaRecordWriteLog(o.key, log);
        } catch (err) { /* 記録の失敗は遊びの進行に影響させない */ }
      },
      reset: function () { ts = null; }
    };
  }
  root.donomanaProcessRecordViewer = { mount: mount, createSessionSaver: createSessionSaver, openMounted: function (opener) { if (lastMounted) lastMounted.open(opener); } };
})(typeof window !== 'undefined' ? window : this);
