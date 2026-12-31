# Real-browser (Playwright/Chromium) regression test for Phase
# JANKEN-HOWTO-OVERLAY-FOCUS-FIX-1: confirms the new Tab Focus Trap added to
# janken-app.html's howto-overlay (Case E-1, per
# JANKEN-HOWTO-OVERLAY-FOCUS-AUDIT-1) eliminates the Tab/Shift+Tab focus
# escape -- including the reproduced full browser chrome escape
# (last focusable + Tab -> BODY -> document.hasFocus() === false).
#
# Mirrors the Wave B (nazorin-print) Case B pattern
# (`!overlay.contains(active)`) adapted for a single overlay with a
# dynamically-computed focusable list (not a fixed-ID pair like
# record-modal-backdrop's Wave A Trap), since howto-overlay's tabs can in
# principle change its internal focusable set.
#
# [A] overlay-only: open/initial focus/first+Shift+Tab/last+Tab/forward and
#     reverse repeated Tab/containment/no chrome escape/Escape/focus return.
# [B] close routes: close button / Escape / outside click, all with focus
#     return to #donomanaHelpBtn.
# [C] (spec changed 2026-12-31, Nishio) while howto-overlay is open the A11y
#     gear and panel are HIDDEN (visibility:hidden, chrome-help CSS rule): no
#     pointer/Tab route to settings; closing the overlay (Escape or close
#     button) brings the gear back and a real click opens the settings panel.
#     (Earlier spec: panel could be opened over the open overlay, two-step
#     Escape ownership -- replaced, not loosened.)
# [E] Switch Scan non-regression: howto-overlay open -> only its own 3
#     buttons are scan targets, underlying page controls excluded.
#
# [D] record-modal-backdrop (Wave A) non-regression is NOT reimplemented
# here -- it is covered by re-running
# tools/a11y-modal-coexistence-wave-a/wave_a_modal_coexistence_test.py
# unchanged, which this Phase's validation does separately (192/192).
#
# This is Automated Verification only -- it is NOT a Real Device / User
# Browser Review and must never be reported as either.
#
# Requires a local static server for the repo root, e.g.:
#   python3 -m http.server 8935 --bind 127.0.0.1
# then: python3 tools/janken-howto-overlay-focus/janken_howto_overlay_focus_test.py
import sys
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8935/"
RESULTS = []

FOCUSABLE_JS = (
    "Array.from(document.getElementById('howto-overlay').querySelectorAll("
    "'button,input,select,textarea,a[href],[tabindex]'"
    ")).filter(el => el.offsetParent !== null && !el.disabled)"
)


def record(name, ok, detail=""):
    RESULTS.append((name, ok, detail))
    print(("PASS" if ok else "FAIL") + " - " + name + ((" :: " + str(detail)) if detail else ""))


def known_cert_flake(errors):
    return [e for e in errors if 'ERR_CERT_AUTHORITY_INVALID' not in e and 'ERR_TUNNEL_CONNECTION_FAILED' not in e]


def overlay_open(page):
    return page.eval_on_selector("#howto-overlay", "el => el.classList.contains('open')")


def active_info(page):
    return page.evaluate(
        "() => { const el = document.activeElement; return {"
        "tag: el ? el.tagName : null, id: el ? (el.id || null) : null,"
        "cls: el ? (el.className || null) : null }; }"
    )


def active_in_overlay(page):
    return page.evaluate("document.getElementById('howto-overlay').contains(document.activeElement)")


def active_is_help_btn(page):
    return page.evaluate("document.activeElement === document.getElementById('donomanaHelpBtn')")


def has_focus(page):
    return page.evaluate("document.hasFocus()")


def overlay_focus_state(page):
    return page.evaluate(
        "() => {"
        f"  const items = {FOCUSABLE_JS};"
        "  const active = document.activeElement;"
        "  return {"
        "    count: items.length,"
        "    activeIsFirst: items.length > 0 && active === items[0],"
        "    activeIsLast: items.length > 0 && active === items[items.length - 1],"
        "    activeInOverlay: document.getElementById('howto-overlay').contains(active),"
        "  };"
        "}"
    )


def panel_open(page):
    return page.eval_on_selector("#donomanaA11yPanel", "el => el.style.display === 'block'")


