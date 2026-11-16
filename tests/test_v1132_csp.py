"""1.13.2: what the browser may run.  The interface runs its own scripts only
(Content-Security-Policy on every answer of the local server), the report is
shown in a frame where no script runs and carries the same rule in itself, and
the sources are free of unused names."""
import base64
import hashlib
import http.client
import json
import os
import re
import sys
import threading
import unittest
from http.server import ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

import server                                  # noqa: E402
from earthsys import report                    # noqa: E402


def _read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as fh:
        return fh.read()


def _directives(policy):
    out = {}
    for part in policy.split(";"):
        words = part.split()
        if words:
            out[words[0]] = words[1:]
    return out


class TestPolicy(unittest.TestCase):

    def test_the_import_map_is_admitted_by_its_hash(self):
        page = _read("web", "index.html")
        m = re.search(r'<script type="importmap">(.*?)</script>', page, re.S)
        want = "'sha256-" + base64.b64encode(hashlib.sha256(m.group(1).encode()).digest()).decode() + "'"
        # the only inline script the browser acts on; the JSON-LD block is data
        self.assertEqual(server.inline_script_hashes(page), [want])
        self.assertIn('<script type="application/ld+json">', page)

    def test_which_inline_scripts_count(self):
        h = server.inline_script_hashes
        self.assertEqual(h('<script src="a.js"></script><script type="application/ld+json">{}</script>'), [])
        self.assertEqual(len(h("<script>x()</script><SCRIPT type=module>y()</SCRIPT>")), 2)
        self.assertEqual(h("<script>x()</script>"),
                         ["'sha256-" + base64.b64encode(hashlib.sha256(b"x()").digest()).decode() + "'"])
        # a changed script has another hash: it would not run
        self.assertNotEqual(h("<script>x()</script>"), h("<script>x();</script>"))

    def test_the_interface_runs_its_own_scripts_only(self):
        d = _directives(server.app_csp(_read("web", "index.html")))
        self.assertEqual(d["default-src"], ["'self'"])
        self.assertEqual(d["script-src"][0], "'self'")
        self.assertEqual(len(d["script-src"]), 2)
        for word in d["script-src"]:
            self.assertNotIn("unsafe", word)
            self.assertNotIn("http", word)
            self.assertNotIn("*", word)
        self.assertEqual(d["object-src"], ["'none'"])
        self.assertEqual(d["base-uri"], ["'self'"])
        self.assertEqual(d["connect-src"], ["'self'"])
        self.assertEqual(d["frame-ancestors"], ["'self'"])

    def test_documents_and_data_run_nothing(self):
        for policy in (server.DOCUMENT_CSP, server.DATA_CSP, report.REPORT_CSP):
            d = _directives(policy)
            self.assertEqual(d["default-src"], ["'none'"])
            self.assertNotIn("script-src", d)

    def test_the_interface_needs_nothing_the_policy_refuses(self):
        page = _read("web", "index.html")
        # no handler written in the markup, no script from elsewhere
        self.assertIsNone(re.search(r"<[^>]+\son[a-z]+\s*=", page))
        for src in re.findall(r"<script[^>]*\ssrc=[\"']([^\"']+)", page):
            self.assertNotRegex(src, r"^(https?:)?//")
        own = [f for f in os.listdir(os.path.join(ROOT, "web")) if f.endswith(".js")]
        self.assertGreater(len(own), 8)
        for name in own:
            text = _read("web", name)
            if name not in ("boot.js", "engine.js"):       # these two start the online engine
                self.assertIsNone(re.search(r"\beval\s*\(|new Function\s*\(", text), name)
            self.assertIsNone(re.search(r"[\"'`\s]on[a-z]{4,12}=[\"'\\]", text), name)


class TestReportFrame(unittest.TestCase):

    def test_the_frame_runs_no_script(self):
        page = _read("web", "index.html")
        tag = re.search(r'<iframe id="rFrame"[^>]*>', page).group(0)
        sandbox = re.search(r'sandbox="([^"]*)"', tag).group(1).split()
        self.assertNotIn("allow-scripts", sandbox)
        self.assertNotIn("allow-top-navigation", sandbox)
        self.assertNotIn("allow-popups", sandbox)
        self.assertIn("allow-modals", sandbox)            # printing
        self.assertIn("title=", tag)

    def test_the_report_is_not_written_into_a_window_of_the_application(self):
        app = _read("web", "app.js")
        self.assertNotIn("document.write", app)
        self.assertIn("$('#rFrame').contentWindow", app)
        self.assertIn("$('#rFrame').srcdoc = r.html", app)

    def test_the_report_carries_its_own_policy(self):
        with open(os.path.join(HERE, "data_report_state.json"), encoding="utf-8") as fh:
            state = json.load(fh)
        for lang in ("en", "fa"):
            h = report.build(state, lang)
            head = h[:h.index("</head>")]
            self.assertIn('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; '
                          'style-src \'unsafe-inline\'; img-src data:">', head)
            # before anything that could load
            self.assertLess(head.index("Content-Security-Policy"), head.index("<title>"))
            self.assertNotIn("<script", h.lower())
            self.assertIsNone(re.search(r"<link\b|@import|url\(\s*['\"]?https?:", h))


