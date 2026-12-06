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


class PredictedPose(unittest.TestCase):
    """GET /api/predicted-pose -- the only place this product shows a pose.

    The panel's whole claim is "this is where *this* molecule sits in *this*
    protein". Both halves of that are checked here, because a pose returned for
    a near-miss molecule would look exactly as convincing as a correct one.
    """

    #: The EGFR inhibitor co-crystallised in 3POZ, written non-canonically on
    #: purpose: the lookup keys on InChIKey, so a different spelling of the
    #: same compound must still match.
    LIGAND = "CC(C)(O)CC(=O)NCCn1ccc2ncnc(Nc3ccc(Oc4cccc(C(F)(F)F)c4)c(Cl)c3)c21"

    @classmethod
    def setUpClass(cls) -> None:
        cls.client = client()

    def _pose(self, smiles: str, target_id: str):
        response = self.client.get("/api/predicted-pose",
                                   params={"smiles": smiles, "target_id": target_id})
        self.assertEqual(response.status_code, 200)
        return response.json()["pose"]

    def test_the_archived_pose_is_returned_for_that_pair_only(self) -> None:
        self.assertIsNotNone(self._pose(self.LIGAND, "P00533"))
        # Same protein, different molecule, and a molecule that *is* docked but
        # against a protein this archive says nothing about.
        self.assertIsNone(self._pose("CCO", "P00533"))
        self.assertIsNone(self._pose(self.LIGAND, "P24941"))

    def test_the_served_pose_is_the_one_the_numbers_describe(self) -> None:
        """The RMSD and PoseBusters counts belong to specific coordinates.

        Serving any other coordinates under them is the quietest way this
        panel could lie, so the endpoint hashes the file it is about to send
        against the archive and refuses rather than guesses. Checked here end
        to end because a line-ending rewrite on checkout already broke it once.
        """
        import csv
        import hashlib

        pose = self._pose(self.LIGAND, "P00533")
        served = self.client.get(pose["ligand"])
        self.assertEqual(served.status_code, 200)

        archive = ROOT / "results" / "egfr_three_complex_archive" / "diffdock_per_pose.csv"
        with archive.open(encoding="utf-8", newline="") as handle:
            row = next(r for r in csv.DictReader(handle)
                       if r["pdb_id"] == "3POZ" and r["rank"] == "1")
        self.assertEqual(hashlib.sha256(served.content).hexdigest(), row["pose_sha256"])
        self.assertEqual(pose["posebusters_checks_passed"], int(row["pb_checks_passed"]))
        self.assertAlmostEqual(pose["rmsd_angstrom"], float(row["rmsd_A"]), places=2)

    def test_an_unknown_asset_is_refused_in_the_error_envelope(self) -> None:
        response = self.client.get("/api/predicted-pose/9XYZ/receptor")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["error"]["code"], "pose_asset_none")


