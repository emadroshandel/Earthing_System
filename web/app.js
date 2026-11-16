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

/* Earthing System — browser application
   Talks to the local Python server; all engineering is done server-side. */
'use strict';

/* ------------------------------------------------------------------ utils */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const V = id => { const e = $('#' + id); return e ? e.value : ''; };
const N = (id, d = 0) => { const v = parseFloat(V(id)); return isFinite(v) ? v : d; };
/* Required number: an empty or invalid field is an error, not a silent default
   (up to 1.3.4 a blank spacing quietly became 7 m, a blank I_G 1 kA). */
const NR = (id, label) => { const v = parseFloat(V(id)); if (!isFinite(v)) throw new Error(label + ' is empty or not a number.'); return v; };
const NB = (id) => { const v = parseFloat(V(id)); return isFinite(v) ? v : null; };
const C = id => { const e = $('#' + id); return e ? e.checked : false; };
/* Plain machine-readable number for writing into <input type=number>: fmt()
   uses toLocaleString (thousands separators, Persian digits, decimal commas),
   which a number input rejects and silently empties (fixed in 1.3.4). */
const num = (v, d) => (typeof v === 'number' && isFinite(v)) ? String(+v.toFixed(d === undefined ? 6 : d)) : '';
const set = (id, v) => { const e = $('#' + id); if (e) { if (e.type === 'checkbox') e.checked = !!v; else e.value = v; } };

