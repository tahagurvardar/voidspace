import { expect, test, type Page } from '@playwright/test';

/** Collects console errors and uncaught exceptions for the whole test. */
function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

const thoughtField = (page: Page) => page.getByLabel("What's on your mind?");

test('primary button text meets AA contrast in normal and hover states', async ({ page }) => {
  await page.goto('/#focus');
  const button = page.getByRole('button', { name: 'Start', exact: true });
  await expect(button).toBeEnabled();
  for (const state of ['normal', 'hover']) {
    if (state === 'hover') await button.hover();
    const ratios = await button.evaluate((el) => {
      const style = getComputedStyle(el);
      const luminance = (rgb: string) => {
        const channels = rgb.match(/[\d.]+/g)!.slice(0, 3).map(Number).map((v) => {
          const s = v / 255;
          return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
      };
      const foreground = luminance(style.color);
      const stops = style.backgroundImage.match(/rgb\([^)]+\)/g);
      if (!stops || stops.length !== 2) throw new Error('Expected a two-stop opaque RGB gradient');
      return stops.map((stop) => {
        const background = luminance(stop);
        return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
      });
    });
    for (const ratio of ratios) expect(ratio, `${state} gradient stop contrast`).toBeGreaterThanOrEqual(4.5);
  }
});


const HOME = 'Clear your mind.';
const homeHeading = (page: Page) => page.getByRole('heading', { level: 1, name: HOME });

/** Counts stored rows in one object store of the app's IndexedDB. */
async function countRows(page: Page, store: 'thoughts' | 'focusSessions'): Promise<number> {
  return page.evaluate(
    (name) =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('voidspace');
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(new Error('Opening the database was blocked'));
        req.onsuccess = () => {
          const db = req.result;
          try {
            const tx = db.transaction(name, 'readonly');
            const count = tx.objectStore(name).count();
            tx.oncomplete = () => {
              db.close();
              resolve(count.result);
            };
            tx.onabort = () => {
              db.close();
              reject(tx.error ?? new Error('Counting was aborted'));
            };
          } catch (error) {
            db.close();
            reject(error);
          }
        };
      }),
    store,
  );
}

async function saveThought(page: Page, text: string) {
  await thoughtField(page).fill(text);
  await page.getByRole('button', { name: 'Save thought' }).click();
  await expect(page.getByText('Thought saved to your galaxy.')).toBeVisible();
}

async function openGalaxyList(page: Page) {
  await page.getByTestId('nav-galaxy').click();
  await page.getByRole('button', { name: 'List', exact: true }).click();
  return page.getByTestId('galaxy-list');
}

