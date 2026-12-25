import sys
import unittest
from pathlib import Path

import pymupdf

ENGINE_DIR = Path(__file__).resolve().parent.parent
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

from p3_ops import apply_security_save, redact_pdf_regions


def _make_sample_pdf_bytes() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((72, 100), "SECRET-12345")
    page.insert_text((72, 200), "PUBLIC-OK")
    data = doc.tobytes()
    doc.close()
    return data


class TestSecurityOps(unittest.TestCase):
    def test_redact_permanently_removes_underlying_text(self) -> None:
        doc = pymupdf.open(stream=_make_sample_pdf_bytes(), filetype="pdf")
        hits = doc[0].search_for("SECRET-12345")
        self.assertTrue(len(hits) > 0)
        bb = [[r.x0, r.y0, r.x1, r.y1] for r in hits]
        removed = redact_pdf_regions(doc, 0, bb, "#000000")
        self.assertEqual(removed, len(bb))

        # Re-open serialized bytes to verify permanent removal
        out = doc.tobytes()
        doc.close()
        reopened = pymupdf.open(stream=out, filetype="pdf")
        text = reopened[0].get_text()
        reopened.close()
        self.assertNotIn("SECRET-12345", text)
        self.assertIn("PUBLIC-OK", text)

    def test_redact_rejects_invalid_inputs(self) -> None:
        doc = pymupdf.open(stream=_make_sample_pdf_bytes(), filetype="pdf")
        with self.assertRaisesRegex(ValueError, "PAGE_OUT_OF_RANGE"):
            redact_pdf_regions(doc, 5, [[10, 10, 50, 50]])
        with self.assertRaisesRegex(ValueError, "BAD_REQUEST"):
            redact_pdf_regions(doc, 0, [])
        doc.close()

    def test_encrypt_decrypt_roundtrip_and_wrong_password_fails_closed(self) -> None:
        raw = _make_sample_pdf_bytes()

        with self.assertRaisesRegex(ValueError, "BAD_REQUEST"):
            apply_security_save(raw, {"mode": "encrypt", "userPassword": "", "ownerPassword": ""})

        encrypted = apply_security_save(
            raw,
            {
                "mode": "encrypt",
                "userPassword": "user-pw-1",
                "ownerPassword": "owner-pw-1",
                "allowPrint": True,
                "allowCopy": False,
            },
        )
        enc_doc = pymupdf.open(stream=encrypted, filetype="pdf")
        self.assertTrue(enc_doc.is_encrypted)
        enc_doc.close()

        with self.assertRaisesRegex(ValueError, "WRONG_PASSWORD"):
            apply_security_save(encrypted, {"mode": "decrypt", "password": "wrong"})

        decrypted = apply_security_save(encrypted, {"mode": "decrypt", "password": "user-pw-1"})
        dec_doc = pymupdf.open(stream=decrypted, filetype="pdf")
        self.assertFalse(dec_doc.is_encrypted)
        text = dec_doc[0].get_text()
        dec_doc.close()
        self.assertIn("PUBLIC-OK", text)


if __name__ == "__main__":
    unittest.main()
