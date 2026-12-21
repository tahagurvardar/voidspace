# Production readiness

VOIDSPACE V3 is intended for local-first use on a single browser origin. Deployment requires a production build, HTTPS for the public origin, and an intentional storage-origin migration plan if the hostname changes. Ship the static route and local asset chunks together. No API, account, paid service or database server is required.

Before a public release, run the documented verification on the exact release commit and review the resulting browser and dependency evidence. Validate first visit, reload, export, V2 backup import, and steady state with WebGL disabled in the target hosting environment. Check keyboard and screen-reader use in Firefox and Safari and on at least one real mobile device if those clients are supported. Use a disposable origin and synthetic records for this work.

The local preview and the public release have different evidence requirements. The [audit](FINAL_ENGINEERING_AUDIT.md) records what ran for this handoff and the [performance report](PERFORMANCE_REPORT.md) describes the workload limits.

## Decision

The tested build is ready for local production-mode preview. Engineering readiness is **91/100**. The deduction reflects missing Firefox, Safari and real-device coverage (4 points), a complete assistive-technology audit (3 points), and cold-network and sustained hardware measurements (2 points). A public release remains conditional on the target-environment checks above.

## V3.1 release candidate

`3.1.0-rc.1` passes every available local check. See the [V3.1 final audit](V3_1_FINAL_AUDIT.md). The conditions above still apply. In addition, Galaxy panning and zooming on software-rendered devices is slower than in V3 at mid-size archives, and a few cosmetic issues remain open. The release candidate is ready for local production-mode preview. It is not yet approved as a public production release.
