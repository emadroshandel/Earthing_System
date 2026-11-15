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
Substation / power-plant earth grid design to IEEE Std 80-2013.

Implements the complete design procedure of Figure 33 (design flow chart):

  1. field data and soil model                       -> soil.py
  2. conductor size                                  -> conductor.py
  3. tolerable touch and step criteria               -> tolerable_voltages()
  4. initial grid layout                             -> GridGeometry
  5. grid resistance (Sverak and Schwarz)            -> grid_resistance()
  6. grid current and GPR                            -> faultcurrent.py
  7. mesh and step voltages                          -> mesh_step_voltages()
  8. comparison, refinement, detail design           -> design() / optimise()
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field, asdict

from .materials import diameter_from_area
from . import standards


# ---------------------------------------------------------------------------
# 3. Tolerable body-current voltages
# ---------------------------------------------------------------------------

def surface_derating(rho: float, rho_s: float, hs: float) -> dict:
    """Surface-layer derating factor C_s, IEEE Std 80-2013 Eq. (27).

        C_s = 1 - 0.09 (1 - rho/rho_s) / (2 h_s + 0.09)
    """
    if rho_s <= 0 or hs <= 0:
        # No surface layer at all: the person is standing on the native soil,
        # so the resistivity under the feet IS rho and there is nothing to
        # derate.  Returning Cs = 1 while the caller still multiplies by a
        # crushed-rock rho_s would credit a layer that is not there and raise
        # the tolerable voltage instead of lowering it — Eq. (27) itself tends
        # to Cs = rho/rho_s as h_s -> 0, i.e. Cs * rho_s -> rho.
        return dict(Cs=1.0, rho=rho, rho_s=rho, rho_surface=rho, hs=hs,
                    note="No surface layer — the native soil is the surface.")
    Cs = 1.0 - 0.09 * (1.0 - rho / rho_s) / (2.0 * hs + 0.09)
    return dict(Cs=Cs, rho=rho, rho_s=rho_s, rho_surface=rho_s, hs=hs,
                formula="IEEE Std 80-2013 Eq. (27)")


def tolerable_voltages(rho: float, rho_s: float, hs: float, ts: float,
                       body_weight: int = 70) -> dict:
    """Tolerable step and touch voltages, IEEE Std 80-2013 Eq. (29)–(33).

        E_step  = (1000 + 6 C_s rho_s) * k / sqrt(t_s)
        E_touch = (1000 + 1.5 C_s rho_s) * k / sqrt(t_s)
        k = 0.116 (50 kg body)   or   0.157 (70 kg body)
    """
    cs = surface_derating(rho, rho_s, hs)
    Cs = cs["Cs"]
    k = 0.157 if int(body_weight) == 70 else 0.116
    # The resistivity actually under the feet: the surface layer where there
    # is one, the native soil where there is not.
    rs = cs.get("rho_surface", rho_s if rho_s > 0 else rho)
    E_step = (1000.0 + 6.0 * Cs * rs) * k / math.sqrt(ts)
    E_touch = (1000.0 + 1.5 * Cs * rs) * k / math.sqrt(ts)
    return dict(E_step=E_step, E_touch=E_touch, Cs=Cs, k=k,
                body_weight=body_weight, ts=ts, rho=rho, rho_s=rho_s, hs=hs,
                RB=1000.0,
                Ib=k / math.sqrt(ts),
                formula=("IEEE Std 80-2013 Eq. (29)/(32) for 50 kg, "
                         "Eq. (30)/(33) for 70 kg"))


# ---------------------------------------------------------------------------
# 4. Grid geometry
# ---------------------------------------------------------------------------

