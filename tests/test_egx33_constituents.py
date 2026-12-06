import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "egx33_sync", Path(__file__).parents[1] / "scripts" / "sync-egx33-constituents.py"
)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def sample_row(isin="EGS123456789", ticker="TEST", flag="Y"):
    return {
        "isin": isin,
        "reuters": ticker + ".CA",
        "namE_A": "شركة اختبار",
        "shariah": flag,
    }


def sample_payload(rows=None, total=None):
    rows = rows if rows is not None else [sample_row()]
    return {
        "success": True,
        "message": "EGX_SHARIAH constituents retrieved successfully.",
        "totalCount": len(rows) if total is None else total,
        "data": rows,
    }


class EGX33PayloadTests(unittest.TestCase):
    def test_normalizes_official_row(self):
        rows = mod.normalize_payload(sample_payload())
        self.assertEqual(rows[0]["isin"], "EGS123456789")
        self.assertEqual(rows[0]["ticker"], "TEST")
        self.assertEqual(rows[0]["reutersCode"], "TEST.CA")
        self.assertEqual(rows[0]["egxShariahFlag"], "Y")

    def test_rejects_unsuccessful_response(self):
        payload = sample_payload()
        payload["success"] = False
        with self.assertRaises(ValueError):
            mod.normalize_payload(payload)

    def test_rejects_total_count_mismatch(self):
        with self.assertRaises(ValueError):
            mod.normalize_payload(sample_payload(total=2))

    def test_rejects_non_shariah_source_flag(self):
        with self.assertRaises(ValueError):
            mod.normalize_payload(sample_payload([sample_row(flag="N")]))

    def test_rejects_duplicate_security(self):
        row = sample_row()
        with self.assertRaises(ValueError):
            mod.normalize_payload(sample_payload([row, row]))

    def test_rejects_duplicate_isin(self):
        rows = [
            sample_row(ticker="TEST"),
            sample_row(ticker="OTHR"),
        ]
        with self.assertRaises(ValueError):
            mod.normalize_payload(sample_payload(rows))

    def test_rejects_invalid_ticker_or_isin(self):
        with self.assertRaises(ValueError):
            mod.normalize_payload(sample_payload([sample_row(isin="BAD", ticker="TEST")]))


if __name__ == "__main__":
    unittest.main()