test.describe('home & navigation', () => {
  test('settings traps focus, restores it, and remembers the single-key shortcut opt-out', async ({ page }) => {
    await page.goto('/');
    const settings = page.getByRole('button', { name: 'Settings', exact: true });
    await settings.click();
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    const close = dialog.getByRole('button', { name: 'Close', exact: true });
    const shortcuts = dialog.getByRole('checkbox', { name: 'Enable single-key navigation shortcuts (1–5)' });
    await close.focus();
    await page.keyboard.press('Shift+Tab');
    // Native dialogs can visit browser chrome before cycling back into the modal.
    // Background document controls must never receive focus.
    if (!(await page.evaluate(() => document.hasFocus()))) await page.keyboard.press('Shift+Tab');
    await expect(shortcuts).toBeFocused();
    await page.keyboard.press('Tab');
    if (!(await page.evaluate(() => document.hasFocus()))) await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    // Preferences render after the IndexedDB commit (not optimistically), so assert with a web-first wait.
    await shortcuts.click();
    await expect(shortcuts).not.toBeChecked();
    await close.click();
    await expect(settings).toBeFocused();
    await page.reload();
    await settings.click();
    await expect(shortcuts).not.toBeChecked();
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(settings).toBeFocused();
    await page.keyboard.press('3');
    await expect(homeHeading(page)).toBeVisible();
    await page.getByTestId('nav-focus').click();
    await page.keyboard.press('Escape');
    await expect(homeHeading(page)).toBeVisible();
  });

  test('Shift+Tab cycles through the Settings controls and returns to where it started', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    const close = dialog.getByRole('button', { name: 'Close', exact: true });
    await close.focus();
    const visited = new Set<string>();
    let returned = false;
    for (let i = 0; i < 40 && !returned; i++) {
      await page.keyboard.press('Shift+Tab');
      const stop = await page.evaluate(() => {
        const el = document.activeElement!;
        return { inside: !!el.closest('dialog'), type: el.getAttribute('type') ?? el.tagName.toLowerCase(), label: el.getAttribute('aria-label') };
      });
      expect(stop.inside, 'focus stays in the dialog').toBe(true);
      visited.add(stop.type);
      returned = stop.label === 'Close';
    }
    expect(returned, 'the cycle reaches Close again').toBe(true);
    for (const type of ['checkbox', 'radio', 'range', 'number']) expect([...visited]).toContain(type);
  });

  test('communicates the product immediately, without errors', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/');
    await expect(homeHeading(page)).toBeVisible();
    for (const id of ['home', 'galaxy', 'focus', 'insights']) await expect(page.getByTestId(`nav-${id}`)).toBeVisible();
    await expect(page.getByTestId('core-anchor')).toBeVisible();
    await expect(thoughtField(page)).toBeEditable();
    expect(errors).toEqual([]);
  });

  test('the primary actions are visible without scrolling', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    await expect(thoughtField(page)).toBeInViewport();
    await expect(page.getByRole('button', { name: 'Save thought' })).toBeInViewport();
    await expect(page.getByRole('button', { name: 'Start focus' })).toBeInViewport();
  });

  test('switches modes on the single route; back button returns', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('nav-focus').click();
    await expect(page.getByTestId('focus-scene')).toBeVisible();
    await expect(page).toHaveURL(/\/#focus$/);
    await page.getByTestId('nav-insights').click();
    await expect(page).toHaveURL(/\/#insights$/);
    await page.goBack();
    await expect(page.getByTestId('focus-scene')).toBeVisible();
    await page.goto('/#archive'); // V2 links keep working
    await expect(page.getByRole('heading', { level: 1, name: 'Galaxy' })).toBeAttached();
    await page.getByRole('link', { name: 'Skip to content' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    await expect(page).toHaveURL(/\/#archive$/);
    await page.getByRole('button', { name: 'Write a thought' }).click();
    await expect(homeHeading(page)).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/#archive$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Galaxy' })).toBeAttached();
  });

  test('is operable with the keyboard alone', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Tab'); // skip link
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
    for (let i = 0; i < 12; i++) {
      if (await page.getByTestId('nav-galaxy').evaluate((el) => el === document.activeElement)) break;
      await page.keyboard.press('Tab');
    }
    await expect(page.getByTestId('nav-galaxy')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Galaxy' })).toBeFocused();
    await page.keyboard.press('3');
    await expect(page.getByTestId('focus-scene')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(homeHeading(page)).toBeVisible();
  });

  test('has no horizontal overflow at this viewport', async ({ page }) => {
    for (const hash of ['', '#galaxy', '#focus', '#insights', '#explore']) {
      await page.goto(`/${hash}`);
      await expect(page.locator('#main h1')).toBeAttached();
      if (hash === '#explore') await expect(page.getByTestId('orbit-canvas')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), {
          message: `overflow on ${hash || 'home'}`,
        })
        .toBeLessThanOrEqual(0);
    }
  });
});

test.describe('thoughts & galaxy persistence', () => {
  test('a saved thought survives a reload and appears in the galaxy with its category', async ({ page }) => {
    await page.goto('/');
    await thoughtField(page).fill('Remember to water the plants');
    await page.locator('label', { hasText: /^Task$/ }).click();
    await expect(page.getByRole('radio', { name: 'Task' })).toBeChecked();
    await page.getByRole('button', { name: 'Save thought' }).click();
    await expect(page.getByText('Thought saved to your galaxy.')).toBeVisible();
    await page.getByRole('link', { name: 'View in galaxy' }).click();
    const details = page.getByTestId('selected-thought');
    await expect(details).toContainText('Remember to water the plants');
    await expect(details).toContainText('Task');
    await expect(page.getByTestId('galaxy-canvas')).toHaveAttribute('data-star-count', '1');
    await expect(details.getByRole('button', { name: 'Edit' })).toBeInViewport();

    await page.reload();
    await expect(page.getByTestId('galaxy-canvas')).toHaveAttribute('data-star-count', '1');
    const list = page.getByTestId('galaxy-list');
    await page.getByRole('button', { name: 'List', exact: true }).click();
    await expect(list.getByText('Remember to water the plants')).toBeVisible();
  });

  test('text typed before the scripts load is kept and can be saved', async ({ page }) => {
    let release!: () => void;
    const scriptsAllowed = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/_next/static/**/*.js', async (route) => {
      await scriptsAllowed;
      await route.continue();
    });
    await page.goto('/', { waitUntil: 'commit' });
    await thoughtField(page).click();
    await page.keyboard.type('Written on a slow connection');
    await expect(thoughtField(page)).toHaveValue('Written on a slow connection');
    await expect(page.getByRole('radio', { name: 'Idea' })).toHaveCount(0); // not interactive yet
    release();
    await page.locator('label', { hasText: /^Idea$/ }).click();
    await expect(thoughtField(page)).toHaveValue('Written on a slow connection');
    await page.getByRole('button', { name: 'Save thought' }).click();
    await expect(page.getByText('Thought saved to your galaxy.')).toBeVisible();
    await page.reload();
    const list = await openGalaxyList(page);
    await expect(list.getByText('Written on a slow connection')).toBeVisible();
  });

  test('a thought that is let go is never stored', async ({ page }) => {
    await page.goto('/');
    await thoughtField(page).fill('This should vanish');
    await page.getByRole('button', { name: 'Let it go' }).click();
    await expect(thoughtField(page)).toHaveValue('');
    await page.reload();
    await expect(homeHeading(page)).toBeVisible();
    expect(await countRows(page, 'thoughts')).toBe(0);
  });

  test('edit, favourite, link and delete thoughts in the galaxy', async ({ page }) => {
    await page.goto('/');
    await saveThought(page, 'Draft text');
    await saveThought(page, 'Related idea');
    const list = await openGalaxyList(page);
    await list.getByRole('button', { name: /Draft text/ }).click();
    const details = page.getByTestId('selected-thought');
    await details.getByRole('button', { name: 'Edit' }).click();
    await details.getByLabel('Edit thought').fill('Edited text');
    await details.getByRole('button', { name: 'Save changes' }).click();
    await expect(details.getByRole('heading', { name: 'Edited text' })).toBeVisible();
    await details.getByRole('button', { name: 'Add to favorites' }).click();
    await expect(details.getByRole('button', { name: 'Remove from favorites' })).toBeVisible();
    await details.getByRole('button', { name: 'Link a thought' }).click();
    await details.getByRole('button', { name: /Link: Related idea/ }).click();
    await expect(details.getByRole('button', { name: /Unlink: Related idea/ })).toBeVisible();
    await details.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete thought' }).click();
    await expect(list.getByText('Edited text')).toHaveCount(0);
    await expect(list.getByTestId('thought-item')).toHaveCount(1);
  });

  test('the star map is keyboard operable and zoomable', async ({ page }) => {
    await page.goto('/');
    await saveThought(page, 'First star');
    await saveThought(page, 'Second star');
    await page.getByTestId('nav-galaxy').click();
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    const canvas = page.getByTestId('galaxy-canvas');
    await canvas.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('selected-thought')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('selected-thought')).toHaveCount(0);
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.getByRole('button', { name: 'Fit all stars' }).click();
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 30, { steps: 5 });
    await page.mouse.up();
    // A drag pans; it never selects.
    await expect(page.getByTestId('selected-thought')).toHaveCount(0);
  });

  test('every Galaxy filter is fully visible and usable without scrolling the toolbar', async ({ page }) => {
    await page.goto('/');
    await saveThought(page, 'A filtered star');
    await page.getByTestId('nav-galaxy').filter({ visible: true }).first().click();
    const filters = page.getByTestId('galaxy-filters').getByRole('button');
    await expect(filters).toHaveCount(6);
    const viewport = page.viewportSize()!;
    for (const filter of await filters.all()) {
      const box = (await filter.boundingBox())!;
      expect(box.x, 'filter starts inside the viewport').toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, 'filter ends inside the viewport').toBeLessThanOrEqual(viewport.width);
      expect(box.height, 'filter remains a usable touch target').toBeGreaterThanOrEqual(32);
    }
    await page.getByTestId('galaxy-filters').getByRole('button', { name: 'Favorites' }).click();
    await expect(page.getByTestId('galaxy-filters').getByRole('button', { name: 'Favorites' })).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('focus timer', () => {
  test('synchronizes start, pause, resume and reset between tabs', async ({ page, context }) => {
    // Both tabs share this fixed wall clock; slow CI cannot cross the reset-confirmation threshold.
    await page.clock.setFixedTime(new Date('2026-10-16T09:00:00Z'));
    const other = await context.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await other.emulateMedia({ reducedMotion: 'reduce' });
    const errors = trackErrors(page);
    const otherErrors = trackErrors(other);
    try {
      await page.goto('/#focus');
      await other.goto('/#focus');
      await expect(other.getByRole('button', { name: 'Start', exact: true })).toBeEnabled();
      await page.getByRole('button', { name: '15 min' }).click();
      await expect(other.getByTestId('focus-remaining')).toHaveText('15:00');
      await page.getByRole('button', { name: 'Start', exact: true }).click();
      await expect(page.getByTestId('focus-status')).toContainText('In progress');
      await expect(other.getByTestId('focus-status')).toContainText('In progress');
      await other.getByRole('button', { name: 'Pause', exact: true }).click();
      await expect(page.getByTestId('focus-status')).toContainText('Paused');
      await expect(page.getByTestId('focus-remaining')).toHaveText(await other.getByTestId('focus-remaining').innerText());
      await page.getByRole('button', { name: 'Resume', exact: true }).click();
      await expect(other.getByTestId('focus-status')).toContainText('In progress');
      await other.getByRole('button', { name: 'Reset', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
      await expect(page.getByTestId('focus-remaining')).toHaveText('15:00');
      expect(errors).toEqual([]);
      expect(otherErrors).toEqual([]);
    } finally {
      await other.close();
    }
  });

  test('start, pause and resume reflect real elapsed time; a reload keeps the session', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-10-16T09:00:00') });
    await page.goto('/#focus');
    const pageNow = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(pageNow + 60_000);
    const remaining = page.getByTestId('focus-remaining');
    await page.getByRole('button', { name: '15 min' }).click();
    await expect(remaining).toHaveText('15:00');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(page.getByTestId('focus-status')).toContainText('In progress');
    await page.clock.fastForward(65_000);
    await expect(remaining).toHaveText('13:55');
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByTestId('focus-status')).toContainText('Paused');
    await page.clock.fastForward(120_000);
    await expect(remaining).toHaveText('13:55'); // paused time does not count
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(page.getByTestId('focus-status')).toContainText('In progress');
    await page.clock.fastForward(5_000);
    await expect(remaining).toHaveText('13:50');
    await page.reload();
    await expect(page.getByTestId('focus-status')).toContainText('In progress');
    await expect(remaining).toHaveText('13:50'); // the session survives the reload exactly
    await page.clock.fastForward(10_000);
    await expect(remaining).toHaveText('13:40');
  });

  test('completes after the planned time even without ticks, records it and offers a break', async ({ page }) => {
    await page.clock.install();
    await page.goto('/#focus');
    await page.getByRole('button', { name: '15 min' }).click();
    await expect(page.getByTestId('focus-remaining')).toHaveText('15:00');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(page.getByTestId('focus-status')).toContainText('In progress');
    // Jump the clock without running intermediate timers (like a suspended background tab).
    await page.clock.fastForward('15:01');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.getByTestId('focus-status')).toHaveText('Complete');
    await expect(page.getByTestId('daily-goal')).toContainText('Today 15 / 120 min');
    await page.getByRole('button', { name: 'Start short break' }).click();
    await expect(page.getByTestId('focus-kind')).toHaveText('Short break');
    await expect(page.getByTestId('focus-status')).toContainText('In progress');
    await page.getByTestId('nav-insights').click();
    await expect(page.getByTestId('session-table')).toContainText('Completed');
    await expect(page.getByTestId('insights-total')).toHaveText('15m');
  });
});