@dataclass
class GridGeometry:
    Lx: float = 70.0            # grid dimension in x (m)
    Ly: float = 70.0            # grid dimension in y (m)
    D: float = 7.0              # conductor spacing (m)
    h: float = 0.5              # burial depth (m)
    d: float = 0.01             # conductor diameter (m)
    n_rods: int = 0             # number of ground rods
    Lr: float = 0.0             # length of each rod (m)
    d_rod: float = 0.016        # rod diameter (m)
    rods_on_perimeter: bool = True
    shape: str = "rectangular"  # rectangular | L | T | irregular
    Dm: float = 0.0             # max distance between any two grid points (m)
    # True values for a non-rectangular grid (IEEE Std 80-2013 Eq. (91)-(93)
    # and Example B.4).  0 = take them from the bounding rectangle Lx x Ly.
    A_m2: float = 0.0           # enclosed grid area (m²)
    Lp_m: float = 0.0           # peripheral length (m)
    Lc_m: float = 0.0           # total length of horizontal conductor (m)

    # ---- derived ---------------------------------------------------------
    @property
    def A(self) -> float:
        return self.A_m2 if self.A_m2 > 0 else self.Lx * self.Ly

    @property
    def Lp(self) -> float:
        return self.Lp_m if self.Lp_m > 0 else 2.0 * (self.Lx + self.Ly)

    @property
    def Nx(self) -> int:
        """Conductors running in the x direction (parallel to x)."""
        return max(2, int(round(self.Ly / self.D)) + 1)

    @property
    def Ny(self) -> int:
        return max(2, int(round(self.Lx / self.D)) + 1)

    @property
    def Lc(self) -> float:
        """Total length of buried horizontal conductor (m)."""
        if self.Lc_m > 0:
            return self.Lc_m
        return self.Nx * self.Lx + self.Ny * self.Ly

    @property
    def LR(self) -> float:
        return self.n_rods * self.Lr

    @property
    def LT(self) -> float:
        return self.Lc + self.LR

    @property
    def Dmax(self) -> float:
        return self.Dm if self.Dm > 0 else math.hypot(self.Lx, self.Ly)

    def to_dict(self) -> dict:
        d = asdict(self)
        d.update(A=self.A, Lp=self.Lp, Nx=self.Nx, Ny=self.Ny,
                 Lc=self.Lc, LR=self.LR, LT=self.LT, Dmax=self.Dmax)
        return d

    # ---- plan layout (drawing only: the equations use A, Lp and Lc) -------
    def _lines(self):
        ny, nx = self.Ny, self.Nx
        xs = [self.Lx * j / (ny - 1) if ny > 1 else 0.0 for j in range(ny)]
        ys = [self.Ly * i / (nx - 1) if nx > 1 else 0.0 for i in range(nx)]
        return xs, ys

    @staticmethod
    def _outline_of(shape, Lx, Ly, a, b):
        if shape == "l":          # notch a x b removed from the top-right corner
            return [(0.0, 0.0), (Lx, 0.0), (Lx, Ly - b), (Lx - a, Ly - b), (Lx - a, Ly), (0.0, Ly)]
        if shape == "t":          # notches a x b removed from both bottom corners
            return [(a, 0.0), (Lx - a, 0.0), (Lx - a, b), (Lx, b), (Lx, Ly), (0.0, Ly), (0.0, b), (a, b)]
        return [(0.0, 0.0), (Lx, 0.0), (Lx, Ly), (0.0, Ly)]

    @staticmethod
    def _clip(poly, xs, ys, Lx, Ly):
        """Grid lines clipped to an orthogonal outline.  A line lying on the
        boundary is kept wherever either side of it is inside."""
        def inside(px, py):
            c = False
            n = len(poly)
            for i in range(n):
                (x1, y1), (x2, y2) = poly[i], poly[(i + 1) % n]
                if (y1 > py) != (y2 > py) and px < x1 + (py - y1) * (x2 - x1) / (y2 - y1):
                    c = not c
            return c

        def runs(fixed, cuts, along, vertical):
            out, start = [], None
            for u0, u1 in zip(cuts, cuts[1:]):
                um = (u0 + u1) / 2
                e = 1e-6 * max(Lx, Ly)
                pts = [(fixed - e, um), (fixed + e, um)] if vertical else [(um, fixed - e), (um, fixed + e)]
                ok = any(inside(*q) for q in pts)
                if ok and start is None:
                    start = u0
                if not ok and start is not None:
                    out.append((start, u0)); start = None
            if start is not None:
                out.append((start, cuts[-1]))
            return out

        segs = []
        for x in xs:
            for y0, y1 in runs(x, ys, "y", True):
                segs.append(((x, y0), (x, y1)))
        for y in ys:
            for x0, x1 in runs(y, xs, "x", False):
                segs.append(((x0, y), (x1, y)))
        return segs

    def notch(self):
        """Size of the corner notch(es) of an L- or T-shaped grid, chosen on
        the conductor lines so that the outline reproduces the entered area A
        and conductor length L_C as closely as possible (IEEE 80 Example B.4:
        70 m x 105 m, A = 4900 m2, L_C = 1575 m gives a 35 m x 70 m notch).
        Returns (a, b, area, Lc) or None for a rectangular grid."""
        shape = (self.shape or "rectangular").lower()
        if shape not in ("l", "t") or not self.A_m2 or self.A_m2 >= self.Lx * self.Ly - 1e-9:
            return None
        xs, ys = self._lines()
        R = self.Lx * self.Ly - self.A_m2
        best = None
        if shape == "l":
            cand_a = [self.Lx - x for x in xs[1:-1]]
        else:
            cand_a = [x for x in xs[1:-1] if 2 * x < self.Lx - 1e-9
                      and any(abs((self.Lx - x) - xx) < 1e-6 for xx in xs)]
        cand_b = [self.Ly - y for y in ys[1:-1]] if shape == "l" else list(ys[1:-1])
        for a in cand_a:
            for b in cand_b:
                poly = self._outline_of(shape, self.Lx, self.Ly, a, b)
                area = self.Lx * self.Ly - (a * b if shape == "l" else 2 * a * b)
                segs = self._clip(poly, xs, ys, self.Lx, self.Ly)
                Lc = sum(abs(p2[0] - p1[0]) + abs(p2[1] - p1[1]) for p1, p2 in segs)
                score = abs(area - self.A_m2) / self.A_m2
                if self.Lc_m:
                    score += abs(Lc - self.Lc_m) / self.Lc_m
                if best is None or score < best[0] - 1e-12:
                    best = (score, a, b, area, Lc)
        return None if best is None else best[1:]

    def outline(self):
        n = self.notch()
        shape = (self.shape or "rectangular").lower()
        if n is None:
            return self._outline_of("rect", self.Lx, self.Ly, 0, 0)
        return self._outline_of(shape, self.Lx, self.Ly, n[0], n[1])

    def conductor_paths(self):
        """Return the grid conductor segments as ((x1,y1),(x2,y2)) pairs.
        L- and T-shaped grids are clipped to the outline found by notch()."""
        xs, ys = self._lines()
        if self.notch() is not None:
            return self._clip(self.outline(), xs, ys, self.Lx, self.Ly)
        segs = []
        for x in xs:
            segs.append(((x, 0.0), (x, self.Ly)))
        for y in ys:
            segs.append(((0.0, y), (self.Lx, y)))
        return segs

    def _rods_on_outline(self, poly):
        """Rods at every vertex first, then spread over the edges in
        proportion to their length (IEEE 80 Figure B.4)."""
        n = self.n_rods
        pts = [tuple(p) for p in poly][:n]
        m = n - len(pts)
        if m <= 0:
            return pts
        edges = [(poly[i], poly[(i + 1) % len(poly)]) for i in range(len(poly))]
        lens = [math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in edges]
        raw = [m * L / sum(lens) for L in lens]
        k = [int(math.floor(r)) for r in raw]
        for i in sorted(range(len(k)), key=lambda i: raw[i] - k[i], reverse=True)[:m - sum(k)]:
            k[i] += 1
        for (a, b), ki in zip(edges, k):
            for j in range(1, ki + 1):
                t = j / (ki + 1)
                pts.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
        return pts

    def rod_positions(self):
        """Ground-rod (x, y) positions: corners first, then around perimeter."""
        n = self.n_rods
        if n <= 0:
            return []
        if self.rods_on_perimeter and self.notch() is not None:
            return self._rods_on_outline(self.outline())
        if not self.rods_on_perimeter:
            # distribute over the whole area
            pts, k = [], max(1, int(math.ceil(math.sqrt(n))))
            for i in range(k):
                for j in range(k):
                    if len(pts) < n:
                        pts.append((self.Lx * (i + 0.5) / k,
                                    self.Ly * (j + 0.5) / k))
            return pts
        # Corners first (IEEE 80 Eq. (96) and K_ii = 1 assume corner rods),
        # then the rest shared among the four sides in proportion to their
        # length and spaced evenly along each.  Up to 1.3.4 the rods were
        # spaced by arc length from (0, 0), which could leave every corner
        # bare (e.g. 38 rods on a 63 x 84 m grid).
        Lx, Ly = self.Lx, self.Ly
        corners = [(0.0, 0.0), (Lx, Ly), (Lx, 0.0), (0.0, Ly)]
        if n <= 4:
            return corners[:n]
        m = n - 4
        sides = [Lx, Ly, Lx, Ly]
        tot = sum(sides)
        raw = [m * L / tot for L in sides]
        k = [int(math.floor(r)) for r in raw]
        for i in sorted(range(4), key=lambda i: raw[i] - k[i], reverse=True)[:m - sum(k)]:
            k[i] += 1
        pts = list(corners)
        for j in range(1, k[0] + 1):
            pts.append((Lx * j / (k[0] + 1), 0.0))
        for j in range(1, k[1] + 1):
            pts.append((Lx, Ly * j / (k[1] + 1)))
        for j in range(1, k[2] + 1):
            pts.append((Lx - Lx * j / (k[2] + 1), Ly))
        for j in range(1, k[3] + 1):
            pts.append((0.0, Ly - Ly * j / (k[3] + 1)))
        return pts


