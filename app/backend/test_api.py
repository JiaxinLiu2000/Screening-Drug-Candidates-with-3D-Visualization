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
import re
import time
import unittest
from collections import Counter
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

    def test_unknown_target_is_refused_not_quietly_generalised(self) -> None:
        """A gene name, a typo or a stale id must fail loudly.

        `by_target.get(target_id, {})` returns an empty entry for an id the
        pool has never heard of, so `/api/sample?target_id=EGFR` used to answer
        200 with a full batch of filler and controls and zero measured values.
        An interface renders that as "this protein has no measurements", which
        is a statement about a protein that does not exist in this build.
        `/api/screen` refused the same id all along, so the two endpoints
        disagreed about what existed.

        "EGFR" is the realistic case: the catalogue shows gene names and the
        ids are UniProt accessions, so it is the first thing a human types.
        """
        for bad in ("EGFR", "P00533 ", "", "nonsense"):
            with self.subTest(target_id=bad):
                r = self.client.get("/api/sample",
                                    params={"target_id": bad, "n": 10})
                self.assertEqual(r.status_code, 404, r.text)
                self.assertEqual(r.json()["error"]["code"], "target_unknown")
                # Not the pool-rebuild advice: rerunning that job cannot
                # conjure a protein the dataset does not contain.
                self.assertNotIn("fix", r.json()["error"])

    def test_no_target_still_draws_from_the_whole_pool(self) -> None:
        """Omitting the target is a different request, not an unknown one."""
        r = self.client.get("/api/sample", params={"n": 10})
        self.assertEqual(r.status_code, 200, r.text)
        body = r.json()
        # `n` counts the drawn molecules; the controls are added on top, which
        # is why the row count is larger than `n`.
        self.assertEqual(body["counts"]["measured"], 0)
        self.assertEqual(body["counts"]["filler"], 10)
        self.assertEqual(len(body["molecules"]),
                         10 + body["counts"]["control"])
        # "Measured" means "against this target"; without one there is nothing
        # a measured value could be measured against.
        self.assertTrue(
            all(m["measured_affinity"] is None for m in body["molecules"]))

    def test_a_well_measured_target_fills_with_measured_not_filler(self) -> None:
        """Composition, not just counts, is what identifies a real batch.

        The unknown-target bug produced a batch of the right size, with the
        right fields, for the right-looking id -- only its composition gave it
        away: 50 filler + 3 control where a real draw is 50 measured + 3
        control. Comparing how many rows came back could never have caught it,
        and when two runs disagreed by one or two rows I first read it as an
        inconsistency in the trust rule rather than as two different batches.

        EGFR has 222 measured molecules in the pool, far more than a batch
        needs, so a batch for it that contains any filler means the measured
        lookup silently missed.
        """
        body = self.client.get(
            "/api/sample",
            params={"target_id": "P00533", "n": 50, "seed": 0}).json()
        origins = Counter(row["origin"] for row in body["molecules"])
        self.assertEqual(origins["filler"], 0, origins)
        self.assertEqual(origins["measured"], 50, origins)
        self.assertEqual(body["counts"]["measured"], 50)
        # Every measured row carries the value the interface will reveal.
        self.assertTrue(all(row["measured_affinity"] is not None
                            for row in body["molecules"]
                            if row["origin"] == "measured"))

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

    def test_a_target_that_does_not_exist_is_not_a_target_with_no_data(self) -> None:
        """Two different answers, and the old behaviour gave the wrong one.

        This test used to send "NOT-A-TARGET" and assert 200 with
        `counts.measured == 0`, under the name "a target with nothing measured
        is not an error". That conflates two statements:

        * "this protein exists and has no held-out measurements" -- true of no
          protein in this build; `src/15_data_audit.py` checks that every one
          of the 229 has at least one, so the branch is unreachable by any id
          the interface can offer;
        * "there is no such protein" -- which is what a made-up id means, and
          what the endpoint was answering 200 to.

        An interface shown `measured: 0` reports "no measurements for this
        protein", which is a claim about a protein that does not exist. The
        old assertion kept that wording honest-looking while the answer was
        wrong, so it is replaced rather than re-pinned.
        """
        response = self.client.get("/api/sample",
                                   params={"target_id": "NOT-A-TARGET", "n": 5})
        self.assertEqual(response.status_code, 404, response.text)
        error = response.json()["error"]
        self.assertEqual(error["code"], "target_unknown")
        # Still machine-readable, which is what the original test was for: the
        # interface must be able to act on this without parsing prose.
        self.assertIn("NOT-A-TARGET", error["message"])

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
            # clone is told only that something is missing. Since the error
            # envelope landed, the command has its own field.
            error = response.json()["error"]
            self.assertEqual(error["code"], "pool_missing")
            self.assertIn("51_sampling_pool", error["fix"])
        finally:
            service.POOL_PATH, service._POOL = original_path, original_pool


