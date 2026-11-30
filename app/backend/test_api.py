"""Contract tests for the API, run against the real app with starlette's TestClient.

`requirements.txt` has pinned `httpx` since Phase 5 with the note "required by
starlette's TestClient, which checks the API's degraded mode" -- but no such
test existed. This file is that test.

**Why `unittest` and not pytest.** pytest is not in `requirements.txt`, and
`src/15_data_audit.py` fails the build when the lock does not match the
environment exactly, so adding a test runner would mean adding a pinned
dependency to run three assertions that the standard library already runs.

**Why these assertions and not more.** Each one is a claim the interface makes
to the user in words, where being wrong is invisible:

* a seeded draw is reproducible -- the interface prints the seed and says the
  same seed gives the same batch;
* `filler` never contains a molecule that has a measurement against the
  requested target -- the interface would otherwise show "no measured value"
  for a pair that has one;
* the three controls are always present -- they are the negative control that
  guarantees the "do not trust" state appears in every batch;
* a target with nothing measured answers 200 with `measured: 0`, not an error;
* a missing artefact degrades to 503 rather than a bare 500.

Nothing here tests that FastAPI routes, that JSON serialises, or that a field
exists. Those fail loudly on their own.

    python -m unittest discover -s app/backend -t .
"""

from __future__ import annotations

import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def client():
    """A TestClient over the real app.

    Imported inside the function so that collecting this module does not load
    the models: `test_missing_pool_degrades_to_503` needs to patch the pool path
    before anything reads it.
    """
    from starlette.testclient import TestClient

    from app.backend.main import app

    return TestClient(app)


class SampleEndpoint(unittest.TestCase):
    """GET /api/sample -- the interface's only source of molecules."""

    @classmethod
    def setUpClass(cls) -> None:
        pool_path = ROOT / "data" / "processed" / "sampling_pool.json"
        if not pool_path.exists():
            raise unittest.SkipTest(
                f"{pool_path.name} is absent; run src/51_sampling_pool.py")
        cls.pool = json.loads(pool_path.read_text(encoding="utf-8"))
        cls.client = client()

    def test_same_seed_gives_the_same_batch(self) -> None:
        """The interface prints the seed and promises reproducibility."""
        a = self.client.get("/api/sample", params={"target_id": "P00533",
                                                   "n": 40, "seed": 11})
        b = self.client.get("/api/sample", params={"target_id": "P00533",
                                                   "n": 40, "seed": 11})
        c = self.client.get("/api/sample", params={"target_id": "P00533",
                                                   "n": 40, "seed": 12})
        self.assertEqual(a.status_code, 200)
        self.assertEqual(a.json(), b.json())
        self.assertNotEqual(a.json()["molecules"], c.json()["molecules"])

    def test_filler_never_has_a_measurement_for_this_target(self) -> None:
        """A filler row says "no measured value"; it must be true.

        Checked on the sparsest target as well as a dense one: the sparse case
        is the only one that actually draws filler, and the dense case is the
        one where leftover measurements exist to be mislabelled.
        """
        by_target = self.pool["by_target"]
        sparse = min(by_target, key=lambda k: by_target[k]["n_measured"])
        dense = max(by_target, key=lambda k: by_target[k]["n_measured"])

        for target, n in ((sparse, 50), (dense, 20), (dense, 200)):
            with self.subTest(target=target, n=n):
                body = self.client.get(
                    "/api/sample",
                    params={"target_id": target, "n": n, "seed": 3}).json()
                measured_smiles = {
                    self.pool["molecules"][m["i"]]["smiles"]
                    for m in by_target[target]["measured"]
                }
                leaked = [r["smiles"] for r in body["molecules"]
                          if r["origin"] == "filler"
                          and r["smiles"] in measured_smiles]
                self.assertEqual(leaked, [])
                self.assertIsNone(
                    next((r["measured_affinity"] for r in body["molecules"]
                          if r["origin"] != "measured"
                          and r["measured_affinity"] is not None), None))

    def test_controls_are_always_present_and_labelled(self) -> None:
        """Without them a batch can be entirely in-domain and prove nothing."""
        body = self.client.get("/api/sample", params={"n": 5, "seed": 0}).json()
        controls = [r for r in body["molecules"] if r["origin"] == "control"]
        self.assertEqual(len(controls), len(self.pool["controls"]))
        self.assertEqual(body["counts"]["control"], len(controls))
        for row in controls:
            self.assertIsNone(row["measured_affinity"])
            self.assertTrue(row.get("note"))

    def test_every_molecule_comes_from_a_held_out_fold(self) -> None:
        """The central claim: the served model was not fitted on these."""
        body = self.client.get(
            "/api/sample",
            params={"target_id": "P00533", "n": 30, "seed": 7}).json()
        folds = set(self.pool["folds"])
        for row in body["molecules"]:
            with self.subTest(origin=row["origin"]):
                if row["origin"] == "control":
                    self.assertIsNone(row["fold"])
                else:
                    self.assertIn(row["fold"], folds)
        self.assertEqual(sum(body["folds"].values()),
                         body["counts"]["measured"] + body["counts"]["filler"])

    def test_target_with_nothing_measured_is_not_an_error(self) -> None:
        """`counts` tells the interface; an exception would tell it nothing."""
        response = self.client.get("/api/sample",
                                   params={"target_id": "NOT-A-TARGET", "n": 5})
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["counts"]["measured"], 0)
        self.assertEqual(body["counts"]["filler"], 5)

    def test_n_outside_the_documented_range_is_refused(self) -> None:
        """Silently clamping would make the response disagree with the request."""
        for n in (0, -1, 201):
            with self.subTest(n=n):
                self.assertEqual(
                    self.client.get("/api/sample", params={"n": n}).status_code,
                    422)


class DegradedMode(unittest.TestCase):
    """A missing artefact must surface as 503, not a bare 500."""

    def test_missing_pool_degrades_to_503(self) -> None:
        from app.backend import service

        original_path, original_pool = service.POOL_PATH, service._POOL
        try:
            service.POOL_PATH = ROOT / "data" / "processed" / "does-not-exist.json"
            service._POOL = None
            response = client().get("/api/sample", params={"n": 5})
            self.assertEqual(response.status_code, 503)
            # The message has to name the script that rebuilds it, or a fresh
            # clone is told only that something is missing.
            self.assertIn("51_sampling_pool", response.json()["detail"])
        finally:
            service.POOL_PATH, service._POOL = original_path, original_pool


if __name__ == "__main__":
    unittest.main()
