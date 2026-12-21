# Real-browser (Playwright/Chromium) regression test for time-timer.html:
# 終了音の音量・音の選択と試聴の一本化・「おとをならす」の保存・ロック時の走査/Tab遮断。
# (Phase: タイムタイマー 音量と音選択の改善)
#
# これは Automated Verification のみです。iPad Safari 実機・実際の音量/聞こえ・スイッチ実機の確認の代わりにはなりません。
# AudioContext の接続グラフ(connect / start)を観測し、音が master gain -> DynamicsCompressor -> destination を
# 通ることと、どのプリセットが鳴ったか(発振器の type と最初の周波数)を判定します。実際の音声出力は聞きません。
# 期待値はソースから導出します: 倍率はページ内の VOLUME_LEVELS、教材総数は apps-data.json から数えます。
#
# 前提は tools/BROWSER-TESTS.md のとおり(Python 版 Playwright 1.63.0)。リポジトリ直下を配る静的サーバーが必要:
#   python3 -m http.server 8935 --bind 127.0.0.1
#   python3 tools/time-timer-sound/time-timer-sound-test.py [BASE_URL] [リポジトリ直下のパス]
# 例: python3 tools/time-timer-sound/time-timer-sound-test.py http://127.0.0.1:8935/ .
import base64, json, math, os, struct, sys, io, wave
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8935/"
ROOT = sys.argv[2] if len(sys.argv) > 2 else "."
URL = BASE.rstrip("/") + "/time-timer.html"
RESULTS = []

DESC_APPROVED = "ベル・チャイム・ファンファーレ・やさしい音・アラームの5種類から選択でき、音のおおきさも3段階で選べます。自分や先生の声を10秒以内で録音し終了音として設定可能。録音データはブラウザに保存"
PRESET_SIG = {  # (oscillator type, first frequency) -> preset id
    ("sine", 880): "bell", ("triangle", 523): "chime", ("sawtooth", 523): "fanfare",
    ("sine", 392): "soft", ("square", 880): "alarm",
}
SOUND_LABELS = {"bell": "ベル", "chime": "チャイム", "fanfare": "ファンファーレ", "soft": "やさしい音", "alarm": "アラーム"}

SPY = """
(() => {
  window.__edges = new Map(); window.__starts = [];
  const oc = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (d, ...r) {
    if (d instanceof AudioNode) { if (!__edges.has(this)) __edges.set(this, []); __edges.get(this).push(d); }
    return oc.call(this, d, ...r);
  };
  function path(n, seen) {
    if (n instanceof AudioDestinationNode) return [n];
    seen = seen || new Set(); if (seen.has(n)) return null; seen.add(n);
    for (const d of (__edges.get(n) || [])) { const p = path(d, seen); if (p) return [n].concat(p); }
    return null;
  }
  // AudioBufferSourceNode は start を自前で持つため、発振器(AudioScheduledSourceNode)と両方に差し込む
  function wrap(proto) {
    const os = proto.start;
    proto.start = function (...a) {
      const p = path(this);
      __starts.push({ kind: this.constructor.name, type: this.type || null,
        freq: this.frequency ? Math.round(this.frequency.value) : null,
        path: p ? p.slice(1).map(n => ({ n: n.constructor.name, g: (n instanceof GainNode) ? n.gain.value : null })) : null });
      return os.apply(this, a);
    };
  }
  wrap(AudioScheduledSourceNode.prototype); wrap(AudioBufferSourceNode.prototype);
})();
"""

def record(name, ok, detail=""):
    RESULTS.append((name, ok))
    print(("PASS" if ok else "FAIL") + " - " + name + ((" :: " + detail) if detail else ""))

def wav_dataurl():
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000)
        w.writeframes(b"".join(struct.pack("<h", int(8000 * math.sin(2 * math.pi * 440 * i / 8000))) for i in range(1600)))
    return "data:audio/wav;base64," + base64.b64encode(buf.getvalue()).decode()

def new_page(browser, storage=None):
    ctx = browser.new_context(viewport={"width": 1280, "height": 900})
    ctx.add_init_script(SPY)
    if storage:
        ctx.add_init_script("(() => { if (!sessionStorage.__seeded) { sessionStorage.__seeded = '1'; const o = %s; for (const k in o) localStorage.setItem(k, o[k]); } })();" % json.dumps(storage))
    pg = ctx.new_page()
    pg.goto(URL, timeout=20000)
    pg.wait_for_timeout(400)
    return pg

