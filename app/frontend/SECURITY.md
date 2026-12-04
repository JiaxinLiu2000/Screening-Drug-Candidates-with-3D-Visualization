# Security posture: orbit frontend

What this frontend does to limit damage, what it does not do, and why. Every claim points at the file that implements it. When the code and this file disagree, the code is right and this file needs fixing.

## 1. Trust boundaries

| Source | Trusted? | Handling |
|---|---|---|
| Our own bundle, served from `'self'` | Yes | The only origin allowed to run script (`script-src 'self'`). |
| Responses from the scoring API | **No** | Checked field by field in `src/lib/api.ts` before the UI sees them. The one markup payload goes through `src/lib/svg.ts`. |
| `localStorage` contents | **No** | Read back field by field in `loadPrefs()`. The user can edit it, so a value like `{theme: "<img onerror=...>"}` must never reach a DOM attribute (`src/lib/storage.ts`). |
| `VITE_API_BASE` (build-time) | Partly | `resolveBase()` accepts only `http:`/`https:` and falls back to `http://127.0.0.1:18731` for anything else. |
| User-entered SMILES | **No** | Shown only as React text. Escaped for CSV on export (§2). |

**Why "our own backend" is not a trust boundary.** The header comments of `src/lib/svg.ts` and `src/lib/api.ts` give three reasons:

- The SVG the backend returns contains the user's SMILES. RDKit writes it into `<title>`, `<desc>` and legend text. A user-controlled string that goes through a server and back into the DOM is the textbook stored-XSS pattern.
- `VITE_API_BASE` can point anywhere at build time. A misconfigured reverse proxy or a cache that mixes up responses can also deliver someone else's response here.
- RDKit is a large C++ library. Its SVG writer was not built to guarantee its output can never act as script.

Validating responses also prevents crashes, not only attacks. Arbitrary JSON would otherwise reach `toFixed()` and break the page.

## 2. XSS

**One sink.** The only place the frontend parses remote text as markup is `sanitizeSvg()` in `src/lib/svg.ts`, which handles the RDKit 2D structure SVG from `/api/molecule`. `src/ui/Viewer3D.tsx` attaches the result through DOM APIs and its comment states that it does not use `innerHTML` or `dangerouslySetInnerHTML`. A grep of `src/` found neither used as a sink. The only `innerHTML` mentions are comments. The workspace row thumbnails (`src/lib/thumbs.ts`, fetched from `/api/molecule/svg`) go through the same function and are inlined, so `img-src` stays closed to the API origin.

**Allowlist, default deny.** A fixed list of SVG elements (`svg`, `g`, `path`, `line`, `text`, `clippath`, ...) and a fixed list of presentation attributes are kept. Everything else is removed. An attribute whose name is allowed still fails if its value contains `url(`, unless the value is exactly `url(#id)`, because `fill` and similar attributes can fetch external resources. The function returns a count of removed nodes and attributes, so unexpected upstream content shows up instead of vanishing silently.

What is denied, and why (from the `ALLOWED_ATTRS` comment):

- **`on*`** (`onload`, `onclick`, ...): these run script.
- **`href` / `xlink:href`**: `<a>`, `<use>` and `<image>` can all use them to load external resources, and `javascript:` executes in some contexts. A structure diagram has no links.
- **`<use>` / `<image>`**: not in the element allowlist, because both can load external resources. A test covers this.
- **`style`**: can send requests through `background-image: url(...)`, or cover the page with `position: fixed` for clickjacking.
- **`filter` / `mask`**: both refer to other nodes in the document, which makes them a restricted form of `href`.
- **`class` / `id`**: this is a styling problem, not a security one. Foreign ids clash with the page's own selectors and foreign classes pick up app styles.

**`style` is converted, not discarded.** RDKit writes bond strokes into `style`. Removing the attribute entirely made every bond an invisible path and left only atom labels on screen; the comment records that this was seen in practice. `liftStyle()` therefore converts a fixed set of drawing declarations (`fill`, `stroke`, `stroke-width`, `opacity`, `font-*`, `text-anchor`, ...) into presentation attributes with the same names. It does this only when the value matches a character class with no function calls, other than `rgb()`/`hsl()`. Everything else, including `url(` and `expression(`, is dropped. Converting runs **before** the attribute allowlist pass, so the new attributes are checked too. We emit presentation attributes instead of keeping `style` because presentation attributes lose to the stylesheet, which lets the page recolour the diagram in dark palettes.

**Why not DOMPurify.** The header comment says it would be the right tool in general. Here we only need about ten primitives and attributes. A short allowlist we wrote can be read in full and denies by default. DOMPurify is a 45 KB dependency that allows SVG by default, and any update can loosen what it allows.

**Why not `<img src="data:image/svg+xml,...">`.** It would be safe, but `currentColor` and CSS variables do not reach inside `<img>`. In dark palettes the diagram would be a white square with black lines. Inlining plus sanitising keeps the diagram part of the page.

