# Test plan

Run TypeScript, ESLint, Vitest, one production build, and both Playwright projects. Keep browser workers at one on constrained machines. Reuse the production server and run browser groups in recoverable batches. Playwright failures retain traces and screenshots. In CI the verification job installs a frozen dependency graph, audits it, runs production E2E and submits an empty and a seeded Galaxy through the browser benchmark.

| Layer | Coverage |
| --- | --- |
| Unit | Sculpture strand spacing, prefix coverage and particle kinds, timer state machine, focus statistics and snapshot behaviour, procedural simulations, graphics frame budgets, deterministic Galaxy geometry and spatial lookup, Insights aggregation. |
| Integration | Home, Focus, Galaxy, Insights, Explore, settings, app navigation, IndexedDB transactions and failure handling, backup validation, data and timer regression suites, V3 migration of legacy rows and backups. |
| Desktop and mobile E2E | Shell navigation and history, keyboard and dialog focus, thought persistence and links, Galaxy filter visibility, Focus reload and cross-tab behaviour, Explore, data export/import, missing WebGL fallback, motion and resource budgets. Mobile is a touch emulation profile. |
| Responsive smoke | `scripts/check-responsive.mjs` checks overflow across eight viewport sizes for the main modes. |
| Portfolio capture | `scripts/capture-screenshots.mjs` captures every screen from an isolated synthetic profile. The V3.1 set adds a separate Living Core pass at Standard graphics with all interface elements hidden. |
| Performance smoke | `scripts/benchmark-v3.mjs` exercises archive readiness, search, backup export and duplicate import with a clean synthetic profile. CI only samples two archive sizes. |

```sh
pnpm typecheck
pnpm lint
pnpm test --maxWorkers=1
pnpm build
pnpm start -H 127.0.0.1 -p 3210
```

With the production preview running:

```sh
pnpm test:e2e --workers=1 --project=desktop
pnpm test:e2e --workers=1 --project=mobile
node scripts/check-responsive.mjs
git diff --check
```

For smaller batches, run each project with `--shard=1/4` through `--shard=4/4`. The local configuration uses installed Edge by default and CI uses Chromium. With SwiftShader, the tests exercise WebGL behaviour in software. These runs do not establish Firefox, WebKit, or physical-phone compatibility. See the [V3.1 final audit](V3_1_FINAL_AUDIT.md) for the verified run.
