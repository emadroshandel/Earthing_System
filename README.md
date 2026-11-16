# Earthing System

**Earthing (grounding) system design for homes, buildings, substations and power plants.**

One application for the whole earthing design, from the soil survey to the construction
drawings. It implements IEEE Std 80-2013, IEC 60364-4-41 and -5-54, IEC 62305-2, -3 and
-4:2024, IEC 60909-0 and IEEE Std 142, shows every intermediate quantity with the clause it
comes from, explains *why* each compliance criterion passed or failed, and produces a
printable design report in English or Persian.

- **Soil, fault current and conductors.** Two- to four-layer soil models fitted to field
  measurements with their uncertainty; the earth-fault current and its split between the grid,
  shield wires and cable sheaths; conductor, protective-conductor and bonding sizes.
- **Substation grids.** The full IEEE 80 procedure, with the touch-voltage criteria of
  BS EN 50522, ENA EG-0/EG-1 and AS 2067 alongside.
- **Any geometry.** A boundary-element solver for conductors, rods, rings, plates and concrete
  foundations in uniform or layered soil, or two soils across a vertical boundary, sized for
  power-plant grids of tens of thousands of segments. It states its own accuracy, solves large
  grids without the equipotential assumption, and covers fences, transferred potential along
  pipes, rails and cable screens, seasonal and soil-uncertainty studies, grid optimisation and
  the fall-of-potential test.
- **Buildings and homes.** TN, TT and IT installations to IEC 60364 and BS 7671, with fuse and
  circuit-breaker disconnection, earth electrodes and earth pits.
- **Lightning.** Risk management to IEC 62305-2, air termination and down-conductors to
  IEC 62305-3, surge protection to IEC 62305-4, and the frequency-domain response of any
  electrode with frequency-dependent soil (CIGRE TB 781) and soil ionisation.
- **Drawings.** A construction drawing set as PDF, DXF and SVG, and import of site layouts
  from DXF.

Runs three ways from the same code: a local desktop window, a local browser application, or
entirely inside your browser with no installation at all.

**▶ Live demo — no installation:** https://emadroshandel.github.io/Earthing_System/