class PrebuiltDemoBatch(unittest.TestCase):
    """GET /api/demo-batch -- the launch screen's shortcut past a cold start.

    The file is built in a temp directory, so none of this needs the real
    prebuild to have run. What is tested is the refusal rule: the batch is a
    frozen copy of a computation, and the moment its inputs move it must stop
    being served rather than be shown under today's label.
    """

    SMILES = ["CCO", "CCN"]

    @classmethod
    def setUpClass(cls) -> None:
        cls.client = client()

    def setUp(self) -> None:
        import tempfile
        from unittest import mock

        from app.backend import demo_batch

        self.demo_batch = demo_batch
        self._tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self._tmp.name)
        self.examples = self.dir / "demo_examples.json"
        self.registry = self.dir / "registry.json"
        self.examples.write_text('{"examples": []}', encoding="utf-8")
        self.registry.write_text('{"models": []}', encoding="utf-8")
        for patch in (mock.patch.object(demo_batch, "PATH", self.dir / "demo_batch.json"),
                      mock.patch.object(demo_batch, "EXAMPLES", self.examples),
                      mock.patch.object(demo_batch, "REGISTRY", self.registry)):
            patch.start()
            self.addCleanup(patch.stop)
        self.addCleanup(self._tmp.cleanup)
        self._reset()
        self.addCleanup(self._reset)

    def _reset(self) -> None:
        self.demo_batch._STAMP, self.demo_batch._PARSED = None, None

    def _row(self, index: int) -> dict:
        return {"input_index": index, "smiles": self.SMILES[index], "error": None,
                "affinity_kiba_score": 11.0 + index, "toxicity_risk_max": 0.3,
                "applicability_toxicity": {"nn_tanimoto": 0.5, "nn_index": 0,
                                           "in_domain": True, "advice": ""},
                "applicability_affinity": None}

    def _build(self, **overrides) -> None:
        doc = {
            "generated_by": "src/59_prebuild_demo_batch.py",
            "generated_at": "2026-01-01T00:00:00+00:00", "seconds": 1.5,
            "target_id": "P00533", "domain_threshold": 0.4,
            "smiles": list(self.SMILES),
            "examples_sha256": self.demo_batch.digest(self.examples),
            "registry_sha256": self.demo_batch.digest(self.registry),
            "result": {"n_input": 2, "n_scored": 2, "n_in_domain": 2,
                       "target_id": "P00533", "domain_threshold": 0.4,
                       "affinity_unit": "KIBA", "toxicity_primary": "calibrated",
                       "endpoints": ["NR-AR"],
                       "rows": [self._row(0), self._row(1)]},
        }
        doc.update(overrides)
        self.demo_batch.PATH.write_text(json.dumps(doc), encoding="utf-8")

    def _get(self) -> dict | None:
        response = self.client.get("/api/demo-batch")
        self.assertEqual(response.status_code, 200)
        return response.json()["batch"]

    def test_a_fresh_batch_is_served_with_its_rows(self) -> None:
        self._build()
        batch = self._get()
        self.assertEqual(batch["target_id"], "P00533")
        self.assertEqual(batch["smiles"], self.SMILES)
        self.assertEqual([r["smiles"] for r in batch["result"]["rows"]], self.SMILES)

    def test_retrained_models_make_the_batch_invisible(self) -> None:
        """The scores belong to one set of weights, not to the molecules."""
        self._build()
        self.registry.write_text('{"models": ["retrained"]}', encoding="utf-8")
        self._reset()
        self.assertIsNone(self._get())

    def test_an_edited_demo_set_makes_the_batch_invisible(self) -> None:
        self._build()
        self.examples.write_text('{"examples": ["changed"]}', encoding="utf-8")
        self._reset()
        self.assertIsNone(self._get())

    def test_rows_that_do_not_match_their_molecules_are_refused(self) -> None:
        """A row at the wrong index is one molecule's scores under another's name."""
        self._build()
        doc = json.loads(self.demo_batch.PATH.read_text(encoding="utf-8"))
        doc["result"]["rows"][1]["smiles"] = "c1ccccc1"
        self.demo_batch.PATH.write_text(json.dumps(doc), encoding="utf-8")
        self._reset()
        self.assertIsNone(self._get())

    def test_an_absent_file_is_an_ordinary_empty_answer(self) -> None:
        """A fresh clone has no prebuilt batch; the button runs the real job."""
        self.assertIsNone(self._get())


