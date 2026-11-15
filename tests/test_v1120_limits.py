"""1.12.0: four limitations removed — the gD, gN and gK fuse classes of
IEC 60269-2 and fuse system D of IEC 60269-3; footnote g of Table E.3 of
IEC 62305-2:2024; depths, ellipses and splines from a DXF drawing; plates
with a stepped outline."""
import math
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from earthsys import bem, dxfimport, fuses, iec60364, risk     # noqa: E402
from earthsys.api import dispatch                               # noqa: E402


# ------------------------------------------------------------------- fuses
class TestFuseClasses(unittest.TestCase):

    def test_table_802_gd_and_gn(self):
        # IEC 60269-2:2013+A1:2016 Table 802, multiples of In:
        #            I_min(10 s)  I_max(5 s)  I_min(0.1 s)  I_max(0.1 s)
        rows = (("class_gD", 15, (5.0, 8.0, 8.5, 13.0)), ("class_gD", 600, (5.0, 8.0, 8.5, 13.0)),
                ("class_gN", 15, (2.0, 3.5, 4.7, 7.5)), ("class_gN", 60, (2.0, 3.5, 4.7, 7.5)),
                ("class_gN", 70, (2.5, 4.5, 5.8, 9.0)), ("class_gN", 600, (2.5, 4.5, 5.8, 9.0)),
                ("class_gN", 700, (3.5, 6.0, 9.0, 13.0)), ("class_gN", 6000, (3.5, 6.0, 9.0, 13.0)))
        for system, In, m in rows:
            g = fuses.gates(In, system)
            got = (g["I_min_10s"], g["I_max_5s"], g["I_min_01s"], g["I_max_01s"])
            for a, b in zip(got, m):
                self.assertAlmostEqual(a, b * In, places=9, msg=(system, In))
        self.assertEqual(fuses.gates(17.5, "class_gD")["I_max_5s"], 140.0)

    def test_table_801_conventional_currents(self):
        for In, h, kf in ((15, 1, 1.35), (60, 1, 1.35), (70, 2, 1.35), (600, 2, 1.35),
                          (700, 4, 1.50), (6000, 4, 1.50)):
            g = fuses.gates(In, "class_gN")
            self.assertAlmostEqual(g["I_nf"], 1.1 * In)
            self.assertAlmostEqual(g["I_f"], kf * In)
            self.assertEqual(g["t_conventional"], h * 3600.0)

    def test_table_803_i2t(self):
        for In, lo, hi in ((15, 0.17e3, 0.49e3), (17.5, 0.24e3, 0.70e3), (60, 3.5e3, 10e3),
                           (600, 410e3, 1200e3), (700, 730e3, 2000e3), (6000, 50000e3, 150000e3)):
            self.assertEqual(fuses.gates(In, "class_gN")["I2t_001s"], (lo, hi))
        self.assertEqual(len(fuses.I2T_SYSTEM_H), 36)

    def test_class_cc_tables_1001_to_1003(self):
        g = fuses.gates(30, "CC_gD")
        self.assertEqual((g["I_min_10s"], g["I_max_5s"], g["I_min_01s"], g["I_max_01s"]),
                         (60.0, 150.0, 150.0, 270.0))
        g = fuses.gates(1, "CC_gN")
        self.assertEqual((g["I_min_10s"], g["I_max_5s"], g["I_min_01s"], g["I_max_01s"]),
                         (1.5, 3.0, 2.0, 6.5))
        self.assertEqual((g["I_nf"], g["I_f"], g["t_conventional"]), (1.1, 1.35, 3600.0))
        self.assertEqual(g["I2t_001s"], (1.2, 2.8))
        self.assertEqual(fuses.gates(30, "CC_gN")["I2t_001s"], (700.0, 2100.0))
        self.assertEqual(fuses.ratings("CC_gD"), [1, 2, 3, 4, 5, 6, 7, 9, 10, 12, 15, 17.5, 20, 25, 30])

    def test_gk_tables_1102_1103_1105(self):
        table = {1250: (5300, 9600, 13000, 21800), 1600: (6800, 12600, 17000, 28000),
                 2000: (8700, 16100, 21800, 35400), 2500: (11100, 20500, 28000, 44600),
                 3200: (14300, 26500, 35400, 56500), 4000: (18500, 34400, 44600, 72200),
                 4800: (23000, 42500, 56500, 87000)}
        self.assertEqual(fuses.ratings("gK"), sorted(table))
        for In, row in table.items():
            g = fuses.gates(In, "gK")
            self.assertEqual((g["I_min_10s"], g["I_max_5s"], g["I_min_01s"], g["I_max_01s"]),
                             tuple(float(v) for v in row))
            self.assertEqual((g["I_nf"], g["I_f"], g["t_conventional"]),
                             (1.25 * In, 1.6 * In, 4 * 3600.0))
        self.assertEqual(fuses.gates(1250, "gK")["I2t_001s"], (2700e3, 7900e3))
        self.assertEqual(fuses.gates(4800, "gK")["I2t_001s"], (66000e3, 185000e3))

    def test_every_band_is_a_curve_and_the_limits_do_not_cross(self):
        for system in fuses.CLASSES:
            self.assertTrue(fuses.ratings(system))
            for r in fuses.ratings(system):
                b = fuses.band(r, "gG", system)
                fuses._check_curve(b["upper"])
                fuses._check_curve(b["lower"])
                self.assertEqual(b["kind"], fuses.klass(system))
                for t in (10.0, 5.0, 1.0, 0.4, 0.1, 0.01):
                    self.assertGreater(fuses.current_at(b["upper"], t)[0],
                                       fuses.current_at(b["lower"], t)[0], (system, r, t))

    def test_operating_current_and_basis(self):
        r = fuses.operating_current(5.0, rating=100, system="class_gD")
        self.assertAlmostEqual(r["Ia"], 800.0)
        r = fuses.operating_current(0.1, rating=100, system="class_gN")
        self.assertAlmostEqual(r["Ia"], 900.0)
        self.assertIn("gN fuse 100 A", r["basis"])
        self.assertIn("Table 802", r["basis"])
        # a time-delay fuse needs more current than a non-time-delay one
        self.assertGreater(fuses.operating_current(0.4, rating=100, system="class_gD")["Ia"],
                           fuses.operating_current(0.4, rating=100, system="class_gN")["Ia"])
        d = iec60364.device_Ia("fuse_iec", 2000, 5.0, device=dict(system="gK"))
        self.assertEqual((d["Ia"], d["fuse_kind"]), (16100.0, "gK"))

    def test_ratings_outside_a_class_are_refused(self):
        for system, In in (("class_gD", 10), ("class_gD", 700), ("class_gN", 10), ("class_gN", 7000),
                           ("CC_gD", 35), ("CC_gN", 0.5), ("gK", 1000), ("gK", 1300)):
            with self.assertRaises(ValueError, msg=(system, In)):
                fuses.gates(In, system)
        with self.assertRaises(ValueError):
            fuses.band(100, "gM", "class_gD")
        with self.assertRaises(ValueError):
            fuses.band(2000, "aM", "gK")

    def test_system_d_is_the_italian_system_and_system_c_has_no_small_gates(self):
        # IEC 60269-3:2010+A1:2013: Table 406 stands under fuse system D
        for In, row in ((2, (3.7, 8.5, 6.0, 23.0)), (4, (8.0, 18.0, 14.0, 45.0)),
                        (6, (12.0, 26.0, 28.0, 75.0)), (10, (22.0, 38.0, 50.0, 85.0))):
            g = fuses.gates(In, "IT_cylindrical")
            self.assertEqual((g["I_min_10s"], g["I_max_5s"], g["I_min_01s"], g["I_max_01s"]), row)
            self.assertEqual(g["source"], "IEC 60269-3 Table 406")
        # Table 405: I_f = 2.1 In up to 4 A, 1.9 In for 6 and 10 A
        self.assertAlmostEqual(fuses.gates(4, "IT_cylindrical")["I_f"], 8.4)
        self.assertAlmostEqual(fuses.gates(10, "IT_cylindrical")["I_f"], 19.0)
        self.assertEqual(fuses.ratings("BS_cylindrical"), [16, 20, 25, 32, 35, 40, 50, 63, 80, 100])
        self.assertEqual(fuses.gates(32, "BS_cylindrical")["I_max_5s"], 150.0)
        with self.assertRaises(ValueError) as cm:
            fuses.gates(10, "BS_cylindrical")
        self.assertIn("BS 7671", str(cm.exception))
        with self.assertRaises(ValueError):
            fuses.gates(125, "BS_cylindrical")

    def test_meta_lists_the_classes(self):
        fs = dispatch("/api/meta", {})["fuse_systems"]
        self.assertEqual(fs["class_gD"]["klass"], "gD")
        self.assertEqual(fs["general"]["klass"], "gG")
        self.assertIn(17.5, fs["CC_gN"]["ratings"])
        f = dispatch("/api/fuse", dict(kind="gG", rating=200, system="class_gN", I=2000))
        self.assertEqual(f["band"]["kind"], "gN")
        self.assertIsNotNone(f["at_current"]["t"])


