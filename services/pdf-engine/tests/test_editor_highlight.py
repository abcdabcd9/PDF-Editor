import sys
import unittest
from pathlib import Path

import pymupdf

ENGINE_DIR = Path(__file__).resolve().parent.parent
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

from editor import add_element, hex_to_rgb


def _make_blank_doc() -> pymupdf.Document:
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((72, 100), "Hello UES Highlight Test")
    return doc


class TestEditorHighlightAndHelpers(unittest.TestCase):
    def test_hex_to_rgb(self) -> None:
        r, g, b = hex_to_rgb("#ff8000")
        self.assertAlmostEqual(r, 1.0, places=3)
        self.assertAlmostEqual(g, 128 / 255.0, places=3)
        self.assertAlmostEqual(b, 0.0, places=3)

    def test_add_and_delete_single_highlight_annot(self) -> None:
        doc = _make_blank_doc()
        add_element(
            doc,
            {
                "type": "highlight",
                "pageIndex": 0,
                "bbox": [70, 88, 220, 108],
                "color": "#ffeb3b",
                "opacity": 0.45,
            },
        )
        page = doc[0]
        annots = list(page.annots() or [])
        self.assertEqual(len(annots), 1)
        self.assertEqual(annots[0].type[0], 8)  # PDF Highlight annot

        add_element(
            doc,
            {
                "type": "deleteHighlight",
                "pageIndex": 0,
                "x": 100,
                "y": 98,
            },
        )
        annots_after = list(doc[0].annots() or [])
        self.assertEqual(len(annots_after), 0)
        doc.close()

    def test_multiline_highlight_merges_into_one_annot_and_hit_tests(self) -> None:
        doc = _make_blank_doc()
        add_element(
            doc,
            {
                "type": "highlight",
                "pageIndex": 0,
                "bboxes": [[70, 88, 220, 108], [70, 118, 180, 138]],
                "color": "#22c55e",
                "opacity": 0.4,
            },
        )
        self.assertEqual(len(list(doc[0].annots() or [])), 1)

        # Missing point should fail-closed with NOT_FOUND and keep the highlight
        with self.assertRaisesRegex(ValueError, "NOT_FOUND"):
            add_element(
                doc,
                {"type": "deleteHighlight", "pageIndex": 0, "x": 400, "y": 400},
            )
        self.assertEqual(len(list(doc[0].annots() or [])), 1)

        # Point inside second line should remove the merged highlight
        add_element(
            doc,
            {"type": "deleteHighlight", "pageIndex": 0, "x": 120, "y": 128},
        )
        self.assertEqual(len(list(doc[0].annots() or [])), 0)
        doc.close()


if __name__ == "__main__":
    unittest.main()
