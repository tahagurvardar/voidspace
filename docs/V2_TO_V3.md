# V2 to V3

The historical V2 integration is identified by `v2-integration-verified` (`2986ed6`). It combined the original local-first data and timer hardening with bounded rendering. V3 builds on that history.

| Area | V2 | V3 |
| --- | --- | --- |
| Writing | Separate Clear mode | Home pairs quick writing with an adaptive WebGL sculpture |
| Archive | Bounded constellation preview plus full paginated list | Canvas Galaxy with category clusters, explicit relationships, favourites and full list access |
| Focus | Timestamp-based timer and stored history | Retains timestamp recovery, adds break kinds, daily goals and ambient layers |
| Analytics | Focus totals and history | Separate Insights view with trends, activity, distribution and history |
| Local data | Dexie schema v2 and backup format 1 | Dexie schema v3 and backup format 2, with schema and import coverage for existing V2 data |

The `#clear` and `#archive` hashes remain supported. A V2 backup can be imported into V3. Use separate browser contexts and origins for side-by-side evaluation, since an upgraded browser database is intended for V3 and the V2 reader does not support V3 backup format. See the [performance report](PERFORMANCE_REPORT.md) for workload differences.