function fmt(v, d) {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? '✔' : '✘';
  if (typeof v !== 'number') return String(v);
  if (!isFinite(v)) return '—';
  const a = Math.abs(v);
  if (d !== undefined) return v.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
  if (v === 0) return '0';
  if (a >= 1e6 || a < 1e-4) return v.toExponential(3);
  if (a >= 1000) return v.toLocaleString(undefined, { maximumFractionDigits: 1 });
  if (a >= 100) return v.toFixed(1);
  if (a >= 10) return v.toFixed(2);
  if (a >= 1) return v.toFixed(3);
  return v.toFixed(4);
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function toast(msg, kind = '') {
  const d = document.createElement('div');
  d.className = 'toast ' + kind;
  if (kind === 'err') d.setAttribute('role', 'alert');   /* esA11y: errors interrupt, the rest wait */
  d.innerHTML = esc(msg);
  $('#toast').appendChild(d);
  setTimeout(() => { d.style.opacity = 0; setTimeout(() => d.remove(), 300); }, kind === 'err' ? 7000 : 3200);
}

async function api(path, payload) {
  const r = await fetch(path, {
    method: payload === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload === undefined ? undefined : JSON.stringify(payload)
  });
  const j = await r.json().catch(() => ({ error: 'Invalid response from the server.' }));
  if (!r.ok || j.error) throw new Error(j.error || ('HTTP ' + r.status));
  return j;
}

function busy(btn, on) {
  if (!btn) return;
  btn.disabled = on;
  btn.setAttribute('aria-busy', on ? 'true' : 'false');
  if (on) { btn.dataset.html = btn.innerHTML; btn.innerHTML = '<span class="spinner"></span> working…'; }
  else if (btn.dataset.html) btn.innerHTML = btn.dataset.html;
}

async function run(btn, fn) {
  busy(btn, true);
  try { await fn(); }
  catch (e) { toast(e.message || String(e), 'err'); console.error(e); }
  finally { busy(btn, false); }
}

/* -------------------------------------------------------------- rendering */
function kpis(el, items) {
  $('#' + el).innerHTML = items.map(k =>
    `<div class="kpi ${k.state || ''}"><div class="v">${k.value}</div><div class="l">${k.label}</div></div>`).join('');
}
/* 1.8.8: one line on the automatic refinement at the worst points */
function refineText(r) {
  const L = r.levels, a = L[0], b = L[L.length - 1];
  return `${L.length - 1} level(s), ${a.segments} → ${b.segments} segments; touch ${fmt(a.touch)} → ${fmt(b.touch)} V, ` +
    `step ${fmt(a.step)} → ${fmt(b.step)} V; ` + (r.converged ? `changes below ${fmt(100 * r.tol, 2)} %` : 'not converged within the levels or the segment limit');
}
function rows(list) {
  return `<table class="data"><thead><tr><th>Quantity</th><th>Symbol</th><th style="text-align:right">Value</th><th>Unit</th><th>Basis</th></tr></thead><tbody>` +
    list.filter(Boolean).map(r =>
      `<tr><td>${esc(r[0])}</td><td class="sym">${r[1] ?? ''}</td><td class="n">${typeof r[2] === 'number' ? fmt(r[2]) : esc(r[2])}</td><td class="muted small">${esc(r[3] ?? '')}</td><td class="src">${esc(r[4] ?? '')}</td></tr>`
    ).join('') + '</tbody></table>';
}
function checksHtml(list, narrative, crossCheck) {
  let head = '';
  if (narrative) {
    /* Advisory rows (screening steps, recommendations) never decide the
       verdict; up to 1.3.4 they could turn the banner red (1.3.4). */
    const ok = !list || list.every(c => c.advisory || c.passed !== false);
    head = `<div class="verdictbox ${ok ? 'ok' : 'bad'}">
      <div class="vhead"><span class="badge ${ok ? 'ok' : 'bad'}">${ok ? 'COMPLIES' : 'DOES NOT COMPLY'}</span></div>
      <p>${esc(narrative)}</p></div>`;
  }
  if (!list || !list.length) return head + '<div class="empty">No criteria evaluated.</div>';
  const rows = list.map((c, i) => {
    const ok = c.passed !== false;
    let m = '—';
    if (typeof c.margin_pct === 'number') m = fmt(c.margin_pct, 1) + ' %';
    else if (typeof c.value === 'number' && typeof c.limit === 'number' && c.limit) {
      /* "at most" criteria pass with value <= limit, "at least" criteria
         (coverage, number of down-conductors) with value >= limit; the sign
         of the margin follows the kind, positive when the criterion is met. */
      const atLeast = (ok && c.value > c.limit) || (!ok && c.value < c.limit);
      m = fmt((atLeast ? (c.value - c.limit) : (c.limit - c.value)) / Math.abs(c.limit) * 100, 1) + ' %';
    }
    const hasWhy = c.meaning || c.verdict || c.driver || (c.remedy && c.remedy.length) || c.headroom;
    const why = !hasWhy ? '' : `
      <tr class="whyrow" id="why-${i}-${Math.random().toString(36).slice(2, 7)}" hidden>
        <td colspan="6"><div class="why">
          ${c.verdict ? `<p class="vsum"><b>${ok ? 'Why it passes' : 'Why it fails'}:</b> ${esc(c.verdict)}</p>` : ''}
          ${c.driver ? `<p><b>What drives the number:</b> ${esc(c.driver)}</p>` : ''}
          ${c.meaning ? `<p class="mean"><b>What the criterion means:</b> ${esc(c.meaning)}</p>` : ''}
          ${c.headroom ? `<p><b>Margin:</b> ${esc(c.headroom)}</p>` : ''}
          ${(c.remedy && c.remedy.length) ? `<div><b>How to fix it</b><ol>${c.remedy.map(r => `<li>${esc(r)}</li>`).join('')}</ol></div>` : ''}
        </div></td></tr>`;
    return `<tr class="crow${hasWhy ? ' has-why' : ''}">
        <td>${hasWhy ? '<button type="button" class="twist" aria-expanded="false" aria-label="Why: ' + esc(c.name) + '"></button>' : ''}${esc(c.name)}${c.note ? `<div class="muted small">${esc(c.note)}</div>` : ''}</td>
        <td class="n">${typeof c.value === 'number' ? fmt(c.value) : '—'} ${esc(c.unit || '')}</td>
        <td class="n">${typeof c.limit === 'number' ? fmt(c.limit) : '—'} ${esc(c.unit || '')}</td>
        <td class="n">${m}</td>
        <td><span class="badge ${ok ? 'ok' : (c.advisory ? 'warn' : 'bad')}">${ok ? 'PASS' : (c.advisory ? 'CHECK' : 'FAIL')}</span></td>
        <td class="muted small">${hasWhy ? '<span class="whyhint" aria-hidden="true">Why</span>' : ''}</td>
      </tr>${why}`;
  }).join('');
  const cc = crossCheck ? `<div class="note info" style="margin-top:10px">${esc(crossCheck)}</div>` : '';
  return head + `<table class="data checks"><thead><tr><th>Criterion</th><th style="text-align:right">Value</th>
    <th style="text-align:right">Limit</th><th>Margin</th><th>Result</th><th></th></tr></thead>
    <tbody>${rows}</tbody></table>${cc}
    <div class="hint">Click any row to see why it passed or failed, what drives the number, and how to change it.</div>`;
}

// expand / collapse the explanation under a criterion
document.addEventListener('click', e => {
  const row = e.target.closest('tr.crow.has-why');
  if (!row) return;
  const why = row.nextElementSibling;
  if (!why || !why.classList.contains('whyrow')) return;
  why.hidden = !why.hidden;
  const t = row.querySelector('.twist');
  if (t) t.setAttribute('aria-expanded', String(!why.hidden));
  row.classList.toggle('open', !why.hidden);
});

/* ------------------------------------------------------------------ plots */
function css(v) { return getComputedStyle(document.body).getPropertyValue(v).trim(); }
/* a CSS hex colour at some opacity, for Plotly (which does not read color-mix) */
function fade(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`;
}
function baseLayout(extra) {
  const ink = css('--ink'), ink2 = css('--ink-2'), ink3 = css('--ink-3'), line = css('--line'),
    panel = css('--panel'), accent = css('--accent'),
    grid = fade(line, .7);
  const axis = () => ({ gridcolor: grid, zerolinecolor: line, linecolor: line, ticks: 'outside', tickcolor: line, ticklen: 4,
    automargin: true, title: { font: { color: ink, size: 12.5 }, standoff: 10 } });
  const base = {
    paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
    font: { family: 'Segoe UI, Inter, sans-serif', size: 12, color: ink2 },
    margin: { l: 64, r: 24, t: 44, b: 54 },
    xaxis: { gridcolor: grid, zerolinecolor: line, linecolor: line, ticks: 'outside', tickcolor: line, ticklen: 4,
             automargin: true, title: { font: { color: ink, size: 12.5 }, standoff: 10 } },
    yaxis: { gridcolor: grid, zerolinecolor: line, linecolor: line, ticks: 'outside', tickcolor: line, ticklen: 4,
             automargin: true, title: { font: { color: ink, size: 12.5 }, standoff: 10 } },
    /* the legend sits above the plot, clear of the axis title */
    legend: { orientation: 'h', x: 0, xanchor: 'left', y: 1.02, yanchor: 'bottom', font: { size: 11.5, color: ink2 },
              bgcolor: 'rgba(0,0,0,0)', itemwidth: 30 },
    hoverlabel: { bgcolor: panel, bordercolor: line, font: { family: 'Segoe UI, Inter, sans-serif', size: 12, color: ink } },
    modebar: { bgcolor: 'rgba(0,0,0,0)', color: ink3, activecolor: accent },
    hovermode: 'closest'
  };
  /* a plot's own axis, legend and margin settings are laid over the house style
     rather than replacing it, so every axis keeps the theme's grid and ink */
  const out = Object.assign({}, base);
  Object.entries(extra || {}).forEach(([k, v]) => {
    const isAxis = /^[xy]axis\d*$/.test(k);
    if (v && typeof v === 'object' && !Array.isArray(v) && (isAxis || k === 'legend' || k === 'margin')) {
      const b0 = isAxis ? (base[k] || axis()) : (base[k] || {});
      const m = Object.assign({}, b0, v);
      if (isAxis) {
        const t = v.title;
        m.title = Object.assign({}, b0.title, typeof t === 'string' ? { text: t } : (t || {}));
        if (t && typeof t === 'object' && t.font) m.title.font = Object.assign({}, b0.title.font, t.font);
      }
      out[k] = m;
    } else out[k] = v;
  });
  return out;
}
const PLOTS = {};
function plot(id, traces, layout) {
  const cfg = { displaylogo: false, responsive: true, toImageButtonOptions: { format: 'png', scale: 2 } };
  Plotly.react(id, traces, baseLayout(layout), cfg);
  PLOTS[id] = true;
}
/* Okabe–Ito based: distinguishable with red–green colour blindness, and every
   colour clears 3:1 against both the light and the dark panel (WCAG 1.4.11). */
const PAL = ['#0072b2', '#d55e00', '#009e73', '#b4579a', '#9a6700', '#7a5cc4'];

/* ------------------------------------------------------------------ state */
const S = { meta: null, soil: null, fault: null, conductor: null, grid: null, bem: null, building: null, lightning: null, sysgnd: null };
const INPUT_IDS = () => $$('#main input, #main select, #main textarea').filter(e => e.id);

function snapshot() {
  const inputs = {};
  INPUT_IDS().forEach(e => inputs[e.id] = e.type === 'checkbox' ? e.checked : e.value);
  return {
    app: 'EarthSystem', version: 1, saved: new Date().toISOString(),
    name: V('projName'), inputs,
    tables: {
      soil: soilRows(), bem: BEM_ITEMS, building: BUILD_ITEMS,
      airterm: (typeof window.esAirRows === 'function') ? window.esAirRows() : [],
      riskzones: (typeof window.esRiskZones === 'function') ? window.esRiskZones() : []
    },
    results: S
  };
}
function restore(p) {
  if (!p || !p.inputs) return;
  set('projName', p.name || '');
  Object.entries(p.inputs).forEach(([k, v]) => set(k, v));
  if (p.tables) {
    if (p.tables.soil) { $('#soilTable tbody').innerHTML = ''; p.tables.soil.forEach(r => soilAdd(r.spacing, r.rho, r.traverse || '')); }
    if (p.tables.bem) { BEM_ITEMS = p.tables.bem; renderBem(); }
    if (p.tables.building) { BUILD_ITEMS = p.tables.building; renderBuild(); }
    if (p.tables.airterm && typeof window.esAirRows === 'function')
      window.esAirRows(p.tables.airterm);
    if (p.tables.riskzones && p.tables.riskzones.length && typeof window.esRiskZones === 'function')
      window.esRiskZones(p.tables.riskzones);
  }
  Object.assign(S, p.results || {});
  refreshDependentUI();
  toast('Project loaded.', 'ok');
}

/* Several panels are shown, hidden or relabelled by a change handler rather
   than by their own value: the fault input mode, the RCD/MCB switch, the
   survey headings and the array diagram. Loading a project writes the values
   straight in, so those handlers have to be run again — otherwise the form
   shows the wrong boxes for the data it is now holding. */
function refreshDependentUI() {
  try { soilHeadings(); } catch (e) { console.error(e); }
  ['bDev', 'fMode', 'gShape'].forEach(id => {
    const el = $('#' + id);
    if (el && typeof el.onchange === 'function') { try { el.onchange(); } catch (e) { } }
  });
  try { reportSections(); } catch (e) { }
  if (typeof window.esRefreshGoverning === 'function') { try { window.esRefreshGoverning(); } catch (e) { console.error(e); } }
  /* the section drawings live in airterm.js and redraw from the restored results */
  if (typeof window.esAfterRestore === 'function') {
    try { window.esAfterRestore(); } catch (e) { console.error(e); }
  }
}

function markNav(page, ok) {
  const el = $(`.navitem[data-page="${page}"]`);
  if (!el) return;
  el.classList.remove('done', 'failed');
  el.classList.add(ok === false ? 'failed' : 'done');
  const st = el.querySelector('.navstate');
  if (st) st.textContent = ok === false ? ' (run, does not comply)' : ' (run, complies)';
}

/* ------------------------------------------------------------------- nav  */
$$('.navitem').forEach(it => it.addEventListener('click', () => {
  $$('.navitem').forEach(x => x.classList.remove('active'));
  $$('.page').forEach(x => x.classList.remove('active'));
  $$('.navitem').forEach(x => x.removeAttribute('aria-current'));
  it.classList.add('active');
  it.setAttribute('aria-current', 'page');
  const pg = $('#page-' + it.dataset.page);
  pg.classList.add('active');
  if (window.esA11y) window.esA11y.pageShown(pg);
  setTimeout(() => Object.keys(PLOTS).forEach(id => { const d = $('#' + id); if (d && d.offsetParent) Plotly.Plots.resize(d); }), 60);
}));
document.addEventListener('click', e => {
  const t = e.target.closest('.tab'); if (!t) return;
  const wrap = t.parentElement;
  $$('.tab', wrap).forEach(x => x.classList.remove('active'));
  t.classList.add('active');
  const scope = wrap.parentElement;
  $$('.tabpane', scope).forEach(p => p.classList.remove('active'));
  const pane = $('#pane-' + t.dataset.t, scope); if (pane) pane.classList.add('active');
  setTimeout(() => Object.keys(PLOTS).forEach(id => { const d = $('#' + id); if (d && d.offsetParent) Plotly.Plots.resize(d); }), 60);
});

$('#btnTheme').addEventListener('click', () => {
  const dark = document.body.dataset.theme === 'dark';
  document.body.dataset.theme = dark ? '' : 'dark';
  localStorage.setItem('es-theme', dark ? '' : 'dark');
  $('#btnTheme').setAttribute('aria-pressed', String(!dark));
  Object.keys(PLOTS).forEach(id => { const d = $('#' + id); if (d && d.data) Plotly.relayout(d, baseLayout()); });
});
document.body.dataset.theme = localStorage.getItem('es-theme') || '';
$('#btnTheme').setAttribute('aria-pressed', String(document.body.dataset.theme === 'dark'));

/* ============================================================= 1. SOIL === */
function soilAdd(a = '', r = '', t = '') {
  const tr = document.createElement('tr');
  tr.innerHTML = `<td class="rn"></td>
                  <td><input type="number" step="0.1" value="${a}" placeholder="spacing"></td>
                  <td><input type="number" step="0.1" value="${r}"></td>
                  <td class="derived">—</td>
                  <td><input type="text" value="${esc(t)}" placeholder="—" style="width:64px"></td>
                  <td><button class="ghost" title="Remove this row">✕</button></td>`;
  tr.querySelector('button').onclick = () => { tr.remove(); soilTableSync(); };
  $$('input', tr).forEach(i => i.oninput = soilTableSync);
  $('#soilTable tbody').appendChild(tr);
  soilTableSync();
}

/* The survey table shows the other half of each measurement as it is typed.
   Entering resistivity shows the resistance the instrument would have read,
   and entering resistance shows the resistivity the array formula gives — so
   the relationship between the two, and any unit slip, is visible on the spot. */
function soilDerived(spacing, value) {
  const toRho = V('soilInput') === 'R';
  if (!isFinite(spacing) || !isFinite(value) || spacing <= 0) return null;
  if (V('soilArray') === 'schlumberger') {
    const d = N('soilMN', 1) || 1;
    const k = Math.PI * (spacing * spacing - (d / 2) ** 2) / d;
    if (k <= 0) return null;
    return toRho ? k * value : value / k;
  }
  const k = 2 * Math.PI * spacing;
  return toRho ? k * value : value / k;
}
function soilTableSync() {
  const trs = $$('#soilTable tbody tr');
  let ok = 0;
  trs.forEach((tr, i) => {
    const rn = $('.rn', tr); if (rn) rn.textContent = i + 1;
    const inp = $$('input', tr);
    const a = parseFloat(inp[0].value), v = parseFloat(inp[1].value);
    const d = soilDerived(a, v);
    const cell = $('.derived', tr);
    if (cell) cell.textContent = d === null ? '—' : fmt(d, d >= 100 ? 0 : 2);
    if (isFinite(a) && isFinite(v)) ok++;
  });
  const note = $('#soilCount');
  if (!note) return;
  let msg, warn = false;
  if (ok < 3) {
    msg = `${ok} complete row${ok === 1 ? '' : 's'} — at least three are needed to fit `
      + 'a two-layer model.';
    warn = true;
  } else {
    msg = `${ok} measurement points ready to fit.`;
    /* Schlumberger only holds while the potential pins are close together */
    if (V('soilArray') === 'schlumberger') {
      const d = N('soilMN', 1) || 1;
      const tight = trs.filter(tr => {
        const a = parseFloat($$('input', tr)[0].value);
        return isFinite(a) && d > 0.4 * a;
      }).length;
      if (tight) {
        msg += ` ${tight} of them have MN larger than AB/5. The fit models the actual MN `
          + 'exactly (since 1.3.2), but a wide MN averages the ground under the whole '
          + 'potential dipole; keep MN ≤ AB/5 where you can.';
        warn = true;
      }
    }
  }
  note.textContent = msg;
  note.style.color = warn ? 'var(--warn)' : '';
}
function soilRows() {
  return $$('#soilTable tbody tr').map(tr => {
    const i = $$('input', tr);
    return { spacing: parseFloat(i[0].value), rho: parseFloat(i[1].value), traverse: (i[2] ? i[2].value.trim() : '') };
  }).filter(r => isFinite(r.spacing) && isFinite(r.rho));
}
$('#soilAdd').onclick = () => soilAdd();
$('#soilClear').onclick = () => { $('#soilTable tbody').innerHTML = ''; soilTableSync(); };
$('#soilDemo').onclick = () => {
  /* The example is a Wenner traverse of apparent resistivities: reset the
     array and input type so it is not read as Schlumberger resistances. */
  set('soilArray', 'wenner'); set('soilInput', 'rho');
  if (typeof soilHeadings === 'function') soilHeadings();
  $('#soilTable tbody').innerHTML = '';
  /* A genuine two-layer site (about 300 Ω·m over 110 Ω·m, h ≈ 2.5 m) with
     ±2.5 % reading scatter.  Version 1.1 shipped an H-type three-layer
     curve here, whose two-layer fit (RMS 12.8 %) is not physical. */
  [[1, 292], [1.5, 279], [2, 272], [3, 229], [4, 202], [6, 156], [8, 132], [12, 120],
   [16, 112], [24, 112], [32, 109], [40, 108]]
    .forEach(([a, r]) => soilAdd(a, r));
  toast('Example Wenner traverse loaded.');
};
/* Both survey column headings depend on what was chosen above them, so the
   table always says which spacing and which quantity it is asking for. */
/* Every heading on the survey table depends on what was chosen above it, so
   the table always states which spacing and which quantity it is asking for,
   and the ? on each heading explains it in full. */
function soilHeadings() {
  const wen = V('soilArray') === 'wenner';
  const rho = V('soilInput') === 'rho';
  const badge = '<span class="qm" tabindex="0" role="button" aria-label="Explain this column">?</span>';
  const set3 = (id, text, help) => {
    const th = $('#' + id); if (!th) return;
    th.innerHTML = esc(text) + badge;
    th.dataset.help = help;
  };
  set3('soilCol1',
    wen ? 'a (m)' : 'AB/2 (m)',
    wen ? 'The equal distance between each of the four pins, in metres. One row '
        + 'per spacing you measured. A wider spacing drives the current deeper, so '
        + 'the ladder of spacings is what resolves the soil layers.'
      : 'Half the distance between the two outer current pins, AB/2, in metres. '
        + 'The inner potential pins stay put at MN while the outer pins move out.');
  set3('soilCol2',
    rho ? 'ρₐ (Ω·m)' : 'R (Ω)',
    rho ? 'Apparent resistivity as the instrument reported it, in ohm-metres. It is '
        + 'not the resistivity of any one layer — it is a weighted average over the '
        + 'volume the array reached, which is why the readings are inverted rather '
        + 'than used directly.'
      : 'The resistance the instrument read, in ohms — the voltage between the '
        + 'potential pins divided by the injected current. The array formula turns '
        + 'it into apparent resistivity.');
  set3('soilCol3',
    rho ? 'R (Ω)' : 'ρₐ (Ω·m)',
    rho ? 'The resistance an instrument would have shown for the value you typed, '
        + 'computed from the array formula. Shown as a check — if it looks nothing '
        + 'like what you measured, the spacing or the units are wrong.'
      : 'The apparent resistivity the array formula gives for the resistance you '
        + 'typed. This is the number the model is fitted to.');
  const mn = $('#soilMNBox');
  if (mn) mn.style.display = wen ? 'none' : '';
  if (window.SEC) SEC.fourPin('soilArrayFig', { array: V('soilArray') });
  soilTableSync();
}
$('#soilMN').oninput = soilTableSync;
$('#soilInput').onchange = soilHeadings;
$('#soilArray').onchange = soilHeadings;
soilHeadings();

$('#soilRun').onclick = e => run(e.target, async () => {
  const rr = soilRows();
  if (rr.length < 3) throw new Error('At least three measurement points are needed.');
  const key = V('soilInput');
  const mn = V('soilArray') === 'schlumberger' ? (N('soilMN', 1) || 1) : 1;
  const payload = {
    array: V('soilArray'),
    rows: rr.map(r => key === 'rho'
      ? { a: r.spacing, s: r.spacing, rho: r.rho, d: mn, traverse: r.traverse }
      : { a: r.spacing, s: r.spacing, R: r.rho, d: mn, traverse: r.traverse }),
    robust: C('soilRobust'),
    grid_depth: N('soilDepth', 0.5), rod_length: N('soilRod', 0),
    equivalent_method: V('soilEquiv'), grid_area: N('soilArea', 0)
  };
  payload.layers = V('soilLayers');
  const d = await api('/api/soil/invert', payload);
  S.soil = d; markNav('soil', true);
  const three = d.n_layers >= 3;
  const four = d.n_layers === 4;
  const ms = d.model_selection;
  kpis('soilKpis', three ? [
    { value: fmt(d.rho1) + ' / ' + fmt(d.rho2) + ' <small>Ω·m</small>', label: 'Layers 1 and 2: ρ₁ / ρ₂' },
    { value: fmt(d.rho3) + (four ? ' / ' + fmt(d.rho4) : '') + ' <small>Ω·m</small>', label: four ? 'Layers 3 and 4: ρ₃ / ρ₄' : 'Layer 3 ρ₃' },
    { value: d.depths.map(z => fmt(z)).join(' / ') + ' <small>m</small>', label: 'Interface depths' },
    { value: d.n_layers, label: d.model_warning && ms && ms.chosen < d.n_layers ? 'Layers in the model (the readings support ' + ms.chosen + ')' : 'Layers in the model', state: d.model_warning ? 'bad' : undefined },
    { value: fmt(d.rms_pct, 2) + ' %', label: 'RMS fit error (' + d.fit_quality + ')', state: d.fit_warning ? 'bad' : 'ok' },
    { value: fmt(d.equivalent.rho_equivalent) + ' <small>Ω·m</small>', label: 'Equivalent uniform ρ' }
  ] : [
    { value: fmt(d.rho1) + ' <small>Ω·m</small>', label: 'Upper layer ρ₁' },
    { value: fmt(d.rho2) + ' <small>Ω·m</small>', label: 'Lower layer ρ₂' },
    { value: fmt(d.h) + ' <small>m</small>', label: 'Layer thickness h' },
    { value: fmt(d.K, 3), label: 'Reflection factor K' },
    { value: fmt(d.rms_pct, 2) + ' %', label: 'RMS fit error (' + d.fit_quality + ')', state: d.fit_warning ? 'bad' : 'ok' },
    { value: fmt(d.equivalent.rho_equivalent) + ' <small>Ω·m</small>', label: 'Equivalent uniform ρ' }
  ]);
  const NAME = { 2: 'Two', 3: 'Three', 4: 'Four' };
  const alts = [];
  if (three) alts.push([d.two_layer, 'Two-layer fit']);
  if (four && d.three_layer) alts.push([d.three_layer, 'Three-layer fit']);
  if (!three && d.three_layer_alternative) alts.push([d.three_layer_alternative, 'Three-layer fit (not supported)']);
  if (d.n_layers === 3 && d.four_layer_alternative) alts.push([d.four_layer_alternative, 'Four-layer fit (not supported)']);
  plot('soilPlot', [
    { x: d.spacings, y: d.measured, mode: 'markers', name: 'Measured', marker: { size: 9, color: PAL[1] } },
    { x: d.curve_x, y: d.curve_y, mode: 'lines', name: NAME[d.n_layers] + '-layer fit', line: { width: 2.5, color: PAL[0] } },
    ...alts.map(([a, nm], i) => ({ x: a.curve_x, y: a.curve_y, mode: 'lines', name: nm + ', RMS ' + fmt(a.rms_pct, 1) + ' %', line: { width: 1.6, color: PAL[2 + i], dash: i ? 'dot' : 'dash' } }))
  ], {
    xaxis: { type: 'log', title: { text: 'Electrode spacing (m)' }, gridcolor: css('--line') },
    yaxis: { title: { text: 'Apparent resistivity ρₐ (Ω·m)' }, gridcolor: css('--line') }
  });
  const U = d.uncertainty;
  const rng = (k, unit, sym) => [sym + ', one-standard-deviation range', sym,
    U[k].factor >= 20 ? 'not resolved' : fmt(U[k].low_68) + ' – ' + fmt(U[k].high_68), U[k].factor >= 20 ? '' : unit,
    U[k].factor >= 20 ? 'the readings do not fix it on its own (see the equivalence note)' : ''];
  const LS = d.layer_status || [];
  const flag = (i, base) => {
    const t = LS[i - 1];
    const w = !t ? '' : t.below_reach ? 'below the reach of the traverse — not measured'
      : !t.resolved ? (!t.rho_resolved && !t.top_resolved ? 'not resolved by the readings'
        : !t.rho_resolved ? 'resistivity not resolved by the readings'
        : 'depth of its top not resolved by the readings') : '';
    return [base, w].filter(Boolean).join('; ');
  };
  const modelRows = three ? [
    ['Layer 1 resistivity', 'ρ₁', d.rho1, 'Ω·m', NAME[d.n_layers] + '-layer least-squares inversion (exact Hankel-transform forward model)'],
    ['Layer 2 resistivity', 'ρ₂', d.rho2, 'Ω·m', flag(2, '')],
    ['Layer 3 resistivity', 'ρ₃', d.rho3, 'Ω·m', flag(3, four ? '' : 'extends to any depth')],
    ...(four ? [['Layer 4 resistivity', 'ρ₄', d.rho4, 'Ω·m', flag(4, 'extends to any depth')]] : []),
    ['Layer 1 thickness', 'h₁', d.h, 'm', ''],
    ['Layer 2 thickness', 'h₂', d.h2, 'm', 'second interface at ' + fmt(d.depths[1]) + ' m'],
    ...(four ? [['Layer 3 thickness', 'h₃', d.h3, 'm', 'third interface at ' + fmt(d.depths[2]) + ' m']] : []),
    ['Reflection factors', four ? 'K₁₂, K₂₃, K₃₄' : 'K₁₂, K₂₃', fmt(d.K, 3) + ', ' + fmt(d.K23, 3) + (four ? ', ' + fmt(d.K34, 3) : ''), '–', 'K = (ρ_below − ρ_above)/(ρ_below + ρ_above)'],
    ['RMS fit error', 'ε', d.rms_pct, '%', 'two-layer fit: ' + fmt(d.two_layer.rms_pct, 2) + ' %' + (four && d.three_layer ? '; three-layer fit: ' + fmt(d.three_layer.rms_pct, 2) + ' %' : '')],
    ...(U ? [
      [...rng('rho1', 'Ω·m', 'ρ₁').slice(0, 4), 'Linearised covariance s²(JᵀJ)⁻¹ in log parameters, ' + U.dof + ' degrees of freedom'],
      rng('rho2', 'Ω·m', 'ρ₂'), rng('rho3', 'Ω·m', 'ρ₃'), ...(four ? [rng('rho4', 'Ω·m', 'ρ₄')] : []),
      rng('h', 'm', 'h₁'), rng('h2', 'm', 'h₂'), ...(four ? [rng('h3', 'm', 'h₃')] : [])
    ] : [])
  ] : [
    ['Upper-layer resistivity', 'ρ₁', d.rho1, 'Ω·m', 'Two-layer least-squares inversion'],
    ['Lower-layer resistivity', 'ρ₂', d.rho2, 'Ω·m', flag(2, '')],
    ['Upper-layer thickness', 'h', d.h, 'm', ''],
    ['Reflection factor', 'K', d.K, '–', 'K = (ρ₂ − ρ₁)/(ρ₂ + ρ₁)'],
    ['RMS fit error', 'ε', d.rms_pct, '%', ''],
    ...(U ? [
      ['ρ₁, one-standard-deviation range', 'ρ₁', fmt(U.rho1.low_68) + ' – ' + fmt(U.rho1.high_68), 'Ω·m', 'Linearised covariance s²(JᵀJ)⁻¹, ' + U.dof + ' degrees of freedom'],
      ['ρ₂, one-standard-deviation range', 'ρ₂', fmt(U.rho2.low_68) + ' – ' + fmt(U.rho2.high_68), 'Ω·m', ''],
      ['h, one-standard-deviation range', 'h', fmt(U.h.low_68) + ' – ' + fmt(U.h.high_68), 'm', ''],
      ['Correlation of ρ₁ with h', 'r', U.corr_rho1_h, '–', 'Near −1: ρ₁ and h are traded against each other (equivalence)']
    ] : [])
  ];
  $('#soilOut').innerHTML = (d.model_warning ? `<div class="note warn"><b>Not supported by the readings.</b> ${esc(d.model_warning)}</div>` : '') + rows([
    ...modelRows,
    ['Arithmetic average of ρₐ', 'ρ̄', d.uniform_average, 'Ω·m', 'For comparison only'],
    ['Electrode penetration', '—', d.equivalent.penetration, 'm', ''],
    ['Equivalent uniform resistivity', 'ρ', d.equivalent.rho_equivalent, 'Ω·m', d.equivalent.note]
  ]) + `<table class="data"><thead><tr><th>a (m)</th><th style="text-align:right">Measured ρₐ</th><th style="text-align:right">Fitted ρₐ</th><th style="text-align:right">Δ (%)</th></tr></thead><tbody>` +
    d.spacings.map((a, i) => `<tr><td class="n">${fmt(a)}</td><td class="n">${fmt(d.measured[i])}</td><td class="n">${fmt(d.fitted[i])}</td><td class="n">${fmt(d.residual_pct[i], 2)}</td></tr>`).join('') +
    `</tbody></table>` + (d.fit_warning ? `<div class="note warn"><b>Fit quality.</b> ${esc(d.fit_warning)}</div>` : '') +
    (d.fit_note ? `<div class="note info"><b>Fit quality.</b> ${esc(d.fit_note)}</div>` : '') +
    (d.pin_depth_note ? `<div class="note info"><b>Short spacings.</b> ${esc(d.pin_depth_note)}</div>` : '') +
    (ms ? `<div class="note ${ms.chosen >= 3 ? 'info' : ''}"><b>How many layers.</b> ${esc(ms.reason)}${ms.four_reason ? ' ' + esc(ms.four_reason) : ''}${ms.chosen < d.n_layers ? ' ' + NAME[d.n_layers] + ' layers were requested, so that model is shown above, with the warning at the top of this panel.' : ''}</div>` : '') +
    `<div class="note info">The ${NAME[d.n_layers].toLowerCase()}-layer model is fitted by minimising the relative
     error over all spacings (IEEE Std 81-2025 §7.6). Use the equivalent uniform resistivity for the
     closed-form IEEE 80 equations, and the layered model itself for the numerical solver
     (its <i>Use the fitted soil model</i> button copies it across).</div>`;
  if (typeof window.esSoilExtras === 'function') window.esSoilExtras(d);
  toast(d.model_warning ? 'Soil model fitted — but the readings do not support all of it; read the warning.'
    : d.fit_warning ? 'Soil model fitted — but read the fit-quality warning before using it.' : 'Soil model fitted.',
    d.fit_warning || d.model_warning ? 'err' : 'ok');
});

/* ============================================================ 2. FAULT === */
$('#fMode').onchange = () => {
  const m = V('fMode');
  $('#fSourceBox').style.display = m === 'source' ? '' : 'none';
  $('#fImpBox').style.display = m === 'impedance' ? '' : 'none';
  $('#fDirectBox').style.display = m === 'direct' ? '' : 'none';
  $('#f3I0').placeholder = m === 'direct' ? 'required' : 'auto';
};
$('#fRun').onclick = e => run(e.target, async () => {
  const mode = V('fMode');
  const p = {
    Un_kV: N('fUn', 20), c: N('fC', 1.1), mode,
    tf: N('fTf', .5), ts: N('fTs', .5), tc: N('fTf', .5), frequency: N('fFreq', 50),
    Sf: N('fSf', 1), Cp: N('fCp', 1)
  };
  if (mode === 'source') {
    p.Sk_MVA = N('fSk', 500); p.xr_source = N('fXR', 10);
    p.X0_factor = N('fX0', 3); p.R0_factor = N('fR0', 1);
    if (N('fTS', 0) > 0) p.transformer = { Sr_MVA: N('fTS'), ukr_pct: N('fTZ', 10) };
  } else if (mode === 'impedance') {
    p.Z1 = { r: N('fZ1r'), x: N('fZ1x') };
    p.Z0 = { r: N('fZ0r'), x: N('fZ0x') };
  } else {
    p.xr_ratio = N('fXRd', 10);
  }
  if (NB('f3I0') !== null) p.three_I0_kA = NB('f3I0');
  const d = await api('/api/fault', p);
  d._in = p; S.fault = d; markNav('fault', true);
  const lg = d.line_to_earth || {}, tp = d.three_phase || {};   /* null in direct mode */
  kpis('fKpis', [
    { value: fmt(lg.Ik1_kA) + ' <small>kA</small>', label: 'Line-to-earth fault Iₖ₁″' },
    { value: fmt(tp.Ik_kA) + ' <small>kA</small>', label: 'Three-phase fault Iₖ″' },
    { value: fmt(d.Df, 4), label: 'Decrement factor D_f' },
    { value: fmt(d.Ig_kA) + ' <small>kA</small>', label: 'Symmetrical grid current I_g' },
    { value: fmt(d.IG_kA) + ' <small>kA</small>', label: 'Maximum grid current I_G' },
    { value: fmt(d.thermal.Ith_kA) + ' <small>kA</small>', label: 'Thermal equivalent I_th' }
  ]);
  $('#fOut').innerHTML = rows([
    ['Nominal voltage', 'Uₙ', d.Un_kV, 'kV', ''],
    ['Line-to-earth fault current', 'Iₖ₁″', lg.Ik1_kA, 'kA', d.mode === 'direct' ? '3I₀ entered directly' : lg.formula],
    ['Zero-sequence current', '3I₀', d.three_I0_kA, 'kA', ''],
    ['Three-phase fault current', 'Iₖ″', tp.Ik_kA, 'kA', tp.formula || ''],
    ['Peak short-circuit current', 'i_p', tp.ip_kA, 'kA', tp.kappa != null ? 'κ = ' + fmt(tp.kappa, 3) : ''],
    ['X/R at the fault', 'X/R', d.decrement.xr_ratio, '–', ''],
    ['DC time constant', 'T_a', d.decrement.Ta, 's', 'T_a = X/(2πfR)'],
    ['Decrement factor', 'D_f', d.Df, '–', d.decrement.formula],
    ['Split factor', 'S_f', d.Sf, '–', d.split.note || d.split.formula],
    ['Growth factor', 'C_p', d.Cp, '–', ''],
    ['Symmetrical grid current', 'I_g', d.Ig_kA, 'kA', 'I_g = S_f · C_p · 3I₀'],
    ['Maximum grid current', 'I_G', d.IG_kA, 'kA', d.grid.formula],
    ['Thermal equivalent current', 'I_th', d.thermal.Ith_kA, 'kA', d.thermal.formula]
  ]) + `<div class="formula">I_G = D_f · S_f · C_p · 3I₀ = ${fmt(d.Df, 4)} × ${fmt(d.Sf, 3)} × ${fmt(d.Cp, 2)} × ${fmt(d.three_I0_kA)} kA = <b>${fmt(d.IG_kA)} kA</b></div>`;
  // decrement curve
  const tf = [], df = [];
  for (let i = 0; i < 80; i++) {
    const t = 0.02 * Math.pow(10, i / 79 * 2.2);
    const Ta = d.decrement.xr_ratio / (2 * Math.PI * d.decrement.f);
    tf.push(t); df.push(Math.sqrt(1 + Ta / t * (1 - Math.exp(-2 * t / Ta))));
  }
  plot('fPlot', [
    { x: tf, y: df, mode: 'lines', name: 'D_f', line: { width: 2.5, color: PAL[0] } },
    { x: [d.tf], y: [d.Df], mode: 'markers', name: 'design point', marker: { size: 11, color: PAL[1] } }
  ], {
    xaxis: { type: 'log', title: { text: 'Fault duration t_f (s)' }, gridcolor: css('--line') },
    yaxis: { title: { text: 'Decrement factor D_f' }, gridcolor: css('--line') }
  });
  toast('Fault current calculated.', 'ok');
});

/* ======================================================= 3. CONDUCTOR === */
$('#cRun').onclick = e => run(e.target, async () => {
  const [inst, ins] = V('cIecInst').split('|');
  const [corr, mech] = V('cProt').split('|');
  const p = {
    I_kA: N('cI', 1), tc: N('cT', .5), Df: N('cDf', 1), Ta: N('cTa', 40),
    material: V('cMat'), joint: V('cJoint') || null,
    iec_material: V('cIecMat'), insulation: ins, installation: inst,
    corrosion_protected: corr === '1', mechanically_protected: mech === '1',
    basis: V('cBasis') || 'both', lps_connected: C('cLps')
  };
  if (N('cSline', 0) > 0) p.S_line_mm2 = N('cSline');
  const d = await api('/api/conductor', p);
  d._in = p; S.conductor = d; markNav('conductor', true);
  const ie = d.ieee80;
  kpis('cKpis', [
    { value: fmt(ie.area_mm2) + ' <small>mm²</small>', label: 'IEEE 80 minimum area' },
    { value: fmt(d.iec.area_mm2) + ' <small>mm²</small>', label: 'IEC 60364 adiabatic area' },
    d.off_scale
      ? { value: 'over ' + fmt(d.required_mm2) + ' <small>mm²</small>', label: 'Beyond a single conductor', state: 'bad' }
      : { value: fmt(d.selected_mm2) + ' <small>mm²</small>', label: 'Selected standard size', state: 'ok' },
    { value: fmt(ie.diameter_mm) + ' <small>mm</small>', label: 'Equivalent diameter' },
    { value: fmt(ie.area_kcmil) + ' <small>kcmil</small>', label: 'IEEE 80 area (kcmil)' }
  ]);
  $('#cOut').innerHTML = rows([
    ['Material', '—', ie.material, '', 'IEEE Std 80-2013 Table 1'],
    ['Design current', 'I', ie.I_kA, 'kA', 'includes D_f = ' + fmt(ie.Df, 3)],
    ['Duration', 't_c', ie.tc, 's', ''],
    ['Maximum temperature', 'T_m', ie.Tm, '°C', V('cJoint') ? 'limited by the joint type' : 'material fusing temperature'],
    ['Ambient temperature', 'T_a', ie.Ta, '°C', ''],
    ['IEEE 80 minimum area', 'A', ie.area_mm2, 'mm²', ie.formula],
    ['IEC adiabatic area', 'S', d.iec.area_mm2, 'mm²', d.iec.formula],
    ['IEC k factor', 'k', d.iec.k, '–', d.iec.k_label],
    ['Minimum buried size (copper)', '—', d.min_buried.copper_mm2, 'mm²', (d.min_buried.condition.startsWith('unprotected') ? 'larger of BS 7671 and IEC 60364-5-54:2011 Table 54.1, bare' + (C('cLps') ? ', LPS connected' : '') : 'BS 7671 Table 54.1, sheathed')],
    ['Minimum buried size (steel)', '—', d.min_buried.steel_mm2, 'mm²', ''],
    d.pe && ['Protective conductor', 'S_PE', d.pe.area_mm2, 'mm²', d.pe.rule],
    d.bonding && ['Main protective bonding', '—', d.bonding.main_bonding_mm2, 'mm²', d.bonding.formula],
    d.bonding && ['Supplementary bonding (exposed–extraneous)', '—', d.bonding.supplementary_exposed_extraneous_mm2, 'mm²', ''],
    ['Selected standard size', 'A_std', d.off_scale ? '— none large enough' : d.selected_mm2, 'mm²',
      d.off_scale ? 'the duty exceeds the standard table'
        : ({ both: 'larger of IEEE 80 and IEC, not below Table 54.1', ieee80: 'IEEE 80 basis, not below Table 54.1', iec: 'IEC basis, not below Table 54.1' }[d.basis || 'both'])
          + (d.governs ? ' — governed by ' + d.governs : '')],
    ['Conductor diameter for the grid modules', 'd', d.diameter_m, 'm', '']
  ]) + (d.off_scale ? `<div class="note"><b>No single standard conductor covers this duty.</b> ${esc(d.note)}</div>` : '')
    + (d.warnings || []).map(w => `<div class="note warn"><b>Minimum size.</b> ${esc(w)}</div>`).join('')
    + `<div class="formula">A = I / √( (TCAP·10⁻⁴)/(t_c·α_r·ρ_r) · ln[(K₀+T_m)/(K₀+T_a)] )</div>`;
  // area vs duration
  const ts = [], as1 = [], as2 = [];
  for (let i = 0; i < 60; i++) {
    const t = 0.05 * Math.pow(10, i / 59 * 1.8);
    ts.push(t);
    as1.push(ie.area_mm2 * Math.sqrt(t / ie.tc));
    as2.push(d.iec.area_mm2 * Math.sqrt(t / d.iec.t_s));
  }
  plot('cPlot', [
    { x: ts, y: as1, mode: 'lines', name: 'IEEE 80', line: { width: 2.5, color: PAL[0] } },
    { x: ts, y: as2, mode: 'lines', name: 'IEC 60364 adiabatic', line: { width: 2.5, color: PAL[1], dash: 'dash' } },
    { x: [ie.tc], y: [d.off_scale ? d.required_mm2 : d.selected_mm2], mode: 'markers',
      name: d.off_scale ? 'required' : 'selected', marker: { size: 11, color: PAL[2] } }
  ], {
    xaxis: { type: 'log', title: { text: 'Fault duration (s)' }, gridcolor: css('--line') },
    yaxis: { title: { text: 'Required area (mm²)' }, gridcolor: css('--line') }
  });
  toast('Conductor sized.', 'ok');
});

/* ============================================================= 4. GRID === */
function gridPayload() {
  return {
    rho: NR('gRho', 'Soil resistivity ρ'), rho_s: N('gRhoS', 0), hs: N('gHs', 0.1), ts: NR('gTs', 'Shock duration t_s'),
    body_weight: parseInt(V('gBody')), IG_kA: NR('gIG', 'Maximum grid current I_G'),
    Lx: NR('gLx', 'Grid length Lx'), Ly: NR('gLy', 'Grid width Ly'), D: NR('gD', 'Conductor spacing D'),
    h: NR('gH', 'Burial depth h'), d: NR('gd', 'Conductor diameter d'),
    n_rods: parseInt(V('gNr')) || 0, Lr: N('gLr', 0), d_rod: N('gDr', .016),
    rods_on_perimeter: C('gPerim'), shape: V('gShape'), r_method: V('gRMeth'),
    A_m2: N('gA', 0), Lp_m: N('gLp', 0), Lc_m: N('gLc', 0), Dm: N('gDm', 0)
  };
}
function renderGrid(d) {
  S.grid = d; markNav('grid', d.passed);
  if ($('#fC1Rg') && isFinite(d.Rg)) set('fC1Rg', (+d.Rg).toFixed(3));
  const t = d.tolerable, m = d.mesh;
  kpis('gKpis', [
    { value: fmt(d.Rg) + ' <small>Ω</small>', label: 'Grid resistance R_g' },
    { value: fmt(d.GPR) + ' <small>V</small>', label: 'Ground potential rise' },
    { value: fmt(m.Em) + ' <small>V</small>', label: 'Mesh voltage E_m', state: m.Em <= t.E_touch ? 'ok' : 'bad' },
    { value: fmt(t.E_touch) + ' <small>V</small>', label: 'Tolerable touch' },
    { value: fmt(m.Es) + ' <small>V</small>', label: 'Step voltage E_s', state: m.Es <= t.E_step ? 'ok' : 'bad' },
    { value: fmt(t.E_step) + ' <small>V</small>', label: 'Tolerable step' }
  ]);
  $('#gChecks').innerHTML = checksHtml(d.checks, d.narrative) +
    (d.warnings || []).map(w => `<div class="note"><b>Applicability.</b> ${esc(w)}</div>`).join('') +
    /* 1.13.0: an outline that is not a rectangle goes to the numerical solver in one step */
    ((d.geometry && d.geometry.shape && d.geometry.shape !== 'rectangular')
      ? `<div class="rowbtns"><button id="gToNum">${d.geometry.shape === 'irregular' ? 'Open the numerical solver for this outline' : 'Check this layout with the numerical solver'}</button></div>` : '') +
    (d.en50522 ? `<div class="note info"><b>Cross-check, BS EN 50522.</b> ${esc(d.en50522.note)}</div>` : '');
  if ($('#gToNum')) $('#gToNum').onclick = () => {
    const nav = document.querySelector('button.navitem[data-page="numerical"]');
    if (nav) nav.click();
    if (d.geometry.shape === 'irregular') {
      if ($('#dxfBox')) $('#dxfBox').open = true;
      toast('Enter the real outline here: import it from a DXF drawing, or add the conductors one by one.', '');
      return;
    }
    $('#nFromGrid').click();          /* the clipped conductors and rods of the evaluated layout */
    $('#nRun').click();
  };
  const g = d.geometry, r = d.resistance;
  $('#gOut').innerHTML = rows([
    ['Grid area', 'A', g.A, 'm²', ''],
    ['Conductors in x / y', 'N_x / N_y', g.Nx + ' / ' + g.Ny, '–', ''],
    ['Horizontal conductor length', 'L_C', g.Lc, 'm', ''],
    ['Total rod length', 'L_R', g.LR, 'm', ''],
    ['Total buried length', 'L_T', g.LT, 'm', ''],
    ['Perimeter', 'L_p', g.Lp, 'm', ''],
    ['Sverak resistance', 'R_g', r.sverak.Rg, 'Ω', r.sverak.formula],
    ['Schwarz resistance', 'R_g', r.schwarz.Rg, 'Ω', r.schwarz.formula],
    ['  · grid component', 'R₁', r.schwarz.R1, 'Ω', ''],
    ['  · rod-bed component', 'R₂', r.schwarz.R2, 'Ω', ''],
    ['  · mutual component', 'R_m', r.schwarz.Rm, 'Ω', ''],
    ['Resistance used', '—', r.chosen, '', ''],
    ['Ground potential rise', 'GPR', d.GPR, 'V', 'GPR = I_G · R_g'],
    ['Geometric factor', 'n', m.n, '–', `n_a=${fmt(m.n_a, 3)}, n_b=${fmt(m.n_b, 3)}, n_c=${fmt(m.n_c, 3)}, n_d=${fmt(m.n_d, 3)}`],
    ['Mesh factor', 'K_m', m.Km, '–', 'Eq. (86)'],
    ['Correction factor', 'K_ii', m.Kii, '–', m.has_perimeter_rods ? 'rods on the perimeter → K_ii = 1' : 'Eq. (87)'],
    ['Depth factor', 'K_h', m.Kh, '–', 'Eq. (88)'],
    ['Irregularity factor', 'K_i', m.Ki, '–', 'Eq. (94)'],
    ['Step factor', 'K_s', m.Ks, '–', 'Eq. (99)'],
    ['Effective mesh length', 'L_M', m.LM, 'm', m.note],
    ['Effective step length', 'L_S', m.LS, 'm', 'L_S = 0.75·L_C + 0.85·L_R'],
    ['Mesh (touch) voltage', 'E_m', m.Em, 'V', 'Eq. (85)'],
    ['Step voltage', 'E_s', m.Es, 'V', 'Eq. (97)'],
    ['Surface derating factor', 'C_s', t.Cs, '–', 'Eq. (27)'],
    ['Tolerable body current', 'I_B', t.Ib, 'A', `${t.body_weight} kg criterion`],
    ['Tolerable touch voltage', 'E_touch', t.E_touch, 'V', ''],
    ['Tolerable step voltage', 'E_step', t.E_step, 'V', ''],
    d.en50522 && ['Permissible touch voltage (EN 50522)', 'U_Tp', d.en50522.U_Tp, 'V', 'BS EN 50522:2022 Table B.4 · informational'],
    d.en50522 && ['IEEE 80 touch limit, body resistance only', 'E_touch,0', d.en50522.E_bare_ieee80, 'V', '1000·k/√t_s'],
    d.en50522 && d.en50522.U_vTp != null && ['Permissible prospective touch voltage (EN 50522)', 'U_vTp', d.en50522.U_vTp, 'V', 'Formula (A.3), 1000 Ω footwear · compare with E_m'],
    d.en50522 && d.en50522.U_vTp_thin != null && ['Prospective touch voltage, finite surface layer', 'U_vTp', d.en50522.U_vTp_thin, 'V', 'R_F2 = 1.5·C_s·ρ_s (C_s = ' + fmt(d.en50522.Cs, 3) + ') · conservative']
  ].filter(Boolean));
  // layout
  const tr = [];
  (d.layout?.conductors || []).forEach((c, i) => tr.push({
    x: [c[0][0], c[1][0]], y: [c[0][1], c[1][1]], mode: 'lines',
    line: { color: PAL[0], width: 2 }, showlegend: i === 0, name: 'Grid conductor', hoverinfo: 'skip'
  }));
  const rods = d.layout?.rods || [];
  if (rods.length) tr.push({
    x: rods.map(p => p[0]), y: rods.map(p => p[1]), mode: 'markers',
    marker: { size: 9, color: PAL[1], symbol: 'circle' }, name: `Ground rods (${rods.length})`
  });
  const pad = Math.max(g.Lx, g.Ly) * 0.08 + 2;
  plot('gPlotLay', tr, {
    xaxis: { title: { text: 'x (m)' }, scaleanchor: 'y', gridcolor: css('--line'), range: [-pad, g.Lx + pad] },
    yaxis: { title: { text: 'y (m)' }, gridcolor: css('--line'), range: [-pad, g.Ly + pad] },
    title: { text: `${fmt(g.Lx)} × ${fmt(g.Ly)} m, D = ${fmt(g.D)} m, L_T = ${fmt(g.LT)} m`, font: { size: 12 } }
  });
}
$('#gShape').onchange = () => { $('#gShapeBox').style.display = V('gShape') === 'rectangular' ? 'none' : ''; };
$('#gRun').onclick = e => run(e.target, async () => renderGrid(await api('/api/ieee80/design', gridPayload())));
/* A poor two-layer fit must not flow silently into the grid design. */
function confirmPoorFit(id, again) {
  const b = $(id || '#gPull');
  if (b.dataset.ack === '1') { b.dataset.ack = ''; return true; }
  b.dataset.ack = '1';
  toast((S.soil.fit_warning ? 'The soil fit is poor (' + fmt(S.soil.rms_pct, 1) + ' % RMS)'
    : 'The readings do not support all of this ' + S.soil.n_layers + '-layer model')
    + ' — see module 1. Press ' + (again || 'Pull inputs') + ' again to use it anyway.', 'err');
  return false;
}
$('#gPull').onclick = e => run(e.target, async () => {
  if (S.conductor) set('gd', S.conductor.diameter_m.toFixed(4));
  if (S.fault) { set('gIG', num(S.fault.IG_kA, 4)); set('gTs', S.fault.ts); }
  let msg = 'Inputs pulled from the earlier modules.';
  if (S.soil && (S.soil.fit_warning || S.soil.model_warning) && !confirmPoorFit()) return;
  if (S.soil) {
    const m = V('soilEquiv');
    if (S.soil.rho1 && S.soil.rho2 && S.soil.h && (m === 'auto' || m === 'grid')) {
      /* collapse the layered soil for THIS grid: its area and buried length */
      const g = gridPayload();
      const q = { rho1: S.soil.rho1, rho2: S.soil.rho2, h: S.soil.h, equivalent_method: 'grid',
        Lx: g.Lx, Ly: g.Ly, D: g.D, h_grid: g.h, n_rods: g.n_rods, Lr: g.Lr };
      if (S.soil.n_layers >= 3) { q.rho3 = S.soil.rho3; q.h2 = S.soil.h2; }
      if (S.soil.n_layers === 4) { q.rho4 = S.soil.rho4; q.h3 = S.soil.h3; }
      const eq = await api('/api/soil/equivalent', q);
      S.soil.equivalent = eq;
      set('gRho', num(eq.rho_equivalent, 1));
      msg = `Equivalent ρ = ${fmt(eq.rho_equivalent, 1)} Ω·m for this ${fmt(g.Lx)} × ${fmt(g.Ly)} m grid (grid-size rule on the ${({ 2: 'two', 3: 'three', 4: 'four' })[S.soil.n_layers]}-layer model, F = ${fmt(eq.F, 3)}). Pull again if you change the grid size.`;
    } else {
      set('gRho', num(S.soil.equivalent.rho_equivalent, 1));
    }
  }
  toast(msg, 'ok');
});
$('#gOpt').onclick = e => run(e.target, async () => {
  const p = gridPayload(); p.D_min = 1.5; p.D_step = 0.5;
  const d = await api('/api/ieee80/optimise', p);
  if (d.sweep && d.sweep.length) {
    const sw = d.sweep;
    plot('gPlotSweep', [
      { x: sw.map(s => s.D), y: sw.map(s => s.Em), mode: 'lines+markers', name: 'Mesh voltage E_m', line: { color: PAL[0], width: 2.5 } },
      { x: sw.map(s => s.D), y: sw.map(s => s.E_touch), mode: 'lines', name: 'Tolerable touch', line: { color: PAL[0], dash: 'dot' } },
      { x: sw.map(s => s.D), y: sw.map(s => s.Es), mode: 'lines+markers', name: 'Step voltage E_s', line: { color: PAL[1], width: 2.5 } },
      { x: sw.map(s => s.D), y: sw.map(s => s.E_step), mode: 'lines', name: 'Tolerable step', line: { color: PAL[1], dash: 'dot' } }
    ], {
      xaxis: { title: { text: 'Conductor spacing D (m)' }, gridcolor: css('--line') },
      yaxis: { title: { text: 'Voltage (V)' }, gridcolor: css('--line') }
    });
    $$('#gTabs .tab').forEach(x => x.classList.remove('active'));
    $('#gTabs .tab[data-t="gsweep"]').classList.add('active');
    $$('#page-grid .tabpane').forEach(x => x.classList.remove('active'));
    $('#pane-gsweep').classList.add('active');
  }
  if (d.found) {
    set('gD', d.best.D);
    /* the optimiser places added rods on the perimeter; tick the box so that
       re-evaluating the form reproduces the compliant result */
    if (d.best.n_rods) { set('gNr', d.best.n_rods); if (N('gLr') <= 0) set('gLr', 3); set('gPerim', true); }
    renderGrid(d.best.result);
    toast(`Compliant design found: ${d.best.strategy} (D = ${d.best.D} m${d.best.n_rods ? ', ' + d.best.n_rods + ' rods' : ''}).`, 'ok');
  } else {
    toast(d.note || 'No compliant design found in the search range.', 'err');
  }
});

/* ======================================================== 5. NUMERICAL === */
let BEM_ITEMS = [];
const BEM_DEF = {
  grid: { kind: 'grid', Lx: 70, Ly: 70, D: 7, depth: 0.5, radius: 0.005, x0: 0, y0: 0 },
  rod: { kind: 'rod', x: 0, y: 0, top_depth: 0.5, length: 3, radius: 0.008 },
  ring: { kind: 'ring', cx: 0, cy: 0, r: 10, depth: 0.6, radius: 0.005, n_sides: 32 },
  rectangle: { kind: 'rectangle', x0: 0, y0: 0, Lx: 12, Ly: 8, depth: 0.6, radius: 0.005 },
  conductor: { kind: 'conductor', p1: [0, 0, 0.6], p2: [20, 0, 0.6], radius: 0.005 },
  fence: { kind: 'fence', x0: -3, y0: -3, Lx: 76, Ly: 76, post_spacing: 3, post_depth: 0.76, post_radius: 0.025,
           wire: 1, wire_offset: 1, wire_depth: 0.5, bonded: 0 },
  /* 1.8.4: a fence along any outline, x,y pairs separated by semicolons */
  fencepath: { kind: 'fence', path: [[-3, -3], [73, -3], [73, 40], [40, 73], [-3, 73]], closed: 1, post_spacing: 3,
               post_depth: 0.76, post_radius: 0.025, wire: 0, wire_offset: 1, wire_depth: 0.5, bonded: 0 },
  pier: { kind: 'foundation', shape: 'pier', x: 0, y: 0, top_depth: 0, length: 3, diameter: 0.4,
          bars: 6, bar_diameter: 0.016, cover: 0.05, rho_c: 50, eps_c: 10 },
  footing: { kind: 'foundation', shape: 'strip', x0: 0, y0: 0, x1: 10, y1: 0, depth: 0.8, width: 0.6, height: 0.4,
             bars: 4, bar_diameter: 0.016, cover: 0.05, rho_c: 50, eps_c: 10 },
  /* 1.9.0: thin solid metal plates (earth plates, a raft's reinforcement as one sheet) */
  plate: { kind: 'plate', orientation: 'horizontal', x0: 0, y0: 0, Lx: 1, Ly: 1, depth: 0.6, angle: 0, strips: 0 },
  vplate: { kind: 'plate', orientation: 'vertical', x0: 0, y0: 0, length: 1, height: 1, top_depth: 0.6, angle: 0, strips: 0 }
};
/* ---------------------------------------------------- parameter labels ---
   The geometry tables used to show the raw key of each parameter, so a column
   simply read "d" or "Lx" with no unit. Every parameter now carries a name, a
   unit and a one-line explanation on hover. Keys are looked up per element
   kind first, then by the generic name. */
const PARAM_META = {
  rod: {
    L: ['Rod length', 'm', 'Driven length of the rod below ground level'],
    d: ['Rod diameter', 'm', 'Diameter of the rod — 0.016 m is a standard 16 mm rod'],
    length: ['Rod length', 'm', 'Length of the rod below its top'],
    radius: ['Rod radius', 'm', 'Radius of the rod, so half its diameter — 0.008 m is a 16 mm rod']
  },
  rods_parallel: {
    L: ['Rod length', 'm', 'Driven length of each rod'],
    d: ['Rod diameter', 'm', 'Diameter of each rod'],
    n: ['Number of rods', '', 'How many rods are connected in parallel'],
    s: ['Rod spacing', 'm', 'Centre-to-centre spacing between adjacent rods. At least twice the rod length keeps the interference between them small']
  },
  strip: {
    L: ['Tape length', 'm', 'Total buried length of the tape'],
    w: ['Tape width', 'm', 'Width of the flat tape — 0.03 m is a 30 mm tape'],
    h: ['Burial depth', 'm', 'Depth of cover from ground level to the tape']
  },
  ring: {
    radius: ['Ring radius', 'm', 'Radius of the ring measured to the conductor'],
    d: ['Conductor diameter', 'm', 'Diameter of the ring conductor'],
    h: ['Burial depth', 'm', 'Depth of cover from ground level to the ring']
  },
  plate: {
    area: ['Plate area', 'm²', 'Area of one face of the plate'],
    h: ['Burial depth', 'm', 'Depth from ground level to the top of the plate']
  },
  foundation: {
    volume_m3: ['Foundation volume', 'm³', 'Volume bounded by the outer faces of the foundation in contact with the soil: the concrete volume of a solid pad, or plan area × depth below ground for a basement. The reinforcement must be bonded and electrically continuous. The formula suits compact foundations; enter a thin raft as a plate and strip footings as a ring.']
  },
  mesh: {
    area: ['Mesh area', 'm²', 'Plan area covered by the mesh'],
    total_length: ['Total conductor', 'm', 'Total length of buried conductor in the mesh, both directions added together'],
    h: ['Burial depth', 'm', 'Depth of cover from ground level to the conductors']
  },
  grid: {
    Lx: ['Length Lx', 'm', 'Overall plan length of the grid'],
    Ly: ['Width Ly', 'm', 'Overall plan width of the grid'],
    D: ['Mesh spacing D', 'm', 'Centre-to-centre spacing between parallel conductors — the size of one mesh'],
    depth: ['Burial depth', 'm', 'Depth of cover from ground level to the conductors'],
    radius: ['Conductor radius', 'm', 'Radius of the conductor, so half its diameter — 0.005 m is a 10 mm conductor'],
    x0: ['Corner x', 'm', 'x co-ordinate of the grid corner'],
    y0: ['Corner y', 'm', 'y co-ordinate of the grid corner']
  },
  fence: {
    x0: ['Corner x', 'm', 'x co-ordinate of the fence corner'],
    y0: ['Corner y', 'm', 'y co-ordinate of the fence corner'],
    Lx: ['Fence length Lx', 'm', 'Length of the fenced rectangle'],
    Ly: ['Fence width Ly', 'm', 'Width of the fenced rectangle'],
    post_spacing: ['Post spacing', 'm', 'Maximum distance between fence posts; posts are also placed at each corner'],
    post_depth: ['Post depth', 'm', 'Depth the posts are set into the soil'],
    post_radius: ['Post radius', 'm', 'Radius of a post — 0.025 m is a 50 mm post'],
    wire: ['Buried wire (1/0)', '', '1 adds a buried conductor along the fence, connected to the fence only; 0 leaves the posts alone'],
    wire_offset: ['Wire offset', 'm', 'Distance of the buried fence wire from the fence line, positive outwards'],
    wire_depth: ['Wire depth', 'm', 'Burial depth of the fence wire'],
    bonded: ['Bonded to grid (1/0)', '', '1 connects the fence to the grid, so it rises to the full GPR; 0 isolates it, so it floats at the potential the soil imposes'],
    path: ['Outline', 'm', 'Corners of the fence line as x,y pairs separated by semicolons, e.g. 0,0; 40,0; 40,30; 0,30'],
    closed: ['Closed (1/0)', '', '1 joins the last corner back to the first; 0 leaves the fence open. Insulated sections and gates: enter each section as its own open outline (closed 0), bonded or isolated; the gap between two outlines is the gate or the insulating joint, and the results give the voltage between the sections'],
    name: ['Name', '', 'Name of the fence in the results and the report']
  },
  foundation_bem: {
    x: ['Centre x', 'm', 'x co-ordinate of the pier axis'],
    y: ['Centre y', 'm', 'y co-ordinate of the pier axis'],
    top_depth: ['Depth to top', 'm', 'Depth from ground level to the top of the concrete in contact with the soil'],
    length: ['Length', 'm', 'Length of the pier or pile in the soil'],
    diameter: ['Concrete diameter', 'm', 'Diameter of the concrete cylinder'],
    x0: ['From x', 'm', 'x co-ordinate of one end of the footing'],
    y0: ['From y', 'm', 'y co-ordinate of one end of the footing'],
    x1: ['To x', 'm', 'x co-ordinate of the other end'],
    y1: ['To y', 'm', 'y co-ordinate of the other end'],
    depth: ['Depth to axis', 'm', 'Depth from ground level to the middle of the footing section'],
    width: ['Section width', 'm', 'Width of the concrete section'],
    height: ['Section height', 'm', 'Height of the concrete section'],
    bars: ['Number of bars', '', 'Longitudinal reinforcing bars, bonded together and to the earthing conductor'],
    bar_diameter: ['Bar diameter', 'm', 'Diameter of one reinforcing bar — 0.016 m is a 16 mm bar'],
    cover: ['Cover', 'm', 'Concrete cover from the outside of the concrete to the bars'],
    rho_c: ['Concrete resistivity', 'Ω·m', 'Resistivity of the concrete: about 30–100 Ω·m in moist ground (Fagan and Lee; EPRI), several hundred when dry'],
    eps_c: ['Concrete ε_r', '', 'Relative permittivity of the concrete, used by the lightning model only; about 10 when moist']
  },
  plate_bem: {
    x0: ['Corner x', 'm', 'x co-ordinate of the corner of the plate (for a vertical plate, one end of its top edge)'],
    y0: ['Corner y', 'm', 'y co-ordinate of the corner of the plate (for a vertical plate, one end of its top edge)'],
    Lx: ['Length Lx', 'm', 'Length of the plate along its first side'],
    Ly: ['Width Ly', 'm', 'Width of the plate along its second side'],
    depth: ['Depth', 'm', 'Depth from ground level to the plate'],
    length: ['Length', 'm', 'Horizontal length of the vertical plate'],
    height: ['Height', 'm', 'Height of the vertical plate, from its top edge down'],
    top_depth: ['Depth to top', 'm', 'Depth from ground level to the top edge of the plate'],
    angle: ['Angle', '°', 'Direction of the first side (horizontal plate) or of the top edge (vertical plate) in the plan, from the x axis'],
    strips: ['Strips (0 = automatic)', '', 'Number of strips the plate is cut into across its short side, 4 to 96. 0 chooses 16, more for a wide plate near the surface (at most 64): 16 strips put the resistance within 0.3 % of an exact plate']
  },
  rectangle: {
    Lx: ['Length Lx', 'm', 'Length of the buried rectangle'],
    Ly: ['Width Ly', 'm', 'Width of the buried rectangle'],
    depth: ['Burial depth', 'm', 'Depth of cover to the conductor'],
    radius: ['Conductor radius', 'm', 'Radius of the conductor, half its diameter'],
    x0: ['Corner x', 'm', 'x co-ordinate of the first corner'],
    y0: ['Corner y', 'm', 'y co-ordinate of the first corner']
  }
};
const PARAM_GENERIC = {
  x: ['Position x', 'm', 'x co-ordinate, measured in the plan'],
  y: ['Position y', 'm', 'y co-ordinate, measured in the plan'],
  cx: ['Centre x', 'm', 'x co-ordinate of the centre'],
  cy: ['Centre y', 'm', 'y co-ordinate of the centre'],
  r: ['Ring radius', 'm', 'Radius of the ring measured to the conductor'],
  radius: ['Conductor radius', 'm', 'Radius of the conductor, so half its diameter'],
  depth: ['Burial depth', 'm', 'Depth of cover from ground level'],
  top_depth: ['Depth to top', 'm', 'Depth from ground level to the top of the rod'],
  length: ['Rod length', 'm', 'Length of the rod below its top'],
  n_sides: ['Sides', '', 'Number of straight segments used to approximate the ring'],
  p1: ['From x,y,depth', 'm', 'Start of the conductor as x, y, depth — three numbers separated by commas'],
  p2: ['To x,y,depth', 'm', 'End of the conductor as x, y, depth — three numbers separated by commas'],
  h: ['Burial depth', 'm', 'Depth of cover from ground level']
};
function paramLabel(kind, key) {
  const meta = (PARAM_META[kind] && PARAM_META[kind][key]) || PARAM_GENERIC[key];
  if (!meta) return { name: key, unit: '', tip: '' };
  return { name: meta[0], unit: meta[1], tip: meta[2] };
}
function paramField(kind, key, inputHtml) {
  const { name, unit, tip } = paramLabel(kind, key);
  return `<span class="pfield"${tip ? ` data-help="${esc(tip)}"` : ''}><label>${esc(name)}${unit ? ` <i>(${esc(unit)})</i>` : ''}</label>${inputHtml}</span>`;
}

function renderBem() {
  const tb = $('#nTable tbody'); tb.innerHTML = '';
  BEM_ITEMS.forEach((it, i) => {
    const tr = document.createElement('tr');
    const pk = it.kind === 'foundation' ? 'foundation_bem' : it.kind === 'plate' ? 'plate_bem' : it.kind;
    const flds = Object.keys(it).filter(k => k !== 'kind' && k !== 'shape' && k !== 'orientation').map(k => {
      const v = it[k];
      /* a path is a list of x,y pairs: shown and edited as "x,y; x,y; ..." (1.8.4) */
      const inp = k === 'path'
        ? `<input class="wide" data-i="${i}" data-k="${k}" data-path="1" value="${esc(v.map(q => q.join(',')).join('; '))}">`
        : Array.isArray(v)
        ? `<input data-i="${i}" data-k="${k}" value="${v.join(',')}">`
        : typeof v === 'string'
        ? `<input data-i="${i}" data-k="${k}" data-text="1" value="${esc(v)}">`
        : `<input type="number" step="any" data-i="${i}" data-k="${k}" value="${v}">`;
      return paramField(pk, k, inp);
    }).join('');
    const lab = it.kind === 'foundation' ? (it.shape === 'strip' ? 'strip footing' : 'pier / pile')
      : it.kind === 'plate' ? (String(it.orientation || 'horizontal').startsWith('v') ? 'plate (vertical)' : 'plate (horizontal)') : it.kind;
    tr.innerHTML = `<td><b>${lab}</b></td><td><div class="pgrid">${flds}</div></td><td><button class="ghost">✕</button></td>`;
    tr.querySelector('button').onclick = () => { BEM_ITEMS.splice(i, 1); renderBem(); };
    $$('input', tr).forEach(inp => inp.onchange = () => {
      const k = inp.dataset.k;
      if (inp.dataset.path) {
        const pts = inp.value.split(';').map(s => s.trim()).filter(Boolean).map(s => s.split(',').map(Number));
        if (pts.length < 2 || pts.some(q => q.length !== 2 || !q.every(isFinite))) {
          toast('A fence outline needs at least two points written as x,y; x,y; …', 'err');
          inp.value = BEM_ITEMS[i][k].map(q => q.join(',')).join('; ');
          return;
        }
        BEM_ITEMS[i][k] = pts;
        return;
      }
      if (inp.dataset.text) { BEM_ITEMS[i][k] = inp.value; return; }
      BEM_ITEMS[i][k] = inp.value.includes(',') ? inp.value.split(',').map(Number) : parseFloat(inp.value);
    });
    tb.appendChild(tr);
  });
  if (!BEM_ITEMS.length) tb.innerHTML = '<tr><td colspan="3" class="muted small" style="padding:14px">No elements yet — add a grid, rod or ring.</td></tr>';
}
$$('#page-numerical [data-add]').forEach(b => b.onclick = () => {
  BEM_ITEMS.push(JSON.parse(JSON.stringify(BEM_DEF[b.dataset.add]))); renderBem();
});
$('#nFromGrid').onclick = () => {
  const g = gridPayload();
  const lay = S.grid && S.grid.layout;
  if (g.shape !== 'rectangular' && lay && lay.notch && S.grid.geometry && S.grid.geometry.Lx === g.Lx && S.grid.geometry.Ly === g.Ly) {
    /* L- or T-shaped grid: take the clipped conductors and the rods of the evaluated layout */
    BEM_ITEMS = lay.conductors.map(([a, b]) => ({ kind: 'conductor', p1: [a[0], a[1], g.h], p2: [b[0], b[1], g.h], radius: g.d / 2 }));
    if (g.n_rods > 0 && g.Lr > 0)
      lay.rods.forEach(([x, y]) => BEM_ITEMS.push({ kind: 'rod', x: +x.toFixed(2), y: +y.toFixed(2), top_depth: g.h, length: g.Lr, radius: g.d_rod / 2 }));
    set('nRho1', g.rho); set('nIG', (g.IG_kA * 1000).toFixed(0));
    renderBem(); toast('L/T-shaped geometry built from the evaluated IEEE 80 layout.');
    return;
  }
  BEM_ITEMS = [{ kind: 'grid', Lx: g.Lx, Ly: g.Ly, D: g.D, depth: g.h, radius: g.d / 2, x0: 0, y0: 0 }];
  if (g.n_rods > 0 && g.Lr > 0 && !g.rods_on_perimeter) {
    /* rods spread over the area — the same layout as ieee80.GridGeometry.rod_positions */
    const k = Math.max(1, Math.ceil(Math.sqrt(g.n_rods)));
    let placed = 0;
    for (let i = 0; i < k && placed < g.n_rods; i++)
      for (let j = 0; j < k && placed < g.n_rods; j++, placed++)
        BEM_ITEMS.push({ kind: 'rod', x: +(g.Lx * (i + 0.5) / k).toFixed(2), y: +(g.Ly * (j + 0.5) / k).toFixed(2),
          top_depth: g.h, length: g.Lr, radius: g.d_rod / 2 });
  } else if (g.n_rods > 0 && g.Lr > 0) {
    const per = 2 * (g.Lx + g.Ly);
    for (let i = 0; i < g.n_rods; i++) {
      const s = per * i / g.n_rods;
      let x, y;
      if (s < g.Lx) { x = s; y = 0; }
      else if (s < g.Lx + g.Ly) { x = g.Lx; y = s - g.Lx; }
      else if (s < 2 * g.Lx + g.Ly) { x = 2 * g.Lx + g.Ly - s; y = g.Ly; }
      else { x = 0; y = per - s; }
      BEM_ITEMS.push({ kind: 'rod', x: +x.toFixed(2), y: +y.toFixed(2), top_depth: g.h, length: g.Lr, radius: g.d_rod / 2 });
    }
  }
  set('nRho1', g.rho); set('nIG', (g.IG_kA * 1000).toFixed(0));
  renderBem(); toast('Geometry built from the IEEE 80 grid.');
};
/* Copy the fitted layered model into the solver: the numerical solver takes
   the layers themselves, not the equivalent uniform resistivity. */
$('#nSoilPull').onclick = () => {
  const d = S.soil;
  if (!d) { toast('Fit a soil model on the soil page first.', 'err'); return; }
  if ((d.fit_warning || d.model_warning) && !confirmPoorFit('#nSoilPull', 'Use the fitted soil model')) return;
  set('nRho1', num(d.rho1, 1));
  set('nRho2', d.rho2 ? num(d.rho2, 1) : ''); set('nHl', d.h ? num(d.h, 3) : '');
  set('nRho3', d.n_layers >= 3 ? num(d.rho3, 1) : ''); set('nH2', d.n_layers >= 3 ? num(d.h2, 3) : '');
  set('nRho4', d.n_layers === 4 ? num(d.rho4, 1) : ''); set('nH3', d.n_layers === 4 ? num(d.h3, 3) : '');
  toast(`The ${({ 2: 'two', 3: 'three', 4: 'four' })[d.n_layers]}-layer soil model is now the solver's soil.`, 'ok');
};
$('#nRun').onclick = e => run(e.target, async () => {
  if (!BEM_ITEMS.length) throw new Error('Add at least one electrode element.');
  const p = {
    rho1: N('nRho1', 100), IG: N('nIG', 1000), items: BEM_ITEMS,
    segment_length: N('nSeg', 3), nx: parseInt(V('nRes')) || 61, ny: parseInt(V('nRes')) || 61,
    step_distance: N('nStep', 1), grade_ends: C('nGrade'), zones: parseZones(V('nZones'))
  };
  if (NB('nRho2') !== null && NB('nHl') !== null) { p.rho2 = NB('nRho2'); p.h_layer = NB('nHl'); }
  if (NB('nRho3') !== null || NB('nH2') !== null) { p.rho3 = NB('nRho3'); p.h_layer2 = NB('nH2'); }
  if (NB('nRho4') !== null || NB('nH3') !== null) { p.rho4 = NB('nRho4'); p.h_layer3 = NB('nH3'); }
  if (NB('nRhoV') !== null) { p.rho_v = NB('nRhoV'); p.x_v = N('nXv', 0); p.y_v = N('nYv', 0); p.angle_v = N('nAngV', 0); }
  if (NB('nAuto') !== null) p.auto_refine = NB('nAuto');
  if (S.grid) p.limits = { E_touch: S.grid.tolerable.E_touch, E_step: S.grid.tolerable.E_step };
  const d = await api('/api/bem', p);
  d._in = { items: p.items }; S.bem = d; markNav('numerical', d.checks ? d.checks.every(c => c.passed) : true);
  const lim = p.limits || {};
  kpis('nKpis', [
    { value: fmt(d.Rg) + ' <small>Ω</small>', label: 'Earth resistance R_g' },
    { value: fmt(d.GPR) + ' <small>V</small>', label: 'Ground potential rise' },
    { value: fmt(d.touch_max) + ' <small>V</small>', label: 'Max touch voltage', state: lim.E_touch ? (d.touch_max <= lim.E_touch ? 'ok' : 'bad') : '' },
    { value: fmt(d.step_max) + ' <small>V</small>', label: 'Max step voltage', state: lim.E_step ? (d.step_max <= lim.E_step ? 'ok' : 'bad') : '' },
    ...(d.fences || []).map(f => ({ value: fmt(Math.abs(f.touch_max)) + ' <small>V</small>', label: `Fence touch (${f.bonded ? 'bonded' : 'isolated'})`,
      state: lim.E_touch ? (Math.abs(f.touch_max) <= lim.E_touch ? 'ok' : 'bad') : '' })),
    { value: d.segments, label: 'Segments solved' },
    { value: fmt(d.total_length) + ' <small>m</small>', label: 'Buried length' },
    ...(d.plate_area ? [{ value: fmt(d.plate_area) + ' <small>m²</small>', label: 'Plate area' }] : [])
  ]);
  const sc = css('--line');
  const heat = (z, name) => ([{
    x: d.surface.x, y: d.surface.y, z, type: 'contour', colorscale: 'Viridis',
    contours: { coloring: 'heatmap', showlabels: true, labelfont: { size: 9, color: '#fff' } },
    colorbar: { title: { text: name, side: 'right' }, thickness: 14 }
  }]);
  const geoTraces = d.geometry.map((s, i) => ({
    x: [s.p1[0], s.p2[0]], y: [s.p1[1], s.p2[1]], mode: 'lines',
    line: { color: '#fff', width: 1.2 }, showlegend: false, hoverinfo: 'skip', opacity: .55
  }));
  if (d.soil_boundary) {
    // the vertical soil boundary across the plotted area (1.8.7)
    const b = d.soil_boundary, a = b.angle * Math.PI / 180, tx = -Math.sin(a), ty = Math.cos(a);
    const xs = d.surface.x, ys = d.surface.y, L = Math.hypot(xs[xs.length - 1] - xs[0], ys[ys.length - 1] - ys[0]);
    geoTraces.push({ x: [b.x - L * tx, b.x + L * tx], y: [b.y - L * ty, b.y + L * ty], mode: 'lines',
      line: { color: '#ffd166', width: 2, dash: 'dash' }, name: `Soil boundary (ρ′ = ${fmt(b.rho)} Ω·m beyond)`,
      showlegend: false, hoverinfo: 'name' });
  }
  plot('nPlotSurf', heat(d.surface.V, 'V').concat(geoTraces), {
    xaxis: { title: { text: 'x (m)' }, scaleanchor: 'y', gridcolor: sc, range: [d.surface.x[0], d.surface.x[d.surface.x.length - 1]] },
    yaxis: { title: { text: 'y (m)' }, gridcolor: sc, range: [d.surface.y[0], d.surface.y[d.surface.y.length - 1]] }
  });
  plot('nPlotTouch', heat(d.surface.touch, 'U_T (V)').concat(geoTraces), {
    xaxis: { title: { text: 'x (m)' }, scaleanchor: 'y', gridcolor: sc, range: [d.surface.x[0], d.surface.x[d.surface.x.length - 1]] },
    yaxis: { title: { text: 'y (m)' }, gridcolor: sc, range: [d.surface.y[0], d.surface.y[d.surface.y.length - 1]] }
  });
  Plotly.react('nPlot3d', [{
    x: d.surface.x, y: d.surface.y, z: d.surface.V, type: 'surface',
    colorscale: 'Viridis', contours: { z: { show: true, usecolormap: true, project: { z: true } } },
    colorbar: { title: { text: 'V' }, thickness: 14 }
  }], baseLayout({
    scene: {
      xaxis: { title: 'x (m)' }, yaxis: { title: 'y (m)' }, zaxis: { title: 'Potential (V)' },
      camera: { eye: { x: 1.5, y: -1.6, z: 1.1 } }
    }, margin: { l: 0, r: 0, t: 10, b: 0 }
  }), { displaylogo: false, responsive: true });
  PLOTS['nPlot3d'] = true;
  const pr = d.profile;
  plot('nPlotProf', [
    { x: pr.s, y: pr.V, mode: 'lines', name: 'Surface potential', line: { color: PAL[0], width: 2.5 } },
    { x: pr.s, y: pr.touch, mode: 'lines', name: 'Touch voltage', line: { color: PAL[1], width: 2.5 } },
    { x: pr.s, y: pr.step, mode: 'lines', name: `Step voltage (${pr.step_distance} m)`, line: { color: PAL[2], width: 2.5 } },
    lim.E_touch ? { x: [pr.s[0], pr.s[pr.s.length - 1]], y: [lim.E_touch, lim.E_touch], mode: 'lines', name: 'Tolerable touch', line: { color: PAL[1], dash: 'dot' } } : null,
    lim.E_step ? { x: [pr.s[0], pr.s[pr.s.length - 1]], y: [lim.E_step, lim.E_step], mode: 'lines', name: 'Tolerable step', line: { color: PAL[2], dash: 'dot' } } : null
  ].filter(Boolean), {
    xaxis: { title: { text: 'Distance along the traverse (m)' }, gridcolor: sc },
    yaxis: { title: { text: 'Voltage (V)' }, gridcolor: sc }
  });
  plot('nPlotCur', [{
    x: d.current.map(c => c.x), y: d.current.map(c => c.y), mode: 'markers',
    marker: {
      size: 8, color: d.current.map(c => c.I), colorscale: 'Plasma', showscale: true,
      colorbar: { title: { text: 'I (A)' }, thickness: 14 }
    },
    text: d.current.map(c => `${c.tag}<br>I = ${fmt(c.I)} A<br>J = ${fmt(c.density)} A/m²`), hoverinfo: 'text'
  }], {
    xaxis: { title: { text: 'x (m)' }, scaleanchor: 'y', gridcolor: sc },
    yaxis: { title: { text: 'y (m)' }, gridcolor: sc }
  });
  const g3 = { x: [], y: [], z: [] };
  d.geometry.forEach(s => { g3.x.push(s.p1[0], s.p2[0], null); g3.y.push(s.p1[1], s.p2[1], null); g3.z.push(-s.p1[2], -s.p2[2], null); });
  if (!(window.esGrid3d && window.esGrid3d.render('nPlotGeo', d))) Plotly.react('nPlotGeo', [{ ...g3, type: 'scatter3d', mode: 'lines', line: { color: PAL[0], width: 4 }, name: 'Electrodes' }],
    baseLayout({ scene: { xaxis: { title: 'x (m)' }, yaxis: { title: 'y (m)' }, zaxis: { title: 'z (m, down −)' }, aspectmode: 'data' }, margin: { l: 0, r: 0, t: 10, b: 0 } }),
    { displaylogo: false, responsive: true });
  if (!$('#nPlotGeo').dataset.three) PLOTS['nPlotGeo'] = true; else delete PLOTS['nPlotGeo'];

  $('#nOut').innerHTML = checksHtml(d.checks, d.narrative, d.cross_check) + rows([
    ['Soil model', '—', d.soil, '', ''],
    ['Discretised segments', 'N', d.segments, '–', ''],
    ...(d.solver_text ? [['Solution method', '—', d.solver_text, '', '']] : []),
    ...(d.refinement ? [['Automatic refinement', '—', refineText(d.refinement), '', '']] : []),
    ['Total buried length', 'L', d.total_length, 'm', d.plate_area ? 'conductors, rods and foundations' : ''],
    ...(d.plate_area ? [['Plate area', 'A_p', d.plate_area, 'm²', `${d.plates} plate(s), cut into strips`]] : []),
    ['Injected current', 'I_G', d.IG, 'A', ''],
    ['Earth resistance', 'R_g', d.Rg, 'Ω', 'R_g = GPR / I_G'],
    ['Ground potential rise', 'GPR', d.GPR, 'V', ''],
    ['Maximum touch voltage', 'U_T', d.touch_max, 'V', `at x = ${fmt(d.touch_at[0])} m, y = ${fmt(d.touch_at[1])} m`],
    ['Maximum step voltage', 'U_S', d.step_max, 'V', `at x = ${fmt(d.step_at[0])} m, y = ${fmt(d.step_at[1])} m`],
    ['Minimum segment current', '—', d.I_min, 'A', ''],
    ['Maximum segment current', '—', d.I_max, 'A', '']
  ]) + (d.probes && d.probes.length ? `<h4 style="margin:12px 0 6px">Reference points</h4>
    <table class="data"><thead><tr><th>Point</th><th style="text-align:right">x</th><th style="text-align:right">y</th><th style="text-align:right">Potential (V)</th><th style="text-align:right">Touch (V)</th></tr></thead><tbody>` +
    d.probes.map(q => `<tr><td>${esc(q.label)}</td><td class="n">${fmt(q.x)}</td><td class="n">${fmt(q.y)}</td><td class="n">${fmt(q.V)}</td><td class="n">${fmt(q.touch)}</td></tr>`).join('') +
    '</tbody></table>' : '') + bemNetworksHtml(d) +
    (S.grid && d.probes?.[0] ? `<div class="note info">Direct comparison — IEEE 80 closed-form mesh voltage
      <b>${fmt(S.grid.mesh.Em)} V</b> against the numerical corner-mesh touch voltage
      <b>${fmt(d.probes[0].touch)} V</b>: a difference of
      <b>${fmt((d.probes[0].touch / S.grid.mesh.Em - 1) * 100, 1)} %</b>.</div>` : '');
  if (typeof window.esBemExtras === 'function') window.esBemExtras(d);
  if (typeof window.esRefreshGoverning === 'function') window.esRefreshGoverning();
  toast('Numerical solution complete.', 'ok');
});

function bemNetworksHtml(d) {
  let h = '';
  if (d.networks && d.networks.length > 1) {
    h += `<h4 style="margin:12px 0 6px">Separate metal networks</h4>
    <table class="data"><thead><tr><th>Network</th><th style="text-align:right">Potential (V)</th><th style="text-align:right">% of GPR</th>
      <th style="text-align:right">Own resistance (Ω)</th><th style="text-align:right">Transfer from grid (V)</th></tr></thead><tbody>` +
      d.networks.map(n => `<tr><td>${esc(n.name)}${n.kind === 'main' ? ' (energised)' : ' (floating)'}</td><td class="n">${fmt(n.V)}</td>
        <td class="n">${fmt(n.V_pct_GPR, 1)}</td><td class="n">${fmt(n.R_self, 3)}</td><td class="n">${fmt(n.transfer_from_main)}</td></tr>`).join('') +
      '</tbody></table><div class="hint">Own resistance is the network energised alone with the others present but floating. The transfer voltage is what a person bridging the grid and that network would see.</div>';
  }
  (d.fences || []).forEach(f => {
    h += `<h4 style="margin:12px 0 6px">Fence — ${esc(f.name)} (${f.bonded ? 'bonded to the grid' : 'isolated'})</h4>` + rows([
      ['Fence potential', 'V_F', f.V_fence, 'V', `${fmt(f.V_pct_GPR, 1)} % of GPR`],
      ['Touch, standing inside', 'U_T,in', Math.abs(f.touch_inside.touch_max), 'V', `at x = ${fmt(f.touch_inside.at[0])} m, y = ${fmt(f.touch_inside.at[1])} m`],
      ['Touch, standing outside', 'U_T,out', Math.abs(f.touch_outside.touch_max), 'V', `at x = ${fmt(f.touch_outside.at[0])} m, y = ${fmt(f.touch_outside.at[1])} m`],
      ['Step across the fence line', 'U_S', f.step_across, 'V', ''],
      ['Posts modelled', '—', String(f.posts), '–', '']
    ]);
  });
  return h;
}

$('#tRun').onclick = e => run(e.target, async () => {
  if (!BEM_ITEMS.length) throw new Error('Add the station electrodes first.');
  const ang = N('tDir', 0) * Math.PI / 180;
  const st = V('tStart').split(',').map(Number);
  if (st.length < 2 || st.some(v => !isFinite(v))) throw new Error('Give the start point as x, y.');
  const p = {
    rho1: N('nRho1', 100), IG: N('nIG', 1000), items: BEM_ITEMS, segment_length: N('nSeg', 3),
    route: {
      start: st, direction: [Math.cos(ang), Math.sin(ang)], length: N('tLen', 1000), depth: N('tDepth', 1),
      kind: V('tKind'), radius: N('tRad', 0.1), metal: V('tMetal'), wall: NB('tWall'), r_dc_per_km: NB('tRdc'),
      coating_res: NB('tCoat'), leak_ohm_km: NB('tLeak'), near: V('tNear'), far: V('tFar'), R_far: NB('tRfar'),
      coupled: C('tCoupled'),
      access_points: V('tAccess').split(',').map(Number).filter(v => isFinite(v) && v > 0),
      path: parsePoints(V('tPath')),
      induced: NB('tIndI') ? Object.assign({ I_A: NB('tIndI'), d: N('tIndD', 30), s_from: N('tIndA', 0), s_to: NB('tIndB') },
        V('tIndPath').trim() ? { line_path: V('tIndPath').split(';').map(q => q.trim()).filter(Boolean).map(q => q.split(',').map(Number)) } : {},
        $('#tIndSw') && V('tIndSw') !== '0' ? { screen: { n_wires: +V('tIndSw'), sw_r_km: N('tIndSwR', 0.33), sw_gmr: N('tIndSwG', 0.004), d_phase_sw: N('tIndSwD', 8), d_sw: N('tIndSwS', 10) } } : {}) : null
    }
  };
  if (NB('nRho2') !== null && NB('nHl') !== null) { p.rho2 = NB('nRho2'); p.h_layer = NB('nHl'); }
  if (NB('nRho3') !== null || NB('nH2') !== null) { p.rho3 = NB('nRho3'); p.h_layer2 = NB('nH2'); }
  if (NB('nRho4') !== null || NB('nH3') !== null) { p.rho4 = NB('nRho4'); p.h_layer3 = NB('nH3'); }
  if (NB('nRhoV') !== null) { p.rho_v = NB('nRhoV'); p.x_v = N('nXv', 0); p.y_v = N('nYv', 0); p.angle_v = N('nAngV', 0); }
  if (S.grid) p.limits = { E_touch: S.grid.tolerable.E_touch };
  const d = await api('/api/transfer', p);
  S.transfer = d;
  const pr = d.profile, sc = css('--line');
  $('#tOut').innerHTML = `<div id="tPlot" class="plot" style="height:300px;margin-top:10px"></div>` +
    `<div class="note ${d.passed === false ? 'bad' : 'info'}">${esc(d.narrative)}</div>` + rows([
      ['Series impedance', 'z', `${fmt(d.z_per_km[0], 3)} + j${fmt(d.z_per_km[1], 3)}`, 'Ω/km', 'earth return (Carson) plus the metal'],
      ['Leakage resistance', 'r_L', d.leak_ohm_km === null ? '∞' : d.leak_ohm_km, 'Ω·km', d.parameter_note || ''],
      ['Attenuation length', '1/α', d.attenuation_length === null ? '∞' : d.attenuation_length, 'm', 'distance over which the metal potential falls by 1/e'],
      ['GPR without the conductor', '—', d.GPR_without, 'V', ''],
      ['GPR with it', 'GPR', d.GPR, 'V', `current drawn away ${fmt(d.I_diverted)} A`],
      ['Far-end metal potential', 'V_far', d.V_far, 'V', `${fmt(d.V_far_pct, 1)} % of GPR`],
      ['Far-end transferred touch', 'U_T', d.transfer_far, 'V', d.E_touch ? `tolerable ${fmt(d.E_touch)} V` : ''],
      ['Largest touch along the route', '—', d.touch_max, 'V', `at ${fmt(d.touch_max_at)} m`],
      d.model === 'coupled' ? ['Solution', '—', `with the station (${d.segments.route} route segments)`, '',
        `one-way line model: GPR ${fmt(d.one_way.GPR)} V, far end ${fmt(d.one_way.V_far_pct, 1)} %, largest touch ${fmt(d.one_way.touch_max)} V`]
        : ['Solution', '—', 'one-way line model', '', ''],
      ...(d.circuit_field ? [d.circuit_field.skipped
        ? ['Circuit-field check', '—', 'not run', '', d.circuit_field.skipped]
        : ['Circuit-field check', '—', `${d.circuit_field.segments} segments`, '',
           `station and route as one network with conductor impedance and mutual inductance: current drawn ${fmt(d.circuit_field.I_diverted)} A, far end ${fmt(d.circuit_field.V_far_pct, 1)} %, largest touch ${fmt(d.circuit_field.touch_max)} V; the larger touch of the two is the design value`]] : [])
    ]) + `<table class="data" style="margin-top:8px"><thead><tr><th>Access point (m)</th><th style="text-align:right">Metal (V)</th><th style="text-align:right">Soil (V)</th><th style="text-align:right">Touch (V)</th>${d.access.some(a => a.touch_check !== undefined) ? '<th style="text-align:right">Check (V)</th>' : ''}<th></th></tr></thead><tbody>` +
    d.access.map(a => `<tr><td>${fmt(a.s)}</td><td class="n">${fmt(a.V_metal)}</td><td class="n">${fmt(a.V_soil)}</td><td class="n">${fmt(a.touch)}</td>${a.touch_check !== undefined ? `<td class="n">${fmt(a.touch_check)}</td>` : ''}<td>${a.passed === null || a.passed === undefined ? '' : (a.passed ? '✓' : '✗')}</td></tr>`).join('') +
    '</tbody></table>' + (d.induced ? rows([
      ...(d.induced.screening ? [['Screening factor of the shield wires', 'k', d.induced.screening.k_abs, '—',
        `earth-return current ${fmt(d.induced.screening.I_earth)} A of ${fmt(d.induced.screening.I_line)} A in the line; angle ${fmt(d.induced.screening.k_angle_deg, 1)}° not carried`]] : []),
      ['Mutual impedance to the faulted line', 'z_m', `${fmt(d.induced.zm_per_km[0], 3)} + j${fmt(d.induced.zm_per_km[1], 3)}`, 'Ω/km', `at ${fmt(d.induced.d)} m (Carson)`],
      ['Induced EMF', 'E', d.induced.emf_total, 'V', d.induced.mode === 'geometry'
        ? `up to ${fmt(d.induced.emf_per_km)} V/km, ${fmt(d.induced.exposure_m)} m exposed, nearest approach ${fmt(d.induced.d)} m`
        : `${fmt(d.induced.emf_per_km)} V/km over ${fmt(d.induced.s_from)}–${fmt(d.induced.s_to)} m`],
      ['Largest touch from induction alone', '—', d.induced.touch_induced_max, 'V', `at ${fmt(d.induced.touch_induced_at)} m; added to the conductive part above as a phasor`]
    ]) : '') + (d.notes || []).map(n => `<div class="note info">${esc(n)}</div>`).join('') +
    (d.remedy && d.remedy.length ? '<ul class="small">' + d.remedy.map(r => `<li>${esc(r)}</li>`).join('') + '</ul>' : '');
  plot('tPlot', [
    { x: pr.s, y: pr.V_metal, mode: 'lines', name: 'Metal potential', line: { color: PAL[0], width: 2.5 } },
    { x: pr.s, y: pr.V_soil, mode: 'lines', name: 'Soil potential', line: { color: PAL[2], width: 2 } },
    { x: pr.s, y: pr.touch, mode: 'lines', name: 'Touch (metal − soil)', line: { color: PAL[1], width: 2.5 } },
    d.E_touch ? { x: [0, d.length], y: [d.E_touch, d.E_touch], mode: 'lines', name: 'Tolerable touch', line: { color: PAL[1], dash: 'dot' } } : null
  ].filter(Boolean), {
    xaxis: { title: { text: 'Distance from the station (m)' }, gridcolor: sc },
    yaxis: { title: { text: 'Voltage (V)' }, gridcolor: sc }
  });
  toast('Transferred potential computed.', 'ok');
});

$('#hRun').onclick = e => run(e.target, async () => {
  if (!BEM_ITEMS.length) throw new Error('Add the electrodes first.');
  const [model, level] = V('hModel').split('|');
  const wave = V('hWave');
  const wf = wave === 'tb781' ? ['first_tb781', 'subsequent_tb781'] : ['first_heidler', 'subsequent_heidler'];
  const p = {
    items: BEM_ITEMS.filter(it => it.kind !== 'fence'), rho0: NB('hRho') ?? N('nRho1', 100), eps_r: N('hEps', 10),
    soil_model: model, level, f_max: N('hFmax', 10) * 1e6, waveforms: wf,
    peaks: { [wf[0]]: N('hI1', 31.1), [wf[1]]: N('hI2', 11.8) }
  };
  if (V('hLayers') === 'layered' && NB('nRho2') !== null && NB('nHl') !== null) {
    p.rho0 = N('nRho1', 100);
    const rho = [NB('nRho2')], h = [NB('nHl')];
    if (NB('nRho3') !== null && NB('nH2') !== null) { rho.push(NB('nRho3')); h.push(NB('nH2')); }
    if (rho.length === 2 && NB('nRho4') !== null && NB('nH3') !== null) { rho.push(NB('nRho4')); h.push(NB('nH3')); }
    p.layers = { rho, h };
    /* 1.13.0: a layer may have its own frequency dependence and permittivity */
    const per = [1, 2, 3, 4].slice(0, rho.length + 1).map(k => {
      const m = $('#hL' + k + 'Model') ? V('hL' + k + 'Model') : '', e = $('#hL' + k + 'Eps') ? NB('hL' + k + 'Eps') : null;
      if (!m && e === null) return null;
      const q = {};
      if (m) { [q.soil_model, q.level] = m.split('|'); }
      if (e !== null) q.eps_r = e;
      return q;
    });
    if (per.some(Boolean)) p.layer_soil = per;
  }
  if ($('#hIon').checked) p.E0 = N('hE0', 400);
  if (BEM_ITEMS.some(it => it.kind === 'fence')) toast('Fences are left out of the lightning model.', '');
  if (NB('nRhoV') !== null) toast('The lightning response uses horizontally layered soil only: the vertical soil boundary is left out.', '');
  const fd = V('hFeed').trim();
  if (fd) {
    const v = fd.split(',').map(Number);
    if (v.length < 2 || v.some(x => !isFinite(x))) throw new Error('Give the injection point as x, y, depth.');
    p.feed = v;
  }
  const d = await api('/api/hf', p);
  S.hf = d;
  const sc = css('--line');
  const r1 = d.responses[wf[0]], r2 = d.responses[wf[1]];
  const ion = !!d.ionisation;
  const kp = (r, lab) => ion
    ? `<div class="kpi"><div class="v">${fmt(r.Z_impulse_ion)} <small>Ω</small></div><div class="l">Impulse impedance, ${lab} (ionised; ${fmt(r.Z_impulse)} without)</div></div>
       <div class="kpi"><div class="v">${fmt(r.IC_ion, 2)}</div><div class="l">Impulse coefficient, ${lab} (ionised; ${fmt(r.IC, 2)} without)</div></div>`
    : `<div class="kpi"><div class="v">${fmt(r.Z_impulse)} <small>Ω</small></div><div class="l">Impulse impedance, ${lab}</div></div>
       <div class="kpi"><div class="v">${fmt(r.IC, 2)}</div><div class="l">Impulse coefficient, ${lab}</div></div>`;
  $('#hOut').innerHTML = `<div class="kpis" style="margin-top:10px">
      <div class="kpi"><div class="v">${fmt(d.R)} <small>Ω</small></div><div class="l">Low-frequency R</div></div>
      ${kp(r1, 'first')}${kp(r2, 'subsequent')}
    </div>
    <div id="hPlotZ" class="plot" style="height:320px"></div>
    <div id="hPlotT" class="plot" style="height:500px"></div>
    <div class="note info">${esc(d.narrative)}</div>` +
    (d.warnings || []).map(w => `<div class="note warn"><b>Discretisation.</b> ${esc(w)}</div>`).join('') + rows([
      ['Soil', '—', d.soil, '', ''],
      ['Segments / nodes', 'N', `${d.segments} / ${d.nodes}`, '', d.grading
        ? `thin-wire model, graded: ${fmt(d.grading.s0, 2)} m at the injection, growing ${fmt(100 * d.grading.alpha, 1)} % of the distance from it, up to ${fmt(d.grading.s_max, 2)} m`
        : `thin-wire model, ${fmt(d.seg_len, 2)} m segments`],
      ['Injection point', '—', d.feed.map(v => fmt(v)).join(', '), 'm', 'nearest node'],
      ['Low-frequency resistance', 'R_LF', d.R, 'Ω', 'Z(jω) as ω → 0'],
      ['First stroke: peak current', 'I_p', r1.I_peak_kA, 'kA', r1.label],
      ['First stroke: peak potential rise', 'V_p', r1.V_peak_kV, 'kV', `at ${fmt(r1.t_V_peak)} µs; R·I_p = ${fmt(r1.V_lf_kV)} kV`],
      ['Subsequent stroke: peak current', 'I_p', r2.I_peak_kA, 'kA', r2.label],
      ['Subsequent stroke: peak potential rise', 'V_p', r2.V_peak_kV, 'kV', `at ${fmt(r2.t_V_peak)} µs; R·I_p = ${fmt(r2.V_lf_kV)} kV`],
      ion && ['Ionisation current', 'I_g', d.ionisation.Ig_kA, 'kA', `E₀ = ${fmt(d.ionisation.E0)} kV/m, ρ = ${fmt(d.ionisation.rho)} Ω·m`],
      ion && ['First stroke with ionisation', 'V_p,i', r1.V_peak_ion_kV, 'kV', `R falls to ${fmt(r1.R_min)} Ω at the current peak`],
      ion && ['Subsequent stroke with ionisation', 'V_p,i', r2.V_peak_ion_kV, 'kV', `R falls to ${fmt(r2.R_min)} Ω`]
    ].filter(Boolean)) + (d.single && d.single.alipio ? `<div class="note info">Alipio–Visacro formulas for a horizontal electrode of this length
      (frequency-dependent soil): impulse coefficient ${fmt(d.single.alipio.first.IC, 2)} (first) and
      ${fmt(d.single.alipio.subsequent.IC, 2)} (subsequent), effective length ${fmt(d.single.alipio.first.L_eff, 0)} m and
      ${fmt(d.single.alipio.subsequent.L_eff, 0)} m.</div>` : '') +
    (d.notes || []).map(n => `<div class="note">${esc(n)}</div>`).join('');
  plot('hPlotZ', [
    { x: d.f, y: d.absZ.map(z => z / d.R), mode: 'lines', name: '|Z| / R', line: { color: PAL[0], width: 2.5 } },
    { x: d.f, y: d.phase, mode: 'lines', name: 'Phase (°)', yaxis: 'y2', line: { color: PAL[1], width: 1.8, dash: 'dot' } }
  ], {
    xaxis: { title: { text: 'Frequency (Hz)' }, type: 'log', gridcolor: sc },
    yaxis: { title: { text: '|Z(jω)| / R' }, type: 'log', gridcolor: sc },
    yaxis2: { title: { text: 'Phase (°)' }, overlaying: 'y', side: 'right', showgrid: false },
    margin: { l: 62, r: 60, t: 26, b: 60 }, legend: { orientation: 'h', y: -0.32, yanchor: 'top', font: { size: 11 } }
  });
  plot('hPlotT', [
    { x: r1.t_us, y: r1.v_kV, mode: 'lines', name: 'Potential rise, first (kV)', line: { color: PAL[0], width: 2.4 } },
    { x: r1.t_us, y: r1.i_kA, mode: 'lines', name: 'Current, first (kA)', yaxis: 'y2', line: { color: PAL[0], width: 1.2, dash: 'dot' } },
    { x: r2.t_us, y: r2.v_kV, mode: 'lines', name: 'Potential rise, subsequent (kV)', line: { color: PAL[1], width: 2.4 } },
    { x: r2.t_us, y: r2.i_kA, mode: 'lines', name: 'Current, subsequent (kA)', yaxis: 'y2', line: { color: PAL[1], width: 1.2, dash: 'dot' } },
    ion ? { x: r1.t_us, y: r1.v_ion_kV, mode: 'lines', name: 'First, with ionisation (kV)', line: { color: PAL[0], width: 1.8, dash: 'dash' } } : null,
    ion ? { x: r2.t_us, y: r2.v_ion_kV, mode: 'lines', name: 'Subsequent, with ionisation (kV)', line: { color: PAL[1], width: 1.8, dash: 'dash' } } : null
  ].filter(Boolean), {
    xaxis: { title: { text: 'Time (µs)' }, gridcolor: sc },
    yaxis: { title: { text: 'Potential rise (kV)' }, gridcolor: sc },
    yaxis2: { title: { text: 'Current (kA)' }, overlaying: 'y', side: 'right', showgrid: false },
    margin: { l: 62, r: 60, t: 26, b: 175 }, legend: { orientation: 'h', y: -0.19, yanchor: 'top', font: { size: 11 } }
  });
  toast('Lightning response computed.', 'ok');
});

/* ========================================================= 6. BUILDING === */
let BUILD_ITEMS = [];
const BUILD_DEF = {
  rod: { type: 'rod', L: 3, d: 0.016 },
  rods_parallel: { type: 'rods_parallel', L: 3, d: 0.016, n: 3, s: 6 },
  strip: { type: 'strip', L: 20, w: 0.03, h: 0.7 },
  ring: { type: 'ring', radius: 6, d: 0.01, h: 0.7 },
  plate: { type: 'plate', area: 1, h: 1.0 },
  foundation: { type: 'foundation', volume_m3: 400 },
  mesh: { type: 'mesh', area: 200, total_length: 120, h: 0.7 }
};
function renderBuild() {
  const tb = $('#bTable tbody'); tb.innerHTML = '';
  BUILD_ITEMS.forEach((it, i) => {
    const tr = document.createElement('tr');
    const flds = Object.keys(it).filter(k => k !== 'type' && k !== '_R').map(k =>
      paramField(it.type, k,
        `<input type="number" step="any" data-i="${i}" data-k="${k}" value="${it[k]}">`)).join('');
    tr.innerHTML = `<td><b>${it.type}</b></td><td><div class="pgrid">${flds}</div></td><td class="n">${it._R !== undefined ? fmt(it._R) : '—'}</td><td><button class="ghost">✕</button></td>`;
    tr.querySelector('button').onclick = () => { BUILD_ITEMS.splice(i, 1); renderBuild(); };
    $$('input', tr).forEach(inp => inp.onchange = () => { BUILD_ITEMS[i][inp.dataset.k] = parseFloat(inp.value); });
    tb.appendChild(tr);
  });
  if (!BUILD_ITEMS.length) tb.innerHTML = '<tr><td colspan="4" class="muted small" style="padding:14px">No electrodes yet.</td></tr>';
}
$$('#page-building [data-badd]').forEach(b => b.onclick = () => {
  BUILD_ITEMS.push(JSON.parse(JSON.stringify(BUILD_DEF[b.dataset.badd]))); renderBuild();
});
$('#bDev').onchange = () => {
  const rcd = V('bDev') === 'rcd', dv = V('bDev');
  $('#bCurveBox').style.display = dv === 'mcb' ? '' : 'none';
  $('#bFuseSysBox').style.display = (dv === 'fuse_iec' || dv === 'fuse_gm') ? '' : 'none';
  $('#bFusePtsBox').style.display = dv === 'fuse_curve' ? '' : 'none';
  $('#bFuseTolBox').style.display = dv === 'fuse_curve' ? '' : 'none';
  if (!dv.startsWith('fuse_')) $('#bFusePlot').style.display = 'none';
  $('#bRatingU').textContent = rcd ? 'A (IΔn)' : 'A';
  if (rcd && N('bRating') > 5) set('bRating', 0.03);
};
$('#bRun').onclick = e => run(e.target, async () => {
  if (!BUILD_ITEMS.length) throw new Error('Add at least one earth electrode.');
  const p = {
    system: V('bSys'), U0: N('bU0', 230), rho: N('bRho', 100),
    electrodes: BUILD_ITEMS.map(it => { const o = { ...it }; delete o._R; return o; }),
    device: { kind: V('bDev'), rating_A: N('bRating', 32), curve: V('bCurve'), system: V('bFuseSys'),
              points: V('bDev') === 'fuse_curve' ? V('bFusePts') : undefined, tolerance_pct: N('bFuseTol', 0) },
    circuit: V('bCircuit'), Z_line: N('bZl', 0), Z_pe: N('bZpe', 0),
    Z_source: N('bZs', 0), UL: N('bUL', 50), separation: N('bSep', 0)
  };
  const d = await api('/api/building', p);
  d._in = p; S.building = d; markNav('building', d.passed);
  d.electrodes.forEach((r, i) => { if (BUILD_ITEMS[i]) BUILD_ITEMS[i]._R = r.R; });
  renderBuild();
  kpis('bKpis', [
    { value: fmt(d.RA) + ' <small>Ω</small>', label: 'Electrode resistance R_A' },
    { value: fmt(d.Zs) + ' <small>Ω</small>', label: 'Earth-fault loop Z_s' },
    { value: fmt(d.device.Ia) + ' <small>A</small>', label: 'Operating current I_a' },
    { value: d.disconnection.required === false ? 'not required' : fmt(d.disconnection.t) + ' <small>s</small>', label: 'Max disconnection time' },
    { value: fmt(d.touch_voltage.Ut) + ' <small>V</small>', label: 'Prospective touch voltage', state: d.touch_voltage.Ut <= N('bUL', 50) ? 'ok' : 'bad' },
    { value: (d.rcd?.selected_mA ? fmt(d.rcd.selected_mA) + ' <small>mA</small>' : '—'), label: 'Largest permissible RCD' }
  ]);
  $('#bChecks').innerHTML = checksHtml(d.checks, d.narrative);
  const si = d.system_info || {};
  $('#bOut').innerHTML = `<div class="note info"><b>${esc(si.name || d.system)}</b> — ${esc(si.description || '')}
      <br><b>Fault path:</b> ${esc(si.fault_path || '')} <br><b>Protection:</b> ${esc(si.protection || '')}</div>` +
    rows([
      ['Voltage to earth', 'U₀', d.U0, 'V', ''],
      ['Soil resistivity', 'ρ', d.rho, 'Ω·m', ''],
      ['Combined electrode resistance', 'R_A', d.RA, 'Ω', d.combination.note || `${d.combination.n} electrode(s) in parallel`],
      d.combination.mutual && ['Ideal parallel value (no mutual resistance)', '—', d.combination.ideal, 'Ω', 'for comparison only'],
      ['Earth-fault loop impedance', 'Z_s', d.Zs, 'Ω', ''],
      ['Operating current', 'I_a', d.device.Ia, 'A', d.device.basis],
      d.device.If_min && ['Fuse operating time at C_min·U₀/Z_s', 't_op', d.device.t_operate ?? 'does not operate', d.device.t_operate != null ? 's' : '', `I_f = ${fmt(d.device.If_min)} A, ${d.device.t_operate_how || ''}`],
      ['Maximum disconnection time', 't', d.disconnection.required === false ? 'not required (U₀ ≤ 50 V)' : d.disconnection.t, d.disconnection.required === false ? '' : 's', d.disconnection.rule],
      ['Prospective touch voltage', 'U_t', d.touch_voltage.Ut, 'V', d.touch_voltage.formula],
      d.rcd && ['Maximum permissible IΔn', 'IΔn', d.rcd.max_IdN * 1000, 'mA', 'R_A · IΔn ≤ ' + fmt(N('bUL', 50)) + ' V'],
      d.rcd && ['30 mA RCD satisfies R_A·IΔn ≤ 50 V', '—', d.rcd.additional_protection_30mA, '', 'IEC 60364-4-41 §411.5.3; additional protection §415.1']
    ]) + `<table class="data"><thead><tr><th>Electrode</th><th style="text-align:right">R (Ω)</th><th>Formula</th></tr></thead><tbody>` +
    d.electrodes.map(el => `<tr><td>${esc(el.type)}</td><td class="n">${fmt(el.R)}</td><td class="src">${esc(el.formula || el.error || '')}</td></tr>`).join('') + '</tbody></table>';
  // sensitivity: R vs rho
  const rr = [], RR = [];
  for (let i = 0; i < 40; i++) { rr.push(10 + i * 25); }
  const scale = d.RA / Math.max(d.rho, 1e-6);
  rr.forEach(r => RR.push(scale * r));
  plot('bPlot', [
    { x: rr, y: RR, mode: 'lines', name: 'R_A', line: { color: PAL[0], width: 2.5 } },
    { x: [d.rho], y: [d.RA], mode: 'markers', name: 'design point', marker: { size: 11, color: PAL[1] } },
    d.checks[0]?.RA_max ? { x: [rr[0], rr[rr.length - 1]], y: [d.checks[0].RA_max, d.checks[0].RA_max], mode: 'lines', name: 'R_A,max', line: { color: PAL[1], dash: 'dot' } } : null
  ].filter(Boolean), {
    xaxis: { title: { text: 'Soil resistivity (Ω·m)' }, gridcolor: css('--line') },
    yaxis: { title: { text: 'Electrode resistance R_A (Ω)' }, gridcolor: css('--line') }
  });
  if (p.device.kind.startsWith('fuse_')) await fusePlot(p.device, d); else $('#bFusePlot').style.display = 'none';
  toast('Installation assessed.', 'ok');
});
/* 1.8.6: the fuse's time–current band (IEC 60269 gates) or curve, with I_a
   at the required time and the prospective fault current */
async function fusePlot(dev, d) {
  const kind = { fuse_iec: 'gG', fuse_gm: 'gM', fuse_am: 'aM', fuse_curve: 'gG' }[dev.kind];
  const f = await api('/api/fuse', { kind, rating: dev.rating_A, system: dev.system,
    points: dev.kind === 'fuse_curve' ? dev.points : undefined, tolerance_pct: dev.kind === 'fuse_curve' ? dev.tolerance_pct : 0 });
  const L = f.lines, tr = [];
  const line = (pts, name, color, dash) => ({ x: pts.map(q => q[0]), y: pts.map(q => q[1]), mode: 'lines+markers', name,
    line: { color, width: 2, dash }, marker: { size: 5 } });
  if (L.upper) { tr.push(line(L.upper, 'upper limit (operates)', PAL[1])); tr.push(line(L.lower, 'lower limit (does not melt)', PAL[0], 'dot')); }
  if (L.curve) tr.push(line(L.curve, "manufacturer's curve", PAL[0]));
  if (L.curve_tol) tr.push(line(L.curve_tol, `with +${fmt(dev.tolerance_pct)} % tolerance`, PAL[1], 'dash'));
  if (d.disconnection.t) tr.push({ x: [d.device.Ia], y: [d.disconnection.t], mode: 'markers', name: `I_a at ${+d.disconnection.t} s`, marker: { size: 11, color: PAL[2] } });
  if (d.device.If_min) tr.push({ x: [d.device.If_min, d.device.If_min], y: [0.005, 10000], mode: 'lines', name: 'fault current C_min·U₀/Z_s', line: { color: PAL[3], dash: 'dot' } });
  $('#bFusePlot').style.display = '';
  plot('bFusePlot', tr, {
    xaxis: { title: { text: 'Prospective current (A)' }, type: 'log', gridcolor: css('--line') },
    yaxis: { title: { text: 'Pre-arcing time (s)' }, type: 'log', range: [-2.3, 4], gridcolor: css('--line') },
    legend: { orientation: 'h', y: -0.3 }
  });
}
$('#bSize').onclick = e => run(e.target, async () => {
  const target = parseFloat(prompt('Target electrode resistance (Ω):', '10'));
  if (!isFinite(target)) return;
  const d = await api('/api/rods-required', { rho: N('bRho', 100), target_R: target, L: 3, d: 0.016, s: 6 });
  modal('Rod requirement', `<p>With 3 m × 16 mm rods at 6 m spacing in ${fmt(N('bRho', 100))} Ω·m soil:</p>` +
    rows([['Single-rod resistance', 'R₁', d.R_single, 'Ω', 'Dwight'],
    ['Rods required', 'n', d.n, '–', ''],
    ['Resulting resistance', 'R_n', d.R, 'Ω', 'includes mutual coupling'],
    ['Target achieved', '—', d.achieved, '', d.note || '']]));
});

/* ------------------------------------------------- 6b. EARTH PIT (1.3.6) === */
function epToggle() {
  const plate = V('epEl') === 'plate';
  ['epL', 'epD'].forEach(id => $('#' + id).closest('.field').style.display = plate ? 'none' : '');
  ['epA', 'epTop', 'epT'].forEach(id => $('#' + id).closest('.field').style.display = plate ? '' : 'none');
  if (plate && N('epDia', 0.3) < 0.5) set('epDia', 0.8);
  if (plate && !['copper', 'galvanized_steel'].includes(V('epMat'))) set('epMat', 'copper');
}
$('#epEl').onchange = epToggle; epToggle();
$('#epRun').onclick = e => run(e.target, async () => {
  const plate = V('epEl') === 'plate';
  const p = {
    electrode: V('epEl'), rho: NR('epRho', 'Soil resistivity'), D: NR('epDia', 'Hole diameter'),
    backfill: V('epFill'), material: V('epMat'), fill_top: N('epFt', 0),
    season_factor: N('epSeason', 1), n: Math.max(1, Math.round(N('epN', 1))), s: N('epS', 6),
    housing_class: V('epHous'), t_fault: N('epTf', 1)
  };
  if (plate) { p.area = NR('epA', 'Plate area'); p.top = NR('epTop', 'Plate depth'); p.thickness_mm = N('epT', 0); }
  else { p.L = NR('epL', 'Rod length'); p.d = NR('epD', 'Rod diameter'); }
  if (NB('epRhoc') !== null) p.rho_c = NB('epRhoc');
  if (NB('epFb') !== null) p.fill_bottom = NB('epFb');
  if (NB('epTarget') !== null) p.target = NB('epTarget');
  if (NB('epI') !== null) p.I_fault = NB('epI');
  const d = await api('/api/earthpit', p);
  d._in = p; S.earthpit = d;
  const g = d.group, gd = d.group_dry, ld = d.loading;
  kpis('epKpis', [
    { value: fmt(d.R_bare) + ' <small>Ω</small>', label: 'Same electrode, no backfill' },
    { value: fmt(d.R_pit) + ' <small>Ω</small>', label: 'One pit' },
    { value: fmt(100 * d.reduction) + ' <small>%</small>', label: 'Reduction by the backfill' },
    { value: fmt(g.R) + ' <small>Ω</small>', label: g.n + ' pit(s), measured season' },
    { value: fmt(gd.R) + ' <small>Ω</small>', label: g.n + ' pit(s), dry season',
      state: d.required ? (gd.R <= N('epTarget', 2) ? 'ok' : 'bad') : '' },
    d.required && { value: d.required.reachable ? d.required.n : '—', label: 'Pits for ' + fmt(N('epTarget', 2)) + ' Ω (dry)' }
  ].filter(Boolean));
  const bs = d.bs7430;
  let html = rows([
    ['Soil resistivity', 'ρ', d.rho, 'Ω·m', ''],
    ['Backfill resistivity', 'ρ_c', d.rho_c, 'Ω·m', d.backfill + ' — ' + d.backfill_source],
    ['Electrode without backfill', 'R₀', d.R_bare, 'Ω', d.method],
    ['Electrode in its pit', 'R₁', d.R_pit, 'Ω', d.method + ', ' + d.nodes + ' nodes'],
    bs && ['BS 7430 9.5.7 (cross-check)', 'R₁', bs.R, 'Ω', bs.formula],
    bs && ['  of which in the backfill annulus', '—', bs.R_backfill, 'Ω', 'ρc ln(D/d)/(2πL)'],
    d.season_factor !== 1 && ['One pit, dry season', 'R₁,dry', d.R_dry, 'Ω', 'soil ρ × ' + fmt(d.season_factor) + '; backfill kept moist'],
    ['Backfill volume per pit', 'V', d.backfill_volume_m3, 'm³', ''],
    g.n > 1 && ['Group factor', 'λ', g.lam, '–', 'BS 7430 9.5.4'],
    g.n > 1 && ['Group of pits in a line', 'R_n', g.R, 'Ω', g.formula],
    g.n > 1 && ['Group, ideal parallel (for comparison)', 'R₁/n', g.ideal, 'Ω', 'ignores mutual resistance'],
    g.n > 1 && ['Group, dry season', 'R_n,dry', gd.R, 'Ω', ''],
    d.required && ['Pits needed for the target (dry season)', 'n', d.required.reachable ? String(d.required.n) : 'not reachable', '–', d.required.note || ('gives ' + fmt(d.required.R) + ' Ω at ' + fmt(d.required.s) + ' m spacing')],
    ld && ['Fault current per pit', 'I₁', ld.I_per_pit, 'A', ''],
    ld && ['Current density at the metal', 'J', ld.J_metal, 'A/m²', 'limit ' + fmt(ld.Jmax_metal) + ' A/m² in the backfill (BS 7430 9.8) — ' + (ld.metal_ok ? 'OK' : 'EXCEEDED')],
    ld && ld.J_boundary !== undefined && ['Current density at the backfill boundary', 'J', ld.J_boundary, 'A/m²', 'limit ' + fmt(ld.Jmax_boundary) + ' A/m² in the soil — ' + (ld.boundary_ok ? 'OK' : 'EXCEEDED')],
    d.housing && ['Inspection housing', '—', 'Class ' + d.housing.cls + ', ' + fmt(d.housing.load_kN) + ' kN', '', d.housing.use + '; ' + d.housing.rule],
    ['Re-service the pit above', 'R', d.maintenance.retest_limit, 'Ω', d.maintenance.note]
  ]);
  if (d.size_checks.length) {
    html += '<table class="data"><thead><tr><th>Electrode size</th><th>Required</th><th>Actual</th><th></th></tr></thead><tbody>' +
      d.size_checks.map(c => `<tr><td>${esc(c.rule)}</td><td>${esc(c.required)}</td><td>${esc(c.actual)}</td><td><span class="badge ${c.ok ? 'ok' : 'bad'}">${c.ok ? 'OK' : 'BELOW'}</span></td></tr>`).join('') + '</tbody></table>';
  }
  $('#epOut').innerHTML = html;
  /* R against hole diameter.  The full-length rod column has the BS 7430
     closed form, so the curve is drawn from it; the solved point is marked. */
  const traces = [];
  if (bs) {
    const xs = [], ys = [], y0 = [], L = p.L, dd = p.d, r = d.rho, rc = d.rho_c;
    for (let i = 0; i <= 60; i++) {
      const D = Math.max(dd * 1.5, 0.02 + i * 0.02); xs.push(D);
      ys.push(((r - rc) * (Math.log(8 * L / D) - 1) + rc * (Math.log(8 * L / dd) - 1)) / (2 * Math.PI * L));
      y0.push(d.R_bare);
    }
    traces.push({ x: xs, y: ys, mode: 'lines', name: 'BS 7430 9.5.7', line: { color: PAL[0], width: 2.5 } });
    traces.push({ x: xs, y: y0, mode: 'lines', name: 'no backfill', line: { color: css('--ink-3') || '#888', dash: 'dot' } });
  }
  traces.push({ x: [p.D], y: [d.R_pit], mode: 'markers', name: 'numerical solution', marker: { size: 11, color: PAL[1] } });
  if (!bs) traces.push({ x: [p.D], y: [d.R_bare], mode: 'markers', name: 'no backfill', marker: { size: 9, color: '#888' } });
  plot('epPlot', traces, {
    xaxis: { title: { text: 'Hole / well diameter D (m)' }, gridcolor: css('--line') },
    yaxis: { title: { text: 'Resistance of one pit (Ω)' }, gridcolor: css('--line'), rangemode: 'tozero' }
  });
  toast('Earth pit calculated.', 'ok');
});

/* ======================================================== 7. LIGHTNING === */
$('#lRun').onclick = e => run(e.target, async () => {
  const p = {
    lps_class: V('lCls'), rho: N('lRho', 100), area: N('lArea', 100), perimeter: N('lPer', 40),
    arrangement: V('lArr'), d: N('lD', .01), h: N('lH', .5), rod_d: N('lRodD', .016),
    separation_length: N('lLen', 10), separation_material: V('lMat'),
    front_time: N('lFront', 1), injection: V('lInj')
  };
  if (NB('lVol') !== null) p.foundation_volume = NB('lVol');
  if (NB('lMesh') !== null) p.mesh_spacing = NB('lMesh');
  const d = await api('/api/lightning', p);
  d._in = p; S.lightning = d; markNav('lightning', d.passed);
  const e2 = d.earth, dc = d.down_conductors;
  const l1 = typeof e2.l1 === 'number' ? e2.l1 : e2.l1?.l1;
  kpis('lKpis', [
    { value: 'Class ' + d.lps_class, label: 'Protection level' },
    { value: fmt(l1) + ' <small>m</small>', label: 'Minimum length l₁' },
    { value: fmt(e2.R_total) + ' <small>Ω</small>', label: 'Earthing resistance', state: e2.R_total <= 10 ? 'ok' : 'bad' },
    { value: dc.n_down, label: 'Down-conductors' },
    { value: fmt(d.separation.s) + ' <small>m</small>', label: 'Separation distance s' },
    { value: dc.rolling_sphere + ' <small>m</small>', label: 'Rolling-sphere radius' }
  ]);
  $('#lChecks').innerHTML = checksHtml(d.checks, d.narrative);
  const sup = e2.supplementary;
  $('#lOut').innerHTML = rows([
    ['LPS class', '—', d.lps_class, '', 'IEC 62305-3 Table 1'],
    ['Air-termination mesh size', '—', dc.mesh_size, '', 'IEC 62305-3 Table 2'],
    ['Rolling-sphere radius', 'r', dc.rolling_sphere, 'm', ''],
    ['Down-conductor spacing (typical)', '—', dc.typical_spacing, 'm', 'IEC 62305-3 Table 4'],
    ['Number of down-conductors', 'n', dc.n_down, '–', ''],
    ['Actual spacing achieved', '—', dc.actual_spacing, 'm', ''],
    ['Minimum electrode length', 'l₁', l1, 'm', 'IEC 62305-3 Figure 3'],
    ['Arrangement', '—', e2.arrangement, '', ''],
    e2.mean_radius !== undefined && ['Ring mean radius', 'r_e', e2.mean_radius, 'm', 'requirement r_e ≥ l₁'],
    e2.ring_length !== undefined && ['Ring conductor length', '—', e2.ring_length, 'm', ''],
    e2.n_electrodes !== undefined && ['Number of electrodes', 'n', e2.n_electrodes, '–', 'minimum 2'],
    e2.L_used !== undefined && ['Length of each electrode', 'L', e2.L_used, 'm', 'required ≥ ' + fmt(e2.L_required) + ' m'],
    ['Earthing resistance', 'R_E', e2.R_total, 'Ω', (e2.resistance || e2.each || {}).formula || ''],
    ['Separation distance', 's', d.separation.s, 'm', d.separation.formula],
    ['  · k_i / k_c / k_m', '—', `${d.separation.ki} / ${fmt(d.separation.kc, 2)} / ${d.separation.km}`, '', '']
  ]) + (sup ? `<div class="note"><b>Supplementary electrodes required.</b> ${esc(sup.note)}
      Add ${fmt(sup.horizontal_each)} m horizontally, or ${fmt(sup.vertical_each)} m vertically, at each down-conductor.</div>` : '') +
    `<div class="note info">${esc(d.bonding_note)}</div>` +
    (d.soil_frequency ? `<div class="note info"><b>Frequency-dependent soil (CIGRE TB 781).</b> ${esc(d.soil_frequency.note)}</div>` : '');
  const meta = S.meta;
  const xs = [], series = {};
  for (let r = 100; r <= 3000; r += 50) xs.push(r);
  ['I', 'II', 'III', 'IV'].forEach((cl, i) => {
    const ys = xs.map(r => {
      const X = meta.lps_l1.rho, Y = meta.lps_l1.l1[cl];
      if (r <= X[0]) return Y[0];
      for (let k = 0; k < X.length - 1; k++) if (r <= X[k + 1]) return Y[k] + (r - X[k]) / (X[k + 1] - X[k]) * (Y[k + 1] - Y[k]);
      return Y[Y.length - 1];
    });
    series[cl] = { x: xs, y: ys, mode: 'lines', name: 'Class ' + cl, line: { width: cl === d.lps_class ? 3.5 : 2, color: PAL[i] } };
  });
  plot('lPlot', Object.values(series).concat([{ x: [d.rho], y: [l1], mode: 'markers', name: 'design point', marker: { size: 12, color: PAL[1] } }]), {
    xaxis: { title: { text: 'Soil resistivity (Ω·m)' }, gridcolor: css('--line') },
    yaxis: { title: { text: 'Minimum length l₁ (m)' }, gridcolor: css('--line') }
  });
  renderImpulse(d);
  toast('Earth termination designed.', 'ok');
});

/* Take the resistivity and the plan geometry from the substation grid page,
   so the impulse behaviour is evaluated on the earthing system that is
   actually there rather than on a ring the user has not built. */
$('#lPull').onclick = () => {
  const Lx = N('gLx', 0), Ly = N('gLy', 0);
  if (!(Lx > 0 && Ly > 0)) return toast('Fill in the substation grid page first.', 'err');
  $('#lRho').value = N('gRho', 100);
  $('#lArea').value = Math.round(Lx * Ly);
  $('#lPer').value = Math.round(2 * (Lx + Ly));
  $('#lMesh').value = N('gD', 7);
  toast('Geometry taken from the substation grid.', 'ok');
};

/* The impulse panel: what the front reaches, what that leaves working, and
   by how much the measured resistance understates the potential rise. */
function renderImpulse(d) {
  const imp = d && d.impulse;
  if (!imp) { $('#lImp').innerHTML = '<div class="empty">Run the design.</div>'; return; }
  const lin = imp.linear || {}, ar = imp.area;
  const pc = v => (v == null ? '—' : fmt(100 * v, 0) + ' %');

  let html = rows([
    ['Front time', 'T', imp.T, 'µs', 'IEC 62305-1 Table 3: 10 / 1 / 0.25 µs'],
    ['Effective length of a horizontal electrode', 'L_eff', lin.L_eff, 'm', lin.formula],
    ['  · coefficient k', 'k', lin.k, '–', lin.feed === 'centre' ? 'centre-fed' : 'fed at one end'],
    imp.electrode_extent != null && ['Extent of the earthing system', '—', imp.electrode_extent, 'm', 'ring mean radius, or the length of each radial electrode'],
    imp.wasted_length != null && ['Length beyond the reach of the front', '—', imp.wasted_length, 'm', 'contributes at 50 Hz, not to the impulse'],
    ar && ['Equivalent radius of the earthing system', 'r_geom', ar.geometric_radius, 'm', '√(A/π)'],
    ar && ['Conductor spacing used', 's', ar.spacing, 'm', 'Gupta & Thapar fitted over 3–15 m'],
    ['Effective radius adopted (smallest estimate)', 'r_eff', imp.r_effective, 'm', ar ? 'governed by ' + ar.governing : lin.formula],
    ['Impulse coefficient', 'A = Z/R', imp.impulse_coefficient, '–', 'first order from R = ρ/(4r)'],
    ['Resistance at d.c. or 50 Hz', 'R_E', imp.R_lf, 'Ω', 'as computed above'],
    ['Impedance during the front', 'Z', imp.Z_impulse, 'Ω', 'estimate'],
    ['Peak earth potential rise, I·R', '—', imp.EPR_lf / 1000, 'kV', fmt(imp.I_kA, 0) + ' kA, class ' + d.lps_class],
    ['Peak earth potential rise, impulse', '—', imp.EPR_impulse / 1000, 'kV', 'the number to design bonding on']
  ]);

  if (ar) {
    html += `<table class="data" style="margin-top:10px"><thead><tr>
      <th>Effective radius — published estimates</th><th>Expression</th>
      <th style="text-align:right">r_eff (m)</th><th style="text-align:right">Area used</th></tr></thead><tbody>` +
      ar.models.map(mo => `<tr><td>${esc(mo.name)}${mo.note ? `<div class="muted small">${esc(mo.note)}</div>` : ''}</td>
        <td class="sym">${esc(mo.expression)}</td>
        <td class="n">${fmt(mo.r, 1)}</td>
        <td class="n">${pc(mo.fraction)}</td></tr>`).join('') +
      '</tbody></table>';
  }

  if (imp.verdict) {
    html += `<div class="verdictbox ${imp.impulse_coefficient > 1.5 ? 'bad' : 'ok'}" style="margin-top:12px">
      <div class="vhead"><span class="badge ${imp.impulse_coefficient > 1.5 ? 'bad' : 'ok'}">${
        imp.impulse_coefficient > 1.5 ? 'IMPULSE PERFORMANCE IS WORSE THAN THE RESISTANCE SUGGESTS' : 'THE WHOLE ELECTRODE PARTICIPATES'
      }</span></div><p>${esc(imp.verdict)}</p></div>`;
  }
  if (imp.meaning) html += `<div class="note info">${esc(imp.meaning)}</div>`;
  if (imp.remedy && imp.remedy.length)
    html += `<div class="note info"><b>What to do about it</b><ol>${imp.remedy.map(r => `<li>${esc(r)}</li>`).join('')}</ol></div>`;
  html += `<div class="note"><b>Do not quote the measured resistance as the lightning performance.</b> ${esc(imp.warning)}</div>`;
  $('#lImp').innerHTML = html;

  if (window.SEC) SEC.impulsePlan('lImpFig', d);

  /* effective radius against front time, so the reader can see where the
     electrode stops being fully used */
  const T = [], step = 0.05;
  for (let t = 0.05; t <= 12.0001; t += step) T.push(Math.round(t * 1000) / 1000);
  const rho = imp.rho, sp = ar ? ar.spacing : 7;
  const centre = imp.injection === 'centre' || imp.injection === 'center';
  const Kgt = centre ? Math.max(0.05, 1.45 - 0.05 * sp) : Math.max(0.05, 0.6 - 0.025 * sp);
  const Kgr = centre ? 1 : 0.5, kc = centre ? 1.55 : 1.4;
  const traces = [
    { x: T, y: T.map(t => Kgt * Math.sqrt(rho * t)), mode: 'lines', name: 'Gupta & Thapar', line: { color: PAL[0], width: 2.4 } },
    { x: T, y: T.map(t => kc * Math.sqrt(rho * t)), mode: 'lines', name: 'Conductor reach', line: { color: PAL[2], width: 2.4, dash: 'dot' } },
    { x: T, y: T.map(t => Kgr * Math.exp(0.84 * Math.pow(rho * t, 0.22))), mode: 'lines', name: 'Grcev', line: { color: PAL[3], width: 2.4, dash: 'dash' } },
    { x: [imp.T], y: [imp.r_effective], mode: 'markers', name: 'design point', marker: { size: 12, color: PAL[1] } }
  ];
  if (imp.r_geometric) traces.push({
    x: [T[0], T[T.length - 1]], y: [imp.r_geometric, imp.r_geometric], mode: 'lines',
    name: 'electrode radius', line: { color: css('--ink-3') || '#8b98a5', width: 1.6, dash: 'longdash' }
  });
  plot('lImpPlot', traces, {
    xaxis: { title: { text: 'Front time T (µs)' }, gridcolor: css('--line') },
    yaxis: { title: { text: 'Effective radius (m)' }, gridcolor: css('--line') }
  });
}

/* =========================================================== 8. SYSGND === */
$('#sRun').onclick = e => run(e.target, async () => {
  const p = {
    V_ll_kV: N('sV', 6.6), frequency: N('sF', 50), cable_km: N('sCab', 0),
    C0_uF_per_km: N('sC0', .25), overhead_km: N('sOh', 0), motors_kVA: N('sMot', 0),
    transformers_kVA: N('sTx', 0), continuity_critical: C('sCont'), ln_loads: C('sLn'),
    method: V('sMeth'), I_target_A: N('sIt', 400), t_rating_s: N('sTr', 10)
  };
  if (NB('sX1') !== null) { p.X1 = NB('sX1'); p.X0 = NB('sX0'); p.R0 = NB('sR0') || 0; }
  const d = await api('/api/system-grounding', p);
  d._in = p; S.sysgnd = d; markNav('sysgnd', !(d.warnings && d.warnings.length));
  const m = d.methods[d.method] || {};
  kpis('sKpis', [
    { value: esc(m.name || d.method), label: 'Grounding method' },
    { value: fmt(d.three_IC0) + ' <small>A</small>', label: 'Charging current 3·I_C0' },
    { value: d.R_ohm ? fmt(d.R_ohm) + ' <small>Ω</small>' : (d.X_ohm ? fmt(d.X_ohm) + ' <small>Ω</small>' : '—'), label: 'Neutral impedance' },
    { value: (d.total_fault_current || d.I_target) ? fmt(d.total_fault_current || d.I_target) + ' <small>A</small>'
        : (d.method === 'solid' ? 'up to 3-phase' : '—'), label: 'Earth-fault current', state: (d.warnings && d.warnings.length) ? 'bad' : '' },
    { value: d.effective ? (d.effective.effectively_grounded ? 'Yes' : 'No') : '—', label: 'Effectively grounded', state: d.effective ? (d.effective.effectively_grounded ? 'ok' : 'bad') : '' }
  ]);
  $('#sOut').innerHTML = (d.recommendation ? `<div class="note info"><b>Recommended: ${esc(m.name)}</b><ul style="margin:6px 0 0;padding-inline-start:18px">${d.recommendation.reasons.map(r => '<li>' + esc(r) + '</li>').join('')}</ul></div>` : '') +
    (d.warnings || []).map(w => `<div class="note warn"><b>Caution.</b> ${esc(w)}</div>`).join('') +
    rows([
      ['System voltage', 'U', N('sV'), 'kV', ''],
      ['Cable charging component', '—', d.charging.cable_component, 'A', ''],
      ['Motor allowance', '—', d.charging.motor_component, 'A', 'IEEE Std 142 Table 1'],
      ['Transformer allowance', '—', d.charging.transformer_component, 'A', ''],
      ['Total charging current', '3·I_C0', d.three_IC0, 'A', d.charging.formula],
      ['Line-to-neutral voltage', 'V_LN', d.V_ln, 'V', ''],
      d.R_ohm && ['Neutral resistor', 'R_N', d.R_ohm, 'Ω', d.formula],
      d.X_ohm && ['Neutral reactor', 'X_N', d.X_ohm, 'Ω', d.formula],
      d.I_R && ['Resistor current', 'I_R', d.I_R, 'A', 'must be ≥ 3·I_C0'],
      d.total_fault_current && ['Total earth-fault current', 'I_f', d.total_fault_current, 'A', ''],
      d.continuous_power_W && ['Continuous rating', 'P', d.continuous_power_W, 'W', d.rating_note],
      d.power_W && ['Short-time rating', 'P', d.power_W, 'W', `${fmt(N('sTr'))} s duty`],
      d.energy_kJ && ['Energy', 'E', d.energy_kJ, 'kJ', ''],
      d.effective && ['X₀/X₁', '—', d.effective.X0_over_X1, '–', 'must be ≤ 3'],
      d.effective && ['R₀/X₁', '—', d.effective.R0_over_X1, '–', 'must be ≤ 1'],
      d.effective && ['Coefficient of grounding', 'COG', d.effective.coefficient_of_grounding, '–', d.effective.note]
    ]);
  $('#sTable').innerHTML = `<table class="data"><thead><tr><th>Method</th><th>Fault current</th><th>Advantages</th><th>Limitations</th></tr></thead><tbody>` +
    Object.entries(d.methods).map(([k, v]) => `<tr${k === d.method ? ' style="background:var(--accent-soft)"' : ''}>
      <td><b>${esc(v.name)}</b><div class="muted small">${esc(v.typical)}</div></td>
      <td class="small">${esc(v.fault_current)}</td><td class="small">${esc(v.pros)}</td>
      <td class="small">${esc(v.cons)}</td></tr>`).join('') + '</tbody></table>';
  toast('System grounding evaluated.', 'ok');
});

/* =========================================================== 9. REPORT === */
const FIGS = [
  ['soilPlot', 'Apparent resistivity — measured and fitted two-layer model'],
  ['fPlot', 'Decrement factor versus fault duration'],
  ['cPlot', 'Required conductor area versus fault duration'],
  ['gPlotLay', 'Earth grid layout'],
  ['gPlotSweep', 'Mesh and step voltage versus conductor spacing'],
  ['nPlotSurf', 'Earth-surface potential distribution'],
  ['nPlotTouch', 'Touch voltage distribution'],
  ['nPlotProf', 'Potential, touch and step voltage along a traverse'],
  ['bPlot', 'Electrode resistance versus soil resistivity'],
  ['lPlot', 'Minimum electrode length versus soil resistivity'],
  ['lImpFig', 'Effective area of the earthing system under the impulse'],
  ['lImpPlot', 'Effective radius versus impulse front time']
];
function reportSections() {
  const map = [['soil', 'Soil model'], ['fault', 'Fault current'], ['conductor', 'Conductor sizing'],
  ['grid', 'Substation grid (IEEE 80)'], ['bem', 'Numerical analysis'], ['building', 'Buildings & homes'],
  ['lightning', 'Lightning earth termination'], ['airterm', 'Air termination & zone'],
  ['sysgnd', 'System grounding'], ['faultsweep', 'Shield wires and fault location'],
  ['convergence', 'Convergence check'], ['seasonal', 'Seasonal soil'], ['montecarlo', 'Soil uncertainty'],
  ['powerfreq', 'Non-equipotential solution'], ['optimise', 'Grid optimisation'],
  ['earthtest', 'Fall-of-potential test'], ['risk', 'Risk assessment (IEC 62305-2)'], ['spd', 'Surge protection (IEC 62305-4)']];
  $('#rSections').innerHTML = '<table class="data"><tbody>' + map.map(([k, n]) =>
    `<tr><td>${n}</td><td style="width:90px"><span class="badge ${S[k] ? 'ok' : 'warn'}">${S[k] ? 'included' : 'not run'}</span></td></tr>`).join('') + '</tbody></table>';
}
async function collectFigures() {
  if (!C('rFigs')) return [];
  const out = [];
  for (const [id, cap] of FIGS) {
    const el = $('#' + id);
    if (!el || !el.data || !el.data.length) continue;
    try {
      const url = await Plotly.toImage(el, { format: 'png', width: 1100, height: 620, scale: 1.6 });
      out.push({ data: url, caption: cap });
    } catch (e) { /* skip */ }
  }
  return out;
}
function reportData(figs) {
  const d = {
    meta: {
      project: V('rProject') || V('projName'), client: V('rClient'), engineer: V('rEngineer'),
      reference: V('rRef'), revision: V('rRev'), date: V('rDate')
    },
    notes: V('rNotes'), figures: figs
  };
  if (S.soil) d.soil = { ...S.soil, rho_equivalent: S.soil.equivalent.rho_equivalent };
  if (S.fault) d.fault = { Un_kV: S.fault.Un_kV, three_I0_kA: S.fault.three_I0_kA, Sf: S.fault.Sf, Df: S.fault.Df, Cp: S.fault.Cp, Ig_kA: S.fault.Ig_kA, IG_kA: S.fault.IG_kA, ts: S.fault.ts, tc: S.fault.tc };
  /* the report prints the size the page selected, not the IEEE 80 area alone */
  if (S.conductor) d.conductor = { ...S.conductor.ieee80, selected_mm2: S.conductor.selected_mm2,
    off_scale: S.conductor.off_scale, required_mm2: S.conductor.required_mm2,
    basis: S.conductor.basis, governs: S.conductor.governs };
  if (S.grid) d.grid = S.grid;
  if (S.bem) d.bem = { ...S.bem, ...(S.transfer ? { transfer: S.transfer } : {}), ...(S.hf ? { hf: S.hf } : {}),
    ...(S.governing && S.governing.model_key === S.bem.model_key ? { governing: S.governing } : {}) };
  if (S.building) d.building = S.building;
  if (S.earthpit) d.earthpit = S.earthpit;
  if (S.lightning) d.lightning = S.lightning;
  if (S.sysgnd) d.sysgnd = S.sysgnd;
  if (S.airterm) d.airterm = S.airterm;
  if (typeof window.esStudiesForReport === 'function') {
    const st = window.esStudiesForReport();
    if (st) d.studies = st;
  }
  return d;
}
let LAST_REPORT = '';
$('#rBuild').onclick = e => run(e.target, async () => {
  const figs = await collectFigures();
  const r = await api('/api/report', { lang: V('rLang'), data: reportData(figs), filename: `report_${V('rLang')}.html` });
  LAST_REPORT = r.html;
  $('#rFrame').srcdoc = r.html;
  reportSections();
  toast('Report generated and saved to the outputs folder.', 'ok');
});
$('#rPrint').onclick = () => {
  if (!LAST_REPORT) return toast('Generate the report first.', 'err');
  // the report is printed from its own frame, where no script can run (1.13.2)
  const w = $('#rFrame').contentWindow;
  w.focus(); w.print();
};
$('#rDownload').onclick = () => {
  if (!LAST_REPORT) return toast('Generate the report first.', 'err');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([LAST_REPORT], { type: 'text/html' }));
  a.download = (V('projName') || 'earthing') + '_report_' + V('rLang') + '.html';
  a.click();
};