class PrebuiltPose(unittest.TestCase):
    """The demo's prebuilt EGFR poses, served from a cache built in a temp dir.

    The real cache takes hours to produce and is absent on a fresh clone, so
    every test here builds its own and none requires the prebuild to have run.
    """

    SMILES = "CCOc1ccccc1"

    @classmethod
    def setUpClass(cls) -> None:
        from rdkit import Chem

        cls.client = client()
        cls.key = Chem.MolToInchiKey(Chem.MolFromSmiles(cls.SMILES))
        cls.sdf = b"fixture\n  not a real pose\n$$$$\n"

    def setUp(self) -> None:
        import tempfile
        from unittest import mock

        from app.backend import pose_cache

        self.pose_cache = pose_cache
        self._tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self._tmp.name)
        patch = mock.patch.object(pose_cache, "DIR", self.dir)
        patch.start()
        self.addCleanup(patch.stop)
        self.addCleanup(self._tmp.cleanup)
        self._reset()
        self.addCleanup(self._reset)

    def _reset(self) -> None:
        self.pose_cache._STAMP, self.pose_cache._PARSED = None, {}

    def _build(self, sha256: str | None = None) -> None:
        import hashlib

        (self.dir / f"{self.key}.sdf").write_bytes(self.sdf)
        manifest = {
            "generated_by": "src/57_prebuild_demo_poses.py", "image": "fixture",
            "backend": "docker-cuda", "target": "P00533", "receptor_pdb": "3POZ",
            "poses": {self.key: {
                "slug": "fixture", "name": "Fixture", "smiles": self.SMILES,
                "method": "DiffDock-L (10 poses)", "rank": 1, "confidence": -0.5,
                "posebusters_valid": True, "posebusters_checks_passed": 18,
                "posebusters_checks_total": 19,
                "search": "blind whole-protein; no pocket supplied",
                "sdf": f"{self.key}.sdf",
                "sha256": sha256 or hashlib.sha256(self.sdf).hexdigest(),
                "seconds": 1.0, "generated_at": "2026-01-01T00:00:00+00:00"}}}
        (self.dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")

    def _get(self, smiles: str, target_id: str):
        response = self.client.get("/api/predicted-pose",
                                   params={"smiles": smiles, "target_id": target_id})
        self.assertEqual(response.status_code, 200)
        return response.json()["pose"]

    def test_a_cached_pair_is_served_as_prebuilt_without_an_rmsd(self) -> None:
        """`prebuilt` is not `archive`: there is no crystal, so no RMSD.

        A number here would be invented, and the pose must be offered only
        for the protein it was docked into.
        """
        self._build()
        pose = self._get(self.SMILES, "P00533")
        self.assertEqual(pose["source"], "prebuilt")
        self.assertIsNone(pose["rmsd_angstrom"])
        self.assertEqual(pose["pdb_id"], "3POZ")
        self.assertEqual(pose["ligand"], f"/api/predicted-pose/cached/{self.key}/ligand")
        self.assertEqual(pose["receptor"], "/api/predicted-pose/3POZ/receptor")
        self.assertEqual(pose["posebusters_checks_total"], 19)
        self.assertIsNone(self._get(self.SMILES, "P24941"))
        served = self.client.get(pose["ligand"])
        self.assertEqual(served.status_code, 200)
        self.assertEqual(served.content, self.sdf)

    def test_a_tampered_sdf_is_refused_not_served(self) -> None:
        """The confidence and PoseBusters counts describe one set of coordinates."""
        self._build()
        (self.dir / f"{self.key}.sdf").write_bytes(self.sdf + b"tampered")
        response = self.client.get(f"/api/predicted-pose/cached/{self.key}/ligand")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["error"]["code"], "pose_asset_modified")

    def test_an_unknown_key_is_a_404_in_the_error_envelope(self) -> None:
        self._build()
        response = self.client.get("/api/predicted-pose/cached/AAAAAAAAAAAAAA-BBBBBBBBBB-C/ligand")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["error"]["code"], "pose_asset_none")

    def test_the_cached_listing_is_exactly_the_cached_keys(self) -> None:
        """The launch screen says "instant pose" for precisely these molecules."""
        self._build()
        listing = self.client.get("/api/predicted-pose/cached").json()
        self.assertEqual(listing["inchikeys"], [self.key])
        self.assertEqual(listing["receptor_pdb"], "3POZ")
        self.assertEqual(listing["target"], "P00533")
        self.assertEqual(listing["backend"], "docker-cuda")

    def test_an_empty_cache_changes_nothing_else(self) -> None:
        """A fresh clone has no cache: no error, no pose, archive still works."""
        self.assertFalse(any(self.dir.iterdir()))
        self.assertIsNone(self._get(self.SMILES, "P00533"))
        listing = self.client.get("/api/predicted-pose/cached")
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(listing.json()["inchikeys"], [])
        archived = self._get(PredictedPose.LIGAND, "P00533")
        self.assertEqual(archived["source"], "archive")
        self.assertIsNotNone(archived["rmsd_angstrom"])

    def test_a_malformed_manifest_is_refused_loudly(self) -> None:
        (self.dir / "manifest.json").write_text('{"poses": {"x": 1}}', encoding="utf-8")
        response = self.client.get("/api/predicted-pose/cached")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["error"]["code"], "pose_cache_malformed")

    def test_a_manifest_finished_while_serving_is_picked_up(self) -> None:
        """No restart after the prebuild completes."""
        self.assertEqual(self.client.get("/api/predicted-pose/cached").json()["inchikeys"], [])
        self._build()
        self.assertEqual(self.client.get("/api/predicted-pose/cached").json()["inchikeys"],
                         [self.key])

    def test_the_button_hands_back_the_prebuilt_pose_instead_of_docking(self) -> None:
        """The panel and the button answer the same question about one molecule.

        `POST /api/pose-jobs` used to start a ten-minute container even while
        the panel beside it was already showing a prebuilt pose for that exact
        molecule. A cached molecule now comes back as a finished job, which
        also means it works on a host with no docker at all.
        """
        self._build()
        response = self.client.post("/api/pose-jobs",
                                    json={"smiles": self.SMILES, "target_id": "P00533"})
        self.assertEqual(response.status_code, 202)
        job_id = response.json()["job_id"]
        self.assertEqual(response.json()["status"], "done")

        job = self.client.get(f"/api/pose-jobs/{job_id}").json()
        self.assertEqual(job["status"], "done")
        self.assertEqual(job["pose"]["source"], "prebuilt")
        self.assertIsNone(job["pose"]["rmsd_angstrom"])
        self.assertEqual(self.client.get(job["pose"]["ligand"]).content, self.sdf)


