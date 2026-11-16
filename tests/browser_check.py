#!/usr/bin/env python3
"""Check of the interface in a real browser (1.13.3).

The unit tests exercise the engine and the server; this opens the application
as a user does.  It starts the local server, loads the IEEE 80 Annex B example,
runs every page, builds the report in both languages, prints and downloads it,
generates the drawings, and then imports a project in which every text has been
replaced by markup.  It fails on any error in the browser console, any refusal
by the Content-Security-Policy, any failed request, and on markup from the
project file being run or placed in the page.

    pip install playwright
    playwright install chromium
    python tests/browser_check.py

Not part of the unit tests (the file name keeps it out of test discovery): it
needs a browser.  ES_BROWSER_CHANNEL=chrome uses an installed Chrome instead of
Playwright's Chromium; ES_BROWSER_HEADED=1 shows the window.
"""
import json
import os
import re
import sys
import tempfile
import threading
from http.server import ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

import server                                   # noqa: E402

EXAMPLE = os.path.join(ROOT, "examples", "ieee80_annexB.json")
MARKUP = '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>'
SKIP_RUN = {"opRun"}          # the optimiser: minutes of solving, nothing new for the interface
# messages of the browser itself, not of the application
NOISE = ("GL Driver Message", "willReadFrequently", "GPU stall", "WebGL: ", "swiftshader")

problems = []


def check(ok, what):
    print(("  ok    " if ok else "  FAIL  ") + what)
    if not ok:
        problems.append(what)


_NAME_KEY = re.compile(r"(name|title|label|note|desc|project|engineer|client|site|rev|tag|text|remark)", re.I)
_TOKEN = re.compile(r"^[A-Za-z0-9_|.:+\-]*$")


def poisoned(o, key="", top=True):
    """The project with its free text replaced by markup: every text that is
    a name, a title or a note by its key, and every other text that is not a
    number or a one-word choice.  Numbers and choices are left, so that the
    project still loads and calculates."""
    if isinstance(o, dict):
        return {k: (v if top and k in ("app", "saved", "version") else poisoned(v, k, False))
                for k, v in o.items()}
    if isinstance(o, list):
        return [poisoned(v, key, False) for v in o]
    if isinstance(o, str) and key != "rLang":
        try:
            float(o)
            return o
        except ValueError:
            pass
        if o and (_NAME_KEY.search(key) or not _TOKEN.match(o)):
            return MARKUP
    return o


def settle(page, ms=400):
    page.wait_for_load_state("networkidle", timeout=240_000)
    page.wait_for_timeout(ms)


def build_report(page):
    """Press Generate report and wait until the new report is in its frame."""
    page.evaluate("document.querySelector('#rFrame').srcdoc = ''")
    page.wait_for_timeout(200)
    page.click("#rBuild")
    page.wait_for_function(
        """() => { const d = document.querySelector('#rFrame').contentDocument;
                   return d && d.readyState === 'complete' && d.querySelector('h1') &&
                          d.querySelectorAll('tr').length > 20 && [...d.images].every(i => i.complete); }""",
        timeout=240_000)
    page.wait_for_timeout(300)