![The substation grid module with the IEEE 80 Annex B example: the results, and the reason for each verdict](docs/images/earthing-system-grid.png)

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
[![Python 3.9+](https://img.shields.io/badge/python-3.9%2B-blue.svg)](https://www.python.org/)
[![Tests](https://img.shields.io/badge/validation-639%20tests-brightgreen.svg)](#11-validation-and-tests)

---

## Contents

1. [Why this exists](#1-why-this-exists)
2. [Install](#2-install)
3. [Quick start](#3-quick-start)
4. [The interface](#4-the-interface)
5. [The eleven modules](#5-the-eleven-modules)
6. [Why it passed or failed](#6-why-it-passed-or-failed)
7. [The numerical solver](#7-the-numerical-solver)
8. [Reports](#8-reports)
9. [Python API](#9-python-api)
10. [Theory and teaching material](#10-theory-and-teaching-material)
11. [Validation and tests](#11-validation-and-tests)
12. [Running it online](#12-running-it-online)
13. [Limitations](#13-limitations)
14. [Troubleshooting](#14-troubleshooting)
15. [Contributing](#15-contributing)
16. [Licence and references](#16-licence-and-references)

---

## 1. Why this exists

Earthing design is spread across a shelf of standards that do not talk to each other. The
soil survey is IEEE 81, the fault current is IEC 60909, the conductor is IEEE 80 *or*
IEC 60364 depending on who you ask, the substation grid is IEEE 80, the house is
IEC 60364, the lightning termination is IEC 62305, and the neutral is IEEE 142. Each has
its own symbols and its own worked examples, and the numbers have to be carried by hand
from one to the next.

The commercial tools that join them up are expensive and closed — you cannot see what they
compute, and you certainly cannot teach from them.

Earthing System joins them up in one place, shows every intermediate quantity with the clause
it came from, explains each verdict in words a student or a reviewer can follow, and is
small enough to read. The calculation engine is about 13 000 lines of dependency-light
Python, every module documented with the equations it implements.

## 2. Install

**Requirements:** Python 3.9 or newer. `numpy` is needed only for the numerical solver
(module 5, including the transferred potential and the lightning response), the three- and
four-layer soil fits and the earth-pit card.
`pywebview` is optional and gives a native desktop window. Everything else — the HTTP
server, the whole engine, the report generator — is Python standard library. Plotly is
bundled, so the application works offline.

```bash
git clone https://github.com/emadroshandel/Earthing_System.git
cd Earthing_System
pip install -r requirements.txt            # numpy
pip install -r requirements-desktop.txt    # optional: adds pywebview for the native window
```

On Windows there is nothing to install by hand — the launchers find Python and fetch
`numpy` themselves on first run.

## 3. Quick start

**Windows**

> Double-click **`Run EarthSystem (browser).bat`** — or **`Run EarthSystem (desktop).bat`**
> for a native window.

**Any platform**

```bash
python server.py                     # opens your browser automatically
python server.py --port 8800 --no-browser
python desktop.py                    # native window via pywebview
python START_EarthSystem.py          # fallback if batch files are blocked
```

The local server listens on this computer only (127.0.0.1) and refuses requests from other
machines and from other web sites open in the browser. It also tells the browser, with a
Content-Security-Policy on every answer, to run the application's own scripts and nothing
else.

**No installation at all** — open the [live demo](https://emadroshandel.github.io/Earthing_System/).
The same Python engine runs in your browser through Pyodide; nothing is uploaded anywhere.

Then load one of the example projects with the **Import** button:

| File | What it is |
|---|---|
| `examples/ieee80_annexB.json` | The worked example from IEEE Std 80-2013 Annex B |
| `examples/villa_TT.json` | A domestic TT installation with a foundation electrode |

## 4. The interface

Eleven modules down the left, in the order a real design goes, and the theory reference:

```
Inputs           1  Soil model          field data → two-, three- or four-layer earth
                 2  Fault current       IEC 60909 → I_G
                 3  Conductor sizing    thermal sizing, PE and bonding

Design modules   4  Substation grid     the full IEEE 80 procedure
                 5  Numerical solver    boundary-element method, fences, transferred
                                        potential, lightning response
                 6  Buildings & homes   IEC 60364, TN / TT / IT
                 7  Lightning earth     IEC 62305-3, earth termination
                 8  Air termination     IEC 62305-3, rolling sphere zone
                 9  System grounding    IEEE 142, neutral earthing

Output          10  Design report       English or Persian, printable
                11  Construction        drawing set: PDF, DXF, SVG,
                    drawings            bill of materials
                 i  Theory & reference  the physics behind every page
```

Every input carries a small **?** beside its label. Hover it — or the label — and a
short explanation appears saying what the quantity is, what it is measured between, and
where a typical value comes from, so `D` reads as "centre-to-centre distance between
adjacent parallel grid conductors" rather than just `D`. Click the **?** to keep the
explanation open while you read it. The geometry tables name and dimension every
parameter the same way. **Explain all** in the top bar drops every explanation inline at
once, which is what you want when teaching from the form or printing it.

Every design page also carries a **scale section drawing** of what it just computed — the
fitted soil strata with the electrode depths on them, the grid with its surface layer and
what touch and step voltage actually mean on site, the electrode type you selected drawn to
its own dimensions, and the rolling sphere rolled over the structure in elevation and plan.
The drawings are built from the same numbers as the results table, so a reader can check the
model against the site before trusting the answer, and they are embedded in the report.

The modules feed each other. **Pull inputs** on the grid page takes ρ from the soil model,
`I_G` from the fault module and the conductor diameter from the sizing module. **Build from
the IEEE 80 grid** on the numerical page rebuilds the same geometry for the solver, so the
closed-form and numerical answers can be compared directly.

A green tick or a red exclamation mark on each nav item shows whether that module has been run and whether it
complied.

The **Geometry** tab of the numerical solver shows the solved electrodes in 3-D (three.js,
bundled for offline use): every segment coloured by its leakage current density, the
earth-surface potential as a translucent sheet above them, and markers at the worst touch
and step locations. Depth is drawn exaggerated (adjustable) because a grid is tens of
metres wide and half a metre deep. Hover a conductor or the surface to read its values;
**Plan** and **Elevation** snap the camera. Without WebGL the tab falls back to the
Plotly wireframe.

### Accessibility

The interface is built to WCAG 2.2 AA and checked with an automated Playwright audit over
every page at desktop and phone widths, in both themes:

- everything works from the keyboard — a skip link, real buttons for the menu, tabs and
  chips, arrow keys inside tab strips, a focus ring on every control, and dialogs that
  keep focus inside and return it on Escape;
- every input is announced with its label, unit and **?** explanation;
- text meets 4.5:1 contrast in the light and the dark theme, and status is never shown
  by colour alone;
- each chart carries a text summary for screen readers and a **Data table** you can open
  beneath it, and the series colours (Okabe–Ito) stay distinct with colour blindness;
- below 820 px the menu folds into a drawer and nothing scrolls sideways;
- animations stop when the system asks for reduced motion.

## 5. The eleven modules

| # | Module | Standard | What it computes |
|---|---|---|---|
| 1 | Soil model | IEEE Std 81-2025 §7.3, §7.6 | Wenner / Schlumberger reduction, two-layer inversion (ρ₁, ρ₂, h, K) by Nelder–Mead, three- and four-layer inversion by Levenberg–Marquardt with an F test of each added layer and the middle layers' equivalence, a robust refit that sets aside readings inconsistent with the rest, a separate fit of each traverse with a lateral-variation check, equivalent uniform ρ and equivalent two-layer model for any number of layers |
| 2 | Fault current | IEC 60909-0, IEEE 80 §15, Annex C | Iₖ₁″, Iₖ″, iₚ, I_th, decrement factor D_f, split factor S_f (Table C.1, or the shield-wire and tower-footing ladder solved with the phase-to-shield-wire coupling — unequal spans, measured footing resistances and the other outgoing lines' ladders in parallel), the grid current for a fault anywhere along an outgoing line, the earth-fault current returning in cable sheaths (bonded at both ends, at joints or at one end), maximum grid current I_G |
| 3 | Conductor sizing | IEEE 80 Eq. (37), IEC 60364-5-54 | Minimum area by both methods, joint temperature limits, PE and bonding sizes, minimum buried sizes |
| 4 | Substation grid | IEEE Std 80-2013 | Tolerable touch/step voltages, R_g by Sverak **and** Schwarz, GPR, E_m, E_s, and an auto-refinement search; an L- or T-shaped layout goes to the numerical solver in one step for a check on its real outline |
| 5 | Numerical solver | Boundary-element method; IEEE 80 §17.3; IEEE 81 §8; electromagnetic model | Arbitrary geometry — wires, rods, rings, plates (rectangular, stepped outlines, with openings) — in uniform or layered soil (up to four layers), typed in or imported from a DXF site drawing (plan or 3D, with the depths taken from the drawing's levels); surface potential field, touch/step maps (touch zones where equipment stands), per-segment leakage current; refinement at conductor ends, automatic refinement at the worst points and a convergence check; governing values that take the worst of the solution and every study as the verdict; a non-equipotential solution with the conductors' own impedance, fences included, solved in two scales for large plants; seasonal and Monte Carlo (Latin hypercube) soil studies with confidence intervals; grid optimisation with unequal spacing; fall-of-potential test planning and interpretation; fences and other separate metal (bonded or floating) with their own touch voltages; concrete piers and strip footings; transferred potential along straight or bent routes (bare and coated conductors solved with the station), with induction from a faulted line on any route (parallel, oblique or crossing) and the screening factor of its shield wires; harmonic impedance and lightning potential rise, with layered soil (each layer with its own frequency dependence if wanted), soil ionisation and frequency-dependent soil |
| 6 | Buildings & homes | IEC 60364-4-41 / -5-54, BS 7430, IEC 60269 | Electrode resistances, R_A, Z_s, disconnection time, RCD selection, TN / TT / IT; fuses from BS 7671's tables, the IEC 60269 gates (gG, gM, aM, gD, gN, gK and the fuse systems of Parts 2 and 3) or the manufacturer's time–current curve, with the operating time at the fault current; earth pits (backfilled electrodes, solved numerically) |
| 7 | Lightning earth | IEC 62305-2, -3, -4 (2024) | Risk R = R_L1 + R_L2 and frequency of damage F of internal systems, zone by zone, with incoming lines in sections and the losses to the surroundings of Annex E; the least LPS class, entrance bonding SPDs and coordinated SPDs that meet R_T and F_T; SPD current share, lead drop 0.1·I_SPD per metre, the protection rules of IEC 62305-4:2024 Annex C and the simplified I_imp per protection mode; LPS class data, l₁, Type A / Type B termination, down-conductors, separation distance s, and the behaviour under the impulse: effective length L_eff = k(ρT)^0.5, effective area of a meshed system by three published expressions, centre versus corner injection, and the impulse coefficient A = Z/R that says by how much a measured resistance understates the potential rise |
| 8 | Air termination | IEC 62305-3 Annex A | Rolling sphere rolled numerically over the structure, protected radius r_p, sphere penetration between terminations, maximum span, roof-field and roof-edge checks, plan coverage, protective angle and mesh methods |
| 9 | System grounding | IEEE 142, IEEE C62.92 | Method selection, NER sizing, charging current, effectively-grounded test |
| 10 | Design report | — | One printable HTML document, English or Persian (RTL), drawings and charts embedded |
| 11 | Construction drawings | IEC 61082-1, IEC 60617, ISO 5457, ISO 7200, ISO 129-1, ISO 5455; IEEE 80, IEEE 837, BS EN 50522, IEC 60364-5-54, IEC 62305-3, IEC 62561-1/-2/-5/-7, BS 7430, BS 7671 | Drawing register and general notes, earth-grid layout plan with rod schedule, typical sections, earth pit and test link, main earthing terminal, connection details, equipment bonding details, conductor selection chart, lightning earth termination, earthing schematics and bill of materials; a design-rule verification of every installation rule shown; vector PDF, one DXF (R12) per sheet and SVG |

## 6. Why it passed or failed

Every compliance row expands. Under it you get four things, computed from your own numbers:

- **What the criterion means** — the physics it protects against.
- **What drives the number** — the formula with your values substituted.
- **Why it passed or failed** — the quantified comparison.
- **How to fix it** — each remedy with its own computed magnitude.

For example, when the IEEE 80 mesh voltage fails, the software does not say "reduce the
spacing". It says:

> E_m = 1002 V exceeds the tolerable touch voltage of 841 V by 19.2 %. A person touching an
> earthed structure at the centre of a corner mesh during the fault could pass more than the
> fibrillation current.
>
> 1. Reduce the fault clearing time from 0.50 s to **0.35 s** or less — the tolerable
>    voltage scales as 1/√t_s, so this alone closes the gap.
> 2. Increase the surface-layer thickness from 0.102 m to about **0.548 m**.
> 3. Increase the effective mesh length L_M by a factor of at least **1.19** (from 1540 m to
>    about 1835 m).
> 4. Reduce I_G from 1.908 kA to **1.601 kA** — usually by a lower split factor S_f.

The same blocks appear in the generated report, so a design review can be held on the
document alone.

## 7. The numerical solver

The buried metal is discretised into cylindrical segments held at one potential; solving
for the leakage-current distribution gives the true earth resistance and the whole surface
potential field. It removes three restrictions of the closed-form equations at once:
arbitrary shape, layered soil, and non-uniform current leakage.

Two implementation details make it trustworthy:

- **The self term is exact.** `P_ii = ρ/(2πL)[ln(2L/a) − 1]`, derived analytically. With a
  single segment the solver reproduces Dwight's rod formula to better than 0.2 %.
- **Near pairs use Galerkin double quadrature, not collocation.** Mid-point collocation
  under-estimates the potential of a close source by about 21 %, which biases the computed
  earth resistance 5–15 % *low* — an error in the unsafe direction. This is the single
  most important line of code in `bem.py`.

Outputs: 2-D and 3-D surface potential, touch and step voltage maps, an arbitrary traverse
profile, per-segment leakage current, and a 3-D view of the electrode geometry.

How the answer is made reliable (1.8):

- **The worst touch and step voltage are searched for, not sampled.** Both are located on the
  plot grid and along a ring just outside the electrodes, then refined in position — and the
  step in direction — to 0.02 m and 1°, so the result does not change with the plot
  resolution. The touch voltage counts only where a person can reach earthed metal (within
  1 m of buried metal or inside a mesh), or only in the *touch zones* you give.
- **Refinement at conductor ends.** The leakage current crowds towards the free end of every
  conductor; halving the end segments three times gives, with 3 m segments, the corner touch
  voltage of a uniform 0.5 m mesh at a quarter of the unknowns.
- **A convergence check** solves again with the segments halved and estimates the converged
  value; the verdict uses the larger.
- **Automatic refinement (1.8.8)** halves the segments round the worst touch and step points
  until both change by less than a stated tolerance, and reports each level.
- **Governing values.** The verdict of the page, the report's compliance table and the drawing
  stamp use, for each quantity, the largest value from the solution and from every study run
  on the same electrodes, soil and current — convergence, seasonal soil, the 95th percentile
  of the soil uncertainty and the non-equipotential solution — and name the study it came
  from. A study left over from an earlier model is listed as out of date and ignored.

What else the numerical page does:

- **Non-equipotential solution.** The conductors' own impedance at 50 or 60 Hz, with one or
  more injection points: a 300 m copper grid in 30 Ω·m soil has |Z| 33 % above the
  equipotential R_g, and its far corner sits at 70 % of the feed-point potential.
- **Soil uncertainty and seasons.** Soil models drawn from the fit's covariance by Latin
  hypercube sampling give the spread of R_g, touch and step voltage and the probability of
  meeting the limits, with its 95 % confidence interval and the number of samples that would
  narrow it to ±5 %; dry and frozen top layers give the seasonal worst case.
- **Grid optimisation.** The cheapest grid that meets the limits, searched with the solver
  over the number of conductors, unequal spacing drawn towards the edges, and perimeter rods.
- **Fall-of-potential test.** The test curve for the real electrode and soil: how far out the
  current electrode must go, where the probe must stand, and — with the readings — the
  resistance they imply and whether the soil model's shape agrees.

- **Large grids (1.8.7).** Mirror and rotation symmetries are found and the system reduced
  by them exactly (a square grid with perimeter rods: an eighth of the unknowns); above
  4000 unknowns the matrix is stored compressed (an H-matrix built by adaptive cross
  approximation) and solved by preconditioned GMRES, so the segment limit is 20 000. On the
  Annex B grid at 0.125 m segments (13 520 unknowns) R_g agrees with the dense solution to
  4 × 10⁻¹¹ and the touch voltage to 5 × 10⁻⁹. Solutions are kept and reused: the same model
  with another current, and in uniform soil with another resistivity, costs nothing, and the
  studies share their cases.
- **Two soils side by side (1.8.7).** ρ₁ on one side of a vertical boundary — a fault, a rock
  face, the edge of a lake or a backfilled area — and ρ′ on the other, solved exactly with
  images in the boundary. An electrode in the boundary sees the harmonic mean
  2ρ₁ρ′/(ρ₁ + ρ′), which the solver reproduces to 10⁻¹².
- **Layered soil, up to four layers.** The Green's function is built by tracing reflections
  between the planes, with the far images taken from the spectral solution; every conductor
  is split at every interface. Checked against an independent spectral computation
  (3.5 × 10⁻¹⁰) and an axisymmetric finite-volume solution for rods crossing both
  interfaces (0.13 %).
- **Separate metal.** A fence, bonded or isolated, or any other floating metal is held at its
  own potential; the solver returns the mutual-resistance matrix, the fence potential, its
  touch voltages inside and outside, and the grid-to-fence transfer voltage. IEEE 80 Annex H
  Grids 4 and 5 are reproduced within 1.5 % and 2.5 % of the reference programs.
- **Concrete foundations.** *Pier / pile* and *Strip footing* elements: the bar cage in a
  concrete shell of the given resistivity (Fagan and Lee's table within 3 %).
- **Plates.** Horizontal or vertical rectangular plates — earth plates, or a raft's
  reinforcement as one sheet — cut into edge-graded strips; within 0.3 % of an exact plate
  solution, always slightly high. A horizontal plate with a stepped outline (L, T, U, cross)
  and square-cornered openings is entered by its corners and cut into rectangles; a plate cut
  in two or three pieces has the resistance of the whole within 0.15 %.
- **DXF import.** Lines, polylines, arcs, ellipses, splines, circles, points and blocks on the
  layers you choose become conductors, rings, rods and fences. ASCII and binary DXF; entities
  drawn in a plane of their own (mirrored or tilted) are placed correctly. The depth is the
  one you give, or the level of each point in a 3D drawing, where a vertical line is a rod.
- **Transferred potential.** A bare or coated pipe or wire leaving the station is solved
  together with the grid (1.8.8): its segments leak into the same soil, so the current it
  draws, the GPR and the soil beside the route all include its own leakage — within 1–3 % of
  the full circuit-field solution. An insulated cable screen or a rail is solved as a lossy
  line driven by the station's soil potential. The route may bend, and a faulted line on any
  route induces its voltage along it; with the line's shield wires entered, the inducing
  current is the earth-return share k = 1 − z_m/z_s of the fault current.
- **Lightning response.** The same electrodes solved as thin wires in the frequency domain:
  harmonic impedance, potential rise under first and subsequent strokes (CIGRE TB 781 or
  Heidler currents), impulse impedance and coefficient; constant or frequency-dependent soil,
  uniform or layered (exact Sommerfeld solution, each layer with its own frequency dependence
  and permittivity if wanted), with optional soil ionisation.

## 8. Reports

One HTML document, printable to PDF from any browser, containing the inputs, every
intermediate quantity with its clause reference, the compliance verdicts with their full
reasoning, the scale section drawings and the charts captured from each module.

Everything in the report that comes from the project — names, notes, choices — is written as
text, never as markup, so a project file received from someone else cannot run anything in it.
As a second safeguard the report is shown in a frame in which no script can run, and the file
itself carries a policy that allows styles and embedded pictures only, wherever it is opened.

Available in **English** and **Persian (RTL)** — the Persian version has translated
headings, quantity names and verdict badges, with numbers and formulas correctly isolated
for right-to-left layout.

## 9. Python API

The engine is importable and has no framework dependencies.

```python
from earthsys import ieee80, soil, reasoning

# fit a two-layer soil model to a Wenner traverse
m = soil.invert_two_layer([1, 2, 4, 6, 10, 16],
                          [320, 245, 182, 162, 168, 182], "wenner")
print(m["rho1"], m["rho2"], m["h"], m["rms_pct"])

# fit three layers and test whether the third is supported
from earthsys import layered
a = [1, 3, 6, 8, 10, 15, 20, 40, 60]
r = [138, 79, 71, 67, 80, 88, 99, 151, 170]
sel = layered.select_three(a, r, soil.invert_two_layer(a, r, "wenner"))
print(sel["chosen"], sel["three"]["rho"], sel["three"]["h"], sel["p_value"])

# design a grid and ask why it failed
g = ieee80.GridGeometry(Lx=70, Ly=70, D=7, h=0.5, d=0.01)
r = reasoning.explain_ieee80(
        ieee80.design(rho=400, g=g, IG_kA=1.908,
                      rho_s=2500, hs=0.102, ts=0.5))
print(r["narrative"])
for c in r["checks"]:
    print(c["name"], c["passed"], c.get("verdict"))

# search for a compliant design
opt = ieee80.optimise(400, g, 1.908, 2500, 0.102, 0.5)
print(opt["best"]["strategy"], opt["best"]["D"])
```

```python
# lightning response of a 10 m rod in two-layer soil, with ionisation
from earthsys import hf
d = hf.analyse([{"kind": "rod", "x": 0, "y": 0, "top_depth": 0, "length": 10, "radius": 0.008}],
               rho0=300, layers={"rho": [60], "h": [2.0]}, E0=400,
               waveforms=("first_heidler", "subsequent_heidler"))
print(d["R"], d["responses"]["first_heidler"]["Z_impulse_ion"])
```

Every JSON endpoint is also a plain function:

```python
from earthsys.api import dispatch
dispatch("/api/ieee80/design", {"rho": 400, "Lx": 70, "Ly": 70, "D": 7,
                                "IG_kA": 1.908, "rho_s": 2500, "hs": 0.102})
```

## 10. Theory and teaching material

| Document | For |
|---|---|
| [`docs/THEORY.md`](docs/THEORY.md) | The physics and mathematics behind every page — derivations, worked examples, 21 figures, and a suggested teaching sequence |
| `docs/THEORY.docx` | `THEORY.md` as a formatted Word document with title page, contents, numbered figures and page numbers — built locally by `docs/build_docx.sh`, not kept in the repository |
| [`docs/METHODS.md`](docs/METHODS.md) | The condensed equation reference, every formula with its clause number or source |

Every figure in `docs/figures` is generated from the engine itself by `docs/make_figures.py`, so
the plots in the theory and the numbers in the software cannot drift apart. Rebuild the whole
set — the figures, the Word document and its table of contents — with:

```bash
bash docs/build_docx.sh
```

`THEORY.md` is also rendered inside the application, on the **Theory & reference** page,
with a contents sidebar — so the software teaches while it is being used. It derives the
tolerable-voltage formulas from the foot-resistance model, the decrement factor from the
rms of the DC offset, the adiabatic conductor equation from the heat balance, and the
boundary-element self term from first principles, then checks each against the standard's
own published form; since 1.6.0 it also covers three- and four-layer soil, fences,
transferred potential, earth pits, concrete foundations and the computed lightning response;
since 1.8.0, robust soil fitting, the shield-wire ladder, the search for the worst touch and
step voltage, the discretisation error, the non-equipotential solution, soil uncertainty,
grid optimisation, the fall-of-potential test, induction, and IEC 62305-2 and -4.

## 11. Validation and tests

```bash
python -m unittest discover -s tests -v      # 639 tests
python -m pytest tests                       # the same suite; pytest lists 646 items
python audit.py                              # 54 independent re-derivations of the formulas
ruff check .                                 # lint: unused imports and variables, undefined names
npx eslint@10 web                            # the same for the interface's JavaScript (needs Node)
python tests/browser_check.py                # the interface in a real browser (needs Playwright)
```

The last one opens the application as a user does: it loads the IEEE 80 example, runs every
page, builds the report in both languages, prints and downloads it, generates the drawings,
and fails on any error in the browser console, any failed request and any refusal by the
script policy. It also checks that markup in a project file or typed into a name is shown as
text, and that markup would not run even if it got through. It needs
`pip install playwright` and a browser (`playwright install chromium`, or an installed Chrome
with `ES_BROWSER_CHANNEL=chrome`).

The suite reproduces published results wherever they exist. Besides IEEE 80 Annex B below:
IEEE 80 Annex H Grids 1–6 (against CDEGS, ETAP and WinIGS), BS 7430 and EREC S34 worked
examples, IEC 62305-3 figures read from the vector drawings, three- and four-layer soil
traverses of Gonos and Stathopulos, Zhang et al. and Slaoui and Erchiqui, CIGRE TB 781 (a
measured rod and Table 4.1), Grcev (2009) with and without ionisation, Alipio and Visacro
(2014), the exact two-layer results of Arnautovski-Toseva et al. (2007), and Fagan and Lee's
concrete-encased rods (1970).

Against the worked example of **IEEE Std 80-2013 Annex B** (70 × 70 m grid, ρ = 400 Ω·m,
ρ_s = 2500 Ω·m, h_s = 0.102 m, t_s = 0.5 s, I_G = 1908 A):

| Quantity | Published | Earthing System |
|---|---|---|
| C_s | 0.74 | 0.743 |
| E_touch (70 kg) | 838.2 V | 840.5 V |
| E_step (70 kg) | 2686.6 V | 2696.1 V |
| R_g | 2.78 Ω | 2.776 Ω |
| GPR | 5304 V | 5296 V |
| n | 11 | 11.000 |
| K_m | 0.89 | 0.890 |
| K_i | 2.272 | 2.272 |
| E_m | 1002.1 V | 1001.6 V |

The boundary-element solver is checked against Dwight's closed forms for a vertical rod, a
horizontal conductor and a ring, and against Sverak for the grid. It settles a few percent
lower than the closed forms — the physically correct direction, because they assume uniform
leakage current while the solver enforces a single electrode potential. For the Annex B
grid the numerical corner-mesh touch voltage is **931 V** against the closed-form
**1002 V**, a 7 % difference between two methods that share no equations.

> During validation this cross-check caught a real error in a widely republished formula.
> Several references quote Dwight's horizontal-conductor resistance with the total length
> where the half-length belongs, which inflates the result by about 12 % for a 30 m tape.
> `docs/THEORY.md` §9.4 has the details.

### Change history

Every version's changes are in [`CHANGELOG.md`](CHANGELOG.md). The latest, 1.13.3, adds a
check of the interface in a real browser and a lint check of its JavaScript; the application
itself is unchanged.

## 12. Running it online

The same interface runs with no server. `web/boot.js` probes for `/api/health`; if there is
no server it starts `web/engine.js` in a Web Worker, which loads Pyodide and the `earthsys`
package sources, and patches `fetch` so that every `/api/...` call goes to the identical
Python code in that background thread (on the page's own thread if the browser refuses the
worker). `app.js` never learns which mode it is in, the page stays responsive while a model
is solved, and the numbers are bit-for-bit the same.

Pyodide is fetched from cdn.jsdelivr.net at a pinned version. Each of its files carries a
SHA-384 fingerprint in `web/boot.js` and is checked by the browser before it is used; numpy
is checked by Pyodide against its lock file. If the engine cannot be downloaded the page
says why (offline, CDN blocked, or a failed integrity check) and points to the installed
version, which needs no connection.

## 13. Limitations

- The closed-form IEEE 80 equations assume uniform soil and uniform current leakage. For an
  L-, T- or irregular grid they take the true area, perimeter and conductor length (the
  shape factors n_c and n_d of Eq. (91)–(93)), but they remain approximations; the numerical
  solver, which takes the real geometry, is the check.
- At most four soil layers. A fifth is left to the residuals, and the middle layers' ρ and h
  are often fixed only in combination (the result says which); layered solver runs take up
  to twice as long as uniform ones.
- The main power-frequency solver holds the metal of each network at one potential; the
  non-equipotential solution removes that, fences included, but treats each fence's fabric as
  a perfect connection above ground and joins a bonded fence to the grid at one point (the
  grid node nearest to it). Fences follow any outline (typed as x,y corners or imported from a
  DXF). Insulated sections and gates are entered as several open fence outlines, each its
  own network (a gate leaf is taken with the section it hangs on).
- DXF import does not read DWG files. Curves become chords (15° for arcs and ellipses, eight
  per knot span for splines). Conductor and rod radii, and the length of a rod drawn as a point, are
  set on import, not read from the drawing.
- Soil is horizontally layered, or two uniform soils side by side across one vertical plane;
  the two are not combined (layers on either side of a boundary, or several boundaries), and
  the seasonal and soil-uncertainty studies, the non-equipotential solution and the
  lightning response take horizontal layers only. Buried rock of limited size, tanks or
  backfilled trenches would need a volume method.
- Segments: no bare conductor is cut finer than ten of its radii (1.9.1); a thick conductor
  asked for shorter segments is solved at that length and the results say so.
- Large models: the compressed solution (above 4000 unknowns after the symmetry reduction)
  is accurate to about 10⁻⁷ against the dense one; the numerical page takes up to 20 000
  segments, and the non-equipotential solution 3000 in the circuit-field model, with the
  leakage and the surface at up to 20 000 (the two-scale solution); the earth impedance and
  metal potentials of a larger model come from the coarser circuit-field model. In the
  in-browser build memory and a single thread (in the background since 1.9.0) make a few
  thousand segments the practical size.
- Transferred potential: in the station's soil model. A bare or coated conductor is solved
  with the station (static leakage field, series impedance per metre) and, where the model
  takes up to 2000 segments, checked by the circuit-field model, which adds the inductive
  coupling between route and grid and the drop along the grid (the larger touch voltage is
  the design value); a rail or an insulated screen
  uses the one-way line model, in which its own leakage does not change the station's soil
  potential. Induction from the faulted line is computed point by
  point along the route from the nearest point of the line (one earth-return current, no
  current change along the line). The screening factor of the faulted line's shield wires
  holds away from the ends of the line: within a few spans of the faulted tower or a station
  take the earth-return current from the shield-wire ladder instead. The angle of the
  screening factor is not carried, and the induced part is combined with the conductive part assuming the GPR is in phase
  with the fault current.
- The shield-wire ladder couples the faulted line's shield wires (one or two) and those of
  lines sharing its corridor over the whole route (same tower positions and remote station)
  to the faulted phase and to each other; a line on another route, or sharing only part of
  the route, is an independent ladder in parallel with the grid. Shield wires are taken at
  one height and Carson's approximation needs spacings well below the earth-return depth
  (the page refuses beyond a fifth of it). A counterpoise or a cable sheath on the same
  route is entered as another line.
- The seasonal and soil-uncertainty studies cannot take a vertical soil boundary: their soil
  cases are horizontal layers, and layers on either side of a boundary are not solved.
- The cable-sheath model is one route, bonded at both ends, at earthed joints or at one end
  (all sheaths in parallel: trefoil, flat or three-core), or cross-bonded (1.9.4, minor
  sections and transpositions modelled; trefoil or flat). In the cross-bonded model the link
  boxes are open, as with their voltage limiters not conducting, the cores are not transposed,
  and parallel circuits lie side by side.
- The risk assessment follows IEC 62305-2:2024 with the typical values of its annexes;
  P_SPD values better than LPL I (S2, S4) are entered as a number, and the losses to the
  surroundings (Annex E, from 1.9.5) use the annex's typical values for one scenario per
  structure. Footnote g of Table E.3 (thunderstorm warning system inside the site fence) is
  ambiguous in the standard: it prints the factor as (1 − P_TWS), while Annex B defines P_TWS
  as the probability that the system does not detect the event and multiplies every other
  risk by P_TWS itself. Both readings are offered and neither is applied unless chosen. The SPD energy-coordination distances are the usual
  guidance values; the manufacturer's data take precedence.
- Plates (1.9.0) are thin rectangles solved by the main numerical solver and its studies, with
  the soil on both faces; a raft's concrete is taken as soil, and its reinforcement as a solid
  sheet (within about 1 % of the bars entered one by one). Slanted or curved plates are
  entered as several rectangles, and so are openings that are not square-cornered.
- Lightning response: thin wires; foundations are concrete cylinders (plates, rafts and blocks
  are not modelled, nor is breakdown of the concrete); an electrode larger than the segment
  limit (800) is meshed fine at the injection and coarser away from it (1.9.3, within 0.1 % of
  a finer mesh on grids up to 400 m); ionisation follows the CIGRE/IEEE formula, recommended for electrodes up to
  about 30 m, with an uncertain critical field E₀; in 10 Ω·m soil between 1 and 5 MHz the
  impedance is 5–16 % above Grcev's (conservative).
- Fuses: the IEC 60269 gates give a current that operates every compliant fuse-link, which is
  safe but on the high side; enter the manufacturer's time–current curve for a tight answer.
  The gD and gN gates of IEC 60269-2 start at 15 A in fuse system H (smaller ratings are
  under consideration in the standard), and fuse system C of IEC 60269-3 (BS 88-3) has no
  gates below 16 A, only the zones of its figures: use the BS 7671 tables there. The pin-type
  fuses of system E (two gate points only) are not included.
- See [`DISCLAIMER.md`](DISCLAIMER.md).

## 14. Troubleshooting

**A launcher window flashes and disappears.** Run `Diagnose.bat` — it prints and saves
`diagnostic.txt` listing every Python it can find. The launchers also write
`startup_log.txt` on every run.

**"Python was not found".** Install Python 3.9+ from python.org and tick *Add python.exe to
PATH*. The launchers also search the usual Anaconda, Miniconda and per-user install
locations.

**Security software blocks the .bat files.** Use `python START_EarthSystem.py` instead.

**"numpy missing — numerical solver off".** `pip install numpy`. Everything except module 5,
the three- and four-layer soil fits and the earth-pit card works without it.

**The numerical solver is slow.** Up to 4000 unknowns the cost grows as N² (assembly) and
N³ (solution); above that the compressed solver grows about as N log N. A symmetric layout is
reduced automatically, so keep a symmetric grid symmetric where the design allows. Increase
the segment length or reduce the surface-grid resolution; 3 m segments and 61 × 61 points
solve a 70 × 70 m grid with 20 rods in uniform soil in about three seconds, layered soil in
five to fifteen, most of it the search for the worst touch and step voltage; a 360 × 200 m
two-layer plant grid of 7400 segments takes about a minute to solve and as long again to scan
for the worst touch and step voltage. The studies (seasonal soil,
soil uncertainty, optimisation, convergence) spread their solutions over the processor's
cores on the desktop and in the local browser application; set the environment variable
`ES_WORKERS` to the number of worker processes you want (1 turns this off). The in-browser
build has one thread and runs them one after another. The lightning response solves the electrodes at 40 frequencies: a 30 m wire
takes seconds, a grid of several hundred segments a minute or two, and layered soil up to
twice that. Lower the highest frequency or the number of segments to speed it up.

**The soil fit has a large RMS error.** The site is probably not two layers: with six or
more readings, *Automatic* also tries three, and with nine or more four; *Three layers* and
*Four layers* force them. If even four layers fit badly, look for buried metal crossing the
traverse and run a perpendicular one.

**"This server answers only on 127.0.0.1 / localhost" (error 403).** The local server refuses
requests that do not come from this computer's own address. Open the address the launcher
prints (`http://127.0.0.1:8765/`). If you reach the server through an SSH tunnel or a reverse
proxy under another name, start it with that name allowed:
`EARTHSYS_ALLOW_HOSTS=my-host.example python server.py`.

**The page loads but stays empty, and the browser console reports a Content-Security-Policy
refusal.** The local server allows the application's own scripts only. A browser extension that
writes into the page can be refused by this without harm to the application; if the
application itself is affected, start the server with `EARTHSYS_NO_CSP=1` to leave the policy
out, and please report it.

**The online version says the engine could not be downloaded.** It needs cdn.jsdelivr.net the
first time. Check the connection or try another network — or use the installed version, which
works offline.

## 15. Contributing

Issues and pull requests are welcome. Useful directions:

- measured field data: soil traverses, fall-of-potential tests and impulse tests of real sites
- measured fall-of-potential curves with the electrode geometry, to test the interpretation
- foundation rafts and pad footings in the lightning model; breakdown of concrete
- more languages for the report generator
- worked examples from other standards for the validation suite

Keep the engine dependency-light — numpy is the only hard requirement, and it should stay
that way.

## 16. Licence and references

GNU General Public License, version 3 or later — see [`LICENSE`](LICENSE).

    Earthing System — earthing system design to IEEE 80, IEC 60364, IEC 62305 and IEEE 142.
    Copyright (C) 2026 Emad Roshandel

    This program is free software: you can redistribute it and/or modify it under the
    terms of the GNU General Public License as published by the Free Software
    Foundation, either version 3 of the License, or (at your option) any later version.

    This program is distributed in the hope that it will be useful, but WITHOUT ANY
    WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A
    PARTICULAR PURPOSE. See the GNU General Public License for more details.

In practice this means you may use, study, modify and redistribute the program freely,
including commercially, but anything you distribute that is derived from it must also be
released under the GPL with its source. Running it in-house — including for paid
consultancy work — carries no obligation to publish anything.

Third-party components in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md); the bundled
Plotly.js remains under its own MIT licence, which is compatible with the GPL.

This software implements methods published in the standards below and reproduces the
numerical constants they require, each cited to its clause. It does not reproduce their
text, figures or commentary, and it is not a substitute for them. No endorsement by any
standards body is claimed.

**Standards implemented** (the calculations follow these editions)

1. IEEE Std 80-2013, *IEEE Guide for Safety in AC Substation Grounding* (incl. Cor 1-2015)
2. IEEE Std 81-2025, *IEEE Guide for Measuring Earth Resistivity, Ground Impedance, and Earth Surface Potentials of a Grounding System* (revision of IEEE Std 81-2012)
3. IEEE Std 142-2007, *IEEE Recommended Practice for Grounding of Industrial and Commercial Power Systems* (Green Book)
4. IEEE Std C62.92 series, *IEEE Guide for the Application of Neutral Grounding in Electrical Utility Systems*
5. IEC 60364-4-41:2005+A1:2017, *Low-voltage electrical installations — Protection against electric shock*
6. IEC 60364-5-54:2011+A1:2021, *Earthing arrangements and protective conductors*
7. IEC 60909-0:2016, *Short-circuit currents in three-phase a.c. systems — Calculation of currents*
8. IEC 62305-1, -2, -3 and -4:2024, *Protection against lightning* (edition 3; Part 3's class data, Figure 1 and Figure 5 are those of 2010)
9. BS 7430:2011+A1:2015, *Code of practice for protective earthing of electrical installations* (λ tables; replaced by BS 7430:2026)
10. IEC 60269-1:2006+A1:2009+A2:2014, IEC 60269-2:2013+A1:2016 and IEC 60269-3:2010+A1:2013, *Low-voltage fuses* (gates, conventional currents, pre-arcing I²t)

**Standards cross-checked or referenced** (`earthsys/standards.py`)

*Substation earthing*

11. AS 2067:2016, *Substations and high voltage installations exceeding 1 kV a.c.*
12. BS EN 50522:2022+A1:2024, *Earthing of power installations exceeding 1 kV a.c.*
13. IEC 61936-1:2021, *Power installations exceeding 1 kV AC and 1.5 kV DC — Part 1: AC*
14. ENA DOC 045-2022, *Substation Earthing Guide* (EG-1), Energy Networks Australia

*Testing*

15. ENA TS 41-24 Issue 2 (2018), *Guidelines for the design, installation, testing and maintenance of main earthing systems in substations*, Energy Networks Association (UK)

*Touch and step voltage*

16. IEC 60479-1:2018, *Effects of current on human beings and livestock — Part 1: General aspects* (replaces IEC TS 60479-1:2005+A1:2016); IEC 60479-2:2019, *Part 2: Special aspects*
17. ENA DOC 025-2022, *Power System Earthing Guide — Part 1: Management Principles* (EG-0), Energy Networks Australia

*Renewable generation*

18. IEC 61400-24:2019+AMD1:2024, *Wind energy generation systems — Part 24: Lightning protection* (turbine earthing, built on IEC 62305-3)
19. IEEE Std 2760-2020, *IEEE Guide for Wind Power Plant Grounding System Design for Personnel Safety*
20. IEEE Std 2778-2020, *IEEE Guide for Solar Power Plant Grounding for Personnel Protection*

*Metallic pipelines*

21. AS/NZS 4853:2012, *Electrical hazards on metallic pipelines*
22. CIGRE TB 95 (1995), *Guide on the influence of high voltage AC power systems on metallic pipelines*

*Industrial and commercial installations*

23. AS/NZS 3000:2018, *Electrical installations* (Wiring Rules), with Amendments 1–3
24. BS 7671:2018+A4:2026, *Requirements for Electrical Installations* (IET Wiring Regulations, 18th Edition)

*Overhead lines*

25. AS/NZS 7000:2016, *Overhead line design*
26. CIGRE TB 781 (2019), *Impact of soil-parameter frequency dependence on the response of grounding electrodes and on the lightning performance of electrical systems*
27. CIGRE TB 839 (2021), *Procedures for estimating the lightning performance of transmission lines — new aspects*
28. IEEE Std 1243-1997, *IEEE Guide for Improving the Lightning Performance of Transmission Lines*

*HVDC*

29. EPRI EL-2020 (1981), *HVDC Ground Electrode Design*, Electric Power Research Institute

*Data centres*

30. IEC 60364-5-548:1996, *Earthing arrangements and equipotential bonding for information technology installations* (withdrawn 2002; content now in IEC 60364-5-54 and IEC 60364-4-44)
31. IEEE Std 1100-2005, *IEEE Recommended Practice for Powering and Grounding Electronic Equipment* (Emerald Book; inactive-reserved since 2021)

*Telecommunications*

32. AS/NZS 3835.1:2006, *Earth potential rise — Protection of telecommunications network users, personnel and plant — Code of practice*
33. BS EN 50310:2016+A1:2020, *Telecommunications bonding networks for buildings and other structures*

*Fault-current distribution*

34. ENA EREC S34 Issue 2 (2018), *A guide for assessing the rise of earth potential at electrical installations*, Energy Networks Association (UK)
35. CIGRE TB 347 (2008), *Earth potential rises in specially bonded screen systems*

**Papers and books**

36. H. B. Dwight, "Calculation of resistances to ground", *Trans. AIEE*, 55, 1936
37. E. D. Sunde, *Earth Conduction Effects in Transmission Systems*, Van Nostrand, 1949
38. J. R. Carson, "Wave propagation in overhead wires with ground return", *Bell Syst. Tech. J.*, 5, 1926
39. S. J. Schwarz, "Analytical expressions for resistance of grounding systems", *Trans. AIEE*, 73, 1954
40. C. F. Dalziel, "Threshold 60-cycle fibrillating currents", *Trans. AIEE*, 79, 1960
41. F. Dawalibi and D. Mukhedkar, "Optimum design of substation grounding in two-layer earth", *IEEE Trans. PAS*, 94, 1975
42. J. G. Sverak, "Sizing of ground conductors against fusing", *IEEE Trans. PAS*, 100, 1981
43. R. Alipio and S. Visacro, "Modeling the frequency dependence of electrical parameters of soil", *IEEE Trans. Electromagnetic Compatibility*, 56(5), 2014
44. M. Bebendorf, "Approximation of boundary element matrices", *Numerische Mathematik*, 86(4), 2000 — adaptive cross approximation (compressed solver, 1.8.7)
45. Y. Saad and M. H. Schultz, "GMRES: a generalized minimal residual algorithm for solving nonsymmetric linear systems", *SIAM J. Sci. Stat. Comput.*, 7(3), 1986
46. F. H. Read, "Capacitances and singularities of the unit triangle, square, tetrahedron and cube", *COMPEL*, 23(2), 2004 — the reference value for plates (1.9.0)
