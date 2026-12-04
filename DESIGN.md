# Design

The interface's visual system as built (2026-12-04). Product truth is in
`PRODUCT.md`; structure and flow in `docs/frontend/UX_FLOW.md`; the code is
`app/frontend/src/design/` and `app/frontend/src/ui/bits.tsx`.

## Direction

Rhine Lab, taken from `RhineLab_Template.pptx` at the user's request
(2026-12-04): colours, type, logo, texture and motion all follow that deck. It
replaced the earlier 「天气预报」 skin; the forecast *idea* stays because it is
the product's information model.

- **Idea.** Everyone already reads a forecast: a probability, a range bar for
  the day, and an honest "no coverage" where the radar can't see. Each molecule
  is one forecast day.
- **Signature.** The binding range bar: the track is the anchored KIBA axis
  (p1 10.1 → p99 14.4 of the `kiba_cold_drug_seed0` test fold), the shaded
  segment is the reference IQR 11.2–11.9, the dot is the score. An untrusted
  side turns the bar into a hatched 「无预报覆盖」 strip and veils the number
  until clicked. This is the one place hatching is used for meaning.
- **Character.** A research-institute data sheet: warm grey paper with faint
  scanlines, square white cards, ink-black solid blocks, grass green for the
  leading datum, DIN titles over small green letter-spaced labels.

## Brand

`src/ui/Brand.tsx`: the Rhine Lab infinity mark (two rings crossing, the
upper-right stroke broken, + in the left ring, − in the right), the header
lockup (mark + RHINE LAB + one line of small caps), the giant outlined mark used
as a watermark (boot and "unreachable" screens), the HUD scan ring (boot, empty
workspace from 1000 px) and the footer tick ruler. `public/favicon.svg` is the
same mark.

## Colour

Two palettes, `<html data-palette>` (`app/frontend/src/design/palettes.css`);
ids stay `chalk` / `nightshift` because they are stored in users' browsers.

| role | chalk (light, default) | nightshift (dark) |
| --- | --- | --- |
| `--bg` / `--surface` / `--sunk` | `#e9e6e1` / `#f6f5f2` / `#e0dcd5` | `#111719` / `#182124` / `#0b1012` |
| `--ink` / `--ink-2` / `--ink-3` | `#080a08` / `#3f423d` / `#5e5b54` | `#eceae5` / `#b9b6ae` / `#9a978f` |
| `--accent` (fills) / `--accent-ink` (text) | `#8db33a` / `#42660f` | `#9bc24a` / `#a9cf5a` |
| `--solid` / `--on-solid` (black blocks) | `#080a08` / `#f6f5f2` | `#eceae5` / `#111719` |
| `--warn` (untrusted only) | `#b0823f`, text `#72501f` | `#d2ae74` |
| `--danger` (failures only) | `#a63325` | `#f07a6a` |
| `--ok` (in domain only) | `#5c8a1a`, text `#42660f` | `#9bc24a` |

