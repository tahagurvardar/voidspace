# Phase 1 — Data integrity and reliability

Engineering baseline: Phase 0 commit `fd857689c8935eb15930f98a976b256f88da566a`. Main is not changed; this is a review branch, not a new product version. No new dependencies or hosting services.

## Findings and repairs

| Finding | Implementation |
| --- | --- |
| DATA-01 stale tab overwrites timer | IndexedDB v2 canonical focus row, transactional command revision and deletion generation, Dexie live-query synchronization |
| DATA-02 timer/session partial persistence | Timer transition and terminal record in one read/write transaction. No optimistic completion; rollback on either write failure. Retry after failure. |
| DATA-03 backup size inconsistencies | Shared 32 MiB UTF-8 byte cap, file.size preflight before read, 50,000 records/collection cap, export validated by the same parser. |
| DATA-04 stale settings snapshots | Validated field patches merged transactionally, observed across tabs. Pre-deletion writes rejected. |
| DATA-05 conflicting terminal records | First terminal write wins (ordinary timer/repository path). Explicit backup conflict strategy remains available. Conflicting active-session IDs preserve existing history and show a warning rather than a false completion. |
| DATA-06 malformed snapshots and clocks | Legacy snapshot timestamp ordering, duration consistency, elapsed wall-clock credit checks, backward-clock clamp to last heartbeat. |

## Architecture

```mermaid
flowchart LR
    A[Tab A Zustand] -->|intent and revision| T[IndexedDB transaction]
    B[Tab B Zustand] -->|intent and revision| T
    T --> M[Pure timer state machine]
    M --> F[(focusState)]
    M --> S[(focusSessions)]
    F --> L[Dexie live query]
    L --> A
    L --> B
    P[Settings patch] --> R[Transactional merge]
    R --> Q[(preferences)]
    D[Delete all] -->|increment generation and clear data atomically| F
    D --> S
    D --> Q
    D --> N[(thoughts)]
```

DB schema v1 is unchanged; schema v2 adds one table. On first v2 boot the existing legacy localStorage snapshot is read once and removed only after the transaction commits. On reload a v2 completed row does not re-emit its record.

## Verification

* Before implementation: six targeted Phase 0 regressions reproduced, six failures.
* After implementation: 144/144 Vitest tests in 16 files, using one worker; TypeScript, ESLint and production build passed.
* Added a real two-tab Playwright scenario on desktop and mobile emulation, plus explicit waits for committed transitions in existing fake-clock timer tests. GitHub Actions is the browser verification gate.
* Main remains untouched. Visual assets/project cards are outside this change.

## Remaining limitations

* Browser storage is not a guaranteed backup. The 32 MiB single-file cap is a deliberate memory guard; data above the cap is not exported and is not deleted. Multi-file/streaming export remains a future enhancement.
* The two-minute abandonment policy is unchanged. A severe OS-clock jump or long suspension can still influence recovery; backwards clock changes are clamped to the last known heartbeat, not a trusted external clock. Chime scheduling depends on browser throttling/autoplay.
* Old builds already open when the DB upgrades may require a reload; no two-version concurrent editing guarantee.
* PWA/offline, real GPU/CPU/RAM tests on the MateBook, accessibility audit, CSP and Firefox/Safari verification remain separate phases.
