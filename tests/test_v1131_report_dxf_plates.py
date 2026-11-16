"""1.13.1: nothing from a project file reaches the report as markup; the new
report rows and their Persian labels; DXF entities drawn in a plane of their
own (extrusion direction); plates with openings."""
import json
import math
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from earthsys import bem, dxfimport, report                  # noqa: E402
from earthsys.api import dispatch                            # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
PAY = '<img src=x onerror="window.__xss=1">'


def _state():
    with open(os.path.join(HERE, "data_report_state.json"), encoding="utf-8") as fh:
        return json.load(fh)


def _poison(o):
    if isinstance(o, dict):
        return {k: _poison(v) for k, v in o.items()}
    if isinstance(o, list):
        return [_poison(v) for v in o]
    return PAY if isinstance(o, str) else o


# ------------------------------------------------------------------ report
class TestReportTakesNoMarkupFromTheProject(unittest.TestCase):

    def test_the_fixture_is_a_full_report(self):
        d = _state()
        self.assertGreaterEqual(len(d), 12)
        for lang in ("en", "fa"):
            h = report.build(d, lang)
            self.assertGreater(h.count("<tr>"), 200)

    def test_every_string_of_a_saved_project_is_escaped(self):
        # a project file is data from outside: every text in it replaced by
        # markup, none of it may arrive in the report as markup
        d = _poison(_state())
        d["figures"] = [dict(data=PAY, caption=PAY), PAY, dict(data="javascript:alert(1)")]
        for lang in ("en", "fa"):
            h = report.build(d, lang)
            self.assertNotIn("<img src=x", h, lang)
            self.assertNotIn("javascript:", h, lang)
            self.assertGreater(h.count("&lt;img src=x"), 100, lang)

    def test_symbol_and_source_columns(self):
        t = report.T["en"]
        r = report._row(t, "Label", "<b>s</b>", 1.5, "V", 'a < b & "c" <script>x</script>')
        self.assertNotIn("<b>", r)
        self.assertNotIn("<script>", r)
        self.assertIn("a &lt; b &amp; \"c\"", r)
        # ordinary text is unchanged
        r = report._row(t, "Label", "R_g", 1.5, "Ω", "IEEE Std 80 §14.2; ρ = 100 Ω·m, k = 1 − z_m/z_s")
        self.assertIn("<td>R_g</td>", r)
        self.assertIn("<bdi>IEEE Std 80 §14.2; ρ = 100 Ω·m, k = 1 − z_m/z_s</bdi>", r)

    def test_only_embedded_pictures_become_figures(self):
        t = report.T["en"]
        png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
        h = report._figures(t, [dict(data=png, caption="Plan <x>")])
        self.assertEqual(h.count("<img src='data:image/png;base64,"), 1)
        self.assertIn("Plan &lt;x&gt;", h)
        for bad in ("data:image/png;base64,AAAA' onerror='alert(1)", "javascript:alert(1)",
                    "data:text/html;base64,PHNjcmlwdD4=", "data:image/svg+xml;base64,PHN2Zz4=",
                    "https://example.org/a.png", "", PAY):
            self.assertNotIn("<img", report._figures(t, [dict(data=bad, caption="c")]), bad)
        # the pictures that remain are numbered without gaps
        h = report._figures(t, [dict(data="x"), dict(data=png, caption="a"), dict(data=png, caption="b")])
        self.assertIn("Figure 1 — a", h)
        self.assertIn("Figure 2 — b", h)

    def test_new_rows_and_their_persian_labels(self):
        d = _state()
        d["bem"]["transfer"] = dict(
            d["bem"].get("transfer") or dict(kind="bare", length=1000.0, near="bonded"),
            induced=dict(emf_total=123.4, emf_per_km=250.0, I_A=1343.5,
                         screening=dict(k_abs=0.6717, n_wires=1, I_earth=1343.5, I_line=2000.0)))
        z = d["studies"]["risk"]["unprotected"]["zones"][0]
        z["surroundings"] = dict(tws_factor=0.2, tws="ptws")
        en, fa = report.build(d, "en"), report.build(d, "fa")
        for lab in ("Induced voltage along the route", "Screening factor of the shield wires",
                    "Thunderstorm warning system, inside the site fence"):
            self.assertIn(lab, en)
            self.assertIn(report.LABELS_FA[lab], fa)
            self.assertNotIn(lab, fa)
        self.assertIn("Table E.3 footnote g, × P_TWS", en)
        self.assertIn("k = 1 − z_m/z_s, ITU-T K.26", en)
        # without them the rows are absent
        plain = report.build(_state(), "en")
        self.assertNotIn("Screening factor of the shield wires", plain)
        self.assertNotIn("Thunderstorm warning system", plain)

    def test_the_translation_table_has_no_repeated_phrase(self):
        import ast
        src = open(report.__file__, encoding="utf-8").read()
        tree = ast.parse(src)
        for node in ast.walk(tree):
            if isinstance(node, ast.Assign) and getattr(node.targets[0], "id", "") == "LABELS_FA":
                keys = [k.value for k in node.value.keys]
                self.assertEqual(len(keys), len(set(keys)))