# -------------------------------------------------------------------- risk
BASE = dict(NG=4, k=2, L=40, W=20, H=15, location="isolated", environment="rural",
            lines=[dict(name="Power", kind="power", sections=[dict(length=1000, install="aerial",
                                                                   type="lv")],
                        shielding="aerial_unshielded", Uw=2.5)])
ZONE = dict(name="Plant", tz=3000, te=8760, fire_risk="explosion_2_22", loss="very_high",
            systems=[dict(line="Power", ks3="same_conduit_01")])


class TestTwsInsideTheFence(unittest.TestCase):

    def test_the_factor(self):
        f = risk.tws_fence_factor
        self.assertEqual(f("off", 0.2, False), 1.0)
        self.assertEqual(f(None, 0.2, False), 1.0)
        self.assertAlmostEqual(f("ptws", 0.2, False), 0.2)
        self.assertAlmostEqual(f("printed", 0.2, False), 0.8)
        self.assertAlmostEqual(f(True, 0.2, False), 0.2)
        # only inside the site fence, and only with a TWS
        self.assertEqual(f("ptws", 0.2, True), 1.0)
        self.assertEqual(f("printed", 0.2, True), 1.0)
        self.assertEqual(f("ptws", 1.0, False), 1.0)
        self.assertEqual(f("printed", 1.0, False), 1.0)      # not zero: there is no TWS
        with self.assertRaises(ValueError):
            f("sometimes", 0.2, False)
        with self.assertRaises(ValueError):
            f("ptws", 1.2, False)

    def test_only_the_l1_losses_inside_the_fence_change(self):
        s = risk.surroundings_losses
        sur = dict(scenario="explosion", spreading=False, internal=True)
        a = s(sur)
        self.assertEqual((a["LF1E"], a["LO1E"], a["LF2E"], a["LO2E"]), (0.25, 0.025, 0.5, 0.05))
        b = s(dict(sur, tws="ptws"), 0.1)
        self.assertAlmostEqual(b["LF1E"], 0.025)
        self.assertAlmostEqual(b["LO1E"], 0.0025)
        self.assertEqual((b["LF2E"], b["LO2E"]), (0.5, 0.05))          # Table E.4 has no footnote g
        self.assertEqual((b["tws"], b["tws_factor"]), ("ptws", 0.1))
        c = s(dict(sur, tws="printed"), 0.1)
        self.assertAlmostEqual(c["LF1E"], 0.225)
        self.assertEqual(s(dict(sur, tws="ptws", spreading=True), 0.1)["LF1E"], 0.5)
        self.assertEqual(s(dict(sur, tws="ptws"))["LF1E"], 0.25)       # P_TWS = 1

    def test_in_the_assessment(self):
        def run(tws, ptws, spreading=False):
            sur = dict(scenario="explosion", spreading=spreading, area="residences", tws=tws)
            return risk.assess(dict(BASE, ptws=ptws, zones=[dict(ZONE, surroundings=sur)]))["zones"][0]
        off, on, printed = run("off", 0.1), run("ptws", 0.1), run("printed", 0.1)
        c0, c1, c2 = off["components"], on["components"], printed["components"]
        self.assertAlmostEqual(c1["RB1E"], 0.1 * c0["RB1E"], delta=1e-15)
        self.assertAlmostEqual(c2["RB1E"], 0.9 * c0["RB1E"], delta=1e-15)
        self.assertEqual(c1["RB2E"], c0["RB2E"])
        self.assertAlmostEqual(c1["RV1E"], 0.1 * c0["RV1E"], delta=1e-15)
        for k in c0:                                 # nothing outside Annex E moves
            if not k.endswith("1E"):
                self.assertEqual(c1[k], c0[k], k)
        self.assertLess(on["R"], off["R"])
        # the default is unchanged from 1.11, and so is a site without a TWS
        self.assertEqual(run(None, 0.1)["R"], off["R"])
        self.assertEqual(run("ptws", 1.0)["R"], run("off", 1.0)["R"])
        self.assertEqual(run("ptws", 0.1, True)["R"], run("off", 0.1, True)["R"])

    def test_api_and_report_row(self):
        from earthsys import report
        z = dict(ZONE, surroundings=dict(scenario="toxic", spreading=False, tws="ptws"))
        d = dispatch("/api/risk", dict(BASE, ptws=0.2, zones=[z]))
        self.assertAlmostEqual(d["unprotected"]["zones"][0]["surroundings"]["tws_factor"], 0.2)
        with self.assertRaises(ValueError):
            dispatch("/api/risk", dict(BASE, ptws=0.2, zones=[dict(
                ZONE, surroundings=dict(scenario="toxic", tws="maybe"))]))
        self.assertIn("footnote g", open(report.__file__, encoding="utf-8").read())