**What `src/lib/svg.test.ts` covers** (one `node:test` file, run by `npm test`): real-diagram primitives kept; `<script>` removed; event-handler attributes removed; `href`/`xlink:href` removed; malformed XML rejected entirely; `<use>`/`<image>` removed; safe `style` declarations converted and others dropped; `url()` inside `style` rejected; only `url(#id)` allowed in attribute values; full-size background rect removed; fixed `width`/`height` removed with `viewBox` kept; empty and bad input return a reason without throwing; oversized input rejected; namespace declarations kept.

**Other output paths.**

- *CSV export* (`toCsv` in `src/lib/csv.ts`): a cell starting with `=`, `+`, `-`, `@`, tab or CR gets a leading `'`, following OWASP guidance, because the file contains user-supplied SMILES.
- *Error display* (`src/ui/ErrorBoundary.tsx`): render failures show a short message and a retry button. They do not show the stack. Stacks contain file paths, variable names and sometimes data. They help an attacker and do nothing for the user. The stack is logged to the console (`console.error(..., info.componentStack)`).

## 3. Content Security Policy

The policy shipped in `index.html` as a `<meta>`:

```
default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' http://127.0.0.1:18731 http://localhost:18731; base-uri 'none'; form-action 'none'; object-src 'none'
```

The `index.html` comment calls the CSP the last line of defence. The first line is the allowlist plus never touching `innerHTML`. Each directive:

- `default-src 'none'`: deny everything not listed below. Load types we did not think of (object, frame, worker) are refused instead of allowed by default.
- `script-src 'self'`: only our own bundle. No `'unsafe-inline'`, so injected `<script>` cannot run. No `'unsafe-eval'`, so `eval` cannot run. The Vite production build needs neither.
- `style-src 'self' 'unsafe-inline'`: **a known loosening.** React `style` props (progress-bar widths, range-bar positions, list-reorder transforms) are inline styles and need it. The worst case is CSS injection that changes appearance or sends a request through a background image, and `img-src` limits where such requests can go.
- `img-src 'self' data: blob:`: `data:` for inline icons, `blob:` for `URL.createObjectURL` during CSV export.
- `font-src 'self'`: fonts are self-hosted (§5).
- `connect-src 'self' http://127.0.0.1:18731 http://localhost:18731`: the scoring API runs on a different port, so `'self'` alone would block it. **This must be edited** if the API moves (e.g. same-origin behind a proxy).
- `base-uri 'none'`: an injected `<base>` would redirect every relative URL.
- `form-action 'none'`: the app submits no forms, so any form action would come from an injection.
- `object-src 'none'`: plugins (Flash, applets) are a legacy XSS surface.

**`frame-ancestors` is deliberately missing from the meta.** The spec says browsers ignore it in `<meta>`. Including it would only log a console error on every load and bury real problems. Framing protection must come from a response header, either `frame-ancestors 'none'` or `X-Frame-Options: DENY`. The meta is a fallback. Production should send the policy as a header, which also supports `frame-ancestors` and `report-to` and cannot be bypassed by markup injected before the `<meta>`.

**Dev server.** `vite.config.ts` sends a CSP header in development, so a blocked resource is found during development instead of after deploy. That dev policy adds `'unsafe-inline' 'unsafe-eval'` to `script-src` and `ws://localhost:18732 ws://127.0.0.1:18732` to `connect-src` for Vite HMR, and adds `frame-ancestors 'none'`. **Never ship that policy to production.** The dev server also sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` and `Permissions-Policy: camera=(), microphone=(), geolocation=(), usb=(), payment=(), interest-cohort=()`. `index.html` additionally sets `<meta name="referrer" content="no-referrer">`.

Production builds disable sourcemaps (`build.sourcemap: false`). A public sourcemap would hand out the source and comments to anyone.

## 4. Storage

From `src/lib/storage.ts`. Every key is prefixed `orbit.` and wrapped as `{v: 1, d: ...}`. A schema mismatch is read as "nothing stored".

| Key | Store | Lifetime | Contents |
|---|---|---|---|
| `orbit.prefs` | `localStorage` | Until cleared | `theme`, `palette`, `onboarded`, `trustedOnly` |
| `orbit.history` | `sessionStorage` | Until the tab closes | Up to `HISTORY_MAX = 20` batch summaries: id, timestamp, target, counts, elapsed seconds, and a short `preview` of the submitted SMILES |

Batch history goes in `sessionStorage` on purpose. SMILES show the structures a user is researching. Keeping them on disk would mean deciding for the user that this machine may share their research direction.

**No cookies are written.** The browser attaches cookies to every same-origin request, so they only help when the server reads them. This server is stateless: no login, no session, no CSRF token. A cookie here would only expose data on the network with nobody reading it. `localStorage` is never sent automatically, so it is strictly smaller attack surface. If login is added later, the **server** should set the cookie with `HttpOnly; Secure; SameSite=Lax`, never frontend JS.

**You can check this claim.** The 「怎么读」 page (`src/pages/Help.tsx`) calls `storageReport()` and `cookieReport()`. The second reads `document.cookie` at runtime and lists cookie names, so the page shows what is actually stored, not a promise. The same panel's clear button calls `clearAll()`, which removes every `orbit.*` key from both stores.

All storage access is wrapped in try/catch. Safari private mode throws on write, and enterprise policy can disable storage. When storage fails, reads return defaults and writes are silently skipped; the UI does not go blank.

## 5. Network

- **Origins contacted:** the page's own origin, plus the one API base from `resolveBase()`. It defaults to `http://127.0.0.1:18731` and only accepts `http:`/`https:`. CSP `connect-src` enforces the same list.
- **Backend CORS** (`app/backend/main.py`): `allow_origins=["http://localhost:18732", "http://127.0.0.1:18732"]`, `allow_methods=["GET", "POST"]`. Any other origin, including a production hostname, must be added there.
- **`credentials: "omit"`** on every `fetch` (`request()` in `src/lib/api.ts`, and both structure-file fetches in `src/ui/Viewer3D.tsx`). No ambient credentials are sent even if some exist.
- **Timeouts:** every request has a timeout and an `AbortSignal`. The default is `15_000` ms, health checks use `6_000`, and job polling stops after `300_000`. A fetch without a timeout leaves the spinner running forever.
- **Retry policy:** only idempotent GETs are retried, with backoff `250 * 2 ** attempt` ms. Retries stop on cancellation and on 4xx. `POST /api/screen` is never retried, because a retry would start a second job.
- **No third-party requests.** No analytics, CDN, or remote fonts. `default-src 'none'` would block them anyway.
- **Fonts:** self-hosted in `public/fonts/` (`outfit-latin.woff2`, `outfit-latin-ext.woff2`). The latin file is preloaded with `crossorigin`.