def open_settings(pg):
    if not pg.evaluate("document.getElementById('settingsPanel').classList.contains('open')"):
        pg.evaluate("document.getElementById('settingsToggle').click()")

def clear_starts(pg): pg.evaluate("__starts.length = 0")
def starts(pg): return pg.evaluate("__starts")

def preset_of(sts):
    ids = {PRESET_SIG.get((s["type"], s["freq"])) for s in sts if s["kind"] == "OscillatorNode"}
    ids.discard(None)
    return ids

def master_ok(sts, expected):
    """全音源が、共通の GainNode(master) -> DynamicsCompressorNode -> destination を通り、master の値が expected か"""
    if not sts: return False, "no sources"
    masters = set()
    for s in sts:
        p = s["path"]
        if not p or len(p) < 3: return False, "path=%s" % p
        if p[-1]["n"] != "AudioDestinationNode" or p[-2]["n"] != "DynamicsCompressorNode" or p[-3]["n"] != "GainNode":
            return False, "path=%s" % [x["n"] for x in p]
        masters.add(p[-3]["g"])
    return len(masters) == 1 and abs(next(iter(masters)) - expected) < 1e-6, "master gains=%s expected=%s" % (sorted(masters), expected)

def levels(pg):
    """ページ内の VOLUME_LEVELS を読む。無ければ全値 NaN(各項目が個別に失敗する)"""
    from collections import defaultdict
    v = pg.evaluate("typeof VOLUME_LEVELS === 'undefined' ? null : VOLUME_LEVELS")
    d = defaultdict(lambda: float("nan")); d.update(v or {})
    return d

def test_sound_select(b):
    print("\n=== 音の選択と試聴の一本化 ===")
    pg = new_page(b); open_settings(pg)
    n_prev = pg.evaluate("document.querySelectorAll('.sound-preview-btn').length")
    record("入れ子の試聴ボタン(.sound-preview-btn)が無い", n_prev == 0, "count=%d" % n_prev)
    css = pg.evaluate("[...document.styleSheets].flatMap(s=>[...s.cssRules]).some(r=>(r.selectorText||'').includes('sound-preview-btn'))")
    record("使われなくなったCSS(.sound-preview-btn)が無い", not css)
    ok_all = True; detail = []
    for sid, label in SOUND_LABELS.items():
        pg.reload(); pg.wait_for_timeout(300); open_settings(pg); clear_starts(pg)
        pg.evaluate("l => [...document.querySelectorAll('.sound-btn')].find(b=>b.getAttribute('aria-label')===l).click()", label)
        pg.wait_for_timeout(100)
        saved = pg.evaluate("localStorage.getItem('tt_sound')")
        pv = preset_of(starts(pg))
        pressed = pg.evaluate("[...document.querySelectorAll('.sound-btn')].filter(b=>b.getAttribute('aria-pressed')==='true'&&b.classList.contains('active')).map(b=>b.getAttribute('aria-label'))")
        clear_starts(pg)
        pg.evaluate("playFinishSound()")
        fin = preset_of(starts(pg))
        good = saved == sid and pv == {sid} and fin == {sid} and pressed == [label]
        ok_all &= good
        detail.append("%s:saved=%s preview=%s finish=%s pressed=%s" % (sid, saved, sorted(pv), sorted(fin), pressed))
    record("音のボタンで tt_sound が変わり、その音の試聴が鳴り、終了時も同じ音が鳴る(5種)", ok_all, " | ".join(detail) if not ok_all else "")
    txt = pg.evaluate("document.body.innerText.includes('おとを えらぶと、その おとが なります')")
    record("「おとを えらぶと、その おとが なります」が表示される", txt)