/* ========================================================== project I/O == */
$('#btnExport').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(snapshot(), null, 2)], { type: 'application/json' }));
  a.download = (V('projName') || 'earthsystem_project') + '.json';
  a.click();
};
$('#fileImport').onchange = ev => {
  const f = ev.target.files[0]; if (!f) return;
  const fr = new FileReader();
  fr.onload = () => { try { restore(JSON.parse(fr.result)); } catch (e) { toast('Could not read that file.', 'err'); } };
  fr.readAsText(f); ev.target.value = '';
};
$('#btnSaveProj').onclick = e => run(e.target, async () => {
  const name = V('projName') || prompt('Project name:', 'project');
  if (!name) return;
  set('projName', name);
  await api('/api/project/save', { name, data: snapshot() });
  toast('Saved to the projects folder.', 'ok');
});
$('#btnLoadProj').onclick = e => run(e.target, async () => {
  const l = await api('/api/project/list');
  if (!l.projects.length) return toast('No saved projects yet.');
  modal('Open project', '<table class="data"><tbody>' + l.projects.map(p =>
    `<tr><td>${esc(p.name)}</td><td class="muted small">${new Date(p.modified * 1000).toLocaleString()}</td>
     <td><button data-open="${esc(p.name)}">Open</button></td></tr>`).join('') + '</tbody></table>');
  $$('#modalBody [data-open]').forEach(b => b.onclick = async () => {
    const r = await api('/api/project/load', { name: b.dataset.open });
    restore(r.data); closeModal();
  });
});

