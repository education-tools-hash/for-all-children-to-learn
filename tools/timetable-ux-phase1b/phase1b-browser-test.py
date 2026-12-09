# Phase 1-B (じこくひょう 使い勝手改善: 手がかり) の headless Chromium 自動テスト。
# これは Automated Verification であり、iPad Safari / 読み上げ音声 / 実スイッチの
# 実機確認(Real Device Gate)や User Browser Review の代わりにはならない。
#
# 使い方:
#   python3 tools/timetable-ux-phase1b/phase1b-browser-test.py
# file:// で読み込む。期待値は、仕様の表と、画面・データ(TIMETABLE・missionState)から導く。件数の固定値は書かない。
#
# 確認すること:
#   A. 段階ヒント(時刻表の問題)  全レベル・バス/でんしゃ。1・2・3回目が表のとおり、方向が正解との位置関係と合う、
#      3回目に正解の段だけが光り(答えのセルは光らない)、新しい問題で回数が数え直し、正解数・回答数の数え方は不変
#   B. 読み上げ  読み上げオンなら、表示したヒントの文がそのまま1回だけ読み上げに渡る。オフなら渡らない
#   C. バーチャルたいけん  答える前に計算ヒントが見えず、1回目で方向、2回目で計算ヒント
#   D. 「いまの じかんを つかう」  時刻を固定し、プルダウンの値・「いまは」表示・検索結果を確認
import sys, os, json
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PATH = os.path.join(ROOT, "timetable-app.html")
RESULTS = []

def record(name, ok, detail=""):
    RESULTS.append((name, bool(ok)))
    print(("PASS" if ok else "FAIL") + " - " + name + ((" :: " + str(detail)) if detail else ""))

def launch(p):
    exe = os.environ.get("PW_CHROMIUM_PATH") or "/opt/pw-browsers/chromium"  # PW_CHROMIUM_PATH > Cloud の既定パス > 既定ブラウザ
    if os.path.exists(exe):
        return p.chromium.launch(executable_path=exe, args=["--no-sandbox"])
    return p.chromium.launch()

def open_page(p, clock=None, tts=False):
    b = launch(p)
    ctx = b.new_context(viewport={"width": 1024, "height": 1366})
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    if clock:
        page.clock.install(time=clock)
    # 読み上げは、渡された文を記録するだけの差し替え(実音声ではない)
    page.add_init_script("window.__spoken=[];")
    page.goto("file://" + PATH, timeout=20000)
    page.wait_for_timeout(400)
    page.evaluate("window.speak = function(t){ window.__spoken.push(t); }")
    if tts:
        page.evaluate("localStorage.setItem('donomana-a11y-sr','1')")
    return b, page, errors

def go_timetable_tab(page):
    page.evaluate("document.querySelector(\"[onclick*=\\\"'timetable'\\\"]\").click()")

def pick_level(page, lv, route):
    page.evaluate("showRoute(%s)" % json.dumps(route))
    page.evaluate("document.querySelector('[data-level=\"%d\"]').click()" % lv)

def new_mission_until(page, pred_js, tries=200):
    """条件(JS式)を満たす問題が出るまで出し直す。出題ロジックは変えない。"""
    for _ in range(tries):
        if page.evaluate("(()=>{ return (%s); })()" % pred_js):
            return True
        page.evaluate("newMission({silent:true})")
    return False

def tt_data(page, route):
    return page.evaluate("TIMETABLE[%s].data" % json.dumps(route))

def click_chip(page, h, m):
    """時刻表(バス=表 / でんしゃ=電光掲示板)のセルを実際にクリックする。"""
    return page.evaluate("""([h,m]) => {
      const sel = currentRoute === 'train' ? '#denkoboard-body > div[data-hour="'+h+'"] button' : '#timetable-body tr[data-hour="'+h+'"] .time-chip';
      const el = Array.from(document.querySelectorAll(sel)).find(c => parseInt(c.textContent,10) === m);
      if(!el) return false; el.click(); return true;
    }""", [h, m])

def fb_text(page):
    return page.evaluate("document.getElementById('mission-feedback').textContent")