test.describe('cross-tab data integrity', () => {
  // Keep two-page concurrency tests light on 8 GB laptops and software-rendered CI.
  test.use({ reducedMotion: 'reduce' });
  test('two tabs mirror committed timer, preferences and deletion', async ({ page, context }) => {
    await page.goto('/#focus');
    const other = await context.newPage();
    try {
      await other.goto('/#focus');
      await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeEnabled();
      await expect(other.getByRole('button', { name: 'Start', exact: true })).toBeEnabled();
      await page.getByRole('button', { name: 'Start', exact: true }).click();
      await expect(other.getByTestId('focus-status')).toContainText('In progress');
      await other.getByRole('button', { name: 'Pause' }).click();
      await expect(page.getByTestId('focus-status')).toContainText('Paused');
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByRole('spinbutton', { name: /Daily focus goal/ }).fill('90');
      await page.getByRole('button', { name: 'Set goal' }).click();
      await page.getByRole('button', { name: 'Close' }).click();
      await expect(other.getByTestId('daily-goal')).toContainText('/ 90 min');
      await other.getByRole('button', { name: 'Settings', exact: true }).click();
      await other.getByRole('button', { name: 'Delete all data…' }).click();
      await other.getByLabel('Type DELETE to confirm').fill('DELETE');
      await other.getByRole('button', { name: 'Delete everything' }).click();
      await expect(page.getByTestId('focus-status')).toHaveText('Ready');
      await expect(page.getByTestId('daily-goal')).toContainText('/ 120 min');
      await page.reload();
      await expect(page.getByTestId('focus-status')).toHaveText('Ready');
      await expect(page.getByTestId('focus-remaining')).toHaveText('25:00');
      expect(await countRows(page, 'focusSessions')).toBe(0);
    } finally {
      await other.close();
    }
  });
});

