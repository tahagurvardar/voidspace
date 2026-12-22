# VOIDSPACE v3.1.1

A maintenance patch for v3.1.0. No redesign, data change or dependency change. Backups and stored data stay compatible.

## Fixed

- **Early typing was lost.** Text typed on Home before the page's scripts finished loading was erased in every browser. Home now keeps it, and it can be saved as usual.
- **Tab order in dialogs.** In Firefox and WebKit, Shift+Tab from the first control landed on the dialog box itself, and Firefox stayed there. Tab and Shift+Tab now wrap between the first and last control in every browser.
- **Focus after closing a dialog in Safari's engine.** WebKit does not focus a clicked button, so focus was lost when Settings, Reset or Delete dialogs closed. It now returns to the button that opened the dialog.
- **Late focus change after navigation.** If a page took a moment to load, its heading could take focus away from a control the user had already moved to. It no longer does.

## Known limitations

- In WebKit, Tab skips links unless the user turns that on in Safari's settings. This is a browser setting. The number-key shortcuts and the on-screen navigation still work.
- Safari on a physical iPhone, iPad or Mac has not been tested. WebKit coverage uses Playwright's WebKit build and an emulated iPhone 15 profile.
- The software-rendering limits described in the [performance report](PERFORMANCE_REPORT.md) still apply.