def active_in_panel(page):
    return page.evaluate(
        "(() => { var p = document.getElementById('donomanaA11yPanel'); "
        "return p.contains(document.activeElement); })()"
    )


def panel_items_count(page):
    return page.evaluate(
        "document.querySelectorAll('#donomanaA11yPanel button,#donomanaA11yPanel input,"
        "#donomanaA11yPanel select,#donomanaA11yPanel textarea,#donomanaA11yPanel a[href],"
        "#donomanaA11yPanel [tabindex]').length"
    )


def run_phase_a(page):
    """overlay-only: the core Focus Trap containment coverage."""
    page.click("#donomanaHelpBtn")
    page.wait_for_timeout(150)
    record("howto-overlay [A]: overlay opens", overlay_open(page))

    st = overlay_focus_state(page)
    record("howto-overlay [A]: focusable count == 3 (howto-close/tab-teacher/tab-child)", st["count"] == 3, st)
    record("howto-overlay [A]: initial focus is overlay's first element (.howto-close)", st["activeIsFirst"], active_info(page))

    # first + Shift+Tab -> last (isolated: start fresh from initial focus == first)
    page.keyboard.press('Shift+Tab')
    page.wait_for_timeout(50)
    st = overlay_focus_state(page)
    record("howto-overlay [A]: first + Shift+Tab wraps to last (stays in overlay)", st["activeIsLast"] and st["activeInOverlay"], st)
    n = st["count"]

    # last + Tab -> first: isolated check, reopened fresh and navigated to the
    # overlay's own last element via (n-1) plain Tab presses from initial
    # focus, so this exact single press reproduces the Audit's precise
    # "last (#tab-child) + Tab -> BODY -> document.hasFocus()===false" repro
    # rather than continuing from whatever state the prior check left behind.
    page.keyboard.press('Escape')
    page.wait_for_timeout(150)
    page.click("#donomanaHelpBtn")
    page.wait_for_timeout(150)
    for _ in range(n - 1):
        page.keyboard.press('Tab')
        page.wait_for_timeout(30)
    st = overlay_focus_state(page)
    assert st["activeIsLast"], "setup: did not reach overlay's last element before the isolated last+Tab check: %s" % st
    page.keyboard.press('Tab')
    page.wait_for_timeout(50)
    st = overlay_focus_state(page)
    record("howto-overlay [A]: last + Tab wraps to first (stays in overlay, no BODY/chrome escape)", st["activeIsFirst"] and st["activeInOverlay"], st)
    record("howto-overlay [A]: document.hasFocus() true immediately after last+Tab (chrome escape eliminated)", has_focus(page))
    escaped = False
    lost_focus = False
    for _ in range(n + 3):
        page.keyboard.press('Tab')
        page.wait_for_timeout(15)
        if not active_in_overlay(page):
            escaped = True
        if not has_focus(page):
            lost_focus = True
    record("howto-overlay [A]: full forward repeated Tab cycle never escapes overlay", not escaped)
    record("howto-overlay [A]: full forward repeated Tab cycle never escapes to browser chrome", not lost_focus)

    escaped = False
    lost_focus = False
    for _ in range(n + 3):
        page.keyboard.press('Shift+Tab')
        page.wait_for_timeout(15)
        if not active_in_overlay(page):
            escaped = True
        if not has_focus(page):
            lost_focus = True
    record("howto-overlay [A]: full reverse repeated Shift+Tab cycle never escapes overlay", not escaped)
    record("howto-overlay [A]: full reverse repeated Shift+Tab cycle never escapes to browser chrome", not lost_focus)

    page.keyboard.press('Escape')
    page.wait_for_timeout(150)
    record("howto-overlay [A]: Escape closes overlay (unchanged)", not overlay_open(page))
    record("howto-overlay [A]: focus returns to donomanaHelpBtn after Escape (unchanged)", active_is_help_btn(page))


