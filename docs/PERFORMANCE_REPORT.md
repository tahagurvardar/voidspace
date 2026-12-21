# Performance report

## Archive benchmark

The benchmark uses an isolated browser context per archive size. Both production builds receive the same deterministic set of 0, 100, 500, 1,000 or 5,000 thoughts, with up to 400 focus sessions. Each size has one warm-up and three measured runs. The builds are served sequentially with the same installed dependency graph. The measurements use headless Edge 159.0.4402.72 with SwiftShader on a Ryzen 5 5500U laptop, at 1366×768 and DPR 1.

The harness waits for the seed transaction to commit and then opens a new document for each observation. Navigation time starts at that document's own performance time origin. The readiness milestone is the empty state or the populated default map followed by an animation frame. The values include local route loading, hydration, storage reads, layout, and browser observation overhead. Browser caching is warm. The measured path excludes time spent generating and seeding the fixture.

| V3 thoughts | Ready (ms) | Layout stars | DOM elements | JS heap (MiB) | Search (ms) | Export (ms) | Duplicate import (ms) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 918.9 | 0 | 137 | 7.44 | — | 426 | 553 |
| 100 | 854.9 | 100 | 152 | 8.01 | 141.7 | 582 | 656 |
| 500 | 984.1 | 500 | 152 | 7.99 | 325.0 | 594 | 856 |
| 1,000 | 920.6 | 1,000 | 152 | 9.18 | 729.2 | 525 | 894 |
| 5,000 | 1,511.8 | 5,000 | 152 | 11.27 | 25.1 | 910 | 2,039 |

| V2 thoughts | Ready (ms) | Layout stars | DOM elements | JS heap (MiB) | Search (ms) | Export (ms) | Duplicate import (ms) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 788.2 | 0 | 139 | 9.59 | — | 827 | 1,596 |
| 100 | 805.7 | 100 | 476 | 10.23 | 1,696.1 | 1,238 | 1,807 |
| 500 | 830.1 | 160 | 644 | 10.88 | 1,280.7 | 892 | 2,184 |
| 1,000 | 848.0 | 160 | 641 | 12.51 | 846.9 | 925 | 2,529 |
| 5,000 | 2,729.1 | 160 | 641 | 11.80 | 59.4 | 1,007 | 2,827 |

V2's default constellation previews at most 160 thoughts while keeping the complete archive searchable and available as a list. V3's Canvas layout indexes every thought and counts its stars before viewport culling. At 5,000 rows, V3 reached the default map faster and used fewer DOM elements while preparing a larger visual layout. V3 reached the ready milestone slightly later for the other sizes. Equal-output layout speed remains unmeasured because the products draw different maps.

Search measures an input event through two animation callbacks. It includes frame cadence, which varies under software rendering. Export measures the backup UI action to the download event. Duplicate import measures file selection, parsing, validation, preview, confirmation and completion with identical data. New-record writes remain unmeasured. JS heap is a snapshot of browser-managed JavaScript memory. GPU, Canvas backing stores and total process RAM are outside that metric.

## Headed Home frame cadence

A separate Edge run allowed the browser to select its renderer. Both Home versions reported an active WebGL scene. V3 reported the Standard profile when sampled. Each row is the median of three 2-second foreground observations after a 4-second settle.

The V3 frame sample predates the final fragment-history adjustment in the shell. The archive measurements use the final production build.

| Build | Animation callbacks/s | p50 interval (ms) | p95 interval (ms) | Long tasks per sample |
| --- | ---: | ---: | ---: | ---: |
| V2 | 58.66 | 16.7 | 17.1 | 0 |
| V3 | 58.37 | 16.7 | 17.1 | 0 |

The intervals describe browser callback scheduling. Scene FPS, GPU utilisation, renderer identity and thermal stability remain unmeasured. The two Home experiences render different scenes.

## Reproduce

Use the archive benchmark on each version's prebuilt production preview and run one browser at a time. The V2 baseline is `v2-integration-verified`. For an equivalent run set `VOIDSPACE_BENCH_APP` to `v2` or `v3`, `VOIDSPACE_BENCH_URL` to the applicable localhost address and `VOIDSPACE_BENCH_OUT` to a separate file for each app. Run `node scripts/benchmark-v3.mjs`. Recovered JSON is written after every completed archive size.

For frame-only sampling, set `VOIDSPACE_BENCH_FRAMES=1` and set `VOIDSPACE_BENCH_SIZES` to a blank or whitespace-only value. Keep the browser window foregrounded.

These are browser workload measurements with synthetic records on a physical laptop. No standalone algorithm throughput or historical 9.4× claim was reproduced.
