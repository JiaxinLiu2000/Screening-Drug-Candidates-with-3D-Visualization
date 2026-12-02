# 星轨 orbit — the screening interface

A React 19 + Vite 8 single-page interface over the FastAPI scoring service in
[`app/backend`](../backend). You give it a batch of molecules and a protein; it
returns a binding score and a toxicity risk for each, draws them as a ring
around the protein, and marks which of those numbers the models are entitled to
make. The design direction was chosen from six side-by-side mock-ups in
[`docs/frontend/mockup`](../../docs/frontend/mockup) before any of this was
written.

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

## The six pages

| id | label | the question it answers |
| --- | --- | --- |
| `submit` | 投入 | Which protein, and which molecules? |
| `results` | 结果 | Is this batch any good, and which one is best? |
| `molecule` | 单体 | What is this molecule, and why would it stick? |
| `history` | 跑过的 | What did I run earlier in this tab? |
| `models` | 数从哪来 | Which models produced these numbers, and how well do they do? |
| `help` | 怎么读 | What does this word mean, and what is stored on my machine? |

`1` / `2` / `3` jump to the first three; `?` opens help. The handler ignores
keys while focus is in a text field (`src/App.tsx`), so typing `1?3` into the
molecule box types `1?3`.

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

## Layout rules

**The page never scrolls.** `body` is `overflow: hidden` and the shell is a
`100dvh` grid of top bar / main / status bar. Only elements that opt in with
`.scroll` scroll — the ranking, the long reference pages. Changing page swaps
the whole view with a transition rather than appending content below.

**The submit view is a backdrop, not a form.** An empty `Ring` fills the area,
the headline and the single button sit over its centre, and the proteins are a
wrapping row of chips underneath. Two rules follow from that and are easy to
undo by accident: the ring must keep `pointer-events: none` or it swallows
every click meant for the button, and the chips must be their own grid row
rather than absolutely positioned over the ring, where they collided with its
binding ticks.

This view used to be a two-column form with a protein list, a SMILES textarea
and a threshold slider, which is why the paragraphs below talk about panels
that eat the remaining height. The textarea is gone (`UX_FLOW.md` §4: manual
SMILES entry was removed on 2026-11-28) and the threshold knob moved to the
help page, so the only panel left with that problem is the ranking.

**`.panel.grow` and `.fill`.** Panels are `align-content: start` so a short
panel is not stretched down a whole column. But some panels contain one child
that must eat the remaining height — the ranking list. That is declared per
panel, not defaulted.

They use flex, not `grid-template-rows`. A row template has to know how many
children there are, and these panels have a child count that varies with state:
the empty state and the footnote are both conditional. Getting the count wrong
drops the last child into an implicit row on top of the previous one — which is
exactly how a search box once ended up covering the first protein row. Flex
only needs to know which child grows (`src/design/orbit.css`).

**Circles have to stay circular.** `.orb` sizes to the shorter axis with
`min(100cqw, 100cqh)` inside an `.orb-slot` container. The obvious
`height: 100%` + `aspect-ratio: 1` + `max-width: 100%` silently produces an
ellipse as soon as the cell is taller than it is wide, which is what happened
when the 2D depiction took a column of its own.

## Where the numbers come from

**The axis** (`src/lib/scale.ts`): median `11.5`, quartiles `11.2–11.9`,
`73.6%` within ±`0.6`, range `10.0–14.5`. These are the `kiba_cold_drug_seed0`
**test** fold — the fold the served model was fitted and scored on. The axis
reference has to share a source with the accuracy in the report, or the two
describe different populations. The range comes from that fold's p1 `10.1000`
and p99 `14.4002`, so it covers about 98%; anything beyond is clamped to the rim
and marked `!` rather than drawn outside the plot, because a point past the axis
still reads as data.

**Trust is two judgements, not one** (`src/lib/trust.ts`). Toxicity and binding
are different models with different training sets, so a molecule can resemble
one and not the other. Folding them into a single boolean produced a page that
said "6 / 10 个可以信" above a list where one row was marked trusted: the
heading read the backend's `n_in_domain`, which counts toxicity only
(`service.screen()` in `app/backend/service.py`), while the row marks required both. Neither was
wrong; the page said two things at once. Now every row carries both judgements
and the page states which one it is talking about.

## Code splitting

Pages are `lazy()`. Skeletons live in `src/ui/skeletons.tsx` and the axis
constants in `src/lib/scale.ts` for one reason: if the shell imported them from
a page module, that static import would pull the page back into the entry chunk
and the dynamic import would do nothing (Rollup says `INEFFECTIVE_DYNAMIC_IMPORT`).

Measured from `dist/assets` after `npm run build`:

| chunk | raw | gzip | loaded |
| --- | ---: | ---: | --- |
| `mol3d` | 560.08 kB | 159.80 kB | only on 单体 |
| `react` | 218.22 kB | 68.14 kB | first load |
| `index` (shell) | 34.81 kB | 12.42 kB | first load |
| `index.css` | 41.94 kB | 9.18 kB | first load |
| `Molecule` | 14.19 kB | 5.49 kB | on demand |
| `Results` | 9.50 kB | 4.00 kB | on demand |
| `Submit` | 8.07 kB | 3.53 kB | on demand |
| `Help` | 5.35 kB | 2.55 kB | on demand |
| `Provenance` | 5.32 kB | 2.27 kB | on demand |
| `History` | 2.63 kB | 1.25 kB | on demand |
| `trust` | 0.42 kB | 0.26 kB | shared |