class TestServerHeaders(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def get(self, path, method="GET", body=None, host=None):
        con = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        headers = {"Host": host or f"127.0.0.1:{self.port}"}
        if body is not None:
            headers["Content-Type"] = "application/json"
        con.request(method, path, body=body, headers=headers)
        r = con.getresponse()
        r.read()
        con.close()
        return r.status, r.getheader("Content-Security-Policy"), r.getheader("X-Content-Type-Options")

    def test_the_page(self):
        want = server.app_csp(_read("web", "index.html"))
        for path in ("/", "/index.html"):
            self.assertEqual(self.get(path), (200, want, "nosniff"))

    def test_everything_else(self):
        for path in ("/app.js", "/styles.css", "/vendor/plotly.min.js", "/api/health", "/api/meta",
                     "/nothing-here"):
            status, csp, sniff = self.get(path)
            self.assertEqual((csp, sniff), (server.DATA_CSP, "nosniff"), path)
        self.assertEqual(self.get("/docs/THEORY.md")[:2], (200, server.DOCUMENT_CSP))
        self.assertEqual(self.get("/docs/figures/nothing.svg")[1], server.DATA_CSP)      # 404
        # answers to POST, and refusals
        self.assertEqual(self.get("/api/soil/uniform", "POST", "{}")[1:], (server.DATA_CSP, "nosniff"))
        self.assertEqual(self.get("/", host="evil.example"), (403, server.DATA_CSP, "nosniff"))

    def test_a_file_in_outputs_is_a_document(self):
        import tempfile
        keep = server.OUTPUTS
        with tempfile.TemporaryDirectory() as tmp:
            server.OUTPUTS = tmp
            try:
                with open(os.path.join(tmp, "drawing.svg"), "w", encoding="utf-8") as fh:
                    fh.write('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
                self.assertEqual(self.get("/outputs/drawing.svg"), (200, server.DOCUMENT_CSP, "nosniff"))
            finally:
                server.OUTPUTS = keep

    def test_the_switch(self):
        os.environ["EARTHSYS_NO_CSP"] = "1"
        try:
            self.assertEqual(self.get("/"), (200, None, "nosniff"))
        finally:
            del os.environ["EARTHSYS_NO_CSP"]
        self.assertIsNotNone(self.get("/")[1])


class TestSources(unittest.TestCase):

    def test_lint_configuration(self):
        cfg = _read("ruff.toml")
        self.assertIn('select = ["E9", "F"]', cfg)

    def test_no_unused_names(self):
        # the same check as the lint job, with the standard library alone:
        # every name a module imports at the top is used in it
        import ast
        bad = []
        for folder in ("earthsys", "tests", "."):
            for name in sorted(os.listdir(os.path.join(ROOT, folder))):
                if not name.endswith(".py"):
                    continue
                text = _read(folder, name)
                tree = ast.parse(text)
                used = {n.id for n in ast.walk(tree) if isinstance(n, ast.Name)} | \
                       {n.value.id for n in ast.walk(tree)
                        if isinstance(n, ast.Attribute) and isinstance(n.value, ast.Name)}
                exported = set()
                for node in tree.body:
                    if isinstance(node, ast.Assign) and any(getattr(t, "id", "") == "__all__"
                                                            for t in node.targets):
                        exported = {e.value for e in node.value.elts}
                lines = text.splitlines()
                for node in tree.body:
                    if not isinstance(node, (ast.Import, ast.ImportFrom)):
                        continue
                    if isinstance(node, ast.ImportFrom) and node.module == "__future__":
                        continue
                    if "noqa: F401" in lines[node.lineno - 1] or "noqa: F401" in lines[node.end_lineno - 1]:
                        continue
                    for a in node.names:
                        local = (a.asname or a.name).split(".")[0]
                        if local != "*" and local not in used and local not in exported \
                                and not (name == "__init__.py"):
                            bad.append(f"{folder}/{name}:{node.lineno} {local}")
        self.assertEqual(bad, [])


if __name__ == "__main__":
    unittest.main()
