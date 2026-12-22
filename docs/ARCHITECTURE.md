# Architecture

VOIDSPACE serves a statically prerendered route with a client shell. Home is available in the initial page. A deep link to another panel starts that panel's chunk download while the shell hydrates. The shell owns navigation and Preferences and Focus runtime wiring. Galaxy, Insights, Explore and Settings panels load on demand. The hash identifies the active view and supports browser history. Legacy links to `#clear` and `#archive` resolve to Home and Galaxy.

| Boundary | Location and responsibilities |
| --- | --- |
| Routing and metadata | `src/app`, `src/components/layout`. Next.js App Router, document metadata, locally served Inter and Newsreader, mode routing and accessible focus. |
| Client state | `src/store`, `src/features/focus`. Zustand for UI, preferences and renderer signals. Focus transitions are driven by a timestamp-based state machine. |
| Persistence | `src/lib/storage`. Dexie schema, repositories, transactions, versioned backup and error mapping. Components observe stored values through `src/hooks/useLiveData.ts`. |
| Home graphics | `src/components/sculpture`, `src/lib/graphics`. A lazy Three.js and React Three Fiber scene renders a procedural torus-knot ribbon in seven draw calls: one-pixel strand lines, strand particles that flow coherently along them, a few hundred faint centre-line glow sprites in place of a bloom pass, orbits and dust. Shaders derive every position from stored parameters, so animation only updates uniforms. The SVG fallback is available immediately. Profiles cap resolution, particles, glow sprites and strand segments. Auto adjusts to observed frame times. |
| Galaxy | `src/features/galaxy`. Canvas 2D drawn on demand, category clusters, timestamp-ordered golden-angle spiral positions, stable per-ID jitter and a uniform spatial index. A decorative two-layer parallax star field and nebula washes stay visually distinct from thought stars. Lines represent explicit links only. List renders 30 thoughts per page. |
| Focus and Insights | `src/features/focus`, `src/features/insights`, `src/lib/audio`. Focus paints its sky and procedural planetary horizon onto one Canvas once per resize, with no animation loop, and synthesises ambient audio locally. Insights derives date-based summaries from persisted records. |
| Explore | `src/features/explore`. Orbit and Echo simulation engines use Canvas 2D and shared frame scheduling. |

Home owns the active WebGL scene. Galaxy, Focus and Explore use other rendering paths. Moving between panels releases their view resources. Graphics preferences and visibility influence scheduling. The estimated search, layout and rendering costs depend on different inputs. The DOM list is bounded, while the Galaxy layout retains an entry per loaded thought. The layout sorts per category in O(n log n) worst case, then builds its index in O(n) passes.

Next.js 16.4.5 and React 19.3.1 provide the application shell, TypeScript 6.0.3 checks the domain and UI code, and Tailwind CSS 4.3.3 supplies styles and tokens. The lockfile is the reference for reproducible package versions.

The app can keep using local records after its required assets load. It has no service worker to guarantee a cold offline reload. Browser storage is scoped to the origin and profile.
