"""Accessibility audit of every screen in a real browser at phone size (360 px).

Runs axe-core (WCAG 2.0/2.1/2.2 A and AA rules) on each screen and state, and also checks the
project's own rules: no horizontal scrolling at 360 px and touch targets of at least 44 px.

Needs the app running (`.\\scripts\\dev.ps1 up`), loaded data, and Python Playwright on the host:
    pip install playwright && python -m playwright install chromium
    docker compose exec backend python -c "from app.core.ocr.synthetic import render; \
        open('/data/cache/rx_sample.png','wb').write(render(['Tab Dolo 650', 'Tab Telma 40']))"
    python scripts/a11y_audit.py [--screenshots docs/screenshots]

Exit code 1 if any violation is found.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
AXE = ROOT / "frontend" / "node_modules" / "axe-core" / "axe.min.js"
SAMPLE = ROOT / "data" / "cache" / "rx_sample.png"
BASE = "http://localhost:5173"
TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]

SMALL_TARGETS_JS = """() => [...document.querySelectorAll('button, a, input, select, summary, [role=option]')]
  .filter(e => e.offsetParent !== null && !e.closest('.sr-only') && !e.classList.contains('sr-only'))
  // A checkbox or radio is tapped through its label, so the label is the target.
  .map(e => (e.type === 'checkbox' || e.type === 'radio') && e.closest('label') ? e.closest('label') : e)
  .map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.height), Math.round(r.width),
              (e.innerText || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 40)]; })
  .filter(([h, w]) => h > 0 && (h < 44 || w < 24))"""


def audit(
    page: Page, name: str, results: dict[str, list[str]], shots: Path | None, touch: bool = True
) -> None:
    # Audit the settled page: content that is reloading is deliberately faded (aria-busy).
    page.wait_for_function("!document.querySelector('[aria-busy=\"true\"]')", timeout=20000)
    page.wait_for_timeout(400)  # let the fade-back transition finish
    page.add_script_tag(path=str(AXE))
    report = page.evaluate(
        "async (tags) => await axe.run(document, {runOnly: {type: 'tag', values: tags}})", TAGS
    )
    problems = [
        f"axe {v['impact']} {v['id']}: {v['help']} -> "
        + "; ".join(", ".join(n["target"]) for n in v["nodes"][:4])
        for v in report["violations"]
    ]
    width = page.evaluate("document.documentElement.scrollWidth")
    if width > 360:
        problems.append(f"horizontal overflow: {width}px at a 360px viewport")
    if touch:  # not on paper
        targets = page.evaluate(SMALL_TARGETS_JS)
        problems += [f"small target {h}x{w}px: {label!r}" for h, w, label in targets]
    results[name] = problems
    print(f"{name}: {len(report['passes'])} rules passed, {len(problems)} problem(s)")
    for p in problems:
        print("   -", p)
    if shots:
        page.screenshot(path=shots / f"{name}.png", full_page=True)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    results: dict[str, list[str]] = {}

    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport={"width": 360, "height": 780}, device_scale_factor=2)
        page = context.new_page()
        # JavaScript errors in the page count as problems too. Failed requests while the
        # browser is deliberately offline are expected and ignored.
        js_errors: list[str] = []
        page.on("pageerror", lambda e: js_errors.append(f"page error: {e}"))
        page.on(
            "console",
            lambda m: m.type == "error"
            and "net::ERR_INTERNET_DISCONNECTED" not in m.text
            and "Failed to load resource" not in m.text
            and js_errors.append(f"console: {m.text}"),
        )
        results["javascript"] = js_errors
        # Pharmacist home (ADR-028): a listed batch, a short batch, and a pasted stock list.
        page.goto(BASE)
        page.get_by_role("heading", name="Shelf watch").wait_for()
        audit(page, "home-pharmacist-empty", results, args.screenshots)
        page.get_by_text("Paste a stock list").click()
        page.get_by_label(re.compile("One pack per line")).fill(
            "Telma 40, K18230707, 05/2099\nDolo 650, ZX99887766, 06/2099\n"
            "Ecosprin 75, A12, 01/2024\nCrocn, QQ123456, 05/2099"
        )
        page.get_by_role("button", name="Add these packs").click()
        page.get_by_text("This batch is in an official alert").wait_for(timeout=20000)
        page.get_by_text("Not listed in our alert data").first.wait_for()
        audit(page, "home-pharmacist", results, args.screenshots)

        # Student home (ADR-029): an example patient to a case study sheet.
        page.get_by_role("button", name="Student", exact=True).click()
        page.get_by_role("button", name=re.compile("Man of 68")).click()
        page.get_by_role("heading", name="3 medicines").wait_for()
        audit(page, "home-student", results, args.screenshots)
        page.get_by_role("button", name="Check safety").click(timeout=15000)
        page.get_by_text("My case study sheet").click(timeout=20000)
        page.get_by_text(re.compile("Vitamin K Antagonist")).first.wait_for(timeout=20000)
        audit(page, "results-student", results, args.screenshots)

        page.get_by_role("link", name="Home", exact=True).click()
        page.get_by_role("button", name="Clear list").click()
        page.get_by_role("button", name="Nurse", exact=True).click()
        page.get_by_role("heading", name="Medicine round").wait_for()
        box = page.get_by_role("combobox", name="Add medicine")
        box.wait_for()
        audit(page, "home-nurse-empty", results, args.screenshots)

        box.fill("dolo")
        page.get_by_role("listbox").get_by_role("option").first.wait_for()
        audit(page, "check-autocomplete", results, args.screenshots)
        page.get_by_role("listbox").get_by_role("option", name="Dolo 650").click()
        for typed, option in (("warf", "warfarin"), ("ecosp", "Ecosprin 75"), ("telma", "Telma 40")):
            box.fill(typed)
            # Match the start of the name: "Warf 5" also mentions warfarin in its option text.
            pick = re.compile(rf"^{re.escape(option)}(?![a-z0-9])")
            page.get_by_role("listbox").get_by_role("option", name=pick).first.click()
        box.fill("amlodipin")
        box.press("Enter")
        page.get_by_text("Please confirm which medicine this is").wait_for()
        telma = page.locator("li", has_text="Telma 40").first
        telma.get_by_role("button", name="Add batch number (optional)").click()
        telma.get_by_label("Batch number (from the strip or box)").fill("K18230707")
        # Required patient details (ADR-026): an older woman with asthma, kidney status unknown.
        page.get_by_label("Age (years)").fill("70")
        page.get_by_role("radio", name="Female").check()
        page.get_by_role("group", name="Kidney problems?").get_by_role("radio", name="Don't know").check()
        page.get_by_role("group", name="Liver problems?").get_by_role("radio", name="No", exact=True).check()
        page.get_by_text("Lungs", exact=True).click()
        page.get_by_role("checkbox", name="Asthma", exact=True).check()
        page.get_by_role("checkbox", name="No known medicine allergies").check()
        # A nurse at the bedside: warfarin is already taken, the rest is new today (ADR-027).
        warfarin = page.locator("li", has_text="warfarin").first
        warfarin.get_by_role("button", name="Already taking").click()
        audit(page, "check-list-confirm", results, args.screenshots)

        page.locator("li", has_text="amlodipin").get_by_role("button", name="amlodipine").first.click()
        page.get_by_role("button", name="Check safety").click()
        page.get_by_role("heading", name="Interaction map").wait_for(timeout=15000)
        for summary in page.locator("details > summary").all():  # audit the expanded content too
            summary.click()
        page.get_by_role("heading", name="Before giving the medicine").wait_for()
        page.get_by_text("New + already taking").first.wait_for()
        page.get_by_text("Before giving these medicines").wait_for()  # the nurse's message
        page.get_by_role("button", name="New to me").first.click()
        page.get_by_role("button", name="Ask the prescriber").first.click()
        audit(page, "results", results, args.screenshots)
        page.emulate_media(media="print")
        audit(page, "results-print", results, args.screenshots, touch=False)
        page.emulate_media(media="screen")
        page.get_by_role("button", name="Finish review").click()
        page.get_by_role("link", name="See your totals").click()
        page.get_by_role("heading", name="Is this app adding anything?").wait_for()
        page.get_by_role("button", name="Reset these totals").wait_for()
        audit(page, "about-usage", results, args.screenshots)

        # Interactive results: map selection, compare-without, opt-in save.
        page.goto(f"{BASE}/results")
        page.get_by_role("heading", name="Interaction map").wait_for(timeout=15000)
        map_section = page.locator("section", has=page.get_by_role("heading", name="Interaction map"))
        map_section.get_by_role("button", name=re.compile(r"^\d+\s*warfarin$")).click()
        audit(page, "results-map-selected", results, args.screenshots)
        page.get_by_text("Compare: results without a medicine").click()
        page.get_by_role("button", name="Ecosprin 75", exact=True).click()
        page.get_by_text("Showing results without: Ecosprin 75").wait_for(timeout=15000)
        audit(page, "results-compare", results, args.screenshots)
        page.get_by_role("button", name="Show results for all medicines again").click()
        page.get_by_role("button", name="Save on this device").click()
        page.get_by_role("link", name="Saved on this device").click()
        page.get_by_role("heading", name="Saved checks").wait_for()
        audit(page, "saved", results, args.screenshots)

        # The nurse puts this patient on the round, sets times and marks one medicine as given.
        page.goto(f"{BASE}/results")
        page.get_by_role("button", name="Add to my round").click(timeout=20000)
        card = page.get_by_role("region", name="Patient 1")
        for time_of_day in ("Morning", "Noon", "Evening", "Night"):  # whatever the clock says now
            card.get_by_role("group", name="Times for Dolo 650").get_by_role("button", name=time_of_day).click()
            card.get_by_role("group", name="Times for warfarin").get_by_role("button", name=time_of_day).click()
        card.get_by_role("button", name="Mark given: Dolo 650").click()
        card.get_by_text("Has a serious warning. See it first.").first.wait_for(timeout=20000)
        audit(page, "home-nurse", results, args.screenshots)
        card.get_by_role("button", name="Change medicines").click()
        page.get_by_text("You are changing patient 1").wait_for()

        page.goto(f"{BASE}/insights")
        page.get_by_text("Alerts in this period").wait_for(timeout=15000)
        audit(page, "insights", results, args.screenshots)
        page.get_by_role("button", name="Show as table").click()
        audit(page, "insights-table", results, args.screenshots)
        page.get_by_role("button", name="Show chart").click()
        page.get_by_role("radio", name="USA (FDA)").click()
        page.get_by_role("radio", name="All").click()
        page.get_by_text("USA: drug recalls per month").wait_for(timeout=15000)
        page.wait_for_load_state("networkidle")
        audit(page, "insights-us-all", results, args.screenshots)

        # Live alert watch, pack scanning (typed code path), sharing.
        page.goto(f"{BASE}/live")
        page.get_by_text("Live: connected").wait_for(timeout=20000)
        page.get_by_role("heading", name="Latest official alerts").wait_for()
        audit(page, "live", results, args.screenshots)

        page.goto(f"{BASE}/pack")
        page.get_by_role("heading", name="Scan a medicine pack").wait_for()
        if not page.get_by_label(re.compile("Text of the code")).is_visible():
            page.get_by_text("Type or paste the code text").click()
        page.get_by_label(re.compile("Text of the code")).fill("(01)08901234567890(17)270430(10)K18230707")
        page.get_by_role("button", name="Read this text").click()
        page.get_by_role("combobox", name="Look up the medicine").fill("telma")
        page.get_by_role("listbox").get_by_role("option", name=re.compile("Telma 40")).first.click()
        page.get_by_role("button", name="Check this pack").click()
        page.get_by_text(re.compile("Batch K18230707")).first.wait_for(timeout=20000)
        audit(page, "pack-checked", results, args.screenshots)
        page.get_by_role("button", name="Go through the pack checklist step by step").click()
        page.get_by_role("button", name="Looks right").click()
        audit(page, "pack-inspect", results, args.screenshots)

        page.goto(f"{BASE}/results")
        page.get_by_role("button", name="Share with prescriber").click()
        page.get_by_role("img", name=re.compile("QR code")).wait_for()
        audit(page, "results-share", results, args.screenshots)
        link = page.locator('[aria-label="Link to this medicine list"]').inner_text()
        page.goto(link)
        page.get_by_role("heading", name="A medicine list was shared with you").wait_for()
        audit(page, "share-open", results, args.screenshots)

        page.goto(f"{BASE}/medicine/11289")
        page.get_by_role("heading", level=2, name="warfarin").wait_for(timeout=15000)
        audit(page, "medicine-profile", results, args.screenshots)
        page.get_by_role("button", name=re.compile(r"^Major\s*\d+$")).click()
        audit(page, "medicine-filtered", results, args.screenshots)

        page.goto(f"{BASE}/about")
        page.get_by_text("DDInter").first.wait_for(timeout=10000)
        audit(page, "about", results, args.screenshots)
        page.get_by_role("button", name="Save for offline use", exact=False).click()
        page.get_by_text("Saved on this device").wait_for(timeout=60000)
        audit(page, "about-offline-saved", results, args.screenshots)

        # Offline: results computed on the phone from the saved pack.
        context.set_offline(True)
        # In-app navigation (no page load: the dev server has no service worker).
        page.get_by_role("link", name="Home", exact=True).click()
        # A different list than before, so the (cached) online result is not reused.
        page.get_by_role("button", name="Remove Telma 40").click()
        page.get_by_role("button", name="Check safety").click()
        try:
            page.get_by_role("heading", name="Offline check: partial").wait_for(timeout=15000)
        except Exception:
            page.screenshot(path=ROOT / "data" / "cache" / "offline_failure.png", full_page=True)
            raise
        # Patient details are checked offline too: this patient is 70 and has asthma.
        page.get_by_role("heading", name=re.compile("listed as not suitable")).first.wait_for()
        audit(page, "results-offline", results, args.screenshots)
        context.set_offline(False)

        page.goto(f"{BASE}/scan")
        page.get_by_text("Tick the box above to take or choose a photo.").wait_for()
        audit(page, "scan-start", results, args.screenshots)
        page.get_by_label("This prescription is printed or typed, not handwritten.").check()
        page.get_by_text("Take or choose a photo").wait_for()
        if SAMPLE.exists():
            page.get_by_label("Take or choose a photo").set_input_files(str(SAMPLE))
            page.get_by_text("Compare each line with the photo").wait_for(timeout=60000)
            audit(page, "scan-results", results, args.screenshots)
        else:
            print(f"scan-results: skipped ({SAMPLE} not found)")

        page.goto(f"{BASE}/check")
        page.get_by_role("combobox", name="Language").select_option("hi")
        page.get_by_text("मशीन से").wait_for()
        audit(page, "check-hindi", results, args.screenshots)
        page.get_by_role("combobox", name="भाषा").select_option("kn")
        audit(page, "check-kannada", results, args.screenshots)
        page.get_by_role("combobox", name="ಭಾಷೆ").select_option("en")

        page.goto(f"{BASE}/no-such-page")
        audit(page, "not-found", results, args.screenshots)
        browser.close()

    for problem in results["javascript"]:
        print("javascript:", problem)
    total = sum(len(v) for v in results.values())
    print(json.dumps({"screens": len(results), "problems": total}))
    return 1 if total else 0


if __name__ == "__main__":
    sys.exit(main())