def test_volume(b):
    print("\n=== 音量 ===")
    pg = new_page(b); open_settings(pg)
    lv = levels(pg)
    record("VOLUME_LEVELS が small=1.0 / normal>small / large>normal", lv["small"] == 1.0 and lv["normal"] > lv["small"] and lv["large"] > lv["normal"], str(dict(lv)))
    default = pg.evaluate("localStorage.getItem('tt_volume')")
    clear_starts(pg); pg.evaluate("playFinishSound()")
    ok, d = master_ok(starts(pg), lv["normal"])
    record("保存がないとき normal(既定)で、master gain=VOLUME_LEVELS.normal・コンプレッサ経由", ok, d)
    for key, label in (("small", "ちいさい"), ("normal", "ふつう"), ("large", "おおきい")):
        clear_starts(pg)
        pg.evaluate("l => [...document.querySelectorAll('.vol-btn')].find(b=>b.textContent.trim()===l)?.click()", label)
        pg.wait_for_timeout(100)
        sts = starts(pg)
        ok, d = master_ok(sts, lv[key])
        sv = pg.evaluate("localStorage.getItem('tt_volume')")
        pressed = pg.evaluate("[...document.querySelectorAll('.vol-btn')].filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.textContent.trim())")
        record("音量[%s]: master=%s・保存=%s・選択中表示・その場で試聴が鳴る" % (label, lv[key], key),
               ok and sv == key and pressed == [label] and len(preset_of(sts)) == 1, "%s saved=%s pressed=%s" % (d, sv, pressed))
    pg.evaluate("[...document.querySelectorAll('.vol-btn')].find(b=>b.textContent.trim()==='おおきい')?.click()")
    pg.reload(); pg.wait_for_timeout(300); open_settings(pg)
    clear_starts(pg); pg.evaluate("playFinishSound()")
    ok, d = master_ok(starts(pg), lv["large"])
    record("開き直しても音量が保たれる(large)", ok, d)
    pg2 = new_page(b, {"tt_volume": "bogus"})
    pg2.evaluate("playFinishSound()")
    ok, d = master_ok(starts(pg2), levels(pg2)["normal"])
    record("不正な保存値のときは normal になる", ok, d)

def test_sound_enabled(b):
    print("\n=== おとをならす ===")
    pg = new_page(b); open_settings(pg)
    pg.evaluate("const c=document.getElementById('soundEnabled');c.checked=false;c.dispatchEvent(new Event('change',{bubbles:true}))")
    pg.reload(); pg.wait_for_timeout(300); open_settings(pg)
    off = pg.evaluate("document.getElementById('soundEnabled').checked") is False
    record("「おとをならす」オフが開き直しても保たれる", off, "saved=%s" % pg.evaluate("localStorage.getItem('tt_sound_enabled')"))
    clear_starts(pg); pg.evaluate("playFinishSound()")
    record("オフのとき終了音は鳴らない", len(starts(pg)) == 0, "starts=%d" % len(starts(pg)))
    clear_starts(pg)
    pg.evaluate("[...document.querySelectorAll('.sound-btn')].find(b=>b.getAttribute('aria-label')==='チャイム').click()")
    pg.wait_for_timeout(100)
    record("オフでも、音を選んだときの試聴は鳴る", preset_of(starts(pg)) == {"chime"}, str(sorted(preset_of(starts(pg)))))
    clear_starts(pg)
    pg.evaluate("[...document.querySelectorAll('.vol-btn')].find(b=>b.textContent.trim()==='おおきい')?.click()")
    record("オフでも、音量を変えたときの試聴は鳴る", len(preset_of(starts(pg))) == 1)
    pg.evaluate("const c=document.getElementById('soundEnabled');c.checked=true;c.dispatchEvent(new Event('change',{bubbles:true}))")
    pg.reload(); pg.wait_for_timeout(300)
    record("オンに戻すとオンが保たれる", pg.evaluate("document.getElementById('soundEnabled').checked") is True)
    pg3 = new_page(b)
    record("保存がないとき「おとをならす」はオン", pg3.evaluate("document.getElementById('soundEnabled').checked") is True)

def test_resume(b):
    print("\n=== AudioContext の再開 ===")
    pg = new_page(b); open_settings(pg)
    pg.evaluate("""() => { getAudioCtx(); window.__resumes = 0;
      Object.defineProperty(audioCtx, 'state', { get: () => 'suspended', configurable: true });
      const r = audioCtx.resume.bind(audioCtx); audioCtx.resume = () => { __resumes++; return r(); }; }""")
    clear_starts(pg)
    pg.evaluate("playFinishSound()")
    r1 = pg.evaluate("__resumes")
    pg.evaluate("[...document.querySelectorAll('.sound-btn')].find(b=>b.getAttribute('aria-label')==='ベル').click()")
    r2 = pg.evaluate("__resumes")
    record("suspended のとき、終了音・試聴のどちらも resume を通る", r1 >= 1 and r2 > r1, "finish=%d preview=%d" % (r1, r2))

def seed_recording():
    return {"tt_recordings": json.dumps([{"id": "rec_1", "name": "こえ 1", "dataUrl": wav_dataurl(), "active": True}]), "tt_sound": "custom"}