# ---------------------------------------------------------------------------
# 5. Grid resistance
# ---------------------------------------------------------------------------

def sverak_resistance(rho: float, A: float, LT: float, h: float) -> dict:
    """IEEE Std 80-2013 Eq. (57) -- Sverak.

        R_g = rho [ 1/L_T + 1/sqrt(20A) ( 1 + 1/(1 + h sqrt(20/A)) ) ]
    """
    Rg = rho * (1.0 / LT + 1.0 / math.sqrt(20.0 * A)
                * (1.0 + 1.0 / (1.0 + h * math.sqrt(20.0 / A))))
    return dict(Rg=Rg, method="Sverak", formula="IEEE Std 80-2013 Eq. (57)")


def _schwarz_k(Lx: float, Ly: float, h: float, A: float):
    """k1, k2 from IEEE Std 80-2013 Figure 24, linear fits, linear in depth.

    x = length-to-width ratio.  Curve A (h = 0):         k1 = -0.04x + 1.41,
                                                        k2 = +0.15x + 5.50
                                Curve B (h = sqrt(A)/10): k1 = -0.05x + 1.20,
                                                        k2 = +0.10x + 4.68
                                Curve C (h = sqrt(A)/6):  k1 = -0.05x + 1.13,
                                                        k2 = -0.05x + 4.40
    Version 1.3.1 and earlier had k2 of curve A as -0.15x + 5.50; the slope
    is positive in the standard (IEEE 80-2013 Fig. 24, IEEE 80-1986 Fig. 18).
    The printed fit of k2 curve C (-0.05x) disagrees with the plotted curve,
    which rises from about 4.45 to 4.6 (+0.05x); the printed fit is used as
    the conservative reading.  Curves B and C are drawn only up to x = 4.  For a square
    grid near the surface that put k2 0.30 low and R1 about 0.8 % high.
    """
    ratio = max(Lx, Ly) / max(min(Lx, Ly), 1e-9)
    sqrtA = math.sqrt(A)
    tables = [
        (0.0,          (-0.04 * ratio + 1.41,  0.15 * ratio + 5.50)),
        (sqrtA / 10.0, (-0.05 * ratio + 1.20,  0.10 * ratio + 4.68)),
        (sqrtA / 6.0,  (-0.05 * ratio + 1.13, -0.05 * ratio + 4.40)),
    ]
    if h <= tables[0][0]:
        return tables[0][1]
    if h >= tables[-1][0]:
        return tables[-1][1]
    for (d0, v0), (d1, v1) in zip(tables[:-1], tables[1:]):
        if d0 <= h <= d1:
            f = (h - d0) / max(d1 - d0, 1e-12)
            return (v0[0] + f * (v1[0] - v0[0]), v0[1] + f * (v1[1] - v0[1]))
    return tables[-1][1]


