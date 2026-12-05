# 星轨 orbit — the screening interface

A React 19 + Vite 8 single-page interface over the FastAPI scoring service in
[`app/backend`](../backend). You pick a protein; it draws 50 held-out molecules
plus 3 deliberate out-of-domain controls, returns a binding score and a toxicity
risk for each, ranks them, and marks — per side — which of those numbers the
models are entitled to make. The look is the 「天气预报」 direction (light
`chalk`, dark `nightshift`), chosen on 2026-12-03 from six prototypes in
[`docs/frontend/proposals`](../../docs/frontend/proposals); the flow is
[`docs/frontend/UX_FLOW.md`](../../docs/frontend/UX_FLOW.md) v3.

Security posture — trust boundaries, the one XSS sink, the CSP, and what is
deliberately not done — is in [`SECURITY.md`](SECURITY.md).

## Run it

The backend must already be running, and the frontend must be served on
**port 18732**: that is the only non-backend origin in `allow_origins`
(`app/backend/main.py:49`). A preview server on any other port is blocked by
CORS, and the symptom is the "连不上打分服务" page while `curl` to the API
succeeds.

```bash
# terminal 1 — from the repository root
python src/47_fetch_affinity_model.py     # 236 MB release asset, sha256-checked
python -m uvicorn app.backend.main:app --port 18731

# terminal 2
cd app/frontend
npm install
npm run dev                                # http://localhost:18732
```

For the built artefact instead of the dev server:

```bash
npm run build && npm run preview           # also 18732
```

**The first request takes about 30 seconds** and every one after it takes
milliseconds. The backend deserialises a 236 MB forest into memory on first
touch. The startup screen says so once it has been waiting more than four
seconds, because a page that waits 30 seconds in silence is indistinguishable
from a page that has crashed.

## Routes

Hash routes (`src/lib/route.ts`, no router library), so the back button and
evidence links work:

| hash | what | the question it answers |
| --- | --- | --- |
| `#/` | 工作台 — empty → running → results, one screen | Which molecules come out on top, and which can't be trusted? |
| `#/m/<input_index>` | the same screen with the molecule sheet open (dialog ≥ 768 px, bottom sheet below) | Why this score, and what does it look like? |
| `#/evidence[/<id>]` | 证据 — nine measurements, one section per `id` | Where do the threshold and the warnings come from? |
| `#/history` | 跑过的 — every batch of this tab, reopenable | What did I run earlier? |
| `#/provenance` | 数从哪来 — served models, axis, calibration, sha256 | Which models produced these numbers? |
| `#/help` | 怎么读 — glossary, shortcuts, local storage | What does this word mean? |

Keys: `/` focuses the protein search, `?` opens help; in the sheet `↑/↓` or
`J/K` step through the list in its current order, `R` toggles 揭晓实测值, `Esc`
closes. Keys are ignored while focus is in a text field.

## Startup

`src/lib/useBoot.ts` runs four named steps in sequence and shows each one's
state. Steps are serial rather than parallel because they genuinely depend on
each other: if the service is down, the last three fail for the same reason, and
three identical errors are worse than one useful one.

| step | fetches | on failure |
| --- | --- | --- |
| 连上打分服务 | `/api/health` | The app does not render. A page that draws but cannot compute anything is more confusing than one sentence saying what to run. |
| 确认模型载好了 | `/api/models` | Recorded and shown; the app still opens. |
| 取蛋白清单 | `/api/targets` | Recorded and shown; the app still opens. |
| 取蛋白名字 | `/targets.json` (see below) | The app opens and falls back to accession numbers, saying so. A missing gene name must not stop you scoring anything. |

The health probe gets `COLD_TIMEOUT_MS = 90_000`. The first version gave it six
seconds, so every cold start reported "连不上打分服务" while the service was
loading normally.

Progress is the count of finished steps, never an invented percentage: a fake
progress bar keeps moving after the thing behind it has stopped.

### Where the protein names come from

