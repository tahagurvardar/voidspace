# Security and data integrity

VOIDSPACE stores thoughts, focus sessions, preferences and current timer state in IndexedDB. It has no account, telemetry, backend data store or cross-device sync. Notes render as text and the URL contains only navigation state. The response sets `nosniff`, a strict referrer policy, frame denial and a permissions policy for camera, microphone and geolocation.

- **Migration.** Dexie schema v3 adds the multi-entry relationship index. Thought favourites, links and session kinds are optional on legacy data. An absent session kind means focus. Backup format 2 migrates format 1; the historical V2 build cannot import V3 backups.
- **Import.** The 32 MiB cap and per-table row limits bound accepted backups. Parsing checks schema, timestamps, IDs and duplicates. Preview shows intended changes, the user chooses conflict handling, and application is transactional. An outdated preview can be rejected if the data generation changed. A backup is plain JSON and may contain private text.
- **Writes and recovery.** Repositories update both sides of a relationship and clean up links when a thought is deleted. Timer changes and terminal history records are transactional. Concurrent tabs observe committed state. Storage errors are surfaced to the user.
- **Deletion and retention.** Deleting all data requires entering a confirmation phrase. Clearing browser site data or losing a profile can remove the only stored copy. Settings can request persistent storage where the browser supports it. Export before moving between profiles, origins or versions.

Migration, rollback, concurrent writes, backup compatibility and import fail-closed behaviour have dedicated regression coverage. See the [test plan](TEST_PLAN.md) for the suite and [readiness report](PRODUCTION_READINESS.md) for the release decision.
