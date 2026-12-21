/* donomanaRecordLock — 端末共通「きろくの あんしょうばんごう」(記録の鍵 第1段階)
   保存先: localStorage 'donomana-record-lock'(4桁の数字。未設定=鍵なし)。
   値は画面・記録・CSV・印刷・ログへ出さない。試行回数の制限は付けない(抑止であって暗号ではない)。
   この部品の元は tools/record-lock/record-lock-core.js。generate.js が Learning Record Foundation の
   注入ブロックと learning-records.html へ取り込む(直接編集しない)。 */
(function (global) {
  'use strict';
  if (global.donomanaRecordLock) return;
  var KEY = 'donomana-record-lock';
  var NOTICE_PREFIX = 'donomana-record-lock-notice-';
  var LEGACY = [
    { id: 'bosai', key: 'bosai_teacher_pin', label: 'ぼうさいの 暗証番号', digits: true, def: '1234' },
    { id: 'nazori', key: 'nazori_record_passcode', label: 'なぞり書きの パスコード', digits: true, def: '1234' },
    { id: 'directions', key: 'teacherPwd', label: 'ほうこうとばしょの パスワード', digits: false, def: null }
  ];
  var WARN = '忘れると記録を開けなくなります。先生の間で共有して保管してください。端末のデータを消すと記録も消えます。';
  var unlocked = false;
  var verifiedLegacy = {};
  var cur = null;

  function get(k) { try { return global.localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { global.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function del(k) { try { global.localStorage.removeItem(k); } catch (e) {} }

  function state() {
    var v = get(KEY);
    if (v === null || v === '') return { s: 'none', pin: null };
    if (/^[0-9]{4}$/.test(v)) return { s: 'set', pin: v };
    return { s: 'invalid', pin: null };
  }
  function isLocked() { return state().s === 'set'; }

  function legacyOf(l) {
    var v = get(l.key);
    if (typeof v !== 'string' || v === '') return null;
    if (l.digits) { if (!/^[0-9]{4}$/.test(v) || v === l.def) return null; }
    return { id: l.id, key: l.key, label: l.label, digits: l.digits, def: l.def, value: v };
  }
  function legacyActive(id) {
    for (var i = 0; i < LEGACY.length; i++) if (LEGACY[i].id === id) return legacyOf(LEGACY[i]);
    return null;
  }
  function legacyAll() {
    var out = [];
    LEGACY.forEach(function (l) { var a = legacyOf(l); if (a) out.push(a); });
    return out;
  }
  function legacyHasDefault(id) {
    for (var i = 0; i < LEGACY.length; i++) if (LEGACY[i].id === id) return LEGACY[i].def !== null;
    return false;
  }

  // ---------- UI ----------
  function ensureStyle() {
    if (document.getElementById('donomanaRecordLockStyle')) return;
    var st = document.createElement('style');
    st.id = 'donomanaRecordLockStyle';
    st.textContent =
      '#donomanaRecordLockOverlay{position:fixed;inset:0;z-index:100100;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;padding:12px;font-family:"M PLUS Rounded 1c","Rounded Mplus 1c",sans-serif}' +
      '#donomanaRecordLockOverlay .dml-box{background:#fff;color:#263238;border-radius:20px;padding:20px 18px;width:min(92vw,360px);max-height:92vh;overflow-y:auto;box-shadow:0 14px 40px rgba(0,0,0,.5);text-align:center}' +
      '#donomanaRecordLockOverlay h2{font-size:18px;margin:0 0 6px;font-weight:800;outline:none}' +
      '#donomanaRecordLockOverlay .dml-sub{font-size:13px;color:#546E7A;margin:0 0 10px;line-height:1.6}' +
      '#donomanaRecordLockOverlay .dml-warn{font-size:12px;color:#8D6E00;background:#FFF8E1;border-radius:10px;padding:8px 10px;margin:8px 0;line-height:1.6;text-align:left}' +
      '#donomanaRecordLockOverlay .dml-dots{font-size:28px;letter-spacing:10px;margin:6px 0;color:#00857B;min-height:36px}' +
      '#donomanaRecordLockOverlay .dml-msg{min-height:1.4em;font-size:13px;font-weight:800;color:#C62828;margin:2px 0 8px}' +
      '#donomanaRecordLockOverlay .dml-pad{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:6px 0}' +
      '#donomanaRecordLockOverlay button{min-height:52px;border:2px solid #90A4AE;border-radius:14px;background:#ECEFF1;color:#263238;font-family:inherit;font-size:20px;font-weight:800;cursor:pointer}' +
      '#donomanaRecordLockOverlay button:focus-visible{outline:3px solid #00A99D;outline-offset:2px}' +
      '#donomanaRecordLockOverlay button.dml-primary{background:#00857B;border-color:#00857B;color:#fff;font-size:15px}' +
      '#donomanaRecordLockOverlay button.dml-wide{display:block;width:100%;margin:6px 0;font-size:15px}' +
      '#donomanaRecordLockOverlay input.dml-text{width:100%;box-sizing:border-box;font-size:18px;padding:10px;border:2px solid #90A4AE;border-radius:10px;margin:6px 0}';
    document.head.appendChild(st);
  }
  function announce(text) {
    if (typeof global.donomanaAnnounce === 'function') { try { global.donomanaAnnounce(text, { priority: 'assertive' }); } catch (e) {} }
  }
  function closeOverlay(noRestore) {
    if (!cur) return;
    document.removeEventListener('keydown', cur.onKey, true);
    if (cur.root.parentNode) cur.root.parentNode.removeChild(cur.root);
    var prev = cur.prev;
    cur = null;
    if (!noRestore) { try { if (prev && prev.focus && document.contains(prev)) prev.focus(); } catch (e) {} }
  }
  function openOverlay() {
    ensureStyle();
    var prev = document.activeElement;
    if (cur) closeOverlay(true);
    var root = document.createElement('div');
    root.id = 'donomanaRecordLockOverlay';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'donomanaRecordLockTitle');
    var box = document.createElement('div');
    box.className = 'dml-box';
    root.appendChild(box);
    document.body.appendChild(root);
    cur = { root: root, box: box, prev: prev, step: null, onKey: null };
    cur.onKey = function (e) { if (cur && cur.step && cur.step.key) cur.step.key(e); };
    document.addEventListener('keydown', cur.onKey, true);
    return cur;
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function btn(label, cls, onClick) {
    var b = el('button', cls, label);
    b.type = 'button';
    b.className = (cls || '') + ' scannable';
    b.setAttribute('data-scan', '1');
    b.addEventListener('click', onClick);
    return b;
  }
  function header(box, title, sub) {
    box.textContent = '';
    var h = el('h2', '', title);
    h.id = 'donomanaRecordLockTitle';
    h.tabIndex = -1;
    box.appendChild(h);
    if (sub) box.appendChild(el('p', 'dml-sub', sub));
    return h;
  }
  function trapTab(e, box) {
    if (e.key !== 'Tab') return false;
    var items = [].slice.call(box.querySelectorAll('button,input')).filter(function (x) { return !x.disabled && x.getClientRects().length > 0; });
    if (!items.length) return true;
    var first = items[0], last = items[items.length - 1], a = document.activeElement;
    if (!box.contains(a)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
    return true;
  }

  // cfg: { title, sub, warn, mode:'digits'|'text', onValue(val)->true|string, onCancel(), cancelLabel }
  function askStep(cfg) {
    var o = cur || openOverlay();
    var box = o.box;
    var h = header(box, cfg.title, cfg.sub);
    if (cfg.warn) box.appendChild(el('div', 'dml-warn', cfg.warn));
    var msg = el('div', 'dml-msg');
    msg.setAttribute('role', 'status');
    msg.setAttribute('aria-live', 'polite');
    var buf = '';
    var dots, inp;
    function say(t) { msg.textContent = t || ''; if (t) announce(t); }
    function paint() {
      if (dots) { var s = ''; for (var i = 0; i < 4; i++) s += (i < buf.length ? '●' : '○'); dots.textContent = s; }
    }
    function submit(v) {
      var r = cfg.onValue(v);
      if (r === true) return;
      buf = ''; if (inp) inp.value = ''; paint();
      say(typeof r === 'string' ? r : 'ちがいます');
    }
    function pushDigit(d) {
      if (buf.length >= 4) return;
      buf += d; paint();
      if (buf.length === 4) { var v = buf; submit(v); }
    }
    if (cfg.mode === 'text') {
      inp = el('input', 'dml-text');
      inp.type = 'password';
      inp.autocomplete = 'off';
      inp.setAttribute('aria-label', cfg.title);
      box.appendChild(inp);
      box.appendChild(msg);
      box.appendChild(btn('ひらく', 'dml-primary dml-wide', function () { if (inp.value.length) submit(inp.value); else say('入力してください'); }));
    } else {
      dots = el('div', 'dml-dots');
      dots.setAttribute('aria-hidden', 'true');
      box.appendChild(dots);
      box.appendChild(msg);
      var pad = el('div', 'dml-pad');
      ['1', '2', '3', '4', '5', '6', '7', '8', '9'].forEach(function (d) {
        var b = btn(d, '', function () { pushDigit(d); });
        b.setAttribute('aria-label', d);
        pad.appendChild(b);
      });
      pad.appendChild(btn('やめる', '', function () { cancel(); }));
      var z = btn('0', '', function () { pushDigit('0'); }); z.setAttribute('aria-label', '0');
      pad.appendChild(z);
      var back = btn('けす', '', function () { buf = buf.slice(0, -1); paint(); });
      back.setAttribute('aria-label', '1もじ けす');
      pad.appendChild(back);
      box.appendChild(pad);
      paint();
    }
    if (cfg.mode === 'text') box.appendChild(btn(cfg.cancelLabel || 'やめる', 'dml-wide', function () { cancel(); }));
    function cancel() { closeOverlay(); if (cfg.onCancel) cfg.onCancel(); }
    o.step = {
      key: function (e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancel(); return; }
        if (trapTab(e, box)) { e.stopPropagation(); return; }
        if (cfg.mode === 'text') {
          if (e.key === 'Enter' && document.activeElement === inp) { e.preventDefault(); e.stopImmediatePropagation(); if (inp.value.length) submit(inp.value); }
          e.stopPropagation();
          return;
        }
        if (/^[0-9]$/.test(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); pushDigit(e.key); }
        else if (e.key === 'Backspace') { e.preventDefault(); e.stopImmediatePropagation(); buf = buf.slice(0, -1); paint(); }
        else { e.stopPropagation(); }
      }
    };
    setTimeout(function () { try { (inp || h).focus(); } catch (e) {} }, 0);
  }

  // cfg: { title, sub, warn, buttons:[{label, primary, onClick}] }
  function menuStep(cfg) {
    var o = cur || openOverlay();
    var box = o.box;
    var h = header(box, cfg.title, cfg.sub);
    if (cfg.lines) cfg.lines.forEach(function (t) { box.appendChild(el('div', 'dml-sub', t)); });
    if (cfg.warn) box.appendChild(el('div', 'dml-warn', cfg.warn));
    var msg = el('div', 'dml-msg');
    msg.setAttribute('role', 'status');
    msg.setAttribute('aria-live', 'polite');
    if (cfg.msg) { msg.textContent = cfg.msg; announce(cfg.msg); }
    box.appendChild(msg);
    cfg.buttons.forEach(function (b) { box.appendChild(btn(b.label, (b.primary ? 'dml-primary ' : '') + 'dml-wide', b.onClick)); });
    o.step = {
      key: function (e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeOverlay(); if (cfg.onCancel) cfg.onCancel(); return; }
        if (trapTab(e, box)) { e.stopPropagation(); return; }
        e.stopPropagation();
      }
    };
    setTimeout(function () { try { h.focus(); } catch (e) {} }, 0);
  }

  // ---------- 設定・変更・解除 ----------
  function saveNew(pin) {
    if (!set(KEY, pin) || get(KEY) !== pin) return false;
    LEGACY.forEach(function (l) { del(l.key); });
    verifiedLegacy = {};
    return true;
  }
  function doneStep(text) {
    menuStep({ title: 'きろくの あんしょうばんごう', lines: [text], buttons: [{ label: 'とじる', primary: true, onClick: function () { closeOverlay(); } }] });
  }
  function newPinFlow(kind) {
    var first = '';
    function stepA(msgText) {
      askStep({
        title: 'あたらしい あんしょうばんごう', sub: '数字4桁を入れてください', warn: WARN, mode: 'digits',
        onCancel: function () {},
        onValue: function (v) { first = v; stepB(); return true; }
      });
      if (msgText) { var m = cur && cur.box.querySelector('.dml-msg'); if (m) { m.textContent = msgText; announce(msgText); } }
    }
    function stepB() {
      askStep({
        title: 'もういちど 入れてください', sub: '同じ数字4桁を、もう一度入れてください', mode: 'digits',
        onCancel: function () {},
        onValue: function (v) {
          if (v !== first) { stepA('2回が ちがいます。さいしょから 入れてください'); return true; }
          if (!saveNew(v)) {
            menuStep({ title: 'きろくの あんしょうばんごう', lines: ['この端末では保存できませんでした。今までの鍵は そのままです。'], buttons: [{ label: 'とじる', primary: true, onClick: function () { closeOverlay(); } }] });
            return true;
          }
          doneStep(kind === 'change' ? 'きろくの あんしょうばんごうを かえました' : 'きろくの あんしょうばんごうを 設定しました');
          return true;
        }
      });
    }
    stepA();
  }
  function verifyLegacyChain(list, i, then) {
    if (i >= list.length) { then(); return; }
    var l = list[i];
    for (var j = 0; j < i; j++) if (list[j].value === l.value) { verifyLegacyChain(list, i + 1, then); return; }
    if (verifiedLegacy[l.id] === l.value) { verifyLegacyChain(list, i + 1, then); return; }
    askStep({
      title: '今までの ' + l.label, sub: '設定する前に、今までの値を入れてください', mode: l.digits ? 'digits' : 'text',
      onCancel: function () {},
      onValue: function (v) {
        if (v !== l.value) return 'ちがいます';
        verifiedLegacy[l.id] = l.value;
        verifyLegacyChain(list, i + 1, then);
        return true;
      }
    });
  }
  function openSettings() {
    var st = state();
    if (st.s === 'set') {
      askStep({
        title: 'きろくの あんしょうばんごう', sub: 'いまの あんしょうばんごうを 入れてください', mode: 'digits',
        onCancel: function () {},
        onValue: function (v) {
          if (v !== st.pin) return 'あんしょうばんごうが ちがいます';
          menuStep({
            title: 'きろくの あんしょうばんごう', lines: ['いま 鍵が かかっています。'], warn: WARN,
            buttons: [
              { label: '🔁 あんしょうばんごうを かえる', primary: true, onClick: function () { newPinFlow('change'); } },
              { label: '🔓 鍵を はずす', onClick: function () {
                menuStep({
                  title: '鍵を はずしますか？', lines: ['はずすと、だれでも 記録を 開けます。'],
                  buttons: [
                    { label: 'はずす', primary: true, onClick: function () { del(KEY); doneStep('きろくの あんしょうばんごうを はずしました'); } },
                    { label: 'やめる', onClick: function () { closeOverlay(); } }
                  ]
                });
              } },
              { label: 'とじる', onClick: function () { closeOverlay(); } }
            ]
          });
          return true;
        }
      });
      return;
    }
    var lines = ['いまは 鍵が かかっていません。4桁の数字を 設定すると、記録を開く・消す・CSVに保存する・印刷する 前に 数字を聞きます。'];
    if (st.s === 'invalid') lines.unshift('保存されていた値が 4桁の数字ではないため、いまは 鍵なしとして あつかっています。');
    var leg = legacyAll();
    if (leg.length) lines.push('この端末には 今までの鍵(' + leg.map(function (l) { return l.label; }).join('・') + ')が あります。設定するときに、今までの値を 確認します。設定が 終わると、今までの鍵は 使えなくなります。');
    menuStep({
      title: 'きろくの あんしょうばんごう', lines: lines, warn: WARN,
      buttons: [
        { label: '🔐 あんしょうばんごうを 設定する', primary: true, onClick: function () {
          verifyLegacyChain(legacyAll(), 0, function () { newPinFlow('set'); });
        } },
        { label: 'とじる', onClick: function () { closeOverlay(); } }
      ]
    });
  }

  // ---------- 入口の確認 ----------
  // opts: { app, keep, onCancel }。鍵がなければそのまま onOk。解錠中(keep で入った記録画面の中)は聞き直さない。
  function offerMigration(la) {
    menuStep({
      title: '鍵の仕組みが かわりました',
      lines: ['記録の鍵は、端末で共通の「きろくの あんしょうばんごう」(4桁の数字)に かわります。今までの ' + la.label + ' は、設定するまで そのまま使えます。'],
      buttons: [
        { label: 'いま 設定する', primary: true, onClick: function () { openSettings(); } },
        { label: 'あとで', onClick: function () { closeOverlay(); } }
      ]
    });
  }
  function offerDefaultNotice(app) {
    if (!legacyHasDefault(app)) return;
    if (get(NOTICE_PREFIX + app) !== null) return;
    set(NOTICE_PREFIX + app, '1');
    menuStep({
      title: '鍵の仕組みが かわりました',
      lines: ['記録の鍵は、端末で共通の「きろくの あんしょうばんごう」(4桁の数字)に かわりました。必要な場合は 設定してください。'],
      buttons: [
        { label: '設定する', primary: true, onClick: function () { openSettings(); } },
        { label: 'あとで', onClick: function () { closeOverlay(); } }
      ]
    });
  }
  function guard(opts, onOk) {
    opts = opts || {};
    if (unlocked) { onOk(); return; }
    var st = state();
    function ok(la) {
      if (opts.keep) unlocked = true;
      closeOverlay(true);
      onOk();
      if (la) offerMigration(la);
    }
    if (st.s === 'set') {
      askStep({
        title: 'きろくの あんしょうばんごう', sub: '4桁の数字を 入れてください', mode: 'digits',
        onCancel: opts.onCancel,
        onValue: function (v) { if (v !== st.pin) return 'あんしょうばんごうが ちがいます'; ok(null); return true; }
      });
      return;
    }
    var la = opts.app ? legacyActive(opts.app) : null;
    if (la) {
      askStep({
        title: la.label, sub: '今までの値を 入れてください', mode: la.digits ? 'digits' : 'text',
        onCancel: opts.onCancel,
        onValue: function (v) { if (v !== la.value) return 'ちがいます'; verifiedLegacy[la.id] = la.value; ok(la); return true; }
      });
      return;
    }
    onOk();
    if (opts.app && opts.keep) offerDefaultNotice(opts.app);
  }
  function relock() { unlocked = false; }
  // 履歴(戻る/進む)で画面がそのまま復元されると、記録が見えた DOM だけが残り、解錠の旗だけが下りている。
  // 解錠中に離れたページが復元されたら、ページを読み直して番号画面から始める。
  var unlockedAtHide = false;
  global.addEventListener('pagehide', function () { unlockedAtHide = unlocked; relock(); });
  global.addEventListener('pageshow', function (e) {
    if (e && e.persisted && unlockedAtHide) { unlockedAtHide = false; global.location.reload(); }
  });

  global.donomanaRecordLock = {
    KEY: KEY, state: function () { return state().s; }, isLocked: isLocked,
    guard: guard, openSettings: openSettings, relock: relock, isUnlocked: function () { return unlocked; },
    legacyActive: legacyActive, close: function () { closeOverlay(); }
  };
})(window);
