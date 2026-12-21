// Responsive audit against a locally running production build. For every
// representative viewport and every screen it checks horizontal overflow,
// that the page heading exists, and (on Home) that the primary actions are on
// screen without scrolling. Synthetic data only, in an ephemeral context.
//
//   VOIDSPACE_URL=http://localhost:3210 node scripts/check-responsive.mjs
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { syntheticDataset, seedPage } from './synthetic-data.mjs';

const url = new URL(process.env.VOIDSPACE_URL ?? 'http://localhost:3210');
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Local instances only.');
const shots = process.env.VOIDSPACE_RESPONSIVE_SHOTS ? resolve(process.env.VOIDSPACE_RESPONSIVE_SHOTS) : null;
const VIEWPORTS = [
  [320, 568, true], [375, 812, true], [390, 844, true], [430, 932, true],
  [768, 1024, true], [1366, 768, false], [1440, 900, false], [1920, 1080, false],
];
const SCREENS = ['', '#galaxy', '#focus', '#insights', '#explore'];

const browser = await chromium.launch({
  ...(process.env.PW_CHANNEL === 'chromium' ? {} : { channel: process.env.PW_CHANNEL ?? 'msedge' }),
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
if (shots) await mkdir(shots, { recursive: true });
const failures = [];
try {
  for (const [width, height, touch] of VIEWPORTS) {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: touch && width < 768, hasTouch: touch, locale: 'en-US' });
    const page = await context.newPage();
    await page.goto(url.href);
    await page.waitForTimeout(800);
    await seedPage(page, syntheticDataset());
    await page.reload();
    for (const hash of SCREENS) {
      await page.goto(`${url.href}${hash}`);
      await page.locator(`[data-mode="${hash.slice(1) || 'home'}"]`).waitFor();
      await page.locator('#main h1').waitFor({ state: 'attached' });
      await page.waitForTimeout(700);
      const result = await page.evaluate(() => {
        const doc = document.documentElement;
        // The phone tab bar is fixed over the bottom of the page; content under it is not visible.
        const nav = document.querySelector('nav[aria-label="Primary"]');
        const navTop = nav && getComputedStyle(nav).position === 'fixed' ? nav.getBoundingClientRect().top : window.innerHeight;
        const inView = (el) => {
          if (!el) return false;
          const r = el.getBoundingClientRect();
          return r.top >= 0 && r.bottom <= Math.min(window.innerHeight, navTop) && r.left >= 0 && r.right <= window.innerWidth;
        };
        // Elements whose right edge leaves the viewport (ignoring intentionally scrollable strips).
        const offenders = [...document.querySelectorAll('#main *')]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.right <= window.innerWidth + 1) return false;
            for (let p = el.parentElement; p; p = p.parentElement) {
              const o = getComputedStyle(p).overflowX;
              if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return false;
            }
            return true;
          })
          .slice(0, 3)
          .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 2).join('.')}`);
        return {
          overflow: doc.scrollWidth - doc.clientWidth,
          offenders,
          field: inView(document.querySelector('textarea')),
          save: inView(document.querySelector('button[aria-label="Save thought"]')),
          start: inView([...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Start focus') ?? null),
        };
      });
      const label = `${width}x${height} ${hash || 'home'}`;
      const problems = [];
      if (result.overflow > 0) problems.push(`horizontal overflow ${result.overflow}px`);
      if (result.offenders.length) problems.push(`clipped: ${result.offenders.join(', ')}`);
      if (hash === '' && !(result.field && result.save && result.start)) problems.push(`primary actions off-screen ${JSON.stringify(result)}`);
      if (problems.length) failures.push(`${label}: ${problems.join('; ')}`);
      process.stdout.write(`${problems.length ? 'FAIL' : 'ok  '} ${label}\n`);
      if (shots) await page.screenshot({ path: join(shots, `${width}x${height}-${hash.replace('#', '') || 'home'}.png`) });
    }
    await context.close();
  }
} finally {
  await browser.close();
}
if (failures.length) {
  process.stdout.write(`\n${failures.length} problem(s):\n${failures.join('\n')}\n`);
  process.exitCode = 1;
}
