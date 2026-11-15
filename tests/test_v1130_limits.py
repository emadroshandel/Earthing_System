"""1.13.0: three more limitations eased — a screening factor for the shield
wires of the faulted line in the induction on a route; a frequency
dependence and permittivity of its own for each soil layer in the lightning
response; and L- and T-shaped grids named as approximations in the IEEE 80
procedure, with the way to the numerical solver."""
import math
import os
import sys
import unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from earthsys import faultcurrent as fc, hf, transfer        # noqa: E402
from earthsys.api import dispatch                            # noqa: E402


# ------------------------------------------------------- screening factor
class TestScreeningFactor(unittest.TestCase):

    def test_definition(self):
        rho, f = 100.0, 50.0
        s = transfer.screening_factor(rho, f, sw_r_km=0.33, sw_gmr=0.004, d_phase_sw=8.0)
        zs = fc.carson_self(0.33, 0.004, rho, f)
        zm = fc.carson_mutual(8.0, rho, f)
        self.assertAlmostEqual(abs(s["k"] - (1 - zm / zs)), 0.0, places=14)
        self.assertAlmostEqual(s["k_abs"], abs(1 - zm / zs), places=14)
        # by hand: z_s = 0.33 + 0.04935 + j0.06283 ln(931.3/0.004), z_m = 0.04935 + j0.06283 ln(931.3/8)
        De = 658.5 * math.sqrt(rho / f)
        zs_h = complex(0.33 + math.pi ** 2 * 1e-4 * f, 4 * math.pi * 1e-4 * f * math.log(De / 0.004))
        zm_h = complex(math.pi ** 2 * 1e-4 * f, 4 * math.pi * 1e-4 * f * math.log(De / 8.0))
        self.assertAlmostEqual(s["k_abs"], abs(1 - zm_h / zs_h), places=12)
        self.assertAlmostEqual(s["k_abs"], 0.672, places=3)

    def test_it_is_the_earth_return_share_of_a_long_shield_wire_ladder(self):
        # an independent solution: the shield-wire ladder of the fault page,
        # 120 km of line with a tower every 300 m, the phase current in every
        # span.  Far from the ends the wire carries -(z_m/z_s) I, so the
        # earth carries k I.
        rho, f, I, span, n = 100.0, 50.0, 1000.0, 0.3, 400
        for kw in (dict(sw_r_km=0.33, sw_gmr=0.004, d_phase_sw=8.0),
                   dict(sw_r_km=3.5, sw_gmr=0.0005, d_phase_sw=6.0),
                   dict(sw_r_km=0.33, sw_gmr=0.004, d_phase_sw=9.0, n_wires=2, d_sw=10.0)):
            zs = fc.bundle_self(kw["sw_r_km"], kw["sw_gmr"], kw.get("n_wires", 1),
                                kw.get("d_sw", 0.0), rho, f)
            zm = fc.carson_mutual(kw["d_phase_sw"], rho, f)
            _, Iw = fc.ladder_nodes([zs * span] * n, [2.0] + [1 / 15.0] * (n - 1) + [2.0],
                                    [-zm * span * I] * n, [0] * (n + 1))
            k = transfer.screening_factor(rho, f, **kw)["k"]
            self.assertAlmostEqual(abs(1 + Iw[n // 2] / I - k), 0.0, places=6)

    def test_typical_values(self):
        k = lambda **kw: transfer.screening_factor(100.0, 50.0, **kw)["k_abs"]     # noqa: E731
        steel = k(sw_r_km=3.5, sw_gmr=0.0005)
        acsr = k(sw_r_km=0.33, sw_gmr=0.004)
        two = k(sw_r_km=0.33, sw_gmr=0.004, n_wires=2, d_sw=10.0)
        self.assertTrue(0.93 < steel < 0.99)               # a steel wire screens little
        self.assertTrue(0.60 < acsr < 0.75)
        self.assertLess(two, acsr)                          # two wires screen more
        self.assertLess(two, 1.0)
        # a better conductor screens more; a wire nearer the phase screens more
        self.assertLess(k(sw_r_km=0.1, sw_gmr=0.006), acsr)
        self.assertLess(k(sw_r_km=0.33, sw_gmr=0.004, d_phase_sw=4.0), acsr)
        # higher soil resistivity: deeper earth return, more current in the wire
        self.assertLess(transfer.screening_factor(1000.0, 50.0)["k_abs"], acsr)

    def test_inputs_are_checked(self):
        for kw in (dict(sw_r_km=0), dict(sw_gmr=-1), dict(d_phase_sw=0), dict(n_wires=3),
                   dict(n_wires=2, d_sw=0)):
            with self.assertRaises(ValueError, msg=str(kw)):
                transfer.screening_factor(100.0, 50.0, **kw)
        with self.assertRaises(ValueError):
            transfer.screening_factor(-5.0, 50.0)

    def test_on_the_transfer_page(self):
        base = dict(rho1=100, IG=1000, segment_length=3,
                    items=[dict(kind="grid", Lx=30, Ly=30, D=10, depth=0.5, radius=0.005)])
        route = dict(start=[30, 15], direction=[1, 0], length=1500, radius=0.1, kind="coated",
                     coating_res=1e5, metal="steel", wall=0.006, depth=1.0, coupled=False)
        ind = dict(I_A=2000, d=30, s_from=200, s_to=1200)
        plain = dispatch("/api/transfer", dict(base, route=dict(route, induced=ind)))
        scr = dispatch("/api/transfer", dict(base, route=dict(route, induced=dict(
            ind, screen=dict(n_wires=1, sw_r_km=0.33, sw_gmr=0.004, d_phase_sw=8.0)))))
        k = transfer.screening_factor(100.0, 50.0)["k_abs"]
        s = scr["induced"]["screening"]
        self.assertAlmostEqual(s["k_abs"], k)
        self.assertAlmostEqual(s["I_earth"], 2000 * k)
        self.assertEqual(s["I_line"], 2000.0)
        self.assertNotIn("screening", plain["induced"])
        # the induced part is linear in the inducing current
        self.assertAlmostEqual(scr["induced"]["emf_total"] / plain["induced"]["emf_total"], k, places=9)
        self.assertAlmostEqual(scr["induced"]["touch_induced_max"]
                               / plain["induced"]["touch_induced_max"], k, places=6)
        # the same as entering the earth-return current by hand
        hand = dispatch("/api/transfer", dict(base, route=dict(route, induced=dict(ind, I_A=2000 * k))))
        self.assertAlmostEqual(hand["touch_max"], scr["touch_max"], places=6)
        # and with the coupled model, and a line of any shape
        c = dispatch("/api/transfer", dict(base, route=dict(route, coupled=True, induced=dict(
            I_A=2000, line_path=[[30, 45], [1530, 45]], screen=dict(n_wires=2, d_sw=10)))))
        self.assertLess(c["induced"]["screening"]["k_abs"], k)
        with self.assertRaises(ValueError):
            dispatch("/api/transfer", dict(base, route=dict(route, induced=dict(
                ind, screen=dict(n_wires=1, sw_r_km="thin")))))


# ---------------------------------------------------- soil layers, lightning
ROD = [dict(kind="rod", x=0, y=0, top_depth=0.5, length=6, radius=0.008)]


def _z(**kw):
    kw.setdefault("f_max", 5e6)
    return np.array(hf.analyse(ROD, 1000.0, n_f=10, max_segments=150, **kw)["absZ"])


class TestSoilPerLayer(unittest.TestCase):
    L2 = dict(rho=[200.0], h=[3.0])

    def test_one_value_or_one_per_layer_is_the_same_soil(self):
        a = _z(layers=self.L2, soil_model="alipio_visacro", level="mean")
        b = _z(layers=self.L2, soil_model=["alipio_visacro"] * 2, level=["mean"] * 2, eps_r=[10, 10])
        self.assertEqual(a.tolist(), b.tolist())
        s = hf.LayeredSoil([1000, 200], [3.0], 10.0, "constant")
        t = hf.LayeredSoil([1000, 200], [3.0], [10.0, 10.0], ["constant", "constant"])
        for f in (50.0, 1e4, 1e6):
            self.assertEqual(s.kappas(f).tolist(), t.kappas(f).tolist())
        self.assertTrue(s.uniform_behaviour and t.uniform_behaviour)

    def test_each_layer_follows_its_own_setting(self):
        s = hf.LayeredSoil([1000, 200, 50], [3.0, 5.0], [10, 30, 80],
                           ["alipio_visacro", "constant", "alipio_visacro"],
                           ["mean", "mean", "conservative"])
        f = 1e6
        k = s.kappas(f)
        self.assertEqual(k[0], hf.Soil(1000, 10, "alipio_visacro", "mean").kappa(f))
        self.assertEqual(k[1], complex(1 / 200.0, 2 * math.pi * f * 30 * hf.EPS0))
        self.assertEqual(k[2], hf.Soil(50, 80, "alipio_visacro", "conservative").kappa(f))
        self.assertFalse(s.uniform_behaviour)
        d = s.describe()
        self.assertIn("ε_r = 30, constant with frequency", d)
        self.assertIn("Alipio–Visacro, conservative", d)
        with self.assertRaises(ValueError):
            hf.LayeredSoil([1000, 200], [3.0], [10, 20, 30])
        with self.assertRaises(ValueError):
            hf.LayeredSoil([1000, 200], [3.0], 10, ["constant"])

    def test_a_layer_far_below_does_not_matter(self):
        deep = dict(rho=[200.0], h=[2000.0])
        mixed = _z(layers=deep, soil_model=["alipio_visacro", "constant"], eps_r=[10, 60])
        same = _z(layers=deep, soil_model="alipio_visacro")
        self.assertLess(np.abs(mixed / same - 1).max(), 0.005)

    def test_a_mixed_soil_is_its_own_case(self):
        av = _z(layers=self.L2, soil_model="alipio_visacro")
        const = _z(layers=self.L2, soil_model="constant")
        mixed = _z(layers=self.L2, soil_model=["alipio_visacro", "constant"])
        other = _z(layers=self.L2, soil_model=["constant", "alipio_visacro"])
        # at low frequency all are the d.c. resistance of the same layers
        for z in (av, mixed, other):
            self.assertLess(abs(z[0] / const[0] - 1), 0.01)
        # at the highest frequency each differs from the two uniform choices
        # and from the other way round
        for z in (mixed, other):
            self.assertGreater(abs(z[-1] / av[-1] - 1), 0.02)
            self.assertGreater(abs(z[-1] / const[-1] - 1), 0.02)
        self.assertGreater(abs(mixed[-1] / other[-1] - 1), 0.02)
        # the permittivity of a constant layer is used, that of a
        # frequency-dependent layer is not
        e30 = _z(layers=self.L2, soil_model=["alipio_visacro", "constant"], eps_r=[10, 30])
        self.assertGreater(abs(e30[-1] / mixed[-1] - 1), 0.02)
        e_top = _z(layers=self.L2, soil_model=["alipio_visacro", "constant"], eps_r=[40, 10])
        self.assertEqual(e_top.tolist(), mixed.tolist())

    def test_api(self):
        b = dict(items=ROD, rho0=1000, layers=dict(rho=[200], h=[3]), soil_model="alipio_visacro",
                 level="mean", f_max=5e6, n_f=10, max_segments=150)
        r0 = dispatch("/api/hf", b)
        r1 = dispatch("/api/hf", dict(b, layer_soil=[None, dict(soil_model="constant", eps_r=30)]))
        self.assertIn("ε_r = 30, constant with frequency", r1["soil"])
        self.assertGreater(r1["absZ"][-1], r0["absZ"][-1])
        # nothing given, or the same as for all: the result of before
        for same in ([None, None], [dict(level="mean")], [dict(), dict(soil_model="alipio_visacro")], []):
            self.assertEqual(dispatch("/api/hf", dict(b, layer_soil=same))["absZ"], r0["absZ"])
        # ignored in a uniform soil
        u = {k: v for k, v in b.items() if k != "layers"}
        self.assertEqual(dispatch("/api/hf", dict(u, layer_soil=[dict(soil_model="constant")]))["absZ"],
                         dispatch("/api/hf", u)["absZ"])
        for bad in ([dict(eps_r=500)], [None, dict(soil_model="clay")], [dict(level="worst")]):
            with self.assertRaises(ValueError):
                dispatch("/api/hf", dict(b, layer_soil=bad))


# ------------------------------------------------------ IEEE 80, L and T
GRID = dict(rho=400.0, rho_s=2500.0, hs=0.102, IG_kA=1.908, tf=0.5, ts=0.5, weight=70,
            Lx=70.0, Ly=105.0, D=7.0, h=0.5, d=0.01, n_rods=24, Lr=7.5, A_m2=4900.0,
            Lp_m=350.0, Lc_m=1575.0, r_method="sverak")


class TestShapedGridWarning(unittest.TestCase):

    def test_l_and_t_are_named_as_approximations(self):
        for shape in ("L", "T"):
            d = dispatch("/api/ieee80/design", dict(GRID, shape=shape))
            w = [x for x in d["warnings"] if "numerical solver" in x and "-shaped grid" in x]
            self.assertEqual(len(w), 1, shape)
            self.assertIn(f"{shape}-shaped grid", w[0])
            self.assertEqual(d["geometry"]["shape"], shape)

    def test_a_rectangle_is_not(self):
        d = dispatch("/api/ieee80/design", dict(GRID, shape="rectangular", A_m2=None, Lp_m=None,
                                                Lc_m=None, Ly=70.0))
        self.assertFalse([x for x in d["warnings"] if "-shaped grid" in x])

    def test_the_results_themselves_are_untouched(self):
        d = dispatch("/api/ieee80/design", dict(GRID, shape="L"))
        # IEEE Std 80-2013 Annex B.4 (L-shaped grid): R_g = 2.74 Ω, E_m = 761.1 V
        self.assertAlmostEqual(d["Rg"], 2.74, delta=0.01 * 2.74)
        self.assertAlmostEqual(d["mesh"]["Em"], 761.1, delta=0.01 * 761.1)


if __name__ == "__main__":
    unittest.main()