# --------------------------------------------------------------------- DXF
def _dxf(ents, units=6):
    out = ["0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", str(units), "0", "ENDSEC",
           "0", "SECTION", "2", "ENTITIES"]
    for e in ents:
        out += [str(x) for x in e]
    return "\n".join(out + ["0", "ENDSEC", "0", "EOF"]) + "\n"


THREE_D = [
    (0, "LINE", 8, "GRID", 10, 0, 20, 0, 30, -0.6, 11, 10, 21, 0, 31, -0.6),
    (0, "LINE", 8, "GRID", 10, 10, 20, 0, 30, -0.6, 11, 10, 21, 10, 31, -1.2),      # sloping
    (0, "LINE", 8, "GRID", 10, 0, 20, 0, 30, -0.6, 11, 0, 21, 0, 31, -3.6),         # vertical
    (0, "LWPOLYLINE", 8, "GRID", 38, -0.8, 90, 3, 70, 0, 10, 0, 20, 10, 10, 10, 20, 10, 10, 5, 20, 15),
    (0, "POINT", 8, "RODS", 10, 10, 20, 10, 30, -1.0),
    (0, "LINE", 8, "GRID", 10, 20, 20, 0, 30, 0, 11, 25, 21, 0, 31, 0),             # drawn flat
]
MAP = {"GRID": "conductor", "RODS": "rod"}