`/api/targets` returns `{target_id, dim}` and nothing else. Neither field is
usable: an accession says nothing to a reader, and `dim` is the embedding width
(1280 for all 229), so printing it where a measured-pair count belongs dresses
an unrelated number up as evidence. Gene symbols and per-target measured counts
live in `data/processed/kiba_target_catalogue.json`, built by
`src/46_target_catalogue.py`.

`catalogue-plugin.ts` serves that file directly — in dev from memory, in a build
emitted as `targets.json`. It is **not** copied into `public/`: that was the
first version, and a committed copy means regenerating the catalogue leaves the
interface serving the old one silently, with no test that would notice. A
missing or malformed input fails the build, and the build prints the target
count and the file's sha256.

This is a stopgap. The right fix is for `list_targets()` to join the catalogue
server-side, written up as **G3** in
[`docs/frontend/BACKEND_GAPS.md`](../../docs/frontend/BACKEND_GAPS.md) — a
backend change, so it is the project owner's call.

### Where the 50 example molecules come from

Same arrangement, one file further along: `data/processed/demo_examples.json`
(built by `src/56_demo_examples.py`) is served by `examples-plugin.ts` as
`/demo-examples.json`, validated field by field in `src/lib/examples.ts`, and
rendered by `src/pages/workspace/Examples.tsx` inside the launch card. It is
loaded by that panel, not by `useBoot`: nothing on the screen depends on it, so
a failure costs the examples and nothing else.

The 「位姿已就绪」 mark comes from `/api/predicted-pose/cached`, never from the
file's own `dockable` flag. The flag says which molecules *may* be docked ahead
of a demo; only the API knows which ones actually were. A mark that outran the
disk would promise an instant pocket view and then spend eight minutes docking
in front of an audience.

### The instant demo batch

`Launch.tsx` fetches `/api/demo-batch` once on mount. When everything in the
SMILES box is in that prebuilt batch and the chosen target matches it, the
primary button becomes 「打开这 N 个的预存结果 · 即时」 and clicking it is one
local `setBatch` — no job, no polling, no network (measured: 451 ms from click
to a rendered board for all 50, against 43.2 s for a real run on a
just-started server).

A subset counts: 「全选 50 个」 and 「只要 49 个有位姿的」 sit next to each
other and both have to be instant, so `src/lib/demo.ts` slices the prebuilt
rows and renumbers them against the box's order. One molecule that is not in
the batch voids the whole thing and the button goes back to 「跑框里这 N 个」 —
a table whose rows came from two different computations would be worse than
a wait.

## Layout rules

**The page scrolls; the answer does not move.** The v2 rule "the page never
scrolls" is gone: a batch is 53 rows and the reader should be able to scroll
through them like a forecast list. From 1180 px the workspace is two columns —
the 「今日」 verdict card and the controls stay sticky on the left, the ranked
list scrolls on the right — so the verdict and the threshold are always next to
the rows they judge. Below that the controls collapse behind one toggle row.

**The molecule is a layer, not a page.** `#/m/<i>` keeps the workspace mounted
underneath (`App.tsx` routes both hashes to `WorkspacePage`), so closing the
sheet returns to the same scroll position, sort and filters. Stepping follows
`store.listOrder`, the order the reader is actually looking at.

**Docking never blocks the ranking.** The run is sample → score → results.
Vina docking (~47 s) starts only from the 口袋 view of one molecule, with
progress and cancel; a prewarm starts it only after the sheet has stayed open on
an EGFR row for 1.5 s.

**Row thumbnails are fetched, not `<img>`-linked.** CSP `img-src` does not allow
the API origin, so `src/lib/thumbs.ts` fetches `/api/molecule/svg`, runs it
through the same sanitiser as the detail view and inlines it — lazily, at most 3
in flight, cached by SMILES, and only when the list is ≥ 860 px wide.

## Where the numbers come from

**The axis** (`src/lib/scale.ts`): median `11.5`, quartiles `11.2–11.9`,
`73.6%` within ±`0.6`, track `10.1–14.4`. These are the `kiba_cold_drug_seed0`
**test** fold — the fold the served model was fitted and scored on. The axis
reference has to share a source with the accuracy in the report, or the two
describe different populations. The track is that fold's p1 `10.1000` to p99
`14.4002`; a score beyond it is clamped to the end of the bar.

