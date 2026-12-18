# FIMbench GUI: Developer's Guide

A handoff guide for the developer who takes over the FIMbench GUI. It covers what the
[README](../README.md) and [CLAUDE.md](../CLAUDE.md) don't: how the app fits into the
wider FIM ecosystem, how a change gets to production, and what is still open.

> **Status (2026-12-15):** complete, written for the December 2026 handoff. It describes
> `main` at commit `7e2eaa7` plus the open branches listed in §7.
>
> The README and CLAUDE.md are partly out of date. They still describe a local MinIO mirror
> and an unwired Return Period filter (see [§7.2](#72-known-issues-and-tech-debt-not-ticketed)). Where
> they disagree with this guide, trust this guide and the code.

## Contents

0. [Read me first](#0-read-me-first)
1. [The FIM ecosystem](#1-the-fim-ecosystem)
2. [Local development setup](#2-local-development-setup)
3. [Code tour](#3-code-tour)
4. [Testing and quality](#4-testing-and-quality)
5. [Shipping a change](#5-shipping-a-change)
6. [Project management](#6-project-management)
7. [Open work and known issues](#7-open-work-and-known-issues)
8. [History and decisions](#8-history-and-decisions)

[Appendix](#appendix): glossary, links, access checklist

---

## 0. Read me first

### What FIMbench is

FIMbench GUI is a read-only web viewer for the **FIMbench** benchmark dataset of Flood
Inundation Maps (FIMs), which the University of Alabama (UA) team produces for CIROH. Users
filter benchmark FIMs by tier, state, HUC8, date and return period. They see them on a map
and in a table, download the raster (`.tif`), AOI (`.gpkg`) and metadata (`.json`), and can
send a benchmark to **FIMeval** for evaluation.

It is a React/TypeScript single-page app built with Vite, wrapped in a thin Tethys Platform 4
(Django) app. There is no database and no login. All data is read in the browser straight
from the UA team's public S3 bucket.

| What | Where |
|---|---|
| Source code | https://github.com/Aquaveo/fimbench-gui (`main` is the release branch) |
| Production | https://fimbench.tethys.ciroh.org/ (standalone Tethys site) |
| Production static assets | Built JS/CSS uploaded to S3 at deploy time, e.g. `https://ciroh-portal-assets.s3.amazonaws.com/static/fimbench_gui/frontend/main.js`. The folder itself returns 403 (S3 doesn't allow listing); individual files load. |
| Deployment repo | https://github.com/CIROH-UA/tethysportal-ciroh (`deploy/fimbench/`, submodule `apps/fimbench`) |
| Data | `https://sdmlab.s3.amazonaws.com/FIM_Database/` (UA team's bucket) |
| Tickets | OpenProject, https://scrum.aquaveo.com, parent work package [22176](https://scrum.aquaveo.com/work_packages/22176) |
| Sister app | FIMeval: https://fimeval.tethys.ciroh.org/, repo https://github.com/Aquaveo/tethysapp-fimeval-gui |

### First-day checklist

Ask your lead (Nathan Swain) for any of these you don't have:

- [ ] Write access to `Aquaveo/fimbench-gui` (and `Aquaveo/tethysapp-fimeval-gui` if you take FIMeval too)
- [ ] A GitHub account that can open issues on `CIROH-UA/tethysportal-ciroh` (needed to request deploys)
- [ ] An OpenProject account on scrum.aquaveo.com and an API token if you script it (see §6)
- [ ] An invite to the FIM Ecosystem demo meetings with the UA team
- [ ] A local checkout that builds and passes tests. See §2.

You **don't** need AWS credentials. The data bucket is public-read, and the production build
and deploy run in the portal repo's GitHub Actions.

### Who to ask about what

| Topic | Person |
|---|---|
| Priorities, PR review and merging, ticket billing | Nathan Swain (Aquaveo, project architect; merges PRs to `main`) |
| Production deploys, the portal repo, Dockerfiles | Gio (GitHub `romer8`), handing over to James |
| Technical questions on the UA side, including catalog and metadata changes | Supath Dhital (UA), the main technical contact for FIMbench from December 2026. Dipsikha Devi, who maintained the catalog, left UA that month. |
| FIMbench science, methodology, the manuscript | Dr. Sagy Cohen, Dr. Anupal Baruah, Supath Dhital (UA) |

Email addresses for the UA team are in the [README](../README.md#contact).

---

## 1. The FIM ecosystem

FIMbench is one of three CIROH apps that Aquaveo builds for the UA team:

```
 FIMsim                  FIMbench (this repo)              FIMeval
 simulate a flood   ──►  browse benchmark FIMs     ──►     score candidate FIMs
 (FIM modeling)          from the UA S3 bucket   "Run in   against a benchmark
                                                 FIMeval"  (CSI, bootstrap, ...)
```

- **FIMbench** (this repo) is a catalog viewer only. It has no compute.
- **FIMeval** ([`Aquaveo/tethysapp-fimeval-gui`](https://github.com/Aquaveo/tethysapp-fimeval-gui))
  takes a benchmark FIM and one or more candidate FIMs and computes evaluation metrics.
  It requires a portal login.
- **FIMsim** produces simulated FIMs. It has no direct link to FIMbench today. Its
  feedback comes up in the same ecosystem meetings, so expect to hear about it.

All three live on the CIROH Tethys portal infrastructure. Each one runs as **its own
standalone Tethys site** with its own hostname, not as an app under
`tethys.ciroh.org/apps/...`.

### 1.1 The FIMbench → FIMeval handoff

Every table row and map popup has a **Run in FIMeval** button. It opens:

```
https://fimeval.tethys.ciroh.org/handoff/fimeval-gui/run-evaluation/
    ?benchmark_url=<URL-encoded public .tif URL>
    &benchmark_name=<site_id>
```

| Side | Code | Notes |
|---|---|---|
| FIMbench (sender) | [`reactapp/src/utils/fimevalHandoff.ts`](../reactapp/src/utils/fimevalHandoff.ts) + tests | Pure URL builder. The query parameter names and the path are a **contract** with FIMeval, so don't rename them on one side only. |
| FIMeval (receiver) | Tethys `HandoffHandler` named `run-evaluation` in the FIMeval repo (merged in its PR #30) | Downloads the `.tif` from S3, stages it, and opens the New Evaluation wizard with the benchmark loaded. It only accepts hosts in its `handoff_allowed_hosts` setting (default `sdmlab.s3.amazonaws.com`). |

**The FIMeval host is baked in at build time.** `fimevalOrigin()` reads
`VITE_FIMEVAL_ORIGIN` and falls back to the page's own origin, which is right for a
multi-app portal. Local dev gets it from the committed `reactapp/.env.development` (§2.5), and
production sets it in the portal Dockerfile (§5.3). If FIMeval
ever moves to a new hostname, FIMbench must be **rebuilt and redeployed**. Changing a runtime
setting is not enough.

Anonymous users who click the button land on FIMeval's login page, which then forwards them
to the handoff. That is expected.

### 1.2 The data side

The UA team owns all of the data. Dipsikha Devi maintained it until leaving UA in December 2026; ask Supath Dhital who maintains it now. FIMbench reads three things,
all public, from `https://sdmlab.s3.amazonaws.com/FIM_Database/`:

| Data | Path | Read by |
|---|---|---|
| Catalog: one record per FIM (tier, centroid, bbox, states, HUC8s, dates, recurrence, platform, file names) | `FIM_Viz/catalog_core.json` | `CATALOG_URL` in `reactapp/components/Map.tsx` |
| Vector tiles of the FIM extents (source layer `fim_extents`) | `FIM_Viz/tiles/{z}/{x}/{y}.pbf` | tile source in `Map.tsx` |
| Per-FIM files: `<name>_BM.tif`, `<name>_AOI.gpkg`, `<name>_metadata.json` | derived from the catalog `file_name` | `reactapp/src/utils/minio.ts` (old name, but it now points at S3) |

Things to know about the data:

- **The schema can change without warning.** On 2026-10-22 ("catalog v3") the UA team
  renamed every metadata JSON key, switched recurrence values from text to numbers, added a
  `platform` field, and renamed 69 files. The app broke quietly: values went missing, but
  nothing errored. Fixes were PRs #27, #31 and #32. When the UA team says they've updated
  the catalog, re-check the live site.
- The table, popup and filters read **only the catalog**. The metadata JSON is fetched only
  for the Info modal (description and references) and the `.json` export.
- Tiers: `Tier_1`, `Tier_2`, `Tier_3`, `FEMA_BLE` (formerly Tier 4), `HWM`. Tier colors are listed in
  CLAUDE.md.
- To ask the UA team for a catalog change, send Supath one consolidated list. That
  worked better than a stream of small requests.

---

## 2. Local development setup

The app was developed on Windows 11 + WSL2 (Ubuntu 24.04), and it runs the same way on plain Linux or macOS.

### 2.1 Prerequisites

| Tool | Notes |
|---|---|
| Git and the GitHub CLI (`gh`) | `gh` is handy for PRs and for filing deploy issues |
| Node.js | A current release. The dev machine ran Node 25 |
| Conda (Miniconda) | Only needed to run the app inside Tethys (§2.3) |
| Tethys Platform 4 | Installed into a conda env, e.g. `conda create -n tethys -c conda-forge tethys-platform` and then `tethys gen portal_config` / `tethys db configure`. Follow the Tethys 4 docs |

### 2.2 Frontend only (this is how most work gets done)

```sh
git clone https://github.com/Aquaveo/fimbench-gui.git
cd fimbench-gui/reactapp
npm install
npm run dev            # http://localhost:5173
```

You don't need Tethys for this. The catalog, tiles and downloads all come straight from the public S3 bucket (§1.2), and Vite hot-reloads as you edit.

The dev server has three harmless quirks:

- **Broken logo images.** The header and footer images are served by Tethys under `/static/fimbench_gui/`, and Vite has no Tethys behind it.
- **502 errors in the console.** `vite.config.ts` proxies `/apps` to Tethys on `:8000`, so those requests fail when Tethys isn't running.
- **"Run in FIMeval" goes to the live FIMeval site**, not a local one. `reactapp/.env.development` points it there (§2.5). If the button does nothing, you're on a branch from before PR [#35](https://github.com/Aquaveo/fimbench-gui/pull/35): add the variable yourself (below) and restart Vite.

### 2.3 Inside Tethys (to test the Python side)

```sh
conda activate tethys
cd fimbench-gui
tethys install -d          # dev install. It asks for the four custom settings (below)
cd reactapp && npm run build && cd ..    # builds into tethysapp/fimbench_gui/public/frontend/
tethys manage start        # http://localhost:8000/apps/fimbench-gui/
```

The four custom settings (`s3_allowed_host`, `s3_bucket_url`, `s3_catalog_key`, `s3_viz_tiles`) are marked required, but the frontend doesn't read them (§7.2). Any non-empty value works. The real values are the sensible choice: `sdmlab.s3.amazonaws.com`, `https://sdmlab.s3.amazonaws.com/FIM_Database`, `FIM_Viz/catalog_core.json`, and `https://sdmlab.s3.amazonaws.com/FIM_Database/FIM_Viz/tiles/{z}/{x}/{y}.pbf`.

### 2.4 Reproducing the production build

Production builds differently from a local build (§5.3). To see exactly what users get:

```sh
cd reactapp
VITE_FIMEVAL_ORIGIN=https://fimeval.tethys.ciroh.org npm run build -- --base=/
npm run preview -- --base=/        # http://localhost:4173
```

Images under `/static/` will still be broken. In production those paths are rewritten to the S3 static host.

### 2.5 Environment variables

Only one variable matters, and the repo sets it for you in dev mode:

```sh
# reactapp/.env.development (committed; loaded by `npm run dev` only)
VITE_FIMEVAL_ORIGIN=https://fimeval.tethys.ciroh.org   # the "Run in FIMeval" target
```

Production builds and tests don't load that file. Production gets the variable from the
Dockerfile (§5.3). For personal overrides, use `reactapp/.env.development.local` or
`reactapp/.env`; both are gitignored. Vite lets `.env.development` beat `.env`, so in dev mode only
`.env.development.local` can override the committed value.

| Variable | Used? | What it does |
|---|---|---|
| `VITE_FIMEVAL_ORIGIN` | **Yes** | Origin for "Run in FIMeval" links. Without it the link uses the page's own origin. Baked in at build time |
| `VITE_TETHYS_BASE_URL`, `VITE_BUCKET_URL`, `VITE_CATALOG_KEY`, `VITE_VIZ_TILES`, `VITE_VIZ_TILES_LOCATION` | No | Left over from the MinIO era. Older `.env` files have them, but no code reads them |

Vite reads `.env` **only at startup**, so restart `npm run dev` after editing it.

### 2.6 Ports

| Service | Port |
|---|---|
| Vite dev server | 5173 |
| `vite preview` | 4173 |
| Tethys / Django | 8000 |

The README and CLAUDE.md also list MinIO on 9000. That is no longer needed.

---

## 3. Code tour

### 3.1 Layout

```
fimbench-gui/
├── reactapp/                      # the actual app (React 19 + TypeScript + Vite)
│   ├── components/                # big UI pieces (note: outside src/)
│   │   ├── Map.tsx                # MapLibre map, catalog fetch, layers, popups, selection (~1000 lines)
│   │   ├── FIMTable.tsx           # results table, Info modal, downloads, bulk zip (~700 lines)
│   │   ├── FilterSidebar.tsx      # tier / HUC8 / state / date / return period filters
│   │   ├── HeaderBar.tsx, Footer.tsx, WelcomeModal.tsx, ColorblindToggle.tsx, TierBadge.tsx
│   │   └── DownloadIcon.tsx       # inline SVG icons for buttons
│   └── src/
│       ├── main.tsx               # router: "/" → App, "/docs" → DocsPage
│       ├── App.tsx                # top-level state and layout (sidebar | map / table split)
│       ├── DocsPage.tsx           # the in-app Documentation page (static content)
│       ├── types/                 # CatalogRecord (catalog.ts), FIMRecord (fimRecord.ts), Filters
│       ├── utils/                 # pure logic, each with a *.test.ts next to it
│       ├── context/               # colorMode (colorblind palette), download (bulk download progress)
│       └── config.ts, theme.ts    # config.ts is mostly dead code (§7.2)
└── tethysapp/fimbench_gui/        # thin Tethys wrapper
    ├── app.py                     # app registration + custom settings
    ├── controllers.py             # home() serves the SPA; tile_proxy() is legacy
    ├── templates/fimbench_gui/index.html
    ├── scripts/                   # one-off data utilities from the MinIO era (download, tiles, COG)
    └── tests/tests.py             # Django tests for the two controllers
```

### 3.2 How data flows

```
catalog_core.json (S3) ──fetch once──► Map.tsx  catalogRef (all ~200 records)
                                          │
        FilterSidebar ──filters──► App ──►│ recordMatchesFilters()  (utils/filters.ts)
                                          │   ├─ centroid GeoJSON source  ← filtered records
                                          │   └─ map.setFilter('fim-layer') on the vector tiles
                                          │
                       on map idle/move:  queryRenderedFeatures → unique CatalogRecords
                                          │
                          onFeaturesChange ▼
                                App.visibleFeatures ──► FIMTable  (recordFromCatalog → FIMRecord rows)
```

Points to know:

- **The table only lists what the map currently shows.** It is fed from `queryRenderedFeatures`, so panning or zooming changes the rows. That is by design ("results in the current view"). It is also why filter changes have to wait for the map to go idle (fixed in PRs #22 and #29).
- **Two map layers share one tier color scheme.** Centroids (`centroids-layer`, GeoJSON built from the catalog) show at low zoom, and extent polygons (`fim-layer`, vector tiles) show at high zoom, with a crossfade between zoom 7 and 8.
- **Selection** is a `Set` of `site_id`s held in `App.tsx`. Clicks on the map and on table rows both update it. Non-selected features fade to gray.
- **Catalog first, metadata JSON only on demand.** The table, popup and filters read only the catalog. The per-record `_metadata.json` is fetched only for the Info modal and the `.json` export. Keep it that way: one catalog fetch is fast, and 200 metadata fetches are not.
- **Bulk download** zips up to 10 records in the browser (`DOWNLOAD_CAP` in `FIMTable.tsx`, JSZip). For more, the UI points users to the FIMeval Python API. Its progress lives in `context/download.tsx` so it survives navigating to `/docs`.

### 3.3 Key types and utilities

| File | What it holds |
|---|---|
| `src/types/catalog.ts` | `CatalogRecord`: one catalog entry, typed loosely because the upstream schema drifts. `isValidHuc8`, `toHuc8Array` |
| `src/types/fimRecord.ts` | `FIMRecord`: the shape a table row and the Info modal use |
| `src/utils/recordFromCatalog.ts` | `CatalogRecord` → `FIMRecord`. `PLATFORM_BY_TIER` is the fallback for records without `platform` |
| `src/utils/filters.ts` | All filter logic: `recordMatchesFilters`, state parsing (`COUNTRY_TOKENS` drops `USA`/`MX`), strict `YYYY-MM-DD` dates, return period |
| `src/utils/minio.ts` | Builds the `.tif`, `_metadata.json` and `_AOI.gpkg` URLs from a record. The name is historical: it points at S3 |
| `src/utils/eventMagnitude.ts` | The popup's "Event magnitude" row from the catalog's recurrence and discharge fields |
| `src/utils/fimevalHandoff.ts` | The "Run in FIMeval" URL (§1.1) |
| `src/utils/tierColors.ts` | Tier colors: the default palette and the colorblind-safe one |
| `src/utils/pagination.ts`, `toggle.ts`, `dateFormat.ts`, `contrast.ts` | Small helpers |

### 3.4 Where to make common changes

| Change | Where |
|---|---|
| A new catalog field in the table or popup | Add it to `CatalogRecord` → map it in `recordFromCatalog` (and `FIMRecord`) → table column in `FIMTable.tsx` and/or popup row in `Map.tsx` (`buildClickPopupHtml`) |
| A new filter | `types/filters.ts` (type + default) → UI in `FilterSidebar.tsx` → logic in `recordMatchesFilters` (with tests) → the condition in `Map.tsx`'s filter effect that decides between tier-only and site-id filtering |
| A basemap | `BASEMAPS` in `Map.tsx` (or in `src/utils/basemaps.ts` once PR #36 merges, §7) |
| Text on the Documentation page | `src/DocsPage.tsx` |
| A tier color | `src/utils/tierColors.ts`, and update the legend and CLAUDE.md |

---

## 4. Testing and quality

### 4.1 The checks (run all three before every PR)

```sh
cd reactapp
npx tsc -b        # type-check (strict)
npm run lint      # ESLint
npm test          # Vitest: 130 tests in 10 files as of 2026-12
```

There is **no CI** on this repo. Nothing runs these checks for you, so run them yourself.

Unit tests cover the pure logic in `src/utils` and `src/types`. Each test sits next to its module as `*.test.ts`. The components (`Map.tsx`, `FIMTable.tsx`) have **no** unit tests, so verify UI changes in a browser.

### 4.2 Python tests

```sh
conda activate tethys
tethys manage test tethysapp/fimbench_gui/tests
```

These are a handful of Django tests for `home()` and `tile_proxy()`, including path-traversal and bad-coordinate rejection. They only matter if you touch the Python side. If `tile_proxy` is removed (§7.2), remove its tests too.

### 4.3 Checking in a real browser

For anything visual, click through it in a browser. The minimum after any change is:

1. Toggle each tier and confirm the table and map agree.
2. Enter a HUC8 ID, pick a state, and narrow the date range.
3. Click a point and check the popup's rows and buttons. Open Info, try one download, and click "Run in FIMeval".
4. Switch basemaps with a feature selected (the selection must survive).
5. Repeat once at phone width (sidebar and table collapse below 768 px).

For automated checks, a headless [Playwright](https://playwright.dev) script against `npm run dev` works well. The dev build exposes `window.map`, the MapLibre instance, which makes it easy to jump to a record or read layers and paint properties. Watch out for two things:

- The welcome modal shows on first load unless `localStorage['fimbench.welcomeSeen']` is set. Close it with `[role="dialog"] button[aria-label="Close"]`.
- The table only fills after the map goes idle (§3.2), so wait for it.

On WSL, Chromium may need `libnss3`, `libnspr4` and `libasound2t64` installed.

### 4.4 Security and robustness

PR #19 did an XSS and path-traversal pass. Popup HTML escapes catalog values, and the tile proxy validates coordinates. Ticket 22626 tracks the rest: load testing, edge cases, parsing robustness and a security audit. Load-testing notes are in [`load-testing-analysis.md`](load-testing-analysis.md).

When you add popup or modal content built from catalog or metadata strings, escape it. That data comes from outside the app.

---

## 5. Shipping a change

```
branch ─► PR to main ─► Nathan merges ─► "Update an app" issue on      ─► bot builds image,  ─► portal maintainer   ─► live
                                         CIROH-UA/tethysportal-ciroh       opens deploy PR       approves + merges
```

### 5.1 Branches and PRs

- Every change goes on a branch with a PR to `main`. Don't push to `main` directly. The
  prefixes used so far are `feat/`, `fix/`, `refactor/` and `docs/`, plus the ticket key,
  e.g. `fix/fe16-table-page-clamp`.
- Before opening the PR, run `npx tsc -b`, `npm run lint` and `npm test` (all in `reactapp/`).
  Test the change in a browser too.
- **Nathan merges.** You don't merge your own PRs.
- If PRs are stacked, give the merge order in the PR description (e.g. "merge #27, then #31,
  then #32").
- Ticket convention: close the OpenProject ticket when the PR is **open and verified**, not
  when it merges. Merging is the reviewer's step.

### 5.2 Requesting a deploy

Merging to `main` deploys **nothing**. Production builds from the `apps/fimbench` submodule
in the portal repo, which is pinned to a commit. To ship:

1. Open a new issue on https://github.com/CIROH-UA/tethysportal-ciroh/issues using the
   **"Update an app"** form. Its fields:

   | Field | What to put |
   |---|---|
   | App | `fimbench` |
   | Version | The **full 40-character SHA** of the `main` commit to ship (`git rev-parse origin/main`). A short SHA fails: the bot replied "Can't find `7e2eaa7`" on issue #113. |
   | What changes | User-visible changes as bullets, plus the merged PR range |
   | Does it change the app's database? | `No` (the app has no database) |
   | Does it change what the app needs on S3? | Usually `No` |
   | New settings, secrets or other deploy steps | Any new build-time `VITE_*` variable, **with the exact Dockerfile change** (see §5.3) |
   | Contact | Your GitHub username |

   Good examples to copy: [#113](https://github.com/CIROH-UA/tethysportal-ciroh/issues/113)
   (FIMbench) and [#117](https://github.com/CIROH-UA/tethysportal-ciroh/issues/117)
   (FIMeval). Both include a **smoke-check list**, and you should include one too.
2. The `github-actions` bot builds an image on a branch named `app-update/fimbench-<issue#>`
   and opens a PR with that image pinned. The PR includes a dry run of the upgrade.
3. A portal maintainer (Gio, later James) labels the issue `approved` and merges the PR.
   That took the same day for #113 → #114 and less than a day for #117 → #118.

### 5.3 How the production build differs from local

The image is built by
[`deploy/fimbench/Dockerfile`](https://github.com/CIROH-UA/tethysportal-ciroh/blob/main/deploy/fimbench/Dockerfile)
in the portal repo, **not** by anything in this repo. It runs:

```sh
cd apps/fimbench/reactapp && npm install \
  && VITE_FIMEVAL_ORIGIN=https://fimeval.tethys.ciroh.org npm run build -- --base=/
# then rewrites /static/fimbench_gui/ → https://ciroh-portal-assets.s3.amazonaws.com/static/fimbench_gui/
# in the built .js and .css
```

That differs from a plain `npm run build` in three ways:

1. **`--base=/`**: `vite.config.ts` hardcodes `base: '/apps/fimbench-gui/'` for production,
   which suits a multi-app portal. The standalone site is served at `/`, and without the
   override the page is blank. PR #20 (making the base configurable with `VITE_BASE_URL`) was
   closed unmerged for that reason.
2. **`VITE_FIMEVAL_ORIGIN`**: without it, "Run in FIMeval" points at the FIMbench host and
   returns a 404. That is exactly what happened after the first deploy; it was fixed in portal
   issue #115 / PR #116.
3. **Static path rewrite**: Tethys serves static files from S3, so the hardcoded
   `/static/fimbench_gui/...` image paths are rewritten in the bundle.

**Rule:** if you add a new `VITE_*` variable, the deploy issue must ask for the matching
Dockerfile change. A runtime setting can't fix a value that Vite baked in at build time.

### 5.4 Checking that it's live

```sh
# When the bundle was last published (it should be after the deploy PR merged)
curl -sI https://ciroh-portal-assets.s3.amazonaws.com/static/fimbench_gui/frontend/main.js | grep -i last-modified

# Did the build-time origin make it in?
curl -s https://ciroh-portal-assets.s3.amazonaws.com/static/fimbench_gui/frontend/main.js | grep -o 'fimeval.tethys.ciroh.org' | head -1
```

Then click through the smoke-check list from your issue on https://fimbench.tethys.ciroh.org/
in a private window, so the browser cache can't fool you. Grepping the bundle for a new UI
string is a quick way to check which build is live.

### 5.5 Rolling back

It hasn't been needed yet. The obvious route is another "Update an app" issue with the
**previous** full SHA as the version. Confirm with the portal maintainer before relying on
it, and get it written into this section.

---

## 6. Project management

Work is tracked in Aquaveo's OpenProject at https://scrum.aquaveo.com, which needs an Aquaveo account. This repo is **public**, so this section gives conventions only. Ask Nathan for billing codes and anything else internal.

### 6.1 Where tickets go

- All FIMbench GUI tickets are children of work package [22176](https://scrum.aquaveo.com/work_packages/22176), "BYU CIROH Phase II: FIMBench on Tethys w/ React". It shows as Closed, but new children can still be added.
- FIMeval and FIMsim have their own parents. Don't file their work under 22176.

### 6.2 Naming

```
BYU CIROH: FIMbench GUI – [Feature|Bug|Refactor|Docs|Deployment] <Area>: <Title> (FIMBENCH-FE<nn>)
```

- That's an en dash after "GUI", and the number is zero-padded. Backend work would be `FIMBENCH-BE<nn>`, but none exists yet.
- **The next free key is FE20** (as of 2026-12-15). OpenProject's subject search is unreliable, so to find the highest key in use, open 22176 and read its list of children.
- Put the key in the branch name and PR title too, e.g. `fix/fe16-table-page-clamp`.

### 6.3 Fields and habits

| Field | Convention |
|---|---|
| Type / Assignee | Task, assigned to yourself |
| Work (estimate) | Real working hours, 8 h per day. **16 h maximum per ticket**: split anything bigger. The planning tool warns above 16 h and errors above 40 h |
| Sprint Date | Sprints are one week and dated on Wednesdays. Set it only on tickets you're actively working that week, and leave it blank otherwise |
| Focus | On for active work, **off when the ticket closes** |
| Billing code, Team, Backlog, etc. | Copy them from a recent sibling ticket |
| Description | One-paragraph summary, then a checklist of acceptance items (`* [ ]`), optionally followed by "Implementation Tasks" and "Out of Scope" |

Workflow habits:

- Statuses go New → In development → Closed. You can't reach "Rejected" yourself, so for a duplicate, close it with a comment and ask Nathan to reject it.
- **Close a ticket when its PR is open and verified**, not when it merges. Merging is the reviewer's step. Closing means Closed, 100%, Remaining Work 0, Focus off.
- The weekly budget is about 40 h of ticketed work **across all the apps you work on**, not FIMbench alone.
- Aquaveo's Claude Code OpenProject plugin (`aquaveo-openproject`) can create, update and close tickets from the terminal with your own API token.

---

## 7. Open work and known issues

*As of 2026-12-17. OpenProject is the source of truth for status; this section adds the
context.*

### 7.1 Open tickets (children of [22176](https://scrum.aquaveo.com/work_packages/22176))

| Ticket | Status | What it is | Next step |
|---|---|---|---|
| [25386](https://scrum.aquaveo.com/work_packages/25386) FE20: Hybrid basemaps | Closed (PR open) | "Imagery + Labels" and "Imagery + Labels + Roads" basemap options, shown to the UA team in Dec 2026 | PR [#36](https://github.com/Aquaveo/fimbench-gui/pull/36) (133 unit tests pass) needs a merge and a deploy. Ask the UA team which option they want. To drop one, delete its entry in `BASEMAPS`. Labels currently draw under the FIM points; moving them on top is a small change. |
| [22626](https://scrum.aquaveo.com/work_packages/22626) Testing & security hardening | In development, 25% | Load testing, edge cases, parsing robustness, security audit | XSS and path-traversal checks were done in PR #19. Load-testing notes are in [`load-testing-analysis.md`](load-testing-analysis.md). The rest of the checklist is in the ticket. |
| [23594](https://scrum.aquaveo.com/work_packages/23594) FE14: Country filter | New | Country filter for future non-US floods | **Blocked on the UA team.** They have not decided how countries will appear in the catalog. Today the only non-US token is `MX`, which is dropped from the State list (PR #28). |
| [22633](https://scrum.aquaveo.com/work_packages/22633) Manuscript review | On hold, 35% | Review the FIMbench paper's platform section | Waiting on the UA team. Our draft text is in [`paper_platform_section.md`](../paper_platform_section.md). |
| [22397](https://scrum.aquaveo.com/work_packages/22397) HWM date-extraction note | On hold | A docs note on how High Water Mark dates are derived | Waiting on the UA team for the method. |

FE19 ([24928](https://scrum.aquaveo.com/work_packages/24928), this guide) was closed on
2026-12-15; the guide's PR is [#34](https://github.com/Aquaveo/fimbench-gui/pull/34). The go-live ticket FE18 (24024) was closed on 2026-12-03 after the handoff was verified end
to end on production. The FIMeval-side ticket [22865](https://scrum.aquaveo.com/work_packages/22865)
(FIMEVAL-BE18, the handoff receiver) was closed on 2026-12-15, since its code is merged and
deployed.

### 7.2 Known issues and tech debt (not ticketed)

| Issue | Where | Notes |
|---|---|---|
| Header logo link returns a 404 in production | `reactapp/components/HeaderBar.tsx` | **Fixed in PR [#35](https://github.com/Aquaveo/fimbench-gui/pull/35)**, which also fixes the next two rows. It needs a merge and a deploy (§5.2) to reach production. |
| Out-of-date Return Period line on the in-app docs page | `reactapp/src/DocsPage.tsx` | **Fixed in PR #35.** |
| "Run in FIMeval" did nothing in local dev | `reactapp/.env.development` | **Fixed in PR #35**, which commits the dev-mode FIMeval origin (§2.5). No deploy needed. |
| The README is out of date | `README.md` | Still describes a local MinIO mirror, a UI-only Return Period filter, "Quality" (now "Product Category"), and Tier 4 (now `FEMA_BLE`). The project structure section is incomplete. Its Contact section has two emails that won't reach anyone: Dipsikha Devi's UA address (Dipsikha left UA in December 2026) and Reshma Raghavan's Aquaveo address (Reshma left Aquaveo in December 2026, and the address will be shut off). Remove both, and list the new app contact (Yue Sun or Nathan Swain) under "this web application". |
| Out-of-date contacts on the in-app Docs page | `reactapp/src/DocsPage.tsx` (Contact section, near the end) | Same two emails as the README, and users see these on the live site. Replace them as above, then deploy (§5.2). Also update the author email in `pyproject.toml`. |
| Data URLs are hardcoded | `Map.tsx:193`, `Map.tsx:531`, `utils/minio.ts:1` | The catalog, tile and file URLs point at `sdmlab.s3.amazonaws.com` directly. `reactapp/.env` (`VITE_BUCKET_URL`, `VITE_CATALOG_KEY`, `VITE_VIZ_TILES*`) and the Tethys custom settings in `app.py` appear unused by the frontend. Confirm before removing anything. |
| `tile_proxy` controller looks unused | `tethysapp/fimbench_gui/controllers.py` | It is left over from the MinIO setup. The frontend now loads tiles straight from S3. |
| Placeholder overlay config | `reactapp/src/config.ts` (`FIM_IMAGE_CONFIG`) | Test images from Wikimedia, referenced nowhere. Dead code. |

### 7.3 Waiting on others

| Item | Waiting on | Context |
|---|---|---|
| Which hybrid basemap to keep | UA team | See the hybrid-basemaps row in §7.1. |
| Country representation in the catalog | UA team | Blocks FE14 (above). |
| `platform` and other catalog fields | UA team | `platform` landed in catalog v3. Future field changes will need matching app updates. See §1.2. |

---

## 8. History and decisions

### 8.1 Timeline

| When | What |
|---|---|
| Apr 2026 | First version: map/table selection both ways, filters, branding (PRs #1–#5) |
| May 2026 | Welcome modal, Documentation page, colorblind palette, bulk download capped at 10, testing and security pass (PRs #6–#19) |
| Oct 2026 | FEMA BLE tier rename, metadata display, AOI downloads, table and popup built from the catalog, then fixes after the UA team's catalog v3 change (PRs #22–#32) |
| Nov 2026 | "Run in FIMeval" handoff (PR #33). The first standalone production deploy is live at fimbench.tethys.ciroh.org (portal #113–#116), and FIMeval's receiver followed (portal #117/#118) |
| Dec 2026 | Hybrid basemap preview shown to the UA team. This guide written for the handoff |

### 8.2 Decisions worth knowing

Each one records what was decided, why, and what that means for later changes.

**Production is a standalone Tethys site, not a portal app.** CIROH runs each app on its own hostname (`fimbench.tethys.ciroh.org`), which is why the build needs `--base=/` and an explicit FIMeval origin (§5.3). If CIROH ever moves FIMbench back under a multi-app portal, both of those change.

**MinIO was retired; the browser reads S3 directly.** Early on, the bucket had no CORS policy, so data was mirrored to a local MinIO and tiles went through `tile_proxy`. Once the UA team opened up the bucket, the frontend switched to `sdmlab.s3.amazonaws.com`. The leftovers are listed in §7.2.

**The catalog is the source of truth for the table and popup** (PRs #24, #26). Fetching each record's metadata JSON was slow and broke when its keys changed. The UA team added the needed fields to `catalog_core.json` (recurrence, discharge, gauge ID, acquisition time, later `platform`). When you need a new field, ask them to add it to the catalog rather than fetching metadata files.

**`parseRecord` was retired** (PR #32). It read metadata JSON keys that catalog v3 renamed, and it had silently returned nothing since. `FIMRecord` is now built only by `recordFromCatalog`.

**"Quality" became "Product Category"** (PR #31). This follows the UA team's terminology in metadata v3. The catalog key is still `quality` in places, and the code accepts both `product_category` and `quality`.

**Tier 4 is called FEMA BLE.** These are synthetic Base Level Engineering events with 100- and 500-year return periods. The catalog tags them `FEMA_BLE`, and they have **no event dates**, so they always pass the date filter on purpose.

**Country tokens are dropped from the state filter** (PRs #22, #28). The catalog's `state` field once carried `", USA"`, and one San Diego HWM record carries `MX`. Both are filtered out of the State list. A real country filter (FE14) waits on the UA team.

**Bulk download is capped at 10 records** (PR #13). Zipping happens in the browser, so the cap keeps memory and S3 traffic sane. Larger pulls go through the FIMeval Python API (`pip install fimeval`).

**Filter changes wait for the map, not `isStyleLoaded()`** (PRs #17, #29). `isStyleLoaded()` is false whenever any tile is loading, which silently dropped filter changes. The code checks that the layers exist instead. Don't "simplify" it back.

### 8.3 Related material

- `docs/superpowers/` holds the spec and plan for the May 2026 mobile-responsiveness work.
- [`paper_platform_section.md`](../paper_platform_section.md) is our draft of the platform section for the UA team's FIMbench manuscript.

---

## Appendix

### A. Glossary

| Term | Meaning |
|---|---|
| **FIM** | Flood Inundation Map: a raster of which cells flooded |
| **Benchmark FIM** | A FIM treated as ground truth when scoring a model's (candidate) FIM |
| **FIMbench** | The UA team's benchmark FIM dataset, and this viewer for it |
| **FIMeval** | The evaluation app that scores candidate FIMs against a benchmark |
| **FIMsim** | The simulation app that produces candidate FIMs |
| **Tier 1 / 2 / 3** | Benchmark FIMs from aerial imagery (20–50 cm), PlanetScope (3–5 m) and Sentinel-1 (10 m) |
| **FEMA BLE** | FEMA Base Level Engineering: synthetic 100- and 500-year events, formerly "Tier 4" |
| **HWM** | High Water Mark-derived FIMs |
| **HUC8** | 8-digit USGS Hydrologic Unit Code (sub-basin) |
| **AOI** | Area of interest: the `.gpkg` outline of a FIM's domain |
| **Return period / recurrence** | How rare an event is, e.g. 100-year. From USGS gauges and/or NWM |
| **NWM** | NOAA National Water Model |
| **SDML** | Surface Dynamics Modeling Lab (UA), owner of the `sdmlab` bucket |
| **CIROH** | Cooperative Institute for Research to Operations in Hydrology, the program funding this work |
| **Tethys** | Tethys Platform, the Django-based framework the app is packaged in |
| **Handoff** | Tethys mechanism for one app to open another with parameters (§1.1) |
| **Centroid / extent** | The point and polygon representations of a FIM on the map |

### B. Links

| What | Link |
|---|---|
| Live app | https://fimbench.tethys.ciroh.org/ |
| FIMeval | https://fimeval.tethys.ciroh.org/ (login) |
| Repo | https://github.com/Aquaveo/fimbench-gui |
| FIMeval repo | https://github.com/Aquaveo/tethysapp-fimeval-gui |
| Deploy repo and issues | https://github.com/CIROH-UA/tethysportal-ciroh |
| Catalog | https://sdmlab.s3.amazonaws.com/FIM_Database/FIM_Viz/catalog_core.json |
| FIMeval Python package | https://pypi.org/project/fimeval/ |
| OpenProject | https://scrum.aquaveo.com/work_packages/22176 |
| Tethys Platform docs | https://docs.tethysplatform.org/ |
| MapLibre GL JS docs | https://maplibre.org/maplibre-gl-js/docs/ |

### C. Access and credentials

No secrets are needed to develop or run FIMbench. The data is public, and production is built by the portal repo's GitHub Actions. This list covers what you need access *to*, and who grants it.

| Access | From | Used for |
|---|---|---|
| GitHub: write on `Aquaveo/fimbench-gui` | Nathan Swain | Branches, PRs |
| GitHub: issues on `CIROH-UA/tethysportal-ciroh` | Any GitHub account (public repo); a portal maintainer approves | Deploy requests |
| OpenProject account + personal API token | Your Aquaveo lead | Tickets and time. Keep the token in a file outside the repo |
| CIROH portal login (HydroShare or portal account) | Self-service | Testing "Run in FIMeval" on production |