class TestDxfDepth(unittest.TestCase):

    def test_inspect_reports_the_levels(self):
        i = dxfimport.inspect(_dxf(THREE_D))
        self.assertTrue(i["has_z"])
        self.assertEqual((i["layers"]["GRID"]["zmin"], i["layers"]["GRID"]["zmax"]), (-3.6, 0.0))
        self.assertEqual(i["layers"]["RODS"]["zmin"], -1.0)
        flat = dxfimport.inspect(_dxf([(0, "LINE", 8, "G", 10, 0, 20, 0, 11, 5, 21, 0)]))
        self.assertFalse(flat["has_z"])

    def test_typed_depth_is_the_default_and_unchanged(self):
        r = dxfimport.to_items(_dxf(THREE_D), MAP, depth=0.7)
        self.assertEqual(r["depth_from"], "typed")
        self.assertIsNone(r["depth_range"])
        cond = [it for it in r["items"] if it["kind"] == "conductor"]
        self.assertEqual({it["p1"][2] for it in cond} | {it["p2"][2] for it in cond}, {0.7})
        self.assertEqual(r["counts"]["rods"], 1)            # the vertical line is not a rod
        self.assertEqual([it["top_depth"] for it in r["items"] if it["kind"] == "rod"], [0.7])

    def test_depths_from_the_drawing(self):
        r = dxfimport.to_items(_dxf(THREE_D), MAP, depth=0.7, depth_from="z", to_origin=False)
        it = r["items"]
        self.assertEqual(it[0], dict(kind="conductor", p1=[0.0, 0.0, 0.6], p2=[10.0, 0.0, 0.6],
                                     radius=0.005))
        self.assertEqual((it[1]["p1"][2], it[1]["p2"][2]), (0.6, 1.2))          # sloping
        self.assertEqual(it[2], dict(kind="rod", x=0.0, y=0.0, top_depth=0.6, length=3.0,
                                     radius=0.008))                             # vertical line
        self.assertEqual({q["p1"][2] for q in it[3:5]}, {0.8})                  # elevation, code 38
        rod = [q for q in it if q["kind"] == "rod"][1]
        self.assertEqual((rod["top_depth"], rod["length"]), (1.0, 3.0))
        self.assertEqual(it[-1]["p1"][2], 0.7)                                  # flat: as typed
        self.assertEqual(r["depth_range"], [0.6, 3.6])
        self.assertEqual(r["counts"], dict(conductors=5, rods=2, fences=0, rings=0))

    def test_positive_z_and_levels_above_a_datum(self):
        up = [tuple(-v if k in (30, 31, 38) else v for k, v in zip(e[::2], e[1::2]))
              for e in THREE_D]
        up = [tuple(x for kv in zip(e0[::2], vals) for x in kv) for e0, vals in zip(THREE_D, up)]
        a = dxfimport.to_items(_dxf(THREE_D), MAP, depth_from="z")["items"]
        b = dxfimport.to_items(_dxf(up), MAP, depth_from="z")["items"]
        self.assertEqual(a, b)
        lev = [(0, "LINE", 8, "GRID", 10, 0, 20, 0, 30, 1523.4, 11, 10, 21, 0, 31, 1523.4)]
        with self.assertRaises(ValueError) as cm:
            dxfimport.to_items(_dxf(lev), MAP, depth_from="z")
        self.assertIn("ground level", str(cm.exception))
        r = dxfimport.to_items(_dxf(lev), MAP, depth_from="z", z_ground=1524.0)
        self.assertEqual(r["items"][0]["p1"][2], 0.6)
        with self.assertRaises(ValueError):                 # a rod through the ground level
            dxfimport.to_items(_dxf([(0, "LINE", 8, "GRID", 10, 0, 20, 0, 30, 1, 11, 0, 21, 0, 31, -2)]),
                               MAP, depth_from="z")
        with self.assertRaises(ValueError):
            dxfimport.to_items(_dxf(THREE_D), MAP, depth_from="guess")

    def test_millimetre_drawing_and_3d_polyline(self):
        ents = [(0, "POLYLINE", 8, "GRID", 66, 1, 70, 8),
                (0, "VERTEX", 8, "GRID", 10, 0, 20, 0, 30, -600, 70, 32),
                (0, "VERTEX", 8, "GRID", 10, 5000, 20, 0, 30, -600, 70, 32),
                (0, "VERTEX", 8, "GRID", 10, 5000, 20, 4000, 30, -1500, 70, 32),
                (0, "SEQEND", 8, "GRID")]
        r = dxfimport.to_items(_dxf(ents, units=4), MAP, depth_from="z")
        self.assertEqual([(q["p1"], q["p2"]) for q in r["items"]],
                         [([0.0, 0.0, 0.6], [5.0, 0.0, 0.6]), ([5.0, 0.0, 0.6], [5.0, 4.0, 1.5])])

    def test_the_imported_3d_layout_solves(self):
        r = dispatch("/api/dxf/import", dict(text=_dxf(THREE_D), mapping=MAP, depth_from="z"))
        net = bem.build_network(dict(rho1=100.0, items=r["items"]))
        net.discretise(1.0, 2000)
        self.assertGreater(net.solve()["Rg"], 0)
        with self.assertRaises(ValueError):
            dispatch("/api/dxf/import", dict(text=_dxf(THREE_D), mapping=MAP, depth_from="z",
                                             z_ground="high"))


