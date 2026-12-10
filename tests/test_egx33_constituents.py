import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "egx33_sync", Path(__file__).parents[1] / "scripts" / "sync-egx33-constituents.py"
)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def sample_row(index=1, isin=None, ticker=None, flag="Y"):
    return {
        "isin": isin or f"EGS{index:09d}",
        "reuters": (ticker or f"T{index:03d}") + ".CA",
        "namE_A": "شركة اختبار",
        "shariah": flag,
    }


def valid_rows(count=34):
    return [sample_row(i) for i in range(1, count + 1)]


def sample_payload(rows=None, total=None):
    rows = valid_rows() if rows is None else rows
    return {
        "success": True,
        "message": "EGX_SHARIAH constituents retrieved successfully.",
        "totalCount": len(rows) if total is None else total,
        "data": rows,
    }


class EGX33PayloadTests(unittest.TestCase):
    """Regression checks for the official EGX API contract and changing membership size."""
    def test_normalizes_official_rows(self):
        rows = mod.normalize_payload(sample_payload())
        self.assertEqual(len(rows), 34)
        self.assertEqual(rows[0]["isin"], "EGS000000001")
        self.assertEqual(rows[0]["ticker"], "T001")
        self.assertEqual(rows[0]["reutersCode"], "T001.CA")
        self.assertEqual(rows[0]["egxShariahFlag"], "Y")

    def test_accepts_changed_index_constituent_count(self):
        rows = mod.normalize_payload(sample_payload(rows=valid_rows(35)))
        self.assertEqual(len(rows), 35)

    def test_rejects_empty_constituent_list(self):
        with self.assertRaisesRegex(ValueError, "empty constituents list"):
            mod.normalize_payload(sample_payload(rows=[]))

    def test_rejects_unsuccessful_response(self):
        payload = sample_payload()
        payload["success"] = False
        with self.assertRaises(ValueError):
            mod.normalize_payload(payload)

    def test_rejects_total_count_mismatch(self):
        with self.assertRaises(ValueError):
            mod.normalize_payload(sample_payload(total=33))

    def test_rejects_non_shariah_source_flag(self):
        rows = valid_rows()
        rows[0]["shariah"] = "N"
        with self.assertRaises(ValueError):
            mod.normalize_payload(sample_payload(rows))

    def test_rejects_duplicate_security(self):
        rows = valid_rows()
        rows[1] = dict(rows[0])
        with self.assertRaises(ValueError):
            mod.normalize_payload(sample_payload(rows))

    def test_rejects_duplicate_isin(self):
        rows = valid_rows()
        rows[1]["isin"] = rows[0]["isin"]
        with self.assertRaises(ValueError):
            mod.normalize_payload(sample_payload(rows))

    def test_rejects_invalid_ticker_or_isin(self):
        rows = valid_rows()
        rows[0]["isin"] = "BAD"
        with self.assertRaises(ValueError):
            mod.normalize_payload(sample_payload(rows))


if __name__ == "__main__":
    unittest.main()
