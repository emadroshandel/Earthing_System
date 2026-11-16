"""1.13.3: the interface's JavaScript is free of undefined and unused names,
and the browser check (tests/browser_check.py) is in order.  The lint itself
needs Node and the browser check a browser; both run in the tests workflow.
What can be checked with Python alone is checked here."""
import os
import re
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, HERE)

WEB = os.path.join(ROOT, "web")
TOP = re.compile(r"^(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)", re.M)


def _read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as fh:
        return fh.read()


def _code(text):
    """JavaScript without its comments (near enough for counting names)."""
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    return re.sub(r"(^|[\s;{}(,])//[^\n]*", r"\1", text)


class TestJavaScript(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.files = {f: _read("web", f) for f in sorted(os.listdir(WEB)) if f.endswith(".js")}

    def test_every_top_level_name_is_used(self):
        # the files share one global scope, so a linter that reads them one by
        # one cannot tell; this reads them together with the page
        everything = "\n".join(_code(t) for t in self.files.values()) + _read("web", "index.html")
        names, unused = 0, []
        for name, text in self.files.items():
            for m in TOP.finditer(text):
                names += 1
                uses = len(re.findall(r"(?<![\w$.])" + re.escape(m.group(1)) + r"(?![\w$])", everything))
                if uses <= 1:
                    unused.append(f"{name}: {m.group(1)}")
        self.assertGreater(names, 60)
        self.assertEqual(unused, [])

    def test_strict_mode(self):
        for name, text in self.files.items():
            if name != "grid3d.js":                      # a module is strict by definition
                self.assertRegex(text, r"(?m)^\s*['\"]use strict['\"];", name)

    def test_lint_configuration(self):
        cfg = _read("eslint.config.mjs")
        self.assertIn("'no-undef': 'error'", cfg)
        self.assertIn("'no-unused-vars': ['error'", cfg)
        self.assertIn("ignores: ['web/vendor/**']", cfg)
        # every script the page loads is one the configuration reads
        page = _read("web", "index.html")
        for src in re.findall(r'<script[^>]*\ssrc="([^"]+)"', page):
            if not src.startswith("vendor/"):
                self.assertIn(src, self.files, src)


class TestBrowserCheck(unittest.TestCase):

    def test_it_is_not_taken_for_a_unit_test(self):
        self.assertTrue(os.path.isfile(os.path.join(HERE, "browser_check.py")))
        self.assertFalse("browser_check.py".startswith("test"))

    def test_the_project_full_of_markup(self):
        import browser_check as bc
        import json
        with open(bc.EXAMPLE, encoding="utf-8") as fh:
            good = json.load(fh)
        bad = bc.poisoned(good)
        self.assertEqual(bad["app"], good["app"])
        inp, out = good["inputs"], bad["inputs"]
        self.assertEqual(set(inp), set(out))
        self.assertEqual(out["projName"], bc.MARKUP)                 # a name
        self.assertEqual(out["rEngineer"], bc.MARKUP)
        self.assertEqual(out["gLx"], inp["gLx"])                     # a number
        self.assertEqual(out["gShape"], inp["gShape"])               # a choice
        self.assertEqual(out["cIecInst"], inp["cIecInst"])
        self.assertEqual(out["rLang"], inp["rLang"])
        changed = sum(1 for k in inp if inp[k] != out[k])
        self.assertGreaterEqual(changed, 3)
        self.assertIn("onerror", bc.MARKUP)
        self.assertIn("<script>", bc.MARKUP)

    def test_what_it_ignores(self):
        import browser_check as bc
        # only messages of the browser's own graphics layer; none that could hide a refusal
        for word in bc.NOISE:
            self.assertNotIn("Content Security", word)
            self.assertNotIn("Refused", word)
        self.assertEqual(bc.SKIP_RUN, {"opRun"})


if __name__ == "__main__":
    unittest.main()
