// Captures authentic screenshots of a locally running production build, seeded
// with synthetic demonstration data in an isolated, ephemeral browser context.
//
//   VOIDSPACE_SHOTS_URL=http://localhost:3210 VOIDSPACE_SHOTS_SET=v3 \
//   VOIDSPACE_SHOTS_OUT=../voidspace-portfolio-assets/v3 node scripts/capture-screenshots.mjs
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { syntheticDataset, seedPage } from './synthetic-data.mjs';

const url = new URL(process.env.VOIDSPACE_SHOTS_URL ?? 'http://localhost:3210');
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Local instances only.');
const set = process.env.VOIDSPACE_SHOTS_SET ?? 'v3';
const out = resolve(process.env.VOIDSPACE_SHOTS_OUT ?? `./screenshots-${set}`);
const only = process.env.VOIDSPACE_SHOTS_ONLY?.split(',');
const channel = process.env.PW_CHANNEL ?? 'msedge';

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
    { name: 'home', go: clickNav('home') },
    { name: 'galaxy', go: clickNav('galaxy') },
    {
      name: 'galaxy-details',
      go: async (page) => {
        await clickNav('galaxy')(page);
        await page.getByRole('button', { name: 'List', exact: true }).click();
        await page.getByTestId('galaxy-list').getByRole('button').first().click();
        await page.getByRole('button', { name: 'Map', exact: true }).click();
      },
    },
    { name: 'galaxy-list', go: async (page) => { await clickNav('galaxy')(page); await page.getByRole('button', { name: 'List', exact: true }).click(); } },
    { name: 'focus', go: clickNav('focus') },
    { name: 'insights', go: clickNav('insights') },
    { name: 'explore', go: hash('explore') },
    { name: 'settings', go: async (page) => page.getByRole('button', { name: 'Settings', exact: true }).first().click() },
  ],
};

const browser = await chromium.launch({
  ...(channel === 'chromium' ? {} : { channel }),
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
await mkdir(out, { recursive: true });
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
    await seedPage(page, syntheticDataset());
    for (const scene of SCENES[set]) {
      if (only && !only.includes(scene.name)) continue;
      await page.goto(url.href);
      await page.waitForTimeout(1200);
      await scene.go(page);
      await page.waitForTimeout(2600); // transitions, lazy chunks and a few rendered frames
      const file = join(out, `${set}-${scene.name}-${viewport.name}.png`);
      await page.screenshot({ path: file });
      process.stdout.write(`${file}
`);
    }
    await context.close();
  }
} finally {
  await browser.close();
}