class PrebuiltVinaPose(unittest.TestCase):
    """The demo's prebuilt pocket poses, served instead of a 47 s Vina run.

    `service.dock` is called directly: going through `/api/dock` would start a
    thread, and the point of every test here is that *no* docking happens. The
    Vina binary is pointed at a path that does not exist, so any test that
    reaches the live path fails with a message naming it.
    """

    SMILES = "CCOc1ccccc1"
    PDB = "1M17"

    @classmethod
    def setUpClass(cls) -> None:
        from rdkit import Chem

        from app.backend import service

        cls.service = service
        cls.key = Chem.MolToInchiKey(Chem.MolFromSmiles(cls.SMILES))
        cls.molblock = "fixture\n  not a real pose\nM  END\n"

    def setUp(self) -> None:
        import tempfile
        from unittest import mock

        from tox21lib import docking as dk

        from app.backend import vina_cache

        self.vina_cache = vina_cache
        self.dk = dk
        self._tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self._tmp.name)
        for patch in (mock.patch.object(vina_cache, "DIR", self.dir),
                      mock.patch.object(dk, "VINA_EXE", self.dir / "no-vina.exe")):
            patch.start()
            self.addCleanup(patch.stop)
        self.addCleanup(self._tmp.cleanup)
        self._reset()
        self.addCleanup(self._reset)

    def _reset(self) -> None:
        self.vina_cache._STAMP, self.vina_cache._PARSED = None, {}

    def _build(self, **overrides) -> None:
        import hashlib

        name = f"{self.key}_{self.PDB}"
        # Bytes, not text: `write_text` would turn "\n" into "\r\n" on Windows
        # and the manifest hash would no longer describe the file.
        (self.dir / f"{name}.mol").write_bytes(self.molblock.encode("utf-8"))
        manifest = {
            "generated_by": "src/58_prebuild_demo_vina.py",
            "vina_version": self.dk.VINA_VERSION,
            "exhaustiveness": self.dk.EXHAUSTIVENESS,
            "seed": self.service.DOCK_VINA_SEED,
            "poses": {name: {
                "slug": "fixture", "name": "Fixture", "smiles": self.SMILES,
                "pdb_id": self.PDB, "vina_score": -7.5, "n_poses": 9,
                "all_scores": [-7.5, -7.1], "molblock": f"{name}.mol",
                "sha256": hashlib.sha256(self.molblock.encode()).hexdigest(),
                "seconds": 46.0, "generated_at": "2026-01-01T00:00:00+00:00"}}}
        manifest.update(overrides)
        (self.dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")

    def test_a_cached_pair_is_served_without_running_vina(self) -> None:
        self._build()
        result = self.service.dock(self.SMILES, self.PDB)
        self.assertEqual(result["source"], "prebuilt")
        self.assertEqual(result["molblock"], self.molblock)
        self.assertEqual(result["vina_score"], -7.5)
        self.assertEqual(result["pdb_id"], self.PDB)
        self.assertEqual(result["seed"], self.service.DOCK_VINA_SEED)

    def test_a_cache_built_with_other_settings_is_not_served(self) -> None:
        """The quoted 52.8% / 78.5% success rates belong to one configuration."""
        self._build(exhaustiveness=self.dk.EXHAUSTIVENESS + 24)
        with self.assertRaises(self.service.ServiceError) as caught:
            self.service.dock(self.SMILES, self.PDB)
        self.assertIn("no-vina.exe", str(caught.exception))

    def test_a_tampered_molblock_is_not_served_under_its_score(self) -> None:
        self._build()
        (self.dir / f"{self.key}_{self.PDB}.mol").write_text("edited\nM  END\n",
                                                             encoding="utf-8")
        with self.assertRaises(self.service.ServiceError) as caught:
            self.service.dock(self.SMILES, self.PDB)
        self.assertIn("no-vina.exe", str(caught.exception))

    def test_a_pose_for_another_pocket_is_not_reused(self) -> None:
        """1M17 and 4HJO are different boxes; one pose is not both answers."""
        self._build()
        with self.assertRaises(self.service.ServiceError) as caught:
            self.service.dock(self.SMILES, "4HJO")
        self.assertIn("no-vina.exe", str(caught.exception))



class MoleculeThreshold(unittest.TestCase):
    """GET /api/molecule -- the detail page judges at the caller's threshold."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.client = client()

    def test_the_verdict_follows_the_requested_threshold(self) -> None:
        """Same molecule, two thresholds, two verdicts.

        Before the parameter existed the detail page always used 0.4, so a row
        the results table called out of domain could open a page calling it in
        domain. Neither number was wrong; they answered different questions,
        which is worse than a wrong number because nothing looks broken.
        """
        smiles = "CCOc1ccccc1"
        lenient = self.client.get("/api/molecule",
                                  params={"smiles": smiles, "domain_threshold": 0.0})
        strict = self.client.get("/api/molecule",
                                 params={"smiles": smiles, "domain_threshold": 1.0})
        self.assertEqual((lenient.status_code, strict.status_code), (200, 200))
        lenient_neighbour = lenient.json()["nearest_training_neighbour"]
        strict_neighbour = strict.json()["nearest_training_neighbour"]
        self.assertTrue(lenient_neighbour["in_domain"])
        self.assertFalse(strict_neighbour["in_domain"])
        # The distance itself is a property of the molecule, not of the
        # threshold, so it must not move with it.
        self.assertEqual(lenient_neighbour["tanimoto"], strict_neighbour["tanimoto"])

    def test_a_threshold_outside_zero_to_one_is_refused(self) -> None:
        response = self.client.get("/api/molecule",
                                   params={"smiles": "CCO", "domain_threshold": 2})
        self.assertEqual(response.status_code, 422)
        self.assertIn("error", response.json())

    def test_highlighted_atoms_index_the_depicted_molecule(self) -> None:
        """The amber atoms in the drawing are addressed by index.

        An index past the end of the molecule would highlight nothing and say
        nothing, and the only visible symptom would be a picture that looks
        slightly different from the table beside it.
        """
        response = self.client.get("/api/molecule",
                                   params={"smiles": "CC(=O)Nc1ccc(O)cc1"})
        detail = response.json()
        attribution = detail["attribution"]
        if "error" in attribution:
            self.skipTest(f"attribution unavailable: {attribution['error']}")
        highlighted = attribution["highlighted_atoms"]
        self.assertLessEqual(len(highlighted), 5)
        self.assertTrue(all(0 <= i < detail["n_atoms"] for i in highlighted))
        self.assertEqual(len(set(highlighted)), len(highlighted))
        # Ordered by how much the atom mattered, strongest first.
        weights = [attribution["max_per_atom"][i] for i in highlighted]
        self.assertEqual(weights, sorted(weights, reverse=True))
        self.assertTrue(all(w > 0 for w in weights))


class PoseJobs(unittest.TestCase):
    """POST /api/pose-jobs -- refusals, which are most of what it does.

    The successful path needs a 7 GB container and tens of minutes of CPU, so
    it is exercised by hand rather than here. What is tested is every way the
    endpoint says no, because those run on every host and are what a user
    without a docking worker will actually meet.
    """

    @classmethod
    def setUpClass(cls) -> None:
        cls.client = client()

    def test_a_protein_without_a_receptor_is_refused(self) -> None:
        response = self.client.post("/api/pose-jobs",
                                    json={"smiles": "CCO", "target_id": "P24941"})
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["error"]["code"], "pose_target_unsupported")

    def test_availability_names_the_backend_it_would_use(self) -> None:
        """Enabled or not, the answer has to carry the expected wait.

        CPU docking takes tens of minutes against about a minute on a GPU. A
        button that does not say which one it is about to do reads as frozen.
        """
        state = self.client.get("/api/pose-jobs/availability").json()
        self.assertIn(state["backend"], {None, "docker-cpu", "docker-cuda"})
        if state["enabled"]:
            self.assertGreater(state["typical_seconds"], 0)
        else:
            self.assertTrue(state["note"])

    def test_an_unknown_job_is_reported_as_lost_not_missing(self) -> None:
        response = self.client.get("/api/pose-jobs/" + "0" * 32)
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["error"]["code"], "job_lost")


class PoseIdentity(unittest.TestCase):
    """What counts as "the molecule that was submitted" for a returned pose.

    This is the gate between a picture of the user's compound and a picture of
    something else wearing its label, and it is the only part of the docking
    path that runs without the container.
    """

    #: Submitted without a stereocentre, as the demo set has it.
    IBUPROFEN = "CC(C)Cc1ccc(C(C)C(=O)O)cc1"
    #: Pyrotinib, whose acrylamide E is explicit, and its Z isomer.
    PYROTINIB = ("CCOc1cc2ncc(C#N)c(Nc3ccc(OCc4ccccn4)c(Cl)c3)c2cc1"
                 "NC(=O)/C=C/[C@H]1CCCN1C")
    PYROTINIB_Z = ("CCOc1cc2ncc(C#N)c(Nc3ccc(OCc4ccccn4)c(Cl)c3)c2cc1"
                   "NC(=O)/C=C\\[C@H]1CCCN1C")

    @classmethod
    def setUpClass(cls) -> None:
        from rdkit import Chem

        from app.backend import pose_jobs

        cls.Chem = Chem
        # A plain function stored on the class would bind as a method.
        cls.refusal = staticmethod(pose_jobs._identity_refusal)

    def mol(self, smiles: str):
        return self.Chem.MolFromSmiles(smiles)

    def test_an_enantiomer_of_an_unspecified_submission_is_the_molecule(self) -> None:
        """A SMILES with no stereocentre denotes both enantiomers.

        DiffDock builds a 3D conformer, which necessarily has one of them.
        Refusing it would reject every racemic drug in the demo set.
        """
        pose = self.mol("CC(C)Cc1ccc([C@@H](C)C(=O)O)cc1")
        self.assertIsNone(self.refusal(self.IBUPROFEN, pose))

    def test_a_stereoisomer_of_a_specified_submission_is_refused(self) -> None:
        """The label says (E); a (Z) pose under it would be a different drug."""
        pose = self.mol(self.PYROTINIB_Z)
        self.assertNotEqual(self.Chem.MolToInchiKey(pose),
                            self.Chem.MolToInchiKey(self.mol(self.PYROTINIB)))
        message = self.refusal(self.PYROTINIB, pose)
        self.assertIn("different stereoisomer", message or "")

    def test_another_compound_is_refused_whatever_its_stereochemistry(self) -> None:
        self.assertIn("different skeleton",
                      self.refusal(self.IBUPROFEN, self.mol("CC(=O)Oc1ccccc1C(=O)O")) or "")

    def test_the_submitted_molecule_passes(self) -> None:
        self.assertIsNone(self.refusal(self.PYROTINIB, self.mol(self.PYROTINIB)))


class Interactions(unittest.TestCase):
    """POST /api/interactions -- what holds the ligand in the pocket.

    The criteria are geometric, so the test is a known answer rather than a
    smoke check: every quinazoline EGFR inhibitor hydrogen-bonds to the hinge
    backbone amide, and both archived co-crystals must reproduce it. A change
    to a cutoff that loses that bond is a regression even if the endpoint
    still returns 200.
    """

    #: The hinge residue, in the numbering each structure uses.
    HINGE = {"1M17": "Met769", "4HJO": "Met769", "3POZ": "Met793"}

    @classmethod
    def setUpClass(cls) -> None:
        cls.c = client()

    def post(self, pdb_id: str, source: str, molblock: str):
        return self.c.post("/api/interactions", json={
            "pdb_id": pdb_id, "source": source, "molblock": molblock})

    def crystal(self, pdb_id: str) -> str:
        return (ROOT / "receptors" / f"{pdb_id}_ligand.sdf").read_text()

    def test_both_co_crystals_find_the_hinge_hydrogen_bond(self) -> None:
        for pdb_id in ("1M17", "4HJO"):
            with self.subTest(pdb_id=pdb_id):
                r = self.post(pdb_id, "structure", self.crystal(pdb_id))
                self.assertEqual(r.status_code, 200, r.text)
                hbonds = {c["label"] for c in r.json()["contacts"]
                          if c["kind"] == "hbond"}
                self.assertIn(self.HINGE[pdb_id], hbonds)

    def test_a_hydrogen_bond_carries_a_distance_and_an_angle(self) -> None:
        """A bond reported without its angle is a polar contact mislabelled."""
        r = self.post("1M17", "structure", self.crystal("1M17"))
        for c in r.json()["contacts"]:
            with self.subTest(kind=c["kind"], label=c["label"]):
                self.assertLessEqual(c["distance"], 6.0)
                if c["kind"] == "hbond":
                    self.assertIsNotNone(c["angle"])
                    self.assertGreaterEqual(c["angle"], 130.0)
                    self.assertLessEqual(c["distance"], 3.5)

    def test_a_rotatable_donor_is_never_called_a_hydrogen_bond(self) -> None:
        """Serine, threonine, tyrosine and lysine hydrogens are not placed, so
        no angle exists and the contact may only be reported as polar."""
        r = self.post("1M17", "structure", self.crystal("1M17"))
        for c in r.json()["contacts"]:
            if c["note"] == "rotatable donor":
                self.assertEqual(c["kind"], "polar")
                self.assertIsNone(c["angle"])

    def test_the_residue_summary_matches_the_contacts(self) -> None:
        body = self.post("4HJO", "structure", self.crystal("4HJO")).json()
        from_contacts = {(c["chain"], c["resi"]) for c in body["contacts"]}
        from_summary = {(r["chain"], r["resi"]) for r in body["residues"]}
        self.assertEqual(from_contacts, from_summary)
        self.assertEqual(body["n_contacts"], len(body["contacts"]))

    def test_ligand_atom_indices_stay_inside_the_molblock(self) -> None:
        """The viewer maps these onto its own atom array; an index past the end
        silently highlights nothing."""
        molblock = self.crystal("1M17")
        n_atoms = int(molblock.splitlines()[3][:3])
        for c in self.post("1M17", "structure", molblock).json()["contacts"]:
            for i in c["ligand_atoms"]:
                self.assertLess(i, n_atoms)

    def test_an_unknown_structure_is_404_and_a_bad_molblock_is_422(self) -> None:
        self.assertEqual(self.post("ZZZZ", "structure", self.crystal("1M17"))
                         .status_code, 404)
        self.assertEqual(self.post("1M17", "structure", "not chemistry")
                         .status_code, 422)

    def test_an_unknown_receptor_source_is_refused(self) -> None:
        """Only the two routes that serve receptors may be named, so no request
        can ask for contacts against a file the reader is not looking at."""
        self.assertEqual(self.post("1M17", "../../etc", self.crystal("1M17"))
                         .status_code, 422)


if __name__ == "__main__":
    unittest.main()
