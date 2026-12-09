# Phase 1-A (じこくひょう 使い勝手改善: 入口と言葉) の headless Chromium 自動テスト。
# これは Automated Verification であり、iPad Safari / 読み上げ音声 / 実スイッチの
# 実機確認(Real Device Gate)や User Browser Review の代わりにはならない。
#
# 使い方:
#   python3 tools/timetable-ux-phase1a/phase1a-browser-test.py            # 作業ツリーの timetable-app.html を検査
#   python3 tools/timetable-ux-phase1a/phase1a-browser-test.py --measure <file>  # 指定ファイルの実測のみ(変更前との比較用)
# file:// で読み込む。件数は対象要素から数え、固定値は書かない。
import sys, os, json
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
RESULTS = []

def record(name, ok, detail=""):
    RESULTS.append((name, ok))
    print(("PASS" if ok else "FAIL") + " - " + name + ((" :: " + str(detail)) if detail else ""))

LEVEL_LABELS = {
    "1": "じこくを さがす",
    "2": "つぎに くる のりものを さがす",
    "3": "あるく じかんを たして かんがえる",
    "4": "うんきゅう・おくれの とき",
}

def launch(p):
    # Cloud 環境では事前導入の Chromium を使う(playwright install は実行しない)。無ければ既定の Chromium。
    exe = os.environ.get("PW_CHROMIUM_PATH") or "/opt/pw-browsers/chromium"  # PW_CHROMIUM_PATH > Cloud の既定パス > 既定ブラウザ
    if os.path.exists(exe):
        return p.chromium.launch(executable_path=exe, args=["--no-sandbox"])
    return p.chromium.launch()

def open_page(p, path, scan=False):
    b = launch(p)
    page = b.new_page(viewport={"width": 1024, "height": 1366})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto("file://" + path, timeout=20000)
    page.wait_for_timeout(500)
    return b, page, errors

def scan_labels(page):
    # buildScanItems() が返す対象を、表示用ラベルに直す
    return page.evaluate("""() => buildScanItems().map(el => ({
        tag: el.tagName, cls: el.className.toString(),
        text: (el.innerText || el.value || '').trim().replace(/\\s+/g,' ').slice(0,30),
        visible: el.offsetParent !== null }))""")

def measure(path):
    """変更前後で比較できる実測値を返す(最初の画面→最初の質問までのタップ数、スキャン対象数)。"""
    out = {}
    with sync_playwright() as p:
        b, page, errors = open_page(p, path)
        # 最初の質問が出るまでのタップ数: 'どこへ いく？'側の画面から、ask付き最初のステップの入力パネルが出るまで
        taps = 0
        def tap(sel_js):
            nonlocal taps
            page.evaluate(sel_js)
            taps += 1
        has_virtual_first = page.evaluate("document.getElementById('sec-virtual').classList.contains('active')")
        if not has_virtual_first:
            # 変更前: 最初は『じこくひょうを よもう』なので、バーチャルのタブを押す手間が増える
            tap("document.querySelector(\"[onclick*=\\\"'virtual'\\\"]\").click()")
        # 行き先カード(先頭=がっこう)を押す
        tap("document.querySelector('.scenario-card[data-idx=\"0\"]').click()")
        tap("document.querySelector('#virt-step-a .sim-btn.primary').click()")   # たいけん スタート！
        tap("document.getElementById('btn-next-step').click()")                    # スタート！
        shown = page.evaluate("getComputedStyle(document.getElementById('step-input-panel')).display !== 'none'")
        out["taps_to_first_question"] = taps if shown else None
        out["first_screen_is_virtual"] = has_virtual_first
        b.close()
    with sync_playwright() as p:
        b, page, errors = open_page(p, path)
        page.evaluate("applySwitchScan(true)")
        page.wait_for_timeout(400)
        out["scan_targets_first_screen"] = len(scan_labels(page))
        out["scan_hidden_targets_first_screen"] = sum(1 for t in scan_labels(page) if not t["visible"])
        b.close()
    return out