test.describe('explore', () => {
  test('Orbit Lab and Echo Waves respond to pointer input and reset', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/#explore');
    const orbit = page.getByTestId('orbit-canvas');
    await expect(orbit).toBeVisible();
    const box = (await orbit.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 3, box.y + box.height / 3, { steps: 8 });
    await page.mouse.up();
    await page.getByRole('button', { name: 'Repel' }).click();
    await page.getByRole('tabpanel').getByRole('button', { name: 'Reset', exact: true }).click();

    await page.getByRole('tab', { name: 'Echo Waves' }).click();
    const echo = page.getByTestId('echo-canvas');
    await expect(page.getByText('Tap anywhere to send a wave.')).toBeVisible();
    await echo.click({ position: { x: 60, y: 60 } });
    await echo.click({ position: { x: 140, y: 80 } });
    await expect(page.getByText('Tap anywhere to send a wave.')).toBeHidden();
    await page.getByRole('tabpanel').getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(page.getByText('Tap anywhere to send a wave.')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('graceful degradation', () => {
  test('uses the WebGL sculpture when available', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/');
    const anchor = page.getByTestId('core-anchor');
    await expect(anchor).toHaveAttribute('data-render-mode', 'webgl');
    // The scene has drawn a frame (three.js is lazy-loaded; software GL can be slow).
    await expect(anchor).toHaveAttribute('data-webgl-ready', 'true', { timeout: 20_000 });
    await expect(page.getByTestId('core-canvas')).toHaveCount(1);
    // Once drawing, the SVG rendition fades out underneath.
    await expect(page.getByTestId('core-fallback').locator('..')).toHaveClass(/opacity-0/);
    // Saving a thought while the scene runs must not break rendering.
    await saveThought(page, 'Pulse the sculpture');
    expect(errors).toEqual([]);
  });

  test('falls back to the SVG sculpture without WebGL and stays fully functional', async ({ page }) => {
    await page.addInitScript(() => {
      const proto = HTMLCanvasElement.prototype as unknown as {
        getContext: (this: HTMLCanvasElement, type: string, ...rest: unknown[]) => unknown;
      };
      const original = proto.getContext;
      proto.getContext = function (type, ...rest) {
        if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null;
        return original.call(this, type, ...rest);
      };
    });
    await page.goto('/');
    await expect(page.getByTestId('core-anchor')).toHaveAttribute('data-render-mode', 'fallback');
    await expect(page.getByTestId('core-fallback')).toBeVisible();
    await saveThought(page, 'Works without WebGL');
    const list = await openGalaxyList(page);
    await expect(list.getByText('Works without WebGL')).toBeVisible();
  });

  test('reduced motion draws a still sculpture', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.getByTestId('core-anchor')).toHaveAttribute('data-render-mode', 'still');
    await expect(page.locator('[data-reduced-motion="true"]')).toHaveCount(1);
    await expect(page.getByTestId('core-anchor')).toHaveAttribute('data-webgl-ready', 'true', { timeout: 20_000 });
  });
});

test.describe('data', () => {
  test('export produces a versioned backup and delete-all clears data', async ({ page }) => {
    await page.goto('/');
    await saveThought(page, 'Backed up thought');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export backup' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^voidspace-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const text = await (await file.createReadStream()).toArray();
    const json = JSON.parse(Buffer.concat(text).toString('utf8'));
    expect(json).toMatchObject({ app: 'voidspace', formatVersion: 2 });
    expect(json.data.thoughts[0].content).toBe('Backed up thought');

    await page.getByRole('button', { name: 'Delete all data…' }).click();
    await page.getByLabel('Type DELETE to confirm').fill('DELETE');
    await page.getByRole('button', { name: 'Delete everything' }).click();
    await page.getByRole('button', { name: 'Close' }).click();
    expect(await countRows(page, 'thoughts')).toBe(0);
    await page.getByTestId('nav-galaxy').click();
    await expect(page.getByText('Your galaxy is waiting for its first star.')).toBeVisible();
  });

  test('imports a VOIDSPACE 2 backup with a preview', async ({ page }) => {
    await page.goto('/#galaxy');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const backup = {
      app: 'voidspace',
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      data: {
        thoughts: [{ id: 'imported-1', content: 'From a backup', category: 'idea', createdAt: Date.now() - 1000, updatedAt: Date.now() - 1000 }],
        focusSessions: [],
        preferences: { graphicsQuality: 'low' },
      },
    };
    await page.getByLabel('Import backup').setInputFiles({
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(backup)),
    });
    await expect(page.getByTestId('import-plan')).toContainText('1 thoughts (1 new');
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'List', exact: true }).click();
    await expect(page.getByTestId('galaxy-list').getByText('From a backup')).toBeVisible();
  });

  test('rejects an invalid backup and preserves saved thoughts after reload', async ({ page }) => {
    await page.goto('/');
    await saveThought(page, 'Keep this thought');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByLabel('Import backup').setInputFiles({
      name: 'bad.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"app":"voidspace","formatVersion":1,"data":{"thoughts":[{"id":"x"}]}}'),
    });
    await expect(page.getByRole('alert').filter({ hasText: 'invalid data' })).toBeVisible();
    await expect(page.getByTestId('import-plan')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Import', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Close' }).click();
    await page.reload();
    const list = await openGalaxyList(page);
    await expect(list.getByText('Keep this thought', { exact: true })).toBeVisible();
    await expect(list.getByTestId('thought-item')).toHaveCount(1);
  });
});