def schwarz_resistance(rho: float, g: GridGeometry) -> dict:
    """IEEE Std 80-2013 Eq. (58)–(61) -- Schwarz combined grid + rod bed."""
    A, Lc, Lx, Ly, h = g.A, g.Lc, g.Lx, g.Ly, g.h
    k1, k2 = _schwarz_k(Lx, Ly, h, A)
    sqrtA = math.sqrt(A)
    hp = math.sqrt(g.d * h) if h > 0 else 0.5 * g.d          # h'
    R1 = rho / (math.pi * Lc) * (math.log(2.0 * Lc / hp)
                                 + k1 * Lc / sqrtA - k2)

    if g.n_rods > 0 and g.Lr > 0:
        nR, Lr, dR = g.n_rods, g.Lr, g.d_rod
        R2 = rho / (2.0 * math.pi * nR * Lr) * (
            math.log(8.0 * Lr / dR) - 1.0
            + 2.0 * k1 * Lr * (math.sqrt(nR) - 1.0) ** 2 / sqrtA)
        Rm = rho / (math.pi * Lc) * (math.log(2.0 * Lc / Lr)
                                     + k1 * Lc / sqrtA - k2 + 1.0)
        den = R1 + R2 - 2.0 * Rm
        Rg = (R1 * R2 - Rm ** 2) / den if abs(den) > 1e-12 else R1
    else:
        R2 = Rm = float("nan")
        Rg = R1

    return dict(Rg=Rg, R1=R1, R2=R2, Rm=Rm, k1=k1, k2=k2, h_prime=hp,
                method="Schwarz", formula="IEEE Std 80-2013 Eq. (58)–(61)")


