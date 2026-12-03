# FIMbench GUI: Developer's Guide

A handoff guide for the developer who takes over the FIMbench GUI. It covers what the
[README](../README.md) and [CLAUDE.md](../CLAUDE.md) don't: how the app fits into the
wider FIM ecosystem, how a change gets to production, and what is still open.

> **Status (2026-12-02):** Part 1 is written: sections 0, 1, 5 and 7. Part 2 (sections 2, 3,
> 4, 6, 8 and the appendix) is tracked as FIMBENCH-FE19
> ([OpenProject #24928](https://scrum.aquaveo.com/work_packages/24928)).
>
> The README is partly out of date. It still says data comes from a local MinIO mirror and
> that the Return Period filter isn't wired up. Neither is true any more (see
> [§7.2](#72-known-issues-and-tech-debt)). Where the two documents disagree, trust this guide
> and the code.

## Contents

0. [Read me first](#0-read-me-first)
1. [The FIM ecosystem](#1-the-fim-ecosystem)
2. Local development setup *(Part 2)*
3. Code tour *(Part 2)*
4. Testing and quality *(Part 2)*
5. [Shipping a change](#5-shipping-a-change)
6. Project management *(Part 2)*
7. [Open work and known issues](#7-open-work-and-known-issues)
8. History and decisions *(Part 2)*

Appendix: glossary, links, credentials checklist *(Part 2)*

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
- [ ] An OpenProject account on scrum.aquaveo.com and an API token if you script it (see §6, Part 2)
- [ ] An invite to the FIM Ecosystem demo meetings with the UA team
- [ ] A local checkout that builds and passes tests. See CLAUDE.md "Commands" for now; §2 in Part 2 will cover setup in full.

You **don't** need AWS credentials. The data bucket is public-read, and the production build
and deploy run in the portal repo's GitHub Actions.

### Who to ask about what

| Topic | Person |
|---|---|
| Priorities, PR review and merging, ticket billing | Nathan Swain (Aquaveo, project architect; merges PRs to `main`) |
| Production deploys, the portal repo, Dockerfiles | Gio (GitHub `romer8`), handing over to James |
| Catalog and metadata content, schema changes | Dipsikha Devi (UA) |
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
multi-app portal or local dev. Production sets it in the portal Dockerfile (§5.3). If FIMeval
ever moves to a new hostname, FIMbench must be **rebuilt and redeployed**. Changing a runtime
setting is not enough.

Anonymous users who click the button land on FIMeval's login page, which then forwards them
to the handoff. That is expected.

### 1.2 The data side

The UA team owns all of the data. Dipsikha Devi maintains it. FIMbench reads three things,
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
- To ask the UA team for a catalog change, send Dipsikha one consolidated list. That
  worked better than a stream of small requests.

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
   override the page is blank. PR #20 (making the base configurable with `VITE_BASE_URL`) is
   therefore not needed. See §7.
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

## 7. Open work and known issues

*As of 2026-12-02. OpenProject is the source of truth for status; this section adds the
context.*

### 7.1 Open tickets (children of [22176](https://scrum.aquaveo.com/work_packages/22176))

| Ticket | Status | What it is | Next step |
|---|---|---|---|
| [24024](https://scrum.aquaveo.com/work_packages/24024) FE18: Go-live | In development | Ship PRs #27-#33 to production | Both sides are deployed: FIMbench via portal #113/#114 + #116 (2026-11-05), FIMeval via #117/#118 (2026-11-13). Run the end-to-end check: on the live site, click "Run in FIMeval", sign in, and confirm the New Evaluation page shows the benchmark. If it works, close the ticket. |
| [24928](https://scrum.aquaveo.com/work_packages/24928) FE19: Developer's Guide Part 2 | New | §2, §3, §4, §6, §8 and the appendix of this guide | Being written before the handoff (Dec 2026). |
| [22626](https://scrum.aquaveo.com/work_packages/22626) Testing & security hardening | In development, 25% | Load testing, edge cases, parsing robustness, security audit | XSS and path-traversal checks were done in PR #19. Load-testing notes are in [`load-testing-analysis.md`](load-testing-analysis.md). The rest of the checklist is in the ticket. |
| [23594](https://scrum.aquaveo.com/work_packages/23594) FE14: Country filter | New | Country filter for future non-US floods | **Blocked on the UA team.** They have not decided how countries will appear in the catalog. Today the only non-US token is `MX`, which is dropped from the State list (PR #28). |
| [22633](https://scrum.aquaveo.com/work_packages/22633) Manuscript review | On hold, 35% | Review the FIMbench paper's platform section | Waiting on the UA team. Our draft text is in [`paper_platform_section.md`](../paper_platform_section.md). |
| [22397](https://scrum.aquaveo.com/work_packages/22397) HWM date-extraction note | On hold | A docs note on how High Water Mark dates are derived | Waiting on the UA team for the method. |

The FIMeval-side ticket [22865](https://scrum.aquaveo.com/work_packages/22865)
(FIMEVAL-BE18, the handoff receiver) is still marked New, although that code is merged and
deployed. Update it together with FE18.

### 7.2 Known issues and tech debt (not ticketed)

| Issue | Where | Notes |
|---|---|---|
| Header logo link returns a 404 in production | `reactapp/components/HeaderBar.tsx:10` | Hardcoded to `https://tethys.ciroh.org/apps/fimbench-gui/`, the old multi-app URL. It should point to `/` or the standalone site; check with Nathan which. Small fix. |
| Out-of-date line on the in-app docs page | `reactapp/src/DocsPage.tsx:502` | Says the Return Period filter is "UI present; filter logic pending". It works (`reactapp/src/utils/filters.ts`). |
| The README is out of date | `README.md` | Still describes a local MinIO mirror, a UI-only Return Period filter, "Quality" (now "Product Category"), and Tier 4 (now `FEMA_BLE`). The project structure section is incomplete. |
| Data URLs are hardcoded | `Map.tsx:193`, `Map.tsx:531`, `utils/minio.ts:1` | The catalog, tile and file URLs point at `sdmlab.s3.amazonaws.com` directly. `reactapp/.env` (`VITE_BUCKET_URL`, `VITE_CATALOG_KEY`, `VITE_VIZ_TILES*`) and the Tethys custom settings in `app.py` appear unused by the frontend. Confirm before removing anything. |
| `tile_proxy` controller looks unused | `tethysapp/fimbench_gui/controllers.py` | It is left over from the MinIO setup. The frontend now loads tiles straight from S3. |
| Placeholder overlay config | `reactapp/src/config.ts` (`FIM_IMAGE_CONFIG`) | Test images from Wikimedia, referenced nowhere. Dead code. |
| PR [#20](https://github.com/Aquaveo/fimbench-gui/pull/20) still open | GitHub | "Make Vite base path configurable via VITE_BASE_URL". Production uses `--base=/` instead (§5.3), so it is not needed. Close it, or merge it if a cleaner build line is wanted. |
| Stale local branches | local clones | About 20 merged branches, including `demo-2026-10-28`. Delete them on any machine where they exist. |

### 7.3 Waiting on others

| Item | Waiting on | Context |
|---|---|---|
| "Imagery Hybrid" basemap (satellite with labels) | UA team's preference: with roads, or labels only | Not started. Esri has no single hybrid tile URL. It needs World_Imagery plus the transparent `Reference/World_Boundaries_and_Places` (and optionally `Reference/World_Transportation`) layers, each as its own MapLibre source, imagery first. The basemaps are in `Map.tsx`. |
| Country representation in the catalog | UA team | Blocks FE14 (above). |
| `platform` and other catalog fields | UA team | `platform` landed in catalog v3. Future field changes will need matching app updates. See §1.2. |
