# Phase 2 — low-resource performance

**Scope:** engineering branch from Phase 1, existing product and schema, no new dependencies or services. Main and production release remain unchanged. Target workstation: Ryzen 5 5500U, 8 GB RAM, Windows, Edge.

## Rendering budget

| Mode | Auto | Low | High |
|---|---:|---:|---:|
| Core on Home/Clear/Archive | 30 | 24 | 60 |
| Core in running Focus | 15 | 15 | 30 |
| Core alongside Explore | 20 | 20 | 30 |
| Explore Canvas loop | 40 | 30 | 60 |

These are maximum submission targets, not guaranteed rendered FPS. Static/reduced-motion fallbacks do not run a WebGL Core. Canvas uses 20 fps for reduced motion. Visibility changes cancel pending animation callbacks and reset simulation delta on return. Auto caps Core DPR at 1.25 and may reduce it to 1; backing pixel sizes and geometry are bounded. The elapsed-time timer remains independent of animation.

## Archive and UI

- Squared distance comparisons avoid inner-loop square roots without changing placement for an identical input set (verified on 1,000 synthetic records against the former implementation).
- Above 160 thoughts the constellation previews recent or search-matching notes, including an existing selected note when appropriate. Preview membership may change positions; an unchanged small collection retains stable plotting. No notes are deleted or hidden from search/list access.
- The list displays 30 items per page; filters apply before pagination. Focus-day statistics are memoized by records and day rather than recalculated on every timer tick.
- This limits DOM and layout work, not the IndexedDB result itself. Very large data collections still warrant further profiling.

## Measurement procedure

Use the same production build process, browser, machine, viewport, power settings and workload for each commit. Build and start each revision at localhost:3000, then in another shell (inside the repository) run:

```powershell
$env:PW_CHANNEL = "msedge"
$env:VOIDSPACE_PERF_URL = "http://localhost:3000"
$env:VOIDSPACE_PERF_LABEL = "phase2-optimized"
$env:VOIDSPACE_PERF_OUT = "$env:USERPROFILE\dev\voidspace-perf\phase2-optimized.json"
node scripts/benchmark-browser.mjs
```

For the Phase 1 baseline, run the identical script via `git show origin/audit/phase-2-performance:scripts/benchmark-browser.mjs | node --input-type=module -`, changing the label/file to baseline. Ensure the server is built from the same commit as the working directory. Do not minimize the automated browser. The script uses an ephemeral context and synthetic notes, not a real user profile or existing records. Repeat when necessary.

The report includes commit, machine, browser, GPU renderer/features, discovered canvas sizes, render API call counts, rAF callback cadence, renderer task/script duration, JS heap, DOM nodes and time to the first archive star. **Draw calls are not FPS; rAF cadence is not actual scene FPS; JS heap is not process RAM; GPU identity is not GPU utilization.** Use Windows Task Manager/Edge Task Manager and an actual hardware-accelerated Edge environment for physical CPU/GPU/RAM acceptance. Compare the JSONs only with comparable settings. The CI smoke test uses headless software rendering for reproducibility and is not a laptop hardware benchmark.

## Acceptance

Unit/integration checks, TypeScript, ESLint, production build, desktop/mobile browser checks and CI measurement smoke must pass. Physical laptop baseline/after measurements remain a separate acceptance gate; do not report hardware gains before collecting them. No requirement to enable WebGL on unsupported devices.
