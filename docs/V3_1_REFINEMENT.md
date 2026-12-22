# V3.1 visual refinement

V3.1 refines the V3 observatory design without changing the product architecture, data model, backup format or navigation. An external visual review of the V3 screenshots found the product functional but below its design target. The main gaps were a dark, sparse Home sculpture, a sparse Galaxy, a Focus horizon that read as a plain gradient, and native-looking controls in Explore and Settings. This document records what changed and why.

## Previous issues and changes

| Area | V3 issue | V3.1 change |
| --- | --- | --- |
| Living Core | Every particle flowed along the knot at its own speed, so the 14 filaments dissolved into random dust within seconds. The ribbon looked dim and lacked structure. | Strand particles are spaced by the golden-ratio sequence and share one flow speed per strand, so spacing holds over time. One-pixel strand lines (26 strands) give structural continuity at any particle budget. The ribbon twists once per loop, which concentrates strands into edge highlights. A few hundred faint centre-line sprites stand in for bloom. Cyan and lavender are separated by ribbon face, and the back of the knot fades to violet. |
| Living Core framing | At 1920×1080 the knot measured about 900 px and an orbit crossed the composer. | The hero height is capped on `2xl` screens. 1366, 1440 and 390 framing is unchanged. |
| Galaxy | Sparse field, weak lines, small grey labels, mobile filters clipped in a horizontal scroll. | Two parallax dust layers and three restrained nebula washes, all decorative and visually distinct from thoughts (≤2 px, no glow). Lines get a soft light pass and category-to-category gradients. Labels are larger, tinted by category, shadowed and drawn last. The selected star has a brighter halo, a double ring and a reticle. Filters wrap, so all six are always visible. |
| Focus | The planet was a CSS disc with a gradient. | A procedural horizon painted once per resize on the sky canvas: foreshortened, noise-clustered cloud bands, an inner rim light, layered atmospheric scattering, a centred horizon glow and a faint galactic dust band. No animation loop. The sky dims slightly while a session runs. The ring gains a faint light pass, an inner guide circle, a haloed progress dot and a muted paused state. |
| Insights | A small fixed heatmap and an empty lower-left column. | A responsive heatmap with larger cells and today outlined. A row of period statistics (sessions, active days, average and longest session), all derived from stored sessions. Periods wrap at 320 px instead of hiding Custom in a scroll. |
| Explore and Settings | Native grey checkbox and range tracks, a flat canvas frame, misaligned Settings buttons. | Range inputs with a value-filled track and glowing thumb, a real switch for sound and styled checkboxes, all native inputs with unchanged semantics. Explore canvases sit in a vignetted frame that rings on keyboard focus. Settings actions align with their inputs. |
| Small screens | At 320×568 the Galaxy fit button sat under the tab bar. | The map minimum height fits the zoom controls. Map/List collapse to icons below 360 px, keeping their accessible names. |
| Deep links | The prerendered page is Home, so `#galaxy`, `#insights` and `#explore` requested their panel chunk only after hydration had rendered Home. | The shell starts that chunk download as soon as its module runs in the browser. |

## Technical decisions

- **Density through distribution, not particle count.** Profile particle budgets are unchanged: Auto starts at 12,100 of 22,000 particles. Apparent density comes from evenly spaced, coherently flowing strands and line strands. Strand lines cost 26 × 150–360 segments per profile. Glow sprites cost 110–320 points.
- **No post-processing.** A full-screen bloom pass was rejected for fill-rate cost on integrated GPUs. The glow sprites are drawn in the same scene as large, faint additive points.
- **Prefix property preserved.** Strands are visited in a stride coprime with the strand count, and positions follow a low-discrepancy sequence. Any prefix of the particle buffer still covers the whole knot, so Auto can shrink the draw range without visible holes. Unit tests cover strand spacing and prefix coverage.
- **Galaxy stays Canvas 2D and on demand.** Decorative layers add about 530 one- or two-pixel rectangles and three gradients per redraw. Per-line gradients are used only up to 400 explicit links. Culling, the spatial index and the large-archive level of detail are unchanged.
- **Focus paints once.** The horizon is painted when the canvas resizes, not every frame, so an active session costs no rendering.
- **Native controls.** Inputs keep their native elements, roles, labels and keyboard behaviour. Only the drawing changes.

## Verification and measurements

Test results, benchmark comparisons, accessibility findings and release readiness are recorded in the [V3.1 final audit](V3_1_FINAL_AUDIT.md).