# --------------------------------------------------------------------- DXF
def _dxf(ents, units=6):
    out = ["0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", str(units), "0", "ENDSEC",
           "0", "SECTION", "2", "ENTITIES"]
    for e in ents:
        out += [str(x) for x in e]
    return "\n".join(out + ["0", "ENDSEC", "0", "EOF"]) + "\n"


MAP = {"G": "conductor", "R": "rod"}


class TestDxfExtrusion(unittest.TestCase):

    def test_arbitrary_axis_algorithm(self):
        ax = dxfimport._ocs_axes
        self.assertIsNone(ax({}))
        self.assertIsNone(ax({210: 0.0, 220: 0.0, 230: 1.0}))
        self.assertIsNone(ax({210: 0.0, 220: 0.0, 230: 5.0}))
        # the cases of the DXF reference: N = −z gives Ax = −x, Ay = +y
        a = ax({210: 0.0, 220: 0.0, 230: -1.0})
        self.assertEqual(a, ((-1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, -1.0)))
        # N = +x gives Ax = +y, Ay = +z;  N = +y gives Ax = −x, Ay = +z
        self.assertEqual(ax({210: 1.0, 220: 0.0, 230: 0.0}), ((0.0, 1.0, 0.0), (0.0, 0.0, 1.0), (1.0, 0.0, 0.0)))
        self.assertEqual(ax({210: 0.0, 220: 1.0, 230: 0.0}), ((-1.0, 0.0, 0.0), (0.0, 0.0, 1.0), (0.0, 1.0, 0.0)))
        # always a right-handed set of unit vectors
        for n in ((0.3, -0.4, 0.866), (0.005, 0.005, -1.0), (0.0, 0.02, 1.0), (2.0, 3.0, 6.0)):
            x, y, z = ax({210: n[0], 220: n[1], 230: n[2]})
            for v in (x, y, z):
                self.assertAlmostEqual(sum(c * c for c in v), 1.0, places=12)
            cr = (x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0])
            for a_, b_ in zip(cr, z):
                self.assertAlmostEqual(a_, b_, places=12)

    def test_a_mirrored_arc_circle_and_polyline(self):
        # entities left with N = (0, 0, −1) by MIRROR: x is reversed
        flip = (210, 0, 220, 0, 230, -1)
        ents = [(0, "ARC", 8, "G", 10, 2, 20, 3, 30, 0.6, 40, 4, 50, 0, 51, 90) + flip,
                (0, "CIRCLE", 8, "G", 10, 10, 20, 0, 30, 0.6, 40, 5) + flip,
                (0, "LWPOLYLINE", 8, "G", 38, 0.7, 90, 2, 70, 0, 10, 1, 20, 1, 10, 4, 20, 1) + flip,
                (0, "INSERT", 8, "R", 2, "ROD", 10, 3, 20, 2, 30, 1.0) + flip]
        g = [dxfimport._geometry(e) for e in dxfimport.parse(_dxf(ents))["entities"]]
        self.assertAlmostEqual(g[0][1][0][0], -6.0)            # arc start (2+4, 3) -> (−6, 3)
        self.assertAlmostEqual(g[0][1][0][1], 3.0)
        self.assertAlmostEqual(g[0][1][-1][0], -2.0)           # arc end (2, 7) -> (−2, 7)
        self.assertAlmostEqual(g[0][1][-1][1], 7.0)
        self.assertEqual(set(g[0][3]), {-0.6})
        self.assertEqual(g[1], ("circle", (-10.0, 0.0), 5.0, -0.6))
        self.assertEqual(g[2][1], [(-1.0, 1.0), (-4.0, 1.0)])
        self.assertEqual(g[2][3], [-0.7, -0.7])
        self.assertEqual(g[3], ("point", (-3.0, 2.0), 0.0, -1.0))
        r = dxfimport.to_items(_dxf(ents), MAP, depth=0.5, depth_from="z", to_origin=False)
        ring = [q for q in r["items"] if q["kind"] == "ring"][0]
        self.assertEqual((ring["cx"], ring["cy"], ring["r"], ring["depth"]), (-10.0, 0.0, 5.0, 0.6))
        rod = [q for q in r["items"] if q["kind"] == "rod"][0]
        self.assertEqual((rod["x"], rod["y"], rod["top_depth"]), (-3.0, 2.0, 1.0))

    def test_entities_stored_in_world_axes_are_left_alone(self):
        flip = (210, 0, 220, 0, 230, -1)
        ents = [(0, "LINE", 8, "G", 10, 1, 20, 2, 30, -0.6, 11, 5, 21, 2, 31, -0.6) + flip,
                (0, "POINT", 8, "R", 10, 3, 20, 4, 30, -1) + flip]
        g = [dxfimport._geometry(e) for e in dxfimport.parse(_dxf(ents))["entities"]]
        self.assertEqual(g[0][1], [(1.0, 2.0), (5.0, 2.0)])
        self.assertEqual(g[1], ("point", (3.0, 4.0), 0.0, -1.0))

    def test_a_circle_on_a_vertical_plane_is_a_path(self):
        # N = +x: the circle of radius 2 about OCS (0, 0, 5) stands in the
        # plane x = 5, centred on (5, 0, 0)
        e = (0, "CIRCLE", 8, "G", 10, 0, 20, 0, 30, 5, 40, 2, 210, 1, 220, 0, 230, 0)
        g = dxfimport._geometry(dxfimport.parse(_dxf([e]))["entities"][0])
        self.assertEqual(g[0], "path")
        self.assertTrue(g[2])
        for (x, y), z in zip(g[1], g[3]):
            self.assertAlmostEqual(x, 5.0, places=12)
            self.assertAlmostEqual(y * y + z * z, 4.0, places=12)

    def test_an_ellipse_in_a_tilted_plane(self):
        # major axis along x, plane normal +y: the minor axis is N × major = −z
        e = (0, "ELLIPSE", 8, "G", 10, 0, 20, 0, 30, 0, 11, 4, 21, 0, 31, 0, 40, 0.5,
             41, 0, 42, math.pi / 2, 210, 0, 220, 1, 230, 0)
        g = dxfimport._geometry(dxfimport.parse(_dxf([e]))["entities"][0])
        self.assertAlmostEqual(g[1][0][0], 4.0)
        self.assertAlmostEqual(g[3][0], 0.0)
        self.assertAlmostEqual(g[1][-1][0], 0.0, places=12)
        self.assertAlmostEqual(g[1][-1][1], 0.0, places=12)
        self.assertAlmostEqual(g[3][-1], -2.0)                 # the end of the minor axis
        # in the plan (N = +z) it is as before
        e = (0, "ELLIPSE", 8, "G", 10, 5, 20, 5, 30, 0, 11, 3, 21, 0, 31, 0, 40, 0.5, 41, 0, 42, math.pi / 2)
        g = dxfimport._geometry(dxfimport.parse(_dxf([e]))["entities"][0])
        self.assertAlmostEqual(g[1][-1][0], 5.0)
        self.assertAlmostEqual(g[1][-1][1], 6.5)

    def test_binary_dxf_carries_the_extrusion(self):
        import struct
        out = bytearray(b"AutoCAD Binary DXF\r\n\x1a\x00")

        def pair(code, val):
            out.extend(struct.pack("<H", code))
            if code in dxfimport._BIN_DOUBLE:
                out.extend(struct.pack("<d", float(val)))
            elif code in dxfimport._BIN_INT16:
                out.extend(struct.pack("<h", int(val)))
            else:
                out.extend(str(val).encode() + b"\x00")
        for c, v in ((0, "SECTION"), (2, "ENTITIES"), (0, "CIRCLE"), (8, "G"), (10, 10), (20, 0), (30, 0.6),
                     (40, 5), (210, 0), (220, 0), (230, -1), (0, "ENDSEC"), (0, "EOF")):
            pair(c, v)
        ents = dxfimport.parse(bytes(out))["entities"]
        self.assertEqual(dxfimport._geometry(ents[0]), ("circle", (-10.0, 0.0), 5.0, -0.6))