def glow_state(page):
    return page.evaluate("""() => {
      const g = Array.from(document.querySelectorAll('.hint-row-glow'));
      return { n: g.length, hours: g.map(e => e.dataset.hour),
               onRow: g.every(e => e.matches('tr, #denkoboard-body > div')),
               chipGlow: document.querySelectorAll('.time-chip.hint-row-glow, #denkoboard-body button.hint-row-glow, .hint-row-glow .hint-row-glow').length };
    }""")

def chip_style(page, h, m):
    return page.evaluate("""([h,m]) => {
      const sel = currentRoute === 'train' ? '#denkoboard-body > div[data-hour="'+h+'"] button' : '#timetable-body tr[data-hour="'+h+'"] .time-chip';
      const el = Array.from(document.querySelectorAll(sel)).find(c => parseInt(c.textContent,10) === m);
      const s = getComputedStyle(el); return [s.backgroundColor, s.boxShadow, s.outlineStyle, s.borderColor].join('|');
    }""", [h, m])

def counts(page):
    return page.evaluate("[missionState.score, missionState.total, missionState.wrongCount]")

# ---- 仕様の表(レベル別・n回目)から期待文を作る。「いまのヒント」は画面の missionState.hint から取る ----
def expected_hint(level, n, mtype, ans, wrong, now_hint, hrow_wrong_same):
    stage = min(n, 3)
    later = (ans[0]*60+ans[1]) > (wrong[0]*60+wrong[1]) if wrong else None
    dir_time = ("もっと あとの じかんだよ" if later else "もっと まえの じかんだよ") if wrong else None
    dir_row = ("もっと したの だんだよ" if ans[0] > wrong[0] else "もっと うえの だんだよ") if wrong else None
    note = " ひかっている だんを みてみよう！"
    if level == 1:
        return [("おなじ だんの なかだよ。" + dir_time) if hrow_wrong_same else dir_row, now_hint, now_hint + note][stage-1], stage == 3
    if level == 2:
        return [dir_time, now_hint, now_hint + note][stage-1], stage == 3
    if level == 3:
        return [dir_time, "あるく じかんを たしたかな？", now_hint][stage-1], False
    if level == 4 and mtype == "choice":
        return ("おくれると あとの じかんに なるよ" if stage == 1 else now_hint), False
    return [dir_time, now_hint, now_hint + note][stage-1], stage == 3