**Trust is two judgements, not one** (`src/lib/trust.ts`). Toxicity and binding
are different models with different training sets, so a molecule can resemble
one and not the other. Folding them into a single boolean produced a page that
said "6 / 10 个可以信" above a list where one row was marked trusted: the
heading read the backend's `n_in_domain`, which counts toxicity only
(`service.screen()` in `app/backend/service.py`), while the row marks required both. Neither was
wrong; the page said two things at once. Now every row carries both judgements
and the page states which one it is talking about.

**The threshold re-judges live.** It sits in the results controls, not in a
settings page. When it equals the threshold the batch was scored at, the
backend's `in_domain` is used as is; when it differs, the row is re-judged as
`nn_tanimoto >= threshold`. The split exists because the backend compares
before it rounds similarity to 4 places, so re-comparing the rounded value would
flip rows sitting exactly on the boundary (`trust.test.ts`).

## Code splitting

Pages are `lazy()`. Skeletons live in `src/ui/skeletons.tsx` and the axis
constants in `src/lib/scale.ts` for one reason: if the shell imported them from
a page module, that static import would pull the page back into the entry chunk
and the dynamic import would do nothing (Rollup says `INEFFECTIVE_DYNAMIC_IMPORT`).

Measured from `dist/assets` after `npm run build` (2026-12-03):

| chunk | raw | gzip | loaded |
| --- | ---: | ---: | --- |
| `mol3d` | 560.08 kB | 159.80 kB | only with the molecule sheet's 3D / 口袋 views |
| `react` | 218.23 kB | 68.14 kB | first load |
| `index` (shell) | 61.04 kB | 20.98 kB | first load |
| `index.css` | 64.39 kB | 13.15 kB | first load |
| `Workspace` | 29.23 kB | 11.12 kB | first load (prefetched while booting) |
| `Molecule` | 40.23 kB | 13.77 kB | prefetched once a batch exists |
| `Evidence` | 47.92 kB | 16.29 kB | on demand |
| `Provenance` | 6.98 kB | 2.78 kB | on demand |
| `Help` | 5.72 kB | 2.69 kB | on demand |
| `History` | 3.98 kB | 1.78 kB | on demand |

The 3D library is most of the built JavaScript and most visits never open a 3D
view. Leaving it in the entry chunk would make everyone pay for it.

Type follows the Rhine Lab template: headings, labels and figures use
Bahnschrift (ships with Windows); elsewhere they fall back to self-hosted Barlow
(`public/fonts/`, Latin 400/500/600/700, OFL, ~22 KB each, fetched only when
Bahnschrift is missing) because CSP `font-src` is `'self'`. Body text uses the
system UI face (Segoe UI / San Francisco), mono is Consolas. CJK falls back to
the system stack (PingFang SC / Microsoft YaHei / Noto Sans SC) — shipping a
Chinese webfont is 2–8 MB, larger than the entire application.

## Scripts

| script | runs |
| --- | --- |
| `npm run dev` | Vite dev server on 18732, with security headers set in `vite.config.ts` |
| `npm run build` | `tsc -b` then `vite build` |
| `npm run preview` | serves `dist/` on 18732 |
| `npm run typecheck` | `tsc --noEmit` over `src` |
| `npm run lint` | `oxlint src` |
| `npm test` | `node --test src/lib/*.test.ts` — SVG sanitiser, storage + palette migration, trust re-judging, evidence data |
| `npm run check` | typecheck + lint + test + build |
| `npm run audit` | `npm audit --omit=dev --audit-level=moderate` |

## Language

English is the default; the button at the far right of the top bar (「中文」 /
`EN`) switches every visible string, including `aria-label`s, toasts, chart
summaries and `document.title`, and the choice is saved in `orbit.prefs`.
`public/boot-palette.js` sets `<html lang>` before first paint.

- `src/lib/i18n.tsx`: `useLang()`, `useT({ en, zh })`, `pick()` for non-React
  code, `plural()`, and the `Msgs<T>` type that makes the compiler reject a
  Chinese dictionary missing a key the English one has.