class TestDxfCurves(unittest.TestCase):

    def test_ellipse(self):
        e = [(0, "ELLIPSE", 8, "GRID", 10, 5, 20, 5, 30, 0, 11, 3, 21, 0, 31, 0, 40, 0.5,
              41, 0, 42, 2 * math.pi)]
        r = dxfimport.to_items(_dxf(e), MAP, to_origin=False)
        pts = [q["p1"] for q in r["items"]]
        self.assertEqual(len(pts), 24)                      # 15° chords, closed
        for x, y, _ in pts:
            self.assertAlmostEqual(((x - 5) / 3) ** 2 + ((y - 5) / 1.5) ** 2, 1.0, places=3)
        self.assertEqual(r["items"][-1]["p2"], r["items"][0]["p1"])
        half = [(0, "ELLIPSE", 8, "GRID", 10, 0, 20, 0, 11, 0, 21, 2, 40, 0.5, 41, 0, 42, math.pi)]
        h = dxfimport.to_items(_dxf(half), MAP, to_origin=False)["items"]
        self.assertEqual(len(h), 12)
        self.assertEqual((h[0]["p1"][:2], h[-1]["p2"][:2]), ([0.0, 2.0], [0.0, -2.0]))
        self.assertAlmostEqual(min(q["p1"][0] for q in h), -1.0, places=6)   # turned major axis

    def test_spline_is_evaluated_not_its_control_polygon(self):
        # a cubic Bézier: at the middle of the knot span the curve is at
        # (P0 + 3 P1 + 3 P2 + P3)/8 = (4.5, 0)
        e = dict(ctrl=[[0, 0, 0], [3, 4, 0], [6, -4, 0], [9, 0, 0]], knots=[0, 0, 0, 0, 1, 1, 1, 1],
                 weights=[], fit=[])
        e[71] = 3
        p = dxfimport._spline_points(e)
        self.assertEqual(len(p), 9)
        self.assertEqual((p[0], p[-1]), ((0.0, 0.0, 0.0), (9.0, 0.0, 0.0)))
        self.assertAlmostEqual(p[4][0], 4.5)
        self.assertAlmostEqual(p[4][1], 0.0)
        self.assertAlmostEqual(p[2][1], 3 * 0.25 * 0.75 ** 2 * 4 - 3 * 0.25 ** 2 * 0.75 * 4)

    def test_rational_spline_and_two_spans(self):
        # a quarter circle as a rational quadratic
        e = dict(ctrl=[[1, 0, 0], [1, 1, 0], [0, 1, 0]], knots=[0, 0, 0, 1, 1, 1],
                 weights=[1, math.sqrt(0.5), 1], fit=[])
        e[71] = 2
        for x, y, _ in dxfimport._spline_points(e):
            self.assertAlmostEqual(math.hypot(x, y), 1.0, places=12)
        # a clamped uniform quadratic with two spans: C1 at the inner knot
        e = dict(ctrl=[[0, 0, 0], [1, 2, 0], [3, 2, 0], [4, 0, 0]], knots=[0, 0, 0, 1, 2, 2, 2],
                 weights=[], fit=[])
        e[71] = 2
        p = dxfimport._spline_points(e)
        self.assertEqual(len(p), 17)
        self.assertEqual(p[8], (2.0, 2.0, 0.0))             # the join: midpoint of P1 P2
        self.assertEqual(p[-1], (4.0, 0.0, 0.0))

    def test_spline_from_a_file_and_fallbacks(self):
        sp = (0, "SPLINE", 8, "GRID", 70, 8, 71, 3, 72, 8, 73, 4, 40, 0, 40, 0, 40, 0, 40, 0,
              40, 1, 40, 1, 40, 1, 40, 1, 10, 0, 20, 0, 30, 0, 10, 3, 20, 4, 30, 0,
              10, 6, 20, -4, 30, 0, 10, 9, 20, 0, 30, 0)
        i = dxfimport.inspect(_dxf([sp]))
        self.assertEqual(i["layers"]["GRID"]["polylines"], 1)
        r = dxfimport.to_items(_dxf([sp]), MAP, to_origin=False)
        self.assertEqual(r["counts"]["conductors"], 8)
        self.assertEqual((r["items"][0]["p1"][:2], r["items"][-1]["p2"][:2]), ([0.0, 0.0], [9.0, 0.0]))
        self.assertEqual(r["items"][3]["p2"][:2], [4.5, 0.0])
        # no usable knot vector: the fit points
        fit = (0, "SPLINE", 8, "GRID", 71, 3, 11, 0, 21, 0, 11, 2, 21, 1, 11, 4, 21, 0)
        r = dxfimport.to_items(_dxf([fit]), MAP, to_origin=False)
        self.assertEqual([q["p2"][:2] for q in r["items"]], [[2.0, 1.0], [4.0, 0.0]])