def grid_resistance(rho: float, g: GridGeometry, method: str = "auto") -> dict:
    sv = sverak_resistance(rho, g.A, g.LT, g.h)
    try:
        sc = schwarz_resistance(rho, g)
    except (ValueError, ZeroDivisionError):
        sc = dict(Rg=float("nan"), method="Schwarz", formula="not evaluated")
    if method == "sverak":
        chosen = sv
    elif method == "schwarz":
        chosen = sc
    elif (g.n_rods > 0 and g.Lr > 0 and math.isfinite(sc["Rg"])
          and math.isfinite(sc.get("R1", float("nan"))) and sc["R1"] > 0):
        # Automatic, grid with rods.  Version 1.1 switched from Sverak (no
        # rods) to Schwarz (rods); the two formulas differ by about 5 % for
        # the same grid, so adding rods could appear to RAISE R_g (Annex B:
        # 2.776 -> 2.867 ohm).  Keep Sverak's grid value as the baseline and
        # apply the rod benefit Schwarz predicts, R_g / R_1, so the two
        # cases are always compared on the same footing.
        g0 = GridGeometry(**{**asdict(g), "n_rods": 0, "Lr": 0.0})
        base = sverak_resistance(rho, g0.A, g0.LT, g0.h)["Rg"]
        factor = min(1.0, sc["Rg"] / sc["R1"])
        chosen = dict(Rg=base * factor,
                      method="Sverak × Schwarz rod factor",
                      base=base, rod_factor=factor)
    else:
        chosen = sv
    out = dict(Rg=chosen["Rg"], chosen=chosen["method"],
               sverak=sv, schwarz=sc)
    if "rod_factor" in chosen:
        out.update(sverak_grid_only=chosen["base"], rod_factor=chosen["rod_factor"],
                   note=("Automatic: Sverak's value for the grid conductors "
                         f"({chosen['base']:.4g} Ω) times the rod benefit from "
                         f"Schwarz, R_g/R₁ = {chosen['rod_factor']:.4f}. Both "
                         "closed forms understate the benefit of perimeter "
                         "rods; the numerical solver shows the full effect."))
    return out