def run_tests():
    path = os.path.join(ROOT, "timetable-app.html")
    with sync_playwright() as p:
        b, page, errors = open_page(p, path)

        # --- 1. 最初の画面
        record("最初の画面は バーチャル たいけん 側", page.evaluate("document.getElementById('sec-virtual').classList.contains('active')"))
        tabs = page.evaluate("Array.from(document.querySelectorAll('.tab-btn')).map(b=>b.innerText.replace(/\\s+/g,' ').trim())")
        record("タブ順の先頭が バーチャル たいけん", tabs[0].endswith("バーチャル たいけん"), tabs)
        record("タブ名は変更していない(5つ・旧名のまま)", [t.split(' ',1)[-1] for t in tabs] == ["バーチャル たいけん","じこくひょうを よもう","じかんの かんかく","せってい","つかいかた"] or all(any(n in t for t in tabs) for n in ["じこくひょうを よもう","バーチャル たいけん","じかんの かんかく","せってい","つかいかた"]), tabs)
        title = page.evaluate("document.querySelector('#virt-step-a .card-title').innerText")
        record("見出しが「どこへ いく？」", "どこへ いく？" in title, title)
        cards = page.evaluate("Array.from(document.querySelectorAll('#virt-step-a .scenario-card')).map(c=>({vis:c.offsetParent!==null,text:c.innerText.replace(/\\s+/g,' ')}))")
        record("行き先カードが全て表示されている(件数はDOMから数える)", len(cards) > 0 and all(c["vis"] for c in cards), len(cards))
        names = ["がっこう","かいもの","びょういん","えんそく"]
        record("行き先カードに がっこう・かいもの・びょういん・えんそく", all(any(n in c["text"] for c in cards) for n in names))
        frame_vis = page.evaluate("(()=>{const f=document.getElementById('my-outing-frame');return !!f && f.offsetParent!==null})()")
        record("「わたしの おでかけ」の枠が最初の画面にある", frame_vis)
        order_ok = page.evaluate("""(()=>{const t=document.querySelector('#virt-step-a .card-title');
          const c=document.querySelector('#virt-step-a .scenario-card');const f=document.getElementById('my-outing-frame');
          const e=document.getElementById('read-practice-entry');
          const pos=(a,b)=>!!(a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING);
          return pos(t,c)&&pos(c,f)&&pos(f,e)})()""")
        record("順序: 見出し → 行き先カード → 枠 → じこくひょうを よむ れんしゅう 入口", order_ok)
        entry = page.evaluate("document.getElementById('read-practice-entry').innerText")
        record("「じこくひょうを よむ れんしゅう」への入口がある", "じこくひょうを よむ れんしゅう" in entry)

        # --- 枠 未設定/設定済みの切替
        unset = page.evaluate("document.getElementById('my-outing-frame').innerText")
        record("未設定: 「わたしの おでかけ」「せんせいや おうちの ひとと つくる」を表示", "わたしの おでかけ" in unset and "せんせいや おうちの ひとと つくる" in unset, unset)
        record("未設定: 「とじる と きえます」の注意が枠内にある", "つくった おでかけは、この画面を とじる と きえます" in unset)
        page.click("#my-outing-frame")
        page.wait_for_timeout(200)
        panel_vis = page.evaluate("getComputedStyle(document.getElementById('custom-scenario-panel')).display !== 'none' && !!document.getElementById('cf-dest')")
        record("未設定で押すと今のカスタム設定の画面が開く", panel_vis)
        page.fill("#cf-dest", "テストの おでかけ")
        page.evaluate("applyCustomScenario()")
        page.wait_for_timeout(200)
        st = page.evaluate("document.getElementById('my-outing-frame').getAttribute('data-state')")
        txt = page.evaluate("document.getElementById('my-outing-frame').innerText")
        record("設定済み: 枠の表示が切り替わり、行き先の名前が出る", st == "set" and "テストの おでかけ" in txt, txt)
        page.evaluate("document.getElementById('my-outing-frame').click()")
        page.wait_for_timeout(200)
        started = page.evaluate("getComputedStyle(document.getElementById('virt-step-c')).display !== 'none'")
        record("設定済みで枠を押すと そのまま始まる", started)
        page.evaluate("goToStepA()")
        none_persist = page.evaluate("Object.keys(localStorage).concat(Object.keys(sessionStorage)).filter(k=>/outing|custom|scenario/i.test(k)).length === 0")
        record("保存の仕組みを作っていない(storageに おでかけ関連キーなし)", none_persist)

        # --- 画像設定時の写真表示
        page.evaluate("""customScenarioData._form.imgUrl='data:image/gif;base64,R0lGODlhAQABAAAAACw=';renderMyOutingFrame()""")
        has_photo = page.evaluate("!!document.querySelector('#my-outing-frame img.mo-photo')")
        record("設定済み: 写真があれば写真を表示", has_photo)
        b.close()

        # --- 2. 入口から じこくひょうを よもう / 初期問題
        b, page, errors = open_page(p, path)
        page.click("#btn-read-practice")
        page.wait_for_timeout(200)
        on_tt = page.evaluate("document.getElementById('sec-timetable').classList.contains('active')")
        record("入口ボタンで じこくひょうを よもう が開く", on_tt)
        mt = page.evaluate("document.getElementById('mission-text').innerText")
        record("開いた時点でレベル1の問題が出ている", "レベルを えらぶと" not in mt and "さがして タップ" in mt, mt)
        lv1_active = page.evaluate("document.querySelector('[data-level=\"1\"]').classList.contains('active')")
        record("レベル1が選択済み表示と一致", lv1_active)
        n_missions = page.evaluate("document.querySelectorAll('#mission-text').length")
        feedback_empty = page.evaluate("document.getElementById('mission-feedback').textContent === ''")
        record("問題が二重に出ていない(mission-textは1つ・採点は未回答)", n_missions == 1 and feedback_empty)

        # --- レベルボタンの言葉
        labels = page.evaluate("Array.from(document.querySelectorAll('[data-level]')).filter(b=>b.dataset.level!=='free').map(b=>({lv:b.dataset.level,name:b.querySelector('.lv-name').innerText.replace(/\\s+/g,' ')}))")
        ok = all(LEVEL_LABELS[l["lv"]] in l["name"] for l in labels) and len(labels) == len(LEVEL_LABELS)
        record("レベルボタンの言葉が確定文案どおり", ok, labels)
        guide = page.evaluate("document.querySelector('#sec-timetable .step-guide').innerText.replace(/\\s+/g,' ')")
        record("手順表示が「1 することを えらぶ」", "することを えらぶ" in guide and "レベルを えらぶ" not in guide, guide)
        quiz_labels = page.evaluate("Array.from(document.querySelectorAll('[data-quiz-level]')).map(b=>b.querySelector('.lv-name').innerText.replace(/\\s+/g,' '))")
        record("「じかんの かんかく」側のレベルボタンは変更していない", any("じこくを よむ" in q for q in quiz_labels) and any("ちえん・りんじ" in q for q in quiz_labels), quiz_labels)

        # --- 各レベルで出る問題の種類と言葉の対応
        def level_text(lv, route="bus", tries=40):
            seen = []
            for _ in range(tries):
                page.evaluate(f"currentTTLevel={lv};missionState.score=0;missionState.total=0;newMission({{silent:true}})")
                seen.append(page.evaluate("document.getElementById('mission-text').innerText"))
            return seen
        page.evaluate("showRoute('train')")
        l1 = level_text(1); l2 = level_text(2); l3 = level_text(3); l4 = level_text(4)
        record("レベル1「じこくを さがす」: 指定の じこく を探す問題", all("さがして タップ" in t for t in l1))
        record("レベル2「つぎに くる のりもの」: 電車でも のりもの の問題(次に来る でんしゃ)", all("つぎに くる" in t for t in l2))
        record("レベル3「あるく じかんを たして」: 歩く時間の問題", all("あるいて" in t and "ぷん" in t for t in l3))
        record("レベル4「うんきゅう・おくれ」: うんきゅう か おくれ の問題", all(("うんきゅう" in t) or ("おくれ" in t) for t in l4) and any("うんきゅう" in t for t in l4) and any("おくれ" in t for t in l4))
        b.close()

        # --- 3. スキャン対象
        b, page, errors = open_page(p, path)
        page.evaluate("applySwitchScan(true)")
        page.wait_for_timeout(500)
        items = scan_labels(page)
        record("スキャン対象に 表示されていない要素が無い", all(i["visible"] for i in items), [i["text"] for i in items if not i["visible"]])
        tab_items = [i for i in items if "tab-btn" in i["cls"]]
        visible_tabs = page.evaluate("Array.from(document.querySelectorAll('.tab-btn')).filter(b=>b.offsetParent!==null).length")
        record("スキャン対象のタブ数 = 見えているタブ数(せってい タブが残っていない)", len(tab_items) == visible_tabs, f"{len(tab_items)} vs {visible_tabs}")
        record("「せってい」タブは(共通パネルの設定プロキシで)非表示でスキャン対象外", not any("せってい" in i["text"] for i in tab_items))
        scan_cards = [i for i in items if "scenario-card" in i["cls"]]
        dom_cards = page.evaluate("Array.from(document.querySelectorAll('#virt-step-a .scenario-card')).filter(c=>c.offsetParent!==null).length")
        record("行き先カードが全てスキャン対象(件数はDOMから数える)", dom_cards > 0 and len(scan_cards) == dom_cards, f"{len(scan_cards)} vs {dom_cards}")
        record("「わたしの おでかけ」の枠がスキャン対象", any("わたしの おでかけ" in i["text"] for i in items))
        # 既存の対象が落ちていない: 各セクションで 既存セレクタの可視要素が全て含まれる
        def missing(page):
            return page.evaluate("""() => {
              const got = new Set(buildScanItems());
              const sec = document.querySelector('.section.active');
              const exp = Array.from(sec.querySelectorAll('button, .time-chip, .quiz-opt, select')).filter(isScanVisible);
              return exp.filter(e => !got.has(e)).length;
            }""")
        record("第一画面: 既存セレクタの可視要素がスキャン対象から落ちていない", missing(page) == 0)
        page.evaluate("switchTab('timetable', document.querySelector(\"[onclick*=\\\"'timetable'\\\"]\"))")
        page.wait_for_timeout(300)
        it = scan_labels(page)
        has_levels = page.evaluate("document.querySelectorAll('#sec-timetable [data-level]').length")
        got_levels = sum(1 for i in it if "level-btn" in i["cls"])
        has_chips = page.evaluate("Array.from(document.querySelectorAll('#sec-timetable .time-chip')).filter(c=>c.offsetParent!==null).length")
        got_chips = sum(1 for i in it if "time-chip" in i["cls"])
        record("じこくひょう側: レベルボタン・のりもの・時刻チップが対象に残る(件数はDOMから数える)",
               got_levels == has_levels and got_chips == has_chips and any("バス" in i["text"] for i in it) and any("でんしゃ" in i["text"] for i in it) and missing(page) == 0,
               f"levels {got_levels}/{has_levels} chips {got_chips}/{has_chips}")
        page.evaluate("showRoute('train')")
        page.wait_for_timeout(200)
        record("でんしゃ表示でも既存の対象が落ちていない", missing(page) == 0)
        # 入口経由の切替後も scan が動く(例外が無い)
        record("ページエラーが出ていない", len(errors) == 0, errors)
        b.close()

    # --- 4. タップ数(別の playwright コンテキストで実測)
    m = measure(path)
    record("アプリを開いてから最初の質問まで 3タップ以下(調査時の3タップ以下)", m["taps_to_first_question"] is not None and m["taps_to_first_question"] <= 3, m)

    failed = [n for n, ok in RESULTS if not ok]
    print(f"\n{len(RESULTS)-len(failed)} / {len(RESULTS)} passed")
    return 1 if failed else 0

if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "--measure":
        print(json.dumps(measure(os.path.abspath(sys.argv[2])), ensure_ascii=False))
        sys.exit(0)
    sys.exit(run_tests())