def test_recording(b):
    print("\n=== 録音 ===")
    pg = new_page(b, seed_recording()); open_settings(pg)
    lv = levels(pg)
    pg.evaluate("[...document.querySelectorAll('.vol-btn')].find(b=>b.textContent.trim()==='おおきい')?.click()")
    clear_starts(pg); pg.evaluate("playFinishSound()"); pg.wait_for_timeout(600)
    sts = [s for s in starts(pg) if s["kind"] == "AudioBufferSourceNode"]
    ok, d = master_ok(sts, lv["large"])
    record("録音の終了音再生が master gain(コンプレッサ経由)を通る", ok, d)
    clear_starts(pg); pg.evaluate("previewRecording('rec_1')"); pg.wait_for_timeout(600)
    sts = [s for s in starts(pg) if s["kind"] == "AudioBufferSourceNode"]
    ok, d = master_ok(sts, lv["large"])
    record("録音の試聴(▶)が master gain(コンプレッサ経由)を通る", ok, d)
    pg2 = new_page(b, {"tt_sound": "custom"})
    clear_starts(pg2); pg2.evaluate("playFinishSound()")
    record("録音がないときの代替は従来どおりベル", preset_of(starts(pg2)) == {"bell"}, str(sorted(preset_of(starts(pg2)))))
    # フォールバック(HTMLAudioElement)の volume = min(倍率, 1.0)
    pg3 = new_page(b, seed_recording()); open_settings(pg3)
    pg3.evaluate("void (decodeRecording = () => Promise.reject(new Error('forced')))")
    pg3.evaluate("void (window.__vol = null, window.Audio = function(){ const o = { volume: 1, play(){ window.__vol = o.volume; return Promise.resolve(); } }; return o; })")
    pg3.evaluate("[...document.querySelectorAll('.vol-btn')].find(b=>b.textContent.trim()==='おおきい')?.click()")
    pg3.evaluate("playFinishSound()"); pg3.wait_for_timeout(300)
    v = pg3.evaluate("__vol")
    record("録音のフォールバック再生の volume は倍率と1.0の小さい方", v == min(lv["large"], 1.0), "volume=%s" % v)

def pin_lock(pg):
    pg.evaluate("localStorage.setItem('tt_pin','1234')")
    pg.reload(); pg.wait_for_timeout(300); open_settings(pg)
    pg.evaluate("document.getElementById('lockToggleBtn').click()")
    pg.evaluate("[...document.querySelectorAll('#lockActionModal .btn-modal.primary')][0].click()")
    pg.wait_for_timeout(100)

def test_lock(b):
    print("\n=== ロック中の走査・Tab 遮断 ===")
    pg = new_page(b); pin_lock(pg)
    record("ロック状態になっている", pg.evaluate("isLocked") is True)
    n_adult = pg.evaluate("buildScanItems().filter(e=>e.closest('.settings-adult-area')).length")
    total = pg.evaluate("buildScanItems().length")
    record("ロック中はスキャン候補におとな向けエリアの操作が含まれない", n_adult == 0, "adult=%d total=%d" % (n_adult, total))
    ids = pg.evaluate("buildScanItems().map(e=>e.id)")
    record("ロック中も #settingsToggle 以外の外側の候補(#lockToggleBtn)は残る", "lockToggleBtn" in ids, str(ids[:12]))
    before = pg.evaluate("localStorage.getItem('tt_sound')")
    cands = pg.evaluate("buildScanItems().filter(e=>e.classList.contains('sound-btn')||e.classList.contains('vol-btn')).length")
    pg.evaluate("buildScanItems().forEach(e=>{ if(e.classList.contains('sound-btn')) e.click(); })")
    record("走査の決定で tt_sound が変わらない(音のボタンは候補に無い)", pg.evaluate("localStorage.getItem('tt_sound')") == before and cands == 0, "before=%s sound/vol candidates=%d" % (before, cands))
    pg.evaluate("document.activeElement && document.activeElement.blur()")
    reached = False
    for i in range(120):
        pg.keyboard.press("Tab")
        if pg.evaluate("!!document.activeElement.closest('.settings-adult-area')"): reached = True; break
    record("ロック中は Tab でもおとな向けエリアに到達しない", not reached, "120 Tab 押下")
    opens = pg.evaluate("document.getElementById('settingsPanel').classList.contains('open')")
    record("ロック中も設定パネルは開いたまま・開閉できる", opens)
    # 解除モーダル: 走査候補はキーパッドのみ、走査の決定で解除できる
    pg.evaluate("document.getElementById('lockToggleBtn').click()"); pg.wait_for_timeout(100)
    cand = pg.evaluate("buildScanItems().map(e=>e.closest('#unlockModal')?'unlock':'other')")
    record("ロック解除モーダルを開くと走査候補は解除モーダル内だけ(キーパッド含む)", len(cand) > 10 and set(cand) == {"unlock"}, "n=%d" % len(cand))
    for d in "1234":
        pg.evaluate("d => buildScanItems().find(e=>e.closest('#unlockKeypad') && e.textContent.trim()===d).click()", d)
    pg.wait_for_timeout(200)
    record("走査の決定(キーパッド)で解除できる", pg.evaluate("isLocked") is False)
    inert = pg.evaluate("document.querySelector('.settings-adult-area').inert")
    n_adult2 = pg.evaluate("buildScanItems().filter(e=>e.closest('.settings-adult-area')).length")
    record("解除すると inert が外れ、おとな向けエリアの候補が戻る", inert is False and n_adult2 > 0, "inert=%s adult=%d" % (inert, n_adult2))
    pg.reload(); pg.wait_for_timeout(300); open_settings(pg)
    pg.evaluate("document.getElementById('lockToggleBtn').click()")
    pg.evaluate("[...document.querySelectorAll('#lockActionModal .btn-modal.primary')][0].click()")
    record("ロック中は .settings-adult-area に inert が付く", pg.evaluate("document.querySelector('.settings-adult-area').inert") is True)

