#!/usr/bin/env python3
# Earthing System — earthing system design to IEEE 80, IEC 60364, IEC 62305 and IEEE 142.
# Copyright (C) 2026 Emad Roshandel
#
# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version.
#
# This program is distributed in the hope that it will be useful, but WITHOUT ANY
# WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A
# PARTICULAR PURPOSE. See the GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License along with
# this program. If not, see <https://www.gnu.org/licenses/>.

"""
Earthing System — local application server.

Runs a small HTTP server from the Python standard library (no web framework
required), serving the browser interface from ./web and a JSON API backed by
the earthsys calculation package.

    python server.py                 # start and open a browser
    python server.py --port 8800     # choose the port
    python server.py --no-browser    # headless
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import mimetypes
import os
import re
import socket
import sys
import threading
import traceback
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, unquote

BASE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(BASE, "web")
sys.path.insert(0, BASE)

from earthsys import bem                                      # noqa: E402
from earthsys.api import APP_VERSION, OUTPUTS, ROUTES, clean  # noqa: E402

# The largest request body accepted (a DXF import is the biggest real one).
MAX_BODY = 64 * 1024 * 1024

# ---------------------------------------------------------------------------
# Who may talk to the server (1.11.1)
# ---------------------------------------------------------------------------
# The server listens on the loopback address only, so every genuine request
# comes from this computer and names it as 127.0.0.1, localhost or [::1] in its
# Host header, whatever the port.  A request naming any other host was sent by
# a web page that pointed its own domain at 127.0.0.1 (DNS rebinding); a POST
# whose Origin is another site was sent by a page open in another tab.  Both
# are refused.  Nothing here depends on the machine, the operating system or
# the browser.  EARTHSYS_ALLOW_HOSTS (comma-separated host names) adds names
# for the rare case of reaching the server through a tunnel or a proxy.
LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}


def _allowed_hosts():
    extra = os.environ.get("EARTHSYS_ALLOW_HOSTS", "")
    return LOCAL_HOSTS | {h.strip().lower().strip("[]") for h in extra.split(",") if h.strip()}


def _hostname(value):
    """Host name of a Host header or an Origin, lower case, without port or
    brackets; None when it cannot be read."""
    value = (value or "").strip()
    if not value:
        return None
    try:
        return (urlparse(value if "//" in value else "//" + value).hostname or "").lower() or None
    except ValueError:
        return None


def host_allowed(host_header):
    return _hostname(host_header) in _allowed_hosts()


def origin_allowed(origin_header):
    """True when the request was not sent by another web site.  Browsers add
    Origin to every cross-site POST; a request without one (the desktop
    window on some platforms, a script, curl) is local by construction."""
    if not origin_header:
        return True
    return _hostname(origin_header) in _allowed_hosts()


def _inside(root, full):
    """True when the file `full` lies inside the folder `root`."""
    root = os.path.realpath(root)
    full = os.path.realpath(full)
    try:
        return os.path.commonpath([root, full]) == root and full != root
    except ValueError:                       # different drives on Windows
        return False


# ---------------------------------------------------------------------------
# What the browser may run (1.13.2)
# ---------------------------------------------------------------------------
# Every answer carries a Content-Security-Policy.  The interface may run the
# scripts in web/ and nothing else: no script written into the page, no script
# from another site, no eval.  The one script block in index.html that the
# browser must read in place — the import map of the 3D view — is admitted by
# its SHA-256, computed from the file itself so that the two cannot drift
# apart.  Styles written in the page are allowed (the interface and Plotly
# set them), and pictures may be embedded data.  Files under /outputs/ and
# /docs/ are documents, not parts of the program: opened directly they may run
# no script at all, so a report or an SVG drawing built from a project file
# received from someone else cannot act as the application.
# EARTHSYS_NO_CSP=1 leaves the header out, should a browser object to it.
_INLINE = re.compile(r"<script\b([^>]*)>(.*?)</script>", re.S | re.I)


def inline_script_hashes(html_text):
    """CSP source expressions ('sha256-…') for the inline scripts of a page
    that the browser acts on: every one without src, except data blocks
    (type application/ld+json and the like), which are never run."""
    out = []
    for attrs, body in _INLINE.findall(html_text):
        if re.search(r"\bsrc\s*=", attrs, re.I):
            continue
        m = re.search(r"\btype\s*=\s*[\"']?([^\"'\s>]+)", attrs, re.I)
        kind = (m.group(1) if m else "text/javascript").lower()
        if kind not in ("text/javascript", "application/javascript", "module", "importmap"):
            continue
        digest = hashlib.sha256(body.encode("utf-8")).digest()
        out.append("'sha256-" + base64.b64encode(digest).decode("ascii") + "'")
    return out


def app_csp(html_text):
    """The policy sent with the interface."""
    scripts = " ".join(["'self'"] + inline_script_hashes(html_text))
    return ("default-src 'self'; script-src " + scripts + "; style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; "
            "worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; "
            "frame-ancestors 'self'")


# a document: its own styles and embedded pictures, nothing that runs
DOCUMENT_CSP = ("default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; "
                "font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'")
# anything else (JSON, scripts, pictures): inert if a browser is made to show it
DATA_CSP = "default-src 'none'; frame-ancestors 'none'"


# ---------------------------------------------------------------------------
# HTTP handler
# ---------------------------------------------------------------------------

class Handler(BaseHTTPRequestHandler):
    server_version = f"EarthingSystem/{APP_VERSION}"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        if os.environ.get("EARTHSYS_VERBOSE"):
            sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    # -- helpers ----------------------------------------------------------
    def _send(self, code, body: bytes, ctype="application/json; charset=utf-8",
              extra=None, csp=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if not os.environ.get("EARTHSYS_NO_CSP"):
            self.send_header("Content-Security-Policy", csp or DATA_CSP)
        if self.close_connection:
            self.send_header("Connection", "close")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _json(self, code, payload):
        self._send(code, json.dumps(clean(payload), ensure_ascii=False,
                                    allow_nan=False).encode("utf-8"))

    def _refused(self):
        """Answer 403 and return True unless the request comes from this
        computer (see LOCAL_HOSTS above)."""
        ok_host = host_allowed(self.headers.get("Host"))
        ok_origin = self.command == "GET" or origin_allowed(self.headers.get("Origin"))
        if not (ok_host and ok_origin):
            self.close_connection = True         # the body, if any, is not read
        if not ok_host:
            self._json(403, dict(error="This server answers only on 127.0.0.1 / localhost."))
            return True
        if not ok_origin:
            self._json(403, dict(error="Requests from other web sites are not accepted."))
            return True
        return False

    # -- routing ----------------------------------------------------------
    def do_GET(self):
        if self._refused():
            return
        path = unquote(urlparse(self.path).path)
        if path in ("/api/meta", "/api/project/list"):
            try:
                self._json(200, ROUTES[path]({}))
            except Exception as exc:
                self._json(500, dict(error=str(exc)))
            return
        if path == "/api/health":
            self._json(200, dict(ok=True, version=APP_VERSION,
                                 numpy=bem.HAVE_NUMPY))
            return
        if path.startswith("/outputs/"):
            return self._static(OUTPUTS, path[len("/outputs/"):])
        if path.startswith("/docs/"):
            return self._static(os.path.join(BASE, "docs"), path[len("/docs/"):])
        if path == "/":
            path = "/index.html"
        self._static(WEB, path.lstrip("/"))

    def do_POST(self):
        if self._refused():
            return
        path = unquote(urlparse(self.path).path)
        fn = ROUTES.get(path)
        if not fn:
            return self._json(404, dict(error=f"Unknown endpoint {path}"))
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            n = -1
        if n < 0 or n > MAX_BODY:
            self.close_connection = True
            return self._json(413 if n > MAX_BODY else 400,
                              dict(error="The request is too large or has no valid length."))
        try:
            payload = json.loads(self.rfile.read(n) or b"{}")
        except Exception as exc:
            return self._json(400, dict(error=f"Bad JSON: {exc}"))
        if not isinstance(payload, dict):
            return self._json(400, dict(error="The request body must be a JSON object "
                                              "({\"name\": value, ...})."))
        try:
            self._json(200, fn(payload))
        except Exception as exc:
            if os.environ.get("EARTHSYS_VERBOSE"):
                traceback.print_exc()
            # Validation errors (ValueError) carry a readable message.  Anything
            # else is an input the checks did not anticipate: say so plainly,
            # and do not send server file paths to the browser (1.3.5).
            msg = str(exc) if isinstance(exc, ValueError) else (
                f"The calculation could not be completed with these inputs "
                f"({type(exc).__name__}: {exc}). Check for zero, negative or "
                f"missing values.")
            self._json(400, dict(error=msg, type=type(exc).__name__))

    def _static(self, root, rel):
        rel = rel.replace("\\", "/")
        full = os.path.normpath(os.path.join(root, rel))
        if not _inside(root, full) or not os.path.isfile(full):
            return self._send(404, b"Not found", "text/plain; charset=utf-8")
        # The Windows registry often maps .js to text/plain, and browsers refuse
        # to run an ES module (the three.js view) served with that type, so the
        # web types are fixed here rather than taken from the system (1.10.0).
        ext = os.path.splitext(full)[1].lower()
        ctype = {".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
                 ".html": "text/html", ".svg": "image/svg+xml", ".json": "application/json",
                 ".wasm": "application/wasm"}.get(ext) or \
            mimetypes.guess_type(full)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript",
                                                  "application/json"):
            ctype += "; charset=utf-8"
        with open(full, "rb") as fh:
            body = fh.read()
        if root != WEB:
            csp = DOCUMENT_CSP                   # /outputs/ and /docs/
        elif ext == ".html":
            # read with the page, so the import map's hash is that of the file sent
            csp = app_csp(body.decode("utf-8", "replace"))
        else:
            csp = DATA_CSP
        self._send(200, body, ctype, csp=csp)


def free_port(preferred=8765):
    for port in [preferred] + list(range(preferred + 1, preferred + 40)):
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    return 0


def serve(port=None, open_browser=True, quiet=False):
    port = port or free_port()
    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    url = f"http://127.0.0.1:{port}/"
    if not quiet:
        print("=" * 62)
        print(f"  Earthing System {APP_VERSION} — earthing system design")
        print(f"  Open in your browser:  {url}")
        np_state = "yes" if bem.HAVE_NUMPY else "NO — numerical solver disabled"
        print("  numpy available: " + np_state)
        print("  Press Ctrl+C to stop.")
        print("=" * 62)
    if open_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        httpd.server_close()
    return url


def main():
    ap = argparse.ArgumentParser(description="Earthing System local server")
    ap.add_argument("--port", type=int, default=None)
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--quiet", action="store_true")
    a = ap.parse_args()
    serve(a.port, not a.no_browser, a.quiet)


if __name__ == "__main__":
    main()