test.describe('rendering resource budgets', () => {
  test('WebGL sleeps while hidden, resumes, and is released when leaving Home', async ({ page }) => {
    await page.addInitScript(() => {
      const counts = { clears: 0 };
      Object.defineProperty(window, '__perfTestCounts', { value: counts });
      const proto = WebGL2RenderingContext.prototype;
      const original = proto.clear;
      proto.clear = function (mask: number) {
        counts.clears++;
        original.call(this, mask);
      };
    });
    await page.goto('/');
    const anchor = page.getByTestId('core-anchor');
    await expect(anchor).toHaveAttribute('data-webgl-ready', 'true', { timeout: 20_000 });
    await expect(page.getByTestId('core-fallback')).toHaveAttribute('data-animate', 'false');
    const count = () => page.evaluate(() => (window as unknown as { __perfTestCounts: { clears: number } }).__perfTestCounts.clears);
    const first = await count();
    await expect.poll(count).toBeGreaterThan(first);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const hidden = await count();
    await page.waitForTimeout(450);
    expect(await count()).toBe(hidden);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect.poll(count).toBeGreaterThan(hidden);
    await page.getByTestId('nav-focus').click();
    await expect(page.getByTestId('core-canvas')).toHaveCount(0);
    const away = await count();
    await page.waitForTimeout(450);
    expect(await count()).toBe(away);
  });
});