def test_target_size(b):
    print("\n=== タップ領域と scannable ===")
    pg = new_page(b); open_settings(pg)
    r = pg.evaluate("""() => [...document.querySelectorAll('.sound-btn,.vol-btn')].map(e => { const b = e.getBoundingClientRect(); return { cls: e.className, w: b.width, h: b.height }; })""")
    small = [x for x in r if x["w"] < 44 or x["h"] < 44]
    record("音のボタン・音量のボタンが44px以上", len(r) >= 9 and not small, "n=%d small=%s" % (len(r), small))
    sc = pg.evaluate("[...document.querySelectorAll('.sound-btn,.vol-btn')].every(e=>e.classList.contains('scannable'))")
    inscan = pg.evaluate("document.querySelectorAll('.vol-btn').length === 3 && [...document.querySelectorAll('.vol-btn,.sound-btn')].every(e=>buildScanItems().includes(e))")
    record("音のボタン・音量のボタンが scannable で、ロックなしなら走査候補に入る", sc and inscan)
    al = pg.evaluate("[...document.querySelectorAll('.vol-btn')].map(e=>e.getAttribute('aria-pressed'))")
    record("音量のボタンに aria-pressed がある", al.count("true") == 1 and al.count("false") == 2, str(al))

def test_desc():
    print("\n=== apps-data.json と詳細ページ ===")
    data = json.load(open(os.path.join(ROOT, "apps-data.json"), encoding="utf-8"))
    apps = data if isinstance(data, list) else data.get("apps", data)
    app = next(a for a in apps if a.get("filename") == "time-timer" or a.get("id") == "time-timer")
    feats = [f for f in app["features"] if f["title"] == "終了音プリセット＋録音"]
    record("apps-data.json の該当 desc が承認文案と一致(1件)", len(feats) == 1 and feats[0]["desc"] == DESC_APPROVED, feats[0]["desc"] if feats else "no feature")
    page = open(os.path.join(ROOT, "app-details", "time-timer-detail.html"), encoding="utf-8").read()
    record("生成された詳細ページに承認文案が出る", DESC_APPROVED in page)
    n = len(apps)
    record("教材総数を apps-data.json から数えられる(参考)", n > 0, "apps=%d" % n)

with sync_playwright() as p:
    kw = {}
    if os.environ.get("PW_CHROMIUM_PATH"): kw["executable_path"] = os.environ["PW_CHROMIUM_PATH"]
    br = p.chromium.launch(**kw)
    for t in (test_sound_select, test_volume, test_sound_enabled, test_resume, test_recording, test_lock, test_target_size):
        try: t(br)
        except Exception as e: record(t.__name__ + " (例外)", False, repr(e)[:300])
    br.close()
try: test_desc()
except Exception as e: record("test_desc (例外)", False, repr(e)[:300])
ok = sum(1 for _, o in RESULTS if o)
print("\n%d/%d checks passed" % (ok, len(RESULTS)))
sys.exit(0 if ok == len(RESULTS) else 1)
