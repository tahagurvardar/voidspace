# Phase 2.5 — V2 integration

This document records how the two independent V2 hardening lines were combined into one verified baseline.

## Sources

| Line | Commit | Content |
| --- | --- | --- |
| Phase 0–2 (PR #4) | `e3dd4cf` | CI verification, dependency patches, transaction-safe data layer, bounded rendering |
| Quality hardening (PR #1) | `7bdf15d` | Reliability, accessibility and CI improvements made directly on top of `v2.0.0` (`c88ba4e`) |

Both lines diverge from `c88ba4e`. They were merged with `--no-ff` so each original commit stays reachable and unchanged.

## Conflict resolution

| File | Resolution |
| --- | --- |
| `.github/workflows/ci.yml` | Phase 0 workflow kept; PR #1's `persist-credentials: false` on checkout added |
| `docs/ARCHITECTURE.md`, `docs/PROGRESS.md`, `docs/TEST_PLAN.md` | Combined narrative; Phase 1/2 sections kept, PR #1 additions kept where they describe behaviour that still exists |
| `src/features/archive/constellationLayout.ts` | Phase 2 version kept. PR #1 replaced `Math.hypot` with squared distances; Phase 2 already uses `nearestSquared` with a bounded candidate search, which subsumes that change |
| `src/features/focus/focusStore.ts` | Phase 1 version kept. PR #1 reported failed snapshot writes once; Phase 1's transactional snapshot path already reports write failures and cross-tab conflicts through `onError`, de-duplicated by message |
| `src/features/focus/snapshotStorage.ts` | Phase 1 storage kept (formatting only from PR #1) |
| `src/features/explore/echo/EchoWaves.tsx` | Phase 2 frame-budget loop kept; PR #1's keyboard/focus wake behaviour retained (comment clarified) |
| `src/features/settings/DataSettings.tsx` | Phase 1 atomic import kept; PR #1's re-entrancy guards (`busy`), disabled controls during work and `aria-invalid`/`aria-describedby` on the file input added |
| `src/lib/storage/backup.ts` | Phase 1 merge logic kept; duplicate detection now also compares `createdAt` (PR #1) |
| `tests/unit/focus/focusStore.test.ts` | Tests from both lines kept and adapted to the Phase 1 error contract |

## E2E adjustment

Phase 1 made preference writes non-optimistic: the checkbox re-renders only after the IndexedDB transaction commits. Playwright's `locator.uncheck()` asserts the state change synchronously and therefore failed. The test now clicks and uses a web-first `expect(...).not.toBeChecked()` that waits for the commit, then reloads and reopens Settings to verify the persisted value. No assertion was removed.

## Verification (production build, single server, one worker, sequential batches)

| Check | Result |
| --- | --- |
| `tsc --noEmit` | pass |
| ESLint | pass |
| Vitest (unit + integration) | 173 / 173 |
| `next build` | pass |
| Playwright desktop (Edge, 1280×800) | 22 / 22 |
| Playwright mobile (Pixel 7 emulation) | 22 / 22 |

E2E was run in batches of at most nine tests against one `next start` server because long software-WebGL runs previously coincided with unexpected power-offs on the 8 GB development laptop.