# ---------------------------------------------------------------------------
# 7. Mesh and step voltages
# ---------------------------------------------------------------------------

def geometric_factors(g: GridGeometry) -> dict:
    """n = n_a n_b n_c n_d and the K factors, IEEE Std 80-2013 Eq. (86)–(94), (99)."""
    A, Lc, Lp, Lx, Ly, h, d = g.A, g.Lc, g.Lp, g.Lx, g.Ly, g.h, g.d

    # IEEE Std 80-2013 Eq. (90)-(93):
    #   n_b = 1 for square grids
    #   n_c = 1 for square and rectangular grids
    #   n_d = 1 for square, rectangular and L-shaped grids
    shape = (g.shape or "rectangular").lower()
    is_square = abs(Lx - Ly) < 1e-6 and shape in ("square", "rectangular")

    n_a = 2.0 * Lc / Lp
    n_b = 1.0 if is_square else math.sqrt(Lp / (4.0 * math.sqrt(A)))
    n_c = 1.0 if shape in ("square", "rectangular") else (
        (Lx * Ly / A) ** (0.7 * A / (Lx * Ly)) if Lx * Ly > 0 else 1.0)
    n_d = 1.0 if shape in ("square", "rectangular", "l") else (
        g.Dmax / math.sqrt(Lx ** 2 + Ly ** 2))
    n = n_a * n_b * n_c * n_d

    has_rods = g.n_rods > 0 and g.rods_on_perimeter
    Kh = math.sqrt(1.0 + h / 1.0)                    # h0 = 1 m
    Kii = 1.0 if has_rods else 1.0 / (2.0 * n) ** (2.0 / n)

    D = g.D
    Km = (1.0 / (2.0 * math.pi)) * (
        math.log(D ** 2 / (16.0 * h * d)
                 + (D + 2.0 * h) ** 2 / (8.0 * D * d)
                 - h / (4.0 * d))
        + (Kii / Kh) * math.log(8.0 / (math.pi * (2.0 * n - 1.0))))
    Ki = 0.644 + 0.148 * n
    Ks = (1.0 / math.pi) * (1.0 / (2.0 * h) + 1.0 / (D + h)
                            + (1.0 / D) * (1.0 - 0.5 ** (n - 2.0)))

    return dict(n=n, n_a=n_a, n_b=n_b, n_c=n_c, n_d=n_d,
                Km=Km, Ki=Ki, Ks=Ks, Kii=Kii, Kh=Kh, D=D,
                has_perimeter_rods=has_rods,
                formula="IEEE Std 80-2013 Eq. (86)–(94), (99)")


def effective_lengths(g: GridGeometry) -> dict:
    """L_M (mesh) and L_S (step), IEEE Std 80-2013 Eq. (95), (96), (98)."""
    Lc, LR, Lr = g.Lc, g.LR, g.Lr
    if g.n_rods > 0 and g.rods_on_perimeter:
        factor = 1.55 + 1.22 * (Lr / math.sqrt(g.Lx ** 2 + g.Ly ** 2))
        LM = Lc + factor * LR
        note = "Rods in the corners and along the perimeter — Eq. (96)."
    else:
        factor = 1.0
        LM = Lc + LR
        note = "No rods, or rods not on the perimeter — Eq. (95)."
    LS = 0.75 * Lc + 0.85 * LR
    return dict(LM=LM, LS=LS, rod_factor=factor, note=note)


def mesh_step_voltages(rho: float, g: GridGeometry, IG_A: float) -> dict:
    gf = geometric_factors(g)
    el = effective_lengths(g)
    Em = rho * gf["Km"] * gf["Ki"] * IG_A / el["LM"]
    Es = rho * gf["Ks"] * gf["Ki"] * IG_A / el["LS"]
    out = dict(Em=Em, Es=Es, IG_A=IG_A, rho=rho)
    out.update(gf)
    out.update(el)
    out["formula"] = "IEEE Std 80-2013 Eq. (85) E_m = ρ·K_m·K_i·I_G/L_M ; Eq. (97) E_s"
    return out