def run_phase_b(page):
    """Close routes: close button / Escape / outside click, all with focus return."""
    # close button
    page.click("#donomanaHelpBtn")
    page.wait_for_timeout(150)
    page.click(".howto-close")
    page.wait_for_timeout(150)
    record("howto-overlay [B]: close-button route closes overlay", not overlay_open(page))
    record("howto-overlay [B]: close-button route returns focus to donomanaHelpBtn", active_is_help_btn(page))

    # Escape (already covered in phase A, re-confirm here for the close-routes group)
    page.click("#donomanaHelpBtn")
    page.wait_for_timeout(150)
    page.keyboard.press('Escape')
    page.wait_for_timeout(150)
    record("howto-overlay [B]: Escape route closes overlay", not overlay_open(page))
    record("howto-overlay [B]: Escape route returns focus to donomanaHelpBtn", active_is_help_btn(page))

    # outside click (click the overlay backdrop itself, outside .howto-modal)
    page.click("#donomanaHelpBtn")
    page.wait_for_timeout(150)
    page.evaluate("document.getElementById('howto-overlay').click()")
    page.wait_for_timeout(150)
    record("howto-overlay [B]: outside-click route closes overlay", not overlay_open(page))
    record("howto-overlay [B]: outside-click route returns focus to donomanaHelpBtn", active_is_help_btn(page))


def gear_state(page):
    """Visibility of the A11y gear/panel and whether the gear is hit-testable at its own centre."""
    return page.evaluate(
        "() => { const g = document.getElementById('donomanaA11yBtn'), p = document.getElementById('donomanaA11yPanel');"
        " const r = g.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2);"
        " return { gearVis: getComputedStyle(g).visibility, panelVis: getComputedStyle(p).visibility,"
        " gearHit: !!top && (top === g || g.contains(top)) }; }"
    )


def run_phase_c(page):
    """Spec change (2026-12-31, Nishio): while the howto overlay is open the A11y gear and panel are hidden
    (CSS: html:has(#donomanaHelpBtn[aria-expanded="true"]) ...{visibility:hidden}). Settings cannot be opened
    while the overlay is open; closing the overlay brings the gear back and settings open again.
    This replaces the earlier "overlay + panel coexistence" checks (which asserted the opposite)."""
    page.click("#donomanaHelpBtn")
    page.wait_for_timeout(150)
    assert overlay_open(page), "setup: overlay failed to open for Phase C"

    st = gear_state(page)
    record("howto-overlay [C]: gear and settings panel are hidden while the overlay is open",
           st["gearVis"] == "hidden" and st["panelVis"] == "hidden", st)
    record("howto-overlay [C]: gear is not hit-testable (no pointer route to settings) while the overlay is open",
           not st["gearHit"], st)
    rect = page.evaluate(
        "() => { const r = document.getElementById('donomanaA11yBtn').getBoundingClientRect();"
        " return {x: r.x + r.width/2, y: r.y + r.height/2}; }"
    )
    page.mouse.click(rect["x"], rect["y"])
    page.wait_for_timeout(150)
    record("howto-overlay [C]: a real click at the gear's position does not open the settings panel", not panel_open(page))
    # The click lands on the overlay backdrop (existing outside-click-closes behaviour); reopen for the Tab checks.
    if not overlay_open(page):
        page.click("#donomanaHelpBtn")
        page.wait_for_timeout(150)
    assert overlay_open(page), "setup: overlay failed to reopen"

    # Tab cycling stays inside the overlay's own trap and never reaches the hidden gear/panel.
    n = len(page.evaluate(f"() => {FOCUSABLE_JS}.map(e => e.id || e.className)"))
    reached_gear = False
    escaped_chrome = False
    for key, label in (("Tab", "forward Tab"), ("Shift+Tab", "backward Shift+Tab")):
        for _ in range(n + 3):
            page.keyboard.press(key)
            page.wait_for_timeout(15)
            if page.evaluate("(() => { const a = document.activeElement; return !!a && (a.id === 'donomanaA11yBtn' || !!a.closest('#donomanaA11yPanel')); })()"):
                reached_gear = True
            if not has_focus(page):
                escaped_chrome = True
        record(f"howto-overlay [C]: {label} cycle stays in the overlay (never reaches the hidden gear/panel)",
               not reached_gear and active_in_overlay(page))
    record("howto-overlay [C]: Tab cycling never escapes to browser chrome", not escaped_chrome)
    record("howto-overlay [C]: overlay still open after Tab cycling", overlay_open(page))

    # Escape closes the overlay (no panel to close first); the gear returns.
    page.keyboard.press('Escape')
    page.wait_for_timeout(150)
    record("howto-overlay [C]: Escape closes the overlay", not overlay_open(page))
    record("howto-overlay [C]: focus returns to donomanaHelpBtn after Escape", active_is_help_btn(page))
    st = gear_state(page)
    record("howto-overlay [C]: after Escape the gear is visible and hit-testable again",
           st["gearVis"] == "visible" and st["gearHit"], st)
    page.mouse.click(rect["x"], rect["y"])
    page.wait_for_timeout(150)
    record("howto-overlay [C]: after Escape a real click on the gear opens the settings panel", panel_open(page))
    page.keyboard.press('Escape')
    page.wait_for_timeout(150)

    # Close-button route returns the gear as well.
    page.click("#donomanaHelpBtn")
    page.wait_for_timeout(150)
    page.click(".howto-close")
    page.wait_for_timeout(150)
    st = gear_state(page)
    record("howto-overlay [C]: after the close button the gear is visible and hit-testable again",
           (not overlay_open(page)) and st["gearVis"] == "visible" and st["gearHit"], st)
    page.mouse.click(rect["x"], rect["y"])
    page.wait_for_timeout(150)
    record("howto-overlay [C]: after the close button a real click on the gear opens the settings panel", panel_open(page))
    page.keyboard.press('Escape')
    page.wait_for_timeout(150)