# ------------------------------------------------------------------ plates
def _solve(items, rho=100.0):
    net = bem.build_network(dict(rho1=rho, items=items))
    net.discretise(2.0, 20000, grade_ends=True)
    bem.clear_cache()
    return net.solve()


def _area(p):
    return abs(sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1]
                   for i in range(len(p)))) / 2.0


SHAPES = dict(
    L=([[0, 0], [6, 0], [6, 2], [2, 2], [2, 5], [0, 5]], 2),
    T=([[2, 0], [4, 0], [4, 4], [6, 4], [6, 6], [0, 6], [0, 4], [2, 4]], 2),
    U=([[0, 0], [2, 0], [2, 3], [4, 3], [4, 0], [6, 0], [6, 5], [0, 5]], 3),
    cross=([[2, 0], [4, 0], [4, 2], [6, 2], [6, 4], [4, 4], [4, 6], [2, 6], [2, 4], [0, 4],
            [0, 2], [2, 2]], 3),
    stepped=([[0, 0], [9, 0], [9, 1], [6, 1], [6, 2], [3, 2], [3, 3], [0, 3]], 3),
    rectangle=([[0, 0], [4, 0], [4, 2], [0, 2]], 1),
)


class TestPlateOutline(unittest.TestCase):

    def test_the_rectangles_fill_the_outline_exactly(self):
        for name, (o, n) in SHAPES.items():
            for outline in (o, o[::-1], o + [o[0]], o[3:] + o[:3]):
                r = bem.plate_rectangles(outline)
                self.assertEqual(len(r), n, name)
                self.assertAlmostEqual(sum(a[2] * a[3] for a in r), _area(o), places=9, msg=name)
                for i, a in enumerate(r):                   # no two overlap
                    for b in r[i + 1:]:
                        w = min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0])
                        h = min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1])
                        self.assertFalse(w > 1e-9 and h > 1e-9, name)
        self.assertEqual(bem.plate_rectangles(SHAPES["L"][0]),
                         [(0.0, 0.0, 6.0, 2.0), (0.0, 2.0, 2.0, 3.0)])

    def test_a_corner_on_a_straight_side_changes_nothing(self):
        o = [[0, 0], [3, 0], [6, 0], [6, 2], [2, 2], [2, 5], [0, 5], [0, 2.5]]
        self.assertEqual(bem.plate_rectangles(o), bem.plate_rectangles(SHAPES["L"][0]))

    def test_outlines_that_are_refused(self):
        for bad in ([[0, 0], [4, 0], [2, 3]],                                   # a triangle
                    [[0, 0], [4, 0], [4, 3], [1, 4]],                           # a slanted side
                    [[0, 0], [4, 0], [4, 4], [2, 4], [2, -2], [0, -2]],         # crosses itself
                    [[0, 0], [2, 0], [2, 2], [1, 2], [1, 1], [3, 1], [3, 3], [0, 3]],
                    [[0, 0], [1, 0]], [], "nonsense", [[0, 0], [1, 0], [1, float("nan")], [0, 1]]):
            with self.assertRaises(ValueError, msg=str(bad)):
                bem.plate_rectangles(bad)
        with self.assertRaises(ValueError):
            bem.plate_outline_items(SHAPES["L"][0], depth=-1)
        with self.assertRaises(ValueError):
            bem.plate_outline_items(SHAPES["L"][0], strips=2)

    def test_items_are_ordinary_plates(self):
        d = bem.plate_outline_items(SHAPES["U"][0], depth=0.8, strips=12)
        self.assertEqual((d["rectangles"], d["area"]), (3, 24.0))
        for it in d["items"]:
            self.assertEqual((it["kind"], it["orientation"], it["depth"], it["strips"], it["angle"]),
                             ("plate", "horizontal", 0.8, 12, 0))
        a = dispatch("/api/plate/outline", dict(outline="0,0; 6,0; 6,2; 2,2; 2,5; 0,5", depth=0.6))
        self.assertEqual(a["items"], bem.plate_outline_items(SHAPES["L"][0], 0.6)["items"])
        for bad in (dict(outline=""), dict(outline="0,0; 1"), dict(outline="a,b; c,d"),
                    dict(outline="0,0;4,0;4,2;0,2", depth="deep")):
            with self.assertRaises(ValueError):
                dispatch("/api/plate/outline", bad)

    def test_a_cut_rectangle_has_the_resistance_of_the_whole(self):
        whole = _solve([dict(kind="plate", x0=0, y0=0, Lx=4, Ly=2, depth=0.5)])["Rg"]
        for o in ([[0, 0], [4, 0], [4, 1], [0, 1]], ):
            two = [dict(kind="plate", x0=0, y0=0, Lx=4, Ly=1, depth=0.5),
                   dict(kind="plate", x0=0, y0=1, Lx=4, Ly=1, depth=0.5)]
            self.assertAlmostEqual(_solve(two)["Rg"] / whole, 1.0, delta=0.0015)
        three = [dict(kind="plate", x0=0, y0=0, Lx=1, Ly=2, depth=0.5),
                 dict(kind="plate", x0=1, y0=0, Lx=2, Ly=2, depth=0.5),
                 dict(kind="plate", x0=3, y0=0, Lx=1, Ly=2, depth=0.5)]
        self.assertAlmostEqual(_solve(three)["Rg"] / whole, 1.0, delta=0.0015)

    def test_an_l_plate_lies_between_its_bounds(self):
        # between the 6 × 5 rectangle that contains it and its own larger leg
        items = bem.plate_outline_items(SHAPES["L"][0], 0.5)["items"]
        s = _solve(items)
        self.assertEqual((s["plates"], s["plate_area"]), (2, 18.0))
        big = _solve([dict(kind="plate", x0=0, y0=0, Lx=6, Ly=5, depth=0.5)])["Rg"]
        leg = _solve([dict(kind="plate", x0=0, y0=0, Lx=6, Ly=2, depth=0.5)])["Rg"]
        self.assertGreater(s["Rg"], big)
        self.assertLess(s["Rg"], leg)
        # and the same whichever way the outline is cut
        other = [dict(kind="plate", x0=0, y0=0, Lx=2, Ly=5, depth=0.5),
                 dict(kind="plate", x0=2, y0=0, Lx=4, Ly=2, depth=0.5)]
        self.assertAlmostEqual(_solve(other)["Rg"] / s["Rg"], 1.0, delta=0.003)


if __name__ == "__main__":
    unittest.main()
