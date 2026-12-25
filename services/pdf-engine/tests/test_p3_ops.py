import sys
import unittest
from pathlib import Path

import pymupdf

ENGINE_DIR = Path(__file__).resolve().parent.parent
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

from p3_ops import compress_pdf, read_metadata, write_metadata


def _make_doc() -> pymupdf.Document:
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((72, 100), "UES P3 Ops Sample")
    return doc


class TestP3Ops(unittest.TestCase):
    def test_compress_pdf_preserves_content_and_page_count(self) -> None:
        doc = _make_doc()
        out_bytes, replaced = compress_pdf(doc, level="medium")
        doc.close()
        self.assertIsInstance(out_bytes, bytes)
        self.assertGreater(len(out_bytes), 0)
        self.assertEqual(replaced, 0)

        reopened = pymupdf.open(stream=out_bytes, filetype="pdf")
        self.assertEqual(len(reopened), 1)
        self.assertIn("UES P3 Ops Sample", reopened[0].get_text())
        reopened.close()

    def test_metadata_write_read_clear_all_and_annots(self) -> None:
        doc = _make_doc()
        doc[0].add_text_annot((100, 120), "sample note")
        write_metadata(
            doc,
            {
                "title": "Test Title",
                "author": "Test Author",
                "subject": "Test Subject",
                "keywords": "pdf,ues",
                "creator": "creator-app",
                "producer": "producer-app",
            },
        )
        meta = read_metadata(doc)
        self.assertEqual(meta["title"], "Test Title")
        self.assertEqual(meta["author"], "Test Author")
        self.assertEqual(meta["subject"], "Test Subject")
        self.assertEqual(meta["keywords"], "pdf,ues")
        self.assertEqual(meta["pageCount"], 1)
        self.assertFalse(meta["isEncrypted"])
        self.assertEqual(len(list(doc[0].annots() or [])), 1)

        write_metadata(doc, {"clearAll": True, "clearAnnots": True})
        cleared = read_metadata(doc)
        self.assertEqual(cleared["title"], "")
        self.assertEqual(cleared["author"], "")
        self.assertEqual(len(list(doc[0].annots() or [])), 0)
        doc.close()


if __name__ == "__main__":
    unittest.main()
