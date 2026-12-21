// V2/V3 browser benchmark against a locally running production build.
// Seeds isolated synthetic archives (0/100/500/1000/5000 thoughts) into an
// ephemeral Playwright context and measures, per size, after one warm-up run:
//   - archive/galaxy ready time (navigation start → view rendered)
//   - DOM element count and used JS heap with the archive open
//   - search input-to-next-frame latency
//   - backup export and import duration
// Optionally (VOIDSPACE_BENCH_FRAMES=1) samples idle frame cadence and long
// tasks on Home in a headed window without forcing software WebGL.
//
//   VOIDSPACE_BENCH_URL=http://localhost:3210 VOIDSPACE_BENCH_APP=v3 node scripts/benchmark-v3.mjs
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { cpus, totalmem, platform, release } from 'node:os';
import { syntheticDataset, seedPage } from './synthetic-data.mjs';

const url = new URL(process.env.VOIDSPACE_BENCH_URL ?? 'http://localhost:3210');
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Local instances only.');
const app = process.env.VOIDSPACE_BENCH_APP ?? 'v3';
const configuredSizes = (process.env.VOIDSPACE_BENCH_SIZES ?? '0,100,500,1000,5000').trim();
const sizes = configuredSizes ? configuredSizes.split(',').map(Number) : [];
const frames = process.env.VOIDSPACE_BENCH_FRAMES === '1';
const runs = Number(process.env.VOIDSPACE_BENCH_RUNS ?? 3);
if (!Number.isInteger(runs) || runs < 1 || sizes.some((n) => !Number.isInteger(n) || n < 0)) {
  throw new Error('Expected positive run count and nonnegative integer archive sizes.');
}
if (!sizes.length && !frames) throw new Error('Select archive sizes or enable headed frame sampling.');
const out = resolve(process.env.VOIDSPACE_BENCH_OUT ?? `./benchmark-${app}.json`);
const channel = process.env.PW_CHANNEL ?? 'msedge';

const APP = {
  v2: {
    archive: '#archive',
    ready: (n) => (n === 0 ? 'text=Your archive is empty' : '[data-testid="constellation-node"]'),
    stars: '[data-testid="constellation-node"]',
    search: 'Search the archive',
  },
  v3: {
    archive: '#galaxy',
    ready: (n) => (n === 0 ? 'text=Your galaxy is waiting for its first star.' : `[data-testid="galaxy-canvas"][data-star-count="${n}"]`),
    stars: '[data-testid="galaxy-canvas"]',
    search: 'Search thoughts',
  },
}[app];
if (!APP) throw new Error(`Unknown app ${app}`);

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[Math.floor((s.length - 1) / 2)] + s[Math.floor(s.length / 2)]) / 2 : null;
};

async function measureSize(browser, n) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, locale: 'en-US', acceptDownloads: true });
  try {
    const seed = await context.newPage();
    await seed.goto(new URL(APP.archive, url).href);
    const data = syntheticDataset({ thoughts: n, sessions: Math.min(n, 400), seed: 21, now: Date.UTC(2026, 0, 1) });
    await seedPage(seed, data);
    await seed.close();
    const samples = { readyMs: [], layoutStars: [], domNodes: [], heapMb: [], searchMs: [], exportMs: [], importMs: [] };
    for (let r = 0; r <= runs; r++) {
      const warm = r === 0;
      // A separate document resets the navigation time origin and all live queries.
      const page = await context.newPage();
      await page.goto(new URL(APP.archive, url).href, { waitUntil: 'commit' });
      await page.locator(APP.ready(n)).first().waitFor({ timeout: 60_000 });
      const ready = await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done(performance.now()))));
      const stars = n === 0 ? 0 : app === 'v2'
        ? await page.locator(APP.stars).count()
        : Number(await page.locator(APP.stars).getAttribute('data-star-count'));
      const dom = await page.evaluate(() => document.getElementsByTagName('*').length);
      const heap = await page.evaluate(() => (performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null));
      let search = null;
      if (n > 0) {
        search = await page.getByRole('searchbox', { name: APP.search }).evaluate(async (input) => {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          const t0 = performance.now();
          setter.call(input, 'focus');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
          const t1 = performance.now();
          setter.call(input, '');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          return t1 - t0;
        });
      }
      // Export through the real UI: click → download event.
      await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
      const t0 = Date.now();
      const download = page.waitForEvent('download', { timeout: 120_000 });
      await page.getByRole('button', { name: 'Export backup' }).click();
      const file = await download;
      const exportMs = Date.now() - t0;
      const path = await file.path();
      // Import the same file back (all identical → nothing written, full validation and diff still run).
      const t1 = Date.now();
      await page.getByLabel('Import backup').setInputFiles(path);
      await page.getByTestId('import-plan').waitFor({ timeout: 120_000 });
      await page.getByRole('button', { name: 'Import', exact: true }).click();
      await page.getByText(/^Imported /).first().waitFor({ timeout: 120_000 });
      const importMs = Date.now() - t1;
      await page.close();
      if (!warm) {
        samples.readyMs.push(ready);
        samples.layoutStars.push(stars);
        samples.domNodes.push(dom);
        if (heap !== null) samples.heapMb.push(heap);
        if (search !== null) samples.searchMs.push(search);
        samples.exportMs.push(exportMs);
        samples.importMs.push(importMs);
      }
    }
    return Object.fromEntries(Object.entries(samples).map(([k, v]) => [k, { median: median(v), samples: v.map((x) => Math.round(x * 10) / 10) }]));
  } finally {
    await context.close();
  }
}