# ---------------------------------------------------------------------------
# Complete design
# ---------------------------------------------------------------------------

def design(rho: float, g: GridGeometry, IG_kA: float,
           rho_s: float = 3000.0, hs: float = 0.1, ts: float = 0.5,
           body_weight: int = 70, r_method: str = "auto") -> dict:
    tol = tolerable_voltages(rho, rho_s, hs, ts, body_weight)
    res = grid_resistance(rho, g, r_method)
    Rg = res["Rg"]
    IG_A = IG_kA * 1000.0
    GPR = IG_A * Rg
    ms = mesh_step_voltages(rho, g, IG_A)

    gpr_ok = GPR <= tol["E_touch"]
    touch_ok = ms["Em"] <= tol["E_touch"]
    step_ok = ms["Es"] <= tol["E_step"]
    passed = gpr_ok or (touch_ok and step_ok)

    checks = [
        dict(name="GPR vs tolerable touch voltage",
             value=GPR, limit=tol["E_touch"], unit="V", passed=gpr_ok,
             # A screening step, not a criterion: GPR above E_touch only means
             # that E_m and E_s decide (IEEE 80 16.4).  Marked advisory so it
             # cannot turn the verdict banner red for a compliant grid (1.3.4).
             advisory=True,
             note=("GPR is below the tolerable touch voltage — no further "
                   "analysis is required (IEEE 80 §16.4)." if gpr_ok else
                   "GPR exceeds the tolerable touch voltage — mesh and step "
                   "voltages must be checked.")),
        dict(name="Mesh (touch) voltage E_m",
             value=ms["Em"], limit=tol["E_touch"], unit="V", passed=touch_ok,
             margin_pct=(tol["E_touch"] - ms["Em"]) / tol["E_touch"] * 100.0),
        dict(name="Step voltage E_s",
             value=ms["Es"], limit=tol["E_step"], unit="V", passed=step_ok,
             margin_pct=(tol["E_step"] - ms["Es"]) / tol["E_step"] * 100.0),
    ]

    # Informational cross-check against BS EN 50522 / IEC 60479-1 (new in 1.3.0);
    # it never changes the verdict, which remains the IEEE 80 one.
    rho_feet = rho_s if (rho_s and rho_s > 0 and hs and hs > 0) else rho
    has_layer = bool(rho_s and rho_s > 0 and hs and hs > 0)
    xc = standards.touch_cross_check(ts, tol["E_touch"], ms["Em"], body_weight,
                                     rho_s=rho_feet,
                                     Cs=(tol.get("Cs") if has_layer else None))

    # Range of validity of the closed-form K_s (Eq. (99)), IEEE Std 80-2013
    # 16.5.2: 0.25 m < h < 2.5 m.  A warning, never a failure.
    warnings = []
    if not (0.25 <= g.h <= 2.5):
        warnings.append(
            f"Burial depth h = {g.h:g} m is outside 0.25–2.5 m, the range for "
            f"which IEEE Std 80-2013 gives the step factor K_s (Eq. (99)) and "
            f"the mesh-voltage equations; E_m and E_s are extrapolated. Check "
            f"the design with the numerical solver.")
    # Range over which IEEE Std 80-2013 16.7 validated the E_m / E_s equations
    # against computer results (added in 1.3.4, third-edition checks).  Warnings, never failures.
    meshes = max(g.Nx, g.Ny) - 1
    if not (6.25 <= g.A <= 10000.0):
        warnings.append(
            f"Grid area {g.A:g} m² is outside 6.25–10 000 m², the range over "
            f"which IEEE Std 80-2013 §16.7 validated the mesh and step "
            f"equations; confirm E_m and E_s with the numerical solver.")
    if not (2.5 <= g.D <= 22.5):
        warnings.append(
            f"Conductor spacing D = {g.D:g} m is outside 2.5–22.5 m, the mesh "
            f"sizes validated in IEEE Std 80-2013 §16.7; confirm E_m and E_s "
            f"with the numerical solver.")
    if meshes > 40:
        warnings.append(
            f"{meshes} meshes along a side exceeds the 40 validated in IEEE Std "
            f"80-2013 §16.7; confirm E_m and E_s with the numerical solver.")
    if str(getattr(g, "shape", "rectangular")).lower() in ("l", "t"):
        # 1.13.0: say what the closed-form result is for these shapes
        warnings.append(
            f"{str(g.shape).upper()}-shaped grid: the equations take the true area, perimeter "
            "and conductor length through the shape factors of Eq. (89) to (93), but still "
            "assume uniform soil and an even spread of current, so E_m and E_s are "
            "approximations for this outline. Check the layout with the numerical solver, "
            "which takes the real geometry.")
    if str(getattr(g, "shape", "rectangular")).lower() == "irregular":
        warnings.append(
            "IEEE Std 80-2013 §16.7 validated the equations for square, "
            "rectangular, triangular, T- and L-shaped grids with uniform "
            "spacing only; for an irregular outline treat E_m and E_s as a "
            "screening estimate and use the numerical solver.")

    return dict(
        warnings=warnings,
        geometry=g.to_dict(), tolerable=tol, resistance=res, Rg=Rg,
        GPR=GPR, IG_kA=IG_kA, mesh=ms, checks=checks, passed=passed,
        en50522=xc, cross_check=xc["note"],
        summary=dict(Rg=Rg, GPR=GPR, Em=ms["Em"], Es=ms["Es"],
                     E_touch=tol["E_touch"], E_step=tol["E_step"],
                     spacing=g.D, n_rods=g.n_rods, LT=g.LT, area=g.A),
    )