- `src/i18n/`: one dictionary per area (`common`, `shell`, `trust`, `api`,
  `workspace`, `molecule`, `docs`, `evidence`). `common.ts` is the shared
  glossary (Target, Threshold, Tox · Bind, Applicability map, the 12 endpoint
  names…); strings with numbers are functions, so every figure still comes
  from data.
- `src/lib/i18n.test.ts` fails if any English string contains a CJK
  character. Text the backend writes itself (model descriptions, the
  attribution method, PDBbind notes) is shown as sent.

## Design tokens

Two layers, in load order (`src/main.tsx`): `tokens.css` (type scale, 4 px
spacing, radii, motion, font stacks) and `palettes.css` (colour roles for
`chalk` and `nightshift`), then `base.css`, `ui.css`, `hud.css` (the shared
Rhine Lab HUD layer: scanline texture, green wipe on the primary button, decode,
scan, disclosure, chart HUD, boot ring —
see `DESIGN.md`), `shell.css` and one file
per page area. Components use role variables only (`--bg`, `--surface`,
`--ink`, `--ink-2`, `--ink-3`, `--accent`, `--warn`, …) — no hex literals.
`<html data-palette>` picks the palette, `data-scheme="light|dark"` carries the
few differences a variable cannot express. `public/boot-palette.js` applies the
saved choice before first paint and migrates the six palettes of the previous
design (light four → `chalk`, dark two → `nightshift`).

**Three reserved colours.** `--ok`, `--warn` and `--danger` mean exactly one
thing each — in domain / do not trust / something failed — and are forbidden as
decoration or chart series. This is why the 2D depiction is recoloured to a
single ink and the attribution highlights to the accent: RDKit draws oxygen in
literal red and highlights in amber, and a red or amber atom in a palette where
those mean "do not trust" tells the reader something false.

## Accessibility

Each verified in the source, not assumed:

- Skip link as the first tab stop — `.skip` in `shell.css`, rendered in `App.tsx`.
- Visible keyboard focus via `:focus-visible` (`base.css`).
- The ranked list is keyboard-operable: `↑/↓` move between rows, `Enter` opens the sheet.
- The molecule sheet and dialogs trap focus, make the page behind them `inert`, close on `Esc` and give focus back to whatever opened them (`Sheet` in `src/ui/bits.tsx`).
- `prefers-reduced-motion` turns off every CSS transition and animation (`base.css`); the JS-driven list reorder and number tweens check the same query.
- Hit areas grow to 44 px below 768 px and on coarse pointers (`--hit` in `base.css`).
- Toasts are in an `aria-live="polite"` region (`Toasts` in `src/ui/bits.tsx`).
- Icons are `aria-hidden` by default and only take a label when they carry meaning alone (`src/ui/Icon.tsx`).
- `<noscript>` explains what is needed and points at the API for people who will not enable it (`index.html`).

## Known gaps

- The batch size limit is a constant in two places — `MAX_MOLECULES` here and in `app/backend/main.py`. The frontend had 500 while the backend had 2000, so the UI disabled the button for batches the service would have accepted. Both are 2000 now; the service should report it instead. Written up in [`docs/frontend/BACKEND_GAPS.md`](../../docs/frontend/BACKEND_GAPS.md).
- Rows whose binding or risk is missing keep their row with the reason and draw an empty (hatched) bar; they are not given an invented position.
- The catalogue is baked into the build, so a deployment whose backend uses a different split would still serve these counts. G3 fixes that properly.
- `clip-path` is stripped along with `id`. Keeping it without ids produces a dangling reference, and a dangling `clip-path` in SVG clips the element to nothing — the rule could only ever make the diagram vanish. RDKit's 2D output contains no `clipPath` (measured: 0 occurrences).
- Batches live in `sessionStorage` (at most 8, oldest dropped first), so they survive a reload and can be reopened from 跑过的, but disappear with the tab.
- Only EGFR has local structures; for the other 228 proteins the 口袋 view says so instead of drawing a pocket.