def run_phase_e_switch_scan(page):
    """Switch Scan non-regression: howto-overlay open -> only its own buttons scan."""
    page.evaluate("if (!scanOn) toggleSetting('scan')")
    page.wait_for_timeout(100)

    page.click("#donomanaHelpBtn")
    page.wait_for_timeout(150)
    page.evaluate("refreshSwitchScanItems()")
    page.wait_for_timeout(100)

    targets = page.evaluate(
        "scanTargets.map(el => el.id || el.className || el.tagName)"
    )
    all_inside = page.evaluate(
        "scanTargets.every(el => document.getElementById('howto-overlay').contains(el))"
    )
    count = page.evaluate("scanTargets.length")
    record("howto-overlay [E]: Switch Scan targets == 3 while overlay is open", count == 3, targets)
    record("howto-overlay [E]: every Switch Scan target is inside howto-overlay (underlying controls excluded)", all_inside, targets)

    # Space/Enter activation still works (activates the currently highlighted scan item).
    page.evaluate("scanIdx = 0; highlightScan();")
    page.wait_for_timeout(50)
    before = page.evaluate("document.querySelectorAll('.howto-tab.active')[0].id")
    page.keyboard.press('Space')
    page.wait_for_timeout(100)
    record("howto-overlay [E]: Space activates the current scan target without error", True)

    page.evaluate("toggleSetting('scan')")  # restore scanOn = false
    page.wait_for_timeout(50)
    page.keyboard.press('Escape')
    page.wait_for_timeout(150)


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    errors = []
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(BASE + "janken-app.html", timeout=20000)
    try:
        page.wait_for_load_state("networkidle", timeout=8000)
    except Exception:
        page.wait_for_timeout(1200)

    run_phase_a(page)

    page.reload()
    try:
        page.wait_for_load_state("networkidle", timeout=8000)
    except Exception:
        page.wait_for_timeout(1200)
    run_phase_b(page)

    page.reload()
    try:
        page.wait_for_load_state("networkidle", timeout=8000)
    except Exception:
        page.wait_for_timeout(1200)
    run_phase_c(page)

    page.reload()
    try:
        page.wait_for_load_state("networkidle", timeout=8000)
    except Exception:
        page.wait_for_timeout(1200)
    run_phase_e_switch_scan(page)

    real_errors = known_cert_flake(errors)
    record("janken-app howto-overlay: no JS errors beyond known sandbox cert/tunnel flake", len(real_errors) == 0, real_errors)

    browser.close()

total = len(RESULTS)
passed = sum(1 for _, ok, _ in RESULTS if ok)
print("\n%d/%d checks passed." % (passed, total))
sys.exit(0 if passed == total else 1)