def main():
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("playwright is not installed:  pip install playwright && playwright install chromium")
        return 2

    httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{httpd.server_address[1]}/"

    with sync_playwright() as p:
        launch = dict(headless=not os.environ.get("ES_BROWSER_HEADED"),
                      args=["--no-sandbox", "--enable-unsafe-swiftshader"])
        if os.environ.get("ES_BROWSER_CHANNEL"):
            launch["channel"] = os.environ["ES_BROWSER_CHANNEL"]
        browser = p.chromium.launch(**launch)
        page = browser.new_page(viewport=dict(width=1440, height=1000), accept_downloads=True)
        log = []
        page.on("console", lambda m: m.type == "error" and log.append("console: " + m.text[:300]))
        page.on("pageerror", lambda e: log.append("script error: " + str(e)[:300]))
        page.on("response", lambda r: r.status >= 400 and log.append(f"HTTP {r.status}: {r.url}"))
        page.on("requestfailed", lambda r: log.append("request failed: " + r.url))

        def errors():
            return [m for m in log if not any(n in m for n in NOISE)]

        print("Start")
        answer = page.goto(base)
        settle(page, 1200)
        policy = answer.headers.get("content-security-policy", "")
        check("script-src 'self' 'sha256-" in policy and "unsafe-eval" not in policy,
              "the page comes with its Content-Security-Policy")
        version = page.evaluate("fetch('/api/health').then(r => r.json()).then(d => d.version || '')")
        from earthsys import api
        check(version == api.APP_VERSION, f"the server answers as version {api.APP_VERSION}")
        check(page.evaluate("typeof Plotly === 'object' && typeof window.ES === 'object'"),
              "Plotly and the application's scripts are loaded")

        print("Example project, every page")
        page.set_input_files("#fileImport", EXAMPLE)
        settle(page, 800)
        pages = page.evaluate("[...document.querySelectorAll('button.navitem')].map(b => b.dataset.page)")
        check(len(pages) >= 10, f"{len(pages)} pages in the navigation")
        for name in pages:
            page.click(f'button.navitem[data-page="{name}"]')
            page.wait_for_timeout(250)
        runs = page.evaluate("[...document.querySelectorAll('button[id$=\"Run\"]')].map(b => b.id)")
        ran = 0
        for rid in runs:
            if rid in SKIP_RUN or rid == "dRun":
                continue
            page.evaluate("id => document.getElementById(id).click()", rid)
            settle(page)
            ran += 1
        check(ran >= 15, f"{ran} calculations run")
        for name in pages:                       # plots are drawn when their page is shown
            page.click(f'button.navitem[data-page="{name}"]')
            page.wait_for_timeout(500)
        plots = page.evaluate("[...document.querySelectorAll('.js-plotly-plot')]"
                              ".filter(e => e.data && e.data.length).length")
        check(plots >= 12, f"{plots} plots drawn")
        page.click('button.navitem[data-page="numerical"]')
        page.wait_for_timeout(1500)
        check(page.evaluate("[...document.querySelectorAll('.js-plotly-plot')].some(e => e.data && "
                            "e.data.some(t => t.type === 'surface') && e.querySelector('.gl-container canvas'))"),
              "the surface plot is drawn (WebGL)")
        check(page.evaluate("!!document.querySelector('#nPlotGeo canvas')"), "the 3D view has its canvas")
        check(not errors(), "no error so far")

        print("Report")
        page.click('button.navitem[data-page="report"]')
        texts = {}
        for lang in ("en", "fa"):
            page.select_option("#rLang", lang)
            build_report(page)
            info = page.evaluate("""() => { const f = document.querySelector('#rFrame'), d = f.contentDocument;
                return { sandbox: f.getAttribute('sandbox') || '', rows: d.querySelectorAll('tr').length,
                         imgs: d.images.length, loaded: [...d.images].filter(i => i.naturalWidth > 0).length,
                         dir: d.documentElement.getAttribute('dir') || '', scripts: d.scripts.length,
                         styled: getComputedStyle(d.querySelector('h1')).fontSize !== '32px' }; }""")
            texts[lang] = info
            check(info["rows"] > 150 and info["styled"], f"report ({lang}): {info['rows']} table rows, styled")
            check(info["imgs"] > 0 and info["imgs"] == info["loaded"],
                  f"report ({lang}): all {info['imgs']} figures shown")
            check(info["scripts"] == 0 and "allow-scripts" not in info["sandbox"] and info["sandbox"],
                  f"report ({lang}): no script, and the frame would run none")
        check(texts["fa"]["dir"] == "rtl", "the Persian report is right-to-left")
        page.evaluate("() => { window.__printed = 0; "
                      "document.querySelector('#rFrame').contentWindow.print = () => { parent.__printed = 1; }; }")
        page.click("#rPrint")
        page.wait_for_timeout(600)
        check(page.evaluate("window.__printed") == 1, "Print prints the report frame")
        with page.expect_download(timeout=60_000) as got:
            page.click("#rDownload")
        with open(got.value.path(), encoding="utf-8") as fh:
            saved = fh.read()
        check("Content-Security-Policy" in saved[:600] and "<script" not in saved.lower(),
              "the downloaded report carries its policy and no script")

        print("Drawings")
        page.click('button.navitem[data-page="drawings"]')
        page.click("#dRun")
        settle(page, 1500)
        with page.expect_download(timeout=120_000) as got:
            page.click("#dPdf")
        with open(got.value.path(), "rb") as fh:
            check(fh.read(5) == b"%PDF-", "the drawing set downloads as a PDF")
        check(not errors(), "no error in the console, no refused or failed request")

        print("A project file full of markup")
        with open(EXAMPLE, encoding="utf-8") as fh:
            bad = poisoned(json.load(fh))
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "markup.json")
            with open(path, "w", encoding="utf-8") as fh:
                json.dump(bad, fh)
            page2 = browser.new_page(viewport=dict(width=1440, height=1000))
            page2.goto(base)
            settle(page2, 1000)
            page2.set_input_files("#fileImport", path)
            settle(page2, 800)
            for name in pages:
                page2.click(f'button.navitem[data-page="{name}"]')
                page2.wait_for_timeout(250)
            # and typed into every text box of the interface that holds a name
            typed = page2.evaluate("""(markup) => { let n = 0;
                for (const e of document.querySelectorAll('input[type=text], input:not([type]), textarea')) {
                    const v = e.value.trim();
                    if (!v || !isNaN(Number(v)) || /[;,|]/.test(v) || e.readOnly || e.disabled) continue;
                    e.value = markup; n += 1;
                    e.dispatchEvent(new Event('input', { bubbles: true }));
                    e.dispatchEvent(new Event('change', { bubbles: true }));
                }
                return n; }""", MARKUP)
            check(typed >= 5, f"markup typed into {typed} name boxes")
            for rid in runs:
                if rid not in SKIP_RUN:
                    page2.evaluate("id => document.getElementById(id).click()", rid)
                    settle(page2, 100)
            settle(page2, 1500)
            page2.click('button.navitem[data-page="report"]')
            build_report(page2)
            found = page2.evaluate("""() => { const d = document.querySelector('#rFrame').contentDocument;
                return { ran: window.__xss || 0, page: document.querySelectorAll('img[src="x"]').length,
                         report: d.querySelectorAll('img[src="x"], script').length,
                         shown: d.body.innerText.includes('<img src=x') }; }""")
            check(found["shown"], "the markup reaches the report, as text")
            check((found["ran"], found["page"], found["report"]) == (0, 0, 0),
                  "none of it is run, none is placed in the page or in the report as markup")

            print("If markup did get through")
            # the two safeguards behind the escaping, tried directly: markup put
            # into the page is refused by the policy, and into the report frame
            # by the frame
            page2.evaluate("""(markup) => { window.__xss = 0;
                document.body.insertAdjacentHTML('beforeend', markup);
                const s = document.createElement('script'); s.textContent = 'window.__xss = 3';
                document.body.appendChild(s); }""", MARKUP)
            page2.wait_for_timeout(800)
            check(page2.evaluate("window.__xss") == 0, "written into the page, it does not run (policy)")
            page2.evaluate("""(markup) => { window.__xss = 0; document.querySelector('#rFrame').srcdoc =
                markup.replaceAll('window.', 'parent.') + '<h1>x</h1>'; }""", MARKUP)
            page2.wait_for_timeout(1200)
            check(page2.evaluate("window.__xss") == 0, "written into the report frame, it does not run (sandbox)")
        browser.close()

    httpd.shutdown()
    httpd.server_close()
    for m in dict.fromkeys(errors()):
        print("    " + m)
    if problems:
        print(f"\n{len(problems)} problem(s).")
        return 1
    print("\nThe interface works in the browser.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
