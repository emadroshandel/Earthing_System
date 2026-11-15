/*
 * Earthing System — earthing system design to IEEE 80, IEC 60364, IEC 62305 and IEEE 142.
 * Copyright (C) 2026 Emad Roshandel
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT ANY
 * WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A
 * PARTICULAR PURPOSE. See the GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License along with
 * this program. If not, see <https://www.gnu.org/licenses/>.
 */

/* Earthing System — dual-mode boot.
 *
 * The same interface runs two ways:
 *
 *   server mode   python server.py serves this page and answers /api/* over HTTP
 *   browser mode  the page is opened from GitHub Pages with no server at all;
 *                 Pyodide runs the identical earthsys package inside the browser
 *                 and window.fetch is patched so that /api/* calls it directly.
 *                 Since 1.9.0 the engine runs in a background thread
 *                 (engine.js, a Web Worker), so the page keeps responding
 *                 while a large model is solved; where a browser refuses the
 *                 worker it runs on the page's own thread as before.
 *
 * app.js never learns which one it is in.
 */
'use strict';

window.ES = (function () {
  const isFile = location.protocol === 'file:';
  // In server mode the app is served from the site root; on GitHub Pages it
  // lives in /<repo>/web/, so assets one level up need a "../" prefix.
  const inWebFolder = /\/web\/?$/.test(location.pathname) ||
    /\/web\/index\.html$/.test(location.pathname);
  const base = inWebFolder ? '../' : '';

  return {
    base,
    mode: 'unknown',
    asset: p => base + p,
    ready: null,
  };
})();