/* ------------------------------------------------------------------ modal */
let MODAL_RETURN = null;
function modal(title, html) {
  MODAL_RETURN = document.activeElement;
  $('#modalTitle').textContent = title; $('#modalBody').innerHTML = html; $('#modal').classList.add('on');
  $('#app').setAttribute('inert', '');
  const box = $('#modal .box');
  const first = box.querySelector('#modalBody button, #modalBody [href], #modalBody input, #modalBody select');
  (first || box).focus();
}
function closeModal() {
  $('#modal').classList.remove('on');
  $('#app').removeAttribute('inert');
  if (MODAL_RETURN && MODAL_RETURN.focus) MODAL_RETURN.focus();
}
document.addEventListener('keydown', e => {
  if (!$('#modal').classList.contains('on')) return;
  if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
  if (e.key !== 'Tab') return;
  const f = $$('#modal button, #modal [href], #modal input, #modal select, #modal textarea').filter(x => !x.disabled && x.offsetParent);
  if (!f.length) return;
  const a = f[0], z = f[f.length - 1];
  if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
  else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
});
$('#modalClose').onclick = closeModal;
$('#modal').onclick = e => { if (e.target.id === 'modal') closeModal(); };

/* ------------------------------------------------------------------- init */
/* ------------------------------------------------- markdown → HTML (small) */
function md(src, base) {
  base = base || '';
  const esc2 = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = t => esc2(t)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[\s(])\*([^*]+)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  const lines = src.split('\n');
  const out = [];
  let i = 0, listType = null;
  const closeList = () => { if (listType) { out.push(`</${listType}>`); listType = null; } };
  while (i < lines.length) {
    const L = lines[i];
    if (/^```/.test(L)) {                                   // fenced block
      closeList();
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(`<pre class="mdcode">${esc2(buf.join('\n'))}</pre>`);
      continue;
    }
    if (/^\s*\|/.test(L) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {
      closeList();
      const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const head = cells(L);
      i += 2;
      const body = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) body.push(cells(lines[i++]));
      out.push(`<table class="mdtable"><thead><tr>${head.map(h => `<th>${inline(h)}</th>`).join('')}</tr></thead><tbody>` +
        body.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('') + '</tbody></table>');
      continue;
    }
    let m;
    if ((m = L.match(/^!\[[^\]]*\]\(([^)]+)\)\s*$/))) {   // figure
      closeList();
      out.push(`<figure><img src="${base}${esc2(m[1])}" loading="lazy" alt=""></figure>`);
      i++; continue;
    }
    if ((m = L.match(/^\*(Figure \d+ —.*)\*\s*$/))) {       // caption
      closeList();
      out.push(`<p class="figcap">${inline(m[1])}</p>`);
      i++; continue;
    }
    if ((m = L.match(/^(#{1,4})\s+(.*)$/))) {
      closeList();
      const lvl = m[1].length;
      const id = 'h-' + m[2].toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      out.push(`<h${lvl} id="${id}">${inline(m[2])}</h${lvl}>`);
    } else if (/^\s*[-*]\s+/.test(L)) {
      if (listType !== 'ul') { closeList(); out.push('<ul>'); listType = 'ul'; }
      out.push(`<li>${inline(L.replace(/^\s*[-*]\s+/, ''))}</li>`);
    } else if (/^\s*\d+\.\s+/.test(L)) {
      if (listType !== 'ol') { closeList(); out.push('<ol>'); listType = 'ol'; }
      out.push(`<li>${inline(L.replace(/^\s*\d+\.\s+/, ''))}</li>`);
    } else if (/^>\s?/.test(L)) {
      closeList();
      out.push(`<blockquote>${inline(L.replace(/^>\s?/, ''))}</blockquote>`);
    } else if (/^\s*---+\s*$/.test(L)) {
      closeList(); out.push('<hr>');
    } else if (L.trim() === '') {
      closeList();
    } else {
      const buf = [L];
      while (i + 1 < lines.length && lines[i + 1].trim() !== '' &&
             !/^([#>`]|\s*[-*]\s|\s*\d+\.\s|\s*\|)/.test(lines[i + 1])) buf.push(lines[++i]);
      closeList();
      out.push(`<p>${inline(buf.join(' '))}</p>`);
    }
    i++;
  }
  closeList();
  return out.join('\n');
}