def optimise(rho: float, g: GridGeometry, IG_kA: float,
             rho_s: float = 3000.0, hs: float = 0.1, ts: float = 0.5,
             body_weight: int = 70, D_min: float = 1.5, D_step: float = 0.5,
             allow_rods: bool = True, max_rods: int = 200,
             r_method: str = "auto") -> dict:
    """Reduce conductor spacing (and optionally add rods) until compliant.

    Returns the compliant design plus the full sweep used for plotting.
    """
    from copy import deepcopy

    sweep = []
    best = None
    trial = deepcopy(g)
    D = trial.D
    if D_step <= 0 or D_min <= 0:
        raise ValueError("D_step and D_min must be greater than zero.")
    while D >= D_min - 1e-9:
        trial.D = D
        r = design(rho, trial, IG_kA, rho_s, hs, ts, body_weight, r_method)
        sweep.append(dict(D=D, Em=r["mesh"]["Em"], Es=r["mesh"]["Es"],
                          Rg=r["Rg"], GPR=r["GPR"], LT=trial.LT,
                          passed=r["passed"],
                          E_touch=r["tolerable"]["E_touch"],
                          E_step=r["tolerable"]["E_step"]))
        if r["passed"] and best is None:
            best = dict(result=r, D=D, strategy="spacing reduction")
        D = round(D - D_step, 6)

    rod_sweep = []
    if best is None and allow_rods:
        trial = deepcopy(g)
        if trial.Lr <= 0:
            trial.Lr = 3.0
        trial.rods_on_perimeter = True
        n = max(4, trial.n_rods)
        while n <= max_rods:
            trial.n_rods = n
            r = design(rho, trial, IG_kA, rho_s, hs, ts, body_weight, r_method)
            rod_sweep.append(dict(n_rods=n, Em=r["mesh"]["Em"], Es=r["mesh"]["Es"],
                                  Rg=r["Rg"], GPR=r["GPR"], passed=r["passed"]))
            if r["passed"]:
                best = dict(result=r, D=trial.D, n_rods=n,
                            strategy="ground rods added on the perimeter")
                break
            n += 4

    return dict(found=best is not None, best=best, sweep=sweep,
                rod_sweep=rod_sweep,
                note=("No compliant design was found within the search bounds. "
                      "Consider a larger area, a deeper/thicker surface layer, "
                      "faster clearing time, or soil treatment."
                      if best is None else ""))


def conductor_diameter_from_area(area_mm2: float) -> float:
    """Convenience: conductor diameter in metres from area in mm²."""
    return diameter_from_area(area_mm2) / 1000.0
