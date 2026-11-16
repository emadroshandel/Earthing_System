// Lint for the interface, as the "lint" job of .github/workflows/tests.yml runs it:
//     npx --yes eslint@10 web
// Only what is certainly a mistake: a name that is not defined anywhere, and a
// variable or function inside a function that is never used.  Style is not
// checked.  The files in web/ are plain scripts that share one global scope, so
// the names each of them declares at the top level are collected here and made
// known to all; whether a top-level function is used at all is checked across
// the files by tests/test_v1133_interface.py.
import { readFileSync, readdirSync } from 'node:fs';

const web = new URL('./web/', import.meta.url);
const shared = {};
for (const name of readdirSync(web).filter((f) => f.endsWith('.js'))) {
  const text = readFileSync(new URL(name, web), 'utf8');
  for (const m of text.matchAll(/^(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) shared[m[1]] = 'writable';
  for (const m of text.matchAll(/^\s*window\.([A-Za-z_$][\w$]*)\s*=/gm)) shared[m[1]] = 'writable';
}

const browser = Object.fromEntries([
  'window', 'document', 'navigator', 'location', 'history', 'console', 'fetch', 'URL', 'URLSearchParams',
  'Blob', 'File', 'FileReader', 'FormData', 'Image', 'Worker', 'Response', 'Request', 'Headers',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame',
  'cancelAnimationFrame', 'queueMicrotask', 'performance', 'localStorage', 'sessionStorage',
  'alert', 'confirm', 'prompt', 'getComputedStyle', 'matchMedia', 'ResizeObserver',
  'MutationObserver', 'IntersectionObserver', 'CustomEvent', 'Event', 'KeyboardEvent', 'MouseEvent',
  'HTMLElement', 'Element', 'Node', 'NodeList', 'DOMParser', 'XMLSerializer', 'TextEncoder',
  'TextDecoder', 'AbortController', 'crypto', 'atob', 'btoa', 'structuredClone', 'CSS',
  'devicePixelRatio', 'innerWidth', 'innerHeight', 'scrollTo', 'open', 'print', 'self', 'globalThis',
  'WebAssembly', 'Plotly', 'loadPyodide',
].map((n) => [n, 'readonly']));

const rules = {
  'no-undef': 'error',
  'no-unused-vars': ['error', { vars: 'local', args: 'none', caughtErrors: 'none' }],
};

export default [
  { ignores: ['web/vendor/**'] },
  {
    files: ['web/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: { ...browser, ...shared } },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules,
  },
  // the 3D view is a module
  { files: ['web/grid3d.js'], languageOptions: { sourceType: 'module' } },
  // the online engine runs in a worker
  {
    files: ['web/engine.js'],
    languageOptions: { globals: { importScripts: 'readonly', postMessage: 'readonly', onmessage: 'writable'} },
  },
];
