# Performance report

## V3.1 measurements

V3.1 was measured with the archive benchmark described below on the same laptop, browser and day for both versions. The V3 baseline was rebuilt from `d66bf9b` and served first. Then the V3.1 code from before the Galaxy draw fix (`a47820d`) was served. The release candidate came last. Only one server and one browser ran at a time. Available physical memory before the runs was 2.0–2.4 GiB of 7.3 GiB. The browser was headless Edge 159 with SwiftShader at 1366×768 and DPR 1. Each size had one warm-up and three measured runs. Medians are shown with the individual readiness samples.

V3 (`d66bf9b`):

| Thoughts | Ready (ms) | Ready samples | DOM elements | JS heap (MiB) | Search (ms) | Export (ms) | Duplicate import (ms) |
| ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 0 | 893.7 | 797 / 894 / 956 | 137 | 7.49 | — | 480 | 540 |
| 100 | 866.2 | 860 / 866 / 1,005 | 152 | 8.09 | 72.3 | 477 | 496 |
| 500 | 898.6 | 920 / 899 / 893 | 152 | 7.94 | 448.9 | 664 | 673 |
| 1,000 | 900.9 | 901 / 878 / 964 | 152 | 9.15 | 676.3 | 541 | 797 |
| 5,000 | 1,363.7 | 1,443 / 1,364 / 1,121 | 152 | 11.40 | 56.8 | 845 | 2,014 |

V3.1 before the draw fix (`a47820d`):

| Thoughts | Ready (ms) | Ready samples | DOM elements | JS heap (MiB) | Search (ms) | Export (ms) | Duplicate import (ms) |
| ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 0 | 858.7 | 896 / 808 / 859 | 139 | 7.49 | — | 588 | 490 |
| 100 | 885.8 | 886 / 849 / 927 | 154 | 8.37 | 831.6 | 478 | 417 |
| 500 | 932.8 | 971 / 933 / 902 | 154 | 8.04 | 1,107.4 | 706 | 783 |
| 1,000 | 967.2 | 967 / 931 / 1,029 | 154 | 9.38 | 1,303.4 | 1,147 | 939 |
| 5,000 | 1,725.6 | 1,726 / 1,731 / 1,719 | 154 | 11.78 | 13.8 | 931 | 2,016 |

V3.1 release candidate:

| Thoughts | Ready (ms) | Ready samples | DOM elements | JS heap (MiB) | Search (ms) | Export (ms) | Duplicate import (ms) |
| ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 0 | 849.1 | 849 / 780 / 852 | 140 | 7.68 | — | 664 | 383 |
| 100 | 869.6 | 870 / 849 / 906 | 155 | 8.16 | 693.9 | 568 | 405 |
| 500 | 976.2 | 981 / 976 / 866 | 155 | 8.00 | 82.7 | 568 | 807 |
| 1,000 | 929.2 | 903 / 929 / 992 | 155 | 9.25 | 33.9 | 884 | 1,050 |
| 5,000 | 1,541.7 | 1,758 / 1,542 / 1,539 | 155 | 11.16 | 213.6 | 792 | 2,125 |

The Phase S decoration first raised 5,000-thought readiness from 1,364 to 1,726 ms. Caching the backdrop, outlining labels instead of blurring them and keeping the V3 sprite area for large archives brought it to 1,454 ms in one run and 1,542 ms in the release-candidate run. That is 7–13% slower than V3. For 0–1,000 thoughts the V3.1 medians fall within the run-to-run spread of V3, from 780 to 1,005 ms. They are neither a measured improvement nor a measured regression. The panel-chunk preload for deep links produced no difference this harness can resolve. Search latency is bimodal in both versions under software rendering: individual samples range from 14 to 1,323 ms. No search comparison is claimed. DOM size rose by three elements for the Galaxy filter wrapper and the view-toggle labels. JS heap is within ±0.4 MiB of V3.

### Galaxy redraw cost

A separate probe zooms the map with 15 wheel events and times each one through two animation frames. The table shows medians (p90) in milliseconds.

| Renderer | Build | 1,000 thoughts | 5,000 thoughts |
| --- | --- | ---: | ---: |
| Headless SwiftShader | V3 | 21.8 (31.1) | 33.9 (230.0) |
| Headless SwiftShader | V3.1 | 619.5 (685.6) | 39.3 (44.0) |
| Headed, laptop GPU | V3 | 35.6 (36.0) | 35.3 (36.4) |
| Headed, laptop GPU | V3.1 | 35.5 (36.0) | 35.6 (35.9) |

On the laptop GPU both builds finish a redraw within two display frames at both sizes. Under SwiftShader, V3.1 shows intermittent stalls of about 600 ms at 1,000 thoughts, alternating with 20–35 ms frames. Disabling any single new layer in a debug build reduced but did not remove them. Devices that fall back to software rendering can therefore see slower Galaxy panning and zooming at mid-size archives than with V3. This is a known V3.1 limitation. The two-frame probe cannot resolve differences below one frame interval.

### Home frame cadence

Each build was served alone and Home was sampled for 2 s in headed Edge on the laptop GPU at the Standard graphics setting. There were three samples per build.

| Build | rAF rate (Hz) | p50 interval (ms) | p95 interval (ms) | Long tasks |
| --- | ---: | ---: | ---: | ---: |
| V3 | 56.4 | 17.7 | 18.5 | 0 |
| V3.1 | 56.2 | 17.7 | 18.5 | 0 |

The richer sculpture does not change frame cadence on this device. These figures are `requestAnimationFrame` callback intervals, not measured GPU rendering rates.

## V3 archive benchmark (historical)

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