The 3D library is 56% of the built JavaScript and three of the six pages never
need it. Leaving it in the entry chunk would make everyone pay for a page they
may not open.

### Measured, not assumed

Headless Chromium, cache disabled, `npm run preview`, backend already warm.
Numbers are what the browser reported, from `PerformanceResourceTiming`:

| | |
| --- | ---: |
| First load, transferred (compressed, incl. document) | **131.7 kB** |
| First contentful paint | **108 ms** |
| DOM interactive | 27 ms |
| Shell ready — all four boot steps plus the API round trips | **137 ms** |
| Opening 单体 → both 3D views rendered | **514 ms** |
| …of which 3Dmol | 155.2 kB in 19 ms |

The first load pulls `react` (66.1 kB), the Latin font subset (31.8 kB), the
shell (12.4 kB), the stylesheet (9.2 kB), the catalogue (5.2 kB) and the 投入
chunk (3.7 kB). `mol3d` is **absent** from that list, which is the whole point
of the split.

Two caveats, so the numbers are not read as more than they are. The API calls do
not appear in resource timing at all: they are cross-origin and the backend
sends no `Timing-Allow-Origin`, so the browser reports a transfer size of zero
for them. And "backend already warm" is doing real work in the shell-ready
figure — measured cold, the first `/api/health` took over 6 seconds (it blew a
6-second probe timeout, which is why the timeout is now 90) and the first
`/api/molecule` took **16.42 s** against **0.07 s** warm. The startup screen
exists for that first request, not for this measurement.

Fonts are self-hosted (`public/fonts/`, Outfit variable, 47 KB for both
subsets). CJK falls back to the system stack — shipping a Chinese webfont is
2–8 MB, larger than the entire application.

## Scripts

| script | runs |
| --- | --- |
| `npm run dev` | Vite dev server on 18732, with security headers set in `vite.config.ts` |
| `npm run build` | `tsc -b` then `vite build` |
| `npm run preview` | serves `dist/` on 18732 |
| `npm run typecheck` | `tsc --noEmit` over `src` |
| `npm run lint` | `oxlint src` |
| `npm test` | `node --test src/lib/svg.test.ts` — 14 cases over the SVG sanitiser |
| `npm run check` | typecheck + lint + test + build |
| `npm run audit` | `npm audit --omit=dev --audit-level=moderate` |

## Design tokens

Three layers, in load order: `tokens.css` defines the semantic variables,
`palettes.css` overrides them per palette, `orbit.css` consumes them. Components
use semantic variables only — no hex literals, no raw `--c-*`.

Six palettes × light/dark, switched by `data-palette` and `data-theme` on
`<html>`. Verified across all twelve combinations that no element renders its
own background colour as its text colour.

**Three reserved colours.** `--sem-ok`, `--sem-warn` and `--sem-danger` mean
exactly one thing: *can this number be trusted*. They are forbidden as
decoration, as brand colour, and as chart series — chart series have their own
`--chart-1..6`, chosen to avoid red, amber and green hues so they cannot be
mistaken for the reserved three. This is why the 2D depiction is recoloured to
the foreground colour: RDKit draws oxygen in literal red, and a red atom in a
palette where red means "do not trust" tells the reader something false.

## Accessibility

Each verified in the source, not assumed:

- Skip link as the first tab stop — `.skip` in `orbit.css`, rendered in `App.tsx`.
- Visible keyboard focus via `:focus-visible`, so mouse clicks do not draw a ring but keyboard navigation does (`orbit.css`).
- The ring chart is focusable and takes arrow keys to move between points, Enter/Space to select (`src/ui/Ring.tsx`). Without it the chart does not exist for keyboard users.
- Focus trap plus Escape and focus restore in drawer and modal (`useTrap` in `src/ui/bits.tsx`). An untrapped overlay lets keyboard users tab onto the page behind it and operate controls they cannot see.
- `prefers-reduced-motion` collapses every duration and offset to zero in `tokens.css`, and stops the skeleton shimmer in `orbit.css`.
- Toasts are in an `aria-live="polite"` region (`App.tsx`).
- Icons are `aria-hidden` by default and only take a label when they carry meaning alone (`src/ui/Icon.tsx`).
- `<noscript>` explains what is needed and points at the API for people who will not enable it (`index.html`).

## Known gaps

- The batch size limit is a constant in two places — `MAX_MOLECULES` here and in `app/backend/main.py`. The frontend had 500 while the backend had 2000, so the UI disabled the button for batches the service would have accepted. Both are 2000 now; the service should report it instead. Written up in [`docs/frontend/BACKEND_GAPS.md`](../../docs/frontend/BACKEND_GAPS.md).
- The ring plots binding against risk; rows missing either value are skipped by the chart and kept in the table with their own reason. They are not given an invented coordinate.
- The catalogue is baked into the build, so a deployment whose backend uses a different split would still serve these counts. G3 fixes that properly.
- `clip-path` is stripped along with `id`. Keeping it without ids produces a dangling reference, and a dangling `clip-path` in SVG clips the element to nothing — the rule could only ever make the diagram vanish. RDKit's 2D output contains no `clipPath` (measured: 0 occurrences).
- Batch history is a summary only and lives in `sessionStorage`, so it disappears with the tab. Reopening a past batch means re-running it.
