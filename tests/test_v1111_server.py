"""1.11.1: who may talk to the local server, where static files may come from,
what a request body may be, and which file names a project may take."""
import http.client
import json
import os
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import server                                  # noqa: E402
from earthsys import api                       # noqa: E402


class LocalServer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls._projects = api.PROJECTS
        api.PROJECTS = os.path.join(cls.tmp.name, "projects")
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        api.PROJECTS = cls._projects
        cls.tmp.cleanup()

    def ask(self, method, path, body=None, raw=None, **headers):
        con = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        con.putrequest(method, path, skip_host=True)
        con.putheader("Host", headers.pop("Host", f"127.0.0.1:{self.port}"))
        for k, v in headers.items():
            con.putheader(k, v)
        if data is not None:
            con.putheader("Content-Length", str(len(data)))
        con.endheaders(data)
        r = con.getresponse()
        text = r.read()
        con.close()
        return r.status, text

    # -- the Host header ---------------------------------------------------
    def test_every_way_of_naming_this_computer_is_accepted(self):
        for host in (f"127.0.0.1:{self.port}", f"localhost:{self.port}", f"LOCALHOST:{self.port}",
                     f"[::1]:{self.port}", "127.0.0.1", "localhost"):
            status, text = self.ask("GET", "/api/health", Host=host)
            self.assertEqual(status, 200, host)
            self.assertTrue(json.loads(text)["ok"])

    def test_another_host_name_is_refused(self):
        for host in (f"evil.example:{self.port}", "evil.example", f"127.0.0.1.evil.example:{self.port}",
                     f"localhost.evil.example:{self.port}", "192.168.1.20:8765", ""):
            for path in ("/api/health", "/api/project/list", "/", "/app.js"):
                self.assertEqual(self.ask("GET", path, Host=host)[0], 403, (host, path))
            self.assertEqual(self.ask("POST", "/api/project/save",
                                      body=dict(name="x", data={}), Host=host)[0], 403, host)
        self.assertFalse(os.path.exists(os.path.join(api.PROJECTS, "x.json")))

    def test_extra_host_names_can_be_allowed(self):
        os.environ["EARTHSYS_ALLOW_HOSTS"] = "earthing.lan, Tunnel.Example"
        try:
            self.assertEqual(self.ask("GET", "/api/health", Host="earthing.lan:9000")[0], 200)
            self.assertEqual(self.ask("GET", "/api/health", Host="tunnel.example")[0], 200)
            self.assertEqual(self.ask("GET", "/api/health", Host="other.example")[0], 403)
        finally:
            del os.environ["EARTHSYS_ALLOW_HOSTS"]
        self.assertEqual(self.ask("GET", "/api/health", Host="earthing.lan:9000")[0], 403)

    # -- the Origin header -------------------------------------------------
    def test_the_applications_own_pages_may_post(self):
        for origin in (f"http://127.0.0.1:{self.port}", f"http://localhost:{self.port}",
                       f"http://[::1]:{self.port}", None):
            h = dict(Origin=origin) if origin else {}
            status, text = self.ask("POST", "/api/conductor", body={}, **h)
            self.assertEqual(status, 400, origin)            # reached the calculation
            self.assertIn("required", json.loads(text)["error"])

    def test_another_site_may_not_post(self):
        for origin in ("http://evil.example", "https://evil.example:8765", "null",
                       "http://127.0.0.1.evil.example"):
            for ctype in ("text/plain", "application/json"):
                status, _ = self.ask("POST", "/api/project/save", body=dict(name="csrf", data={}),
                                     Origin=origin, **{"Content-Type": ctype})
                self.assertEqual(status, 403, origin)
        self.assertFalse(os.path.exists(os.path.join(api.PROJECTS, "csrf.json")))

    def test_a_refused_post_closes_the_connection(self):
        # the body was not read, so the connection must not be reused
        con = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        con.request("POST", "/api/project/save", body=b'{"name": "x"}',
                    headers={"Origin": "http://evil.example"})
        r = con.getresponse()
        r.read()
        self.assertEqual(r.status, 403)
        self.assertEqual((r.getheader("Connection") or "").lower(), "close")
        con.close()

    # -- static files ------------------------------------------------------
    def test_the_interface_and_the_theory_are_served(self):
        for path in ("/", "/index.html", "/app.js", "/vendor/plotly.min.js", "/docs/THEORY.md"):
            self.assertEqual(self.ask("GET", path)[0], 200, path)

    def test_nothing_outside_the_served_folders(self):
        for path in ("/../server.py", "/docs/../server.py", "/..%2fserver.py", "/%2e%2e/server.py",
                     "/docs/..%5cserver.py", "/outputs/../README.md", "/docs/", "/"  + "../" * 8 + "etc/passwd"):
            self.assertEqual(self.ask("GET", path)[0], 404, path)

    def test_a_sibling_folder_with_the_same_prefix_is_not_served(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = os.path.join(tmp, "web")
            sibling = os.path.join(tmp, "web_private")
            os.makedirs(root)
            os.makedirs(sibling)
            for folder in (root, sibling):
                with open(os.path.join(folder, "a.txt"), "w") as fh:
                    fh.write("x")
            self.assertTrue(server._inside(root, os.path.join(root, "a.txt")))
            self.assertFalse(server._inside(root, os.path.join(sibling, "a.txt")))
            self.assertFalse(server._inside(root, os.path.normpath(os.path.join(root, "../web_private/a.txt"))))
            self.assertFalse(server._inside(root, root))

    # -- the request body --------------------------------------------------
    def test_a_body_that_is_not_an_object_is_named_as_such(self):
        for raw in (b"[1, 2]", b'"text"', b"3", b"null", b"true"):
            status, text = self.ask("POST", "/api/fault", raw=raw)
            self.assertEqual(status, 400, raw)
            err = json.loads(text)["error"]
            self.assertIn("JSON object", err)
            self.assertNotIn("attribute", err)

    def test_bad_json_and_bad_lengths(self):
        self.assertEqual(self.ask("POST", "/api/fault", raw=b"{not json")[0], 400)
        con = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        con.putrequest("POST", "/api/fault")
        con.putheader("Content-Length", str(server.MAX_BODY + 1))
        con.endheaders()
        self.assertEqual(con.getresponse().status, 413)
        con.close()

    def test_the_browser_engine_gives_the_same_message(self):
        with self.assertRaises(ValueError) as cm:
            api.dispatch("/api/fault", [1, 2])
        self.assertIn("JSON object", str(cm.exception))
        with self.assertRaises(ValueError):            # empty object: reaches the checks
            api.dispatch("/api/conductor", None)

    # -- project file names ------------------------------------------------
    def test_names_are_made_safe_on_every_system(self):
        for given, want in (("..", "project.json"), (".", "project.json"), ("", "project.json"),
                            (None, "project.json"), ("   ", "project.json"), ("...json", "project.json"),
                            ("CON", "_CON.json"), ("con.json", "_con.json"), ("nul", "_nul.json"),
                            ("COM1", "_COM1.json"), ("LPT9.json", "_LPT9.json"), ("aux.backup", "_aux.backup.json"),
                            ("CONTROL ROOM", "CONTROL ROOM.json"), ("Substation 63/20 kV", "Substation 63_20 kV.json"),
                            ("a<b>c:d|e?f*g\"h", "a_b_c_d_e_f_g_h.json"), ("../../evil", "_.._evil.json"),
                            ("..\\..\\evil.json", "_.._evil.json"), ("C:\\Users\\x\\plant", "C__Users_x_plant.json"),
                            ("trailing. . ", "trailing.json"), ("پست ۶۳ کیلوولت", "پست ۶۳ کیلوولت.json"),
                            ("villa_TT.json", "villa_TT.json"), (42, "42.json")):
            self.assertEqual(api._safe_filename(given, "project", ".json"), want, repr(given))
        self.assertLessEqual(len(api._safe_filename("x" * 500, "project", ".json")), 125)

    def test_save_list_and_open_a_project(self):
        for given in ("..", "CON", "پست ۶۳", "plant A"):
            status, text = self.ask("POST", "/api/project/save", body=dict(name=given, data=dict(a=1)))
            self.assertEqual(status, 200)
            saved = json.loads(text)["name"]
            self.assertTrue(os.path.isfile(os.path.join(api.PROJECTS, saved)))
            self.assertEqual(os.path.dirname(os.path.realpath(os.path.join(api.PROJECTS, saved))),
                             os.path.realpath(api.PROJECTS))
            status, text = self.ask("POST", "/api/project/load", body=dict(name=saved))
            self.assertEqual((status, json.loads(text)["data"]), (200, dict(a=1)))
        names = {p["name"] for p in json.loads(self.ask("GET", "/api/project/list")[1])["projects"]}
        self.assertEqual(names, {"project.json", "_CON.json", "پست ۶۳.json", "plant A.json"})
        self.assertEqual(self.ask("POST", "/api/project/load", body=dict(name=["x"]))[0], 400)


if __name__ == "__main__":
    unittest.main()