# ------------------------------------------------------------------ plates
SQ = [[0, 0], [6, 0], [6, 6], [0, 6]]
HOLE = [[2, 2], [4, 2], [4, 4], [2, 4]]


def _solve(rects, depth=0.5):
    net = bem.build_network(dict(rho1=100.0, items=[
        dict(kind="plate", x0=x, y0=y, Lx=lx, Ly=ly, depth=depth) for x, y, lx, ly in rects]))
    net.discretise(2.0, 20000, grade_ends=True)
    bem.clear_cache()
    return net.solve()["Rg"]


class TestPlateOpenings(unittest.TestCase):

    def test_rectangles_round_an_opening(self):
        r = bem.plate_rectangles(SQ, [HOLE])
        self.assertEqual(r, [(0.0, 0.0, 6.0, 2.0), (0.0, 2.0, 2.0, 2.0), (4.0, 2.0, 2.0, 2.0),
                             (0.0, 4.0, 6.0, 2.0)])
        for cut in ("x", "y"):
            q = bem.plate_rectangles(SQ, [HOLE], cut)
            self.assertEqual(len(q), 4)
            self.assertAlmostEqual(sum(a[2] * a[3] for a in q), 32.0)
            for x, y, lx, ly in q:                          # none covers the opening
                self.assertFalse(x < 3 < x + lx and y < 3 < y + ly)
        two = bem.plate_rectangles([[0, 0], [10, 0], [10, 8], [0, 8]],
                                   [[[1, 1], [3, 1], [3, 3], [1, 3]], [[6, 4], [9, 4], [9, 7], [6, 7]]])
        self.assertAlmostEqual(sum(a[2] * a[3] for a in two), 80 - 4 - 9)
        # no openings: as before
        self.assertEqual(bem.plate_rectangles(SQ, []), bem.plate_rectangles(SQ))
        self.assertEqual(bem.plate_rectangles(SQ, None), [(0.0, 0.0, 6.0, 6.0)])
        with self.assertRaises(ValueError):
            bem.plate_rectangles(SQ, [HOLE], "z")

    def test_openings_that_are_refused(self):
        for holes in ([[[5, 5], [7, 5], [7, 7], [5, 7]]],              # across the edge
                      [[[0, 2], [2, 2], [2, 4], [0, 4]]],              # on the edge: a notch
                      [[[8, 8], [9, 8], [9, 9], [8, 9]]],              # outside
                      [HOLE, [[3, 3], [5, 3], [5, 5], [3, 5]]],        # overlapping
                      [HOLE, [[4, 2], [5, 2], [5, 4], [4, 4]]],        # touching
                      [HOLE, [[2.5, 2.5], [3.5, 2.5], [3.5, 3.5], [2.5, 3.5]]],   # one in another
                      [[[2, 2], [4, 2], [3, 4]]],                      # not square-cornered
                      ["nonsense"]):
            with self.assertRaises(ValueError, msg=str(holes)):
                bem.plate_rectangles(SQ, holes)
        # in the notch of an L, which is not part of the plate
        with self.assertRaises(ValueError):
            bem.plate_rectangles([[0, 0], [6, 0], [6, 2], [2, 2], [2, 5], [0, 5]],
                                 [[[3, 3], [5, 3], [5, 4.5], [3, 4.5]]])

    def test_api(self):
        d = dispatch("/api/plate/outline", dict(outline="0,0; 6,0; 6,6; 0,6", holes="2,2; 4,2; 4,4; 2,4",
                                                depth=0.6))
        self.assertEqual((d["rectangles"], d["area"]), (4, 32.0))
        d = dispatch("/api/plate/outline", dict(
            outline="0,0; 10,0; 10,8; 0,8", holes="1,1; 3,1; 3,3; 1,3 | 6,4; 9,4; 9,7; 6,7"))
        self.assertEqual(d["area"], 67.0)
        self.assertEqual(dispatch("/api/plate/outline", dict(outline="0,0; 6,0; 6,6; 0,6", holes=""))["rectangles"], 1)
        self.assertEqual(dispatch("/api/plate/outline", dict(outline=SQ, holes=[HOLE]))["rectangles"], 4)
        for bad in ("2,2; 4,2; 4", "a,b; c,d; e,f; g,h", "5,5; 7,5; 7,7; 5,7"):
            with self.assertRaises(ValueError):
                dispatch("/api/plate/outline", dict(outline="0,0; 6,0; 6,6; 0,6", holes=bad))

    def test_resistance_of_a_plate_with_an_opening(self):
        whole = _solve([(0, 0, 6, 6)])
        rx = _solve(bem.plate_rectangles(SQ, [HOLE], "x"))
        ry = _solve(bem.plate_rectangles(SQ, [HOLE], "y"))
        # the two ways of cutting the same plate agree
        self.assertAlmostEqual(rx / ry, 1.0, delta=0.002)
        # a 2 m opening in the middle of a 6 m plate changes little: the
        # current leaves by the edges
        self.assertAlmostEqual(rx / whole, 1.0, delta=0.003)
        # a wide opening leaves a frame: above the whole plate, below a thin
        # ring conductor on its outline
        wide = _solve(bem.plate_rectangles(SQ, [[[0.5, 0.5], [5.5, 0.5], [5.5, 5.5], [0.5, 5.5]]]))
        net = bem.build_network(dict(rho1=100.0, items=[
            dict(kind="grid", Lx=6, Ly=6, D=6, depth=0.5, radius=0.005, x0=0, y0=0)]))
        net.discretise(0.5, 20000, grade_ends=True)
        bem.clear_cache()
        loop = net.solve()["Rg"]
        self.assertGreater(wide, 1.02 * whole)
        self.assertLess(wide, loop)


if __name__ == "__main__":
    unittest.main()
