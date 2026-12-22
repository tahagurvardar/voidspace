# Accessibility and compatibility

The shell includes a skip link and focuses the destination heading on explicit navigation. Settings uses a native dialog, restores focus, and lets users disable single-key mode shortcuts. Form inputs have accessible labels, focus is visible, and status and validation messages are available to assistive technologies.

Galaxy offers a paginated List for keyboard and screen-reader use. The Canvas map supports spatial navigation and is also operable by pointer or touch. Insights includes text summaries of the chart values. Reduced motion and the SVG Living Core fallback give access to writing without animated WebGL. Focus audio starts only after interaction.

The responsive review covers 320×568, 375×812, 390×844, 430×932, 768×1024, 1366×768, 1440×900 and 1920×1080. Desktop and mobile Playwright coverage includes keyboard navigation, dialog focus, contrast checks and overflow. This targets selected WCAG 2.2 AA criteria. Full conformance, screen-reader interoperability, browser zoom, Safari and real-device mobile coverage remain open. Firefox and WebKit are covered by the same E2E suite in Playwright, not by the installed browsers.

## V3.1.1 changes

Dialogs wrap Tab and Shift+Tab between their first and last control instead of relying on each browser's native order. Settings, Reset and Delete receive focus when clicked, so closing the dialog returns there in WebKit too. After navigation, the new heading takes focus only if the user has not moved focus in the meantime. Text typed on Home before hydration is kept. In WebKit, Tab skips links by default, which is a browser setting.

## V3.1 changes

Range inputs, checkboxes and the sound switch are restyled but remain native inputs with their existing labels, roles and keyboard behaviour. Range thumbs show a glow ring on keyboard focus. Explore frames show an outline while their canvas has keyboard focus. All six Galaxy filters stay visible at every width: an E2E test checks that each filter lies inside the viewport and is at least 32 px tall. At 320 px the Galaxy zoom controls stay above the tab bar, the Map and List toggles become icons that keep their accessible names, and Insights periods wrap instead of scrolling. The Focus sky dims during a session through an opacity transition that is disabled under reduced motion. The Living Core keeps its still frame for reduced motion and its SVG fallback.
