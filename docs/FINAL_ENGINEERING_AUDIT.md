# Final engineering audit

The audit starts at the historical V2 baseline `2986ed6` and the inherited V3 checkpoint `fbe1ec8`. V3 preserves the local-first architecture and the observatory design. Review focused on the remaining performance, engineering quality, validation, documentation and portfolio work.

| Finding | Disposition |
| --- | --- |
| Benchmark samples reused a document after IndexedDB seeding and could measure the wrong navigation. | Seed writes finish before a separate document opens. The benchmark records warm-up and repeated observations for each archive size. |
| The empty Galaxy's writing button changed the view while leaving the old hash. | Route through the shell so Home and history agree. The browser navigation test covers the CTA and Back. |
| Using the skip link could replace the view hash. | Focus the main landmark while keeping the current route. The browser navigation test checks focus and the retained hash. |
| A fragment entry created outside the shell could lack the route state used by Next.js during Back/Forward navigation. | Preserve the current route state on native hash entries. The navigation regression checks the restored legacy URL and Galaxy heading after returning from Home. |
| The Galaxy scheduler could retain a canceled animation-frame ID under Strict Mode effect replay. | Clear the pending handle during cleanup. A regression test covers cancellation and re-scheduling. |
| The CI performance smoke targeted V2-specific archive and graphics controls. | CI now targets the V3 empty and populated Galaxy through the same harness used for the comparison. |
| A screenshot taken after raw seeding could use the old document's live query, or show the SVG while WebGL was loading. | Reload after seeding and wait for the rendered scene. The Home capture waits for a WebGL frame. |

The architectural review covered single-route rendering boundaries, state ownership, dynamic loading, canvas cleanup, persisted preferences, backup and timer data, response metadata, and same-origin fonts. The project still relies on browser storage and does not promise cold-start offline availability. Public deployment, real-device compatibility and full accessibility conformance require evidence beyond the local checks.

## Source and build verification

TypeScript, ESLint and production build passed on the final application source. Vitest passed 217 tests across 22 files, with 91 unit tests and 126 integration tests. The integration total includes 18 V3 migration tests and the new Strict Mode regression. The local build served the prerendered Home route with HTTP 200 on loopback. The registry returned “No known vulnerabilities found” for `pnpm audit --audit-level high`.

Edge passed all 23 desktop and all 23 mobile scenarios in four batches per project. The native fragment history regression passed six additional repetitions across the two projects. Bundled Chromium passed four navigation and WebGL checks. The responsive matrix passed 40 checks across eight viewport sizes and five modes. Browser runs used one worker.

## Portfolio decision

The portfolio package is ready for use. It includes 27 verified V3 PNGs at three viewport sizes, including separate Living Core crops, and the English and Turkish case studies. The historical V2 package contains 18 before images. The proposed cover is `v3-home-desktop-1920.png`. Portfolio readiness is **96/100**, with four points reserved for physical-phone visual validation because the mobile images were captured in touch emulation.
