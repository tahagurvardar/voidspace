# V3.1 final audit

This audit covers the V3.1 refinement on `engineering/voidspace-v3-1`, from V3 (`d66bf9b`) to the `3.1.0-rc.1` release candidate. The changes themselves are described in [V3.1 refinement](V3_1_REFINEMENT.md). The V3 audit remains in [Final engineering audit](FINAL_ENGINEERING_AUDIT.md).

## Findings during the refinement

| Finding | Disposition |
| --- | --- |
| Per-particle flow speeds dissolved the sculpture's filaments within seconds. | Strand particles share one speed per strand and are spaced by a low-discrepancy sequence. Unit tests cover strand spacing and prefix coverage. |
| The new Galaxy decoration raised 5,000-thought readiness from 1,364 ms to 1,726 ms in a same-day benchmark. | Backdrop caching, outlined labels and the V3 sprite area for large archives. The release candidate measured 1,454–1,542 ms. The remaining gap is documented as a limitation. |
| Under SwiftShader, V3.1 redraws at 1,000 thoughts stall intermittently for about 600 ms. V3 does not. | Not reproduced on the laptop GPU, where both builds redraw in about two frames. Documented as a limitation for software-rendered devices. |
| At 320×568 the Galaxy fit control sat under the tab bar, the search placeholder was truncated, and the Insights Custom period was hidden in a horizontal scroll. | Fixed with a smaller map minimum height, icon-only view toggles below 360 px and wrapping periods. |
| Mobile Galaxy filters could be clipped in a horizontal scroller. | Filters wrap. A new E2E test asserts that every filter lies fully inside the viewport and is at least 32 px tall. |
| The V3 Living Core portfolio crop could include parts of the composer on phones. | The V3.1 capture hides every interface element before cropping the rendered sculpture. |

## Verification

All checks ran sequentially on a Ryzen 5 5500U laptop with 8 GB of RAM, with one Playwright worker and one server at a time. Browser checks ran against the release-candidate production build served with `next start`. The application source of that build is identical to `3.1.0-rc.1`. The metadata commit after it changed only the README, the package version and the screenshot script.

| Check | Result |
| --- | --- |
| TypeScript (`tsc --noEmit`) | No errors |
| ESLint | No issues |
| Vitest | 219 of 219 passed in 22 files: 93 unit and 126 integration tests, including the V3 migration suites |
| Production build (`next build`) | Passed. The static prerender was reused for every browser check below. |
| Desktop E2E, installed Edge 159 | 24 of 24 passed in four shards |
| Mobile E2E, Edge touch emulation | 24 of 24 passed in four shards |
| Chromium smoke (Playwright Chromium) | 8 of 8 passed: navigation, WebGL sculpture, Galaxy filter visibility and overflow, on both projects |
| Responsive overflow (`scripts/check-responsive.mjs`) | 40 of 40 passed: Home, Galaxy, Focus, Insights and Explore at eight viewport sizes |
| `git diff --check` | Clean |
| Firefox and WebKit | Not run. These Playwright browsers are not installed, and they were not installed for this audit. |

Benchmarks are in the [performance report](PERFORMANCE_REPORT.md#v31-measurements). In summary, 0–1,000-thought readiness is within V3's run-to-run spread, and 5,000-thought readiness is 7–13% slower than V3 under SwiftShader. Galaxy redraws take about two display frames on the laptop GPU in both versions. Headed Home frame cadence on the laptop GPU is unchanged: the median `requestAnimationFrame` rate is 56.2 Hz for V3.1 and 56.4 Hz for V3, with a p95 frame interval of 18.5 ms and no long tasks in either. These are callback intervals, not measured GPU frame rates.

## Visual review

All 27 portfolio screenshots (nine screens at 1920×1080, 1440×900 and 390×844) were inspected after capture. The Living Core has continuous cyan and lavender strands with bright edge highlights and is clearly separated from the background. Galaxy shows atmosphere that is distinct from thought stars, readable category labels and wrapped filters on phones. The Focus horizon shows rim light and cloud bands. No clipped controls, overlapping text or stray interface fragments were found, and the Living Core crops contain no interface elements. Minor cosmetic issues remain:

- At 390 px, the five Graphics options in Settings wrap to two rows inside one rounded segmented control.
- The synthetic demonstration data repeats phrases. In the Galaxy details image, the selected thought is linked to a different thought with the same text, which reads like a self-link.
- At 1920 px, the Insights contribution heatmap leaves unused width to its right.

## Accessibility

The restyled controls remain native inputs with their labels, roles and keyboard behaviour. Focus remains visible on ranges, the sound switch, checkboxes and Explore frames. Reduced motion still renders a still sculpture frame and disables the Focus sky transition. Contrast checks for the primary button pass in E2E. Decorative Galaxy layers carry no information, and the paginated List remains the screen-reader path through the archive. Screen-reader interoperability, browser zoom beyond responsive layouts, and full WCAG 2.2 AA conformance were not audited.

## Remaining limitations

- Software-rendered Galaxy redraws at mid-size archives stall intermittently, and 5,000-thought readiness is 7–13% slower than V3 under headless SwiftShader.
- Firefox, WebKit/Safari and physical phones were not tested. Mobile coverage is touch emulation in Edge.
- The headless SwiftShader renderer throttles the Auto sculpture to its 30% particle floor. Portfolio Living Core crops use the Standard graphics setting, and other screens use Auto.
- The cosmetic issues listed under Visual review are open.

## Release readiness

`3.1.0-rc.1` is ready as a local release candidate. Every available automated check passes, the data model and backup format are unchanged from V3, and the visual goals of the refinement are visible in the rendered build. It is not yet approved as a production release, for three reasons. Firefox, Safari and physical phones remain unverified. Galaxy performance on software-rendered devices regressed at mid-size archives. The cosmetic issues above are open. The portfolio set is complete and suitable for publication. The suggested captions should state that the images use synthetic demonstration data.