class ErrorEnvelope(unittest.TestCase):
    """Every failure carries a code, a message and a tone.

    The interface switches on `code` and colours on `tone`; before this it had
    only the status code, and Pydantic's array of objects rendered as
    `[object Object]`.
    """

    @classmethod
    def setUpClass(cls) -> None:
        cls.client = client()

    def test_both_routes_report_an_unknown_target_the_same_way(self) -> None:
        """One cause, one code -- otherwise the interface branches by route.

        `/api/sample` refuses before any work and answers 404; `/api/screen`
        accepts the job and fails inside it, so the code travels in the job's
        error object instead of a status line. The shapes differ for a reason,
        but the reason must not: an interface told 'unknown target is
        target_unknown here and job_failed there' cannot act on the code at all.
        """
        sample = self.client.get("/api/sample",
                                 params={"target_id": "EGFR", "n": 5})
        self.assertEqual(sample.json()["error"]["code"], "target_unknown")

        started = self.client.post("/api/screen",
                                   json={"target_id": "EGFR", "smiles": ["CCO"]})
        self.assertEqual(started.status_code, 202, started.text)
        job_id = started.json()["job_id"]
        for _ in range(60):
            job = self.client.get(f"/api/screen/{job_id}").json()
            if job["status"] != "running":
                break
            time.sleep(0.5)
        self.assertEqual(job["status"], "error", job)
        self.assertEqual(job["error"]["code"], "target_unknown", job["error"])
        # Not danger: asking for something that does not exist is not a sign
        # the service is broken.
        self.assertEqual(job["error"]["tone"], "warn", job["error"])

    def _error(self, response) -> dict:
        body = response.json()
        self.assertIn("error", body, body)
        error = body["error"]
        for key in ("code", "message", "tone"):
            self.assertIn(key, error)
        self.assertIn(error["tone"], {"danger", "warn"})
        self.assertTrue(error["message"])
        return error

    def test_pydantic_validation_is_one_sentence(self) -> None:
        """The array of objects is the case that printed [object Object]."""
        response = self.client.get("/api/sample", params={"n": "not-a-number"})
        self.assertEqual(response.status_code, 422)
        error = self._error(response)
        self.assertEqual(error["code"], "validation")
        self.assertIn("n", error["message"])

    def test_hand_written_refusals_carry_a_code(self) -> None:
        error = self._error(self.client.get("/api/sample", params={"n": 0}))
        self.assertEqual(error["code"], "validation")

    def test_unknown_job_is_job_lost_and_reads_as_danger(self) -> None:
        response = self.client.get("/api/screen/does-not-exist")
        self.assertEqual(response.status_code, 404)
        error = self._error(response)
        self.assertEqual(error["code"], "job_lost")
        self.assertEqual(error["tone"], "danger")

    def test_unparseable_smiles_is_not_an_internal_error(self) -> None:
        response = self.client.get("/api/molecule",
                                   params={"smiles": "not a molecule"})
        self.assertEqual(response.status_code, 422)
        self.assertEqual(self._error(response)["code"], "smiles_unparseable")

    def test_unknown_route_still_gets_the_envelope(self) -> None:
        """A 404 from the router never passed through our handlers before."""
        response = self.client.get("/api/no-such-endpoint")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(self._error(response)["code"], "not_found")

    def test_oversized_batch_is_refused_with_its_own_code(self) -> None:
        response = self.client.post("/api/screen",
                                    json={"smiles": ["CCO"] * 2001})
        self.assertEqual(response.status_code, 413)
        self.assertEqual(self._error(response)["code"], "batch_too_large")