async function measureFrames() {
  const browser = await chromium.launch({ ...(channel === 'chromium' ? {} : { channel }), headless: false });
  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
    await context.addInitScript(() => {
      window.__longTasks = [];
      try {
        new PerformanceObserver((list) => list.getEntries().forEach((e) => window.__longTasks.push(e.duration))).observe({ type: 'longtask', buffered: true });
      } catch {}
    });
    const page = await context.newPage();
    await page.goto(url.href);
    await page.waitForTimeout(4000); // lazy chunks, first frames, Auto quality settling
    if (await page.evaluate(() => document.hidden)) throw new Error('Keep the headed benchmark foregrounded.');
    const sample = () => page.evaluate(
      () =>
        new Promise((done) => {
          const start = performance.now();
          const intervals = [];
          let last = start;
          window.__longTasks.length = 0;
          const frame = (now) => {
            intervals.push(now - last);
            last = now;
            if (now - start < 2000) return requestAnimationFrame(frame);
            const sorted = intervals.slice().sort((a, b) => a - b);
            const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
            done({
              rafFps: intervals.length / ((now - start) / 1000),
              p50FrameMs: pct(0.5),
              p95FrameMs: pct(0.95),
              longTasks: window.__longTasks.length,
              longTaskMs: window.__longTasks.reduce((a, b) => a + b, 0),
              renderMode: document.querySelector('[data-testid="core-anchor"]')?.getAttribute('data-render-mode') ?? null,
              webglReady: document.querySelector('[data-testid="core-anchor"]')?.getAttribute('data-webgl-ready') ?? null,
              quality: document.querySelector('[data-testid="core-anchor"]')?.getAttribute('data-quality') ?? null,
            });
          };
          requestAnimationFrame(frame);
        }),
    );
    const samples = [];
    for (let i = 0; i < runs; i++) samples.push(await sample());
    return {
      browserVersion: browser.version(),
      durationMs: 2000,
      medians: Object.fromEntries(
        ['rafFps', 'p50FrameMs', 'p95FrameMs', 'longTasks', 'longTaskMs'].map((key) => [key, median(samples.map((s) => s[key]))]),
      ),
      samples,
    };
  } finally {
    await browser.close();
  }
}

await mkdir(dirname(out), { recursive: true });
const browser = sizes.length
  ? await chromium.launch({ ...(channel === 'chromium' ? {} : { channel }), headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'] })
  : null;
const report = {
  schema: 2,
  app,
  timestamp: new Date().toISOString(),
  system: { platform: platform(), release: release(), cpu: cpus()[0]?.model, logicalCpus: cpus().length, totalRamGb: Math.round(totalmem() / 1073741824) },
  browser: { channel, version: browser?.version() ?? null, headlessDataRuns: Boolean(browser) },
  method: `1 warm-up + ${runs} measured runs per size; medians reported. Synthetic data, isolated context.`,
  sizes: {},
};
try {
  for (const n of sizes) {
    report.sizes[n] = await measureSize(browser, n);
    await writeFile(out, `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(`${app} n=${n} ${JSON.stringify(Object.fromEntries(Object.entries(report.sizes[n]).map(([k, v]) => [k, v.median])))}\n`);
  }
} finally {
  await browser?.close();
}
if (frames) {
  report.homeFrames = await measureFrames();
  process.stdout.write(`${app} home frames ${JSON.stringify(report.homeFrames)}\n`);
}
report.complete = true;
await writeFile(out, `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`wrote ${out}\n`);