Stale comment: the `resolveBase` comment in `src/lib/api.ts` says `structureUrl()` feeds an `<img src>`. In the current code its only callers are the two `fetch` calls in `Viewer3D.tsx`. The scheme check still matters, because the base also appears in diagnostics shown to users.

## 6. Dependency surface

Production dependencies (`package.json`, exact pins, no ranges):

| Package | Version |
|---|---|
| `3dmol` | `2.5.2` |
| `react` | `19.3.1` |
| `react-dom` | `19.3.1` |

Everything else (Vite, TypeScript, oxlint, jsdom, type packages) is a `devDependency` and is not shipped. `3dmol` is split into its own chunk (`mol3d`) and loaded only by the view that needs it.

`npm run audit` runs `npm audit --omit=dev --audit-level=moderate`, so it audits only what ships. This document does not record an audit result; run it yourself before relying on the dependency set.

## 7. Known limitations / not done

- **No authentication or authorisation.** The API is unauthenticated by design: it is a local research tool. Anyone who can reach the backend port can submit jobs and read results.
- **Backend binds localhost.** The documented start command (`python -m uvicorn app.backend.main:app --port 18731 --reload`) passes no `--host`, so uvicorn binds its default `127.0.0.1`. Exposing it beyond the machine requires adding auth first.
- **No rate limiting.** The only throttle is a per-request cap (`MAX_MOLECULES = 2000` in `app/backend/main.py`). Nothing limits request frequency, and jobs live in an in-process dictionary.
- **CSP as a header is not shipped.** The repo has only the `<meta>` fallback, the dev-server header, and the sample in §8. Without a server header there is no `frame-ancestors`, no `X-Frame-Options`, and no clickjacking protection in production.
- **`style-src 'unsafe-inline'`** stays because React inline styles need it (§3).
- **Plain HTTP.** Default addresses are `http://`. TLS is the deployer's job.
- **No CSP reporting.** No `report-to` endpoint is configured, so violations are only visible in the browser console.
- **Third-party code review.** `3dmol` parses structure files fetched from our backend. Its internals have not been audited here, and whether it needs any CSP loosening at runtime was not checked for this document.

## 8. Deploying behind a server

A minimal nginx sample for serving `dist/`. Change `connect-src` to wherever the API actually lives, and add that origin to `allow_origins` in `app/backend/main.py`. Headers are repeated in each `location` because nginx `add_header` does not inherit into a block that declares its own.

```nginx
root /srv/orbit/dist;

set $csp "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' http://127.0.0.1:18731; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'";

location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable" always;
    add_header X-Content-Type-Options "nosniff" always;
    try_files $uri =404;
}

location / {
    add_header Content-Security-Policy $csp always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "DENY" always;
    add_header Referrer-Policy "no-referrer" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), usb=(), payment=(), interest-cohort=()" always;
    add_header Cache-Control "no-cache" always;
    try_files $uri /index.html;
}
```

`/assets/` files have content-hashed names from Vite, so they can be cached as immutable. `index.html` must be revalidated every time, or users keep an old entry point that references assets that no longer exist. The CSP header matches the `<meta>` plus `frame-ancestors 'none'`. Script has neither `unsafe-inline` nor `unsafe-eval`.