class WarmUp(unittest.TestCase):
    """The health endpoint must answer without loading anything."""

    def test_health_never_triggers_a_load(self) -> None:
        from app.backend import service

        bundle, state = service._BUNDLE, dict(service._LOAD_STATE)
        try:
            service._BUNDLE = None
            service._LOAD_STATE.update(state="loading", error=None)
            body = client().get("/api/health").json()
            self.assertEqual(body["state"], "loading")
            self.assertFalse(body["ok"])
            self.assertEqual(body["calibration"], "pending")
            # The decisive assertion: asking did not start a load.
            self.assertIsNone(service._BUNDLE)
        finally:
            service._BUNDLE = bundle
            service._LOAD_STATE.update(**state)

    def test_endpoints_say_warming_up_rather_than_broken(self) -> None:
        """A cold start and a missing artefact must not look the same."""
        from app.backend import service

        bundle, state = service._BUNDLE, dict(service._LOAD_STATE)
        registry = service.REGISTRY_PATH
        try:
            service._BUNDLE = None
            service._LOAD_STATE.update(state="loading", error=None)
            service.REGISTRY_PATH = ROOT / "models" / "does-not-exist.json"
            response = client().get("/api/targets")
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json()["error"]["code"], "warming_up")

            # Once the warm-up has failed, the same status must name the fix.
            service._LOAD_STATE.update(state="failed", error=None)
            response = client().get("/api/targets")
            self.assertEqual(response.status_code, 503)
            error = response.json()["error"]
            self.assertEqual(error["code"], "model_missing")
            self.assertIn("src/38_export_models.py", error["fix"])
        finally:
            service.REGISTRY_PATH = registry
            service._BUNDLE = bundle
            service._LOAD_STATE.update(**state)

    def test_concurrent_first_requests_load_once(self) -> None:
        """G2 recorded this as inferred from the code; it is reproduced here.

        The interface really does open health, targets and models at once, so
        two concurrent first requests were the normal case, and each used to run
        the whole loader and fit the calibrators again.
        """
        from concurrent.futures import ThreadPoolExecutor

        from app.backend import service

        bundle = service._BUNDLE
        calls: list[int] = []
        real = service._load_bundle
        try:
            def counting():
                calls.append(1)
                return real()

            service._BUNDLE = None
            service._load_bundle = counting  # type: ignore[assignment]
            with ThreadPoolExecutor(max_workers=4) as pool:
                list(pool.map(lambda _: service.get_bundle(), range(4)))
            self.assertEqual(len(calls), 1, f"loaded {len(calls)} times")
        finally:
            service._load_bundle = real  # type: ignore[assignment]
            service._BUNDLE = bundle


class RowIdentity(unittest.TestCase):
    """One output row per input row, at the caller's index.

    Two different bugs broke this and both were invisible: dropping blank lines
    renumbered everything after the gap, and chunking the batch for progress
    restarted the numbering at every chunk boundary. In each case the results
    were attached to the wrong molecules and every row still looked valid.

    Checked by mutation, not just by passing: deleting the renumbering loop in
    `main._merge` turns `test_indices_are_unique_across_chunk_boundaries` red
    with `RuntimeError: merged rows are not numbered 0..n-1`. A guard nobody has
    watched fail is not known to guard anything.
    """

    @classmethod
    def setUpClass(cls) -> None:
        if not (ROOT / "models" / "registry.json").exists():
            raise unittest.SkipTest("models/registry.json absent")
        cls.client = client()

    def _run(self, smiles: list[str]) -> dict:
        started = self.client.post("/api/screen", json={"smiles": smiles})
        self.assertEqual(started.status_code, 202, started.text)
        job_id = started.json()["job_id"]
        for _ in range(600):
            body = self.client.get(f"/api/screen/{job_id}").json()
            if body["status"] != "running":
                break
            time.sleep(0.5)
        self.assertEqual(body["status"], "done", body.get("error"))
        return body

    def test_blank_rows_keep_their_position(self) -> None:
        smiles = ["CCO", "", "   ", "CC(=O)Oc1ccccc1C(=O)O"]
        rows = self._run(smiles)["result"]["rows"]
        self.assertEqual([r["input_index"] for r in rows], [0, 1, 2, 3])
        self.assertIsNone(rows[0]["error"])
        self.assertIsNotNone(rows[1]["error"])
        self.assertIsNotNone(rows[2]["error"])
        self.assertIsNone(rows[3]["error"])

    def test_indices_are_unique_across_chunk_boundaries(self) -> None:
        """More rows than one chunk, so the merge is exercised."""
        from app.backend.main import CHUNK

        smiles = ["CCO", "CC(=O)Oc1ccccc1C(=O)O"] * CHUNK  # 2x the chunk size
        body = self._run(smiles)
        rows = body["result"]["rows"]
        self.assertEqual(len(rows), len(smiles))
        self.assertEqual([r["input_index"] for r in rows],
                         list(range(len(smiles))))
        # The aggregate has to describe the rows it ships with.
        self.assertEqual(body["result"]["n_input"], len(rows))
        self.assertEqual(body["result"]["n_scored"],
                         sum(1 for r in rows if r["error"] is None))
        # And progress reached the end rather than stopping at one chunk.
        self.assertEqual(body["n_done"], len(smiles))