(function () {
  const MODULES = [
    '__init__.py', 'materials.py', 'soil.py', 'conductor.py', 'faultcurrent.py',
    'ieee80.py', 'bem.py', 'iec60364.py', 'iec62305.py', 'ieee142.py',
    'airterm.py', 'earthpit.py', 'layered.py', 'transfer.py', 'tb781_waves.py', 'hf.py', 'standards.py',
    'studies.py', 'governing.py', 'parallel.py', 'dxfimport.py', 'powerfreq.py', 'earthtest.py', 'risk.py', 'spd.py', 'fuses.py', 'hmatrix.py', 'reasoning.py', 'report.py', 'cad.py', 'drawings.py', 'api.py',
  ];
  const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.28.3/full/';
  // Fingerprints (SHA-384) of the files of this exact Pyodide release (1.11.1).
  // Every one of them is checked by the browser before it is used, so a file
  // changed on the way from the CDN is refused instead of run.  The packages
  // (numpy) are checked by Pyodide itself against pyodide-lock.json, which is
  // one of the files below.  Changing PYODIDE to another release means
  // replacing all five:  openssl dgst -sha384 -binary FILE | openssl base64 -A
  const PYODIDE_SRI = {
    'pyodide.js': 'sha384-4X7gSPzQ4pHfjTE5aBEPJAQcHu55sciq+NWO3OUOZ3zHSJhn4te9CBjUyRSr+nei',
    'pyodide.asm.js': 'sha384-r0/vSQNahhZUJBO7ne5kqeNO4O9xSg658nGR6cGiQtzyIYSOfY9J8JUwOUdUMEkd',
    'pyodide.asm.wasm': 'sha384-nfuXSg0f8YmFmBVMelAoom75Yji4r0iU2RrxMHYAa+AIt0JGdHWbau1imflLNNEu',
    'pyodide-lock.json': 'sha384-kW8BHvD8flyCLy52v2Ca0t5mO5oCeKABys/zXNtKhH8+Mgxf/rnKFeksLsjy0y5Y',
    'python_stdlib.zip': 'sha384-3iWptIFECvk1VbDttuo8ZRZG8fk0MaHphrxgsJg6Rl40GnKqRLPRRuA7h+648E5D',
  };
  const REPO = 'https://github.com/emadroshandel/Earthing_System';
  // the worker sits next to this file, wherever the page is served from
  const SELF = (document.currentScript && document.currentScript.src) || '';
  const BOOTSTRAP = `
import sys, json
sys.path.insert(0, "/home/pyodide")
import earthsys.api as _api

def _call(path, payload_json):
    try:
        payload = json.loads(payload_json or "{}")
        return json.dumps(_api.dispatch(path, payload), allow_nan=False)
    except KeyError:
        return json.dumps({"error": "Unknown endpoint " + path})
    except Exception as exc:                     # surfaced in the interface
        return json.dumps({"error": "%s: %s" % (type(exc).__name__, exc)})
`;

  // Patch fetch so app.js keeps talking to "/api/..." exactly as before;
  // `call(path, body)` returns (a promise of) the engine's JSON text.
  function patchFetch(call) {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      const i = url.indexOf('/api/');
      if (i === -1) return nativeFetch(input, init);
      const path = url.slice(i).split('?')[0];
      if (path === '/api/health') {
        return new Response(JSON.stringify({ ok: true, browser: true }),
                            { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      const body = (init && init.body) || '{}';
      const out = await call(path, body);
      let parsed;
      try { parsed = JSON.parse(out); } catch (e) { parsed = { error: 'Bad engine response.' }; }
      return new Response(out, {
        status: parsed && parsed.error ? 400 : 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
  }

  function bootWorker() {
    return new Promise((resolve, reject) => {
      let w;
      try {
        if (!SELF || typeof Worker === 'undefined') throw new Error('no worker');
        w = new Worker(new URL('engine.js', SELF).href);
      } catch (e) { reject(e); return; }
      splash('Starting the calculation engine in your browser…',
             'This happens once; the files are then cached by the browser.', 5);
      const pending = new Map();
      let next = 1, started = false;
      w.onmessage = ev => {
        const m = ev.data || {};
        if (m.type === 'progress') splash(m.msg, m.sub, m.pct);
        else if (m.type === 'ready') {
          started = true;
          patchFetch((path, body) => new Promise(res => {
            const id = next++;
            pending.set(id, res);
            w.postMessage({ type: 'call', id, path, body });
          }));
          window.ES.worker = true;
          resolve();
        } else if (m.type === 'failed') {
          w.terminate();
          const e = new Error(m.error);
          e.code = m.code || '';
          reject(e);
        }
        else if (m.type === 'result') {
          const res = pending.get(m.id);
          pending.delete(m.id);
          if (res) res(m.out);
        }
      };
      w.onerror = ev => {
        const msg = (ev && ev.message) || 'The background engine stopped.';
        if (!started) { w.terminate(); reject(new Error(msg)); return; }
        // a crash after start: answer what is waiting rather than hang
        for (const res of pending.values()) res(JSON.stringify({ error: msg }));
        pending.clear();
      };
      const files = MODULES.map(m => [m, new URL(window.ES.asset('earthsys/' + m), location.href).href]);
      w.postMessage({ type: 'init', pyodide: PYODIDE, sri: PYODIDE_SRI, files, bootstrap: BOOTSTRAP });
    });
  }

  function splash(msg, sub, pct) {
    let el = document.getElementById('boot');
    if (!el) {
      el = document.createElement('div');
      el.id = 'boot';
      el.innerHTML = `<div class="bootbox">
        <div class="bootlogo">⏚</div>
        <h2>Earthing System</h2>
        <p id="bootmsg"></p>
        <div class="bootbar"><i id="bootbar"></i></div>
        <p class="bootsub" id="bootsub"></p></div>`;
      document.body.appendChild(el);
    }
    if (msg) document.getElementById('bootmsg').textContent = msg;
    if (sub !== undefined) document.getElementById('bootsub').textContent = sub;
    if (pct !== undefined) document.getElementById('bootbar').style.width = pct + '%';
  }

  function done() {
    const el = document.getElementById('boot');
    if (el) { el.style.opacity = '0'; setTimeout(() => el.remove(), 350); }
  }

  async function haveServer() {
    if (location.protocol === 'file:') return false;
    try {
      const r = await fetch('api/health', { method: 'GET' });
      if (!r.ok) return false;
      const j = await r.json();
      return !!j.ok;
    } catch (e) { return false; }
  }

  async function bootPyodide() {
    splash('Starting the calculation engine in your browser…',
           'This happens once; the files are then cached by the browser.', 5);

    // Every Pyodide file is fetched with its fingerprint (see PYODIDE_SRI);
    // the two scripts are run from the checked copy, not fetched again.
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = String((input && input.url) || input);
      if (url.startsWith(PYODIDE)) {
        const sri = PYODIDE_SRI[url.slice(PYODIDE.length).split(/[?#]/)[0]];
        if (sri) init = Object.assign({}, init, { integrity: sri });
      }
      return nativeFetch(input, init);
    };
    const runChecked = async name => {
      const r = await fetch(PYODIDE + name);
      if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + name);
      const u = URL.createObjectURL(new Blob([await r.blob()], { type: 'text/javascript' }));
      try {
        await new Promise((res, rej) => {
          const s = document.createElement('script');
          s.src = u;
          s.onload = res; s.onerror = () => rej(new Error('Could not run ' + name));
          document.head.appendChild(s);
        });
      } finally { URL.revokeObjectURL(u); }
    };

    let py;
    try {
      await runChecked('pyodide.js');
      splash('Loading Python…', 'about 10 MB, once', 20);
      await runChecked('pyodide.asm.js');
      // fetched here first: Pyodide waits for ever, without an error, when
      // its WebAssembly file is refused (see engine.js)
      await Promise.all(['pyodide.asm.wasm', 'pyodide-lock.json', 'python_stdlib.zip'].map(async name => {
        const r = await fetch(PYODIDE + name);
        if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + name);
        await r.arrayBuffer();
      }));
      py = await loadPyodide({ indexURL: PYODIDE });

      splash('Loading numpy…', 'needed by the boundary-element solver', 45);
      await py.loadPackage('numpy');
    } catch (err) {
      err.code = (await whyDownloadFailed(nativeFetch)) || 'download';
      throw err;
    }

    splash('Loading the Earthing System engine…', '', 70);
    py.FS.mkdirTree('/home/pyodide/earthsys');
    const texts = await Promise.all(MODULES.map(async m => {
      const r = await fetch(window.ES.asset('earthsys/' + m));
      if (!r.ok) throw new Error('Missing earthsys/' + m);
      return [m, await r.text()];
    }));
    for (const [name, src] of texts) {
      py.FS.writeFile('/home/pyodide/earthsys/' + name, src);
    }

    splash('Starting up…', '', 90);
    await py.runPythonAsync(BOOTSTRAP);
    const call = py.globals.get('_call');
    patchFetch((path, body) => call(path, body));

    window.ES.mode = 'browser';
    splash('Ready', '', 100);
    setTimeout(done, 250);
  }

  // Why the engine could not be downloaded: the page is offline, the CDN
  // cannot be reached from this network, or a file did not match its
  // fingerprint ('' when it is none of these).
  async function whyDownloadFailed(nativeFetch) {
    if (navigator.onLine === false) return 'offline';
    try {
      const r = await nativeFetch(PYODIDE + 'pyodide.js', { cache: 'no-store' });
      if (!r.ok) return 'blocked';
    } catch (e) { return 'blocked'; }
    try {
      await nativeFetch(PYODIDE + 'pyodide.js',
                        { cache: 'no-store', integrity: PYODIDE_SRI['pyodide.js'] });
    } catch (e) { return 'integrity'; }
    return '';
  }

  // The start-up failed: say why in plain words and what to do about it.
  function failed(err) {
    const WHY = {
      offline: ['You appear to be offline.',
        'This online version downloads Python and numpy (about 20 MB) from cdn.jsdelivr.net the ' +
        'first time it is opened, and afterwards whenever the browser has cleared its cache. ' +
        'Connect to the internet and try again.'],
      blocked: ['The calculation engine could not be downloaded.',
        'This network does not reach cdn.jsdelivr.net, where Python and numpy are fetched from. ' +
        'A company firewall, a filter or an ad blocker is the usual cause. Try another network, ' +
        'or allow cdn.jsdelivr.net.'],
      integrity: ['A downloaded file failed its integrity check.',
        'A file received from cdn.jsdelivr.net is not the one this version of Earthing System ' +
        'expects, so it was not run. This can be a faulty network or proxy that alters files. ' +
        'Try again on another network; if it persists, please report it.'],
      download: ['The calculation engine could not be downloaded.',
        'A file from cdn.jsdelivr.net did not arrive complete or did not pass its integrity ' +
        'check, so it was not run. This is usually a brief network fault: try again.'],
    };
    const [title, text] = WHY[err && err.code] || ['The calculation engine could not start.',
      'Your browser may be too old for WebAssembly, or may have run out of memory.'];
    splash(title, '', 100);
    const box = document.querySelector('#boot .bootbox');
    const el = document.getElementById('boot');
    if (!box || !el) return;
    el.classList.add('failed');
    el.setAttribute('role', 'alert');
    const d = document.createElement('div');
    d.className = 'bootfail';
    const p = document.createElement('p');
    p.textContent = text;
    const local = document.createElement('p');
    local.append('The installed version needs no connection at all: ');
    const a = document.createElement('a');
    a.href = REPO + '#2-install';
    a.textContent = 'download Earthing System and run it on your computer';
    local.append(a, '.');
    const again = document.createElement('button');
    again.type = 'button';
    again.textContent = 'Try again';
    again.addEventListener('click', () => location.reload());
    const detail = document.createElement('p');
    detail.className = 'bootsub';
    detail.textContent = 'Technical detail: ' + ((err && err.message) || String(err));
    d.append(p, local, again, detail);
    box.appendChild(d);
  }

  window.ES.ready = (async () => {
    if (await haveServer()) {
      window.ES.mode = 'server';
      return;
    }
    try {
      try {
        await bootWorker();
        window.ES.mode = 'browser';
        splash('Ready', '', 100);
        setTimeout(done, 250);
      } catch (werr) {
        // a download failure would only repeat on the page's own thread
        if (werr && werr.code) throw werr;
        // no worker (or it could not start): the page's own thread
        console.warn('Background engine unavailable, running on the page thread:', werr);
        await bootPyodide();
      }
    } catch (err) {
      failed(err);
      throw err;
    }
  })();
})();