def run_tests():
    with sync_playwright() as p:
        # ============ A. 段階ヒント(全レベル・バス/でんしゃ) ============
        b, page, errors = open_page(p)
        go_timetable_tab(page)
        dir_seen = {"before": 0, "after": 0, "same_row": 0}
        kinds = []
        for route in ("bus", "train"):
            data = tt_data(page, route)
            for level in (1, 2, 3, 4):
                variants = [("chip", "missionState.type==='chip' && !missionState.cancelled")]
                if level == 4:
                    variants = [("cancel", "missionState.type==='chip' && !!missionState.cancelled"), ("choice", "missionState.type==='choice'")]
                for vname, pred in variants:
                    tag = "%s レベル%d%s" % ("バス" if route == "bus" else "でんしゃ", level, ("・" + ("うんきゅう" if vname == "cancel" else "おくれ(4択)")) if level == 4 else "")
                    pick_level(page, level, route)
                    got = new_mission_until(page, pred)
                    record(tag + ": 条件の問題を出せた", got)
                    if not got:
                        continue
                    for case in (["before", "after", "same_row"] if vname != "choice" else ["choice"]):
                        # 出題を揃え直し、正解より前/後/同じ段のセルを、時刻表データから選ぶ
                        ans = page.evaluate("missionState.answer ? [missionState.answer.h, missionState.answer.m] : null")
                        wrong = None
                        flat = [(r["hour"], m) for r in data for m in r["mins"]]
                        cancelled = page.evaluate("missionState.cancelled ? [missionState.cancelled.h, missionState.cancelled.m] : null")
                        cands = [c for c in flat if list(c) != ans and list(c) != cancelled]
                        if case == "before":
                            c = [x for x in cands if x[0]*60+x[1] < ans[0]*60+ans[1]]
                        elif case == "after":
                            c = [x for x in cands if x[0]*60+x[1] > ans[0]*60+ans[1]]
                        elif case == "same_row":
                            c = [x for x in cands if x[0] == ans[0]]
                        if vname != "choice":
                            if not c:
                                # 先頭/末尾の正解などで該当セルが無いときは、別の問題で試す
                                ok = False
                                for _ in range(300):
                                    page.evaluate("newMission({silent:true})")
                                    if not page.evaluate("(()=>{return (%s);})()" % pred):
                                        continue
                                    ans = page.evaluate("[missionState.answer.h, missionState.answer.m]")
                                    cancelled = page.evaluate("missionState.cancelled ? [missionState.cancelled.h, missionState.cancelled.m] : null")
                                    cands = [x for x in flat if list(x) != ans and list(x) != cancelled]
                                    c = [x for x in cands if (x[0]*60+x[1] < ans[0]*60+ans[1] if case == "before" else x[0]*60+x[1] > ans[0]*60+ans[1] if case == "after" else x[0] == ans[0])]
                                    if c:
                                        ok = True; break
                                if not ok:
                                    record(tag + " [%s]: 該当する誤答セルがある問題を出せた" % case, False); continue
                            wrong = c[0]
                            dir_seen[case] += 1
                        now_hint = page.evaluate("missionState.hint")
                        before_ans_style = chip_style(page, ans[0], ans[1]) if vname != "choice" else None
                        c0 = counts(page)
                        ok_all = True; details = []
                        for n in (1, 2, 3, 4):
                            if vname == "choice":
                                idx = page.evaluate("missionState.answerIdx")
                                nbtn = page.evaluate("document.querySelectorAll('#mission-choices button').length")
                                wrong_idx = [i for i in range(nbtn) if i != idx][0]
                                page.evaluate("document.querySelectorAll('#mission-choices button')[%d].click()" % wrong_idx)
                                exp, glow = expected_hint(level, n, "choice", None, None, now_hint, False)
                            else:
                                click_chip(page, wrong[0], wrong[1])
                                exp, glow = expected_hint(level, n, "chip", ans, wrong, now_hint, wrong[0] == ans[0])
                            shown = fb_text(page)
                            gs = glow_state(page)
                            line_ok = shown == "😢 ちがうよ。" + exp
                            glow_ok = (gs["n"] == 1 and gs["hours"] == [str(ans[0])] and gs["onRow"] and gs["chipGlow"] == 0) if glow else (gs["n"] == 0)
                            if not (line_ok and glow_ok):
                                ok_all = False; details.append((n, shown, exp, gs))
                        record(tag + " [%s]: 1・2・3・4回目の文と、正解の段の光り方が表のとおり" % case, ok_all, details[:1])
                        c1 = counts(page)
                        record(tag + " [%s]: 回答数は誤答の回数だけ増え、正解数は増えない(数え方は不変)" % case, c1[0] == c0[0] and c1[1] == c0[1] + 4 and c1[2] == 4, [c0, c1])
                        if vname != "choice":
                            after_ans_style = chip_style(page, ans[0], ans[1])
                            record(tag + " [%s]: 3回目以降も答えのセル自体の見た目は変わらない" % case, before_ans_style == after_ans_style, [before_ans_style, after_ans_style])
                        # 新しい問題に移ると回数が数え直しになり、光も消える
                        page.evaluate("newMission({silent:true})")
                        record(tag + " [%s]: 新しい問題で回数が0に戻り、光が消える" % case, counts(page)[2] == 0 and glow_state(page)["n"] == 0 and fb_text(page) == "")
                        # 同じ問題条件に戻す
                        new_mission_until(page, pred)
        record("方向の確認: 正解より前を選んだ場合・後を選んだ場合・同じ段を選んだ場合の全てを実際に試した", all(v > 0 for v in dir_seen.values()), dir_seen)
        record("A: ページエラーなし", not errors, errors)
        b.close()

        # 正解したときの数え方(正解数+1・回答数+1)と、運休セルは誤答として数えない
        b, page, errors = open_page(p)
        go_timetable_tab(page)
        pick_level(page, 1, "bus")
        ans = page.evaluate("[missionState.answer.h, missionState.answer.m]")
        flat = [(r["hour"], m) for r in tt_data(page, "bus") for m in r["mins"]]
        w = [x for x in flat if list(x) != ans][0]
        click_chip(page, *w); click_chip(page, ans[0], ans[1])
        record("正解すると正解数+1・回答数+1(誤答1回のあと)", counts(page)[0] == 1 and counts(page)[1] == 2, counts(page))
        pick_level(page, 4, "bus")
        new_mission_until(page, "missionState.type==='chip' && !!missionState.cancelled")
        cx = page.evaluate("[missionState.cancelled.h, missionState.cancelled.m]")
        before = counts(page)
        click_chip(page, *cx)
        record("うんきゅうのセルを押しても、誤答の回数に数えない(従来どおり)", counts(page) == before, [before, counts(page)])
        b.close()

        # ============ B. 読み上げ ============
        for tts in (True, False):
            b, page, errors = open_page(p, tts=tts)
            go_timetable_tab(page)
            for level, route in ((1, "bus"), (2, "bus"), (3, "train"), (4, "train")):
                pick_level(page, level, route)
                if level == 4:
                    new_mission_until(page, "missionState.type==='chip' && !!missionState.cancelled")
                ans = page.evaluate("[missionState.answer.h, missionState.answer.m]")
                cancelled = page.evaluate("missionState.cancelled ? [missionState.cancelled.h, missionState.cancelled.m] : null")
                flat = [(r["hour"], m) for r in tt_data(page, route) for m in r["mins"]]
                w = [x for x in flat if list(x) != ans and list(x) != cancelled][0]
                for n in (1, 2, 3):
                    page.evaluate("window.__spoken.length = 0")
                    click_chip(page, *w)
                    page.wait_for_timeout(450)
                    shown = fb_text(page).replace("😢 ", "", 1)
                    spoken = page.evaluate("window.__spoken.slice()")
                    # 時刻をタップしたときの既存の読み上げ(セルの時刻)は、独自の「じどう よみあげ」側の仕組み。ここではヒントの文だけを見る
                    hint_calls = [s for s in spoken if s.startswith("ちがうよ。")]
                    if tts:
                        ok = hint_calls == [shown]
                    else:
                        ok = hint_calls == []
                    record("読み上げ%s: レベル%d(%s) %d回目 %s" % ("オン" if tts else "オフ", level, route, n, "表示したヒントの文がそのまま1回だけ渡る" if tts else "ヒントは読み上げに渡らない"), ok, spoken)
            record("B: ページエラーなし(読み上げ%s)" % ("オン" if tts else "オフ"), not errors, errors)
            b.close()
        # 4択も読み上げに渡る
        b, page, errors = open_page(p, tts=True)
        go_timetable_tab(page)
        pick_level(page, 4, "bus")
        new_mission_until(page, "missionState.type==='choice'")
        page.evaluate("window.__spoken.length = 0")
        idx = page.evaluate("missionState.answerIdx")
        wi = [i for i in range(page.evaluate("document.querySelectorAll('#mission-choices button').length")) if i != idx][0]
        page.evaluate("document.querySelectorAll('#mission-choices button')[%d].click()" % wi)
        page.wait_for_timeout(450)
        shown = fb_text(page).replace("😢 ", "", 1)
        spoken = page.evaluate("window.__spoken.slice()")
        record("読み上げオン: 4択の誤答でもヒントの文がそのまま1回だけ渡る(従来は無音)", [s for s in spoken if s.startswith("ちがうよ。")] == [shown], spoken)
        b.close()

        # ============ C. バーチャルたいけん ============
        b, page, errors = open_page(p, tts=True)
        n_scn = page.evaluate("SCENARIOS_EX.length")
        ask_scn = [i for i in range(n_scn) if any(s.get("ask") for s in page.evaluate("SCENARIOS_EX[%d].steps" % i))]
        record("C: ask(答える問題)を持つシナリオがある(件数はデータから数える)", len(ask_scn) > 0, ask_scn)
        for si in ask_scn:
            page.evaluate("goToStepA()")
            page.evaluate("selectScenario(%d, document.querySelector('.scenario-card[data-idx=\"%d\"]'))" % (si, si))
            page.evaluate("document.querySelector('#virt-step-a .sim-btn.primary').click()")
            title = page.evaluate("SCENARIOS_EX[%d].title" % si)
            pre_has_hint = page.evaluate("document.getElementById('virt-step-c').innerText.includes('💡')")
            record("バーチャル(%s): 答える前に、計算ヒント(💡)が見えない" % title, not pre_has_hint)
            page.evaluate("document.getElementById('btn-next-step').click()")
            for _ in range(20):
                if page.evaluate("getComputedStyle(document.getElementById('step-input-panel')).display !== 'none'"):
                    break
                page.evaluate("document.getElementById('btn-next-step').click()")
            shown_panel = page.evaluate("getComputedStyle(document.getElementById('step-input-panel')).display !== 'none'")
            record("バーチャル(%s): 答える画面まで進めた" % title, shown_panel)
            if not shown_panel:
                continue
            ask = page.evaluate("(()=>{const p=document.getElementById('step-input-panel');return SCENARIOS_EX[%d].steps[parseInt(p.dataset.stepIdx)].ask})()" % si)
            hint_el = page.evaluate("document.getElementById('step-input-hint').innerText.trim()")
            record("バーチャル(%s): 答える前は、ヒント欄に計算ヒントが出ていない" % title, hint_el == "" and ask["hint"] not in page.evaluate("document.getElementById('virt-step-c').innerText"))
            ctot = ask["correctH"]*60 + ask["correctM"]
            for dname, (uh, um) in (("正解より前を選ぶ", (max(6, ask["correctH"]-3), 0)), ("正解より後を選ぶ", (min(21, ask["correctH"]+3), 0))):
                utot = uh*60 + um
                if abs(utot - ctot) <= (ask.get("toleranceMin") or 10):
                    continue
                page.evaluate("simState.stepWrong = 0; document.getElementById('step-feedback').style.display='none'")
                page.evaluate("window.__spoken.length = 0")
                page.evaluate("document.getElementById('step-hour-input').value=%d; document.getElementById('step-min-input').value=%d; submitStepTime()" % (uh, um))
                t1 = page.evaluate("document.getElementById('step-feedback').innerText.replace(/\\s+/g,' ').trim()")
                word = "おそい" if utot < ctot else "はやい"
                page.wait_for_timeout(450)
                sp1 = page.evaluate("window.__spoken.slice()")
                record("バーチャル(%s・%s): 1回目は方向(%s)だけで、計算ヒントは出ない" % (title, dname, word), ("もうすこし %s じかんに して みよう！" % word) in t1 and "ヒント" not in t1 and ask["hint"] not in t1, t1)
                page.evaluate("window.__spoken.length = 0")
                page.evaluate("submitStepTime()")
                t2 = page.evaluate("document.getElementById('step-feedback').innerText.replace(/\\s+/g,' ').trim()")
                page.wait_for_timeout(450)
                sp2 = page.evaluate("window.__spoken.slice()")
                record("バーチャル(%s・%s): 2回目は方向に加えて計算ヒントが出る" % (title, dname), ("もうすこし %s じかんに して みよう！" % word) in t2 and ("ヒント：" + ask["hint"]) in t2, t2)
                norm = lambda s: "".join(s.split())
                record("バーチャル(%s・%s): 読み上げオンなら、表示した文がそのまま1回だけ渡る(1回目・2回目)" % (title, dname),
                       len(sp1) == 1 and len(sp2) == 1 and norm(sp1[0]) == norm(t1.replace("🤔", "")) and norm(sp2[0]) == norm(t2.replace("🤔", "")), [sp1, sp2])
        record("C: ページエラーなし", not errors, errors)
        b.close()

        # ============ D. いまの じかんを つかう ============
        # 時計を固定して、プルダウンの値・「いまは」表示・検索結果を、TIMETABLE から導いた期待値と照らす
        cases = [("14:37 (5分刻みでない)", "2026-12-04T14:37:00"), ("14:35 (5分刻み・ちょうど出発)", "2026-12-04T14:35:00"),
                 ("始発前 05:10 (6時より前)", "2026-12-04T05:10:00"), ("6:00 (範囲の端)", "2026-12-04T06:00:00"),
                 ("21:59 (範囲の端)", "2026-12-04T21:59:00"), ("終発後 23:40 (21時より後)", "2026-12-04T23:40:00"), ("0:05 (深夜)", "2026-12-04T00:05:00")]
        for route in ("bus", "train"):
            for cname, iso in cases:
                b, page, errors = open_page(p, clock=iso)
                go_timetable_tab(page)
                page.evaluate("showRoute(%s)" % json.dumps(route))
                hh, mm = int(iso[11:13]), int(iso[14:16])
                data = tt_data(page, route)
                nxt = None
                for r in data:
                    for m in r["mins"]:
                        if r["hour"] > hh or (r["hour"] == hh and m >= mm):
                            nxt = (r["hour"], m); break
                    if nxt: break
                page.evaluate("document.getElementById('btn-use-now').click()")
                st = page.evaluate("""() => ({ h: document.getElementById('now-hour').value, m: document.getElementById('now-min').value,
                    hText: document.getElementById('now-hour').selectedOptions[0].textContent, mText: document.getElementById('now-min').selectedOptions[0].textContent,
                    label: document.getElementById('now-used-label').textContent, res: document.getElementById('next-result').innerText.replace(/\\s+/g,' ').trim(),
                    mTemp: document.getElementById('now-min').selectedOptions[0].dataset.temp || '', hTemp: document.getElementById('now-hour').selectedOptions[0].dataset.temp || '',
                    hOpts: Array.from(document.getElementById('now-hour').options).map(o=>parseInt(o.value)), mOpts: Array.from(document.getElementById('now-min').options).map(o=>parseInt(o.value)) })""")
                tag = "いまの じかんを つかう(%s・%s)" % (cname, "バス" if route == "bus" else "でんしゃ")
                record(tag + ": プルダウンが実際の時刻になる", st["h"] == str(hh) and st["m"] == str(mm), st)
                record(tag + ": 5分刻み・6〜21時に無い値だけが一時的な選択肢として足され、並びは昇順のまま", (st["hTemp"] == ("1" if not (6 <= hh <= 21) else "")) and (st["mTemp"] == ("1" if mm % 5 else "")) and st["hOpts"] == sorted(st["hOpts"]) and st["mOpts"] == sorted(st["mOpts"]))
                label = "いまは %d じ%02d" % (hh, mm)
                record(tag + ": 「いまは ○じ○ふん」が画面に出る", ("いまは %dじ%02d" % (hh, mm)) in st["label"], st["label"])
                if nxt:
                    wait = (nxt[0]-hh)*60 + (nxt[1]-mm)
                    exp = "%dじ%02dふん です" % nxt
                    record(tag + ": 次の便と待ち時間が検索結果と一致(1回の操作で結果まで)", exp in st["res"] and ("%dふん まち" % wait) in st["res"], [st["res"], exp, wait])
                else:
                    record(tag + ": 終発後は「きょうは もうありません」", "きょうは もうありません" in st["res"], st["res"])
                record(tag + ": ページエラーなし", not errors, errors)
                b.close()
        # 手で選び直したら「いまは」の表示は消える／通常の「さがす」も従来どおり
        b, page, errors = open_page(p, clock="2026-12-04T14:37:00")
        go_timetable_tab(page)
        page.evaluate("document.getElementById('btn-use-now').click()")
        page.evaluate("document.getElementById('now-hour').value='9'; document.getElementById('now-hour').dispatchEvent(new Event('change'))")
        record("手で時刻を選び直すと「いまは」の表示は消える", page.evaluate("document.getElementById('now-used-label').textContent") == "")
        page.evaluate("document.getElementById('now-min').value='0'; findNext()")
        r = page.evaluate("document.getElementById('next-result').innerText.replace(/\\s+/g,' ')")
        record("通常の「さがす」は従来どおり(9じ00ふん から探す)", "9じ" in r and page.evaluate("document.getElementById('now-used-label').textContent") == "", r)
        # 問題文の「いまは○じ○ふん」(出題側)は端末の時刻を使わない
        pick_level(page, 2, "bus")
        txt = page.evaluate("document.getElementById('mission-text').innerText")
        record("出題側の「いまは○じ○ふん」は変えない(端末の時刻 14:37 を使わない)", "いまは" in txt and "14じ37" not in txt, txt)
        b.close()

    fails = [n for n, ok in RESULTS if not ok]
    print("\n%d / %d passed" % (len(RESULTS) - len(fails), len(RESULTS)))
    return 1 if fails else 0

if __name__ == "__main__":
    sys.exit(run_tests())