class PortAgreement(unittest.TestCase):
    """The two port numbers are written in seven files and must all agree.

    Nothing here is a style preference. The service names the interface's
    origin in `allow_origins`, the interface has the service's address compiled
    in, and both CSP policies list it again -- so a port changed in four of the
    five places produces a build that starts cleanly and then fails every
    request with a CORS or CSP error, which looks like a broken model rather
    than a typo.

    The files are read as text rather than imported because what matters is the
    literal a reader and a bundler see.
    """

    @classmethod
    def setUpClass(cls) -> None:
        source = (ROOT / "run.py").read_text(encoding="utf-8")
        cls.api = int(re.search(r"^API_PORT = (\d+)$", source, re.M).group(1))
        cls.web = int(re.search(r"^WEB_PORT = (\d+)$", source, re.M).group(1))

    def _text(self, *parts: str) -> str:
        return ROOT.joinpath(*parts).read_text(encoding="utf-8")

    def test_the_two_ports_are_not_the_same(self) -> None:
        self.assertNotEqual(self.api, self.web)

    def test_cors_allows_exactly_the_interface_origin(self) -> None:
        """Both spellings of localhost, and nothing else."""
        source = self._text("app", "backend", "main.py")
        origins = re.search(r"allow_origins=\[([^\]]*)\]", source).group(1)
        self.assertEqual(
            sorted(re.findall(r"https?://[^\"']+", origins)),
            [f"http://127.0.0.1:{self.web}", f"http://localhost:{self.web}"])

    def test_the_interface_points_at_the_service(self) -> None:
        api = self._text("app", "frontend", "src", "lib", "api.ts")
        fallback = re.search(r'const fallback = "([^"]+)"', api).group(1)
        self.assertEqual(fallback, f"http://127.0.0.1:{self.api}")

    def test_both_csp_policies_allow_the_service(self) -> None:
        """Production CSP is in index.html, the dev one in vite.config.ts.

        A policy that still names the old port blocks every fetch, and the
        browser reports it only in the console -- the page just shows
        '连不上打分服务'.
        """
        for parts in (("app", "frontend", "index.html"),
                      ("app", "frontend", "vite.config.ts")):
            with self.subTest(file=parts[-1]):
                text = self._text(*parts)
                connect = re.search(r"connect-src ([^;\"]+)", text).group(1)
                self.assertIn(f"http://127.0.0.1:{self.api}", connect)
                self.assertIn(f"http://localhost:{self.api}", connect)

    def test_the_dev_csp_allows_the_hmr_websocket(self) -> None:
        """Vite's hot reload opens a websocket back to its own origin.

        Left on the old port, CSP blocks it and nothing says so on the page --
        the app still loads and still scores, only hot reload dies, which is
        the kind of breakage that gets blamed on Vite for a week. Confirmed in
        a browser that CSP really does enforce this: a websocket to an origin
        outside the policy raised a `securitypolicyviolation` event, one to
        this origin raised none.
        """
        config = self._text("app", "frontend", "vite.config.ts")
        connect = re.search(r"connect-src ([^;\"]+)", config).group(1)
        self.assertIn(f"ws://127.0.0.1:{self.web}", connect)
        self.assertIn(f"ws://localhost:{self.web}", connect)

    def test_the_interface_is_served_on_the_port_cors_allows(self) -> None:
        config = self._text("app", "frontend", "vite.config.ts")
        self.assertEqual(
            int(re.search(r"^\s*port: (\d+),", config, re.M).group(1)),
            self.web)
        package = json.loads(self._text("app", "frontend", "package.json"))
        self.assertIn(f"--port {self.web}", package["scripts"]["preview"])

    def test_no_file_still_names_the_old_defaults(self) -> None:
        """8000 and 5173 are gone from everything that has to agree.

        Checked separately from the positive assertions above: a file can name
        the right port on the line a regex looks at and the wrong one two lines
        below, in a comment or a second policy, which is how half a rename
        survives review.
        """
        for parts in (("app", "backend", "main.py"),
                      ("app", "frontend", "index.html"),
                      ("app", "frontend", "vite.config.ts"),
                      ("app", "frontend", "package.json"),
                      ("app", "frontend", "src", "lib", "api.ts"),
                      ("app", "frontend", "src", "App.tsx"),
                      ("run.py",)):
            with self.subTest(file=parts[-1]):
                text = self._text(*parts)
                for stale in (":8000", ":5173", "--port 8000", "--port 5173"):
                    self.assertNotIn(stale, text)


if __name__ == "__main__":
    unittest.main()
