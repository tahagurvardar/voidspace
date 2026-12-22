# VOIDSPACE V3.1

VOIDSPACE is a local-first web app for capturing thoughts, focusing, and reviewing personal activity. Save a thought from Home or release it without storing it. Organise saved thoughts in Galaxy, use Focus for timed sessions and breaks, and use Insights to see patterns in your own data. Explore includes Orbit Lab and Echo Waves.

## Run locally

Use a Node.js version allowed by `package.json` (CI uses Node.js 24) and pnpm.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

For a production preview:

```sh
pnpm build
pnpm start -H 127.0.0.1 -p 3210
```

Open [the local preview](http://127.0.0.1:3210). The build fetches the font assets and the running app serves them from its own origin.

## Everyday use

- **Home** keeps writing available while the interactive Three.js Living Core loads. A lightweight SVG rendition supports devices and settings that use the fallback.
- **Galaxy** groups thoughts by category and draws links you create. Switch to List to browse with a keyboard or screen reader. Search, filter, favourite, edit, and delete saved thoughts.
- **Focus** supports sessions, breaks, pause and resume, full screen, reload recovery, and optional procedural ambient sound. Audio requires interaction.
- **Insights** derives trends, category distribution, activity and session history from local records.
- **Settings** controls motion, graphics, keyboard shortcuts and data. The shortcuts are `1` Home, `2` Galaxy, `3` Focus, `4` Insights, `5` Explore, and `Esc` Home. In the composer, Enter saves and Shift+Enter adds a line.

Thoughts, sessions and preferences live in IndexedDB on the current origin and browser profile. There is no account or server-side data store. Export backups before clearing site data or moving browsers.

## Engineering checks

```sh
pnpm typecheck
pnpm lint
pnpm test --maxWorkers=1
pnpm build
pnpm test:e2e --workers=1 --project=desktop
pnpm test:e2e --workers=1 --project=mobile
```

Serve the build on port 3210 first to reuse it in both local browser runs. The default local runner uses Microsoft Edge. See the test plan for the exact coverage and limits.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Test plan](docs/TEST_PLAN.md)
- [Performance report](docs/PERFORMANCE_REPORT.md)
- [Security and data integrity](docs/SECURITY_AND_DATA_INTEGRITY.md)
- [Accessibility and compatibility](docs/ACCESSIBILITY_AND_COMPATIBILITY.md)
- [Production readiness](docs/PRODUCTION_READINESS.md)
- [V2 to V3](docs/V2_TO_V3.md)
- [Portfolio case study](docs/PORTFOLIO_CASE_STUDY.md)
- [Final engineering audit](docs/FINAL_ENGINEERING_AUDIT.md)
- [V3.1 refinement](docs/V3_1_REFINEMENT.md)
- [V3.1 final audit](docs/V3_1_FINAL_AUDIT.md)
- [v3.1.1 release notes](docs/RELEASE_NOTES_v3.1.1.md)