Rules: green is the one accent and only fills (bars, nodes, markers, the primary
button's hover wipe); text in green uses `--accent-ink`. `--ok` shares the hue
because the template's green *is* "active / done", so ok always comes with a
word or shape (OK, solid cell, ■). `--warn` and `--danger` carry one meaning
each. Every text role is ≥ 4.5:1 on `--bg`, `--surface` and `--sunk`. Chart
series: `--chart-1` green leads, then ink, then greys. Images get a 1 px inset
outline of pure black / white at 10 %.

## Type

Three faces, matching the template: `--font-display` Bahnschrift (Windows) →
self-hosted Barlow (OFL, fetched only when Bahnschrift is missing) for titles,
labels, buttons and figures; `--font` the system UI face (Segoe UI / San
Francisco) for body; `--mono` Consolas for SMILES, hashes, logs, axis ticks.
CJK falls back to PingFang SC / Microsoft YaHei / Noto Sans SC. Labels above a
title (`.eyebrow`) are green 11 px caps tracked 0.18em and only carry real
information (page, count, section number); field names (`.label`) are grey
caps. Headings `text-wrap: balance`, paragraphs `pretty`, numbers
`tabular-nums`.

## Space, shape, depth

4 px spacing scale (`--sp-1` … `--sp-16`), page gutter `--pad` clamp 16–56,
content capped at `--max-w` 1680 px, 2080 px from a 2400 px viewport (topbar,
`.shell-main` and the footer share it). Corners are square: controls 2, rows 3,
panels 4, sheet 6; pills only for genuinely round things. Light depth is
shadow-as-border (`--shadow-1/2`, first layer a 1 px ring), dark depth is
surface steps plus `--edge`. Borders only for structure: dividers, tables,
inputs, selected/focus. Tables have a solid black header with light caps;
shares and progress are a hairline with a thick segment. Every page ends with
the template footer: service state ■, page n / 5 on a tick ruler, POWERED BY
RHINE LAB. Scrollbars (`base.css`) are 10 px hit areas holding a 4 px square
ink thumb that thickens on hover and turns green while dragged; inner scrollers
use `.scroller` / `.scroller-x`.

## Motion and feedback

Short durations (press 120, base 160, enter 200, exit 150, reorder 240, large
enter 320, wipe 420, chart draw 700 ms), `--ease-out` cubic-bezier(.2,0,0,1) and
`--ease-out-expo`, stagger 24 ms capped at 360 ms. Hover changes colour or
surface (behind `@media (hover: hover)`); press is `scale(0.96)`; the primary
button wipes green in from the left (the template's wipe-left). Motion explains
change: the list reorders with FLIP when the threshold, sort or filter changes,
threshold lines slide on the charts, counts tween to the exact value.

## The HUD layer

Built once in `src/ui/hud.tsx` + `src/design/hud.css`, used by every page.

- **Texture** — the template's horizontal scanlines under the page, plots, the
  empty hero and the boot screen (`--scanlines`, `.grid-bg`).
- **Decode** — titles, ids and the first line of toasts resolve from mono
  noise in ≤ 420 ms; the real text is always in a visually-hidden layer for
  screen readers. Numbers use **CountUp** instead.
- **Scan beam** — sweeps once when data arrives, loops only while something is
  really loading, and stops when it finishes.
- **Disclosure** — grid-rows + clip-path wipe, content de-blurs in, collapse
  faster than expand; every collapsible in the app uses it.
- **Charts** — mono ticks and coordinate readout under a crosshair, a lock ring
  on the focused datum, `THR` / `REF` tags on threshold and reference lines,
  entrance by scan + line draw + bar grow + point drop. Every chart is
  `role="group"` with a one-sentence summary and a hidden value list.
- **Page transitions** — same-document View Transitions on every route change:
  the topbar stays still, the new page wipes in (direction follows page order,
  back reverses it), and opening a molecule morphs the row's id block
  (`mol-<i>`) into the sheet title.
- **Boot** — the template's first slide: green gradient floor, watermark mark,
  slowly turning scan ring, the mark drawing itself, a progress bar between two
  rules, and a log of the four real start-up steps with millisecond stamps.

`prefers-reduced-motion`: every spatial animation lives inside
`@media (prefers-reduced-motion: no-preference)`; with reduce, elements render
in their final state (Decode shows the text, CountUp shows the value, no scan,
no wipe, rings still, View Transitions skipped) and colour changes stay.

## Components

Built once in `src/ui/bits.tsx` + `src/design/ui.css` and reused everywhere:
Button, IconButton, Chip, Segmented, Switch, Slider, SearchInput, TrustCells
(「毒」「合」: solid = pass, dashed hollow = fail), Veil (「域外」), RangeBar,
Sheet (dialog ≥ 768 px, bottom sheet with half/full snap below), Confirm, Menu,
Tip/Hint, Toasts, Empty, Skeleton, Progress. Hit areas are ≥ 44 px below 768 px
and on coarse pointers.

## Layout

Breakpoints 480 / 768 / 880 / 1000 / 1180 / 1440 / 2400. The workspace's empty state
is left-aligned on the same edge as the topbar brand and the results column
(search card 600 + legend card 520 from 1000, HUD ring as a third column from 1700), so running a batch does not shift
content sideways. The workspace is one column
below 1180 and two from 1180 (sticky verdict + controls left, ranked list
right); the ranked list stacks each row below a 740 px container. The molecule
sheet is two columns from 880; below that it is one column in DOM order
trust → prediction → structure → endpoints → computed → alerts → attribution
(DOM, not CSS `order`, so Tab and screen readers follow what is seen). The
reading pages 跑过的, 数从哪来, 怎么读 share one centred column of 1040 px, so
titles and card edges line up across them. 证据 starts at the topbar lockup's
left edge instead: a 168 px sticky section rail from 1180, then a card column
capped at 1180 px; below 1180 the rail becomes a horizontal scroller under the
topbar. Tables on 跑过的 / 数从哪来 stack into rows below 900 px.