async function loadTheory() {
  const host = $('#theoryBody');
  if (host.dataset.loaded) return;
  host.innerHTML = '<div class="empty"><span class="spinner"></span> Loading…</div>';
  try {
    const root = (window.ES ? window.ES.base : '') + 'docs/';
    const src = await (await fetch(root + 'THEORY.md')).text();
    host.innerHTML = `<div class="doc">${md(src, root)}</div>`;
    host.dataset.loaded = '1';
    const toc = $$('#theoryBody h2').map(h => `<a href="#${h.id}" data-go="${h.id}">${esc(h.textContent)}</a>`);
    $('#theoryToc').innerHTML = toc.join('');
    $$('#theoryToc a').forEach(a => a.onclick = ev => {
      ev.preventDefault();
      const t = $('#' + a.dataset.go);
      if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
      $$('#theoryToc a').forEach(x => x.classList.remove('on'));
      a.classList.add('on');
    });
  } catch (e) {
    host.innerHTML = `<div class="note">The theory document could not be loaded
      (${esc(e.message)}). It is also available as <code>docs/THEORY.md</code> in the
      application folder.</div>`;
  }
}

async function init() {
  try {
    if (window.ES && window.ES.ready) await window.ES.ready;
    S.meta = await api('/api/meta');
  } catch (e) {
    toast('The calculation engine is not available: ' + (e.message || e), 'err');
    return;
  }
  if (window.ES && window.ES.mode === 'browser') {
    $('#npWarn').style.display = '';
    $('#npWarn').className = 'badge info';
    $('#npWarn').textContent = 'running in your browser (Pyodide) — nothing is uploaded';
    $('#btnSaveProj').style.display = 'none';
    $('#btnLoadProj').style.display = 'none';
  }
  $('#ver').textContent = 'v' + S.meta.version;
  if (!S.meta.have_numpy) $('#npWarn').style.display = '';
  $('#cMat').innerHTML = S.meta.materials.map(m =>
    `<option value="${m.key}"${m.key === 'cu_hard' ? ' selected' : ''}>${esc(m.name)} — ${m.conductivity}% IACS</option>`).join('');
  $('#gSurfSel').innerHTML = S.meta.surface_materials.map(s =>
    `<option value="${s.rho_wet}|${s.rho_dry}">${esc(s.name)}</option>`).join('');
  $('#gSurfSel').onchange = () => {
    const [wet] = V('gSurfSel').split('|').map(Number);
    if (wet > 0) set('gRhoS', wet);
  };
  $('#sfChips').innerHTML = S.meta.split_factor_guide.map(g =>
    `<button type="button" class="chip" aria-pressed="false" data-sf="${g.Sf}">${esc(g.case)} → ${g.Sf}</button>`).join('');
  $$('#sfChips .chip').forEach(c => c.onclick = () => {
    set('fSf', c.dataset.sf);
    $$('#sfChips .chip').forEach(x => { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); });
    c.classList.add('on'); c.setAttribute('aria-pressed', 'true');
  });
  $('#fC1Go').onclick = () => {
    const L = +V('fC1L'), Nn = +V('fC1N'), hi = V('fC1R') === '1';
    const Rg = N('fC1Rg', S.grid ? S.grid.Rg : 1);
    const row = (S.meta.split_factor_table_c1 || []).find(r => r.lines === L && r.neutrals === Nn);
    if (!row) { $('#fC1Out').textContent = `Table C.1 has no row for ${L} lines and ${Nn} neutrals.`; return; }
    const [zr, zx] = hi ? row.z100 : row.z15;
    const Sf = Math.hypot(zr, zx) / Math.hypot(zr + Rg, zx);
    set('fSf', Sf.toFixed(3));
    $$('#sfChips .chip').forEach(x => { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); });
    $('#fC1Out').textContent = `Z_eq = ${zr} + j${zx} Ω → S_f = ${Sf.toFixed(3)} (applied)`;
  };
  $('.navitem[data-page="about"]').addEventListener('click', loadTheory);
  $('#soilDemo').click();
  BEM_ITEMS = [JSON.parse(JSON.stringify(BEM_DEF.grid))];
  BUILD_ITEMS = [JSON.parse(JSON.stringify(BUILD_DEF.rod))];
  renderBem(); renderBuild(); reportSections();
  $('#rDate').value = new Date().toISOString().slice(0, 10);
  $('#bDev').onchange();
  $('#fMode').onchange(); $('#gShape').onchange();
}
init();
