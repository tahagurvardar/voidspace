// Captures authentic screenshots of a locally running production build, seeded
// with synthetic demonstration data in an isolated, ephemeral browser context.
//
//   VOIDSPACE_SHOTS_URL=http://localhost:3210 VOIDSPACE_SHOTS_SET=v31 \
//   VOIDSPACE_SHOTS_OUT=../voidspace-portfolio-assets/v3 node scripts/capture-screenshots.mjs
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { syntheticDataset, seedPage } from './synthetic-data.mjs';

const url = new URL(process.env.VOIDSPACE_SHOTS_URL ?? 'http://localhost:3210');
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Local instances only.');
const set = process.env.VOIDSPACE_SHOTS_SET ?? 'v31';
const out = resolve(process.env.VOIDSPACE_SHOTS_OUT ?? `./screenshots-${set}`);
const only = process.env.VOIDSPACE_SHOTS_ONLY?.split(',');
const channel = process.env.PW_CHANNEL ?? 'msedge';
const demo = syntheticDataset();

const VIEWPORTS = (process.env.VOIDSPACE_SHOTS_VIEWPORTS ?? 'desktop-1920,desktop-1440,mobile-390')
  .split(',')
  .map((name) => ({
    'desktop-1920': { name, width: 1920, height: 1080, mobile: false },
    'desktop-1440': { name, width: 1440, height: 900, mobile: false },
    'desktop-1366': { name, width: 1366, height: 768, mobile: false },
    'mobile-390': { name, width: 390, height: 844, mobile: true },
    'mobile-320': { name, width: 320, height: 568, mobile: true },
  })[name]);

const clickNav = (id) => async (page) => {
  const target = page.getByTestId(`nav-${id}`).filter({ visible: true }).first();
  await target.click();
};

const hash = (id) => async (page) => {
  await page.goto(`${url.href}#${id}`);
};

const SCENES = {
  // V2 routes modes through the URL hash.
  v2: [
    { name: 'home', go: async () => {} },
    { name: 'clear', go: hash('clear') },
    { name: 'focus', go: hash('focus') },
    { name: 'explore', go: hash('explore') },
    { name: 'archive', go: hash('archive') },
    {
      name: 'settings',
      go: async (page) => page.getByRole('button', { name: 'Settings', exact: true }).first().click(),
    },
  ],
  v3: [
    {
      name: 'home',
      go: async (page) => {
        await clickNav('home')(page);
        await page.locator('[data-testid="core-anchor"][data-webgl-ready="true"]').waitFor();
      },
    },
    {
      name: 'galaxy',
      go: async (page) => {
        await clickNav('galaxy')(page);
        await page.locator(`[data-testid="galaxy-canvas"][data-star-count="${demo.thoughts.length}"]`).waitFor();
      },
    },
    {
      name: 'galaxy-details',
      ready: 'selected-thought',
      go: async (page) => {
        await clickNav('galaxy')(page);
        await page.getByRole('button', { name: 'List', exact: true }).click();
        await page.getByTestId('galaxy-list').getByRole('button').first().click();
        await page.getByRole('button', { name: 'Map', exact: true }).click();
      },
    },
    { name: 'galaxy-list', ready: 'galaxy-list', go: async (page) => { await clickNav('galaxy')(page); await page.getByRole('button', { name: 'List', exact: true }).click(); } },
    { name: 'focus', ready: 'focus-scene', go: clickNav('focus') },
    {
      name: 'insights',
      ready: 'session-table',
      go: async (page) => {
        await clickNav('insights')(page);
        await page.getByRole('radio', { name: '7 days', exact: true }).click();
      },
    },
    { name: 'explore', ready: 'orbit-canvas', go: hash('explore') },
    { name: 'settings', ready: 'core-status', go: async (page) => page.getByRole('button', { name: 'Settings', exact: true }).first().click() },
  ],
};

// V3.1 uses the V3 screens, then a separate Living Core pass (below).
SCENES.v31 = SCENES.v3;

/**
 * Living Core: the rendered sculpture alone. Graphics are set to Standard in
 * Settings (a user-facing option), and every other interface element is made
 * invisible so the crop contains no inputs, buttons or navigation.
 */
async function captureLivingCore(page, viewport) {
  await page.goto(url.href);
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
  await page.locator('label').filter({ hasText: /^Standard$/ }).first().click();
  await page.keyboard.press('Escape');
  await page.goto('about:blank');
  await page.goto(url.href);
  await page.locator('[data-testid="core-anchor"][data-webgl-ready="true"]').waitFor();
  await page.waitForTimeout(3500);
  const style = await page.addStyleTag({
    content: `body * { visibility: hidden !important; }
      [data-testid="core-anchor"], [data-testid="core-anchor"] * { visibility: visible !important; }`,
  });
  const file = join(out, `${set}-living-core-${viewport.name}.png`);
  await page.getByTestId('core-anchor').screenshot({ path: file, scale: 'css' });
  await style.evaluate((el) => el.remove());
  process.stdout.write(`${file}
`);
}

await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  ...(channel === 'chromium' ? {} : { channel }),
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  for (const viewport of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: viewport.mobile ? 2 : 1,
      isMobile: viewport.mobile,
      hasTouch: viewport.mobile,
      reducedMotion: 'no-preference',
      locale: process.env.VOIDSPACE_SHOTS_LOCALE ?? 'en-US',
    });
    const page = await context.newPage();
    await page.goto(url.href);
    await page.waitForTimeout(1500);
    await seedPage(page, demo);
    await page.reload();
    for (const scene of SCENES[set]) {
      if (only && !only.includes(scene.name)) continue;
      await page.goto(url.href);
      await page.waitForTimeout(1200);
      await scene.go(page);
      if (scene.ready) await page.getByTestId(scene.ready).waitFor();
      await page.waitForTimeout(2600); // transitions, lazy chunks and a few rendered frames
      const file = join(out, `${set}-${scene.name}-${viewport.name}.png`);
      await page.screenshot({ path: file, scale: 'css' });
      process.stdout.write(`${file}
`);
      if (set === 'v3' && scene.name === 'home') {
        const sculpture = join(out, `v3-living-core-${viewport.name}.png`);
        await page.getByTestId('core-anchor').screenshot({ path: sculpture, scale: 'css' });
        process.stdout.write(`${sculpture}\n`);
      }
    }
    if (set === 'v31' && (!only || only.includes('living-core'))) await captureLivingCore(page, viewport);
    await context.close();
  }
} finally {
  await browser.close();
}
